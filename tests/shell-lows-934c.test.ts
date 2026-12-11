// @vitest-environment jsdom
//
// Batch 934, the app shell's low-severity fixes (third part, from the review): the Knowledge Base's
// hidden Sources card and clicks outside a window, the References box and a tip opened before it,
// copies of ribbon buttons in groups of your own (pressed and grayed as their buttons are, and their
// drop-downs), Drawing Style's Delete after a Save, names trimmed in the Diagram and TLC windows,
// color palettes in a window closed with them open, the live Commands list's watch, fields marked
// as changing nothing, Keyboard Shortcuts and Customize Quick Access Toolbar, help paths, Space
// before and after below 0, the Canvas ribbon's drop-downs under a window, and the User Guide's
// search on a page with front matter.
//
// Every window, ribbon and page here is built in the test. Functions new in this branch are read
// inside the tests, so the file loads on the code before the fixes.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { STYLE_PRESETS } from '../src/drawing-styles';

type Outside = typeof import('../src/ui/outside-click');
let o: Outside;

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

beforeAll(async () => {
  const proto = HTMLDialogElement.prototype as HTMLDialogElement & { showModal?: () => void };
  proto.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  proto.show = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  proto.close = function (this: HTMLDialogElement) {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
  HTMLElement.prototype.scrollIntoView ??= () => {};
  globalThis.requestAnimationFrame ??= ((f: FrameRequestCallback) => setTimeout(() => f(0), 0)) as never;
  (await import('../src/ui/modal-guard')).installModalGuard();
  o = await import('../src/ui/outside-click');
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const d of document.querySelectorAll('dialog')) d.close();
  document.body.replaceChildren();
});

/** A click as the browser sends it, at a point, aimed at `on`. */
function clickAt(on: Element, x: number, y: number): void {
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
    on.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y }));
  }
}
/** A click on the dimmed program beside the window (the browser aims it at the window itself). */
const clickOutside = (d: HTMLDialogElement) => {
  d.getBoundingClientRect = () => new DOMRect(300, 100, 400, 300);
  clickAt(d, 20, 20);
};
/** Show an element as laid out (jsdom lays nothing out). */
const laidOut = (el: HTMLElement) => Object.defineProperty(el, 'offsetParent', { configurable: true, get: () => document.body });
const esc = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

describe('Clicking outside a window ▸ a card kept hidden in it', () => {
  it('the Knowledge Base\'s hidden Sources card does not stop a click outside from closing the window', async () => {
    const d = document.createElement('dialog');
    d.innerHTML = '<h2>Knowledge Base</h2><div class="info-pop kb-sources" hidden></div>';
    document.body.append(d);
    d.showModal();
    clickOutside(d);
    await tick();
    expect(d.open).toBe(false);
  });

  it('a card showing still takes the click, as a tip does', async () => {
    const { tipShowing } = await import('../src/ui/info-tip');
    const d = document.createElement('dialog');
    d.innerHTML = '<h2>Knowledge Base</h2><div class="info-pop kb-sources" hidden></div>';
    document.body.append(d);
    d.showModal();
    expect(tipShowing()).toBe(false);
    d.querySelector<HTMLElement>('.kb-sources')!.hidden = false;
    expect(tipShowing()).toBe(true);
    clickOutside(d);
    await tick();
    expect(d.open).toBe(true);
  });
});

describe('Clicking outside a window ▸ a field in a part marked as changing nothing', () => {
  it('the keyboard picture\'s Shortcut context list is not a change', () => {
    const d = document.createElement('dialog');
    d.innerHTML = '<h2>Keyboard Shortcuts</h2><div data-no-dirty><select aria-label="Shortcut context"><option value="atom">Atom</option><option value="bond">Bond</option></select></div>';
    document.body.append(d);
    d.showModal();
    const sel = d.querySelector('select')!;
    sel.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    sel.value = 'bond';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    expect(o.dialogChanged(d)).toBe(false);
  });
});

describe('Clicking outside a window ▸ Keyboard Shortcuts and Customize Quick Access Toolbar', () => {
  it('close without asking to discard, since every change there is kept as it is made', async () => {
    const { HotkeysDialog } = await import('../src/ui/hotkeys-dialog');
    const { QuickBar } = await import('../src/ui/quick-bar');
    new HotkeysDialog({
      mac: false, location: async () => 'memory', exportKeys: () => {}, importKeys: () => {},
      keepHotspot: { get: () => true, set: () => {} }, stickyHotspot: { get: () => true, set: () => {} },
    } as never);
    const el = document.createElement('div');
    document.body.append(el);
    new QuickBar(el, {
      get: () => [], set: () => {}, run: () => {}, label: (c: string) => c, key: () => undefined, icon: () => undefined,
      state: () => ({ enabled: true, on: null }), all: () => [],
    } as never).edit();
    const hk = document.querySelector<HTMLDialogElement>('dialog.hotkeys')!;
    const qe = document.querySelector<HTMLDialogElement>('dialog.quick-editor')!;
    expect(hk.dataset.outsideClick).toBe('cancel');
    expect(qe.dataset.outsideClick).toBe('cancel');
  });
});

describe('References box ▸ a tip pinned open before the box opened', () => {
  it('the first Esc closes the tip, the second the box', async () => {
    const { RefsBox } = await import('../src/ui/refs-box');
    const { CITE_PRESETS } = await import('../src/document/cite-styles');
    const { infoIcon, toggleTip } = await import('../src/ui/info-tip');
    const icon = infoIcon('About the slide.');
    document.body.append(icon);
    toggleTip(icon);
    const box = new RefsBox({
      state: () => ({ list: [], ticked: [], cited: new Set(), style: 'acs', format: CITE_PRESETS.acs.format }),
      library: () => [], tick: () => {}, cite: () => {}, setStyle: () => {}, addFromLibrary: () => {}, addWithZotero: () => {}, look: () => {},
    });
    box.open({ left: 10, top: 300, bottom: 340, width: 200 });
    await tick();
    expect(document.querySelector('.info-pop')).not.toBeNull();
    esc();
    expect(document.querySelector('.info-pop')).toBeNull();
    expect(box.isOpen).toBe(true);
    esc();
    expect(box.isOpen).toBe(false);
  });
});

/** The Presentation ribbon's Font group, with Bold, and a group of your own holding a copy of Bold before it. */
async function slidesRibbonWithCopy(look: () => unknown) {
  const { readRibbons, applyRibbon, parseRibbons } = await import('../src/ui/ribbon-custom');
  const { SlideTextRibbon } = await import('../src/ui/slide-text-ribbon');
  document.body.innerHTML = '<div id="ribbon" class="ribbon"><div class="rb-tabs"><button data-sl-tab="home">Home</button></div>'
    + '<div class="rb-panel" data-sl-panel="home"><div class="rb-group" data-sl-text><div class="rb-row">'
    + '<input data-tx="font"><input data-tx="size"><input type="color" data-tx="colour">'
    + '<select data-tx="line"><option value="1">1</option></select><select data-tx="spacing"><option value="0">0</option></select>'
    + '<select data-tx="dir"><option value="horz">H</option></select><select data-tx="cols"><option value="1">1</option></select><select data-tx="fit"><option value="grow">G</option></select>'
    + '<button data-sl-fmt="bold" aria-label="Bold">B</button></div><div class="rb-label">Font</div></div></div></div>';
  const rib = new SlideTextRibbon(document.querySelector<HTMLElement>('#ribbon')!, {
    format: () => true, look, refocus: () => {}, nothing: () => {}, say: () => {}, box: () => false, boxLook: () => null,
  } as never);
  // (no text to act on: the ribbon's Bold is grayed before it is copied)
  rib.refresh();
  const p = parseRibbons({ slides: { own: { mine: { title: 'Mine', items: ['sl-fmt:bold'] } }, groups: { home: ['own:mine', 'g:font'] } } }).slides;
  const [info] = readRibbons(['slides']);
  applyRibbon(info, p, { run: () => {} });
  return rib;
}

describe('Customize the Ribbon ▸ a copy of a Presentation format button', () => {
  it('is pressed and grayed as the button is, even placed before it', async () => {
    let look: unknown = null;
    const rib = await slidesRibbonWithCopy(() => look);
    const [copy, own] = [...document.querySelectorAll<HTMLElement>('[data-sl-fmt="bold"]')];
    expect(copy.closest('.rb-own')).not.toBeNull();
    expect(own.closest('.rb-own')).toBeNull();
    look = { style: { bold: true }, align: 'left', line: 1, defaultSize: 18 };
    rib.refresh();
    for (const b of [copy, own]) {
      expect(b.getAttribute('aria-pressed')).toBe('true');
      expect(b.hasAttribute('aria-disabled')).toBe(false);
    }
    look = null;
    rib.refresh();
    expect(copy.getAttribute('aria-disabled')).toBe('true');
  });
});

describe('Customize the Ribbon ▸ a copy of a menu command\'s button', () => {
  it('is pressed as its button is, whatever sets the button', async () => {
    const { mirrorPressed } = await import('../src/ui/ribbon-custom');
    document.body.innerHTML = '<div class="ribbon"><button data-cmd="selection-pane" aria-pressed="false">Selection Pane</button>'
      + '<div class="rb-own"><button data-own-cmd="selection-pane" aria-pressed="false">Selection Pane</button></div></div>';
    const mo = mirrorPressed(document.body);
    document.querySelector('[data-cmd]')!.setAttribute('aria-pressed', 'true');
    await tick();
    expect(document.querySelector('[data-own-cmd]')!.getAttribute('aria-pressed')).toBe('true');
    mo.disconnect();
  });

  it('a Document button\'s copy anchors its drop-down, as a menu command\'s does', async () => {
    const { dropAnchorFor } = await import('../src/ui/ribbon-custom');
    document.body.innerHTML = '<div id="doc-ribbon" class="ribbon"><div class="rb-tabs"></div><button data-doc="insert-shapes" hidden>Shapes</button>'
      + '<div class="rb-own"><button data-doc="insert-shapes">Shapes</button></div></div>';
    const copy = document.querySelector<HTMLElement>('.rb-own button')!;
    laidOut(copy);
    expect(dropAnchorFor('insert-shapes', copy, '[data-doc="insert-shapes"]')).toBe(copy);
    expect(dropAnchorFor('insert-shapes', null, '[data-doc="insert-shapes"]')).toBe(copy);
  });
});

describe('Drawing Style ▸ a style saved and then deleted', () => {
  it('leaves the deletion for Settings to apply', async () => {
    const { editDrawingStyle } = await import('../src/ui/style-dialog');
    const own = [{ ...STYLE_PRESETS[1].style, name: 'Example Style' }];
    void editDrawingStyle({ current: { ...STYLE_PRESETS[0].style }, own, kindPlural: 'drawings', where: 'this drawing', isDefault: false, hasStructures: false, saveOwn: () => {} });
    const d = document.querySelector<HTMLDialogElement>('dialog.style-dialog')!;
    const name = [...d.querySelectorAll<HTMLInputElement>('input')].find((i) => i.type === 'text' && /name/i.test(i.getAttribute('aria-label') ?? i.closest('label')?.textContent ?? ''))!;
    name.value = 'Example Two';
    [...d.querySelectorAll<HTMLButtonElement>('button')].find((b) => /^Save/.test(b.textContent ?? ''))!.click();
    expect(d.querySelector('[data-unapplied]')).toBeNull();
    const pick = d.querySelector<HTMLSelectElement>('select')!;
    expect(pick.value).toBe('own:Example Two');
    [...d.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Delete')!.click();
    expect(d.querySelector('[data-unapplied]')).not.toBeNull();
  });
});

describe('Names in rich text boxes ▸ the Diagram and TLC windows', () => {
  it('the Diagram window trims an item\'s name ending in a space of another look', async () => {
    const { askDiagram } = await import('../src/ui/diagram-dialog');
    const { newDiagram } = await import('../src/design/diagrams');
    const got = askDiagram({ ...newDiagram('org', 'Mix\nHeat'), rich: { 2: [{ text: 'He' }, { text: 'at', bold: true }] } } as never, { preview: () => '', scale: 1 } as never);
    const dlg = document.querySelector('dialog.diagram-dialog')!;
    // typed at the end of the second item: a bold space, then a bold italic one
    const row = dlg.querySelectorAll<HTMLElement>('.dg-row')[1];
    const input = (inputType: string, data?: string) => row.dispatchEvent(new InputEvent('beforeinput', { inputType, data, bubbles: true, cancelable: true }));
    input('insertText', ' ');
    input('formatItalic');
    input('insertText', ' ');
    expect(row.textContent).toBe('Heat  ');
    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const out = (await got)!;
    expect(out.text).toBe('Mix\nHeat');
    expect(out.rich).toEqual({ 2: [{ text: 'He' }, { text: 'at', bold: true }] });
  });

  it('the TLC window trims a lane name ending in a formatted space, keeping its looks', async () => {
    const { askPlate } = await import('../src/ui/plate-dialog');
    const { newPlate } = await import('../src/design/plates');
    const got = askPlate('tlc', { ...newPlate('tlc', 14.4), lanes: [{ label: 'Lane 1  ', marks: '0.5', labelRich: [{ text: 'Lane ' }, { text: '1 ', bold: true }, { text: ' ', italic: true }] }] }, 14.4);
    const dlg = document.querySelector('dialog.plate-dialog')!;
    const name = dlg.querySelector<HTMLElement>('.plate-name')!;
    name.focus();
    name.dispatchEvent(new FocusEvent('focus'));
    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const lane = (await got)!.lanes[0];
    expect(lane.label).toBe('Lane 1');
    expect(lane.labelRich).toEqual([{ text: 'Lane ' }, { text: '1', bold: true }]);
  });
});

describe('Color menus ▸ a window closed with its palette open', () => {
  it('the Style panel\'s color button opens its palette again on the first click', async () => {
    const { colourButton } = await import('../src/ui/colour-picker');
    const d = document.createElement('dialog');
    document.body.append(d);
    d.showModal();
    const btn = colourButton(new Doc(), '#ff0000', () => {});
    d.append(btn);
    btn.click();
    expect(d.querySelectorAll('.colour-pop').length).toBe(1);
    d.close();
    d.showModal();
    btn.click();
    expect(d.querySelectorAll('.colour-pop').length).toBe(1);
  });

  it('a color box\'s menu is closed with its window by one listener, however often it opened', async () => {
    const { usePaletteMenus } = await import('../src/ui/palette-ui');
    usePaletteMenus();
    const d = document.createElement('dialog');
    d.innerHTML = '<label>Fill <input type="color" value="#ff0000"></label>';
    document.body.append(d);
    d.showModal();
    const add = vi.spyOn(d, 'addEventListener');
    const input = d.querySelector('input')!;
    for (let i = 0; i < 3; i++) { input.click(); input.click(); }
    expect(add.mock.calls.filter(([type]) => type === 'close').length).toBeLessThanOrEqual(1);
  });
});

describe('Ribbon ▸ customizing on the ribbon ▸ the Commands list\'s watch', () => {
  it('passes over changes elsewhere on the page', async () => {
    const { readRibbons } = await import('../src/ui/ribbon-custom');
    const { RibbonLive } = await import('../src/ui/ribbon-live');
    document.body.innerHTML = '<div id="doc-ribbon" class="ribbon"><div class="rb-tabs"><button data-doc-tab="home">Home</button></div>'
      + '<div class="rb-panel" data-doc-panel="home"><div class="rb-group"><div class="rb-row"><button data-doc="paste">Paste</button></div><div class="rb-label">Clipboard</div></div></div></div><div id="elsewhere"></div>';
    let prefs = {};
    const live = new RibbonLive({
      ribbons: () => readRibbons(['doc']), get: () => prefs, set: (p: object) => { prefs = p; }, customize: () => {},
      saveText: async () => {}, openText: async () => null, flash: () => {}, menus: () => [],
    } as never);
    const ribbon = document.querySelector<HTMLElement>('#doc-ribbon')!;
    const looked = vi.fn(() => true);
    (ribbon as unknown as { checkVisibility: () => boolean }).checkVisibility = looked;
    live.start('doc');
    [...document.querySelectorAll<HTMLButtonElement>('.rb-live-bar button')].find((b) => b.textContent === 'Commands ▾')!.click();
    expect(document.querySelector('.rb-live-palette')).not.toBeNull();
    looked.mockClear();
    for (let i = 0; i < 5; i++) document.querySelector('#elsewhere')!.classList.toggle('on');
    await tick();
    expect(looked).not.toHaveBeenCalled();
    expect(document.querySelector('.rb-live-palette')).not.toBeNull();
    live.stop();
  });
});

describe('Help text ▸ the User Guide names the Electron counting setting where it is', () => {
  it('Settings ▸ Analysis ▸ Electron counting, not a Preferences page that has none', () => {
    const guide = readFileSync(join(process.cwd(), 'docs/guide/drawing.md'), 'utf8');
    expect(guide).not.toContain('Electron Counting Method');
    expect(guide).toContain('Settings ▸ Analysis ▸ Electron counting');
  });
});

describe('Paragraph ▸ Space before or after below 0', () => {
  it('shows the 0 that was taken, not the -5 typed', async () => {
    const { PanelFields, buildParaRows } = await import('../src/ui/para-rows');
    const sec = document.createElement('div');
    document.body.append(sec);
    const kit = new PanelFields(() => {});
    const para: Record<string, unknown> = { line: 1, spaceBefore: 6, spaceAfter: 6 };
    const show = buildParaRows(sec, kit, { para: () => para as never, apply: (patch: object) => { Object.assign(para, patch); show(); } }, { linesId: 'pr-934c' });
    show();
    for (const key of ['p-before', 'p-after']) {
      const el = kit.fields.get(key) as HTMLInputElement;
      el.focus();
      el.dispatchEvent(new Event('focus'));
      el.value = '-5';
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      expect(el.value, key).toBe('0');
    }
    expect(para).toMatchObject({ spaceBefore: 0, spaceAfter: 0 });
  });
});

describe('Canvas ribbon ▸ the Symbol and Spacing drop-downs under something else', () => {
  /** A Canvas ribbon's Font and Paragraph rows, with its drop-downs on the page. */
  async function textBar() {
    const { buildTextBar } = await import('../src/ui/text-bar');
    const tab = document.createElement('div');
    tab.className = 'rb-panel';
    const bar = document.createElement('div');
    const paragraph = document.createElement('div');
    tab.append(bar, paragraph);
    document.body.append(tab);
    buildTextBar(bar, { format: () => true, insert: () => true, state: () => null, back: () => {}, nothing: () => {} } as never, { ribbon: { paragraph } });
    const pops = [...document.querySelectorAll<HTMLElement>('body > .cb-pop')];
    // (opened from its button, as a click does)
    const symbolsBtn = [...paragraph.querySelectorAll<HTMLButtonElement>('button')].find((b) => pops.some((p) => p.id && b.getAttribute('aria-controls') === p.id)) ?? null;
    return { tab, pops, symbolsBtn, paragraph };
  }

  it('close when their ribbon tab is put away', async () => {
    const { tab, pops, paragraph } = await textBar();
    const buttons = [...paragraph.querySelectorAll<HTMLButtonElement>('button')];
    for (const b of buttons) { b.click(); if (pops.some((p) => !p.hidden)) break; }
    expect(pops.some((p) => !p.hidden)).toBe(true);
    tab.hidden = true;
    await tick();
    expect(pops.every((p) => p.hidden)).toBe(true);
  });

  it('leave Esc to a window open over them', async () => {
    const { pops, paragraph } = await textBar();
    const buttons = [...paragraph.querySelectorAll<HTMLButtonElement>('button')];
    for (const b of buttons) { b.click(); if (pops.some((p) => !p.hidden)) break; }
    expect(pops.some((p) => !p.hidden)).toBe(true);
    const d = document.createElement('dialog');
    document.body.append(d);
    d.showModal();
    const key = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    d.dispatchEvent(key);
    expect(key.defaultPrevented).toBe(false);
    expect(pops.every((p) => p.hidden)).toBe(true);
  });
});

describe('User Guide ▸ search on a page with front matter', () => {
  it('lists the page once', async () => {
    const { GuideWindow } = await import('../src/ui/guide-window');
    const w = new GuideWindow(() => {}) as unknown as { build(): void; texts: Map<string, string>; titles: Map<string, string>; find(q: string): void; el: HTMLElement };
    w.build();
    w.texts.set('guide/delta.md', '---\nsection: drawing\n---\n<!-- kept in step with the menus -->\n# Delta Guide\n\nAn opening paragraph about delta.\n\n## Epsilon\n\nMore words.\n');
    w.titles.set('guide/delta.md', 'Delta Guide');
    w.find('delta');
    const hits = [...w.el.querySelectorAll<HTMLAnchorElement>('.gw-hits a')];
    expect(hits.map((a) => a.getAttribute('href'))).toEqual(['#delta-guide']);
  });
});
