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
  it.each([
    ['MeCO2SiMe2', 'CC(=O)O[Si](C)(C)C'], ['AcOSiMe2', 'CC(=O)O[Si](C)(C)C'], ['PhCO2SiMe2', 'O=C(c1ccccc1)O[Si](C)(C)C'],
    ['MeCO2PPh', 'CC(=O)OP(C)c1ccccc1'], ['MeCO2S', 'CC(=O)OSC'], ['MeCO2Pd', 'CC(=O)O[Pd]C'],
  ])('%s is joined by the atom after it', (label, smiles) => {
    // no source needed: trimethylsilyl acetate and benzoate, and the acetates of the group named, written out
    expect(saved(drawn(label))).toBe(canonical(smiles));
    expect(warned(drawn(label))).toBe('');
  });
  it('one that has no bond left is marked', () => {
    for (const label of ['MeCO2SiMe3', 'AcOSiMe3', 'MeCO2PPh2', 'MeCO2PO']) expect(warned(drawn(label)), label).toContain("can't be read");
    // no source needed: trimethylsilyl acetate alone
    expect(saved(drawn('MeCO2SiMe3', 0, true))).toBe(canonical('CC(=O)O[Si](C)(C)C'));
  });
  it('on a carbon it is the ester it was', () => {
    // no source needed: ethyl acetate
    for (const label of ['MeCO2CH2', 'AcOCH2']) expect(saved(drawn(label)), label).toBe(canonical('CCOC(C)=O'));
  });
});

describe('a thiol, thioether or phosphine in brackets', () => {
  it.each([
    ['CH(SH)CO2H', 'CC(S)C(=O)O'], ['CH(CH2SH)CO2H', 'CC(CS)C(=O)O'], ['CH(SMe)Me', 'CC(C)SC'], ['C(SH)Me2', 'CC(C)(C)S'],
    ['CH(SMe)2', 'CSC(C)SC'], ['C(SPh)3', 'CC(Sc1ccccc1)(Sc1ccccc1)Sc1ccccc1'], ['N(PPh2)2', 'CN(P(c1ccccc1)c1ccccc1)P(c1ccccc1)c1ccccc1'], ['CH(SeMe)2', 'C[Se]C(C)[Se]C'],
    ['CH(PPh2)Me', 'CC(C)P(c1ccccc1)c1ccccc1'], ['CH(SO2Ph)Me', 'CC(C)S(=O)(=O)c1ccccc1'],
  ])('%s has it on the atom before', (label, smiles) => {
    // no source needed: 2-mercaptopropanoic acid, 3-mercapto-2-methylpropanoic acid and the others, written out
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
    expect(saved(drawn('HPtBu2', 0, true))).toBe(canonical('CC(C)(C)PC(C)(C)C'));
  });
  it.each([['CrO4', -2], ['MnO4', -1], ['WO4', -2], ['CrO4--', 0], ['PuO22+', 0]])('%s with %d is a whole ion, so on a bond it is marked', (label, charge) => {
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
