// A conformer search can miss some rotamers about one bond (a Newman projection's, a torsion
// chart's): the app (src/main.ts) and the command line (src/cli/model3d-worker.ts) both add them
// here, the same way.
import { mergeConformers } from './conformer-rank';
import { neighbours } from './newman';
/**
 * The lowest conformers also turned 120° and 240° about the bond fi–bi (3-D model atoms) and
 * relaxed, and those not already found added (populations again).
 */
export async function withBondRotamers(m, molblock, fi, bi, rotamers, progress = () => { }) {
    const nb = neighbours(m);
    const a = nb[fi].find((n) => n.atom !== bi)?.atom, d = nb[bi].find((n) => n.atom !== fi)?.atom;
    if (a === undefined || d === undefined || m.conformers.some((c) => c.energy === null))
        return m;
    progress('Rotating the bond to its other rotamers…');
    const extra = await rotamers(molblock, m.conformers.slice(0, 3).map((c) => c.xyz), [a, fi, bi, d]).catch(() => []);
    return { ...m, conformers: mergeConformers(m.atoms, m.conformers, extra) };
}
