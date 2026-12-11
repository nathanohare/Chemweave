// @vitest-environment jsdom
//
// Word, RTF, ODT and Word 97 files: fixes from an outside review (batch I). Every test file is
// built here from strings; the spec section each case follows is named with it.

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocObject, type DocText } from '../src/document/document';
import { writeDocumentFile } from '../src/io/doc-files';
import type { Contents, TableData, TextRun } from '../src/model';
import { readRtf, writeRtf } from '../src/io/rtf';
import { readOdt, writeOdt, zipFiles } from '../src/io/odt';
import { cfbStreams, writeCfb } from '../src/io/cfb';
import { readDoc } from '../src/io/doc-binary';
import { makeDoc } from './doc-binary-maker';
import * as rt from '../src/richtext';
import { rgbaToPng } from '../src/render/emf-read';
import { emptyTable } from '../src/table';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const deps: DocxDeps = { async picture() { return { png: PNG, w: 10, h: 10 }; }, async svgToPng() { return PNG; } };

function wordFile(body: string, styles?: string, extra: Record<string, string> = {}, rels = ''): Uint8Array {
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
    '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body></w:document>`),
  };
  let relXml = rels;
  if (styles) {
    files['word/styles.xml'] = strToU8(`<?xml version="1.0"?><w:styles ${W}>${styles}</w:styles>`);
    relXml += `<Relationship Id="rIdS" Type="${R}styles" Target="styles.xml"/>`;
  }
  for (const [k, v] of Object.entries(extra)) files[k] = strToU8(v);
  if (relXml) files['word/_rels/document.xml.rels'] = strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relXml}</Relationships>`);
  return zipSync(files);
}

/** The target of the document's relationship `rid`, read from its relationships part (OPC, ECMA-376 Part 2, 9.3). */
const targetOf = (files: Record<string, Uint8Array>, rid: string): string => {
  const rels = new DOMParser().parseFromString(strFromU8(files['word/_rels/document.xml.rels']), 'application/xml');
  return Array.from(rels.getElementsByTagName('Relationship')).find((r) => r.getAttribute('Id') === rid)!.getAttribute('Target')!;
};
const tableOf = (d: DocText): TableData => Object.values(d.objects).find((o) => o.kind === 'table')!.table as TableData;
const wellFormed = (x: string) => !new DOMParser().parseFromString(x, 'application/xml').getElementsByTagName('parsererror').length;
const cell = (t: string) => `<w:tc><w:tcPr><w:tcW w:w="2880" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:tc>`;

describe('#220 names with & in them are written escaped', () => {
  // ECMA-376 Part 1, 17.7.4.17 (w:styleId is an ST_String) and 17.4.63 (w:tblStyle); XML 1.0 §3.1: & in an attribute must be &amp;
  const STYLE = '<w:style w:type="table" w:styleId="R&amp;D"><w:name w:val="R&amp;D"/><w:tblStylePr w:type="firstRow"><w:rPr><w:b/></w:rPr></w:tblStylePr></w:style>';
  const TABLE = `<w:tbl><w:tblPr><w:tblStyle w:val="R&amp;D"/><w:tblW w:w="5760" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="2880"/><w:gridCol w:w="2880"/></w:tblGrid><w:tr>${cell('a')}${cell('b')}</w:tr></w:tbl><w:p/>`;

  it('saves a table style id with & as well-formed XML and opens it again', async () => {
    const { doc } = await readDocx(wordFile(TABLE, STYLE));
    expect(tableOf(doc).style).toBe('R&D');
    const out = unzipSync(await writeDocx(doc, deps));
    expect(wellFormed(strFromU8(out['word/document.xml']))).toBe(true);
    expect(wellFormed(strFromU8(out['word/styles.xml']))).toBe(true);
    expect(tableOf((await readDocx(await writeDocx(doc, deps))).doc).style).toBe('R&D');
  });

  it('saves a paragraph border distance that was not a number as well-formed XML', async () => {
    // ECMA-376 Part 1, 17.3.1.24 (pBdr) and 17.18.68: w:space is ST_PointMeasure, a whole number of points
    const P = '<w:p><w:pPr><w:pBdr><w:top w:val="single" w:sz="4" w:space="1&quot;x" w:color="000000"/></w:pBdr></w:pPr><w:r><w:t>boxed</w:t></w:r></w:p>';
    const { doc } = await readDocx(wordFile(P));
    const x = strFromU8(unzipSync(await writeDocx(doc, deps))['word/document.xml']);
    expect(wellFormed(x)).toBe(true);
  });
});

describe('#219 footnotes in table cells and rows in content controls', () => {
  // ECMA-376 Part 1, 17.11.14 (footnoteReference, allowed in any run: 17.3.2.25 r) and 17.11.10 (footnotes part)
  const NOTES = `<w:footnotes ${W}><w:footnote w:id="-1" w:type="separator"><w:p/></w:footnote><w:footnote w:id="0" w:type="continuationSeparator"><w:p/></w:footnote>` +
    '<w:footnote w:id="1"><w:p><w:r><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> Recrystallized from ethanol.</w:t></w:r></w:p></w:footnote></w:footnotes>';
  const noteCell = '<w:tc><w:tcPr><w:tcW w:w="2880" w:type="dxa"/></w:tcPr><w:p><w:r><w:t>Aspirin</w:t></w:r><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="1"/></w:r></w:p></w:tc>';
  const grid = '<w:tblGrid><w:gridCol w:w="2880"/><w:gridCol w:w="2880"/></w:tblGrid>';
  const notesOf = (d: DocText) => Object.values(d.objects).filter((o) => o.kind === 'note');

  it('saves a footnote whose mark is in a table cell', async () => {
    const body = `<w:p><w:r><w:t>Table 1</w:t></w:r></w:p><w:tbl><w:tblPr><w:tblW w:w="5760" w:type="dxa"/></w:tblPr>${grid}<w:tr>${noteCell}${cell('138 °C')}</w:tr></w:tbl><w:p/>`;
    const { doc } = await readDocx(wordFile(body, undefined, { 'word/footnotes.xml': `<?xml version="1.0"?>${NOTES}` }, `<Relationship Id="rIdF" Type="${R}footnotes" Target="footnotes.xml"/>`));
    expect(notesOf(doc)).toHaveLength(1);
    const out = unzipSync(await writeDocx(doc, deps));
    expect(strFromU8(out['word/document.xml'])).toContain('<w:footnoteReference w:id="1"/>');
    expect(strFromU8(out['word/footnotes.xml'])).toContain('Recrystallized from ethanol.');
    const again = (await readDocx(await writeDocx(doc, deps))).doc;
    expect(notesOf(again)).toHaveLength(1);
  });

  it('reads rows that sit inside a content control or custom XML', async () => {
    // ECMA-376 Part 1, 17.5.2.30 (sdt at row level, its sdtContent holding w:tr) and 17.5.1.5 (customXml at row level)
    const rows = `<w:tr>${cell('Name')}${cell('mp')}</w:tr><w:sdt><w:sdtPr/><w:sdtContent><w:tr>${cell('Aspirin')}${cell('135')}</w:tr></w:sdtContent></w:sdt><w:customXml w:element="row"><w:tr>${cell('Caffeine')}${cell('235')}</w:tr></w:customXml>`;
    const { doc } = await readDocx(wordFile(`<w:tbl><w:tblPr><w:tblW w:w="5760" w:type="dxa"/></w:tblPr>${grid}${rows}</w:tbl><w:p/>`));
    const t = tableOf(doc);
    expect(t.rows.map((r) => rt.plainText(r[0].runs))).toEqual(['Name', 'Aspirin', 'Caffeine']);
  });
});

describe('#223 a structure\'s picture replaced in Word', () => {
  it('comes in as the new picture of another shape, though Word kept the name and alt text (PNG only, no SVG)', async () => {
    // PNG (ISO/IEC 15948, 11.2.2): the IHDR chunk first, its width and height big-endian; a portrait 30 x 90, not the 80 x 40 written
    const PNG2 = new Uint8Array([...PNG, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 30, 0, 0, 0, 90, 8, 6, 0, 0, 0]);
    const drawing: Contents = { atoms: [], bonds: [], captions: [{ id: 1, x: 0, y: 0, runs: [{ text: 'OH' }], justify: 'left' }], arrows: [], shapes: [] };
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const doc: DocText = { ...d, runs: [objectRun(1, n)], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'drawing', contents: drawing, alt: 'Phenol' } } };
    const pngOnly: DocxDeps = { async picture() { return { png: PNG, w: 80, h: 40 }; }, async svgToPng() { return PNG; } };
    const p = unzipSync(await writeDocx(doc, pngOnly));
    const x = strFromU8(p['word/document.xml']);
    const rid = /<a:blip r:embed="([^"]+)"/.exec(x)![1];
    const path = 'word/' + targetOf(p, rid);
    const { doc: back } = await readDocx(zipSync({ ...p, [path]: PNG2 }));
    expect(Object.values(back.objects).map((o) => o.kind)).toEqual(['picture']);
  });

  // pictures of a w x h grid, black where `ink` says so and white elsewhere, as PNG (ISO/IEC 15948)
  const picture = (w: number, h: number, ink: (x: number, y: number) => boolean, noise = 0) => {
    const px = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = ink(x / w, y / h) ? 0 : 255;
      // (a little of the change compressing again makes, the same at every run)
      const n = noise ? ((x * 7 + y * 13) % 5) - 2 : 0;
      px.set([Math.min(255, Math.max(0, v + n * noise)), Math.min(255, Math.max(0, v - n * noise)), Math.min(255, Math.max(0, v + n * noise)), 255], (y * w + x) * 4);
    }
    return rgbaToPng(px, w, h);
  };
  // a bond-like bar on the left, and (another picture of the same shape) a ring-like box on the right
  const LEFT = (x: number, y: number) => x > 0.1 && x < 0.45 && y > 0.4 && y < 0.6;
  const RIGHT = (x: number, y: number) => x > 0.6 && x < 0.9 && y > 0.15 && y < 0.85 && !(x > 0.65 && x < 0.85 && y > 0.25 && y < 0.75);
  const saved = async () => {
    const drawing: Contents = { atoms: [], bonds: [], captions: [{ id: 1, x: 0, y: 0, runs: [{ text: 'OH' }], justify: 'left' }], arrows: [], shapes: [] };
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const doc: DocText = { ...d, runs: [objectRun(1, n)], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'drawing', contents: drawing, alt: 'Phenol' } } };
    const pngOnly: DocxDeps = { async picture() { return { png: picture(160, 80, LEFT), w: 80, h: 40 }; }, async svgToPng() { return PNG; } };
    const p = unzipSync(await writeDocx(doc, pngOnly));
    const rid = /<a:blip r:embed="([^"]+)"/.exec(strFromU8(p['word/document.xml']))![1];
    const path = 'word/' + targetOf(p, rid);
    return { p, path };
  };
  const kinds = async (files: Record<string, Uint8Array>) => Object.values((await readDocx(zipSync(files))).doc.objects).map((o) => o.kind);

  it('comes in as the new picture when it has the same shape as the structure\'s', async () => {
    const { p, path } = await saved();
    expect(await kinds({ ...p, [path]: picture(160, 80, RIGHT) })).toEqual(['picture']);
  });

  it('still comes in as the structure when Word compressed its picture (smaller, a little changed)', async () => {
    const { p, path } = await saved();
    expect(await kinds({ ...p, [path]: picture(96, 48, LEFT, 3) })).toEqual(['drawing']);
  });

  it('without a picture it can read, takes it as the picture put in its place, even of the structure\'s shape', async () => {
    const { p, path } = await saved();
    // (only the header: a picture whose pixels can't be read here; 1000 x 505 is 1% off 2:1, 1000 x 500
    // the same shape, which another picture can have, its name and alt text kept by Change Picture)
    const header = (w: number, h: number) => new Uint8Array([...PNG, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, w >> 8, w & 255, 0, 0, h >> 8, h & 255, 8, 6, 0, 0, 0]);
    expect(await kinds({ ...p, [path]: header(1000, 505) })).toEqual(['picture']);
    expect(await kinds({ ...p, [path]: header(1000, 500) })).toEqual(['picture']);
  });

  it('in a file saved before the picture\'s look was kept, tells a picture of a shape more than a pixel off from the structure\'s', async () => {
    const { p, path } = await saved();
    // (the same file less the look kept for the picture, as files saved before it was kept are)
    const older: Record<string, Uint8Array> = {};
    let had = false;
    for (const [k, v] of Object.entries(p)) {
      const text = strFromU8(v);
      // (our data is JSON in a custom XML part, its quotes written &quot;)
      if (!text.includes('&quot;ahash&quot;')) { older[k] = v; continue; }
      had = true;
      older[k] = strToU8(text.replace(/,&quot;ahash&quot;:&quot;.*?&quot;/g, ''));
    }
    expect(had).toBe(true);
    const header = (w: number, h: number) => new Uint8Array([...PNG, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, w >> 8, w & 255, 0, 0, h >> 8, h & 255, 8, 6, 0, 0, 0]);
    // (1000 x 505 is 1% off the structure's 2:1; 1000 x 500 the same shape, as Word compressing it keeps)
    expect(await kinds({ ...older, [path]: header(1000, 505) })).toEqual(['picture']);
    expect(await kinds({ ...older, [path]: header(1000, 500) })).toEqual(['drawing']);
  });
});

describe('#221 a damaged .doc cannot hang the importer', () => {
  // [MS-DOC] 2.5.5 FibRgFcLcb97: each fc/lcb pair says where a structure is in the table stream and
  // how long it is; 2.8.6 PlcBteChpx and 2.8.12 PlcffndRef are that long. A damaged header can say
  // anything, so a reader goes no further than the stream itself.
  const FCL = 154; // FibBase (32) + csw + 14 rgW words + cslw + 22 rgLw longs + cbRgFcLcb (makeDoc's layout)
  const damaged = (k: number, lcb: number, notes = false) => {
    const s = cfbStreams(makeDoc([{ text: 'Ethanol\r' }], notes ? [{ at: 3, text: 'a note' }] : []));
    const wd = s.get('WordDocument')!.slice();
    new DataView(wd.buffer).setUint32(FCL + 8 * k + 4, lcb, true);
    return writeCfb([['WordDocument', wd], ['1Table', s.get('1Table')!]]);
  };

  it('reads a file whose character bin table claims to be 4 GB long', () => {
    const t0 = performance.now();
    const { doc } = readDoc(damaged(12, 0xfffffff0));
    expect(performance.now() - t0).toBeLessThan(3000);
    expect(rt.plainText(doc.runs)).toContain('Ethanol');
  }, 120000);

  it('reads a file whose footnote table claims to be 4 GB long', () => {
    const t0 = performance.now();
    readDoc(damaged(2, 0xfffffff0, true));
    expect(performance.now() - t0).toBeLessThan(3000);
  }, 120000);
});

/** A paragraph with "50 mg" changed to "5 mg" under Track Changes, in the text and in a table cell. */
function tracked(): DocText {
  const d = newDocument();
  const n = runStyleOf(d.styles.Normal);
  const del = 'del|Researcher|2026-01-01T00:00:00Z', ins = 'ins|Researcher|2026-01-01T00:00:00Z';
  const change = (): TextRun[] => [{ ...n, text: 'Add ' }, { ...n, text: '50 mg', rev: del }, { ...n, text: '5 mg', rev: ins }, { ...n, text: ' of NaCl.' }];
  const table: TableData = { cols: [100], head: 0, lines: 'grid', rows: [[{ runs: change() }]] };
  return { ...d, runs: [...change(), { ...n, text: '\n' }, objectRun(1, n)], paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'table', table } } };
}

describe('#217 tracked deletions are not saved as text in RTF and OpenDocument', () => {
  // RTF 1.9.1 (\deleted, \revised): the changes are written as revision marks, so deleted text is never
  // saved as ordinary text and opens again as a tracked deletion. ODF 1.3 Part 3 §5.5 (text:tracked-changes)
  // isn't written here, so OpenDocument gets the text as it will read, every change accepted (as Word's
  // "No Markup" shows it)
  it('RTF', async () => {
    const back = readRtf(await writeRtf(tracked())).doc;
    const cell = Object.values(back.objects).find((o) => o.kind === 'table');
    for (const runs of [back.runs, cell?.kind === 'table' ? cell.table.rows[0][0].runs : []]) {
      expect(runs.filter((r) => !r.rev?.startsWith('del|')).map((r) => r.text).join('')).toContain('Add 5 mg of NaCl.');
      expect(runs.find((r) => r.text.includes('50 mg'))?.rev).toMatch(/^del\|Researcher\|/);
    }
  });

  it('OpenDocument', async () => {
    const content = strFromU8(unzipSync(await writeOdt(tracked()))['content.xml']);
    expect(content).toContain('5 mg');
    expect(content).not.toContain('50 mg');
  });
});

describe('#218 a cropped picture is saved as the part shown in RTF and OpenDocument', () => {
  // RTF 1.9.1 \piccropl..\piccropb and ODF 1.3 Part 3 §20.192 fo:clip only hide the cut-off part,
  // which stays in the file; so the picture is cut down before it is saved
  const WHOLE = new Uint8Array([...PNG, 0xde, 0xad, 0xbe, 0xef]);
  const PART = new Uint8Array([...PNG, 0x0c, 0x0f, 0xfe, 0xe0]);
  const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  const croppedDoc = (): DocText => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const src = `data:image/png;base64,${btoa(String.fromCharCode(...WHOLE))}`;
    return { ...d, runs: [objectRun(1, n)], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'picture', src, w: 50, h: 100, px: { w: 200, h: 200 }, crop: { l: 0.5, t: 0, r: 0, b: 0 } } } };
  };
  const cropPicture = async () => PART;

  it('RTF: the part shown, or nothing (with a note) when it cannot be cut down', async () => {
    const s = strFromU8(await writeRtf(croppedDoc(), { cropPicture })).replace(/\s/g, '');
    expect(s).toContain(hex(PART));
    expect(s).not.toContain(hex(WHOLE));
    expect(s).toContain('\\picw100\\pich200');
    const notes: string[] = [];
    const bare = strFromU8(await writeRtf(croppedDoc(), { warn: (x) => notes.push(x) })).replace(/\s/g, '');
    expect(bare).not.toContain(hex(WHOLE));
    expect(notes.join(' ')).toMatch(/cropped pictures/);
  });

  it('OpenDocument: the part shown, or nothing (with a note) when it cannot be cut down', async () => {
    const files = unzipSync(await writeOdt(croppedDoc(), { cropPicture }));
    const pics = Object.entries(files).filter(([k]) => k.startsWith('Pictures/')).map(([, v]) => hex(v));
    expect(pics).toEqual([hex(PART)]);
    const notes: string[] = [];
    const bare = unzipSync(await writeOdt(croppedDoc(), { warn: (x) => notes.push(x) }));
    expect(Object.keys(bare).filter((k) => k.startsWith('Pictures/'))).toEqual([]);
    expect(notes.join(' ')).toMatch(/cropped pictures/);
  });

  it('cuts down a cropped SVG picture after drawing it as PNG, in RTF and OpenDocument', async () => {
    // a browser draws an SVG file onto a canvas only from an <img>, not with createImageBitmap
    // (HTML Living Standard, 8.10 createImageBitmap: an SVG blob is rejected), so cropPicture,
    // like the program's, here takes only pictures it can read as bitmaps
    const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200"/></svg>';
    const svgDoc = (): DocText => {
      const d = croppedDoc();
      return { ...d, objects: { 1: { ...d.objects[1], src: `data:image/svg+xml;base64,${btoa(SVG)}` } as DocObject } };
    };
    const drawn: { w: number; h: number }[] = [];
    const svgToPng = async (_svg: string, w: number, h: number) => { drawn.push({ w, h }); return WHOLE; };
    const crops: string[] = [];
    const bitmapsOnly = async (b: Uint8Array, mime: string) => { crops.push(`${mime}:${hex(b)}`); return mime === 'image/svg+xml' ? null : PART; };
    const s = strFromU8(await writeRtf(svgDoc(), { cropPicture: bitmapsOnly, svgToPng })).replace(/\s/g, '');
    expect(s).toContain(hex(PART));
    expect(crops).toEqual([`image/png:${hex(WHOLE)}`]);
    // (the whole picture drawn: twice the width shown, half of it cut off, at 300 dpi)
    expect(drawn[0].w).toBe(Math.round(100 * 300 / 72));
    expect(drawn[0].h).toBe(Math.round(100 * 300 / 72));
    crops.length = 0;
    const notes: string[] = [];
    const out = await writeDocumentFile(svgDoc(), 'x.odt', { ...deps, svgToPng, cropPicture: bitmapsOnly }, notes);
    const pics = Object.entries(unzipSync(out)).filter(([k]) => k.startsWith('Pictures/')).map(([, v]) => hex(v));
    expect(pics).toEqual([hex(PART)]);
    expect(notes).toEqual([]);
    // (no way to draw it: left out, with the note, never saved whole)
    const bare = unzipSync(await writeOdt(svgDoc(), { cropPicture: bitmapsOnly, warn: (x) => notes.push(x) }));
    expect(Object.keys(bare).filter((k) => k.startsWith('Pictures/'))).toEqual([]);
    expect(notes.join(' ')).toMatch(/cropped pictures/);
  });
});

describe('#316 a line break in a Word list item', () => {
  // ECMA-376 Part 1, 17.3.3.1 (w:br, a text-wrapping break by default, stays in its paragraph) and
  // 17.9.1 abstractNum with w:nsid (a list from the file, kept as Word had it)
  it('is saved back as one list paragraph with a w:br, not as two paragraphs', async () => {
    const nb = '<w:abstractNum w:abstractNumId="0"><w:nsid w:val="1A2B3C4D"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>';
    const body = '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Dissolve aspirin</w:t></w:r><w:r><w:br/><w:t>in ethanol.</w:t></w:r></w:p>'
      + '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Filter.</w:t></w:r></w:p>';
    const file = wordFile(body, undefined, { 'word/numbering.xml': `<?xml version="1.0"?><w:numbering ${W}>${nb}</w:numbering>` }, `<Relationship Id="rIdN" Type="${R}numbering" Target="numbering.xml"/>`);
    const { doc } = await readDocx(file);
    const x = strFromU8(unzipSync(await writeDocx(doc, deps))['word/document.xml']);
    const paras = [...x.matchAll(/<w:p>.*?<\/w:p>|<w:p\/>/g)].map((m) => m[0]).filter((p) => /<w:t[ >]/.test(p));
    expect(paras).toHaveLength(2);
    expect(paras[0]).toMatch(/Dissolve aspirin.*<w:br\/>.*in ethanol\./);
    expect(paras[0]).not.toContain('<w:numId w:val="0"/>');
  });

  it('is saved back as one paragraph in Word\'s List Paragraph style with contextual spacing too', async () => {
    // ECMA-376 Part 1, 17.3.1.9 (w:contextualSpacing): no space between paragraphs of one style, as
    // Word's List Paragraph has it
    const nb = '<w:abstractNum w:abstractNumId="0"><w:nsid w:val="1A2B3C4D"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>';
    const styles = '<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:pPr><w:ind w:left="720"/><w:contextualSpacing/></w:pPr></w:style>';
    const p = (t: string) => `<w:p><w:pPr><w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr><w:contextualSpacing/></w:pPr>${t}</w:p>`;
    const body = p('<w:r><w:t>Dissolve aspirin</w:t></w:r><w:r><w:br/><w:t>in ethanol.</w:t></w:r>') + p('<w:r><w:t>Filter.</w:t></w:r>');
    const file = wordFile(body, styles, { 'word/numbering.xml': `<?xml version="1.0"?><w:numbering ${W}>${nb}</w:numbering>` }, `<Relationship Id="rIdN" Type="${R}numbering" Target="numbering.xml"/>`);
    const { doc } = await readDocx(file);
    const x = strFromU8(unzipSync(await writeDocx(doc, deps))['word/document.xml']);
    const paras = [...x.matchAll(/<w:p>.*?<\/w:p>|<w:p\/>/g)].map((m) => m[0]).filter((q) => /<w:t[ >]/.test(q));
    expect(paras).toHaveLength(2);
    expect(paras[0]).toMatch(/Dissolve aspirin.*<w:br\/>.*in ethanol\./);
    expect(paras[0]).toContain('<w:numId w:val="');
    expect(paras[0]).not.toContain('<w:numId w:val="0"/>');
  });
});

describe('#222 OpenDocument tables: repeated cells and rows', () => {
  const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"';
  const odt = (table: string) => zipFiles([['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false],
    ['content.xml', strToU8(`<?xml version="1.0" encoding="UTF-8"?><office:document-content ${NS}><office:body><office:text><table:table table:name="T1">${table}</table:table></office:text></office:body></office:document-content>`), true]]);
  const c = (t: string) => `<table:table-cell office:value-type="string"><text:p>${t}</text:p></table:table-cell>`;
  const textOf = (d: DocText) => tableOf(d).rows.map((r) => r.map((x) => rt.plainText(x.runs)));

  it('puts each repeated cell and row in, so later values stay in their columns', () => {
    // ODF 1.3 Part 3 §19.675 table:number-columns-repeated and §19.678 table:number-rows-repeated
    const t = '<table:table-column table:number-columns-repeated="4"/>'
      + `<table:table-row>${c('Aspirin')}<table:table-cell table:number-columns-repeated="2"/>${c('135')}</table:table-row>`
      + `<table:table-row table:number-rows-repeated="2">${c('-')}${c('-')}${c('-')}${c('-')}</table:table-row>`;
    expect(textOf(readOdt(odt(t)).doc)).toEqual([['Aspirin', '', '', '135'], ['-', '-', '-', '-'], ['-', '-', '-', '-']]);
  });

  it('holds a huge repeat to a table\'s size, not a million cells', () => {
    const t = `<table:table-row>${c('a')}<table:table-cell table:number-columns-repeated="16384"/></table:table-row><table:table-row table:number-rows-repeated="1048576">${c('')}</table:table-row>`;
    const tab = tableOf(readOdt(odt(t)).doc);
    expect(tab.cols.length).toBeLessThanOrEqual(63);
    expect(tab.rows.length).toBeLessThanOrEqual(5000);
  });

  it('leaves out empty rows repeated at the end, not thousands of blank rows', () => {
    // (as a spreadsheet's rows are often written: the rest of the sheet, empty, as one repeated row)
    const t = `<table:table-row>${c('Aspirin')}</table:table-row><table:table-row table:number-rows-repeated="2">${c('-')}</table:table-row>` +
      `<table:table-row table:number-rows-repeated="1048576"><table:table-cell/></table:table-row>`;
    expect(textOf(readOdt(odt(t)).doc)).toEqual([['Aspirin'], ['-'], ['-']]);
    // (an empty row not repeated is one the person made, and stays)
    expect(textOf(readOdt(odt(`<table:table-row>${c('Aspirin')}</table:table-row><table:table-row>${c('')}</table:table-row>`)).doc)).toEqual([['Aspirin'], ['']]);
  });
});

describe('#222 a table made here wider than Word\'s 63 columns opens whole again', () => {
  // Word's own tables have at most 63 columns, the limit a table from another program's file is held
  // to; a table made here has no such limit, and its file says how wide it is
  const wide = (): DocText => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const table = emptyTable(2, 70, 10);
    table.rows[0][0].runs = [{ text: 'first' }];
    table.rows[0][69].runs = [{ text: 'last' }];
    return { ...d, runs: [objectRun(1, n)], paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'table', table } } };
  };
  const check = (got: { doc: DocText; warnings: string[] }) => {
    const t = tableOf(got.doc);
    expect(t.cols).toHaveLength(70);
    expect(rt.plainText(t.rows[0][69].runs)).toBe('last');
    expect(got.warnings.join(' ')).not.toMatch(/63 columns/);
  };

  it('Word', async () => check(await readDocx(await writeDocx(wide(), deps))));
  it('RTF', async () => check(readRtf(await writeRtf(wide(), {}))));
  it('OpenDocument', async () => check(readOdt(await writeOdt(wide(), {}))));

  it('says so when a table from another program\'s Word file is cut to 63 columns', async () => {
    const grid = `<w:tblGrid>${'<w:gridCol w:w="100"/>'.repeat(70)}</w:tblGrid>`;
    const { doc, warnings } = await readDocx(wordFile(`<w:tbl><w:tblPr/>${grid}<w:tr>${cell('a').repeat(70)}</w:tr></w:tbl><w:p/>`));
    expect(tableOf(doc).cols).toHaveLength(63);
    expect(warnings.join(' ')).toMatch(/63 columns/);
    const r = readRtf(strToU8(`{\\rtf1\\ansi\\trowd\\intbl ${'x\\cell '.repeat(70)}\\row\\pard}`));
    expect(tableOf(r.doc).cols).toHaveLength(63);
    expect(r.warnings.join(' ')).toMatch(/63 columns/);
  });
});

describe('#222 one very wide row does not pad every row without limit', () => {
  // Word allows 63 columns in a table (the limit docx-read already holds w:gridSpan to; ECMA-376
  // Part 1, 17.4.48 tblGrid); every row is filled out to the widest, so the width is held to it
  it('Word: a grid of 100000 columns', async () => {
    const grid = `<w:tblGrid>${'<w:gridCol w:w="100"/>'.repeat(100000)}</w:tblGrid>`;
    const rows = `<w:tr>${cell('a')}</w:tr>`.repeat(20);
    const { doc } = await readDocx(wordFile(`<w:tbl><w:tblPr/>${grid}${rows}</w:tbl><w:p/>`));
    const t = tableOf(doc);
    expect(t.cols.length).toBeLessThanOrEqual(63);
    expect(t.rows.every((r) => r.length === t.cols.length)).toBe(true);
    expect(rt.plainText(t.rows[0][0].runs)).toBe('a');
  });

  it('RTF: one row of 20000 cells', () => {
    // RTF 1.9.1, Table Definitions: \cell ends a cell, \row a row
    const s = `{\\rtf1\\ansi\\trowd\\intbl ${'x\\cell '.repeat(20000)}\\row${'\\trowd\\intbl y\\cell\\row'.repeat(50)}\\pard}`;
    const t = tableOf(readRtf(strToU8(s)).doc);
    expect(t.cols.length).toBeLessThanOrEqual(63);
    expect(t.rows).toHaveLength(51);
    expect(rt.plainText(t.rows[1][0].runs)).toBe('y');
  });
});

describe('#224 Word formatting kept through a round trip', () => {
  it('keeps a single strikethrough when double strikethrough is turned off beside it', async () => {
    // ECMA-376 Part 1, 17.3.2.37 (w:strike) and 17.3.2.9 (w:dstrike): each its own toggle; dstrike off doesn't turn strike off
    const { doc } = await readDocx(wordFile('<w:p><w:r><w:rPr><w:strike/><w:dstrike w:val="0"/></w:rPr><w:t>struck</w:t></w:r></w:p>'));
    expect(doc.runs.find((r) => r.text.includes('struck'))?.strike).toBe(true);
  });

  it('takes off a style\'s double strikethrough where a run turns it off, and only that', async () => {
    // ECMA-376 Part 1, 17.3.2.9 (w:dstrike) with 17.7.3 (style hierarchy): a run's own val="0" turns
    // off the double strikethrough its paragraph style gives; a style's single one (17.3.2.37) stays
    const styles = '<w:style w:type="paragraph" w:styleId="Dbl"><w:name w:val="Dbl"/><w:rPr><w:dstrike/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="One"><w:name w:val="One"/><w:rPr><w:strike/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="DblOff"><w:name w:val="DblOff"/><w:basedOn w:val="Dbl"/><w:rPr><w:dstrike w:val="0"/></w:rPr></w:style>';
    const body = '<w:p><w:pPr><w:pStyle w:val="Dbl"/></w:pPr><w:r><w:rPr><w:dstrike w:val="0"/></w:rPr><w:t>plain</w:t></w:r><w:r><w:t>double</w:t></w:r></w:p>' +
      '<w:p><w:pPr><w:pStyle w:val="One"/></w:pPr><w:r><w:rPr><w:dstrike w:val="0"/></w:rPr><w:t>single</w:t></w:r></w:p>' +
      '<w:p><w:pPr><w:pStyle w:val="DblOff"/></w:pPr><w:r><w:t>based</w:t></w:r></w:p>';
    const { doc } = await readDocx(wordFile(body, styles));
    const run = (t: string) => doc.runs.find((r) => r.text.includes(t))!;
    expect(run('plain').strike).toBeFalsy();
    expect(run('double')).toMatchObject({ strike: true, dstrike: true });
    expect(run('single').strike).toBe(true);
    expect(run('single').dstrike).toBeFalsy();
    expect(run('based').strike).toBeFalsy();
  });

  it('keeps a password spin count of 0', async () => {
    // ECMA-376 Part 1, 17.15.1.29 documentProtection: w:cryptSpinCount is a count of hash iterations, 0 among them
    const settings = `<?xml version="1.0"?><w:settings ${W}><w:documentProtection w:edit="readOnly" w:enforcement="1" w:cryptProviderType="rsaAES" w:cryptAlgorithmClass="hash" w:cryptAlgorithmType="typeAny" w:cryptAlgorithmSid="14" w:cryptSpinCount="0" w:hash="aGFzaA==" w:salt="c2FsdA=="/></w:settings>`;
    const { doc } = await readDocx(wordFile('<w:p/>', undefined, { 'word/settings.xml': settings }, `<Relationship Id="rIdT" Type="${R}settings" Target="settings.xml"/>`));
    expect(doc.protect?.spin).toBe(0);
  });
});
