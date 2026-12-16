/*
 * Böp notation, one token per ply:
 *
 *   [ "=" [line] "," ]  graduating this player's line that the previous ply created
 *   [ "C" ] square      the placement; C marks a cat
 *   [ "=" [line] ]      graduating the player's own line created by this placement
 *   [ "^" square ]      retrieving a piece when all eight are on the bed
 *   [ "#" ]             the placement ended the game; the result says who won
 *
 *   line := (nothing, if forced) | square (one cell identifies it) | square "-" square (its ends)
 *
 * Written one turn per line, e.g.
 *
 *   1. c4 d3
 *   2. Cd4=b2-d4 =,e4
 *   3. Cc3^a1 d5# 0-1
 */
import {
  applyAction,
  col,
  decider,
  isLegal,
  newGame,
  row,
  SIZE,
  type Action,
  type ActionLog,
  type GameState,
  type Kind,
  type Player,
  type Pool,
  type Removal,
} from './engine.ts';

export const cellName = (i: number) => `${'abcdef'[col(i)]}${SIZE - row(i)}`;

export function parseCell(name: string): number | null {
  const m = /^([a-f])([1-6])$/.exec(name);
  return m ? (SIZE - Number(m[2])) * SIZE + (m[1].charCodeAt(0) - 97) : null;
}

const byFileThenRank = (a: number, b: number) => col(a) - col(b) || row(b) - row(a);
const sameCells = (a: number[], b: number[]) =>
  a.length === b.length && a.every((c) => b.includes(c));

export interface Graduation {
  line: number[];
  /** The lines the owner chose between, or null when the graduation was forced. */
  options: number[][] | null;
}

export interface Ply {
  player: Player;
  /** This player's line that graduated because of the previous ply. */
  prefix?: Graduation;
  /** Absent only for a final ply whose placement hasn't happened yet. */
  place?: { at: number; kind: Kind };
  own?: Graduation;
  retrieve?: number;
  end?: boolean;
}

/** The shortest unambiguous name for `line` among the lines its owner could choose. */
export function lineRef(g: Graduation): string {
  if (!g.options || g.options.length < 2) return '';
  const cells = [...g.line].sort(byFileThenRank);
  const others = g.options.filter((o) => !sameCells(o, g.line));
  const unique = cells.find((c) => others.every((o) => !o.includes(c)));
  if (unique !== undefined) return cellName(unique);
  return `${cellName(cells[0])}-${cellName(cells[cells.length - 1])}`;
}

/** Finds the option a line reference names, or explains why it can't. */
function resolveLine(ref: string, options: number[][]): number | string {
  if (ref === '') return `${options.length} lines to choose from; name one`;
  const cells = ref.split('-').map(parseCell);
  const matches = options.flatMap((o, k) => {
    const ends = [...o].sort(byFileThenRank);
    const hit =
      cells.length === 1
        ? o.includes(cells[0]!)
        : sameCells([ends[0], ends[ends.length - 1]], cells as number[]);
    return hit ? [k] : [];
  });
  if (matches.length === 1) return matches[0];
  return matches.length === 0 ? `no line matches ${ref}` : `${ref} matches several lines`;
}

/** The pieces removed during one action, split into each graduated line and retrieval. */
function removalGroups(log: ActionLog): Removal[][] {
  const out: Removal[][] = [];
  for (const r of log.removed) {
    const last = out[out.length - 1];
    if (last && r.reason === 'graduate' && last[0].reason === 'graduate' && last.length < 3) {
      last.push(r);
    } else {
      out.push([r]);
    }
  }
  return out;
}

/** A section of a ply's notation, each of which is its own step when walking through. */
export type Part = 'prefix' | 'place' | 'own' | 'retrieve';

/** One step of a game walkthrough. */
export interface Frame {
  /**
   * The position on show. One action can böp and graduate several lines at once, so
   * positions between those events are rebuilt from the action's log.
   */
  state: GameState;
  /** The ply and the part of it this frame shows; null for the starting position. */
  ply: number | null;
  part: Part | null;
}

/** Groups a game's history into plies, and into frames for stepping through it. */
export function walkthrough(history: GameState[]): { plies: Ply[]; frames: Frame[] } {
  const plies: Ply[] = [];
  const frames: Frame[] = [{ state: history[0], ply: null, part: null }];
  let current: Ply | null = null;
  let pending: { owner: Player; grad: Graduation } | null = null;
  for (let i = 1; i < history.length; i++) {
    const prev = history[i - 1];
    const s = history[i];
    const { log, phase } = s;
    const groups = removalGroups(log);

    // Work forwards from the position before anything left the bed.
    const board = s.board.slice();
    const pools: [Pool, Pool] = [{ ...s.pools[0] }, { ...s.pools[1] }];
    for (const r of log.removed) {
      board[r.at] = r.piece;
      pools[r.piece.owner].cat--;
    }
    const frame = (part: Part, ply: number, last: boolean) =>
      frames.push({
        state: last ? s : { ...s, board: board.slice(), pools: [{ ...pools[0] }, { ...pools[1] }] },
        ply,
        part,
      });

    if (log.placed && log.placedAt !== null) {
      current = {
        player: log.placed.owner,
        place: { at: log.placedAt, kind: log.placed.kind },
      };
      if (pending) current.prefix = pending.grad;
      pending = null;
      plies.push(current);
      frame('place', plies.length - 1, groups.length === 0);
    }

    const chosen = prev.phase.type === 'chooseLine' ? prev.phase.options : null;
    for (const [k, group] of groups.entries()) {
      for (const r of group) {
        board[r.at] = null;
        pools[r.piece.owner].cat++;
      }
      const owner = group[0].piece.owner;
      const last = k === groups.length - 1;
      if (group[0].reason === 'retrieve') {
        current!.retrieve = group[0].at;
        frame('retrieve', plies.length - 1, last);
        continue;
      }
      // A choice graduates its line first; anything after it in the same action was forced.
      const grad = { line: group.map((r) => r.at), options: k === 0 ? chosen : null };
      if (current && owner === current.player) {
        current.own = grad;
        frame('own', plies.length - 1, last);
      } else {
        pending = { owner, grad };
        frame('prefix', plies.length, last);
      }
    }
    if (phase.type === 'over' && current) current.end = true;
  }
  if (pending) {
    plies.push({ player: pending.owner, prefix: pending.grad });
  }
  return { plies, frames };
}

export function recordOf(history: GameState[]): Ply[] {
  return walkthrough(history).plies;
}

/** A ply's notation split into its parts, in order. */
export function plyParts(p: Ply): { part: Part; text: string }[] {
  const out: { part: Part; text: string }[] = [];
  if (p.prefix) out.push({ part: 'prefix', text: `=${lineRef(p.prefix)},` });
  if (p.place) {
    out.push({ part: 'place', text: (p.place.kind === 'cat' ? 'C' : '') + cellName(p.place.at) });
    if (p.own) out.push({ part: 'own', text: `=${lineRef(p.own)}` });
    if (p.retrieve !== undefined) out.push({ part: 'retrieve', text: `^${cellName(p.retrieve)}` });
    if (p.end) out[out.length - 1].text += '#';
  }
  return out;
}

export function plyText(p: Ply): string {
  return plyParts(p)
    .map((x) => x.text)
    .join('');
}

export interface NumberedPly {
  /** The move number, shown before Light's plies. */
  number: number;
  ply: Ply;
  text: string;
}

export function numberedPlies(plies: Ply[]): NumberedPly[] {
  let number = 0;
  return plies.map((ply, i) => {
    if (ply.player === 0 || i === 0) number++;
    return { number, ply, text: plyText(ply) };
  });
}

export function movetext(plies: Ply[]): string {
  return numberedPlies(plies)
    .map(({ number, ply, text }, i) =>
      ply.player === 0 ? `${number}. ${text}` : i === 0 ? `${number}... ${text}` : text,
    )
    .join(' ');
}

export function resultOf(s: GameState): string {
  return s.phase.type === 'over' ? (s.phase.winner === 0 ? '1-0' : '0-1') : '*';
}

/** A word of movetext; `ply` indexes into the record for words that are plies. */
export interface Word {
  text: string;
  ply?: number;
}

/**
 * Movetext with one turn per line. The result sits where the next ply would go, so an
 * unfinished game ends in `*` on Dark's side of the last line or on a fresh numbered line.
 */
export function movetextLines(history: GameState[], plies: Ply[] = recordOf(history)): Word[][] {
  const numbered = numberedPlies(plies);
  const lines: Word[][] = [];
  numbered.forEach(({ number, ply, text }, i) => {
    if (ply.player === 0 || i === 0) {
      lines.push([{ text: `${number}${ply.player === 0 ? '.' : '...'}` }]);
    }
    lines[lines.length - 1].push({ text, ply: i });
  });

  const last = history[history.length - 1];
  const result = { text: resultOf(last) };
  const final = numbered[numbered.length - 1];
  const midPly =
    (last.phase.type === 'chooseLine' || last.phase.type === 'retrieve') &&
    decider(last) === last.turn;
  if (!final) {
    lines.push([{ text: '1.' }, result]);
  } else if (last.phase.type !== 'over' && final.ply.player === 1 && final.ply.place && !midPly) {
    lines.push([{ text: `${final.number + 1}.` }, result]);
  } else {
    lines[lines.length - 1].push(result);
  }
  return lines;
}

/** Tag pairs, including the result and how the game ended. */
export function pgnTags(history: GameState[], tags: Record<string, string>): string[] {
  const last = history[history.length - 1];
  const all: Record<string, string> = { ...tags, Result: resultOf(last) };
  if (last.phase.type === 'over') {
    all.Termination =
      last.phase.reason === 'three-cats' ? 'Three cats in a row' : 'All eight cats on the bed';
  }
  return Object.entries(all).map(([k, v]) => `[${k} "${v.replace(/["\\]/g, '\\$&')}"]`);
}

export function toPgn(history: GameState[], tags: Record<string, string>): string {
  const moves = movetextLines(history).map((line) => line.map((w) => w.text).join(' '));
  return `${pgnTags(history, tags).join('\n')}\n\n${moves.join('\n')}\n`;
}

export function parseTags(text: string): Record<string, string> {
  const tags: Record<string, string> = {};
  for (const m of text.matchAll(/\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]/g)) {
    tags[m[1]] = m[2].replace(/\\(.)/g, '$1');
  }
  return tags;
}

const SQ = '[a-f][1-6]';
const LINE = `${SQ}(?:-${SQ})?`;
const TOKEN = new RegExp(
  `^(?:(=)(${LINE})?,)?(?:(C)?(${SQ})(?:(=)(${LINE})?)?(?:\\^(${SQ}))?(#)?)?$`,
);

export type ParseResult = { ok: true; history: GameState[] } | { ok: false; error: string };

/**
 * Replays movetext (tag pairs, comments, move numbers and results are ignored). Choices must
 * be named; markers for forced graduations and the final `#` are optional. A record may stop
 * anywhere, even mid-turn, and the game picks up from there.
 */
export function parseMovetext(text: string, start: GameState = newGame()): ParseResult {
  const tokens = text
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/;[^\n]*/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^\d+\.+/, ''))
    .filter((t) => t && !['1-0', '0-1', '*'].includes(t));

  let s = start;
  const history = [s];
  const apply = (a: Action) => {
    if (!isLegal(s, a)) throw new Error(`illegal ${a.type}`);
    s = applyAction(s, a);
    history.push(s);
  };
  const choose = (ref: string | undefined) => {
    if (s.phase.type !== 'chooseLine') return;
    const k = resolveLine(ref ?? '', s.phase.options);
    if (typeof k === 'string') throw new Error(k);
    apply({ type: 'chooseLine', option: k });
  };

  for (const [i, token] of tokens.entries()) {
    const fail = (why: string): ParseResult => ({ ok: false, error: `${token}: ${why}` });
    const last = i === tokens.length - 1;
    const m = TOKEN.exec(token);
    if (!m) return fail('not a move');
    const [, prefixMark, prefixRef, cat, at, ownMark, ownRef, retrieve] = m;
    try {
      if (s.phase.type === 'over') return fail('the game is already over');
      if (s.phase.type === 'chooseLine') {
        if (!prefixMark) return fail('a line choice is due first, written =line,');
        choose(prefixRef);
      } else if (prefixRef) {
        return fail('no line choice is due');
      }
      if (!at) {
        if (last) break;
        return fail('missing placement');
      }
      const mover = s.turn;
      apply({ type: 'place', at: parseCell(at)!, kind: cat ? 'cat' : 'kitten' });
      if (s.phase.type === 'chooseLine' && s.phase.player === mover) {
        if (ownMark) choose(ownRef);
        else if (last && !retrieve) break;
        else return fail('a line choice is due, written =line');
      } else if (ownRef) {
        return fail('no line choice is due');
      }
      if (s.phase.type === 'retrieve') {
        if (retrieve) apply({ type: 'retrieve', at: parseCell(retrieve)! });
        else if (last) break;
        else return fail('all eight pieces are on the bed; retrieve one with ^square');
      } else if (retrieve) {
        return fail('no retrieval is due');
      }
    } catch (e) {
      return fail((e as Error).message);
    }
  }
  return { ok: true, history };
}
