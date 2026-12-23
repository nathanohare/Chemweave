// @vitest-environment jsdom
//
// Outside-review fixes for the Word, RTF and OpenDocument follow-ups (coordinators batch 1412). Every file is
// built here in code, as Word, LibreOffice and other programs write them (ECMA-376 Part 1; RTF 1.9.1;
// OpenDocument 1.3), not made by any of them.
import { docMode } from './doc-mode-harness';
import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { NS, odfWithPassword } from '../src/io/ooxml';
import { wordShapePaths } from '../src/io/word-shape-path';
import { readDocx } from '../src/io/docx';
import { writeDocx, type DocxDeps } from '../src/io/docx-write';
import { readRtf } from '../src/io/rtf';
import { readDocumentFile } from '../src/io/doc-files';
import { unzipDocx } from '../src/si/ms-read';
import { authorities, markedPlaces, setAuthority } from '../src/document/index-toa';
import { newDocument, objectParas, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import { htmlToRich } from '../src/text/html';
import { listInfo } from '../src/text/paragraphs';
import { placed } from '../src/render/emf';
import { cropPagesForSvg } from '../src/render/svg';
import type { Item } from '../src/render/vector';
import type { IndexMark, TableData } from '../src/model';

const docxDeps: DocxDeps = { async picture() { return null; } };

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
const cellXe = (d: DocText) => Object.values(d.objects).flatMap((o) => (o.kind === 'table' ? o.table.rows.flatMap((r) => r.flatMap((c) => (c.paras ?? []).flatMap((q) => q?.xe ?? []))) : []));

describe('References ▸ Mark Entry and Mark Citation in a table cell, from the ribbon', () => {
  it('stays in the cell and lists the cell\'s marks to remove, rather than leaving the cell first', async () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
    const { dm, f } = await docMode(marked());
    f.editCell(1, 0, 0);
    for (const [cmd, want] of [['mark-entry', /benzene/], ['mark-citation', /Example Act/]] as const) {
      expect(dm.run(cmd)).toBe(true);
      await Promise.resolve();
      expect(f.box?.cell).toBeTruthy();
      const dialog = [...document.querySelectorAll<HTMLDialogElement>('dialog.ask')].pop()!;
      expect(dialog.querySelector('[data-field="remove"] .info-icon')?.getAttribute('data-tip')).toMatch(want);
      dialog.querySelector<HTMLFormElement>('form')!.requestSubmit();
      await new Promise((r) => setTimeout(r, 0));
    }
    expect(cellXe(f.t)).toEqual([]);
  }, 60_000);
  it('says nothing was removed when the document is protected against changes', async () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
    const { DocFile } = await import('../src/document/doc-file');
    const { DocIndexUI } = await import('../src/ui/doc-index-ui');
    const file = new DocFile({ ...marked(), protect: { edit: 'readOnly' } });
    const said: string[] = [];
    const ui = new DocIndexUI({ file: () => file, flash: (m) => { said.push(m); }, focus() {}, insertObject: () => 0 });
    file.editCell(1, 0, 0);
    const done = ui.markEntry();
    await Promise.resolve();
    [...document.querySelectorAll<HTMLDialogElement>('dialog.ask')].pop()!.querySelector<HTMLFormElement>('form')!.requestSubmit();
    await done;
    expect(cellXe(file.t)).toEqual([{ main: 'benzene' }]);
    expect(said.join(' ')).not.toMatch(/removed from this paragraph/);
  });
});

describe('a citation whose first mark is in a table cell', () => {
  it('changes its long form and category there', () => {
    const t = setAuthority(marked(), 'example act', { long: 'Example Act of 1901', cat: 3 });
    expect(authorities(t)).toMatchObject([{ short: 'Example Act', long: 'Example Act of 1901', cat: 3 }]);
  });
  it('changes the body\'s mark when it comes first, as before', () => {
    const d = marked();
    const t = setAuthority({ ...d, paras: d.paras.map((p, i) => (i === 0 ? { ...p, ta: [{ short: 'Example Act', long: 'Body form', cat: 1 }] } : p)) }, 'Example Act', { long: 'Changed', cat: 4 });
    expect(t.paras[0].ta).toEqual([{ short: 'Example Act', long: 'Changed', cat: 4 }]);
    expect(authorities(t)[0]).toMatchObject({ long: 'Changed', cat: 4 });
  });
});

describe('a very large file with an index', () => {
  it('lists its index entries without failing', () => {
    const d = marked();
    const xe: IndexMark[] = Array.from({ length: 300_000 }, (_, i) => ({ main: `e${i}` }));
    const t = { ...d, objects: { ...d.objects, 1: { kind: 'table', table: { cols: [200], rows: [[{ runs: [{ text: 'x' }], paras: [{ xe }] }]] } } as DocText['objects'][number] } };
    expect(markedPlaces(t).map((m) => m.para)).toEqual([1]);
  });
});

describe('Document ▸ a caption number in a table inside a table\'s cell', () => {
  it('is in the paragraph of the outer table, however deep', () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const table = (inner: number): DocText['objects'][number] => ({ kind: 'table', table: { cols: [100], rows: [[{ runs: [objectRun(inner, n)] }]] } });
    const t = { runs: [{ ...n, text: 'One\nTwo\n' }, objectRun(1, n)], objects: { 1: table(2), 2: table(3), 3: table(4), 4: { kind: 'seq', name: 'Table' } } as DocText['objects'] };
    const at = objectParas(t);
    expect([1, 2, 3, 4].map((id) => at.get(id))).toEqual([2, 2, 2, 2]);
  });
});

describe('OpenDocument files with a password', () => {
  const ODF = 'urn:oasis:names:tc:opendocument:xmlns';
  // (ODF 1.3 Part 2, 3.3 and 4.8: mimetype first and stored, the manifest giving each encrypted file's encryption-data)
  const manifest = (enc: boolean) => `<?xml version="1.0"?><manifest:manifest xmlns:manifest="${ODF}:manifest:1.0"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet"/>`
    + `<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml">${enc ? '<manifest:encryption-data manifest:checksum-type="SHA1/1K" manifest:checksum="AAAA"><manifest:algorithm manifest:algorithm-name="Blowfish CFB" manifest:initialisation-vector="AAAA"/></manifest:encryption-data>' : ''}</manifest:file-entry></manifest:manifest>`;
  const encrypted = () => zipSync({ mimetype: [strToU8('application/vnd.oasis.opendocument.spreadsheet'), { level: 0 }], 'META-INF/manifest.xml': strToU8(manifest(true)), 'content.xml': new Uint8Array(64).fill(7) });
  it('says a damaged file with a password has one', () => {
    // (two entries, the second renamed to the first's name, local header and central directory alike)
    const z = zipSync({ mimetype: [strToU8('application/vnd.oasis.opendocument.spreadsheet'), { level: 0 }], 'META-INF/manifest.xml': strToU8(manifest(true)), 'META-INF/manifest.xmX': strToU8(manifest(false)) });
    const latin = z.slice();
    for (let i = 0; i + 12 <= latin.length; i++) if (strFromU8(latin.subarray(i, i + 12), true) === 'manifest.xmX') latin[i + 11] = 0x6c;
    // (without a reason to stop at the first, the last one read would be the one kept, which has no encryption data)
    expect(odfWithPassword(latin)).toBe(true);
  });
  it('says a spreadsheet with a password, named .docx, has one when opened as a document', async () => {
    await expect(readDocumentFile(encrypted(), 'report.docx')).rejects.toThrow(/protected with a password/);
  });
  it('says a Supporting Information source named .docx that is such a file has a password', () => {
    expect(() => unzipDocx(encrypted())).toThrow(/protected with a password/);
  });
});

describe('RTF ▸ a table cell ending in \\par before \\cell', () => {
  it('keeps the index entry of its last paragraph', () => {
    // (RTF 1.9.1, Table Definitions; pandoc ends each cell paragraph with \par and then \cell)
    const rtf = '{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\pard Before\\par\\trowd\\cellx3000\\pard\\intbl Benzene{\\field{\\*\\fldinst{ XE "benzene" }}{\\fldrslt{}}}\\par\\cell\\row\\pard After\\par}';
    const { doc } = readRtf(new TextEncoder().encode(rtf));
    expect(cellXe(doc)).toEqual([{ main: 'benzene' }]);
  });
});

describe('Word ▸ an index entry in a table drawn as a figure', () => {
  it('is kept, on the paragraph of the table', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const table: TableData = { cols: [80, 40], head: 0, lines: 'grid', rows: [[{ runs: [{ text: 'Benzene' }] }, { runs: [{ text: 'B' }] }]] };
    const contents = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 1, kind: 'table' as const, x1: 0, y1: 0, x2: 120, y2: 40, table }] };
    const t: DocText = { ...d, objects: { 1: { kind: 'drawing', contents } }, runs: [objectRun(1, N), { ...N, text: '\n' }], paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, {})] };
    const files = unzipSync(await writeDocx(t, docxDeps));
    const xml = strFromU8(files['word/document.xml']);
    expect(xml).toContain('>Benzene</w:t></w:r>');
    // (an XE field, ECMA-376 Part 1, 17.16.5.80, added in Word after the cell's word)
    files['word/document.xml'] = strToU8(xml.replace('>Benzene</w:t></w:r>', '>Benzene</w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> XE "benzene" </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>'));
    const { doc, warnings } = await readDocx(zipSync(files));
    expect(doc.paras[0].xe).toEqual([{ main: 'benzene' }]);
    expect(warnings.join(' ')).not.toMatch(/Index entries/);
  });
});

describe('Copy and paste ▸ text after a paragraph in a list item', () => {
  it('stays in the item, and the next item goes on counting', () => {
    const got = htmlToRich('<ol><li><p>One</p>more of one</li><li>Two</li></ol>')!;
    expect(got.runs.map((r) => r.text).join('')).toBe('One\nmore of one\nTwo');
    expect(got.paras![1]).toMatchObject({ list: 'number', cont: true });
    expect(listInfo(got.paras!)[2].n).toBe(2);
  });
});

describe('Word ▸ an arc after a thinned freeform', () => {
  it('starts where the path is, not at the last point kept', () => {
    // (a:custGeom's a:path, ECMA-376 Part 1, 20.1.9.15, past the 100,000-point limit so it is thinned; then a quarter arc, 20.1.9.3 arcTo,
    // of radius 10 from the last point: from angle 0 to 90°, its centre 10 to the left, ending 10 left of and 10 below where it began)
    for (const n of [120000, 120001]) {
      const zig = Array.from({ length: n }, (_, i) => `<a:lnTo><a:pt x="${(i % 2) * 50000}" y="${Math.floor(i / 2) % 50000}"/></a:lnTo>`).join('');
      const lastX = ((n - 1) % 2) * 50000, lastY = Math.floor((n - 1) / 2) % 50000;
      const spPr = new DOMParser().parseFromString(`<wps:spPr xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:a="${NS.a}"><a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst>`
        + `<a:path w="100000" h="100000"><a:moveTo><a:pt x="0" y="0"/></a:moveTo>${zig}<a:arcTo wR="10000" hR="10000" stAng="0" swAng="5400000"/><a:close/></a:path></a:pathLst></a:custGeom></wps:spPr>`, 'application/xml').documentElement;
      const got = wordShapePaths(spPr, 100, 100, { w: 100000, h: 100000 })!;
      expect(got.cut).toBe(true);
      const want = { x: (lastX - 10000) / 1000, y: (lastY + 10000) / 1000 };
      expect(got[0].pts.reduce((m, p) => Math.min(m, Math.hypot(p.x - want.x, p.y - want.y)), Infinity)).toBeLessThan(1e-6);
    }
  }, 60_000);
});

describe('Print and Office saves ▸ a picture cropped on one side and inset on another', () => {
  it('leaves the inset part see-through, not filled from another row of the picture', () => {
    // (a 4 × 2 picture: the top row red, the bottom blue; its left side inset by half, its right cropped by a quarter)
    const rgba = new Uint8Array(4 * 2 * 4);
    for (let i = 0; i < 8; i++) rgba.set(i < 4 ? [255, 0, 0, 255] : [0, 0, 255, 255], i * 4);
    const got = placed({ kind: 'image', x: 0, y: 0, w: 10, h: 10, src: 'x', crop: { l: -0.5, t: 0, r: 0.25, b: 0 } } as never, { w: 4, h: 2, rgba })!;
    const { w, h, rgba: out } = got.pixels;
    // (the bottom-left pixel, in the inset)
    expect(out[((h - 1) * w) * 4 + 3]).toBe(0);
    // (the bottom-right one, in the picture: blue)
    expect([...out.subarray(((h - 1) * w + w - 1) * 4, ((h - 1) * w + w) * 4)]).toEqual([0, 0, 255, 255]);
  });
});

describe('File ▸ Print says how far cutting the cropped pictures of one drawing has got', () => {
  it('moves on with each picture of a page', async () => {
    const W = 8, rgba = new Uint8Array(W * W * 4).fill(255);
    const pic = (x: number): Item => ({ kind: 'image', x, y: 0, w: 20, h: 40, src: 'data:x', crop: { l: 0.5, t: 0, r: 0, b: 0 } } as Item);
    const told: number[] = [];
    await cropPagesForSvg([{ items: [0, 1, 2, 3, 4].map(pic) }], async () => ({ w: W, h: W, rgba }), (d) => told.push(d));
    expect(told).toEqual([0, 1, 2, 3, 4, 5]);
  });
});
