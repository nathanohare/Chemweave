// @vitest-environment jsdom
// The Draw tab's ink: the Pen, the Highlighter and the ink eraser in the drawing, how ink takes
// colors and widths, the stylus setting, and ink saved and read back.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc, type Shape } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { parseSettings, DEFAULT_SETTINGS } from '../src/settings';
import { defaultInkLooks, inkLine, inkShape, isInk, lineNear, parseInkLooks, thinLine, type Stroke } from '../src/design/ink';
import { inkOptions } from '../src/ui/draw-tab';
import { shapeHit, shapePorts } from '../src/objects';
import { flatten, inkOutline } from '../src/design/geo';
import { stackItems } from '../src/editor/stacking';
import { checkDrawing } from '../src/accessibility';
import { paintObjects, pickObjectLook } from '../src/format-painter';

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
  const fire = (type: string, x: number, y: number, o: { pen?: boolean; button?: number; buttons?: number; id?: number } = {}) => {
    const e = new MouseEvent(type, { clientX: x, clientY: y, button: o.button ?? 0, buttons: o.buttons ?? 1, bubbles: true, cancelable: true });
    Object.assign(e, { pointerId: o.id ?? 1, pointerType: o.pen ? 'pen' : 'mouse' });
    overlay.dispatchEvent(e);
  };
  const stroke = (pts: [number, number][], o: { pen?: boolean; button?: number; buttons?: number } = {}) => {
    fire('pointerdown', ...pts[0], o);
    for (const p of pts.slice(1)) fire('pointermove', ...p, o);
    fire('pointerup', ...pts[pts.length - 1], { ...o, buttons: 0 });
  };
  const ink = () => [...doc.shapes.values()].filter(isInk);
  return { doc, ed, overlay, fire, stroke, ink };
}
const zigzag: [number, number][] = [[100, 100], [120, 140], [140, 100], [160, 140]];

describe('the ink tools in the drawing', () => {
  it('draws a line of ink as one step of Undo, where the pen went', () => {
    const { doc, ed, stroke, ink } = setup();
    ed.setTool('ink-pen');
    stroke(zigzag);
    stroke([[200, 100], [220, 100]]);
    expect(ink()).toHaveLength(2);
    const line = inkLine(ink()[0])!;
    expect(line.width).toBe(defaultInkLooks().pen.width);
    line.pts.forEach((p, i) => { expect(p.x).toBeCloseTo(zigzag[i][0], 1); expect(p.y).toBeCloseTo(zigzag[i][1], 1); });
    doc.undo();
    expect(ink()).toHaveLength(1);
    doc.redo();
    expect(ink()).toHaveLength(2);
    // (ink stays ink)
    expect(doc.atoms.size + doc.bonds.size).toBe(0);
  });
  it('draws a dot, and two quick dots do not count as a double-click', () => {
    const { ed, overlay, fire, ink } = setup();
    ed.setTool('ink-pen');
    for (let i = 0; i < 2; i++) { fire('pointerdown', 50, 50); fire('pointerup', 50, 50); }
    const opened = vi.spyOn(ed, 'editGeoText');
    overlay.dispatchEvent(new MouseEvent('dblclick', { clientX: 50, clientY: 50, bubbles: true }));
    expect(ink()).toHaveLength(2);
    expect(opened).not.toHaveBeenCalled();
  });
  it('gives the Highlighter its own look, and changes only the ink selected when some is', () => {
    const { doc, ed, stroke, ink } = setup();
    ed.setTool('ink-highlighter');
    ed.setInkLook('highlighter', { color: '#ff8ad8', width: 16 });
    stroke(zigzag);
    const h = ink()[0];
    expect([h.fillColor, h.transparency, inkLine(h)!.width]).toEqual(['#ff8ad8', 0.5, 16]);
    expect(ed.inkLooks.pen).toEqual(defaultInkLooks().pen);
    ed.setTool('select');
    ed.sel.shapes.add(h.id);
    expect(ed.inkNow().pen).toBe('highlighter');
    ed.setInkLook('highlighter', { width: 4 });
    ed.setInkLook('highlighter', { transparency: 0 });
    const now = inkLine(doc.shapes.get(h.id)!)!;
    expect(now.width).toBe(4);
    now.pts.forEach((p, i) => expect(Math.hypot(p.x - zigzag[i][0], p.y - zigzag[i][1])).toBeLessThan(0.05));
    expect(doc.shapes.get(h.id)!.transparency).toBeUndefined();
    expect(ed.inkLooks.highlighter.width).toBe(16);
  });
  it('erases ink only, every line a drag passes, as one step', () => {
    const { doc, ed, stroke, ink } = setup();
    ed.setTool('ink-pen');
    stroke([[100, 100], [100, 200]]);
    stroke([[150, 100], [150, 200]]);
    stroke([[400, 100], [400, 200]]);
    doc.edit('Set', () => { doc.addAtom(125, 150); });
    doc.edit('Set', () => { doc.addShape({ kind: 'rect', x1: 110, y1: 120, x2: 140, y2: 180, filled: true }); });
    ed.setTool('ink-eraser');
    // (a fast sweep: two points far apart)
    stroke([[80, 150], [200, 150]]);
    expect(ink()).toHaveLength(1);
    expect(doc.atoms.size).toBe(1);
    expect(doc.shapes.size).toBe(2);
    doc.undo();
    expect(ink()).toHaveLength(3);
  });
  it('erases mirrored ink where it is drawn, and a new width keeps it mirrored', () => {
    const { doc, ed, stroke, ink } = setup();
    ed.setTool('ink-pen');
    stroke([[100, 100], [100, 160], [160, 160]]);
    doc.edit('Flip', () => { doc.updateShape(ink()[0].id, { flipH: true }); });
    // (the corner was at the bottom left and is now at the bottom right)
    const corner = () => inkLine(ink()[0])!.pts[1];
    expect(corner().x).toBeCloseTo(160, 0);
    ed.setTool('select');
    ed.sel.shapes.add(ink()[0].id);
    ed.setInkLook('pen', { width: 6 });
    expect([inkLine(ink()[0])!.width, Math.round(corner().x)]).toEqual([6, 160]);
    ed.setTool('ink-eraser');
    stroke([[100, 110], [101, 110]]);
    expect(ink()).toHaveLength(1);
    stroke([[160, 110], [161, 110]]);
    expect(ink()).toHaveLength(0);
  });
  it('erases dragged ink with the drawing Eraser too, and leaves locked and hidden ink', () => {
    const { doc, ed, stroke, ink } = setup();
    ed.setTool('ink-pen');
    for (const x of [100, 150, 200]) stroke([[x, 100], [x, 200]]);
    doc.edit('Set', () => { doc.updateShape(ink()[1].id, { locked: true }); });
    ed.setTool('eraser');
    stroke([[80, 150], [120, 150], [250, 150]]);
    expect(ink().map((s) => s.locked)).toEqual([true]);
  });
  it('takes a press back whole when the system or a second finger ends it', () => {
    const { doc, ed, fire, ink } = setup();
    ed.setTool('ink-pen');
    fire('pointerdown', 10, 10); fire('pointermove', 40, 40);
    ed.abandonPress();
    fire('pointerup', 40, 40, { buttons: 0 });
    expect(ink()).toHaveLength(0);
    // an eraser press the system takes away before it moves leaves no step open
    ed.setTool('ink-eraser');
    fire('pointerdown', 10, 10);
    fire('pointercancel', 10, 10, { buttons: 0 });
    doc.edit('Add', () => { doc.addAtom(0, 0); });
    doc.undo();
    expect(doc.atoms.size).toBe(0);
  });
  it('lets a stylus draw ink whatever the tool only when asked, and never with the mouse', () => {
    const { doc, ed, stroke, ink } = setup();
    ed.setTool('bond-single');
    stroke([[100, 100], [140, 100]], { pen: true });
    expect([doc.bonds.size, ink().length]).toEqual([1, 0]);
    ed.options.penInk = true;
    stroke([[100, 200], [140, 200]], { pen: true });
    expect([doc.bonds.size, ink().length]).toEqual([1, 1]);
    stroke([[100, 300], [140, 300]]);
    expect([doc.bonds.size, ink().length]).toEqual([2, 1]);
  });
  it('erases ink with the eraser end of a stylus, whatever the tool', () => {
    const { doc, ed, stroke, ink } = setup();
    ed.setTool('ink-pen');
    stroke([[100, 100], [100, 200]]);
    ed.setTool('bond-single');
    stroke([[80, 150], [120, 150]], { pen: true, button: 5, buttons: 32 });
    expect([ink().length, doc.bonds.size]).toEqual([0, 0]);
  });
  it('puts the pen down on Esc', () => {
    const { ed } = setup();
    ed.setTool('ink-pen');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(ed.toolName).toBe('select');
  });
});

describe('ink as a shape', () => {
  const stroke: Stroke = { tool: 'pen', color: '#1e5bd8', width: 2, pts: zigzag.map(([x, y]) => ({ x, y })) };
  const make = () => { const doc = new Doc(); return { doc, s: doc.edit('Ink', () => doc.addShape(inkShape(stroke)!)) }; };
  const now = (doc: Doc, s: Shape) => doc.shapes.get(s.id)!;

  it('has one color, whichever color of it is set', () => {
    const { doc, s } = make();
    doc.edit('Set', () => { doc.updateShape(s.id, { color: '#e53935' }); });
    expect(now(doc, s)).toMatchObject({ color: '#e53935', fillColor: '#e53935' });
    doc.edit('Set', () => { doc.updateShape(s.id, { filled: true, fillColor: '#2e8b57' }); });
    expect(now(doc, s)).toMatchObject({ color: '#2e8b57', fillColor: '#2e8b57' });
    // (black is kept as no color at all for lines and text)
    doc.edit('Set', () => { doc.updateShape(s.id, { color: undefined }); });
    expect(now(doc, s).fillColor).toBe('#000000');
  });
  it('stays seen with No Fill, and takes an outline width as its own', () => {
    const { doc, s } = make();
    doc.edit('Set', () => { doc.updateShape(s.id, { filled: false }); });
    doc.edit('Set', () => { doc.updateShape(s.id, { lineWidth: 5 }); });
    expect(now(doc, s)).toMatchObject({ filled: true, lineWidth: 0 });
    expect(inkLine(now(doc, s))!.width).toBe(5);
  });
  it('is hit on its line, not in the box round it', () => {
    const s = { ...inkShape(stroke)!, id: 1 } as Shape;
    expect(shapeHit(s, { x: 110, y: 120 }, 1)).toBe(true);
    expect(shapeHit(s, { x: 120, y: 105 }, 1)).toBe(false);
    expect(shapeHit(s, { x: 500, y: 500 }, 1)).toBe(false);
  });
  it('comes back from a saved drawing the same', () => {
    const { doc, s } = make();
    const h = doc.edit('Ink', () => doc.addShape(inkShape({ ...stroke, tool: 'highlighter', color: '#ffeb3b', width: 12 })!));
    const back = readCdxml(writeCdxml(doc)).doc;
    // (saved back to front, the highlighter first)
    const got = [...back.shapes.values()].filter(isInk).sort((p, q) => (q.name === 'Ink' ? 1 : 0) - (p.name === 'Ink' ? 1 : 0));
    expect(got).toHaveLength(2);
    for (const [was, is] of [[s, got[0]], [h, got[1]]] as const) {
      expect([is.geo, is.fillColor, is.transparency, is.name]).toEqual([was.geo, was.fillColor, was.transparency, was.name]);
      expect(is.x1).toBeCloseTo(was.x1, 1);
      expect(is.y2).toBeCloseTo(was.y2, 1);
    }
  });
});

/** Whether a point is inside an outline filled by winding (as a canvas fills). */
function wound(steps: ReturnType<typeof inkOutline>, p: { x: number; y: number }): boolean {
  let n = 0;
  for (const ring of flatten(steps)) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      if ((a.y <= p.y) !== (b.y <= p.y) && (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x > p.x) n += b.y > a.y ? 1 : -1;
    }
  }
  return n !== 0;
}

describe('ink drawn and picked as wide as the pen (review)', () => {
  const lines: Record<string, [number, number][]> = {
    'a W': [[0, 0], [30, 80], [60, 0], [90, 80], [120, 0]], 'an L': [[0, 0], [0, 80], [90, 80]], 'back and forth': [[0, 0], [100, 2], [0, 4], [100, 6]],
    'short steps round a tight turn': [[0, 0], [40, 0], [44, 1], [47, 4], [48, 8], [47, 12], [44, 15], [40, 16], [0, 16]], 'a dot': [[5, 5]],
  };
  for (const [name, at] of Object.entries(lines)) {
    it(`fills ${name} right out to its edges, and no further`, () => {
      const pts = at.map(([x, y]) => ({ x, y })), out = inkOutline(pts, 24);
      for (let x = -20; x <= 140; x += 3.1) {
        for (let y = -20; y <= 100; y += 3.1) {
          const near = lineNear(pts, 24, { x, y }, -0.6), far = !lineNear(pts, 24, { x, y }, 1.5);
          if (near) expect(wound(out, { x, y }), `${x},${y} is on the line`).toBe(true);
          if (far) expect(wound(out, { x, y }), `${x},${y} is off the line`).toBe(false);
        }
      }
    });
  }
  it('is picked at its ends and its corners', () => {
    const doc = new Doc();
    const s = doc.edit('Ink', () => doc.addShape(inkShape({ tool: 'highlighter', color: '#ffeb3b', width: 12, pts: [{ x: 100, y: 100 }, { x: 200, y: 100 }, { x: 200, y: 180 }] })!));
    for (const p of [{ x: 103, y: 100 }, { x: 102, y: 103 }, { x: 200, y: 100 }, { x: 197, y: 104 }]) expect(shapeHit(s, p, 2)).toBe(true);
    expect(shapeHit(s, { x: 150, y: 140 }, 2)).toBe(false);
  });
  it('keeps a damaged file\'s ink to a sane width and inside its box', () => {
    const box = { kind: 'geo' as const, x1: 0, y1: 0, x2: 10, y2: 10 };
    for (const w of ['1e308', 'Infinity', '5000']) expect(inkLine({ ...box, geo: `ink:${w}:0,0,10000,10000` })!.width).toBeLessThanOrEqual(100);
    expect(inkLine({ ...box, geo: 'ink:2:5000,5000,-99999999,1e99' })!.pts).toEqual([{ x: 5, y: 5 }, { x: 0, y: 10 }]);
  });
});

describe('ink among the other things on the page (review)', () => {
  const ink = (tool: 'pen' | 'highlighter') => inkShape({ tool, color: '#ff0000', width: 4, pts: [{ x: 10, y: 10 }, { x: 60, y: 60 }] })!;
  it('puts pen ink in front of everything, and highlighter ink between the pictures and the structures', () => {
    const doc = new Doc();
    doc.edit('Set', () => {
      doc.addShape(ink('highlighter')); doc.addShape(ink('pen'));
      doc.addAtom(20, 20);
      doc.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 80, y2: 80, src: 'data:,' });
      doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 80, y2: 80 });
    });
    const order = stackItems(doc).map((it) => (it.kind === 'shape' ? doc.shapes.get(it.ids[0])!.name ?? doc.shapes.get(it.ids[0])!.kind : it.kind));
    expect(order).toEqual(['picture', 'rect', 'Highlighter ink', 'structure', 'Ink']);
  });
  it('is no background for text, and no place for an arrow to stick', () => {
    const doc = new Doc();
    doc.edit('Set', () => {
      doc.addCaption({ x: 30, y: 30, runs: [{ text: 'Text' }] });
      doc.addShape(inkShape({ tool: 'pen', color: '#111111', width: 2, pts: [{ x: 0, y: 0 }, { x: 90, y: 0 }, { x: 90, y: 60 }, { x: 0, y: 60 }, { x: 0, y: 0 }] })!);
    });
    expect(checkDrawing(doc, { captionBox: () => ({ x1: 30, y1: 20, x2: 50, y2: 32 }) }).filter((i) => i.rule === 'contrast')).toEqual([]);
    expect(shapePorts([...doc.shapes.values()][0])).toBeNull();
  });
  it('takes no fills, outlines or effects, and the Format Painter gives it and takes from it only a color', () => {
    const doc = new Doc();
    const { a, b } = doc.edit('Set', () => ({ a: doc.addShape(ink('highlighter')), b: doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 9, y2: 9, color: '#0000ff', lineWidth: 1 }) }));
    const only = (id: number) => ({ atoms: [], bonds: [], captions: [], arrows: [], shapes: [id] });
    const get = (id: number) => doc.shapes.get(id)!;
    doc.edit('Look', () => { doc.updateShape(a.id, { fill: 'gradient', fill2: '#00ff00', shadow: true, bold: true }); });
    expect([get(a.id).fill, get(a.id).fill2, get(a.id).shadow, get(a.id).bold]).toEqual([undefined, undefined, undefined, undefined]);
    const from = pickObjectLook(doc, only(b.id))!;
    doc.edit('Paint', () => { paintObjects(doc, only(a.id), from); });
    expect([inkLine(get(a.id))!.width, get(a.id).transparency, get(a.id).fillColor]).toEqual([4, 0.5, '#0000ff']);
    doc.edit('Red', () => { doc.updateShape(a.id, { color: '#ff0000' }); });
    const back = pickObjectLook(doc, only(a.id))!;
    doc.edit('Paint', () => { paintObjects(doc, only(b.id), back); });
    expect([get(b.id).lineWidth, get(b.id).color, !!get(b.id).filled]).toEqual([1, '#ff0000', false]);
  });
  it('is chosen by a lasso drawn close round a slanted line', () => {
    const { doc, ed, stroke } = setup();
    doc.edit('Set', () => { doc.addShape(ink('pen')); });
    ed.setTool('lasso');
    stroke([[0, 8], [8, 0], [30, 20], [70, 60], [60, 70], [20, 30], [0, 8]]);
    expect(ed.sel.shapes.size).toBe(1);
  });
  it('leaves the lines of a crystal structure or an energy diagram to the Eraser tool', () => {
    const { doc, ed, stroke } = setup();
    doc.edit('Set', () => {
      const part = doc.addShape({ ...ink('pen'), name: 'Bond' });
      doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 90, y2: 90, energy: {} as never, frame: { atoms: [], captions: [], arrows: [], shapes: [part.id], padX: 0, padY: 0, fit: false } });
    });
    ed.setTool('ink-eraser');
    stroke([[30, 40], [40, 30]]);
    expect(doc.shapes.size).toBe(2);
  });
});

describe('the pen, the hand and the selection (review)', () => {
  it('sets the pen, not ink selected before it was picked or brought back by Redo', () => {
    const { doc, ed, stroke, ink } = setup();
    ed.setTool('ink-pen');
    stroke(zigzag);
    ed.setTool('select');
    ed.sel.shapes.add(ink()[0].id);
    ed.setTool('ink-highlighter');
    expect(ed.sel.shapes.size).toBe(0);
    expect(ed.inkNow().pen).toBe('highlighter');
    ed.sel.shapes.add(ink()[0].id);
    ed.setInkLook('highlighter', { color: '#5ee0ff' });
    expect([ink()[0].fillColor, ed.inkLooks.highlighter.color]).toEqual([defaultInkLooks().pen.color, '#5ee0ff']);
    expect(doc.shapes.size).toBe(1);
  });
  it('is not bent or ended by a palm or a mouse that moves while the pen draws', () => {
    const { ed, overlay, fire, ink } = setup();
    const touch = (type: string, x: number, y: number, id = 7) => {
      const e = new MouseEvent(type, { clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, cancelable: true });
      Object.assign(e, { pointerId: id, pointerType: 'touch' });
      overlay.dispatchEvent(e);
    };
    ed.setTool('ink-pen');
    fire('pointerdown', 100, 100, { pen: true });
    touch('pointerdown', 200, 300); touch('pointerdown', 260, 300, 8);
    fire('pointermove', 130, 100, { pen: true });
    touch('pointermove', 200, 340); touch('pointermove', 300, 380, 8);
    expect(ed.r.view).toMatchObject({ ox: 0, oy: 0, scale: 1 });
    fire('pointermove', 300, 300, { id: 2 }); fire('pointerup', 300, 300, { id: 2, buttons: 0 });
    fire('pointermove', 160, 100, { pen: true });
    fire('pointerup', 160, 100, { pen: true, buttons: 0 });
    expect(ink()).toHaveLength(1);
    expect(Math.max(...inkLine(ink()[0])!.pts.map((p) => Math.abs(p.y - 100)))).toBeLessThan(0.1);
    // (the palm still down once the pen lifts moves nothing; a finger put down after it pans)
    touch('pointermove', 200, 360); touch('pointerup', 200, 360); touch('pointerup', 300, 380, 8);
    expect(ed.r.view).toMatchObject({ ox: 0, oy: 0, scale: 1 });
    touch('pointerdown', 50, 50, 9); touch('pointermove', 50, 80, 9);
    expect(ed.r.view).toMatchObject({ ox: 0, oy: 30 });
  });
  it('still loops round things with Lasso Select when the pen always draws ink', () => {
    const { ed, stroke, ink } = setup();
    ed.options.penInk = true;
    ed.setTool('lasso');
    stroke(zigzag, { pen: true });
    expect(ink()).toHaveLength(0);
  });
});

describe('thinning a line', () => {
  it('drops points on the line between their neighbors and keeps every turn', () => {
    const pts = Array.from({ length: 101 }, (_, i) => ({ x: i, y: i <= 50 ? 0 : i - 50 }));
    expect(thinLine(pts, 0.1)).toEqual([pts[0], pts[50], pts[100]]);
  });
  it('stays within the tolerance on a curve, and takes a very long line', () => {
    const pts = Array.from({ length: 60000 }, (_, i) => ({ x: 100 * Math.cos(i / 500), y: 100 * Math.sin(i / 500) }));
    const thin = thinLine(pts, 0.1);
    expect(thin.length).toBeLessThan(6000);
    // (the sagitta of each chord of the circle: r − √(r² − (c/2)²))
    for (let i = 1; i < thin.length; i++) {
      const half = Math.hypot(thin[i].x - thin[i - 1].x, thin[i].y - thin[i - 1].y) / 2;
      expect(100 - Math.sqrt(100 * 100 - half * half)).toBeLessThan(0.11);
    }
  });
});

describe('the pens as saved', () => {
  it('reads them back, and anything wrong as the usual', () => {
    expect(parseSettings(null).inkLooks).toEqual(DEFAULT_SETTINGS.inkLooks);
    const mine = { pen: { color: '#123456', width: 3.5, transparency: 0.25 }, highlighter: { color: '#5ee0ff', width: 24, transparency: 0.75 } };
    const s = parseSettings(JSON.stringify({ penInk: true, inkLooks: mine }));
    expect([s.penInk, s.inkLooks]).toEqual([true, mine]);
    expect(parseInkLooks({ pen: { color: 'url(x)', width: -1, transparency: 'a' }, highlighter: 5 })).toEqual(defaultInkLooks());
    expect(parseInkLooks({ pen: { width: 1e9, transparency: 1 } })).toEqual(defaultInkLooks());
  });
});

describe('the Ink group', () => {
  it('shows the pen in use, lists a width of its own, and says what was picked', () => {
    const row = document.createElement('div');
    let now = { pen: 'pen' as 'pen' | 'highlighter', look: { color: '#1e5bd8', width: 1.7, transparency: 0 } };
    const set = vi.fn();
    const show = inkOptions(row, { now: () => now, set, snap: () => false, setSnap: vi.fn(), canConvert: () => false, convert: vi.fn() });
    expect(row.querySelector('[aria-pressed="true"]')?.getAttribute('aria-label')).toBe('Blue');
    const width = row.querySelector<HTMLSelectElement>('[data-ink="width"]')!;
    expect(width.selectedOptions[0].textContent).toBe('1.7 pt');
    width.value = '5';
    width.dispatchEvent(new Event('change'));
    expect(set).toHaveBeenCalledWith('pen', { width: 5 });
    now = { pen: 'highlighter', look: defaultInkLooks().highlighter };
    show();
    row.querySelector<HTMLButtonElement>('[aria-label="Pink"]')!.click();
    expect(set).toHaveBeenLastCalledWith('highlighter', { color: '#ff8ad8' });
  });
});
