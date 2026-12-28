// @vitest-environment jsdom

// Metal formulas typed with ligands that run together, and dimers, salts and counts that were read as another compound with nothing said.
// Oxidation numbers and ligands by IUPAC Red Book 2005 (IR-9.2, IR-10.2); each formula is the compound its text names.

import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { molfileToSave } from '../src/io/chem-formats';
import { atomWarnings } from '../src/chem/warnings';
import { countElectrons } from '../src/chem/electrons';
import { addNicknames, labelGraph, removeNickname } from '../src/chem/labels';
import { oneBondSmiles } from '../src/chem/expand';
import { Doc } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

interface Mol { get_smiles(): string; delete(): void }
let rdkit: { get_mol(s: string): Mol | null };
beforeAll(async () => { rdkit = await createRequire(import.meta.url)('@rdkit/rdkit')() as typeof rdkit; }, 30000);

function drawn(label: string, bonds = 0): { doc: Doc; id: number } {
  const doc = new Doc();
  let id = -1;
  doc.edit('Draw', () => {
    id = doc.addAtom(0, 0, 6, { label }).id;
    if (bonds) doc.addBond(doc.addAtom(-20, 0, 6).id, id);
  });
  return { doc, id };
}
/** What a label saves as; '' when the engine refuses it. */
function saved(label: string, bonds = 0): string {
  const { doc } = drawn(label, bonds), m = rdkit.get_mol(molfileToSave(doc, doc.atoms.keys()).molblock);
  const s = m?.get_smiles() ?? '';
  m?.delete();
  return s;
}
const warned = (label: string, bonds = 0): string => { const { doc, id } = drawn(label, bonds); return atomWarnings(doc, doc.atoms.get(id)!).join(' '); };
const counted = (label: string): string => { const { doc, id } = drawn(label), c = countElectrons(doc, id)[0]; return `${c.electrons} ${c.oxidation}`; };
/** Both labels save the same structure, and neither is said to be wrong. */
const same = (label: string, as: string, bonds = 0): void => {
  expect(saved(as, bonds), as).not.toBe('');
  expect([label, saved(label, bonds), warned(label, bonds)]).toEqual([label, saved(as, bonds), '']);
};

describe('an alkoxide or thiolate of an open R', () => {
  it.each([['ClTiOR3', 'TiCl(OR)3'], ['PdSR2', 'Pd(SR)2'], ['PdSAr2', 'Pd(SAr)2'], ['AuSR', 'Au(SR)'], ['BOR3', 'B(OR)3'], ['SiOR4', 'Si(OR)4'], ['GeOR4', 'Ge(OR)4'], ['BSR3', 'B(SR)3'], ['MeTiOR3', 'TiMe(OR)3'], ['ClSiOR3', 'Si(OR)3Cl'], ['Cp2TiSR2', 'TiCp2(SR)2']])('%s is %s', (label, as) => same(label, as));
  it.each([['BOR2', 'B(OR)2'], ['SiOR3', 'Si(OR)3']])('%s on a carbon is %s', (label, as) => same(label, as, 1));
  it('keeps the number of an R where the metal has no place for more', () => {
    for (const [label, groups] of [['NaSR2', 1], ['KSR2', 1], ['ClMgOR2', 1], ['ClZnOR2', 1], ['Cl2AlOR2', 1], ['Cl3TiOR2', 1], ['Bu3SnOR2', 1]] as const) expect([label, labelGraph(label, 0)!.atoms.filter((a) => a.dummy).length, warned(label)]).toEqual([label, groups, '']);
  });
  it('keeps the number of an R¹ or Ar¹', () => { for (const label of ['NaSR1', 'AuSR1', 'ClMgSR1', 'NaSAr1']) expect(labelGraph(label, 0)!.atoms.filter((a) => a.dummy).map((a) => a.generic), label).toEqual([label.slice(label.indexOf('S') + 1)]); });
  it.each([['Pt(PPh3)2SR2', 'Pt(PPh3)2(SR)2'], ['Pd(THF)2SR2', 'Pd(THF)2(SR)2'], ['Cu(THF)SR2', 'Cu(THF)(SR)2'], ['Pd(OAc)SR', 'Pd(OAc)(SR)']])('%s, with a neutral ligand or an acetate, is %s', (label, as) => same(label, as));
  it('is not read where the metal has too few places, PdClSR2', () => { for (const label of ['PdClSR2', 'Pd(OAc)SR2', 'Pd(OH)SR2', 'MeAlOR2Cl', 'ClAlOR2Cl']) expect(warned(label), label).toContain("can't be read"); });
  it('is not guessed on phosphorus, which may be an oxide', () => {
    for (const [label, bonds] of [['POR3', 0], ['POR2', 1]] as const) expect(warned(label, bonds), label).toContain("can't be read");
  });
});

describe('the count of a ligand run into the charge', () => {
  it.each([['CrOH263+', 'Cr(OH2)6³⁺', '15 3'], ['CuOH242+', 'Cu(OH2)4²⁺', '17 2'], ['CrOH23+', 'Cr(OH2)³⁺', '5 3'], ['CoNH363+', 'Co(NH3)6³⁺', '18 3'], ['NiNH362+', 'Ni(NH3)6²⁺', '20 2'], ['AgNH32+', 'Ag(NH3)2⁺', '14 1'],
    ['CuMeCN4+', 'Cu(MeCN)4⁺', '18 1'], ['CuMeCN42+', 'Cu(MeCN)4²⁺', '17 2'], ['AgMeCN2+', 'Ag(MeCN)2⁺', '14 1'], ['AuPPh32+', 'Au(PPh3)2⁺', '14 1'], ['CrOH26³⁺', 'Cr(OH2)6³⁺', '15 3'], ['CrOH2³⁺', 'Cr(OH2)³⁺', '5 3'], ['LiOH24+', 'Li(OH2)4⁺', '8 1']])('%s is %s', (label, as, count) => {
    same(label, as);
    expect(counted(label)).toBe(count);
  });
  it.each([['CuPPh32⁺', 'Cu(PPh3)2⁺', '14 1'], ['CuNH32⁺', 'Cu(NH3)2⁺', '14 1'], ['AuOH2³⁺', 'Au(OH2)³⁺', '10 3'], ['AgOH2²⁺', 'Ag(OH2)²⁺', '11 2']])('%s, its charge raised, is %s', (label, as, count) => {
    same(label, as);
    expect(counted(label)).toBe(count);
  });
  it('is not guessed for copper, which has both ions', () => { for (const label of ['CuNH32+', 'CuPPh32+', 'CuMeCN2+', 'CuPF6(MeCN)4+', 'ClPdPPh32+']) expect(warned(label), label).toContain("can't be read"); });
  it('leaves two hydroxides on a metal that can have them, Zr(OH)2²⁺', () => {
    for (const label of ['ZrOH22+', 'TiOH22+', 'SnOH22+', 'UOH22+']) expect(saved(label), label).toMatch(/^\[OH\]\[[A-Z][a-z]?\+2\]\[OH\]$/);
  });
  // no source needed: the SMILES is the formula [PtMe(CN)3]2− written out, one methyl and three cyanides on platinum
  it('leaves the methyl and cyanides of a metalate, [PtMe(CN)3]2−', () => { expect(saved('PtMeCN32-')).toBe('[CH3][Pt-2]([C]#N)([C]#N)[C]#N'); });
  it.each([['PdPPh32Cl2', 'Pd(PPh3)2Cl2'], ['PdPPh34', 'Pd(PPh3)4'], ['RuCl2PPh33', 'RuCl2(PPh3)3'], ['PdCl2MeCN2', 'PdCl2(MeCN)2'], ['PdMeCN2Cl2', 'Pd(MeCN)2Cl2'], ['PdPPh32MeCN2', 'Pd(PPh3)2(MeCN)2'], ['CuMeCN4PF6', 'Cu(MeCN)4PF6'], ['PtNH32Cl2', 'Pt(NH3)2Cl2'], ['CoNH36Cl3', 'Co(NH3)6Cl3']])('%s is %s', (label, as) => same(label, as));
});

describe('an alkene or dihydrogen with its isotopes or fluorines written', () => {
  it.each([['Pt(PPh3)2(CD2=CD2)', 'Pt(PPh3)2(C2D4)'], ['Pt(PPh3)2(CF2=CF2)', 'Pt(PPh3)2(C2F4)']])('%s is %s', (label, as) => same(label, as));
  it('is not read short of a hydrogen', () => {
    for (const label of ['Pt(PPh3)2(CH2=CHD)', 'Pt(PPh3)2(CH2=CHMe)', 'Pt(PPh3)2(CHF=CF2)', 'Pt(C2H3D)Cl2', 'Pt(CH2=CHCH3)Cl2', 'Pt(CH2=CHC6H5)Cl2', '(PPh3)2Pt(CH2=CHMe)', 'Pt(PPh3)2(PhCH=CH2)', 'Cp2Ti(CH2=CMe2)', 'Pt(PPh3)2(CH3CH=CH2)', 'Pt(PPh3)2(C6H5CH=CH2)']) expect(warned(label), label).toContain("can't be read");
    // (a vinyl, and an alkene with no hydrogen to lose, are read as before)
    for (const label of ['PtCl(CH=CH2)(PPh3)2', 'PtCl(CH=CHPh)(PPh3)2', 'Pt(PPh3)2(CF2=CHF)', 'Pt(PPh3)2(CCl2=CCl2)']) expect([label, warned(label), saved(label) !== '']).toEqual([label, '', true]);
  });
  it('keeps both atoms of HD and D2', () => {
    // no source needed: W(H2)(CO)3(PCy3)2 with one or two of its hydrogens deuterium
    for (const [ligand, deuterium] of [['HD', 1], ['D2', 2]] as const) {
      const label = `W(${ligand})(CO)3(PCy3)2`, g = labelGraph(label, 0)!, light = g.atoms.filter((a) => a.z === 1);
      expect([light.length, light.filter((a) => a.iso === 2).length, warned(label), counted(label)], label).toEqual([2, deuterium, '', counted('W(H2)(CO)3(PCy3)2')]);
    }
  });
});

describe('the anion of four nitriles on copper(I) or silver(I)', () => {
  // G. J. Kubas, Inorg. Synth. 1979, 19, 90: [Cu(MeCN)4]PF6, the anion not on the copper
  it.each([['CuPF6(MeCN)4', 'Cu(MeCN)4PF6'], ['CuBF4(MeCN)4', 'Cu(MeCN)4BF4'], ['CuOTf(MeCN)4', '[Cu(MeCN)4]OTf'], ['Cu(ClO4)(MeCN)4', 'Cu(MeCN)4ClO4'], ['AgBF4(MeCN)4', 'Ag(MeCN)4BF4'], ['PdBF42(MeCN)4', 'Pd(MeCN)4(BF4)2'], ['Pd(MeCN)4BF42', 'Pd(MeCN)4(BF4)2']])('%s is %s', (label, as) => {
    same(label, as);
    expect(saved(label)).toMatch(/\[(?:Cu|Ag)\+\]|\[Pd\+2\]/);
  });
  it('is beside a metal\'s halides too', () => {
    for (const x of ['BF4', 'PF6']) { expect(saved(`PdCl2${x}-`)).toBe(saved(`PdCl2(${x})-`)); expect(saved(`PdPPh3Cl${x}-`)).toBe(saved(`Pd(PPh3)Cl(${x})-`)); }
  });
});

describe('a phosphorus with a sulfur or an aryl written last', () => {
  it.each([['PPh2SMe', 'P(SMe)Ph2'], ['Ph2PSMe', 'P(SMe)Ph2'], ['PMe2SMe', 'P(SMe)Me2'], ['PPh2SPh', 'P(SPh)Ph2'], ['AuCl(PPh2SMe)', 'AuCl(P(SMe)Ph2)'], ['ClAuPtBu2(o-Tol)', 'AuCl(P(tBu)2(o-Tol))'], ['AuCl(PtBu2(o-Tol))', 'AuCl(P(tBu)2(o-Tol))'], ['PPh2SiPr', 'P(S(iPr))Ph2'], ['PPh2SnBu', 'P(S(nBu))Ph2'], ['AuCl(PPh2SiPr)', 'AuCl(P(S(iPr))Ph2)']])('%s is %s', (label, as) => same(label, as));
});

describe('two metals that share four carboxylates', () => {
  // F. A. Cotton, C. A. Murillo and R. A. Walton, Multiple Bonds between Metal Atoms, 3rd ed., Springer, 2005: each metal is held by four oxygens
  it.each(['Rh2(OAc)4', 'Mo2(OAc)4', 'Cu2(OAc)4', 'Rh2(O2CCF3)4', 'Rh2(OAc)4(H2O)2', 'Rh2(esp)2', 'Rh2OAc4', '(OAc)4Rh2', '(OAc)4Rh2(H2O)2', 'Rh2(OAc)4·2H2O', '[Cu2(OAc)4]', 'Rh₂(OAc)₄'])('%s has four oxygens on each', (label) => {
    const { doc } = drawn(label), lines = molfileToSave(doc, doc.atoms.keys()).molblock.split('\n');
    const atoms = lines.map((l) => /^M {2}V30 (\d+) ([A-Z][a-z]?) -?\d/.exec(l)).filter((m) => !!m), z = new Map(atoms.map((m) => [m[1], m[2]]));
    const bonds = lines.map((l) => /^M {2}V30 \d+ (\d) (\d+) (\d+)/.exec(l)).filter((m) => !!m);
    const metals = [...z].filter(([, s]) => /^(?:Rh|Mo|Cu)$/.test(s)).map(([k]) => k), water = label.includes('(H2O)2') ? 1 : 0;
    expect(metals.map((k) => ['1', '9'].map((type) => bonds.filter((b) => b[1] === type && ((b[2] === k && z.get(b[3]) === 'O') || (b[3] === k && z.get(b[2]) === 'O'))).length))).toEqual([[2, 2 + water], [2, 2 + water]]);
    expect(warned(label)).toBe('');
    // (rhodium's and molybdenum's are bonded to each other; copper's are not)
    expect(bonds.filter((b) => metals.includes(b[2]) && metals.includes(b[3])).length).toBe(label.includes('Cu') ? 0 : 1);
  });
  it('with a ligand or halide at one end, too', () => { for (const label of ['Rh2(OAc)4(H2O)', 'Ru2(OAc)4Cl']) expect(saved(label), label).toMatch(/=\[O\]->\[R[hu]\]/); });
  it('is not read past the most atoms a label has, or through a nickname of a half with no metal', () => {
    expect(warned('Rh2(O2CC600H1201)4')).toContain("can't be read");
    addNicknames({ 'Rh(OAc)2': 'CCO' });
    try { expect(() => labelGraph('Rh2(OAc)4', 0)).not.toThrow(); } finally { removeNickname('Rh(OAc)2'); }
  });
});

describe('a metal with more bonds than any neutral compound of it', () => {
  // N. N. Greenwood and A. Earnshaw, Chemistry of the Elements, 2nd ed., 1997: the halides of each metal
  it.each(['MgCl3', 'CaCl3', 'CuCl4', 'AuCl4', 'NiCl4', 'AlCl4', 'GaCl4', 'PtCl6', 'Cu(Cl)4', 'Cl4Pd', 'CuCl₄'])('%s is said to need its charge', (label) => { expect(warned(label)).toContain('more halides than any neutral compound of the metal'); });
  it.each(['Ag(Cl)4', 'Pd(Cl)2Et2OH', 'PdCl₂Et₂OH', 'AlMe3OCH3'])('%s is over its highest state', (label) => { expect(warned(label)).toContain('higher oxidation state'); });
  it('says nothing of the neutral halides, or an ion with its charge', () => {
    for (const label of ['MgCl2', 'AlCl3', 'TiCl4', 'WCl6', 'PtCl4', 'NbCl5', 'CuCl2', 'AuCl3', 'FeCl3', 'CuCl42-', 'AlCl4-', 'K2PdCl4', 'Me2AlCl2', 'AlMe3(THF)']) expect([label, warned(label)]).toEqual([label, '']);
  });
  it('leaves a thiocyanate of potassium with two charges unread', () => { for (const label of ['KSCN2+', 'KSCN2⁺']) expect(warned(label), label).toContain("can't be read"); });
});

describe('an alkali metal\'s salt with the metal last, or before the ring', () => {
  it.each([['PtCl3(CH2CH2)K', 'KPtCl3(C2H4)', '16 2'], ['PtCl3C2H4K', 'KPtCl3(C2H4)', '16 2'], ['PtCl3(C2H4)K', 'KPtCl3(C2H4)', '16 2'], ['KPtCl3C2H4', 'KPtCl3(C2H4)', '16 2'], ['PtCl3(CH2=CH2)K', 'KPtCl3(C2H4)', '16 2'], ['PtCl3(cod)K', 'KPtCl3(cod)', '18 2'],
    ['CpFe(CO)2Na', 'NaFeCp(CO)2', '18 0'], ['Co(CO)4Na·THF', 'NaCo(CO)4·THF', '18 -1'], ['NaCpFe(CO)2', 'NaFeCp(CO)2', '18 0'], ['Na(Cp)Fe(CO)2', 'NaFeCp(CO)2', '18 0'], ['Mn(CO)5Na', 'NaMn(CO)5', '18 -1'], ['Co(CO)4K', 'KCo(CO)4', '18 -1'], ['Fe(CO)4Na2', 'Na2Fe(CO)4', '18 -2']])('%s is %s', (label, as, count) => {
    same(label, as);
    expect(saved(label)).toMatch(/\[(?:K|Na)\+\]/);
    expect(counted(label)).toBe(count);
  });
  it('keeps its carbonyls on the metal with a solvate', () => { expect(saved('NaCo(CO)4·THF')).toMatch(/\[Co-\]\(<-\[C-\]/); });
});

describe('an ammine or aqua complex with more halides than it has places for', () => {
  // C. E. Housecroft and A. G. Sharpe, Inorganic Chemistry, 5th ed., 2018, chs. 7 and 20 to 22: six places on these metals, four on platinum(II) and palladium(II)
  it.each([['Co(NH3)6Cl3', '[Co(NH3)6]Cl3', 3], ['CoNH36Cl3', '[Co(NH3)6]Cl3', 3], ['CoCl3(NH3)6', '[Co(NH3)6]Cl3', 3], ['Co(NH3)5Cl3', '[Co(NH3)5Cl]Cl2', 2], ['Co(NH3)4Cl3', '[Co(NH3)4Cl2]Cl', 1], ['Co(en)3Cl3', '[Co(en)3]Cl3', 3], ['Co(en)2Cl3', '[Co(en)2Cl2]Cl', 1],
    ['Cr(H2O)6Cl3', '[Cr(H2O)6]Cl3', 3], ['Ni(NH3)6Cl2', '[Ni(NH3)6]Cl2', 2], ['Ru(bpy)3Cl2', '[Ru(bpy)3]Cl2', 2], ['Fe(phen)3Cl2', '[Fe(phen)3]Cl2', 2], ['Ru(terpy)2Cl2', '[Ru(terpy)2]Cl2', 2], ['Pt(NH3)4Cl2', '[Pt(NH3)4]Cl2', 2], ['Pt(NH3)6Cl4', '[Pt(NH3)6]Cl4', 4]] as const)('%s is %s', (label, as, ions) => {
    same(label, as);
    expect(saved(label).split('.').filter((x) => x === '[Cl-]').length).toBe(ions);
  });
  it('has nitrates and bromides beside it too, and water of a hydrate', () => {
    expect(saved('Co(NH3)6(NO3)3').split('.').filter((x) => /^O=\[N\+\]/.test(x)).length).toBe(3);
    expect(saved('Co(NH3)6Br3').split('.').filter((x) => x === '[Br-]').length).toBe(3);
    expect(saved('Co(NH3)6Cl3·H2O').split('.').filter((x) => x === '[Cl-]' || x === 'O').length).toBe(4);
  });
  it('is drawn out so by Expand Label', () => { const { doc, id } = drawn('Co(NH3)6Cl3'); expect(oneBondSmiles(doc, doc.atoms.get(id)!)).toMatch(/^\[Co\+3\].*\.\[Cl-\]\.\[Cl-\]\.\[Cl-\]$/); });
  it('keeps the halides that the metal has places for', () => {
    for (const label of ['Co(NH3)3Cl3', 'Ru(bpy)2Cl2', 'Pt(NH3)2Cl2', 'CoCl2(py)4', 'RuCl2(PPh3)3', 'Cp2TiCl2', 'WCl6(py)2', 'Cu(NH3)4Cl2']) expect([label, /\[(?:Cl|Br)-\]/.test(saved(label))]).toEqual([label, false]);
  });
});
