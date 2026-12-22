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
import { emptyTable, setPart } from '../src/table';
import { layoutText } from '../src/text/layout';
import { inkOptions } from '../src/ui/draw-tab';
import { defaultInkLooks } from '../src/design/ink';
import { parseSettings } from '../src/settings';
import { DEFAULT_COL_W, DEFAULT_ROW_H } from '../src/sheet/layout';
import { Workbook } from '../src/sheet/workbook';
import { SheetView, type SheetViewHost } from '../src/ui/sheet-view';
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
  const got = (pts: Vec[]) => { const t = textUnder(lay, alongStroke(pts)); return t && text.slice(t.start, t.end); };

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
  });
});

describe('the Snap to Text button', () => {
  it('shows for the Highlighter only, says whether it is on, and is kept with the settings', () => {
    let pen: 'pen' | 'highlighter' = 'highlighter', on = false;
    const row = document.createElement('div');
    const show = inkOptions(row, { now: () => ({ pen, look: defaultInkLooks()[pen] }), set: () => {}, snap: () => on, setSnap: (v) => { on = v; } });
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
    root.remove();
  });
});
