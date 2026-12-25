// @vitest-environment jsdom
//
// Coordinators #2405: metal, phosphine and paddlewheel labels that were misread. Structures are compared by formula and by
// the chemistry engine's own reading of the label (no source needed: the formulas are written out from the labels themselves).
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { atomWarnings } from '../src/chem/warnings';
import { labelGraph } from '../src/chem/labels';
import { metalAfterLigands } from '../src/chem/elements';
import { readSpecies, speciesFormula } from '../src/chem/species';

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
const formula = (text: string): string | null => { const s = readSpecies(text); return s ? speciesFormula(s) : null; };
const warnings = (text: string, side = 0): string[] => { const { doc, a } = label(text, side); return atomWarnings(doc, a); };

describe('a charge typed raised at a label\'s end', () => {
  it('is the charge the label reads with, on a bond and in a text box', () => {
    for (const text of ['(PPh3)2Pd\u00b2\u207a', '(PPh3)2Pd2\u207a', '(PPh3)2Pd2+']) {
      expect(labelGraph(text, 1), text).not.toBeNull();
      expect(warnings(text, 1), text).toEqual([]);
      expect(formula(text), text).toBe('C36H30P2Pd 2+');
    }
    // (an en dash for the sign, as a file or a text box may have it)
    expect(formula('(CO)4Fe2\u2013')).toBe('C4FeO4 2\u2212');
    expect(labelGraph('Fe\u00b2\u207a', 1)).not.toBeNull();
  });
});

describe('a complex in square brackets', () => {
  it('is read as the same label in round ones', () => {
    expect(labelGraph('[(PPh3)2Pd]2+', 1)).not.toBeNull();
    expect(formula('[(PPh3)2Pd]2+')).toBe('C36H30P2Pd 2+');
    expect(labelGraph('[NH4]2SO4', 1)).toEqual(labelGraph('(NH4)2SO4', 1));
    expect(labelGraph('[BF4]-', 1)).toEqual(labelGraph('BF4-', 1));
  });
  it('is no isotope and no group of its own', () => {
    expect(labelGraph('[13C]H3', 1)).toBeNull();
    expect(labelGraph('[Fe(III)(CN)6]', 1)).toBeNull();
  });
});

describe('a geometry written before a complex', () => {
  it('is read as the complex it names', () => {
    expect(formula('cis-(PPh3)2Pt2+')).toBe('C36H30P2Pt 2+');
    expect(formula('trans-PdCl2(PPh3)2')).toBe('C36H30Cl2P2Pd');
    expect(labelGraph('fac-Mn(CO)3Cl', 1)).not.toBeNull();
    // (a name that only starts the same way is still no formula)
    expect(formula('cis-2-butene')).toBeNull();
  });
});

describe('an isocyanide ligand', () => {
  it('is on the metal by its own carbon, however it is written', () => {
    expect(formula('Ni(CNtBu)4')).toBe('C20H36N4Ni');
    expect(formula('(CNiPr)4Ni2+')).toBe('C16H28N4Ni 2+');
    expect(formula('(MeNC)4Ni')).toBe('C8H12N4Ni');
    // (each ligand on the metal, never a chain from one to the next)
    const g = labelGraph('Ni(CNMe)4', 0)!;
    expect(g.bonds.filter((b) => b.a === 0 || b.b === 0)).toHaveLength(4);
    // (a cyanide is no isocyanide: its nitrogen carries nothing)
    expect(formula('Fe(CN)6 3-')).toBe('C6FeN6 3\u2212');
  });
});

describe('a metal with more ligands than one takes', () => {
  it('is no single metal with that charge, however its carboxylates are spelled', () => {
    for (const text of ['(OAc)4(H2O)2Rh2+', '(AcO)4(H2O)2Rh2+', '(TFA)4(H2O)2Rh2+', '(OAc)4Rh2+'])
      expect(metalAfterLigands(text), text).toBeNull();
    // (a cyclopentadienyl in brackets of its own holds the two sites a bare one does)
    expect(metalAfterLigands('(Cp)2(CO)4Fe2+')).toBeNull();
    expect(metalAfterLigands('Cp2(CO)4Fe2+')).toBeNull();
    expect(metalAfterLigands('(PPh3)2Pd2+')).toMatchObject({ metal: 'Pd' });
  });
  it('is no single metal where a ligand holds a second one', () => {
    expect(metalAfterLigands('(Ph2PtBu)2Pd2+')).toBeNull();
    expect(metalAfterLigands('(Me2NiPr)2Pd2+')).toBeNull();
    // (the P of PtBu3 and the N of NiPr2 at the start of their ligand are no metals)
    expect(metalAfterLigands('(PtBu3)2Pd2+')).toMatchObject({ metal: 'Pd' });
    expect(metalAfterLigands('(NiPr2)2Pd2+')).toMatchObject({ metal: 'Pd' });
  });
});

describe('a phosphine written after a metal', () => {
  it('is the phosphine, with the groups its name writes beside its tert-butyls', () => {
    expect(formula('ClAuPtBuMe2')).toBe('C6H15AuClP');
    expect(formula('ClAuPtBu2Me')).toBe('C9H21AuClP');
    expect(formula('ClAuPtBu3')).toBe('C12H27AuClP');
    // (with nothing of a phosphine's name after it, it stays platinum)
    expect(formula('ClAuPtBu')).toBe('C4H9AuClPt');
  });
});

describe('an acyl label on a double bond to a metal', () => {
  it('is past its valence, whichever way round it is written', () => {
    const doubleOnMetal = (text: string): string[] => {
      const doc = new Doc();
      let id = 0;
      doc.edit('d', () => {
        const m = doc.addAtom(0, 0, 46).id;
        id = doc.addAtom(30, 0, 6, { label: text }).id;
        doc.addBond(m, id, 2);
      });
      return atomWarnings(doc, doc.atoms.get(id)!);
    };
    for (const text of ['PhCO', 'MeCO', 'Ac', 'Bz', 'COPh'])
      expect(doubleOnMetal(text).join(' '), text).toContain('has 5 bonds');
    // (a carbonyl ligand gives the metal its pair, so it is not)
    expect(doubleOnMetal('CO')).toEqual([]);
    expect(doubleOnMetal('PPh3')).toEqual([]);
  });
});
