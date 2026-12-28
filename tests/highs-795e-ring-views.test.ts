// @vitest-environment jsdom
//
// Changing a ring's view (flat, chair, boat) never invents a configuration for a ring centre whose
// face was not given, also when its group starts with a double bond (a vinyl, an acetyl, a
// carboxyl group). Such a group can't be drawn wavy on the chair (a wavy bond beside a double
// bond says its E or Z is not known), so its place on the chair is noted as no face given, and
// drawn flat again it is a plain bond, not a wedge from where the chair happened to put it.
//
// Sources of the molecules: 1-ethenyl-4-methylcyclohexane, 1-(4-methylcyclohexyl)ethan-1-one,
// 4-methylcyclohexane-1-carboxylic acid and 2-methylcyclohexane-1-carboxylic acid, cis or trans not
// given: test structures written here as SMILES (OpenSMILES specification; no @, so no
// configuration). The same SMILES read by RDKit is what the drawing must still give.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { addMolfile } from '../src/io/chem-formats';
import { stepRing, viewRingOf, type RingStep } from '../src/chem/ring-views';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const smilesOf = (doc: Doc): string => { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock); try { return m.get_smiles(); } finally { m.delete(); } };
const canonical = (smi: string) => { const m = RDKit.get_mol(smi); try { return m.get_smiles() as string; } finally { m.delete(); } };

function drawn(smi: string): Doc {
  const m = RDKit.get_mol(smi);
  m.set_new_coords(true);
  const doc = new Doc();
  doc.bulk(() => addMolfile(doc, m.get_molblock(), 200, 200));
  m.delete();
  return doc;
}
/** The one six-membered carbon ring (its atoms with only single bonds and two ring neighbours). */
function ringOf(doc: Doc): number[] {
  const v = viewRingOf(doc, doc.atoms.keys());
  if (!('ring' in v)) throw new Error(v.why);
  return v.ring.ring;
}
const step = (doc: Doc, ring: number[], s: RingStep) => {
  const got = viewRingOf(doc, ring);
  if (!('ring' in got)) throw new Error(got.why);
  doc.edit('ring', () => stepRing(doc, got.ring, s));
};
const stereoBonds = (doc: Doc) => [...doc.bonds.values()].filter((b) => b.display === 'wedge' || b.display === 'hashWedge');

describe('a ring view gives no face to a group on a double bond whose face was not given', () => {
  // (each written with no configuration: the 1,4 and 1,2 rings' cis or trans not given)
  for (const smi of ['C=CC1CCC(C)CC1', 'CC(=O)C1CCC(C)CC1', 'OC(=O)C1CCC(C)CC1', 'OC(=O)C1CCCCC1C']) {
    it(`${smi}: chair, boat and flat again`, () => {
      const want = canonical(smi);
      for (const v of ['chair', 'chair-flip', 'boat'] as const) {
        const doc = drawn(smi);
        const ring = ringOf(doc);
        expect(smilesOf(doc), v).toBe(want);
        step(doc, ring, v);
        expect(smilesOf(doc), `${v}: as the engine reads the ${v}`).toBe(want);
        step(doc, ring, 'flat');
        expect(stereoBonds(doc).map((b) => b.id), `${v} then flat`).toEqual([]);
        expect(smilesOf(doc), `${v} then flat`).toBe(want);
        // and through a second chair
        step(doc, ring, 'chair');
        step(doc, ring, 'flat');
        expect(smilesOf(doc), `${v}, flat, chair, flat`).toBe(want);
      }
    });
  }

  it('a face given by hand on the flat ring after a chair is kept through the chair and back', () => {
    const doc = drawn('OC(=O)C1CCC(C)CC1');
    const ring = ringOf(doc);
    step(doc, ring, 'chair');
    step(doc, ring, 'flat');
    // both faces drawn by hand: a wedge from each ring atom to its group
    const vr = viewRingOf(doc, ring);
    if (!('ring' in vr)) throw new Error(vr.why);
    doc.edit('Wedge', () => { for (const x of vr.ring.subs) doc.updateBond(x.bond, { a1: x.at, a2: x.first, display: 'wedge' }); });
    const given = smilesOf(doc);
    expect(given).toMatch(/@/);
    for (const v of ['chair', 'boat'] as const) {
      step(doc, ring, v);
      expect(smilesOf(doc), v).toBe(given);
      step(doc, ring, 'flat');
      expect(smilesOf(doc), `${v} then flat`).toBe(given);
    }
  });
});

// The "face guessed" note on a single bond means only "this group's face was never given": a face
// given later by any means is kept through the next chair or boat (review of the first repair).
describe('a face given after the chair noted a group as no face given is kept', () => {
  /** The ring bond from ring atom `at` to the next ring atom (not to `not`). */
  const ringBondFrom = (doc: Doc, ring: number[], at: number) => {
    const i = ring.indexOf(at);
    const next = ring[(i + 1) % ring.length];
    return [...doc.bonds.values()].find((b) => (b.a1 === at && b.a2 === next) || (b.a2 === at && b.a1 === next))!;
  };
  const subsOf = (doc: Doc, ring: number[]) => {
    const vr = viewRingOf(doc, ring);
    if (!('ring' in vr)) throw new Error(vr.why);
    return vr.ring.subs;
  };
  /** The bond to the group that starts with a double bond, and the other group's bond. */
  const groups = (doc: Doc, ring: number[]) => {
    const subs = subsOf(doc, ring);
    const db = (id: number) => [...(doc.adj.get(id) ?? [])].some((bid) => doc.bonds.get(bid)!.order === 2);
    // (the group's first atom bonded by a double bond: vinyl CH, carboxyl C)
    const pi = subs.find((x) => db(x.first))!;
    const other = subs.find((x) => x !== pi && !db(x.first) && doc.atoms.get(x.first)!.z === 6)!;
    return { pi, other };
  };

  for (const smi of ['C=CC1CCC(C)CC1', 'OC(=O)C1CCCCC1C']) {
    it(`${smi}: a wedge on a ring bond at the group's carbon, given after a chair, is kept through the next chair`, () => {
      const doc = drawn(smi);
      const ring = ringOf(doc);
      step(doc, ring, 'chair');
      step(doc, ring, 'flat');
      const { pi, other } = groups(doc, ring);
      // the methyl's face by a wedge on its own bond, the other centre's by a wedge on one of its ring bonds
      const rb = ringBondFrom(doc, ring, pi.at);
      doc.edit('Wedge', () => {
        doc.updateBond(other.bond, { a1: other.at, a2: other.first, display: 'wedge' });
        doc.updateBond(rb.id, { a1: pi.at, a2: rb.a1 === pi.at ? rb.a2 : rb.a1, display: 'hashWedge' });
      });
      const given = smilesOf(doc);
      // (both centres given: two @ marks)
      expect(given.match(/@+/g)?.length, given).toBe(2);
      for (const v of ['chair', 'boat'] as const) {
        step(doc, ring, v);
        expect(smilesOf(doc), v).toBe(given);
        step(doc, ring, 'flat');
        expect(smilesOf(doc), `${v} then flat`).toBe(given);
      }
    });
  }

  it('a plain bold look given to the group\'s bond on the chair gives no face: flat again shows none', () => {
    for (const smi of ['C=CC1CCC(C=C)CC1', 'C=CC1CCCCC1C']) {
      const doc = drawn(smi);
      const ring = ringOf(doc);
      const want = canonical(smi);
      step(doc, ring, 'chair');
      const noted = [...doc.bonds.values()].filter((b) => b.faceGuessed);
      expect(noted.length, smi).toBeGreaterThan(0);
      doc.edit('Bold', () => { for (const b of noted) doc.updateBond(b.id, { display: 'bold' }); });
      // (the note stays: a plain bold look is no face for the chair to keep)
      expect(noted.every((b) => doc.bonds.get(b.id)!.faceGuessed), smi).toBe(true);
      step(doc, ring, 'flat');
      expect(smilesOf(doc), `${smi}: flat`).toBe(want);
    }
  });

  it('a wedge drawn on the noted bond on the chair gives its face (the note goes)', () => {
    const doc = drawn('C=CC1CCC(C)CC1');
    const ring = ringOf(doc);
    step(doc, ring, 'chair');
    const b = [...doc.bonds.values()].find((x) => x.faceGuessed)!;
    expect(b).toBeTruthy();
    // (from the ring atom, whose face it gives: one narrow at the group's own atom is that atom's, coordinators #2579)
    const [from, to] = ring.includes(b.a1) ? [b.a1, b.a2] : [b.a2, b.a1];
    doc.edit('Wedge', () => doc.updateBond(b.id, { a1: from, a2: to, display: 'wedge' }));
    expect(doc.bonds.get(b.id)!.faceGuessed).toBeUndefined();
  });

  // (outside review of #1243)
  it('a wedge or a hashed wedge drawn on the noted bond on the chair gives that face', () => {
    // 1-ethenyl-2-methylcyclohexane with the methyl's centre given and the vinyl's not
    const got = (['wedge', 'hashWedge'] as const).map((display) => {
      const doc = drawn('C=CC1CCCC[C@H]1C');
      const ring = ringOf(doc);
      step(doc, ring, 'chair');
      const b = [...doc.bonds.values()].find((x) => x.faceGuessed && x.order === 1)!;
      expect(b).toBeTruthy();
      const at = ring.includes(b.a1) ? b.a1 : b.a2;
      doc.edit('Wedge', () => doc.updateBond(b.id, { a1: at, a2: at === b.a1 ? b.a2 : b.a1, display }));
      const onChair = smilesOf(doc);
      step(doc, ring, 'flat');
      expect(smilesOf(doc), `${display}: flat as on the chair`).toBe(onChair);
      return smilesOf(doc);
    });
    // (both centres given: the cis and the trans isomer, one for each look)
    for (const smi of got) expect(smi.match(/@+/g)?.length, smi).toBe(2);
    expect(got[0]).not.toBe(got[1]);
  });
});

describe('the note on a single bond is saved', () => {
  it('a chair saved as CDXML and opened again keeps its vinyl bond noted, and reads with no configuration', () => {
    const smi = 'C=CC1CCC(C)CC1';
    const doc = drawn(smi);
    step(doc, ringOf(doc), 'chair');
    const noted = [...doc.bonds.values()].filter((b) => b.faceGuessed && b.order === 1);
    expect(noted.length).toBe(1);
    const back = readCdxml(writeCdxml(doc)).doc;
    const again = [...back.bonds.values()].filter((b) => b.faceGuessed && b.order === 1);
    expect(again.length).toBe(1);
    expect(smilesOf(back)).toBe(canonical(smi));
    step(back, ringOf(back), 'flat');
    expect(smilesOf(back)).toBe(canonical(smi));
  });
});
