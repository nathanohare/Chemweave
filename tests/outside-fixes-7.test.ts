// @vitest-environment jsdom
//
// Fixes found by a fourth look at the Word, RTF and PowerPoint work: one describe block for each item.
// Every file here is built in the test itself (simulated, not made by Word, LibreOffice, PowerPoint or any other program).
// Word's XML is ECMA-376 Part 1 (17.16.5 SEQ field and its \h switch; 17.3.2.41 w:vanish; 17.13.6 bookmarks; 17.13.5 tracked
// changes; 17.7.4 styles, w:rStyle and w:pStyle; 17.4 tables); RTF is the 1.9.1 spec (List Table; Bookmarks);
// PowerPoint's DrawingML is ECMA-376 Part 1, 20.1.7.5 (a:xfrm) and 19.3.1 (shapes, groups and placeholders).

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readRtf, writeRtf } from '../src/io/rtf';
import { readPptx } from '../src/io/pptx-read';
import { Package, NS, REL as PREL } from '../src/io/ooxml';
import { cdxmlToCdx } from '../src/io/cdx';
import { chemdrawObject, OLE_REL } from '../src/io/ole-object';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { Deck } from '../src/deck/deck';
import { Doc, type Shape } from '../src/model';
import { revText } from '../src/document/revisions';
import type { DocObject } from '../src/document/document';
import { COMPOUND, documentPlainText, fieldTexts, newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import { listInfo } from '../src/text/paragraphs';
import { tocEntries, tofEntries } from '../src/document/toc';
import type { ParaStyle, TableData, TextRun } from '../src/model';
import * as rt from '../src/richtext';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const deps: DocxDeps = { async picture() { return null as never; }, async svgToPng() { return PNG; } };
const rtfBytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const rtfText = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');
const partOf = (files: Record<string, Uint8Array>, name: string) => strFromU8(files[name]);
const rtfDoc = (body: string) => rtfBytes(`{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Arial;}}\\pard ${body}}`);
const seqs = (d: DocText) => Object.entries(d.objects).filter(([, o]) => o.kind === 'seq').map(([k, o]) => ({ id: Number(k), o: o as Extract<typeof o, { kind: 'seq' }> }));

/** A document of plain paragraphs, each with the paragraph settings given. */
function docOf(paras: { text: string; ps?: Partial<ParaStyle> }[]): DocText {
  const d = newDocument();
  const N = runStyleOf(d.styles.Normal);
  const runs: TextRun[] = paras.map((p, i) => ({ ...N, text: p.text + (i < paras.length - 1 ? '\n' : '') }));
  return { ...d, runs, paras: paras.map((p) => paraFromStyle(d.styles.Normal, p.ps ?? {})) };
}

const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
  + 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" '
  + 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
/** A Letter page with 1 in margins, the body given, and any further parts (with their relationships). */
function wordFile(body: string, extra: Record<string, string> = {}, rels = ''): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
    '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W_NS}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>`),
    ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, strToU8(v)])),
  });
}
/** A caption number's field: its code and its result, each shown or in w:vanish. */
const seqField = (code: string, result: string, shown: { code?: boolean; result?: boolean } = {}) => {
  const rp = (hidden: boolean | undefined) => (hidden ? '<w:rPr><w:vanish/></w:rPr>' : '');
  const c = rp(!shown.code), r = rp(!shown.result);
  return `<w:r>${c}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${c}<w:instrText xml:space="preserve"> ${code} </w:instrText></w:r><w:r>${c}<w:fldChar w:fldCharType="separate"/></w:r>`
    + `<w:r>${r}<w:t>${result}</w:t></w:r><w:r>${c}<w:fldChar w:fldCharType="end"/></w:r>`;
};
const visibleFigure = (n: number) => `<w:p><w:r><w:t xml:space="preserve">Figure </w:t></w:r>${seqField('SEQ Figure \\* ARABIC', String(n), { code: true, result: true })}<w:r><w:t>. Shown</w:t></w:r></w:p>`;

/** The table of a drawing in a document, as read back. */
const tableOf = (d: DocText): TableData | undefined => {
  const o = Object.values(d.objects).find((x) => x.kind === 'drawing');
  return o?.kind === 'drawing' ? o.contents.shapes.find((x) => x.kind === 'table')?.table : undefined;
};
/** A Word file holding a drawn table, written here (rows given), and the document it was written from. */
async function tableFile(table: TableData): Promise<Record<string, Uint8Array>> {
  const d = newDocument();
  const N = runStyleOf(d.styles.Normal);
  const contents = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 1, kind: 'table' as const, x1: 0, y1: 0, x2: 100, y2: 40, table }] };
  const t: DocText = { ...d, objects: { 1: { kind: 'drawing', contents } }, runs: [objectRun(1, N), { ...N, text: '\n' }], paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, {})] };
  return unzipSync(await writeDocx(t, deps));
}


/** What a Word table's first run, in the cell given, is: its look as read back. */
const cellRuns = (t: TableData | undefined, c: number) => t?.rows[0][c].runs ?? [];
const ins = revText({ kind: 'ins', author: 'Researcher', date: '2026-01-01T00:00:00Z' });
/** The run of a cell with the text given in a written table's markup. */
const runOfText = (xml: string, text: string) => {
  const at = xml.indexOf(`>${text}</w:t></w:r>`);
  if (at < 0) throw new Error(`no run with the text ${text}`);
  return xml.slice(xml.lastIndexOf('<w:r>', at), xml.indexOf('</w:r>', at) + '</w:r>'.length);
};
const acceptInserts = (xml: string) => xml.replace(/<w:ins [^>]*>/g, '').replace(/<\/w:ins>/g, '');

const EMU = 12700;
const BOX_NOTE = 'Some slide items had a position or size that could not be read, so a default was used.';
const popts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
/** A deck of one blank slide made here, and its files. */
async function madeDeck(add: (d: Doc) => void): Promise<Record<string, Uint8Array>> {
  const host = new Doc();
  const deck = Deck.blank(host);
  deck.attach();
  deck.addSlide('blank');
  host.edit('make', () => add(host));
  const data: DeckData = { size: deck.size, master: deck.master, slides: deck.slides.map((s, i) => ({ id: i + 1, layout: s.layout, doc: deck.docOf(i), notes: s.notes })) };
  return unzipSync(await writePptx(data, popts));
}














/**
 * A one-slide deck as PowerPoint saves one (no tags of ours), with `body` in the slide's shape tree; `parts` adds the slide's
 * other parts, and their relationship ids are handed to `body`.
 */
function pptDeck(body: (rids: string[]) => string, parts: { path: string; rel: string; bytes: Uint8Array }[] = [], layoutTree = '', masterTree = '', layoutType = 'blank'): Uint8Array {
  const X = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}"`;
  const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const GRP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
  const ct = (t: string) => `application/vnd.openxmlformats-officedocument.${t}+xml`;
  const S = 'ppt/slides/slide1.xml';
  const pkg = new Package();
  pkg.defaultType('png', 'image/png');
  pkg.defaultType('bin', 'application/vnd.openxmlformats-officedocument.oleObject');
  pkg.relate('', PREL.officeDocument, 'ppt/presentation.xml');
  const P = 'ppt/presentation.xml';
  const mRel = pkg.relate(P, PREL.slideMaster, 'slideMasters/slideMaster1.xml');
  const sRel = pkg.relate(P, PREL.slide, 'slides/slide1.xml');
  pkg.add(P, `${H}<p:presentation ${X}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="${mRel}"/></p:sldMasterIdLst><p:sldIdLst><p:sldId id="256" r:id="${sRel}"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`, ct('presentationml.presentation.main'));
  const M = 'ppt/slideMasters/slideMaster1.xml';
  pkg.relate(M, PREL.theme, '../theme/theme1.xml');
  pkg.add('ppt/theme/theme1.xml', `${H}<a:theme xmlns:a="${NS.a}" name="Office Theme"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2></a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Calibri Light"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"/></a:themeElements></a:theme>`, ct('theme'));
  const lRel = pkg.relate(M, PREL.slideLayout, '../slideLayouts/slideLayout1.xml');
  pkg.add(M, `${H}<p:sldMaster ${X}><p:cSld><p:spTree>${GRP}${masterTree}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>`
    + `<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="${lRel}"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`, ct('presentationml.slideMaster'));
  const L = 'ppt/slideLayouts/slideLayout1.xml';
  pkg.relate(L, PREL.slideMaster, '../slideMasters/slideMaster1.xml');
  pkg.add(L, `${H}<p:sldLayout ${X} type="${layoutType}" preserve="1"><p:cSld name="Blank"><p:spTree>${GRP}${layoutTree}</p:spTree></p:cSld></p:sldLayout>`, ct('presentationml.slideLayout'));
  pkg.relate(S, PREL.slideLayout, '../slideLayouts/slideLayout1.xml');
  const rids = parts.map((p) => { pkg.add(p.path, p.bytes); return pkg.relate(S, p.rel, '../' + p.path.slice('ppt/'.length)); });
  pkg.add(S, `${H}<p:sld ${X}><p:cSld><p:spTree>${GRP}${body(rids)}</p:spTree></p:cSld></p:sld>`, ct('presentationml.slide'));
  return pkg.build();
}
const xf = (x: number, y: number, w: number, h: number) => `<a:xfrm><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/></a:xfrm>`;





describe('DOCX reader ▸ cells of a drawn Word table that Word left alone keep their text size when another cell changed size', () => {
  it('the untouched cell stays at the size it had, not Word\'s most common size', async () => {
    const table: TableData = { cols: [60, 40], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'A long first cell', rev: ins }] }, { runs: [{ text: 'B' }] }]] };
    const files = await tableFile(table);
    const xml = partOf(files, 'word/document.xml');
    // (Word accepted the insertion and the first cell's text, most of the table's text, was made 14 pt)
    const first = runOfText(xml, 'A long first cell');
    files['word/document.xml'] = strToU8(acceptInserts(xml).replace(first, first.replace('<w:sz w:val="20"/><w:szCs w:val="20"/>', '<w:sz w:val="28"/><w:szCs w:val="28"/>')));
    const back = tableOf((await readDocx(zipSync(files))).doc);
    expect(back).toBeDefined();
    // (the size a run shows: its own, or the table's)
    const sizeOf = (c: number) => cellRuns(back, c).map((r) => r.size ?? back!.size);
    expect(sizeOf(0)).toEqual([14]);
    expect(sizeOf(1)).toEqual([10]);
  });
  it('the table\'s title and notes keep their size too, the notes at their share of it', async () => {
    const table: TableData = { cols: [60, 40], head: 0, lines: 'grid', title: [{ text: 'Table title' }], notes: [{ text: 'A note' }],
      rows: [[{ runs: [{ text: 'A long first cell', rev: ins }] }, { runs: [{ text: 'B' }] }]] };
    const files = await tableFile(table);
    const xml = partOf(files, 'word/document.xml');
    const first = runOfText(xml, 'A long first cell');
    files['word/document.xml'] = strToU8(acceptInserts(xml).replace(first, first.replace('<w:sz w:val="20"/><w:szCs w:val="20"/>', '<w:sz w:val="28"/><w:szCs w:val="28"/>')));
    const back = tableOf((await readDocx(zipSync(files))).doc);
    expect(back?.size).toBe(14);
    expect(back?.title?.map((r) => r.size ?? back.size)).toEqual([10]);
    expect(back?.notes?.map((r) => r.size ?? back.size)).toEqual([8]);
  });
});

describe('RTF writer ▸ a list split twice at deeper levels still carries on the middle list', () => {
  const markers = async (paras: { text: string; ps: Partial<ParaStyle> }[]) => listInfo((await readRtf(await writeRtf(docOf(paras)))).doc.paras).map((x) => x.marker);
  it('1., bullet, a., bullet, other bullet, b. reads back with b.', async () => {
    expect(await markers([
      { text: 'One', ps: { list: 'number' } },
      { text: 'Dot', ps: { list: 'bullet', level: 1, bullet: '•' } },
      { text: 'Aye', ps: { list: 'number', level: 1 } },
      { text: 'Deep', ps: { list: 'bullet', level: 2, bullet: '•' } },
      { text: 'Star', ps: { list: 'bullet', level: 2, bullet: '★' } },
      { text: 'Bee', ps: { list: 'number', level: 1 } },
    ])).toEqual(['1.', '•', 'a.', '•', '★', 'b.']);
  });
  it('and the outer count goes on after the deeper items too', async () => {
    expect(await markers([
      { text: 'One', ps: { list: 'number' } },
      { text: 'Dot', ps: { list: 'bullet', level: 1, bullet: '•' } },
      { text: 'Aye', ps: { list: 'number', level: 1 } },
      { text: 'Deep', ps: { list: 'bullet', level: 2, bullet: '•' } },
      { text: 'Star', ps: { list: 'bullet', level: 2, bullet: '★' } },
      { text: 'Two', ps: { list: 'number' } },
    ])).toEqual(['1.', '•', 'a.', '•', '★', '2.']);
  });
});

describe('DOCX reader ▸ many bookmarks open around many caption numbers cost no work for each pair', () => {
  it('800 overlapping bookmarks round 800 captions are read with work in step with their number, not its square', async () => {
    const N = 800;
    const starts = Array.from({ length: N }, (_, i) => `<w:bookmarkStart w:id="${i}" w:name="B${i}"/>`).join('');
    const caps = Array.from({ length: N }, () => `<w:r><w:t xml:space="preserve">F </w:t></w:r>${seqField('SEQ Figure \\* ARABIC', '1', { code: true, result: true })}`).join('');
    const ends = Array.from({ length: N }, (_, i) => `<w:bookmarkEnd w:id="${i}"/>`).join('');
    const bytes = wordFile(`<w:p>${starts}${caps}${ends}</w:p><w:p>${seqField('REF B7 \\h', 'F 1', { code: true, result: true })}</w:p>`);
    // (the lookups and additions the reading makes on maps and sets, counted: about 45 for each caption, where a pass over the open bookmarks for each
    // caption makes N more for each; it stops at a hundred for each, so a version that does the work N x N cannot go on for long)
    const limit = 100 * N;
    let calls = 0;
    const tick = () => { if (++calls > limit) throw new Error('far more work than the number of captions'); };
    const { has: mHas, get: mGet, set: mSet } = Map.prototype;
    const { has: sHas, add: sAdd } = Set.prototype;
    Map.prototype.has = function (this: Map<unknown, unknown>, k: unknown) { tick(); return mHas.call(this, k); };
    Map.prototype.get = function (this: Map<unknown, unknown>, k: unknown) { tick(); return mGet.call(this, k); };
    Map.prototype.set = function (this: Map<unknown, unknown>, k: unknown, v: unknown) { tick(); return mSet.call(this, k, v); };
    Set.prototype.has = function (this: Set<unknown>, k: unknown) { tick(); return sHas.call(this, k); };
    Set.prototype.add = function (this: Set<unknown>, k: unknown) { tick(); return sAdd.call(this, k); };
    let doc: DocText | undefined;
    let failed: unknown;
    try { doc = (await readDocx(bytes)).doc; } catch (e) { failed = e; } finally {
      Map.prototype.has = mHas; Map.prototype.get = mGet; Map.prototype.set = mSet; Set.prototype.has = sHas; Set.prototype.add = sAdd;
    }
    expect(failed).toBeUndefined();
    expect(calls).toBeLessThanOrEqual(limit);
    expect(seqs(doc!)).toHaveLength(N);
    // (a bookmark ending right after a caption number it was open for is that number's: the last one here)
    const ref = Object.values(doc!.objects).find((o) => o.kind === 'ref');
    expect(ref?.kind === 'ref' && ref.target).toBe(seqs(doc!)[N - 1].id);
  }, 30_000);
});

describe('Document ▸ a reference to a hidden caption number has no invisible character in its text', () => {
  const doc = (objects: DocText['objects']): DocText => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    return { ...d, runs: [{ ...n, text: 'Figure ' }, objectRun(1, n), { ...n, text: '\nSee ' }, objectRun(2, n)], paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, {})], objects };
  };
  it('shows "Figure", not "Figure" and a zero width space', () => {
    const t = doc({ 1: { kind: 'seq', name: 'Figure', hidden: true, text: '1' }, 2: { kind: 'ref', target: 1 } });
    const shown = fieldTexts(t);
    expect(shown.get(2)).toBe('Figure');
    expect(shown.get(2)).not.toContain('\u200b');
    // (and a plain copy of the whole document has none)
    expect(documentPlainText(t)).not.toContain('\u200b');
  });
  it('a reference to a hidden compound number shows nothing, not the zero width space', () => {
    const t = doc({ 1: { kind: 'seq', name: COMPOUND, hidden: true, text: '3' }, 2: { kind: 'ref', target: 1 } });
    expect(fieldTexts(t).get(2)).toBe('');
    expect(documentPlainText(t)).not.toContain('\u200b');
  });
});

describe('PowerPoint reader ▸ a group missing its place or its size flips and turns about where its children were placed', () => {
  const group = '<a:xfrm><a:off x="1270000" y="1270000"/><a:ext cx="3810000" cy="1270000"/><a:chOff x="1270000" y="1270000"/><a:chExt cx="3810000" cy="1270000"/></a:xfrm>';
  const made = () => madeDeck((host) => {
    host.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 200, y2: 160, grp: 5 } as Omit<Shape, 'id'>);
    host.addShape({ kind: 'oval', x1: 300, y1: 120, x2: 400, y2: 200, grp: 5 } as Omit<Shape, 'id'>);
  });
  const read = (files: Record<string, Uint8Array>, g: string) => {
    const xml = partOf(files, 'ppt/slides/slide2.xml');
    expect(xml).toContain(group);
    const got = readPptx(zipSync({ ...files, 'ppt/slides/slide2.xml': strToU8(xml.replace(group, g)) }));
    return { shapes: got.slides[1].contents.shapes.map((x) => [x.kind, Math.round(x.x1), Math.round(x.x2)]), warnings: got.warnings };
  };
  const flipped = (inner: string) => `<a:xfrm flipH="1">${inner}</a:xfrm>`;
  it('an off missing, where the children\'s place is the group\'s own', async () => {
    const files = await made();
    const whole = read(files, flipped('<a:off x="1270000" y="1270000"/><a:ext cx="3810000" cy="1270000"/><a:chOff x="1270000" y="1270000"/><a:chExt cx="3810000" cy="1270000"/>'));
    const bad = read(files, flipped('<a:ext cx="3810000" cy="1270000"/><a:chOff x="1270000" y="1270000"/><a:chExt cx="3810000" cy="1270000"/>'));
    expect(bad.shapes).toEqual(whole.shapes);
    expect(bad.warnings).toContain(BOX_NOTE);
  });
  it('an ext missing, in a group whose children are placed elsewhere than the group', async () => {
    const files = await made();
    const whole = read(files, flipped('<a:off x="2540000" y="1270000"/><a:ext cx="3810000" cy="1270000"/><a:chOff x="1270000" y="1270000"/><a:chExt cx="3810000" cy="1270000"/>'));
    const bad = read(files, flipped('<a:off x="2540000" y="1270000"/><a:chOff x="1270000" y="1270000"/><a:chExt cx="3810000" cy="1270000"/>'));
    expect(bad.shapes).toEqual(whole.shapes);
    expect(bad.warnings).toContain(BOX_NOTE);
    expect(whole.warnings).not.toContain(BOX_NOTE);
  });
  const WHOLE = '<a:off x="1270000" y="1270000"/><a:ext cx="3810000" cy="1270000"/><a:chOff x="1270000" y="1270000"/><a:chExt cx="3810000" cy="1270000"/>';
  it('an off and a children\'s place with no size at all: they flip about their own middle, not about a point', async () => {
    const files = await made();
    const whole = read(files, flipped(WHOLE));
    const bad = read(files, flipped('<a:off x="1270000" y="1270000"/><a:chOff x="1270000" y="1270000"/>'));
    expect(bad.shapes).toEqual(whole.shapes);
    expect(bad.warnings).toContain(BOX_NOTE);
  });
  it('a size and a children\'s size with no place at all: they flip about their own middle too', async () => {
    const files = await made();
    const whole = read(files, flipped(WHOLE));
    const bad = read(files, flipped('<a:ext cx="3810000" cy="1270000"/><a:chExt cx="3810000" cy="1270000"/>'));
    expect(bad.shapes).toEqual(whole.shapes);
    expect(bad.warnings).toContain(BOX_NOTE);
  });
  it('a children\'s place with one of its two values missing falls to the group\'s own value, not to 0', async () => {
    const files = await made();
    const whole = read(files, flipped(WHOLE));
    // (no x on the children's place: the group's x is it)
    const bad = read(files, flipped('<a:off x="1270000" y="1270000"/><a:ext cx="3810000" cy="1270000"/><a:chOff y="1270000"/><a:chExt cx="3810000" cy="1270000"/>'));
    expect(bad.shapes).toEqual(whole.shapes);
  });
});

describe('PowerPoint reader ▸ a ChemDraw object or an equation with one coordinate that cannot be read stays editable, with a note', () => {
  const PROPANE = cdxmlToCdx('<?xml version="1.0"?><CDXML BoundingBox="0 0 30 10"><page><fragment><n id="1" p="100 100"/><n id="2" p="112.5 92.8"/><n id="3" p="125 100"/><b B="1" E="2"/><b B="2" E="3"/></fragment></page></CDXML>');
  it('a ChemDraw object whose width is no length is still its structure', () => {
    const frame = (ole: string, pic: string) => `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Object 3"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>`
      + `<p:xfrm><a:off x="${300 * EMU}" y="${200 * EMU}"/><a:ext cx="wide" cy="${60 * EMU}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/presentationml/2006/ole">`
      + `<p:oleObj name="Object" r:id="${ole}" imgW="${120 * EMU}" imgH="${60 * EMU}" progId="ChemDraw.Document.6.0"><p:embed/>`
      + `<p:pic><p:nvPicPr><p:cNvPr id="0" name=""/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${pic}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>`
      + `<p:spPr>${xf(300, 200, 120, 60)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:oleObj></a:graphicData></a:graphic></p:graphicFrame>`;
    const got = readPptx(pptDeck(([ole, pic]) => frame(ole, pic), [
      { path: 'ppt/embeddings/oleObject1.bin', rel: OLE_REL, bytes: chemdrawObject(PROPANE, 'ChemDraw.Document.6.0') },
      { path: 'ppt/media/image1.png', rel: PREL.image, bytes: PNG },
    ]));
    expect(got.slides[0].contents.atoms.length).toBe(3);
    expect(got.warnings).toContain(BOX_NOTE);
  });
  it('an equation in a text box whose height is no length is still an equation', () => {
    const eq = '<a14:m xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:oMathPara><m:oMath><m:r><a:rPr lang="en-US" sz="1800"/><m:t>x</m:t></m:r></m:oMath></m:oMathPara></a14:m>';
    const sp = `<p:sp><p:nvSpPr><p:cNvPr id="4" name="TextBox 3"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${100 * EMU}" y="${100 * EMU}"/><a:ext cx="${200 * EMU}" cy="tall"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>`
      + `<p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p>${eq}</a:p></p:txBody></p:sp>`;
    const got = readPptx(pptDeck(() => sp));
    expect([...got.slides[0].contents.shapes.values()].some((x) => x.math)).toBe(true);
    expect(got.warnings).toContain(BOX_NOTE);
  });
});

describe('DOCX reader ▸ a character style set in one cell is kept when another cell of the table has a tracked change', () => {
  it('the untouched-looking cell with a new character style comes in with it', async () => {
    const table: TableData = { cols: [60, 40], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'A', rev: ins }] }, { runs: [{ text: 'B' }] }]] };
    const files = await tableFile(table);
    const xml = partOf(files, 'word/document.xml');
    const run = runOfText(xml, 'B');
    // (in Word the second cell's text was given a character style, italic, and the first cell's insertion was accepted)
    files['word/document.xml'] = strToU8(acceptInserts(xml).replace(run, run.replace('<w:rPr>', '<w:rPr><w:rStyle w:val="Emph"/>')));
    files['word/styles.xml'] = strToU8(partOf(files, 'word/styles.xml').replace('</w:styles>', '<w:style w:type="character" w:styleId="Emph"><w:name w:val="Emph"/><w:rPr><w:i/></w:rPr></w:style></w:styles>'));
    const back = tableOf((await readDocx(zipSync(files))).doc);
    expect(cellRuns(back, 1).map((r) => !!r.italic)).toEqual([true]);
  });
  it('a paragraph style set in one cell is kept the same way', async () => {
    const table: TableData = { cols: [60, 40], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'A', rev: ins }] }, { runs: [{ text: 'B' }] }]] };
    const files = await tableFile(table);
    const xml = partOf(files, 'word/document.xml');
    const run = runOfText(xml, 'B');
    // (the run's own paragraph, with the style named in its properties: the cell's last paragraph)
    const para = /<w:p><w:pPr>(?:(?!<\/w:p>)[\s\S])*?<\/w:pPr>(?:(?!<\/w:p>)[\s\S])*?B<\/w:t><\/w:r><\/w:p>/.exec(xml)![0];
    expect(para).toContain(run);
    files['word/document.xml'] = strToU8(acceptInserts(xml).replace(para, para.replace('<w:pPr>', '<w:pPr><w:pStyle w:val="Heading1"/>')));
    const { doc } = await readDocx(zipSync(files));
    const back = tableOf(doc);
    // (Heading 1 is bold in the styles written here)
    expect(cellRuns(back, 1).map((r) => !!r.bold)).toEqual([true]);
  });
  it('a table saved before styles were counted, with a formula in a cell, still has its untouched cell kept', async () => {
    const { wordTableScan, fragment } = await import('../src/io/native-print');
    const table: TableData = { cols: [60, 40], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'CH4', formula: true, smallCaps: true }] }, { runs: [{ text: 'B', rev: ins }] }]] };
    const files = await tableFile(table);
    const xml = partOf(files, 'word/document.xml');
    // (the formula's runs are in this program's own character style, which Word shows as it is)
    expect(xml).toContain('<w:rStyle w:val="ChemFormula"/>');
    // (the print as the build before this one stored it: the same table, with no style told in it)
    const tbl = /<w:tbl>[\s\S]*<\/w:tbl>/.exec(xml)![0];
    const old = wordTableScan(fragment(tbl.split('<w:rStyle w:val="ChemFormula"/>').join('')), true, () => undefined);
    const item = new DOMParser().parseFromString(partOf(files, 'customXml/item1.xml'), 'application/xml').documentElement;
    const model = JSON.parse(item.textContent!);
    for (const t of Object.values(model.tables) as { pr: string; cp: string[][] }[]) { t.pr = old.print; t.cp = old.cells; }
    files['customXml/item1.xml'] = strToU8(partOf(files, 'customXml/item1.xml').replace(/>[^<]*<\/chemIllustrator>/, `>${JSON.stringify(model).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</chemIllustrator>`));
    // (Word accepted the other cell's insertion and changed nothing else)
    files['word/document.xml'] = strToU8(acceptInserts(xml));
    const back = tableOf((await readDocx(zipSync(files))).doc);
    expect(cellRuns(back, 0).length).toBeGreaterThan(0);
    expect(cellRuns(back, 0).every((r) => !!r.smallCaps)).toBe(true);
  });
});

describe('DOCX reader ▸ a caption number hidden while Word tracked its change is hidden, with the number it shows now', () => {
  const del = '<w:del w:id="1" w:author="Researcher" w:date="2026-01-01T00:00:00Z"><w:r><w:rPr><w:vanish/></w:rPr><w:delText>1</w:delText></w:r></w:del>';
  const add = '<w:ins w:id="2" w:author="Researcher" w:date="2026-01-01T00:00:00Z"><w:r><w:rPr><w:vanish/></w:rPr><w:t>2</w:t></w:r></w:ins>';
  const field = (result: string) => '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> SEQ Figure \\* ARABIC </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>'
    + `${result}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;
  it('a deleted 1 and an inserted 2, both hidden: the number is 2', async () => {
    const { doc } = await readDocx(wordFile(`<w:p>${field(del + add)}</w:p>${visibleFigure(3)}`));
    const [hidden, shown] = seqs(doc);
    expect(hidden.o.hidden).toBe(true);
    expect(hidden.o.text).toBe('2');
    // (the hidden number counted as 1, whatever it cached)
    expect(fieldTexts(doc).get(shown.id)).toBe('2');
  });
  it('a result with a shown part is not hidden whole', async () => {
    const { doc } = await readDocx(wordFile(`<w:p>${field('<w:r><w:rPr><w:vanish/></w:rPr><w:t>7</w:t></w:r><w:r><w:t>8</w:t></w:r>')}</w:p>`));
    expect(seqs(doc)[0].o.hidden).not.toBe(true);
  });
  // (a number in Roman numerals is kept as Word had it, with its text)
  const roman = (result: string) => field(result).replace('SEQ Figure \\* ARABIC', 'SEQ Figure \\* ROMAN');
  const hid = (t: string) => `<w:r><w:rPr><w:vanish/></w:rPr><w:t>${t}</w:t></w:r>`;
  const shownRun = (t: string) => `<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`;
  it('a result with a hidden I and a shown II is II (what Word shows), not III, and not hidden', async () => {
    const { doc } = await readDocx(wordFile(`<w:p>${roman(hid('I') + shownRun('II'))}</w:p>`));
    const o = seqs(doc)[0].o;
    expect(o.hidden).not.toBe(true);
    expect(o.text).toBe('II');
  });
  it('a hidden 1 with only a space shown beside it stays hidden, with its number', async () => {
    const { doc } = await readDocx(wordFile(`<w:p>${field(hid('1') + shownRun(' '))}</w:p>`));
    const o = seqs(doc)[0].o;
    expect(o.hidden).toBe(true);
    expect(o.text).toBe('1');
  });
  it('a result of nothing but deleted text is an empty one: hidden when the field itself is hidden text, and not when it is not', async () => {
    const gone = '<w:del w:id="7" w:author="Researcher" w:date="2026-01-01T00:00:00Z"><w:r><w:rPr><w:vanish/></w:rPr><w:delText>1</w:delText></w:r></w:del>';
    const seen = await readDocx(wordFile(`<w:p>${field(gone)}</w:p>`));
    expect(seqs(seen.doc)[0].o.hidden).not.toBe(true);
    const v = '<w:rPr><w:vanish/></w:rPr>';
    const inVanish = `<w:r>${v}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${v}<w:instrText xml:space="preserve"> SEQ Figure \\* ARABIC </w:instrText></w:r><w:r>${v}<w:fldChar w:fldCharType="separate"/></w:r>${gone}<w:r>${v}<w:fldChar w:fldCharType="end"/></w:r>`;
    const hidden = await readDocx(wordFile(`<w:p>${inVanish}</w:p>`));
    expect(seqs(hidden.doc)[0].o.hidden).toBe(true);
  });
});

describe('PowerPoint reader ▸ a shape or picture with no a:xfrm at all is kept in a default place, with a note', () => {
  it('a filled rectangle with no a:xfrm', () => {
    const sp = '<p:sp><p:nvSpPr><p:cNvPr id="4" name="Rectangle 3"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></p:spPr></p:sp>';
    const got = readPptx(pptDeck(() => sp));
    expect(got.slides[0].contents.shapes.length).toBe(1);
    expect(got.warnings).toContain(BOX_NOTE);
  });
  it('a picture with no a:xfrm', () => {
    const pic = (rid: string) => `<p:pic><p:nvPicPr><p:cNvPr id="5" name="Picture 4"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
    const got = readPptx(pptDeck(([rid]) => pic(rid), [{ path: 'ppt/media/image1.png', rel: PREL.image, bytes: PNG }]));
    expect(got.slides[0].contents.shapes.filter((x) => x.kind === 'picture').length).toBe(1);
    expect(got.warnings).toContain(BOX_NOTE);
  });
  it('a table with no p:xfrm', () => {
    const cell = '<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>X</a:t></a:r></a:p></a:txBody><a:tcPr/></a:tc>';
    const frame = `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Table 3"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">`
      + `<a:tbl><a:tblPr/><a:tblGrid><a:gridCol w="${100 * EMU}"/></a:tblGrid><a:tr h="${20 * EMU}">${cell}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
    const got = readPptx(pptDeck(() => frame));
    expect(got.slides[0].contents.shapes.filter((x) => x.kind === 'table').length).toBe(1);
    expect(got.warnings).toContain(BOX_NOTE);
  });
  it('a line with no a:xfrm', () => {
    const cxn = '<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="4" name="Straight Connector 3"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr><a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></p:spPr></p:cxnSp>';
    const got = readPptx(pptDeck(() => cxn));
    const c = got.slides[0].contents;
    expect(c.arrows.length + c.shapes.length).toBe(1);
    expect(got.warnings).toContain(BOX_NOTE);
  });
  it('a shape with no a:xfrm in a group is placed in the group\'s own coordinates', () => {
    const grp = `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="9" name="Group 8"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="${200 * EMU}" y="${100 * EMU}"/><a:ext cx="${200 * EMU}" cy="${100 * EMU}"/>`
      + `<a:chOff x="0" y="0"/><a:chExt cx="${200 * EMU}" cy="${100 * EMU}"/></a:xfrm></p:grpSpPr>`
      + '<p:sp><p:nvSpPr><p:cNvPr id="4" name="Rectangle 3"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></p:spPr></p:sp></p:grpSp>';
    const got = readPptx(pptDeck(() => grp));
    const sh = got.slides[0].contents.shapes[0];
    // (the default place, the corner of the group's own space, is the group's corner on the slide)
    expect([Math.round(sh.x1), Math.round(sh.y1)]).toEqual([200, 100]);
    expect(got.warnings).toContain(BOX_NOTE);
  });
  it('a picture placeholder in a layout with no a:xfrm takes its place from the master, as a text one does', () => {
    const layoutPic = '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Picture Placeholder 1"/><p:cNvSpPr/><p:nvPr><p:ph type="pic" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp>';
    const masterBody = `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Text Placeholder 2"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr>${xf(96, 54, 480, 270)}</p:spPr></p:sp>`;
    const got = readPptx(pptDeck(() => '', [], layoutPic, masterBody, 'picTx'));
    const pics = got.master.layouts?.flatMap((l) => l.pics ?? []) ?? [];
    expect(pics).toHaveLength(1);
    // (96 pt of the slide's 960, and 54 of its 540)
    expect([pics[0].x, pics[0].y, pics[0].w, pics[0].h]).toEqual([0.1, 0.1, 0.5, 0.5]);
    expect(got.warnings).not.toContain(BOX_NOTE);
  });
});

describe('Table of Figures and Contents ▸ a line with nothing to see in it is not an entry', () => {
  const caption = (nothing: string): DocText => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    return { ...d, runs: [objectRun(1, n), { ...n, text: `${nothing}\nFigure ` }, objectRun(2, n), { ...n, text: '. Shown' }],
      paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, {})],
      objects: { 1: { kind: 'seq', name: 'Figure', hidden: true, text: '1' }, 2: { kind: 'seq', name: 'Figure' } } };
  };
  it('lists nothing for a line of zero width joiners round a space, and still lists a real caption', () => {
    expect(tofEntries(caption('\u200d \u200d'), 'Figure').map((e) => e.text)).toEqual(['Figure 2. Shown']);
  });
  it('nor for a word joiner, a soft hyphen, or a direction mark', () => {
    for (const c of ['\u2060', '\u00ad', '\u200e', '\u200f', ' \u2060\u00ad \u200e']) expect(tofEntries(caption(c), 'Figure').map((e) => e.text)).toEqual(['Figure 2. Shown']);
  });
  it('a heading of only such characters is not in the Contents either', () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: [{ ...n, text: '\u2060\u00ad\nReal heading' }], paras: [paraFromStyle(d.styles.Heading1, {}), paraFromStyle(d.styles.Heading1, {})] };
    expect(tocEntries(t).map((e) => e.text)).toEqual(['Real heading']);
  });
});

describe('DOCX reader ▸ a table of more than 1000 columns still tells which cells Word changed', () => {
  it('the cell far to the right that Word left alone keeps its look', async () => {
    const cols = 1010;
    const table: TableData = { cols: Array.from({ length: cols }, () => 1), head: 0, lines: 'grid',
      rows: [Array.from({ length: cols }, (_, i) => ({ runs: i === 0 ? [{ text: 'A', rev: ins }] : i === 1005 ? [{ text: 'Z', smallCaps: true }] : [] }))] };
    const files = await tableFile(table);
    files['word/document.xml'] = strToU8(acceptInserts(partOf(files, 'word/document.xml')));
    const back = tableOf((await readDocx(zipSync(files))).doc);
    expect(back?.cols.length).toBe(cols);
    expect(back?.rows[0][1005].runs.map((r) => !!r.smallCaps)).toEqual([true]);
  }, 30_000);
  it('a print stored with rows of 1000 columns, by the build that held no more, still compares the columns it has', async () => {
    const { wordCellPrints, wordChangedCells, fragment } = await import('../src/io/native-print');
    const cols = 1010;
    const table: TableData = { cols: Array.from({ length: cols }, () => 1), head: 0, lines: 'grid', rows: [Array.from({ length: cols }, () => ({ runs: [{ text: 'x' }] }))] };
    const xml = partOf(await tableFile(table), 'word/document.xml');
    const tbl = fragment(/<w:tbl>[\s\S]*<\/w:tbl>/.exec(xml)![0]);
    const now = wordCellPrints(tbl);
    const stored = now.map((r) => r.slice(0, 1000));
    const changed = wordChangedCells('i', stored, tbl);
    expect(changed).not.toBeNull();
    expect(changed![0]).toHaveLength(cols);
    // (the first 1000 are told apart as before; the ones past them are not told, so they count as Word's)
    expect(changed![0].slice(0, 1000).some(Boolean)).toBe(false);
    expect(changed![0].slice(1000).every(Boolean)).toBe(true);
    // (a cell changed among the first 1000 is still found)
    stored[0][5] = 'other';
    expect(wordChangedCells('i', stored, tbl)![0][5]).toBe(true);
  }, 30_000);
});

describe('PowerPoint reader ▸ a preset shape or a placeholder whose picture fill cannot be read says picture fills were left out', () => {
  const NOTE = 'Picture fills in shapes were left out.';
  const blip = '<a:blipFill><a:blip r:embed="rId99"/><a:stretch><a:fillRect/></a:stretch></a:blipFill>';
  it('a rectangle', () => {
    const sp = `<p:sp><p:nvSpPr><p:cNvPr id="4" name="Rectangle 3"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xf(100, 100, 100, 60)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${blip}<a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></p:spPr></p:sp>`;
    expect(readPptx(pptDeck(() => sp)).warnings).toContain(NOTE);
  });
  it('a placeholder with a picture fill', () => {
    const layoutPh = `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Content"/><p:cNvSpPr/><p:nvPr><p:ph idx="1"/></p:nvPr></p:nvSpPr><p:spPr>${xf(50, 50, 300, 200)}</p:spPr></p:sp>`;
    const sp = `<p:sp><p:nvSpPr><p:cNvPr id="4" name="Content 3"/><p:cNvSpPr/><p:nvPr><p:ph idx="1"/></p:nvPr></p:nvSpPr><p:spPr>${blip}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>Text</a:t></a:r></a:p></p:txBody></p:sp>`;
    const { warnings } = readPptx(pptDeck(() => sp, [], layoutPh));
    expect(warnings).toContain('Picture fills in placeholders were left out.');
    // (its place is its layout's: no note that a place could not be read)
    expect(warnings).not.toContain(BOX_NOTE);
  });
});

describe('RTF writer ▸ a caption bookmark of the fallback name, read back from a saved file, is written around the caption only', () => {
  const words = (rtf: string) => rtf.replace(/\{\\\*\\fldinst\{[^}]*\}\}/g, '').replace(/\{\\\*\\bkmk(?:start|end) [^}]*\}/g, '').replace(/\\[a-z]+-?\d* ?/g, '').replace(/[{}]/g, '');
  const held = (out: string, name: string) => {
    const start = out.indexOf(`{\\*\\bkmkstart ${name}}`), end = out.indexOf(`{\\*\\bkmkend ${name}}`);
    return start >= 0 && end > start ? words(out.slice(start, end)).trim() : null;
  };
  it('a reference to a caption whose paragraph holds that name from an earlier save gets a bookmark round the caption, not the paragraph', async () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    // (the caption's paragraph has the fallback name an earlier save gave its reference's bookmark, which reading the file back keeps as a bookmark of the paragraph;
    // a link goes to the usual name, so the fallback is the name the reference takes now)
    const t: DocText = { ...d, runs: [{ ...n, text: 'See ' }, objectRun(3, n), { ...n, link: '#_Ref100000001', text: ' or go' }, { ...n, text: '\nFigure ' }, objectRun(1, n), { ...n, text: '. Mine' }],
      paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, { marks: ['_Ref1100000001'] })],
      objects: { 1: { kind: 'seq', name: 'Figure' }, 3: { kind: 'ref', target: 1 } } };
    const out = rtfText(await writeRtf(t));
    const name = /REF (_Ref\w+) /.exec(out)![1];
    expect(name).toBe('_Ref1100000001');
    expect(held(out, name)).toBe('Figure 1');
  });
  it('and a caption number past 99999 has its fallback name known just as well', async () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    // (the number 100001: its usual name is _Ref100100001, and a fallback has a count before that)
    const id = 100001;
    const t: DocText = { ...d, runs: [{ ...n, text: 'See ' }, objectRun(3, n), { ...n, link: `#_Ref${100000000 + id}`, text: ' or go' }, { ...n, text: '\nFigure ' }, objectRun(id, n), { ...n, text: '. Mine' }],
      paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, { marks: [`_Ref1${100000000 + id}`] })],
      objects: { [id]: { kind: 'seq', name: 'Figure' }, 3: { kind: 'ref', target: id } } };
    const out = rtfText(await writeRtf(t));
    const name = /REF (_Ref\w+) /.exec(out)![1];
    expect(name).toBe(`_Ref1${100000000 + id}`);
    expect(held(out, name)).toBe('Figure 1');
  });
  it('a name Word made itself, of nine digits, is not taken for one of the program\'s', async () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: [{ ...n, text: 'A caption' }], paras: [paraFromStyle(d.styles.Normal, { marks: ['_Ref412345678'] })], objects: {} };
    const out = rtfText(await writeRtf(t));
    // (no link goes to it, but it is not one of ours to drop: kept as it was)
    expect(out).toContain('\\bkmkstart _Ref412345678}');
  });
});

describe('DOCX writer ▸ a caption\'s bookmark and a paragraph\'s own of the same name are not written under one name', () => {
  it('the caption\'s takes a name with a count before its number, and its reference goes to that', async () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: [{ ...n, text: 'See ' }, objectRun(3, n), { ...n, text: '\nFigure ' }, objectRun(1, n), { ...n, text: '. Mine' }],
      paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, { marks: ['_Ref100000001'] })],
      objects: { 1: { kind: 'seq', name: 'Figure' }, 3: { kind: 'ref', target: 1 } } };
    const xml = partOf(unzipSync(await writeDocx(t, deps)), 'word/document.xml');
    const names = Array.from(xml.matchAll(/<w:bookmarkStart [^>]*w:name="([^"]+)"/g), (m) => m[1]);
    expect(names.filter((x) => x === '_Ref100000001')).toHaveLength(1);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain('_Ref1100000001');
    expect(xml).toContain(' REF _Ref1100000001 ');
  });
});

describe('DOCX reader ▸ a caption number hidden in the field itself, with no result, is hidden', () => {
  it('a field in w:vanish with a separator and no result', async () => {
    const hid = '<w:rPr><w:vanish/></w:rPr>';
    const field = `<w:r>${hid}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${hid}<w:instrText xml:space="preserve"> SEQ Figure \\* ARABIC </w:instrText></w:r><w:r>${hid}<w:fldChar w:fldCharType="separate"/></w:r><w:r>${hid}<w:fldChar w:fldCharType="end"/></w:r>`;
    const { doc } = await readDocx(wordFile(`<w:p>${field}</w:p>${visibleFigure(2)}`));
    expect(seqs(doc)[0].o.hidden).toBe(true);
    expect(tofEntries(doc, 'Figure').map((e) => e.text)).toEqual(['Figure 2. Shown']);
  });
  it('one with a shown result is not hidden', async () => {
    const { doc } = await readDocx(wordFile(visibleFigure(1)));
    expect(seqs(doc)[0].o.hidden).not.toBe(true);
  });
});

describe('DOCX reader ▸ a bookmark that ends in the next paragraph is not the last caption number before it', () => {
  it('a reference to a bookmark over two captions goes to the first, though it ends at the start of the next paragraph', async () => {
    const cap = (n: number) => `<w:r><w:t xml:space="preserve">Figure </w:t></w:r>${seqField('SEQ Figure \\* ARABIC', String(n), { code: true, result: true })}`;
    const body = `<w:p><w:bookmarkStart w:id="5" w:name="Both"/>${cap(1)}</w:p><w:p>${cap(2)}</w:p><w:p><w:bookmarkEnd w:id="5"/><w:r><w:t>Text</w:t></w:r></w:p>`
      + `<w:p>${seqField('REF Both \\h', 'Figure 1', { code: true, result: true })}</w:p>`;
    const { doc } = await readDocx(wordFile(body));
    const ref = Object.values(doc.objects).find((o) => o.kind === 'ref');
    expect(ref?.kind === 'ref' && ref.target).toBe(seqs(doc)[0].id);
  });
  const cap = (n: number) => `<w:r><w:t xml:space="preserve">Figure </w:t></w:r>${seqField('SEQ Figure \\* ARABIC', String(n), { code: true, result: true })}`;
  const ref = seqField('REF Both \\h', 'Figure 1', { code: true, result: true });
  const target = async (body: string) => {
    const { doc } = await readDocx(wordFile(body));
    const r = Object.values(doc.objects).find((o) => o.kind === 'ref');
    return { target: r?.kind === 'ref' ? r.target : undefined, first: seqs(doc)[0].id, last: seqs(doc)[1].id };
  };
  it('one ending between the paragraphs, not inside one, is not the caption before it either', async () => {
    const got = await target(`<w:p><w:bookmarkStart w:id="5" w:name="Both"/>${cap(1)}</w:p><w:p>${cap(2)}</w:p><w:bookmarkEnd w:id="5"/><w:p><w:r><w:t>Text</w:t></w:r></w:p><w:p>${ref}</w:p>`);
    expect(got.target).toBe(got.first);
  });
  it('nor one ending after a line break, or a page break, that follows a caption number', async () => {
    for (const br of ['<w:r><w:br/></w:r>', '<w:r><w:br w:type="page"/></w:r>']) {
      const got = await target(`<w:p><w:bookmarkStart w:id="5" w:name="Both"/>${cap(1)}</w:p><w:p>${cap(2)}${br}<w:bookmarkEnd w:id="5"/><w:r><w:t>Text</w:t></w:r></w:p><w:p>${ref}</w:p>`);
      expect(got.target).toBe(got.first);
    }
  });
  it('and one ending right after the last caption number it was open for is still that one\'s', async () => {
    const got = await target(`<w:p><w:bookmarkStart w:id="5" w:name="Both"/>${cap(1)}${cap(2)}<w:bookmarkEnd w:id="5"/></w:p><w:p>${ref}</w:p>`);
    expect(got.target).toBe(got.last);
  });
});

describe('PowerPoint reader ▸ the note about a position or size that could not be read does not say only shapes and pictures', () => {
  it('names slide items, and says a default was used', () => {
    const sp = `<p:sp><p:nvSpPr><p:cNvPr id="4" name="Rectangle 3"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${100 * EMU}" y="${100 * EMU}"/><a:ext cx="abc" cy="${60 * EMU}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></p:spPr></p:sp>`;
    const notes = readPptx(pptDeck(() => sp)).warnings.filter((w) => /position or size/.test(w));
    expect(notes).toEqual(['Some slide items had a position or size that could not be read, so a default was used.']);
  });
});

describe('DOCX reader ▸ the note about a Word fill says text boxes and shapes, and that the fill is not supported', () => {
  const FILLS = 'Some fills on Word text boxes and shapes are not supported, so they came in unfilled or white.';
  it('says it for a pattern fill in a text box', async () => {
    const EMU = 12700;
    const wsp = `<wps:wsp><wps:cNvPr id="5" name="Shape 5"/><wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${100 * EMU}" cy="${40 * EMU}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`
      + `<a:pattFill prst="ltUpDiag"><a:fgClr><a:srgbClr val="FF0000"/></a:fgClr></a:pattFill></wps:spPr><wps:txbx><w:txbxContent><w:p><w:r><w:t>Words</w:t></w:r></w:p></w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp>`;
    const drawing = `<w:p><w:r><w:drawing><wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="3" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">`
      + `<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>`
      + `<wp:extent cx="${100 * EMU}" cy="${100 * EMU}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapTopAndBottom/><wp:docPr id="9" name="Shape 9"/><wp:cNvGraphicFramePr/>`
      + `<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">${wsp}</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>`;
    const { warnings } = await readDocx(wordFile(drawing));
    expect(warnings).toContain(FILLS);
  });
});
