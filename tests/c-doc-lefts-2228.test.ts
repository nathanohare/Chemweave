// @vitest-environment jsdom
//
// Shift+Delete on a spreadsheet's cells, equations in a document's headings, the picture of an embedded
// workbook, and a group of figures that is on two pages.
// (no source needed: common formulas and made-up text, no measured values)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strFromU8 } from 'fflate';
import { rig, stubBrowser } from './review-batch12-harness';
import { docMode } from './doc-mode-harness';
import { cellsPicture } from '../src/render/object-picture';
import { fromDataUrl } from '../src/render/images';
import { Workbook, type CellStyle, type Sheet } from '../src/sheet/workbook';
import { newDocument, objectRun, type DocText, type Float } from '../src/document/document';
import type { DocFile } from '../src/document/doc-file';
import { entryRuns, listItems, listsAll, tocEntries, tofEntries, withAndWithoutEquations } from '../src/document/toc';
import { headingsOf } from '../src/document/navigation';
import type { Vec } from '../src/geom';

beforeEach(() => { stubBrowser(); });
afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Shift+Delete on cells', () => {
  /** What is on the clipboard and in A1 after Delete is pressed on A1, with Shift or not. */
  const press = async (shiftKey: boolean) => {
    const clip: { text?: string } = {};
    const g = rig(['Sheet1'], { writeCells: async (_own: string, text: string) => { clip.text = text; } } as never);
    g.wb.edit('t', () => { g.wb.sheets[0].setInput(0, 0, 'NaCl'); });
    const view = g.mode.view as unknown as { select(r: object, a: object): void; scroller: HTMLElement };
    view.select({ r1: 0, c1: 0, r2: 0, c2: 0 }, { r: 0, c: 0 });
    view.scroller.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', shiftKey, cancelable: true }));
    await vi.waitFor(() => { if (shiftKey ? clip.text === undefined : g.wb.sheets[0].shownText(0, 0)) throw new Error('not yet'); }, 3000);
    return clip.text?.trim();
  };
  it('cuts them, and Delete alone clears them', async () => {
    expect(await press(true)).toBe('NaCl');
    expect(await press(false)).toBeUndefined();
  });
});

describe('An equation in a heading', () => {
  const heading = (tex: string): DocText => ({ ...newDocument(), runs: [{ text: 'Finding ' }, objectRun(1, {}), { text: ' by titration' }], objects: { 1: { kind: 'math', tex } }, paras: [{ style: 'Heading1' }] } as DocText);
  it('is in the contents, its subscripts and superscripts too', () => {
    const [e] = tocEntries(heading('K_a'));
    expect(e.text).toBe('Finding Ka by titration');
    expect(entryRuns(e, {})).toEqual([{ text: 'Finding K' }, { text: 'a', sub: true }, { text: ' by titration' }]);
    expect(entryRuns(tocEntries(heading('x^2'))[0], {})).toEqual([{ text: 'Finding x' }, { text: '2', sup: true }, { text: ' by titration' }]);
    // a charge and a negative power are one piece, and scripts inside brackets and fractions are lowered too
    const said = (tex: string) => entryRuns(tocEntries(heading(tex))[0], {}).map((x) => (x.sub ? `_${x.text}` : x.sup ? `^${x.text}` : x.text)).slice(0, -1);
    expect(said('\\mathrm{Ca}^{2+}')).toEqual(['Finding Ca', '^2+']);
    expect(said('10^{-3}')).toEqual(['Finding 10', '^\u22123']);
    expect(said('\\left[Cu(NH_3)_4\\right]^{2+}')).toEqual(['Finding [Cu(NH', '_3', ')', '_4', ']', '^2+']);
    expect(said('\\frac{1}{K_a}')).toEqual(['Finding (1)/(K', '_a']);
    // (what has no place on a line of text is written out)
    expect(tocEntries(heading('\\frac{a}{b}'))[0].text).toBe('Finding (a)/(b) by titration');
  });
  it('is in the Navigation pane', () => {
    expect(headingsOf(heading('K_a'))[0].text).toBe('Finding Ka by titration');
    expect(headingsOf(heading('\\frac{a}{b}'))[0].text).toBe('Finding (a)/(b) by titration');
  });
  it('is in a list of captions', () => {
    const t = { ...newDocument(), runs: [{ text: 'Figure ' }, objectRun(2, {}), { text: '. Plot of ' }, objectRun(1, {})], objects: { 1: { kind: 'math', tex: 'k_1' }, 2: { kind: 'seq', name: 'Figure' } }, paras: [{}] } as unknown as DocText;
    expect(tofEntries(t, 'Figure')[0].runs).toEqual([{ text: 'Figure 1. Plot of k' }, { text: '1', sub: true }]);
  });
});

describe('A table of figures saved without the equations of its captions', () => {
  it('is still a live one when the file is opened', () => {
    const t = { ...newDocument(), runs: [objectRun(2, {}), { text: ' Plot of ' }, objectRun(1, {}), { text: ' in time' }], objects: { 1: { kind: 'math', tex: 'k_1' }, 2: { kind: 'seq', name: 'Figure' } }, paras: [{}] } as unknown as DocText;
    const items = listItems(withAndWithoutEquations(t).flatMap((d) => tofEntries(d, 'Figure')).map((e) => e.text));
    expect(listsAll(['1 Plot of in time\t2'], items)).toBe(true);
    expect(listsAll(['1 Plot of k1 in time\t2'], items)).toBe(true);
    expect(listsAll(['1 Plot of nothing\t2'], items)).toBe(false);
  });
});

describe('The picture of an embedded workbook', () => {
  const svgOf = (fill: (s: Sheet) => void) => {
    const wb = new Workbook();
    wb.edit('t', () => fill(wb.sheets[0]));
    return strFromU8(fromDataUrl(cellsPicture(wb)!.src).bytes);
  };
  const A1 = { r1: 0, c1: 0, r2: 0, c2: 0 };
  /** The parts of the texts, with what is special in each. */
  const parts = (svg: string) => [...svg.matchAll(/<tspan([^>]*)>([^<]*)<\/tspan>/g)].map((m) => [m[2], Number(/ dy="([^"]*)"/.exec(m[1])?.[1] ?? 0), / font-weight="bold"/.test(m[1])] as const);
  it('lowers the numbers of a formula, as the grid does', () => {
    const got = parts(svgOf((s) => s.setInput(0, 0, 'CH2Cl2')));
    expect(got.map((p) => p[0])).toEqual(['CH', '2', 'Cl', '2']);
    // down, back up, and down again
    expect(got.map((p) => Math.sign(p[1]))).toEqual([0, 1, -1, 1]);
    expect(got[1][1]).toBeCloseTo(-got[2][1]);
  });
  it('shows part of a cell\'s text bold, on each of its lines', () => {
    const bold = (st: CellStyle) => parts(svgOf((s) => { s.setRichInput(0, 0, 'cool the flask', [{ text: 'cool ' }, { text: 'the flask', bold: true }]); s.patchStyle(A1, st); }));
    expect(bold({})).toEqual([['cool ', 0, false], ['the flask', 0, true]]);
    expect(bold({ wrap: true })).toEqual([['cool ', 0, false], ['the', 0, true], ['flask', 0, true]]);
  });
  it('lowers a whole cell set to Subscript', () => {
    const [p] = parts(svgOf((s) => { s.setInput(0, 0, 'max'); s.patchStyle(A1, { pos: 'sub' }); }));
    expect(p[0]).toBe('max');
    expect(p[1]).toBeGreaterThan(0);
  });
  it('fits a lowered number to its column, rounded and never cut', () => {
    const number = (n: string, width: number) => parts(svgOf((s) => { s.setInput(0, 0, n); s.setColWidth(0, width); s.patchStyle(A1, { pos: 'sub' }); })).map((x) => x[0]).join('');
    expect(number('1234567890123', 40)).toMatch(/^(#+|1(\.\d+)?E\+12)$/);
    expect(number('3.14159265', 36)).toMatch(/^3\.14(2|16|159|1593)?$/);
  });
  it('keeps its bold words and small numbers in a picture made on the command line', async () => {
    const { fitFonts } = await import('../src/cli/png-fonts');
    const svg = fitFonts(svgOf((s) => s.setRichInput(0, 0, 'cool the flask', [{ text: 'cool ' }, { text: 'the flask', bold: true }]))).svg;
    const fonts = parts(svg).map((_, i) => /font-family="([^"]*)"/.exec([...svg.matchAll(/<tspan([^>]*)>/g)][i][1])![1]);
    expect(fonts).toHaveLength(2);
    for (const f of fonts) expect(f).toMatch(/^Chemweave carlito/);
  });
  it('has no gridline under text that runs on into the next cells', () => {
    /** Is there a gridline on the left of a column in the first row? (columns are 64 pixels wide, rows 20 high) */
    const line = (svg: string, c: number, r = 0) => /<path d="([^"]*)" stroke="#d4d4d4"/.exec(svg)![1].includes(`M${c * 64 + 0.5} ${r * 20}V${r * 20 + 20}`);
    const svg = svgOf((s) => { s.setInput(0, 0, 'stirred overnight'); s.setInput(0, 3, 'x'); s.setInput(1, 0, 'dry'); });
    expect([1, 2, 3].map((c) => line(svg, c))).toEqual([false, true, true]);
    expect([1, 2, 3].map((c) => line(svg, c, 1))).toEqual([true, true, true]);
    // past a cell with a sparkline, which keeps its own line
    const spark = svgOf((s) => {
      s.setInput(0, 0, 'stirred overnight at room temperature'); s.setInput(1, 0, '1'); s.setInput(1, 1, '2'); s.setInput(1, 5, 'x');
      s.setSparklines([{ kind: 'line', items: [{ row: 0, col: 1, data: 'A2:B2' }] }] as never);
    });
    expect([1, 2, 3].map((c) => line(spark, c))).toEqual([true, false, false]);
    // to the left, for text set to the right
    const back = svgOf((s) => { s.setInput(0, 2, 'stirred overnight'); s.patchStyle({ r1: 0, c1: 2, r2: 0, c2: 2 }, { align: 'right' }); });
    expect([1, 2].map((c) => line(back, c))).toEqual([true, false]);
  });
});

describe('A group with a figure on another page', () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const pic = (x: number) => ({ kind: 'picture', src: PNG, w: 100, h: 80, px: { w: 100, h: 80 }, float: { wrap: 'front', x, y: 0, group: 1 } as Float });
  const lines = (n: number) => Array.from({ length: n }, (_, i) => `Line ${i + 1}`).join('\n');
  type Inner = { view: { scroller: HTMLElement; toDoc(x: number, y: number): Vec }; arranging: { positionMenu(x: number, y: number): void } };
  const at = (f: DocFile, id: number) => f.layout().objects.find((o) => o.id === id)!;
  /** Figure 5 on the first page, figure 6 of its group on the second. */
  const start = () => docMode({ runs: [objectRun(5, {}), { text: `${lines(60)}\n` }, objectRun(6, {}), { text: lines(120) }], objects: { 5: pic(0), 6: pic(150) }, paras: Array.from({ length: 180 }, () => ({})) } as unknown as Partial<DocText>);

  /** A mouse that drags from one place in the document to another. */
  const mouse = (dm: unknown) => {
    const { view } = dm as Inner;
    view.toDoc = (x, y) => ({ x, y });
    view.scroller.setPointerCapture = () => {};
    for (const k of ['clientWidth', 'clientHeight']) Object.defineProperty(view.scroller, k, { value: 5000, configurable: true });
    const send = (kind: string, p: Vec) => view.scroller.dispatchEvent(new MouseEvent(kind, { bubbles: true, button: 0, clientX: p.x, clientY: p.y }));
    return (from: Vec, to: Vec) => {
      send('pointerdown', from);
      send('pointermove', { x: (from.x + to.x) / 2 + 10, y: (from.y + to.y) / 2 });
      send('pointermove', to);
      send('pointerup', to);
    };
  };

  it('dragged to another page, all of it goes to that page', async () => {
    const { dm, f } = await start();
    const drag = mouse(dm);
    expect([at(f, 5).page, at(f, 6).page]).toEqual([0, 1]);
    const before = f.t, o = at(f, 5), top = f.layout().pages[2].top;
    drag({ x: o.x + 50, y: o.y + 40 }, { x: o.x + 50, y: top + 240 });
    expect([at(f, 5).page, at(f, 6).page]).toEqual([2, 2]);
    expect(at(f, 6).x - at(f, 5).x).toBeCloseTo(150, 0);
    f.ed.undo();
    expect(f.t).toBe(before);
  }, 60000);

  it('moved within a page, the figure on another page comes to it, at its place there', async () => {
    const { dm, f } = await start();
    const drag = mouse(dm), lay = f.layout(), before = f.t, o = at(f, 5), other = at(f, 6);
    const apart = other.y - lay.pages[1].top - (o.y - lay.pages[0].top);
    drag({ x: o.x + 50, y: o.y + 40 }, { x: o.x + 80, y: o.y + 140 });
    expect([at(f, 5).page, at(f, 6).page]).toEqual([0, 0]);
    expect(at(f, 5).y - o.y).toBeCloseTo(100, 0);
    expect(at(f, 6).y - at(f, 5).y).toBeCloseTo(apart, 0);
    f.ed.undo();
    expect(f.t).toBe(before);
  }, 60000);

  it('keeps its shape under Position when its pages have different margins', async () => {
    const wide = { ...newDocument().page, left: 150, right: 150, top: 150 };
    const { dm, f } = await docMode({ runs: [objectRun(5, {}), { text: 'First\n' }, objectRun(6, {}), { text: lines(20) }], objects: { 5: pic(0), 6: pic(150) }, paras: Array.from({ length: 21 }, (_, i) => (i === 1 ? { section: { kind: 'nextPage', page: wide } } : {})) } as unknown as Partial<DocText>);
    const lay = f.layout(), corner = (id: number) => { const o = at(f, id), pg = lay.pages[o.page]; return { x: o.x - pg.x, y: o.y - pg.top }; };
    const a = corner(5), b = corner(6);
    f.ed.select(0, 1);
    (dm as unknown as Inner).arranging.positionMenu(0, 0);
    [...document.querySelectorAll<HTMLButtonElement>('.popup-menu button')].find((x) => x.textContent === 'Middle Center, Square Wrapping')!.click();
    expect(lay.pages.length).toBe(2);
    expect(lay.pages.map((q) => q.setup.left)).toEqual([newDocument().page.left, 150]);
    expect([at(f, 5).page, at(f, 6).page]).toEqual([0, 0]);
    expect(at(f, 6).x - at(f, 5).x).toBeCloseTo(b.x - a.x, 0);
    expect(at(f, 6).y - at(f, 5).y).toBeCloseTo(b.y - a.y, 0);
  }, 60000);

  /** Figure 5 on a first page, figure 6 of its group in the next section, on a page of its own size and margins. */
  const sections = (page: Partial<ReturnType<typeof newDocument>['page']>, floats: [Partial<Float>, Partial<Float>] = [{}, {}]) => {
    const p = [pic(0), pic(150)].map((o, i) => ({ ...o, float: { ...o.float, ...floats[i] } }));
    return docMode({ runs: [objectRun(5, {}), { text: 'First\n' }, objectRun(6, {}), { text: lines(20) }], objects: { 5: p[0], 6: p[1] }, paras: Array.from({ length: 21 }, (_, i) => (i === 1 ? { section: { kind: 'nextPage', page: { ...newDocument().page, ...page } } } : {})) } as unknown as Partial<DocText>);
  };

  it('moved within a page keeps its shape when the pages have different margins, whatever its figures are measured from', async () => {
    for (const floats of [[{}, {}], [{}, { yFrom: 'margin', y: 40 }], [{ yFrom: 'page', y: 120 }, { yFrom: 'page', xFrom: 'page', x: 300, y: 200 }], [{ yFrom: 'margin', y: 10 }, {}]] as [Partial<Float>, Partial<Float>][]) {
      const { dm, f } = await sections({ left: 150, right: 150, top: 150 }, floats);
      const drag = mouse(dm), lay = f.layout(), before = f.t, corner = (id: number) => { const o = at(f, id), pg = lay.pages[o.page]; return { x: o.x - pg.x, y: o.y - pg.top }; };
      const a = corner(5), b = corner(6), o = at(f, 5);
      drag({ x: o.x + 50, y: o.y + 40 }, { x: o.x + 80, y: o.y + 90 });
      expect([floats, at(f, 5).page, at(f, 6).page]).toEqual([floats, 0, 0]);
      expect([Math.round(at(f, 5).x - o.x), Math.round(at(f, 5).y - o.y)]).toEqual([30, 50]);
      // (the figure on the other page is not dragged along there: it comes from its own place)
      expect(at(f, 6).x - lay.pages[0].x).toBeCloseTo(b.x + 30, 0);
      expect(at(f, 6).y - at(f, 5).y).toBeCloseTo(b.y - a.y, 0);
      f.ed.undo();
      expect(f.t).toBe(before);
    }
  }, 60000);

  it('goes under Position to a place its other page is too small for', async () => {
    const { dm, f } = await sections({ w: 420, h: 400 });
    f.ed.select(0, 1);
    const lay = f.layout(), pg = lay.pages[0], a = at(f, 5), b = at(f, 6), apart = { x: b.x - lay.pages[1].x - (a.x - pg.x), y: b.y - lay.pages[1].top - (a.y - pg.top) };
    (dm as unknown as Inner).arranging.positionMenu(0, 0);
    [...document.querySelectorAll<HTMLButtonElement>('.popup-menu button')].find((x) => x.textContent === 'Bottom Right, Square Wrapping')!.click();
    expect([at(f, 5).page, at(f, 6).page]).toEqual([0, 0]);
    expect([Math.round(at(f, 6).x - at(f, 5).x), Math.round(at(f, 6).y - at(f, 5).y)]).toEqual([Math.round(apart.x), Math.round(apart.y)]);
    expect(at(f, 6).x + 100).toBeCloseTo(pg.x + pg.setup.w - pg.setup.right, 0);
  }, 60000);

  it('goes to a place chosen under Position as one, on the page of the figure picked', async () => {
    const { dm, f } = await start();
    f.ed.select(0, 1);
    const before = f.t;
    (dm as unknown as Inner).arranging.positionMenu(0, 0);
    [...document.querySelectorAll<HTMLButtonElement>('.popup-menu button')].find((b) => b.textContent === 'Middle Center, Square Wrapping')!.click();
    expect([at(f, 5).page, at(f, 6).page]).toEqual([0, 0]);
    f.ed.undo();
    expect(f.t).toBe(before);
  }, 60000);
});
