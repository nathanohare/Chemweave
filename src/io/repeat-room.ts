// A part of an Office file is stored once, and any number of places may name it: a picture's file, an embedded object, a
// tags part, a header. What is kept as it is (a picture's data) is kept once however many places show it; what each
// place makes things of its own from (a drawing read from its file, a header's paragraphs) is made again for each, so a
// small file could ask for far more than it holds. The readers count what is made again here, and stop at a limit.

import { MAX_COLS } from '../sheet/refs';

/** How much may be made again, from parts of a file used in more than one place. The first use of each always goes through. */
export class RepeatRoom {
  private costs = new Map<string, number>();
  /** The parts that turned out not to be readable: known, so no other use reads one again. */
  readonly damaged = new Set<string>();

  /** What is left; one for all the files that share it (shared()). */
  private room: { left: number };
  constructor(left: number) { this.room = { left }; }

  /** The same room for another file embedded in this one, whose parts have names of their own. */
  shared(): RepeatRoom {
    const of = new RepeatRoom(0);
    of.room = this.room;
    return of;
  }

  /** Whether the part named `key` may be used in one more place: the first time always, then while there is room. `cost` is what one use makes. */
  may(key: string, cost: () => number): boolean {
    const once = this.costs.get(key);
    if (once === undefined) { this.costs.set(key, 1 + cost()); return true; }
    if (once > this.room.left) return false;
    this.room.left -= once;
    return true;
  }

  /** The same for several parts used together: all of them, or none, which takes no room. */
  mayAll(keys: readonly string[], cost: (key: string) => number): boolean {
    const again = keys.reduce((n, k) => n + (this.costs.get(k) ?? 0), 0);
    if (again > this.room.left) return false;
    this.room.left -= again;
    for (const k of keys) if (!this.costs.has(k)) this.costs.set(k, 1 + cost(k));
    return true;
  }

  /** What one use of a part turned out to make, for the uses after it. */
  made(key: string, cost: number): void {
    this.costs.set(key, 1 + cost);
  }
}

/** The most widths, looks, levels... of columns read from a file: 512 whole sheets with one for each column (a workbook with a width and a look for every column of its sheets is common). */
const MOST_COL_SETTINGS = 512 * MAX_COLS;
/** Past them, the columns of each sheet whose settings are still read, A to IV (all an old .xls sheet has), and the most of those. */
const FIRST_COLS = 256, MOST_FIRST_COL_SETTINGS = 128 * MAX_COLS;

/** What is said when some were left out. */
export const COLUMNS_CUT = 'This file sets the widths, formatting, hiding or grouping of a great many columns. On some sheets they were left out past column IV, or for all columns; the cells were read.';

/** The room for what a file says of its sheets' columns: one short range of columns sets all 16,384 of a sheet, so a small file could ask for far more than it holds. */
export class ColumnRoom {
  private left = MOST_COL_SETTINGS;
  private firstLeft = MOST_FIRST_COL_SETTINGS;
  /** Whether some were left out. */
  cut = false;
  /** How many settings were read. */
  taken = 0;

  /** The last column from c1 to c2 there is room for, with `n` settings each, which they then take (c1 - 1 for none). */
  upTo(c1: number, c2: number, n: number): number {
    if (c2 < c1 || !n) return c2;
    let last = c1 - 1 + Math.min(c2 - c1 + 1, Math.floor(this.left / n));
    this.left -= (last - c1 + 1) * n;
    if (last < c2) {
      const more = Math.max(0, Math.min(Math.min(c2, FIRST_COLS - 1) - last, Math.floor(this.firstLeft / n)));
      this.firstLeft -= more * n;
      last += more;
      if (last < c2) this.cut = true;
    }
    this.taken += (last - c1 + 1) * n;
    return last;
  }
}

/** What reading a part's XML again costs, by its size: about what as many things made cost to read. */
export const xmlCost = (bytes: Uint8Array | null | undefined): number => (bytes?.length ?? 0) / 50;
