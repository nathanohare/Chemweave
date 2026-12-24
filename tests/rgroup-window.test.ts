// @vitest-environment jsdom
// The R-Group Table's window: one compound number per row that the next rows go on from, one list of columns to
// switch on and move, groups drawn with the pencil, and the whole structure shown for the row under the pointer.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { DEFAULT_RGROUP_COLUMNS, nextNumber, parseRGroupColumns, seriesNumbers, type RGroupColumn } from '../src/chem/rgroup';
import { attachmentStart, type DrawnGroup, type GroupValue } from '../src/chem/rgroup-draw';
import { parseSettings, settingsText } from '../src/settings';
import { ACS_1996 } from '../src/style';
import { ask, type AskWindow } from '../src/ui/ask';
import { drawGroup, type GroupDrawing } from '../src/ui/draw-group';
import { installModalGuard } from '../src/ui/modal-guard';
import { dialogChanged, markDialogChanged } from '../src/ui/outside-click';
import { rGroupColumnList } from '../src/ui/rgroup-columns';
import { PREVIEW_AFTER, rGroupGrid } from '../src/ui/rgroup-grid';

const methyl = (text?: string): DrawnGroup => ({ drawing: attachmentStart(ACS_1996), ...(text ? { text } : {}) });
const named = (el: ParentNode, label: string) => el.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
const type = (i: HTMLInputElement, v: string) => { i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); };
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.show ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; setTimeout(() => this.dispatchEvent(new Event('close')), 0); };
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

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

describe('the column list', () => {
  const show = (cols: readonly RGroupColumn[] = DEFAULT_RGROUP_COLUMNS) => { const l = rGroupColumnList(cols); document.body.append(l.el); return l; };
  const names = (l: ReturnType<typeof show>) => l.read().map((c) => (c.kind === 'custom' ? c.name : c.kind) + (c.on ? '' : ' off'));
  it('has the calculated and custom columns together, each with its own box', () => {
    const l = show();
    expect(names(l)).toEqual(['formula', 'mw', 'exact off', 'Yield (%)']);
    named(l.el, 'Show Exact mass').click();
    named(l.el, 'Show Yield (%)').click();
    named(l.el, 'Show Formula').click();
    expect(names(l)).toEqual(['formula off', 'mw', 'exact', 'Yield (%) off']);
  });
  it('moves any of them with the arrow keys, keeping the focus on its grip', () => {
    const l = show();
    const press = (label: string, key: string) => named(l.el, label).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    for (let i = 0; i < 5; i++) press('Move Yield (%)', 'ArrowUp');
    expect(names(l)).toEqual(['Yield (%)', 'formula', 'mw', 'exact off']);
    expect(document.activeElement).toBe(named(l.el, 'Move Yield (%)'));
    press('Move Formula', 'ArrowDown');
    expect(names(l)).toEqual(['Yield (%)', 'mw', 'formula', 'exact off']);
  });
  it('adds and deletes custom columns, and leaves out one with no name', () => {
    const l = show();
    l.el.querySelector<HTMLButtonElement>('.plate-add')!.click();
    expect(l.read()).toHaveLength(4);
    type(document.activeElement as HTMLInputElement, ' ee (%) ');
    expect(names(l).at(-1)).toBe('ee (%)');
    l.el.querySelector<HTMLButtonElement>('button[title="Delete column"]')!.click();
    expect(names(l)).toEqual(['formula', 'mw', 'exact off', 'ee (%)']);
  });
  it('stops at the most columns the settings keep, and says when it changed', () => {
    const l = show(Array.from({ length: 39 }, (_, i): RGroupColumn => ({ kind: 'custom', name: `c${i}`, on: true })));
    const add = l.el.querySelector<HTMLButtonElement>('.plate-add')!, heard = vi.fn();
    l.el.addEventListener('rg-change', heard);
    expect(add.disabled).toBe(false);
    add.click();
    expect([add.disabled, heard.mock.calls.length]).toEqual([true, 1]);
  });
  it('is kept in the settings in its order, and anything odd in a settings file is left out', () => {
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
    expect(named(g.el, 'Compound 1 R1').hidden).toBe(true);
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
    expect(named(g.el, 'Compound 1 R1').hidden).toBe(false);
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
    const run = (problem: () => string | null) => (new Function('cellEdit', 'place', 'doc', 'flash', 'overlay', 'finishCellStructure', `${js}; return doneCellStructure();`) as (...a: unknown[]) => Promise<void>)({ problem }, null, { contents: () => ({}) }, flash, { focus: () => {} }, finish);
    await run(() => 'Wrong');
    expect([flash.mock.calls[0][0], finish.mock.calls.length]).toEqual(['Wrong', 0]);
    await run(() => null);
    expect(finish).toHaveBeenCalledWith(true);
    // (another tab, New or Save ends it with finishCellStructure itself: what is wrong comes back as nothing drawn, and no drawing starts meanwhile)
    expect(main).toContain('done(got && !problem(got) ? got : null)');
  });
});
