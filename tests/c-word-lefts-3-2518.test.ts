// @vitest-environment jsdom
//
// What Chemweave #1940 left of coordinators #2518: small faults in Word, Rich Text and OpenDocument files. The rules are Word's, from
// ECMA-376 Part 1 (the sections are named beside each test). Every file is built here in code, with made-up text.

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readRtf, writeRtf } from '../src/io/rtf';
import { writeOdt } from '../src/io/odt';
import { DocLayouter } from '../src/document/doc-layout';
import { newDocument, OBJECT_CHAR, type DocText } from '../src/document/document';
import { decideEverywhere, revText } from '../src/document/revisions';
import type { TextRun } from '../src/model';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const deps: DocxDeps = { async picture() { return { png: PNG, w: 10, h: 10 }; }, async svgToPng() { return PNG; } };
const HEAD = '<?xml version="1.0"?>';
const u8 = (s: string) => new Uint8Array(strToU8(s));
const cut = revText({ kind: 'del', author: 'Researcher', date: '2026-01-02T03:04:05Z' });

/** A Word file: its body, and its styles. */
function wordFile(body: string, styles = ''): Uint8Array {
  return zipSync({
    '[Content_Types].xml': u8(`${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>`),
    '_rels/.rels': u8(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/_rels/document.xml.rels': u8(`${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="styles" Type="${REL}styles" Target="styles.xml"/></Relationships>`),
    'word/document.xml': u8(`${HEAD}<w:document ${W}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>`),
    'word/styles.xml': u8(`${HEAD}<w:styles ${W}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${styles}</w:styles>`),
  });
}
const p = (text: string, pPr = '', rPr = '') => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const read = async (f: Uint8Array) => (await readDocx(f)).doc;
const lines = (t: { runs: TextRun[] }) => t.runs.map((r) => r.text).join('').split('\n');

describe('the count of pages without the deleted text', () => {
  const layouter = () => new DocLayouter({ measure: (s) => s.length * 6 });
  const LONG = 'word '.repeat(2500); // more than two pages
  /** How many pages an OpenDocument file saved from `runs` says it has, by the pages it is laid out on, and how many the text left really takes. */
  const pageOwn = { pageBreak: true };
  const counts = async (runs: TextRun[], paras: DocText['paras'], objects: object = {}) => {
    const t: DocText = { ...newDocument(), runs, paras, objects: { ...objects, 9: { kind: 'field', code: 'numpages' } as never } };
    t.hf = { ...t.hf, bodies: { footer: { runs: [{ text: OBJECT_CHAR, obj: 9 }], paras: [{}] } } } as never;
    const l = layouter(), lay = l.layout(t);
    const laid = { pages: lay.paraTops.map((x) => lay.pages[x.page].number), pageCount: lay.pages.length, innerPages: l.innerPagesOf(t, lay) };
    const odt = strFromU8(unzipSync(await writeOdt(t, laid as never))['styles.xml']);
    return { odt: Number(/<text:page-count[^>]*>(\d+)</.exec(odt)?.[1]), real: layouter().layout(decideEverywhere(t, true)).pages.length };
  };
  it('is that of the pages the rest is on', async () => {
    // a paragraph that fills pages of its own; page numbers that start again on each page; a break inside what is deleted, with a long paragraph after it
    const long = await counts([{ text: 'one' }, { text: `\n${LONG}`, rev: cut }, { text: '\ntwo' }], [{}, {}, { pageBreak: true }]);
    expect(long).toEqual({ odt: 2, real: 2 });
    const again = { section: { kind: 'nextPage' as const, restart: 1 } };
    expect(await counts([{ text: 'one\n' }, { text: 'two\n', rev: cut }, { text: 'three\nfour' }], [{}, again, again, again])).toMatchObject({ odt: 3, real: 3 });
    const inside = await counts([{ text: 'one' }, { text: `\n${LONG}\n`, rev: cut }, { text: 'two' }], [{}, { pageBreak: true }, {}]);
    expect(inside).toMatchObject({ odt: 1, real: 1 });
    // a paragraph deleted whole leaves its page break to the one after it; one left empty is where the text deleted from it began
    const head = await counts([{ text: 'one\n' }, { text: 'two\n', rev: cut }, { text: 'three' }], [{}, { pageBreak: true }, {}]);
    expect(head).toEqual({ odt: 2, real: 2 });
    const empty = await counts([{ text: 'one\n' }, { text: LONG, rev: cut }, { text: '\ntwo' }], [{}, {}, { pageBreak: true }]);
    expect(empty).toEqual({ odt: 2, real: 2 });
    // two paragraphs with page breaks deleted one after the other leave one of the breaks; the second left empty has the first's
    const pb = { pageBreak: true };
    expect(await counts([{ text: 'one\n' }, { text: 'two\nthree\n', rev: cut }, { text: 'four' }], [{}, pb, pb, {}])).toEqual({ odt: 2, real: 2 });
    expect(await counts([{ text: 'one\n' }, { text: 'two\nthree', rev: cut }, { text: '\nfour' }], [{}, pb, pb, {}])).toEqual({ odt: 2, real: 2 });
  });
  it('has the pages a contents goes on on, and not those of a table deleted with its paragraph left', async () => {
    const heads = Array.from({ length: 150 }, (_, i) => `Heading ${i + 1}`), rows = Array.from({ length: 150 }, () => [{ runs: [{ text: 'cell' }] }]);
    const toc = await counts([{ text: OBJECT_CHAR, obj: 1 }, { text: `\n${heads.join('\n')}\nend` }, { text: ' more', rev: cut }], [{}, ...heads.map(() => ({ style: 'Heading1' })), {}], { 1: { kind: 'toc', levels: 3 } });
    expect(toc.real).toBeGreaterThan(5);
    expect(toc.odt).toBe(toc.real);
    const table = await counts([{ text: 'one\n' }, { text: OBJECT_CHAR, obj: 1, rev: cut }, { text: '\ntwo' }], [{}, {}, pageOwn], { 1: { kind: 'table', table: { cols: [100], rows } } });
    expect(table).toEqual({ odt: 2, real: 2 });
  });
});

// 17.16.5.31 (INDEX): \e, what stands before the page numbers; \l, what stands between them
const live = (switches: string, shown: string, entry = 'aspirin') => Object.values(readRtf(u8(`{\\rtf1 \\pard Text{\\v{\\xe ${entry}}}\\par{\\field{\\*\\fldinst INDEX ${switches}}{\\fldrslt \\pard ${shown}\\par}}\\pard End\\par}`)).doc.objects).filter((o) => o.kind === 'index').length;
describe('a Rich Text index with the same mark before and between its page numbers', () => {
  it('opens as a live index', () => {
    expect(live('\\\\e "; " \\\\l ";"', 'aspirin; 1;3')).toBe(1);
    expect(live('\\\\e "; " \\\\l ";"', 'aspirin; 1')).toBe(1);
    expect(live('\\\\e "; " \\\\l ";"', 'ibuprofen; 1;3')).toBe(0);
  });
});
describe('a line of a Rich Text index that is no entry', () => {
  it('stays as text', () => {
    expect(live('\\\\e ""', ' 12')).toBe(0);
    expect(live('\\\\e ""', 'matrix', 'matr')).toBe(0);
    expect(live('\\\\e ""', 'aspirinS3', 'aspirin')).toBe(1);
  });
});

// 17.3.2.9 (dstrike) and 17.3.2.37 (strike): two settings, each its own
describe('a character style\'s single strikethrough turned off over a paragraph style\'s double one', () => {
  it('leaves the double one', async () => {
    const styles = '<w:style w:type="paragraph" w:customStyle="1" w:styleId="Twice"><w:name w:val="Twice"/><w:rPr><w:dstrike/></w:rPr></w:style><w:style w:type="character" w:customStyle="1" w:styleId="Single"><w:name w:val="Single"/><w:rPr><w:strike/></w:rPr></w:style>';
    const t = await read(wordFile(p('left', '<w:pStyle w:val="Twice"/>', '<w:rStyle w:val="Single"/><w:strike w:val="0"/>') + p('single', '<w:pStyle w:val="Twice"/>', '<w:rStyle w:val="Single"/>') + p('none', '<w:pStyle w:val="Twice"/>', '<w:rStyle w:val="Single"/><w:strike w:val="0"/><w:dstrike w:val="0"/>'), styles));
    const look = (s: string) => { const r = t.runs.find((x) => x.text.includes(s))!; return [!!r.strike, !!r.dstrike]; };
    expect([look('left'), look('single'), look('none')]).toEqual([[true, true], [true, false], [false, false]]);
  });
  it('leaves none where the double one is turned off too, in either order or in the character style', async () => {
    const twice = '<w:style w:type="paragraph" w:customStyle="1" w:styleId="Twice"><w:name w:val="Twice"/><w:rPr><w:dstrike/></w:rPr></w:style>', style = '<w:pStyle w:val="Twice"/>';
    const single = '<w:style w:type="character" w:customStyle="1" w:styleId="OneOnly"><w:name w:val="One Only"/><w:rPr><w:strike/><w:dstrike w:val="0"/></w:rPr></w:style>';
    const t = await read(wordFile(p('first', style, '<w:dstrike w:val="0"/><w:strike w:val="0"/>') + p('second', style, '<w:rStyle w:val="OneOnly"/><w:strike w:val="0"/>') + p('third', style, '<w:rStyle w:val="OneOnly"/>'), twice + single));
    const look = (s: string) => { const r = t.runs.find((x) => x.text.includes(s))!; return [!!r.strike, !!r.dstrike]; };
    expect([look('first'), look('second'), look('third')]).toEqual([[false, false], [false, false], [true, false]]);
  });
});

// 17.6.22 (type: continuous), 17.18.3 (ST_BrType: column)
describe('a column break first in a Continuous section on another paper size', () => {
  it('leaves the first column of its new page empty', async () => {
    const body = (w: number, h: number) => p('one', '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr>') + '<w:p><w:r><w:br w:type="column"/></w:r><w:r><w:t>two</w:t></w:r></w:p>' + `<w:p><w:pPr><w:sectPr><w:type w:val="continuous"/><w:pgSz w:w="${w}" w:h="${h}"/><w:cols w:num="2"/></w:sectPr></w:pPr></w:p>` + p('end');
    let t = await read(wordFile(body(15840, 12240)));
    for (let i = 0; i < 2; i++) { expect(lines(t).slice(0, 3)).toEqual(['one', '', 'two']); t = await read(await writeDocx(t, deps)); }
    expect(lines(await read(wordFile(body(12240, 15840)))).slice(0, 2)).toEqual(['one', 'two']);
    // (a paragraph with both here starts at the page's first column, and stays one paragraph; on the same paper its column break is kept)
    const page = newDocument().page, both = (own: object): DocText => ({ ...newDocument(), runs: [{ text: 'one\ntwo' }], paras: [{}, { section: { kind: 'continuous', page: { ...page, ...own } }, colBreak: true }] });
    const wide = { w: page.h, h: page.w };
    expect(lines(await read(await writeDocx(both(wide), deps)))).toEqual(['one', 'two']);
    expect([strFromU8(await writeRtf(both(wide))).includes('{\\column}'), strFromU8(await writeRtf(both({}))).includes('{\\column}')]).toEqual([false, true]);
  });
  it('does so in a Rich Text file too, and after a page break', () => {
    const text = (rtf: string) => lines(readRtf(u8(`{\\rtf1\\paperw12240\\paperh15840 ${rtf}}`)).doc);
    const sect = (w: number, h: number) => `\\pard one\\sect\\sectd\\sbknone\\pgwsxn${w}\\pghsxn${h}\\cols2\\pard{\\column}two\\par`;
    expect(text(sect(15840, 12240)).slice(0, 3)).toEqual(['one', '', 'two']);
    expect(text(sect(12240, 15840)).slice(0, 2)).toEqual(['one', 'two']);
    expect(text('\\pard one\\par\\pard\\page{\\column}two\\par').slice(0, 3)).toEqual(['one', '', 'two']);
    expect(text('\\pard one\\par\\pard{\\column}two\\par').slice(0, 2)).toEqual(['one', 'two']);
  });
  it('gives the empty paragraph nothing of the text\'s own, and starts one page', () => {
    const paras = (rtf: string) => { const t = readRtf(u8(`{\\rtf1\\paperw12240\\paperh15840 ${rtf}}`)).doc; return lines(t).map((x, i) => [x, !!t.paras[i]?.pageBreak, !!t.paras[i]?.colBreak, t.paras[i]?.style ?? '', (t.paras[i]?.marks ?? []).join()]).filter((x, i, all) => i < all.length - 1 || x[0]); };
    const head = '\\pard\\outlinelevel0 ', mark = '{\\*\\bkmkstart here}{\\*\\bkmkend here}', styled = paras(`${head}one\\par`)[0][3];
    expect(paras(`\\pard one\\par\\page ${head}${mark}{\\column}two\\par`)).toEqual([['one', false, false, '', ''], ['', true, false, '', ''], ['two', false, true, styled, 'here']]);
    // (\\column in a group of its own, or in the middle of a paragraph with \\pagebb)
    expect(paras('\\pard one\\par\\pard\\pagebb{\\column}two\\par')).toEqual([['one', false, false, '', ''], ['', true, false, '', ''], ['two', false, true, '', '']]);
    expect(paras('\\pard one\\par\\pard\\pagebb two{\\column}three\\par')).toEqual([['one', false, false, '', ''], ['two', true, false, '', ''], ['three', false, true, '', '']]);
  });
});
