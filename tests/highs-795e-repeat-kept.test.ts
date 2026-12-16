// @vitest-environment jsdom
//
// A structure with a numbered repeat group (a Multiple Group, labelled 3) is kept and weighed as the
// whole molecule when it is added to the Compound Library (its kept molfile and the molfile its
// formula, weight and SMILES come from) or kept as an SI compound's structure: a molfile has no
// repeat groups, so the group is drawn out first, as the Analysis panel weighs it.
//
// Sources: n-octane, SMILES CCCCCCCC (PubChem CID 356); n-butane, SMILES CCCC (PubChem CID 7843).

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { bracketsAround } from '../src/objects';
import { REPEAT_ATOM_CAP } from '../src/chem/polymer';
import { numberedLeft, saltMolfile } from '../src/library/structures';
import { drawingMolfileToKeep } from '../src/io/chem-formats';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const smilesOfMol = (mb: string) => { const m = RDKit.get_mol(mb); try { return m.get_smiles() as string; } finally { m.delete(); } };

/** CH3–[CH2–CH2]–CH3 with brackets round the middle two carbons, labelled `label`. */
function butane(label: string): Doc {
  const doc = new Doc();
  doc.edit('d', () => {
    const a = [0, 1, 2, 3].map((i) => doc.addAtom(312 + i * 12.47, i % 2 ? 92.8 : 100));
    for (let i = 0; i < 3; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
    const [l, r] = bracketsAround({ x1: 318, y1: 84, x2: 343, y2: 108 }, 'square');
    doc.addShape(l);
    doc.addShape({ ...r, repeat: label });
  });
  return doc;
}

describe('a numbered repeat group is kept and weighed as the whole molecule', () => {
  it('Compound Library: CH3-[CH2CH2]3-CH3 is weighed and kept as n-octane, not n-butane', () => {
    const doc = butane('3');
    const part = { atoms: [...doc.atoms.keys()], ions: [] };
    // n-octane: PubChem CID 356, SMILES CCCCCCCC
    expect(smilesOfMol(saltMolfile(doc, part))).toBe('CCCCCCCC');
    expect(smilesOfMol(saltMolfile(doc, part, true))).toBe('CCCCCCCC');
    // the drawing itself is not changed (still four carbons and its brackets)
    expect(doc.atoms.size).toBe(4);
    expect(numberedLeft(doc, part.atoms)).toBe(false);
  });

  it('an SI compound\'s structure: kept as n-octane', () => {
    // n-octane: PubChem CID 356, SMILES CCCCCCCC
    expect(smilesOfMol(drawingMolfileToKeep(butane('3')))).toBe('CCCCCCCC');
  });

  it('a count too big to draw out gives no formula or weight rather than one unit\'s; a polymer\'s n is a repeat unit', () => {
    const big = butane(String(REPEAT_ATOM_CAP));
    expect(numberedLeft(big, [...big.atoms.keys()])).toBe(true);
    const poly = butane('n');
    expect(numberedLeft(poly, [...poly.atoms.keys()])).toBe(false);
    // n-butane, the unit as drawn, for a count of 1: PubChem CID 7843, SMILES CCCC
    const one = butane('1');
    expect(smilesOfMol(saltMolfile(one, { atoms: [...one.atoms.keys()], ions: [] }))).toBe('CCCC');
  });
});
