// @vitest-environment jsdom
//
// How a π orbital starts, which lobes are left out for their coefficients, and the coefficients written beside the atoms.

import { describe, expect, it } from 'vitest';
import { nextStart, PI_START, PI_TONE, readPi, redrawPi, shows, type PiPatch } from '../src/chem/pi-orbitals';
import { lobeLength } from '../src/chem/lobe-3d';
import { piSurface } from '../src/chem/pi-surface';
import { followPins } from '../src/chem/pins';
import { coefLeader, coefText, markText, movedByHand } from '../src/chem/pi-labels';
import { lobeRects, lobesOn } from '../src/chem/lobe-room';
import { labelRects, PHASE_COLOURS } from '../src/chem/orbitals';
import { chargeInk, labelBonds, labelSpec, layoutLabel } from '../src/chem/labels';
import { shapeOrder } from '../src/objects';
import { arialWidth } from '../src/text-metrics';
import type { V3 } from '../src/chem/perspective';
import type { Rect } from '../src/geom';
import type { Doc, Shape } from '../src/model';
import { addPi, build, editorOn, pick, piParts, polyene, sixRing, snapshot, turn } from './orbital-kit';

/** Nitrobenzene: atoms 0 to 5 are the ring (the nitro group is on 0), then N and the two O. */
function nitrobenzene() {
  const got = build([...Array.from({ length: 6 }, () => ({})), { z: 7, charge: 1 }, { z: 8 }, { z: 8, charge: -1 }],
    [[0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 0, 1], [0, 6, 1], [6, 7, 2], [6, 8, 1]], 6);
  const { doc, atoms } = got, L = doc.style.bondLength, n = doc.atoms.get(atoms[6])!;
  doc.edit('Place', () => [7, 8].forEach((k, i) => Object.assign(doc.atoms.get(atoms[k])!, { x: n.x + (i ? -1 : 1) * L * Math.cos(Math.PI / 6), y: n.y - L / 2 })));
  return got;
}

/** A new orbital as the command puts it, and then as the Style panel changes it. */
const start = (doc: Doc, atoms: number[], level = 0, patch?: PiPatch) => {
  addPi(doc, atoms, { ...PI_START, size: PI_START.size * doc.style.bondLength, level });
  if (patch) set(doc, patch);
};
const set = (doc: Doc, patch: PiPatch) => doc.edit('Change Orbitals', () => redrawPi(doc, piParts(doc), patch));
const SIZED: PiPatch = { equal: undefined };
const marks = (doc: Doc): Shape[] => piParts(doc).filter((s) => s.orb!.pi!.mark && s.text);
/** The numbers written, by the atom each is on (its place in `atoms`). */
const written = (doc: Doc, atoms: number[]): Record<number, string> => Object.fromEntries(marks(doc).map((s) => [atoms.indexOf(s.pin!.ref[0]), s.text!.runs.map((r) => r.text).join('')]));
/** The atoms that have lobes to see. */
const withLobes = (doc: Doc, atoms: number[]): number[] => [...new Set(piParts(doc).filter(shows).map((s) => atoms.indexOf(s.pin!.ref[0])))].sort((x, y) => x - y);
const middle = (s: Shape) => ({ x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 });
const off = (doc: Doc, s: Shape) => { const a = doc.atoms.get(s.pin!.ref[0])!, m = middle(s); return { x: m.x - a.x, y: m.y - a.y }; };

it('starts with lobes of one size on every atom, and no numbers', () => {
  const { doc, atoms } = nitrobenzene();
  start(doc, atoms);
  expect(new Set(piParts(doc).filter(shows).map((s) => lobeLength(s).toFixed(3))).size).toBe(1);
  expect(withLobes(doc, atoms)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  expect(marks(doc)).toEqual([]);
});

it('sized by coefficient, leaves out the lobes under the cutoff and writes their coefficients', () => {
  const { doc, atoms } = nitrobenzene(), L = doc.style.bondLength;
  start(doc, atoms, 0, SIZED);
  expect(withLobes(doc, atoms)).toEqual([0, 6, 7, 8]);
  const o = readPi(piParts(doc))!, at = written(doc, atoms);
  expect(Object.keys(at).map(Number)).toEqual([1, 2, 3, 4, 5]);
  // (5.5 pt beside labels of 10 pt)
  expect(new Set(marks(doc).map((s) => s.text!.runs[0].size))).toEqual(new Set([5.5]));
  for (const [i, t] of Object.entries(at)) expect(Number(t)).toBeCloseTo(o.c[o.atoms.indexOf(atoms[Number(i)])], 2);
  // (beside its own atom: nearer it than any other, on no bond, and no farther than about a bond and a half)
  for (const s of marks(doc)) {
    const m = middle(s), near = [...doc.atoms.values()].sort((p, q) => Math.hypot(p.x - m.x, p.y - m.y) - Math.hypot(q.x - m.x, q.y - m.y))[0];
    expect(near.id).toBe(s.pin!.ref[0]);
    expect(Math.hypot(off(doc, s).x, off(doc, s).y)).toBeLessThan(1.5 * L);
    expect(s.lineWidth).toBe(0);
    expect(s.filled).toBe(false);
  }
  const before = snapshot(doc);
  set(doc, { equal: true });
  expect(marks(doc)).toEqual([]);
  doc.undo();
  expect(snapshot(doc)).toBe(before);
  set(doc, { cut: 0 });
  expect([withLobes(doc, atoms).length, marks(doc).length]).toEqual([9, 0]);
  set(doc, { cut: 0.6 });
  expect(withLobes(doc, atoms)).toEqual([6]);
  set(doc, { coef: 'none' });
  expect(marks(doc)).toEqual([]);
});

// Linear polyenes of n carbons: c = sqrt(2/(n + 1)) sin(jkπ/(n + 1)) (Streitwieser, Molecular Orbital Theory for Organic
// Chemists, Wiley, 1961, section 2.4); butadiene's 0.37 and 0.60 are in every organic textbook.
it('writes the coefficients of a polyene as textbooks have them, and keeps octatetraene’s end lobes', () => {
  const { doc, atoms } = polyene(4);
  start(doc, atoms, 0, { coef: 'all' });
  expect(written(doc, atoms)).toEqual({ 0: '0.37', 1: '0.60', 2: '0.60', 3: '0.37' });
  const abs = (t: string) => t.replace('−', '');
  set(doc, { level: 1 });
  const homo = written(doc, atoms);
  expect(Object.values(homo).map(abs)).toEqual(['0.60', '0.37', '0.37', '0.60']);
  expect(Object.values(homo).filter((t) => t[0] === '−')).toHaveLength(2);
  // (the signs go with the phases)
  set(doc, { flip: true });
  expect(written(doc, atoms)).toEqual(Object.fromEntries(Object.entries(homo).map(([i, t]) => [i, t[0] === '−' ? abs(t) : `−${t}`])));
  set(doc, { level: -1 });
  expect(marks(doc)).toEqual([]);
  const octa = polyene(8);
  start(octa.doc, octa.atoms, 0, SIZED);
  expect(withLobes(octa.doc, octa.atoms)).toHaveLength(8);
});

it('writes 0.00 at a node when lobes are sized, and never minus zero', () => {
  const { doc, atoms } = build([{}, {}, { charge: 1 }], [[0, 1, 2], [1, 2, 1]]);
  start(doc, atoms, 1, SIZED);
  expect(written(doc, atoms)).toEqual({ 1: '0.00' });
  expect([coefText(-0.004), coefText(-0.006), coefText(0)]).toEqual(['0.00', '−0.01', '0.00']);
});

it('writes the coefficients a blended surface leaves out, and only those', () => {
  const { doc, atoms } = nitrobenzene();
  start(doc, atoms, 0, { blended: true });
  expect(Object.keys(written(doc, atoms)).map(Number)).toEqual([1, 2, 3, 4, 5]);
  turn(doc, [1, 0.25, 0], -65);
  expect(Object.keys(written(doc, atoms)).map(Number)).toEqual([1, 2, 3, 4, 5]);
  set(doc, { blended: false, equal: true });
  expect(marks(doc)).toEqual([]);
});

it('keeps the numbers upright and beside their atoms as the molecule is rotated, mirrored or tilted', () => {
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (_, k) => (k === 'measureText' ? (t: string) => ({ width: 6 * t.length }) : () => undefined), set: () => true })) as never;
  const { doc, atoms } = nitrobenzene();
  start(doc, atoms, 0, SIZED);
  const was = new Map(marks(doc).map((s) => [s.pin!.ref[0], off(doc, s)])), ed = editorOn(doc);
  pick(ed, atoms, piParts(doc).map((s) => s.id));
  ed.rotateBy(90);
  expect(marks(doc)).toHaveLength(5);
  // (one whose place a bond now crosses, as it stays upright, is moved off it; the others go with their atoms)
  const clear = () => marks(doc).forEach((s) => {
    const m = middle(s), w = 8, h = 2.4;
    expect(s.rot).toBeUndefined();
    for (const b of doc.bonds.values()) {
      const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!;
      for (let i = 0; i <= 20; i++) expect(Math.abs(p.x + ((q.x - p.x) * i) / 20 - m.x) < w && Math.abs(p.y + ((q.y - p.y) * i) / 20 - m.y) < h, 'a bond through a number').toBe(false);
    }
  });
  clear();
  const kept = marks(doc).filter((s) => { const p = was.get(s.pin!.ref[0])!, q = off(doc, s); return Math.hypot(q.x + p.y, q.y - p.x) < 0.1; });
  expect(kept.length).toBeGreaterThan(0);
  expect(kept.length).toBeLessThan(5);
  ed.flip('h');
  clear();
  expect(marks(doc).every((s) => !s.flipH)).toBe(true);
  turn(doc, [0, 1, 0], 50);
  expect(marks(doc)).toHaveLength(5);
  clear();
});

it('calculates the numbers again when an atom is deleted, and drops them with their atoms', () => {
  const { doc, atoms } = nitrobenzene();
  start(doc, atoms, 0, SIZED);
  doc.edit('Delete', () => doc.removeAtom(atoms[8]));
  const o = readPi(piParts(doc))!;
  expect(o.atoms).toHaveLength(8);
  for (const [i, t] of Object.entries(written(doc, atoms))) expect(Number(t.replace('−', '-'))).toBeCloseTo(o.c[o.atoms.indexOf(atoms[Number(i)])], 2);
  doc.edit('Delete', () => { for (const a of atoms) if (doc.atoms.has(a)) doc.removeAtom(a); });
  expect(piParts(doc)).toEqual([]);
});

it('keeps a number moved, restyled or deleted by hand', () => {
  const { doc, atoms } = nitrobenzene();
  start(doc, atoms, 0, SIZED);
  const [a, b, c] = marks(doc), to = off(doc, a);
  doc.edit('Move', () => doc.updateShape(a.id, { x1: a.x1 + to.x * 0.3, x2: a.x2 + to.x * 0.3, y1: a.y1 + to.y * 0.3, y2: a.y2 + to.y * 0.3 }));
  doc.edit('Font', () => doc.updateShape(b.id, { text: { runs: b.text!.runs.map((r) => ({ ...r, color: '#cc0000', size: 9 })) } }));
  const gone = c.pin!.ref[0], moved = a.pin!.ref[0], red = b.pin!.ref[0];
  doc.edit('Delete', () => doc.removeShape(c.id));
  expect(marks(doc)).toHaveLength(4);
  expect(piParts(doc).filter(shows).length).toBe(8);
  set(doc, { size: 13 });
  const now = new Map(marks(doc).map((s) => [s.pin!.ref[0], s]));
  expect(now.has(gone)).toBe(false);
  expect(off(doc, now.get(moved)!).x).toBeCloseTo(to.x * 1.3, 2);
  expect(now.get(red)!.text!.runs[0]).toMatchObject({ color: '#cc0000', size: 9 });
  // (asked for another way, they are all there again)
  set(doc, { coef: 'all' });
  expect(marks(doc)).toHaveLength(9);
});

it('an outline given to the whole object puts no box round its numbers', () => {
  const { doc, atoms } = nitrobenzene();
  start(doc, atoms, 0, SIZED);
  doc.edit('Outline', () => { for (const s of piParts(doc)) doc.updateShape(s.id, { lineWidth: 2, filled: true }); });
  expect(marks(doc).filter(shows)).toEqual([]);
  expect(withLobes(doc, atoms)).toEqual([0, 6, 7, 8]);
});

it('leaves an orbital drawn before there was a cutoff as it was, until its lobes are sized or blended', () => {
  const { doc, atoms } = nitrobenzene();
  addPi(doc, atoms, { side: true });
  expect(piParts(doc).some((s) => 'cut' in s.orb!.pi! || 'coef' in s.orb!.pi!)).toBe(false);
  set(doc, { flip: true });
  expect([withLobes(doc, atoms).length, marks(doc).length]).toEqual([9, 0]);
  set(doc, { equal: true });
  set(doc, SIZED);
  expect([withLobes(doc, atoms).length, marks(doc).length]).toEqual([4, 5]);
});

it('covers a weak atom in a blended surface only with the help of neighbors of its phase, as its description says', () => {
  // (three atoms in a row, a lobe's length apart: is there a surface over the middle one?)
  const over = (c: number[]) => piSurface(c.map((v, i) => ({ at: [i * 15, 0, 0], up: [0, 0, 1], c: v })), 15, [0])
    .some((s) => s.edges[0].some((l) => Math.min(...l.map((p) => p.x)) < 15 && Math.max(...l.map((p) => p.x)) > 15));
  expect(over([1, 0.2, 1])).toBe(true);
  expect(over([1, -0.2, 1])).toBe(false);
  expect(over([0, 0.2, 0, 0, 0, 0, 1])).toBe(false);
});

it('starts the next orbital like the last one changed; one from before there was a cutoff does not take it away', () => {
  expect(nextStart(PI_START, { look: 'colour', size: 14.4, level: 2 }, 14.4)).toEqual({ look: 'colour', size: 1, cut: 0.3, coef: 'left' });
  expect(nextStart(PI_START, { look: 'colour', size: 14.4, level: 2, cut: 0, coef: 'none' }, 14.4)).toMatchObject({ cut: 0, coef: 'none' });
});

it('keeps a number dragged onto a bond, a lobe or far off, through later changes', () => {
  const { doc, atoms } = nitrobenzene(), L = doc.style.bondLength;
  start(doc, atoms, 0, SIZED);
  const [a, b, c] = marks(doc), goes: [Shape, { x: number; y: number }][] = [[a, { x: 0.5 * L, y: 0 }], [b, { x: 0, y: 0 }], [c, { x: 3 * L, y: 2 * L }]];
  doc.edit('Move', () => { for (const [s, to] of goes) {
    // (in steps, as the pointer drags it: what is stuck to atoms follows at each)
    const o = off(doc, s);
    for (let k = 1; k <= 4; k++) { const now = doc.shapes.get(s.id)!, dx = (to.x - o.x) / 4, dy = (to.y - o.y) / 4; doc.updateShape(s.id, { x1: now.x1 + dx, x2: now.x2 + dx, y1: now.y1 + dy, y2: now.y2 + dy }); followPins(doc); }
  } });
  const check = () => { for (const [s, to] of goes) { const now = marks(doc).find((x) => x.pin!.ref[0] === s.pin!.ref[0])!; expect(off(doc, now).x).toBeCloseTo(to.x, 1); expect(off(doc, now).y).toBeCloseTo(to.y, 1); } };
  check();
  set(doc, { size: 13 });
  check();
  doc.edit('Move', () => { for (const id of atoms) { const p = doc.atoms.get(id)!; doc.updateAtom(id, { x: p.x + 5, y: p.y + 5 }); } });
  check();
});

it('keeps what was typed over a number, for that orbital', () => {
  const { doc, atoms } = nitrobenzene();
  start(doc, atoms, 0, SIZED);
  const [a, b] = marks(doc), at = a.pin!.ref[0];
  doc.edit('Type', () => { doc.updateShape(a.id, { text: { runs: [{ text: 'c = ', italic: true }, { text: '0.1' }] } }); doc.updateShape(b.id, { text: { runs: [] } }); });
  set(doc, { size: 13 });
  expect(written(doc, atoms)[atoms.indexOf(at)]).toBe('c = 0.1');
  expect(marks(doc)).toHaveLength(4);
  set(doc, { level: 2 });
  expect(Object.values(written(doc, atoms))).not.toContain('c = 0.1');
});

it('takes its numbers along when the orbital is dragged off its molecule', () => {
  const { doc, atoms } = nitrobenzene(), L = doc.style.bondLength;
  start(doc, atoms, 0, SIZED);
  doc.edit('Move', () => { for (const s of piParts(doc)) doc.updateShape(s.id, { x1: s.x1 + 1.2 * L, x2: s.x2 + 1.2 * L }); });
  const all = piParts(doc).filter((s) => shows(s) || s.orb!.pi!.mark);
  expect(all).toHaveLength(13);
  expect(all.filter((s) => s.pin)).toEqual([]);
});

it('an old orbital gets the cutoff once it is sized, whatever was chosen for its numbers', () => {
  const { doc, atoms } = nitrobenzene();
  addPi(doc, atoms, { side: true, equal: true });
  set(doc, { coef: 'all' });
  set(doc, SIZED);
  expect(withLobes(doc, atoms)).toEqual([0, 6, 7, 8]);
  set(doc, { coef: 'none' });
  set(doc, { equal: true });
  set(doc, SIZED);
  expect(marks(doc)).toEqual([]);
});

/** Phenanthrene, as a graph (its orbitals need only the bonds): rings 0-5, 4-5-6-7-8-9 and 8-13. */
const phenanthrene = () => build(Array.from({ length: 14 }, () => ({})), [[0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 0, 1], [5, 6, 1], [6, 7, 2], [7, 8, 1], [8, 9, 2], [9, 4, 1], [9, 10, 1], [10, 11, 2], [11, 12, 1], [12, 13, 2], [13, 8, 1]]);

it('Swap Phases changes the sign of every number, whatever its next decimals', () => {
  const { doc, atoms } = phenanthrene();
  start(doc, atoms, 0, { equal: undefined, coef: 'all' });
  for (let level = 0; level < 14; level++) {
    set(doc, { level, flip: false });
    const was = written(doc, atoms);
    set(doc, { flip: true });
    const now = written(doc, atoms);
    for (const [i, t] of Object.entries(was)) expect(now[Number(i)], `level ${level}, atom ${i}`).toBe(t === '0.00' ? t : t[0] === '−' ? t.slice(1) : `−${t}`);
  }
});

it('an atom right at the cutoff has either its lobes or its number, also once the object is outlined', () => {
  const { doc, atoms } = phenanthrene();
  start(doc, atoms, 0, SIZED);
  for (let level = 0; level < 14; level += 3) {
    set(doc, { level, cut: 0 });
    const c = readPi(piParts(doc))!.c.map(Math.abs), top = Math.max(...c);
    for (const cut of new Set(c.map((v) => v / top).filter((v) => v < 0.9))) {
      set(doc, { cut });
      doc.edit('Outline', () => { for (const s of piParts(doc)) doc.updateShape(s.id, { lineWidth: 2 }); });
      expect([...withLobes(doc, atoms), ...Object.keys(written(doc, atoms)).map(Number)].sort((p, q) => p - q), `level ${level}, ${cut}`).toEqual([...atoms.keys()]);
    }
  }
});

it('numbers leave the lobes of a tilted ethylene pointing where they did', () => {
  const { doc, atoms } = polyene(2);
  start(doc, atoms, 0, { side: undefined });
  turn(doc, [1, 0, 0], 60);
  const ups = () => piParts(doc).filter((s) => !s.orb!.pi!.mark).map((s) => s.orb!.up!.map((v) => Math.round(v * 1e3) / 1e3 || 0)).sort();
  const was = ups();
  expect(was.some((u) => Math.abs(u[2]) < 0.9)).toBe(true);
  set(doc, { coef: 'all' });
  expect(ups()).toEqual(was);
  set(doc, { size: 11 });
  expect(ups()).toEqual(was);
  // (and turned further, they turn as they do without numbers)
  const plain = polyene(2);
  start(plain.doc, plain.atoms, 0, { side: undefined });
  for (const d of [plain.doc, doc]) { if (d !== doc) turn(d, [1, 0, 0], 60); turn(d, [1, 0, 0], 20); }
  expect(ups()).toEqual(piParts(plain.doc).map((s) => s.orb!.up!.map((v) => Math.round(v * 1e3) / 1e3 || 0)).sort());
});

it('the numbers go with the last of the lobes deleted by hand', () => {
  const { doc, atoms } = nitrobenzene();
  start(doc, atoms, 0, SIZED);
  doc.edit('Delete', () => { for (const s of piParts(doc)) if (shows(s)) doc.removeShape(s.id); });
  expect([...doc.shapes.values()]).toEqual([]);
});

it('numbers on a two-atom system flipped with it are not taken as moved by hand', () => {
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (_, k) => (k === 'measureText' ? (t: string) => ({ width: 6 * t.length }) : () => undefined), set: () => true })) as never;
  const { doc, atoms } = polyene(2);
  start(doc, atoms, 0, { coef: 'all' });
  const ed = editorOn(doc);
  for (const way of ['h', 'v'] as const) {
    pick(ed, atoms, piParts(doc).map((s) => s.id));
    ed.flip(way);
    expect(marks(doc).map(movedByHand)).toEqual([false, false]);
  }
});

const TILTS: [V3, number][] = [[[1, 0, 0], 62], [[0, 0, 1], 100], [[1, 0.25, 0], -110], [[0, 1, 0], 35]];
const boxOf = (s: Shape) => { const t = s.text!.runs[0], w = arialWidth(t.text, t.size!) / 2, h = 0.36 * t.size!, m = middle(s); return { x1: m.x - w, y1: m.y - h, x2: m.x + w, y2: m.y + h }; };
const meet = (p: Rect, q: Rect) => p.x1 < q.x2 && p.x2 > q.x1 && p.y1 < q.y2 && p.y2 > q.y1;

it('keeps the numbers off the lobes, the labels and each other, however the molecule is turned', () => {
  for (const patch of [{ equal: undefined, coef: 'all' }, { coef: 'all' }, { blended: true }] as PiPatch[]) {
    const { doc, atoms } = nitrobenzene();
    start(doc, atoms, 0, patch);
    for (const [axis, deg] of TILTS) {
      turn(doc, axis, deg);
      const boxes = marks(doc).map(boxOf);
      boxes.forEach((b, i) => {
        for (const o of boxes.slice(i + 1)) expect(meet(b, o)).toBe(false);
        for (const s of piParts(doc).filter((x) => shows(x) && x.orb!.pi!.sheet === undefined)) { const a = doc.atoms.get(s.pin!.ref[0])!; for (const r of lobeRects(s, a)) expect(meet(b, { x1: r.x1 + a.x, y1: r.y1 + a.y, x2: r.x2 + a.x, y2: r.y2 + a.y }), `${JSON.stringify(patch)} ${axis} ${markText(marks(doc)[i])} ${atoms.indexOf(s.pin!.ref[0])} ${s.orb!.part}`).toBe(false); }
        for (const id of atoms) for (const r of labelRects(doc, doc.atoms.get(id)!, lobesOn(doc, doc.atoms.get(id)!))) expect(meet(b, r)).toBe(false);
      });
    }
  }
});

it('a number away from its atom has a line to it, and one beside it has none', () => {
  const { doc, atoms } = nitrobenzene(), L = doc.style.bondLength;
  start(doc, atoms, 0, SIZED);
  const s = marks(doc)[0], a = doc.atoms.get(s.pin!.ref[0])!, to = off(doc, s), d = Math.hypot(to.x, to.y);
  expect(coefLeader(doc, s)).toBeNull();
  doc.edit('Move', () => doc.updateShape(s.id, { x1: s.x1 + (2 * L * to.x) / d, x2: s.x2 + (2 * L * to.x) / d, y1: s.y1 + (2 * L * to.y) / d, y2: s.y2 + (2 * L * to.y) / d }));
  const [p, q] = coefLeader(doc, doc.shapes.get(s.id)!)!;
  expect(Math.hypot(q.x - a.x, q.y - a.y)).toBeLessThan(2);
  expect(Math.hypot(p.x - a.x, p.y - a.y)).toBeGreaterThan(L);
});

it('a charge moves beside the lobes, which start where they do without it', () => {
  const lobeOf = (charged: boolean) => {
    const got = nitrobenzene();
    if (!charged) got.doc.edit('Hide', () => { for (const id of got.atoms) got.doc.updateAtom(id, { hideCharge: true }); });
    start(got.doc, got.atoms);
    return { ...got, gaps: piParts(got.doc).filter(shows).map((s) => s.orb!.gap) };
  };
  const { doc, atoms, gaps } = lobeOf(true);
  expect(gaps).toEqual(lobeOf(false).gaps);
  for (const [axis, deg] of TILTS) {
    turn(doc, axis, deg);
    for (const id of [atoms[6], atoms[8]]) {
      const a = doc.atoms.get(id)!, on = lobesOn(doc, a), size = doc.style.labelSize, lay = layoutLabel(labelSpec(a.z, a.label, a.charge, a.isotope, doc.valenceSum(id), doc.degree(id))!, labelBonds(doc, a), size, (t, s) => arialWidth(t, s)), r = lay.runs[lay.charge!];
      expect(on.own.length).toBeGreaterThan(0);
      for (const ink of chargeInk(r.text, r.dx, r.dy, r.size, (t, s) => arialWidth(t, s))) for (const o of [...on.own, ...on.near]) expect(meet(ink, o)).toBe(false);
    }
  }
});

it('shows the coefficient by saturation, on a scale the same for every orbital or on its own', () => {
  const { doc, atoms } = nitrobenzene();
  const color = (i: number) => { const s = piParts(doc).find((x) => shows(x) && x.pin!.ref[0] === atoms[i])!, v = [1, 3, 5].map((k) => parseInt(s.fillColor!.slice(k, k + 2), 16)); return { spread: Math.max(...v) - Math.min(...v), clear: Math.round((s.transparency ?? 0) * 100) }; };
  const full = Math.max(...[1, 3, 5].map((k) => parseInt(PHASE_COLOURS[0].slice(k, k + 2), 16))) - Math.min(...[1, 3, 5].map((k) => parseInt(PHASE_COLOURS[0].slice(k, k + 2), 16)));
  start(doc, atoms);
  expect(withLobes(doc, atoms)).toHaveLength(9);
  expect(new Set(piParts(doc).filter(shows).map((s) => lobeLength(s).toFixed(2))).size).toBe(1);
  // (written as N 0.74, O 0.41 and para C 0.03: from 0.7 see-through at 0 to none at 0.74)
  expect(written(doc, atoms)).toEqual({});
  expect(color(6).clear).toBeLessThanOrEqual(1);
  expect(color(7).clear).toBeCloseTo(70 * (1 - 0.41 / 0.74), -0.5);
  expect(color(3).clear).toBeGreaterThan(65);
  expect(color(6).spread).toBeGreaterThan(color(7).spread + 20);
  expect(color(3).spread).toBeLessThan(10);
  // (its own smallest and largest at the ends)
  set(doc, { tone: { relative: true } });
  expect([color(6), color(3).spread, color(3).clear]).toEqual([{ spread: full, clear: 0 }, 0, 70]);
  // (each end as it is chosen, the others kept, also for another orbital)
  set(doc, { tone: { lowSaturation: 0.5, lowClear: 0.2, highClear: 0.1 } });
  expect([color(6).clear, color(3).clear]).toEqual([10, 20]);
  expect(color(3).spread).toBeGreaterThan(full * 0.4);
  set(doc, { level: 1 });
  expect(readPi(piParts(doc))!.look.tone).toEqual({ ...PI_TONE, relative: true, lowSaturation: 0.5, lowClear: 0.2, highClear: 0.1 });
  const all = piParts(doc).filter(shows).map((s) => s.transparency ?? 0);
  expect([Math.min(...all), Math.max(...all)].map((v) => Math.round(v * 100))).toEqual([10, 20]);
  set(doc, { tone: { relative: false, at: 7 } });
  expect(readPi(piParts(doc))!.look.tone).toMatchObject({ at: 1, lowClear: 0.2 });
  // (a color given by hand to one lobe stays through a change)
  const s = piParts(doc).find(shows)!;
  doc.edit('Fill', () => doc.updateShape(s.id, { fillColor: '#00aa00' }));
  set(doc, { size: 11 });
  expect(piParts(doc).filter((x) => x.fillColor === '#00aa00')).toHaveLength(1);
  set(doc, { tone: undefined });
  expect(piParts(doc).filter(shows).every((x) => !x.transparency)).toBe(true);
});

it('keeps the high end it had through the relative scale, and gives an orbital with no gradient none for a change to another', () => {
  const { doc, atoms } = nitrobenzene();
  start(doc, atoms, 0, { tone: { at: 0.5 } });
  set(doc, { tone: { relative: true } });
  set(doc, { tone: { relative: false } });
  expect(readPi(piParts(doc))!.look.tone).toEqual({ ...PI_TONE, at: 0.5 });
  set(doc, { tone: undefined, look: 'shaded' });
  set(doc, { tone: { lowClear: 0.1 } });
  expect(readPi(piParts(doc))!.look).toMatchObject({ look: 'shaded' });
  expect(readPi(piParts(doc))!.look.tone).toBeUndefined();
  set(doc, { tone: {} });
  expect(readPi(piParts(doc))!.look).toMatchObject({ look: 'colour', tone: PI_TONE });
  // (from the atom center too, the larger coefficient is the less see-through)
  set(doc, { center: true, look: 'shaded' });
  const clear = (i: number) => piParts(doc).find((s) => shows(s) && s.pin!.ref[0] === atoms[i])!.transparency!;
  expect(clear(6)).toBeLessThan(clear(7) - 0.1);
});

it('has lobes with coefficients that are all alike in the full color on its own scale', () => {
  const { doc, atoms } = sixRing();
  start(doc, atoms, 0, { tone: { relative: true } });
  expect(piParts(doc).filter(shows).every((s) => !s.transparency)).toBe(true);
});

it('starts the lobes at the atom center when asked, the near ones see-through over the labels', () => {
  const { doc, atoms } = nitrobenzene();
  start(doc, atoms, 0, { center: true, tone: undefined });
  for (const [axis, deg] of [[[1, 0, 0], 0], ...TILTS] as [V3, number][]) {
    if (deg) turn(doc, axis, deg);
    for (const s of piParts(doc).filter(shows)) {
      const m = off(doc, s);
      expect(Math.hypot(m.x, m.y) - lobeLength(s) / 2).toBeLessThan(1);
      expect(s.transparency ?? 0).toBe(s.orb!.front ? 0.4 : 0);
    }
  }
  // (from the edge of the labels again, only those over a label are)
  set(doc, { center: undefined });
  expect(piParts(doc).filter(shows).every((s) => !s.transparency === !s.orb!.veil)).toBe(true);
});

describe('a tilted molecule with labels', () => {
  const near = (s: Shape) => s.orb!.up![2] * (s.orb!.part % 2 ? -1 : 1) > 0.05;

  it('has every near lobe over the structure, see-through where a label is under it', () => {
    for (const deg of [35, 65, 75]) {
      const { doc, atoms } = nitrobenzene();
      start(doc, atoms, 0, { tone: undefined });
      turn(doc, [1, 0, 0], deg);
      const lobes = piParts(doc).filter(shows), clear = lobes.filter((s) => s.transparency);
      expect(lobes.filter(near).every((s) => s.orb!.front)).toBe(true);
      expect(lobes.filter((s) => !near(s)).some((s) => s.orb!.front)).toBe(false);
      expect(clear.length).toBeGreaterThan(0);
      expect(clear.length).toBeLessThan(lobes.length / 2);
      expect(clear.every((s) => near(s) && s.orb!.veil && Math.abs(s.transparency! - 0.4) < 1e-6)).toBe(true);
      // (the labels gone, there is nothing to read under them)
      doc.edit('Carbon', () => { for (const i of [6, 7, 8]) doc.updateAtom(atoms[i], { z: 6, charge: 0 }); });
      const after = piParts(doc).filter(shows);
      expect(after.some((s) => s.transparency || s.orb!.veil)).toBe(false);
      expect(after.filter(near).every((s) => s.orb!.front)).toBe(true);
    }
  });

  it('is as see-through over a label as it is without the gradient, or as the gradient has it', () => {
    const { doc, atoms } = nitrobenzene();
    start(doc, atoms);
    turn(doc, [1, 0, 0], 65);
    const over = piParts(doc).filter((s) => shows(s) && s.orb!.veil);
    expect(over.length).toBeGreaterThan(0);
    for (const s of over) { const other = piParts(doc).find((x) => x.orb!.part === (s.orb!.part ^ 1))!; expect(s.transparency).toBeCloseTo(Math.max(0.4, other.transparency ?? 0)); }
  });

  it('writes a charge beside the lobes of the other atoms too', () => {
    let on = 0;
    for (let k = 0; k < 24; k++) {
      const { doc, atoms } = nitrobenzene();
      start(doc, atoms);
      turn(doc, [0, 0, 1], 15 * k);
      turn(doc, [1, 0, 0], 30 + 5 * (k % 7));
      for (const id of [atoms[6], atoms[8]]) {
        const a = doc.atoms.get(id)!, room = lobesOn(doc, a), m = (t: string, s: number) => arialWidth(t, s), lay = layoutLabel(labelSpec(a.z, a.label, a.charge, a.isotope, doc.valenceSum(id), doc.degree(id))!, labelBonds(doc, a), doc.style.labelSize, m), r = lay.runs[lay.charge!], ink = chargeInk(r.text, r.dx, r.dy, r.size, m);
        expect(ink.some((i) => room.own.some((o) => meet(i, o)))).toBe(false);
        if (ink.some((i) => room.near.some((o) => meet(i, o)))) on++;
      }
    }
    expect(on).toBeLessThanOrEqual(2);
  });
});

it('a lobe brought to the front by hand stays there when the molecule is moved', () => {
  const { doc, atoms } = sixRing();
  start(doc, atoms);
  turn(doc, [1, 0, 0], 65);
  const lobes = () => shapeOrder(piParts(doc).filter(shows)), back = lobes()[0], top = Math.max(...lobes().map((s) => s.z ?? 0));
  doc.edit('Bring to Front', () => doc.updateShape(back.id, { z: top + 1 }));
  doc.edit('Move', () => { for (const id of atoms) { const a = doc.atoms.get(id)!; doc.updateAtom(id, { x: a.x + 5, y: a.y + 5 }); } });
  expect(lobes().at(-1)!.id).toBe(back.id);
});

it('keeps the numbers off those and the lobes of another orbital', () => {
  // (two dienes one under the other, as in a drawing of a cycloaddition)
  const { doc, atoms } = build([{}, {}, {}, {}], [[0, 1, 2], [1, 2, 1], [2, 3, 2]]), L = doc.style.bondLength;
  const more = doc.edit('Second', () => { const ids = atoms.map((id) => { const a = doc.atoms.get(id)!; return doc.addAtom(a.x, a.y + 1.4 * L, 6).id; }); for (const [i, order] of [[0, 2], [1, 1], [2, 2]] as [number, 1 | 2][]) doc.addBond(ids[i], ids[i + 1], order); return ids; });
  start(doc, atoms, 0, { coef: 'all' });
  addPi(doc, more, { side: true, level: 1, coef: 'all' });
  const check = () => {
    const boxes = marks(doc).map((s) => ({ s, b: boxOf(s) }));
    expect(boxes).toHaveLength(8);
    boxes.forEach(({ s, b }, i) => {
      for (const o of boxes.slice(i + 1)) expect(meet(b, o.b)).toBe(false);
      for (const l of piParts(doc).filter(shows)) { const a = doc.atoms.get(l.pin!.ref[0])!; for (const r of lobeRects(l, a)) expect(meet(b, { x1: r.x1 + a.x, y1: r.y1 + a.y, x2: r.x2 + a.x, y2: r.y2 + a.y }), markText(s)).toBe(false); }
    });
  };
  check();
  for (const [axis, deg] of TILTS) { turn(doc, axis, deg); check(); }
});
