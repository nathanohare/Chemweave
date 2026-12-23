// A part of an Office file is stored once, and any number of places may name it: a picture's file, an embedded object, a
// tags part, a header. What is kept as it is (a picture's data) is kept once however many places show it; what each
// place makes things of its own from (a drawing read from its file, a header's paragraphs) is made again for each, so a
// small file could ask for far more than it holds. The readers count what is made again here, and stop at a limit.

/** How much may be made again, from parts of a file used in more than one place. The first use of each always goes through. */
export class RepeatRoom {
  private costs = new Map<string, number>();
  /** The parts that turned out not to be readable: known, so no other use reads one again. */
  readonly damaged = new Set<string>();

  constructor(private left: number) {}

  /** Whether the part named `key` may be used in one more place: the first time always, then while there is room. `cost` is what one use makes. */
  may(key: string, cost: () => number): boolean {
    const once = this.costs.get(key);
    if (once === undefined) { this.costs.set(key, 1 + cost()); return true; }
    if (once > this.left) return false;
    this.left -= once;
    return true;
  }

  /** The same for several parts used together: all of them, or none, which takes no room. */
  mayAll(keys: readonly string[], cost: (key: string) => number): boolean {
    const again = keys.reduce((n, k) => n + (this.costs.get(k) ?? 0), 0);
    if (again > this.left) return false;
    this.left -= again;
    for (const k of keys) if (!this.costs.has(k)) this.costs.set(k, 1 + cost(k));
    return true;
  }

  /** What one use of a part turned out to make, for the uses after it. */
  made(key: string, cost: number): void {
    this.costs.set(key, 1 + cost);
  }
}

/** What reading a part's XML again costs, by its size: about what as many things made cost to read. */
export const xmlCost = (bytes: Uint8Array | null | undefined): number => (bytes?.length ?? 0) / 50;
