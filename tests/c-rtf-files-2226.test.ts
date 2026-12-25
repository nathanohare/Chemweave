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
    // (after \\sectd, which puts a section's own words back)
    expect(s).toContain('\\sectd\\cols2\\colsx480');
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

describe('an RTF column break before a table', () => {
  it('stays with the table, also after saving twice', async () => {
    const d = newDocument(), table: TableData = { cols: [80], head: 0, lines: 'grid', rows: [[cell('x')]] };
    let t = doc([{ ...N, text: 'A\n' }, { ...N, obj: 1, text: OBJ }, { ...N, text: '\nB' }], [{}, { colBreak: true }, {}], { 1: { kind: 'table', table } }, { page: { ...d.page, cols: 2 } });
    for (let k = 0; k < 2; k++) {
      t = await again(t);
      expect(plain(t)).toBe(`A\n${OBJ}\nB`);
      expect(t.paras.map((p) => !!p.colBreak)).toEqual([false, true, false]);
    }
  });

  it('between the cells of a row leaves the row whole', async () => {
    const t = await read('\\trowd\\cellx1000\\cellx2000\\pard\\intbl A\\cell\\pard\\column\\pard\\intbl B\\cell\\row\\pard After\\par');
    expect(tableOf(t).rows[0].map((c) => c.runs.map((r) => r.text).join(''))).toEqual(['A', 'B']);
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

  it('is in the size of its paragraph’s style, and a title in the document’s', async () => {
    const h = runStyleOf(newDocument().styles.Heading1);
    const t = doc([{ ...N, obj: 1, text: OBJ }], [{}], { 1: { kind: 'table', table: { cols: [80], head: 0, lines: 'grid', title: [{ text: 'Title words' }], rows: [[{ ...cell('head'), paras: [{ style: 'Heading1' }] }]] } } });
    expect(h.size).not.toBe(N.size);
    const back = await again(t);
    expect(tableOf(back).rows[0][0].runs[0].size).toBe(h.size);
    const words = [...(tableOf(back).title ?? []), ...back.runs].find((r) => r.text.includes('Title words'));
    expect(words?.size).toBe(N.size);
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

describe('links to headings by their place, beside tables in lines of text', () => {
  const table: TableData = { cols: [80], head: 0, lines: 'grid', rows: [[cell('x')]] };
  it('go to the heading’s words, not to a table after them', () => {
    const t = doc([{ ...N, text: 'Go', link: '#heading:1' }, { ...N, text: '\nResults' }, { ...N, obj: 1, text: OBJ }, { ...N, text: ' more' }], [{}, { style: 'Heading1' }], { 1: { kind: 'table', table } });
    const { t: apart, from } = tablesApart(t, false);
    expect(from).toEqual([0, 1, 1, 1]);
    expect(apart.runs[0].link).toBe('#heading:1');
  });

  it('are changed in headers too', () => {
    const d = newDocument();
    const t = doc([{ ...N, text: 'q ' }, { ...N, obj: 1, text: OBJ }, { ...N, text: '\nResults' }], [{}, { style: 'Heading1' }], { 1: { kind: 'table', table } }, { hf: { ...d.hf, bodies: { header: { runs: [{ ...N, text: 'top', link: '#heading:1' }], paras: [{}] } } } });
    expect(tablesApart(t, false).t.hf.bodies?.header?.runs[0].link).toBe('#heading:2');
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
    // (a link to the old one still goes there, and one to a heading by its place to that heading's bookmark)
    const linked = strFromU8(unzipSync(await writeDocx({ ...t, runs: [...t.runs, { ...N, text: ' a', link: `#${tocMark(2)}` }, { ...N, text: ' b', link: '#heading:2' }] }, deps))['word/document.xml']);
    const anchors = [...linked.matchAll(/w:anchor="([^"]+)"/g)].map((m) => m[1]);
    expect(anchors.slice(-2)).toEqual(['_Toc100000002_kept', '_Toc100000002']);
    expect(linked).toMatch(/w:name="_Toc100000002_kept"(?:(?!<\/w:p>).)*Old/);
  });
});
