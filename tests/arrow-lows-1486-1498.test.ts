// @vitest-environment jsdom
//
// Curved arrow fixes from a review of the canvas code: pins on atoms in a straight line, a charge sign
// moved off its label in Draw Next Intermediate, arrows and hidden figures, long labels in large type,
// hydrogens an arrow is stuck to, undo while an arrow is drawn through points, and the size of a
// small loop's head. Drawings are built here; the chemistry is textbook (acetonitrile, an E2
// elimination, trimethylammonium), and only drawing geometry and formal charges are checked.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc, type Arrow, type Shape } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { arrowPath, pushArrow, pushPins, type PushArrow } from '../src/chem/mechanism';
import { makePin, pinPoint } from '../src/chem/pins';
import { removableHydrogens } from '../src/chem/hydrogens';
import { productDrawing, readPushes } from '../src/chem/push-electrons';
import { arrowEllipse, ellipseArrow } from '../src/objects';
import { atomMargin } from '../src/style';
import { applyCharge, Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
window.requestAnimationFrame = () => 0;
beforeAll(() => {
  // (jsdom has no canvas: one that draws nothing and measures every character 5 units wide)
  const noop = () => undefined;
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
      : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : noop),
    set: () => true,
  });
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
});
afterEach(() => { document.body.innerHTML = ''; });

const L = new Doc().style.bondLength;
const LOOK = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 } as const;
const add = (doc: Doc, p: PushArrow, more: Partial<Arrow> = {}): number =>
  doc.edit('arrow', () => doc.addArrow({ ...LOOK, tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p), ...more } as never).id);

function editor(doc: Doc) {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return ed as any;
}

describe('Arrow fixes', () => {
  it('a point stuck to a nitrile\'s carbon stays on its side of the straight line wherever the molecule goes', () => {
    // acetonitrile, C–C≡N in a line at 30°
    const doc = new Doc();
    const u = { x: Math.cos(Math.PI / 6), y: -Math.sin(Math.PI / 6) }, n = { x: -u.y, y: u.x };
    const ids = doc.edit('b', () => {
      const a = [0, 1, 2].map((i) => doc.addAtom(100 + i * L * u.x, 100 + i * L * u.y, i === 2 ? 7 : 6).id);
      doc.addBond(a[0], a[1], 1); doc.addBond(a[1], a[2], 3);
      return a;
    });
    for (const side of [1, -1]) {
      const c0 = doc.atoms.get(ids[1])!;
      const pin = makePin(doc, 'atom', [ids[1]], { x: c0.x + side * 5 * n.x, y: c0.y + side * 5 * n.y })!;
      for (let k = 1; k <= 60; k++) {
        const by = { x: 0.37 * k + 1 / 3, y: -0.61 * k + 1 / 7 };
        doc.edit('move', () => { for (const id of ids) { const a = doc.atoms.get(id)!; doc.updateAtom(id, { x: a.x + by.x, y: a.y + by.y }); } });
        const c = doc.atoms.get(ids[1])!, p = pinPoint(doc, pin)!;
        expect(((p.x - c.x) * n.x + (p.y - c.y) * n.y) * side).toBeCloseTo(5, 3);
      }
    }
  });

  it('Draw Next Intermediate keeps a charge whose sign was moved off its label', () => {
    // a C=O whose electrons go onto O, in a molecule with an ammonium nitrogen whose + stands beside it
    const doc = new Doc();
    const ids = doc.edit('b', () => {
      const c = doc.addAtom(100, 100), o = doc.addAtom(100, 100 - L, 8), a = doc.addAtom(100 + 0.87 * L, 100 + L / 2);
      const n = doc.addAtom(100 + 1.73 * L, 100, 7, { charge: 1, hideCharge: true });
      const co = doc.addBond(c.id, o.id, 2);
      doc.addBond(c.id, a.id); doc.addBond(a.id, n.id);
      const plus = doc.addShape({ kind: 'symbol', symbol: 'Plus' as Shape['symbol'], x1: n.x + 8, y1: n.y - 12, x2: n.x + 12, y2: n.y - 8 });
      doc.updateShape(plus.id, { pin: makePin(doc, 'atom', [n.id], { x: n.x + 10, y: n.y - 10 })! });
      return { o: o.id, co: co.id };
    });
    const m = plainMeasure(doc);
    const r = add(doc, pushArrow(doc, m, { kind: 'bond', id: ids.co }, { kind: 'atom', id: ids.o })!);
    const next = productDrawing(doc, readPushes(doc, m, [doc.arrows.get(r)!]))!;
    const n = [...next.atoms.values()].find((a) => a.z === 7)!;
    expect(n.charge).toBe(1);
    // shown one way or the other
    expect(!n.hideCharge || [...next.shapes.values()].some((s) => s.symbol === 'Plus')).toBe(true);
  });

  it('a curved arrow takes no notice of a hidden figure\'s structure', () => {
    const make = (extra: boolean) => {
      const doc = new Doc();
      const [o, c] = doc.edit('b', () => [doc.addAtom(100, 100, 8, { charge: -1 }).id, doc.addAtom(100 + 3 * L, 100, 6, { charge: 1 }).id]);
      const alone = pushArrow(doc, plainMeasure(doc), { kind: 'atom', id: o }, { kind: 'atom', id: c })!;
      if (extra) {
        const pts = arrowPath(alone as never);
        const at = pts[Math.floor(pts.length / 2)];
        doc.edit('h', () => {
          const x = doc.addAtom(at.x, at.y, 35, {}), y = doc.addAtom(at.x + L, at.y, 35);
          doc.addBond(x.id, y.id);
          doc.addShape({ kind: 'rect', x1: at.x - 30, y1: at.y - 30, x2: at.x + 50, y2: at.y + 30, energy: {} as never, hidden: true, frame: { atoms: [x.id, y.id], captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: false } } as never);
        });
      }
      return pushArrow(doc, plainMeasure(doc), { kind: 'atom', id: o }, { kind: 'atom', id: c })!;
    };
    expect(make(true)).toEqual(make(false));
  });

  it('a curved arrow to a long label in large type stops outside its text', () => {
    const doc = new Doc();
    doc.style = { ...doc.style, labelSize: 24 } as never;
    const [n, e] = doc.edit('b', () => [doc.addAtom(400, 100, 8, { charge: -1 }).id, doc.addAtom(100, 100, 6, { label: 'CO2CH2CH2CH2CH3' }).id]);
    const m = plainMeasure(doc);
    const boxes = m.atomBoxes(doc.atoms.get(e)!);
    // (the label does reach past 60 points from its atom, where the search used to stop)
    expect(Math.max(...boxes.map((b) => b.x2)) - 100).toBeGreaterThan(60);
    for (const { tail, head } of [pushArrow(doc, m, { kind: 'atom', id: e }, { kind: 'atom', id: n })!, pushArrow(doc, m, { kind: 'atom', id: n }, { kind: 'atom', id: e })!]) {
      // (the boxes less the margin round the letters: a head stops the same small space from the letters themselves)
      const g = atomMargin(doc.style, doc.atoms.get(e)!);
      for (const p of [tail, head]) for (const b of boxes) expect(p.x < b.x1 + g || p.x > b.x2 - g || p.y < b.y1 + g || p.y > b.y2 - g).toBe(true);
    }
  });

  it('hiding hydrogens keeps the one an elimination\'s arrows are drawn on', () => {
    const doc = new Doc();
    const ids = doc.edit('b', () => {
      const a = doc.addAtom(100, 100), b = doc.addAtom(100 + 0.87 * L, 100 - L / 2), br = doc.addAtom(100 + 0.87 * L, 100 - 1.5 * L, 35);
      const h = doc.addAtom(100, 100 - L, 1), h2 = doc.addAtom(100 - 0.87 * L, 100 + L / 2, 1), o = doc.addAtom(100 - 2 * L, 100 - 1.6 * L, 8, { charge: -1 });
      const ch = doc.addBond(a.id, h.id); const ab = doc.addBond(a.id, b.id);
      doc.addBond(b.id, br.id); doc.addBond(a.id, h2.id);
      return { h: h.id, h2: h2.id, o: o.id, ch: ch.id, ab: ab.id };
    });
    const m = plainMeasure(doc);
    const all = [...doc.atoms.keys()];
    expect(removableHydrogens(doc, all).sort()).toEqual([ids.h, ids.h2].sort());
    add(doc, pushArrow(doc, m, { kind: 'bond', id: ids.ch }, { kind: 'bond', id: ids.ab })!);
    expect(removableHydrogens(doc, all)).toEqual([ids.h2]);
  });

  it('undoing the atom an arrow is being drawn from drops the unfinished arrow', () => {
    const doc = new Doc();
    const ed = editor(doc);
    const o = doc.edit('Draw', () => doc.addAtom(100, 100, 8, { charge: -1 }).id);
    ed.tool = { kind: 'arrow', style: { sweep: 2, headStyle: 'full' } };
    ed.startRoute({ x: 100, y: 100 });
    expect(ed.route.from).toEqual({ kind: 'atom', id: o });
    doc.undo();
    ed.afterUndo();
    expect(ed.route).toBeNull();
    expect(() => ed.finishRoute()).not.toThrow();
    expect(doc.arrows.size).toBe(0);
  });

  it('Clean Up Arrow sizes a small loop\'s head by the arrow\'s own line, and leaves a size set by hand', () => {
    const doc = new Doc();
    const { co, o } = doc.edit('b', () => { const c = doc.addAtom(100, 100), x = doc.addAtom(100, 100 - L, 8); return { co: doc.addBond(c.id, x.id, 2).id, o: x.id }; });
    const ed = editor(doc);
    const push = pushArrow(doc, plainMeasure(doc), { kind: 'bond', id: co }, { kind: 'atom', id: o })!;
    expect(push.small).toBe(true);
    const thick: Arrow = { ...doc.arrows.get(add(doc, push, { lineWidth: 2, headLength: 14, headWidth: 4 }))! };
    const after = { ...thick, ...ed.pushPatch(thick, push) } as Arrow;
    expect(after.headLength).toBeCloseTo(14, 1);
    const own = { ...thick, headLength: 9.3, headWidth: 4.1 };
    const kept = { ...own, ...ed.pushPatch(own, push) } as Arrow;
    expect([kept.headLength, kept.headWidth]).toEqual([9.3, 4.1]);
    // no longer a small loop: the usual size again
    const far = { ...push, small: undefined } as PushArrow;
    const usual = { ...thick, ...ed.pushPatch(thick, far) } as Arrow;
    expect(usual.headLength!).toBeGreaterThan(14);
  });

  it('turning an arc over or reversing it keeps it an arc of its ellipse', () => {
    for (const how of ['bend', 'flip', 'reverse'] as const) {
      const doc = new Doc();
      const r = ellipseArrow({ x: 100, y: 100 }, { x: 20, y: 0 }, { x: 0, y: 40 }, Math.PI, Math.PI);
      const id = doc.edit('arrow', () => doc.addArrow({ ...LOOK, ...r } as never).id);
      const other = doc.edit('a', () => doc.addAtom(200, 130, 8).id);
      const ed = editor(doc);
      ed.sel.arrows = new Set([id]);
      expect(arrowEllipse(doc.arrows.get(id)!)).toBeTruthy();
      if (how === 'bend') ed.flipArrowBend(); else if (how === 'reverse') ed.reverseArrows(); else { ed.sel.atoms = new Set([other]); ed.flip('h'); }
      const now = doc.arrows.get(id)!;
      expect(now.bez).not.toEqual(r.bez);
      expect(arrowEllipse(now)).toBeTruthy();
    }
  });

  it('a circled charge is placed round its atom as the charge leaves it, clear of a hydrogen it adds', () => {
    // (a trisubstituted nitrogen given a plus becomes an ammonium N with one H)
    const doc = new Doc();
    const n = doc.edit('b', () => {
      const a = doc.addAtom(100, 100, 7).id;
      for (const w of [30, 150, 270]) doc.addBond(a, doc.addAtom(100 + L * Math.cos((w * Math.PI) / 180), 100 + L * Math.sin((w * Math.PI) / 180), 6).id, 1);
      return a;
    });
    const seen: unknown[] = [];
    doc.edit('Charge', () => applyCharge(doc, n, 1, true, (a) => { seen.push(a.charge, !!a.hideCharge); return { x: a.x, y: a.y - 6 }; }));
    expect(seen).toEqual([1, true]);
  });
});
