// @vitest-environment jsdom
//
// More lows of the Document window and of Word and PowerPoint files. Every file here is built in the test itself (simulated,
// not made by Word or PowerPoint); the markup follows ECMA-376 Part 1. No chemistry value is checked.
import { docMode } from './doc-mode-harness';
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { newDocument, objectRun, type DocObject, type DocText, type Float } from '../src/document/document';
import type { DocFile } from '../src/document/doc-file';
import { decide } from '../src/document/revisions';
import { tocEntries } from '../src/document/toc';
import { Deck } from '../src/deck/deck';
import type { Vec } from '../src/geom';
import { readDocx } from '../src/io/docx-read';
import { writeDocx } from '../src/io/docx-write';
import { readPptx, type PptxRead } from '../src/io/pptx-read';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { Doc, type Arrow, type Shape } from '../src/model';
import { gluePoint } from '../src/objects';
import { chargeDigitEdits } from '../src/text/charge-digits';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const S1 = 'ppt/slides/slide1.xml', E = 12700;
const LINK = 'https://example.org/box', TEXT_LINK = 'https://example.org/text';

// ---------------------------------------------------------------- documents

describe('a script on a script in a heading', () => {
  const entry = (tex: string) => tocEntries({ ...newDocument(), runs: [{ text: 'Rate ' }, objectRun(1, {})], paras: [{ style: 'Heading1' }], objects: { 1: { kind: 'math', tex } as DocObject } } as DocText)[0];
  it('is told from the one below it in the contents', () => {
    expect(entry('{x^2}^3').text).toBe('Rate (x2)3');
    expect(entry('{x_1}_2').text).toBe('Rate (x1)2');
    expect(entry('{x^2\\,}^3').text).toMatch(/^Rate \(x2 ?\)3$/);
    // (no brackets where the two are apart anyway)
    expect(entry('{x_1}^2').text).toBe('Rate x12');
  });
});

describe('accepting changes in a text with many bookmarks moved', () => {
  it('takes time in step with their number', () => {
    const time = (n: number) => {
      const marks = Array.from({ length: n }, (_, i) => `Mark${i}`);
      const t = { runs: [{ text: 'one\ntwo ' }, { text: 'gone', rev: 'del|Researcher|2026-01-01T00:00:00Z' }], paras: [{ marks }, { marks }] };
      let best = Infinity;
      for (let k = 0; k < 3; k++) { const t0 = performance.now(); decide(t as never, true); best = Math.min(best, performance.now() - t0); }
      return best;
    };
    time(500);
    // (eight times as many: over fifty times as long before)
    expect(time(16000) / time(2000)).toBeLessThan(30);
  }, 60_000);
});

describe('a link in a text box behind the text', () => {
  it('gives way to a link of the text over it', async () => {
    const { dm, f } = await docMode({
      runs: [objectRun(1, {}), { text: 'Text over the box here', link: TEXT_LINK }], paras: [{}],
      objects: { 1: { kind: 'textbox', runs: [{ text: 'box link box link box link', link: LINK }], w: 200, float: { wrap: 'behind', x: 0, y: -3.6 } } },
    } as never);
    const lay = f.layout(), line = lay.text.lines[0], box = lay.objects.find((o) => o.id === 1)!;
    const link = (p: Vec) => (dm as never as { linkAtPoint(p: Vec): string | null }).linkAtPoint(p);
    expect(box.y).toBeLessThan(line.y);
    const over = { x: Math.max(box.x + 20, line.pieces.at(-1)!.x + 20), y: line.y - 3 };
    expect(link(over)).toBe(TEXT_LINK);
    // (under no text, the box's own)
    const own = lay.boxes.get(1)!, last = own.lines.at(-1)!;
    expect([LINK, TEXT_LINK]).toContain(link({ x: box.x + 10, y: box.y + 3.6 - own.box.y1 + last.y - 2 }));
  }, 60_000);
});

describe('text copied while the markup view hides what is deleted', () => {
  it('goes into a text box without it, whatever view shows then', async () => {
    const { dm, f, ta } = await docMode({
      runs: [{ text: 'keep ' }, { text: 'GONE ', rev: 'del|Researcher|2026-01-01T00:00:00Z' }, objectRun(2, {}), { text: ' end\n' }, objectRun(1, {})], paras: [{}, {}],
      objects: { 1: { kind: 'textbox', runs: [{ text: '' }], w: 200, float: { wrap: 'front', x: 0, y: 40 } }, 2: { kind: 'field', code: 'title', text: 'Title' } },
    } as never);
    const p = dm as never as { startBox(id: number): void };
    f.review = { mode: 'none' };
    f.ed.select(0, f.ed.text.indexOf('\n'));
    const set: Record<string, string> = {};
    const send = (kind: string) => {
      const e = new Event(kind, { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'clipboardData', { value: { setData: (k: string, v: string) => { set[k] = v; }, getData: (k: string) => set[k] ?? '', types: Object.keys(set), files: [], items: [] } });
      ta.dispatchEvent(e);
    };
    send('copy');
    f.review = { mode: 'all' };
    p.startBox(1);
    send('paste');
    await new Promise((r) => setTimeout(r, 50));
    const text = f.box!.ed.text;
    expect(text).toContain('keep');
    expect(text).not.toContain('GONE');
  }, 60_000);
});

describe('a group of figures on two pages', () => {
  const SRC = `data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`;
  const pic = (x: number) => ({ kind: 'picture', src: SRC, w: 100, h: 80, px: { w: 100, h: 80 }, float: { wrap: 'front', x, y: 0, group: 1 } as Float });
  const lines = (n: number) => Array.from({ length: n }, (_, i) => `Line ${i + 1}`).join('\n');
  const at = (f: DocFile, id: number) => f.layout().objects.find((o) => o.id === id)!;
  it('keeps its spacing when it is dragged past the edge of the page', async () => {
    const { dm, f } = await docMode({ runs: [objectRun(5, {}), { text: `${lines(60)}\n` }, objectRun(6, {}), { text: lines(60) }], objects: { 5: pic(0), 6: pic(290) }, paras: Array.from({ length: 120 }, () => ({})) } as never);
    const { view } = dm as never as { view: { scroller: HTMLElement; toDoc(x: number, y: number): Vec } };
    view.toDoc = (x, y) => ({ x, y });
    view.scroller.setPointerCapture = () => {};
    for (const k of ['clientWidth', 'clientHeight']) Object.defineProperty(view.scroller, k, { value: 5000, configurable: true });
    const send = (kind: string, p: Vec) => view.scroller.dispatchEvent(new MouseEvent(kind, { bubbles: true, button: 0, clientX: p.x, clientY: p.y }));
    expect([at(f, 5).page, at(f, 6).page]).toEqual([0, 1]);
    const o = at(f, 5), from = { x: o.x + 50, y: o.y + 40 }, to = { x: from.x + 250, y: from.y + 10 };
    send('pointerdown', from);
    send('pointermove', { x: from.x + 100, y: from.y + 5 });
    send('pointermove', to);
    send('pointerup', to);
    expect([at(f, 5).page, at(f, 6).page]).toEqual([0, 0]);
    expect(at(f, 6).x - at(f, 5).x).toBeCloseTo(290, 0);
  }, 60_000);
});

describe('Raise Charge Digits', () => {
  it('leaves the count and bond of a metal inside a bracket that goes on', () => {
    const raised = (t: string) => chargeDigitEdits(t, () => false).map((e) => t[e.start]).join('');
    expect(raised('[Rh2-(cod)2]')).toBe('');
    expect(raised('[Rh(cod)2]2+ and SO42-')).toBe('2+2-');
    // (an ion with its state after it is one)
    expect(raised('[Ca2+(aq)][CO32-(aq)]')).toBe('2+2-');
  });
});

describe('lines after line breaks in Word', () => {
  it('have the look of their last line’s end on the paragraph mark', async () => {
    const t = { ...newDocument(), runs: [{ text: 'one' }, { text: '\n', size: 36, bold: true }, { text: 'two' }, { text: '\n', size: 8, italic: true }, { text: 'three' }], paras: [{}, { soft: true }, {}] } as DocText;
    const xml = strFromU8(unzipSync(await writeDocx(t, { async picture() { return null; } }))['word/document.xml']);
    const mark = /<w:pPr>.*?<w:rPr>(.*?)<\/w:rPr>.*?<\/w:pPr>/.exec(xml)![1];
    expect(mark).toContain('<w:i/>');
    expect(mark).not.toContain('<w:b/>');
    expect(mark).toContain('<w:sz w:val="16"/>');
  });
});

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PK = 'http://schemas.openxmlformats.org/package/2006';
const wordFile = (body: string, types = '<Default Extension="xml" ContentType="application/xml"/>') => zipSync({
  '[Content_Types].xml': strToU8(`<Types xmlns="${PK}/content-types">${types}</Types>`),
  '_rels/.rels': strToU8(`<Relationships xmlns="${PK}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`),
  'word/document.xml': strToU8(`<w:document xmlns:w="${W}"><w:body>${body}<w:sectPr/></w:body></w:document>`),
});
describe('Word files', () => {
  it('keep the subscript of a symbol field with no result', async () => {
    const low = '<w:rPr><w:vertAlign w:val="subscript"/></w:rPr>';
    const field = `<w:r>${low}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${low}<w:instrText> SYMBOL 169 </w:instrText></w:r><w:r>${low}<w:fldChar w:fldCharType="end"/></w:r>`;
    const { doc } = await readDocx(wordFile(`<w:p><w:r><w:t>x</w:t></w:r>${field}</w:p>`));
    expect(doc.runs.map((r) => !!r.sub)).toEqual([false, true]);
    const again = await readDocx(await writeDocx(doc, { async picture() { return null; } }));
    expect(again.doc.runs.map((r) => !!r.sub)).toEqual([false, true]);
  });
  it('with a list of types nested too deep say that, not that something was damaged', async () => {
    const { warnings } = await readDocx(wordFile('<w:p/>', '<a>'.repeat(5000) + '</a>'.repeat(5000)));
    expect(warnings.some((w) => /nested too deeply/.test(w))).toBe(true);
    expect(warnings.some((w) => /damaged or missing/.test(w))).toBe(false);
  });
});

// ---------------------------------------------------------------- PowerPoint

const opts: PptxOptions = {
  async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: { x1: b.x1 - 1, y1: b.y1 - 1, x2: b.x2 + 1, y2: b.y2 + 1 } } : null; },
  async svgToPng() { return PNG; },
};
async function saved(make: (d: Doc) => void, change: (deck: Deck) => Partial<DeckData> = () => ({})): Promise<Uint8Array> {
  const deck = Deck.blank(new Doc()), d = new Doc();
  d.bulk(() => make(d));
  return writePptx({ size: deck.size, master: deck.master, slides: [{ id: 1, layout: 'blank', doc: d, notes: '' }], ...change(deck) } as unknown as DeckData, opts);
}
const first = (got: PptxRead): Doc => { const d = new Doc(); d.restoreContents(got.slides[0].contents); return d; };
const edited = (b: Uint8Array, change: (x: string) => string, part = S1) => { const files = unzipSync(b), was = strFromU8(files[part]), now = change(was); expect(now).not.toBe(was); return zipSync({ ...files, [part]: strToU8(now) }); };

describe('PowerPoint files', () => {
  it('a connector taken off its shape and put by another side of it is on nothing', async () => {
    const square = (x: number): Omit<Shape, 'id'> => ({ kind: 'geo', geo: 'rect', x1: x, y1: 100, x2: x + 80, y2: 160 });
    const b = await saved((d) => {
      const p = d.addShape(square(100)), q = d.addShape(square(400));
      d.addArrow({ tail: gluePoint(d.shapes.get(p.id)!, 1), head: gluePoint(d.shapes.get(q.id)!, 3), headStyle: 'full', from: { shape: p.id, port: 1 }, to: { shape: q.id, port: 3 } } as Omit<Arrow, 'id'>);
    });
    // (its end goes from the left side of the second square, 400 pt across, to its right side, 480)
    const off = edited(b, (x) => x.replace(/<a:endCxn [^>]*\/>/, '').replace(/(<p:cxnSp>.*?<a:ext cx=")(\d+)/s, (_, a: string, w: string) => `${a}${Number(w) + 80 * E}`));
    const [r] = [...first(readPptx(off)).arrows.values()];
    expect(r.head.x).toBeCloseTo(480, 0);
    expect(r.to).toBeUndefined();
    expect(r.from).toBeDefined();
  });
  it('an alt text with its words in another order is the new one', async () => {
    const b = await saved((d) => {
      for (const [x, alt] of [[100, 'A reduces B'], [160, 'Product ring']] as const) { const p = d.addAtom(x, 100, 6, { alt }), q = d.addAtom(x + 14, 100, 6, {}); d.addBond(p.id, q.id, 1); }
      d.addArrow({ tail: { x: 122, y: 100 }, head: { x: 152, y: 100 }, headStyle: 'full' } as Omit<Arrow, 'id'>);
    });
    const alts = (y: Uint8Array) => [...first(readPptx(y)).atoms.values()].flatMap((a) => (a.alt ? [a.alt] : []));
    const now = (t: string) => edited(b, (x) => x.replace('descr="A reduces B Product ring"', `descr="${t}"`));
    expect(alts(now('B reduces A Product ring'))).toEqual(['B reduces A Product ring']);
    // (the same two in the other order are still theirs)
    expect(alts(now('Product ring A reduces B'))).toEqual(['A reduces B', 'Product ring']);
  });
  it('a small level of the master’s text is not written under PowerPoint’s least size', async () => {
    const b = await saved(() => {}, (deck) => ({ master: { ...deck.master, bodySize: 10, bodyScale: [0.05, 1, 1, 1] } }) as never);
    const sizes = [...strFromU8(unzipSync(b)['ppt/slideMasters/slideMaster1.xml']).matchAll(/ sz="(\d+)"/g)].map((m) => Number(m[1]));
    // (ST_TextFontSize: 100 to 400000, ECMA-376 Part 1, 20.1.10.68)
    expect(Math.min(...sizes)).toBe(100);
  });
  it('a slide outside the file is not counted in its section', async () => {
    const files = unzipSync(await saved(() => {})), P = 'ppt/presentation.xml', R = 'ppt/_rels/presentation.xml.rels';
    files[R] = strToU8(strFromU8(files[R]).replace('</Relationships>', '<Relationship Id="rIdOut" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="ppt/slides/slide1.xml" TargetMode="External"/></Relationships>'));
    files[P] = strToU8(strFromU8(files[P]).replace('</p:sldIdLst>', '<p:sldId id="900" r:id="rIdOut"/></p:sldIdLst>').replace('</p:presentation>', '<p:extLst><p:ext uri="{521415D9-36F7-43E2-AB2F-B90AF26B5E84}"><p14:sectionLst xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main">' +
      '<p14:section name="One" id="{11111111-0000-0000-0000-000000000001}"><p14:sldIdLst><p14:sldId id="256"/><p14:sldId id="900"/></p14:sldIdLst></p14:section></p14:sectionLst></p:ext></p:extLst></p:presentation>'));
    expect(readPptx(zipSync(files)).sections?.map((s) => s.count)).toEqual([1]);
  });
});
