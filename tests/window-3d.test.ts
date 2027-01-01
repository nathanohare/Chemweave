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
import { toMolfile } from '../src/chem/molfile';
import { Doc } from '../src/model';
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
    expect(plain.unrefined).toBe("The engine doesn't cover this structure: it has a metal atom. These shapes are from MMFF94s+.");
    both.stop();
    expect(from.stop).toHaveBeenCalled();
    expect(engine.stop).toHaveBeenCalled();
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

describe('following the selection', () => {
  const main = readFileSync('src/main.ts', 'utf8');
  /** follow3d, run with stand-ins for the app round it. */
  function following(d: Doc) {
    const at = main.indexOf('const page3d = '), src = main.slice(at, main.indexOf('\n}\n', main.indexOf('function follow3d(asked')) + 3);
    const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const s = {
      doc: d, editor: { sel: { atoms: new Set<number>(), bonds: new Set<number>() }, lastEdited: null as number | null },
      viewer3d: { open: true, working: false, page: vi.fn(), showProblem: vi.fn() }, view3dPrefs: { follow: true }, view3dBtn: { setAttribute: vi.fn() }, WHY: { model3d: 'Select a structure.' },
      shown3d: null as { in: object; ids: number[] } | null, shows: [] as number[], mark3d: vi.fn(),
    };
    const show = (_f: boolean, root: number) => { s.shows.push(root); s.shown3d = { in: s.doc.contentsKey, ids: [...s.doc.fragmentOf(root)] }; };
    const make = new Function('s', 'show3dModel', `with (s) { ${js}; return { follow3d, page3d }; }`) as (x: typeof s, f: typeof show) => { follow3d: (asked?: boolean) => void; page3d: { at: number } };
    return { s, ...make(s, show) };
  }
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
  });
  it('says to select a structure on an empty page, and waits while a search runs or following is off', () => {
    const { s, follow3d } = following(new Doc());
    follow3d();
    expect(s.viewer3d.showProblem).toHaveBeenCalledWith('3-D Model', 'Select a structure.');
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
});
