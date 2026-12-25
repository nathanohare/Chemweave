// @vitest-environment jsdom
//
// Small faults found by the outside reviews of merged work (coordinators #2354, #2368 and #2387): a bitmap picture's original in a
// PowerPoint file, hidden text of a web page, a plain underline over a double one, a field's switches in the Symbol font, publishers
// with tags, a typed minus sign in a filter, and Ctrl+Enter into a cell whose unit has a % in it. Every file is built here.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Deck } from '../src/deck/deck';
import { cslFromRef, endNoteRecord, refFromCsl, refFromEndNote } from '../src/document/live-cites';
import { readDoc } from '../src/io/doc-binary';
import { readPptx } from '../src/io/pptx-read';
import { writePptx } from '../src/io/pptx-write';
import { fromZotero } from '../src/library/online';
import { Doc } from '../src/model';
import * as rt from '../src/richtext';
import { filterValue } from '../src/sheet/filter-value';
import { parseRange } from '../src/sheet/refs';
import { lookOver, toggledLook, toggleLooks } from '../src/sheet/rich-text';
import { Workbook } from '../src/sheet/workbook';
import { htmlToRich } from '../src/text/html';
import { makeDoc } from './doc-binary-maker';
import { rig, stubBrowser } from './review-batch12-harness';

const R = (t: string) => parseRange(t)!;

describe('a bitmap picture with its background removed or sharpened in a PowerPoint file', () => {
  it('comes back as the original with its settings, by whatever name its type goes', async () => {
    // a 1 by 1 Windows bitmap ([MS-WMF] 2.2.2.9, a BITMAPINFOHEADER of 40 bytes, after a file header of 14)
    const bmp = new Uint8Array(58), v = new DataView(bmp.buffer);
    bmp.set([0x42, 0x4d]); v.setUint32(2, 58, true); v.setUint32(10, 54, true); v.setUint32(14, 40, true); v.setInt32(18, 1, true); v.setInt32(22, 1, true); v.setUint16(26, 1, true); v.setUint16(28, 24, true); v.setUint32(34, 4, true);
    const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 3, 0, 0, 0, 3]);
    for (const type of ['image/x-ms-bmp', 'image/dib', 'image/bmp']) {
      const host = new Doc(), d = Deck.blank(host), fx = { sharpen: 0.5, bg: { tol: 0.2 } };
      d.attach();
      host.edit('Picture', () => host.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 300, y2: 200, src: `data:${type};base64,${btoa(String.fromCharCode(...bmp))}`, px: { w: 1, h: 1 }, fx } as never));
      const bytes = await writePptx({ size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ layout: s.layout, doc: d.docOf(i), notes: s.notes })) }, { async picture() { return null; }, async svgToPng() { return PNG; }, async bakePicture() { return PNG; } });
      // (and one saved before, with the type as it was)
      const files = unzipSync(bytes), old = Object.fromEntries(Object.entries(files).map(([n, b]) => [n, n.startsWith('ppt/tags/') ? strToU8(strFromU8(b).replace('data:image/bmp;', `data:${type};`)) : b]));
      for (const file of [bytes, zipSync(old)]) {
        const pic = readPptx(file).slides[0].contents.shapes.find((s) => s.kind === 'picture')!;
        expect(pic.src, type).toMatch(/^data:image\/bmp;/);
        expect(pic.fx, type).toEqual(fx);
      }
    }
  });
});

describe('text a page or Word hides', () => {
  const pasted = (html: string) => { const got = htmlToRich(html); return got ? rt.plainText(got.runs) : ''; };
  it('is not pasted where its style has a second display no browser takes, or Word\'s mso-hide beside one', () => {
    expect(pasted('<p>a<span style="display:none;display:bogus">b</span>c</p>')).toBe('ac');
    expect(pasted('<html xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta name=ProgId content=Word.Document></head><body><p>a<span style="display:inline;mso-hide:all">b</span>c</p></body></html>')).toBe('ac');
    // (an e-mail's button that only Outlook leaves out: every other program shows it)
    expect(pasted('<p>a<a href="https://example.com" style="display:inline-block;mso-hide:all">b</a>c</p>')).toBe('abc');
    for (const shown of ['inline-block', 'block', 'table-cell', '-webkit-box', 'inline flex', 'inline  flex', 'inline-grid', 'math', 'initial']) expect(pasted(`<p>a<span style="display:none;display:${shown}">b</span>c</p>`).replace(/\s/g, ''), shown).toBe('abc');
  });
});

describe('an underline put on part of a cell with a double underline', () => {
  it('is a single one, on the text and on what is typed next', () => {
    const cell = { underline: true, excel: { u: 'double' } };
    const off = toggleLooks([{}, {}], 0, 1, 'underline', true, 'double');
    expect(off).toEqual([{ underline: false }, {}]);
    const on = toggleLooks(off, 0, 1, 'underline', true, 'double');
    expect(lookOver(cell, on[0])).toMatchObject({ underline: true, ukind: 'single' });
    expect(lookOver(cell, toggledLook({ underline: false }, 'underline', true, 'double'))).toMatchObject({ underline: true, ukind: 'single' });
    // (over a single one it is the cell's own)
    expect(toggleLooks([{ underline: false }], 0, 1, 'underline', true)).toEqual([{}]);
    expect(toggleLooks([{ underline: false }], 0, 1, 'underline', true, 'singleAccounting')).toEqual([{ underline: true, ukind: 'single' }]);
  });
  it('as Ctrl+U in the typing box does it', () => {
    stubBrowser();
    const o = rig(['S']), s = o.wb.sheet, view = o.priv.view;
    o.wb.edit('Fill', () => { s.setInput(0, 0, 'ab'); s.patchStyle(R('A1'), { underline: true, excel: { u: 'double' } } as never); });
    view.selectCell(0, 0);
    view.editCell();
    view.input.select(0, 2);
    view.styleTyping('underline'); view.styleTyping('underline');
    expect(view.input.charLooks[0]).toMatchObject({ underline: true, ukind: 'single' });
    document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks();
  });
});

describe('a field in the Symbol font in an old .doc file', () => {
  it('keeps the switches that start with \\* and the characters after a backslash', () => {
    // sprmCRgFtc0 (0x4A4F): the font table's third font, Symbol
    const symbol = [0x4f, 0x4a, 2, 0], fonts = ['Times New Roman', 'Arial', 'Symbol'];
    const read = (inst: string) => { const { doc } = readDoc(makeDoc([{ text: `x\x13${inst}\x15y\r`, runs: [[2, 2 + inst.length, symbol]] }], [], undefined, {}, [], [], [], fonts)); return rt.plainText(doc.runs); };
    expect(read(' EQ \\* jc2 \\* hps10 \\o\\ad(\\s\\up 9(a),b)')).toBe(read(' EQ \\o\\ad(\\s\\up 9(a),b)'));
    expect(read(' EQ \\o(a,b) \\* MERGEFORMAT')).toBe('xαβy');
    expect(read(' EQ \\* jc2 \\o(a,b)')).toBe('xαβy');
  });
});

describe('a reference\'s publisher with a publisher\'s own tags', () => {
  const T = '<named-content content-type="p">Example Press</named-content>', PLAIN = 'Example Press';
  it('is without them from Zotero, Word\'s citations and EndNote', () => {
    expect(fromZotero({ key: 'A', data: { itemType: 'book', title: 'A', publisher: T } } as never)).toMatchObject({ publisher: PLAIN });
    expect(fromZotero({ key: 'A', data: { itemType: 'thesis', title: 'A', university: T } } as never)).toMatchObject({ publisher: PLAIN });
    expect(refFromCsl({ type: 'book', title: 'A', publisher: T }).publisher).toBe(PLAIN);
    expect(refFromCsl({ type: 'thesis', title: 'A', authority: T }).publisher).toBe(PLAIN);
    const rec = new DOMParser().parseFromString(`<record><ref-type name="Book">6</ref-type><titles><title>A</title></titles><publisher>${T.replace(/</g, '&lt;')}</publisher></record>`, 'text/xml').documentElement;
    expect(refFromEndNote(rec as never, 'r1').publisher).toBe(PLAIN);
  });
  it('and EndNote\'s record too', () => {
    const record = `<record><ref-type name="Book">6</ref-type><titles><title>A</title></titles><publisher>${T.replace(/</g, '&lt;')}</publisher></record>`;
    const ref = refFromEndNote(new DOMParser().parseFromString(record, 'text/xml').documentElement as never, 'r1');
    for (const publisher of [PLAIN, T]) expect(endNoteRecord({ ...ref, publisher, live: { app: 'endnote', record } } as never)).toBe(record);
  });
  it('and the reference manager\'s own record keeps them when nothing was changed here', () => {
    const item = { id: 1, type: 'book', title: 'A', publisher: T };
    for (const publisher of [PLAIN, T]) expect(cslFromRef({ ...refFromCsl(item), publisher, live: { app: 'zotero', id: 1, item } } as never).publisher).toBe(T);
    expect(cslFromRef({ ...refFromCsl(item), publisher: 'Another Press', live: { app: 'zotero', id: 1, item } } as never).publisher).toBe('Another Press');
  });
});

describe('the spreadsheet', () => {
  beforeEach(() => stubBrowser());
  afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  it('a filter takes a typed minus sign, −, in a column with a unit of its own', () => {
    const wb = new Workbook(['S']), s = wb.sheet;
    wb.edit('Fill', () => { ['x', '-1', '-2', '3'].forEach((t, r) => s.setInput(r, 0, t)); s.patchStyle(R('A2:A4'), { numFmt: '0" widgets"' }); });
    expect(['−2 widgets', '-2 widgets', '3 widgets'].map((t) => filterValue(s, { r1: 1, r2: 3 }, 0, t))).toEqual([-2, -2, 3]);
    expect(filterValue(s, { r1: 1, r2: 3 }, 0, '−2')).toBe(-2);
    wb.edit('Percent', () => { ['-0.02', '0.5'].forEach((v, r) => s.setInput(r, 1, v)); s.patchStyle(R('B1:B2'), { numFmt: '0%' }); ['−2', 'n.d.'].forEach((v, r) => s.setInput(r, 2, v)); });
    expect(filterValue(s, { r1: 0, r2: 1 }, 1, '−2%')).toBe(-0.02);
    // (a column of text keeps the sign as typed, to find the cells that have it)
    expect(filterValue(s, { r1: 0, r2: 1 }, 2, '−2')).toBe('−2');
  });
  it('Ctrl+Enter from a date keeps its fractions of a second in a cell whose unit has a % in it', () => {
    const o = rig(['S']), s = o.wb.sheet, view = o.priv.view;
    // (noon and a half second of January 2, 2025)
    const at = 45659.5 + 0.5 / 86400;
    o.wb.edit('Fill', () => { s.setInput(0, 0, String(at)); s.patchStyle(R('A1'), { numFmt: 'yyyy-mm-dd hh:mm:ss' }); s.patchStyle(R('B1'), { numFmt: '0" mol%"' }); s.patchStyle(R('C1'), { numFmt: '0%' }); });
    view.select(R('A1:C1'), { r: 0, c: 0 });
    view.editCell();
    view.input.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(s.value(0, 1)).toBeCloseTo(at, 7);
    expect(s.value(0, 2)).toBeCloseTo(45659.5, 3);
  });
});
