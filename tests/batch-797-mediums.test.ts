// @vitest-environment jsdom
//
// Canvas mediums, coordinators batch #797 (picked up from [B]).

import { describe, expect, it, onTestFinished } from 'vitest';
import { Doc, type Arrow } from '../src/model';
import { Renderer } from '../src/render/renderer';
import { chordPoint } from '../src/objects';
import { cleanUpMoves } from '../src/chem/cleanup';
import { linearOrders, lonePairBent } from '../src/chem/chemgeom';
import { makePin } from '../src/chem/pins';
import { Editor, removeShapeAndCharge } from '../src/editor/editor';
import { arcCenter, angleOf, fromAngle, add, sub } from '../src/geom';

const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
const priv = (o: unknown): any => o;
const arrow = (extra: Partial<Arrow> = {}): Arrow => ({
  id: 1, tail: { x: 0, y: 0 }, head: { x: 10, y: 0 }, sweep: 0, headStyle: 'full', tailStyle: 'none', headType: 'solid',
  line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 2, ...extra,
});

describe('a curved arrow whose head comes back near its tail (#797, from #720)', () => {
  it('is drawn in a tile its loop reaches, far past its short chord', () => {
    const doc = new Doc();
    const r = new Renderer(noCanvas, noCanvas);
    let n = 0;
    r.drawArrow = () => { n++; };
    // a catalytic-cycle loop: tail and head 10 pt apart, the curve's control points 8 chords out
    const a = arrow({ bez: [{ x: -2, y: 8 }, { x: 3, y: 8 }] });
    const far = chordPoint(a.tail, a.head, { x: 0.5, y: 6 });
    priv(r).drawArrowList({}, doc, [a], { x1: far.x - 5, y1: far.y - 5, x2: far.x + 5, y2: far.y + 5 });
    expect(n).toBe(1);
    // and still left out of a tile it doesn't reach
    priv(r).drawArrowList({}, doc, [a], { x1: 500, y1: 500, x2: 600, y2: 600 });
    expect(n).toBe(1);
  });
  it('a malformed curve, drawn by its sweep, is culled by its sweep (#797 review)', () => {
    const doc = new Doc();
    const r = new Renderer(noCanvas, noCanvas);
    let n = 0;
    r.drawArrow = () => { n++; };
    // three control points (a curve needs 3n − 1): drawn as its sweep, a near-circle 10 pt across
    const a = arrow({ sweep: 5, bez: [{ x: 0, y: 1 }, { x: 0.5, y: 1 }, { x: 1, y: 1 }] });
    const { center, radius } = arcCenter(a.tail, a.head, a.sweep);
    const mid = add(center, fromAngle(angleOf(sub(a.tail, center)) + a.sweep / 2, radius));
    priv(r).drawArrowList({}, doc, [a], { x1: mid.x - 1, y1: mid.y - 1, x2: mid.x + 1, y2: mid.y + 1 });
    expect(n).toBe(1);
  });
});

describe('a turned shape counts where it shows (#797, from #753)', () => {
  it('the drawing reaches as far as a picture turned 90° reaches', () => {
    const doc = new Doc();
    // a 100 × 10 pt picture turned a quarter turn about its middle (50, 5): it runs from y −45 to 55
    doc.edit('p', () => { doc.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 100, y2: 10, rot: 90, src: 'data:image/png;base64,' } as never); });
    const b = doc.bounds()!;
    expect(b.y1).toBeCloseTo(-45, 0);
    expect(b.y2).toBeCloseTo(55, 0);
    expect(b.x1).toBeCloseTo(45, 0);
  });
});

describe('Clean Up draws sulfur dioxide bent (#797, from #195)', () => {
  // SO2 is bent, O–S–O 119.5° (NIST Computational Chemistry Comparison and Benchmark Database,
  // experimental geometry of SO2, citing Herzberg, Electronic Spectra and Electronic Structure of
  // Polyatomic Molecules, 1966); CO2 is straight (180°, the same database); Clean Up draws the bent
  // one at the usual 120°.
  const angle = (z: number) => {
    const doc = new Doc();
    const ids = doc.edit('d', () => {
      const c = doc.addAtom(0, 0, z), o1 = doc.addAtom(-14, 3, 8), o2 = doc.addAtom(14, 3, 8);
      doc.addBond(c.id, o1.id, 2); doc.addBond(c.id, o2.id, 2);
      return [c.id, o1.id, o2.id];
    });
    doc.edit('Clean Up', () => { for (const [id, p] of cleanUpMoves(doc, [new Set(ids)])) doc.updateAtom(id, { x: p.x, y: p.y }); });
    const [c, a, b] = ids.map((id) => doc.atoms.get(id)!);
    const u = { x: a.x - c.x, y: a.y - c.y }, v = { x: b.x - c.x, y: b.y - c.y };
    return (Math.acos((u.x * v.x + u.y * v.y) / Math.hypot(u.x, u.y) / Math.hypot(v.x, v.y)) * 180) / Math.PI;
  };
  it('bends O=S=O and keeps O=C=O straight', () => {
    expect(angle(16)).toBeCloseTo(120, 0);
    expect(angle(6)).toBeCloseTo(180, 0);
  });
});

describe('the bent rule for two double bonds (#797 review)', () => {
  it('leaves the f-block and helium out, and the bond tool agrees with Clean Up for C and N', () => {
    // Yb (70), Lu (71) and No (102) are f-block and d-block metals with no VSEPR answer here; He has none
    for (const z of [2, 70, 71, 102]) expect(lonePairBent(z)).toBe(false);
    expect(lonePairBent(16)).toBe(true); // S of SO2
    expect(lonePairBent(6)).toBe(false); // C of CO2
    // N− with two double bonds keeps a lone pair (AX2E, bent), so the bond tool doesn't straighten it
    expect(linearOrders(7, [2, 2])).toBe(true);
    expect(linearOrders(7, [2, 2], -1)).toBe(false);
  });
});

describe('a charge sign deleted with a sign still left (#797, from #606)', () => {
  it('shows a −2 in the label when the one ⊖ left would say −1', () => {
    const doc = new Doc();
    let id = 0, s = 0;
    doc.edit('Build', () => {
      const a = doc.addAtom(100, 100, 8);
      doc.updateAtom(a.id, { label: 'O', charge: -3, hideCharge: true });
      id = a.id;
      s = doc.addShape({ kind: 'symbol', symbol: 'CircleMinus', x1: 103, y1: 89, x2: 109, y2: 95 }).id;
      doc.addShape({ kind: 'symbol', symbol: 'CircleMinus', x1: 91, y1: 89, x2: 97, y2: 95 });
    });
    doc.edit('Delete', () => removeShapeAndCharge(doc, s));
    const a = doc.atoms.get(id)!;
    expect(a.charge).toBe(-2);
    expect(a.hideCharge).toBeFalsy();
    // and the ⊖ left goes, so the label's −2 is not read with it as −3 (#797 review)
    expect([...doc.shapes.values()].filter((x) => x.symbol === 'CircleMinus')).toHaveLength(0);
  });
  it('keeps the charge hidden while the signs left show all of it', () => {
    const doc = new Doc();
    let id = 0, s = 0;
    doc.edit('Build', () => {
      const a = doc.addAtom(100, 100, 8);
      doc.updateAtom(a.id, { label: 'O', charge: -2, hideCharge: true });
      id = a.id;
      s = doc.addShape({ kind: 'symbol', symbol: 'CircleMinus', x1: 103, y1: 89, x2: 109, y2: 95 }).id;
      doc.addShape({ kind: 'symbol', symbol: 'CircleMinus', x1: 91, y1: 89, x2: 97, y2: 95 });
    });
    doc.edit('Delete', () => removeShapeAndCharge(doc, s));
    const a = doc.atoms.get(id)!;
    expect(a.charge).toBe(-1);
    expect(a.hideCharge).toBe(true);
  });
});

describe('a mechanism arrow whose pointer stops beside its target (#797, from #606)', () => {
  it('bends to the side the pointer swung out to from the line to the target, and a straight drag is no swing', () => {
    // (no canvas in the test page: a context that does nothing, text five points a character)
    const noop = () => undefined;
    const ctx: unknown = new Proxy({}, {
      get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
        : k === 'getTransform' ? () => new DOMMatrix()
        : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
        : noop),
      set: () => true,
    });
    const proto = HTMLCanvasElement.prototype as unknown as { getContext: () => unknown };
    const was = proto.getContext;
    proto.getContext = () => ctx;
    onTestFinished(() => { proto.getContext = was; host.remove(); });
    window.requestAnimationFrame = () => 0;
    const doc = new Doc();
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay);
    document.body.append(host);
    const ed = new Editor(doc, new Renderer(scene, overlay), host) as unknown as { tool: unknown; pushFor(d: unknown, p: { x: number; y: number }): { tail: { x: number; y: number }; head: { x: number; y: number }; sweep: number; bez?: unknown } | null };
    let o = 0;
    doc.edit('Build', () => {
      // the source: a long C–Si bond with its middle at (100, 100), into the C–C bond next to it
      const c = doc.addAtom(200, 70).id;
      o = doc.addBond(c, doc.addAtom(0, 130, 14).id).id;
      // the target: a C–C bond standing up, its middle level with the source's
      doc.addBond(c, doc.addAtom(200, 130).id, 1);
    });
    ed.tool = { kind: 'arrow', style: { sweep: 2 } };
    for (const way of [1, -1]) {
      // the pointer swung 8 below (way 1) or above (−1) the line from the source to the bond's middle, and
      // stopped 25 along the bond on that side: from the line to where it stopped, the swing
      // looks to be on the other side
      const d = { start: { x: 100, y: 100 }, path: [{ x: 100, y: 100 }, { x: 150, y: 100 + way * 8 }, { x: 200, y: 100 + way * 25 }], hit: { kind: 'bond', id: o }, alt: false };
      const push = ed.pushFor(d, { x: 200, y: 100 + way * 25 });
      expect(push).toBeTruthy();
      const { center, radius } = arcCenter(push!.tail, push!.head, push!.sweep);
      const mid = add(center, fromAngle(angleOf(sub(push!.tail, center)) + push!.sweep / 2, radius));
      expect(Math.sign(mid.y - (push!.tail.y + push!.head.y) / 2)).toBe(way);
    }
    // a straight drag, from the source to the far end of the bond, is no swing: the arrow takes
    // the side it takes when the pointer goes straight to the bond's middle
    const straight = (end: { x: number; y: number }) => ed.pushFor({ start: { x: 100, y: 100 }, path: [{ x: 100, y: 100 }, { x: (100 + end.x) / 2, y: (100 + end.y) / 2 }, end], hit: { kind: 'bond', id: o }, alt: false }, end);
    expect(Math.sign(straight({ x: 200, y: 125 })!.sweep)).toBe(Math.sign(straight({ x: 200, y: 100 })!.sweep));
    expect(Math.sign(straight({ x: 200, y: 75 })!.sweep)).toBe(Math.sign(straight({ x: 200, y: 100 })!.sweep));
  });
});

describe('chart arrows found once for each state of the drawing (#797, from #606)', () => {
  it('scans the shapes once for any number of arrows, and again after a change or a restored version', async () => {
    const { chartArrow } = await import('../src/chem/reaction');
    const doc = new Doc();
    const arrows: number[] = [];
    let frame = 0;
    doc.edit('Build', () => {
      for (let k = 0; k < 50; k++) arrows.push(doc.addArrow({ tail: { x: 0, y: 20 * k }, head: { x: 40, y: 20 * k }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 4, headWidth: 1.5 }).id);
      for (let k = 0; k < 50; k++) doc.addShape({ kind: 'geo', geo: 'rect', x1: 100, y1: 0, x2: 110, y2: 10, filled: false, lineWidth: 1, color: '#000000' });
      frame = doc.addShape({ kind: 'geo', geo: 'rect', x1: 0, y1: -10, x2: 1, y2: 10, filled: false, lineWidth: 0, color: '#000000', frame: { atoms: [], captions: [], arrows: [arrows[0]], shapes: [], padX: 0, padY: 0 }, torsion: {} as never }).id;
    });
    let reads = 0;
    const real = doc.shapes.values.bind(doc.shapes);
    doc.shapes.values = () => { reads++; return real(); };
    expect(arrows.filter((a) => chartArrow(doc, a))).toEqual([arrows[0]]);
    expect(reads).toBe(1);
    const v = doc.version;
    doc.edit('Chart', () => doc.updateShape(frame, { frame: { atoms: [], captions: [], arrows: [arrows[1]], shapes: [], padX: 0, padY: 0 } }));
    expect(arrows.filter((a) => chartArrow(doc, a))).toEqual([arrows[1]]);
    // (a step given up, and the counter put back: nothing worked out in between is kept)
    doc.edit('Back', () => doc.updateShape(frame, { frame: { atoms: [], captions: [], arrows: [arrows[0]], shapes: [], padX: 0, padY: 0 } }));
    doc.restoreVersion(v);
    expect(arrows.filter((a) => chartArrow(doc, a))).toEqual([arrows[0]]);
  });
});

describe('outside review of #797', () => {
  it('two charge signs deleted together each take their own charge off (−3 shown by two ⊖, both deleted, is −1)', () => {
    const doc = new Doc();
    let id = 0;
    const signs: number[] = [];
    doc.edit('Build', () => {
      const a = doc.addAtom(100, 100, 8);
      doc.updateAtom(a.id, { label: 'O', charge: -3, hideCharge: true });
      id = a.id;
      for (const x of [91, 103]) signs.push(doc.addShape({ kind: 'symbol', symbol: 'CircleMinus', x1: x, y1: 89, x2: x + 6, y2: 95, pin: makePin(doc, 'atom', [a.id], { x: x + 3, y: 92 }) ?? undefined } as never).id);
    });
    const going = new Set(signs);
    doc.edit('Delete', () => { for (const s of going) removeShapeAndCharge(doc, s, going); });
    const a = doc.atoms.get(id)!;
    expect(a.charge).toBe(-1);
    // (no sign left to show it: the label does)
    expect(a.hideCharge).toBeFalsy();
  });

  it('a radical-ion sign left after a ⊖ is deleted becomes a plain radical dot, so the charge is not shown twice', () => {
    const doc = new Doc();
    let id = 0, minus = 0, ion = 0;
    doc.edit('Build', () => {
      const a = doc.addAtom(100, 100, 8);
      doc.updateAtom(a.id, { label: 'O', charge: -3, hideCharge: true, radical: 'doublet' });
      id = a.id;
      minus = doc.addShape({ kind: 'symbol', symbol: 'CircleMinus', x1: 103, y1: 89, x2: 109, y2: 95, pin: makePin(doc, 'atom', [a.id], { x: 106, y: 92 }) ?? undefined } as never).id;
      ion = doc.addShape({ kind: 'symbol', symbol: 'RadicalAnion', x1: 91, y1: 89, x2: 97, y2: 95, pin: makePin(doc, 'atom', [a.id], { x: 94, y: 92 }) ?? undefined } as never).id;
    });
    doc.edit('Delete', () => removeShapeAndCharge(doc, minus));
    expect(doc.atoms.get(id)!.charge).toBe(-2);
    expect(doc.atoms.get(id)!.hideCharge).toBeFalsy();
    // (a plain dot at one point, stuck to its atom, as the + and − keys make it)
    expect(doc.shapes.has(ion)).toBe(false);
    const dots = [...doc.shapes.values()].filter((s) => s.symbol === 'Electron');
    expect(dots).toHaveLength(1);
    expect([dots[0].x2, dots[0].y2]).toEqual([dots[0].x1, dots[0].y1]);
    expect(dots[0].pin?.ref).toEqual([id]);
  });

  it('Clean Up bends O=S=O when the S carries a label that is just its symbol (styled, or from a file)', () => {
    const doc = new Doc();
    const ids = doc.edit('d', () => {
      const c = doc.addAtom(0, 0, 16, { label: 'S' } as never), o1 = doc.addAtom(-14, 3, 8), o2 = doc.addAtom(14, 3, 8);
      doc.addBond(c.id, o1.id, 2); doc.addBond(c.id, o2.id, 2);
      return [c.id, o1.id, o2.id];
    });
    expect(doc.atoms.get(ids[0])!.label).toBe('S');
    doc.edit('Clean Up', () => { for (const [id, p] of cleanUpMoves(doc, [new Set(ids)])) doc.updateAtom(id, { x: p.x, y: p.y }); });
    const [c, a, b] = ids.map((id) => doc.atoms.get(id)!);
    const u = { x: a.x - c.x, y: a.y - c.y }, v = { x: b.x - c.x, y: b.y - c.y };
    const deg = (Math.acos((u.x * v.x + u.y * v.y) / Math.hypot(u.x, u.y) / Math.hypot(v.x, v.y)) * 180) / Math.PI;
    // bent, as SO2 is: O–S–O 119.5° (NIST CCCBDB experimental geometry, as above); Clean Up draws 120°
    expect(deg).toBeCloseTo(120, 0);
  });

  // a −2 oxygen radical shown by •− and ⊖, both deleted at once, in either order (#797 review)
  for (const order of ['radical anion first', 'circled minus first']) {
    it(`a radical anion and a ⊖ deleted together leave no charge and no radical (${order})`, () => {
      const doc = new Doc();
      let id = 0, minus = 0, ion = 0;
      doc.edit('Build', () => {
        const a = doc.addAtom(100, 100, 8);
        doc.updateAtom(a.id, { label: 'O', charge: -2, hideCharge: true, radical: 'doublet' });
        id = a.id;
        minus = doc.addShape({ kind: 'symbol', symbol: 'CircleMinus', x1: 103, y1: 89, x2: 109, y2: 95, pin: makePin(doc, 'atom', [a.id], { x: 106, y: 92 }) ?? undefined } as never).id;
        ion = doc.addShape({ kind: 'symbol', symbol: 'RadicalAnion', x1: 91, y1: 89, x2: 97, y2: 95, pin: makePin(doc, 'atom', [a.id], { x: 94, y: 92 }) ?? undefined } as never).id;
      });
      const going = new Set(order === 'radical anion first' ? [ion, minus] : [minus, ion]);
      doc.edit('Delete', () => { for (const s of going) removeShapeAndCharge(doc, s, going); });
      const a = doc.atoms.get(id)!;
      expect(a.charge).toBe(0);
      expect(a.radical).toBeFalsy();
      expect(a.hideCharge).toBeFalsy();
    });
  }

  it('two radical-cation signs not stuck to their atom, deleted together, take both charges off (#797 review)', () => {
    const doc = new Doc();
    let id = 0;
    const signs: number[] = [];
    doc.edit('Build', () => {
      const a = doc.addAtom(100, 100, 7);
      doc.updateAtom(a.id, { label: 'N', charge: 2, hideCharge: true, radical: 'doublet' });
      id = a.id;
      for (const x of [91, 103]) signs.push(doc.addShape({ kind: 'symbol', symbol: 'RadicalCation', x1: x, y1: 89, x2: x + 6, y2: 95 } as never).id);
    });
    const going = new Set(signs);
    doc.edit('Delete', () => { for (const s of going) removeShapeAndCharge(doc, s, going); });
    expect(doc.atoms.get(id)!.charge).toBe(0);
    expect(doc.atoms.get(id)!.radical).toBeFalsy();
  });

  it('a ⊕ and a •+ deleted together from a +1 atom (signs showing more than the charge) leave it 0, not −1 (#797 review)', () => {
    const doc = new Doc();
    let id = 0;
    const signs: number[] = [];
    doc.edit('Build', () => {
      const a = doc.addAtom(100, 100, 7);
      doc.updateAtom(a.id, { label: 'N', charge: 1, hideCharge: true, radical: 'doublet' });
      id = a.id;
      signs.push(doc.addShape({ kind: 'symbol', symbol: 'CirclePlus', x1: 103, y1: 89, x2: 109, y2: 95, pin: makePin(doc, 'atom', [a.id], { x: 106, y: 92 }) ?? undefined } as never).id);
      signs.push(doc.addShape({ kind: 'symbol', symbol: 'RadicalCation', x1: 91, y1: 89, x2: 97, y2: 95, pin: makePin(doc, 'atom', [a.id], { x: 94, y: 92 }) ?? undefined } as never).id);
    });
    const going = new Set(signs);
    doc.edit('Delete', () => { for (const s of going) removeShapeAndCharge(doc, s, going); });
    expect(doc.atoms.get(id)!.charge).toBe(0);
    expect(doc.atoms.get(id)!.radical).toBeFalsy();
  });

  it('two ⊕ of a +1 atom deleted together leave its charge 0 and not hidden (#797 review)', () => {
    const doc = new Doc();
    let id = 0;
    const signs: number[] = [];
    doc.edit('Build', () => {
      const a = doc.addAtom(100, 100, 7);
      doc.updateAtom(a.id, { label: 'N', charge: 1, hideCharge: true });
      id = a.id;
      for (const x of [91, 103]) signs.push(doc.addShape({ kind: 'symbol', symbol: 'CirclePlus', x1: x, y1: 89, x2: x + 6, y2: 95, pin: makePin(doc, 'atom', [a.id], { x: x + 3, y: 92 }) ?? undefined } as never).id);
    });
    const going = new Set(signs);
    doc.edit('Delete', () => { for (const s of going) removeShapeAndCharge(doc, s, going); });
    expect(doc.atoms.get(id)!.charge).toBe(0);
    expect(doc.atoms.get(id)!.hideCharge).toBeFalsy();
  });
});

