// @vitest-environment jsdom
//
// Word, RTF and ODT batch (coordinators #844): explicit white shading over a shaded style,
// break-only comments, grouped picture Selection Pane names, ODT repeated table cells/rows,
// ODT linked inline pictures/page fields, percent-encoded ODT image hrefs, RTF fonttbl
// whitespace, RTF stylesheet/group paragraph scoping, RTF/ODT table alignment, and RTF
// \leveltext UTF-16 length counting. All test files are built here in code.

import { describe, it, expect, vi } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readOdt, writeOdt, zipFiles } from '../src/io/odt';
import { readRtf, writeRtf } from '../src/io/rtf';
import { newDocument, paraFromStyle, runStyleOf, OBJECT_CHAR, type DocObject, type DocText } from '../src/document/document';
import { resolveTable } from '../src/document/table-styles';
import { ownSchemeId } from '../src/text/paragraphs';
import type { PictureFx, TableData } from '../src/model';

const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PNG_BYTES = Uint8Array.from(atob(PNG_B64), (c) => c.charCodeAt(0));
const PNG_URL = `data:image/png;base64,${PNG_B64}`;
const deps: DocxDeps = { async picture() { return { png: PNG_BYTES, w: 20, h: 10 }; }, async svgToPng() { return PNG_BYTES; } };

const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
  + 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" '
  + 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" '
  + 'xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"';
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';

function docxFile(body: string, extra: { styles?: string; media?: Record<string, Uint8Array>; rels?: string } = {}): Uint8Array {
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="png" ContentType="image/png"/></Types>'),
    '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL_NS}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${extra.styles ? `<Relationship Id="rIdS" Type="${REL_NS}styles" Target="styles.xml"/>` : ''}${extra.rels ?? ''}</Relationships>`),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W_NS}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`),
  };
  if (extra.styles) files['word/styles.xml'] = strToU8(`<?xml version="1.0"?><w:styles ${W_NS}>${extra.styles}</w:styles>`);
  if (extra.media) for (const [k, v] of Object.entries(extra.media)) files[k] = v;
  return zipSync(files);
}

const ODF_NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" '
  + 'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" '
  + 'xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" '
  + 'xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"';

function odtFile(body: string, extra: Record<string, Uint8Array> = {}): Uint8Array {
  const content = `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${ODF_NS} office:version="1.3"><office:body><office:text>${body}</office:text></office:body></office:document-content>`;
  return zipFiles([
    ['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false],
    ['content.xml', strToU8(content), true],
    ...Object.entries(extra).map(([k, v]): [string, Uint8Array, boolean] => [k, v, false]),
  ]);
}

const rtfBytes = (s: string) => new TextEncoder().encode(s);
const asLatin1 = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');

describe('DOCX explicit white shading over shaded styles', () => {
  it('keeps explicit white paragraph shading when a style would shade it, and drops it on unshaded Normal', async () => {
    const styles = '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
      + '<w:style w:type="paragraph" w:customStyle="1" w:styleId="Boxed"><w:name w:val="Boxed"/><w:basedOn w:val="Normal"/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="EEF2E6"/></w:pPr></w:style>'
      + '<w:style w:type="paragraph" w:customStyle="1" w:styleId="WhiteBox"><w:name w:val="WhiteBox"/><w:basedOn w:val="Boxed"/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="FFFFFF"/></w:pPr></w:style>';
    const body = '<w:p><w:pPr><w:pStyle w:val="Boxed"/><w:shd w:val="clear" w:color="auto" w:fill="FFFFFF"/></w:pPr><w:r><w:t>Override</w:t></w:r></w:p>'
      + '<w:p><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="FFFFFF"/></w:pPr><w:r><w:t>Plain</w:t></w:r></w:p>'
      + '<w:p><w:pPr><w:pStyle w:val="WhiteBox"/></w:pPr><w:r><w:t>Child</w:t></w:r></w:p>';
    const { doc } = await readDocx(docxFile(body, { styles }));
    expect(doc.paras[0].shade).toBe('#ffffff');
    expect(doc.paras[1].shade).toBeUndefined();
    expect(doc.paras[2].shade).toBe('#ffffff');
    const saved = await writeDocx(doc, deps);
    const back = (await readDocx(saved)).doc;
    expect(back.paras[0].shade).toBe('#ffffff');
    expect(back.paras[2].shade).toBe('#ffffff');
  });

  it('drops needless white paragraph shading when a style resets shading with fill="auto" in the basedOn chain', async () => {
    const styles = '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
      + '<w:style w:type="paragraph" w:customStyle="1" w:styleId="Boxed"><w:name w:val="Boxed"/><w:basedOn w:val="Normal"/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="EEF2E6"/></w:pPr></w:style>'
      + '<w:style w:type="paragraph" w:customStyle="1" w:styleId="ClearedBox"><w:name w:val="ClearedBox"/><w:basedOn w:val="Boxed"/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="auto"/></w:pPr></w:style>'
      + '<w:style w:type="paragraph" w:customStyle="1" w:styleId="ChildOfCleared"><w:name w:val="ChildOfCleared"/><w:basedOn w:val="ClearedBox"/></w:style>'
      + '<w:style w:type="paragraph" w:customStyle="1" w:styleId="WhiteAfterCleared"><w:name w:val="WhiteAfterCleared"/><w:basedOn w:val="ClearedBox"/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="FFFFFF"/></w:pPr></w:style>';
    const body = '<w:p><w:pPr><w:pStyle w:val="ClearedBox"/><w:shd w:val="clear" w:color="auto" w:fill="FFFFFF"/></w:pPr><w:r><w:t>Direct on cleared</w:t></w:r></w:p>'
      + '<w:p><w:pPr><w:pStyle w:val="ChildOfCleared"/><w:shd w:val="clear" w:color="auto" w:fill="FFFFFF"/></w:pPr><w:r><w:t>Direct on child</w:t></w:r></w:p>'
      + '<w:p><w:pPr><w:pStyle w:val="WhiteAfterCleared"/></w:pPr><w:r><w:t>White style after clear</w:t></w:r></w:p>';
    const { doc } = await readDocx(docxFile(body, { styles }));
    expect(doc.paras[0].shade).toBeUndefined();
    expect(doc.paras[1].shade).toBeUndefined();
    expect(doc.paras[2].shade).toBeUndefined();
    expect(doc.styles.WhiteAfterCleared?.shade).toBeUndefined();
  });

  it('keeps explicit white table-cell shading when a table style would shade the cell', async () => {
    const styles = '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
      + '<w:style w:type="table" w:customStyle="1" w:styleId="ShadedGrid"><w:name w:val="Shaded Grid"/>'
      + '<w:tblStylePr w:type="firstRow"><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="4472C4"/></w:tcPr></w:tblStylePr>'
      + '<w:tblStylePr w:type="band1Horz"><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="D9E2F3"/></w:tcPr></w:tblStylePr></w:style>';
    const tbl = '<w:tbl><w:tblPr><w:tblStyle w:val="ShadedGrid"/><w:tblLook w:firstRow="1" w:noHBand="0"/></w:tblPr>'
      + '<w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid>'
      + '<w:tr><w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="FFFFFF"/></w:tcPr><w:p><w:r><w:t>White</w:t></w:r></w:p></w:tc>'
      + '<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>Styled</w:t></w:r></w:p></w:tc></w:tr>'
      + '<w:tr><w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>Band</w:t></w:r></w:p></w:tc>'
      + '<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>Row</w:t></w:r></w:p></w:tc></w:tr></w:tbl>';
    const { doc } = await readDocx(docxFile(tbl, { styles }));
    const obj = Object.values(doc.objects).find((o) => o.kind === 'table') as Extract<DocObject, { kind: 'table' }>;
    expect(obj.table.rows[0][0].fill).toBe('#ffffff');
    const resolved = resolveTable(obj.table, doc.tableStyles);
    expect(resolved.fill[0][0]).toBe('#ffffff');
    expect(resolved.fill[0][1]).toBe('#4472c4');
    const xml = strFromU8(unzipSync(await writeDocx(doc, deps))['word/document.xml']);
    expect(xml).toContain('w:fill="FFFFFF"');
  });
});

describe('ODT repeated cells and rows reserve fresh object ids', () => {
  it('gives each cloned cell and row its own picture object id', () => {
    const pic = '<draw:frame text:anchor-type="as-char" svg:width="20pt" svg:height="10pt"><draw:image xlink:href="Pictures/a.png"/></draw:frame>';
    const body = `<table:table table:name="T1"><table:table-column table:number-columns-repeated="2"/><table:table-row table:number-rows-repeated="2"><table:table-cell table:number-columns-repeated="2"><text:p>${pic}</text:p></table:table-cell></table:table-row></table:table>`;
    const { doc } = readOdt(odtFile(body, { 'Pictures/a.png': PNG_BYTES }));
    const tb = Object.values(doc.objects).find((o) => o.kind === 'table') as Extract<DocObject, { kind: 'table' }>;
    expect(tb.table.rows).toHaveLength(2);
    const ids = tb.table.rows.flat().map((c) => c.runs.find((r) => r.obj !== undefined)?.obj);
    expect(ids.every((id) => typeof id === 'number' && doc.objects[id]?.kind === 'picture')).toBe(true);
    expect(new Set(ids).size).toBe(4);
  });
});

describe('ODT hyperlinks on inline pictures and page fields', () => {
  it('reads and writes hyperlinks wrapping inline pictures and page number fields', async () => {
    const body = '<text:p>'
      + '<text:a xlink:type="simple" xlink:href="https://example.org/pic"><draw:frame text:anchor-type="as-char" svg:width="20pt" svg:height="10pt"><draw:image xlink:href="Pictures/a.png"/></draw:frame></text:a>'
      + ' '
      + '<text:a xlink:type="simple" xlink:href="https://example.org/pg"><text:page-number text:select-page="current">1</text:page-number></text:a>'
      + '</text:p>';
    const { doc } = readOdt(odtFile(body, { 'Pictures/a.png': PNG_BYTES }));
    const picRun = doc.runs.find((r) => r.obj !== undefined && doc.objects[r.obj]?.kind === 'picture');
    const pgRun = doc.runs.find((r) => r.obj !== undefined && doc.objects[r.obj]?.kind === 'field');
    expect(picRun?.link).toBe('https://example.org/pic');
    expect(pgRun?.link).toBe('https://example.org/pg');
    const saved = await writeOdt(doc);
    const content = strFromU8(unzipSync(saved)['content.xml']);
    expect(content).toContain('<text:a xlink:type="simple" xlink:href="https://example.org/pic"><draw:frame ');
    expect(content).toMatch(/<text:a xlink:type="simple" xlink:href="https:\/\/example\.org\/pg">(?:<text:span[^>]*>)?<text:page-number /);
    const again = readOdt(saved).doc;
    expect(again.runs.find((r) => r.obj !== undefined && again.objects[r.obj]?.kind === 'picture')?.link).toBe('https://example.org/pic');
    expect(again.runs.find((r) => r.obj !== undefined && again.objects[r.obj]?.kind === 'field')?.link).toBe('https://example.org/pg');
  });
});

describe('ODT percent-decoded packaged image href', () => {
  it('loads a packaged picture whose href is percent-encoded and ignores malformed escapes safely', () => {
    const body = '<text:p>'
      + '<draw:frame text:anchor-type="as-char" svg:width="20pt" svg:height="10pt"><draw:image xlink:href="Pictures/my%20image.png"/></draw:frame>'
      + '<draw:frame text:anchor-type="as-char" svg:width="20pt" svg:height="10pt"><draw:image xlink:href="Pictures/bad%ZZ.png"/></draw:frame>'
      + '</text:p>';
    const { doc } = readOdt(odtFile(body, { 'Pictures/my image.png': PNG_BYTES }));
    const pics = Object.values(doc.objects).filter((o) => o.kind === 'picture');
    expect(pics).toHaveLength(1);
    expect(pics[0]).toMatchObject({ kind: 'picture', w: 20, h: 10 });
  });
});

describe('DOCX comment marking only a paragraph break', () => {
  it('writes anchors for a break-only comment so it is preserved on reopen', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const P = paraFromStyle(d.styles.Normal, {});
    const t: DocText = {
      ...d,
      runs: [{ ...N, text: 'Benzene' }, { ...N, text: '\n', cmt: '0' }, { ...N, text: 'Toluene' }],
      paras: [P, P],
      comments: { 0: { author: 'Researcher', date: '2026-01-05T10:00:00Z', text: 'Check transition' } },
    };
    const out = await writeDocx(t, deps);
    const files = unzipSync(out);
    const xml = strFromU8(files['word/document.xml']);
    expect(strFromU8(files['word/comments.xml'])).toContain('Check transition');
    expect(xml).toContain('<w:commentRangeStart w:id="0"/>');
    expect(xml).toContain('<w:commentRangeEnd w:id="0"/>');
    expect(xml).toContain('<w:commentReference w:id="0"/>');
    const again = (await readDocx(out)).doc;
    expect(Object.values(again.comments ?? {}).map((c) => c.text)).toEqual(['Check transition']);
  });
});

describe('RTF reader fonttbl whitespace', () => {
  it('keeps the previous font name when whitespace appears between fonttbl groups', () => {
    const src = '{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0\\fswiss Arial;} {\\f1\\froman Georgia;}}\\pard\\f0 Benzene\\par}';
    const { doc } = readRtf(rtfBytes(src));
    expect(doc.runs.find((r) => r.text === 'Benzene')?.font).toBe('Arial');
  });
});

describe('RTF reader stylesheet leak and group-scoped paragraph properties', () => {
  it('does not leak stylesheet paragraph properties into body text when \\pard is omitted', () => {
    const src = '{\\rtf1\\ansi{\\stylesheet{\\s0 Normal;}{\\s1\\sb240\\keepn\\outlinelevel0 heading 1;}}Plain body.\\par}';
    const { doc } = readRtf(rtfBytes(src));
    expect(doc.paras[0].style).toBeUndefined();
    expect(doc.paras[0].spaceBefore).toBeUndefined();
    expect(doc.paras[0].keepNext).toBeUndefined();
  });

  it('scopes paragraph properties to their RTF group', () => {
    const src = '{\\rtf1\\ansi\\pard{\\qc\\sb120 Centered\\par}Plain after.\\par}';
    const { doc } = readRtf(rtfBytes(src));
    expect(doc.paras[0]).toMatchObject({ align: 'center', spaceBefore: 6 });
    expect(doc.paras[1].align).toBe('left');
    expect(doc.paras[1].spaceBefore).toBeUndefined();
  });
});

describe('RTF and ODT table column and cell alignment', () => {
  it('writes TableData.align and cell.align as default paragraph alignment in RTF and ODT', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const table: TableData = {
      cols: [80, 80], head: 1, lines: 'grid', align: ['left', 'right'],
      rows: [
        [{ runs: [{ text: 'Entry' }] }, { runs: [{ text: 'Yield' }] }],
        [{ runs: [{ text: '1' }], align: 'center' }, { runs: [{ text: '85%' }] }],
      ],
    };
    const t: DocText = { ...d, runs: [{ ...N, obj: 1, text: OBJECT_CHAR }], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'table', table } } };
    const rtf = await writeRtf(t);
    const rtfTb = Object.values(readRtf(rtf).doc.objects).find((o) => o.kind === 'table') as Extract<DocObject, { kind: 'table' }>;
    expect(rtfTb.table.rows[0][1].paras?.[0].align).toBe('right');
    expect(rtfTb.table.rows[1][0].paras?.[0].align).toBe('center');
    expect(rtfTb.table.rows[1][1].paras?.[0].align).toBe('right');
    const odt = await writeOdt(t);
    const odtTb = Object.values(readOdt(odt).doc.objects).find((o) => o.kind === 'table') as Extract<DocObject, { kind: 'table' }>;
    expect(odtTb.table.rows[0][1].paras?.[0].align).toBe('right');
    expect(odtTb.table.rows[1][0].paras?.[0].align).toBe('center');
    expect(odtTb.table.rows[1][1].paras?.[0].align).toBe('right');
  });
});

describe('DOCX grouped picture Selection Pane names', () => {
  it('restores and writes each grouped picture Selection Pane name on pic:cNvPr', async () => {
    const EMU = 12700;
    const pic = (id: number, name: string, x: number, y: number) => `<pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr>`
      + `<pic:blipFill><a:blip r:embed="rId5"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
      + `<pic:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${50 * EMU}" cy="${25 * EMU}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>`;
    const grp = '<w:p><w:r><mc:AlternateContent><mc:Choice Requires="wpg"><w:drawing>'
      + '<wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="3" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">'
      + `<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>`
      + `<wp:extent cx="${100 * EMU}" cy="${50 * EMU}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapTopAndBottom/><wp:docPr id="3" name="Group 3"/><wp:cNvGraphicFramePr/>`
      + `<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"><wpg:wgp><wpg:cNvGrpSpPr/>`
      + `<wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${100 * EMU}" cy="${50 * EMU}"/><a:chOff x="0" y="0"/><a:chExt cx="${100 * EMU}" cy="${50 * EMU}"/></a:xfrm></wpg:grpSpPr>`
      + pic(31, 'Spectrum A', 0, 0) + pic(32, 'Spectrum B', 50 * EMU, 25 * EMU)
      + '</wpg:wgp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice></mc:AlternateContent></w:r></w:p>';
    const file = docxFile(grp, { media: { 'word/media/image1.png': PNG_BYTES }, rels: `<Relationship Id="rId5" Type="${REL_NS}image" Target="media/image1.png"/>` });
    const { doc } = await readDocx(file);
    const names = (d: DocText) => Object.values(d.objects).filter((o) => o.kind === 'picture').map((o) => (o as { float?: { name?: string } }).float?.name);
    expect(names(doc)).toEqual(['Spectrum A', 'Spectrum B']);
    const saved = await writeDocx(doc, deps);
    const wgp = /<wpg:wgp>[\s\S]*?<\/wpg:wgp>/.exec(strFromU8(unzipSync(saved)['word/document.xml']))?.[0] ?? '';
    expect(wgp).toMatch(/<pic:cNvPr id="\d+" name="Spectrum A"\/>/);
    expect(wgp).toMatch(/<pic:cNvPr id="\d+" name="Spectrum B"\/>/);
    expect(names((await readDocx(saved)).doc)).toEqual(['Spectrum A', 'Spectrum B']);
  });

  it('keeps background-removal tolerance on grouped pictures with custom Selection Pane names', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const fxA: PictureFx = { bg: { tol: 0.25 } };
    const fxB: PictureFx = { bg: { tol: 0.4 } };
    const t: DocText = {
      ...d,
      runs: [{ ...N, obj: 1, text: OBJECT_CHAR }, { ...N, obj: 2, text: OBJECT_CHAR }],
      paras: [paraFromStyle(d.styles.Normal, {})],
      objects: {
        1: { kind: 'picture', src: PNG_URL, w: 40, h: 30, px: { w: 1, h: 1 }, fx: fxA, float: { wrap: 'topBottom', x: 0, y: 0, group: 1, name: 'Spectrum A' } },
        2: { kind: 'picture', src: PNG_URL, w: 40, h: 30, px: { w: 1, h: 1 }, fx: fxB, float: { wrap: 'topBottom', x: 50, y: 0, group: 1 } },
      },
    };
    const saved = await writeDocx(t, { ...deps, async bakePicture() { return PNG_BYTES; } });
    const xml = strFromU8(unzipSync(saved)['word/document.xml']);
    expect(xml).toContain('<wpg:wgp>');
    expect(xml).toMatch(/<pic:cNvPr id="\d+" name="Spectrum A"\/>/);
    const { doc } = await readDocx(saved);
    const pics = Object.values(doc.objects).filter((o): o is Extract<DocObject, { kind: 'picture' }> => o.kind === 'picture');
    expect(pics).toHaveLength(2);
    expect(pics.find((p) => p.float?.name === 'Spectrum A')?.fx?.bg?.tol).toBe(0.25);
    expect(pics.find((p) => !p.float?.name)?.fx?.bg?.tol).toBe(0.4);
  });
});

describe('RTF \\leveltext UTF-16 code unit length', () => {
  it('counts UTF-16 surrogates for supplementary-plane bullets and numbered prefixes', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const scheme = ownSchemeId([{ fmt: 'decimal', text: '\u{1F539}%1.' }])!;
    const t: DocText = {
      ...d,
      runs: [{ ...N, text: 'First bullet\nPlain\nFirst numbered' }],
      paras: [
        paraFromStyle(d.styles.Normal, { list: 'bullet', bullet: '\u{1F539}' }),
        paraFromStyle(d.styles.Normal, {}),
        paraFromStyle(d.styles.Normal, { list: 'number', scheme }),
      ],
    };
    const out = asLatin1(await writeRtf(t));
    expect(out).toContain("{\\leveltext\\'02\\u-10179?\\u-8903?;}");
    expect(out).toContain("{\\leveltext\\'04\\u-10179?\\u-8903?\\'00.;}{\\levelnumbers\\'03;}");
  });
});

describe('review of #844', () => {
  const N = runStyleOf(newDocument().styles.Normal);
  const P = paraFromStyle(newDocument().styles.Normal, {});
  const tableOf = (texts: string[][]): TableData => ({ cols: texts[0].map(() => 80), head: 0, lines: 'grid', rows: texts.map((r) => r.map((x) => ({ runs: [{ text: x }] }))) });
  const tableIn = (d: DocText) => Object.values(d.objects).find((o) => o.kind === 'table') as Extract<DocObject, { kind: 'table' }> | undefined;
  const cellText = (c: { runs: { text: string }[] }) => c.runs.map((r) => r.text).join('');
  const plain = (d: DocText) => d.runs.map((r) => r.text).join('');
  const docXml = (b: Uint8Array) => strFromU8(unzipSync(b)['word/document.xml']);
  const commented = (d: DocText) => d.runs.filter((r) => r.cmt).map((r) => r.text);
  /** Saved, opened and saved again: the two saves' document parts, and the document each opens as. */
  async function docxTwice(t: DocText) {
    const s1 = await writeDocx(t, deps);
    const d1 = (await readDocx(s1)).doc;
    const s2 = await writeDocx(d1, deps);
    const d2 = (await readDocx(s2)).doc;
    // (a run that opening the file split in two, for the comment on its last character, written as the two runs it now is)
    const merged = (x: string) => x.replace(/<\/w:t><\/w:r><w:r><w:t xml:space="preserve">/g, '');
    return { x1: merged(docXml(s1)), x2: merged(docXml(s2)), d1, d2 };
  }
  const cmt = { 0: { author: 'Researcher', date: '2026-01-05T10:00:00Z', text: 'Check transition' } };

  // ---- 1: RTF paragraph state restored at a group's end, but not a table's flow
  it('keeps the paragraphs after a row whose \\row is in a group of its own', () => {
    const src = '{\\rtf1\\ansi\\trowd\\cellx2000\\cellx4000\\pard\\intbl a\\cell b\\cell{\\row}after one\\par after two\\par}';
    const { doc } = readRtf(rtfBytes(src));
    const tb = tableIn(doc)!;
    expect(tb.table.rows).toHaveLength(1);
    expect(tb.table.rows[0].map(cellText)).toEqual(['a', 'b']);
    expect(plain(doc)).toContain('after one');
    expect(plain(doc)).toContain('after two');
  });

  it('adds no stray paragraph for the space between grouped cells of a row', () => {
    const src = '{\\rtf1\\ansi\\trowd\\cellx2000\\cellx4000{\\pard\\intbl A\\cell} {\\pard\\intbl B\\cell}\\row\\pard after\\par}';
    const { doc } = readRtf(rtfBytes(src));
    const tb = tableIn(doc)!;
    expect(tb.table.rows[0].map((c) => cellText(c).trim())).toEqual(['A', 'B']);
    // (the table is the first paragraph: nothing, not even a space, before it)
    expect(doc.runs[0].obj).toBeDefined();
    expect(doc.objects[doc.runs[0].obj!]?.kind).toBe('table');
    expect(plain(doc)).toContain('after');
  });

  // ---- 2: a break-only comment on a table's paragraph mark
  it('carries a break-only comment after a table to the next paragraph, the same on a second save', async () => {
    const t: DocText = { ...newDocument(), runs: [{ ...N, obj: 1, text: OBJECT_CHAR }, { ...N, text: '\n', cmt: '0' }, { ...N, text: 'Benzene' }], paras: [P, P], objects: { 1: { kind: 'table', table: tableOf([['a', 'b']]) } }, comments: cmt };
    const { x1, x2, d1, d2 } = await docxTwice(t);
    const tbl = /<w:tbl>[\s\S]*<\/w:tbl>/.exec(x1)![0];
    expect(tbl).not.toContain('commentRangeStart');
    expect(Object.values(d1.comments ?? {}).map((c) => c.text)).toEqual(['Check transition']);
    expect(commented(d1)).toEqual(['B']);
    expect(x2).toBe(x1);
    expect(commented(d2)).toEqual(['B']);
  });

  it('puts a break-only comment on a table with no text after it on the whole table, the same on a second save', async () => {
    const t: DocText = { ...newDocument(), runs: [{ ...N, text: 'Toluene\n' }, { ...N, obj: 1, text: OBJECT_CHAR }, { ...N, text: '\n', cmt: '0' }], paras: [P, P, P], objects: { 1: { kind: 'table', table: tableOf([['a', 'b']]) } }, comments: cmt };
    const { x1, x2, d1, d2 } = await docxTwice(t);
    expect(Object.values(d1.comments ?? {}).map((c) => c.text)).toEqual(['Check transition']);
    expect(commented(d1)).toEqual([OBJECT_CHAR]);
    // (the table and the comment round it the same: the empty paragraph after the table is the one Word ends its text with when opened again)
    const tbl = (x: string) => /<w:tbl>[\s\S]*<\/w:tbl>/.exec(x)![0];
    expect(tbl(x1)).toMatch(/^<w:tbl>[\s\S]*?<w:p><w:pPr>[\s\S]*?<\/w:pPr><w:commentRangeStart w:id="0"\/>/);
    expect(tbl(x2)).toBe(tbl(x1));
    expect(commented(d2)).toEqual([OBJECT_CHAR]);
  });

  // ---- 5: break-only comments, saved, opened and saved again
  it('writes a break-only comment the same on a second save', async () => {
    const t: DocText = { ...newDocument(), runs: [{ ...N, text: 'Benzene' }, { ...N, text: '\n', cmt: '0' }, { ...N, text: 'Toluene' }], paras: [P, P], comments: cmt };
    const { x1, x2, d2 } = await docxTwice(t);
    expect(x2).toBe(x1);
    expect(Object.values(d2.comments ?? {}).map((c) => c.text)).toEqual(['Check transition']);
  });

  it('writes a break-only comment on an empty first paragraph the same on a second save', async () => {
    const t: DocText = { ...newDocument(), runs: [{ ...N, text: '\n', cmt: '0' }, { ...N, text: 'Benzene' }], paras: [P, P], comments: cmt };
    const { x1, x2, d1, d2 } = await docxTwice(t);
    expect(commented(d1)).toEqual(['B']);
    expect(x2).toBe(x1);
    expect(commented(d2)).toEqual(['B']);
  });

  // ---- 3 and 10: the table text budget counts pictures only for the copies repeats make
  const BIG = (() => { const b = new Uint8Array(6_000_000); b.set(PNG_BYTES); return b; })();
  const bigPic = '<draw:frame text:anchor-type="as-char" svg:width="20pt" svg:height="10pt"><draw:image xlink:href="Pictures/big.png"/></draw:frame>';

  it('keeps every row of a table with a large picture in each row', () => {
    const rows = Array.from({ length: 10 }, (_, i) => `<table:table-row><table:table-cell><text:p>Row ${i + 1}</text:p></table:table-cell><table:table-cell><text:p>${bigPic}</text:p></table:table-cell></table:table-row>`).join('');
    const body = `<table:table table:name="T1"><table:table-column table:number-columns-repeated="2"/>${rows}</table:table>`;
    const { doc, warnings } = readOdt(odtFile(body, { 'Pictures/big.png': BIG }));
    expect(tableIn(doc)!.table.rows).toHaveLength(10);
    expect(warnings.join(' ')).not.toMatch(/too much text/);
  }, 30_000); // (about 3 s here; a slow CI runner went past the 5 s default; only the time limit changed, not what it checks)

  it('counts a repeated large picture once for each copy, cutting the copies past the limit', () => {
    const body = `<table:table table:name="T1"><table:table-column table:number-columns-repeated="12"/><table:table-row><table:table-cell table:number-columns-repeated="12"><text:p>${bigPic}</text:p></table:table-cell></table:table-row></table:table>`;
    const { doc, warnings } = readOdt(odtFile(body, { 'Pictures/big.png': BIG }));
    const row = tableIn(doc)!.table.rows[0];
    const kept = row.filter((c) => c.runs.some((r) => r.obj !== undefined));
    // (each copy of 6 MB is 8 million characters as base64: no more than 8 fit in the 64 million)
    expect(kept.length).toBeGreaterThan(1);
    expect(kept.length).toBeLessThan(12);
    expect(warnings.join(' ')).toMatch(/too much text/);
  });

  // ---- 4: package lookups by a picture's name
  it('reads a picture named like an object property as missing, not as a crash', () => {
    const frame = (href: string) => `<draw:frame text:anchor-type="as-char" svg:width="20pt" svg:height="10pt"><draw:image xlink:href="${href}"/></draw:frame>`;
    const body = `<text:p>Benzene${frame('constructor')}${frame('%5F%5Fproto%5F%5F')}${frame('__proto__')}${frame('toString')}</text:p>`;
    const { doc, warnings } = readOdt(odtFile(body));
    expect(Object.values(doc.objects).filter((o) => o.kind === 'picture')).toHaveLength(0);
    expect(warnings.join(' ')).toMatch(/pictures could not be read/);
  });

  // ---- 7: white paragraph shading in a shaded cell
  it('keeps explicit white paragraph shading inside a colored table cell', async () => {
    const tbl = '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid>'
      + '<w:tr><w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="D9E2F3"/></w:tcPr>'
      + '<w:p><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="FFFFFF"/></w:pPr><w:r><w:t>White</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p/>';
    const { doc } = await readDocx(docxFile(tbl));
    const cell = tableIn(doc)!.table.rows[0][0];
    expect(cell.fill).toBe('#d9e2f3');
    expect(cell.paras?.[0]?.shade).toBe('#ffffff');
  });

  // ---- 8 and 11: a list level's text no longer than RTF's 255, its length right when saved again
  /** Each \leveltext's stated length, and the UTF-16 units it holds (\'hh one, \uN? one, any other character one). */
  const levelTexts = (rtf: string) => [...rtf.matchAll(/\{\\leveltext\\'([0-9a-f]{2,})((?:[^;}])*);\}/g)].map((m) => {
    const units = m[2].replace(/\\u-?\d+\?/g, 'u').replace(/\\'[0-9a-f]{2}/g, 'h').replace(/\\([\\{}])/g, '$1').length;
    return { stated: parseInt(m[1], 16), digits: m[1].length, units };
  });
  const levelsRight = (rtf: string) => {
    const all = levelTexts(rtf);
    expect(all.length).toBeGreaterThan(0);
    for (const l of all) { expect(l.digits).toBe(2); expect(l.units).toBe(l.stated); }
  };

  it('writes a list level text longer than 255 cut to 255, the same when saved, opened and saved again', async () => {
    const d = newDocument();
    const scheme = ownSchemeId([{ fmt: 'decimal', text: `%1.${'x'.repeat(300)}` }])!;
    const t: DocText = {
      ...d,
      runs: [{ ...N, text: 'Bulleted\nNumbered\nAfter' }],
      paras: [paraFromStyle(d.styles.Normal, { list: 'bullet', bullet: 'y'.repeat(300) }), paraFromStyle(d.styles.Normal, { list: 'number', scheme }), paraFromStyle(d.styles.Normal, {})],
    };
    const s1 = asLatin1(await writeRtf(t));
    levelsRight(s1);
    expect(s1).toContain(`{\\leveltext\\'ff${'y'.repeat(255)};}`);
    expect(s1).toContain(`{\\leveltext\\'ff\\'00.${'x'.repeat(253)};}`);
    const back = readRtf(rtfBytes(s1)).doc;
    expect(plain(back)).toBe('Bulleted\nNumbered\nAfter');
    expect(back.paras.map((p) => p.list)).toEqual(['bullet', 'number', undefined]);
    const s2 = asLatin1(await writeRtf(back));
    levelsRight(s2);
    expect(readRtf(rtfBytes(s2)).doc.paras.map((p) => p.list)).toEqual(['bullet', 'number', undefined]);
  });

  it('writes emoji list levels with their right lengths when saved, opened and saved again', async () => {
    const d = newDocument();
    const scheme = ownSchemeId([{ fmt: 'decimal', text: '\u{1F539}%1.' }])!;
    const t: DocText = { ...d, runs: [{ ...N, text: 'First bullet\nFirst numbered' }], paras: [paraFromStyle(d.styles.Normal, { list: 'bullet', bullet: '\u{1F539}' }), paraFromStyle(d.styles.Normal, { list: 'number', scheme })] };
    const s1 = asLatin1(await writeRtf(t));
    levelsRight(s1);
    const back = readRtf(rtfBytes(s1)).doc;
    expect(plain(back)).toBe('First bullet\nFirst numbered');
    expect(back.paras.map((p) => p.list)).toEqual(['bullet', 'number']);
    const s2 = asLatin1(await writeRtf(back));
    levelsRight(s2);
    expect(readRtf(rtfBytes(s2)).doc.paras.map((p) => p.list)).toEqual(['bullet', 'number']);
  });

  // ---- 9: a style's own settings ended only by its own group's end
  it('keeps a style\'s number and alignment across a group inside its stylesheet entry', () => {
    const src = '{\\rtf1\\ansi{\\stylesheet{\\s0 Normal;}{\\s2\\qc{\\b} Caption Two;}}\\pard\\s2 Centered\\par\\pard Plain\\par}';
    const { doc } = readRtf(rtfBytes(src));
    expect(doc.paras[0].align).toBe('center');
    expect(doc.paras[1].align ?? 'left').toBe('left');
  });

  // ---- 11: table alignment, saved, opened and saved again
  it('keeps RTF and ODT table alignment when saved, opened and saved again', async () => {
    const d = newDocument();
    const table: TableData = { ...tableOf([['Entry', 'Yield'], ['1', '85%']]), head: 1, align: ['left', 'right'] };
    table.rows[1][0].align = 'center';
    const t: DocText = { ...d, runs: [{ ...N, obj: 1, text: OBJECT_CHAR }], paras: [P], objects: { 1: { kind: 'table', table } } };
    const aligns = (doc: DocText) => tableIn(doc)!.table.rows.map((r) => r.map((c) => c.paras?.[0]?.align ?? 'left'));
    const want = [['left', 'right'], ['center', 'right']];
    const r1 = readRtf(await writeRtf(t)).doc;
    const r2 = readRtf(await writeRtf(r1)).doc;
    expect(aligns(r1)).toEqual(want);
    expect(aligns(r2)).toEqual(want);
    const o1 = readOdt(await writeOdt(t)).doc;
    const o2 = readOdt(await writeOdt(o1)).doc;
    expect(aligns(o1)).toEqual(want);
    expect(aligns(o2)).toEqual(want);
  });
});

describe('outside review of #844', () => {
  const N = runStyleOf(newDocument().styles.Normal);
  const P = paraFromStyle(newDocument().styles.Normal, {});
  const tableOf = (texts: string[][]): TableData => ({ cols: texts[0].map(() => 80), head: 0, lines: 'grid', rows: texts.map((r) => r.map((x) => ({ runs: [{ text: x }] }))) });
  const tableIn = (d: DocText) => Object.values(d.objects).find((o) => o.kind === 'table') as Extract<DocObject, { kind: 'table' }> | undefined;
  const cellText = (c: { runs: { text: string }[] }) => c.runs.map((r) => r.text).join('');
  const docXml = (b: Uint8Array) => strFromU8(unzipSync(b)['word/document.xml']);
  const commented = (d: DocText) => d.runs.filter((r) => r.cmt).map((r) => r.text);
  const cmt = { 0: { author: 'Researcher', date: '2026-01-05T10:00:00Z', text: 'Check transition' } };
  async function docxTwice(t: DocText) {
    const s1 = await writeDocx(t, deps);
    const d1 = (await readDocx(s1)).doc;
    const s2 = await writeDocx(d1, deps);
    const d2 = (await readDocx(s2)).doc;
    return { x1: docXml(s1), x2: docXml(s2), d1, d2 };
  }

  // ---- MEDIUM 1: a row's end costs the same however deep the groups round it
  it('reads many rows inside very deeply nested groups in bounded time', () => {
    const D = 20000, R = 10000;
    const src = '{\\rtf1\\ansi' + '{'.repeat(D) + '\\trowd\\cellx1000' + '\\pard\\intbl a\\cell\\row'.repeat(R) + '}'.repeat(D) + '}';
    const t0 = performance.now();
    const { doc } = readRtf(rtfBytes(src));
    const ms = performance.now() - t0;
    expect(tableIn(doc)!.table.rows.length).toBe(R);
    // (scanning every saved group state at each \row took several seconds here)
    expect(ms).toBeLessThan(1500);
  }, 30000);

  it('still ends a row in the groups round its \\row after the fix', () => {
    const src = '{\\rtf1\\ansi\\trowd\\cellx2000\\pard\\intbl{{a\\cell{\\row}}}after\\par}';
    const { doc } = readRtf(rtfBytes(src));
    expect(tableIn(doc)!.table.rows).toHaveLength(1);
    expect(doc.runs.map((r) => r.text).join('')).toContain('after');
  });

  // ---- MEDIUM 2: repeated cells share their pictures' data, never copy it
  const BIG = (() => { const b = new Uint8Array(3_000_000); b.set(PNG_BYTES); return b; })();
  const bigPic = '<draw:frame text:anchor-type="as-char" svg:width="20pt" svg:height="10pt"><draw:image xlink:href="Pictures/big.png"/></draw:frame>';

  it('shares a repeated picture\'s data between the copies of an ODT cell instead of copying it', () => {
    const spy = vi.spyOn(globalThis, 'structuredClone');
    try {
      const body = `<table:table table:name="T1"><table:table-column table:number-columns-repeated="4"/><table:table-row><table:table-cell table:number-columns-repeated="4"><text:p>${bigPic}</text:p></table:table-cell></table:table-row></table:table>`;
      const { doc } = readOdt(odtFile(body, { 'Pictures/big.png': BIG }));
      const row = tableIn(doc)!.table.rows[0];
      const ids = row.map((c) => c.runs.find((r) => r.obj !== undefined)?.obj);
      expect(new Set(ids).size).toBe(4);
      const srcs = ids.map((id) => (doc.objects[id!] as Extract<DocObject, { kind: 'picture' }>).src);
      expect(srcs.every((s) => s === srcs[0] && s.length > 1_000_000)).toBe(true);
      const big = (v: unknown, d = 0): boolean => typeof v === 'string' ? v.length > 1_000_000 : !!v && typeof v === 'object' && d < 8 && Object.values(v).some((x) => big(x, d + 1));
      expect(spy.mock.calls.filter((c) => big(c[0]))).toHaveLength(0);
    } finally { spy.mockRestore(); }
  });

  it('keeps later ODT cells in their own columns when the text budget cuts a repeated cell', () => {
    const SIX = (() => { const b = new Uint8Array(6_000_000); b.set(PNG_BYTES); return b; })();
    const body = `<table:table table:name="T1"><table:table-column table:number-columns-repeated="13"/><table:table-row><table:table-cell table:number-columns-repeated="12"><text:p>${bigPic}</text:p></table:table-cell><table:table-cell><text:p>Last</text:p></table:table-cell></table:table-row></table:table>`;
    const { doc, warnings } = readOdt(odtFile(body, { 'Pictures/big.png': SIX }));
    const row = tableIn(doc)!.table.rows[0];
    expect(warnings.join(' ')).toMatch(/too much text/);
    expect(row).toHaveLength(13);
    expect(cellText(row[12])).toBe('Last');
  });

  it('bounds the text of many ODT tables that each repeat a picture, counting the whole document', () => {
    const SIX = (() => { const b = new Uint8Array(6_000_000); b.set(PNG_BYTES); return b; })();
    const one = `<table:table table:name="T"><table:table-column table:number-columns-repeated="4"/><table:table-row><table:table-cell table:number-columns-repeated="4"><text:p>${bigPic}</text:p></table:table-cell></table:table-row></table:table>`;
    const { doc, warnings } = readOdt(odtFile(Array.from({ length: 12 }, () => one).join(''), { 'Pictures/big.png': SIX }));
    const tables = Object.values(doc.objects).filter((o): o is Extract<DocObject, { kind: 'table' }> => o.kind === 'table');
    expect(tables).toHaveLength(12);
    const kept = tables.flatMap((t) => t.table.rows.flat()).filter((c) => c.runs.some((r) => r.obj !== undefined)).length;
    // (each table alone fits: 4 copies of 8 million characters; all 12 together, 48 copies, do not)
    expect(kept).toBeLessThan(24);
    // (a table met after the budget is spent still keeps its first row)
    expect(tables.every((t) => t.table.rows.length === 1 && t.table.rows[0].some((c) => c.runs.some((r) => r.obj !== undefined)))).toBe(true);
    expect(warnings.join(' ')).toMatch(/too much text/);
  }, 30_000); // (about 3 s here; a slow CI runner went past the 5 s default)

  // ---- low (incomplete fix): white fill on a nested table's cell inside a shaded cell
  it('keeps a white fill on a nested table cell inside a shaded outer cell', async () => {
    const inner = '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="1000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="1000" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="FFFFFF"/></w:tcPr><w:p><w:r><w:t>Inner</w:t></w:r></w:p></w:tc></w:tr></w:tbl>';
    const tbl = '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid>'
      + `<w:tr><w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="D9E2F3"/></w:tcPr>${inner}<w:p/></w:tc></w:tr></w:tbl><w:p/>`;
    const { doc } = await readDocx(docxFile(tbl));
    const outer = Object.values(doc.objects).filter((o): o is Extract<DocObject, { kind: 'table' }> => o.kind === 'table');
    const fills = outer.map((o) => o.table.rows[0][0].fill).sort();
    expect(fills).toEqual(['#d9e2f3', '#ffffff']);
  });

  it('reads w:shd w:val="nil" with a white fill as no paragraph shading in a shaded cell', async () => {
    const tbl = '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid>'
      + '<w:tr><w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="D9E2F3"/></w:tcPr>'
      + '<w:p><w:pPr><w:shd w:val="nil" w:fill="FFFFFF"/></w:pPr><w:r><w:t>Clear</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p/>';
    const { doc } = await readDocx(docxFile(tbl));
    expect(tableIn(doc)!.table.rows[0][0].paras?.[0]?.shade ?? null).toBeNull();
  });

  // ---- low (incomplete fix): break-only comment in a document with no text
  it('keeps a comment on the only paragraph break of an all-empty document, adding no paragraph', async () => {
    const t: DocText = { ...newDocument(), runs: [{ ...N, text: '\n', cmt: '0' }], paras: [P, P], comments: cmt };
    const { x1, x2, d1, d2 } = await docxTwice(t);
    expect((x1.match(/<w:p[ >/]/g) ?? []).length).toBe(2);
    expect(Object.values(d1.comments ?? {}).map((c) => c.text)).toEqual(['Check transition']);
    expect(commented(d1)).toEqual(['\n']);
    expect(d1.paras).toHaveLength(2);
    expect(x2).toBe(x1);
    expect(commented(d2)).toEqual(['\n']);
  });

  // ---- low: break-only comments and a paragraph holding a contents list and text
  it('writes a break-only comment on a paragraph holding a contents list and text at that paragraph\'s text', async () => {
    const t: DocText = { ...newDocument(), runs: [{ ...N, text: 'Intro' }, { ...N, obj: 1, text: OBJECT_CHAR }, { ...N, text: 'Outro' }, { ...N, text: '\n', cmt: '0' }, { ...N, text: 'Next' }], paras: [P, P], objects: { 1: { kind: 'toc', levels: 2 } }, comments: cmt };
    const { d1 } = await docxTwice(t);
    expect(Object.values(d1.comments ?? {}).map((c) => c.text)).toEqual(['Check transition']);
    expect(commented(d1)).toEqual(['o']);
  });

  it('puts a carried break-only comment on the text of a following paragraph holding a contents list', async () => {
    const t: DocText = { ...newDocument(), runs: [{ ...N, text: '\n', cmt: '0' }, { ...N, text: 'Intro' }, { ...N, obj: 1, text: OBJECT_CHAR }, { ...N, text: '\nNext' }], paras: [P, P, P], objects: { 1: { kind: 'toc', levels: 2 } }, comments: cmt };
    const { d1 } = await docxTwice(t);
    expect(commented(d1)).toEqual(['I']);
  });

  it('puts a carried break-only comment on a following table, as Word reading the file does', async () => {
    const t: DocText = { ...newDocument(), runs: [{ ...N, text: '\n', cmt: '0' }, { ...N, obj: 1, text: OBJECT_CHAR }, { ...N, text: '\nAfter' }], paras: [P, P, P], objects: { 1: { kind: 'table', table: tableOf([['a', 'b']]) } }, comments: cmt };
    const { x1, x2, d1, d2 } = await docxTwice(t);
    expect(commented(d1)).toEqual([OBJECT_CHAR]);
    expect(x2).toBe(x1);
    expect(commented(d2)).toEqual([OBJECT_CHAR]);
  });

  // ---- low: RTF's last paragraph, ended by the file's end, keeps its alignment
  it('keeps the alignment of a last RTF paragraph with a bookmark and no closing \\par', () => {
    const src = '{\\rtf1\\ansi\\pard\\qc Centered{\\*\\bkmkstart mark}{\\*\\bkmkend mark}}';
    const { doc } = readRtf(rtfBytes(src));
    expect(doc.runs.map((r) => r.text).join('')).toContain('Centered');
    expect(doc.paras[doc.paras.length - 1].align).toBe('center');
  });

  // ---- low: a list level's number kept when its literal text is too long
  it('keeps the number placeholder of an RTF list level whose literal prefix is 255 characters or more', async () => {
    const d = newDocument();
    const scheme = ownSchemeId([{ fmt: 'decimal', text: `${'x'.repeat(300)}%1.` }])!;
    const t: DocText = { ...d, runs: [{ ...N, text: 'Numbered' }], paras: [paraFromStyle(d.styles.Normal, { list: 'number', scheme })] };
    const out = asLatin1(await writeRtf(t));
    expect(out).toContain(`{\\leveltext\\'ff${'x'.repeat(254)}\\'00;}{\\levelnumbers\\'ff;}`);
  });
});
