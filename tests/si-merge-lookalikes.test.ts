// A value typed for one compound is never given to another one, whatever a program that knows
// nothing of the rows' IDs did to the table meanwhile (src/si/merge/tables.ts): it is in the row it
// was typed in, or it waits. The test knows what was done to each row; the program sees only what the table says.

import { describe, expect, it, vi } from 'vitest';
import type { Files } from '../src/si/merge/items';
import { columnsOf, rowsOf } from '../src/si/merge/tables';
import { readEntry, recordOutside } from '../src/si/merge/history';
import { itemsOf } from '../src/si/merge/items';
import { BLANK } from '../src/si/merge/registers';
import { fixture } from './si-merge-fixture';
import { dec, dice, inApp, Person, shared } from './si-merge-helpers';

vi.setConfig({ testTimeout: 60_000 });

const TEXT = 's-c1aa3466', TABLE = 'tables/t-1ece4eb2.json';
const RUNS = Number(process.env.SI_ROWS_RUNS ?? 150), FROM = Number(process.env.SI_ROWS_FROM ?? 1);
const cell = (t: string): any => (t[0] === '@' ? { text: '', image: `images/${t.slice(1)}` } : { text: t });
const says = (c: any): string => (c?.image ? `@${c.image.slice(7)}` : c?.text ?? '');
const grid = (rows: string[][]) => rows.map((r) => r.map(cell));
const start = (head: number, rows: string[][]): Files => { const p = new Person('x', fixture()); return p.json(p.path(TEXT, TABLE), (o) => { o.columns = rows[0].map(() => 'left'); o.header_rows = head; o.rows = grid(rows); delete o.chemweave_ids; }).files; };
const tableOf = (files: Files): string[][] => JSON.parse(dec([...files].find(([k]) => k.endsWith(`/${TABLE}`))![1])).rows.map((r: any[]) => r.map(says));
/** `a` has `rows` instead (`columns` of them), `b` types in Chemweave: the shared table, and what is open. */
function put(files: Files, rows: string[][], at: [number, number], first: number): { table: string[][]; open: string[] } {
  const [a, b, s] = ['a', 'b', 's'].map((w) => new Person(w, files));
  a.json(a.path(TEXT, TABLE), (o) => { o.columns = rows[0].map(() => 'left'); o.rows = grid(rows); }).save();
  b.json(b.path(TEXT, TABLE), inApp((o) => { o.rows[at[0]][at[1]] = { text: 'TYPED' }; })).save();
  s.get(...(first ? [b, a] : [a, b]));
  return { table: tableOf(shared(s)), open: s.open.map((c) => `${c.base} ${c.other}`) };
}

describe('a compound replaced by one that looks like it', () => {
  const PAIRS = [['Ethanol', 'Methanol'], ['Ethanol', 'Ethanolamine'], ['Pyridine', 'Pyridine N-oxide'], ['(R)-2-Butanol', '(S)-2-Butanol'], ['Co', 'CO'], ['1a', '1A'], ['5', '6'], ['@a.png', '@b.png'], ['Tolune', 'Toluene']];
  for (const [is, other] of PAIRS) it(`${is} and ${other}`, () => {
    for (const before of [[], ['1'], ['white solid'], ['1', 'THF']]) for (const now of ['51', '40']) for (const first of [0, 1]) {
      const n = before.length, head = [...before.map((_, i) => `H${i}`), 'Compound', 'Yield', 'Note'];
      const rows = (name: string, y: string): string[][] => [head, [...before.map(() => 'x'), 'Furan', '9', ''], [...before, name, y, ''], [...before.map(() => 'y'), 'Pyrrole', '8', '']];
      const { table, open } = put(start(1, rows(is, '51')), rows(other, now), [2, n + 2], first), row = table.find((r) => r.includes('TYPED'));
      expect([row ? row[n] : is, open.some((x) => x.includes('TYPED'))]).toEqual([is, true]);
    }
  });
});

it(`whatever was done to the table (${RUNS} random ones)`, () => {
  const NAMES = ['Ethanol', 'Methanol', 'Co', 'CO', '5', '6', '7', '(R)-2-Butanol', '(S)-2-Butanol', '@a.png', '@b.png', 'Toluene', 'Tolune'], SAID = ['', '', '51', '40', 'THF', 'DMF', '5'];
  for (let run = FROM; run < FROM + RUNS; run++) {
    const roll = dice(run), of = (n: number): number => Math.floor(roll() * n), pick = <X>(l: readonly X[]): X => l[of(l.length)];
    /** A row: what it is about, and what each column says. */
    type Row = { name: string; said: Record<string, string> };
    const once = of(3) === 0, heads = of(5) ? 1 : 0, cols = ['name', ...['a', 'b', 'note'].slice(of(2))].sort(() => roll() - 0.5), title: Record<string, string> = { name: 'Compound', a: 'Yield', b: pick(['Solvent', 'Yield', '']), note: 'Note' };
    const make = (name: string): Row => ({ name, said: Object.fromEntries(['a', 'b', 'note'].map((c) => [c, pick(SAID)])) });
    let rows: Row[] = [];
    for (const name of NAMES.slice(of(8)).slice(0, 2 + of(3))) for (let k = once ? 1 + of(3) : 1; k > 0; k--) rows.push(make(name));
    const written = (l: Row[], cs: string[]): string[][] => [...(heads ? [cs.map((c) => title[c])] : []), ...l.map((r, i) => cs.map((c) => (c !== 'name' ? r.said[c] : once && i && l[i - 1].name === r.name ? '' : r.name)))];
    const base = written(rows, cols), row = of(rows.length), col = pick(cols.filter((c) => c !== 'name')), about = rows[row], heading = title[col];
    const at: [number, number] = [row + heads, cols.indexOf(col)];
    let now = [...cols];
    const done: string[] = [];
    for (let n = 1 + of(3); n > 0; n--) {
      const what = pick(['replace', 'replace', 'swap', 'sort', 'out', 'in', 'cell', 'column out', 'column moved', 'heading', 'names swapped']), i = of(rows.length), j = of(rows.length);
      done.push(what);
      if (what === 'replace') { const name = rows[i].name, to = pick(NAMES); rows = rows.map((r) => (r.name === name && to !== name ? { ...r, name: to } : r)); }
      else if (what === 'names swapped') { const [x, y] = [rows[i].name, rows[j].name]; if (x !== y) rows = rows.map((r) => (r.name === x || r.name === y ? { ...r, name: r.name === x ? y : x } : r)); }
      else if (what === 'swap' && !once) [rows[i], rows[j]] = [rows[j], rows[i]];
      else if (what === 'sort') rows = [...rows].sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0));
      else if (what === 'out' && rows.length > 1) rows = rows.filter((_, k) => k !== i);
      else if (what === 'in') rows = [...rows.slice(0, i), make(once ? rows[i].name : pick(NAMES)), ...rows.slice(i)];
      else if (what === 'cell') { const c = pick(['a', 'b', 'note']); rows = rows.map((r, k) => (k === i ? { ...r, said: { ...r.said, [c]: pick(SAID) } } : r)); }
      else if (what === 'column out' && now.length > 2) now = now.filter((c) => c !== pick(['a', 'b']));
      else if (what === 'column moved') now = [...now.slice(1), now[0]];
      else if (what === 'heading') title[pick(['a', 'b', 'name'])] = pick(['Yield', 'Time', 'Product']);
    }
    const files = start(heads, base), to = written(rows, now);
    for (const first of [0, 1]) {
      const { table, open } = put(files, to, at, first), r = table.findIndex((x) => x.includes('TYPED'));
      const tell = JSON.stringify({ run, first, done, base, to, at, table, open }, null, 1);
      if (r < 0) { expect(open.some((x) => x.includes('TYPED')), tell).toBe(true); continue; }
      if (open.some((x) => x.includes('TYPED'))) continue;
      // it went in by itself: the name it is read under is the one of the row it was typed in
      const c = table[r].indexOf('TYPED'), nameAt = table[0].findIndex((_, k) => now[k] === 'name');
      let name = '';
      for (let k = r; k >= heads && !name; k--) { name = table[k][nameAt]; if (!once) break; }
      expect(name, tell).toBe(about.name);
      // and that row still says everything it did, in the columns that are left (what is nowhere any more was taken out)
      for (const x of now) if (x !== 'name' && x !== col && about.said[x] && to.some((l) => l.includes(about.said[x]))) expect(table[r], tell).toContain(about.said[x]);
      // (a column without a heading can have got one, and one whose heading alone was changed is the one it was)
      if (heads && heading && JSON.stringify(base.slice(1)) !== JSON.stringify(to.slice(1))) expect(table[0][c], tell).toBe(heading);
    }
    // saved over the shared file itself: it is there, in the row of its name
    const { table } = savedOver(files, to, at), i = table.findIndex((x) => x.includes('TYPED')), tell = JSON.stringify({ run, done, base, to, at, table }, null, 1);
    expect(i, tell).toBeGreaterThan(-1);
    const nameAt = table.slice(0, i + 1).map((x) => x[cols.indexOf('name')]), l = heads ? nameAt.slice(1) : nameAt;
    // (columns that are where they were)
    if (JSON.stringify(table[0]) === JSON.stringify(base[0])) expect(once ? l.filter((x) => x).at(-1) : l.at(-1), tell).toBe(about.name);
  }
}, 60_000 + 400 * RUNS);

it(`rows that were filled in, moved, put in and taken out (${10 * RUNS} random tables)`, () => {
  for (let run = 10 * FROM; run < 10 * (FROM + RUNS); run++) {
    const roll = dice(run), of = (n: number): number => Math.floor(roll() * n), pick = <X>(l: readonly X[]): X => l[of(l.length)];
    type Row = { id: number; cells: string[]; under: string };
    const isCounted = of(3) === 0, isGrouped = of(3) === 0, w = 2 + of(2), names = ['Furan', 'Pyrrole', '1a', '7'].slice(0, 1 + of(4));
    let id = 0;
    const make = (under: string): Row => ({ id: id++, under, cells: [pick(names), ...Array.from({ length: w }, () => pick(['', '', '40', '45', 'THF']))] });
    let groups = Array.from({ length: isGrouped ? 2 : 1 }, (_, k) => ({ name: isGrouped ? `Method ${'AB'[k]}` : '', rows: Array.from({ length: 1 + of(3) }, () => make(`${k}`)) }));
    const written = (): { ids: number[]; rows: string[][] } => {
      const ids = [-1], rows = [[...(isCounted ? ['Entry'] : []), 'S', 'Y', 'Solvent', 'ee'].slice(0, w + 1 + Number(isCounted))];
      for (const g of groups) {
        if (g.name) { ids.push(-2 - 'AB'.indexOf(g.name.at(-1)!)); rows.push([...(isCounted ? [''] : []), g.name, ...Array.from({ length: w }, () => '')]); }
        for (const x of g.rows) { ids.push(x.id); rows.push([...(isCounted ? [String(rows.length)] : []), ...x.cells]); }
      }
      return { ids, rows };
    };
    const was = written(), done: string[] = [];
    for (let n = 1 + of(3); n > 0; n--) {
      const g = pick(groups), i = of(g.rows.length), what = pick(['fill', 'fill', 'fill', 'swap', 'groups', 'in', 'out']);
      done.push(what);
      if (what === 'fill') { const k = g.rows[i].cells.indexOf(''); if (k > 0) g.rows[i] = { ...g.rows[i], cells: g.rows[i].cells.map((t, c) => (c === k ? pick(['40', '45', 'THF']) : t)) }; }
      else if (what === 'swap') { const j = of(g.rows.length); [g.rows[i], g.rows[j]] = [g.rows[j], g.rows[i]]; }
      else if (what === 'groups') groups = [...groups].reverse();
      else if (what === 'in') g.rows.splice(i, 0, make(g.rows[0]?.under ?? ''));
      else if (g.rows.length > 1) g.rows.splice(i, 1);
    }
    const now = written(), got = told(was.rows, now.rows).rows;
    got.forEach((k, j) => {
      if (k === null || was.ids[k] === now.ids[j]) return;
      // taken for another one: only where the two can't be told apart, now or before
      const from = Number(isCounted), same = (a?: string[], b?: string[]): boolean => JSON.stringify(a?.slice(from)) === JSON.stringify(b?.slice(from));
      // (one of two that said the same was taken out, or is this one)
      if (was.rows.some((x, m) => same(x, was.rows[k]) && [-1, j].includes(now.ids.indexOf(was.ids[m])))) return;
      const at = now.ids.indexOf(was.ids[k]), other = was.ids.indexOf(now.ids[j]);
      const tell = JSON.stringify({ run, done, was, now, got, j }, null, 1);
      expect(at < 0 || same(now.rows[at], now.rows[j]) || same(was.rows[k], was.rows[other]), tell).toBe(true);
    });
  }
}, 60_000 + 100 * RUNS);

// (cells as the merge has them, and which row and column each one now is; null: a new one)
const cellsOf = (rows: string[][]): string[][] => { const w = Math.max(...rows.map((r) => r.length)); return rows.map((r) => Array.from({ length: w }, (_, c) => (r[c] ? JSON.stringify([cell(r[c])]) : BLANK))); };
function told(from: string[][], to: string[][], heads: [number, number] = [1, 1]): { rows: (number | null)[]; cols: (number | null)[] } {
  const [a, b] = [cellsOf(from), cellsOf(to)], cols = columnsOf(a, b, a[0].length, b[0].length, heads);
  return { cols, rows: rowsOf(a, b, cols, heads) };
}

describe('which row is which', () => {
  const HEAD = ['Entry', 'Substrate', 'Yield', 'ee'];
  const CASES: [string, string[][], string[][], (number | null)[]][] = [
    // rows that can be more than one now
    ['a blank filled in as another row has it', [HEAD, ['1', 'PhBr', '', ''], ['2', 'PhBr', '40', '']], [HEAD, ['1', 'PhBr', '40', ''], ['2', 'PhBr', '40', '']], [0, null, null]],
    ['and that one put right', [HEAD, ['1', 'PhBr', '', ''], ['2', 'PhBr', '40', '']], [HEAD, ['1', 'PhBr', '40', ''], ['2', 'PhBr', '45', '']], [0, null, null]],
    ['a blank filled in, and one like it was put in', [HEAD, ['1', 'PhBr', '', '']], [HEAD, ['1', 'PhBr', '40', ''], ['2', 'PhBr', '', '']], [0, null, null]],
    ['the same, by group', [['Method', 'S', 'Y'], ['A', '1a', ''], ['B', '1a', '']], [['Method', 'S', 'Y'], ['A', '1a', '40'], ['B', '1a', '']], [0, 1, 2]],
    // rows under headings (a heading itself can be a row that says nothing yet but its name: under another one it is a new one, and its rows stay)
    ['a yield as words above one that is not there yet', [['S', 'Y'], ['Furan', 'trace'], ['Pyrrole', '']], [['S', 'Y'], ['Furan', '5 %'], ['Pyrrole', '']], [0, null, 2]],
    ['a group moved', [['S', 'Y'], ['Method A', ''], ['1a', '5'], ['Method B', ''], ['1a', '6']], [['S', 'Y'], ['Method B', ''], ['1a', '6'], ['Method A', ''], ['1a', '5']], [0, null, 4, null, 2]],
    ['the rows of two groups the other way round', [['S', 'Y'], ['Method A', ''], ['1a', '5'], ['Method B', ''], ['1a', '6']], [['S', 'Y'], ['Method A', ''], ['1a', '6'], ['Method B', ''], ['1a', '5']], [0, 1, null, 3, null]],
    ['the same rows under another heading', [['S', 'Y'], ['Method A', ''], ['1a', '5'], ['Method B', ''], ['1a', '5']], [['S', 'Y'], ['Method B', ''], ['1a', '5']], [0, null, null]],
    ['numbered rows under numbered headings, one renamed', [['Entry', 'S', 'Y'], ['1', 'Method A', ''], ['2', '1a', '5'], ['3', 'Method B', ''], ['4', '1a', '6']], [['Entry', 'S', 'Y'], ['1', 'Method A', ''], ['2', '1a', '5'], ['3', 'Method C', ''], ['4', '1a', '6']], [0, 1, 2, null, null]],
    ['a row that says what the heading said', [['S', 'Y'], ['Method A', ''], ['1a', '5'], ['Method B', ''], ['1b', '6']], [['S', 'Y'], ['Method C', ''], ['Method A', '7'], ['1a', '5'], ['Method B', ''], ['1b', '6']], [0, null, null, null, null, 4]],
    // names written once
    ['a row put in under a name that was replaced', [['S', 'Solvent', 'Y'], ['Furan', 'THF', '5'], ['', 'DMF', '6']], [['S', 'Solvent', 'Y'], ['Pyrrole', 'THF', '5'], ['', 'DMF', '6']], [0, null, null]],
    ['a yield that was filled in under another', [['S', 'Y'], ['Furan', '5'], ['Pyrrole', '']], [['S', 'Y'], ['Furan', '5'], ['Pyrrole', '7']], [0, 1, 2]],
    ['a yield put right above one that is not there yet', [['S', 'Y'], ['Furan', '5'], ['Pyrrole', '']], [['S', 'Y'], ['Furan', '9'], ['Pyrrole', '']], [0, null, 2]],
    // the count of the rows
    ['numbered anew after one was put in', [HEAD, ['1', 'PhBr', '5', ''], ['2', 'PhCl', '6', '']], [HEAD, ['1', 'PhI', '7', ''], ['2', 'PhBr', '5', ''], ['3', 'PhCl', '6', '']], [0, null, 1, 2]],
    ['the count is all that tells them apart', [['Entry', 'Y'], ['1', '5'], ['2', '6']], [['Entry', 'Y'], ['1', '6'], ['2', '5']], [0, null, null]],
    ['blank rows between two', [['S', 'Y'], ['Furan', '5'], ['', ''], ['Pyrrole', '6']], [['S', 'Y'], ['Furan', '5'], ['', ''], ['Pyrrole', '6']], [0, 1, 2, 3]],
  ];
  for (const [name, from, to, rows] of CASES) it(name, () => expect(told(from, to).rows).toEqual(rows));
  it('a number with more digits than a number has is what is written', () => {
    const a = [['["S"]', '["Y"]'], ['[9007199254740993]', '["5"]']], b = [['["S"]', '["Y"]'], ['[9007199254740992]', '["5"]']];
    expect(rowsOf(a, b, [0, 1], [1, 1])).toEqual([0, null]);
  });
  it('a table of many rows that say the same is gone through quickly', () => {
    const l = [['S', 'Y'], ...Array.from({ length: 6000 }, () => ['PhBr', ''])], now = l.map((r, i) => (i === 3000 ? ['PhBr', '5'] : r)), t = performance.now();
    expect(told(l, now).rows[2999]).toBe(2999);
    expect(performance.now() - t).toBeLessThan(5000);
  });
});

describe('which column is which', () => {
  it('more heading rows than before', () => expect(told([['S', 'Y'], ['Furan', '5']], [['S', 'Y'], ['Furan', '5']], [1, 2]).cols).toHaveLength(2));
  it('one of two of the same heading, by the rows that show it', () => {
    expect(told([['S', 'Y', 'Y'], ['Furan', '5', '6'], ['Pyrrole', '', '']], [['S', 'Y', 'Y'], ['Furan', '5', '6'], ['Pyrrole', '', '']]).cols).toEqual([0, 1, 2]);
    expect(told([['S', 'Y', 'Y'], ['Furan', '5', '6']], [['S', 'Y', 'Y'], ['Furan', '6', '5']]).cols).toEqual([0, null, null]);
    expect(told([['S', 'Y', 'Y'], ['Furan', '5', '6'], ['Furan', '6', '5'], ['Indole', '1', '2']], [['S', 'Y', 'Y'], ['Furan', '6', '5'], ['Furan', '5', '6'], ['Indole', '2', '1']]).cols).toEqual([0, null, null]);
  });
  it('one heading changed: the others without one are what they were', () => expect(told([['S', '', 'Y'], ['Furan', '5', '6']], [['S', '', 'Yield'], ['Furan', '5', '6']]).cols).toEqual([0, 1, 2]));
  it('many of the same heading are gone through quickly', () => {
    const l = [Array.from({ length: 1500 }, () => 'Y'), ...Array.from({ length: 4 }, (_, r) => Array.from({ length: 1500 }, (_, c) => `${r}.${c}`))], t = performance.now();
    expect(told(l, l).cols[1499]).toBe(1499);
    expect(performance.now() - t).toBeLessThan(5000);
  });
});

/** What another program saved into the shared file itself, over what someone typed in Chemweave: what they typed is there, in the row of its name. */
function savedOver(files: Files, rows: string[][], at: [number, number]): { table: string[][]; open: string[] } {
  const b = new Person('b', files), s = new Person('s', files);
  const theirs = new Person('x', files).json(b.path(TEXT, TABLE), (o) => { o.columns = rows[0].map(() => 'left'); o.rows = grid(rows); }).files;
  b.json(b.path(TEXT, TABLE), inApp((o) => { o.rows[at[0]][at[1]] = { text: 'TYPED' }; })).save();
  s.get(b);
  recordOutside(s.h.state, itemsOf(theirs).items);
  s.show();
  return { table: tableOf(s.files), open: s.open.map((c) => `${c.base} ${c.other}`) };
}
it('a program that saves over the shared file, without the column a row is known by', () => {
  const { table } = savedOver(start(1, [['Compound', 'Yield', 'ee'], ['Aniline', '51', ''], ['Phenol', '60', '']]), [['Yield', 'ee'], ['51', ''], ['61', '']], [2, 2]);
  expect(table.find((r) => r.includes('TYPED'))).toEqual(expect.arrayContaining(['Phenol', '60']));
});
it('or with another name above it', () => {
  const { table } = savedOver(start(1, [['Compound', 'T', 'ee'], ['Aniline', '25', ''], ['', '60', '']]), [['Compound', 'T', 'ee'], ['Phenol', '25', ''], ['', '60', '']], [2, 2]);
  const r = table.findIndex((x) => x.includes('TYPED'));
  expect(table.slice(0, r + 1).map((x) => x[0]).filter((x) => x).at(-1)).toBe('Aniline');
});

it('the row a waiting value is read by stays with it, and a change file that names another is not read', () => {
  const files = start(1, [['Compound', 'Solvent', 'ee'], ['Furan', 'THF', '5'], ['', 'DMF', '6']]), [a, b, s] = ['a', 'b', 's'].map((w) => new Person(w, files));
  a.json(a.path(TEXT, TABLE), (o) => { o.rows[1][0].text = 'Pyrrole'; }).save();
  b.json(b.path(TEXT, TABLE), inApp((o) => { o.rows[2][2].text = 'TYPED'; })).save();
  s.get(a, b);
  const names = (l: string[][]): string[] => l.map((r) => r[0]), table = tableOf(shared(s));
  expect(table.some((r) => r.includes('TYPED')) ? names(table) : s.open.map((c) => `${c.base} ${c.other}`).join(' ')).toContain('Furan');
  const e = JSON.parse(JSON.stringify(a.h.state.entries.at(-1))), d = e.deletions.find((x: any) => x.names), change = (f: (d: any) => void): unknown => { const x = JSON.parse(JSON.stringify(e)); f(x.deletions[e.deletions.indexOf(d)]); return readEntry(x); };
  expect(readEntry(e)).not.toBeNull();
  expect(d.names).toHaveLength(1);
  for (const f of [(x: any) => x.names.push(x.names[0]), (x: any) => { x.names = ['x']; }, (x: any) => { x.names = [3]; }, (x: any) => { x.names = [e.changes.find((c: any) => c.after !== null && c.key.includes('@r/')).key]; }, (x: any) => { x.about = [3]; }, (x: any) => { x.about = ['no cell']; }]) expect(change(f)).toBeNull();
});

describe('a heading row renamed by a program that saves over the shared file', () => {
  const under = (table: string[][], c: number): string | undefined => { const r = table.findIndex((x) => x.includes('TYPED')); return r < 0 ? undefined : table.slice(0, r).map((x) => x[c]).filter((x) => x.startsWith('Method')).at(-1); };
  it('stays over the row someone typed in, also where that has a blank under a name of the group before', () => {
    const rows = [['S', 'Solvent', 'Y', 'ee'], ['Method A', '', '', ''], ['Indole', 'THF', '5', '1'], ['Method B', '', '', ''], ['Furan', '', '6', '2']], now = rows.map((r) => [...r]); now[3][0] = 'Method C';
    expect(under(savedOver(start(1, rows), now, [4, 3]).table, 0)).toBe('Method B');
  });
  it('and where the row says nothing but its name', () => {
    const rows = [['S', 'Solvent', 'Y', 'ee'], ['Method A', '', '', ''], ['Indole', 'THF', '5', '1'], ['Method B', '', '', ''], ['Furan', '', '', '']], now = rows.map((r) => [...r]); now[3][0] = 'Method C';
    for (const c of [1, 2, 3]) expect([c, under(savedOver(start(1, rows), now, [4, c]).table, 0)]).toEqual([c, 'Method B']);
    // (changed by two people apart: it waits, or is there with its heading)
    expect([0, 1].map((first) => under(put(start(1, rows), now, [4, 3], first).table, 0))).toEqual([undefined, 'Method B']);
  });
  it('and where the rows are numbered', () => {
    for (const l of [['1', '2', '3', '4'], ['', '1', '', '2']]) {
      const rows = [['Entry', 'S', 'Y', 'ee'], [l[0], 'Method A', '', ''], [l[1], 'Indole', '5', '1'], [l[2], 'Method B', '', ''], [l[3], 'Furan', '6', '2']], now = rows.map((r) => [...r]); now[3][1] = 'Method C';
      expect(under(savedOver(start(1, rows), now, [4, 3]).table, 1)).toBe('Method B');
    }
  });
  it('a waiting row says its name, also where that is right of another column', () => {
    const files = start(1, [['Solvent', 'S', 'Y'], ['THF', 'Furan', '5'], ['DMF', '', '6']]), [a, b, s] = ['a', 'b', 's'].map((w) => new Person(w, files));
    a.json(a.path(TEXT, TABLE), (o) => { o.rows.splice(2, 1); }).save();
    b.json(b.path(TEXT, TABLE), inApp((o) => { o.rows[2][2].text = 'TYPED'; })).save();
    s.get(a, b);
    expect(s.open.map((c) => `${c.base} ${c.other}`).join(' ')).toContain('Furan');
  });
});
