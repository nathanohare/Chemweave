// @vitest-environment jsdom
//
// Labels read as another compound with no warning: those written from their far end with a double or triple bond, salts of
// an alkali metal, diisocyanides, alkoxides such as Me2CHO, formates and oxidation numbers.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { labelDonates } from '../src/chem/labels';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { Doc } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const canonical = (text: string): string => { const m = RDKit.get_mol(text); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };
/** A label on its own (`on` 0), or with a bond to an atom of this element. */
function label(text: string, on = 0, order = 1): Doc {
  const doc = new Doc();
  doc.edit('Draw', () => {
    const a = doc.addAtom(0, 0, 6, { label: text }).id;
    if (on) doc.addBond(a, doc.addAtom(20, 3, on).id, order);
  });
  return doc;
}
const saved = (doc: Doc): string => canonical(toMolfile(doc, doc.atoms.keys(), '', {}).molblock);
const warned = (doc: Doc): string => [...doc.atoms.values()].flatMap((a) => atomWarnings(doc, a)).join(' ');

describe('a label written from its far end with a double or triple bond', () => {
  // no source needed: each is the group its text spells, with the bond of the structure on the atom written last
  const GROUPS: [string, string][] = [
    ['PhCH=CH', 'C=Cc1ccccc1'], ['MeCH=CH', 'C=CC'], ['PhCH=N', 'N=Cc1ccccc1'], ['PhN=N', 'N=Nc1ccccc1'], ['MeON=CH', 'C=NOC'],
    ['PhC≡C', 'C#Cc1ccccc1'], ['HC≡C', 'C#C'], ['H2C=CH', 'C=C'], ['H2C=CHCH2', 'CC=C'], ['HC≡CCH2', 'CC#C'], ['PhCH=CHCH2', 'CC=Cc1ccccc1'],
    ['EtO2CC≡C', 'C#CC(=O)OCC'], ['EtO2CCH=CH', 'C=CC(=O)OCC'], ['HO2CCH=CH', 'C=CC(=O)O'], ['NCCH=CH', 'C=CC#N'], ['MeCOCH=CH', 'C=CC(C)=O'],
    ['CH2=CHCO', 'C(=O)C=C'], ['PhCH=NNH', 'NN=Cc1ccccc1'], ['EtO2CCH=CHC6H4', 'c1ccc(cc1)C=CC(=O)OCC'],
  ];
  it.each(GROUPS)('%s joins a carbon by its last atom', (text, group) => {
    const at = text === 'EtO2CCH=CHC6H4' ? 'Cc1ccc(cc1)C=CC(=O)OCC' : `C${group}`;
    const doc = label(text, 6);
    expect(saved(doc)).toBe(canonical(at));
    expect(warned(doc)).toBe('');
  });
  it.each(GROUPS)('%s joins a metal by that atom too', (text, group) => {
    const doc = label(text, 46);
    expect(saved(doc)).toBe(canonical(text === 'EtO2CCH=CHC6H4' ? '[Pd]c1ccc(cc1)C=CC(=O)OCC' : group.startsWith('C(=O)') ? '[Pd]C(=O)C=C' : `[Pd]${group}`));
    expect(labelDonates(text)).toBe(false);
  });
  it('and a whole molecule still gives the metal a pair or is flagged on a carbon', () => {
    for (const text of ['PhN=CHPh', 'MeC≡N', 'Me2C=O', 'PhC≡N']) { expect(saved(label(text, 46)), text).toMatch(/<-|->/); expect(warned(label(text, 6)), text).not.toBe(''); }
    // (read as written from its first atom, as before)
    for (const [text, smiles] of [['CH=CHPh', 'CC=Cc1ccccc1'], ['CH2CH=CH2', 'CCC=C'], ['OCH2CH=CH2', 'COCC=C']] as const) expect(saved(label(text, 6)), text).toBe(canonical(smiles));
  });
  it('is not read for longer than it takes to see that it is too long', () => {
    const start = performance.now();
    warned(label('Ph' + 'CH=CH'.repeat(300), 6));
    expect(performance.now() - start).toBeLessThan(4000);
  });
});

describe('a salt of an alkali metal', () => {
  // PubChem: sodium phenolate, sodium acetate, sodium tosylate, sodium thiophenolate, sodium formate, sodium benzoate, potassium cyanoacetate,
  // lithium methoxide, sodium trimethylsilanolate, disodium hydrogen phosphite
  it.each([
    ['PhONa', '[Na+].[O-]c1ccccc1'], ['CH3COONa', '[Na+].CC(=O)[O-]'], ['AcONa', '[Na+].CC(=O)[O-]'], ['TsONa', '[Na+].Cc1ccc(cc1)S(=O)(=O)[O-]'],
    ['PhSNa', '[Na+].[S-]c1ccccc1'], ['HCO2Na', '[Na+].[O-]C=O'], ['PhCOONa', '[Na+].[O-]C(=O)c1ccccc1'], ['NCCH2COOK', '[K+].N#CCC(=O)[O-]'],
    ['MeOLi', '[Li+].C[O-]'], ['Me3SiONa', '[Na+].C[Si](C)(C)[O-]'], ['Na2HPO3', '[Na+].[Na+].[O-][PH](=O)[O-]'],
  ])('%s is its ions', (text, smiles) => {
    expect(saved(label(text))).toBe(canonical(smiles));
    expect(warned(label(text))).toBe('');
  });
  // PubChem: potassium ferricyanide, potassium ferrocyanide, potassium tetrachloroplatinate, sodium tetrachloropalladate, potassium tetracyanonickelate
  it.each([
    ['K3Fe(CN)6', 3, -3], ['K4Fe(CN)6', 4, -4], ['K2PtCl4', 2, -2], ['Na2PdCl4', 2, -2], ['K2Ni(CN)4', 2, -2],
  ])('%s has its alkali metals as ions beside the complex', (text, count, charge) => {
    const parts = saved(label(text)).split('.');
    expect(parts.filter((p) => /^\[(?:K|Na)\+\]$/.test(p))).toHaveLength(count);
    expect(parts.filter((p) => p.includes(`${charge}]`))).toHaveLength(1);
    expect(parts).toHaveLength(count + 1);
  });
  it('gives a metal a pair from its O, not from the carbon or ring written first', () => {
    for (const text of ['CH3COONa', 'PhCOONa', 'HCO2Na', 'NCCH2COOK']) expect(saved(label(text, 46)), text).toMatch(/\[O-\]->\[Pd\]/);
    // (a group with a bond of its own is joined by that)
    expect(saved(label('SO3Na', 46))).toBe(canonical('O=S(=O)([Pd])O[Na]'));
    expect(saved(label('CH2CO2Na', 6))).toBe(canonical('CCC(=O)O[Na]'));
  });
  it('with two or more metals is flagged on a bond', () => {
    for (const text of ['K2CO3', 'Na2SO3', 'K3Fe(CN)6', 'Na2HPO3']) expect(warned(label(text, 6)), text).not.toBe('');
  });
});

describe('other labels read as what they name', () => {
  it('a diisocyanide with branches', () => {
    // PubChem: 2,5-diisocyano-2,5-dimethylhexane
    expect(saved(label('CNC(CH3)2CH2CH2C(CH3)2NC'))).toBe(canonical('[C-]#[N+]C(C)(C)CCC(C)(C)[N+]#[C-]'));
    // no source needed: the text spells an isocyanide at each end of one carbon
    expect(saved(label('CNCMe2NC'))).toBe(canonical('[C-]#[N+]C(C)(C)[N+]#[C-]'));
    expect(saved(label('CNCH(Me)NC'))).toBe(canonical('[C-]#[N+]C(C)[N+]#[C-]'));
    expect(labelDonates('CNCMe2NC')).toBe(true);
    // (one isocyanide, and the amine that is none)
    expect(saved(label('CNCMe3'))).toBe(canonical('[C-]#[N+]C(C)(C)C'));
  });
  it('Me2CHO as isopropoxy', () => {
    // PubChem: triisopropyl phosphite, titanium isopropoxide
    expect(saved(label('(Me2CHO)3P'))).toBe(canonical('CC(C)OP(OC(C)C)OC(C)C'));
    expect(saved(label('(Me2CHO)4Ti'))).toBe(canonical('CC(C)O[Ti](OC(C)C)(OC(C)C)OC(C)C'));
    expect(saved(label('Me2CHO', 6))).toBe(canonical('COC(C)C'));
    expect(saved(label('F2CHO', 6))).toBe(canonical('COC(F)F'));
    // (an aldehyde, with one group on its carbon, has no bond to give)
    expect(warned(label('PhCHO', 6))).not.toBe('');
  });
  it('O2CH as a formate', () => {
    // no source needed: joined as O2CMe, an acetate, is
    expect(saved(label('O2CH', 46))).toBe(canonical('[Pd]OC=O'));
    expect(saved(label('O2CH', 6))).toBe(canonical('COC=O'));
  });
  it('Cu(I) is not taken for the iodide', () => {
    for (const text of ['Cu(I)', 'Au(I)', 'Rh(I)', 'Cu(I)Cl', 'LCu(I)', 'Ni(I)', 'Pd(I)', 'Cu(I)(MeCN)4']) expect(warned(label(text)), text).not.toBe('');
    // (the iodide, and an iodide in brackets beside other ligands)
    for (const text of ['CuI', 'PdI2', 'Pd(I)(Ph)']) expect(warned(label(text)), text).toBe('');
  });
});
