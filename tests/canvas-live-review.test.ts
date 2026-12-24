// @vitest-environment jsdom
//
// Canvas fixes found by using the running program: where a paste or a new object goes on the page
// grid, what stays selected, what the keys do from a check box, and how one-atom molecules look.
// (Plumbing test: the sizes and places are invented; the formulas' sources are cited beside them.)

import { heldNotice } from '../src/ui/held-notice';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import ts from 'typescript';
import { Doc } from '../src/model';
import { Renderer } from '../src/render/renderer';
import { Editor } from '../src/editor/editor';
import { clearOffset, moveUnit, joinLoose, units } from '../src/editor/arrange';
import { type PageLook, DEFAULT_PAGE_LOOK, clampMove, crossesWalls, insetWalls, wallRect, extentRect, pageExtent, wrapPieces } from '../src/page-grid';
import * as grid from '../src/page-grid';
import type { Rect } from '../src/geom';
import { placedSize } from '../src/render/images';
import { emptyTable } from '../src/table';
import { labelBonds, labelSpec, layoutLabel } from '../src/chem/labels';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';
import { groupedIons, saltFragment } from '../src/chem/species';
import { AnalysisBox } from '../src/ui/canvas-ribbon-boxes';
import { inSentence } from '../src/ui/toolbar';
import { modalWindowOpen } from '../src/ui/window-drop';
import { Toolboxes, clearSpot, defaultToolboxes, parseToolboxes } from '../src/ui/toolboxes';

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

  it('something put in place of a structure stays there, clear or not, when it is kept inside the edge', async () => {
    for (const inPlace of [true, false]) {
      const { doc, ed } = onPages();
      let beside: number[] = [], ids: number[] = [];
      doc.edit('Build', () => { beside = chain(doc, 5, 200, 24); });
      doc.edit('Replace', () => { ids = chain(doc, 5, 200, 12); });
      pick(ed, ids);
      const { keepPasteInsideTold } = fromMain(['keepPasteInsideTold'], {
        doc, editor: ed, units, joinLoose, moveUnit, clampMove, crossesWalls, insetWalls, wallRect, extentRect, pageExtent, wrapPieces,
        PASTE_MARGIN: 18, pageLook: DEFAULT_PAGE_LOOK, gridPage: () => doc.page, sameDrawing: () => ({ left: () => false }), placingPage: () => undefined, ask: () => null,
      });
      await keepPasteInsideTold(true, inPlace);
      expect(over(boxOf(ed, ids), boxOf(ed, beside))).toBe(inPlace);
      expect(crossesWalls(boxOf(ed, ids), wallRect(doc.page!))).toBe(false);
    }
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
      doc, editor: ed, slideContentArea: () => null, gridPage: () => (pages ? doc.page : null), ontoOnePage: (grid as Record<string, unknown>).ontoOnePage, finishTyping: () => {}, deckNow: () => null,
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

  it('a second table goes clear of the first, not on top of it', () => {
    const { doc, placeTable } = placing({ x: 250, y: 300 });
    const [a, b] = [0, 1].map(() => doc.shapes.get(placeTable(emptyTable(3, 3, 10), 'Paste Table'))!);
    expect(over(a as Rect, b as Rect)).toBe(false);
    doc.undo();
    expect(doc.shapes.size).toBe(1);
  });

  it('a second picture goes clear of the first, unless it was given a place', () => {
    const { doc, ed } = onPages();
    const { placePicture } = fromMain(['placePicture'], {
      doc, editor: ed, finishTyping: () => {}, deckNow: () => null, pasteCentre: () => ({ x: 250, y: 300 }), renderer: { width: 1000, height: 700, view: { scale: 1 } },
      imageSize: () => ({ w: 100, h: 80 }), dataUrl: () => 'data:image/png;base64,', showableSrc: () => true, flash: () => {}, keepPasteInside: async () => '', placedSize,
    });
    for (const at of [null, null, { x: 250, y: 300 }]) placePicture(new Uint8Array(), 'image/png', at);
    const [a, b, c] = [...doc.shapes.values()] as Rect[];
    expect([over(a, b), over(a, c)]).toEqual([false, true]);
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

describe('the label of an atom with no bonds', () => {
  const shown = (doc: Doc, id: number) => {
    const a = doc.atoms.get(id)!;
    const spec = labelSpec(a.z, a.label, a.charge, a.isotope, doc.valenceSum(id), doc.degree(id), !a.hideCharge, !!a.showCarbon)!;
    return layoutLabel(spec, labelBonds(doc, a), 10, (t, z) => t.length * z * 0.6, a.just).runs.sort((p, q) => p.dx - q.dx).map((r) => r.text).join('');
  };
  // Hydrogen first or last: IUPAC, Nomenclature of Inorganic Chemistry (Red Book), 2005, IR-4.4.2.1 with
  // Table VI, and as written there: H2S and HO− or OH− (IR-4.4.3.1), HCl, HBr, HI, H2O, H2Se, H3O+, HS−, NH3,
  // CH4, PH3 (chapter IR-6 and Table IX)
  const FORMULAS: [number, number, string][] = [
    [17, 0, 'HCl'], [9, 0, 'HF'], [35, 0, 'HBr'], [53, 0, 'HI'], [8, 0, 'H2O'], [16, 0, 'H2S'], [34, 0, 'H2Se'],
    [8, 1, 'H3O+'], [16, -1, 'HS−'], [8, -1, 'OH−'], [7, 0, 'NH3'], [7, 1, 'NH4+'], [6, 0, 'CH4'], [15, 0, 'PH3'], [17, -1, 'Cl−'],
  ];

  const lone = () => {
    const doc = new Doc();
    doc.edit('Build', () => FORMULAS.forEach(([z, charge], i) => { doc.addAtom(40 * i + 30, 100, z, { charge, ...(z === 6 ? { showCarbon: true } : {}) }); }));
    return doc;
  };

  it('is the usual formula: HCl, H2O, H2S, H3O+, but NH3, CH4 and OH−', () => {
    const doc = lone();
    expect([...doc.atoms.keys()].map((id) => shown(doc, id))).toEqual(FORMULAS.map((f) => f[2]));
  });

  it('stays the element first once it has a bond on its left, and as typed when typed', () => {
    const doc = new Doc();
    let o = 0, t = 0;
    doc.edit('Build', () => {
      const c = doc.addAtom(100, 100, 6);
      o = doc.addAtom(114, 100, 8).id; t = doc.addAtom(200, 100, 8).id;
      doc.addBond(c.id, o, 1);
      doc.updateAtom(t, { label: 'OH2' });
    });
    expect(shown(doc, o)).toBe('OH');
    expect(shown(doc, t)).toBe('OH2');
  });

  it('is written the same in CDXML and CDX, and reads back as an automatic label', () => {
    const doc = lone();
    const xml = writeCdxml(doc, { name: 'a.cdxml' });
    const texts = [...new DOMParser().parseFromString(xml.replace(/<!DOCTYPE[^>]*>/, ''), 'application/xml').querySelectorAll('n > t')].map((t) => t.textContent!.replace('-', '−'));
    expect(texts).toEqual(FORMULAS.map((f) => f[2]));
    for (const text of [xml, cdxToCdxml(cdxmlToCdx(xml))]) {
      const back = readCdxml(text).doc, atoms = [...back.atoms.values()];
      expect(atoms.map((a) => [a.z, a.charge, a.label])).toEqual(FORMULAS.map((f) => [f[0], f[1], null]));
      expect(atoms.map((a) => shown(back, a.id))).toEqual(FORMULAS.map((f) => f[2]));
      expect(atoms.map((a) => a.just ?? 'auto')).toEqual(FORMULAS.map(() => 'auto'));
    }
  });

  it('one saved as ClH by an earlier version opens as HCl; one set by hand to run right stays', () => {
    const doc = new Doc();
    let id = 0;
    doc.edit('Build', () => { id = doc.addAtom(100, 100, 17).id; });
    const old = writeCdxml(doc, { name: 'a.cdxml' }).replace('>HCl<', '>ClH<').replace(/(LabelJustification|LabelAlignment)="Right"/g, '$1="Left"').replace(/ Justification="Right"/, '');
    expect(old).toContain('>ClH<');
    const was = readCdxml(old).doc, a = [...was.atoms.values()][0];
    expect([a.z, a.label, was.atoms.size]).toEqual([17, null, 1]);
    expect(shown(was, a.id)).toBe('HCl');
    doc.edit('Set', () => doc.updateAtom(id, { just: 'right' }));
    const hand = readCdxml(writeCdxml(doc, { name: 'a.cdxml' })).doc, b = [...hand.atoms.values()][0];
    expect(shown(hand, b.id)).toBe('ClH');
    expect(shown(readCdxml(writeCdxml(hand, { name: 'a.cdxml' })).doc, [...hand.atoms.keys()][0])).toBe('ClH');
  });
});

describe('floating toolboxes', () => {
  type Place = { shown: boolean; dock: string; x: number; y: number; corner?: boolean; past?: boolean };
  /** The toolboxes `boxes` (width by height) over a drawing area from 0 to `size.right`, with a window `size.window` wide. */
  const floating = (boxes: Record<string, [number, number]>, places: Record<string, Place>, size: { right: number; window: number }) => {
    const frames = new Map<string, HTMLElement>();
    for (const [id, [w, h]] of Object.entries(boxes)) {
      const f = document.createElement('section');
      f.dataset.id = id;
      f.className = 'toolbox floating' + (id === 'details' ? ' ss-empty' : '');
      // (the side panel has no size while nothing is selected, unless it is asked for)
      const wide = () => (f.classList.contains('ss-empty') && !f.classList.contains('ss-asked') ? 0 : w);
      Object.defineProperty(f, 'offsetWidth', { get: wide });
      Object.defineProperty(f, 'offsetHeight', { get: () => (wide() ? h : 0) });
      f.getBoundingClientRect = () => new DOMRect(parseFloat(f.style.left) || 0, parseFloat(f.style.top) || 0, wide(), wide() ? h : 0);
      document.body.append(f);
      frames.set(id, f);
    }
    onTestFinished(() => frames.forEach((f) => f.remove()));
    let st: any = { places };
    const work = { getBoundingClientRect: () => new DOMRect(0, 60, size.right, 600) };
    const self: any = Object.assign(Object.create(Toolboxes.prototype), {
      frames, found: new Set(), watchRows() {}, render() { for (const [id, f] of frames) if (!st.places[id].corner) { f.style.left = `${st.places[id].x}px`; f.style.top = `${st.places[id].y}px`; } self.keepOnScreen(); },
      hooks: { get: () => st, set: (x: unknown) => { st = x; }, work: () => work, folded: () => undefined },
    });
    const resize = (right: number, window: number) => { size.right = right; vi.stubGlobal('innerWidth', window); self.keepOnScreen(); };
    onTestFinished(() => { vi.unstubAllGlobals(); });
    vi.stubGlobal('innerWidth', size.window);
    return { self, resize, rect: (id: string) => { const r = frames.get(id)!.getBoundingClientRect(); return { x1: r.left, y1: r.top, x2: r.right, y2: r.bottom }; } };
  };
  const at = (x: number, y: number, more: Partial<Place> = {}): Place => ({ shown: true, dock: 'float', x, y, ...more });

  it('one just shown goes clear of the side panel, though the panel is hidden with nothing selected', () => {
    const t = floating({ structure: [140, 120], details: [304, 340] }, { structure: at(1100, 90), details: at(900, 90, { corner: true }) }, { right: 1300, window: 1300 });
    t.self.findRoom('structure');
    expect(t.rect('structure').x2).toBeLessThanOrEqual(1300 - 304 - 6);
    // (no free column beside the panel: over its place rather than off the drawing)
    const small = floating({ structure: [140, 120], details: [304, 340] }, { structure: at(1100, 90), details: at(900, 90, { corner: true }) }, { right: 390, window: 390 });
    small.self.findRoom('structure');
    expect(small.rect('structure').x1).toBeGreaterThanOrEqual(0);
    expect(small.rect('structure').x2).toBeLessThanOrEqual(390);
  });

  it('in a narrower window stay over the drawing, off the docks and each other, and go back when it is wider', () => {
    const places = { structure: at(1150, 70), arrange: at(1000, 70), text: at(700, 300) };
    const t = floating({ structure: [140, 120], arrange: [150, 100], text: [560, 120] }, places, { right: 1300, window: 1389 });
    t.self.render();
    const before = ['structure', 'arrange', 'text'].map(t.rect);
    t.resize(935, 1024);
    const now = ['structure', 'arrange', 'text'].map(t.rect);
    for (const b of now) expect(b.x2).toBeLessThanOrEqual(935);
    now.forEach((a, i) => now.slice(i + 1).forEach((b) => expect(over(a, b)).toBe(false)));
    t.resize(1300, 1389);
    expect(['structure', 'arrange', 'text'].map(t.rect)).toEqual(before);
  });

  it('one put over a dock by hand stays there, also when the settings are read again', () => {
    const places = { structure: at(1240, 70, { past: true }) };
    const t = floating({ structure: [140, 120] }, places, { right: 1300, window: 1389 });
    t.self.keepOnScreen();
    expect(t.rect('structure').x1).toBe(1240);
    const st = defaultToolboxes();
    const read = (past: unknown) => parseToolboxes(JSON.parse(JSON.stringify({ ...st, places: { ...st.places, structure: { ...at(1240, 70), past } } }))).places.structure.past;
    expect([read(true), read('yes'), read(undefined)]).toEqual([true, undefined, undefined]);
  });

  it('one of your own put over a dock stays there too when the settings are read again', () => {
    const st = parseToolboxes(JSON.parse(JSON.stringify({ own: [{ id: 'own-1', title: 'Mine' }], places: { 'own-1': at(1240, 70, { past: true }) } })));
    expect(st.places['own-1']).toMatchObject({ x: 1240, past: true });
  });

  it('the side panel, dragged by hand, goes as little as it has to when the window is narrower', () => {
    const t = floating({ details: [304, 340] }, { details: at(1000, 90) }, { right: 1300, window: 1300 });
    t.self.render();
    t.self.frames.get('details').classList.remove('ss-empty');
    t.resize(1100, 1100);
    expect(t.rect('details').x1).toBe(1100 - 304);
  });

  it('clearSpot says when nothing is free', () => {
    expect(clearSpot(50, 50, { left: 0, top: 0, right: 100, bottom: 100 }, [{ left: 0, top: 0, right: 100, bottom: 100 }])).toBeNull();
  });
});

describe('the Analysis box', () => {
  it('counts every selected structure and text, past the ones it analyzes', () => {
    const doc = new Doc();
    const roots: number[] = [], texts: { id: number }[] = [];
    doc.edit('Build', () => { for (let i = 0; i < 15; i++) roots.push(...chain(doc, 2, 100, 40 * i)); });
    for (let i = 0; i < 3; i++) texts.push({ id: 1000 + i });
    const { analysisPicks } = fromMain(['analysisPicks'], { ANALYZED_AT_ONCE: 12, doc, editor: { measure: () => undefined }, saltFragment, groupedIons });
    let got = analysisPicks(roots, texts);
    expect([got.frags.length, got.extras.length, got.more]).toEqual([12, 12, 6]);
    got = analysisPicks(roots.slice(0, 4), []);
    expect([got.frags.length, got.more]).toEqual([2, 0]);
  });

  it('says that no structure is selected, not that there is none', () => {
    const at = document.createElement('div');
    const box = new AnalysisBox(at);
    expect(box.button.textContent).toBe('No structure selected');
    box.set({ formula: 'C2H6O', rows: [], simple: null });
    box.set(null);
    expect(box.button.textContent).toBe('No structure selected');
  });
});

describe('the hint while something new follows the pointer', () => {
  it('goes once the object is placed or called off, but not a message said since', async () => {
    const over = document.createElement('div'), said = document.createElement('div');
    over.id = 'overlay'; said.id = 'flash';
    over.getBoundingClientRect = () => new DOMRect(0, 0, 1000, 700);
    document.body.append(over, said);
    onTestFinished(() => { over.remove(); said.remove(); });
    const noop = () => undefined;
    const { flash, placeWithPointer } = fromMain(['flash', 'placeWithPointer'], {
      $: (q: string) => document.querySelector(q), macKeys: (t: string) => t, flashTimer: 0, flashes: 0, bracketNotice: heldNotice(),
      renderer: { toScreen: (p: unknown) => p, toDoc: (x: number, y: number) => ({ x, y }) }, drawDrawing: noop, popupHost: () => document.body, modalWindowOpen, ws: { active: {} }, doc: { contentsKey: 'k' }, pasteCentre: noop,
    });
    const place = () => placeWithPointer({ doc: new Doc(), box: { x1: 0, y1: 0, x2: 40, y2: 30 } }, 'diagram');
    const showing = () => said.classList.contains('show');
    let placed = place();
    expect(showing()).toBe(true);
    over.dispatchEvent(new MouseEvent('pointerdown', { clientX: 200, clientY: 200, button: 0, bubbles: true, cancelable: true }));
    expect(await placed).toEqual({ x: 200, y: 200 });
    expect(showing()).toBe(false);
    placed = place();
    flash('Saved');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(await placed).toBeNull();
    expect(showing()).toBe(true);
  });
});

describe('a selected molecule of one atom', () => {
  it('has the dashed box round its label, and an atom of a larger molecule does not', () => {
    const drawn: { op: string; args: number[] }[] = [];
    const { doc, ed } = editor(drawn);
    let lone = 0, ids: number[] = [];
    doc.edit('Build', () => { lone = doc.addAtom(100, 100, 17).id; ids = chain(doc, 3, 200, 200); });
    ed.setTool('select');
    const boxes = (atoms: number[]) => { pick(ed, atoms); drawn.length = 0; ed.drawOverlay(); return drawn.filter((d) => d.op === 'strokeRect').map((d) => d.args); };
    const got = boxes([lone]);
    expect(got.length).toBe(1);
    const [x, y, w, h] = got[0], b = ed.selBox();
    expect([x <= b.x1, y <= b.y1, x + w >= b.x2, y + h >= b.y2]).toEqual([true, true, true, true]);
    expect(ed.rotateHandle()).toBeNull();
    expect(boxes([ids[1]]).length).toBe(0);
  });
});

describe('dashed lines after saving and opening', () => {
  const build = (doc: Doc) => doc.edit('Build', () => {
    doc.addArrow({ tail: { x: 20, y: 20 }, head: { x: 80, y: 20 }, line: 'dashed' } as any);
    doc.addShape({ kind: 'line', x1: 20, y1: 40, x2: 80, y2: 40, dashed: true } as any);
    doc.addShape({ kind: 'rect', x1: 20, y1: 60, x2: 80, y2: 90, dashed: true } as any);
    doc.addArrow({ tail: { x: 20, y: 110 }, head: { x: 80, y: 110 }, line: 'dashed', hashSpacing: 5 } as any);
  });
  const dashes = (doc: Doc) => [...doc.arrows.values(), ...doc.shapes.values()].filter((x: any) => x.line === 'dashed' || x.dashed).map((x) => x.hashSpacing);

  it('keep the dashes they are drawn with, in a new file and through CDX', () => {
    const doc = new Doc();
    build(doc);
    const xml = writeCdxml(doc, { name: 'a.cdxml' });
    expect(dashes(readCdxml(xml).doc)).toEqual([undefined, 5, undefined, undefined]);
    expect(dashes(readCdxml(cdxToCdxml(cdxmlToCdx(xml))).doc)).toEqual([undefined, 5, undefined, undefined]);
  });

  it('keep them when the hash spacing of the drawing changes, too', () => {
    const doc = new Doc();
    build(doc);
    const again = readCdxml(writeCdxml(doc, { name: 'a.cdxml' }));
    again.doc.edit('Style', () => { again.doc.style = { ...again.doc.style, hashSpacing: 4 }; });
    expect(dashes(readCdxml(writeCdxml(again.doc, { name: 'a.cdxml' })).doc)).toEqual(dashes(again.doc));
  });

  it("keep them too when drawn in another program's file, whose own dashed lines follow its Hash Spacing", () => {
    // (in CDXML, HashSpacing is an attribute of the document, and of an object where its own differs)
    const other = '<?xml version="1.0" encoding="UTF-8"?><CDXML CreationProgram="Some Editor" HashSpacing="2.5" LineWidth="0.6" BondLength="14.4"><page id="1"><graphic id="9" BoundingBox="180 40 120 40" GraphicType="Line" LineType="Dashed"/></page></CDXML>';
    const doc = readCdxml(other).doc;
    expect(dashes(doc)).toEqual([2.5]);
    build(doc);
    const xml = writeCdxml(doc, { name: 'a.cdxml' });
    expect(xml).toContain('CreationProgram="Some Editor"');
    const back = readCdxml(xml).doc;
    expect(dashes(back)).toEqual(dashes(doc));
    expect(dashes(back).filter((d) => d === undefined).length).toBe(3);
  });
});

describe('the ribbon and the toolbox tips', () => {
  it("a ribbon group's corner arrow has its own room beside the last button, in every density", () => {
    const css = readFileSync(join(__dirname, '..', 'src/app.css'), 'utf8');
    const rules = [...css.matchAll(/^[^{}@\n]*\.rb-group[^{}\n]*\{[^{}\n]*\bpadding[^{}\n]*\}$/gm)].map((r) => r[0]);
    expect(rules.length).toBeGreaterThan(4);
    const bar = document.createElement('div');
    bar.className = 'ribbon canvas-ribbon cr-simple';
    bar.innerHTML = '<div class="rb-group"><div class="rb-row"></div><button class="rb-launch"></button></div>';
    document.body.append(bar);
    onTestFinished(() => { bar.remove(); delete document.documentElement.dataset.density; });
    // (which rule wins, by its classes and attributes, then its elements, then its place: jsdom goes by place alone)
    const weight = (sel: string) => (sel.match(/\.[\w-]+|\[[^\]]*\]/g) ?? []).length * 100 + (sel.match(/(^|[\s>(])[a-z]+/g) ?? []).length;
    const right = (el: Element) => {
      let best = -1, px = 0;
      for (const rule of rules) {
        const sel = rule.slice(0, rule.indexOf('{')).trim();
        const v = /padding-right: (\d+)px|padding: \d+(?:px)? (\d+)px/.exec(rule);
        if (v && el.matches(sel) && weight(sel) >= best) { best = weight(sel); px = Number(v[1] ?? v[2]); }
      }
      return px;
    };
    for (const density of ['', 'standard', 'large']) {
      if (density) document.documentElement.dataset.density = density;
      // (the arrow is 16 px wide, 2 px from the edge)
      expect(right(bar.firstElementChild!), density).toBeGreaterThanOrEqual(18);
    }
  });

  it('a palette named in a tip keeps the capitals of 3-D', () => {
    expect(inSentence('Conformers and fused rings in 3-D')).toBe('conformers and fused rings in 3-D');
    expect(inSentence('Arrows')).toBe('arrows');
    expect(inSentence('NMR Tools')).toBe('NMR tools');
  });
});
