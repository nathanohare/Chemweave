// @vitest-environment jsdom
// The R-Group Table's window: the table as it will stand on the canvas, its rows and columns added, moved, named and
// deleted right there, one compound number per row that the next rows go on from, groups drawn with the pencil, and the whole structure shown for the row under the pointer.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { DEFAULT_RGROUP_COLUMNS, nextNumber, parseRGroupColumns, rGroupCells, seriesNumbers, type RGroupColumn, type RGroupRow, type RowMass } from '../src/chem/rgroup';
import { attachmentStart, type DrawnGroup, type GroupValue } from '../src/chem/rgroup-draw';
import { parseSettings, settingsText } from '../src/settings';
import { ACS_1996 } from '../src/style';
import { ask, type AskWindow } from '../src/ui/ask';
import { closeContextMenu } from '../src/ui/context-menu';
import { drawGroup, type GroupDrawing } from '../src/ui/draw-group';
import { installModalGuard } from '../src/ui/modal-guard';
import { dialogChanged, markDialogChanged } from '../src/ui/outside-click';
import { CALCULATE_AFTER, PREVIEW_AFTER, ROWS_MAX, rGroupGrid } from '../src/ui/rgroup-grid';

const methyl = (text?: string): DrawnGroup => ({ drawing: attachmentStart(ACS_1996), ...(text ? { text } : {}) });
const named = (el: ParentNode, label: string) => el.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
const type = (i: HTMLInputElement, v: string) => { i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); };
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.show ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; setTimeout(() => this.dispatchEvent(new Event('close')), 0); };
afterEach(() => { closeContextMenu(); vi.useRealTimers(); document.body.replaceChildren(); });

describe('compound numbers', () => {
  it('go on from the row above: letters, numbers, a prefix, past z', () => {
    expect(seriesNumbers(['2a', undefined, ''])).toEqual(['2a', '2b', '2c']);
    expect(seriesNumbers([undefined, undefined])).toEqual(['1', '2']);
    expect(seriesNumbers(['5', undefined])).toEqual(['5', '6']);
    expect(seriesNumbers(['S9', undefined])).toEqual(['S9', 'S10']);
    expect(seriesNumbers(['2a', undefined, '7', undefined])).toEqual(['2a', '2b', '7', '8']);
    expect(nextNumber('2z')).toBe('2aa');
  });
  it('pass over a name that is no number, and never give one typed for another row', () => {
    expect(seriesNumbers(['2a', 'SM', undefined])).toEqual(['2a', 'SM', '2b']);
    expect(seriesNumbers(['SM', undefined])).toEqual(['SM', '1']);
    expect(seriesNumbers(['2a', undefined, '2b'])).toEqual(['2a', '2c', '2b']);
    expect(seriesNumbers(['2a', undefined, '2b', undefined])).toEqual(['2a', '2c', '2b', '2d']);
    expect(seriesNumbers([undefined, undefined, undefined, '2', undefined])).toEqual(['1', '3', '4', '2', '5']);
  });
  it('stay numbers, all different, down a very long table', () => {
    const got = seriesNumbers(['2a', ...new Array<undefined>(1499).fill(undefined)]);
    expect(new Set(got).size).toBe(1500);
    expect(got[702]).toBe('2aaa');
  });
});

const press = (el: Element, key: string, more: KeyboardEventInit = {}) => { const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more }); el.dispatchEvent(e); return e.defaultPrevented; };
const choose = (g: HTMLElement, grip: string, item: string) => { named(g, grip).click(); [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((b) => b.textContent === item)!.click(); };
const menuNow = (g: HTMLElement, of: string) => { named(g, of).click(); const got = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].map((b) => b.textContent + (b.disabled || b.getAttribute('aria-disabled') === 'true' ? ' off' : '')); closeContextMenu(); return got; };
const live = (rows: RGroupRow[] = [], cols: readonly RGroupColumn[] = DEFAULT_RGROUP_COLUMNS, host = {}) => { const g = rGroupGrid(['R1'], rows, host, cols); document.body.append(g.el); return g; };
const names = (g: ReturnType<typeof live>) => g.columns().map((c) => (c.kind === 'custom' ? c.name : c.kind) + (c.on ? '' : ' off'));

describe('the columns of the table', () => {
  it('are added from the + at its end, and deleted from their grip, which + then offers again', () => {
    const g = live();
    expect(names(g)).toEqual(['formula', 'mw', 'Yield (%)', 'exact off']);
    expect(menuNow(g.el, 'Add Column')).toEqual(['Exact mass', 'Custom Column']);
    choose(g.el, 'Add Column', 'Exact mass');
    choose(g.el, 'Move Yield (%)', 'Delete Column');
    choose(g.el, 'Move Formula', 'Delete Column');
    expect(names(g)).toEqual(['mw', 'exact', 'Yield (%) off', 'formula off']);
    expect(menuNow(g.el, 'Add Column')).toEqual(['Formula', 'Yield (%)', 'Custom Column']);
  });
  it('a custom one takes the heading typed into it, and is left out with no heading and nothing in it', () => {
    const g = live();
    choose(g.el, 'Add Column', 'Custom Column');
    expect(names(g)).toHaveLength(4);
    type(document.activeElement as HTMLInputElement, ' ee (%) ');
    expect(names(g)).toEqual(['formula', 'mw', 'Yield (%)', 'ee (%)', 'exact off']);
    // Enter goes on to its first compound
    expect(press(document.activeElement!, 'Enter')).toBe(true);
    type(document.activeElement as HTMLInputElement, '94');
    expect(g.read()).toEqual([{ values: [''], own: { '1:ee (%)': '94' } }]);
  });
  it('a calculated one is picked from the list in its heading, which has each only once', () => {
    const g = live(), pick = named(g.el, 'Column value: MW') as unknown as HTMLSelectElement;
    expect([...pick.options].map((o) => o.textContent)).toEqual(['MW', 'Exact mass', 'Custom…']);
    pick.value = 'exact';
    pick.dispatchEvent(new Event('change', { bubbles: true }));
    expect(names(g)).toEqual(['formula', 'exact', 'Yield (%)', 'mw off']);
  });
  it('deleted after its heading was typed, one comes back with that heading and what was in it', () => {
    const g = live([{ values: ['Me'], own: { '1:Yield (%)': '85' } }]);
    type(document.querySelectorAll<HTMLInputElement>('[aria-label="Column heading"]')[0], 'Isolated yield');
    expect(named(g.el, 'Compound 1 Isolated yield').value).toBe('85');
    choose(g.el, 'Move Isolated yield', 'Delete Column');
    choose(g.el, 'Add Column', 'Isolated yield');
    expect(g.read()[0].own).toEqual({ '1:Isolated yield': '85' });
  });
  it('move with the arrow keys, keeping the focus on the grip', () => {
    const g = live();
    for (let i = 0; i < 3; i++) press(named(g.el, 'Move Yield (%)'), 'ArrowLeft');
    expect(names(g)).toEqual(['Yield (%)', 'formula', 'mw', 'exact off']);
    expect(document.activeElement).toBe(named(g.el, 'Move Yield (%)'));
    press(named(g.el, 'Move Formula'), 'ArrowRight');
    expect(names(g)).toEqual(['Yield (%)', 'mw', 'formula', 'exact off']);
  });
  it('stop at the most custom ones the settings keep', () => {
    const g = live([], Array.from({ length: 39 }, (_, i): RGroupColumn => ({ kind: 'custom', name: `c${i}`, on: true })));
    choose(g.el, 'Add Column', 'Custom Column');
    expect(menuNow(g.el, 'Add Column').at(-1)).toBe('Custom Column off');
  });
  it('keep what is under each apart when two have one heading, into the table', () => {
    const cols: RGroupColumn[] = [{ kind: 'custom', name: 'ee', on: true }, { kind: 'mw', on: false }, { kind: 'custom', name: 'ee', on: true }];
    const g = live([{ values: ['Me'], own: { '1:ee': '90', '2:ee': '95' } }], cols);
    press(named(g.el, 'Move ee'), 'ArrowRight');
    const [row] = g.read();
    expect(rGroupCells(['R1'], [{ ...row, number: '1' }], [null], g.columns())[1].map((c) => c.runs.map((r) => r.text).join(''))).toEqual(['1', 'Me', '95', '90']);
  });
});

describe('the rows of the table', () => {
  const rowsOf = (g: ReturnType<typeof live>) => g.read().map((r) => r.values[0]);
  const three = () => live([{ values: ['Me'] }, { values: ['Et'] }, { values: ['Ph'] }]);
  it('are inserted, copied, moved and deleted from their grip', () => {
    const g = three();
    choose(g.el, 'Move Compound 1', 'Duplicate Row');
    expect(rowsOf(g)).toEqual(['Me', 'Me', 'Et', 'Ph']);
    choose(g.el, 'Move Compound 4', 'Move Up');
    choose(g.el, 'Move Compound 1', 'Delete Row');
    expect(rowsOf(g)).toEqual(['Me', 'Ph', 'Et']);
    choose(g.el, 'Move Compound 1', 'Insert Row Above');
    type(document.activeElement as HTMLInputElement, 'H');
    expect(rowsOf(g)).toEqual(['H', 'Me', 'Ph', 'Et']);
    press(named(g.el, 'Move Compound 1'), 'ArrowDown');
    expect(rowsOf(g)).toEqual(['Me', 'H', 'Ph', 'Et']);
  });
  it('go on with Enter, which starts another after the last filled one', () => {
    const g = three();
    named(g.el, 'Compound 3 R1').focus();
    expect(press(document.activeElement!, 'Enter')).toBe(true);
    expect(document.activeElement).toBe(named(g.el, 'Compound 4 R1'));
    // (a blank one starts no more)
    press(document.activeElement!, 'Enter');
    expect(g.el.querySelectorAll('tbody tr')).toHaveLength(4);
  });
  it('Ctrl+Z takes back each step, all that was typed in a box as one, and Ctrl+Y brings it back', () => {
    const g = three(), box = named(g.el, 'Compound 1 R1'), z = (o = {}) => press(document.activeElement!, 'z', { ctrlKey: true, ...o });
    box.focus();
    type(box, 'P'); type(box, 'Pr');
    choose(g.el, 'Move Compound 2', 'Delete Row');
    expect(rowsOf(g)).toEqual(['Pr', 'Ph']);
    z();
    expect(rowsOf(g)).toEqual(['Pr', 'Et', 'Ph']);
    z();
    expect(rowsOf(g)).toEqual(['Me', 'Et', 'Ph']);
    expect(g.el.contains(document.activeElement)).toBe(true);
    z({ shiftKey: true });
    press(document.activeElement!, 'y', { ctrlKey: true });
    expect(rowsOf(g)).toEqual(['Pr', 'Ph']);
  });
  it('Ctrl+Enter makes the table from any box', () => {
    const g = three(), form = document.createElement('form'), made = vi.fn((e: Event) => e.preventDefault());
    form.requestSubmit = () => { form.dispatchEvent(new Event('submit', { cancelable: true })); };
    form.addEventListener('submit', made);
    document.body.append(form);
    form.append(g.el);
    expect(press(named(g.el, 'Compound 2 R1'), 'Enter', { ctrlKey: true })).toBe(true);
    expect(made).toHaveBeenCalledTimes(1);
  });
  it('paste into the custom columns too, and pass over a calculated one', () => {
    const g = live([], [{ kind: 'mw', on: true }, { kind: 'custom', name: 'Yield (%)', on: true }]);
    named(g.el, 'Compound 1 R1').dispatchEvent(Object.assign(new Event('paste', { bubbles: true, cancelable: true }), { clipboardData: { getData: () => 'Me\t1\t85\nEt\t2\t72\n' } }));
    expect(g.read()).toEqual([{ values: ['Me'], own: { '1:Yield (%)': '85' } }, { values: ['Et'], own: { '1:Yield (%)': '72' } }]);
  });
  const pasteAt = (g: ReturnType<typeof live>, at: string, text: string) => { named(g.el, at).dispatchEvent(Object.assign(new Event('paste', { bubbles: true, cancelable: true }), { clipboardData: { getData: () => text } })); };
  it('cells pasted with their headings go to the columns they name, others are added, and none goes missing', () => {
    const g = live();
    pasteAt(g, 'Compound 1 number', 'No.\tYield\tR1\tMW\tmp (°C)\n2a\t85\tMe\t99\t37\n2b\t72\tEt\t98\t"40\nsublimes"\n');
    expect(g.read()).toEqual([{ number: '2a', values: ['Me'], own: { '1:Yield (%)': '85', '1:mp (°C)': '37' } }, { number: '2b', values: ['Et'], own: { '1:Yield (%)': '72', '1:mp (°C)': '40 sublimes' } }]);
    expect(names(g)).toEqual(['formula', 'mw', 'Yield (%)', 'mp (°C)', 'exact off']);
    expect(g.el.querySelector('.rg-note')!.textContent).toBe('Not all of it was pasted: MW is calculated.');
    press(document.body, 'z', { ctrlKey: true });
    expect([g.read(), names(g)]).toEqual([[], ['formula', 'mw', 'Yield (%)', 'exact off']]);
  });
  it('cells pasted without headings go to the columns that are filled in, not onto a calculated one', () => {
    const g = live();
    pasteAt(g, 'Compound 1 number', '2a\tMe\t85\n2b\tEt\t72\n');
    expect(g.read().map((r) => r.own)).toEqual([{ '1:Yield (%)': '85' }, { '1:Yield (%)': '72' }]);
    // one column with its heading
    pasteAt(g, 'Compound 1 Yield (%)', 'Yield (%)\n90\n91\n');
    expect(g.read().map((r) => r.own)).toEqual([{ '1:Yield (%)': '90' }, { '1:Yield (%)': '91' }]);
  });
  it('a pasted heading goes to a column of its own when its unit is another, and Yield alone is Yield (%)', () => {
    const g = live();
    pasteAt(g, 'Compound 1 R1', 'R1\tYield (mg)\nMe\t12\n');
    expect(g.read()[0].own).toEqual({ '1:Yield (mg)': '12' });
    pasteAt(g, 'Compound 1 Yield (%)', 'Yield\tmp (°C)\n90\t37\n');
    expect(g.read()[0].own).toEqual({ '1:Yield (%)': '90', '1:Yield (mg)': '12', '1:mp (°C)': '37' });
    // values are no headings, also one that reads as a heading does
    pasteAt(g, 'Compound 1 Yield (%)', 'Yield\t5\n90\t37\n');
    expect(g.read()[0].own!['1:Yield (%)']).toBe('Yield');
  });
  it('the compound numbers are found wherever their column is, and a table without them starts with R1', () => {
    const g = live([], [{ kind: 'custom', name: 'Yield (%)', on: true }]);
    pasteAt(g, 'Compound 1 number', 'Yield\tR1\tCompound\n85\tMe\t2a\n');
    expect([g.read(), names(g)[0]]).toEqual([[{ number: '2a', values: ['Me'], own: { '1:Yield (%)': '85' } }], 'Yield (%)']);
    pasteAt(g, 'Compound 2 number', 'R1\tYield\nEt\t72\n');
    expect(g.read()[1]).toEqual({ values: ['Et'], own: { '1:Yield (%)': '72' } });
  });
  it('a paste longer than the table takes says what is left out', () => {
    const g = live([], []);
    pasteAt(g, 'Compound 1 R1', Array.from({ length: ROWS_MAX + 5 }, () => 'Me').join('\n'));
    expect(g.read()).toHaveLength(ROWS_MAX);
    expect(g.el.querySelector('.rg-note')!.textContent).toContain('the last 5 are not in it');
  });
  it('keeps the rows a change leaves alone, named by where they are now', () => {
    const g = three(), last = g.el.querySelectorAll('tbody tr')[2];
    choose(g.el, 'Move Compound 1', 'Delete Row');
    expect(g.el.querySelectorAll('tbody tr')[1]).toBe(last);
    expect(last.contains(named(g.el, 'Compound 2 R1'))).toBe(true);
    choose(g.el, 'Move Compound 2', 'Move Up');
    expect(rowsOf(g)).toEqual(['Ph', 'Et']);
  });
  it('read as they will on the canvas: formulas with real subscripts, bold numbers', () => {
    const g = live([{ number: '2a', values: ['CO2Et'] }]);
    const shown = (l: string) => named(g.el, l).previousElementSibling!;
    expect(shown('Compound 1 R1').querySelector('sub')!.textContent).toBe('2');
    expect(shown('Compound 2 number').textContent).toBe('2b');
    expect(shown('Compound 1 number').innerHTML).toContain('bold');
  });
});

describe('the calculated columns', () => {
  // (C7H8O, anisole, 108.14: IUPAC abridged standard atomic weights 2021, C 12.011, H 1.008, O 15.999; exact mass 108.0575, PubChem CID 7519)
  const anisole = { formula: 'C7H8O', mw: 108.14, exact: 108.0575 } as unknown as NonNullable<RowMass>;
  it('follow the typing a moment later, and an answer that comes late is not shown', async () => {
    vi.useFakeTimers();
    const answers: ((m: RowMass[]) => void)[] = [], calculate = vi.fn((_: GroupValue[][]) => new Promise<RowMass[]>((r) => answers.push(r)));
    const g = live([{ values: ['Me'] }], [{ kind: 'mw', on: true }], { calculate });
    const cell = () => g.el.querySelector('.rg-calc')!.textContent;
    await vi.advanceTimersByTimeAsync(CALCULATE_AFTER + 10);
    expect(calculate.mock.calls).toEqual([[[['Me']]]]);
    type(named(g.el, 'Compound 1 R1'), 'Et');
    await vi.advanceTimersByTimeAsync(CALCULATE_AFTER + 10);
    answers[1]([anisole]);
    await vi.advanceTimersByTimeAsync(0);
    answers[0]([null]);
    await vi.advanceTimersByTimeAsync(0);
    expect(cell()).toBe('108.14');
  });
  it('stay dimmed until the new value is there, are asked for only when a group is new, and ask again after a failure', async () => {
    vi.useFakeTimers();
    let fail = true;
    const calculate = vi.fn(async (v: GroupValue[][]): Promise<RowMass[] | null> => (fail ? null : v.map(() => anisole)));
    const g = live([{ values: ['Me'] }, { values: ['Me'] }], [{ kind: 'mw', on: true }, { kind: 'custom', name: 'Yield', on: true }], { calculate });
    const cell = () => { const c = g.el.querySelector('.rg-calc')!; return [c.textContent, c.classList.contains('rg-stale')]; }, wait = () => vi.advanceTimersByTimeAsync(CALCULATE_AFTER + 10);
    await wait();
    expect(cell()).toEqual(['', true]);
    fail = false;
    type(named(g.el, 'Compound 1 Yield'), '8');
    await wait();
    expect(cell()).toEqual(['108.14', false]);
    type(named(g.el, 'Compound 1 Yield'), '85');
    await wait();
    expect(calculate.mock.calls.map(([v]) => v)).toEqual([[['Me']], [['Me']]]);
    type(named(g.el, 'Compound 1 R1'), 'Et');
    expect(cell()).toEqual(['108.14', true]);
  });
  it('show ? where the table will', async () => {
    vi.useFakeTimers();
    const g = live([{ values: ['Foo'] }], [{ kind: 'mw', on: true }], { calculate: async () => [null] });
    await vi.advanceTimersByTimeAsync(CALCULATE_AFTER + 10);
    expect([...g.el.querySelectorAll('.rg-calc')].map((c) => c.textContent)).toEqual(['?', '', '']);
  });
});

describe('the columns in the settings', () => {
  it('are kept in their order, and anything odd in a settings file is left out', () => {
    const cols: RGroupColumn[] = [{ kind: 'custom', name: 'ee (%)', on: false }, { kind: 'mw', on: true }, { kind: 'formula', on: false }, { kind: 'exact', on: true }];
    expect(parseSettings(settingsText({ ...parseSettings(null), rgroupColumns: cols })).rgroupColumns).toEqual(cols);
    expect(parseSettings('{}').rgroupColumns).toEqual(DEFAULT_RGROUP_COLUMNS);
    expect(parseRGroupColumns([null, 3, { kind: 'toString', on: true }, { kind: 'mw', on: 'yes' }, { kind: 'mw', on: true }, { kind: 'custom', name: ' ' }, { kind: 'custom', name: 7, on: true }]))
      .toEqual([{ kind: 'mw', on: false }, { kind: 'formula', on: false }, { kind: 'exact', on: false }]);
  });
});

describe('drawing a group from the grid', () => {
  const settle = () => new Promise((r) => setTimeout(r, 0));
  it('shows the drawing in the cell, opens it again from there, and takes it away', async () => {
    const asked: { group?: DrawnGroup; typed?: string }[] = [], g1 = methyl(), g2 = methyl('Me*');
    const answers: (DrawnGroup | null)[] = [g1, null, g2];
    const g = rGroupGrid(['R1'], [{ values: ['Ph'] }], { draw: async (_l, start) => { asked.push(start); return answers.shift()!; }, picture: () => document.createElement('canvas') });
    document.body.append(g.el);
    named(g.el, 'Draw Compound 1 R1').click();
    await settle();
    expect(asked[0]).toEqual({ typed: 'Ph' });
    expect(g.read()).toEqual([{ values: [g1] }]);
    expect(named(g.el, 'Compound 1 R1')).toBeNull();
    // canceled: as it was
    g.el.querySelector<HTMLButtonElement>('.rg-pic')!.click();
    await settle();
    expect(asked[1]).toEqual({ group: g1 });
    expect(g.read()).toEqual([{ values: [g1] }]);
    g.el.querySelector<HTMLButtonElement>('.rg-pic')!.click();
    await settle();
    expect(g.el.querySelector('.rg-pic')!.textContent).toBe('Me*');
    g.el.querySelector<HTMLButtonElement>('.rg-undraw')!.click();
    expect(g.read()).toEqual([]);
    expect(named(g.el, 'Compound 1 R1').value).toBe('');
  });
  it('keeps a drawing an empty cell is pasted over', () => {
    const g1 = methyl(), g = rGroupGrid(['R1', 'R2'], [{ values: ['Me', 'H'] }, { values: [g1, 'H'] }], {});
    const e = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), { clipboardData: { getData: () => 'Cl\tBr\n\tF\n' } });
    named(g.el, 'Compound 1 R1').dispatchEvent(e);
    expect(g.read().map((r) => r.values)).toEqual([['Cl', 'Br'], [g1, 'F']]);
  });
  it('shows the numbers the table will have, whatever is typed in a blank row below', () => {
    const g = rGroupGrid(['R1'], [{ number: '2a', values: ['Me'] }, { values: ['Et'] }, { number: '2b', values: [''] }]);
    expect(named(g.el, 'Compound 2 number').placeholder).toBe('2b');
  });
  it('shows its pencil in an empty cell, and not over a typed group', () => {
    const g = rGroupGrid(['R1'], [{ values: ['Me'] }], { draw: async () => null });
    const empty = () => [...g.el.querySelectorAll('.rg-val')].map((c) => c.classList.contains('rg-empty'));
    expect(empty()).toEqual([false, true, true]);
    type(named(g.el, 'Compound 1 R1'), '');
    type(named(g.el, 'Compound 2 R1'), 'Et');
    expect(empty()).toEqual([true, false, true]);
  });
  it('says why a group can\'t be drawn', () => {
    const g = rGroupGrid(['R1'], [], { draw: async () => null, cantDraw: () => 'Because' });
    const b = named(g.el, 'Draw Compound 1 R1') as unknown as HTMLButtonElement;
    expect([b.disabled, b.title]).toEqual([true, 'Because']);
  });
});

describe('the drawing window', () => {
  function open(group?: DrawnGroup) {
    let done: (c: DrawnGroup['drawing'] | null) => void = () => {};
    const clear = vi.fn(), escape = vi.fn(), starts: DrawnGroup['drawing'][] = [];
    const dr: GroupDrawing = { start: (c, _a, d) => { starts.push(c); done = d; }, finish: (keep) => done(keep ? starts.at(-1)! : null), tool: () => {}, current: () => 'chain', blank: (l) => attachmentStart(ACS_1996, l), clear, escape };
    return { clear, escape, got: drawGroup('R1', { group }, dr), starts, button: (t: string) => [...document.querySelectorAll<HTMLButtonElement>('.group-draw button')].find((b) => b.textContent === t)! };
  }
  it('gives the drawing with the label typed for the table, and closes', async () => {
    const w = open();
    type(named(document, 'Label in Table'), ' 4-MeOC6H4 ');
    w.button('Apply').click();
    expect(await w.got).toEqual({ drawing: { ...w.starts[0], captions: [], arrows: [], shapes: [] }, text: '4-MeOC6H4' });
    expect(document.querySelector('.group-draw')).toBeNull();
  });
  it('gives nothing when canceled', async () => {
    const w = open();
    // (Clear is a step of the drawing's own; Esc in the window's boxes and buttons is the drawing's too, which asks first)
    w.button('Clear').click();
    expect(w.clear).toHaveBeenCalledTimes(1);
    named(document, 'Label in Table').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(w.escape).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.group-draw')).not.toBeNull();
    w.button('Cancel').click();
    expect(await w.got).toBeNull();
  });
});

describe('the whole structure of a row', () => {
  const move = (el: Element, type = 'pointermove', init: Record<string, unknown> = {}) => { const e = new Event(type, { bubbles: true }); Object.assign(e, { pointerType: 'mouse', buttons: 0, ...init }); el.dispatchEvent(e); };
  function grid() {
    vi.useFakeTimers();
    const shown: GroupValue[][] = [];
    const g = rGroupGrid(['R1'], [{ number: '2a', values: ['Me'] }, { values: ['Et'] }, { values: [''] }], { preview: (v) => { shown.push(v); return document.createElement('canvas'); } });
    document.body.append(g.el);
    return { g, shown, rows: [...g.el.querySelectorAll('tbody tr')], tip: () => document.querySelector('.rg-preview') };
  }
  it('shows after the pointer has rested on its row about a second, with its number', () => {
    const { rows, shown, tip } = grid();
    move(rows[1].cells[1]);
    vi.advanceTimersByTime(PREVIEW_AFTER - 50);
    expect(tip()).toBeNull();
    vi.advanceTimersByTime(60);
    expect(shown).toEqual([['Et']]);
    expect(tip()!.textContent).toBe('2b');
    // another row: gone at once, then that row's
    move(rows[0].cells[0]);
    expect(tip()).toBeNull();
    vi.advanceTimersByTime(PREVIEW_AFTER + 10);
    expect(tip()!.textContent).toBe('2a');
  });
  it('goes away on typing, a press or leaving, and never shows for a blank row or a touch', () => {
    const { g, rows, shown, tip } = grid();
    move(rows[0].cells[1]);
    vi.advanceTimersByTime(PREVIEW_AFTER + 10);
    type(named(g.el, 'Compound 1 R1'), 'Pr');
    expect(tip()).toBeNull();
    move(rows[1].cells[1]);
    move(g.el.querySelector('tbody')!, 'pointerleave');
    move(rows[2].cells[1]);
    vi.advanceTimersByTime(PREVIEW_AFTER + 10);
    move(rows[1].cells[1], 'pointermove', { pointerType: 'touch' });
    vi.advanceTimersByTime(PREVIEW_AFTER + 10);
    expect(shown).toHaveLength(1);
  });
});

it('a press held on a row shows its structure on a touch screen, a tap does not', () => {
  vi.useFakeTimers();
  const g = rGroupGrid(['R1'], [{ values: ['Me'] }], { preview: () => document.createElement('canvas') });
  document.body.append(g.el);
  const cell = g.el.querySelector('tbody td')!, send = (t: string) => cell.dispatchEvent(Object.assign(new Event(t, { bubbles: true }), { pointerType: 'touch', buttons: 1 }));
  send('pointerdown'); vi.advanceTimersByTime(200); send('pointerup'); vi.advanceTimersByTime(2000);
  expect(document.querySelector('.rg-preview')).toBeNull();
  send('pointerdown'); vi.advanceTimersByTime(PREVIEW_AFTER + 10);
  expect(document.querySelector('.rg-preview')).not.toBeNull();
});

describe('a window put aside', () => {
  it('comes back as it was, its closing meanwhile no Cancel', async () => {
    installModalGuard();
    let w!: AskWindow, ended = false;
    const got = ask('Test', [{ name: 'a', label: 'A', value: '1' }], { onOpen: (x) => { w = x; } }).then((v) => { ended = true; return v; });
    markDialogChanged(w.el);
    w.hide();
    expect(w.el.open).toBe(false);
    await new Promise((r) => setTimeout(r, 20));
    expect(ended).toBe(false);
    w.show();
    expect(dialogChanged(w.el)).toBe(true);
    await new Promise((r) => setTimeout(r, 20));
    expect([w.el.open, ended]).toEqual([true, false]);
    w.cancel();
    expect(await got).toBeNull();
  });
});

describe('a drawing with something wrong with it', () => {
  it('is refused by Done, which leaves it up as it is, and is never kept by an end from outside', async () => {
    const main = readFileSync('src/main.ts', 'utf8').replace(/\r\n/g, '\n');
    const at = main.indexOf('async function doneCellStructure(');
    const js = ts.transpileModule(main.slice(at, main.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const flash = vi.fn(), finish = vi.fn();
    const run = (problem: () => string | null) => (new Function('cellEdit', 'place', 'doc', 'flash', 'overlay', 'finishCellStructure', 'labelsAllowDone', 'editor', `${js}; return doneCellStructure();`) as (...a: unknown[]) => Promise<void>)({ problem }, null, { contents: () => ({}) }, flash, { focus: () => {} }, finish, async () => true, { closeCaption: () => {} });
    await run(() => 'Wrong');
    expect([flash.mock.calls[0][0], finish.mock.calls.length]).toEqual(['Wrong', 0]);
    await run(() => null);
    expect(finish).toHaveBeenCalledWith(true);
    // (another tab, New or Save ends it with finishCellStructure itself: what is wrong comes back as nothing drawn, and no drawing starts meanwhile)
    expect(main).toContain('done(got && !problem(got) ? got : null)');
  });
});
