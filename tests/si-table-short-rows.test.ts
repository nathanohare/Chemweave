// @vitest-environment jsdom
//
// The short rows of an SI table are filled out to its longest only while it has so many cells: a
// table that needs more is left out with a message and its rows kept as they are. Tables with ordinary
// short rows open, print and save as they are.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, type Json } from '../src/si/project';
import { SiTableEditor, type SiTableHost } from '../src/ui/si-table';
import { colCount, rowsOf, tableIds } from '../src/si/tables';
import { siTableData } from '../src/si/table-format';
import { pastedTable } from '../src/io/table-clip';
import { compileSi, type CompiledSi } from '../src/si/compile-doc';

const FIXTURE = join(__dirname, 'fixtures', 'si-example');
const TABLE = 't-1ece4eb2';

/** The example project with its table's rows and columns replaced, and its text's table line repeated `times`. */
async function project(rows: unknown[], more: Json = {}, times = 1, anyCase = false) {
  const f = new MemoryFolder('Example');
  const walk = (dir: string): void => {
    for (const n of readdirSync(dir)) {
      const x = join(dir, n);
      if (statSync(x).isDirectory()) walk(x);
      else if (n !== 'README.md') f.files.set(relative(FIXTURE, x).split('\\').join('/'), new Uint8Array(readFileSync(x)));
    }
  };
  walk(FIXTURE);
  const path = [...f.files.keys()].find((k) => k.endsWith(`tables/${TABLE}.json`))!;
  const table = JSON.parse(new TextDecoder().decode(f.files.get(path)!)) as Json;
  const text = JSON.stringify({ ...table, rows, ...more });
  f.files.set(path, new TextEncoder().encode(text));
  if (times > 1) {
    const at = [...f.files.keys()].find((k) => k.endsWith('reaction-optimizatio/content.txt'))!;
    const body = new TextDecoder().decode(f.files.get(at)!), line = body.split('\n').find((l) => l.startsWith(`!table{${TABLE}}`))!;
    f.files.set(at, new TextEncoder().encode(body.replace(line, Array.from({ length: times }, (_, i) => (anyCase && i % 2 ? line.replace(TABLE, TABLE.toUpperCase()) : line)).join('\n'))));
    if (anyCase) {
      const real = (k: string): string => [...f.files.keys()].find((x) => x.toLowerCase() === k.toLowerCase()) ?? k;
      const readText = f.readText.bind(f), exists = f.exists.bind(f);
      f.readText = (k) => readText(real(k));
      f.exists = (k) => exists(real(k));
    }
  }
  const p = await SiProject.open(f);
  const s = p.sections.find((x) => x.name === 'Reaction Optimization')!;
  return { p, s, text, onDisk: () => new TextDecoder().decode(f.files.get(path)!), put: (t: string) => f.files.set(path, new TextEncoder().encode(t)) };
}
const compile = (p: SiProject): Promise<CompiledSi> => compileSi(p, { contentsOf: () => null, sizeOf: () => null, facts: async (mols) => mols.map(() => null) });
const sizes = (c: CompiledSi) => Object.values(c.doc.objects).flatMap((o) => (o.kind === 'table' ? [`${o.table.rows.length} x ${o.table.cols.length}`] : []));
async function editor(o: { p: SiProject; s: SiProject['sections'][number] }, beside = 0) {
  const flashes: string[] = [];
  const host = {
    project: o.p, section: o.s, flash: (m: string) => { flashes.push(m); }, label: () => '', mentionable: () => [], selectionChanged: () => {}, remove: async () => {},
    cellsBeside: () => beside, textWidth: () => 468, painter: () => null, stopPainting: () => {}, step: (_l: string, f: () => Promise<void>) => f(),
  } as unknown as SiTableHost;
  const e = new SiTableEditor(host, TABLE, 'Table S1');
  document.body.replaceChildren(e.el);
  await e.load();
  return { e, flashes };
}
const cells = (n: number) => Array.from({ length: n }, () => 'a');
const shortRows = (n: number) => Array.from({ length: n }, () => [] as unknown[]);
const NOTE = /would (now )?have more than 20,000 cells/;
const FULL = 'The tables on one page can have at most 20,000 cells.';
const LEFT_OUT = /a table was left out \(tables\/t-1ece4eb2\.json\): the tables of the SI would have more than 500,000 cells in all/;
const shownOf = (e: SiTableEditor) => (e as unknown as { t: Json }).t;

describe('an SI table with short rows', () => {
  it('that need too many empty cells is left out of the SI, and says so', async () => {
    const o = await project([cells(720), ...shortRows(720)]);
    const c = await compile(o.p);
    expect(sizes(c)).not.toContain('721 x 720');
    expect(c.notes.filter((n) => LEFT_OUT.test(n))).toHaveLength(1);
    expect(o.onDisk()).toBe(o.text);
  });

  it('is set again and again only while there is room', async () => {
    const c = await compile((await project([cells(400), ...Array.from({ length: 399 }, () => ['a'])], {}, 5)).p);
    // (160,000 cells each)
    expect(sizes(c).filter((x) => x === '400 x 400')).toHaveLength(3);
    expect(c.notes.filter((n) => LEFT_OUT.test(n))).toHaveLength(1);
  });

  it('that are only a few under a very long one is held to the same limit', async () => {
    const c = await compile((await project([cells(110_000), ...shortRows(4)])).p);
    expect(sizes(c)).not.toContain('5 x 110000');
    expect(c.notes.filter((n) => LEFT_OUT.test(n))).toHaveLength(1);
  });

  it('that need too many empty cells is not opened on its page, and its file stays as it is', async () => {
    for (const rows of [[cells(300), ...shortRows(300)], shortRows(20_001), [cells(4001), ...shortRows(4)]]) {
      const o = await project(rows);
      const { e } = await editor(o);
      expect(e.el.querySelectorAll('td')).toHaveLength(0);
      expect(e.el.textContent).toMatch(NOTE);
      await e.commit();
      expect(o.onDisk()).toBe(o.text);
    }
  });

  it('has a column list far longer than its rows, and is not opened either', async () => {
    const o = await project(shortRows(50), { columns: new Array(401).fill('center') });
    expect((await editor(o)).e.el.textContent).toMatch(NOTE);
  });

  it('of more than 20,000 cells of its own is printed, but not opened for editing', async () => {
    const o = await project(Array.from({ length: 201 }, () => cells(100)));
    expect(sizes(await compile(o.p))).toContain('201 x 100');
    expect((await editor(o)).e.el.textContent).toMatch(NOTE);
  });

  it('keeps a long table of ordinary cells whole, with a title row of one cell', async () => {
    const o = await project([['Coordinates'], ...Array.from({ length: 5000 }, () => cells(4))]);
    const c = await compile(o.p);
    expect(sizes(c)).toContain('5001 x 4');
    expect(c.notes.some((n) => LEFT_OUT.test(n))).toBe(false);
  });

  it('with no cells at all is left out, however many there are', async () => {
    const o = await project(shortRows(200_000));
    const c = await compile(o.p);
    expect(c.notes.some((n) => /could not be found or is empty/.test(n))).toBe(true);
  });

  it('opens, prints and saves with its short rows filled out, as before', async () => {
    const o = await project([cells(6), ...Array.from({ length: 40 }, () => ['b'])]);
    const c = await compile(o.p);
    expect(sizes(c)).toContain('41 x 6');
    expect(c.notes.some((n) => LEFT_OUT.test(n))).toBe(false);
    const { e, flashes } = await editor(o);
    expect(e.el.querySelectorAll('td')).toHaveLength(41 * 6);
    await e.command('valign-center');
    expect(flashes).toEqual([]);
    const rows = (JSON.parse(o.onDisk()) as { rows: unknown[][] }).rows;
    expect(rows.map((r) => r.length)).toEqual(new Array(41).fill(6));
  });

  it('takes no more columns from its changed file than its rows have room for', async () => {
    const o = await project(Array.from({ length: 60 }, () => cells(4)), { columns: new Array(4).fill('center') });
    const { e, flashes } = await editor(o);
    const changed = JSON.stringify({ id: TABLE, rows: Array.from({ length: 50 }, (_, i) => [`other ${i}`]), columns: new Array(400).fill('center') });
    o.put(changed);
    // (a row that the file has no more stays when something is typed in it: one too many)
    const box = e.el.querySelector<HTMLElement>('td[data-r="2"] .si-rich')!;
    box.textContent = 'typed';
    box.dispatchEvent(new Event('input'));
    await e.commit();
    expect(flashes.join(' ')).toMatch(NOTE);
    expect(o.onDisk()).toBe(changed);
    expect(colCount(shownOf(e))).toBe(4);
  });

  it('shares the room of its page with the other tables on it', async () => {
    const o = await project([cells(20), ...shortRows(20)]);
    expect((await editor(o, 19_580)).e.size).toBe(420);
    const { e } = await editor(o, 19_581);
    expect(e.el.querySelectorAll('td')).toHaveLength(0);
    expect(e.el.textContent).toMatch(NOTE);
  });

  it('keeps the IDs of its rows and columns when only its caption is saved, and is not filled out to read them', async () => {
    const o = await project([['a', 'b'], ['c']]);
    const t = (await o.p.readTable(o.s, TABLE))!;
    t.rows = [cells(3000), ...shortRows(3000)] as Json['rows'];
    t.columns = new Array(3000).fill('center');
    delete t.chemweave_ids;
    tableIds(t);
    await o.p.writeTable(o.s, t);
    const ids = (JSON.parse(o.onDisk()) as Json).chemweave_ids;
    expect(ids).toMatchObject({ rows: { length: 3001 }, cols: { length: 3000 } });
    await o.p.setObjectCaption(o.s, 'table', TABLE, 'Typed');
    const now = JSON.parse(o.onDisk()) as Json;
    expect(now.chemweave_ids).toEqual(ids);
    expect((now.rows as unknown[][]).map((r) => r.length)).toEqual([3000, ...new Array(3000).fill(0)]);
  });

  it('grows only while the page has room, however many commands are waiting', async () => {
    const o = await project([['a', 'b'], ['c', 'd']], { columns: ['center', 'center'] });
    const { e, flashes } = await editor(o, 19_994);
    await Promise.all([e.command('row-below'), e.command('row-below'), e.command('col-right')]);
    expect([rowsOf(shownOf(e)).length, colCount(shownOf(e))]).toEqual([3, 2]);
    expect(flashes).toEqual([FULL, FULL]);
    expect(e.el.querySelectorAll('td')).toHaveLength(6);
    expect((JSON.parse(o.onDisk()) as { rows: unknown[] }).rows).toHaveLength(3);
  });

  it('takes no pasted rows that the page has no room for', async () => {
    const rows = (n: number) => pastedTable(null, Array.from({ length: n }, () => 'x\ty').join('\n'))!;
    const o = await project([['a', 'b'], ['c', 'd']], { columns: ['center', 'center'] });
    const { e, flashes } = await editor(o, 19_990);
    const paste = (n: number) => (e as unknown as { pasteBlock(at: object, r: unknown): Promise<void> }).pasteBlock({ r: 0, c: 0, rows: 1, cols: 1 }, rows(n));
    await paste(6);
    expect(flashes).toEqual([FULL]);
    expect(o.onDisk()).toBe(o.text);
    await paste(5);
    expect(rowsOf(shownOf(e))).toHaveLength(5);
  });

  it('is shown as it was after a command that could not be saved', async () => {
    const o = await project([['a', 'b'], ['c', 'd']], { columns: ['center', 'center'] });
    const { e, flashes } = await editor(o);
    o.p.saveTableEdits = async () => { throw new Error('No room on the disk.'); };
    await e.command('row-below');
    expect(flashes).toEqual(['The table could not be saved: No room on the disk.']);
    expect(e.el.querySelectorAll('td')).toHaveLength(4);
    expect(rowsOf(shownOf(e))).toHaveLength(2);
  });

  it('that its file was given since is not taken for an edit made here', async () => {
    const o = await project([['a', 'b'], ['c', 'd']], { columns: ['center', 'center'] });
    const { e } = await editor(o);
    const edit = (f: (t: { rows: unknown[][]; columns: string[] }) => void) => { const t = JSON.parse(o.onDisk()); f(t); o.put(JSON.stringify(t)); };
    edit((t) => { t.rows[0].push('95'); t.columns.push('center'); });
    await e.setHeaderRows(2);
    edit((t) => { t.rows[0][2] = '70'; });
    await e.setHeaderRows(1);
    expect((JSON.parse(o.onDisk()) as { rows: unknown[][] }).rows[0][2]).toBe('70');
  });

  it('is looked through a few times, not once for each of its cells, to be laid out', () => {
    let seen = 0;
    const rows = new Proxy(Array.from({ length: 2000 }, () => ['a']) as unknown[], { get: (t, k, me) => { seen++; return Reflect.get(t, k, me) as unknown; } });
    expect(siTableData({ rows, columns: ['center'] } as unknown as Json, 468).rows).toHaveLength(2000);
    expect(seen).toBeLessThan(100 * 2000);
  });

  it('is refused, not saved over, when its file was changed to need too many', async () => {
    const o = await project([['a', 'b'], ['c']]);
    const { e, flashes } = await editor(o);
    const changed = JSON.stringify({ id: TABLE, rows: [cells(300), ...shortRows(300)] });
    o.put(changed);
    await e.command('valign-center');
    expect(flashes.join(' ')).toMatch(NOTE);
    expect(o.onDisk()).toBe(changed);
  });
});
