import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyAction,
  idx,
  legalActions,
  newGame,
  type GameState,
  type Kind,
  type Player,
} from './engine.ts';
import {
  cellName,
  lineRef,
  movetext,
  parseCell,
  parseMovetext,
  parseTags,
  plyParts,
  recordOf,
  walkthrough,
  toPgn,
  type Ply,
} from './notation.ts';

let id = 5000;
function put(s: GameState, cell: string, owner: Player, kind: Kind = 'kitten'): void {
  s.board[parseCell(cell)!] = { id: id++, owner, kind };
  s.pools[owner][kind]--;
}

function randomGame(seed: number, maxActions = 400): GameState[] {
  let rng = seed;
  const rand = () => (rng = (rng * 16807) % 2147483647) / 2147483647;
  let s = newGame();
  const history = [s];
  while (s.phase.type !== 'over' && history.length < maxActions) {
    const actions = legalActions(s);
    s = applyAction(s, actions[Math.floor(rand() * actions.length)]);
    history.push(s);
  }
  return history;
}

const position = (s: GameState) =>
  JSON.stringify([s.board.map((c) => c && [c.owner, c.kind]), s.pools, s.turn, s.phase]);

test('cell names match the board labels', () => {
  assert.equal(cellName(idx(5, 0)), 'a1');
  assert.equal(cellName(idx(0, 5)), 'f6');
  for (let i = 0; i < 36; i++) assert.equal(parseCell(cellName(i)), i);
});

test('random games survive a round trip through notation', () => {
  const seen = { prefix: 0, prefixChoice: 0, ownChoice: 0, retrieve: 0, end: 0 };
  for (let seed = 1; seed <= 60; seed++) {
    const history = randomGame(seed);
    const plies = recordOf(history);
    for (const p of plies) {
      if (p.prefix) seen.prefix++;
      if (p.prefix?.options) seen.prefixChoice++;
      if (p.own?.options) seen.ownChoice++;
      if (p.retrieve !== undefined) seen.retrieve++;
      if (p.end) seen.end++;
    }
    const text = toPgn(history, {});
    const parsed = parseMovetext(text);
    assert.ok(parsed.ok, `seed ${seed}: ${!parsed.ok && parsed.error}\n${text}`);
    const replayed = parsed.history;
    assert.equal(
      position(replayed[replayed.length - 1]),
      position(history[history.length - 1]),
      `seed ${seed}`,
    );
    assert.equal(toPgn(replayed, {}), text, `seed ${seed}`);
  }
  // Make sure random play actually exercised every part of the notation.
  for (const [k, n] of Object.entries(seen)) assert.ok(n > 0, `never saw ${k}`);
});

test('a game saved at any point, even mid-turn, loads back to the same position', () => {
  for (const seed of [2, 5, 9]) {
    const history = randomGame(seed);
    for (let n = 1; n <= history.length; n++) {
      const partial = history.slice(0, n);
      const parsed = parseMovetext(toPgn(partial, {}));
      assert.ok(parsed.ok, `seed ${seed} at ${n}: ${!parsed.ok && parsed.error}`);
      assert.equal(position(parsed.history[parsed.history.length - 1]), position(partial[n - 1]));
    }
  }
});

test('movetext has one turn per line, with the result in the next free slot', () => {
  const lines = (history: GameState[]) => toPgn(history, {}).split('\n\n')[1].trimEnd();
  const start = newGame();
  assert.equal(lines([start]), '1. *');
  const c4 = applyAction(start, { type: 'place', at: parseCell('c4')!, kind: 'kitten' });
  assert.equal(lines([start, c4]), '1. c4 *');
  const d3 = applyAction(c4, { type: 'place', at: parseCell('d3')!, kind: 'kitten' });
  assert.equal(lines([start, c4, d3]), '1. c4 d3\n2. *');

  const finished = randomGame(4);
  const text = lines(finished);
  assert.match(text, /# (1-0|0-1)$/);
  for (const line of text.split('\n')) assert.match(line, /^\d+\. \S+( \S+)?( (1-0|0-1|\*))?$/);
});

test('tags are read back, including escaped quotes', () => {
  const pgn = toPgn([newGame()], { Event: 'Böp', Dark: 'B "the" bot' });
  assert.deepEqual(parseTags(pgn), { Event: 'Böp', Dark: 'B "the" bot', Result: '*' });
});

test('walking through a game steps through each part of the notation in order', () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const history = randomGame(seed);
    const { plies, frames } = walkthrough(history);
    const parts = plies.flatMap((p, ply) => plyParts(p).map(({ part }) => `${ply}:${part}`));
    assert.deepEqual(
      frames.slice(1).map((f) => `${f.ply}:${f.part}`),
      parts,
      `seed ${seed}`,
    );

    // Every real position is a frame, in order, and the walk ends on the latest one.
    const real = frames.filter((f) => history.includes(f.state)).map((f) => f.state);
    assert.deepEqual(real, history, `seed ${seed}`);

    for (const [k, { state, part }] of frames.entries()) {
      for (const p of [0, 1] as const) {
        const onBed = state.board.filter((c) => c?.owner === p).length;
        const pool = state.pools[p].kitten + state.pools[p].cat;
        assert.equal(onBed + pool, 8, `seed ${seed} frame ${k}: player ${p} pieces`);
      }
      // The frame before a graduation still has the line on the bed.
      const next = frames[k + 1];
      if (next && (next.part === 'own' || next.part === 'prefix')) {
        const ply = plies[next.ply!];
        const line = (next.part === 'own' ? ply.own : ply.prefix)!.line;
        assert.ok(
          line.every((at) => state.board[at]) && line.every((at) => !next.state.board[at]),
          `seed ${seed} frame ${k} (${part})`,
        );
      }
    }
  }
});

test('a line is named by a unique cell, or by its ends when it has none', () => {
  const s = newGame();
  for (const c of ['a1', 'b2', 'd4', 'e5']) put(s, c, 0);
  const n = applyAction(s, { type: 'place', at: parseCell('c3')!, kind: 'kitten' });
  assert.equal(n.phase.type, 'chooseLine');
  const options = n.phase.type === 'chooseLine' ? n.phase.options : [];
  const refs = options.map((line) => lineRef({ line, options })).sort();
  assert.deepEqual(refs, ['a1', 'b2-d4', 'e5']);

  for (const ref of refs) {
    const parsed = parseMovetext(`1. c3=${ref}`, s);
    assert.ok(parsed.ok, ref);
  }
  const ambiguous = parseMovetext('1. c3=d4', s);
  assert.ok(!ambiguous.ok && /several/.test(ambiguous.error));
  const missing = parseMovetext('1. c3 f1', s);
  assert.ok(!missing.ok && /choice is due/.test(missing.error));
  const unfinished = parseMovetext('1. c3', s);
  assert.ok(unfinished.ok, 'a record may stop at a pending choice');
  assert.equal(unfinished.history[unfinished.history.length - 1].phase.type, 'chooseLine');
});

test("an opponent's graduation opens their next ply", () => {
  const s = newGame();
  put(s, 'b5', 1);
  put(s, 'c5', 1);
  put(s, 'd4', 1);
  // d3 boops d4 up to d5, completing dark's b5-c5-d5.
  const history = [s];
  for (const a of [
    { type: 'place', at: parseCell('d3')!, kind: 'kitten' },
    { type: 'place', at: parseCell('a1')!, kind: 'kitten' },
  ] as const) {
    history.push(applyAction(history[history.length - 1], a));
  }
  const plies: Ply[] = recordOf(history);
  assert.equal(movetext(plies), '1. d3 =,a1');
  assert.equal(movetext(recordOf(history.slice(0, 2))), '1. d3 =,');
  assert.ok(parseMovetext('1. d3 =,a1', s).ok);
});

test('pgn includes tags, the result and how the game ended', () => {
  const history = randomGame(3);
  const pgn = toPgn(history, { Event: 'Test', Light: 'A', Dark: 'B "the" bot' });
  assert.match(pgn, /^\[Event "Test"\]\n/);
  assert.match(pgn, /\[Dark "B \\"the\\" bot"\]/);
  assert.match(pgn, /\[Result "(1-0|0-1)"\]/);
  assert.match(pgn, /\[Termination "/);
  assert.ok(parseMovetext(pgn).ok);
});
