// @vitest-environment jsdom
//
// Labels: an acyloxy group written first on silicon, phosphorus, sulfur or a metal, a thiol or thioether in brackets inside a label,
// tri-tert-butylphosphonium, whole oxide ions on a bond, metal salts and hydroxide ions typed as one label, and an acid's − on a label alone.
// SMILES are the compounds' names written out.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { labelTip, labelTipBonds } from '../src/chem/label-tip';
import { oneBondSmiles } from '../src/chem/expand';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { Doc } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const canonical = (text: string): string => { const m = RDKit.get_mol(text); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };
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
const warned = ({ doc, id }: { doc: Doc; id: number }): string => atomWarnings(doc, doc.atoms.get(id)!).join(' ');
const tip = ({ doc, id }: { doc: Doc; id: number }): string | undefined => { const a = doc.atoms.get(id)!; return labelTip(a.label!, labelTipBonds(doc, a), a.group, undefined, a.charge)?.smiles; };

describe('an acyloxy group written first', () => {
  // no source needed: trimethylsilyl acetate, benzoate, trifluoroacetate and formate, and the acetates of the group named, written out
  it.each([
    ['MeCO2SiMe2', 'CC(=O)O[Si](C)(C)C'], ['AcOSiMe2', 'CC(=O)O[Si](C)(C)C'], ['PhCO2SiMe2', 'O=C(c1ccccc1)O[Si](C)(C)C'],
    ['CF3CO2SiMe2', 'O=C(C(F)(F)F)O[Si](C)(C)C'], ['CH3CO2SiMe2', 'CC(=O)O[Si](C)(C)C'], ['HCO2SiMe2', 'O=CO[Si](C)(C)C'], ['MeOCO2SiMe2', 'COC(=O)O[Si](C)(C)C'],
    ['MeCO2PPh', 'CC(=O)OP(C)c1ccccc1'], ['MeCO2S', 'CC(=O)OSC'], ['MeCO2Pd', 'CC(=O)O[Pd]C'],
  ])('%s is joined by the atom after it', (label, smiles) => {
    expect(saved(drawn(label))).toBe(canonical(smiles));
    expect(warned(drawn(label))).toBe('');
  });
  it('one that has no bond left is marked', () => {
    for (const label of ['MeCO2SiMe3', 'AcOSiMe3', 'MeCO2PPh2', 'MeCO2PO']) expect(warned(drawn(label)), label).toContain("can't be read");
    // no source needed: trimethylsilyl acetate alone
    expect(saved(drawn('MeCO2SiMe3', 0, true))).toBe(canonical('CC(=O)O[Si](C)(C)C'));
    expect(canonical(tip(drawn('MeCO2SiMe3', 0, true)) ?? '')).toBe(canonical('CC(=O)O[Si](C)(C)C'));
  });
  it('one that reads as written is joined by its first atom still', () => {
    // no source needed: ethyl trimethylsilyl carbonate, and zinc's acetate on an oxygen
    expect(saved(drawn('CH2OCO2SiMe3'))).toBe(canonical('CCOC(=O)O[Si](C)(C)C'));
    expect(warned(drawn('MeCO2ZnO'))).toBe('');
  });
  it('on a carbon it is the ester it was', () => {
    // no source needed: ethyl acetate
    for (const label of ['MeCO2CH2', 'AcOCH2']) expect(saved(drawn(label)), label).toBe(canonical('CCOC(C)=O'));
  });
});

describe('a thiol, thioether or phosphine in brackets', () => {
  // no source needed: 2-mercaptopropanoic acid, 3-mercapto-2-methylpropanoic acid and the others, written out
  it.each([
    ['CH(SH)CO2H', 'CC(S)C(=O)O'], ['CH(CH2SH)CO2H', 'CC(CS)C(=O)O'], ['CH(SMe)Me', 'CC(C)SC'], ['C(SH)Me2', 'CC(C)(C)S'],
    ['CH(SMe)2', 'CSC(C)SC'], ['C(SPh)3', 'CC(Sc1ccccc1)(Sc1ccccc1)Sc1ccccc1'], ['N(PPh2)2', 'CN(P(c1ccccc1)c1ccccc1)P(c1ccccc1)c1ccccc1'], ['CH(SeMe)2', 'C[Se]C(C)[Se]C'],
    ['(MeS)2CH', 'CSC(C)SC'], ['(PPh2)2CH', 'CC(P(c1ccccc1)c1ccccc1)P(c1ccccc1)c1ccccc1'], ['(CH2SH)2CH', 'CC(CS)CS'], ['(HSCH2)2CH', 'CC(CS)CS'], ['HO2CCH(CH2SH)NH', 'CNC(CS)C(=O)O'],
    ['CH(PPh2)Me', 'CC(C)P(c1ccccc1)c1ccccc1'], ['CH(SO2Ph)Me', 'CC(C)S(=O)(=O)c1ccccc1'],
  ])('%s has it on the atom before', (label, smiles) => {
    expect(saved(drawn(label))).toBe(canonical(smiles));
    expect(warned(drawn(label))).toBe('');
  });
  it.each([
    // no source needed: N-methylcysteine and its methyl ester, 2-(methylamino)ethanethiol, 2-methoxyethanethiol and the others, written out
    ['HSCH2CH(CO2H)S', 'CSC(CS)C(=O)O'], ['HSCH2CH(CO2H)NMe', 'CN(C)C(CS)C(=O)O'], ['HSC(CH3)2CH(CO2H)NH', 'CNC(C(=O)O)C(C)(C)S'], ['HS(CH2)3', 'CCCCS'], ['HS(CH2CH2O)3', 'COCCOCCOCCS'], ['HSCH2CMe2O', 'COC(C)(C)CS'], ['HSCH2CH(CO2H)', 'CC(CS)C(=O)O'],
    ['HSCH2CH2COS', 'CSC(=O)CCS'], ['HSC6H4O', 'COc1ccc(S)cc1'], ['HSCH2CH2OCH2CH2O', 'COCCOCCS'],
    ['HSCH2CH(CO2H)NH', 'CNC(CS)C(=O)O'], ['HSCH2CH(CO2Me)NH', 'CNC(CS)C(=O)OC'], ['HSCH2CH2NH', 'CNCCS'], ['HSCH2CH2O', 'COCCS'], ['HSCH2CH2S', 'CSCCS'],
    ['HSeCH2CH(CO2H)NH', 'CNC(C[SeH])C(=O)O'], ['H2PCH2CH2NH', 'CNCCP'], ['HSCH2CH(NH2)CO', 'CC(=O)C(N)CS'], ['HSCH2CH2CO', 'CC(=O)CCS'],
  ])('%s, a thiol, selenol or phosphine written first, is joined by its other end', (label, smiles) => {
    expect(saved(drawn(label))).toBe(canonical(smiles));
    expect(warned(drawn(label))).toBe('');
  });
  it('a sulfur or sulfonyl alone in brackets is still in the chain', () => {
    // no source needed: ethyl methyl sulfide and ethyl methyl sulfone
    expect(saved(drawn('CH2(S)CH3'))).toBe(canonical('CCSC'));
    expect(saved(drawn('CH2(SO2)CH3'))).toBe(canonical('CCS(C)(=O)=O'));
  });
});

describe('ions typed as text', () => {
  it('HPtBu3+ is tri-tert-butylphosphonium, not platinum', () => {
    // no source needed: the protonated phosphine, written out
    expect(saved(drawn('HPtBu3+', 0, true))).toBe(canonical('CC(C)(C)[PH+](C(C)(C)C)C(C)(C)C'));
    expect(canonical(tip(drawn('HPtBu3+', 0, true)) ?? '')).toBe(canonical('CC(C)(C)[PH+](C(C)(C)C)C(C)(C)C'));
    expect(saved(drawn('HPtBu3BF4', 0, true))).toBe(canonical('CC(C)(C)[PH+](C(C)(C)C)C(C)(C)C.F[B-](F)(F)F'));
    expect(saved(drawn('HPtBu2', 0, true))).toBe(canonical('CC(C)(C)PC(C)(C)C'));
  });
  it.each([['CrO4', -2], ['MnO4', -1], ['WO4', -2], ['CrO4--', 0], ['PuO22+', 0], ['MnO4', -2], ['RuO4', -1], ['Cr2O7', -2], ['HCrO4', -1], ['OsO4', 0]])('%s with %d is a whole ion, so on a bond it is marked', (label, charge) => {
    expect(warned(drawn(label, charge))).toContain("can't be read");
    expect(warned(drawn(label, charge, true))).toBe('');
  });
  it('CrO3- on a bond, an ester of chromic acid less its proton, is read', () => {
    expect(warned(drawn('CrO3-'))).toBe('');
  });
  it('a metal’s salt alone is that salt in its tooltip, with no warning', () => {
    // no source needed: praseodymium(III) sulfate, written out
    const d = drawn('Pr2(SO4)3', 0, true);
    expect(canonical(tip(d) ?? '')).toBe(canonical('[Pr+3].[Pr+3].[O-]S(=O)(=O)[O-].[O-]S(=O)(=O)[O-].[O-]S(=O)(=O)[O-]'));
    expect(warned(d)).toBe('');
  });
  it('Al(OH)4 and B(OH)4 with a − beside them have it on the metal or boron in the tooltip', () => {
    // no source needed: tetrahydroxidoaluminate(1−) and tetrahydroxidoborate(1−), written out
    expect(canonical(tip(drawn('Al(OH)4', -1, true)) ?? '')).toBe(canonical('[Al-](O)(O)(O)O'));
    expect(canonical(tip(drawn('B(OH)4', -1, true)) ?? '')).toBe(canonical('[B-](O)(O)(O)O'));
  });
  it('an acid typed alone with a − has it on its oxygen', () => {
    for (const [label, typed] of [['CH2CO2', 'CH2CO2-'], ['CH(OH)CO2', 'CH(OH)CO2-']] as const) {
      const d = drawn(label, -1, true);
      expect(saved(d), label).toBe(saved(drawn(typed, 0, true)));
      expect(oneBondSmiles(d.doc, d.doc.atoms.get(d.id)!), label).toContain('C(=O)[O-]');
    }
    // no source needed: the anion of nitromethane keeps its charge on carbon
    expect(saved(drawn('CH2NO2', -1, true))).toBe(canonical('[CH2-][N+](=O)[O-]'));
  });
});
