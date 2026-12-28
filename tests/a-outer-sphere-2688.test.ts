// @vitest-environment jsdom

// Ammine, aqua and polypyridyl complexes typed with no square brackets: which halides are saved on the metal, and which as ions beside it.
// C. E. Housecroft and A. G. Sharpe, Inorganic Chemistry, 5th ed., 2018, chs. 7 and 20 to 22: six places round these metals, four round platinum(II) and
// palladium(II); each formula is the complex its text names (IUPAC Red Book 2005, IR-9.2.3).

import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { molfileToSave } from '../src/io/chem-formats';
import { atomWarnings } from '../src/chem/warnings';
import { countElectrons } from '../src/chem/electrons';
import { oneBondSmiles } from '../src/chem/expand';
import { Doc } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

interface Mol { get_smiles(): string; delete(): void }
let rdkit: { get_mol(s: string): Mol | null };
beforeAll(async () => { rdkit = await createRequire(import.meta.url)('@rdkit/rdkit')() as typeof rdkit; }, 30000);

function drawn(label: string): { doc: Doc; id: number } {
  const doc = new Doc();
  let id = -1;
  doc.edit('Draw', () => { id = doc.addAtom(0, 0, 6, { label }).id; });
  return { doc, id };
}
const canonical = (text: string): string => { const m = rdkit.get_mol(text), s = m?.get_smiles() ?? ''; m?.delete(); return s; };
const saved = (label: string): string => { const { doc } = drawn(label); return canonical(molfileToSave(doc, doc.atoms.keys()).molblock); };
const expanded = (label: string): string => { const { doc, id } = drawn(label); return oneBondSmiles(doc, doc.atoms.get(id)!) ?? ''; };
const warned = (label: string): string => { const { doc, id } = drawn(label); return atomWarnings(doc, doc.atoms.get(id)!).join(' '); };
/** Its electrons, oxidation state and ions beside it, by Electron Count. */
const counted = (label: string): string => { const { doc, id } = drawn(label), c = countElectrons(doc, id)[0]; return `${c.electrons} ${c.oxidation}`; };
const ions = (smiles: string): number => smiles.split('.').filter((x) => /^\[(?:Cl|Br|I)-\]$/.test(x)).length;

describe('halides that the metal has no place for', () => {
  it.each([['Co(NH3)6Cl3', '[Co(NH3)6]Cl3', 3], ['CoNH36Cl3', '[Co(NH3)6]Cl3', 3], ['Co(NH3)5Cl3', '[Co(NH3)5Cl]Cl2', 2], ['Co(NH3)4Cl3', '[Co(NH3)4Cl2]Cl', 1], ['cis-Co(NH3)4Cl3', '[Co(NH3)4Cl2]Cl', 1], ['Co(en)3Cl3', '[Co(en)3]Cl3', 3], ['Co(en)2Cl3', '[Co(en)2Cl2]Cl', 1],
    ['Cr(H2O)6Cl3', '[Cr(H2O)6]Cl3', 3], ['Cr(H2O)4Cl3', '[Cr(H2O)4Cl2]Cl', 1], ['Ni(NH3)6Cl2', '[Ni(NH3)6]Cl2', 2], ['Ni(en)3Cl2', '[Ni(en)3]Cl2', 2], ['Ru(bpy)3Cl2', '[Ru(bpy)3]Cl2', 2], ['Fe(phen)3Cl2', '[Fe(phen)3]Cl2', 2], ['Ru(terpy)2Cl2', '[Ru(terpy)2]Cl2', 2],
    ['Pt(NH3)4Cl2', '[Pt(NH3)4]Cl2', 2], ['Pt(NH3)6Cl4', '[Pt(NH3)6]Cl4', 4], ['Pt(NH3)3Cl4', '[Pt(NH3)3Cl3]Cl', 1], ['Co(NH3)6Br3', '[Co(NH3)6]Br3', 3], ['Co(terpy)2I3', '[Co(terpy)2]I3', 3], ['Co(NH3)6I3', '[Co(NH3)6]I3', 3], ['Mg(H2O)6Cl2', '[Mg(H2O)6]Cl2', 2],
    ['Co(NH3)6(Cl)3', '[Co(NH3)6]Cl3', 3], ['Ru(bpy)2(dppz)Cl2', '[Ru(bpy)2(dppz)]Cl2', 2], ['Ru(dmbpy)3Cl2', '[Ru(dmbpy)3]Cl2', 2], ['Co(dien)2Cl3', '[Co(dien)2]Cl3', 3], ['Co(DMSO)6Cl3', '[Co(DMSO)6]Cl3', 3], ['Co(NH3)5(NO2)Cl2', '[Co(NH3)5(NO2)]Cl2', 2], ['Co(en)2(NCS)Cl2', '[Co(en)2(NCS)Cl]Cl', 1], ['Co(NH3)5(N3)Cl2', '[Co(NH3)5(N3)]Cl2', 2],
    ['CoCl(NH3)5Cl2', '[Co(NH3)5Cl]Cl2', 2], ['CoCl2(NH3)4Cl', '[Co(NH3)4Cl2]Cl', 1], ['Pt(terpy)Cl2', '[Pt(terpy)Cl]Cl', 1], ['Pt(NH3)3Cl2', '[Pt(NH3)3Cl]Cl', 1], ['Ti(H2O)4Cl3', '[Ti(H2O)4Cl2]Cl', 1], ['V(H2O)4Cl3', '[V(H2O)4Cl2]Cl', 1], ['Ga(H2O)6Cl3', '[Ga(H2O)6]Cl3', 3], ['Ru(bpy)2(CO)Cl2', '[Ru(bpy)2(CO)Cl]Cl', 1], ['Co(terpyridine)2I3', '[Co(tpy)2]I3', 3], ['Co(NH3)(NH3)(NH3)(NH3)(NH3)(NH3)ClClCl', '[Co(NH3)6]Cl3', 3]] as const)('of %s are ions beside it, %s', (label, as, n) => {
    expect(saved(as)).not.toBe('');
    expect([saved(label), ions(saved(label)), counted(label), warned(label)]).toEqual([saved(as), n, counted(as), '']);
    expect(ions(expanded(label))).toBe(n);
  });
  it('nitrates too, and with a hydrate\'s water', () => {
    expect(saved('Co(NH3)6(NO3)3').split('.').filter((x) => /^O=\[N\+\]/.test(x)).length).toBe(3);
    expect(ions(saved('Co(NH3)6Cl3·H2O'))).toBe(3);
  });
  it.each([['Fe(phen)3SO4', /S\(=O\)|\[O-\]S/, 1], ['Ni(H2O)6SO4', /S\(=O\)|\[O-\]S/, 1], ['Co(NH3)6(ClO4)3', /^[^[]*\[O-\]|\[O-\]\[?Cl/, 3], ['Co(NH3)5Cl(NO3)2', /^O=\[N\+\]/, 2], ['Co(NH3)6SO4(NO3)', /S\(=O\)|\[O-\]S|^O=\[N/, 2], ['Co(NH3)6F3', /^\[F-\]$/, 3], ['Co(NH3)6ClBr2', /^\[(?:Cl|Br)-\]$/, 3]] as const)('%s has its anions beside it', (label, ion, n) => {
    const parts = saved(label).split('.');
    expect([parts.length, parts.filter((x) => ion.test(x)).length, warned(label)]).toEqual([n + 1, n, '']);
  });
  // octahedral d6 cobalt(III) and ruthenium(II) with six pairs have 18 electrons, square planar d8 platinum(II) 16 (Housecroft and Sharpe, chs. 20 to 22 and 24)
  it.each([['Co(NH3)6Cl3', '18 3'], ['Co(NH3)5Cl3', '18 3'], ['Co(NH3)5(NO2)Cl2', '18 3'], ['Ru(bpy)3Cl2', '18 2'], ['Fe(phen)3SO4', '18 2'], ['Pt(NH3)4Cl2', '16 2'], ['Pt(terpy)Cl2', '16 2'], ['Co(terpy)2I3', '18 3'], ['[Co(terpy)2]I3', '18 3'], ['[Co(terpyridine)2]I3', '18 3'], ['[Pt(terpy)Cl]I3', '16 2'], ['[Pt(NH3)5Cl]I3', '18 4']])('%s has %s electrons and state', (label, count) => { expect(counted(label)).toBe(count); });
});

describe('halides that stay on the metal', () => {
  it.each(['RuCl2(PPh3)3', 'CoCl2(py)4', 'WCl6(py)2', 'TaCl(CO)3(py)3', 'Co(NH3)3Cl3', 'Ru(bpy)2Cl2', 'Pt(NH3)2Cl2', 'Cu(NH3)4Cl2'])('of %s, with nothing said', (label) => {
    expect([ions(saved(label)), warned(label)]).toEqual([0, '']);
  });
  it.each(['[TaCl(CO)3(py)3]', '[GdCl3(H2O)6]', '[WI2(CO)3(MeCN)3]', '[Co(NH3)6Cl3]', '[cis-Co(NH3)4Cl3]', '[trans-Co(en)2Cl3]·H2O', '[Co(NH3)6Cl3·H2O]'])('of %s, whose brackets say so', (label) => {
    expect(ions(saved(label))).toBe(0);
    expect(ions(expanded(label))).toBe(0);
  });
  it.each(['CoCl3(NH3)6', 'CoCl2(H2O)6', 'PtCl2(NH3)4', 'Pt(NH3)4Cl2Br2', 'CoI2(terpy)2I', 'WI2(CO)3(MeCN)3', 'NbCl3(CO)3(py)3', 'Co(NH3)7Cl3', 'Cu(bpy)2I3', 'CoCl2(H2O)6·2H2O', 'Co(NH3)6(OH)3', 'PtCl2(terpy)', 'Cu(NH3)5Cl2', 'cis-Pt(NH3)4Cl2', 'Pt(NH3)5Cl2', 'Co(NH3)6Cl3·CoCl2(H2O)6'])('of %s, which is said to need its brackets', (label) => {
    // (the ones of a part that says it are ions still)
    expect(ions(saved(label))).toBe(label.startsWith('Co(NH3)6Cl3·') ? 3 : 0);
    expect(warned(label)).toContain('Put square brackets around the complex, as in [Co(NH₃)₆]Cl₃');
    expect(saved(label)).not.toMatch(/\[I-\]\[?I/);
  });
  it('keeps the warning of a state the metal hasn\'t got, and reads no count of 0', () => {
    expect(warned('Zn(NH3)6Cl3')).toContain('higher oxidation state');
    expect(ions(saved('Co(NH3)6Cl0Br3'))).toBe(0);
  });
  it('leaves Co(I) unread, which may be cobalt(I), and an amount of 0', () => {
    for (const label of ['Co(I)(NH3)5Cl2', 'CoCl2(H2O)6·0H2O']) expect([ions(saved(label)), warned(label)]).toEqual([0, expect.stringContaining('can\'t be read as chemistry')]);
  });
  it('reads I3 beside platinum(II) and palladium(II) as one triiodide', () => {
    for (const label of ['[Pt(terpy)Cl]I3', '[Pd(terpy)Cl]I3', '[Pt(NH3)3Cl]I3']) expect(saved(label)).toMatch(/I\[I-\]I/);
    expect(ions(saved('[Pt(NH3)5Cl]I3'))).toBe(3);
  });
  it('draws the ions out with a hydrate\'s water', () => { expect(ions(expanded('Co(NH3)6Cl3·H2O'))).toBe(3); });
});

// [Co(NH3)5(SO4)]Br and [Co(NH3)5(CO3)]+ hold their anion by one oxygen, [Co(NH3)4(CO3)]+ by two (Housecroft and Sharpe, chs. 7 and 21)
describe('a sulfate or carbonate with one place left for it', () => {
  it.each([['[Co(NH3)5(SO4)]Cl', 1], ['Co(SO4)(NH3)5Cl', 1], ['[Co(NH3)5(CO3)]Cl', 1], ['[Co(en)2(NH3)(SO4)]Cl', 1], ['Ni(H2O)5(SO4)', 1], ['[Co(NH3)4(CO3)]Cl', 2], ['[Co(en)2(SO4)]Cl', 2], ['Ni(H2O)4(SO4)', 2]] as const)('of %s is bonded by %i of its oxygens', (label, n) => {
    const all = saved(label);
    expect([all.includes('[O-]') ? 1 : 2, warned(label)]).toEqual([n, '']);
    const net = [...all.matchAll(/([+-])(\d?)\]/g)].reduce((t, m) => t + (m[1] === '+' ? 1 : -1) * Number(m[2] || 1), 0);
    expect(net).toBe(0);
  });
  it('and is drawn out so', () => { expect(expanded('Ni(H2O)5(SO4)')).toContain('[O-]'); expect(expanded('[Co(NH3)5(SO4)]+')).toContain('[O-]'); });
});
