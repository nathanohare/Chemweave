// Labels, a wavy bond and values read wrong with no word said (coordinators issues 2755, 2756, 2750 and 2748).
// The SMILES here are the structures the names stand for, written by hand: no source needed, both sides go through the same engine.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { readBoilingPoint } from '../src/chem/boiling-point';
import { countElectrons } from '../src/chem/electrons';
import { labelGraph, labelSpec } from '../src/chem/labels';
import { smilesMolfile } from '../src/chem/molfile';
import { freePlacement, placeTemplate, templateById } from '../src/chem/templates';
import { anotherDensity } from '../src/chem/source-values';
import { piSystems, solvePi, type PiSystem } from '../src/chem/pi-system';
import { readSpecies } from '../src/chem/species';
import { Doc } from '../src/model';
import { formulaWithCharge, patternIon } from '../src/sheet/isotopes';
import { annotateText } from '../src/si/ms-parse';

type Mol = { get_smiles(): string; delete(): void } | null;
let R: { get_mol(s: string): Mol };
beforeAll(async () => { R = await createRequire(import.meta.url)('@rdkit/rdkit')(); });
const canon = (s: string): string => { const m = R.get_mol(s), out = m?.get_smiles() ?? `refused: ${s.slice(0, 40)}`; m?.delete(); return out; };
/** A label alone, or on a CH2Cl. */
const typed = (label: string, on = false): string => {
  const d = new Doc();
  d.edit('x', () => {
    const a = d.addAtom(0, 0, 6, { label });
    if (!on) return;
    const b = d.addAtom(24, 0, 6), c = d.addAtom(36, 20, 17);
    d.addBond(a.id, b.id);
    d.addBond(b.id, c.id);
  });
  return canon(smilesMolfile(d, d.atoms.keys()).molblock);
};
const all = (cases: [string, string][], on = false) => { for (const [label, smiles] of cases) expect([label, typed(label, on)]).toEqual([label, canon(smiles)]); };

const OX = (n: number) => `OC(=O)C(=O)O${n}`, CAT = (n: number) => `Oc3ccccc3O${n}`, PIN = (n: number) => `OC(C)(C)C(C)(C)O${n}`;

describe('a diol or an oxalate on boron, silicon or phosphorus', () => {
  it('closes each of its rings in a salt', () => {
    all([
      ['LiB(C2O4)2', `[Li+].[B-]12(${OX(1)})${OX(2)}`], ['LiB(ox)2', `[Li+].[B-]12(${OX(1)})${OX(2)}`], ['LiBF2(C2O4)', `[Li+].F[B-]1(F)${OX(1)}`], ['LiB(C2O4)F2', `[Li+].F[B-]1(F)${OX(1)}`],
      ['NaB(cat)2', `[Na+].[B-]12(${CAT(1)})${CAT(2)}`], ['KB(pin)2', `[K+].[B-]12(${PIN(1)})${PIN(2)}`], ['KBF2(cat)', `[K+].F[B-]1(F)${CAT(1)}`],
      ['LiPF2(ox)2', `[Li+].F[P-]12(F)(${OX(1)})${OX(2)}`], ['LiPF4(C2O4)', `[Li+].F[P-]1(F)(F)(F)${OX(1)}`], ['LiP(cat)3', `[Li+].[P-]124(${CAT(1)})(${CAT(2)})${CAT(4)}`], ['LiSi(cat)2F', `[Li+].F[Si-]12(${CAT(1)})${CAT(2)}`],
    ]);
  });
  it('closes it in an ion and in a neutral compound', () => {
    all([
      ['B(C2O4)2-', `[B-]12(${OX(1)})${OX(2)}`], ['PF2(ox)2-', `F[P-]12(F)(${OX(1)})${OX(2)}`], ['P(cat)3-', `[P-]124(${CAT(1)})(${CAT(2)})${CAT(4)}`],
      ['HB(cat)', `B1${CAT(1)}`], ['HB(pin)', `B1${PIN(1)}`], ['MeB(pin)', `CB1${PIN(1)}`], ['PCl(cat)', `ClP1${CAT(1)}`], ['P(cat)2F', `FP12(${CAT(1)})${CAT(2)}`], ['Si(cat)2', `[Si]12(${CAT(1)})${CAT(2)}`],
    ]);
  });
  it('is not read where a ring of it would be left open', () => {
    for (const label of ['Mg(B(C2O4)2)2', 'K2Si(C2O4)3', 'B(C2O4)2']) expect([label, labelGraph(label)]).toEqual([label, null]);
  });
  it('leaves the salts that were right as they were', () => {
    all([['Na2C2O4', '[Na+].[Na+].[O-]C(=O)C(=O)[O-]'], ['LiPF6', '[Li+].F[P-](F)(F)(F)(F)F'], ['LiB(OAc)4', '[Li+].CC(=O)O[B-](OC(C)=O)(OC(C)=O)OC(C)=O'], ['PhB(OH)2', 'OB(O)c1ccccc1']]);
  });
});

describe('a ring written with two CH2CH2 or C2H4 counted together', () => {
  it('is a morpholine, a piperazine or a dioxane alone', () => {
    all([['O(CH2CH2)2O', 'O1CCOCC1'], ['O(C2H4)2O', 'O1CCOCC1'], ['HN(C2H4)2NH', 'N1CCNCC1'], ['HN(CH2CH2)2O', 'N1CCOCC1'], ['S(C2H4)2S', 'S1CCSCC1'], ['PhN(CH2CH2)2O', 'O1CCN(CC1)c1ccccc1'], ['O(CH2CH2)2NMe', 'CN1CCOCC1'], ['MeC(O)N(CH2CH2)2O', 'CC(=O)N1CCOCC1']]);
  });
  it('is one on a bond, from either end', () => {
    all([
      ['N(CH2CH2)2O', 'ClCN1CCOCC1'], ['O(CH2CH2)2N', 'ClCN1CCOCC1'], ['N(C2H4)2NMe', 'ClCN1CCN(C)CC1'], ['MeN(CH2CH2)2N', 'ClCN1CCN(C)CC1'], ['HN(C2H4)2N', 'ClCN1CCNCC1'], ['C(O)N(CH2CH2)2O', 'ClCC(=O)N1CCOCC1'],
      ['O(CH2CH2)2NCH2', 'ClCCN1CCOCC1'], ['O(CH2CH2)2NC(O)', 'ClCC(=O)N1CCOCC1'], ['N(CH2CH2)2CH2', 'ClCN1CCCCC1'], ['N(CH2CH2)2CHOH', 'ClCN1CCC(O)CC1'], ['N(CH2CH2)2NSO2Me', 'ClCN1CCN(CC1)S(C)(=O)=O'], ['N(CH2CH2)2NTs', 'ClCN1CCN(CC1)S(=O)(=O)c1ccc(C)cc1'],
    ], true);
  });
  it('is a chain where an end has no second bond for a ring', () => {
    all([['HO(C2H4)2OH', 'OCCCCO'], ['H2N(C2H4)2NH2', 'NCCCCN'], ['O(C2H4OH)2', 'OCCOCCO']]);
    all([['O(C2H4)2OMe', 'ClCOCCCCOC'], ['N(CH2CH2)2CHO', 'ClCNCCCCC=O'], ['N(CH2CH2)2CH=CH2', 'ClCNCCCCC=C']], true);
  });
});

describe('a triazene', () => {
  it('keeps the group on its first N', () => {
    all([['NMeN2Ph', 'ClCN(C)N=Nc1ccccc1'], ['N(Me)N2Ph', 'ClCN(C)N=Nc1ccccc1'], ['NPhN2Ph', 'ClCN(c1ccccc1)N=Nc1ccccc1'], ['NMeN2Me', 'ClCN(C)N=NC']], true);
    all([['NCN2CN', 'N#CN=NC#N']]);
  });
});

describe('a mass number on a label typed hydrogen first', () => {
  it('is drawn on the carbon that has it', () => {
    for (const [label, iso] of [['H3CO', 13], ['H3CS', 13], ['H3CNH', 14]] as const) {
      const spec = labelSpec(6, label, 0, iso, 1, 1)!;
      expect([label, spec.isotope, spec.tokens[spec.isoAt!].text]).toEqual([label, iso, 'C']);
    }
    // (a methoxy on a labeled carbon has no carbon of its own that is that one)
    for (const label of ['OCH3', 'OMe']) expect([label, labelSpec(6, label, 0, 13, 1, 1)!.isotope]).toEqual([label, undefined]);
  });
});

describe('a value read from a source', () => {
  it('is no density of the pure compound where a second one with "and" says the strength', () => {
    for (const t of [' at 20 °C and 1.16 g/mL at 40 °C for 37% HCl', ' at 20 °C and 1.50 g/mL at 40 °C for 50% NaOH', ' at 20 °C and 1.2 g/mL at 40 °C for 70%']) expect([t, anotherDensity(t)]).toEqual([t, true]);
    expect(anotherDensity(' (pure) and 1.23 g/mL for 70%')).toBe(false);
    expect(anotherDensity(' at 20 °C and 0.77 g/mL at 40 °C')).toBe(false);
    // (the first is the compound's own)
    for (const t of [' at 25 °C and 1.06 g/mL for 70%', ' g/mL (liquid) and 1.23 g/mL at 20 °C for 70%', ' (100%) at 20 °C and 1.07 g/mL at 20 °C for 80%', ' and 1.40 g/mL for 70% HNO3']) expect([t, anotherDensity(t)]).toEqual([t, false]);
  });
  it('is the normal boiling point where that has a pressure before two units', () => {
    // (100 °C is 212 °F and 373 K by the definition of the scales, NIST SP 811, appendix B.8; 10⁵ Pa is about 1 atm)
    for (const t of ['10⁵ Pa: 100 °C (212 °F); 373 K at 10 mm Hg', '760 mm Hg: 100 °C (212 °F); 373 K at 10 mm Hg']) expect([t, readBoilingPoint([t])?.c]).toEqual([t, 100]);
    expect(readBoilingPoint(['100 °C (212 °F); 373 K at 10 mm Hg'])?.estimate).toBe(true);
  });
  it('is the product’s ee where another value follows it', () => {
    for (const t of ['3a, ee (starting material 95% ee) = 99% ee, 90% yield', '3a, ee (starting material 95% ee): 99% ee, 90% yield', '3a, ee (starting material 95% ee) = 99% ee (HPLC), 90% yield', '3a, ee (HPLC) = 99%, 90% yield', '3a, ee (HPLC) = 99%, 90% isolated yield', '3a, ee (HPLC) = 99%, 10:1 dr, 90% yield']) expect([t, annotateText(t).ee, annotateText(t).yield]).toEqual([t, '99', '90']);
    expect(annotateText('3a, ee (HPLC) = 80%, 99% after recrystallization').ee).not.toBe('80');
  });
});

describe('the Isotope Pattern table', () => {
  it('names a charged compound’s own ion', () => {
    for (const [formula, ion] of [['SO4 2-', '[M]2-'], ['C8H11N4O2+', '[M]+'], ['C9H8O4', '[M+H]+']]) expect([formula, !!formulaWithCharge(formula), patternIon({ formula }, '[M+H]+')]).toEqual([formula, true, ion]);
  });
});

describe('a wavy bond on a chair', () => {
  it('leaves its ring carbon unspecified whichever end it was drawn from', () => {
    const chair = (turn: boolean | null): string => {
      const d = new Doc();
      d.edit('Sugar', () => placeTemplate(d, templateById('b-glc-chair')!, freePlacement({ x: 200, y: 200 }, d.style.bondLength)));
      if (turn === null) return canon(smilesMolfile(d, d.atoms.keys()).molblock);
      // (the CH2OH carbon's bond to the ring)
      const b = [...d.bonds.values()].find((x) => [x.a1, x.a2].some((id) => d.degree(id) === 1 || (d.degree(id) === 2 && d.atoms.get(id)!.z === 6)) && [x.a1, x.a2].some((id) => d.degree(id) > 2))!;
      const ring = d.degree(b.a1) > 2 ? b.a1 : b.a2, other = ring === b.a1 ? b.a2 : b.a1;
      d.edit('Wavy', () => d.updateBond(b.id, { display: 'wavy', a1: turn ? other : ring, a2: turn ? ring : other }));
      return canon(smilesMolfile(d, d.atoms.keys()).molblock);
    };
    const centers = (s: string) => (s.match(/@+/g) ?? []).length;
    expect(centers(chair(null))).toBe(5);
    expect(centers(chair(false))).toBe(4);
    expect(chair(true)).toBe(chair(false));
  });
});

describe('Electron Count of a label', () => {
  const count = (label: string) => { const d = new Doc(); d.edit('x', () => { d.addAtom(0, 0, 6, { label }); }); const c = countElectrons(d, [...d.atoms.keys()][0])[0]; return [c.oxidation, c.electrons]; };
  it('takes the = or ≡ written in a ligand’s brackets as its bond', () => {
    // (Grubbs's and Schrock's complexes by the covalent bond classification, Green, J. Organomet. Chem. 1995, 500, 127: an alkylidene and an oxo X2, an alkylidyne and a nitride X3)
    for (const [label, plain, state, total] of [
      ['Ru(=CHPh)Cl2(PCy3)2', 'Ru(CHPh)Cl2(PCy3)2', 4, 16], ['Mo(=O)2Cl2', 'MoO2Cl2', 6, 12], ['Re(=O)Cl3(PPh3)2', 'Re(O)Cl3(PPh3)2', 5, 16], ['W(≡CMe)(CO)4Br', 'W(CMe)(CO)4Br', 4, 18], ['W(≡N)Cl3', 'W(N)Cl3', 6, 12],
      ['Mo(=NAr)(=CHCMe3)(OtBu)2', 'Mo(NAr)(CHCMe3)(OtBu)2', 6, 12],
    ] as const) expect([label, count(label), count(plain)]).toEqual([label, [state, total], [state, total]]);
    // (a Fischer carbene and a carbonyl are L there, and osmiamate is osmium(VIII))
    for (const l of ['Cr(=C(OMe)Ph)(CO)5', 'Cr(=C(Ph)OMe)(CO)5', 'Cr(=CPhOMe)(CO)5']) expect([l, count(l)]).toEqual([l, [0, 18]]);
    expect([count('Ni(=C=O)4'), count('Os(≡N)O3-'), count('Os(N)O3-')]).toEqual([[0, 18], [8, 18], [8, 18]]);
  });
  it('counts an ethylidene, an ethylidyne and an isopropyl by the bonds their first carbon has left', () => {
    // (the same classification: X2, X3 and X)
    expect([count('PdCHCH3'), count('PdCCH3'), count('PdCH(CH3)2'), count('PdC(CH3)3'), count('PdCH2CH3')]).toEqual([[2, 12], [3, 13], [1, 11], [1, 11], [1, 11]]);
    // (an alkynyl and a vinyl are X: the second carbon has the other bonds)
    for (const l of ['PdCCCH3', 'PdCCSiMe3', 'PdCCH', 'PdCCPh', 'PdCHCH2', 'PdCHCHCH3', 'PdCHCHPh', 'PdCHCHSiMe3']) expect([l, count(l)]).toEqual([l, [1, 11]]);
    expect(count('PtCl(CCSiMe3)(PPh3)2')).toEqual([2, 16]);
  });
});

describe('Hückel values', () => {
  /** Atoms [element, charge] with bonds [a, b, order], and what their π system is solved to, by atom. */
  const solved = (atoms: [number, number][], bonds: [number, number, number][]) => {
    const d = new Doc(), ids: number[] = [];
    d.edit('x', () => {
      atoms.forEach(([z, charge], i) => ids.push(d.addAtom(30 * Math.cos(i), 30 * Math.sin(i), z, { charge }).id));
      for (const [a, b, order] of bonds) d.addBond(ids[a], ids[b], order as 1 | 2);
    });
    const [system] = piSystems(d, ids) as PiSystem[], p = solvePi(system)!;
    return new Map(system.atoms.map((a, i) => [ids.indexOf(a.id), { h: p.h[i].value, q: Number(p.result.charge[i].toFixed(6)) }]));
  };
  it('are the same for the atoms a resonance form makes alike', () => {
    // (no source needed: the two O of acetate and of nitromethane, the three N of guanidinium and the three O of carbonate are alike by symmetry)
    const same = (got: ReturnType<typeof solved>, alike: number[]) => { const [first, ...rest] = alike.map((i) => got.get(i)!); for (const x of rest) { expect(x.h).toBe(first.h); expect(x.q).toBeCloseTo(first.q, 5); } };
    same(solved([[6, 0], [6, 0], [8, 0], [8, -1]], [[0, 1, 1], [1, 2, 2], [1, 3, 1]]), [2, 3]);
    same(solved([[6, 0], [7, 1], [8, 0], [8, -1]], [[0, 1, 1], [1, 2, 2], [1, 3, 1]]), [2, 3]);
    same(solved([[6, 0], [7, 1], [7, 0], [7, 0]], [[0, 1, 2], [0, 2, 1], [0, 3, 1]]), [1, 2, 3]);
    same(solved([[6, 0], [8, 0], [8, -1], [8, -1]], [[0, 1, 2], [0, 2, 1], [0, 3, 1]]), [1, 2, 3]);
  });
  it('are the same with the electrons an atom gives chosen by hand as with the same number worked out', () => {
    const d = new Doc();
    d.edit('x', () => { const [c, a, b, o] = [6, 6, 8, 8].map((z, i) => d.addAtom(30 * Math.cos(i), 30 * Math.sin(i), z, i === 3 ? { charge: -1 } : {}).id); d.addBond(c, a); d.addBond(a, b, 2); d.addBond(a, o); });
    const [system] = piSystems(d, [...d.atoms.keys()]) as PiSystem[], o = system.atoms.find((a) => a.charge === -1)!;
    expect(solvePi(system, { atoms: new Map([[o.id, { e: o.electrons }]]) })!.result.charge).toEqual(solvePi(system)!.result.charge);
  });
  it('are the same whichever form of an enolate is drawn', () => {
    const one = solved([[6, 0], [6, 0], [8, -1]], [[0, 1, 2], [1, 2, 1]]), other = solved([[6, -1], [6, 0], [8, 0]], [[0, 1, 1], [1, 2, 2]]);
    expect(one).toEqual(other);
  });
});

describe('tin(II) typed as a formula', () => {
  it('has no hydrogens', () => {
    for (const label of ['SnO', 'SnS', 'SnF2', 'SnBr2', 'SnI2']) expect([label, readSpecies(label)?.graph.atoms.reduce((t, a) => t + (a.hCount ?? 0), 0), typed(label)]).toEqual([label, 0, expect.not.stringContaining('H')]);
  });
});
