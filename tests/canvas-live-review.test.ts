// @vitest-environment jsdom
//
// Canvas fixes found by using the running program: where a paste or a new object goes on the page
// grid, what stays selected, what the keys do from a check box, and how one-atom molecules look.
// (Plumbing test: the sizes and places are invented; the formulas' sources are cited beside them.)

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import ts from 'typescript';
import { Doc } from '../src/model';
import { Renderer } from '../src/render/renderer';
import { Editor } from '../src/editor/editor';
import { clearOffset, moveUnit, joinLoose, units } from '../src/editor/arrange';
import { type PageLook, DEFAULT_PAGE_LOOK, clampMove, crossesWalls, insetWalls, wallRect, extentRect, pageExtent, wrapPieces } from '../src/page-grid';
import * as grid from '../src/page-grid';
import { emptyTable } from '../src/table';

const mainText = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
/** Top-level functions of main.ts made runnable, with what they use from the rest of the app passed in. */
function fromMain(names: string[], deps: Record<string, unknown>): Record<string, (...a: any[]) => any> {
  const src = names.map((name) => {
    const at = Math.max(mainText.indexOf(`\nfunction ${name}(`), mainText.indexOf(`\nasync function ${name}(`));
    expect(at, name).toBeGreaterThan(-1);
    return mainText.slice(at, mainText.indexOf('\n}\n', at) + 2);
  }).join('\n');
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return { ${names.join(', ')} };`)(...Object.values(deps));
}

/** An editor on a page with no canvas (text five points a character); `drawn` notes what is drawn. */
function editor(drawn: { op: string; args: number[] }[] = []): { doc: Doc; ed: any; host: HTMLElement; overlay: HTMLCanvasElement } {
  const noop = () => undefined;
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
      : k === 'getTransform' ? () => new DOMMatrix()
      : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
      : k === 'strokeRect' ? (...args: number[]) => { drawn.push({ op: 'strokeRect', args }); }
      : noop),
    set: () => true,
  });
  const proto = HTMLCanvasElement.prototype as unknown as { getContext: () => unknown };
  const was = proto.getContext;
  proto.getContext = () => ctx;
  window.requestAnimationFrame = () => 0;
  (globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
  const doc = new Doc();
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  // (its listeners stay on the window: paused, it leaves the next test's keys alone)
  onTestFinished(() => { proto.getContext = was; ed.paused = true; host.remove(); });
  return { doc, ed, host, overlay };
}

/** A chain of `n` carbons a bond apart, from (x, y) to the right; its atoms' ids. */
function chain(doc: Doc, n: number, x: number, y: number): number[] {
  const ids: number[] = [];
  for (let i = 0; i < n; i++) {
    ids.push(doc.addAtom(x + i * doc.style.bondLength, y + (i % 2) * 8, 6).id);
    if (i) doc.addBond(ids[i - 1], ids[i], 1);
  }
  return ids;
}
const pick = (ed: any, atoms: number[]) => { ed.sel = { atoms: new Set(atoms), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() }; };

const W = 540, H = 720;
/** An editor on a drawing with letter pages, top and left fixed, as a new canvas has. */
function onPages() {
  const e = editor();
  e.doc.bulk(() => e.doc.setPage({ w: W, h: H, grow: true }));
  e.ed.walls = () => wallRect(e.doc.page!);
  return e;
}
const over = (a: { x1: number; y1: number; x2: number; y2: number }, b: typeof a) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
const boxOf = (ed: any, ids: number[]) => { pick(ed, ids); return ed.selBox(); };

describe('where a paste goes on the page grid', () => {
  it('a copy pasted over others near the top edge goes to free room inside the edge, not above the page', () => {
    const { doc, ed } = onPages();
    const copies: number[][] = [];
    for (let k = 0; k < 6; k++) {
      doc.edit('Paste', () => { const ids = chain(doc, 5, 200, 30); copies.push(ids); pick(ed, ids); ed.placeClear(); });
    }
    const boxes = copies.map((ids) => boxOf(ed, ids));
    for (const b of boxes) expect(crossesWalls(b, wallRect(doc.page!))).toBe(false);
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => expect(over(a, b)).toBe(false)));
  });

  it('a paste moved in from a fixed edge is not left on top of what is there', async () => {
    const { doc, ed } = onPages();
    let old: number[] = [], ids: number[] = [];
    doc.edit('Build', () => { old = chain(doc, 5, 200, 24); });
    // (pasted above the page's top edge, clear of the structure just under it)
    doc.edit('Paste', () => { ids = chain(doc, 5, 200, -12); });
    pick(ed, ids);
    const look: PageLook = { ...DEFAULT_PAGE_LOOK, pasteAtWall: 'pages' };
    const { keepPasteInsideTold } = fromMain(['keepPasteInsideTold'], {
      doc, editor: ed, units, joinLoose, moveUnit, clampMove, crossesWalls, insetWalls, wallRect, extentRect, pageExtent, wrapPieces,
      PASTE_MARGIN: 18, pageLook: look, gridPage: () => doc.page, sameDrawing: () => ({ left: () => false }), placingPage: () => undefined, ask: () => null,
    });
    await keepPasteInsideTold();
    const b = boxOf(ed, ids);
    expect(crossesWalls(b, wallRect(doc.page!))).toBe(false);
    expect(over(b, boxOf(ed, old))).toBe(false);
    // (one step: one Undo takes the paste back)
    doc.undo();
    expect(doc.atoms.size).toBe(5);
  });

  it('something that has to move off another object stays on its own page when that has room', () => {
    const { doc, ed } = onPages();
    let ids: number[] = [];
    // (upright ones, so the nearest free room is beside them, over the page's right line)
    const upright = () => { const made = chain(doc, 6, 515, 300); made.forEach((id, i) => doc.updateAtom(id, { x: 515 + (i % 2) * 8, y: 300 + i * 14.4 })); return made; };
    doc.edit('Build', () => { upright(); });
    doc.edit('Paste', () => { ids = upright(); pick(ed, ids); ed.placeClear(); });
    const b = boxOf(ed, ids);
    expect(b.x2).toBeLessThanOrEqual(W);
  });

  it('clearOffset takes a box past an edge inside it when it has to move anyway', () => {
    const room = { x1: 0, y1: 0, x2: Infinity, y2: Infinity };
    const b = { x1: 100, y1: -20, x2: 150, y2: 30 }, there = { x1: 100, y1: 20, x2: 150, y2: 70 };
    const t = clearOffset(b, [there], 10, room);
    expect(b.y1 + t.y).toBeGreaterThanOrEqual(0);
    expect(over({ x1: b.x1 + t.x, y1: b.y1 + t.y, x2: b.x2 + t.x, y2: b.y2 + t.y }, there)).toBe(false);
  });
});

describe('what is put down without a click', () => {
  /** The window's middle at `at`, on a drawing with pages (or none). */
  const placing = (at: { x: number; y: number }, pages = true) => {
    const { doc, ed } = onPages();
    const deps = {
      doc, editor: ed, slideContentArea: () => null, gridPage: () => (pages ? doc.page : null), ontoOnePage: (grid as Record<string, unknown>).ontoOnePage, finishTyping: () => {},
      renderer: { width: 0, height: 0, toDoc: () => at, useStyle: () => {}, tableLayout: () => ({ width: 130, height: 60 }) },
    };
    return { doc, ...fromMain(['pasteCentre', 'placeTable'], deps) } as { doc: Doc; placeTable: (t: unknown, label: string, top?: unknown) => number };
  };

  it('a table whose middle would be on a page line goes on one page', () => {
    for (const at of [{ x: W - 20, y: 300 }, { x: W + 20, y: 300 }, { x: 300, y: H + 10 }, { x: 10, y: 5 }]) {
      const { doc, placeTable } = placing(at);
      const s = doc.shapes.get(placeTable(emptyTable(3, 3, 10), 'Insert Table'))!;
      expect(Math.floor(s.x1 / W)).toBe(Math.floor(s.x2 / W));
      expect(Math.floor(s.y1 / H)).toBe(Math.floor(s.y2 / H));
      expect(Math.min(s.x1, s.y1)).toBeGreaterThanOrEqual(0);
    }
  });

  it('a table clear of the page lines, or with no page grid showing, stays in the middle of the window', () => {
    for (const [at, pages] of [[{ x: 250, y: 300 }, true], [{ x: W, y: 300 }, false]] as const) {
      const { doc, placeTable } = placing(at, pages);
      const s = doc.shapes.get(placeTable(emptyTable(3, 3, 10), 'Insert Table'))!;
      expect((s.x1 + s.x2) / 2).toBeCloseTo(at.x, 6);
      expect((s.y1 + s.y2) / 2).toBeCloseTo(at.y, 6);
    }
  });

  it('a structure pasted in the middle of the window goes on one page, one pasted under the mouse stays there', () => {
    const { doc, ed } = onPages();
    let ids: number[] = [];
    doc.edit('Paste', () => { ids = chain(doc, 5, W - 30, 300); pick(ed, ids); ed.placeClear(undefined, true); });
    let b = boxOf(ed, ids);
    expect(Math.floor(b.x1 / W)).toBe(Math.floor(b.x2 / W));
    doc.edit('Paste', () => { ids = chain(doc, 5, W - 30, 500); pick(ed, ids); ed.placeClear(); });
    b = boxOf(ed, ids);
    expect(b.x1).toBeLessThan(W);
    expect(b.x2).toBeGreaterThan(W);
  });

  it('something larger than a page stays where it is', () => {
    const { doc, placeTable } = placing({ x: W, y: 300 });
    void placeTable;
    expect((grid as any).ontoOnePage(doc.page!, { x1: 100, y1: 100, x2: 900, y2: 160 })).toEqual({ x: 0, y: 0 });
  });
});

describe('what stays selected when typing', () => {
  it('new text typed on the drawing lets go of what was selected before', () => {
    const { doc, ed } = editor();
    let ids: number[] = [];
    doc.edit('Build', () => { ids = chain(doc, 4, 100, 100); });
    pick(ed, ids);
    ed.typeNew('note');
    expect(ed.hasSelection()).toBe(false);
  });

  it('a click with the Text tool on another atom lets go of the selection', () => {
    const { doc, ed, overlay } = editor();
    let a: number[] = [], b: number[] = [];
    doc.edit('Build', () => { a = chain(doc, 4, 100, 100); b = chain(doc, 2, 100, 300); });
    ed.setTool('text');
    pick(ed, a);
    const at = { clientX: doc.atoms.get(b[0])!.x, clientY: doc.atoms.get(b[0])!.y, button: 0, pointerId: 1, pointerType: 'mouse', bubbles: true };
    overlay.setPointerCapture = () => {};
    for (const t of ['pointermove', 'pointerdown', 'pointerup']) overlay.dispatchEvent(Object.assign(new MouseEvent(t, at), { pointerId: 1, pointerType: 'mouse' }));
    expect(ed.sel.atoms.size).toBe(0);
  });
});

describe('the mouse and the keys after another part of the window', () => {
  it('a paste after a card closes under the mouse goes to the middle, not to where the mouse was last seen', () => {
    const { ed, overlay } = editor();
    overlay.dispatchEvent(new MouseEvent('pointerenter'));
    expect(ed.mouseOnPage).toBeNull();
    overlay.dispatchEvent(Object.assign(new MouseEvent('pointermove', { clientX: 40, clientY: 50, bubbles: true }), { pointerId: 1, pointerType: 'mouse' }));
    expect(ed.mouseOnPage).not.toBeNull();
    overlay.dispatchEvent(new MouseEvent('pointerleave'));
    overlay.dispatchEvent(new MouseEvent('pointerenter'));
    expect(ed.mouseOnPage).toBeNull();
  });

  it('keys from a ticked check box go to the drawing, all but the ones that work the box', () => {
    const { doc, ed, host } = editor();
    const box = (type: string) => { const b = document.createElement('input'); b.type = type; host.append(b); return b; };
    const press = (on: HTMLElement, key: string, code = key) => { const e = new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true }); on.dispatchEvent(e); return e.defaultPrevented; };
    let ids: number[] = [];
    doc.edit('Build', () => { ids = chain(doc, 4, 100, 100); });
    // (the app does the nudging: here only what reaches it is noted)
    const ran: string[] = [], real = ed.runAction.bind(ed);
    ed.runAction = (a: string, hs: unknown) => (a.includes('nudge') ? !!ran.push(a) : real(a, hs));
    pick(ed, ids);
    expect(press(box('checkbox'), ' ', 'Space')).toBe(false);
    for (const type of ['text', 'number', 'range']) { press(box(type), 'ArrowRight'); press(box(type), 'Delete'); }
    press(box('radio'), 'ArrowRight');
    expect(ran).toEqual([]);
    expect(doc.atoms.size).toBe(4);
    press(box('checkbox'), 'ArrowRight');
    expect(ran.length).toBe(1);
    press(box('checkbox'), 'Delete');
    expect(doc.atoms.size).toBe(0);
  });
});
