// @vitest-environment jsdom
// The Knowledge Base bugs of issue 1515. The vapor pressure, density and flash point texts are the
// public-domain records' own (HSDB, NIOSH, NOAA CAMEO, via PubChem), and what each should show is read
// off the text by hand; 1 kPa = 7.50062 mmHg (NIST SP 811, appendix B.8).
import { describe, it, expect } from 'vitest';
import { PHYSICAL_CONSTANTS, constantsRow, densityCell, tempCell, vpMmHg, type CompoundRecord } from '../src/kb/compounds';
import { explainPieces } from '../src/kb/glossary';
import { HAMMETT, joinedBy } from '../src/kb/hammett';
import { HAMMETT_TABLE, groupPicture } from '../src/kb/hammett-table';
import { prettyChem } from '../src/kb/pretty';
import { PKA_TABLE } from '../src/kb/property-tables';
import { SOLVENTS_TABLE } from '../src/kb/solvents';
import { findRows, parseUserTable, tableTsv, type Cell, type KbTable } from '../src/kb/tables';
import { importedPeaks } from '../src/chem/nmr/known-peaks';
import { defaultImpurityTable, impurityMatch } from '../src/si/nmr';
import { explained } from '../src/ui/knowledge-base';
import { readDensity, readFlashPoint, readPressureAt } from '../src/chem/bench';
import { benchValues } from '../src/ui/analysis-panel';

const blank: CompoundRecord = { name: 'x', cid: 0, formula: null, mw: null, smiles: null, vp: null, bp: null, mp: null, density: null, flash: null };
const vp = (text: string) => { const r = constantsRow({ ...blank, vp: { text, source: 'HSDB' } }); return [r.vp, r.vpAt]; };
const density = (text: string) => densityCell(text)!.value;
const flash = (text: string) => tempCell(text, 'flash')!.value;
const shiftOf = (heading: string) => parseUserTable(`Name,${heading}\nx,1.5`, 'Mine', 'mine')!.columns[1].shift ?? null;
const tips = (text: string) => explainPieces(text).filter((p) => p.tip).map((p) => p.text);

describe('issue 1515: impurity table', () => {
  // Organometallics 2010, 29, 2176, doi:10.1021/om100106e, Table 2, dichloromethane: 55.32 in CD3CN, 54.24 in CD2Cl2
  it('CH2Cl2 in CD3CN is at 55.32 ppm in carbon', () => {
    const t = defaultImpurityTable();
    expect(impurityMatch('CD3CN', '13C', 55.32, true, t)).toContain('CH₂Cl₂');
    expect(impurityMatch('CD3CN', '13C', 54.24, true, t)).toBe('');
  });
});

describe('issue 1515: vapor pressures', () => {
  it('a limit keeps its < or >, and more than 1 atm is a gas', () => {
    expect(vp('Vapor pressure: <0.01 kPa at 25 °C')).toEqual(['<0.075', 25]);
    expect(vp('LESS THAN 0.01 MM HG @ 20 °C')).toEqual(['<0.01', 20]);
    expect(vp('greater than 1 mmHg at 68 °F (NTP, 1992)')).toEqual(['>1', 20]);
    expect(vp('>1 atm')).toEqual(['gas', null]);
    expect(vp('1 atm')).toEqual(['760', null]);
    expect(PHYSICAL_CONSTANTS.columns.find((c) => c.key === 'vp')!.info).toContain('< or >');
  });
  it('the temperature is read past the same pressure in a second unit', () => {
    expect(vp('3.2 kPa (24 mm Hg) at 25 °C')).toEqual(['24', 25]);
    expect(vp('31 Pa /0.23 mm Hg/ at 20 °C')).toEqual(['0.23', 20]);
    expect(vp('Vapor pressure: 100 Pa (0.75 mm Hg) at -45 °C (extrapolated); 1 kPa (7.5 mm Hg) at -15 °C')).toEqual(['0.75', -45]);
    expect(vp('Vapor pressure = 5.3 nPa (4.0X10-8 mm Hg) @ 20 °C; 75 nPa (5.6X10-10 mm Hg) @ 25 °C')).toEqual(['4 × 10⁻⁸', 20]);
    // (each pressure with its own temperature: the first one's here is 110 °C, not the bracket's 25)
    expect(vp('1.7 mm Hg at 110 °C (2.74X10-4 mm Hg at 25 °C)')).toEqual(['1.7', 110]);
    expect(vp('At 20 °C: 2 kPa')).toEqual(['15', 20]);
  });
  it('an exponent that lost its raised digits is not read as the pressure', () => {
    expect(vp('10-7 mm Hg @ 25 °C')).toEqual(['1 × 10⁻⁷', 25]);
    expect(vp('10^-7 mm Hg @ 25 °C')).toEqual(['1 × 10⁻⁷', 25]);
    expect(vpMmHg('3.0X01-2 mm Hg at 25 °C')).toBeNull();
    expect(vpMmHg('0.71 - 0.85 mm Hg at 20 °C')).toBe(0.85); // a range is still read
  });
  it('the pressure of a unit conversion is passed over for the vapor pressure', () => {
    expect(vp('% in saturated air at 25 °C: 0.0026. 1 ppm = 7.29 mg/cu m; 1 mg/L = 137.2 ppm at 25 °C 760 mm Hg. VP: less than 0.01 mm Hg at 25 °C')).toEqual(['<0.01', 25]);
    expect(vpMmHg('1 mg/L = 137.2 ppm at 25 °C 760 mm Hg')).toBeNull();
  });
  it('a unit in square brackets is read, with its temperature', () => {
    expect(vp('118 [mm Hg] @20 °C')).toEqual(['118', 20]);
    expect(vp('10 [mm Hg] @24.3 °C')).toEqual(['10', 24]);
  });
  it('millibars are read', () => {
    expect(vpMmHg('2 mbar at 20 °C')).toBeCloseTo(1.500124, 5);
    expect(vp('4 mbar at 20 °C')).toEqual(['3', 20]);
  });
});

describe('issue 1515: flash points and densities', () => {
  it('the closed-cup flash point is taken when both are in one clause', () => {
    expect(flash('24.4 °C (Tag open cup), 17.8 °C (Tag closed cup)')).toBe(17.8);
    expect(flash('Solution: 225 °F (open cup), 132 °F (closed cup)')).toBe(55.6);
    expect(flash('110 °C (open cup) ... 118 °C (closed cup)')).toBe(118);
    expect(flash('Open cup: 38 °C, closed cup: 28 °C')).toBe(28);
    expect(flash('104 °F (40 °C) CLOSED CUP, 150 °F (66 °C) OPEN CUP')).toBe(40);
    expect(flash('404 °F (207 °F) (Closed cup)')).toBe(206.7); // the bracket is the same reading
  });
  it('a remark between slashes does not hide a density', () => {
    expect(density('Density: 1.77 /Sodium hypophosphite monohydrate/')).toBe(1.77);
    expect(density('1.33 at 22 °C /as per source/')).toBe(1.33);
    expect(density('Density: 0.7149 /1-Octene/; 0.7199 g/cu cm @ 20 °C /2-Octene (E)/')).toBe(0.7149);
    // (a unit after a slash is still one, and a gas's or a solution's density still isn't the compound's)
    for (const t of ['1.1377 /cu cm at 71 °C', '1.2 /L at 20/4 °C', '1.3 /gas/', '1.26 at 23 °C /TECHNICAL 47% WATER SOLUTION/']) expect(density(t)).toBeNull();
  });
  it('bulk and packed densities are left out', () => {
    for (const t of ['0.28 (bulk)', '0.43 (bulk at 20 °C)', 'Bulk density, loose: 0.358 g/cu cm; packed: 0.515 g/cu cm', '0.543 g/ml tapped bulk density']) expect(density(t)).toBeNull();
    expect(density('1.32 g/mL; bulk density 0.5 g/mL')).toBe(1.32);
  });
});

describe('issue 1515: imported tables', () => {
  it('the nucleus is read anywhere in a heading', () => {
    for (const h of ['δ 13C (ppm)', '¹³C (ppm)', 'δC', 'δ C (ppm)', '13C', 'C shift', 'Carbon shift (ppm)']) expect(shiftOf(h), h).toBe('13C');
    for (const h of ['δ CDCl3', 'δ CD3OD', 'δ 1H (ppm)', '¹H', 'δH', 'Shift', 'ppm', 'CDCl3 (ppm)', 'Proton (ppm)']) expect(shiftOf(h), h).toBe('1H');
  });
  // (acetone's CH3 carbon in CDCl3 at 30.92: Organometallics 2010, 29, 2176, Table 2)
  it('a carbon search and Check NMR Data use a column headed "δ 13C (ppm)"', () => {
    const t = parseUserTable('Name\tSolvent\tδ 13C (ppm)\nAcetone\tCDCl3\t30.92', 'Mine', 'mine')!;
    expect(findRows(t, '30.6')).toHaveLength(1);
    expect(importedPeaks(JSON.stringify([t]), 'CDCl3', '13C')).toEqual([{ name: 'Acetone', shift: 30.92 }]);
    expect(importedPeaks(JSON.stringify([t]), 'CDCl3', '1H')).toEqual([]);
  });
  it('ppm alone is not a shift, so other numbers are found', () => {
    expect(shiftOf('TLV (ppm)')).toBeNull();
    expect(findRows(parseUserTable('Name,bp,TLV (ppm)\nAcetone,56.2,500', 'Mine', 'mine')!, '56.2')).toHaveLength(1);
  });
  it('numbers are kept as typed', () => {
    const t = parseUserTable('Name,Lot,1H,Long,n\nTHF,00123,7.20,12345678901234567890,12.5', 'Mine', 'mine')!;
    expect(t.rows[0]).toMatchObject({ lot: '00123', '1h': '7.20', long: '12345678901234567890', n: 12.5 });
    expect(findRows(parseUserTable('Name,Lot\nTHF,00123', 'Mine', 'mine')!, '00123')).toHaveLength(1);
    expect(tableTsv(t, findRows(t, '')).split('\n')[1]).toBe('THF\t00123\t7.20\t12345678901234567890\t12.5');
    expect(t.columns.find((c) => c.key === 'lot')!.numeric).toBe(true);
  });
});

describe('issue 1515: Hammett Constants', () => {
  const cells = (t: KbTable, group: string) => {
    const [head, row] = tableTsv(t, t.rows.filter((r) => r.group === group).map((row) => ({ row }))).split('\n').map((l) => l.split('\t'));
    return Object.fromEntries(head.map((h, i) => [h, row[i]]));
  };
  it('an uncertain value is copied without brackets, and said to be uncertain', () => {
    const t: KbTable = { ...HAMMETT_TABLE, rows: [{ group: 'A', sm: '(0.53)', sp: '(-0.35)', F: '0.10' }, { group: 'B', sm: '0.71' }] as Record<string, Cell>[] };
    expect(cells(t, 'A')).toMatchObject({ 'σm': '0.53', 'σp': '-0.35', F: '0.10', Uncertain: 'σm, σp' });
    expect(cells(t, 'B')).not.toHaveProperty('Uncertain');
    // the whole table: no numeric cell is a number in brackets any more
    expect(tableTsv(HAMMETT_TABLE, findRows(HAMMETT_TABLE, ''))).not.toMatch(/\t\([-−]?\d+\.\d+\)(?=\t|\n)/);
  });
  it('the tetrazolyl disulfide group has no transcription note', () => {
    expect(HAMMETT.find((x) => x.row === 181)!.group).toBe('tetrazolyl disulfide');
    expect(HAMMETT.some((x) => /drawn/.test(x.group + x.name))).toBe(false);
    expect(groupPicture('tetrazolyl disulfide')).not.toBeNull(); // found by its name
  });
  it('Halogen lists only F, Cl, Br and I themselves', () => {
    expect(HAMMETT.filter((x) => joinedBy(x) === 'Halogen').map((x) => x.group).sort()).toEqual(['Br', 'Cl', 'F', 'I']);
    expect(joinedBy(HAMMETT.find((x) => x.group === 'IO2')!)).toBe('Iodine');
  });
  it('the count after a bracket with a locant in it is a subscript', () => {
    expect(prettyChem('PO(C6H4-4-Me)2')).toBe('PO(C₆H₄-4-Me)₂');
    expect(prettyChem('P(CH3)(C6H4-4-Me)2+')).toBe('P(CH₃)(C₆H₄-4-Me)₂⁺');
    expect(prettyChem('poly(vinyl-4-xy)2')).toBe('poly(vinyl-4-xy)2');
  });
});

describe('issue 1515: names, abbreviations and the other tables', () => {
  it('the first locant of N2,N2-dimethyl is not nitrogen gas', () => {
    expect(prettyChem('N1-benzyl-N2,N2-dimethyl')).toBe('N1-benzyl-N2,N2-dimethyl');
    expect(prettyChem('N2, O2')).toBe('N₂, O₂');
  });
  it('abbreviations with a digit, a Greek letter, a space or a slash are explained', () => {
    for (const t of ['2-MeTHF', 'σp', 'σm', 'ICH Q3C', 'm/v', 'Sure/Seal', 'DMSO-d6']) expect(tips(t), t).toEqual([t]);
    expect(tips('20% m/v in 2-MeTHF or THF (ICH Q3C(R8))')).toEqual(['m/v', '2-MeTHF', 'THF', 'ICH Q3C']);
    expect(tips('σp⁺, MeTHF, THFA')).toEqual([]);
    // shown as before: d₆ a subscript, and σ with its p as one
    const div = document.createElement('div');
    div.append(explained('DMSO-d6'), explained('σp'));
    expect([...div.querySelectorAll('abbr')].map((a) => a.innerHTML)).toEqual(['DMSO-d₆', 'σ<sub><i>p</i></sub>']);
  });
  it('S and Br are elements, not Singlet and Broad', () => {
    for (const t of ['S', 'Br', 'D', 'T']) expect(tips(t), t).toEqual([]);
    for (const t of ['s', 'br', 'J', 'KF', 'PE']) expect(tips(t), t).toEqual([t]);
  });
  it('pKa in Water lists only compounds with a pKa', () => {
    const names = PKA_TABLE.rows.map((r) => r.name);
    expect(names).not.toContain('Sodium sulfate');
    expect(names).not.toContain('Sodium hydroxide');
    expect(names).toContain('p-Toluenesulfonic acid'); // recorded as "-1.34"
  });
  // measured at 298.15 K: isobutanol 3.453 mPa s, J. Chem. Eng. Data 2017, 62, 4252, doi:10.1021/acs.jced.7b00621;
  // 1,2-dimethoxyethane 0.414, 2013, 58, 909, doi:10.1021/je301095j; diglyme 1.011, 2015, 60, 3721, doi:10.1021/acs.jced.5b00662
  it('isobutanol, 1,2-dimethoxyethane and diglyme have their measured viscosities', () => {
    const eta = (name: string) => Number(SOLVENTS_TABLE.rows.find((r) => r.name === name)!.viscosity);
    expect(eta('Isobutanol')).toBeCloseTo(3.453, 2);
    expect(eta('1,2-Dimethoxyethane')).toBeCloseTo(0.414, 2);
    expect(eta('Diglyme')).toBeCloseTo(1.011, 1);
  });
});

describe('review of the batch: one reading of a source for the Knowledge Base and the Analysis panel', () => {
  // (1 mm Hg = 0.133322 kPa, NIST SP 811, appendix B.8; the texts are written as HSDB and NIOSH write theirs)
  const kPa = (...t: string[]) => { const r = readPressureAt(t); return r && [Number((r.kPa / 0.133322).toPrecision(4)), r.q, r.at]; };
  const row = (r: object) => constantsRow({ cid: 1, name: 'x', formula: null, mw: null, smiles: null, vp: null, bp: null, mp: null, density: null, flash: null, ...r } as never);
  const said = (text: string) => ({ text, source: 'test' });
  it('the panel reads a vapor pressure as Physical Constants does', () => {
    expect(kPa('10-7 mm Hg @ 25 °C')).toEqual([1e-7, '', 25]);
    expect(kPa('<0.01 mm Hg at 25 °C')).toEqual([0.01, '<', 25]);
    expect(kPa('3.2 kPa (24 mm Hg) at 25 °C')).toEqual([24, '', 25]);
    expect(kPa('118 [mm Hg] @20 °C')).toEqual([118, '', 20]);
    expect(kPa('1 mg/L = 137.2 ppm at 25 °C 760 mm Hg. VP: less than 0.01 mm Hg at 25 °C')).toEqual([0.01, '<', 25]);
    expect(kPa('0.71 - 0.85 mm Hg at 20 °C')).toEqual([0.71, '', 20]); // a range's first number, as for the panel's other values
    expect(kPa('<1 mm Hg', '0.4 mm Hg at 20 °C')).toEqual([0.4, '', 20]); // a value before a limit
  });
  it('and shows its limit, but not 1 atm for a gas', () => {
    const c = (o: object) => benchValues({} as never, { cid: 1, title: 'x', iupac: '', cas: [], hazards: {}, meltingPoint: [], boilingPoint: [], density: [], ...o } as never);
    expect(c({ vaporPressure: ['<0.01 mm Hg at 25 °C'] }).vp).toMatchObject({ q: '<', at: 25 });
    expect(c({ vaporPressure: ['760 [mm Hg]'], boilingPoint: ['-88.6 °C'] }).vp).toBeUndefined();
    expect(c({ flashPoint: ['24.4 °C (Tag open cup), 17.8 °C (Tag closed cup)'] }).flash!.v).toBeCloseTo(17.8);
  });
  it('the panel reads the compound\'s own density', () => {
    expect(readDensity(['Density: 0.7149 /1-Octene/; 0.7199 g/cu cm @ 20 °C /2-Octene (E)/'], '1-Octene')).toBe(0.7149);
    expect(readDensity(['3.179 /Monohydrate/'])).toBe(3.179);
    for (const t of ['Bulk density: 0.358 g/cu cm', '0.543 g/mL tapped bulk density', '0.43 (bulk at 20 °C)', '1.26 g/cu cm /Aqueous soln/', '1.1 at 20 °C /30% in water/', 'Density 1.2 /in water/']) expect(readDensity([t]), t).toBeNull();
    expect(readDensity(['1.103 at 25 °C /Thiabendazole hypophosphite/'], 'Thiabendazole')).toBeNull();
    expect(readDensity(['1.77 /Sodium hypophosphite monohydrate/'], 'Sodium hypophosphite')).toBe(1.77);
  });
  it('the panel takes the closed-cup flash point', () => {
    expect(readFlashPoint(['24.4 °C (Tag open cup), 17.8 °C (Tag closed cup)'])).toBeCloseTo(17.8);
    expect(readFlashPoint(['70 °F (21 °C) (OPEN CUP)', '10 °C (closed cup)'])).toBeCloseTo(10);
    expect(readFlashPoint(['Open cup: 38 °C, closed cup: 28 °C'])).toBeCloseTo(28);
    expect(readFlashPoint(['70 °F (21 °C) (OPEN CUP)'])).toBeCloseTo(21.1, 1);
  });
  it('another salt\'s value, a solution\'s and its water\'s are left out', () => {
    expect(row({ name: 'Thiabendazole', density: said('Amber liquid; density: 1.103 at 25 °C /Thiabendazole hypophosphite/') }).density).toBeNull();
    expect(row({ name: 'Titanium dioxide', density: said('4.17 g/cu cm /Titanium(IV)oxide (Brookite)/') }).density).toBe(4.17);
    expect(row({ name: 'Emamectin', vp: said('3.8X10-8 mm Hg at 21 °C /Emamectin benzoate/') }).vp).toBeNull();
    expect(row({ name: 'Sodium silicate', smiles: '[O-][Si](=O)[O-].[Na+].[Na+]', vp: said('18 [mm Hg]') }).vp).toBeNull();
    expect(row({ name: 'Ethane', smiles: 'CC', bp: said('-88.6 °C'), vp: said('760 [mm Hg]') }).vp).toBe('gas');
    // 1 hPa = 0.750062 mmHg
    expect(row({ vp: said('4 hPa at 20 °C') })).toMatchObject({ vp: '3', vpAt: 20 });
  });
  it('"not more than" is a limit from above', () => {
    expect(row({ vp: said('not more than 5 mm Hg at 20 °C') }).vp).toBe('<5');
    expect(row({ vp: said('Not less than 5 mm Hg at 20 °C') }).vp).toBe('>5');
    expect(row({ vp: said('silica 5 mm Hg at 20 °C') }).vp).toBe('5');
  });
  it('a label counts from where it is written, and does not beat a value that opens the text', () => {
    expect(row({ vp: said('1 ppm = 4.1 mg/cu m, VP: 0.5 mm Hg at 25 °C') })).toMatchObject({ vp: '0.5', vpAt: 25 });
    expect(row({ vp: said('1 mm Hg at 20 °C; vapor pressure, kPa: 5 kPa at 100 °C') })).toMatchObject({ vp: '1', vpAt: 20 });
  });
  it('a density with a packed one after it is still read', () => {
    expect(row({ density: said('1.5 g/cu cm (loosely packed 0.8)') }).density).toBe(1.5);
  });
  it('headings of deuterated solvents are proton shifts, and carbon monoxide is none', () => {

    for (const h of ['Chloroform-d (ppm)', '(CD3)2SO (ppm)', 'd6-DMSO (ppm)', 'DMSO (ppm)', 'CD3COCD3 (ppm)', 'TFA-d (ppm)']) expect(shiftOf(h), h).toBe('1H');
    expect(shiftOf('Carbon monoxide (ppm)')).toBeNull();
    expect(shiftOf('Carbon (ppm)')).toBe('13C');
  });
  it('σp⁺ typed with a plain + is not explained as σp', () => {
    expect(explainPieces('σp+ values').some((p) => p.tip)).toBe(false);
    expect(explainPieces('σp values').some((p) => p.tip)).toBe(true);
  });
  it('N2\',N2\'-dimethyl keeps both locants', () => {
    expect(prettyChem("N1-benzyl-N2',N2'-dimethyl")).toBe("N1-benzyl-N2',N2'-dimethyl");
  });
  it('a small limit is copied as a number a sheet can read', () => {
    const t = PHYSICAL_CONSTANTS, r = row({ vp: said('<4X10-8 mm Hg at 25 °C') });
    expect(r.vp).toBe('<4 × 10⁻⁸');
    expect(tableTsv(t, [{ row: r }] as never).split('\n')[1]).toContain('<4E-8');
  });
});
