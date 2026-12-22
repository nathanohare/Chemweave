// @vitest-environment jsdom
//
// Word (.docx) reading, code review #1497: headers, drawn tables' titles and notes, theme-colored
// outlines, aligned and turned figures, embedded parts, page numbers from 0, custom note marks,
// cross-references, contents, comment ranges. Word files are built here from WordprocessingML as
// ECMA-376 part 1 (5th edition) describes it; the clauses cited are that standard's.

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { fieldTexts, newDocument, type DocObject, type DocText } from '../src/document/document';
import * as rt from '../src/richtext';
import type { TableData } from '../src/model';

const NSS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const deps: DocxDeps = { async picture() { return null; } };
const u8 = (s: string) => new Uint8Array(strToU8(s));
// a 1 × 1 PNG (signature, IHDR, IDAT, IEND)
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

type Part = { id: string; path: string; type: string; data: string | Uint8Array };
const PAGE = '<w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>';
function wordFile(body: string, parts: Part[] = [], sect = `<w:sectPr>${PAGE}</w:sectPr>`): Uint8Array<ArrayBuffer> {
  const rels = parts.map((p) => `<Relationship Id="${p.id}" Type="${R}${p.type}" Target="${p.path.replace(/^word\//, '')}"/>`).join('');
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': u8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/></Types>'),
    '_rels/.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/document.xml': u8(`<?xml version="1.0"?><w:document ${NSS}><w:body>${body}${sect}</w:body></w:document>`),
    'word/_rels/document.xml.rels': u8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`),
  };
  for (const p of parts) files[p.path] = typeof p.data === 'string' ? u8(p.data) : p.data;
  return new Uint8Array(zipSync(files));
}
const T = (text: string, rpr = '') => `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const P = (inner: string, ppr = '') => `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${inner}</w:p>`;
const fld = (instr: string, result: string) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${result}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;
const plain = (d: DocText) => rt.plainText(d.runs);
/** The text with each field's shown text in its place. */
const shownText = (d: DocText) => { const s = fieldTexts(d); return d.runs.map((r) => (r.obj === undefined ? r.text : s.get(r.obj) ?? '\ufffc')).join(''); };
const objs = <K extends DocObject['kind']>(d: DocText, kind: K) => Object.values(d.objects).filter((o): o is Extract<DocObject, { kind: K }> => o.kind === kind);
const saved = async (d: DocText) => unzipSync(await writeDocx(d, deps));
const partOf = (files: Record<string, Uint8Array>, name: string) => strFromU8(files[name] ?? new Uint8Array());
const again = async (d: DocText) => (await readDocx(await writeDocx(d, deps))).doc;

// ---------------------------------------------------------------- headers and footers

const headed = (inner: string, kind: 'header' | 'footer' = 'header', type = 'default', extra = '') => wordFile(P(T('x')), [{ id: 'rIdH', path: `word/${kind}1.xml`, type: kind, data: `<?xml version="1.0"?><w:${kind === 'header' ? 'hdr' : 'ftr'} ${NSS}>${inner}</w:${kind === 'header' ? 'hdr' : 'ftr'}>` }],
  `<w:sectPr><w:${kind}Reference w:type="${type}" r:id="rIdH"/>${PAGE}${extra}</w:sectPr>`);
const bodyText = (b: { runs: { text: string }[] } | undefined) => b?.runs.map((r) => r.text).join('');

describe('Word headers and footers', () => {
  it.each([['w:br', '<w:br/>'], ['w:cr', '<w:cr/>']])('keeps the lines of a header split by %s (V08-20)', async (_n, br) => {
    const { doc } = await readDocx(headed(P(`<w:r><w:t>Example Lab</w:t>${br}<w:t>Department of Chemistry</w:t></w:r>`)));
    expect(bodyText(doc.hf.bodies?.header)).toBe('Example Lab\nDepartment of Chemistry');
    expect(bodyText((await again(doc)).hf.bodies?.header)).toBe('Example Lab\nDepartment of Chemistry');
  });
  it('keeps the lines of a footer and of a first page header (V08-20)', async () => {
    const lines = P('<w:r><w:t>Example Lab</w:t><w:br/><w:t>Page notes</w:t></w:r>');
    expect(bodyText((await readDocx(headed(lines, 'footer'))).doc.hf.bodies?.footer)).toBe('Example Lab\nPage notes');
    expect(bodyText((await readDocx(headed(lines, 'header', 'first', '<w:titlePg/>'))).doc.hf.bodies?.firstHeader)).toBe('Example Lab\nPage notes');
  });
  it('keeps a symbol from the Symbol font in a header (V08-24)', async () => {
    // U+F062 in the Symbol font is a small beta (Adobe's Symbol encoding, code 0x62)
    const { doc } = await readDocx(headed(P(`${T('Synthesis of ')}<w:r><w:sym w:font="Symbol" w:char="F062"/></w:r>${T('-Lactams')}`)));
    expect(bodyText(doc.hf.bodies?.header)).toBe('Synthesis of β-Lactams');
    expect(partOf(await saved(doc), 'word/header1.xml')).toContain('β');
  });
  it.each([
    ['All Caps', '<w:caps/>', 'allCaps'], ['Small Caps', '<w:smallCaps/>', 'smallCaps'], ['Strikethrough', '<w:strike/>', 'strike'],
    ['Double Strikethrough', '<w:dstrike/>', 'dstrike'], ['letter spacing', '<w:spacing w:val="40"/>', 'spacing'], ['a raised position', '<w:position w:val="6"/>', 'raise'],
  ])('keeps %s in a header (V08-44)', async (_n, rpr, key) => {
    const { doc } = await readDocx(headed(P(T('Supporting Information', rpr))));
    const run = doc.hf.bodies?.header?.runs[0] as Record<string, unknown> | undefined;
    expect(run?.[key]).toBeTruthy();
    const back = (await again(doc)).hf.bodies?.header?.runs[0] as Record<string, unknown> | undefined;
    expect(back?.[key]).toEqual(run?.[key]);
  });
  it('keeps a text effect and a character border in a header (V08-44)', async () => {
    const { doc } = await readDocx(headed(P(T('Supporting Information', '<w:outline/><w:bdr w:val="single" w:sz="4" w:space="0" w:color="auto"/>'))));
    expect(doc.hf.bodies?.header).toBeDefined();
    expect(partOf(await saved(doc), 'word/header1.xml')).toMatch(/<w:outline\/>.*<w:bdr /);
  });
});

// ---------------------------------------------------------------- a drawn table's title and notes

const drawnTable = (title: string, notes: string): DocText => {
  const table: TableData = { cols: [100, 100], head: 1, lines: 'acs', title: [{ text: title }], notes: [{ text: notes }], rows: [[{ runs: [{ text: 'Solvent' }] }, { runs: [{ text: 'Yield' }] }], [{ runs: [{ text: 'THF' }] }, { runs: [{ text: '85' }] }]] };
  return {
    ...newDocument(), runs: [{ text: 'Before\n' }, { obj: 1, text: '\ufffc' }, { text: '\nAfter' }], paras: [{}, {}, {}],
    objects: { 1: { kind: 'drawing', contents: { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 1, kind: 'table', x1: 0, y1: 0, x2: 200, y2: 40, table }] } } },
  };
};
const tableOf = (d: DocText) => { const o = objs(d, 'drawing')[0]; return o?.contents.shapes[0]?.table; };
/** The file saved here, its document changed as Word would change it. */
const edited = async (d: DocText, change: (xml: string) => string) => {
  const files = await saved(d);
  const was = partOf(files, 'word/document.xml'), now = change(was);
  expect(now).not.toBe(was);
  return (await readDocx(new Uint8Array(zipSync({ ...files, 'word/document.xml': u8(now) })))).doc;
};
const tableTitle = (d: DocText) => rt.plainText(tableOf(d)?.title ?? []), tableNotes = (d: DocText) => rt.plainText(tableOf(d)?.notes ?? []);
/** Every word of the document, a drawn table's title and notes among them. */
const allWords = (d: DocText) => `${plain(d)}\n${tableTitle(d)}\n${tableNotes(d)}`;
const times = (s: string, w: string) => s.split(w).length - 1;

describe('A drawn table whose title or notes were edited in Word (V08-22)', () => {
  // (the title is in the table's alt text too, w:tblCaption, which Word leaves as it was: only the paragraph's is changed)
  const inText = (from: string, to: string) => (xml: string) => xml.replace(`>${from}<`, `>${to}<`);
  it('shows an edited title once', async () => {
    const d = await edited(drawnTable('Table 1. Screening', 'Isolated yields.'), inText('Table 1. Screening', 'Table 1. Solvents'));
    expect(times(allWords(d), 'Table 1. Solvents')).toBe(1);
    expect(allWords(d)).not.toContain('Screening');
    expect(tableNotes(d)).toBe('Isolated yields.');
  });
  it('shows edited notes once', async () => {
    const d = await edited(drawnTable('Table 1. Screening', 'Isolated yields.'), inText('Isolated yields.', 'NMR yields.'));
    expect(times(allWords(d), 'NMR yields.')).toBe(1);
    expect(allWords(d)).not.toContain('Isolated');
    expect(tableTitle(d)).toBe('Table 1. Screening');
    expect(tableOf(d)?.rows[1][0].runs[0].text).toBe('THF');
  });
  it('shows each line of notes once when only the last was edited', async () => {
    const d = await edited(drawnTable('Table 1. Screening', 'Isolated yields.\nAt 25 °C.'), inText('At 25 °C.', 'At 40 °C.'));
    for (const w of ['Isolated yields.', 'At 40 °C.']) expect(times(allWords(d), w)).toBe(1);
    expect(allWords(d)).not.toContain('At 25');
  });
  it('leaves out notes deleted in Word, also at the end of the document', async () => {
    const gone = (xml: string) => xml.replace(/<w:p>(?:(?!<w:p>).)*Isolated yields\.(?:(?!<w:p>).)*<\/w:p>/, '');
    expect(allWords(await edited(drawnTable('Table 1. Screening', 'Isolated yields.'), gone))).not.toContain('Isolated');
    const last = (xml: string) => gone(xml).replace(/<w:p>(?:(?!<w:p>).)*After(?:(?!<w:p>).)*<\/w:p>/, '');
    const d = await edited(drawnTable('Table 1. Screening', 'Isolated yields.'), last);
    expect(allWords(d)).not.toContain('Isolated');
    expect(tableTitle(d)).toBe('Table 1. Screening');
  });
});

// ---------------------------------------------------------------- figures

const THEME: Part = { id: 'rIdT', path: 'word/theme/theme1.xml', type: 'theme', data: '<?xml version="1.0"?><a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="T"><a:themeElements><a:clrScheme name="T"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2><a:accent3><a:srgbClr val="A5A5A5"/></a:accent3><a:accent4><a:srgbClr val="FFC000"/></a:accent4><a:accent5><a:srgbClr val="5B9BD5"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme><a:fontScheme name="T"><a:majorFont><a:latin typeface="Calibri Light"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>' };
const IMG: Part = { id: 'rIdP', path: 'word/media/image1.png', type: 'image', data: PNG };
const BLUE = '<a:ln w="12700"><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></a:ln>';
/** 72 pt wide, 36 pt tall (12700 EMU to the point). */
const EXT = 'cx="914400" cy="457200"';
const picXml = (ln = '') => `<pic:pic><pic:nvPicPr><pic:cNvPr id="3" name="photo"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdP"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${EXT}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${ln}</pic:spPr></pic:pic>`;
const wsp = (prst: string, turn = '', text = '', ln = BLUE) => `<wps:wsp><wps:cNvSpPr/><wps:spPr><a:xfrm${turn}><a:off x="0" y="0"/><a:ext ${EXT}/></a:xfrm><a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom>${ln}</wps:spPr>${text ? `<wps:txbx><w:txbxContent>${P(T(text))}</w:txbxContent></wps:txbx>` : ''}<wps:bodyPr/></wps:wsp>`;
const drawn = (kind: 'picture' | 'wordprocessingShape' | 'wordprocessingGroup', graphic: string, place = '') => {
  const uri = kind === 'picture' ? 'http://schemas.openxmlformats.org/drawingml/2006/picture' : `http://schemas.microsoft.com/office/word/2010/${kind}`;
  const rest = `<wp:docPr id="7" name="Figure 7"/><a:graphic><a:graphicData uri="${uri}">${graphic}</a:graphicData></a:graphic>`;
  return `<w:r><w:drawing>${place ? `<wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="5" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>${place}<wp:extent ${EXT}/><wp:wrapSquare wrapText="bothSides"/>${rest}</wp:anchor>` : `<wp:inline><wp:extent ${EXT}/>${rest}</wp:inline>`}</w:drawing></w:r>`;
};
const placeV = (from: string, v: string) => `<wp:positionH relativeFrom="margin"><wp:align>right</wp:align></wp:positionH><wp:positionV relativeFrom="${from}">${v}</wp:positionV>`;

describe('Word outlines in a theme color (V08-25)', () => {
  it('reads the outline of a text box, a shape and a picture in its theme color', async () => {
    const body = P(drawn('wordprocessingShape', wsp('rect', '', 'Note'))) + P(drawn('wordprocessingShape', wsp('ellipse'))) + P(drawn('picture', picXml(BLUE)));
    const { doc } = await readDocx(wordFile(body, [THEME, IMG]));
    // accent1 of the theme above
    for (const o of [...objs(doc, 'textbox'), ...objs(doc, 'picture')]) expect(o.look).toMatchObject({ frame: 1, frameColor: '#4472c4' });
    expect(objs(doc, 'textbox')).toHaveLength(2);
    expect(objs(doc, 'picture')).toHaveLength(1);
    expect(partOf(await saved(doc), 'word/document.xml')).toMatch(/<a:ln [^>]*><a:solidFill><a:srgbClr val="4472C4"\/>/i);
  });
  it('reads the outline of a picture in a Word group in its theme color', async () => {
    const group = `<wpg:wgp><wpg:cNvGrpSpPr/><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext ${EXT}/><a:chOff x="0" y="0"/><a:chExt ${EXT}/></a:xfrm></wpg:grpSpPr>${picXml(BLUE)}</wpg:wgp>`;
    const { doc } = await readDocx(wordFile(P(drawn('wordprocessingGroup', group)), [THEME, IMG]));
    expect(objs(doc, 'picture')[0]?.look?.frameColor).toBe('#4472c4');
  });
});

describe('Word figures aligned down the page (V08-26)', () => {
  // a US Letter page (792 pt tall) with margins of 72 pt; the figure is 36 pt tall
  it.each([
    ['margin', 'bottom', 'margin', 648 - 36], ['margin', 'center', 'margin', (648 - 36) / 2],
    ['page', 'bottom', 'page', 792 - 36], ['page', 'center', 'page', (792 - 36) / 2],
    ['topMargin', 'bottom', 'page', 72 - 36], ['bottomMargin', 'bottom', 'page', 792 - 36],
    ['margin', 'outside', 'margin', 648 - 36],
  ])('places one aligned to the %s, %s, where Word does', async (from, v, yFrom, y) => {
    const { doc } = await readDocx(wordFile(P(drawn('picture', picXml(), placeV(from, `<wp:align>${v}</wp:align>`)) + T('x')), [IMG]));
    const fl = objs(doc, 'picture')[0].float;
    expect(fl?.yFrom).toBe(yFrom);
    expect(fl?.y).toBeCloseTo(y, 1);
    expect(objs(await again(doc), 'picture')[0].float?.y).toBeCloseTo(y, 1);
  });
});

describe('Word shapes turned or flipped on their own (V08-30)', () => {
  const read = async (prst: string, turn: string, text = '') => readDocx(wordFile(P(drawn('wordprocessingShape', wsp(prst, turn, text)))));
  const upright = (w: string[]) => w.some((x) => /aligned upright/.test(x));
  it.each([['rightArrow', ' flipH="1"', 'leftArrow'], ['leftArrow', ' rot="10800000"', 'rightArrow'], ['upArrow', ' flipV="1"', 'downArrow']])('opens a %s with%s pointing the way Word shows it', async (prst, turn, geo) => {
    const { doc, warnings } = await read(prst, turn);
    expect(objs(doc, 'textbox')[0].geo).toBe(geo);
    expect(upright(warnings)).toBe(false);
  });
  it('says that a shape or text box turned part of the way round was aligned upright', async () => {
    expect(upright((await read('rightArrow', ' rot="2700000"')).warnings)).toBe(true);
    expect(upright((await read('rect', ' rot="2700000"', 'Note')).warnings)).toBe(true);
    // (a flowchart triangle pointing up, which can't be flipped here)
    expect(upright((await read('triangle', ' flipV="1"')).warnings)).toBe(true);
    // (text half way round is upside down in Word)
    expect(upright((await read('rect', ' rot="10800000"', 'Note')).warnings)).toBe(true);
    // (nothing is said for one that looks the same turned)
    expect(upright((await read('ellipse', ' flipH="1"')).warnings)).toBe(false);
    expect(upright((await read('rect', ' flipH="1"', 'Note')).warnings)).toBe(false);
  });
});

// ---------------------------------------------------------------- embedded parts (w:altChunk, 17.17.2.1)

const chunk = (path: string, data: string | Uint8Array): Part => ({ id: 'rIdA', path: `word/${path}`, type: 'aFChunk', data });
const ALT = '<w:altChunk r:id="rIdA"/>';

describe('Text embedded in a Word file from another format (V08-27)', () => {
  const HTML = '<html><head><meta charset="utf-8"><title>no</title></head><body><p>Dissolve <b>benzoic acid</b> in hot water.</p><p>Cool to 0 °C.</p></body></html>';
  it.each([
    ['HTML', chunk('afchunk.html', HTML)],
    ['MHTML', chunk('afchunk.mht', `MIME-Version: 1.0\r\nContent-Type: multipart/related;\r\n type="text/html";\r\n boundary="----=part"\r\n\r\n------=part\r\nContent-Type: text/html; charset="utf-8"\r\nContent-Transfer-Encoding: quoted-printable\r\nContent-Location: file:///C:/doc.html\r\n\r\n${HTML.replace(/=/g, '=3D').replace(/°/g, '=C2=B0').replace('hot water', 'hot =\r\nwater')}\r\n------=part--\r\n`)],
    ['Rich Text', chunk('afchunk.rtf', "{\\rtf1\\ansi\\ansicpg1252 Dissolve {\\b benzoic acid} in hot water.\\par Cool to 0 \\'b0C.}")],
    ['Word', chunk('afchunk.docx', wordFile(P(T('Dissolve ') + T('benzoic acid', '<w:b/>') + T(' in hot water.')) + P(T('Cool to 0 °C.'))))],
  ])('reads embedded %s in its place', async (_n, part) => {
    const { doc, warnings } = await readDocx(wordFile(P(T('Before')) + ALT + P(T('After')), [part]));
    expect(plain(doc)).toBe('Before\nDissolve benzoic acid in hot water.\nCool to 0 °C.\nAfter');
    expect(doc.runs.find((r) => r.text === 'benzoic acid')?.bold).toBe(true);
    expect(warnings.some((w) => /embedded/i.test(w))).toBe(true);
    expect(plain(await again(doc))).toBe(plain(doc));
  });
  it('reads embedded plain text, in a table cell too', async () => {
    const cell = `<w:tbl><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc>${ALT}<w:p/></w:tc></w:tr></w:tbl>`;
    const { doc } = await readDocx(wordFile(ALT + cell + P(T('After')), [chunk('a.txt', 'one\r\ntwo')]));
    expect(plain(doc).startsWith('one\ntwo\n')).toBe(true);
    expect(rt.plainText(objs(doc, 'table')[0].table.rows[0][0].runs)).toMatch(/^one\ntwo/);
  });
  it('keeps the tables and pictures of an embedded Word file apart from the document\'s own', async () => {
    const table = (t: string) => `<w:tbl><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc>${P(drawn('picture', picXml()) + T(t))}</w:tc></w:tr></w:tbl>`;
    const { doc } = await readDocx(wordFile(table('outer') + ALT + P(T('After')), [IMG, chunk('a.docx', wordFile(table('inner') + P(T('end')), [IMG]))]));
    expect(objs(doc, 'table').map((o) => rt.plainText(o.table.rows[0][0].runs))).toEqual(['\ufffcouter', '\ufffcinner']);
    expect(objs(doc, 'picture')).toHaveLength(2);
  });
  it('says so, and opens the rest, when an embedded part is missing, unreadable or refers to itself', async () => {
    const said = (w: string[], how: RegExp) => w.some((x) => /embedded/i.test(x) && how.test(x));
    for (const part of [[], [chunk('a.docx', new Uint8Array([0x50, 0x4b, 3, 4, 0, 0, 1]))], [chunk('a.bin', new Uint8Array([0, 1, 2, 3, 0]))]]) {
      const { doc, warnings } = await readDocx(wordFile(P(T('Before')) + ALT, part));
      // (one that is in the file but can't be read is kept for the save, a stand-in in its place)
      expect(plain(doc)).toBe(part.length ? 'Before\n\ufffc' : 'Before');
      expect(said(warnings, part.length ? /could not be read here.*keeps/i : /left out/i)).toBe(true);
    }
    const inner = wordFile(P(T('Inner')) + ALT, [chunk('b.txt', 'deeper')]);
    const { doc, warnings } = await readDocx(wordFile(ALT, [chunk('a.docx', inner)]));
    expect(plain(doc)).toBe('Inner\n\ufffc');
    expect(said(warnings, /could not be read here.*keeps/i)).toBe(true);
  });
  it('stays quick and bounded when one large part is embedded thousands of times', async () => {
    const big = Array.from({ length: 2000 }, () => 'benzene '.repeat(20)).join('\n');
    const t0 = performance.now();
    const { doc, warnings } = await readDocx(wordFile(P(T('x')) + ALT.repeat(5000), [chunk('a.txt', big)]));
    expect(plain(doc).length).toBeLessThan(40_000_000);
    expect(warnings.some((x) => /embedded/i.test(x) && /left out/i.test(x))).toBe(true);
    expect(performance.now() - t0).toBeLessThan(20_000);
  }, 60_000);
});

// ---------------------------------------------------------------- page numbers, notes, references

describe('Page numbers that start at 0 (V08-32)', () => {
  it('keeps Start at 0 in the first section, and leaves out none', async () => {
    const at = (s: string) => wordFile(P(T('x')), [], `<w:sectPr>${PAGE}${s}</w:sectPr>`);
    const { doc } = await readDocx(at('<w:pgNumType w:start="0"/>'));
    expect(doc.hf.start).toBe(0);
    expect(partOf(await saved(doc), 'word/document.xml')).toContain('<w:pgNumType w:start="0"/>');
    for (const s of ['', '<w:pgNumType/>', '<w:pgNumType w:start="-3"/>', '<w:pgNumType w:start="x"/>']) expect((await readDocx(at(s))).doc.hf.start ?? 1).toBe(1);
  });
});

describe('Word footnotes with a mark of their own (V08-34)', () => {
  const NOTES = (inner: string): Part => ({ id: 'rIdF', path: 'word/footnotes.xml', type: 'footnotes', data: `<?xml version="1.0"?><w:footnotes ${NSS}>${inner}</w:footnotes>` });
  const SUP = '<w:vertAlign w:val="superscript"/>';
  const body = P(`${T('One')}<w:r><w:rPr>${SUP}</w:rPr><w:footnoteReference w:customMarkFollows="1" w:id="2"/><w:t>*</w:t></w:r>${T(' two')}<w:r><w:rPr>${SUP}</w:rPr><w:footnoteReference w:id="3"/></w:r>`);
  const notes = NOTES(`<w:footnote w:id="2">${P(T('*', SUP) + T(' Corresponding author.'))}</w:footnote><w:footnote w:id="3">${P(`<w:r><w:rPr>${SUP}</w:rPr><w:footnoteRef/></w:r>${T(' A numbered note.')}`)}</w:footnote>`);
  it('shows the mark once and does not count the note (17.11.14 customMarkFollows)', async () => {
    const { doc } = await readDocx(wordFile(body, [notes]));
    expect(shownText(doc)).toBe('One* two1');
    expect(objs(doc, 'note').map((n) => rt.plainText(n.runs))).toEqual(['Corresponding author.', 'A numbered note.']);
  });
  it('saves the mark as Word has it, and reads it back', async () => {
    const { doc } = await readDocx(wordFile(body, [notes]));
    const files = await saved(doc);
    expect(partOf(files, 'word/document.xml')).toMatch(/<w:footnoteReference w:customMarkFollows="1" w:id="\d+"\/><w:t[^>]*>\*<\/w:t>/);
    expect(times(partOf(files, 'word/footnotes.xml'), '<w:footnoteRef/>')).toBe(1);
    const back = await again(doc);
    expect(shownText(back)).toBe('One* two1');
    expect(objs(back, 'note').map((n) => rt.plainText(n.runs))).toEqual(['Corresponding author.', 'A numbered note.']);
  });
  it('reads a mark put in as a symbol', async () => {
    // (code 0xA7 of the Symbol font is a club suit, Adobe's Symbol encoding)
    const sym = body.replace('<w:t>*</w:t>', '<w:sym w:font="Symbol" w:char="F0A7"/>');
    expect(shownText((await readDocx(wordFile(sym, [notes]))).doc)).toBe('One♣ two1');
  });
});

describe('Word cross-references to a caption (V08-35)', () => {
  const caption = (from: string, to: string) => P(`${from}${T('Figure ')}${fld('SEQ Figure \\* ARABIC', T('1'))}${to}${T('. Distillation of toluene')}`);
  const bm = '<w:bookmarkStart w:id="5" w:name="_Ref100000001"/>', be = '<w:bookmarkEnd w:id="5"/>';
  const ref = (shown: string) => P(T('See ') + fld('REF _Ref100000001 \\h', T(shown)) + T(' here.'));
  it('keeps the whole caption where Word showed the entire caption', async () => {
    const whole = `<w:p>${bm}${T('Figure ')}${fld('SEQ Figure \\* ARABIC', T('1'))}${T('. Distillation of toluene')}${be}</w:p>`;
    const { doc } = await readDocx(wordFile(whole + ref('Figure 1. Distillation of toluene')));
    expect(shownText(doc)).toBe('Figure 1. Distillation of toluene\nSee Figure 1. Distillation of toluene here.');
    expect(shownText(await again(doc))).toBe(shownText(doc));
  });
  it('keeps just the number, or just the caption text, where Word showed that', async () => {
    const number = `<w:p>${T('Figure ')}${bm}${fld('SEQ Figure \\* ARABIC', T('1'))}${be}${T('. Distillation')}</w:p>`;
    const { doc } = await readDocx(wordFile(number + ref('1')));
    expect(shownText(doc)).toBe('Figure 1. Distillation\nSee 1 here.');
    expect(shownText(await again(doc))).toBe(shownText(doc));
  });
  it('keeps following a label and number, also one Word had not brought up to date, but not other text', async () => {
    expect(objs((await readDocx(wordFile(caption(bm, be) + ref('Distillation')))).doc, 'ref')).toHaveLength(0);
    for (const shown of ['Figure 1', 'Figure 3', 'Figure\u00a01', '']) {
      const { doc } = await readDocx(wordFile(caption(bm, be) + ref(shown)));
      expect(objs(doc, 'ref')).toHaveLength(1);
      expect(shownText(doc)).toContain('See Figure 1 here.');
    }
    // (a Supporting Information figure's S before the number)
    const s = await readDocx(wordFile(caption(bm, be).replace('Figure <', 'Figure S<') + ref('Figure S4')));
    expect(shownText(s.doc)).toContain('See Figure S1 here.');
  });
});

// ---------------------------------------------------------------- contents and comments

describe('A break in the paragraph that ends a table of contents (V08-37)', () => {
  const toc = (after: string, line = 'Results\t2') => P(`<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> TOC \\o "1-3" </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${T(line)}`) + P(`<w:r><w:fldChar w:fldCharType="end"/></w:r>${after}`);
  const PB = '<w:r><w:br w:type="page"/></w:r>', CB = '<w:r><w:br w:type="column"/></w:r>';
  const paraWith = (d: DocText, text: string) => d.paras[plain(d).split('\n').indexOf(text)];
  const settings: Part = { id: 'rIdS', path: 'word/settings.xml', type: 'settings', data: `<?xml version="1.0"?><w:settings ${NSS}><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>` };
  it.each([['Word 2010', []], ['Word 2013', [settings]]] as [string, Part[]][])('starts the heading after it on a new page (%s files)', async (_n, parts) => {
    const { doc } = await readDocx(wordFile(toc(PB) + P(T('Introduction')) + P(T('more')), parts));
    expect(plain(doc)).toBe('\ufffc\nIntroduction\nmore');
    expect(paraWith(doc, 'Introduction').pageBreak).toBe(true);
    expect(paraWith(doc, 'more').pageBreak).toBeUndefined();
    expect(paraWith(await again(doc), 'Introduction').pageBreak).toBe(true);
  });
  it('keeps a column break the same way', async () => {
    const { doc } = await readDocx(wordFile(toc(CB) + P(T('Introduction'))));
    expect(paraWith(doc, 'Introduction').colBreak).toBe(true);
    expect(paraWith(doc, 'Introduction').pageBreak).toBeUndefined();
  });
  it('keeps the break when the contents are in a content control, and before a table', async () => {
    const sdt = `<w:sdt><w:sdtPr><w:docPartObj><w:docPartGallery w:val="Table of Contents"/></w:docPartObj></w:sdtPr><w:sdtContent>${toc(PB)}</w:sdtContent></w:sdt>`;
    const { doc } = await readDocx(wordFile(sdt + P(T('Introduction'))));
    expect(paraWith(doc, 'Introduction').pageBreak).toBe(true);
    const tbl = `<w:tbl><w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc>${P(T('cell'))}</w:tc></w:tr></w:tbl>`;
    const t = (await readDocx(wordFile(toc(PB) + tbl + P(T('After'))))).doc;
    expect(paraWith(t, 'After').pageBreak).toBeUndefined();
    expect(t.paras.some((p) => p.pageBreak)).toBe(true);
  });
});

describe('Word comment ranges that start or end between paragraphs (V08-40)', () => {
  const comments: Part = { id: 'rIdC', path: 'word/comments.xml', type: 'comments', data: `<?xml version="1.0"?><w:comments ${NSS}><w:comment w:id="0" w:author="Reviewer" w:date="2026-01-01T00:00:00Z" w:initials="R">${P(T('Check this.'))}</w:comment></w:comments>` };
  const S = '<w:commentRangeStart w:id="0"/>', E = '<w:commentRangeEnd w:id="0"/>', RF = '<w:r><w:commentReference w:id="0"/></w:r>';
  const marked = (d: DocText) => d.runs.filter((r) => r.cmt && r.text !== '\n').map((r) => r.text).join('|');
  const read = async (body: string) => (await readDocx(wordFile(body, [comments]))).doc;
  it('ends the comment at an end between paragraphs', async () => {
    const doc = await read(P(S + T('One')) + E + P(RF + T('Two')) + P(T('Three')));
    expect(marked(doc)).toBe('One');
    expect(marked(await again(doc))).toBe('One');
  });
  it('starts the comment at a start between paragraphs', async () => {
    expect(marked(await read(P(T('One')) + S + P(T('Two') + E + RF) + P(T('Three'))))).toBe('Two');
  });
  it('ends the comment at an end between a table\'s rows or cells', async () => {
    const cell = (t: string) => `<w:tc>${P(t)}</w:tc>`;
    const tbl = (rows: string) => `<w:tbl><w:tblGrid><w:gridCol w:w="4000"/><w:gridCol w:w="4000"/></w:tblGrid>${rows}</w:tbl>`;
    const byRow = tbl(`<w:tr>${cell(S + T('a'))}${cell(T('b'))}</w:tr>${E}<w:tr>${cell(T('c') + RF)}${cell(T('d'))}</w:tr>`);
    const byCell = tbl(`<w:tr>${S}${cell(T('a'))}${E}${cell(T('b') + RF)}</w:tr>`);
    for (const t of [byRow, byCell]) expect(marked(await read(P(T('One')) + t + P(T('After'))))).toBe('\ufffc');
    // (one that starts between rows and ends after the table)
    expect(marked(await read(tbl(`<w:tr>${cell(T('a'))}${cell(T('b'))}</w:tr>${S}<w:tr>${cell(T('c'))}${cell(T('d'))}</w:tr>`) + P(T('Two')) + E + P(RF + T('Three'))))).toBe('\ufffc|Two');
  });
});
