export const SIZE = 6;
export const CELLS = SIZE * SIZE;
export const PIECES_PER_PLAYER = 8;

export type Player = 0 | 1;
export type Kind = 'kitten' | 'cat';

export interface Piece {
  id: number;
  owner: Player;
  kind: Kind;
}

export type Cell = Piece | null;

export interface Pool {
  kitten: number;
  cat: number;
}

export type WinReason = 'three-cats' | 'all-cats';

export type Phase =
  | { type: 'place' }
  | { type: 'chooseLine'; player: Player; options: number[][] }
  | { type: 'retrieve'; player: Player }
  | { type: 'over'; winner: Player; reason: WinReason };

export type Action =
  | { type: 'place'; at: number; kind: Kind }
  | { type: 'chooseLine'; option: number }
  | { type: 'retrieve'; at: number };

/** A piece pushed by a placement; `to` is null when it fell off the bed. */
export interface Boop {
  piece: Piece;
  from: number;
  to: number | null;
  dir: readonly [number, number];
}

export interface Removal {
  piece: Piece;
  at: number;
  reason: 'graduate' | 'retrieve';
}

/** What happened during the most recent action, for animation. */
export interface ActionLog {
  placed: Piece | null;
  placedAt: number | null;
  boops: Boop[];
  removed: Removal[];
}

type Step = 'moverLines' | 'otherLines' | 'retrieve' | 'endTurn';

export interface GameState {
  board: Cell[];
  pools: [Pool, Pool];
  /** The player whose turn it is. Choices mid-turn may belong to the other player. */
  turn: Player;
  phase: Phase;
  /** Where to continue resolving once the current choice is made. */
  resume: Step;
  nextId: number;
  seq: number;
  log: ActionLog;
}

export const DIRECTIONS: readonly (readonly [number, number])[] = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, -1],
  [0, 1],
  [1, -1],
  [1, 0],
  [1, 1],
];

/** Every run of three cells in a straight line. */
export const WINDOWS: readonly (readonly [number, number, number])[] = (() => {
  const out: [number, number, number][] = [];
  const steps: [number, number][] = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
  ];
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      for (const [dr, dc] of steps) {
        const r2 = r + 2 * dr;
        const c2 = c + 2 * dc;
        if (inBounds(r2, c2)) {
          out.push([idx(r, c), idx(r + dr, c + dc), idx(r2, c2)]);
        }
      }
    }
  }
  return out;
})();

export function idx(r: number, c: number): number {
  return r * SIZE + c;
}

export function row(i: number): number {
  return Math.floor(i / SIZE);
}

export function col(i: number): number {
  return i % SIZE;
}

export function inBounds(r: number, c: number): boolean {
  return r >= 0 && r < SIZE && c >= 0 && c < SIZE;
}

export function other(p: Player): Player {
  return p === 0 ? 1 : 0;
}

const emptyLog = (): ActionLog => ({ placed: null, placedAt: null, boops: [], removed: [] });

export function newGame(): GameState {
  return {
    board: new Array<Cell>(CELLS).fill(null),
    pools: [
      { kitten: PIECES_PER_PLAYER, cat: 0 },
      { kitten: PIECES_PER_PLAYER, cat: 0 },
    ],
    turn: 0,
    phase: { type: 'place' },
    resume: 'endTurn',
    nextId: 1,
    seq: 0,
    log: emptyLog(),
  };
}

/** The player who must act next. */
export function decider(s: GameState): Player {
  const ph = s.phase;
  return ph.type === 'chooseLine' || ph.type === 'retrieve' ? ph.player : s.turn;
}

export function piecesOnBoard(board: Cell[], p: Player): number {
  let n = 0;
  for (const cell of board) if (cell && cell.owner === p) n++;
  return n;
}

/** Cells that would be pushed if `kind` were placed at `at`, with their destinations. */
export function boopTargets(
  board: Cell[],
  at: number,
  kind: Kind,
): { from: number; to: number | null; dir: readonly [number, number] }[] {
  const r = row(at);
  const c = col(at);
  const out: { from: number; to: number | null; dir: readonly [number, number] }[] = [];
  for (const dir of DIRECTIONS) {
    const r1 = r + dir[0];
    const c1 = c + dir[1];
    if (!inBounds(r1, c1)) continue;
    const target = board[idx(r1, c1)];
    if (!target) continue;
    if (kind === 'kitten' && target.kind === 'cat') continue;
    const r2 = r1 + dir[0];
    const c2 = c1 + dir[1];
    if (!inBounds(r2, c2)) {
      out.push({ from: idx(r1, c1), to: null, dir });
    } else if (!board[idx(r2, c2)]) {
      out.push({ from: idx(r1, c1), to: idx(r2, c2), dir });
    }
  }
  return out;
}

const WINDOW_CELLS = Int8Array.from(WINDOWS.flat());

type LinesByPlayer = [number[][], number[][]];

/** Every three-in-a-row for both players in a single pass; the bot does this at every node. */
function linesByPlayer(board: Cell[]): LinesByPlayer {
  const out: LinesByPlayer = [[], []];
  for (let w = 0; w < WINDOW_CELLS.length; w += 3) {
    const a = board[WINDOW_CELLS[w]];
    if (!a) continue;
    const b = board[WINDOW_CELLS[w + 1]];
    if (!b || b.owner !== a.owner) continue;
    const c = board[WINDOW_CELLS[w + 2]];
    if (!c || c.owner !== a.owner) continue;
    out[a.owner].push([WINDOW_CELLS[w], WINDOW_CELLS[w + 1], WINDOW_CELLS[w + 2]]);
  }
  return out;
}

const allCats = (board: Cell[], line: number[]) => line.every((i) => board[i]!.kind === 'cat');

/** All three-in-a-row windows owned entirely by `p`. */
export function findLines(board: Cell[], p: Player, catsOnly = false): number[][] {
  const lines = linesByPlayer(board)[p];
  return catsOnly ? lines.filter((line) => allCats(board, line)) : lines;
}

export function legalActions(s: GameState): Action[] {
  const ph = s.phase;
  switch (ph.type) {
    case 'place': {
      const pool = s.pools[s.turn];
      const out: Action[] = [];
      for (let at = 0; at < CELLS; at++) {
        if (s.board[at]) continue;
        if (pool.kitten > 0) out.push({ type: 'place', at, kind: 'kitten' });
        if (pool.cat > 0) out.push({ type: 'place', at, kind: 'cat' });
      }
      return out;
    }
    case 'chooseLine':
      return ph.options.map((_, option) => ({ type: 'chooseLine', option }));
    case 'retrieve': {
      const out: Action[] = [];
      s.board.forEach((cell, at) => {
        if (cell && cell.owner === ph.player) out.push({ type: 'retrieve', at });
      });
      return out;
    }
    case 'over':
      return [];
  }
}

export function isLegal(s: GameState, a: Action): boolean {
  return legalActions(s).some((b) => JSON.stringify(a) === JSON.stringify(b));
}

function clone(s: GameState): GameState {
  return {
    ...s,
    board: s.board.slice(),
    pools: [{ ...s.pools[0] }, { ...s.pools[1] }],
    seq: s.seq + 1,
    log: emptyLog(),
  };
}

/** Returns the state after `a`. Throws if `a` is not legal in `s`. */
export function applyAction(s: GameState, a: Action): GameState {
  const ph = s.phase;
  const n = clone(s);
  switch (a.type) {
    case 'place': {
      const pool = n.pools[n.turn];
      if (ph.type !== 'place' || n.board[a.at] || pool[a.kind] <= 0) {
        throw new Error(`Illegal placement ${JSON.stringify(a)}`);
      }
      pool[a.kind]--;
      const piece: Piece = { id: n.nextId++, owner: n.turn, kind: a.kind };
      n.board[a.at] = piece;
      n.log.placed = piece;
      n.log.placedAt = a.at;
      for (const t of boopTargets(n.board, a.at, a.kind)) {
        const pushed = n.board[t.from]!;
        n.board[t.from] = null;
        if (t.to === null) {
          n.pools[pushed.owner][pushed.kind]++;
        } else {
          n.board[t.to] = pushed;
        }
        n.log.boops.push({ piece: pushed, ...t });
      }
      const lines = linesByPlayer(n.board);
      if (checkWin(n, lines)) return n;
      settle(n, 'moverLines', lines);
      return n;
    }
    case 'chooseLine': {
      if (ph.type !== 'chooseLine' || !ph.options[a.option]) {
        throw new Error(`Illegal line choice ${JSON.stringify(a)}`);
      }
      graduate(n, ph.options[a.option]);
      settle(n, n.resume);
      return n;
    }
    case 'retrieve': {
      const cell = n.board[a.at];
      if (ph.type !== 'retrieve' || !cell || cell.owner !== ph.player) {
        throw new Error(`Illegal retrieval ${JSON.stringify(a)}`);
      }
      n.board[a.at] = null;
      n.pools[cell.owner].cat++;
      n.log.removed.push({ piece: cell, at: a.at, reason: 'retrieve' });
      settle(n, n.resume);
      return n;
    }
  }
}

function checkWin(n: GameState, lines: LinesByPlayer): boolean {
  for (const p of [n.turn, other(n.turn)]) {
    if (lines[p].some((line) => allCats(n.board, line))) {
      n.phase = { type: 'over', winner: p, reason: 'three-cats' };
      return true;
    }
  }
  const mover = n.turn;
  const all = n.board.filter((c): c is Piece => !!c && c.owner === mover);
  if (all.length === PIECES_PER_PLAYER && all.every((c) => c.kind === 'cat')) {
    n.phase = { type: 'over', winner: mover, reason: 'all-cats' };
    return true;
  }
  return false;
}

/** Removes a line from the bed; every piece in it comes back as a cat. */
function graduate(n: GameState, line: number[]): void {
  for (const at of line) {
    const piece = n.board[at]!;
    n.board[at] = null;
    n.pools[piece.owner].cat++;
    n.log.removed.push({ piece, at, reason: 'graduate' });
  }
}

/**
 * Resolves end-of-turn effects from `step`, pausing when a player must choose. The mover
 * finishes (graduating, then retrieving) before the opponent's line graduates. Neither
 * affects the other, so the order only matters for the notation, where an opponent's
 * graduation opens their next ply.
 *
 * `known` may carry lines already found on the current bed. Removing one player's pieces
 * never changes the other's lines, so they stay valid through this call.
 */
function settle(n: GameState, step: Step, known?: LinesByPlayer): void {
  for (;;) {
    switch (step) {
      case 'moverLines':
      case 'otherLines': {
        const p = step === 'moverLines' ? n.turn : other(n.turn);
        const next: Step = step === 'moverLines' ? 'retrieve' : 'endTurn';
        const lines = known ? known[p] : findLines(n.board, p);
        if (lines.length > 1) {
          n.phase = { type: 'chooseLine', player: p, options: lines };
          n.resume = next;
          return;
        }
        if (lines.length === 1) graduate(n, lines[0]);
        step = next;
        break;
      }
      case 'retrieve': {
        const pool = n.pools[n.turn];
        if (pool.kitten + pool.cat === 0) {
          n.phase = { type: 'retrieve', player: n.turn };
          n.resume = 'otherLines';
          return;
        }
        step = 'otherLines';
        break;
      }
      case 'endTurn':
        n.turn = other(n.turn);
        n.phase = { type: 'place' };
        n.resume = 'endTurn';
        return;
    }
  }
}
