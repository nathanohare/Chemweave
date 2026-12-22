// @vitest-environment jsdom
//
// Chiral axes (Ra or Sa) in the harder cases: ortho groups written as abbreviations, a cyclic allene from
// a 3-D molfile, a ring flipped in a drawing with depths, an axis whose rings lie in one plane, damaged
// files. A drawing's own Ra or Sa is compared before and after (IUPAC 2013 recommendations, P-93.5.1).

import { describe, expect, it } from 'vitest';
import { Doc, type BondDisplay } from '../src/model';
import { axialTags, axesInSpace, readMol } from '../src/chem/axial';
import { withAxes } from '../src/chem/axis-3d';
import { cleanUpOptions } from '../src/chem/cleanup';
import { axisTurns, drawnAxes } from '../src/chem/axis-keep';
import { flipMadeOtherMolecule } from '../src/chem/flip-mirror';
import { toMolfile } from '../src/chem/molfile';
import type { M3 } from '../src/chem/perspective';
import { plainMeasure } from '../src/chem/reaction';
import { Editor } from '../src/editor/editor';
import { sheetTurn } from '../src/editor/perspective';
import { Renderer } from '../src/render/renderer';

window.requestAnimationFrame = () => 0;

type A = [z: number, x: number, y: number, label?: string];
type B = [a: number, b: number, order: number, display?: BondDisplay];
type Shape = [A[], B[]];
const L = 30, H = Math.sqrt(3) / 2;

function editing([atoms, bonds]: Shape): { d: Doc; ids: number[]; ed: Editor } {
  const d = new Doc();
  const ids: number[] = [];
  d.bulk(() => {
    for (const [z, x, y, label] of atoms) ids.push(d.addAtom(x * L, -y * L, z, label ? { label } : undefined).id);
    for (const [a, b, o, s] of bonds) d.addBond(ids[a], ids[b], o, s ?? 'solid');
  });
  const canvas = document.createElement('canvas');
  canvas.getContext = () => null;
  const ed = new Editor(d, new Renderer(canvas, canvas), document.createElement('div'));
  ed.paused = true;
  const pm = plainMeasure(d);
  Object.assign(ed, { measure: () => pm, fullMeasure: () => pm });
  return { d, ids, ed };
}
const labels = (d: Doc, ids: number[]) => {
  const ex = toMolfile(d, ids);
  // (atoms made from an abbreviation are no axis end, as in the drawing's labels)
  return axialTags(ex.molblock, ex.map.flatMap((id, i) => (id < 0 || d.atoms.get(id)!.label ? [i] : []))).bonds.map((b) => b[2]).join(',');
};
const looks = (d: Doc) => [...d.bonds.values()].filter((b) => b.display !== 'solid').map((b) => b.display);

const hex = (cx: number, cy = 0): A[] => Array.from({ length: 6 }, (_, k): A => [6, cx + Math.cos((k * Math.PI) / 3), cy + Math.sin((k * Math.PI) / 3)]);
const ring = (o: number): B[] => Array.from({ length: 6 }, (_, k): B => [o + k, o + ((k + 1) % 6), k % 2 ? 1 : 2]);

/**
 * A biphenyl, its axis across the page (ring atoms 0-5 left, 6-11 right, axis 0–9), with four ortho groups,
 * atoms 12-15: on atoms 1, 5 (left, above and below) and 8, 10 (right). `at`: the bond with the wedge,
 * a ring edge (1–2) or the bond to the first group.
 */
function biaryl(groups: (string | number)[], at: 'edge' | 'group', display: BondDisplay): Shape {
  const atoms: A[] = [...hex(0), ...hex(3)];
  const bonds: B[] = [...ring(0), ...ring(6), [0, 9, 1]];
  [1, 5, 8, 10].forEach((c, k) => {
    const g = groups[k], cx = c < 6 ? 0 : 3;
    atoms.push([typeof g === 'number' ? g : 6, cx + 2 * (atoms[c][1] - cx), 2 * atoms[c][2], typeof g === 'string' ? g : undefined]);
    bonds.push([c, 12 + k, 1]);
  });
  if (at === 'edge') bonds[1][3] = display;
  else bonds[13][3] = display;
  return [atoms, bonds];
}

describe('Flip, Preserve Stereochemistry', () => {
  it('keeps the axis of a biaryl whose ortho groups are abbreviations', () => {
    for (const g of [['OMe', 'OEt', 'OMe', 'OEt'], ['Me', 'Et', 'Et', 'Me'], ['CO2Me', 'CO2Et', 'OMe', 'OBn']]) for (const at of ['edge', 'group'] as const) for (const axis of ['h', 'v'] as const) for (const part of [[...Array(16).keys()], [0, 1, 2, 3, 4, 5, 12, 13], [6, 7, 8, 9, 10, 11, 14, 15]]) {
      const { d, ids, ed } = editing(biaryl(g, at, 'bold'));
      const was = labels(d, ids);
      expect(was).toMatch(/^[RS]a$/);
      ed.sel.atoms = new Set(part.map((i) => ids[i]));
      ed.flip(axis, true);
      expect(ed.lastFlipAxisLost || labels(d, ids) === was, `${g} ${at} ${axis} ${part.length}`).toBe(true);
      if (axis === 'v') expect(labels(d, ids)).toBe(was);
    }
  });
  it('tells two generic groups (R1, R2) apart', () => {
    const { d, ids } = editing(biaryl(['R1', 'R2', 'R1', 'R2'], 'edge', 'bold'));
    expect(drawnAxes(d, ids).map((x) => x.ranked)).toEqual([true]);
    const same = editing(biaryl(['R1', 'R1', 'R1', 'R1'], 'edge', 'bold'));
    expect(drawnAxes(same.d, same.ids)).toEqual([]);
  });
  it('keeps a hollow wedge hollow', () => {
    const { d, ids, ed } = editing(biaryl([8, 6, 8, 6], 'group', 'hollowWedge'));
    const was = labels(d, ids);
    ed.sel.atoms = new Set([0, 1, 2, 3, 4, 5, 12, 13].map((i) => ids[i]));
    ed.flip('v', true);
    expect(labels(d, ids)).toBe(was);
    expect(looks(d).filter((x) => x === 'wedge')).toEqual([]);
  });
  it('turns over one of two wedges when only its end was flipped', () => {
    const [atoms, bonds] = biaryl([8, 6, 8, 6], 'group', 'wedge');
    // (a wedge on the other ring too, reading the same)
    for (const second of ['wedge', 'hashWedge'] as const) {
      const both = bonds.map((b): B => [...b]);
      both[15][3] = second;
      const { d, ids } = editing([atoms, both]);
      const was = drawnAxes(d, ids);
      if (!was.length) continue;
      // (one of the two wedges turned over, as a partial mirror image leaves them: they then disagree)
      const mixed = new Map<number, BondDisplay>([[[...d.bonds.keys()][13], 'hashWedge']]);
      expect(axisTurns(d, ids, was, undefined, mixed)).toEqual([[[...d.bonds.keys()][13], 'wedge']]);
      return;
    }
    expect.fail('neither wedge on the second ring agrees with the first');
  });
  it('a later turn in 3-D keeps the axis of a ring flipped in a drawing with depths', () => {
    const turnY = (deg: number): M3 => { const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180); return [c, 0, s, 0, 1, 0, -s, 0, c]; };
    for (const part of [[0, 1, 2, 3, 4, 5, 12, 13], [6, 7, 8, 9, 10, 11, 14, 15]]) for (const twist of [50, 70, 110]) {
      const { d, ids, ed } = editing(biaryl([8, 6, 8, 6], 'group', 'wedge'));
      const was = labels(d, ids);
      // the left ring stands across the page, its O toward the reader as its wedge says
      const t = (twist * Math.PI) / 180;
      d.bulk(() => ids.forEach((id, i) => {
        const y = -d.atoms.get(id)!.y;
        d.updateAtom(id, i < 6 || i === 12 || i === 13 ? { y: -y * Math.cos(t), depth: y * Math.sin(t) } : { depth: 0 });
      }));
      const start = labels(d, ids);
      ed.sel.atoms = new Set(part.map((i) => ids[i]));
      ed.flip('v', true);
      expect(ed.lastFlipAxisLost).toBe(false);
      expect(labels(d, ids)).toBe(start);
      const p = sheetTurn(d, ids);
      d.edit('Turn', () => { p.apply(d, turnY(5), true); });
      expect(labels(d, ids), `${part[0]} ${twist} ${was}`).toBe(start);
    }
  });
  it('a turn in 3-D after Clean Up keeps the axis', () => {
    const turnY = (deg: number): M3 => { const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180); return [c, 0, s, 0, 1, 0, -s, 0, c]; };
    const turnX = (deg: number): M3 => { const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180); return [1, 0, 0, 0, c, -s, 0, s, c]; };
    const lost: string[] = [];
    let tried = 0;
    for (const twist of [30, 70, 110]) for (const [name, m] of [40, 60, 85, 120, 160].flatMap((g): [string, M3][] => [[`y ${g}`, turnY(g)], [`x ${g}`, turnX(g)]])) {
      const { d, ids } = editing(biaryl([8, 6, 8, 6], 'group', 'wedge'));
      const t = (twist * Math.PI) / 180;
      d.bulk(() => ids.forEach((id, i) => {
        const y = -d.atoms.get(id)!.y;
        d.updateAtom(id, i < 6 || i === 12 || i === 13 ? { y: -y * Math.cos(t), depth: y * Math.sin(t) } : { depth: 0 });
      }));
      const first = sheetTurn(d, ids);
      d.edit('Turn', () => { first.apply(d, m, true); });
      const start = labels(d, ids);
      if (!start) continue;
      for (const o of cleanUpOptions(d, new Set(ids))) {
        const undo = [...ids].map((id) => ({ id, ...d.atoms.get(id)! })), was = [...d.bonds.values()].map((b) => ({ id: b.id, display: b.display, a1: b.a1, a2: b.a2 }));
        d.bulk(() => {
          for (const [id, pt] of o.pos) d.updateAtom(id, { x: pt.x, y: pt.y, ...(o.depth?.has(id) ? { depth: o.depth.get(id) } : {}) });
          for (const [id, display] of o.displays) d.updateBond(id, { display });
        });
        const p = sheetTurn(d, ids);
        d.edit('Turn', () => { p.apply(d, turnY(5), true); });
        tried++;
        if (labels(d, ids) !== start) lost.push(`${twist} ${name} ${o.label}: ${start} to ${labels(d, ids)}`);
        d.bulk(() => {
          for (const a of undo) d.updateAtom(a.id, { x: a.x, y: a.y, depth: a.depth, xyz: a.xyz });
          for (const b of was) d.updateBond(b.id, b);
        });
      }
    }
    expect(tried).toBeGreaterThan(50);
    expect(lost).toEqual([]);
  });
  it('keeps the axis where the bond between the rings is stored as a 1½ bond', () => {
    const [atoms, bonds] = biaryl([8, 6, 8, 6], 'edge', 'bold');
    bonds[12][2] = 1.5;
    const { d, ids, ed } = editing([atoms, bonds]);
    const was = labels(d, ids);
    expect(was).toMatch(/^[RS]a$/);
    ed.sel.atoms = new Set([0, 1, 2, 3, 4, 5, 12, 13].map((i) => ids[i]));
    ed.flip('v', true);
    expect(labels(d, ids)).toBe(was);
  });
  it('takes a damaged file with many copies of each bond, or with every atom joined to every other', () => {
    const copies: Shape = [hex(0), ring(0).flatMap((b): B[] => Array.from({ length: 30 }, () => [...b]))];
    copies[0].push([8, 2, 0]);
    copies[1].push([0, 6, 1, 'wedge']);
    const all: Shape = [Array.from({ length: 40 }, (_, i): A => [6, 3 * Math.cos(i), 3 * Math.sin(i)]), []];
    for (let i = 0; i < 40; i++) for (let k = 0; k < i; k++) all[1].push([i, k, 1, i === 1 ? 'wedge' : undefined]);
    for (const shape of [copies, all]) {
      const { d, ids } = editing(shape);
      const t = performance.now();
      drawnAxes(d, ids);
      // (followed one by one, the copies alone make 30 × 30 × 30 × 30 × 30 paths from each atom)
      expect(performance.now() - t).toBeLessThan(1500);
    }
  });
  it('takes a double bond drawn twice between the same atoms', () => {
    const { d, ids, ed } = editing([[[6, 0, 0], [6, 1, 0], [6, 1.5, H], [8, 1.5, -H]], [[0, 1, 2], [0, 1, 2], [1, 2, 1, 'wedge']]]);
    ed.sel.atoms = new Set(ids);
    expect(() => ed.flip('h', true)).not.toThrow();
  });
  it('takes an atom with a charge of a billion', () => {
    const { d, ids } = editing(biaryl([8, 6, 8, 6], 'group', 'wedge'));
    d.bulk(() => { for (const i of [12, 13, 14, 15]) d.updateAtom(ids[i], { charge: 1e9 }); });
    const t = performance.now();
    drawnAxes(d, ids);
    expect(performance.now() - t).toBeLessThan(1000);
    expect(Math.max(...readMol(toMolfile(d, ids).molblock)!.atoms.map((a) => a.h))).toBeLessThan(9);
  });
  it('looks for the rings of a long polyene once', () => {
    const n = 6000;
    const atoms: A[] = Array.from({ length: n }, (_, i): A => [6, i * H, i % 2 ? 0.5 : 0]);
    const bonds: B[] = atoms.slice(1).map((_, i): B => [i, i + 1, i % 2 ? 1 : 2]);
    atoms.push([8, H, 1.5]);
    bonds.push([1, n, 1, 'wedge']);
    const { d, ids } = editing([atoms, bonds]);
    drawnAxes(d, ids);
    const t = performance.now();
    drawnAxes(d, ids);
    // (a search through the chain for each double bond: about a second for this one)
    expect(performance.now() - t).toBeLessThan(400);
  });
});

describe('a plain flip', () => {
  it('of one ring of a biphenyl whose axis is not chiral makes no other molecule', () => {
    const { d, ids, ed } = editing([[...hex(0), ...hex(3)], [...ring(0).map((b, k): B => (k === 1 ? [1, 2, 1, 'wedge'] : b)), ...ring(6), [0, 9, 1]]]);
    expect(drawnAxes(d, ids).map((x) => x.ranked)).toEqual([false]);
    ed.sel.atoms = new Set(ids.slice(6));
    expect(ed.flip('v')).toBe(true);
  });
  it('that turns only the axis over says so, and not that stereocenters were inverted', async () => {
    const { d, ids, ed } = editing(biaryl([8, 6, 8, 6], 'group', 'wedge'));
    const before = toMolfile(d, ids).molblock;
    ed.sel.atoms = new Set([6, 7, 8, 9, 10, 11, 14, 15].map((i) => ids[i]));
    expect(ed.flip('v')).toBe('stereo');
    const after = toMolfile(d, ids).molblock;
    expect(await flipMadeOtherMolecule(before, after, async () => 'C[C@H](O)c1ccccc1')).toBe('axis');
    expect(await flipMadeOtherMolecule(before, after, async (m) => (m === before ? 'C[C@H](O)F' : 'C[C@@H](O)F'))).toBe(true);
  });
});

describe('a 3-D molfile', () => {
  const f = (v: number) => v.toFixed(4).padStart(10), n3 = (v: number) => String(v).padStart(3);
  const molfile = (atoms: [string, number, number, number][], bonds: [number, number, number][]) => ['x', '  test'.padEnd(20) + '3D', '',
    `${n3(atoms.length)}${n3(bonds.length)}  0  0  0  0  0  0  0  0999 V2000`,
    ...atoms.map(([s, x, y, z]) => `${f(x)}${f(y)}${f(z)} ${s.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
    ...bonds.map(([a, b, o]) => `${n3(a + 1)}${n3(b + 1)}${n3(o)}  0`), 'M  END', ''].join('\n');

  it('of a cyclic allene (cyclonona-1,2-diene) keeps its axis', () => {
    // C1=C2=C3 along x, the ring's CH2 groups leaving C1 up and C3 toward the reader, or away from it
    const bonds: [number, number, number][] = [[0, 1, 2], [1, 2, 2], ...Array.from({ length: 7 }, (_, k): [number, number, number] => [k + 2, (k + 3) % 9, 1])];
    const flat = molfile(Array.from({ length: 9 }, (_, k): [string, number, number, number] => ['C', 2 * Math.cos((k * 2 * Math.PI) / 9), 2 * Math.sin((k * 2 * Math.PI) / 9), 0]), bonds);
    const got = [1, -1].map((s) => {
      const solid = molfile([['C', -1.3, 0, 0], ['C', 0, 0, 0], ['C', 1.3, 0, 0], ['C', 2, 0, 1.3 * s], ['C', 1.8, 1.4, 2 * s], ['C', 0.7, 2.4, 1.8 * s], ['C', -0.7, 2.8, 1.4 * s], ['C', -1.8, 2.4, 0.8 * s], ['C', -2, 1.3, 0]], bonds);
      expect(axesInSpace(readMol(solid)!).map((x) => x.held)).toEqual([true]);
      const w = withAxes(solid, flat)!;
      expect(w.shown).toBe(1);
      return axialTags(w.molblock).atoms.map((x) => x[1]).join();
    });
    expect(got[0]).toMatch(/^[RS]a$/);
    expect(got[1]).toBe(got[0] === 'Ra' ? 'Sa' : 'Ra');
  });

  it('with one twisted axis and one whose rings lie in one plane gets no label for the flat one', () => {
    // 1,3-diaryl-2-chlorobenzene: the C–Cl bond is beside both axes
    const mid: [number, number][] = Array.from({ length: 6 }, (_, k) => [1.4 * Math.cos((k * Math.PI) / 3 + Math.PI / 6), 1.4 * Math.sin((k * Math.PI) / 3 + Math.PI / 6)]);
    const atoms: [string, number, number, number][] = mid.map(([x, y]) => ['C', x, y, 0]);
    const bonds: [number, number, number][] = ring(0).map(([a, b, o]) => [a, b, o]);
    const aryl = (from: number, twist: number) => {
      const [px, py] = mid[from], l = Math.hypot(px, py), ux = px / l, uy = py / l, c = Math.cos(twist), s = Math.sin(twist), base = atoms.length;
      const at = (along: number, across: number): [number, number, number] => [px + ux * along - uy * across * c, py + uy * along + ux * across * c, across * s];
      for (let k = 0; k < 6; k++) atoms.push(['C', ...at(2.9 - 1.4 * Math.cos((k * Math.PI) / 3), 1.4 * Math.sin((k * Math.PI) / 3))]);
      bonds.push(...ring(base).map(([a, b, o]): [number, number, number] => [a, b, o]), [from, base, 1]);
      atoms.push(['Cl', ...at(1.35, 2.7)], ['C', ...at(1.35, -2.7)]);
      bonds.push([base + 1, base + 6, 1], [base + 5, base + 7, 1]);
    };
    aryl(0, Math.PI / 2.2);
    aryl(2, 0);
    atoms.push(['Cl', 0, 3.1, 0], ['C', 2.4, -2.1, 0], ['O', -2.4, -2.1, 0]);
    bonds.push([1, atoms.length - 3, 1], [5, atoms.length - 2, 1], [3, atoms.length - 1, 1]);
    const solid = molfile(atoms, bonds);
    const axes = axesInSpace(readMol(solid)!);
    expect(axes.map((x) => x.turn === 0).sort()).toEqual([false, true]);
    const w = withAxes(solid, molfile(atoms.map(([s, x, y]) => [s, x, y, 0]), bonds))!;
    expect(w.shown).toBe(1);
    expect(axialTags(w.molblock).bonds.length).toBe(1);
  });
});
