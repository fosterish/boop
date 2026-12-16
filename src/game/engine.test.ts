import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyze, chooseAction, evaluate } from './bot.ts';
import { LEVELS, type Level } from './levels.ts';
import {
  applyAction,
  decider,
  idx,
  legalActions,
  newGame,
  WINDOWS,
  type Cell,
  type GameState,
  type Kind,
  type Player,
} from './engine.ts';

const LEVEL_NAMES = Object.keys(LEVELS) as Level[];
/** Like chooseAction, but with hard's time limit shortened to keep tests quick. */
const pick = (s: GameState, level: Level) =>
  chooseAction(s, level, level === 'hard' ? { timeMs: 800 } : {});

let id = 1000;
function put(s: GameState, r: number, c: number, owner: Player, kind: Kind = 'kitten'): void {
  s.board[idx(r, c)] = { id: id++, owner, kind };
  s.pools[owner][kind]--;
}

function kinds(board: Cell[]): string {
  return board.map((c) => (c ? `${c.owner}${c.kind[0]}` : '..')).join(' ');
}

test('placing pushes adjacent pieces one square away', () => {
  const s = newGame();
  put(s, 2, 2, 1);
  const n = applyAction(s, { type: 'place', at: idx(2, 3), kind: 'kitten' });
  assert.equal(n.board[idx(2, 2)], null);
  assert.equal(n.board[idx(2, 1)]?.owner, 1);
  assert.equal(n.turn, 1);
});

test('pieces pushed off the bed return to their pool', () => {
  const s = newGame();
  put(s, 0, 0, 1);
  const n = applyAction(s, { type: 'place', at: idx(1, 1), kind: 'kitten' });
  assert.equal(n.board[idx(0, 0)], null);
  assert.equal(n.pools[1].kitten, 8);
  assert.equal(n.log.boops[0].to, null);
});

test('blocked pieces do not move and there is no chain pushing', () => {
  const s = newGame();
  put(s, 2, 2, 1);
  put(s, 2, 1, 1);
  const n = applyAction(s, { type: 'place', at: idx(2, 3), kind: 'kitten' });
  assert.equal(n.board[idx(2, 2)]?.owner, 1);
  assert.equal(n.board[idx(2, 1)]?.owner, 1);
});

test('kittens cannot push cats, cats can push both', () => {
  const s = newGame();
  put(s, 2, 2, 1, 'cat');
  s.pools[0].cat = 1;
  const k = applyAction(s, { type: 'place', at: idx(2, 3), kind: 'kitten' });
  assert.equal(k.board[idx(2, 2)]?.kind, 'cat');
  const c = applyAction(s, { type: 'place', at: idx(2, 3), kind: 'cat' });
  assert.equal(c.board[idx(2, 2)], null);
  assert.equal(c.board[idx(2, 1)]?.kind, 'cat');
});

test('three kittens in a row graduate into cats', () => {
  const s = newGame();
  put(s, 3, 0, 0);
  put(s, 3, 1, 0);
  const n = applyAction(s, { type: 'place', at: idx(3, 2), kind: 'kitten' });
  assert.equal(n.board.filter(Boolean).length, 0);
  assert.deepEqual(n.pools[0], { kitten: 5, cat: 3 });
  assert.equal(n.log.removed.length, 3);
  assert.equal(n.turn, 1);
});

test('four in a row asks the owner which three graduate', () => {
  const s = newGame();
  put(s, 5, 0, 0);
  put(s, 5, 1, 0);
  put(s, 5, 3, 0);
  put(s, 5, 4, 1);
  const n = applyAction(s, { type: 'place', at: idx(5, 2), kind: 'kitten' });
  assert.equal(n.phase.type, 'chooseLine');
  assert.equal(legalActions(n).length, 2);
  const done = applyAction(n, { type: 'chooseLine', option: 1 });
  assert.equal(done.board[idx(5, 0)]?.owner, 0);
  assert.equal(done.board[idx(5, 3)], null);
  assert.equal(done.pools[0].cat, 3);
  assert.equal(done.turn, 1);
});

test('three cats in a row wins', () => {
  const s = newGame();
  put(s, 0, 3, 0, 'cat');
  put(s, 0, 4, 0, 'cat');
  s.pools[0].cat = 1;
  const n = applyAction(s, { type: 'place', at: idx(0, 5), kind: 'cat' });
  assert.deepEqual(n.phase, { type: 'over', winner: 0, reason: 'three-cats' });
});

test('booping the opponent into three cats hands them the win', () => {
  const s = newGame();
  put(s, 0, 0, 1, 'cat');
  put(s, 0, 1, 1, 'cat');
  put(s, 1, 2, 1, 'cat');
  s.pools[0].cat = 1;
  const n = applyAction(s, { type: 'place', at: idx(2, 2), kind: 'cat' });
  assert.deepEqual(n.phase, { type: 'over', winner: 1, reason: 'three-cats' });
});

test('with all eight pieces on the bed the mover must take one back', () => {
  const s = newGame();
  const spots = [
    [0, 0],
    [0, 2],
    [0, 4],
    [2, 0],
    [2, 4],
    [4, 0],
    [4, 2],
  ];
  for (const [r, c] of spots) put(s, r, c, 0);
  const n = applyAction(s, { type: 'place', at: idx(5, 5), kind: 'kitten' });
  assert.equal(n.phase.type, 'retrieve');
  const done = applyAction(n, { type: 'retrieve', at: idx(0, 0) });
  assert.deepEqual(done.pools[0], { kitten: 0, cat: 1 });
  assert.equal(done.turn, 1);
});

test("the mover retrieves before the opponent's line graduates", () => {
  const s = newGame();
  // Seven light pieces, none in line or near d3; light's last kitten goes on d3.
  for (const [r, c] of [
    [0, 0],
    [4, 0],
    [5, 0],
    [5, 1],
    [5, 4],
    [5, 5],
    [4, 5],
  ] as const) {
    put(s, r, c, 0);
  }
  put(s, 1, 1, 1);
  put(s, 1, 2, 1);
  put(s, 2, 3, 1);
  // d3 boops dark's d4 up to d5, completing b5-c5-d5.
  const n = applyAction(s, { type: 'place', at: idx(3, 3), kind: 'kitten' });
  assert.deepEqual(n.phase, { type: 'retrieve', player: 0 });
  assert.equal(n.board[idx(1, 3)]?.owner, 1, "dark's line is still on the bed");
  const after = applyAction(n, { type: 'retrieve', at: idx(0, 0) });
  assert.equal(after.board[idx(1, 3)], null, "then dark's line graduates");
  assert.equal(after.pools[1].cat, 3);
  assert.equal(after.turn, 1);
});

test('all eight cats on the bed wins', () => {
  const s = newGame();
  s.pools[0] = { kitten: 0, cat: 8 };
  const spots = [
    [0, 0],
    [0, 3],
    [2, 0],
    [2, 3],
    [4, 0],
    [4, 3],
    [5, 5],
  ];
  for (const [r, c] of spots) put(s, r, c, 0, 'cat');
  const n = applyAction(s, { type: 'place', at: idx(2, 5), kind: 'cat' });
  assert.deepEqual(n.phase, { type: 'over', winner: 0, reason: 'all-cats' });
});

test('piece counts are conserved through random play', () => {
  let s = newGame();
  let rng = 7;
  const rand = () => (rng = (rng * 16807) % 2147483647) / 2147483647;
  for (let turn = 0; turn < 400 && s.phase.type !== 'over'; turn++) {
    const actions = legalActions(s);
    s = applyAction(s, actions[Math.floor(rand() * actions.length)]);
    for (const p of [0, 1] as const) {
      const onBoard = s.board.filter((c) => c && c.owner === p).length;
      const total = onBoard + s.pools[p].kitten + s.pools[p].cat;
      assert.equal(total, 8, `player ${p} at turn ${turn}: ${kinds(s.board)}`);
    }
  }
});

test('bot takes an immediate win', () => {
  const s = newGame();
  put(s, 2, 1, 0, 'cat');
  put(s, 2, 2, 0, 'cat');
  s.pools[0].cat = 1;
  for (const level of LEVEL_NAMES) {
    const { action } = pick(s, level);
    const n = applyAction(s, action);
    assert.equal(n.phase.type, 'over', `${level} chose ${JSON.stringify(action)}`);
  }
});

test('every level blocks an immediate cat threat', () => {
  const s = newGame();
  put(s, 2, 0, 1, 'cat');
  put(s, 2, 1, 1, 'cat');
  s.pools[1].cat = 1;
  for (const level of LEVEL_NAMES) {
    for (let trial = 0; trial < 5; trial++) {
      const { action } = pick(s, level);
      const n = applyAction(s, action);
      const reply = legalActions(n).some((a) => applyAction(n, a).phase.type === 'over');
      assert.equal(reply, false, `${level} chose ${JSON.stringify(action)}`);
    }
  }
});

/** The evaluation written plainly, one side at a time, to check the optimized one. */
function referenceEvaluate(s: GameState, me: Player): number {
  const centrality = (i: number) => {
    const d = Math.max(Math.abs(Math.floor(i / 6) - 2.5), Math.abs((i % 6) - 2.5));
    return Math.round((2.5 - d) * 2);
  };
  const side = (p: Player) => {
    let score = s.pools[p].cat * 100;
    s.board.forEach((cell, i) => {
      if (cell?.owner === p) score += cell.kind === 'cat' ? 100 + centrality(i) * 2 : centrality(i);
    });
    for (const w of WINDOWS) {
      const cells = w.map((i) => s.board[i]);
      const mine = cells.filter((c) => c?.owner === p);
      const cats = mine.filter((c) => c!.kind === 'cat').length;
      if (mine.length === 2 && cells.includes(null)) score += cats === 2 ? 60 : 12 + cats * 6;
    }
    return score;
  };
  return side(me) - side(me === 0 ? 1 : 0);
}

test('optimized evaluation matches the plain one', () => {
  for (const s of randomPositions(200, 5)) {
    for (const p of [0, 1] as const) {
      assert.equal(evaluate(s, p), referenceEvaluate(s, p), kinds(s.board));
    }
  }
});

/** Plain minimax with the same scoring rules as the bot, for checking its optimizations. */
function referenceValue(s: GameState, depth: number, ply = 0): number {
  const me = decider(s);
  if (s.phase.type === 'over') return s.phase.winner === me ? 1_000_000 - ply : ply - 1_000_000;
  if (depth <= 0 && s.phase.type === 'place') return evaluate(s, me);
  const nextDepth = s.phase.type === 'place' ? depth - 1 : depth;
  let best = -Infinity;
  for (const a of legalActions(s)) {
    const child = applyAction(s, a);
    const v = referenceValue(child, nextDepth, ply + 1);
    best = Math.max(best, decider(child) === me ? v : -v);
  }
  return best;
}

/** Textbook alpha-beta: no table, no PVS, no killers. Validated against `referenceValue`. */
function referenceAlphaBeta(
  s: GameState,
  depth: number,
  alpha = -Infinity,
  beta = Infinity,
  ply = 0,
): number {
  const me = decider(s);
  if (s.phase.type === 'over') return s.phase.winner === me ? 1_000_000 - ply : ply - 1_000_000;
  if (depth <= 0 && s.phase.type === 'place') return evaluate(s, me);
  const nextDepth = s.phase.type === 'place' ? depth - 1 : depth;
  const children = legalActions(s)
    .map((a) => applyAction(s, a))
    .map((child) => ({ child, order: evaluate(child, me) }))
    .sort((x, y) => y.order - x.order);
  let best = -Infinity;
  for (const { child } of children) {
    const v =
      decider(child) === me
        ? referenceAlphaBeta(child, nextDepth, alpha, beta, ply + 1)
        : -referenceAlphaBeta(child, nextDepth, -beta, -alpha, ply + 1);
    best = Math.max(best, v);
    alpha = Math.max(alpha, v);
    if (alpha >= beta) break;
  }
  return best;
}

function randomPositions(count: number, seed: number): GameState[] {
  let rng = seed;
  const rand = () => (rng = (rng * 16807) % 2147483647) / 2147483647;
  const out: GameState[] = [];
  while (out.length < count) {
    let s = newGame();
    const plies = 4 + Math.floor(rand() * 30);
    for (let i = 0; i < plies && s.phase.type !== 'over'; i++) {
      const actions = legalActions(s);
      s = applyAction(s, actions[Math.floor(rand() * actions.length)]);
    }
    if (s.phase.type !== 'over') out.push(s);
  }
  return out;
}

test('reference alpha-beta agrees with plain minimax', () => {
  for (const s of randomPositions(6, 37)) {
    assert.equal(referenceAlphaBeta(s, 3), referenceValue(s, 3), kinds(s.board));
  }
});

test('optimized search agrees with reference alpha-beta', () => {
  // Transpositions only start to matter around depth 4, so go at least that deep.
  const cases: [number, GameState[]][] = [
    [2, randomPositions(10, 23)],
    [4, randomPositions(5, 41)],
    [5, randomPositions(1, 53)],
  ];
  for (const [depth, positions] of cases) {
    for (const s of positions) {
      const expected = referenceAlphaBeta(s, depth);
      assert.equal(analyze(s, depth), expected, `inner search, depth ${depth}: ${kinds(s.board)}`);
      const { score, action } = chooseAction(s, 'medium', { maxDepth: depth, noise: 0 });
      assert.equal(score, expected, `root search, depth ${depth}: ${kinds(s.board)}`);
      // The chosen move must actually achieve that score, not merely be bounded by it.
      const child = applyAction(s, action);
      const childDepth = s.phase.type === 'place' ? depth - 1 : depth;
      const v = referenceAlphaBeta(child, childDepth, -Infinity, Infinity, 1);
      assert.equal(decider(child) === decider(s) ? v : -v, expected, `chosen move, depth ${depth}`);
    }
  }
});

test('easy and medium search exactly to their depth limit', () => {
  const s = newGame();
  put(s, 2, 2, 1);
  assert.equal(chooseAction(s, 'easy').depth, LEVELS.easy.maxDepth);
  assert.equal(chooseAction(s, 'medium').depth, LEVELS.medium.maxDepth);
});

test('hard deepens until the next depth would overrun its time limit', () => {
  const limit = 1500;
  const finished: number[] = [];
  const start = performance.now();
  const result = chooseAction(newGame(), 'hard', {
    timeMs: limit,
    onDepth: () => finished.push(performance.now() - start),
  });
  const elapsed = performance.now() - start;
  assert.ok(elapsed < limit + 100, `took ${elapsed}ms`);
  assert.ok(result.depth >= 3, `only reached depth ${result.depth}`);
  assert.equal(result.depth, finished.length);
});
