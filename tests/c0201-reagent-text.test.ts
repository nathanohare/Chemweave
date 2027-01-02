import { describe, expect, it } from 'vitest';
import { reagentPieces, stoichiometryBook, type StoichRow } from '../src/chem/stoichiometry';
import { readReagent, readSpecies, speciesFormula } from '../src/chem/species';

const plain = (t: string): string => t.replace(/[₀-₉]/g, (c) => String('₀₁₂₃₄₅₆₇₈₉'.indexOf(c)));
const formula = (text: string): string | null => { const s = readReagent(text); return s && plain(speciesFormula(s)); };

// The formulas of condensed names are counted from the text as it is written: iPr C3H7, Bu C4H9 (IUPAC Recommendations 2013, P-29.6).
describe('reagents typed as text', () => {
  it('are read where they begin with an alkyl group’s small letter', () => {
    const counted = { iPrMgCl: 'C3H7ClMg', 'i-PrMgCl·LiCl': 'C3H7Cl2LiMg', 'n-BuMgCl': 'C4H9ClMg', iPr2NH: 'C6H15N', 'i-Pr2NH': 'C6H15N', tBuNH2: 'C4H11N', 't-BuNH2': 'C4H11N', nBu3SnH: 'C12H28Sn', 'n-Bu3SnH': 'C12H28Sn', tBuOMe: 'C5H12O', iPrI: 'C3H7I', iPr2O: 'C6H14O',
      nBuOH: 'C4H10O', sBuOH: 'C4H10O', iPrOAc: 'C5H10O2', iBu3Al: 'C12H27Al', iPr3SiH: 'C9H22Si', tBuCOCl: 'C5H9ClO', tBuCN: 'C5H9N', 't-BuONO': 'C4H9NO2', tBu3P: 'C12H27P', nBu4NBr: 'C16H36BrN', 'MgCl2·2iPrOH': 'C6H16Cl2MgO2' };
    for (const [text, want] of Object.entries(counted)) expect([text, formula(text)]).toEqual([text, want]);
  });
  it('stay text where they are a group on its own or a word', () => {
    for (const text of ['iPr', 'i-Pr', 'nBu', 'tBu', 't-Bu', 'iPrO', 'tBuO', 'iPr2N', 'nBu3Sn', 'tBuild', 'nProp', 'iPrep', 'in', 'to', 'tBuBox', 'i-PrBox', 'PhBox', 'iPr-PyBox', 'tBu(Box)', 'Ph(Box)', '(iPr)2Box', 'tBuBOX', 'Pybox', 'nBuMg', 'n-BuMg', 'DMS', 'P2S5']) expect([text, readSpecies(text)]).toEqual([text, null]);
  });
  // The formulas are PubChem's, by CID, as the Knowledge Base cites them (src/kb/compounds-data.json and compounds-extra.json).
  it('are read by more of their usual abbreviations', () => {
    const cited = { dioxane: 'C4H8O2' /* 31275 */, hexane: 'C6H14' /* 8058 */, DMDS: 'C2H6S2' /* 12232 */, Me2SO4: 'C2H6O4S' /* 6497 */, DTT: 'C4H10O2S2' /* 439196 */, MVK: 'C4H6O' /* 6570 */, NMM: 'C5H11NO' /* 7972 */, NMI: 'C4H6N2' /* 1390 */,
      HMDS: 'C6H19NSi2' /* 13838 */, HMDSO: 'C6H18OSi2' /* 24764 */, DAST: 'C4H10F3NS' /* 123472 */, TCCA: 'C3Cl3N3O3' /* 6909 */, DCDMH: 'C5H6Cl2N2O2' /* 8360 */, P4S10: 'P4S10' /* 14817 */ };
    for (const [text, want] of Object.entries(cited)) expect([text, formula(text)]).toEqual([text, want]);
    // (counted from the formula in the name or the text: PhI(OAc)2, PhI(O2CCF3)2)
    for (const [text, want] of Object.entries({ PIDA: 'C10H11IO4', PIFA: 'C10H5F6IO4', 'PhI(TFA)2': 'C10H5F6IO4', Me3NO: 'C3H9NO', 'Me3NO·2H2O': 'C3H13NO3', 'Ph3P=O': 'C18H15OP', 'P(o-tol)3': 'C21H21P', KHF2: 'F2HK' })) expect([text, formula(text)]).toEqual([text, want]);
    // (the ion and its salts stay as they were)
    expect(readSpecies('HMDS−')?.charge).toBe(-1);
    expect(formula('LiHMDS')).toBe('C6H18LiNSi2');
  });
  it('have their equivalents read before the name or after it, with no brackets', () => {
    const pieces = (text: string) => reagentPieces(text).map((p) => [p.name, p.equiv]);
    expect(pieces('5 mol% Pd2(dba)3, 10 mol % dppf, NaOtBu (1.4 equiv), toluene')).toEqual([['Pd2(dba)3', 0.05], ['dppf', 0.1], ['NaOtBu', 1.4], ['toluene', undefined]]);
    expect(pieces('1,5 eq. NaH, 2 equivalents of MeI, K2CO3 2 equiv; 1. 1.2 equiv n-BuLi (2.5 M in hexanes)')).toEqual([['NaH', 1.5], ['MeI', 2], ['K2CO3', 2], ['n-BuLi', 1.2]]);
    // (with its numbers set as subscripts, as the editor does; "1,000" can be a thousand, so it is left as written)
    expect(pieces('5 mol% Pd₂(dba)₃, K₂CO₃ 2 equiv')).toEqual([['Pd₂(dba)₃', 0.05], ['K₂CO₃', 2]]);
    for (const text of ['1,000 equiv MeOH', '1,000 mol% Et3N', 'MeOH 1,000 equiv']) expect(pieces(text)).toEqual([[text, undefined]]);
    // (left as written where more than one name or amount is said)
    for (const text of ['2 equiv MeI at 0 °C', '2 equiv each of NaH and MeI', 'NaH 1 to 2 equiv', 'NaH 1.1 – 1.5 equiv', 'MeI 3 × 2 equiv', '5 mol% Pd(OAc)2 10 mol% PPh3', 'ca. 2 equiv', 'additional 0.5 equiv']) expect(pieces(text)).toEqual([[text, undefined]]);
    // (an amount alone, and a percentage that is no mol %)
    expect(pieces('2 equiv, 5 mol%, 10% HCl, 10% Pd/C')).toEqual([['2 equiv', undefined], ['5 mol%', undefined], ['10% HCl', undefined], ['10% Pd/C', undefined]]);
  });
  it('keep their equivalents where the starting material can’t be read or there is none', () => {
    const made = (...rows: [StoichRow['role'], string, number?][]): unknown[] => {
      const wb = stoichiometryBook(rows.map(([role, name, equiv]) => ({ role, name, ...(equiv !== undefined ? { equiv } : {}), ...(role === 'Reagent' ? { mw: 100 } : {}) })));
      return rows.map((_, k) => [wb.sheets[0].value(k + 1, 4), wb.sheets[0].value(k + 1, 5)]);
    };
    const reagents: [StoichRow['role'], string, number][] = [['Reagent', 'DMAP', 0.05], ['Reagent', 'Et3N', 2], ['Reagent', 'AcCl', 1.2]];
    expect(made(['Starting material', '1a'], ...reagents)).toEqual([[1, 1], [0.05, 0.05], [2, 2], [1.2, 1.2]]);
    expect(made(...reagents)).toEqual([[0.05, 0.05], [2, 2], [1.2, 1.2]]);
    expect(made(reagents[0], ['Reagent', 'PhBr'])).toEqual([[0.05, 0.05], [1, 1]]);
  });
});
