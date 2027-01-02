// Bonds read from a computed geometry (a Gaussian or ORCA file's last coordinates), for the
// structures on an energy diagram: which atoms are bonded (by their covalent radii), a guess at
// each bond's order from its length (so a 2-D drawing has its double bonds), and, in a
// transition state, the bonds being made or broken (longer than a bond, shorter than a contact)
// with their lengths in Å.

import { actinideReach, covalent } from './crystal';
import { elementNumber, isMetal } from './elements';
import { fitsV2000, molCoord, molProgramLine } from './molfile-header';
import type { QmAtom } from './qm-output';

export interface QmBond {
  i: number;
  j: number;
  /** 1, 2 or 3; a partial bond is 1. */
  order: number;
  /** Being made or broken (a transition state's long bond). */
  partial: boolean;
  /** Its length in Å. */
  d: number;
}

const rad = covalent;
const dist = (a: QmAtom, b: QmAtom) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/**
 * A bond is up to this many times the two covalent radii (and at least FLOOR Å more than them, so
 * the shortest pair, H–H at 0.741 Å against radii of 0.31 Å each, still counts); a partial bond
 * up to PARTIAL times. (H₂'s r_e 0.7414 Å: NIST CCCBDB, experimental geometry of H2, and the CRC
 * Handbook of Chemistry and Physics, "Bond Lengths in Diatomic Molecules"; the radii are from
 * "Covalent radii revisited", Dalton Trans. 2008, 2832, doi:10.1039/b801115j.)
 */
const FULL = 1.18;
const FLOOR = 0.15;
const PARTIAL = 1.75;

/** How many bonds an element makes at most (for the bond-order guess). */
const VALENCE: Record<string, number> = { H: 1, B: 3, C: 4, N: 3, O: 2, F: 1, Si: 4, P: 5, S: 6, Cl: 1, Se: 2, Br: 1, I: 1 };

/** [double, triple] upper lengths (Å) for a pair of elements, in alphabetical order. */
const MULTIPLE: Record<string, [number, number]> = {
  'C-C': [1.43, 1.26], 'C-N': [1.36, 1.20], 'C-O': [1.30, 1.17], 'C-S': [1.70, 0], 'N-N': [1.31, 1.15], 'N-O': [1.28, 0],
  'C-P': [1.72, 0], 'O-S': [1.50, 0], 'O-P': [1.52, 0], 'C-Se': [1.84, 0], 'O-Se': [1.66, 0], 'N-S': [1.60, 0],
};
const pairKey = (a: string, b: string) => (a < b ? `${a}-${b}` : `${b}-${a}`);

/**
 * The bonds of a geometry. `ts`: it is a transition state, so long bonds (being made or
 * broken) are found too; atoms that share a neighbour (1,3 pairs) never count as one.
 */
export function qmBonds(atoms: QmAtom[], ts = false): QmBond[] {
  const n = atoms.length;
  const out: QmBond[] = [];
  const nb: number[][] = atoms.map(() => []);
  const longer: { i: number; j: number; d: number; r: number }[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const d = dist(atoms[i], atoms[j]);
      if (d < 0.4) continue;
      const sum = rad(atoms[i].el) + rad(atoms[j].el), r = d / sum;
      const reach = actinideReach(atoms[i].el, atoms[j].el);
      if (reach !== undefined ? d <= reach : r < FULL || d < sum + FLOOR) { out.push({ i, j, order: 1, partial: false, d }); nb[i].push(j); nb[j].push(i); }
      // (H–H too: H₂ itself is a whole bond by FLOOR, so an H–H longer than that, in a transition
      // state, is one being made or broken, as H + H₂ or H₂ adding across a bond)
      else if (ts && r < PARTIAL) longer.push({ i, j, d, r });
    }
  }
  if (ts) {
    // the long bonds of the reaction: not between neighbours' neighbours, the nearest few
    const kept = longer.filter(({ i, j }) => !nb[i].some((k) => nb[j].includes(k))).sort((a, b) => a.r - b.r).slice(0, 4);
    for (const { i, j, d } of kept) out.push({ i, j, order: 1, partial: true, d });
  }
  guessOrders(atoms, out, nb);
  return out;
}

/**
 * Double and triple bonds from their lengths: the shortest first, each where both atoms have a
 * bond to spare, then alternating paths so a ring of equal bonds (benzene) gets all three.
 *
 * A nitrogen makes a fourth bond, as N⁺ (qmCharges), where it is one of the textbook groups written
 * that way (IUPAC Recommendations 2008, Graphical representation standards, GR-7.2: nitro as
 * [N+](=O)[O-], azide as N=[N+]=[N-]): with three atoms on it, one of them an O with nothing else on
 * it (a nitro group, nitrate, nitrone, pyridine N-oxide), or in the middle of a chain that ends in a
 * bare N (an azide, a diazo compound, a diazonium ion) or, by a triple bond, of a nitrile oxide.
 */
function guessOrders(atoms: QmAtom[], bonds: QmBond[], nb: number[][]): void {
  const spare = atoms.map((a, i) => (VALENCE[a.el] ?? 0) - nb[i].length);
  const bare = (k: number, el: string) => atoms[k].el === el && nb[k].length === 1;
  // (an O that is the only one on such an N keeps its single bond: the N's fourth bond is to
  // another atom, a nitrone's C, and a nitroxide radical has none)
  const loneO = new Set<number>();
  atoms.forEach((a, k) => {
    if (a.el !== 'N' || nb[k].length !== 3) return;
    const os = nb[k].filter((x) => bare(x, 'O'));
    if (os.length) spare[k] = 1;
    if (os.length === 1) loneO.add(os[0]);
  });
  const cands = bonds.filter((b) => !b.partial && !loneO.has(b.i) && !loneO.has(b.j) && MULTIPLE[pairKey(atoms[b.i].el, atoms[b.j].el)] && b.d < MULTIPLE[pairKey(atoms[b.i].el, atoms[b.j].el)][0])
    .sort((a, b) => a.d / (rad(atoms[a.i].el) + rad(atoms[a.j].el)) - b.d / (rad(atoms[b.i].el) + rad(atoms[b.j].el)));
  for (const b of cands) {
    const [, triple] = MULTIPLE[pairKey(atoms[b.i].el, atoms[b.j].el)];
    if (spare[b.i] < 1 || spare[b.j] < 1) continue;
    b.order = b.d < triple && spare[b.i] >= 2 && spare[b.j] >= 2 ? 3 : 2;
    spare[b.i] -= b.order - 1;
    spare[b.j] -= b.order - 1;
  }
  // an atom left with a bond to spare: an alternating path (single, double, single...) to
  // another such atom swaps over, so a ring of equal bonds (benzene) gets all its doubles
  const pool = cands.filter((b) => b.order !== 3);
  const other = (b: QmBond, k: number) => (b.i === k ? b.j : b.i);
  for (let start = 0; start < atoms.length; start++) {
    if (spare[start] < 1 || !pool.some((b) => b.i === start || b.j === start)) continue;
    const seen = new Set<number>([start]);
    const path: QmBond[] = [];
    // from k by a single bond to t: t spare ends it; else on by t's double bond
    const walk = (k: number): number => {
      for (const b of pool) {
        if ((b.i !== k && b.j !== k) || b.order !== 1) continue;
        const t = other(b, k);
        if (seen.has(t)) continue;
        seen.add(t);
        path.push(b);
        if (spare[t] >= 1) return t;
        const dbl = pool.find((c) => c.order === 2 && (c.i === t || c.j === t));
        if (dbl && !seen.has(other(dbl, t))) {
          const u = other(dbl, t);
          seen.add(u);
          path.push(dbl);
          const end = walk(u);
          if (end >= 0) return end;
          path.pop();
        }
        path.pop();
      }
      return -1;
    };
    const end = walk(start);
    if (end < 0) continue;
    for (const b of path) b.order = b.order === 2 ? 1 : 2;
    spare[start] -= 1;
    spare[end] -= 1;
  }
  // the middle N of an azide, a diazo compound or a diazonium ion, or of a nitrile oxide
  atoms.forEach((a, k) => {
    if (a.el !== 'N' || nb[k].length !== 2 || spare[k] !== 0) return;
    const on = cands.filter((b) => b.i === k || b.j === k);
    const oxide = nb[k].some((x) => bare(x, 'O') && !on.some((b) => other(b, k) === x && b.order > 1));
    if (!oxide && !nb[k].some((x) => bare(x, 'N'))) return;
    // (two double bonds, HN=N=N, before a single and a triple one, a diazonium ion's)
    const room = on.filter((b) => spare[other(b, k)] >= 1);
    const up = (oxide ? undefined : room.find((b) => b.order === 1))
      ?? room.find((b) => b.order === 2 && b.d < MULTIPLE[pairKey(a.el, atoms[other(b, k)].el)][1]);
    if (up) { up.order += 1; spare[other(up, k)] -= 1; }
  });
}

/**
 * The charges a geometry's bonds give its atoms, by index: + on a nitrogen with four bonds in one of
 * the groups guessOrders writes so (or an amine oxide), − on the bare O or N it is written with. An N2
 * bound to a metal by one end is N≡N with no charge, as CO and NH3 on a metal are written.
 */
export function qmCharges(atoms: QmAtom[], bonds: QmBond[]): Map<number, number> {
  const out = new Map<number, number>();
  const on = atoms.map((): QmBond[] => []);
  for (const b of bonds) if (!b.partial) { on[b.i].push(b); on[b.j].push(b); }
  atoms.forEach((a, k) => {
    if (a.el !== 'N' || on[k].reduce((t, b) => t + b.order, 0) !== 4) return;
    for (const b of on[k]) {
      const t = b.i === k ? b.j : b.i;
      if (on[t].length !== 1) continue;
      if ((atoms[t].el === 'O' && b.order === 1) || (atoms[t].el === 'N' && b.order === 2)) { out.set(t, -1); out.set(k, 1); }
      else if (atoms[t].el === 'N' && b.order === 3 && !on[k].some((x) => isMetal(elementNumber(atoms[x.i === k ? x.j : x.i].el) ?? 0))) out.set(k, 1);
    }
  });
  return out;
}

/**
 * Hydrogens bonded to atom k (by the bonds given) that its label counts: not one drawn as an atom
 * of its own with its bond to k (`drawn`; by default one that takes part in a partial bond, a
 * proton on the move, as skeletonMolfile draws them), so it isn't drawn twice. A hydrogen left out
 * of the drawing is counted in the label, so it isn't lost either.
 */
export function hydrogensOn(atoms: QmAtom[], bonds: QmBond[], k: number, drawn?: (i: number) => boolean): number {
  const moving = new Set(bonds.filter((b) => b.partial).flatMap((b) => [b.i, b.j]));
  const isDrawn = drawn ?? ((i: number) => moving.has(i));
  return bonds.filter((b) => {
    if (b.partial || (b.i !== k && b.j !== k)) return false;
    const h = b.i === k ? b.j : b.i;
    return atoms[h].el === 'H' && !isDrawn(h);
  }).length;
}

/**
 * Hydrogens with no whole bond to a heavy atom (H₂, a hydrogen atom on its own): no label counts
 * them, so a drawing that leaves hydrogens out still shows these, or the species would be lost.
 */
export function strandedHydrogens(atoms: QmAtom[], bonds: QmBond[]): Set<number> {
  const isH = (i: number) => atoms[i].el === 'H' || atoms[i].el === 'D';
  const held = new Set<number>();
  for (const b of bonds) {
    if (b.partial) continue;
    if (!isH(b.j)) held.add(b.i);
    if (!isH(b.i)) held.add(b.j);
  }
  return new Set(atoms.map((_, i) => i).filter((i) => isH(i) && !held.has(i)));
}

/**
 * The atoms a 2-D drawing shows: every heavy atom, and a hydrogen only where it takes part in
 * a partial bond (a proton or hydride on the move) or has no heavy atom to be counted on
 * (strandedHydrogens: H₂). Its molfile (for the 2-D layout), in that order, and which atom of the
 * geometry each line is.
 */
export function skeletonMolfile(atoms: QmAtom[], bonds: QmBond[]): { molblock: string; index: number[] } {
  const moving = new Set(bonds.filter((b) => b.partial).flatMap((b) => [b.i, b.j]));
  const stranded = strandedHydrogens(atoms, bonds);
  const index = atoms.map((_, i) => i).filter((i) => atoms[i].el !== 'H' || moving.has(i) || stranded.has(i));
  const at = new Map(index.map((k, n) => [k, n + 1]));
  const kept = bonds.filter((b) => at.has(b.i) && at.has(b.j));
  const charges = qmCharges(atoms, bonds);
  const f = (v: number, w: number) => molCoord(v).padStart(w);
  // a V2000 counts line has three columns for each count (999 at most), and each coordinate ten (fitsV2000): past
  // that, V3000 (BIOVIA CTfile Formats, 2020: the V3000 connection table)
  if (index.length > 999 || kept.length > 999 || index.some((k) => !fitsV2000(atoms[k].x) || !fitsV2000(atoms[k].y) || !fitsV2000(atoms[k].z))) {
    const v = (s: string) => `M  V30 ${s}`;
    const lines = ['', molProgramLine('3D'), '', '  0  0  0     0  0            999 V3000',
      v('BEGIN CTAB'), v(`COUNTS ${index.length} ${kept.length} 0 0 0`), v('BEGIN ATOM'),
      ...index.map((k, n) => v(`${n + 1} ${atoms[k].el} ${molCoord(atoms[k].x)} ${molCoord(atoms[k].y)} ${molCoord(atoms[k].z)} 0${charges.has(k) ? ` CHG=${charges.get(k)}` : ''}`)),
      v('END ATOM'), v('BEGIN BOND'),
      ...kept.map((b, n) => v(`${n + 1} ${b.order} ${at.get(b.i)} ${at.get(b.j)}`)),
      v('END BOND'), v('END CTAB'), 'M  END'];
    return { molblock: lines.join('\n'), index };
  }
  // (eight charges to a line at most: BIOVIA CTfile Formats, M  CHG)
  const charged = index.flatMap((k, n) => (charges.has(k) ? [`${String(n + 1).padStart(4)}${String(charges.get(k)).padStart(4)}`] : []));
  const chg: string[] = [];
  for (let i = 0; i < charged.length; i += 8) chg.push(`M  CHG${String(Math.min(8, charged.length - i)).padStart(3)}${charged.slice(i, i + 8).join('')}`);
  const lines = ['', molProgramLine('3D'), '',
    `${String(index.length).padStart(3)}${String(kept.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`,
    ...index.map((k) => `${f(atoms[k].x, 10)}${f(atoms[k].y, 10)}${f(atoms[k].z, 10)} ${atoms[k].el.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
    ...kept.map((b) => `${String(at.get(b.i)).padStart(3)}${String(at.get(b.j)).padStart(3)}${String(b.order).padStart(3)}  0`),
    ...chg,
    'M  END'];
  return { molblock: lines.join('\n'), index };
}
