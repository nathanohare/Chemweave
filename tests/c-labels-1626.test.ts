// Labels typed as formulas read as the group they are (coordinators issue 1626): perfluoroalkyl
// chains, sulfonates, metal sulfates, and metal
// complexes with nitriles or phosphines. Each expected formula is the sum of the atoms the label writes,
// counted by hand (PCy3 is P + 3 C6H11, PnBu3 is P + 3 C4H9, PhCN is C7H5N, MeCN is C2H3N).
import { describe, expect, it } from 'vitest';
import { labelGraph, labelOverValent } from '../src/chem/labels';
import { isMetalLabel } from '../src/chem/elements';
import { labelTip } from '../src/chem/label-tip';

const formula = (label: string, ext = 1): string | undefined => labelTip(label, [ext])?.formula;
/** Each heavy atom of a label with the elements bonded to it, in order: "C:CFF". */
const neighbors = (label: string, ext = 1): string[] => {
  const g = labelGraph(label, ext)!;
  const sym: Record<number, string> = { 1: 'H', 6: 'C', 8: 'O', 9: 'F', 16: 'S', 17: 'Cl', 29: 'Cu', 11: 'Na' };
  return g.atoms.map((a, i) => `${sym[a.z]}:${g.bonds.filter((b) => b.a === i || b.b === i).map((b) => (b.order === 2 ? '=' : '') + sym[g.atoms[b.a === i ? b.b : b.a].z]).sort().join('')}`);
};

describe('halogens of a chain', () => {
  it('are shared out along it, as the hydrogens of C2H5 are', () => {
    // (no source needed: the formula is the atoms the label itself writes, counted)
    for (const [label, want] of [['C2F5', 'C2F5'], ['C3F7', 'C3F7'], ['C4F9', 'C4F9'], ['C2Cl5', 'C2Cl5'], ['OC2F5', 'C2F5O'], ['C2F4H', 'C2HF4']]) {
      expect(formula(label), label).toBe(want);
      expect(labelOverValent(label, 1), label).toEqual([]);
    }
    expect(neighbors('C2F5')).toEqual(['C:CFF', 'C:CFFF', 'F:C', 'F:C', 'F:C', 'F:C', 'F:C']);
    for (const label of ['C2D5', 'C2F5', 'C3F7']) expect(labelOverValent(label, 0), label).toEqual([]);
    expect(formula('C2F5', 0)).toBe('C2F5');
    expect(formula('Zn(C2F5)2', 0)).toBe('C4F10Zn');
  });
  it('stay marked where they don\'t fill it', () => {
    expect(labelOverValent('C3F5', 1).length).toBeGreaterThan(0);
    expect(labelOverValent('C2F6', 1).length).toBeGreaterThan(0);
    // (between two atoms the label doesn't say which carbon each joins)
    expect(labelOverValent('C2F4', 2).length).toBeGreaterThan(0);
  });
  it('and deuteriums written first still read with something after them', () => {
    for (const label of ['D5C2OH', 'D5C2Br', 'D7C3O']) expect(labelGraph(label, 0), label).not.toBeNull();
    expect(labelGraph('D5C2', 0)).toBeNull();
  });
});

describe('a sulfonate written with its S after the group', () => {
  it('joins by an O, with no chain of O atoms', () => {
    // (no source needed: the formula is the atoms the label itself writes, counted)
    for (const [label, want] of [['PhSO3', 'C6H5O3S'], ['pTolSO3', 'C7H7O3S'], ['MeSO3', 'CH3O3S'], ['CF3SO3', 'CF3O3S']]) {
      expect(formula(label), label).toBe(want);
      const g = labelGraph(label, 1)!;
      expect(g.atoms[0].z, label).toBe(8);
      expect(g.bonds.filter((b) => g.atoms[b.a].z === 8 && g.atoms[b.b].z === 8), label).toEqual([]);
      expect(g.bonds.filter((b) => b.order === 2 && g.atoms[b.a].z === 16 && g.atoms[b.b].z === 8).length, label).toBe(2);
    }
  });
});

describe('a chain that ends in a sulfonic acid', () => {
  it('still joins by its first atom', () => {
    // (no source needed: labels, not measured values)
    for (const [label, z] of [['OCH2CH2SO3', 8], ['CF2SO3', 6], ['CONHCH2CH2SO3', 6], ['SCH2CH2SO3', 16], ['(CF2)2SO3', 6]] as const) {
      const g = labelGraph(label, 1)!;
      expect(g.atoms[0].z, label).toBe(z);
      const s = g.atoms.map((a, i) => ({ a, i })).filter((x) => x.a.z === 16).pop()!.i;
      expect(g.bonds.filter((b) => b.a === s || b.b === s).map((b) => b.order).sort(), label).toEqual([1, 1, 2, 2]);
      expect(g.bonds.some((b) => (b.a === 0 && b.b === s) || (b.a === s && b.b === 0)), label).toBe(label === 'CF2SO3');
    }
  });
});

describe('a metal sulfate', () => {
  it('has no hydrogens', () => {
    // (no source needed: the formula is the atoms the label itself writes, counted)
    expect(formula('SnSO4', 0)).toBe('O4SSn');
    expect(formula('CuSO4', 0)).toBe('CuO4S');
    expect(formula('PdSO4', 0)).toBe('O4PdS');
    expect(formula('Ag2SO4', 0)).toBe('Ag2O4S');
    expect(neighbors('CuSO4', 0)).toEqual(['Cu:OO', 'S:=O=OOO', 'O:=S', 'O:=S', 'O:CuS', 'O:CuS']);
  });
  it('of an alkali metal is a salt', () => {
    // (no source needed: the formula is the atoms the label itself writes, counted)
    expect(formula('Na2SO4', 0)).toBe('Na2O4S');
    expect(labelGraph('Na2SO4', 0)!.atoms.map((a) => a.charge)).toEqual([1, 1, 0, 0, 0, -1, -1]);
  });
});

describe('metal complexes', () => {
  it('with a nitrile written from its N keep the nitrile', () => {
    // (no source needed: the formula is the atoms the label itself writes, counted)
    expect(formula('PdCl2(NCPh)2', 0)).toBe('C14H10Cl2N2Pd');
    for (const label of ['PdCl2(NCMe)2', 'PdCl2(NCPh)2', 'Cu(NCMe)4', 'PdCl2(CH3CN)2', '(PdCl2(NCMe)2)2', 'PdCl2(THF)2', 'PdCl2(DMSO)2']) expect(labelOverValent(label, 0), label).toEqual([]);
  });
  it('with tricyclohexylphosphine count its hydrogens and no more', () => {
    // (no source needed: the formula is the atoms the label itself writes, counted)
    expect(formula('NiCl2(PCy3)2', 0)).toBe('C36H66Cl2NiP2');
    expect(formula('PdCl2(PnBu3)2', 0)).toBe('C24H54Cl2P2Pd');
  });
  it('with the ligands written first are metals too', () => {
    // (no source needed: the formula is the atoms the label itself writes, counted)
    for (const label of ['(PnBu3)2Pd', '(NCMe)2PdCl2', '(MeCN)2PdCl2', '(PhCN)2PdCl2', '(CH3CN)2PdCl2', '(Cy3P)2Pd', '(PPh2Me)2PdCl2']) expect(isMetalLabel(label), label).toBe(true);
    expect(formula('(PnBu3)2Pd', 0)).toBe('C24H54P2Pd');
    expect(formula('(MeCN)2PdCl2', 0)).toBe('C4H6Cl2N2Pd');
    expect(formula('(Cy3P)2Pd', 0)).toBe('C36H66P2Pd');
  });
});
