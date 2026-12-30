// @vitest-environment jsdom
//
// Slides, Slide Master and Compare, small findings. Every deck and reference is made up; the files are built here.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Doc, type Shape, type TableData } from '../src/model';
import { turnAbout } from '../src/geom';
import { Deck, deckLayouts, layoutDef, placeholderRect, turnedRect, type Master } from '../src/deck/deck';
import { MASTER_PAGE, layoutPageDoc, readLayoutPage } from '../src/deck/master-view';
import { MasterPanel } from '../src/ui/master-panel';
import { SlideComparePane } from '../src/ui/slide-compare';
import { duplicateFinder, findDuplicate, type Reference } from '../src/document/references';
import { stackItems } from '../src/editor/stacking';
import { Renderer } from '../src/render/renderer';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx, type PptxRead } from '../src/io/pptx-read';

const noop = () => undefined;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = {
  async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: b } : null; },
  async svgToPng() { return PNG; },
};
// (no canvas in the test page: letters half an em wide)
/** What is drawn on a canvas: each piece of text, and its color. */
let drawn: { text: string; color: string }[] = [];
beforeEach(() => {
  drawn = [];
  HTMLCanvasElement.prototype.getContext = (() => {
    const ctx: Record<string, unknown> = {
      font: '', measureText: (t: string) => ({ width: t.length * 0.5 * Number(/([\d.]+)px/.exec(String(ctx.font))?.[1] ?? 10) }),
      fillText: (text: string) => { drawn.push({ text, color: String(ctx.fillStyle) }); },
    };
    return new Proxy(ctx, { get: (o, k: string) => (k in o ? o[k] : noop), set: (o, k: string, v) => { o[k] = v; return true; } });
  }) as never;
  (globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => noop }); } };
});
afterEach(() => { document.body.replaceChildren(); });

const ref = (id: string, more: Partial<Reference> = {}): Reference => ({ id, type: 'article', authors: ['Researcher, A.'], title: '', journal: 'Example J.', year: '2019', volume: '4', issue: '', pages: '10–12', doi: '', url: '', publisher: '', note: '', ...more });

describe('a reference with no title or DOI', () => {
  it('is the same as one that says all the same, and is not added again', () => {
    const list = [ref('r-aaaaaa'), ref('r-bbbbbb', { pages: '20' })];
    expect(findDuplicate(list, ref('r-cccccc', { journal: 'example j.' }))?.id).toBe('r-aaaaaa');
    expect(duplicateFinder(list)(ref('r-cccccc', { pages: '20' }))).toBe(true);
  });
  it('is another one where anything differs, or where it says too little', () => {
    const has = (r: Reference, list = [ref('r-aaaaaa')]) => [!!findDuplicate(list, r), duplicateFinder(list)(r)];
    for (const more of [{ pages: '10' }, { volume: '5' }, { year: '2020' }, { authors: ['Roe, J.'] }, { title: 'A title' }, { doi: '10.1000/x' }, { note: 'see also' }] as Partial<Reference>[]) expect(has(ref('r-cccccc', more)), JSON.stringify(more)).toEqual([false, false]);
    const blank = { authors: [], journal: '', year: '', volume: '', pages: '' };
    expect(has(ref('r-cccccc', blank), [ref('r-aaaaaa', blank)])).toEqual([false, false]);
    expect(has(ref('r-cccccc'), [ref('r-aaaaaa', { doi: '10.1000/x' })])).toEqual([false, false]);
    // (two papers in press: the year alone says too little)
    const inPress = { volume: '', pages: '' };
    expect(has(ref('r-cccccc', inPress), [ref('r-aaaaaa', inPress)])).toEqual([false, false]);
  });
  it('is the same as one typed the same; one with a title still finds the one that has its DOI too', () => {
    const typed = { authors: [], journal: '', year: '', volume: '', pages: '', typed: 'Notebook 3, page 12' };
    expect(findDuplicate([ref('r-aaaaaa', typed)], ref('r-cccccc', typed))?.id).toBe('r-aaaaaa');
    expect(findDuplicate([ref('r-aaaaaa', { title: 'A study', doi: '10.1000/x' })], ref('r-cccccc', { title: 'A study' }))?.id).toBe('r-aaaaaa');
  });
});

describe('Compare ▸ a References slide that lists every reference', () => {
  /** Slides with these titles, the references each shows, and a References slide at the end. */
  const make = (slides: [string, string[]][], list: string[], lists = true, attach = false): Deck => {
    const d = Deck.blank(new Doc());
    if (attach) d.attach();
    for (let i = 1; i < slides.length; i++) d.addSlide('title-content');
    d.editSlides('Fill', slides.map((_, i) => i), (doc, i) => { for (const c of [...doc.captions.values()]) if (c.ph === 'title') doc.updateCaption(c.id, { runs: [{ text: slides[i][0] }] }); });
    d.setRefs({ list: list.map((x) => ref(`r-${x}`, { title: `Title ${x}` })) });
    slides.forEach(([, refs], i) => { if (refs.length) d.setSlideRefs([i], refs.map((x) => `r-${x}`)); });
    if (lists) d.insertRefsSlide(slides.length, { which: 'all' });
    return d;
  };
  const compared = (a: Deck, b: Deck, f: (accept: (head: string) => void, all: () => void) => void) => {
    const pane = new SlideComparePane({ deck: () => a, flash: noop, changed: noop });
    try {
      pane.start(a, b, 'Reviewer.pptx');
      f((head) => {
        const row = [...document.querySelectorAll('.sc-pane:not([hidden]) .sc-item')].find((r) => r.querySelector('.sc-act') && r.querySelector('.sc-head')!.textContent!.includes(head));
        if (!row) throw new Error(`no change ${head} in ${[...document.querySelectorAll('.sc-head')].map((x) => x.textContent).join(' / ')}`);
        ([...row.querySelectorAll('.sc-act button')].find((x) => x.textContent === 'Accept') as HTMLButtonElement).click();
      }, () => (document.querySelector('.sc-pane:not([hidden]) .sc-bar button') as HTMLButtonElement).click());
    } finally { pane.close(); }
  };
  const ids = (d: Deck) => d.references.map((r) => r.id.slice(2));

  it('accepted first: a reference goes once the slide that showed it is accepted too', () => {
    const a = make([['Intro', ['first', 'second']], ['Results', ['third']]], ['first', 'second', 'third'], true, true), b = make([['Intro', ['second']], ['Results', ['third']]], ['second', 'third']);
    compared(a, b, (accept) => {
      accept('References');
      expect(ids(a)).toEqual(['first', 'second', 'third']);
      accept('Intro');
      expect(ids(a)).toEqual(['second', 'third']);
    });
    a.undo();
    expect(ids(a)).toEqual(['first', 'second', 'third']);
  });
  it('one shown on another slide here, or added here at the end, stays', () => {
    const a = make([['Intro', ['first', 'second', 'mine']], ['Results', ['first']]], ['first', 'second', 'mine'], true, true), b = make([['Intro', ['second']], ['Results', ['second']]], ['second']);
    compared(a, b, (accept) => { accept('References'); accept('Intro'); expect(ids(a)).toEqual(['first', 'second', 'mine']); });
  });
  it('one added here at the end stays when the other version added one too', () => {
    const [a, b] = [make([['Intro', ['first', 'mine']]], ['first', 'mine'], true, true), make([['Intro', ['first', 'theirs']]], ['first', 'theirs'])];
    compared(a, b, (accept) => { accept('References'); accept('Intro'); expect(ids(a).sort()).toEqual(['first', 'mine', 'theirs']); });
  });
  it('put in by Accept All: a reference no slide shows any more goes', () => {
    const a = make([['Intro', ['first', 'second']]], ['first', 'second'], false, true), b = make([['Intro', ['second']]], ['second']);
    compared(a, b, (_accept, all) => all());
    expect(ids(a)).toEqual(['second']);
  });
});

describe('Unlock Layout Items', () => {
  /** A layout's or the master's own drawing: a text at this height, and a panel under it when asked. */
  const items = (text: string, y: number, panel = false) => {
    const d = new Doc();
    d.bulk(() => {
      if (panel) d.addShape({ kind: 'rect', x1: 40, y1: y - 20, x2: 300, y2: y + 20, filled: true, fillColor: '#dddddd' });
      d.addCaption({ x: 60, y, runs: [{ text }], justify: 'left' });
    });
    return d.contents();
  };
  const order = (d: Doc) => stackItems(d).map(({ kind, ids: [id] }) => (kind === 'caption' ? d.captions.get(id)!.runs.map((r) => r.text).join('') || d.captions.get(id)!.ph! : kind === 'shape' ? d.shapes.get(id)!.fillColor ?? 'shape' : kind));

  for (const panel of [true, false]) it(`a new layout keeps the master's items behind the layout's (${panel ? 'with a panel' : 'text alone'})`, () => {
    const host = new Doc(), deck = Deck.blank(host);
    deck.attach();
    const master: Master = { ...deck.master, items: items('Master text', 300, panel) };
    master.layouts = (['title-content', 'two-content'] as const).map((id) => ({ ...layoutDef(master, id), items: items(`On ${id}`, 310, panel) }));
    deck.setMaster(master);
    if (deck.current!.layout !== 'title-content') deck.setLayout('title-content');
    deck.setOwnItems([0], true);
    const was = order(host).filter((x) => /Master|On|#/.test(x));
    deck.setLayout('two-content');
    expect(order(host).filter((x) => /Master|On|#/.test(x))).toEqual(was.map((x) => x.replace('title-content', 'two-content')));
    expect(was.findIndex((x) => x.startsWith('Master'))).toBeLessThan(was.findIndex((x) => x.startsWith('On ')));
  });
});

describe('the words in an empty placeholder', () => {
  const show = (change: (d: Doc, title: ReturnType<typeof placeholderRect>) => void, band?: string, ground?: string[]) => {
    const doc = new Doc(), deck = Deck.blank(doc);
    deck.attach();
    if (deck.current!.layout !== 'title-content') deck.setLayout('title-content');
    const title = [...doc.captions.values()].find((c) => c.ph === 'title')!;
    const box = placeholderRect(title, doc.textStyles?.title);
    doc.bulk(() => change(doc, box));
    const r = new Renderer(document.createElement('canvas'), document.createElement('canvas'));
    r.screen = true;
    // (what the template draws behind the slide's things: a band under the title)
    r.page = { draw: noop, ground: () => ground, fills: () => (band ? [{ id: 0, kind: 'rect', x1: 0, y1: 0, x2: 960, y2: box.y2 + 10, filled: true, fillColor: band } as Shape] : []) };
    drawn = [];
    (r as unknown as { drawContent(ctx: unknown, doc: Doc, vis: unknown): void }).drawContent(document.createElement('canvas').getContext('2d'), doc, { x1: -50, y1: -50, x2: 1000, y2: 600 });
    return drawn.filter((x) => /[A-Za-z]/.test(x.text));
  };
  const inkOf = (list: typeof drawn) => list.find((x) => /title/.test(x.text))?.color;

  it('are a light gray on a dark band, and the usual one on white', () => {
    expect(inkOf(show(noop))).toBe('#8a909b');
    expect(inkOf(show(noop, '#1f3864'))).toBe('#dde1e7');
    expect(inkOf(show(noop, '#8a909b'))).toBe('#3c424c');
    // (a gradient background, black to white: the one that shows on both)
    expect(inkOf(show(noop, undefined, ['#000000', '#ffffff']))).toBe('#8a909b');
    // (a faded fill is drawn as a light tint of its color)
    expect(inkOf(show((d, b) => { d.addShape({ kind: 'rect', x1: b.x1, y1: b.y1, x2: b.x2, y2: b.y2, filled: true, fillColor: '#1f3864', fill: 'faded' }); }))).not.toBe('#dde1e7');
    expect(inkOf(show((d) => { d.background = '#000000'; }))).toBe('#dde1e7');
  });
  it('are painted again when a change puts something under or over them, not at every change in their box', () => {
    const doc = new Doc(), deck = Deck.blank(doc);
    deck.attach();
    deck.setLayout('title-content');
    const body = [...doc.captions.values()].find((c) => c.ph === 'body')!, box = placeholderRect(body, doc.textStyles?.body);
    const r = new Renderer(document.createElement('canvas'), document.createElement('canvas'));
    r.screen = true;
    const inner = r as unknown as { drawContent(ctx: unknown, doc: Doc, vis: unknown): void; dropTiles(doc: Doc, rects: { x1: number; x2: number }[]): void; invalidate(doc: Doc): void };
    const paint = () => inner.drawContent(document.createElement('canvas').getContext('2d'), doc, { x1: -50, y1: -50, x2: 1000, y2: 600 });
    let widest = 0;
    inner.dropTiles = (_doc, rects) => { widest = rects.reduce((w, x) => Math.max(w, x.x2 - x.x1), 0); };
    const change = (f: () => void) => { doc.allDirty = false; widest = 0; doc.edit('Change', f); inner.invalidate(doc); paint(); return widest; };
    paint();
    const low = { x: box.x2 - 20, y: box.y2 - 20 };
    expect(change(() => { doc.addAtom(low.x, low.y); })).toBeLessThan(100);
    expect(change(() => { doc.addAtom(body.x + 5, body.y - 3); })).toBeGreaterThan(box.x2 - box.x1 - 1);
  });
  it('are not drawn over a table or a structure put there, and are over a picture', () => {
    const table: TableData = { cols: [200, 200], rows: [[{ runs: [{ text: '1' }] }, { runs: [{ text: '2' }] }]], head: 0, lines: 'grid' };
    const at = (b: { x1: number; y1: number; x2: number; y2: number }) => ({ x1: b.x1, y1: b.y1, x2: b.x2, y2: b.y2 });
    expect(inkOf(show((d, b) => { d.addShape({ kind: 'table', ...at(b), table }); }))).toBeUndefined();
    expect(inkOf(show((d, b) => { for (let x = b.x1 + 5; x < b.x2; x += 15) d.addAtom(x, (b.y1 + b.y2) / 2); }))).toBeUndefined();
    expect(inkOf(show((d, b) => { d.addShape({ kind: 'table', ...at(b), table, hidden: true }); }))).toBe('#8a909b');
    expect(inkOf(show((d, b) => { d.addShape({ kind: 'table', ...at(b), y1: b.y2 + 60, y2: b.y2 + 90, table }); }))).toBe('#8a909b');
  });
});

describe('a table in a CDXML file with its borders in a color', () => {
  const file = (color: (side: string) => string, colors = '<color r="0.753" g="0" b="0"/><color r="0" g="0" b="1"/>') => {
    const page = (x: number) => `<page id="${10 + x}" BoundingBox="${x} 100 ${x + 60} 120" BoundsInParent="${x} 100 ${x + 60} 120"><t id="${30 + x}" p="5 12"><s font="3" size="10">A${x}</s></t>${['left', 'top', 'bottom', 'right'].map((s, i) => `<border id="${100 + x * 10 + i}" LineWidth="1"${color(s)} Side="${s}"/>`).join('')}</page>`;
    return `<?xml version="1.0"?><CDXML LineWidth="1"><colortable><color r="1" g="1" b="1"/><color r="0" g="0" b="0"/>${colors}</colortable><page id="1"><table id="2" BoundingBox="100 100 220 120">${page(100)}${page(160)}</table></page></CDXML>`;
  };
  const tableOf = (x: string) => [...readCdxml(x).doc.shapes.values()].find((s) => s.kind === 'table')!;
  // (a color's number in the file: 0 and 1 are black and white, and the table's own first is 2: here 4 and 5)
  it('has its lines in that color', () => {
    expect(tableOf(file(() => ' color="4"')).color).toBe('#c00000');
    const again = readCdxml(writeCdxml(readCdxml(file(() => ' color="4"')).doc));
    expect([...again.doc.shapes.values()].find((s) => s.kind === 'table')!.color).toBe('#c00000');
  });
  it('stays black when they are black, or of several colors', () => {
    expect(tableOf(file(() => '')).color).toBeUndefined();
    expect(tableOf(file(() => ' color="0"')).color).toBeUndefined();
    expect(tableOf(file((s) => (s === 'top' ? ' color="4"' : ' color="5"'))).color).toBeUndefined();
  });
});

const docOf = (s: PptxRead['slides'][number]): Doc => { const d = new Doc(); d.restoreContents(s.contents); return d; };
const dataOf = (r: PptxRead): DeckData => ({ size: r.size, master: r.master, slides: r.slides.map((s, i) => ({ id: i + 1, layout: s.layout, doc: docOf(s), notes: '' })) });
const rezip = (p: Record<string, Uint8Array>) => zipSync(p, { level: 0 });
const saved = async (d: Deck) => unzipSync(await writePptx({ size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ id: i + 1, layout: s.layout, doc: d.docOf(i), notes: s.notes })) }, opts));
/** The files with every part this program adds to say what it saved taken off, as another program's have none. */
const foreign = (p: Record<string, Uint8Array>) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, /\.xml$/.test(k) ? strToU8(strFromU8(v).replace(/<p:custDataLst>.*?<\/p:custDataLst>/g, '')) : v]));

describe('a table changed in PowerPoint keeps the room for its structures', () => {
  const words = [['Entry', 'Product', 'Yield'], ['1', '', '82%'], ['2', '', '90%'], ['3', '', '75%']];
  const table: TableData = { cols: [80, 120, 80], rows: words.map((row, r) => row.map((text, c) => ({ runs: text ? [{ text }] : [], ...(r && c === 1 ? { fig: { w: 40 + r, h: 30 } } : {}) }))), head: 1, lines: 'grid' };
  const made = async (what = table) => {
    const doc = new Doc(), d = Deck.blank(doc);
    d.attach();
    doc.edit('Table', () => { doc.addShape({ kind: 'table', x1: 100, y1: 120, x2: 380, y2: 300, table: what }); });
    return saved(d);
  };
  const S = 'ppt/slides/slide1.xml';
  const changed = (p: Record<string, Uint8Array>, f: (x: string) => string) => {
    const was = strFromU8(p[S]), now = f(was);
    expect(now).not.toBe(was);
    return readPptx(rezip({ ...p, [S]: strToU8(now) })).slides[0].contents.shapes.find((s) => s.kind === 'table')!.table!;
  };
  const rowsOf = (x: string) => [...x.matchAll(/<a:tr [\s\S]*?<\/a:tr>/g)].map((m) => m[0]);
  const rooms = (t: TableData) => t.rows.map((r) => r.map((c) => c.fig?.w ?? 0).join());

  it('when words change and a row is added in the same edit', async () => {
    const p = await made();
    const t = changed(p, (x) => { const r = rowsOf(x); return x.replace(r[2], r[2].replace('90%', '91%') + r[3].replace('75%', '60%').replace('>3<', '>2b<')); });
    expect(t.rows.map((r) => r[0].runs.map((y) => y.text).join(''))).toEqual(['Entry', '1', '2', '2b', '3']);
    expect(rooms(t)).toEqual(['0,0,0', '0,41,0', '0,42,0', '0,0,0', '0,43,0']);
  });
  it('when one row is deleted and another added, or a word is changed, the number of rows the same', async () => {
    const p = await made();
    const t = changed(p, (x) => { const r = rowsOf(x); return x.replace(r[1], '').replace(r[3], r[3] + r[3].replace('75%', '60%').replace('>3<', '>9<')); });
    expect(t.rows.map((r) => r[0].runs.map((y) => y.text).join(''))).toEqual(['Entry', '2', '3', '9']);
    expect(rooms(t)).toEqual(['0,0,0', '0,42,0', '0,43,0', '0,0,0']);
    expect(rooms(changed(p, (x) => x.replace('82%', '12%').replace('>1<', '>1a<')))).toEqual(['0,0,0', '0,41,0', '0,42,0', '0,43,0']);
  });
  it('when a yield is changed to the one in the next row, and that is all that tells the rows apart', async () => {
    const two = words.map((row) => row.slice(1)), p = await made({ cols: [120, 80], rows: table.rows.map((row) => row.slice(1)), head: 1, lines: 'grid' });
    const t = changed(p, (x) => x.replace('82%', '90%'));
    expect(t.rows.map((r) => r[1].runs.map((y) => y.text).join(''))).toEqual([two[0][1], '90%', '90%', '75%']);
    expect(rooms(t)).toEqual(['0,0', '41,0', '42,0', '43,0']);
  });
  it('when one row is deleted, another added and a cell filled in the same edit', async () => {
    const p = await made(), fill = (row: string) => row.replace(/<a:tcPr([^>]*?)\/>|<a:tcPr([^>]*)>(?=[\s\S]*?<\/a:tcPr>)/, (_, a, b) => (a !== undefined ? `<a:tcPr${a}><a:solidFill><a:srgbClr val="FFCC00"/></a:solidFill></a:tcPr>` : `<a:tcPr${b}>`)).replace(/<\/a:tcPr>/, (m, at, all) => (all.slice(0, at).includes('FFCC00') ? m : `<a:solidFill><a:srgbClr val="FFCC00"/></a:solidFill>${m}`));
    const t = changed(p, (x) => { const r = rowsOf(x); return x.replace(r[1], '').replace(r[2], fill(r[2].replace(/<a:noFill\/>(?=<\/a:tcPr>)/, ''))).replace(r[3], r[3] + r[3].replace('75%', '60%').replace('>3<', '>9<')); });
    expect(t.rows[1][0].fill?.toLowerCase()).toBe('#ffcc00');
    expect(rooms(t)).toEqual(['0,0,0', '0,42,0', '0,43,0', '0,0,0']);
  });
  it('when a column is deleted or added', async () => {
    const p = await made();
    const drop = (x: string, k: number) => rowsOf(x).reduce((y, row) => y.replace(row, row.replace([...row.matchAll(/<a:tc[ >][\s\S]*?<\/a:tc>/g)][k][0], '')), x).replace([...x.matchAll(/<a:gridCol [\s\S]*?(?:\/>|<\/a:gridCol>)/g)][k][0], '');
    expect(rooms(changed(p, (x) => drop(x, 2)))).toEqual(['0,0', '0,41', '0,42', '0,43']);
    expect(rooms(changed(p, (x) => drop(x, 0)))).toEqual(['0,0', '41,0', '42,0', '43,0']);
  });
});

describe('a layout from PowerPoint whose title runs down (Vertical Title and Text)', () => {
  // (ECMA-376 Part 1, 20.1.10.82 ST_TextVerticalType, and 19.3.1.36 ph: a placeholder takes what it doesn't say from its layout's)
  const file = async () => {
    const doc = new Doc(), d = Deck.blank(doc);
    d.attach();
    if (d.current!.layout !== 'title-content') d.setLayout('title-content');
    const c = [...doc.captions.values()].find((x) => x.ph === 'title')!;
    doc.edit('Type', () => doc.updateCaption(c.id, { runs: [{ text: 'Down the side' }] }));
    const p = foreign(await saved(d));
    const S = 'ppt/slides/slide1.xml', L = `ppt/slideLayouts/${/slideLayout\d+\.xml/.exec(strFromU8(p['ppt/slides/_rels/slide1.xml.rels']))![0]}`;
    p[L] = strToU8(strFromU8(p[L]).replace('<a:bodyPr vert="horz"', '<a:bodyPr vert="eaVert"'));
    p[S] = strToU8(strFromU8(p[S]).replace(/(Down the side)/, '$1').replace(/<a:bodyPr [^>]*>(?=<a:noAutofit\/>)/, '<a:bodyPr>'));
    return { p, L };
  };
  it('keeps the direction when saved, and its slides show the title that way', async () => {
    const { p, L } = await file();
    expect(strFromU8(p[L])).toContain('vert="eaVert"');
    const read = readPptx(rezip(p));
    expect(read.slides[0].contents.captions.find((c) => c.ph === 'title')).toMatchObject({ dir: 'vert', rot: 90 });
    const again = unzipSync(await writePptx(dataOf(read), opts));
    expect(readPptx(rezip(again)).master.layouts).toEqual(read.master.layouts);
    expect(Object.entries(again).filter(([k]) => /slideLayouts\/slideLayout\d+\.xml$/.test(k)).filter(([, v]) => strFromU8(v).includes('vert="eaVert"')).length).toBeGreaterThan(0);
    const third = readPptx(rezip(again)).slides[0].contents.captions.find((c) => c.ph === 'title');
    expect(third).toMatchObject({ dir: 'vert', rot: 90 });
  });
  const titleIn = (x: Record<string, Uint8Array>, k = 1) => /<p:sp>(?:(?!<\/p:sp>)[\s\S])*?type="title"[\s\S]*?<\/p:sp>/.exec(strFromU8(x[`ppt/slides/slide${k}.xml`]))![0];
  const open = async () => {
    const read = readPptx(rezip((await file()).p));
    const host = new Doc(), d = Deck.blank(host);
    d.size = read.size;
    d.master = read.master;
    d.attach();
    return { host, d, layout: read.slides[0].layout };
  };
  const title = (doc: Doc) => [...doc.captions.values()].find((c) => c.ph === 'title')!;

  it('a new slide with it has its title run down too, and an ordinary layout sets it across again', async () => {
    const { host, d, layout } = await open();
    const frame = d.master.layouts!.find((l) => l.id === layout)!.boxes.find((b) => b.ph === 'title')!;
    d.addSlide(layout);
    expect(title(host)).toMatchObject({ dir: 'vert', rot: 90, wrap: frame.h * d.size.h, boxH: frame.w * d.size.w });
    const made = unzipSync(await writePptx({ size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ id: i + 1, layout: s.layout, doc: d.docOf(i), notes: '' })) }, opts));
    // (it takes its layout's direction: eaVert, which sets East Asian letters upright)
    expect(titleIn(made, 2)).not.toContain(' vert=');
    expect(readPptx(rezip(made)).slides[1].contents.captions.find((c) => c.ph === 'title')).toMatchObject({ dir: 'vert', rot: 90 });
    d.setLayout('two-content');
    expect(title(host).dir).toBeUndefined();
    expect(title(host).rot).toBeUndefined();
    expect(titleIn(await saved(d), 2)).not.toMatch(/ vert="(?!horz)/);
    d.undo();
    expect(title(host)).toMatchObject({ dir: 'vert', rot: 90 });
  });
  it('Slide Master shows it so, and keeps its box and direction', async () => {
    const { d, layout } = await open(), def = d.master.layouts!.find((l) => l.id === layout)!;
    const { doc, wrote, boxOfId } = layoutPageDoc(d.master, def, d.size);
    expect(title(doc)).toMatchObject({ dir: 'vert', rot: 90 });
    const back = readLayoutPage(doc, def, d.master, wrote, d.size, boxOfId);
    expect(back.boxes.map(({ ph, x, y, w, h, vert }) => ({ ph, x, y, w, h, vert }))).toEqual(def.boxes.map(({ ph, x, y, w, h, vert }) => ({ ph, x, y, w, h, vert })));
    expect(back.boxes.find((b) => b.ph === 'title')!.vert).toBe('eaVert');
  });
  const kind = (doc: Doc, ph: string) => [...doc.captions.values()].find((c) => c.ph === ph)!;
  /** Text Direction on a placeholder, as the ribbon gives it: turned about the middle of its box. */
  const turn = (d: Deck, host: Doc, ph: 'title' | 'body', dir: 'vert' | undefined) => {
    const c = kind(host, ph), r = turnedRect(c, host.textStyles?.[ph]), at = turnAbout(c, { x: (r.x1 + r.x2) / 2, y: (r.y1 + r.y2) / 2 }, dir ? 90 : -90);
    host.edit('Text Direction', () => host.updateCaption(c.id, { ...at, rot: dir ? 90 : undefined, dir }));
    return d;
  };
  it('the layouts follow the master there and back, by Horizontal and by Undo', () => {
    for (const back of ['horizontal', 'undo']) {
      const host = new Doc(), d = Deck.blank(host);
      d.attach();
      d.openMasterView('title-content');
      const page = d.slides.findIndex((s) => s.layout === 'title-content'), master = d.slides.findIndex((s) => s.layout === MASTER_PAGE);
      const was = turnedRect(kind(d.docOf(page), 'title'), undefined);
      d.go(master);
      turn(d, host, 'title', 'vert');
      expect(kind(d.docOf(page), 'title')).toMatchObject({ dir: 'vert', rot: 90 });
      if (back === 'undo') d.undo(); else turn(d, host, 'title', undefined);
      const c = kind(d.docOf(page), 'title');
      expect([c.dir, c.rot], back).toEqual([undefined, undefined]);
      expect(turnedRect(c, undefined).x2 - turnedRect(c, undefined).x1, back).toBeCloseTo(was.x2 - was.x1, 1);
    }
  });
  it('an empty text box that ran down is across again on Title Slide', () => {
    const host = new Doc(), d = Deck.blank(host);
    d.attach();
    const layouts = deckLayouts(d.master).map((l) => (l.id === 'title-content' ? { ...l, boxes: l.boxes.map((b) => (b.ph === 'body' ? { ...b, vert: 'eaVert' } : b)) } : l));
    d.master = { ...d.master, layouts };
    d.addSlide('title-content');
    expect(kind(host, 'body')).toMatchObject({ dir: 'vert', rot: 90 });
    d.setLayout('title');
    expect(kind(host, 'subtitle')).toBeDefined();
    expect([kind(host, 'subtitle').dir, kind(host, 'subtitle').rot]).toEqual([undefined, undefined]);
    d.undo();
    expect(kind(host, 'body')).toMatchObject({ dir: 'vert', rot: 90 });
  });
  it('the Slide Master panel gives its box as it stands, and moves it so', async () => {
    const { host, d, layout } = await open(), box = d.master.layouts!.find((l) => l.id === layout)!.boxes.find((b) => b.ph === 'title')!;
    d.openMasterView(layout);
    const el = document.createElement('div'), panel = new MasterPanel(el, { deck: () => d, doc: () => host, picked: () => [title(host)], finishTyping: noop, pickPicture: async () => null });
    panel.refresh();
    const field = (name: string) => el.querySelector<HTMLInputElement>(`input[aria-label^="${name}"]`)!;
    const shown = () => ['Left', 'Top', 'Width', 'Height'].map((x) => Number(field(x).value));
    [box.x, box.y, box.w, box.h].forEach((v, k) => expect(shown()[k]).toBeCloseTo(v * 100, 0));
    field('Left').value = '20';
    field('Left').dispatchEvent(new Event('change'));
    panel.refresh();
    expect(shown()[0]).toBeCloseTo(20, 0);
    [box.y, box.w, box.h].forEach((v, k) => expect(shown()[k + 1]).toBeCloseTo(v * 100, 0));
    expect(title(host)).toMatchObject({ dir: 'vert', rot: 90 });
  });
});
