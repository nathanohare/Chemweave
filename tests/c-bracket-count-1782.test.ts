// The electron count of a metal complex typed as one label in square brackets (coordinators issue 1782):
// neutral, with the alkali metal before it, with its charge or its counterions after it, and with solvent
// after a raised dot. d-counts, charges and totals follow Miessler, Fischer and Tarr, Inorganic Chemistry,
// 5th ed. (Pearson, 2014), section 13.3 (Table 13.1, pp. 480 to 486: CO, PR3, nitriles and NH3 give two
// electrons, a halide one from a neutral atom), and the salts are those of Housecroft and Sharpe, Inorganic
// Chemistry, 5th ed., 2018, chapters 21 and 22: Pt(II) in K2[PtCl4], Pt(IV) in K2[PtCl6], Fe(II) in
// K4[Fe(CN)6], Fe(III) in K3[Fe(CN)6], Au(III) in Na[AuCl4], Co(III) in [Co(NH3)6]Cl3.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { countElectrons, genericMetalNotes } from '../src/chem/electrons';

const alone = (label: string, charge = 0) => {
  const doc = new Doc();
  const id = doc.edit('Draw', () => doc.addAtom(0, 0, 6, { label, charge }).id);
  return { doc, id };
};
const count = (label: string, charge = 0) => { const { doc, id } = alone(label, charge); return countElectrons(doc, id)[0]; };
/** Metal, oxidation state, dⁿ, electrons and the complex's charge. */
const read = (label: string, charge = 0) => { const c = count(label, charge); return [c.symbol, c.oxidation, c.dn, c.electrons, c.charge]; };
type Row = readonly [label: string, metal: string, ox: number, dn: number, electrons: number, charge: number];
const all = (rows: readonly Row[]) => { for (const [label, ...want] of rows) expect(read(label), label).toEqual(want); };

describe('a neutral complex in square brackets', () => {
  it('is counted with its ligands', () => {
    all([['[Fe(CO)5]', 'Fe', 0, 8, 18, 0], ['[Ni(CO)4]', 'Ni', 0, 10, 18, 0], ['[Mo(CO)6]', 'Mo', 0, 6, 18, 0], ['[W(CO)5(MeCN)]', 'W', 0, 6, 18, 0],
      ['[Pd(PPh3)4]', 'Pd', 0, 10, 18, 0], ['[PdCl2(PPh3)2]', 'Pd', 2, 8, 16, 0], ['[Pt(NH3)2Cl2]', 'Pt', 2, 8, 16, 0], ['[IrCl(CO)(PPh3)2]', 'Ir', 1, 8, 16, 0]]);
    expect(count('[Fe(CO)5]').notes).toEqual([]);
  });
  it('of a metal alone, or two of it, still says its ligands are not read', () => {
    for (const label of ['[Pd]', '[Pd]Cl', '[RhCl(COD)]2', '[Cu2(MeCN)8](BF4)2', '[Pt(NH3)4][PtCl4]']) expect(count(label).notes.join(' '), label).toContain('isn\'t read for its ligands');
    // (and an unread anion's potassium is not counted in its place)
    for (const label of ['K2[Pd2Cl6]', 'K2Cr2O7']) expect(count(label), label).toBeUndefined();
  });
  it('of a generic metal M says why it is not counted', () => {
    const { doc, id } = alone('[MCl2(PPh3)2]');
    expect(countElectrons(doc, id)).toEqual([]);
    expect(genericMetalNotes(doc, [id])[0]).toContain('names no one metal');
  });
});

describe('a complex anion after its alkali metal', () => {
  it('is counted, not the alkali metal', () => {
    all([['K2[PtCl4]', 'Pt', 2, 8, 16, -2], ['K2[PtCl6]', 'Pt', 4, 6, 18, -2], ['K4[Fe(CN)6]', 'Fe', 2, 6, 18, -4], ['K3[Fe(CN)6]', 'Fe', 3, 5, 17, -3],
      ['Na[AuCl4]', 'Au', 3, 8, 16, -1], ['Na2[PdCl4]', 'Pd', 2, 8, 16, -2], ['Na[Mn(CO)5]', 'Mn', -1, 8, 18, -1]]);
    expect(count('K2[PtCl4]').notes).toEqual(['K is counted as a counterion, not as a ligand.']);
  });
  it('is counted without its brackets too', () => {
    all([['K2PtCl4', 'Pt', 2, 8, 16, -2], ['K4Fe(CN)6', 'Fe', 2, 6, 18, -4], ['NaCo(CO)4', 'Co', -1, 10, 18, -1]]);
    // permanganate is Mn(VII) (Housecroft and Sharpe, chapter 21)
    expect(read('KMnO4').slice(0, 3)).toEqual(['Mn', 7, 0]);
    // (amides and phosphides of lithium, and salts with no d-block metal, have no complex in them)
    for (const [label, metal] of [['LiNiPr2', 'Li'], ['LiPtBu2', 'Li'], ['K2CO3', 'K'], ['NaBH4', 'Na'], ['NaCl', 'Na'], ['BaTiO3', 'Ba'], ['LiCoO2', 'Li']]) expect(count(label).symbol, label).toBe(metal);
  });
});

describe('a complex ion with its charge or counterions', () => {
  it('has the charge written on it, whatever is written after', () => {
    all([['[Cu(MeCN)4]+', 'Cu', 1, 10, 18, 1], ['[Fe(CN)6]4−', 'Fe', 2, 6, 18, -4], ['[PtCl4]−−', 'Pt', 2, 8, 16, -2],
      ['[Cu(MeCN)4]+PF6−', 'Cu', 1, 10, 18, 1], ['[Pd(MeCN)4]2+(BF4−)2', 'Pd', 2, 8, 16, 2], ['[Ru(bpy)3]2+ 2PF6−', 'Ru', 2, 6, 18, 2], ['[Fe(H2O)6]2+SO42−', 'Fe', 2, 6, 18, 2]]);
  });
  it('takes a charge set on the atom first', () => {
    expect(read('[Co(NH3)6]', 3)).toEqual(['Co', 3, 6, 18, 3]);
    expect(count('[Co(NH3)6]Cl3', 2).charge).toBe(2);
  });
  it('shares its counterions out between two of it', () => {
    all([['[Co(NH3)6]2(SO4)3', 'Co', 3, 6, 18, 3], ['[Cu(MeCN)4]2SO4', 'Cu', 1, 10, 18, 1]]);
    // (an odd share is no whole charge, and two of an ion with a halide on it may be a dimer)
    for (const label of ['[Co(NH3)6]2Cl3', '[Rh(COD)Cl]2(BF4)2']) expect(count(label).notes.join(' '), label).toContain('isn\'t read');
  });
  it('knows more weakly bound anions', () => {
    for (const x of ['B(C6F5)4', 'BAr4', '(BAr4)', 'BArF24', 'HSO4', '[B(C6F5)4]']) expect(read(`[Cu(MeCN)4]${x}`), x).toEqual(['Cu', 1, 10, 18, 1]);
    for (const x of ['B(C6F5)4', 'BAr4']) expect(read(`Cu(MeCN)4${x}`), x).toEqual(['Cu', 1, 10, 18, 1]);
  });
  it('has three iodides in I3, and one triiodide where the metal is in no such state', () => {
    // hexaamminecobalt(III) iodide; bis(cyclopentadienyl)iron(III) triiodide (Housecroft and Sharpe, chapters 21 and 24)
    all([['[Co(NH3)6]I3', 'Co', 3, 6, 18, 3], ['[FeCp2]I3', 'Fe', 3, 5, 17, 1], ['[Cu(bpy)2]I3', 'Cu', 1, 10, 18, 1]]);
    expect(count('[Cu(bpy)2](I3)').notes[0]).toContain('I₃ is counted as a counterion');
    // (a carbonyl, diene or phosphine cation is no metal(III): Mn(I), Rh(I) and Au(I), Miessler, chapter 13)
    all([['[Mn(CO)6]I3', 'Mn', 1, 6, 18, 1], ['[Rh(COD)2]I3', 'Rh', 1, 8, 16, 1], ['[Au(PPh3)2]I3', 'Au', 1, 10, 14, 1]]);
    expect(count('[Co(NH3)6]I3').notes).toContain('I₃ is read as three iodides. Type it as (I3) for one triiodide.');
  });
});

describe('solvent of crystallization after a raised dot', () => {
  it('is left out of the count, with a note', () => {
    all([['[Ru(bpy)3]Cl2·6H2O', 'Ru', 2, 6, 18, 2], ['[Cu(NH3)4]SO4·H2O', 'Cu', 2, 9, 17, 2], ['[Cu(MeCN)4]PF6·CH2Cl2', 'Cu', 1, 10, 18, 1], ['K4[Fe(CN)6]·3H2O', 'Fe', 2, 6, 18, -4]]);
    expect(count('[Ru(bpy)3]Cl2·6H2O').notes).toContain('H₂O after the dot is left out of the count.');
    // (and the charge written before it still counts; without brackets where the ligands are plain)
    all([['[Fe(CN)6]4−·3H2O', 'Fe', 2, 6, 18, -4], ['[Co(NH3)6]3+·6H2O', 'Co', 3, 6, 18, 3], ['K2PtCl4·2H2O', 'Pt', 2, 8, 16, -2], ['Ru(bpy)3Cl2·6 H2O', 'Ru', 2, 6, 18, 2]]);
    expect(count('CuSO4·5H2O').notes.join(' ')).toContain('isn\'t read');
    // (an anion with no charge to it after the dot isn't solvent)
    for (const label of ['[Cu(MeCN)4]·BF4', '[FeCp2]·I3', '[Ru(bpy)3]·Cl2']) expect(count(label).notes.join(' '), label).toContain('isn\'t read');
  });
});

describe('anions written after a metal whose places are taken', () => {
  it('are counterions with no brackets too', () => {
    // tetraammineplatinum(II) and tris(bipyridine)ruthenium(II) chloride (Housecroft and Sharpe, chapter 22)
    all([['Co(NH3)6Cl3', 'Co', 3, 6, 18, 3], ['Ru(bpy)3Cl2', 'Ru', 2, 6, 18, 2], ['Pt(NH3)4Cl2', 'Pt', 2, 8, 16, 2], ['Fe(H2O)6(ClO4)2', 'Fe', 2, 6, 18, 2]]);
  });
  it('stay ligands where a charge is given', () => {
    // tetraamminedichloroplatinum(IV), [Pt(NH3)4Cl2]2+: d6, 18 electrons (Housecroft and Sharpe, chapter 22)
    for (const c of [read('Pt(NH3)4Cl22+'), read('Pt(NH3)4Cl2', 2), read('[Pt(NH3)4Cl2]2+'), read('[Pt(NH3)4Cl2]Cl2')]) expect(c).toEqual(['Pt', 4, 6, 18, 2]);
  });
  it('stay ligands where there is a place for them', () => {
    // (a seven-coordinate tantalum(I) carbonyl halide keeps its 18 electrons: 5 + 12 + 1)
    expect(read('TaCl(CO)3(PMe3)3')).toEqual(['Ta', 1, 4, 18, 0]);
    for (const [label, x] of [['PdCl2(PPh3)2', 2], ['Pt(NH3)2Cl2', 2], ['RhCl(PPh3)3', 1], ['CrCl3(THF)3', 3], ['RuCl2(PPh3)3', 2], ['Pt(NH3)4Cl2Br2', 4]] as const) expect(count(label).x, label).toBe(x);
  });
});

describe('a ligand the text does not settle', () => {
  it('reads NO as one nitrosyl, as nitroprusside is written: 18 electrons', () => {
    // sodium nitroprusside, Na2[Fe(CN)5NO]·2H2O (Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., 2014, chapter 13)
    for (const label of ['[Fe(CN)5NO]2−', 'Na2[Fe(CN)5NO]·2H2O']) expect(count(label).electrons, label).toBe(18);
  });
  it('an oxide beside hydroxides is an oxide: potassium osmate is Os(VI)', () => {
    // Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., 1997, chapter 25
    expect(read('K2[OsO2(OH)4]').slice(0, 3)).toEqual(['Os', 6, 2]);
  });
});
