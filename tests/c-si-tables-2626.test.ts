// The low findings of the full code sweep on two versions of one SI table put together (coordinators #2626, #2627 and #2628).
// One describe for each line of changes/c-si-tables-2626.md, in its order; those of the Fixed lines fail on the code before the fix.
//
// No source needed: every value is made up and only its place in the table is checked.
import { describe, expect, it } from 'vitest';
import { mergeTables, mergeWhole } from '../src/si/table-merge';
import { MAX_EDITED_CELLS, merge, spans, squareUp, tableIds } from '../src/si/tables';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Table = any;
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const table = (rows: string[][]): Table => { const t: Table = { id: 't-1', header_rows: 1, rows: rows.map((r) => r.map((text) => ({ text }))), columns: rows[0].map(() => 'center') }; squareUp(t); tableIds(t); return t; };
const texts = (t: Table): (string | null)[][] => t.rows.map((r: Table[]) => r.map((c) => c && c.text));
/** `t` as a program that knows nothing of the rows' IDs saves it after `change`. */
const saved = (t: Table, change: (t: Table) => void): Table => { const x = copy(t); change(x); delete x.chemweave_ids; return x; };

describe('a yield changed there in a compound’s second row', () => {
  // (each compound has a second row, with no name of its own)
  const base = table([['Compound', 'Yield'], ...['A', 'B', 'C'].flatMap((x, i) => [[x, String(10 + i)], ['', String(20 + i)], ['', String(30 + i)]])]);
  it('is under that compound’s name where there is no room for all its rows', () => {
    const mine = copy(base);
    mine.rows[1][1].text = '11.5';
    const theirs = saved(base, (t) => { t.rows[5][1].text = '98'; t.rows[8][1].text = '99'; });
    // (10 rows here, the heading, and two compounds' two rows: three each where there is room for all of them)
    expect(texts(mergeTables(base, mine, theirs, 30).table).slice(10)).toEqual([['Compound', 'Yield'], ['B', '11'], ['', '98'], ['C', '12'], ['', '99']]);
    expect(texts(mergeTables(base, mine, theirs, 34).table).slice(10)).toEqual([['Compound', 'Yield'], ['B', '11'], ['', '98'], ['', '31'], ['C', '12'], ['', '99'], ['', '32']]);
    // (never more than there is room for: the page could not be saved)
    expect(mergeTables(base, mine, theirs, 26).table.rows.length).toBe(13);
  });
});

describe('cells merged another way there in a large table', () => {
  it('are among the rows that were changed', () => {
    const rows = [['Compound', 'Yield', 'Note'], ...Array.from({ length: 3400 }, (_, i) => [`S${i}`, String(i % 100), ''])];
    const base = table(rows);
    merge(base, { r: 1, c: 1, rows: 2, cols: 1 });
    const mine = copy(base);
    mine.rows[9][1].text = '99.5';
    // (the cell under it is hidden by the one at its left now: what the cells say is the same)
    const theirs = saved(base, (t) => { delete t.rows[1][1].rowspan; t.rows[2][0].colspan = 2; });
    const got = mergeTables(base, mine, theirs);
    expect([got.isBoth, got.below]).toEqual([true, ['part']]);
    expect(texts(got.table).slice(rows.length)).toEqual([rows[0], ['S0', got.table.rows[1][1].text, ''], ['S1', null, '']]);
    expect(spans(got.table).filter((s) => s.rows * s.cols > 1)).toMatchObject([{ r: 1, c: 1, rows: 2 }, { r: rows.length + 2, c: 0, cols: 2 }]);
    // (a copy of such a row pasted there is there too)
    const pasted = saved(base, (t) => { merge(t, { r: 5, c: 2, rows: 2, cols: 1 }); t.rows.push(copy(t.rows[5].map((x: Table) => ({ text: x.text })))); });
    expect(texts(mergeTables(base, mine, pasted).table).slice(rows.length).map((r) => r[0])).toEqual(['Compound', 'S4', 'S5', 'S4']);
  });
});

describe('a large table changed in two places at once', () => {
  it('is put together in a moment with a very long group of rows', () => {
    const base = table([['Compound', 'Yield'], ...Array.from({ length: 3000 }, (_, i) => [`S${i}`, '1']), ['A', '1'], ...Array.from({ length: 6500 }, (_, i) => ['', String(i)])]);
    const mine = copy(base);
    mine.rows[1][1].text = '2';
    const theirs = saved(base, (t) => { for (let i = 3002; i < t.rows.length; i++) t.rows[i][1].text += '.5'; });
    const from = performance.now();
    // (the rows of the group that was changed there, the heading and all of the table here)
    expect(mergeTables(base, mine, theirs, 2 * (base.rows.length + 6600)).table.rows.length).toBe(base.rows.length + 6502);
    expect(performance.now() - from).toBeLessThan(15_000); // budget: about a second alone
  }, 60_000);
  it('is put together in a moment with merged cells in every row', () => {
    const n = MAX_EDITED_CELLS / 2, base = table(Array.from({ length: n }, (_, i) => [`S${i}`, '']));
    const joined = copy(base), typed = (t: Table): Table => { const x = copy(t); x.rows[5][0].text = 'Typed here'; return x; };
    for (let i = 0; i < n; i++) { joined.rows[i][0].colspan = 2; joined.rows[i][1] = null; }
    const from = performance.now();
    expect(spans(mergeWhole(base, typed(base), joined).table).filter((s) => s.cols > 1).length).toBeGreaterThan(n - 2);
    expect(spans(mergeWhole(joined, typed(joined), base).table).filter((s) => s.cols > 1).length).toBe(0);
    expect(performance.now() - from).toBeLessThan(10_000); // budget: about 0.3 s alone
  }, 60_000);
});
