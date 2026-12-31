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
const Z: Record<string, number> = { B: 5, C: 6, N: 7, O: 8, Cl: 17, Br: 35 };
/** Groups by ring atom, each a chain from the ring out ('#N' joined by a triple bond, '=O' by a double one, '(O' beside the next atom, both on the one before). */
type Groups = Record<number, string[]>;

/** A six-membered ring with its groups; returns the ring's atoms, in order. */
function put(doc: Doc, ring: string[], groups: Groups, cx: number, turn: number, flip: boolean): number[] {
  const at = (i: number, r: number) => { const t = (flip ? -1 : 1) * i * Math.PI / 3 + turn * Math.PI / 180 + Math.PI / 2; return [cx + r * Math.cos(t), r * Math.sin(t)] as const; };
  const ids = ring.map((el, i) => doc.addAtom(...at(i, L), Z[el]).id);
  ids.forEach((a, i) => doc.addBond(a, ids[(i + 1) % 6], i % 2 ? 2 : 1));
  for (const [k, chain] of Object.entries(groups)) {
    let last = ids[Number(k)];
    chain.forEach((el, j) => {
      // ('(O': turned 60° to one side, and the atom after it to the other)
      const side = el[0] === '(' ? 1 : chain[j - 1]?.[0] === '(' ? -1 : 0, [bx, by] = at(Number(k), L * (j + (side < 0 ? 0 : 1)));
      const [ux, uy] = at(Number(k) + side, L);
      const a = doc.addAtom(bx + ux - cx, by + uy, Z[el.replace(/[=#(]/, '')]);
      doc.addBond(last, a.id, el[0] === '#' ? 3 : el[0] === '=' ? 2 : 1);
      if (el[0] !== '(') last = a.id;
    });
  }
  return ids;
}

const C6 = Array<string>(6).fill('C');
const WAYS = [false, true].flatMap((flip) => [0, 60, 120, 180, 240, 300, 15, 30, 90].map((turn) => ({ flip, turn })));

/** The ways of drawing the product in which a ring atom with a group in the starting material does not go to its own place. */
function wrongWays(ring: string[], from: Groups, to: Groups, maps = false, ion?: [number, number], sodium?: [number, number]): string[] {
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
      else {
        const product = new Set(doc.fragmentOf(b[0]));
        const beside = (z: number, charge: number, [x, y]: [number, number]) => { const { id } = doc.edit('Draw', () => doc.addAtom(130 + x, y, z, { charge })); product.add(id); return id; };
        const bromide = ion && beside(Z.Br, -1, ion);
        if (sodium) beside(11, 1, sodium);
        const m = resolve({}, sceneOf(doc, doc.fragmentOf(a[0]), r), sceneOf(doc, product, r)).nmap;
        const left = doc.neighbors(a[0]).find((x) => x.z === Z.Br)?.id;
        partner = (i) => m.get(String(a[i])) === String(b[i]) && (!bromide || m.get(String(left)) === String(bromide));
      }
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
  // (a boronic acid is oxidized where its boron was: Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., 2012, ch. 19; one of its two O is laid over the phenol's)
  ['phenylboronic acid to phenol', C6, { 0: ['B', '(O', 'O'] }, { 0: ['O'] }],
  ['4-methylphenylboronic acid to 4-methylphenol', C6, { 0: ['B', '(O', 'O'], 3: ['C'] }, { 0: ['O'], 3: ['C'] }],
  ['3-methylphenylboronic acid to 3-methylphenol', C6, { 0: ['B', '(O', 'O'], 2: ['C'] }, { 0: ['O'], 2: ['C'] }],
  ['4-bromophenylboronic acid to 4-bromophenol', C6, { 0: ['B', '(O', 'O'], 3: ['Br'] }, { 0: ['O'], 3: ['Br'] }],
  ['toluene to 4-bromotoluene', C6, { 0: ['C'] }, { 0: ['C'], 3: ['Br'] }],
];

describe('a group replaced on a ring, the product drawn turned or turned over', () => {
  it('Animate Reaction puts the new group on the carbon that lost the old one', () => {
    for (const [name, ring, from, to] of CASES) expect(wrongWays(ring, from, to), name).toEqual([]);
  });
  it('also with the leaving ion and a counter-ion drawn round the product, and the Br becomes the Br⁻', () => {
    const places: [number, number][] = [[0, 29], [22, 36], [29, 0], [-36, 0], [0, -36], [-29, 22]];
    for (const [name, ring, from, to] of [CASES[0], CASES[5], CASES[6]]) for (const [i, ion] of places.entries()) for (const sodium of [undefined, places[(i + 2) % places.length]]) {
      expect(wrongWays(ring, from, to, false, ion, sodium), `${name}, Br⁻ at ${ion}, Na⁺ at ${sodium}`).toEqual([]);
    }
  });
  it('and so does Map Atoms', () => {
    for (const [name, ring, from, to] of CASES) expect(wrongWays(ring, from, to, true), name).toEqual([]);
  });
});

describe('atoms and ions with no bonds, an end atom and a branched carbon', () => {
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
  /** Whether each atom of the first structure, drawn as listed, goes to the one in the same place of the second list. */
  const inOrder = (from: [number, number, number][], bondsA: [number, number][], to: [number, number, number][], bondsB: [number, number][]) => {
    const doc = new Doc(), a = scene(doc, from, bondsA), b = scene(doc, to, bondsB), m = resolve({}, a.sc, b.sc).nmap;
    return a.ids.map((id) => b.ids.indexOf(Number(m.get(String(id))))).join(' ');
  };
  it('two atoms that part or join keep their partners', () => withMeasure((t, s) => arialWidth(t, s), () => {
    // (silver chloride, iodine and hydrogen chloride: ions and atoms counted, so no source is needed)
    for (const [x, y] of [[47, 17], [53, 53], [1, 17]]) {
      const joined: [number, number, number][] = [[0, 0, x], [L, 0, y]], apart: [number, number, number][] = [[100, 0, x], [140, 9, y]];
      expect(inOrder(joined, [[0, 1]], apart, []), `${x}-${y} parts`).toBe('0 1');
      expect(inOrder(apart, [], joined, [[0, 1]]), `${x}-${y} joins`).toBe('0 1');
    }
  }));
  it('ions of one kind do not cross over, alone or beside a molecule', () => withMeasure((t, s) => arialWidth(t, s), () => {
    expect(inOrder([[20, 0, 11], [0, 0, 11]], [], [[120, 0, 11], [100, 0, 11]], [])).toBe('0 1');
    expect(inOrder([[0, 0, 11], [20, 0, 11]], [], [[-120, 0, 11], [-100, 0, 11]], [])).toBe('0 1');
    const C2: [number, number, number][] = [[0, 0, 6], [14, 0, 6]], P2: [number, number, number][] = [[200, 0, 6], [214, 0, 6]];
    expect(inOrder([...C2, [30, 0, 11], [50, 0, 11]], [[0, 1]], [...P2, [200, 20, 11], [235, 0, 11]], [[0, 1]])).toBe('0 1 2 3');
  }));
});
