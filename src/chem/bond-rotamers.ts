// A conformer search can miss some rotamers about one bond (a Newman projection's, a torsion
// chart's): the app (src/main.ts) and the command line (src/cli/model3d-worker.ts) both add them
// here, the same way.

import type { Model3d } from './model3d-build';
import { mergeConformers } from './conformer-rank';
import { neighbours } from './newman';

/** The bond t[1]–t[2] turned to its other staggered rotamers from each starting conformer, each relaxed. */
export type RotamerSource = (molblock: string, starts: number[][], t: [number, number, number, number]) => Promise<{ xyz: number[]; energy: number }[]>;

/**
 * The lowest conformers also turned 120° and 240° about the bond fi–bi (3-D model atoms) and
 * relaxed, and those not already found added (populations again).
 */
export async function withBondRotamers(m: Model3d, molblock: string, fi: number, bi: number, rotamers: RotamerSource, progress: (t: string) => void = () => {}): Promise<Model3d> {
  const nb = neighbours(m);
  const a = nb[fi].find((n) => n.atom !== bi)?.atom, d = nb[bi].find((n) => n.atom !== fi)?.atom;
  if (a === undefined || d === undefined || m.conformers.some((c) => c.energy === null)) return m;
  progress('Rotating the bond to its other rotamers…');
  const extra = await rotamers(molblock, m.conformers.slice(0, 3).map((c) => c.xyz), [a, fi, bi, d]).catch(() => []);
  return { ...m, conformers: mergeConformers(m.atoms, m.conformers, extra, undefined, m.bonds, m.axes) };
}
