// @vitest-environment jsdom
//
// A chiral axis shown by one wedge (a biaryl's, an allene's) is kept by every command that moves or
// mirrors atoms. The wedge says which atropisomer it is only together with the side of the axis the
// other ring's groups are drawn on, so mirroring one ring in the page draws the other one (IUPAC
// 2013 recommendations, P-93.5.1). Each test compares the drawing's own Ra or Sa before and after;
// which of the two a drawing is, is checked by hand in tests/axial.test.ts.

import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it } from 'vitest';
import { Doc, type BondDisplay } from '../src/model';
import { axialTags } from '../src/chem/axial';
import { cleanUpOptions } from '../src/chem/cleanup';
import { flipMadeOtherMolecule } from '../src/chem/flip-mirror';
import { toMolfile } from '../src/chem/molfile';
import type { M3 } from '../src/chem/perspective';
import { placeView } from '../src/chem/place3d';
import { plainMeasure } from '../src/chem/reaction';
import { Editor } from '../src/editor/editor';
import { prepareTurn, sheetTurn } from '../src/editor/perspective';
import { readScene, sceneToDoc } from '../src/io/chem-formats';
import { flatten3D } from '../src/io/molfile-3d';
import { Renderer } from '../src/render/renderer';
import { respond } from '../src/worker/chem-respond';

window.requestAnimationFrame = () => 0;

type A = [z: number, x: number, y: number];
type B = [a: number, b: number, order: number, display?: BondDisplay];
type Shape = [A[], B[]];
const L = 30, H = Math.sqrt(3) / 2;

/** A drawing of `shape` (y up, bonds 1 long), each atom moved at random by up to half of `jitter`. */
function draw([atoms, bonds]: Shape, jitter = 0, seed = 1): { d: Doc; ids: number[] } {
  let r = seed;
  const rnd = () => { r = (r * 16807) % 2147483647; return (r / 2147483647 - 0.5) * jitter; };
  const d = new Doc();
  const ids: number[] = [];
  d.bulk(() => {
    for (const [z, x, y] of atoms) ids.push(d.addAtom(x * L + rnd(), -y * L + rnd(), z).id);
    for (const [a, b, o, s] of bonds) d.addBond(ids[a], ids[b], o, s ?? 'solid');
  });
  return { d, ids };
}

/**
 * 1,1'-Bi-2-naphthol, its axis across the page: ring system A (atoms 0-10, its O last) on the left, B
 * (11-21) on the right, both OH groups on the same side (`syn`) or not. `wedge`: the C-O bond of A,
 * or its ring bond C2-C3 ('ring').
 */
function binol(syn: boolean, wedge: 'CO' | 'ring', display: BondDisplay = 'wedge'): Shape {
  const half: [number, number][] = [[-0.5, 0], [-1, H], [-2, H], [-2.5, 0], [-2, -H], [-1, -H], [-0.5, -2 * H], [-1, -3 * H], [-2, -3 * H], [-2.5, -2 * H]];
  const up = syn ? 1 : -1;
  const atoms: A[] = [
    ...half.map(([x, y]): A => [6, x, y]), [8, -0.5, 2 * H],
    ...half.map(([x, y]): A => [6, -x, up * y]), [8, 0.5, up * 2 * H],
  ];
  const ring = (o: number): B[] => [[o, o + 1, 2], [o + 1, o + 2, 1], [o + 2, o + 3, 2], [o + 3, o + 4, 1], [o + 4, o + 5, 2], [o + 5, o, 1], [o + 5, o + 6, 1], [o + 6, o + 7, 2], [o + 7, o + 8, 1], [o + 8, o + 9, 2], [o + 9, o + 4, 1], [o + 1, o + 10, 1]];
  const bonds: B[] = [...ring(0), ...ring(11), [0, 11, 1]];
  bonds[wedge === 'CO' ? 11 : 1][3] = display;
  return [atoms, bonds];
}

/** 2-Fluoro-1,3-bis(2-chlorophenyl)benzene: the one wedge, on C-F, shows both axes. */
function twoAxes(): Shape {
  const hex = (cx: number, cy: number) => Array.from({ length: 6 }, (_, k): A => [6, cx + Math.cos((k * Math.PI) / 3 + Math.PI / 6), cy + Math.sin((k * Math.PI) / 3 + Math.PI / 6)]);
  const atoms: A[] = [...hex(0, 0), ...hex(3 * H, 1.5), ...hex(-3 * H, 1.5), [9, 0, 2], [17, 3 * H, 3.5], [17, -3 * H, 3.5]];
  const bonds: B[] = [0, 6, 12].flatMap((o) => Array.from({ length: 6 }, (_, k): B => [o + k, o + ((k + 1) % 6), k % 2 ? 1 : 2]));
  bonds.push([0, 9, 1], [2, 17, 1], [1, 18, 1, 'wedge'], [7, 19, 1], [13, 20, 1]);
  return [atoms, bonds];
}

/**
 * N-(2-Hydroxy-1-naphthyl)isoquinolin-1(2H)-one: its N–C axis across the page, the naphthol on the left
 * with C–O wedged, the lactam (N 11, its C=O 12) on the right with the O on the same side (`syn`) or not.
 */
function nAryl(syn: boolean): Shape {
  const [atoms, bonds] = binol(syn, 'CO');
  // (the right half of BINOL as the lactam: C1' is N, C2' the C=O, whose ring C3' is the fused benzo ring's)
  atoms[11][0] = 7;
  const up = syn ? 1 : -1;
  const half: A[] = [[7, 0.5, 0], [6, 1, up * H], [6, 2, up * H], [6, 2.5, 0], [6, 2, -up * H], [6, 1, -up * H], [6, 2.5, up * 2 * H], [6, 3.5, up * 2 * H], [6, 4, up * H], [6, 3.5, 0], [8, 0.5, up * 2 * H]];
  atoms.splice(11, 11, ...half);
  const right: B[] = [[11, 12, 1], [12, 13, 1], [13, 14, 2], [14, 15, 1], [15, 16, 2], [16, 11, 1], [13, 17, 1], [17, 18, 2], [18, 19, 1], [19, 20, 2], [20, 14, 1], [12, 21, 2]];
  bonds.splice(12, 12, ...right);
  return [atoms, bonds];
}

/**
 * Which way round an axis is drawn, for one the drawing gives no label: from atom `a` to atom `b`, by the
 * wedge `w` (from the atom beside `a`, so which face that ring turns to the reader) and the side of the axis
 * `b2`, beside `b`, is on. The same number is the same atropisomer: a mirror image in the page changes the
 * side, so its wedge must be turned over too.
 */
function hand(d: Doc, ids: number[], a: number, b: number, b2: number, w: [number, number]): number {
  const p = (i: number) => d.atoms.get(ids[i])!;
  const look = [...d.bonds.values()].find((x) => x.a1 === ids[w[0]] && x.a2 === ids[w[1]])!.display;
  return Math.sign((p(b).x - p(a).x) * (p(b2).y - p(a).y) - (p(b).y - p(a).y) * (p(b2).x - p(a).x)) * (look === 'wedge' ? 1 : look === 'hashWedge' ? -1 : 0);
}

const hexagon = (cx: number): A[] => Array.from({ length: 6 }, (_, k): A => [6, cx + Math.cos((k * Math.PI) / 3), Math.sin((k * Math.PI) / 3)]);
/** Biphenyl with a front edge drawn bold as an accent. */
function biphenyl(): Shape {
  const ring = (o: number): B[] => Array.from({ length: 6 }, (_, k): B => [o + k, o + ((k + 1) % 6), k % 2 ? 2 : 1]);
  const bonds: B[] = [...ring(0), ...ring(6), [0, 9, 1]];
  bonds[0][3] = 'bold';
  return [[...hexagon(0), ...hexagon(3)], bonds];
}
/** Acetophenone with the same edge bold. */
function acetophenone(): Shape {
  const bonds: B[] = [...Array.from({ length: 6 }, (_, k): B => [k, (k + 1) % 6, k % 2 ? 2 : 1]), [0, 6, 1], [6, 7, 2], [6, 8, 1]];
  bonds[0][3] = 'bold';
  return [[...hexagon(0), [6, 2, 0], [8, 2.5, H], [6, 2.5, -H]], bonds];
}
/**
 * (4-Methylcyclohexylidene)acetic acid, its methyl wedged: ring atoms 0-5 (the double bond on 0), =CH 6, COOH 7-9, CH3 10.
 */
function alkylidene(): Shape {
  return [[...hexagon(0), [6, 2, 0], [6, 2.5, H], [8, 3.5, H], [8, 2, 2 * H], [6, -2, 0.2]],
    [...Array.from({ length: 6 }, (_, k): B => [k, (k + 1) % 6, 1]), [0, 6, 2], [6, 7, 1], [7, 8, 2], [7, 9, 1], [3, 10, 1, 'wedge']]];
}

/** Ra and Sa of every axis, as the drawing's labels give them. */
const labels = (d: Doc, ids: number[]) => axialTags(toMolfile(d, ids).molblock).bonds.map((b) => b[2]).join(',');

function editing(shape: Shape): { d: Doc; ids: number[]; ed: Editor } {
  const { d, ids } = draw(shape);
  const canvas = document.createElement('canvas');
  canvas.getContext = () => null;
  const ed = new Editor(d, new Renderer(canvas, canvas), document.createElement('div'));
  ed.paused = true;
  const pm = plainMeasure(d);
  Object.assign(ed, { measure: () => pm, fullMeasure: () => pm });
  return { d, ids, ed };
}

const KINDS: [boolean, 'CO' | 'ring'][] = [[true, 'CO'], [true, 'ring'], [false, 'CO'], [false, 'ring']];

describe('Clean Up Structure keeps a biaryl\'s axis', () => {
  it('keeps BINOL\'s Ra or Sa in every way it offers, tidy or untidy, wedge on C-O or on the ring', () => {
    for (const [syn, wedge] of KINDS) for (const jitter of [0, 8, 25]) for (let seed = 1; seed < (jitter ? 4 : 2); seed++) {
      const shape = binol(syn, wedge);
      const { d, ids } = draw(shape, jitter, seed);
      const was = labels(d, ids);
      expect(was).toMatch(/^[RS]a$/);
      for (const o of cleanUpOptions(d, new Set(ids))) {
        const e = draw(shape, jitter, seed);
        e.d.bulk(() => {
          for (const [id, p] of o.pos) e.d.updateAtom(id, { x: p.x, y: p.y });
          for (const [id, display] of o.displays) e.d.updateBond(id, { display });
        });
        expect(labels(e.d, e.ids), `${syn} ${wedge} ${jitter} ${seed} ${o.label}`).toBe(was);
      }
    }
  });
  it('keeps the C–N axis of an N-aryl lactam', () => {
    for (const syn of [true, false]) for (let seed = 1; seed < 5; seed++) {
      const { d, ids } = draw(nAryl(syn), seed === 1 ? 0 : 12, seed);
      const read = (x: Doc, of: number[]) => hand(x, of, 0, 11, 12, [1, 10]);
      const was = read(d, ids);
      expect(Math.abs(was)).toBe(1);
      for (const o of cleanUpOptions(d, new Set(ids))) {
        const e = draw(nAryl(syn), seed === 1 ? 0 : 12, seed);
        e.d.bulk(() => {
          for (const [id, p] of o.pos) e.d.updateAtom(id, { x: p.x, y: p.y });
          for (const [id, display] of o.displays) e.d.updateBond(id, { display });
        });
        expect(read(e.d, e.ids), `${syn} ${seed} ${o.label}`).toBe(was);
      }
    }
  });
  it('leaves a bold ring edge that shows no axis as it is, however it is turned', () => {
    for (const shape of [biphenyl(), acetophenone()]) {
      const { d, ids } = draw(shape);
      for (const o of cleanUpOptions(d, new Set(ids))) expect([...o.displays.values()], o.label).not.toContain('hash');
    }
  });
  it('still turns a crowded side a little, which leaves the axis as it is', () => {
    // BINOL with a CH2F on C8 and C8', drawn on top of each other
    const [atoms, bonds] = binol(true, 'CO');
    for (const [c, s] of [[6, 1], [17, -1]]) {
      const [, x, y] = atoms[c], n = atoms.length;
      atoms.push([6, x, y + 1], [9, x - s * H, y + 1.5]);
      bonds.push([c, n, 1], [n, n + 1, 1]);
    }
    const { d, ids } = draw([atoms, bonds]);
    const was = labels(d, ids);
    const [best] = cleanUpOptions(d, new Set(ids));
    d.bulk(() => {
      for (const [id, p] of best.pos) d.updateAtom(id, { x: p.x, y: p.y });
      for (const [id, display] of best.displays) d.updateBond(id, { display });
    });
    expect(labels(d, ids)).toBe(was);
    const p = ids.map((id) => d.atoms.get(id)!);
    const nearest = Math.min(...p.flatMap((a, i) => p.slice(0, i).map((b) => Math.hypot(a.x - b.x, a.y - b.y))));
    expect(nearest).toBeGreaterThan(0.6 * L);
  });
  it('leaves both OH groups on the side they were drawn on', () => {
    const { d, ids } = draw(binol(true, 'CO'));
    const [best] = cleanUpOptions(d, new Set(ids));
    const at = (i: number) => best.pos.get(ids[i])!;
    // (which side of the axis C1-C1' each O is on)
    const side = (i: number) => Math.sign((at(11).x - at(0).x) * (at(i).y - at(0).y) - (at(11).y - at(0).y) * (at(i).x - at(0).x));
    expect(side(10)).toBe(side(21));
    expect([...best.displays.values()].filter((x) => x === 'wedge').length).toBe(1);
  });
});

describe('Flip keeps a biaryl\'s axis', () => {
  const flip = (shape: Shape, part: [number, number], axis: 'h' | 'v', keep: boolean) => {
    const { d, ids, ed } = editing(shape);
    const was = labels(d, ids), before = toMolfile(d, ids).molblock;
    ed.sel.atoms = new Set(ids.slice(...part));
    const r = ed.flip(axis, keep);
    return { was, now: labels(d, ids), r, ed, d, before, after: toMolfile(d, ids).molblock };
  };
  it('Preserve Stereochemistry turns over a biaryl ring\'s bold or hashed edge that shows the axis', () => {
    for (const display of ['bold', 'hash'] as const) for (const axis of ['h', 'v'] as const) {
      const f = flip(binol(true, 'ring', display), [0, 22], axis, true);
      expect(f.was).toMatch(/^[RS]a$/);
      expect(f.now).toBe(f.was);
    }
  });
  it('Preserve Stereochemistry keeps it when one ring is flipped on its own', () => {
    for (const [syn, wedge] of KINDS) for (const part of [[0, 11], [11, 22]] as [number, number][]) {
      const f = flip(binol(syn, wedge), part, 'v', true);
      expect(f.now).toBe(f.was);
      expect(f.ed.lastFlipAxisLost).toBe(false);
    }
  });
  it('Preserve Stereochemistry keeps an alkylidenecycloalkane when the end of its double bond is flipped on its own', () => {
    const f = flip(alkylidene(), [6, 10], 'v', true);
    expect(f.was).toMatch(/^[RS]a$/);
    expect(f.now).toBe(f.was);
    expect(f.ed.lastFlipAxisLost).toBe(false);
  });
  it('Preserve Stereochemistry leaves a bold ring edge that shows no axis bold', () => {
    for (const shape of [biphenyl(), acetophenone()]) for (const axis of ['h', 'v'] as const) {
      const f = flip(shape, [0, shape[0].length], axis, true);
      expect([...f.d.bonds.values()].filter((b) => b.display !== 'solid').map((b) => b.display)).toEqual(['bold']);
    }
  });
  it('a ring flipped with Preserve Stereochemistry is called lost only when its axis is', () => {
    for (const [syn, wedge] of KINDS) for (const part of [[0, 10], [11, 21]] as [number, number][]) for (const axis of ['h', 'v'] as const) {
      const f = flip(binol(syn, wedge), part, axis, true);
      expect(f.ed.lastFlipAxisLost, `${syn} ${wedge} ${part} ${axis} ${f.was} ${f.now}`).toBe(f.now !== f.was);
    }
  });
  it('says so when one wedge shows two axes and only one of them is flipped', () => {
    const f = flip(twoAxes(), [6, 12], 'v', true);
    expect(f.now).not.toBe(f.was);
    expect(f.ed.lastFlipAxisLost).toBe(true);
    expect(flip(twoAxes(), [0, 21], 'v', true).ed.lastFlipAxisLost).toBe(false);
  });
  it('a plain flip of the ring without the wedge says it made the enantiomer', async () => {
    const f = flip(binol(true, 'CO'), [11, 22], 'v', false);
    expect(f.now).not.toBe(f.was);
    expect(f.r).toBe('stereo');
    // (the engine reads no axis: the same SMILES before and after)
    expect(await flipMadeOtherMolecule(f.before, f.after, async () => 'same')).toBe('axis');
  });
  it('a plain flip of the ring with the wedge, which leaves the axis as it was, warns of nothing', async () => {
    const f = flip(binol(true, 'CO'), [0, 11], 'v', false);
    expect(f.now).toBe(f.was);
    expect(await flipMadeOtherMolecule(f.before, f.after, async () => 'same')).toBe(false);
  });
});

/** A turn by `deg` about the page's x or y axis. */
const turn = (axis: 'x' | 'y', deg: number): M3 => {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180);
  return axis === 'x' ? [1, 0, 0, 0, c, -s, 0, s, c] : [c, 0, s, 0, 1, 0, -s, 0, c];
};

/** BINOL as it stands in space: ring system A turned `twist` degrees about the axis, its O toward the reader for a wedge. */
function standing(d: Doc, ids: number[], twist: number, ringA = 11): void {
  const t = (twist * Math.PI) / 180;
  d.bulk(() => ids.forEach((id, i) => {
    const y = -d.atoms.get(id)!.y;
    d.updateAtom(id, i < ringA ? { y: -y * Math.cos(t), depth: y * Math.sin(t) } : { depth: 0 });
  }));
}

describe('turns in 3-D keep a biaryl\'s axis', () => {
  it('3-D Perspective of a shape with depth: the same Ra or Sa wherever one can be read', () => {
    let read = 0;
    for (const [syn, wedge] of KINDS) for (const twist of [60, 120]) for (const axis of ['x', 'y'] as const) for (const deg of [0, 20, 45, 100, 135, 180, 215, 300]) {
      const { d, ids } = draw(binol(syn, wedge));
      const was = labels(d, ids);
      standing(d, ids, twist);
      const t = sheetTurn(d, ids);
      let unshown = 0;
      d.edit('Turn', () => { unshown = t.apply(d, turn(axis, deg), true); });
      if (unshown) continue;
      read++;
      expect(labels(d, ids), `${syn} ${wedge} ${twist} ${axis} ${deg}`).toBe(was);
    }
    expect(read).toBeGreaterThan(100);
  });
  it('Place on Page takes the model\'s mirror image when it is the other atropisomer', () => {
    for (const other of [false, true]) {
      const { d, ids } = draw(binol(true, 'CO'));
      const was = labels(d, ids);
      const view = viewOf(binol(true, 'CO'), other);
      let r: ReturnType<typeof placeView> | undefined;
      d.edit('Place', () => { r = placeView(d, ids, view); });
      expect(r).toEqual({ unshown: 0 });
      expect(labels(d, ids)).toBe(was);
      // (each atom is where the model shows it)
      const p = (i: number) => d.atoms.get(ids[i])!, k = (p(3).x - p(14).x) / (view[3][0] - view[14][0]);
      ids.forEach((_, i) => { expect(p(i).x - p(0).x).toBeCloseTo(k * (view[i][0] - view[0][0]), 6); expect(p(i).y - p(0).y).toBeCloseTo(-k * (view[i][1] - view[0][1]), 6); });
    }
  });
  it('Place on Page tells when the model is the other atropisomer and a stereocenter beside it can\'t be mirrored', () => {
    for (const other of [false, true]) {
      const { d, ids } = draw(withCentre());
      let r: ReturnType<typeof placeView> | undefined;
      d.edit('Place', () => { r = placeView(d, ids, viewOf(withCentre(), other)); });
      expect(!!r!.otherAxis).toBe(other);
    }
  });
  it('3-D Perspective takes the shape\'s mirror image when it is the other atropisomer, and says why it can\'t', async () => {
    for (const other of [false, true]) for (const centre of [false, true]) {
      const shape = centre ? withCentre() : binol(true, 'CO');
      const { d, ids } = draw(shape);
      const was = labels(d, ids);
      const pose = { pts: viewOf(shape, other), z: shape[0].map((a) => a[0]), bonds: shape[1].map(([a, b]): [number, number] => [a, b]), mirror: false };
      const { turn: t, notes } = await prepareTurn(d, [ids], true, { pose: async () => ({ pose }), smiles: async () => null });
      expect(t.pieces[0].solid).toBe(!(other && centre));
      expect(notes).toEqual(other && centre ? ['The 3-D shape has a chiral axis (Ra or Sa) in the opposite configuration from the drawing.'] : []);
      d.edit('Turn', () => { t.apply(d, turn('y', 20), true); });
      if (!centre) expect(labels(d, ids)).toBe(was);
    }
  });
});

/** A shape as a 3-D model shows it (Å, y up, z toward the reader), its ring A turned 70° about the axis, or its mirror image (`other`). */
function viewOf(shape: Shape, other: boolean, ringA = 11): [number, number, number][] {
  const m = draw(shape);
  standing(m.d, m.ids, 70, ringA);
  return m.ids.map((id) => { const a = m.d.atoms.get(id)!; return [a.x / 20, -a.y / 20, ((other ? -1 : 1) * (a.depth ?? 0)) / 20]; });
}
/** BINOL with a CH(OH)CH3 on C6', whose OH is wedged. */
function withCentre(): Shape {
  const [atoms, bonds] = binol(true, 'CO');
  atoms.push([6, 3.5, -2 * H], [8, 4, -H], [6, 4, -3 * H]);
  bonds.push([20, 22, 1], [22, 23, 1, 'wedge'], [22, 24, 1]);
  return [atoms, bonds];
}

describe('a 3-D molfile keeps its chiral axis', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let RDKit: any;
  beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
  const flat = (molblock: string) => flatten3D(molblock, { flatten3D: async (mb) => (respond(RDKit, { type: 'flatten3D', id: 1, molblock: mb }) as { molblock: string | null }).molblock });
  const f = (v: number) => v.toFixed(4).padStart(10);
  const molfile = (atoms: [string, number, number, number][], bonds: [number, number, number][]) => ['x', '  test'.padEnd(20) + '3D', '',
    `${String(atoms.length).padStart(3)}${String(bonds.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`,
    ...atoms.map(([s, x, y, z]) => `${f(x)}${f(y)}${f(z)} ${s.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
    ...bonds.map(([a, b, o]) => `${String(a + 1).padStart(3)}${String(b + 1).padStart(3)}${String(o).padStart(3)}  0`), 'M  END', ''].join('\n');
  const SYM: Record<number, string> = { 6: 'C', 7: 'N', 8: 'O', 17: 'Cl' };
  const solid = (shape: Shape, other: boolean, ringA = 11) => molfile(viewOf(shape, other, ringA).map(([x, y, z], i) => [SYM[shape[0][i][0]], x, y, z]), shape[1].map(([a, b, o]) => [a, b, o]));

  // (R)-BINOL's heavy atoms in its crystal: Mori, Masuda and Kashino, Acta Cryst. C 1993, 49, 1224 (doi
  // 10.1107/S0108270193000083; COD 2001650), as in tests/axial.test.ts: O1, O2, C1-C20 as numbered there
  const BINOL_R = [
    [0.4028, 0.2926, 0.5348], [0.5488, 0.2585, 0.8018], [0.3997, 0.4035, 0.7263], [0.3311, 0.3150, 0.6274], [0.1810, 0.2431, 0.6169], [0.1017, 0.2608, 0.7033],
    [0.0834, 0.3741, 0.8953], [0.1477, 0.4660, 0.9899], [0.2967, 0.5395, 1.0015], [0.3794, 0.5200, 0.9167], [0.3167, 0.4253, 0.8164], [0.1655, 0.3527, 0.8052],
    [0.5588, 0.4762, 0.7343], [0.6243, 0.4007, 0.7708], [0.7743, 0.4660, 0.7752], [0.8571, 0.6036, 0.7397], [0.8792, 0.8290, 0.6520], [0.8161, 0.9024, 0.6122],
    [0.6688, 0.8411, 0.6165], [0.5856, 0.7040, 0.6566], [0.6447, 0.6211, 0.6971], [0.7964, 0.6857, 0.6973],
  ];
  const half = (c: number, o: number): [number, number, number][] => [[c, c + 1, 2], [c + 1, c + 2, 1], [c + 2, c + 3, 2], [c + 3, c + 9, 1], [c + 9, c + 8, 2], [c + 8, c, 1], [c + 8, c + 7, 1], [c + 7, c + 6, 2], [c + 6, c + 5, 1], [c + 5, c + 4, 2], [c + 4, c + 9, 1], [o, c + 1, 1]];
  it('opens (R)-BINOL\'s crystal structure as Ra, and its mirror image as Sa', async () => {
    for (const [z, label] of [[1, 'Ra'], [-1, 'Sa']] as const) {
      const atoms = BINOL_R.map(([u, v, w], i): [string, number, number, number] => [i < 2 ? 'O' : 'C', 10.808 * (u - v / 2), (10.808 * v * Math.sqrt(3)) / 2, 10.883 * w * z]);
      const r = await flat(molfile(atoms, [...half(2, 0), ...half(12, 1), [2, 12, 1]]));
      expect(r.flattened).toBe(true);
      expect(axialTags(r.molblock).bonds.map((b) => b[2])).toEqual([label]);
    }
  });
  it('wedges an N-aryl lactam and an allene, each mirror image the other way', async () => {
    // 2-chloropenta-2,3-diene: one end in the page, the other across it
    const allene = (s: number) => molfile([['C', 0, 0, 0], ['C', 1.3, 0, 0], ['C', 2.6, 0, 0], ['C', -0.7, 1.2, 0], ['C', 3.3, 0, 1.2 * s], ['Cl', 3.3, 0, -1.2 * s]], [[0, 1, 2], [1, 2, 2], [0, 3, 1], [2, 4, 1], [2, 5, 1]]);
    const a = [await flat(allene(1)), await flat(allene(-1))].map((r) => axialTags(r.molblock).atoms.map((x) => x[1]).join());
    // by hand (P-93.5.1.1), looking from the CHCH3 end with its CH3 up: near CH3 is 1 (top), near H 2
    // (bottom) and far Cl 3, on the left for s = 1 (z = -1.2): 1, 2, 3 turns clockwise, Ra
    expect(a).toEqual(['Ra', 'Sa']);
    const hands = [false, true].map(async (other) => {
      const d = sceneToDoc(readScene('mol', (await flat(solid(nAryl(true), other))).molblock)!, new Doc().style, null, { fromFile: true }).doc;
      const wedges = [...d.bonds.values()].filter((b) => b.display !== 'solid');
      expect(wedges).toHaveLength(1);
      // (the atoms keep their order; the C–O bond of the naphthol is the first choice)
      const ids = [...d.atoms.keys()];
      expect([wedges[0].a1, wedges[0].a2]).toEqual([ids[1], ids[10]]);
      return hand(d, ids, 0, 11, 12, [1, 10]);
    });
    const [p, q] = await Promise.all(hands);
    expect(p * q).toBe(-1);
  });
  it('gives no wedge to a biaryl whose rings turn freely', async () => {
    // 2,2'-dichlorobiphenyl: two groups beside the axis
    const [atoms, bonds] = biphenyl();
    const shape: Shape = [[...atoms, [17, 1, 2 * H], [17, 2, 2 * H]], [...bonds.map(([a, b, o]): B => [a, b, o]), [1, 12, 1], [8, 13, 1]]];
    const r = await flat(solid(shape, false, 6));
    expect(r.flattened).toBe(true);
    expect(axialTags(r.molblock).bonds).toEqual([]);
    expect(r.molblock).not.toMatch(/^ *\d+ +\d+ +1 +[16]\b/m);
  });
});
