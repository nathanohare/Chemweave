// @vitest-environment jsdom
//
// Animate Reaction and Map Atoms: which atom becomes which where the product is drawn turned or turned over. A leaving group
// and the group that takes its place are on one carbon (ipso substitution, as in the Rosenmund–von Braun reaction of
// bromobenzene to benzonitrile and the Sandmeyer reactions: Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., 2012,
// ch. 22), whichever way round the ring is drawn.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { sceneOf } from '../src/morph/scene';
import { resolve } from '../src/morph/mapping';
import { mapAtoms } from '../src/morph/atom-map';

const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
const L = 14.4;
const Z: Record<string, number> = { C: 6, N: 7, O: 8, Cl: 17, Br: 35 };
/** Groups by ring atom, each a chain from the ring out ('#N' joined by a triple bond, '=O' by a double one). */
type Groups = Record<number, string[]>;

/** A six-membered ring with its groups; returns the ring's atoms, in order. */
function put(doc: Doc, ring: string[], groups: Groups, cx: number, turn: number, flip: boolean): number[] {
  const at = (i: number, r: number) => { const t = (flip ? -1 : 1) * i * Math.PI / 3 + turn * Math.PI / 180 + Math.PI / 2; return [cx + r * Math.cos(t), r * Math.sin(t)] as const; };
  const ids = ring.map((el, i) => doc.addAtom(...at(i, L), Z[el]).id);
  ids.forEach((a, i) => doc.addBond(a, ids[(i + 1) % 6], i % 2 ? 2 : 1));
  for (const [k, chain] of Object.entries(groups)) {
    let last = ids[Number(k)];
    chain.forEach((el, j) => {
      const a = doc.addAtom(...at(Number(k), L * (j + 2)), Z[el.replace(/[=#]/, '')]);
      doc.addBond(last, a.id, el[0] === '#' ? 3 : el[0] === '=' ? 2 : 1);
      last = a.id;
    });
  }
  return ids;
}

const C6 = Array<string>(6).fill('C');
const WAYS = [false, true].flatMap((flip) => [0, 60, 120, 180, 240, 300, 15, 30, 90].map((turn) => ({ flip, turn })));

/** The ways of drawing the product in which a ring atom with a group in the starting material does not go to its own place. */
function wrongWays(ring: string[], from: Groups, to: Groups, maps = false): string[] {
  const wrong: string[] = [];
  withMeasure((t, s) => arialWidth(t, s), () => {
    const r = new Renderer(noCanvas, noCanvas);
    for (const { flip, turn } of WAYS) {
      const doc = new Doc();
      const [a, b, arrow] = doc.edit('Draw', () => {
        const start = put(doc, ring, from, 0, 0, false);
        const by = doc.addArrow({ tail: { x: 40, y: 0 }, head: { x: 80, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 });
        return [start, put(doc, ring, to, 130, turn, flip), by.id] as const;
      });
      let partner: (i: number) => boolean;
      if (maps) { const m = mapAtoms(doc, r, { arrow }); partner = (i) => m.numbers.get(a[i]) !== undefined && m.numbers.get(a[i]) === m.numbers.get(b[i]); }
      else { const m = resolve({}, sceneOf(doc, doc.fragmentOf(a[0]), r), sceneOf(doc, doc.fragmentOf(b[0]), r)).nmap; partner = (i) => m.get(String(a[i])) === String(b[i]); }
      if (!Object.keys(from).every((k) => partner(Number(k)))) wrong.push(`${turn}°${flip ? ' turned over' : ''}`);
    }
  });
  return wrong;
}

const CASES: [string, string[], Groups, Groups][] = [
  ['bromobenzene to benzonitrile', C6, { 0: ['Br'] }, { 0: ['C', '#N'] }],
  ['bromobenzene to benzaldehyde', C6, { 0: ['Br'] }, { 0: ['C', '=O'] }],
  ['bromobenzene to toluene', C6, { 0: ['Br'] }, { 0: ['C'] }],
  ['bromobenzene to ethoxybenzene', C6, { 0: ['Br'] }, { 0: ['O', 'C', 'C'] }],
  ['4-bromotoluene to 4-methylbenzonitrile', C6, { 0: ['Br'], 3: ['C'] }, { 0: ['C', '#N'], 3: ['C'] }],
  ['3-bromotoluene to 3-methylphenol', C6, { 0: ['Br'], 2: ['C'] }, { 0: ['O'], 2: ['C'] }],
  ['3-bromopyridine to nicotinonitrile', ['C', 'C', 'N', 'C', 'C', 'C'], { 0: ['Br'] }, { 0: ['C', '#N'] }],
  ['1-bromo-4-chlorobenzene to 4-chlorobenzonitrile', C6, { 0: ['Br'], 3: ['Cl'] }, { 0: ['C', '#N'], 3: ['Cl'] }],
  ['toluene to 4-bromotoluene', C6, { 0: ['C'] }, { 0: ['C'], 3: ['Br'] }],
];

describe('a group replaced on a ring, the product drawn turned or turned over', () => {
  it('Animate Reaction puts the new group on the carbon that lost the old one', () => {
    for (const [name, ring, from, to] of CASES) expect(wrongWays(ring, from, to), name).toEqual([]);
  });
  it('and so does Map Atoms', () => {
    for (const [name, ring, from, to] of CASES) expect(wrongWays(ring, from, to, true), name).toEqual([]);
  });
});

describe('an end atom and a branched carbon', () => {
  /** A structure from its atoms and bonds, as a scene. */
  const scene = (doc: Doc, atoms: [number, number, number][], bonds: [number, number][]) => {
    const ids = doc.edit('Draw', () => {
      const made = atoms.map(([x, y, z]) => doc.addAtom(x, y, z).id);
      for (const [p, q] of bonds) doc.addBond(made[p], made[q]);
      return made;
    });
    return { ids, sc: sceneOf(doc, ids, new Renderer(noCanvas, noCanvas)) };
  };
  it('the Br of 2-bromopropane does not become a CH of 2,3-dimethylbutane', () => withMeasure((t, s) => arialWidth(t, s), () => {
    const doc = new Doc(), h = L * 0.866;
    const a = scene(doc, [[0, 0, 6], [h, -7.2, 6], [2 * h, 0, 6], [h, -21.6, 35]], [[0, 1], [1, 2], [1, 3]]);
    const b = scene(doc, [[100, 0, 6], [100 + h, -7.2, 6], [100 + 2 * h, 0, 6], [100 + h, -21.6, 6], [100, -28.8, 6], [100 + 2 * h, -28.8, 6]], [[0, 1], [1, 2], [1, 3], [3, 4], [3, 5]]);
    const m = resolve({}, a.sc, b.sc).nmap;
    expect(m.has(String(a.ids[3]))).toBe(false);
    expect(m.size).toBe(3);
    // chosen by hand, it does
    expect(resolve({ pairs: [[String(a.ids[3]), String(b.ids[3])]] }, a.sc, b.sc).nmap.get(String(a.ids[3]))).toBe(String(b.ids[3]));
  }));
});
