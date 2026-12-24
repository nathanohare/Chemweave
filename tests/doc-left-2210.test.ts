// @vitest-environment jsdom
//
// Document mode: figures dragged across pages and margins, turned and hidden ones, text carried over to a
// column with a figure in it, a table's width in Word after its columns change, lines broken in Thai, Lao,
// Khmer and Burmese, bullets in the Live Preview, and article numbers from PubMed. No chemistry values.
import { describe, expect, it, vi } from 'vitest';
import { docMode } from './doc-mode-harness';
import { objectRun, newDocument, type DocText, type Float } from '../src/document/document';
import { stackOrder } from '../src/document/arrange';
import type { DocFile } from '../src/document/doc-file';
import type { Rect, Vec } from '../src/geom';
import { breakPoints, layoutText, widePieces } from '../src/text/layout';
import { applyPreviewFormats, type PreviewFormat } from '../src/si/preview-format';
import { fromPubmed } from '../src/library/online';
import { drawingSvgToShare } from '../src/io/clipboard';
import { Doc } from '../src/model';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const pic = (float?: Partial<Float>, more: object = {}) => ({ kind: 'picture', src: PNG, w: 100, h: 80, px: { w: 100, h: 80 }, ...(float ? { float: { wrap: 'square', x: 0, y: 0, ...float } } : {}), ...more });
const lines = (n: number) => Array.from({ length: n }, (_, i) => `Line ${i + 1}`).join('\n');
const start = (runs: unknown[], objects: Record<number, unknown>, n: number, more: Partial<DocText> = {}) => docMode({ runs, objects, paras: Array.from({ length: n }, () => ({})), ...more } as Partial<DocText>);
type Inner = {
  view: { scroller: HTMLElement; sketch: Rect | null; toDoc(x: number, y: number): Vec };
  arranging: { positionMenu(x: number, y: number): void; orderMenu(x: number, y: number, f: boolean): void; rotateMenu(x: number, y: number): void; selectionPane(): void };
  setTable(id: number, t: unknown, kind: string): void;
};
const inner = (dm: unknown) => dm as Inner;
const at = (f: DocFile, id: number) => f.layout().objects.find((o) => o.id === id)!;
const fl = (f: DocFile, id: number) => (f.t.objects[id] as { float?: Float }).float!;
const pick = (f: DocFile, id: number) => { let p = 0; for (const r of f.t.runs) { if (r.obj === id) break; p += r.text.length; } f.ed.select(p, p + 1); };
const choose = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('.popup-menu button')].find((b) => b.textContent === label)!.click();
/** A mouse in the document's coordinates. */
function mouse(dm: unknown) {
  const v = inner(dm).view;
  v.toDoc = (x, y) => ({ x, y });
  v.scroller.setPointerCapture = () => {};
  for (const k of ['clientWidth', 'clientHeight']) Object.defineProperty(v.scroller, k, { value: 5000, configurable: true });
  return (kind: string, p: Vec) => v.scroller.dispatchEvent(new MouseEvent(kind, { bubbles: true, button: 0, clientX: p.x, clientY: p.y }));
}
function drag(dm: unknown, from: Vec, to: Vec): void {
  const send = mouse(dm);
  send('pointerdown', from);
  send('pointermove', { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 });
  send('pointermove', to);
  send('pointerup', to);
}

describe('Dragging a floating figure', () => {
  it('outlines it on the page it is dragged over, until it is let go there', async () => {
    const { dm, f } = await start([objectRun(5, {}), { text: lines(90) }], { 5: pic({}) }, 90);
    const o = at(f, 5), top = f.layout().pages[1].top, send = mouse(dm), view = inner(dm).view;
    send('pointerdown', { x: o.x + 50, y: o.y + 40 });
    send('pointermove', { x: o.x + 60, y: o.y + 60 });
    expect(view.sketch).toBeNull();
    send('pointermove', { x: 350, y: top + 340 });
    expect(view.sketch).toEqual({ x1: 300, y1: top + 300, x2: 400, y2: top + 380 });
    // back over its own page: no outline
    send('pointermove', { x: 350, y: 300 });
    expect(view.sketch).toBeNull();
    send('pointermove', { x: 350, y: top + 340 });
    send('pointerup', { x: 350, y: top + 340 });
    expect(view.sketch).toBeNull();
    expect(at(f, 5).page).toBe(1);
  }, 60000);

  it('dropped across its own page\'s bottom margin, it stays on that page', async () => {
    const { dm, f } = await start([objectRun(5, {}), { text: lines(90) }], { 5: pic({}) }, 90);
    const o = at(f, 5), pg = f.layout().pages[0], before = f.t;
    drag(dm, { x: o.x + 5, y: o.y + 5 }, { x: o.x + 5, y: pg.top + pg.h - pg.setup.bottom - 40 });
    expect(at(f, 5).page).toBe(0);
    expect(at(f, 5).y + 80).toBeLessThanOrEqual(pg.top + pg.h - pg.setup.bottom + 1);
    expect(at(f, 5).y).toBeGreaterThan(pg.h / 2);
    f.ed.undo();
    expect(f.t).toBe(before);
  }, 60000);

  it('takes a hidden figure of its group to the same paragraph', async () => {
    const { dm, f } = await start([objectRun(5, {}), objectRun(6, {}), { text: lines(30) }], { 5: pic({ wrap: 'front', group: 1 }), 6: pic({ wrap: 'front', x: 120, y: 30, group: 1, hidden: true }) }, 30);
    const o = at(f, 5);
    drag(dm, { x: o.x + 5, y: o.y + 5 }, { x: o.x + 5, y: o.y + 205 });
    const para = (id: number) => { let p = 0; for (const r of f.t.runs) { if (r.obj === id) return p; p += r.text.split('\n').length - 1; } return -1; };
    expect(para(5)).toBeGreaterThan(5);
    expect(para(6)).toBe(para(5));
    expect(fl(f, 6).y - fl(f, 5).y).toBeCloseTo(30, 1);
  }, 60000);
});

describe('A hidden figure picked in the Selection Pane', () => {
  it('takes the ribbon\'s Send Backward, Rotate and Position', async () => {
    const { dm, f } = await start([objectRun(5, {}), objectRun(6, {}), { text: 'Text' }], { 5: pic({ name: 'A' }), 6: pic({ name: 'B', hidden: true }) }, 1);
    const ui = inner(dm).arranging;
    ui.selectionPane();
    [...document.querySelectorAll<HTMLElement>('.sel-row .sel-name')].find((e) => e.textContent === 'B')!.click();
    ui.orderMenu(0, 0, false);
    choose('Send Backward');
    expect(stackOrder(f.t)).toEqual([6, 5]);
    ui.rotateMenu(0, 0);
    choose('Rotate Right 90°');
    expect((f.t.objects[6] as { rot?: number }).rot).toBe(90);
    ui.positionMenu(0, 0);
    choose('Bottom Right, Square Wrapping');
    expect(fl(f, 6)).toMatchObject({ xFrom: 'margin', yFrom: 'margin', hidden: true });
    expect(fl(f, 5).yFrom).toBeUndefined();
    document.querySelectorAll('.float-box').forEach((e) => e.remove());
  }, 60000);
});

describe('A turned picture', () => {
  it('is resized by its corner where that is shown, turned with it', async () => {
    const { dm, f } = await start([objectRun(5, {}), { text: 'Text' }], { 5: pic({ wrap: 'front', x: 100, y: 100 }, { rot: 90 }) }, 1);
    pick(f, 5);
    const o = at(f, 5), mid = { x: o.x + 50, y: o.y + 40 };
    // (100 by 80, a quarter turn clockwise: its bottom right corner is at the bottom left of the turned box, 40 left and 50 down)
    drag(dm, { x: mid.x - 40, y: mid.y + 50 }, { x: mid.x - 80, y: mid.y + 100 });
    expect(at(f, 5).w).toBeCloseTo(150, 0);
    // (the unturned box's corner is no handle: pressing there moves nothing)
    const w = at(f, 5).w, p = at(f, 5);
    drag(dm, { x: p.x + p.w, y: p.y + p.h }, { x: p.x + p.w + 30, y: p.y + p.h + 30 });
    expect(at(f, 5).w).toBeCloseTo(w, 5);
  }, 60000);
});

describe('Copy as SVG of a figure turned or flipped on its page', () => {
  const size = (svg: string) => { const [, , w, h] = /viewBox="([^"]+)"/.exec(svg)![1].split(/[\s,]+/).map(Number); return { w, h }; };
  const figure = () => { const d = new Doc(); d.edit('Add', () => { d.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 100, y2: 40 } as never); d.addCaption({ x: 10, y: 25, runs: [{ text: 'Word' }] } as never); }); return d; };
  it('is as the page shows it, its words the right way round', async () => {
    const flat = size((await drawingSvgToShare(figure(), null, 0))!.svg);
    const quarter = size((await drawingSvgToShare(figure(), null, 0, { rot: 90, flipH: false, flipV: false }))!.svg);
    expect([quarter.w, quarter.h].map(Math.round)).toEqual([flat.h, flat.w].map(Math.round));
    const over = (await drawingSvgToShare(figure(), null, 0, { rot: 0, flipH: true, flipV: false }))!.svg;
    expect(Math.round(size(over).w)).toBe(Math.round(flat.w));
    expect(over).toContain('Word');
    expect(over).not.toMatch(/scale\(\s*-1|matrix\(\s*-1/);
  });
});

describe('A paragraph carried over to the next column', () => {
  it('goes round a figure placed there from the column before', async () => {
    const page = { ...newDocument().page, cols: 2 };
    // (the figure floats from the first paragraph, at the top of the second column)
    const long = 'heat the flask gently '.repeat(400).trim();
    const { f } = await start([objectRun(5, {}), { text: `Start\n${long}` }], { 5: pic({ xFrom: 'margin', yFrom: 'margin', x: 260, y: 0 }) }, 2, { page });
    const o = at(f, 5), lay = f.layout();
    const under = lay.text.lines.slice(0, lay.pages[0].end).filter((l) => l.y > o.y + 1 && l.y - l.ascent < o.y + o.h - 1 && l.x < o.x + o.w - 1 && l.x + l.width > o.x + 1);
    expect(o.page).toBe(0);
    expect(under).toHaveLength(0);
    // the column's text goes on below it
    expect(lay.text.lines.slice(0, lay.pages[0].end).some((l) => l.x > o.x - 20 && l.y - l.ascent >= o.y + o.h - 1)).toBe(true);
  }, 60000);
});

describe('A table whose width Word keeps as a share of the text\'s', () => {
  it('has that share changed with its columns, and only then', async () => {
    const table = { cols: [200, 200], rows: [[{ runs: [{ text: 'A' }] }, { runs: [{ text: 'B' }] }]], width: { pct: 80 } };
    const { dm, f } = await start([objectRun(9, {}), { text: '\nAfter' }], { 9: { kind: 'table', table } }, 2);
    const now = () => (f.t.objects[9] as { table: typeof table }).table;
    inner(dm).setTable(9, { ...now(), cols: [100, 200] }, 'Column Width');
    expect(now().width).toEqual({ pct: 60 });
    inner(dm).setTable(9, { ...now(), cols: [150, 150] }, 'Even Columns');
    expect(now().width).toEqual({ pct: 60 });
    f.ed.undo(); f.ed.undo();
    expect(now().width).toEqual({ pct: 80 });
  }, 60000);
});

describe('Text written with no spaces between words', () => {
  // (sentences saying that the language is written so; the words as a dictionary has them)
  it('breaks between words in Thai, Lao, Khmer and Burmese', () => {
    expect(widePieces('ภาษาไทยเขียนติดกัน')).toEqual(['ภาษา', 'ไทย', 'เขียน', 'ติด', 'กัน']);
    for (const t of ['ພາສາລາວຂຽນຕິດກັນ', 'ភាសាខ្មែរសរសេរជាប់គ្នា', 'မြန်မာဘာသာစကား']) {
      expect(breakPoints(t).length, t).toBeGreaterThan(1);
      expect(widePieces(t).join('')).toBe(t);
      // (never before a mark written on the letter in front of it)
      for (const w of widePieces(t)) expect(/^\p{M}/u.test(w)).toBe(false);
    }
    // the repeat and shortening marks stay on their word's line
    for (const t of ['ต่างๆนานา', 'กรุงเทพฯเมือง']) for (const w of widePieces(t)) expect(/^[ๆฯ]/.test(w)).toBe(false);
    // (a no-break space, a formula and English words beside it as before)
    expect(breakPoints('the NaCl solution')).toEqual([4, 9, 17]);
  });
  it('wraps in a text box', () => {
    const lay = layoutText({ runs: [{ text: 'ภาษาไทยเขียนติดกันโดยไม่เว้นวรรค'.repeat(4) }], wrap: 100 } as never, 12, (t: string) => t.length * 6);
    expect(lay.lines.length).toBeGreaterThan(5);
    for (const l of lay.lines) expect(l.width).toBeLessThanOrEqual(100);
  });
  it('is left whole where the browser has no word lists', async () => {
    vi.resetModules();
    const own = Intl.Segmenter;
    (Intl as { Segmenter?: unknown }).Segmenter = undefined;
    try { expect((await import('../src/text/layout')).breakPoints('ภาษาไทย')).toEqual([7]); } finally { (Intl as { Segmenter?: unknown }).Segmenter = own; }
  });
});

describe('Bullets in the SI\'s Live Preview', () => {
  const look = (id: string, s: number, text: string, l: PreviewFormat['look']): PreviewFormat => ({ id, src: 'p', start: s, end: s + text.length, text, look: l });
  const doc = () => ({ runs: [{ text: 'One\nmore\nTwo' }], paras: [{}, { soft: true }, {}] }) as unknown as DocText;
  const spans = [{ start: 0, end: 12, src: 'p' }];
  const three = (l: PreviewFormat['look']) => [look('a', 0, 'One', l), look('b', 4, 'more', l), look('c', 9, 'Two', l)];
  it('leave a Shift+Enter line a line of the item above it, with no bullet of its own', () => {
    const out = applyPreviewFormats(doc(), spans, [], three({ list: 'bullet' }));
    expect(out.paras).toEqual([{ list: 'bullet' }, { soft: true, list: 'bullet', cont: true }, { list: 'bullet' }]);
    // and taken off again
    expect(applyPreviewFormats(out, spans, [], three({ list: '' })).paras).toEqual([{}, { soft: true }, {}]);
    // (with no item above it, it has its own)
    expect(applyPreviewFormats(doc(), spans, [], [look('b', 4, 'more', { list: 'bullet' })]).paras[1]).toEqual({ soft: true, list: 'bullet' });
  });
});

describe('An article number from PubMed', () => {
  // (elocationid and pages as PubMed's own summaries have them: esummary, read December 2026)
  const pages = (d: object) => fromPubmed('1', { title: 'T', source: 'J Test', volume: '106', pages: '', ...d }).pages;
  it('is taken where there are no pages', () => {
    expect(pages({ elocationid: 'pii: 154078. doi: 10.1016/j.tetlet.2022.154078' })).toBe('154078');
    expect(pages({ elocationid: 'pii: e0123456. doi: 10.1371/journal.pone.0123456' })).toBe('e0123456');
    expect(pages({ elocationid: 'pii: 154078' })).toBe('154078');
    expect(pages({ elocationid: 'pii: 154078. doi: 10.1016/x', pages: '1215' })).toBe('1215');
  });
  it('is not a publisher\'s file id, a DOI, or that of an article not in a volume yet', () => {
    expect(pages({ elocationid: 'pii: S0040-4039(22)00123-4. doi: 10.1016/x' })).toBe('');
    expect(pages({ elocationid: 'doi: 10.3390/molecules28010104' })).toBe('');
    expect(pages({ elocationid: 'pii: 6961234. doi: 10.1093/x', volume: '' })).toBe('');
  });
});
