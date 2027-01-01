// Which atoms of a structure are alike (≈ give one NMR signal), for the SI Project's carbon count and
// Check NMR Data.

import { isMetal } from './elements';

/** An atom as the classes see it: its element's number, isotope (0: natural), hydrogens and charge. */
export interface ClassAtom { z: number; isotope: number; impHs: number; chg: number; /** Told apart from the start from an atom it is otherwise like. */ twin?: boolean }

/** Sort signatures and number them: each atom's class (a Map, so a big structure is quick: G4-08). */
function relabel(sigs: string[]): number[] {
  const index = new Map([...new Set(sigs)].sort().map((x, i) => [x, i]));
  return sigs.map((x) => index.get(x)!);
}
const classCount = (cls: number[]): number => new Set(cls).size;

/** Refine classes with the neighbours' classes and bond orders until no class splits any more. */
function refine(nb: [number, number][][], start: string[]): number[] {
  let cls = relabel(start);
  for (;;) {
    const next = relabel(cls.map((c, i) => c + '|' + nb[i].map(([j, o]) => `${o}:${cls[j]}`).sort().join(';')));
    if (classCount(next) === classCount(cls)) return next;
    cls = next;
  }
}

/**
 * Symmetry classes (≈ NMR-distinct atoms): (element, isotope, charge, degree, H) refined with the
 * neighbours' classes and bond orders, and then diastereotopic atoms told apart.
 *
 * Two alike atoms on the same tetrahedral atom X whose other two ligands differ (the CH₃ pair of
 * an isopropyl group on menthol's ring, camphor's gem-dimethyl pair, the C2/C6 pair of a
 * cyclohexyl ring on a stereocentre) are diastereotopic when the structure has a stereocentre
 * besides X: swapping either for a test group gives diastereomers, so they give two signals
 * (Mislow & Raban, Top. Stereochem. 1967, 1, 1; Eliel & Wilen, Stereochemistry of Organic
 * Compounds, 1994, ch. 8). Each pair is split and the classes refined again, so the atoms beyond
 * them split too. A stereocentre is one RDKit gave R or S (`cip`, from wedges) or an atom with four
 * different ligands whether drawn with wedges or not (a structure drawn flat is still chiral).
 * Not caught: a pair on a mirror plane of a meso structure (it is enantiotopic, so one signal),
 * which is counted as two.
 */
export function symmetryClasses(atoms: ClassAtom[], bonds: [number, number, number][], cip: Set<number> = new Set(), stereo = true): number[] {
  const nb: [number, number][][] = atoms.map(() => []);
  for (const [a, b, o] of bonds) { nb[a].push([b, o]); nb[b].push([a, o]); }
  const start = atoms.map((a, i) => [a.z, a.isotope, a.chg, nb[i].length, a.impHs, ...(a.twin ? ['t'] : [])].join(','));
  let cls = refine(nb, start);
  // (stereo false: the constitutional classes only, as SI Assistant counts)
  if (!stereo) return cls;
  // the structure's pieces (a stereocentre in a counter-ion doesn't make the cation's pairs differ)
  const piece = new Int32Array(atoms.length).fill(-1);
  atoms.forEach((_, s) => {
    if (piece[s] >= 0) return;
    const todo = [s];
    piece[s] = s;
    while (todo.length) { const v = todo.pop()!; for (const [w] of nb[v]) if (piece[w] < 0) { piece[w] = s; todo.push(w); } }
  });
  // (four ligands: the atoms bonded, and its hydrogens counted as one more kind)
  // (not a metal: four different groups on a square-planar Pt make no stereocentre of the tetrahedral kind)
  const tetrahedral = (i: number): boolean => nb[i].length + atoms[i].impHs === 4 && atoms[i].impHs <= 1 && !isMetal(atoms[i].z);
  const stereocentre = (i: number): boolean => cip.has(i) || (tetrahedral(i) && new Set(nb[i].map(([j]) => cls[j])).size === nb[i].length);
  // Every such pair found is split at once (one of each marked), then the classes refined again:
  // pairs related by the structure's own symmetry stay alike (a C₂-symmetric structure's two
  // isopropyl groups give two CH₃ signals, not four). Splits can make new pairs, so again until none.
  for (let round = 0; round < 20; round++) {
    const centre = atoms.map((_, i) => stereocentre(i));
    const centresIn = new Map<number, number>();
    centre.forEach((c, i) => { if (c) centresIn.set(piece[i], (centresIn.get(piece[i]) ?? 0) + 1); });
    if (!centresIn.size) return cls;
    const marked = new Set<number>();
    for (let x = 0; x < atoms.length; x++) {
      // (X must not be a stereocentre itself, and its piece must have one)
      if (!tetrahedral(x) || centre[x] || !centresIn.get(piece[x])) continue;
      // a pair alike, and the other two ligands different (one may be X's hydrogen)
      const byClass = new Map<number, number[]>();
      for (const [j] of nb[x]) byClass.set(cls[j], [...(byClass.get(cls[j]) ?? []), j]);
      const pair = [...byClass.values()].find((l) => l.length === 2);
      if (pair && byClass.size === nb[x].length - 1) marked.add(pair[1]);
    }
    if (!marked.size) return cls;
    cls = refine(nb, cls.map((c, i) => `${c}${marked.has(i) ? ',d' : ''}`));
  }
  return cls;
}
