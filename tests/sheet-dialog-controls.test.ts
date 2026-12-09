// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { SheetPage } from '../src/ui/sheet-page-ui';
import { SheetPivots } from '../src/ui/sheet-pivot-ui';
import { ToolWindow } from '../src/ui/tool-window';

HTMLDialogElement.prototype.show ||= function () { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.showModal ||= function () { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close ||= function () {
  this.removeAttribute('open');
  this.dispatchEvent(new Event('close'));
};

function setup() {
  const wb = new Workbook(['Sheet1']);
  const view = {
    wb, get sheet() { return wb.sheet; },
    sel: { active: { r: 0, c: 0 }, range: { r1: 0, c1: 0, r2: 0, c2: 0 } },
    commitEdit() {}, refresh() {}, place: () => undefined, focus() {},
  };
  const host = {
    view: view as never,
    edit(label: string, fn: (sheet: typeof wb.sheet) => void) {
      wb.edit(label, () => fn(wb.sheet));
    },
    flash() {},
    table: () => null,
  };
  return { wb, host };
}

describe('spreadsheet dialog dependencies', () => {
  it('enables first-page header and footer fields only when selected', async () => {
    const { wb, host } = setup();
    wb.edit('Setup', () => wb.sheet.setPageSetup({
      differentFirst: true, firstHeader: { left: 'First' },
    }));
    const done = new SheetPage(host).headerFooter();
    const d = document.querySelector<HTMLDialogElement>('dialog.ask')!;
    const first = d.querySelector<HTMLInputElement>('[data-field="first"] input')!;
    const fields = [...d.querySelectorAll<HTMLInputElement>(
      '[data-field^="fh-"] input, [data-field^="ff-"] input',
    )];
    expect(fields).toHaveLength(6);
    expect(fields.every((field) => !field.disabled)).toBe(true);
    first.click();
    expect(fields.every((field) => field.disabled)).toBe(true);
    first.click();
    expect(fields.every((field) => !field.disabled)).toBe(true);
    expect(fields[0].value).toBe('First');
    d.querySelector<HTMLButtonElement>('button.primary')!.click();
    await done;
    expect(wb.sheet.pageSetup?.firstHeader?.left).toBe('First');
  });

  for (const chart of [false, true]) {
    it(`enables the ${chart ? 'PivotChart' : 'PivotTable'} location for an existing worksheet`, () => {
      const { host } = setup();
      new SheetPivots(host as never).insertWindow(chart);
      const w = ToolWindow.open!;
      const [source, location] = [...w.d.querySelectorAll<HTMLInputElement>('input.ref-box')];
      const radios = [...w.d.querySelectorAll<HTMLInputElement>('input[name="pivot-where"]')];
      expect(location.disabled).toBe(true);
      expect(location.placeholder).toBe('$A$1');
      radios[1].click();
      expect(location.disabled).toBe(false);
      w.picked({ r1: 2, c1: 2, r2: 2, c2: 2 }, null);
      expect(location.value).toBe('$C$3');
      radios[0].click();
      expect(location.disabled).toBe(true);
      w.picked({ r1: 1, c1: 1, r2: 1, c2: 1 }, null);
      expect(source.value).toBe('$B$2');
      expect(location.value).toBe('$C$3');
      w.close();
    });
  }

  it('keeps the focus on the PivotTable destination options, so the arrow keys still move between them', () => {
    const { host } = setup();
    new SheetPivots(host as never).insertWindow();
    const w = ToolWindow.open!;
    const [source, location] = [...w.d.querySelectorAll<HTMLInputElement>('input.ref-box')];
    const radios = [...w.d.querySelectorAll<HTMLInputElement>('input[name="pivot-where"]')];
    radios[1].focus();
    radios[1].click();
    expect(document.activeElement).toBe(radios[1]);
    w.picked({ r1: 3, c1: 0, r2: 3, c2: 0 }, null);
    expect(location.value).toBe('$A$4');
    radios[0].focus();
    radios[0].click();
    expect(document.activeElement).toBe(radios[0]);
    w.picked({ r1: 0, c1: 0, r2: 1, c2: 1 }, null);
    expect(source.value).toBe('$A$1:$B$2');
    expect(location.value).toBe('$A$4');
    w.close();
  });
});
