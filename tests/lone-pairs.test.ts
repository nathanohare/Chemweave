// @vitest-environment jsdom
//
// Lone pairs in standard orientation (src/chem/lone-pairs.ts), the lone pair tool, the pairs the curved arrow tools
// offer, and Show/Hide Lone Pairs. How many pairs an atom has is its valence electrons less its bonds, hydrogens and
// charge (IUPAC Gold Book, "lone pair" and "formal charge", https://goldbook.iupac.org): two on a neutral oxygen, one
// on a neutral nitrogen, three on a neutral halogen, one more for each negative charge. The angles are the drawing
// rules at the top of src/chem/lone-pairs.ts.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc, type Shape } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { isLonePair, pairsOn, pairWay, pushArrow, symbolAt } from '../src/chem/mechanism';
import { drawPairs, makeRoomForPair, pairCount, pairDirs, pairsMissing } from '../src/chem/lone-pairs';
import { chargesByAtoms } from '../src/chem/charge-signs';
import { atomWarnings } from '../src/chem/warnings';
import { applyCharge, Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { dist, fromAngle, type Vec } from '../src/geom';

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
/** An atom of element `z` at 200, 200 with bonds pointing these ways (degrees, 0 to the right, clockwise), the first `order` of them that order. */
function center(z: number, ways: number[], more: object = {}, order: 1 | 2 | 3 = 1) {
  const doc = new Doc(), ends: number[] = [];
  const id = doc.edit('build', () => {
    const a = doc.addAtom(200, 200, z, more);
    ways.forEach((w, i) => { const d = fromAngle(w * DEG), b = doc.addAtom(200 + d.x * L, 200 + d.y * L, 6); doc.addBond(a.id, b.id, i ? 1 : order); ends.push(b.id); });
    return a.id;
  });
  return { doc, id, ends, m: plainMeasure(doc) };
}
const deg = (d: Vec) => (Math.round(Math.atan2(d.y, d.x) / DEG) + 360) % 360;
const ways = (x: { doc: Doc; id: number; m: ReturnType<typeof plainMeasure> }, n = pairCount(x.doc, x.id)) => pairDirs(x.doc, x.m, x.id, n).map(deg).sort((a, b) => a - b);
const mid = (s: Shape): Vec => ({ x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 });
const pairs = (doc: Doc, id: number) => pairsOn(doc, id).filter(isLonePair);
const way = (doc: Doc, id: number, s: Shape) => { const a = doc.atoms.get(id)!; return deg({ x: mid(s).x - a.x, y: mid(s).y - a.y }); };

describe('standard orientation', () => {
  it('puts two pairs in the middle of the open side, 120° apart on an sp2 atom and 109° on an sp3 one: a carbonyl oxygen, an ether', () => {
    expect(ways(center(8, [90], {}, 2))).toEqual([210, 330]);
    const [a, b] = ways(center(8, [30, 150]));
    expect(b - a).toBeCloseTo(109, -0.5);
    expect((a + b) / 2).toBeCloseTo(270, -0.5);
  });

  it('puts three pairs 90° apart: an alkoxide', () => {
    expect(ways(center(8, [180], { charge: -1 }))).toEqual([0, 90, 270]);
  });

  it('puts the four pairs of a halide ion on the sides of its letters', () => {
    expect(ways(center(35, [], { charge: -1 }))).toEqual([0, 90, 180, 270]);
  });

  it('puts one pair on each side of a straight ether, where two would be crowded on one', () => {
    expect(ways(center(8, [0, 180]))).toEqual([90, 270]);
  });

  it('puts a pair on its own squarely on a side of the letter that is open, not in the middle of the space', () => {
    // trimethylamine, one methyl straight up: straight down
    expect(ways(center(7, [270, 30, 150]))).toEqual([90]);
  });

  it('puts the pair of an sp2 or sp nitrogen where the orbital points: 120° from pyridine\'s two bonds, straight on from a nitrile\'s', () => {
    // (hybridization and geometry: IUPAC Gold Book, "hybridization")
    expect(ways(center(7, [270, 30], {}, 2))).toEqual([150]);
    expect(ways(center(7, [30, 150], {}, 2))).toEqual([270]);
    expect(ways(center(7, [150], {}, 3))).toEqual([330]);
  });

  it('draws a pair within a few degrees of level or upright exactly so, and the two OH of a mirror image alike', () => {
    expect(ways(center(7, [36, 156], {}, 2))).toEqual([270]);
    const [left, right] = [center(8, [30.2]), center(8, [149.8])].map((x) => ways(x));
    expect(left).toEqual([90, 270]);
    expect(right).toEqual([90, 270]);
  });

  it('centers the pairs of a two-letter symbol on the symbol, not on the letter its bond goes to', () => {
    const x = center(17, [330]), b = x.m.atomBoxes(x.doc.atoms.get(x.id)!)[0], c = { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 };
    x.doc.edit('pairs', () => { drawPairs(x.doc, x.m, x.id, 3); });
    const got = pairs(x.doc, x.id).map((s) => deg({ x: mid(s).x - c.x, y: mid(s).y - c.y })).sort((p, q) => p - q);
    expect(got).toEqual([60, 150, 240]);
    // (and Show/Hide Lone Pairs still knows them for its own)
    expect(pairsMissing(x.doc, x.id)).toBe(0);
  });

  it('puts the pairs of OH and NH2 about the O or N, off the hydrogens', () => {
    const oh = center(8, [30]);
    const got = ways(oh);
    expect(got).toHaveLength(2);
    // (the label reads HO, its H to the left)
    for (const w of got) expect(Math.abs(w - 180)).toBeGreaterThan(70);
    for (const d of pairDirs(oh.doc, oh.m, oh.id, 2)) expect(dist(symbolAt(oh.doc, oh.m, oh.id, d, 2.6), oh.doc.atoms.get(oh.id)!)).toBeLessThan(0.75 * L);
  });

  it('never puts one within 60° of a bond while there is room, whatever way the structure is turned', () => {
    for (let t = 0; t < 360; t += 7) for (const [z, spread, order] of [[8, 120, 1], [7, 120, 2], [8, 60, 1]] as const) {
      const x = center(z, [t, t + spread], {}, order), n = pairCount(x.doc, x.id);
      const got = ways(x);
      expect(got).toHaveLength(n);
      for (const w of got) for (const b of [t, t + spread]) { const off = Math.abs(((w - b) % 360 + 540) % 360 - 180); expect(off, `${z} turned ${t}`).toBeGreaterThanOrEqual(58); }
    }
  });
});

describe('pairs already there', () => {
  it('make room for one more, but for one put by hand', () => {
    const { doc, id, m } = center(8, [90], {}, 2);
    doc.edit('one', () => drawPairs(doc, m, id, 1));
    expect(pairs(doc, id).map((s) => way(doc, id, s))).toEqual([270]);
    doc.edit('two', () => drawPairs(doc, m, id, 1));
    expect(pairs(doc, id).map((s) => way(doc, id, s)).sort()).toEqual([210, 330]);

    const by = center(8, [90], {}, 2);
    by.doc.edit('hand', () => drawPairs(by.doc, by.m, by.id, 1, fromAngle(-20 * DEG)));
    by.doc.edit('two', () => drawPairs(by.doc, by.m, by.id, 1));
    const got = pairs(by.doc, by.id).map((s) => way(by.doc, by.id, s));
    expect(got[0]).toBe(340);
    expect(got[1]).toBeGreaterThan(200);
    expect(got[1]).toBeLessThan(260);
  });

  it('are clear of the charge, which goes in a corner between two of them', () => {
    // acetate's O−, its bond up to the left: the sign is to the right, not beside the bond
    const { doc, id, m } = center(8, [210], { charge: -1 });
    doc.edit('pairs', () => { drawPairs(doc, m, id, 3); chargesByAtoms(doc, m, [id]); });
    const sign = [...doc.shapes.values()].find((s) => s.symbol === 'Minus')!, at = way(doc, id, sign);
    expect(Math.min(at, 360 - at)).toBeLessThan(40);
    for (const p of pairs(doc, id)) expect(dist(mid(p), mid(sign))).toBeGreaterThan(0.3 * L);
  });
});

describe('room for one pair more than the atom has', () => {
  const more = (x: { doc: Doc; id: number }) => x.doc.edit('more', () => makeRoomForPair(x.doc, x.id, (id, to) => applyCharge(x.doc, id, to, false, (a) => a)));

  it('takes a hydrogen off with a negative charge: water to hydroxide', () => {
    const x = center(8, []);
    expect(more(x)).toBe(true);
    expect(x.doc.atoms.get(x.id)!.charge).toBe(-1);
    expect(pairCount(x.doc, x.id)).toBe(3);
  });

  it('breaks a π bond where there is no hydrogen: acetone to its O− and C+', () => {
    const x = center(8, [90], {}, 2);
    expect(more(x)).toBe(true);
    expect(x.doc.atoms.get(x.id)!.charge).toBe(-1);
    expect(x.doc.atoms.get(x.ends[0])!.charge).toBe(1);
    expect([...x.doc.bonds.values()][0].order).toBe(1);
    expect(pairCount(x.doc, x.id)).toBe(3);
  });

  it('fills the empty orbital of a carbocation', () => {
    const x = center(6, [30, 150, 270], { charge: 1 });
    expect(more(x)).toBe(true);
    expect(x.doc.atoms.get(x.id)!.charge).toBe(-1);
    expect(pairCount(x.doc, x.id)).toBe(1);
  });

  it('is refused, with nothing changed, where there is none: an alkoxide, an alkyl chloride', () => {
    for (const [z, charge] of [[8, -1], [17, 0]] as const) {
      const x = center(z, [90], { charge });
      expect(more(x)).toBe(false);
      expect(x.doc.atoms.get(x.id)!.charge).toBe(charge);
    }
  });

  it('is what the warning on an atom with too many pairs drawn says', () => {
    const { doc, id } = center(17, [90]);
    expect(atomWarnings(doc, doc.atoms.get(id)!, 3).join()).not.toMatch(/lone pair/);
    expect(atomWarnings(doc, doc.atoms.get(id)!, 4).join()).toMatch(/4 lone pairs/);
  });
});

/** An editor on this drawing whose pointer is driven in page units. */
function open(doc: Doc) {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  document.body.append(host);
  host.append(scene, overlay);
  Object.assign(overlay, { setPointerCapture: () => undefined, releasePointerCapture: () => undefined, hasPointerCapture: () => false });
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  const v = (ed as unknown as { r: { view: { scale: number; ox: number; oy: number } } }).r.view;
  v.scale = 4; v.ox = 0; v.oy = 0;
  const send = (type: string, p: Vec, more: object = {}) => {
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: p.x * v.scale, clientY: p.y * v.scale, button: 0, buttons: type === 'pointerup' ? 0 : 1, ...more });
    Object.assign(e, { pointerId: 1, pointerType: 'mouse' });
    overlay.dispatchEvent(e);
  };
  const peek = ed as unknown as { measure(): ReturnType<typeof plainMeasure>; pairGhosts(p: Vec, alt: boolean): { atom: number; ways: Vec[]; hot: Vec | null; dot: boolean } | null };
  return {
    ed, measure: () => peek.measure(), ghosts: (p: Vec, alt = false) => peek.pairGhosts(p, alt),
    tool: (t: string) => ed.setTool(t),
    drag: (from: Vec, to: Vec, more: object = {}) => { send('pointermove', from, { ...more, buttons: 0 }); send('pointerdown', from, more); send('pointermove', { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, more); send('pointermove', to, more); send('pointerup', to, more); },
    click: (p: Vec, more: object = {}) => { send('pointermove', p, { ...more, buttons: 0 }); send('pointerdown', p, more); send('pointerup', p, more); },
  };
}

describe('the Lone Pair tool', () => {
  it('adds one with each click, past the real number too, and never refuses', () => {
    const x = center(8, [90], {}, 2), e = open(x.doc), O = x.doc.atoms.get(x.id)!;
    e.tool('sym-lonepair');
    const seen: [number, number, number][] = [];
    for (let k = 0; k < 5; k++) { e.click(O); seen.push([pairs(x.doc, x.id).length, x.doc.atoms.get(x.id)!.charge, [...x.doc.bonds.values()][0].order]); }
    expect(seen).toEqual([[1, 0, 2], [2, 0, 2], [3, -1, 1], [4, -1, 1], [5, -1, 1]]);
    // each click is one step to undo
    x.doc.undo(); x.doc.undo(); x.doc.undo();
    expect([pairs(x.doc, x.id).length, x.doc.atoms.get(x.id)!.charge, [...x.doc.bonds.values()][0].order]).toEqual([2, 0, 2]);
  });

  it('puts one where it is pointed at with Alt, which later ones leave alone', () => {
    const x = center(8, [90], {}, 2), e = open(x.doc), d = fromAngle(-20 * DEG);
    e.tool('sym-lonepair');
    e.click({ x: 200 + d.x * 0.45 * L, y: 200 + d.y * 0.45 * L }, { altKey: true });
    expect(way(x.doc, x.id, pairs(x.doc, x.id)[0])).toBeCloseTo(340, -1);
    const was = mid(pairs(x.doc, x.id)[0]);
    e.click(x.doc.atoms.get(x.id)!);
    expect(pairs(x.doc, x.id)).toHaveLength(2);
    expect(dist(mid(pairs(x.doc, x.id)[0]), was)).toBeLessThan(1e-6);
  });

  it('draws bars with its bar twin', () => {
    const x = center(8, [90], {}, 2), e = open(x.doc);
    e.tool('sym-lonepairbar');
    e.click(x.doc.atoms.get(x.id)!); e.click(x.doc.atoms.get(x.id)!);
    expect(pairs(x.doc, x.id).map((s) => s.symbol)).toEqual(['LonePairBar', 'LonePairBar']);
  });
});

describe('the pairs a curved arrow tool offers', () => {
  /** Hydroxide beside acetone's carbon. */
  const attack = () => {
    const doc = new Doc();
    const ids = doc.edit('build', () => {
      const nu = doc.addAtom(200, 200, 8, { charge: -1 }).id, c = doc.addAtom(200 + 2.5 * L, 200, 6).id, o = doc.addAtom(200 + 2.5 * L, 200 - L, 8).id;
      doc.addBond(c, o, 2);
      for (const y of [0.5]) for (const s of [-1, 1]) doc.addBond(c, doc.addAtom(200 + (2.5 + 0.87 * s) * L, 200 + y * L, 6).id, 1);
      return { nu, c, o };
    });
    return { doc, ...ids };
  };

  it('are those not drawn, and dragging from one draws it with the arrow in one step', () => {
    const { doc, nu, c } = attack(), e = open(doc);
    e.tool('arrow-curved');
    const N = doc.atoms.get(nu)!, g = e.ghosts(N)!;
    expect(g.atom).toBe(nu);
    expect(g.ways).toHaveLength(3);
    const way0 = g.ways[0], at = symbolAt(doc, e.measure(), nu, way0, 2.6);
    e.drag(at, doc.atoms.get(c)!);
    expect(doc.arrows.size).toBe(1);
    expect(pairs(doc, nu)).toHaveLength(1);
    expect(way(doc, nu, pairs(doc, nu)[0])).toBeCloseTo(deg(way0), -1);
    // the two left are still offered
    expect(e.ghosts(doc.atoms.get(nu)!)!.ways).toHaveLength(2);
    doc.undo();
    expect([doc.arrows.size, pairs(doc, nu).length]).toEqual([0, 0]);
  });

  it('with Alt are one that goes round the atom after the pointer', () => {
    const { doc, nu } = attack(), e = open(doc);
    e.tool('arrow-curved');
    e.ghosts(doc.atoms.get(nu)!, true);
    for (const t of [90, 135, 180, 250]) {
      const d = fromAngle(t * DEG), g = e.ghosts({ x: 200 + d.x * 0.4 * L, y: 200 + d.y * 0.4 * L }, true)!;
      expect(g.ways).toHaveLength(1);
      expect(Math.abs(deg(g.ways[0]) - t)).toBeLessThan(12);
    }
  });

  it('are on a carbanion too, and none on a carbon or with an arrow that is not a mechanism\'s', () => {
    const { doc, id, ends } = center(6, [30, 150], { charge: -1 }), e = open(doc);
    e.tool('arrow-curved');
    expect(e.ghosts(doc.atoms.get(id)!)?.ways).toHaveLength(1);
    expect(e.ghosts(doc.atoms.get(ends[0])!)).toBeNull();
    e.tool('arrow');
    expect(e.ghosts(doc.atoms.get(id)!, true)).toBeNull();
  });
});

it('an arrow starts from the pair that faces where it goes, not one round to the side (bromide opening a bromonium ion)', () => {
  const doc = new Doc(), m = plainMeasure(doc);
  const x = doc.edit('build', () => {
    const at = (px: number, py: number, z = 6, charge = 0) => doc.addAtom(200 + px * L, 200 - py * L, z, { charge }).id;
    const ring = [90, 150, 210, 270, 330, 30].map((t) => at(Math.cos(t * DEG), Math.sin(t * DEG)));
    ring.forEach((a, i) => doc.addBond(a, ring[(i + 1) % 6], 1));
    const br = at(1.73, 0, 35, 1), nu = at(0.55, -2.4, 35, -1);
    doc.addBond(ring[4], br, 1); doc.addBond(ring[5], br, 1);
    drawPairs(doc, m, nu, 3, undefined, 'LonePair');
    return { nu, c: ring[4] };
  });
  const push = pushArrow(doc, m, { kind: 'atom', id: x.nu }, { kind: 'atom', id: x.c }, { addPair: true })!;
  expect(push.start.kind).toBe('pair');
  const u = pairWay(doc, m, x.nu, doc.shapes.get((push.start as { id: number }).id)!);
  expect(deg(u)).toBe(270);
});

describe('Show/Hide Lone Pairs', () => {
  it('draws every pair missing in one step, and takes them away again', () => {
    const { doc, id } = center(8, [30, 150]), e = open(doc);
    expect(e.ed.toggleLonePairs()).toBe('2 lone pairs drawn.');
    expect(pairsMissing(doc, id)).toBe(0);
    expect(e.ed.toggleLonePairs()).toBe('2 lone pairs hidden.');
    expect(pairs(doc, id)).toHaveLength(0);
    doc.undo();
    expect(pairs(doc, id)).toHaveLength(2);
    doc.undo();
    expect(pairs(doc, id)).toHaveLength(0);
  });

  it('keeps a pair an arrow starts from', () => {
    const doc = new Doc();
    const [n, b] = doc.edit('build', () => [doc.addAtom(200, 200, 7).id, doc.addAtom(200 + 3 * L, 200, 5).id]);
    const e = open(doc);
    e.tool('arrow-curved');
    e.drag(doc.atoms.get(n)!, doc.atoms.get(b)!);
    expect(doc.arrows.size).toBe(1);
    expect(pairs(doc, n)).toHaveLength(1);
    e.tool('select');
    expect(e.ed.toggleLonePairs()).toMatch(/has an arrow/);
    expect(pairs(doc, n)).toHaveLength(1);
  });
});
