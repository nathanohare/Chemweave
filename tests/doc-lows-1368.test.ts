// @vitest-environment jsdom
//
// Document mode fixes from one batch of small review findings: the parts that need no window (each
// describe block names what was wrong). The window's own are in doc-lows-1368-ui.test.ts.

import { describe, expect, it } from 'vitest';
import type { ParaStyle, TextRun } from '../src/model';
import * as rt from '../src/richtext';
import { combineDocuments, compareDocuments } from '../src/document/compare';
import { DocFile, goneAsShown } from '../src/document/doc-file';
import { DocLayouter } from '../src/document/doc-layout';
import { fieldTexts, floatOf, newDocument, objectRun, objectsInText, pastedObjects, savedFieldTexts, type DocObject, type DocText } from '../src/document/document';
import { mathText } from '../src/document/math';
import { bibliography, blankRef, citationTexts, type Reference } from '../src/document/references';
import { decideEverywhere, decideFormatting, fmtText, goneInView, revText, setTrackFormatting, type ReviewView } from '../src/document/revisions';
import { textToTable } from '../src/document/table-convert';
import { citationFromCode } from '../src/document/zotero-live';
import { checkAgainstSi, compoundNumbers, linkTypedIds, mentionCounts, numberKey, renumberPlan, useSiValue, type SiView } from '../src/si/manuscript';
import { newNumberAt } from '../src/ui/doc-si';
import { cslFromRef, readCiteField, writeCite } from '../src/document/live-cites';
import { writeDocx } from '../src/io/docx-write';
import { readDocx } from '../src/io/docx-read';
import { writeDocumentFile } from '../src/io/doc-files';
import { unzipSync } from 'fflate';
import { TextEditing } from '../src/text/editing';
import type { Measure } from '../src/text/layout';

const who = { author: 'Researcher', date: '2026-12-16T10:00:00Z' };
const del = revText({ kind: 'del', ...who });
const measure = ((x: string, s: number) => x.length * s * 0.5) as unknown as Measure;
const layouter = () => new DocLayouter({ measure, drawingSize: () => ({ w: 200, h: 100 }) });
const doc = (runs: TextRun[], objects: Record<number, unknown> = {}, more: Partial<DocText> = {}): DocText => ({
  ...newDocument(), runs, paras: rt.plainText(runs).split('\n').map((): ParaStyle => ({})), objects: objects as DocText['objects'], ...more,
});
const obj = (id: number, more: Partial<TextRun> = {}): TextRun => ({ ...objectRun(id, {}), ...more });
const NO_MARKUP: ReviewView = { mode: 'none' } as ReviewView;
const hides = (r: TextRun): boolean => goneInView(r, NO_MARKUP);

describe('numbers in No Markup, with a caption and a citation deleted while changes are tracked', () => {
  const refs = ['A', 'B', 'C'].map((title, i): Reference => ({ ...blankRef(), id: `r${i + 1}`, title }));
  /** Figure 1 (deleted), Figure 2, a mention of Figure 2; a citation of A (deleted), then of B; the list. */
  const reviewed = (): DocText => doc([
    { text: 'Figure ', rev: del }, obj(1, { rev: del }), { text: '. Old\n', rev: del },
    { text: 'Figure ' }, obj(2), { text: '. New\nSee ' }, obj(3), { text: ' and ' },
    obj(4, { rev: del }), obj(5), { text: '\n' }, obj(6),
  ], {
    1: { kind: 'seq', name: 'Figure' }, 2: { kind: 'seq', name: 'Figure' }, 3: { kind: 'ref', target: 2 },
    4: { kind: 'cite', refs: ['r1'] }, 5: { kind: 'cite', refs: ['r2'] }, 6: { kind: 'bib' },
  }, { references: refs, citeStyle: 'acs-square' as never });

  it('count only what is shown, and everything in All Markup', () => {
    const t = reviewed();
    const none = fieldTexts(t, undefined, undefined, hides);
    expect(none.get(2)).toBe('1');
    expect(none.get(3)).toBe('Figure 1');
    expect(none.has(1)).toBe(false);
    expect(none.get(5)).toMatch(/1/);
    expect(bibliography(t, hides).map((e) => e.ref.id)).toEqual(['r2']);
    const all = fieldTexts(t);
    expect([all.get(1), all.get(2), all.get(3)]).toEqual(['1', '2', 'Figure 2']);
    expect(all.get(5)).toMatch(/2/);
    // as after Accept All
    const accepted = fieldTexts(decideEverywhere(t, true));
    for (const id of [2, 3, 5]) expect(none.get(id)).toBe(accepted.get(id));
  });
  it('leave out what a deleted table or note holds', () => {
    const t = doc([obj(1, { rev: del }), { text: '\n' }, obj(3)], {
      1: { kind: 'table', table: { cols: [90], head: 0, rows: [[{ runs: [obj(2), obj(4)] }]] } },
      2: { kind: 'seq', name: 'Table' }, 3: { kind: 'seq', name: 'Table' }, 4: { kind: 'cite', refs: ['r1'] },
    }, { references: refs });
    const got = fieldTexts(t, undefined, undefined, hides);
    expect(got.get(3)).toBe('1');
    expect(got.has(2)).toBe(false);
    expect(bibliography(t, hides)).toEqual([]);
  });
  it('are the ones shown on the page', () => {
    const f = new DocFile(reviewed());
    f.review = NO_MARKUP;
    expect(f.layout().fields.get(2)).toBe('1');
    f.review = { mode: 'all' } as ReviewView;
    expect(f.layout().fields.get(2)).toBe('2');
  });
  it('stay the reference manager\'s own while its text is shown: it counted every citation', () => {
    const t = reviewed();
    t.objects[5] = { kind: 'cite', refs: ['r2'], live: { text: '[2]', for: 'r2' } } as never;
    expect(citationTexts(t, hides).get(5)).toBe('[2]');
    expect(bibliography(t, hides).map((e) => e.ref.id)).toEqual(['r1', 'r2']);
  });
  it('are saved in Word and RTF files as shown, the deleted ones still with a number', async () => {
    const t = reviewed();
    const f = new DocFile(t);
    f.review = NO_MARKUP;
    f.layout();
    const gone = goneAsShown(f.t);
    expect(gone).toBeDefined();
    expect(savedFieldTexts(f.t, undefined, undefined, gone).get(1)).toBe('1');
    const deps = { picture: async () => null, gone: goneAsShown } as never;
    const xml = new TextDecoder().decode(unzipSync(await writeDocx(f.t, deps))['word/document.xml']);
    const live = xml.replace(/<w:del\b[\s\S]*?<\/w:del>/g, '');
    const said = [...live.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');
    expect(said).toContain('Figure 1. New');
    expect(said).toContain('See Figure 1');
    expect(said).not.toContain('Figure 2');
    const rtf = new TextDecoder().decode(await writeDocumentFile(f.t, 'x.rtf', deps));
    expect(rtf).not.toMatch(/Figure 2/);
    // (saved from All Markup, everything counts)
    f.review = { mode: 'all' } as ReviewView;
    f.layout();
    const whole = new TextDecoder().decode(unzipSync(await writeDocx(f.t, deps))['word/document.xml']);
    expect([...whole.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('')).toContain('See Figure 2');
  });
  it('a reference to a caption that is deleted, itself still shown, keeps the caption it names until the deletion is accepted', async () => {
    const t = doc([
      { text: 'Figure ', rev: del }, obj(1, { rev: del }), { text: '. Old\n', rev: del }, { text: 'Figure ' }, obj(2), { text: '. New\nSee ' }, obj(3),
    ], { 1: { kind: 'seq', name: 'Figure' }, 2: { kind: 'seq', name: 'Figure' }, 3: { kind: 'ref', target: 1 } });
    const f = new DocFile(t);
    f.review = NO_MARKUP;
    expect(f.layout().fields.get(3)).toBe('Figure 1');
    expect(savedFieldTexts(t, undefined, undefined, goneAsShown(f.t)).get(3)).toBe('Figure 1');
    const xml = new TextDecoder().decode(unzipSync(await writeDocx(f.t, { picture: async () => null, gone: goneAsShown } as never))['word/document.xml']);
    expect(xml).not.toContain('Reference source not found');
    // (the caption gone for good: as Word says it)
    expect(fieldTexts(decideEverywhere(t, true)).get(3)).toMatch(/^Error!/);
    // (and one to a caption that is nowhere, in any view)
    expect(fieldTexts(doc([obj(1)], { 1: { kind: 'ref', target: 9 } }), undefined, undefined, hides).get(1)).toMatch(/^Error!/);
  });
  it('saved from Original, whose hidden insertions are live text in the file, count everything', () => {
    const ins = revText({ kind: 'ins', ...who });
    const t = doc([
      { text: 'Figure ', rev: ins }, obj(1, { rev: ins }), { text: '. New\n', rev: ins }, { text: 'Figure ' }, obj(2), { text: '\nCited ' }, obj(4, { rev: ins }), obj(5),
    ], { 1: { kind: 'seq', name: 'Figure' }, 2: { kind: 'seq', name: 'Figure' }, 4: { kind: 'cite', refs: ['r1'] }, 5: { kind: 'cite', refs: ['r2'] } }, { references: refs });
    const f = new DocFile(t);
    f.review = { mode: 'original' } as ReviewView;
    expect(f.layout().fields.get(2)).toBe('1');
    const saved = savedFieldTexts(t, undefined, undefined, goneAsShown(f.t));
    expect([saved.get(1), saved.get(2)]).toEqual(['1', '2']);
    expect(bibliography(t, goneAsShown(f.t)).map((e) => e.ref.id)).toEqual(['r1', 'r2']);
  });
  it('kept from a manager\'s Word file saved in No Markup are not shown for all the citations', async () => {
    const t = { ...reviewed(), citeManager: 'zotero' } as DocText;
    const bytes = await writeDocx(t, { picture: async () => null, gone: () => hides } as never);
    const { doc: back } = await readDocx(bytes, { keepBibliography: () => true });
    const cites = objectsInText(back.runs).filter((id) => back.objects[id]?.kind === 'cite');
    expect(cites).toHaveLength(2);
    expect(citationTexts(back).get(cites[1])).toMatch(/2/);
    expect(citationTexts(back, hides).get(cites[1])).toMatch(/1/);
  });
});

describe('the rest of what is numbered in No Markup', () => {
  const refs = ['A', 'B'].map((title, i): Reference => ({ ...blankRef(), id: `r${i + 1}`, title }));
  it('a live citation that is itself deleted, or no longer in the text, does not keep the deleted ones counted', () => {
    const live = { kind: 'cite', refs: ['r1'], live: { text: '[1]', for: 'r1' } };
    const t = doc([obj(1, { rev: del }), obj(2)], { 1: live, 2: { kind: 'cite', refs: ['r2'] }, 3: live }, { references: refs });
    expect(citationTexts(t, hides).get(2)).toMatch(/1/);
    expect(citationTexts(t).get(2)).toMatch(/2/);
  });
  it('a caption number that starts again at each heading does not start at a deleted one', () => {
    const seq = { kind: 'seq', name: 'Figure', switches: '\\s 1' };
    const make = (runs: TextRun[], styles: string[]) => doc(runs, { 1: seq, 2: seq }, { paras: styles.map((style) => ({ style })) } as never);
    const text = (rev?: string, mark?: string): TextRun[] => [{ text: 'One\n' }, obj(1), { text: '\n' }, { text: 'Two', ...(rev ? { rev } : {}) }, { text: '\n', ...(mark ? { rev: mark } : {}) }, obj(2)];
    const styles = ['Heading1', 'Normal', 'Heading1', 'Normal'];
    expect(fieldTexts(make(text(), styles), undefined, undefined, hides).get(2)).toBe('1');
    // (deleted whole, and joined to the caption before it by a deleted paragraph mark)
    const joined = make([{ text: 'One\n' }, obj(1), { text: '\n', rev: del }, { text: 'Two\n' }, obj(2)], styles);
    for (const t of [make(text(del, del), styles), joined]) {
      expect(fieldTexts(t).get(2)).toBe('1');
      expect(fieldTexts(t, undefined, undefined, hides).get(2)).toBe('2');
    }
    expect(fieldTexts(decideEverywhere(joined, true)).get(2)).toBe('2');
  });
  it('a kept manager bibliography, when the citations fit both ways, stands for the citations it lists', async () => {
    // (the deleted citation is the last, so the number of the first is 1 either way)
    const t = { ...doc([obj(1), { text: ' and ' }, obj(2, { rev: del }), { text: '\n' }, obj(3)], { 1: { kind: 'cite', refs: ['r1'] }, 2: { kind: 'cite', refs: ['r2'] }, 3: { kind: 'bib' } }, { references: refs }), citeManager: 'zotero' } as DocText;
    const listed = async (gone?: (r: TextRun) => boolean) => (await readDocx(await writeDocx(t, { picture: async () => null, ...(gone ? { gone: () => gone } : {}) } as never), { keepBibliography: () => true })).doc;
    const back = await listed(hides);
    expect(bibliography(back)).toHaveLength(2);
    expect(bibliography(decideEverywhere(back, false))).toHaveLength(2);
    expect(bibliography(back, hides)).toHaveLength(1);
    expect(bibliography(decideEverywhere(back, true))).toHaveLength(1);
    // (saved from All Markup, its own entries still stand for both)
    const whole = await listed();
    const bib = Object.values(whole.objects).find((o) => o.kind === 'bib') as { live?: { for?: string; entries?: unknown[] } };
    expect([bib.live?.for?.split(' ').length, bib.live?.entries?.length]).toEqual([2, 2]);
  });
});

describe('the SI checks in No Markup, with a compound deleted while changes are tracked', () => {
  const view = { title: 'SI', pages: new Map(), targets: [
    { key: 'a', kind: 'compound', label: '1', caption: 'Phenol' }, { key: 'b', kind: 'compound', label: '2', caption: 'Anisole' },
  ], data: new Map([['a', { yield: '50' }], ['b', { yield: '85' }]]) } as unknown as SiView;
  /** Compound 1 (deleted), compound 2, and a table with its yield, retyped from 4 to 92. */
  const make = (more: { si?: boolean } = {}): DocText => doc([
    { text: 'Old ', rev: del }, obj(1, { rev: del, bold: true }), { text: '\n', rev: del }, { text: 'New ' }, obj(2, { bold: true }), { text: '\n' }, obj(3), { text: '\n' },
  ], {
    1: { kind: 'seq', name: 'Compound' }, 2: { kind: 'seq', name: 'Compound', ...(more.si ? { si: { '': 'b' } } : {}) }, 4: { kind: 'ref', target: 2 },
    3: { kind: 'table', table: { cols: [90, 90], head: 1, rows: [[{ runs: [{ text: 'Product' }] }, { runs: [{ text: 'Yield (%)' }] }], [{ runs: [obj(4)] }, { runs: [{ text: '4', rev: del }, { text: '92' }] }]] } },
  });
  it('use the numbers and the values on the page', () => {
    const t = make();
    expect(compoundNumbers(t, hides).map((n) => [n.seq, n.number])).toEqual([[2, '1']]);
    expect(compoundNumbers(t).map((n) => n.number)).toEqual(['1', '2']);
    // (not linked: the SI compound with the number shown)
    expect([...mentionCounts(t, view, hides)]).toEqual([['a', 2]]);
    expect([...mentionCounts(t, view)]).toEqual([['a', 1], ['b', 2]]);
    const found = checkAgainstSi(t, view, hides);
    expect(found.map((x) => [x.key, x.what, x.manuscript, x.si])).toEqual([['a', 'yield', '92', '50']]);
    // (as after Accept All)
    expect(checkAgainstSi(decideEverywhere(t, true), view).map((x) => x.message)).toEqual(found.map((x) => x.message));
    // the SI's value goes in the place of the one shown, the deleted text left alone
    const cell = (useSiValue(t, found[0])!.objects[3] as { table: { rows: { runs: TextRun[] }[][] } }).table.rows[1][1].runs;
    expect(cell.map((r) => [r.text, !!r.rev])).toEqual([['4', true], ['50', false]]);
  });
  it('offer no value where deleted text is inside the number', () => {
    const t = make();
    (t.objects[3] as { table: { rows: { runs: TextRun[] }[][] } }).table.rows[1][1].runs = [{ text: '9' }, { text: '1', rev: del }, { text: '2' }];
    const found = checkAgainstSi(t, view, hides);
    expect(found.map((x) => [x.manuscript, x.at])).toEqual([['92', undefined]]);
  });
  it('Renumber SI gives the SI the number shown', () => {
    const t = make({ si: true });
    expect(renumberPlan(t, view, hides)).toEqual([{ key: 'b', from: '2', to: '1' }]);
    expect(renumberPlan(t, view)).toEqual([]);
    expect(numberKey(t, 2, hides)).toEqual({ key: 'b', id: '1' });
  });
  it('typed numbers in deleted text are not made compound numbers, and the others keep their places', () => {
    const t = doc([{ text: 'Old 1\n', rev: del, bold: true }, { text: 'Then ' }, { text: '1', bold: true }, { text: '9', bold: true, rev: del }, { text: ' and ' }, { text: '2b', bold: true }]);
    const got = linkTypedIds(t, view, hides);
    // (nor the 1 of a number whose 9 is deleted: rejecting brings 19 back)
    expect(got.typed).toEqual(['2b']);
    expect(got.changed).toEqual([{ from: '2', to: '1' }]);
    expect(rt.plainText(got.t.runs)).toBe('Old 1\nThen 19 and \uFFFCb');
  });
  it('a new number is counted without the deleted ones', () => {
    const t = make();
    expect(newNumberAt(t, new Set([2]), 12, null, hides)).toBe(2);
    expect(newNumberAt(t, new Set([1, 2]), 12, null, hides)).toBe(2);
  });
});

describe('Check Chemistry\'s formatting while changes are tracked', () => {
  const make = (text: string, track = true) => new TextEditing({ runs: [{ text }], justify: 'left' }, { size: 10, track: track ? () => who : undefined } as never, (x, z) => x.length * z * 0.5, 10);
  it('is a tracked formatting change that Reject takes back', () => {
    setTrackFormatting(true);
    const ed = make('H2O and CO2');
    ed.track = () => who as never;
    ed.fix([{ start: 10, end: 11, pos: 'sub' }, { start: 1, end: 2, pos: 'sub' }] as never);
    const runs = ed.t.runs;
    expect(runs.filter((r) => r.sub && r.fmt).map((r) => r.text)).toEqual(['2', '2']);
    expect(decideFormatting(runs, false).some((r) => r.sub)).toBe(false);
    expect(decideFormatting(runs, true).filter((r) => r.sub)).toHaveLength(2);
  });
  it('leaves another reviewer\'s change on characters it does not change', () => {
    setTrackFormatting(true);
    const theirs = fmtText({ author: 'Example Lab', date: who.date, old: {} } as never);
    const ed = new TextEditing({ runs: [{ text: 'H' }, { text: '2', sub: true, fmt: theirs }, { text: 'O and CO2' }], justify: 'left' }, { size: 10 } as never, (x, z) => x.length * z * 0.5, 10);
    ed.track = () => who as never;
    ed.fix([{ start: 1, end: 2, pos: 'sub' }, { start: 10, end: 11, pos: 'sub' }] as never);
    const subs = ed.t.runs.filter((r) => r.sub);
    expect(subs).toHaveLength(2);
    expect(subs[0].fmt).toBe(theirs);
    expect(subs[1].fmt).toMatch(/^Researcher\|/);
  });
  it('is not marked with changes not tracked', () => {
    const ed = make('H2O', false);
    ed.fix([{ start: 1, end: 2, pos: 'sub' }] as never);
    expect(ed.t.runs.some((r) => r.fmt)).toBe(false);
    expect(ed.t.runs.find((r) => r.sub)?.text).toBe('2');
  });
  it('changes many words in one pass, as one at a time does', () => {
    const rnd = ((s) => () => (s = (s * 16807) % 2147483647) / 2147483647)(1368);
    const other = { author: 'Example Lab', date: who.date };
    for (let round = 0; round < 60; round++) {
      const runs: TextRun[] = Array.from({ length: 12 }, () => ({
        text: 'abcdefghij\n'.slice(Math.floor(rnd() * 5), 6 + Math.floor(rnd() * 6)), ...(rnd() < 0.3 ? { bold: true } : {}),
        ...(rnd() < 0.4 ? { rev: revText({ kind: rnd() < 0.5 ? 'ins' : 'del', ...(rnd() < 0.5 ? who : other) }) } : {}),
      }));
      const text = rt.plainText(runs);
      const edits: { start: number; end: number; text: string }[] = [];
      for (let at = 0; at < text.length - 4;) {
        const start = at + Math.floor(rnd() * 4), end = Math.min(text.length, start + 1 + Math.floor(rnd() * 5));
        if (end > start && !text.slice(start, end).includes('\n')) edits.push({ start, end, text: rnd() < 0.2 ? '' : 'XYZ'.slice(Math.floor(rnd() * 3)) });
        at = end;
      }
      const start = () => { const ed = new TextEditing({ runs, justify: 'left' }, { size: 10 } as never, (x, z) => x.length * z * 0.5, 10); ed.track = () => who as never; return ed; };
      const all = start(), each = start();
      const caret = Math.floor(rnd() * text.length);
      all.setCaret(caret);
      each.setCaret(caret);
      all.fix(edits as never, 'spell');
      for (const e of [...edits].reverse()) each.fix([e] as never, 'spell');
      expect(all.t.runs).toEqual(each.t.runs);
      expect(all.focus).toBe(each.focus);
    }
  });
  it('changes thousands of words with changes tracked quickly', () => {
    const n = 4000;
    const ed = make('teh cat '.repeat(n));
    ed.track = () => who as never;
    const t0 = performance.now();
    ed.fix(Array.from({ length: n }, (_v, i) => ({ start: 8 * i, end: 8 * i + 3, text: 'the' })) as never, 'spell');
    // (one pass takes a fraction of a second; one for each word took over a minute)
    expect(performance.now() - t0).toBeLessThan(5000);
    expect(decideEverywhere(doc(ed.t.runs), true).runs.map((r) => r.text).join('')).toBe('the cat '.repeat(n));
  });
  it('takes one pass however many places it changes', () => {
    const n = 6000;
    const ed = make('H2O '.repeat(n), false);
    const t0 = performance.now();
    ed.fix(Array.from({ length: n }, (_v, i) => ({ start: 4 * i + 1, end: 4 * i + 2, pos: 'sub' })) as never);
    // (one pass takes a fraction of a second; one for each place took most of a minute)
    expect(performance.now() - t0).toBeLessThan(4000);
    expect(ed.t.runs.filter((r) => r.sub)).toHaveLength(n);
  });
});

describe('Combine with a formatting change the reviewer tracked', () => {
  const look = fmtText({ ...who, old: {} } as never);
  it('keeps it as a change to accept or reject', () => {
    const base = doc([{ text: 'Dried in vacuo overnight.' }]);
    const theirs = doc([{ text: 'Dried ' }, { text: 'in vacuo', italic: true, fmt: look }, { text: ' overnight.' }]);
    const { doc: got } = combineDocuments(base, theirs, { author: 'Researcher' });
    const run = got.runs.find((r) => r.text === 'in vacuo')!;
    expect([run.italic, !!run.fmt]).toEqual([true, true]);
    expect(decideFormatting(got.runs, false).some((r) => r.italic)).toBe(false);
    expect(rt.plainText(got.runs)).toBe('Dried in vacuo overnight.');
  });
  it('joins a change the original has on the same words, and rejecting puts back the look before both', () => {
    const base = doc([{ text: 'in vacuo', bold: true, fmt: look }]);
    const theirs = doc([{ text: 'in vacuo', italic: true, fmt: fmtText({ author: 'Example Lab', date: who.date, old: {} } as never) }]);
    const run = combineDocuments(base, theirs, { author: 'Researcher' }).doc.runs[0];
    expect([run.bold, run.italic, run.fmt]).toEqual([true, true, look]);
    const back = decideFormatting([run], false)[0];
    expect([back.bold, back.italic]).toEqual([undefined, undefined]);
    // (the reviewer took the same formatting off again: nothing is left to decide)
    const off = combineDocuments(base, doc([{ text: 'in vacuo', fmt: fmtText({ author: 'Example Lab', date: who.date, old: { bold: true } } as never) }]), { author: 'Researcher' }).doc.runs[0];
    expect([off.bold, off.fmt]).toEqual([undefined, undefined]);
  });
  it('moves characters one way when the original and the reviewer moved them opposite ways', () => {
    for (const [ours, theirs] of [['sup', 'sub'], ['sub', 'sup'], ['formula', 'sup']] as const) {
      const base = doc([{ text: '2', [ours]: true, fmt: look }]);
      const run = combineDocuments(base, doc([{ text: '2', [theirs]: true, fmt: fmtText({ author: 'Example Lab', date: who.date, old: {} } as never) }]), { author: 'Researcher' }).doc.runs[0];
      expect([run[ours], run[theirs]]).toEqual([undefined, true]);
      const back = decideFormatting([run], false)[0];
      expect([back.sub, back.sup, back.formula]).toEqual([undefined, undefined, undefined]);
    }
    // (a reviewer who only made it bold moves nothing)
    const bold = combineDocuments(doc([{ text: '2', sup: true, fmt: look }]), doc([{ text: '2', bold: true, fmt: look }]), { author: 'Researcher' }).doc.runs[0];
    expect([bold.sup, bold.bold]).toEqual([true, true]);
  });
  it('keeps it in a table cell too, and leaves text no one formatted alone', () => {
    const cell = (runs: TextRun[]) => doc([{ text: 'T\n' }, obj(1)], { 1: { kind: 'table', table: { cols: [90], head: 0, rows: [[{ runs }]] } } });
    const { doc: got } = combineDocuments(cell([{ text: 'in vacuo' }]), cell([{ text: 'in vacuo', italic: true, fmt: look }]), { author: 'Researcher' });
    const id = objectsInText(got.runs)[0];
    const run = (got.objects[id] as { table: { rows: { runs: TextRun[] }[][] } }).table.rows[0][0].runs[0];
    expect([run.italic, !!run.fmt]).toEqual([true, true]);
    expect(combineDocuments(doc([{ text: 'a' }]), doc([{ text: 'a' }]), { author: 'Researcher' }).doc.runs.some((r) => r.fmt)).toBe(false);
  });
});

describe('comparing when a caption number a reference goes to was replaced', () => {
  const make = (switches?: string) => doc([{ text: 'Figure ' }, obj(1), { text: '. Yields\nSee ' }, obj(2), { text: ' here.' }], {
    1: { kind: 'seq', name: 'Figure', ...(switches ? { switches } : {}) }, 2: { kind: 'ref', target: 1 },
  });
  for (const [name, run] of [['Compare', compareDocuments], ['Combine', combineDocuments]] as const) {
    it(`${name}: the reference still finds its caption after Accept All and after Reject All`, () => {
      const { doc: got } = run(make(), make('\\r 5'), { author: 'Researcher' });
      for (const accept of [true, false]) {
        const t = decideEverywhere(got, accept);
        const ref = objectsInText(t.runs).find((id) => t.objects[id]?.kind === 'ref')!;
        expect(fieldTexts(t).get(ref)).toMatch(/^Figure \d+$/);
        expect(rt.plainText(t.runs)).toBe('Figure \uFFFC. Yields\nSee \uFFFC here.');
      }
    });
  }
  const holders: Record<string, (runs: TextRun[]) => DocObject> = {
    'a table cell': (runs) => ({ kind: 'table', table: { cols: [90, 90], head: 0, rows: [[{ runs: [{ text: 'x' }] }, { runs }]] } }) as never,
    'a footnote': (runs) => ({ kind: 'note', runs, paras: [{}] }) as never,
    'a text box': (runs) => ({ kind: 'textbox', runs, paras: [{}], w: 90 }) as never,
  };
  for (const [where, hold] of Object.entries(holders)) for (const [name, run] of [['Compare', compareDocuments], ['Combine', combineDocuments]] as const) {
    it(`${name}: so does one in ${where}, and in one inside another`, () => {
      for (const deep of [false, true]) {
        const inner = (switches?: string) => doc([{ text: 'Figure ' }, obj(1), { text: '. Yields\nText ' }, obj(4), { text: ' here.' }], {
          1: { kind: 'seq', name: 'Figure', ...(switches ? { switches } : {}) }, 2: { kind: 'ref', target: 1 },
          3: hold([{ text: 'See ' }, obj(2), { text: '.' }]),
          4: deep ? holders['a table cell']([obj(3)]) : hold([{ text: 'See ' }, obj(2), { text: '.' }]),
        });
        const { doc: got } = run(inner(), inner('\\r 5'), { author: 'Researcher' });
        for (const accept of [true, false]) {
          const t = decideEverywhere(got, accept);
          const texts = fieldTexts(t);
          const refs = [...texts].filter(([id]) => t.objects[id]?.kind === 'ref').map(([, s]) => s);
          expect(refs).toEqual([accept ? 'Figure 5' : 'Figure 1']);
        }
      }
    });
  }
  it('leaves a reference whose caption did not change untracked', () => {
    expect(compareDocuments(make(), make(), { author: 'Researcher' }).changes).toBe(0);
  });
});

describe('a Zotero citation that names its item without the item\'s details', () => {
  it('leaves the reference it is linked to as it was', () => {
    const uri = 'http://zotero.org/users/local/abc/items/EXAMPLE1';
    const had: Reference = { ...blankRef(), id: 'r1', title: 'NMR Chemical Shifts of Trace Impurities', authors: ['Fulmer, Gregory R.'], year: '2010', live: { app: 'zotero', id: '7', uris: [uri], item: { id: 7, title: 'NMR Chemical Shifts of Trace Impurities' } } as never };
    const code = (item: object) => `ITEM CSL_CITATION ${JSON.stringify({ citationID: 'x', citationItems: [{ id: 7, uris: [uri], ...item }] })}`;
    for (const item of [{}, { itemData: {} }, { itemData: { id: 7, type: 'article-journal' } }, { itemData: null },
      { itemData: { id: 7, title: '', author: [], DOI: '' } }, { itemData: { id: 7, type: 'article-journal', language: 'en' } }]) {
      const got = citationFromCode(code(item), [had])!;
      expect(got.ids).toEqual(['r1']);
      expect(got.list.find((r) => r.id === 'r1')!.title).toBe(had.title);
      expect(got.list.find((r) => r.id === 'r1')!.authors).toEqual(had.authors);
    }
    // (one that gives only part, without a title, fills that in and empties nothing)
    const part = citationFromCode(code({ itemData: { id: 7, type: 'article-journal', title: '', volume: '29' } }), [had])!.list[0];
    expect([part.title, part.authors, part.year, part.volume]).toEqual([had.title, had.authors, had.year, '29']);
    // (one with details still brings the reference up to date)
    expect(citationFromCode(code({ itemData: { id: 7, type: 'article-journal', title: 'A New Title' } }), [had])!.list[0].title).toBe('A New Title');
  });
});

describe('a reference manager\'s item with only part of its details', () => {
  const uri = 'http://zotero.org/users/local/abc/items/EXAMPLE1';
  it('keeps the kind of reference when the item does not say one', () => {
    const had: Reference = { ...blankRef(), id: 'r1', type: 'article', title: 'NMR Chemical Shifts of Trace Impurities', live: { app: 'zotero', id: '7', uris: [uri] } };
    const got = (data: object) => citationFromCode(`ITEM CSL_CITATION ${JSON.stringify({ citationItems: [{ id: 7, uris: [uri], itemData: data }] })}`, [had])!.list[0];
    expect([got({ id: 7, volume: '29' }).type, got({ id: 7, volume: '29' }).volume]).toEqual(['article', '29']);
    expect(got({ id: 7, title: 'A New Title' }).type).toBe('article');
    expect(got({ id: 7, type: 'book', title: 'A New Title' }).type).toBe('book');
  });
  it('keeps what no field here holds (an ISBN, a language) to go back as it came, and nothing for an empty one', () => {
    const read = (data: object) => readCiteField(`ADDIN CSL_CITATION ${JSON.stringify({ citationID: 'x', citationItems: [{ id: 'ITEM-1', uris: ['http://www.mendeley.com/documents/?uuid=example'], itemData: data }], mendeley: { formattedCitation: '1' } })}`)!.items[0].ref;
    const ref = read({ id: 'ITEM-1', type: 'book', ISBN: '978-0-00-000000-2', language: 'en' });
    expect(cslFromRef(ref)).toMatchObject({ type: 'book', ISBN: '978-0-00-000000-2', language: 'en' });
    expect(writeCite('mendeley', [ref], undefined, '1').instr).toContain('978-0-00-000000-2');
    expect(read({ id: 'ITEM-1', type: 'book', title: '', author: [], issued: {} }).live).not.toHaveProperty('item');
  });
});

describe('an equation as plain text, as in a table cell', () => {
  it('puts more than one term in brackets when something is over or under them all', () => {
    expect(mathText('\\overset{k}{A+B}')).toBe('(A + B)^k');
    expect(mathText('\\underset{k}{A+B}')).toBe('(A + B)_k');
    expect(mathText('\\overset{k}{\\frac{a}{b}}')).toBe('((a)/(b))^k');
    expect(mathText('\\overset{k}{\\left(A+B\\right)}')).toBe('(A + B)^k');
    expect(mathText('\\overset{k}{AB}')).toBe('AB^k');
    expect(mathText('A \\overset{k}{\\rightarrow} B')).toBe('A →^kB');
  });
  it('keeps what a root, an accent, a limit and a longer script say', () => {
    expect(mathText('\\sqrt[3]{x}')).toBe('√[3](x)');
    expect(mathText('\\sqrt{x}')).toBe('√(x)');
    expect(mathText('\\bar{x}')).toBe('x\u0305');
    expect(mathText('\\overline{AB}')).not.toBe('AB');
    expect(mathText('x^{n+1}')).toBe('x^(n + 1)');
    expect(mathText('x^2')).toBe('x^2');
    expect(mathText('')).toBe('');
  });
  it('keeps the limits of a sum or integral, and what is over or under a term', () => {
    expect(mathText('\\sum_{i=1}^{n} i')).toBe('∑_(i = 1)^n i');
    expect(mathText('\\int_0^1 x')).toBe('∫_0^1 x');
    expect(mathText('\\int x')).toBe('∫x');
    expect(mathText('\\overset{a}{X}')).toBe('X^a');
    expect(mathText('\\underset{x+1}{A}')).toBe('A_(x + 1)');
  });
  it('reads a charge or a negative power as one term, and an accent over nothing as nothing', () => {
    expect(mathText('Ca^{2+}')).toBe('Ca^2+');
    expect(mathText('SO_4^{2-}')).toBe('SO_4^2−');
    expect(mathText('10^{-3}')).toBe('10^−3');
    expect(mathText('x^{-n+1}')).toBe('x^(−n + 1)');
    expect(mathText('\\bar{}')).toBe('');
  });
});

describe('Convert Text to Table with a very wide line', () => {
  const many = (n: number) => Array.from({ length: n }, (_v, i) => `c${i}`).join(',');
  it('makes 63 columns at most, the last with the rest of the line', () => {
    const t = doc([{ text: `${many(5000)}\na,b` }]);
    const got = textToTable(t, 0, 1, { sep: 'comma', width: 400 } as never)!;
    const made = Object.values((got as unknown as { t?: DocText; doc?: DocText }).t?.objects ?? (got as unknown as DocText).objects).find((o) => o.kind === 'table') as { table: { cols: number[]; rows: { runs: TextRun[] }[][] } };
    expect(made.table.cols).toHaveLength(63);
    expect(made.table.rows.every((r) => r.length === 63)).toBe(true);
    const last = rt.plainText(made.table.rows[0][62].runs);
    expect(last.startsWith('c62,c63,')).toBe(true);
    expect(last.endsWith('c4999')).toBe(true);
    expect(rt.plainText(made.table.rows[1][1].runs)).toBe('b');
  });
});

describe('a paragraph moved to the next page for its footnote', () => {
  it('is on that page for the contents, bookmarks and links', () => {
    for (let lines = 30; lines < 60; lines++) {
      const runs: TextRun[] = [{ text: 'x\n'.repeat(lines) + 'Noted' }, obj(1), { text: '\nEnd' }];
      const t = doc(runs, { 1: { kind: 'note', runs: [{ text: 'Long note. '.repeat(120) }], paras: [{}] } });
      const lay = layouter().layout(t);
      for (const p of [lines, lines + 1]) {
        const first = lay.text.lines.findIndex((l) => l.para === p);
        const page = lay.pages.findIndex((g) => first >= g.first && first < g.end);
        expect([lines, p, lay.paraTops[p].page]).toEqual([lines, p, page]);
      }
    }
  });
});

describe('grouped figures copied and pasted', () => {
  const pic = (group?: number): DocObject => ({ kind: 'picture', src: 'data:,', w: 10, h: 10, float: { wrap: 'square', x: 0, y: 0, ...(group ? { group } : {}) } }) as never;
  it('are a group of their own, apart from the ones they were copied from', () => {
    const t = doc([obj(1), obj(2)], { 1: pic(1), 2: pic(1) });
    const { ids, objects } = pastedObjects(t, { 1: pic(1), 2: pic(1) }, true);
    const groups = [...ids.values()].map((id) => floatOf(objects[id])?.group);
    expect(groups[0]).toBeDefined();
    expect(groups[0]).toBe(groups[1]);
    expect(groups[0]).not.toBe(1);
  });
  it('leave the group when copied alone, and two groups stay two', () => {
    const t = doc([obj(1), obj(2)], { 1: pic(1), 2: pic(1) });
    const one = pastedObjects(t, { 1: pic(1) }, true);
    expect(floatOf(one.objects[[...one.ids.values()][0]])!.group).toBeUndefined();
    const two = pastedObjects(t, { 1: pic(1), 2: pic(1), 3: pic(2), 4: pic(2) }, false);
    const g = [1, 2, 3, 4].map((id) => floatOf(two.objects[two.ids.get(id)!])!.group);
    expect(g[0]).toBe(g[1]);
    expect(g[2]).toBe(g[3]);
    expect(new Set([1, g[0], g[2]]).size).toBe(3);
  });
});

describe('Use SI Value after the table\'s rows moved', () => {
  const view: SiView = {
    title: 'Example SI', pages: new Map(),
    targets: [{ key: 'c1', kind: 'compound', label: '2a', caption: 'Aspirin', mark: 'm1' }, { key: 'c2', kind: 'compound', label: '2b', caption: 'Caffeine', mark: 'm2' }],
    data: new Map([['c1', { yield: '85' }], ['c2', { yield: '90' }]]),
  } as never;
  // (bold, as a compound's number is written)
  const row = (id: string, y: string) => [{ runs: [{ text: id, bold: true }] }, { runs: [{ text: y }] }];
  const make = (...rows: ReturnType<typeof row>[]): DocText => doc([{ text: 'T\n' }, obj(1)], { 1: { kind: 'table', table: { cols: [90, 90], head: 1, rows: [row('Compound', 'Yield (%)'), ...rows] } } });
  it('does not put one compound\'s yield in another\'s row', () => {
    const t = make(row('2a', '80'), row('2b', '80'));
    const f = checkAgainstSi(t, view).find((x) => x.key === 'c1' && x.at)!;
    expect(f).toBeDefined();
    expect(useSiValue(t, f)).not.toBeNull();
    expect(useSiValue(make(row('2b', '80'), row('2a', '80')), f)).toBeNull();
    // (the row deleted)
    expect(useSiValue(make(row('2b', '80')), f)).toBeNull();
    // (another cell typed in: still the compound's row)
    expect(useSiValue(make(row('2a', '80'), row('2b', '95')), f)).not.toBeNull();
  });
});
