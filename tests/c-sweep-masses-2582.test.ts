// @vitest-environment jsdom
//
// The full code sweep of SI projects (coordinators #2582): masses of mass spectra taken for what they are not, salts of one acid
// taken for one compound, and a crystal structure shown for another. The peak lists, spectra and cells are made up.
import { createRequire } from 'node:module';
import { strToU8, zipSync } from 'fflate';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { ionCounts, labeledIon } from '../src/chem/analysis';
import { parseAdduct as parsePanelAdduct } from '../src/chem/hrms';
import { infoFromCounts, ionMz, labeledFormula, molFacts, type Peak } from '../src/si/chem';
import { compileSi, type CompileHost } from '../src/si/compile-doc';
import { compareStructures } from '../src/si/ms-check';
import { chooseMatch, peaksNear, readMgf, readMzdata, readMzml, readMzxml, readReport, readReportBytes, readXlsx, summary, tableValues, type ReportData } from '../src/si/ms-reports';
import { xrayError } from '../src/si/project-warnings';
import type { SiSection } from '../src/si/project';
import { SiXrayPage } from '../src/ui/si-xray';
import { browserParts } from './c-si-helpers';
import { openProject } from './review-batch06-helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { browserParts(); RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);

const ion = (mz: number): Peak[] => [{ mz, abundance: 100, formula: '', mono: true }];
const found = (d: ReportData, mz: number, charge = 1) => chooseMatch([d], ion(mz), 10, charge)?.mz ?? null;
const table = (text: string) => tableValues(text.split('\n').map((l) => l.split(',')));

describe('a table of masses', () => {
  it('has the columns of each header from there on', () => {
    // (the second table's first column holds calculated masses)
    const d = table('Measured m/z,Calculated m/z\n181.0497,181.0495\nCalculated m/z,Measured m/z\n203.0315,203.0321')!;
    // (no source needed: a made-up peak)
    expect(d.mz).toEqual([181.0497, 203.0321]);
    expect(d.calculated).toEqual([181.0495, 203.0315]);
    const one = table('Found,Error (ppm)\n181.0497,1.1\nCalculated m/z,Formula\n203.0315,C9H8O4Na')!;
    expect(one.mz).toEqual([181.0497]);
    // (a header of two rows under the first table as well)
    const two = table('Measured,Note\n181.0497,a\nCalculated,Measured\nm/z,m/z\n203.0315,203.0321')!;
    expect([two.mz, two.calculated]).toEqual([[181.0497, 203.0321], [203.0315]]);
  });
  it('is read on past a note, a title or a missing mass', () => {
    const head = 'Compound,Calculated m/z,Found m/z\n1a,181.0495,181.0497\n', rest = '\n1c,219.0054,219.0059';
    for (const row of ['1b,n/a,not found', '1b,n/a,not observed', 'Masses found by ESI-TOF,,', 'Calculated for [M+Na]+,,', 'Target compounds,,', 'Calculated compounds,,', 'Found values are the mean,,', ',m/z,m/z', ',Calculated,Found']) {
      const d = table(head + row + rest)!;
      // (no source needed: a made-up peak)
      expect([row, d.mz, d.calculated]).toEqual([row, [181.0497, 219.0059], [181.0495, 219.0054]]);
    }
    expect(table('Measured m/z,Intensity\n181.0497,100\nCalculated product,,\n203.0315,50')!.mz).toEqual([181.0497, 203.0315]);
    // (an "Observed" over row numbers names no masses)
    expect(table('No,Found m/z\n1,181.0497\nObserved ions,\n3,219.0059')!.mz).toEqual([181.0497, 219.0059]);
  });
  it('has a later header with every mass of a column missing, or with the words a first one may have', () => {
    for (const [calc, meas] of [['Calculated m/z', 'Found m/z'], ['Predicted m/z', 'Detected m/z'], ['Calcd [M+H]+', 'Found [M+H]+'], ['[M+H]+ Calcd', '[M+H]+ Found'], ['Calcd (M+H)+', 'Found (M+H)+'], ['Required m/z (Th)', 'Measured m/z (ESI+)']]) {
      const d = table(`Found m/z,Calculated m/z\n181.0497,181.0495\n${calc},${meas}\n203.0315,203.0321`)!;
      // (no source needed: made-up peaks)
      expect([calc, d.mz, d.calculated]).toEqual([calc, [181.0497, 203.0321], [181.0495, 203.0315]]);
    }
    expect(table('Found m/z,Calculated m/z\n181.0497,181.0495\nCalculated m/z,Found m/z\n203.0315,not found')!.mz).toEqual([181.0497]);
    // (a title of one word over both columns)
    // (no source needed: made-up peaks)
    const d = table('Calculated m/z,Found m/z\nFound,\n181.0495,181.0497')!;
    expect([d.mz, d.calculated]).toEqual([[181.0497], [181.0495]]);
  });
  it('takes the intensities from the column named so, not from a score', () => {
    // (no source needed: made-up peaks)
    expect(table('m/z,Isotope fit (%),Intensity\n181.0495,0,50\n203.0315,90,0')!.mz).toEqual([181.0495]);
    expect(table('m/z,Score (%)\n181.0495,0\n203.0315,90')!.mz).toHaveLength(2);
    // (in a second table with none; and with no header, the larger of two)
    expect(table('Found m/z,Intensity\n181.0495,0\n203.0315,9\nFound m/z,Calculated m/z\n181.0495,181.0497')!.mz).toContain(181.0495);
    expect(table('181.0495,400\n181.0495,0\n203.0315,900\n219.0054,1200')!.mz).toContain(181.0495);
  });
  it('of an Excel file with no intensity is not replaced by a simulated pattern', () => {
    const sheet = (rows: string[][]) => strToU8(`<worksheet><sheetData>${rows.map((r, i) => `<row r="${i + 1}">${r.map((v, c) => { const at = `${'ABC'[c]}${i + 1}`; return /^[\d.]+$/.test(v) ? `<c r="${at}"><v>${v}</v></c>` : `<c r="${at}" t="inlineStr"><is><t>${v}</t></is></c>`; }).join('')}</row>`).join('')}</sheetData></worksheet>`);
    const book = (...sheets: string[][][]) => zipSync({ 'xl/workbook.xml': strToU8('<workbook/>'), ...Object.fromEntries(sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheet(s)])) });
    const zeros = [['m/z', 'Intensity'], ['181.0501', '0'], ['203.0321', '0']], simulated = [['Simulated: C9H8O4'], ['m/z', 'Intensity'], ['181.0495', '100'], ['182.0529', '10']];
    const d = readXlsx(book(zeros, simulated));
    // (no source needed: made-up peaks)
    expect([d.mz, d.noIntensity]).toEqual([[], true]);
    expect(readXlsx(book([['m/z', 'Intensity'], ['181.0501', '5']], simulated)).mz).toEqual([181.0501]);
    // (a second simulated sheet, with no intensity at all, changes nothing)
    const flat = [['Simulated: C9H8O4'], ['m/z', 'Intensity'], ['181.0495', '0'], ['182.0529', '0']];
    expect(readXlsx(book([['m/z', 'Intensity'], ['181.0501', '5']], simulated, flat)).mz).toEqual([181.0501]);
    const noted = readXlsx(book(zeros, [['Operator', 'Researcher']]));
    expect([noted.mz, noted.noIntensity]).toEqual([[], true]);
    // (one with no sheets at all is read, not an error thrown)
    expect(readReportBytes(book(), 'a.xlsx').mz).toEqual([]);
  });
  it('gives no peak of no intensity as the found mass', async () => {
    const d = table('m/z,Intensity\n181.0495,0\n181.0501,840\n203.0315,0')!;
    // (no source needed: a made-up peak)
    expect([d.mz, found(d, 181.0495), found(d, 203.0315)]).toEqual([[181.0501], 181.0501, null]);
    const none = table('m/z,Intensity\n181.0495,0\n203.0315,0')!;
    expect([none.mz, none.noIntensity]).toEqual([[], true]);
    // (nor read again as running text; and what is said of the file)
    const csv = await readReport(new TextEncoder().encode('m/z,Intensity\n181.0495,0\n203.0315,0'), 'a.csv');
    expect([csv.mz, summary(csv)]).toEqual([[], 'peak list: none of its peaks has any intensity, so no m/z values could be read from it.']);
    // (an error of 0 is none)
    for (const name of ['Deviation (%)', '% Error', 'Difference (%)', 'Relative error (ppm)']) expect(table(`Found m/z,${name}\n181.0495,0.0\n203.0315,-0.4`)!.mz).toHaveLength(2);
    // (twice in the list, once with nothing)
    // (no source needed: a made-up peak)
    expect(table('m/z,Intensity\n181.0495,12\n181.0495,0')!.mz).toEqual([181.0495]);
    // (a list with no header, whose second column may be errors in ppm)
    expect(table('181.0495,0\n203.0315,0.4\n219.0054,1.2')!.mz).toHaveLength(3);
    expect(table('181.0495,0\n203.0315,400\n219.0054,1200')!.mz).toEqual([203.0315, 219.0054]);
  });
});

const packed = (values: number[], little = true): string => { const v = new DataView(new ArrayBuffer(values.length * 8)); values.forEach((x, i) => v.setFloat64(i * 8, x, little)); return btoa(String.fromCharCode(...new Uint8Array(v.buffer))); };

describe('a file with scans of positive and of negative ions', () => {
  const both: [string, (sign: '+' | '-', mz: number) => string, (scans: string) => ReportData][] = [
    ['mzML', (sign, mz) => `<spectrum><cvParam accession="MS:1000511" value="1"/><cvParam accession="MS:1000127"/><cvParam accession="${sign === '+' ? 'MS:1000130' : 'MS:1000129'}"/><binaryDataArrayList>${[['MS:1000514', mz], ['MS:1000515', 100]].map(([a, x]) => `<binaryDataArray><cvParam accession="MS:1000523"/><cvParam accession="${a}"/><binary>${packed([Number(x)])}</binary></binaryDataArray>`).join('')}</binaryDataArrayList></spectrum>`, (s) => readMzml(`<mzML><run><spectrumList>${s}</spectrumList></run></mzML>`)],
    ['mzXML', (sign, mz) => `<scan num="1" msLevel="1" centroided="1" polarity="${sign}"><peaks precision="64" byteOrder="network">${packed([mz, 100], false)}</peaks></scan>`, (s) => readMzxml(`<mzXML><msRun>${s}</msRun></mzXML>`)],
    ['mzData', (sign, mz) => `<spectrum><spectrumInstrument msLevel="1"><cvParam cvLabel="PSI" accession="PSI:1000037" name="Polarity" value="${sign === '+' ? 'Positive' : 'Negative'}"/></spectrumInstrument><mzArrayBinary><data precision="64" endian="little">${packed([mz])}</data></mzArrayBinary><intenArrayBinary><data precision="64" endian="little">${packed([100])}</data></intenArrayBinary></spectrum>`, (s) => readMzdata(`<mzData>${s}</mzData>`)],
  ];
  it.each(both)('fills Found from those of the adduct’s sign only (%s)', (_name, scan, read) => {
    const d = read(scan('-', 181.0495) + scan('+', 181.0505));
    expect([found(d, 181.0495, 1), found(d, 181.0495, -1)]).toEqual([181.0505, 181.0495]);
    expect(found(read(scan('-', 181.0495)), 181.0495, 1)).toBeNull();
    // (and the peaks printed for the adduct are of its sign)
    // (no source needed: a made-up peak)
    expect(peaksNear(d, 181.0495, -1).map(([mz]) => mz)).toEqual([181.0495]);
  });
  it('reads the sign of a charge in an MGF file', () => {
    const d = readMgf('BEGIN IONS\nMSLEVEL=1\nCHARGE=1-\n181.0495 100\n150.0000 20\nEND IONS\n');
    // (no source needed: a made-up peak)
    expect([found(d, 181.0495, 1), found(d, 181.0495, -1)]).toEqual([null, 181.0495]);
  });
  it('takes either sign where a file names both', () => {
    // (no source needed: made-up peaks)
    for (const charge of ['1+ and 1-', '1-,1+']) expect(found(readMgf(`BEGIN IONS\nCHARGE=${charge}\nPEPMASS=181.0495\nEND IONS\n`), 181.0495, 1)).toBe(181.0495);
    const two = readMgf('BEGIN IONS\nPEPMASS=181.0495\nPEPMASS=203.0315\nCHARGE=1-\nEND IONS\n');
    expect([found(two, 181.0495, 1), found(two, 203.0315, 1), found(two, 181.0495, -1)]).toEqual([null, null, 181.0495]);
    // (no source needed: made-up peaks)
    expect(found(both[1][2](both[1][1]('+', 181.0495).replace('polarity="+"', 'polarity="+/-"')), 181.0495, -1)).toBe(181.0495);
    expect(found(both[1][2](both[1][1]('+', 181.0495).replace('polarity="+"', 'polarity="positive-mode"')), 181.0495, -1)).toBeNull();
  });
  it('takes any scan where the file does not say', async () => {
    const d = both[1][2](both[1][1]('+', 181.0495).replace(' polarity="+"', ''));
    expect([found(d, 181.0495, 1), found(d, 181.0495, -1)]).toEqual([181.0495, 181.0495]);
    const csv = await readReport(new TextEncoder().encode('m/z,Intensity\n181.0495,5\n203.0315,8'), 'a.csv');
    expect([csv.mz, csv.polarity]).toEqual([[181.0495, 203.0315], undefined]);
  });
});

describe('an adduct that loses and adds the same element', () => {
  const formula = (m: string, adduct: string) => ionMz(infoFromCounts(labeledFormula(m)), adduct).formula;
  it('loses the labeled atom of the compound, not the one it adds', () => {
    // (ethanol with an 18O: its water goes, and methanol brings an O of its own)
    expect(formula('C2H6[18O]', '[M-H2O+MeOH+H]+')).toBe('C3H9O');
    expect(formula('C2H6[18O]', '[M+MeOH+H-H2O]+')).toBe('C3H9O');
    // (the same in the Analysis panel, whose m/z is then that of the unlabeled compound)
    const base = new Map([['C', 2], ['H', 6], ['O', 1]]), swap = parsePanelAdduct('[M-H2O+MeOH+H]+')!;
    const labeled = labeledIon(base, swap, 'CC[18OH]')!, plain = labeledIon(base, swap, 'CCO')!;
    expect(Object.fromEntries(labeled.counts!)).toEqual({ C: 3, H: 9, O: 1 });
    expect(labeled.loss! - plain.loss!).toBeCloseTo(2.0042, 4); // 18O over 16O: 17.99916 − 15.99491 u (NIST, Atomic Weights and Isotopic Compositions)
    // (ethane has no O to lose: the water goes with the O of the methanol, not with the labeled one added, in any order)
    for (const a of ['[M+[18O]+MeOH+H-H2O]+', '[M-H2O+MeOH+[18O]+H]+']) {
      expect(Object.fromEntries(ionCounts(new Map([['C', 2], ['H', 6]]), parsePanelAdduct(a)!)!)).toMatchObject({ C: 3, '[18O]': 1 });
    }
    // (only one of two O: the unlabeled one first, as before)
    expect(formula('C2H4O[18O]', '[M-H2O+MeOH+H]+')).toContain('18O');
  });
  it('keeps the deuterium of a compound whose added proton leaves with the water, and can lose what it added', () => {
    // (CD3OH2+ loses water to CD3+)
    expect(formula('C[2H]3HO', '[M+H-H2O]+')).toBe(formula('C[2H]3', '[M]+'));
    expect(formula('C6H6', '[M+H2O-H2O+H]+')).toBe('C6H7');
  });
});

describe('Manuscript Check: salts drawn with neutral pieces', () => {
  const facts = async (ms: string[]) => ms.map((m) => molFacts(RDKit, m));
  const mol = (smiles: string): string => { const m = RDKit.get_mol(smiles); try { return m.get_molblock(); } finally { m.delete(); } };
  const compare = async (a: string, b: string) => (await compareStructures(facts, a, mol(b)))[0];
  it('of two amines with one acid are two compounds', async () => {
    // (lidocaine and procaine benzoates, and as ions)
    const lido = 'CCN(CC)CC(=O)Nc1c(C)cccc1C', pro = 'CCN(CC)CCOC(=O)c1ccc(N)cc1', acid = 'OC(=O)c1ccccc1';
    expect(await compare(`${lido}.${acid}`, `${pro}.${acid}`)).toBe('different');
    expect(await compare('CC[NH+](CC)CC(=O)Nc1c(C)cccc1C.[O-]C(=O)c1ccccc1', 'CC[NH+](CC)CCOC(=O)c1ccc(N)cc1.[O-]C(=O)c1ccccc1')).toBe('different');
  });
  it('of one acid with two simple amines are two salts of it', async () => {
    // (naproxen with triethylamine, dicyclohexylamine and cyclohexylamine; its magnesium and calcium salts)
    const acid = 'COc1ccc2cc(ccc2c1)C(C)C(=O)O', ion = acid.slice(0, -1) + '[O-]';
    expect(await compare(`${acid}.CCN(CC)CC`, `${acid}.C1CCCCC1NC1CCCCC1`)).toBe('salt');
    expect(await compare(`${acid}.CCN(CC)CC`, `${acid}.NC1CCCCC1`)).toBe('salt');
    expect(await compare(`${ion}.${ion}.[Mg+2]`, `${ion}.${ion}.[Ca+2]`)).toBe('salt');
  });
  it('of two acids with one small amine are two compounds, and an amino acid can be either', async () => {
    // (naproxen and ibuprofen with triethylamine, neutral and as ions; fumarates, whose charge is no count of atoms)
    const nap = 'COc1ccc2cc(ccc2c1)C(C)C(=O)O', ibu = 'CC(C)Cc1ccc(cc1)C(C)C(=O)O', lido = 'CCN(CC)CC(=O)Nc1c(C)cccc1C', pro = 'CCN(CC)CCOC(=O)c1ccc(N)cc1';
    expect(await compare(`${nap}.CCN(CC)CC`, `${ibu}.CCN(CC)CC`)).toBe('different');
    expect(await compare(`${nap.slice(0, -1)}[O-].CC[NH+](CC)CC`, `${ibu.slice(0, -1)}[O-].CC[NH+](CC)CC`)).toBe('different');
    expect(await compare(`${lido}.NCC(=O)O`, `${pro}.NCC(=O)O`)).toBe('different');
    const ion = (s: string) => s.replace('CCN(CC)CC', 'CC[NH+](CC)CC'), fum = '[O-]C(=O)C=CC(=O)[O-]';
    expect(await compare(`${ion(lido)}.${ion(lido)}.${fum}`, `${ion(pro)}.${ion(pro)}.${fum}`)).toBe('different');
    // (one organic cation with two anions that are no acid's stays one compound)
    const cation = 'C[N+]1=CN(c2c(C)cc(C)cc2C)CC1';
    expect(await compare(`${cation}.[B-](c1ccccc1)(c1ccccc1)(c1ccccc1)c1ccccc1`, `${cation}.F[P-](F)(F)(F)(F)F`)).toBe('salt');
  });
  it('of one amine with two acids, and an acid beside its salt, still agree', async () => {
    expect(await compare('NCc1ccccc1.OC(=O)c1ccccc1', 'NCc1ccccc1.OC(=O)C(=O)O')).toBe('salt');
    expect(await compare('NCc1ccccc1.OC(=O)c1ccccc1', 'OC(=O)c1ccccc1')).toBe('salt');
    expect(await compare('NCc1ccccc1.OC(=O)c1ccccc1', 'NCc1ccccc1.OC(=O)c1ccccc1')).toBe('same');
  });
});

describe('a crystal structure’s data block', () => {
  const cell = (name: string, x: number) => [`data_${name}`, '_cell_length_a 10', '_cell_length_b 10', '_cell_length_c 10', '_cell_angle_alpha 90', '_cell_angle_beta 90', '_cell_angle_gamma 90', 'loop_', '_space_group_symop_operation_xyz', "'x,y,z'", 'loop_', '_atom_site_label', '_atom_site_type_symbol', '_atom_site_fract_x', '_atom_site_fract_y', '_atom_site_fract_z', `C1 C ${x} 0.1 0.1`, `C2 C ${x + 0.15} 0.1 0.1`, ''].join('\n');
  const xray = async (data: Partial<SiSection['data']>, cif = cell('one', 0.1) + cell('two', 0.3)) => {
    const { p } = await openProject(), s = await p.addSection('xray', 'X-ray');
    await p.folder.writeText(`${s.folder}/x.cif`, cif);
    Object.assign(s.data, { file: 'x.cif', ...data });
    await p.saveSection(s);
    return { p, s };
  };
  const page = async (p: unknown, section: SiSection) => {
    const it = new SiXrayPage({ project: p, section, flash: () => {}, pickFiles: async () => [], label: (r: string) => r, mentionable: () => [], compounds: () => [], idOf: () => '??', redraw: () => {}, copyRich: async () => {} } as never);
    document.body.append(it.el);
    const choice = await vi.waitFor(() => { const x = [...it.el.querySelectorAll('select')].find((q) => [...q.options].some((o) => o.value === 'two')); expect(x).toBeTruthy(); return x!; }, { timeout: 3000 });
    return { it, choice };
  };
  it('that is no longer in the CIF is said, and no other is shown for it', async () => {
    const { p, s } = await xray({ block: 'three' });
    expect(await xrayError(p, s)).toBe('x.cif has no data block “three” with a structure any more. Choose one of its data blocks.');
    const said = (await compileSi(p, { contentsOf: () => null, sizeOf: () => null, facts: async (m) => m.map(() => null) } as CompileHost)).notes.join('\n');
    expect(said).toContain('X-ray structure “X-ray”: its CIF has no data block “three” with a structure any more.');
    const { it: shown, choice } = await page(p, s);
    expect([choice.value, shown.el.textContent!.includes('no data block “three”')]).toEqual(['', true]);
    // (one named in other capitals is the same: the names of data blocks have no case, IUCr, CIF 1.1 syntax)
    const capitals = await xray({ block: 'TWO' });
    expect(await xrayError(capitals.p, capitals.s)).toBe('');
  });
  it('chosen on the page takes the values typed for the other structure off its table', async () => {
    const { p, s } = await xray({ block: 'one', table_values: { ccdc: '1234567' } });
    const { choice } = await page(p, s);
    choice.value = 'two';
    choice.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(s.data.block).toBe('two'));
    expect(s.data.table_values).toEqual({});
  });
});
