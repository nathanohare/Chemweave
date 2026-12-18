// NMR, properties and analysis lows (batch issue 1305). Each describe is one fix; its tests fail on
// the code before it. Peak lists and rows are made up here in code. Nothing here is a chemistry
// value from the program's own output: the solvent names are the standard deuterated solvents
// (Gottlieb, Kotlyar, Nudelman, J. Org. Chem. 1997, 62, 7512; Fulmer et al., Organometallics 2010,
// 29, 2176), and shifts, counts and Hz values are typed in by hand.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { checkData, parsePeakLists } from '../src/chem/nmr/check';
import { peakCount, peakMultiplicity } from '../src/chem/nmr/peak-details';
import { isNmrSolventName, looksDeuterated, matchSolvent, namesSolvent, nmrSolventOf } from '../src/chem/nmr/known-peaks';
import * as siNmr from '../src/si/nmr';
import { formatNmr, plain } from '../src/si/format';
import type { Run } from '../src/si/markup';
import { siText, solventNote } from '../src/ui/nmr-panel';
import { plainFixed } from '../src/ui/minus-text';
import { nmrRangeMessage, nmrRangeProblems } from '../src/ui/nmr-settings';

describe('SI Project checks: a peak whose multiplicity is not its first bracket part', () => {
  it('reads "(9H, s)" and "(2H, d, J = 8 Hz)" as s and d, as Check NMR Data does', () => {
    const p = (details: string) => ({ shift: 1.0, end: null, details });
    expect(siNmr.multiplicity(p('9H, s'))).toBe('s');
    expect(siNmr.multiplicity(p('2H, d, J = 8 Hz'))).toBe('d');
    expect(siNmr.multiplicity(p('s, 9H'))).toBe('s');
    expect(siNmr.multiplicity(p('s9H'))).toBe('s');
    // the same peaks in Check NMR Data
    const [list] = parsePeakLists('1H NMR (400 MHz, CDCl3) δ 1.00 (9H, s), 7.00 (2H, d, J = 8 Hz).');
    expect(list.peaks.map((x) => x.mult)).toEqual(['s', 'd']);
  });
  it('lets a "(9H, s)" peak count as a singlet for the impurity test', () => {
    // 1.56 ppm is water in CDCl3 (Fulmer et al., Organometallics 2010, 29, 2176, Table 1)
    const [peak] = siNmr.peaks('1H NMR (400 MHz, CDCl3) δ 1.56 (2H, s).');
    const mult = siNmr.multiplicity(peak), singlet = mult === 's' || mult === 'br s';
    expect(singlet).toBe(true);
    expect(siNmr.impurityMatch('CDCl3', '1H', peak.shift, singlet, siNmr.defaultImpurityTable())).toMatch(/water/);
  });
});

describe('SI Project checks: the multiplicity words Check NMR Data reads', () => {
  const p = (details: string) => ({ shift: 1.0, end: null, details });
  it('reads singlet, br.s, broad s, s br, s(br) and bs as the same singlets in both readers', () => {
    const want: [string, string][] = [['9H, singlet', 's'], ['1H, br.s', 'br s'], ['1H, broad s', 'br s'], ['1H, s br', 's'], ['1H, s(br)', 's'], ['2H, bs', 'br s'], ['2H, BS', 'br s']];
    for (const [details, mult] of want) {
      expect(siNmr.multiplicity(p(details)), details).toBe(mult);
      expect(peakMultiplicity(details), details).toBe(mult);
      const [list] = parsePeakLists(`1H NMR (400 MHz, CDCl3) δ 1.00 (${details}).`);
      expect(list.peaks[0].mult, details).toBe(mult);
    }
  });
  it('gives none, not the first part, when no part is a multiplicity', () => {
    expect(siNmr.multiplicity(p('t-Bu, 9H'))).toBe('');
    expect(parsePeakLists('1H NMR (400 MHz, CDCl3) δ 1.00 (t-Bu, 9H).')[0].peaks[0].mult).toBeUndefined();
    expect(siNmr.multiplicity(p('2H'))).toBe('');
  });
  it('lets "(1H, broad s)" and "(2H, bs)" count as singlets for the impurity test', () => {
    // 1.56 ppm is water in CDCl3 (Fulmer et al., Organometallics 2010, 29, 2176, Table 1)
    for (const details of ['2H, broad s', '2H, bs', '2H, singlet']) {
      const peak = siNmr.peaks(`1H NMR (400 MHz, CDCl3) δ 1.56 (${details}).`)[0];
      const m = siNmr.multiplicity(peak);
      expect(m === 's' || m === 'br s', details).toBe(true);
    }
  });
});

describe('Peak count: a J label with a no-break space around its dash', () => {
  it('does not read the 1 of "J 19F –1H" as a count of hydrogens', () => {
    const nb = ' ';
    expect(peakCount(`dt, J 19F${nb}–1H = 47.4 Hz, 2H`, 'H')).toBe(2);
    expect(peakCount(`dt, J 19F –${nb}1H = 47.4 Hz, 2H`, 'H')).toBe(2);
    expect(peakCount(`dt, J1H${nb}–${nb}19F = 47.4 Hz, 2H`, 'H')).toBe(2);
  });
  it('reads the same count for spaces and dashes of every kind, in both readers', () => {
    // thin space U+2009, narrow no-break space U+202F, minus sign U+2212, non-breaking hyphen U+2011, full-width hyphen-minus U+FF0D
    for (const label of ['J 19F\u00a0–\u00a01H', 'J 19F\u2009–\u20091H', 'J 19F\u202f–\u202f1H', 'J 19F−1H', 'J 19F\u20111H', 'J 19F－1H']) {
      const text = `1H NMR (400 MHz, CDCl3) δ 6.00 (dt, ${label} = 47.4 Hz, 2H).`;
      expect(siNmr.integration(siNmr.peaks(text)[0]), label).toBe(2);
      expect(parsePeakLists(text)[0].peaks[0].n, label).toBe(2);
    }
  });
  it('reads the same count in the SI Project checks and Check NMR Data', () => {
    const text = '1H NMR (400 MHz, CDCl3) δ 6.00 (dt, J 19F –1H = 47.4 Hz, 2H).';
    expect(siNmr.integration(siNmr.peaks(text)[0])).toBe(2);
    expect(parsePeakLists(text)[0].peaks[0].n).toBe(2);
  });
});

describe('Check NMR Data: the part of a peak left unmatched is a fraction of an H', () => {
  it('says "0.7H of its 1.7H has no match", not "have"', () => {
    const [list] = parsePeakLists('1H NMR (400 MHz, CDCl3) δ 1.50 (s, 1.7H).');
    const r = checkData(list, [{ shift: 1.5, spread: 0.3, n: 1, label: 'H1' }]);
    const bad = r.findings.filter((f) => f.severity === 'bad').map((f) => f.text);
    expect(bad).toHaveLength(1);
    expect(bad[0]).toMatch(/0\.7H of its 1\.7H has no match/);
  });
});

describe('Predicted NMR text: a shift that rounds to zero', () => {
  const hit = (value: number) => ({ value, spread: 0.1, n: 1, radius: 2 });
  it('prints no minus sign on a 13C or 19F shift of -0.04 ppm', () => {
    const rows = [
      { atoms: [0], label: '1', numbers: [1], c13: hit(-0.04), h1: null, hCount: 0 },
      { atoms: [1], label: '2', numbers: [2], c13: null, h1: null, hCount: 0, x: hit(-0.03), xNuc: '19F' },
    ];
    const si = siText(rows as unknown as Parameters<typeof siText>[0], 'CDCl3');
    expect(si).not.toMatch(/-0\.0\b/);
    expect(si).toMatch(/δ 0\.0[;.]/);
  });
  it('keeps the sign of a shift that does not round to zero, and writes none on zero', () => {
    expect(plainFixed(-0.04, 1)).toBe('0.0');
    expect(plainFixed(-0.04, 2)).toBe('-0.04');
    expect(plainFixed(-12.34, 1)).toBe('-12.3');
    expect(plainFixed(0, 2)).toBe('0.00');
  });
});

describe('Solvent names: Check NMR Data and the SI Project checks agree', () => {
  it('names the same solvent for every spelling the SI Project checks know', () => {
    const wrong: string[] = [];
    for (const [name, list] of Object.entries(siNmr.SOLVENT_NAMES)) {
      for (const alias of list) if (nmrSolventOf(alias) !== name) wrong.push(`${alias} -> ${nmrSolventOf(alias)}, not ${name}`);
    }
    expect(wrong).toEqual([]);
  });
  it('reads nitromethane-d3 in a Check NMR Data header', () => {
    expect(parsePeakLists('1H NMR (400 MHz, CD3NO2) δ 2.05 (s, 3H).')[0].solvent).toBe('CD3NO2');
    expect(parsePeakLists('1H NMR (400 MHz, nitromethane-d3) δ 2.05 (s, 3H).')[0].solvent).toBe('CD3NO2');
  });
  it('reads the bracket spellings journals use in the SI Project checks', () => {
    expect(siNmr.solventOf('1H NMR (400 MHz, [D6]acetone) δ 2.05 (s, 3H).')).toBe('acetone-d6');
    expect(siNmr.solventOf('1H NMR (400 MHz, [D4]methanol) δ 2.05 (s, 3H).')).toBe('CD3OD');
    expect(siNmr.solventOf('1H NMR (400 MHz, [D8]THF) δ 2.05 (s, 3H).')).toBe('THF-d8');
  });
});

describe('Hz and MHz written in capitals in SI text', () => {
  it('spaces "245HZ" and reads "400 MHZ" as a frequency', () => {
    const runs: Run[] = [{ text: 'δ 3.50 (d, J = 245HZ, 1H)' }];
    expect(plain(formatNmr(runs))).toContain('245 Hz');
    expect(plain(formatNmr(runs))).not.toContain('HZ');
    expect(plain(formatNmr([{ text: 'δ (400mhz, CDCl3)' }]))).toContain('400 MHz');
    expect(siNmr.frequency('1H NMR (400 MHZ, CDCl3) δ 1.0 (s, 3H)')).toBe(400);
    expect(siNmr.frequency('1H NMR (400mhz, CDCl3) δ 1.0 (s, 3H)')).toBe(400);
  });
});

describe('NMR Settings: a range with two problems', () => {
  it('lists both for 1H 1200 to 900: the order and the distance from 0', () => {
    expect([...nmrRangeProblems('1200', '900')].sort()).toEqual(['far', 'order']);
    expect(nmrRangeProblems('-0.5', '10')).toEqual([]);
    expect(nmrRangeProblems('10', '-0.5')).toEqual(['order']);
  });
  it('calls an empty box a missing number, not an order problem', () => {
    expect(nmrRangeProblems('', '10')).toEqual(['number']);
    expect(nmrRangeProblems('-0.5', 'abc')).toEqual(['number']);
    expect(nmrRangeMessage([], [], ['1H'])).toMatch(/¹H range wasn't changed: both ends must be numbers/);
    expect(nmrRangeMessage([], [], ['1H'])).not.toMatch(/first number must be lower/);
  });
  it('says a far end is far even when the other end is empty, and takes Infinity as far', () => {
    expect(nmrRangeProblems('', '5000')).toEqual(['number', 'far']);
    expect(nmrRangeProblems('-5000', '')).toEqual(['number', 'far']);
    expect(nmrRangeProblems('-0.5', '1e400')).toEqual(['far']);
    expect(nmrRangeProblems('-1e400', '10')).toEqual(['far']);
    expect(nmrRangeProblems('abc', '10')).toEqual(['number']);
  });
  it('joins the reasons for one nucleus in one sentence', () => {
    const text = nmrRangeMessage(['1H'], ['1H']);
    expect(text).toBe("The ¹H range wasn't changed: the first number must be lower than the second, and each end must be within 1000 ppm of 0.");
    expect(nmrRangeMessage(['1H'], ['13C'])).toMatch(/^The ¹H range wasn't changed: the first number must be lower than the second\. The ¹³C range wasn't changed: each end/);
    expect(nmrRangeMessage([], [])).toBe('');
  });
});

describe('Hz written in capitals in J values', () => {
  it('reads every value of "J = 8.3 HZ, 2.0 Hz" in the SI Project checks', () => {
    expect(siNmr.couplings('J = 8.3 HZ, 2.0 Hz').map((c) => c.value)).toEqual([8.3, 2]);
    expect(siNmr.couplings('J = 8.3 hz and 2.0 HZ').map((c) => c.value)).toEqual([8.3, 2]);
  });
  it('reads both J of "(d, J = 15.9 Hz, 7.1 HZ, 2H)" in Check NMR Data', () => {
    const [list] = parsePeakLists('1H NMR (400 MHz, CDCl3) δ 6.00 (d, J = 15.9 Hz, 7.1 HZ, 2H).');
    expect(list.peaks[0].j).toEqual([15.9, 7.1]);
    expect(list.peaks[0].n).toBe(2);
  });
  it('reads "15.9 hz and 7.1 hz" and a lower-case MHz in a bracket', () => {
    const [list] = parsePeakLists('1H NMR (400 MHz, CDCl3) δ 6.00 (dd, J = 15.9 hz and 7.1 hz, 1H).');
    expect(list.peaks[0].j).toEqual([15.9, 7.1]);
    // a lower-case "mhz" in a header is a frequency, as MHz is, so a list of whole-number shifts
    // is one list under either spelling (a decimal frequency is no decimal shift)
    const two = (mhz: string) => parsePeakLists(`1H NMR (400.13 ${mhz}, CDCl3) δ 7 (s, 1H). 1H NMR (400.13 ${mhz}, CDCl3) δ 2 (s, 3H).`).length;
    expect(two('mhz')).toBe(two('MHz'));
  });
});

describe('Peak details: a multiplicity reader shared by both sides', () => {
  it('exports one reader that gives the same word for the same details', () => {
    expect(peakMultiplicity('2H, d, J = 8 Hz')).toBe('d');
    expect(peakMultiplicity('doublet of doublets, 1H')).toBe('dd');
    expect(peakMultiplicity('app t, J = 7 Hz')).toBe('app t');
  });
});

describe('Solvent names: deuterated spellings and plain names', () => {
  it('does not call D-glucose or d-limonene a deuterated name', () => {
    // D-glucose and d-limonene: the d- is a stereodescriptor (dextrorotatory), not deuterium
    expect(looksDeuterated('D-glucose')).toBe(false);
    expect(looksDeuterated('d-limonene')).toBe(false);
    expect(isNmrSolventName('d-limonene')).toBe(false);
  });
  it('still reads d6-acetone, d8-THF and d-chloroform as deuterated', () => {
    expect(looksDeuterated('d6-acetone')).toBe(true);
    expect(looksDeuterated('d8-THF')).toBe(true);
    expect(looksDeuterated('d-chloroform')).toBe(true);
    expect(isNmrSolventName('d-chloroform')).toBe(true);
  });
  it('does not take methanol-d (CH3OD, one deuterium) for CD3OD in a table or a column, only in a report header', () => {
    // The maintainer decided (2026-12) that a report header giving methanol-d is read as methanol-d4 with a
    // note asking whether methanol-d4 was meant; a shift table's column or solvent cell is not, as before.
    // (methanol-d is CH3OD, methanol-d4 is CD3OD: IUPAC, "Nomenclature of Organic Chemistry", Section H,
    // Isotopically Modified Compounds, Pure Appl. Chem. 1979, 51, 353; the suffix -d4 counts the deuteriums.)
    expect(nmrSolventOf('methanol-d')).toBeNull();
    expect(nmrSolventOf('methanol-d4')).toBe('CD3OD');
    expect(isNmrSolventName('methanol-d')).toBe(false);
    expect(namesSolvent('1H methanol-d')).toBe(false);
    expect(matchSolvent(['methanol-d'], 'CD3OD')).toBeNull();
    expect(siNmr.canonicalSolvent('methanol-d')).toBe('methanol-d');
    expect(siNmr.SOLVENT_NAMES.CD3OD).not.toContain('methanol-d');
    expect(siNmr.solventOf('1H NMR (400 MHz, methanol-d) δ 2.05 (s, 3H).')).toBe('CD3OD');
    expect(siNmr.solventAssumption('1H NMR (400 MHz, methanol-d) δ 2.05 (s, 3H).')).toContain('Check whether methanol-d₄ was meant');
    // (not from a bare mention in the text)
    expect(siNmr.solventOf('1H NMR δ 2.05 (s, 3H), in methanol-d.')).toBe('');
  });
});

describe('NMR panel: the note when a list is in another solvent', () => {
  it('says to select the solvent only when the prediction can use it', () => {
    expect(solventNote('DMSO-d6', 'CDCl3')).toBe('The list is in DMSO-d₆; the prediction is for CDCl₃. Select DMSO-d₆ above so they match.');
    const other = solventNote('CD3NO2', 'CDCl3')!;
    expect(other).toMatch(/The list is in CD₃NO₂;/);
    expect(other).toMatch(/The prediction can't use CD₃NO₂\.$/);
    expect(other).not.toMatch(/Select/);
    expect(solventNote('cdcl3', 'CDCl3')).toBeUndefined();
    expect(solventNote(undefined, 'CDCl3')).toBeUndefined();
  });
});
