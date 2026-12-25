// @vitest-environment jsdom
//
// Drawing the next intermediate from curved arrows, and checking the arrows first: bonds made and
// broken, charges and radicals moved, lone pairs kept, five-bond carbons and backwards arrows caught.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { pushArrow, pushPins, symbolPin, type PushEnd } from '../src/chem/mechanism';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { chargeSpot } from '../src/chem/charge-signs';
import { implicitHydrogens } from '../src/chem/elements';
import { makePin, shapeAxis } from '../src/chem/pins';
import { dist, sub } from '../src/geom';

const L = new Doc().style.bondLength;

/** An electron-pushing arrow from one thing to another, stuck to both (as the curved-arrow tool draws one). */
function push(doc: Doc, from: PushEnd, to: PushEnd, fishhook = false): number {
  const m = plainMeasure(doc);
  const p = pushArrow(doc, m, from, to)!;
  expect(p).not.toBeNull();
  return doc.edit('arrow', () => doc.addArrow({
    tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p),
    headStyle: fishhook ? 'halfLeft' : 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5,
  }).id);
}

const atom = (id: number): PushEnd => ({ kind: 'atom', id });
const bond = (doc: Doc, a: number, b: number): PushEnd => ({ kind: 'bond', id: doc.bondBetween(a, b)!.id });

function run(doc: Doc) {
  const m = plainMeasure(doc);
  const reading = readPushes(doc, m, pushArrowsOf(doc, doc.arrows.keys()));
  const out = productDrawing(doc, reading);
  return { reading, out: out!, errors: reading.issues.filter((i) => i.level === 'error') };
}

/** Hydroxide and bromomethane, side by side. */
function sn2() {
  const doc = new Doc();
  const ids = doc.edit('build', () => {
    const o = doc.addAtom(100, 100, 8, { charge: -1 }).id;
    const c = doc.addAtom(100 + 2 * L, 100, 6).id;
    const br = doc.addAtom(100 + 3 * L, 100, 35).id;
    doc.addBond(c, br, 1);
    return { o, c, br };
  });
  return { doc, ...ids };
}

describe('drawing the next intermediate from curved arrows', () => {
  it('makes and breaks bonds and moves the charges (SN2)', () => {
    const { doc, o, c, br } = sn2();
    push(doc, atom(o), atom(c));
    push(doc, bond(doc, c, br), atom(br));
    const { out, errors } = run(doc);
    expect(errors).toEqual([]);
    expect(out.bondBetween(o, c)?.order).toBe(1);
    expect(out.bondBetween(c, br)).toBeUndefined();
    expect(out.atoms.get(o)!.charge).toBe(0);
    expect(out.atoms.get(br)!.charge).toBe(-1);
    expect(out.atoms.get(c)!.charge).toBe(0);
    // the new bond is a bond long, and the bromide has come away, clear of the rest
    expect(dist(out.atoms.get(o)!, out.atoms.get(c)!)).toBeCloseTo(L, 3);
    expect(dist(out.atoms.get(br)!, out.atoms.get(c)!)).toBeGreaterThan(1.4 * L);
    expect(dist(out.atoms.get(br)!, out.atoms.get(o)!)).toBeGreaterThan(0.9 * L);
    // the starting drawing is left as it was
    expect(doc.bondBetween(c, br)).toBeDefined();
    expect(doc.atoms.get(o)!.charge).toBe(-1);
  });

  it('catches a five-bond carbon: a nucleophile adding to C=O without the π bond moving', () => {
    const doc = new Doc();
    const { o, c, me, nu } = doc.edit('build', () => {
      const c = doc.addAtom(200, 100, 6).id;
      const o = doc.addAtom(200, 100 - L, 8).id;
      const me = doc.addAtom(200 - 0.87 * L, 100 + 0.5 * L, 6).id;
      doc.addBond(c, o, 2); doc.addBond(c, me, 1);
      const nu = doc.addAtom(200 + 2 * L, 100 + 0.5 * L, 6, { charge: -1, label: null }).id;
      return { o, c, me, nu };
    });
    void me;
    // a methyl anion (CH3−) adds to acetaldehyde's carbon
    push(doc, atom(nu), atom(c));
    const bad = run(doc);
    expect(bad.errors.length).toBe(1);
    expect(bad.errors[0].text).toMatch(/5 bonds \(counting its 1 H\).*more than an octet/);
    expect(bad.errors[0].atoms).toEqual([c]);
    // with the π bond going onto the oxygen it is fine: an alkoxide
    push(doc, bond(doc, c, o), atom(o));
    const good = run(doc);
    expect(good.errors).toEqual([]);
    expect(good.out.bondBetween(c, o)?.order).toBe(1);
    expect(good.out.bondBetween(nu, c)?.order).toBe(1);
    expect(good.out.atoms.get(o)!.charge).toBe(-1);
    expect(good.out.atoms.get(nu)!.charge).toBe(0);
  });

  it('says an arrow from a carbocation to a nucleophile is the wrong way around', () => {
    const doc = new Doc();
    const { o, c } = doc.edit('build', () => {
      const c = doc.addAtom(200, 100, 6, { charge: 1 }).id;
      for (const [dx, dy] of [[-0.87, -0.5], [0.87, -0.5], [0, 1]]) doc.addBond(c, doc.addAtom(200 + dx * L, 100 + dy * L, 6).id, 1);
      const o = doc.addAtom(200 + 2.5 * L, 100, 8, { charge: -1 }).id;
      return { o, c };
    });
    push(doc, atom(c), atom(o));
    const { errors } = run(doc);
    expect(errors.length).toBe(1);
    expect(errors[0].text).toMatch(/no lone pair to give.*wrong way around/);
  });

  it('turns a C=O π bond and an enolate round (aldol-type step), with no complaints', () => {
    // enolate O−–C=C attacking bromomethane through its carbon
    const doc = new Doc();
    const ids = doc.edit('build', () => {
      const o = doc.addAtom(100, 100 - L, 8, { charge: -1 }).id;
      const c1 = doc.addAtom(100, 100, 6).id;
      const c2 = doc.addAtom(100 + 0.87 * L, 100 + 0.5 * L, 6).id;
      doc.addBond(o, c1, 1); doc.addBond(c1, c2, 2);
      const me = doc.addAtom(100 + 2.6 * L, 100 + 0.5 * L, 6).id;
      const br = doc.addAtom(100 + 3.6 * L, 100 + 0.5 * L, 35).id;
      doc.addBond(me, br, 1);
      return { o, c1, c2, me, br };
    });
    push(doc, atom(ids.o), bond(doc, ids.o, ids.c1));
    push(doc, bond(doc, ids.c1, ids.c2), atom(ids.me));
    push(doc, bond(doc, ids.me, ids.br), atom(ids.br));
    const { out, errors } = run(doc);
    expect(errors).toEqual([]);
    expect(out.bondBetween(ids.o, ids.c1)?.order).toBe(2);
    expect(out.bondBetween(ids.c1, ids.c2)?.order).toBe(1);
    expect(out.bondBetween(ids.c2, ids.me)?.order).toBe(1);
    expect(out.bondBetween(ids.me, ids.br)).toBeUndefined();
    expect(out.atoms.get(ids.o)!.charge).toBe(0);
    expect(out.atoms.get(ids.br)!.charge).toBe(-1);
  });

  it('breaks a bond evenly with two fishhooks, making two radicals', () => {
    const doc = new Doc();
    const [a, b] = doc.edit('build', () => { const a = doc.addAtom(100, 100, 35).id, b = doc.addAtom(100 + L, 100, 35).id; doc.addBond(a, b, 1); return [a, b]; });
    push(doc, bond(doc, a, b), atom(a), true);
    push(doc, bond(doc, a, b), atom(b), true);
    const { out, errors } = run(doc);
    expect(errors).toEqual([]);
    expect(out.bondBetween(a, b)).toBeUndefined();
    expect(out.atoms.get(a)!.radical).toBe('doublet');
    expect(out.atoms.get(b)!.charge).toBe(0);
    // each radical gets its dot
    expect([...out.shapes.values()].filter((s) => s.symbol === 'Electron').length).toBe(2);
  });

  it('says one fishhook alone leaves a bond with one electron', () => {
    const doc = new Doc();
    const [a, b] = doc.edit('build', () => { const a = doc.addAtom(100, 100, 35).id, b = doc.addAtom(100 + L, 100, 35).id; doc.addBond(a, b, 1); return [a, b]; });
    push(doc, bond(doc, a, b), atom(a), true);
    const { errors } = run(doc);
    expect(errors.some((e) => /one electron/.test(e.text))).toBe(true);
  });

  it('moves a proton: an amine takes H from HCl', () => {
    const doc = new Doc();
    const ids = doc.edit('build', () => {
      const n = doc.addAtom(100, 100, 7).id;
      for (const [dx, dy] of [[-0.87, -0.5], [-0.87, 0.5], [0, 1]]) doc.addBond(n, doc.addAtom(100 + dx * L, 100 + dy * L, 6).id, 1);
      const h = doc.addAtom(100 + 2 * L, 100, 1).id;
      const cl = doc.addAtom(100 + 3 * L, 100, 17).id;
      doc.addBond(h, cl, 1);
      return { n, h, cl };
    });
    push(doc, atom(ids.n), atom(ids.h));
    push(doc, bond(doc, ids.h, ids.cl), atom(ids.cl));
    const { out, errors } = run(doc);
    expect(errors).toEqual([]);
    expect(out.atoms.get(ids.n)!.charge).toBe(1);
    expect(out.atoms.get(ids.cl)!.charge).toBe(-1);
    expect(out.bondBetween(ids.n, ids.h)?.order).toBe(1);
    // the ammonium N keeps no H of its own (trimethylammonium's H is the one drawn)
    expect(out.atoms.get(ids.n)!.label).toBeNull();
  });

  it.each([false, true])('requires explicit ring bonds to draw protonated cyclopentadienide (circle: %s)', (circle) => {
    // OpenStax Organic Chemistry, “Aromatic Ions”: cyclopentadienide and its conjugate acid.
    // NIST Chemistry WebBook, “1,3-Cyclopentadiene”: two double bonds and a CH₂ outside the diene.
    // PubChem, “Hydrogen Chloride”: H–Cl.
    const doc = new Doc();
    const ids = doc.edit('build', () => {
      const ring = Array.from({ length: 5 }, (_, k) => doc.addAtom(100 + 0.85 * L * Math.cos((2 * Math.PI * k) / 5), 100 + 0.85 * L * Math.sin((2 * Math.PI * k) / 5), 6, k ? {} : { charge: -1 }).id);
      const ringBonds = ring.map((id, k) => doc.addBond(id, ring[(k + 1) % 5], 1.5, 'solid', { circle: circle || undefined }).id);
      const h = doc.addAtom(100 + 2.5 * L, 100, 1).id;
      const cl = doc.addAtom(100 + 3.5 * L, 100, 17).id;
      doc.addBond(h, cl, 1);
      return { c: ring[0], h, cl, ringBonds };
    });
    push(doc, atom(ids.c), atom(ids.h));
    push(doc, bond(doc, ids.h, ids.cl), atom(ids.cl));
    const reading = readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys()));
    expect(reading.issues).toEqual([]);
    expect(productDrawing(doc, reading)).toBeNull();
    expect(reading.issues).toEqual([expect.objectContaining({
      level: 'error',
      text: expect.stringContaining('single and double bonds'),
      atoms: [ids.c],
      bonds: expect.arrayContaining([ids.ringBonds[0], ids.ringBonds[4]]),
    })]);
    expect(ids.ringBonds.every((id) => doc.bonds.get(id)?.order === 1.5)).toBe(true);

    const orders = [1, 2, 1, 2, 1];
    doc.edit('Draw Single and Double Bonds', () => {
      ids.ringBonds.forEach((id, k) => doc.updateBond(id, { order: orders[k], circle: undefined }));
    });
    const product = run(doc);
    expect(product.errors).toEqual([]);
    expect(ids.ringBonds.map((id) => product.out.bonds.get(id)?.order)).toEqual(orders);
    expect(product.out.bondBetween(ids.c, ids.h)?.order).toBe(1);
    expect(implicitHydrogens(6, product.out.valenceSum(ids.c), product.out.atoms.get(ids.c)!.charge)).toBe(1);
  });

  // Borohydride gives a carbonyl carbon a hydrogen with the pair of its B–H bond, never the boron: Clayden, Greeves, Warren, Organic Chemistry, 2nd ed., Oxford 2012, ch. 6.
  it.each([['toward the carbonyl', 1], ['away from it', -1]])('a B–H bond drawn %s gives its hydrogen, not its boron', (_n, way) => {
    const doc = new Doc();
    const { b, h, c, o } = doc.edit('build', () => {
      const b = doc.addAtom(100, 100, 5, { charge: -1 }).id, h = doc.addAtom(100 + (way as number) * L, 100, 1).id, c = doc.addAtom(100 + 4 * L, 100, 6).id, o = doc.addAtom(100 + 4.5 * L, 100 - 0.866 * L, 8).id;
      doc.addBond(b, h, 1); doc.addBond(c, o, 2);
      return { b, h, c, o };
    });
    push(doc, bond(doc, b, h), atom(c));
    push(doc, bond(doc, c, o), atom(o));
    const { out, errors } = run(doc);
    expect(errors).toEqual([]);
    expect(out.bondBetween(h, c)?.order).toBe(1);
    expect([out.bondBetween(b, c), out.bondBetween(b, h)]).toEqual([undefined, undefined]);
    expect([b, h, c, o].map((x) => out.atoms.get(x)!.charge)).toEqual([0, 0, 0, -1]);
  });

  // A base takes a proton while its C–H pair makes the new bond: the pair stays on the carbon (electrophilic substitution, ch. 21 there).
  it('a C–H bond whose hydrogen a base takes gives its carbon', () => {
    const doc = new Doc();
    const { c, h, n, e } = doc.edit('build', () => {
      const c = doc.addAtom(100, 100, 6, { charge: 0 }).id, h = doc.addAtom(100 + L, 100, 1).id, n = doc.addAtom(100 + 3 * L, 100 + L, 7).id, e = doc.addAtom(100 + 3 * L, 100 - L, 6, { charge: 1 }).id;
      doc.addBond(c, h, 1);
      return { c, h, n, e };
    });
    push(doc, atom(n), atom(h));
    push(doc, bond(doc, c, h), atom(e));
    const { out, errors } = run(doc);
    expect(errors.map((x) => x.text)).toEqual([]);
    expect([!!out.bondBetween(c, e), !!out.bondBetween(n, h), !!out.bondBetween(c, h)]).toEqual([true, true, false]);
  });

  it('counts a bond to a metal among the neighbors of an aromatic ring atom', () => {
    // OpenStax Organic Chemistry, “Aromatic Ions”: cyclopentadienide, C₅H₅⁻, one H on each carbon.
    // A σ bond from that carbon to Li (PubChem, “Lithium cyclopentadienide”) gives it four neighbors
    // (two ring carbons, H and Li), so the ring can't stay aromatic as drawn.
    const doc = new Doc();
    const ids = doc.edit('build', () => {
      const ring = Array.from({ length: 5 }, (_, k) => doc.addAtom(100 + 0.85 * L * Math.cos((2 * Math.PI * k) / 5), 100 + 0.85 * L * Math.sin((2 * Math.PI * k) / 5), 6, k ? {} : { charge: -1 }).id);
      ring.forEach((id, k) => doc.addBond(id, ring[(k + 1) % 5], 1.5));
      const li = doc.addAtom(100 + 2.5 * L, 100, 3, { charge: 1 }).id;
      return { c: ring[0], li };
    });
    push(doc, atom(ids.c), atom(ids.li));
    const reading = readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys()));
    expect(productDrawing(doc, reading)).toBeNull();
    expect(reading.issues).toEqual([expect.objectContaining({ level: 'error', text: expect.stringContaining('single and double bonds'), atoms: [ids.c] })]);
  });

  it('counts the hydrogen on an aromatic ring atom that also has an ionic bond', () => {
    // OpenStax Organic Chemistry, “Aromatic Ions”: cyclopentadienide, C₅H₅⁻, one H on each carbon.
    // PubChem, “Sodium cyclopentadienide”: Na⁺ paired with C₅H₅⁻. An ionic bond is not a
    // σ bond, so that carbon still has two ring carbons and its H, and H⁺ makes a fourth neighbor.
    const doc = new Doc();
    const ids = doc.edit('build', () => {
      const ring = Array.from({ length: 5 }, (_, k) => doc.addAtom(100 + 0.85 * L * Math.cos((2 * Math.PI * k) / 5), 100 + 0.85 * L * Math.sin((2 * Math.PI * k) / 5), 6, k ? {} : { charge: -1 }).id);
      ring.forEach((id, k) => doc.addBond(id, ring[(k + 1) % 5], 1.5));
      const na = doc.addAtom(100, 100 - 2 * L, 11, { charge: 1 }).id;
      doc.addBond(ring[1], na, 1, 'ionic');
      const h = doc.addAtom(100 + 2.5 * L, 100, 1).id;
      const cl = doc.addAtom(100 + 3.5 * L, 100, 17).id;
      doc.addBond(h, cl, 1);
      return { c: ring[1], h, cl };
    });
    push(doc, atom(ids.c), atom(ids.h));
    push(doc, bond(doc, ids.h, ids.cl), atom(ids.cl));
    const reading = readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys()));
    expect(productDrawing(doc, reading)).toBeNull();
    expect(reading.issues).toEqual(expect.arrayContaining([expect.objectContaining({ level: 'error', text: expect.stringContaining('single and double bonds'), atoms: [ids.c] })]));
  });

  it('says a methyl carbon has no lone pair to give', () => {
    const doc = new Doc();
    const [c, o] = doc.edit('build', () => [doc.addAtom(100, 100, 6).id, doc.addAtom(100 + 2 * L, 100, 8, { charge: 1 }).id]);
    push(doc, atom(c), atom(o));
    const { errors } = run(doc);
    expect(errors[0].text).toMatch(/This carbon has no lone pair to give/);
  });

  it('keeps the drawn lone pairs no arrow took, and draws none for the pair an atom took, which its charge shows', () => {
    const { doc, o, c, br } = sn2();
    // three lone pairs on the hydroxide's O
    doc.edit('pairs', () => {
      for (const [dx, dy] of [[-0.3, 0], [0, -0.3], [0, 0.3]]) {
        const x = 100 + dx * L, y = 100 + dy * L;
        doc.addShape({ kind: 'symbol', symbol: 'LonePair', x1: x - 1.12, y1: y, x2: x + 1.12, y2: y });
      }
    });
    push(doc, atom(o), atom(c));
    push(doc, bond(doc, c, br), atom(br));
    const { out, errors } = run(doc);
    expect(errors).toEqual([]);
    const pairs = [...out.shapes.values()].filter((s) => s.symbol === 'LonePair');
    const onO = pairs.filter((s) => dist({ x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 }, out.atoms.get(o)!) < 0.6 * L);
    // (a pair on the diagonal sits off the corner of Br's label, a little further out)
    const onBr = pairs.filter((s) => dist({ x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 }, out.atoms.get(br)!) < 0.7 * L);
    // the alcohol's O still has the two the arrow did not take
    expect(onO.length).toBe(2);
    // none were drawn on the bromine, so the bromide has its charge alone
    expect(onBr.length).toBe(0);
    expect(out.atoms.get(br)!.charge).toBe(-1);
  });

  it('keeps lone pairs drawn as bars (coordinators #589)', () => {
    const { doc, o, c, br } = sn2();
    doc.edit('pairs', () => {
      for (const [dx, dy] of [[-0.3, 0], [0, -0.3], [0, 0.3]]) {
        const x = 100 + dx * L, y = 100 + dy * L;
        doc.addShape({ kind: 'symbol', symbol: 'LonePairBar', x1: x - 1.12, y1: y, x2: x + 1.12, y2: y });
      }
    });
    push(doc, atom(o), atom(c));
    push(doc, bond(doc, c, br), atom(br));
    const { out, errors } = run(doc);
    expect(errors).toEqual([]);
    const bars = [...out.shapes.values()].filter((s) => s.symbol === 'LonePairBar');
    const centre = (s: { x1: number; y1: number; x2: number; y2: number }) => ({ x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 });
    expect(bars.filter((s) => dist(centre(s), out.atoms.get(o)!) < 0.6 * L)).toHaveLength(2);
    expect(bars).toHaveLength(2);
    expect([...out.shapes.values()].some((s) => s.symbol === 'LonePair')).toBe(false);
  });

  /** Lone pairs drawn round an atom, `spots` in bond lengths from it. */
  function drawPairs(doc: Doc, id: number, spots: number[][], symbol: 'LonePair' | 'LonePairBar' = 'LonePair') {
    const a = doc.atoms.get(id)!;
    doc.edit('pairs', () => {
      for (const [dx, dy] of spots) {
        const x = a.x + dx * L, y = a.y + dy * L;
        doc.addShape({ kind: 'symbol', symbol, x1: x - 1.12, y1: y, x2: x + 1.12, y2: y });
      }
    });
  }
  /** How many of a symbol sit on an atom: nearer it than any other atom, and within a bond length. */
  const near = (out: Doc, symbol: string, id: number) => [...out.shapes.values()].filter((s) => {
    if (s.symbol !== symbol) return false;
    const c = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 }, d = dist(c, out.atoms.get(id)!);
    return d < L && [...out.atoms.values()].every((a) => dist(c, a) >= d);
  }).length;

  it('turns a lone-pair bar and its pin with an unchanged atom in the moving fragment', () => {
    // PubChem, “Ethoxide” and “2-Bromoethanol,” and OpenStax Organic Chemistry, “The SN2 Reaction.”
    // Draw one of the alcohol oxygen's pairs as a bar.
    const doc = new Doc();
    const { o, c, br, next, oh, mark } = doc.edit('build', () => {
      const o = doc.addAtom(100, 100, 8, { charge: -1 }).id;
      const ethyl = doc.addAtom(100 - L, 100, 6).id;
      doc.addBond(o, ethyl);
      doc.addBond(ethyl, doc.addAtom(100 - 2 * L, 100, 6).id);
      const c = doc.addAtom(100 + 3 * L, 100, 6).id;
      const br = doc.addAtom(100 + 4 * L, 100, 35).id;
      const next = doc.addAtom(100 + 3 * L, 100 + L, 6).id;
      const oh = doc.addAtom(100 + 3.87 * L, 100 + 1.5 * L, 8);
      doc.addBond(c, br);
      doc.addBond(c, next);
      doc.addBond(next, oh.id);
      const mark = doc.addShape({ kind: 'symbol', symbol: 'LonePairBar', x1: oh.x + 0.3 * L - 1.12, y1: oh.y, x2: oh.x + 0.3 * L + 1.12, y2: oh.y });
      doc.updateShape(mark.id, { pin: symbolPin(doc, mark) });
      return { o, c, br, next, oh: oh.id, mark: mark.id };
    });
    push(doc, atom(o), atom(c));
    push(doc, bond(doc, c, br), atom(br));
    const { out, errors } = run(doc);
    expect(errors).toEqual([]);
    // (bromide's new pairs are drawn as bars too, the step's only drawn pair being one)
    const bar = [...out.shapes.values()].find((s) => s.symbol === 'LonePairBar' && s.pin?.ref[0] === oh)!;
    // the bar started horizontal; it turns by as much as the O–C bond next to it
    const before = sub(doc.atoms.get(oh)!, doc.atoms.get(next)!), after = sub(out.atoms.get(oh)!, out.atoms.get(next)!);
    const ang = Math.atan2(after.y, after.x) - Math.atan2(before.y, before.x);
    expect(Math.abs(Math.sin(ang))).toBeGreaterThan(0.25);
    const axis = shapeAxis(bar)!;
    expect(axis.x).toBeCloseTo(Math.cos(ang), 6);
    expect(axis.y).toBeCloseTo(Math.sin(ang), 6);
    expect(bar.pin!.dir!.x).toBeCloseTo(doc.shapes.get(mark)!.pin!.dir!.x, 6);
    expect(bar.pin!.dir!.y).toBeCloseTo(doc.shapes.get(mark)!.pin!.dir!.y, 6);
  });

  it.each(['LonePair', 'LonePairBar'] as const)('keeps different pair styles on different atoms (oxygen: %s)', (oxygenStyle) => {
    // OpenStax Organic Chemistry, “Formal Charges”: Lewis electron counts for the PubChem
    // structures of hydroxide, bromomethane, methanol, and bromide.
    const { doc, o, c, br } = sn2();
    const bromineStyle = oxygenStyle === 'LonePairBar' ? 'LonePair' : 'LonePairBar';
    drawPairs(doc, o, [[-0.3, 0], [0, -0.3], [0, 0.3]], oxygenStyle);
    drawPairs(doc, br, [[0.3, 0], [0, -0.3], [0, 0.3]], bromineStyle);
    push(doc, atom(o), atom(c));
    push(doc, bond(doc, c, br), atom(br));
    const { out, errors } = run(doc);
    expect(errors).toEqual([]);
    expect(near(out, oxygenStyle, o)).toBe(2);
    expect(near(out, bromineStyle, br)).toBe(4);
  });

  it('counts electrons when one moves: a nitroxide to its N•+–O− form', () => {
    // Me2N–O•, a pair drawn on N and two pairs and the dot on O; one electron of the N pair goes to O
    const doc = new Doc();
    const { n, o } = doc.edit('build', () => {
      const n = doc.addAtom(100, 100, 7).id;
      const o = doc.addAtom(100, 100 - L, 8, { radical: 'doublet' }).id;
      doc.addBond(n, o, 1);
      doc.addBond(n, doc.addAtom(100 - 0.87 * L, 100 + 0.5 * L, 6).id, 1);
      doc.addBond(n, doc.addAtom(100 + 0.87 * L, 100 + 0.5 * L, 6).id, 1);
      return { n, o };
    });
    drawPairs(doc, n, [[0, 0.3]]);
    drawPairs(doc, o, [[-0.3, 0], [0.3, 0]]);
    push(doc, atom(n), bond(doc, n, o), true);
    push(doc, bond(doc, n, o), atom(o), true);
    const { out, errors } = run(doc);
    expect(errors).toEqual([]);
    expect(out.bondBetween(n, o)?.order).toBe(1);
    expect(out.atoms.get(n)!.charge).toBe(1);
    expect(out.atoms.get(n)!.radical).toBe('doublet');
    expect(out.atoms.get(o)!.charge).toBe(-1);
    expect(out.atoms.get(o)!.radical).toBeUndefined();
    // N: its pair is now one electron, a dot (not a pair and a dot), just clear of its N+ label
    expect(near(out, 'LonePair', n)).toBe(0);
    expect(near(out, 'Electron', n)).toBe(1);
    expect(out.atoms.get(n)!.label).toBeNull();
    // O: two pairs and a dot, plus one electron, are three pairs
    expect(near(out, 'LonePair', o)).toBe(3);
    expect(near(out, 'Electron', o)).toBe(0);
  });

  it('says a fishhook that puts nine electrons on O is past its octet', () => {
    // Me2C•–O− drawn turning into Me2C=O•−: O would have two bonds, two pairs and a dot
    const doc = new Doc();
    const { o, c } = doc.edit('build', () => {
      const o = doc.addAtom(100, 100 - L, 8, { charge: -1 }).id;
      const c = doc.addAtom(100, 100, 6, { radical: 'doublet' }).id;
      doc.addBond(o, c, 1);
      doc.addBond(c, doc.addAtom(100 - 0.87 * L, 100 + 0.5 * L, 6).id, 1);
      doc.addBond(c, doc.addAtom(100 + 0.87 * L, 100 + 0.5 * L, 6).id, 1);
      return { o, c };
    });
    push(doc, atom(o), bond(doc, o, c), true);
    push(doc, atom(c), bond(doc, o, c), true);
    const { errors } = run(doc);
    expect(errors.map((e) => e.text)).toEqual([expect.stringMatching(/O− would end up with 9 electrons: more than an octet/)]);
  });

  it('reads the enol attacking acetone as π bonds moving: every σ bond stays', () => {
    // H2C=C(OH)CH3 and (CH3)2C=O: O lone pair into C–O, C=C onto the ketone C, C=O onto its O
    const doc = new Doc();
    const ids = doc.edit('build', () => {
      const o = doc.addAtom(100, 100 - L, 8).id;
      const c1 = doc.addAtom(100, 100, 6).id;
      const c2 = doc.addAtom(100 + 0.87 * L, 100 + 0.5 * L, 6).id;
      doc.addBond(o, c1, 1); doc.addBond(c1, c2, 2);
      doc.addBond(c1, doc.addAtom(100 - 0.87 * L, 100 + 0.5 * L, 6).id, 1);
      const k = doc.addAtom(100 + 2.6 * L, 100 + 0.5 * L, 6).id;
      const ko = doc.addAtom(100 + 2.6 * L, 100 - 0.5 * L, 8).id;
      doc.addBond(k, ko, 2);
      doc.addBond(k, doc.addAtom(100 + 3.47 * L, 100 + L, 6).id, 1);
      doc.addBond(k, doc.addAtom(100 + 2.6 * L, 100 + 1.5 * L, 6).id, 1);
      return { o, c1, c2, k, ko };
    });
    push(doc, atom(ids.o), bond(doc, ids.o, ids.c1));
    push(doc, bond(doc, ids.c1, ids.c2), atom(ids.k));
    push(doc, bond(doc, ids.k, ids.ko), atom(ids.ko));
    const { out, errors } = run(doc);
    expect(errors).toEqual([]);
    expect(out.bondBetween(ids.o, ids.c1)?.order).toBe(2);
    expect(out.bondBetween(ids.c1, ids.c2)?.order).toBe(1);
    expect(out.bondBetween(ids.c2, ids.k)?.order).toBe(1);
    expect(out.bondBetween(ids.k, ids.ko)?.order).toBe(1);
    expect(out.atoms.get(ids.o)!.charge).toBe(1);
    expect(out.atoms.get(ids.ko)!.charge).toBe(-1);
    expect(out.atoms.get(ids.c1)!.charge).toBe(0);
    expect(out.atoms.get(ids.k)!.charge).toBe(0);
  });

  it('turns an arrow that starts nowhere into an error, not a guess', () => {
    const { doc, c } = sn2();
    doc.edit('arrow', () => doc.addArrow({
      tail: { x: 0, y: 300 }, head: { x: doc.atoms.get(c)!.x, y: doc.atoms.get(c)!.y - 0.25 * L }, sweep: 1.5,
      headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5,
    }));
    const { errors } = run(doc);
    expect(errors[0].text).toMatch(/doesn't start from a lone pair/);
  });
});

it('keeps a charge drawn as a plain sign plain in the next intermediate, and only once', () => {
  // the carbonyl carbon of an acetate takes a π bond's pair back onto its O: CH3–CO2− (O=C–O−, its other resonance form)
  const doc = new Doc(), l = doc.style.bondLength;
  const ids = doc.edit('build', () => {
    const c = doc.addAtom(100, 100, 6).id, o = doc.addAtom(100, 100 - l, 8).id, n = doc.addAtom(100 + 0.87 * l, 100 + 0.5 * l, 8, { charge: -1, hideCharge: true }).id;
    doc.addBond(c, doc.addAtom(100 - 0.87 * l, 100 + 0.5 * l, 6).id, 1);
    const co = doc.addBond(c, o, 2).id, cn = doc.addBond(c, n, 1).id;
    const s = doc.addShape({ kind: 'symbol', symbol: 'Minus', x1: 100 + 1.3 * l, y1: 100 + 0.1 * l, x2: 100 + 1.3 * l + 4.5, y2: 100 + 0.1 * l + 4.5 });
    doc.updateShape(s.id, { pin: makePin(doc, 'atom', [n], { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 })! });
    return { c, o, n, co, cn };
  });
  push(doc, atom(ids.n), { kind: 'bond', id: ids.cn });
  push(doc, { kind: 'bond', id: ids.co }, atom(ids.o));
  const { out, errors } = run(doc);
  expect(errors).toEqual([]);
  expect([out.atoms.get(ids.o)!.charge, out.atoms.get(ids.n)!.charge]).toEqual([-1, 0]);
  expect([...out.shapes.values()].filter((s) => s.symbol === 'CircleMinus' || s.symbol === 'CirclePlus')).toHaveLength(0);
  // one sign at most, and only on the O that has the charge now
  const signs = [...out.shapes.values()].filter((s) => s.symbol === 'Minus');
  expect(signs.length).toBe(out.atoms.get(ids.o)!.hideCharge ? 1 : 0);
});

it('puts a circled charge where the + and − keys do', () => {
  // no source needed: where the sign is drawn, not what the charge is
  // (nitromethane to its other resonance form: the nitrogen's bonds change and its charge does not)
  const doc = new Doc();
  const { n, o1, o2 } = doc.edit('build', () => {
    const n = doc.addAtom(200, 200, 7, { charge: 1, hideCharge: true }).id, c = doc.addAtom(200, 200 + L, 6).id;
    const o1 = doc.addAtom(200 - 0.87 * L, 200 - 0.5 * L, 8, { charge: -1 }).id, o2 = doc.addAtom(200 + 0.87 * L, 200 - 0.5 * L, 8).id;
    doc.addBond(n, c, 1); doc.addBond(n, o1, 1); doc.addBond(n, o2, 2);
    // (put there by the keys: one moved by hand stays, c-lone-pairs-2202.test.ts)
    const c0 = chargeSpot(doc, plainMeasure(doc), n, 4.5);
    const s = doc.addShape({ kind: 'symbol', symbol: 'CirclePlus', x1: c0.x - 2.25, y1: c0.y - 2.25, x2: c0.x + 2.25, y2: c0.y + 2.25 });
    doc.updateShape(s.id, { pin: makePin(doc, 'atom', [n], c0)! });
    return { n, o1, o2 };
  });
  push(doc, atom(o1), bond(doc, n, o1));
  push(doc, bond(doc, n, o2), atom(o2));
  const { out, errors } = run(doc);
  expect(errors).toEqual([]);
  const sign = [...out.shapes.values()].find((s) => s.symbol === 'CirclePlus')!, size = sign.x2 - sign.x1;
  out.edit('look', () => { out.removeShape(sign.id); });
  expect(dist({ x: (sign.x1 + sign.x2) / 2, y: (sign.y1 + sign.y2) / 2 }, chargeSpot(out, plainMeasure(out), n, size))).toBeLessThan(0.05);
});
