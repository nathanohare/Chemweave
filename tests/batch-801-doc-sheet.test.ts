// @vitest-environment jsdom
// Coordinators batch #801 (from the outside review of #976): the parts outside the chemistry files.
import { describe, expect, it, vi } from 'vitest';

type Field = { name: string; value?: string; options?: { value: string; label: string }[] };
let answers: Record<string, string> = {};
const asked: { fields: Field[] }[] = [];
const choices: string[] = [];
vi.mock('../src/ui/ask', () => ({
  ask: vi.fn(async (_t: string, fields: Field[]) => { asked.push({ fields }); return { ...Object.fromEntries(fields.map((f) => [f.name, f.value ?? ''])), ...answers }; }),
  askChoice: vi.fn(async (_t: string, text: string) => { choices.push(text); return 'no'; }),
}));

import { DocSiUI, type DocSiHost } from '../src/ui/doc-si';
import { DocFile } from '../src/document/doc-file';
import { newDocument, type DocText } from '../src/document/document';

describe('Linked SI with the link a document brought', () => {
  it('asks before reading it, as Update from SI does, and names where it is', async () => {
    const path = '//example-server/share/si.chemsi';
    const f = new DocFile({ ...newDocument(), siLink: { path, title: 'Project SI' } } as DocText);
    const view = vi.fn(async () => null);
    const host = { file: () => f, ed: () => f.ed, insertObject: () => 1, flash: () => {}, focus: () => {}, si: () => ({ open: () => [], pick: async () => null, view, openCompound() {}, openProject() {}, renumber: async () => 0 }) } as unknown as DocSiHost;
    answers = { which: 'keep', typed: 'false' };
    await new DocSiUI(host).linkMenu();
    const keep = asked[0].fields[0].options!.find((o) => o.value === 'keep')!;
    expect(keep.label).toContain('example-server');
    expect(choices[0]).toContain(path);
    expect(view).not.toHaveBeenCalled();
  });
});

import { Axis } from '../src/io/xlsx';

describe('placing a chart when saving an Excel file', () => {
  it('works out only the rows it covers, not all 1,048,576 of the sheet', () => {
    // (Excel's sheet has 1,048,576 rows: Excel specifications and limits)
    let calls = 0;
    const axis = new Axis(() => { calls++; return 20; }, 1048575);
    const p = axis.place(2, 5, 100);
    expect(p.from).toEqual({ i: 2, off: 5 });
    expect(p.to).toEqual({ i: 7, off: 5 });
    expect(calls).toBeLessThan(100);
    // (one reaching past the end is still moved back to end at the last row's edge)
    const q = axis.place(1048575, 0, 100);
    expect(q.to.i).toBe(1048575);
    expect(q.pos).toBe(1048576 * 20 - 100);
  });
});

import { presetSpot } from '../src/sheet/chart-box';

describe('placing a ready-made chart below many hidden rows', () => {
  it('skips the hidden rows without walking them again for each', () => {
    const hidden = new Set<number>();
    for (let r = 2; r < 100_002; r++) hidden.add(r);
    const s = { cell: () => undefined, cells: new Map([[0, { input: 'x' }]]), values: new Map(), merges: [], colWidths: new Map(), rowHeights: new Map(), hiddenCols: new Set<number>(), hiddenRows: hidden };
    const t0 = performance.now();
    // (A1 holds content, so the table goes below it; rows 3 to 100,002 are hidden: none free in the 1000 looked at)
    expect(presetSpot(s as never, 0, 0, 3, 2, 400, 300)).toBeNull();
    // (walking the hidden rows again for each row tried took several seconds here; now a few ms)
    expect(performance.now() - t0).toBeLessThan(1500);
    // one free row after a few hidden ones is still found
    const few = new Set([2, 3, 4]);
    expect(presetSpot({ ...s, hiddenRows: few } as never, 0, 0, 3, 2, 400, 300)).toEqual({ row: 5, col: 0 });
  });
});
