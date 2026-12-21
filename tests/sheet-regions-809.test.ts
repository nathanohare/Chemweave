// @vitest-environment jsdom
//
// With everything selected on a sheet, the regions Format as Table, Sort, Filter, Auto Outline, Text to
// Columns and Go To Special take are only the cells in use, never A1:XFD1048576 (on the code before
// the fix some of these walk every cell of the sheet, so this file is kept apart from the fix tests). Placeholder numbers, not chemistry.
import { describe, it, expect, vi } from 'vitest';

// (the Format as Table box: what it is filled with, and no answer)
const asked = vi.hoisted(() => ({ fields: [] as { name: string; value?: string }[] }));
vi.mock('../src/ui/ask', async (orig) => ({ ...(await orig<typeof import('../src/ui/ask')>()), ask: async (_t: string, fields: { name: string; value?: string }[]) => { asked.fields = fields; return null; } }));
import { Workbook } from '../src/sheet/workbook';
import { MAX_COLS, MAX_ROWS } from '../src/sheet/refs';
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

  it('Text to Columns on cells down a column with text only in the first splits that cell alone, not the table above it', () => {
    const { wb, host, view } = setup(false);
    wb.edit('data', () => { wb.sheet.setInput(0, 0, 'x,y'); wb.sheet.setInput(1, 0, 'p,q'); wb.sheet.setInput(2, 0, 'r,s'); });
    // (A3:A100 selected: only A3 holds text in it)
    view.sel.range = { r1: 2, c1: 0, r2: 99, c2: 0 };
    let done: ((s: unknown) => void) | undefined;
    (host as unknown as { edit: (l: string, fn: (s: unknown) => void) => void }).edit = (_l, fn) => { done = fn; };
    new SheetData(host as never).textToColumns();
    const d = [...document.querySelectorAll('dialog')].pop()!;
    const dest = [...d.querySelectorAll('label')].find((l) => l.textContent?.startsWith('Destination'))!.querySelector('input')!;
    expect(dest.value.replace(/\$/g, '')).toBe('A3');
    expect(d.querySelectorAll('.sd-preview-table tr').length).toBe(2);
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    wb.edit('Text to Columns', () => done!(wb.sheet));
    expect([wb.sheet.value(0, 0), wb.sheet.value(0, 1)]).toEqual(['x,y', null]);
    expect([wb.sheet.value(1, 0), wb.sheet.value(1, 1)]).toEqual(['p,q', null]);
    expect([wb.sheet.value(2, 0), wb.sheet.value(2, 1)]).toEqual(['r', 's']);
    d.remove();
  });

  it('Go To Special row and column differences and precedents find nothing on a blank sheet, at once', () => {
    // (a sheet with nothing on it, not even formatting)
    const wb = new Workbook(['Sheet1']);
    // (looking at a sheet's cells one by one, as the code before the fix did, would take hours: stop it
    // after a million looks, so the test fails at once there rather than never ending)
    let looks = 0;
    const tooMany = () => { if (++looks > 1_000_000) throw new Error('looked at every cell of the sheet'); };
    const cell = wb.sheet.cell.bind(wb.sheet), get = wb.sheet.values.get.bind(wb.sheet.values);
    vi.spyOn(wb.sheet, 'cell').mockImplementation((r, c) => { tooMany(); return cell(r, c); });
    vi.spyOn(wb.sheet.values, 'get').mockImplementation((k) => { tooMany(); return get(k); });
    const t0 = performance.now();
    for (const kind of ['rowdiff', 'coldiff', 'precedents'] as const) expect(goToSpecial(wb.sheet, ALL, { r: 0, c: 0 }, { kind } as never), kind).toBeNull();
    expect(performance.now() - t0).toBeLessThan(1000);
    vi.restoreAllMocks();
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
  }, 30_000); // (up to 3.0 s on a slow Checks machine, near the 5 s default; only the time limit changed)
});
