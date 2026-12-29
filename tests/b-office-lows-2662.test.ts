// @vitest-environment jsdom
//
// Lows of the Document window and of Word, PowerPoint, RTF and metafile reading and writing, third part. Every file here is built
// in the test itself (simulated, not made by another program); the markup follows ECMA-376 Part 1, RTF 1.9.1 and [MS-EMF]. No
// chemistry value is checked.
import { docMode } from './doc-mode-harness';
import { describe, expect, it, vi } from 'vitest';
import { strToU8, unzlibSync, zipSync } from 'fflate';
import { Deck } from '../src/deck/deck';
import { newDocument, OBJECT_CHAR, type DocObject, type DocText } from '../src/document/document';
import { turnItems } from '../src/document/doc-paint';
import { headingsOf } from '../src/document/navigation';
import { tableToText } from '../src/document/table-convert';
import { readDocx } from '../src/io/docx-read';
import { cachesOf } from '../src/io/office-chart';
import { writePdf } from '../src/io/pdf';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readRtf, writeRtf } from '../src/io/rtf';
import { Doc, type ParaStyle, type TextRun } from '../src/model';
import { itemsToEmf } from '../src/render/emf';
import { emfToSvg } from '../src/render/emf-read';
import { itemsToEps } from '../src/render/eps';
import { itemsToSvg } from '../src/render/svg';
import type { Item } from '../src/render/vector';
import * as rt from '../src/richtext';
import { TextEditing } from '../src/text/editing';
import { htmlToRich } from '../src/text/html';
import { editParas } from '../src/text/paragraphs';
import { afterTyping, DEFAULT_TYPING } from '../src/text/typing';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const url = (bytes: Uint8Array, mime = 'image/png') => `data:${mime};base64,${btoa(String.fromCharCode(...bytes))}`;
const editing = (runs: TextRun[], paras: ParaStyle[] = [{}]) => new TextEditing({ runs, paras }, () => { throw new Error('no layout'); });

// ---------------------------------------------------------------- text

describe('a right-click on a link', () => {
  const A = 'https://example.org/a', B = 'https://example.org/b';
  it('that starts with an emoji puts the caret after the whole of it', () => {
    const ed = editing([{ text: '😀abc', link: A }]);
    ed.linkClicked({ start: 0, end: 5, link: A }, { offset: 0, upstream: false });
    expect(ed.start).toBe(2);
    ed.backspace();
    expect(ed.text).toBe('abc');
  });
  it('is about the link of the character clicked, not of the one after it', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'one', link: A }, { text: 'two', link: B }], paras: [{}] });
    const v = (dm as unknown as { view: { scroller: HTMLElement; setZoom(z: number): void; toScreen(x: number, y: number): { x: number; y: number } } }).view;
    Object.defineProperty(v.scroller, 'clientWidth', { value: 1600, configurable: true });
    Object.defineProperty(v.scroller, 'clientHeight', { value: 1200, configurable: true });
    v.setZoom(1);
    v.scroller.scrollTop = v.scroller.scrollLeft = 0;
    // (the right half of the first link's last letter)
    const line = f.layout().text.lines[0], piece = line.pieces.find((g) => g.start === 0)!, s = v.toScreen(piece.x + (piece.w * 2.8) / 3, line.y - 2);
    v.scroller.dispatchEvent(new MouseEvent('contextmenu', { clientX: s.x, clientY: s.y, bubbles: true, cancelable: true }));
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent?.includes('Remove Link'))!.click();
    expect(f.t.runs.map((r) => [r.text, r.link])).toEqual([['one', undefined], ['two', B]]);
  }, 60_000);
});

describe('a web address typed', () => {
  const typed = (runs: TextRun[], chemistry: boolean) => {
    const ed = editing(runs);
    ed.setCaret(ed.text.length);
    ed.type(' ');
    afterTyping(ed, ' ', { ...DEFAULT_TYPING, chemistry });
    return ed.t.runs.filter((r) => r.link).map((r) => [r.text, !!r.sub]);
  };
  it('keeps a subscript set by hand in it', () => {
    const runs = [{ text: 'https://example.org/H' }, { text: '2', sub: true }, { text: 'O' }];
    for (const chemistry of [true, false]) expect(typed(runs, chemistry)).toEqual([['https://example.org/H', false], ['2', true], ['O', false]]);
  });
});

describe('pasting one line of a list into an empty paragraph', () => {
  const paste = (item: ParaStyle) => editParas([{}], '', 0, 0, 'text', [item])![0];
  it('gives no bullet to a line that goes on in an item', () => {
    expect(paste({ list: 'bullet', cont: true }).list).toBeUndefined();
    expect(paste({ list: 'bullet' }).list).toBe('bullet');
  });
  it('keeps the look of its number', () => {
    expect(paste({ list: 'number', numLook: { bold: true } })).toMatchObject({ list: 'number', numLook: { bold: true } });
  });
});

describe('pasted HTML', () => {
  const text = (html: string) => rt.plainText(htmlToRich(html)!.runs);
  it('keeps a blank line of preformatted text whose last line break is in a tag of its own', () => {
    expect(text('<pre>one\n<span><!-- -->\n</span></pre><p>two</p>')).toBe('one\n\ntwo');
    expect(text('<pre>one\n\n</pre><p>two</p>')).toBe('one\n\ntwo');
    expect(text('<pre>one\n<span></span></pre><p>two</p>')).toBe('one\ntwo');
    expect(text('<pre><span>one\n</span>\n<p>two</p>\n</pre>')).toBe('one\ntwo');
  });
  it('with a background of very many layers has only the first of them read', () => {
    let cuts = 0;
    const slice = String.prototype.slice, spy = vi.spyOn(String.prototype, 'slice').mockImplementation(function (this: string, a?: number, b?: number) { if (a === 0 && b === 500) cuts++; return slice.call(this, a, b); });
    try { htmlToRich(`<p style="background: ${'none,'.repeat(20_000)}#000; color: #fff">x</p>`); } finally { spy.mockRestore(); }
    expect(cuts).toBeGreaterThan(0);
    expect(cuts).toBeLessThan(1000);
  });
});

// ---------------------------------------------------------------- the Document window

describe('Convert to Text on a table with many comments', () => {
  it('puts the comments together once for the text that has the same ones', () => {
    const n = 60, rows = Array.from({ length: n }, (_, i) => [{ runs: [{ text: `a${i}` }] }, { runs: [{ text: `b${i}` }] }]);
    const t = { ...newDocument(), runs: [{ text: OBJECT_CHAR, obj: 1, cmt: '1,2,3' }], paras: [{}], objects: { 1: { kind: 'table', table: { cols: [100, 100], rows, head: 0 } } } } as unknown as DocText;
    let joined = 0;
    const join = Array.prototype.join, spy = vi.spyOn(Array.prototype, 'join').mockImplementation(function (this: unknown[], s?: string) { if (this.length === 3 && this[0] === 1 && this[2] === 3) joined++; return join.call(this, s); });
    let got: ReturnType<typeof tableToText>;
    try { got = tableToText(t, 1, 'tab'); } finally { spy.mockRestore(); }
    expect(got!.t.runs.filter((r) => r.text.trim()).every((r) => r.cmt === '1,2,3')).toBe(true);
    expect(joined).toBeLessThan(5);
  });
});

describe('a heading with page fields', () => {
  it('shows its page in the Navigation Pane', async () => {
    const frames: FrameRequestCallback[] = [], raf = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((f) => { frames.push(f); return 1; });
    try {
      const { dm, f } = await docMode({
        runs: [{ text: 'Text\nPage ' }, { text: OBJECT_CHAR, obj: 1 }, { text: ' of ' }, { text: OBJECT_CHAR, obj: 2 }], paras: [{}, { style: 'Heading1', pageBreak: true }],
        objects: { 1: { kind: 'field', code: 'page' }, 2: { kind: 'field', code: 'numpages' } } as unknown as DocText['objects'],
      });
      expect(f.layout().pages).toHaveLength(2);
      dm.run('nav-pane');
      for (const g of frames.splice(0)) g(0);
      expect(document.querySelector('.nav-item')!.textContent).toContain('Page 2 of 2');
      expect(headingsOf(f.t)[0].text).toBe('Page 1 of 1');
      // (laid out on more pages with the text as it is, as another markup view can do)
      const nav = (dm as unknown as { nav: { host: { fields(): Map<number, string> }; refresh(): void } }).nav, was = document.querySelector('.nav-item');
      nav.refresh();
      for (const g of frames.splice(0)) g(0);
      expect(document.querySelector('.nav-item')).toBe(was);
      nav.host.fields = () => new Map([[1, '3'], [2, '3']]);
      nav.refresh();
      for (const g of frames.splice(0)) g(0);
      expect(document.querySelector('.nav-item')!.textContent).toContain('Page 3 of 3');
    } finally { raf.mockRestore(); }
  }, 60_000);
});

describe('a turned figure', () => {
  const ETHANE = { atoms: [{ id: 1, x: 0, y: 0, z: 6 }, { id: 2, x: 14, y: 0, z: 6 }], bonds: [{ id: 1, a1: 1, a2: 2, order: 1 }], captions: [], arrows: [], shapes: [] };
  const figure = (more: object) => ({ kind: 'drawing', contents: ETHANE, rot: 90, float: { wrap: 'square', x: 50, y: 40 }, ...more }) as unknown as DocObject;
  it('whose frame is dragged wider than the text keeps the corner across from it where it is', async () => {
    const frame = { x: 0, y: 0, w: 200, h: 100 };
    const { dm, f } = await docMode({ runs: [{ text: OBJECT_CHAR, obj: 1 }, { text: 'Text' }], paras: [{}], objects: { 1: figure({ frame }) } });
    const p = dm as unknown as { dragging: unknown; pointerMove(e: unknown): void; turnedAt(id: number, o: object, left: boolean): object; view: { toScreen(x: number, y: number): { x: number; y: number }; setZoom(z: number): void } };
    p.view.setZoom(1);
    // (the top left corner as it shows, turned about the middle: a quarter to the right it is the box's top right)
    const corner = () => { const o = f.layout().objects.find((x) => x.id === 1)!; return { x: o.x + o.w / 2 + o.h / 2, y: o.y + o.h / 2 - o.w / 2 }; };
    const was = corner(), o = f.layout().objects.find((x) => x.id === 1)!;
    p.dragging = { kind: 'frame', id: 1, frame, k: 1, min: { w: 18, h: 18 }, from: { x: 0, y: 0 }, ...p.turnedAt(1, o, false) };
    const s = p.view.toScreen(900, 50);
    p.pointerMove({ clientX: s.x, clientY: s.y, buttons: 1 });
    const now = corner(), wide = f.layout().objects.find((x) => x.id === 1)!;
    expect((f.t.objects[1] as { frame: { w: number } }).frame.w).toBeGreaterThan(wide.w + 50);
    expect(now.x).toBeCloseTo(was.x, 0);
    expect(now.y).toBeCloseTo(was.y, 0);
  }, 60_000);
  it('dragged over another page is outlined there as it shows', async () => {
    const { dm, f } = await docMode({ runs: [{ text: OBJECT_CHAR, obj: 1 }, { text: `Text\n${'Line\n'.repeat(5)}` }, { text: 'Next' }], paras: [{}, {}, {}, {}, {}, {}, { pageBreak: true }], objects: { 1: figure({ frame: { x: 0, y: 0, w: 200, h: 100 } }) } });
    const lay = f.layout(), o = lay.objects.find((x) => x.id === 1)!, to = { x: o.x + 100, y: lay.pages[1].top + lay.pages[1].setup.top + 5 };
    const got = (dm as unknown as { dropFrame(d: object): { x1: number; y1: number; x2: number; y2: number } | null }).dropFrame({ id: 1, boxes: [{ id: 1, x: o.x, y: o.y, page: 0 }], from: { x: o.x + 100, y: o.y + 50 }, to: { ...to, y: to.y + 200 }, float: { wrap: 'square', x: 50, y: 40 }, others: [] })!;
    expect([got.x2 - got.x1, got.y2 - got.y1].map(Math.round)).toEqual([100, 200]);
  }, 60_000);
});

describe('a picture turned by an angle', () => {
  const hatch = { kind: 'path', segs: [{ k: 'M', x: 0, y: 5 }, { k: 'L', x: 30, y: 5 }], stroke: { color: '#000000', width: 1 }, clip: { x1: 10, y1: 0, x2: 20, y2: 10 } } as unknown as Item;
  const box = { x: 0, y: 0, w: 30, h: 10 }, turned = (rot: number) => turnItems([hatch], box, { rot, flipH: false, flipV: false });
  it('cuts its hatching at its own turned box, in an SVG and a PDF', async () => {
    const out = turned(45), page = { x1: -20, y1: -20, x2: 50, y2: 50 };
    expect(itemsToSvg(out, page as never)).toMatch(/<clipPath id="[^"]+"><path d="M[^"]+Z"\/><\/clipPath>/);
    expect(itemsToSvg(turned(90), page as never)).toMatch(/<clipPath id="[^"]+"><rect /);
    // (its corners are 10 apart, as the box's were: 14.1 for the box round them)
    const c = (out[0] as { clip: { turned: { x: number; y: number }[] } }).clip.turned;
    expect(Math.hypot(c[1].x - c[0].x, c[1].y - c[0].y)).toBeCloseTo(10, 6);
    const file = await writePdf([{ w: 100, h: 100, items: out }] as never, {} as never), raw = new TextDecoder('latin1').decode(file);
    // (the page's own drawing, which is written compressed)
    const from = raw.indexOf('stream\n') + 7, pdf = new TextDecoder('latin1').decode(unzlibSync(file.slice(from, raw.indexOf('\nendstream', from))));
    expect(pdf).not.toContain(' re W n');
    expect(pdf).toMatch(/ m(?:\s+\S+ \S+ l){3} h W n/);
  });
  it('cuts it there in an EMF and an EPS too', async () => {
    const out = turned(45), page = { x1: -20, y1: -20, x2: 50, y2: 50 };
    const eps = await itemsToEps(out, page, async () => null);
    expect(eps).toMatch(/gsave newpath \S+ \S+ moveto(?: \S+ \S+ lineto){3} closepath clip newpath/);
    expect(eps).not.toContain('rectclip');
    // (MS-EMF 2.3.2.5: EMR_SELECTCLIPPATH is record 67, RGN_AND is 1; 30 is EMR_INTERSECTCLIPRECT)
    const records = (items: Item[]): [number, number][] => {
      const b = itemsToEmf(items, page), v = new DataView(b.buffer, b.byteOffset, b.byteLength), all: [number, number][] = [];
      for (let at = 0; at + 8 <= b.length; at += v.getUint32(at + 4, true)) all.push([v.getUint32(at, true), at + 12 <= b.length ? v.getUint32(at + 8, true) : 0]); // bounded: every record is at least 8 bytes long
      return all;
    };
    expect(records(out)).toContainEqual([67, 1]);
    expect(records(out).some(([type]) => type === 30)).toBe(false);
    expect(records(turned(90)).some(([type]) => type === 30)).toBe(true);
  });
});

// ---------------------------------------------------------------- Word, RTF and PowerPoint

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NSS = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}"`;
const wordFile = (body: string, notes: string) => zipSync({
  '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
  '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`),
  'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${NSS}><w:body>${body}<w:sectPr/></w:body></w:document>`),
  'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdF" Type="${REL}/footnotes" Target="footnotes.xml"/></Relationships>`),
  'word/footnotes.xml': strToU8(`<?xml version="1.0"?><w:footnotes ${NSS}>${notes}</w:footnotes>`),
});
describe('a footnote with a mark of its own after an empty paragraph', () => {
  it('has the settings of the paragraph its text is in', async () => {
    const { doc } = await readDocx(wordFile('<w:p><w:r><w:t>Yield</w:t></w:r><w:r><w:footnoteReference w:customMarkFollows="1" w:id="2"/><w:t>*</w:t></w:r></w:p>',
      '<w:footnote w:id="2"><w:p><w:pPr><w:jc w:val="center"/></w:pPr></w:p><w:p><w:r><w:t xml:space="preserve">* Explanation</w:t></w:r></w:p></w:footnote>'));
    const note = Object.values(doc.objects).find((o) => o.kind === 'note') as Extract<DocObject, { kind: 'note' }>;
    expect(rt.plainText(note.runs)).toBe('Explanation');
    expect(note.paras).toHaveLength(1);
    expect(note.paras![0].align).not.toBe('center');
  });
});

describe('an .rtf file', () => {
  const rtf = (s: string) => readRtf(Uint8Array.from(s, (c) => c.charCodeAt(0))).doc;
  it('has no index made of a line whose pages follow the entry’s own number', () => {
    const index = (text: string, shown: string) => Object.values(rtf(`{\\rtf1 \\pard Text{\\v{\\xe ${text}}}\\par{\\field{\\*\\fldinst INDEX \\\\e " "}{\\fldrslt \\pard ${shown}\\par}}\\pard End\\par}`).objects).filter((o) => o.kind === 'index').length;
    expect(index('vitamin', 'vitamin B12,IV-VI')).toBe(0);
    expect(index('vitamin', 'vitamin II,IV-VI')).toBe(1);
    expect(index('vitamin', 'vitamin 4,IV-VI')).toBe(1);
  });
  it('keeps the spaces before a field in the result of an equation field', () => {
    const t = rtf('{\\rtf1\\ansi x{\\field{\\*\\fldinst EQ \\\\o(a,b)}{\\fldrslt {  }{\\field{\\*\\fldinst QUOTE "c"}{\\fldrslt c}}}}y\\par}');
    expect(rt.plainText(t.runs).trimEnd()).toBe('x  cy');
  });
  it('keeps them first where the field starts with a tab or a space of its own', () => {
    const shown = (result: string) => rt.plainText(rtf(`{\\rtf1\\ansi x{\\field{\\*\\fldinst EQ \\\\o(a,b)}{\\fldrslt {  }{\\field{\\*\\fldinst QUOTE "c"}{\\fldrslt ${result}}}}}y\\par}`).runs).trimEnd();
    expect(shown('\\tab c')).toBe('x  \tcy');
    expect(shown('{ }c')).toBe('x   cy');
    // (blank all through, with text after it in the equation field)
    expect(shown('\\tab }}{c')).toBe('x  \tcy');
  });
  it('gets a picture’s smaller copy as a PNG where one as a JPEG has no room', async () => {
    const big = new Uint8Array(60_000).fill(7);
    big.set([0xff, 0xd8, 0xff, 0xe0]);
    const warned: string[] = [], small = new Uint8Array(10_000);
    small.set(PNG);
    const t = { ...newDocument(), runs: [{ text: OBJECT_CHAR, obj: 1 }], objects: { 1: { kind: 'picture', src: url(big, 'image/jpeg'), w: 40, h: 30 } as DocObject } };
    const out = new TextDecoder('latin1').decode(await writeRtf(t, { room: { again: 0, all: 50_000 }, warn: (n) => warned.push(n), svgToJpeg: async () => new Uint8Array(30_000).fill(9), svgToPng: async () => small }));
    expect(out).toContain('\\pngblip');
    expect(warned.join()).not.toMatch(/left out/);
  });
});

describe('a Summary Zoom saved to PowerPoint', () => {
  it('has each of its pictures read few times', async () => {
    const src = url(Uint8Array.from([...PNG, ...new Uint8Array(500).fill(65)])), data = src.slice(src.indexOf(',') + 1), deck = Deck.blank(new Doc()), a = new Doc();
    a.bulk(() => { a.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 180, y2: 160, src, link: '#slide=2', zoom: { summary: true, back: true } }); });
    const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
    const real = globalThis.atob;
    let read = 0;
    const spy = vi.spyOn(globalThis, 'atob').mockImplementation((s) => { if (s === data) read++; return real(s); });
    try { await writePptx({ size: deck.size, master: deck.master, sections: [{ name: 'One', count: 1 }, { name: 'Two', count: 1 }], slides: [a, new Doc()].map((doc, k) => ({ id: k + 1, layout: 'blank', doc, notes: '' })) } as unknown as DeckData, opts); } finally { spy.mockRestore(); }
    expect(read).toBeGreaterThan(0);
    expect(read).toBeLessThanOrEqual(3);
  });
});

describe('a chart whose numbers are cut to one length', () => {
  it('leaves none of its series out for one that says it has more points than it has', () => {
    const list = (n: number, at: number[], i: number) => `<c:numRef><c:f>Sheet1!$${'ABC'[i]}$1:$${'ABC'[i]}$1048576</c:f><c:numCache><c:ptCount val="${n}"/>${at.map((k) => `<c:pt idx="${k}"><c:v>1</c:v></c:pt>`).join('')}</c:numCache></c:numRef>`;
    const some = (n: number) => Array.from({ length: n / 200 }, (_, i) => i * 200).concat(n - 1);
    const lists = [list(1_000_000, [0], 0), list(600_000, some(600_000), 1), list(600_000, some(600_000), 2)];
    const got = cachesOf(new DOMParser().parseFromString(`<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart">${lists.join('')}</c:chartSpace>`, 'application/xml'), { values: 0 });
    expect(got.map((c) => c.values.length)).toEqual([100_000, 450_000, 450_000]);
  });
});

// ---------------------------------------------------------------- metafiles

describe('a fill through a mask in a metafile ([MS-EMF] 2.3.1.4)', () => {
  const ints = (...v: number[]) => new Uint8Array(new Int32Array(v).buffer);
  const join = (...parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
  const emf = (...recs: [number, Uint8Array][]) => join(ints(1, 108, 0, 0, 999, 499, 0, 0, 1000, 500, 0x464d4520, 0x10000, 0, 0, 0, 0, 0, 0, 10000, 10000, 100, 100, 0, 0, 0, 100000, 100000),
    ...recs.map(([type, body]) => join(ints(type, 8 + body.length), body)), ints(14, 20, 0, 16, 20));
  const MASK = { head: join(ints(40, 2, -2, 1 | (1 << 16), 0, 0, 0, 0, 0, 0), new Uint8Array([255, 255, 255, 0, 0, 0, 0, 0])), bits: new Uint8Array([0x80, 0, 0, 0, 0x40, 0, 0, 0]) };
  const XFORM = [0x3f800000, 0, 0, 0x3f800000, 0, 0];
  const fill = (rop: number, w = 2, h = 2): [number, Uint8Array] => [78, join(ints(0, 0, 1, 1, 10, 20, w, h, rop | 0, 0, 0, ...XFORM, 0, 0, 0, 0, 0, 0, 0, 0, 0, 128, MASK.head.length, 128 + MASK.head.length, MASK.bits.length), MASK.head, MASK.bits)];
  /** GetStockObject's BLACK_BRUSH picked (EMR_SELECTOBJECT, 0x80000004). */
  const black: [number, Uint8Array] = [37, ints(0x80000004 | 0)];
  it('refused for its size takes no room from what comes after it', () => {
    expect(emfToSvg(emf(fill(0xaaf00021, 8000, 8000), fill(0xaaf00021)))!.svg).toContain('<image');
  });
  it('is drawn in the brush’s opposite too', () => {
    // (0x0F: the brush's color turned over; the ternary raster operations of wingdi.h)
    const svg = emfToSvg(emf(black, fill(0xaa0f0001)))!.svg, png = Uint8Array.from(atob(/base64,([^"]+)"/.exec(svg)![1]), (c) => c.charCodeAt(0)), dv = new DataView(png.buffer), data: number[] = [];
    for (let at = 8; at < png.length; at += 12 + dv.getUint32(at)) if (String.fromCharCode(...png.subarray(at + 4, at + 8)) === 'IDAT') data.push(...png.subarray(at + 8, at + 8 + dv.getUint32(at)));
    const raw = unzlibSync(new Uint8Array(data));
    expect([...raw.subarray(1, 9)]).toEqual([255, 255, 255, 255, 0, 0, 0, 0]);
  });
});
