// A SMILES (or a CXSMILES with its |…| extras) as a molfile, by the chemistry engine (RDKit).

import { cxFields, cxForEngine, cxSmiles } from './reaction-io';
import { elementNumber, groupNumber } from './elements';
import { smilesGraph, hasMacrocycle } from './engine-guard';

/** The parts of RDKit's JavaScript molecule this needs. */
interface EngineMol { is_valid(): boolean; set_new_coords(useCoordGen?: boolean): boolean; get_molblock(): string; get_v3Kmolblock(): string; get_stereo_tags?(): string; delete(): void }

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
  for (const [, a, b, more] of (molblock.split('M  V30 BEGIN BOND')[1] ?? '').matchAll(/^M {2}V30 \d+ \d+ (\d+) (\d+)(.*)/gm)) {
    for (const k of [a, b]) degree.set(k, (degree.get(k) ?? 0) + 1);
    if (more.includes('ENDPTS=')) centers.push([a, b].filter((k) => stars.has(k)));
  }
  const points = new Set(centers.map((ends) => ends.find((k) => ends.length === 1 || degree.get(k) === 1) ?? ends[0]));
  return molblock.replace(star, (all, head: string, k: string) => (points.has(k) ? all : `${head}R`));
}

/**
 * The engine counts a dative bond as one of its acceptor's own, so it gives the metal of [Li+]<-O1CCCC1 a
 * radical (Mg2+ with two a triplet) and the one of O1CCCC1->[Pb](Cl)Cl a valence of 3, which is read as a
 * hydrogen on it. The pair is the donor's: the acceptor keeps the valence of its other bonds, and a radical only
 * when its own electrons leave one unpaired. (A main-group atom's; the engine gives a transition metal none.)
 */
function pairsFromDonors(molblock: string): string {
  const [head, tail] = molblock.split('M  V30 BEGIN BOND');
  if (tail === undefined) return molblock;
  const taken = new Map<string, number>(), own = new Map<string, number>();
  for (const [, type, a, b] of tail.matchAll(/^M {2}V30 \d+ (\d+) (\d+) (\d+)/gm)) {
    if (type === '9') taken.set(b, (taken.get(b) ?? 0) + 1);
    else for (const k of [a, b]) own.set(k, (own.get(k) ?? 0) + (type === '4' ? 1.5 : Number(type)));
  }
  if (!taken.size) return molblock;
  return head.replace(/^M {2}V30 (\d+) (\S+) .*$/gm, (line, k: string, sym: string) => {
    const n = taken.get(k), val = Number(/ VAL=(\d+)/.exec(line)?.[1] ?? NaN);
    if (!n || !(val > 0)) return line;
    const left = val - n, group = groupNumber(elementNumber(sym) ?? 0);
    const electrons = group === null || (group > 2 && group < 13) ? null : (group > 2 ? group - 10 : group) - Number(/ CHG=(-?\d+)/.exec(line)?.[1] ?? 0) - Math.max(left, own.get(k) ?? 0);
    const paired = electrons !== null && electrons >= 0 && electrons % 2 === 0;
    return (paired ? line.replace(/ RAD=\d+/, '') : line).replace(/ VAL=\d+/, ` VAL=${left > 0 ? left : -1}`);
  }) + 'M  V30 BEGIN BOND' + tail;
}

/**
 * The engine's molfile with every double bond the SMILES leaves open marked "either". The engine marks one itself, but not
 * beside a double bond whose E or Z is given, the second of C/C=C/C=CC, which would be read from its layout as E: such a
 * bond has a descriptor in the molfile read back and none in the SMILES. Null when a bond the SMILES gives as E is laid out Z or the other
 * way round, as CoordGen lays out trans-cyclooctene.
 */
function openBondsMarked(rdkit: { get_mol(s: string): EngineMol | null }, mol: EngineMol, molblock: string, smiles: string): string | null {
  if (!/[/\\]/.test(smiles) || !mol.get_stereo_tags) return molblock;
  // (each double bond's atoms, in the molfile's order, and its E or Z)
  const bonds = (m: EngineMol) => new Map(((JSON.parse(m.get_stereo_tags!()) as { CIP_bonds?: [number, number, string][] }).CIP_bonds ?? []).map(([a, b, tag]) => [`${Math.min(a, b) + 1} ${Math.max(a, b) + 1}`, tag]));
  const drawn = rdkit.get_mol(molblock);
  try {
    if (!drawn?.is_valid()) return molblock;
    const said = bonds(mol), shown = bonds(drawn);
    if ([...said].some(([bond, tag]) => shown.has(bond) && shown.get(bond) !== tag)) return null;
    const open = new Set([...shown.keys()].filter((bond) => !said.has(bond)));
    if (!open.size) return molblock;
    const isOpen = (a: string, b: string) => open.has(`${Math.min(+a, +b)} ${Math.max(+a, +b)}`);
    return molblock.split('\n').map((line) => {
      const v2 = /^([ \d]{3})([ \d]{3}) {2}2 {2}0/.exec(line), v3 = /^M {2}V30 \d+ 2 (\d+) (\d+)$/.exec(line);
      if (v2 && isOpen(v2[1], v2[2])) return `${line.slice(0, 9)}  3${line.slice(12)}`;
      return v3 && isOpen(v3[1], v3[2]) ? `${line} CFG=2` : line;
    }).join('\n');
  } finally {
    drawn?.delete();
  }
}

/** Whether a molfile the engine wrote has atoms with no place: "nan" for its coordinates. */
export const placeless = (molblock: string): boolean => molblock.includes('       nan       nan');

/**
 * A molfile for a SMILES, laid out by the engine (CoordGen, except for a macrocycle); null when it can't be read. A CXSMILES (RDKit
 * reads its extras) is written as V3000, which keeps its enhanced stereo (and, or, abs groups),
 * and keeps its own coordinates when it has them.
 */
export function smilesMolblock(rdkit: { get_mol(s: string): EngineMol | null }, smiles: string): string | null {
  const cx = cxSmiles(smiles);
  const mol = rdkit.get_mol(cxForEngine(smiles.trim()));
  if (!mol || !mol.is_valid()) { mol?.delete(); return null; }
  try {
    // (CoordGen takes minutes over a big ring, and the one engine here answers one request at a time: a
    // macrocycle gets the engine's classic layout instead, as the layouts for Clean Up do; when
    // CoordGen fails or throws, the classic layout is tried)
    // (coordinates that can't be read, or for some of the atoms only, leave atoms one on another: laid out too)
    if (!cx || !cxFields(cx.extras).some((f) => f.startsWith('(')) || (mol.get_v3Kmolblock().match(/^M {2}V30 \d+ \S+ 0(?:\.0+)? 0(?:\.0+)? 0(?:\.0+)? /gm)?.length ?? 0) > 1) {
      let laid = false;
      if (!hasMacrocycle(smilesGraph(smiles))) {
        // (of H–H and D–D CoordGen gives no places, and doesn't say it failed: "nan", both atoms on one spot)
        try { laid = mol.set_new_coords(true) !== false && !placeless(mol.get_molblock()); } catch (e) { if (e instanceof WebAssembly.RuntimeError) throw e; }
      }
      if (!laid) mol.set_new_coords(false);
    }
    const written = () => (cx ? starsAsR(mol.get_v3Kmolblock()) : mol.get_molblock());
    let marked = openBondsMarked(rdkit, mol, written(), smiles);
    // (the classic layout keeps a trans double bond in a ring of eight)
    if (marked === null) { mol.set_new_coords(false); marked = openBondsMarked(rdkit, mol, written(), smiles) ?? written(); }
    return pairsFromDonors(marked);
  } finally {
    mol.delete();
  }
}
