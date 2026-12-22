// @vitest-environment jsdom
//
// Focal points (feature file II): the spot on a structure that counts as its middle when lining
// things up. Kept as marks on atoms (one atom, a bond's two, or a ring's), so it moves and turns
// with the structure, goes into ChemDraw files and comes back, and Align, Distribute, Arrange and
// Clean Up Reaction line structures up on it.

import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import {
  alignPoint, clearFocal, focalAtoms, focalKind, focalPoint, focalTarget, largestRing, parseFocalPrefs, setFocal, setFocalDefault, tidyFocal, DEFAULT_FOCAL_PREFS,
} from '../src/chem/focal';
import { units, alignOffsets, distributeOffsets, joinGroups, POINTS, type Selection } from '../src/editor/arrange';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { plainMeasure } from '../src/chem/reaction';
import { planCleanUp } from '../src/chem/scheme-layout';

const sel = (s: Partial<Selection>): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set(), ...s });

/** A benzene ring centred at (x, y) with a chain of `tail` carbons going down from its bottom atom. */
function arene(doc: Doc, x: number, y: number, tail = 0): { ring: number[]; chain: number[] } {
  const L = 14.4;
  const ring: number[] = [];
  for (let k = 0; k < 6; k++) {
    const a = (Math.PI / 3) * k - Math.PI / 2;
    ring.push(doc.addAtom(x + L * Math.cos(a), y + L * Math.sin(a)).id);
  }
  for (let k = 0; k < 6; k++) doc.addBond(ring[k], ring[(k + 1) % 6], k % 2 ? 1 : 2);
  const chain: number[] = [];
  let prev = ring[3];
  for (let k = 0; k < tail; k++) {
    const p = doc.atoms.get(prev)!;
    const a = doc.addAtom(p.x + (k % 2 ? 12 : -12), p.y + 7.2).id;
    doc.addBond(prev, a);
    chain.push(a);
    prev = a;
  }
  return { ring, chain };
}

describe('a ring of more than 8 atoms', () => {
  it('is the largest ring, not a phenyl on it, and can be a focal point', () => {
    const doc = new Doc();
    const { big, small } = doc.edit('build', () => {
      const { ring: small } = arene(doc, 100, 0);
      const big = Array.from({ length: 14 }, (_, k) => doc.addAtom(32 * Math.cos((2 * Math.PI * k) / 14), 32 * Math.sin((2 * Math.PI * k) / 14)).id);
      big.forEach((a, k) => doc.addBond(a, big[(k + 1) % 14]));
      doc.addBond(big[0], small[0]);
      return { big, small };
    });
    const all = [...big, ...small];
    expect(new Set(largestRing(doc, all, { x: 60, y: 0 }))).toEqual(new Set(big));
    expect(alignPoint(doc, all, { x: 60, y: 0 }, 'ring')!.x).toBeCloseTo(0, 6);
    expect(new Set(focalTarget(doc, { atoms: new Set(big), bonds: new Set() }))).toEqual(new Set(big));
    // (fused rings: one of the two, not the line round both)
    const two = new Doc();
    const ids = two.edit('build', () => {
      const { ring: r } = arene(two, 0, 0);
      const x = [r[1], r[2]].map((id) => two.atoms.get(id)!);
      const more = [[1.5, -1], [2.5, -0.5], [2.5, 0.5], [1.5, 1]].map(([i, j]) => two.addAtom(x[0].x + 14 * i, 14 * j).id);
      [r[1], ...more, r[2]].forEach((a, k, l) => { if (k) two.addBond(l[k - 1], a); });
      return [...r, ...more];
    });
    expect(largestRing(two, ids, { x: 0, y: 0 })).toHaveLength(6);
  });
});

describe('focal point marks', () => {
  it('a ring, a bond or an atom, and its middle', () => {
    const doc = new Doc();
    const s = doc.edit('build', () => arene(doc, 0, 0, 3));
    expect(focalKind(doc, doc.fragmentOf(s.ring[0]))).toBeNull();
    doc.edit('set', () => setFocal(doc, s.ring));
    expect(focalKind(doc, doc.fragmentOf(s.ring[0]))).toBe('ring');
    const p = focalPoint(doc, doc.fragmentOf(s.ring[0]))!;
    expect(p.x).toBeCloseTo(0, 6);
    expect(p.y).toBeCloseTo(0, 6);
    // setting another spot replaces the first
    doc.edit('set', () => setFocal(doc, [s.chain[0], s.chain[1]]));
    expect(focalKind(doc, doc.fragmentOf(s.ring[0]))).toBe('bond');
    expect(focalAtoms(doc, doc.fragmentOf(s.ring[0])).sort()).toEqual([s.chain[0], s.chain[1]].sort());
    doc.edit('reset', () => clearFocal(doc, doc.fragmentOf(s.ring[0])));
    expect(focalPoint(doc, doc.fragmentOf(s.ring[0]))).toBeNull();
  });

  it('what a selection names: one atom, a bond, or exactly one ring', () => {
    const doc = new Doc();
    const s = doc.edit('build', () => arene(doc, 0, 0, 2));
    expect(focalTarget(doc, { atoms: new Set([s.ring[0]]), bonds: new Set() })).toEqual([s.ring[0]]);
    expect(focalTarget(doc, { atoms: new Set([s.ring[0], s.ring[1]]), bonds: new Set() })?.length).toBe(2);
    expect(focalTarget(doc, { atoms: new Set([s.ring[0], s.ring[2]]), bonds: new Set() })).toBeNull();
    expect(focalTarget(doc, { atoms: new Set(s.ring), bonds: new Set() })?.length).toBe(6);
    expect(focalTarget(doc, { atoms: new Set([...s.ring, s.chain[0]]), bonds: new Set() })).toBeNull();
  });

  it('with the Largest ring preference, a structure without its own lines up on its ring', () => {
    const doc = new Doc();
    const s = doc.edit('build', () => arene(doc, 0, 0, 4));
    const atoms = [...doc.fragmentOf(s.ring[0])];
    expect(alignPoint(doc, atoms, { x: 0, y: 30 }, 'box')).toBeNull();
    const p = alignPoint(doc, atoms, { x: 0, y: 30 }, 'ring')!;
    expect(p.y).toBeCloseTo(0, 6);
  });

  it('settings from a file: anything odd keeps its default', () => {
    expect(parseFocalPrefs(undefined)).toEqual(DEFAULT_FOCAL_PREFS);
    expect(parseFocalPrefs({ look: 'mass', dflt: 'ring', distribute: 'focal', tipShown: true })).toEqual({ look: 'mass', dflt: 'ring', distribute: 'focal', align: 'auto', tipShown: true });
    // Distribute is automatic by default; an older settings file's 'gaps' was only the old default, so it reads as automatic
    expect(parseFocalPrefs({}).distribute).toBe('auto');
    expect(parseFocalPrefs({ distribute: 'gaps' }).distribute).toBe('auto');
    expect(parseFocalPrefs({ distribute: 'gaps-only' }).distribute).toBe('gaps-only');
    // Align Center and Middle: an older file has no choice, which reads as Automatic (how they always worked)
    expect(parseFocalPrefs({}).align).toBe('auto');
    expect(parseFocalPrefs({ align: 'box' }).align).toBe('box');
    expect(parseFocalPrefs({ align: 'focal' }).align).toBe('focal');
    expect(parseFocalPrefs({ align: 'odd' }).align).toBe('auto');
    expect(parseFocalPrefs({ look: 'star', dflt: 7 }).look).toBe('target');
  });
});

describe('lining up on focal points', () => {
  /** Three arenes with different tails, rings at different heights, each ring its focal point. */
  function row() {
    const doc = new Doc();
    const parts = doc.edit('build', () => [arene(doc, 0, 0, 0), arene(doc, 60, 10, 4), arene(doc, 120, -6, 2)]);
    doc.edit('focal', () => { for (const p of parts) setFocal(doc, p.ring); });
    const all = sel({ atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()) });
    return { doc, parts, us: units(doc, all, POINTS) };
  }

  it('Align Middle puts every ring at the same height', () => {
    const { us } = row();
    const off = alignOffsets(us, 'vcenter');
    const ys = us.map((u, i) => u.focus!.y + off[i].y);
    expect(ys[1]).toBeCloseTo(ys[0], 6);
    expect(ys[2]).toBeCloseTo(ys[0], 6);
  });

  it('Distribute by focal points spaces the rings evenly', () => {
    const { us } = row();
    const off = distributeOffsets(us, 'h', 'focal');
    const xs = us.map((u, i) => u.focus!.x + off[i].x).sort((a, b) => a - b);
    expect(xs[1] - xs[0]).toBeCloseTo(xs[2] - xs[1], 6);
  });

  it('Distribute on automatic spaces the focal points when the structures have one set', () => {
    const { us } = row();
    const auto = distributeOffsets(us, 'h', 'auto');
    const focal = distributeOffsets(us, 'h', 'focal');
    expect(auto).toEqual(focal);
    const xs = us.map((u, i) => u.focus!.x + auto[i].x).sort((a, b) => a - b);
    expect(xs[1] - xs[0]).toBeCloseTo(xs[2] - xs[1], 6);
  });

  it('Distribute on automatic with only some focal points set spaces by focal points, the rest by their box middles', () => {
    const doc = new Doc();
    const parts = doc.edit('build', () => [arene(doc, 0, 0, 0), arene(doc, 50, 10, 4), arene(doc, 140, -6, 2)]);
    // only the middle structure gets a focal point, on one atom of its tail (off its box middle); the outer two keep none
    doc.edit('focal', () => setFocal(doc, [parts[1].chain[0]]));
    const us = units(doc, sel({ atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()) }), POINTS);
    expect(us.filter((u) => u.focus).length).toBe(1);
    const auto = distributeOffsets(us, 'h', 'auto');
    expect(auto).toEqual(distributeOffsets(us, 'h', 'focal'));
    expect(auto).not.toEqual(distributeOffsets(us, 'h', 'gaps'));
    // the focal point of the marked one and the box middles of the others end up evenly spaced
    const at = (i: number) => (us[i].focus ? us[i].focus!.x : (us[i].box.x1 + us[i].box.x2) / 2) + auto[i].x;
    const xs = [0, 1, 2].map(at).sort((a, b) => a - b);
    expect(xs[1] - xs[0]).toBeCloseTo(xs[2] - xs[1], 6);
    // the outer two stay where they were
    const ends = [0, 1, 2].filter((i) => !us[i].focus);
    for (const i of ends) expect(auto[i].x).toBeCloseTo(0, 6);
  });

  it('Distribute on automatic ignores focal points that only the Largest ring preference gives', () => {
    const doc = new Doc();
    doc.edit('build', () => { arene(doc, 0, 0, 0); arene(doc, 50, 10, 4); arene(doc, 140, -6, 2); });
    setFocalDefault('ring');
    try {
      const us = units(doc, sel({ atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()) }), POINTS);
      expect(us.every((u) => u.focus)).toBe(true); // the preference centers each on its ring
      expect(us.some((u) => u.own)).toBe(false); // but nobody set one
      expect(distributeOffsets(us, 'v', 'auto')).toEqual(distributeOffsets(us, 'v', 'gaps'));
      expect(distributeOffsets(us, 'v', 'auto')).not.toEqual(distributeOffsets(us, 'v', 'focal'));
    } finally { setFocalDefault('box'); }
  });

  it('Distribute on automatic keeps a box drawn round the rest where it is', () => {
    const doc = new Doc();
    const parts = doc.edit('build', () => [arene(doc, 0, 0, 0), arene(doc, 50, 10, 4), arene(doc, 140, -6, 2)]);
    const box = doc.edit('box', () => doc.addShape({ kind: 'rect', x1: -20, y1: -40, x2: 165, y2: 70 }).id);
    doc.edit('focal', () => setFocal(doc, [parts[1].chain[0]]));
    const us = units(doc, sel({ atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()), shapes: new Set([box]) }), POINTS);
    const off = distributeOffsets(us, 'h', 'auto');
    const iBox = us.findIndex((u) => u.shapes.includes(box));
    expect(off[iBox]).toEqual({ x: 0, y: 0 });
    // the structures inside are spaced by focal points among themselves
    const inner = us.filter((_u, i) => i !== iBox);
    expect(off.filter((_o, i) => i !== iBox)).toEqual(distributeOffsets(inner, 'h', 'focal'));
  });

  it('Distribute on automatic keeps a line drawn under the row where it is', () => {
    const doc = new Doc();
    const parts = doc.edit('build', () => [arene(doc, 0, 0, 0), arene(doc, 50, 10, 4), arene(doc, 140, -6, 2)]);
    // a line under the whole row: it spans the row but doesn't contain the structures
    const line = doc.edit('line', () => doc.addShape({ kind: 'line', x1: -20, y1: 90, x2: 165, y2: 90 }).id);
    doc.edit('focal', () => setFocal(doc, [parts[1].chain[0]]));
    const us = units(doc, sel({ atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()), shapes: new Set([line]) }), POINTS);
    const off = distributeOffsets(us, 'h', 'auto');
    const iLine = us.findIndex((u) => u.shapes.includes(line));
    expect(off[iLine]).toEqual({ x: 0, y: 0 });
    expect(off.filter((_o, i) => i !== iLine)).toEqual(distributeOffsets(us.filter((_u, i) => i !== iLine), 'h', 'focal'));
  });

  it('Distribute on automatic spaces a framed structure by its marked focal point, not by its frame', () => {
    const doc = new Doc();
    const parts = doc.edit('build', () => [arene(doc, 0, 0, 0), arene(doc, 50, 10, 4), arene(doc, 140, -6, 2)]);
    // a fitted frame round the middle structure, much wider on the right than the structure, so the
    // frame's middle is well away from the marked atom
    const frame = doc.edit('frame', () => doc.addShape({ kind: 'rect', x1: 30, y1: -20, x2: 110, y2: 60, frame: { atoms: [parts[1].ring[0]], captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: true } }).id);
    doc.edit('focal', () => setFocal(doc, [parts[1].chain[0]]));
    const us = units(doc, sel({ atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()), shapes: new Set([frame]) }), POINTS);
    const iFrame = us.findIndex((u) => u.shapes.includes(frame));
    const marked = doc.atoms.get(parts[1].chain[0])!;
    expect(us[iFrame].own).toBe(true);
    expect(us[iFrame].focus!.x).toBeCloseTo(marked.x, 6);
    const auto = distributeOffsets(us, 'h', 'auto');
    // the marked atom sits halfway between the outer two structures' box middles
    const mid = (i: number) => (us[i].box.x1 + us[i].box.x2) / 2;
    const ends = [0, 1, 2].filter((i) => i !== iFrame);
    expect(marked.x + auto[iFrame].x).toBeCloseTo((mid(ends[0]) + mid(ends[1])) / 2, 6);
  });

  it('Distribute on automatic spaces a wide structure reaching past the others like any other', () => {
    const doc = new Doc();
    // a long chain reaching furthest out both ways, above two small rings and a third with a mark
    const parts = doc.edit('build', () => [arene(doc, 0, 0, 0), arene(doc, 60, 10, 4), arene(doc, 140, -6, 2)]);
    const chain = doc.edit('chain', () => {
      const ids: number[] = [];
      for (let k = 0; k <= 14; k++) ids.push(doc.addAtom(-30 + k * 14, -80 + (k % 2) * 7).id);
      for (let k = 0; k < 14; k++) doc.addBond(ids[k], ids[k + 1]);
      return ids;
    });
    doc.edit('focal', () => setFocal(doc, [parts[1].chain[0]]));
    const us = units(doc, sel({ atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()) }), POINTS);
    expect(us.length).toBe(4);
    const auto = distributeOffsets(us, 'h', 'auto');
    expect(auto).toEqual(distributeOffsets(us, 'h', 'focal'));
    // something moves (not a silent no-op)
    expect(auto.some((o) => Math.abs(o.x) > 1e-6)).toBe(true);
    expect(us.some((u) => u.atoms.includes(chain[0]))).toBe(true);
  });

  it('a group with one marked structure is spaced by that mark, not by another member\'s ring', () => {
    const doc = new Doc();
    const parts = doc.edit('build', () => [arene(doc, 0, 0, 0), arene(doc, 40, 30, 4)]);
    doc.edit('group', () => { for (const id of [...parts[0].ring, ...parts[1].ring, ...parts[1].chain]) doc.atoms.get(id)!.grp = 1; });
    doc.edit('focal', () => setFocal(doc, [parts[1].chain[0]]));
    setFocalDefault('ring');
    try {
      const us = units(doc, sel({ atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()) }), POINTS);
      // the unmarked structure comes first, with the focal point the Largest ring preference gives it
      expect(us[0].own).toBeFalsy();
      const joined = joinGroups(doc, us);
      expect(joined.length).toBe(1);
      expect(joined[0].own).toBe(true);
      const marked = doc.atoms.get(parts[1].chain[0])!;
      expect(joined[0].focus!.x).toBeCloseTo(marked.x, 6);
      expect(joined[0].focus!.y).toBeCloseTo(marked.y, 6);
    } finally { setFocalDefault('box'); }
  });

  it('Distribute on automatic keeps equal gaps for structures with no focal point', () => {
    const doc = new Doc();
    doc.edit('build', () => { arene(doc, 0, 0, 0); arene(doc, 50, 10, 4); arene(doc, 140, -6, 2); });
    const us = units(doc, sel({ atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()) }), POINTS);
    expect(us.some((u) => u.focus)).toBe(false);
    expect(distributeOffsets(us, 'h', 'auto')).toEqual(distributeOffsets(us, 'h', 'gaps'));
  });

  it('Align Middle by box centers ignores focal points; by focal points it uses them', () => {
    const { us } = row();
    // automatic (focal points set): the rings line up
    const auto = alignOffsets(us, 'vcenter', 'auto');
    expect(auto).toEqual(alignOffsets(us, 'vcenter'));
    expect(alignOffsets(us, 'vcenter', 'focal')).toEqual(auto);
    // box centers: the boxes' middles line up on the middle of everything, as in Office
    const box = alignOffsets(us, 'vcenter', 'box');
    expect(box).not.toEqual(auto);
    let all = us[0].box;
    for (const u of us) all = { x1: Math.min(all.x1, u.box.x1), y1: Math.min(all.y1, u.box.y1), x2: Math.max(all.x2, u.box.x2), y2: Math.max(all.y2, u.box.y2) };
    for (const [i, u] of us.entries()) expect((u.box.y1 + u.box.y2) / 2 + box[i].y).toBeCloseTo((all.y1 + all.y2) / 2, 6);
  });

  it('Align Center by focal points with none set lines up box centers halfway between the outermost two', () => {
    const doc = new Doc();
    doc.edit('build', () => { arene(doc, 0, 0, 0); arene(doc, 10, 60, 4); arene(doc, 30, 120, 2); });
    const us = units(doc, sel({ atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()) }), POINTS);
    expect(us.some((u) => u.focus)).toBe(false);
    const mids = us.map((u) => (u.box.x1 + u.box.x2) / 2);
    const want = (Math.min(...mids) + Math.max(...mids)) / 2;
    const off = alignOffsets(us, 'hcenter', 'focal');
    for (const [i, m] of mids.entries()) expect(m + off[i].x).toBeCloseTo(want, 6);
    // automatic with none set is the Office way (the middle of everything)
    expect(alignOffsets(us, 'hcenter', 'auto')).toEqual(alignOffsets(us, 'hcenter', 'box'));
  });

  it('without focal points, Align Middle lines up the boxes as before', () => {
    const doc = new Doc();
    doc.edit('build', () => { arene(doc, 0, 0, 0); arene(doc, 60, 10, 4); });
    const us = units(doc, sel({ atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()) }), POINTS);
    const off = alignOffsets(us, 'vcenter');
    const mid = (i: number) => (us[i].box.y1 + us[i].box.y2) / 2 + off[i].y;
    expect(mid(1)).toBeCloseTo(mid(0), 6);
  });

  it('Clean Up Reaction puts each focal point on the arrow line', () => {
    const doc = new Doc();
    const ids = doc.edit('build', () => {
      const a = arene(doc, 0, 0, 0);
      const b = arene(doc, 120, 8, 4);
      const r = doc.addArrow({ tail: { x: 30, y: 0 }, head: { x: 80, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 2 });
      return { a, b, r: r.id };
    });
    doc.edit('focal', () => { setFocal(doc, ids.a.ring); setFocal(doc, ids.b.ring); });
    const plan = planCleanUp(doc, plainMeasure(doc))!;
    expect(plan).not.toBeNull();
    const arrowY = plan.arrows.get(ids.r)!.tail.y;
    const shift = plan.shifts.get('a' + Math.min(...doc.fragmentOf(ids.b.ring[0]))) ?? { x: 0, y: 0 };
    const ring = focalPoint(doc, doc.fragmentOf(ids.b.ring[0]))!;
    expect(ring.y + shift.y).toBeCloseTo(arrowY, 6);
  });
});

describe('keeping focal points sound', () => {
  it('ChemDraw files keep them', () => {
    const doc = new Doc();
    const s = doc.edit('build', () => arene(doc, 0, 0, 2));
    doc.edit('focal', () => setFocal(doc, [s.chain[0], s.chain[1]]));
    const back = readCdxml(writeCdxml(doc)).doc;
    const marked = [...back.atoms.values()].filter((a) => a.focal);
    expect(marked.length).toBe(2);
    expect(focalKind(back, back.fragmentOf(marked[0].id))).toBe('bond');
    // and a structure without one gains none
    const plain = new Doc();
    plain.edit('build', () => arene(plain, 0, 0, 2));
    expect(writeCdxml(plain)).not.toContain('focal point');
  });

  it('taking out an atom of the focal ring goes back to the middle of the box', () => {
    const doc = new Doc();
    const s = doc.edit('build', () => arene(doc, 0, 0, 2));
    doc.edit('focal', () => setFocal(doc, s.ring));
    let lost = 0;
    doc.beforeCommit = (before) => { lost += tidyFocal(doc, before); };
    doc.edit('Delete', () => doc.removeAtom(s.ring[1]));
    expect(lost).toBeGreaterThan(0);
    expect(focalPoint(doc, doc.fragmentOf(s.ring[0]))).toBeNull();
  });

  it('joining two structures keeps the focal point of the one drawn from', () => {
    const doc = new Doc();
    const p = doc.edit('build', () => [arene(doc, 0, 0, 1), arene(doc, 60, 0, 1)]);
    doc.edit('focal', () => { setFocal(doc, p[0].ring); setFocal(doc, p[1].ring); });
    // a bond drawn from the second structure's tail to the first's
    doc.beforeCommit = (before) => { tidyFocal(doc, before, p[1].chain[0]); };
    doc.edit('Draw', () => doc.addBond(p[1].chain[0], p[0].chain[0]));
    const f = focalAtoms(doc, doc.fragmentOf(p[0].ring[0]));
    expect(f.sort()).toEqual([...p[1].ring].sort());
    expect(p[0].ring.some((id) => doc.atoms.get(id)!.focal)).toBe(false);
  });
});

describe('Align Center and Middle choices as their own commands', () => {
  it('names each choice, gates it like Align, and lists it in Format ▸ Align and the canvas menu', async () => {
    const { readFileSync } = await import('node:fs');
    const { COMMAND_NAMES } = await import('../src/editor/keymap');
    const { whyNot } = await import('../src/editor/can-run');
    const html = readFileSync('index.html', 'utf8');
    const main = readFileSync('src/main.ts', 'utf8');
    const cmds = ['align-hcenter-box', 'align-hcenter-focal', 'align-vcenter-box', 'align-vcenter-focal'];
    for (const c of cmds) {
      expect(COMMAND_NAMES[c], c).toMatch(/^Align (Center|Middle): (Box Centers|Focal Points)$/);
      expect(html, c).toContain(`data-cmd="${c}">${COMMAND_NAMES[c]}</button>`);
      expect(main, c).toContain(`{ cmd: '${c}' }`);
      expect(main, c).toContain(`'${c}': () => align(`);
      expect(whyNot(c, { count: 1 } as never), c).toBe(whyNot('align-hcenter', { count: 1 } as never));
    }
  });
});
