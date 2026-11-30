// @vitest-environment jsdom
//
// Batch 4 sweep of Document mode: each test fails before its fix.
import { describe, it, expect } from 'vitest';
import { captionRuns, fieldTexts, newDocument, objectRun, paraFromStyle, runStyleOf, type DocObject, type DocText } from '../src/document/document';
import { parseTextTag, runsFromChemDraw, textSum } from '../src/text/chemdraw-text';
import { grouped, groupOf, restackedGroup, stackOrder } from '../src/document/arrange';
import { findAll } from '../src/document/find';
import { firstNumber } from '../src/document/sort';
import { proofProblems, type ProofProblem } from '../src/ui/doc-proofing-ui';
import type { TableData, TextRun } from '../src/model';

describe('cross-references to captions inside table cells', () => {
  it('read only their own cell, not the cell before it', () => {
    const d = newDocument();
    const st = runStyleOf(d.styles.Caption);
    const n = runStyleOf(d.styles.Normal);
    const cell = (seq: number): TextRun[] => [...captionRuns('Figure', '', seq, st), { ...st, text: ' text' }];
    const table: TableData = { cols: [100, 100], rows: [[{ runs: cell(2) }, { runs: cell(3) }]], head: 0, lines: 'grid' };
    const runs: TextRun[] = [objectRun(1, n), { ...n, text: '\nSee ' }, objectRun(4, n)];
    const N = paraFromStyle(d.styles.Normal, {});
    const t: DocText = {
      ...d, runs, paras: [N, N],
      objects: { 1: { kind: 'table', table }, 2: { kind: 'seq', name: 'Figure' }, 3: { kind: 'seq', name: 'Figure' }, 4: { kind: 'ref', target: 3 } } as Record<number, DocObject>,
    };
    expect(fieldTexts(t).get(4)).toBe('Figure 2');
  });
});

describe('a text tag read from a CDXML file', () => {
  it('does not stop the import when its links or looks are not lists', () => {
    const runs: TextRun[] = [{ text: 'ethanol' }];
    const tag = (extra: object) => parseTextTag(JSON.stringify({ v: 1, sum: textSum('ethanol'), ...extra }));
    expect(() => runsFromChemDraw(runs, tag({ links: { a: 1 } }))).not.toThrow();
    expect(() => runsFromChemDraw(runs, tag({ links: [5, null] }))).not.toThrow();
    expect(() => runsFromChemDraw(runs, tag({ looks: [7] }))).not.toThrow();
    expect(runsFromChemDraw(runs, tag({ links: [[0, 3, 'https://example.org']] })).runs[0].link).toBe('https://example.org');
  });
});

describe('Find', () => {
  it('finds a formula whose digits are Unicode subscript characters, by either spelling', () => {
    const text = 'Wash with CH₂Cl₂ twice.';
    expect(findAll(text, 'CH2Cl2')).toEqual([[10, 16]]);
    expect(findAll(text, 'CH₂Cl₂')).toEqual([[10, 16]]);
  });
});

describe('Sort', () => {
  it('reads .5e3 as 500, not 0.5', () => {
    expect(firstNumber('.5e3')).toBe(500);
    expect(firstNumber('-.25E-2 g')).toBeCloseTo(-0.0025);
    expect(firstNumber('.5')).toBe(0.5);
  });
});

describe('Bring Forward and Send Backward on a group of figures', () => {
  function three(): DocText {
    const d = newDocument();
    const st = { font: 'Calibri', size: 11 };
    const pic = (x: number): DocObject => ({ kind: 'picture', src: 'data:image/png;base64,AAAA', w: 100, h: 50, px: { w: 1, h: 1 }, float: { wrap: 'square', x, y: 0 } });
    const runs: TextRun[] = [1, 2, 3].map((id) => ({ ...st, obj: id, text: '￼' }));
    return { ...d, runs: [...runs, { ...st, text: 'Text.' }], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: pic(0), 2: pic(50), 3: pic(100) } };
  }
  it('moves the group past the figure above it, as one block', () => {
    const t = grouped(three(), [1, 2]);
    expect(stackOrder(restackedGroup(t, groupOf(t, 1), 'forward'))).toEqual([3, 1, 2]);
  });
  it('leaves a group at the bottom there when sent backward, and keeps its own order', () => {
    const t = grouped(three(), [1, 2]);
    expect(stackOrder(restackedGroup(t, groupOf(t, 1), 'backward'))).toEqual([1, 2, 3]);
    expect(stackOrder(restackedGroup(t, groupOf(t, 1), 'front'))).toEqual([3, 1, 2]);
    const up = restackedGroup(t, groupOf(t, 1), 'front');
    expect(stackOrder(restackedGroup(up, groupOf(up, 1), 'back'))).toEqual([1, 2, 3]);
  });
});

describe('the Spelling and Grammar list', () => {
  const g = (start: number, end: number): ProofProblem => ({ kind: 'grammar', start, end, message: 'x', choices: [] });
  it('leaves out a grammar slip inside a misspelled word, and only that', () => {
    const got = proofProblems('abcdefghij', [[2, 6]], [], null, [g(3, 5), g(5, 8), g(0, 1)]);
    expect(got.map((p) => [p.kind, p.start, p.end])).toEqual([['grammar', 0, 1], ['spelling', 2, 6], ['grammar', 5, 8]]);
  });
  it('is made in a moment even with tens of thousands of problems', () => {
    const many = Array.from({ length: 40000 }, (_, i) => g(i * 2, i * 2 + 1));
    const t0 = Date.now();
    const got = proofProblems('x'.repeat(100000), [], [], null, many);
    expect(got).toHaveLength(40000);
    expect(Date.now() - t0).toBeLessThan(1000);
  });
});
