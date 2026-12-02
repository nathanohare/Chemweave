// @vitest-environment jsdom
//
// Outside review, batch C: Clean Up Structure (and every option Clean Up Options offers, the
// flipped ones included) keeps the molecule the chemistry engine reads, compared as canonical
// isomeric SMILES before and after:
// - a double bond in a ring of eight or more atoms keeps its E or Z ((E)-cyclooctene stays E:
//   IUPAC 2013 recommendations, P-9 (P-93, configuration of double bonds), give a ring double
//   bond E or Z from eight ring atoms up; cyclooctene is the smallest ring with a stable trans isomer);
// - a stereocentre drawn with plain bold and hashed bonds (read as toward and away from the
//   viewer) keeps its configuration (L-alanine, PubChem CID 5950);
// - a double bond drawn straight on (its configuration not given: IUPAC 2006, Graphical
//   representation of stereochemical configuration, Pure Appl. Chem. 78, 1897) is not given one
//   (but-2-ene stays unspecified).

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { addMolfile } from '../src/io/chem-formats';
import { cleanUpWays, cleanUpOptions } from '../src/chem/cleanup';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const smilesOfDoc = (doc: Doc): string => {
  const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock);
  try { return m.get_smiles(); } finally { m.delete(); }
};
const fromSmiles = (smi: string) => {
  const m = RDKit.get_mol(smi);
  const want = m.get_smiles() as string;
  const doc = new Doc();
  doc.bulk(() => addMolfile(doc, m.get_molblock(), 200, 200));
  m.delete();
  return { doc, want };
};
/** Every atom nudged a little, the same way each run (as the Clean Up tests make a drawing messy). */
const messy = (doc: Doc) => {
  const L = doc.style.bondLength;
  let i = 0;
  doc.bulk(() => {
    for (const a of [...doc.atoms.values()]) {
      i++;
      doc.updateAtom(a.id, { x: a.x * 1.1 + Math.sin(i * 12.9898) * L * 0.15, y: a.y * 0.95 + Math.cos(i * 78.233) * L * 0.15 });
    }
  });
};
const cleanUp = (doc: Doc) => {
  const ways = doc.fragments().map((f) => cleanUpWays(doc, f)[0]).filter(Boolean);
  doc.bulk(() => {
    for (const w of ways) {
      for (const [id, p] of w.moves) doc.updateAtom(id, { x: p.x, y: p.y });
      for (const [id, d] of w.displays) doc.updateBond(id, { display: d });
    }
  });
};
/** Each Clean Up Options choice tried in turn (put back after each): the molecule it gives, by its label. */
const eachOption = (doc: Doc, check: (label: string) => void) => {
  for (const o of cleanUpOptions(doc, doc.fragments()[0])) {
    const atoms = [...doc.atoms.values()].map((a) => [a.id, a.x, a.y] as const);
    const bonds = [...doc.bonds.values()].map((b) => [b.id, b.display] as const);
    doc.bulk(() => {
      for (const [id, p] of o.pos) doc.updateAtom(id, { x: p.x, y: p.y });
      for (const [id, d] of o.displays) doc.updateBond(id, { display: d });
    });
    check(o.label);
    doc.bulk(() => {
      for (const [id, x, y] of atoms) doc.updateAtom(id, { x, y });
      for (const [id, d] of bonds) doc.updateBond(id, { display: d });
    });
  }
};

describe('Clean Up keeps E and Z of a double bond in a large ring', () => {
  for (const [name, smi] of [['(E)-cyclooctene', 'C1CCC/C=C/CC1'], ['(E)-cyclodecene', 'C1CCCC/C=C/CCC1'], ['(Z)-cyclodecene', 'C1CCCC/C=C\\CCC1']]) {
    it(name, () => {
      const { doc, want } = fromSmiles(smi);
      expect(want).toMatch(/[/\\]/);
      expect(smilesOfDoc(doc)).toBe(want);
      cleanUp(doc);
      expect(smilesOfDoc(doc), 'cleaned up as drawn').toBe(want);
      messy(doc);
      expect(smilesOfDoc(doc)).toBe(want);
      cleanUp(doc);
      expect(smilesOfDoc(doc), 'cleaned up from a messy drawing').toBe(want);
    });
  }
  it('a small ring is still made regular (cyclohexene)', () => {
    const { doc, want } = fromSmiles('C1CCC=CC1');
    messy(doc);
    cleanUp(doc);
    expect(smilesOfDoc(doc)).toBe(want);
    // every bond the same length (Clean Up keeps the size it was drawn at)
    const lengths = [...doc.bonds.values()].map((b) => { const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!; return Math.hypot(p.x - q.x, p.y - q.y); });
    for (const l of lengths) expect(l).toBeCloseTo(lengths[0], 3);
  });
});

describe('Clean Up Options keep stereocentres drawn with plain bold and hashed bonds', () => {
  it('L-alanine with a bold and a hashed bond: every option, flipped ones too', () => {
    const { doc, want } = fromSmiles('C[C@@H](C(=O)O)N');
    doc.bulk(() => {
      for (const b of [...doc.bonds.values()]) {
        if (b.display === 'wedge') doc.updateBond(b.id, { display: 'bold' });
        else if (b.display === 'hashWedge') doc.updateBond(b.id, { display: 'hash' });
      }
    });
    expect([...doc.bonds.values()].some((b) => b.display === 'bold' || b.display === 'hash')).toBe(true);
    expect(smilesOfDoc(doc)).toBe(want);
    let n = 0;
    eachOption(doc, (label) => { n++; expect(smilesOfDoc(doc), label).toBe(want); });
    expect(n).toBeGreaterThan(1);
    messy(doc);
    cleanUp(doc);
    expect(smilesOfDoc(doc), 'cleaned up from a messy drawing').toBe(want);
  });
  it('L-alanine with wedges: every option, flipped ones too', () => {
    const { doc, want } = fromSmiles('C[C@@H](C(=O)O)N');
    eachOption(doc, (label) => expect(smilesOfDoc(doc), label).toBe(want));
  });
});

describe('Clean Up gives no E or Z to a double bond drawn straight on', () => {
  it('but-2-ene drawn in a straight line stays unspecified', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    doc.bulk(() => {
      const a = [0, 1, 2, 3].map((k) => doc.addAtom(100 + k * L, 100));
      doc.addBond(a[0].id, a[1].id);
      doc.addBond(a[1].id, a[2].id, 2);
      doc.addBond(a[2].id, a[3].id);
    });
    const before = smilesOfDoc(doc);
    expect(before).not.toMatch(/[/\\]/);
    cleanUp(doc);
    expect(smilesOfDoc(doc)).toBe(before);
  });
  it('a drawn (E)-but-2-ene keeps E', () => {
    const { doc, want } = fromSmiles('C/C=C/C');
    messy(doc);
    cleanUp(doc);
    expect(smilesOfDoc(doc)).toBe(want);
  });
});
