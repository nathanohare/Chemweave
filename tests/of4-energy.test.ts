// @vitest-environment jsdom
//
// Outside review of the Energy Diagram and MO Diagram batch (#1270): one describe per Fixed line of
// changes/b-of4-energy.md, in order. Every drawing, file and clipboard text is built here. No chemistry
// values: atoms and chains stand for any structure (pure geometry), and the pasted names ("1,2-diol",
// "2,2'-bipyridine", "cis-1,2-diol") are text to be split, not data.

import { beforeAll, describe, expect, it } from 'vitest';
import { Doc, type Shape } from '../src/model';
import { POINTS } from '../src/editor/arrange';
import { ACS_1996 } from '../src/style';
import { newPlate, putPlate, plateFromBox } from '../src/design/plates';
import { moCaptionRoles, moCounts, sources } from '../src/design/mo';
import { splitPasteLine } from '../src/ui/energy-dialog';
import { ENERGY_DEFAULTS, putEnergy, refitEnergy, type EnergyData } from '../src/design/energy';
import { plainMeasure } from '../src/chem/reaction';
import { putOrbital } from '../src/chem/orbitals';
import { readCdxml, takeFrameTexts, frameTexts } from '../src/io/cdxml';
import { refitFrames, refitChangedFrames } from '../src/editor/frames';
import { attachedAtoms, refitAttached } from '../src/editor/attached';
import { shapeBox } from '../src/objects';

beforeAll(() => {
  (globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
  window.requestAnimationFrame = () => 0;
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;
});
void readCdxml;

/** Atoms in a row, bonded in a chain: their ids. */
function chain(doc: Doc, n: number, x0 = 0, y = 0): number[] {
  const ids: number[] = [];
  for (let i = 0; i < n; i++) ids.push(doc.addAtom(x0 + i * 14.4, y, 6).id);
  for (let i = 0; i + 1 < n; i++) doc.addBond(ids[i], ids[i + 1], 1);
  return ids;
}
const bondBetween = (doc: Doc, p: number, q: number): number => [...doc.bonds.values()].find((b) => (b.a1 === p && b.a2 === q) || (b.a1 === q && b.a2 === p))!.id;
const smartFrame = (doc: Doc, atoms: number[]): number => doc.addShape({ kind: 'rect', x1: -10, y1: -10, x2: 80, y2: 10, smart: { species: [] }, frame: { atoms, captions: [], arrows: [], shapes: [], padX: 6, padY: 6, fit: true } } as never).id;
const stepArrow = (doc: Doc, reactants: string[]): number => doc.addArrow({ tail: { x: 120, y: 30 }, head: { x: 180, y: 30 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 8, headWidth: 3, step: { reactants, products: [], above: [], below: [], plusses: [] } } as never).id;
const makeMo = () => {
  const doc = new Doc();
  doc.style = { ...ACS_1996 };
  const d = newPlate('mo', doc.style.bondLength);
  let id = 0;
  doc.edit('MO', () => { id = putPlate(doc, POINTS, d, { x: 100, y: 100 }); });
  return { doc, id };
};
/** The upright one-headed arrows of a frame, furthest left first (the energy arrow is left of everything). */
const uprightArrows = (doc: Doc, id: number) => doc.shapes.get(id)!.frame!.arrows
  .map((a) => doc.arrows.get(a)!)
  .filter((r) => r && r.tail.x === r.head.x && r.tailStyle === 'none' && r.headStyle === 'full')
  .sort((a, b) => a.tail.x - b.tail.x);

/**
 * Work that grows in step with its size: the time for `n` is under about nine times the time for a quarter of `n`
 * (four times when the work is linear, sixteen when it is quadratic), plus a floor for noise; not a wall-clock limit
 * that a slow machine could pass or fail by itself.
 */
function growsInStep(run: (n: number) => void, n: number): void {
  const time = (k: number): number => { const t = performance.now(); run(k); return performance.now() - t; };
  const small = time(Math.round(n / 4)), big = time(n);
  expect(big).toBeLessThan(9 * small + 150);
}

describe('Files ▸ renaming a shown MO level in an opened file keeps the bond order when a hidden level has the old name', () => {
  it('counts the same bonding electrons and the same orbitals made from the name after the rename', () => {
    const { doc, id } = makeMo();
    const mo = doc.shapes.get(id)!.plate!.mo!;
    const roles = moCaptionRoles(mo);
    const left = roles.findIndex((r) => 'level' in r && mo.levels[r.level].column === 'left');
    const right = roles.findIndex((r) => 'level' in r && mo.levels[r.level].column === 'right');
    const rightLevel = (roles[right] as { level: number }).level;
    const before = moCounts(mo.levels).bondOrder;
    const bonding = mo.levels.findIndex((l) => l.column === 'middle' && l.from);
    const linked = sources(mo.levels, mo.levels[bonding]).length;
    doc.edit('Delete', () => { doc.removeCaption(doc.shapes.get(id)!.frame!.captions[left]); });
    const sh = doc.shapes.get(id)!;
    const was = frameTexts(doc, sh);
    const cap = sh.frame!.captions.find((c) => doc.captions.get(c)!.runs.map((r) => r.text).join('') === mo.levels[rightLevel].label)!;
    doc.edit('Rename', () => { doc.updateCaption(cap, { runs: [{ text: 'zz' }] }); });
    doc.edit('Take', () => { expect(takeFrameTexts(doc, doc.shapes.get(id)!, was)).toBe(true); });
    const now = doc.shapes.get(id)!.plate!.mo!;
    expect(now.levels.some((l) => !l.noText && l.label === 'zz')).toBe(true);
    expect(moCounts(now.levels).bondOrder).toBe(before);
    expect(sources(now.levels, now.levels[bonding]).length).toBe(linked);
  });
  it('names an orbital made from one of each side by the one name once both sides are renamed to it, not "bb, bb"', () => {
    const { doc, id } = makeMo();
    const mo = doc.shapes.get(id)!.plate!.mo!;
    const m = '../src/design/mo';
    return import(/* @vite-ignore */ m).then((mod: typeof import('../src/design/mo')) => {
      let via = mo;
      mo.levels.forEach((l, i) => { if (l.column !== 'middle') via = mod.withLevel(via, i, { label: 'bb' }); });
      const made = via.levels.filter((l) => l.column === 'middle' && l.from);
      expect(made.length).toBeGreaterThan(0);
      for (const l of made) { expect(l.from).toBe('bb'); expect(l.fromSide).toBeUndefined(); }
    });
  });
});

describe('Canvas ▸ an orbital recolored or moved on an Energy Diagram species structure keeps its own numbers', () => {
  const species = () => {
    const src = new Doc();
    src.edit('Structure', () => {
      const a = src.addAtom(0, 0).id, b = src.addAtom(14.4, 0).id;
      src.addBond(a, b, 1);
      putOrbital(src, { kind: 'p', look: 'shaded', angle: 0, size: 20 }, { x: 0, y: 0 }, a);
    });
    return src.contents();
  };
  it('recoloring one lobe of each of two species\' orbitals leaves two orbitals, each in one piece', () => {
    const contents = species();
    const doc = new Doc();
    const m = plainMeasure(doc);
    const data: EnergyData = {
      ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 240, h: 140,
      paths: [{ name: 'A', color: '#000000', points: [{ label: 'SM', g: 0, drawn: contents }, { label: 'TS', g: 8, drawn: contents }, { label: 'P', g: -5 }] }],
    };
    let id = 0;
    doc.edit('Energy', () => { id = putEnergy(doc, m, data, { x: 0, y: 0 }); });
    doc.beforeCommit = (before) => refitEnergy(doc, before, m);
    const orbs = () => [...doc.shapes.values()].filter((s) => s.orb);
    const made = orbs();
    expect(made.length).toBeGreaterThanOrEqual(4);
    expect(new Set(made.map((o) => o.orb!.id)).size).toBe(2);
    // (one lobe of the second species' orbital recolored: its canvas number is not the stored one)
    const top = Math.max(...made.map((o) => o.orb!.id!));
    const first = made.find((o) => o.orb!.id === top)!;
    doc.edit('Hand', () => doc.updateShape(first.id, { color: '#ff0000' }));
    const b = doc.shapes.get(id)!;
    doc.edit('Resize', () => doc.updateShape(id, { x1: b.x1 + 20, x2: b.x2 + 30 }));
    const after = orbs();
    expect(after.length).toBe(made.length);
    expect(after.filter((o) => o.color === '#ff0000').length).toBe(1);
    // (still two orbitals: the recolored lobe is with its own orbital's other lobes, and no two orbitals share a number)
    expect(new Set(after.map((o) => o.orb!.id)).size).toBe(2);
    expect(new Set(after.map((o) => o.grp)).size).toBe(2);
    const byOrb = new Map<number, Set<number | undefined>>();
    for (const o of after) { const s = byOrb.get(o.orb!.id) ?? new Set(); s.add(o.grp); byOrb.set(o.orb!.id, s); }
    for (const s of byOrb.values()) expect(s.size).toBe(1);
  });
  it('with the stored lobes in another order than the diagram\'s, two orbitals on one atom stay two, each in one piece', () => {
    const src = new Doc();
    src.edit('Structure', () => {
      const a = src.addAtom(0, 0).id, b = src.addAtom(14.4, 0).id;
      src.addBond(a, b, 1);
      putOrbital(src, { kind: 'p', look: 'shaded', angle: 0, size: 20 }, { x: 0, y: 0 }, a);
      putOrbital(src, { kind: 'p', look: 'shaded', angle: 90, size: 20 }, { x: 0, y: 0 }, a);
    });
    const contents = src.contents();
    const lobes = contents.shapes.filter((sh) => sh.orb);
    expect(new Set(lobes.map((l) => l.orb!.id)).size).toBe(2);
    // (the stored list holds the orbitals' lobes interleaved: one of each orbital, then the other of each)
    const first = lobes.filter((l) => l.orb!.id === lobes[0].orb!.id), second = lobes.filter((l) => l.orb!.id !== lobes[0].orb!.id);
    const mixed = [first[0], second[0], first[1], second[1]];
    const stored = { ...contents, shapes: [...contents.shapes.filter((sh) => !sh.orb), ...mixed] };
    const doc = new Doc();
    const m = plainMeasure(doc);
    const data: EnergyData = {
      ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 240, h: 140,
      paths: [{ name: 'A', color: '#000000', points: [{ label: 'SM', g: 0, drawn: stored }, { label: 'P', g: -5 }] }],
    };
    let id = 0;
    doc.edit('Energy', () => { id = putEnergy(doc, m, data, { x: 0, y: 0 }); });
    doc.beforeCommit = (before) => refitEnergy(doc, before, m);
    const orbs = () => [...doc.shapes.values()].filter((sh) => sh.orb);
    expect(orbs().length).toBe(4);
    // (the diagram's own list has one orbital's lobes together, then the other's: the second orbital's lobes taken
    // out and put back, so they come last)
    doc.edit('Order', () => {
      const all = orbs();
      const top = all[0].orb!.id;
      const swapped = new Map<number, number>();
      for (const o of all.filter((x) => x.orb!.id !== top)) { const { id: _i, ...rest } = structuredClone(o); doc.removeShape(o.id); swapped.set(o.id, doc.addShape(rest).id); }
      const f = doc.shapes.get(id)!.frame!;
      doc.updateShape(id, { frame: { ...f, shapes: f.shapes.map((x) => swapped.get(x) ?? x) } });
    });
    expect(orbs().map((o) => o.orb!.id)).toEqual([...orbs().map((o) => o.orb!.id)].sort());
    const b = doc.shapes.get(id)!;
    doc.edit('Resize', () => doc.updateShape(id, { x1: b.x1 + 20, x2: b.x2 + 30 }));
    const after = orbs();
    expect(after.length).toBe(4);
    expect(new Set(after.map((o) => o.orb!.id)).size).toBe(2);
    const byGrp = new Map<number | undefined, Set<number>>();
    for (const o of after) { const s = byGrp.get(o.grp) ?? new Set(); s.add(o.orb!.id!); byGrp.set(o.grp, s); }
    expect(byGrp.size).toBe(2);
    for (const s of byGrp.values()) expect(s.size).toBe(1);
    // (each orbital's two lobes lie along one line, one up and down, the other side to side: not one lobe of each in a pair)
    const mid = (o: Shape, k: 'x' | 'y') => (k === 'x' ? o.x1 + o.x2 : o.y1 + o.y2) / 2;
    for (const n of new Set(after.map((o) => o.orb!.id))) {
      const two = after.filter((o) => o.orb!.id === n);
      expect(two.length).toBe(2);
      expect(Math.abs(mid(two[0], 'x') - mid(two[1], 'x')) < 1 || Math.abs(mid(two[0], 'y') - mid(two[1], 'y')) < 1).toBe(true);
    }
  });
});

describe('Canvas ▸ erasing the E text of an MO Diagram takes its energy arrow, not an electron arrow', () => {
  it('keeps every electron arrow when the arrows have no width of their own, as after a CDXML round trip', () => {
    const { doc, id } = makeMo();
    // (a file keeps no width equal to the document's: the electrons look like the energy arrow)
    doc.edit('As opened', () => { for (const r of doc.shapes.get(id)!.frame!.arrows) doc.updateArrow(r, { lineWidth: undefined }); });
    const arrows = uprightArrows(doc, id);
    const axis = arrows[0];
    const others = arrows.slice(1).map((r) => r.id);
    expect(others.length).toBeGreaterThan(0);
    const at = moCaptionRoles(doc.shapes.get(id)!.plate!.mo!).findIndex((r) => 'axis' in r);
    doc.edit('Delete', () => { doc.removeCaption(doc.shapes.get(id)!.frame!.captions[at]); });
    expect(doc.arrows.has(axis.id)).toBe(false);
    for (const x of others) expect(doc.arrows.has(x)).toBe(true);
  });
  const eraseE = (doc: Doc, id: number) => {
    const at = moCaptionRoles(doc.shapes.get(id)!.plate!.mo!).findIndex((r) => 'axis' in r);
    doc.edit('Delete', () => { doc.removeCaption(doc.shapes.get(id)!.frame!.captions[at]); });
  };
  it('takes the energy arrow dragged to the right of everything, not the electron arrow that is now furthest left', () => {
    const { doc, id } = makeMo();
    const axis = uprightArrows(doc, id)[0];
    const others = uprightArrows(doc, id).slice(1).map((r) => r.id);
    const right = Math.max(...[...doc.arrows.values()].map((r) => Math.max(r.tail.x, r.head.x))) + 40;
    doc.edit('Move', () => { doc.updateArrow(axis.id, { tail: { x: right, y: axis.tail.y }, head: { x: right, y: axis.head.y } }); });
    eraseE(doc, id);
    expect(doc.arrows.has(axis.id)).toBe(false);
    for (const x of others) expect(doc.arrows.has(x)).toBe(true);
  });
  it('takes no arrow when none is as tall as half the diagram', () => {
    const { doc, id } = makeMo();
    const axis = uprightArrows(doc, id)[0];
    const all = uprightArrows(doc, id).map((r) => r.id);
    doc.edit('Shorten', () => { doc.updateArrow(axis.id, { head: { x: axis.head.x, y: axis.tail.y - 3 } }); });
    eraseE(doc, id);
    for (const x of all) expect(doc.arrows.has(x)).toBe(true);
  });
});

describe('Canvas ▸ erasing the E text and arrow of an MO Diagram keeps the diagram where it is on the next edit', () => {
  it('works out the plate\'s margins again, so its place in the frame does not move', () => {
    const { doc, id } = makeMo();
    doc.beforeCommit = (before) => refitFrames(doc, before, POINTS);
    doc.afterForget = (changed) => refitChangedFrames(doc, changed, POINTS);
    const L = doc.style.bondLength;
    const was = plateFromBox(shapeBox(doc.shapes.get(id)!), doc.shapes.get(id)!.plate!, L).at;
    const boxWas = shapeBox(doc.shapes.get(id)!);
    const at = moCaptionRoles(doc.shapes.get(id)!.plate!.mo!).findIndex((r) => 'axis' in r);
    doc.edit('Delete', () => { doc.removeCaption(doc.shapes.get(id)!.frame!.captions[at]); });
    const sh = doc.shapes.get(id)!;
    // (the frame shrank: it fits what is left)
    expect(shapeBox(sh).x1).toBeGreaterThan(boxWas.x1 + 1);
    const now = plateFromBox(shapeBox(sh), sh.plate!, L).at;
    expect(now.x).toBeCloseTo(was.x, 1);
    expect(now.y).toBeCloseTo(was.y, 1);
  });
  it('moves with its contents when every one of them is moved by the same vector, the frame not selected', () => {
    const { doc, id } = makeMo();
    doc.beforeCommit = (before) => refitFrames(doc, before, POINTS);
    doc.afterForget = (changed) => refitChangedFrames(doc, changed, POINTS);
    const L = doc.style.bondLength;
    const sh0 = doc.shapes.get(id)!;
    const was = plateFromBox(shapeBox(sh0), sh0.plate!, L).at;
    const f = sh0.frame!;
    doc.edit('Move', () => {
      for (const c of f.captions) { const k = doc.captions.get(c)!; doc.updateCaption(c, { x: k.x + 50 }); }
      for (const r of f.arrows) { const k = doc.arrows.get(r)!; doc.updateArrow(r, { tail: { x: k.tail.x + 50, y: k.tail.y }, head: { x: k.head.x + 50, y: k.head.y } }); }
      for (const q of f.shapes) { const k = doc.shapes.get(q)!; doc.updateShape(q, { x1: k.x1 + 50, x2: k.x2 + 50, ...(k.poly ? { poly: k.poly.map((v) => ({ x: v.x + 50, y: v.y })) } : {}) }); }
    });
    const sh = doc.shapes.get(id)!;
    const moved = plateFromBox(shapeBox(sh), sh.plate!, L).at;
    expect(moved.x).toBeCloseTo(was.x + 50, 1);
    // (the next redraw of the diagram draws it where it is now)
    doc.edit('Redraw', () => { putPlate(doc, POINTS, sh.plate!, moved, id); });
    const again = doc.shapes.get(id)!;
    expect(shapeBox(again).x1).toBeCloseTo(shapeBox(sh).x1, 1);
    expect(plateFromBox(shapeBox(again), again.plate!, L).at.x).toBeCloseTo(was.x + 50, 1);
  });
});

describe('Canvas ▸ pasting an integer energy before a species named with locants into the Energy Diagram window', () => {
  it('keeps 0 and a larger number before "2-propanol" a cell of its own', () => {
    expect(splitPasteLine('SM,0,2-propanol,5')).toEqual(['SM', '0', '2-propanol', '5']);
    expect(splitPasteLine('SM,5,2-propanol,0')).toEqual(['SM', '5', '2-propanol', '0']);
  });
  it('still keeps locants in order whole', () => {
    expect(splitPasteLine('SM,1,2-diol,5')).toEqual(['SM', '1,2-diol', '5']);
    expect(splitPasteLine('SM,0,1,2-diol,5')).toEqual(['SM', '0', '1,2-diol', '5']);
  });
  it('keeps a number larger than the name\'s first locant a cell of its own, also before a name with two locants', () => {
    expect(splitPasteLine('SM,3,2-propanol,5')).toEqual(['SM', '3', '2-propanol', '5']);
    expect(splitPasteLine('TS,4,2,3-pentanol,7')).toEqual(['TS', '4', '2,3-pentanol', '7']);
  });
});

describe('Canvas ▸ typing the same name back for an MO level whose text was erased draws it again', () => {
  it('starts the name typed in place empty for such a level, so the same name counts as a change', async () => {
    const { doc, id } = makeMo();
    const mo = doc.shapes.get(id)!.plate!.mo!;
    const at = moCaptionRoles(mo).findIndex((r) => 'level' in r && mo.levels[r.level].column === 'left');
    doc.edit('Delete', () => { doc.removeCaption(doc.shapes.get(id)!.frame!.captions[at]); });
    const now = doc.shapes.get(id)!.plate!.mo!;
    const lvl = now.levels.findIndex((l) => l.noText);
    expect(lvl).toBeGreaterThanOrEqual(0);
    const mod = '../src/design/mo';
    const m = await import(/* @vite-ignore */ mod) as typeof import('../src/design/mo');
    expect(m.moNameToEdit(m.toRich(now), { level: lvl })).toBe('');
    const shown = now.levels.findIndex((l) => !l.noText && l.label.trim());
    expect(m.moNameToEdit(m.toRich(now), { level: shown })).toBe(m.toRich(now).levels[shown].label);
  });
});

describe('Canvas ▸ a reaction step names both ends of a structure cut in two by its two pieces', () => {
  it('A-B-C-D-E-F-G with A and G named and erased and C-D cut: the step names D-F and B-C, not D-F twice', () => {
    const doc = new Doc();
    let a: number[] = [], arrow = 0;
    doc.edit('build', () => { a = chain(doc, 7); arrow = stepArrow(doc, ['a' + a[0], 'a' + a[6]]); });
    doc.edit('Erase', () => { doc.removeAtom(a[0]); doc.removeAtom(a[6]); doc.removeBond(bondBetween(doc, a[2], a[3])); });
    const r = doc.arrows.get(arrow)!.step!.reactants;
    expect(r.length).toBe(2);
    expect(r).toContain('a' + a[3]);
    expect(r).toContain('a' + a[1]);
  });
});

describe('Canvas ▸ a reaction step names the largest piece past another erased atom beyond a cut bond', () => {
  it('A to L with A and G erased and C-D cut: the step names H-L (5 atoms), not D-F (3)', () => {
    const doc = new Doc();
    let a: number[] = [], arrow = 0;
    doc.edit('build', () => { a = chain(doc, 12); arrow = stepArrow(doc, ['a' + a[0]]); });
    doc.edit('Erase', () => { doc.removeAtom(a[0]); doc.removeAtom(a[6]); doc.removeBond(bondBetween(doc, a[2], a[3])); });
    expect(doc.arrows.get(arrow)!.step!.reactants).toEqual(['a' + a[7]]);
  });
});

describe('Canvas ▸ a reaction step keeps the larger piece a Smart Scheme frame of its own structure holds', () => {
  it('A-B-C-D-E-F-G in one frame with A erased and C-D cut: the step names D-G, not B-C', () => {
    const doc = new Doc();
    let a: number[] = [], arrow = 0;
    doc.edit('build', () => { a = chain(doc, 7); smartFrame(doc, [...a]); arrow = stepArrow(doc, ['a' + a[0]]); });
    doc.edit('Erase', () => { doc.removeAtom(a[0]); doc.removeBond(bondBetween(doc, a[2], a[3])); });
    expect(doc.arrows.get(arrow)!.step!.reactants).toEqual(['a' + a[3]]);
  });
  it('does not walk through a piece another frame holds to one beyond it', () => {
    const doc = new Doc();
    let a: number[] = [], arrow = 0;
    // A-B-C | D-E | F-G-H-I-J: C-D and E-F cut, A erased; another frame holds D-E, so F-J is not reached through it
    doc.edit('build', () => { a = chain(doc, 10); smartFrame(doc, [a[3]]); arrow = stepArrow(doc, ['a' + a[0]]); });
    doc.edit('Erase', () => { doc.removeAtom(a[0]); doc.removeBond(bondBetween(doc, a[2], a[3])); doc.removeBond(bondBetween(doc, a[4], a[5])); });
    expect(doc.arrows.get(arrow)!.step!.reactants).toEqual(['a' + a[1]]);
  });
});

describe('Canvas ▸ a label of a structure cut in two goes to its larger piece when drawn in the editor', () => {
  it('A to G labeled, A erased and C-D cut: the label is tied to D-G', () => {
    const doc = new Doc();
    let a: number[] = [], label = 0;
    doc.edit('build', () => {
      a = chain(doc, 7);
      label = doc.addCaption({ x: 40, y: 30, runs: [{ text: '1' }], justify: 'center', attach: { atoms: [...a], side: 'below', gap: 5, shift: 0, role: 'label' } }).id;
    });
    doc.beforeCommit = (before) => refitAttached(doc, before, POINTS);
    doc.edit('Erase', () => { doc.removeAtom(a[0]); doc.removeBond(bondBetween(doc, a[2], a[3])); });
    const atoms = doc.captions.get(label)!.attach!.atoms;
    expect(atoms).toContain(a[3]);
    expect(atoms).not.toContain(a[1]);
  });
  it('two pieces of the same size: the one with the lowest atom id, as a reaction step names it, whatever the order of the label\'s atoms', () => {
    const doc = new Doc();
    let a: number[] = [];
    doc.edit('build', () => { a = chain(doc, 5); });
    doc.edit('Erase', () => { doc.removeAtom(a[2]); });
    const lowFirst = attachedAtoms(doc, { atoms: [a[0], a[3]], side: 'below', gap: 5, shift: 0, role: 'label' } as never);
    const lowLast = attachedAtoms(doc, { atoms: [a[3], a[0]], side: 'below', gap: 5, shift: 0, role: 'label' } as never);
    expect([...lowFirst].sort()).toEqual([a[0], a[1]].sort());
    expect([...lowLast].sort()).toEqual([a[0], a[1]].sort());
  });
});

describe('Canvas ▸ erasing the energy arrow of an MO Diagram takes its E text with it', () => {
  it('leaves the texts in step with the diagram\'s names and titles', () => {
    const { doc, id } = makeMo();
    const axis = uprightArrows(doc, id)[0];
    const before = doc.shapes.get(id)!.frame!.captions.length;
    doc.edit('Delete', () => { doc.removeArrow(axis.id); });
    const sh = doc.shapes.get(id)!;
    expect(sh.plate!.mo!.axis).toBe(false);
    expect(sh.frame!.captions.length).toBe(before - 1);
    expect(sh.frame!.captions.length).toBe(moCaptionRoles(sh.plate!.mo!).length);
    expect([...doc.captions.values()].some((c) => c.runs.map((r) => r.text).join('') === 'E')).toBe(false);
    doc.undo();
    expect(doc.shapes.get(id)!.frame!.captions.length).toBe(before);
  });
});

describe('Canvas ▸ naming a structure by its larger piece stays quick with thousands of pieces', () => {
  it('a step naming erased atoms of a chain with every second atom erased takes time in step with the chain', () => {
    growsInStep((N) => {
      const doc = new Doc();
      let a: number[] = [];
      doc.edit('build', () => {
        a = chain(doc, N);
        stepArrow(doc, a.filter((_, i) => i % 2 === 1).slice(0, N / 20).map((x) => 'a' + x));
      });
      doc.edit('Erase', () => { for (let i = 1; i < N; i += 2) doc.removeAtom(a[i]); });
      expect(doc.atoms.size).toBe(N / 2);
    }, 16000);
  }, 120000);
  it('a chain with the first atom erased, C-D cut and every second atom past the cut erased takes time in step with the chain', () => {
    growsInStep((N) => {
      const doc = new Doc();
      let a: number[] = [], arrow = 0;
      doc.edit('build', () => { a = chain(doc, N); arrow = stepArrow(doc, [a[0], ...a.filter((_, i) => i >= 5 && i % 2 === 1).slice(0, 200)].map((x) => 'a' + x)); });
      doc.edit('Erase', () => {
        doc.removeAtom(a[0]);
        doc.removeBond(bondBetween(doc, a[2], a[3]));
        for (let i = 5; i < N; i += 2) doc.removeAtom(a[i]);
      });
      // (the pieces: B-C and D-E have two atoms, the others one: the one with the lowest id of the two largest)
      expect(doc.arrows.get(arrow)!.step!.reactants[0]).toBe('a' + a[1]);
    }, 8001);
  }, 120000);
});

describe('Canvas ▸ erasing every second atom of a long chain in a Smart Scheme stays quick', () => {
  it('a chain with every second atom erased keeps every piece in the frame, in time in step with the chain', () => {
    growsInStep((N) => {
      const doc = new Doc();
      let a: number[] = [], f = 0;
      doc.edit('build', () => { a = chain(doc, N); f = smartFrame(doc, [a[0]]); });
      doc.edit('Erase', () => { for (let i = 1; i < N; i += 2) doc.removeAtom(a[i]); });
      expect(doc.shapes.get(f)!.frame!.atoms.length).toBe(N / 2);
    }, 9000);
  }, 60000);
});

describe('Canvas ▸ pasting a long row of whole numbers into the Energy Diagram window stays quick', () => {
  it('splits a long row of integers on one line in time in step with its length', () => {
    growsInStep((n) => {
      const cells = splitPasteLine(Array.from({ length: n }, (_, i) => String(i % 90)).join(','));
      expect(cells.length).toBe(n);
    }, 40000);
  });
});

describe('Canvas ▸ pasting a line with a quote in it into the Energy Diagram window splits only where a cell is quoted', () => {
  it('keeps a decimal-comma energy after a quoted name whole', () => {
    expect(splitPasteLine('"1,2-diol", 1,5e-3 a.u.')).toEqual(['1,2-diol', '1,5e-3 a.u.']);
    expect(splitPasteLine('"1,2-diol",0.0')).toEqual(['1,2-diol', '0.0']);
  });
  it('keeps a name with prime marks, 2",3"-diol, in one cell', () => {
    expect(splitPasteLine('2",3"-diol')).toEqual(['2",3"-diol']);
  });
  it('splits what is not quoted as the line would without the quoted cell', () => {
    expect(splitPasteLine('"a",12,15')).toEqual(['a', '12', '15']);
    expect(splitPasteLine('"SM",1,5,"TS",2,5')).toEqual(['SM', '1', '5', 'TS', '2', '5']);
    expect(splitPasteLine('SM,TS,"1,2-diol"')).toEqual(['SM', 'TS', '1,2-diol']);
    expect(splitPasteLine('SM,"1,2-diol",0.0')).toEqual(['SM', '1,2-diol', '0.0']);
    expect(splitPasteLine('"a",')).toEqual(['a', '']);
  });
});

describe('Canvas ▸ pasting a line with mixed comma spacing into the Energy Diagram window splits the section without a name', () => {
  it('reads "SM,0,TS, 15" as four cells', () => {
    expect(splitPasteLine('SM,0,TS, 15')).toEqual(['SM', '0', 'TS', '15']);
  });
  it('reads "SM,0,1,2-diol, 15" as the name, 0, the name with locants and 15', () => {
    expect(splitPasteLine('SM,0,1,2-diol, 15')).toEqual(['SM', '0', '1,2-diol', '15']);
  });
  it('still keeps a name with a comma put back whole', () => {
    expect(splitPasteLine('1,2-diol, 0.0')).toEqual(['1,2-diol', '0.0']);
  });
});

describe('Canvas ▸ pasting names with several locant sets, a prefix or prime marks into the Energy Diagram window keeps each name whole', () => {
  it('keeps 1,2-dibromo-4,5-dimethylbenzene, cis-1,2-diol, N,N\'-DCC and 2,2\'-bipyridine in one cell', () => {
    expect(splitPasteLine('1,2-dibromo-4,5-dimethylbenzene,5')).toEqual(['1,2-dibromo-4,5-dimethylbenzene', '5']);
    expect(splitPasteLine('cis-1,2-diol,0.0')).toEqual(['cis-1,2-diol', '0.0']);
    expect(splitPasteLine("N,N'-DCC,12")).toEqual(["N,N'-DCC", '12']);
    expect(splitPasteLine("2,2'-bipyridine,3")).toEqual(["2,2'-bipyridine", '3']);
  });
  it('takes a double quote, ′ and ″ for prime marks as well', () => {
    expect(splitPasteLine('2",3"-diol,5')).toEqual(['2",3"-diol', '5']);
    expect(splitPasteLine('2,2′-bipyridine,3')).toEqual(['2,2′-bipyridine', '3']);
    expect(splitPasteLine('2,2″-bipyridine,3')).toEqual(['2,2″-bipyridine', '3']);
  });
  it('does not take a species label such as TS-1 or Int-1 for a prefix of the name', () => {
    expect(splitPasteLine('TS-1,2,2-propanol,5')).toEqual(['TS-1', '2,2-propanol', '5']);
    expect(splitPasteLine('Int-1,2,2-propanol,5')).toEqual(['Int-1', '2,2-propanol', '5']);
    expect(splitPasteLine('trans-2,3-butanediol,4')).toEqual(['trans-2,3-butanediol', '4']);
  });
});

describe('Canvas ▸ pasting a name with commas and a decimal-comma energy without a space keeps the energy whole', () => {
  it('reads "1,2-diol,1,5e-3 a.u." as the name and the energy', () => {
    expect(splitPasteLine('1,2-diol,1,5e-3 a.u.')).toEqual(['1,2-diol', '1,5e-3 a.u.']);
    expect(splitPasteLine('N,N-DMF,1,5e-3 kJ')).toEqual(['N,N-DMF', '1,5e-3 kJ']);
  });
  it('still splits "TS,12,15" into three cells', () => {
    expect(splitPasteLine('TS,12,15')).toEqual(['TS', '12', '15']);
  });
});
