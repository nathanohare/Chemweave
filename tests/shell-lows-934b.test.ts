// @vitest-environment jsdom
//
// Batch 934, the app shell's low-severity fixes (second part): clicking outside a window (a pinned
// "i" tip, controls that change nothing, windows that keep every change as it is made, Edit Theme's
// Start from), the References box and its "i", names trimmed in the Diagram and lane windows, live
// ribbon customization's Commands list, Ctrl+arrow in Customize the Ribbon, menu paths in help
// text, the Styles pane's Delete, the Canvas ribbon's drop-downs, the Atom Keypad's ×, the Typing
// window's dimmed rules and the template window's larger picture.
//
// Every window, ribbon and drawing here is built in the test. Functions new in this branch are read
// inside the tests, so the file loads on the code before the fixes.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import type { Selection } from '../src/editor/editor';
import { SLIDE_TEMPLATES } from '../src/deck/templates';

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
const question = () => [...document.querySelectorAll('dialog[open]')].find((x) => x.querySelector('h2')?.textContent === 'Discard Changes?');

describe('Clicking outside a window ▸ a pinned "i" tip', () => {
  it('closes only the tip, not the window', async () => {
    const { infoIcon, toggleTip } = await import('../src/ui/info-tip');
    const d = document.createElement('dialog');
    d.innerHTML = '<h2>Orbital</h2>';
    const icon = infoIcon('How the phases are drawn.');
    d.querySelector('h2')!.append(icon);
    document.body.append(d);
    d.showModal();
    toggleTip(icon);
    expect(d.querySelector('.info-pop')).not.toBeNull();
    clickOutside(d);
    await tick();
    expect(d.open).toBe(true);
    expect(d.querySelector('.info-pop')).toBeNull();
  });
});

describe('Clicking outside a window ▸ controls marked as changing nothing', () => {
  it('a press inside [data-no-dirty] (the keyboard picture, the shortcut sandbox) is not a change', () => {
    const box = document.createElement('div');
    box.dataset.noDirty = '';
    box.innerHTML = '<button class="kb-key">A</button>';
    expect(o.changingButton(box.querySelector('button')!)).toBe(false);
  });
});

describe('Clicking outside a window ▸ windows that keep every change as it is made', () => {
  it('Customize Toolboxes, Customize the Ribbon and Mode Colors close without asking to discard', async () => {
    const { ToolboxEditor } = await import('../src/ui/toolbox-editor');
    const { RibbonEditor } = await import('../src/ui/ribbon-editor');
    const { ModeColoursDialog, DEFAULT_MODE_COLOURS } = await import('../src/ui/mode-colours');
    const tbe = new ToolboxEditor({} as never) as unknown as { build(): void; d: HTMLDialogElement };
    tbe.build();
    const rbe = new RibbonEditor({} as never) as unknown as { build(): void; d: HTMLDialogElement };
    rbe.build();
    new ModeColoursDialog({ get: () => ({ ...DEFAULT_MODE_COLOURS }), set: () => {} });
    const mc = document.querySelector<HTMLDialogElement>('.mode-dialog')!;
    for (const d of [tbe.d, rbe.d, mc]) {
      d.showModal();
      // (a button pressed in it, as Delete: kept already)
      o.markDialogChanged(d);
      clickOutside(d);
      await tick();
      expect(question(), d.getAttribute('aria-label') ?? '').toBeUndefined();
      expect(d.open, d.getAttribute('aria-label') ?? '').toBe(false);
    }
  });
});

describe('Edit Theme ▸ Start from', () => {
  it('counts as a change, so a click outside asks before the edits are lost', async () => {
    const { editTheme } = await import('../src/ui/theme-editor');
    HTMLCanvasElement.prototype.getContext = (() => null) as never;
    const t = SLIDE_TEMPLATES[0];
    void editTheme(t, { title: '', textColor: '#000000', accent: '#2f6fb0' } as never, { w: 960, h: 540 } as never, 'Edit Theme', []).catch(() => {});
    const d = [...document.querySelectorAll<HTMLDialogElement>('dialog')].pop()!;
    const base = [...d.querySelectorAll<HTMLSelectElement>('select')].find((s) => [...s.options].some((x) => x.value === SLIDE_TEMPLATES[1].id))!;
    base.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    base.value = SLIDE_TEMPLATES[1].id;
    base.dispatchEvent(new Event('change', { bubbles: true }));
    expect(o.dialogChanged(d)).toBe(true);
  });
});

describe('References box ▸ its "i" tip', () => {
  it('a click in the pinned tip, or the Esc that closes it, leaves the box open', async () => {
    const { RefsBox } = await import('../src/ui/refs-box');
    const { CITE_PRESETS } = await import('../src/document/cite-styles');
    const { toggleTip } = await import('../src/ui/info-tip');
    const box = new RefsBox({
      state: () => ({ list: [], ticked: [], cited: new Set(), style: 'acs', format: CITE_PRESETS.acs.format }),
      library: () => [], tick: () => {}, cite: () => {}, setStyle: () => {}, addFromLibrary: () => {}, addWithZotero: () => {}, look: () => {},
    });
    box.open({ left: 10, top: 300, bottom: 340, width: 200 });
    await tick();
    toggleTip(document.querySelector<HTMLElement>('.refs-box .info-icon')!);
    const pop = document.querySelector('.info-pop')!;
    expect(pop).not.toBeNull();
    pop.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(box.isOpen).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.querySelector('.info-pop')).toBeNull();
    expect(box.isOpen).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(box.isOpen).toBe(false);
  });
});

describe('Names in rich text boxes ▸ spaces at the ends', () => {
  it('are trimmed through a piece that is only a formatted space', async () => {
    const { nameFromField } = await import('../src/ui/rich-names');
    const field = (parts: { text: string; bold?: boolean }[]) => ({ parts: () => parts }) as never;
    expect(nameFromField(field([{ text: 'Lane 1 ' }, { text: ' ', bold: true }])).label).toBe('Lane 1');
    expect(nameFromField(field([{ text: '  ', bold: true }, { text: ' Lane 2' }])).label).toBe('Lane 2');
    expect(nameFromField(field([{ text: ' ', bold: true }])).label).toBe('');
  });
});

/** A Document ribbon with two tabs, for the ribbon windows. */
function docRibbon(): void {
  document.body.innerHTML = '<div id="doc-ribbon" class="ribbon"><div class="rb-tabs"><button data-doc-tab="home">Home</button><button data-doc-tab="insert">Insert</button></div>'
    + '<div class="rb-panel" data-doc-panel="home"><div class="rb-group"><div class="rb-row"><button data-doc="paste">Paste</button></div><div class="rb-label">Clipboard</div></div></div>'
    + '<div class="rb-panel" data-doc-panel="insert"><div class="rb-group"><div class="rb-row"><button data-doc="table">Table</button></div><div class="rb-label">Tables</div></div></div></div>';
}

describe('Ribbon ▸ customizing on the ribbon ▸ the Commands list', () => {
  it('closes on Esc before customizing ends, on a click away from it, and when the ribbon goes', async () => {
    const { readRibbons } = await import('../src/ui/ribbon-custom');
    const { RibbonLive } = await import('../src/ui/ribbon-live');
    docRibbon();
    let prefs = {};
    const live = new RibbonLive({
      ribbons: () => readRibbons(['doc']), get: () => prefs, set: (p) => { prefs = p; }, customize: () => {},
      saveText: async () => {}, openText: async () => null, flash: () => {}, menus: () => [],
    } as never);
    live.start('doc');
    const commands = () => [...document.querySelectorAll<HTMLButtonElement>('.rb-live-bar button')].find((b) => b.textContent === 'Commands ▾')!;
    const palette = () => document.querySelector('.rb-live-palette');
    commands().click();
    expect(palette()).not.toBeNull();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(palette()).toBeNull();
    expect(live.active).toBe(true);
    commands().click();
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(palette()).toBeNull();
    commands().click();
    document.querySelector<HTMLElement>('#doc-ribbon')!.hidden = true;
    await tick();
    expect(palette()).toBeNull();
    live.stop();
  });
});

describe('Customize the Ribbon ▸ Ctrl+arrow on a tab at either end', () => {
  it('moves nothing and leaves no step for Undo', async () => {
    const { readRibbons } = await import('../src/ui/ribbon-custom');
    const { RibbonEditor } = await import('../src/ui/ribbon-editor');
    docRibbon();
    let prefs = {};
    const set = vi.fn((p: object) => { prefs = p; });
    const ed = new RibbonEditor({ ribbons: () => readRibbons(['doc']), get: () => prefs, set, menus: () => [], jiggle: () => false } as never);
    ed.open('doc');
    const tiles = () => [...document.querySelectorAll<HTMLElement>('.rbe-tab')];
    expect(tiles().length).toBe(2);
    tiles()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', ctrlKey: true, bubbles: true }));
    tiles()[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', ctrlKey: true, bubbles: true }));
    expect(set).not.toHaveBeenCalled();
    tiles()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', ctrlKey: true, bubbles: true }));
    expect(set).toHaveBeenCalledTimes(1);
  });
});

describe('Help text ▸ menu paths that exist', () => {
  it('Set Up Slide Show names Design & Transitions ▸ After', async () => {
    const { setUpShow } = await import('../src/ui/show-setup-dialog');
    void setUpShow(undefined, [], 3);
    const tips = [...document.querySelectorAll<HTMLElement>('[title]')].map((e) => e.title).filter((t) => t.includes('Transitions ▸ After'));
    expect(tips.length).toBeGreaterThan(0);
    for (const t of tips) expect(t).toContain('Design & Transitions ▸ After');
  });

  it('the Electron Count\'s "i" names Settings ▸ Analysis ▸ Electron counting', async () => {
    const { StylePanel } = await import('../src/ui/style-panel');
    // (plumbing: a rhodium atom with three PPh3 and a Cl drawn round it; no count is checked here)
    const doc = new Doc();
    const ids = doc.edit('m', () => {
      const m = doc.addAtom(0, 0, 45);
      const out = [m.id];
      for (const [i, l] of ['PPh3', 'PPh3', 'PPh3', 'Cl'].entries()) {
        const a = doc.addAtom(30 * Math.cos(i * 1.57), 30 * Math.sin(i * 1.57), 6, { label: l });
        doc.addBond(m.id, a.id);
        out.push(a.id);
      }
      return out;
    });
    const sel = { atoms: new Set(ids), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() } as unknown as Selection;
    const section = document.createElement('section'), body = document.createElement('div');
    section.append(Object.assign(document.createElement('h2'), { textContent: 'Style' }));
    new StylePanel(section, body, doc, () => sel, () => {}).refresh(true);
    const tips = [...section.querySelectorAll<HTMLElement>('.info-icon'), ...body.querySelectorAll<HTMLElement>('.info-icon')].map((i) => i.dataset.tip ?? '').join(' ');
    expect(tips).toContain('Two ways of counting');
    expect(tips).toContain('Settings ▸ Analysis ▸ Electron counting');
    expect(tips).not.toContain('Preferences');
  });
});

describe('Styles pane ▸ Delete', () => {
  function setup(style = 'Citation') {
    return import('../src/document/document').then(({ newDocument }) => import('../src/ui/styles-pane').then(({ StylesPane }) => {
      const t0 = newDocument();
      const t = { ...t0, styles: { ...t0.styles, Citation: { ...t0.styles.Normal, id: 'Citation', name: 'Citation', custom: true } } } as never;
      const at = { style };
      const host = {
        doc: () => ({ t, para: { style: at.style } as never, look: {} as never, at: '1:1' }),
        applyPara: vi.fn(), applyChar: vi.fn(), newStyle: vi.fn(), modify: vi.fn(), remove: vi.fn(), focus: vi.fn(),
      };
      const pane = new StylesPane(host);
      document.body.append((pane as unknown as { box: { el: HTMLElement } }).box.el);
      pane.toggle();
      const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('.sp-buttons button')].find((b) => b.textContent === label)!;
      return { pane, host, button };
    }));
  }

  it('works on the highlighted custom style the caret is in, as Modify does', async () => {
    const { host, button } = await setup();
    expect(button('Delete').disabled).toBe(false);
    button('Delete').click();
    expect(host.remove).toHaveBeenCalledWith('para', 'Citation');
  });

  it('is set as soon as a style is clicked, even when the click changes nothing in the text', async () => {
    // (the caret in a Normal paragraph: a standard style, nothing to delete)
    const { button } = await setup('Normal');
    expect(button('Delete').disabled).toBe(true);
    const citation = [...document.querySelectorAll<HTMLButtonElement>('.sp-item')].find((b) => b.querySelector('.sp-name')!.textContent === 'Citation')!;
    // (the host applies nothing and redraws nothing)
    citation.click();
    expect(button('Delete').disabled).toBe(false);
  });
});

describe('Canvas ribbon ▸ the Symbol and Spacing drop-downs', () => {
  it('close on a touch, on Esc, and when told to (a mode switch)', async () => {
    const { buildTextBar } = await import('../src/ui/text-bar');
    const bar = document.createElement('div');
    const paragraph = document.createElement('div');
    document.body.append(bar, paragraph);
    const tb = buildTextBar(bar, {
      format: () => true, insert: () => true, state: () => null, back: () => {}, nothing: () => {},
    } as never, { ribbon: { paragraph } });
    const pops = () => [...document.querySelectorAll<HTMLElement>('body > .cb-pop')];
    expect(pops().length).toBe(2);
    const open = () => { for (const p of pops()) p.hidden = false; };
    open();
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(pops().every((p) => p.hidden)).toBe(true);
    open();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(pops().every((p) => p.hidden)).toBe(true);
    open();
    tb.closePanels();
    expect(pops().every((p) => p.hidden)).toBe(true);
  });
});

describe('Touch mode ▸ the Atom Keypad\'s ×', () => {
  it('tells the app, so View\'s Atom Keypad item is unchecked', async () => {
    const touch = await import('../src/ui/touch-ui');
    const host = document.createElement('div');
    document.body.append(host);
    const changed = vi.fn();
    touch.installTouchUi({ canvasHost: host, keypad: () => true, command: () => {}, say: () => {}, changed }, 'on');
    expect(touch.keypadShowing()).toBe(true);
    changed.mockClear();
    host.querySelector<HTMLButtonElement>('.pad-close')!.click();
    expect(touch.keypadShowing()).toBe(false);
    expect(changed).toHaveBeenCalled();
    touch.setTouchMode('off');
  });
});

describe('Typing and Proofing ▸ rules under a box that is off', () => {
  it('are dimmed', async () => {
    const { TypingDialog } = await import('../src/ui/typing-dialog');
    const prefs = { chemistry: false, chemCheck: false, spelling: true, stereoItalic: true, boldNumbers: true, links: true, linkCtrlClick: true, dictionary: [], replacements: [] } as never;
    new TypingDialog({ get: () => prefs, set: () => {}, location: async () => 'settings.json' }).open();
    for (const g of ['chemCheck', 'autoChem']) {
      expect(document.querySelector(`.ty-subrules[data-group="${g}"]`)!.classList.contains('ty-dim'), g).toBe(true);
    }
  });
});

describe('Template window ▸ a card\'s larger picture', () => {
  it('goes when the category is switched from the keyboard', async () => {
    const { showTemplateWindow } = await import('../src/ui/template-window');
    const card = (id: string) => ({ id, name: id, preview: () => {}, pick: () => {}, zoom: () => Object.assign(document.createElement('div'), { textContent: 'big' }) });
    const w = showTemplateWindow({ mode: 'drawing', title: 'New Canvas', categories: [
      { id: 'a', name: 'First', cards: () => [card('one')] },
      { id: 'b', name: 'Second', cards: () => [card('two')] },
    ] });
    await tick(20);
    const c = document.querySelector<HTMLElement>('.tw-card')!;
    const matches = c.matches.bind(c);
    c.matches = (s: string) => s === ':hover' || matches(s);
    c.dispatchEvent(new MouseEvent('pointerenter'));
    await tick(600);
    expect(document.querySelector('.tw-zoom')).not.toBeNull();
    document.querySelector<HTMLElement>('.tw-cat')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await tick(20);
    expect(document.querySelector('.tw-zoom')).toBeNull();
    w.close();
  }, 5000);
});
