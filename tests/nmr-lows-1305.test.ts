// NMR, properties and analysis lows (batch issue 1305). Each describe is one fix; its tests fail on
// the code before it. Peak lists and rows are made up here in code. Nothing here is a chemistry
// value from the program's own output: the solvent names are the standard deuterated solvents
// (Gottlieb, Kotlyar, Nudelman, J. Org. Chem. 1997, 62, 7512; Fulmer et al., Organometallics 2010,
// 29, 2176), and shifts, counts and Hz values are typed in by hand.
import { describe, expect, it } from 'vitest';
import { checkData, parsePeakLists } from '../src/chem/nmr/check';
import { peakCount } from '../src/chem/nmr/peak-details';
import { nmrSolventOf } from '../src/chem/nmr/known-peaks';
import * as siNmr from '../src/si/nmr';
import { formatNmr, plain } from '../src/si/format';
import type { Run } from '../src/si/markup';
import { siText } from '../src/ui/nmr-panel';
import { plainFixed } from '../src/ui/minus-text';
import * as nmrSettings from '../src/ui/nmr-settings';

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
    const singlet = ['s', 'br s', 'brs', 'bs', 'br. s'].includes(siNmr.multiplicity(peak));
    expect(singlet).toBe(true);
    expect(siNmr.impurityMatch('CDCl3', '1H', peak.shift, singlet, siNmr.defaultImpurityTable())).toMatch(/water/);
  });
});

describe('Peak count: a J label with a no-break space around its dash', () => {
  it('does not read the 1 of "J 19F –1H" as a count of hydrogens', () => {
    const nb = ' ';
    expect(peakCount(`dt, J 19F${nb}–1H = 47.4 Hz, 2H`, 'H')).toBe(2);
    expect(peakCount(`dt, J 19F –${nb}1H = 47.4 Hz, 2H`, 'H')).toBe(2);
    expect(peakCount(`dt, J1H${nb}–${nb}19F = 47.4 Hz, 2H`, 'H')).toBe(2);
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
    expect(plain(formatNmr(runs))).toContain('245 HZ');
    expect(siNmr.frequency('1H NMR (400 MHZ, CDCl3) δ 1.0 (s, 3H)')).toBe(400);
    expect(siNmr.frequency('1H NMR (400mhz, CDCl3) δ 1.0 (s, 3H)')).toBe(400);
  });
});

describe('NMR Settings: a range with two problems', () => {
  it('lists both for 1H 1200 to 900: the order and the distance from 0', () => {
    const problems = (nmrSettings as unknown as { nmrRangeProblems?: (a: string, b: string) => string[] }).nmrRangeProblems!;
    expect([...problems('1200', '900')].sort()).toEqual(['far', 'order']);
    expect(problems('-0.5', '10')).toEqual([]);
    expect(problems('10', '-0.5')).toEqual(['order']);
  });
  it('calls an empty box a missing number, not an order problem', () => {
    const problems = (nmrSettings as unknown as { nmrRangeProblems?: (a: string, b: string) => string[] }).nmrRangeProblems!;
    expect(problems('', '10')).toEqual(['number']);
    expect(problems('-0.5', 'abc')).toEqual(['number']);
    const say = nmrSettings.nmrRangeMessage as unknown as (bad: string[], far: string[], blank?: string[]) => string;
    expect(say([], [], ['1H'])).toMatch(/¹H range wasn't changed: both ends must be numbers/);
    expect(say([], [], ['1H'])).not.toMatch(/first number must be lower/);
  });
});
