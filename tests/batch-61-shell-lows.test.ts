// @vitest-environment jsdom
//
// [C] batch 61: App shell, desktop and settings lows (coordinators #1206). Each test fails before
// its fix.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { FindInFilesWindow, type FindInFilesHost } from '../src/ui/find-in-files';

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
(HTMLDialogElement.prototype as unknown as { showModal: () => void }).showModal = function (this: HTMLDialogElement) { this.open = true; };
(HTMLDialogElement.prototype as unknown as { close: () => void }).close = function (this: HTMLDialogElement) { this.open = false; };

describe('Delete in a ribbon fly-out menu (Align)', () => {
  for (const cls of ['rb-fly-menu', 'rb-group rb-popped']) it(`leaves the drawing's selection alone${cls === 'rb-fly-menu' ? '' : ' (and in a ribbon group dropped down from its button)'}`, () => {
    document.body.innerHTML = '';
    const doc = new Doc();
    // (ethane's two carbons, textbook)
    let a = 0;
    doc.edit('Build', () => { a = doc.addAtom(0, 0, 6).id; doc.addBond(a, doc.addAtom(20, 0, 6).id, 1); });
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay);
    const menu = document.createElement('div');
    menu.className = cls;
    menu.setAttribute('role', 'menu');
    const button = document.createElement('button');
    menu.append(button);
    document.body.append(host, menu);
    const ed = new Editor(doc, new Renderer(scene, overlay), host);
    ed.setTool('select');
    ed.selectThese({ atoms: new Set([a]), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });
    button.focus();
    for (const key of ['Delete', 'Backspace']) button.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    expect(doc.atoms.size).toBe(2);
    expect(ed.sel.atoms.size).toBe(1);
  });
});

describe('Find Structure in Files', () => {
  it('keeps the start of a SMILES typed over a compound\'s name that begins like the name', async () => {
    const asked: string[] = [];
    const host: FindInFilesHost = {
      flash: () => {},
      pickFolder: async () => '/f',
      listFolder: async () => ({ files: [], complete: true }),
      selected: async () => 'nothing selected',
      toSmiles: async (t) => { asked.push(t); return t; },
      deps: { read: async () => new Uint8Array(), found: async () => [], smiles: async (m) => m, contains: async (_q, s) => s.map(() => false) },
      index: { read: async () => ({ version: 1, files: {} }) as never, write: async () => {} },
      open: async () => {},
      lastFolder: { get: () => '/f', set: () => {} },
    };
    document.body.replaceChildren();
    const w = new FindInFilesWindow(host);
    // (a compound named "c1", then benzene's SMILES typed over the box: c1:ccccc1, textbook)
    await w.open({ smiles: 'CC', label: 'c1' });
    const q = document.querySelector<HTMLInputElement>('input[aria-label=Structure]')!;
    q.value = 'c1:ccccc1';
    q.dispatchEvent(new Event('input', { bubbles: true }));
    await w.search();
    expect(asked).toEqual(['c1:ccccc1']);
  });

  it('still takes the name off when only the space after it was deleted', async () => {
    const asked: string[] = [];
    const host: FindInFilesHost = {
      flash: () => {},
      pickFolder: async () => '/f',
      listFolder: async () => ({ files: [], complete: true }),
      selected: async () => 'nothing selected',
      // (ethanol, CCO, is read; the name in front of it is not a structure)
      toSmiles: async (t) => { asked.push(t); return t === 'CCO' ? t : { error: 'not a structure' }; },
      deps: { read: async () => new Uint8Array(), found: async () => [], smiles: async (m) => m, contains: async (_q, s) => s.map(() => false) },
      index: { read: async () => ({ version: 1, files: {} }) as never, write: async () => {} },
      open: async () => {},
      lastFolder: { get: () => '/f', set: () => {} },
    };
    document.body.replaceChildren();
    const w = new FindInFilesWindow(host);
    await w.open({ smiles: 'CC', label: 'Compound 5' });
    const q = document.querySelector<HTMLInputElement>('input[aria-label=Structure]')!;
    q.value = 'Compound 5:CCO';
    q.dispatchEvent(new Event('input', { bubbles: true }));
    await w.search();
    // (read once, without the name: the name itself is never looked up)
    expect(asked).toEqual(['CCO']);
  });
});
