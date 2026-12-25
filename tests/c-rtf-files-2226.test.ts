// @vitest-environment jsdom
//
// Rich Text Format files (.rtf), coordinators #2226. The control words are those of the Rich Text Format
// Specification 1.9.1 (Microsoft, 2008), by its section names. (no source needed for chemistry: the texts hold none)

import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { newDocument, runStyleOf, type DocObject, type DocText } from '../src/document/document';
import { tablesApart } from '../src/document/split-tables';
import { tocMark } from '../src/document/toc';
import { readRtf, writeRtf } from '../src/io/rtf';
import { writeDocx, type DocxDeps } from '../src/io/docx';
import type { ParaStyle, TableData, TextRun } from '../src/model';

const N = runStyleOf(newDocument().styles.Normal);
const OBJ = '￼';
const doc = (runs: TextRun[], paras: ParaStyle[], objects: Record<number, DocObject> = {}, more: Partial<DocText> = {}): DocText => ({ ...newDocument(), runs, paras, objects, ...more });
const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const read = async (s: string) => (await readRtf(bytes(`{\\rtf1\\ansi ${s}}`))).doc;
const text = async (t: DocText) => new TextDecoder('latin1').decode(await writeRtf(t));
const again = async (t: DocText) => (await readRtf(await writeRtf(t))).doc;
const plain = (t: { runs: TextRun[] }) => t.runs.map((r) => r.text).join('');
const tableOf = (t: DocText): TableData => { const o = Object.values(t.objects).find((x) => x.kind === 'table'); if (o?.kind !== 'table') throw new Error('no table'); return o.table; };
const cell = (s: string) => ({ runs: [{ text: s }] });

// Section Formatting Properties: \colsN, \colsxN; Special Characters: \column
describe('RTF text columns', () => {
  it('are kept, with the space between them, in the document and in a later section', async () => {
    const d = newDocument();
    const t = doc([{ ...N, text: 'One\nTwo' }], [{}, { section: { kind: 'nextPage', page: { ...d.page, cols: 3, colGap: 18 } } }], {}, { page: { ...d.page, cols: 2, colGap: 24 } });
    const s = await text(t);
    expect(s).toContain('\\cols2\\colsx480');
    expect(s).toContain('\\cols3\\colsx360');
    const back = await again(t);
    expect(back.page).toMatchObject({ cols: 2, colGap: 24 });
    expect(back.paras[1].section?.page).toMatchObject({ cols: 3, colGap: 18 });
  });

  it('end with a section that has one, and have half an inch between them when the file does not say', async () => {
    const t = await read('\\sectd\\cols2 One\\par\\sect\\sectd\\sbknone Two\\par');
    expect(t.page).toMatchObject({ cols: 2, colGap: 36 });
    const later = t.paras.find((p) => p.section)?.section;
    expect(later?.page && !(later.page.cols && later.page.cols > 1)).toBe(true);
  });
});

describe('RTF column breaks', () => {
  it('are kept', async () => {
    const d = newDocument(), t = doc([{ ...N, text: 'Left\nRight' }], [{}, { colBreak: true }], {}, { page: { ...d.page, cols: 2 } });
    const back = await again(t);
    expect(plain(back)).toBe('Left\nRight');
    expect(back.paras.map((p) => !!p.colBreak)).toEqual([false, true]);
    const word = await read('Left\\column Right\\par');
    expect(plain(word)).toBe('Left\nRight');
    expect(word.paras[1].colBreak).toBe(true);
  });
});

// Font (Character) Formatting Properties: \fsN, 24 (12 pt) when not given
describe('RTF table text with no size of its own', () => {
  it('is in the document’s size, as it is shown', async () => {
    const t = doc([{ ...N, obj: 1, text: OBJ }], [{}], { 1: { kind: 'table', table: { cols: [80], head: 0, lines: 'grid', rows: [[cell('pasted')]] } } });
    expect(N.size).not.toBe(12);
    const run = tableOf(await again(t)).rows[0][0].runs[0];
    expect(run).toMatchObject({ size: N.size, font: N.font });
  });
});

describe('a link to a heading after a table in a line of text', () => {
  it('goes to that heading in saved files', async () => {
    const table: TableData = { cols: [80], head: 0, lines: 'grid', rows: [[cell('x')]] };
    const t = doc([{ ...N, text: 'See ' }, { ...N, text: 'Results', link: '#heading:2' }, { ...N, text: '\nA table ' }, { ...N, obj: 1, text: OBJ }, { ...N, text: ' here\nResults' }], [{}, {}, { style: 'Heading1' }], { 1: { kind: 'table', table } });
    const { t: apart, from } = tablesApart(t, false);
    const at = from!.indexOf(2);
    expect(at).toBe(4);
    expect(apart.runs.find((r) => r.link)?.link).toBe(`#heading:${at}`);
    // (the bookmark the link names is round the heading's words)
    const s = await text(t);
    const mark = new Set([...s.matchAll(/HYPERLINK \\\\l "([^"]+)"/g)].map((m) => m[1]));
    expect([...mark]).toEqual([tocMark(4)]);
    expect(s).toMatch(/\{\\\*\\bkmkstart _Toc100000004\}(?:(?!\\par\b).)*Results/);
  });
});

describe('a contents list on a raised or lowered mark', () => {
  it('has its lines on the line of text', async () => {
    const t = doc([{ ...N, sup: true, obj: 1, text: OBJ }, { ...N, text: '\nIntroduction' }], [{}, { style: 'Heading1' }], { 1: { kind: 'toc', levels: 3 } });
    const s = await text(t), list = s.slice(s.indexOf('TOC \\\\o'), s.indexOf('Introduction'));
    expect(list.length).toBeGreaterThan(10);
    expect(list).not.toContain('\\super');
  });
});

// Bookmarks: {\*\bkmkstart name}; Table Definitions: \row
describe('a bookmark in the empty last cell of an RTF table', () => {
  it('stays in the cell when the file has no end for it', async () => {
    const t = await read('\\trowd\\cellx1000\\cellx2000\\pard\\intbl A\\cell {\\*\\bkmkstart here}{\\*\\bkmkend here}\\row\\pard After\\par');
    expect(plain(t)).toBe(`${OBJ}\nAfter`);
    expect(t.paras[1].marks).toBeUndefined();
    expect(tableOf(t).rows[0][1].paras?.[0]?.marks).toEqual(['here']);
  });
});

// Section Formatting Properties: \sect ends a section
describe('an RTF section break before any text', () => {
  it('keeps the settings of the section after it', async () => {
    const t = await read('\\paperw12240\\paperh15840\\sectd\\sect\\sectd\\pgwsxn15840\\pghsxn12240 Wide\\par');
    expect(plain(t)).toBe('\nWide');
    expect(t.page).toMatchObject({ w: 612, h: 792 });
    expect(t.paras[1].section?.page).toMatchObject({ w: 792, h: 612 });
  });
});

describe('a contents bookmark kept from a Word file', () => {
  it('does not take the name of one a heading gets on saving', async () => {
    const deps = { async picture() { return null; }, async svgToPng() { return new Uint8Array(); } } as unknown as DocxDeps;
    const t = doc([{ ...N, text: 'Old\n' }, { ...N, obj: 1, text: OBJ }, { ...N, text: '\nIntroduction' }], [{ marks: [tocMark(2)] }, {}, { style: 'Heading1' }], { 1: { kind: 'toc', levels: 3 } });
    const xml = strFromU8(unzipSync(await writeDocx(t, deps))['word/document.xml']);
    expect(xml.match(/w:name="_Toc100000002"/g)).toHaveLength(1);
    expect(xml).toMatch(/w:name="_Toc100000002"(?:(?!<\/w:p>).)*Introduction/);
  });
});
