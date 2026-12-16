import { CELLS, PIECES_PER_PLAYER, type GameState } from './engine.ts';

/** Deterministic 32-bit PRNG, so hashes are stable across runs. */
function mulberry32(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
}

const COUNTS = PIECES_PER_PLAYER + 1;
const CELL_KEYS = 0;
const KITTEN_POOL_KEYS = CELL_KEYS + CELLS * 4;
const CAT_POOL_KEYS = KITTEN_POOL_KEYS + 2 * COUNTS;
const TURN_KEYS = CAT_POOL_KEYS + 2 * COUNTS;
const PHASE_KEYS = TURN_KEYS + 2;
const RESUME_KEYS = PHASE_KEYS + 6;
const KEY_COUNT = RESUME_KEYS + 4;

const rand = mulberry32(0xb0b);
const LO = Uint32Array.from({ length: KEY_COUNT }, rand);
const HI = Uint32Array.from({ length: KEY_COUNT }, rand);

const PHASE_INDEX = { place: 0, chooseLine: 1, retrieve: 3, over: 5 } as const;
const RESUME_INDEX = { moverLines: 0, otherLines: 1, retrieve: 2, endTurn: 3 } as const;

export interface Hash {
  lo: number;
  hi: number;
}

/**
 * Zobrist hash of everything that affects future play: the bed, both pools, whose turn it is,
 * and any pending mid-turn choice. Piece ids and the action log are deliberately excluded.
 * Writes into `out` to avoid allocating in the search's hot path.
 */
export function hashState(s: GameState, out: Hash): void {
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < CELLS; i++) {
    const cell = s.board[i];
    if (cell) {
      const k = CELL_KEYS + i * 4 + cell.owner * 2 + (cell.kind === 'cat' ? 1 : 0);
      lo ^= LO[k];
      hi ^= HI[k];
    }
  }
  for (const p of [0, 1] as const) {
    const kk = KITTEN_POOL_KEYS + p * COUNTS + s.pools[p].kitten;
    const ck = CAT_POOL_KEYS + p * COUNTS + s.pools[p].cat;
    lo ^= LO[kk] ^ LO[ck];
    hi ^= HI[kk] ^ HI[ck];
  }
  const ph = s.phase;
  const pk =
    PHASE_KEYS +
    PHASE_INDEX[ph.type] +
    (ph.type === 'chooseLine' || ph.type === 'retrieve' ? ph.player : 0);
  const tk = TURN_KEYS + s.turn;
  const rk = RESUME_KEYS + RESUME_INDEX[s.resume];
  out.lo = (lo ^ LO[pk] ^ LO[tk] ^ LO[rk]) >>> 0;
  out.hi = (hi ^ HI[pk] ^ HI[tk] ^ HI[rk]) >>> 0;
}
