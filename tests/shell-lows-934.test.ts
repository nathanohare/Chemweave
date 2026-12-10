// @vitest-environment jsdom
//
// Batch 934, the app shell's low-severity fixes (first part): the User Guide's search, the keyboard
// in Keyboard Shortcuts, the color menu in a window opened again, the Paragraph rows, Mode Colors,
// Drawing Style's Delete in Settings, the SI ribbon made after start-up, the Presentation and Design
// format buttons in Customize the Ribbon, drop-downs from a copied button, Find a setting, and Style
// Check over a window.
//
// Every page, ribbon and window here is built in the test. Modules new in this branch, or functions
// new in old modules, are read inside the tests, so the file loads on the code before the fixes.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { STYLE_PRESETS } from '../src/drawing-styles';

const proto = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
proto.showModal = proto.show = function (this: HTMLDialogElement) { this.open = true; };
proto.close = function (this: HTMLDialogElement) { if (!this.open) return; this.open = false; this.dispatchEvent(new Event('close')); };
HTMLElement.prototype.scrollIntoView ??= () => {};
globalThis.requestAnimationFrame ??= ((f: FrameRequestCallback) => setTimeout(() => f(0), 0)) as never;

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const flushFrames = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
/** Show an element as laid out (jsdom lays nothing out). */
const laidOut = (el: HTMLElement) => Object.defineProperty(el, 'offsetParent', { configurable: true, get: () => document.body });

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('User Guide ▸ search', () => {
  it('lists a page once when its title and its opening paragraph both have the words', async () => {
    const { GuideWindow } = await import('../src/ui/guide-window');
    const w = new GuideWindow(() => {}) as unknown as { build(): void; texts: Map<string, string>; titles: Map<string, string>; find(q: string): void; el: HTMLElement };
    w.build();
    w.texts.set('guide/alpha.md', '# Alpha Guide\n\nAn opening paragraph about alpha.\n\n## Beta\n\nMore words.\n');
    w.titles.set('guide/alpha.md', 'Alpha Guide');
    w.find('alpha');
    const hits = [...w.el.querySelectorAll<HTMLAnchorElement>('.gw-hits a')];
    expect(hits.map((a) => a.getAttribute('href'))).toEqual(['#alpha-guide']);
  });

  it('still finds a page by its title alone', async () => {
    const { GuideWindow } = await import('../src/ui/guide-window');
    const w = new GuideWindow(() => {}) as unknown as { build(): void; texts: Map<string, string>; titles: Map<string, string>; find(q: string): void; el: HTMLElement };
    w.build();
    w.texts.set('guide/gamma.md', '# Gamma Notes\n\nNothing else here.\n');
    w.titles.set('guide/gamma.md', 'Gamma Notes');
    w.find('gamma');
    expect([...w.el.querySelectorAll('.gw-hits a')].map((a) => a.getAttribute('href'))).toEqual(['#gamma-notes']);
  });
});

describe('Keyboard Shortcuts ▸ the Shift, Ctrl and Alt keys on the keyboard', () => {
  it('close the chooser for the key picked before, as the toolbar buttons do', async () => {
    const { keyBoard } = await import('../src/ui/key-board');
    const root = keyBoard({ mac: false, bind: () => {} });
    document.body.append(root);
    const key = [...root.querySelectorAll<HTMLButtonElement>('.kb-key[data-chord]')].find((b) => b.dataset.chord === 'a') ?? root.querySelector<HTMLButtonElement>('.kb-key[data-chord]')!;
    key.click();
    expect(root.querySelector('.kb-remap')).not.toBeNull();
    for (const face of ['Shift', 'Ctrl', 'Alt']) {
      root.querySelector<HTMLButtonElement>(`.kb-key[data-chord="${key.dataset.chord}"]`)?.click();
      expect(root.querySelector('.kb-remap'), face).not.toBeNull();
      const cap = [...root.querySelectorAll<HTMLButtonElement>('.kb-modkey')].find((b) => b.textContent?.includes(face))!;
      expect(cap, face).toBeTruthy();
      cap.click();
      expect(root.querySelector('.kb-remap'), face).toBeNull();
      // (the key let go again, for the next one)
      [...root.querySelectorAll<HTMLButtonElement>('.kb-modkey')].find((b) => b.textContent?.includes(face))!.click();
    }
  });
});

describe('Color menus ▸ a window closed with the menu open', () => {
  it('opens the menu again on the first click once the window is opened again', async () => {
    const { usePaletteMenus } = await import('../src/ui/palette-ui');
    usePaletteMenus();
    const d = document.createElement('dialog');
    d.innerHTML = '<label>Fill <input type="color" value="#ff0000"></label>';
    document.body.append(d);
    d.showModal();
    const input = d.querySelector('input')!;
    input.click();
    expect(d.querySelector('.colour-pop')).not.toBeNull();
    // closed from the keyboard: no click anywhere to put the menu away
    d.close();
    d.showModal();
    input.click();
    expect(d.querySelectorAll('.colour-pop').length).toBe(1);
  });
});

describe('Paragraph ▸ a value the paragraph cannot take', () => {
  it('shows the paragraph\'s own value again after Enter instead of keeping 0 or 12px', async () => {
    const { PanelFields, buildParaRows } = await import('../src/ui/para-rows');
    const sec = document.createElement('div');
    document.body.append(sec);
    const kit = new PanelFields(() => {});
    const apply = vi.fn();
    const show = buildParaRows(sec, kit, { para: () => ({ line: 1.5, spaceBefore: 6 }) as never, apply }, { linesId: 'pr-934' });
    show();
    const enter = (key: string, v: string) => {
      const el = kit.fields.get(key) as HTMLInputElement;
      el.focus();
      el.dispatchEvent(new Event('focus'));
      el.value = v;
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      return el;
    };
    const line = enter('p-line', '0');
    expect(apply).not.toHaveBeenCalled();
    expect(line.value).toBe('1.5');
    const before = enter('p-before', '12px');
    expect(apply).not.toHaveBeenCalled();
    expect(before.value).toBe('6');
    // typed again, the same refused value is refused again, and a good one still applies
    expect(enter('p-line', '0').value).toBe('1.5');
    enter('p-line', '2');
    expect(apply).toHaveBeenCalledWith({ line: 2 }, 'spacing');
  });
});

describe('Mode Colors ▸ the "i"', () => {
  it('names all six kinds of file, SI projects too', async () => {
    const { ModeColoursDialog, DEFAULT_MODE_COLOURS } = await import('../src/ui/mode-colours');
    new ModeColoursDialog({ get: () => ({ ...DEFAULT_MODE_COLOURS }), set: () => {} });
    const h = document.querySelector<HTMLElement>('.mode-dialog h2')!;
    const tip = h.dataset.info ?? h.querySelector<HTMLElement>('.info-icon')?.dataset.tip ?? '';
    expect(document.querySelectorAll('.mode-dialog input[type=color]').length).toBe(6);
    expect(tip).toContain('an SI project');
  });
});

describe('Drawing Style ▸ Delete on a custom style not in use', () => {
  it('leaves something for Settings to apply', async () => {
    const { editDrawingStyle } = await import('../src/ui/style-dialog');
    const own = [{ ...STYLE_PRESETS[1].style, name: 'Example Style' }];
    void editDrawingStyle({ current: { ...STYLE_PRESETS[0].style }, own, kindPlural: 'drawings', where: 'this drawing', isDefault: false, hasStructures: false });
    const d = document.querySelector<HTMLDialogElement>('dialog.style-dialog')!;
    expect(d.querySelector('[data-unapplied]')).toBeNull();
    const pick = d.querySelector<HTMLSelectElement>('select')!;
    pick.value = 'own:Example Style';
    pick.dispatchEvent(new Event('change', { bubbles: true }));
    const del = [...d.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Delete')!;
    del.click();
    expect(d.querySelector('[data-unapplied]')).not.toBeNull();
  });
});

describe('SI Project ribbon ▸ made after start-up', () => {
  it('is watched and fitted as the others are, with its ▴ and its drop-downs marked', async () => {
    const seen: Element[] = [];
    vi.stubGlobal('ResizeObserver', class { observe(el: Element) { seen.push(el); } unobserve() {} disconnect() {} });
    try {
      const fit = await import('../src/ui/ribbon-fit');
      document.body.innerHTML = '<div id="ribbon" class="ribbon"><div class="rb-tabs"><button role="tab">Home</button></div><div class="rb-panel"><div class="rb-group"><button>A</button></div></div></div>';
      fit.watchRibbons();
      const si = document.createElement('div');
      si.id = 'si-ribbon';
      si.className = 'ribbon';
      si.innerHTML = '<div class="rb-tabs"><button role="tab">Home</button></div><div class="rb-panel"><div class="rb-group"><div class="rb-fly"><button class="rb-fly-btn">Paste ▾</button><div class="rb-fly-menu" role="menu" hidden></div></div></div></div>';
      document.body.append(si);
      (fit as unknown as { registerRibbon(el: HTMLElement): void }).registerRibbon(si);
      expect(seen).toContain(si);
      expect(seen).toContain(si.querySelector('.rb-panel'));
      expect(si.querySelector('.rb-tabs > .rb-collapse')).not.toBeNull();
      const fly = await import('../src/ui/ribbon-flyout');
      (fly as unknown as { markRibbonFlyouts(root: ParentNode): void }).markRibbonFlyouts(si);
      const b = si.querySelector('.rb-fly-btn')!;
      expect([b.getAttribute('aria-haspopup'), b.getAttribute('aria-expanded')]).toEqual(['menu', 'false']);
    } finally { vi.unstubAllGlobals(); }
  });
});

describe('Customize the Ribbon ▸ the Presentation\'s Font and Paragraph buttons', () => {
  it('can be put in a group of your own, and the copy formats the text as the button does', async () => {
    const { readRibbons, applyRibbon, parseRibbons } = await import('../src/ui/ribbon-custom');
    const { SlideTextRibbon } = await import('../src/ui/slide-text-ribbon');
    document.body.innerHTML = '<div id="ribbon" class="ribbon"><div class="rb-tabs"><button data-sl-tab="home">Home</button></div>'
      + '<div class="rb-panel" data-sl-panel="home"><div class="rb-group"><div class="rb-row">'
      + '<input data-tx="font"><input data-tx="size"><input type="color" data-tx="colour">'
      + '<select data-tx="line"><option value="1">1</option></select><select data-tx="spacing"><option value="0">0</option></select>'
      + '<select data-tx="dir"><option value="horz">H</option></select><select data-tx="cols"><option value="1">1</option></select><select data-tx="fit"><option value="grow">G</option></select>'
      + '<button data-sl-fmt="bold" aria-label="Bold">B</button></div><div class="rb-label">Font</div></div></div></div>';
    const format = vi.fn(() => true);
    new SlideTextRibbon(document.querySelector<HTMLElement>('#ribbon')!, {
      format, look: () => null, refocus: () => {}, nothing: () => {}, say: () => {}, box: () => false, boxLook: () => null,
    });
    const p = parseRibbons({ slides: { own: { mine: { title: 'Mine', items: ['sl-fmt:bold'] } }, groups: { home: ['g:font', 'own:mine'] } } }).slides;
    expect(p?.own?.mine.items).toEqual(['sl-fmt:bold']);
    const [info] = readRibbons(['slides']);
    applyRibbon(info, p, { run: () => {} });
    const copy = document.querySelector<HTMLButtonElement>('.rb-own button[data-sl-fmt="bold"]')!;
    expect(copy).not.toBeNull();
    copy.click();
    expect(format).toHaveBeenCalledWith({ kind: 'toggle', key: 'bold' });
  });
});

describe('Customize the Ribbon ▸ a drop-down from a button in a group of your own', () => {
  it('opens under the button pressed, not at the corner of a hidden ribbon', async () => {
    const mod = await import('../src/ui/ribbon-custom') as unknown as { dropAnchorFor(cmd: string, pressed: Element | null): HTMLElement | null };
    document.body.innerHTML = '<div id="ribbon" class="ribbon" hidden><div class="rb-tabs"></div><button data-cmd="shape-styles">Styles</button></div>'
      + '<div id="design-ribbon" class="ribbon"><div class="rb-tabs"></div><div class="rb-own"><button data-own-cmd="shape-styles">Styles</button></div></div>';
    const copy = document.querySelector<HTMLElement>('[data-own-cmd]')!;
    laidOut(copy);
    laidOut(document.querySelector<HTMLElement>('#design-ribbon .rb-tabs')!);
    expect(mod.dropAnchorFor('shape-styles', copy)).toBe(copy);
    // (pressed from the keyboard or a menu: a copy showing still counts, before the tabs)
    expect(mod.dropAnchorFor('shape-styles', null)).toBe(copy);
    expect(mod.dropAnchorFor('shape-effects', null)).toBe(document.querySelector('#design-ribbon .rb-tabs'));
  });
});

describe('Settings ▸ Find a setting with changes not yet applied', () => {
  it('does not ask about them in the middle of typing, and asks on Enter', async () => {
    const { SettingsWindow } = await import('../src/ui/settings-window');
    const { ask } = await import('../src/ui/ask');
    const sw = new SettingsWindow([
      { id: 'general', title: 'General', words: 'startup', open: () => ask('General', [{ name: 'author', label: 'User name', value: '' }]).then(() => {}) },
      { id: 'online', title: 'Online', words: 'pubchem updates', open: () => {} },
    ]);
    sw.open('general');
    await flushFrames();
    const win = document.querySelector<HTMLDialogElement>('dialog.settings-window')!;
    const input = win.querySelector<HTMLInputElement>('[data-field="author"] input')!;
    input.value = 'Researcher';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const search = win.querySelector<HTMLInputElement>('.sw-search')!;
    search.value = 'pubc';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    await flushFrames();
    expect(win.querySelector('dialog.sw-unapplied')).toBeNull();
    expect(win.querySelector('[data-field="author"] input')).toBe(input);
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await flushFrames();
    const q = win.querySelector<HTMLDialogElement>('dialog.sw-unapplied');
    expect(q).not.toBeNull();
    q!.querySelector<HTMLButtonElement>('[data-a="discard"]')!.click();
    await flushFrames();
  });
});

describe('Style Check ▸ a window open over the File page', () => {
  it('looks at the window, not at the File page under it', async () => {
    const { findProblems } = await import('../src/ui/style-check');
    document.body.innerHTML = '<div id="backstage"><button id="btn-settings">Settings</button></div><dialog open><p>Window</p></dialog>';
    const d = document.querySelector('dialog')!;
    const matches = d.matches.bind(d);
    d.matches = (s: string) => s === ':modal' || matches(s);
    const b = document.querySelector<HTMLElement>('#btn-settings')!;
    b.getClientRects = () => [new DOMRect(10, 10, 60, 24)] as unknown as DOMRectList;
    b.getBoundingClientRect = () => new DOMRect(10, 10, 60, 24);
    // (the window covers it, as a modal window does)
    (document as unknown as { elementsFromPoint: () => Element[] }).elementsFromPoint = () => [d];
    const s100 = findProblems(document).filter((p) => p.rule === 'S100');
    expect(s100).toEqual([]);
  });
});
