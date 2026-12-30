// What the rows and columns of an SI table are called (src/si/table-ids.ts), and what a merge
// makes of two people's changes to one table, made with Chemweave's own table commands.

import { describe, expect, it, vi } from 'vitest';
import type { Files } from '../src/si/merge/items';
import { lostIn } from '../src/si/merge/check';
import { gridOf } from '../src/si/merge/engine';
import { addEntry } from '../src/si/merge/history';
import { undoing } from '../src/si/merge/record';
import { rowsOf } from '../src/si/merge/tables';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';
import { deleteColumn, deleteRow, insertColumn, insertRow, pasteCells, squareUp } from '../src/si/tables';
import { fixture } from './si-merge-fixture';
import { C, inApp, Person, read, shared } from './si-merge-helpers';

// (each puts copies together dozens of times: 2 to 5 seconds, more on a busy machine)
vi.setConfig({ testTimeout: 30_000 });

const TEXT = 's-c1aa3466', TABLE = 'tables/t-1ece4eb2.json';
type Table = any;
const cells = (...rows: string[][]) => rows.map((r) => r.map((text) => ({ text })));
const edit = (p: Person, f: (t: Table) => void): Person => p.json(p.path(TEXT, TABLE), inApp(f)).save();
const elsewhere = (p: Person, f: (t: Table) => void): Person => p.json(p.path(TEXT, TABLE), f).save();
const table = (files: Files): Table => read(files, TEXT, TABLE);
const textsOf = (files: Files): string[][] => table(files).rows.map((r: any[]) => r.map((c) => c?.text ?? ''));
const withTable = (...rows: string[][]): Files => new Person('x', fixture()).json(new Person('x', fixture()).path(TEXT, TABLE), (o) => { o.columns = rows[0].map(() => 'left'); o.header_rows = 1; o.rows = cells(...rows); }).files;
const team = (files: Files, ...who: string[]): Person[] => who.map((w) => new Person(w, files));
const sync = (s: Person, ...people: Person[]): void => { s.get(...people); for (const p of people) p.get(s); };
const type = (r: number, c: number, text: string) => (t: Table): void => { squareUp(t); t.rows[r][c].text = text; };
const orders = <X>(...p: X[]): X[][] => (p.length < 2 ? [p] : p.flatMap((x, i) => orders(...p.filter((_, k) => k !== i)).map((l) => [x, ...l])));
const undo = (p: Person): void => { const { stuck: _, ...u } = undoing(p.h.state, p.who, p.h.state.entries.filter((e) => e.who === p.who).at(-1)!); addEntry(p.h.state, p.me, u); p.show(); };

describe('what rows and columns are called', () => {
  const start = (): Table => ({ id: 't-1', columns: ['left', 'left'], header_rows: 1, rows: cells(['Compound', 'Yield'], ['Toluene', ''], ['Benzene', ''], ['Xylene', '']) });
  it('is by place at first, and kept as rows and columns are added and taken out', () => {
    const t = start();
    insertRow(t, 2); deleteRow(t, 1); insertColumn(t, 1); deleteColumn(t, 0);
    const { rows, cols } = t.chemweave_ids;
    expect([rows[0], ...rows.slice(2), cols[1]]).toEqual(['0', '2', '3', '1']);
    expect([rows.length, cols.length]).toEqual([4, 2]);
    for (const x of [rows[1], cols[0]]) expect(x).toMatch(/^[a-z][0-9a-z]+$/);
  });
  it('goes with the rows of a table pasted in another order, and a new one has its own', () => {
    const paste = (t: Table): string[] => { pasteCells(t, 1, 0, cells(['Benzene', '5'], ['Furan', '6'], ['Toluene', '7'])); return t.chemweave_ids.rows; };
    const ids = paste(start());
    expect([ids[0], ids[1], ids[3]]).toEqual(['0', '2', '1']);
    expect(['0', '1', '2', '3']).not.toContain(ids[2]);
    // (two people who paste the same have the same new row)
    expect(paste(start())).toEqual(ids);
  });
  it('stays when only some cells of the rows are pasted over', () => {
    const t = start();
    pasteCells(t, 1, 1, cells(['5'], ['6'], ['7']));
    expect(t.chemweave_ids).toMatchObject({ rows: ['0', '1', '2', '3'], cols: ['0', '1'] });
    pasteCells(t, 1, 0, cells(['Furan'], ['Toluene']));
    expect(t.chemweave_ids.rows).toEqual(['0', '1', '2', '3']);
  });
  it('is left as it is when it does not fit the table', () => {
    const t = { ...start(), chemweave_ids: { rows: ['0', '0', '1'], cols: ['0'] } };
    insertRow(t, 1);
    expect(t.chemweave_ids).toEqual({ rows: ['0', '0', '1'], cols: ['0'] });
  });
});

it('a table the editor saves with the rows it has now on disk has their IDs too', async () => {
  const folder = new MemoryFolder(); folder.files = new Map(fixture());
  const p = await SiProject.open(folder), s = p.sections.find((x) => x.id === TEXT)!, id = 't-1ece4eb2';
  const base = (await p.readTable(s, id))! as Table; insertRow(base, 1); await p.writeTable(s, base);
  const mine = JSON.parse(JSON.stringify(base)), disk = JSON.parse(JSON.stringify(base));
  insertRow(disk, 2); insertColumn(disk, 0); await p.writeTable(s, disk);
  mine.label = 'S9';
  const got = (await p.saveTableEdits(s, id, mine, undefined, base)) as Table;
  expect([got.label, got.rows, got.chemweave_ids]).toEqual(['S9', disk.rows, disk.chemweave_ids]);
});

describe('changes made with the table commands', () => {
  // (two rows and two columns that say the same: only what they are called tells them apart)
  const files = withTable(['Substrate', 'Yield', 'Yield'], ['Toluene', '', ''], ['Toluene', '', ''], ['Benzene', '', '']);
  const CHANGES: [string, (t: Table) => void][] = [
    ['a row put in', (t) => insertRow(t, 1)], ['a row put in and filled in', (t) => { insertRow(t, 2); t.rows[2] = cells(['Toluene', '1', '2'])[0]; }],
    ['a row taken out', (t) => deleteRow(t, 1)], ['a column put in', (t) => insertColumn(t, 1)], ['a column taken out', (t) => deleteColumn(t, 1)],
    ['two rows put in and one taken out', (t) => { insertRow(t, 1); insertRow(t, 1); deleteRow(t, 3); }],
  ];
  for (const [name, change] of CHANGES) it(`a colleague's value stays in its cell: ${name}`, () => {
    for (const how of ['typed', 'as another program does']) for (const order of [0, 1]) {
      const [a, b, s] = team(files, 'a', 'b', 's');
      edit(a, change); (how === 'typed' ? edit : elsewhere)(b, type(2, 2, 'TYPED'));
      s.get(...(order ? [b, a] : [a, b]));
      const t = table(shared(s)), r = t.rows.findIndex((x: any[]) => x.some((c) => c?.text === 'TYPED')), c = t.rows[r].findIndex((x: any) => x?.text === 'TYPED');
      expect([s.open, t.chemweave_ids.rows[r], t.chemweave_ids.cols[c]]).toEqual([[], '2', '2']);
    }
  });
  it('two people who each put in a row in an older file have both', () => {
    for (const order of [0, 1]) {
      const [a, b, s] = team(files, 'a', 'b', 's');
      edit(a, (t) => { insertRow(t, 1); t.rows[1][0].text = 'Furan'; }); edit(b, (t) => { insertRow(t, 1); t.rows[1][0].text = 'Indole'; });
      s.get(...(order ? [b, a] : [a, b]));
      expect([s.open, textsOf(shared(s)).map((r) => r[0]).sort()]).toEqual([[], ['Benzene', 'Furan', 'Indole', 'Substrate', 'Toluene', 'Toluene']]);
      // and both can go on with it
      a.get(s); b.get(s);
      const at = (p: Person, x: string): number => textsOf(p.files).findIndex((r) => r[0] === x);
      edit(a, (t) => deleteRow(t, at(a, 'Indole'))); edit(b, type(at(b, 'Furan'), 1, '88'));
      s.get(a, b);
      expect([s.open, textsOf(shared(s)).find((r) => r[0] === 'Furan')]).toEqual([[], ['Furan', '88', '']]);
    }
  });
  it('a value typed in a row someone deleted waits, also after they took that back', () => {
    const [a, b, s] = team(files, 'a', 'b', 's');
    edit(a, (t) => deleteRow(t, 2)); edit(b, type(2, 1, 'TYPED')); s.get(a, b);
    expect(s.open.map((c) => c.kind)).toEqual(['part']);
    undo(a); s.get(a);
    expect([s.open, textsOf(shared(s))[2]]).toEqual([[], ['Toluene', 'TYPED', '']]);
  });
  it('a row deleted and put back in the editor is the one it was', () => {
    const [a, b, s] = team(files, 'a', 'b', 's');
    let was = '';
    edit(a, (t) => { insertRow(t, 0); deleteRow(t, 0); was = JSON.stringify(t); deleteRow(t, 2); });
    edit(b, type(2, 1, 'TYPED'));
    edit(a, (t) => { for (const k of Object.keys(t)) delete t[k]; Object.assign(t, JSON.parse(was)); });
    s.get(a, b);
    expect([s.open, textsOf(shared(s))]).toEqual([[], [['Substrate', 'Yield', 'Yield'], ['Toluene', '', ''], ['Toluene', 'TYPED', ''], ['Benzene', '', '']]]);
  });
  it('a table sorted by another program, that left what the rows were called, is told by what it says', () => {
    const named = withTable(['Substrate', 'Yield'], ['Toluene', '1'], ['Benzene', '2'], ['Xylene', '3']), [a, b, s] = team(named, 'a', 'b', 's');
    edit(a, (t) => { insertRow(t, 1); t.rows[1][0].text = 'Furan'; t.rows[1][1].text = '4'; }); b.get(a); s.get(a);
    elsewhere(a, (t) => { t.rows = [t.rows[0], t.rows[4], t.rows[3], t.rows[2], t.rows[1]]; });
    edit(b, type(2, 1, 'TYPED')); s.get(a, b);
    expect([s.open, textsOf(shared(s)).find((r) => r.includes('TYPED'))]).toEqual([[], ['Toluene', 'TYPED']]);
  });
});

describe('a table that another program changed, and Chemweave after that', () => {
  const NAMES = ['Toluene', 'Benzene', 'Xylene', 'Furan'], files = withTable(['Substrate', 'Yield'], ...NAMES.map((x) => [x, '']));
  const row = (x: string) => cells([x, ''])[0], at = (t: Table, x: string): number => t.rows.findIndex((r: any[]) => r[0].text === x);
  const typeAt = (x: string, text: string) => (t: Table): void => { t.rows[at(t, x)][1].text = text; };
  /** What b typed for a compound is in its row, or waits; whatever a did, in whatever order it arrives. */
  const stays = (base: Files, x: string, a: (p: Person) => void, orders = [0, 1]): void => {
    for (const order of orders) {
      const [p, b, s] = team(base, 'a', 'b', 's');
      edit(b, typeAt(x, '85')); a(p); s.get(...(order ? [b, p] : [p, b]));
      const now = textsOf(shared(s)), has = now.filter((r) => r.includes('85'));
      expect([has.map((r) => r[0]), has.length > 0 || JSON.stringify(s.open).includes('85')]).toEqual([has.length ? [x] : [], true]);
    }
  };
  const named = (() => { const [p] = team(files, 'p'); return edit(p, (t) => { insertRow(t, 5); t.rows[5] = row('Indole'); }).files; })();
  const both = [files, named];
  it('rows put in or taken out there, and the numbers left as they were or taken out, are not the ones of those numbers', () => {
    const REMOVE: [string, (t: Table) => void][] = [['left', () => {}], ['taken out', (t) => { delete t.chemweave_ids; }], ['numbered again', (t) => { t.chemweave_ids = { rows: t.rows.map((_: unknown, i: number) => String(i)), cols: ['0', '1'] }; }]];
    const THERE: ((t: Table) => void)[] = [(t) => t.rows.splice(1, 0, row('Pyrrole')), (t) => t.rows.splice(1, 1), (t) => t.rows.splice(2, 1), (t) => t.rows.reverse().unshift(t.rows.pop()), (t) => { t.rows.splice(2, 1); t.rows.push(row('Pyrrole')); }];
    const THEN: ((t: Table) => void)[] = [(t) => { t.rows[1][1].text = '9'; }, (t) => { insertRow(t, 1); t.rows[1] = row('Quinoline'); }, (t) => deleteRow(t, 3), (t) => { deleteRow(t, 3); deleteRow(t, 2); }, (t) => { insertRow(t, 4); insertRow(t, 1); }];
    // (each pair of the lists, with one table, compound and order of arrival after another)
    let n = 0;
    for (const [, ids] of REMOVE) for (const there of THERE) for (const then of THEN) { stays(both[n % 2], ['Toluene', 'Xylene'][(n >> 1) % 2], (p) => { p.json(p.path(TEXT, TABLE), (t) => { there(t); ids(t); }); edit(p, then); }, [(n >> 2) % 2]); n++; }
  });
  it('also when that was saved by itself first, or a row had been deleted before', () => {
    stays(files, 'Benzene', (p) => { elsewhere(p, (t) => t.rows.splice(1, 1)); edit(p, (t) => { t.rows[2][1].text = '9'; }); });
    const [p] = team(files, 'p'), less = edit(p, (t) => deleteRow(t, 1)).files;
    stays(less, 'Xylene', (q) => { q.json(q.path(TEXT, TABLE), (t) => { delete t.chemweave_ids; t.rows.push(row('Pyrrole')); }); edit(q, (t) => { t.rows[1][1].text = '9'; }); });
    const [a, b, s] = team(files, 'a', 'b', 's');
    edit(a, (t) => deleteRow(t, 4)); edit(b, typeAt('Toluene', '85')); s.get(a);
    const c = new Person('c', files); c.get(s);
    elsewhere(c, (t) => { t.rows.splice(1, 0, row('Pyrrole')); t.chemweave_ids = { rows: ['0', '1', '2', '3', '4'], cols: ['0', '1'] }; });
    s.get(b, c);
    expect([textsOf(shared(s)).find((r) => r[1] === '85'), s.open]).toEqual([['Toluene', '85'], []]);
  });
  it('columns there are told by their headings', () => {
    const wide = withTable(['Substrate', 'Yield', 'Conversion', 'Time'], ['Toluene', '', '', '1 h'], ['Benzene', '', '', '2 h']);
    for (const order of [0, 1]) {
      const [a, b, s] = team(wide, 'a', 'b', 's');
      a.json(a.path(TEXT, TABLE), (t) => { for (const r of t.rows) r.splice(1, 1); t.columns.splice(1, 1); });
      edit(a, (t) => { t.rows[1][2].text = '3 h'; }); edit(b, type(2, 1, '85')); s.get(...(order ? [b, a] : [a, b]));
      // (taken out while someone typed in it: that waits, and the value is under its own heading or in what waits)
      const now = textsOf(shared(s)), under = now[0].filter((_, c) => now[2][c] === '85');
      expect([under.length ? under : ['Yield'], s.open.length]).toEqual([['Yield'], 1]);
    }
  });
});

it('blank rows and columns that two people paste, or one pastes again, are each their own', () => {
  const files = withTable(['Substrate', 'Conversion', 'Yield'], ['Toluene', '', '']), block = cells(['', '', ''], ['Benzene', '', '']);
  const fill = (l: string[]) => (t: Table): void => { pasteCells(t, 2, 0, block); t.rows[2] = cells(l)[0]; };
  for (const order of [0, 1]) {
    const [a, b, s] = team(files, 'a', 'b', 's');
    edit(a, fill(['Furan', '99', ''])); edit(b, fill(['Indole', '', '12'])); s.get(...(order ? [b, a] : [a, b]));
    expect([textsOf(shared(s)).slice(1).sort(), s.open]).toEqual([[['Benzene', '', ''], ['Furan', '99', ''], ['Indole', '', '12'], ['Toluene', '', '']], []]);
  }
  const [a, c, s] = team(files, 'a', 'c', 's');
  edit(a, fill(['Furan', '', ''])); c.get(a); edit(c, type(2, 2, '12'));
  edit(a, (t) => { deleteRow(t, 3); deleteRow(t, 2); }); edit(a, fill(['Indole', '', ''])); s.get(a, c);
  expect([textsOf(shared(s)).find((r) => r[0] === 'Indole'), JSON.stringify([textsOf(shared(s)), s.open]).includes('12')]).toEqual([['Indole', '', ''], true]);
  const head = (h: string, r: number, x: string) => (t: Table): void => { pasteCells(t, 0, 2, cells(['Yield', '', 'Time'])); t.rows[0][3].text = h; t.rows[r][3].text = x; };
  const two = withTable(['Substrate', 'Conversion', 'Yield'], ['Toluene', '', ''], ['Benzene', '', '']), [d, e, z] = team(two, 'd', 'e', 'z');
  edit(d, head('ee', 1, '99')); edit(e, head('dr', 2, '20:1')); z.get(d, e);
  const t = textsOf(shared(z));
  expect([t[1][t[0].indexOf('ee')], t[2][t[0].indexOf('dr')], t[2][t[0].indexOf('ee')], t[0].filter((h) => h === 'Time').length]).toEqual(['99', '20:1', '', 1]);
});

it('two names exchanged by typing are asked about, when a colleague typed in one of the rows', () => {
  const [a, b, s] = team(withTable(['Substrate', 'Conversion', 'Yield'], ['Toluene', '50', ''], ['Benzene', '60', '']), 'a', 'b', 's');
  edit(a, (t) => { t.rows[1][0].text = 'Benzene'; t.rows[2][0].text = 'Toluene'; }); edit(b, type(1, 2, '85')); s.get(a, b);
  expect([textsOf(shared(s))[1], s.open.map((c) => c.kind)]).toEqual([['Benzene', '50', '85'], ['check']]);
});

it('a large paste of other rows is quick', () => {
  const t = { id: 't', columns: ['left', 'left'], header_rows: 1, rows: cells(['Compound', 'Yield'], ...Array.from({ length: 4000 }, (_, i) => [`Compound ${i}`, `${i}`])) }, from = performance.now();
  pasteCells(t, 1, 0, cells(...Array.from({ length: 4000 }, (_, i) => [`${i * 7}.5`, `${i * 3}.1`])));
  expect(performance.now() - from).toBeLessThan(5000);
  // (one cell of a wide one: nothing is looked for)
  const wide = { id: 't', columns: Array(14).fill('left'), header_rows: 1, rows: cells(...Array.from({ length: 4000 }, (_, i) => Array.from({ length: 14 }, (_x, j) => `${(i * (j + 3)) % 60}`))) }, then = performance.now();
  pasteCells(wide, 5, 5, cells(['1']));
  expect(performance.now() - then).toBeLessThan(1000);
});

describe('a row that is made another one while someone types in it', () => {
  const files = withTable(['Substrate', 'Time', 'Yield'], ['Toluene', '1 h', ''], ['Benzene', '1 h', '']);
  it('is asked about, once, and closed when someone says that it is right', () => {
    for (const order of [0, 1]) {
      const [a, b, s] = team(files, 'a', 'b', 's');
      edit(a, type(1, 0, 'Furan')); edit(b, type(1, 2, '85'));
      s.get(...(order ? [b, a] : [a, b]));
      expect([textsOf(shared(s))[1], s.open.map((c) => c.kind)]).toEqual([['Furan', '1 h', '85'], ['check']]);
      a.get(s); b.get(s);
      expect([a.open.map((c) => c.id), b.open.map((c) => c.id)]).toEqual([s.open.map((c) => c.id), s.open.map((c) => c.id)]);
      b.decide(b.open[0], 'accept'); s.get(b); a.get(s);
      expect([a.open, s.open]).toEqual([[], []]);
      // (and not again for something else)
      edit(a, type(2, 2, '9')); s.get(a);
      expect(s.open).toEqual([]);
    }
  });
  it('is not asked about when nobody else typed in it, they knew of the name, or only how it is written changed', () => {
    const nothing = (f: (a: Person, b: Person, s: Person) => void): void => { const [a, b, s] = team(files, 'a', 'b', 's'); f(a, b, s); s.get(a, b); expect(s.open).toEqual([]); };
    nothing((a, b) => { edit(a, type(1, 0, 'Furan')); edit(b, type(2, 2, '85')); });
    nothing((a, b) => { edit(a, type(1, 0, 'Furan')); b.get(a); edit(b, type(1, 2, '85')); });
    nothing((a, b) => { edit(b, type(1, 2, '85')); a.get(b); edit(a, type(1, 0, 'Furan')); });
    nothing((a) => { edit(a, (t) => { type(1, 0, 'Furan')(t); t.rows[1][2].text = '85'; }); });
    nothing((a, b) => { edit(a, type(1, 0, 'toluene ')); edit(b, type(1, 2, '85')); });
  });
  it('is asked about when a heading is made another one, and not when it is only added to', () => {
    for (const [heading, n] of [['Conversion', 1], ['Yield (%)', 0]] as const) {
      const [a, b, s] = team(files, 'a', 'b', 's');
      edit(a, type(0, 2, heading)); edit(b, type(1, 2, '85')); s.get(a, b);
      expect(s.open.map((c) => c.kind)).toEqual(n ? ['check'] : []);
    }
  });
});

describe('tables where no one column says which row it is', () => {
  // (as another program changes them: nothing but what they say)
  const HEAD = ['Substrate', 'Time', 'Conversion', 'Yield'], files = withTable(HEAD, ['Toluene', '1 h', '', ''], ['Benzene', '1 h', '', ''], ['Toluene', '2 h', '', ''], ['Benzene', '2 h', '', '']);
  it('a value stays with its compound and time when the table was sorted', () => {
    const make = (): Person[] => {
      const [a, b, c] = team(files, 'a', 'b', 'c');
      elsewhere(a, (t) => { t.rows = cells(HEAD, ['Benzene', '1 h', '10', ''], ['Benzene', '2 h', '20', ''], ['Toluene', '1 h', '30', ''], ['Toluene', '2 h', '40', '']); });
      elsewhere(b, (t) => { t.rows[1][3].text = '61'; }); elsewhere(c, (t) => { t.rows[4][3].text = '64'; });
      return [a, b, c];
    };
    for (const order of orders(...make())) {
      const [s] = team(files, 's'); s.get(...order);
      const at = (x: string): string[] | undefined => textsOf(shared(s)).find((r) => r[3] === x);
      expect([at('61'), at('64'), s.open]).toEqual([['Toluene', '1 h', '30', '61'], ['Benzene', '2 h', '20', '64'], []]);
    }
  });
  it('a value stays under its heading when two columns’ values were exchanged', () => {
    const two = [['Run', 'Yield', 'Yield'], ['Compound', 'Isolated', 'NMR'], ['A', '50', '60'], ['B', '55', '65'], ['C', '70', '80']];
    const one = [['Run', 'Isolated yield', 'NMR yield'], ...two.slice(2)], same = [['Run', 'Yield', 'Yield'], ...two.slice(2)];
    for (const rows of [two, one, same]) for (const order of [0, 1]) {
      const heads = rows === two ? 2 : 1, base = new Person('x', withTable(...rows)).json(new Person('x', withTable(...rows)).path(TEXT, TABLE), (o) => { o.header_rows = heads; }).files;
      const [a, b, s] = team(base, 'a', 'b', 's');
      elsewhere(a, (t) => { for (const r of [heads, heads + 1]) [t.rows[r][1], t.rows[r][2]] = [t.rows[r][2], t.rows[r][1]]; }); edit(b, (t) => { t.rows[heads + 2][1].text = '72'; });
      s.get(...(order ? [b, a] : [a, b]));
      // (under two headings that say the same, nobody can know: there it is only not lost)
      if (rows === same) expect(JSON.stringify([textsOf(shared(s)), s.open])).toContain('72'); else expect(textsOf(shared(s))[heads + 2]).toEqual(['C', '72', '80']);
    }
  });
  it('what two people put in place of one row are two rows, neither with the other’s values', () => {
    const old = withTable(HEAD, ['Toluene', '1 h', '10', '20'], ['Benzene', '1 h', '30', '40']);
    for (const order of [0, 1]) {
      const [a, b, s] = team(old, 'a', 'b', 's');
      elsewhere(a, (t) => { t.rows[1] = cells(['Furan', '6 h', '75', ''])[0]; }); elsewhere(b, (t) => { t.rows[1] = cells(['Indole', '6 h', '', '85'])[0]; });
      s.get(...(order ? [b, a] : [a, b]));
      expect(textsOf(shared(s)).slice(1).sort()).toEqual([['Benzene', '1 h', '30', '40'], ['Furan', '6 h', '75', ''], ['Indole', '6 h', '', '85']]);
    }
  });
});

it('what comes back in a cell that someone emptied, and a colleague typed in meanwhile, waits beside that', () => {
  const files = withTable(['Substrate', 'Yield', 'Conversion'], ['Toluene', '', '']);
  for (const order of [0, 1]) {
    const [a, c, s] = team(files, 'a', 'c', 's');
    edit(c, type(1, 1, '91')); edit(c, (t) => { t.rows[1][1].text = ''; t.rows[1][2].text = '91'; });
    a.get(c); edit(a, type(1, 1, '64')); undo(c);
    s.get(...(order ? [c, a] : [a, c]));
    expect([textsOf(shared(s))[1], s.open.map((x) => x.kind)]).toEqual([['Toluene', '64', ''], ['part']]);
    a.get(s); a.decide(a.open[0], 'accept');
    expect([textsOf(a.files)[1], a.open]).toEqual([['Toluene', '91', ''], []]);
  }
});

it('so does what comes back in a field, a note under a table and a paragraph', () => {
  const field = (p: Person, x: string): Person => p.compound(C, (o) => { o.values.physical_state.text = x; }).save();
  const note = (p: Person, x: string): Person => edit(p, (t) => { t.footnotes = ['First.', x]; });
  const paragraph = (p: Person, x: string): Person => p.text(p.path(TEXT, 'content.txt'), () => `Before.\n${x}\nAfter.`).save();
  const WAYS: [typeof field, (f: Files) => unknown][] = [[field, (f) => read(f, C).values.physical_state.text], [note, (f) => table(f).footnotes[1]], [paragraph, (f) => new TextDecoder().decode([...f].find(([k]) => k.includes(TEXT) && k.endsWith('content.txt'))![1])]];
  for (const [set, get] of WAYS) for (const order of [0, 1]) {
    const [x] = team(fixture(), 'x'), [a, c, s] = team(set(x, '').files, 'a', 'c', 's');
    set(c, 'white solid'); set(c, ''); a.get(c); set(a, 'yellow oil'); undo(c);
    s.get(...(order ? [c, a] : [a, c]));
    expect([get(shared(s)), s.open.map((o) => o.other ?? '').join()]).toEqual([expect.stringContaining('yellow oil'), expect.stringContaining('white solid')]);
  }
});

it('so does a part of a field that was cleared, whatever else is in it', () => {
  // (as the app leaves them: a unit, a method or another part stays)
  const WAYS: [string, string, Record<string, unknown>][] = [['yield', 'percent', { mass: '', mass_unit: 'mg' }], ['yield', 'percent', { mass: '5', mass_unit: 'mg' }], ['hrms', 'found', { ionization: 'ESI', adduct: '[M+H]+' }], ['physical_state', 'text', { typed: false }]];
  for (const [name, part, rest] of WAYS) for (const empty of ['', '  ']) for (const order of [0, 1]) {
    const set = (p: Person, x: string): Person => p.compound(C, (o) => { o.values[name] = { [part]: x, ...rest }; }).save();
    const [x] = team(fixture(), 'x'), [a, c, s] = team(set(x, '').files, 'a', 'c', 's');
    set(c, 'first typed'); set(c, empty); a.get(c); set(a, 'typed after'); undo(c);
    s.get(...(order ? [c, a] : [a, c]));
    expect([read(shared(s), C).values[name][part], s.open.map((o) => o.other ?? '').join()], `${name} ${empty}`).toEqual(['typed after', expect.stringContaining('first typed')]);
  }
});

it('going back on a save that moved values leaves one where it is when its old place was typed over', () => {
  const [a] = team(withTable(['Substrate', 'Yield', 'ee'], ['Toluene', '91', '12'], ['Benzene', '85', '30']), 'a');
  const back = (at: number): string[] => { const { stuck, ...u } = undoing(a.h.state, 'a', a.h.state.entries[at]); addEntry(a.h.state, a.me, u); a.show(); return stuck; };
  // two columns' values exchanged, then one typed over
  edit(a, (t) => { for (const r of t.rows.slice(1)) [r[1].text, r[2].text] = [r[2].text, r[1].text]; }); edit(a, type(1, 1, '7'));
  expect(back(0)).toHaveLength(2);
  expect(textsOf(a.files).slice(1)).toEqual([['Toluene', '7', '91'], ['Benzene', '85', '30']]);
});

// (each order is a test of its own: together they take more than half of a test's time limit)
it.each(['column', 'row'])('a value typed where a column and a row go, deleted by two people, the %s first, is in the question about each, and in none once it was let go', (one) => {
  const files = withTable(['Substrate', 'Yield', 'Time'], ['Toluene', '', ''], ['Benzene', '', '']);
  const row = (t: Table): void => { deleteRow(t, 1); }, column = (t: Table): void => { deleteColumn(t, 2); };
  const [first, then] = one === 'column' ? [column, row] : [row, column];
  for (const order of orders(0, 1, 2)) for (const choice of ['accept', 'reject'] as const) for (const at of [0, 1]) {
    const [a, b, c, s] = team(files, 'a', 'b', 'c', 's');
    edit(b, first); edit(a, type(1, 2, 'VAL')); c.get(b); edit(c, then);
    for (const i of order) s.get([a, b, c][i]);
    sync(s, a, b, c);
    const asked = s.open.filter((x) => x.id.endsWith('|deleted'));
    expect(asked).toHaveLength(2); for (const x of asked) expect(x.base).toContain('VAL');
    // (one that asks who typed it asks whether it stays, not whether it goes)
    const isLetGo = (choice === 'accept') !== asked[at].id.includes('+');
    s.decide(asked[at], choice); sync(s, a, b, c);
    if (isLetGo) expect([s.open, JSON.stringify(textsOf(shared(s))).includes('VAL'), lostIn(s.h.state)]).toEqual([[], false, []]);
    else for (const p of [s, a, b, c]) expect(JSON.stringify([textsOf(shared(p)), p.open])).toContain('VAL');
  }
});

it('what was typed in a column or row that two people then delete is all in the question, and there again if it stays', () => {
  const files = withTable(['Substrate', 'Yield', 'Time'], ['Toluene', '', ''], ['Benzene', '', '']);
  for (const [cut, at] of [[(t: Table) => deleteColumn(t, 2), [2, 2]], [(t: Table) => deleteRow(t, 1), [1, 1]]] as const) for (const order of orders(0, 1, 2)) for (const choice of ['accept', 'reject'] as const) {
    const [a, b, c, s] = team(files, 'a', 'b', 'c', 's'), all = ['44', '55', '66'];
    // (two in one cell, and one of somebody who knows of neither)
    edit(a, type(1, 2, '55')); edit(b, type(1, 2, '44')); edit(b, cut); edit(c, type(at[0], at[1], '66'));
    a.get(b); edit(a, cut);
    for (const i of order) s.get([a, b, c][i]);
    sync(s, a, b, c);
    for (const p of [s, a, b, c]) for (const x of all) expect(JSON.stringify([textsOf(shared(p)), p.open])).toContain(x);
    for (let q = b.open.find((x) => x.id.endsWith('|deleted')); q; q = b.open.find((x) => x.id.endsWith('|deleted'))) { b.decide(q, choice); sync(s, a, b, c); }
    for (const p of [s, a, b, c]) expect([all.filter((x) => JSON.stringify([textsOf(shared(p)), p.open]).includes(x)), lostIn(p.h.state)]).toEqual([choice === 'accept' ? [] : all, []]);
  }
});

it('IDs of a table that was changed in Chemweave before it was shared count, also after more changes', () => {
  for (const before of [(t: Table) => insertRow(t, 3), type(2, 1, '9')]) {
    const [x] = team(withTable(['Substrate', 'Yield'], ['Toluene', ''], ['Benzene', '']), 'x');
    const files = new Person('y', x.json(x.path(TEXT, TABLE), inApp(before)).files).files;
    expect(table(files).chemweave_ids.from).toBeTypeOf('string');
    for (const order of [0, 1]) {
      const [a, b, s] = team(files, 'a', 'b', 's');
      edit(a, type(1, 0, 'Mesitylene')); edit(b, type(1, 1, '85'));
      s.get(...(order ? [b, a] : [a, b]));
      expect([textsOf(shared(s))[1], s.open.map((o) => o.kind)]).toEqual([['Mesitylene', '85'], ['check']]);
    }
  }
});

it('what a table’s rows and columns are called is read as it was written, and not after another program changed it', async () => {
  const folder = new MemoryFolder(); folder.files = new Map(fixture());
  const p = await SiProject.open(folder), s = p.sections.find((x) => x.id === TEXT)!, id = 't-1ece4eb2', path = [...folder.files.keys()].find((k) => k.endsWith(TABLE))!;
  const raw = (): Table => JSON.parse(new TextDecoder().decode(folder.files.get(path)));
  const t = (await p.readTable(s, id))! as Table; insertRow(t, 1); await p.writeTable(s, t);
  const { from, of, rows } = raw().chemweave_ids;
  expect([typeof from, typeof of, rows.length]).toEqual(['string', 'string', t.rows.length]);
  const again = (await p.readTable(s, id))! as Table;
  expect(again.chemweave_ids).toEqual({ ...t.chemweave_ids, of });
  // the editor saves it: the same rows, with the mark of what it says now
  const base = JSON.parse(JSON.stringify(again)); again.rows[1][0].text = 'Typed'; await p.saveTableEdits(s, id, again, undefined, base);
  expect(raw().chemweave_ids).toMatchObject({ from, rows }); expect(raw().chemweave_ids.of).not.toBe(of);
  // another program turns the rows around, and the editor, which had them as they were, saves only how a column is aligned
  const mine = (await p.readTable(s, id))! as Table, was = JSON.parse(JSON.stringify(mine)), other = raw(); other.rows.push(...other.rows.splice(1, 1)); folder.files.set(path, new TextEncoder().encode(JSON.stringify(other)));
  expect((await p.readTable(s, id))!.chemweave_ids).toBeUndefined();
  mine.columns = ['right', ...mine.columns.slice(1)]; await p.saveTableEdits(s, id, mine, undefined, was);
  // (the rows as the other program has them, numbered anew, and the column as it was aligned here)
  expect([raw().rows, raw().columns[0], raw().chemweave_ids.rows.length]).toEqual([other.rows, 'right', other.rows.length]);
  expect((await p.readTable(s, id))!.chemweave_ids).toEqual(raw().chemweave_ids);
});

it('a whole row copied leaves the others, and the one it is a copy of, what they were; one with a cell typed over is another', () => {
  const grid = (...r: string[][]) => r.map((x) => x.map((t) => JSON.stringify([{ text: t }])));
  const from = grid(['Base', 'Solvent', 'Yield'], ['K2CO3', 'Water', '64'], ['Na2CO3', 'Water', '71'], ['K2CO3', 'Ethanol', '80']);
  const copied = [...from, from[2]], typed = copied.map((r, i) => (i === 1 ? [r[0], r[1], from[3][2]] : r));
  expect(rowsOf(from, typed, [0, 1, 2], [1, 1])).toEqual([0, null, 2, 3, null]);
  expect(rowsOf(from, [from[0], from[2], ...typed.slice(1, 4)], [0, 1, 2], [1, 1])).toEqual([0, 2, null, null, 3]);
});

describe('a column that waits for a decision about its deletion', () => {
  const files = withTable(['Substrate', 'Yield', 'Time'], ['Toluene', '', ''], ['Benzene', '', ''], ['Xylene', '', '']);
  const says = (p: Person, x: string): boolean => JSON.stringify([textsOf(shared(p)), p.open]).includes(x);
  it('keeps what someone typed in it knowing that, also when they take back what they had typed before', () => {
    for (const at of [0, 2, 4]) {
      const [a, b, c, s] = team(files, 'a', 'b', 'c', 's');
      edit(c, (t) => deleteColumn(t, 1)); edit(a, type(2, 1, '64')); edit(b, type(1, 1, '91'));
      a.get(c); edit(a, type(1, 1, '77'));
      const { stuck: _, ...u } = undoing(a.h.state, 'a', a.h.state.entries.find((e) => e.id === 'a.1')!); addEntry(a.h.state, a.me, u); a.show();
      s.get(...orders(a, b, c)[at]);
      expect([says(s, '77'), says(s, '91'), textsOf(a.files)[1][1]]).toEqual([true, true, '77']);
    }
  });
  it('keeps what the one who deleted it chose for a cell in it', () => {
    for (const order of orders(0, 1, 2)) {
      const [a, b, c, s, z] = team(files, 'a', 'b', 'c', 's', 'z');
      edit(a, (t) => { t.rows[1][0].colspan = 2; t.rows[1][1] = null; }); edit(b, type(1, 1, '91')); edit(c, (t) => deleteColumn(t, 1));
      s.get(a, b); c.get(a, b);
      c.decide(s.open[0], 'accept'); undo(b);
      z.get(...order.map((i) => [a, b, c][i]));
      expect(says(z, '91')).toBe(true);
    }
  });
});

it('a value in a row its maker deleted, which is there for a colleague who typed in it, waits when the column goes', () => {
  const files = withTable(['Substrate', 'Yield', 'Time'], ['Toluene', '', ''], ['Benzene', '', '']);
  for (const order of orders(0, 1, 2)) {
    const [a, b, c, s] = team(files, 'a', 'b', 'c', 's');
    edit(a, type(1, 1, '64')); edit(b, (t) => deleteColumn(t, 2)); edit(c, type(1, 2, '3 h')); edit(c, (t) => deleteRow(t, 1));
    a.get(c); expect(textsOf(a.files)[1]).toEqual(['Toluene', '64', '3 h']);
    s.get(...order.map((i) => [a, b, c][i])); a.get(b);
    for (const p of [s, a]) expect(JSON.stringify([textsOf(p.files), p.open])).toContain('3 h');
  }
});

it('a value that waits in a column someone deleted still waits when they delete its row too, and the other way round', () => {
  const files = withTable(['Substrate', 'Yield', 'Time'], ['Toluene', '', ''], ['Benzene', '', '']);
  const row = (t: Table): void => { deleteRow(t, 1); }, column = (t: Table): void => { deleteColumn(t, 2); };
  for (const [first, then] of [[row, column], [column, row]]) {
    const [a, b, s] = team(files, 'a', 'b', 's');
    edit(a, type(1, 2, '3 h')); edit(b, first); sync(s, a, b);
    expect(JSON.stringify(b.open)).toContain('3 h');
    edit(b, then); sync(s, a, b);
    for (const p of [s, a, b]) expect(JSON.stringify([textsOf(p.files), p.open])).toContain('3 h');
    // taken as it was typed, or let go
    for (const c of b.open) b.decide(c, 'accept');
    sync(s, a, b); expect([lostIn(s.h.state), JSON.stringify(textsOf(s.files)).includes('3 h')]).toEqual([[], false]);
  }
});

it('a deletion that someone takes instead of their own value, while its maker had typed there again, is merged in every order', () => {
  const files = withTable(['Substrate', 'Yield'], ['Toluene', ''], ['Benzene', '']);
  for (const choice of ['accept', 'reject'] as const) for (const ids of [true, false]) {
    const [a, b, c] = team(files, 'a', 'b', 'c'), put = (x: string) => (ids ? type(1, 1, x) : (t: Table) => { t.rows[1][1].text = x; });
    const cut = (t: Table): void => { if (ids) deleteRow(t, 1); else t.rows.splice(1, 1); };
    edit(a, cut); undo(a); edit(a, put('95')); edit(b, cut); edit(c, put('91')); c.get(b);
    c.decide(c.open[0], choice);
    for (const order of orders(a, b, c)) { const [s] = team(files, 's'); s.get(...order); expect(JSON.stringify([textsOf(shared(s)), s.h.state.conflicts])).toContain('95'); }
  }
});

describe('a table that is much wider than what it holds', () => {
  it('a table with one very wide row and thousands of short ones is never filled out', () => {
    const wide = { rows: [Array.from({ length: 2000 }, (_, i) => ({ text: `c${i}` })), ...Array.from({ length: 5000 }, () => [])] };
    expect(gridOf(JSON.stringify(wide))).toBe(null);
    // (one with short rows of the ordinary kind is still merged cell by cell)
    expect(gridOf(JSON.stringify({ rows: [[{ text: 'a' }, { text: 'b' }, { text: 'c' }], [{ text: 'd' }]] }))!.rows).toHaveLength(2);
  });
});
