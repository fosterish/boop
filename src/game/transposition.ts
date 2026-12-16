export const EXACT = 1;
export const LOWER = 2;
export const UPPER = 3;

export type Bound = typeof EXACT | typeof LOWER | typeof UPPER;

/**
 * A fixed-size hash table of search results, stored in parallel typed arrays so it costs a
 * predictable amount of memory and no garbage. Slots are indexed by the low hash bits and
 * verified against the full 64-bit key.
 */
export class TranspositionTable {
  readonly size: number;
  private readonly mask: number;
  private readonly keyLo: Uint32Array;
  private readonly keyHi: Uint32Array;
  readonly score: Int32Array;
  readonly depth: Int16Array;
  readonly flag: Uint8Array;
  readonly move: Int16Array;
  private readonly age: Uint8Array;
  private generation = 0;

  constructor(bits: number) {
    this.size = 1 << bits;
    this.mask = this.size - 1;
    this.keyLo = new Uint32Array(this.size);
    this.keyHi = new Uint32Array(this.size);
    this.score = new Int32Array(this.size);
    this.depth = new Int16Array(this.size);
    this.flag = new Uint8Array(this.size);
    this.move = new Int16Array(this.size);
    this.age = new Uint8Array(this.size);
  }

  clear(): void {
    this.flag.fill(0);
  }

  /** Marks entries from earlier searches as replaceable. */
  newSearch(): void {
    this.generation = (this.generation + 1) & 0xff;
  }

  /** Returns the slot holding this position, or -1. */
  probe(lo: number, hi: number): number {
    const i = lo & this.mask;
    return this.flag[i] !== 0 && this.keyLo[i] === lo && this.keyHi[i] === hi ? i : -1;
  }

  store(lo: number, hi: number, depth: number, flag: Bound, score: number, move: number): void {
    const i = lo & this.mask;
    // Keep a deeper result from the current search over a shallower one for another position.
    if (
      this.flag[i] !== 0 &&
      this.age[i] === this.generation &&
      (this.keyLo[i] !== lo || this.keyHi[i] !== hi) &&
      this.depth[i] > depth
    ) {
      return;
    }
    this.keyLo[i] = lo;
    this.keyHi[i] = hi;
    this.depth[i] = depth;
    this.flag[i] = flag;
    this.score[i] = score;
    this.move[i] = move;
    this.age[i] = this.generation;
  }
}
