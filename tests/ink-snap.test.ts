// @vitest-environment jsdom
// The Highlighter's Snap to Text: a stroke over text, a cell, atoms or bonds colors those, as
// selecting and highlighting them would, and a stroke over anything else is a line of ink.
import { docMode } from './doc-mode-harness';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { alongStroke, structureUnder, textUnder } from '../src/design/ink-snap';
import { isInk } from '../src/design/ink';
import { newDocument, type DocText } from '../src/document/document';
import { boxTextTop, DocLayouter } from '../src/document/doc-layout';
import { highlightUnder } from '../src/document/ink-highlight';
import { parseRev } from '../src/document/revisions';
import { readDocx, writeDocx } from '../src/io/docx';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { emptyTable, setPart } from '../src/table';
import { applyStyle, applyStyles } from '../src/richtext';
import { layoutText, offsetInLine } from '../src/text/layout';
import { inkOptions } from '../src/ui/draw-tab';
import { defaultInkLooks } from '../src/design/ink';
import { parseSettings } from '../src/settings';
import { DEFAULT_COL_W, DEFAULT_ROW_H } from '../src/sheet/layout';
import { Workbook } from '../src/sheet/workbook';
import { SheetView, type SheetViewHost } from '../src/ui/sheet-view';
import { tableHtml } from '../src/io/table-clip';
import { defaultMaster } from '../src/deck/deck';
import { readPptx } from '../src/io/pptx-read';
import { writePptx } from '../src/io/pptx-write';
import { rig, stubBrowser } from './review-batch12-harness';
import type { PageInkHost } from '../src/ui/page-ink';
import type { TextRun, Shape } from '../src/model';
import type { Vec } from '../src/geom';

class FakePath { moveTo() {} lineTo() {} arc() {} closePath() {} addPath() {} rect() {} ellipse() {} bezierCurveTo() {} quadraticCurveTo() {} }
beforeAll(() => { vi.stubGlobal('Path2D', FakePath); });
afterEach(() => { vi.restoreAllMocks(); });

const YELLOW = '#ffeb3b', LOOK = defaultInkLooks().highlighter;
const measure = (s: string, size: number) => s.length * size * 0.5;
const lit = (runs: TextRun[]) => runs.filter((r) => r.highlight).map((r) => `${r.text}:${r.highlight}`);
const line = (x1: number, y1: number, x2: number, y2: number): Vec[] => alongStroke([{ x: x1, y: y1 }, { x: x2, y: y2 }]);

describe('the text under a stroke', () => {
  // (a letter is 5 wide: 10 points, half its size)
  const lay = layoutText({ runs: [{ text: 'The first line\nand the second\nthen a third' }], paras: [], justify: 'left' } as never, 10, measure);
  const text = 'The first line\nand the second\nthen a third';
  const at = (i: number) => lay.lines[i].y - 3;
  const got = (pts: Vec[]) => { const t = textUnder(lay, alongStroke(pts)); return t && t.spans.map(([a, b]) => text.slice(a, b)).join(' | '); };

  it('is from one end of the stroke to the other, however the hand shook or went back', () => {
    expect(got([{ x: 20, y: at(0) }, { x: 45, y: at(0) }])).toBe('first');
    expect(got([{ x: 45, y: at(0) }, { x: 20, y: at(0) }])).toBe('first');
    expect(got([{ x: 20, y: at(0) }, { x: 45, y: at(0) + 2 }, { x: 30, y: at(0) - 2 }, { x: 40, y: at(0) }])).toBe('first');
    // (a little of the line below, on the way)
    expect(got([{ x: 20, y: at(0) }, { x: 33, y: at(0) }, { x: 34, y: at(1) - 3 }, { x: 35, y: at(0) }, { x: 45, y: at(0) }])).toBe('first');
  });

  it('is all of it from where the stroke began to where it ended, over several lines', () => {
    expect(got([{ x: 20, y: at(0) }, { x: 65, y: at(0) }, { x: 10, y: at(1) }, { x: 35, y: at(1) }])).toBe('first line\nand the');
  });

  it('is none for a stroke mostly beside it, a dot, or an empty text', () => {
    expect(got([{ x: 60, y: at(0) }, { x: 200, y: at(0) }])).toBeNull();
    expect(got([{ x: 20, y: at(2) + 40 }, { x: 60, y: at(2) + 40 }])).toBeNull();
    expect(got([{ x: 20, y: at(0) }])).toBeNull();
    expect(textUnder(layoutText({ runs: [], paras: [], justify: 'left' } as never, 10, measure), line(0, 0, 50, 0))).toBeNull();
  });

  it('is found quickly under a stroke of very many points, or one that says no place', () => {
    const t0 = performance.now();
    expect(alongStroke(Array.from({ length: 100_000 }, (_, i) => ({ x: i, y: (i % 7) * 100 }))).length).toBeLessThan(2100);
    expect(alongStroke([{ x: 0, y: 0 }, { x: NaN, y: 5 }]).length).toBe(1);
    expect(alongStroke([]).length).toBe(0);
    expect(performance.now() - t0).toBeLessThan(500);
  });
});

function drawing() {
  document.body.innerHTML = '';
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  overlay.setPointerCapture = () => {};
  const doc = new Doc(), ed = new Editor(doc, new Renderer(scene, overlay), host);
  Object.assign(ed.r.view, { ox: 0, oy: 0, scale: 1 });
  const fire = (type: string, p: Vec, buttons: number) => overlay.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: p.x, clientY: p.y, button: 0, buttons, bubbles: true, cancelable: true }), { pointerId: 1, pointerType: 'mouse' }));
  const stroke = (pts: Vec[]) => { fire('pointerdown', pts[0], 1); for (const p of pts.slice(1)) fire('pointermove', p, 1); fire('pointerup', pts[pts.length - 1], 0); };
  ed.setTool('ink-highlighter');
  ed.inkSnap = true;
  return { doc, ed, stroke, ink: () => [...doc.shapes.values()].filter(isInk) };
}

describe('Snap to Text on a drawing', () => {
  const made = <T>(d: ReturnType<typeof drawing>, f: () => T): T => { let out: T; d.doc.edit('Setup', () => { out = f(); }); return out!; };
  const words = (d: ReturnType<typeof drawing>, text: string, rot?: number) => {
    const c = made(d, () => d.doc.addCaption({ x: 100, y: 100, runs: [{ text }], ...(rot ? { rot } : {}) } as never)), l = d.ed.r.captionLayout(d.doc.captions.get(c.id)!).lines[0];
    return { c, y: 100 + l.y - 3, x: 100 + l.x, /* as wide as Reflux */ w: (l.width * 6) / 14 };
  };

  it('highlights the words of a text box in one step, and only while it is on', () => {
    const d = drawing(), t = words(d, 'Reflux for 2 h');
    d.stroke([{ x: t.x, y: t.y }, { x: t.x + t.w, y: t.y }]);
    expect(lit(d.doc.captions.get(t.c.id)!.runs)).toEqual([`Reflux:${YELLOW}`]);
    expect(d.ink()).toHaveLength(0);
    d.doc.undo();
    expect(lit(d.doc.captions.get(t.c.id)!.runs)).toEqual([]);
    d.ed.inkSnap = false;
    d.stroke([{ x: t.x, y: t.y }, { x: t.x + t.w, y: t.y }]);
    expect([lit(d.doc.captions.get(t.c.id)!.runs).length, d.ink().length]).toEqual([0, 1]);
  });

  it('follows a turned text box, and leaves a hidden one', () => {
    const d = drawing(), t = words(d, 'Reflux for 2 h', 90);
    // (turned a quarter round its corner: along the text is down)
    d.stroke([{ x: 100 - (t.y - 100), y: t.x }, { x: 100 - (t.y - 100), y: t.x + t.w }]);
    expect(lit(d.doc.captions.get(t.c.id)!.runs)).toEqual([`Reflux:${YELLOW}`]);
    d.doc.undo();
    made(d, () => d.doc.updateCaption(t.c.id, { hidden: true }));
    d.stroke([{ x: 100 - (t.y - 100), y: t.x }, { x: 100 - (t.y - 100), y: t.x + t.w }]);
    expect([lit(d.doc.captions.get(t.c.id)!.runs).length, d.ink().length]).toEqual([0, 1]);
  });

  it('highlights the words in a shape, turned over or not', () => {
    for (const flipV of [undefined, true]) {
      const d = drawing();
      const s = made(d, () => d.doc.addShape({ kind: 'geo', geo: 'rect', x1: 100, y1: 100, x2: 300, y2: 160, text: { runs: [{ text: 'Workup' }] }, ...(flipV ? { flipV } : {}) } as never) as Shape);
      const g = d.ed.r.geoText(s)!, l = g.lay.lines[0], y = flipV ? 260 - (g.y + l.y - 3) : g.y + l.y - 3;
      d.stroke([{ x: g.x + l.x, y }, { x: g.x + l.x + l.width, y }]);
      expect([lit(d.doc.shapes.get(s.id)!.text!.runs), d.ink().length]).toEqual([[`Workup:${YELLOW}`], 0]);
      d.doc.undo();
      expect(lit(d.doc.shapes.get(s.id)!.text!.runs)).toEqual([]);
    }
  });

  it('highlights every text box along it, but not one above that it only brushed', () => {
    const d = drawing(), t = words(d, 'One');
    const w = t.w * 14 / 6, more = [w + 6, 2 * w + 12].map((dx) => made(d, () => d.doc.addCaption({ x: 100 + dx, y: 100, runs: [{ text: 'One' }] } as never)).id);
    const above = made(d, () => d.doc.addCaption({ x: 100 + w, y: 86, runs: [{ text: 'One' }] } as never)).id;
    const end = 100 + 3 * w + 12;
    d.stroke([{ x: 100, y: t.y }, { x: 100 + w + 1, y: t.y }, { x: 100 + w + 2, y: 84 }, { x: 100 + w + 3, y: t.y }, { x: end, y: t.y }]);
    expect([t.c.id, ...more, above].map((id) => lit(d.doc.captions.get(id)!.runs).length)).toEqual([1, 1, 1, 0]);
    d.doc.undo();
    expect([t.c.id, ...more].map((id) => lit(d.doc.captions.get(id)!.runs).length)).toEqual([0, 0, 0]);
  });

  it('colors the text in front, where a text box lies over a table', () => {
    const d = drawing(), table = setPart(emptyTable(1, 1, 200), { r: 0, c: 0 }, { runs: [{ text: 'Underneath' }] });
    const s = made(d, () => d.doc.addShape({ kind: 'table', x1: 90, y1: 85, x2: 290, y2: 115, table } as never) as Shape), t = words(d, 'Reflux for 2 h');
    d.stroke([{ x: t.x, y: t.y }, { x: t.x + t.w, y: t.y }]);
    expect([lit(d.doc.captions.get(t.c.id)!.runs), lit(d.doc.shapes.get(s.id)!.table!.rows[0][0].runs)]).toEqual([[`Reflux:${YELLOW}`], []]);
  });

  it('is saved with the text and the structure', () => {
    const d = drawing(), t = words(d, 'Reflux for 2 h');
    const id = made(d, () => d.doc.addAtom(100, 300).id), to = made(d, () => d.doc.addAtom(130, 300).id);
    made(d, () => d.doc.addBond(id, to));
    d.stroke([{ x: t.x, y: t.y }, { x: t.x + t.w, y: t.y }]);
    d.stroke([{ x: 100, y: 300 }, { x: 130, y: 300 }]);
    const back = readCdxml(writeCdxml(d.doc)).doc;
    expect(lit([...back.captions.values()][0].runs)).toEqual([`Reflux:${YELLOW}`]);
    expect([[...back.atoms.values()].map((a) => a.highlight), [...back.bonds.values()].map((b) => b.highlight)]).toEqual([[YELLOW, YELLOW], [YELLOW]]);
  });

  it('is quick for a long scribble over a very large drawing', () => {
    const doc = new Doc();
    doc.edit('Setup', () => { for (let i = 0; i < 4000; i++) doc.addAtom((i % 80) * 14, Math.floor(i / 80) * 14); });
    const pts: Vec[] = Array.from({ length: 100 }, (_, k) => ({ x: k % 2 ? 1106 : 0, y: k * 7 }));
    const t0 = performance.now(), got = structureUnder(doc, alongStroke(pts), 12, 14.4, () => true)!;
    expect(got.atoms.length).toBeGreaterThan(3000);
    expect(performance.now() - t0).toBeLessThan(1500);
  });

  it('leaves structures alone while they are locked, and a dot is a dot', () => {
    const d = drawing();
    const ids = [0, 1].map((k) => made(d, () => d.doc.addAtom(100 + k * 30, 300).id));
    d.stroke([{ x: 100, y: 300 }]);
    d.ed.structuresLocked = true;
    d.stroke([{ x: 100, y: 300 }, { x: 130, y: 300 }]);
    expect(ids.map((i) => d.doc.atoms.get(i)!.highlight)).toEqual([undefined, undefined]);
  });

  it('keeps a table\'s highlights in the file, in its cells, joined cells, title and notes, unless the text was changed there', () => {
    const doc = new Doc(), hl = (text: string): TextRun[] => [{ text: 'Not ' }, { text, highlight: YELLOW }, { text: ' this' }];
    let table = emptyTable(2, 2, 60);
    table = setPart(setPart(setPart(table, { r: 1, c: 0 }, { runs: hl('H2O') }), { r: 0, c: 0 }, { runs: hl('Joined') }), { r: 1, c: 1 }, { runs: [{ text: 'Plain' }] });
    table = { ...table, title: hl('Title'), notes: hl('Notes') };
    table.rows[0][0] = { ...table.rows[0][0], span: 2 };
    doc.edit('t', () => doc.addShape({ kind: 'table', x1: 100, y1: 100, x2: 220, y2: 160, table } as never));
    const shown = (xml: string) => { const t = [...readCdxml(xml).doc.shapes.values()].find((s) => s.table)!.table!; return [t.title!, t.notes!, ...t.rows.flat().map((c) => c.runs)].map(lit); };
    const xml = writeCdxml(doc);
    expect(shown(xml)).toEqual([[`Title:${YELLOW}`], [`Notes:${YELLOW}`], [`Joined:${YELLOW}`], [], [`H2O:${YELLOW}`], []]);
    // (saved again over the file it was opened from, with one more)
    const again = readCdxml(xml).doc, s = [...again.shapes.values()].find((x) => x.table)!;
    again.edit('h', () => again.updateShape(s.id, { table: setPart(s.table!, { r: 1, c: 1 }, { runs: [{ text: 'Plain', highlight: YELLOW }] }) }));
    expect(shown(writeCdxml(again))[5]).toEqual([`Plain:${YELLOW}`]);
    expect(shown(xml.replace(/Joined/g, 'Edited'))[2]).toEqual([]);
  });

  it('keeps a table\'s highlights in a slide, a drawing copied and the table copied as text for other programs', async () => {
    const table = setPart(emptyTable(1, 2, 80), { r: 0, c: 0 }, { runs: [{ text: 'Not ' }, { text: 'H2O', highlight: YELLOW }] });
    expect(tableHtml(table)).toMatch(/background(-color)?:\s*#ffeb3b/i);
    const slide = new Doc();
    slide.edit('t', () => slide.addShape({ kind: 'table', x1: 100, y1: 100, x2: 260, y2: 130, table } as never));
    const back = readPptx(await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc: slide, notes: '' }] }, { async picture() { return null; }, async svgToPng() { return null; } } as never));
    expect(back.slides[0].contents.shapes.flatMap((x) => (x.table ? x.table.rows.flat().map((c) => lit(c.runs)) : []))).toEqual([[`H2O:${YELLOW}`], []]);
  }, 30_000);

  it('colors a slide\'s citation or field whole, so that its number never shows twice', () => {
    const runs: TextRun[] = [{ text: 'See ' }, { text: '[12]', cite: 'r1' }, { text: ' and slide ' }, { text: '10', field: 'slidenum' }];
    const pieces = (got: TextRun[]) => got.map((r) => `${r.text}${r.highlight ? '*' : ''}`);
    expect(pieces(applyStyle(runs, 2, 6, { highlight: YELLOW }))).toEqual(['Se', 'e *', '[12]*', ' and slide ', '10']);
    expect(pieces(applyStyles(runs, [{ start: 6, end: 7, patch: { highlight: YELLOW } }, { start: 20, end: 21, patch: { highlight: YELLOW } }]))).toEqual(['See ', '[12]*', ' and slide ', '10*']);
  });

  it('highlights a row of a table, cell by cell, in one step', () => {
    const d = drawing();
    let table = emptyTable(2, 3, 60);
    for (const c of [0, 1, 2]) table = setPart(table, { r: 1, c }, { runs: [{ text: `Cell ${c}` }] });
    const s = made(d, () => d.doc.addShape({ kind: 'table', x1: 100, y1: 100, x2: 300, y2: 200, table } as never) as Shape);
    const lay = d.ed.r.tableLayout(table), cell = lay.cells[1][0]!, y = 100 + cell.y + cell.lay.lines[0].y - 3;
    d.stroke([{ x: 102, y }, { x: 100 + lay.width - 2, y }]);
    const rows = d.doc.shapes.get(s.id)!.table!.rows;
    expect(rows[1].map((c) => lit(c.runs))).toEqual([[`Cell 0:${YELLOW}`], [`Cell 1:${YELLOW}`], [`Cell 2:${YELLOW}`]]);
    d.doc.undo();
    expect(d.doc.shapes.get(s.id)!.table!.rows[1].flatMap((c) => lit(c.runs))).toEqual([]);
  });

  it('highlights the atoms and bonds it follows, not those it only crosses', () => {
    const d = drawing();
    const ids = [0, 1, 2, 3].map((k) => made(d, () => d.doc.addAtom(100 + k * 30, 300).id));
    const bonds = [0, 1, 2].map((k) => made(d, () => d.doc.addBond(ids[k], ids[k + 1])!.id));
    d.stroke([{ x: 100, y: 301 }, { x: 130, y: 299 }, { x: 160, y: 300 }]);
    expect(ids.map((i) => d.doc.atoms.get(i)!.highlight)).toEqual([YELLOW, YELLOW, YELLOW, undefined]);
    expect(bonds.map((i) => d.doc.bonds.get(i)!.highlight)).toEqual([YELLOW, YELLOW, undefined]);
    expect(d.ink()).toHaveLength(0);
    d.doc.undo();
    expect(d.doc.atoms.get(ids[0])!.highlight).toBeUndefined();
    d.stroke([{ x: 115, y: 200 }, { x: 115, y: 400 }]);
    expect([d.ink().length, [...d.doc.bonds.values()].some((b) => b.highlight)]).toEqual([1, false]);
    expect(structureUnder(d.doc, line(100, 300, 190, 300), 4, 30, () => false)).toBeNull();
  });

  it('leaves what a picture or a filled shape hides, and still colors it under a see-through one', () => {
    for (const [cover, colored] of [[{ kind: 'geo', geo: 'rect', filled: true, fillColor: '#ffffff' }, false], [{ kind: 'geo', geo: 'rect', filled: true, fillColor: '#ffffff', transparency: 0.5 }, true], [{ kind: 'geo', geo: 'rect' }, true]] as const) {
      const d = drawing(), t = words(d, 'Reflux for 2 h');
      const [a, b] = made(d, () => { const p = d.doc.addAtom(100, 300), q = d.doc.addAtom(130, 300); d.doc.addBond(p.id, q.id); return [p.id, q.id]; });
      made(d, () => d.doc.addShape({ x1: 50, y1: 50, x2: 400, y2: 400, stack: 9e5, ...cover } as never));
      d.stroke([{ x: t.x, y: t.y }, { x: t.x + t.w, y: t.y }]);
      d.stroke([{ x: 100, y: 300 }, { x: 130, y: 300 }]);
      const got = [lit(d.doc.captions.get(t.c.id)!.runs).length > 0, !!d.doc.atoms.get(a)!.highlight, !!d.doc.atoms.get(b)!.highlight];
      expect([got, d.ink().length]).toEqual([[colored, colored, colored], colored ? 0 : 2]);
    }
  });

  it('never splits an emoji or a math letter in two', () => {
    const text = 'a\u{1D400}\u{1F600}b', l = layoutText({ runs: [{ text }], paras: [], justify: 'left' } as never, 10, measure);
    for (let x = 0; x <= 30; x++) for (const n of [offsetInLine(l, 0, x), textUnder(l, line(0, l.lines[0].y - 3, x + 1, l.lines[0].y - 3))?.spans[0][1] ?? 0]) expect([2, 4]).not.toContain(n);
  });

  it('is on a bond only along it, at the usual sizes, and on a long label all the way', () => {
    const d = drawing(), L = 14.4;
    const [a, b] = made(d, () => [d.doc.addAtom(100, 300), d.doc.addAtom(100 + L, 300)]);
    made(d, () => d.doc.addBond(a.id, b.id));
    expect(structureUnder(d.doc, line(100 + L / 2, 293, 100 + L / 2, 307), 12, L, () => true)).toBeNull();
    expect(structureUnder(d.doc, line(100, 301, 100 + L, 299), 12, L, () => true)).toEqual({ atoms: [a.id, b.id], bonds: [[...d.doc.bonds.keys()][0]] });
    made(d, () => d.doc.updateAtom(b.id, { label: 'OCH2CH2CH3' }));
    const box = { x1: 110, y1: 295, x2: 170, y2: 305 };
    expect(structureUnder(d.doc, line(130, 300, 168, 300), 12, L, () => true, (x) => (x.id === b.id ? [box] : []))).toEqual({ atoms: [b.id], bonds: [] });
  });

  it('is only the Highlighter\'s: the Pen draws over text', () => {
    const d = drawing(), t = words(d, 'Reflux for 2 h');
    d.ed.setTool('ink-pen');
    d.stroke([{ x: t.x, y: t.y }, { x: t.x + t.w, y: t.y }]);
    expect(d.ink()).toHaveLength(1);
  });
});

describe('Snap to Text in a document', () => {
  const layouter = () => new DocLayouter({ measure, drawingSize: () => ({ w: 200, h: 100 }) });
  const doc = (runs: TextRun[], objects: Record<number, unknown> = {}) => ({ ...newDocument(), runs, objects }) as unknown as DocText;

  it('highlights the text, which keeps it wherever it moves, and in a Word file', async () => {
    const t = doc([{ text: 'Stir the mixture\nand filter it', size: 12 }]), lay = layouter().layout(t), l = lay.text.lines[0];
    const got = highlightUnder(t, lay, line(l.x + 5 * 6, l.y - 3, l.x + 8 * 6, l.y - 3), YELLOW, null)!;
    expect(lit(got.runs)).toEqual([`the:${YELLOW}`]);
    expect(Object.keys(got.objects)).toEqual([]);
    const back = (await readDocx(await writeDocx(got, { picture: async () => ({ png: new Uint8Array(), w: 1, h: 1 }) }))).doc;
    expect(lit(back.runs)).toEqual([`the:${YELLOW}`]);
    expect(highlightUnder(t, lay, line(l.x, l.y + 300, l.x + 60, l.y + 300), YELLOW, null)).toBeNull();
  });

  it('highlights the text of a text box over the page, and of a table\'s row', () => {
    const table = [0, 1].reduce((x, c) => setPart(x, { r: 0, c }, { runs: [{ text: `Cell ${c}`, size: 12 }] }), emptyTable(2, 2, 120));
    const t = doc([{ text: 'Text\n', size: 12 }, { text: '\uFFFC', size: 12, obj: 1 }, { text: '\n', size: 12 }, { text: '\uFFFC', size: 12, obj: 2 }], {
      1: { kind: 'table', table }, 2: { kind: 'textbox', runs: [{ text: 'In a box', size: 12 }], w: 150, h: 40, float: { wrap: 'front', xFrom: 'page', yFrom: 'page', x: 200, y: 500 } },
    });
    const lay = layouter().layout(t), tb = lay.tables.get(1)!, row = tb.rows[0];
    const across = highlightUnder(t, lay, line(row.x + 2, row.y + tb.hs[0] / 2, row.x + tb.xs[2] - 2, row.y + tb.hs[0] / 2), YELLOW, null)!;
    const o = across.objects[1];
    expect(o.kind === 'table' && o.table.rows[0].map((c) => lit(c.runs))).toEqual([[`Cell 0:${YELLOW}`], [`Cell 1:${YELLOW}`]]);
    expect(lit(across.runs)).toEqual([]);
    const at = lay.objects.find((x) => x.id === 2)!, l = lay.boxes.get(2)!.lines[0], y = boxTextTop({}, at, lay.boxes.get(2)!) + l.y - 3;
    const inBox = highlightUnder(t, lay, line(at.x + 7.2 + l.x, y, at.x + 7.2 + l.x + 12, y), YELLOW, null)!.objects[2];
    expect(inBox.kind === 'textbox' && lit(inBox.runs)).toEqual([`In:${YELLOW}`]);
  });

  it('highlights the text of a footnote', () => {
    const t = doc([{ text: 'Stirred' }, { text: '\uFFFC', obj: 1 }], { 1: { kind: 'note', note: 'foot', runs: [{ text: 'Under nitrogen' }] } }), l = layouter().layout(t), n = [...l.notes.values()][0], ln = n.lay.lines[0];
    const got = highlightUnder(t, l, line(ln.x, ln.y - 3, ln.x + ln.width, ln.y - 3), YELLOW, null)!;
    expect(lit((got.objects[1] as { runs: TextRun[] }).runs)).toEqual([`Under nitrogen:${YELLOW}`]);
  });

  it('draws on a picture, a chart or a drawing, in the text or over it', () => {
    const pic = (float?: unknown) => ({ kind: 'picture', src: 'data:image/png;base64,', w: 200, h: 100, ...(float ? { float } : {}) });
    const t = doc([{ text: 'Text ', size: 12 }, { text: '\uFFFC', size: 12, obj: 1 }, { text: ' and more text\nBelow it\n', size: 12 }, { text: '\uFFFC', size: 12, obj: 2 }], { 1: pic(), 2: pic({ wrap: 'front', xFrom: 'page', yFrom: 'page', x: 60, y: 160 }) });
    const lay = layouter().layout(t);
    for (const id of [1, 2]) {
      const at = lay.objects.find((o) => o.id === id)!;
      expect(highlightUnder(t, lay, line(at.x + 10, at.y + 50, at.x + 190, at.y + 50), YELLOW, null)).toBeNull();
      expect(highlightUnder(t, lay, line(at.x + 10, at.y + at.h - 3, at.x + 190, at.y + at.h - 3), YELLOW, null)).toBeNull();
    }
  });

  it('colors the text in front: a text box over a table, the text over a box behind it', () => {
    const table = setPart(emptyTable(1, 1, 300), { r: 0, c: 0 }, { runs: [{ text: 'Underneath the box here', size: 12 }] });
    const box = (wrap: string, x: number, y: number) => ({ kind: 'textbox', runs: [{ text: 'In the box', size: 12 }], w: 200, h: 40, float: { wrap, xFrom: 'page', yFrom: 'page', x, y } });
    const base = doc([{ text: 'Some words of text\n', size: 12 }, { text: '\uFFFC', size: 12, obj: 1 }, { text: '\n', size: 12 }, { text: '\uFFFC\uFFFC', size: 12, obj: 2 }], { 1: { kind: 'table', table }, 2: box('front', 0, 0) });
    const first = layouter().layout(base), row = first.tables.get(1)!.rows[0], body = first.text.lines[0];
    const over = doc(base.runs, { 1: base.objects[1], 2: box('front', row.x, row.y - 6) }), lay = layouter().layout(over);
    const at = lay.objects.find((x) => x.id === 2)!, l = lay.boxes.get(2)!.lines[0], y = boxTextTop({}, at, lay.boxes.get(2)!) + l.y - 3;
    const got = highlightUnder(over, lay, line(at.x + 7.2 + l.x, y, at.x + 7.2 + l.x + l.width, y), YELLOW, null)!;
    const o = got.objects[2], u = got.objects[1];
    expect([o.kind === 'textbox' && lit(o.runs).length, u.kind === 'table' && lit(u.table.rows[0][0].runs).length]).toEqual([1, 0]);
    const under = doc(base.runs, { 1: base.objects[1], 2: box('behind', body.x, body.y - 20) }), lay2 = layouter().layout(under), b = lay2.text.lines[0];
    expect(lit(highlightUnder(under, lay2, line(b.x, b.y - 3, b.x + b.width, b.y - 3), YELLOW, null)!.runs)).toHaveLength(1);
  });

  it('colors only what is under it, where it runs across two columns', () => {
    const lines = Array.from({ length: 40 }, (_, i) => `Line ${i} of it`), lay = layoutText({ runs: [{ text: lines.join('\n') }], paras: [], justify: 'left' } as never, 10, measure);
    // (the second twenty lines beside the first)
    const two = { ...lay, lines: lay.lines.map((l, i) => (i < 20 ? l : { ...l, y: lay.lines[i - 20].y, x: l.x + 200, pieces: l.pieces.map((g) => ({ ...g, x: g.x + 200 })) })) };
    const y = lay.lines[3].y - 3, got = textUnder(two, line(0, y, 60, y).concat(line(200, y, 260, y)))!;
    expect(got.spans.map(([a, b]) => lines.join('\n').slice(a, b))).toEqual(['Line 3 of it', 'Line 23 of it'.slice(0, 12)]);
  });

  it('is a tracked change of formatting while changes are tracked, and one step of Undo on the page', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'Stir the mixture', size: 12 }] }, { ink: { tool: () => 'highlighter', always: () => null, look: () => LOOK, snap: () => true, stop: () => {}, changed: () => {} } });
    const l = f.layout().text.lines[0], host = (dm.pageInk as unknown as { host: PageInkHost }).host;
    expect(host.snap(line(l.x, l.y - 3, l.x + l.width, l.y - 3), LOOK)).toBe(true);
    expect(lit(f.t.runs)).toEqual([`Stir the mixture:${YELLOW}`]);
    f.ed.undo();
    expect(lit(f.t.runs)).toEqual([]);
    expect(host.snap(line(l.x, l.y + 200, l.x + l.width, l.y + 200), LOOK)).toBe(false);
    const got = highlightUnder(f.t, f.layout(), line(l.x, l.y - 3, l.x + l.width, l.y - 3), YELLOW, { author: 'Researcher', date: '2026-01-01T00:00:00Z' })!;
    expect(JSON.stringify(got.runs)).toContain('Researcher');
    expect(got.runs.every((r) => parseRev(r.rev)?.kind !== 'del')).toBe(true);
  }, 30_000);
});

describe('Snap to Text on a sheet', () => {
  it('gives the cells it is over that hold something a fill color, merged ones whole', () => {
    const root = document.createElement('div');
    document.body.append(root);
    const view = new SheetView(root, new Proxy({} as Partial<SheetViewHost>, { get: () => () => false }) as SheetViewHost);
    const wb = new Workbook(), s = wb.sheets[0];
    ['Compound', 'Yield', 'Note'].forEach((x, c) => s.setInput(1, c, x));
    view.show(wb, null);
    const at = (r: number, c: number) => ({ x: c * DEFAULT_COL_W, y: (r + 0.5) * DEFAULT_ROW_H, w: DEFAULT_COL_W });
    const a = at(1, 0), b = at(1, 1), e = at(5, 0);
    expect(view.cellsUnder(line(a.x + 4, a.y, b.x + b.w - 4, b.y))).toEqual([{ r1: 1, c1: 0, r2: 1, c2: 0 }, { r1: 1, c1: 1, r2: 1, c2: 1 }]);
    // (just past the edge of the next cell is not over it, and empty cells are drawn on)
    expect(view.cellsUnder(line(a.x + 4, a.y, b.x + 3, b.y))).toEqual([{ r1: 1, c1: 0, r2: 1, c2: 0 }]);
    expect(view.cellsUnder(line(e.x + 4, e.y, e.x + 60, e.y))).toEqual([]);
    expect(view.cellsUnder([{ x: a.x + 4, y: a.y }])).toEqual([]);
  });

  it('colors the cells seen under a stroke that leaves frozen rows, not those scrolled out of sight', () => {
    stubBrowser();
    const { mode, wb } = rig(), v = mode.view, sh = wb.sheets[0], H = DEFAULT_ROW_H;
    for (let r = 0; r < 60; r++) sh.setInput(r, 0, `Row ${r}`);
    sh.frozen = { rows: 1, cols: 0 };
    v.show(wb, null);
    v.scroller.scrollTop = 20 * H;
    v.layout();
    const top = v.windowPoint(5, H / 2), frozen = v.paneAt(top.x, top.y);
    const from = v.pointSeen({ x: 5, y: H / 2 }, frozen), z = v.zoom;
    expect(from).toEqual({ x: 5, y: H / 2 });
    // (drawn from the frozen row down over the first two rows showing below it, 21 and 22)
    const seen = v.cellsUnder(line(5, H / 2, 5, 2.9 * H).map((p) => v.pointSeen(p, frozen)));
    expect([z > 0, seen.map((a) => a.r1)]).toEqual([true, [0, 21, 22]]);
  });

  it('knows a long text that runs on over the empty cells beside it, and leaves the cells under a chart', () => {
    const root = document.createElement('div');
    document.body.append(root);
    const view = new SheetView(root, new Proxy({} as Partial<SheetViewHost>, { get: () => () => false }) as SheetViewHost);
    const wb = new Workbook(), s = wb.sheets[0], W = DEFAULT_COL_W, y = 1.5 * DEFAULT_ROW_H;
    s.setInput(1, 0, 'A long title that runs on over the columns beside it');
    view.show(wb, null);
    expect(view.cellsUnder(line(4, y, 3 * W, y))).toEqual([{ r1: 1, c1: 0, r2: 1, c2: 0 }]);
    s.setInput(1, 1, 'Stop');
    expect(view.cellsUnder(line(W + 4, y, 2 * W - 4, y))).toEqual([{ r1: 1, c1: 1, r2: 1, c2: 1 }]);
    s.charts = [{ id: 1, kind: 'column', at: { row: 0, col: 0, dx: 0, dy: 0 }, w: 300, h: 200 } as never];
    expect(view.cellsUnder(line(4, y, 2 * W, y))).toEqual([]);
  });

  it('is not misled by a hidden column, a turned shape\'s old box or the box of a slanted line', () => {
    const root = document.createElement('div');
    document.body.append(root);
    const view = new SheetView(root, new Proxy({} as Partial<SheetViewHost>, { get: () => () => false }) as SheetViewHost);
    const wb = new Workbook(), s = wb.sheets[0], W = DEFAULT_COL_W, H = DEFAULT_ROW_H;
    s.setInput(1, 1, 'A long title that would run on over the columns beside it');
    s.setInput(5, 0, 'Yield');
    s.hiddenCols.set(1, true);
    view.show(wb, null);
    expect(view.cellsUnder(line(W + 4, 1.5 * H, 2 * W - 4, 1.5 * H))).toEqual([]);
    const cell = [{ r1: 5, c1: 0, r2: 5, c2: 0 }], over = () => view.cellsUnder(line(4, 5.5 * H, 50, 5.5 * H));
    // (a tall narrow bar beside the cell, turned a quarter to lie across it; and one lying across it, turned away)
    const bar = (x: number, y: number, w: number, h: number, more: object) => s.setObjects([{ id: 1, kind: 'shape', geo: 'rect', at: { row: 0, col: 0, dx: x, dy: y }, w, h, ...more } as never]);
    bar(25, 5.5 * H - 40, 10, 80, { rot: 90 });
    expect(over()).toEqual([]);
    bar(-10, 5.5 * H - 5, 80, 10, { rot: 90 });
    expect(over()).toEqual(cell);
  });
});

describe('the Snap to Text button', () => {
  it('shows for the Highlighter only, says whether it is on, and is kept with the settings', () => {
    let pen: 'pen' | 'highlighter' = 'highlighter', on = false;
    const row = document.createElement('div');
    const show = inkOptions(row, { now: () => ({ pen, look: defaultInkLooks()[pen] }), set: () => {}, snap: () => on, setSnap: (v) => { on = v; }, canConvert: () => false, convert: () => {} });
    const b = () => row.querySelector<HTMLButtonElement>('.ink-snap');
    expect(b()!.getAttribute('aria-pressed')).toBe('false');
    b()!.click();
    show();
    expect([on, b()!.getAttribute('aria-pressed')]).toEqual([true, 'true']);
    pen = 'pen';
    show();
    expect(b()).toBeNull();
    expect([parseSettings('{"inkSnap":true}').inkSnap, parseSettings('{"inkSnap":3}').inkSnap]).toEqual([true, false]);
  });
});

describe('Text Highlight Color in a presentation', () => {
  it('colors the selected text, takes the color off again, and offers the others', async () => {
    const { SlideTextRibbon } = await import('../src/ui/slide-text-ribbon');
    const root = document.createElement('div');
    root.innerHTML = '<input data-tx="font"><input data-tx="size"><input type="color" data-tx="colour"><select data-tx="line"></select><select data-tx="spacing"></select>'
      + '<select data-tx="dir"></select><select data-tx="cols"></select><select data-tx="fit"></select>'
      + '<button data-tx="highlight"><span class="hl-bar"></span></button><button data-tx="highlight-menu"></button>';
    document.body.append(root);
    let now: string | undefined;
    const asked: unknown[] = [];
    new SlideTextRibbon(root, {
      look: () => ({ style: { highlight: now } }) as never, refocus: () => {}, nothing: () => {}, say: () => {}, box: () => false, boxLook: () => null,
      format: (f) => { if (f.kind === 'style') { now = f.patch.highlight; asked.push(now); } return true; },
    });
    const b = root.querySelector<HTMLButtonElement>('[data-tx="highlight"]')!;
    b.click();
    b.click();
    root.querySelector<HTMLButtonElement>('[data-tx="highlight-menu"]')!.click();
    document.querySelector<HTMLButtonElement>('.hl-grid [aria-label="Turquoise"], .hl-grid [aria-label="Cyan"]')!.click();
    expect(asked).toEqual([expect.stringMatching(/^#/), undefined, '#00ffff']);
    expect(document.querySelector('.hl-grid')).toBeNull();
    // typing on the page, or a shortcut to another tab, puts the menu away
    for (const init of [{ key: 'a' }, { key: 'Tab', ctrlKey: true }]) {
      root.querySelector<HTMLButtonElement>('[data-tx="highlight-menu"]')!.click();
      expect(document.querySelector('.hl-grid')).not.toBeNull();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { ...init, bubbles: true }));
      expect(document.querySelector('.hl-grid')).toBeNull();
    }
    root.remove();
  });
});
