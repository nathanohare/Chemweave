// @vitest-environment jsdom
//
// The width, height and middle handles of a curved arrow: the cases an outside review of the first
// version found (shallow arcs, half ellipses, half heads, deleted arrows, Shift with the arrow tool).

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc, type Arrow } from '../src/model';
import { angleOfRatio, arcRatio, arcSpan, arrowEllipse, arrowHandles, arrowMid, dragArrowHandle, ellipseArrow, spanArrow } from '../src/objects';
import { mirrorBend } from '../src/chem/pins';
import { modifierHints, type HintState } from '../src/editor/cursor-aids';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import type { Vec } from '../src/geom';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
window.requestAnimationFrame = () => 0;
beforeAll(() => {
  const noop = () => undefined;
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
      : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : noop),
    set: () => true,
  });
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
  Object.assign(Element.prototype, { setPointerCapture: noop, releasePointerCapture: noop, hasPointerCapture: () => false });
});
afterEach(() => { document.body.innerHTML = ''; });

const DEG = Math.PI / 180;
const LOOK = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 } as const;
const arc = (deg: number, more: object = {}) => ({ ...LOOK, id: 1, tail: { x: 0, y: 0 }, head: { x: 60, y: 0 }, sweep: deg * DEG, ...more }) as unknown as Arrow;
const at = (r: Arrow, which: string) => arrowHandles(r).find((h) => h.which === which)!.at;
const change = (r: Arrow, p: Partial<Arrow>) => ({ ...r, ...p }) as Arrow;
const wide = (r: Arrow, ratio: number) => { const s = arcSpan(r)!; return change(r, spanArrow(r, { ...s, angle: angleOfRatio(s, ratio) })); };

function editor(doc: Doc) {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  document.body.append(host);
  host.append(scene, overlay);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const p = ed as any;
  p.r.view.scale = 1; p.r.view.x = 0; p.r.view.y = 0;
  const fire = (type: string, q: Vec, more: object = {}) => {
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: q.x, clientY: q.y, button: 0, buttons: type === 'pointerup' ? 0 : 1, ...more });
    Object.defineProperty(e, 'pointerId', { value: 1 }); Object.defineProperty(e, 'pointerType', { value: 'mouse' });
    overlay.dispatchEvent(e);
  };
  const place = (q: Vec) => { const s = p.docPoint({ clientX: 0, clientY: 0 }), t = p.docPoint({ clientX: 100, clientY: 0 }), k = 100 / (t.x - s.x); return { x: (q.x - s.x) * k, y: (q.y - s.y) * k }; };
  return { p, fire, place };
}

describe('curved arrow handles', () => {
  it('a shallow arc widens past a circle without sticking to it', () => {
    for (const deg of [10, 30, 90]) for (const ratio of [1.25, 2, 4]) {
      const r = arc(deg), e = wide(r, ratio), h = at(e, 'ea');
      expect(arcRatio(arcSpan(change(e, dragArrowHandle(e, 'ea', h, false)))!) / ratio).toBeCloseTo(1, 1);
    }
    // and still snaps when it nearly is one
    const near = wide(arc(90), 1.05);
    expect(dragArrowHandle(near, 'ea', at(near, 'ea'), false).bez).toBeUndefined();
  });

  it('half an ellipse has its handles on its curve and stays on its side, either way round, and in a file', () => {
    for (const sweep of [Math.PI, -Math.PI]) for (const [u, v] of [[{ x: 30, y: 0 }, { x: 0, y: 10 }], [{ x: 0, y: 30 }, { x: 10, y: 0 }]]) for (const t0 of [0, Math.PI]) {
      const doc = new Doc();
      const r = doc.edit('a', () => doc.addArrow({ ...LOOK, ...ellipseArrow({ x: 100, y: 100 }, u, v, t0, sweep) } as never)) as unknown as Arrow;
      const mid = arrowMid(r), s = arcSpan(r)!, top = { x: s.mid.x + s.top.x, y: s.mid.y + s.top.y };
      expect(Math.hypot(top.x - mid.x, top.y - mid.y)).toBeLessThan(0.1);
      const same = change(r, dragArrowHandle(r, 'eb', at(r, 'eb'), true));
      expect(Math.hypot(arrowMid(same).x - mid.x, arrowMid(same).y - mid.y)).toBeLessThan(0.1);
      const back = [...readCdxml(writeCdxml(doc)).doc.arrows.values()][0], off = (a: Arrow) => ({ x: arrowMid(a).x - (a.tail.x + a.head.x) / 2, y: arrowMid(a).y - (a.tail.y + a.head.y) / 2 });
      expect(Math.hypot(off(back).x - off(r).x, off(back).y - off(r).y)).toBeLessThan(0.2);
    }
  });

  it('an arrow widened to just past half an ellipse keeps its width and height handles', () => {
    for (let k = -8; k <= 8; k++) {
      const e = change(arc(90), ellipseArrow({ x: 30, y: 0 }, { x: 40, y: 0 }, { x: 0, y: 15 }, 0.2, Math.PI + k * 1e-6));
      expect(arrowEllipse(e)).not.toBeNull();
      expect(arrowHandles(e).map((h) => h.which)).toContain('ea');
    }
  });

  it('Width/Height of a leaning ellipse changes smoothly as it turns', () => {
    let last: number | null = null;
    // (its ends slid round the same ellipse, so the line between them turns against its axes)
    for (let deg = 0; deg <= 180; deg += 2) {
      const e = change(arc(90), ellipseArrow({ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 0, y: 20 }, deg * DEG, 2.2));
      const now = arcRatio(arcSpan(e)!);
      if (last !== null) expect(Math.abs(now / last - 1)).toBeLessThan(0.1);
      last = now;
    }
  });

  it('dragging the height handle of a nearly flat arrow sideways leaves its height alone', () => {
    const e = wide(arc(2), 3), s = arcSpan(e)!, h = at(e, 'eb');
    expect(Math.hypot(s.top.x, s.top.y)).toBeLessThan(1);
    const now = arcSpan(change(e, dragArrowHandle(e, 'eb', { x: h.x + 5, y: h.y }, true)))!;
    expect(now.top.y).toBeCloseTo(s.top.y, 3);
  });

  /** A curved arrow in an editor, selected, with the select or curved arrow tool. */
  const picked = (tool: object, more: object = {}) => {
    const doc = new Doc();
    const id = doc.edit('a', () => doc.addArrow({ ...LOOK, tail: { x: 100, y: 100 }, head: { x: 160, y: 100 }, sweep: 1.4, ...more } as never).id);
    const x = editor(doc);
    x.p.tool = tool;
    x.p.sel.arrows.add(id);
    return { doc, id, ...x, now: () => doc.arrows.get(id)! };
  };

  it('a half head on the tail comes back when the bend is dragged across and back', () => {
    const { fire, place, now } = picked({ kind: 'select' }, { headStyle: 'full', tailStyle: 'halfLeft' });
    const m = arrowMid(now()), over = { x: 130, y: 200 - m.y };
    fire('pointerdown', place(m));
    fire('pointermove', place(over));
    expect(now().tailStyle).toBe('halfRight');
    fire('pointermove', place({ x: 131, y: m.y }));
    expect(now().tailStyle).toBe('halfLeft');
    fire('pointerup', place(m));
  });

  it('Shift on the middle dot with a curved arrow tool bends the arrow in steps instead of drawing another', () => {
    const { doc, fire, place, now } = picked({ kind: 'arrow', style: { sweep: 2 } });
    const m = arrowMid(now());
    fire('pointerdown', place(m), { shiftKey: true });
    fire('pointermove', place({ x: m.x, y: m.y + (m.y > 100 ? 8 : -8) }), { shiftKey: true });
    fire('pointerup', place({ x: m.x, y: m.y + (m.y > 100 ? 8 : -8) }), { shiftKey: true });
    expect(doc.arrows.size).toBe(1);
    expect(now().sweep).not.toBeCloseTo(1.4, 3);
    expect((Math.abs(now().sweep) / DEG) % 15).toBeCloseTo(0, 6);
  });

  it('pressing Ctrl after deleting the arrow whose handle was under the pointer is no error', () => {
    const { doc, id, p } = picked({ kind: 'select' });
    p.lastHover = { onRotate: false, tilt: null, handle: { kind: 'arrow', id, which: 'ea', at: { x: 0, y: 0 } }, h: null };
    doc.edit('Delete', () => doc.removeArrow(id));
    expect(() => p.showPointer(true)).not.toThrow();
  });

  it('a deep arc\'s width handle doesn\'t stick to a circle over a long way', () => {
    for (const deg of [270, 300]) {
      const r = arc(deg), h = at(r, 'ea');
      expect(dragArrowHandle(r, 'ea', { x: h.x - 2, y: h.y }, false).bez).toBeDefined();
      expect(dragArrowHandle(r, 'ea', { x: h.x - 1, y: h.y }, false).bez).toBeUndefined();
    }
  });

  it('an ellipse stays one when its arrow is flipped, mirrored or reversed', () => {
    // (from a file, off the middle of the line between its ends)
    const e = change(arc(90), ellipseArrow({ x: 100, y: 100 }, { x: 40, y: 5 }, { x: -2.5, y: 20 }, 0.3, 2.2));
    expect(arrowEllipse(e)).not.toBeNull();
    const mirrored = change(e, mirrorBend(e));
    expect(arrowEllipse(mirrored)).not.toBeNull();
    expect(arcRatio(arcSpan(mirrored)!)).toBeCloseTo(arcRatio(arcSpan(e)!), 6);
    for (const how of ['reverse', 'flip'] as const) {
      const { doc, id, p, now } = picked({ kind: 'select' }, { ...e, id: undefined, headStyle: 'full' }), was = arrowMid(now());
      if (how === 'reverse') { p.reverseArrows(); expect(arrowMid(now())).toEqual({ x: expect.closeTo(was.x, 6), y: expect.closeTo(was.y, 6) }); }
      else { p.sel.arrows.add(id); p.flip('h'); }
      expect(arrowEllipse(now())).not.toBeNull();
      expect(arrowHandles(now()).map((x) => x.which)).toContain('ea');
      doc.undo();
      expect(arrowEllipse(now())).not.toBeNull();
    }
  });

  it('exactly half an ellipse in a file goes anticlockwise for a positive angle', () => {
    // (the sign rule of ChemDraw's own arc in tests/chemdraw-arc-ellipse.test.ts: AngularSize 200 from the right end goes over the top)
    for (const [deg, side] of [[180, -1], [-180, 1]] as const) {
      const one = `<arrow id="5" ArrowheadHead="Full" ArrowheadType="Solid" Head3D="25 60 0" Tail3D="95 60 0" Center3D="60 60 0" MajorAxisEnd3D="95 60 0" MinorAxisEnd3D="60 85.4 0" AngularSize="${deg}"/>`;
      const r = [...readCdxml(`<?xml version="1.0"?><CDXML><page id="1">${one}</page></CDXML>`).doc.arrows.values()][0];
      expect(Math.sign(arrowMid(r).y - r.tail.y)).toBe(side);
    }
  });

  it('Shift over the picked arrow\'s middle dot doesn\'t offer to branch from it', () => {
    const { id, p, now } = picked({ kind: 'arrow', style: { sweep: 2 } });
    const over = (which: string) => { p.lastHover = { onRotate: false, tilt: null, handle: { kind: 'arrow', id, which, at: arrowMid(now()) }, h: { kind: 'arrow', id } }; p.hover = { kind: 'arrow', id }; return p.hintState().over; };
    expect(over('mid')).toBeNull();
    expect(over('ea')).toBe('arrow');
  });

  it('the middle dot\'s key hints say what each key does for a straight and a curved arrow', () => {
    const hint = (straight: boolean) => modifierHints({ tool: 'select', drag: 'handle', handle: { kind: 'arrow', which: 'mid', straight }, fixedAngles: false, fixedLength: false } as unknown as HintState, { shift: false, alt: false, ctrl: false } as never).map((h) => h.key);
    expect(hint(true)).toEqual(['Alt']);
    expect(hint(false)).toEqual(['Shift']);
  });
});
