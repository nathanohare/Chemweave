// @vitest-environment jsdom
//
// Small faults the outside reviews of two merged groups found (coordinators #2399 and #2410): the diagram window's help, a new header
// row under a filter, a recovery copy on its way to another window, equation fields of old .doc files, hidden text of a web page,
// publishers and titles of references, and powers of ten typed with a unit. Every file is built here.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strToU8 } from 'fflate';
import { cslFromRef, endNoteRecord, refFromCsl, refFromEndNote } from '../src/document/live-cites';
import { untagged } from '../src/document/references';
import { readDoc } from '../src/io/doc-binary';
import { overlaidText } from '../src/io/phonetic';
import { Recovery } from '../src/keep/recovery';
import { memoryStore } from '../src/keep/store';
import * as rt from '../src/richtext';
import { filterValue } from '../src/sheet/filter-value';
import { parseRange } from '../src/sheet/refs';
import { newTable } from '../src/sheet/table-styles';
import { readWithUnit, unitEntry } from '../src/sheet/units';
import { Workbook } from '../src/sheet/workbook';
import { htmlToRich } from '../src/text/html';
import { askDiagram } from '../src/ui/diagram-dialog';
import { makeDoc } from './doc-binary-maker';
import { rig, stubBrowser } from './review-batch12-harness';

const R = (t: string) => parseRange(t)!;
const pasted = (html: string) => rt.plainText(htmlToRich(html).runs).trim();

describe('the diagram window\'s help', () => {
  it('speaks of no layout without levels', () => {
    const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
    D.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    D.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
    void askDiagram(null, { preview: () => '<svg xmlns="http://www.w3.org/2000/svg"/>', scale: 1 });
    expect(document.body.innerHTML).toContain('Shift+Tab moves it up');
    expect(document.body.innerHTML).not.toContain('In a layout with levels');
    document.body.replaceChildren();
  });
});

describe('Header Row turned on under a filter', () => {
  beforeEach(() => stubBrowser());
  afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  it('filters on what formulas that read the new header give now', () => {
    const { wb, priv } = rig(), s = wb.sheet;
    wb.edit('t', () => {
      ['=IF(A1="","none","named")', '3', '5'].forEach((t, r) => s.setInput(r + 1, 0, t));
      s.setTables([{ ...newTable(R('A2:A4'), []), header: false, columns: [{ name: 'Run' }] } as never]);
      s.setFilter({ range: R('A2:A4'), conditions: { 0: { kind: 'values', allowed: ['none'] } } });
    });
    priv.view.select(R('A2'));
    const box = document.querySelector<HTMLInputElement>('[data-table-opt="header"]')!;
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    expect(s.shownText(1, 0)).toBe('named');
    expect(s.hiddenRows.has(1)).toBe(true);
  });
});

describe('with recovery copies switched off', () => {
  it('the copy of a window that closes goes to the window that takes over, not away', async () => {
    const recovery = new Recovery(memoryStore());
    await recovery.adopt({ id: 1, name: '1.cdxml', mode: 'drawing', path: null, stamp: null, token: 1 } as never, 'tab-1.cdxml', strToU8('<CDXML/>'));
    const open = new Set([1]);
    const dropped = recovery.dropCopies((id) => open.has(id));
    open.delete(1);
    open.add(2);
    await Promise.all([dropped, recovery.move(1, 2)]);
    expect(recovery.count).toBe(1);
    await recovery.dropCopies((id) => open.has(id));
    expect(recovery.count).toBe(1);
    open.clear();
    await recovery.dropCopies((id) => open.has(id));
    expect(recovery.count).toBe(0);
  });
});

describe('an equation field of an old .doc file', () => {
  // sprmCRgFtc0 (0x4A4F): the font table's third font, Symbol
  const symbol = [0x4f, 0x4a, 2, 0], fonts = ['Times New Roman', 'Arial', 'Symbol'];
  const read = (inst: string, looks: [number, number, number[]][] = [[2, 2 + inst.length, symbol]]) =>
    rt.plainText(readDoc(makeDoc([{ text: `x\x13${inst}\x15y\r`, runs: looks }], [], undefined, {}, [], [], [], fonts)).doc.runs);
  it('in the Symbol font is read with a bracket in the quotes of a switch', () => {
    expect(read(' EQ \\* "Font (a)" \\o(b,c)')).toBe('xβχy');
    // (a quote mark with a backslash before it does not end the quotes)
    expect(read(' EQ \\* "Font \\"a\\" (b)" \\o(b,c)')).toBe('xβχy');
  });
  it('shows a character of Insert ▸ Symbol that has a backslash before it', () => {
    const inst = ' EQ \\o(\\(,c)', at = 2 + inst.indexOf('\\(,') + 1;
    // ([MS-DOC] 2.6.1: sprmCFSpec 0x0855, and sprmCSymbol 0x6A09 with the font and the character: in Symbol 0x61 is alpha and 0x2B a plus sign)
    const shown = (font: number, lo: number, hi: number) => read(inst, [[at, at + 1, [0x55, 0x08, 1, 0x09, 0x6a, font, 0, lo, hi]]]);
    expect(shown(2, 0x61, 0xf0)).toBe('xαcy');
    expect(shown(2, 0x2b, 0xf0)).toBe('x+cy');
    expect(shown(1, 0x62, 0)).toBe('xbcy');
    expect(shown(1, 0x29, 0)).toBe('x)cy');
    // (one of a font of signs has no letter to show here, and is no bracket)
    expect(shown(1, 0x4a, 0xf0)).toBe('xcy');
  });
  it('reads a quote mark, a backslash and a sign put in with Insert ▸ Symbol', () => {
    const put = (inst: string, lo: number, hi = 0) => { const at = 2 + inst.indexOf('('); return read(inst, [[at, at + 1, [0x55, 0x08, 1, 0x09, 0x6a, 1, 0, lo, hi]], [at + 1, 2 + inst.length, symbol]]); };
    expect(put(' EQ \\* "a( \\o(b,c)', 0x22)).toBe('xβχy');
    const inst = ' EQ \\o(a(b,c)', at = 2 + inst.indexOf('(b');
    const sign = (lo: number, hi: number) => read(inst, [[at, at + 1, [0x55, 0x08, 1, 0x09, 0x6a, 1, 0, lo, hi]]]);
    expect(sign(0x5c, 0)).toBe('xa\\bcy');
    expect(sign(0x4a, 0xf0)).toBe('xabcy');
  });
  it('is read with another in it that lays brackets or commas down', () => {
    expect(read(' EQ \\o(a,\x13 EQ \\o(b\\,,c\\)) \x15)', [])).toBe('xab,c)y');
  });
});

describe('an equation field that lays characters over one another', () => {
  it('is read with a backslash of the text before a letter', () => {
    expect(overlaidText('EQ \\o(a\\\\b,c)')?.text).toBe('a\\bc');
    expect(overlaidText('EQ \\o(a\\\\,c)')?.text).toBe('a\\c');
    // (a switch in it is still more than is read here)
    expect(overlaidText('EQ \\o(a\\f(1,2),c)')).toBeNull();
  });
});

describe('hidden text of a web page', () => {
  const shows = (style: string) => pasted(`<p>a<span style="${style}">b</span>c</p>`).replace(/\s/g, '') === 'abc';
  it('is not pasted where a second display is one no browser has', () => {
    // (CSS Display 3 §2: the one-word values, and one for the outside with one for the inside)
    for (const v of ['inline block', 'block bogus', 'table-bogus', '-webkit-bogus', 'flex grid', 'list-item flex', 'contents block']) expect(shows(`display:none;display:${v}`), v).toBe(false);
    for (const v of ['block flex', 'flex inline', 'list-item', 'block flow list-item', 'list-item block', 'table-footer-group', 'ruby-text', '-webkit-inline-box']) expect(shows(`display:none;display:${v}`), v).toBe(true);
  });
  it('is known with a comment in its style', () => {
    expect(shows('display:none /*c*/')).toBe(false);
    expect(shows('/* a; b */display:none')).toBe(false);
    expect(shows('display:none;display:/*c*/block')).toBe(true);
    expect(shows('display:none;/* display:block')).toBe(false);
    // (no comment in quotes or in an address)
    expect(shows('font-family:\'/*\';display:none')).toBe(false);
    expect(shows('background:url(a/*b.png);display:none')).toBe(false);
    expect(shows('background:url(a\'b.png);display:none')).toBe(false);
    expect(shows('background:url( \'a;b)\');display:none')).toBe(false);
    expect(shows(`background:url(${' '.repeat(30)}'a;b)');display:none`)).toBe(false);
    // (a function whose name only ends in url is none: it can have a comment)
    expect(shows('color:my-url(/*)*/);display:none')).toBe(false);
  });
});

describe('a button of an e-mail made for Outlook', () => {
  it('is pasted though the e-mail names Word\'s namespace', () => {
    const mail = (meta: string) => pasted(`<html xmlns:w="urn:schemas-microsoft-com:office:word"><head>${meta}</head><body><p>a<a href="https://example.com" style="display:inline-block;mso-hide:all">b</a>c</p></body></html>`);
    expect(mail('')).toBe('abc');
    expect(mail('<meta name="viewport" content="width=device-width">')).toBe('abc');
    expect(mail('<meta name=Generator content="Microsoft Word 15">')).toBe('ac');
    expect(mail('<meta name=ProgId content=Word.Document>')).toBe('ac');
    // (what Outlook sends on)
    expect(mail('<meta name=Generator content="Microsoft Word 15 (filtered medium)">')).toBe('abc');
  });
});

describe('a thesis in a citation manager\'s record', () => {
  const live = (item: object) => ({ live: { app: 'zotero', id: 1, item } });
  it('has its university where the publisher is only tags', () => {
    expect(refFromCsl({ type: 'thesis', title: 'A', publisher: '<b></b>', authority: 'Example University' }).publisher).toBe('Example University');
  });
  it('has the new university alone after it was changed, and none after it was deleted', () => {
    const item = { id: 1, type: 'thesis', title: 'A', authority: 'Example University' }, ref = { ...refFromCsl(item), ...live(item) };
    const back = (change: object) => refFromCsl(cslFromRef({ ...ref, ...change } as never) as never);
    expect(cslFromRef(ref as never)).toEqual(item);
    expect(cslFromRef({ ...ref, publisher: 'Another University' } as never)).toEqual({ id: 1, type: 'thesis', title: 'A', publisher: 'Another University' });
    expect(back({ publisher: '' }).publisher).toBe('');
    // (one saved with the tags it came with is not changed)
    const tagged = { ...item, publisher: '<b></b>' };
    expect(cslFromRef({ ...ref, publisher: '<b></b>', ...live(tagged) } as never)).toEqual(tagged);
    expect(back({ type: 'book' })).toMatchObject({ type: 'book', publisher: 'Example University' });
    expect(cslFromRef({ ...ref, type: 'book', publisher: '<b></b>', ...live(tagged) } as never)).toEqual({ id: 1, type: 'book', title: 'A', publisher: 'Example University' });
  });
});

describe('a reference with entities written twice', () => {
  it('is not taken for changed in a citation manager\'s record', () => {
    const item = { id: 1, type: 'book', title: 'A &amp;amp;lt; B', publisher: 'Example &amp;amp; Press' };
    expect(cslFromRef({ ...refFromCsl(item), live: { app: 'zotero', id: 1, item } } as never)).toEqual(item);
  });
  it('and one typed here, where the record has none, is a change', () => {
    const item = { id: 1, type: 'book', title: 'A & B' };
    expect(cslFromRef({ ...refFromCsl(item), title: 'A &amp; B', live: { app: 'zotero', id: 1, item } } as never)).toMatchObject({ title: 'A &amp; B' });
    // (a file saved with the record's own tags in the title)
    const tagged = { id: 1, type: 'book', title: 'A <i>B</i>' };
    expect(cslFromRef({ ...refFromCsl(tagged), title: 'A <i>B</i>', live: { app: 'zotero', id: 1, item: tagged } } as never)).toEqual(tagged);
    const record = '<record><ref-type name="Book">6</ref-type><titles><title>A &amp; B</title></titles></record>';
    const ref = refFromEndNote(new DOMParser().parseFromString(record, 'text/xml').documentElement as never, 'r1');
    expect(endNoteRecord({ ...ref, title: 'A &amp; B', live: { app: 'endnote', record } } as never)).toContain('A &amp;amp; B');
  });
  it('nor in EndNote\'s', () => {
    const record = '<record><ref-type name="Book">6</ref-type><titles><title>A</title></titles><publisher>Example &amp;amp;amp; Press</publisher></record>';
    const ref = refFromEndNote(new DOMParser().parseFromString(record, 'text/xml').documentElement as never, 'r1');
    expect(endNoteRecord({ ...ref, live: { app: 'endnote', record } } as never)).toBe(record);
  });
});

describe('a title with a link that has no address', () => {
  it('loses both its tags, and one that is no tag stays', () => {
    expect(untagged('<a>Press</a>')).toBe('Press');
    expect(untagged('The <a href="https://example.com">Example</a> Press</a>')).toBe('The Example Press');
    expect(untagged('Mean radius <a> of <a href="https://example.com">drops</a>')).toBe('Mean radius <a> of drops');
    expect(untagged('<a href="https://example.com">radius <a></a>')).toBe('radius <a>');
    // (text in the form of a tag, and a link that ends itself, close nothing)
    expect(untagged('<a>mean <a + b> text</a>')).toBe('mean <a + b> text');
    expect(untagged('<a>mean <a href="https://example.com"/> text</a>')).toBe('mean text');
  });
});

describe('a power of ten typed with a unit', () => {
  it('is that number in a cell', () => {
    expect(readWithUnit('1.5e-3 mL')).toEqual({ value: 0.0015, format: '0.0000" mL";"−"0.0000" mL"' });
    expect(readWithUnit('−2E3 mg')).toMatchObject({ value: -2000 });
    expect(readWithUnit('1e-3mL')).toMatchObject({ value: 0.001 });
    expect(unitEntry('9.5e1 %', undefined, '%').input).toBe('9.5e1');
    expect(unitEntry('1.5e−2 %', undefined, '%').input).toBe('1.5e-2');
    expect(unitEntry('2e5%', undefined, '%').input).toBe('2e5%');
    expect(unitEntry('1e13 %', undefined, '%').input).toBe('1e13 %');
    // (a code, and one no cell shows in full)
    expect(readWithUnit('2E5M')).toBeNull();
    expect(readWithUnit('1e-200 mL')).toBeNull();
  });
  it('and in a filter, also in a unit only the column knows', () => {
    const wb = new Workbook(['S']), s = wb.sheet;
    wb.edit('Fill', () => { ['1', '2'].forEach((t, r) => { s.setInput(r, 0, t); s.setInput(r, 1, t); }); s.patchStyle(R('A1:A2'), { numFmt: '0.00" mL"' }); s.patchStyle(R('B1:B2'), { numFmt: '0" widgets"' }); });
    const rows = { r1: 0, r2: 1 };
    expect(filterValue(s, rows, 0, '−1e-3 mL')).toBe(-0.001);
    expect(filterValue(s, rows, 0, '1e3 µL')).toBe(1);
    expect(filterValue(s, rows, 1, '−1e−3 widgets')).toBe(-0.001);
    // (a code, and more than a cell shows in full, are text here too)
    expect(filterValue(s, rows, 0, '2E5mL')).toBe('2E5mL');
    expect(filterValue(s, rows, 1, '2E5widgets')).toBe('2E5widgets');
    expect(filterValue(s, rows, 0, '1e13 mL')).toBe('1e13 mL');
  });
});
