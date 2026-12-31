// @vitest-environment jsdom
//
// The H2 beside IMes or IPr in a typed complex: the saturated carbene's, two hydrides, or the next ligand's (coordinators #2948). Every
// ligand here is tried after every form of the carbene, so that a change for one can't break the one beside it unseen.
// (no source needed for any structure here: made-up complexes, each compared with itself written with brackets)

import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { countElectrons, countSummary } from '../src/chem/electrons';
import { metalFormula } from '../src/chem/elements';
import { LIGANDS } from '../src/chem/ligands';
import { smilesMolfile } from '../src/chem/molfile';
import { Doc } from '../src/model';

type RDKitMol = { get_smiles(): string; delete(): void };
let RDKit: { get_mol(text: string): RDKitMol | null };
beforeAll(async () => { RDKit = await (createRequire(import.meta.url)('@rdkit/rdkit') as () => Promise<typeof RDKit>)(); }, 30000);

const of = (label: string): { smiles: string; count: string } => {
  const doc = new Doc(); let id = 0;
  doc.edit('Draw', () => { id = doc.addAtom(0, 0, 6, { label }).id; });
  const m = RDKit.get_mol(smilesMolfile(doc, doc.atoms.keys()).molblock);
  try { return { smiles: m?.get_smiles() ?? 'refused', count: countElectrons(doc, id).map(countSummary).join() }; } finally { m?.delete(); }
};
const same = (a: string, b: string): void => { const want = of(b); expect(want.smiles, b).not.toMatch(/refused|\*/); expect(of(a), `${a} as ${b}`).toEqual(want); };
const CARBENES = [['IPrH2', 'IPr', 'SIPr'], ['IMesH2', 'IMes', 'SIMes']] as const;

describe('the H2 beside IMes or IPr', () => {
  it('is water\'s before any ligand in brackets', () => {
    for (const [typed, plain] of CARBENES) {
      for (const x of ['PtBu3', 'PPh3', 'PMe2Ph', 'P(OMe)3', 'AsPh3', 'en', 'dtbpe', 'dppe', 'bipy', 'bpy', 'phen', 'py', 'thf', 'THF', 'MeCN', 'EtCN', 'CO', 'NH3', 'SMe2', 'p-cymene', 'cod', 'C2H4', 'DMSO', 'tmeda']) same(`RuCl2${typed}O(${x})`, `RuCl2(${plain})(H2O)(${x})`);
      for (const x of ['OAc', 'OTf', 'Cl', 'CN', 'acac', 'NMe2', 'OMe', 'SPh']) same(`Pd${typed}O(${x})`, `Pd(${plain})(H2O)(${x})`);
      same(`RhCl${typed.replace(/(.*)H2/, 'S$1')}H2O`, `RhCl(S${plain})(H2O)`); same(`RhClH2${plain}H2O`, `RhCl(S${plain})(H2O)`);
      for (const [end, ligand] of [['', ''], ['Cl2', 'Cl2'], ['Br', 'Br']]) same(`Pd${typed}O${end}`, `Pd(${plain})(H2O)${ligand}`);
    }
  });
  it('is water\'s before every neutral ligand of the Ligand Library', () => {
    for (const l of LIGANDS) for (const abbr of l.x === 0 ? l.abbr : []) expect(metalFormula(`RuCl2IPrH2O(${abbr})`), abbr).toMatch(/\(IPr\)\(H2O\)/);
  });
  it('is the ring\'s before an alkoxide or another ligand joined by its O, whatever follows', () => {
    for (const [typed, , saturated] of CARBENES) {
      for (const x of ['tBu', 'iPr', 'Ph', 'C6F5', 'CMe3', 'CH2CF3', 'SiPh3', 'SiMe3', 'Ac', 'COMe', 'SO2CF3']) { same(`Au${typed}O(${x})`, `Au(${saturated})(O${/^S?[a-zC]|^S/.test(x) ? `(${x})` : x})`); }
      same(`Pd${typed}O(tBu)Cl`, `Pd(${saturated})(OtBu)Cl`); same(`Pd${typed}O(tBu)(PPh3)`, `Pd(${saturated})(OtBu)(PPh3)`);
      for (const x of ['OTf', 'OAc', 'OtBu', 'OMe', 'OPh', 'OSiMe3', 'OH', 'OSO3H', 'OSO2CF3', 'OClO3']) same(`Au${typed}${x}`, `Au(${saturated})(${x})`);
    }
  });
  it('is the ring\'s before an amide, and the amine\'s with one group on its N', () => {
    for (const [typed, plain, saturated] of CARBENES) {
      for (const [x, long] of [['N(CH3)(C6H5)', 'NMePh'], ['N(tBu)2', 'N(tBu)2'], ['N(Cy)2', 'N(Cy)2'], ['NMeMes', 'N(Me)(Mes)'], ['NMe2', 'NMe2'], ['NHPh', 'NHPh'], ['N(Me)(Ph)', 'NMePh']]) same(`Au${typed}${x}`, `Au(${saturated})(${long})`);
      same(`Pd${typed}NMe2Cl`, `Pd(${saturated})(NMe2)Cl`);
      same(`[PtCl${typed}NMe(PPh3)]+`, `[PtCl(${plain})(H2NMe)(PPh3)]+`); same(`PdCl2${typed}NPh`, `PdCl2(${plain})(H2NPh)`);
    }
  });
  it('is two hydrides on a metal of groups 7 to 10 with neutral ligands only, written in any order', () => {
    same('(CO)3RuH2IPr', 'RuH2(IPr)(CO)3'); same('(CO)3RuIPrH2', 'RuH2(IPr)(CO)3'); same('RuH2IPr(CO)3', 'RuH2(IPr)(CO)3'); same('(CO)2(PPh3)RuH2IMes', 'RuH2(IMes)(CO)2(PPh3)');
    for (const x of ['thf', 'THF', 'EtCN', 'MeCN', 'py', 'AsPh3', 'PtBu3']) same(`[IrIPrH2(CO)2(${x})]+`, `[Ir(IPr)H2(CO)2(${x})]+`);
    // (not with a halide, nor on gold or palladium)
    same('RuIMesH2Cl2(PCy3)', 'Ru(SIMes)Cl2(PCy3)'); same('AuIPrH2Cl', 'AuCl(SIPr)'); same('PdCl2IPrH2(py)', 'PdCl2(SIPr)(py)');
  });
  it('is no one\'s where two readings fit: the label is not read, and says so', () => {
    for (const label of ['RuCl2IPrH2OPPh3', 'RuCl2IPrH2OSMe2', 'RuCl2IPrH2O(foo)']) {
      expect(of(label).smiles, label).toBe('*');
      const doc = new Doc(); let id = 0;
      doc.edit('Draw', () => { id = doc.addAtom(0, 0, 6, { label }).id; });
      expect(JSON.stringify(countElectrons(doc, id)), label).toContain('isn’t read'.replace('’', "'"));
    }
  });
});
