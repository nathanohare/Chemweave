// @vitest-environment jsdom
//
// Lows of Word, RTF and OpenDocument files, tracked changes and metafiles, fourth part. Every file here is built in the test
// itself (simulated, not made by another program); the markup follows ECMA-376 Part 1, RTF 1.9.1, ODF 1.3, [MS-EMF] and PNG
// (third edition). No chemistry value is checked.
import { docMode } from './doc-mode-harness';
import { describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, unzlibSync, zipSync, zlibSync } from 'fflate';
import { bookmarkInner, bookmarkPara } from '../src/document/bookmarks';
import { DocLayouter } from '../src/document/doc-layout';
import { pdfTarget } from '../src/document/doc-paint';
import { newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';
import { decideEverywhere, relinkMoved } from '../src/document/revisions';
import { entryMark, tofEntries } from '../src/document/toc';
import { readDocx } from '../src/io/docx-read';
import { writeDocx, type DocxDeps } from '../src/io/docx-write';
import { withOverlaidText } from '../src/io/phonetic';
import { ColumnRoom } from '../src/io/repeat-room';
import { readRtf, writeRtf } from '../src/io/rtf';
import type { ParaStyle, TextRun } from '../src/model';
import { placed } from '../src/render/emf';
import { emfToSvg } from '../src/render/emf-read';
import { crc32 } from '../src/render/image-header';
import { uprightPicture } from '../src/render/upright';
import * as rt from '../src/richtext';

// ---------------------------------------------------------------- pictures

const word = (n: number) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255];
const chunk = (name: string, data: ArrayLike<number>): number[] => { const inner = [...Array.from(name, (c) => c.charCodeAt(0)), ...Array.from(data)]; return [...word(inner.length - 4), ...inner, ...word(crc32(new Uint8Array(inner)))]; };
/** The chunks of a PNG, each with its name and data. */
const chunksOf = (b: Uint8Array): [string, Uint8Array][] => {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), out: [string, Uint8Array][] = [];
  for (let at = 8; at < b.length; at += 12 + dv.getUint32(at)) out.push([String.fromCharCode(...b.subarray(at + 4, at + 8)), b.slice(at + 8, at + 8 + dv.getUint32(at))]); // bounded: every chunk has 12 bytes besides its data
  return out;
};

describe('an animated PNG that says it is shown turned', () => {
  /** Two frames of gray: 3 across and 2 down, then one of 2 by 1 at (1, 1); orientation `turn`. */
  const moving = (turn: number) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...chunk('IHDR', [...word(3), ...word(2), 8, 0, 0, 0, 0]), ...chunk('acTL', [...word(2), ...word(0)]),
    ...chunk('eXIf', [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, turn, 0, 0, 0, 0, 0, 0]),
    ...chunk('fcTL', [...word(0), ...word(3), ...word(2), ...word(0), ...word(0), 0, 1, 0, 10, 0, 0]),
    ...chunk('IDAT', zlibSync(new Uint8Array([0, 1, 2, 3, 2, 3, 3, 3]))),
    ...chunk('fcTL', [...word(1), ...word(2), ...word(1), ...word(1), ...word(1), 0, 1, 0, 10, 0, 0]),
    ...chunk('fdAT', [...word(2), ...zlibSync(new Uint8Array([1, 7, 1]))]), ...chunk('IEND', [])]);
  /** The rows of a frame's gray pixels, its filter 1 (Sub) taken off. */
  const rows = (data: Uint8Array, w: number) => {
    const raw = unzlibSync(data), out: number[][] = [];
    for (let at = 0; at < raw.length; at += w + 1) { const row = [...raw.subarray(at + 1, at + 1 + w)]; if (raw[at] === 1) for (let i = 1; i < w; i++) row[i] = (row[i] + row[i - 1]) & 255; out.push(row); } // bounded: w + 1 is at least 1
    return out;
  };
  it('keeps every frame when it is made upright', async () => {
    // (the pixels: 1 2 3 over 4 5 6, the second row by filter 2, Up; then 7 8 by filter 1. Orientation 6: the first row is shown at the right, Exif 2.32, 4.6.4 A)
    const p = { mime: 'image/png', bytes: moving(6) }, got = await uprightPicture(p);
    const all = chunksOf(got.bytes), of = (name: string) => all.filter(([n]) => n === name).map(([, d]) => d), num = (d: Uint8Array, at: number) => new DataView(d.buffer).getUint32(at);
    expect([num(of('IHDR')[0], 0), num(of('IHDR')[0], 4)]).toEqual([2, 3]);
    expect(rows(of('IDAT')[0], 2)).toEqual([[4, 1], [5, 2], [6, 3]]);
    expect(of('fcTL')).toHaveLength(2);
    // (2 by 1 at the lower right corner is 1 by 2 at the lower left)
    expect([4, 8, 12, 16].map((at) => num(of('fcTL')[1], at))).toEqual([1, 2, 0, 1]);
    expect(rows(of('fdAT')[0].slice(4), 1)).toEqual([[7], [8]]);
    expect([num(of('fcTL')[1], 0), num(of('fdAT')[0], 0)]).toEqual([1, 2]);
    // (upright now: it is not turned again)
    expect(await uprightPicture(got)).toBe(got);
  });
  it('is turned over for each of the ways Exif names', async () => {
    const shown: Record<number, number[][]> = { 2: [[3, 2, 1], [6, 5, 4]], 3: [[6, 5, 4], [3, 2, 1]], 4: [[4, 5, 6], [1, 2, 3]], 5: [[1, 4], [2, 5], [3, 6]], 7: [[6, 3], [5, 2], [4, 1]], 8: [[3, 6], [2, 5], [1, 4]] };
    for (const [turn, want] of Object.entries(shown)) {
      const got = await uprightPicture({ mime: 'image/png', bytes: moving(Number(turn)) });
      expect(rows(chunksOf(got.bytes).find(([n]) => n === 'IDAT')![1], want[0].length), turn).toEqual(want);
    }
  });
});

describe('a metafile', () => {
  const ints = (...v: number[]) => new Uint8Array(new Int32Array(v).buffer);
  const join = (...parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
  const emf = (...recs: [number, Uint8Array][]) => join(ints(1, 108, 0, 0, 999, 499, 0, 0, 1000, 500, 0x464d4520, 0x10000, 0, 0, 0, 0, 0, 0, 0, 10000, 10000, 100, 100, 0, 0, 0, 100000, 100000).subarray(0, 108),
    ...recs.map(([type, body]) => join(ints(type, 8 + body.length), body)), ints(14, 20, 0, 16, 20));
  const f = (v: number) => new Int32Array(new Float32Array([v]).buffer)[0];
  /** A bitmap `w` pixels across and one down, 32 bits each, of one color (0xRRGGBB). */
  const dib = (color: number, w = 1) => ({ head: ints(40, w, -1, 1 | (32 << 16), 0, 0, 0, 0, 0, 0), bits: ints(...new Array<number>(w).fill(color)) });
  /** EMR_BITBLT (76) or EMR_ALPHABLEND (114) of a bitmap onto the box at 10, 20. */
  const blt = (type: 76 | 114, rop: number, d: { head: Uint8Array; bits: Uint8Array }, x = 0, form = [1, 0, 0, 1, 0, 0]): [number, Uint8Array] => {
    const w = d.bits.length / 4, at = type === 114 ? 108 : 100;
    return [type, join(ints(0, 0, 1, 1, 10, 20, w, 1, rop | 0, x, 0, ...form.map(f), 0, 0, at, d.head.length, at + d.head.length, d.bits.length, ...(type === 114 ? [w, 1] : [])), d.head, d.bits)];
  };
  /** The first pixel of each picture drawn, as red, green, blue and alpha. */
  const pixels = (svg: string) => [...svg.matchAll(/base64,([^"]+)"/g)].map((m) => {
    const png = Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0));
    return [...unzlibSync(chunksOf(png).find(([n]) => n === 'IDAT')![1]).subarray(1, 5)];
  });
  it('turns over what a bitmap record left where the next one says so, whatever bitmap that one has', () => {
    // (0x00550009: DSTINVERT, wingdi.h)
    expect(pixels(emfToSvg(emf(blt(76, 0x00cc0020, dib(0xff0000)), blt(76, 0x00550009, dib(0x00ffff))))!.svg)).toEqual([[0, 255, 255, 255]]);
    // (a shape through its mask, turned over before and after: only the shape is drawn, clear round it, though nothing shows of the first alone)
    expect(emfToSvg(emf(blt(76, 0x00550009, dib(0x00ffff))))).toBeNull();
    expect(pixels(emfToSvg(emf(blt(76, 0x00550009, dib(0x00ffff)), blt(76, 0x008800c6, dib(0x000000)), blt(76, 0x00550009, dib(0x00ffff))))!.svg)).toEqual([[255, 255, 255, 255]]);
    expect(pixels(emfToSvg(emf(blt(76, 0x00550009, dib(0x00ffff)), blt(76, 0x008800c6, dib(0xffffff)), blt(76, 0x00550009, dib(0x00ffff))))!.svg)).toEqual([[0, 0, 0, 0]]);
  });
  it('draws nothing of a bitmap for a mirrored part that lies left of it', () => {
    const blend = 0x01ff0000, some = blt(76, 0x00cc0020, dib(0xff0000));
    expect(pixels(emfToSvg(emf(some, blt(114, blend, dib(0x0000ff, 4), 0, [-1, 0, 0, 1, -1, 0])))!.svg)).toHaveLength(1);
    expect(pixels(emfToSvg(emf(some, blt(114, blend, dib(0x0000ff, 4), 0, [-1, 0, 0, 1, 4, 0])))!.svg)).toHaveLength(2);
  });
});

describe('the columns of a workbook with very many settings', () => {
  it('are said to be left out only when some were', () => {
    const room = new ColumnRoom();
    for (let i = 0; i < 512; i++) room.upTo(0, 16383, 1);
    expect(room.upTo(0, 0, 1)).toBe(0);
    expect(room.cut).toBe(false);
    expect(room.upTo(0, 16383, 1)).toBeLessThan(16383);
    expect(room.cut).toBe(true);
  });
});

describe('a picture cropped to its right edge and made smaller for an EMF', () => {
  it('has none of the columns cut off read', () => {
    let first = Infinity;
    const w = 200, h = 40, own = new Uint8Array(w * h * 4).fill(255);
    const rgba = new Proxy(own, { get: (t, k) => { const i = typeof k === 'string' ? Number(k) : NaN; if (Number.isInteger(i)) first = Math.min(first, Math.floor((i % (w * 4)) / 4)); const v = Reflect.get(t, k, t) as unknown; return typeof v === 'function' ? (v as () => unknown).bind(t) : v; } });
    const got = placed({ kind: 'image', x: 0, y: 0, w: 1, h: 2, crop: { l: 0.9, t: 0, r: 0, b: 0 } } as never, { w, h, rgba }, 72 * 4);
    expect(got).not.toBeNull();
    expect(first).toBeGreaterThanOrEqual(150);
    expect(first).toBeLessThan(200);
  });
});

// ---------------------------------------------------------------- Word, RTF

const deps: DocxDeps = { async picture() { return { png: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), w: 10, h: 10 }; }, async svgToPng() { return new Uint8Array(); } };
const rtf = (s: string) => readRtf(Uint8Array.from(s, (c) => c.charCodeAt(0))).doc;
const documentXml = async (t: DocText) => strFromU8(unzipSync(await writeDocx(t, deps))['word/document.xml']);
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const field = (instr: string, result: string) => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${result}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;
const seq = (): DocObject => ({ kind: 'seq', name: 'Figure' });

describe('a Word reference to part of a header', () => {
  it('keeps the words it showed where a page field follows them', async () => {
    const header = (own: string, after: string) => `<?xml version="1.0"?><w:hdr xmlns:w="${W}"><w:p><w:bookmarkStart w:id="1" w:name="Head"/>${own}<w:bookmarkEnd w:id="1"/>${after}</w:p></w:hdr>`;
    const file = (shown: string, own: string, after: string) => zipSync({
      '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
      '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`),
      'word/document.xml': strToU8(`<?xml version="1.0"?><w:document xmlns:w="${W}" xmlns:r="${REL}"><w:body><w:p><w:r><w:t xml:space="preserve">See </w:t></w:r>${field('REF Head', `<w:r><w:t>${shown}</w:t></w:r>`)}</w:p><w:sectPr><w:headerReference w:type="default" r:id="rId8"/></w:sectPr></w:body></w:document>`),
      'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId8" Type="${REL}/header" Target="header1.xml"/></Relationships>`),
      'word/header1.xml': strToU8(header(own, after)),
    });
    const words = async (shown: string, own = '<w:r><w:t xml:space="preserve">Report </w:t></w:r>', after = field('PAGE', '<w:r><w:t>1</w:t></w:r>')) => { const { doc } = await readDocx(file(shown, own, after)); return doc.runs.map((r) => (r.obj === undefined ? r.text : JSON.stringify(doc.objects[r.obj].kind))).join('').trim(); };
    expect(await words('Report')).toBe('See Report');
    // (one that showed all of it stays a field, and so does one whose words have a field after them that shows nothing)
    expect(await words('Report 1')).toBe('See "field"');
    expect(await words('Report', `<w:r><w:t xml:space="preserve">Report </w:t></w:r>`, field('SET Lot 7', ''))).toBe('See "field"');
    // (with no space between them)
    expect(await words('p.', '<w:r><w:t>p.</w:t></w:r>')).toBe('See p.');
    expect(await words('p.1', '<w:r><w:t>p.</w:t></w:r>')).toBe('See "field"');
  });
});

describe('a table of figures with two captions in one table', () => {
  const cell = (words: string, obj: number) => ({ runs: [{ text: 'Figure ' }, objectRun(obj, {}), { text: `. ${words}` }], paras: [{}] });
  const doc = (): DocText => ({ ...newDocument(), runs: [objectRun(1, {}), { text: '\n' }, objectRun(4, {})], paras: [{}, {}],
    objects: { 1: { kind: 'table', table: { cols: [100, 100], head: 0, lines: 'grid', rows: [[cell('One', 2), { runs: [{ text: '' }] }], [{ runs: [{ text: '' }] }, cell('Two', 3)]] } } as DocObject, 2: seq(), 3: seq(), 4: { kind: 'tof', name: 'Figure' } as DocObject } });
  it('has each line go to its own caption', async () => {
    const t = doc(), marks = tofEntries(t, 'Figure').map(entryMark);
    expect(new Set(marks).size).toBe(2);
    expect(marks.map((m) => [bookmarkPara(t, m), bookmarkInner(t, m)?.cell])).toEqual([[0, { r: 0, c: 0 }], [0, { r: 1, c: 1 }]]);
    const lay = new DocLayouter({ measure: (s, size) => s.length * size * 0.5, drawingSize: () => ({ w: 10, h: 10 }) }).layout(t), ys = marks.map((m) => pdfTarget(t, lay, `#${m}`)!.to!.y);
    expect(ys[1]).toBeGreaterThan(ys[0]);
    // (in the files each has a bookmark of its own, once, and a line that names it)
    const xml = await documentXml(t), names = [...xml.matchAll(/w:anchor="(_Toc\d+)"/g)].map((m) => m[1]);
    expect(new Set(names).size).toBe(2);
    for (const n of names) { expect(n.length).toBeLessThanOrEqual(40); expect(xml.split(`w:name="${n}"`)).toHaveLength(2); }
    const out = new TextDecoder().decode(await writeRtf(t)), to = [...out.matchAll(/HYPERLINK \\\\l "(_Toc\d+)"/g)].map((m) => m[1]);
    expect(new Set(to).size).toBe(2);
    for (const n of to) expect(out.split(`{\\*\\bkmkstart ${n}}`)).toHaveLength(2);
  });
});

describe('a table of figures with captions in a table, opened again', () => {
  const cell = (words: string, obj: number) => ({ runs: [{ text: 'Figure ' }, objectRun(obj, {}), { text: `. ${words}` }], paras: [{}] });
  const doc = (): DocText => ({ ...newDocument(), runs: [objectRun(1, {}), { text: '\n' }, objectRun(4, {})], paras: [{}, {}],
    objects: { 1: { kind: 'table', table: { cols: [100], head: 0, lines: 'grid', rows: [[cell('One', 2)], [cell('Two', 3)]] } } as DocObject, 2: seq(), 3: seq(), 4: { kind: 'tof', name: 'Figure' } as DocObject } });
  const again: Record<string, (t: DocText) => Promise<DocText>> = {
    Word: async (t) => (await readDocx(await writeDocx(t, deps))).doc,
    RTF: async (t) => readRtf(await writeRtf(t)).doc,
  };
  for (const [name, turn] of Object.entries(again)) it(`has no bookmark left on them from the last save, so each line goes to its own when the rows are turned round (${name})`, async () => {
    let t = doc();
    for (let k = 0; k < 3; k++) {
      t = await turn(t);
      const [id, o] = Object.entries(t.objects).find(([, x]) => x.kind === 'table')! as [string, Extract<DocObject, { kind: 'table' }>];
      expect(o.table.rows.flat().flatMap((c) => (c.paras ?? []).flatMap((p) => p.marks ?? []))).toEqual([]);
      t = { ...t, objects: { ...t.objects, [Number(id)]: { ...o, table: { ...o.table, rows: [...o.table.rows].reverse() } } } };
      const marks = tofEntries(t, 'Figure').map(entryMark);
      expect(marks.map((m) => bookmarkInner(t, m)?.cell?.r)).toEqual([0, 1]);
    }
    const names = [...(await documentXml(t)).matchAll(/w:name="(_Toc2\d+)"/g)].map((m) => m[1]);
    expect(names).toHaveLength(2);
    expect(new Set(names).size).toBe(2);
  });
});

describe('a field kept from Word that names a contents bookmark', () => {
  it('names it as the file has it when another heading takes the name', async () => {
    const t: DocText = { ...newDocument(), runs: [{ text: 'Old\nText\nNew\nSee ' }, objectRun(1, {}), { text: ' and ' }, { text: 'here', link: '#heading:2' }], paras: [{ style: 'Heading1', marks: ['_Toc100000002'] }, {}, { style: 'Heading1' }, {}],
      objects: { 1: { kind: 'field', code: 'word', instr: ' REF _Toc100000002 \\n \\h ', text: '1', target: '_Toc100000002' } as DocObject } };
    const xml = await documentXml(t), kept = /w:name="(_Toc100000002_kept)"/.exec(xml)?.[1];
    expect(kept).toBeTruthy();
    expect(xml).toContain(` REF ${kept} \\n \\h `);
    // (a bookmark named as the field is, beside a form field with that name)
    const u: DocText = { ...newDocument(), runs: [{ text: 'Old\nSee ' }, objectRun(1, {}), { text: '\n' }, objectRun(2, {})], paras: [{ marks: ['Ref'] }, {}, {}],
      objects: { 1: { kind: 'field', code: 'word', instr: ' REF Ref \\n \\h ', text: '1', target: 'Ref' } as DocObject, 2: { kind: 'form', type: 'text', name: 'Ref' } as DocObject } };
    expect(/ REF Ref_\w+ \\n \\h /.test(await documentXml(u))).toBe(true);
  });
});

describe('unnamed form fields beside bookmarks with their names', () => {
  it('are named without going through every name again for each', async () => {
    const n = 300, objects = Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, { kind: 'form', type: 'text' } as DocObject]));
    const t: DocText = { ...newDocument(), objects, runs: Array.from({ length: n }, (_, i): TextRun[] => [{ text: `${i ? '\n' : ''}a` }, objectRun(i + 1, {})]).flat(), paras: Array.from({ length: n }, (_, i): ParaStyle => ({ marks: [`Text${i + 1}`] })) };
    let asked = 0;
    const has = Set.prototype.has, spy = vi.spyOn(Set.prototype, 'has').mockImplementation(function (this: Set<unknown>, x: unknown) { if (typeof x === 'string' && x.startsWith('text')) asked++; return has.call(this, x); });
    let xml = '';
    try { xml = await documentXml(t); } finally { spy.mockRestore(); }
    const names = [...xml.matchAll(/<w:ffData><w:name w:val="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(names).size).toBe(n);
    expect(names).toContain(`Text${n + 1}`);
    expect(asked).toBeLessThan(20 * n);
  });
});

describe('an EQ field whose result is a hyphen that does not break', () => {
  it('has no other text put in by the readers of SI and manuscripts', () => {
    const xml = (inner: string) => { const d = new DOMParser().parseFromString(`<w:p xmlns:w="${W}">${inner}</w:p>`, 'application/xml'); withOverlaidText(d); return d.documentElement.textContent; };
    expect(xml('<w:fldSimple w:instr=" EQ \\o(a,b) "><w:r><w:noBreakHyphen/></w:r></w:fldSimple>')).toBe('');
    expect(xml('<w:fldSimple w:instr=" EQ \\o(a,b) "><w:r><w:softHyphen/></w:r></w:fldSimple>')).toBe('');
    expect(xml('<w:fldSimple w:instr=" EQ \\o(a,b) "><w:r><w:t> </w:t></w:r></w:fldSimple>')).toBe('ab');
    expect(xml(field('EQ \\o(a,b)', '<w:r><w:noBreakHyphen/></w:r>'))).toBe(' EQ \\o(a,b) ');
  });
});

describe('an .rtf file', () => {
  it('keeps the look and the tracked change of the spaces an equation field starts with', () => {
    const d = rtf('{\\rtf1\\ansi{\\*\\revtbl{Unknown;}{Researcher;}}x{\\field{\\*\\fldinst EQ \\\\o(a,b)}{\\fldrslt {\\deleted\\revauthdel1  }{\\b  }own}}y\\par}');
    expect(rt.plainText(d.runs).trimEnd()).toBe('x  owny');
    expect(d.runs.filter((r) => /^ +$/.test(r.text)).map((r) => [r.rev?.split('|')[0], !!r.bold])).toEqual([['del', false], [undefined, true]]);
  });
  it('has a line that ends in the entry’s own number and a page left as text', () => {
    const file = (line: string) => rtf(`{\\rtf1\\ansi A{\\xe{\\v vitamin}}\\par B\\par{\\field{\\*\\fldinst INDEX \\\\e "; "}{\\fldrslt ${line}}}\\par}`);
    const live = (d: DocText) => Object.values(d.objects).some((o) => o.kind === 'index');
    expect(live(file('vitamin; 4'))).toBe(true);
    expect(live(file('vitamin; B12; 4'))).toBe(false);
    expect(live(file('vitamin; 4; B12'))).toBe(true);
  });
  it('has a numbered list split from bullets count on from them', async () => {
    const t: DocText = { ...newDocument(), runs: [{ text: 'a\nb\nc\nd' }], paras: [{ list: 'bullet' }, { list: 'bullet' }, { list: 'number', level: 1 }, { list: 'number', level: 1, scheme: 'legal' }] };
    const out = new TextDecoder().decode(await writeRtf(t)), lists = out.split('{\\list\\').slice(1);
    expect(/\\levelstartat(\d+)/.exec(lists[lists.length - 1])![1]).toBe('2');
  });
});

// ---------------------------------------------------------------- tracked changes

const ins = 'ins|Researcher|2026-01-01T00:00:00Z', del = 'del|Researcher|2026-01-01T00:00:00Z';
const solvent = () => ({ text: 'Solvent' });
/** What entries each paragraph has, by its words. */
const entries = (t: DocText) => rt.plainText(t.runs).split('\n').map((s, i) => [s, (t.paras[i]?.xe ?? []).length]);

describe('a file opened with tracked changes', () => {
  const doc = (runs: TextRun[], paras: ParaStyle[]): DocText => ({ ...newDocument(), runs, paras });
  it('keeps the entry of a paragraph whose words were replaced, when the old words were put in elsewhere', () => {
    const t = relinkMoved(doc([{ text: 'Benzene', rev: del }, { text: 'Toluene', rev: ins }, { text: '\n' }, { text: 'Benzene\n', rev: ins }, { text: 'End' }], [{ xe: [solvent()] }, { xe: [solvent()] }, {}] as ParaStyle[]));
    expect(entries(decideEverywhere(t, true))).toEqual([['Toluene', 1], ['Benzene', 1], ['End', 0]]);
    // (a paragraph moved whole leaves its entry once)
    const moved = relinkMoved(doc([{ text: 'Benzene\n', rev: del }, { text: 'Mid\n' }, { text: 'Benzene\n', rev: ins }, { text: 'End' }], [{ xe: [solvent()] }, {}, { xe: [solvent()] }, {}] as ParaStyle[]));
    expect(entries(decideEverywhere(moved, true))).toEqual([['Mid', 0], ['Benzene', 1], ['End', 0]]);
  });
  it('loses the entry of a copy when the copy is rejected, though the original was changed in its middle', () => {
    for (const copy of ['Benzene', 'Benene']) {
      const t = relinkMoved(doc([{ text: 'Ben' }, { text: 'z', rev: del }, { text: 'ene\n' }, { text: `${copy}\n`, rev: ins }, { text: 'End' }], [{ xe: [solvent()] }, { xe: [solvent()] }, {}] as ParaStyle[]));
      expect(entries(decideEverywhere(t, false)), copy).toEqual([['Benzene', 1], ['End', 0]]);
    }
  });
  it('is read in time with many entries on paragraphs that say the same', () => {
    const n = 1000, runs: TextRun[] = [], paras: ParaStyle[] = [];
    for (let i = 0; i < n; i++) { runs.push({ text: 'Benzene\n', rev: del }); paras.push({ xe: [solvent()], marks: [`a${i}`] } as ParaStyle); }
    for (let i = 0; i < n; i++) { runs.push({ text: 'Benzene', rev: ins }, { text: ' x\n' }); paras.push({ xe: [solvent()], marks: [`b${i}`] } as ParaStyle); }
    let looked = 0;
    const some = Array.prototype.some, spy = vi.spyOn(Array.prototype, 'some').mockImplementation(function (this: unknown[], f: never, x?: unknown) { looked++; return some.call(this, f, x); });
    try { relinkMoved(doc([...runs, { text: 'End' }], [...paras, {}])); } finally { spy.mockRestore(); }
    // (at most 200 places with the entry are compared for each, not all 1,000)
    expect(looked / n).toBeLessThan(700);
  });
  it('compares two paragraphs once, however many entries and bookmarks they have', () => {
    const marks = (x: string) => Array.from({ length: 50 }, (_, i) => `${x}${i}`), some = () => Array.from({ length: 30 }, solvent);
    let read = 0;
    const lower = String.prototype.toLowerCase;
    String.prototype.toLowerCase = function (this: string) { read++; return lower.call(this); };
    try { relinkMoved(doc([{ text: 'Benzene\n', rev: del }, { text: 'Toluene', rev: ins }, { text: '\nEnd' }], [{ xe: some(), marks: marks('a') }, { xe: some(), marks: marks('b') }, {}] as ParaStyle[])); } finally { String.prototype.toLowerCase = lower; }
    // (each of the 100 bookmarks a few times, not 50 × 50 × 30)
    expect(read).toBeLessThan(2000);
    // (the last of many bookmarks still says that it is the same text)
    const t = relinkMoved(doc([{ text: 'Benzene\n', rev: del }, { text: 'Mid\n' }, { text: 'Toluene', rev: ins }, { text: '\nEnd' }], [{ xe: [solvent()], marks: [...marks('a'), 'Same'] }, {}, { xe: [solvent()], marks: [...marks('b'), 'same'] }, {}] as ParaStyle[]));
    expect(entries(decideEverywhere(t, true)).map(([, n]) => n)).toEqual([0, 1, 0]);
  });
  it('has the bookmark of text cut and pasted into a header there only, once the cut is accepted', () => {
    const base = newDocument(), t: DocText = { ...base, runs: [{ text: 'Alpha', rev: del }, { text: '\nBeta' }], paras: [{ marks: ['Here'] }, {}], hf: { ...base.hf!, bodies: { header: { runs: [{ text: 'Alpha' }], paras: [{ marks: ['Here'] }] } } } };
    const out = decideEverywhere(t, true);
    expect(out.paras.map((p) => p?.marks)).toEqual([undefined, undefined]);
    expect(out.hf!.bodies!.header!.paras![0].marks).toEqual(['Here']);
    // (where only some of a paragraph's words are cut, it keeps its own)
    const some = decideEverywhere({ ...t, runs: [{ text: 'The ' }, { text: 'quick ', rev: del }, { text: 'fox\nBeta' }] }, true);
    expect(some.paras.map((p) => p?.marks)).toEqual([['Here'], undefined]);
  });
  it('has the bookmarks of many moved paragraphs taken off in one go', () => {
    const n = 300, names = Array.from({ length: n }, (_, i) => `m${i}`), lines = names.map((x) => `word ${x}`).join('\n');
    const t: DocText = { ...newDocument(), runs: [...names.flatMap((x): TextRun[] => [{ text: `word ${x}`, rev: del }, { text: '\n' }]), objectRun(1, {})], paras: [...names.map((x) => ({ marks: [x] })), {}],
      objects: { 1: { kind: 'table', table: { cols: [100], head: 0, lines: 'grid', rows: [[{ runs: [{ text: lines, rev: ins }], paras: names.map((x) => ({ marks: [x] })) }]] } } as DocObject } };
    let filtered = 0;
    const filter = Array.prototype.filter, spy = vi.spyOn(Array.prototype, 'filter').mockImplementation(function (this: unknown[], f: never, x?: unknown) { if (this.length === n && typeof this[0] === 'string') filtered++; return filter.call(this, f, x) as never; });
    let out: DocText;
    try { out = decideEverywhere(t, true); } finally { spy.mockRestore(); }
    expect(out!.paras.some((p) => p?.marks)).toBe(false);
    expect((out!.objects[1] as { table: { rows: { paras: ParaStyle[] }[][] } }).table.rows[0][0].paras.map((p) => p.marks?.[0])).toEqual(names);
    expect(filtered).toBeLessThan(50);
  });
});

describe('text copied in No Markup and pasted into a text box', () => {
  it('has each index entry on its own paragraph, and none of one left out', async () => {
    const { dm, f, ta } = await docMode({
      runs: [{ text: 'Gone\n', rev: del }, { text: 'One\nTwo\n' }, objectRun(1, {})], paras: [{ xe: [{ text: 'Hidden' }] }, {}, { xe: [{ text: 'Second' }] }, {}],
      objects: { 1: { kind: 'textbox', runs: [{ text: '' }], w: 200, float: { wrap: 'front', x: 0, y: 40 } } },
    } as never);
    f.review = { mode: 'none' };
    f.ed.select(0, f.ed.text.indexOf('Two') + 3);
    const set: Record<string, string> = {};
    const send = (kind: string) => {
      const e = new Event(kind, { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'clipboardData', { value: { setData: (k: string, v: string) => { set[k] = v; }, getData: (k: string) => set[k] ?? '', types: Object.keys(set), files: [], items: [] } });
      ta.dispatchEvent(e);
    };
    send('copy');
    (dm as never as { startBox(id: number): void }).startBox(1);
    send('paste');
    await new Promise((r) => setTimeout(r, 50));
    const box = f.box!.ed.t;
    expect(rt.plainText(box.runs).split('\n').map((s, i) => [s, (box.paras?.[i]?.xe ?? []).map((x) => x.text)])).toEqual([['One', []], ['Two', ['Second']]]);
  }, 60_000);
});
