// @vitest-environment jsdom
//
// Paste from a menu where the browser refuses or shows only part of the clipboard, room for arrowheads in
// Arrange, an SI project's drawing style, and documents: text pasted into a box, links under a filled box,
// and zooming beside an original picture. The clipboard is made up; no chemistry values are checked.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { docMode } from './doc-mode-harness';
import { plainMeasure } from '../src/chem/reaction';
import { applyArrange, planArrange } from '../src/chem/scheme-arrange';
import type { DocFile } from '../src/document/doc-file';
import { objectRun } from '../src/document/document';
import * as clipboard from '../src/io/clipboard';
import { Doc } from '../src/model';
import { siDrawingStyle } from '../src/si/drawing-style';
import { ACS_1996 } from '../src/style';
import type { TextLayout } from '../src/text/layout';

/** The browser's clipboard, holding these (an Error: named, and not given). */
const board = (...held: Record<string, string | Error>[]): string[] => {
  const asked: string[] = [];
  const items = held.map((data) => ({ types: Object.keys(data), getType: async (t: string) => { const v = data[t]; if (v instanceof Error) throw v; return { text: async () => v, arrayBuffer: async () => new TextEncoder().encode(v).buffer }; } }));
  vi.stubGlobal('navigator', { clipboard: { read: async () => { asked.push('read'); return items; }, readText: async () => { asked.push('readText'); return ''; } } });
  return asked;
};
const no = async () => { throw new DOMException('Read permission denied.', 'NotAllowedError'); };
/** A drawing copied here; `refused`: the browser takes no copy. */
const copied = async (refused = false): Promise<void> => {
  const doc = new Doc();
  doc.edit('Draw', () => { doc.addAtom(0, 0, 8); });
  vi.stubGlobal('ClipboardItem', class { });
  vi.stubGlobal('navigator', { clipboard: { write: refused ? no : async () => undefined } });
  await clipboard.copyDrawing(doc, false);
  expect(clipboard.copyWasRefused()).toBe(refused);
};
afterEach(() => { clipboard.forgetCopy(); vi.unstubAllGlobals(); });

describe('Paste from a menu', () => {
  it('does not bring back the last drawing when the browser refuses and the person has been in another window', async () => {
    for (const refusing of [{ read: no, readText: no }, { readText: no }]) {
      await copied();
      vi.stubGlobal('navigator', { clipboard: refusing });
      // (nothing else can have been copied since: still that drawing)
      expect((await clipboard.readWebMenu()).kind).toBe('drawing');
      window.dispatchEvent(new Event('blur'));
      expect((await clipboard.readWebMenu()).kind).toBe('nothing');
      // (a drawing copied after coming back is what the clipboard holds again)
      await copied();
      vi.stubGlobal('navigator', { clipboard: refusing });
      expect((await clipboard.readWebMenu()).kind).toBe('drawing');
    }
  });
  it('does not ask for the clipboard when the last copy never reached it', async () => {
    await copied(true);
    const asked = board({ 'text/plain': 'older' });
    expect((await clipboard.readWebMenu()).kind).toBe('drawing');
    expect(asked).toEqual([]);
  });
  it('takes HTML with no text beside it, not the last drawing', async () => {
    await copied();
    board({ 'text/html': '<hr>' });
    expect(await clipboard.readWebMenu()).toEqual({ kind: 'nothing', html: '<hr>' });
    board({ 'text/html': new Error('DataError') });
    expect((await clipboard.readWebMenu()).kind).toBe('nothing');
  });
  it('takes the next kind of picture when the first can not be read', async () => {
    board({ 'image/webp': new Error('DataError'), 'image/svg+xml': '<svg/>' });
    expect(await clipboard.readWebMenu()).toMatchObject({ kind: 'picture', mime: 'image/svg+xml' });
  });
});

describe('Arrange, with long arrowheads', () => {
  /** How long each arrow is, along its curve. */
  const lengths = (n: number, how: object): number[] => {
    const doc = new Doc();
    doc.style = { ...ACS_1996, arrowHeadLength: 60 };
    const m = plainMeasure(doc), atoms = new Set<number>();
    doc.edit('Draw', () => { for (let i = 0; i < n; i++) { const a = doc.addAtom(100 * i, 0, 6), b = doc.addAtom(100 * i + 14, 0, 8); doc.addBond(a.id, b.id, 1); atoms.add(a.id).add(b.id); } });
    applyArrange(doc, m, planArrange(doc, m, { atoms, captions: new Set(), arrows: new Set(), shapes: new Set() } as never, how as never)!);
    return [...doc.arrows.values()].map((r) => {
      const chord = Math.hypot(r.head.x - r.tail.x, r.head.y - r.tail.y), t = Math.abs(r.sweep ?? 0) * (Math.abs(r.sweep ?? 0) > 7 ? Math.PI / 180 : 1);
      return t > 1e-3 ? chord * (t / 2) / Math.sin(t / 2) : chord;
    });
  };
  it('makes room for the head on the arrow that turns down to the next row', () => {
    const all = lengths(4, { kind: 'snake', perRow: 2 });
    expect(all).toHaveLength(3);
    for (const l of all) expect(l).toBeGreaterThan(60);
  });
  it('makes room for the heads round a cycle', () => {
    const all = lengths(3, { kind: 'cycle' });
    expect(all).toHaveLength(3);
    for (const l of all) expect(l).toBeGreaterThan(60);
  });
});

describe('The drawing style of an SI project', () => {
  it('leaves out a chain angle of nothing, and text sizes that are no share of the others', () => {
    const style = (drawing_style: object) => siDrawingStyle({ drawing_style } as never), usual = siDrawingStyle({});
    const bad = style({ chainAngle: 0, captionSizeRatio: 0, arrowTextSizeRatio: 40 });
    expect([bad.chainAngle, bad.captionSizeRatio, bad.arrowTextSizeRatio]).toEqual([usual.chainAngle, usual.captionSizeRatio, usual.arrowTextSizeRatio]);
    expect(style({ chainAngle: 109, captionSizeRatio: 0.8, arrowTextSizeRatio: 1.2 })).toMatchObject({ chainAngle: 109, captionSizeRatio: 0.8, arrowTextSizeRatio: 1.2 });
  });
});

describe('Text with a citation in it, copied from the document', () => {
  it('keeps the size and font given by hand when it is pasted into a text box', async () => {
    let clip: { text?: string; html?: string } = {};
    const { f, ta, dm } = await docMode({ runs: [{ text: 'Big', size: 20, font: 'Georgia' }, { text: ' plain' }, objectRun(1, {}), objectRun(2, {})], paras: [{}],
      references: [{ id: 'r1', type: 'article', title: 'A Title', authors: ['Doe, J.'], year: '2020' }],
      objects: { 1: { kind: 'cite', refs: ['r1'] }, 2: { kind: 'textbox', runs: [{ text: 'Box ' }], w: 150 } } } as never, { readPaste: async () => clip, flash: () => {} });
    const paste = async (from: number, to: number) => {
      f.ed.select(from, to);
      const set: Record<string, string> = {}, e = new Event('copy', { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'clipboardData', { value: { setData: (k: string, v: string) => { set[k] = v; }, getData: () => '', types: [], files: [] } });
      ta.dispatchEvent(e);
      clip = { text: set['text/plain'], html: set['text/html'] };
      f.editBox(2)!.setCaret(4);
      await dm.paste(null);
      f.endBox();
      const runs = (f.t.objects[2] as { runs: { text: string; size?: number; font?: string }[] }).runs.map((r) => [r.text, r.size, r.font]);
      f.ed.undo();
      return runs;
    };
    const big = ['Big', 20, 'Georgia'];
    // (as the same text with no citation in it does)
    expect(await paste(0, 9)).toContainEqual(big);
    expect(await paste(0, 10)).toContainEqual(big);
  }, 60000);
});

describe('A compound number under a text box that floats over it', () => {
  interface Inside { siUi: { follow(id: number): void }; view: { scroller: HTMLElement; toDoc(x: number, y: number): { x: number; y: number }; toScreen(x: number, y: number): { x: number; y: number } } }
  const middle = (lay: TextLayout, obj: number) => {
    for (const l of lay.lines) for (const g of l.pieces) if (g.obj === obj) return { x: g.x + g.w / 2, y: l.y - 2 };
    throw new Error('not laid out');
  };
  /** What a Ctrl+click at the number follows, and what the pointer says there; `dx`: how far left of the number the box starts. */
  const at = async (box: object, dx = 30): Promise<[number | null, boolean]> => {
    const t = { runs: [{ text: 'See ' }, objectRun(5, {}), objectRun(3, {})], paras: [{}], siLink: { path: '/si/project.json', title: 'Project SI' }, objects: { 5: { kind: 'seq', name: 'Compound', si: { '': 'c-1' } } } };
    const float = (x: number, y: number) => ({ wrap: 'front', x, y, xFrom: 'page', yFrom: 'page' });
    const plain = await docMode({ ...t, objects: { ...t.objects, 3: { kind: 'textbox', runs: [], w: 60, h: 60, float: float(400, 400) } } } as never);
    const p = middle(plain.f.layout().text, 5);
    const { dm, f } = await docMode({ ...t, objects: { ...t.objects, 3: { kind: 'textbox', runs: [], w: 60, h: 60, float: float(p.x - dx, p.y - dx), ...box } } } as never);
    const inside = dm as unknown as Inside, s = inside.view.scroller;
    expect(middle((f as DocFile).layout().text, 5)).toEqual(p);
    for (const k of ['clientWidth', 'clientHeight']) Object.defineProperty(s, k, { value: 5000, configurable: true });
    s.setPointerCapture = () => undefined;
    let followed: number | null = null;
    vi.spyOn(inside.siUi, 'follow').mockImplementation((id) => { followed = id; });
    const zero = inside.view.toDoc(0, 0), one = inside.view.toDoc(1, 1), where = { clientX: (p.x - zero.x) / (one.x - zero.x), clientY: (p.y - zero.y) / (one.y - zero.y), bubbles: true, cancelable: true, button: 0, ctrlKey: true };
    s.dispatchEvent(new PointerEvent('pointermove', { ...where, buttons: 0 }));
    const told = !!s.title;
    s.dispatchEvent(new PointerEvent('pointerdown', { ...where, buttons: 1 }));
    return [followed, told];
  };
  it('is not followed or told of where the box or shape is filled', async () => {
    expect(await at({ fill: '#ffffff' })).toEqual([null, false]);
    expect(await at({ fill: '#ffffff', geo: 'ellipse' })).toEqual([null, false]);
  }, 60000);
  it('is where the box has no fill, and beside the edge of a circle', async () => {
    expect(await at({})).toEqual([5, true]);
    expect(await at({ fill: '#ffffff', geo: 'ellipse' }, 3)).toEqual([5, true]);
  }, 60000);
});

describe('Zooming beside an original picture', () => {
  it('keeps the point under the pointer where it is', async () => {
    const { dm } = await docMode({ runs: [{ text: 'A' }], paras: [{}] });
    const view = (dm as unknown as { view: { zoom: number; scroller: HTMLElement; setZoom(z: number, at?: { x: number; y: number }): void; toDoc(x: number, y: number): { x: number; y: number } } }).view;
    Object.defineProperty(view.scroller, 'clientWidth', { value: 1200, configurable: true });
    const el = document.createElement('div');
    dm.comments.extras = () => [{ el, y: 0, width: 600 * view.zoom + 22, widthAt: (z) => 600 * z + 22 }];
    view.setZoom(0.1);
    dm.comments.update();
    const before = view.toDoc(150, 100);
    view.setZoom(0.9, { x: 150, y: 100 });
    const after = view.toDoc(150, 100);
    expect([after.x, after.y].map((v) => +v.toFixed(3))).toEqual([before.x, before.y].map((v) => +v.toFixed(3)));
  }, 60000);
});
