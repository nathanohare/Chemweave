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
import { atomWarnings } from '../src/chem/warnings';
import { Doc } from '../src/model';

type RDKitMol = { get_smiles(): string; delete(): void };
let RDKit: { get_mol(text: string): RDKitMol | null };
beforeAll(async () => { RDKit = await (createRequire(import.meta.url)('@rdkit/rdkit') as () => Promise<typeof RDKit>)(); }, 30000);

const of = (label: string, charge = 0): { smiles: string; count: string } => {
  const doc = new Doc(); let id = 0;
  doc.edit('Draw', () => { id = doc.addAtom(0, 0, 6, { label, charge }).id; });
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
  it('is the ring\'s before an amine, amide, thiolate or sulfonate written whole, its hydrogen in brackets or last too', () => {
    for (const [typed, , saturated] of CARBENES) {
      for (const [x, long] of [['NMe2Ph', 'NMe2Ph'], ['NEt2Me', 'NEt2Me'], ['NMe2H', 'HNMe2'], ['NiPr2H', 'HN(iPr)2'], ['NHMe2', 'HNMe2'], ['NH2Ph', 'H2NPh'], ['NH3', 'NH3']]) same(`PdCl2${typed}${x}`, `PdCl2(${saturated})(${long})`);
      for (const [x, long] of [['N(H)Ph', 'NHPh'], ['N(Ph)(H)', 'NHPh'], ['N(H)Me', 'NHMe'], ['S(Ph)', 'SPh'], ['OS(O)2CF3', 'OTf'], ['OS(=O)2Me', 'OMs']]) same(`Au${typed}${x}`, `Au(${saturated})(${long})`);
      same(`[Au${typed}S(Me)2]+`, `[Au(${saturated})(SMe2)]+`);
    }
    // (an allyl is a ligand of its own, not an alkoxide's group)
    for (const [typed, plain] of CARBENES) same(`Pd${typed}O(allyl)Cl`, `Pd(${plain})(H2O)(allyl)Cl`);
  });
  it('is the ring\'s where hydrides would give the metal more than 18 electrons, and the same with counterions as with a charge', () => {
    same('(CO)4FeH2IMes', 'Fe(CO)4(SIMes)'); same('FeIPrH2(CO)4', 'Fe(CO)4(SIPr)');
    same('[IrIMesH2(py)3]Cl', '[Ir(IMes)H2(py)3]Cl'); same('[IrIPrH2(cod)]PF6', '[Ir(IPr)H2(cod)]PF6');
  });
  it('is two hydrides on a metal of groups 7 to 10 with neutral ligands only, written in any order', () => {
    same('(CO)3RuH2IPr', 'RuH2(IPr)(CO)3'); same('(CO)3RuIPrH2', 'RuH2(IPr)(CO)3'); same('RuH2IPr(CO)3', 'RuH2(IPr)(CO)3'); same('(CO)2(PPh3)RuH2IMes', 'RuH2(IMes)(CO)2(PPh3)');
    for (const x of ['thf', 'THF', 'EtCN', 'MeCN', 'py', 'AsPh3', 'PtBu3']) same(`[IrIPrH2(CO)2(${x})]+`, `[Ir(IPr)H2(CO)2(${x})]+`);
    // (not with a halide, nor on gold or palladium)
    same('RuIMesH2Cl2(PCy3)', 'Ru(SIMes)Cl2(PCy3)'); same('AuIPrH2Cl', 'AuCl(SIPr)'); same('PdCl2IPrH2(py)', 'PdCl2(SIPr)(py)');
  });
  it('is no one\'s where two readings fit: the label is not read, and says so', () => {
    for (const label of ['RuCl2IPrH2OPPh3', 'RuCl2IPrH2OSMe2', 'RuCl2IPrH2O(foo)', 'RuCl2IPrH2OP(OMe)3']) {
      expect(of(label).smiles, label).toBe('*');
      const doc = new Doc(); let id = 0;
      doc.edit('Draw', () => { id = doc.addAtom(0, 0, 6, { label }).id; });
      expect(JSON.stringify(countElectrons(doc, id)), label).toContain('isn’t read'.replace('’', "'"));
    }
  });
  // (coordinators #2951)
  it('is the ring\'s written before the carbene, with a thiolate or sulfonate after it whole, and so after SIPr typed out', () => {
    for (const [, plain, saturated] of CARBENES) for (const typed of [`H2${plain}`, saturated]) {
      for (const [x, long] of [['S(Ph)', 'SPh'], ['S(Me)', 'SMe'], ['S(CH2Ph)', 'SCH2Ph'], ['S(SiMe3)', 'SSiMe3'], ['OS(O)2CF3', 'OTf'], ['OS(=O)2Me', 'OMs'], ['OS(O)(O)CF3', 'OTf'], ['O(tBu)', 'OtBu'], ['N(Me)2', 'NMe2']]) same(`Au${typed}${x}`, `Au(${saturated})(${long})`);
      same(`[Au${typed}S(Me)2]+`, `[Au(${saturated})(SMe2)]+`); same(`Au${typed}S(Ph)(PPh3)`, `Au(${saturated})(SPh)(PPh3)`);
      for (const x of ['S(foo)', 'S(CN)', 'S(CH2)2OMe', 'S(CH2CH2)2', 'S(C(NH2)2)', 'S(Me)Ph', 'OS(foo)', 'OS(O)2(foo)']) expect(of(`Au${typed}${x}`).smiles, `${typed}${x}`).toBe('*');
    }
  });
  it('is no one\'s before an O and a phosphine or sulfide with its groups first', () => {
    for (const [typed] of CARBENES) for (const x of ['Ph3P', 'Me3P', 'PhMe2P', 'Cy3P', 'tBu3P', 'Ph3As', 'Me2S', 'Et3N', '(Ph)3P']) for (const end of ['', 'Cl', '(CO)']) expect(of(`RuCl2${typed}O${x}${end}`).smiles, `${typed}O${x}${end}`).toBe('*');
    // (one group, and one alkoxide for each: as before)
    same('PdIPrH2OAc2PPh3', 'Pd(SIPr)(OAc)2(PPh3)'); same('PdIPrH2OMe2PMe3', 'Pd(SIPr)(OMe)2(PMe3)'); same('PdIPrH2OtBu2NHMe2', 'Pd(SIPr)(OtBu)2(NHMe2)');
    same('PdIPrH2OtBu(PPh3)', 'Pd(SIPr)(OtBu)(PPh3)'); same('PdIPrH2OtBu2', 'Pd(SIPr)(OtBu)2');
  });
  it('is two hydrides by a charge of 2 or more that leaves the metal 18 electrons, typed, beside the label or of its anions', () => {
    for (const [typed, plain, saturated] of CARBENES) for (const h of [typed, `H2${plain}`]) {
      for (const end of ['2+', '²⁺', '(PF6)2', 'Cl2']) { same(`[Ru(bpy)2${h}]${end}`, `[RuH2(${plain})(bpy)2]${end}`); same(`[Os(PPh3)4${h}]${end}`, `[OsH2(${plain})(PPh3)4]${end}`); }
      for (const label of [`[Ru(bpy)2${h}]`, `Ru(bpy)2${h}`]) { const got = of(label, 2); expect(got.smiles, label).toContain('[RuH2+2]'); expect(got.count, label).toContain('18 electrons'); }
      // (and not without it, nor by a charge that leaves another number, the 3 of a nitrate or a triiodide being no charge)
      for (const [a, b] of [['Ru(bpy)2', ''], ['[Ru(bpy)2', ']3+'], ['[Ru(bpy)2', ']+'], ['[Ru(bpy)2', ']NO3'], ['[Ru(bpy)2', ']I3']]) same(`${a}${h}${b}`, `${a}(${saturated})${b}`);
      // (platinum(II) with the saturated carbene is as likely as platinum(IV) with two hydrides)
      expect(of(`[Pt(PPh3)3${h}]2+`).smiles).toBe('*'); expect(of(`[Pt(PPh3)3${h}]`, 2).smiles).toBe('[*+2]');
    }
    // (an amine last in the ion, read by its charge as before)
    same('[IrIPrH2(PPh3)2PhNH2]+', '[IrH2(IPr)(PPh3)2(PhNH2)]+'); same('[RuIPrH2(CO)3NHMe2]2+', '[RuH2(IPr)(CO)3(NHMe2)]2+');
  });
  it('is another atom\'s, or left as typed, where the text settles it', () => {
    for (const [a, b] of [['Pd(IPr)(H2O)Cl2', 'PdCl2(IPr)(H2O)'], ['Ru(IPr)H2(CO)3', 'RuH2(IPr)(CO)3'], ['Pd(H2IPr)Cl2', 'PdCl2(SIPr)'], ['PdCl2(IPrH2)', 'PdCl2(SIPr)'], ['PdCl2(IMesH2O)', 'PdCl2(IMes)(H2O)']]) same(a, b);
    // (a CH2, an amine or a phosphine before the carbene keeps its hydrogens)
    for (const label of ['PdCl2CH2IMes', 'PdCl2NH2IPr', 'PdCl2PH2IMes', 'PdCl2SiH2IPr']) expect(metalFormula(label), label).not.toMatch(/SI(?:Mes|Pr)/);
  });
  it('reads a label it has already spelled as it is', () => {
    for (const [typed] of CARBENES) for (const m of ['Au', 'PdCl2', 'RuCl2', '[IrCl']) for (const rest of ['O', 'O(tBu)', 'O(PPh3)', 'OAc', 'OClO3', 'NPh', 'NMe2', 'NHPh', 'Cl', '(CO)3', '(py)', 'O(tBu)(PPh3)', 'OCl', 'OBF4', 'O(BF4)']) {
      const label = `${m}${typed}${rest}${m[0] === '[' ? ']+' : ''}`, once = metalFormula(label);
      expect(metalFormula(once), label).toBe(once);
    }
  });
  it('is told in Check Structure where another reading fits too, and not where the text settles it', () => {
    const said = (label: string, charge = 0): string[] => { const doc = new Doc(); let id = 0; doc.edit('Draw', () => { id = doc.addAtom(0, 0, 6, { label, charge }).id; }); return atomWarnings(doc, doc.atoms.get(id)!).filter((x) => x.includes('The H₂ in')); };
    for (const label of ['RuIPrH2(CO)3', '(CO)3RuH2IPr', '[IrIPrH2(CO)2(thf)]+', '[IrIPrH2(cod)]PF6', '[Ru(bpy)2IPrH2]2+']) expect(said(label), label).toEqual([expect.stringContaining('two hydrides on the metal')]);
    expect(said('Ru(bpy)2IPrH2', 2)).toEqual([expect.stringContaining('two hydrides on the metal')]);
    for (const label of ['AuIPrH2O(tBu)', 'PdIMesH2O(CMe3)Cl']) expect(said(label), label).toEqual([expect.stringContaining("could be water's")]);
    for (const label of ['Ru(IPr)H2(CO)3', 'Ru(SIPr)(CO)3', 'AuIPrH2Cl', 'PdCl2IPrH2O', 'RuCl2IPrH2O(PPh3)', 'Pd(IPr)(H2O)(tBu)', '(CO)4FeH2IMes', 'AuSIPrOtBu']) expect(said(label), label).toEqual([]);
  });
});
