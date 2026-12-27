// Two versions of one table put together (src/si/table-merge.ts), without an editor or a file.
import { describe, expect, it } from 'vitest';
import { mergeTables, mergeWhole, type Merged } from '../src/si/table-merge';
import type { Json } from '../src/si/project';
import { IDS_KEY, idsIn } from '../src/si/ids';
import { withOwnIds, markIds } from '../src/si/table-ids';
import { MAX_EDITED_CELLS, colCount, deleteColumn, deleteRow, insertColumn, insertRow, insertRows, merge, spans, split, squareUp, tableIds } from '../src/si/tables';
import { dice } from './si-merge-helpers';

type Table = any;
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const START = [['Substrate', 'Yield'], ['Toluene', '81'], ['Benzene', '74'], ['Anisole', '92']];
const table = (rows: string[][] = START, more: Json = {}): Table => { const t: Table = { header_rows: 1, rows: rows.map((r) => r.map((text) => ({ text }))), columns: rows[0].map(() => 'center'), ...more }; squareUp(t); tableIds(t); return t; };
const texts = (t: Table): (string | null)[][] => t.rows.map((r: any[]) => r.map((c) => c && c.text));
const say = (t: Table, r: number, ...l: string[]): void => l.forEach((text, c) => { t.rows[r][c].text = text; });
/** Merged, with `theirs` made by another program (no IDs) or not. */
function both(base: Table, mine: (t: Table) => void, theirs: (t: Table) => void, isOther = false): Merged & { table: Table } {
  const a = copy(base), b = copy(base);
  mine(a); theirs(b);
  if (isOther) delete b[IDS_KEY];
  squareUp(a); squareUp(b);
  return mergeTables(base, a, b);
}

/** Changed by another program so that it isn't certain what goes with what: each of the two tables is there, whole. */
function whole(base: Table, mine: (t: Table) => void, theirs: (t: Table) => void): void {
  const a = copy(base), b = copy(base);
  mine(a); theirs(b); squareUp(a); squareUp(b);
  const got = both(base, mine, theirs, true), n = Math.max(colCount(a), colCount(b)), wide = (t: Table): unknown[][] => t.rows.map((r: any[]) => [...r, ...Array.from({ length: n - r.length }, () => ({ text: '' }))]);
  expect(got.table.rows).toEqual([...wide(a), ...wide(b)]);
  expect([got.isBoth, got.replaced]).toEqual([true, []]);
  expect(idsIn(got.table, got.table.rows.length, n)).not.toBeNull();
}

describe('two versions of a table put together, both changed in Chemweave', () => {
  it('counts the header rows of both', () => {
    const got = both(table(), (t) => { insertRow(t, 0); say(t, 0, 'Mine', 'M'); }, (t) => { insertRow(t, 0); say(t, 0, 'Theirs', 'T'); }).table;
    expect([got.rows.length, got.header_rows]).toEqual([6, 3]);
    expect(both(table(), (t) => { t.rows[1][1].text = '88'; }, (t) => { insertRow(t, 1); say(t, 1, '', '(%)'); t.header_rows = 2; }).table.header_rows).toBe(2);
  });
  it('keeps each column’s width and alignment with it', () => {
    const got = both(table(START, { widths: [3, 5] }), (t) => { insertColumn(t, 2, 'right'); say(t, 0, 'Substrate', 'Yield', 'Note'); }, (t) => { insertColumn(t, 0, 'left'); say(t, 0, 'No'); t.rows[1][0].text = '1'; }).table;
    expect(texts(got)[0]).toEqual(['No', 'Substrate', 'Yield', 'Note']);
    expect([got.widths, got.columns]).toEqual([[null, 3, 5, null], ['left', 'center', 'center', 'right']]);
    const gone = both(table(START, { widths: [3, 5] }), (t) => { insertColumn(t, 2); say(t, 0, 'Substrate', 'Yield', 'Note'); }, (t) => deleteColumn(t, 0)).table;
    expect([texts(gone)[0], gone.widths]).toEqual([['Yield', 'Note'], [5, null]]);
  });
  it('gives a column aligned or sized here its own, when one was put in or taken out there', () => {
    const wide = [['A', 'B', 'C'], ['1', '2', '3']];
    const got = both(table(wide), (t) => { t.columns[1] = 'right'; t.widths = [null, 4]; }, (t) => { insertColumn(t, 0); say(t, 0, 'New'); }).table;
    expect([texts(got)[0], got.columns, got.widths]).toEqual([['New', 'A', 'B', 'C'], ['center', 'center', 'right', 'center'], [null, null, 4, null]]);
    const less = both(table(wide), (t) => { t.columns[1] = 'right'; }, (t) => deleteColumn(t, 0)).table;
    expect([texts(less)[0], less.columns]).toEqual([['B', 'C'], ['right', 'center']]);
  });
  it('keeps merged cells of either, around what the other put in', () => {
    const a = both(table(), (t) => { merge(t, { r: 1, c: 0, rows: 2, cols: 1 }); }, (t) => { insertRow(t, 2); say(t, 3, 'Benzene', '74'); t.rows[2][1].text = '50'; }).table;
    expect(a.rows[1][0]).toEqual({ text: 'Toluene Benzene', rowspan: 3 });
    expect(texts(a).map((r) => r[1])).toEqual(['Yield', '81', '50', '74', '92']);
    const b = both(table(), (t) => insertRow(t, 2), (t) => { merge(t, { r: 1, c: 0, rows: 2, cols: 1 }); }).table;
    expect(b.rows[1][0]).toEqual({ text: 'Toluene Benzene', rowspan: 3 });
    const head = table([['Title', ''], ...START]); merge(head, { r: 0, c: 0, rows: 1, cols: 2 });
    const c = both(head, (t) => insertRow(t, 3), (t) => { t.rows[2][1].text = '85'; }).table;
    expect(c.rows[0]).toEqual([{ text: 'Title', colspan: 2 }, null]);
  });
  it('keeps what was typed in a cell that was merged with others there, and says what it said', () => {
    const mine = (x: Table): void => { x.rows[2][0].text = 'PhH'; }, theirs = (x: Table): void => merge(x, { r: 1, c: 0, rows: 2, cols: 1 });
    const { table: t, replaced } = both(table(), mine, theirs);
    expect(texts(t).map((r) => r[0])).toEqual(['Substrate', 'Toluene', 'PhH', 'Anisole']);
    expect(replaced).toEqual(['“Toluene Benzene”', 'merged cells']);
  });
  it('puts together what each changed in one cell, and says only what gave way', () => {
    const got = both(table(), (t) => { t.rows[1][1].chemweave_format = { fill: '#00ff00' }; }, (t) => { t.rows[1][1].text = '85'; t.rows[1][1].chemweave_format = { valign: 'center' }; });
    expect(got.table.rows[1][1]).toEqual({ text: '85', chemweave_format: { fill: '#00ff00', valign: 'center' } });
    expect(got.replaced).toEqual([]);
    const pic = both(table(), (t) => { t.rows[1][1].text = '88'; }, (t) => { t.rows[1][1].image = 'images/p.png'; });
    expect([pic.table.rows[1][1], pic.replaced]).toEqual([{ text: '88', image: 'images/p.png' }, []]);
    const name = both(table(), (t) => { t.rows[1][0].text = 'PhMe'; }, (t) => { t.rows[1][1].text = '85'; });
    expect([texts(name.table)[1], name.replaced]).toEqual([['PhMe', '85'], []]);
  });
  it('leaves out a row deleted there, but not one that was typed in here', () => {
    const got = both(table(), (t) => { t.rows[2][1].text = '75'; }, (t) => { deleteRow(t, 2); deleteRow(t, 1); });
    expect(texts(got.table)).toEqual([START[0], ['Benzene', '75'], START[3]]);
    expect(got.replaced).toEqual(['a deleted row']);
  });
  it('leaves a merged cell as it was when it was made larger there over what was typed here', () => {
    const base = table(); merge(base, { r: 1, c: 0, rows: 2, cols: 1 });
    const { table: t, replaced } = both(base, (x) => { x.rows[3][0].text = 'PhOMe'; }, (x) => merge(x, { r: 1, c: 0, rows: 3, cols: 1 }));
    expect([t.rows[1][0], t.rows[2][0], t.rows[3][0]]).toEqual([{ text: 'Toluene Benzene', rowspan: 2 }, null, { text: 'PhOMe' }]);
    expect(replaced).toContain('merged cells');
    // (and is made larger when nothing was)
    expect(both(base, (x) => { x.rows[3][1].text = '93'; }, (x) => merge(x, { r: 1, c: 0, rows: 3, cols: 1 })).table.rows[1][0]).toEqual({ text: 'Toluene Benzene Anisole', rowspan: 3 });
  });
  it('says that a picture was there', () => {
    const got = both(table(), (x) => deleteRow(x, 1), (x) => { x.rows[1][1] = { text: '', image: 'images/a.png' }; });
    expect([got.replaced, got.table.rows.length]).toEqual([['a picture'], 3]);
  });
  it('says so when the columns were put in another order there', () => {
    const mine = (x: Table): void => { x.rows[1][1].text = '88'; }, theirs = (x: Table): void => { for (const r of [...x.rows, x[IDS_KEY].cols]) r.reverse(); };
    const { table: t, replaced } = both(table(), mine, theirs);
    expect([texts(t)[0], replaced]).toEqual([START[0], ['another order of the columns']]);
  });
  it('takes the order the rows were put in there, with the rows that are only here', () => {
    const got = both(table(), (t) => { insertRow(t, 2); say(t, 2, 'Furan', '55'); }, (t) => { const [a, b, c, d] = t.rows, ids = t[IDS_KEY].rows; t.rows = [a, d, c, b]; t[IDS_KEY].rows = [ids[0], ids[3], ids[2], ids[1]]; }).table;
    expect(texts(got).map((r) => r[0])).toEqual(['Substrate', 'Anisole', 'Benzene', 'Toluene', 'Furan']);
  });
});

describe('a table that another program saved', () => {
  const rows = [['Compound', 'Yield', 'Note'], ['Ethanol', '51', ''], ['o-Xylene', '62', ''], ['Pyridine', '73', '']];
  const type = (r: number, c: number, text = 'typed') => (x: Table): void => { x.rows[r][c].text = text; };
  it('is there below the editor’s, whole, when both changed what it says: nothing tells for certain which row is which', () => {
    // a row put in, taken out, moved, or another one in its place
    const put = (x: Table): void => { insertRow(x, 1); say(x, 1, 'Furan', '55'); };
    for (const theirs of [put, (x: Table) => deleteRow(x, 1), (x: Table) => { x.rows.push(x.rows.splice(1, 1)[0]); }, (x: Table) => say(x, 1, 'Methanol', '55')]) {
      whole(table(rows), type(1, 2), theirs);
      whole(table(rows), (x) => deleteRow(x, 1), theirs === put ? theirs : type(1, 0, 'Methanol'));
    }
    // (reordered, with rows put in: all of them are there)
    whole(table(rows), type(3, 2), (x) => { const l = x.rows; x.rows = [l[0], l[2], ...['X1', 'X2'].map((t) => [t, '1', ''].map((text) => ({ text }))), l[3], l[1], ...['Y1', 'Y2', 'Y3', 'Y4'].map((t) => [t, '1', ''].map((text) => ({ text })))]; });
    // a column put in, taken out, renamed or moved
    whole(table(rows), type(1, 2), (x) => { x.rows[1][0].text = 'Methanol'; deleteColumn(x, 2); });
    whole(table(rows), type(1, 2), (x) => insertColumn(x, 0));
    whole(table(rows), type(1, 1, '52'), type(0, 1, 'ee'));
    whole(table(rows), type(0, 1, 'ee'), (x) => { insertRow(x, 4); say(x, 4, 'Furan', '55'); });
    whole(table(rows), type(1, 1, '52'), (x) => { for (const r of x.rows) r.reverse(); });
    // the name in a merged cell or written once, the heading over two columns, a picture
    const joined = table([rows[0], ['Ethanol', '51', ''], ['', '52', ''], rows[3]]); merge(joined, { r: 1, c: 0, rows: 2, cols: 1 });
    whole(joined, type(2, 2), type(1, 0, 'Methanol'));
    whole(table([rows[0], ['Ethanol', '51', ''], ['', '52', ''], rows[3]]), type(2, 2), type(1, 0, 'Methanol'));
    const group = table([['', 'Ethanol', ''], ['Run', 'Yield', 'ee'], ['1', '51', '']], { header_rows: 2 }); merge(group, { r: 0, c: 1, rows: 1, cols: 2 });
    whole(group, type(2, 2), type(0, 1, 'Methanol'));
    whole(table(rows), type(1, 2), (x) => { x.rows[1][0] = { text: '', image: 'images/b.png', rowspan: 2 }; x.rows[2][0] = null; });
    // a table with no heading rows, of one row
    whole(table([['Ethanol', '51']], { header_rows: 0 }), type(0, 1, '52'), type(0, 0, 'Methanol'));
  });
  it('is put together with the editor’s when only one of them changed what it says', () => {
    const look = both(table(rows, { widths: [3, 4, 5] }), type(1, 2), (x) => { x.rows[1][1].chemweave_format = { fill: '#00ff00' }; x.widths = [3, 4, 9]; }, true);
    expect([texts(look.table)[1], look.table.rows[1][1].chemweave_format, look.table.widths, look.table.rows.length, look.isBoth]).toEqual([['Ethanol', '51', 'typed'], { fill: '#00ff00' }, [3, 4, 9], 4, false]);
    const heads = both(table(rows), (x) => { x.header_rows = 2; }, (x) => deleteColumn(x, 1), true);
    expect([texts(heads.table), heads.table.header_rows, heads.isBoth]).toEqual([rows.map((r) => [r[0], r[2]]), 2, false]);
    // (both changed how many rows are headings, or how a column looks: the editor's, and said)
    const units = both(table(rows), (x) => { x.header_rows = 0; }, (x) => { insertRow(x, 1); say(x, 1, '', '(%)', ''); x.header_rows = 2; }, true);
    expect([units.table.rows.length, units.table.header_rows, units.replaced, units.isBoth]).toEqual([5, 0, ['another number of header rows'], false]);
    const wide = both(table(rows, { widths: [1, 1, 1] }), (x) => { x.widths = [2, 1, 1]; }, (x) => { deleteRow(x, 1); x.widths = [3, 1, 1]; }, true);
    expect([wide.table.rows.length, wide.table.widths, wide.replaced]).toEqual([3, [2, 1, 1], ['formatting']]);
    const alike = both(table(rows), type(1, 2), (x) => { type(1, 2)(x); x.header_rows = 2; x.columns[1] = 'right'; }, true);
    expect([alike.table.rows.length, alike.table.header_rows, alike.table.columns, alike.replaced, alike.isBoth]).toEqual([4, 2, ['center', 'right', 'center'], [], false]);
    // (both tables: one look of the columns for the two)
    const two = (mine: (x: Table) => void, theirs: (x: Table) => void) => both(table(rows, { widths: [1, 1, 1] }), (x) => { type(1, 2)(x); mine(x); }, (x) => { type(2, 1)(x); theirs(x); }, true);
    const w = two(() => {}, (x) => { x.widths = [3, 1, 1]; x.header_rows = 2; });
    expect([w.isBoth, w.table.widths, w.table.header_rows, w.replaced]).toEqual([true, [3, 1, 1], 1, ['another number of header rows']]);
    expect(two((x) => { x.widths = [2, 1, 1]; }, (x) => { x.widths = [3, 1, 1]; })).toMatchObject({ isBoth: true, replaced: ['formatting'], table: { widths: [2, 1, 1] } });
    expect(two((x) => insertColumn(x, 3), (x) => { x.widths = [3, 1, 1]; })).toMatchObject({ isBoth: true, replaced: ['formatting'] });
    // (the same typed on both sides)
    const same = both(table(rows), type(1, 2), type(1, 2), true);
    expect([texts(same.table), same.replaced, same.isBoth]).toEqual([[rows[0], ['Ethanol', '51', 'typed'], rows[2], rows[3]], [], false]);
  });
  it('is there as it is, and the editor’s too, whatever was done to either', () => {
    const RUNS = Number(process.env.TABLE_RUNS ?? 1000), said = (t: Table): string => JSON.stringify([texts(t), spans(t).filter((x) => x.rows * x.cols > 1)]);
    let whole = 0;
    for (let seed = 0; seed < RUNS; seed++) {
      const r = dice(seed + 5), int = (k: number): number => Math.floor(r() * k), word = (): string => ['', 'Ethanol', 'Methanol', '51', '52', '1a'][int(6)];
      const act = (x: Table): void => {
        const i = int(x.rows.length), c = int(colCount(x)), a = r();
        if (a < 0.4) { if (x.rows[i][c]) x.rows[i][c].text = word(); }
        else if (a < 0.55) { insertRow(x, i); x.rows[i].forEach((y: any) => { if (y) y.text = word(); }); }
        else if (a < 0.65) { if (x.rows.length > 1) deleteRow(x, i); }
        else if (a < 0.75) insertColumn(x, c);
        else if (a < 0.8) { if (colCount(x) > 1) deleteColumn(x, c); }
        else if (a < 0.9) merge(x, { r: i, c, rows: Math.min(2, x.rows.length - i), cols: 1 });
        else x.header_rows = int(3);
      };
      const base = table(Array.from({ length: 1 + int(5) }, () => Array.from({ length: 1 + int(3) }, () => '')).map((l, _i, all) => all[0].map((_x, c) => l[c] ?? '')), { header_rows: int(3) });
      for (let k = 0; k < 6; k++) act(base);
      squareUp(base);
      const mine = copy(base), theirs = copy(base);
      for (let k = 1 + int(3); k > 0; k--) act(mine);
      for (let k = 1 + int(3); k > 0; k--) act(theirs);
      delete theirs[IDS_KEY]; squareUp(mine); squareUp(theirs);
      const [b, m, t] = [base, mine, theirs].map(said);
      if (m === b || t === b || m === t || theirs.rows.every((l: any[]) => l.every((x) => !x?.text))) continue;
      const got = mergeTables(base, mine, theirs), n = Math.max(colCount(mine), colCount(theirs)), wide = (x: Table): unknown[][] => x.rows.map((l: any[]) => [...l, ...Array.from({ length: n - l.length }, () => ({ text: '' }))]);
      expect([got.isBoth, got.table.rows], `seed ${seed}`).toEqual([true, [...wide(mine), ...wide(theirs)]]);
      whole++;
    }
    expect(whole).toBeGreaterThan(RUNS / 4);
  }, 120_000);
  it('says so when footnotes, a label or the number of header rows was changed to one thing here and another there', () => {
    const notes = (label: string, foot: string) => (x: Table): Table => ({ ...copy(x), label, footnotes: [foot] }), base = notes('S1', 'a) One')(table(rows));
    const got = mergeWhole(base, notes('S2', 'a) Two')(base), notes('S3', 'a) Three')(base));
    expect([got.table.label, got.table.footnotes, got.replaced.sort()]).toEqual(['S2', ['a) Two'], ['another label', 'other footnotes']]);
    expect(mergeWhole(base, base, notes('S3', 'a) Three')(base)).table.label).toBe('S3');
    for (const isOther of [false, true]) expect(both(table(rows), (x) => { x.header_rows = 0; }, (x) => { x.header_rows = 2; }, isOther).replaced).toEqual(['another number of header rows']);
  });
  it('takes nothing out when it says nothing at all', () => {
    for (const rows of [[], {}, 'oops', undefined, [[]], [['', null], ['']]]) {
      const base = table(), mine = copy(base); mine.rows[1][1].text = '88';
      const theirs: Table = { rows, columns: [] }; squareUp(theirs);
      const got = mergeTables(base, mine, theirs);
      expect(texts(got.table)).toEqual([START[0], ['Toluene', '88'], START[2], START[3]]);
      expect(got.replaced).toEqual(['an empty table']);
    }
  });
  it('is put together in a moment when it is large and every row changed in both', () => {
    const base = table(Array.from({ length: 2000 }, (_, i) => Array.from({ length: 10 }, (_x, j) => (j ? `${(i * 7 + j * 13) % 97}` : `cmpd ${i}`))));
    const t = performance.now(), got = both(base, (x) => { for (const r of x.rows.slice(1)) r[9].text += 'z'; }, (x) => { for (const r of x.rows.slice(1)) r[1].text += ' (dry)'; }, true).table;
    expect([got.rows.length, got.rows[1][9].text.at(-1), got.rows[2001][1].text]).toEqual([4000, 'z', '20 (dry)']);
    // (about a quarter of a second; it took a minute and a half)
    expect(performance.now() - t).toBeLessThan(10_000);
  }, 60_000);
  it('is put together in a moment when it is large and full of merged cells', () => {
    const N = 10_000, big = (joined: boolean): Table => { const t = table(Array.from({ length: N }, (_, i) => [`cmpd ${i}`, `${i}`])); if (joined) join(t); return t; };
    const join = (t: Table): void => { for (let r = 1; r + 1 < t.rows.length; r += 2) { t.rows[r][0].rowspan = 2; t.rows[r + 1][0] = null; } };
    const type = (t: Table): void => { t.rows[1][1].text = '88'; };
    const t = performance.now();
    const less = both(big(true), type, (x) => { x.rows.length = 1001; x[IDS_KEY].rows.length = 1001; }).table;
    expect([less.rows.length, less.rows[1][1].text, spans(less).filter((s) => s.rows > 1).length]).toEqual([1001, '88', 500]);
    const more = both(big(false), type, join).table;
    expect([more.rows[1], more.rows[9997][0]]).toEqual([[{ text: 'cmpd 1', rowspan: 2 }, { text: '88' }], { text: 'cmpd 9997', rowspan: 2 }]);
    const base = big(true); base.rows.length = 5001; base[IDS_KEY].rows.length = 5001; base.rows[5000][0] = null;
    const added = both(base, type, (x) => insertRows(x, Array.from({ length: 2500 }, (_, i) => 2 * i + 2))).table;
    expect([added.rows.length, added.rows[1][0].rowspan, added.rows[2][0], added.rows[7499][0]]).toEqual([7501, 3, null, null]);
    // (about two seconds; each of the three took from 4 to 20)
    expect(performance.now() - t).toBeLessThan(12_000);
  }, 60_000);
});

// Anything done to both, and all that was typed is in the table, or said.
//   TABLE_RUNS=5000 npx vitest run tests/si-table-merge
const RUNS = Number(process.env.TABLE_RUNS ?? 300);
describe('two people who do anything', () => {
  const tokens = (t: Table): Set<string> => new Set(JSON.stringify(t.rows).match(/[bmt]\d+;/g) ?? []);
  it('lose nothing', () => {
    for (let seed = 0; seed < RUNS; seed++) {
      const r = dice(seed + 31), int = (n: number): number => Math.floor(r() * n);
      let n = 0;
      const act = (t: Table, by: string, isOther: boolean): void => {
        const rows = t.rows.length, cols = colCount(t), a = r(), s = { r: int(rows), c: int(cols), rows: 1 + int(3), cols: 1 + int(2) };
        const write = (x: any): void => { if (x) x.text = `${by}${++n};`; };
        if (a < 0.4) write(t.rows[int(rows)][int(cols)]);
        else if (a < 0.55) { const i = int(rows + 1); insertRow(t, i); if (r() < 0.8) t.rows[i].forEach(write); }
        else if (a < 0.65) deleteRow(t, int(rows));
        else if (a < 0.73) { const i = int(cols + 1); insertColumn(t, i, 'left'); if (r() < 0.8) t.rows.forEach((x: any[]) => write(x[i])); }
        else if (a < 0.78) deleteColumn(t, int(cols));
        else if (a < 0.88) merge(t, { ...s, rows: Math.min(s.rows, rows - s.r), cols: Math.min(s.cols, cols - s.c) });
        else if (a < 0.92) split(t, s.r, s.c);
        else if (a < 0.95) t.header_rows = int(3);
        else if (a < 0.98) (t.widths ??= t.columns.map(() => null))[int(cols)] = 1 + int(9);
        else if (isOther && spans(t).every((x) => x.rows === 1)) t.rows.sort((x: any, y: any) => (JSON.stringify(x) < JSON.stringify(y) ? -1 : 1));
      };
      const base = table(Array.from({ length: 2 + int(5) }, () => Array.from({ length: 1 + (seed % 4) }, () => `b${++n};`)), seed % 3 ? {} : { widths: [2] });
      for (let i = 0; i < seed % 3; i++) act(base, 'b', false);
      const mine = copy(base), theirs = copy(base), isOther = r() < 0.5;
      for (let i = 0, k = 1 + int(4); i < k; i++) act(mine, 'm', false);
      for (let i = 0, k = 1 + int(4); i < k; i++) act(theirs, 't', isOther);
      if (isOther) delete theirs[IDS_KEY]; else { markIds(theirs); withOwnIds(theirs); }
      squareUp(mine); squareUp(theirs);
      const was = JSON.stringify([base, mine, theirs]), { table: got, replaced } = mergeTables(base, mine, theirs), where = `seed ${seed} ${JSON.stringify({ base: base.rows, mine: mine.rows, theirs: theirs.rows, got: got.rows, replaced })}`;
      expect(JSON.stringify([base, mine, theirs])).toBe(was);
      const has = tokens(got), [inMine, inTheirs, inBase] = [mine, theirs, base].map(tokens), told = replaced.join(' ');
      for (const x of inMine) if (x[0] === 'm') expect(has.has(x), `${x} ${where}`).toBe(true);
      for (const x of inTheirs) if (x[0] === 't' && !has.has(x)) expect(told.includes(x) || told.includes('…'), `${x} ${where}`).toBe(true);
      for (const x of inBase) if (inMine.has(x) && inTheirs.has(x)) expect(has.has(x) || told.includes(x) || told.includes('…'), `${x} ${where}`).toBe(true);
      // (whole: each covered cell under one merged cell, and only that)
      const cols = colCount(got), over = got.rows.map(() => new Array<number>(cols).fill(0));
      for (const s of spans(got)) for (let i = s.r; i < s.r + s.rows; i++) for (let j = s.c; j < s.c + s.cols; j++) over[i][j]++;
      expect(over.flat().every((k: number) => k === 1), where).toBe(true);
      expect(got.rows.every((x: unknown[]) => x.length === cols) && got.columns.length === cols && (got.widths ?? []).length <= cols, where).toBe(true);
      expect(idsIn(got, got.rows.length, cols), where).not.toBeNull();
      // (nothing changed on one side: the other's)
      expect(texts(mergeTables(base, mine, copy(base)).table)).toEqual(texts(mine));
    }
  }, 120_000);
});

describe('small faults of two versions of a table', () => {
  it('a table of one row or column has the one put in its place there, once', () => {
    const one = (t: Table): void => { insertRow(t, 1); say(t, 1, 'Methanol', '55'); deleteRow(t, 0); }, base = table([['Ethanol', '51']], { header_rows: 0 });
    const got = both(base, (t) => { t.columns = ['left', 'left']; }, one);
    expect([texts(got.table), got.replaced]).toEqual([[['Methanol', '55']], []]);
    expect(idsIn(got.table, 1, 2)).not.toBeNull();
    const typed = both(base, (t) => say(t, 0, 'Ethanol', '52'), one);
    expect([texts(typed.table).sort(), typed.replaced]).toEqual([[['Ethanol', '52'], ['Methanol', '55']], ['a deleted row']]);
    const col = both(table([['S'], ['Furan']]), (t) => { t.header_rows = 0; }, (t) => { insertColumn(t, 1); say(t, 0, 'S', 'ee'); say(t, 1, 'Furan', '5'); deleteColumn(t, 0); });
    expect([texts(col.table), col.replaced]).toEqual([[['ee'], ['5']], []]);
  });
  const large = (n: number, more: string[][] = []): string[][] => [['Substrate', 'Yield'], ...Array.from({ length: n }, (_, i) => [`S${i}`, String(i)]), ...more], N = Math.floor(MAX_EDITED_CELLS / 3);
  it('a table too large to be there twice has the rows that are different there below, with their headings', () => {
    const got = both(table(large(N, [['Furan', '5'], ['', '6'], ['Pyrrole', '7']])), (t) => say(t, 5, 'S4', '99'), (t) => { say(t, N + 1, 'Indole', '5'); }, true);
    expect([got.isBoth, got.below, got.replaced]).toEqual([true, ['part'], []]);
    expect(texts(got.table).slice(4, 8)).toEqual([['S3', '3'], ['S4', '99'], ['S5', '5'], ['S6', '6']]);
    expect(texts(got.table).slice(-3)).toEqual([['Substrate', 'Yield'], ['Indole', '5'], ['', '6']]);
    const near = both(table(large(N, [['Furan', '5'], ['', '6'], ['Pyrrole', '7']])), (t) => say(t, N + 3, 'Pyrrole', '8'), (t) => { say(t, N + 1, 'Indole', '5'); }, true);
    expect(texts(near.table).slice(-6)).toEqual([['Furan', '5'], ['', '6'], ['Pyrrole', '8'], ['Substrate', 'Yield'], ['Indole', '5'], ['', '6']]);
    expect(near.table.rows.length * 2).toBeLessThanOrEqual(MAX_EDITED_CELLS);
    // (one row under a name: the name is there too)
    const under = both(table(large(N, [['Furan', '5'], ['', '6'], ['Pyrrole', '7']])), (t) => say(t, N + 2, '', '61'), (t) => say(t, N + 2, '', '62'), true);
    expect(texts(under.table).slice(-3)).toEqual([['Substrate', 'Yield'], ['Furan', '5'], ['', '62']]);
  });
  it('rows only taken out there of a table too large to be there twice stay, and it is said', () => {
    const got = both(table(large(N)), (t) => { insertRow(t, N + 1); say(t, N + 1, 'Furan', '5'); }, (t) => { t.rows.pop(); }, true);
    expect([got.isBoth, got.replaced]).toEqual([false, ['deleted rows']]);
    expect(got.table.rows.length * 2).toBeLessThanOrEqual(MAX_EDITED_CELLS);
    expect(texts(got.table).filter((r) => r[0] === 'Furan')).toEqual([['Furan', '5']]);
  });
  it('is said with all there is to say, and is small enough, however the file was changed', () => {
    const wide = (n: number): string[][] => [['S', 'Yield', 'Note'], ...Array.from({ length: n }, (_, i) => [`S${i}`, String(i), ''])], fits = (t: Table): void => expect(t.rows.length * colCount(t)).toBeLessThanOrEqual(MAX_EDITED_CELLS);
    const typed = (t: Table): void => say(t, 5, 'S4', '99');
    // a column with nothing in it, two changes far apart, a merged cell in the first row
    const got = both(table(wide(5000)), typed, (t) => { say(t, 40, 'S39', 'x'); say(t, 4000, 'S3999', 'y'); }, true);
    fits(got.table);
    expect(texts(got.table).slice(-3).map((r) => r[1])).toEqual(['Yield', 'x', 'y']);
    const joined = both(table(wide(5000)), typed, (t) => { merge(t, { r: 1, c: 0, rows: 2, cols: 1 }); say(t, 900, 'S899', 'x'); }, true);
    fits(joined.table);
    expect(spans(joined.table).filter((x) => x.rows > 1)).toEqual([expect.objectContaining({ r: 5002, rows: 2 })]);
    // rows taken out and moved, and how the columns look
    const looks = both(table(wide(5000), { widths: [1, 1, 1] }), typed, (t) => { t.rows.pop(); t.widths = [3, 7, 1]; t.header_rows = 2; }, true);
    expect([looks.isBoth, looks.table.widths, looks.replaced]).toEqual([false, [3, 7, 1], ['deleted rows', 'another number of header rows']]);
    const moved = both(table(wide(5000)), typed, (t) => { t.rows.push(...t.rows.splice(9, 1)); say(t, 900, 'S900', 'x'); }, true);
    expect(moved.replaced).toEqual(['another order of the rows']);
    // (as much as the page has room for)
    const small = table(wide(30)), a = copy(small), b = copy(small); typed(a); say(b, 9, 'S8', 'x'); delete b[IDS_KEY];
    expect([mergeTables(small, a, b).table.rows.length, mergeTables(small, a, b, 120).table.rows.length]).toEqual([62, 33]);
  });
  it('columns in another order in a table without heading rows are said', () => {
    const base = table([['Ethanol', '51'], ['Furan', '60']], { header_rows: 0 }), turn = (t: Table): void => { for (const r of t.rows) r.reverse(); };
    expect(both(base, (t) => say(t, 0, 'Ethanol', '52'), turn, true)).toMatchObject({ isBoth: true, below: ['columns'] });
    expect(both(base, (t) => say(t, 0, 'Ethanol', '52'), (t) => say(t, 1, 'Pyrrole', '60'), true).below).toBeUndefined();
    expect(both(table([['1', '2'], ['3', '4']], { header_rows: 0 }), (t) => say(t, 0, '1', '9'), (t) => say(t, 1, '2', '1'), true).below).toBeUndefined();
    expect(both(table([['', ''], ['Ethanol', '51']]), (t) => say(t, 1, 'Ethanol', '52'), turn, true).below).toEqual(['columns']);
  });
  it('the number of header rows chosen here never makes a heading of a row that came there', () => {
    const base = table([['Substrate', 'Yield'], ['', '(%)'], ['Toluene', '81']]), two = (t: Table): void => { t.header_rows = 2; };
    const put = both(base, two, (t) => { insertRow(t, 1); say(t, 1, 'Furan', '55'); }, true);
    expect([put.table.header_rows, put.table.rows.length, put.kept, put.isBoth]).toEqual([1, 4, ['number of header rows'], false]);
    expect(both(base, two, (t) => { insertRow(t, 3); say(t, 3, 'Furan', '55'); }, true)).toMatchObject({ table: { header_rows: 2 }, isBoth: false });
  });
  it('a width or alignment chosen here goes with its column, or is left out', () => {
    const base = table([['S', 'Yield', 'ee'], ['Furan', '5', '6']], { widths: [1, 1, 1] }), mine = (t: Table): void => { t.widths = [1, 4, 1]; t.columns[2] = 'right'; };
    const turned = both(base, mine, (t) => { for (const r of t.rows) r.reverse(); }, true);
    expect([turned.table.widths, turned.table.columns, turned.kept, turned.isBoth]).toEqual([[1, 4, 1], ['right', 'center', 'center'], undefined, false]);
    // (one cell changed there: the columns are where they were, whatever their headings)
    for (const top of [['', 'Yield'], ['Yield', 'Yield'], ['S', 'Yield']]) for (const header_rows of [0, 1]) {
      const got = both(table([top, ['Furan', '5']], { header_rows, widths: [1, 1] }), (t) => { t.widths = [4, 1]; t.header_rows = 1 - header_rows; }, (t) => say(t, 1, 'Furan', '6'), true);
      expect([got.table.widths, got.table.header_rows, got.kept]).toEqual([[4, 1], 1 - header_rows, undefined]);
    }
    const odd = both(base, mine, (t) => { t.widths = 'auto'; say(t, 1, 'Furan', '9'); }, true);
    expect([odd.table.widths, odd.table.columns]).toEqual(['auto', ['center', 'center', 'right']]);
    const looks = both(base, (t) => say(t, 1, 'Furan', '7', '6'), (t) => { for (const r of t.rows) r.reverse(); t.widths = [9, 1, 1]; }, true);
    expect([looks.table.widths, looks.replaced]).toEqual([[1, 1, 1], ['formatting']]);
    const renamed = both(base, mine, (t) => { t.rows[0][1].text = 'Time'; }, true);
    expect([renamed.table.widths, renamed.table.columns, renamed.kept]).toEqual([[1, 1, 1], ['center', 'center', 'right'], ['formatting']]);
    const fewer = both(base, mine, (t) => { deleteColumn(t, 0); }, true);
    expect([fewer.table.widths, fewer.table.columns, fewer.isBoth]).toEqual([[4, 1], ['center', 'right'], false]);
  });
});
