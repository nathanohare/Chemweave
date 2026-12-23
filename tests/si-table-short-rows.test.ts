// @vitest-environment jsdom
//
// The short rows of an SI table are filled out to its longest with at most 20,000 empty cells: a
// table that needs more is left out with a message and its file kept as it is. Tables with ordinary
// short rows open, print and save as they are.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, type Json } from '../src/si/project';
import { SiTableEditor, type SiTableHost } from '../src/ui/si-table';
import { compileSi, type CompiledSi } from '../src/si/compile-doc';

const FIXTURE = join(__dirname, 'fixtures', 'si-example');
const TABLE = 't-1ece4eb2';

/** The example project with its table's rows and columns replaced, and its text's table line repeated `times`. */
async function project(rows: unknown[], more: Json = {}, times = 1) {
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
    f.files.set(at, new TextEncoder().encode(body.replace(line, new Array(times).fill(line).join('\n'))));
  }
  const p = await SiProject.open(f);
  const s = p.sections.find((x) => x.name === 'Reaction Optimization')!;
  return { p, s, text, onDisk: () => new TextDecoder().decode(f.files.get(path)!), put: (t: string) => f.files.set(path, new TextEncoder().encode(t)) };
}
const compile = (p: SiProject): Promise<CompiledSi> => compileSi(p, { contentsOf: () => null, sizeOf: () => null, facts: async (mols) => mols.map(() => null) });
const sizes = (c: CompiledSi) => Object.values(c.doc.objects).flatMap((o) => (o.kind === 'table' ? [`${o.table.rows.length} x ${o.table.cols.length}`] : []));
async function editor(o: { p: SiProject; s: SiProject['sections'][number] }) {
  const flashes: string[] = [];
  const host = {
    project: o.p, section: o.s, flash: (m: string) => { flashes.push(m); }, label: () => '', mentionable: () => [], selectionChanged: () => {}, remove: async () => {},
    textWidth: () => 468, painter: () => null, stopPainting: () => {}, step: (_l: string, f: () => Promise<void>) => f(),
  } as unknown as SiTableHost;
  const e = new SiTableEditor(host, TABLE, 'Table S1');
  document.body.replaceChildren(e.el);
  await e.load();
  return { e, flashes };
}
const cells = (n: number) => Array.from({ length: n }, () => 'a');
const shortRows = (n: number) => Array.from({ length: n }, () => [] as unknown[]);
const NOTE = /would need more than 20,000 empty cells to fill out its short rows/;
const LEFT_OUT = /a table was left out \(tables\/t-1ece4eb2\.json\): the short rows of the SI’s tables would need more than 20,000 empty cells in all/;

describe('an SI table with short rows', () => {
  it('that need too many empty cells is left out of the SI, and says so', async () => {
    const o = await project([cells(200), ...shortRows(200)]);
    const c = await compile(o.p);
    expect(sizes(c)).not.toContain('201 x 200');
    expect(c.notes.filter((n) => LEFT_OUT.test(n))).toHaveLength(1);
    expect(o.onDisk()).toBe(o.text);
  });

  it('is set again and again only while there is room for its copies', async () => {
    const c = await compile((await project(Array.from({ length: 50 }, () => cells(50)), {}, 12)).p);
    // (the first is its own cells; 8 copies of 2,500 fill the room)
    expect(sizes(c).filter((x) => x === '50 x 50')).toHaveLength(9);
    expect(c.notes.some((n) => LEFT_OUT.test(n))).toBe(true);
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
