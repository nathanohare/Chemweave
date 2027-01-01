// Two versions of an SI project's table put together, pages put back from the Trash beside one that can't be read, and a change to
// every Data section that a newer file stops (coordinators #2985). Made-up texts: no chemistry values are checked.
import { describe, expect, it } from 'vitest';
import type { Json, SiProject } from '../src/si/project';
import { mergeTables } from '../src/si/table-merge';
import { insertColumn, squareUp, tableIds } from '../src/si/tables';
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
  it('keeps the number of header rows entered here, when the other program took its headings out', () => {
    for (const [was, mine, theirs] of [[1, 2, 0], [1, 0, 2], [1, 3, 0], [2, 3, 1]]) {
      const base = table(was), a = copy(base), b = copy(base);
      a.header_rows = mine; b.header_rows = theirs;
      const got = mergeTables(base, a, b), isSaid = got.replaced.includes('another number of header rows');
      expect([was, mine, theirs, got.table.header_rows]).toEqual([was, mine, theirs, mine]);
      // (a number is said to be kept only when it is)
      if (isSaid) expect(got.table.header_rows).toBe(mine);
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
