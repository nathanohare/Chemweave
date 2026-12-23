// @vitest-environment jsdom
//
// A curved arrow dragged from the bond to a hydrogen that is only written in a label (BH4−), or onto such a hydrogen
// (H2O, NH4+, EtOH), draws that hydrogen, as mechanisms are drawn: a hydride reduction's arrow starts at the B–H bond and a
// deprotonation's ends on the H (P. H. Scudder, Electron Flow in Organic Chemistry, 2nd ed., 2013, chapters 3 and 7).

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { undrawnCount } from '../src/chem/undrawn-hydrogens';
import type { Vec } from '../src/geom';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
window.requestAnimationFrame = () => 0;
beforeAll(() => {
  const noop = () => undefined;
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
      : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : noop),
    set: () => true,
  });
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
});
beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ''; });

const L = new Doc().style.bondLength;
function open(doc: Doc) {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  document.body.append(host);
  host.append(scene, overlay);
  Object.assign(overlay, { setPointerCapture: () => undefined, releasePointerCapture: () => undefined, hasPointerCapture: () => false });
  const said: string[] = [], ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  ed.onNotice = (t: string) => { said.push(t); };
  const v = (ed as unknown as { r: { view: { scale: number; ox: number; oy: number } } }).r.view;
  v.scale = 4; v.ox = 0; v.oy = 0;
  const send = (type: string, p: Vec, alt = false, ctrl = false) => {
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: p.x * v.scale, clientY: p.y * v.scale, button: 0, buttons: type === 'pointerup' ? 0 : 1, altKey: alt, ctrlKey: ctrl });
    Object.assign(e, { pointerId: 1, pointerType: 'mouse' });
    overlay.dispatchEvent(e);
  };
  const drag = (a: Vec, b: Vec, rest: { start?: boolean; end?: Vec; alt?: boolean } = {}) => {
    send('pointermove', a, rest.alt);
    if (rest.start) vi.advanceTimersByTime(1000);
    send('pointerdown', a, rest.alt);
    send('pointermove', { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, rest.alt);
    if (rest.end) { send('pointermove', rest.end); vi.advanceTimersByTime(1000); }
    send('pointermove', b, rest.alt); send('pointerup', b, rest.alt);
  };
  return { ed, said, send, drag };
}
/** One atom at (100, 100) with carbons on it (angles, y down), and a hydroxide or a methyl cation two and a half bonds to its left. */
function scene(z: number, label: string | null, charge: number, on: number[] = [], other: [z: number, charge: number] = [8, -1]) {
  const doc = new Doc();
  const ids = doc.edit('build', () => {
    const a = doc.addAtom(100, 100, z, { label, charge });
    const cs = on.map((t) => { const c = doc.addAtom(100 + L * Math.cos((t * Math.PI) / 180), 100 + L * Math.sin((t * Math.PI) / 180), 6); doc.addBond(a.id, c.id, 1); return c.id; });
    return { a: a.id, cs, o: doc.addAtom(100 - 3 * L, 100, other[0], { charge: other[1] }).id };
  });
  const e = open(doc);
  e.ed.setTool('arrow-curved');
  return { doc, ...ids, ...e, at: (id: number): Vec => { const x = doc.atoms.get(id)!; return { x: x.x, y: x.y }; } };
}
const theArrow = (doc: Doc) => [...doc.arrows.values()][0];
const theH = (doc: Doc) => [...doc.atoms.values()].find((x) => x.z === 1 && !x.label);
const undoOne = (s: ReturnType<typeof scene>, label: string | null) => {
  s.doc.undo();
  expect([s.doc.arrows.size, !!theH(s.doc), s.doc.atoms.get(s.a)!.label]).toEqual([0, false, label]);
};

describe('an arrow from a bond to an undrawn hydrogen', () => {
  it.each<[string, number, string | null, number, number]>([['BH4−', 5, null, -1, 3], ['a typed BH4-', 5, 'BH4-', 0, 3], ['AlH4−', 13, 'AlH4-', 0, 3]])('%s, dragged from the atom itself', (_n, z, label, charge, left) => {
    const s = scene(z, label, charge, [], [6, 1]);
    s.drag(s.at(s.a), s.at(s.o));
    const h = theH(s.doc)!, r = theArrow(s.doc);
    expect(s.said).toEqual([]);
    expect(undrawnCount(s.doc, s.a)).toBe(left);
    expect(r.pin!.tail!.ref).toEqual(expect.arrayContaining([s.a, h.id]));
    expect(r.pin!.head!.ref).toEqual([s.o]);
    undoOne(s, label);
  });

  it('BH4−, dragged from the hydrogen shown above it', () => {
    const s = scene(5, null, -1, [], [6, 1]);
    s.send('pointermove', s.at(s.a));
    s.drag({ x: 100, y: 100 - L }, s.at(s.o));
    const h = theH(s.doc)!;
    expect([Math.round(h.x), Math.round(h.y)]).toEqual([100, Math.round(100 - L)]);
  });

  it('a carbon’s C–H bonds are offered only once the pointer has rested on it', () => {
    const quick = scene(6, null, 0, [30, 150], [6, 1]);
    quick.drag(quick.at(quick.a), quick.at(quick.o));
    expect(theH(quick.doc)).toBeUndefined();
    expect(quick.said.join()).toMatch(/rest the pointer on the atom/);
    const s = scene(6, null, 0, [30, 150], [6, 1]);
    s.drag(s.at(s.a), s.at(s.o), { start: true });
    expect(theArrow(s.doc).pin!.tail!.ref).toEqual(expect.arrayContaining([s.a, theH(s.doc)!.id]));
    expect(s.said).toEqual([]);
    undoOne(s, null);
  });

  it('an atom with a lone pair still starts from the pair', () => {
    const s = scene(8, null, 0, [30], [6, 1]);
    s.drag(s.at(s.a), s.at(s.o));
    expect(theH(s.doc)).toBeUndefined();
    expect(theArrow(s.doc).pin!.tail!.ref[0]).toBe(s.a);
  });

  it('clicked, then clicked through to its target, it is one undo step', () => {
    const s = scene(5, null, -1, [], [6, 1]);
    const click = (p: Vec) => { s.send('pointermove', p); s.send('pointerdown', p); s.send('pointerup', p); };
    click(s.at(s.a));
    click({ x: 100 - 1.6 * L, y: 100 - 1.2 * L });
    click(s.at(s.o));
    expect(theArrow(s.doc).pin!.tail!.ref).toEqual(expect.arrayContaining([s.a, theH(s.doc)!.id]));
    undoOne(s, null);
  });
});

describe('an arrow onto an undrawn hydrogen', () => {
  it.each<[string, number, string | null, number, number[], number]>([
    ['water', 8, null, 0, [], 1], ['H3O+', 8, null, 1, [], 2], ['a typed H3O+', 8, 'H3O+', 0, [], 2], ['NH4+', 7, null, 1, [], 3], ['HCl', 17, null, 0, [], 0], ['an alcohol', 8, null, 0, [30], 0], ['an ammonium', 7, null, 1, [30], 2],
    ['EtOH', 6, 'EtOH', 0, [], 0], ['HOAc', 6, 'HOAc', 0, [], 0], ['TsOH', 6, 'TsOH', 0, [], 0], ['H2SO4', 16, 'H2SO4', 0, [], 0],
  ])('%s', (_n, z, label, charge, on, left) => {
    const s = scene(z, label, charge, on);
    // (close by it the hydrogen is offered: the pointer is let go where it is shown)
    s.send('pointermove', s.at(s.o)); s.send('pointerdown', s.at(s.o)); s.send('pointermove', { x: 100 - 2 * L, y: 100 }); s.send('pointermove', s.at(s.a));
    const ghosts = (s.ed as unknown as { hydrogenKept: { ways: Vec[] }; hydrogenAtom: number });
    expect(ghosts.hydrogenAtom).toBe(s.a);
    const way = ghosts.hydrogenKept.ways[0], from = s.ed.measure().atomBoxes(s.doc.atoms.get(s.a)!), o = /OH$/.test(label ?? '') || label === 'HOAc' ? (from[1].x1 + from[1].x2) / 2 : null;
    const base = { x: o ?? 100, y: 100 }, to = { x: base.x + way.x * L, y: base.y + way.y * L };
    s.send('pointermove', to); s.send('pointerup', to);
    const h = theH(s.doc)!;
    expect(s.said).toEqual([]);
    expect(theArrow(s.doc).pin!.head!.ref[0]).toBe(h.id);
    expect(theArrow(s.doc).pin!.tail!.ref[0]).toBe(s.o);
    expect(s.doc.neighbors(h.id).map((x) => x.id)).toEqual([s.a]);
    // (sulfuric acid's second hydrogen, on the group OSO3H, isn't offered)
    expect(undrawnCount(s.doc, s.a)).toBe(left);
    undoOne(s, label);
  });

  it('let go on the O itself, or with Alt held, it draws no hydrogen', () => {
    const s = scene(8, null, 1, [30, 270]);
    s.drag(s.at(s.o), s.at(s.a));
    expect(theH(s.doc)).toBeUndefined();
    expect(theArrow(s.doc).pin!.head!.ref[0]).toBe(s.a);
    const t = scene(8, null, 0, [30]);
    t.drag(t.at(t.o), { x: 100 - 0.5 * L, y: 100 + 0.866 * L }, { alt: true });
    expect(theH(t.doc)).toBeUndefined();
  });

  it('a C–H beside a carbonyl, after resting on the carbon', () => {
    const s = scene(6, null, 0, [30, 330]), h = { x: 100 - L * Math.cos(Math.PI / 6), y: 100 - L * 0.5 };
    s.drag(s.at(s.o), h, {});
    expect(theH(s.doc)).toBeUndefined();
    s.doc.undo();
    s.send('pointermove', s.at(s.o)); s.send('pointerdown', s.at(s.o)); s.send('pointermove', { x: 80, y: 100 }); s.send('pointermove', s.at(s.a));
    vi.advanceTimersByTime(1000);
    const way = (() => { s.send('pointermove', { x: 99.5, y: 100 }); return (s.ed as unknown as { hydrogenKept: { ways: Vec[] } }).hydrogenKept.ways[0]; })();
    const to = { x: 100 + way.x * L, y: 100 + way.y * L };
    s.send('pointermove', to); s.send('pointerup', to);
    expect(theArrow(s.doc).pin!.head!.ref[0]).toBe(theH(s.doc)!.id);
    undoOne(s, null);
  });

  it('borohydride and water: both hydrogens are drawn, in one step', () => {
    const s = scene(8, null, 0, [], [5, -1]);
    s.send('pointermove', s.at(s.o)); s.send('pointerdown', s.at(s.o)); s.send('pointermove', { x: 100 - 1.5 * L, y: 95 });
    const to = { x: 100 - L, y: 100 };
    s.send('pointermove', to); s.send('pointerup', to);
    expect([...s.doc.atoms.values()].filter((x) => x.z === 1).length).toBe(2);
    s.doc.undo();
    expect(s.doc.atoms.size).toBe(2);
  });
});

describe('what the reviews found', () => {
  const click = (s: ReturnType<typeof scene>, p: Vec) => { s.send('pointermove', p); s.send('pointerdown', p); s.send('pointerup', p); };
  it.each<[string, (s: ReturnType<typeof scene>) => void]>([
    ['Esc', (s) => { (s.ed as unknown as { routeKey(c: string): boolean }).routeKey('Escape'); }],
    ['Backspace', (s) => { (s.ed as unknown as { routeKey(c: string): boolean }).routeKey('Backspace'); }],
    ['another tool', (s) => s.ed.setTool('select')], ['another tab', (s) => s.ed.finishUnfinished()],
  ])('%s after a click on BH4− leaves no hydrogen drawn', (_n, stop) => {
    const s = scene(5, null, -1, [], [6, 1]);
    click(s, s.at(s.a));
    // (the arrow starts at its B–H bond, which is drawn with the arrow once that is ended)
    expect(s.ed.route?.from.kind).toBe('bond');
    stop(s);
    expect([!!theH(s.doc), s.doc.arrows.size, s.doc.atoms.size, s.doc.canUndo()]).toEqual([false, 0, 2, true]);
    s.doc.undo();
    expect(s.doc.atoms.size).toBe(0);
  });

  it('a second water offers its hydrogens when the pointer nears it after passing the first', () => {
    const s = scene(8, null, 0);
    let b = 0;
    s.doc.edit('build', () => { b = s.doc.addAtom(100, 100 + 6 * L, 8).id; });
    const over = () => (s.ed as unknown as { hydrogenAtom: number | null }).hydrogenAtom;
    s.send('pointermove', s.at(s.o)); s.send('pointerdown', s.at(s.o)); s.send('pointermove', { x: 100 - L, y: 100 });
    expect(over()).toBe(s.a);
    s.send('pointermove', { x: 100 - 3 * L, y: 100 + 3 * L });
    expect(over()).toBeNull();
    s.send('pointermove', { x: 100 - L, y: 100 + 6 * L }); s.send('pointerup', { x: 100 - L, y: 100 + 6 * L });
    expect(s.doc.neighbors(theH(s.doc)!.id).map((x) => x.id)).toEqual([b]);
  });

  it('an arrow from blank paper or from a cation draws no hydrogen on water', () => {
    const s = scene(8, null, 0);
    s.drag({ x: 100 - 3 * L, y: 100 + 2 * L }, { x: 100 - L, y: 100 });
    expect(theH(s.doc)).toBeUndefined();
    const t = scene(8, null, 0, [], [6, 1]);
    t.drag(t.at(t.o), { x: 100 - L, y: 100 });
    expect(theH(t.doc)).toBeUndefined();
  });

  it('a fishhook from a radical carbon rested on starts at its electron, not at a C–H bond', () => {
    const s = scene(6, null, 0, [30], [6, 1]);
    s.doc.edit('radical', () => s.doc.updateAtom(s.a, { radical: 'doublet' }));
    s.ed.setTool('arrow-fishhook');
    s.drag(s.at(s.a), s.at(s.o), { start: true });
    expect(theArrow(s.doc)).toBeDefined();
    expect(theH(s.doc)).toBeUndefined();
  });

  it('drawn freehand with Ctrl from BH4− to ammonium, both hydrogens are drawn, in one step', () => {
    const s = scene(7, null, 1, [], [5, -1]), a = { x: 100 - 3 * L, y: 100 - L }, z = { x: 100 - L, y: 100 };
    s.send('pointermove', s.at(s.o)); s.send('pointermove', a); s.send('pointerdown', a, false, true);
    for (let i = 1; i <= 20; i++) s.send('pointermove', { x: a.x + ((z.x - a.x) * i) / 20, y: a.y + ((z.y - a.y) * i) / 20 - L * Math.sin((Math.PI * i) / 20) }, false, true);
    s.send('pointerup', z, false, true);
    const hs = [...s.doc.atoms.values()].filter((x) => x.z === 1).map((x) => x.id), r = theArrow(s.doc);
    expect(hs.length).toBe(2);
    expect(hs).toContain(r.pin!.head!.ref[0]);
    expect(r.pin!.tail!.ref).toEqual(expect.arrayContaining([s.o]));
    s.doc.undo();
    expect([s.doc.atoms.size, s.doc.arrows.size]).toEqual([2, 0]);
  });
});
