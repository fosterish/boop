import type { Kind, Player, Pool } from '../game/engine.ts';
import { PieceArt } from './PieceArt.tsx';
import { woodOf } from './WoodDefs.tsx';

interface Props {
  player: Player;
  /** No game is set up, so the tray holds no pieces. */
  idle: boolean;
  role: string | null;
  /** The computer's strength, shown beside its role. */
  level?: string;
  /** Search depth reached, for bots that report it. */
  depth?: number | null;
  pool: Pool;
  /** Pieces of each kind this player has on the bed. */
  onBed: Pool;
  /** What this player is being asked to do, or how they won. */
  prompt: Prompt | null;
  won: boolean;
  active: boolean;
  /** Whether this player's move is awaited now, rather than in a past position. */
  awaited: boolean;
  thinking: boolean;
  selectable: boolean;
  selected: Kind | null;
  onSelect: (k: Kind) => void;
}

export interface Prompt {
  text: string;
  detail: string;
}

export const playerName = (p: Player) => (p === 0 ? 'Light' : 'Dark');

const LABELS: Record<Kind, [string, string]> = {
  kitten: ['kitten', 'kittens'],
  cat: ['cat', 'cats'],
};

export function Tray(props: Props) {
  const { player, pool, active, selectable, selected } = props;
  const wood = woodOf(player);
  return (
    <section
      class={`tray${active ? ' active' : ''}${active && props.awaited ? ' awaited' : ''}`}
      aria-label={`${playerName(player)} pieces`}
    >
      <div class="tray-who">
        <div class="tray-name">
          <span class={`swatch ${wood}`} />
          <span class="player-name">{playerName(player)}</span>
          {props.role && (
            <span class="role">
              <span class="role-name">{props.role}</span>
              {props.level && <span class="level">{props.level}</span>}
            </span>
          )}
          {(props.thinking || props.depth != null) && (
            <span class="bot-note">
              {props.depth != null ? (
                <span
                  class={`depth${props.thinking ? ' thinking' : ''}`}
                  title="Moves ahead searched (plies)"
                >
                  depth {props.depth}
                </span>
              ) : (
                <span class="thinking">thinking</span>
              )}
            </span>
          )}
        </div>
        {props.prompt && (
          <p class={`tray-prompt${props.won ? ' won' : ''}`} title={props.prompt.detail}>
            {props.prompt.text}
          </p>
        )}
      </div>
      <div class="tray-pool">
        {(['kitten', 'cat'] as const).map((kind) => {
          const n = pool[kind];
          const total = n + props.onBed[kind];
          const isSelected = selectable && selected === kind && n > 0;
          const description = `${n} of ${total} ${LABELS[kind][total === 1 ? 0 : 1]} in hand`;
          return (
            <button
              key={kind}
              type="button"
              class={`stack ${kind}${isSelected ? ' selected' : ''}${props.idle ? ' absent' : ''}`}
              disabled={!selectable || n === 0}
              aria-pressed={isSelected}
              aria-label={description}
              title={description}
              onClick={() => props.onSelect(kind)}
            >
              <span class="stack-pieces">
                {n === 0 ? (
                  <PieceArt kind={kind} wood={wood} class="empty-slot" />
                ) : (
                  Array.from({ length: n }, (_, i) => <PieceArt key={i} kind={kind} wood={wood} />)
                )}
              </span>
              <span class="count" aria-hidden="true">
                <span class="in-hand">{n}</span>
                <span class="owned">{total}</span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
