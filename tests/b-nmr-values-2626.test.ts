// @vitest-environment jsdom
//
// Lows of NMR lists, physical data, mass spectra, calculation outputs, SI tables and structures in sheets (coordinators #2582, #2583,
// #2614, #2626, #2674). The lists, masses, energies, coordinates, temperatures and densities are made up: each test is of how a text is read, not of a compound.
import { describe, expect, it, vi } from 'vitest';
import { ionCounts } from '../src/chem/analysis';
import { readDensity, readFlashPoint, readMeltingPoint } from '../src/chem/bench';
import { readBoilingPoint } from '../src/chem/boiling-point';
import { parseAdduct as parsePanelAdduct } from '../src/chem/hrms';
import { parsePeakReport } from '../src/chem/nmr/check';
import { ownFlash } from '../src/chem/source-values';
import { readQmOutput } from '../src/chem/qm-output';
import { densityCell, tempCell } from '../src/kb/compounds';
import type { Structure } from '../src/sheet/workbook';
import { infoFromCounts, ionMz, labeledFormula } from '../src/si/chem';
import { tableValues } from '../src/si/ms-reports';
import { readPeaks } from '../src/si/nmr';
import { parseCompound, parseData, parseHrms } from '../src/si/si-import';
import { squareUp, tableIds } from '../src/si/tables';
import { mergeTables } from '../src/si/table-merge';
import { xrayBlock } from '../src/si/xray';
import { StructurePictures } from '../src/ui/structure-pictures';

const made = vi.hoisted(() => ({ canvases: 0 }));
vi.mock('../src/render/picture', async (all) => ({
  ...(await all<Record<string, unknown>>()),
  recordPicture: () => ({ box: { x1: 0, y1: 0, x2: 10, y2: 10 } }),
  pictureCanvas: () => { made.canvases++; const canvas = document.createElement('canvas'); canvas.width = canvas.height = 12; return { canvas }; },
}));
vi.mock('../src/sheet/structure-doc', () => ({ structureDoc: () => ({}) }));

const C13 = '13C NMR (101 MHz, CDCl3) δ', H1 = '1H NMR (400 MHz, CDCl3) δ';
/** The shifts Check NMR Data reads, and those SI Project's checks read. */
const check = (t: string): number[] => parsePeakReport(t).lists.flatMap((l) => l.peaks.map((p) => p.value));
const project = (t: string, nucleus = ''): number[] => readPeaks(t, nucleus).peaks.map((p) => p.shift);
const bothRead = (t: string, want: number[]): void => { expect(check(t), t).toEqual(want); expect(project(t), t).toEqual(want); };

describe('NMR lists', () => {
  it('a para proton with its coupling before its count is a peak, and a pH is none', () => {
    for (const p of ['pH 7 (t, J = 7.5 Hz, 1H)', 'pH 7 (tt, 3JHH = 7.5, 1.2 Hz, 1H)', 'pH 7 (dd, J = 7.5 Hz, J = 1.2 Hz, 1H)', 'pH 7 (t, J(H,H) = 7.5 Hz, 1H)', 'pH 7 (t, 7.5 Hz, 1H)', 'pH 7 (t, J = 7.5, 1H)']) bothRead(`${H1} ${p}, 2.10 (s, 3H)`, [7, 2.1]);
    bothRead('1H NMR (400 MHz, D2O) δ 2.10 (s, 3H), pH 7 (buffer, 1H)', [2.1]);
  });
  it('the pH of a heading and the shift it was referenced to are no shifts of the list in SI Project', () => {
    // (with its margin, a second buffer's, or what the buffer is)
    for (const x of ['7.4 (phosphate buffer)', '7.4 (50 mM phosphate)', '7.4 phosphate buffer', '7.4 ± 0.1', '7.4, 9.0 buffers', '7.4 (phosphate buffer), 298 K']) expect(project(`13C NMR (101 MHz, D2O), pH ${x}: 171.4, 60.5, 14.1`), x).toEqual([171.4, 60.5, 14.1]);
    bothRead('13C NMR (101 MHz, D2O), pH 7.4: 171.4, 60.5, 14.1', [171.4, 60.5, 14.1]);
    for (const x of [', pH 7.4;', ', pH 7.4–7.6:', ', pH 7.4, 298 K:', ', pH 7.4,']) expect(project(`13C NMR (101 MHz, D2O)${x} 171.4, 60.5, 14.1`), x).toEqual([171.4, 60.5, 14.1]);
    // (a shift named by its carbon there is the compound's)
    expect(project('13C NMR (C=O, δ 171.4) (101 MHz, CDCl3): 60.5, 14.1')).toEqual([171.4, 60.5, 14.1]);
    bothRead('13C NMR (D2O, δ 67.4) (101 MHz), pH 7.4: 171.4, 60.5, 14.1', [171.4, 60.5, 14.1]);
    // (one with no list after it is the shift)
    bothRead('13C NMR (D2O, δ 67.4) (101 MHz, 298 K, pH 7.4)', [67.4]);
  });
  it('a shift in a bracket before the frequency is of the nearest heading', () => {
    expect(project('1H NMR (CDCl3). 13C NMR (CDCl3, δ 7.26) (101 MHz)')).toEqual([7.26]);
  });
  it('a list in square brackets is read in SI Project, and a long note in them is not, whatever is in it', () => {
    // (with a peak named after its group or a salt, and with whole numbers or decimal commas)
    for (const x of ['7.26 (m, 5H), 0.12 (s, 9H, TMS)', '7.26 (m, 5H, lithium salt), 0.12 (s, 9H)', '7.26 (m, 5H), 0.12 (s, 9H) (reflux)', '7,26 (m, 5H), 0,12 (s, 9H)']) expect(project(`${H1} [${x}]`), x).toEqual([7.26, 0.12]);
    expect([project(`${C13} [170, 128, 21]`), project(`${C13} [170,5, 128,4, 21,0]`)]).toEqual([[170, 128, 21], [170.5, 128.4, 21]]);
    // (not a reference's shifts or notes with the list after them)
    for (const x of ['[12, 13]', '[ref 77.16, 77.0]', '[77.16, lit. 77.0]']) expect(project(`${C13} ${x} 170.5, 21.0`), x).toEqual([170.5, 21]);
    const many = Array.from({ length: 202 }, (_, i) => 200 - i * 0.5);
    expect(project(`${C13} [${many.map((x) => x.toFixed(1)).join(', ')}]`)).toEqual(many);
    bothRead(`${C13} [170.5, 128.4, 21.0]`, [170.5, 128.4, 21]);
    expect(project('13C NMR (101 MHz, CDCl3): [170.5, 128.4, 21.0]')).toEqual([170.5, 128.4, 21]);
    expect(project(`${C13} (ppm) [170.5, 128.4]`)).toEqual([170.5, 128.4]);
    expect(project(`${H1} [7.26–7.30 (m, 5H), 2.10 (s, 3H)]`)).toHaveLength(2);
    // (a reference's shift in one is none of the compound's, nor does a bracket that is never closed keep a long note)
    for (const x of ['4.79, HOD reference', '0.00, TMS', '2.50; DMSO', '67.19 (dioxane)', '25.0, 1.0 M']) expect(project(`${H1} [${x}] 7.20 (s, 1H)`), x).toEqual([7.2]);
    expect(project(`${C13} 140.1, 21.0 [see [ref ${'note '.repeat(230)} 99.9, 88.8]`)).toEqual([140.1, 21]);
    for (const x of ['[inner]', 'δ', 'NMR']) expect(project(`${C13} 140.1, 21.0 [${'note '.repeat(230)}${x} 99.9, 88.8]`), x).toEqual([140.1, 21]);
  });
  it('labeled whole-number shifts are carbon’s, also with a carbonate named after them', () => {
    expect(check('NMR (101 MHz, CDCl3) δ C-1 145, C-2 136; sodium carbonate')).toEqual([145, 136]);
  });
  it('literature shifts below zero typed as whole numbers are left out', () => {
    bothRead('13C NMR δ 30, −5, lit. δ 30, −5', [30, -5]);
    bothRead('13C NMR δ 30.1, −5, lit. δ 30.1, −5', [30.1, -5]);
  });
  it('a minor isomer’s list goes on after its share in brackets', () => {
    for (const share of ['10%', '~10 %', '1:9']) bothRead(`13C NMR δ 315.2 (C=Cr), 130.4, 21.5; minor isomer (${share}) 312.6 (C=Cr), 129.8, 20.7`, [315.2, 130.4, 21.5, 312.6, 129.8, 20.7]);
    for (const name of ['atropisomer', 'atropomer', 'invertomer', 'rotomer', 'isotopomer']) bothRead(`13C NMR δ 315.2 (C=Cr), 130.4, 21.5; minor ${name} 312.6 (C=Cr), 129.8, 20.7`, [315.2, 130.4, 21.5, 312.6, 129.8, 20.7]);
    // (any other word before a number too large for a shift ends the list, "monomer 312.6")
    expect(check('13C NMR δ 130.4, 21.5; monomer 312.6, 129.8')).toEqual([130.4, 21.5]);
  });
  it('an integral with three decimals after a comma is no thousand', () => {
    expect(parsePeakReport(`${H1} 3.51 (d, 1,000H), 2.10 (s, 0,500H)`).lists[0].peaks.map((p) => p.n)).toEqual([1, 0.5]);
  });
  it('two whole shifts padded with zeros stay two', () => bothRead('13C NMR δ 000000170,000000007', [170, 7]));
});

describe('melting points, boiling points, densities and flash points', () => {
  const bp = (t: string): number | null => { const a = readBoilingPoint([t])?.c ?? null, b = tempCell(t, 'bp')?.value ?? null; expect(a === null ? null : Math.round(a), t).toBe(b === null ? null : Math.round(b as number)); return b as number | null; };
  it('a boiling point is estimated where it distills unchanged at about 1 atm, in any unit, and not where only below it', () => {
    // (the estimate itself is tested in tests/boiling-point.test.ts)
    for (const p of ['100 kPa', '740 mmHg', '1000 mbar', '29.9 inHg', '76 cmHg', '1.01 bar']) expect(bp(`100 °C at 10 mm Hg; distills without decomposition at ${p}`), p).not.toBeNull();
    for (const p of ['only below 760 mmHg', 'below 760 mm Hg', 'below 1 atm', 'at less than 760 mmHg', 'under 760 mmHg', 'at pressures below 100 kPa', 'below atmospheric pressure', 'at 10 mmHg', 'at 5 kPa', 'at 20 inHg']) expect(bp(`100 °C at 10 mm Hg; distills without decomposition ${p}`), p).toBeNull();
  });
  it('what is said not to happen takes no boiling point away', () => {
    expect(bp('Does not form an azeotrope with water and distills at 120 °C')).toBe(120);
    expect(bp('Does not decompose but slowly distills at 120 °C')).toBe(120);
    expect(bp('Boiling point: does not sublime but decomposes at 200 °C; 180 °C')).toBe(180);
    expect(bp('Doesn’t form a binary azeotrope with water and distills at 120 °C')).toBe(120);
    for (const t of ['The azeotrope with water distills at 85 °C', 'No azeotrope with water distills at 85 °C', 'Does not form an azeotrope with water and the azeotrope with ethanol distills at 78 °C']) expect(bp(t), t).toBeNull();
  });
  it('a heating rate is no melting point, however its unit is typed', () => {
    for (const u of ['HR', 'Min', 'mins', 'minutes', 'Hours', 'min^-1', 'Min-1']) {
      const t = `10 K${/-1/.test(u) ? ' ' : '/'}${u}; mp 400 K`;
      expect(readMeltingPoint([t])!.c, t).toBeCloseTo(126.85, 6);
      expect(tempCell(t)!.value, t).toBeCloseTo(126.9, 6);
    }
  });
  it('a specific gravity after a note in brackets is not its temperature', () => {
    for (const f of [(t: string) => readDensity([t]), (t: string) => densityCell(t)!.value]) for (const t of ['(water = 1): 0.98', '[water = 1]: 0.98']) expect(f(`Specific gravity 20/2.00 ${t}`), t).toBe(0.98);
  });
  it('a pure compound’s flash point after a mixture’s is read, below zero, in two units or with the method’s name', () => {
    // (an en dash is a minus after a word, a bracket or a sign too, and a range's after a temperature)
    expect(['Flash point –18 °C (closed cup)', 'Flash point (closed cup) –18 °C', '<–18 °C (closed cup)', '20 °C –30 °C', '68 °F (20 °C) –30 °C', '20–30 °C'].map((x) => ownFlash(x).includes('-'))).toEqual([true, true, true, false, false, false]);
    const mix = '132 °C (open cup) for the 80:20 mixture, ';
    for (const [t, c] of [['-18 °C (closed cup)', -18], ['–18 °C (closed cup)', -18], ['127 °C (Tag closed cup)', 127], ['127 °C (ASTM D93)', 127], ['127 °C closed cup', 127], ['127 °C (261 °F) (closed cup)', 127]] as const) expect(tempCell(`${mix}${t} for the pure compound`, 'flash')!.value, t).toBe(c);
    expect([tempCell('–18 °C (closed cup)', 'flash')!.value, readFlashPoint(['–18 °C (closed cup)'].map(ownFlash))]).toEqual([-18, -18]);
  });
});

describe('masses', () => {
  it('an adduct that only passes a proton on takes no labeled atom of the compound', () => {
    for (const [f, a, has, h] of [['C3H9[15N]', '[M+NH4-NH3]+', '[15N]', 9], ['C2H6[18O]', '[M+H3O-H2O]+', '[18O]', 6]] as const) {
      const counts = labeledFormula(f);
      expect(ionCounts(new Map<string, number>([['C', 2], ['H', h], [has, 1]]), parsePanelAdduct(a)!)!.get(has), a).toBe(1);
      expect(ionMz(infoFromCounts(counts), a).mz, a).toBeCloseTo(ionMz(infoFromCounts(counts), '[M+H]+').mz, 6);
    }
    // (another molecule's atoms are an exchange: the 18O goes with the water)
    expect(ionCounts(new Map([['C', 2], ['H', 6], ['[18O]', 1]]), parsePanelAdduct('[M-H2O+MeOH+H]+')!)!.has('[18O]')).toBe(false);
  });
  it('a second heading of a table of masses may name how they were ionized', () => {
    // (no source needed: made-up numbers in two columns, told apart by their headings)
    for (const how of ['(EI+)', 'MALDI+', '(CI)', '(APPI+)', '(HR-ESI)', '(EI 70 eV)', '(ESI+ Orbitrap)', '(HRMS)', 'Q-TOF', 'ESI-Q-TOF', 'FT-ICR']) {
      const d = tableValues(`Found m/z,Calculated m/z\n181.0497,181.0495\nCalculated m/z ${how},Found m/z ${how}\n203.0315,203.0321`.split('\n').map((l) => l.split(',')))!;
      expect([d.mz, d.calculated], how).toEqual([[181.0497, 203.0321], [181.0495, 203.0315]]);
    }
  });
  it('iodines and fluorines in brackets on carbons side by side, or after a chlorine, stay in the formula', () => {
    for (const [t, f] of [['CH3CH(I)CH(I)CH2NH3+', 'CH3CHICHICH2NH3+'], ['CH3CH(F)CH(F)CH2NH3+', 'CH3CHFCHFCH2NH3+'], ['[ClCH(I)CH2NH3]+', 'ClCHICH2NH3+']]) expect(parseHrms(`HRMS (ESI) m/z: calcd for ${t} 300.0000`)[2], t).toBe(f);
  });
  it('how a dr was measured is kept whole with a word that starts with “dr” in it', () => {
    const c = parseCompound('1', 'Example', []);
    parseData('94% ee, 10:1 dr (NMR, dry CDCl3).', c);
    expect(JSON.stringify(c)).toContain('NMR, dry CDCl3');
  });
});

describe('outputs of calculations', () => {
  type Atom = [number, number, number, number];
  const WATER: Atom[] = [[8, 0, 0, 0.117], [1, 0, 0.757, -0.469], [1, 0, -0.757, -0.469]], LONGER = WATER.map(([z, x, y, h]): Atom => [z, x, y * 1.1, h]);
  const dashes = ' ' + '-'.repeat(69);
  const orientation = (atoms: Atom[]) => ['                         Standard orientation:', dashes, ' Center     Atomic      Atomic             Coordinates (Angstroms)', ' Number     Number       Type             X           Y           Z', dashes, ...atoms.map(([z, x, y, h], i) => `${i + 1} ${z} 0 ${x.toFixed(6)} ${y.toFixed(6)} ${h.toFixed(6)}`), dashes];
  const DONE = ' Normal termination of Gaussian 16 at Mon Nov  2 06:00:00 2026.';
  const job = (route: string, body: string[], done = true) => [' Entering Gaussian System, Link 0=g16', ' Gaussian, Inc.  All Rights Reserved.', dashes, ` ${route}`, dashes, ...body, ...(done ? [DONE] : [])].join('\n');
  const scf = (e: string) => ` SCF Done:  E(RB3LYP) =  ${e}     A.U. after    9 cycles`;
  const thermal = [' Sum of electronic and thermal Enthalpies=           -76.380000', ' Sum of electronic and thermal Free Energies=        -76.390000'];

  it('a job that stopped before any energy does not say which molecule it is', () => {
    const r = readQmOutput(`${job('#p b3lyp/6-31g(d) nosymm', [' NAtoms=      3', scf('-76.4089533')])}\n${job('#p b3lyp/6-31g(d) nosymm', [' NAtoms=      4'], false)}`, 'a.log')!;
    expect(r.scf).toBe(-76.4089533);
  });
  it('ghost atoms with a number or an isotope in their name are none of the molecule', () => {
    const single = (ghost: string) => readQmOutput(`${job('#p opt freq b3lyp/6-31g(d)', [...orientation(WATER), scf('-76.4089533'), ...thermal])}\n${job('#p b3lyp/6-311g(d) nosymm', [' Charge =  0 Multiplicity = 1', ' O 0. 0. 0.117', ' H 0. 0.757 -0.469', ' H 0. -0.757 -0.469', ` ${ghost} 0. 0. 3.`, '', scf('-76.5')])}`, 'a.log')!;
    for (const g of ['H1-Bq', 'H(Iso=2)-Bq', 'H(Iso=2, Spin=1)-Bq', 'O12-Bq']) expect(single(g).free, g).not.toBeNull();
    expect(single('H').free).toBeNull();
  });
  it('a finished job with another after it has its last geometry', () => {
    const r = readQmOutput(`${job('#p opt b3lyp/6-31g(d)', [...orientation(WATER), scf('-76.4089533'), ...orientation(LONGER)])}\n Link1:  Proceeding to internal job step number  2.\n${job('#p b3lyp/6-311g(d) nosymm', [' Stoichiometry    H2O', scf('-76.5')])}`, 'a.log')!;
    expect(r.atoms[1].y).toBeCloseTo(0.757 * 1.1, 5);
  });
  it('an optimization that stopped has no later step’s geometry for its energy', () => {
    const r = readQmOutput(job('#p opt mp2/6-31g(d)', [scf('-76.01'), ' E2 =    -0.2645323017D+00 EUMP2 =    -0.76275278793D+02', ...orientation(LONGER), scf('-76.02')], false), 'a.log')!;
    expect([r.scf, r.atoms.length]).toEqual([-76.275278793, 0]);
  });
  const orca = (input: string[], body: string[], done = true) => ['                                 * O   R   C   A *', ...input.map((l, i) => `|${String(i + 1).padStart(3)}> ${l}`), ...body, ...(done ? ['                             ****ORCA TERMINATED NORMALLY****'] : [])].join('\n');
  it('an ORCA optimization of an excited state that stopped has the root of the energy taken', () => {
    const states = (root: number, gap: string) => [`CIS/TD-DFT TOTAL ENERGY`, `E(SCF)  =   -76.400000000 Eh`, `DE(CIS) =      ${gap} Eh (Root  ${root})`];
    const r = readQmOutput(orca(['! B3LYP def2-SVP Opt', '%tddft nroots 3 iroot 1 end', '* xyz 0 1', 'O 0 0 0.117', 'H 0 0.757 -0.469', 'H 0 -0.757 -0.469', '*'],
      ['TD-DFT/TDA EXCITED STATES (SINGLETS)', ...states(1, '0.300000000'), 'FINAL SINGLE POINT ENERGY       -76.100000000', ...states(2, '0.400000000'), 'The IROOT now is: 2'], false), 'a.out')!;
    expect([r.scf, r.excitedRoot]).toEqual([-76.1, 1]);
  });
  it('an ORCA $new_job with no coordinates of its own has the charge and spin of the job before it', () => {
    const r = readQmOutput(orca(['! B3LYP def2-SVP', '* xyz 1 2', 'O 0 0 0.117', 'H 0 0.757 -0.469', 'H 0 -0.757 -0.469', '*', '$new_job', '! PBE0 def2-SVP'],
      ['FINAL SINGLE POINT ENERGY       -76.000000000', '$$$$$$$$$$', '$$$  JOB NUMBER  2 $$$', '$$$$$$$$$$', 'FINAL SINGLE POINT ENERGY       -76.100000000']), 'a.out')!;
    expect([r.scf, r.charge, r.multiplicity]).toEqual([-76.1, 1, 2]);
    // (and one whose %coords block says only the spin has the charge of the job before it, not a number of a block after it)
    const own = readQmOutput(orca(['! B3LYP def2-SVP', '* xyz 1 2', 'O 0 0 0.117', 'H 0 0.757 -0.469', 'H 0 -0.757 -0.469', '*', '$new_job', '! PBE0 def2-SVP', '%coords', 'Mult 4', 'coords', 'O 0 0 0.117', 'end', 'end', '%other', 'charge 5', 'end'],
      ['FINAL SINGLE POINT ENERGY       -76.000000000', '$$$$$$$$$$', '$$$  JOB NUMBER  2 $$$', '$$$$$$$$$$', 'FINAL SINGLE POINT ENERGY       -76.100000000']), 'a.out')!;
    expect([own.charge, own.multiplicity]).toEqual([1, 4]);
  });
});

describe('SI projects', () => {
  it('a CIF with one structure is said to have that one', () => {
    const cell = (name: string) => `data_${name}\nloop_\n_atom_site_label\n_atom_site_fract_x\nC1 0.1\n`;
    expect(xrayBlock(cell('one'), 'three').error).toMatch(/Choose its data block “one”$/);
    expect(xrayBlock(cell('one') + cell('two'), 'three').error).toMatch(/Choose one of its data blocks$/);
  });
  it('another program’s rows with merged names go below only as far as there is room', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    type Table = any;
    const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));
    const base: Table = { id: 't-1', header_rows: 1, rows: [['Compound', 'Yield'], ...['A', 'B', 'C'].flatMap((x, i) => [[x, String(10 + i)], [x, String(20 + i)], ['', String(30 + i)], ['', String(40 + i)]])].map((r) => r.map((text) => ({ text }))), columns: ['center', 'center'] };
    for (const r of [1, 5, 9]) { base.rows[r][0].rowspan = 2; base.rows[r + 1][0] = null; }
    squareUp(base); tableIds(base);
    const mine = copy(base), theirs = copy(base);
    mine.rows[1][1].text = '11.5';
    theirs.rows[7][1].text = '98'; theirs.rows[11][1].text = '99';
    delete theirs.chemweave_ids;
    for (let room = 26; room < 52; room += 2) expect((mergeTables(base, mine, theirs, room).table as Table).rows.length * 2, String(room)).toBeLessThanOrEqual(Math.max(32, room));
  });
});

describe('structures in a sheet zoomed far out', () => {
  it('are not made over and over when thousands show at once', () => {
    const style = {} as never, pics = new StructurePictures(() => style);
    const list = Array.from({ length: 9500 }, (_, i) => ({ id: i + 1, contents: {} }) as unknown as Structure);
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
    try {
      for (let pass = 0; pass < 3; pass++) for (const s of list) pics.bitmap(s, 1, true);
      expect(made.canvases).toBe(list.length);
    } finally { now.mockRestore(); }
  });
});
