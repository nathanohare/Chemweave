// @vitest-environment jsdom
//
// Labels of complexes that gave a wrong structure with no warning (coordinators #2920, items 1 to 3): a last ligand with no brackets after a carbene
// or phosphine, an amine written from its hydrogens, and a charge after an alkyl.
// (no source needed for any structure here: made-up labels, each the same as the one that writes its ligands in brackets of their own, or as the
// SMILES of the ligand the label spells)

import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { countElectrons, countSummary } from '../src/chem/electrons';
import { smilesMolfile } from '../src/chem/molfile';
import { labelAtomAt, labelGraph } from '../src/chem/labels';
import { Doc } from '../src/model';

type RDKitMol = { get_smiles(): string; delete(): void };
let RDKit: { get_mol(text: string): RDKitMol | null };
beforeAll(async () => { RDKit = await (createRequire(import.meta.url)('@rdkit/rdkit') as () => Promise<typeof RDKit>)(); }, 30000);
const read = (text: string): string => { const m = RDKit.get_mol(text); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };

const of = (label: string): { smiles: string; count: string } => {
  const doc = new Doc();
  let id = 0;
  doc.edit('Draw', () => { id = doc.addAtom(0, 0, 6, { label }).id; });
  return { smiles: read(smilesMolfile(doc, doc.atoms.keys()).molblock), count: countElectrons(doc, id).map(countSummary).join() };
};
const same = (a: string, b: string): void => {
  const want = of(b);
  expect(want.smiles, b).toMatch(/\[[A-Z][a-z]?[-+]?\d?\]/);
  expect(of(a), a).toEqual(want);
};

describe('a ligand with no brackets last in a complex’s label', () => {
  it('is a sulfonate or another acid’s anion on the metal by its O, after a carbene or phosphine', () => {
    same('AuIPrOMs', 'Au(IPr)(OMs)'); same('AuIPrOSO2CF3', 'Au(IPr)(OSO2CF3)'); same('AuSIPrOMs', 'Au(SIPr)(OMs)');
    same('AuIMesO2CMe', 'Au(IMes)(O2CMe)'); same('AuIPrOCOPh', 'Au(IPr)(OCOPh)'); same('AuIPrSO3Me', 'Au(IPr)(SO3Me)'); same('AuPPh3OCOMe', 'Au(PPh3)(OCOMe)');
    same('PdMeIPrOCOMe', 'PdMe(IPr)(OCOMe)'); same('AuIPrOP(O)Ph2', 'Au(IPr)(OP(O)Ph2)'); same('AuIPrOCH2Ph', 'Au(IPr)(OCH2Ph)');
    same('PdMePPh3OMe', 'PdMe(PPh3)(OMe)'); same('AuIPrOC(O)Me', 'Au(IPr)(OC(O)Me)'); same('AuIPrOCHMe2', 'Au(IPr)(OCHMe2)'); same('AuXPhosOMs', 'Au(XPhos)(OMs)');
    // no source needed: gold mesylate, the ligand the label spells
    expect(of('AuIPrOMs').smiles.split('.')).toContain(read('CS(=O)(=O)[O][Au]'));
    expect(of('AuIPrOMs').count).toBe('Au(I), d¹⁰, 14 electrons · MLX');
  });
  it('is an alkyl, a halide or a second phosphine, on the metal and not on the phosphine before it', () => {
    same('PdBrPPh3CH3', 'PdBr(PPh3)(CH3)'); same('PdClPPh3CH2SiMe3', 'PdCl(PPh3)(CH2SiMe3)'); same('PtIPPh3COMe', 'PtI(PPh3)(COMe)');
    same('RuCl2IMesPCy3CHPh', 'RuCl2(IMes)(PCy3)(CHPh)');
    same('PdMePCy3Cl-', 'PdMe(PCy3)(Cl)-'); same('PtCl2PPh3PMe3', 'PtCl2(PPh3)(PMe3)'); same('PtMe2IMesCF3', 'PtMe2(IMes)(CF3)');
  });
  it('is an amine written from its hydrogens or its group, H2NPh, HNEt2 or PhNH2', () => {
    same('PdCl2IMesH2NPh', 'PdCl2(IMes)(H2NPh)'); same('PdCl2IPrH2NEt', 'PdCl2(IPr)(H2NEt)'); same('PdCl2H2NPh', 'PdCl2(H2NPh)');
    same('PdCl2PPh3H2NPh', 'PdCl2(PPh3)(H2NPh)'); same('PdCl2PPh3NHMe2', 'PdCl2(PPh3)(NHMe2)');
    same('PdCl2(IMes)H2NPh', 'PdCl2(IMes)(H2NPh)'); same('PdCl2IMesH2NC6H5', 'PdCl2(IMes)(H2NC6H5)'); same('PdCl2IMesH2NCH3', 'PdCl2(IMes)(H2NCH3)');
    same('PdCl2IPrpy', 'PdCl2(IPr)(py)'); same('PdCl2PPh3py', 'PdCl2(PPh3)(py)'); same('Cp*IrCl2PhNH2', 'Cp*IrCl2(H2NPh)');
    // no source needed: aniline and palladium dichloride, as the labels spell them
    expect(of('PdCl2IMesH2NPh').smiles.split('.')).toEqual(expect.arrayContaining([read('Nc1ccccc1'), read('[Cl][Pd][Cl]')]));
    for (const label of ['PdCl2IPrPhNH2', 'PdCl2PhNH2']) expect(of(label).smiles.split('.'), label).toEqual(expect.arrayContaining([read('Nc1ccccc1'), read('[Cl][Pd][Cl]')]));
  });
  it('is an amine or a phenyl and an amide by the metal’s charge, the same in the structure and the count', () => {
    for (const [a, b] of [['PtCl3PhNH2-', 'PtCl3(H2NPh)-'], ['[PtCl3PhNH2]-', '[PtCl3(H2NPh)]-'], ['AuIPrPhNH2+', 'Au(IPr)(H2NPh)+'], ['PdClPhNH2', 'PdCl(Ph)(NH2)']]) {
      const x = of(a), y = of(b);
      expect(x.smiles, a).toBe(y.smiles);
      expect(x.count.replace(/ ::.*/, ''), a).toBe(y.count.replace(/ ::.*/, ''));
    }
  });
  it('is an amide beside an alkyl where the metal has room for both, and water stays water', () => {
    // no source needed: the platinum with the three ligands the label spells
    expect(of('PtClMeNH2').smiles).toBe(read('C[Pt]([NH2])[Cl]'));
    same('PdCl2IMesH2O', 'PdCl2(IMes)(H2O)');
    same('RuH2IPr(CO)3', 'RuH2(IPr)(CO)3');
    same('PdPPh3SO2Me', 'Pd(PPh3)(SO2Me)');
  });
});

describe('a bond drawn from a letter of a complex’s label', () => {
  it('is that letter’s atom’s where the label is read with brackets put in', () => {
    for (const [label, letter, z, bracketed] of [['Fe(CO)4CN', 'N', 7, 'Fe(CO)4(CN)'], ['PdCl(PPh3)NMe2', 'N', 7, 'PdCl(PPh3)(NMe2)'], ['PdClPPh3SMe', 'S', 16, 'PdCl(PPh3)(SMe)']] as const) {
      const k = labelAtomAt(label, 0, label.lastIndexOf(letter), 0, true);
      expect(k, label).not.toBeNull();
      expect(labelGraph(label, 0)!.atoms[k!].z, label).toBe(z);
      expect(k, label).toBe(labelAtomAt(bracketed, 0, bracketed.lastIndexOf(letter), 0, true));
    }
  });
});

describe('an alkyl chain in a complex’s label', () => {
  it('leaves the charge typed at the label’s end to the metal', () => {
    // no source needed: the alkyl each label spells, on the metal with its chlorides
    for (const [label, want] of [
      ['PtCl(CH2)3Ph-', '[Cl][Pt-]CCCc1ccccc1'], ['[PtCl(CH2)3Ph]−', '[Cl][Pt-]CCCc1ccccc1'], ['PtCl(CH2)3Ph+', '[Cl][Pt+]CCCc1ccccc1'],
      ['PtCl3CH3-', 'C[Pt-]([Cl])([Cl])[Cl]'], ['PtCl3CH3²⁻', 'C[Pt-2]([Cl])([Cl])[Cl]'], ['PtCl3CMe3-', 'CC(C)(C)[Pt-]([Cl])([Cl])[Cl]'],
      ['PtCl3CF3-', 'FC(F)(F)[Pt-]([Cl])([Cl])[Cl]'], ['PtCl2CH2OMe-', 'COC[Pt-]([Cl])[Cl]'], ['PtCl2CH2SiMe3-', 'C[Si](C)(C)C[Pt-]([Cl])[Cl]'], ['PtCl3COMe-', 'CC(=O)[Pt-]([Cl])([Cl])[Cl]'],
    ]) expect(of(label).smiles, label).toBe(read(want));
  });
  it('keeps the charge of an acid or an open end, and of a carbanion on tin', () => {
    // no source needed: the chain each label spells, with its own charge
    expect(of('PtCl(CH2)3CO2-').smiles).toBe(read('[Cl][Pt]CCCC(=O)[O-]'));
    expect(of('PtCl2CH2CH2-').smiles).toBe(read('[CH2-]C[Pt]([Cl])[Cl]'));
    expect(of('SnMe3CH2Ph-').smiles).toBe(read('C[Sn](C)(C)[CH-]c1ccccc1'));
    expect(of('PtCl2CH2O-').smiles).toBe(read('[O-]C[Pt]([Cl])[Cl]'));
    // no source needed: a carbon with a bond still to make, as each label spells it
    expect(of('PtCl3CHPh-').smiles).toBe(read('[Cl][Pt]([Cl])([Cl])[CH-]c1ccccc1'));
    expect(of('PtCl3CMe2-').smiles).toBe(read('C[C-](C)[Pt]([Cl])([Cl])[Cl]'));
    expect(of('PtCl(CH2)4-').smiles).toBe(read('[CH2-]CCC[Pt][Cl]'));
    expect(of('PtCl2(CH2)2CMe2+').smiles).toBe(read('C[C+](C)CC[Pt]([Cl])[Cl]'));
    same('CpFe(CO)2CHPh+', 'CpFe(CO)2(CHPh)+');
  });
  it('ends before a ligand in brackets, which is on the metal', () => {
    same('PtCl(CH2)3Ph(PPh3)', 'PtCl(CH2CH2CH2Ph)(PPh3)'); same('PtClCH3(PPh3)', 'PtCl(CH3)(PPh3)'); same('PtClCH2Ph(PPh3)', 'PtCl(CH2Ph)(PPh3)'); same('PtCl(CH2)3CH3(PPh3)2', 'PtCl(CH2CH2CH2CH3)(PPh3)2'); same('PtCl(CH2)3Ph(CO)', 'PtCl(CH2CH2CH2Ph)(CO)');
  });
});
