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
    for (const t of ['MS (ESI+): m/z 185.1 [M+H]+.', 'LRMS (EI) m/z 168 (M+), 153, 115.', 'GC-MS (EI): m/z 168 (100), 153.', 'MS m/z (EI) 168 (100), 153.', 'ESI-MS: m/z 185.1 [M+H]+.', 'LC/MS (ESI): 185.1.', 'UV/Vis (CH2Cl2): λmax = 254, 310 nm.', 'UV-vis (MeCN) λmax 257 nm.', 'HPLC purity: 98.5%.', 'Purity by HPLC: 99.1% (254 nm).', 'EI MS: m/z 168.', 'LREIMS m/z 168 (M+).', 'MALDI-TOF MS: 1234.5.', 'UPLC-MS (ESI): 185.1.', 'MS, m/z (%): 168 (100).', 'Mass spectrum (EI): 168 (100).', 'UV–visible (MeOH): 257 nm.', 'λmax (CH2Cl2) = 254 nm.', 'GC purity: 99%.', 'EI-MS 58.0 [M]+, 43.0 (100).', 'MS 94, 66.']) {
      const c = one(`${C} ${t}`);
      expect(reports(c), t).toEqual([C]);
      expect(c.unrecognised, t).toEqual([t]);
    }
  });
  it('leave an ee or er after them its own value', () => {
    for (const [t, ee] of [['Purity >99%, 98% ee.', '98% ee'], ['HPLC purity >99%, er 97:3.', '97:3 er'], ['Purity >99% (HPLC), 98% ee (HPLC, Chiralcel OD-H).', '98% ee'], ['Purity by HPLC: 99%, 98% ee.', '98% ee'], ['Purity by HPLC: 99% (98% ee).', '98% ee']]) {
      const c = one(`${C} ${t}`);
      expect([c.values.ee?.value, reports(c), c.unrecognised.length], t).toEqual([ee, [C], 1]);
    }
  });
  it('leave the HPLC run they name its column and conditions', () => {
    // (made-up values, read as printed)
    const c = one(`${C} Purity by HPLC (Chiralcel OD-H, hexane/iPrOH 90:10, 1.0 mL/min): 99.3%, tR(major) = 8.2 min, tR(minor) = 9.4 min (98% ee).`);
    expect([c.values.ee?.value, c.values.ee?.column, c.values.ee?.flow, reports(c)]).toEqual(['98% ee', 'Chiralcel OD-H', '1.0', [C]]);
  });
  it('end the bands of an IR spectrum', () => {
    const c = one('IR (ATR): 3030, 1600, 750 cm−1. MS (ESI): 185.1.');
    expect([c.values.ir, c.unrecognised]).toEqual([{ method: 'ATR', bands: '3030, 1600, 750' }, ['MS (ESI): 185.1.']]);
    for (const t of ['νmax (Raman): 1584, 992 cm−1.', 'νmax Raman 1584, 992.', 'UV νmax 25000 cm−1.', 'EI-MS 58.0 [M]+, 43.0 (100).']) {
      const x = one(`IR (ATR): 3030, 1600 cm−1. ${t}`);
      expect([x.values.ir, x.unrecognised], t).toEqual([{ method: 'ATR', bands: '3030, 1600' }, [t]]);
    }
  });
  it('leave an HRMS line and a procedure as they were', () => {
    // (no source needed: read as printed)
    expect(one(`${C} HRMS (ESI) m/z: [M+H]+ calcd for C7H9 93.0699; found 93.0697.`).values.hrms.found).toBe('93.0697');
    const c = read('**Toluene (1).** The mixture was stirred until GC-MS (EI) showed full conversion, MS (4 Å, 1 g) was added, and it was filtered.', C).compounds[0];
    expect([c.procedure.endsWith('filtered.'), reports(c)]).toEqual([true, [C]]);
  });
});

describe('a Raman or UV–vis spectrum', () => {
  it('gives the compound no IR bands', () => {
    for (const t of ['Raman (neat), νmax 1600, 1000 cm−1.', 'UV-vis (MeCN). νmax 25000, 30000 cm−1.']) {
      const c = one(`${C} ${t}`);
      expect([c.values.ir, reports(c), c.unrecognised], t).toEqual([undefined, [C], [t]]);
    }
    // (νmax with no IR before it: on lines of its own, before or after other data)
    for (const label of ['Raman (neat):', 'RAMAN (neat):', 'UV–vis:']) for (const lines of [[label, 'νmax 1600, 1000 cm−1.', H], [H, label, 'νmax 1600, 1000 cm−1.'], [`${H} ${label} νmax 1600, 1000 cm−1.`]]) {
      const c = read('**Toluene (1).** White solid.', ...lines).compounds[0];
      expect([c.values.ir, reports(c)], lines.join(' | ')).toEqual([undefined, [H]]);
      expect(c.original, label).toContain('νmax 1600, 1000');
    }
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
    for (const t of ['EI-MS 92 (100)', 'EI–MS 92 (100)', 'EI-MS 108.1 (100)', 'EI-MS 94.0 [M]+, 66.0 (24)', 'Mass spectrum (EI): 94 (100), 66 (24)', 'LRMS 94.0, 66.0 (24)', 'DART-MS 185 (100)', 'MALDI-TOF MS 1234 (100)', 'ESI(+)-MS 185 (100)', 'MS-ESI 185 (100)', 'Mass (EI) 92 (100)', 'MS 94 [M]•+, 66 (24)', 'MS 93 [M − H]− (100)', 'MS 94 (100)', 'MS 94, 66 (24)']) expect(ids(read('**Toluene (1)**', H, t, C)), t).toEqual([['1', 'Toluene']]);
  });
});

describe('names that look a little like a spectrum', () => {
  it('still start a compound', () => {
    for (const name of ['1-Acetoxy-1λ3-benzo[d][1,2]iodaoxol-3(1H)-one', 'Phenyl-λ3-iodanediyl diacetate', 'Disperse Red, 60', 'Polysorbate, 80', 'MS-275', 'MS 275', 'MS 275, HDAC inhibitor', 'Platinum/zirconia', 'Poly(ethylene glycol), 400', 'Triton X-100', '5,15-Diphenylporphyrin']) expect(ids(read('**Toluene (1)**', H, `**${name} (2)**`, C)), name).toEqual([['1', 'Toluene'], ['2', name]]);
  });
});

describe('the enantiomers of one compound', () => {
  it('have the centers of their own IDs, also where the locant is the number', () => {
    const two = read('**1-Phenylethanol ((2R)-2)**', H, '**1-Phenylethanol ((2S)-2)**', C);
    expect(two.compounds.map((c) => [c.cid, reports(c)])).toEqual([['(2R)-2', [H]], ['(2S)-2', [C]]]);
  });
});

describe('IR lines', () => {
  it('with ν̃ or ṽ, and with cm−1 in the brackets or after a slash', () => {
    for (const t of ['IR (film): ν̃ = 3030, 1600, 750 cm−1.', 'IR (film): ṽ 3030, 1600, 750 cm−1.', 'IR (film) ν̃max/cm−1 3030, 1600, 750.', 'IR (film, cm−1) 3030, 1600, 750.', 'IR (film, cm-1): νmax 3030, 1600, 750.', 'IR (film): νmax/cm−1 3030, 1600, 750.', 'IR (film) νmax (cm−1): 3030, 1600, 750.', 'IR (film, ν̃/cm−1) 3030, 1600, 750.', 'IR (film), νmax 3030, 1600, 750 cm−1.']) {
      const c = one(`${t} ${C}`);
      expect([c.values.ir, c.unrecognised, reports(c)], t).toEqual([{ method: 'film', bands: '3030, 1600, 750' }, [], [C]]);
    }
    // (with no IR before it, it may be another spectrum's: kept as text, and not in the NMR report)
    const c = one(`${C} νmax 3030, 1600, 750 cm−1.`);
    expect([c.values.ir, reports(c), c.unrecognised]).toEqual([undefined, [C], ['νmax 3030, 1600, 750 cm−1.']]);
    for (const t of ['Stokes shift Δνmax = 5000 cm−1.', 'Raman (neat): νmax/cm−1 3000, 1600.']) expect(one(`${C} ${t}`).values.ir, t).toBeUndefined();
    expect(one(`${H} IR (KBr, 4000–400 cm−1), νmax 3030, 1600, 750.`).values.ir.bands).toContain('3030, 1600, 750');
    expect(one(`IR (cm−1) 3030, 1600, 750. ${C}`).values.ir).toEqual({ bands: '3030, 1600, 750' });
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
