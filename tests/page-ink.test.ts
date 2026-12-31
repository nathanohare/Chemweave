// @vitest-environment jsdom
//
// Ink on a document's pages and a sheet's cells (the Draw tab): it stays where it was drawn on its
// page when the text moves, and round-trips through .docx, .odt and .xlsx.

import { describe, it, expect, vi } from 'vitest';
import { strToU8, strFromU8, unzipSync, zipSync } from 'fflate';
import { newDocument, objectOffsets, type DocText } from '../src/document/document';
import { DocLayouter, type DocLayout } from '../src/document/doc-layout';
import { addInk, inkObjectLook, inkOnPages, isInkObject, moveInk, recolorInk, removeInk, type InkObject, type WithCaret } from '../src/document/ink-objects';
import { DocFile } from '../src/document/doc-file';
import { emptyTable } from '../src/table';
import { inkClipHtml, inkFromClip } from '../src/design/ink-clip';
import { ownObject } from '../src/document/own-clip';
import { readDocx, writeDocx } from '../src/io/docx';
import { readOdt, writeOdt } from '../src/io/odt';
import { RTF_INK_NOTE, writeRtf } from '../src/io/rtf';
import { writeXlsx, readXlsx } from '../src/io/xlsx';
import { Workbook } from '../src/sheet/workbook';
import { recolorSheetInk, sheetInkLine, sheetInkLook, sheetInkOf, isSheetInk, type SheetInk } from '../src/sheet/sheet-ink';
import { PageInk, type InkPens, type PageInkHost, type PageInkTool, type PageLine } from '../src/ui/page-ink';
import { defaultInkLooks, type Stroke } from '../src/design/ink';
import * as rt from '../src/richtext';
import type { Vec } from '../src/geom';

const measure = (s: string, size: number) => s.length * size * 0.5;
const layouter = () => new DocLayouter({ measure, drawingSize: () => ({ w: 200, h: 100 }) });
const lay = (t: DocText) => layouter().layout(t);
const doc = (text: string): WithCaret => ({ t: { ...newDocument(), runs: [{ text, size: 12 }] } as DocText, anchor: 0, focus: 0 });
const LINE: Stroke = { tool: 'pen', color: '#e53935', width: 2, pts: [{ x: 200, y: 180 }, { x: 260, y: 200 }, { x: 300, y: 170 }] };
const draw = (d: WithCaret, s: Stroke = LINE, l: DocLayout = lay(d.t)) => addInk(d, l, s)!;
const inks = (t: DocText) => Object.values(t.objects).filter(isInkObject) as InkObject[];
const near = (got: { x: number; y: number }[], want: { x: number; y: number }[], tol = 0.05) => {
  expect(got.length).toBe(want.length);
  got.forEach((p, i) => { expect(Math.abs(p.x - want[i].x)).toBeLessThan(tol); expect(Math.abs(p.y - want[i].y)).toBeLessThan(tol); });
};

describe('ink on the pages of a document', () => {
  it('is where it was drawn, and stays there when text is typed above it', () => {
    const d = draw(doc('First paragraph\nSecond paragraph\nThird paragraph'));
    near(inkOnPages(d.t, lay(d.t))[0].pts, LINE.pts);
    const more = { ...d.t, runs: [{ text: 'A new line\nand another\n', size: 12 }, ...d.t.runs] } as DocText;
    near(inkOnPages(more, lay(more))[0].pts, LINE.pts);
  });

  it('keeps strokes shorter than a line of text at their own height, also when they are moved', () => {
    const at = (x: number, y: number): Vec => ({ x, y });
    // (the letter H: two short upright lines and a level one between them)
    const H = [[at(200, 180), at(200, 190)], [at(200, 185), at(206, 185)], [at(206, 180), at(206, 190)]];
    const d = addInk(doc('Text'), lay(doc('Text').t), ...H.map((pts): Stroke => ({ ...LINE, pts })))!;
    inkOnPages(d.t, lay(d.t)).forEach((l, i) => near(l.pts, H[i]));
    const moved = moveInk(d, lay(d.t), inkOnPages(d.t, lay(d.t)).map((l) => l.id), 30, 40);
    inkOnPages(moved.t, lay(moved.t)).forEach((l, i) => near(l.pts, H[i].map((p) => at(p.x + 30, p.y + 40))));
  });

  it('keeps a shape with no text at its own height, and lets one with text grow to fit it', () => {
    const height = (text: string) => {
      const t = { ...doc('Text').t, runs: [{ text: '\uFFFC', obj: 1 }], objects: { 1: { kind: 'textbox', geo: 'rect', runs: text ? [{ text, size: 12 }] : [], w: 80, h: 6, float: { wrap: 'front', x: 10, y: 10 } } } } as unknown as DocText;
      return lay(t).objects.find((o) => o.id === 1)!.h;
    };
    expect(height('')).toBe(6);
    expect(height('Words')).toBeGreaterThan(12);
  });

  it('is kept on the second page of one long paragraph', () => {
    const d = doc('word '.repeat(6000)), l = lay(d.t);
    expect(l.pages.length).toBeGreaterThan(2);
    expect(l.paraTops.length).toBe(1);
    const top = l.pages[1].top, s = { ...LINE, pts: LINE.pts.map((p) => ({ x: p.x, y: p.y + top })) };
    const got = draw(d, s, l), after = lay(got.t);
    near(inkOnPages(got.t, after)[0].pts, s.pts);
    expect(after.objects[0].page).toBe(1);
  });

  it('drawn over the edge of the page is not pushed back in', () => {
    const s = { ...LINE, pts: [{ x: -12, y: 100 }, { x: 80, y: 120 }] };
    const d = draw(doc('Text'), s);
    near(inkOnPages(d.t, lay(d.t))[0].pts, s.pts);
  });

  it('keeps the caret in its place in the text', () => {
    const d = { ...doc('First\nSecond'), anchor: 8, focus: 8 };
    const got = draw(d);
    expect(rt.plainText(got.t.runs).slice(got.focus)).toBe('cond');
    const back = removeInk(got, inkOnPages(got.t, lay(got.t)).map((i) => i.id));
    expect([rt.plainText(back.t.runs), back.anchor, inks(back.t).length]).toEqual(['First\nSecond', 8, 0]);
  });

  it('is not part of the link, the tracked change or the hidden text beside it', () => {
    const d = doc('x');
    d.t = { ...d.t, runs: [{ text: 'linked', size: 12, link: 'https://example.org' }] } as DocText;
    const got = draw(d), run = got.t.runs.find((r) => r.obj !== undefined)!;
    expect(run.link).toBeUndefined();
  });

  it('moves several lines at once, each once in the text, and across pages', () => {
    let d = doc(Array.from({ length: 120 }, (_, i) => `Line ${i}`).join('\n'));
    d = draw(draw(d), { ...LINE, tool: 'highlighter', transparency: 0.5, pts: LINE.pts.map((p) => ({ x: p.x, y: p.y + 60 })) });
    const l = lay(d.t), ids = inkOnPages(d.t, l).map((i) => i.id), down = l.pages[1].top - l.pages[0].top;
    const m = moveInk(d, l, ids, 10, down);
    const after = inkOnPages(m.t, lay(m.t));
    expect(after.map((i) => i.id).sort()).toEqual([...ids].sort());
    near(after.find((i) => i.id === ids[0])!.pts, inkOnPages(d.t, l).find((i) => i.id === ids[0])!.pts.map((p) => ({ x: p.x + 10, y: p.y + down })));
    expect(m.t.runs.filter((r) => r.obj !== undefined).length).toBe(2);
    expect(objectOffsets(m.t.runs).size).toBe(2);
    expect(lay(m.t).objects.every((o) => o.page === 1)).toBe(true);
  });

  it('takes another color, thickness and transparency without moving', () => {
    const d = draw(doc('Text')), id = inkOnPages(d.t, lay(d.t))[0].id;
    const t = recolorInk(d.t, [id], { color: '#1e5bd8', width: 8, transparency: 0.25 });
    const o = t.objects[id] as InkObject;
    expect(inkObjectLook(o).look).toEqual({ color: '#1e5bd8', width: 8, transparency: 0.25 });
    near(inkOnPages(t, lay(t))[0].pts, LINE.pts);
  });

  it('is anchored in the text beside a table, contents or references, never in their own paragraph', async () => {
    const things: Record<string, object> = { table: { kind: 'table', table: emptyTable(3, 2, 12) }, toc: { kind: 'toc', levels: 3 }, references: { kind: 'bib' } };
    for (const [kind, o] of Object.entries(things)) {
      const d = doc('');
      d.t = { ...newDocument(), runs: [{ text: 'Title\n', size: 12 }, { text: '\uFFFC', size: 12, obj: 1 }, { text: '\nAfter', size: 12 }], paras: [{}, {}, {}], objects: { 1: o } } as unknown as DocText;
      const l = lay(d.t), at = l.objects.find((p) => p.id === 1)?.y ?? l.paraTops[1].y;
      const s = { ...LINE, pts: LINE.pts.map((p) => ({ x: p.x, y: p.y - 170 + at + 1 })) };
      const got = draw(d, s, l), after = lay(got.t);
      expect(rt.plainText(got.t.runs).split('\n')[1], kind).toBe('\uFFFC');
      near(inkOnPages(got.t, after)[0].pts, s.pts);
      expect(after.paraTops.map((q) => q.y), kind).toEqual(l.paraTops.map((q) => q.y));
      const back = (await readDocx(await writeDocx(got.t, { picture: async () => ({ png: new Uint8Array(), w: 1, h: 1 }) }))).doc;
      expect(Object.values(back.objects).filter((x) => x.kind === 'table').length, kind).toBe(kind === 'table' ? 1 : 0);
      if (kind === 'table') expect(Object.values(readOdt(await writeOdt(got.t)).doc.objects).some((x) => x.kind === 'table')).toBe(true);
    }
  });

  it('stays on a page that a table fills, and in a document that is only a table', () => {
    const tall = (before: string): DocText => ({ ...newDocument(), runs: [...(before ? [{ text: before, size: 12 }] : []), { text: '\uFFFC', size: 12, obj: 1 }], paras: before ? [{}, {}] : [{}], objects: { 1: { kind: 'table', table: emptyTable(130, 2, 12) } } } as unknown as DocText);
    for (const before of ['Title\n', '']) {
      const d = { t: tall(before), anchor: 0, focus: 0 }, l = lay(d.t);
      expect(l.pages.length).toBeGreaterThan(2);
      const s = { ...LINE, pts: LINE.pts.map((p) => ({ x: p.x, y: p.y + l.pages[1].top })) };
      const got = draw(d, s, l), after = lay(got.t), i = after.objects.find((p) => p.id !== 1)!;
      near(inkOnPages(got.t, after)[0].pts, s.pts);
      expect(i.page).toBe(1);
    }
  });

  it('stays when the text round it is deleted, typed over or joined, and the arrow keys pass it', () => {
    const start = () => { const f = new DocFile(draw(doc('First\nSecond'), { ...LINE, pts: [{ x: 100, y: 95 }, { x: 140, y: 96 }] }).t); return f; };
    const plain = (f: DocFile) => rt.plainText(f.t.runs).replace(/\uFFFC/g, '');
    const at = (f: DocFile) => rt.plainText(f.t.runs).indexOf('\uFFFC');
    let f = start();
    expect(rt.plainText(f.t.runs)).toMatch(/^First\n\uFFFCSecond$/);
    f.ed.setCaret(at(f) + 1); f.ed.backspace();
    expect([plain(f), inks(f.t).length, at(f)]).toEqual(['FirstSecond', 1, 5]);
    f = start(); f.ed.setCaret(5); f.ed.deleteForward(); f.ed.deleteForward();
    expect([plain(f), at(f) >= 0]).toEqual(['Firstecond', true]);
    f = start(); f.ed.select(at(f), rt.plainText(f.t.runs).length); f.ed.type('New');
    expect([plain(f), at(f)]).toEqual(['First\nNew', 6]);
    f = start(); f.ed.setCaret(at(f) + 1); f.ed.move('left', false);
    expect(f.ed.focus).toBe(5);
    f = start(); f.ed.setCaret(at(f)); f.ed.move('right', false);
    expect(f.ed.focus).toBe(at(f) + 2);
    f = start(); f.ed.update({ ...f.t, track: true } as DocText, 'track', 0, 0);
    f.ed.select(at(f), rt.plainText(f.t.runs).length); f.ed.backspace();
    expect(f.t.runs.find((r) => r.obj !== undefined)!.rev).toBeUndefined();
  });

  it('moves a thousand lines at once quickly', () => {
    const d = doc('Text\n'.repeat(200)), l = lay(d.t);
    const all = addInk(d, l, ...Array.from({ length: 1000 }, (_, i) => ({ ...LINE, pts: [{ x: 100, y: 80 + (i % 600) }, { x: 150, y: 80 + (i % 600) }] })))!;
    const l2 = lay(all.t), ids = inkOnPages(all.t, l2).map((i) => i.id), t0 = performance.now();
    const got = moveInk(all, l2, ids, 0, 5);
    expect(performance.now() - t0).toBeLessThan(400);
    expect(inkOnPages(got.t, lay(got.t)).length).toBe(1000);
  });

  it('is copied and pasted whole', () => {
    const o = inks(draw(doc('Text'), { ...LINE, transparency: 0.5 }).t)[0];
    expect(ownObject(JSON.parse(JSON.stringify(o)))).toEqual(o);
  });
});

describe('ink on the clipboard', () => {
  it('comes back the same, and anything else in its place is refused', () => {
    expect(inkFromClip(`<html><body>${inkClipHtml([LINE])}</body></html>`)).toEqual([{ ...LINE, transparency: 0 }]);
    const made = (v: unknown) => `<span data-chemweave-ink="${encodeURIComponent(JSON.stringify(v))}"></span>`;
    const good = ['pen', '#e53935', 2, 0, [1, 2, 3, 4]];
    expect(inkFromClip(made([good]))).not.toBeNull();
    for (const bad of [null, {}, [], [null], [['brush', ...good.slice(1)]], [['pen', 'url(x)', 2, 0, [1, 2]]], [['pen', '#e53935', -1, 0, [1, 2]]], [['pen', '#e53935', 2, 3, [1, 2]]], [['pen', '#e53935', 2, 0, [1]]], [['pen', '#e53935', 2, 0, [1, 1e9]]], [['pen', '#e53935', 2, 0, ['1', 2]]]]) expect(inkFromClip(made(bad)), JSON.stringify(bad)).toBeNull();
    expect(inkFromClip('<span data-chemweave-ink="%zz">')).toBeNull();
  });

  it('a very long line is kept whole in a copy of the text', () => {
    const o = inks(draw(doc('Text'), { ...LINE, pts: Array.from({ length: 14_000 }, (_, i) => ({ x: 100 + (i % 97), y: 100 + (i % 89) })) }).t)[0];
    expect(o.geo.length).toBeGreaterThan(100_000);
    expect(ownObject(JSON.parse(JSON.stringify(o)))).toEqual(o);
  });

  it('a color that is no text is black, not a crash', () => {
    const o = inks(draw(doc('Text')).t)[0];
    expect(inkObjectLook({ ...o, fill: 5 as never }).look.color).toBe('#000000');
  });
});

describe('ink in document files', () => {
  const marked = () => draw(draw(doc('First paragraph\nSecond paragraph')), { ...LINE, tool: 'highlighter', color: '#ffeb3b', width: 12, transparency: 0.5, pts: [{ x: 100, y: 300 }, { x: 240, y: 300 }] });
  const same = (t: DocText, was: DocText) => {
    const a = inkOnPages(t, lay(t)), b = inkOnPages(was, lay(was));
    expect(a.length).toBe(2);
    // (in the order of the page: a file numbers its objects afresh)
    const by = (x: typeof a) => [...x].sort((p, q) => p.pts[0].y - q.pts[0].y);
    by(a).forEach((l, i) => near(l.pts, by(b)[i].pts, 0.1));
    expect(inks(t).map((o) => inkObjectLook(o).look).sort((p, q) => p.width - q.width)).toEqual([{ color: '#e53935', width: 2, transparency: 0 }, { color: '#ffeb3b', width: 12, transparency: 0.5 }]);
  };

  it('.docx: comes back the same, placed from the page', async () => {
    const d = marked(), bytes = await writeDocx(d.t, { picture: async () => ({ png: new Uint8Array(), w: 1, h: 1 }) });
    const xml = strFromU8(unzipSync(bytes)['word/document.xml']);
    expect(xml.match(/<wp:positionV relativeFrom="page">/g)?.length).toBe(2);
    expect(xml).toContain('cap="rnd"');
    same((await readDocx(bytes)).doc, d.t);
  });

  it('.odt: comes back the same', async () => {
    const d = marked(), warned: string[] = [];
    const bytes = await writeOdt(d.t, { warn: (w) => warned.push(w) });
    expect(warned).toEqual([]);
    const got = readOdt(bytes);
    expect(got.warnings).toEqual([]);
    same(got.doc, d.t);
  });

  it('.docx: flipped in Word, comes back flipped', async () => {
    const d = draw(doc('Text')), files = unzipSync(await writeDocx(d.t, { picture: async () => ({ png: new Uint8Array(), w: 1, h: 1 }) }));
    files['word/document.xml'] = strToU8(strFromU8(files['word/document.xml']).replace(/<a:xfrm/g, '<a:xfrm flipH="1"'));
    const t = (await readDocx(zipSync(files))).doc, got = inkOnPages(t, lay(t))[0].pts;
    near(got, LINE.pts.map((p) => ({ x: 500 - p.x, y: p.y })), 0.1);
  });

  it.each([
    ['a point that is no number', (x: string) => x.replace(/<a:pt x="\d+"/, '<a:pt x="far"')],
    ['a path of no size', (x: string) => x.replace(/<a:path w="\d+"/g, '<a:path w="0"')],
    ['no path', (x: string) => x.replace(/<a:pathLst>.*?<\/a:pathLst>/g, '<a:pathLst/>')],
    ['a color that is none', (x: string) => x.replace(/srgbClr val="[0-9A-Fa-f]{6}"/g, 'srgbClr val="red"')],
    ['a line of no color', (x: string) => x.replace(/<a:ln [^>]*cap="rnd">.*?<\/a:ln>/g, '<a:ln/>')],
  ])('.docx: a damaged line of ink (%s) is no ink, and the text is kept', async (_n, spoil) => {
    const files = unzipSync(await writeDocx(draw(doc('Text')).t, { picture: async () => ({ png: new Uint8Array(), w: 1, h: 1 }) }));
    const was = strFromU8(files['word/document.xml']);
    files['word/document.xml'] = strToU8(spoil(was));
    expect(strFromU8(files['word/document.xml'])).not.toBe(was);
    const { doc: t } = await readDocx(zipSync(files));
    expect(inks(t).length).toBe(0);
    expect(rt.plainText(t.runs)).toContain('Text');
  });

  it('.odt: is ink again when its name was taken', async () => {
    const files = unzipSync(await writeOdt(marked().t));
    files['content.xml'] = strToU8(strFromU8(files['content.xml']).replace(/draw:name="Ink (\d+)"/g, 'draw:name="Ink $1 2"'));
    expect(inks(readOdt(zipSync(files)).doc).length).toBe(2);
  });

  it.each([
    ['no points', (x: string) => x.replace(/draw:points="[^"]*"/g, 'draw:points=""')],
    ['points that are no numbers', (x: string) => x.replace(/draw:points="[^"]*"/g, 'draw:points="a,b c,d"')],
    ['a box of no size', (x: string) => x.replace(/svg:viewBox="[^"]*"/g, 'svg:viewBox="0 0 0 0"')],
  ])('.odt: a damaged line of ink (%s) is left out and said so', async (_n, spoil) => {
    const files = unzipSync(await writeOdt(marked().t));
    files['content.xml'] = strToU8(spoil(strFromU8(files['content.xml'])));
    const got = readOdt(zipSync(files));
    expect(inks(got.doc).length).toBe(0);
    expect(got.warnings.length).toBe(1);
  });

  it('.rtf: is left out and said so', async () => {
    const warned: string[] = [];
    const bytes = await writeRtf(marked().t, { warn: (w) => warned.push(w) });
    expect([...new Set(warned)]).toEqual([RTF_INK_NOTE]);
    expect(strFromU8(bytes)).not.toContain('\\shp');
  });
});

describe('ink on a sheet', () => {
  const at = (x: number, y: number) => ({ row: Math.floor(y / 20), col: Math.floor(x / 64), dx: x % 64, dy: y % 20 }) as SheetInk['at'];

  it('goes by the cell under it and comes back from .xlsx the same', async () => {
    const book = new Workbook(), o = sheetInkOf({ ...LINE, transparency: 0.5 }, at)!;
    book.sheets[0].objects = [o];
    const got = (await readXlsx(await writeXlsx(book, {} as never))).book.sheets[0].objects!;
    expect(got.length).toBe(1);
    expect(isSheetInk(got[0])).toBe(true);
    const g = got[0] as SheetInk;
    expect([g.at.row, g.at.col, g.placement]).toEqual([o.at.row, o.at.col, 'oneCell']);
    expect(sheetInkLook(g).look).toEqual({ color: '#e53935', width: 2, transparency: 0.5 });
    near(sheetInkLine(g).pts, sheetInkLine(o).pts, 0.1);
  });

  it('takes another thickness without moving', () => {
    const o = sheetInkOf(LINE, () => ({ row: 5, col: 2, dx: 30, dy: 12 }) as SheetInk['at'])!, w = recolorSheetInk(o, { width: 6 }, (dx, dy) => ({ ...o.at, dx: o.at.dx + dx, dy: o.at.dy + dy }));
    const abs = (q: SheetInk) => sheetInkLine(q).pts.map((p) => ({ x: p.x + q.at.dx * 0.75, y: p.y + q.at.dy * 0.75 }));
    near(abs(w), abs(o));
  });
});

describe('the pen, eraser and lasso on a page', () => {
  const setup = (tool: PageInkTool | null, always = false) => {
    const root = document.createElement('div'), el = document.createElement('div');
    root.append(el);
    document.body.append(root);
    Object.defineProperties(el, { clientWidth: { value: 500 }, clientHeight: { value: 500 } });
    el.scrollBy = vi.fn() as never;
    const lines: PageLine[] = [{ id: 1, width: 2, pts: [{ x: 10, y: 10 }, { x: 60, y: 10 }] }, { id: 2, width: 2, pts: [{ x: 10, y: 200 }, { x: 60, y: 200 }] }];
    const host = {
      el, ready: () => true, begin: vi.fn(), on: () => true, toPage: (x: number, y: number) => ({ x, y }), toClient: (p: object) => p, scale: () => 1,
      lines: () => lines, page: (): unknown => el, waiting: () => false, add: vi.fn((s: Stroke[]) => s.map((_, i) => 100 + i)), remove: vi.fn(), move: vi.fn(), recolor: vi.fn(), lookOf: (id: number) => ({ pen: 'pen' as const, look: { color: '#e53935', width: id * 2, transparency: 0 } }), preview: vi.fn(), zoom: vi.fn(),
    };
    const pens = { tool: () => tool, always: () => (always ? 'pen' : null), look: (p: 'pen' | 'highlighter') => defaultInkLooks()[p], stop: vi.fn(), changed: vi.fn() };
    const ink = new PageInk(host as unknown as PageInkHost, pens as unknown as InkPens);
    const send = (type: string, x: number, y: number, o: Record<string, unknown> = {}) => {
      const e = Object.assign(new MouseEvent(type, { clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, cancelable: true }), { pointerId: 1, pointerType: 'mouse', ...o });
      el.dispatchEvent(e);
      return e.defaultPrevented;
    };
    const drag = (pts: [number, number][], o?: Record<string, unknown>) => { send('pointerdown', ...pts[0], o); for (const p of pts.slice(1)) send('pointermove', ...p, o); send('pointerup', ...pts[pts.length - 1], o); };
    return { host, pens, ink, send, drag, el };
  };

  it('has a menu of its own for a right-click on the ink selected, and leaves any other to the page', () => {
    const { ink, pens, send, host } = setup('lasso'), menu = vi.fn();
    Object.assign(pens, { menu });
    expect(send('contextmenu', 30, 10)).toBe(false);
    ink.selected.add(1);
    expect([send('contextmenu', 30, 200), send('contextmenu', 30, 10)]).toEqual([false, true]);
    expect(menu.mock.calls).toEqual([[30, 10]]);
    // (the pane clicked is the one worked in before the menu shows)
    expect(host.begin.mock.calls.length).toBe(1);
    expect(host.begin.mock.invocationCallOrder[0]).toBeLessThan(menu.mock.invocationCallOrder[0]);
  });

  it('draws one line for each stroke', () => {
    const { host, drag } = setup('pen');
    drag([[10, 10], [40, 30], [80, 10]]);
    expect(host.add).toHaveBeenCalledTimes(1);
    expect(host.add.mock.calls[0][0]).toMatchObject([{ tool: 'pen', pts: [{ x: 10, y: 10 }, { x: 40, y: 30 }, { x: 80, y: 10 }] }]);
  });

  it('leaves the page alone with no pen picked, and a stylus draws with Pen Always Draws Ink', () => {
    const off = setup(null);
    expect(off.send('pointerdown', 10, 10)).toBe(false);
    const on = setup(null, true);
    expect(on.send('pointerdown', 10, 10)).toBe(false);
    on.drag([[10, 10], [40, 30]], { pointerType: 'pen' });
    expect(on.host.add).toHaveBeenCalledTimes(1);
  });

  it('erases every line passed over as one step', () => {
    const { host, drag } = setup('eraser');
    drag([[30, 0], [30, 210]]);
    expect(host.remove.mock.calls).toEqual([[[1, 2]]]);
  });

  it('selects with the lasso, moves, nudges and deletes', () => {
    const { host, ink, drag, el } = setup('lasso');
    drag([[0, 0], [100, 0], [100, 30], [0, 30]]);
    expect([...ink.selected]).toEqual([1]);
    drag([[30, 10], [50, 40]]);
    expect(host.move).toHaveBeenCalledWith([1], 20, 30);
    const key = (k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    key('ArrowRight');
    expect(host.move).toHaveBeenLastCalledWith([1], 0.75, 0);
    key('Delete');
    expect(host.remove).toHaveBeenCalledWith([1]);
  });

  it('ignores the hand resting beside a stylus', () => {
    const { host, send } = setup('pen');
    send('pointerdown', 10, 10, { pointerType: 'pen' });
    send('pointerdown', 200, 300, { pointerType: 'touch', pointerId: 7 });
    send('pointermove', 210, 330, { pointerType: 'touch', pointerId: 7 });
    send('pointermove', 60, 40, { pointerType: 'pen' });
    send('pointerup', 60, 40, { pointerType: 'pen' });
    expect(host.add.mock.calls[0][0][0].pts).toEqual([{ x: 10, y: 10 }, { x: 60, y: 40 }]);
  });

  it('goes to where the pen was let go, and keeps a line whose end was never told', () => {
    const { host, send } = setup('pen');
    send('pointerdown', 10, 10); send('pointermove', 40, 10); send('pointerup', 60, 30);
    expect(host.add.mock.calls[0][0][0].pts).toEqual([{ x: 10, y: 10 }, { x: 40, y: 10 }, { x: 60, y: 30 }]);
    send('pointerdown', 10, 90); send('pointermove', 40, 90);
    send('pointerdown', 10, 150); send('pointermove', 40, 150); send('pointerup', 40, 150);
    expect(host.add.mock.calls.slice(1).map((c) => c[0][0].pts[0].y)).toEqual([90, 150]);
  });

  it('drops the line a hand began just before the stylus came down', () => {
    const { host, send, pens } = setup('pen');
    send('pointerdown', 200, 300, { pointerType: 'touch', pointerId: 7 });
    send('pointermove', 210, 330, { pointerType: 'touch', pointerId: 7 });
    send('pointerdown', 10, 10, { pointerType: 'pen' });
    send('pointermove', 60, 40, { pointerType: 'pen' });
    send('pointerup', 60, 40, { pointerType: 'pen' });
    expect(host.add.mock.calls.map((c) => c[0][0].pts[0])).toEqual([{ x: 10, y: 10 }]);
    expect((pens as { penSeen?: boolean }).penSeen).toBe(true);
  });

  it('leaves a click to Format Painter while its brush is held', () => {
    const { host, send } = setup('pen');
    host.waiting = () => true;
    expect(send('pointerdown', 10, 10)).toBe(false);
    host.waiting = () => false;
    expect(send('pointerdown', 10, 10)).toBe(true);
  });

  it('keeps nothing selected on another sheet', () => {
    const { host, ink, drag, el } = setup('lasso');
    drag([[0, 0], [100, 0], [100, 30], [0, 30]]);
    host.page = () => 'another';
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }));
    expect(ink.set({ color: '#000000' })).toBe(false);
    expect([host.remove.mock.calls.length, host.recolor.mock.calls.length, ink.selected.size]).toEqual([0, 0, 0]);
  });

  const clipboard = (type: string, html = '') => {
    const held: Record<string, string> = { 'text/html': html };
    return Object.assign(new Event(type, { bubbles: true, cancelable: true }), { clipboardData: { setData: (t: string, v: string) => { held[t] = v; }, getData: (t: string) => held[t] ?? '' } }) as unknown as ClipboardEvent;
  };

  it('copies, cuts and pastes the ink selected with the lasso', () => {
    const { host, ink, drag, el } = setup('lasso');
    const none = clipboard('copy');
    el.dispatchEvent(none);
    expect(none.defaultPrevented).toBe(false);
    drag([[0, 0], [100, 0], [100, 30], [0, 30]]);
    const copy = clipboard('copy');
    el.dispatchEvent(copy);
    expect(copy.defaultPrevented).toBe(true);
    expect(ink.paste(clipboard('paste', copy.clipboardData!.getData('text/html')))).toBe(true);
    expect(host.add).toHaveBeenLastCalledWith([{ tool: 'pen', color: '#e53935', width: 2, transparency: 0, pts: [{ x: 22, y: 22 }, { x: 72, y: 22 }] }], true);
    expect([...ink.selected]).toEqual([100]);
    drag([[0, 190], [100, 190], [100, 230], [0, 230]]);
    const cut = clipboard('cut');
    el.dispatchEvent(cut);
    expect(host.remove).toHaveBeenCalledWith([2]);
    expect(ink.paste(cut)).toBe(true);
    expect(host.add.mock.lastCall![0][0].pts).toEqual([{ x: 10, y: 200 }, { x: 60, y: 200 }]);
    expect(ink.paste(clipboard('paste', '<p>text</p>'))).toBe(false);
  });

  it('leaves ink that is more than a paste takes where it is, and says so', () => {
    const { host, pens, drag, el } = setup('lasso');
    const say = ((pens as { say?: (t: string) => void }).say = vi.fn());
    const pts = Array.from({ length: 200_001 }, (_, i) => ({ x: 10 + (i % 50), y: 10 }));
    host.lines = () => [{ id: 1, pts, width: 2 }];
    drag([[0, 0], [100, 0], [100, 30], [0, 30]]);
    const cut = clipboard('cut');
    el.dispatchEvent(cut);
    expect([host.remove.mock.calls.length, cut.defaultPrevented, cut.clipboardData!.getData('text/html')]).toEqual([0, true, '']);
    expect(say).toHaveBeenLastCalledWith('The ink was not copied or cut: it has more than 200,000 points. Select less of it.');
    // (nor ink a paste can't read, from a damaged file)
    host.lines = () => [{ id: 1, pts: [{ x: 10, y: 10 }, { x: NaN, y: 10 }], width: 2 }];
    el.dispatchEvent(clipboard('cut'));
    expect(host.remove).not.toHaveBeenCalled();
    expect(say).toHaveBeenLastCalledWith(expect.stringMatching(/can’t be read/));
  });

  it('copies and pastes from a menu, and cuts only what the clipboard took', async () => {
    const { host, ink, pens, drag } = setup('lasso');
    let held = '';
    const p = Object.assign(pens, { write: async (h: string) => { held = h; }, read: async () => held });
    drag([[0, 0], [100, 0], [100, 30], [0, 30]]);
    p.write = async () => { throw new Error('refused'); };
    expect(ink.copy(null, true)).toBe(true);
    await Promise.resolve(); await Promise.resolve();
    expect(host.remove).not.toHaveBeenCalled();
    p.write = async (h: string) => { held = h; };
    ink.copy(null, false);
    expect(await ink.paste(null)).toBe(true);
    expect(host.add).toHaveBeenCalledTimes(1);
    held = '<b>copied since</b>';
    expect(await ink.paste(null)).toBe(false);
  });
});
