// Which atoms of a structure are alike (≈ give one NMR signal), for the SI Project's carbon count and
// Check NMR Data.

import { elementNumber, isMetal } from './elements';
import type { JGraph } from './nmr/coupling';

/** An atom as the classes see it: its element's number, isotope (0: natural), hydrogens and charge. */
export interface ClassAtom { z: number; isotope: number; impHs: number; chg: number }

/** Sort signatures and number them: each atom's class (a Map, so a big structure is quick: G4-08). */
function relabel(sigs: string[]): number[] {
  const index = new Map([...new Set(sigs)].sort().map((x, i) => [x, i]));
  return sigs.map((x) => index.get(x)!);
}
const classCount = (cls: number[]): number => new Set(cls).size;

/** Refine classes with the neighbours' classes and bond orders until no class splits any more. */
function refine(nb: [number, number][][], start: string[]): number[] {
  let cls = relabel(start);
  // bounded: each round but the last splits a class, so at most one round an atom
  for (;;) {
    const next = relabel(cls.map((c, i) => c + '|' + nb[i].map(([j, o]) => `${o}:${cls[j]}`).sort().join(';')));
    if (classCount(next) === classCount(cls)) return next;
    cls = next;
  }
}

/** The order given the bonds of an aromatic ring, whichever of them are drawn double. */
const AROMATIC = 1.5;
const CARBON = 6, NITROGEN = 7, CHALCOGENS = [8, 16, 34];

/**
 * One atom of each pair of like groups on one end of a double bond whose other end has two sides (the two CH₃ of
 * (CH₃)₂C=CH–R) or on an amide's N (DMF's two CH₃), which turns too slowly to average them, so each gives its own signal
 * (Eliel & Wilen, Stereochemistry of Organic Compounds, 1994, ch. 8). `cls`: the classes without them.
 */
export function slowPairs(atoms: ClassAtom[], nb: [number, number][][], cls: number[]): { onDouble: number[]; onAmide: number[] } {
  const alike = (l: number[]): boolean => l.length === 2 && cls[l[0]] === cls[l[1]];
  // (the other end's two sides: two groups not alike, a group and a hydrogen, or a group on N and its lone pair)
  const sided = (x: number, far: number): boolean => {
    const on = nb[far].filter(([j]) => j !== x), a = atoms[far];
    if (on.some(([, o]) => o !== 1)) return false;
    return a.z === NITROGEN ? on.length === 1 && a.impHs === 0 : a.z === CARBON && (on.length === 2 ? !alike(on.map(([j]) => j)) : on.length === 1 && a.impHs === 1);
  };
  const onDouble: number[] = [], onAmide: number[] = [];
  atoms.forEach((a, x) => {
    if (nb[x].length !== 3) return;
    const double = nb[x].find(([, o]) => o === 2);
    if (a.z === CARBON && double) {
      const two = nb[x].filter((n) => n !== double);
      if (alike(two.map(([j]) => j)) && sided(x, double[0])) onDouble.push(two[1][0]);
    } else if (a.z === NITROGEN && nb[x].every(([, o]) => o === 1)) {
      for (const [c] of nb[x]) {
        const two = nb[x].map(([j]) => j).filter((j) => j !== c);
        if (alike(two) && atoms[c].z === CARBON && nb[c].some(([j, o]) => o === 2 && CHALCOGENS.includes(atoms[j].z))) onAmide.push(two[1]);
      }
    }
  });
  return { onDouble, onAmide };
}

/**
 * Each atom's class in the NMR panel's graph (symmetryClasses), and the atoms on a double bond that are told apart from
 * their like there (both of each pair).
 */
export function signalClasses(g: JGraph): { classes: number[]; onDouble: Set<number> } {
  const { atoms, bonds } = classGraph(g);
  const nb = neighbors(atoms, bonds), plain = symmetryClasses(atoms, bonds, new Set(), false);
  const onDouble = new Set(slowPairs(atoms, nb, plain).onDouble.flatMap((i) => atoms.flatMap((_a, j) => (plain[j] === plain[i] ? [j] : []))));
  return { classes: symmetryClasses(atoms, bonds, new Set(g.atoms.flatMap((a, i) => (a.legacy ? [i] : [])))), onDouble };
}

function classGraph(g: JGraph): { atoms: ClassAtom[]; bonds: [number, number, number][] } {
  return {
    atoms: g.atoms.map((a) => ({ z: elementNumber(a.el) ?? 0, isotope: a.iso ?? 0, impHs: a.h, chg: a.q ?? 0 })),
    bonds: g.bonds.map((b): [number, number, number] => [b.u, b.v, g.atoms[b.u].arom && g.atoms[b.v].arom ? AROMATIC : b.o]),
  };
}

/** Each atom's class in the NMR panel's graph as drawn, and as the spectrum averages it (averagedForm); null where the two are one. */
export function averagedClasses(g: JGraph): { drawn: number[]; averaged: number[] } | null {
  const { atoms, bonds } = classGraph(g), mean = averagedForm(atoms, bonds);
  return mean && { drawn: symmetryClasses(atoms, bonds, new Set(), false), averaged: symmetryClasses(mean.atoms, mean.bonds, new Set(), false) };
}

function neighbors(atoms: ClassAtom[], bonds: [number, number, number][]): [number, number][][] {
  const nb: [number, number][][] = atoms.map(() => []);
  for (const [a, b, o] of bonds) { nb[a].push([b, o]); nb[b].push([a, o]); }
  return nb;
}

/**
 * Symmetry classes (≈ NMR-distinct atoms): (element, isotope, charge, degree, H) refined with the
 * neighbours' classes and bond orders, and then diastereotopic atoms and the like groups of a
 * double bond or an amide (slowPairs) told apart.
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
  const nb = neighbors(atoms, bonds);
  const start = atoms.map((a, i) => [a.z, a.isotope, a.chg, nb[i].length, a.impHs].join(','));
  let cls = refine(nb, start);
  // (stereo false: the constitutional classes only, as SI Assistant counts)
  if (!stereo) return cls;
  cls = splitByStereo(atoms, nb, cls, cip);
  // (after the stereocentres, which a ring's two sides told apart on an amide's N would otherwise add to)
  const slow = slowPairs(atoms, nb, cls), apart = new Set([...slow.onDouble, ...slow.onAmide]);
  return apart.size ? refine(nb, cls.map((c, i) => `${c}${apart.has(i) ? ',d' : ''}`)) : cls;
}

/**
 * A structure as its ¹³C spectrum averages it, where the drawing makes two alike nitrogens differ, or null where it doesn't. An imidazole's, pyrazole's or
 * triazole's hydrogen, in a benzo ring too, moves between two nitrogens, mostly faster than the spectrum can tell: benzimidazole's seven carbons give four
 * signals (J. Elguero, C. Marzin, A. R. Katritzky, P. Linda, The Tautomerism of Heterocycles, 1976). And the charge drawn on one nitrogen of an
 * amidinium, N–C=N⁺, is on both: an imidazolium or imidazolinium salt with two alike groups on N.
 */
export function averagedForm(drawn: ClassAtom[], bonds: [number, number, number][]): { atoms: ClassAtom[]; bonds: [number, number, number][] } | null {
  const atoms = drawn.map((a) => ({ ...a }));
  // (a hydrogen drawn as an atom on a nitrogen counts as its hydrogen)
  const heavy = bonds.filter(([a, b]) => {
    const [h, n] = atoms[a].z === 1 ? [a, b] : [b, a];
    if (atoms[h].z !== 1 || atoms[n].z !== NITROGEN) return true;
    atoms[n].impHs++;
    return false;
  });
  const nb = neighbors(atoms, heavy);
  const ringN = (i: number, hs: number): boolean => atoms[i].z === NITROGEN && !atoms[i].chg && nb[i].length === 2 && atoms[i].impHs === hs;
  const shared = new Set<number>(), amidinium = new Set<number>();
  atoms.forEach((a, s) => {
    if (a.z === CARBON) {
      const on = nb[s].map(([j]) => j).filter((j) => atoms[j].z === NITROGEN && nb[j].length + atoms[j].impHs === 3);
      const charged = on.filter((j) => atoms[j].chg === 1);
      if (charged.length === 1 && on.some((j) => atoms[j].chg === 0)) amidinium.add(s);
    }
    if (!ringN(s, 1)) return;
    // the rings of five through it, by their aromatic bonds
    const walk = (path: number[]): void => {
      for (const [j, o] of nb[path[path.length - 1]]) {
        if (o !== AROMATIC) continue;
        if (path.length === 5) { if (j === s) for (const i of path) if (ringN(i, 0)) { shared.add(s); shared.add(i); } } else if (!path.includes(j)) walk([...path, j]);
      }
    };
    walk([s]);
  });
  if (!shared.size && !amidinium.size) return null;
  const around = new Set([...amidinium].flatMap((c) => nb[c].map(([j]) => j).filter((j) => atoms[j].z === NITROGEN)));
  return {
    atoms: atoms.map((a, i) => (shared.has(i) ? { ...a, impHs: 0.5 } : around.has(i) ? { ...a, chg: 0.5 } : a)),
    bonds: heavy.map(([a, b, o]) => [a, b, (amidinium.has(a) && around.has(b)) || (amidinium.has(b) && around.has(a)) ? AROMATIC : o]),
  };
}

/** The classes with diastereotopic atoms told apart (symmetryClasses). */
function splitByStereo(atoms: ClassAtom[], nb: [number, number][][], cls: number[], cip: Set<number>): number[] {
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
