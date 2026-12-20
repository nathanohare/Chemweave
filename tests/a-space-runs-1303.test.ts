// @vitest-environment jsdom
//
// Long runs of spaces in text a person types or pastes, or a file holds, read in time that grows
// with the run's length: patterns that tried every split of a run, or retried from each of its
// spaces to look for the end, took seconds to minutes at tens of thousands of spaces.

import { describe, it, expect } from 'vitest';
import { parseIr, parseEe, parseHrms, citations } from '../src/si/si-import';
import { reagentPieces, isCondition } from '../src/chem/stoichiometry';
import { eeValue, sameDr, sameYield } from '../src/si/ms-check';
import { annotateText, parseValues } from '../src/si/ms-parse';
import { vpMmHg } from '../src/kb/compounds';
import { numbersOf } from '../src/si/si-import-refs';
import { splitStepsText } from '../src/chem/arrow-text';
import { descriptorLetters } from '../src/chem/stereo-descriptors';
import { htmlToRich } from '../src/text/html';
import { tsvTable } from '../src/ui/doc-mode';

/** Milliseconds `f` takes. */
const timed = (f: () => unknown): number => { const t = performance.now(); f(); return performance.now() - t; };
/** The most a call may take: the old patterns took 2 s to minutes on these runs, the new ones a few ms. */
const BUDGET = 1000;
const run = (n: number) => ' '.repeat(n);

describe('values read out of SI and manuscript text', () => {
  const N = 30_000;
  // (IR bands' end pattern split a run three ways: minutes at 5,000 spaces before)
  it('IR bands', () => {
    expect(timed(() => parseIr('IR' + run(2000) + 'x'))).toBeLessThan(BUDGET);
    expect(parseIr('IR (neat):  2950,   1720   cm-1')).toMatchObject({ method: 'neat', bands: '2950, 1720' });
  });
  it('ee, HRMS and citations', () => {
    for (const s of [`ee${run(N)}x`, `94${run(N)}x`, `(${run(N)}`]) {
      expect(timed(() => parseEe(s))).toBeLessThan(BUDGET);
      expect(timed(() => parseHrms(s))).toBeLessThan(BUDGET);
      expect(timed(() => citations(s))).toBeLessThan(BUDGET);
    }
    expect(parseEe('94  % ee')).toMatchObject({ value: '94% ee' });
  });
  it('reagents and conditions', () => {
    for (const s of [`a${run(N)}b`, `then${run(N)}x`, `1${run(N)}2`]) {
      expect(timed(() => reagentPieces(s))).toBeLessThan(BUDGET);
      expect(timed(() => isCondition(s))).toBeLessThan(BUDGET);
    }
    expect(reagentPieces('NaH   (1.2 equiv)')[0]).toMatchObject({ name: 'NaH' });
  });
  it('a manuscript table cell and its comparison with the SI', () => {
    const M = 60_000;
    for (const s of [`a${run(M)}b`, `1${run(M)}2`, `(${run(M)}`]) {
      expect(timed(() => eeValue(s))).toBeLessThan(BUDGET);
      expect(timed(() => sameDr(s, '9:1'))).toBeLessThan(BUDGET);
      expect(timed(() => sameYield(s, '90'))).toBeLessThan(BUDGET);
      expect(timed(() => parseValues(s))).toBeLessThan(BUDGET);
      expect(timed(() => annotateText(s))).toBeLessThan(BUDGET);
      expect(timed(() => numbersOf(s))).toBeLessThan(BUDGET);
    }
    expect(sameDr('9  :  1', '9:1')).toBe(true);
  });
  it('a vapor pressure from a source', () => {
    expect(timed(() => vpMmHg(`1${run(2 * N)}x`))).toBeLessThan(BUDGET);
    // (no source needed: a unit conversion, 1 kPa = 7.50062 mmHg by the program's own factor, not a value read from a source)
    expect(vpMmHg('1   kPa')).toBeCloseTo(7.50062, 4);
  });
});

describe('text typed or pasted into a drawing', () => {
  it('the steps under an arrow', () => {
    const s = `1. LDA${run(60_000)}x`;
    expect(timed(() => splitStepsText(s))).toBeLessThan(BUDGET);
    expect(splitStepsText('1. n-BuLi   ;  2. PhCHO')).toBe('1. n-BuLi\n2. PhCHO');
  });
  it('stereo descriptors and pasted HTML', () => {
    expect(timed(() => descriptorLetters(`R${run(60_000)}x`))).toBeLessThan(BUDGET);
    expect(timed(() => htmlToRich(`<p>a${'&nbsp; '.repeat(30_000)}b</p>`))).toBeLessThan(5 * BUDGET);
  });
});

describe('pasted tables', () => {
  it('a Document paste of tab-separated text with a long run of line breaks before its last row', () => {
    const text = 'Name\tYield' + '\n'.repeat(30_000) + 'X\t95';
    expect(timed(() => tsvTable(text))).toBeLessThan(BUDGET);
    expect(tsvTable('Name\tYield\nX\t95\n')?.length).toBe(2);
  });
});
