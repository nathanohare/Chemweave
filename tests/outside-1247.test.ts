// Outside review of #1247 (NMR solvents read without their deuteration, Double (Either), Copy with
// nothing selected): one describe per Fixed line of changes/b-outside-1247.md, in its order.
// Structures and reports are written here; no file made by another program is used.
// Chemistry sources: acetone-d6 is (CD3)2CO and methanol-d4 is CD3OD (Fulmer et al., Organometallics
// 2010, 29, 2176, doi:10.1021/om100106e, Table 1); methanol-d is CH3OD, one deuterium (IUPAC, "Nomenclature of
// Organic Chemistry", Section H, Pure Appl. Chem. 1979, 51, 353); 2H NMR is run in a protiated solvent so
// that the solvent gives no 2H signal of its own (the maintainer's decision for this fix; no value is tested).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parsePeakLists } from '../src/chem/nmr/check';
import { reportSolvent } from '../src/chem/nmr/known-peaks';
import * as siNmr from '../src/si/nmr';
import { allWarnings } from '../src/si/checks';
import { captionText, headerParts, nmrConditions } from '../src/si/spectra';
import { whyNot, WHY, NEEDS, NOTHING_TO_COPY } from '../src/editor/can-run';
import { openProject } from './review-batch06-helpers';

const check = (text: string) => parsePeakLists(text)[0];
const ASSUMED = 'acetone-d₆ was assumed';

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

describe('2H NMR in a protiated solvent is not printed as the deuterated solvent', () => {
  it('keeps the solvent as written in the header and the caption of a 2H spectrum', async () => {
    const { c } = await compoundWith('2H', '2H NMR (61 MHz, chloroform) δ 7.26 (s)');
    expect(nmrConditions(c, '2H')).toEqual(['61 MHz', 'chloroform']);
    expect(captionText(c, { type: '2H' })).toBe('2H NMR (chloroform, 61 MHz)');
    expect(headerParts(c, { type: '2H' }, '1', 1)).toEqual(['1 — 2H NMR', ' (61 MHz, chloroform)']);
  });
  it('gives a 2H report in plain acetone no assumption warning, while 1H still gets it', async () => {
    expect((await warningsOf('2H', '2H NMR (61 MHz, acetone) δ 2.05 (s)')).some((m) => m.includes(ASSUMED))).toBe(false);
    expect((await warningsOf('1H', '1H NMR (400 MHz, acetone) δ 2.05 (s, 3H)')).some((m) => m.includes(ASSUMED))).toBe(true);
  });
  it('still prints a 1H plain name as the deuterated solvent', async () => {
    const { c } = await compoundWith('1H', '1H NMR (400 MHz, chloroform) δ 7.26 (s, 1H)');
    expect(nmrConditions(c, '1H')).toEqual(['400 MHz', 'CDCl3']);
  });
});

describe('A solvent written deuterated keeps its spelling in spectrum headers and captions', () => {
  it('prints (CD3)2SO, methanol-d4 and [D6]DMSO as written', async () => {
    for (const w of ['(CD3)2SO', 'methanol-d4', '[D6]DMSO', 'MeOD', 'deuterium oxide']) {
      const { c } = await compoundWith('1H', `1H NMR (400 MHz, ${w}) δ 2.05 (s, 3H)`);
      expect([w, nmrConditions(c, '1H')]).toEqual([w, ['400 MHz', w]]);
    }
  });
  it('writes the spelling into the caption and the header line, and the deuterated name only for a plain name', async () => {
    const { c } = await compoundWith('1H', '1H NMR (400 MHz, (CD3)2SO) δ 2.05 (s, 3H)');
    expect(captionText(c, { type: '1H' })).toBe('1H NMR ((CD3)2SO, 400 MHz)');
    const plain = await compoundWith('1H', '1H NMR (400 MHz, DMSO) δ 2.05 (s, 3H)');
    expect(nmrConditions(plain.c, '1H')).toEqual(['400 MHz', 'DMSO-d6']);
  });
});

describe('Check NMR Data and SI Project read one header the same way', () => {
  // (a list of headers, each read by Check NMR Data and by the SI Project: same solvent, same note)
  const HEADERS: [string, string, boolean][] = [
    ['1H NMR (400 MHz, acetone, D2O) δ 2.05 (s, 3H)', 'acetone-d6', true],
    ['1H NMR (400 MHz, D2O, acetone) δ 2.05 (s, 3H)', 'D2O', false],
    ['1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H)', 'CDCl3', false],
    ['1H NMR (acetone, 400 MHz) δ 2.05 (s, 3H)', 'acetone-d6', true],
    ['1H NMR (400 MHz, methanol-d) δ 3.31 (s, 3H)', 'CD3OD', true],
    ['1H NMR (400 MHz, (CD3)2SO) δ 2.50 (s, 3H)', 'DMSO-d6', false],
    ['1H NMR (400 MHz, chloroform) δ 7.26 (s, 1H)', 'CDCl3', false],
    ['1H NMR (CDCl3) δ 7.26 (s, 1H) (cf. lit. 300 MHz, acetone)', 'CDCl3', false],
    ['1H NMR, 400 MHz, acetone, δ 2.05 (s, 3H)', 'acetone-d6', true],
    ['1H NMR (methanol-d), 400 MHz δ 3.31 (s, 3H)', 'CD3OD', true],
  ];
  it('gives the same solvent and the same note for every header on the list', () => {
    for (const [text, solvent, noted] of HEADERS) {
      const c = check(text);
      expect([text, 'check', c.solvent, !!c.solventNote]).toEqual([text, 'check', solvent, noted]);
      expect([text, 'si', siNmr.solventOf(text), !!siNmr.solventAssumption(text)]).toEqual([text, 'si', solvent, noted]);
      expect(c.solventNote ?? null, text).toBe(siNmr.solventAssumption(text));
    }
  });
  it('reads a plain solvent before a deuterated one first, with its note, in Check NMR Data too', () => {
    const c = check('1H NMR (400 MHz, acetone, D2O) δ 2.05 (s, 3H)');
    expect(c.solvent).toBe('acetone-d6');
    expect(c.solventNote).toContain(ASSUMED);
  });
});

describe('Acetone spelled other than plain is not read as acetone-d6 without a note', () => {
  it('reads acet-one and punctuated acetone as no solvent, in both readers', () => {
    for (const h of ['400 MHz, acet-one', '400 MHz, acetone.', '400 MHz, (acetone)', '400 MHz, ace tone']) {
      const text = `1H NMR (${h}) δ 2.05 (s, 3H)`;
      expect(reportSolvent(text)?.solvent, h).not.toBe('acetone-d6');
      expect(check(text).solvent, h).toBeUndefined();
      expect(siNmr.headerSolvent(text), h).toBeNull();
    }
  });
  it('still reads the plain word and its deuterated spellings', () => {
    expect(check('1H NMR (400 MHz, Acetone) δ 2.05 (s, 3H)').solventNote).toContain(ASSUMED);
    expect(check('1H NMR (400 MHz, acetone-d6) δ 2.05 (s, 3H)').solvent).toBe('acetone-d6');
  });
});

describe('A later frequency in brackets does not override the report header', () => {
  const text = '1H NMR (CDCl3) δ 7.26 (s, 1H), 2.10 (s, 3H) (cf. lit. 300 MHz, acetone)';
  it('keeps CDCl3 and gives no assumption warning in the SI Project', async () => {
    expect(siNmr.solventOf(text)).toBe('CDCl3');
    expect(siNmr.solventAssumption(text)).toBeNull();
    expect((await warningsOf('1H', text)).some((m) => m.includes(ASSUMED))).toBe(false);
  });
  it('gives the spectrum header the first frequency and the real solvent, and still reads δH (400 MHz, acetone) 2.05', async () => {
    const { c } = await compoundWith('1H', text);
    expect(nmrConditions(c, '1H')[1]).toBe('CDCl3');
    expect(check('δH (400 MHz, acetone) 2.05 (s, 3H)').solvent).toBe('acetone-d6');
    expect(siNmr.solventOf('δH (400 MHz, acetone) 2.05 (s, 3H)')).toBe('acetone-d6');
  });
});

describe('The assumed-solvent warning has no empty or doubled NMR prefix', () => {
  it('stands without a prefix for a report with no nucleus or a 2D NMR one, and keeps ¹H', async () => {
    for (const n of ['', '2D NMR']) {
      const got = (await warningsOf(n, '1H NMR (400 MHz, acetone) δ 2.05 (s, 3H)')).filter((m) => m.includes(ASSUMED));
      expect([n, got.length]).toEqual([n, 1]);
      expect(got[0], n).toMatch(/^The solvent is given as acetone/);
    }
    expect((await warningsOf('1H', '1H NMR (400 MHz, acetone) δ 2.05 (s, 3H)')).some((m) => m.startsWith('¹H NMR: The solvent'))).toBe(true);
  });
});

describe('A plain solvent is read when the frequency is outside the brackets or in another group', () => {
  it('reads acetone and methanol-d beside a frequency written outside brackets, in both readers', () => {
    for (const [text, solvent] of [
      ['1H NMR, 400 MHz, acetone, δ 2.05 (s, 3H)', 'acetone-d6'],
      ['1H NMR (methanol-d), 400 MHz δ 3.31 (s, 3H)', 'CD3OD'],
      ['13C NMR, 100 MHz, acetone, δ 29.8', 'acetone-d6'],
    ] as const) {
      expect([text, check(text).solvent, !!check(text).solventNote]).toEqual([text, solvent, true]);
      expect([text, siNmr.solventOf(text), !!siNmr.solventAssumption(text)]).toEqual([text, solvent, true]);
    }
  });
  it('does not take a plain word in a longer part of the preamble for the solvent', () => {
    expect(check('1H NMR of the benzene ring, 400 MHz, δ 7.16 (s, 1H)').solvent).toBeUndefined();
  });
});

describe('Copy with nothing selected says Select something to copy', () => {
  it('has its own reason for the selection gate, used by Copy, Copy as CDXML Text and Copy as SVG', () => {
    expect(WHY.copySelect).toBe('Select something to copy.');
    for (const cmd of ['copy', 'copy-cdxml', 'copy-svg']) expect(NEEDS[cmd][1], cmd).toBe('copySelect');
    const nothing = { any: false, count: 0, empty: false } as unknown as Parameters<typeof whyNot>[1];
    for (const cmd of ['copy', 'copy-cdxml', 'copy-svg']) expect(whyNot(cmd, nothing), cmd).toBe('Select something to copy.');
  });
  it('keeps There is nothing to copy for a copy that finds nothing to take', () => {
    expect(NOTHING_TO_COPY).toBe('There is nothing to copy.');
    const src = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
    const body = (fn: string) => src.slice(src.indexOf(fn), src.indexOf('\n}\n', src.indexOf(fn)));
    for (const fn of ['function copy(): Promise<void> {', 'function copyCdxmlText(): Promise<void> | void {', 'async function copySvgOfSelection(): Promise<void> {']) {
      expect(body(fn), fn).toContain('flash(WHY.copySelect)');
      expect(body(fn), fn).not.toContain('flash(WHY.copy)');
    }
    expect(body('function copyMolfile(): Promise<void> {')).toContain('flash(NOTHING_TO_COPY)');
  });
});
