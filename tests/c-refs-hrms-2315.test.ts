// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { ionMz, parseAdduct } from '../src/chem/hrms';
import { parseAdduct as readSiAdduct } from '../src/si/chem';
import * as I from '../src/si/si-import';
import { assignStructures } from '../src/si/si-import-structures';
import { cdxmlMolfile, loadCdxmlReader } from '../src/si/ms-read';
import { headerField, parseValues } from '../src/si/ms-parse';
import { cdxmlToCdx } from '../src/io/cdx';
import * as cites from '../src/document/live-cites';
import { delatex, surname } from '../src/document/references';
import { parsePmids } from '../src/library/online';
import { ReferencesDialog, type RefHolder } from '../src/ui/references-dialog';

/** The ion's formula and the adduct read from an HRMS line. */
const ion = (after: string): [string, string | undefined] => { const [v, , f] = I.parseHrms(`HRMS (ESI) m/z: calcd ${after}, found 100.0000`); return [f, v.adduct as string | undefined]; };

describe('Adducts', () => {
  // Li-7 7.0160034 u, Ca-40 39.9625909 u, H-1 1.0078250 u, O-16 15.9949146 u, F-19 18.9984032 u, electron 0.0005486 u: NIST,
  // Atomic Weights and Isotopic Compositions, and CODATA; caffeine, C8H10N4O2, 194.0803756 u from them.
  const M = 194.0803756, ELECTRON = 0.00054858;
  it('a mass number typed below the line is the isotope', () => {
    expect(ionMz(M, '[M+₇Li]+')).toBeCloseTo(M + 7.0160034 - ELECTRON, 4);
    expect(parseAdduct('[M+₇Li]+').label).toBe('[M+⁷Li]+');
    expect(readSiAdduct('[M+₇Li]+').delta).toEqual(readSiAdduct('[M+⁷Li]+').delta);
    expect(readSiAdduct('[M+₇Li]+').label).toBe('[M+⁷Li]+');
    // (how many, not a mass number: two H, three Li, and the counts of a group)
    expect(() => parseAdduct('[M+₃Li-2H]+')).toThrow(/adduct/);
    expect(readSiAdduct('[M+₂H]2+').delta).toEqual(readSiAdduct('[M+2H]2+').delta);
    expect(readSiAdduct('[M+NH₄]+').delta).toEqual(readSiAdduct('[M+NH4]+').delta);
    for (const [low, line] of [['[M+₆H]6+', '[M+6H]6+'], ['[M+₆H₂O+H]+', '[M+6H2O+H]+'], ['[M+₁₀NH₄]10+', '[M+10NH4]10+'], ['[M+₁₆NH₄]16+', '[M+16NH4]16+'], ['[M+₁₈Na]18+', '[M+18Na]18+'], ['[M+₁₆OAc]16-', '[M+16OAc]16-']]) expect(readSiAdduct(low).delta, low).toEqual(readSiAdduct(line).delta);
    // (with more than one space after the sign too)
    expect(readSiAdduct('[M+  ₇Li]+').delta).toEqual(readSiAdduct('[M+⁷Li]+').delta);
    expect(parseAdduct('[M+  ₇Li]+').label).toBe('[M+⁷Li]+');
  });
  it('calcium, zinc, magnesium and H3O bring their charge', () => {
    // (Ca, Zn and Mg are 2+ and hydronium 1+: IUPAC Red Book 2005, tables III and IX)
    expect(['M+Ca', 'M-H+Ca', 'M-H+Zn', 'M+Mg', 'M+H3O'].map((a) => parseAdduct(a).label)).toEqual(['[M+Ca]2+', '[M-H+Ca]+', '[M-H+Zn]+', '[M+Mg]2+', '[M+H3O]+']);
    // (so a trifluoroacetate that takes one up has lost the acid, C2HF3O2, not its anion)
    expect(readSiAdduct('[M-TFA+Ca]2+').delta).toEqual(readSiAdduct('[M-C2HF3O2+Ca]2+').delta);
    expect(ionMz(M, '[M-TFA+Ca]2+')).toBeCloseTo((M - (2 * 12 + 1.007825 + 3 * 18.9984032 + 2 * 15.9949146) + 39.9625909 - 2 * ELECTRON) / 2, 4);
    // (Be-9 9.0121831 u, Sr-88 87.9056125 u, Ba-138 137.9052470 u, Tl-205 204.9744278 u: NIST, as above)
    for (const [a, mass, z] of [['M+Be', 9.0121831, 2], ['M+Sr', 87.9056125, 2], ['M+Ba', 137.905247, 2], ['M+Tl', 204.9744278, 1]] as const) expect(ionMz(M, a), a).toBeCloseTo((M + mass - z * ELECTRON) / z, 4);
  });
});

describe('HRMS lines in Import SI', () => {
  // (no source needed: the formulas are the lines' own, counted by hand)
  /** What Import SI stores of an HRMS line. */
  const stored = (line: string) => { const into = I.newCompound('1', 'Example'); I.parseData(line, into); return into.values.hrms as { adduct?: string; formula?: string } | undefined; };
  it('an ion in braces is M itself, and what stands after a dimer is no charge', () => {
    // (tris(2,2′-bipyridine)ruthenium(2+), C30H24N6Ru: three C10H8N2, NIST Chemistry WebBook, 2,2'-bipyridine)
    for (const s of ['{Ru(C10H8N2)3}2+', '[{Ru(C10H8N2)3}]2+', '[Ru(C10H8N2)3]2+']) expect(stored(`HRMS (ESI) m/z: calcd for ${s} 285.0547; found 285.0550.`), s).toMatchObject({ adduct: '[M]2+', formula: 'C30H24N6Ru²⁺' });
    expect(['[{Rh(cod)Cl}2−Cl]+', '[{Rh(cod)Cl}2+H]+'].map((s) => ion(`for ${s} 457.0`)[0])).toEqual(['', '']);
  });
  it('a natural peak named after the adduct is still the natural compound', () => {
    // (4-bromoaniline, C6H6BrN: NIST Chemistry WebBook)
    for (const s of ['[M+H]+ C6H7[81Br]N', 'C6H7[81Br]N [M+H]+', '[M+H]+ C₆H₇[81Br]N⁺']) expect(stored(`HRMS (ESI) m/z: calcd for ${s} 173.9736; found 173.9739.`)?.formula, s).toBe('C6H6BrN');
  });
  it('groups with a prefix, a hapticity or braces are counted', () => {
    // (ferrocene is C10H10Fe, tolyl C7H7 of toluene C7H8, and 2,2'-bipyridine C10H8N2: NIST Chemistry WebBook)
    expect(ion('for Fe(η5-C5H5)2+ 186.0126')[0]).toBe('FeC10H10+');
    expect(ion('for C10H12(p-Tol)+ 223.1481')[0]).toBe('C10H12C7H7+');
    expect(ion('for C22H28(t-Bu)+ 349.2895')[0]).toBe('C22H28C4H9+');
    expect([ion('for {Ru(bpy)3}2+ 285.0547')[0], ion('for [{Ru(bpy)3}]2+ 285.0547')[0]]).toEqual(['RuC30H24N6²+', 'RuC30H24N6²+']);
    // (and such a complex with no brackets round the whole is M itself, not a compound that took up H+)
    expect(stored('HRMS (ESI) m/z: calcd for Fe(η5-C5H5)2+ 186.0126; found 186.0129.')).toMatchObject({ adduct: '[M]+', formula: 'C10H10Fe+' });
    expect(stored('HRMS (ESI) m/z: calcd for (η5-C5H5)2Fe+ 186.0126; found 186.0129.')).toMatchObject({ adduct: '[M]+', formula: 'C10H10Fe+' });
    expect(stored('HRMS (ESI) m/z: calcd for [M]+ Fe(η5-C5H5)2+ 186.0126; found 186.0129.')?.formula).toMatch(/^C10H10Fe/);
    // (with groups in groups: bis(trimethylphosphine)palladium, two C3H9P of NIST's trimethylphosphine)
    expect(stored('HRMS (ESI) m/z: calcd for Pd(P(CH3)3)2+ 257.9918; found 257.9920.')).toMatchObject({ adduct: '[M]+', formula: 'C6H18P2Pd+' });
    expect(stored('HRMS (ESI) m/z: calcd for C16H33N(CH3)3+ 284.3312; found 284.3315.')?.adduct).toBe('[M+H]+');
    // (a dimer's lowered 2 is how many, not the charge)
    expect(ion('for {Rh(COD)Cl}₂⁺ 491.9')[0]).toBe(ion('for [{Rh(COD)Cl}₂]⁺ 491.9')[0]);
    expect(ion('for {Rh(COD)Cl}₂2+ 245.9')[0]).toBe(ion('for [{Rh(COD)Cl}₂]2+ 245.9')[0]);
    // (with a group that isn't known no formula is read, not only the part before it)
    expect([ion('for C10H12(Unknown)+ 200.1000')[0], ion('for C6H5(13CH3)+ 93.0654')[0], ion('for C10H12(unknown)+ 200.1')[0], ion('for C10H12(t-bu)+ 189.1638')[0], ion('for C10H12(Unknown)N2+ 200.1')[0]]).toEqual(['', '', '', '', '']);
    expect(ion('for C10H13NO2(M+H)+ 180.1019')[0]).toMatch(/^C10H13NO2/);
    expect(ion('for C10H12(79Br)N2+ 239.0178')[0]).toBe('');
    // (an oxidation state or a method is no group)
    expect(ion('for C20H16ClN4Ru(II)+ 449.0')[0]).toMatch(/^C20H16ClN4Ru/);
    expect(ion('for C12H16NO2(ESI)+ 206.1176')[0]).toMatch(/^C12H16NO2/);
  });
  it('a radical ion written with a period or an en dash is M itself', () => {
    // (naphthalene, C10H8: NIST Chemistry WebBook)
    expect([ion('for C10H8.+ 128.0621'), ion('for C10H8.− 128.0631'), ion('for C10H8•– 128.0631')]).toEqual([['C10H8+', '[M]+•'], ['C10H8−', '[M]−•'], ['C10H8−', '[M]−•']]);
    expect([ion('for C10H8.– 128.0631'), ion('for C10H8.- 128.0631')]).toEqual([['C10H8−', '[M]−•'], ['C10H8−', '[M]−•']]);
    // (a period that ends a sentence is none)
    expect(ion('for C10H8. Found')[1]).toBeUndefined();
  });
  it('the formula is read after "exact mass" and after the adduct', () => {
    // (no source needed: the formula of the line itself)
    for (const s of ['exact mass for C10H12NO2+ 178.0863', 'for [M+H]+ C10H12NO2+ 178.0863', 'for [M+H]+ (C10H12NO2+) 178.0863', 'for M+H C10H12NO2+ 178.0863', 'for [M+H]⁺: C10H12NO2+ 178.0863', 'for (M+H)+ C10H12NO2+ 178.0863', 'for M+Li C10H12NO2+ 178.0863', 'for exact mass C10H12NO2+ 178.0863', 'for the exact mass of C10H12NO2+ 178.0863']) expect(ion(s)[0], s).toBe('C10H12NO2+');
    expect(ion('for [M]+ FeC10H10+ 186.0126')[0]).toBe('FeC10H10+');
    expect(ion('for [M+H]+ C[13C]H5O2+ 62.0317')[0]).toBe('C[13C]H5O2+');
    expect(ion('for [M+H]+ found (ESI) 178.0863')[0]).toBe('');
    // (with no formula there, none)
    expect(ion('for [M+H]+ 178.0863')).toEqual(['', '[M+H]+']);
  });
});

describe('a bond of a higher order than quadruple', () => {
  // (ChemDraw CDXML, bond Order 5 and 6; a quintuple bond between two metals: Science 2005, 310, 844)
  const cdxml = (order: number) => '<?xml version="1.0"?><CDXML><page id="1">'
    + `<fragment id="2" BoundingBox="10 10 38 10"><n id="3" p="10 10" Element="24"/><n id="4" p="24 10" Element="24"/><b id="5" B="3" E="4" Order="${order}"/></fragment>`
    + '<t id="9" p="20 40" BoundingBox="18 32 30 42"><s font="3" size="10">3a</s></t></page></CDXML>';
  it('is said when Import SI reads it as a single one', async () => {
    await loadCdxmlReader();
    const said = async (order: number) => {
      const plan = I.analyse([]);
      plan.objects = [{ kind: 'chemdraw', prog: 'ChemDraw.Document.6.0', name: '', picture: null, picture_name: '', group: 0, width_in: null, cdx: cdxmlToCdx(cdxml(order)) }];
      plan.compounds = [I.newCompound('3a', 'Chromium')];
      plan.own_objects = [[]];
      await assignStructures(plan, { facts: async (ms) => ms.map(() => null), molfileOf: cdxmlMolfile });
      return /single bonds|comes in as a single/i.test(plan.warnings.join(' '));
    };
    expect([await said(5), await said(6), await said(4), await said(3)]).toEqual([true, true, true, false]);
  });
});

describe('Manuscript Check', () => {
  it('reads a dr written "d. r."', () => {
    // (no source needed: made-up ratios)
    for (const s of ['90:10 d. r.', 'd. r. 90:10', 'd. r. = 90:10', '85% yield, 90:10 d. r.', '90:10 d.r.', 'dr. = 90:10', '(85%, dr. 90:10)', 'dr. 90:10, 97:3 er', '12:30 d. r. 90:10', '12:30 dr. 90:10']) expect(parseValues(s).dr, s).toBe('90:10');
    expect(headerField('d. r.')).toBe(headerField('d.r.'));
  });
});

describe('Names in references', () => {
  it('initials with a hyphen after a family name are not taken for it', () => {
    expect(['Smith J-P', 'Xu J-P', 'Smith-Jones J-P', 'J-P Smith', 'Smith J-P.', 'Smith J.-P'].map(surname)).toEqual(['Smith', 'Xu', 'Smith-Jones', 'Smith', 'Smith', 'Smith']);
    expect(['Smith J–P', 'Smith J-P-A'].map(surname)).toEqual(['Smith', 'Smith']);
  });
  it('a person with d’, das or van ’t in the name goes to EndNote as a person', () => {
    const { ref } = cites.fromEndNote('<EndNote><Cite><record><contributors><authors><author>Example Chemicals,</author></authors></contributors><titles><title>T</title></titles></record></Cite></EndNote>')!.items[0];
    for (const name of ['Jane d’Example', 'Jane das Example', 'Jane van ’t Example', 'Jane dei Example', 'Jane Van Der Example']) expect(cites.endNoteRecord({ ...ref, authors: [name] }), name).toContain(`<author>${name}</author>`);
    for (const name of ['Institut de Example', 'Équipe de Example', 'Grupo do Example', 'Example Society']) expect(cites.endNoteRecord({ ...ref, authors: [name] }), name).toContain(`<author>${name},</author>`);
    // (a particle the group's name had as well)
    const { ref: das } = cites.fromEndNote('<EndNote><Cite><record><contributors><authors><author>Rede das Amostras,</author></authors></contributors><titles><title>T</title></titles></record></Cite></EndNote>')!.items[0];
    expect(cites.endNoteRecord({ ...das, authors: ['Jane das Example'] })).toContain('<author>Jane das Example</author>');
  });
});

describe('BibTeX', () => {
  it('raises a charge in a font inside a box, and in \\ensuremath', () => {
    for (const s of ['Ca$^\\mbox{\\mathrm{2+}}$', 'Ca$^\\rm{2+}$', 'Ca$^\\mathbb{2+}$', 'Ca$^\\ensuremath{2+}$', 'Ca$^{\\mbox{\\mathrm{2+}}}$', 'Ca\\ensuremath{^{2+}}', 'Ca\\ensuremath{^{\\mathrm{2+}}}']) expect(delatex(s), s).toBe('Ca²⁺');
    expect([delatex('CO\\ensuremath{_2}'), delatex('\\ensuremath{\\alpha}-amino'), delatex('$x$ at \\$5, \\ensuremath{\\beta}')]).toEqual(['CO2', 'α-amino', 'x at $5, β']);
    // (several side by side, beside math, or beside a price)
    expect(['\\ensuremath{\\Delta}\\ensuremath{\\Delta}G', '\\ensuremath{\\Delta}$\\Delta$G', 'H\\ensuremath{_2}\\ensuremath{^{18}}O', '\\ensuremath{\\beta }2-Agonists', 'Price $5 and \\ensuremath{x}'].map(delatex)).toEqual(['ΔΔG', 'ΔΔG', 'H2¹⁸O', 'β2-Agonists', 'Price $5 and x']);
    // (between two prices, and beside \(…\))
    expect(['\\$5 Ca\\ensuremath{^{2+}} \\$10', '$5 Ca\\ensuremath{^{2+}} $10', 'Ca\\(^\\ensuremath{2+}\\)'].map(delatex)).toEqual(['$5 Ca²⁺ $10', '$5 Ca²⁺ $10', 'Ca²⁺']);
  });
});

describe('PubMed IDs in a list', () => {
  it('numbered [1], 1.) or #1 are read without those numbers', () => {
    // (no source needed: made-up IDs)
    for (const s of ['[1] 123\n[2] 456', '1.) 123\n2.) 456', '#1 123\n#2 456']) expect(parsePmids(s), s).toEqual(['123', '456']);
    expect(parsePmids('[1] 31234567\n[2] 31234568')).toEqual(['31234567', '31234568']);
    // (a number before a year and pages is no list)
    for (const s of ['[12] 2019 141 1234', '#12 2019', '[1] 2019, 141, 1234', '[10] 19', '[5] 1234\n[9] 4567']) expect(parsePmids(s), s).toEqual([]);
    expect(parsePmids('#1 J Am Chem Soc 2020')).toEqual([]);
  });
  it('can be pasted on lines of their own in Add by PubMed ID, which says when it finds none', async () => {
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
    const said: string[] = [], asked: string[][] = [];
    const holder = { key: '1', name: 'Document 1', refs: () => [], setRefs: () => undefined } as unknown as RefHolder;
    const w = new ReferencesDialog({ holders: () => [holder], current: () => '1', flash: (m: string) => { said.push(m); }, pickFile: async () => null, pubmed: async (ids: string[]) => { asked.push(ids); throw new Error('offline'); } });
    for (const text of ['[1] 123\n[2] 456', 'no number here']) {
      const done = Object.assign(w as unknown as { group: string; addByPubmed(): Promise<void> }, { group: '1' }).addByPubmed();
      const box = [...document.querySelectorAll<HTMLTextAreaElement>('dialog textarea')].pop()!;
      box.value = text;
      box.form!.requestSubmit();
      await done;
    }
    expect(asked).toEqual([['123', '456']]);
    expect(said.pop()).toContain('No PubMed ID was found');
  });
});
