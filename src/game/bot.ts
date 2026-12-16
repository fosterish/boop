import {
  applyAction,
  CELLS,
  col,
  decider,
  legalActions,
  other,
  row,
  SIZE,
  WINDOWS,
  type Action,
  type GameState,
  type Player,
} from './engine.ts';
import { hashState, type Hash } from './hash.ts';
import { LEVELS, type Level } from './levels.ts';
import { EXACT, LOWER, TranspositionTable, UPPER } from './transposition.ts';

const WIN = 1_000_000;
/** Scores beyond this are forced wins or losses, offset by their distance from the root. */
const DECISIVE = WIN - 10_000;

const isDecisive = (v: number) => v >= DECISIVE || v <= -DECISIVE;

// Edge pieces are easily booped off; the center is where lines get made.
const CENTRALITY: number[] = Array.from({ length: CELLS }, (_, i) => {
  const mid = (SIZE - 1) / 2;
  const d = Math.max(Math.abs(row(i) - mid), Math.abs(col(i) - mid));
  return Math.round((mid - d) * 2);
});

const WINDOW_CELLS = Int8Array.from(WINDOWS.flat());
const PAIR_BONUS = [12, 18, 60]; // Two of a player's pieces and a gap, by how many are cats.

/**
 * Static evaluation from `me`'s point of view: cats earned, piece placement, and open pairs
 * (two pieces and a gap in a line of three). Runs at every leaf, so it's a single tight pass.
 */
export function evaluate(s: GameState, me: Player): number {
  if (s.phase.type === 'over') return s.phase.winner === me ? WIN : -WIN;
  const board = s.board;
  let score = (s.pools[me].cat - s.pools[other(me)].cat) * 100;
  for (let i = 0; i < CELLS; i++) {
    const cell = board[i];
    if (cell) {
      const v = cell.kind === 'cat' ? 100 + CENTRALITY[i] * 2 : CENTRALITY[i];
      score += cell.owner === me ? v : -v;
    }
  }
  for (let w = 0; w < WINDOW_CELLS.length; w += 3) {
    const a = board[WINDOW_CELLS[w]];
    const b = board[WINDOW_CELLS[w + 1]];
    const c = board[WINDOW_CELLS[w + 2]];
    let x: typeof a;
    let y: typeof a;
    if (!a) {
      x = b;
      y = c;
    } else if (!b) {
      x = a;
      y = c;
    } else if (!c) {
      x = a;
      y = b;
    } else continue;
    if (!x || !y || x.owner !== y.owner) continue;
    const bonus = PAIR_BONUS[(x.kind === 'cat' ? 1 : 0) + (y.kind === 'cat' ? 1 : 0)];
    score += x.owner === me ? bonus : -bonus;
  }
  return score;
}

// Compact move ids shared by the transposition table, killer slots and history table.
const LINE_KEYS = CELLS * 2;
const MAX_LINE_OPTIONS = 40;
const RETRIEVE_KEYS = LINE_KEYS + MAX_LINE_OPTIONS;
const KEY_SPACE = RETRIEVE_KEYS + CELLS;

function actionKey(a: Action): number {
  switch (a.type) {
    case 'place':
      return a.at * 2 + (a.kind === 'cat' ? 1 : 0);
    case 'chooseLine':
      return LINE_KEYS + Math.min(a.option, MAX_LINE_OPTIONS - 1);
    case 'retrieve':
      return RETRIEVE_KEYS + a.at;
  }
}

// Mate scores are stored relative to the node so they stay valid wherever it recurs.
const toTT = (v: number, ply: number) => (v >= DECISIVE ? v + ply : v <= -DECISIVE ? v - ply : v);
const fromTT = (v: number, ply: number) => (v >= DECISIVE ? v - ply : v <= -DECISIVE ? v + ply : v);

/** Shared across calls so Hard can reuse work from its previous move. About 18 MB. */
const tt = new TranspositionTable(20);
let ttLevel: Level | null = null;

const MAX_PLY = 128;
const KILLER_BONUS = 40;
/** Below this depth, static evaluation costs more than the ordering it buys. */
const EVAL_ORDER_MIN_DEPTH = 3;

class Timeout extends Error {}

interface SearchCtx {
  deadline: number;
  nodes: number;
  /** Whether any line was cut off by the depth limit rather than ending the game. */
  hitHorizon: boolean;
  /** Two most recent cutoff moves per ply. */
  killers: Int16Array;
  /** Cutoff counts per (player, move), weighted by remaining depth. */
  history: Int32Array;
}

interface Move {
  action: Action;
  key: number;
  child: GameState | null;
  order: number;
}

const scratch: Hash = { lo: 0, hi: 0 };

/** Searches `child` and returns its value from the parent decider's point of view. */
function searchChild(
  child: GameState,
  sameSide: boolean,
  depth: number,
  alpha: number,
  beta: number,
  ply: number,
  ctx: SearchCtx,
): number {
  return sameSide
    ? search(child, depth, alpha, beta, ply, ctx)
    : -search(child, depth, -beta, -alpha, ply, ctx);
}

/** Orders every move except the transposition-table move, which is tried before these exist. */
function orderMoves(
  s: GameState,
  actions: Action[],
  skip: number,
  depth: number,
  ply: number,
  me: Player,
  ctx: SearchCtx,
): Move[] {
  const k1 = ply < MAX_PLY ? ctx.killers[ply * 2] : -1;
  const k2 = ply < MAX_PLY ? ctx.killers[ply * 2 + 1] : -1;
  const moves: Move[] = [];
  for (let i = 0; i < actions.length; i++) {
    if (i === skip) continue;
    const action = actions[i];
    const key = actionKey(action);
    const killer = key === k1 || key === k2;
    if (depth >= EVAL_ORDER_MIN_DEPTH) {
      const child = applyAction(s, action);
      moves.push({ action, key, child, order: evaluate(child, me) + (killer ? KILLER_BONUS : 0) });
    } else {
      // Order cheaply and apply lazily, since a cutoff may make most children unnecessary.
      const order = killer ? 1e9 - (key === k1 ? 0 : 1) : ctx.history[me * KEY_SPACE + key];
      moves.push({ action, key, child: null, order });
    }
  }
  return moves.sort((a, b) => b.order - a.order);
}

/** Negamax with principal variation search; the result is from `decider(s)`'s point of view. */
function search(
  s: GameState,
  depth: number,
  alpha: number,
  beta: number,
  ply: number,
  ctx: SearchCtx,
): number {
  const ph = s.phase;
  const me = decider(s);
  if (ph.type === 'over') return ph.winner === me ? WIN - ply : ply - WIN;
  if (depth <= 0 && ph.type === 'place') {
    ctx.hitHorizon = true;
    return evaluate(s, me);
  }
  if ((++ctx.nodes & 1023) === 0 && performance.now() > ctx.deadline) throw new Timeout();

  hashState(s, scratch);
  const lo = scratch.lo;
  const hi = scratch.hi;
  let ttMove = -1;
  const slot = tt.probe(lo, hi);
  if (slot >= 0) {
    ttMove = tt.move[slot];
    if (tt.depth[slot] >= depth) {
      const v = fromTT(tt.score[slot], ply);
      const flag = tt.flag[slot];
      if (flag === EXACT || (flag === LOWER && v >= beta) || (flag === UPPER && v <= alpha)) {
        if (!isDecisive(v)) ctx.hitHorizon = true;
        return v;
      }
    }
  }

  const alphaOrig = alpha;
  const actions = legalActions(s);
  // Mid-turn choices don't consume depth; only placements do.
  const nextDepth = ph.type === 'place' ? depth - 1 : depth;
  const ttIdx = ttMove >= 0 ? actions.findIndex((a) => actionKey(a) === ttMove) : -1;
  let rest: Move[] | null = null;
  let best = -Infinity;
  let bestKey = -1;

  for (let n = 0; n < actions.length; n++) {
    let move: Move;
    if (n === 0 && ttIdx >= 0) {
      move = { action: actions[ttIdx], key: ttMove, child: null, order: 0 };
    } else {
      rest ??= orderMoves(s, actions, ttIdx, depth, ply, me, ctx);
      move = rest[ttIdx >= 0 ? n - 1 : n];
    }
    const child = move.child ?? applyAction(s, move.action);
    const same = decider(child) === me;

    let v: number;
    if (n === 0) {
      v = searchChild(child, same, nextDepth, alpha, beta, ply + 1, ctx);
    } else {
      // Prove this move is no better than the best so far with a zero-width window...
      v = searchChild(child, same, nextDepth, alpha, alpha + 1, ply + 1, ctx);
      // ...and only pay for a full search when it turns out to be.
      if (v > alpha && v < beta) {
        v = searchChild(child, same, nextDepth, alpha, beta, ply + 1, ctx);
      }
    }

    if (v > best) {
      best = v;
      bestKey = move.key;
    }
    if (v > alpha) alpha = v;
    if (alpha >= beta) {
      if (move.action.type === 'place') {
        if (ply < MAX_PLY && ctx.killers[ply * 2] !== move.key) {
          ctx.killers[ply * 2 + 1] = ctx.killers[ply * 2];
          ctx.killers[ply * 2] = move.key;
        }
        ctx.history[me * KEY_SPACE + move.key] += depth * depth;
      }
      break;
    }
  }

  const flag = best <= alphaOrig ? UPPER : best >= beta ? LOWER : EXACT;
  tt.store(lo, hi, depth, flag, toTT(best, ply), bestKey);
  return best;
}

function newContext(deadline: number): SearchCtx {
  return {
    deadline,
    nodes: 0,
    hitHorizon: false,
    killers: new Int16Array(MAX_PLY * 2).fill(-1),
    history: new Int32Array(2 * KEY_SPACE),
  };
}

/** The exact minimax value of `s` to `depth`, searched from scratch with full machinery. */
export function analyze(s: GameState, depth: number): number {
  tt.clear();
  ttLevel = null;
  const ctx = newContext(Infinity);
  let v = 0;
  for (let d = 1; d <= depth; d++) v = search(s, d, -Infinity, Infinity, 0, ctx);
  return v;
}

export interface BotResult {
  action: Action;
  depth: number;
  score: number;
  nodes: number;
}

export interface SearchOptions {
  random?: () => number;
  /** Overrides the level's time limit. */
  timeMs?: number | null;
  /** Overrides the level's depth limit. */
  maxDepth?: number;
  /** Overrides the level's root noise. */
  noise?: number;
  /** Called after each fully searched depth. */
  onDepth?: (depth: number) => void;
}

/** Estimates how long the next depth will take from how fast recent depths have grown. */
function predictNextMs(durations: number[]): number {
  const n = durations.length;
  if (n < 2) return 0;
  let growth = 1;
  for (let i = Math.max(1, n - 2); i < n; i++) {
    // Alpha-beta alternates between cheap and expensive depths, so take the worse recent ratio.
    growth = Math.max(growth, durations[i] / Math.max(durations[i - 1], 1));
  }
  return durations[n - 1] * growth;
}

export function chooseAction(s: GameState, level: Level, opts: SearchOptions = {}): BotResult {
  const cfg = LEVELS[level];
  const random = opts.random ?? Math.random;
  const timeMs = opts.timeMs !== undefined ? opts.timeMs : cfg.timeMs;
  const maxDepth = opts.maxDepth ?? cfg.maxDepth;
  const noiseLevel = opts.noise ?? cfg.noise;
  const me = decider(s);
  const actions = legalActions(s);
  if (actions.length === 0) throw new Error('No legal actions');
  if (actions.length === 1) return { action: actions[0], depth: 0, score: 0, nodes: 0 };

  // Depth-limited levels start fresh so leftover deeper results can't make them stronger.
  if (timeMs === null || ttLevel !== level) tt.clear();
  ttLevel = level;
  tt.newSearch();

  const deadline = timeMs === null ? Infinity : performance.now() + timeMs;
  const ctx = newContext(deadline);
  const children = actions.map((a) => applyAction(s, a));
  const sameSide = children.map((c) => decider(c) === me);
  const noise = actions.map(() => (random() - 0.5) * 2 * noiseLevel);
  const durations: number[] = [];
  let scores = children.map((c) => evaluate(c, me));
  /** Whether each score is exact, rather than an upper bound from a failed zero-width test. */
  let exact = actions.map(() => true);
  const rank = (a: number, b: number) => scores[b] - scores[a] || +exact[b] - +exact[a];
  let order = actions.map((_, i) => i).sort(rank);
  let completedDepth = 0;

  for (let depth = 1; depth <= maxDepth; depth++) {
    const depthStart = performance.now();
    ctx.hitHorizon = false;
    const d = s.phase.type === 'place' ? depth - 1 : depth;
    const nextScores: number[] = new Array(actions.length).fill(-Infinity);
    const nextExact: boolean[] = new Array(actions.length).fill(false);
    let best = -Infinity;
    try {
      for (let n = 0; n < order.length; n++) {
        const i = order[n];
        let v: number;
        if (n === 0) {
          v = searchChild(children[i], sameSide[i], d, -Infinity, Infinity, 1, ctx);
          nextExact[i] = true;
        } else {
          // Anything at or below `floor` can't overtake the best move even with noise, so a
          // zero-width test suffices; only contenders get an exact score.
          const floor = best - 2 * noiseLevel;
          v = searchChild(children[i], sameSide[i], d, floor, floor + 1, 1, ctx);
          if (v > floor) v = searchChild(children[i], sameSide[i], d, floor, Infinity, 1, ctx);
          nextExact[i] = v > floor;
        }
        nextScores[i] = v;
        if (v > best) best = v;
      }
    } catch (e) {
      if (!(e instanceof Timeout)) throw e;
      // Keep the last completed depth; if none finished, the static scores stand.
      break;
    }
    scores = nextScores;
    exact = nextExact;
    completedDepth = depth;
    durations.push(performance.now() - depthStart);
    opts.onDepth?.(depth);
    order = order.slice().sort(rank);

    // Game-ending lines are scored exactly, so a forced result won't change with more depth.
    if (isDecisive(best)) break;
    // Every line ended the game before the depth limit; searching deeper sees nothing new.
    if (!ctx.hitHorizon) break;
    if (predictNextMs(durations) > deadline - performance.now()) break;
  }

  let bestIdx = 0;
  let bestVal = -Infinity;
  actions.forEach((_, i) => {
    // A bound can tie the best score without the move being as good.
    if (!exact[i]) return;
    // Never let jitter turn a forced win/loss into something else.
    const v = scores[i] + (isDecisive(scores[i]) ? 0 : noise[i]);
    if (v > bestVal) {
      bestVal = v;
      bestIdx = i;
    }
  });

  return {
    action: actions[bestIdx],
    depth: completedDepth,
    score: scores[bestIdx],
    nodes: ctx.nodes,
  };
}
