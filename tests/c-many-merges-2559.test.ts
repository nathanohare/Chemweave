// @vitest-environment jsdom
// Merged cells in a file (coordinators #2559): very many of them, or some over others, must not stop the sheet.
import { describe, expect, it } from 'vitest';
import { unzipSync, zipSync } from 'fflate';
import { Workbook } from '../src/sheet/workbook';
import * as sheets from '../src/sheet/workbook';
import { parseRange, rangesOverlap, type Range } from '../src/sheet/refs';
import { readXlsx, writeXlsx } from '../src/io/xlsx';

const R = (ref: string): Range => parseRange(ref)!;
const isUnder = (m: Range, r: number, c: number): boolean => r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2;

describe('A sheet with very many merged cells', () => {
  it('is filled without going through every row of each', () => {
    const s = new Workbook().sheets[0];
    // (40 blocks of a million rows each, side by side: row by row, forty million)
    s.setMerges(Array.from({ length: 40 }, (_, k) => ({ r1: 1, c1: 2 + 2 * k, r2: 1_048_575, c2: 3 + 2 * k })));
    s.setCell(0, 0, { input: '1' });
    const t = Date.now();
    const under = s.underMerge({ r1: 0, c1: 0, r2: 1_048_575, c2: 16_383 });
    expect([under(1, 2), under(1, 3), under(2, 2), under(0, 2), under(1_048_575, 81), under(5, 82)]).toEqual([false, true, true, false, true, false]);
    expect(Date.now() - t).toBeLessThan(1000);
  });

  it('grows a selection by every block it touches, and by those it touches then', () => {
    const s = new Workbook().sheets[0], sel = R('A1:B1');
    // (blocks of two rows in turn in columns A and B, each half a row pair further down, from the bottom up: one more touched by each)
    s.setMerges(Array.from({ length: 30_000 }, (_, k) => ({ r1: k, c1: k % 2, r2: k + 1, c2: k % 2 })).reverse());
    const t = Date.now();
    expect(sheets.growToMerges(s, sel)).toEqual({ r1: 0, c1: 0, r2: 30_000, c2: 1 });
    expect(Date.now() - t).toBeLessThan(1000);
    s.setMerges(['C3:D4', 'D5:F5', 'F6:F9', 'H1:H2'].map(R));
    expect(['A1:B2', 'C4:C4', 'F9:G9', 'H2:H2', 'G1:G9'].map((x) => sheets.growToMerges(s, R(x)))).toEqual(['A1:B2', 'C3:D4', 'F6:G9', 'H1:H2', 'G1:G9'].map(R));
    s.setMerges(['C3:D4', 'D4:F5', 'F5:F9'].map(R));
    expect(sheets.growToMerges(s, R('C3'))).toEqual(R('C3:F9'));
  });

  it('finds the cell each value is under among many tall blocks', () => {
    const s = new Workbook().sheets[0];
    s.setMerges(Array.from({ length: 8000 }, (_, k) => ({ r1: 100 * Math.floor(k / 80), c1: 2 * (k % 80), r2: 100 * Math.floor(k / 80) + 90, c2: 2 * (k % 80) + 1 })));
    const t = Date.now();
    let n = 0; for (let r = 0; r < 10_000; r += 7) for (let c = 0; c < 170; c++) if (s.mergeAt(r, c)) n++;
    expect(n).toBeGreaterThan(200_000);
    expect(Date.now() - t).toBeLessThan(1500);
  });

  it('finds the block of every cell', () => {
    // (blocks that touch, one row, one column, one inside the turn of others)
    const list = ['A1:B2', 'C1:C5', 'D1:H1', 'A3:B3', 'A4:A9', 'D2:F4', 'G2:H9', 'B4:B5', 'XFC1:XFD3', 'D6:F6'].map(R), at = sheets.mergeFinder(list);
    for (let r = 0; r < 12; r++) for (const c of [0, 1, 2, 3, 4, 5, 6, 7, 8, 16_381, 16_382, 16_383]) expect(at(r, c), `${r},${c}`).toBe(list.find((m) => isUnder(m, r, c)) ?? null);
  });
});

describe('Merged cells over other merged cells in a file', () => {
  it('are left out and said, the first of them kept', async () => {
    const book = new Workbook();
    book.sheets[0].setCell(0, 0, { input: '1' });
    book.sheets[0].setMerges([R('A3:B4')]);
    const zip = unzipSync(await writeXlsx(book, { box: () => ({ w: 60, h: 40 }), picture: async () => null })), name = 'xl/worksheets/sheet1.xml', xml = new TextDecoder().decode(zip[name]);
    zip[name] = new TextEncoder().encode(xml.replace('<mergeCell ref="A3:B4"/>', '<mergeCell ref="A3:B4"/><mergeCell ref="B4:C9"/><mergeCell ref="C3:D3"/><mergeCell ref="A5:B6"/>'));
    const got = await readXlsx(zipSync(zip));
    expect(got.book.sheets[0].merges).toEqual(['A3:B4', 'C3:D3', 'A5:B6'].map(R));
    expect(got.warnings.join(' ')).toContain('merged cells over other merged cells');
  });

  it('leave no two that overlap, however many there are, and none out that lies clear', () => {
    // (a fixed run of numbers, so that the test is the same each time)
    let seed = 7; const next = (n: number): number => (seed = (seed * 48_271) % 2_147_483_647) % n;
    for (let i = 0; i < 60; i++) {
      const list = Array.from({ length: 25 }, () => { const r1 = next(20), c1 = next(12); return { r1, c1, r2: r1 + next(5), c2: c1 + next(4) }; }), kept = sheets.mergesApart(list);
      expect(kept.some((a, x) => kept.some((b, y) => x !== y && rangesOverlap(a, b)))).toBe(false);
      for (const m of list) if (!kept.includes(m)) expect(kept.some((k) => rangesOverlap(k, m))).toBe(true);
    }
    const t = Date.now();
    expect(sheets.mergesApart(Array.from({ length: 200_000 }, () => R('A1:XFD1048576'))).length).toBe(1);
    expect(sheets.mergesApart(Array.from({ length: 200_000 }, (_, k) => ({ r1: k, c1: 0, r2: k, c2: 5 }))).length).toBe(200_000);
    expect(Date.now() - t).toBeLessThan(4000);
  });
});
