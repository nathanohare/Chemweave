// Two versions of an SI project's table put together, pages put back from the Trash beside one that can't be read, and a change to
// every Data section that a newer file stops (coordinators #2985). Made-up texts: no chemistry values are checked.
import { describe, expect, it } from 'vitest';
import type { Json, SiProject } from '../src/si/project';
import { mergeTables } from '../src/si/table-merge';
import { insertColumn, insertRow, squareUp, tableIds } from '../src/si/tables';
import { listTrash, restoreFromTrash } from '../src/si/trash';
import { decode, openProject } from './review-batch06-helpers';

type Table = { header_rows: number; rows: { text: string }[][]; columns: string[]; widths?: (number | null)[] } & Json;
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const table = (header_rows = 1): Table => {
  const t = { header_rows, rows: [['Entry', 'Yield'], ['1', '81'], ['2', '74']].map((r) => r.map((text) => ({ text }))), columns: ['center', 'center'] } as unknown as Table;
  squareUp(t); tableIds(t);
  return t;
};

describe('a table changed here and by another program', () => {
  it('keeps the number of header rows entered here, whatever number the other program gave it', () => {
    const all = [0, 1, 2, 3], other = 'another number of header rows';
    for (const was of all) for (const mine of all) for (const theirs of all) {
      const base = table(was), a = copy(base), b = copy(base);
      a.header_rows = mine; b.header_rows = theirs;
      const got = mergeTables(base, a, b), isBoth = mine !== was && theirs !== was && mine !== theirs;
      expect([was, mine, theirs, got.table.header_rows, got.replaced]).toEqual([was, mine, theirs, mine === was ? theirs : mine, isBoth ? [other] : []]);
    }
    // (a row put in at the top there comes with the two headings below it)
    const base = table(), a = copy(base), b = copy(base);
    a.header_rows = 2; insertRow(b, 0); b.rows[0][0].text = 'Above'; b.header_rows = 0;
    const got = mergeTables(base, a, b);
    expect([got.table.header_rows, got.replaced]).toEqual([3, [other]]);
  });
  it('keeps the headings entered here when the other program moved rows among them', () => {
    const rowsOf = (t: Table): unknown[] => (t.chemweave_ids as { rows: unknown[] }).rows;
    const move = (t: Table, from: number, to: number): void => { for (const l of [t.rows, rowsOf(t)] as unknown[][]) l.splice(to, 0, ...l.splice(from, 1)); };
    // rows before, headings here and there, a row moved there from and to: the headings there are then
    for (const [was, here, there, from, to, want] of [[1, 2, 0, 1, 2, 1], [1, 2, 0, 2, 0, 3], [1, 2, 3, 2, 0, 3], [0, 1, 2, 2, 0, 2], [1, 0, 2, 2, 0, 0], [0, 1, 3, 0, 2, 0]]) {
      const base = table(was), a = copy(base), b = copy(base);
      a.header_rows = here; b.header_rows = there; move(b, from, to);
      expect([was, here, there, from, to, mergeTables(base, a, b).table.header_rows]).toEqual([was, here, there, from, to, want]);
    }
  });
  it('says nothing of a column pasted in both that was aligned and sized only here', () => {
    const base = table(), b = copy(base);
    insertColumn(b, 2); b.rows[0][2].text = 'Note';
    const a = copy(b);
    a.columns[2] = 'right'; a.widths = [null, null, 4];
    const got = mergeTables(base, a, b);
    expect([got.replaced, (got.table as Table).columns[2], (got.table as Table).widths]).toEqual([[], 'right', [null, null, 4]]);
  });
});

describe('a page put back from the Trash', () => {
  it('leaves a page of its section that can’t be read where it was in the list', async () => {
    for (const kind of ['compound', 'scheme'] as const) {
      const { p, f } = await openProject(), s = p.dataSections[0];
      const k = await p.addScheme(s.id, 0), broken = await p.addCompound(s.id, 1, 'Broken'), last = await p.addCompound(s.id, 2, 'Last');
      const order = (): string[] => (JSON.parse(decode(f, `${s.folder}/section.json`)) as { compound_order: string[] }).compound_order;
      const had = order();
      if (kind === 'compound') await p.deleteCompound(last.id); else await p.deleteScheme(k.id);
      f.files.set(`${broken.folder}/compound.json`, new TextEncoder().encode('{ cut off'));
      await p.reload();
      expect(p.compounds.some((c) => c.id === broken.id)).toBe(false);
      await restoreFromTrash(p, (await listTrash(p)).find((e) => e.kind === kind)!.id);
      expect(order()).toEqual(had);
    }
  });
});

describe('a page deleted beside one that can’t be read', () => {
  it('is put back on its own side of that page', async () => {
    for (const kind of ['compound', 'scheme'] as const) {
      const { p, f } = await openProject(), s = p.dataSections[0];
      const first = await p.addCompound(s.id, 0, 'First'), broken = await p.addCompound(s.id, 1, 'Broken'), c = await p.addCompound(s.id, 2, 'Last'), k = await p.addScheme(s.id, 3);
      const order = (): string[] => (JSON.parse(decode(f, `${s.folder}/section.json`)) as { compound_order: string[] }).compound_order;
      if (kind === 'scheme') await p.deleteCompound(c.id);
      f.files.set(`${broken.folder}/compound.json`, new TextEncoder().encode('{ cut off'));
      await p.reload();
      const had = order();
      expect(had.slice(0, 2)).toEqual([first.id, broken.id]);
      if (kind === 'compound') await p.deleteCompound(c.id); else await p.deleteScheme(k.id);
      await restoreFromTrash(p, (await listTrash(p)).find((e) => e.name === (kind === 'compound' ? 'Last' : e.name) && e.kind === kind)!.id);
      expect(order()).toEqual(had);
    }
  });
});

describe('the fields of every Data section', () => {
  it('are put back in all of them when a newer version’s file is found on the way', async () => {
    const { p, f } = await openProject();
    const lists = (x: SiProject): string[] => x.dataSections.map((s) => JSON.stringify((JSON.parse(decode(f, `${s.folder}/section.json`)) as Json).default_fields));
    const had = lists(p), settings = JSON.parse(decode(f, 'project.json')) as Json;
    f.files.set('project.json', new TextEncoder().encode(JSON.stringify({ ...settings, format_version: 9999 })));
    await p.setProjectDefaultFields([{ key: 'appearance' }] as never, true).catch(() => {});
    expect([p.readOnly, lists(p)]).toEqual([true, had]);
  });
});
