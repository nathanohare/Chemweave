// Two versions of one table put together (src/si/table-merge.ts), without an editor or a file.
import { describe, expect, it } from 'vitest';
import { mergeTables } from '../src/si/table-merge';
import type { Json } from '../src/si/project';
import { IDS_KEY, idsIn } from '../src/si/ids';
import { withOwnIds, markIds } from '../src/si/table-ids';
import { colCount, deleteColumn, deleteRow, insertColumn, insertRow, insertRows, merge, spans, split, squareUp, tableIds } from '../src/si/tables';
import { dice } from './si-merge-helpers';

type Table = any;
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const START = [['Substrate', 'Yield'], ['Toluene', '81'], ['Benzene', '74'], ['Anisole', '92']];
const table = (rows: string[][] = START, more: Json = {}): Table => { const t: Table = { header_rows: 1, rows: rows.map((r) => r.map((text) => ({ text }))), columns: rows[0].map(() => 'center'), ...more }; squareUp(t); tableIds(t); return t; };
const texts = (t: Table): (string | null)[][] => t.rows.map((r: any[]) => r.map((c) => c && c.text));
const say = (t: Table, r: number, ...l: string[]): void => l.forEach((text, c) => { t.rows[r][c].text = text; });
/** Merged, with `theirs` made by another program (no IDs) or not. */
function both(base: Table, mine: (t: Table) => void, theirs: (t: Table) => void, isOther = false): { table: Table; replaced: string[]; twice: string[] } {
  const a = copy(base), b = copy(base);
  mine(a); theirs(b);
  if (isOther) delete b[IDS_KEY];
  squareUp(a); squareUp(b);
  return mergeTables(base, a, b);
}

for (const isOther of [false, true]) describe(`two versions of a table put together, ${isOther ? 'one changed by another program' : 'both changed in Chemweave'}`, () => {
  it('counts the header rows of both', () => {
    const got = both(table(), (t) => { insertRow(t, 0); say(t, 0, 'Mine', 'M'); }, (t) => { insertRow(t, 0); say(t, 0, 'Theirs', 'T'); }, isOther).table;
    expect([got.rows.length, got.header_rows]).toEqual([6, 3]);
    expect(both(table(), (t) => { t.rows[1][1].text = '88'; }, (t) => { insertRow(t, 1); say(t, 1, '', '(%)'); t.header_rows = 2; }, isOther).table.header_rows).toBe(2);
  });
  it('keeps each column’s width and alignment with it', () => {
    const got = both(table(START, { widths: [3, 5] }), (t) => { insertColumn(t, 2, 'right'); say(t, 0, 'Substrate', 'Yield', 'Note'); }, (t) => { insertColumn(t, 0, 'left'); say(t, 0, 'No'); t.rows[1][0].text = '1'; }, isOther).table;
    expect(texts(got)[0]).toEqual(['No', 'Substrate', 'Yield', 'Note']);
    expect([got.widths, got.columns]).toEqual([[null, 3, 5, null], ['left', 'center', 'center', 'right']]);
    const gone = both(table(START, { widths: [3, 5] }), (t) => { insertColumn(t, 2); say(t, 0, 'Substrate', 'Yield', 'Note'); }, (t) => deleteColumn(t, 0), isOther).table;
    expect([texts(gone)[0], gone.widths]).toEqual([['Yield', 'Note'], [5, null]]);
  });
  it('gives a column aligned or sized here its own, when one was put in or taken out there', () => {
    const wide = [['A', 'B', 'C'], ['1', '2', '3']];
    const got = both(table(wide), (t) => { t.columns[1] = 'right'; t.widths = [null, 4]; }, (t) => { insertColumn(t, 0); say(t, 0, 'New'); }, isOther).table;
    expect([texts(got)[0], got.columns, got.widths]).toEqual([['New', 'A', 'B', 'C'], ['center', 'center', 'right', 'center'], [null, null, 4, null]]);
    const less = both(table(wide), (t) => { t.columns[1] = 'right'; }, (t) => deleteColumn(t, 0), isOther).table;
    expect([texts(less)[0], less.columns]).toEqual([['B', 'C'], ['right', 'center']]);
  });
  it('keeps merged cells of either, around what the other put in', () => {
    const a = both(table(), (t) => { merge(t, { r: 1, c: 0, rows: 2, cols: 1 }); }, (t) => { insertRow(t, 2); say(t, 3, 'Benzene', '74'); t.rows[2][1].text = '50'; }, isOther).table;
    expect(a.rows[1][0]).toEqual({ text: 'Toluene Benzene', rowspan: 3 });
    expect(texts(a).map((r) => r[1])).toEqual(['Yield', '81', '50', '74', '92']);
    const b = both(table(), (t) => insertRow(t, 2), (t) => { merge(t, { r: 1, c: 0, rows: 2, cols: 1 }); }, isOther).table;
    expect(b.rows[1][0]).toEqual({ text: 'Toluene Benzene', rowspan: 3 });
    const head = table([['Title', ''], ...START]); merge(head, { r: 0, c: 0, rows: 1, cols: 2 });
    const c = both(head, (t) => insertRow(t, 3), (t) => { t.rows[2][1].text = '85'; }, isOther).table;
    expect(c.rows[0]).toEqual([{ text: 'Title', colspan: 2 }, null]);
  });
  it('keeps what was typed in a cell that was merged with others there, and says what it said', () => {
    const { table: t, replaced } = both(table(), (x) => { x.rows[2][0].text = 'PhH'; }, (x) => merge(x, { r: 1, c: 0, rows: 2, cols: 1 }), isOther);
    expect(texts(t).map((r) => r[0])).toEqual(['Substrate', 'Toluene', 'PhH', 'Anisole']);
    expect(replaced).toEqual(['“Toluene Benzene”', 'merged cells']);
  });
  it('puts together what each changed in one cell, and says only what gave way', () => {
    const got = both(table(), (t) => { t.rows[1][1].chemweave_format = { fill: '#00ff00' }; }, (t) => { t.rows[1][1].text = '85'; t.rows[1][1].chemweave_format = { valign: 'center' }; }, isOther);
    expect(got.table.rows[1][1]).toEqual({ text: '85', chemweave_format: { fill: '#00ff00', valign: 'center' } });
    expect(got.replaced).toEqual([]);
    if (isOther) return;
    const pic = both(table(), (t) => { t.rows[1][1].text = '88'; }, (t) => { t.rows[1][1].image = 'images/p.png'; }, isOther);
    expect([pic.table.rows[1][1], pic.replaced]).toEqual([{ text: '88', image: 'images/p.png' }, []]);
    const name = both(table(), (t) => { t.rows[1][0].text = 'PhMe'; }, (t) => { t.rows[1][1].text = '85'; }, isOther);
    expect([texts(name.table)[1], name.replaced]).toEqual([['PhMe', '85'], []]);
  });
  it('leaves out a row deleted there, but not one that was typed in here', () => {
    const got = both(table(), (t) => { t.rows[2][1].text = '75'; }, (t) => { deleteRow(t, 2); deleteRow(t, 1); }, isOther);
    expect(texts(got.table)).toEqual([START[0], ['Benzene', '75'], START[3]]);
    expect(got.replaced).toEqual(['a deleted row']);
  });
  it('leaves a merged cell as it was when it was made larger there over what was typed here', () => {
    const base = table(); merge(base, { r: 1, c: 0, rows: 2, cols: 1 });
    const { table: t, replaced } = both(base, (x) => { x.rows[3][0].text = 'PhOMe'; }, (x) => merge(x, { r: 1, c: 0, rows: 3, cols: 1 }), isOther);
    expect([t.rows[1][0], t.rows[2][0], t.rows[3][0]]).toEqual([{ text: 'Toluene Benzene', rowspan: 2 }, null, { text: 'PhOMe' }]);
    expect(replaced).toContain('merged cells');
    // (and is made larger when nothing was)
    if (isOther) return;
    expect(both(base, (x) => { x.rows[3][1].text = '93'; }, (x) => merge(x, { r: 1, c: 0, rows: 3, cols: 1 }), isOther).table.rows[1][0]).toEqual({ text: 'Toluene Benzene Anisole', rowspan: 3 });
  });
  it('says that a picture was there', () => {
    expect(both(table(), (x) => deleteRow(x, 1), (x) => { x.rows[1][1] = { text: '', image: 'images/a.png' }; }, isOther).replaced).toEqual(['a picture']);
  });
  it('says so when the columns were put in another order there', () => {
    const { table: t, replaced } = both(table(), (x) => { x.rows[1][1].text = '88'; }, (x) => { for (const r of [...x.rows, x[IDS_KEY].cols]) r.reverse(); }, isOther);
    expect([texts(t)[0], replaced]).toEqual([START[0], ['another order of the columns']]);
  });
  it('takes the order the rows were put in there, with the rows that are only here', () => {
    const got = both(table(), (t) => { insertRow(t, 2); say(t, 2, 'Furan', '55'); }, (t) => { const [a, b, c, d] = t.rows, ids = t[IDS_KEY].rows; t.rows = [a, d, c, b]; t[IDS_KEY].rows = [ids[0], ids[3], ids[2], ids[1]]; }, isOther).table;
    expect(texts(got).map((r) => r[0])).toEqual(['Substrate', 'Anisole', 'Benzene', 'Toluene', 'Furan']);
  });
});

describe('a table that another program saved', () => {
  const rows = [['Compound', 'Yield', 'Note'], ['Ethanol', '51', ''], ['o-Xylene', '62', ''], ['Pyridine', '73', '']];
  it('has a row once that was filled in on both sides, and as each has it when something it said was changed', () => {
    const filled = both(table(rows), (t) => { t.rows[1][2].text = 'typed'; }, (t) => { for (const r of t.rows.slice(1)) r[2].text = r[2].text || (r[0].text === 'Ethanol' ? '' : 'dry'); insertColumn(t, 1); t.rows.forEach((r: any[], i: number) => { r[1].text = `x${i}`; }); }, true);
    expect([texts(filled.table)[1], filled.table.rows.length, filled.replaced, filled.twice]).toEqual([['Ethanol', 'x1', '51', 'typed'], 4, [], []]);
    const got = both(table(rows), (t) => { t.rows[1][2].text = 'typed'; }, (t) => { for (const r of t.rows.slice(1)) r[1].text += '%'; }, true);
    expect(texts(got.table)).toEqual([rows[0], ['Ethanol', '51%', ''], ['Ethanol', '51', 'typed'], ['o-Xylene', '62%', ''], ['Pyridine', '73%', '']]);
    expect([got.replaced, got.twice]).toEqual([[], ['“Ethanol”']]);
  });
  /** What a cell says in these tests: a word, or a picture ("@a.png"). */
  const cell = (t: string): any => (t[0] === '@' ? { text: '', image: `images/${t.slice(1)}` } : { text: t });
  const says = (t: Table): string[][] => t.rows.map((r: any[]) => r.map((c) => (c?.image ? `@${c.image.slice(7)}` : c?.text)));
  const PAIRS = [['Ethanol', 'Methanol'], ['Ethanol', 'Ethanolamine'], ['o-Xylene', 'm-Xylene'], ['Pyridine', 'Pyridine N-oxide'], ['(R)-2-Butanol', '(S)-2-Butanol'], ['Co', 'CO'], ['Hf', 'HF'], ['1a', '1A'], ['5', '6'], ['@a.png', '@b.png'], ['Tolune', 'Toluene']];
  it('never gives what was typed for one compound to another, however alike they are and wherever in the row that is said', () => {
    for (const [is, other] of PAIRS) for (const before of [[], ['3a'], ['1'], ['white solid'], ['1', 'THF']]) for (const isSameYield of [true, false]) for (const isTheirs of [true, false]) {
      const line = (name: string, y: string, note: string): any[] => [...before, name, y, note].map(cell), n = before.length;
      const base = table([[...before.map((_, i) => `H${i}`), 'Compound', 'Yield', 'Note'], [...before.map(() => 'x'), 'Furan', '9', ''], ...[0].map(() => [...before, '', '', ''])]);
      base.rows[2] = line(is, '51', '');
      const typed = (x: Table): void => { x.rows[2][n + 2].text = 'typed'; }, changed = (x: Table): void => { x.rows[2] = line(other, isSameYield ? '51' : '40', ''); };
      // (typed there, and the compound replaced here: no other way round)
      const got = isTheirs ? both(base, changed, typed, true) : both(base, typed, changed, true), l = says(got.table), where = JSON.stringify([is, other, before, isSameYield, isTheirs]);
      expect(l, where).toContainEqual([...before, is, '51', 'typed']);
      expect(l, where).toContainEqual([...before, other, isSameYield ? '51' : '40', '']);
      expect([l.length, got.replaced, got.twice.length], where).toEqual([4, [], 1]);
    }
  });
  it('has a name put right on both sides once', () => {
    const fix = (x: Table): void => { x.rows[1][0].text = 'Ethanol (dry)'; };
    const got = both(table(rows), (x) => { fix(x); x.rows[1][2].text = 'typed'; }, fix, true);
    expect([texts(got.table), got.replaced, got.twice]).toEqual([[rows[0], ['Ethanol (dry)', '51', 'typed'], rows[2], rows[3]], [], []]);
  });
  it('nor to another row where neither says what it is about, nor a name typed in an empty row to what was put there', () => {
    const none = table([['Compound', 'Yield', 'Note'], ['Ethanol', '51', ''], ['', '62', ''], ['', '', '']]);
    const got = texts(both(none, (x) => { x.rows[2][2].text = 'typed'; x.rows[3][0].text = 'Pyrrole'; }, (x) => { x.rows[2][1].text = '199'; say(x, 3, 'Furan', '55'); }, true).table);
    for (const x of [['', '62', 'typed'], ['', '199', ''], ['Pyrrole', '', ''], ['Furan', '55', '']]) expect(got).toContainEqual(x);
  });
  it('finds a row wherever it was put, also when its label is another’s now', () => {
    const t = table([['No', 'Compound', 'Note'], ['1', 'Ethanol', ''], ['2', 'Methanol', ''], ['3', 'Furan', '']]);
    const got = both(t, (x) => { x.rows[3][2].text = 'typed'; }, (x) => { x.rows.reverse(); x.rows.unshift(x.rows.pop()); x.rows.splice(1, 0, ['4', 'Pyrrole', ''].map(cell)); }, true);
    expect([texts(got.table), got.twice]).toEqual([[t.rows[0].map((c: any) => c.text), ['4', 'Pyrrole', ''], ['3', 'Furan', 'typed'], ['2', 'Methanol', ''], ['1', 'Ethanol', '']], []]);
  });
  it('gives what was typed under one heading to no other', () => {
    const got = both(table(rows), (x) => { x.rows[1][1].text = '52'; }, (x) => { x.rows[0][1].text = 'ee'; }, true);
    expect([texts(got.table)[0].sort(), got.twice]).toEqual([['Compound', 'Note', 'Yield', 'ee'], ['“Yield”']]);
    const c = texts(got.table)[0].indexOf('Yield'), at = texts(both(table(rows), (x) => { x.rows[1][1].text = '52'; }, (x) => { x.rows[0][1].text = 'ee'; }, true).table);
    expect([at[0][at[1].indexOf('52')], c >= 0]).toEqual(['Yield', true]);
    // (reworded here, with something new under it there: said)
    expect(both(table(rows), (x) => { x.rows[0][1].text = 'ee'; }, (x) => { insertRow(x, 4); say(x, 4, 'Furan', '55'); }, true).replaced).toEqual(['“Yield”']);
  });
  it('never does so whatever another program did to the table', () => {
    const NAMES = PAIRS.flat(), RUNS = Number(process.env.TABLE_RUNS ?? 3000);
    for (let seed = 0; seed < RUNS; seed++) {
      const r = dice(seed + 5), int = (k: number): number => Math.floor(r() * k), left = [...new Set(NAMES)].sort(() => r() - 0.5), n = 1 + int(5), value = (): string => (r() < 0.3 ? '' : String(50 + int(4)));
      // (what is before the name: nothing, a label, or a number that is the same in more than one row)
      const kind = int(3), label = (i: number): string[] => (kind === 0 ? [] : kind === 1 ? [`${1 + (i >> 1)}${'ab'[i % 2]}`] : [String(1 + int(3))]), k = kind ? 1 : 0;
      const line = (i: number): any[] => [...label(i), left.pop()!, value(), value()].map(cell);
      const base = table([[...(k ? ['No'] : []), 'Compound', 'Yield', 'Note'], ...Array.from({ length: n }, () => Array.from({ length: 3 + k }, () => ''))]);
      for (let i = 1; i <= n; i++) base.rows[i] = line(i - 1);
      const at = 1 + int(n), c = k + 1 + int(2), name = says(base)[at][k];
      const other = (x: Table): void => {
        for (let m = 0; m < 1 + int(4); m++) {
          const i = 1 + int(x.rows.length - 1), a = r();
          if (x.rows.length < 2) return;
          if (a < 0.3) { const was = says(x)[i][k], twin = PAIRS.find((p) => p.includes(was))?.find((y) => y !== was && left.includes(y)); if (twin) left.splice(left.indexOf(twin), 1); x.rows[i][k] = cell(twin ?? left.pop() ?? 'Furan'); }
          else if (a < 0.45) x.rows[i][k + 1 + int(2)].text = value();
          else if (a < 0.6 && k) x.rows.slice(1).forEach((y: any[], j: number) => { y[0].text = label(j)[0]; });
          else if (a < 0.7) x.rows.splice(i, 1); else if (a < 0.8) x.rows.push(line(x.rows.length));
          else x.rows.push(x.rows.splice(i, 1)[0]);
        }
      };
      const typed = (x: Table): void => { x.rows[at][c].text = 'typed'; }, isTheirs = seed % 2 === 1;
      const got = says((isTheirs ? both(base, other, typed, true) : both(base, typed, other, true)).table).filter((x) => x[c] === 'typed');
      // (once, for its own compound; with nothing of it left out silently when its row was deleted here)
      if (isTheirs && !got.length) continue;
      expect(got.map((x) => x[k]), `seed ${seed}`).toEqual([name]);
    }
  }, 120_000);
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
    const t = performance.now(), got = both(base, (x) => { for (const r of x.rows) r[9].text += 'z'; }, (x) => { for (const r of x.rows) r[1].text += ' (dry)'; }, true).table;
    expect([got.rows.length, got.rows[1][1].text, got.rows[2][9].text.at(-1)]).toEqual([3999, '20 (dry)', 'z']);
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
