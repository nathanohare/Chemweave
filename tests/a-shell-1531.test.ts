// @vitest-environment jsdom
//
// [A] batch 1531: app shell lows, and keys that reached the drawing behind an open window
// (coordinators #1531). Each test fails before its fix.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { closeContextMenu, showContextMenu } from '../src/ui/context-menu';
import { dispatchFirst } from '../src/ui/dev-capture';
import { popupMenu } from '../src/ui/popup-menu';
import { Presenter } from '../src/ui/present';
import { PresenterView } from '../src/ui/presenter-view';
import { RibbonEditor } from '../src/ui/ribbon-editor';
import { showTemplateWindow } from '../src/ui/template-window';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { siTabProblem, tabNamed, type LiveTab } from '../src/live/link';
import { ToolboxEditor } from '../src/ui/toolbox-editor';
import { boxLocked, defaultToolboxes, parseToolboxes, Toolboxes, withBoxShown, withFlyGrid, withFlyoutTitle, withGrid, withNewBox, withNewFlyout, withoutBox, withTitle, type ToolboxState } from '../src/ui/toolboxes';
import { TypingDialog } from '../src/ui/typing-dialog';
import type { TypingPrefs } from '../src/text/typing';
import { UiInspector } from '../src/ui/ui-inspector';
import { UpdateUI } from '../src/ui/update-ui';
import { holdPageKeys, keyBehindWindow, keyForWindowOver, keyNotForPage } from '../src/ui/window-drop';
import type { Release } from '../src/updates';

window.requestAnimationFrame = () => 0;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
    : noop),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
(globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
const proto = HTMLDialogElement.prototype;
// (is-modal is what src/ui/modal-guard.ts marks every window opened with showModal() with)
proto.showModal = function (this: HTMLDialogElement) { this.open = true; this.classList.add('is-modal'); };
proto.show = function (this: HTMLDialogElement) { this.open = true; };
proto.close = function (this: HTMLDialogElement) { this.open = false; this.classList.remove('is-modal'); this.dispatchEvent(new Event('close')); };

beforeEach(() => { document.body.replaceChildren(); });
// (the browser's own, or jsdom's lack of one, back after a test that puts its own there)
const pointAt = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');
afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
  if (pointAt) Object.defineProperty(document, 'elementFromPoint', pointAt);
  else delete (document as { elementFromPoint?: unknown }).elementFromPoint;
});

const press = (init: KeyboardEventInit, target: Element = document.activeElement ?? document.body) => {
  const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(e);
  return e;
};
const byText = (sel: string, text: string) => [...document.querySelectorAll<HTMLButtonElement>(sel)].find((b) => b.textContent === text)!;

describe('keys pressed while a window is open', () => {
  let made: Editor | null = null;
  // (an editor listens on the window for good: this test's stops taking keys)
  afterEach(() => { if (made) made.paused = true; made = null; });
  /** Ethane's two carbons (textbook), one of them selected. */
  function drawing() {
    const doc = new Doc();
    let a = 0;
    doc.edit('Build', () => { a = doc.addAtom(0, 0, 6).id; doc.addBond(a, doc.addAtom(20, 0, 6).id, 1); });
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay);
    const d = document.createElement('dialog');
    document.body.append(host, d);
    const ed = new Editor(doc, new Renderer(scene, overlay), host);
    made = ed;
    const ran: string[] = [];
    ed.runCommand = (c: string) => { ran.push(c); return true; };
    ed.setTool('select');
    ed.selectThese({ atoms: new Set([a]), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });
    return { doc, d, ran };
  }
  it('do nothing to the drawing behind a window that blocks the page, though nothing in the window has the focus', () => {
    const { doc, d, ran } = drawing();
    d.showModal();
    press({ key: 'Delete' }, document.body);
    press({ key: 'z', code: 'KeyZ', ctrlKey: true }, document.body);
    expect(doc.atoms.size).toBe(2);
    expect(ran).toEqual([]);
    // closed: the keys work again
    d.close();
    press({ key: 'z', code: 'KeyZ', ctrlKey: true }, document.body);
    expect(ran).toEqual(['undo']);
    press({ key: 'Delete' }, document.body);
    expect(doc.atoms.size).toBeLessThan(2);
  });
  it('still reach the drawing beside a window that does not block the page', () => {
    const { d, ran } = drawing();
    d.show();
    press({ key: 'z', code: 'KeyZ', ctrlKey: true }, document.body);
    expect(ran).toEqual(['undo']);
  });
  it('are told apart by where they were pressed', () => {
    document.body.innerHTML = '<button id="page"></button><div class="menu"><button id="menu"></button></div><dialog id="d"><dialog id="in"><button id="field"></button></dialog></dialog>';
    const at = (id: string | null, f: (e: Event) => boolean) => {
      let r = false;
      const see = (e: Event) => { r = f(e); };
      window.addEventListener('keydown', see);
      press({ key: 'a' }, id ? document.getElementById(id)! : document.body);
      window.removeEventListener('keydown', see);
      return r;
    };
    expect(at('page', (e) => keyNotForPage(e))).toBe(false);
    expect(at('menu', (e) => keyNotForPage(e))).toBe(false);
    expect(at('menu', (e) => keyNotForPage(e, '.menu'))).toBe(true);
    (document.getElementById('d') as HTMLDialogElement).showModal();
    // (a settings window shown inside the Settings window's pages)
    (document.getElementById('in') as HTMLDialogElement).show();
    expect(at('field', (e) => keyBehindWindow(e))).toBe(false);
    expect(at('field', (e) => keyNotForPage(e))).toBe(true);
    expect(at('page', (e) => keyBehindWindow(e))).toBe(true);
    expect(at(null, (e) => keyNotForPage(e))).toBe(true);
  });
  it('don’t reload, print or save the page itself, and other keys keep what the browser does with them', () => {
    const d = document.createElement('dialog');
    document.body.append(d);
    const held = (init: KeyboardEventInit, target: Element = document.body) => {
      window.addEventListener('keydown', holdPageKeys, { once: true });
      return press(init, target).defaultPrevented;
    };
    const keys: KeyboardEventInit[] = [{ key: 'F5' }, { key: 'F5', ctrlKey: true }, { key: 'r', ctrlKey: true }, { key: 'R', ctrlKey: true, shiftKey: true }, { key: 'r', metaKey: true }, { key: 'p', ctrlKey: true }, { key: 's', ctrlKey: true }, { key: 'ы', code: 'KeyS', ctrlKey: true }];
    expect(keys.map((k) => held(k))).toEqual(keys.map(() => false));
    d.showModal();
    expect(keys.map((k) => held(k))).toEqual(keys.map(() => true));
    // (Ctrl+C copies what is selected in the window; a key in the window is the window's)
    expect([{ key: 'c', ctrlKey: true }, { key: 'r' }, { key: 'Tab' }, { key: 'F6' }].map((k) => held(k))).toEqual([false, false, false, false]);
    expect(held({ key: 's', ctrlKey: true }, d)).toBe(false);
  });
});

describe('Esc with a window open over a menu, a pane or a slide show', () => {
  /** A modal window with a button in it that has the focus. */
  function over(): { d: HTMLDialogElement; b: HTMLButtonElement } {
    const d = document.createElement('dialog');
    const b = document.createElement('button');
    d.append(b);
    document.body.append(d);
    d.showModal();
    b.focus();
    return { d, b };
  }
  const timers = () => new Promise((r) => setTimeout(r, 0));

  it('goes to the window, wherever in it the focus is, unless the window holds the menu', () => {
    const menu = document.createElement('div');
    document.body.append(menu);
    const asked = (target: Element) => {
      let r = false;
      window.addEventListener('keydown', (e) => { r = keyForWindowOver(e, menu); }, { once: true });
      press({ key: 'Escape' }, target);
      return r;
    };
    expect(asked(document.body)).toBe(false);
    const { d, b } = over();
    expect([asked(document.body), asked(b)]).toEqual([true, true]);
    d.append(menu);
    expect([asked(document.body), asked(b)]).toEqual([false, false]);
    // a question asked over that window, inside it on the page or after it
    const q = document.createElement('dialog');
    // (the focus fallen to the page while it is open counts as the window on top's)
    for (const at of [d, document.body]) { at.append(q); q.showModal(); expect([asked(q), asked(document.body)]).toEqual([true, true]); q.close(); }
  });
  it('leaves a new file’s template window open, and closes it once the window over it has gone', async () => {
    const w = showTemplateWindow({ mode: 'sheet', title: 'New Spreadsheet', categories: [{ id: 'a', name: 'A', cards: () => [] }] });
    const { d, b } = over();
    for (const at of [document.body, b]) expect(press({ key: 'Escape' }, at).defaultPrevented).toBe(false);
    expect(document.querySelector('.template-window')).not.toBeNull();
    d.close();
    press({ key: 'Escape' }, document.body);
    expect(document.querySelector('.template-window')).toBeNull();
    expect(await w.closed).toBe(false);
  });
  it('leaves menus open under the window, and still closes one opened in it', async () => {
    showContextMenu(0, 0, [{ cmd: 'copy', label: 'Copy' }], { run: noop });
    popupMenu(0, 0, [['One', noop]]);
    await timers();
    const { d, b } = over();
    expect(press({ key: 'Escape' }, b).defaultPrevented).toBe(false);
    expect(document.querySelectorAll('.context-menu, .popup-menu').length).toBe(2);
    d.append(document.querySelector('.context-menu')!);
    expect(press({ key: 'Escape' }, document.body).defaultPrevented).toBe(true);
    expect(document.querySelector('.context-menu')).toBeNull();
    d.close();
    press({ key: 'Escape' }, document.body);
    expect(document.querySelector('.popup-menu')).toBeNull();
    closeContextMenu();
  });
  it('leaves the slide show running, in both its windows, and its other keys alone', () => {
    for (const show of [new Presenter(), new PresenterView()] as unknown as { root: HTMLElement | null; stop(): void; next(): void; keyHandler(e: KeyboardEvent): void }[]) {
      show.root = document.createElement('div');
      document.body.append(show.root);
      const stop = vi.spyOn(show, 'stop').mockImplementation(noop), next = vi.spyOn(show, 'next').mockImplementation(noop);
      window.addEventListener('keydown', show.keyHandler, true);
      const { d, b } = over();
      for (const key of ['Escape', 'Enter', ' ', 'ArrowRight']) for (const at of [b, document.body]) expect(press({ key }, at).defaultPrevented, key).toBe(false);
      expect(stop).not.toHaveBeenCalled();
      expect(next).not.toHaveBeenCalled();
      d.close();
      press({ key: 'ArrowRight' }, document.body);
      press({ key: 'Escape' }, document.body);
      expect([next.mock.calls.length, stop.mock.calls.length]).toEqual([1, 1]);
      window.removeEventListener('keydown', show.keyHandler, true);
      show.root = null;
    }
  });
});

describe('Customize the Ribbon', () => {
  it('Ctrl+Shift+Z takes nothing back', () => {
    const back = vi.spyOn(RibbonEditor.prototype as unknown as { takeBack(): void }, 'takeBack').mockImplementation(noop);
    const ed = new RibbonEditor({} as never) as unknown as { build(): void };
    ed.build();
    const at = document.querySelector('dialog.rbe [data-act=done]')!;
    press({ key: 'Z', ctrlKey: true, shiftKey: true }, at);
    press({ key: 'z', ctrlKey: true, altKey: true }, at);
    expect(back).not.toHaveBeenCalled();
    press({ key: 'z', ctrlKey: true }, at);
    expect(back).toHaveBeenCalledTimes(1);
  });
});

describe('Customize Toolboxes', () => {
  function setUp(cells: (string | null)[] = ['cmd:a', 'cmd:b', null, null], own = false) {
    let st = defaultToolboxes();
    let id = 'custom';
    if (own) { const made = withNewBox(st, 'Toolbox 1', undefined, 'own-1'); st = made.state; id = made.id; }
    st = withGrid(st, id, { cols: 2, rows: cells.length / 2, cells });
    const items = 'abcd'.split('').map((c) => ({ key: `cmd:${c}`, label: c.toUpperCase() }));
    const ed = new ToolboxEditor({
      get: () => st, set: (s) => { st = s; }, catalogue: () => [{ name: 'Commands', items }], describe: (key) => ({ key, label: key.slice(4).toUpperCase() }),
      title: () => 'Custom Toolbox', given: () => [], newPlace: () => ({ x: 0, y: 0 }),
      palette: (n) => { const f = st.ownFlyouts?.find((x) => x.id === n); return f ? { title: f.title } : null; },
      flyGrid: (n) => st.flyGrids?.[n] ?? { cols: 3, rows: 1, cells: [null, null, null] },
    });
    ed.open(id);
    const d = document.querySelector<HTMLDialogElement>('dialog.tbe')!;
    return { d, state: () => st, put: (s: ToolboxState) => { st = s; }, open: () => ed.open(id), grid: () => st.grids![id].cells, id };
  }
  const row = (key: string) => [...document.querySelectorAll<HTMLElement>('.tbe-row')].find((r) => r.dataset.key === key)!;
  const plus = (key: string) => row(key).querySelector<HTMLButtonElement>('.tbe-add')!;

  it('Ctrl+Z after a click on + takes back that change', () => {
    const { d, grid } = setUp();
    plus('cmd:c').focus();
    plus('cmd:c').click();
    expect(grid()).toEqual(['cmd:a', 'cmd:b', 'cmd:c', null]);
    expect(document.activeElement).toBe(row('cmd:c'));
    press({ key: 'z', ctrlKey: true });
    expect(grid()).toEqual(['cmd:a', 'cmd:b', null, null]);
    // (Undo has nothing more to take back: its button, off now, doesn't hold the focus)
    expect(d.contains(document.activeElement)).toBe(true);
  });
  it('keeps the focus in the window after a drag, a line between rows, a group folded and a toolbox deleted', () => {
    const { d, grid } = setUp(['cmd:a', 'cmd:b', null, null], true);
    d.querySelector<HTMLElement>('.tbe-cell[data-i="0"]')!.focus();
    const at = d.querySelector<HTMLElement>('.tbe-cell[data-i="3"]')!;
    document.elementFromPoint = () => at;
    const board = d.querySelector('.tbe-board')!;
    board.getBoundingClientRect = () => ({ left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, x: 0, y: 0 }) as DOMRect;
    const mouse = (type: string, x: number) => new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: x });
    d.querySelector('.tbe-cell[data-i="0"]')!.dispatchEvent(mouse('pointerdown', 5));
    window.dispatchEvent(mouse('pointermove', 60));
    window.dispatchEvent(mouse('pointerup', 60));
    expect(grid()).toEqual([null, 'cmd:b', null, 'cmd:a']);
    expect((document.activeElement as HTMLElement).dataset.i).toBe('3');
    const rule = () => d.querySelector<HTMLButtonElement>('.tbe-rule[data-r="1"]')!;
    rule().focus();
    rule().click();
    expect(rule().getAttribute('aria-pressed')).toBe('true');
    expect(document.activeElement).toBe(rule());
    const group = () => d.querySelector<HTMLButtonElement>('.tbe-group')!;
    group().focus();
    group().click();
    expect(document.activeElement).toBe(group());
    const del = d.querySelector<HTMLButtonElement>('[data-act=delete]')!;
    del.focus();
    del.click();
    expect(d.contains(document.activeElement)).toBe(true);
    expect((document.activeElement as HTMLElement).matches(':disabled')).toBe(false);
  });
  it('takes the focus itself when nothing had it, so a letter pressed next doesn’t go to another toolbox', () => {
    const { d, grid } = setUp();
    // (Safari and the Mac app don't focus a button that is clicked)
    (document.activeElement as HTMLElement).blur();
    plus('cmd:c').click();
    expect(document.activeElement).toBe(d);
    press({ key: 'z', ctrlKey: true });
    expect(grid()).toEqual(['cmd:a', 'cmd:b', null, null]);
  });
  it('Ctrl+Shift+Z takes nothing back', () => {
    const { grid } = setUp();
    plus('cmd:c').click();
    plus('cmd:d').click();
    row('cmd:a').focus();
    press({ key: 'Z', ctrlKey: true, shiftKey: true });
    press({ key: 'z', ctrlKey: true, altKey: true });
    expect(grid()).toEqual(['cmd:a', 'cmd:b', 'cmd:c', 'cmd:d']);
    press({ key: 'z', ctrlKey: true });
    expect(grid()).toEqual(['cmd:a', 'cmd:b', 'cmd:c', null]);
  });
  it('keeps the button being pressed when a toolbox name or a grid size typed is taken', () => {
    const { d, state } = setUp(undefined, true);
    const pressed = plus('cmd:c'), cell = d.querySelector('.tbe-cell')!;
    const name = d.querySelector<HTMLInputElement>('.tbe-name input')!;
    name.value = 'Workup';
    name.dispatchEvent(new Event('change'));
    expect(state().own?.[0].title).toBe('Workup');
    expect(d.querySelector('.tbe-pick select')!.textContent).toContain('Workup');
    expect(pressed.isConnected && cell.isConnected).toBe(true);
    const cols = d.querySelector<HTMLInputElement>('[data-act=cols]')!;
    cols.value = '3';
    cols.dispatchEvent(new Event('change'));
    expect(state().grids!['own-1'].cols).toBe(3);
    expect(pressed.isConnected).toBe(true);
    pressed.click();
    expect(state().grids!['own-1'].cells).toContain('cmd:c');
  });
  /** The window at a fly-out of your own named "Mine", open to lay out. */
  function flyOut() {
    const s = setUp(['cmd:a', 'pal:fly-a', null, null]);
    let st = withNewFlyout(s.state(), [], undefined, 'fly-a').state;
    st = withFlyoutTitle(st, 'fly-a', 'Mine');
    s.put(withFlyGrid(st, 'fly-a', { cols: 3, rows: 1, cells: ['cmd:b', 'cmd:c', null] }));
    s.open();
    press({ key: 'Enter' }, s.d.querySelector('.tbe-cell[data-i="1"]')!);
    return s;
  }
  it('keeps the fly-out’s own buttons when its name is changed', () => {
    const { d, state } = flyOut();
    const del = byText('.tbe-crumb button', 'Delete Fly-out');
    const name = d.querySelector<HTMLInputElement>('.tbe-crumb input')!;
    name.value = 'Erasers';
    name.dispatchEvent(new Event('change'));
    expect(state().ownFlyouts![0].title).toBe('Erasers');
    expect(del.isConnected).toBe(true);
    del.click();
    expect(state().ownFlyouts).toBeUndefined();
  });
  it('offers to empty a fly-out of your own, and says so', () => {
    const { d, state } = flyOut();
    const reset = d.querySelector<HTMLButtonElement>('[data-act=reset]')!;
    expect(reset.textContent).toBe('Empty This Fly-out');
    reset.click();
    expect(state().flyGrids!['fly-a']).toMatchObject({ cols: 3, rows: 1, cells: [null, null, null] });
    expect(d.querySelector('.tbe-say')!.textContent).toBe('Emptied the fly-out (its grid keeps its size).');
  });
});

describe('the toolboxes’ right-click menu', () => {
  it('a new, unlocked toolbox leaves "Lock All Toolboxes" on offer', () => {
    const st = defaultToolboxes();
    expect(st.locked).toBe(true);
    const made = withNewBox(st, 'Toolbox 1', undefined, 'own-1').state;
    expect(made.locked).toBe(false);
    expect(made.places.main.locked).toBe(true);
    expect(made.places['own-1'].locked).toBe(false);
  });
  it('is right again when the only unlocked toolbox is deleted, hidden or shown, and no toolbox’s own lock changes', () => {
    const made = withNewBox(defaultToolboxes(), 'Toolbox 1', undefined, 'own-1').state;
    expect(withoutBox(made, 'own-1').locked).toBe(true);
    const hidden = withBoxShown(made, 'own-1', false);
    expect(hidden.locked).toBe(true);
    expect(boxLocked(hidden, 'own-1')).toBe(false);
    const shown = withBoxShown(hidden, 'own-1', true);
    expect(shown.locked).toBe(false);
    expect(boxLocked(shown, 'main')).toBe(true);
    // one of the app's, and a box with no lock of its own (it follows the button as it was)
    const st = { ...defaultToolboxes(), locked: false };
    st.places = { ...st.places, main: { ...st.places.main, locked: true }, details: { ...st.places.details, locked: true }, text: { ...st.places.text, shown: true } };
    const gone = withoutBox(st, 'text');
    expect(gone.locked).toBe(true);
    expect(boxLocked(gone, 'guides')).toBe(false);
    // settings saved before, with the button left wrong
    expect(parseToolboxes({ ...made, locked: true }).locked).toBe(false);
  });
  it('is right again after the toolbox’s × and View ▸ Toolboxes', () => {
    document.body.innerHTML = '<div id="work"></div>' + ['left', 'right', 'top', 'bottom'].map((x) => `<div id="dock-${x}"></div>`).join('');
    let st = withNewBox(defaultToolboxes(), 'Toolbox 1', undefined, 'own-1').state;
    const boxes = new Toolboxes(() => st.own!.map((b) => ({ id: b.id, title: b.title, build: noop })),
      { get: () => st, set: (s) => { st = s; }, work: () => document.getElementById('work')!, customize: noop });
    boxes.render();
    document.querySelector<HTMLButtonElement>('.toolbox .tb-close')!.click();
    expect(st.locked).toBe(true);
    boxes.toggle('own-1', true);
    expect(st.locked).toBe(false);
    boxes.toggle('own-1', false);
    boxes.put('own-1', { dock: 'left' });
    expect(st.locked).toBe(false);
  });
  it('names a renamed toolbox by its new name', () => {
    document.body.innerHTML = '<div id="work"></div>' + ['left', 'right', 'top', 'bottom'].map((x) => `<div id="dock-${x}"></div>`).join('');
    let st = withNewBox(defaultToolboxes(), 'Toolbox 1', undefined, 'own-1').state;
    const boxes = new Toolboxes(() => st.own!.map((b) => ({ id: b.id, title: b.title, build: noop })),
      { get: () => st, set: (s) => { st = s; }, work: () => document.getElementById('work')!, customize: noop });
    boxes.render();
    st = withTitle(st, 'own-1', 'Workup');
    boxes.render();
    document.querySelector('.toolbox .tb-head')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    const menu = document.querySelector('.context-menu')!.textContent!;
    expect(menu).toContain('Lock Workup');
    expect(menu).toContain('Hide Workup');
    expect(menu).not.toContain('Toolbox 1');
  });
});

describe('Typing and Proofing', () => {
  function open(platform = 'Win32') {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);
    const prefs = { chemistry: true, spelling: true, dictionary: [], replacements: [['a1', 'A'], ['b1', 'B'], ['c1', 'C']] } as unknown as TypingPrefs;
    const o = { get: () => false, set: noop };
    new TypingDialog({ get: () => prefs, set: (v) => Object.assign(prefs, v), location: async () => '', extras: { enterFinishes: o, supR: o, supRText: o } }).open();
    return { prefs, d: document.querySelector<HTMLDialogElement>('dialog.typing-dialog')! };
  }
  it('removing a replacement moves the focus to the next row, the one before, then Add', () => {
    const { prefs, d } = open();
    const xs = () => [...d.querySelectorAll<HTMLButtonElement>('.ty-table tbody button')];
    xs()[1].focus();
    xs()[1].click();
    expect(prefs.replacements).toEqual([['a1', 'A'], ['c1', 'C']]);
    expect(document.activeElement).toBe(xs()[1]);
    xs()[1].click();
    expect(document.activeElement).toBe(xs()[0]);
    xs()[0].click();
    expect(document.activeElement).toBe(d.querySelector('[data-act=add]'));
  });
  it('names the Cmd key on a Mac, and Ctrl elsewhere', () => {
    const { d } = open('MacIntel');
    expect(d.innerHTML).toContain('<kbd>Cmd+click</kbd>');
    expect(d.innerHTML).not.toContain('Ctrl');
    document.body.replaceChildren();
    const win = open().d;
    expect(win.innerHTML).toContain('<kbd>Ctrl+click</kbd>');
    expect(win.innerHTML).not.toContain('Cmd');
  });
});

describe('Inspect Element', () => {
  it('keeps the arrow keys from sliders and option buttons, not from text boxes', () => {
    document.body.innerHTML = '<input type="range"><input type="radio"><input type="checkbox"><input type="text"><input type="number"><textarea></textarea>';
    const ins = new UiInspector({ copy: noop } as never);
    ins.start();
    const blocked = [...document.querySelectorAll('body > input, body > textarea')].map((el) => {
      const e = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });
      Object.defineProperty(e, 'target', { value: el });
      ins.handleKey(e);
      return e.defaultPrevented;
    });
    ins.stop();
    expect(blocked).toEqual([true, true, true, false, false, false]);
  });
  it('names a check box on Space, as on a click, and leaves it as it was', () => {
    document.body.innerHTML = '<input type="checkbox">';
    const box = document.querySelector('input')!;
    const ins = new UiInspector({ copy: noop } as never);
    ins.start();
    const pin = vi.spyOn(ins, 'pin');
    // (the click a browser makes of Space on a check box, which has no point: no key handler sees it)
    window.addEventListener('click', dispatchFirst, { capture: true, once: true });
    box.click();
    expect(box.checked).toBe(false);
    window.addEventListener('keydown', (e) => ins.handleKey(e), { capture: true, once: true });
    press({ key: ' ' }, box);
    expect(pin).toHaveBeenCalledTimes(2);
    expect(box.checked).toBe(false);
    ins.stop();
  });
});

describe('the window shown while an update restarts the app', () => {
  it('stays when Esc is pressed again and again, and is shown again if it closes', async () => {
    const ui = new UpdateUI({ unkept: () => [], skipped: () => null, skip: noop, channel: () => 'latest', closing: async () => undefined, notInstalled: async () => false, quit: noop });
    const r: Release = { version: '9.9.9', notes: '', async install(_p, closing) { await closing?.(); throw new Error('the installer stopped'); } };
    await (ui as unknown as { install(r: Release, bar: HTMLElement, row: HTMLElement): Promise<void> }).install(r, document.createElement('div'), document.createElement('div'));
    const d = document.querySelector<HTMLDialogElement>('dialog.update-restart')!;
    expect(d.textContent).toContain('Close Chemweave');
    const quit = byText('dialog.update-restart button', 'Close Chemweave');
    expect([press({ key: 'Escape' }, quit), press({ key: 'Escape' }, d)].map((e) => e.defaultPrevented)).toEqual([true, true]);
    expect(press({ key: 'Enter' }, quit).defaultPrevented).toBe(false);
    d.close();
    expect(d.open).toBe(true);
  });
});

describe('an assistant naming a tab', () => {
  const tab = (index: number, name: string, front = false): LiveTab => ({ index, name, kind: 'SI Project', front, unsaved: false } as LiveTab);
  it('of two SI Projects with one name, means the one in front', () => {
    const tabs = [tab(1, 'SI.chemsi'), tab(2, 'SI.chemsi', true)];
    expect(siTabProblem('SI.chemsi', tabs)).toBeNull();
    expect(siTabProblem('si.CHEMSI', tabs)).toBeNull();
    expect(siTabProblem(1, tabs)).toMatch(/not the tab in front/);
  });
  it('a name in the same letter case comes before the one in front', () => {
    const tabs = [tab(1, 'SI.chemsi'), tab(2, 'si.chemsi', true)];
    expect(tabNamed('SI.chemsi', tabs, tabs[1])).toBe(tabs[0]);
    expect(tabNamed('Si.chemsi', tabs, tabs[1])).toBe(tabs[1]);
    expect(tabNamed('Other', tabs, tabs[1])).toBeUndefined();
  });
  it('spaces round the name don’t matter, and no name at all is the one in front', () => {
    const tabs = [tab(1, 'SI.chemsi'), tab(2, 'Notes ', true)];
    expect(tabNamed(' SI.chemsi ', tabs, tabs[1])).toBe(tabs[0]);
    expect(tabNamed('notes', tabs, tabs[1])).toBe(tabs[1]);
    expect(tabNamed('  ', tabs, tabs[1])).toBe(tabs[1]);
  });
});
