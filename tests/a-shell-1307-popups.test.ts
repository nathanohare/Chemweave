// @vitest-environment jsdom
//
// Batch 1307, pop-ups over the page: Delete and Backspace in one never reach the drawing's selection, a
// ribbon list with nothing to press keeps the focus, a click outside a window closes these pop-ups
// first, and a tip left showing in another window doesn't stop Esc.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { installRibbonFlyouts } from '../src/ui/ribbon-flyout';
import { showStyleGallery } from '../src/ui/shape-styles';
import { showingBeside } from '../src/ui/info-tip';
import { RefsBox } from '../src/ui/refs-box';
import { CITE_PRESETS } from '../src/document/cite-styles';

window.requestAnimationFrame = () => 0;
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
HTMLElement.prototype.scrollIntoView ??= () => {};
const tick = () => new Promise((r) => setTimeout(r, 0));

beforeAll(async () => {
  const proto = HTMLDialogElement.prototype as HTMLDialogElement & { showModal?: () => void };
  if (typeof proto.showModal !== 'function') {
    proto.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    proto.show = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    proto.close = function (this: HTMLDialogElement) {
      if (!this.hasAttribute('open')) return;
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
  }
  (await import('../src/ui/modal-guard')).installModalGuard();
  installRibbonFlyouts();
});
afterEach(() => {
  for (const d of document.querySelectorAll('dialog')) d.close();
  document.body.replaceChildren();
});

let last: Editor | null = null;
/** A drawing of ethane's two carbons with one selected. */
function drawing(o: { dialog?: boolean } = {}) {
  const doc = new Doc();
  let a = 0;
  doc.edit('Build', () => { a = doc.addAtom(0, 0, 6).id; doc.addBond(a, doc.addAtom(20, 0, 6).id, 1); });
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  overlay.tabIndex = 0;
  host.append(scene, overlay);
  if (o.dialog) { const w = document.createElement('div'); w.setAttribute('role', 'dialog'); w.append(host); document.body.append(w); } else document.body.append(host);
  // (an earlier one still hears the page's keys, and would take them first)
  if (last) last.paused = true;
  const ed = last = new Editor(doc, new Renderer(scene, overlay), host);
  ed.setTool('select');
  ed.selectThese({ atoms: new Set([a]), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });
  return { doc, ed, overlay };
}
const press = (on: Element, key: string) => on.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

describe('Delete and Backspace in a pop-up over the page', () => {
  it('leave the drawing alone from the Shape Styles gallery', () => {
    const { doc, ed } = drawing();
    showStyleGallery({ left: 0, bottom: 0 }, ['#4472c4'], () => {});
    const swatch = document.querySelector<HTMLElement>('.shape-style-pop button')!;
    for (const k of ['Delete', 'Backspace']) press(swatch, k);
    expect(doc.atoms.size).toBe(2);
    expect(ed.sel.atoms.size).toBe(1);
    press(swatch, 'Escape');
  });

  // (as the color menu, Insert ▸ Shapes, Scheme Format and a pane's settings are marked, and a right-click menu)
  for (const role of ['dialog', 'menu']) it(`leave the drawing alone from any pop-up marked as a ${role}`, () => {
    const { doc } = drawing();
    const pop = document.createElement('div');
    pop.setAttribute('role', role);
    const b = document.createElement('button');
    pop.append(b);
    document.body.append(pop);
    for (const k of ['Delete', 'Backspace']) press(b, k);
    expect(doc.atoms.size).toBe(2);
  });

  it('still delete the selection from the drawing itself, the page and a ribbon button', () => {
    for (const at of ['overlay', 'body', 'button', 'inside'] as const) {
      const { doc, overlay } = drawing({ dialog: at === 'inside' });
      const b = document.createElement('button');
      document.body.append(b);
      press(at === 'body' ? document.body : at === 'button' ? b : overlay, 'Delete');
      expect(doc.atoms.size, at).toBe(1);
      document.body.replaceChildren();
    }
  });
});

describe('a ribbon list with no button that can be pressed', () => {
  it('takes the focus itself, so Delete goes to it', () => {
    document.body.innerHTML = '<div class="ribbon"><div class="rb-fly"><button class="rb-fly-btn">Align</button><div class="rb-fly-menu" role="menu" hidden><div class="rb-fly-head">Align to</div><button disabled>Align Left</button></div></div></div>';
    const btn = document.querySelector<HTMLButtonElement>('.rb-fly-btn')!, menu = document.querySelector<HTMLElement>('.rb-fly-menu')!;
    btn.focus();
    btn.click();
    expect(document.activeElement).toBe(menu);
    // (and a click on its heading keeps the focus in it: the list can take it)
    expect(menu.tabIndex).toBe(-1);
    // (its ring isn't taken away by hand: app.css shows it for :focus-visible)
    expect(menu.style.outline).toBe('');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.activeElement).toBe(btn);
  });
});

describe('a click outside a window while a pop-up of the ribbon or a pane is open', () => {
  for (const cls of ['rb-fly-menu', 'rb-group rb-popped', 'smart-format-pop', 'dp-settings-fly']) it(`closes only the pop-up (${cls})`, async () => {
    const d = document.createElement('dialog');
    d.innerHTML = '<form method="dialog"><h2>Draw</h2><button value="cancel">Cancel</button></form>';
    d.getBoundingClientRect = () => new DOMRect(300, 100, 400, 300);
    document.body.append(d);
    d.showModal();
    const pop = document.createElement('div');
    pop.className = cls;
    document.body.append(pop);
    addEventListener('pointerdown', () => pop.remove(), { capture: true, once: true });
    await tick();
    const click = () => { for (const type of ['pointerdown', 'pointerup', 'click']) d.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 20, clientY: 20 })); };
    click();
    await tick();
    expect(d.open).toBe(true);
    click();
    await tick();
    expect(d.open).toBe(false);
  });
});

describe('Esc with a tip left showing in another window', () => {
  it('closes the References box', async () => {
    document.body.innerHTML = '<dialog open><div class="info-pop kb-sources">Sources</div></dialog>';
    const box = new RefsBox({
      state: () => ({ list: [], ticked: [], cited: new Set(), style: 'acs', format: CITE_PRESETS.acs.format }),
      library: () => [], tick: vi.fn(), cite: vi.fn(), setStyle: vi.fn(), addFromLibrary: vi.fn(), addWithZotero: vi.fn(), look: vi.fn(),
    });
    box.open({ left: 10, top: 300, bottom: 340, width: 200 });
    await tick();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(box.isOpen).toBe(false);
  });
  it('counts only the tips and menus of the page itself for the File view', () => {
    document.body.innerHTML = '<dialog open><div class="info-pop">Sources</div><div class="context-menu"></div></dialog>';
    expect(showingBeside(null)).toBe(false);
    expect(showingBeside(null, '.context-menu')).toBe(false);
    document.body.insertAdjacentHTML('beforeend', '<div class="info-pop">A tip</div><div class="context-menu"></div>');
    expect(showingBeside(null)).toBe(true);
    expect(showingBeside(null, '.context-menu')).toBe(true);
    // (and those of a window for something in it)
    expect(showingBeside(document.querySelector('dialog .context-menu'))).toBe(true);
  });
});
