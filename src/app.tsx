import { useCallback, useEffect, useMemo, useState } from 'preact/hooks';
import { Board } from './components/Board.tsx';
import { GameRecord } from './components/GameRecord.tsx';
import { DEFAULT_SETTINGS, Setup, type Settings } from './components/Setup.tsx';
import { playerName, Tray, type Prompt } from './components/Tray.tsx';
import { WoodDefs } from './components/WoodDefs.tsx';
import {
  applyAction,
  decider,
  isLegal,
  newGame,
  other,
  type Action,
  type GameState,
  type Kind,
  type Player,
  type Pool,
} from './game/engine.ts';
import { LEVELS, type Level } from './game/levels.ts';
import {
  cellName,
  numberedPlies,
  parseMovetext,
  parseTags,
  plyParts,
  walkthrough,
  type Frame,
  type Ply,
} from './game/notation.ts';
import { useBot } from './useBot.ts';

const STORAGE_KEY = 'boop.v1';
/** Where games were saved before the key was renamed; read only when the new key is empty. */
const OLD_STORAGE_KEY = 'bop.v1';

const canHover = typeof matchMedia === 'function' && matchMedia('(hover: hover)').matches;

/** Matches the stylesheet's breakpoint, below which the panel stacks under the board. */
const NARROW = '(max-width: 899px)';

/** Once the rules open, scroll just enough to show them, keeping their top in view. */
function revealRules(e: Event) {
  const el = e.currentTarget as HTMLDetailsElement;
  if (!el.open) return;
  const margin = 12;
  const r = el.getBoundingClientRect();
  const by = Math.min(r.bottom + margin - window.innerHeight, r.top - margin);
  if (by <= 0) return;
  const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.scrollBy({ top: by, behavior: smooth ? 'smooth' : 'instant' });
}

function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const mq = matchMedia(query);
    const onChange = () => setMatches(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

interface Saved {
  settings: Settings;
  history: GameState[];
  /** When the game began, in ms since the epoch; missing for games saved before it was kept. */
  started?: number;
}

const pgnDate = (ms: number | null) => {
  if (ms === null) return '????.??.??';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
};

function load(): Saved | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(OLD_STORAGE_KEY);
    const saved = JSON.parse(raw ?? 'null') as Saved | null;
    if (!saved?.settings || !Array.isArray(saved.history) || saved.history.length === 0) {
      return null;
    }
    return saved;
  } catch {
    return null;
  }
}

/** Who played, from tags written by `playerTag`; unknown players are treated as humans. */
function settingsFromTags(tags: Record<string, string>, current: Settings): Settings {
  const bot = (name?: string) => {
    const label = /^Computer \((.+)\)$/.exec(name ?? '')?.[1];
    return (Object.keys(LEVELS) as Level[]).find((l) => LEVELS[l].label === label);
  };
  const name = (tag?: string) => (!tag || tag === 'Human' || tag === '?' || bot(tag) ? '' : tag);
  const names: [string, string] = [name(tags.Light), name(tags.Dark)];
  const light = bot(tags.Light);
  const dark = bot(tags.Dark);
  if (light && !dark) return { mode: 'computer', human: 1, level: light, names };
  if (dark && !light) return { mode: 'computer', human: 0, level: dark, names };
  return { ...current, mode: 'humans', names };
}

function dateFromTag(tag?: string): number | null {
  const m = /^(\d{4})\.(\d{2})\.(\d{2})$/.exec(tag ?? '');
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() : null;
}

/** The kind `p` most recently placed, which is their default for the next placement. */
function lastPlacedKind(history: GameState[], p: Player): Kind {
  for (let i = history.length - 1; i >= 0; i--) {
    const placed = history[i].log.placed;
    if (placed?.owner === p) return placed.kind;
  }
  return 'kitten';
}

/** Which position is on show, in the record's notation, with the part of the ply on show lit. */
function Position({ plies, frame }: { plies: Ply[]; frame: Frame }) {
  const n = frame.ply === null ? null : numberedPlies(plies)[frame.ply];
  return (
    <p class="record-position" role="status">
      <span class="record-position-text">
        {n === null ? (
          'Start'
        ) : (
          <>
            <span class="move-number">{`${n.number}${n.ply.player === 0 ? '.' : '...'}`}</span>{' '}
            {plyParts(n.ply).map(({ part, text }) => (
              <span key={part} class={part === frame.part ? 'current' : undefined}>
                {text}
              </span>
            ))}
          </>
        )}
      </span>
    </p>
  );
}

function onBed(s: GameState, p: Player): Pool {
  const out: Pool = { kitten: 0, cat: 0 };
  for (const cell of s.board) if (cell?.owner === p) out[cell.kind]++;
  return out;
}

export function App() {
  const saved = useMemo(load, []);
  const [settings, setSettings] = useState<Settings>(saved?.settings ?? DEFAULT_SETTINGS);
  const [history, setHistory] = useState<GameState[]>(saved?.history ?? [newGame()]);
  const [started, setStarted] = useState<number | null>(
    saved ? (saved.started ?? null) : Date.now(),
  );
  /** False until a game is begun or loaded; until then the bed sits empty and unplayable. */
  const [hasGame, setHasGame] = useState(saved !== null);
  const [showSetup, setShowSetup] = useState(!saved);
  /** Whether the position on show was reached by one step forward, so it can animate. */
  const [animate, setAnimate] = useState(false);
  /** A kind picked from the tray, which only applies to the state it was picked in. */
  const [picked, setPicked] = useState<{ state: GameState; kind: Kind } | null>(null);
  const [highlightLine, setHighlightLine] = useState<number | null>(null);
  /** The history index being looked at, or null to follow the game. */
  const [view, setView] = useState<number | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const narrow = useMedia(NARROW);

  const state = history[history.length - 1];
  const { plies, frames } = useMemo(() => walkthrough(history), [history]);
  /** Stepping walks through frames, which split each ply into its böp and what follows. */
  const latest = frames.length - 1;
  const viewing = view ?? latest;
  const atLatest = viewing === latest;
  const shown = atLatest ? state : frames[viewing].state;
  const phase = state.phase;
  const vsComputer = settings.mode === 'computer';
  const actor = decider(state);
  const isHuman = (p: Player) => !vsComputer || p === settings.human;
  const humanToAct = hasGame && phase.type !== 'over' && !showSetup && isHuman(actor);
  const interactive = humanToAct && atLatest;

  useEffect(() => {
    if (!hasGame) return;
    try {
      const toSave: Saved = { settings, history, started: started ?? undefined };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
      localStorage.removeItem(OLD_STORAGE_KEY);
    } catch {
      // Storage may be unavailable (private mode, quota); the game still works.
    }
  }, [hasGame, settings, history, started]);

  useEffect(() => setHighlightLine(null), [state]);

  const dispatch = useCallback((a: Action) => {
    setHistory((h) => {
      const s = h[h.length - 1];
      return isLegal(s, a) ? [...h, applyAction(s, a)] : h;
    });
    setAnimate(true);
    setLoadError(null);
  }, []);

  const botPlayer = vsComputer && hasGame && !showSetup ? other(settings.human) : null;
  const bot = useBot(state, botPlayer, settings.level, dispatch);
  const thinking = bot.thinking;
  const levelCfg = LEVELS[settings.level];

  const pool = state.pools[actor];
  const selectedKind = picked?.state === state ? picked.kind : lastPlacedKind(history, actor);
  const kind: Kind | null =
    phase.type !== 'place'
      ? null
      : pool[selectedKind] > 0
        ? selectedKind
        : pool.kitten > 0
          ? 'kitten'
          : 'cat';

  const undoTo = (() => {
    if (!vsComputer) return history.length > 1 ? history.length - 2 : null;
    for (let i = history.length - 2; i >= 0; i--) {
      if (decider(history[i]) === settings.human) return i;
    }
    return null;
  })();

  const undo = () => {
    if (undoTo === null || !atLatest) return;
    setHistory(history.slice(0, undoTo + 1));
    setAnimate(false);
  };

  const replace = (h: GameState[], s: Settings, startedAt: number | null) => {
    setSettings(s);
    setHistory(h);
    setStarted(startedAt);
    setView(null);
    setLoadError(null);
    setAnimate(false);
    setShowSetup(false);
    setHasGame(true);
  };

  const start = (s: Settings) => replace([newGame()], s, Date.now());

  const loadPgn = (text: string) => {
    const parsed = parseMovetext(text);
    if (!parsed.ok) {
      setLoadError(parsed.error);
      return;
    }
    const tags = parseTags(text);
    replace(parsed.history, settingsFromTags(tags, settings), dateFromTag(tags.Date));
  };

  const show = (i: number) => {
    setView(i >= latest ? null : Math.max(0, i));
    setAnimate(i === viewing + 1);
  };
  const stepBack = () => show(viewing - 1);
  const stepForward = () => show(viewing + 1);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && showSetup) setShowSetup(false);
      if (showSetup || e.altKey || e.ctrlKey || e.metaKey) return;
      if ((e.target as HTMLElement | null)?.closest('input, select, textarea')) return;
      const step = { ArrowLeft: stepBack, ArrowRight: stepForward, Home: () => show(0) }[e.key];
      if (e.key === 'End') show(latest);
      else if (step) step();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const nameOf = (p: Player) => settings.names?.[p] ?? '';

  /**
   * What a player is being asked to do, or how they won: a few words for their tray, which is
   * narrow on phones, and a sentence for its tooltip and screen readers.
   */
  const prompt = (p: Player): Prompt | null => {
    if (!hasGame || !atLatest || showSetup) return null;
    if (phase.type === 'over') {
      if (p !== phase.winner) return null;
      return {
        text: 'Victory',
        detail:
          phase.reason === 'three-cats'
            ? 'Wins with three cats in a row.'
            : 'Wins with all eight cats on the bed.',
      };
    }
    if (p !== actor || !humanToAct) return null;
    switch (phase.type) {
      case 'place':
        return {
          text: `${canHover ? 'Hover' : 'Hold'} to preview`,
          detail: `Place a piece on any empty square. ${canHover ? 'Hover' : 'Touch and hold'} to preview the böp.`,
        };
      case 'chooseLine':
        return {
          text: 'Choose three',
          detail: 'Choose which three graduate: pick a piece in the line, or a line below.',
        };
      case 'retrieve':
        return {
          text: 'Take one back',
          detail: 'All eight pieces are on the bed. Take one back; a kitten returns as a cat.',
        };
    }
  };
  const announced = ([0, 1] as const)
    .filter((p) => prompt(p))
    .map((p) => `${nameOf(p) || playerName(p)}: ${prompt(p)!.detail}`)
    .join(' ');

  const playerTag = (p: Player) =>
    isHuman(p) ? nameOf(p) || 'Human' : `Computer (${levelCfg.label})`;

  const bottom: Player = vsComputer ? settings.human : 0;
  const tray = (p: Player) => {
    const computer = hasGame && vsComputer && p !== settings.human;
    return (
      <Tray
        player={p}
        idle={!hasGame}
        role={!hasGame ? null : computer ? 'Computer' : nameOf(p) || (vsComputer ? 'You' : null)}
        level={computer ? levelCfg.label : undefined}
        depth={computer && settings.level === 'hard' ? bot.depth : null}
        pool={shown.pools[p]}
        onBed={onBed(shown, p)}
        prompt={prompt(p)}
        won={atLatest && phase.type === 'over' && phase.winner === p}
        active={hasGame && shown.phase.type !== 'over' && decider(shown) === p}
        awaited={atLatest && !showSetup}
        thinking={thinking && botPlayer === p}
        selectable={interactive && phase.type === 'place' && actor === p}
        selected={kind}
        onSelect={(k) => setPicked({ state, kind: k })}
      />
    );
  };

  return (
    <>
      <WoodDefs />
      <header class="masthead">
        <div class="masthead-title">
          <h1>Böp</h1>
          <p class="tagline">
            A self-serious styling of the game of{' '}
            <a
              href="https://smirkanddagger.com/products/boop-a-cute-but-deceptively-challenging-abstract-strategy-game"
              target="_blank"
              rel="noopener"
            >
              boop
            </a>
            .
          </p>
        </div>
        {narrow && (
          <button type="button" class="btn small primary" onClick={() => setShowSetup(true)}>
            New game
          </button>
        )}
      </header>

      <main class="table">
        <div class="play">
          {tray(other(bottom))}
          <Board
            state={shown}
            animate={animate}
            interactive={interactive}
            selectedKind={kind}
            highlightLine={highlightLine}
            onHighlightLine={setHighlightLine}
            onAction={dispatch}
          />
          {tray(bottom)}
        </div>

        <aside class="panel">
          {!narrow && (
            <div class="panel-head">
              <button type="button" class="btn primary" onClick={() => setShowSetup(true)}>
                New game
              </button>
            </div>
          )}
          <GameRecord
            history={history}
            plies={plies}
            frames={frames}
            tags={{
              Event: 'Böp',
              Date: pgnDate(started),
              Light: playerTag(0),
              Dark: playerTag(1),
            }}
            viewing={viewing}
            onView={show}
            onLoad={loadPgn}
            loadError={loadError}
            blank={!hasGame}
            docked={narrow}
            fileName={`boop-${pgnDate(started ?? Date.now()).replace(/\./g, '-')}.pgn`}
          >
            <div class="record-nav">
              <button
                type="button"
                class="btn"
                aria-label="First position"
                title="First position (Home)"
                disabled={viewing === 0}
                onClick={() => show(0)}
              >
                «
              </button>
              <button
                type="button"
                class="btn"
                aria-label="Previous move"
                title="Previous move (←)"
                disabled={viewing === 0}
                onClick={stepBack}
              >
                ‹
              </button>
              {narrow && !atLatest ? (
                <Position plies={plies} frame={frames[viewing]} />
              ) : (
                <button
                  type="button"
                  class="btn undo"
                  onClick={undo}
                  disabled={undoTo === null || !atLatest}
                >
                  Undo
                </button>
              )}
              <button
                type="button"
                class="btn"
                aria-label="Next move"
                title="Next move (→)"
                disabled={atLatest}
                onClick={stepForward}
              >
                ›
              </button>
              <button
                type="button"
                class="btn"
                aria-label="Latest position"
                title="Latest position (End)"
                disabled={atLatest}
                onClick={() => show(latest)}
              >
                »
              </button>
            </div>
          </GameRecord>

          <p class="sr-only" aria-live="polite">
            {announced}
          </p>

          {phase.type === 'chooseLine' && interactive && (
            <div class="line-choices">
              {phase.options.map((cells, k) => (
                <button
                  key={k}
                  type="button"
                  class={`btn${k === highlightLine ? ' hot' : ''}`}
                  onMouseEnter={() => setHighlightLine(k)}
                  onFocus={() => setHighlightLine(k)}
                  onClick={() => dispatch({ type: 'chooseLine', option: k })}
                >
                  {cells.map(cellName).join(' · ')}
                </button>
              ))}
            </div>
          )}

          <details class="rules" onToggle={revealRules}>
            <summary>How to play</summary>
            <ul>
              <li>
                Take turns placing one piece on any empty square. Each player begins with eight
                kittens and zero cats.
              </li>
              <li>
                <strong>Böp.</strong> A piece placed on the board pushes every adjacent piece one
                square directly away. Diagonals are included. Pieces that get pushed off the edge of
                the board go back to their owner. A piece with something behind it stays put, and
                kittens are too small to push cats.
              </li>
              <li>
                <strong>Graduation.</strong> At the end of any turn, if three of one player's pieces
                are in a row, they are removed from the board and returned to their owner as cats.
                With more than three in a row, choose which three. At the end of <i>your</i> turn,
                if all eight of your pieces are on the board, remove one; it returns to you as a
                cat.
              </li>
              <li>
                <strong>Victory.</strong> A player wins the game if they have three cats in a row,
                or all eight of their cats on the board.
              </li>
            </ul>
          </details>
        </aside>
      </main>

      {showSetup && (
        <Setup initial={settings} onStart={start} onCancel={() => setShowSetup(false)} />
      )}
    </>
  );
}
