// @vitest-environment jsdom
//
// An oxonium ion beside a mechanism arrow: its lone pair gives way to an arrow from one of its O–H bonds (the
// deprotonation that ends an SN1 with water), and hydronium on its own is written H3O+, with the charge by the oxygen.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { arrowPath, isLonePair, pairsOn, pushArrow } from '../src/chem/mechanism';
import { chargeSpot } from '../src/chem/charge-signs';
import { drawPairs, pairCount } from '../src/chem/lone-pairs';
import { labelBonds, labelDir, labelSpec } from '../src/chem/labels';
import { plainMeasure } from '../src/chem/reaction';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { dist, type Vec } from '../src/geom';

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

const L = new Doc().style.bondLength, DEG = Math.PI / 180;

/** tert-Butyl alcohol protonated, cut down to a carbon and the oxygen's two drawn hydrogens, turned by `turn` degrees. */
function oxonium(turn: number) {
  const doc = new Doc();
  const at = doc.edit('build', () => {
    const o = doc.addAtom(200, 200, 8, { charge: 1 }).id;
    const on = (t: number, z: number) => doc.addBond(o, doc.addAtom(200 + L * Math.cos((t + turn) * DEG), 200 + L * Math.sin((t + turn) * DEG), z).id, 1).id;
    on(180, 6); on(-60, 1);
    return { o, bond: on(60, 1) };
  });
  return { doc, m: plainMeasure(doc), ...at };
}
function open(doc: Doc) {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  document.body.append(host);
  host.append(scene, overlay);
  Object.assign(overlay, { setPointerCapture: () => undefined, releasePointerCapture: () => undefined, hasPointerCapture: () => false });
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  const v = (ed as unknown as { r: { view: { scale: number; ox: number; oy: number } } }).r.view;
  v.scale = 4; v.ox = 0; v.oy = 0;
  const send = (type: string, p: Vec) => {
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: p.x * v.scale, clientY: p.y * v.scale, button: 0, buttons: type === 'pointerup' ? 0 : 1 });
    Object.assign(e, { pointerId: 1, pointerType: 'mouse' });
    overlay.dispatchEvent(e);
  };
  return { ed, drag: (a: Vec, b: Vec) => { send('pointermove', a); send('pointerdown', a); send('pointermove', { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }); send('pointermove', b); send('pointerup', b); } };
}
/** How near the one arrow drawn comes to the one lone pair, in points. */
const apart = (doc: Doc, o: number) => {
  const [s] = pairsOn(doc, o).filter(isLonePair), c = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
  return Math.min(...arrowPath([...doc.arrows.values()][0], 40).map((p) => dist(p, c)));
};

describe('an arrow from an O–H bond onto an oxonium that shows its lone pair', () => {
  it('never runs over the pair, whichever way the ion is turned, and undoes in one step', () => {
    for (let turn = 0; turn < 360; turn += 45) {
      const { doc, m, o, bond } = oxonium(turn);
      doc.edit('pair', () => { drawPairs(doc, m, o, pairCount(doc, o)); });
      const was = JSON.stringify(pairsOn(doc, o)), e = open(doc);
      const b = doc.bonds.get(bond)!, p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!;
      e.ed.setTool('arrow-curved');
      e.drag({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, { x: 200, y: 200 });
      expect(doc.arrows.size).toBe(1);
      expect(pairsOn(doc, o).filter(isLonePair)).toHaveLength(1);
      expect(apart(doc, o)).toBeGreaterThan(2.5);
      doc.undo();
      expect(doc.arrows.size).toBe(0);
      expect(JSON.stringify(pairsOn(doc, o))).toBe(was);
    }
  });

  it('goes round a pair put there by hand, which stays', () => {
    const { doc, m, o, bond } = oxonium(0);
    // (15° off where the program would put it)
    doc.edit('pair', () => { drawPairs(doc, m, o, 1, { x: Math.cos(15 * DEG), y: Math.sin(15 * DEG) }); });
    const was = JSON.stringify(pairsOn(doc, o)), e = open(doc);
    const b = doc.bonds.get(bond)!, q = doc.atoms.get(b.a2)!;
    e.ed.setTool('arrow-curved');
    e.drag({ x: (200 + q.x) / 2, y: (200 + q.y) / 2 }, { x: 200, y: 200 });
    expect(doc.arrows.size).toBe(1);
    expect(JSON.stringify(pairsOn(doc, o))).toBe(was);
    expect(apart(doc, o)).toBeGreaterThan(2);
  });

  it('is kept clear of by a pair drawn after it', () => {
    const { doc, m, o, bond } = oxonium(0);
    const p = pushArrow(doc, m, { kind: 'bond', id: bond }, { kind: 'atom', id: o })!;
    doc.edit('arrow', () => { doc.addArrow({ headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5, tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), ...(p.ellipse ? { ellipse: p.ellipse } : {}) }); });
    doc.edit('pair', () => { drawPairs(doc, m, o, 1); });
    expect(apart(doc, o)).toBeGreaterThan(2.5);
  });
});

describe('hydronium on its own', () => {
  const dir = (doc: Doc, id: number) => {
    const a = doc.atoms.get(id)!, spec = labelSpec(a.z, a.label, a.charge, a.isotope, doc.valenceSum(id), doc.degree(id), !a.hideCharge, !!a.showCarbon)!;
    return labelDir(spec, labelBonds(doc, a), a.just);
  };
  it('is written H3O+, and OH3+ when set to the right; water is H2O; ammonium and a bonded OH2+ run to the right', () => {
    const doc = new Doc();
    const id = doc.edit('build', () => {
      const lone = (z: number, more: object = {}) => doc.addAtom(100, 100, z, more).id;
      const c = lone(6), oc = doc.addAtom(100 + L, 100, 8, { charge: 1 }).id;
      doc.addBond(c, oc, 1);
      return { h3o: lone(8, { charge: 1 }), set: lone(8, { charge: 1, just: 'right' }), water: lone(8), nh4: lone(7, { charge: 1 }), oc };
    });
    expect([id.h3o, id.set, id.water, id.nh4, id.oc].map((x) => dir(doc, x))).toEqual(['left', 'right', 'left', 'right', 'right']);
  });

  it('is saved in a CDXML file as H3O+, told to run left, and opens again as an automatic label', () => {
    const doc = new Doc();
    doc.edit('build', () => { doc.addAtom(100, 100, 8, { charge: 1 }); doc.addAtom(160, 100, 8, { charge: 1, just: 'right' }); });
    const xml = writeCdxml(doc);
    expect([...xml.matchAll(/LabelDisplay="(\w+)"[\s\S]*?>(H3O\+|OH3\+)</g)].map((x) => [x[1], x[2]])).toEqual([['Right', 'H3O+'], ['Left', 'OH3+']]);
    const back = readCdxml(xml), read = (back as unknown as { doc?: Doc }).doc ?? (back as unknown as Doc);
    expect([...read.atoms.values()].map((a) => a.just)).toEqual(['auto', 'right']);
  });
});

describe('a circled charge put on an atom', () => {
  it('goes up and to the right of a cation\'s carbon and of hydronium\'s oxygen, with room for an arrowhead at the carbon', () => {
    const doc = new Doc();
    const [c, o] = doc.edit('build', () => {
      const mid = doc.addAtom(100, 100, 6, { charge: 1, hideCharge: true }).id;
      for (const sg of [1, -1]) doc.addBond(mid, doc.addAtom(100 + sg * L * Math.cos(30 * DEG), 100 + L / 2, 6).id, 1);
      return [mid, doc.addAtom(200, 100, 8, { charge: 1, hideCharge: true }).id];
    });
    for (const id of [c, o]) {
      const at = chargeSpot(doc, plainMeasure(doc), id, 4.5), a = doc.atoms.get(id)!;
      expect(at.x).toBeGreaterThan(a.x + 0.1 * L);
      expect(at.y).toBeLessThan(a.y - 0.1 * L);
      expect(dist(at, a)).toBeLessThan(L);
    }
    expect(dist(chargeSpot(doc, plainMeasure(doc), c, 4.5), doc.atoms.get(c)!)).toBeGreaterThan(0.5 * L);
  });
});
