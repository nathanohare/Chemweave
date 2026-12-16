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
