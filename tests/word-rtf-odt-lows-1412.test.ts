// @vitest-environment jsdom
//
// Word, RTF and OpenDocument follow-ups (coordinators batch 1412). Every file is built here in
// code, as Word, LibreOffice and other programs write them (ECMA-376 Part 1; RTF 1.9.1;
// OpenDocument 1.3), not made by any of them.
import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { NS } from '../src/io/ooxml';
import { groupPictures } from '../src/io/docx-read';
import { wordShapePaths } from '../src/io/word-shape-path';
import { readDocx } from '../src/io/docx';
import { writeDocx, type DocxDeps } from '../src/io/docx-write';
import { readRtf, writeRtf } from '../src/io/rtf';
import { readOdt, writeOdt } from '../src/io/odt';
import { indexItems, toaItems } from '../src/document/index-toa';
import { fieldTexts, newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import { writeCfb } from '../src/io/cfb';
import { PASSWORD_NOTE, passwordKind } from '../src/io/ooxml';
import { readDocumentFile } from '../src/io/doc-files';
import { readSheetFile } from '../src/io/sheet-files';
import { readDocx as readSiDocx } from '../src/si/ms-read';
import { htmlToRich } from '../src/text/html';
import * as rt from '../src/richtext';
import { listInfo } from '../src/text/paragraphs';
import type { ParaStyle, TableData } from '../src/model';
import { cropSheetPictures } from '../src/ui/sheet-print';
import { cropPagesForSvg } from '../src/render/svg';
import type { Item } from '../src/render/vector';
import { readFileSync } from 'node:fs';
import type { SheetObject } from '../src/sheet/sheet-objects';

const parse = (s: string) => new DOMParser().parseFromString(s, 'application/xml');
const docxDeps: DocxDeps = { async picture() { return null; } };

describe('Word group with no children\'s place (a:chOff) or no place of its own (a:off)', () => {
  const WP = `xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:a="${NS.a}"`;
  const pic = (x: number) => `<pic:pic><pic:spPr><a:xfrm><a:off x="${x}" y="0"/><a:ext cx="457200" cy="457200"/></a:xfrm></pic:spPr></pic:pic>`;
  const IN = 914400;
  it('places the pictures of an inner group with no a:chOff where they are, as PowerPoint does', () => {
    // (ECMA-376 Part 1, 20.1.7.5 xfrm (group): chOff and chExt map the children's space onto off and ext; with no chOff the
    // children's space starts where the group is, as pptx-read reads it)
    const inner = `<wpg:grpSp><wpg:grpSpPr><a:xfrm><a:off x="${IN}" y="0"/><a:ext cx="${IN}" cy="${IN}"/><a:chExt cx="${IN}" cy="${IN}"/></a:xfrm></wpg:grpSpPr>${pic(IN)}</wpg:grpSp>`;
    const g = parse(`<wpg:wgp ${WP}><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${2 * IN}" cy="${IN}"/><a:chOff x="0" y="0"/><a:chExt cx="${2 * IN}" cy="${IN}"/></a:xfrm></wpg:grpSpPr>${inner}</wpg:wgp>`).documentElement;
    const { found } = groupPictures(g);
    expect(found).toHaveLength(1);
    expect(found[0].x).toBe(IN);
  });
  it('places an inner group with no a:off where its children\'s place says', () => {
    const inner = `<wpg:grpSp><wpg:grpSpPr><a:xfrm><a:ext cx="${IN}" cy="${IN}"/><a:chOff x="${IN}" y="0"/><a:chExt cx="${IN}" cy="${IN}"/></a:xfrm></wpg:grpSpPr>${pic(IN)}</wpg:grpSp>`;
    const g = parse(`<wpg:wgp ${WP}><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${2 * IN}" cy="${IN}"/><a:chOff x="0" y="0"/><a:chExt cx="${2 * IN}" cy="${IN}"/></a:xfrm></wpg:grpSpPr>${inner}</wpg:wgp>`).documentElement;
    expect(groupPictures(g).found[0].x).toBe(IN);
  });
  it('still places one with both as before', () => {
    const inner = `<wpg:grpSp><wpg:grpSpPr><a:xfrm><a:off x="${IN}" y="0"/><a:ext cx="${IN}" cy="${IN}"/><a:chOff x="0" y="0"/><a:chExt cx="${IN}" cy="${IN}"/></a:xfrm></wpg:grpSpPr>${pic(0)}</wpg:grpSp>`;
    const g = parse(`<wpg:wgp ${WP}><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${2 * IN}" cy="${IN}"/><a:chOff x="0" y="0"/><a:chExt cx="${2 * IN}" cy="${IN}"/></a:xfrm></wpg:grpSpPr>${inner}</wpg:wgp>`).documentElement;
    expect(groupPictures(g).found[0].x).toBe(IN);
  });
});

describe('index entries and marked citations in table cells', () => {
  /** A document: a paragraph, a table whose cell marks "benzene" for the index and a citation, an index and a table of authorities. */
  function marked(): DocText {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const p = paraFromStyle(d.styles.Normal, {});
    return {
      ...d,
      runs: [{ ...n, text: 'Before\n' }, objectRun(1, n), { ...n, text: '\nAfter\n' }, objectRun(2, n), { ...n, text: '\n' }, objectRun(3, n)],
      paras: [p, p, p, p, p],
      objects: {
        1: { kind: 'table', table: { cols: [200], rows: [[{ runs: [{ ...n, text: 'Benzene' }], paras: [{ xe: [{ main: 'benzene' }], ta: [{ short: 'Example Act', long: 'Example Act of 1900', cat: 2 }] }] }]] } } as DocText['objects'][number],
        2: { kind: 'index' },
        3: { kind: 'toa', cat: 2 },
      },
    };
  }
  it('lists a cell\'s entry in the index and its citation in the table of authorities, on the table\'s page', () => {
    const t = marked();
    const pageOf = (p: number) => (p === 1 ? '7' : '');
    expect(indexItems(t, pageOf).map((i) => [i.text, i.pages.map((x) => x.label)])).toEqual([['benzene', ['7']]]);
    expect(toaItems(t, 2, pageOf).filter((i) => i.level === 1).map((i) => [i.text, i.pages.map((x) => x.label)])).toEqual([['Example Act of 1900', ['7']]]);
  });
  const cellXe = (d: DocText) => Object.values(d.objects).flatMap((o) => (o.kind === 'table' ? o.table.rows.flatMap((r) => r.flatMap((c) => (c.paras ?? []).flatMap((q) => q?.xe ?? []))) : []));
  it('keeps a cell\'s XE field through a Word save and open', async () => {
    const { doc, warnings } = await readDocx(await writeDocx(marked(), docxDeps));
    expect(cellXe(doc)).toEqual([{ main: 'benzene' }]);
    expect(indexItems(doc, () => '1').map((i) => i.text)).toEqual(['benzene']);
    expect(warnings.join(' ')).not.toMatch(/table cells were left out/);
  });
  it('keeps a cell\'s XE field through an RTF save and open', async () => {
    const back = readRtf(await writeRtf(marked())).doc;
    expect(cellXe(back)).toEqual([{ main: 'benzene' }]);
    expect(indexItems(back, () => '1').map((i) => i.text)).toEqual(['benzene']);
  });
  it('reads an XE field in a cell of an RTF table whose row is defined first (\\trowd before the cells)', () => {
    // (RTF 1.9.1, Table Definitions: \trowd ... \cellx, then the cells' text with \intbl, each ending with \cell, the row with \row)
    const rtf = '{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\pard Before\\par\\trowd\\cellx3000\\pard\\intbl Benzene{\\field{\\*\\fldinst{ XE "benzene" }}{\\fldrslt{}}}\\cell\\row\\pard After\\par}';
    const { doc } = readRtf(new TextEncoder().encode(rtf));
    expect(cellXe(doc)).toEqual([{ main: 'benzene' }]);
  });
  it('Table ▸ Convert to Text keeps a cell\'s entry and citation on its text, and Convert Text to Table puts them back in the cell', async () => {
    const { tableToText, textToTable } = await import('../src/document/table-convert');
    for (const sep of ['tab', 'para'] as const) {
      const flat = tableToText(marked(), 1, sep)!.t;
      const para = flat.paras.findIndex((q) => q?.xe);
      expect(rt.plainText(flat.runs).split('\n')[para]).toBe('Benzene');
      expect(flat.paras[para]).toMatchObject({ xe: [{ main: 'benzene' }], ta: [{ short: 'Example Act' }] });
      expect(indexItems(flat, () => '1').map((i) => i.text)).toEqual(['benzene']);
      const back = textToTable(flat, para, para, { sep, width: 200 }).t;
      expect(cellXe(back)).toEqual([{ main: 'benzene' }]);
      // (each once: not on the table's own paragraph too)
      expect(indexItems(back, () => '1').flatMap((i) => i.pages)).toHaveLength(1);
    }
  });
  it('References ▸ Mark Entry and Mark Citation in a cell list its marks and remove them, in one step of Undo', async () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
    const { DocFile } = await import('../src/document/doc-file');
    const { DocIndexUI } = await import('../src/ui/doc-index-ui');
    const file = new DocFile(marked());
    const said: string[] = [];
    const ui = new DocIndexUI({ file: () => file, flash: (m) => { said.push(m); }, focus() {}, insertObject: () => 0 });
    const cellTa = (d: DocText) => Object.values(d.objects).flatMap((o) => (o.kind === 'table' ? o.table.rows.flatMap((r) => r.flatMap((c) => (c.paras ?? []).flatMap((q) => q?.ta ?? []))) : []));
    file.editCell(1, 0, 0);
    for (const [run, gone] of [[() => ui.markEntry(), cellXe], [() => ui.markCitation(), cellTa]] as const) {
      const done = run();
      await Promise.resolve();
      const dialog = [...document.querySelectorAll<HTMLDialogElement>('dialog.ask')].pop()!;
      expect(dialog.querySelector('[data-field="remove"] .info-icon')?.getAttribute('data-tip')).toMatch(/benzene|Example Act/);
      dialog.querySelector<HTMLFormElement>('form')!.requestSubmit();
      await done;
      expect(gone(file.t)).toEqual([]);
    }
    expect(said.join(' ')).toMatch(/removed from this paragraph/);
    file.endBox();
    file.ed.undo();
    expect(cellXe(file.t)).toEqual([{ main: 'benzene' }]);
    expect(cellTa(file.t)).toHaveLength(1);
  });
});

describe('a Word group opened beside a kept group numbered near the limit', () => {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
    + 'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
    + 'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"';
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
  const E = 12700;
  const pic = (id: number, y: number) => `<pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="Picture ${id}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId5"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
    + `<pic:spPr><a:xfrm><a:off x="0" y="${y * E}"/><a:ext cx="${100 * E}" cy="${40 * E}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>`;
  const group = '<w:p><w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="3" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">'
    + '<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>'
    + `<wp:extent cx="${100 * E}" cy="${100 * E}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapTopAndBottom/><wp:docPr id="3" name="Group 3"/><wp:cNvGraphicFramePr/>`
    + `<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"><wpg:wgp><wpg:cNvGrpSpPr/><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${100 * E}" cy="${100 * E}"/><a:chOff x="0" y="0"/><a:chExt cx="${100 * E}" cy="${100 * E}"/></a:xfrm></wpg:grpSpPr>`
    + pic(31, 0) + pic(32, 60) + '</wpg:wgp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>';
  it('gives the Word group a number below 2^30, not one past the kept group\'s', async () => {
    // (group numbers are 1 up to 2^30, src/group-numbers.ts GROUP_LIMIT; this program's part keeps one at the top)
    const model = JSON.stringify({ app: 'Chem Illustrator', drawings: [], floats: { 99: { group: 2 ** 30 - 1 } } });
    const file = zipSync({
      '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/></Types>'),
      '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}officeDocument" Target="word/document.xml"/></Relationships>`),
      'word/media/image1.png': PNG,
      'customXml/item1.xml': strToU8(`<?xml version="1.0"?><model xmlns="urn:chem-illustrator:document">${model.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</model>`),
      'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId5" Type="${REL}image" Target="media/image1.png"/></Relationships>`),
      'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${group}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>`),
    });
    const { doc } = await readDocx(file);
    const groups = Object.values(doc.objects).flatMap((o) => (o.kind === 'picture' && o.float?.group !== undefined ? [o.float.group] : []));
    expect(groups).toHaveLength(2);
    expect(groups[0]).toBe(groups[1]);
    expect(groups[0]).toBeGreaterThan(0);
    expect(groups[0]).toBeLessThan(2 ** 30);
    expect(groups[0]).not.toBe(2 ** 30 - 1);
  });
});

describe('damaged optional parts of a Word or OpenDocument text', () => {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
  // (an element left open: not well-formed XML, Extensible Markup Language 1.0, 2.1)
  const BAD = '<?xml version="1.0"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style>';
  function wordWith(part: 'styles' | 'numbering' | 'theme', target: string): Uint8Array {
    return zipSync({
      '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>'),
      '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}officeDocument" Target="word/document.xml"/></Relationships>`),
      'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId2" Type="${REL}${part}" Target="${target}"/></Relationships>`),
      [`word/${target}`]: strToU8(BAD),
      'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body><w:p><w:r><w:t>Hello</w:t></w:r></w:p><w:sectPr/></w:body></w:document>`),
    });
  }
  it.each([['styles', 'styles.xml', /styles of this file were damaged/], ['numbering', 'numbering.xml', /list numbering of this file was damaged/], ['theme', 'theme/theme1.xml', /theme of this file \(its theme fonts and colors\) was damaged/]] as const)('reads the text of a Word file whose %s part is damaged, and says so', async (part, target, note) => {
    const { doc, warnings } = await readDocx(wordWith(part, target));
    expect(doc.runs.map((r) => r.text).join('')).toContain('Hello');
    expect(warnings.join(' ')).toMatch(note);
  });
  it('says an OpenDocument text\'s damaged meta.xml was left out', () => {
    const ODF = 'urn:oasis:names:tc:opendocument:xmlns';
    const file = zipSync({
      mimetype: strToU8('application/vnd.oasis.opendocument.text'),
      'content.xml': strToU8(`<?xml version="1.0"?><office:document-content xmlns:office="${ODF}:office:1.0" xmlns:text="${ODF}:text:1.0"><office:body><office:text><text:p>Hello</text:p></office:text></office:body></office:document-content>`),
      'meta.xml': strToU8(`<?xml version="1.0"?><office:document-meta xmlns:office="${ODF}:office:1.0"><office:meta><unclosed></office:meta>`),
    });
    const { doc, warnings } = readOdt(file);
    expect(doc.runs.map((r) => r.text).join('')).toContain('Hello');
    expect(warnings.join(' ')).toMatch(/properties was damaged/);
  });
});

describe('files with a password to open, under any name', () => {
  // (a compound file, [MS-CFB], with a WordDocument stream whose FIB starts with Word 6 and 95's magic number 0xA5DC and has fEncrypted,
  // bit 0x0100 of the flags at offset 0x0A, set, as Word 97's FIB has it, [MS-DOC] 2.5.2 FibBase)
  const word95 = (encrypted: boolean) => { const wd = new Uint8Array(512); wd[0] = 0xdc; wd[1] = 0xa5; wd[0x0b] = encrypted ? 1 : 0; return writeCfb([['WordDocument', wd], ['1Table', new Uint8Array(512)]]); };
  it('says a Word 6 or Word 95 file with a password has one', async () => {
    await expect(readDocumentFile(word95(true), 'old.doc')).rejects.toThrow(PASSWORD_NOTE);
    await expect(readSheetFile(word95(true), 'old.csv', { settled: async () => {} } as never)).rejects.toThrow(PASSWORD_NOTE);
    expect(passwordKind(word95(false))).toBeNull();
  });
  it('says an OpenDocument text with a password, renamed .csv, has one rather than reading its zip as text', async () => {
    // (ODF 1.3 Part 2, 3.3 and 4.8: mimetype first and stored, the manifest giving each encrypted file's encryption-data)
    const ODF = 'urn:oasis:names:tc:opendocument:xmlns';
    const manifest = `<?xml version="1.0"?><manifest:manifest xmlns:manifest="${ODF}:manifest:1.0"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/>`
      + '<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"><manifest:encryption-data manifest:checksum-type="SHA1/1K" manifest:checksum="AAAA"><manifest:algorithm manifest:algorithm-name="Blowfish CFB" manifest:initialisation-vector="AAAA"/></manifest:encryption-data></manifest:file-entry></manifest:manifest>';
    const file = zipSync({ mimetype: [strToU8('application/vnd.oasis.opendocument.text'), { level: 0 }], 'META-INF/manifest.xml': strToU8(manifest), 'content.xml': new Uint8Array(64).fill(7) });
    await expect(readSheetFile(file, 'data.csv', { settled: async () => {} } as never)).rejects.toThrow(/protected with a password/);
  });
  it('says a Supporting Information source .docx with a password has one, not that it is no zip', () => {
    const encrypted = writeCfb([['EncryptionInfo', new Uint8Array(64)], ['EncryptedPackage', new Uint8Array(64)]]);
    const src = readSiDocx('protected.docx', encrypted);
    expect(src.error).toMatch(/protected with a password/);
    expect(src.error).not.toMatch(/BadZipFile/);
  });
});

describe('ODT reader ▸ a drawn shape inside a paragraph', () => {
  const ODF = 'urn:oasis:names:tc:opendocument:xmlns';
  const odt = (body: string) => zipSync({
    mimetype: strToU8('application/vnd.oasis.opendocument.text'),
    'content.xml': strToU8(`<?xml version="1.0"?><office:document-content xmlns:office="${ODF}:office:1.0" xmlns:text="${ODF}:text:1.0" xmlns:draw="${ODF}:drawing:1.0" xmlns:svg="${ODF}:svg-compatible:1.0"><office:body><office:text>${body}</office:text></office:body></office:document-content>`),
  });
  // (ODF 1.3 Part 3, 10.3.2 draw:custom-shape: a shape anchored as a character, its own text in text:p inside it)
  const shape = '<draw:custom-shape text:anchor-type="as-char" svg:width="2cm" svg:height="1cm"><text:p>Shape text</text:p><draw:enhanced-geometry draw:type="rectangle"/></draw:custom-shape>';
  it('leaves the shape\'s own text out of the paragraph, and keeps the paragraph\'s', () => {
    const text = readOdt(odt(`<text:p>Before ${shape} after</text:p>`)).doc.runs.map((r) => r.text).join('');
    expect(text).toContain('Before');
    expect(text).toContain('after');
    expect(text).not.toContain('Shape text');
  });
  // (a 1×1 PNG: PNG Specification, 2nd ed., 5.2 signature, 11.2 IHDR, IDAT, IEND)
  const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
  const odtWith = (body: string) => zipSync({
    mimetype: strToU8('application/vnd.oasis.opendocument.text'),
    'content.xml': strToU8(`<?xml version="1.0"?><office:document-content xmlns:office="${ODF}:office:1.0" xmlns:text="${ODF}:text:1.0" xmlns:draw="${ODF}:drawing:1.0" xmlns:svg="${ODF}:svg-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink"><office:body><office:text>${body}</office:text></office:body></office:document-content>`),
    'Pictures/a.png': PNG,
  });
  // (ODF 1.3 Part 3, 10.3.15 draw:g: a group of shapes, here frames, 10.4.2, a picture and a text box, nested once more)
  const picture = '<draw:frame svg:width="2cm" svg:height="1cm"><draw:image xlink:href="Pictures/a.png"/></draw:frame>';
  const box = '<draw:frame svg:width="3cm" svg:height="1cm"><draw:text-box><text:p>Boxed words</text:p></draw:text-box></draw:frame>';
  it('reads the pictures and text boxes of a group in a paragraph, nested too, and says the other shapes were left out', () => {
    const { doc, warnings } = readOdt(odtWith(`<text:p>A <draw:g text:anchor-type="as-char">${picture}<draw:g>${box}${shape}</draw:g></draw:g> B</text:p>`));
    const kinds = doc.runs.filter((r) => r.obj !== undefined).map((r) => doc.objects[r.obj!]?.kind);
    expect(kinds).toEqual(['picture', 'textbox']);
    const text = doc.runs.map((r) => r.text).join('');
    expect(text).toContain('A ');
    expect(text).toContain(' B');
    expect(text).not.toContain('Shape text');
    expect(JSON.stringify(doc.objects)).toContain('Boxed words');
    expect(warnings.join(' ')).toMatch(/Drawn shapes were left out/);
  });
  it('keeps the link of a drawing\'s link round a picture (draw:a, ODF 1.3 Part 3, 10.4.12)', () => {
    const { doc } = readOdt(odtWith(`<text:p><draw:a xlink:type="simple" xlink:href="https://example.org/a">${picture}</draw:a></text:p>`));
    const run = doc.runs.find((r) => r.obj !== undefined);
    expect(doc.objects[run!.obj!]?.kind).toBe('picture');
    expect(run!.link).toBe('https://example.org/a');
  });
  it('leaves it out of a paragraph nested past the inline limit too', () => {
    const n = 70;
    const text = readOdt(odt(`<text:p>${'<text:span>'.repeat(n)}Deep ${shape} words${'</text:span>'.repeat(n)}</text:p>`)).doc.runs.map((r) => r.text).join('');
    expect(text).toContain('Deep');
    expect(text).not.toContain('Shape text');
  });
});

describe('Copy and paste ▸ a list item of two paragraphs from a web page', () => {
  it('numbers the next item 2, not 1 again, and keeps the second paragraph in the first item', () => {
    // (HTML Living Standard, 4.4.8 the li element: an item's content is flow content, so it can hold several paragraphs; ordinal values go on counting)
    const got = htmlToRich('<ol><li><p>One</p><p>More of one</p></li><li><p>Two</p></li></ol>')!;
    expect(got.runs.map((r) => r.text).join('')).toBe('One\nMore of one\nTwo');
    const info = listInfo(got.paras!);
    expect(got.paras![1]).toMatchObject({ list: 'number', cont: true });
    expect(info[2].n).toBe(2);
  });
  it('carries on an outer item after a list inside it', () => {
    const got = htmlToRich('<ol><li><p>One</p><ul><li>Inner</li></ul><p>Still one</p></li><li>Two</li></ol>')!;
    expect(got.paras![2]).toMatchObject({ list: 'number', cont: true });
    expect(got.paras![2].level).toBeUndefined();
    expect(listInfo(got.paras!)[3].n).toBe(2);
  });
});

describe('lists of numbers and bullets at several levels, through an RTF and a Word save and open', () => {
  /** A document of one paragraph for each item. */
  function listDoc(items: Partial<ParaStyle>[]): DocText {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    return { ...d, runs: items.map((_, i) => ({ ...N, text: `Item ${i}${i < items.length - 1 ? '\n' : ''}` })), paras: items.map((ps) => paraFromStyle(d.styles.Normal, ps)) };
  }
  const markers = (t: Pick<DocText, 'paras'>) => listInfo(t.paras).map((x) => x.marker).join(' ');
  const rtfBack = async (t: DocText) => markers(readRtf(await writeRtf(t)).doc);
  const docxBack = async (t: DocText) => markers((await readDocx(await writeDocx(t, docxDeps))).doc);
  const star: Partial<ParaStyle> = { list: 'bullet', bullet: '★' }, dot = (level: number): Partial<ParaStyle> => ({ list: 'bullet', bullet: '•', level }), num = (level: number): Partial<ParaStyle> => ({ list: 'number', ...(level ? { level } : {}) });
  // (the markers are the ones this program shows for the list, listInfo: each save must give them back as they are)
  it('★, a., b., •, ★, a. comes back with a., not c.: a bulleted item above starts the level again', async () => {
    const t = listDoc([star, num(1), num(1), dot(1), star, num(1)]);
    expect(markers(t)).toBe('★ a. b. • ★ a.');
    expect(await rtfBack(t)).toBe('★ a. b. • ★ a.');
    expect(await docxBack(t)).toBe('★ a. b. • ★ a.');
  });
  it('a., •, ★, i., a. comes back with a. after the deeper item in Word', async () => {
    const t = listDoc([num(1), dot(1), { ...star, level: 1 }, num(2), num(1)]);
    expect(markers(t)).toBe('a. • ★ i. a.');
    expect(await docxBack(t)).toBe(markers(t));
  });
  // (Word only: the RTF writer puts a numbered item after a bullet at its level back in its earlier list, a. bullet b., where this program
  // shows a. again, as tests/outside-fixes-8 has it; which is right is the maintainer's to choose)
  it('comes back from Word as shown for 120 lists of eight items of three kinds at three levels', async () => {
    // (a fixed sequence of pseudo-random lists, a linear congruential generator: the same lists every run)
    let seed = 12345;
    const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const bad: string[] = [];
    for (let k = 0; k < 120; k++) {
      const items = Array.from({ length: 8 }, () => { const kind = Math.floor(rnd() * 3), level = Math.floor(rnd() * 3); return kind === 2 ? num(level) : kind ? dot(level) : { ...star, ...(level ? { level } : {}) }; });
      const t = listDoc(items), want = markers(t);
      const d = await docxBack(t);
      if (d !== want) bad.push(`Word ${want} | ${d}`);
    }
    expect(bad).toEqual([]);
  }, 120_000);
});

describe('Document ▸ a hidden caption number that starts again at each heading (SEQ \\s) with no number kept', () => {
  // (Word's SEQ field, \s n: "resets the sequence number to the heading level following the s", so the first caption after each
  // Heading n is 1 again; Microsoft Support, Field codes: SEQ field)
  function chapters(): DocText {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const seq = { kind: 'seq', name: 'Figure', switches: '\\s 1', text: '', hidden: true } as const;
    const h = paraFromStyle(d.styles.Heading1, { style: 'Heading1' }), p = paraFromStyle(d.styles.Normal, {});
    return {
      ...d,
      runs: [{ ...N, text: 'One\nFigure ' }, objectRun(1, N), { ...N, text: '\nFigure ' }, objectRun(2, N), { ...N, text: '\nTwo\nFigure ' }, objectRun(3, N), { ...N, text: '' }],
      paras: [h, p, p, h, p],
      objects: { 1: { ...seq }, 2: { ...seq }, 3: { ...seq } },
    };
  }
  it('counts 1, 2 in the first chapter and 1 again in the second', () => {
    const numbers = new Map<number, number>();
    fieldTexts(chapters(), undefined, undefined, undefined, numbers);
    expect([numbers.get(1), numbers.get(2), numbers.get(3)]).toEqual([1, 2, 1]);
  });
  it('writes 1 as the hidden number after the second heading in a Word file', async () => {
    const xml = strFromU8(unzipSync(await writeDocx(chapters(), docxDeps))['word/document.xml']);
    const results = [...xml.matchAll(/SEQ Figure \\s 1 [^]*?<w:fldChar w:fldCharType="separate"\/><\/w:r>[^]*?<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]);
    expect(results).toEqual(['1', '2', '1']);
  });
  it('a number that repeats the one before it (\\c) after the second heading shows that number, not 0', () => {
    // (SEQ's \c: "repeats the closest preceding sequence number"; Microsoft Support, Field codes: SEQ field)
    const t = chapters();
    t.objects[3] = { kind: 'seq', name: 'Figure', switches: '\\c \\s 1', text: '' };
    const numbers = new Map<number, number>();
    fieldTexts(t, undefined, undefined, undefined, numbers);
    expect(numbers.get(3)).toBe(2);
  });
});

describe('File ▸ Print of a sheet picture cut on one side and inset far on the other', () => {
  const W = 40, rgba = new Uint8Array(W * W * 4).fill(255);
  const SRC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
  const picture = (crop: SheetObject['crop'], more: Partial<SheetObject> = {}): SheetObject => ({ id: 1, kind: 'picture', at: { row: 0, col: 0, dx: 10, dy: 0 }, w: 300, h: 40, src: SRC, crop, ...more });
  // (99% cut off the left and an inset of twice the picture on the right: the kept 1% would be inset 200 times its own width, past
  // the most a picture may have; the box is 300 wide and the whole picture 300 / (1 - 0.99 + 2) of it, the kept part at its left)
  const far = { l: 0.99, t: 0, r: -2, b: 0 };
  it('prints the cut part where it shows in the box rather than leaving it out', async () => {
    const cut = await cropSheetPictures([picture(far)], async () => ({ w: W, h: W, rgba }));
    expect(cut.missed).toBe(0);
    const o = cut.objects[0];
    expect(o.crop).toBeUndefined();
    const whole = 300 / (1 - 0.99 + 2);
    expect(o.w).toBeCloseTo(whole * 0.01, 6);
    expect(o.at.dx).toBeCloseTo(10, 6);
    expect(o.h).toBeCloseTo(40, 6);
  });
  it('mirrors its place in a box flipped across, and prints a turned one too (batch 1442: where it shows, tests/word-rtf-odt-lows-1442.test.ts)', async () => {
    const flipped = (await cropSheetPictures([picture(far, { flipH: true })], async () => ({ w: W, h: W, rgba }))).objects[0];
    expect(flipped.at.dx + flipped.w).toBeCloseTo(10 + 300, 6);
    const turned = await cropSheetPictures([picture(far, { rot: 30 })], async () => ({ w: W, h: W, rgba }));
    expect(turned.missed).toBe(0);
  });
  it('draws its Crop to Shape and outline round the whole box as shown, not again round the smaller part', async () => {
    const cut = await cropSheetPictures([picture(far, { clip: 'ellipse', line: '#ff0000', lineW: 2 })], async () => ({ w: W, h: W, rgba }));
    expect(cut.missed).toBe(0);
    const [pic, frame] = cut.objects;
    expect(pic.src).toBeTruthy();
    expect(pic.clip).toBeUndefined();
    expect(pic.line).toBeUndefined();
    // (the outline on its own, the whole box and its shape, with no picture)
    expect(frame).toMatchObject({ clip: 'ellipse', line: '#ff0000', lineW: 2, w: 300, h: 40, at: { dx: 10 } });
    expect(frame.src).toBeUndefined();
  });
});

describe('File ▸ Print says how far cutting many cropped pictures has got', () => {
  const W = 40, rgba = new Uint8Array(W * W * 4).fill(255);
  const SRC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
  it('tells how many cropped pictures are cut, one by one within a page, and the end, for slides and documents', async () => {
    const pic = (x: number): Item => ({ kind: 'image', x, y: 0, w: 20, h: 40, src: SRC, crop: { l: 0.5, t: 0, r: 0, b: 0 } } as Item);
    const told: [number, number][] = [];
    // (counted in pictures, as the note says, not in pages: two on the first page)
    await cropPagesForSvg([{ items: [pic(0), pic(30)] }, { items: [] }, { items: [pic(5)] }], async () => ({ w: W, h: W, rgba }), (d, t) => told.push([d, t]));
    expect(told).toEqual([[0, 3], [1, 3], [2, 3], [3, 3]]);
  });
  it('tells each cropped picture of a sheet as it is cut, and the end', async () => {
    const pic = (id: number, crop?: SheetObject['crop']): SheetObject => ({ id, kind: 'picture', at: { row: 0, col: 0, dx: 0, dy: 0 }, w: 80, h: 40, src: SRC, crop });
    const told: [number, number][] = [];
    await cropSheetPictures([pic(1, { l: 0.5, t: 0, r: 0, b: 0 }), pic(2), pic(3, { l: 0, t: 0.25, r: 0, b: 0 })], async () => ({ w: W, h: W, rgba }), null, (d, t) => told.push([d, t]));
    expect(told).toEqual([[0, 2], [1, 2], [2, 2]]);
  });
  it('File ▸ Print passes the progress to every cut, and takes the note down after (main.ts is checked as source: it can\'t be loaded in a test)', () => {
    const main = readFileSync('src/main.ts', 'utf8').replace(/\r\n/g, '\n');
    const at = main.indexOf('function printSource(');
    const p = main.slice(at, main.indexOf('\n}\n', at));
    const cuts = [...p.matchAll(/(cropPagesForSvg|printedObjects)\([^\n]*/g)].map((m) => m[0]);
    expect(cuts.length).toBe(4); // slides, a document, a sheet and an entire workbook
    for (const c of cuts) expect(c).toMatch(/printCutProgress\)\.finally\(endPrintCutProgress\)/);
  });
});

describe('Word ▸ a drawn table\'s cell that Word changed keeps the small capitals and highlight of its other words', () => {
  const tableOfDoc = (d: DocText): TableData | undefined => {
    const o = Object.values(d.objects).find((x) => x.kind === 'drawing');
    return o?.kind === 'drawing' ? o.contents.shapes.find((x) => x.kind === 'table')?.table : undefined;
  };
  it('reads back small caps, all caps and a highlight on the words Word left alone', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const table: TableData = { cols: [80, 40], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'Abc', smallCaps: true }, { text: ' Def', allCaps: true }, { text: ' marked', highlight: '#ffff00' }, { text: ' and more' }] }, { runs: [{ text: 'B' }] }]] };
    const contents = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 1, kind: 'table' as const, x1: 0, y1: 0, x2: 120, y2: 40, table }] };
    const t: DocText = { ...d, objects: { 1: { kind: 'drawing', contents } }, runs: [objectRun(1, N), { ...N, text: '\n' }], paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, {})] };
    const files = unzipSync(await writeDocx(t, docxDeps));
    // (Word changed the cell's last words)
    const xml = strFromU8(files['word/document.xml']);
    expect(xml).toContain('> and more</w:t>');
    files['word/document.xml'] = strToU8(xml.replace('> and more</w:t>', '> and less</w:t>'));
    const back = tableOfDoc((await readDocx(zipSync(files))).doc);
    const runs = back?.rows[0][0].runs ?? [];
    expect(runs.map((r) => r.text).join('')).toBe('Abc Def marked and less');
    expect(runs.find((r) => r.text.includes('Abc'))?.smallCaps).toBe(true);
    expect(runs.find((r) => r.text.includes('Def'))?.allCaps).toBe(true);
    expect(runs.find((r) => r.text.includes('marked'))?.highlight).toBe('#ffff00');
  });
});

describe('Word ▸ a closed freeform with more points than are read keeps its whole outline', () => {
  it('keeps the far side of a circle of 120,000 points, not a chord across the part past the limit', () => {
    // (a:custGeom's a:path, ECMA-376 Part 1, 20.1.9.15: a circle of radius 40 about (50, 50) in a 100-unit box, as lnTo steps)
    const n = 120000;
    let pts = '';
    for (let i = 1; i <= n; i++) {
      const a = (2 * Math.PI * i) / n;
      pts += `<a:lnTo><a:pt x="${Math.round(50000 + 40000 * Math.cos(a))}" y="${Math.round(50000 + 40000 * Math.sin(a))}"/></a:lnTo>`;
    }
    const spPr = parse(`<wps:spPr xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:a="${NS.a}"><a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst>`
      + `<a:path w="100000" h="100000"><a:moveTo><a:pt x="90000" y="50000"/></a:moveTo>${pts}<a:close/></a:path></a:pathLst></a:custGeom></wps:spPr>`).documentElement;
    const paths = wordShapePaths(spPr, 100, 100, { w: 100000, h: 100000 });
    expect(paths).not.toBeNull();
    expect(paths!.cut).toBe(true);
    expect(paths!).toHaveLength(1);
    expect(paths![0].closed).toBe(true);
    expect(paths![0].pts.length).toBeLessThanOrEqual(100000);
    // (a point of the circle near 330°, where the first 100,000 points read, a little over a quarter of the way round, never reach)
    const want = { x: 50 + 40 * Math.cos((330 * Math.PI) / 180), y: 50 + 40 * Math.sin((330 * Math.PI) / 180) };
    expect(paths![0].pts.reduce((m, p) => Math.min(m, Math.hypot(p.x - want.x, p.y - want.y)), Infinity)).toBeLessThan(0.5);
  }, 60_000);
  const circle = (n: number, r: number) => {
    let pts = '';
    for (let i = 1; i <= n; i++) {
      const a = (2 * Math.PI * i) / n;
      pts += `<a:lnTo><a:pt x="${Math.round(50000 + r * Math.cos(a))}" y="${Math.round(50000 + r * Math.sin(a))}"/></a:lnTo>`;
    }
    return `<a:moveTo><a:pt x="${50000 + r}" y="50000"/></a:moveTo>${pts}<a:close/>`;
  };
  const shapeOf = (paths: string) => parse(`<wps:spPr xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:a="${NS.a}"><a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst>`
    + `<a:path w="100000" h="100000">${paths}</a:path></a:pathLst></a:custGeom></wps:spPr>`).documentElement;
  // (the longest straight edge between the ends of a path's segments: a start, then three points to each)
  const longest = (pts: { x: number; y: number }[]) => { let m = 0; for (let i = 3; i < pts.length; i += 3) m = Math.max(m, Math.hypot(pts[i].x - pts[i - 3].x, pts[i].y - pts[i - 3].y)); return m; };
  it('thins a circle of 250,000 points evenly, its start no coarser than its end', () => {
    const got = wordShapePaths(shapeOf(circle(250000, 40000)), 100, 100, { w: 100000, h: 100000 })!;
    expect(got.cut).toBe(true);
    const pts = got[0].pts;
    expect(pts.length).toBeLessThanOrEqual(100000);
    // (250,000 segments round a circle of radius 40 kept as at least 25,000 even ones: no edge longer than a 25,000-gon's, 2π·40 / 25,000 ≈ 0.01)
    expect(longest(pts)).toBeLessThan(0.02);
  }, 60_000);
  it('thins a later closed path to the little room left, rather than cutting it with a chord', () => {
    // (a first path of 33,166 straight segments, 99,499 points, then a circle of 10,000 points: about 500 points of room for it)
    const first = '<a:moveTo><a:pt x="0" y="0"/></a:moveTo>' + Array.from({ length: 33166 }, (_, i) => `<a:lnTo><a:pt x="${(i % 2) * 100}" y="${i}"/></a:lnTo>`).join('');
    const got = wordShapePaths(shapeOf(first + circle(10000, 40000)), 100, 100, { w: 100000, h: 100000 })!;
    expect(got.cut).toBe(true);
    expect(got).toHaveLength(2);
    expect(got[0].pts.length + got[1].pts.length).toBeLessThanOrEqual(100000);
    expect(got[1].closed).toBe(true);
    // (the circle's whole run is kept: a point near 330°, past where a cut 500 points in would end, is near one kept)
    const want = { x: 50 + 40 * Math.cos((330 * Math.PI) / 180), y: 50 + 40 * Math.sin((330 * Math.PI) / 180) };
    expect(got[1].pts.reduce((m, p) => Math.min(m, Math.hypot(p.x - want.x, p.y - want.y)), Infinity)).toBeLessThan(1);
    expect(longest(got[1].pts)).toBeLessThan(2);
  }, 60_000);
});

describe('Cropped pictures in drawings saved for PowerPoint and Word', () => {
  // a 4 x 1 pixel picture, its outer quarters cropped away: the SVG Office shows holds only the middle
  const SRC = 'data:image/png;base64,AAAA';
  const cropped = async () => {
    const { Doc } = await import('../src/model');
    const d = new Doc();
    d.edit('pic', () => d.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 40, y2: 20, src: SRC, px: { w: 4, h: 1 }, crop: { l: 0.25, t: 0, r: 0.25, b: 0 } } as never));
    return d;
  };
  const deps = (pixels: (src: string) => Promise<{ w: number; h: number; rgba: Uint8Array } | null>) => ({
    png: async () => new Uint8Array([1]), svgToPng: async () => new Uint8Array([1]), chemdraw: () => false, pixels,
  });
  const four = async () => ({ w: 4, h: 1, rgba: new Uint8Array(16).fill(200) });
  it('a slide\'s picture leaves the cut-away part out of the SVG', async () => {
    const { pptxOptionsWith } = await import('../src/io/office-options');
    const got = await pptxOptionsWith(deps(four)).picture(await cropped());
    expect(got!.svg).not.toContain(SRC);
    expect(got!.svg).toContain('data:image/png;base64,');
    expect(got!.svg).not.toContain('clip-path');
  });
  it('a Word figure\'s picture leaves it out too, and one that can\'t be read stays whole under its clip', async () => {
    const { docxDepsWith } = await import('../src/io/office-options');
    const d = await cropped();
    const got = await docxDepsWith(deps(four)).picture(d.contents(), d.style);
    expect(got!.svg).not.toContain(SRC);
    const kept = await docxDepsWith(deps(async () => null)).picture(d.contents(), d.style);
    expect(kept!.svg).toContain(SRC);
  });
  it('says, when saved, that the drawing kept for editing still holds the whole picture, or that one could not be cut', async () => {
    const { pptxOptionsWith, docxDepsWith, CROP_KEPT_NOTE, CROP_MISSED_NOTE } = await import('../src/io/office-options');
    const d = await cropped();
    expect((await pptxOptionsWith(deps(four)).picture(d))!.note).toBe(CROP_KEPT_NOTE);
    expect((await pptxOptionsWith(deps(async () => null)).picture(d))!.note).toBe(CROP_MISSED_NOTE);
    // (a Word file: the figure's note is passed on to the save's notes)
    const base = newDocument();
    const n = runStyleOf(base.styles.Normal);
    const t: DocText = { ...base, drawingStyle: { ...d.style }, runs: [objectRun(1, n)], paras: [paraFromStyle(base.styles.Normal, {})], objects: { 1: { kind: 'drawing', contents: d.contents() } } };
    const said: string[] = [];
    await writeDocx(t, { ...docxDepsWith(deps(four)), warn: (w) => { said.push(w); } });
    expect(said).toContain(CROP_KEPT_NOTE);
    // (a deck: a drawing's note is said once in the save's notes, however often the picture is used)
    const { writePptx } = await import('../src/io/pptx-write');
    const { defaultMaster, WIDE } = await import('../src/deck/deck');
    const { Doc } = await import('../src/model');
    const notes: string[] = [];
    const slide = () => { const s = new Doc(); s.edit('a', () => s.addAtom(10, 10)); return s; };
    await writePptx({ size: WIDE, master: defaultMaster(), slides: [{ layout: 'blank', doc: slide(), notes: '' }, { layout: 'blank', doc: slide(), notes: '' }] }, {
      async picture() { return { svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', png: new Uint8Array([1]), box: { x1: 0, y1: 0, x2: 20, y2: 20 }, note: CROP_KEPT_NOTE }; },
      async svgToPng() { return new Uint8Array([1]); }, notes,
    });
    expect(notes.filter((x) => x === CROP_KEPT_NOTE)).toHaveLength(1);
  });
});
