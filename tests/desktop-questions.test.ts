// @vitest-environment jsdom
//
// Yes-or-no questions in the desktop app, where window.confirm gives a promise (the dialog plugin
// puts its own in), not an answer. Cancel must stop what was asked about.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sys = vi.hoisted(() => ({ answer: false as boolean | 'fails', asked: [] as string[], opened: [] as string[] }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: async () => null }));
vi.mock('@tauri-apps/plugin-dialog', () => ({
  ask: async (q: string) => { sys.asked.push(q); if (sys.answer === 'fails') throw new Error('no window'); return sys.answer; },
}));
vi.mock('@tauri-apps/plugin-opener', () => ({ openPath: async (p: string) => { sys.opened.push(p); }, openUrl: async () => {} }));

import { followLink, setLinkHost } from '../src/ui/links-ui';
import { SheetViews, type ViewsHost } from '../src/ui/sheet-views-ui';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { captureView } from '../src/sheet/views';

// (a question drawn by the page: the last one open)
const box = () => [...document.querySelectorAll<HTMLDialogElement>('dialog.ask[open]')].pop();
const answer = (label: string) => { const b = [...box()!.querySelectorAll('button')].find((x) => x.textContent === label); if (!b) throw new Error(`no ${label}`); b.click(); };
/** Follow a link and answer each question it asks; the questions' texts. */
async function follow(link: string, label: string | null): Promise<string[]> {
  const asked: string[] = [];
  const done = followLink(link);
  await tick();
  if (label === null) { box()?.dispatchEvent(new Event('close')); await done; return asked; }
  for (let i = 0; i < 4 && box(); i++) { asked.push(box()!.textContent ?? ''); answer(label); await tick(); }
  await done;
  return asked;
}
const tick = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)); };
// (jsdom has no dialog methods)
HTMLDialogElement.prototype.show ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
const was = window.confirm;
beforeEach(() => {
  sys.answer = false; sys.asked = []; sys.opened = [];
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  window.confirm = (async (q: string) => { sys.asked.push(q); return sys.answer === true; }) as unknown as typeof window.confirm;
});
afterEach(() => {
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  window.confirm = was;
  document.body.replaceChildren();
});

describe('a link to a file, in the desktop app', () => {
  const host = () => { const openHere = vi.fn(async () => false); setLinkHost({ goTo: () => false, flash: () => {}, openHere }); return openHere; };

  it('is not opened on Cancel', async () => {
    host();
    const done = followLink('file:///C:/Example/notes.txt');
    await tick();
    expect(sys.opened).toEqual([]);
    if (box()) answer('Cancel');
    await done;
    expect(sys.opened).toEqual([]);
  });

  it('on another computer is neither read nor opened on Cancel', async () => {
    const openHere = host();
    const done = followLink('file://server/share/notes.txt');
    await tick();
    expect(openHere).not.toHaveBeenCalled();
    if (box()) answer('Cancel');
    await done;
    expect(openHere).not.toHaveBeenCalled();
    expect(sys.opened).toEqual([]);
  });

  it('is not opened when the question is closed with Esc', async () => {
    host();
    await follow('file:///C:/Example/notes.txt', null);
    expect(sys.opened).toEqual([]);
  });

  it('is opened after one Open', async () => {
    host();
    expect(await follow('file:///C:/Example/notes.txt', 'Open')).toHaveLength(1);
    expect(sys.opened).toEqual(['C:/Example/notes.txt']);
    sys.opened = [];
    expect(await follow('file://server/share/notes.txt', 'Open')).toHaveLength(1);
    expect(sys.opened).toEqual(['//server/share/notes.txt']);
  });

  it('has Cancel as the button Enter presses', async () => {
    host();
    const done = followLink('file:///C:/Example/notes.txt');
    await tick();
    expect(document.activeElement?.textContent).toBe('Cancel');
    answer('Cancel');
    await done;
  });

  it('is not opened by the second click of a double-click on the link', async () => {
    host();
    const done = followLink('file:///C:/Example/notes.txt');
    await tick();
    const open = [...box()!.querySelectorAll('button')].find((b) => b.textContent === 'Open')!;
    const click = (detail: number) => open.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }));
    click(2);
    click(1);
    expect(box()).toBeDefined();
    await new Promise((r) => setTimeout(r, 550));
    click(1);
    await done;
    expect(sys.opened).toEqual(['C:/Example/notes.txt']);
  });

  it('shows the characters that would turn its name around or start a new line', async () => {
    host();
    const asked = [...await follow('file:///C:/Example/report%E2%80%AEfdp.exe', 'Cancel'), ...await follow('file:///C:/Example/a.txt%0A%0Asafe.exe', 'Cancel')];
    expect(asked[0]).toContain('report\uFFFDfdp.exe');
    expect(asked[1]).toContain('a.txt\uFFFD\uFFFDsafe.exe');
  });
});

describe('Custom Views, in the desktop app', () => {
  function setUp() {
    const wb = new Workbook();
    if (!wb.sheets.length) wb.addSheet('Data');
    wb.setCustomViews([captureView(wb, 'Summary', { printSettings: true, hiddenAndFilters: true, active: () => undefined })]);
    const view = { wb: wb as Workbook | null, sheet: wb.sheets[0], sel: { active: { r: 0, c: 0 } }, focus() {}, refresh() {} };
    const edits: string[] = [];
    const host = { view, edit: (label: string, fn: (s: Sheet) => void) => { edits.push(label); fn(wb.sheets[0]); }, flash: () => {}, formulaBar: () => {} };
    return { wb, view, edits, views: new SheetViews(host as unknown as ViewsHost) };
  }
  const press = (text: string) => [...document.querySelectorAll('button')].filter((b) => b.textContent === text).pop()!.click();

  it('Delete keeps the view on Cancel and takes it out on Delete', async () => {
    const { wb, views, edits } = setUp();
    views.customViews();
    press('Delete');
    await tick();
    expect(sys.asked).toHaveLength(1);
    expect(wb.customViews.map((v) => v.name)).toEqual(['Summary']);
    sys.answer = true;
    press('Delete');
    await tick();
    expect(wb.customViews).toEqual([]);
    expect(edits).toEqual(['Delete View']);
  });

  it('Save View keeps the view of the same name on Cancel and replaces it on Replace', async () => {
    const { wb, views, edits } = setUp();
    const old = wb.customViews[0];
    views.customViews();
    press('Add…');
    const name = [...document.querySelectorAll<HTMLInputElement>('input')].find((i) => i.type !== 'checkbox')!;
    name.value = 'summary';
    press('Save View');
    await tick();
    expect(sys.asked).toHaveLength(1);
    expect(wb.customViews).toEqual([old]);
    sys.answer = true;
    press('Save View');
    await tick();
    expect(wb.customViews.map((v) => v.name)).toEqual(['summary']);
    expect(edits).toEqual(['Add View']);
  });

  it('keeps the view when the question can\'t be shown', async () => {
    const { wb, views } = setUp();
    sys.answer = 'fails';
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    views.customViews();
    press('Delete');
    await tick();
    expect(wb.customViews).toHaveLength(1);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it('Save View pressed twice replaces the view once', async () => {
    const { views, edits } = setUp();
    sys.answer = true;
    views.customViews();
    press('Add…');
    [...document.querySelectorAll<HTMLInputElement>('input')].find((i) => i.type !== 'checkbox')!.value = 'Summary';
    press('Save View');
    press('Save View');
    await tick();
    expect(sys.asked).toHaveLength(1);
    expect(edits).toEqual(['Add View']);
  });

  it('Delete pressed twice asks once, and asks again after Cancel', async () => {
    const { wb, views, edits } = setUp();
    views.customViews();
    press('Delete');
    press('Delete');
    await tick();
    expect(sys.asked).toHaveLength(1);
    expect(wb.customViews).toHaveLength(1);
    sys.answer = true;
    press('Delete');
    await tick();
    expect(sys.asked).toHaveLength(2);
    expect(edits).toEqual(['Delete View']);
  });

  it('changes nothing when another file is showing by the time of the answer', async () => {
    const { wb, view, views, edits } = setUp();
    sys.answer = true;
    views.customViews();
    press('Delete');
    view.wb = null;
    await tick();
    expect(wb.customViews).toHaveLength(1);
    expect(edits).toEqual([]);
  });
});
