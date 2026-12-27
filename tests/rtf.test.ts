// @vitest-environment jsdom
//
// RTF files in Document mode: opened (Word's and WordPad's RTF) and saved.

import { describe, it, expect } from 'vitest';
import { newDocument, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import { readRtf, writeRtf, rtfText, isRtf, dttmOf, RTF_CHANGES_NOTE } from '../src/io/rtf';
import * as rt from '../src/richtext';
import { decide } from '../src/document/revisions';
import type { TextRun } from '../src/model';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const bytes = (s: string) => new TextEncoder().encode(s);

function sample(): DocText {
  const d = newDocument();
  const H = d.styles.Heading1, N = d.styles.Normal;
  const runs: TextRun[] = [
    { ...runStyleOf(H), text: 'Synthesis of 3\n' },
    { ...runStyleOf(N), text: 'To ' },
    { ...runStyleOf(N), formula: true, text: 'CH2Cl2' },
    { ...runStyleOf(N), text: ' (5 mL) at −78 °C was added ' },
    { ...runStyleOf(N), italic: true, text: 'n' },
    { ...runStyleOf(N), text: '-BuLi' },
    { ...runStyleOf(N), color: '#c00000', bold: true, text: ' {care}' },
    { ...runStyleOf(N), obj: 1, text: '￼' },
    { ...runStyleOf(N), text: '\n' },
    { ...runStyleOf(N), obj: 2, text: '￼' },
    { ...runStyleOf(N), text: '\nYield 85% — 1.2 g' },
  ];
  return {
    ...d, runs,
    paras: [paraFromStyle(H, { style: 'Heading1' }), paraFromStyle(N, {}), paraFromStyle(N, {}), { ...paraFromStyle(N, { pageBreak: true }), align: 'center' }],
    objects: {
      1: { kind: 'note', runs: [{ ...runStyleOf(N), text: 'Freshly titrated.' }] },
      2: { kind: 'table', table: { cols: [100, 120], head: 1, lines: 'grid', rows: [[{ runs: [{ text: 'Entry' }] }, { runs: [{ text: 'Yield' }] }], [{ runs: [{ text: '1' }] }, { runs: [{ text: '85%' }] }]] } },
    },
  };
}

describe('RTF', () => {
  it('escapes its special characters and writes others as cp1252 or Unicode', () => {
    expect(rtfText('a{b}\\c')).toBe('a\\{b\\}\\\\c');
    expect(rtfText('é—')).toBe("\\'e9\\'97");
    expect(rtfText('−→')).toBe('\\u8722?\\u8594?');
  });

  it('saves a document and opens it again', async () => {
    const out = await writeRtf(sample());
    expect(isRtf(out)).toBe(true);
    const { doc } = readRtf(out);
    const text = rt.plainText(doc.runs);
    expect(text).toContain('Synthesis of 3');
    expect(text).toContain('CH2Cl2 (5 mL) at −78 °C was added n-BuLi {care}');
    expect(doc.paras[0].style).toBe('Heading1');
    expect(doc.runs.find((r) => r.text === 'n')?.italic).toBe(true);
    expect(doc.runs.find((r) => r.text === '2')?.sub).toBe(true);
    expect(doc.runs.find((r) => r.text.includes('{care}'))).toMatchObject({ bold: true, color: '#c00000' });
    const objs = Object.values(doc.objects);
    const note = objs.find((o) => o.kind === 'note');
    expect(note?.kind === 'note' && rt.plainText(note.runs)).toBe('Freshly titrated.');
    const tb = objs.find((o) => o.kind === 'table');
    expect(tb?.kind === 'table' && tb.table.rows.map((r) => r.map((c) => rt.plainText(c.runs)))).toEqual([['Entry', 'Yield'], ['1', '85%']]);
    expect(tb?.kind === 'table' && tb.table.cols).toEqual([100, 120]);
    expect(doc.paras[doc.paras.length - 1].pageBreak).toBe(true);
    expect(doc.paras[doc.paras.length - 1].align).toBe('center');
    expect(text.endsWith('Yield 85% — 1.2 g')).toBe(true);
  });

  it('keeps pictures and the page', async () => {
    const t = sample();
    t.objects[3] = { kind: 'picture', src: PNG, w: 72, h: 36, px: { w: 1, h: 1 } };
    t.runs = [...t.runs, { text: '\n' }, { obj: 3, text: '￼' }];
    t.page = { ...t.page, w: 595, h: 842, left: 50 };
    const { doc } = readRtf(await writeRtf(t));
    const pic = Object.values(doc.objects).find((o) => o.kind === 'picture');
    expect(pic).toMatchObject({ kind: 'picture', w: 72, h: 36, src: PNG });
    expect(doc.page).toMatchObject({ w: 595, h: 842, left: 50 });
  });

  it('opens RTF as Word and WordPad write it', () => {
    const src = String.raw`{\rtf1\ansi\ansicpg1252\deff0\nouicompat{\fonttbl{\f0\fnil\fcharset0 Calibri;}{\f1\fswiss Arial;}}
{\colortbl ;\red0\green0\blue255;}
{\*\generator Riched20 10.0.19041}\viewkind4\uc1
{\stylesheet{\s0 Normal;}{\s1\outlinelevel0 heading 1;}}
{\info{\author Robin}}
\pard\s1\sa200\sl276\slmult1\b\f1\fs32 Results\b0\par
\pard\sa200\sl276\slmult1\qj\f0\fs22 The \i ee\i0  was 98\'25 by HPLCUNI see \cf1 SI\cf0 .\par
{\*\shppict{\pict\pngblip\picw1\pich1\picwgoal720\pichgoal720 89504e470d0a1a0a}}{\nonshppict{\pict\wmetafile8 0102}}\par
}`.replace('UNI', '\\u8212?');
    const { doc } = readRtf(bytes(src));
    const text = rt.plainText(doc.runs);
    expect(text.startsWith('Results\nThe ee was 98% by HPLC— see SI.')).toBe(true);
    expect(doc.paras[0]).toMatchObject({ style: 'Heading1', spaceAfter: 10, line: 1.15 });
    expect(doc.paras[1].align).toBe('justify');
    expect(doc.runs[0]).toMatchObject({ font: 'Arial', size: 16, bold: true });
    expect(doc.runs.find((r) => r.text === 'SI')?.color).toBe('#0000ff');
    expect(Object.values(doc.objects).filter((o) => o.kind === 'picture')).toHaveLength(1);
  });
});

describe('Contents and indexes in a saved RTF file (#761)', () => {
  // (written as Word's TOC and INDEX fields since #815, so nothing is left out or said)
  it('writes a table of contents and an index as fields, with nothing left out', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: [{ ...N, obj: 1, text: '￼' }, { ...N, text: '\n' }, { ...N, obj: 2, text: '￼' }], paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'toc', levels: 3 }, 2: { kind: 'index' } } };
    const warned: string[] = [];
    const out = new TextDecoder('latin1').decode(await writeRtf(t, { warn: (n) => warned.push(n) }));
    expect(warned).toEqual([]);
    expect(out).toMatch(/\\fldinst\s*\{?\s*TOC /);
    expect(out).toMatch(/\\fldinst\s*\{?\s*INDEX/);
  });
});

describe('Tracked changes in RTF (#763)', () => {
  // a DTTM as RTF 1.9.1 and [MS-DOC] 2.9.75 lay it out: minutes in bits 0-5, hour 6-10, day 11-15, month 16-19, year less 1900 20-28
  const dttm = (y: number, mo: number, d: number, h: number, mi: number) => mi | (h << 6) | (d << 11) | (mo << 16) | ((y - 1900) << 20);

  it('opens deleted text as a tracked deletion, not as plain text', () => {
    const src = `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Times New Roman;}}{\\*\\revtbl {Unknown;}{Researcher;}}\\pard Stir {\\deleted\\revauthdel1\\revdttmdel${dttm(2026, 12, 4, 10, 30)} for 2 h }{\\revised\\revauth1\\revdttm${dttm(2026, 12, 4, 10, 31)} overnight }at room temperature.\\par}`;
    const { doc } = readRtf(bytes(src));
    expect(rt.plainText(doc.runs)).toBe('Stir for 2 h overnight at room temperature.');
    expect(doc.runs.find((r) => r.text === 'for 2 h ')?.rev).toBe('del|Researcher|2026-12-04T10:30:00Z');
    expect(doc.runs.find((r) => r.text === 'overnight ')?.rev).toBe('ins|Researcher|2026-12-04T10:31:00Z');
    expect(doc.runs.find((r) => r.text.startsWith('at room'))?.rev).toBeUndefined();
  });

  it('keeps an ordinary paragraph mark after deleted text as a paragraph mark, not a deletion, so saving keeps the paragraphs apart', async () => {
    const src = `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Times New Roman;}}{\\*\\revtbl {Unknown;}{Researcher;}}\\pard Keep{\\deleted\\revauthdel1  old}\\par Next\\par}`;
    const { doc } = readRtf(bytes(src));
    expect(rt.plainText(doc.runs)).toBe('Keep old\nNext');
    expect(doc.runs.find((r) => r.text.includes('\n'))?.rev).toBeUndefined();
    const again = readRtf(await writeRtf(doc, {})).doc;
    expect(rt.plainText(again.runs)).toBe('Keep old\nNext');
  });

  it('keeps a paragraph mark deleted inside the deleted group as a deletion, so accepting joins the paragraphs', async () => {
    const src = `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Times New Roman;}}{\\*\\revtbl {Unknown;}{Researcher;}}\\pard Keep{\\deleted\\revauthdel1  old\\par}Next\\par}`;
    const { doc } = readRtf(bytes(src));
    expect(doc.runs.find((r) => r.text.includes('\n'))?.rev).toBe('del|Researcher|');
    expect(rt.plainText(decide(doc, true).runs)).toBe('KeepNext');
    // (saved, it is still one)
    const again = readRtf(await writeRtf(doc, {})).doc;
    expect(rt.plainText(again.runs)).toBe('Keep old\nNext');
    expect(again.runs.find((r) => r.text.includes('\n'))?.rev).toBe('del|Researcher|');
    expect(rt.plainText(decide(again, true).runs)).toBe('KeepNext');
  });

  it('keeps a paragraph mark inserted inside the inserted group as an insertion, so rejecting joins the paragraphs', () => {
    const src = `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Times New Roman;}}{\\*\\revtbl {Unknown;}{Researcher;}}\\pard Keep{\\revised\\revauth1\\par New}\\par}`;
    const { doc } = readRtf(bytes(src));
    expect(doc.runs.find((r) => r.text.includes('\n'))?.rev).toBe('ins|Researcher|');
    expect(rt.plainText(decide(doc, false).runs)).toBe('Keep');
  });

  it('reads a DTTM with a day its month doesn\'t have as no date', () => {
    const src = `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Times New Roman;}}{\\*\\revtbl {Unknown;}{Researcher;}}\\pard Stir{\\deleted\\revauthdel1\\revdttmdel${dttm(2026, 2, 31, 10, 30)}  well}.\\par}`;
    expect(readRtf(bytes(src)).doc.runs.find((r) => r.text === ' well')?.rev).toBe('del|Researcher|');
  });

  it('writes no DTTM for a stored date whose day its month doesn\'t have', () => {
    expect(dttmOf('2026-02-31T10:30:00Z')).toBeNull();
    expect(dttmOf('2024-02-29T10:30:00Z')).not.toBeNull();
  });

  it('saves tracked deletions and insertions as RTF revision marks, which open again as they were', async () => {
    const src = `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Times New Roman;}}{\\*\\revtbl {Unknown;}{Researcher;}}\\pard Stir {\\deleted\\revauthdel1\\revdttmdel${dttm(2026, 12, 4, 10, 30)} for 2 h }{\\revised\\revauth1\\revdttm${dttm(2026, 12, 4, 10, 31)} overnight }at room temperature.\\par}`;
    const warned: string[] = [];
    const out = await writeRtf(readRtf(bytes(src)).doc, { warn: (n) => warned.push(n) });
    const s = new TextDecoder().decode(out);
    expect(s).toContain('{\\*\\revtbl {Unknown;}{Researcher;}}');
    expect(s).toContain(`\\deleted\\revauthdel1\\revdttmdel${dttm(2026, 12, 4, 10, 30)} for 2 h }`);
    expect(s).toContain(`\\revised\\revauth1\\revdttm${dttm(2026, 12, 4, 10, 31)} overnight }`);
    expect(warned).toEqual([]);
    const again = readRtf(out).doc;
    expect(rt.plainText(again.runs)).toBe('Stir for 2 h overnight at room temperature.');
    expect(again.runs.find((r) => r.text === 'for 2 h ')?.rev).toBe('del|Researcher|2026-12-04T10:30:00Z');
    expect(again.runs.find((r) => r.text === 'overnight ')?.rev).toBe('ins|Researcher|2026-12-04T10:31:00Z');
  });

  it('accepts a changed object and a formatting change, which RTF can\'t mark, and says so, and keeps a changed paragraph mark', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const del = 'del|Researcher|2026-12-04T10:30:00Z';
    const t: DocText = {
      ...d,
      runs: [{ ...N, text: 'Stir' }, { ...N, rev: del, text: ' well\n' }, { ...N, text: 'overnight' }, { ...N, rev: del, obj: 1, text: '￼' }, { ...N, bold: true, fmt: 'Researcher|2026-12-04T10:30:00Z|{}', text: '.' }],
      paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, {})],
      objects: { 1: { kind: 'picture', src: PNG, w: 10, h: 10 } },
    };
    const warned: string[] = [];
    const again = readRtf(await writeRtf(t, { warn: (n) => warned.push(n) })).doc;
    expect(warned).toEqual([RTF_CHANGES_NOTE]);
    // the deleted text and paragraph mark are kept as a deletion; the picture is taken away
    expect(rt.plainText(again.runs)).toBe('Stir well\novernight.');
    expect(again.runs.filter((r) => r.rev).map((r) => [r.text, r.rev])).toEqual([[' well\n', del]]);
    expect(Object.keys(again.objects)).toEqual([]);
  });
});

describe('Cropped pictures in RTF (#764)', () => {
  const HEX = Array.from(Uint8Array.from(atob(PNG.split(',')[1]), (c) => c.charCodeAt(0)), (b) => b.toString(16).padStart(2, '0')).join('');
  // \picwgoal2880 \pichgoal1440: 144 × 72 pt; \piccropl720 (36 pt), \piccropr360 (18 pt), \piccropt360 (18 pt) cut off its sides
  const src = `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Times New Roman;}}\\pard {\\pict\\pngblip\\picw1\\pich1\\picwgoal2880\\pichgoal1440\\piccropl720\\piccropr360\\piccropt360\\piccropb0\n${HEX}}\\par}`;

  it('opens a picture cropped with \\piccrop as cropped, the part left its size', () => {
    const { doc } = readRtf(bytes(src));
    const pic = Object.values(doc.objects).find((o) => o.kind === 'picture');
    // 144 − 36 − 18 = 90 pt wide, 72 − 18 = 54 pt high
    expect(pic).toMatchObject({ w: 90, h: 54, crop: { l: 0.25, r: 0.125, t: 0.25, b: 0 } });
  });

  it('saves it as the part shown, which opens again uncropped at the same size', async () => {
    const { doc } = readRtf(bytes(src));
    const again = readRtf(await writeRtf(doc, { cropPicture: async () => Uint8Array.from(atob(PNG.split(',')[1]), (c) => c.charCodeAt(0)) })).doc;
    const pic = Object.values(again.objects).find((o) => o.kind === 'picture');
    expect(pic).toMatchObject({ w: 90, h: 54 });
    expect(pic?.kind === 'picture' && pic.crop).toBeUndefined();
  });
});

describe('Cropped and scaled pictures in RTF: what a damaged or floating one gives', () => {
  const HEX = Array.from(Uint8Array.from(atob(PNG.split(',')[1]), (c) => c.charCodeAt(0)), (b) => b.toString(16).padStart(2, '0')).join('');
  const picOf = (src: string) => Object.values(readRtf(bytes(src)).doc.objects).find((o) => o.kind === 'picture');
  const doc = (body: string) => `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Times New Roman;}}\\pard ${body}\\par}`;

  it('reads a negative \\piccrop as a border, not cropping', () => {
    // RTF 1.9.1, Pictures, \piccroptN: "A positive value crops toward the center of the picture; a negative value
    // crops away from the center, adding a space border around picture"
    const pic = picOf(doc(`{\\pict\\pngblip\\picw1\\pich1\\picwgoal2880\\pichgoal1440\\piccropl-720\\piccropt-360\n${HEX}}`));
    expect(pic).toMatchObject({ w: 144, h: 72 });
    expect(pic?.kind === 'picture' && pic.crop).toBeUndefined();
  });

  it('reads a floating picture\'s cropping from its shape (cropFromLeft..., 65536ths of its size)', () => {
    // RTF 1.9.1, Drawing Object Properties: {\sp{\sn name}{\sv value}}; 16384 of 65536 is a quarter, 8192 an eighth
    const shp = `{\\shp{\\*\\shpinst\\shpleft0\\shptop0\\shpright2160\\shpbottom1260\\shpwr3{\\sp{\\sn shapeType}{\\sv 75}}{\\sp{\\sn cropFromLeft}{\\sv 16384}}{\\sp{\\sn cropFromRight}{\\sv 8192}}{\\sp{\\sn cropFromTop}{\\sv 16384}}{\\sp{\\sn pib}{\\sv {\\pict\\pngblip\\picw1\\pich1\\picwgoal2880\\pichgoal1440\n${HEX}}}}}{\\shprslt {\\pict\\pngblip\\picw1\\pich1\\picwgoal2880\\pichgoal1440\n${HEX}}}}`;
    const { doc: d } = readRtf(bytes(doc(shp)));
    const pics = Object.values(d.objects).filter((o) => o.kind === 'picture');
    // (one picture: the shape's own, in \sv, isn't read a second time)
    expect(pics).toHaveLength(1);
    // 144 × 72 pt less a quarter and an eighth of its width (108 − ... = 90) and a quarter of its height (54)
    expect(pics[0]).toMatchObject({ w: 90, h: 54, crop: { l: 0.25, r: 0.125, t: 0.25, b: 0 } });
  });

  it('reads a size of 0 or less as none, and a scale of 0 or less as 100% and one past 1000% as 1000%', () => {
    // \picw4 (pixels) at 0.75 pt each: 3 pt, when \picwgoal is 0
    expect(picOf(doc(`{\\pict\\pngblip\\picw4\\pich4\\picwgoal0\\pichgoal-20\\picscalex0\\picscaley-50\n${HEX}}`))).toMatchObject({ w: 3, h: 3 });
    expect(picOf(doc(`{\\pict\\pngblip\\picw4\\pich4\\picwgoal20\\pichgoal20\\picscalex99999\\picscaley100\n${HEX}}`))).toMatchObject({ w: 10, h: 1 });
  });
});

describe('Line breaks (Shift+Enter) in RTF (#765)', () => {
  function softDoc(): DocText {
    const d = newDocument();
    const H = runStyleOf(d.styles.Heading1), N = runStyleOf(d.styles.Normal);
    return {
      ...d,
      runs: [{ ...H, text: 'Synthesis of\nbenzoic acid\n' }, { ...N, text: 'First line\nsecond line\nOxidize toluene\nwith permanganate\n' }, { ...N, obj: 1, text: '￼' }],
      paras: [
        paraFromStyle(d.styles.Heading1, { style: 'Heading1' }), { ...paraFromStyle(d.styles.Heading1, { style: 'Heading1' }), soft: true },
        paraFromStyle(d.styles.Normal, {}), { ...paraFromStyle(d.styles.Normal, {}), soft: true },
        paraFromStyle(d.styles.Normal, { list: 'number' }), { ...paraFromStyle(d.styles.Normal, { list: 'number' }), soft: true, cont: true },
        paraFromStyle(d.styles.Normal, {}),
      ],
      objects: { 1: { kind: 'note', runs: [{ ...N, text: 'Note line\nnext line' }], paras: [{}, { soft: true }] } },
    };
  }

  it('writes a line break as \\line in its paragraph, not as a new paragraph', async () => {
    const s = new TextDecoder().decode(await writeRtf(softDoc()));
    expect(s).toContain('Synthesis of}\\line {');
    expect(s).toContain('First line}\\line {');
    expect(s).toContain('Oxidize toluene}\\line {');
    expect(s).toContain('Note line}\\line {');
    // one heading paragraph, not two
    expect(s.match(/\\pard\\plain\\s1\\outlinelevel0/g)).toHaveLength(1);
  });

  it('opens what it saves with the lines as lines of their paragraphs', async () => {
    const { doc } = readRtf(await writeRtf(softDoc()));
    expect(rt.plainText(doc.runs).split('\n').slice(0, 6)).toEqual(['Synthesis of', 'benzoic acid', 'First line', 'second line', 'Oxidize toluene', 'with permanganate']);
    expect(doc.paras.slice(0, 6).map((p) => [p.style ?? '', !!p.soft])).toEqual([['Heading1', false], ['Heading1', true], ['', false], ['', true], ['', false], ['', true]]);
    expect(doc.paras[5]).toMatchObject({ list: 'number', cont: true });
    const note = Object.values(doc.objects).find((o) => o.kind === 'note');
    expect(note?.kind === 'note' && note.paras?.[1]?.soft).toBe(true);
  });
});

describe('Bitmaps in RTF (\\dibitmap)', () => {
  it('opens a device-independent bitmap as a BMP picture', () => {
    // a packed DIB ([MS-WMF] 2.2.2.9): a 40-byte BITMAPINFOHEADER for 2 × 1 pixels at 24 bits, then one row of
    // pixels (blue, green, red each) padded to 4 bytes
    const le = (v: number, n: number) => Array.from({ length: n }, (_, i) => (v >>> (8 * i)) & 255);
    const dib = [...le(40, 4), ...le(2, 4), ...le(1, 4), ...le(1, 2), ...le(24, 2), ...le(0, 4), ...le(8, 4), ...le(0, 16), 0, 0, 255, 0, 255, 0, 0, 0];
    const hex = dib.map((b) => b.toString(16).padStart(2, '0')).join('');
    const { doc, warnings } = readRtf(bytes(`{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Times New Roman;}}\\pard {\\pict\\dibitmap0\\picw2\\pich1\\picwgoal30\\pichgoal15\n${hex}}\\par}`));
    expect(warnings).toEqual([]);
    const pic = Object.values(doc.objects).find((o) => o.kind === 'picture');
    expect(pic).toMatchObject({ w: 1.5, h: 0.75 });
    const got = pic?.kind === 'picture' ? Uint8Array.from(atob(pic.src.split(',')[1]), (c) => c.charCodeAt(0)) : new Uint8Array();
    expect(pic?.kind === 'picture' && pic.src.startsWith('data:image/bmp;')).toBe(true);
    // the BMP file header: "BM", the file's size (14 + 48), and its pixels 14 + 40 bytes in
    expect([...got.subarray(0, 14)]).toEqual([0x42, 0x4d, 62, 0, 0, 0, 0, 0, 0, 0, 54, 0, 0, 0]);
    expect([...got.subarray(14)]).toEqual(dib);
  });

  // a 40-byte BITMAPINFOHEADER ([MS-WMF] 2.2.2.3) for 1 × 1 pixels with `bits` a pixel and `compression` ([MS-WMF] 2.1.1.7:
  // 4 BI_JPEG, 5 BI_PNG), then `body`
  const le = (v: number, n: number) => Array.from({ length: n }, (_, i) => (v >>> (8 * i)) & 255);
  const dibOf = (bits: number, compression: number, body: number[]) => [...le(40, 4), ...le(1, 4), ...le(1, 4), ...le(1, 2), ...le(bits, 2), ...le(compression, 4), ...le(body.length, 4), ...le(0, 16), ...body];
  const rtfOf = (dib: number[]) => bytes(`{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Times New Roman;}}\\pard {\\pict\\dibitmap0\\picw1\\pich1\\picwgoal15\\pichgoal15\n${dib.map((b) => b.toString(16).padStart(2, '0')).join('')}}\\par}`);

  it('opens a bitmap whose pixels are a PNG file (BI_PNG) as that PNG', () => {
    const png = [...Uint8Array.from(atob(PNG.split(',')[1]), (c) => c.charCodeAt(0))];
    const { doc, warnings } = readRtf(rtfOf(dibOf(0, 5, png)));
    expect(warnings).toEqual([]);
    const pic = Object.values(doc.objects).find((o) => o.kind === 'picture');
    expect(pic?.kind === 'picture' && pic.src).toBe(PNG);
  });

  it('leaves out a bitmap whose JPEG pixels aren\'t a JPEG, or with 0 bits a pixel otherwise, and says so', () => {
    for (const dib of [dibOf(0, 4, [1, 2, 3, 4]), dibOf(0, 0, [0, 0, 0, 0])]) {
      const { doc, warnings } = readRtf(rtfOf(dib));
      expect(Object.values(doc.objects).filter((o) => o.kind === 'picture')).toEqual([]);
      expect(warnings).toEqual(['Pictures in RTF\'s older picture formats (metafiles, bitmaps) were left out.']);
    }
  });
});
