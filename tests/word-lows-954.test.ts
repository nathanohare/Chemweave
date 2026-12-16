// @vitest-environment jsdom
//
// Word, RTF and ODT lows (coordinators #954): one describe block for each item taken. Every file
// here is built in the test itself (simulated, not made by Word, LibreOffice or any other program).
// The .doc layout is [MS-DOC] 2.5.4 FibRgLw97 and 2.5.6 FibRgFcLcb97; Word's XML is ECMA-376 Part 1
// (w:hyperlink 17.16.22, w:br 17.3.3.1, m:ctrlPr 22.1.2.23); OpenDocument's is ODF 1.3 Part 3
// (text:list 5.3.1); Exif's is Exif 2.32 section 4.6.4 with TIFF 6.0 section 8.

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readOdt, zipFiles } from '../src/io/odt';
import { readDoc } from '../src/io/doc-binary';
import { cfbStreams } from '../src/io/cfb';
import { readCml, writeCml } from '../src/io/cml';
import { checkedOwn } from '../src/document/own-clip';
import { decideEverywhere, parseRev, revText } from '../src/document/revisions';
import { lineGroups } from '../src/text/paragraphs';
import { makeDoc } from './doc-binary-maker';
import { newDocument, objectRun, paraFromStyle, runStyleOf, OBJECT_CHAR, type DocObject, type DocText } from '../src/document/document';
import type { Contents, ParaStyle, TableData, TextRun } from '../src/model';
import * as rt from '../src/richtext';

const deps: DocxDeps = { async picture() { return null as never; }, async svgToPng() { return new Uint8Array(); } };
const partOf = (bytes: Uint8Array, name: string) => strFromU8(unzipSync(bytes)[name]);
const paragraphsIn = (xml: string) => (xml.match(/<w:p[ >]/g) ?? []).length;

/** A document of plain paragraphs, each with the paragraph settings given. */
function docOf(paras: { text: string; ps?: Partial<ParaStyle> }[]): DocText {
  const d = newDocument();
  const N = runStyleOf(d.styles.Normal);
  const runs: TextRun[] = paras.map((p, i) => ({ ...N, text: p.text + (i < paras.length - 1 ? '\n' : '') }));
  return { ...d, runs, paras: paras.map((p) => paraFromStyle(d.styles.Normal, p.ps ?? {})) };
}

// ---------------------------------------------------------------- .doc: stories that are left out

describe('.doc reader: headers, footers and text boxes ([MS-DOC] 2.5.4 FibRgLw97 ccpHdd, ccpTxbx, ccpHdrTxbx)', () => {
  const body = [{ text: 'Textbook ethanol, C2H5OH.\r' }];
  it('says when the file has headers or footers (ccpHdd at byte 20 of FibRgLw97)', () => {
    const { warnings, doc } = readDoc(makeDoc(body, [], undefined, { ccpHdd: 40 }));
    expect(warnings.some((w) => /^Headers and footers were left out/.test(w))).toBe(true);
    expect(rt.plainText(doc.runs)).toBe('Textbook ethanol, C2H5OH.');
  });
  it('says when the file has text boxes (ccpTxbx at byte 36)', () => {
    const { warnings } = readDoc(makeDoc(body, [], undefined, { ccpTxbx: 25 }));
    expect(warnings.some((w) => /^Text boxes were left out/.test(w))).toBe(true);
  });
  it('says when the file has text boxes in its headers (ccpHdrTxbx at byte 40)', () => {
    const { warnings } = readDoc(makeDoc(body, [], undefined, { ccpHdrTxbx: 9 }));
    expect(warnings.some((w) => /^Text boxes were left out/.test(w))).toBe(true);
  });
  it('says nothing about them when the file has none', () => {
    const { warnings } = readDoc(makeDoc(body));
    expect(warnings.filter((w) => /Headers|Text boxes/.test(w))).toEqual([]);
  });
});

// ---------------------------------------------------------------- .doc test maker: offsets from the published layout

describe('.doc test maker: the FIB offsets are the published ones, not the reader\'s own', () => {
  // [MS-DOC] 2.5.4 FibRgLw97, in order, 4 bytes each: cbMac, reserved1, reserved2, ccpText, ccpFtn, ccpHdd,
  // reserved3, ccpAtn, ccpEdn, ccpTxbx, ccpHdrTxbx, reserved4 to reserved14 (22 values, 88 bytes: cslw is 22)
  const LW97 = ['cbMac', 'reserved1', 'reserved2', 'ccpText', 'ccpFtn', 'ccpHdd', 'reserved3', 'ccpAtn', 'ccpEdn', 'ccpTxbx', 'ccpHdrTxbx'];
  const file = (damage: Record<string, number>) => {
    const wd = cfbStreams(makeDoc([{ text: 'Textbook ethanol, C2H5OH.\r' }], [], undefined, damage)).get('WordDocument')!;
    // FibBase is 32 bytes; csw (a short) and FibRgW97 (csw shorts) follow; then cslw (a short) and FibRgLw97 ([MS-DOC] 2.5.1)
    const csw = wd[32] | (wd[33] << 8), cslwAt = 34 + csw * 2;
    const lw = cslwAt + 2;
    const u32 = (at: number) => (wd[at] | (wd[at + 1] << 8) | (wd[at + 2] << 16) | (wd[at + 3] << 24)) >>> 0;
    return { csw, cslw: wd[cslwAt] | (wd[cslwAt + 1] << 8), field: (name: string) => u32(lw + 4 * LW97.indexOf(name)), lw };
  };
  it('has the FibRgLw97 of 22 values after 14 values of FibRgW97', () => {
    const f = file({});
    expect(f.csw).toBe(14);
    expect(f.cslw).toBe(22);
  });
  it('writes each story length at the place the layout gives it', () => {
    const f = file({ ccpHdd: 11, ccpAtn: 22, ccpEdn: 33, ccpTxbx: 44, ccpHdrTxbx: 55 });
    expect(f.field('ccpText')).toBe('Textbook ethanol, C2H5OH.\r'.length);
    expect(f.field('ccpHdd')).toBe(11);
    expect(f.field('ccpAtn')).toBe(22);
    expect(f.field('ccpEdn')).toBe(33);
    expect(f.field('ccpTxbx')).toBe(44);
    expect(f.field('ccpHdrTxbx')).toBe(55);
    // (and the byte offsets the layout gives: ccpAtn 28, ccpEdn 32 from the start of FibRgLw97)
    expect(LW97.indexOf('ccpAtn') * 4).toBe(28);
    expect(LW97.indexOf('ccpEdn') * 4).toBe(32);
  });
  it('is read back by the reader as comments, endnotes, headers and text boxes', () => {
    const { warnings } = readDoc(makeDoc([{ text: 'Textbook ethanol, C2H5OH.\r' }], [], undefined, { ccpAtn: 22, ccpEdn: 33 }));
    expect(warnings.map((w) => w.split(' were')[0]).sort()).toEqual(['Comments', 'Endnotes']);
  });
});

// ---------------------------------------------------------------- one meaning of "the same paragraph" for a line break

describe('a line after a line break (Shift+Enter): Word and the RTF and OpenDocument writers agree on what joins', () => {
  const item = (second: Partial<ParaStyle>, first: Partial<ParaStyle> = {}) => docOf([
    { text: 'First line', ps: { list: 'number', ...first } },
    { text: 'second line', ps: { list: 'number', soft: true, cont: true, ...second } },
  ]);
  it('keeps the line in its Word paragraph when only the item\'s Start At is on the paragraph above', async () => {
    const d = item({}, { startAt: 3 });
    expect(lineGroups(d.paras)).toEqual([[0, 1]]);
    expect(paragraphsIn(partOf(await writeDocx(d, deps), 'word/document.xml'))).toBe(1);
  });
  it('keeps the line in its Word paragraph when only the item\'s restart is on the paragraph above', async () => {
    const d = item({}, { restart: true });
    expect(lineGroups(d.paras)).toEqual([[0, 1]]);
    expect(paragraphsIn(partOf(await writeDocx(d, deps), 'word/document.xml'))).toBe(1);
  });
  it('keeps the line in its Word paragraph when only the line has a Start At of its own', async () => {
    const d = item({ startAt: 5 });
    expect(lineGroups(d.paras)).toEqual([[0, 1]]);
    expect(paragraphsIn(partOf(await writeDocx(d, deps), 'word/document.xml'))).toBe(1);
  });
  it('still starts a paragraph of its own for a line that looks different', async () => {
    const d = docOf([{ text: 'First line', ps: { list: 'number' } }, { text: 'second line', ps: { list: 'number', soft: true, cont: true } }]);
    d.paras[1] = { ...d.paras[1], align: 'center' };
    expect(lineGroups(d.paras)).toEqual([[0], [1]]);
    expect(paragraphsIn(partOf(await writeDocx(d, deps), 'word/document.xml'))).toBe(2);
  });
  it('keeps the one difference between them: Word holds a page break inside a paragraph, RTF and OpenDocument do not', async () => {
    const d = docOf([{ text: 'First line' }, { text: 'second line', ps: { soft: true, pageBreak: true } }]);
    expect(lineGroups(d.paras)).toEqual([[0], [1]]);
    const xml = partOf(await writeDocx(d, deps), 'word/document.xml');
    expect(paragraphsIn(xml)).toBe(1);
    expect(xml).toContain('<w:br w:type="page"/>');
  });
});

// ---------------------------------------------------------------- links in a drawn table's cells

describe('Word writer: a link in a drawn table\'s cell', () => {
  const table = (): TableData => ({
    cols: [120], head: 0, lines: 'acs',
    rows: [[{ runs: [{ text: 'See ' }, { text: 'the example site', link: 'https://example.org/data' }] }]],
    title: [{ text: 'Linked title', link: 'https://example.org/title' }],
  });
  const drawn = (): DocText => {
    const contents = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 1, kind: 'table', x1: 0, y1: 0, x2: 120, y2: 20, table: table() }] } as never;
    const d = newDocument();
    return { ...d, objects: { 1: { kind: 'drawing', contents, scale: 0.5 } }, runs: [objectRun(1, runStyleOf(d.styles.Normal))], paras: [paraFromStyle(d.styles.Normal, {})] };
  };
  it('is saved as a Word link, with its address in the document\'s relationships', async () => {
    const out = await writeDocx(drawn(), deps);
    const xml = partOf(out, 'word/document.xml');
    expect(xml).toMatch(/<w:hyperlink r:id="[^"]+"[^>]*><w:r>[\s\S]*?the example site[\s\S]*?<\/w:hyperlink>/);
    const rels = partOf(out, 'word/_rels/document.xml.rels');
    expect(rels).toContain('Target="https://example.org/data"');
    expect(rels).toContain('Target="https://example.org/title"');
  });
  it('is still a link on its text when the file is opened again', async () => {
    const { doc } = await readDocx(await writeDocx(drawn(), deps));
    const drawing = Object.values(doc.objects).find((o) => o.kind === 'drawing');
    const shape = drawing?.kind === 'drawing' ? (drawing.contents.shapes as { table?: TableData }[]).find((s) => s.table)?.table : undefined;
    const runs = shape?.rows[0][0].runs ?? [];
    expect(runs.find((r) => r.text.includes('the example site'))?.link).toBe('https://example.org/data');
    expect(runs.find((r) => r.text.startsWith('See'))?.link).toBeUndefined();
  });
});

// ---------------------------------------------------------------- OpenDocument: lists inside lists

describe('ODT reader: lists nested very deep', () => {
  const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
  const file = (body: string) => zipFiles([
    ['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false],
    ['content.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS} office:version="1.3"><office:body><office:text>${body}</office:text></office:body></office:document-content>`), true],
  ]);
  const nested = (n: number) => '<text:list><text:list-item><text:p>x</text:p>'.repeat(n) + '</text:list-item></text:list>'.repeat(n);
  it('reads what a reader\'s stack holds and says what is left out below that', () => {
    // (a damaged file can nest them thousands deep and overflow the stack: a limit, as for notes and text boxes)
    const { doc, warnings } = readOdt(file(nested(40)));
    expect(doc.paras.length).toBeLessThan(40);
    expect(doc.paras.length).toBeGreaterThanOrEqual(9);
    expect(warnings.some((w) => /^Lists nested more than \d+ levels deep were left out/.test(w))).toBe(true);
  });
  it('reads an ordinary nested list whole, with no note', () => {
    const { doc, warnings } = readOdt(file(nested(9)));
    expect(doc.paras).toHaveLength(9);
    expect(warnings.filter((w) => /Lists nested/.test(w))).toEqual([]);
  });
});

// ---------------------------------------------------------------- ODT: a JPEG with only an Exif resolution

describe('ODT reader: a cropped JPEG that gives its resolution in Exif only', () => {
  const NSD = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink"';
  /** A JPEG's markers (not a picture to draw: only its header is read), w × h pixels, with the segments given before the frame header. */
  function jpegOf(w: number, h: number, ...segments: number[][]): Uint8Array {
    const seg = (marker: number, data: number[]) => [0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 255, ...data];
    const sof = seg(0xc0, [8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0]);
    return Uint8Array.from([0xff, 0xd8, ...segments.flat(), ...sof, 0xff, 0xd9]);
  }
  /** An Exif segment (APP1) whose first directory gives XResolution and YResolution (RATIONAL) and ResolutionUnit (SHORT): TIFF 6.0 section 8, Exif 2.32 section 4.6.4. */
  function exifOf(perUnit: [number, number], unit: number, little = true): number[] {
    const n = (v: number, bytes: number) => { const o = Array.from({ length: bytes }, (_, i) => (v >>> (8 * i)) & 255); return little ? o : o.reverse(); };
    const entry = (tag: number, type: number, value: number[]) => [...n(tag, 2), ...n(type, 2), ...n(1, 4), ...value, ...new Array(4 - value.length).fill(0)];
    // header (8 bytes), the directory at 8: a count, three entries (12 bytes each), the next directory's offset; the two RATIONALs after it (at 50 and 58)
    const tiff = [...(little ? [0x49, 0x49] : [0x4d, 0x4d]), ...n(42, 2), ...n(8, 4), ...n(3, 2),
      ...entry(0x011a, 5, n(50, 4)), ...entry(0x011b, 5, n(58, 4)), ...entry(0x0128, 3, n(unit, 2)), ...n(0, 4),
      ...n(perUnit[0], 4), ...n(perUnit[1], 4), ...n(perUnit[0], 4), ...n(perUnit[1], 4)];
    const data = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
    return [0xff, 0xe1, (data.length + 2) >> 8, (data.length + 2) & 255, ...data];
  }
  /** A JFIF segment (APP0) with a density: unit 0 none (only the shape), 1 dots an inch, 2 dots a centimeter. */
  const jfifOf = (unit: number, x: number, y: number): number[] => [0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, unit, x >> 8, x & 255, y >> 8, y & 255, 0, 0];
  const odtWith = (jpg: Uint8Array, clip: string, w: string, h: string) => zipFiles([
    ['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false],
    ['content.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NSD}><office:automatic-styles><style:style style:name="fr1" style:family="graphic"><style:graphic-properties fo:clip="${clip}"/></style:style></office:automatic-styles><office:body><office:text><text:p><draw:frame draw:style-name="fr1" text:anchor-type="as-char" svg:width="${w}" svg:height="${h}"><draw:image xlink:href="Pictures/a.jpg"/></draw:frame></text:p></office:text></office:body></office:document-content>`), true],
    ['Pictures/a.jpg', jpg, false],
  ]);
  const cropOf = (jpg: Uint8Array) => {
    const pic = Object.values(readOdt(odtWith(jpg, 'rect(18pt, 36pt, 0pt, 0pt)', '108pt', '54pt')).doc.objects).find((o) => o.kind === 'picture');
    return pic?.kind === 'picture' ? pic.crop : undefined;
  };
  // 200 × 100 pixels at 100 dpi are 144 × 72 pt, so cutting 18 pt off the top and 36 pt off the right is a quarter of each;
  // at the 96 dpi taken when nothing is said they are 150 × 75 pt, and the same cuts are 0.24 of each.
  it('measures the clip at the Exif resolution in dots an inch', () => {
    expect(cropOf(jpegOf(200, 100, exifOf([100, 1], 2)))).toEqual({ t: 0.25, r: 0.25, b: 0, l: 0 });
  });
  it('reads the Exif of a big-endian file (MM) the same way', () => {
    expect(cropOf(jpegOf(200, 100, exifOf([100, 1], 2, false)))).toEqual({ t: 0.25, r: 0.25, b: 0, l: 0 });
  });
  it('reads a resolution in dots a centimeter (ResolutionUnit 3), and a fraction', () => {
    // 3937 / 100 = 39.37 dots a centimeter is 100 dots an inch (39.37 x 2.54 = 99.99998)
    expect(cropOf(jpegOf(200, 100, exifOf([3937, 100], 3)))).toEqual({ t: 0.25, r: 0.25, b: 0, l: 0 });
  });
  it('takes the Exif when a JFIF header before it only gives the picture\'s shape (unit 0)', () => {
    expect(cropOf(jpegOf(200, 100, jfifOf(0, 1, 1), exifOf([100, 1], 2)))).toEqual({ t: 0.25, r: 0.25, b: 0, l: 0 });
  });
  it('still takes the JFIF density first when it gives one', () => {
    expect(cropOf(jpegOf(200, 100, jfifOf(1, 100, 100), exifOf([300, 1], 2)))).toEqual({ t: 0.25, r: 0.25, b: 0, l: 0 });
  });
  it('measures at 96 dpi when the file gives no resolution at all', () => {
    expect(cropOf(jpegOf(200, 100))).toEqual({ t: 0.24, r: 0.24, b: 0, l: 0 });
  });
});

// ---------------------------------------------------------------- tracked changes in an equation (tests only)

describe('tracked changes in an equation: through the clipboard, and when the changes cannot be matched to the runs', () => {
  const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"';
  const A = { author: 'Researcher', date: '2026-01-05T10:00:00Z' }, B = { author: 'Reviewer', date: '2026-01-06T11:00:00Z' };
  const mark = (who: typeof A, id: number) => `<w:ins w:id="${id}" w:author="${who.author}" w:date="${who.date}"/>`;
  const file = () => zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W_NS}><w:body><w:p><m:oMath><m:r><m:t>x=</m:t></m:r><m:r><w:rPr>${mark(A, 1)}</w:rPr><m:t>a</m:t></m:r><m:r><w:rPr>${mark(B, 2)}</w:rPr><m:t>b</m:t></m:r></m:oMath></w:p><w:sectPr/></w:body></w:document>`),
  });
  // (the equation as changed: the one with a change for each of its runs, not the one before the changes)
  const mathOf = (d: DocText) => Object.entries(d.objects).find(([, o]) => o.kind === 'math' && o.revs) as [string, Extract<DocObject, { kind: 'math' }>];
  const authorsIn = (xml: string) => [...xml.matchAll(/w:author="([^"]+)"/g)].map((m) => m[1]);

  it('keeps each run\'s own author after a copy and paste (the clipboard\'s own type)', async () => {
    const { doc } = await readDocx(file());
    const [, math] = mathOf(doc);
    expect(math.revs?.length).toBeGreaterThan(1);
    // what Copy puts on the clipboard, and what comes back from it
    const copy = JSON.parse(JSON.stringify({ runs: doc.runs, paras: doc.paras, objects: doc.objects }));
    const pasted = checkedOwn(copy);
    expect(pasted).not.toBeNull();
    const back = Object.values(pasted!.objects).find((o) => o.kind === 'math' && o.revs) as Extract<DocObject, { kind: 'math' }>;
    expect(back.revs).toEqual(math.revs);
    const out = await writeDocx({ ...doc, runs: pasted!.runs, paras: pasted!.paras, objects: pasted!.objects }, deps);
    const authors = authorsIn(partOf(out, 'word/document.xml'));
    expect(authors).toContain('Researcher');
    expect(authors).toContain('Reviewer');
  });

  it('gives every run the equation\'s own change when the list of changes does not match its runs', async () => {
    const { doc } = await readDocx(file());
    const [id, math] = mathOf(doc);
    // the equation's own change is the Researcher's; one change in the list where the equation has several runs
    const own = parseRev(doc.runs.find((r) => r.obj === Number(id))?.rev);
    expect(own?.author).toBe('Researcher');
    const odd: DocText = { ...doc, objects: { ...doc.objects, [id]: { ...math, revs: [revText({ kind: 'ins', ...B })] } } };
    const authors = authorsIn(partOf(await writeDocx(odd, deps), 'word/document.xml'));
    expect(authors.length).toBeGreaterThan(0);
    expect(new Set(authors)).toEqual(new Set(['Researcher']));
  });

  it('keeps nothing of the equation in either view after Reject All on a pasted copy', async () => {
    const { doc } = await readDocx(file());
    const pasted = checkedOwn(JSON.parse(JSON.stringify({ runs: doc.runs, paras: doc.paras, objects: doc.objects })))!;
    const rejected = decideEverywhere({ ...doc, runs: pasted.runs, paras: pasted.paras, objects: pasted.objects }, false);
    const eq = rejected.runs.filter((r) => r.obj !== undefined && rejected.objects[r.obj]?.kind === 'math').map((r) => (rejected.objects[r.obj!] as { tex: string }).tex);
    expect(eq).toEqual(['x=']);
  });
});

// ---------------------------------------------------------------- Chem4Word: a salt keeps its name

describe('Chem4Word CML: a molecule of parts with no bond between them', () => {
  // a salt, sodium chloride: Na+ and Cl- drawn apart (textbook: the compound's formula NaCl; name from IUPAC)
  const salt = (): Contents => ({
    atoms: [
      { id: 1, x: 0, y: 0, z: 11, label: null, charge: 1, isotope: 0, just: 'auto' },
      { id: 2, x: 60, y: 0, z: 17, label: null, charge: -1, isotope: 0, just: 'auto' },
    ],
    bonds: [], captions: [], arrows: [], shapes: [],
  } as unknown as Contents);
  /** A Chem4Word file in which the salt is one molecule (as Chem4Word writes a salt) with a name of its own. */
  const oldFile = (): string => {
    const two = writeCml(salt(), 'g');
    // the two molecules written, put in one (the second one's atoms in the first one's atom array), with a name
    const one = two.replace(/<\/cml:atomArray><\/cml:molecule><cml:molecule id="m2"><cml:atomArray>/, '').replace('<cml:molecule id="m1">', '<cml:molecule id="m1"><cml:name id="m1.n1" dictRef="chem4word:Synonym">sodium chloride</cml:name>');
    expect(one.match(/<cml:molecule /g)).toHaveLength(1);
    return one;
  };
  it('writes the salt as one molecule with its name, as the file it replaces had it', () => {
    const text = writeCml(salt(), 'g', oldFile());
    expect(text.match(/<cml:molecule /g)).toHaveLength(1);
    expect(text).toContain('sodium chloride');
    expect(readCml(text)!.atoms.map((a) => a.charge).sort()).toEqual([-1, 1]);
  });
  it('still writes separate ions as separate molecules when the file it replaces had none together', () => {
    const text = writeCml(salt(), 'g', writeCml(salt(), 'g'));
    expect(text.match(/<cml:molecule /g)).toHaveLength(2);
  });
  it('writes a salt that was changed (another ion) as separate molecules, with no name', () => {
    const changed = salt();
    (changed.atoms[1] as { z: number }).z = 35;
    const text = writeCml(changed, 'g', oldFile());
    expect(text).not.toContain('sodium chloride');
  });
});
