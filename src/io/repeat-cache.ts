// What a writer made once for a drawing used again in the same file (a structure pasted twice in a Word file, or on
// several slides): its picture and ChemDraw data are the same each time, so one save makes them once. Kept small: the
// key is a fingerprint of the drawing, not the drawing, and the values kept have a count and a total size.

/** The most results one save keeps, and the most bytes they hold in all (a picture's PNG, SVG and EMF, or a CDX). */
const MOST_KEPT = 256, MOST_BYTES = 64 * 1024 * 1024;

/**
 * A short key for some text: its length and two different 32-bit hashes of it (64 bits to tell texts apart, so two
 * drawings are not taken for each other, and a key a few bytes long however long the drawing is).
 */
export function textKey(text: string): string {
  let a = 0x811c9dc5, b = 0x9747b28c;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995);
    b ^= b >>> 15;
  }
  return `${text.length}|${a >>> 0}|${b >>> 0}`;
}

/**
 * Results kept by key for one save. A result that failed (nothing made, or a throw) is never kept, so the next use
 * asks again; one made while the cache is full is returned and not kept.
 */
export class RepeatCache<T> {
  private made = new Map<string, Promise<T | null | undefined>>();
  private bytes = 0;

  constructor(private sizeOf: (value: T) => number) {}

  /** The result for `key` (null: not worth keeping a result for), made by `make` when none is kept. A throw is passed on. */
  async get(key: string | null, make: () => Promise<T | null | undefined> | T | null | undefined): Promise<T | null | undefined> {
    if (key === null) return make();
    const had = this.made.get(key);
    if (had) {
      let got: T | null | undefined;
      try { got = await had; } catch { got = undefined; }
      // (one that failed has been dropped: this use asks again)
      if (got) return got;
    }
    const mine = (async () => make())();
    if (this.made.size < MOST_KEPT) {
      this.made.set(key, mine);
      mine.then((v) => {
        if (this.made.get(key) !== mine) return;
        const size = v ? this.sizeOf(v) : 0;
        if (!v || this.bytes + size > MOST_BYTES) this.made.delete(key);
        else this.bytes += size;
      }, () => { if (this.made.get(key) === mine) this.made.delete(key); });
    }
    return mine;
  }
}

/** The most characters a TextAnswers holds, its texts and what they gave together. */
const MOST_CHARS = 1_000_000;

/**
 * What was worked out from a text (whether a file's markup can be written back), kept for the next time the same text
 * comes. It holds MOST_CHARS characters in all, over every file saved: past that it starts again, and a text longer than
 * that by itself is worked out each time.
 */
export class TextAnswers<T> {
  private made = new Map<string, T>();
  private chars = 0;

  /** `sizeOf`: the characters an answer holds itself (0 for a yes or no). */
  constructor(private sizeOf: (answer: T) => number = () => 0) {}

  get(text: string, make: () => T): T {
    if (this.made.has(text)) return this.made.get(text)!;
    const answer = make();
    // (a hundred for the entry itself, so many short ones have an end too)
    const size = text.length + this.sizeOf(answer) + 100;
    if (size > MOST_CHARS) return answer;
    if (this.chars + size > MOST_CHARS) { this.made.clear(); this.chars = 0; }
    // (a copy: a piece cut out of a longer text holds on to all of that text)
    this.made.set(JSON.parse(JSON.stringify(text)) as string, answer);
    this.chars += size;
    return answer;
  }
}
