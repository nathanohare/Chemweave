// Import SI on compound paragraphs as papers print them. The values are made up for the test
// and only read back (no source needed: read as printed).
import { describe, expect, it } from 'vitest';
import { parseMarkup } from '../src/si/markup';
import { readPeaks } from '../src/si/nmr';
import * as I from '../src/si/si-import';
import * as Rd from '../src/si/si-import-read';

const para = (markup: string): Rd.Para => ({ ...Rd.newPara(Rd.mergeRuns(parseMarkup(markup)[0]?.runs ?? [])) });
const read = (...lines: string[]): I.ImportPlan => I.analyse(lines.map(para));
const H = '1H NMR (400 MHz, CDCl3) δ 7.40 (m, 5H), 2.10 (s, 3H).', C = '13C NMR (101 MHz, CDCl3) δ 140.1, 128.5, 21.0.';
const one = (data: string): I.ImportedCompound => read(`**Toluene (1).** White solid. ${data}`).compounds[0];
const ids = (plan: I.ImportPlan): [string, string][] => plan.compounds.map((c) => [c.cid, c.name]);
const reports = (c: I.ImportedCompound): string[] => (c.values.nmr ?? []).map((r: { text: string }) => r.text);

describe('mass spectra, UV spectra and purities', () => {
  it('end the NMR report before them and are kept as text', () => {
    for (const t of ['MS (ESI+): m/z 185.1 [M+H]+.', 'LRMS (EI) m/z 168 (M+), 153, 115.', 'GC-MS (EI): m/z 168 (100), 153.', 'MS m/z (EI) 168 (100), 153.', 'ESI-MS: m/z 185.1 [M+H]+.', 'LC/MS (ESI): 185.1.', 'UV/Vis (CH2Cl2): λmax = 254, 310 nm.', 'UV-vis (MeCN) λmax 257 nm.', 'HPLC purity: 98.5%.', 'Purity by HPLC: 99.1% (254 nm).']) {
      const c = one(`${C} ${t}`);
      expect(reports(c), t).toEqual([C]);
      expect(c.unrecognised, t).toEqual([t]);
    }
  });
  it('leave an ee or er after them its own value', () => {
    for (const [t, ee] of [['Purity >99%, 98% ee.', '98% ee'], ['HPLC purity >99%, er 97:3.', '97:3 er'], ['Purity >99% (HPLC), 98% ee (HPLC, Chiralcel OD-H).', '98% ee'], ['Purity by HPLC: 99%, 98% ee.', '98% ee']]) {
      const c = one(`${C} ${t}`);
      expect([c.values.ee?.value, reports(c), c.unrecognised.length], t).toEqual([ee, [C], 1]);
    }
  });
  it('end the bands of an IR spectrum', () => {
    const c = one('IR (ATR): 3030, 1600, 750 cm−1. MS (ESI): 185.1.');
    expect([c.values.ir, c.unrecognised]).toEqual([{ method: 'ATR', bands: '3030, 1600, 750' }, ['MS (ESI): 185.1.']]);
  });
  it('leave an HRMS line and a procedure as they were', () => {
    // (no source needed: read as printed)
    expect(one(`${C} HRMS (ESI) m/z: [M+H]+ calcd for C7H9 93.0699; found 93.0697.`).values.hrms.found).toBe('93.0697');
    const c = read('**Toluene (1).** The mixture was stirred until GC-MS (EI) showed full conversion, MS (4 Å, 1 g) was added, and it was filtered.', C).compounds[0];
    expect([c.procedure.endsWith('filtered.'), reports(c)]).toEqual([true, [C]]);
  });
});

describe('a mass spectrum on a line of its own', () => {
  it('that ends in a number in brackets is no compound', () => {
    for (const t of ['MS (EI, 70 eV): m/z (%) 168 (M+, 100), 153 (25), 115 (10).', 'LRMS (EI): 168 (100), 153 (25), 115 (10).', '**GC-MS** (EI): m/z (%) = 168 (100) [M]+, 153 (25), 115 (10).', 'EI-MS m/z 168 (100), 115 (10)', 'EI-MS 168 (100), 115 (10).']) {
      const plan = read(`**Toluene (1).** White solid. ${H}`, t, C);
      expect(ids(plan), t).toEqual([['1', 'Toluene']]);
      expect(reports(plan.compounds[0]), t).toEqual([H, C]);
      expect(plan.compounds[0].unrecognised.join(' '), t).toContain('115 (10)');
    }
  });
});

describe('“Synthesis of …” headings', () => {
  const body = ['To a flask was added 1 (10 mg). The mixture was stirred.', `Yellow oil (20 mg, 50%). ${H}`];
  it('start a compound', () => {
    for (const [t, name] of [['Synthesis of 4-methylbiphenyl (2)', '4-methylbiphenyl'], ['Preparation of 4-Methylbiphenyl (2).', '4-Methylbiphenyl'], ['2.1. Synthesis of 4-methylbiphenyl (2)', '4-methylbiphenyl'], ['Synthesis of compound 2', '']]) {
      const plan = read(`**Toluene (1).** White solid. ${C}`, `**${t}**`, ...body);
      expect(ids(plan), t).toEqual([['1', 'Toluene'], ['2', name]]);
      expect([plan.compounds[1].values.yield?.percent, reports(plan.compounds[1])], t).toEqual(['50', [H]]);
    }
  });
  it('start one in running text too', () => {
    const plan = read('Synthesis of 4-methylbiphenyl (2). Yellow oil (20 mg, 50%).', H);
    expect([ids(plan), reports(plan.compounds[0])]).toEqual([[['2', '4-methylbiphenyl']], [H]]);
  });
  it('keep their data where the other heading has none, or is of another compound with that number', () => {
    const plan = read('**Preparation of 4-methylbiphenyl (2)**', body[1], '**Copies of NMR spectra**', '**4-Methylbiphenyl (2)**');
    expect([plan.compounds.map((c) => c.keep), reports(plan.compounds[0])]).toEqual([[true, false], [H]]);
    const two = read(`**3-Methylphenol (2).** Colorless oil. ${H}`, '**Preparation of 4-methylbiphenyl (2)**', body[1]);
    expect([ids(two), two.compounds[1].warnings.join()]).toEqual([[['2', '3-Methylphenol'], ['2', '4-methylbiphenyl']], 'The ID 2 is used by another compound of this SI too.']);
  });
  it('are text where the compound has its own heading, with nothing lost or twice', () => {
    for (const lines of [['**Synthesis of 4-methylbiphenyl (2)**', body[0]], [`**Synthesis of 4-methylbiphenyl (2).** ${body[0]}`]]) {
      const plan = read(...lines, '**4-Methylbiphenyl (2).** ' + body[1]);
      expect(ids(plan)).toEqual([['2', '4-Methylbiphenyl']]);
      expect([plan.compounds[0].keep, plan.other.map(Rd.paraText).join(' ')]).toEqual([true, `Synthesis of 4-methylbiphenyl (2)${lines.length > 1 ? '' : '.'} ${body[0]}`]);
    }
  });
  it('of a group of compounds stay section headings', () => {
    for (const t of ['Synthesis of starting materials', 'Synthesis of the ligands (Table 2)', 'Synthesis of 2-aryl ketones from aldehydes (2)']) expect(read(`**${t}**`, body[0]).compounds, t).toEqual([]);
  });
});

describe('IR lines', () => {
  it('with ν̃ or ṽ, and with cm−1 in the brackets or after a slash', () => {
    for (const t of ['IR (film): ν̃ = 3030, 1600, 750 cm−1.', 'IR (film): ṽ 3030, 1600, 750 cm−1.', 'IR (film) ν̃max/cm−1 3030, 1600, 750.', 'IR (film, cm−1) 3030, 1600, 750.', 'IR (film, cm-1): νmax 3030, 1600, 750.', 'νmax (film)/cm−1 3030, 1600, 750.', 'νmax (film) 3030, 1600, 750 cm−1.']) {
      const c = one(`${t} ${C}`);
      expect([c.values.ir, c.unrecognised, reports(c)], t).toEqual([{ method: 'film', bands: '3030, 1600, 750' }, [], [C]]);
    }
    expect(one(`${C} νmax 3030, 1600, 750 cm−1.`).values.ir).toEqual({ bands: '3030, 1600, 750' });
    for (const t of ['Stokes shift Δνmax = 5000 cm−1.', 'Raman (neat): νmax/cm−1 3000, 1600.']) expect(one(`${C} ${t}`).values.ir, t).toBeUndefined();
    expect(one(`IR (cm−1) 3030, 1600, 750. ${C}`).values.ir).toEqual({ bands: '3030, 1600, 750' });
  });
});

describe('the HPLC line of an ee', () => {
  it('keeps an eluent written as a ratio of solvents', () => {
    for (const e of ['hexane/i-PrOH = 95/5', 'hexane:i-PrOH = 90:10', 'n-hexane/2-propanol 90/10', 'hexanes:iPrOH (95:5)', '95:5 hexanes/iPrOH', 'hexane/EtOH/DEA = 90/10/0.1', 'hexane/isopropanol, 80/20', 'hexane/i-PrOH (v/v) = 95:5', 'hexane/i-PrOH = 95/5 + 0.1% DEA']) expect(one(`HPLC (Chiralcel OD-H, ${e}, 1.0 mL/min, 210 nm): tR (major) = 10.5 min, tR (minor) = 8.7 min, 90% ee.`).values.ee, e)
      .toEqual({ value: '90% ee', method: 'HPLC', column: 'Chiralcel OD-H', eluent: e, flow: '1.0', wavelength: '210', t_major: '10.5', t_minor: '8.7' });
    expect(one('SFC (Chiralpak IA, CO2/MeOH = 95:5, 3.0 mL/min, 220 nm): 90% ee.').values.ee.eluent).toBe('CO2/MeOH = 95:5');
  });
  it('takes no other ratio for the eluent', () => {
    for (const t of ['HPLC (Chiralcel OD-H, 1.0 mL/min): S/R = 97:3 er.', 'HPLC (Chiralcel OD-H): er 97:3.', 'HPLC (Chiralcel OD-H): major/minor = 97/3, 94% ee.', 'ee 90% (HPLC, Chiralcel OD-H). Purified on silica (hexane/EtOAc = 4:1).']) expect(one(t).values.ee.eluent, t).toBeUndefined();
  });
  it('reads “tmajor = 10.1 min, tminor = 12.2 min”', () => {
    for (const t of ['tmajor = 10.1 min, tminor = 12.2 min', 't_major = 10.1 min, t_minor = 12.2 min', 't(major) = 10.1 min, t(minor) = 12.2 min']) { const { ee } = one(`HPLC (Chiralpak AD-H, 5% iPrOH/hexanes, 1.0 mL/min): ${t}, 90% ee.`).values; expect([ee.t_major, ee.t_minor], t).toEqual(['10.1', '12.2']); }
  });
});

describe('the NMR check', () => {
  it('takes no count of a note after the list for a peak', () => {
    const shifts = (t: string): number[] => readPeaks(t).peaks.map((p) => p.shift);
    for (const t of ['12 of 13 carbons observed.', '2 quaternary carbons missing due to overlap.']) expect(shifts(`${C} ${t}`), t).toEqual([140.1, 128.5, 21]);
    for (const t of ['1 exchangeable proton was not observed.', '2 OH not observed.']) expect(shifts(`${H} ${t}`), t).toEqual([7.4, 2.1]);
    expect(shifts('13C NMR (101 MHz, CDCl3) δ 171, 128, 21 (CH3), 14.')).toEqual([171, 128, 21, 14]);
    expect(shifts('13C NMR (101 MHz, CDCl3) δ 170, 30, 21 overlapped, 14.')).toEqual([170, 30, 21, 14]);
    expect(shifts('1H NMR (400 MHz, CDCl3) δ 7 (m, 5H), 2 broad s, 1 (s, 3H).')).toEqual([7, 2, 1]);
  });
});

describe('the found mass of an HRMS line', () => {
  it('is read before “calcd” or “found”, and after “obs.”', () => {
    // (no source needed: read as printed)
    for (const t of ['HRMS (ESI): m/z = 169.1010 [M+H]+ (calcd. 169.1012).', 'HRMS (ESI) m/z: 169.1010 [M+H]+ (calcd for C13H13+: 169.1012).', 'HRMS (ESI): calc. for C13H13 [M+H]+ 169.1012; obs. 169.1010.', 'HRMS (ESI) calcd for C13H13 [M+H]+ 169.1012, 169.1010 found.']) {
      const c = one(t);
      expect([c.values.hrms.found, c.hrms_calcd, c.values.hrms.adduct, c.warnings], t).toEqual(['169.1010', '169.1012', '[M+H]+', []]);
    }
  });
  it('is never the calculated one', () => {
    // (no source needed: read as printed)
    for (const t of ['HRMS (EI) calcd for C13H12 168.0934 found M+ 168.0930.', 'HRMS (ESI) calcd 169.1012 found (M+H)+ 169.1010.', 'HRMS (ESI) calcd. 169.1012 found. 169.1010.', 'HRMS (ESI) m/z 169.1012 (calculated), 169.1010 (experimental).', 'HRMS (ESI) exact mass 169.1012 calculated for C13H13.', 'HRMS (ESI): [M+H]+ 169.1012 calcd for C13H13 169.1012, found not detected.', 'HRMS (ESI): m/z 169.1012 [M+H]+ calcd; 169.1010 obs.']) expect(['169.1010', undefined], t).toContain(one(t).values.hrms?.found);
  });
  it('stays missing where only one mass is printed, or two before “calcd”', () => {
    // (no source needed: read as printed)
    for (const t of ['HRMS (ESI) m/z [M+H]+ calcd for C13H13 169.1012.', 'HRMS (ESI) m/z 169.1010, 191.0830 (calcd for C13H13 169.1012).']) expect([one(t).values.hrms.found, one(t).warnings], t).toEqual([undefined, expect.arrayContaining(['HRMS: no found m/z was recognized.'])]);
  });
});

describe('what stands after an NMR report', () => {
  it('a label with brackets is the next report’s', () => {
    for (const [a, b] of [['Major diastereomer', 'Minor diastereomer (selected signals)'], ['Major rotamer (60%)', 'Minor rotamer (40%)'], ['Major rotamer', 'Minor rotamer (25 °C)'], ['Major isomer (E)', 'Minor isomer (selected, 2.1:1)']]) {
      const c = one(`${a}: ${H} ${b}: 1H NMR (400 MHz, CDCl3) δ 2.20 (s, 3H).`);
      expect([c.values.nmr.map((r: { label: string }) => r.label), reports(c)[0], c.unrecognised], a).toEqual([[a.replace('M', 'm'), b.replace('M', 'm')], H, []]);
    }
  });
  it('a TLC line keeps its eluent', () => {
    const c = one(`${H} TLC (hexanes): Rf 0.45.`);
    expect([c.values.rf.value, JSON.stringify(c).includes('hexanes')]).toEqual(['0.45', true]);
  });
  it('a sentence about the literature is whole, and a formula and mass pasted from a drawing are text', () => {
    for (const t of ['The spectral data match those reported.', 'These data match those reported.', 'All data are in accordance with the literature.', 'The characterization data were consistent with the literature.']) expect([one(`${H} ${t}`).values.references?.text, reports(one(`${H} ${t}`))], t).toEqual([t, [H]]);
    const c = one(`${H} Chemical Formula: C7H8. Exact Mass: 92.0626.`); // no source needed: kept as text
    expect([reports(c), c.unrecognised.join(' ')]).toEqual([[H], 'Chemical Formula: C7H8. Exact Mass: 92.0626.']);
  });
});

describe('a heading with a raised reference number', () => {
  it('starts a compound, and a warning names the reference', () => {
    for (const t of ['**4-Methylbiphenyl (3a)**^{1}', '**4-Methylbiphenyl (3a).**^{1} White solid.', '**4-Methylbiphenyl (3a)^{1}.** White solid.']) {
      const plan = read(t, H);
      expect([ids(plan), reports(plan.compounds[0]), plan.compounds[0].warnings], t).toEqual([[['3a', '4-Methylbiphenyl']], [H], ['The heading cites reference 1, which is not imported.']]);
    }
    for (const [t, nucleus] of [['**Toluene (1)** ^{1}H NMR (400 MHz, CDCl3) δ 7.40 (m, 5H).', '1H'], ['**Toluene (1):**^{13}C{^{1}H} NMR (101 MHz, CDCl3) δ 140.1.', '13C']]) expect([read(t).compounds[0].values.nmr?.[0].nucleus, read(t).compounds[0].warnings], t).toEqual([nucleus, []]);
    expect(read('**4-Methylbiphenyl (3a).** White solid. The ^{1}H signals were broad.', H).compounds[0].warnings).toEqual([]);
  });
});
