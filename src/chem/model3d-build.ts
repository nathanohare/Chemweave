// 3-D models of molecules: OpenChemLib (BSD-3, Idorsia) builds conformers from its torsion
// library and relaxes each with the MMFF94s+ force field. Runs in the 3-D worker (and in tests).
//
// Two tiers here: Quick (a dozen likely conformers, the default) and Conformer Search (hundreds
// of starting points, each relaxed, duplicates dropped by their fitted heavy-atom RMSD, ranked
// within an energy window with Boltzmann populations). Refining with the 3-D engine and
// Gaussian/ORCA input are in engine3d/engine-refine.ts and qm-input.ts.

import { Molecule, ConformerGenerator, ForceFieldMMFF94 } from 'openchemlib';
import { axisSenses, keepsHand, readMol, type AxisRanks, type AxisSense } from './axial';
import { pushAll } from '../io/min-max';
import { doubleBonds } from './matching';
import { flipped, flipRings } from './ring-flip';
import { DEFAULT_SEARCH, allForms, finiteEnergies, heavyByMolecule, NOT_RELAXED, numberedLike, renumberings, sameShape, symmetryOps, withPopulations, type SearchOptions } from './conformer-rank';

export { DEFAULT_SEARCH, fittedRmsd, withPopulations, type SearchOptions } from './conformer-rank';

/** One conformer: every atom's position (Å), hydrogens added at the end, and its MMFF94s+ energy. */
export interface Conformer {
  xyz: number[];
  /** kcal/mol, or null when the force field has no parameters for the molecule. */
  energy: number | null;
  /** Its share at 25 °C from the Boltzmann distribution over the conformers kept (0 to 1). */
  population?: number;
  /**
   * How many forms this conformer has: copies that differ only by swapping equivalent atoms
   * (a ring flipped over, the chain end for end) or by a mirror, counted in its population.
   */
  degeneracy?: number;
  /**
   * The shapes of those forms, its own first, when there is more than one (see degeneracy): mirror images
   * and swapped atoms look different down a bond, so a Newman projection shows each (everyForm).
   */
  forms?: number[][];
}

/**
 * The molfile with its stereocentres read as drawn (the chiral flag set). Without it OpenChemLib
 * takes them as racemic, and a 3-D model may come out as the mirror image of the drawing. A V3000
 * file with enhanced stereo groups (AND, OR) is left as it says.
 */
export function absoluteMolfile(molblock: string): string {
  const lines = molblock.split('\n');
  if (lines.length > 3 && /V2000\s*$/.test(lines[3]) && lines[3].length >= 15) {
    lines[3] = lines[3].slice(0, 12) + '  1' + lines[3].slice(15);
    return lines.join('\n');
  }
  // (any spaces after "M  V30", as some writers put more)
  if (/M {2}V30 +COUNTS/.test(molblock) && !/STE(RAC|REL)/.test(molblock)) {
    return molblock.replace(/^(M {2}V30 +COUNTS +\d+ +\d+ +\d+ +\d+) +\d+/m, '$1 1');
  }
  return molblock;
}

/**
 * The drawing's molfile as OpenChemLib's molecule, its stereocentres as drawn (absoluteMolfile) and its aromatic
 * bonds (type 4: a ring drawn with a circle, the ring of a Ph or py label) written as alternating single and double
 * ones. OpenChemLib gives a type 4 bond no double bond, so benzene would be built as cyclohexane. One with no
 * alternating pattern gives a molecule with no atoms, which can't be built, not one with hydrogens added.
 */
export function drawnMolecule(molblock: string): Molecule {
  const mol = Molecule.fromMolfile(absoluteMolfile(molblock));
  return alternating(mol) ? mol : new Molecule(0, 0);
}

/** Writes a molecule's delocalized bonds as single and double ones; false when no pattern fits. */
function alternating(mol: Molecule): boolean {
  const n = mol.getAllAtoms(), ring: number[] = [], sigma = new Array<number>(n).fill(0);
  for (let b = 0; b < mol.getAllBonds(); b++) {
    const type = mol.getBondType(b), order = type === Molecule.cBondTypeDelocalized ? 1 : mol.getBondOrder(b);
    if (type === Molecule.cBondTypeDelocalized) ring.push(b);
    sigma[mol.getBondAtom(0, b)] += order;
    sigma[mol.getBondAtom(1, b)] += order;
  }
  if (ring.length) {
    const edges = ring.map((b): [number, number] => [mol.getBondAtom(0, b), mol.getBondAtom(1, b)]);
    const inRing = new Set(edges.flat());
    // The most bonds each element of a ring makes, a neutral one's and a cation's (carbon loses one either way).
    const role = Array.from({ length: n }, (_, i): 'must' | 'may' | 'none' => {
      if (!inRing.has(i)) return 'none';
      const z = mol.getAtomicNo(i), q = mol.getAtomCharge(i), open = mol.getAtomRadical(i) !== 0;
      const group = z === 6 || z === 14 ? 14 : z === 7 || z === 15 || z === 33 ? 15 : z === 8 || z === 16 || z === 34 || z === 52 ? 16 : z === 5 ? 13 : 0;
      if (!group) return 'none';
      const max = group === 14 ? 4 - Math.abs(q) : group === 13 ? 3 - q : 18 - group + q;
      const stated = mol.getAtomAbnormalValence(i), room = (stated >= 0 ? Math.min(max, stated) : max) - sigma[i];
      return room < 1 ? 'none' : group === 14 && !q && !open ? 'must' : 'may';
    });
    const double = doubleBonds(role, edges);
    if (!double) return false;
    const twice = new Set(double.map((k) => ring[k]));
    for (const b of ring) mol.setBondType(b, twice.has(b) ? Molecule.cBondTypeDouble : Molecule.cBondTypeSingle);
  }
  // (benzene's radical cation or anion, drawn with its charge and its electron on one ring carbon: a carbon with
  // both has no room for its double bond, so the electron is on the carbon it was joined to by it)
  for (let i = 0; i < n; i++) {
    if (mol.getAtomicNo(i) !== 6 || Math.abs(mol.getAtomCharge(i)) !== 1 || mol.getAtomRadical(i) !== Molecule.cAtomRadicalStateD) continue;
    for (let b = 0; b < mol.getAllBonds(); b++) {
      const k = mol.getBondAtom(0, b) === i ? mol.getBondAtom(1, b) : mol.getBondAtom(1, b) === i ? mol.getBondAtom(0, b) : -1;
      if (k < 0 || mol.getBondType(b) !== Molecule.cBondTypeDouble || mol.getAtomicNo(k) !== 6 || mol.getAtomCharge(k) || mol.getAtomRadical(k)) continue;
      mol.setBondType(b, Molecule.cBondTypeSingle);
      mol.setAtomRadical(i, 0);
      mol.setAtomRadical(k, Molecule.cAtomRadicalStateD);
      break;
    }
  }
  return true;
}

/**
 * The shapes OpenChemLib builds of a molecule, one after another (null when there are no more), or null when it takes
 * the molecule for one it can't build. A ring whose two sides are alike gets only half its turns there, and where
 * those clash none at all: phenyl acetate has no shape, m-tolyl acetate has (OpenChemLib 9.25.1). It is then asked
 * again with every atom told apart by a mass, which each shape is given back without.
 */
export function shapesOf(core: Molecule, seed: number, options?: { strategy: number; maxTorsionSets: number }): (() => Molecule | null) | null {
  const start = (m: Molecule): ConformerGenerator | null => {
    const g = new ConformerGenerator(seed);
    return (options ? g.initializeConformers(m, options) : g.initializeConformers(m)) ? g : null;
  };
  const heavy = core.getAllAtoms(), told = core.getCompactCopy();
  const gen = start(core);
  if (!gen) return null;
  const first = gen.getNextConformerAsMolecule();
  if (first) { let given = false; return () => (given ? gen.getNextConformerAsMolecule() : ((given = true), first)); }
  for (let i = 0; i < heavy; i++) if (told.getAtomicNo(i) > 1) told.setAtomMass(i, 2 * told.getAtomicNo(i) + (i % 12));
  const again = start(told);
  if (!again) return () => null;
  return () => {
    const c = again.getNextConformerAsMolecule();
    if (c) for (let i = 0; i < heavy; i++) c.setAtomMass(i, core.getAtomMass(i));
    return c;
  };
}

/** A molecule's atoms and bonds (the drawn atoms first, in molfile order) and its conformers, lowest energy first. */
export interface Model3d {
  /**
   * Each atom: element, charge, its mass number when it is labeled with an isotope (¹³C, D), and its
   * radical state when it has one, as a molfile numbers it (1 singlet, 2 doublet, 3 triplet).
   */
  atoms: { z: number; charge: number; mass?: number; radical?: number }[];
  /** Each bond; order 0 is a coordination bond, a donor's lone pair on a metal. */
  bonds: { a: number; b: number; order: number; aromatic: boolean }[];
  /** Single bonds drawn as a chiral axis (a hindered biaryl's), by their two atoms. */
  axes?: [number, number][];
  conformers: Conformer[];
  /** What the shapes and energies are from: 'MMFF94s+' (the default), '3-D engine' (refined by it), or NOT_RELAXED (no energies). */
  method?: string;
  /**
   * The spin multiplicity (2S+1) the conformers were refined at, when chosen, or 3 for a
   * structure drawn as a triplet carbene (drawnMultiplicity); left out, the lowest for the electron count.
   */
  multiplicity?: number;
  /** None of the shapes found has the hand drawn at an axis that can't turn (axes). */
  otherHand?: true;
  /** Why the 3-D engine that refines shapes wasn't used for these (shape-source.ts), when there is one and it doesn't cover the molecule. */
  unrefined?: string;
  /** The note is of something that may not happen again (a download that failed, a worker that stopped, a Stop): the model isn't kept to go back to, so asking again tries again. */
  transient?: true;
  /** For a conformer search: how many starting points were relaxed. */
  starts?: number;
  /** Heavy atoms that are stereocentres, and sp3 CH2 carbons whose two hydrogens are diastereotopic (for the NMR CH2 split). */
  stereo?: number[];
  diaCH2?: number[];
}

/** The single bonds a molecule holds as a chiral axis, one hand of it drawn (an ortho wedge or hash on a hindered biaryl). */
function chiralAxes(mol: Molecule): { axes?: [number, number][] } {
  mol.ensureHelperArrays(Molecule.cHelperParities);
  const axes: [number, number][] = [];
  for (let b = 0; b < mol.getBonds(); b++) {
    if (mol.getBondOrder(b) === 1 && known(mol.getBondParity(b))) axes.push([mol.getBondAtom(0, b), mol.getBondAtom(1, b)]);
  }
  for (const { ends } of drawnTurns(mol)) axes.push(ends);
  return axes.length ? { axes } : {};
}

const known = (parity: number): boolean => parity === Molecule.cBondParityEor1 || parity === Molecule.cBondParityZor2;

/**
 * The other single bonds drawn as a chiral axis, which OpenChemLib doesn't read, each with its way round: one that ends at
 * a flat N (a hindered anilide's or N-aryl lactam's), and a biaryl's shown by a wedge to a group beside the axis.
 */
function drawnTurns(mol: Molecule): AxisSense[] {
  mol.ensureHelperArrays(Molecule.cHelperParities);
  const m = readMol(mol.toMolfile());
  if (!m) return [];
  return axisSenses(m).filter(({ ends, ranked }) => {
    const b = mol.getBond(ends[0], ends[1]);
    return ranked && b >= 0 && mol.getBondOrder(b) === 1 && !known(mol.getBondParity(b)) && keepsHand(m, ends);
  });
}

/** The hands of a molecule's conformers at the axes drawnTurns finds (null where it has none). */
export interface Hands {
  /** Every axis as drawn, every one the other way round (`mirror`), or some of each. One that lies flat has neither hand. */
  of(xyz: readonly number[]): 'drawn' | 'mirror' | 'other';
  /** Whether nothing else in the molecule is one hand of two: its mirror image is then the drawn one, of the same energy. */
  mirrors: boolean;
}

export function handsOf(mol: Molecule): Hands | null {
  const drawn = drawnTurns(mol), m = drawn.length ? readMol(mol.toMolfile()) : null;
  if (!m) return null;
  let mirrors = true;
  for (let i = 0; i < mol.getAtoms(); i++) if (mol.getAtomParity(i) !== Molecule.cAtomParityNone) mirrors = false;
  for (let b = 0; b < mol.getBonds(); b++) if (mol.getBondOrder(b) === 1 && known(mol.getBondParity(b))) mirrors = false;
  const ranks: AxisRanks = new Map();
  return {
    mirrors,
    of: (xyz) => {
      const turns = axisSenses({ ...m, atoms: m.atoms.map((a, i) => ({ ...a, x: xyz[3 * i], y: xyz[3 * i + 1] })) }, m.atoms.map((_, i) => xyz[3 * i + 2]), ranks);
      const its = drawn.flatMap((d) => turns.filter((t) => t.ends[0] === d.ends[0] && t.ends[1] === d.ends[1]).map((t) => t.turn === d.turn));
      // (one that lies flat has neither hand)
      return its.length < drawn.length ? 'other' : its.every((x) => x) ? 'drawn' : its.some((x) => x) ? 'other' : 'mirror';
    },
  };
}

/** How many starting points past those asked for are tried for one with the hand drawn. */
export const MORE_FOR_HAND = 60;

/** Whether to try one more starting point, the `tried`th: as many as asked for, and some more while none has the hand drawn or its mirror image. */
const oneMore = (hands: Hands | null, found: readonly Conformer[], tried: number, asked: number): boolean =>
  tried < asked || (!!hands && tried < asked + MORE_FOR_HAND && !found.some((c) => { const h = hands.of(c.xyz); return h === 'drawn' || (h === 'mirror' && hands.mirrors); }));

/** Only the conformers with the hand drawn at every such axis, and the mirror images of the drawn one's turned into it. All of them, where that leaves none (`otherHand`). */
export function drawnHands(hands: Hands | null, found: Conformer[]): { shapes: Conformer[]; otherHand?: true } {
  if (!hands) return { shapes: found };
  const right = found.flatMap((c) => {
    const h = hands.of(c.xyz);
    return h === 'drawn' ? [c] : h === 'mirror' && hands.mirrors ? [{ ...c, xyz: c.xyz.map((v, k) => (k % 3 === 2 ? -v : v)) }] : [];
  });
  return right.length ? { shapes: right } : { shapes: found, otherHand: true };
}

/** Stereocentres and diastereotopic CH2 carbons of a molecule (heavy-atom indices, molfile order). */
export function ch2Flags(mol: Molecule): { stereo: number[]; diaCH2: number[] } {
  const m = mol.getCompactCopy();
  m.ensureHelperArrays(Molecule.cHelperCIP);
  const n = m.getAtoms();
  const stereo: number[] = [];
  for (let i = 0; i < n; i++) if (m.getAtomicNo(i) > 1 && m.isAtomStereoCenter(i)) stereo.push(i);
  // OpenChemLib gives the two hydrogens of a carbon different IDs when they are diastereotopic
  m.addImplicitHydrogens();
  const ids = m.getDiastereotopicAtomIDs();
  m.ensureHelperArrays(Molecule.cHelperNeighbours);
  const hs = new Map<number, number[]>();
  for (let k = 0; k < m.getAllAtoms(); k++) {
    if (m.getAtomicNo(k) !== 1 || !m.getAllConnAtoms(k)) continue;
    const c = m.getConnAtom(k, 0);
    hs.set(c, [...(hs.get(c) ?? []), k]);
  }
  const diaCH2: number[] = [];
  for (const [c, l] of hs) if (m.getAtomicNo(c) === 6 && l.length === 2 && m.getAllConnAtoms(c) === 4 && ids[l[0]] !== ids[l[1]]) diaCH2.push(c);
  return { stereo, diaCH2: diaCH2.sort((p, q) => p - q) };
}


/**
 * Lone ions with no bonds and no hydrogens (Cl⁻, Br⁻, K⁺ ...) are left out of the conformer
 * search: OpenChemLib's conformer generator throws on a molecule that has one next to a fragment
 * with rotatable bonds (OpenChemLib 9.25.1). Returns the molecule to search and the ions' indices.
 */
export function withoutLoneIons(mol: Molecule): { core: Molecule; ions: number[] } {
  mol.ensureHelperArrays(Molecule.cHelperNeighbours);
  const ions: number[] = [];
  for (let i = 0; i < mol.getAllAtoms(); i++) {
    if (mol.getAtomicNo(i) > 1 && mol.getAllConnAtomsPlusMetalBonds(i) === 0 && mol.getImplicitHydrogens(i) === 0) ions.push(i);
  }
  if (!ions.length || ions.length === mol.getAllAtoms()) return { core: mol, ions: [] };
  const core = mol.getCompactCopy();
  core.deleteAtoms(ions);
  return { core, ions };
}

/**
 * A conformer of the search molecule with the lone ions put back in their places in the atom
 * order (so atom numbers still match the molfile): each sits 3 Å from the oppositely charged atom
 * nearest the molecule's middle (or the outermost atom when there is none), on the side clear of
 * the other atoms.
 */
export function putBackIons(c: Molecule, mol: Molecule, ions: number[]): Molecule {
  if (!ions.length) return c;
  const heavyIn = mol.getAllAtoms(), n = c.getAllAtoms();
  const coreIndex: number[] = [];
  for (let i = 0, k = 0; i < heavyIn; i++) coreIndex.push(ions.includes(i) ? -1 : k++);
  const out = new Molecule(n + ions.length, c.getAllBonds());
  const at: number[] = new Array(n);
  const copyAtom = (k: number) => {
    const a = out.addAtom(c.getAtomicNo(k));
    out.setAtomCharge(a, c.getAtomCharge(k));
    // (and its isotope label, which a QM input asks for)
    out.setAtomMass(a, c.getAtomMass(k));
    out.setAtomRadical(a, c.getAtomRadical(k));
    out.setAtomX(a, c.getAtomX(k)); out.setAtomY(a, c.getAtomY(k)); out.setAtomZ(a, c.getAtomZ(k));
    at[k] = a;
  };
  const coreHeavy = heavyIn - ions.length;
  const mid = [0, 0, 0];
  for (let k = 0; k < n; k++) { mid[0] += c.getAtomX(k) / n; mid[1] += c.getAtomY(k) / n; mid[2] += c.getAtomZ(k) / n; }
  const used = new Set<number>();
  const placed: number[][] = [];
  for (let k = 0; k < n; k++) placed.push([c.getAtomX(k), c.getAtomY(k), c.getAtomZ(k)]);
  for (let i = 0; i < heavyIn; i++) {
    if (coreIndex[i] >= 0) { copyAtom(coreIndex[i]); continue; }
    const q = mol.getAtomCharge(i);
    let best = -1, bestD = Infinity;
    for (let k = 0; k < coreHeavy; k++) {
      if (used.has(k) || !q || Math.sign(c.getAtomCharge(k)) !== -Math.sign(q)) continue;
      const d = Math.hypot(c.getAtomX(k) - mid[0], c.getAtomY(k) - mid[1], c.getAtomZ(k) - mid[2]);
      if (d < bestD) { bestD = d; best = k; }
    }
    if (best < 0) {
      for (let k = 0; k < n; k++) {
        const d = -Math.hypot(c.getAtomX(k) - mid[0], c.getAtomY(k) - mid[1], c.getAtomZ(k) - mid[2]);
        if (!used.has(k) && d < bestD) { bestD = d; best = k; }
      }
    }
    // (more ions than atoms in the rest: an atom already used takes another ion, on its clear side,
    // by the same rule: the oppositely charged atom nearest the middle, else the outermost atom)
    // (every one looked at, not the first found: the nearest the middle wins)
    if (best < 0) {
      let near = -1, nearD = Infinity;
      for (let k = 0; k < coreHeavy; k++) {
        if (!q || Math.sign(c.getAtomCharge(k)) !== -Math.sign(q)) continue;
        const d = Math.hypot(c.getAtomX(k) - mid[0], c.getAtomY(k) - mid[1], c.getAtomZ(k) - mid[2]);
        if (d < nearD) { nearD = d; near = k; }
      }
      if (near >= 0) { best = near; bestD = nearD; }
    }
    if (best < 0) {
      for (let k = 0; k < n; k++) {
        const d = -Math.hypot(c.getAtomX(k) - mid[0], c.getAtomY(k) - mid[1], c.getAtomZ(k) - mid[2]);
        if (d < bestD) { bestD = d; best = k; }
      }
    }
    if (best >= 0) used.add(best);
    // the spot 3 Å from that atom that is farthest from every other atom (a few dozen directions);
    // with no atoms in the rest at all (ions only), 3 Å from the origin, clear of the ions placed
    const p = best >= 0 ? [c.getAtomX(best), c.getAtomY(best), c.getAtomZ(best)] : [0, 0, 0];
    let spot = p, spotD = -1;
    for (let t = 0; t < 64; t++) {
      const y = 1 - (2 * t + 1) / 64, r = Math.sqrt(1 - y * y), phi = t * 2.399963;
      const x = [p[0] + 3 * r * Math.cos(phi), p[1] + 3 * y, p[2] + 3 * r * Math.sin(phi)];
      let dmin = Infinity;
      for (const o of placed) dmin = Math.min(dmin, Math.hypot(x[0] - o[0], x[1] - o[1], x[2] - o[2]));
      if (dmin > spotD) { spotD = dmin; spot = x; }
    }
    placed.push(spot);
    const a = out.addAtom(mol.getAtomicNo(i));
    out.setAtomCharge(a, q);
    out.setAtomMass(a, mol.getAtomMass(i));
    out.setAtomRadical(a, mol.getAtomRadical(i));
    out.setAtomX(a, spot[0]); out.setAtomY(a, spot[1]); out.setAtomZ(a, spot[2]);
  }
  for (let k = coreHeavy; k < n; k++) copyAtom(k);
  for (let b = 0; b < c.getAllBonds(); b++) {
    const nb = out.addBond(at[c.getBondAtom(0, b)], at[c.getBondAtom(1, b)]);
    out.setBondType(nb, c.getBondType(b));
  }
  return out;
}

/** The relaxed molecule each conformer's positions are from, without the lone ions, by those positions. */
type Cores = Map<number[], Molecule>;

/** A shape relaxed with MMFF94s+ (its energy null where the force field has no parameters, as for most metals: the shape stays as built), with its lone ions. */
function relax(g: Molecule, mol: Molecule, ions: number[], cores: Cores, its?: { maxIts: number }): { c: Molecule; conformer: Conformer } {
  let energy: number | null = null;
  try {
    const ff = new ForceFieldMMFF94(g, ForceFieldMMFF94.MMFF94SPLUS);
    if (its) ff.minimise(its); else ff.minimise();
    energy = ff.getTotalEnergy();
  } catch {
    energy = null;
  }
  const c = putBackIons(g, mol, ions), xyz: number[] = [];
  for (let i = 0; i < c.getAllAtoms(); i++) xyz.push(c.getAtomX(i), c.getAtomY(i), c.getAtomZ(i));
  cores.set(xyz, g);
  return { c, conformer: { xyz, energy } };
}

/**
 * Adds the other chair of each six-membered ring that can flip (flipRings) to the conformers found, for each different one of them: the generator gives
 * a ring with one group only the shape with that group equatorial. Those of a molecule with several such rings are flipped again, for
 * each mix of chairs, up to `most` in all. None without an energy to relax them by.
 */
function otherChairs(found: Conformer[], cores: Cores, most: number, different: (all: Conformer[]) => Conformer[], relaxed: (g: Molecule) => Conformer): void {
  const first = cores.get(found[0].xyz), rings = first && found.some((c) => c.energy !== null) ? flipRings(first) : [], done = new Set<Molecule>();
  for (let round = 0, left = most; round < rings.length && left > 0; round++) { // bounded: a round for each ring
    const added: Conformer[] = [];
    for (const { xyz } of different([...found])) {
      const g = cores.get(xyz);
      if (!g || done.has(g)) continue;
      done.add(g);
      for (const r of rings) {
        const other = left > 0 ? flipped(g, r) : null, c = other && relaxed(other);
        if (!c) continue;
        left--;
        if (c.energy !== null) added.push(c);
      }
    }
    if (!added.length) break;
    pushAll(found, added);
  }
}

/**
 * A conformer search: up to `opts.starts` starting conformers (OpenChemLib's adaptive random
 * torsion sets, so it moves on from torsions that clash), each relaxed with MMFF94s+; the ones
 * that come out the same (fitted heavy-atom RMSD under `opts.rmsd` and within 0.1 kcal/mol) kept
 * once, lowest energy first, within `opts.window` of the lowest, with their populations.
 */
export function searchModel(molblock: string, opts: SearchOptions, seed = 1): Model3d | null {
  const mol = drawnMolecule(molblock);
  if (!mol.getAllAtoms()) return null;
  const { core, ions } = withoutLoneIons(mol);
  const next = shapesOf(core, seed, { strategy: ConformerGenerator.STRATEGY_ADAPTIVE_RANDOM, maxTorsionSets: Math.max(1000, opts.starts * 10) });
  if (!next) return null;
  const found: Conformer[] = [], hands = handsOf(mol), cores: Cores = new Map(), its = { maxIts: 6000 };
  let shape: Molecule | null = null, tried = 0, relaxed = false, turned = 0;
  for (; oneMore(hands, found, tried, opts.starts); tried++) {
    const g = next();
    if (!g) break;
    const { c, conformer } = relax(g, mol, ions, cores, its);
    relaxed ||= conformer.energy !== null;
    shape ??= c.getCompactCopy();
    found.push(conformer);
    if (opts.progress && (tried + 1) % 10 === 0) opts.progress(tried + 1, Math.max(opts.starts, tried + 1));
  }
  if (!shape || !found.length) return null;
  const model = { ...describe(shape), ...chiralAxes(mol) };
  otherChairs(found, cores, opts.starts, (all) => distinct(all, model, shape, opts.rmsd, opts.window, cores), (g) => {
    if (opts.progress && ++turned % 10 === 0) opts.progress(tried + turned, tried + turned);
    return relax(g, mol, ions, cores, its).conformer;
  });
  const { shapes, ...hand } = drawnHands(hands, found);
  return { ...model, ...drawnMultiplicity(mol), ...hand, conformers: distinct(shapes, model, shape, opts.rmsd, opts.window), method: relaxed ? 'MMFF94s+' : NOT_RELAXED, starts: tried };
}

/**
 * The conformers found, lowest energy first, each shape once: two within 0.1 kcal/mol whose heavy
 * atoms lie within `rmsd` Å of each other after fitting are the same conformer, and so are copies
 * that differ only by a mirror or by swapping equivalent atoms (counted in its degeneracy). Those
 * more than `window` kcal/mol above the lowest are left out.
 */
function distinct(found: Conformer[], model: Omit<Model3d, 'conformers'>, shape: Molecule, rmsd: number, window: number, how?: Cores | 'refined'): Conformer[] {
  const opts = { rmsd, window }, refined = how === 'refined';
  const heavy = model.atoms.map((a, i) => (a.z === 1 ? -1 : i)).filter((i) => i >= 0);
  shape.ensureHelperArrays(Molecule.cHelperSymmetrySimple);
  found = finiteEnergies(found);
  if (!found.length) return [];
  found.sort((p, q) => (p.energy ?? 0) - (q.energy ?? 0));
  const e0 = found[0].energy;
  const kept: (Conformer & { profile: number[][]; forms: number[][] })[] = [];
  // (a search tells shapes apart molecule by molecule: where a lone ion was put, or a water happened to lie, makes no other shape of the compound)
  const each = heavyByMolecule(model), alikeEach = sameShape(model, each, rmsd), alikeAll = refined ? sameShape(model, [heavy], rmsd) : alikeEach;
  // (all numbered like the lowest, so its symmetry is the others' too)
  const perms = refined ? null : renumberings(model), alike = refined ? null : numberedLike(model, found[0].xyz, perms), ops = refined ? null : symmetryOps(model, found[0].xyz, perms);
  // each different equivalent form counts once (finding the same form again doesn't)
  const addForms = (k: { forms: number[][] }, c: Conformer) => {
    for (const x of c.forms ?? [c.xyz]) if (!k.forms.some((f) => alikeEach(f, x))) k.forms.push(x);
  };
  for (const as of found) {
    if (e0 !== null && as.energy !== null && as.energy - e0 > opts.window) break;
    const c = alike ? { ...as, xyz: alike(as.xyz) } : as, core = how instanceof Map ? how.get(as.xyz) : undefined;
    if (core && how instanceof Map) how.set(c.xyz, core);
    const close = (k: Conformer) => k.energy === null || c.energy === null || Math.abs(k.energy - c.energy) < 0.1;
    // (`refined`: conformers optimized again (by the 3-D engine) that come out as one shape keep the most equivalent
    // forms any of them was found in: each one's degeneracy may already count the others' forms,
    // so they aren't added)
    const same = kept.find((k) => close(k) && alikeAll(k.xyz, c.xyz));
    if (same) { if (refined) { addForms(same, c); same.degeneracy = Math.max(same.degeneracy ?? 1, c.degeneracy ?? 1, same.forms.length); } continue; }
    // the same shape with equivalent atoms swapped, or its mirror image: counted, not listed again
    // (its forms are looked through too: the ranks tell a meso compound's R center from its S one, so its mirror image has another profile)
    const profile = (refined ? [heavy] : each).flatMap((m) => distanceProfile(c.xyz, m, m.map((i) => shape.getSymmetryRank(i))));
    const twin = kept.find((k) => close(k) && (sameProfile(k.profile, profile, opts.rmsd) || (!refined && k.forms.some((f) => alikeEach(f, c.xyz)))));
    if (twin) {
      // (its forms are all worked out already, where they are not too many. One that is none of them has two equal arms of a ring or chain numbered the other way round
      // at a carbon that is no stereocenter, as the search happened to build it: the same shape, not another form. Counted, it would double that conformer's share)
      if (refined || !ops) addForms(twin, c);
      twin.degeneracy = refined ? Math.max(twin.degeneracy ?? 1, c.degeneracy ?? 1, twin.forms.length) : twin.forms.length;
      continue;
    }
    // (all of its forms, though the search happened on only some of them; a very symmetrical molecule's are the ones found)
    const forms = c.forms ?? (ops ? allForms(model, c.xyz, ops) : [c.xyz]);
    kept.push({ ...c, profile, forms: [...forms], ...(forms.length > 1 && !refined ? { degeneracy: forms.length } : {}) });
  }
  return withPopulations(kept.map(({ profile: _p, forms, ...c }) => ({ ...c, ...(forms.length > 1 ? { forms } : {}) })));
}

/**
 * Conformers of a model optimized again (by the 3-D engine), each shape once, by the search's own test (the
 * same shape within its RMSD, a mirror image or equivalent atoms swapped), lowest energy first, with
 * their shares worked out again. The threshold is the search's (DEFAULT_SEARCH.rmsd), as for the
 * conformers the search itself lists: these are its conformers, moved by the new optimization.
 */
export function distinctRefined(model: Model3d, found: Conformer[]): Conformer[] {
  const shape = new Molecule(model.atoms.length, model.bonds.length);
  for (const a of model.atoms) shape.setAtomCharge(shape.addAtom(a.z), a.charge);
  for (const b of model.bonds) {
    shape.addOrChangeBond(b.a, b.b, b.aromatic ? Molecule.cBondTypeDelocalized : b.order === 3 ? Molecule.cBondTypeTriple : b.order === 2 ? Molecule.cBondTypeDouble : Molecule.cBondTypeSingle);
  }
  return distinct(found, model, shape, DEFAULT_SEARCH.rmsd, Infinity, 'refined');
}

/**
 * A conformer's shape without its atom numbering or handedness: the heavy atoms' distances, grouped
 * by the pair of symmetry classes they join and sorted. Two conformers that differ only by swapping
 * equivalent atoms, or by a mirror, have the same profile.
 */
function distanceProfile(xyz: number[], heavy: number[], classes: number[]): number[][] {
  const groups = new Map<string, number[]>();
  for (let i = 0; i < heavy.length; i++) {
    for (let j = i + 1; j < heavy.length; j++) {
      const a = heavy[i], b = heavy[j];
      const d = Math.hypot(xyz[3 * a] - xyz[3 * b], xyz[3 * a + 1] - xyz[3 * b + 1], xyz[3 * a + 2] - xyz[3 * b + 2]);
      const key = classes[i] < classes[j] ? `${classes[i]}-${classes[j]}` : `${classes[j]}-${classes[i]}`;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = []));
      g.push(d);
    }
  }
  return [...groups.keys()].sort().map((k) => groups.get(k)!.sort((x, y) => x - y));
}

/** Whether two profiles are the same shape: the root-mean-square difference of their distances under a fifth of `tol` Å. */
function sameProfile(p: number[][], q: number[][], tol: number): boolean {
  if (p.length !== q.length) return false;
  let sum = 0, n = 0;
  for (let g = 0; g < p.length; g++) {
    if (p[g].length !== q[g].length) return false;
    for (let k = 0; k < p[g].length; k++) { sum += (p[g][k] - q[g][k]) ** 2; n++; }
  }
  return !n || Math.sqrt(sum / n) < tol / 5;
}

/** The atoms and bonds of a conformer (with its hydrogens). */
function describe(shape: Molecule): Omit<Model3d, 'conformers'> {
  shape.ensureHelperArrays(Molecule.cHelperAll);
  const atoms = [];
  for (let i = 0; i < shape.getAllAtoms(); i++) {
    // (an isotope label kept, so a QM input asks for that nuclide's mass: 0 is the natural mixture)
    const mass = shape.getAtomMass(i);
    // (a radical kept too, so a molfile says it: a reader would fill the atom's valence with a hydrogen.
    // OpenChemLib keeps a molfile's 1, 2 or 3 as bits 4 and 5)
    const radical = (shape.getAtomRadical(i) & Molecule.cAtomRadicalState) >> 4;
    atoms.push({ z: shape.getAtomicNo(i), charge: shape.getAtomCharge(i), ...(mass ? { mass } : {}), ...(radical ? { radical } : {}) });
  }
  const bonds = [];
  for (let b = 0; b < shape.getAllBonds(); b++) {
    bonds.push({ a: shape.getBondAtom(0, b), b: shape.getBondAtom(1, b), order: shape.getBondOrder(b), aromatic: shape.isAromaticBond(b) });
  }
  return { atoms, bonds };
}

/**
 * The spin multiplicity a structure is drawn with: 3 for one atom drawn as a triplet (a triplet
 * carbene, M  RAD 3). None otherwise, and the lowest for the electron count is used: how two or more
 * open-shell atoms couple is not in a drawing.
 */
function drawnMultiplicity(mol: Molecule): { multiplicity?: number } {
  let triplets = 0, others = 0;
  for (let i = 0; i < mol.getAllAtoms(); i++) {
    const r = mol.getAtomRadical(i);
    if (r === Molecule.cAtomRadicalStateT) triplets++; else if (r === Molecule.cAtomRadicalStateD) others++;
  }
  return triplets === 1 && !others ? { multiplicity: 3 } : {};
}

/**
 * Conformers of a molecule, each relaxed with MMFF94s+, duplicates (same shape) dropped. `first` is told of the first
 * shape with the hand drawn as soon as there is one, to show while the rest are built (it is not always the lowest).
 */
export function buildModel(molblock: string, count: number, seed: number, first?: (m: Model3d) => void): Model3d | null {
  const mol = drawnMolecule(molblock);
  if (!mol.getAllAtoms()) return null;
  const { core, ions } = withoutLoneIons(mol);
  const next = shapesOf(core, seed);
  if (!next) return null;
  const conformers: Conformer[] = [], hands = handsOf(mol), cores: Cores = new Map();
  let shape: Molecule | null = null, relaxed = false;
  for (let k = 0; oneMore(hands, conformers, k, count); k++) {
    const g = next();
    if (!g) break;
    const { c, conformer } = relax(g, mol, ions, cores);
    relaxed ||= conformer.energy !== null;
    shape ??= c;
    conformers.push(conformer);
    if (first) {
      const early = drawnHands(hands, [conformer]);
      if (!early.otherHand) { first({ ...describe(c), conformers: early.shapes, method: relaxed ? 'MMFF94s+' : NOT_RELAXED }); first = undefined; }
    }
  }
  if (!shape || !conformers.length) return null;
  // minimising often brings two starting points to the same shape: each is listed once
  const model = { ...describe(shape), ...chiralAxes(mol) };
  let flags: { stereo: number[]; diaCH2: number[] } | Record<string, never> = {};
  try { flags = ch2Flags(mol); } catch { /* the NMR CH2 split is left out */ }
  otherChairs(conformers, cores, count, (all) => distinct(all, model, shape, DEFAULT_SEARCH.rmsd, Infinity, cores), (g) => relax(g, mol, ions, cores).conformer);
  const { shapes, ...hand } = drawnHands(hands, conformers);
  return { ...model, ...flags, ...drawnMultiplicity(mol), ...hand, conformers: distinct(shapes, model, shape, DEFAULT_SEARCH.rmsd, Infinity), method: relaxed ? 'MMFF94s+' : NOT_RELAXED };
}
