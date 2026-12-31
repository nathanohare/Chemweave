// Enter and Tab in a selected block: the next cell shown, against going cell by cell (ui/next-shown.ts).
import { describe, expect, it } from 'vitest';
import { nextShown, waySize, type Shown } from '../src/ui/next-shown';

describe('Enter and Tab in a selected block with cells that don’t show', () => {
  const sheet = (rows: (r: number) => boolean, cols: (c: number) => boolean, merges: { r1: number; c1: number; r2: number; c2: number }[] = []): Shown & { asked: number } => {
    const s = { asked: 0, rowShut: (r: number) => (s.asked++, rows(r)), colShut: (c: number) => (s.asked++, cols(c)), mergeAt: (r: number, c: number) => merges.find((m) => r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2) };
    return s;
  };
  /** Going cell by cell, as the plain rule says it. */
  const plain = (s: Shown, box: { r1: number; c1: number; r2: number; c2: number }, down: boolean, i: number, dir: 1 | -1): number => {
    const h = box.r2 - box.r1 + 1, w = box.c2 - box.c1 + 1, size = h * w;
    for (; i >= 0 && i < size; i += dir) {
      const r = box.r1 + (down ? i % h : Math.floor(i / w)), c = box.c1 + (down ? Math.floor(i / h) : i % w), m = s.mergeAt(r, c);
      if (!s.rowShut(r) && !s.colShut(c) && (!m || (m.r1 === r && m.c1 === c))) return i;
    }
    return i;
  };
  it('go to the same cell as one by one', () => {
    const s = sheet((r) => r === 2 || r === 3 || r === 9, (c) => c === 1 || c === 5, [{ r1: 4, c1: 2, r2: 6, c2: 4 }, { r1: 0, c1: 0, r2: 1, c2: 0 }, { r1: 7, c1: 6, r2: 12, c2: 9 }]);
    for (const box of [{ r1: 0, c1: 0, r2: 9, c2: 7 }, { r1: 5, c1: 3, r2: 8, c2: 7 }, { r1: 2, c1: 0, r2: 3, c2: 7 }, { r1: 0, c1: 5, r2: 9, c2: 5 }]) for (const down of [true, false]) for (const dir of [1, -1] as const) {
      const size = waySize({ box, down });
      for (let i = 0; i < size; i++) expect([box, down, dir, i, nextShown(s, { box, down }, i, dir)]).toEqual([box, down, dir, i, plain(s, box, down, i, dir)]);
    }
  });
  it('do not go through every hidden cell of a sheet', () => {
    const all = { r1: 0, c1: 0, r2: 1048575, c2: 16383 };
    const rows = sheet((r) => r > 0, () => false), cols = sheet(() => false, (c) => c > 0);
    expect(nextShown(rows, { box: all, down: false }, 16384, 1)).toBe(waySize({ box: all, down: false }));
    expect(nextShown(cols, { box: all, down: true }, 1048576, 1)).toBe(waySize({ box: all, down: true }));
    const none = sheet(() => false, () => true);
    expect(nextShown(none, { box: all, down: false }, 5, 1)).toBe(waySize({ box: all, down: false }));
    const merged = sheet(() => false, () => false, [all]);
    expect(nextShown(merged, { box: all, down: false }, 1, 1)).toBe(waySize({ box: all, down: false }));
    expect(Math.max(rows.asked, cols.asked, none.asked, merged.asked)).toBeLessThan(5_000_000);
  });
});
