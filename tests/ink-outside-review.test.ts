// @vitest-environment jsdom
// Ink copied, stacked among ordered objects, erased and ended: what an outside review of the Draw tab found.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc, type Shape } from '../src/model';
import { Editor } from '../src/editor/editor';
import { addInk, restack, stackItems } from '../src/editor/stacking';
import { POINTS } from '../src/editor/arrange';
import { Renderer } from '../src/render/renderer';
import { soundContents } from '../src/io/clip-check';
import { inkLine, inkShape, isInk } from '../src/design/ink';
import { NEWMAN_LOOK, putNewman, type NewmanData } from '../src/design/newman';
import { newPlate, putPlate } from '../src/design/plates';
import { Deck } from '../src/deck/deck';
import { readPptx } from '../src/io/pptx-read';
import { writePptx } from '../src/io/pptx-write';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';

const emptySel = () => ({ atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() });
const noop = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => new DOMMatrix()
    : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : noop),
  set: () => true,
});
class FakePath { moveTo() {} lineTo() {} arc() {} closePath() {} addPath() {} rect() {} ellipse() {} bezierCurveTo() {} quadraticCurveTo() {} }
beforeAll(() => { vi.stubGlobal('Path2D', FakePath); (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx; });

function setup() {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  overlay.setPointerCapture = () => {};
  const doc = new Doc();
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  Object.assign(ed.r.view, { ox: 0, oy: 0, scale: 1 });
  const fire = (type: string, x: number, y: number, o: { kind?: string; button?: number; buttons?: number; id?: number } = {}) => {
    const e = new MouseEvent(type, { clientX: x, clientY: y, button: o.button ?? 0, buttons: o.buttons ?? (type === 'pointerup' ? 0 : 1), bubbles: true, cancelable: true });
    Object.assign(e, { pointerId: o.id ?? 1, pointerType: o.kind ?? 'mouse' });
    overlay.dispatchEvent(e);
  };
  const add = (x: number, more: Partial<Shape> = {}) => doc.edit('Ink', () => doc.addShape({ ...line([[x, 100], [x, 200]]), ...more }));
  const ink = () => [...doc.shapes.values()].filter(isInk);
  return { doc, ed, fire, add, ink };
}
const line = (pts: [number, number][], tool: 'pen' | 'highlighter' = 'pen') => inkShape({ tool, color: '#ff0000', width: 4, pts: pts.map(([x, y]) => ({ x, y })) })!;
const names = (doc: Doc) => stackItems(doc).map((it) => (it.kind === 'shape' ? doc.shapes.get(it.ids[0])!.name ?? doc.shapes.get(it.ids[0])!.kind : it.kind));
const across: [number, number][] = [[10, 10], [60, 60]];

describe('ink on the clipboard', () => {
  it.each(['pen', 'highlighter'] as const)('a drawing with %s ink is taken when pasted', (tool) => {
    const doc = new Doc();
    doc.edit('Ink', () => { addInk(doc, line(across, tool)); });
    expect(soundContents(JSON.parse(JSON.stringify(doc.contents())))?.shapes).toHaveLength(1);
  });
});

describe('ink among objects put in an order', () => {
  const ordered = () => {
    const doc = new Doc();
    doc.edit('Set', () => {
      doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 80, y2: 80, filled: true });
      const a = doc.addAtom(20, 20);
      doc.addCaption({ x: 30, y: 30, runs: [{ text: 'Text' }] });
      restack(doc, { ...emptySel(), atoms: new Set([a.id]) }, 'front');
    });
    return doc;
  };
  it('puts highlighter ink under the structures and text, pen ink over them, however often', () => {
    const doc = ordered();
    doc.edit('Ink', () => { for (const t of ['highlighter', 'pen', 'highlighter'] as const) addInk(doc, line(across, t)); });
    expect(names(doc)).toEqual(['rect', 'Highlighter ink', 'Highlighter ink', 'caption', 'structure', 'Ink']);
  });
  it('puts highlighter ink over a picture it is drawn on that is in front of text, and not over one elsewhere', () => {
    const doc = ordered();
    doc.edit('Front', () => {
      for (const x of [0, 300]) { const s = doc.addShape({ kind: 'picture', x1: x, y1: 0, x2: x + 80, y2: 80, src: 'data:,' }); restack(doc, { ...emptySel(), shapes: new Set([s.id]) }, 'front'); }
      addInk(doc, line(across, 'highlighter'));
    });
    expect(names(doc)).toEqual(['rect', 'caption', 'structure', 'picture', 'Highlighter ink', 'picture']);
  });
});

describe('ink erased and ended', () => {
  it('leaves ink in a hidden ChemDraw object', () => {
    const { ed, fire, add, ink } = setup();
    add(100, { ole: { hidden: true } as never });
    ed.setTool('ink-eraser');
    fire('pointerdown', 80, 150); fire('pointermove', 120, 150); fire('pointerup', 120, 150);
    expect(ink()).toHaveLength(1);
  });
  it.each([['the Ink Eraser', 'ink-eraser'], ['the Eraser', 'eraser']])('a second pointer leaves no erase by %s open', (_n, tool) => {
    const { doc, ed, fire, add, ink } = setup();
    add(100); add(300);
    ed.setTool(tool);
    fire('pointerdown', 80, 150); fire('pointermove', 120, 150);
    // (another pointer presses, moves over the other line and lifts, then the first lifts)
    fire('pointerdown', 500, 500, { id: 2, kind: 'pen' }); fire('pointerup', 500, 500, { id: 2, kind: 'pen' });
    fire('pointermove', 320, 150); fire('pointerup', 320, 150);
    expect(ink()).toHaveLength(1);
    doc.edit('Add', () => { doc.addAtom(0, 0); });
    doc.undo();
    expect([doc.atoms.size, ink().length]).toEqual([0, 1]);
    doc.undo();
    expect(ink()).toHaveLength(2);
  });
  it('a mouse pressed while the pen draws does not end the line', () => {
    const { ed, fire, ink } = setup();
    ed.setTool('ink-pen');
    fire('pointerdown', 100, 100, { kind: 'pen', id: 5 }); fire('pointermove', 130, 100, { kind: 'pen', id: 5 });
    fire('pointerdown', 400, 400); fire('pointerup', 400, 400);
    fire('pointermove', 160, 130, { kind: 'pen', id: 5 }); fire('pointerup', 160, 130, { kind: 'pen', id: 5 });
    expect(ink()).toHaveLength(1);
    expect(inkLine(ink()[0])!.pts).toHaveLength(3);
  });
  it('a palm the system takes back does not end a dot the pen is making', () => {
    const { ed, fire, ink } = setup();
    ed.setTool('ink-pen');
    fire('pointerdown', 100, 100, { kind: 'pen', id: 1 });
    fire('pointercancel', 300, 300, { kind: 'touch', id: 2 });
    fire('pointerup', 100, 100, { kind: 'pen', id: 1 });
    expect(ink()).toHaveLength(1);
  });

  it('Esc calls off a press that has not moved', () => {
    const { ed, fire, add, ink } = setup();
    add(100);
    for (const tool of ['ink-pen', 'ink-eraser']) {
      ed.setTool(tool);
      fire('pointerdown', 100, 150);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      fire('pointerup', 100, 150);
      expect(ink()).toHaveLength(1);
      expect(ed.toolName).toBe(tool);
    }
  });
  it('goes to where the pen was let go', () => {
    const { ed, fire, ink } = setup();
    ed.setTool('ink-pen');
    fire('pointerdown', 100, 100); fire('pointermove', 130, 100); fire('pointerup', 150, 120);
    const pts = inkLine(ink()[0])!.pts;
    expect([Math.round(pts[2].x), Math.round(pts[2].y)]).toEqual([150, 120]);
  });
  it('a click a command waits for draws and erases nothing', () => {
    const { ed, fire, add, ink } = setup();
    add(100);
    ed.focalPicking = true;
    ed.setTool('ink-eraser');
    ed.focalPicking = true;
    fire('pointerdown', 100, 150); fire('pointerup', 100, 150);
    expect(ink()).toHaveLength(1);
  });
  it('a damaged color does not stop the Draw tab', () => {
    const { ed, add } = setup();
    const s = add(100);
    (s as { fillColor: unknown }).fillColor = 7;
    (s as { color: unknown }).color = {};
    ed.sel.shapes.add(s.id);
    expect(ed.inkNow().look.color).toBe('#000000');
  });
});

describe('ink drawn over a figure made from data', () => {
  const hs = [0, 120, 240].map((angle, atom) => ({ atom, angle, label: 'H', size: 0 }));
  const newman: NewmanData = { kind: 'newman', front: hs, back: hs, turn: 60, conformer: 0, source: 'stable', look: structuredClone(NEWMAN_LOOK) };
  const figures: [string, (doc: Doc, id?: number) => number][] = [
    ['Newman projection', (doc, id) => putNewman(doc, POINTS, newman, { x: 200, y: 200 }, id)],
    ['TLC plate', (doc, id) => putPlate(doc, POINTS, newPlate('tlc', 14.4), { x: 200, y: 200 }, id)],
  ];
  const files: [string, (doc: Doc) => Promise<Doc>][] = [
    ['.cdxml', async (doc) => readCdxml(writeCdxml(doc)).doc],
    ['.pptx', async (doc) => {
      const d = new Deck(new Doc()), back = new Doc();
      d.load([d.makeSlide('blank', doc.contents())], d.size, d.master);
      back.restoreContents(readPptx(await writePptx({ size: d.size, master: d.master, slides: d.slides.map((x, i) => ({ layout: x.layout, doc: d.docOf(i), notes: x.notes })) }, { async picture() { return null; }, async svgToPng() { return new Uint8Array(); } })).slides[0].contents);
      return back;
    }],
  ];
  it.each(files.flatMap(([ext, reopen]) => figures.map(([name, put]) => [name, ext, put, reopen] as const)))('stays when a %s is drawn again after its %s file is reopened', async (_n, _e, put, reopen) => {
    const doc = new Doc();
    doc.edit('Set', () => {
      const f = doc.shapes.get(put(doc))!, x = (f.x1 + f.x2) / 2, y = (f.y1 + f.y2) / 2;
      addInk(doc, line([[x - 5, y - 5], [x + 5, y + 5]]));
    });
    const back = await reopen(doc);
    const frame = [...back.shapes.values()].find((s) => s.newman || s.plate)!;
    back.edit('Again', () => { put(back, frame.id); });
    expect([...back.shapes.values()].filter(isInk)).toHaveLength(1);
  });
});
