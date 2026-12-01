// @vitest-environment jsdom
//
// Batch 4 sweep of Document mode: each test fails before its fix.
import { describe, it, expect } from 'vitest';
import { captionRuns, fieldTexts, newDocument, objectRun, paraFromStyle, runStyleOf, type DocObject, type DocText } from '../src/document/document';
import { parseTextTag, runsFromChemDraw, textSum } from '../src/text/chemdraw-text';
import { grouped, groupOf, restackedGroup, stackOrder } from '../src/document/arrange';
import { findIssues, typingFormats } from '../src/text/chemtext';
import { formulaMatches as siFormulaMatches } from '../src/si/chemtext';
import { mathText } from '../src/document/math';
import { DocLayouter } from '../src/document/doc-layout';
import { documentMeasure } from '../src/text/font-measure';
import { textToTable } from '../src/document/table-convert';
import { formatNumber } from '../src/text/paragraphs';
import { MAX_SPIN, passwordOpens, passwordOpensAsync, spinAllowed, wordHash, wordHashAsync } from '../src/document/protect';
import { combineDocuments, compareDocuments } from '../src/document/compare';
import { COVER_END_MARK, COVER_MARK, removeCover } from '../src/document/quick-parts';
import { pastedObjects } from '../src/document/document';
import { useSiValue } from '../src/si/manuscript';
import { findAll } from '../src/document/find';
import { trackFormatting, trackFormattingIn } from '../src/document/revisions';
import * as rt from '../src/richtext';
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
  it('does not take a superscript character for the plain digit (2 is not in m², nor 10 in 10⁻³)', () => {
    expect(findAll('An area of 5 m² and 10⁻³ M.', '2')).toEqual([]);
    expect(findAll('An area of 5 m² and 10⁻³ M.', '-3')).toEqual([]);
    expect(findAll('Area 2 m², Cl₂ and 2.', '2').map(([a]) => a)).toEqual([5, 13, 19]);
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

describe('formulas with lanthanides and actinides', () => {
  const base = () => ({ pos: 'base' as const, italic: false });
  it('are found when written without subscripts, and ordinary words with them are not', () => {
    for (const f of ['Gd2O3', 'Yb(OTf)3', 'UO2', 'Eu(OTf)3', 'Sm2O3']) {
      const text = `Added ${f} to the flask.`;
      expect(findIssues(text, base).map((i) => text.slice(i.start, i.end)), f).toEqual([f]);
    }
    const prose = 'No. 3 was run at 25 C. See Fig 2, Part U2, Er 7 and Th 4 at 3 h.';
    expect(findIssues(prose, base)).toEqual([]);
  });
  // Symbols: IUPAC Periodic Table of the Elements (U is uranium, V vanadium, Ho holmium). Pr and
  // Ac are also propyl and acetyl, so Ac2O stays the anhydride either way.
  it('leave lab words alone: the U2OS cell line, UV lamps and wavelengths, HO2C written Ho2C', () => {
    const prose = 'U2OS cells under a UV254 lamp, then UV365, UV and Ho2C were used.';
    expect(findIssues(prose, base).map((i) => prose.slice(i.start, i.end))).toEqual([]);
    expect(siFormulaMatches(prose)).toEqual([]);
  });
  it('are found by the SI engine too (it has the same element list)', () => {
    for (const f of ['Gd2O3', 'Yb(OTf)3', 'UO2', 'Th(NO3)4', 'Lu2O3', 'Am2O3']) {
      expect(siFormulaMatches(`Added ${f} to it.`).map((m) => m.groups[0]), f).toEqual([f]);
    }
  });
});

describe('an anion\'s charge after its formula', () => {
  it('is raised, not made a second subscript (SO42-, PO43-)', () => {
    const base = () => ({ pos: 'base' as const, italic: false });
    for (const [f, fixed] of [['SO42-', 'SO₄²⁻'], ['PO43−', 'PO₄³⁻'], ['CO32-', 'CO₃²⁻']]) {
      const text = `The ${f} ion.`;
      const [issue] = findIssues(text, base);
      expect(issue.fixed, f).toBe(fixed);
      // the digit before the charge goes down; the charge's digit and sign go up
      expect(issue.edits.map((e) => [text.slice(e.start, e.end), e.pos])).toEqual([[f[f.length - 3], 'sub'], [f[f.length - 2], 'sup'], [f[f.length - 1], 'sup']]);
    }
  });
});

describe('LaTeX equations', () => {
  it('read \\frac with a space before its braces like \\frac without one', () => {
    const tight = mathText('\\frac{a}{b}');
    expect(tight).toBeTruthy();
    expect(mathText('\\frac {a}{b}')).toBe(tight);
    expect(mathText('\\frac{a} {b}')).toBe(tight);
    expect(mathText('x^ 2')).toBe(mathText('x^2'));
  });
  it('read an optional argument after a space (\\sqrt [3]{x}), and keep a space that is not before one', () => {
    expect(mathText('\\sqrt [3]{x}')).toBe(mathText('\\sqrt[3]{x}'));
    expect(mathText('\\xrightarrow [a]{b}')).toBe(mathText('\\xrightarrow[a]{b}'));
    expect(mathText('\\sqrt x')).toBe(mathText('\\sqrt{x}'));
  });
});

describe('footnotes and widow control', () => {
  it('keeps every footnote with its line when a last line is not left alone at the top of a page', () => {
    const measure = documentMeasure((t: string, size: number) => t.length * size * 0.5);
    let moved = 0;
    for (let filler = 1; filler < 70; filler++) {
      const d = newDocument();
      const st = runStyleOf(d.styles.Normal);
      const runs: TextRun[] = [];
      const paras = [];
      const objects: Record<number, DocObject> = {};
      for (let i = 0; i < filler; i++) { runs.push({ ...st, text: `line ${i}\n` }); paras.push(paraFromStyle(d.styles.Normal, {})); }
      // a long paragraph with a footnote after every fifth word
      for (let w = 0; w < 120; w++) {
        runs.push({ ...st, text: `word${w} ` });
        if (w % 5 === 4) { objects[w] = { kind: 'note', runs: [{ text: `Note ${w}.` }] }; runs.push(objectRun(w, { ...st, sup: true })); }
      }
      paras.push(paraFromStyle(d.styles.Normal, {}));
      const lay = new DocLayouter({ measure, drawingSize: () => ({ w: 200, h: 100 }) }).layout({ ...d, runs, paras, objects });
      const pageOfLine = (i: number) => lay.pages.findIndex((p) => i >= p.first && i < p.end);
      for (const id of Object.keys(objects).map(Number)) {
        const at = lay.text.lines.findIndex((l) => l.pieces.some((g) => g.obj === id));
        const placed = lay.objects.filter((o) => o.id === id);
        expect(placed.length, `note ${id} with ${filler} lines before`).toBe(1);
        expect(placed[0].page, `note ${id} with ${filler} lines before`).toBe(pageOfLine(at));
      }
      if (lay.pages.length > 1) moved++;
    }
    expect(moved).toBeGreaterThan(0);
  });
});

describe('Text to Table', () => {
  it('keeps the bookmarks of every paragraph it turns into the table', () => {
    const d = newDocument();
    const N = paraFromStyle(d.styles.Normal, {});
    const t: DocText = { ...d, runs: [{ text: 'a\tb\nc\td\ne\tf' }], paras: [{ ...N, marks: ['first'] }, { ...N, marks: ['second'] }, N] };
    const got = textToTable(t, 0, 1, { sep: 'tab', width: 200 });
    expect(got.t.paras.flatMap((p) => p.marks ?? []).sort()).toEqual(['first', 'second']);
  });
});

describe('list numbers from a file', () => {
  it('written in Roman numerals only as far as they go, never looping on a huge or odd count', () => {
    expect(formatNumber(3999, 'upperRoman')).toBe('MMMCMXCIX');
    expect(formatNumber(4000, 'lowerRoman')).toBe('4000');
    expect(formatNumber(Infinity, 'lowerRoman')).toBe('Infinity');
    expect(formatNumber(Infinity, 'upperLetter')).toBe('Infinity');
    expect(formatNumber(NaN, 'lowerLetter')).toBe('NaN');
    expect(formatNumber(2 ** 53, 'upperRoman')).toBe(String(2 ** 53));
  });
});

describe('opening a protected document', () => {
  it('does not run an unbounded number of hashing rounds a file asks for', () => {
    const t0 = Date.now();
    expect(passwordOpens({ edit: 'readOnly', hash: 'AAAA', salt: 'AAAA', alg: 'SHA-512', spin: 4_000_000_000 }, 'password')).toBe(false);
    expect(passwordOpens({ edit: 'readOnly', hash: 'AAAA', salt: 'AAAA', alg: 'SHA-512', spin: Infinity }, 'password')).toBe(false);
    expect(Date.now() - t0).toBeLessThan(1000);
  });
  // (the limit: [MS-OFFCRYPTO] 2.3.4.13, spinCount MUST NOT exceed 10,000,000)
  it('allows up to ten million rounds and no more', () => {
    expect(MAX_SPIN).toBe(10_000_000);
    expect(spinAllowed(10_000_000)).toBe(true);
    expect(spinAllowed(10_000_001)).toBe(false);
    expect(spinAllowed(0)).toBe(true);
    for (const bad of [-1, NaN, Infinity, 1.5]) expect(spinAllowed(bad), String(bad)).toBe(false);
  });
  it('does the rounds in chunks, giving the page back between them', async () => {
    const salt = 'AAAAAAAAAAAAAAAAAAAAAA==';
    let ticks = 0;
    const timer = setInterval(() => { ticks++; }, 0);
    const got = await wordHashAsync('open sesame', salt, 'SHA-1', 250_000);
    clearInterval(timer);
    expect(got).toBe(wordHash('open sesame', salt, 'SHA-1', 250_000));
    // (250,000 rounds are three chunks: the page ran twice in between)
    expect(ticks).toBeGreaterThanOrEqual(1);
    const p = { edit: 'readOnly' as const, salt, alg: 'SHA-1', spin: 120_000, hash: wordHash('pw', salt, 'SHA-1', 120_000) };
    expect(await passwordOpensAsync(p, 'pw')).toBe(true);
    expect(await passwordOpensAsync(p, 'no')).toBe(false);
    expect(await passwordOpensAsync({ ...p, spin: 10_000_001 }, 'pw')).toBe(false);
  }, 30000);
  it('still opens with the right password', () => {
    const p = { edit: 'readOnly' as const, salt: 'AAAAAAAAAAAAAAAAAAAAAA==', alg: 'SHA-512', spin: 50, hash: '' };
    p.hash = wordHash('open sesame', p.salt, p.alg, p.spin);
    expect(passwordOpens(p, 'open sesame')).toBe(true);
    expect(passwordOpens(p, 'open sesam')).toBe(false);
  });
});

describe('Compare', () => {
  it('sees a structure changed inside a table cell', () => {
    const atom = (x: number) => ({ atoms: [{ id: 1, x, y: 0, el: 'C' }], bonds: [], captions: [], arrows: [], shapes: [] });
    const make = (x: number): DocText => ({
      ...newDocument(), runs: [{ text: 'See ' }, { text: '￼', obj: 1 }, { text: '.' }], paras: [{}],
      objects: { 1: { kind: 'table', table: { cols: [100], rows: [[{ runs: [{ text: '￼', obj: 2 }] }]], head: 0, lines: 'grid' } }, 2: { kind: 'drawing', contents: atom(x) } } as never,
    });
    expect(compareDocuments(make(0), make(40), { author: 'Reviewer', date: '2026-10-22T12:00:00Z' }).changes).toBeGreaterThan(0);
    expect(compareDocuments(make(0), make(0), { author: 'Reviewer', date: '2026-10-22T12:00:00Z' }).changes).toBe(0);
  });
});

describe('Remove Cover Page', () => {
  it('leaves the text after it as it was, tracked changes included', () => {
    const d = newDocument();
    const rev = 'ins|Researcher|2026-01-01T00:00:00Z';
    const N = paraFromStyle(d.styles.Normal, {});
    const t: DocText = {
      ...d,
      runs: [{ text: 'Title\n' }, { text: 'Body one, ' }, { text: 'added', rev }, { text: '\n' }, { text: 'Body two.' }],
      paras: [{ ...N, marks: [COVER_MARK, COVER_END_MARK] }, { ...N, pageBreak: true }, N],
    };
    const got = removeCover(t);
    expect(got.runs).toEqual([{ text: 'Body one, ' }, { text: 'added', rev }, { text: '\nBody two.' }]);
  });
});

describe('No Markup', () => {
  it('leaves a figure in deleted text off the page, inline or floating, and All Markup keeps it', () => {
    const measure = documentMeasure((t: string, size: number) => t.length * size * 0.5);
    const d = newDocument();
    const st = runStyleOf(d.styles.Normal);
    const del = 'del|Researcher|2026-01-01T00:00:00Z';
    const draw = { atoms: [{ id: 1, x: 0, y: 0, el: 'C' }], bonds: [], captions: [], arrows: [], shapes: [] };
    const t: DocText = {
      ...d, runs: [{ ...st, text: 'See ' }, { ...objectRun(1, st), rev: del }, { ...st, text: ' and ' }, { ...objectRun(2, st), rev: del }, { ...st, text: ' here.' }], paras: [paraFromStyle(d.styles.Normal, {})],
      objects: { 1: { kind: 'drawing', contents: draw }, 2: { kind: 'drawing', contents: draw, float: { wrap: 'square', x: 0, y: 0 } } } as never,
    };
    const ids = (mode: 'all' | 'none' | 'original') => {
      const lay = new DocLayouter({ measure, drawingSize: () => ({ w: 50, h: 30 }) });
      lay.review = { mode };
      return lay.layout(t).objects.map((o) => o.id).sort();
    };
    expect(ids('all')).toEqual([1, 2]);
    expect(ids('none')).toEqual([]);
    expect(ids('original')).toEqual([1, 2]);
  });

  it('leaves a figure in deleted text off the page in a table cell, and a deleted floating one does not push its paragraph', () => {
    const measure = documentMeasure((t: string, size: number) => t.length * size * 0.5);
    const d = newDocument();
    const st = runStyleOf(d.styles.Normal);
    const del = 'del|Researcher|2026-01-01T00:00:00Z';
    const draw = { atoms: [{ id: 1, x: 0, y: 0, el: 'C' }], bonds: [], captions: [], arrows: [], shapes: [] };
    const table = { cols: [200], rows: [[{ runs: [{ ...st, text: 'In a cell ' }, { ...objectRun(2, st), rev: del }] }]], head: 0, lines: 'grid' };
    const filler = Array.from({ length: 28 }, (_v, i) => `Line ${i}`).join('\n');
    const t: DocText = {
      ...d,
      runs: [{ ...st, text: `${filler}\n` }, { ...objectRun(1, st), rev: del }, { ...st, text: ' Next paragraph.\n' }, objectRun(3, st), { ...st, text: '\n' }],
      paras: Array.from({ length: 30 }, () => paraFromStyle(d.styles.Normal, {})),
      objects: { 1: { kind: 'drawing', contents: draw, float: { wrap: 'topBottom', x: 0, y: 0 } }, 2: { kind: 'drawing', contents: draw }, 3: { kind: 'table', table } } as never,
    } as DocText;
    const lay = (mode: 'all' | 'none') => {
      const l = new DocLayouter({ measure, drawingSize: () => ({ w: 50, h: 300 }) });
      l.review = { mode };
      return l.layout(t);
    };
    expect(lay('all').objects.map((o) => o.id).sort()).toContain(2);
    expect(lay('none').objects.map((o) => o.id).filter((id) => id !== 3)).toEqual([]);
    // the deleted float is 300 points tall: with it shown, its paragraph goes to the next page; with No Markup it stays
    const pageOf = (l: ReturnType<typeof lay>) => l.paraTops[28].page;
    expect(pageOf(lay('all'))).toBe(1);
    expect(pageOf(lay('none'))).toBe(0);
  });

  it('numbers footnotes without the ones deleted text leaves out', () => {
    const measure = documentMeasure((t: string, size: number) => t.length * size * 0.5);
    const d = newDocument();
    const st = runStyleOf(d.styles.Normal);
    const del = 'del|Researcher|2026-01-01T00:00:00Z';
    const t: DocText = {
      ...d, runs: [{ ...st, text: 'One' }, objectRun(1, st), { ...st, text: ' two' }, { ...objectRun(2, st), rev: del }, { ...st, text: ' three' }, objectRun(3, st), { ...st, text: '.' }],
      paras: [paraFromStyle(d.styles.Normal, {})],
      objects: { 1: { kind: 'note', runs: [{ text: 'A' }] }, 2: { kind: 'note', runs: [{ text: 'B' }] }, 3: { kind: 'note', runs: [{ text: 'C' }] } } as never,
    } as DocText;
    const shown = (mode: 'all' | 'none') => {
      const l = new DocLayouter({ measure, drawingSize: () => ({ w: 50, h: 30 }) });
      l.review = { mode };
      return l.layout(t).fields;
    };
    expect([1, 2, 3].map((id) => shown('all').get(id))).toEqual(['1', '2', '3']);
    expect([1, 3].map((id) => shown('none').get(id))).toEqual(['1', '2']);
  });
});

describe('Compare with big pictures in a table', () => {
  it('tells equal pictures from changed ones without comparing their data over and over', () => {
    const png = (seed: string) => `data:image/png;base64,${seed.repeat(400_000)}`;
    const make = (seeds: string[]): DocText => {
      const table = { cols: [100], rows: seeds.map((_s, i) => [{ runs: [{ text: `Row ${i} ` }, { text: '￼', obj: 10 + i }] }]), head: 0, lines: 'grid' } as TableData;
      const objects: Record<number, unknown> = { 1: { kind: 'table', table } };
      seeds.forEach((s, i) => { objects[10 + i] = { kind: 'picture', src: png(s), w: 10, h: 10 }; });
      const lines = Array.from({ length: 60 }, (_v, i) => `Paragraph ${i} of the text.`).join('\n');
      return { ...newDocument(), runs: [{ text: `${lines}\n` }, { text: '￼', obj: 1 }, { text: '\n' }], paras: Array.from({ length: 62 }, () => ({})), objects } as never;
    };
    const t0 = Date.now();
    const same = compareDocuments(make(['A', 'B', 'C', 'D']), make(['A', 'B', 'C', 'D']), { author: 'Reviewer', date: '2026-10-22T12:00:00Z' });
    expect(same.changes).toBe(0);
    const changed = compareDocuments(make(['A', 'B', 'C', 'D']), make(['A', 'B', 'X', 'D']), { author: 'Reviewer', date: '2026-10-22T12:00:00Z' });
    expect(changed.changes).toBeGreaterThan(0);
    expect(Date.now() - t0).toBeLessThan(4000);
  }, 20000);
});

describe('Combine', () => {
  it('keeps both reviewers\' figures inserted in the same place', () => {
    const draw = (x: number) => ({ atoms: [{ id: 1, x, y: 0, el: 'C' }], bonds: [], captions: [], arrows: [], shapes: [] });
    const ins = (who: string) => `ins|${who}|2026-01-01T00:00:00Z`;
    const make = (who: string, x: number): DocText => ({
      ...newDocument(), runs: [{ text: 'See ' }, { text: '￼', obj: 1, rev: ins(who) }, { text: ' here.' }], paras: [{}],
      objects: { 1: { kind: 'drawing', contents: draw(x) } } as never,
    });
    const { doc } = combineDocuments(make('Reviewer A', 0), make('Reviewer B', 40), { author: 'Combiner', date: '2026-10-22T12:00:00Z' });
    const drawings = doc.runs.filter((r) => r.obj !== undefined);
    expect(drawings).toHaveLength(2);
    expect(new Set(drawings.map((r) => JSON.stringify(doc.objects[r.obj!]))).size).toBe(2);
  });
});

describe('pasting a reference from another document', () => {
  it('does not point it at whatever has its number here', () => {
    const here: DocText = { ...newDocument(), runs: [{ text: 'x' }], paras: [{}], objects: { 1: { kind: 'seq', name: 'Compound' } } as never };
    // copied from another document: a mention of its number 1, which was not copied
    const own = { 7: { kind: 'ref', target: 1 } } as never;
    const out = pastedObjects(here, own, false);
    const pasted = out.objects[out.ids.get(7)!] as { kind: 'ref'; target: number };
    expect(pasted.target).not.toBe(1);
    expect(out.objects[pasted.target]).toBeUndefined();
    // from this same document, it still points at its number
    const same = pastedObjects(here, own, true);
    expect((same.objects[same.ids.get(7)!] as { target: number }).target).toBe(1);
  });
});

describe('a hyphen after a formula', () => {
  const base = () => ({ pos: 'base' as const, italic: false });
  it('is a charge only at the end of the word, by the IUPAC rule of two digits', () => {
    // (IUPAC Red Book 2005, IR-4.4.2.2: the charge's number before its sign, the count before that)
    const b12 = findIssues('The B12H122- ion.', base)[0];
    expect(b12.fixed).toBe('B₁₂H₁₂²⁻');
    const cr = findIssues('Cr2O72- here', base)[0];
    expect(cr.fixed).toBe('Cr₂O₇²⁻');
  });
  it('is no charge when the name goes on after it (C6H12-based, C6H12-1,2-diol, C6H14-hexane)', () => {
    for (const [word, fixed] of [['C6H12-based', 'C₆H₁₂'], ['C6H12-1,2-diol', 'C₆H₁₂'], ['C6H14-hexane', 'C₆H₁₄']] as const) {
      const text = `The ${word} here.`;
      const [issue] = findIssues(text, base);
      expect(issue.fixed, word).toBe(fixed);
      expect(issue.edits.every((e) => e.pos === 'sub'), word).toBe(true);
      expect(issue.end - issue.start, word).toBe(fixed.length);
    }
  });
  it('is raised as it is typed, when the word ends after it', () => {
    const typed = 'Cr2O72- ';
    // (the digits went down as the hyphen was typed)
    const look = (i: number) => ({ pos: /\d/.test(typed[i]) ? ('sub' as const) : ('base' as const), italic: false });
    const edits = typingFormats(typed, 7, look);
    expect(edits.filter((e) => e.pos === 'sup').map((e) => [e.start, e.end])).toEqual([[5, 6], [6, 7]]);
  });
});

describe('tracked formatting of many places at once (Replace All with a look)', () => {
  const who = { author: 'Researcher', date: '2026-01-01T00:00:00Z' };
  it('marks the same as one place after another', () => {
    const before: TextRun[] = [{ text: 'in vacuo and in vacuo, then ' }, { text: 'in vacuo', bold: true }, { text: ' again.' }];
    const text = rt.plainText(before);
    const hits = findAll(text, 'in vacuo');
    const after = hits.reduce((runs, [a, b]) => rt.applyStyle(runs, a, b, { italic: true }), before);
    const one = hits.reduce((runs, [a, b]) => trackFormatting(before, runs, a, b, who), after);
    expect(trackFormattingIn(before, after, hits, who)).toEqual(one);
    expect(one.filter((r) => r.fmt).map((r) => r.text)).toEqual(['in vacuo', 'in vacuo', 'in vacuo']);
  });
  it('takes one pass, not one for each place', () => {
    const before: TextRun[] = Array.from({ length: 6000 }, (_v, i) => ({ text: i % 2 ? 'in vacuo ' : 'word ' }));
    const text = rt.plainText(before);
    const hits = findAll(text, 'in vacuo');
    const after = rt.applyStyle(before, 0, text.length, { italic: true });
    const t0 = Date.now();
    const got = trackFormattingIn(before, after, hits, who);
    expect(hits).toHaveLength(3000);
    expect(got.filter((r) => r.fmt).length).toBeGreaterThan(0);
    expect(Date.now() - t0).toBeLessThan(1500);
  });
});

describe('Use SI Value in a cell with more than the number', () => {
  const cellOf = (t: DocText) => ((t.objects[2] as { table: TableData }).table.rows[0][1].runs.map((r) => r.text).join(''));
  const make = (text: string): DocText => ({
    ...newDocument(), runs: [{ text: 'T\n' }, objectRun(2, {})], paras: [{}, {}],
    objects: { 2: { kind: 'table', table: { cols: [100, 100], rows: [[{ runs: [{ text: '2a' }] }, { runs: [{ text }] }]], head: 0, lines: 'grid' } } } as never,
  });
  const finding = (manuscript: string, start: number, end: number) => ({ level: 'problem', key: 'k', id: '2a', what: 'yield', manuscript, si: '85', where: '', message: '', at: { table: 2, row: 0, col: 1, start, end } }) as never;
  it('puts the value in the place found, where the recorded text starts with another value (quant. (99%))', () => {
    const text = 'quant. (99%)';
    const got = useSiValue(make(text), finding(text, 8, 11));
    expect(got).not.toBeNull();
    expect(cellOf(got!)).toBe('quant. (85%)');
  });
  it('still turns the change down when the place no longer holds a value the check saw', () => {
    expect(useSiValue(make('quant. (97%)'), finding('quant. (99%)', 8, 11))).toBeNull();
  });
});
