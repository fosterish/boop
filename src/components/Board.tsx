import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  boopTargets,
  CELLS,
  col,
  decider,
  findLines,
  row,
  SIZE,
  type Action,
  type GameState,
  type Kind,
  type Piece,
} from '../game/engine.ts';
import { cellName } from '../game/notation.ts';
import { BoardArt, FRAME_FRACTION } from './BoardArt.tsx';
import { PieceArt } from './PieceArt.tsx';
import { woodOf } from './WoodDefs.tsx';

interface Props {
  state: GameState;
  /** Whether `state` follows the previous state on show by one action (vs. undo, jumps). */
  animate: boolean;
  /** Whether a human may act right now. */
  interactive: boolean;
  selectedKind: Kind | null;
  highlightLine: number | null;
  onHighlightLine: (option: number | null) => void;
  onAction: (a: Action) => void;
}

const pos = (i: number) => ({ x: `${col(i) * 100}%`, y: `${row(i) * 100}%` });

/** A piece that has just left the bed, drawn while it animates away. */
interface Ghost {
  piece: Piece;
  from: number;
  /** Where it ends up: its last cell, or the off-bed spot it was pushed to. */
  to: { x: string; y: string };
  kind: 'off' | 'lift' | 'fade';
  drop: boolean;
}

interface Change {
  /** Distinguishes one change's ghosts from the next, so their animations restart. */
  id: number;
  ghosts: Ghost[];
  /** Pieces that were not on the bed before. */
  arrived: Set<number>;
  /** Whether a placement happened, so lifted pieces wait for its böp to land. */
  placed: boolean;
}

const cellsById = (s: GameState | null) => {
  const out = new Map<number, number>();
  s?.board.forEach((p, at) => p && out.set(p.id, at));
  return out;
};

/**
 * What changed between two positions on show. When `forward` is set, `next` follows `prev`
 * by one action, whose log says how pieces left; otherwise they simply fade.
 */
function changeBetween(
  prev: GameState | null,
  next: GameState,
  forward: boolean,
  id: number,
): Change {
  const before = cellsById(prev);
  const after = cellsById(next);
  const { log } = next;
  const ghosts: Ghost[] = [];
  const leave = (piece: Piece, from: number) => {
    const boop = log.boops.find((b) => b.piece.id === piece.id);
    const removal = log.removed.find((r) => r.piece.id === piece.id);
    if (forward && boop && boop.to === null) {
      const [dr, dc] = boop.dir;
      const to = { x: `${(col(from) + dc) * 100}%`, y: `${(row(from) + dr) * 100}%` };
      ghosts.push({ piece, from, to, kind: 'off', drop: false });
    } else if (forward && removal) {
      ghosts.push({ piece, from, to: pos(removal.at), kind: 'lift', drop: !before.has(piece.id) });
    } else {
      ghosts.push({ piece, from, to: pos(from), kind: 'fade', drop: false });
    }
  };
  if (prev) {
    for (const [pid, from] of before) {
      if (!after.has(pid)) leave(prev.board[from]!, from);
    }
  }
  // A placed piece that graduated at once was never on the bed in either position.
  if (forward && log.placed && log.placedAt !== null) {
    const { placed, placedAt } = log;
    if (!before.has(placed.id) && !after.has(placed.id)) leave(placed, placedAt);
  }
  const arrived = new Set([...after.keys()].filter((pid) => prev && !before.has(pid)));
  const placed = forward && !!log.placed && !before.has(log.placed.id);
  return { id, ghosts, arrived, placed };
}

/** How long a touch must be held before it previews instead of tapping. */
const LONG_PRESS_MS = 350;
/** Movement allowed during that wait before the touch is taken to be a scroll. */
const SLOP_PX = 10;

interface Press {
  id: number;
  x: number;
  y: number;
  timer: number;
  peeking: boolean;
}

export function Board(props: Props) {
  const { state, animate, interactive, selectedKind, highlightLine } = props;
  const [pointer, setPointer] = useState<number | null>(null);
  const [keyboardFocus, setKeyboardFocus] = useState<number | null>(null);
  /** The square under a long-pressing finger, which previews without placing. */
  const [peek, setPeek] = useState<number | null>(null);
  const hover = pointer ?? peek ?? keyboardFocus;
  const innerRef = useRef<HTMLDivElement>(null);
  const press = useRef<Press | null>(null);
  const suppressClick = useRef(false);

  const lastShown = useRef<GameState | null>(null);
  const changes = useRef(0);
  const change = useMemo(() => {
    const c = changeBetween(lastShown.current, state, animate, ++changes.current);
    lastShown.current = state;
    return c;
  }, [state]);
  const phase = state.phase;
  const actor = decider(state);
  const lastPlaced = state.log.placedAt;

  const canPlaceAt = (i: number) =>
    interactive && phase.type === 'place' && !state.board[i] && selectedKind !== null;
  const canRetrieve = (i: number) =>
    interactive && phase.type === 'retrieve' && state.board[i]?.owner === actor;
  const linesWith = (i: number) =>
    phase.type === 'chooseLine'
      ? phase.options.flatMap((cells, k) => (cells.includes(i) ? [k] : []))
      : [];

  const onEnter = (i: number) => {
    if (interactive && phase.type === 'chooseLine') {
      const ks = linesWith(i);
      if (ks.length && (highlightLine === null || !ks.includes(highlightLine))) {
        props.onHighlightLine(ks[0]);
      }
    }
  };

  const cellAt = (x: number, y: number) => {
    const r = innerRef.current?.getBoundingClientRect();
    if (!r) return null;
    const c = Math.floor(((x - r.left) / r.width) * SIZE);
    const rw = Math.floor(((y - r.top) / r.height) * SIZE);
    return c >= 0 && c < SIZE && rw >= 0 && rw < SIZE ? rw * SIZE + c : null;
  };

  const peekAt = (x: number, y: number) => {
    const i = cellAt(x, y);
    setPeek(i);
    if (i !== null) onEnter(i);
  };

  const endPress = () => {
    const p = press.current;
    if (!p) return;
    clearTimeout(p.timer);
    press.current = null;
    setPeek(null);
    // Some browsers follow a long press with a click; it must not place the piece.
    if (p.peeking) setTimeout(() => (suppressClick.current = false), 500);
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    endPress();
    suppressClick.current = false;
    const timer = window.setTimeout(() => {
      const p = press.current;
      if (!p) return;
      p.peeking = true;
      suppressClick.current = true;
      peekAt(p.x, p.y);
      navigator.vibrate?.(8);
    }, LONG_PRESS_MS);
    press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, timer, peeking: false };
  };

  const onPointerMove = (e: PointerEvent) => {
    const p = press.current;
    if (!p || e.pointerId !== p.id) return;
    if (p.peeking) peekAt(e.clientX, e.clientY);
    else if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > SLOP_PX) endPress();
  };

  // Once previewing, a moving finger slides the preview rather than scrolling the page.
  // This needs a non-passive listener, which JSX props can't ask for.
  useEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    const block = (e: TouchEvent) => {
      if (press.current?.peeking) e.preventDefault();
    };
    el.addEventListener('touchmove', block, { passive: false });
    return () => {
      el.removeEventListener('touchmove', block);
      if (press.current) clearTimeout(press.current.timer);
    };
  }, []);

  const onClick = (i: number) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    if (canPlaceAt(i)) {
      props.onAction({ type: 'place', at: i, kind: selectedKind! });
    } else if (canRetrieve(i)) {
      props.onAction({ type: 'retrieve', at: i });
    } else if (interactive && phase.type === 'chooseLine') {
      const ks = linesWith(i);
      if (highlightLine !== null && ks.includes(highlightLine)) {
        props.onAction({ type: 'chooseLine', option: highlightLine });
      } else if (ks.length === 1) {
        props.onAction({ type: 'chooseLine', option: ks[0] });
      } else if (ks.length > 1) {
        props.onHighlightLine(ks[0]);
      }
    }
  };

  const preview = hover !== null && canPlaceAt(hover) ? hover : null;
  const pushes = preview !== null ? boopTargets(state.board, preview, selectedKind!) : [];
  const lineOptions = phase.type === 'chooseLine' ? phase.options : [];
  const winningCells = new Set(
    phase.type === 'over' && phase.reason === 'three-cats'
      ? findLines(state.board, phase.winner, true).flat()
      : [],
  );

  const pieces: { piece: Piece; at: number }[] = [];
  state.board.forEach((piece, at) => piece && pieces.push({ piece, at }));
  pieces.sort((a, b) => a.piece.id - b.piece.id);

  const inset = `${FRAME_FRACTION * 100}%`;

  return (
    <div class="board-frame">
      <BoardArt />
      <div
        ref={innerRef}
        class="board-inner"
        style={{ inset }}
        onPointerLeave={(e) => e.pointerType !== 'touch' && setPointer(null)}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPress}
        onPointerCancel={endPress}
        onContextMenu={(e) => press.current && e.preventDefault()}
      >
        <div class="squares">
          {Array.from({ length: CELLS }, (_, i) => {
            const piece = state.board[i];
            const cls = [
              'sq',
              canPlaceAt(i) && 'can-place',
              canRetrieve(i) && 'can-pick',
              interactive && linesWith(i).length > 0 && 'can-line',
              i === lastPlaced && 'last',
            ]
              .filter(Boolean)
              .join(' ');
            const label = piece
              ? `${cellName(i)}: ${woodOf(piece.owner)} ${piece.kind}`
              : `${cellName(i)}: empty`;
            return (
              <button
                key={i}
                type="button"
                class={cls}
                aria-label={label}
                onPointerEnter={(e) => {
                  if (e.pointerType === 'touch') return;
                  setPointer(i);
                  onEnter(i);
                }}
                onFocus={(e) => {
                  // The browser re-focuses the last clicked square when the window regains
                  // focus; only keyboard focus should move the preview.
                  if (!e.currentTarget.matches(':focus-visible')) return;
                  setKeyboardFocus(i);
                  onEnter(i);
                }}
                onBlur={() => setKeyboardFocus((f) => (f === i ? null : f))}
                onClick={() => onClick(i)}
              />
            );
          })}
        </div>

        <svg class="underlay" viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true">
          {lineOptions
            .map((cells, k) => ({ cells, k }))
            .sort((x, y) => Number(x.k === highlightLine) - Number(y.k === highlightLine))
            .map(({ cells, k }) => {
              const a = cells[0];
              const b = cells[cells.length - 1];
              return (
                <line
                  key={k}
                  class={`line-option${k === highlightLine ? ' active' : ''}`}
                  x1={col(a) + 0.5}
                  y1={row(a) + 0.5}
                  x2={col(b) + 0.5}
                  y2={row(b) + 0.5}
                />
              );
            })}
        </svg>

        <div class="pieces">
          {pieces.map(({ piece, at }) => {
            const p = pos(at);
            const arrived = change.arrived.has(piece.id);
            const dropping = arrived && animate && state.log.placed?.id === piece.id;
            const picked =
              winningCells.has(at) ||
              (phase.type === 'chooseLine' &&
                highlightLine !== null &&
                lineOptions[highlightLine]?.includes(at));
            return (
              <div
                key={piece.id}
                class={`piece${picked ? ' glow' : ''}${hover === at && canRetrieve(at) ? ' lifted' : ''}`}
                style={{ transform: `translate(${p.x}, ${p.y})`, zIndex: row(at) + 1 }}
              >
                <PieceArt
                  kind={piece.kind}
                  wood={woodOf(piece.owner)}
                  class={dropping ? 'dropping' : arrived ? 'appearing' : undefined}
                />
              </div>
            );
          })}

          {change.ghosts.map((g) => {
            const from = pos(g.from);
            return (
              <div
                key={`${change.id}-${g.piece.id}`}
                class={`piece ghost ghost-${g.kind}${g.kind === 'lift' && !change.placed ? ' still' : ''}`}
                style={{
                  '--x0': from.x,
                  '--y0': from.y,
                  '--x1': g.to.x,
                  '--y1': g.to.y,
                  zIndex: row(g.from) + 1,
                }}
              >
                <PieceArt
                  kind={g.piece.kind}
                  wood={woodOf(g.piece.owner)}
                  class={g.drop ? 'dropping' : undefined}
                />
              </div>
            );
          })}

          {preview !== null && selectedKind && (
            <div
              class="piece preview"
              style={{
                transform: `translate(${pos(preview).x}, ${pos(preview).y})`,
                zIndex: row(preview) + 1,
              }}
            >
              <PieceArt kind={selectedKind} wood={woodOf(actor)} />
            </div>
          )}
        </div>

        <svg class="overlay" viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true">
          <defs>
            {(['push', 'off'] as const).map((k) => (
              <marker
                key={k}
                id={`arrowhead-${k}`}
                class={`arrowhead-${k}`}
                viewBox="0 0 10 10"
                refX="5"
                refY="5"
                markerWidth="3"
                markerHeight="3"
                orient="auto"
              >
                <path d="M0 0 L10 5 L0 10 Z" />
              </marker>
            ))}
          </defs>
          {pushes.map((t) => {
            const cx = col(t.from) + 0.5;
            const cy = row(t.from) + 0.5;
            return (
              <line
                key={t.from}
                class={`push-arrow${t.to === null ? ' off' : ''}`}
                x1={cx + t.dir[1] * 0.12}
                y1={cy + t.dir[0] * 0.12}
                x2={cx + t.dir[1] * 0.42}
                y2={cy + t.dir[0] * 0.42}
                marker-end={`url(#arrowhead-${t.to === null ? 'off' : 'push'})`}
              />
            );
          })}
        </svg>
      </div>
    </div>
  );
}
