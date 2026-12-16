// @vitest-environment jsdom
//
// Fixes found by a second look at the Word, RTF, ODT, PowerPoint and Excel lows: one describe block for each item.
// Every file here is built in the test itself (simulated, not made by Word, LibreOffice or any other program).
// RTF is the 1.9.1 spec (Tables: \trowd, \cell, \row, \intbl; Special Characters: \-, \line, \page); .doc is [MS-DOC]
// (2.4.1 fields: 0x13 begin, 0x14 separator, 0x15 end; SttbfBkmk, PlcfBkf, PlcfBkl for bookmarks); ODT is ODF 1.3 Part 3
// (16.9 style:master-page, 10.4.2 draw:frame); Word's drop-down is ECMA-376 Part 1 (ddList).

import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readOdt, writeOdt, zipFiles } from '../src/io/odt';
import { readRtf, writeRtf } from '../src/io/rtf';
import { readDoc } from '../src/io/doc-binary';
import { readPptx } from '../src/io/pptx-read';
import { makeDoc } from './doc-binary-maker';
import { cfbStreams, writeCfb } from '../src/io/cfb';
import { EMPTY_FORM, formShown, newDocument, objectRun, paraFromStyle, runStyleOf, type DocObject, type DocText } from '../src/document/document';
import { bookmarkPara, bookmarksOf, removeBookmark } from '../src/document/bookmarks';
import type { TableData } from '../src/model';
import { Doc } from '../src/model';
import * as rt from '../src/richtext';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { defaultMaster } from '../src/deck/deck';
import { writeXlsx } from '../src/io/xlsx';
import { Workbook } from '../src/sheet/workbook';
import { molblockContents } from '../src/io/sheet-files';
import { ACS_1996 } from '../src/style';
import * as pictureNote from '../src/io/picture-note';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import * as files from '../src/io/files';

// (the stand-in's own module and the note wordings are read when a test runs, so this file also loads on code without them)
const PICTURE_LOST_NOTE = 'A picture that could not be drawn was left out.';
const PICTURE_STANDIN_NOTE = 'A picture that could not be drawn was saved as a gray box; its chemistry is kept.';
const PICTURE_STANDIN_FLAT_NOTE = 'A picture that could not be drawn was saved as a gray box.';
const placeholderModule = '../src/io/picture-placeholder';
const loadPlaceholder = async () => await import(/* @vite-ignore */ placeholderModule) as typeof import('../src/io/picture-placeholder');
const namesModule = '../src/document/compare-names';
const loadNames = async () => await import(/* @vite-ignore */ namesModule) as typeof import('../src/document/compare-names');

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
const rtfBytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const plain = (d: DocText) => rt.plainText(d.runs);
/** The tables in the body's text (a header's own table is an object of the document too, but not in the body). */
const tablesOf = (d: DocText) => d.runs.flatMap((r) => (r.obj !== undefined && d.objects[r.obj]?.kind === 'table' ? [(d.objects[r.obj] as Extract<DocObject, { kind: 'table' }>).table] : []));
const cellText = (t: TableData) => t.rows.map((r) => r.map((c) => rt.plainText(c.runs)));
const boom = async (): Promise<never> => { throw new Error('cannot draw'); };

// ---------------------------------------------------------------- RTF

describe('RTF reader ▸ a row\'s cells written before its \\trowd are still its cells', () => {
  it('reads \\intbl cells that come before the row\'s \\trowd as a table', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1\\pard\\intbl A\\cell B\\cell\\trowd\\cellx1000\\cellx2000\\row}'));
    const tables = tablesOf(doc);
    expect(tables.length).toBe(1);
    expect(cellText(tables[0])).toEqual([['A', 'B']]);
    expect(plain(doc)).not.toContain('A');
  });
  it('still reads a stray \\intbl with no row anywhere as an ordinary paragraph', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1\\pard\\intbl Plain\\par}'));
    expect(tablesOf(doc).length).toBe(0);
    expect(plain(doc)).toContain('Plain');
  });
});

describe('RTF reader ▸ a stray \\intbl after a table or a header table is a plain paragraph', () => {
  it('after a body table that body text has closed', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1\\trowd\\cellx1000\\pard\\intbl a\\cell\\row\\pard Between\\par\\pard\\intbl Stray\\par}'));
    expect(tablesOf(doc).length).toBe(1);
    expect(cellText(tablesOf(doc)[0])).toEqual([['a']]);
    expect(plain(doc)).toContain('Stray');
  });
  it('after a header that holds a table', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1{\\header\\trowd\\cellx1000\\pard\\intbl H\\cell\\row}\\pard\\intbl Stray\\par}'));
    expect(tablesOf(doc).length).toBe(0);
    expect(plain(doc)).toContain('Stray');
  });
  it('rows after the first, written with no \\trowd of their own, are still rows', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1\\trowd\\cellx1000\\pard\\intbl a\\cell\\row\\pard\\intbl b\\cell\\row}'));
    expect(cellText(tablesOf(doc)[0])).toEqual([['a'], ['b']]);
  });
});

describe('RTF reader ▸ a row whose last cell has no \\row ends where something else begins', () => {
  it('puts the table before the empty paragraph that follows it, not after it', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1 Before\\par\\trowd\\cellx1000\\intbl A\\cell\\pard\\par Next}'));
    const text = plain(doc);
    expect(text.indexOf('￼')).toBeGreaterThan(text.indexOf('Before'));
    expect(text.indexOf('￼')).toBeLessThan(text.indexOf('\n\nNext'));
    expect(text.slice(text.indexOf('￼'))).toBe('￼\n\nNext');
  });
  it('keeps a header written after it out of the row', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1\\trowd\\cellx1000\\intbl A\\cell\\pard{\\header Head}Body}'));
    expect(cellText(tablesOf(doc)[0])).toEqual([['A']]);
    expect(doc.hf.header.some((s) => s.includes('Head'))).toBe(true);
  });
});

describe('RTF reader ▸ a header table that ends in an empty cell leaves nothing in the next table', () => {
  it('starts the body table with its own text', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1{\\header\\trowd\\cellx1000\\pard\\intbl\\par}\\trowd\\cellx1000\\pard\\intbl Body\\cell\\row}'));
    expect(cellText(tablesOf(doc)[0])).toEqual([['Body']]);
  });
});

describe('RTF reader ▸ \\line then \\page in the body splits the paragraph', () => {
  it('gives the text after the page break its own paragraph, a page break there, and not a soft line', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1 First\\line\\page Second}'));
    const last = doc.paras[doc.paras.length - 1];
    expect(last.pageBreak).toBe(true);
    expect(last.soft).toBeUndefined();
    expect(plain(doc)).toContain('Second');
  });
});

describe('RTF reader ▸ an optional hyphen ends a note or cell with no text of its own', () => {
  it('still splits a footnote\'s paragraph at \\page', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1\\ansi Body{\\footnote\\pard\\plain First\\-\\page Second}}'));
    const n = Object.values(doc.objects).find((o): o is Extract<DocObject, { kind: 'note' }> => o.kind === 'note')!;
    expect(rt.plainText(n.runs).split('\n')).toEqual(['First', 'Second']);
  });
  it('still splits a table cell\'s paragraph at \\page', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1\\trowd\\cellx1000\\pard\\intbl First\\-\\page Second\\cell\\row}'));
    expect(cellText(tablesOf(doc)[0])).toEqual([['First\nSecond']]);
  });
});

// ---------------------------------------------------------------- ODT

const ODF_NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" '
  + 'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" '
  + 'xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" '
  + 'xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"';
function odtWith(body: string, styles: { auto?: string; master?: string }, contentStyles = ''): Uint8Array {
  const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${ODF_NS} office:version="1.3"><office:automatic-styles>${contentStyles}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`;
  const st = `<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${ODF_NS} office:version="1.3"><office:automatic-styles>${styles.auto ?? ''}</office:automatic-styles><office:master-styles>${styles.master ?? ''}</office:master-styles></office:document-styles>`;
  return zipFiles([
    ['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false],
    ['content.xml', strToU8(content), true],
    ['styles.xml', strToU8(st), true],
  ]);
}
const layout = (name: string, w: number, h: number, m: number) => `<style:page-layout style:name="${name}"><style:page-layout-properties fo:page-width="${w}pt" fo:page-height="${h}pt" fo:margin-top="${m}pt" fo:margin-bottom="${m}pt" fo:margin-left="${m}pt" fo:margin-right="${m}pt"/></style:page-layout>`;

describe('ODT reader ▸ the page layout comes from the text\'s first paragraph, not one in a page frame before it', () => {
  const AUTO = layout('pm1', 612, 792, 72) + layout('pm2', 300, 400, 20);
  const MASTER = '<style:master-page style:name="Standard" style:page-layout-name="pm1"/><style:master-page style:name="Wide" style:page-layout-name="pm2"/>';
  const STYLES = '<style:style style:name="Boxed" style:family="paragraph" style:master-page-name="Wide"/>';
  it('skips a paragraph inside a leading draw:frame', () => {
    const frame = '<draw:frame draw:name="F" text:anchor-type="page"><draw:text-box><text:p text:style-name="Boxed">In the frame</text:p></draw:text-box></draw:frame>';
    const { doc } = readOdt(odtWith(`${frame}<text:p>Real first paragraph</text:p>`, { auto: AUTO, master: MASTER }, STYLES));
    expect(doc.page).toMatchObject({ w: 612, h: 792, left: 72 });
  });
});

// ---------------------------------------------------------------- DOCX

const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
function docxBody(body: string): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R_NS}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W_NS}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>`),
  });
}

const contents = { atoms: [{ id: 1, x: 0, y: 0, el: 'C' }, { id: 2, x: 30, y: 10, el: 'O' }], bonds: [{ id: 1, a: 1, b: 2, order: 1 }], captions: [], arrows: [], shapes: [] } as never;
const drawingDoc = (extra: object = {}): DocText => {
  const d = newDocument();
  const N = runStyleOf(d.styles.Normal);
  return { ...d, runs: [{ ...N, text: 'Before ' }, objectRun(1, N), { ...N, text: ' after' }], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'drawing', contents, ...extra } as never } };
};
const modelOf = (zip: Record<string, Uint8Array>) => strFromU8(zip['customXml/item1.xml']).replace(/&quot;/g, '"');

describe('DOCX writer ▸ a failing picture converter runs once and warns once for a ChemDraw object', () => {
  it('asks for the picture once and gives one note, whether it throws or gives nothing', async () => {
    for (const how of ['throws', 'nothing'] as const) {
      let calls = 0;
      const notes: string[] = [];
      const picture = async () => { calls++; if (how === 'throws') throw new Error('cannot draw'); return null as never; };
      await writeDocx(drawingDoc(), { picture, chemdrawObjects: true, cdx: () => new Uint8Array([1, 2, 3]), warn: (n: string) => notes.push(n) } as never);
      expect(calls).toBe(1);
      expect(notes).toEqual([PICTURE_STANDIN_NOTE]);
    }
  });
});

describe('DOCX writer ▸ a drawing whose picture cannot be made keeps its chemistry and a stand-in picture', () => {
  it('saves the drawing\'s data, a picture in its place, and the note, and opens again as the drawing', async () => {
    const notes: string[] = [];
    const out = await writeDocx(drawingDoc(), { picture: boom, warn: (n: string) => notes.push(n) } as never);
    expect(notes).toEqual([PICTURE_STANDIN_NOTE]);
    const zip = unzipSync(out);
    expect(modelOf(zip)).toContain('"drawings":{"1"');
    expect(strFromU8(zip['word/document.xml'])).toContain('<w:drawing>');
    expect(Object.keys(zip).some((k) => /^word\/media\/image\d+\.png$/.test(k))).toBe(true);
    const back = (await readDocx(out)).doc;
    const o = Object.values(back.objects).find((x) => x.kind === 'drawing');
    expect(o?.kind === 'drawing' && o.contents.atoms.length).toBe(2);
  });
  it('does the same for a ChemDraw object', async () => {
    const notes: string[] = [];
    const out = await writeDocx(drawingDoc(), { picture: boom, chemdrawObjects: true, cdx: () => new Uint8Array([1, 2, 3]), warn: (n: string) => notes.push(n) } as never);
    const zip = unzipSync(out);
    expect(Object.keys(zip).some((k) => k.startsWith('word/embeddings/'))).toBe(true);
    expect(modelOf(zip)).toContain('"drawings":{"1"');
    expect(notes).toEqual([PICTURE_STANDIN_NOTE]);
  });
  it('says nothing and writes nothing for a figure with nothing in it yet', async () => {
    const notes: string[] = [];
    const empty = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [] };
    const out = await writeDocx(drawingDoc({ contents: empty }), { picture: async () => null, warn: (n: string) => notes.push(n) } as never);
    expect(notes).toEqual([]);
    expect(strFromU8(unzipSync(out)['word/document.xml'])).not.toContain('<w:drawing>');
  });
});

describe('PowerPoint writer ▸ a structure whose picture cannot be made keeps its drawing and a stand-in picture', () => {
  it('writes the structure\'s CDXML and a picture at its place, with the note', async () => {
    const doc = new Doc();
    doc.edit('structure', () => { const a = doc.addAtom(300, 300), b = doc.addAtom(330, 300); doc.addBond(a.id, b.id); });
    const notes: string[] = [];
    const o: PptxOptions = { picture: boom, svgToPng: boom, notes };
    const out = unzipSync(await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' } as never] }, o));
    expect(notes).toEqual([PICTURE_STANDIN_NOTE]);
    const all = Object.entries(out).filter(([k]) => /\.(xml|rels)$/.test(k)).map(([, v]) => strFromU8(v)).join('\n');
    expect(all).toContain('CDXML');
    expect(strFromU8(out['ppt/slides/slide1.xml'])).toContain('<p:pic>');
  });
});

describe('RTF and ODT writers ▸ say the same note for a drawing whose picture cannot be made', () => {
  it('give the gray-box note without the chemistry', async () => {
    const rtfNotes: string[] = [], odtNotes: string[] = [];
    await writeRtf(drawingDoc(), { picture: boom, warn: (n: string) => rtfNotes.push(n) });
    await writeOdt(drawingDoc(), { picture: boom, warn: (n: string) => odtNotes.push(n) });
    expect(rtfNotes).toEqual([PICTURE_STANDIN_FLAT_NOTE]);
    expect(odtNotes).toEqual([PICTURE_STANDIN_FLAT_NOTE]);
  });
});

describe('File ▸ AutoSave ▸ a picture that could not be made is told, once', () => {
  it('flashes the note after an AutoSave of a document, and not again the next time', async () => {
    const written: string[] = [];
    vi.spyOn(files, 'writeFile').mockImplementation(async (_ref, name) => { written.push(name); });
    vi.spyOn(files, 'stampOf').mockResolvedValue(null as never);
    const flashes: string[] = [];
    const hooks: WorkspaceHooks = {
      leave: () => {}, enter: () => {}, changed: () => {}, flash: (m: string) => { flashes.push(m); },
      pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
      measure: (t: string, s: number) => t.length * s * 0.5,
      sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
      documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async (_t: unknown, _n: string, notes?: string[]) => { notes?.push(PICTURE_LOST_NOTE); return new Uint8Array([1]); } },
    } as never;
    const ws = new Workspace(new Doc(), hooks);
    const tab = ws.showDocument(newDocument(), 'Paper.docx');
    tab.ref = { kind: 'path', path: '/w/Paper.docx' } as never;
    expect(await ws.save(tab, 'autosaved')).toBe(true);
    expect(flashes.some((m) => m.includes(PICTURE_LOST_NOTE))).toBe(true);
    const n = flashes.length;
    expect(await ws.save(tab, 'autosaved')).toBe(true);
    expect(flashes.length).toBe(n);
    vi.restoreAllMocks();
  });
});

describe('DOCX reader ▸ a drop-down whose selected entry is blank is shown and saved as blank', () => {
  const field = (entries: string[], result: number) =>
    `<w:p><w:r><w:fldChar w:fldCharType="begin"><w:ffData><w:name w:val="D1"/><w:ddList><w:result w:val="${result}"/>${entries.map((e) => `<w:listEntry w:val="${e}"/>`).join('')}</w:ddList></w:ffData></w:fldChar></w:r>`
    + '<w:r><w:instrText xml:space="preserve"> FORMDROPDOWN </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t> </w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>';
  const formOf = (d: DocText) => Object.values(d.objects).find((x) => x.kind === 'form') as Extract<DocObject, { kind: 'form' }>;
  it('shows the blank entry, not the first', async () => {
    const f = formOf((await readDocx(docxBody(field(['Alpha', '', 'Beta'], 1)))).doc);
    expect(formShown(f)).toBe(EMPTY_FORM);
  });
  it('writes the blank entry back as the selected one', async () => {
    const first = (await readDocx(docxBody(field(['Alpha', '', 'Beta'], 1)))).doc;
    const back = formOf((await readDocx(await writeDocx(first, { picture: boom } as never))).doc);
    expect(formShown(back)).toBe(EMPTY_FORM);
    expect(back.items).toEqual(['Alpha', '', 'Beta']);
  });
});

// ---------------------------------------------------------------- XLSX

describe('XLSX writer ▸ a structure cell with no picture shows its SMILES', () => {
  const mol = ['ethanol', '  Chemweave', '', '  3  2  0  0  0  0  0  0  0  0999 V2000', '    0.0000    0.0000    0.0000 C   0  0', '    1.2990    0.7500    0.0000 C   0  0', '    2.5980    0.0000    0.0000 O   0  0', '  1  2  1  0', '  2  3  1  0', 'M  END'].join('\n');
  const make = () => {
    const wb = new Workbook();
    wb.edit('Structure', () => { wb.sheet.setStructure(1, 0, molblockContents(mol, ACS_1996)!); });
    return wb;
  };
  /** The number format code that cell A2 (where the structure is) uses, from the saved package. */
  const formatOfA2 = (zip: Record<string, Uint8Array>): string => {
    const sheet = strFromU8(zip['xl/worksheets/sheet1.xml']);
    const s = /<c r="A2"[^>]*? s="(\d+)"/.exec(sheet)?.[1];
    if (s === undefined) return '';
    const styles = strFromU8(zip['xl/styles.xml']);
    const xfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)![1];
    const xf = [...xfs.matchAll(/<xf [^>]*>/g)][Number(s)][0];
    const id = /numFmtId="(\d+)"/.exec(xf)?.[1] ?? '0';
    const mark = `<numFmt numFmtId="${id}" formatCode="`;
    const at = styles.indexOf(mark);
    return at < 0 ? '' : styles.slice(at + mark.length, styles.indexOf('"', at + mark.length));
  };
  it('uses the cell\'s normal format when the picture cannot be made (throws or gives nothing), and says so', async () => {
    for (const picture of [boom, async () => null]) {
      const notes: string[] = [];
      const out = unzipSync(await writeXlsx(make(), { box: () => ({ w: 60, h: 40 }), picture } as never, { notes }));
      expect(formatOfA2(out)).not.toBe(';;;');
      expect(notes).toEqual([PICTURE_LOST_NOTE]);
    }
  });
  it('keeps the SMILES hidden under a picture that is made', async () => {
    const out = unzipSync(await writeXlsx(make(), { box: () => ({ w: 60, h: 40 }), picture: async () => PNG } as never, { notes: [] }));
    expect(formatOfA2(out)).toBe(';;;');
  });
});

// ---------------------------------------------------------------- .doc

describe('.doc reader ▸ fields past the depth cap never show their instruction as text', () => {
  it('reads the text round 100 nested fields exactly', () => {
    const deep = '\x13 A \x14'.repeat(100);
    const { doc } = readDoc(makeDoc([{ text: `${deep}in${'\x15'.repeat(100)} then \x13 HYPERLINK "#t" \x14link\x15 end\r` }]));
    expect(plain(doc)).toBe('in then link end');
  });
});

const u16 = (n: number) => [n & 255, (n >> 8) & 255];
const u32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
/** A .doc with bookmarks (SttbfBkmk, PlcfBkf, PlcfBkl) at these text positions. */
function withBookmarks(paras: { text: string; pap?: number[] }[], marks: [string, number][]): Uint8Array {
  const text = paras.map((p) => p.text).join('');
  const streams = cfbStreams(makeDoc(paras));
  const wd = streams.get('WordDocument')!.slice();
  const key = streams.has('1Table') ? '1Table' : '0Table';
  const tbl = streams.get(key)!;
  const names = [...u16(0xffff), ...u16(marks.length), ...u16(0), ...marks.flatMap(([n]) => [...u16(n.length), ...[...n].flatMap((c) => u16(c.charCodeAt(0)))])];
  const bkf = [...marks.flatMap(([, cp]) => u32(cp)), ...u32(text.length), ...marks.flatMap((_, i) => [...u16(i), ...u16(0)])];
  const bkl = [...marks.flatMap(([, cp]) => u32(cp + 1)), ...u32(text.length)];
  const out = new Uint8Array(tbl.length + names.length + bkf.length + bkl.length);
  out.set(tbl);
  out.set(names, tbl.length);
  out.set(bkf, tbl.length + names.length);
  out.set(bkl, tbl.length + names.length + bkf.length);
  const fcl = 34 + (wd[32] | (wd[33] << 8)) * 2 + 2 + 22 * 4 + 2;
  const pair = (k: number, fc: number, lcb: number) => wd.set([...u32(fc), ...u32(lcb)], fcl + 8 * k);
  pair(21, tbl.length, names.length);
  pair(22, tbl.length + names.length, bkf.length);
  pair(23, tbl.length + names.length + bkf.length, bkl.length);
  return writeCfb([...[...streams].map(([k, v]): [string, Uint8Array] => [k, k === 'WordDocument' ? wd : k === key ? out : v])]);
}
const sprm = (code: number, ...op: number[]) => [code & 0xff, code >> 8, ...op];
const IN_TABLE = sprm(0x2416, 1);
const ROW_END = [...sprm(0x2416, 1), ...sprm(0x2417, 1), ...sprm(0xd608, 8, 0, 2, 0, 0, 0x08, 0x07, 0x10, 0x0e)];
const tableParas = [{ text: 'Before\r' }, { text: 'Cell A\x07', pap: IN_TABLE }, { text: '\x07', pap: ROW_END }, { text: 'After\r' }];
const tableText = tableParas.map((p) => p.text).join('');

describe('bookmarks ▸ on a table\'s cell are found by a #bookmark link', () => {
  it('finds a .doc bookmark in a cell at the table\'s paragraph, and lists it', () => {
    const { doc } = readDoc(withBookmarks(tableParas, [['incell', tableText.indexOf('Cell')]]));
    expect(bookmarkPara(doc, 'incell')).toBe(1);
    expect(bookmarkPara(doc, 'INCELL')).toBe(1);
    expect(bookmarksOf(doc).map((b) => [b.name, b.para])).toEqual([['incell', 1]]);
  });
  it('finds an ODT bookmark kept on the table\'s paragraph, after a save and open', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const table: TableData = { cols: [60], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'A' }] }]] };
    const t: DocText = { ...d, runs: [{ ...N, text: 'Lead\n' }, objectRun(1, N), { ...N, text: '\nAfter' }], paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, { marks: ['tbl'] } as never), paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'table', table } } };
    const { doc } = readOdt(await writeOdt(t));
    expect(bookmarkPara(doc, 'tbl')).toBe(1);
  });
  it('removes it from the cell too, so a name is in one place', () => {
    const { doc } = readDoc(withBookmarks(tableParas, [['incell', tableText.indexOf('Cell')]]));
    expect(bookmarkPara(doc, 'incell')).toBe(1);
    expect(bookmarkPara(removeBookmark(doc, 'incell'), 'incell')).toBe(-1);
  });
});

describe('.doc reader ▸ bookmarks at a row-end mark, or after the last line break with no closing mark', () => {
  it('keeps a bookmark that starts on the row-end mark with the table, not the paragraph after it', () => {
    const { doc } = readDoc(withBookmarks(tableParas, [['rowend', tableText.indexOf('\x07', tableText.indexOf('Cell') + 7)]]));
    expect(doc.paras[doc.paras.length - 1].marks).toBeUndefined();
    expect(bookmarkPara(doc, 'rowend')).toBe(1);
  });
  it('puts a mark in the last line, with no paragraph mark after it, on the paragraph\'s first line', () => {
    const text = 'Lead\rFirst\x0bSecond';
    const { doc } = readDoc(withBookmarks([{ text }], [['tail', text.indexOf('Second')]]));
    expect(doc.paras.map((p) => p.marks)).toEqual([undefined, ['tail'], undefined]);
  });
});

// ---------------------------------------------------------------- Compare

describe('Review ▸ Compare ▸ what reading a chosen file left out is in the result line, and the new tab is named once', () => {
  it('appends the reader\'s warnings to the result message', async () => {
    const at = '../src/document/compare-names';
    const m = await import(/* @vite-ignore */ at) as typeof import('../src/document/compare-names');
    const line = m.compareMessage(2, [{ name: 'Draft.doc', warnings: ['3 pictures or shapes were left out.'] }, { name: 'Other.docx' }]);
    expect(line).toContain('2 changes found.');
    expect(line).toContain('Draft.doc: 3 pictures or shapes were left out.');
    expect(line).not.toContain('Other.docx');
    expect(m.compareMessage(0, [])).toBe('The documents read the same: no changes found.');
  });
  it('names the new tab without the picked file\'s own extension', async () => {
    const at = '../src/document/compare-names';
    const m = await import(/* @vite-ignore */ at) as typeof import('../src/document/compare-names');
    for (const name of ['draft.rtf', 'draft.odt', 'draft.doc', 'draft.docx', 'draft.DOCM']) expect(m.documentStem(name)).toBe('draft');
    expect(m.documentStem('notes.v2')).toBe('notes.v2');
  });
});

// ---------------------------------------------------------------- Words in menus and What's New

describe('wording ▸ the document picker and the Compare choice name every document type', () => {
  it('labels the picker Documents, and the Compare choice a document file', () => {
    expect(files.WORD_PICK.label).toBe('Documents');
    const src = fs.readFileSync('src/ui/doc-mode.ts', 'utf8');
    expect(src).not.toContain('Choose a Word file');
    expect(src).toContain('Choose a Document File…');
  });
  it('says in What\'s New that the page layout is read when opening, and the note is the save note', () => {
    const text = fs.readFileSync('changes/b-word-lows-1308.md', 'utf8');
    expect(text).not.toMatch(/saving an OpenDocument \(\.odt\) file[^\n]*reads the page layout/);
    expect(text).not.toContain('is now said so too');
    expect(text).not.toContain('the file says so');
  });
});

// ---------------------------------------------------------------- Review fixes

const tablesIn = (d: DocText) => Object.values(d.objects).flatMap((o) => (o.kind === 'table' ? [o.table] : []));

describe('RTF reader ▸ a long run of stray table paragraphs is read in linear time', () => {
  it('reads 20,000 stray \\intbl paragraphs, with no row anywhere, as 20,000 paragraphs in well under two seconds', () => {
    const src = '{\\rtf1' + '\\pard\\intbl x\\par'.repeat(20000) + '}';
    const t0 = performance.now();
    const { doc } = readRtf(rtfBytes(src));
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(tablesOf(doc).length).toBe(0);
    expect(plain(doc).split('\n').length).toBeGreaterThanOrEqual(20000);
  });
  it('stays linear with the same strays before a late table', () => {
    const src = '{\\rtf1' + '\\pard\\intbl x\\par'.repeat(20000) + '\\pard Text\\par\\trowd\\cellx1000\\pard\\intbl X\\cell\\row}';
    const t0 = performance.now();
    const { doc } = readRtf(rtfBytes(src));
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(cellText(tablesOf(doc)[0])).toEqual([['X']]);
  });
});

describe('RTF reader ▸ a stray \\intbl paragraph is not pulled into a table that comes later', () => {
  it('keeps a stray paragraph, then body text, apart from a later table', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1\\pard\\intbl Stray\\par\\pard Text\\par\\trowd\\cellx1000\\pard\\intbl X\\cell\\row}'));
    expect(cellText(tablesOf(doc)[0])).toEqual([['X']]);
    expect(plain(doc)).toContain('Stray\nText');
  });
  it('does not count a \\trowd that is only inside a later header', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1\\pard\\intbl Stray\\par{\\header\\trowd\\cellx1000\\pard\\intbl H\\cell\\row}Body}'));
    expect(tablesOf(doc).length).toBe(0);
    expect(plain(doc)).toBe('Stray\nBody');
  });
  it('does not count escaped text that spells \\trowd', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1 \\\\trowd text\\pard\\intbl S\\par}'));
    expect(tablesOf(doc).length).toBe(0);
  });
  it('does not make a table of a stray paragraph before a \\trowd with no \\row anywhere', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1\\pard\\intbl Stray\\par\\pard Text\\par\\trowd\\cellx1000\\pard\\intbl X\\cell}'));
    expect(tablesOf(doc).map(cellText)).toEqual([[['X']]]);
  });
});

describe('RTF reader ▸ a header or footnote does not change what the body\'s \\intbl means', () => {
  it('keeps the body\'s row when a header with no table comes between its \\trowd and its cells', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1\\trowd\\cellx1000{\\header H}\\pard\\intbl A\\cell\\row}'));
    expect(cellText(tablesOf(doc)[0])).toEqual([['A']]);
  });
  it('reads a stray \\intbl after a footnote that holds a row as a paragraph', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1 Body{\\footnote\\trowd\\cellx1000\\pard\\intbl F\\cell\\row}\\pard\\intbl Stray\\par}'));
    expect(tablesOf(doc).length).toBe(0);
    expect(plain(doc)).toContain('Stray');
  });
  it('gives two tables for rows with no \\trowd of their own after a paragraph between them', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1\\trowd\\cellx1000\\pard\\intbl a\\cell\\row\\pard Mid\\par\\pard\\intbl b\\cell\\row}'));
    expect(tablesOf(doc).map(cellText)).toEqual([[['a']], [['b']]]);
    expect(plain(doc)).toContain('Mid');
  });
});

describe('RTF reader ▸ cells in groups of their own with a space or an empty paragraph between stay one row', () => {
  it('keeps a header row whose cells are separated by a space', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1{\\header\\trowd\\cellx1000\\cellx2000{\\pard\\intbl A\\cell} {\\pard\\intbl B\\cell}\\row}Body}'));
    expect(tablesIn(doc).map(cellText)).toEqual([[['A', 'B']]]);
  });
  it('keeps a body row whose cells have an empty paragraph in a group between them', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1\\trowd\\cellx1000\\cellx2000{\\pard\\intbl A\\cell}{\\par}{\\pard\\intbl B\\cell}\\row}'));
    expect(tablesOf(doc).map(cellText)).toEqual([[['A', 'B']]]);
  });
});

describe('RTF reader ▸ a line break just before a section break leaves the next section\'s paragraph not soft', () => {
  it('reads First\\line\\sect Second as two ordinary paragraphs', () => {
    const { doc } = readRtf(rtfBytes('{\\rtf1 First\\line\\sect Second}'));
    expect(plain(doc)).toBe('First\nSecond');
    expect(doc.paras[doc.paras.length - 1].soft).toBeUndefined();
  });
});

describe('RTF round trip ▸ a bookmark on a table cell stays with the cell', () => {
  it('is on the cell\'s paragraph after a save and open, not on the paragraph after the table', async () => {
    const first = readRtf(rtfBytes('{\\rtf1\\trowd\\cellx1000\\pard\\intbl{\\*\\bkmkstart Cellmark}A{\\*\\bkmkend Cellmark}\\cell\\row\\pard After\\par}')).doc;
    const cellMarks = (d: DocText) => tablesOf(d).flatMap((t) => t.rows.flatMap((r) => r.flatMap((c) => (c.paras ?? []).flatMap((p) => p.marks ?? []))));
    expect(cellMarks(first)).toEqual(['Cellmark']);
    expect(first.paras.every((p) => !p.marks?.length)).toBe(true);
    const back = readRtf(await writeRtf(first, {})).doc;
    expect(cellMarks(back)).toEqual(['Cellmark']);
    expect(back.paras.every((p) => !p.marks?.length)).toBe(true);
  });
});

describe('PowerPoint ▸ a gray stand-in picture is never kept, so the next save draws the structure again', () => {
  const slide = () => {
    const doc = new Doc();
    doc.edit('structure', () => { const a = doc.addAtom(300, 300), b = doc.addAtom(330, 300); doc.addBond(a.id, b.id); });
    return doc;
  };
  const save = (doc: Doc, opts: Partial<PptxOptions>, picKept?: never) => writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' } as never], ...(picKept ? { picKept } : {}) }, { picture: boom, svgToPng: boom, ...opts } as PptxOptions);
  it('asks the converter again and writes the real picture', async () => {
    const first = await save(slide(), { notes: [] });
    const got = readPptx(first);
    expect(got.picKept?.size ?? 0).toBe(0);
    const doc = new Doc();
    doc.style = { ...got.master.drawing };
    doc.restoreContents(got.slides[0].contents);
    let calls = 0;
    const real = new Uint8Array([...PNG, 9, 9, 9]);
    const second = unzipSync(await save(doc, {
      async picture() { calls++; return { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"/>', png: real, box: { x1: 290, y1: 290, x2: 340, y2: 310 } }; },
      async svgToPng() { return real; },
    }, got.picKept as never));
    expect(calls).toBeGreaterThan(0);
    const media = Object.entries(second).filter(([k]) => /^ppt\/media\/.*\.png$/.test(k)).map(([, v]) => v);
    expect(media.some((m) => m.length === real.length && m.every((b, i) => b === real[i]))).toBe(true);
    const gray = (await loadPlaceholder()).placeholderPng();
    expect(media.some((m) => m.length === gray.length && m.every((b, i) => b === gray[i]))).toBe(false);
  });
});

describe('DOCX ▸ a stand-in picture is not reused by the next save', () => {
  it('asks the converter again and writes the real picture after a save that had to stand one in', async () => {
    const first = await writeDocx(drawingDoc(), { picture: boom, warn: () => {} } as never);
    const back = (await readDocx(first)).doc;
    const real = new Uint8Array([...PNG, 7, 7, 7, 7]);
    let calls = 0;
    const second = unzipSync(await writeDocx(back, { picture: async () => { calls++; return { png: real, w: 40, h: 20 }; }, warn: () => {} } as never));
    expect(calls).toBe(1);
    const media = Object.entries(second).filter(([k]) => /^word\/media\/image\d+\.png$/.test(k)).map(([, v]) => v);
    expect(media.some((m) => m.length === real.length && m.every((b, i) => b === real[i]))).toBe(true);
    const gray = (await loadPlaceholder()).placeholderPng();
    expect(media.some((m) => m.length === gray.length && m.every((b, i) => b === gray[i]))).toBe(false);
  });
});

describe('RTF and ODT writers ▸ a drawing whose picture cannot be made keeps a gray box in its place', () => {
  it('writes a picture into the RTF and the ODT file', async () => {
    const rtf = String.fromCharCode(...(await writeRtf(drawingDoc(), { picture: boom, warn: () => {} })));
    expect(rtf).toContain('\\pngblip');
    const odt = unzipSync(await writeOdt(drawingDoc(), { picture: boom, warn: () => {} }));
    expect(Object.keys(odt).some((k) => /^Pictures\/.*\.png$/.test(k))).toBe(true);
    expect(strFromU8(odt['content.xml'])).toContain('<draw:image');
  });
  it('writes nothing for a figure with nothing in it yet, and says nothing', async () => {
    const empty = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [] };
    const notes: string[] = [];
    const rtf = String.fromCharCode(...(await writeRtf(drawingDoc({ contents: empty }), { picture: async () => null, warn: (n) => notes.push(n) })));
    expect(rtf).not.toContain('\\pngblip');
    expect(notes).not.toContain(PICTURE_STANDIN_FLAT_NOTE);
  });
});

describe('PowerPoint writer ▸ no picture for a structure with parts is a failure, said so', () => {
  it('keeps the structure under a gray box and gives the note when the option gives null', async () => {
    const doc = new Doc();
    doc.edit('structure', () => { const a = doc.addAtom(300, 300), b = doc.addAtom(330, 300); doc.addBond(a.id, b.id); });
    const notes: string[] = [];
    const out = unzipSync(await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' } as never] }, { async picture() { return null; }, svgToPng: boom, notes }));
    expect(notes).toEqual([PICTURE_STANDIN_NOTE]);
    expect(strFromU8(out['ppt/slides/slide1.xml'])).toContain('<p:pic>');
  });
  it('says nothing for a slide with no structure', async () => {
    const notes: string[] = [];
    await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc: new Doc(), notes: '' } as never] }, { async picture() { return null; }, svgToPng: boom, notes });
    expect(notes).toEqual([]);
  });
});

describe('DOCX writer ▸ a ChemDraw object with nothing in it asks for its picture once', () => {
  it('calls the converter once for an empty figure kept as a ChemDraw object', async () => {
    const empty = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [] };
    let calls = 0;
    await writeDocx(drawingDoc({ contents: empty, ole: 'ChemDraw.Document.6.0' }), { picture: async () => { calls++; return null as never; }, cdx: () => new Uint8Array([1, 2, 3]), chemdrawObjects: true } as never);
    expect(calls).toBe(1);
  });
});

describe('picture notes ▸ one wording for a gray box, and one for a picture left out', () => {
  it('says gray box, and that the chemistry is kept where it is', () => {
    expect(PICTURE_STANDIN_NOTE).toBe('A picture that could not be drawn was saved as a gray box; its chemistry is kept.');
    expect(PICTURE_STANDIN_FLAT_NOTE).toBe('A picture that could not be drawn was saved as a gray box.');
    expect(PICTURE_LOST_NOTE).toBe('A picture that could not be drawn was left out.');
    expect(pictureNote.PICTURE_LOST_NOTE).toBe(PICTURE_LOST_NOTE);
    expect(pictureNote.PICTURE_STANDIN_NOTE).toBe(PICTURE_STANDIN_NOTE);
    expect(pictureNote.PICTURE_STANDIN_FLAT_NOTE).toBe(PICTURE_STANDIN_FLAT_NOTE);
    expect([PICTURE_LOST_NOTE, PICTURE_STANDIN_NOTE, PICTURE_STANDIN_FLAT_NOTE, 'Something else.'].map(pictureNote.isPictureNote)).toEqual([true, true, true, false]);
  });
});

describe('picture stand-in ▸ size and bytes are safe', () => {
  it('keeps a finite box for coordinates near the largest number', async () => {
    const { placeholderBox } = await loadPlaceholder();
    const big = { atoms: [{ id: 1, x: -1.7e308, y: -1.7e308, el: 'C' }, { id: 2, x: 1.7e308, y: 1.7e308, el: 'C' }], bonds: [], captions: [], arrows: [], shapes: [] } as never;
    const b = placeholderBox(big)!;
    for (const v of [b.x1, b.y1, b.x2, b.y2]) expect(Number.isFinite(v)).toBe(true);
    expect(b.x2 - b.x1).toBeGreaterThan(0);
  });
  it('gives each caller its own copy of the picture bytes', async () => {
    const { placeholderPng } = await loadPlaceholder();
    const a = placeholderPng();
    a[0] = 0;
    expect(placeholderPng()[0]).toBe(0x89);
  });
});

describe('File ▸ AutoSave ▸ a later failure is told again after a save with none', () => {
  it('tells the note again when a later AutoSave fails after one that had nothing to say, and after a manual save', async () => {
    vi.spyOn(files, 'writeFile').mockImplementation(async () => {});
    vi.spyOn(files, 'stampOf').mockResolvedValue(null as never);
    const flashes: string[] = [];
    let fail = true;
    const hooks = {
      leave: () => {}, enter: () => {}, changed: () => {}, flash: (m: string) => { flashes.push(m); },
      pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
      measure: (t: string, s: number) => t.length * s * 0.5,
      sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
      documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async (_t: unknown, _n: string, notes?: string[]) => { if (fail) notes?.push(PICTURE_STANDIN_NOTE); return new Uint8Array([1]); } },
    } as unknown as WorkspaceHooks;
    const ws = new Workspace(new Doc(), hooks);
    const tab = ws.showDocument(newDocument(), 'Paper.docx');
    tab.ref = { kind: 'path', path: '/w/Paper.docx' } as never;
    const told = () => flashes.filter((m) => m.includes(PICTURE_STANDIN_NOTE)).length;
    await ws.save(tab, 'autosaved');
    await ws.save(tab, 'autosaved');
    expect(told()).toBe(1);
    // an AutoSave with nothing to say, then a failure again
    fail = false;
    await ws.save(tab, 'autosaved');
    fail = true;
    await ws.save(tab, 'autosaved');
    expect(told()).toBe(2);
    // a save by hand, then a failure on an AutoSave
    await ws.save(tab);
    await ws.save(tab, 'autosaved');
    expect(told()).toBeGreaterThanOrEqual(3);
    vi.restoreAllMocks();
  });
});

describe('XLSX writer ▸ a structure cell too small for a picture keeps its SMILES hidden', () => {
  const mol = ['ethanol', '  Chemweave', '', '  3  2  0  0  0  0  0  0  0  0999 V2000', '    0.0000    0.0000    0.0000 C   0  0', '    1.2990    0.7500    0.0000 C   0  0', '    2.5980    0.0000    0.0000 O   0  0', '  1  2  1  0', '  2  3  1  0', 'M  END'].join('\n');
  it('uses ;;; when the cell is narrower than the picture could be (no picture made on purpose), and no note', async () => {
    const wb = new Workbook();
    wb.edit('Structure', () => { wb.sheet.setStructure(1, 0, molblockContents(mol, ACS_1996)!); });
    let asked = 0;
    const notes: string[] = [];
    const out = unzipSync(await writeXlsx(wb, { box: () => ({ w: 60, h: 40 }), picture: async () => { asked++; return PNG; } } as never, { notes }));
    expect(asked).toBeGreaterThan(0);
    // (the cell A2 at a width of two pixels or less: set after, as the sheet holds it)
    const wb2 = new Workbook();
    wb2.edit('Structure', () => { wb2.sheet.setStructure(1, 0, molblockContents(mol, ACS_1996)!); wb2.sheet.setColWidth(0, 1); });
    const n2: string[] = [];
    let asked2 = 0;
    const out2 = unzipSync(await writeXlsx(wb2, { box: () => ({ w: 60, h: 40 }), picture: async () => { asked2++; return PNG; } } as never, { notes: n2 }));
    expect(asked2).toBe(0);
    expect(n2).toEqual([]);
    const styles = strFromU8(out2['xl/styles.xml']);
    expect(styles).toContain('formatCode=";;;"');
    expect(strFromU8(out2['xl/worksheets/sheet1.xml'])).toMatch(/<c r="A2" s="\d+"/);
    expect(strFromU8(out['xl/styles.xml'])).toContain('formatCode=";;;"');
  });
  it('marks a structure saved shown, so it is found anywhere in the sheet after it moves', async () => {
    const wb = new Workbook();
    wb.edit('Structure', () => { wb.sheet.setStructure(1, 0, molblockContents(mol, ACS_1996)!); });
    const out = unzipSync(await writeXlsx(wb, { box: () => ({ w: 60, h: 40 }), picture: boom } as never, { notes: [] }));
    const model = Object.entries(out).filter(([k]) => /^customXml\//.test(k)).map(([, v]) => strFromU8(v)).join('').replace(/&quot;/g, '"');
    expect(model).toContain('"shown":true');
  });
});

describe('bookmarks ▸ in a table inside a table cell, and in REF and PAGEREF fields', () => {
  const nested = (): DocText => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const inner: TableData = { cols: [72], rows: [[{ runs: [{ text: 'in', ...N }], paras: [{ marks: ['Deep'] }] }]], head: 0, lines: 'grid' } as never;
    const outer: TableData = { cols: [72], rows: [[{ runs: [{ ...N, obj: 2, text: '￼' }, { text: '\n' }] }]], head: 0, lines: 'grid' } as never;
    return { ...d, runs: [{ ...N, text: 'One\n' }, objectRun(1, N), { ...N, text: '\nThree' }], paras: [{}, {}, {}], objects: { 1: { kind: 'table', table: outer }, 2: { kind: 'table', table: inner } } };
  };
  it('finds a bookmark in a table that is in a cell, at the outer table\'s paragraph', () => {
    const t = nested();
    expect(bookmarkPara(t, 'Deep')).toBe(1);
    expect(bookmarksOf(t).map((b) => [b.name, b.para])).toEqual([['Deep', 1]]);
  });
  it('lets PAGEREF and REF find a bookmark on a cell\'s paragraph', async () => {
    const { fieldText } = await import('../src/document/fields');
    const t = nested();
    expect(fieldText({ kind: 'field', code: 'pageref', target: 'Deep' }, t, 2, (p) => `p${p}`)).toBe('p1');
    expect(fieldText({ kind: 'field', code: 'ref', target: 'Nope' }, t, 2)).toBe('Error! Bookmark not defined.');
  });
  it('looks at a contents link before the cells, so a link is no walk of the whole text', () => {
    const t = nested();
    let reads = 0;
    const counted = { ...t, runs: new Proxy(t.runs, { get(target, prop, recv) { if (prop === Symbol.iterator) reads++; return Reflect.get(target, prop, recv); } }) } as DocText;
    for (let i = 0; i < 50; i++) bookmarkPara(counted, 'Deep');
    expect(reads).toBeLessThanOrEqual(2);
  });
});

describe('ODT reader ▸ the page layout skips a paragraph in any drawing before the text', () => {
  it('skips a paragraph inside a leading draw:custom-shape', () => {
    const AUTO = layout('pm1', 612, 792, 72) + layout('pm2', 300, 400, 20);
    const MASTER = '<style:master-page style:name="Standard" style:page-layout-name="pm1"/><style:master-page style:name="Wide" style:page-layout-name="pm2"/>';
    const STYLES = '<style:style style:name="Boxed" style:family="paragraph" style:master-page-name="Wide"/>';
    const shape = '<draw:custom-shape draw:name="S" text:anchor-type="page"><text:p text:style-name="Boxed">In the shape</text:p></draw:custom-shape>';
    const { doc } = readOdt(odtWith(`${shape}<text:p>Real first paragraph</text:p>`, { auto: AUTO, master: MASTER }, STYLES));
    expect(doc.page).toMatchObject({ w: 612, h: 792, left: 72 });
  });
});

describe('Drop-down ▸ a blank entry is kept by the form window, and the shown choice is the saved one', () => {
  const field = (entries: string[], result: number) =>
    `<w:p><w:r><w:fldChar w:fldCharType="begin"><w:ffData><w:name w:val="D1"/><w:ddList><w:result w:val="${result}"/>${entries.map((e) => `<w:listEntry w:val="${e}"/>`).join('')}</w:ddList></w:ffData></w:fldChar></w:r>`
    + '<w:r><w:instrText xml:space="preserve"> FORMDROPDOWN </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t> </w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>';
  const formOf = (d: DocText) => Object.values(d.objects).find((x) => x.kind === 'form') as Extract<DocObject, { kind: 'form' }>;
  it('keeps a result outside the list as the first entry when saved, as it is shown', async () => {
    const first = (await readDocx(docxBody(field(['', 'Alpha'], 5)))).doc;
    const f = formOf(first);
    expect(formShown(f)).toBe(EMPTY_FORM);
    const back = formOf((await readDocx(await writeDocx(first, { picture: boom } as never))).doc);
    expect(formShown(back)).toBe(EMPTY_FORM);
    expect(back.value ?? '').toBe('');
  });
  it('the form window keeps blank lines as blank entries (not the blank lines at the end), and a chosen blank as a choice', async () => {
    HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
    HTMLDialogElement.prototype.close ??= function () { this.open = false; };
    const { DocFile } = await import('../src/document/doc-file');
    const { DocIndexUI } = await import('../src/ui/doc-index-ui');
    let made: DocObject | null = null;
    const file = new DocFile(newDocument());
    const ui = new DocIndexUI({ file: () => file, flash() {}, focus() {}, insertObject: (o) => { made = o; return 0; } });
    const adding = ui.insertFormField('drop');
    let dialog = document.querySelector<HTMLDialogElement>('dialog.ask')!;
    dialog.querySelector<HTMLTextAreaElement>('[data-field="items"] textarea')!.value = 'A\n\nB\n\n';
    dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    await adding;
    expect((made as unknown as Extract<DocObject, { kind: 'form' }>).items).toEqual(['A', '', 'B']);
    dialog.remove();
    // filling it in: a blank chosen stays a choice
    const d = newDocument();
    const form = { kind: 'form', type: 'drop', items: ['A', '', 'B'], value: 'A' } as Extract<DocObject, { kind: 'form' }>;
    const t: DocText = { ...d, runs: [{ ...runStyleOf(d.styles.Normal), obj: 1, text: '\uFFFC' }], paras: [{}], objects: { 1: form } };
    const f2 = new DocFile(t);
    const ui2 = new DocIndexUI({ file: () => f2, flash() {}, focus() {}, insertObject: () => 0 });
    const filling = ui2.fill(1);
    dialog = document.querySelector<HTMLDialogElement>('dialog.ask')!;
    const select = dialog.querySelector<HTMLSelectElement>('[data-field="value"] select')!;
    select.value = '';
    dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    await filling;
    const after = f2.t.objects[1] as Extract<DocObject, { kind: 'form' }>;
    expect(after.value).toBe('');
    expect(formShown(after)).toBe(EMPTY_FORM);
  });
});

describe('Review ▸ Compare ▸ a file named by its extension, and slide comparison notes', () => {
  it('gives a name to a file that is only an extension', async () => {
    const { documentStem } = await loadNames();
    expect(documentStem('.rtf')).toBe('Document');
    expect(documentStem('draft.rtf')).toBe('draft');
    expect(documentStem('.hidden')).toBe('.hidden');
  });
  it('words the slides choice in Title Case and tells what reading the file left out', () => {
    const src = fs.readFileSync('src/main.ts', 'utf8');
    expect(src).toContain("label: 'A PowerPoint File…'");
    expect(src).not.toContain("label: 'A PowerPoint file…'");
    expect(src).toContain('readNotes = read.warnings');
  });
});

describe('DOCX reader ▸ the note for shapes turned or flipped in a group says they were aligned upright', () => {
  it('says text boxes and shapes in this file were automatically aligned upright, also for a box of its own outline in a half-turned group', () => {
    const src = fs.readFileSync('src/io/docx-read.ts', 'utf8');
    expect(src).toContain("upright: 'Rotated or flipped text boxes and shapes in this file were automatically aligned upright.'");
  });
});
