// Thousands of lookups in one table read its cells once and share an index of them. Whatever is
// done between two calculations (typing, clearing, a formula or a spilled array in the table,
// undo, a what-if trial, a data table), every lookup must give what reading the table afresh
// gives: here the same workbook worked out again with nothing kept.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { Workbook, type ChemHost, type Sheet } from '../src/sheet/workbook';
import { BlockCache } from '../src/sheet/block-cache';
import { CellError, ChemistryEngineError, type Value } from '../src/sheet/values';
import { keyOf } from '../src/sheet/refs';
import { newDataTableId } from '../src/sheet/what-if';

afterEach(() => { vi.restoreAllMocks(); });

const plain = (v: Value | undefined): unknown => (v instanceof CellError ? v.code : v ?? null);
const snapshot = (wb: Workbook) => wb.sheets.map((s) => [...s.values].filter(([, v]) => v !== null).sort((a, b) => a[0] - b[0]).map(([k, v]) => [k, plain(v)]));
/** Every value worked out with no block kept: each formula reads its table's cells itself, and makes no index (each block is searched once). */
function afresh(wb: Workbook) {
  const spy = vi.spyOn(BlockCache.prototype, 'get').mockReturnValue(undefined);
  wb.recalc();
  const out = snapshot(wb);
  spy.mockRestore();
  return out;
}
function rng(seed: number): () => number {
  return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
}

const N = 80;
const WORDS = ['Pd', 'pd', 'PD', 'Ni', 'Straße', 'STRASSE', 'ΣΑΣ', 'σας', "'7", '7', '7.0', 'TRUE', "'TRUE", 'P*', 'N?', '~', '', '12%', 'é', 'É', '1/1/2026', 'x y'];
/** Short words that often repeat, in capitals or not, some reading as numbers or TRUE, some with wildcards. */
const word = (rand: () => number): string => WORDS[Math.floor(rand() * WORDS.length)];

/** The formulas of one row of Main, looking its key up in Table in every way. */
function lookups(row: number): string[] {
  const a = 'A' + row;
  return [
    `=VLOOKUP(${a},Table!A$1:C$80,2,FALSE)`,
    `=MATCH(${a},Table!B$1:B$80,0)`,
    `=XMATCH(${a},Table!A$1:A$80,0,-1)`,
    `=XLOOKUP(${a},Table!A:A,Table!B:B,"none")`,
    `=COUNTIF(Table!A$1:B$80,${a})`,
    `=COUNTIF(Table!C:C,"="&${a})`,
    `=SUMIFS(Table!B$1:B$80,Table!A$1:A$80,${a},Table!B$1:B$80,">3")`,
    '=COUNTIF(Table!B$1:B$80,"<"&ROW())',
    `=VLOOKUP(${a},OFFSET(Table!A$1,0,0,80,3),3,FALSE)`,
    `=COUNTIF(INDIRECT("Table!A1:A80"),${a})`,
  ];
}

/** A sheet Table (key, number, text) and a sheet Main whose rows look keys up in it. */
function tables(rand: () => number): { wb: Workbook; t: Sheet; m: Sheet } {
  const wb = new Workbook(['Table', 'Main']);
  const [t, m] = wb.sheets;
  wb.edit('fill', () => {
    for (let r = 0; r < N; r++) {
      t.setInput(r, 0, word(rand));
      t.setInput(r, 1, String(Math.floor(rand() * 20)));
      t.setInput(r, 2, word(rand));
      m.setInput(r, 0, rand() < 0.5 ? word(rand) : String(Math.floor(rand() * 20)));
      lookups(r + 1).forEach((f, j) => m.setInput(r, j + 1, f));
    }
  });
  return { wb, t, m };
}

describe('lookups that share a table', () => {
  it('give after every edit, undo and redo what reading the table afresh gives', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const rand = rng(seed);
      const { wb, t, m } = tables(rand);
      expect(snapshot(wb)).toEqual(afresh(wb));
      for (let step = 0; step < 25; step++) {
        const x = rand(), r = Math.floor(rand() * (N + 2)), c = Math.floor(rand() * 3);
        if (x < 0.45) wb.edit('type', () => t.setInput(r, c, c === 1 ? String(Math.floor(rand() * 20)) : word(rand)));
        else if (x < 0.55) wb.edit('key', () => m.setInput(r % N, 0, word(rand)));
        else if (x < 0.62) wb.edit('formula in the table', () => t.setInput(r, c, `=Main!A${1 + (r % N)}`));
        else if (x < 0.68) wb.edit('array in the table', () => { for (let i = 0; i < 4; i++) t.setInput(i, 0, ''); t.setInput(0, 0, `=SEQUENCE(${1 + (step % 4)})`); });
        else if (x < 0.74) wb.edit('row in', () => t.insertRows(r % N));
        else if (x < 0.8) wb.edit('row out', () => t.deleteRows(r % N));
        else if (x < 0.92) wb.undo();
        else wb.redo();
        const now = snapshot(wb);
        expect(now, `seed ${seed}, step ${step}`).toEqual(afresh(wb));
      }
    }
  }, 60_000);

  it('see the values a what-if trial puts in the table, and the real ones after it', () => {
    const rand = rng(11);
    const { wb, t, m } = tables(rand);
    const answers = () => [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((c) => Array.from({ length: N }, (_, r) => plain(m.value(r, c))));
    const before = answers();
    for (let i = 0; i < 10; i++) {
      const row = Math.floor(rand() * N), col = i % 3, v = i % 2 ? 7 : 'Pd';
      const tried = wb.whatIf([{ s: t, key: keyOf(row, col), value: v }], answers);
      expect(answers()).toEqual(before);
      // the same value really typed
      wb.edit('type', () => t.setInput(row, col, String(v)));
      expect(tried).toEqual(answers());
      wb.undo();
      expect(answers()).toEqual(before);
    }
  }, 60_000);

  it('see an array that grows into the table in a trial, and shrinks back after it', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('fill', () => {
      s.setInput(0, 5, '2');
      s.setInput(0, 0, '=SEQUENCE(F1)'); // spills A1:A2, into the block the lookups read
      for (let r = 50; r < 100; r++) s.setInput(r, 0, String(r));
      for (let r = 0; r < 3; r++) s.setInput(r, 2, '=COUNT(A$2:A$100)+COUNTIF(A$2:A$100,30)*1000');
    });
    const read = () => [0, 1, 2].map((r) => s.value(r, 2));
    // one number of the array below A1, and 50 typed
    expect(read()).toEqual([51, 51, 51]);
    // 39 numbers of the array, 50 typed, and a 30 among them
    expect(wb.whatIf([{ s, key: keyOf(0, 5), value: 40 }], read)).toEqual([1089, 1089, 1089]);
    expect(read()).toEqual([51, 51, 51]);
    expect(wb.whatIf([{ s, key: keyOf(0, 5), value: 1 }], read)).toEqual([50, 50, 50]);
    expect(read()).toEqual([51, 51, 51]);
    wb.edit('type', () => s.setInput(0, 5, '40'));
    expect(read()).toEqual([1089, 1089, 1089]);
  });

  it('see an array that first reaches into the table in a trial, or when its size is typed', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('fill', () => {
      s.setInput(0, 5, '1');
      s.setInput(0, 0, '=SEQUENCE(F1)'); // A1 alone: nothing in the block the lookups read
      for (let r = 50; r < 100; r++) s.setInput(r, 0, String(r));
      for (let r = 0; r < 3; r++) s.setInput(r, 2, '=COUNT(A$2:A$100)+COUNTIF(A$2:A$100,30)*1000');
    });
    const read = () => [0, 1, 2].map((r) => s.value(r, 2));
    expect(read()).toEqual([50, 50, 50]);
    // 39 numbers of the array, 50 typed, and a 30 among them
    expect(wb.whatIf([{ s, key: keyOf(0, 5), value: 40 }], read)).toEqual([1089, 1089, 1089]);
    expect(read()).toEqual([50, 50, 50]);
    wb.edit('type', () => s.setInput(0, 5, '40'));
    expect(read()).toEqual([1089, 1089, 1089]);
    wb.undo();
    expect(read()).toEqual([50, 50, 50]);
  });

  it('work out a data table over the lookup table', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('fill', () => {
      for (let r = 0; r < 100; r++) { s.setInput(r, 0, String(r)); s.setInput(r, 1, String(r * 10)); }
      s.setInput(0, 4, '=VLOOKUP(5,A$1:B$100,2,FALSE)+VLOOKUP(6,A$1:B$100,2,FALSE)+VLOOKUP(7,A$1:B$100,2,FALSE)');
      s.setInput(1, 3, '1000');
      s.setInput(2, 3, '2000');
      s.setDataTables([{ id: newDataTableId(), ref: { r1: 1, c1: 4, r2: 2, c2: 4 }, colInput: 'B6' }]);
    });
    // B6 is 50: 50 + 60 + 70, then 1000 and 2000 in its place
    expect([0, 1, 2].map((r) => s.value(r, 4))).toEqual([180, 1130, 2130]);
    // lookups in a block holding the data table's own results
    wb.edit('more', () => { for (let r = 0; r < 3; r++) s.setInput(r, 6, '=MATCH(2130,E$1:E$100,0)'); });
    expect([0, 1, 2].map((r) => s.value(r, 6))).toEqual([3, 3, 3]);
    wb.edit('type', () => s.setInput(6, 1, '0'));
    expect([0, 1, 2].map((r) => s.value(r, 4))).toEqual([120, 1070, 2070]);
    expect([0, 1, 2].map((r) => plain(s.value(r, 6)))).toEqual(['#N/A', '#N/A', '#N/A']);
  });

  it('pass on that the chemistry engine failed, each one', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    const failure = new ChemistryEngineError('#BUSY!', 'The chemistry engine stopped');
    wb.chem = { smiles: () => failure, structure: () => failure } as ChemHost;
    wb.edit('fill', () => {
      for (let r = 0; r < 100; r++) s.setInput(r, 0, String(r));
      // (methane's SMILES)
      s.setInput(0, 1, '=MW("C")');
      for (let r = 0; r < 4; r++) s.setInput(r, 3, '=COUNT(A$1:B$100)');
    });
    for (let r = 0; r < 4; r++) expect(s.chemistryFailureAt(keyOf(r, 3))).toBe(failure);
  });
});
