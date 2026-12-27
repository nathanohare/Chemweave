// @vitest-environment jsdom
//
// Labels: a charge the text says and the atom has too, salts typed as one label in the tooltip and Expand Label, C6D5, ethers of
// halogenated alkyls written alkyl first, and Ac+. SMILES are the compounds' names written out; formulas are PubChem's by the CID beside each.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { expandSmiles, expandWithMolblock, oneBondSmiles } from '../src/chem/expand';
import { takesBonds } from '../src/chem/aromatic';
import { formulaFromJson } from '../src/chem/formula';
import { labelTip, labelTipBonds } from '../src/chem/label-tip';
import { toMolfile } from '../src/chem/molfile';
import { readSpecies } from '../src/chem/species';
import { atomWarnings } from '../src/chem/warnings';
import { Doc } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const canonical = (text: string): string => { const m = RDKit.get_mol(text); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };
const formula = (text: string): string => { const m = RDKit.get_mol(text); if (!m) return 'refused'; try { return formulaFromJson(m.get_json()).formula; } finally { m.delete(); } };
/** A label with its charge, on a methyl or alone. */
function drawn(label: string, charge = 0, alone = false): { doc: Doc; id: number } {
  const doc = new Doc();
  const id = doc.edit('Draw', () => {
    const l = doc.addAtom(0, 0, 6, { label, charge }).id;
    if (!alone) doc.addBond(doc.addAtom(-20, 0, 6).id, l);
    return l;
  });
  return { doc, id };
}
const saved = ({ doc }: { doc: Doc }): string => canonical(toMolfile(doc, doc.atoms.keys()).molblock);
function expand({ doc, id }: { doc: Doc; id: number }): void {
  const m = RDKit.get_mol(expandSmiles(doc, id, oneBondSmiles(doc, doc.atoms.get(id)!)!));
  const mb = m.get_molblock();
  m.delete();
  doc.edit('Expand Label', () => { expandWithMolblock(doc, id, mb); });
}
/** The structure the tooltip of a label shows. */
const tip = ({ doc, id }: { doc: Doc; id: number }): string | undefined => { const a = doc.atoms.get(id)!; return labelTip(a.label!, labelTipBonds(doc, a), a.group, undefined, a.charge)?.smiles; };

describe('a charge written in the label and given to the atom too', () => {
  it.each([['NH3+', 1, 'C[NH3+]'], ['NMe3+', 1, 'C[N+](C)(C)C'], ['CO2-', -1, 'CC(=O)[O-]'], ['SO3−', -1, 'CS(=O)(=O)[O-]'], ['PPh3+', 1, 'C[P+](c1ccccc1)(c1ccccc1)c1ccccc1']])('%s is saved with one charge', (label, charge, smiles) => {
    // no source needed: methylammonium, tetramethylammonium, acetate, methanesulfonate and methyltriphenylphosphonium, written out
    expect(saved(drawn(label, charge))).toBe(canonical(smiles));
    expect(saved(drawn(label))).toBe(canonical(smiles));
    const without = label.replace(/[+−-]$/, '');
    expect(saved(drawn(without, charge))).toBe(canonical(smiles));
  });
  it('has the tooltip and warnings of the label with its charge written alone', () => {
    // no source needed: the same label, its charge given once
    for (const [label, charge] of [['NH3+', 1], ['CO2-', -1], ['CH2BF3-', -1], ['BF4-', -1], ['MnO4−', -1], ['NO+', 1], ['AuCl2-', -1]] as const) {
      for (const alone of [false, true]) {
        const twice = drawn(label, charge, alone), once = drawn(label, 0, alone);
        expect(atomWarnings(twice.doc, twice.doc.atoms.get(twice.id)!), label).toEqual(atomWarnings(once.doc, once.doc.atoms.get(once.id)!));
        expect(tip(twice), label).toBe(tip(once));
        // (MnO4− is a whole ion, so on a bond it is marked as unreadable, and an unread label keeps the charge beside it)
        if (label !== 'MnO4−' || alone) expect(saved(twice), label).toBe(saved(once));
      }
    }
    const d = drawn('NH3+', 1);
    expect(atomWarnings(d.doc, d.doc.atoms.get(d.id)!)).toEqual([]);
  });
  it('and expanded with one', () => {
    // no source needed: as above
    for (const [label, charge, smiles] of [['NMe3+', 1, 'C[N+](C)(C)C'], ['CO2-', -1, 'CC(=O)[O-]']] as const) {
      const d = drawn(label, charge);
      expand(d);
      expect(saved(d), label).toBe(canonical(smiles));
    }
  });
});

describe('oxygen ions with their charge given twice', () => {
  it.each([['O2-', 'O2'], ['O3-', 'O3']])('%s with a charge of -1 is %s with that charge', (label, plain) => {
    // no source needed: superoxide and ozonide, the same ion with its charge given once
    const twice = drawn(label, -1, true), once = drawn(plain, -1, true);
    expect(saved(twice)).toBe(saved(once));
    expect(formula(toMolfile(twice.doc, twice.doc.atoms.keys()).molblock)).toMatch(new Map([['O2', /^O2/], ['O3', /^O3/]]).get(plain)!);
    expect(tip(twice)).toBe(tip(once));
  });
});

describe('room for a bond', () => {
  it('is that of the label with its charge given once', () => {
    // no source needed: ammonium has four bonds, and a carboxylate label one
    for (const [label, charge] of [['NH3+', 1], ['CO2-', -1], ['SO3-', -1], ['O-', -1], ['NH2+', 1]] as const) {
      for (const n of [1, 2, 3]) {
        const twice = drawn(label, charge), once = drawn(label);
        expect(takesBonds(twice.doc.atoms.get(twice.id)!, n), `${label} ${n}`).toBe(takesBonds(once.doc.atoms.get(once.id)!, n));
      }
    }
  });
});

describe('a compound typed as one label with no bond', () => {
  it.each(['hydrogen', 'ionic'] as const)('NH4Cl on a line that is no bond (%s) is saved as its ions', (display) => {
    // no source needed: ammonium chloride beside water
    const d = drawn('NH4Cl', 0, true);
    d.doc.edit('Draw', () => { d.doc.addBond(d.id, d.doc.addAtom(20, 0, 8).id, 1, display); });
    expect(saved(d)).toBe(canonical('[NH4+].[Cl-].O'));
    expect(canonical(tip(d) ?? '')).toBe(canonical('[NH4+].[Cl-]'));
  });
  it('NH4Cl on a dative bond still has its warning', () => {
    const d = drawn('NH4Cl', 0, true);
    d.doc.edit('Draw', () => { d.doc.addBond(d.id, d.doc.addAtom(20, 0, 46).id, 1, 'dative'); });
    expect(atomWarnings(d.doc, d.doc.atoms.get(d.id)!).join()).toContain('NH4Cl');
  });
  it.each([
    ['NBS', 'BrN1C(=O)CCC1=O', 'C4H4BrNO2'], // N-bromosuccinimide, CID 67184
    ['DCC', 'C1CCC(CC1)N=C=NC1CCCCC1', 'C13H22N2'], // dicyclohexylcarbodiimide, CID 10868
    ['DMF', 'CN(C)C=O', 'C3H7NO'], // N,N-dimethylformamide, CID 6228
    ['NaCNBH3', '[Na+].N#C[BH3-]', 'CH3BNNa'], // sodium cyanoborohydride, CID 20587905
    ['C6D6', '[2H]c1c([2H])c([2H])c([2H])c([2H])c1[2H]', 'C6D6'], // benzene-d6, six ring carbons with a deuterium on each
  ])('%s is that compound in the tooltip and in Expand Label', (label, smiles, f) => {
    const d = drawn(label, 0, true);
    expect(canonical(tip(d) ?? '')).toBe(canonical(smiles));
    expect(formula(tip(d) ?? '')).toBe(f);
    expect(atomWarnings(d.doc, d.doc.atoms.get(d.id)!)).toEqual([]);
    expand(d);
    expect(saved(d)).toBe(canonical(smiles));
  });
  it.each([
    ['NaHCO3', 'OC(=O)[O-].[Na+]', 'CHNaO3'], // sodium hydrogencarbonate, CID 516892
    ['NaOAc', 'CC(=O)[O-].[Na+]', 'C2H3NaO2'], // sodium acetate, CID 517045
    ['NaOMe', 'C[O-].[Na+]', 'CH3NaO'], // sodium methoxide, CID 10942334
    ['KOtBu', 'CC(C)(C)[O-].[K+]', 'C4H9KO'], // potassium tert-butoxide, CID 23665647
    ['NH4Cl', '[NH4+].[Cl-]', 'ClH4N'], // ammonium chloride, CID 25517
    ['Cs2CO3', '[Cs+].[Cs+].[O-]C(=O)[O-]', 'CCs2O3'], // cesium carbonate, CID 10796
    ['HNO3', 'O[N+](=O)[O-]', 'HNO3'], // nitric acid, CID 944
  ])('%s has the right structure in its tooltip, and no warning', (label, smiles, f) => {
    const d = drawn(label, 0, true);
    expect(canonical(tip(d) ?? '')).toBe(canonical(smiles));
    expect(formula(tip(d) ?? '')).toBe(f);
    expect(atomWarnings(d.doc, d.doc.atoms.get(d.id)!)).toEqual([]);
  });
  it('NaHCO3 is expanded to its ions', () => {
    // no source needed: sodium hydrogencarbonate, written out
    const d = drawn('NaHCO3', 0, true);
    expand(d);
    expect(saved(d)).toBe(canonical('OC(=O)[O-].[Na+]'));
  });
  it('a group alone still shows its open bond', () => {
    for (const label of ['OMe', 'CO2Me', 'NO2', 'PPh2', 'MgBr']) expect(tip(drawn(label, 0, true)), label).toContain('*');
  });
});

describe('labels read as chains or elements', () => {
  it('C6D5 is phenyl-d5', () => {
    // no source needed: toluene with five deuteriums on its ring
    expect(saved(drawn('C6D5'))).toBe(canonical('Cc1c([2H])c([2H])c([2H])c([2H])c1[2H]'));
  });
  it.each([['CF3O', 'COC(F)(F)F'], ['C2F5O', 'COC(F)(F)C(F)(F)F'], ['CF3S', 'CSC(F)(F)F'], ['CCl3O', 'COC(Cl)(Cl)Cl']])('%s on a bond is the ether or thioether', (label, smiles) => {
    // no source needed: the methyl ethers and thioether, as OCF3, OC2F5, SCF3 and OCCl3 give them
    expect(saved(drawn(label))).toBe(canonical(smiles));
  });
  it('Ac+ is the acetyl cation, and Ac3+ is actinium', () => {
    // no source needed: acetylium, C2H3O+; actinium's ion is Ac3+
    expect(readSpecies('Ac+')).toMatchObject({ kind: 'cation', charge: 1, name: 'acetyl cation (acetylium)' });
    expect(readSpecies('Ac+')!.graph.atoms.map((x) => x.z).sort()).toEqual([6, 6, 8]);
    expect(readSpecies('Ac3+')!.graph.atoms.map((x) => [x.z, x.charge])).toEqual([[89, 3]]);
    expect(readSpecies('Ts+')?.graph.atoms.some((x) => x.z === 117)).not.toBe(true);
    // no source needed: americium has no group of its name
    expect(readSpecies('Am+')!.graph.atoms.map((x) => [x.z, x.charge])).toEqual([[95, 1]]);
    expect(readSpecies('Na+')!.graph.atoms.map((x) => [x.z, x.charge])).toEqual([[11, 1]]);
  });
});

describe('a listed compound or a charge given twice beside another atom', () => {
  /** A label joined to a second one. */
  const beside = (label: string, charge: number, to: string, display?: 'hydrogen' | 'ionic'): { doc: Doc; id: number } => {
    const doc = new Doc();
    const id = doc.edit('Draw', () => {
      const l = doc.addAtom(0, 0, 6, { label, charge }).id;
      const b = doc.addBond(doc.addAtom(-20, 0, 6, { label: to }).id, l);
      if (display) b.display = display;
      return l;
    });
    return { doc, id };
  };
  it.each(['DIBAL-H', 'mCPBA', 'toluene', 'pyridine'])('%s on a hydrogen or ionic bond has no warning', (label) => {
    for (const display of ['hydrogen', 'ionic'] as const) {
      const d = beside(label, 0, 'OMe', display);
      expect(atomWarnings(d.doc, d.doc.atoms.get(d.id)!), display).toEqual([]);
    }
    const word = beside('banana', 0, 'OMe', 'hydrogen');
    expect(atomWarnings(word.doc, word.doc.atoms.get(word.id)!)).toHaveLength(1);
  });
  it.each(['OH', 'NH2', 'CN'])('%s with its charge twice is drawn out from a metal as it is with it once', (label) => {
    const smi = (l: string, charge: number): string => { const d = beside(l, charge, 'Pt'); return expandSmiles(d.doc, d.id, oneBondSmiles(d.doc, d.doc.atoms.get(d.id)!)!); };
    expect(smi(`${label}-`, -1)).toBe(smi(`${label}-`, 0));
    expect(smi(`${label}-`, -1)).not.toContain('*');
  });
  it.each(['O2', 'O3', 'S2'])('%s− with a charge of −1 on a metal is saved as with the charge once', (label) => {
    const file = (l: string): string => { const d = beside(l, -1, 'Pt'); return toMolfile(d.doc, d.doc.atoms.keys()).molblock; };
    for (const sign of ['-', '–', '−']) expect(file(label + sign), sign).toBe(file(label));
  });
  it('Ac+ and NMe4+ on their own show no open bond', () => {
    // no source needed: acetylium and tetramethylammonium, written out
    expect(canonical(tip(drawn('Ac+', 0, true)) ?? '')).toBe(canonical('C[C+]=O'));
    expect(canonical(tip(drawn('NMe4+', 0, true)) ?? '')).toBe(canonical('C[N+](C)(C)C'));
  });
});
