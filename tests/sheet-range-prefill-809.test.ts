// @vitest-environment jsdom
//
// Range boxes that start from the selection: with everything selected (or whole columns) on a sheet,
// Create PivotTable, Create Sparklines and the Data Analysis tools offer only the cells in use, and
// nothing on a blank sheet, never A1:XFD1048576. Placeholder numbers, not chemistry.
import { describe, it, expect, vi } from 'vitest';

// (the Format as Table box: what it is filled with, and no answer)
const asked = vi.hoisted(() => ({ fields: [] as { name: string; value?: string }[] }));
vi.mock('../src/ui/ask', async (orig) => ({ ...(await orig<typeof import('../src/ui/ask')>()), ask: async (_t: string, fields: { name: string; value?: string }[]) => { asked.fields = fields; return null; } }));
import { Workbook } from '../src/sheet/workbook';
import { MAX_COLS, MAX_ROWS } from '../src/sheet/refs';
import { SheetPivots } from '../src/ui/sheet-pivot-ui';
import { SheetSparklines } from '../src/ui/sheet-sparkline-ui';
import { SheetAnalysis } from '../src/ui/sheet-analysis-ui';
import type { SheetView } from '../src/ui/sheet-view';
import { SheetFormatting } from '../src/ui/sheet-format-ui';
import { SheetOutline } from '../src/ui/sheet-outline-ui';
import { SheetData } from '../src/ui/sheet-data-ui';
import { goToSpecial } from '../src/sheet/data-tools';

HTMLDialogElement.prototype.show ||= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.showModal ||= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close ||= function (this: HTMLDialogElement) { this.removeAttribute('open'); };

const ALL = { r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: MAX_COLS - 1 };

function setup(fill: boolean) {
  const wb = new Workbook(['Sheet1']);
  if (fill) wb.edit('data', () => { wb.sheet.setInput(0, 0, 'a'); wb.sheet.setInput(0, 1, 'b'); wb.sheet.setInput(1, 0, '1'); wb.sheet.setInput(1, 1, '2'); });
  // (formatting alone, far away, is not data to take in)
  wb.edit('Bold', () => wb.sheet.patchStyle({ r1: 50, c1: 20, r2: 50, c2: 20 }, { bold: true }));
  const view = { wb, get sheet() { return wb.sheet; }, sel: { active: { r: 0, c: 0 }, range: ALL }, commitEdit() {}, refresh() {}, place: () => undefined, focus() {} };
  const edits: string[] = [], flashes: string[] = [];
  const host = { view: view as unknown as SheetView, edit(label: string) { edits.push(label); }, flash(m: string) { flashes.push(m); }, table: () => null };
  return { wb, host, view, edits, flashes };
}
const firstBox = () => {
  const d = [...document.querySelectorAll('dialog')].pop()!;
  const v = d.querySelector<HTMLInputElement>('input.ref-box, input[type=text]')!.value;
  document.body.replaceChildren();
  return v;
};

describe('range boxes with everything selected', () => {
  for (const fill of [false, true]) {
    const want = fill ? '$A$1:$B$2' : '';
    it(`Create PivotTable (${fill ? 'cells in use' : 'blank sheet'})`, () => {
      new SheetPivots(setup(fill).host as never).insertWindow();
      expect(firstBox()).toBe(want);
    });
    it(`Create Sparklines (${fill ? 'cells in use' : 'blank sheet'})`, () => {
      new SheetSparklines(setup(fill).host as never).insert('line');
      expect(firstBox()).toBe(want);
    });
    it(`Data Analysis input range (${fill ? 'cells in use' : 'blank sheet'})`, () => {
      const a = new SheetAnalysis(setup(fill).host as never);
      expect((a as unknown as { selText(): string }).selText()).toBe(want);
    });
  }
});

describe('the regions other commands take with everything selected', () => {
  for (const fill of [false, true]) {
    const want = fill ? 'A1:B2' : '';
    it(`Format as Table offers the cells in use (${fill ? 'cells in use' : 'blank sheet: nothing'})`, async () => {
      await new SheetFormatting(setup(fill).host as never).formatAsTable('TableStyleMedium2');
      expect(asked.fields.find((f) => f.name === 'range')?.value?.replace(/\$/g, '')).toBe(want);
    });
  }

  it('Auto Outline does nothing on a blank sheet', () => {
    const { host, edits, flashes } = setup(false);
    new SheetOutline(host as never).autoOutline();
    expect(edits).toEqual([]);
    expect(flashes[0]).toMatch(/No totals to outline/);
  });

  it('Text to Columns splits one column at a time, as Excel, and finds nothing on a blank column', () => {
    const { host, view, flashes } = setup(false);
    new SheetData(host as never).textToColumns();
    expect(flashes.pop()).toMatch(/one column/i);
    view.sel.range = { r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: 0 };
    new SheetData(host as never).textToColumns();
    expect(flashes.pop()).toBe('The selected cells hold no text to split.');
  });

  it('Go To Special row and column differences and precedents find nothing on a blank sheet, at once', () => {
    // (a sheet with nothing on it, not even formatting)
    const wb = new Workbook(['Sheet1']);
    const t0 = performance.now();
    for (const kind of ['rowdiff', 'coldiff', 'precedents'] as const) expect(goToSpecial(wb.sheet, ALL, { r: 0, c: 0 }, { kind } as never), kind).toBeNull();
    expect(performance.now() - t0).toBeLessThan(1000);
  });
});

describe('Sort and Filter with everything selected on a blank sheet', () => {
  it('find no table to sort or filter, rather than the whole sheet', async () => {
    const { stubBrowser, rig } = await import('./review-batch12-harness');
    stubBrowser();
    const r = rig(['Sheet1']);
    r.mode.view.select(ALL, { r: 0, c: 0 });
    expect(r.priv.tableAt()).toBeNull();
    r.priv.toggleFilter();
    expect(r.wb.sheet.filter).toBeFalsy();
    expect(r.flashes.pop()).toBe('Click in a table to filter it.');
    // (with cells in use: as far as the last filled cell)
    r.wb.edit('data', () => { r.wb.sheet.setInput(0, 0, 'a'); r.wb.sheet.setInput(1, 0, '1'); r.wb.sheet.setInput(2, 0, '2'); });
    r.wb.edit('Bold', () => r.wb.sheet.patchStyle({ r1: 50, c1: 20, r2: 50, c2: 20 }, { bold: true }));
    r.mode.view.select(ALL, { r: 0, c: 0 });
    expect(r.priv.tableAt().data).toEqual({ r1: 1, c1: 0, r2: 2, c2: 0 });
  });
});
