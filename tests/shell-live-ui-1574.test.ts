// @vitest-environment jsdom
// The program's shell as seen in a real browser (coordinators #1574): Settings, menus, floating
// toolboxes, windows beside the work, the split screen's tabs, and the style rules behind them.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SettingsWindow } from '../src/ui/settings-window';
import { ask } from '../src/ui/ask';
import { popupMenu } from '../src/ui/popup-menu';
import { windowOpened } from '../src/ui/window-open';
import { addCloseX } from '../src/ui/window-x';
import { KnowledgeBaseWindow } from '../src/ui/knowledge-base';
import { Toolboxes, defaultToolboxes, withoutAuto } from '../src/ui/toolboxes';
import { tabMark } from '../src/ui/split-screen';
import { ribbonContextMenu } from '../src/ui/ribbon-custom';
import { closeContextMenu, leaveOutWebviewMenu } from '../src/ui/context-menu';
import { CommandSearch } from '../src/ui/command-search';
import { editDrawingStyle } from '../src/ui/style-dialog';
import { ACS_1996 } from '../src/style';

beforeAll(() => {
  const p = HTMLDialogElement.prototype;
  // (as a browser: show() gives the keys to the window's first box, and scrolls what holds it to there)
  p.show = function () {
    this.open = true;
    const first = this.querySelector<HTMLElement>('input, select, textarea, button, [tabindex]');
    first?.focus();
    if (first) for (let e = this.parentElement; e; e = e.parentElement) if (e.classList.contains('sw-pane')) e.scrollTop = 400;
  };
  p.showModal = function () { this.open = true; };
  p.close = function () { this.open = false; this.dispatchEvent(new Event('close')); };
  HTMLElement.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => document.body.replaceChildren());
afterEach(() => { document.head.querySelectorAll('style').forEach((s) => s.remove()); });

const frames = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

describe('Settings', () => {
  type Page = ConstructorParameters<typeof SettingsWindow>[0][number];
  const page = (id: string, title: string, words: string): Page => ({ id, title, words, open: () => ask(title, [{ name: id, label: title, value: '' }]).then(() => {}) });
  const settings = async (more: Page[] = []) => {
    const sw = new SettingsWindow([page('general', 'General', 'startup'), page('online', 'Online', 'pubchem'), ...more]);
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
    expect(document.activeElement).toBe(name);
    expect(win.querySelector('.sw-pane')!.scrollTop).toBe(0);
    await sw.close();
  });

  const type = async (search: HTMLInputElement, v: string) => { search.focus(); search.value = v; search.dispatchEvent(new Event('input', { bubbles: true })); await frames(); };
  const enter = (search: HTMLInputElement) => search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

  it('leaves the keys in Find a setting when Drawing Style opens, whose first box is the list of styles', async () => {
    const { sw, win, search } = await settings([{ id: 'style', title: 'Drawing Style', words: 'bond', open: () => editDrawingStyle({ current: ACS_1996, own: [], kindPlural: 'drawings', where: 'this drawing', isDefault: false, hasStructures: false }).then(() => {}) }]);
    await type(search, 'drawing');
    expect(win.querySelector('dialog.embedded select')).not.toBeNull();
    expect(document.activeElement).toBe(search);
    enter(search);
    expect(document.activeElement!.closest('dialog.embedded')).not.toBeNull();
    await sw.close();
  });

  it('Enter stays in the search when changes on the page are kept (Keep Editing)', async () => {
    const { win, search } = await settings();
    const box = win.querySelector<HTMLInputElement>('dialog.embedded input')!;
    box.value = 'changed';
    await type(search, 'pubchem');
    const focused = vi.spyOn(box, 'focus');
    enter(search);
    await frames();
    win.querySelector<HTMLButtonElement>('.sw-unapplied [data-a="stay"]')!.click();
    await frames();
    expect(focused).not.toHaveBeenCalled();
    expect(box.isConnected).toBe(true);
  });

  it('Enter goes to a page that takes a while to open once it is there, unless typing went on', async () => {
    let go = () => {};
    const slow: Page = { id: 'slow', title: 'Slow', words: 'later', open: async () => { await new Promise<void>((r) => { go = r; }); await ask('Slow', [{ name: 's', label: 'S', value: '' }]); } };
    const { sw, win, search } = await settings([slow]);
    await type(search, 'later');
    enter(search);
    await frames();
    expect(document.activeElement).toBe(search);
    go();
    await frames();
    expect(document.activeElement).toBe(win.querySelector('dialog.embedded input'));
    win.querySelector<HTMLButtonElement>('.sw-list [data-page="slow"]')!.click();
    await type(search, 'pubchem');
    await type(search, 'later');
    enter(search);
    await type(search, 'late');
    go();
    await frames();
    expect(document.activeElement).toBe(search);
    await sw.close();
  });

  it('a page that fails to open at once leaves no unhandled error behind', async () => {
    const bad: Page = { id: 'bad', title: 'Bad', words: 'broken', open: () => { throw new Error('no page'); } };
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const { sw, search } = await settings([bad]);
    await type(search, 'broken');
    enter(search);
    await frames();
    await new Promise((r) => setTimeout(r, 0));
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(search);
    await sw.close();
  });
});

describe('a menu with a checked item', () => {
  it('shows the tick beside the words, not in them, so every line starts in the same place', () => {
    // (a list of the person's own words keeps a tick in them)
    const own = popupMenu(0, 0, [['✓ Sample', () => {}]], { asTyped: true }).querySelector('button')!;
    expect([own.textContent, own.getAttribute('role')]).toEqual(['✓ Sample', 'menuitem']);
    const m = popupMenu(0, 0, [['✓ Linear', () => {}], ['Logarithmic', () => {}]]);
    const [on, off] = m.querySelectorAll('button');
    expect(on.textContent).toBe('Linear');
    expect([on.getAttribute('role'), on.getAttribute('aria-checked')]).toEqual(['menuitemcheckbox', 'true']);
    expect([off.textContent, off.getAttribute('role')]).toEqual(['Logarithmic', 'menuitem']);
  });
});

describe('windows open beside the work', () => {
  const win = (cls = '') => { const d = document.createElement('dialog'); d.className = cls; const b = document.createElement('button'); d.append(b); document.body.append(d); d.open = true; return d; };
  const z = (d: HTMLElement) => Number(d.style.zIndex);

  it('go in front as they open or are clicked, under the menus', () => {
    const a = win(), b = win();
    windowOpened(b);
    windowOpened(a); // (opened last, though earlier in the page)
    expect(z(a)).toBeGreaterThan(z(b));
    b.firstElementChild!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(z(b)).toBeGreaterThan(z(a));
    // (the lists of the ribbon are at 60)
    for (let i = 0; i < 40; i++) windowOpened(i % 2 ? a : b);
    expect(Math.max(z(a), z(b))).toBeLessThan(60);
  });

  it('give up their place when closed, so many opened in turn still go in front of each other', () => {
    const many = Array.from({ length: 30 }, () => win());
    const back = win(), kept = win();
    windowOpened(back); windowOpened(kept);
    for (const d of many) { windowOpened(d); expect(z(d)).toBeGreaterThan(z(kept)); d.close(); }
    expect(z(kept)).toBeGreaterThan(z(back));
    const a = win(), b = win();
    windowOpened(a); windowOpened(b);
    expect(z(a)).toBeGreaterThan(z(kept));
    expect(z(b)).toBeGreaterThan(z(a));
    // (more open at once than there are places: the one in front is still alone there)
    const all = Array.from({ length: 30 }, () => win());
    all.forEach((d) => windowOpened(d));
    expect(all.filter((d) => z(d) >= z(all[29]))).toEqual([all[29]]);
    expect(z(all[29])).toBeLessThan(59);
  });

  it('take in the User Guide window, which is not a dialog element', () => {
    const d = win(), guide = document.createElement('div');
    guide.className = 'guide-window';
    document.body.append(guide);
    windowOpened(d); windowOpened(guide);
    expect(z(guide)).toBeGreaterThan(z(d));
    d.firstElementChild!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(z(d)).toBeGreaterThan(z(guide));
  });

  it('leaves a modal window and a page of Settings alone', () => {
    const m = win('is-modal'), p = win('embedded');
    windowOpened(m); windowOpened(p);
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

  it('are placed once, not without end, when a pane covers the place found too, or a corner is their place', () => {
    const f = box('f', 'section', () => rect(700, 100, 200, 80));
    const details = box('details', 'section', () => rect(0, 0, 1000, 700));
    const places: Record<string, unknown> = { arrange: { dock: 'float' } };
    let placed = 0;
    // (as placing does: the toolboxes are drawn again, which looks for covered ones again)
    const self = {
      found: new Set(['arrange']), frames: new Map([['arrange', f], ['details', details]]), hooks: { get: () => ({ places }) },
      workRect: () => rect(0, 0, 1000, 700), sideColumn: () => [], place: () => { if (++placed < 50) priv.clearFound.call(self); },
      findRoom: (id: string) => (Toolboxes.prototype as unknown as { findRoom: (this: unknown, id: string) => void }).findRoom.call(self, id),
    };
    priv.clearFound.call(self);
    expect(placed).toBe(1);
    // (and looked for again the next time)
    priv.clearFound.call(self);
    expect(placed).toBe(2);
    places.arrange = { dock: 'float', corner: 'right' };
    priv.clearFound.call(self);
    expect(placed).toBe(2);
  });

  it('look for free space above the other side of a split screen when it is below the drawing', () => {
    const work = box('main', 'main', () => rect(0, 100, 700, 540));
    let other = rect(0, 345, 700, 295);
    box('split-pane', 'section', () => other);
    const area = () => { const r = priv.workRect.call({ hooks: { work: () => work, get: () => defaultToolboxes() } }); return [r.left, r.top, r.right, r.bottom]; };
    expect(area()).toEqual([0, 100, 700, 345]);
    other = rect(0, 100, 700, 245);
    expect(area()).toEqual([0, 345, 700, 640]);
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
  // the real handlers: the ribbon's, and in the desktop app the one that keeps the webview's own menu away
  for (const app of ['web version', 'desktop app'] as const) {
    it(`shows the ribbon's menu on a tab or a group's name, and leaves a file tab and the Quick Access Toolbar theirs (${app})`, () => {
      const outer = document.createElement('div');
      document.body.append(outer);
      if (app === 'desktop app') leaveOutWebviewMenu(outer as unknown as Window);
      outer.innerHTML = '<div class="ribbon"><div class="rb-tabs"><button role="tab">Home</button><div class="quick-bar"><button data-qa="save"></button></div><div class="tab-strip"><div class="tab"><span></span></div></div></div><div class="rb-label">Font</div></div>';
      const ran: string[] = [];
      ribbonContextMenu(outer.querySelector('.ribbon')!, { collapsed: () => false, key: () => undefined, customize: () => ran.push('customize'), run: (c) => ran.push(c) });
      const menu = (sel: string) => {
        closeContextMenu();
        outer.querySelector(sel)!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
        return [...document.querySelectorAll<HTMLButtonElement>('.context-menu button')];
      };
      expect(menu('.tab span')).toEqual([]);
      expect(menu('[data-qa]')).toEqual([]);
      expect(menu('.rb-label')).toHaveLength(2);
      const items = menu('[role=tab]');
      expect(items.map((b) => b.textContent)).toEqual(['Customize the Ribbon…', 'Collapse the Ribbon']);
      items[0].click();
      menu('[role=tab]')[1].click();
      expect(ran).toEqual(['customize', 'collapse-ribbon']);
    });
  }
});

describe('Search Commands', () => {
  it('shows the tick of a command that is on before the names, not in them', () => {
    new CommandSearch(() => [
      { id: 'a', label: 'Rulers', place: 'View', checked: true, run: () => {} },
      { id: 'b', label: 'Gridlines', place: 'View', checked: false, run: () => {} },
      { id: 'c', label: 'Copy', place: 'Edit', run: () => {} },
    ] as never).open();
    const rows = [...document.querySelectorAll('dialog.command-search li')];
    expect(rows.map((l) => l.querySelector('.cs-name')!.textContent)).toEqual(['Rulers', 'Gridlines', 'Copy']);
    expect(rows.map((l) => l.getAttribute('aria-checked'))).toEqual(['true', 'false', null]);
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

  it('keeps the ribbon over the windows beside the work, and the menus and pop-ups over both', () => {
    sheet('<div class="ribbon tabbed"><div class="rb-panel" id="list"><div class="rb-fly-menu"></div></div></div><div class="ribbon rb-peek"><div class="rb-panel" id="peek"></div></div>'
      + ['context-menu', 'colour-pop', 'shape-pop', 'cr-pop', 'hl-menu', 'si-mention-menu', 'menu sub', 'menu popup-menu'].map((c) => `<div class="${c}" data-pop></div>`).join('') + '<div class="menu" id="menu"></div><div class="sh-object-text"></div>');
    document.body.className = 'ribbon-collapsed';
    // (the windows take 45 to 58: src/ui/window-order.ts)
    for (const s of ['#list', '#peek', '#menu']) expect([s, style(s).zIndex]).toEqual([s, '59']);
    for (const p of document.querySelectorAll('[data-pop]')) expect([p.className, Number(getComputedStyle(p).zIndex) > 59]).toEqual([p.className, true]);
    expect(Number(style('.sh-object-text').zIndex)).toBeLessThan(45);
    document.body.className = '';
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
