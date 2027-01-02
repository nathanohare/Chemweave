// The partial-charge network's input (charge-net.ts, HeavyGraphInput) made from the structure graph
// the chemistry engine already gives the namer and the NMR panel (namer-graph.ts): heavy atoms only,
// each with its hydrogens counted on it, and a charge drawn on a hydrogen added to its atom.

import { SYMBOLS } from '../elements';
import type { NamerGraph } from '../namer-graph';
import type { HeavyGraphInput } from './charge-net';

/** The network's graph, and for each of its atoms the atom of `g` it is (hydrogens left out). */
export function chargeGraph(g: NamerGraph): { graph: HeavyGraphInput; atomOf: number[] } {
  const zOf = (el: string): number => { const z = SYMBOLS.indexOf(el); return z > 0 ? z : 0; };
  const heavyOf = new Int32Array(g.atoms.length).fill(-1);
  const atomOf: number[] = [];
  g.atoms.forEach((a, i) => { if (a.el !== 'H') { heavyOf[i] = atomOf.length; atomOf.push(i); } });
  const z = atomOf.map((i) => zOf(g.atoms[i].el));
  const h = atomOf.map((i) => g.atoms[i].h);
  const q = atomOf.map((i) => g.atoms[i].q);
  const rad = atomOf.map((i) => (g.atoms[i].rad ? 1 : 0));
  const edges: [number, number][] = [];
  const bo: number[] = [];
  for (const b of g.bonds) {
    const hu = heavyOf[b.u], hv = heavyOf[b.v];
    if (hu >= 0 && hv >= 0) { edges.push([hu, hv]); bo.push(b.o >= 1 && b.o <= 3 ? b.o : 1); continue; }
    // a drawn hydrogen: counted on its heavy atom, with any charge drawn on it (H₂, or H on H, is left out)
    const heavy = hu >= 0 ? hu : hv, hyd = hu >= 0 ? b.v : b.u;
    if (heavy < 0) continue;
    h[heavy] += 1;
    q[heavy] += g.atoms[hyd].q;
  }
  return { graph: { z, h, q, rad, edges, bo }, atomOf };
}
