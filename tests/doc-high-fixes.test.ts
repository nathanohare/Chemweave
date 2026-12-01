// @vitest-environment jsdom
//
// Two fixes found in review of PR 912:
// 1. No Markup and Original views laid out tables a tracked change had deleted (or inserted), so
//    after Compare both versions of a table with a changed structure printed.
// 2. The chemistry check read the digits of a formula already written with subscripts and a raised
//    charge (C12H25 minus, as C12H₂₅⁻) as a count followed by a charge, and offered to turn them into one.

import { describe, it, expect } from 'vitest';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import { DocLayouter } from '../src/document/doc-layout';
import { revText } from '../src/document/revisions';
import { findIssues, type CharLook } from '../src/text/chemtext';
import * as rt from '../src/richtext';
import type { TableData, TextRun } from '../src/model';

const measure = (t: string, size: number) => t.length * size * 0.5;
const layouter = () => new DocLayouter({ measure, drawingSize: () => ({ w: 200, h: 100 }) });
const rev = (kind: 'ins' | 'del') => revText({ kind, author: 'Robin', date: '2026-10-22T10:00:00Z' });
const grid = (rows: string[][]): TableData => ({ cols: rows[0].map(() => 80), rows: rows.map((r) => r.map((s) => ({ runs: [{ text: s }] }))), head: 1, lines: 'grid' });

/** "Before", an old table (object 1, deleted), a new table (object 2, inserted) and "After": what Compare makes of a table whose structure changed. */
function compared(): DocText {
  const d = newDocument();
  const n = runStyleOf(d.styles.Normal);
  const runs: TextRun[] = [{ ...n, text: 'Before\n' }, { ...objectRun(1, n), rev: rev('del') }, { ...n, text: '\n' }, { ...objectRun(2, n), rev: rev('ins') }, { ...n, text: '\nAfter' }];
  const N = paraFromStyle(d.styles.Normal, {});
  return {
    ...d, runs: rt.normalizeRuns(runs), paras: [N, N, N, N],
    objects: { 1: { kind: 'table', table: grid([['Old', 'A'], ['1', '2']]) }, 2: { kind: 'table', table: grid([['New', 'A', 'B'], ['1', '2', '3'], ['4', '5', '6']]) } },
  };
}

/** The ids of the tables that have rows in the layout under a review view. */
function shownTables(review: DocLayouter['review']): number[] {
  const L = layouter();
  L.review = review;
  const lay = L.layout(compared());
  return [...new Set(lay.text.lines.filter((l) => l.block !== undefined).map((l) => l.block!))].sort();
}

describe('review views and tables a tracked change deleted or inserted', () => {
  it('All Markup shows both the deleted and the inserted table', () => {
    expect(shownTables({ mode: 'all' })).toEqual([1, 2]);
  });
  it('No Markup and Simple Markup show only the inserted table', () => {
    expect(shownTables({ mode: 'none' })).toEqual([2]);
    expect(shownTables({ mode: 'simple' })).toEqual([2]);
  });
  it('Original shows only the deleted table', () => {
    expect(shownTables({ mode: 'original' })).toEqual([1]);
  });
});

/** The same two tables in the header: the old one deleted, the new one inserted. */
function comparedHeader(): DocText {
  const c = compared();
  const n = runStyleOf(c.styles.Normal);
  const N = paraFromStyle(c.styles.Normal, {});
  const body = { runs: [{ ...objectRun(1, n), rev: rev('del') }, { ...n, text: '\n' }, { ...objectRun(2, n), rev: rev('ins') }], paras: [N, N] };
  return { ...c, hf: { ...c.hf, bodies: { header: body } } };
}
function headerTables(review: DocLayouter['review']): number[] {
  const L = layouter();
  L.review = review;
  const lay = L.layout(comparedHeader());
  return lay.hfs.filter((h) => h.kind === 'header').flatMap((h) => h.tables.map((x) => x.id)).filter((x, i, a) => a.indexOf(x) === i).sort();
}

describe('review views and a header\'s tables', () => {
  it('All Markup shows both, No Markup the inserted one, Original the deleted one', () => {
    expect(headerTables({ mode: 'all' })).toEqual([1, 2]);
    expect(headerTables({ mode: 'none' })).toEqual([2]);
    expect(headerTables({ mode: 'original' })).toEqual([1]);
  });
});

// Characters 0..n-1 of a text, the digits and sign in the places given as subscript or superscript.
const looks = (sub: number[], sup: number[]) => (i: number): CharLook => ({ pos: sup.includes(i) ? 'sup' : sub.includes(i) ? 'sub' : 'base', italic: false });

describe('the formula check and a charge already written', () => {
  // The rule: IUPAC Red Book 2005, IR-3.4 (a charge is a right superscript, its number before its sign).
  // A digit the person already lowered is the atom count, whatever the digits before a sign could mean
  // written plainly; C12H25- and C6H12+ stand for any formula with a count of two digits and a sign.
  it('leaves C12H25- alone when its digits are already subscript and its sign raised', () => {
    const text = 'C12H25-';
    expect(findIssues(text, looks([1, 2, 4, 5], [6]))).toEqual([]);
  });
  it('leaves C6H12+ alone when its digits are already subscript and its sign raised', () => {
    const text = 'C6H12+';
    expect(findIssues(text, looks([1, 3, 4], [5]))).toEqual([]);
  });
  it('still lowers the digits of C12H25-based, whose hyphen is no charge', () => {
    const text = 'C12H25-based';
    const issues = findIssues(text, looks([], []));
    expect(issues).toHaveLength(1);
    expect(issues[0].fixed).toBe('C₁₂H₂₅');
  });
  it('still offers the charge Fix for SO42- whose digits typing lowered but whose sign is still plain', () => {
    // typing lowers every digit of a formula word and never raises the sign: SO₄₂-
    const [issue] = findIssues('SO42-', looks([2, 3], []));
    expect(issue.fixed).toBe('SO₄²⁻');
    expect(issue.edits.map((e) => [e.start, e.pos])).toEqual([[3, 'sup'], [4, 'sup']]);
  });
  it('offers the Fix for formula-style SO42- (digits and sign only look raised and lowered by formula style)', () => {
    const derived = (pos: CharLook['pos']): CharLook => ({ pos, italic: false, derived: true });
    // formula style shows SO42- as SO₄₂⁻ (richtext formulaParts) without the person having chosen it
    const look = (i: number): CharLook => (i === 4 ? derived('sup') : i >= 2 ? derived('sub') : derived('base'));
    const [issue] = findIssues('SO42-', look);
    expect(issue.fixed).toBe('SO₄²⁻');
  });
  it('leaves C12H25- alone when its own subscripts and raised sign are set by hand', () => {
    const own = (i: number): CharLook => ({ pos: i === 6 ? 'sup' : [1, 2, 4, 5].includes(i) ? 'sub' : 'base', italic: false });
    expect(findIssues('C12H25-', own)).toEqual([]);
  });
  it('still reads SO42- written plainly as sulfate (count 4, charge 2-)', () => {
    const [issue] = findIssues('SO42-', looks([], []));
    expect(issue.fixed).toBe('SO₄²⁻');
  });
});
