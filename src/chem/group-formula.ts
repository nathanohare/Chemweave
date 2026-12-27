// A group's formula, its hydrogens worked out as for a drawn atom (label tooltips, text boxes).

import { SYMBOLS, hasImplicitH, implicitHydrogens } from './elements';
import { hillFormula } from './formula';
import { kekulize, type MiniGraph } from './labels';

/** Formula of the group's own atoms, with hydrogens worked out as for a drawn atom, `ext` bonds to the rest on its atom `at`. */
export function groupFormula(g: MiniGraph, ext = 1, at = 0): string {
  const bonds = kekulize(g);
  const used = g.atoms.map(() => 0);
  for (const b of bonds) if (b.order !== 9) { used[b.a] += b.order; used[b.b] += b.order; }
  used[at] += ext;
  const counts: Record<string, number> = {};
  let charge = 0;
  g.atoms.forEach((a, i) => {
    if (a.dummy) return;
    const sym = a.z === 1 && a.iso === 2 ? 'D' : a.z === 1 && a.iso === 3 ? 'T' : SYMBOLS[a.z];
    if (!sym) return;
    counts[sym] = (counts[sym] ?? 0) + 1;
    charge += a.charge;
    const h = a.hCount ?? (hasImplicitH(a.z) ? implicitHydrogens(a.z, used[i], a.charge) : 0);
    if (h) counts.H = (counts.H ?? 0) + h;
  });
  return hillFormula(counts, charge);
}

