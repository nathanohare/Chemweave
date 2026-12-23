// @vitest-environment jsdom
//
// The short rows of an SI table are filled out to its longest with only so many empty cells: a
// table that needs more is left out with a message and its rows kept as they are. Tables with ordinary
// short rows open, print and save as they are.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, type Json } from '../src/si/project';
import { SiTableEditor, type SiTableHost } from '../src/ui/si-table';
import { colCount, mayGrowTo, tableIds } from '../src/si/tables';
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
async function editor(o: { p: SiProject; s: SiProject['sections'][number] }, addedOnPage = 0) {
  const flashes: string[] = [];
  const host = {
    project: o.p, section: o.s, flash: (m: string) => { flashes.push(m); }, label: () => '', mentionable: () => [], selectionChanged: () => {}, remove: async () => {},
    addedOnPage: () => addedOnPage, textWidth: () => 468, painter: () => null, stopPainting: () => {}, step: (_l: string, f: () => Promise<void>) => f(),
  } as unknown as SiTableHost;
  const e = new SiTableEditor(host, TABLE, 'Table S1');
  document.body.replaceChildren(e.el);
  await e.load();
  return { e, flashes };
}
const cells = (n: number) => Array.from({ length: n }, () => 'a');
const shortRows = (n: number) => Array.from({ length: n }, () => [] as unknown[]);
const NOTE = /would need too many empty cells to fill out its short rows/;
const LEFT_OUT = /a table was left out \(tables\/t-1ece4eb2\.json\): the short rows of the SI’s tables would need more than 250,000 empty cells in all/;

describe('an SI table with short rows', () => {
  it('that need too many empty cells is left out of the SI, and says so', async () => {
    const o = await project([cells(600), ...shortRows(600)]);
    const c = await compile(o.p);
    expect(sizes(c)).not.toContain('601 x 600');
    expect(c.notes.filter((n) => LEFT_OUT.test(n))).toHaveLength(1);
    expect(o.onDisk()).toBe(o.text);
  });

  it('is set again and again only while there is room for its copies', async () => {
    const c = await compile((await project([cells(200), ...Array.from({ length: 199 }, () => ['a'])], {}, 9)).p);
    // (the first, and 6 copies of 40,000 cells)
    expect(sizes(c).filter((x) => x === '200 x 200')).toHaveLength(7);
    expect(c.notes.some((n) => /a table shown more than once was left out \(tables\/t-1ece4eb2\.json\): the copies of tables in the SI would have more than 250,000 cells in all/.test(n))).toBe(true);
  });

  it('is a copy under an ID in other letters too, where the folder takes them for one', async () => {
    // (251,001 cells, 248,496 of them added: room for it once, and for no copy)
    const o = await project([cells(501), ...shortRows(500)], {}, 2, true);
    expect(sizes(await compile(o.p)).filter((x) => x === '501 x 501')).toHaveLength(1);
  });

  it('that need too many empty cells is not opened on its page, and its file stays as it is', async () => {
    const o = await project([cells(200), ...shortRows(200)]);
    const { e } = await editor(o);
    expect(e.el.querySelectorAll('td')).toHaveLength(0);
    expect(e.el.textContent).toMatch(NOTE);
    expect(e.tableData()).toBeNull();
    expect(o.onDisk()).toBe(o.text);
  });

  it('has a column list far longer than its rows, and is not opened either', async () => {
    const { e } = await editor(await project([['a']], { columns: new Array(30_000).fill('center') }));
    expect(e.el.querySelectorAll('td')).toHaveLength(0);
    expect(e.el.textContent).toMatch(NOTE);
  });

  it('of more than 100,000 cells of its own is printed, but not opened for editing', async () => {
    const o = await project(Array.from({ length: 1001 }, () => cells(100)));
    expect(sizes(await compile(o.p))).toContain('1001 x 100');
    const { e } = await editor(o);
    expect(e.el.querySelectorAll('td')).toHaveLength(0);
    expect(e.el.textContent).toContain('This table has more than 100,000 cells, too many to edit here. It is still printed in the SI.');
    expect(o.onDisk()).toBe(o.text);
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
    const changed = JSON.stringify({ id: TABLE, rows: [['a']], columns: new Array(1000).fill('center') });
    o.put(changed);
    e.el.querySelector<HTMLElement>('td .si-rich')!.textContent = 'typed';
    e.el.querySelector('td .si-rich')!.dispatchEvent(new Event('input'));
    await e.commit();
    expect(flashes.join(' ')).toMatch(NOTE);
    expect(o.onDisk()).toBe(changed);
    expect(colCount((e as unknown as { t: Json }).t)).toBe(4);
  });

  it('shares its empty cells with the other tables on the page', async () => {
    const o = await project([cells(20), ...shortRows(20)]);
    // (21 rows of 20, less 5 for each of the 20 cells there are)
    expect((await editor(o, 19_680)).e.added).toBe(320);
    const { e } = await editor(o, 19_681);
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

  it('does not grow past 100,000 cells', async () => {
    const t = { rows: Array.from({ length: 1000 }, () => cells(100)) } as unknown as Json;
    expect(mayGrowTo(t, 1000, 100)).toBe(true);
    expect(mayGrowTo(t, 1001, 0)).toBe(false);
    expect(mayGrowTo(t, 0, 101)).toBe(false);
    expect(mayGrowTo(t, 3, 4)).toBe(true);
  });

  it('is refused, not saved over, when its file was changed to need too many', async () => {
    const o = await project([['a', 'b'], ['c']]);
    const { e, flashes } = await editor(o);
    const changed = JSON.stringify({ id: TABLE, rows: [cells(200), ...shortRows(200)] });
    o.put(changed);
    await e.command('valign-center');
    expect(flashes.join(' ')).toMatch(NOTE);
    expect(o.onDisk()).toBe(changed);
  });
});
