// A group's formula, its hydrogens worked out as for a drawn atom (label tooltips, text boxes).
import { SYMBOLS, hasImplicitH, implicitHydrogens } from './elements';
import { hillFormula } from './formula';
import { kekulize } from './labels';
/** Formula of the group's own atoms, with hydrogens worked out as for a drawn atom. */
export function groupFormula(g, ext = 1) {
    const bonds = kekulize(g);
    const used = g.atoms.map(() => 0);
    for (const b of bonds)
        if (b.order !== 9) {
            used[b.a] += b.order;
            used[b.b] += b.order;
        }
    used[0] += ext;
    const counts = {};
    let charge = 0;
    g.atoms.forEach((a, i) => {
        if (a.dummy)
            return;
        const sym = a.iso === 2 && a.z === 1 ? 'D' : SYMBOLS[a.z];
        if (!sym)
            return;
        counts[sym] = (counts[sym] ?? 0) + 1;
        charge += a.charge;
        const h = a.hCount ?? (hasImplicitH(a.z) ? implicitHydrogens(a.z, used[i], a.charge) : 0);
        if (h)
            counts.H = (counts.H ?? 0) + h;
    });
    return hillFormula(counts, charge);
}
