// @vitest-environment jsdom
//
// Coordinators #2482: labels whose reading made a structure nobody wrote. Each label is checked by the chemistry engine's
// own reading of it (no source needed: the atoms counted are the ones the label itself writes).
import { describe, expect, it } from 'vitest';
import { structures } from '../src/cli/ops';
import { Doc } from '../src/model';
import { atomWarnings } from '../src/chem/warnings';
import { labelGraph } from '../src/chem/labels';

/** A label on an atom, with a bond to a methyl on its right where `side` says so. */
function label(text: string, side = 0): { doc: Doc; a: Atom } {
  const doc = new Doc();
  let id = 0;
  doc.edit('d', () => {
    id = doc.addAtom(0, 0, 6, { label: text }).id;
    if (side) doc.addBond(doc.addAtom(30, 0, 6).id, id, 1);
  });
  return { doc, a: doc.atoms.get(id)! };
}
type Atom = ReturnType<Doc['atoms']['get']> extends infer T ? NonNullable<T> : never;
const warnings = (text: string, side = 0): string[] => { const { doc, a } = label(text, side); return atomWarnings(doc, a); };
const atoms = (text: string, side = 0): number | null => labelGraph(text, side, 0)?.atoms.length ?? null;

describe('a ring written with fewer hydrogens than the groups beside it', () => {
  it('is left unread and flagged, rather than read as a chain of six carbons', () => {
    for (const text of ['NaOC6H3Me2', 'NaOC6H3(Me)', 'NaOC6H2tBu3', 'NaOC6H3tBu2', 'NaOC6Cl3Me2', 'NaOC6Ph5', 'NaOC6(Me)5', 'NaOC6Cl3(CF3)2']) {
      expect(atoms(text), text).toBeNull();
      expect(warnings(text).join(' '), text).toContain("can't be read as chemistry");
    }
  });
  it('is left unread on a bond as well, where the label sits on a carbon', () => {
    expect(atoms('NaO2CC6H3(Me)', 1)).toBeNull();
    expect(warnings('NaO2CC6H3(Me)', 1).join(' ')).toContain("can't be read as chemistry");
  });
  it('is left unread where what is written before the ring is no group of its own', () => {
    // (a methylene, a sulfonyl and a bracketed group, whose counts of two are not the ring's places)
    for (const text of ['NaOCH2C6H3Me2', 'NaOSO2C6H3Me2', 'NaOC(Me)2C6H3Me2']) {
      expect(atoms(text), text).toBeNull();
      expect(warnings(text).join(' '), text).toContain("can't be read as chemistry");
    }
  });
  it('is read as before where the ring\'s places are all given', () => {
    // (a phenolate's ring, its para methyl, its five fluorines and its five deuteriums: 8, 9, 13 and 13 atoms)
    expect([atoms('NaOC6H5'), atoms('NaOC6H4Me'), atoms('NaOC6F5'), atoms('NaOC6D5')]).toEqual([8, 9, 13, 13]);
    for (const text of ['NaOC6H5', 'NaOC6H4Me', 'NaOC6F5', 'NaOC6D5']) expect(warnings(text), text).toEqual([]);
    // (nor is a chain of six carbons, hexyl or cyclohexyl, taken for a ring short of places)
    expect([atoms('NaOC6H13'), atoms('C6H11', 1), atoms('C6H5', 1)]).toEqual([8, 6, 6]);
    // (one kind of atom all round the ring, and a ring whose groups are written before it, keep the
    // reading they had, right or wrong, and the flags that went with it: this fix leaves them alone)
    expect([atoms('C6D6', 1), atoms('C6F6', 1), atoms('C6Cl6', 1), atoms('C6Cl5', 1), atoms('H5C6O', 1), atoms('F5C6CO2', 1)]).toEqual([12, 12, 12, 11, 7, 14]);
    // (a metal's arene by its Ligand Library name, and metal formulas written out: 15, 15, 13 and 16 atoms)
    expect([atoms('AlCl2(C6Me6)'), atoms('Ru(C6Me6)Cl2'), atoms('C6FeN6'), atoms('K3C6FeN6')]).toEqual([15, 15, 13, 16]);
  });
});

describe('a hydrocarbon ligand in brackets on a transition metal', () => {
  it('leaves Zeise\'s salt unread and flagged, rather than an ethyl on the platinum', () => {
    for (const text of ['KPtCl3(C2H4)', 'KPtCl3C2H4', 'NaPtCl3(C2H4)', 'KPtCl3(C2H2)', 'PtCl3(C2H4)K', '(C2H4)PtCl3K', 'Pt(C2H4)Cl3K', 'KPtCl3(C2H4)(H2O)']) {
      expect(atoms(text), text).toBeNull();
      expect(warnings(text).join(' '), text).toContain("can't be read as chemistry");
    }
  });
  it('is an ethylene of its own beside the platinum, not an ethyl on it, where the label is no salt', async () => {
    // no source needed: PtCl2 with an ethylene, and with a pyridine too
    for (const [text, formula] of [['Pt(C2H4)Cl2', 'C2H4Cl2Pt'], ['PtCl2(C2H4)(py)', 'C7H9Cl2NPt']]) {
      const doc = new Doc();
      doc.edit('Draw', () => doc.addAtom(0, 0, 6, { label: text }));
      const [read] = await structures(doc) as unknown as { formula: string; smiles: string }[];
      expect([read.formula, read.smiles.split('.').includes('C=C')], text).toEqual([formula, true]);
      expect(warnings(text), text).toEqual([]);
    }
  });
  it('still reads a ligand joined by one atom, and the salt without it', () => {
    // (an ethyl, a carbonyl, a triphenylphosphine, the bare chloride salt and ferrocene: 7, 7, 24, 5 and 11 atoms)
    expect([atoms('KPtCl3(C2H5)'), atoms('KPtCl3(CO)'), atoms('KPtCl3(PPh3)'), atoms('KPtCl3'), atoms('Fe(C5H5)2')]).toEqual([7, 7, 24, 5, 11]);
    // (a cyclopentyl, which has one atom to bond by, and ethylene as a bridge between two oxygens, not on the metal)
    expect([atoms('Ti(C5H9)Cl3'), atoms('TiO(C2H4)OH'), atoms('FeO(C2H4)OH'), atoms('NaO(C2H4)OH')]).toEqual([9, 5, 5, 5]);
  });
});
