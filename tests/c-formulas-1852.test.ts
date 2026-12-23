// Labels typed as formulas (sulfonates, fluorinated chains, a benzene ring with its position), metals' salts, oxides,
// hydrides and ligands, and lines that bridge two metals (coordinators #1852), read by the real chemistry engine.
// One describe for each line of changes/c-formulas-1852.md, in its order.

import { describe, expect, it } from 'vitest';
import { structures } from '../src/cli/ops';
import { countElectrons } from '../src/chem/electrons';
import { groupFormula } from '../src/chem/group-formula';
import { labelOverValent } from '../src/chem/labels';
import { toMolfile } from '../src/chem/molfile';
import { readSpecies } from '../src/chem/species';
import { possibleStereocentres } from '../src/chem/stereo';
import { Doc } from '../src/model';

type Read = { smiles: string; formula: string };
const read = async (d: Doc) => (await structures(d)) as unknown as Read[];
/** The formula and SMILES of a label alone, or (`bonded`) on a methyl group. */
const label = async (text: string, bonded = false) => {
  const d = new Doc();
  d.edit('label', () => { const a = d.addAtom(0, 0, 6, { label: text }).id; if (bonded) d.addBond(a, d.addAtom(-14, 0, 6).id); });
  const got = await read(d);
  return { formula: got.map((s) => s.formula).join(' '), smiles: got.map((s) => s.smiles).join('.') };
};
/** Whether each label on a methyl reads as the drawing its other spelling makes. */
const same = async (pairs: Record<string, string>, bonded = true) => {
  for (const [a, b] of Object.entries(pairs)) {
    const want = await label(b, bonded);
    expect(want.smiles, b).toBeTruthy();
    expect(await label(a, bonded), a).toEqual(want);
  }
};
const typed = (text: string) => { const s = readSpecies(text); return s && groupFormula(s.graph, 0); };
const count = (text: string) => { const d = new Doc(); let id = 0; d.edit('label', () => { id = d.addAtom(0, 0, 6, { label: text }).id; }); return countElectrons(d, id).map((c) => c.oxidation); };

describe('a sulfonate or sulfonic acid written from its other end', () => {
  it('O3SPh, HSO3 and NaSO3 on a structure are OSO2Ph, SO3H and SO3Na', async () => {
    await same({ O3SPh: 'OSO2Ph', O3SCF3: 'OTf', O3SMe: 'OSO2Me', HSO3: 'SO3H', NaSO3: 'SO3Na' });
  });
  it('a whole acid or ester has no bond for a structure, and says so', () => {
    for (const text of ['PhSO3H', 'PhSO3Me']) {
      expect(labelOverValent(text, 1).length, text).toBeGreaterThan(0);
      expect(labelOverValent(text, 0), text).toEqual([]);
    }
    for (const text of ['ClCH2CH2SO3H', 'BrCH2SO3H', 'ClC6H4SO3H']) expect(labelOverValent(text, 1).length, text).toBeGreaterThan(0);
  });
  it('one with an acid at its other end is still joined by its O', async () => {
    await same({ O3SCH2SO3H: 'OSO2CH2SO3H', O3SCH2CH2SO3H: 'OSO2CH2CH2SO3H', O3SCF2SO3H: 'OSO2CF2SO3H', O3SC6H4SO3H: 'OSO2C6H4SO3H' });
  });
  it('an acid on an inner atom is joined by that atom', async () => {
    await same({ PhCHSO3H: 'CH(Ph)SO3H', MeNSO3H: 'N(Me)SO3H' });
  });
});

describe('a fluorinated or chlorinated group written first', () => {
  it('is joined by the end after it', async () => {
    await same({ C2F5CH2: 'CH2C2F5', C3F7CH2: 'CH2C3F7', CF3CH2: 'CH2CF3', CF3CF2: 'CF2CF3', CF3CH2O: 'OCH2CF3', CCl3CH2: 'CH2CCl3', CF3C6H4: 'C6H4CF3', C2F5CO: 'COC2F5' });
    // (an ester's end is still read as one, not as a peroxide)
    await same({ CF3CH2CO2: 'OCOCH2CF3', CF3C6H4CO2: 'OCOC6H4CF3' });
  });
});

describe('a benzene ring with its position written', () => {
  it('has the group where the label says', async () => {
    // no source needed: each SMILES is the ring drawn out by hand, from the position in the label
    const places: Record<string, [string, string]> = {
      '4-MeC6H4': ['Cc1ccc(C)cc1', 'C8H10'], 'p-MeC6H4': ['Cc1ccc(C)cc1', 'C8H10'], '3-MeC6H4': ['Cc1cccc(C)c1', 'C8H10'], '2-MeC6H4': ['Cc1ccccc1C', 'C8H10'], 'o-MeC6H4': ['Cc1ccccc1C', 'C8H10'],
      'C6H4-3-Me': ['Cc1cccc(C)c1', 'C8H10'], 'C6H4(m-Me)': ['Cc1cccc(C)c1', 'C8H10'], '3-BrC6H4': ['Cc1cccc(Br)c1', 'C7H7Br'], '4-MeC6H4SO3': ['COS(=O)(=O)c1ccc(C)cc1', 'C8H10O3S'],
    };
    for (const [text, [smiles, formula]] of Object.entries(places)) expect(await label(text, true), text).toEqual({ smiles, formula });
  });
  it('of an acid written first is kept', async () => {
    // no source needed: each SMILES is the ring drawn out by hand, from the position in the label
    const places: Record<string, string> = {
      '2-HO2CC6H4': 'Cc1ccccc1C(=O)O', 'o-HO2CC6H4': 'Cc1ccccc1C(=O)O', '3-HO2CC6H4': 'Cc1cccc(C(=O)O)c1', 'm-HO2CC6H4': 'Cc1cccc(C(=O)O)c1', '4-HO2CC6H4': 'Cc1ccc(C(=O)O)cc1',
      '2-HO2CC6H4O': 'COc1ccccc1C(=O)O', '2-HO2CC6H4CO': 'CC(=O)c1ccccc1C(=O)O', '2-HO2CC6H4CH2': 'CCc1ccccc1C(=O)O', '2-HO3SC6H4SO2': 'CS(=O)(=O)c1ccccc1S(=O)(=O)O',
    };
    for (const [text, smiles] of Object.entries(places)) expect((await label(text, true)).smiles, text).toBe(smiles);
  });
  it('in brackets, in a text box and as para when no position is given', async () => {
    await same({ 'CH(4-MeC6H4)2': 'CH(C6H4Me)2', '4-MeOC6H4CH2': 'CH2C6H4OMe', MeC6H4: 'C6H4-4-Me' });
    await same({ 'P(4-MeC6H4)3': 'P(C6H4Me)3', 'P(MeC6H4)3': 'P(C6H4Me)3' }, false);
    // no source needed: p-toluenesulfonic acid, CH3 + C6H4 + SO3H, added up by hand
    expect(typed('4-MeC6H4SO3H')).toBe('C7H8O3S');
    // (none has a bond too many, the ortho ones too)
    for (const text of ['4-MeC6H4', '3-MeC6H4', '2-MeC6H4', 'C6H4-2-OMe', 'C6H4(o-Me)', '2-CF3C6H4']) expect(labelOverValent(text, 1), text).toEqual([]);
  });
  it('any other number is left unread', async () => {
    expect((await label('5-MeC6H4', true)).smiles).not.toContain('c1');
  });
});

describe('a metal carbonate, phosphate or sulfate typed as a formula', () => {
  it('is its ions, with the charge on the metal that balances them', async () => {
    // (the metals' usual cations: Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., 1997, ch. 11, 26 and 27)
    for (const [text, ion, n] of [['NiCO3', '[Ni+2]', 1], ['CoCO3', '[Co+2]', 1], ['FePO4', '[Fe+3]', 1], ['Fe2(SO4)3', '[Fe+3]', 2], ['Al2(SO4)3', '[Al+3]', 2]] as const) {
      const { smiles } = await label(text);
      expect(smiles.split('.').filter((s) => s === ion).length, text).toBe(n);
      expect(smiles, text).not.toMatch(/H/);
    }
  });
  it('and on a structure both ends of the anion are on the metal', async () => {
    // no source needed: the formulas typed, with the CH3 added
    for (const [text, f] of [['CuSO4', 'CH3CuO4S'], ['NiCO3', 'C2H3NiO3'], ['FePO4', 'CH3FeO4P']]) expect((await label(text, true)).formula, text).toBe(f);
    await same({ CuSO4: 'Cu(SO4)', NiCO3: 'Ni(CO3)' });
    // (two coppers and one sulfate have no place for the bond)
    expect((await label('Cu2SO4', true)).smiles).not.toContain('S');
  });
  it('and after other ligands it is the anion it is in brackets', async () => {
    await same({ FeOHSO4: 'Fe(OH)(SO4)', PdClSO4: 'PdCl(SO4)', CuOHCO3: 'Cu(OH)(CO3)', FeOHSO3: 'Fe(OH)(SO3)', CuOHSO3: 'Cu(OH)(SO3)', PdClSO3: 'PdCl(SO3)', 'Fe(OH)SO3': 'Fe(OH)(SO3)', 'Pd(bpy)SO3': 'Pd(bpy)(SO3)', 'Pd(PPh3)2SO3': 'Pd(SO3)(PPh3)2' }, false);
    // no source needed: the formulas typed, with the one hydrogen of the OH
    for (const [text, f] of [['FeOHSO3', 'FeHO4S'], ['CuOHSO3', 'CuHO4S'], ['Fe(OH)SO3', 'FeHO4S'], ['Pd(OH)SO3', 'HO4PdS']]) expect((await label(text)).formula, text).toBe(f);
    // (a methanesulfonate or triflate is no sulfite beside a methyl)
    for (const text of ['CuMeSO3', 'CuCF3SO3']) expect((await label(text)).smiles, text).not.toMatch(/O\]?S(?:\(=O\)|\d)/);
    // no source needed: the formulas typed, vanadyl and titanyl sulfate
    for (const [text, f] of [['VOSO4', 'O5SV'], ['TiOSO4', 'O5STi']]) expect((await label(text)).formula, text).toBe(f);
  });
  it('a sulfite makes the metal M(II) in Electron Count', () => {
    // (SO3 2−: IUPAC Red Book 2005, table IX)
    for (const text of ['CuSO3', 'NiSO3', 'FeSO3', 'CoSO3', 'MnSO3', 'PdSO3']) expect(count(text), text).toEqual([2]);
  });
});

describe('ligands and hydrides in a metal label', () => {
  it('a hydride in brackets is counted', async () => {
    await same({ 'Rh(H)Cl2(PiPr3)2': 'RhHCl2(PiPr3)2', 'Pt(H)2(PPh3)2': 'PtH2(PPh3)2', 'Rh(H)(CO)(PPh3)3': 'RhH(CO)(PPh3)3' }, false);
  });
  it('nitriles written from their N give the metal a pair', async () => {
    // no source needed: PdCl2 and two of C3H5N, C5H9N, C2D3N, added up by hand; two chlorides make it Pd(II)
    for (const [text, f] of [['PdCl2(EtCN)2', 'C6H10Cl2N2Pd'], ['PdCl2(NCi-Pr)2', 'C8H14Cl2N2Pd'], ['PdCl2(NCEt)2', 'C6H10Cl2N2Pd'], ['Pd(NCtBu)2Cl2', 'C10H18Cl2N2Pd'], ['(NCEt)2PdCl2', 'C6H10Cl2N2Pd'], ['PdCl2(NCCD3)2', 'C4Cl2D6N2Pd']]) {
      expect(typed(text), text).toBe(f);
      expect(count(text), text).toEqual([2]);
      expect(labelOverValent(text, 0).length, text).toBe(0);
    }
  });
  it('a phosphite written before the metal is on the metal', async () => {
    await same({ '(P(OMe)3)2PdCl2': 'PdCl2(P(OMe)3)2', '((MeO)3P)2PdCl2': 'PdCl2(P(OMe)3)2', '(P(OEt)3)4Ni': 'Ni(P(OEt)3)4' }, false);
  });
});

describe('metal oxides, sulfides and hydroxides', () => {
  it('TiS3, ZrS3 and NbSe3 are M(IV), and Ag2O2 has one oxo silver and one plain one', async () => {
    // (Ti4+, S2− and S2 2−: S. Furuseth et al., Acta Chem. Scand. 1975, A29, 623)
    for (const text of ['TiS3', 'ZrS3', 'NbSe3']) expect(count(text), text).toEqual([4]);
    // (silver(I,III) oxide: the textbook of Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., 1997, ch. 28)
    expect((await label('Ag2O2')).smiles).toBe('[O]=[Ag][O][Ag]');
  });
  it('NiO3 is left unread, with no hydrogen added, and HSnOH is a hydroxide', async () => {
    expect((await label('NiO3')).formula).not.toContain('H');
    // (none is known above IV, V and IV: Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., 1997, ch. 26 and 27)
    for (const text of ['NiO3', 'CoO3', 'PdO3']) expect(count(text), text).not.toEqual([6]);
    // (stannane is SnH4)
    expect(readSpecies('SnH3')).toBeNull();
    expect(typed('SnH4')).toBe('H4Sn');
    for (const text of ['HSnOH', 'HPbOH']) expect((await label(text)).smiles, text).toMatch(/\[OH\]\[/);
    // (what follows a metal's OH is on the metal)
    await same({ CuOHCl: 'Cu(OH)Cl', PdOHPPh3: 'Pd(OH)PPh3' });
  });
  it('a + after a metal and one OH is on the metal, with no hydrogen added', async () => {
    // no source needed: each formula is the label's own
    for (const [text, f] of [['CuOH+', 'CuHO+'], ['FeOH+', 'FeHO+'], ['NiOH+', 'HNiO+'], ['PbOH+', 'HOPb+'], ['ZnOH+', 'HOZn+'], ['MgOH+', 'HMgO+'], ['CaOH+', 'CaHO+']]) {
      const got = await label(text);
      expect(got.formula, text).toBe(f);
      expect(got.smiles, text).toMatch(/^\[OH\]\[[A-Z][a-z]\+\]$/);
    }
  });
});

/** An atom with methyls and palladiums drawn on it. */
const bridge = (z: number, methyls: number, metals: number) => {
  const d = new Doc();
  d.edit('p', () => {
    const at = d.addAtom(0, 0, z).id;
    for (let i = 0; i < methyls; i++) d.addBond(at, d.addAtom(-10, 12 * i, 6).id);
    for (let i = 0; i < metals; i++) d.addBond(at, d.addAtom(14, 12 * i, 46).id);
  });
  return d;
};

describe('an S or P drawn between two metals in a saved file', () => {
  it('gives its pair to one of them, so it takes no hydrogen', () => {
    // (a bare S on two metals has a bond to each, and no pair to give)
    for (const [z, methyls, metals, given] of [[16, 1, 2, 1], [16, 0, 3, 1], [15, 2, 2, 1], [34, 1, 2, 1], [16, 0, 2, 0]]) {
      const d = bridge(z, methyls, metals), block = toMolfile(d, d.atoms.keys(), '', { files: true }).molblock;
      expect(block.split('\n').filter((l) => /^M {2}V30 \d+ 9 \d+ \d+|^ *\d+ +\d+ +9 +\d/.test(l)).length, `${z} on ${metals}`).toBe(given);
    }
  });
});

describe('the spiro center of 1,6-dioxaspiro[4.4]nonane', () => {
  /** Two five-membered rings on one carbon, with these elements next to it in each. */
  const spiro = (first: number[], second: number[]) => {
    const d = new Doc();
    let c = 0;
    d.edit('p', () => {
      c = d.addAtom(0, 0, 6).id;
      for (const [s, [p, q]] of [[1, first], [-1, second]] as const) {
        const ring = [c, d.addAtom(8 * s, 10, p).id, d.addAtom(20 * s, 8, 6).id, d.addAtom(20 * s, -8, 6).id, d.addAtom(8 * s, -10, q).id, c];
        for (let i = 0; i < 5; i++) d.addBond(ring[i], ring[i + 1]);
      }
    });
    return possibleStereocentres(d, d.atoms.keys()).has(c);
  };
  it('is a stereocenter when each ring has the same two different sides', () => {
    // (Eliel and Wilen, Stereochemistry of Organic Compounds, 1994, ch. 14: spiro ketals of this kind have two mirror forms)
    expect(spiro([8, 6], [8, 6])).toBe(true);
    // (spiro[4.4]nonane, 1-oxaspiro and 1,4-dioxaspiro: a mirror through one ring)
    expect(spiro([6, 6], [6, 6])).toBe(false);
    expect(spiro([8, 6], [6, 6])).toBe(false);
    expect(spiro([8, 8], [6, 6])).toBe(false);
  });
});
