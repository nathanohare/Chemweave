// @vitest-environment jsdom
// The program's shell as seen in a real browser (coordinators #1574): Settings, menus, floating
// toolboxes, windows beside the work, the split screen's tabs, and the style rules behind them.
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SettingsWindow } from '../src/ui/settings-window';
import { ask } from '../src/ui/ask';
import { popupMenu } from '../src/ui/popup-menu';
import { bringToFront, watchWindowOrder } from '../src/ui/window-order';
import { windowOpened } from '../src/ui/window-open';
import { addCloseX } from '../src/ui/window-x';
import { KnowledgeBaseWindow } from '../src/ui/knowledge-base';
import { Toolboxes, defaultToolboxes, withoutAuto } from '../src/ui/toolboxes';
import { tabMark } from '../src/ui/split-screen';
import { ribbonMenuWanted } from '../src/ui/ribbon-custom';

beforeAll(() => {
  const p = HTMLDialogElement.prototype;
  p.show = function () { this.open = true; };
  p.showModal = function () { this.open = true; };
  p.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };
  HTMLElement.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => document.body.replaceChildren());
afterEach(() => { document.head.querySelectorAll('style').forEach((s) => s.remove()); });

const frames = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

describe('Settings', () => {
  const settings = async () => {
    const page = (id: string, title: string, words: string) => ({ id, title, words, open: () => ask(title, [{ name: id, label: title, value: '' }]).then(() => {}) });
    const sw = new SettingsWindow([page('general', 'General', 'startup'), page('online', 'Online', 'pubchem')]);
    sw.open('general');
    await frames();
    const win = document.querySelector<HTMLDialogElement>('dialog.settings-window')!;
    return { sw, win, search: win.querySelector<HTMLInputElement>('.sw-search')! };
  };

  it('keeps the keys in Find a setting while pages open under it, until Enter', async () => {
    const { sw, win, search } = await settings();
    search.focus();
    for (const typed of ['p', 'pu', 'pub']) {
      search.value = typed;
      search.dispatchEvent(new Event('input', { bubbles: true }));
      await frames();
      expect(document.activeElement).toBe(search);
    }
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await frames();
    expect(win.querySelector('.sw-list [data-page="online"]')).not.toBeNull();
    expect(document.activeElement).not.toBe(search);
    expect(document.activeElement!.closest('dialog.embedded')).not.toBeNull();
    await sw.close();
  });

  it('opens a page without putting the keys in its first box, which scrolled the page down to it', async () => {
    const { sw, win } = await settings();
    const name = win.querySelector<HTMLButtonElement>('.sw-list button[data-page="online"]')!;
    name.focus();
    const taken: Element[] = [];
    win.addEventListener('focusin', (e) => { if ((e.target as Element).matches('dialog.embedded input')) taken.push(e.target as Element); });
    name.click();
    await frames();
    expect(win.querySelector('dialog.embedded input')).not.toBeNull();
    expect(taken).toEqual([]);
    await sw.close();
  });
});

describe('a menu with a checked item', () => {
  it('shows the tick beside the words, not in them, so every line starts in the same place', () => {
    const m = popupMenu(0, 0, [['✓ Linear', () => {}], ['Logarithmic', () => {}]]);
    const [on, off] = m.querySelectorAll('button');
    expect(on.textContent).toBe('Linear');
    expect([on.getAttribute('role'), on.getAttribute('aria-checked')]).toEqual(['menuitemcheckbox', 'true']);
    expect([off.textContent, off.getAttribute('role')]).toEqual(['Logarithmic', 'menuitem']);
  });
});

describe('windows open beside the work', () => {
  const win = (cls = '') => { const d = document.createElement('dialog'); d.className = cls; const b = document.createElement('button'); d.append(b); document.body.append(d); return d; };
  const z = (d: HTMLElement) => Number(d.style.zIndex);

  it('go in front as they open or are clicked, under the menus', () => {
    watchWindowOrder();
    const a = win(), b = win();
    windowOpened(b);
    windowOpened(a); // (opened last, though earlier in the page)
    expect(z(a)).toBeGreaterThan(z(b));
    b.firstElementChild!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(z(b)).toBeGreaterThan(z(a));
    // (the lists of the ribbon are at 60)
    for (let i = 0; i < 40; i++) bringToFront(i % 2 ? a : b);
    expect(Math.max(z(a), z(b))).toBeLessThan(60);
  });

  it('leaves a modal window and a page of Settings alone', () => {
    const m = win('is-modal'), p = win('embedded');
    bringToFront(m); bringToFront(p);
    expect([m.style.zIndex, p.style.zIndex]).toEqual(['', '']);
  });

  it('close with Esc after a click that takes away the button clicked', () => {
    const d = win();
    let closed = 0;
    addCloseX(d, d, () => { closed++; });
    d.open = true;
    const b = d.querySelector('button')!;
    b.addEventListener('click', () => b.remove());
    b.focus();
    b.click();
    expect(document.activeElement).toBe(d);
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(closed).toBe(1);
  });

  it('keeps the keys on the table picked in the Knowledge Base', async () => {
    const kb = new KnowledgeBaseWindow({
      flash: () => {}, canonical: async () => null, readImported: async () => null, writeImported: async () => {},
      pickTable: async () => null, copyText: async () => {}, openUrl: () => {},
    });
    await kb.open();
    const tab = [...document.querySelectorAll<HTMLButtonElement>('.kb-window .kb-tab:not(.on)')][0];
    const name = tab.firstElementChild!.textContent;
    tab.focus();
    tab.click();
    expect(document.activeElement!.matches('.kb-tab.on')).toBe(true);
    expect(document.activeElement!.firstElementChild!.textContent).toBe(name);
  });
});

describe('floating toolboxes', () => {
  const rect = (left: number, top: number, w: number, h: number) => ({ left, top, right: left + w, bottom: top + h, width: w, height: h, x: left, y: top, toJSON() {} }) as DOMRect;
  const box = (id: string, tag: string, r: () => DOMRect): HTMLElement => {
    const e = document.createElement(tag);
    e.id = id;
    e.getBoundingClientRect = r;
    Object.defineProperty(e, 'offsetWidth', { get: () => r().width });
    Object.defineProperty(e, 'offsetHeight', { get: () => r().height });
    document.body.append(e);
    return e;
  };
  const priv = Toolboxes.prototype as unknown as Record<'clearFound' | 'workRect', (this: unknown, f?: HTMLElement) => DOMRect>;

  it('are saved as put away when they came out only for the selection', () => {
    const d = defaultToolboxes();
    const st = { ...d, places: { ...d.places, colours: { ...d.places.colours, shown: true }, structure: { ...d.places.structure, shown: true } } };
    const kept = withoutAuto(st, ['colours']);
    expect([kept.places.colours.shown, kept.places.structure.shown]).toEqual([false, true]);
    expect(st.places.colours.shown).toBe(true);
  });

  it('move to a new free place when the Side Panel or the Chart Data pane comes up over them, unless moved by hand', () => {
    const f = box('f', 'section', () => rect(700, 100, 200, 80));
    let side = rect(700, 300, 200, 100), chart = rect(0, 0, 0, 0);
    const details = box('details', 'section', () => side);
    box('chart-pane', 'aside', () => chart);
    const moved: string[] = [];
    const self = { found: new Set(['arrange']), frames: new Map([['arrange', f], ['details', details]]), hooks: { get: () => ({ places: { arrange: { dock: 'float' } } }) }, findRoom: (id: string) => { moved.push(id); } };
    priv.clearFound.call(self);
    expect(moved).toEqual([]);
    side = rect(700, 110, 200, 400);
    priv.clearFound.call(self);
    expect(moved).toEqual(['arrange']);
    side = rect(700, 300, 200, 100);
    chart = rect(650, 90, 300, 600);
    priv.clearFound.call(self);
    expect(moved).toEqual(['arrange', 'arrange']);
    self.found.clear(); // (dragged)
    priv.clearFound.call(self);
    expect(moved).toHaveLength(2);
  });

  it('look for free space on the side of the split screen with the drawing', () => {
    const work = box('main', 'main', () => rect(0, 100, 1000, 600));
    box('split-pane', 'section', () => rect(500, 100, 500, 600));
    const head = document.createElement('section');
    Object.defineProperty(head, 'offsetWidth', { value: 80 });
    document.body.append(head);
    const self = { hooks: { work: () => work, get: () => defaultToolboxes() } };
    const r = priv.workRect.call(self, head);
    expect([r.left, r.right]).toEqual([0, 500]);
    // the canvas is in the split's own pane beside a document or sheet
    const canvas = box('canvas-host', 'div', () => rect(500, 130, 500, 570));
    document.getElementById('split-pane')!.append(canvas);
    const c = priv.workRect.call(self, head);
    expect([c.left, c.right, c.top]).toEqual([500, 1000, 130]);
  });
});

describe('the tabs of a split screen', () => {
  it('highlight the side being worked on and shade the other', () => {
    // a document in front with a live canvas beside it, first in the document, then clicked into the canvas
    const marks = (focus: string) => ['doc', 'canvas', 'third'].map((t) => tabMark(t, focus, 'doc', 'canvas'));
    expect(marks('doc')).toEqual([{ on: true, beside: false }, { on: false, beside: true }, { on: false, beside: false }]);
    expect(marks('canvas')).toEqual([{ on: false, beside: true }, { on: true, beside: false }, { on: false, beside: false }]);
    expect(tabMark('canvas', 'doc', 'doc', null)).toEqual({ on: false, beside: false });
  });
});

describe('a right-click in the row of ribbon tabs', () => {
  it("leaves a file tab its own menu", () => {
    const row = document.createElement('div');
    row.className = 'rb-tabs';
    row.innerHTML = '<button role="tab">Home</button><div class="tab-strip"><div class="tab"></div></div>';
    document.body.append(row);
    row.querySelector('.tab')!.addEventListener('contextmenu', (e) => e.preventDefault());
    const wanted: boolean[] = [];
    row.addEventListener('contextmenu', (e) => wanted.push(ribbonMenuWanted(e)));
    for (const s of ['[role=tab]', '.tab']) row.querySelector(s)!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    expect(wanted).toEqual([true, false]);
  });
});

describe('the style sheet', () => {
  const css = readFileSync(join(__dirname, '../src/app.css'), 'utf8');
  const sheet = (html: string) => {
    const s = document.createElement('style');
    s.textContent = css;
    document.head.append(s);
    document.body.innerHTML = html;
  };
  const style = (sel: string) => getComputedStyle(document.querySelector(sel)!);

  it("lifts the ribbon's panel over the floating toolboxes while a list of it is open", () => {
    sheet('<div class="ribbon tabbed"><div class="rb-panel" id="shut"><div class="rb-fly-menu" hidden></div></div></div><div class="ribbon tabbed"><div class="rb-panel" id="open"><div class="rb-fly-menu"></div></div></div><section class="toolbox floating"></section>');
    const top = Number(style('.toolbox').zIndex);
    expect(top).toBeGreaterThan(0);
    expect(Number(style('#open').zIndex)).toBeGreaterThan(top);
    expect(Number(style('#shut').zIndex)).toBeLessThan(top);
  });

  it('gives a text box of the Style panel the look of a number box', () => {
    sheet('<div class="style-row"><input type="number" id="n"><input type="text" id="t"></div>');
    for (const k of ['width', 'padding', 'border-radius', 'border'] as const) expect(style('#t').getPropertyValue(k)).toBe(style('#n').getPropertyValue(k));
    expect(style('#t').width).toBe('100%');
  });

  it("starts the buttons of a ribbon's column at its left edge, in every ribbon", () => {
    sheet('<div class="ribbon" id="sheet-ribbon"><div class="rb-col"><button id="b">Wrap Text</button></div></div>');
    expect(style('#b').alignSelf).toBe('flex-start');
  });
});
