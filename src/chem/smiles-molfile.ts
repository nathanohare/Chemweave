// A SMILES (or a CXSMILES with its |…| extras) as a molfile, by the chemistry engine (RDKit).

import { cxSmiles } from './reaction-io';
import { smilesGraph, hasMacrocycle } from './engine-guard';

/** The parts of RDKit's JavaScript molecule this needs. */
interface EngineMol { is_valid(): boolean; set_new_coords(useCoordGen?: boolean): boolean; get_molblock(): string; get_v3Kmolblock(): string; delete(): void }

/**
 * The engine writes a CXSMILES's * as the atom list "NOT [H]" when the extras give it no label; a
 * SMILES can hold no atom list, so each is the R that * is without the extras. The point of a
 * multicenter bond (its m: field: an end of a bond with ENDPTS) stays as the engine writes it, which
 * the reader takes for the point it is; with both ends of the bond written so, the one with no other bond.
 */
function starsAsR(molblock: string): string {
  const star = /^(M {2}V30 (\d+) )"NOT \[H\]"(?= )/gm;
  const stars = new Set([...molblock.matchAll(star)].map((m) => m[2]));
  if (!stars.size) return molblock;
  const degree = new Map<string, number>(), centers: string[][] = [];
  // (a bond's line: its number, type and two atoms, then what else it has)
  for (const [, a, b, more] of (molblock.split('M  V30 BEGIN BOND')[1] ?? '').matchAll(/^M {2}V30 \d+ \d+ (\d+) (\d+)(.*)$/gm)) {
    for (const k of [a, b]) degree.set(k, (degree.get(k) ?? 0) + 1);
    if (more.includes('ENDPTS=')) centers.push([a, b].filter((k) => stars.has(k)));
  }
  const points = new Set(centers.map((ends) => ends.find((k) => ends.length === 1 || degree.get(k) === 1) ?? ends[0]));
  return molblock.replace(star, (all, head: string, k: string) => (points.has(k) ? all : `${head}R`));
}

/**
 * A molfile for a SMILES, laid out by the engine (CoordGen, except for a macrocycle); null when it can't be read. A CXSMILES (RDKit
 * reads its extras) is written as V3000, which keeps its enhanced stereo (and, or, abs groups),
 * and keeps its own coordinates when it has them.
 */
export function smilesMolblock(rdkit: { get_mol(s: string): EngineMol | null }, smiles: string): string | null {
  const cx = cxSmiles(smiles);
  const mol = rdkit.get_mol(smiles.trim());
  if (!mol || !mol.is_valid()) { mol?.delete(); return null; }
  try {
    // (CoordGen takes minutes over a big ring, and the one engine here answers one request at a time: a
    // macrocycle gets the engine's classic layout instead, as the layouts for Clean Up do; when
    // CoordGen fails or throws, the classic layout is tried)
    if (!cx || !/(^|,)\(/.test(cx.extras)) {
      let laid = false;
      if (!hasMacrocycle(smilesGraph(smiles))) {
        try { laid = mol.set_new_coords(true) !== false; } catch (e) { if (e instanceof WebAssembly.RuntimeError) throw e; }
      }
      if (!laid) mol.set_new_coords(false);
    }
    return cx ? starsAsR(mol.get_v3Kmolblock()) : mol.get_molblock();
  } finally {
    mol.delete();
  }
}
