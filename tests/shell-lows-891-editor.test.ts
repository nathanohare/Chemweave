// @vitest-environment jsdom
//
// Batch 891: Esc and Delete pressed in a floating box (Font, Selection), a ribbon box's drop-down
// or the Assistant are that window's keys, not the drawing's: they leave the selection alone. Other
// keys, such as Ctrl+Z, still reach the drawing's shortcuts from there.

import { describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';

window.requestAnimationFrame = () => 0;
// (no canvas in the test page: text is measured as five points a character)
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

/** Ethane drawn and its first carbon selected, with a button in a box of class `cls` focused. */
function setUp(cls: string) {
  document.body.innerHTML = '';
  const doc = new Doc();
  // ethane's two carbons (textbook)
  let a = 0;
  doc.edit('Build', () => { a = doc.addAtom(0, 0, 6).id; doc.addBond(a, doc.addAtom(20, 0, 6).id, 1); });
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  const box = document.createElement('div');
  box.className = cls;
  const button = document.createElement('button');
  box.append(button);
  document.body.append(host, box);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.setTool('select');
  ed.selectThese({ atoms: new Set([a]), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });
  button.focus();
  return { doc, ed, button };
}

describe('keys in a window of its own over the drawing', () => {
  for (const cls of ['float-box', 'cr-pop', 'cb-pop', 'ai-bar']) {
    it(`Esc, Delete and Backspace on a button in .${cls} keep the drawing's selection`, () => {
      const { doc, ed, button } = setUp(cls);
      expect(ed.sel.atoms.size).toBe(1);
      for (const key of ['Escape', 'Delete', 'Backspace']) button.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      expect(ed.sel.atoms.size).toBe(1);
      expect(doc.atoms.size).toBe(2);
    });
  }

  it('Ctrl+Z on a button in a floating box still reaches the drawing\'s shortcuts', () => {
    const { ed, button } = setUp('float-box');
    const run = vi.spyOn(ed, 'runAction');
    const e = new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true, bubbles: true, cancelable: true });
    button.dispatchEvent(e);
    expect(run.mock.calls.map((c) => c[0])).toContain('command undo');
  });
});

describe('Keyboard Shortcuts ▸ a label key', () => {
  it("keeps the label's text out of the page, and its row still records a key", async () => {
    document.body.innerHTML = '';
    const proto = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
    if (typeof proto.showModal !== 'function') {
      proto.showModal = proto.show = function (this: HTMLDialogElement) { this.open = true; };
      proto.close = function (this: HTMLDialogElement) { if (!this.open) return; this.open = false; this.dispatchEvent(new Event('close')); };
    }
    const { HotkeysDialog } = await import('../src/ui/hotkeys-dialog');
    const { keymap } = await import('../src/editor/keymap');
    const was = keymap.lookup('atom', 'Shift+Q');
    keymap.bind('atom', 'Shift+Q', 'label OTBS');
    try {
      new HotkeysDialog({
        mac: false, location: async () => 'memory', exportKeys: () => {}, importKeys: () => {},
        keepHotspot: { get: () => true, set: () => {} }, stickyHotspot: { get: () => true, set: () => {} },
      }).open();
      const root = document.querySelector<HTMLDialogElement>('dialog.hotkeys')!;
      expect([...root.querySelectorAll('*')].some((el) => [...el.attributes].some((a) => a.value.includes('label OTBS')))).toBe(false);
      const row = [...root.querySelectorAll<HTMLTableRowElement>('section[data-ctx="atom"] tr')].find((tr) => tr.cells[0]?.textContent?.includes('OTBS'))!;
      expect(row).toBeTruthy();
      const add = row.querySelector<HTMLButtonElement>('button.hk-add')!;
      add.click();
      expect(add.textContent).toBe('Press a key…');
    } finally {
      keymap.bind('atom', 'Shift+Q', was ?? null);
    }
  });
});
