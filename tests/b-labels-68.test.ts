// @vitest-environment jsdom
//
// Labels typed as chemists write them: acyl groups and sulfoxides with the O last, sulfinates, tetrabutylammonium and diaryliodonium salts,
// methylene links, sulfones oxygen first, a phosphine on zinc or mercury, and Electron Count with a group before the metal.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { countElectrons } from '../src/chem/electrons';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { Doc } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const canonical = (text: string): string => { const m = RDKit.get_mol(text); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };
/** A label with a charge beside it, on its own, on methyls (a number) or on a metal (its symbol's atomic number, negative). */
function drawn(label: string, charge = 0, on = 0): { doc: Doc; id: number; metal: number } {
  const doc = new Doc();
  let metal = -1;
  const id = doc.edit('Draw', () => {
    const l = doc.addAtom(0, 0, 6, { label, charge }).id;
    if (on < 0) { metal = doc.addAtom(-20, 0, -on).id; doc.addBond(metal, l); }
    for (let k = 0; k < on; k++) doc.addBond(doc.addAtom(k ? 20 : -20, 0, 6).id, l);
    return l;
  });
  return { doc, id, metal: metal < 0 ? id : metal };
}
const warned = (label: string, charge = 0, on = 0): string => { const { doc, id } = drawn(label, charge, on); return atomWarnings(doc, doc.atoms.get(id)!).join(' '); };
const saved = (label: string, charge = 0, on = 0): string => { const { doc } = drawn(label, charge, on); return canonical(toMolfile(doc, doc.atoms.keys(), '', {}).molblock); };
/** The first metal's oxidation state, its electrons and its ligands. */
const count = (label: string, charge = 0, on = 0): string => {
  const { doc, metal } = drawn(label, charge, on), m = countElectrons(doc, metal)[0];
  return m ? `${m.symbol}(${m.oxidation}) ${m.electrons} ${m.ligands.map((l) => `${l.count}x${l.name}:${l.type}`).sort().join(' ')}`.trim() : 'none';
};
const reads = (label: string, smiles: string, charge = 0, on = 0) => { expect(saved(label, charge, on)).toBe(canonical(smiles)); expect(warned(label, charge, on)).toBe(''); };
const P3 = 'P(c1ccccc1)(c1ccccc1)c1ccccc1', TBA = 'CCCC[N+](CCCC)(CCCC)CCCC';

describe('a group written with its C or S and the O last', () => {
  // no source needed: the acyl group each label writes out, on a methyl
  it.each([['ClCMe2CO', 'CC(=O)C(C)(C)Cl'], ['BrCF2CO', 'CC(=O)C(F)(F)Br'], ['H2NCH(Me)CO', 'CC(=O)C(C)N'], ['MeCH2CH(Me)CO', 'CC(=O)C(C)CC'], ['Ph2C(OH)CO', 'CC(=O)C(O)(c1ccccc1)c1ccccc1'], ['PhCH(OH)CO', 'CC(=O)C(O)c1ccccc1']])('%s is joined by its carbonyl', (label, smiles) => { reads(label, smiles, 0, 1); });
  // no source needed: the same with a silyl ether, which was joined by the last O
  it.each([['TBSOCH2CH2CO', 'CC(=O)CCO[Si](C)(C)C(C)(C)C'], ['TBSOCH(Me)CO', 'CC(=O)C(C)O[Si](C)(C)C(C)(C)C']])('%s is a ketone', (label, smiles) => { reads(label, smiles, 0, 1); });
  // no source needed: a carbamoyl by its carbonyl, not an isocyanate
  it.each([['Me2NCO', 'CC(=O)N(C)C'], ['iPr2NCO', 'CC(=O)N(C(C)C)C(C)C'], ['MeEtNCO', 'CCN(C)C(C)=O'], ['Me2NCS', 'CC(=S)N(C)C'], ['MeON(Me)CO', 'CON(C)C(C)=O']])('%s is a carbamoyl', (label, smiles) => { reads(label, smiles, 0, 1); });
  // no source needed: carbamoyl, alkoxycarbonyl and thiocarbonyl groups are as before
  it.each([['MeOCO', 'COC(C)=O'], ['PhNHCO', 'CC(=O)Nc1ccccc1'], ['MeSCO', 'CSC(C)=O'], ['MeCO', 'CC(C)=O']])('%s is as before', (label, smiles) => { reads(label, smiles, 0, 1); });
  // no source needed: the sulfoxide each label writes out, on a methyl
  it.each([['PhSO', 'CS(=O)c1ccccc1'], ['MeSO', 'CS(C)=O'], ['CF3SO', 'CS(=O)C(F)(F)F'], ['CH3SO', 'CS(C)=O'], ['Me2NSO', 'CN(C)S(C)=O'], ['ClSO', 'CS(=O)Cl']])('%s is a sulfoxide', (label, smiles) => { reads(label, smiles, 0, 1); });
  // no source needed: the same before the rest of a chain
  it.each([['MeSOCH2', 'CCS(C)=O'], ['PhSONH', 'CNS(=O)c1ccccc1'], ['MeSOC6H4', 'Cc1ccc(S(C)=O)cc1'], ['PhSOCH2CH2O', 'COCCS(=O)c1ccccc1']])('%s is a sulfoxide in a chain', (label, smiles) => { reads(label, smiles, 0, 1); });
  // no source needed: a sulfinate ester and amide by the atom beside the bond
  it.each([['MeOS(O)NH', 'CNS(=O)OC'], ['MeOS(O)O', 'COS(=O)OC']])('%s is joined by its last atom', (label, smiles) => { reads(label, smiles, 0, 1); });
  // no source needed: a thioester written from its other end, which is not a sulfoxide
  it.each([['MeSOC', 'CSC(C)=O'], ['PhSOC', 'CC(=O)Sc1ccccc1'], ['MeSOCNH', 'CNC(=O)SC'], ['MeSOCCH2', 'CCC(=O)SC']])('%s is a thioester', (label, smiles) => { reads(label, smiles, 0, 1); });
  // no source needed: sulfinate and sulfite esters on their own, not sulfones
  it.each([['PhS(O)OEt', 'CCOS(=O)c1ccccc1'], ['MeS(O)OMe', 'COS(C)=O'], ['MeOS(O)OMe', 'COS(=O)OC'], ['PhS(O)OH', 'O=S(O)c1ccccc1']])('%s is a sulfinate or sulfite', (label, smiles) => { reads(label, smiles); });
  it('PhSO on a bond with a − beside it has a warning', () => { expect(warned('PhSO', -1, 1)).toContain('S in “PhSO”'); });
  // dimethyl sulfone, C2H6O2S: CHEBI:9349; no source needed for the others, the same written out
  it.each([['O2SMe2', 'CS(C)(=O)=O'], ['O2SPh2', 'O=S(=O)(c1ccccc1)c1ccccc1'], ['O2SCl2', 'O=S(=O)(Cl)Cl'], ['O2S(Me)2', 'CS(C)(=O)=O'], ['OS(O)Me2', 'CS(C)(=O)=O'], ['OS(O)(OMe)2', 'COS(=O)(=O)OC'], ['OS(O)F2', 'O=S(=O)(F)F']])('%s alone is a sulfone or sulfate', (label, smiles) => { reads(label, smiles); });
});

describe('salts and links', () => {
  // no source needed: tetrabutylammonium, C16H36N+, with the anion each label names
  it.each([['TBACl', `${TBA}.[Cl-]`], ['TBAOH', `${TBA}.[OH-]`], ['TBAPF6', `${TBA}.F[P-](F)(F)(F)(F)F`], ['TBABF4', `${TBA}.F[B-](F)(F)F`], ['TBAN3', `${TBA}.[N-]=[N+]=[N-]`], ['[TBA]Cl', `${TBA}.[Cl-]`]])('%s is a tetrabutylammonium salt', (label, smiles) => { reads(label, smiles); });
  it.each(['TBAT', 'TBAH', 'TBATB', '(TBA)2PdCl4'])('%s is not read as tritium and boron', (label) => { expect(warned(label)).not.toBe(''); expect(saved(label)).not.toMatch(/B/); });
  // (C6H5)2I+ is diphenyliodonium: IUPAC Recommendations 2013, P-73.1.1.1, https://iupac.qmul.ac.uk/BlueBook/P7.html
  it.each([['Ph2ICl', 'c1ccc([I+]c2ccccc2)cc1.[Cl-]'], ['Ph2IOTf', 'c1ccc([I+]c2ccccc2)cc1.O=S(=O)([O-])C(F)(F)F'], ['Ph2IPF6', 'c1ccc([I+]c2ccccc2)cc1.F[P-](F)(F)(F)(F)F'], ['Ph2I+', 'c1ccc([I+]c2ccccc2)cc1'], ['Mes2IBF4', `Cc1cc(C)cc(C)c1[I+]c1c(C)cc(C)cc1C.F[B-](F)(F)F`]])('%s is a diaryliodonium', (label, smiles) => { reads(label, smiles); });
  // no source needed: a methylene group in brackets with one bond on each side
  it.each([['(CH2O)3Me', 'CCOCOCOC'], ['(CH2O)2Et', 'CCOCOCC'], ['MeS(CH2S)', 'CSCSC'], ['MeO(CH2O)', 'COCOC']])('%s is a chain', (label, smiles) => { reads(label, smiles, 0, 1); });
  // no source needed: the hydroxyl or thiol loses its proton, not the halogen
  it.each([['ClC6H4O', '[O-]c1ccc(Cl)cc1'], ['BrC6H4S', '[S-]c1ccc(Br)cc1'], ['ClCH2CH2O', '[O-]CCCl']])('%s with a − beside it', (label, smiles) => { reads(label, smiles, -1); });
  // no source needed: four bonds on a phosphorus or nitrogen with no charge, as HPtBu3
  it.each(['P(tBu)3H', 'HP(tBu)3', 'P(Cy)3H', 'HP(Cy)3', 'N(Et)3H'])('%s with no + has a warning', (label) => { expect(warned(label)).toContain('4 bonds'); expect(warned(label, 1)).toBe(''); expect(warned(label, 0, 1)).toContain('5 bonds'); });
  it('P(O)3H, metaphosphoric acid, has none', () => { expect(warned('P(O)3H')).toBe(''); });
  it.each(['(CH2O)2PPh', '(CH2O)2CMe2'])('%s, a ring closed on two links, is not a chain', (label) => { expect(warned(label)).not.toBe(''); });
});

describe('a metal with a group before it', () => {
  // no source needed: joined by the metal, which has two bonds and the phosphine or amine on it
  it.each([['ClHgPPh3', `C[Hg]Cl.${P3}`], ['HC≡CHgPPh3', `C#C[Hg]C.${P3}`], ['ClZnPPh3', `C[Zn]Cl.${P3}`], ['MeZnNMe3', 'C[Zn]C.CN(C)C']])('%s is joined by its metal', (label, smiles) => { reads(label, smiles, 0, 1); });
  it('ClHgPPh3 between two atoms still has a warning', () => { expect(warned('ClHgPPh3', 0, 2)).not.toBe(''); });
  it('a sulfonyl on zinc is no neutral ligand', () => { expect(warned('MeZn(SO2Ph)', 0, 1)).not.toBe(''); });
  // no source needed: both groups on the metal
  it.each([['MeOPdOMe', 'C[O][Pd][O]C'], ['AcOPdOAc', 'CC(=O)[O][Pd][O]C(C)=O'], ['EtOVOCl2', 'CC[O][V](=O)(Cl)Cl']])('%s has both on its metal', (label, smiles) => { reads(label, smiles); });
  it('a count after the metal is the metal\'s', () => { expect(count('MeCu2')).toBe('Cu(0) 11'); });
  it('TpZn has none', () => { expect(warned('TpZn')).toBe(''); expect(warned('(MeO)ZnCl')).toBe(''); });
  // the covalent bond classification method (an alkyl, alkynyl, carboxylate or halide is X, a phosphine is L): Green, J. Organomet. Chem. 1995, 500, 127, doi:10.1016/0022-328X(95)00508-N
  it.each([['HC≡CAuPPh3', 'Au(1) 14 1xC≡CH:X 1xPPh3:L'], ['PhAuPPh3', 'Au(1) 14 1xPPh3:L 1xPh:X'], ['MeOPd(PPh3)2Cl', 'Pd(2) 16 1xCl:X 1xOMe:X 2xPPh3:L'], ['NCPd(PPh3)2Cl', 'Pd(2) 16 1xCN:X 1xCl:X 2xPPh3:L'], ['PhPdCl(PPh3)2', 'Pd(2) 16 1xCl:X 1xPh:X 2xPPh3:L']])('Electron Count of %s', (label, text) => { expect(count(label)).toBe(text); });
});
