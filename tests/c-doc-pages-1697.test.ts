// @vitest-environment jsdom
//
// Page layout in Document mode (#1697 in the coordinators' list): notes numbered in table cells,
// paragraphs kept together with their notes and headings, headers and footers with floating
// pictures, pictures with frames, long plain headers, change bars without pages, the ruler of a
// right-to-left paragraph, and picking a header's picture.
// (no source needed: every expected value is worked out from the page's own size and the letters' fixed width)
import { afterEach, beforeAll, describe, it, expect, vi } from 'vitest';
import { docMode } from './doc-mode-harness';
import { newDocument, objectRun, paraFromStyle, runStyleOf, OBJECT_CHAR, type DocObject, type DocText, type Float, type HeaderFooter } from '../src/document/document';
import { DocLayouter, type DocLayout } from '../src/document/doc-layout';
import { drawHeaderFooter } from '../src/document/doc-paint';
import { newOutline } from '../src/document/doc-views';
import { revText } from '../src/document/revisions';
import type { DocView } from '../src/ui/doc-view';
import type { ParaStyle, TextRun } from '../src/model';

const measure = (t: string, size: number) => t.length * size * 0.5;
const layouter = () => new DocLayouter({ measure, drawingSize: () => ({ w: 200, h: 100 }) });
const words = (n: number) => Array.from({ length: n }, () => 'word').join(' ');
const PIC = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const picture = (w: number, h: number, extra: object = {}): DocObject => ({ kind: 'picture', data: PIC, mime: 'image/png', w, h, ...extra }) as never;

/** A paragraph: its text (`#5` in it stands for object 5) and its settings. */
type P = [string, Partial<ParaStyle>?];
const many = (n: number, extra: Partial<ParaStyle> = {}): P[] => Array.from({ length: n }, () => ['line', extra]);
const PLAIN = { spaceBefore: 0, spaceAfter: 0, line: 1 };

function textOf(d: DocText, ps: P[]): { runs: TextRun[]; paras: ParaStyle[] } {
  const s = d.styles.Normal, look = runStyleOf(s);
  const runs: TextRun[] = [];
  ps.forEach(([text], i) => {
    for (const part of text.split(/(#\d+)/)) {
      if (/^#\d+$/.test(part)) runs.push({ ...look, text: OBJECT_CHAR, obj: Number(part.slice(1)) });
      else if (part) runs.push({ ...look, text: part });
    }
    if (i < ps.length - 1) runs.push({ ...look, text: '\n' });
  });
  return { runs, paras: ps.map(([, extra]) => ({ ...paraFromStyle(s, {}), ...PLAIN, ...extra })) };
}

/** A document 240 points wide between its margins, 300 high, with no space between paragraphs. */
function docOf(ps: P[], objects: Record<number, DocObject> = {}, page: Partial<DocText['page']> = {}): DocText {
  const d = newDocument();
  return { ...d, ...textOf(d, ps), objects, page: { ...d.page, w: 340, h: 400, left: 50, right: 50, top: 50, bottom: 50, header: 20, footer: 20, ...page } };
}
const note = (text: string, end = false): DocObject => ({ kind: 'note', runs: [{ text }], ...(end ? { end: true } : {}) }) as DocObject;
/** A table of one column, each row a cell's text. */
const table = (rows: string[]): DocObject => {
  const d = newDocument();
  return { kind: 'table', table: { cols: [200], rows: rows.map((r) => [{ runs: textOf(d, [[r]]).runs, paras: [{ ...PLAIN }] }]) } } as never;
};
const pageOf = (lay: DocLayout, para: number) => lay.paraTops[para].page;
const pagesOf = (lay: DocLayout, para: number) => lay.text.lines.flatMap((l, i) => (l.para === para ? [lay.pages.findIndex((p) => i >= p.first && i < p.end)] : []));
const LINES = (() => layouter().layout(docOf(many(100))).pages[0].end)();
const float = (extra: Partial<Float>): Float => ({ x: 0, y: 0, wrap: 'square', ...extra }) as Float;

describe('notes numbered in a table cell', () => {
  it('puts a footnote at the foot of the page its row is on, and keeps the text clear of it', () => {
    const lay = layouter().layout(docOf([...many(LINES - 6), ['#1'], ...many(6)], { 1: table(['one#2', 'two']), 2: note(words(20)) }));
    const n = lay.notes.get(2)!;
    expect(n).toBeDefined();
    expect(n.page).toBe(0);
    expect(n.y + n.h).toBeCloseTo(350, 3);
    const last = lay.text.lines[lay.pages[0].end - 1];
    expect(last.y + (last.below ?? last.descent)).toBeLessThanOrEqual(n.y);
    expect(lay.pages.length).toBe(2);
  });

  it('puts one in a table inside a cell there too, and an endnote after the text', () => {
    const lay = layouter().layout(docOf([['#1'], ['end']], { 1: table(['a#3']), 3: table(['b#2', 'c#4']), 2: note('foot'), 4: note('last', true) }));
    expect(lay.notes.get(2)!.y).toBeGreaterThan(300);
    const end = lay.notes.get(4)!, text = lay.text.lines[lay.text.lines.length - 1];
    expect(end.y).toBeGreaterThan(text.y);
    expect(end.y).toBeLessThan(200);
  });

  it('lists both kinds after the text in the views without pages', () => {
    const t = docOf([['#1'], ['end']], { 1: table(['a#2', 'b#4']), 2: note('foot'), 4: note('last', true) });
    const lay = layouter().layout(t, { notesAtEnd: true } as never);
    expect(lay.notes.get(2)!.y).toBeLessThan(lay.notes.get(4)!.y);
  });
});

describe('a merged cell whose later row has a footnote', () => {
  it('stays on one page with the rows it spans', () => {
    const d = newDocument(), look = runStyleOf(d.styles.Normal);
    const cell = (text: string, extra: object = {}) => ({ ...textOf(d, [[text]]), ...extra });
    const spans = { kind: 'table', table: { cols: [100, 100], rows: [[cell('a', { rowSpan: 3 }), cell('b')], [{ runs: [{ ...look, text: '' }] }, cell('c')], [{ runs: [{ ...look, text: '' }] }, cell('d#2')]] } } as never;
    const seen = new Set<string>();
    for (let above = LINES - 12; above < LINES; above++) {
      const lay = layouter().layout(docOf([...many(above), ['#1'], ['end']], { 1: spans, 2: note(words(20)) }));
      const pages = lay.tables.get(1)!.rows.map((x) => x.page);
      expect(new Set(pages).size).toBe(1);
      seen.add(pages.join());
    }
    expect(seen.size).toBe(2);
  });
});

describe('Keep Lines Together with a footnote', () => {
  it('sends the paragraph to the next page when only its note does not fit', () => {
    const t = docOf([...many(LINES - 7), [`${words(40)}#1`, { keepLines: true }]], { 1: note(words(20)) });
    const pages = pagesOf(layouter().layout(t), LINES - 7);
    // (the paragraph itself fits below the lines before it)
    expect(pages.length).toBeGreaterThan(4);
    expect(pages.length).toBeLessThanOrEqual(7);
    expect(new Set(pages)).toEqual(new Set([1]));
  });
});

describe('Keep with Next before a Keep Lines Together paragraph', () => {
  it('goes to the next page with it', () => {
    const lay = layouter().layout(docOf([...many(LINES - 4), ['Heading', { keepNext: true }], [words(40), { keepLines: true }]]));
    expect(pagesOf(lay, LINES - 3).length).toBeGreaterThan(3);
    expect(pageOf(lay, LINES - 3)).toBe(1);
    expect(pageOf(lay, LINES - 4)).toBe(1);
  });
  it('is not left alone when both together are taller than a page', () => {
    const own = LINES - 1, lines = Array.from({ length: LINES }, () => words(9)).join(' ');
    const lay = layouter().layout(docOf([...many(own - 1), ['Heading', { keepNext: true }], [lines, { keepLines: true }]]));
    const text = pagesOf(lay, own);
    expect(pageOf(lay, own - 1)).toBe(text[0]);
  });
});

describe('the last row of a table alone on the next page', () => {
  it('leaves the row above it where it is', () => {
    // rows as tall as each other, one more than the page has room for
    const rowH = layouter().layout(docOf([['#1']], { 1: table(['x', 'x', 'x']) })).tables.get(1)!.hs[1];
    const fit = Math.floor(300 / rowH);
    const lay = layouter().layout(docOf([['#1']], { 1: table(Array.from({ length: fit + 1 }, () => 'x')) }));
    expect(lay.tables.get(1)!.rows.map((r) => r.page)).toEqual([...Array.from({ length: fit }, () => 0), 1]);
  });
});

/** A document with a header or footer of its own, laid out. */
function withHf(kind: 'header' | 'footer', ps: P[], objects: Record<number, DocObject>, body: P[] = [['text']]): DocText {
  const t = docOf(body, objects);
  return { ...t, hf: { ...t.hf, numbers: 'none', bodies: { [kind]: textOf(t, ps) } } as HeaderFooter };
}

describe('a floating picture in a header or footer', () => {
  it('has the text beside it when the text goes round it', () => {
    const h = layouter().layout(withHf('header', [[`#1${words(12)}`]], { 1: picture(60, 30, { float: float({}) }) })).hfs[0];
    const o = h.objects[0];
    expect(o.x).toBeCloseTo(50, 3);
    const beside = h.whole.lines.filter((l) => l.y - l.ascent < o.y + o.h && l.y > o.y);
    expect(beside.length).toBeGreaterThan(0);
    for (const l of beside) expect(l.x).toBeGreaterThanOrEqual(o.x + o.w);
  });

  it('has the text below it with Top and Bottom, and a footer still ends at its distance from the bottom', () => {
    const h = layouter().layout(withHf('footer', [['#1foot'], ['more']], { 1: picture(60, 30, { float: float({ wrap: 'topBottom' }) }) })).hfs[0];
    const o = h.objects[0], first = h.whole.lines[0];
    expect(first.y - first.ascent).toBeGreaterThanOrEqual(o.y + o.h - 0.01);
    expect(h.whole.box.y2).toBeCloseTo(380, 3);
  });

  it('stays on the page, above the footer\'s distance, with a Top and Bottom picture at a place on the page near its foot', () => {
    for (const y of [335, 345, 350, 355, 360, 365, 372]) for (const n of [1, 2, 3]) {
      const h = layouter().layout(withHf('footer', [['#1foot'], ...many(n - 1)], { 1: picture(60, 15, { float: float({ wrap: 'topBottom', y, yFrom: 'page' }) }) })).hfs[0];
      expect(h.whole.lines, `${y} ${n}`).toHaveLength(n);
      const last = h.whole.lines[n - 1];
      expect(last.y + (last.below ?? last.descent), `${y} ${n}`).toBeLessThanOrEqual(380.01);
    }
  });
});

describe('space before a paragraph in a header or footer', () => {
  it('moves the text down in a header, and the footer up', () => {
    const tops = (kind: 'header' | 'footer', space: number) => layouter().layout(withHf(kind, [['one', { spaceBefore: space }], ['two', { spaceBefore: space }]], {})).hfs[0].whole.lines.map((l) => l.y);
    const [a, b] = [tops('header', 0), tops('header', 12)];
    expect([b[0] - a[0], b[1] - a[1]]).toEqual([12, 24]);
    const [c, d] = [tops('footer', 0), tops('footer', 12)];
    expect([d[0] - c[0], d[1] - c[1]].map((x) => Math.round(x))).toEqual([-12, 0]);
  });
});

describe('the width of a picture in a header', () => {
  it('is that of the section the header is in', () => {
    const t = docOf([['one'], ['two']], { 1: picture(600, 60) });
    const hf = { ...t.hf, numbers: 'none', bodies: { header: textOf(t, [['#1']]) } } as HeaderFooter;
    const wide = { ...t.page, w: 600 };
    const doc = { ...t, paras: [t.paras[0]!, { ...t.paras[1]!, section: { kind: 'nextPage', page: wide, hf } }] } as DocText;
    expect(layouter().layout(doc).hfs[0].objects[0].w).toBeCloseTo(500, 3);
  });

  it('is that of the narrowest of the sections linked to it, whose text is read once for them all', () => {
    const reads = (n: number): number => {
      const t = docOf(many(n), { 1: picture(600, 60) }), runs = textOf(t, [['#1']]).runs;
      let read = 0;
      // (counted by what goes through the text)
      const counted = new Proxy(runs, { get: (a, k, r) => { if (k === Symbol.iterator) read++; return Reflect.get(a, k, r) as unknown; } });
      const hf = { ...t.hf, numbers: 'none', bodies: { header: { runs: counted, paras: [{}] } } } as HeaderFooter;
      const paras = t.paras.map((p, i) => (i ? { ...p, section: { kind: 'nextPage', page: { ...t.page, w: i === 1 ? 250 : 600 } } } : p));
      const lay = layouter().layout({ ...t, hf, paras } as DocText);
      const got = read;
      expect(lay.hfs[0].objects[0].w).toBeCloseTo(150, 3);
      return got;
    };
    expect(reads(40) - reads(4)).toBeLessThan(36);
  });

  it('is not narrowed to a column', () => {
    const t = withHf('header', [['#1']], { 1: picture(600, 60) });
    const lay = layouter().layout({ ...t, page: { ...t.page, cols: 2, colGap: 20 } });
    expect(lay.hfs[0].objects[0].w).toBeCloseTo(240, 3);
  });
});

describe('the width Fit Columns gives a floating picture in a cell', () => {
  it('is none for one in front of the text, and its own for one the text goes round', () => {
    const L = layouter();
    const width = (wrap: Float['wrap']) => { const t = docOf([['x']], { 2: picture(120, 60, { float: float({ wrap }) }) }); L.layout(t); return L.naturalWidth(t, textOf(t, [['a#2b']]).runs, undefined); };
    expect(width('square') - width('front')).toBeCloseTo(120, 3);
  });
});

describe('a floating picture in a table cell', () => {
  const cell = (wrap: Float['wrap']) => {
    const L = layouter(), lay = L.layout(docOf([['above'], ['#1']], { 1: table(['a#2b']), 2: picture(40, 60, { float: float({ wrap }) }) }));
    return { lay, h: lay.tables.get(1)!.hs[0], o: lay.objects.find((x) => x.id === 2)! };
  };
  it('has its room in the cell when the text goes round it', () => {
    const { lay, h, o } = cell('square');
    expect(h).toBeGreaterThan(60);
    expect(o.y).toBeGreaterThanOrEqual(lay.tables.get(1)!.rows[0].y);
  });
  it('takes none in front of the text, and turning it to text round it lays the cell out again', () => {
    expect(cell('front').h).toBeLessThan(40);
    const L = layouter(), t = docOf([['#1']], { 1: table(['a#2b']), 2: picture(40, 60, { float: float({ wrap: 'front' }) }) });
    expect(L.layout(t).tables.get(1)!.hs[0]).toBeLessThan(40);
    expect(L.layout({ ...t, objects: { ...t.objects, 2: picture(40, 60, { float: float({}) }) } }).tables.get(1)!.hs[0]).toBeGreaterThan(60);
  });
});

describe('a framed picture as wide as the text', () => {
  it('has its frame between the margins too', () => {
    const lay = layouter().layout(docOf([['#1']], { 1: picture(400, 100, { look: { frame: 6 } }) }));
    const o = lay.objects[0];
    expect(o.x).toBeCloseTo(53, 3);
    expect(o.x + o.w).toBeCloseTo(287, 3);
  });
});

describe('a plain header too long for a line', () => {
  const drawn = (header: [string, string, string], footer: [string, string, string] = ['', '', '']) => {
    const t = docOf([['x']]);
    const hf = { ...t.hf, header, footer, numbers: 'none' } as HeaderFooter;
    const out: { text: string; x: number; y: number }[] = [];
    const ctx = new Proxy({ fillText: (text: string, x: number, y: number) => { out.push({ text, x, y }); } } as Record<string, unknown>, { get: (o, k) => (k in o ? o[k as string] : () => undefined), set: () => true }) as unknown as CanvasRenderingContext2D;
    drawHeaderFooter(ctx, { ...t, hf }, { ...layouter().layout({ ...t, hf }).pages[0], hf });
    return out;
  };
  it('goes on to the next line, with nothing past the right margin', () => {
    const out = drawn([words(12), 'Middle', 'Right']);
    expect(out.map((d) => d.text).join(' ')).toMatch(/Middle.*Right/);
    expect(new Set(out.map((d) => Math.round(d.y))).size).toBeGreaterThan(1);
    for (const d of out) { expect(d.x).toBeGreaterThanOrEqual(49.9); expect(d.x).toBeLessThan(290); }
  });
  it('keeps a long right part between the margins', () => {
    for (const d of drawn(['', '', words(14)])) expect(d.x).toBeGreaterThanOrEqual(49.9);
  });
  it('ends a long footer where a short one ends', () => {
    const long = drawn(['', '', ''], [words(12), 'Middle', 'Right']), short = drawn(['', '', ''], ['Left', '', '']);
    expect(Math.abs(Math.max(...long.map((d) => d.y)) - short[0].y)).toBeLessThan(3);
    expect(Math.min(...long.map((d) => d.y))).toBeLessThan(short[0].y - 8);
  });
});

describe('the bars beside tracked changes in the views without pages', () => {
  it.each(['draft', 'web', 'outline'])('are drawn in %s', async (kind) => {
    const { dm, f } = await docMode({ runs: [{ text: 'old\n' }, { text: 'new', rev: revText({ kind: 'ins', author: 'Researcher', date: '2026-10-14T21:00:00Z' }) }], paras: [{}, {}] });
    f.view = kind === 'draft' ? { kind } : { kind, width: 500, outline: newOutline() } as never;
    const view = (dm as unknown as { view: DocView }).view;
    const bars: { x: number; y: number; h: number }[] = [];
    let fill = '';
    const none = document.createElement('canvas').getContext('2d') as unknown as Record<PropertyKey, unknown>;
    (view.canvas as unknown as { getContext: () => unknown }).getContext = () => new Proxy({}, {
      get: (_o, k) => (k === 'fillRect' ? (x: number, y: number, w: number, h: number) => { if (fill === '#808080' && w === 1) bars.push({ x, y, h }); } : none[k]),
      set: (_o, k, v) => { if (k === 'fillStyle') fill = String(v); return true; },
    });
    Object.assign(view, { w: 600, h: 600 });
    view.paint();
    const line = f.layout().text.lines[1];
    expect(bars).toHaveLength(1);
    expect(bars[0].x).toBeLessThan(18);
    expect(bars[0].y).toBeCloseTo(line.y - (line.above ?? line.ascent), 3);
    dm.show(null);
  }, 60000);
});

describe('a change in a header', () => {
  it('has no bar in the views without pages, which show no headers', async () => {
    const { screenText } = await import('../src/document/doc-views');
    const t = withHf('header', [['x']], {});
    t.hf.bodies!.header!.runs = [{ text: 'new', rev: revText({ kind: 'ins', author: 'Researcher', date: '2026-10-14T21:00:00Z' }) }];
    expect(layouter().layout(t).changeBars).toHaveLength(1);
    expect(layouter().layout(screenText(t, { kind: 'draft' })).changeBars).toEqual([]);
  });
});

describe('the ruler of a right-to-left paragraph', () => {
  it('has its start indent at the right, and a drag there changes it', async () => {
    const { Ruler } = await import('../src/ui/ruler');
    const el = document.createElement('div');
    Object.defineProperty(el, 'clientWidth', { value: 800 });
    const got: Partial<ParaStyle>[] = [];
    const para: ParaStyle = { rtl: true, indent: 36, indentRight: 72 };
    new Ruler(el, { geometry: () => ({ colLeft: 100, colRight: 712, pageLeft: 50, pageRight: 762, zoom: 1, para }), setParas: (p) => got.push(p), focus: () => {} });
    const c = el.querySelector('canvas')!;
    Object.assign(c, { setPointerCapture() {}, releasePointerCapture() {} });
    const at = (type: string, x: number, y: number) => {
      const e = new MouseEvent(type, { button: 0, bubbles: true, cancelable: true });
      Object.defineProperties(e, { offsetX: { value: x }, offsetY: { value: y }, pointerId: { value: 1 }, isPrimary: { value: true }, pointerType: { value: 'mouse' } });
      c.dispatchEvent(e);
    };
    // the box under the bottom triangle, 36 points in from the right margin, dragged another 36 in
    at('pointerdown', 676, 19); at('pointermove', 640, 19); at('pointerup', 640, 19);
    expect(got).toEqual([{ indent: 72, firstLine: undefined }]);
    // the end indent at the left, 72 points in, dragged half way to the margin
    at('pointerdown', 172, 14); at('pointermove', 136, 14); at('pointerup', 136, 14);
    expect(got[1]).toEqual({ indentRight: 36 });
    // a tab stop where the ruler is clicked is measured from the right margin
    at('pointerdown', 568, 14); at('pointerup', 568, 14);
    expect(got[2].tabs).toEqual([{ pos: 144, kind: 'left' }]);
  });
});

describe('a click on a picture in the header being typed into', () => {
  beforeAll(() => {
    const el = Element.prototype as unknown as Record<string, unknown>;
    el.setPointerCapture ??= () => undefined;
    el.releasePointerCapture ??= () => undefined;
  });
  afterEach(() => { vi.restoreAllMocks(); });
  /** Document mode with a header of `Lab ` and picture 1, typed into, the pointer always at `at`. */
  async function inHeader(pic: DocObject, extra: Partial<DocText> = {}, calls: Record<string, unknown> = {}) {
    const { dm, f } = await docMode({ runs: [{ text: 'body' }], paras: [{}], ...extra, objects: { ...extra.objects, 1: pic } }, calls);
    f.ed.update({ ...f.t, hf: { ...f.t.hf, bodies: { header: { runs: [{ text: 'Lab ' }, objectRun(1, {})], paras: [{}] } } } } as DocText, 'header');
    const m = dm as unknown as { startHf(page: number, kind: string): boolean; startBox(id: number): boolean; stopBox(then: boolean): void; run(cmd: string): boolean; pointerDown(e: PointerEvent): void; pickedObject(): number | null; view: { scroller: HTMLElement } };
    Object.defineProperties(m.view.scroller, { clientWidth: { value: 1000 }, clientHeight: { value: 1000 } });
    const point = (x: number, y: number, inside: boolean) => {
      vi.spyOn(m.view as never, 'toDoc').mockReturnValue({ x, y } as never);
      vi.spyOn(m.view as never, 'hfAt').mockReturnValue((inside ? { page: 0, kind: 'header' } : null) as never);
    };
    const press = () => m.pointerDown(Object.assign(new MouseEvent('pointerdown', { button: 0, clientX: 5, clientY: 5 }), { pointerId: 1, isPrimary: true, pointerType: 'mouse' }) as never);
    return { dm, f, m, point, press };
  }
  it('selects it, and Delete takes it out of the header', async () => {
    const { dm, f, m, point, press } = await inHeader(picture(40, 20));
    expect(m.startHf(0, 'header')).toBe(true);
    const o = f.layout().hfs[0].objects[0];
    point(o.x + 5, o.y + 5, true);
    press();
    expect(m.pickedObject()).toBe(1);
    f.textEd.replaceSelection([]);
    f.endBox();
    const left = f.t.hf.bodies?.header?.runs ?? [{ text: f.t.hf.header[0] }];
    expect(left.map((r) => r.text).join('')).toBe('Lab ');
    expect(left.some((r) => 'obj' in r && r.obj !== undefined)).toBe(false);
    dm.show(null);
  }, 60000);

  it('has Picture Format commands work on it, not on a picture selected in the text before', async () => {
    const fx = { bright: 0.2 };
    const { dm, f, m, point, press } = await inHeader(picture(40, 20, { fx }), { runs: [objectRun(2, {})], objects: { 2: picture(30, 30, { fx }) } });
    f.ed.select(0, 1);
    expect(m.pickedObject()).toBe(2);
    m.startHf(0, 'header');
    const o = f.layout().hfs[0].objects[0];
    point(o.x + 5, o.y + 5, true);
    press();
    m.run('pic-reset');
    expect((f.t.objects[1] as { fx?: object }).fx).toBeUndefined();
    expect((f.t.objects[2] as { fx?: object }).fx).toEqual(fx);
    expect(f.box?.hf).toBeDefined();
    f.ed.undo();
    expect((f.t.objects[1] as { fx?: object }).fx).toEqual(fx);
    dm.show(null);
  }, 60000);

  it('leaves a watermark behind the page\'s text alone outside the header', async () => {
    const { dm, f, m, point, press } = await inHeader(picture(400, 400, { float: float({ wrap: 'behind' }) }));
    m.startHf(0, 'header');
    const o = f.layout().hfs[0].objects[0];
    point(o.x + 200, o.y + 300, false);
    press();
    expect(m.pickedObject()).toBeNull();
    m.view.scroller.dispatchEvent(new MouseEvent('dblclick', { clientX: 5, clientY: 5, bubbles: true }));
    expect(f.box).toBeNull();
    dm.show(null);
  }, 60000);

  it('and Escape in a footnote numbered in a cell goes to its number there', async () => {
    const { dm, f, m } = await inHeader(picture(40, 20), { runs: [objectRun(3, {})], objects: { 3: table(['ab#4c']), 4: note('foot') } });
    expect(m.startBox(4)).toBe(true);
    m.stopBox(true);
    expect(f.box?.cell).toEqual({ r: 0, c: 0 });
    expect(f.textEd.start).toBe(3);
    dm.show(null);
  }, 60000);
});
