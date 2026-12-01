// @vitest-environment jsdom
//
// Outside review, batch C: drawing a cyclohexane as a chair and back never changes the molecule
// the chemistry engine reads. The invariant is the canonical isomeric SMILES before and after
// (stereocentres and the cis/trans relationship of ring substituents, IUPAC 2013 recommendations,
// P-9; the test molecules are textbook dimethylcyclohexanes and bicyclohexyls).

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type BondDisplay } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { stepRing, viewRingOf, type RingStep } from '../src/chem/ring-views';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const smilesOfDoc = (doc: Doc): string => {
  const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock);
  try { return m.get_smiles(); } finally { m.delete(); }
};

/** A flat cyclohexane (corner at the top) at a middle, with substituents: ring place and how the bond is drawn (two on one place spread apart). */
function hexAt(doc: Doc, cx: number, cy: number, subs: [number, BondDisplay][]): { ring: number[]; subs: number[] } {
  const L = doc.style.bondLength;
  const ring: number[] = [];
  for (let k = 0; k < 6; k++) { const t = (-90 + 60 * k) * Math.PI / 180; ring.push(doc.addAtom(cx + L * Math.cos(t), cy + L * Math.sin(t)).id); }
  ring.forEach((id, k) => doc.addBond(id, ring[(k + 1) % 6], 1));
  const out: number[] = [];
  const count = new Map<number, number>();
  for (const [k, d] of subs) {
    const n = count.get(k) ?? 0;
    count.set(k, n + 1);
    const t = (-90 + 60 * k + (subs.filter((s) => s[0] === k).length === 2 ? (n ? 30 : -30) : 0)) * Math.PI / 180;
    const a = doc.atoms.get(ring[k])!;
    const s = doc.addAtom(a.x + L * Math.cos(t), a.y + L * Math.sin(t));
    doc.addBond(ring[k], s.id, 1, d);
    out.push(s.id);
  }
  return { ring, subs: out };
}
const step = (doc: Doc, ring: number[], s: RingStep) => {
  const got = viewRingOf(doc, ring);
  if (!('ring' in got)) throw new Error(got.why);
  doc.edit('ring', () => stepRing(doc, got.ring, s));
};

describe('chair drawings keep the stereochemistry', () => {
  it('keeps both chairs of a bicyclohexyl, the second one too, when the molecule is read', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let a: number[] = [], b: number[] = [];
    doc.bulk(() => {
      // ring A: 1,3-methyls and, at its third place, a methyl (hashed) and ring B
      const A = hexAt(doc, 200, 200, [[1, 'wedge'], [5, 'hashWedge'], [3, 'hashWedge'], [3, 'solid']]);
      // ring B: its first place quaternary too (a methyl, wedged, and ring A), and 3,5-methyls
      const B = hexAt(doc, 200 + 2 * L, 200 + 4 * L, [[0, 'wedge'], [2, 'wedge'], [4, 'hashWedge']]);
      doc.addBond(A.subs[3], B.ring[0], 1);
      // (the plain bond's far atom from ring A stands in as nothing: ring B's first atom is bonded to ring A's place 3)
      doc.removeAtom(A.subs[3]);
      doc.addBond(A.ring[3], B.ring[0], 1);
      a = A.ring; b = B.ring;
    });
    const want = smilesOfDoc(doc);
    expect(want.match(/@/g)?.length).toBeGreaterThanOrEqual(6);
    step(doc, a, 'chair');
    expect(smilesOfDoc(doc), 'ring A a chair').toBe(want);
    step(doc, b, 'chair');
    expect(smilesOfDoc(doc), 'both rings chairs').toBe(want);
    step(doc, a, 'flat');
    expect(smilesOfDoc(doc), 'ring A flat again').toBe(want);
  });

  it('reads a plain dashed bond as away from the viewer, as the chemistry engine does', () => {
    const doc = new Doc();
    let a: number[] = [];
    doc.bulk(() => { a = hexAt(doc, 200, 200, [[0, 'dash'], [1, 'wedge']]).ring; });
    const want = smilesOfDoc(doc);
    expect(want).toContain('@');
    step(doc, a, 'chair');
    expect(smilesOfDoc(doc)).toBe(want);
    step(doc, a, 'flat');
    expect(smilesOfDoc(doc)).toBe(want);
  });

  it('gives no face to groups drawn without one (1,2-dimethylcyclohexane, cis or trans not given)', () => {
    const doc = new Doc();
    let a: number[] = [];
    doc.bulk(() => { a = hexAt(doc, 200, 200, [[0, 'solid'], [1, 'solid']]).ring; });
    const want = smilesOfDoc(doc);
    expect(want).not.toContain('@');
    step(doc, a, 'chair');
    expect(smilesOfDoc(doc), 'chair').toBe(want);
    step(doc, a, 'flat');
    expect(smilesOfDoc(doc), 'flat again').toBe(want);
    // a lone methyl still goes equatorial, drawn plain
    const one = new Doc();
    let r: number[] = [];
    one.bulk(() => { r = hexAt(one, 200, 200, [[0, 'solid']]).ring; });
    step(one, r, 'chair');
    expect([...one.bonds.values()].every((x) => x.display === 'solid')).toBe(true);
  });

  it('draws a group wavy only where it is on one of two or more ring stereocenters', () => {
    // A ring carbon is a stereocenter (and two of them make cis and trans) only with two different
    // groups on it besides the ring: IUPAC 2013 recommendations, P-93 (configuration; cis and trans on rings).
    // 4-methylcyclohexanone: C1 carries =O, so C4 is the only center and there is no cis or trans;
    // 1,4,4-trimethylcyclohexane: C4's two methyls are the same group; 1,4-dimethylpiperidine: the
    // ring nitrogen inverts and is not a stereocenter. 1,4-dimethylcyclohexane has cis and trans.
    const wavies = (subs: [number, BondDisplay][], edit?: (doc: Doc, ring: number[], subs: number[]) => void) => {
      const doc = new Doc();
      let ring: number[] = [], made: number[] = [];
      doc.bulk(() => { ({ ring, subs: made } = hexAt(doc, 200, 200, subs)); edit?.(doc, ring, made); });
      const want = smilesOfDoc(doc);
      step(doc, ring, 'chair');
      expect(smilesOfDoc(doc)).toBe(want);
      return [...doc.bonds.values()].filter((b) => b.display === 'wavy').length;
    };
    const ketone = (doc: Doc, _r: number[], subs: number[]) => {
      const o = subs[1];
      doc.updateAtom(o, { z: 8 });
      const b = [...doc.bonds.values()].find((x) => x.a1 === o || x.a2 === o)!;
      doc.updateBond(b.id, { order: 2 });
    };
    expect(wavies([[0, 'solid'], [3, 'solid']], ketone), '4-methylcyclohexanone').toBe(0);
    expect(wavies([[0, 'solid'], [3, 'solid'], [3, 'solid']]), '1,4,4-trimethylcyclohexane').toBe(0);
    expect(wavies([[0, 'solid'], [3, 'solid']], (doc, ring) => doc.updateAtom(ring[0], { z: 7 })), '1,4-dimethylpiperidine').toBe(0);
    expect(wavies([[0, 'solid'], [3, 'solid']]), '1,4-dimethylcyclohexane').toBe(2);
  });

  it('keeps a chair turned half round on the page the same molecule (not its mirror image)', () => {
    const doc = new Doc();
    let a: number[] = [];
    doc.bulk(() => { a = hexAt(doc, 200, 200, [[0, 'wedge'], [1, 'hashWedge'], [3, 'wedge']]).ring; });
    const want = smilesOfDoc(doc);
    step(doc, a, 'chair');
    // turned 180° in the page (x and y both reversed is a turn, not a mirror)
    doc.edit('Rotate', () => { for (const at of [...doc.atoms.values()]) doc.updateAtom(at.id, { x: 400 - at.x, y: 400 - at.y }); });
    expect(smilesOfDoc(doc)).toBe(want);
    step(doc, a, 'flat');
    expect(smilesOfDoc(doc)).toBe(want);
  });
});
