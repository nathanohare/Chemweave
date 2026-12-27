// @vitest-environment jsdom
//
// Medium faults a sweep of the release found in Word, OpenDocument, RTF, PowerPoint and Excel files (coordinators #2570). One
// describe for each line of changes/2712-release-mediums.md that says Fixed, in its order. Every file is built in the test, none
// made by another program. The texts are made up: no chemistry values.

import { describe, it, expect } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { newDocument, runStyleOf, type DocObject, type DocText } from '../src/document/document';
import { resolveTable } from '../src/document/table-styles';
import { tocMark } from '../src/document/toc';
import { readOdt, writeOdt, zipFiles } from '../src/io/odt';
import { readRtf, writeRtf } from '../src/io/rtf';
import { writeDocx, type DocxDeps } from '../src/io/docx';
import { finishRunKept } from '../src/io/pptx-keep';
import { readPptx } from '../src/io/pptx-read';
import { Package, NS, REL } from '../src/io/ooxml';
import { formulaText } from '../src/io/xls';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { at, lift, type Block } from '../src/sheet/args';
import { MAX_COLS } from '../src/sheet/refs';
import { Workbook } from '../src/sheet/workbook';
import { revText } from '../src/document/revisions';
import { Doc } from '../src/model';
import type { ParaStyle, TableCell, TableData, TextRun } from '../src/model';

const N = runStyleOf(newDocument().styles.Normal), OBJ = '￼';
const doc = (runs: TextRun[], paras: ParaStyle[], objects: Record<number, DocObject> = {}, more: Partial<DocText> = {}): DocText => ({ ...newDocument(), runs, paras, objects, ...more });
const rtfText = async (t: DocText) => new TextDecoder('latin1').decode(await writeRtf(t));
const rtf = (s: string) => readRtf(Uint8Array.from(`{\\rtf1\\ansi ${s}}`, (c) => c.charCodeAt(0))).doc;
const cell = (text: string, more: Partial<TableCell> = {}): TableCell => ({ runs: [{ text }], ...more });
const tableOf = (t: DocText): TableData => { const o = Object.values(t.objects).find((x) => x.kind === 'table'); if (o?.kind !== 'table') throw new Error('no table'); return o.table; };
const docxDeps = { async picture() { return null; }, async svgToPng() { return new Uint8Array(); } } as unknown as DocxDeps;

const ODF = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"';
const odt = (auto: string, body: string) => readOdt(zipFiles([
  ['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false],
  ['content.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${ODF}><office:automatic-styles>${auto}</office:automatic-styles><office:body><office:text>${body}</office:text></office:body></office:document-content>`), true],
])).doc;
const cellStyle = (name: string, props: string) => `<style:style style:name="${name}" style:family="table-cell"><style:table-cell-properties ${props}/></style:style>`;

describe('the line between two joined cells that lie partly over each other in an OpenDocument table', () => {
  it('is kept', async () => {
    const red = { style: 'single' as const, w: 1, color: '#C00000' };
    // (the upper cell over columns 1 and 2, a line under all of it; the lower over 2 and 3, so only part of its top has one)
    const table: TableData = { cols: [60, 60, 60], head: 0, lines: 'none', rows: [[cell('upper', { span: 2, borders: { bottom: red } }), cell(''), cell('a')], [cell('b'), cell('lower', { span: 2 }), cell('')]] };
    const lines = (t: TableData) => resolveTable(t).h.map((row) => row.map((b) => (b && b.style !== 'none' ? b.color.toLowerCase() : '')));
    expect(lines(table)[1]).toEqual(['#c00000', '#c00000', '']);
    const back = readOdt(await writeOdt(doc([{ ...N, obj: 1, text: OBJ }], [{}], { 1: { kind: 'table', table } }))).doc;
    expect(lines(tableOf(back))[1]).toEqual(['#c00000', '#c00000', '']);
  });
});

// ODF 1.3 Part 3, 19.615 (table:default-cell-style-name) and 19.677 (table:number-columns-repeated)
describe('cells repeated over columns with looks of their own in an OpenDocument table', () => {
  it('each have their column\'s', () => {
    const t = tableOf(odt(cellStyle('red', 'fo:background-color="#ff0000"') + cellStyle('plain', ''), '<table:table><table:table-column table:default-cell-style-name="plain"/><table:table-column table:default-cell-style-name="red"/><table:table-column table:default-cell-style-name="plain"/>'
      + '<table:table-row><table:table-cell table:number-columns-repeated="3"><text:p>x</text:p></table:table-cell></table:table-row></table:table>'));
    expect(t.rows[0].map((c) => c.fill)).toEqual([undefined, '#ff0000', undefined]);
  });
});

describe('the margins of an OpenDocument table where one cell has its own', () => {
  it('are the ones most cells have', () => {
    const cells = (n: number, style = '') => `<table:table-cell${style && ` table:style-name="${style}"`}><text:p>x</text:p></table:table-cell>`.repeat(n);
    const t = tableOf(odt(cellStyle('wide', 'fo:padding="20pt"') + cellStyle('plain', 'fo:background-color="#eeeeee"'), `<table:table><table:table-column table:number-columns-repeated="3"/><table:table-row>${cells(1, 'wide')}${cells(2, 'plain')}</table:table-row></table:table>`));
    expect(t.pad).toBeUndefined();
    expect(t.rows[0].map((c) => c.pad?.top)).toEqual([20, undefined, undefined]);
  });
});

describe('text that kept damaged PowerPoint settings', () => {
  it('goes on without them', () => {
    for (const pfx of ['{bad', '3', 'null', '[1]']) expect(finishRunKept({ text: 'Entry', bold: true, pfx })).toEqual({ text: 'Entry', bold: true });
    expect(JSON.parse(finishRunKept({ text: 'Entry', pfx: '{}' }).pfx!)).toMatchObject({ c: null });
  });
});

// ECMA-376 Part 1, 19.3.1.36 (ph): a placeholder's place is its layout's; 19.2.1.34 (sldIdLst)
describe('a table in a placeholder in a group, on a slide the file lists twice', () => {
  it('is at the same place both times', () => {
    const E = 12700, H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', X = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;
    const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>', xf = (x: number, y: number, w: number, h: number) => `<a:off x="${x * E}" y="${y * E}"/><a:ext cx="${w * E}" cy="${h * E}"/>`;
    const ct = (t: string) => `application/vnd.openxmlformats-officedocument.${t}+xml`;
    const P = 'ppt/presentation.xml', M = 'ppt/slideMasters/slideMaster1.xml', L = 'ppt/slideLayouts/slideLayout1.xml', S = 'ppt/slides/slide1.xml', pkg = new Package();
    pkg.relate('', REL.officeDocument, P);
    const m = pkg.relate(P, REL.slideMaster, 'slideMasters/slideMaster1.xml'), s = pkg.relate(P, REL.slide, 'slides/slide1.xml');
    pkg.add(P, `${H}<p:presentation ${X}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="${m}"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="${s}"/><p:sldId id="257" r:id="${s}"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`, ct('presentationml.presentation.main'));
    const l = pkg.relate(M, REL.slideLayout, '../slideLayouts/slideLayout1.xml');
    pkg.add(M, `${H}<p:sldMaster ${X}><p:cSld><p:spTree>${GRP}<p:grpSpPr/></p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="${l}"/></p:sldLayoutIdLst></p:sldMaster>`, ct('presentationml.slideMaster'));
    pkg.relate(L, REL.slideMaster, '../slideMasters/slideMaster1.xml');
    pkg.add(L, `${H}<p:sldLayout ${X}><p:cSld name="Table"><p:spTree>${GRP}<p:grpSpPr/><p:sp><p:nvSpPr><p:cNvPr id="2" name="Table Placeholder"/><p:cNvSpPr/><p:nvPr><p:ph type="tbl" idx="13"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm>${xf(100, 80, 200, 40)}</a:xfrm></p:spPr></p:sp></p:spTree></p:cSld></p:sldLayout>`, ct('presentationml.slideLayout'));
    pkg.relate(S, REL.slideLayout, '../slideLayouts/slideLayout1.xml');
    const frame = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Table"/><p:cNvGraphicFramePr/><p:nvPr><p:ph type="tbl" idx="13"/></p:nvPr></p:nvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid><a:gridCol w="${200 * E}"/></a:tblGrid><a:tr h="${40 * E}"><a:tc><a:txBody><a:bodyPr/><a:p><a:r><a:t>Entry</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
    pkg.add(S, `${H}<p:sld ${X}><p:cSld><p:spTree>${GRP}<p:grpSpPr/><p:grpSp><p:nvGrpSpPr><p:cNvPr id="3" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm>${xf(50, 50, 400, 400)}<a:chOff x="0" y="0"/><a:chExt cx="${200 * E}" cy="${200 * E}"/></a:xfrm></p:grpSpPr>${frame}</p:grpSp></p:spTree></p:cSld></p:sld>`, ct('presentationml.slide'));
    const places = readPptx(pkg.build()).slides.map((x) => { const d = new Doc(); d.restoreContents(x.contents); return [...d.shapes.values()].filter((y) => y.table).map((y) => [y.x1, y.y1, y.x2].map(Math.round)); });
    expect(places).toHaveLength(2);
    expect(places[0]).toHaveLength(1);
    expect(places[1]).toEqual(places[0]);
  });
});

describe('a contents bookmark kept from a Word file, beside one that has its new name already', () => {
  it('gets a name of its own', async () => {
    const t = doc([{ ...N, text: 'Old\nOther\n' }, { ...N, obj: 1, text: OBJ }, { ...N, text: '\nIntroduction' }], [{ marks: [tocMark(3)] }, { marks: [`${tocMark(3)}_kept`] }, {}, { style: 'Heading1' }], { 1: { kind: 'toc', levels: 3 } });
    const xml = strFromU8(unzipSync(await writeDocx(t, docxDeps))['word/document.xml']);
    const names = [...xml.matchAll(/<w:bookmarkStart[^>]*w:name="(_Toc[^"]*)"/g)].map((m) => m[1]);
    expect(names).toHaveLength(3);
    expect(new Set(names).size).toBe(3);
  });
});

// Rich Text Format Specification 1.9.1, Section Formatting Properties: \sect ends the section and the paragraph
describe('a table\'s footnote deleted with Track Changes just before a section break in an RTF file', () => {
  it('has no empty paragraph after it', async () => {
    const rev = revText({ kind: 'del', author: 'Researcher', date: '2026-01-02T03:04:05Z' });
    const table: TableData = { cols: [80], head: 0, lines: 'grid', rows: [[cell('x')]], notes: [{ text: 'note' }] };
    const t = doc([{ ...N, text: 'A\n' }, { ...N, obj: 1, text: OBJ, rev }, { ...N, text: '\nB' }], [{}, {}, { section: { kind: 'nextPage' } }], { 1: { kind: 'table', table } });
    expect((await rtfText(t)).match(/\\sect\s/g)).toHaveLength(1);
    expect(await rtfText(t)).not.toMatch(/\\par\}?\s*\\sect\s/);
  });
});

describe('a page break and a column break before the same paragraph in an RTF file', () => {
  it('are written as the page break alone, as in a Word file', async () => {
    const page = { ...newDocument().page, cols: 2 }, table: TableData = { cols: [80], head: 0, lines: 'grid', rows: [[cell('x')]] };
    for (const t of [doc([{ ...N, text: 'A\nB' }], [{}, { pageBreak: true, colBreak: true }], {}, { page }), doc([{ ...N, text: 'A\n' }, { ...N, obj: 1, text: OBJ }], [{}, { pageBreak: true, colBreak: true }], { 1: { kind: 'table', table } }, { page })]) {
      const s = await rtfText(t);
      expect(s).toContain('\\pagebb');
      expect(s).not.toContain('\\column');
    }
  });
});

// Bookmarks: {\*\bkmkstart name}
describe('a bookmark after the last paragraph of an RTF footnote, text box or header', () => {
  it('is kept, on that paragraph', () => {
    const mark = '{\\*\\bkmkstart here}{\\*\\bkmkend here}';
    const note = rtf(`Text{\\footnote \\pard note\\par ${mark}}\\par`);
    expect(Object.values(note.objects).flatMap((o) => (o.kind === 'note' ? o.paras ?? [] : [])).flatMap((p) => p.marks ?? [])).toEqual(['here']);
    const box = rtf(`{\\shp{\\*\\shpinst\\shpleft0\\shptop0\\shpright2000\\shpbottom1000{\\sp{\\sn shapeType}{\\sv 202}}{\\shptxt \\pard boxed\\par ${mark}}}}Text\\par`);
    expect(Object.values(box.objects).flatMap((o) => (o.kind === 'textbox' ? o.paras ?? [] : [])).flatMap((p) => p.marks ?? [])).toEqual(['here']);
    expect(JSON.stringify(rtf(`{\\header \\pard top\\par ${mark}}Text\\par`))).toContain('"marks":["here"]');
  });
});

// ECMA-376 Part 1, 17.16.5.31 (INDEX): \l, what stands between two page numbers
describe('an index with its own separator between page numbers in an RTF file', () => {
  it('opens as an index that updates', () => {
    for (const [between, lines] of [['; ', 'aspirin, 1; 3'], [' and ', 'aspirin, 1 and 3 and 7']]) {
      const d = rtf(`\\pard Aspirin{\\v{\\xe aspirin}}\\par{\\field{\\*\\fldinst INDEX \\\\l "${between}"}{\\fldrslt \\pard ${lines}\\par}}\\pard End\\par`);
      expect(Object.values(d.objects).filter((o) => o.kind === 'index')).toMatchObject([{ between }]);
    }
    // (a line that lists what this document's entries do not stays as it was)
    expect(Object.values(rtf('\\pard Aspirin{\\v{\\xe aspirin}}\\par{\\field{\\*\\fldinst INDEX \\\\l "; "}{\\fldrslt \\pard other; 1; 3\\par}}\\pard End\\par').objects).filter((o) => o.kind === 'index')).toEqual([]);
  });
});

describe('an array wider than a sheet, worked out only where it is asked for', () => {
  it('has each cell\'s own value', () => {
    const wide = (n: number): Block => ({ block: [], h: 1_048_576, w: n, beyond: (i: number, j: number) => i * 1_000_000 + j } as unknown as Block);
    const b = lift([wide(MAX_COLS + 10)], ([v]) => v) as Block;
    expect([at(b, 0, MAX_COLS + 3), at(b, 1, 3)]).toEqual([MAX_COLS + 3, 1_000_003]);
  });
});

describe('a value kept from Excel, when saved, for a formula that reads a sheet\'s own name', () => {
  it('goes when a cell that a workbook name it uses reads there changes', async () => {
    const wb = new Workbook(['Data']), a = wb.sheet, b = wb.edit('t', () => wb.addSheet('Other'));
    // (NEWFN: a function this program does not have, so the value is the file's)
    wb.edit('t', () => { a.setInput(0, 0, '7'); b.setInput(0, 0, '1'); wb.setNames([{ name: 'G', formula: '=$A$1' }, { name: 'Loc', formula: '=G*2', sheet: a }]); b.setInput(0, 1, '=NEWFN(Data!Loc)'); });
    const plain = { async picture() { return null; } } as never, files = unzipSync(await writeXlsx(wb, plain)), part = 'xl/worksheets/sheet2.xml';
    const x = strFromU8(files[part]), now = x.replace(/(<c r="B1"[^>]*?) t="e"([^>]*>.*?<v>)[^<]*(<\/v>)/, '$1$215$3');
    expect(now).not.toBe(x);
    const open = async () => (await readXlsx(zipSync({ ...files, [part]: strToU8(now) }))).book;
    const saved = async (book: Workbook) => strFromU8(unzipSync(await writeXlsx(book, plain))[part]);
    const one = await open();
    expect(await saved(one)).toContain('<v>15</v>');
    one.edit('t', () => one.sheets[0].setInput(0, 0, '8'));
    expect(await saved(one)).not.toContain('<v>15</v>');
    const two = await open();
    two.edit('t', () => two.sheets[1].setInput(0, 0, '2'));
    expect(await saved(two)).toContain('<v>15</v>');
  });
});

// [MS-XLS] 2.5.198.28 and .111 (PtgArea, PtgAreaN): a name's relative parts are offsets from the cell using it
describe('a name for a block with one end that moves in an old Excel file', () => {
  it('is not taken for whole rows or columns', () => {
    const u16 = (v: number) => [v & 0xff, v >> 8], world = { sheetNames: ['Data'], xti: [{ first: 0, last: 0 }], names: [] } as never;
    const text = (r1: number, r2: number, c1: number, c2: number) => { const d = Uint8Array.from([0x3b, ...u16(0), ...u16(r1), ...u16(r2), ...u16(c1), ...u16(c2)]); return formulaText(d, 0, d.length, null, 0, world); };
    // (0x8000: the row moves; 0x4000: the column does)
    expect(text(4, 4, 0x4000, 0xff)).toBe('Data!A$5:$IV$5');
    expect(text(0, 65535, 0x8001, 2)).toBe('Data!$B1:$C$65536');
    expect(text(0, 65535, 1, 2)).toBe('Data!$B:$C');
  });
});
