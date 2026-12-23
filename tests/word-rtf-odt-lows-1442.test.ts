// @vitest-environment jsdom
//
// Word, RTF and OpenDocument low follow-ups (coordinators batch 1442). Every file is built here in
// code, as the specifications describe them (ECMA-376 Part 1; OpenDocument 1.3; PKWARE's APPNOTE.TXT
// for the zip layout), not made by any program.
import { describe, it, expect, vi } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';

vi.mock('../src/io/files', async (orig) => ({
  ...(await orig<typeof import('../src/io/files')>()),
  showError: async (m: string) => { throw new Error(m); },
}));

import { odfWithPassword } from '../src/io/ooxml';
import { isOdt } from '../src/io/doc-sniff';
import { isOds } from '../src/io/sheet-sniff';
import { readDocumentFile } from '../src/io/doc-files';
import { readSheetFile } from '../src/io/sheet-files';
import { readDocx } from '../src/io/docx';
import { readReportBytes, reportListing, listingFailed } from '../src/si/ms-reports';
import { writeDocx } from '../src/io/docx-write';
import { readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';
import { Workbook } from '../src/sheet/workbook';
import { foundInFile } from '../src/library/structures';
import { indexItems, toaItems } from '../src/document/index-toa';
import { newDocument, objectRun, runStyleOf, type DocText } from '../src/document/document';
import { cropSheetPictures, onPrintedPage } from '../src/ui/sheet-print';
import type { SheetObject } from '../src/sheet/sheet-objects';
import { Doc } from '../src/model';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import { readFileSync } from 'node:fs';

const ODF = 'urn:oasis:names:tc:opendocument:xmlns';
// (ODF 1.3 Part 2, 3.3 and 4.8: mimetype first and stored, the manifest giving each encrypted file's encryption-data)
const manifest = (type: string) => `<?xml version="1.0"?><manifest:manifest xmlns:manifest="${ODF}:manifest:1.0"><manifest:file-entry manifest:full-path="/" manifest:media-type="${type}"/>`
  + '<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"><manifest:encryption-data manifest:checksum-type="SHA1/1K" manifest:checksum="AAAA"><manifest:algorithm manifest:algorithm-name="Blowfish CFB" manifest:initialisation-vector="AAAA"/></manifest:encryption-data></manifest:file-entry></manifest:manifest>';
const encrypted = (type: string) => zipSync({ mimetype: [strToU8(type), { level: 0 }], 'META-INF/manifest.xml': strToU8(manifest(type)), 'content.xml': new Uint8Array(64).fill(7) });

/**
 * The zip with an extra field of `n` bytes put in its first local file header (APPNOTE.TXT 4.3.7: its length at offset 28, the field
 * after the name), as zip programs write one (a time stamp, a Unicode path), and every offset after it moved by as much
 * (4.3.12 central directory: the local header's offset at 42; 4.3.16 end of central directory: the directory's offset at 16).
 */
function withExtra(zip: Uint8Array, n: number): Uint8Array {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const nameLen = v.getUint16(26, true);
  const out = new Uint8Array(zip.length + n);
  out.set(zip.subarray(0, 30 + nameLen));
  out.set(zip.subarray(30 + nameLen), 30 + nameLen + n);
  const o = new DataView(out.buffer);
  o.setUint16(28, n, true);
  // (the extra field: a header id and its length, then zeros; APPNOTE.TXT 4.5.1)
  o.setUint16(30 + nameLen, 0x5455, true);
  o.setUint16(32 + nameLen, n - 4, true);
  const end = out.length - 22;
  const cd = o.getUint32(end + 16, true) + n;
  o.setUint32(end + 16, cd, true);
  for (let at = cd, k = 0; k < o.getUint16(end + 10, true); k++) {
    const off = o.getUint32(at + 42, true);
    if (off > 0) o.setUint32(at + 42, off + n, true);
    at += 46 + o.getUint16(at + 28, true) + o.getUint16(at + 30, true) + o.getUint16(at + 32, true);
  }
  return out;
}

describe('OpenDocument files whose first zip entry has an extra field, or is not mimetype', () => {
  it('finds the media type past the extra field, for the password check and for telling a text or a spreadsheet', () => {
    const text = withExtra(encrypted('application/vnd.oasis.opendocument.text'), 12);
    expect(odfWithPassword(text)).toBe(true);
    expect(isOdt(text)).toBe(true);
    expect(isOds(withExtra(encrypted('application/vnd.oasis.opendocument.spreadsheet'), 9))).toBe(true);
  });
  it('says an encrypted text with an extra field, renamed .csv, has a password rather than reading its zip as text', async () => {
    const file = withExtra(encrypted('application/vnd.oasis.opendocument.text'), 12);
    await expect(readSheetFile(file, 'data.csv', { settled: async () => {} } as never)).rejects.toThrow(/protected with a password/);
    await expect(readDocumentFile(file, 'data.docx')).rejects.toThrow(/protected with a password/);
  });
  it('finds a password in one whose mimetype is not its first entry', () => {
    const type = 'application/vnd.oasis.opendocument.text';
    const file = zipSync({ 'META-INF/manifest.xml': strToU8(manifest(type)), mimetype: [strToU8(type), { level: 0 }], 'content.xml': new Uint8Array(64).fill(7) });
    expect(odfWithPassword(file)).toBe(true);
    // (a zip with no mimetype at all is no OpenDocument file, whatever its manifest says)
    expect(odfWithPassword(zipSync({ 'META-INF/manifest.xml': strToU8(manifest(type)) }))).toBe(false);
  });
  it('reads a plain OpenDocument text with an extra field, under a Word name', async () => {
    const plain = zipSync({
      mimetype: [strToU8('application/vnd.oasis.opendocument.text'), { level: 0 }],
      'content.xml': strToU8(`<?xml version="1.0"?><office:document-content xmlns:office="${ODF}:office:1.0" xmlns:text="${ODF}:text:1.0"><office:body><office:text><text:p>Hello</text:p></office:text></office:body></office:document-content>`),
    });
    const { doc } = await readDocumentFile(withExtra(plain, 8), 'renamed.docx');
    expect(doc.runs.map((r) => r.text).join('')).toContain('Hello');
  });
});

/**
 * The zip as a program that streams its output writes its first entry: general purpose flag bit 3 set, and the CRC and both sizes
 * zero in the local header, given after the data instead (APPNOTE.TXT 4.3.7, 4.3.9 and 4.4.4; the central directory keeps them).
 */
function streamed(zip: Uint8Array): Uint8Array {
  const out = zip.slice();
  out[6] |= 8;
  out.fill(0, 14, 26);
  return out;
}

describe('OpenDocument files written by a zip program that streams, its first entry\'s sizes given after its data', () => {
  it('still tells a text and a spreadsheet, from the central directory', () => {
    const text = streamed(encrypted('application/vnd.oasis.opendocument.text'));
    expect(isOdt(text)).toBe(true);
    expect(isOds(text)).toBe(false);
    expect(isOds(streamed(encrypted('application/vnd.oasis.opendocument.spreadsheet')))).toBe(true);
    expect(odfWithPassword(text)).toBe(true);
  });
  it('still tells a text cut short, with no central directory, by reading the type up to the next zip header', () => {
    const text = streamed(encrypted('application/vnd.oasis.opendocument.text'));
    // (the next entry's local header, PK\x03\x04, follows the type's 39 characters)
    expect(isOdt(text.subarray(0, 30 + 8 + 39 + 30))).toBe(true);
  });
});

describe('opening an OpenDocument file with a password from File ▸ Open, and as a Supporting Information report', () => {
  function workspace() {
    const hooks: WorkspaceHooks = {
      leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
      pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
      measure: (t: string, s: number) => t.length * s * 0.5,
      sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
      documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array() },
    };
    return new Workspace(new Doc(), hooks);
  }
  it('says a presentation with a password has one, not that it is damaged', async () => {
    const file = encrypted('application/vnd.oasis.opendocument.presentation');
    await expect(workspace().openBytes(file, 'talk.odp')).rejects.toThrow(/protected with a password/);
  });
  it('says a report with a password has one, under any name', () => {
    expect(readReportBytes(encrypted('application/vnd.oasis.opendocument.spreadsheet'), 'peaks.xlsx').message).toMatch(/protected with a password/);
    expect(readReportBytes(encrypted('application/vnd.oasis.opendocument.text'), 'peaks.csv').message).toMatch(/protected with a password/);
  });
  it('prints a note that a report with a password has one, under any name, in the printed listing, not its zip\'s bytes', () => {
    for (const name of ['peaks.csv', 'peaks.xlsx', 'peaks.txt']) {
      const [lines, left] = reportListing(encrypted('application/vnd.oasis.opendocument.spreadsheet'), name);
      expect(listingFailed(lines)).toBe(true);
      expect(lines[0]).toMatch(/protected with a password/);
      expect(left).toBe(0);
    }
  });
  it('File ▸ Find Structure in Files says an OpenDocument file with a password, under an Office name, has one', async () => {
    const file = encrypted('application/vnd.oasis.opendocument.presentation');
    await expect(foundInFile(file, 'talk.pptx', { slides: async () => { throw new Error('damaged'); } } as never)).rejects.toThrow(/protected with a password/);
  });
});

describe('Excel files with a damaged theme or styles part', () => {
  const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => new Uint8Array() };
  // (an element left open: not well-formed XML, Extensible Markup Language 1.0, 2.1; ECMA-376 Part 1, 18.8 styles and 20.1.6 theme,
  // and the threaded comments' person list, [MS-XLSX] 2.1.5, each found through the workbook's relationships, Part 2, 9.3)
  it.each([
    ['styles.xml', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles', /cell styles of this file .* were damaged/],
    ['theme/theme1.xml', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme', /theme of this file .* was damaged/],
    ['persons/person.xml', 'http://schemas.microsoft.com/office/2017/10/relationships/person', /people who wrote this file's threaded comments was damaged/],
  ] as const)('opens a workbook whose %s part is damaged, with its cells, and says so', async (part, rel, note) => {
    const wb = new Workbook(['Sheet1']);
    wb.build(() => wb.sheet.setInput(0, 0, 'Benzene'));
    const files = unzipSync(await writeXlsx(wb, pictures));
    const rels = 'xl/_rels/workbook.xml.rels';
    const had = strFromU8(files[rels]);
    if (!had.includes(`Type="${rel}"`)) files[rels] = strToU8(had.replace('</Relationships>', `<Relationship Id="rIdBad" Type="${rel}" Target="${part}"/></Relationships>`));
    const path = `xl/${part}`;
    files[path] = strToU8(`<?xml version="1.0"?><root><unclosed>`);
    const { book, warnings } = await readXlsx(zipSync(files));
    expect(book.sheet.cell(0, 0)?.input ?? book.sheet.cell(0, 0)?.value).toBe('Benzene');
    expect(warnings.join(' ')).toMatch(note);
  });
});

describe('Word files with a damaged footnotes, comments, header or font part', () => {
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  // (an element left open: not well-formed XML, Extensible Markup Language 1.0, 2.1)
  const bad = (root: string) => `<?xml version="1.0"?><w:${root} ${W}><w:unclosed>`;
  // (ECMA-376 Part 1: 17.11.13 footnoteReference, 17.13.4.5 commentReference, 17.10.5 headerReference, 17.8.3.11 fonts)
  function wordWith(rel: string, target: string, root: string): Uint8Array {
    return zipSync({
      '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>'),
      '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}officeDocument" Target="word/document.xml"/></Relationships>`),
      'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId2" Type="${REL}${rel}" Target="${target}"/></Relationships>`),
      [`word/${target}`]: strToU8(bad(root)),
      'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body><w:p><w:commentRangeStart w:id="0"/><w:r><w:t>Hello</w:t></w:r><w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r><w:r><w:footnoteReference w:id="1"/></w:r></w:p>`
        + `<w:sectPr>${rel === 'header' ? '<w:headerReference w:type="default" r:id="rId2"/><w:footerReference w:type="default" r:id="rId2"/>' : ''}</w:sectPr></w:body></w:document>`),
    });
  }
  it.each([
    ['footnotes', 'footnotes.xml', 'footnotes', /footnotes or endnotes of this file were damaged/],
    ['comments', 'comments.xml', 'comments', /comments of this file .* were damaged/],
    ['header', 'header1.xml', 'hdr', /header or footer of this file was damaged/],
    ['fontTable', 'fontTable.xml', 'fonts', /font list of this file was damaged/],
  ] as const)('reads the text of a Word file whose %s part is damaged, and says so', async (rel, target, root, note) => {
    const { doc, warnings } = await readDocx(wordWith(rel, target, root));
    expect(doc.runs.map((r) => r.text).join('')).toContain('Hello');
    expect(warnings.join(' ')).toMatch(note);
  });
});

describe('Index and table of authorities ▸ marks in text boxes and notes, and in tables inside them', () => {
  function marked(): DocText {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const cell = { runs: [{ text: 'Benzene' }], paras: [{ xe: [{ main: 'benzene' }], ta: [{ short: 'Example Act', long: 'Example Act', cat: 1 }] }] };
    return {
      ...d,
      runs: [{ ...N, text: 'Before ' }, objectRun(1, N), { ...N, text: ' after ' }, objectRun(3, N), { ...N, text: '' }],
      paras: [{}],
      objects: {
        // (a text box holding a table whose cell has an entry and a citation, and an entry on its own paragraph)
        1: { kind: 'textbox', runs: [{ text: 'In the box ' }, { text: '￼', obj: 2 }], paras: [{ xe: [{ main: 'toluene' }] }], w: 200, float: { x: 0, y: 0, wrap: 'square' } } as never,
        2: { kind: 'table', table: { cols: [100], rows: [[cell]] } } as never,
        // (a footnote with an entry)
        3: { kind: 'note', runs: [{ text: 'A note' }], paras: [{ xe: [{ main: 'xylene' }] }] },
      },
    } as DocText;
  }
  it('lists the entries in a text box, in a table in it and in a note', () => {
    expect(indexItems(marked(), () => '1').map((i) => i.text).sort()).toEqual(['benzene', 'toluene', 'xylene']);
  });
  it('lists the citation in a table in a text box', () => {
    expect(toaItems(marked(), 0, () => '1').map((i) => i.text).join(' ')).toMatch(/Example Act/);
  });
  it('keeps a note\'s entries and citations when saved as a Word file', async () => {
    const back = (await readDocx(await writeDocx(marked(), { async picture() { return null; } }))).doc;
    expect(indexItems(back, () => '1').map((i) => i.text)).toContain('xylene');
    const note = Object.values(back.objects).find((o) => o?.kind === 'note');
    expect(note && note.kind === 'note' ? note.paras?.flatMap((q) => q?.xe ?? []) : []).toEqual([{ main: 'xylene' }]);
  });
  it('References ▸ Mark Entry in a text box lists its paragraph\'s entries and removes them, in one step of Undo', async () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
    const { DocFile } = await import('../src/document/doc-file');
    const { DocIndexUI } = await import('../src/ui/doc-index-ui');
    const file = new DocFile(marked());
    const said: string[] = [];
    const ui = new DocIndexUI({ file: () => file, flash: (m) => { said.push(m); }, focus() {}, insertObject: () => 0 });
    const boxXe = (d: DocText) => { const o = d.objects[1]; return o?.kind === 'textbox' ? (o.paras ?? []).flatMap((q) => q?.xe ?? []) : []; };
    file.editBox(1);
    const done = ui.markEntry();
    await Promise.resolve();
    const dialog = [...document.querySelectorAll<HTMLDialogElement>('dialog.ask')].pop()!;
    expect(dialog.querySelector('[data-field="remove"] .info-icon')?.getAttribute('data-tip')).toMatch(/toluene/);
    dialog.querySelector<HTMLFormElement>('form')!.requestSubmit();
    await done;
    expect(boxXe(file.t)).toEqual([]);
    expect(said.join(' ')).toMatch(/removed from this paragraph/);
    file.endBox();
    file.ed.undo();
    expect(boxXe(file.t)).toEqual([{ main: 'toluene' }]);
  });
});

describe('File ▸ Print of a turned sheet picture cut on one side and inset far on the other', () => {
  const W = 40, rgba = new Uint8Array(W * W * 4).fill(255);
  const SRC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
  const picture = (more: Partial<SheetObject>): SheetObject => ({ id: 1, kind: 'picture', at: { row: 0, col: 0, dx: 10, dy: 0 }, w: 300, h: 40, src: SRC, crop: { l: 0.99, t: 0, r: -2, b: 0 }, ...more });
  // (the box turned by `rot` about its middle: a point x, y of the box in its own frame lands at the middle plus the turned
  // offset, the SVG rotate(a cx cy) of the drawing; SVG 1.1, 7.6 the transform attribute)
  const shownAt = (o: SheetObject, x: number, y: number) => {
    const a = ((o.rot ?? 0) * Math.PI) / 180, cx = o.w / 2, cy = o.h / 2;
    return { x: o.at.dx + cx + (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a), y: o.at.dy + cy + (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a) };
  };
  it.each([90, 30, -45])('prints the cut part where it shows in a box turned %i°, turned as much, rather than leaving it out', async (rot) => {
    const o = picture({ rot });
    const cut = await cropSheetPictures([o], async () => ({ w: W, h: W, rgba }));
    expect(cut.missed).toBe(0);
    const p = cut.objects[0];
    expect(p.rot).toBe(rot);
    // (the part kept is at the box's left, the whole picture 300 / (1 - 0.99 + 2) wide and 1% of it kept)
    const kept = (300 / (1 - 0.99 + 2)) * 0.01;
    expect(p.w).toBeCloseTo(kept, 6);
    const want = shownAt(o, kept / 2, 20), got = shownAt(p, p.w / 2, p.h / 2);
    expect(got.x).toBeCloseTo(want.x, 6);
    expect(got.y).toBeCloseTo(want.y, 6);
  });
});

describe('File ▸ Print of a turned sheet picture whose part kept lands off the pages printed', () => {
  const W = 40, rgba = new Uint8Array(W * W * 4).fill(255);
  const SRC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
  const picture = (rot: number): SheetObject => ({ id: 1, kind: 'picture', at: { row: 0, col: 0, dx: 10, dy: 0 }, w: 300, h: 40, src: SRC, crop: { l: 0.99, t: 0, r: -2, b: 0 }, rot });
  const deps = { cellHtml: () => ({ attrs: '', body: '' }), rowHeight: () => 20 };
  it.each([270, 90])('counts it as left out when turned %i°, so the person is told', async (rot) => {
    const wb = new Workbook(['Sheet1']);
    wb.build(() => wb.sheet.setInput(0, 0, 'x'));
    wb.sheet.objects = [picture(rot)];
    // (a print area of the two rows: with none, the pages reach down to the turned box's corners, as below)
    wb.sheet.pageSetup = { ...wb.sheet.pageSetup, printArea: [{ r1: 0, c1: 0, r2: 1, c2: 5 }] } as typeof wb.sheet.pageSetup;
    // (the part kept, at the box's left, turned a quarter about the box's middle, lands about 149 points below or above it,
    // past the two rows the 40-point box covers)
    const cut = await cropSheetPictures(wb.sheet.objects, async () => ({ w: W, h: W, rgba }), wb.sheet, undefined, onPrintedPage(wb.sheet, deps, { file: '' }));
    expect(cut.missed).toBe(1);
    expect(cut.objects).toEqual([]);
  });
  it('prints it with no print area when it lands below: the pages reach down to it', async () => {
    const wb = new Workbook(['Sheet1']);
    wb.build(() => wb.sheet.setInput(0, 0, 'x'));
    wb.sheet.objects = [picture(270)];
    const cut = await cropSheetPictures(wb.sheet.objects, async () => ({ w: W, h: W, rgba }), wb.sheet, undefined, onPrintedPage(wb.sheet, deps, { file: '' }));
    expect(cut.missed).toBe(0);
    expect(cut.objects).toHaveLength(1);
  });
  it('places one with an angle that is not a number unturned, as it is drawn, not at no place', async () => {
    const at = async (rot: number) => (await cropSheetPictures([picture(rot)], async () => ({ w: W, h: W, rgba }))).objects[0].at;
    const plain = await at(0);
    for (const rot of [NaN, Infinity]) expect(await at(rot)).toEqual(plain);
  });
});

describe('File ▸ Export ▸ Export PDF says how far cutting many cropped pictures has got', () => {
  it('passes the progress to the cut, and takes the note down after (main.ts is checked as source: it can\'t be loaded in a test)', () => {
    const main = readFileSync('src/main.ts', 'utf8').replace(/\r\n/g, '\n');
    const at = main.indexOf('cropPagesForSvg(pages', main.indexOf('const target = await saveFileDialog(withExtension(name, PDF.extension), PDF)'));
    expect(at).toBeGreaterThan(0);
    expect(main.slice(at, main.indexOf('\n', at))).toMatch(/printCutProgress\)\.finally\(endPrintCutProgress\)/);
    // (in words true of an export as well as a printout)
    const note = main.slice(main.indexOf('function printCutProgress('), main.indexOf('function endPrintCutProgress('));
    expect(note).toMatch(/flash\(`Cutting cropped pictures down to the part shown: /);
  });
});
