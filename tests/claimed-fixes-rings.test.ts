// @vitest-environment jsdom
//
// Claimed fixes for aromatic rings, stereo labels, ring geometry and Canvas tools.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type BondDisplay } from '../src/model';
import { circleRing, circleRings, kekulize, ringBonds } from '../src/chem/aromatic';
import { stepRing, viewRingOf, type RingStep } from '../src/chem/ring-views';
import { mayHaveStereo, stereoTags } from '../src/chem/stereo';
import { LiveStereo, type StereoJob } from '../src/chem/live-stereo';
import { toMolfile } from '../src/chem/molfile';
import { bondTo, chainFrom, chainPoints, fusedRing, fuseSide, placeRing, ringOnAtom, straightenAt } from '../src/chem/chemgeom';
import { bondHapto } from '../src/chem/hapto';
import { cleanUpWays } from '../src/chem/cleanup';
import { freePlacement, placeTemplate, templateById } from '../src/chem/templates';
import { fusions3d } from '../src/chem/fuse3d';
import { attachRingFills, fillRings, refitRingFills } from '../src/chem/ring-fill';
import { farPairs } from '../src/chem/untangle';
import { Editor, removeShapeAndCharge } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

/** A flat cyclohexane (corner at the top) with substituents: ring place, how the bond is drawn, element. */
function flatRing(subs: [number, BondDisplay, number?][]): { doc: Doc; ring: number[]; subs: number[] } {
  const doc = new Doc();
  const L = doc.style.bondLength;
  const ring: number[] = [];
  const out: number[] = [];
  doc.bulk(() => {
    for (let k = 0; k < 6; k++) {
      const t = (-90 + 60 * k) * Math.PI / 180;
      ring.push(doc.addAtom(200 + L * Math.cos(t), 200 + L * Math.sin(t)).id);
    }
    ring.forEach((id, k) => doc.addBond(id, ring[(k + 1) % 6], 1));
    for (const [k, display, z] of subs) {
      const t = (-90 + 60 * k) * Math.PI / 180;
      const a = doc.atoms.get(ring[k])!;
      const s = doc.addAtom(a.x + L * Math.cos(t), a.y + L * Math.sin(t), z ?? 6);
      out.push(doc.addBond(ring[k], s.id, 1, display).id);
    }
  });
  return { doc, ring, subs: out };
}
const toView = (doc: Doc, ring: number[], view: 'chair' | 'boat' | 'flat' | 'cw') => {
  const got = viewRingOf(doc, ring);
  if (!('ring' in got)) throw new Error(got.why);
  doc.edit('view', () => stepRing(doc, got.ring, view));
};

/** A ring of n atoms (elements as given) with bond orders as given, round (cx, cy). */
function ring(doc: Doc, zs: number[], orders: number[], cx = 0, cy = 0): number[] {
  const n = zs.length, r = 14.4 / (2 * Math.sin(Math.PI / n));
  const ids = zs.map((z, i) => doc.addAtom(cx + r * Math.cos((2 * Math.PI * i) / n), cy + r * Math.sin((2 * Math.PI * i) / n), z).id);
  ids.forEach((id, i) => doc.addBond(id, ids[(i + 1) % n], orders[i]));
  return ids;
}
const orders = (doc: Doc, ids: number[]) => ringBonds(doc, ids).map((b) => doc.bonds.get(b)!.order);
const bondSum = (doc: Doc, id: number) => [...doc.adj.get(id)!].reduce((s, b) => s + doc.bonds.get(b)!.order, 0);

describe('aromatic test and Kekulé structures respect valence', () => {
  it('does not give a neutral ring O a double bond when taking a circle off', () => {
    // A six-membered ring of O and five carbons, circled, with no charge on the O: the only way to
    // give each carbon a double bond makes the O trivalent and neutral, which O can't be (neutral O
    // is divalent: IUPAC Gold Book, "valence"; the aromatic ion is pyrylium, O⁺, Clayden, Organic
    // Chemistry, 2nd ed., ch. 29). No Kekulé structure is offered.
    const doc = new Doc();
    const ids = doc.edit('r', () => ring(doc, [8, 6, 6, 6, 6, 6], [1.5, 1.5, 1.5, 1.5, 1.5, 1.5]));
    doc.edit('c', () => circleRing(doc, ids));
    expect(doc.edit('k', () => kekulize(doc, []))).toBe(-1);
    expect(bondSum(doc, ids[0])).toBeLessThanOrEqual(3);
  });

  it('still puts pyrylium (O⁺) and furan back with double bonds', () => {
    // pyrylium: O⁺ takes one double bond (trivalent oxonium); furan's O keeps two single bonds
    // (Clayden, Organic Chemistry, 2nd ed., ch. 29)
    const doc = new Doc();
    const pyr = doc.edit('r', () => ring(doc, [8, 6, 6, 6, 6, 6], [1.5, 1.5, 1.5, 1.5, 1.5, 1.5]));
    doc.edit('q', () => doc.updateAtom(pyr[0], { charge: 1 }));
    const fur = doc.edit('f', () => ring(doc, [8, 6, 6, 6, 6], [1.5, 1.5, 1.5, 1.5, 1.5], 100, 0));
    doc.edit('c', () => { circleRing(doc, pyr); circleRing(doc, fur); });
    expect(doc.edit('k', () => kekulize(doc, []))).toBe(2);
    expect(orders(doc, pyr).filter((o) => o === 2)).toHaveLength(3);
    expect(bondSum(doc, fur[0])).toBe(2);
    expect(orders(doc, fur).filter((o) => o === 2)).toHaveLength(2);
  });

  it('does not circle a five-membered ring whose heteroatom has no lone pair to give', () => {
    // 1,1-dimethylpyrrolium (N⁺ with two methyls) and thiophene 1,1-dioxide are not aromatic: the
    // N⁺ or SO₂ has no lone pair for the ring's sextet (Joule and Mills, Heterocyclic Chemistry,
    // 5th ed., ch. 18 on thiophene S,S-dioxides as dienes; Clayden, 2nd ed., ch. 29 on pyrrole's
    // lone pair). Pyrrole and thiophene themselves are.
    const doc = new Doc();
    const nr2 = doc.edit('a', () => {
      const ids = ring(doc, [7, 6, 6, 6, 6], [1, 2, 1, 2, 1]);
      doc.updateAtom(ids[0], { charge: 1 });
      for (const dy of [-14, 14]) doc.addBond(ids[0], doc.addAtom(-20, dy).id, 1);
      return ids;
    });
    const so2 = doc.edit('b', () => {
      const ids = ring(doc, [16, 6, 6, 6, 6], [1, 2, 1, 2, 1], 100, 0);
      for (const dy of [-14, 14]) doc.addBond(ids[0], doc.addAtom(80, dy, 8).id, 2);
      return ids;
    });
    const pyrrole = doc.edit('c', () => ring(doc, [7, 6, 6, 6, 6], [1, 2, 1, 2, 1], 200, 0));
    const thiophene = doc.edit('d', () => ring(doc, [16, 6, 6, 6, 6], [1, 2, 1, 2, 1], 300, 0));
    expect(doc.edit('e', () => circleRings(doc, []))).toBe(2);
    expect(orders(doc, nr2)).toEqual([1, 2, 1, 2, 1]);
    expect(orders(doc, so2)).toEqual([1, 2, 1, 2, 1]);
    expect(orders(doc, pyrrole).every((o) => o === 1.5)).toBe(true);
    expect(orders(doc, thiophene).every((o) => o === 1.5)).toBe(true);
  });
});

describe('live R/S labels on chairs and boats', () => {
  it('labels the stereocentres of a ring drawn as a chair or a boat', async () => {
    // trans-1,2-dimethylcyclohexane is chiral, with two stereocentres of the same descriptor,
    // (1R,2R) or (1S,2S) (Clayden, Organic Chemistry, 2nd ed., ch. 16): its chair drawing shows
    // them by shape alone, with no wedge left
    for (const view of ['chair', 'boat'] as const) {
      const { doc, ring } = flatRing([[0, 'wedge'], [1, 'hashWedge']]);
      toView(doc, ring, view);
      expect([...doc.bonds.values()].some((b) => b.display !== 'solid')).toBe(false);
      const live = new LiveStereo(doc, async (jobs: StereoJob[]) => jobs.map((j) => stereoTags(RDKit, j.molblock, j.skip)));
      await live.update();
      const a = live.atom(ring[0]), b = live.atom(ring[1]);
      expect(a, view).toMatch(/^[RS]$/);
      expect(b, view).toBe(a);
      expect(mayHaveStereo(doc, doc.atoms.keys())).toBe(false);
    }
  });
});

describe('R/S next to undefined groups', () => {
  const L = 14.4;
  /** A centre with three drawn neighbours (up, lower left, lower right on a wedge); returns its id and the neighbours. */
  const centre = (doc: Doc, subs: [number, string | null][]) => {
    const c = doc.addAtom(0, 0, 6).id;
    const pos = [[0, -L], [-L * 0.866, L / 2], [L * 0.866, L / 2]];
    const ids = subs.map(([z, label], i) => doc.addAtom(pos[i][0], pos[i][1], z, label ? { label } : {}).id);
    ids.forEach((id, i) => doc.addBond(c, id, 1, i === 2 ? 'wedge' : 'solid'));
    return { c, ids };
  };
  const hang = (doc: Doc, on: number, z: number, label?: string) => {
    const a = doc.atoms.get(on)!;
    const x = doc.addAtom(a.x + L * 0.5, a.y - L * 0.866, z, label ? { label } : {}).id;
    doc.addBond(on, x);
    return x;
  };
  const tagsOf = (doc: Doc) => {
    const ex = toMolfile(doc, doc.atoms.keys(), '', { stereo: true });
    const t = stereoTags(RDKit, ex.molblock, ex.inLabel, 'undecided', ex.generic);
    return { t, index: (id: number) => ex.map.indexOf(id), v3000: ex.molblock.includes('V3000') };
  };

  it('gives no R/S at a centre that carries the undefined group itself', () => {
    // CH2OH, CH2CH3, R and H on one carbon: R = CH3 ranks CH2OH > CH2CH3 > R, R = CH(CH3)2 ranks
    // CH2OH > R > CH2CH3 (IUPAC 2013 Recommendations P-92.1.4, sets {O,H,H} > {C,C,H} > {C,H,H}):
    // the two orders give opposite descriptors, so what R is decides the label
    const doc = new Doc();
    doc.bulk(() => {
      const { ids } = centre(doc, [[6, null], [6, null], [0, 'R']]);
      hang(doc, ids[0], 8);
      hang(doc, ids[1], 6);
    });
    const c = [...doc.atoms.values()].find((a) => doc.degree(a.id) === 3 && a.z === 6)!.id;
    const { t, index } = tagsOf(doc);
    expect(t.atoms.some(([i]) => i === index(c))).toBe(false);
    expect(t.undecided).toContain(index(c));
  });

  it('works the probes out in a V3000 molfile too (more than 999 atoms)', () => {
    // O, CH2Cl, CH2-R and H: R = B ranks CH2Cl above CH2-R, R = I ranks it below ({Cl,H,H} against
    // {B,H,H} or {I,H,H}, IUPAC 2013 P-92.1.4), so the label is undecided; a long chain beside it
    // makes the structure too big for a V2000 molfile
    const doc = new Doc();
    let c = 0;
    doc.bulk(() => {
      const got = centre(doc, [[8, null], [6, null], [6, null]]);
      c = got.c;
      hang(doc, got.ids[1], 17);
      hang(doc, got.ids[2], 0, 'R');
      let prev = doc.addAtom(0, 200).id;
      for (let k = 1; k < 1000; k++) { const n = doc.addAtom(k * L, 200 + (k % 2) * 7).id; doc.addBond(prev, n); prev = n; }
    });
    const { t, index, v3000 } = tagsOf(doc);
    expect(v3000).toBe(true);
    expect(t.atoms.some(([i]) => i === index(c))).toBe(false);
    expect(t.undecided).toContain(index(c));
  }, 30000);
});

describe('3-D ring fusion keeps valences', () => {
  const L = 14.4;
  const chairDoc = () => {
    const doc = new Doc();
    let ids: number[] = [];
    doc.bulk(() => { ids = placeTemplate(doc, templateById('chair')!, freePlacement({ x: 100, y: 100 }, L)); });
    return { doc, ids };
  };
  const touching = (doc: Doc, id: number) => [...doc.adj.get(id)!].filter((b) => doc.ringThroughBond(b));

  it('offers no fusion that gives a ring O a third bond', () => {
    // neutral O is divalent (IUPAC Gold Book, "valence"): a ring O of a chair has no free bond
    const { doc, ids } = chairDoc();
    doc.edit('o', () => doc.updateAtom(ids[0], { z: 8 }));
    for (const b of touching(doc, ids[0])) expect(fusions3d(doc, templateById('chair')!, b) ?? []).toHaveLength(0);
  });

  it('offers no fusion at a carbon whose two free bonds are both taken, however they are drawn', () => {
    // two OH groups drawn close together on one ring carbon: the carbon has four bonds already
    // (tetravalent carbon, IUPAC Gold Book, "valence"), so no ring can be fused there
    const { doc, ids } = chairDoc();
    const ring = ids.slice(0, 6).map((id) => doc.atoms.get(id)!);
    const cx = ring.reduce((s, a) => s + a.x, 0) / 6, cy = ring.reduce((s, a) => s + a.y, 0) / 6;
    const a = ring[0];
    const out = Math.atan2(a.y - cy, a.x - cx);
    doc.edit('subs', () => {
      for (const t of [out - 0.12, out + 0.12]) doc.addBond(a.id, doc.addAtom(a.x + L * Math.cos(t), a.y + L * Math.sin(t), 8).id);
    });
    for (const b of touching(doc, a.id)) expect(fusions3d(doc, templateById('chair')!, b) ?? []).toHaveLength(0);
  });
});

describe('ring fills', () => {
  it('fills a ring of more than eight atoms', () => {
    // cyclododecane: one twelve-membered ring
    const doc = new Doc();
    doc.edit('r', () => ring(doc, Array(12).fill(6), Array(12).fill(1)));
    const ids = doc.edit('Fill Rings', () => fillRings(doc, doc.bonds.keys()));
    expect(ids).toHaveLength(1);
    expect(doc.shapes.get(ids[0])!.ring).toHaveLength(12);
  });

  it('takes a fill off when a bond round its ring is erased', () => {
    const doc = new Doc();
    const ids = doc.edit('r', () => ring(doc, [6, 6, 6, 6, 6, 6], [2, 1, 2, 1, 2, 1]));
    const [fill] = doc.edit('Fill Rings', () => fillRings(doc, doc.bonds.keys()));
    doc.edit('Erase', () => { doc.removeBond(doc.bondBetween(ids[0], ids[1])!.id); refitRingFills(doc, new Map()); });
    expect(doc.shapes.has(fill)).toBe(false);
    // and one undo brings both back
    doc.undo();
    expect(doc.shapes.has(fill)).toBe(true);
    expect(doc.bondBetween(ids[0], ids[1])).toBeTruthy();
  });

  it('does not tie a saved fill to atoms on its corners that are not bonded round', () => {
    const doc = new Doc();
    const pts = Array.from({ length: 6 }, (_, k) => ({ x: 14.4 * Math.cos(k * Math.PI / 3), y: 14.4 * Math.sin(k * Math.PI / 3) }));
    let sid = 0;
    doc.edit('a', () => {
      for (const p of pts) doc.addAtom(p.x, p.y);
      sid = doc.addShape({ kind: 'ring', poly: pts, x1: -14.4, y1: -14.4, x2: 14.4, y2: 14.4, filled: true }).id;
      attachRingFills(doc);
    });
    expect(doc.shapes.get(sid)!.ring ?? []).toHaveLength(0);
  });
});

describe('untangle keeps its pair list in proportion to the atoms', () => {
  it('lists only nearby far pairs in a big ring system', () => {
    // a ladder of 200 four-membered rings: 400 atoms, about 80,000 pairs in all
    const n = 200;
    const nbr: number[][] = Array.from({ length: 2 * n }, () => []);
    const link = (a: number, b: number) => { nbr[a].push(b); nbr[b].push(a); };
    for (let i = 0; i < n; i++) { link(i, n + i); if (i) { link(i - 1, i); link(n + i - 1, n + i); } }
    const pairs = farPairs(nbr, new Set(nbr.keys()));
    expect(pairs.length).toBeGreaterThan(0);
    expect(pairs.length).toBeLessThan(20000);
    // a small system keeps every pair three or more bonds apart: a ring of ten has 10 × 7 / 2 − 10 = 25
    const ten: number[][] = Array.from({ length: 10 }, (_, i) => [(i + 9) % 10, (i + 1) % 10]);
    expect(farPairs(ten, new Set(ten.keys()))).toHaveLength(25);
  });
});

describe('deleting a radical-ion symbol', () => {
  it('takes away the charge and the radical the symbol gave the atom', () => {
    window.requestAnimationFrame = () => 0;
    for (const kind of ['RadicalCation', 'RadicalAnion'] as const) {
      const doc = new Doc();
      let c = 0;
      doc.edit('Build', () => { c = doc.addAtom(100, 100).id; doc.addBond(c, doc.addAtom(114.4, 100).id); });
      const scene = document.createElement('canvas'), overlay = document.createElement('canvas');
      const host = document.createElement('div');
      host.append(scene, overlay);
      document.body.append(host);
      const ed = new Editor(doc, new Renderer(scene, overlay), host);
      ed.paused = true;
      (ed as unknown as { placeSymbol(k: string, h: unknown, p: unknown): void }).placeSymbol(kind, { kind: 'atom', id: c }, { x: 100, y: 100 });
      const a = doc.atoms.get(c)!;
      expect(a.charge, kind).toBe(kind === 'RadicalCation' ? 1 : -1);
      expect(a.radical).toBe('doublet');
      const sym = [...doc.shapes.values()].find((s) => s.symbol === kind)!;
      doc.edit('Delete', () => removeShapeAndCharge(doc, sym.id));
      const after = doc.atoms.get(c)!;
      expect(after.charge, kind).toBe(0);
      expect(after.radical, kind).toBeFalsy();
      expect(after.hideCharge, kind).toBeFalsy();
      // one undo brings the symbol, the charge and the radical back
      doc.undo();
      expect(doc.atoms.get(c)!.charge).toBe(kind === 'RadicalCation' ? 1 : -1);
      expect(doc.atoms.get(c)!.radical).toBe('doublet');
      host.remove();
    }
  });
});

describe('hapto complexes stay together', () => {
  /** A Cp ring on an Fe (η⁵), with a bent C–C–C chain of `tail` carbons on one ring carbon. Returns the ids. */
  const ferrocenyl = (doc: Doc, tail: number) => {
    const L = 14.4;
    const cp = ring(doc, [6, 6, 6, 6, 6], [2, 1, 2, 1, 1], 0, 0);
    const fe = doc.addAtom(0, 30, 26).id;
    bondHapto(doc, fe, cp);
    const c0 = doc.atoms.get(cp[0])!;
    // the alkyne carbon, bent: Cp–C at 90° to C≡C
    const x = doc.addAtom(c0.x + L, c0.y).id;
    doc.addBond(cp[0], x);
    let prev = doc.addAtom(c0.x + L, c0.y - L).id;
    const triple = doc.addBond(x, prev, 1).id;
    for (let k = 1; k < tail; k++) { const n = doc.addAtom(c0.x + L + k * L, c0.y - L - (k % 2) * 7).id; doc.addBond(prev, n); prev = n; }
    return { cp, fe, x, triple };
  };

  it('keeps the ring on its metal when straightening an alkyne beside a hapto ring', () => {
    // a ring bonded η⁵ to the metal moves with it (Crabtree, The Organometallic Chemistry of the
    // Transition Metals, ch. 5, ferrocene): the side holding the ring holds the metal too
    for (const tail of [3, 8, 20]) {
      const doc = new Doc();
      let got!: ReturnType<typeof ferrocenyl>;
      doc.edit('b', () => { got = ferrocenyl(doc, tail); });
      const reach = () => got.cp.map((id) => Math.hypot(doc.atoms.get(id)!.x - doc.atoms.get(got.fe)!.x, doc.atoms.get(id)!.y - doc.atoms.get(got.fe)!.y));
      const before = reach();
      doc.edit('Triple', () => { doc.updateBond(got.triple, { order: 3 }); straightenAt(doc, got.triple); });
      reach().forEach((d, k) => expect(d, `tail ${tail}`).toBeCloseTo(before[k], 6));
    }
  });
});

describe('Clean Up on a hapto complex', () => {
  it('keeps each ring at the end of its hapto bond', () => {
    // ferrocene drawn by hand: Fe between two η⁵-Cp rings, each ring's middle bonded to the Fe
    // (Crabtree, The Organometallic Chemistry of the Transition Metals, ch. 5)
    const doc = new Doc();
    let fe = 0;
    const rings: number[][] = [];
    doc.edit('b', () => {
      fe = doc.addAtom(100, 100, 26).id;
      for (const cy of [60, 140]) {
        const n = 5, r = 14.4 / (2 * Math.sin(Math.PI / n));
        const cp = Array.from({ length: n }, (_, i) => doc.addAtom(100 + 1.3 * r * Math.cos((2 * Math.PI * i) / n + 0.3), cy + 0.8 * r * Math.sin((2 * Math.PI * i) / n + 0.3)).id);
        cp.forEach((id, i) => doc.addBond(id, cp[(i + 1) % n], i === 0 || i === 2 ? 2 : 1));
        bondHapto(doc, fe, cp);
        rings.push(cp);
      }
    });
    const ways = cleanUpWays(doc, doc.fragmentOf(fe));
    const pos = new Map([...doc.atoms.values()].map((a) => [a.id, { x: a.x, y: a.y }]));
    for (const [id, p] of ways[0].moves) pos.set(id, p);
    for (const cp of rings) {
      const centre = [...doc.atoms.values()].find((a) => a.multi && a.multi.every((m) => cp.includes(m)))!;
      const mx = cp.reduce((s, i) => s + pos.get(i)!.x, 0) / cp.length, my = cp.reduce((s, i) => s + pos.get(i)!.y, 0) / cp.length;
      expect(pos.get(centre.id)!.x).toBeCloseTo(mx, 6);
      expect(pos.get(centre.id)!.y).toBeCloseTo(my, 6);
    }
    // the Fe stays between its rings
    const fy = pos.get(fe)!.y;
    const ry = rings.map((cp) => cp.reduce((s, i) => s + pos.get(i)!.y, 0) / cp.length);
    expect(Math.min(...ry) < fy && fy < Math.max(...ry)).toBe(true);
  });
});

describe('chair and boat drawings', () => {
  const stepTo = (doc: Doc, ring: number[], s: RingStep) => {
    const got = viewRingOf(doc, ring);
    if (!('ring' in got)) throw new Error(got.why);
    let v = '';
    doc.edit('ring', () => { v = stepRing(doc, got.ring, s); });
    return v;
  };

  it('leaves a C=O or a dative bond as it is when a chair goes back to flat', () => {
    // a C=O is a double bond and a dative bond a coordinate one: neither is a stereo bond, so
    // neither is drawn as a wedge (IUPAC 2006 Graphical Representation of Stereochemical
    // Configuration, ST-1.1: wedges are single bonds)
    const { doc, ring, subs } = flatRing([[0, 'wedge'], [1, 'hashWedge'], [3, 'solid', 8], [4, 'solid', 7]]);
    doc.edit('orders', () => { doc.updateBond(subs[2], { order: 2 }); doc.updateBond(subs[3], { display: 'dative' }); });
    expect(stepTo(doc, ring, 'chair')).toBe('chair');
    expect(stepTo(doc, ring, 'flat')).toBe('flat');
    expect(doc.bonds.get(subs[2])!.display).toBe('solid');
    expect(doc.bonds.get(subs[2])!.order).toBe(2);
    expect(doc.bonds.get(subs[3])!.display).toBe('dative');
  });

  it('walks a boat round without moving a ring bond across the ring', () => {
    // (the boat as drawn has bonds from 0.66 to 1.40 bond lengths long on the page, its back bond
    // the longest; two atoms across the ring from each other are more than 2 apart)
    const { doc, ring } = flatRing([[0, 'wedge'], [1, 'hashWedge']]);
    expect(stepTo(doc, ring, 'boat')).toBe('boat');
    const L = doc.style.bondLength;
    for (const s of ['cw', 'cw', 'ccw', 'ccw', 'ccw'] as const) {
      stepTo(doc, ring, s);
      ring.forEach((id, k) => {
        const a = doc.atoms.get(id)!, b = doc.atoms.get(ring[(k + 1) % 6])!;
        expect(Math.hypot(a.x - b.x, a.y - b.y), `${s} bond ${k}`).toBeLessThan(1.45 * L);
      });
    }
  });
});

describe('rings and chains keep valences', () => {
  /** Sum of bond orders at an atom (implicit hydrogens aside). */
  const used = (doc: Doc, id: number) => [...doc.adj.get(id)!].reduce((s, b) => s + doc.bonds.get(b)!.order, 0);

  it('gives a benzene drawn on a saturated ring carbon no double bond there', () => {
    // a cyclohexane carbon already has two bonds; a spiro benzene adds two more, so a ring double
    // bond would make it pentavalent (carbon is at most tetravalent: IUPAC Gold Book, "valence")
    for (const shiftPhase of [false, true]) {
      const cy = flatRing([]);
      const a = cy.doc.atoms.get(cy.ring[0])!;
      const ids = cy.doc.edit('b', () => placeRing(cy.doc, ringOnAtom(a, { x: 0, y: -1 }, 6, 14.4), { aromatic: true, shiftPhase, existing: [a.id] }));
      expect(used(cy.doc, a.id), `shift ${shiftPhase}`).toBeLessThanOrEqual(4);
      for (const id of ids) expect(used(cy.doc, id)).toBeLessThanOrEqual(4);
    }
  });

  it('gives no shared atom a double bond when a benzene is fused with Shift onto a circled ring', () => {
    // the shared atoms already have 1.5 + 1.5 + 1 = 4 (two aromatic bonds and the new ring's
    // single bond); a double bond to either would make it 5 (IUPAC Gold Book, "valence")
    for (const shiftPhase of [false, true]) {
      const doc = new Doc();
      const ids = doc.edit('r', () => ring(doc, [6, 6, 6, 6, 6, 6], [1.5, 1.5, 1.5, 1.5, 1.5, 1.5]));
      doc.edit('c', () => circleRing(doc, ids));
      const p = doc.atoms.get(ids[0])!, q = doc.atoms.get(ids[1])!;
      const b = doc.bondBetween(p.id, q.id)!;
      const pts = fusedRing(p, q, 6, fuseSide(doc, b, 6));
      const got = doc.edit('f', () => placeRing(doc, pts, { aromatic: true, shiftPhase, existing: [p.id, q.id] }));
      for (const id of got) expect(used(doc, id), `shift ${shiftPhase}`).toBeLessThanOrEqual(4);
    }
  });

  it('keeps a double bond a chain is drawn along', () => {
    const doc = new Doc();
    const L = 14.4;
    let a = 0, c = 0;
    doc.bulk(() => {
      a = doc.addAtom(0, 0).id;
      c = doc.addAtom(L * Math.cos(-30 * Math.PI / 180), L * Math.sin(-30 * Math.PI / 180)).id;
      doc.addBond(a, c, 2);
    });
    const pts = chainPoints(doc.atoms.get(a)!, { x: 60, y: 0 }, L, 120, true);
    expect(Math.hypot(pts[1].x - doc.atoms.get(c)!.x, pts[1].y - doc.atoms.get(c)!.y)).toBeLessThan(0.5);
    doc.edit('Chain', () => { let cur = doc.atoms.get(a)!; for (let i = 1; i < pts.length; i++) cur = bondTo(doc, cur, pts[i], 1, 'solid', 6, true); });
    expect(doc.bondBetween(a, c)!.order).toBe(2);
  });

  it('draws a chain when the chain angle read from a file is 0', () => {
    // (a chain angle of 0 made each zig-zag step 0 long, so the chain had endless atoms)
    const pts = chainPoints({ x: 0, y: 0 }, { x: 60, y: 0 }, 14.4, 0, true);
    expect(pts.length).toBeGreaterThan(1);
    expect(pts.length).toBeLessThan(20);
    const doc = new Doc();
    const from = doc.edit('a', () => doc.addAtom(0, 0).id);
    expect(chainFrom(doc, from, { x: 0, y: 0 }, 4, 0)).toHaveLength(5);
  });
});
