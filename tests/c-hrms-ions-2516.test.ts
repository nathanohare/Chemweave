// @vitest-environment jsdom
//
// HRMS lines, ratios and bond orders in Import SI (coordinators #2516). The formulas are the lines' own, counted by hand.
import { describe, expect, it } from 'vitest';
import * as I from '../src/si/si-import';
import * as cites from '../src/document/live-cites';
import { ELECTRON, ionMz, parseAdduct } from '../src/chem/hrms';
import { assignStructures } from '../src/si/si-import-structures';
import { cdxmlMolfile, loadCdxmlReader, readCdxml } from '../src/si/ms-read';
import { surname } from '../src/document/references';
import { parseValues } from '../src/si/ms-parse';
import { cdxmlToCdx } from '../src/io/cdx';

/** What Import SI stores of an HRMS line. */
const stored = (ion: string) => { const into = I.newCompound('1', 'Example'); I.parseData(`HRMS (ESI) m/z: calcd for ${ion}; found 100.0000.`, into); return into.values.hrms as { adduct?: string; formula?: string } | undefined; };
const formula = (line: string) => I.parseHrms(`HRMS (ESI) m/z: calcd ${line}`)[2];

describe('a metal complex printed as an ion', () => {
  // (ferrocene C10H10Fe, ferrocyanide C6FeN6 and trimethylphosphine C3H9P: NIST Chemistry WebBook)
  it('is M itself in round brackets too', () => {
    expect(stored('(Fe(CN)6)4− 52.9875')).toMatchObject({ adduct: '[M]4−', formula: 'C6FeN6⁴⁻' });
    expect(stored('(Fe(η5-C5H5)2)+ 186.0126')).toMatchObject({ adduct: '[M]+', formula: 'C10H10Fe+' });
    expect(stored('(Pd(P(CH3)3)2)+ 257.9918')).toMatchObject({ adduct: '[M]+', formula: 'C6H18P2Pd+' });
    // (after another word that begins with "calc")
    const into = I.newCompound('1', 'Example');
    I.parseData('HRMS (ESI) exact mass calculation, calcd for (C5H5)2Fe+ 186.0126, found 186.0128.', into);
    expect(into.values.hrms).toMatchObject({ adduct: '[M]+', formula: 'C10H10Fe+' });
    // (an organic ion in brackets is as before)
    expect(stored('(C10H12N)+ 146.0964')?.adduct).toBe('[M+H]+');
    // (and a quaternary ammonium ion, four groups on its nitrogen, is M itself)
    expect(stored('C16H33N(CH3)3+ 284.3312')?.adduct).toBe('[M]+');
  });
  it('is M itself with groups in groups of any depth', () => {
    // (tris(ethyl) phosphite C6H15O3P written out; 1,1′-di-tert-butylferrocene, C18H26Fe)
    expect(stored('Pd(P(OCH2(CH3))3)2+ 438.0547')).toMatchObject({ adduct: '[M]+', formula: 'C12H30O6P2Pd+' });
    expect(stored('Fe(C5H4(C(CH3)3))2+ 298.1378')).toMatchObject({ adduct: '[M]+', formula: 'C18H26Fe+' });
  });
  it('is read with a hapticity before a ligand that has brackets of its own', () => {
    expect(stored('(η5-C5H4(C(CH3)3))2Fe+ 298.1378')).toMatchObject({ adduct: '[M]+', formula: 'C18H26Fe+' });
    expect(stored('(η5-C5H5)Fe(η5-C5H4(C(CH3)3))+ 242.0752')).toMatchObject({ adduct: '[M]+', formula: 'C14H18Fe+' });
  });
});

describe('an HRMS formula', () => {
  it('that starts with a group in brackets is read after the adduct', () => {
    // (triphenylphosphine C18H15P: NIST Chemistry WebBook)
    expect(formula('for [M+H]+ (Ph)3PH+ 263.0984')).toBe('C18H15PH+');
    expect(formula('for [M+H]+ (p-Tol)2OH+ 199.1117')).toBe('C14H14OH+');
    // (the method after the adduct is none)
    expect(I.parseHrms('HRMS m/z: calcd for [M+H]+ (ESI) 178.0863')[2]).toBe('');
  });
  it('is not read in part where a group in it is not known', () => {
    for (const s of ['C10H12(Unknown)N+', 'C10H12(Unknown) 2+', 'C10H12(Unknown)•+', 'C10H12(t-bu)•+']) expect(formula(`for ${s} 200.1000`), s).toBe('');
    expect(formula('for C10H12NO2(ESI)+ 178.0863')).toMatch(/^C10H12NO2/);
  });
});

describe('a mass number typed below the line in an adduct', () => {
  it('is raised by Import SI', () => {
    expect(stored('[M+₇Li]+ 100.0000')?.adduct).toBe('[M+⁷Li]+');
    // (with a dash of the sentence after it, and of two molecules)
    expect(I.adductIn('[M+⁷Li] –')).toBe('[M+⁷Li]+');
    expect(stored('[2 M+₇Li]+ 100.0000')?.adduct).toBe('[2M+⁷Li]+');
    expect(stored('[M+2H₂O+H]+ 100.0000')?.adduct).toBe('[M+2H2O+H]+');
    expect(stored('[M+NH₄]+ 100.0000')?.adduct).toBe('[M+NH4]+');
  });
  it('leaves the formula of an ion printed without it', () => {
    // (benzyl acrylate, C10H10O2, plus lithium-7, 7.0160 (NIST), less an electron: 162.0681 + 7.0160 − 0.0005)
    expect(stored('[M+₇Li]+ C10H10LiO2+ 169.0835')).toMatchObject({ formula: 'C10H10O2' });
    expect(stored('[M+⁷Li]+ C10H10LiO2+ 169.0835')).toMatchObject({ formula: 'C10H10O2' });
  });
  it('is raised for beryllium', () => {
    // (beryllium-9, 9.0121831 u: IUPAC, Atomic masses 2020)
    expect(parseAdduct('[M+₉Be]2+').label).toBe('[M+⁹Be]2+');
    expect(ionMz(100, '[M+₉Be]2+')).toBeCloseTo((100 + 9.0121831 - 2 * ELECTRON) / 2, 4);
  });
});

describe('a diastereomeric ratio', () => {
  const dr = (line: string) => { const into = I.newCompound('1', 'Example'); I.parseData(line, into); return into.values.dr; };
  it('is read after D. R. and dr. in capitals or with a point', () => {
    expect(parseValues('12:30 D. R. 90:10')).toMatchObject({ dr: '90:10' });
    expect(parseValues('12:30 DR. 90:10')).toMatchObject({ dr: '90:10' });
    expect(JSON.stringify([dr('dr. 90:10'), dr('dr. = 90:10'), dr('dr 90:10')])).toBe(JSON.stringify([dr('dr 90:10'), dr('dr 90:10'), dr('dr 90:10')]));
    expect(JSON.stringify(dr('dr 90:10'))).toContain('90:10');
    expect(dr('DR. 90:10')).toEqual(dr('dr 90:10'));
  });
  it('is the one before a point that ends the sentence, not a ratio of the next', () => {
    for (const next of ['5:1 mixture of rotamers.', '3:1 hexanes/EtOAc.']) {
      expect(JSON.stringify(dr(`97:3 er, 90:10 dr. ${next}`)), next).toContain('90:10');
      expect(parseValues(`90:10 dr. ${next}`), next).toMatchObject({ dr: '90:10' });
      expect(parseValues(`>20:1 D. R. ${next}`), next).toMatchObject({ dr: '>20:1' });
    }
    expect(parseValues('er 97:3 dr. 90:10')).toMatchObject({ dr: '90:10' });
    // (a ratio that doesn't add up to 100, and "d. r." with its spaces)
    for (const [ratio, label] of [['3:2', 'dr.'], ['83.3:16.6', 'dr.'], ['90:10', 'd. r.'], ['3:2', 'd. r.']]) {
      const next = '5:1 mixture of rotamers.';
      expect(parseValues(`${ratio} ${label} ${next}`), ratio + label).toMatchObject({ dr: ratio });
      expect(JSON.stringify(dr(`97:3 er, ${ratio} ${label} ${next}`)), ratio + label).toContain(ratio);
    }
  });
});

it('an institution’s name in another language is a group’s, cited whole', () => {
  for (const name of ['Institut d’Example', 'Laboratoire d’Example', 'L’Institut Example', 'Università di Example']) expect(surname(name)).toBe(name);
  expect([surname('Jane d’Example'), surname('Jane L’Example')]).toEqual(['d’Example', 'L’Example']);
});
it('an institution’s name with d’ in it goes to EndNote as a group', () => {
  const { ref } = cites.fromEndNote('<EndNote><Cite><record><contributors><authors><author>Example Chemicals,</author></authors></contributors><titles><title>T</title></titles></record></Cite></EndNote>')!.items[0];
  for (const name of ['Laboratoire d’Example', "Institut d'Example"]) expect(cites.endNoteRecord({ ...ref, authors: [name] }), name).toContain(`<author>${name},</author>`);
  expect(cites.endNoteRecord({ ...ref, authors: ['Jane d’Example'] })).toContain('<author>Jane d’Example</author>');
});

it('a quintuple bond is said to come in as a single one once', async () => {
  // (ChemDraw CDXML, bond Order 5)
  const cdxml = (order: number) => '<?xml version="1.0"?><CDXML><page id="1">'
    + `<fragment id="2" BoundingBox="10 10 38 10"><n id="3" p="10 10" Element="24"/><n id="4" p="24 10" Element="24"/><b id="5" B="3" E="4" Order="${order}"/></fragment>`
    + '<t id="9" p="20 40" BoundingBox="18 32 30 42"><s font="3" size="10">3a</s></t></page></CDXML>';
  await loadCdxmlReader();
  const said = async (order: number) => {
    const plan = I.analyse([]);
    plan.objects = [{ kind: 'chemdraw', prog: 'ChemDraw.Document.6.0', name: '', picture: null, picture_name: '', group: 0, width_in: null, cdx: cdxmlToCdx(cdxml(order)) }];
    plan.compounds = [I.newCompound('3a', 'Chromium')];
    plan.own_objects = [[]];
    await assignStructures(plan, { facts: async (ms) => ms.map(() => null), molfileOf: cdxmlMolfile });
    return plan.warnings.filter((w) => /single/.test(w)).length;
  };
  expect([await said(5), await said(4), await said(2.5), await said(2)]).toEqual([1, 1, 1, 0]);
});

describe('a neutral complex printed with a proton', () => {
  it('is [M+H]+', () => {
    // (tris(2-phenylpyridinato)iridium(III), C33H24IrN3: 655.1599 from C 12, H 1.007825, N 14.003074 and Ir 192.962926 (NIST, Atomic Weights and
    // Isotopic Compositions), and 1.0073 for a proton)
    for (const ion of ['Ir(ppy)3H+', '[Ir(ppy)3H]+', '(Ir(ppy)3H)+']) expect(stored(`${ion} 656.1672`), ion).toMatchObject({ adduct: '[M+H]+', formula: 'C33H24IrN3' });
    // (not a metallocene's hydride, zirconocene hydride C10H11Zr or rhenocene's C10H11Re, nor one a hydride by name)
    for (const ion of ['[Zr(Cp)2H]+ 221.0', '[Re(Cp)2H]+ 317.0', '[Zr(acac)3H]+ 388.0']) expect(stored(ion)?.adduct, ion).toBe('[M]+');
    // (whatever the compound is called)
    const into = I.newCompound('1', 'fac-Tris(2-phenylpyridinato)iridium(III)');
    I.parseData('HRMS (ESI) m/z: calcd for Ir(ppy)3H+ 656.1672, found 656.1670.', into);
    expect(into.values.hrms).toMatchObject({ adduct: '[M+H]+', formula: 'C33H24IrN3' });
    // (a hydride with neutral ligands, formylferrocene, and a complex that is a cation itself, stay M)
    for (const ion of ['[Ru(bpy)2(PPh3)H]+ 677.1408', '[Pt(PEt3)3H]+ 550.2455', '[Ru(CO)(bpy)2H]+ 443.0446', 'Fe(C5H5)(C5H4C(O)H)+ 214.0076']) expect(stored(ion)?.adduct, ion).toBe('[M]+');
    expect(stored('[Ru(C10H8N2)2(CO)H]+ 443.0446')?.adduct).toBe('[M]+');
    expect(stored('[Ir(ppy)3]+ 655.1594')?.adduct).toBe('[M]+');
  });
});

describe('a person named after a dr', () => {
  it('is not how it was measured', () => {
    // (no source needed: the words are the line's own)
    expect(I.parseDr('dr 90:10 (Dr. Lee)')).toEqual({ value: '90:10' });
    expect(I.parseDr('dr 90:10 (1H NMR)')).toMatchObject({ value: '90:10', method: '1H NMR' });
    expect(I.parseDr('dr 90:10 (DRIFTS)').method).toBe('DRIFTS');
  });
});

describe('a bond of order 5 or 6 in Manuscript Check', () => {
  it('is not told of as a quadruple one', async () => {
    await loadCdxmlReader();
    const drawn = (order: string) => `<CDXML><page id="1"><fragment id="2"><n id="3" p="100 100" Element="42" NumHydrogens="0"/><n id="4" p="114.4 100" Element="42" NumHydrogens="0"/><b id="5" B="3" E="4" Order="${order}"/></fragment></page></CDXML>`;
    for (const [order, said] of [['4', 'quadruple bonds were read as single bonds'], ['6', 'bonds of order 4 or higher were read as single bonds']]) {
      const src = await readCdxml('a.cdxml', new TextEncoder().encode(drawn(order)), async () => '[Mo][Mo]');
      expect(src.notes.join(' '), order).toContain(said);
    }
  });
});

it('a group’s name typed with no braces goes to EndNote as a group', () => {
  // (no source needed: made-up names)
  const { ref } = cites.fromEndNote('<EndNote><Cite><record><contributors><authors><author>Example Chemicals,</author></authors></contributors><titles><title>T</title></titles></record></Cite></EndNote>')!.items[0];
  const typed = (a: string) => cites.endNoteRecord({ id: 'typed', type: ref.type, title: 'T', authors: [a], journal: '', year: '', volume: '', issue: '', pages: '', doi: '', url: '', publisher: '' } as never);
  for (const name of ["Institut d'Example", 'Example Chemical Society']) expect(typed(name), name).toContain(`<author>${name},</author>`);
  expect(typed('LEE')).toContain('<author>LEE</author>');
  expect(typed('Jane Example')).toContain('<author>Jane Example</author>');
  expect(typed('Example, Jane')).toContain('<author>Example, Jane</author>');
});
