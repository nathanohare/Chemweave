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
