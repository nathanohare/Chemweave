// @vitest-environment jsdom
//
// Bookmarks in headers, footers and endnotes, tracked paragraph ends inside table cells,
// text boxes, notes and headers of Word files, and the cursor after a window that failed. No chemistry values.
import { describe, expect, it } from 'vitest';
import { docMode } from './doc-mode-harness';
import { bookmarksOf } from '../src/document/bookmarks';
import { DocLayouter } from '../src/document/doc-layout';
import { fieldTexts, newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';
import { allTexts, decideEverywhere, revText } from '../src/document/revisions';
import { readDocumentFile, writeDocumentFile } from '../src/io/doc-files';
import type { ParaStyle, TextRun } from '../src/model';
import * as rt from '../src/richtext';
import { documentMeasure } from '../src/text/font-measure';

const SLOW = 60000;
type Text = { runs: TextRun[]; paras?: ParaStyle[] };
const doc = (t: Partial<DocText>): DocText => ({ ...newDocument(), ...t }) as DocText;
const rev = (kind: 'ins' | 'del') => revText({ kind, author: 'Researcher', date: '2026-01-01T00:00:00Z' });
const table = (...cells: Text[]): DocObject => ({ kind: 'table', table: { cols: cells.map(() => 100), head: 0, rows: [cells] } }) as never;
const field = (code: string, target: string) => ({ kind: 'field', code, target }) as never as DocObject;
const header = (b: Text, key = 'header'): DocText['hf'] => ({ ...newDocument().hf, bodies: { [key]: b } }) as never;
const reopened = async (t: DocText, name: string): Promise<DocText> =>
  (await readDocumentFile(await writeDocumentFile(t, name, { picture: async () => null as never, svgToPng: async () => new Uint8Array() } as never), name)).doc;
const layouter = () => new DocLayouter({ measure: documentMeasure((t: string, size: number) => t.length * size * 0.5), drawingSize: () => ({ w: 200, h: 100 }) });
const shownBy = (t: DocText, id: number) => layouter().layout(t).fields.get(id);
const lines = (n: number) => Array.from({ length: n }, (_x, i) => `Line ${i}`).join('\n');

describe('a field that points at a bookmark in a header or footer', () => {
  it('shows its words, also those in a table there', () => {
    const t = doc({
      runs: [objectRun(1, {}), objectRun(2, {}), { text: '\nEnd' }], paras: [{}, {}],
      objects: { 1: field('ref', 'Head'), 2: field('ref', 'CELL'), 3: table({ runs: [{ text: 'In a cell' }], paras: [{ marks: ['Cell'] }] }) },
      hf: header({ runs: [{ text: 'Top\nHead words\n' }, objectRun(3, {})], paras: [{}, { marks: ['Head'] }, {}] }, 'footer'),
    });
    const shown = fieldTexts(t);
    expect([shown.get(1), shown.get(2)]).toEqual(['Head words', 'In a cell']);
  });
  it('shows the fields in those words too', async () => {
    const t = doc({
      runs: [objectRun(1, {}), objectRun(2, {}), { text: '\nEnd' }], paras: [{}, {}], props: { title: 'Report', author: 'Researcher' } as never,
      objects: { 1: field('ref', 'Head'), 2: field('ref', 'Cell'), 3: field('title', ''), 4: field('author', ''), 5: table({ runs: [{ text: 'By ' }, objectRun(4, {})], paras: [{ marks: ['Cell'] }] }) },
      hf: header({ runs: [{ text: 'About ' }, objectRun(3, {}), { text: '\n' }, objectRun(5, {})], paras: [{ marks: ['Head'] }, {}] }),
    });
    for (const x of [t, await reopened(t, 'a.docx')]) expect([...fieldTexts(x).values()].slice(0, 2)).toEqual(['About Report', 'By Researcher']);
  }, SLOW);
  it('shows the page its section starts on', () => {
    const t = doc({
      runs: [objectRun(1, {}), { text: `\n${lines(120)}\nLast` }], paras: [{}, ...Array.from({ length: 120 }, () => ({})), { pageBreak: true, section: { kind: 'nextPage', hf: header({ runs: [{ text: 'Later' }], paras: [{ marks: ['Later'] }] }) } as never }],
      objects: { 1: field('pageref', 'Later') },
    });
    const lay = layouter().layout(t), page = lay.pages[lay.paraTops[121].page].number;
    expect(Number(page)).toBeGreaterThan(2);
    expect(lay.fields.get(1)).toBe(page);
  });
  it('goes to the bookmark in the text when the header has one of the same name', () => {
    const t = doc({ runs: [objectRun(1, {}), { text: '\nIn the text' }], paras: [{}, { marks: ['Same'] }], objects: { 1: field('ref', 'Same') }, hf: header({ runs: [{ text: 'In the header' }], paras: [{ marks: ['Same'] }] }) });
    expect(fieldTexts(t).get(1)).toBe('In the text');
  });
});

describe('a page reference to a bookmark in a table inside an endnote', () => {
  const inNote = (end: boolean) => doc({
    runs: [objectRun(4, {}), { text: '\n' }, objectRun(1, {}), { text: `\n${lines(150)}` }], paras: [{}],
    objects: {
      1: table({ runs: [{ text: 'a' }, objectRun(2, {})], paras: [{}] }),
      2: { kind: 'note', end, runs: [{ text: 'note ' }, objectRun(3, {})], paras: [{}] } as never,
      3: table({ runs: [{ text: 'in' }], paras: [{ marks: ['E'] }] }),
      4: field('pageref', 'E'),
    },
  });
  it('gives the page of the endnote when its mark is in a table', () => {
    const t = inNote(true), pages = layouter().layout(t).pages;
    expect(pages.length).toBeGreaterThan(2);
    expect(shownBy(t, 4)).toBe(pages[pages.length - 1].number);
  });
  it('gives the page of the table for a footnote', () => { expect(shownBy(inNote(false), 4)).toBe('1'); });
});

describe('a window that fails with an error', () => {
  it.each([['insert-bookmark', 'bookmarkDialog'], ['page-borders', 'pageBorders'], ['note-options', 'noteOptions'], ['track-changes', 'toggleTracking'], ['review-name', 'askReviewName'], ['manage-references', 'manageReferences']])('leaves the cursor in the cell it was opened from: %s', async (cmd, dialog) => {
    const { f, dm } = await docMode({ runs: [objectRun(1, {}), { text: '\nEnd' }], paras: [{}, {}], objects: { 1: table({ runs: [{ text: 'Cell words' }], paras: [{}] }) } });
    const d = dm as unknown as { startCell(id: number, r: number, c: number): boolean; run(cmd: string): boolean } & Record<string, () => Promise<void>>;
    d.startCell(1, 0, 0);
    f.box!.ed.select(2, 4);
    d[dialog] = () => Promise.reject(new Error('The window failed'));
    // (the error itself is still told, as any error is: not one of this test's own)
    const told: unknown[] = [], was = process.listeners('unhandledRejection');
    process.removeAllListeners('unhandledRejection');
    process.on('unhandledRejection', (e) => told.push(e));
    try {
      d.run(cmd);
      expect(f.box).toBeNull();
      await new Promise((r) => setTimeout(r, 20));
    } finally { process.removeAllListeners('unhandledRejection'); for (const l of was) process.on('unhandledRejection', l); }
    expect(told.map(String)).toEqual(['Error: The window failed']);
    expect([f.box?.cell, f.box?.ed.start, f.box?.ed.end]).toEqual([{ r: 0, c: 0 }, 2, 4]);
  }, SLOW);
});

describe('a tracked paragraph end in a Word file', () => {
  const text = (): Text => ({ runs: [{ text: 'One' }, { text: '\n', rev: rev('ins') }, { text: 'Two' }, { text: '\n', rev: rev('del') }, { text: 'Three\nFour' }], paras: [{}, {}, {}, {}] });
  const said = (x: Text) => rt.plainText(x.runs);
  it.each([
    ['a table cell', { objects: { 1: table(text()) } }],
    ['a text box', { objects: { 1: { kind: 'textbox', w: 200, ...text() } as never } }],
    ['a footnote', { objects: { 1: { kind: 'note', ...text() } as never } }],
    ['an endnote', { objects: { 1: { kind: 'note', end: true, ...text() } as never } }],
    ['a header', { objects: { 1: field('page', '') }, hf: header(text()) }],
  ] as [string, Partial<DocText>][])('in %s is a change after the file is opened again', async (_where, t) => {
    const back = await reopened(doc({ runs: [{ text: 'Text ' }, objectRun(1, {}), { text: '\nEnd' }], paras: [{}, {}], ...t }), 'a.docx');
    const own = (d: DocText) => allTexts(d).map(said).filter((s) => s.includes('Three'));
    expect(own(back)).toEqual(['One\nTwo\nThree\nFour']);
    expect(own(decideEverywhere(back, true))).toEqual(['One\nTwoThree\nFour']);
    expect(own(decideEverywhere(back, false))).toEqual(['OneTwo\nThree\nFour']);
  }, SLOW);
  it.each(['a table cell', 'a text box', 'a footnote', 'a header'])('in %s leaves the line break before it one', async (where) => {
    const t: Text = { runs: [{ text: 'One\nTwo' }, { text: '\n', rev: rev('del') }, { text: 'Three\nFour' }], paras: [{}, { soft: true }, {}, { soft: true }] };
    const o = where === 'a table cell' ? table(t) : { kind: where === 'a text box' ? 'textbox' : 'note', w: 200, ...t } as never;
    const back = await reopened(doc({ runs: [{ text: 'Text ' }, objectRun(1, {}), { text: '\nEnd' }], paras: [{}, {}], ...(where === 'a header' ? { objects: { 1: field('page', '') }, hf: header(t) } : { objects: { 1: o } }) }), 'a.docx');
    const x = allTexts(back).find((y) => said(y).includes('Three'))!;
    expect(said(x)).toBe('One\nTwo\nThree\nFour');
    expect(x.paras!.map((p) => !!p.soft)).toEqual([false, true, false, true]);
    expect(allTexts(decideEverywhere(back, true)).map(said)).toContain('One\nTwoThree\nFour');
  }, SLOW);
});

describe('a tracked paragraph end round a table in a table cell', () => {
  it('stays the only one after the file is opened again', async () => {
    // (the line with the table carries on the one before it, whose own end nothing changed)
    const t: Text = { runs: [{ text: 'One\n' }, objectRun(2, {}), { text: '\n', rev: rev('ins') }, { text: 'Two' }], paras: [{}, { soft: true }, {}] };
    const back = await reopened(doc({ runs: [objectRun(1, {}), { text: '\nEnd' }], paras: [{}, {}], objects: { 1: table(t), 2: table({ runs: [{ text: 'Inner' }], paras: [{}] }) } }), 'a.docx');
    const x = allTexts(back).find((y) => rt.plainText(y.runs).startsWith('One'))!;
    expect(x.runs.filter((r) => r.text.includes('\n') && r.obj === undefined)[0].rev).toBeUndefined();
  }, SLOW);
});

describe('a Reference field to a bookmark outside the text of a Word file', () => {
  it('is told by the bookmark a reference here looks for first, of two with one name', async () => {
    const t = doc({
      runs: [objectRun(3, {}), objectRun(2, {}), { text: '\nEnd' }], paras: [{}, {}],
      objects: { 1: table({ runs: [{ text: 'Header cell' }], paras: [{ marks: ['Two'] }] }), 2: table({ runs: [{ text: 'Text cell' }], paras: [{ marks: ['Two'] }] }), 3: field('ref', 'Two') },
      hf: header({ runs: [objectRun(1, {})], paras: [{}] }),
    });
    const back = await reopened(t, 'a.docx');
    expect(Object.values(back.objects).filter((o) => o.kind === 'field').map((o) => (o as { code: string }).code)).toEqual(['ref']);
    expect([...fieldTexts(back).values()]).toEqual(['Text cell']);
  }, SLOW);
  it('is a field after the file is opened again', async () => {
    const t = doc({
      runs: [objectRun(1, {}), objectRun(2, {}), objectRun(3, {}), objectRun(4, {}), { text: '\nEnd' }], paras: [{}, {}],
      objects: { 1: field('ref', 'Head'), 2: field('ref', 'Cell'), 3: field('ref', 'Note'), 4: { kind: 'note', runs: [{ text: 'Note words' }], paras: [{ marks: ['Note'] }] } as never, 5: table({ runs: [{ text: 'Before\nCell words' }], paras: [{}, { marks: ['Cell'] }] }) },
      hf: header({ runs: [{ text: 'Head words' }], paras: [{ marks: ['Head'] }] }),
    });
    t.runs.push({ text: '\n' }, objectRun(5, {}));
    t.paras.push({});
    const back = await reopened(t, 'a.docx');
    expect(Object.values(back.objects).flatMap((o) => (o.kind === 'field' && o.code === 'ref' ? [o.target] : [])).sort()).toEqual(['Cell', 'Head', 'Note']);
    expect([...fieldTexts(back).values()]).toEqual(expect.arrayContaining(['Head words', 'Cell words', 'Note words']));
  }, SLOW);
});

describe('a bookmark in a plain header of an .odt file', () => {
  it('is there on a first page and on even pages too', async () => {
    const one = (n: string): Text => ({ runs: [{ text: `Words ${n}` }], paras: [{ marks: [n] }] });
    const t = doc({ runs: [{ text: 'One' }], paras: [{}], hf: { ...newDocument().hf, firstPage: true, oddEven: true, bodies: { header: one('Usual'), firstHeader: one('First'), evenHeader: one('Even') } } as never });
    expect(bookmarksOf(await reopened(t, 'a.odt')).map((b) => b.name).sort()).toEqual(['Even', 'First', 'Usual']);
  }, SLOW);
  it('is there when the file is opened again', async () => {
    const t = doc({ runs: [{ text: 'One\nEnd' }], paras: [{ marks: ['A'] }, {}], hf: header({ runs: [{ text: 'Head words' }], paras: [{ marks: ['H'] }] }) });
    const back = await reopened(t, 'a.odt');
    expect(bookmarksOf(back)).toEqual([{ name: 'A', para: 0 }, { name: 'H', para: 0, hf: true }]);
    expect(rt.plainText(back.hf.bodies!.header!.runs)).toBe('Head words');
  }, SLOW);
  it('is there in a header with nothing else in it', async () => {
    const t = doc({ runs: [{ text: 'One' }], paras: [{}], hf: header({ runs: [{ text: '' }], paras: [{ marks: ['H'] }] }) });
    expect(bookmarksOf(await reopened(t, 'a.odt'))).toEqual([{ name: 'H', para: 0, hf: true }]);
  }, SLOW);
  it('that only a program shows nothing of leaves the header plain', async () => {
    const t = doc({ runs: [{ text: 'One' }], paras: [{}], hf: header({ runs: [{ text: 'Head words' }], paras: [{ marks: ['_Own'] }] }) });
    const back = await reopened(t, 'a.odt');
    expect(back.hf.bodies?.header).toBeUndefined();
    expect(back.hf.header.join('')).toBe('Head words');
  }, SLOW);
});
