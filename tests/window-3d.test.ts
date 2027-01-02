// @vitest-environment jsdom
//
// The 3-D Model window that follows the selection: where its shapes come from (shape-source.ts), its
// settings, its views and the following itself (main.ts). The molecule in the window tests is water,
// with made-up geometries: only what the window does with them is checked.

import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import type { Model3d } from '../src/chem/model3d-build';
import { KeptShapes, refinedBy, unplaced, type ShapeSource } from '../src/chem/shape-source';
import { drawnOutMolfile, toMolfile } from '../src/chem/molfile';
import { hasNumbered, visibleRepeatGroups as repeatGroups, withoutIons as withoutIonBrackets, POLYMER_SHAPE, REPEAT_LEFT_SHAPE } from '../src/chem/polymer';
import { partAromatic } from '../src/chem/warnings';
import { readMolfile } from '../src/io/chem-formats';
import { NOT_RELAXED } from '../src/chem/conformer-rank';
import { Doc } from '../src/model';
import { drawnAtomIds } from '../src/editor/frames';
import { WHY, whyNot, type Picked } from '../src/editor/can-run';
import { FloatBox } from '../src/ui/float-box';
import { Viewer3d } from '../src/ui/viewer3d';
import { DEFAULT_VIEW3D_PREFS, parseView3dPrefs } from '../src/ui/view3d-prefs';

const water = (shift = 0): Model3d => ({
  atoms: [{ z: 8, charge: 0 }, { z: 1, charge: 0 }, { z: 1, charge: 0 }],
  bonds: [{ a: 0, b: 1, order: 1, aromatic: false }, { a: 0, b: 2, order: 1, aromatic: false }],
  conformers: [{ xyz: [shift, 0, 0, 0.96, 0, 0, -0.24, -0.93, 0], energy: 1 }],
  method: 'MMFF94s+',
});
/** A chain of carbons from (x, y). */
const chain = (x: number, y: number, n = 3, d = new Doc()) => {
  const ids: number[] = [];
  d.edit('d', () => { for (let i = 0; i < n; i++) { ids.push(d.addAtom(x + i * 12.5, y + (i % 2 ? 7.2 : 0)).id); if (i) d.addBond(ids[i - 1], ids[i]); } });
  return { d, ids };
};
const molfile = (d: Doc) => toMolfile(d, [...d.atoms.keys()], '').molblock;

describe('where the shapes come from', () => {
  const source = () => {
    const waiting: { mb: string; done: (m: Model3d) => void; fail: (e: Error) => void }[] = [];
    const from: ShapeSource = {
      build: vi.fn((mb: string) => new Promise<Model3d>((done, fail) => waiting.push({ mb, done, fail }))),
      search: vi.fn(),
      stop: vi.fn(() => { for (const w of waiting.splice(0)) w.fail(new Error('stopped')); }),
    };
    return { from, waiting };
  };
  it('a structure built before comes back at once, also after it was moved on the page', async () => {
    const { from, waiting } = source(), kept = new KeptShapes(from);
    const first = kept.build(molfile(chain(0, 0).d));
    waiting[0].done(water());
    const m = await first;
    expect(await kept.build(molfile(chain(40, -25).d))).toBe(m);
    expect(from.build).toHaveBeenCalledTimes(1);
    // (butane is another structure)
    void kept.build(molfile(chain(0, 0, 4).d));
    expect(from.build).toHaveBeenCalledTimes(2);
  });
  it('asking for another structure stops the one still being built, and a failed one is not kept', async () => {
    const { from, waiting } = source(), kept = new KeptShapes(from);
    const first = kept.build(molfile(chain(0, 0).d));
    const second = kept.build(molfile(chain(0, 0, 4).d));
    await expect(first).rejects.toThrow('stopped');
    waiting[0].done(water());
    await second;
    void kept.build(molfile(chain(0, 0).d));
    expect(from.build).toHaveBeenCalledTimes(3);
  });
  it('a wedge, a charge or another shape on the page is a different structure to build', () => {
    const { d, ids } = chain(0, 0), was = unplaced(molfile(d));
    d.edit('c', () => d.updateAtom(ids[1], { charge: 1 }));
    expect(unplaced(molfile(d))).not.toBe(was);
    d.edit('c', () => d.updateAtom(ids[1], { charge: 0 }));
    expect(unplaced(molfile(d))).toBe(was);
    d.edit('w', () => d.updateBond([...d.bonds.keys()][0], { display: 'wedge' } as never));
    expect(unplaced(molfile(d))).not.toBe(was);
  });
  it('an engine that only refines leaves what it doesn\'t cover as it was, with the reason', async () => {
    const from: ShapeSource = { build: async () => water(), search: async () => water(), stop: vi.fn() };
    const better = water(0.1), engine = { name: 'The engine', outside: vi.fn(() => null as string | null), refine: vi.fn(async () => better), stop: vi.fn() };
    const both = refinedBy(from, engine);
    expect(await both.build('m')).toBe(better);
    engine.outside.mockReturnValue('it has a metal atom');
    const plain = await both.search('m', {} as never);
    expect(plain.conformers).toEqual(water().conformers);
    expect(plain.unrefined).toBe('The engine wasn’t used: it has a metal atom. The shapes shown are from MMFF94s+.');
    both.stop();
    expect(from.stop).toHaveBeenCalled();
    expect(engine.stop).toHaveBeenCalled();
  });
});

describe('a structure written as V3000, only moved on the page', () => {
  it('is the same structure to build', () => {
    // ammonia borane, its bond drawn from the nitrogen's lone pair
    const at = (x: number, y: number) => { const d = new Doc(); d.edit('d', () => { const n = d.addAtom(x, y, 7).id, b = d.addAtom(x + 14.4, y, 5).id; d.addBond(n, b, 1, 'dative'); }); return toMolfile(d, [...d.atoms.keys()], '', { coordination: true, v3000: true }).molblock; };
    expect(at(0, 0)).toMatch(/V3000/);
    expect(at(50, -30)).not.toBe(at(0, 0));
    expect(unplaced(at(50, -30))).toBe(unplaced(at(0, 0)));
  });
});

describe('the window\'s settings', () => {
  it('keep what makes sense of what was saved', () => {
    expect(parseView3dPrefs(null)).toEqual(DEFAULT_VIEW3D_PREFS);
    expect(parseView3dPrefs({ style: 'wire', hydrogens: 'some', carbon: 'red', follow: false, w: 10, h: '9', docked: 1 }))
      .toEqual({ ...DEFAULT_VIEW3D_PREFS, style: 'wire', follow: false, w: 260 });
  });
});

const arcs: { r: number; stroke: string }[] = [];
beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); };
  Element.prototype.setPointerCapture ??= function () {};
  Element.prototype.releasePointerCapture ??= function () {};
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, {
    get: (t, k: string) => {
      if (k in t) return t[k];
      if (k === 'arc') return (_x: number, _y: number, r: number) => { arcs.push({ r, stroke: '' }); };
      if (k === 'stroke') return () => { const a = arcs.at(-1); if (a) a.stroke = String(t.strokeStyle); };
      return () => ({ width: 0, addColorStop() {} });
    },
    set: (t, k: string, v) => { t[k] = v; return true; },
  })) as never;
});
beforeEach(() => { arcs.length = 0; });
afterEach(() => { for (const d of document.querySelectorAll('.float-box, .popup-menu, input')) d.remove(); });
const q = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('.viewer3d button, .popup-menu button')].find((b) => b.textContent === label || b.getAttribute('aria-label') === label)!;
function viewer(prefs = parseView3dPrefs(null)) {
  const save = vi.fn(), v = new Viewer3d(vi.fn(), prefs, save);
  const inside = v as unknown as { canvas: HTMLCanvasElement; rot: number[]; zoom: number; spots: { i: number; x: number; y: number }[] };
  Object.defineProperty(inside.canvas, 'clientWidth', { value: 300 });
  Object.defineProperty(inside.canvas, 'clientHeight', { value: 200 });
  return { v, prefs, save, inside };
}
const point = (type: string, x: number, y: number, more: PointerEventInit = {}) => {
  const e = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0, ...more });
  Object.defineProperty(e, 'pointerId', { value: more.pointerId ?? 1 });
  return e;
};

describe('the window', () => {
  it('leaves the keyboard in the drawing when it only follows the selection', () => {
    const field = document.body.appendChild(document.createElement('input'));
    field.focus();
    const { v } = viewer();
    v.showBusy('3-D Model', true);
    expect(document.activeElement).toBe(field);
    v.show(water(), '3-D Model', () => {}, undefined, { quiet: true });
    expect(document.activeElement).toBe(field);
  });
  it('shows the first shape while the rest are built, and keeps the turn it was given', () => {
    const { v, inside } = viewer();
    const building = v.showBusy('3-D Model', true);
    expect(q('.v3d-say').textContent).toBe('Building the 3-D model…');
    expect(button('Place on Page').disabled).toBe(true);
    v.showFirst(building, water());
    expect(q('.v3d-say').hidden).toBe(true);
    expect(button('Place on Page').disabled).toBe(true);
    inside.canvas.dispatchEvent(point('pointerdown', 50, 50));
    inside.canvas.dispatchEvent(point('pointermove', 90, 70));
    inside.canvas.dispatchEvent(point('pointerup', 90, 70));
    const turned = [...inside.rot];
    v.show(water(), '3-D Model', () => {}, undefined, { quiet: true });
    expect(button('Place on Page').disabled).toBe(false);
    inside.rot.forEach((x, i) => expect(x).toBeCloseTo(turned[i], 5));
    // (a first shape of a build given up is not shown)
    const old = v.showBusy('3-D Model', true);
    v.showProblem('3-D Model', 'Select a structure.');
    v.showFirst(old, water());
    expect(q('.v3d-say').textContent).toBe('Select a structure.');
    expect(q('.v3d-say').hidden).toBe(false);
  });
  it('does not keep a result the engine was stopped on, so showing the structure again refines it again', () => {
    const { v } = viewer();
    const inside = v as unknown as { kept: Map<string, { results: Record<string, Model3d> }>; stopBtn: HTMLButtonElement };
    // (Stop pressed while the engine refined it: the force field's shapes, marked not to be kept)
    v.show({ ...water(), unrefined: 'The 3-D engine was stopped.', transient: true }, 'Water', () => {}, undefined, { key: 'w' });
    expect(inside.kept.get('w')?.results.quick).toBeUndefined();
    v.show(water(1), 'Water', () => {}, undefined, { key: 'w' });
    expect(inside.kept.get('w')!.results.quick.conformers[0].xyz[0]).toBe(1);
  });
  it('hides Stop once the build the engine refined is shown', () => {
    const { v } = viewer();
    const stop = (v as unknown as { stopBtn: HTMLButtonElement }).stopBtn;
    const building = v.showBusy('3-D Model', true);
    v.showFirst(building, water());
    v.buildProgress(building, '3-D engine: 1 of 4 conformers…');
    expect(stop.hidden).toBe(false);
    v.show(water(), '3-D Model', () => {}, undefined, { quiet: true });
    expect(stop.hidden).toBe(true);
  });
  it('zooms with its buttons, and Reset View goes back', () => {
    const { v, inside } = viewer();
    v.show(water(), 'Water', () => {});
    button('Zoom In (+)').click();
    expect(inside.zoom).toBeCloseTo(1.2);
    button('Zoom Out (−)').click();
    button('Zoom Out (−)').click();
    expect(inside.zoom).toBeCloseTo(1 / 1.2);
    button('Reset View').click();
    expect(inside.zoom).toBe(1);
  });
  it('zooms with two fingers', () => {
    const { v, inside } = viewer(), c = inside.canvas;
    v.show(water(), 'Water', () => {});
    c.dispatchEvent(point('pointerdown', 100, 100, { pointerId: 1 }));
    c.dispatchEvent(point('pointerdown', 140, 100, { pointerId: 2 }));
    c.dispatchEvent(point('pointermove', 180, 100, { pointerId: 2 }));
    expect(inside.zoom).toBeCloseTo(2);
  });
  it('a click on an atom picks it, and a hydrogen picks the atom it is on; a drag picks nothing', () => {
    const { v, inside } = viewer(), got: [number, boolean][] = [];
    v.onPickAtom = (i, add) => got.push([i, add]);
    v.show(water(), 'Water', () => {});
    const at = (i: number) => inside.spots.find((s) => s.i === i)!;
    const click = (i: number, more: PointerEventInit = {}) => { const { x, y } = at(i); inside.canvas.dispatchEvent(point('pointerdown', x, y, more)); inside.canvas.dispatchEvent(point('pointerup', x, y, more)); };
    click(0);
    click(1, { shiftKey: true });
    expect(got).toEqual([[0, false], [0, true]]);
    const { x, y } = at(0);
    inside.canvas.dispatchEvent(point('pointerdown', x, y));
    inside.canvas.dispatchEvent(point('pointermove', x + 30, y));
    inside.canvas.dispatchEvent(point('pointerup', x + 30, y));
    expect(got).toHaveLength(2);
  });
  it('rings the atoms selected, unless that is turned off', () => {
    const { v, prefs } = viewer();
    v.show(water(), 'Water', () => {});
    const rings = () => arcs.filter((a) => a.stroke === '#0b7285').length;
    arcs.length = 0;
    v.mark(new Set([0]));
    expect(rings()).toBe(1);
    prefs.mark = false;
    arcs.length = 0;
    v.draw();
    expect(rings()).toBe(0);
  });
  it('Appearance hides the hydrogens, keeps those on heteroatoms, and is saved', () => {
    const { v, inside, save } = viewer();
    v.show(water(), 'Water', () => {});
    button('Appearance ▾').click();
    const hydrogens = q<HTMLSelectElement>('.v3d-look select');
    hydrogens.value = 'none';
    hydrogens.dispatchEvent(new Event('change'));
    expect(inside.spots.map((s) => s.i)).toEqual([0]);
    hydrogens.value = 'polar';
    hydrogens.dispatchEvent(new Event('change'));
    expect(inside.spots).toHaveLength(3);
    expect(save).toHaveBeenCalledTimes(2);
  });
  it('comes back to a structure with what Full Search found for it', async () => {
    const { v } = viewer(), more = { ...water(), conformers: [water().conformers[0], { ...water().conformers[0], energy: 2 }], method: 'Full' };
    v.show(water(), 'Water', () => {}, undefined, { key: 'a', quiet: true });
    (v as unknown as { results: Record<string, Model3d>; tier: string }).results.search = more;
    (v as unknown as { tier: string }).tier = 'search';
    (v as unknown as { keep(): void }).keep();
    v.show(water(), 'Other', () => {}, undefined, { key: 'b', quiet: true });
    expect(q('.v3d-list tbody').children).toHaveLength(1);
    v.show(water(), 'Water', () => {}, undefined, { key: 'a', quiet: true });
    expect(q('.v3d-list tbody').children).toHaveLength(2);
  });
  it('Full Search asked for one structure is not run once the window shows another', async () => {
    const { v } = viewer(), search = vi.fn();
    v.tools = { search, stop: () => {}, prefs: {}, saveFiles: vi.fn() } as never;
    v.show(water(), 'Water', () => {}, undefined, { key: 'a', quiet: true });
    document.querySelector<HTMLButtonElement>('.viewer3d [data-tier="search"]')!.click();
    await new Promise((done) => setTimeout(done));
    expect(document.querySelector('dialog')!.textContent).toContain('Full Search');
    // (the selection made just before the click is caught up with while the dialog is open)
    v.show(water(1), 'Other', () => {}, undefined, { key: 'b', quiet: true });
    [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Search')!.click();
    await new Promise((done) => setTimeout(done));
    expect(search).not.toHaveBeenCalled();
    expect(v.working).toBe(false);
  });
  it('a bond as white as the background has an edge, and the others have none', () => {
    const { v, prefs, inside } = viewer(), strokes: string[] = [];
    const ctx = new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : k === 'stroke' ? () => strokes.push(String(t.strokeStyle)) : () => ({ width: 0, addColorStop() {} })), set: (t, k: string, x) => { t[k] = x; return true; } });
    inside.canvas.getContext = (() => ctx) as never;
    v.show(water(), 'Water', () => {});
    for (const style of ['ball-stick', 'sticks', 'wire'] as const) for (const background of ['white', 'gray', 'black'] as const) {
      prefs.style = style;
      prefs.background = background;
      strokes.length = 0;
      v.draw();
      // (two O-H bonds: each hydrogen's half, and under it its edge on white only)
      expect(strokes.filter((c) => c === '#7d8794'), `${style} on ${background}`).toHaveLength(background === 'white' ? 2 : 0);
      expect(strokes.filter((c) => c === '#ffffff').length).toBeGreaterThanOrEqual(2);
    }
  });
  it('Compact View puts the controls away, keeps the model its size, and marks a caution', () => {
    const { v, prefs, save } = viewer(), el = q('.viewer3d');
    v.show({ ...water(), otherHand: true }, 'Water', () => {});
    // (the controls take 90 px under a model 250 px tall)
    const compact = () => el.classList.contains('v3d-compact');
    Object.defineProperty(el, 'offsetHeight', { get: () => parseFloat(el.style.height) });
    Object.defineProperty(q('.v3d-stage'), 'offsetHeight', { get: () => Math.max(0, parseFloat(el.style.height) - (compact() ? 60 : 150)) });
    button('Compact View').click();
    expect([compact(), prefs.compact, prefs.h]).toEqual([true, true, 310]);
    expect(save).toHaveBeenCalled();
    expect(q('.v3d-warn').hidden).toBe(false);
    expect(q('.v3d-warn').title).toContain(q('.v3d-note').textContent!.trim());
    q('.v3d-warn').click();
    expect([compact(), prefs.h]).toEqual([false, 400]);
    v.show(water(), 'Water', () => {});
    expect(q('.v3d-warn').hidden).toBe(true);
    // (in a window too low for the rows, the model is what there was of it: still back where it was)
    prefs.h = 260;
    el.style.height = '260px';
    button('Compact View').click();
    expect(prefs.h).toBe(220);
    button('Compact View').click();
    expect(prefs.h).toBe(310);
    // (shapes that were never relaxed are a caution too, which the line under the model says)
    v.show({ ...water(), method: NOT_RELAXED }, 'Water', () => {});
    expect(q('.v3d-warn').title).toMatch(/not relaxed/);
  });
  it('says why the better engine was not used', () => {
    const { v } = viewer();
    v.show({ ...water(), unrefined: 'The engine doesn\'t cover this structure: it is a radical.' }, 'Water', () => {});
    expect(q('.v3d-note').textContent).toContain('it is a radical');
  });
});

describe('a floating box resized by its edges', () => {
  it('moves the edge dragged, keeps the one across from it, and stops at the least size', () => {
    const box = new FloatBox('T', () => {}), done = vi.fn();
    box.resizable({ w: 200, h: 150 }, done);
    const rect = { left: 300, top: 200, width: 400, height: 300 };
    box.el.getBoundingClientRect = () => {
      const s = box.el.style, left = parseFloat(s.left) || rect.left, top = parseFloat(s.top) || rect.top, width = parseFloat(s.width) || rect.width, height = parseFloat(s.height) || rect.height;
      return { left, top, width, height, right: left + width, bottom: top + height } as DOMRect;
    };
    const drag = (edge: string, dx: number, dy: number) => { const g = box.el.querySelector(`.fb-grip-${edge}`)!; g.dispatchEvent(point('pointerdown', 0, 0)); g.dispatchEvent(point('pointermove', dx, dy)); g.dispatchEvent(point('pointerup', dx, dy)); return box.el.getBoundingClientRect(); };
    expect(drag('w', -50, 0)).toMatchObject({ left: 250, right: 700, width: 450 });
    expect(drag('nw', 900, 900)).toMatchObject({ right: 700, bottom: 500, width: 200, height: 150 });
    expect(done).toHaveBeenLastCalledWith(200, 150);
  });
});

describe('a pane pinned at the right side', () => {
  afterEach(() => { vi.unstubAllGlobals(); document.querySelector('main')?.remove(); });
  it('stays right under the ribbon when the ribbon gets taller or is folded', () => {
    const watched = new Map<Element, () => void>();
    vi.stubGlobal('ResizeObserver', class { constructor(private f: () => void) {} observe(el: Element) { watched.set(el, this.f); } disconnect() { for (const [el, f] of watched) if (f === this.f) watched.delete(el); } });
    let top = 120;
    const side = document.createElement('main');
    side.getBoundingClientRect = () => ({ top }) as DOMRect;
    document.body.append(side);
    const box = new FloatBox('Pane', () => {});
    box.show();
    box.dock(true);
    expect(box.el.style.top).toBe('120px');
    for (top of [180, 60]) { watched.get(side)!(); expect(box.el.style.top).toBe(`${top}px`); }
    // (unpinned, it is where it was left)
    box.dock(false);
    expect(watched.has(side)).toBe(false);
  });
});

describe('following the selection', () => {
  const main = readFileSync('src/main.ts', 'utf8');
  /** follow3d, run with stand-ins for the app round it. */
  function following(d: Doc) {
    const at = main.indexOf('const page3d = '), src = main.slice(at, main.indexOf('\n}\n', main.indexOf('function follow3d(asked')) + 3);
    const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const s = {
      doc: d, editor: { sel: { atoms: new Set<number>(), bonds: new Set<number>() }, lastEdited: null as number | null },
      viewer3d: { open: true, working: false, page: vi.fn(), showProblem: vi.fn() }, view3dPrefs: { follow: true }, view3dBtn: { setAttribute: vi.fn() }, WHY: { model3d: 'Select a structure.' }, shapes3d: { stop: vi.fn() }, drawnAtomIds, repeatGroups, withoutIonBrackets,
      shown3d: null as { in: object; ids: number[] } | null, shows: [] as number[], mark3d: vi.fn(),
    };
    const show = (_f: boolean, root: number) => { s.shows.push(root); s.shown3d = { in: s.doc.contentsKey, ids: [...s.doc.fragmentOf(root)] }; };
    const make = new Function('s', 'show3dModel', `with (s) { ${js}; return { follow3d, page3d }; }`) as (x: typeof s, f: typeof show) => { follow3d: (asked?: boolean) => void; page3d: { at: number } };
    return { s, ...make(s, show) };
  }
  /** Square repeat brackets round the middle of a chain, labeled to repeat three times; the labeled bracket's id. A bond crosses each bracket, so CH3-[CH2]3-CH3 is pentane and the brackets taken off leave propane. */
  const bracketsRound = (d: Doc, chainIds: number[]): number => {
    const ids = chainIds.slice(1, -1);
    const xs = ids.map((id) => d.atoms.get(id)!.x), ys = ids.map((id) => d.atoms.get(id)!.y);
    const x1 = Math.min(...xs) - 6, x2 = Math.max(...xs) + 6, y1 = Math.min(...ys) - 14, y2 = Math.max(...ys) + 14;
    let right = 0;
    d.edit('b', () => {
      d.addShape({ kind: 'bracket', bracket: 'square', x1, y1: y2, x2: x1, y2: y1 });
      right = d.addShape({ kind: 'bracket', bracket: 'square', x1: x2, y1, x2, y2, repeat: '3' }).id;
    });
    return right;
  };
  const three = () => { const d = new Doc(); const a = chain(0, 0, 3, d).ids, b = chain(0, 90, 2, d).ids; return { d, a, b }; };

  it('shows the structure selected, and goes through several', () => {
    const { d, a, b } = three(), { s, follow3d, page3d } = following(d);
    s.editor.sel.atoms = new Set([a[1]]);
    follow3d();
    s.editor.sel.atoms = new Set([...a, ...b]);
    follow3d();
    page3d.at += 1;
    follow3d(true);
    page3d.at += 1;
    follow3d(true);
    expect(s.shows).toEqual([a[1], a[0], b[0], a[0]]);
    expect(s.viewer3d.page).toHaveBeenLastCalledWith(0, 2);
    // (a bond alone is its structure)
    s.editor.sel = { atoms: new Set(), bonds: new Set([[...d.bonds.keys()].at(-1)!]) };
    follow3d();
    expect(b).toContain(s.shows.at(-1));
  });
  it('with nothing selected keeps the one showing, until another is drawn', () => {
    const { d, a, b } = three(), { s, follow3d } = following(d);
    s.editor.sel.atoms = new Set([a[0]]);
    follow3d();
    s.editor.sel.atoms = new Set();
    follow3d();
    expect(s.shows.at(-1)).toBe(a[0]);
    s.editor.lastEdited = b[0];
    follow3d();
    expect(s.shows.at(-1)).toBe(b[0]);
    // (and when the same atom is changed again after another was selected)
    s.editor.sel.atoms = new Set([a[0]]);
    follow3d();
    s.editor.sel.atoms = new Set();
    follow3d();
    expect(s.shows.at(-1)).toBe(a[0]);
    d.edit('o', () => d.updateBond([...d.bonds.keys()].at(-1)!, { order: 2 }));
    follow3d();
    expect(s.shows.at(-1)).toBe(b[0]);
  });
  it('an edit brings its structure back whichever tool made it', () => {
    const { d, a, b } = three(), { s, follow3d } = following(d);
    const showing = (id: number) => { s.editor.sel.atoms = new Set([id]); follow3d(); s.editor.sel.atoms = new Set(); follow3d(); expect(s.shows.at(-1)).toBe(id); };
    // (b was drawn last, and a tool that doesn't say which atom it changed is used on a)
    s.editor.lastEdited = b[0];
    showing(b[0]);
    d.edit('n', () => d.updateAtom(a[1], { z: 7 }));
    follow3d();
    expect(a).toContain(s.shows.at(-1));
    // (erasing an atom of a, and a charge on the atom edited last)
    showing(b[0]);
    d.edit('x', () => d.removeAtom(a[2]));
    follow3d();
    expect(a).toContain(s.shows.at(-1));
    showing(a[0]);
    d.edit('c', () => d.updateAtom(b[0], { charge: 1 }));
    follow3d();
    expect(s.shows.at(-1)).toBe(b[0]);
    // (one only moved isn't edited)
    d.edit('m', () => d.updateAtom(b[0], { x: 300 }));
    showing(a[0]);
    d.edit('m', () => d.updateAtom(b[0], { x: 320 }));
    follow3d();
    expect(s.shows.at(-1)).toBe(a[0]);
  });
  it('a structure with no model to show is still the one followed', () => {
    const { d, a, b } = three(), { s, follow3d } = following(d);
    s.editor.lastEdited = a[0];
    follow3d(true);
    d.edit('x', () => d.removeAtom(b[1]));
    follow3d();
    expect(s.shows.at(-1)).toBe(b[0]);
    // (too large to build unasked: Build Model, or a move, is still about it)
    s.shown3d = null;
    follow3d(true);
    expect(s.shows.at(-1)).toBe(b[0]);
  });
  it('brings in a structure whose repeat group is made to repeat another number of times (coordinators #3075)', () => {
    const { d, a, b } = three();
    const group = bracketsRound(d, a);
    const { s, follow3d } = following(d);
    // (the second structure showing, with nothing selected and an atom of it drawn last)
    s.editor.sel.atoms = new Set([b[0]]);
    s.editor.lastEdited = b[0];
    follow3d();
    s.editor.sel.atoms = new Set();
    follow3d();
    expect(s.shows.at(-1)).toBe(b[0]);
    // (the FIRST structure's group made to repeat four times instead of three: no atom of it was
    // touched, and its atoms and bonds are the same ones, but the compound is heptane, not pentane)
    d.edit('n', () => d.updateShape(group, { repeat: '4' }));
    follow3d();
    expect(a).toContain(s.shows.at(-1));
    // (nothing changed since: the window stays on it)
    follow3d();
    expect(a).toContain(s.shows.at(-1));
  });
  it('stays on the structure showing when another slide with its own repeat groups is looked at and left (coordinators #3075)', () => {
    const { d, a, b } = three();
    bracketsRound(d, a);
    const { s, follow3d } = following(d);
    s.editor.sel.atoms = new Set([b[0]]);
    s.editor.lastEdited = b[0];
    follow3d();
    s.editor.sel.atoms = new Set();
    follow3d();
    expect(s.shows.at(-1)).toBe(b[0]);
    // (another slide, with a bracketed structure of its own and nothing selected, and then this one again)
    const other = three();
    // (its own brackets, drawn after another shape, so that their ids are not the first drawing's)
    other.d.edit('x', () => other.d.addShape({ kind: 'bracket', bracket: 'curly', x1: 200, y1: 10, x2: 200, y2: -10 }));
    bracketsRound(other.d, other.a);
    s.doc = other.d;
    s.editor.lastEdited = null;
    follow3d();
    s.doc = d;
    s.editor.lastEdited = b[0];
    follow3d();
    expect(s.shows.at(-1)).toBe(b[0]);
  });
  it('says to select a structure on an empty page, and waits while a search runs or following is off', () => {
    const { s, follow3d } = following(new Doc());
    follow3d();
    expect(s.viewer3d.showProblem).toHaveBeenCalledWith('3-D Model', 'Select a structure.');
    // (a build of the structure deleted isn't left running)
    expect(s.shapes3d.stop).toHaveBeenCalled();
    const { d, a } = three(), on = following(d);
    on.s.editor.sel.atoms = new Set(a);
    on.s.viewer3d.working = true;
    on.follow3d(true);
    on.s.viewer3d.working = false;
    on.s.view3dPrefs.follow = false;
    on.follow3d();
    expect(on.s.shows).toEqual([]);
    on.follow3d(true);
    expect(on.s.shows).toEqual([a[0]]);
  });

  /** The window's whole part of main.ts, run with a window and a source of shapes that note what they are asked. */
  function app(d: Doc) {
    const src = main.slice(main.indexOf('function compoundKey('), main.indexOf('\n}\n', main.indexOf('async function show3dModel(')) + 3)
      .replace("await import('./ui/viewer3d')", 'viewerModule');
    const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const builds: { mb: string; done: (m: Model3d) => void; fail: (e: Error) => void }[] = [], marks: number[][] = [], said: string[] = [], shown: unknown[] = [];
    class View {
      open = false; working = false; run = 0; onPickAtom: (i: number, add: boolean) => void = () => {};
      page = vi.fn(); shownAs: (() => unknown[]) | null = null; showFirst = vi.fn(); close = vi.fn();
      showBusy() { this.open = true; return ++this.run; }
      waiting(n: number) { return n === this.run; }
      show(m: unknown, _t: string, _p: unknown, drawn: () => unknown[]) { this.run++; shown.push(m); this.shownAs = drawn; }
      action?: { label: string; run: () => void };
      showProblem(_t: string, text: string, action?: { label: string; run: () => void }) { this.open = true; this.run++; this.action = action; said.push(text); }
      mark(on: Set<number>) { marks.push([...on]); }
    }
    const s = {
      doc: d, editor: { sel: { atoms: new Set<number>(), bonds: new Set<number>() }, lastEdited: null as number | null, locked: false, lockHolds() { return this.locked; }, pickableAtom() { return !this.locked; }, selectThese(sel: { atoms: Set<number> }) { this.sel.atoms = sel.atoms; } },
      viewerModule: { Viewer3d: View }, viewer3d: null as View | null, view3dPrefs: { follow: true }, view3dBtn: { setAttribute: () => {} }, WHY: { model3d: 'Select a structure.' },
      shapes3d: { build: (mb: string) => new Promise<Model3d>((done, fail) => builds.push({ mb, done, fail })), stop: vi.fn() },
      drawnAtomIds, drawnOutMolfile, partAromatic, hasNumbered, POLYMER_SHAPE, REPEAT_LEFT_SHAPE, readMolfile, unplaced, repeatGroups, withoutIonBrackets, LOCKED_WHY: 'Structures are locked.', sameDrawing: () => ({ left: () => false }), conformerTools: () => ({}), flash: vi.fn(), storeSettings: () => {},
    };
    const run = new Function('s', `with (s) { ${js}; return { follow3d, follow3dSoon, command3d, window3d, mark3d, compoundKey }; }`)(s) as { follow3dSoon: () => void; command3d: () => void; compoundKey: (ids: Iterable<number>) => string; follow3d: (asked?: boolean) => void; window3d: () => Promise<View>; mark3d: () => void };
    return { s, builds, marks, said, shown, ...run };
  }
  const later = () => new Promise((r) => setTimeout(r));

  it('another atom of the same structure rings that atom, and builds nothing again', async () => {
    const { d, ids } = chain(0, 0, 4), { s, builds, marks, shown, follow3d, window3d } = app(d);
    await window3d();
    s.editor.sel.atoms = new Set([ids[0]]);
    follow3d(true);
    await later();
    builds[0].done(water());
    await later();
    expect(shown).toHaveLength(1);
    for (const id of [ids[3], ids[2], ids[1]]) { s.editor.sel.atoms = new Set([id]); follow3d(); await later(); expect(marks.at(-1)).toEqual([ids.indexOf(id)]); }
    expect(builds).toHaveLength(1);
    // (and an atom clicked in the model is that one in the drawing)
    s.viewer3d!.onPickAtom(3, false);
    expect([...s.editor.sel.atoms]).toEqual([ids[3]]);
  });
  it('a structure selected while another is built is the one shown', async () => {
    const d = new Doc(), a = chain(0, 0, 3, d).ids, b = chain(0, 90, 4, d).ids, { s, builds, shown, follow3d, window3d } = app(d);
    await window3d();
    s.editor.sel.atoms = new Set([a[0]]);
    follow3d(true);
    await later();
    s.editor.sel.atoms = new Set([b[0]]);
    follow3d(true);
    await later();
    const first = water(), second = water(1);
    builds[1].done(second);
    await later();
    builds[0].done(first);
    await later();
    expect(shown).toEqual([second]);
  });
  it('a structure that can\'t be built is tried once, not at every change of the selection', async () => {
    const { d, ids } = chain(0, 0, 3), { s, builds, said, follow3d, window3d } = app(d);
    await window3d();
    s.editor.sel.atoms = new Set([ids[0]]);
    follow3d(true);
    await later();
    builds[0].fail(new Error('No shape fits.'));
    await later();
    expect(said).toEqual(['No shape fits.']);
    s.editor.sel.atoms = new Set([ids[1]]);
    follow3d();
    await later();
    expect(builds).toHaveLength(1);
  });
  it('a group drawn as a label is ringed and picked as a whole', async () => {
    // (Ph: six carbons drawn as one label, on a methyl)
    const { d, ids } = chain(0, 0, 2), { s, builds, marks, follow3d, window3d } = app(d);
    d.edit('l', () => d.updateAtom(ids[1], { label: 'Ph' }));
    await window3d();
    s.editor.sel.atoms = new Set([ids[1]]);
    follow3d(true);
    await later();
    builds[0].done(water());
    await later();
    expect(marks.at(-1)).toHaveLength(6);
    s.editor.sel.atoms = new Set();
    s.viewer3d!.onPickAtom(marks.at(-1)!.at(-1)!, false);
    expect([...s.editor.sel.atoms]).toEqual([ids[1]]);
  });
  it('two labels side by side each keep their own atoms', async () => {
    // (hexane, drawn CH3-CH2CH2-CH2CH2-CH3: each label's far carbon is bonded to the next label)
    const { d, ids } = chain(0, 0, 4), { s, builds, marks, follow3d, window3d } = app(d);
    d.edit('l', () => { for (const id of ids.slice(1, 3)) d.updateAtom(id, { label: 'CH2CH2' }); });
    await window3d();
    s.editor.sel.atoms = new Set([ids[1]]);
    follow3d(true);
    await later();
    builds[0].done(water());
    await later();
    const first = marks.at(-1)!;
    s.editor.sel.atoms = new Set([ids[2]]);
    s.viewer3d!.onPickAtom(marks.at(-1)![0], false);
    expect([...s.editor.sel.atoms]).toEqual([ids[1]]);
    s.editor.sel.atoms = new Set([ids[2]]);
    follow3d();
    await later();
    expect([first.length, marks.at(-1)!.length]).toEqual([2, 2]);
    expect(first.filter((i) => marks.at(-1)!.includes(i))).toEqual([]);
  });
  it('an atom clicked in the model is not selected through Lock Structures', async () => {
    const { d, ids } = chain(0, 0, 3), { s, builds, follow3d, window3d } = app(d);
    await window3d();
    s.editor.sel.atoms = new Set([ids[0]]);
    follow3d(true);
    await later();
    builds[0].done(water());
    await later();
    s.editor.sel.atoms = new Set();
    s.editor.locked = true;
    s.viewer3d!.onPickAtom(1, false);
    expect([...s.editor.sel.atoms]).toEqual([]);
    expect(s.flash).toHaveBeenCalledWith('Structures are locked.');
  });
  it('Reset View turns the model as the drawing stands then, not as it stood when it was built', async () => {
    const { d, ids } = chain(0, 0, 3), { s, builds, follow3d, follow3dSoon, window3d } = app(d);
    await window3d();
    s.editor.sel.atoms = new Set([ids[0]]);
    follow3d(true);
    await later();
    builds[0].done(water());
    await later();
    d.edit('m', () => d.updateAtom(ids[2], { x: 99, y: 7 }));
    expect(s.viewer3d!.shownAs!()[2]).toEqual({ x: 99, y: 7 });
    // (also with another drawing showing by then, as it was last seen)
    follow3dSoon();
    s.doc = new Doc();
    expect(s.viewer3d!.shownAs!()[2]).toEqual({ x: 99, y: 7 });
    s.doc = d;
    d.undo();
    expect(s.viewer3d!.shownAs!()[2]).toEqual({ x: d.atoms.get(ids[2])!.x, y: d.atoms.get(ids[2])!.y });
    expect(s.viewer3d!.shownAs!()[2]).not.toEqual({ x: 99, y: 7 });
  });
  /** Square repeat brackets round these atoms, with this count on the labeled bracket; its id. */
  const brackets = (d: Doc, ids: number[], repeat: string): number => {
    const xs = ids.map((id) => d.atoms.get(id)!.x), ys = ids.map((id) => d.atoms.get(id)!.y);
    const x1 = Math.min(...xs) - 6, x2 = Math.max(...xs) + 6, y1 = Math.min(...ys) - 12, y2 = Math.max(...ys) + 12;
    let right = 0;
    d.edit('b', () => {
      d.addShape({ kind: 'bracket', bracket: 'square', x1, y1: y2, x2: x1, y2: y1 });
      right = d.addShape({ kind: 'bracket', bracket: 'square', x1: x2, y1, x2, y2, repeat }).id;
    });
    return right;
  };

  it.each(['n', '4-6'])('says a polymer (%s) has no one 3-D shape, instead of building one unit of it', async (repeat) => {
    const { d, ids } = chain(0, 0, 3), { s, builds, said, follow3d, window3d } = app(d);
    brackets(d, ids.slice(0, 2), repeat);
    await window3d();
    s.editor.sel.atoms = new Set([ids[0]]);
    follow3d(true);
    await later();
    // (its drawn atoms are propane's, which is another compound)
    expect(builds).toEqual([]);
    expect(said.at(-1)).toBe(POLYMER_SHAPE);
  });

  it('does not take a count changed while the window was shut for the newest change when it opens again', async () => {
    const d = new Doc(), a = chain(0, 0, 3, d).ids, b = chain(0, 90, 4, d).ids;
    const group = brackets(d, a.slice(0, 2), '3');
    const { s, builds, follow3d, follow3dSoon, window3d } = app(d);
    const v = await window3d();
    s.editor.sel.atoms = new Set([a[0]]);
    follow3d(true);
    await later();
    builds[0].done(water());
    await later();
    // (the window shut; the count changed, and then another structure drawn on)
    v.open = false;
    s.editor.sel.atoms = new Set();
    d.edit('n', () => d.updateShape(group, { repeat: '4' }));
    follow3dSoon();
    d.edit('m', () => d.updateAtom(b[3], { x: 99, y: 7 }));
    s.editor.lastEdited = b[3];
    follow3dSoon();
    // (open again: the structure drawn on last, not the one whose count changed before it)
    v.open = true;
    follow3d();
    await later();
    expect(readMolfile(builds.at(-1)!.mb)!.atoms).toHaveLength(4);
  });

  it('the 3-D Model command shows the structure of a selected bond, and goes through several', async () => {
    const d = new Doc(), a = chain(0, 0, 3, d).ids, b = chain(0, 90, 4, d).ids, { s, builds, command3d, window3d } = app(d);
    const v = await window3d();
    s.editor.lastEdited = b[0];
    s.editor.sel.bonds = new Set([d.bondBetween(a[0], a[1])!.id]);
    command3d();
    await later();
    expect(readMolfile(builds[0].mb)!.atoms).toHaveLength(3);
    expect(v.page).toHaveBeenLastCalledWith(0, 1);
    // (also while a search runs, which gives way to it)
    v.working = true;
    s.editor.sel = { ...s.editor.sel, atoms: new Set([b[0], a[0]]), bonds: new Set() };
    command3d();
    await later();
    expect(readMolfile(builds[1].mb)!.atoms).toHaveLength(4);
    expect(v.page).toHaveBeenLastCalledWith(0, 2);
  });
  it('a structure deleted while it is built is not built on, also when not following', async () => {
    const { d, ids } = chain(0, 0, 3), { s, said, follow3d, follow3dSoon, window3d } = app(d);
    await window3d();
    s.editor.sel.atoms = new Set([ids[0]]);
    follow3d(true);
    await later();
    s.view3dPrefs.follow = false;
    s.editor.sel.atoms = new Set();
    d.edit('x', () => { for (const id of ids) d.removeAtom(id); });
    follow3dSoon();
    expect(s.shapes3d.stop).toHaveBeenCalled();
    expect(said).toEqual(['Select a structure.']);
    // (and no arrows to structures that are gone)
    expect(s.viewer3d!.page).toHaveBeenLastCalledWith(0, 1);
  });
  it('can be asked for with only a bond selected', () => {
    const nothing = { structure: false, bonds: 0 } as Picked;
    expect(whyNot('model-3d', { ...nothing, bonds: 1 })).toBeNull();
    expect(whyNot('model-3d', nothing)).toBe(WHY.model3d);
  });
  it('the 3-D Model command opens the window for several structures when the first has no model', async () => {
    const d = new Doc(), a = chain(0, 0, 3, d).ids, b = chain(0, 90, 4, d).ids, { s, builds, said, command3d, follow3d } = app(d);
    d.edit('r', () => d.updateAtom(a[2], { label: 'R' }));
    s.editor.sel.atoms = new Set([a[0], b[0]]);
    command3d();
    await later();
    expect(said).toHaveLength(1);
    expect(said[0]).toMatch(/R groups/);
    expect(s.viewer3d!.page).toHaveBeenLastCalledWith(0, 2);
    s.editor.sel.atoms = new Set([b[0]]);
    follow3d();
    await later();
    expect(builds).toHaveLength(1);
    // (nor does it close when the first one's model can't be built)
    s.editor.sel.atoms = new Set([b[0], a[0]]);
    command3d();
    await later();
    builds.at(-1)!.fail(new Error('No shape.'));
    await later();
    expect(said.at(-1)).toBe('No shape.');
    expect(s.viewer3d!.close).not.toHaveBeenCalled();
    expect(s.viewer3d!.page).toHaveBeenLastCalledWith(0, 2);
  });
  it('Build Model builds the structure it is about, not one edited since', async () => {
    const d = new Doc(), a = chain(0, 0, 90, d).ids, b = chain(0, 90, 4, d).ids, { s, builds, follow3d, window3d } = app(d);
    await window3d();
    s.editor.sel.atoms = new Set([a[0]]);
    follow3d(true);
    await later();
    expect(builds).toHaveLength(0);
    expect(s.viewer3d!.action!.label).toBe('Build Model');
    s.view3dPrefs.follow = false;
    s.editor.sel.atoms = new Set();
    d.edit('n', () => d.updateAtom(b[0], { z: 7 }));
    s.viewer3d!.action!.run();
    await later();
    expect(builds.map((x) => readMolfile(x.mb)!.atoms.length)).toEqual([90]);
  });
  it('3-D Model follows the edits made after it, and none from before', async () => {
    const d = new Doc(), a = chain(0, 0, 3, d).ids, b = chain(0, 90, 4, d).ids, { s, builds, command3d, follow3d } = app(d);
    s.editor.lastEdited = b[0];
    command3d();
    await later();
    d.edit('x', () => d.removeAtom(a[2]));
    follow3d();
    await later();
    expect(builds.map((x) => readMolfile(x.mb)!.atoms.length)).toEqual([4, 2]);
  });
  it('a structure deleted or changed while the window first loads is not shown as it was', async () => {
    const { d, ids } = chain(0, 0, 3), { s, builds, command3d } = app(d);
    s.editor.sel.atoms = new Set([ids[0]]);
    command3d();
    d.edit('x', () => d.removeAtom(ids[2]));
    await later();
    expect(builds.map((b) => readMolfile(b.mb)!.atoms.length)).toEqual([2]);
    const gone = chain(0, 0, 3), other = app(gone.d);
    other.s.editor.sel.atoms = new Set([gone.ids[0]]);
    other.command3d();
    gone.d.edit('x', () => { for (const id of gone.ids) gone.d.removeAtom(id); });
    await later();
    expect(other.builds).toHaveLength(0);
    expect(other.s.flash).toHaveBeenCalledWith('Select a structure.', undefined);
  });
  it('a model kept after its structure is deleted keeps the way it was turned', async () => {
    const { d, ids } = chain(0, 0, 3), { s, builds, follow3d, follow3dSoon, window3d } = app(d);
    await window3d();
    s.editor.sel.atoms = new Set([ids[0]]);
    follow3d(true);
    await later();
    builds[0].done(water());
    await later();
    const was = s.viewer3d!.shownAs!();
    // (an atom of it deleted has no place, so a click on it in the model finds the next one)
    d.edit('x', () => d.removeAtom(ids[2]));
    expect(s.viewer3d!.shownAs!()).toEqual([was[0], was[1], null]);
    s.view3dPrefs.follow = false;
    d.edit('x', () => { for (const id of ids) d.removeAtom(id); });
    follow3dSoon();
    expect(was[0]).not.toBeNull();
    expect(s.viewer3d!.shownAs!()).toEqual(was);
  });
  it('a radical is another compound than the one modeled, and a wedge drawn from its other end is not', () => {
    const { d, ids } = chain(0, 0, 3), { compoundKey } = app(d), was = compoundKey(ids);
    d.edit('r', () => d.updateAtom(ids[2], { radical: 'doublet' }));
    expect(compoundKey(ids)).not.toBe(was);
    d.edit('r', () => d.updateAtom(ids[2], { radical: undefined }));
    expect(compoundKey(ids)).toBe(was);
    const b = [...d.bonds.values()][0], [a1, a2] = [b.a1, b.a2];
    d.edit('w', () => d.updateBond(b.id, { a1: a2, a2: a1, display: 'wedge' }));
    expect(compoundKey(ids)).toBe(was);
    // (a dative bond's direction is chemistry: which atom gives the pair)
    d.edit('w', () => d.updateBond(b.id, { display: 'dative' }));
    const given = compoundKey(ids);
    d.edit('w', () => d.updateBond(b.id, { a1, a2 }));
    expect(compoundKey(ids)).not.toBe(given);
  });
  it('asks before it builds a big structure, counting what its labels hold', async () => {
    const d = new Doc(), { ids } = chain(0, 0, 15, d), { s, builds, said, follow3d, window3d } = app(d);
    // (fourteen phenyls on a chain of fifteen: 99 carbons, 29 drawn)
    d.edit('l', () => { for (const id of ids.slice(1)) { const a = d.atoms.get(id)!; d.addBond(id, d.addAtom(a.x, a.y + 14.4, 6, { label: 'Ph' }).id); } });
    await window3d();
    s.editor.sel.atoms = new Set([ids[0]]);
    follow3d(true);
    await later();
    expect(builds).toHaveLength(0);
    expect(said[0]).toMatch(/large structure/);
  });

  // Lows left by the outside review of the window's following (coordinators #3076).
  it('Build Model builds its own structure, not one selected since', async () => {
    const d = new Doc(), a = chain(0, 0, 90, d).ids, b = chain(0, 90, 4, d).ids, { s, builds, follow3d, window3d } = app(d);
    await window3d();
    s.editor.sel.atoms = new Set([a[0]]);
    follow3d(true);
    await later();
    expect(s.viewer3d!.action!.label).toBe('Build Model');
    // (the other structure selected while the button stands there, with the window not following)
    s.view3dPrefs.follow = false;
    s.editor.sel.atoms = new Set([b[0]]);
    s.viewer3d!.action!.run();
    await later();
    expect(builds.map((x) => readMolfile(x.mb)!.atoms.length)).toEqual([90]);
  });
  it('brings a structure in when its brackets are erased right after 3-D Model was asked for', async () => {
    const d = new Doc(), a = chain(0, 0, 5, d).ids, b = chain(0, 90, 2, d).ids, { s, builds, follow3d, command3d } = app(d);
    const group = bracketsRound(d, a);
    s.editor.sel.atoms = new Set([b[0]]);
    command3d();
    await later();
    builds[0].done(water());
    await later();
    // (the brackets taken off the other structure, with nothing selected)
    s.editor.sel.atoms = new Set();
    d.edit('e', () => d.removeShape(group));
    follow3d();
    await later();
    expect(builds.map((x) => readMolfile(x.mb)!.atoms.length)).toEqual([2, 5]);
  });
  it('leaves the model showing when the structure edited is erased within the same moment', () => {
    const { d, a, b } = three(), { s, follow3d } = following(d);
    s.editor.sel.atoms = new Set([a[0]]);
    follow3d();
    s.editor.sel.atoms = new Set();
    follow3d();
    expect(s.shows.at(-1)).toBe(a[0]);
    // (the other structure drawn on and erased again before the window caught up)
    d.edit('n', () => d.updateAtom(b[1], { z: 7 }));
    d.edit('x', () => { for (const id of b) d.removeAtom(id); });
    follow3d();
    expect(s.shows.at(-1)).toBe(a[0]);
  });
  it('does not take what changed in another slide for a change here', () => {
    const { d, a, b } = three(), { s, follow3d } = following(d);
    s.editor.sel.atoms = new Set([a[0]]);
    follow3d();
    s.editor.sel.atoms = new Set();
    follow3d();
    expect(s.shows.at(-1)).toBe(a[0]);
    // (drawn on, then another slide looked at before the window caught up)
    d.edit('n', () => d.updateAtom(b[1], { z: 7 }));
    const other = three();
    s.doc = other.d;
    follow3d();
    s.doc = d;
    follow3d();
    expect(s.shows.at(-1)).toBe(a[0]);
  });
  it('brings a structure in when its repeat brackets are erased', () => {
    const { d, a, b } = three();
    const group = bracketsRound(d, a);
    const { s, follow3d } = following(d);
    s.editor.sel.atoms = new Set([b[0]]);
    s.editor.lastEdited = b[0];
    follow3d();
    s.editor.sel.atoms = new Set();
    follow3d();
    expect(s.shows.at(-1)).toBe(b[0]);
    // (the brackets taken off the first structure: it is propane now, not pentane)
    d.edit('e', () => d.removeShape(group));
    follow3d();
    expect(a).toContain(s.shows.at(-1));
  });

  it('shows the structure edited last when two are edited within the same moment', async () => {
    const d = new Doc(), a = chain(0, 0, 3, d).ids, b = chain(0, 90, 4, d).ids, { s, builds, follow3dSoon, follow3d, window3d } = app(d);
    await window3d();
    s.editor.sel.atoms = new Set([b[0]]);
    follow3d(true);
    await later();
    builds[0].done(water());
    await later();
    s.editor.sel.atoms = new Set();
    // (two tools one after the other, the second of which says nothing about the atom it changed)
    d.edit('x', () => d.updateAtom(b[1], { z: 7 }));
    s.editor.lastEdited = b[1];
    follow3dSoon();
    d.edit('y', () => d.updateAtom(a[1], { z: 8 }));
    follow3dSoon();
    await new Promise((r) => setTimeout(r, 300));
    await later();
    // (one catch-up, for the second tool's structure: the three-atom one, with the oxygen in it)
    expect(builds).toHaveLength(2);
    expect(builds.at(-1)!.mb).toContain(' O ');
    expect(readMolfile(builds.at(-1)!.mb)!.atoms.length).toBe(3);
  });

  it('follows a structure selected while the window first loads', async () => {
    const d = new Doc(), a = chain(0, 0, 3, d).ids, b = chain(0, 90, 4, d).ids, { s, builds, command3d } = app(d);
    s.editor.sel.atoms = new Set([a[0]]);
    command3d();
    // (chosen while the window's code is still loading: nothing else asks for it, since there was
    // no window to follow the selection with)
    s.editor.sel.atoms = new Set([b[0]]);
    for (let i = 0; i < 4; i++) await later();
    // (the four-carbon chain, not the three-carbon one)
    expect(builds.map((x) => readMolfile(x.mb)!.atoms.length)).toEqual([4]);
  });

  it('drops the R-group note when the R group is replaced while the window first loads', async () => {
    const d = new Doc(), a = chain(0, 0, 3, d).ids, b = chain(0, 90, 4, d).ids, { s, builds, said, command3d } = app(d);
    d.edit('r', () => d.updateAtom(a[2], { label: 'R' }));
    s.editor.sel.atoms = new Set([a[0], b[0]]);
    command3d();
    // (the R replaced with an atom while the window's code is still loading)
    d.edit('c', () => d.updateAtom(a[2], { label: undefined }));
    await later();
    await later();
    expect(said).toEqual([]);
    expect(builds).toHaveLength(1);
  });
});
