// Outside review of #1254 (the NMR header and solvent readers of Check NMR Data and the SI Project) and the
// maintainer's decisions of 2026-12-16 (CHCl3 and DMSO-d in a header, Copy As with nothing selected, real
// subscripts in spectrum headers and captions): one describe per line of changes/b-outside3-1254.md, in its
// order. Each has a test that fails on the code before the fix.
// Reports are written here; no file made by another program is used.
// Chemistry sources: the formulas of the deuterated solvents, CDCl3 (chloroform-d), CD3OD (methanol-d4),
// (CD3)2SO (DMSO-d6) and D2O, and the protiated chloroform CHCl3: IUPAC, "Nomenclature of Organic Chemistry",
// Section H (isotopically modified compounds), doi:10.1515/iupac.51.0015. The residual 13C peak of CDCl3,
// 77.16 ppm: "NMR Chemical Shifts of Trace Impurities: Common Laboratory Solvents, Organics, and Gases in
// Deuterated Solvents Relevant to the Organometallic Chemist", Organometallics 2010, 29, 2176,
// doi:10.1021/om100106e. The shifts in the reports (7.26, 2.10, 170.5, 128.4) are made-up examples, not
// readings of a compound.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { parsePeakLists } from '../src/chem/nmr/check';
import { reportFrequency, reportHeader, reportHeaders } from '../src/chem/nmr/frequency';
import * as knownPeaks from '../src/chem/nmr/known-peaks';
import { matchSolvent, nmrSolventOf, reportSolvent } from '../src/chem/nmr/known-peaks';
import * as siNmr from '../src/si/nmr';
import { allWarnings } from '../src/si/checks';
import { captionText, headerParts, isProtiatedReport, nmrConditions } from '../src/si/spectra';
import * as canRun from '../src/editor/can-run';
import { whyNot, WHY, NEEDS } from '../src/editor/can-run';
import { openProject } from './review-batch06-helpers';

const check = (text: string) => parsePeakLists(text)[0];
const shifts = (text: string) => check(text)?.peaks.map((p) => p.value) ?? [];

async function compoundWith(nucleus: string, text: string) {
  const { p } = await openProject();
  const c = p.compounds[0];
  c.data.fields = [{ key: 'nmr' }];
  c.data.values = { nmr: [{ id: 'r1', nucleus, text }] };
  return { p, c };
}
async function warningsOf(nucleus: string, text: string): Promise<string[]> {
  const { p, c } = await compoundWith(nucleus, text);
  return allWarnings(p, c, p.idReport(), null).filter((w) => w.check === 'impurity').map((w) => w.message);
}

describe('Check NMR Data and SI Project: a colon straight after NMR', () => {
  const text = '13C NMR: 100.6 MHz, acetone, δ 170.5, 128.4';
  it('reads the frequency and the solvent written after "13C NMR:"', () => {
    expect(reportFrequency(text)).toBe('100.6');
    expect(check(text)).toMatchObject({ sf: 100.6, solvent: 'acetone-d6' });
    expect(siNmr.headerSolvent(text)?.name).toBe('acetone-d6');
  });
  it('still ends the header at a run of bare numbers, a sentence end or a bracket after them (no solvent from later prose)', () => {
    // (the optical rotation's "acetone" is a solvent of another measurement, not of the spectrum)
    for (const t of ['13C NMR: 170, 128, 21. [α]D +5 (c 1, acetone)', '13C NMR: 170, 128, 21 (acetone)', '13C NMR: 170, 128, 21; [α]D +5 (c 1, acetone)']) {
      expect(siNmr.headerSolvent(t), t).toBeNull();
      expect(check(t)?.solvent, t).toBeUndefined();
    }
    expect(reportFrequency('13C NMR: 170, 128, 21, 100.6 MHz')).toBeNull();
  });
});

describe('Check NMR Data and SI Project: a compound number, a temperature or a glued δH before the shifts', () => {
  it('reads "1H NMR of 3 (major isomer) (400 MHz, CDCl3):" as a heading, with no peak at 3 ppm', () => {
    const text = '1H NMR of 3 (major isomer) (400 MHz, CDCl3): 7.26 (s, 1H), 2.10 (s, 3H)';
    expect(reportHeader(text)?.late).toBe(false);
    expect(check(text)).toMatchObject({ sf: 400, solvent: 'CDCl3' });
    expect(shifts(text)).toEqual([7.26, 2.1]);
  });
  it('keeps a header after a temperature as the early header', () => {
    expect(reportHeader('1H NMR, 25.0 °C (400 MHz, CDCl3) δ 7.26 (s, 1H)')?.late).toBe(false);
  });
  it('reads the shifts of "δH7.26" before a later header', () => {
    expect(shifts('1H NMR: δH7.26 (s, 1H), 2.10 (s, 3H) (400 MHz, CDCl3)')).toEqual([7.26, 2.1]);
  });
  it('keeps the peak list of a header written after shifts that the scanner does not count as shifts', () => {
    // (each lost its whole list when its header was read as an early one: the shifts stood before it)
    const lists: [string, number[], number][] = [
      ['13C NMR δC1 (170.5), δC2 (141.2) (101 MHz, CDCl3)', [170.5, 141.2], 101],
      ['13C NMR: C1 (170.5), C2 (141.2), C3 (128.4) (101 MHz, CDCl3)', [170.5, 141.2, 128.4], 101],
      ['13C NMR δ 170 (C=O), 128 (CH), 21 (CH3) (101 MHz, CDCl3)', [170, 128, 21], 101],
      ['1H NMR δ 7 (ArH), 2 (CH3) (400 MHz, CDCl3)', [7, 2], 400],
      ['1H NMR δ 7 (5 H, m), 2 (3 H, s) (400 MHz, CDCl3)', [7, 2], 400],
      ['1H NMR 7 (ArH), 2 (CH3) (400 MHz, CDCl3)', [7, 2], 400],
    ];
    for (const [t, want, sf] of lists) {
      expect(shifts(t), t).toEqual(want);
      expect(check(t), t).toMatchObject({ sf, solvent: 'CDCl3' });
    }
  });
  it('keeps "δH (400 MHz, CDCl3) 7.26" and "1H NMR of 3 (400 MHz, CDCl3):" as early headers', () => {
    expect(reportHeader('δH (400 MHz, CDCl3) 7.26 (s, 1H)')?.late).toBe(false);
    expect(reportHeader('1H NMR of 3 (400 MHz, CDCl3): 7.26 (s, 1H), 2.10 (s, 3H)')?.late).toBe(false);
    expect(shifts('1H NMR of 3 (400 MHz, CDCl3): 7.26 (s, 1H), 2.10 (s, 3H)')).toEqual([7.26, 2.1]);
  });
  it('SI Project: counts no compound number as a peak', () => {
    const values = (t: string) => siNmr.peaks(t).map((p) => p.shift);
    expect(values('13C NMR of 3 (101 MHz, CDCl3): 170.5, 21.0')).toEqual([170.5, 21]);
    expect(values('1H NMR of 3 (major isomer) (400 MHz, CDCl3): 7.26 (s, 1H)')).toEqual([7.26]);
    expect(siNmr.carbonSignalCount('13C NMR of 3 (101 MHz, CDCl3): 170.5, 21.0')).toBe(2);
    // (a peak list with no label at all is read whole)
    expect(values('7.26 (s, 1H), 2.10 (s, 3H)')).toEqual([7.26, 2.1]);
  });
});

describe('Check NMR Data and SI Project: a decimal in the text before the NMR label', () => {
  const text = 'Eluent hexane, acetone, Rf 0.35. 1H NMR (400 MHz) δ 7.26 (s, 1H), 2.10 (s, 3H)';
  it('reads no solvent from the words before the label', () => {
    expect(siNmr.headerSolvent(text)).toBeNull();
    expect(check(text).solvent).toBeUndefined();
    expect(reportHeader(text)?.late).toBe(false);
  });
});

describe('Check NMR Data and SI Project: a header with a reference, a nucleus or a time in it', () => {
  it('reads "(101 MHz, CDCl3, ref. 77.16)" as the header, and 77.16 as no shift', () => {
    const text = '13C NMR (101 MHz, CDCl3, ref. 77.16): 170.5, 128.4';
    expect(reportHeader(text)?.freq).toBe('101');
    expect(shifts(text)).toEqual([170.5, 128.4]);
  });
  it('reads "(1H, 400 MHz, CDCl3)" and "(400 MHz, CDCl3, 24 h)" as headers', () => {
    expect(reportHeader('NMR (1H, 400 MHz, CDCl3) δ 7.26 (s, 1H)')?.freq).toBe('400');
    expect(reportHeader('1H NMR (400 MHz, CDCl3, 24 h) δ 7.26 (s, 1H)')?.freq).toBe('400');
  });
});

describe('SI Project: a 2H report stored as 2H{1H}, or with no nucleus, in the spectrum header and caption', () => {
  it('prints the frequency and the solvent of the report', async () => {
    for (const [nucleus, text] of [['2H{1H}', '2H{1H} NMR (61 MHz, CHCl3) δ 7.26 (s)'], ['', '2H NMR (61 MHz, CHCl3) δ 7.26 (s)']]) {
      const { c } = await compoundWith(nucleus, text);
      expect([nucleus, nmrConditions(c, '2H')]).toEqual([nucleus, ['61 MHz', 'CHCl₃']]);
      expect(captionText(c, { type: '2H' })).toBe('2H NMR (CHCl₃, 61 MHz)');
    }
  });
  it('knows the label written "2H-NMR" with a hyphen', async () => {
    const { c } = await compoundWith('', '2H-NMR (61 MHz, CHCl3) δ 7.26 (s)');
    expect(nmrConditions(c, '2H')).toEqual(['61 MHz', 'CHCl₃']);
    expect(isProtiatedReport('', '2H-NMR (61 MHz, acetone) δ 2.05 (s)')).toBe(true);
  });
});

describe('Check NMR Data and SI Project: a literature note with its own brackets', () => {
  const text = '1H NMR δ 7.26 (s, 1H), 2.10 (s, 3H) (cf. lit. (300 MHz, acetone))';
  it('is no header: neither its frequency nor its solvent is read', () => {
    expect(reportFrequency(text)).toBeNull();
    expect(siNmr.headerSolvent(text)).toBeNull();
    expect(check(text).sf).toBeUndefined();
  });
});

describe('Check NMR Data and SI Project: a later bracket never overrides an earlier frequency', () => {
  it('keeps the 400 MHz written before the shifts over a later "cf. lit. (300 MHz, acetone)"', () => {
    const text = '1H NMR, 400 MHz, CDCl3, δ 7.26 (s, 1H), 2.10 (s, 3H), cf. lit. (300 MHz, acetone)';
    expect(reportFrequency(text)).toBe('400');
    expect(check(text)).toMatchObject({ sf: 400, solvent: 'CDCl3' });
    expect(siNmr.frequency(text)).toBe(400);
  });
  it('still reads a header written only after the shifts', () => {
    expect(check('1H NMR δ 7.26 (s, 1H) (400 MHz, CDCl3)')).toMatchObject({ sf: 400, solvent: 'CDCl3' });
  });
});

describe('Check NMR Data and SI Project: a solvent formula in a bracket of its own', () => {
  it('writes "((CD3)2SO)" as (CD3)2SO', async () => {
    const text = '1H NMR (400 MHz) ((CD3)2SO) δ 2.50 (s, 3H)';
    expect(siNmr.headerSolvent(text)).toMatchObject({ name: 'DMSO-d6', written: '(CD3)2SO' });
    const { c } = await compoundWith('1H', text);
    expect(captionText(c, { type: '1H' })).toBe('1H NMR ((CD₃)₂SO, 400 MHz)');
  });
});

describe('SI Project: a report labeled ²H NMR is a 2H report', () => {
  it('knows the label written with a superscript, and adds no note that a deuterated solvent was assumed', async () => {
    expect(isProtiatedReport('', '²H NMR (61 MHz, acetone) δ 2.05 (s)')).toBe(true);
    expect(isProtiatedReport('²H', '')).toBe(true);
    expect((await warningsOf('', '²H NMR (61 MHz, acetone) δ 2.05 (s)')).join(' ')).not.toMatch(/was assumed/);
  });
});

describe('SI Project: the solvent of a 2H report as written', () => {
  it('drops "in", reads a bracket with no frequency, and keeps the first solvent over a deuterated reference', async () => {
    expect(siNmr.headerWritten('2H NMR (61 MHz, in CHCl3) δ 7.26 (s)')).toBe('CHCl3');
    expect(siNmr.headerWritten('2H NMR (CHCl3) δ 7.26 (s)')).toBe('CHCl3');
    const { c } = await compoundWith('2H', '2H NMR (61 MHz, CHCl3, CDCl3) δ 7.26 (s)');
    expect(nmrConditions(c, '2H')).toEqual(['61 MHz', 'CHCl₃']);
  });
  it('keeps a solvent whose name starts with a digit or holds one, and reads no bracket that names none', () => {
    for (const w of ['2-propanol', '2-MeTHF', '1:1 CHCl3/CH3OH', '99.9% H2O', '1,2-dichloroethane', '2,2,2-trifluoroethanol']) {
      expect([w, siNmr.headerWritten(`2H NMR (61 MHz, ${w}) δ 4.0 (s)`)]).toEqual([w, w]);
    }
    expect(siNmr.headerWritten('2H NMR (major isomer) δ 4.0 (s)')).toBe('');
    expect(siNmr.headerWritten('2H NMR (2-propanol) δ 4.0 (s)')).toBe('2-propanol');
  });
});

describe('SI Project: a concentration or time in a 2H header', () => {
  it('is not printed as the solvent', () => {
    expect(siNmr.headerWritten('2H NMR (61 MHz, 0.1 M, CHCl3) δ 7.26 (s)')).toBe('CHCl3');
    expect(siNmr.headerWritten('2H NMR (61 MHz, 24 h, ref. TMS, CHCl3) δ 7.26 (s)')).toBe('CHCl3');
  });
});

describe('Check NMR Data and SI Project: a mixture that holds a deuterated solvent', () => {
  it('beats a plain name in the same header', () => {
    const text = '1H NMR (400 MHz, acetone, CDCl3 + D2O) δ 7.26 (s, 1H)';
    expect(check(text).solvent).toBe('CDCl3');
    expect(check(text).solventNote).toBeUndefined();
    expect(siNmr.headerSolvent(text)).toMatchObject({ name: 'CDCl3', written: 'CDCl3 + D2O', note: null });
  });
  it('prints the solvent, not the whole part, when the part holds other words', async () => {
    for (const [t, shown] of [
      ['1H NMR (400 MHz, CDCl3 with 0.03% TMS) δ 7.26 (s, 1H)', 'CDCl₃'],
      ['1H NMR (400 MHz, CDCl3 referenced to CHCl3) δ 7.26 (s, 1H)', 'CDCl₃'],
      ['1H NMR (sample 3b in CDCl3, 400 MHz) δ 7.26 (s, 1H)', 'CDCl₃'],
      ['1H NMR (400 MHz, compound 12 from run AB123 in CDCl3) δ 7.26 (s, 1H)', 'CDCl₃'],
      ['1H NMR (400 MHz, CDCl3 – 25.0 °C) δ 7.26 (s, 1H)', 'CDCl₃'],
      ['1H NMR (400 MHz, CDCl3 δ 7.26 (s, 1H)', 'CDCl₃'],
      ['1H NMR (400 MHz, CDCl3 + D2O) δ 7.26 (s, 1H)', 'CDCl₃ + D₂O'],
      ['1H NMR (400 MHz, CDCl3/CD3OD 9:1) δ 7.26 (s, 1H)', 'CDCl₃/CD₃OD 9:1'],
    ] as const) {
      const { c } = await compoundWith('1H', t);
      expect([t, nmrConditions(c, '1H')]).toEqual([t, ['400 MHz', shown]]);
    }
  });
  it('reads a frequency written twice, and a solvent after prose, as the report gives them', async () => {
    expect(reportFrequency('1H NMR 400 MHz CDCl3 δ 7.26 (s, 1H)')).toBe('400');
    const { c } = await compoundWith('1H', '1H NMR of the CDCl3-insoluble fraction, 400 MHz, acetone-d6 δ 2.05 (s, 3H)');
    expect(nmrConditions(c, '1H')).toEqual(['400 MHz', 'acetone-d₆']);
    expect((await warningsOf('1H', '1H NMR of the CDCl3-insoluble fraction, 400 MHz, acetone-d6 δ 2.05 (s, 3H)')).join(' ')).not.toMatch(/CDCl/);
  });
  it('reads a deuterated name in any part before a mixture in an earlier one', () => {
    expect(check('1H NMR (400 MHz, CDCl3 + D2O, DMSO-d6) δ 2.50 (s, 3H)').solvent).toBe('DMSO-d6');
  });
  it('reads a mixture in a bracketed header only, not in the preamble', () => {
    expect(check('1H NMR, 400 MHz, sample 3b in CDCl3, δ 7.26 (s, 1H)').solvent).toBeUndefined();
  });
});

describe('Check NMR Data and SI Project: a δ inside brackets or a δC heading with its frequency', () => {
  it('reads the solvent of "1H NMR (δ, ppm, CDCl3):"', () => {
    const text = '1H NMR (δ, ppm, CDCl3): 7.26 (s, 1H), 2.10 (s, 3H)';
    expect(siNmr.headerSolvent(text)?.name).toBe('CDCl3');
    expect(check(text).solvent).toBe('CDCl3');
  });
  it('reads the frequency of "δC, 100.6 MHz, 170.5"', () => {
    const text = '13C NMR δC, 100.6 MHz, 170.5, 128.4';
    expect(reportFrequency(text)).toBe('100.6');
    expect(check(text).sf).toBe(100.6);
  });
});

/** Runs `fn` with a budget of regular-expression calls (every exec and test, which also the string methods make): it stops
 *  at once, with an error, when the work grows beyond `limit` calls. Counts work, not seconds. */
function withBudget<T>(limit: number, fn: () => T): T {
  const exec = RegExp.prototype.exec;
  let calls = 0;
  RegExp.prototype.exec = function (this: RegExp, s: string) {
    if (++calls > limit) throw new Error(`more than ${limit} regular-expression calls`);
    return exec.call(this, s);
  };
  try { return fn(); } finally { RegExp.prototype.exec = exec; }
}

describe('Check NMR Data and SI Project: a long paste of brackets is read at once', () => {
  it('reads a report with thousands of frequency brackets with work in step with its length', () => {
    const text = `1H NMR ${'(400 MHz) '.repeat(6000)}δ 7.26 (s, 1H)`;
    // (each header is looked at a few times, not once for every one before it: 6000 headers would cost tens of millions)
    withBudget(30 * text.length, () => { check(text); reportHeaders(text); siNmr.headerSolvent(text); });
  });
  it('reads hostile text with work in step with its length, and in a generous time', () => {
    const hostile = [
      `1H NMR ${'1'.repeat(20000)}`, `1H NMR ${'1.1 '.repeat(5000)}`, `1H NMR ${'7 ( '.repeat(5000)}`, `1H NMR ${'δ'.repeat(20000)}`,
      `1H NMR ${'δC, '.repeat(5000)}`, `(${'a'.repeat(20000)} 400 MHz`, `${'cf. '.repeat(5000)}(400 MHz)`, `2H NMR (${'0.1 M, '.repeat(3000)})`,
      `${'2'.repeat(20000)}H NMR`, `1H NMR ${'(('.repeat(5000)}`, `1H NMR ${'(400 MHz, '.repeat(20000)}`, `1H NMR ${'(400 MHz) ('.repeat(20000)}`,
    ];
    const t0 = performance.now();
    for (const t of hostile) {
      // (the readers of the header, preamble and label; the peak lists' own patterns are older and timed elsewhere)
      withBudget(40 * t.length, () => { reportFrequency(t); reportHeader(t); siNmr.headerSolvent(t); siNmr.headerWritten(t); isProtiatedReport(t, t); siNmr.dataPart(t); });
    }
    // (a backstop only: a slow pattern cannot be stopped from inside, so this is far above what the work takes)
    expect(performance.now() - t0).toBeLessThan(8000);
  });
});

describe('Check NMR Data and SI Project: a five-digit frequency', () => {
  it('reads no 2345 MHz from "(12345 MHz)"', () => {
    const text = '1H NMR (12345 MHz, CDCl3) δ 7.26 (s, 1H)';
    expect(reportFrequency(text)).toBeNull();
    expect(siNmr.frequency(text)).toBeNull();
  });
});

describe('Check NMR Data: a frequency in a later literature note', () => {
  it('is no 13C shift', () => {
    expect(shifts('13C NMR (101 MHz, CDCl3) δ 170.5, 128.4, (cf. lit. 100.6 MHz, CDCl3)')).toEqual([170.5, 128.4]);
  });
});

describe('SI Project: a temperature in a header with a δ', () => {
  it('is not counted as a 13C signal', () => {
    expect(siNmr.carbonSignalCount('13C NMR (δ, ppm, 101 MHz, DMSO, 25 °C): 170.5, 128.4')).toBe(2);
  });
});

describe('Check NMR Data and SI Project: CHCl3 in a header is read as CDCl3, with a note', () => {
  const text = '1H NMR (400 MHz, CHCl3) δ 7.26 (s, 1H), 2.10 (s, 3H)';
  it('reads it in both, with the same note', async () => {
    const { CHCL3_NOTE } = knownPeaks;
    expect(CHCL3_NOTE).toMatch(/CHCl₃.*CDCl₃ was assumed/);
    expect(check(text)).toMatchObject({ solvent: 'CDCl3', solventNote: CHCL3_NOTE });
    expect(check('1H NMR (400 MHz, CHCl₃) δ 7.26 (s, 1H)')).toMatchObject({ solvent: 'CDCl3', solventNote: CHCL3_NOTE });
    expect(siNmr.headerSolvent(text)).toMatchObject({ name: 'CDCl3', written: 'CHCl3', plain: true, note: CHCL3_NOTE });
    expect((await warningsOf('1H', text)).join(' ')).toContain(CHCL3_NOTE as string);
  });
  it('reads it neither from an eluent before the label nor from a preamble, nor in the Knowledge Base', () => {
    expect(siNmr.headerSolvent('Purified (CHCl3). 1H NMR δ 7.26 (s, 1H)')).toBeNull();
    expect(siNmr.headerSolvent('1H NMR, CHCl3, δ 7.26 (s, 1H)')).toBeNull();
    expect(check('1H NMR, CHCl3, δ 7.26 (s, 1H)').solvent).toBeUndefined();
    expect(nmrSolventOf('CHCl3', true)).toBeNull();
    expect(matchSolvent(['CHCl3'], 'CDCl3')).toBeNull();
  });
  it('reads it in a mixture, in a bracket with no frequency and as CHCl3-d, with a note', () => {
    const { CHCL3_NOTE } = knownPeaks;
    expect(check('1H NMR (400 MHz, CHCl3 + D2O) δ 7.26 (s, 1H)')).toMatchObject({ solvent: 'CDCl3', solventNote: CHCL3_NOTE });
    expect(check('1H NMR (CHCl3) δ 7.26 (s, 1H)')).toMatchObject({ solvent: 'CDCl3', solventNote: CHCL3_NOTE });
    expect(check('1H NMR (400 MHz, CHCl3-d) δ 7.26 (s, 1H)')).toMatchObject({ solvent: 'CDCl3', solventNote: knownPeaks.CHCL3_D_NOTE });
    // (a deuterated solvent named in a part of its own is the one read, with no note)
    expect(check('1H NMR (400 MHz, CHCl3, D2O) δ 4.79 (s, 1H)')).toMatchObject({ solvent: 'D2O' });
    expect(check('1H NMR (400 MHz, CHCl3, D2O) δ 4.79 (s, 1H)').solventNote).toBeUndefined();
  });
  it('is not read for a 2H report, whose solvent is protiated by design', () => {
    for (const t of ['2H NMR (61 MHz, CHCl3) δ 7.26 (s)', '2H NMR (CHCl3) δ 7.26 (s)', '2H NMR (61 MHz, CHCl3 + D2O) δ 7.26 (s)']) {
      expect(reportSolvent(t)?.note ?? null, t).not.toBe(knownPeaks.CHCL3_NOTE);
      expect(reportSolvent(t)?.solvent ?? null, t).not.toBe('CDCl3');
    }
  });
});

describe('Check NMR Data and SI Project: DMSO-d is read as DMSO-d6, with a note', () => {
  it('reads it in both, with a note asking whether DMSO-d6 was meant', async () => {
    const { DMSO_D_NOTE } = knownPeaks;
    expect(DMSO_D_NOTE).toMatch(/DMSO-d₆ was meant/);
    const text = '1H NMR (400 MHz, DMSO-d) δ 2.50 (s, 3H)';
    expect(check(text)).toMatchObject({ solvent: 'DMSO-d6', solventNote: DMSO_D_NOTE });
    expect(siNmr.headerSolvent(text)).toMatchObject({ name: 'DMSO-d6', written: 'DMSO-d', note: DMSO_D_NOTE });
  });
});

describe('Canvas, Slides and Design: Copy as SMILES, Copy as Molfile Text and Copy Reaction copy nothing with nothing selected', () => {
  const nothing = { any: false, count: 0, empty: false, drawnAtoms: 6, drawnArrows: 1 } as unknown as Parameters<typeof whyNot>[1];
  const cmds = ['copy-smiles', 'copy-mol', 'copy-reaction-smiles', 'copy-rxn'];
  it('greys them in the menu with "Select something to copy."', () => {
    for (const cmd of cmds) {
      expect(NEEDS[cmd]?.[1], cmd).toBe('copySelect');
      expect(whyNot(cmd, nothing), cmd).toBe(WHY.copySelect);
    }
  });
  // The commands of main.ts made runnable with what they use passed in (as tests/shell-mediums.test.ts does).
  const mainSrc = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const runnable = <T,>(start: string, name: string, deps: Record<string, unknown>): T => {
    const at = mainSrc.indexOf(start);
    expect(at, start).toBeGreaterThan(-1);
    const end = start.startsWith('const ') ? mainSrc.indexOf('\n', at) : mainSrc.indexOf('\n}\n', at) + 2;
    const js = ts.transpileModule(mainSrc.slice(at, end), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
  };
  const stub = (o: { selected: boolean; holds: boolean }) => {
    const said: string[] = [], copied: string[] = [];
    const deps = {
      editor: { hasSelection: () => o.selected, sel: { atoms: new Set(o.holds ? [1, 2] : []) } },
      WHY, NOTHING_TO_COPY: canRun.NOTHING_TO_COPY, SELECT_STRUCTURE_TO_COPY: canRun.SELECT_STRUCTURE_TO_COPY, NO_STRUCTURE_TO_COPY: canRun.NO_STRUCTURE_TO_COPY,
      flash: (m: string) => said.push(m), chem: { ready: true }, engineDownText: () => '', doc: {}, selectionHoldsStructure: () => o.holds, loneAtomStructure: () => null, chemistryInSelection: () => ({ atoms: o.holds ? [1, 2] : [], species: [] }), chemistryFrom: () => ({}),
      withDrawnOut: (_d: unknown, _f: unknown, ids: number[]) => ids, molfileToSave: () => ({ molblock: 'MOL' }), molfileNote: () => 'Copied as molfile text', copyText: async (t: string) => { copied.push(t); },
      pickedStep: () => null,
    };
    return { said, copied, deps };
  };
  it('Copy as Molfile Text copies nothing with nothing selected, or with only an arrow or text selected, and says why', async () => {
    for (const [o, why] of [[{ selected: false, holds: false }, WHY.copySelect], [{ selected: true, holds: false }, canRun.SELECT_STRUCTURE_TO_COPY]] as const) {
      const { said, copied, deps } = stub(o);
      await runnable<() => Promise<void>>('function copyMolfile(): Promise<void> {', 'copyMolfile', deps)();
      expect([said, copied]).toEqual([[why], []]);
    }
    const { said, copied, deps } = stub({ selected: true, holds: true });
    await runnable<() => Promise<void>>('function copyMolfile(): Promise<void> {', 'copyMolfile', deps)();
    expect([said, copied]).toEqual([[], ['MOL']]);
  });
  it('Copy as SMILES and Copy Reaction as SMILES or RXN copy nothing with nothing selected, and SMILES with no structure selected', async () => {
    for (const [fn, sig, arg] of [['copySmiles', 'async function copySmiles(): Promise<void> {', undefined], ['copyReaction', "async function copyReaction(as: 'smiles' | 'rxn'): Promise<void> {", 'rxn']] as const) {
      const { said, copied, deps } = stub({ selected: false, holds: false });
      await runnable<(as?: string) => Promise<void>>(sig, fn, deps)(arg);
      expect([fn, said, copied]).toEqual([fn, [WHY.copySelect], []]);
    }
    const { said, copied, deps } = stub({ selected: true, holds: false });
    await runnable<() => Promise<void>>('async function copySmiles(): Promise<void> {', 'copySmiles', deps)();
    expect([said, copied]).toEqual([[canRun.SELECT_STRUCTURE_TO_COPY], []]);
  });
  it('a selection holds a structure when it has an atom, a bond or a text box read as chemistry, not an arrow', () => {
    const holds = (atoms: number[], species: number, lone: boolean) => runnable<() => boolean>('const selectionHoldsStructure', 'selectionHoldsStructure', {
      pickedWithFrames: () => ({ atoms: new Set(atoms) }), selectedSpecies: () => new Array(species).fill(0), loneAtomStructure: () => (lone ? new Set([1]) : null),
    })();
    expect([holds([], 0, false), holds([3], 0, false), holds([], 1, false), holds([], 0, true)]).toEqual([false, true, true, true]);
  });
  it('Document and Spreadsheet already copied nothing without a picked structure, and the guide says so', () => {
    expect(mainSrc).toContain("flash('Click a structure first (it gets a blue frame), then Copy as SMILES.')");
    expect(mainSrc).toContain("flash('Click a structure first, then Copy as Molfile Text.')");
    expect(mainSrc).toContain("flash('Select a cell with a structure in it.')");
    const guide = readFileSync(new URL('../docs/guide/files-and-sharing.md', import.meta.url), 'utf8');
    expect(guide).toContain('copies the selected structures as SMILES (with nothing selected it copies nothing)');
  });
});

describe('SI Project: a report whose nucleus is written 13C{1H} or ¹³C gets the checks of 13C', () => {
  const text = '13C NMR (101 MHz, CDCl3) δ 170.5, 128.4, 77.2';
  it('counts its signals, reads its solvent peaks and checks its frequency as for 13C', async () => {
    for (const nucleus of ['13C', '13C{1H}', '¹³C', '¹³C{¹H}']) {
      const { p, c } = await compoundWith(nucleus, text);
      const got = allWarnings(p, c, p.idReport(), null).filter((w) => w.check === 'impurity').map((w) => w.message);
      expect([nucleus, got.some((m) => /77\.2/.test(m))]).toEqual([nucleus, true]);
    }
  });
});

describe('SI Project: spectrum headers and captions write solvent formulas with real subscripts', () => {
  it('writes CDCl₃, CD₃OD, (CD₃)₂SO and D₂O', async () => {
    for (const [w, shown] of [['CDCl3', 'CDCl₃'], ['CD3OD', 'CD₃OD'], ['(CD3)2SO', '(CD₃)₂SO'], ['D2O', 'D₂O'], ['chloroform', 'CDCl₃'], ['DMSO-d6', 'DMSO-d₆']]) {
      const { c } = await compoundWith('1H', `1H NMR (400 MHz, ${w}) δ 2.05 (s, 3H)`);
      expect([w, nmrConditions(c, '1H')]).toEqual([w, ['400 MHz', shown]]);
      expect(headerParts(c, { type: '1H' }, '1', 1)).toEqual(['1 — 1H NMR', ` (400 MHz, ${shown})`]);
    }
  });
  it('keeps plain digits in the picture\'s alternative text', async () => {
    const compile = readFileSync(new URL('../src/si/compile-doc.ts', import.meta.url), 'utf8');
    expect(compile).toMatch(/alt: headerParts\(c, item, id, pageNo\)\.join\(''\)\.replace\(\/\[₀-₉\]\/g/);
  });
  it('subscripts only a solvent\'s own formula, not other digits in what the report wrote', async () => {
    const { c } = await compoundWith('2H', '2H NMR (61 MHz, run AB123 in CHCl3) δ 7.26 (s)');
    expect(nmrConditions(c, '2H')[1]).not.toMatch(/AB₁₂₃/);
  });
});
