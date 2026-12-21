// @vitest-environment jsdom
//
// Whole-app review #1497: old Word documents (.doc). Files made here by the published layout
// ([MS-DOC], tests/doc-binary-maker.ts): sections (2.8.26 PlcfSed, 2.9.245 Sepx, sprmSBkc 0x3009),
// merged table cells (2.9.321 TDefTableOperand, 2.9.317 TCGRF, 2.9.342 VerticalMergeFlag), the
// paragraph formatting of styles (2.9.333 UpxPapx) and symbols (2.9.47 CSymbolOperand).

import { describe, it, expect } from 'vitest';
import { cfbStreams, writeCfb } from '../src/io/cfb';
import { readDoc } from '../src/io/doc-binary';
import type { DocText } from '../src/document/document';
import * as rt from '../src/richtext';
import { listMarkers } from '../src/text/paragraphs';
import { Buf, makeDoc, sprm, type TestStyle } from './doc-binary-maker';

/** The FIB's fc/lcb pairs start here in the maker's files (FibRgFcLcb97 after 32 + 2 + 28 + 2 + 88 + 2 bytes). */
const PAIRS = 154;

/** A file with more put at the end of its table stream (what a FIB pair points to) or of its text stream (`at` is told where). */
function patched(bytes: Uint8Array, pair: number, table: (at: (more: number[]) => number) => number[]): Uint8Array {
  const s = cfbStreams(bytes);
  const wd = [...s.get('WordDocument')!], tb = [...s.get('1Table')!];
  const data = table((more) => { const at = wd.length; wd.push(...more); return at; });
  const put = (off: number, v: number) => { for (let k = 0; k < 4; k++) wd[off + k] = (v >>> (8 * k)) & 0xff; };
  put(PAIRS + 8 * pair, tb.length);
  put(PAIRS + 8 * pair + 4, data.length);
  tb.push(...data);
  return writeCfb([['WordDocument', new Uint8Array(wd)], ['1Table', new Uint8Array(tb)]]);
}

/** Sections starting at these places, each with its sprmSBkc (null for no properties at all), and where the last ends. */
const withSections = (bytes: Uint8Array, secs: { cp: number; bkc: number | null }[], end: number): Uint8Array => patched(bytes, 6, (at) => {
  const b = new Buf();
  for (const s of secs) b.u32(s.cp);
  b.u32(end);
  for (const s of secs) b.u16(0).u32(s.bkc === null ? 0xffffffff : at(new Buf().u16(3).bytes(sprm(0x3009, s.bkc)).b)).u16(0).u32(0);
  return b.b;
});

/** The font table (SttbfFfn, entry 15) with these fonts. */
const withFonts = (bytes: Uint8Array, names: string[]): Uint8Array => patched(bytes, 15, () => {
  const b = new Buf().u16(names.length).u16(0);
  for (const name of names) b.u8(39 + 2 * name.length + 2).bytes(new Array<number>(39).fill(0)).bytes([...name].flatMap((c) => [c.charCodeAt(0), 0])).u16(0);
  return b.b;
});

const lines = (d: DocText) => rt.plainText(d.runs).split('\n');
const tableOf = (d: DocText) => { const o = Object.values(d.objects).find((x) => x.kind === 'table'); if (o?.kind !== 'table') throw new Error('no table'); return o.table; };

describe('.doc sections (V08-11)', () => {
  const paras = [{ text: 'Title\x0c' }, { text: 'Body\x0c' }, { text: 'Last\r' }];

  it('a continuous section break ends its paragraph and starts no new page', () => {
    const { doc } = readDoc(withSections(makeDoc(paras), [{ cp: 0, bkc: null }, { cp: 6, bkc: 0 }, { cp: 11, bkc: null }], 16));
    expect(lines(doc)).toEqual(['Title', 'Body', 'Last']);
    // (a section that doesn't say how it starts, starts a page: 2.6.4 sprmSBkc)
    expect(doc.paras.map((p) => !!p.pageBreak)).toEqual([false, false, true]);
  });

  it('a page break inside a section still breaks the page where the next section is continuous', () => {
    const { doc } = readDoc(withSections(makeDoc(paras), [{ cp: 0, bkc: null }, { cp: 11, bkc: 0 }], 16));
    expect(doc.paras.map((p) => !!p.pageBreak)).toEqual([false, true, false]);
  });

  it('a numbered item after a continuous section break has its own number', () => {
    const item = sprm(0x460b, 1, 0);
    const bytes = makeDoc([{ text: 'One\x0c', pap: item }, { text: 'Two\r', pap: item }], [], undefined, {}, [{ nfc: 0 }]);
    const { doc } = readDoc(withSections(bytes, [{ cp: 0, bkc: null }, { cp: 4, bkc: 0 }], 8));
    expect(listMarkers(doc.paras)).toEqual(['1.', '2.']);
  });
});

describe('.doc merged cells (V08-16)', () => {
  const inTable = sprm(0x2416, 1);
  /** A row's end mark: its cells' edges (twips) and their TCGRF flags. */
  const rowEnd = (edges: number[], flags: number[] = [], more: number[] = []) => {
    const op = new Buf().u8(edges.length - 1);
    for (const x of edges) op.u16(x);
    for (const f of flags) op.u16(f).at(op.length + 18);
    return { text: '\x07', pap: [...sprm(0x2416, 1), ...sprm(0x2417, 1), ...sprm(0xd608, (op.length + 1) & 0xff, (op.length + 1) >> 8), ...op.b, ...more] };
  };
  const cells = (...t: string[]) => t.map((x) => ({ text: `${x}\x07`, pap: inTable }));
  const shape = (d: DocText) => tableOf(d).rows.map((r) => r.map((c) => `${rt.plainText(c.runs)}${c.span ? `>${c.span}` : ''}${c.rowSpan ? `v${c.rowSpan}` : ''}`));

  it('a header cell over two columns is merged over them, and the next one is over the third', () => {
    const { doc } = readDoc(makeDoc([
      ...cells('Conditions', 'Yield'), rowEnd([0, 3600, 5400]),
      ...cells('1', 'THF', '85%'), rowEnd([0, 1800, 3605, 5400]),
      { text: 'After\r' },
    ]));
    expect(shape(doc)).toEqual([['Conditions>2', '', 'Yield'], ['1', 'THF', '85%']]);
    expect(tableOf(doc).cols).toEqual([90, 90, 90]);
  });

  it('cells merged by their flags, across and down, are one cell', () => {
    // horzMerge in the low two bits (2 the first, 1 the rest), vertMerge in bits 5 and 6 (3 the first, 1 the rest)
    const { doc } = readDoc(makeDoc([
      ...cells('Entry', 'Both', '', 'C'), rowEnd([0, 1000, 2000, 3000, 4000], [3 << 5, 2, 1, 0]),
      ...cells('', 'x', 'y', 'z'), rowEnd([0, 1000, 2000, 3000, 4000], [1 << 5, 0, 0, 0]),
      { text: 'After\r' },
    ]));
    expect(shape(doc)).toEqual([['Entryv2', 'Both>2', '', 'C'], ['', 'x', 'y', 'z']]);
  });

  it('cells merged by sprms after the row\'s definition (sprmTMerge, sprmTVertMerge) are one cell', () => {
    const e = [0, 1000, 2000, 3000];
    const { doc } = readDoc(makeDoc([
      ...cells('A', '', 'C'), rowEnd(e, [], [...sprm(0x5624, 0, 2), ...sprm(0xd62b, 2, 2, 3)]),
      ...cells('d', 'e', ''), rowEnd(e, [], sprm(0xd62b, 2, 2, 1)),
      { text: 'After\r' },
    ]));
    expect(shape(doc)).toEqual([['A>2', '', 'Cv2'], ['d', 'e', '']]);
  });

  it('a row that starts further in keeps its cells in their columns', () => {
    const { doc } = readDoc(makeDoc([
      ...cells('a', 'b', 'c'), rowEnd([0, 1000, 2000, 3000]),
      ...cells('Sum'), rowEnd([2000, 3000]),
      { text: 'After\r' },
    ]));
    expect(shape(doc)).toEqual([['a', 'b', 'c'], ['>2', '', 'Sum']]);
  });

  it('keeps every cell\'s text when the rows\' edges make more columns than a table has', () => {
    // (a row's cells under one set of paragraph properties: the maker has room for one page of them)
    const row = (n: number) => [{ text: Array.from({ length: 20 }, (_, k) => `${n}.${k}\x07`).join(''), pap: inTable }, rowEnd(Array.from({ length: 21 }, (_, k) => n * 40 + k * 1000))];
    const { doc } = readDoc(makeDoc([0, 1, 2, 3].flatMap(row)));
    const t = tableOf(doc);
    expect(t.cols.length).toBeLessThanOrEqual(63);
    expect(t.rows.flat().map((c) => rt.plainText(c.runs)).filter(Boolean).length).toBe(80);
    expect(t.rows.every((r) => r.length === t.cols.length)).toBe(true);
    // (while a header cell in a table that fits is merged as it should be)
    expect(shape(readDoc(makeDoc([...cells('Conditions', 'Yield'), rowEnd([0, 3600, 5400]), ...cells('1', '2', '3'), rowEnd([0, 1800, 3600, 5400])])).doc)[0][2]).toBe('Yield');
  });

  it('opens rows whose edges are damaged (going back, or all the same) with their text in order', () => {
    const { doc } = readDoc(makeDoc([
      ...cells('a', 'b', 'c'), rowEnd([500, 400, 400, 60000], [1, 1, 1]),
      ...cells('d', 'e', 'f'), rowEnd([0, 1000, 2000, 3000], [2, 2, 3]),
      { text: 'After\r' },
    ]));
    expect(shape(doc).map((r) => r.map((c) => c.replace(/>\d+$/, '')).filter(Boolean))).toEqual([['a', 'b', 'c'], ['d', 'e', 'f']]);
    expect(tableOf(doc).cols.every((w) => w > 0)).toBe(true);
    // (and a header cell over two of three columns lands over them)
    const ok = readDoc(makeDoc([...cells('H', 'Y'), rowEnd([0, 2000, 3000]), ...cells('d', 'e', 'f'), rowEnd([0, 1000, 2000, 3000])])).doc;
    expect(shape(ok)[0]).toEqual(['H>2', '', 'Y']);
  });
});

describe('.doc paragraph formatting from styles (V08-17)', () => {
  // twips little-endian; sprmPJc 0x2461, sprmPDyaAfter 0xA414, sprmPDyaLine 0x6412 (LSPD: 480 twips, a multiple), sprmPDxaLeft 0x845E
  const body = [...sprm(0x2461, 3), ...sprm(0xa414, 120, 0), ...sprm(0x6412, 0xe0, 1, 1, 0), ...sprm(0x845e, 0xd0, 2)];
  const styles: TestStyle[] = [{ sti: 0 }, { sti: 66, base: 0, papx: body }, { sti: 0x0ffe, base: 1, papx: [...sprm(0x2407, 1), ...sprm(0xa414, 240, 0)] }];

  it('a paragraph takes its style\'s alignment, spacing, line spacing and indent', () => {
    const { doc } = readDoc(makeDoc([{ text: 'Text\r', istd: 1 }], [], styles));
    expect(doc.paras[0]).toMatchObject({ align: 'justify', spaceAfter: 6, line: 2, indent: 36 });
  });

  it('a style takes what it doesn\'t set from the style it is based on', () => {
    const { doc } = readDoc(makeDoc([{ text: 'First\r' }, { text: 'Text\r', istd: 2 }], [], styles));
    expect(doc.paras[1]).toMatchObject({ align: 'justify', spaceAfter: 12, line: 2, indent: 36, pageBreak: true });
  });

  it('the paragraph\'s own settings win, also those that put a default back', () => {
    // left, 0 after, no page break, exactly 12 pt (a negative dyaLine, not a multiple)
    const own = [...sprm(0x2461, 0), ...sprm(0xa414, 0, 0), ...sprm(0x2407, 0), ...sprm(0x6412, 0x10, 0xff, 0, 0)];
    const p = readDoc(makeDoc([{ text: 'First\r' }, { text: 'Text\r', istd: 2, pap: own }], [], styles)).doc.paras[1];
    expect(p.align).toBeUndefined();
    expect(p.pageBreak).toBeUndefined();
    expect(p.spaceAfter ?? 0).toBe(0);
    expect(p).toMatchObject({ linePt: 12, lineRule: 'exact', indent: 36 });
    expect(p.line).toBeUndefined();
  });

  it('a table cell\'s paragraph takes its style\'s too', () => {
    const { doc } = readDoc(makeDoc([{ text: 'x\x07', istd: 1, pap: sprm(0x2416, 1) }, { text: '\x07', pap: [...sprm(0x2416, 1), ...sprm(0x2417, 1)] }, { text: 'After\r' }], [], styles));
    expect(tableOf(doc).rows[0][0].paras?.[0]).toMatchObject({ align: 'justify', spaceAfter: 6 });
  });

  it('styles based on each other in a circle are read all the same', () => {
    const loop: TestStyle[] = [{ sti: 0, base: 1, papx: sprm(0x2461, 1) }, { sti: 66, base: 0, papx: sprm(0xa414, 120, 0) }];
    expect(readDoc(makeDoc([{ text: 'Text\r', istd: 1 }], [], loop)).doc.paras[0]).toMatchObject({ align: 'center', spaceAfter: 6 });
  });
});

describe('.doc symbols (V08-18)', () => {
  const FONTS = ['Times New Roman', 'Arial', 'Symbol', 'Wingdings'];
  // sprmCFSpec 0x0855 and sprmCSymbol 0x6A09 (font index, character)
  const symbol = (font: number, ch: number) => [...sprm(0x6a09, font, 0, ch & 0xff, ch >> 8), ...sprm(0x0855, 1)];

  it('a symbol of the Symbol font reads as the letter it shows, in the font of the text', () => {
    // Symbol 0x64 is delta (Adobe Symbol encoding)
    const { doc } = readDoc(withFonts(makeDoc([{ text: '( 7.26 (s)\r', runs: [[0, 1, symbol(2, 0xf064)]] }]), FONTS));
    expect(lines(doc)[0]).toBe('δ 7.26 (s)');
    expect(new Set(doc.runs.map((r) => r.font))).toEqual(new Set(['Times New Roman']));
  });

  it('a symbol of another symbol font keeps that font and its character', () => {
    const { doc } = readDoc(withFonts(makeDoc([{ text: 'ok (\r', runs: [[3, 4, symbol(3, 0xf0fc)]] }]), FONTS));
    expect(doc.runs.find((r) => r.text.includes('\uf0fc'))?.font).toBe('Wingdings');
  });

  it('reads symbols in footnotes and table cells', () => {
    const bytes = makeDoc([{ text: 'See\x02\r' }, { text: '(\x07', pap: sprm(0x2416, 1), runs: [[0, 1, symbol(2, 0xf061)]] }, { text: '\x07', pap: [...sprm(0x2416, 1), ...sprm(0x2417, 1)] }, { text: 'After\r', runs: [[6, 12, symbol(2, 0x62)]] }], [{ at: 3, text: '(((' }]);
    const { doc } = readDoc(withFonts(bytes, FONTS));
    expect(rt.plainText(tableOf(doc).rows[0][0].runs)).toBe('α');
    const note = Object.values(doc.objects).find((o) => o.kind === 'note');
    expect(note?.kind === 'note' && rt.plainText(note.runs)).toBe('βββ');
  });

  it('text typed in the Symbol font reads as the letters it shows', () => {
    const font = (n: number) => sprm(0x4a4f, n, 0);
    const { doc } = readDoc(withFonts(makeDoc([{ text: 'a-Pinene (a)\r', runs: [[0, 1, font(2)]] }]), FONTS));
    expect(lines(doc)[0]).toBe('α-Pinene (a)');
    expect(doc.runs.some((r) => r.font === 'Symbol')).toBe(false);
  });
});
