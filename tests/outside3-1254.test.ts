// Outside review of #1254 (the NMR header and solvent readers of Check NMR Data and the SI Project) and the
// maintainer's decisions of 2026-12-16 (CHCl3 and DMSO-d in a header, Copy As with nothing selected, real
// subscripts in spectrum headers and captions): one describe per line of changes/b-outside3-1254.md, in its
// order. Each has a test that fails on the code before the fix. New exports are imported at run time, by a path
// that is no literal, so the file still loads there.
// Reports are written here; no file made by another program is used.
// Chemistry sources: the formulas of the deuterated solvents, CDCl3 (chloroform-d), CD3OD (methanol-d4),
// (CD3)2SO (DMSO-d6) and D2O, and the protiated chloroform CHCl3: IUPAC, "Nomenclature of Organic Chemistry",
// Section H (isotopically modified compounds), Pure Appl. Chem. 1979, 51, 353. The residual 13C peak of CDCl3,
// 77.16 ppm: "NMR Chemical Shifts of Trace Impurities: Common Laboratory Solvents, Organics, and Gases in
// Deuterated Solvents Relevant to the Organometallic Chemist", Organometallics 2010, 29, 2176. The shifts in the
// reports (7.26, 2.10, 170.5, 128.4) are made-up examples, not readings of a compound.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parsePeakLists } from '../src/chem/nmr/check';
import { reportFrequency, reportHeader } from '../src/chem/nmr/frequency';
import { matchSolvent, nmrSolventOf } from '../src/chem/nmr/known-peaks';
import * as siNmr from '../src/si/nmr';
import { allWarnings } from '../src/si/checks';
import { captionText, headerParts, isProtiatedReport, nmrConditions } from '../src/si/spectra';
import { whyNot, WHY, NEEDS } from '../src/editor/can-run';
import { openProject } from './review-batch06-helpers';

const KNOWN_PEAKS = ['..', 'src', 'chem', 'nmr', 'known-peaks'].join('/');
const CAN_RUN = ['..', 'src', 'editor', 'can-run'].join('/');
const knownPeaks = () => import(/* @vite-ignore */ KNOWN_PEAKS) as Promise<Record<string, unknown>>;
const canRun = () => import(/* @vite-ignore */ CAN_RUN) as Promise<Record<string, unknown>>;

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

describe('Check NMR Data and SI Project: a long paste of brackets is read at once', () => {
  it('reads a report with thousands of frequency brackets in a moment', () => {
    const text = `1H NMR ${'(400 MHz) '.repeat(6000)}δ 7.26 (s, 1H)`;
    const t0 = performance.now();
    check(text);
    expect(performance.now() - t0).toBeLessThan(400);
  });
  it('reads hostile text fast with the new patterns (no slow backtracking)', () => {
    const hostile = [
      `1H NMR ${'1'.repeat(20000)}`, `1H NMR ${'1.1 '.repeat(5000)}`, `1H NMR ${'7 ( '.repeat(5000)}`, `1H NMR ${'δ'.repeat(20000)}`,
      `1H NMR ${'δC, '.repeat(5000)}`, `(${'a'.repeat(20000)} 400 MHz`, `${'cf. '.repeat(5000)}(400 MHz)`, `2H NMR (${'0.1 M, '.repeat(3000)})`,
      `${'2'.repeat(20000)}H NMR`, `1H NMR ${'(('.repeat(5000)}`,
    ];
    const t0 = performance.now();
    for (const t of hostile) {
      // (the readers of the header, preamble and label; the peak lists' own patterns are older and timed elsewhere)
      reportFrequency(t); reportHeader(t); siNmr.headerSolvent(t); siNmr.headerWritten(t); isProtiatedReport(t, t); siNmr.dataPart(t);
    }
    expect(performance.now() - t0).toBeLessThan(500);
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
    const { CHCL3_NOTE } = await knownPeaks();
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
});

describe('Check NMR Data and SI Project: DMSO-d is read as DMSO-d6, with a note', () => {
  it('reads it in both, with a note asking whether DMSO-d6 was meant', async () => {
    const { DMSO_D_NOTE } = await knownPeaks();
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
  it('says so when run, and keeps the message for a selection with no structure', async () => {
    const src = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
    const body = (fn: string) => src.slice(src.indexOf(fn), src.indexOf('\n}\n', src.indexOf(fn)));
    for (const fn of ['async function copySmiles(): Promise<void> {', 'function copyMolfile(): Promise<void> {', "async function copyReaction(as: 'smiles' | 'rxn'): Promise<void> {"]) {
      expect(body(fn), fn).toMatch(/^[^\n]*\n(?:\s*\/\/[^\n]*\n)*\s*if \(!editor\.hasSelection\(\)\) \{ flash\(WHY\.copySelect\);/);
    }
    expect((await canRun()).NO_STRUCTURE_TO_COPY).toBe('There is no structure to copy.');
    const guide = readFileSync(new URL('../docs/guide/files-and-sharing.md', import.meta.url), 'utf8');
    expect(guide).toContain('copies the selected structures as SMILES (with nothing selected it copies nothing)');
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
});
