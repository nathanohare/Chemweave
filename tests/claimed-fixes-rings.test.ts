// @vitest-environment jsdom
//
// Claimed fixes for aromatic rings, stereo labels, ring geometry and Canvas tools.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type BondDisplay } from '../src/model';
import { circleRing, circleRings, kekulize, ringBonds } from '../src/chem/aromatic';
import { stepRing, viewRingOf } from '../src/chem/ring-views';
import { mayHaveStereo, stereoTags } from '../src/chem/stereo';
import { LiveStereo, type StereoJob } from '../src/chem/live-stereo';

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
