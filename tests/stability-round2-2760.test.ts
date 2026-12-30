// @vitest-environment jsdom
//
// Very large or damaged drawings (coordinators #2760, second round).
// (no source needed for any structure here: made-up drawings, and what is read of them)

import { describe, expect, it, vi } from 'vitest';
import { pairDirs, pairsMissing } from '../src/chem/lone-pairs';
import { Editor } from '../src/editor/editor';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { bezPoints, chordLocal, gluePoint } from '../src/objects';
import { atFirstPage } from '../src/page-grid';
import { Doc, type Shape } from '../src/model';
import { dotCentres, hatchLines } from '../src/render/fills';
import { imageCache, imageFor, onImageReady } from '../src/render/images';
import { Renderer } from '../src/render/renderer';
import { canMerge, deleteRow, isCovered, mergeDown, setRowSpan, setSpan, splitCell } from '../src/table';
import type { TableData } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

// (jsdom has no canvas: one that takes every call and draws nothing)
const nothing = () => undefined;
const ctx: unknown = new Proxy({}, {
  get: (_t, k) => (k === 'measureText' ? (x: string) => ({ width: x.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
    : k === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
    : nothing),
  set: () => true,
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
(globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => nothing }); } };

function editor(doc: Doc): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  return ed;
}
const timed = (f: () => unknown): number => { const t = performance.now(); f(); return performance.now() - t; };

describe('merged cells of a table that are in each other’s way', () => {
  const table = (rows: number, cols: number): TableData => ({
    x: 0, y: 0, cols: Array.from({ length: cols }, () => 50), head: 1, lines: 'grid',
    rows: Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_c, c) => ({ runs: [{ text: `${'ABC'[c]}${r + 1}` }] }))),
  } as unknown as TableData);
  /** Every text of the table that is drawn. */
  const shown = (t: TableData): string => t.rows.flatMap((row, r) => row.flatMap((cell, c) => (isCovered(t, r, c) ? [] : [cell.runs.map((x) => x.text).join('')]))).join('|');

  it('keep every cell’s text when one of them is split', () => {
    let t = mergeDown(table(3, 2), 0, 1);
    t = mergeDown(t, 1, 0);
    t = setSpan(t, 1, 0, 2);
    expect(shown(t)).toBe('A1|B1\nB2|A2\nA3|B3');
    t = splitCell(t, 0, 1);
    expect(shown(t)).toBe('A1|B1\nB2|A2\nA3||B3');
    expect(canMerge(t, 0, 0, 'right')).toBe(true);
  });
  it('keep it when a row is taken out, and in a file that has such cells', () => {
    // (B1 goes down over B2, so A2, which says it is two columns wide and two rows high, is one wide)
    const file = table(4, 2);
    file.rows[0][1] = { ...file.rows[0][1], rowSpan: 2 };
    file.rows[1][0] = { ...file.rows[1][0], span: 2, rowSpan: 2 };
    file.rows[1][1] = file.rows[2][0] = { runs: [] };
    expect(shown(file)).toBe('A1|B1|A2|B3|A4|B4');
    expect(shown(setRowSpan(file, 0, 1, 1))).toBe('A1|B1|A2||B3|A4|B4');
    for (const r of [0, 3]) expect(shown(deleteRow(file, r)), `row ${r + 1}`).toContain('B3');
  });
});

describe('a damaged or very large drawing', () => {
  it('with a connector stuck to a connection point of no whole number is read, saved and left as it was', () => {
    const doc = new Doc();
    let r = 0;
    doc.edit('Draw', () => {
      const s = doc.addShape({ kind: 'rect', x1: -80, y1: 0, x2: -20, y2: 40 } as never).id;
      r = doc.addArrow({ tail: { x: -50, y: 0 }, head: { x: 100, y: -60 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5, from: { shape: s, port: 0 } } as never).id;
    });
    const text = writeCdxml(doc), cut = text.replaceAll('port&quot;:0', 'port&quot;:1.5').replaceAll('"port":0', '"port":1.5');
    expect(cut).not.toBe(text);
    expect([...readCdxml(text).doc.arrows.values()][0].from).toMatchObject({ port: 0 });
    expect([...readCdxml(cut).doc.arrows.values()][0].from).toBeUndefined();
    // (one that has such a port already: its ends are on the shape, and saving it moves nothing)
    const box = [...doc.shapes.values()][0];
    for (const port of [1.5, NaN, -3, 1e9]) expect(gluePoint(box, port)).toHaveProperty('x');
    doc.page = { w: 540, h: 720, grow: true, walls: {} } as never;
    doc.arrows.get(r)!.from!.port = 1.5;
    expect(atFirstPage(doc, () => doc.shapes.get(box.id)!.x1)).toBe(460);
    expect(() => atFirstPage(doc, () => { throw new Error('disk'); })).toThrow('disk');
    expect(doc.editing).toBe(false);
    expect(doc.shapes.get(box.id)!.x1).toBe(-80);
  });

  it('keeps the layouts of the tables in use, not of every version undo holds', () => {
    const ed = editor(new Doc()), of = (ed as unknown as { r: Renderer }).r;
    const table = (): TableData => ({ cols: Array.from({ length: 20 }, () => 30), head: 1, lines: 'grid', rows: Array.from({ length: 1000 }, () => Array.from({ length: 20 }, () => ({ runs: [{ text: 'x' }] }))) } as unknown as TableData);
    const still = table(), first = of.tableLayout(still), old = table(), was = of.tableLayout(old);
    for (let i = 0; i < 8; i++) { of.tableLayout(table()); expect(of.tableLayout(still)).toBe(first); }
    expect(of.tableLayout(old)).not.toBe(was);
  }, 20000);

  it('shows the control points of an arrow of thousands of curves at once', () => {
    const doc = new Doc(), tail = { x: 0, y: 0 }, head = { x: 600, y: 0 };
    let id = 0;
    const n = 4000, bez = Array.from({ length: 3 * n - 1 }, (_, i) => chordLocal(tail, head, { x: (i + 1) * 0.05, y: (i % 7) * 9 }));
    doc.edit('Draw', () => { id = doc.addArrow({ tail, head, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5, bez } as never).id; });
    const ed = editor(doc);
    ed.sel = { ...ed.sel, arrows: new Set([id]) };
    expect(bezPoints(doc.arrows.get(id)!)).toHaveLength(3 * n + 1);
    // (13 seconds before)
    expect(timed(() => ed.drawOverlay())).toBeLessThan(3000);
  }, 60000);

  it('tells at once that thousands of selected things are in no figure, and which one one of them is in', () => {
    const doc = new Doc();
    const N = 15000;
    doc.bulk(() => { for (let i = 0; i < N; i++) doc.addShape({ kind: 'rect', x1: i, y1: 0, x2: i + 5, y2: 5 } as never); });
    const ed = editor(doc), all = () => [ed.selectedEnergy(), ed.selectedPlate(), ed.selectedNewman(), ed.selectedTorsion(), ed.selectedDiagram()];
    ed.sel = { ...ed.sel, shapes: new Set(doc.shapes.keys()) };
    // (each shape was looked for among all the shapes, five times over)
    expect(timed(() => expect(all()).toEqual([null, null, null, null, null]))).toBeLessThan(400);
    const [a, b] = [...doc.shapes.keys()].slice(-2);
    let frame = 0;
    doc.bulk(() => { frame = doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 9, y2: 9, energy: {}, frame: { atoms: [], captions: [], arrows: [], shapes: [a], padX: 0, padY: 0 } } as unknown as Shape).id; });
    ed.sel = { ...ed.sel, shapes: new Set([b, a]) };
    expect(all()).toEqual([frame, null, null, null, null]);
    ed.sel = { ...ed.sel, shapes: new Set([b]) };
    expect(all()).toEqual([null, null, null, null, null]);
  }, 60000);

  it('offers no more lone pairs than an atom can have, whatever its charge', () => {
    const doc = new Doc();
    let o = 0;
    doc.edit('Draw', () => { o = doc.addAtom(0, 0, 8).id; doc.addBond(o, doc.addAtom(17, 0, 6).id); });
    // (alcohol oxygen: two; no source needed, its octet)
    expect(pairsMissing(doc, o)).toBe(2);
    doc.edit('Damage', () => doc.updateAtom(o, { charge: -3000 }));
    const n = pairsMissing(doc, o);
    expect(n).toBeLessThanOrEqual(9);
    const m = (editor(doc) as unknown as { measure(): never }).measure();
    expect(pairDirs(doc, m, o, n)).toHaveLength(n);
  });

  it('loads pictures that are together more than is kept once or twice, not without end', async () => {
    const keep = imageCache.keepChars, asked: string[] = [];
    vi.stubGlobal('Image', class { onload?: () => void; set src(s: string) { asked.push(s); setTimeout(() => this.onload?.(), 0); } });
    const srcs = [1, 2, 3, 4, 5].map((n) => `data:image/png;base64,${'B'.repeat(60)}${n}`);
    // (a page painted a piece at a time, a picture in each, and painted again when a picture has loaded)
    let again = true, paints = 0;
    const off = onImageReady(() => { again = true; });
    try {
      imageCache.keepChars = 200;
      while (again && paints < 40) {
        again = false; paints++;
        for (const s of srcs) { imageFor(s); await new Promise((f) => { setTimeout(f, 1); }); }
      }
      expect(paints).toBeLessThan(10);
      expect(asked.length).toBeLessThan(20);
      expect(srcs.every((s) => imageFor(s))).toBe(true);
    } finally { off(); imageCache.keepChars = keep; vi.unstubAllGlobals(); }
  });

  it('fills an outline of ten thousand edges with dots and lines at once, as it fills a plain one', () => {
    const edges = Array.from({ length: 10000 }, (_, i) => ({ x: i / 25, y: i % 2 ? 0 : 400 }));
    expect(timed(() => { dotCentres([edges], 1.6); hatchLines([edges], 0, 1); hatchLines([edges], 45, 1); })).toBeLessThan(1500);
    // a 10 by 10 square with a 4 by 4 hole
    const at = (a: number, b: number) => [{ x: a, y: a }, { x: b, y: a }, { x: b, y: b }, { x: a, y: b }], square = [at(0.4, 10.4), at(3.4, 7.4)];
    expect(hatchLines(square, 0, 1)).toHaveLength(14);
    const dots = dotCentres(square, 1);
    expect(dots.length).toBeGreaterThan(80);
    for (const p of dots) expect(p.x > 0.4 && p.x < 10.4 && p.y > 0.4 && p.y < 10.4 && !(p.x > 3.4 && p.x < 7.4 && p.y > 3.4 && p.y < 7.4)).toBe(true);
  }, 20000);
});
