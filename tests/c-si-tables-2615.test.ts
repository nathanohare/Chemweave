// @vitest-environment jsdom
//
// SI tables that two people change at once, and Word tables with an er for each of several groups.
import { describe, expect, it } from 'vitest';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, type Json } from '../src/si/project';
import { mergeTables } from '../src/si/table-merge';
import { MAX_EDITED_CELLS, deleteRow, insertColumn, insertRow, insertRows, merge, pasteCells, squareUp, tableIds } from '../src/si/tables';
import { SiTableEditor, type SiTableHost } from '../src/ui/si-table';
import { wordTable } from '../src/si/ms-read';
import { fixture } from './si-merge-fixture';

type Table = any;
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const cells = (rows: string[][]): Json[][] => rows.map((r) => r.map((text) => ({ text })));
const START = [['Substrate', 'Yield'], ['Toluene', '81'], ['Benzene', '74'], ['Anisole', '92']];
const table = (rows = START): Table => { const t: Table = { id: 't-1', header_rows: 1, rows: cells(rows), columns: rows[0].map(() => 'center') }; squareUp(t); tableIds(t); return t; };
const texts = (t: Table): (string | null)[][] => t.rows.map((r: any[]) => r.map((c) => c && c.text));
function both(base: Table, mine: (t: Table) => void, theirs: (t: Table) => void): ReturnType<typeof mergeTables> & { table: Table } {
  const a = copy(base), b = copy(base);
  mine(a); theirs(b);
  return mergeTables(base, a, b);
}

describe('two versions of a table', () => {
  it('has cells merged there over no row that was moved between them here', () => {
    // (pasted in another order here: Toluene, Anisole, Benzene. There, Toluene and Benzene are merged)
    const got = both(table(), (t) => pasteCells(t, 1, 0, cells([START[1], START[3], START[2]])), (t) => { merge(t, { r: 1, c: 0, rows: 2, cols: 1 }); });
    expect(texts(got.table)).toEqual([START[0], START[1], START[3], START[2]]);
    expect(got.replaced).toContain('merged cells');
    // (moved with nothing between them, they are merged)
    const beside = both(table(), (t) => pasteCells(t, 1, 0, cells([START[3], START[1], START[2]])), (t) => { merge(t, { r: 1, c: 0, rows: 2, cols: 1 }); });
    expect(texts(beside.table)).toEqual([START[0], START[3], ['Toluene Benzene', '81'], [null, '74']]);
  });

  it('says that rows added here and columns added there are too many before they are made', () => {
    const grown = (): unknown => both(table(), (t) => insertRows(t, Array.from({ length: 700 }, () => 4)), (t) => { for (let i = 0; i < 300; i++) insertColumn(t, 2); });
    expect(grown).toThrow('704 rows of 302 cells');
    // (as many as a table may have are put together)
    const most = both(table(), (t) => insertRows(t, Array.from({ length: 96 }, () => 4)), (t) => { for (let i = 0; i < 48; i++) insertColumn(t, 2); }).table;
    expect(most.rows.length * most.rows[0].length).toBe(5000);
    expect(5000).toBeLessThan(MAX_EDITED_CELLS);
  }, 60_000);

  it('has rows that both pasted once', () => {
    const paste = (t: Table): void => pasteCells(t, 4, 0, cells([['Furan', '55'], ['Thiophene', '60']]));
    const once = both(table(), paste, paste);
    expect([texts(once.table), once.replaced]).toEqual([[...START, ['Furan', '55'], ['Thiophene', '60']], []]);
    expect(new Set(once.table.chemweave_ids.rows).size).toBe(6);
    // (one was typed over there, as a row pasted to be filled in, or a cell of it emptied: both are there)
    const more = both(table(), paste, (t) => { paste(t); t.rows[4][0].text = 'Cumene'; t.rows[4][1].text = '70'; t.rows[5][1].text = ''; });
    expect([texts(more.table).slice(4).sort(), more.replaced]).toEqual([[['Cumene', '70'], ['Furan', '55'], ['Thiophene', ''], ['Thiophene', '60']], []]);
    expect(new Set(more.table.chemweave_ids.rows).size).toBe(8);
    // (pasted by one only, or other rows by each: all of them)
    expect(texts(both(table(), paste, (t) => pasteCells(t, 4, 0, cells([['Pyrrole', '40']]))).table)).toHaveLength(7);
    // (pasted at its end here, and under a new row there: in the place it has here)
    const placed = both(table(), paste, (t) => { paste(t); insertRow(t, 1); t.rows[1][0].text = 'Xylene'; }).table;
    expect(texts(placed).map((r) => r[0])).toEqual(['Substrate', 'Xylene', 'Toluene', 'Benzene', 'Anisole', 'Furan', 'Thiophene']);
    // (the columns moved there: the same row still)
    const moved = both(table(), paste, (t) => { paste(t); for (const r of t.rows) r.reverse(); t.chemweave_ids.cols.reverse(); }).table;
    expect(moved.rows).toHaveLength(6);
  });

  it('puts no value in a cell of pasted rows and columns where neither had it', () => {
    // (two rows and two columns pasted in both, then 80 typed in other cells of them)
    const paste = (t: Table): void => pasteCells(t, 3, 1, cells([['92', 'ee', 'er'], ['', '', ''], ['', '', '']]));
    const got = both(table(), (t) => { paste(t); t.rows[4][2].text = '80'; t.rows[5][3].text = '80'; }, (t) => { paste(t); t.rows[4][3].text = '80'; t.rows[5][2].text = '80'; });
    expect(texts(got.table).flat().filter((x) => x === '80')).toHaveLength(4);
    for (const r of texts(got.table)) expect(r.filter((x) => x === '80').length, JSON.stringify(r)).toBeLessThan(2);
  });
});

describe('a table editor whose file was changed meanwhile', () => {
  it('saves what was typed later, when it could not be saved with the rows added there', async () => {
    const ID = 't-1ece4eb2', folder = new MemoryFolder();
    folder.files = new Map(fixture());
    const p = await SiProject.open(folder), s = p.sections.find((x) => x.id === 's-c1aa3466')!, path = [...folder.files.keys()].find((k) => k.endsWith(`${ID}.json`))!;
    const raw = (): Table => JSON.parse(new TextDecoder().decode(folder.files.get(path)));
    folder.files.set(path, new TextEncoder().encode(JSON.stringify({ ...raw(), ...table(), id: ID, chemweave_ids: undefined })));
    const flashes: string[] = [];
    const e = new SiTableEditor({ project: p, section: s, flash: (m: string) => { flashes.push(m); }, label: () => '', mentionable: () => [], selectionChanged: () => {}, remove: async () => {}, cellsBeside: () => 0, textWidth: () => 468, painter: () => null, stopPainting: () => {}, step: (_l: string, f: () => Promise<void>) => f() } as unknown as SiTableHost, ID, 'Table S1');
    document.body.replaceChildren(e.el);
    await e.load();
    const there = (await p.readTable(s, ID))! as Table;
    squareUp(there); tableIds(there); insertRow(there, 1); there.rows[1] = cells([['Furan', '55']])[0];
    await p.writeTable(s, there);
    const write = folder.writeText.bind(folder);
    folder.writeText = async () => { throw new Error('disk full'); };
    const box = e.el.querySelector('td[data-r="1"][data-c="1"] .si-rich')!;
    box.dispatchEvent(new Event('focus')); box.textContent = '99'; box.dispatchEvent(new Event('input', { bubbles: true }));
    await e.commit(); await e.settled();
    expect(flashes.at(-1)).toContain('disk full');
    folder.writeText = write;
    // (nothing more is typed: the page is left)
    await e.commit(); await e.settled();
    expect(texts(raw())).toEqual([START[0], ['Furan', '55'], ['Toluene', '99'], START[2], START[3]]);
    // (nor when a command that could not be saved either drew the cells again)
    folder.writeText = async () => { throw new Error('disk full'); };
    const next = e.el.querySelector('td[data-r="3"][data-c="1"] .si-rich')!;
    next.dispatchEvent(new Event('focus')); next.textContent = '75'; next.dispatchEvent(new Event('input', { bubbles: true }));
    await e.commit(); await e.settled();
    await e.command('row-below');
    folder.writeText = write;
    await e.commit(); await e.settled();
    expect(texts(raw())).toEqual([START[0], ['Furan', '55'], ['Toluene', '99'], ['Benzene', '75'], START[3]]);
  });
});

describe('a table near the most cells it can have', () => {
  it('has a row back that could not be deleted, though it is too large together with the rows added there', async () => {
    const ID = 't-1ece4eb2', folder = new MemoryFolder();
    folder.files = new Map(fixture());
    const p = await SiProject.open(folder), s = p.sections.find((x) => x.id === 's-c1aa3466')!, path = [...folder.files.keys()].find((k) => k.endsWith(`${ID}.json`))!;
    const raw = (): Table => JSON.parse(new TextDecoder().decode(folder.files.get(path)));
    const large = table(Array.from({ length: 10_000 }, (_, i) => [`Row ${i}`, String(i)]));
    folder.files.set(path, new TextEncoder().encode(JSON.stringify({ ...raw(), ...large, id: ID })));
    const flashes: string[] = [];
    const e = new SiTableEditor({ project: p, section: s, flash: (m: string) => { flashes.push(m); }, label: () => '', mentionable: () => [], selectionChanged: () => {}, remove: async () => {}, cellsBeside: () => 0, textWidth: () => 468, painter: () => null, stopPainting: () => {}, step: (_l: string, f: () => Promise<void>) => f() } as unknown as SiTableHost, ID, 'Table S1');
    // (its cells are not needed here, and 20,000 of them are slow to draw)
    (e as unknown as { paint(): void }).paint = () => {};
    await e.load();
    const at = e as unknown as { t: Table; sel: { r: number; c: number; rows: number; cols: number } }, write = folder.writeText.bind(folder);
    // (typed in the last row here, and not saved yet; there that row is gone and another one is added)
    at.t.rows[9999][1] = { text: 'typed' };
    const there = (await p.readTable(s, ID))! as Table;
    deleteRow(there, 9999); insertRow(there, 1); there.rows[1] = cells([['Furan', '55']])[0];
    await p.writeTable(s, there);
    folder.writeText = async () => { throw new Error('disk full'); };
    at.sel = { r: 9999, c: 0, rows: 1, cols: 1 };
    await e.command('del-rows');
    expect(flashes.join()).toContain('disk full');
    expect(at.t.rows).toHaveLength(10_000);
    expect(at.t.rows.at(-1)[1].text).toBe('typed');
    folder.writeText = write;
  }, 60_000);
});

describe('a Word table with results for several groups', () => {
  const fields = (groups: string[], title: string, ...row: string[]): Json => wordTable([['', '', ...groups], ['Entry', 'Product', ...groups.map(() => title)], ['1', '2a', ...row]])!.rows[0].fields as Json;
  it('gives no er when the order of its enantiomers differs', () => {
    for (const [a, b] of [['97:3 (R:S)', '97:3 (S:R)'], ['97:3 (R/S)', '97:3 (S/R)'], ['97:3 (R,S)', '97:3 (S,R)'], ['97∶3 (R∶S)', '97∶3 (S∶R)']]) expect(fields(['Ligand A', 'Ligand B'], 'er', a, b), a).not.toHaveProperty('er');
    // (one er in both, or with its order in one only)
    for (const [a, b] of [['97:3 (R:S)', '97:3 (R:S)'], ['97:3 (R:S)', '97:3']] as const) expect(fields(['Ligand A', 'Ligand B'], 'er', a, b), b).toMatchObject({ er: '97:3' });
  });
  it('gives no ee of before a purification when the later ones have two ers', () => {
    expect(fields(['Run A', 'Run B', 'Before'], 'ee', '94 (97:3 er)', '94 (99:1 er)', '50')).toMatchObject({ ee: '94' });
    expect(fields(['Run A', 'Run B', 'Before'], 'ee', '94 (97:3 er)', '94 (99:1 er)', '50')).not.toHaveProperty('er');
    // (nor its er)
    expect(fields(['Before', 'Run A', 'Run B'], 'ee', '3:97', '94 (97:3 er (R:S))', '94 (97:3 er (S:R))')).not.toHaveProperty('er');
    // (an er in a column of its own stays, though "Before" has the same one)
    const rows = [['', '', 'Before', 'Run A', 'Run B', ''], ['Entry', 'Product', 'ee', 'ee', 'ee', 'er'], ['1', '2a', '94 (97:3 er)', '94', '92', '97:3']];
    expect(wordTable(rows)!.rows[0].fields).toMatchObject({ er: '97:3' });
  });
});
