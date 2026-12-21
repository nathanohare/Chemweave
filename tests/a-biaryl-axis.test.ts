// @vitest-environment jsdom
//
// A chiral axis shown by one wedge (a biaryl's, an allene's) is kept by every command that moves or
// mirrors atoms. The wedge says which atropisomer it is only together with the side of the axis the
// other ring's groups are drawn on, so mirroring one ring in the page draws the other one (IUPAC
// 2013 recommendations, P-93.5.1). Each test compares the drawing's own Ra or Sa before and after;
// which of the two a drawing is, is checked by hand in tests/axial.test.ts.

import { describe, expect, it } from 'vitest';
import { Doc, type BondDisplay } from '../src/model';
import { axialTags } from '../src/chem/axial';
import { axisTurns, drawnAxes } from '../src/chem/axis-keep';
import { cleanUpOptions } from '../src/chem/cleanup';
import { flipMadeOtherMolecule } from '../src/chem/flip-mirror';
import { toMolfile } from '../src/chem/molfile';
import type { M3 } from '../src/chem/perspective';
import { placeView } from '../src/chem/place3d';
import { plainMeasure } from '../src/chem/reaction';
import { Editor } from '../src/editor/editor';
import { sheetTurn } from '../src/editor/perspective';
import { Renderer } from '../src/render/renderer';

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
    for (const [syn, wedge] of KINDS) for (const jitter of [0, 8, 25]) for (let seed = 1; seed < (jitter ? 12 : 2); seed++) {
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
    expect(await flipMadeOtherMolecule(f.before, f.after, async () => 'same')).toBe(true);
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
function standing(d: Doc, ids: number[], twist: number): void {
  const t = (twist * Math.PI) / 180;
  d.bulk(() => ids.forEach((id, i) => {
    const y = -d.atoms.get(id)!.y;
    d.updateAtom(id, i < 11 ? { y: -y * Math.cos(t), depth: y * Math.sin(t) } : { depth: 0 });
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
  it('Place on Page tells when the model is the other atropisomer, and keeps the axis when it is not', () => {
    for (const other of [false, true]) {
      const { d, ids } = draw(binol(true, 'CO'));
      const was = labels(d, ids);
      const m = draw(binol(true, 'CO'));
      standing(m.d, m.ids, 70);
      const view = m.ids.map((id): [number, number, number] => { const a = m.d.atoms.get(id)!; return [a.x / 20, -a.y / 20, ((other ? -1 : 1) * (a.depth ?? 0)) / 20]; });
      let r: ReturnType<typeof placeView> | undefined;
      d.edit('Place', () => { r = placeView(d, ids, view); });
      expect(!!r!.otherAxis).toBe(other);
      if (!other) { expect(r!.unshown).toBe(0); expect(labels(d, ids)).toBe(was); }
    }
  });
});

describe('axisTurns', () => {
  it('an allene mirrored at the end without the wedge has its wedge turned over', () => {
    // 2-chloropenta-2,3-diene: C=C=C along the page, the methyl on the CH end wedged
    const shape: Shape = [[[6, 0, 0], [6, 1, 0], [6, 2, 0], [6, -0.5, H], [6, 2.5, H], [17, 2.5, -H]], [[0, 1, 2], [1, 2, 2], [0, 3, 1, 'wedge'], [2, 4, 1], [2, 5, 1]]];
    const { d, ids } = draw(shape);
    const tag = () => axialTags(toMolfile(d, ids).molblock).atoms.map((a) => a[1]).join();
    const was = tag(), axes = drawnAxes(d, ids);
    expect(was).toMatch(/^[RS]a$/);
    d.bulk(() => { for (const i of [4, 5]) d.updateAtom(ids[i], { y: -d.atoms.get(ids[i])!.y }); });
    expect(tag()).not.toBe(was);
    const turns = axisTurns(d, ids, axes)!;
    d.bulk(() => { for (const [id, display] of turns) d.updateBond(id, { display }); });
    expect(tag()).toBe(was);
  });
  it('leaves a drawing with no wedge, or one on an ordinary stereocenter, alone', () => {
    const plain = draw([binol(true, 'CO')[0], binol(true, 'CO')[1].map(([a, b, o]): B => [a, b, o])]);
    expect(drawnAxes(plain.d, plain.ids)).toEqual([]);
    // butan-2-ol
    const { d, ids } = draw([[[6, 0, 0], [6, H, 0.5], [6, 2 * H, 0], [6, 3 * H, 0.5], [8, H, 1.5]], [[0, 1, 1], [1, 2, 1], [2, 3, 1], [1, 4, 1, 'wedge']]]);
    expect(drawnAxes(d, ids)).toEqual([]);
  });
});
