// @vitest-environment jsdom
//
// Outside-review fixes, round 5 (review of the Word, RTF, PowerPoint, Excel and file-name changes in #1245): one
// describe block for each item taken. Every file here is built in the test itself (simulated, not made by Word,
// PowerPoint, ChemDraw or any other program). RTF is the 1.9.1 spec (Tables: \trowd, \cell, \row, \intbl;
// Special Characters: \page, \-), fields and bookmarks are ECMA-376 Part 1 (17.16 fields, 17.13.6 bookmarks).

import { describe, it, expect, vi } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { readRtf, writeRtf } from '../src/io/rtf';
import { writeOdt } from '../src/io/odt';
import { readPptx } from '../src/io/pptx-read';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { placeholderPng } from '../src/io/picture-placeholder';
import { hfFieldText } from '../src/document/hf-bodies';
import { fieldTexts, newDocument, objectRun, runStyleOf, paraFromStyle, type DocObject, type DocText } from '../src/document/document';
import { bookmarkPara } from '../src/document/bookmarks';
import { Doc } from '../src/model';
import { placeholderBox, placeholderSize } from '../src/io/picture-placeholder';
import { PICTURE_LOST_NOTE, PICTURE_STANDIN_FLAT_NOTE, PICTURE_STANDIN_NOTE } from '../src/io/picture-note';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import * as files from '../src/io/files';
import type { TableData, TextRun } from '../src/model';
import * as rt from '../src/richtext';
import { boxOf } from '../src/objects';
import { defaultMaster } from '../src/deck/deck';
import { scalesLinearly } from './matrix';

// (the dialog's answer is given by the test)
const answer = vi.hoisted(() => ({ values: {} as Record<string, string> }));
vi.mock('../src/ui/ask', () => ({ ask: async () => answer.values }));

const rtfBytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const plain = (d: DocText) => rt.plainText(d.runs);
const tablesOf = (d: DocText) => d.runs.flatMap((r) => (r.obj !== undefined && d.objects[r.obj]?.kind === 'table' ? [(d.objects[r.obj] as Extract<DocObject, { kind: 'table' }>).table] : []));
const cellText = (t: TableData) => t.rows.map((r) => r.map((c) => rt.plainText(c.runs)));

describe('PowerPoint ▸ a gray preview is not kept for a ChemDraw object', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const opts = (): PptxOptions => ({
    async picture(doc) { const b = boxOf([...doc.atoms.values()]); return { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>', png: PNG, box: { x1: b.x1 - 5, y1: b.y1 - 5, x2: b.x2 + 5, y2: b.y2 + 5 } }; },
    async svgToPng() { return PNG; },
    chemdrawObjects: true,
  });
  async function made(preview: Uint8Array) {
    const doc = new Doc();
    doc.edit('Draw', () => { const a = doc.addAtom(300, 300), b = doc.addAtom(320, 300); doc.addBond(a.id, b.id, 1); });
    const parts = unzipSync(await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }] }, opts()));
    // (the file as another program would leave it: no tags of ours, the object's preview is the bytes given)
    parts['ppt/slides/slide1.xml'] = strToU8(strFromU8(parts['ppt/slides/slide1.xml']).replace(/<p:custDataLst>.*?<\/p:custDataLst>/gs, ''));
    for (const k of Object.keys(parts)) if (/^ppt\/media\/.*\.png$/.test(k)) parts[k] = preview;
    return readPptx(zipSync(parts));
  }
  it('keeps a real preview', async () => {
    const got = await made(PNG);
    expect(got.slides[0].contents.atoms.length).toBe(2);
    expect(got.oleKept?.size).toBe(1);
  });
  it('writes no kept preview that is the gray stand-in, so the object is drawn again', async () => {
    const got = await made(PNG);
    const [id, kept] = [...got.oleKept!.entries()][0];
    // (the preview as an older save left it)
    const oleKept = new Map(got.oleKept!).set(id, { ...kept, picture: placeholderPng() });
    const doc = new Doc();
    doc.restoreContents(got.slides[0].contents);
    const out = unzipSync(await writePptx({ size: got.size, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }], oleKept }, opts()));
    const gray = placeholderPng();
    const same = (m: Uint8Array) => m.length === gray.length && m.every((b, i) => b === gray[i]);
    expect(Object.entries(out).filter(([k]) => /^ppt\/media\//.test(k)).some(([, v]) => same(v))).toBe(false);
    // (and with a real preview kept, it is the one written back)
    const real = unzipSync(await writePptx({ size: got.size, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }], oleKept: got.oleKept }, opts()));
    expect(Object.entries(real).filter(([k]) => /^ppt\/media\//.test(k)).some(([, v]) => v.length === PNG.length)).toBe(true);
  });
  it('keeps no preview that is the gray stand-in, so the next save draws one', async () => {
    const got = await made(placeholderPng());
    expect(got.slides[0].contents.atoms.length).toBe(2);
    expect(got.oleKept?.size ?? 0).toBe(0);
  });
});

describe('Document ▸ REF and PAGEREF find a bookmark in a table cell', () => {
  const doc = (): DocText => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const table: TableData = { cols: [72, 72], rows: [[{ runs: [{ text: 'Alpha', ...N }], paras: [{ marks: ['Cell'] }] }, { runs: [{ text: 'Beta', ...N }] }]], head: 0, lines: 'grid' } as never;
    const runs: TextRun[] = [{ ...N, text: 'Intro\n' }, objectRun(1, N), { ...N, text: '\nSee ' }, objectRun(2, N), { ...N, text: ' on ' }, objectRun(3, N), { ...N, text: ', ' }, objectRun(4, N)];
    return { ...d, runs: rt.normalizeRuns(runs), paras: [{}, {}, {}], objects: { 1: { kind: 'table', table }, 2: { kind: 'field', code: 'ref', target: 'Cell' }, 3: { kind: 'field', code: 'pageref', target: 'Cell' }, 4: { kind: 'field', code: 'abovebelow', target: 'Cell' } } };
  };
  it('shows the cell paragraph\'s words for REF, its page for PAGEREF and above for the position', () => {
    const t = doc();
    const shown = fieldTexts(t, (p) => `p${p}`, 2);
    expect(bookmarkPara(t, 'Cell')).toBe(1);
    expect(shown.get(2)).toBe('Alpha');
    expect(shown.get(3)).toBe('p1');
    expect(shown.get(4)).toBe('above');
  });
  it('shows the same in a header or footer field', () => {
    const t = doc();
    expect(hfFieldText(t.objects[2] as never, t, '1', 2, (p) => `p${p}`)).toBe('Alpha');
    expect(hfFieldText(t.objects[3] as never, t, '1', 2, (p) => `p${p}`)).toBe('p1');
  });
});

describe('Document ▸ REF, PAGEREF and above/below find a bookmark in a text box or a note', () => {
  const N = runStyleOf(newDocument().styles.Normal);
  const doc = (): DocText => {
    const d = newDocument();
    const inner: TableData = { cols: [72], rows: [[{ runs: [{ text: 'Deep', ...N }], paras: [{ marks: ['InTable'] }] }]], head: 0, lines: 'grid' } as never;
    const runs: TextRun[] = [{ ...N, text: 'Intro ' }, objectRun(1, N), { ...N, text: ' and ' }, objectRun(2, N), { ...N, text: '\nSee ' }, ...[3, 4, 5, 6].flatMap((id) => [objectRun(id, N), { ...N, text: ' ' }])];
    return {
      ...d, runs: rt.normalizeRuns(runs), paras: [{}, {}], objects: {
        1: { kind: 'textbox', runs: [{ ...N, text: 'Boxed words' }, objectRun(7, N)], paras: [{ marks: ['InBox'] }], w: 100, float: 'inline' } as never,
        2: { kind: 'note', runs: [{ ...N, text: 'Note words' }], paras: [{ marks: ['InNote'] }] },
        7: { kind: 'table', table: inner },
        3: { kind: 'field', code: 'ref', target: 'InBox' }, 4: { kind: 'field', code: 'ref', target: 'InNote' }, 5: { kind: 'field', code: 'ref', target: 'InTable' }, 6: { kind: 'field', code: 'abovebelow', target: 'InNote' },
      },
    };
  };
  it('shows the words of the paragraph the bookmark is on, as a link to it finds it', () => {
    const t = doc();
    const shown = fieldTexts(t, undefined, 1);
    expect(shown.get(3)).toBe('Boxed words');
    expect(shown.get(4)).toBe('Note words');
    expect(shown.get(5)).toBe('Deep');
    expect(shown.get(6)).toBe('above');
    for (const name of ['InBox', 'InNote', 'InTable']) expect(bookmarkPara(t, name)).toBe(0);
  });
  it('takes the first of two bookmarks with one name in the order of the text, for fields and links alike', () => {
    const t = doc();
    // (the note comes first in the text, though its object number is the higher one; both hold the same name, on different paragraphs)
    (t.objects[2] as { paras: { marks: string[] }[] }).paras = [{ marks: ['Twice'] }];
    (t.objects[1] as { paras: { marks: string[] }[] }).paras = [{ marks: ['Twice'] }];
    const first: TextRun[] = [{ ...N, text: 'A ' }, objectRun(2, N), { ...N, text: '\nB ' }, objectRun(1, N), { ...N, text: '\nSee ' }, objectRun(3, N)];
    const u: DocText = { ...t, runs: rt.normalizeRuns(first), paras: [{}, {}, {}], objects: { ...t.objects, 3: { kind: 'field', code: 'ref', target: 'Twice' } } };
    expect(fieldTexts(u, undefined, 1).get(3)).toBe('Note words');
    expect(bookmarkPara(u, 'Twice')).toBe(0);
  });
});

describe('RTF reader ▸ a stray \\intbl paragraph settled as text does not make the text after it a table', () => {
  it('reads the paragraphs after a group as body text', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1\\pard\\intbl A\\par{\\pard B\\par}C\\par}'));
    expect(tablesOf(doc).length).toBe(0);
    expect(plain(doc)).toContain('C');
  });
});

describe('RTF reader ▸ a header does not take the body\'s row state', () => {
  it('reads a stray \\intbl in a header after a body table as a plain paragraph', () => {
    const rtf = '{\\rtf1\\trowd\\cellx1000\\pard\\intbl a\\cell\\row\\pard Body\\par{\\header\\pard\\intbl Head\\par}}';
    const { doc } = readRtf(rtfBytes(rtf));
    // (a header of plain text is its three zones; one with a table in it is a body)
    expect(doc.hf?.bodies?.header).toBeUndefined();
    expect(doc.hf?.header[0]).toBe('Head');
  });
  it('reads a header with no \\trowd of its own as plain text, after a \\trowd of the body\'s', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1\\trowd\\cellx1000{\\header\\pard\\intbl Head\\par}\\pard\\intbl a\\cell\\row}'));
    expect(doc.hf?.bodies?.header).toBeUndefined();
    expect(doc.hf?.header[0]).toBe('Head');
    expect(tablesOf(doc)[0].rows[0].length).toBe(1);
  });
  it('still reads a header table whose cells come before its \\trowd, after a body table', () => {
    const rtf = '{\\rtf1\\trowd\\cellx1000\\pard\\intbl a\\cell\\row\\pard Body\\par{\\header\\pard\\intbl h1\\cell h2\\cell\\trowd\\cellx1000\\cellx2000\\row}}';
    const { doc } = readRtf(rtfBytes(rtf));
    expect(doc.hf?.bodies?.header).toBeDefined();
    const t = doc.objects[doc.hf!.bodies!.header!.runs.find((r) => r.obj !== undefined)!.obj!] as Extract<DocObject, { kind: 'table' }>;
    expect(cellText(t.table)).toEqual([['h1', 'h2']]);
  });
  it('keeps the body row\'s cell edges when a footnote in its cell sets out a row of its own', () => {
    const rtf = '{\\rtf1\\trowd\\cellx1000\\cellx3000\\pard\\intbl a{\\footnote\\trowd\\cellx500\\pard\\intbl h\\cell\\row}\\cell b\\cell\\row}';
    const t = tablesOf(readRtf(rtfBytes(rtf)).doc)[0];
    // (twips to points: 1000 and 3000 make columns of 50 and 100)
    expect(t.cols.map(Math.round)).toEqual([50, 100]);
  });
  it('keeps them when a text box in its cell sets out a row of its own', () => {
    const rtf = '{\\rtf1\\trowd\\cellx1000\\cellx3000\\pard\\intbl a{\\shp{\\*\\shpinst\\shpleft0\\shptop0\\shpright1440\\shpbottom360{\\shptxt \\trowd\\cellx500\\pard\\intbl h\\cell\\row}}}\\cell b\\cell\\row}';
    const t = tablesOf(readRtf(rtfBytes(rtf)).doc)[0];
    expect(t.cols.map(Math.round)).toEqual([50, 100]);
  });
  it('reads a stray \\intbl in a footnote after a body table as the note\'s text, not a table', () => {
    const rtf = '{\\rtf1\\trowd\\cellx1000\\pard\\intbl a\\cell\\row\\pard Body{\\footnote\\pard\\intbl n\\cell m\\cell\\row} after\\par}';
    const { doc } = readRtf(rtfBytes(rtf));
    expect(tablesOf(doc).length).toBe(1);
    expect(Object.values(doc.objects).some((o) => o.kind === 'note')).toBe(true);
  });
});

describe('RTF reader ▸ \\page in a note keeps the body\'s table', () => {
  it('does not put a row of the body early when a footnote in its cell has a page break', () => {
    const rtf = '{\\rtf1\\trowd\\cellx1000\\cellx2000\\pard\\intbl a\\cell b{\\footnote\\pard\\plain x\\page y}\\cell\\row\\pard After\\par}';
    const { doc } = readRtf(rtfBytes(rtf));
    const tables = tablesOf(doc);
    expect(tables.length).toBe(1);
    expect(tables[0].rows.length).toBe(1);
    expect(tables[0].rows[0].length).toBe(2);
  });
});

describe('RTF reader ▸ an index entry on a stray \\intbl paragraph is kept', () => {
  it('keeps the XE entry of a paragraph settled as text, on that paragraph', () => {
    const rtf = '{\\rtf1\\pard\\intbl Term{\\field{\\*\\fldinst XE "Entry"}{\\fldrslt}}\\par Next\\par}';
    const { doc } = readRtf(rtfBytes(rtf));
    expect(tablesOf(doc).length).toBe(0);
    const lines = plain(doc).split('\n');
    expect(doc.paras[lines.indexOf('Term')]?.xe?.length).toBe(1);
    expect(doc.paras[lines.indexOf('Next')]?.xe ?? []).toEqual([]);
  });
  it('keeps the entry of a stray paragraph whose \\trowd comes before its cell ends, on its cell, not on a later paragraph', () => {
    const rtf = '{\\rtf1\\pard\\intbl A\\cell\\pard\\intbl B{\\field{\\*\\fldinst XE "Ent"}{\\fldrslt}}\\trowd\\cellx1000\\cellx2000\\cell\\row\\pard After\\par}';
    const { doc } = readRtf(rtfBytes(rtf));
    const t = tablesOf(doc)[0];
    expect(t).toBeDefined();
    expect(t.rows[0][1].paras?.[0]?.xe?.length).toBe(1);
    expect(doc.paras.some((p) => (p?.xe ?? []).length > 0)).toBe(false);
  });
});

describe('RTF reader ▸ a deleted paragraph mark in a stray \\intbl paragraph stays deleted', () => {
  it('keeps the revision on the paragraph mark', () => {
    const rtf = '{\\rtf1{\\*\\revtbl{Reviewer;}}\\pard\\intbl A{\\deleted\\revauth0\\revdttm1000 \\par}B\\par}';
    const { doc } = readRtf(rtfBytes(rtf));
    expect(tablesOf(doc).length).toBe(0);
    // (the mark is the line break after A, and it is the one that is deleted: not A, not B)
    const marks = doc.runs.filter((r) => r.text.includes('\n'));
    expect(marks[0].rev).toMatch(/^del\|/);
    expect(doc.runs.filter((r) => !r.text.includes('\n') && r.rev).length).toBe(0);
  });
});

describe('RTF reader ▸ cells with no \\trowd settled as text are separate paragraphs', () => {
  it('does not run the cells together, and keeps a cell\'s bookmark', () => {
    const rtf = '{\\rtf1\\pard\\intbl{\\*\\bkmkstart mark}A\\cell\\pard\\intbl B\\cell\\row}';
    const { doc } = readRtf(rtfBytes(rtf));
    expect(tablesOf(doc).length).toBe(0);
    expect(plain(doc).trim().split('\n')).toEqual(['A', 'B']);
    expect(bookmarkPara(doc, 'mark')).toBe(0);
  });
});

describe('RTF reader ▸ empty cells with no \\trowd settled as text keep their bookmarks', () => {
  it('keeps a bookmark after the last paragraph of a cell and one in an empty cell', () => {
    const rtf = '{\\rtf1\\pard\\intbl A\\par{\\*\\bkmkstart m2}\\cell\\pard\\intbl{\\*\\bkmkstart m3}\\cell\\pard\\intbl B\\cell\\row}';
    const { doc } = readRtf(rtfBytes(rtf));
    expect(tablesOf(doc).length).toBe(0);
    expect(bookmarkPara(doc, 'm2')).toBeGreaterThanOrEqual(0);
    expect(bookmarkPara(doc, 'm3')).toBeGreaterThanOrEqual(0);
    expect(plain(doc).split('\n')[bookmarkPara(doc, 'm3')]).toBe('');
  });
});

describe('RTF reader ▸ an empty paragraph between a row\'s cells keeps its bookmark', () => {
  it('puts the bookmark on the empty paragraph after the table', () => {
    const rtf = '{\\rtf1\\trowd\\cellx1000\\cellx2000\\pard\\intbl a\\cell{\\pard{\\*\\bkmkstart held}\\par}b\\cell\\row\\pard After\\par}';
    const { doc } = readRtf(rtfBytes(rtf));
    expect(tablesOf(doc).length).toBe(1);
    const at = bookmarkPara(doc, 'held');
    expect(at).toBeGreaterThanOrEqual(0);
    expect(plain(doc).split('\n')[at]).toBe('');
  });
});

describe('RTF reader ▸ many optional hyphens before page breaks read quickly', () => {
  // (25,000 pairs: about 30 ms read in a straight line, over half a second when each one looked back over
  // all the empty runs before it; more pairs made the old code run out of memory, which stops the whole file)
  // (timed against a tenth as many, not against a fixed budget, so a slow or busy runner does not fail it: a reader
  // that looks back over every run before each pair takes about a hundred times as long for ten times the pairs)
  it('reads a footnote of many \\- and \\page pairs in time that grows with the pairs, not their square', () => {
    const rtf = (n: number) => rtfBytes(`{\\rtf1\\pard X{\\footnote ${'\\-\\page'.repeat(n)} end}\\par}`);
    // (the quickest of three reads of each, so a pause for garbage collection in one does not count)
    const cost = (n: number) => { const b = rtf(n); let best = Infinity; for (let k = 0; k < 3; k++) { const t0 = performance.now(); readRtf(b); best = Math.min(best, performance.now() - t0); } return Math.max(best, 1); };
    cost(2500);
    const got = scalesLinearly(cost, 2500, 25000);
    expect(got.ok, `ratio ${got.ratio.toFixed(1)} over ${got.allowed}`).toBe(true);
  });
}, 60_000);

describe('Document ▸ the Drop-Down Form Field dialog keeps blank entries', () => {
  async function apply(items: string[], value: string | undefined, typed: string) {
    const { DocIndexUI } = await import('../src/ui/doc-index-ui');
    answer.values = { name: '', help: '', items: typed };
    const o = { kind: 'form', type: 'drop', items, ...(value !== undefined ? { value } : {}) } as DocObject;
    let got: DocObject | undefined;
    const file = { t: { objects: { 1: o } }, ed: { update: (t: DocText) => { got = t.objects[1]; } } };
    const ui = new DocIndexUI({ file: () => file as never, flash: () => {}, focus: () => {}, insertObject: () => 0 });
    await ui.formOptions(1);
    return got as Extract<DocObject, { kind: 'form' }>;
  }
  it('keeps a blank entry the list already had at its end, with it still chosen', async () => {
    const out = await apply(['Yes', 'Alpha', ''], '', 'Yes\nAlpha\n');
    expect(out.items).toEqual(['Yes', 'Alpha', '']);
    expect(out.value).toBe('');
  });
  it('does not add blank entries when the list is made shorter', async () => {
    expect((await apply(['A', 'B', 'C'], 'A', 'A\nB\n')).items).toEqual(['A', 'B']);
    expect((await apply(['A', 'B', ''], '', 'A\n')).items).toEqual(['A', '']);
    expect((await apply(['A', 'B', '', ''], 'A', 'A\nB\n\n\n\n')).items).toEqual(['A', 'B', '', '']);
  });
  it('still drops the blank lines a typed Enter adds to a list that had none', async () => {
    const out = await apply(['Yes', 'Alpha'], 'Alpha', 'Yes\nAlpha\n\n');
    expect(out.items).toEqual(['Yes', 'Alpha']);
    expect(out.value).toBe('Alpha');
  });
});

describe('Slides ▸ a gray stand-in or a figure with nothing in it', () => {
  const HUGE = 1e20;
  const contents = (x: number) => ({ atoms: [{ id: 1, x: 0, y: 0, element: 'C' }, { id: 2, x, y: 0, element: 'C' }], bonds: [], captions: [], arrows: [], shapes: [] }) as never;
  it('gives a box of some size and finite numbers for very far coordinates', () => {
    const b = placeholderBox(contents(HUGE))!;
    expect(Object.values(b).every(Number.isFinite)).toBe(true);
    expect(b.x2 - b.x1).toBeGreaterThan(0);
    const far = placeholderBox({ ...contents(1), atoms: [{ id: 1, x: HUGE, y: HUGE, element: 'C' }] } as never)!;
    expect(far.x2 - far.x1).toBeGreaterThan(0);
    expect(far.y2 - far.y1).toBeGreaterThan(0);
  });
  it('keeps a figure area that is not a number or is huge within what a page holds', () => {
    expect(placeholderSize(contents(10), { w: Infinity, h: 40 }).w).toBeLessThan(20000);
    const s = placeholderSize(contents(10), { w: 1.7e308, h: 1.7e308 });
    expect(Number.isFinite(s.w) && s.w <= 14400 && s.h <= 14400).toBe(true);
    expect(placeholderSize(contents(10), { w: 100, h: 50 })).toEqual({ w: 100, h: 50 });
  });
  it('gives a figure area that is tiny a size, not zero', () => {
    const s = placeholderSize(contents(10), { w: 1e-300, h: 1e-300 });
    expect(s.w).toBeGreaterThan(1);
    expect(s.h).toBeGreaterThan(1);
  });
  it('multiplies a stand-in by a scale only when it is a number above zero', async () => {
    const at = '../src/io/picture-placeholder';
    const { pictureScale } = await import(/* @vite-ignore */ at) as typeof import('../src/io/picture-placeholder');
    expect([pictureScale(2), pictureScale(NaN), pictureScale(0), pictureScale(-1), pictureScale(Infinity), pictureScale(undefined)]).toEqual([2, 1, 1, 1, 1, 1]);
    const { writeRtf } = await import('../src/io/rtf');
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const fig = { kind: 'drawing', scale: NaN, contents: { atoms: [{ id: 1, x: 0, y: 0, element: 'C' }], bonds: [], captions: [], arrows: [], shapes: [] } } as never;
    const t: DocText = { ...d, runs: rt.normalizeRuns([{ ...N, text: 'A' }, objectRun(1, N)]), paras: [{}], objects: { 1: fig } };
    const out = await writeRtf(t, { picture: async () => null, warn: () => {} });
    expect(String(typeof out === 'string' ? out : new TextDecoder('latin1').decode(out))).not.toMatch(/NaN|Infinity/);
  });
});

describe('Document ▸ Compare and Combine name the file without a window number', () => {
  it('names the new document after the tab\'s file, not its label with a window number', async () => {
    const at = '../src/document/compare-names';
    const { compareTitle, documentStem } = await import(/* @vite-ignore */ at) as typeof import('../src/document/compare-names');
    expect(compareTitle(false, { name: 'This.docx' }, { name: 'Draft.rtf:1', file: 'Draft.rtf' })).toBe('Compared Draft');
    expect(compareTitle(true, { name: 'Draft.docx:12', file: 'Draft.docx' }, { name: 'Other.docx' })).toBe('Combined Draft');
    // (a chosen file has no window number: its own name)
    expect(compareTitle(false, { name: 'This.docx' }, { name: 'Run 10:30.docx' })).toBe('Compared Run 10:30');
    // (a name that really ends in a colon and digits keeps them)
    expect(documentStem('Run 10:30')).toBe('Run 10:30');
    expect(documentStem('Notes')).toBe('Notes');
  });
});

describe('Document ▸ saving a figure with nothing in it says nothing is left out', () => {
  const emptyFigure = (): DocText => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    return { ...d, runs: rt.normalizeRuns([{ ...N, text: 'A' }, objectRun(1, N), { ...N, text: 'B' }]), paras: [{}], objects: { 1: { kind: 'drawing', contents: { atoms: [], bonds: [], captions: [], arrows: [], shapes: [] } } as never } };
  };
  it('has no note in RTF or OpenDocument', async () => {
    const rtfNotes: string[] = [], odtNotes: string[] = [];
    await writeRtf(emptyFigure(), { picture: async () => null, warn: (n: string) => rtfNotes.push(n) });
    await writeOdt(emptyFigure(), { picture: async () => null, warn: (n: string) => odtNotes.push(n) });
    expect(rtfNotes).toEqual([]);
    expect(odtNotes).toEqual([]);
  });
  it('does not say a turned figure with nothing in it was saved upright', async () => {
    const turned = (): DocText => { const t = emptyFigure(); (t.objects[1] as { rot?: number }).rot = 90; return t; };
    const rtfNotes: string[] = [], odtNotes: string[] = [];
    await writeRtf(turned(), { picture: async () => null, warn: (n: string) => rtfNotes.push(n) });
    await writeOdt(turned(), { picture: async () => null, warn: (n: string) => odtNotes.push(n) });
    expect(rtfNotes).toEqual([]);
    expect(odtNotes).toEqual([]);
  });
});

describe('Document ▸ links to many cell bookmarks are found by name', () => {
  it('looks up many bookmarks in table cells quickly', () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const n = 20000;
    const rows = Array.from({ length: n }, (_, i) => [{ runs: [{ text: 'c', ...N }], paras: [{ marks: [`Mark${i}`] }] }]);
    const table = { cols: [72], rows, head: 0, lines: 'grid' } as never as TableData;
    const t: DocText = { ...d, runs: rt.normalizeRuns([{ ...N, text: 'x\n' }, objectRun(1, N)]), paras: [{}, {}], objects: { 1: { kind: 'table', table } } };
    // (each look-up by name, not a walk of every bookmark: names are lower-cased about once for each look-up and once for each bookmark, not once for each pair)
    // (counted by hand, and stopped at once past the limit: a walk of every bookmark for each link would be some hundred million)
    const lowerCase = String.prototype.toLowerCase;
    let calls = 0;
    String.prototype.toLowerCase = function (this: string) { if (++calls > 10 * n) throw new Error('too many look-ups'); return lowerCase.call(this); };
    let sum = 0;
    try { for (let i = 0; i < n; i++) sum += bookmarkPara(t, `mark${n - 1 - i}`); } finally { String.prototype.toLowerCase = lowerCase; }
    expect(sum).toBe(n);
    expect(calls).toBeLessThan(10 * n);
  }, 30_000);
});

describe('Files ▸ AutoSave tells every picture note', () => {
  it('joins a left-out note and a gray-box note, each once', async () => {
    const at = '../src/workspace';
    const { pictureNoteOf } = await import(/* @vite-ignore */ at) as typeof import('../src/workspace');
    const got = pictureNoteOf([PICTURE_STANDIN_FLAT_NOTE, 'Other note.', PICTURE_LOST_NOTE, PICTURE_LOST_NOTE]).pictureNote!;
    expect(got).toContain(PICTURE_LOST_NOTE);
    expect(got).toContain(PICTURE_STANDIN_FLAT_NOTE);
    expect(got.split(PICTURE_LOST_NOTE).length).toBe(2);
    expect(pictureNoteOf(['Other note.'])).toEqual({});
  });
  it('tells a later, different picture note on an AutoSave, and the same one only once', async () => {
    vi.spyOn(files, 'writeFile').mockImplementation(async () => {});
    vi.spyOn(files, 'stampOf').mockResolvedValue(null as never);
    const flashes: string[] = [];
    let said: string = PICTURE_STANDIN_NOTE;
    const hooks = {
      leave: () => {}, enter: () => {}, changed: () => {}, flash: (m: string) => { flashes.push(m); },
      pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
      measure: (t: string, s: number) => t.length * s * 0.5,
      sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
      documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async (_t: unknown, _n: string, notes?: string[]) => { notes?.push(said); return new Uint8Array([1]); } },
    } as unknown as WorkspaceHooks;
    const ws = new Workspace(new Doc(), hooks);
    const tab = ws.showDocument(newDocument(), 'Paper.docx');
    tab.ref = { kind: 'path', path: '/w/Paper.docx' } as never;
    await ws.save(tab, 'autosaved');
    await ws.save(tab, 'autosaved');
    expect(flashes.length).toBe(1);
    said = PICTURE_LOST_NOTE;
    await ws.save(tab, 'autosaved');
    await ws.save(tab, 'autosaved');
    expect(flashes.length).toBe(2);
    expect(flashes[1]).toContain(PICTURE_LOST_NOTE);
    vi.restoreAllMocks();
  });
});

describe('Document ▸ Compare does not say the documents read the same when a file was only partly read', () => {
  it('says what could be read, and the notes', async () => {
    const at = '../src/document/compare-names';
    const { compareMessage } = await import(/* @vite-ignore */ at) as typeof import('../src/document/compare-names');
    expect(compareMessage(0, [{ name: 'A.docx' }, { name: 'B.doc' }])).toBe('The documents read the same: no changes found.');
    const part = compareMessage(0, [{ name: 'A.docx' }, { name: 'B.doc', warnings: ['3 pictures were left out.'] }]);
    expect(part).not.toContain('read the same');
    expect(part).toContain('No changes found in what could be read');
    expect(part).toContain('B.doc: 3 pictures were left out.');
    expect(compareMessage(2, [{ name: 'B.doc', warnings: ['x.'] }])).toContain('2 changes found');
  });
});

describe('Files ▸ save messages read as sentences', () => {
  it('puts a period between the file name and a note, and one space between notes', async () => {
    const at = '../src/workspace';
    const { saveNoteWith } = await import(/* @vite-ignore */ at) as typeof import('../src/workspace');
    expect(saveNoteWith('', [PICTURE_LOST_NOTE, 'Another note.'])).toBe(`. ${PICTURE_LOST_NOTE} Another note.`);
    expect(saveNoteWith('', [])).toBe('');
    // (a note in brackets after the file name is a sentence of its own: the writers' notes follow after a period)
    expect(saveNoteWith(' (as RTF: x)', ['Note.'])).toBe(' (as RTF: x). Note.');
  });
  it('reads as sentences with single periods for PowerPoint, with the Office note, and for exchange files', async () => {
    const at = '../src/workspace';
    const { saveNoteWith } = await import(/* @vite-ignore */ at) as typeof import('../src/workspace');
    const office = 'In PowerPoint the structures are pictures; open the file here to edit them.';
    // (PowerPoint's notes end in periods, then the note of the Office file: no "..", no ".;")
    expect(saveNoteWith(saveNoteWith('', ['A chart was left out.', 'A video was left out.']), [office])).toBe(`. A chart was left out. A video was left out. ${office}`);
    expect(saveNoteWith(saveNoteWith('', []), [''])).toBe('');
    expect(saveNoteWith(saveNoteWith('', []), [office])).toBe(`. ${office}`);
    // (a Word or RTF save: the bracket note, then what the writer said, then the Office note)
    expect(saveNoteWith(saveNoteWith(' (as RTF: x)', [PICTURE_LOST_NOTE]), [office])).toBe(` (as RTF: x). ${PICTURE_LOST_NOTE} ${office}`);
    // (a note a writer gave with no period gets one)
    expect(saveNoteWith(' (structures only: save as .cdxml to keep everything)', ['A label was kept as text', 'An arrow was straightened'])).toBe(' (structures only: save as .cdxml to keep everything). A label was kept as text. An arrow was straightened.');
  });
  it('names the file once when comparing slides, and does not call a partly read file the same', async () => {
    const at = '../src/document/compare-names';
    const { slideCompareMessage } = await import(/* @vite-ignore */ at) as typeof import('../src/document/compare-names');
    expect(slideCompareMessage(0, 'Deck.pptx', [])).toBe('Deck.pptx has the same slides as this deck.');
    expect(slideCompareMessage(2, 'Deck.pptx', ['A chart was left out.'])).toBe('2 changes from Deck.pptx to review. A chart was left out.');
    const same = slideCompareMessage(0, 'Deck.pptx', ['A chart was left out.']);
    expect(same).not.toContain('same slides');
    expect(same.split('Deck.pptx').length).toBe(2);
  });
});
