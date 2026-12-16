// @vitest-environment jsdom
//
// A structure with a numbered repeat group (a Multiple Group, labelled 3) is kept and weighed as the
// whole molecule when it is added to the Compound Library (its kept molfile and the molfile its
// formula, weight and SMILES come from) or kept as an SI compound's structure. The kept molfile
// holds the whole molecule, with the group as a multiple group (BIOVIA CTfile Formats 2020, S-group
// type MUL: every unit's atoms in SAL, the unit shown in SPA, the count in SMT), so any program reads
// the right compound, and this program reads it back as drawn: the drawn unit and its brackets, for
// the SI picture and Edit Structure. The library's kept drawing keeps the brackets too. A group too
// large to draw out is kept as one unit with its brackets (S-group type SRU), and given no formula
// or weight rather than one unit's.
//
// Sources: n-octane, SMILES CCCCCCCC (PubChem CID 356); n-butane, SMILES CCCC (PubChem CID 7843);
// chloroform, trichloromethane, SMILES C(Cl)(Cl)Cl (PubChem CID 6212).

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { bracketsAround } from '../src/objects';
import { REPEAT_ATOM_CAP, repeatGroups } from '../src/chem/polymer';
import { saltMolfile } from '../src/library/structures';
import { drawingMolfileToKeep, engineMolfileOf, keptMolfileDoc } from '../src/io/chem-formats';
import { toMolfile } from '../src/chem/molfile';
import { structureDoc } from '../src/sheet/structure-doc';
import { ACS_1996 } from '../src/style';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const smilesOfMol = (mb: string) => { const m = RDKit.get_mol(mb); try { return m.get_smiles() as string; } finally { m.delete(); } };
const canonical = (smi: string) => smilesOfMol(smi);

/** CH3–[CH2–CH2]–CH3 with brackets round the middle two carbons, labelled `label`. */
function butane(label: string, bracket: 'square' | 'round' = 'square'): Doc {
  const doc = new Doc();
  doc.edit('d', () => {
    const a = [0, 1, 2, 3].map((i) => doc.addAtom(312 + i * 12.47, i % 2 ? 92.8 : 100));
    for (let i = 0; i < 3; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
    const [l, r] = bracketsAround({ x1: 318, y1: 84, x2: 343, y2: 108 }, bracket);
    doc.addShape(l);
    doc.addShape({ ...r, repeat: label });
  });
  return doc;
}

/** C–[Cl] with brackets round the Cl, labelled 3: a group on one bond, each unit on the carbon. */
function chloroform(): Doc {
  const doc = new Doc();
  doc.edit('d', () => {
    const c = doc.addAtom(300, 100);
    const cl = doc.addAtom(312.47, 100, 17);
    doc.addBond(c.id, cl.id, 1);
    const [l, r] = bracketsAround({ x1: 306, y1: 90, x2: 320, y2: 110 }, 'square');
    doc.addShape(l);
    doc.addShape({ ...r, repeat: '3' });
  });
  return doc;
}

/** The drawing a kept molfile reads back as: its atoms, bonds and repeat groups (count and size). */
function readBack(mb: string) {
  const d = keptMolfileDoc(mb, ACS_1996)!;
  const groups = repeatGroups(d).map((g) => ({ text: g.text, inner: g.inner.length, crossing: g.crossing.length, round: g.label.bracket === 'round' }));
  return { atoms: d.atoms.size, bonds: d.bonds.size, groups };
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
  });

  it('an SI compound\'s structure: kept as n-octane, read back as drawn (four carbons and the brackets labelled 3)', () => {
    const kept = drawingMolfileToKeep(butane('3'));
    // another program reads the whole molecule: n-octane, PubChem CID 356
    expect(smilesOfMol(kept)).toBe('CCCCCCCC');
    // the SI picture and Edit Structure: the drawing as drawn, not eight carbons on top of each other
    expect(readBack(kept)).toEqual({ atoms: 4, bonds: 3, groups: [{ text: '3', inner: 2, crossing: 2, round: false }] });
    // and weighed as the whole molecule
    expect(smilesOfMol(engineMolfileOf(kept, ACS_1996))).toBe('CCCCCCCC');
    // edited again and kept again: the same
    const again = drawingMolfileToKeep(keptMolfileDoc(kept, ACS_1996)!);
    expect(readBack(again)).toEqual(readBack(kept));
    // still n-octane, PubChem CID 356
    expect(smilesOfMol(again)).toBe('CCCCCCCC');
  });

  it('a group on one bond (C–[Cl]3) is kept as chloroform and read back as drawn', () => {
    const kept = drawingMolfileToKeep(chloroform());
    // chloroform: PubChem CID 6212, SMILES C(Cl)(Cl)Cl
    expect(smilesOfMol(kept)).toBe(canonical('C(Cl)(Cl)Cl'));
    expect(readBack(kept)).toEqual({ atoms: 2, bonds: 1, groups: [{ text: '3', inner: 1, crossing: 1, round: false }] });
    expect(smilesOfMol(engineMolfileOf(kept, ACS_1996))).toBe(canonical('C(Cl)(Cl)Cl'));
  });

  it('round brackets, a count of 1, and a V3000 molfile keep their brackets too', () => {
    const round = drawingMolfileToKeep(butane('3', 'round'));
    expect(readBack(round).groups).toEqual([{ text: '3', inner: 2, crossing: 2, round: true }]);
    // n-butane, the unit as drawn, for a count of 1: PubChem CID 7843
    const one = drawingMolfileToKeep(butane('1'));
    expect(smilesOfMol(one)).toBe('CCCC');
    expect(readBack(one)).toEqual({ atoms: 4, bonds: 3, groups: [{ text: '1', inner: 2, crossing: 2, round: false }] });
    expect(smilesOfMol(engineMolfileOf(one, ACS_1996))).toBe('CCCC');
  });

  it('V3000: the multiple group is written and read back as drawn', async () => {
    const { expandNumbered } = await import('../src/chem/polymer');
    const { repeatsToWrite } = await import('../src/io/chem-formats');
    const doc = butane('3');
    const ids = [...doc.atoms.keys()];
    const x = expandNumbered(doc, ids, repeatGroups(doc))!;
    const v3 = toMolfile(x.doc, x.ids, '', { files: true, v3000: true, repeats: repeatsToWrite(doc, ids, x) }).molblock;
    expect(v3).toMatch(/MUL 0 ATOMS=\(6 /);
    // n-octane, PubChem CID 356 (read whole, and weighed whole below)
    expect(smilesOfMol(v3)).toBe('CCCCCCCC');
    expect(readBack(v3)).toEqual({ atoms: 4, bonds: 3, groups: [{ text: '3', inner: 2, crossing: 2, round: false }] });
    expect(smilesOfMol(engineMolfileOf(v3, ACS_1996))).toBe('CCCCCCCC');
  });

  it('Compound Library: the kept drawing keeps the brackets, so the entry put back is the same compound', async () => {
    const { libraryPart } = await import('../src/library/structures');
    const { extractDrawing } = await import('../src/io/extract-drawing');
    const { flagOwners } = await import('../src/chem/chiral-flag');
    const doc = butane('3');
    const part = { atoms: [...doc.atoms.keys()], ions: [] };
    const back = structureDoc(extractDrawing(doc, libraryPart(doc, part, flagOwners(doc))).contents(), ACS_1996);
    expect(repeatGroups(back).map((g) => g.text)).toEqual(['3']);
    // n-octane, PubChem CID 356
    expect(smilesOfMol(saltMolfile(back, { atoms: [...back.atoms.keys()], ions: [] }))).toBe('CCCCCCCC');
  });

  it('a count too big to draw out gives no formula or weight rather than one unit\'s (Library and SI); a polymer\'s n is a repeat unit', async () => {
    const { numberedLeft } = await import('../src/chem/polymer');
    const { keptNumberedLeft } = await import('../src/io/chem-formats');
    const big = butane(String(REPEAT_ATOM_CAP));
    expect(numberedLeft(big, [...big.atoms.keys()])).toBe(true);
    // SI: kept as drawn, one unit with its brackets and count, and noted as having no formula
    const kept = drawingMolfileToKeep(big);
    expect(readBack(kept)).toEqual({ atoms: 4, bonds: 3, groups: [{ text: String(REPEAT_ATOM_CAP), inner: 2, crossing: 2, round: false }] });
    expect(keptNumberedLeft(kept, ACS_1996)).toBe(true);
    expect(keptNumberedLeft(drawingMolfileToKeep(butane('3')), ACS_1996)).toBe(false);
    // a polymer's n: kept with its brackets, its unit weighed as before (not a numbered group left)
    const poly = butane('n');
    expect(numberedLeft(poly, [...poly.atoms.keys()])).toBe(false);
    const polyKept = drawingMolfileToKeep(poly);
    expect(readBack(polyKept).groups.map((g) => g.text)).toEqual(['n']);
    expect(keptNumberedLeft(polyKept, ACS_1996)).toBe(false);
  });
});
