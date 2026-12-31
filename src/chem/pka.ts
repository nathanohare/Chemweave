// Estimated pKa values: which atoms of a molecule give up or take a proton in water, and how
// readily. The method is Perrin, Dempsey and Serjeant's ("pKa Prediction for Organic Acids and
// Bases", Chapman & Hall 1981): each ionising group has a parent value, moved by its neighbours
// through Hammett σ (aromatic rings: Hansch, Leo and Taft, Chem. Rev. 1991, 91, 165) or Taft σ*
// (chains) with the group's own ρ. Aliphatic amines use per-position increments for groups one
// and two carbons away (as tabulated by Morgenthaler et al., ChemMedChem 2007, 2, 1100). Typical
// errors are 0.5 to 1 unit; groups the rules don't cover get no value rather than a guess.
//
// Each site's value is for that group alone, with the rest of the molecule in its usual state at
// that pH (an amine next to an acid counts as NH3+, as in a zwitterion); later protons of a
// polyprotic molecule are not worked out.

/** One acidic proton or basic atom. For a base the value is the pKa of its conjugate acid (pKaH). */
export interface PkaSite {
  /** The atom (RDKit's numbering) that loses the proton or takes it. */
  atom: number;
  kind: 'acid' | 'base';
  pka: number;
  /** What the group is, in plain words. */
  group: string;
}

interface JsonMol {
  atoms: { z?: number; impHs?: number; chg?: number }[];
  bonds: { bo?: number; atoms: [number, number] }[];
  extensions?: { name: string; aromaticAtoms?: number[]; atomRings?: number[][] }[];
}

import { HAMMETT } from '../kb/hammett';

/** Hammett constants [σm, σp, σp⁻] (σp⁻ for a para group that takes a ring's lone pair). */
export const SIGMA: Record<string, [number, number, number]> = {
  Me: [-0.07, -0.17, -0.17], tBu: [-0.1, -0.2, -0.2], alkyl: [-0.07, -0.15, -0.15], aryl: [0.06, -0.01, 0.02], vinyl: [0.06, -0.04, 0.0],
  alkynyl: [0.21, 0.23, 0.53], CF3: [0.43, 0.54, 0.65], CCl3: [0.4, 0.46, 0.5],
  F: [0.34, 0.06, -0.03], Cl: [0.37, 0.23, 0.19], Br: [0.39, 0.23, 0.25], I: [0.35, 0.18, 0.27],
  OH: [0.12, -0.37, -0.37], OR: [0.12, -0.27, -0.26], OAr: [0.25, -0.03, -0.03], OCOR: [0.39, 0.31, 0.31],
  NH2: [-0.16, -0.66, -0.66], NHR: [-0.21, -0.7, -0.7], NR2: [-0.16, -0.83, -0.83], NHCOR: [0.21, 0.0, 0.0],
  NHSO2R: [0.2, 0.03, 0.03], NO2: [0.71, 0.78, 1.27], CN: [0.56, 0.66, 1.0], CHO: [0.35, 0.42, 1.03],
  COR: [0.38, 0.5, 0.84], CO2R: [0.37, 0.45, 0.75], CO2H: [0.37, 0.45, 0.77], CONR2: [0.28, 0.36, 0.61],
  SO2R: [0.6, 0.72, 1.13], SO2NR2: [0.53, 0.6, 0.94], SO3H: [0.3, 0.35, 0.5], SOR: [0.52, 0.49, 0.73],
  SR: [0.15, 0.0, 0.06], SH: [0.25, 0.15, 0.15], B: [-0.01, 0.12, 0.12], Si: [-0.04, -0.07, -0.07], P: [0.42, 0.5, 0.5],
  // a ring nitrogen in the ring itself (an aza group)
  aza: [0.65, 0.93, 0.93],
};

/**
 * Nitrogen groups with a double or triple bond, by their row in Table I of the Chem. Rev. 1991
 * survey (src/kb/hammett-data.ts): σm and σp from Table I, σp⁻ from Table V where it has one,
 * else σp. Another N with a multiple bond (an alkylazo or a ketimine N, say) has no row, and a
 * ring carrying one gets no Hammett estimate.
 */
const UNSAT_N_ROWS: Record<string, number> = { N3: 37, NO: 31, NCO: 89, NCS: 92, NC: 85, N2: 34, NNAr: 419, NCHAr: 451 };
for (const [k, row] of Object.entries(UNSAT_N_ROWS)) {
  const h = HAMMETT.find((x) => x.row === row);
  if (h && h.sm !== null && h.sp !== null) SIGMA[k] = [h.sm, h.sp, h.spMinus ?? h.sp];
}
// a quaternary ammonium group, N(CH3)3⁺, Table I no. 300 (σm 0.88, σp 0.82; Hansch, Leo and Taft, "A survey of Hammett substituent constants and resonance and field parameters", Chem. Rev. 1991, 91, 165).
// (An ammonium with an H, NH3⁺, is not looked up: it is drawn as the neutral parent amine first, below, as the estimate is for that.)
{
  const h = HAMMETT.find((x) => x.row === 300);
  if (h && h.sm !== null && h.sp !== null) SIGMA.NMe3 = [h.sm, h.sp, h.spMinus ?? h.sp];
}
const UNSAT_N = new Set(['unsatN', ...Object.keys(UNSAT_N_ROWS)]);

/** Taft σ* of a group X as felt through one CH2 (σ*(CH2X) = 0.4·g). */
export const G: Record<string, number> = {
  F: 2.75, Cl: 2.63, Br: 2.5, I: 2.13, OH: 1.39, OR: 1.3, OAr: 1.6, OCOR: 1.7, NH2: 0.62, NHR: 0.62, NR2: 0.62,
  NH3: 4.0, NMe3: 4.0, NHCOR: 1.4, NHSO2R: 1.6, NO2: 4.0, CN: 3.3, CHO: 2.15, COR: 1.65, CO2R: 2.0, CO2H: 2.08, CONR2: 1.68,
  SO2R: 3.3, SO2NR2: 3.0, SO3H: 3.5, SOR: 2.9, SR: 1.3, SH: 1.3, aryl: 0.6, vinyl: 0.4, alkynyl: 1.74,
  B: 0, Si: -0.3, P: 2.0, aza: 0,
};

/** Change in an amine's pKaH from a group on the carbon next to N (2) or the one beyond (3). */
export const AMINE_INC: Record<string, [number, number]> = {
  F: [-4.0, -1.7], Cl: [-4.0, -1.5], Br: [-4.0, -1.5], I: [-3.5, -1.3], OH: [-2.0, -1.1], OR: [-2.0, -1.2],
  OAr: [-2.3, -1.5], OCOR: [-2.5, -1.6], NH2: [-1.5, -0.9], NHR: [-1.5, -0.9], NR2: [-1.5, -0.9],
  NHCOR: [-2.0, -1.0], NHSO2R: [-2.2, -1.1], NO2: [-6.0, -2.8], CN: [-5.3, -2.9], CHO: [-2.9, -1.6],
  COR: [-2.9, -1.6], CO2R: [-2.9, -1.6], CO2H: [-1.0, -0.3], CONR2: [-2.6, -1.3], SO2R: [-3.5, -1.8],
  SO2NR2: [-3.3, -1.7], SO3H: [-2.0, -0.6], SOR: [-3.0, -1.6], SR: [-1.5, -1.0], SH: [-1.5, -1.0],
  aryl: [-1.3, -0.7], vinyl: [-1.1, -0.5], alkynyl: [-2.5, -1.0], B: [0, 0], Si: [0.2, 0.1], P: [-2.5, -1.2], aza: [0, 0],
};

const r1 = (x: number) => Math.round(x * 10) / 10;

/** A compound whose measured value stands for a class of weak carbon acids: its name, SMILES, the atom
 *  (RDKit's index in that SMILES) whose hydrogen comes off, the value, its solvent and its paper. */
export interface PkaParent { name: string; smiles: string; atom: number; value: number; /** Its paper gives it as approximate. */ approx?: boolean; solvent: 'water' | 'DMSO'; reference: string }

/** A C–H whose class is known but whose own value is not: weaker acids (most above 16 in water)
 *  that the rules above give no number for. `value` is the class parent's measured value, good
 *  for putting sites in order and not for showing as this molecule's pKa. */
export interface WeakCHSite { atom: number; value: number; solvent: 'water' | 'DMSO'; cls: string; parent: PkaParent; features: string[]; bond: 'C–H' | 'N–H' }

/** What `estimatePka` can also report when asked: the weak C–H sites, and every atom that could
 *  give up or take a proton (O, S, Se or N with a hydrogen; an amine or a pyridine-type N), so a
 *  caller can tell which of them got no estimate. */
export interface PkaExtras { weakCH: WeakCHSite[]; candidates: number[] }

// The class parents and their papers, as the Knowledge Base's Key pKa Values give them
// (src/kb/pka-key.json), except the amide C–H, from Bell, The Proton in Chemistry (the pKa
// Values table, src/kb/pka-water.json); tests/pka-detailed.test.ts checks every one against src/kb/pka-key.json. Water
// where the table has a water value, otherwise DMSO, never converted from one to the other.
/** A C–H that is activated by something no class covers: reported as left out. */
const UNCLASSIFIED = { cls: '', features: [] as string[] };

export const CH_PARENTS: Record<string, PkaParent> = {
  aldehyde: { name: 'Acetaldehyde', smiles: 'CC=O', atom: 0, value: 16.7, solvent: 'water', reference: 'Chiang et al., J. Am. Chem. Soc. 1987, 109, 4000' },
  ketone: { name: 'Acetone', smiles: 'CC(C)=O', atom: 0, value: 19.16, solvent: 'water', reference: 'Chiang, Kresge, Tang and Wirz, J. Am. Chem. Soc. 1984, 106, 460' },
  ester: { name: 'Ethyl acetate', smiles: 'CCOC(C)=O', atom: 4, value: 25.6, solvent: 'water', reference: 'Amyes and Richard, J. Am. Chem. Soc. 1996, 118, 3129' },
  amide: { name: 'Acetamide', smiles: 'CC(N)=O', atom: 0, value: 25, approx: true, solvent: 'water', reference: 'Bell, The Proton in Chemistry, Cornell University Press' },
  nitrile: { name: 'Acetonitrile', smiles: 'CC#N', atom: 0, value: 28.9, solvent: 'water', reference: 'Richard, Williams and Gao, J. Am. Chem. Soc. 1999, 121, 715' },
  'benzylic nitrile': { name: 'Phenylacetonitrile', smiles: 'N#CCc1ccccc1', atom: 2, value: 21.9, solvent: 'DMSO', reference: 'Bordwell et al., J. Org. Chem. 1977, 42, 321' },
  sulfone: { name: 'Dimethyl sulfone', smiles: 'CS(C)(=O)=O', atom: 0, value: 31.1, solvent: 'DMSO', reference: 'Bordwell, Acc. Chem. Res. 1988, 21, 456' },
  'aryl sulfone': { name: 'Methyl phenyl sulfone', smiles: 'CS(=O)(=O)c1ccccc1', atom: 0, value: 29.0, solvent: 'DMSO', reference: 'Matthews et al., J. Am. Chem. Soc. 1975, 97, 7006' },
  sulfoxide: { name: 'Dimethyl sulfoxide', smiles: 'CS(C)=O', atom: 0, value: 35.1, solvent: 'DMSO', reference: 'Matthews et al., J. Am. Chem. Soc. 1975, 97, 7006' },
  cyclopentadiene: { name: 'Cyclopentadiene', smiles: 'C1=CCC=C1', atom: 2, value: 18.0, solvent: 'DMSO', reference: 'Bordwell et al., J. Org. Chem. 1981, 46, 632' },
  indene: { name: 'Indene', smiles: 'C1=Cc2ccccc2C1', atom: 8, value: 20.1, solvent: 'DMSO', reference: 'Bordwell and Drucker, J. Org. Chem. 1980, 45, 3325' },
  fluorene: { name: 'Fluorene', smiles: 'c1ccc2c(c1)Cc1ccccc1-2', atom: 6, value: 22.6, solvent: 'DMSO', reference: 'Matthews et al., J. Am. Chem. Soc. 1975, 97, 7006' },
  'terminal alkyne': { name: 'Phenylacetylene', smiles: 'C#Cc1ccccc1', atom: 0, value: 28.8, solvent: 'DMSO', reference: 'Matthews et al., J. Am. Chem. Soc. 1975, 97, 7006' },
  'one aryl': { name: 'Toluene', smiles: 'Cc1ccccc1', atom: 0, value: 43, approx: true, solvent: 'DMSO', reference: 'Bordwell et al., J. Org. Chem. 1977, 42, 1817' },
  'two aryls': { name: 'Diphenylmethane', smiles: 'c1ccc(Cc2ccccc2)cc1', atom: 4, value: 32.3, solvent: 'DMSO', reference: 'Bordwell et al., J. Am. Chem. Soc. 1975, 97, 442' },
  'three aryls': { name: 'Triphenylmethane', smiles: 'c1ccc(C(c2ccccc2)c2ccccc2)cc1', atom: 4, value: 30.6, solvent: 'DMSO', reference: 'Matthews et al., J. Am. Chem. Soc. 1975, 97, 7006' },
  allylic: { name: 'Propene', smiles: 'C=CC', atom: 2, value: 44, approx: true, solvent: 'DMSO', reference: 'Bordwell, Acc. Chem. Res. 1988, 21, 456' },
  'aryl dithiane': { name: '2-Phenyl-1,3-dithiane', smiles: 'c1ccc(C2SCCCS2)cc1', atom: 4, value: 30.7, solvent: 'DMSO', reference: 'Bordwell et al., J. Org. Chem. 1977, 42, 326' },
  dithiane: { name: '1,3-Dithiane', smiles: 'C1CSCSC1', atom: 3, value: 39, approx: true, solvent: 'DMSO', reference: 'Bordwell et al., J. Am. Chem. Soc. 1986, 108, 7310' },
  'phosphonium ylide': { name: 'Methyltriphenylphosphonium', smiles: 'C[P+](c1ccccc1)(c1ccccc1)c1ccccc1', atom: 0, value: 22.4, solvent: 'DMSO', reference: 'Zhang and Bordwell, J. Am. Chem. Soc. 1994, 116, 968' },
  'benzylic phosphonium ylide': { name: 'Benzyltriphenylphosphonium', smiles: 'c1ccc(C[P+](c2ccccc2)(c2ccccc2)c2ccccc2)cc1', atom: 4, value: 17.4, solvent: 'DMSO', reference: 'Zhang and Bordwell, J. Am. Chem. Soc. 1994, 116, 968' },
  'acyl phosphonium ylide': { name: 'Phenacyltriphenylphosphonium', smiles: 'O=C(C[P+](c1ccccc1)(c1ccccc1)c1ccccc1)c1ccccc1', atom: 2, value: 6.0, solvent: 'DMSO', reference: 'Zhang and Bordwell, J. Am. Chem. Soc. 1994, 116, 968' },
  'ester phosphonium ylide': { name: '(Ethoxycarbonylmethyl)triphenylphosphonium', smiles: 'CCOC(=O)C[P+](c1ccccc1)(c1ccccc1)c1ccccc1', atom: 5, value: 8.5, solvent: 'DMSO', reference: 'Zhang and Bordwell, J. Am. Chem. Soc. 1994, 116, 968' },
  // weak N–H acids (amides, amines, pyrroles), all in DMSO
  'amide N–H': { name: 'Acetamide', smiles: 'CC(N)=O', atom: 2, value: 25.5, solvent: 'DMSO', reference: 'Bordwell et al., J. Org. Chem. 1978, 43, 3095' },
  'N-alkyl amide N–H': { name: 'N-Methylacetamide', smiles: 'CNC(C)=O', atom: 1, value: 25.9, solvent: 'DMSO', reference: 'Bordwell et al., J. Org. Chem. 1990, 55, 3337' },
  'anilide N–H': { name: 'Acetanilide', smiles: 'CC(=O)Nc1ccccc1', atom: 3, value: 21.5, solvent: 'DMSO', reference: 'Bordwell and Ji, J. Am. Chem. Soc. 1991, 113, 8398' },
  'aryl amide N–H': { name: 'Benzamide', smiles: 'NC(=O)c1ccccc1', atom: 0, value: 23.3, solvent: 'DMSO', reference: 'Bordwell and Ji, J. Am. Chem. Soc. 1991, 113, 8398' },
  'carbamate N–H': { name: 'Ethyl carbamate', smiles: 'CCOC(N)=O', atom: 4, value: 24.2, solvent: 'DMSO', reference: 'Bordwell and Fried, J. Org. Chem. 1991, 56, 4218' },
  'urea N–H': { name: 'Urea', smiles: 'NC(N)=O', atom: 0, value: 26.9, solvent: 'DMSO', reference: 'Bordwell and Ji, J. Am. Chem. Soc. 1991, 113, 8398' },
  'aryl amine N–H': { name: 'Aniline (N–H)', smiles: 'Nc1ccccc1', atom: 0, value: 30.6, solvent: 'DMSO', reference: 'Bordwell et al., J. Org. Chem. 1977, 42, 1817' },
  'diaryl amine N–H': { name: 'Diphenylamine', smiles: 'c1ccc(Nc2ccccc2)cc1', atom: 4, value: 25, solvent: 'DMSO', reference: 'Bordwell et al., J. Org. Chem. 1980, 45, 3305' },
  'amine N–H': { name: 'Ammonia (N–H)', smiles: 'N', atom: 0, value: 41, approx: true, solvent: 'DMSO', reference: 'Bordwell et al., J. Org. Chem. 1981, 46, 632' },
  'pyrrole N–H': { name: 'Pyrrole', smiles: 'c1cc[nH]c1', atom: 3, value: 23, solvent: 'DMSO', reference: 'Bordwell et al., J. Org. Chem. 1981, 46, 632' },
  thiazolium: { name: '3,4-Dimethylthiazolium (C2–H)', smiles: 'Cc1csc[n+]1C', atom: 4, value: 16.5, solvent: 'DMSO', reference: 'Bordwell and Satish, J. Am. Chem. Soc. 1991, 113, 985' },
  imidazolium: { name: '1,3-Dimethylimidazolium (C2–H)', smiles: 'Cn1cc[n+](C)c1', atom: 6, value: 23.0, solvent: 'water', reference: 'Amyes et al., J. Am. Chem. Soc. 2004, 126, 4366' },
};

/** Give a drawn anion its proton back and take an ammonium's extra one off, in place (a nitro group or N-oxide keeps its charges). */
export function neutralParent(z: readonly number[], hs: number[], chg: number[], next: (a: number) => readonly number[]): void {
  for (let a = 0; a < z.length; a++) {
    if (chg[a] === -1 && (z[a] === 8 || z[a] === 16 || z[a] === 7) && !next(a).some((b) => chg[b] > 0)) { chg[a] = 0; hs[a]++; }
    else if (chg[a] === 1 && z[a] === 7 && hs[a] > 0 && !next(a).some((b) => chg[b] < 0)) { chg[a] = 0; hs[a]--; }
  }
}

/** Estimated pKa values of a molecule given as RDKit JSON: acids first (most acidic first), then bases. */
export function estimatePka(json: string, extras?: PkaExtras): PkaSite[] {
  const j = JSON.parse(json);
  const defs = j.defaults ?? {};
  const mol: JsonMol = j.molecules[0];
  const n = mol.atoms.length;
  const z = mol.atoms.map((a) => a.z ?? defs.atom?.z ?? 6);
  const hs = mol.atoms.map((a) => a.impHs ?? defs.atom?.impHs ?? 0);
  const chg = mol.atoms.map((a) => a.chg ?? defs.atom?.chg ?? 0);
  const ext = mol.extensions?.find((e) => e.name === 'rdkitRepresentation');
  const arom = new Set(ext?.aromaticAtoms ?? []);
  const rings = (ext?.atomRings ?? []).map((r) => r.slice());
  const nb: [number, number][][] = Array.from({ length: n }, () => []);
  for (const b of mol.bonds) {
    const [p, q] = b.atoms;
    const bo = b.bo ?? defs.bond?.bo ?? 1;
    if (z[p] === 1 && z[q] !== 1) { hs[q]++; continue; }
    if (z[q] === 1 && z[p] !== 1) { hs[p]++; continue; }
    nb[p].push([q, bo]);
    nb[q].push([p, bo]);
  }
  // the neutral parent: a drawn anion gets its proton back, an ammonium loses its extra one
  // (a nitro group or N-oxide keeps its charges)
  neutralParent(z, hs, chg, (a) => nb[a].map(([b]) => b));

  const heavy = (a: number) => nb[a].map(([b]) => b);
  const deg = (a: number) => nb[a].length;
  const ringsOf = (a: number) => rings.filter((r) => r.includes(a));
  const sameRing = (a: number, b: number) => rings.some((r) => r.includes(a) && r.includes(b));
  /** A terminal =O (or =S) on atom a. */
  const oxo = (a: number, el = 8) => nb[a].filter(([b, bo]) => bo === 2 && z[b] === el && deg(b) === 1).map(([b]) => b);
  const isCarbonyl = (c: number) => z[c] === 6 && !arom.has(c) && oxo(c).length === 1;
  const isSulfonyl = (s: number) => z[s] === 16 && oxo(s).length === 2;
  /** S=O, or drawn S⁺–O⁻. */
  const isSulfinyl = (s: number) => z[s] === 16 && (oxo(s).length === 1 || (chg[s] > 0 && !oxo(s).length && nb[s].some(([b]) => z[b] === 8 && chg[b] < 0)));
  /** A nitro or nitroso N (N=O, either form of NO2), not an N with an O single-bonded to it (R-O-N). */
  const nitroOrNitroso = (b: number) => z[b] === 7 && oxo(b).length > 0;
  const sp3C = (c: number) => z[c] === 6 && !arom.has(c) && nb[c].every(([, bo]) => bo === 1);
  const aromNs = (r: number[]) => r.filter((a) => z[a] === 7 && arom.has(a)).length;

  /** An N with a double or triple bond (attached to `from`): its Table I group, else 'unsatN'. */
  const unsatN = (x: number, from: number): string => {
    const m = nb[x].filter(([b, bo]) => b !== from && bo >= 2);
    if (m.length !== 1 || deg(x) !== 2) return 'unsatN';
    const [y, bo] = m[0];
    const rest = heavy(y).filter((b) => b !== x);
    if (bo === 3) return deg(y) === 1 ? (z[y] === 6 ? 'NC' : z[y] === 7 ? 'N2' : 'unsatN') : 'unsatN';
    if (z[y] === 8 && deg(y) === 1) return 'NO';
    if (z[y] === 7) {
      if (rest.length === 1 && z[rest[0]] === 7 && deg(rest[0]) === 1 && nb[y].some(([b, o]) => b === rest[0] && o === 2)) return 'N3';
      if (rest.length === 1 && z[rest[0]] === 6 && arom.has(rest[0]) && nb[y].every(([, o]) => o <= 2)) return 'NNAr';
      return 'unsatN';
    }
    if (z[y] === 6) {
      if (rest.length === 1 && deg(rest[0]) === 1 && nb[y].some(([b, o]) => b === rest[0] && o === 2)) return z[rest[0]] === 8 ? 'NCO' : z[rest[0]] === 16 ? 'NCS' : 'unsatN';
      if (rest.length === 1 && hs[y] === 1 && z[rest[0]] === 6 && arom.has(rest[0])) return 'NCHAr';
    }
    return 'unsatN';
  };

  /** What kind of group x is, seen from the atom `from` it is attached to. */
  const key = (x: number, from: number): string => {
    const others = heavy(x).filter((b) => b !== from);
    switch (z[x]) {
      case 9: return 'F';
      case 17: return 'Cl';
      case 35: return 'Br';
      case 53: return 'I';
      case 5: return 'B';
      case 14: return 'Si';
      case 15: return 'P';
      case 8:
        if (hs[x]) return 'OH';
        // an exocyclic =O on an aromatic ring carbon (a pyridone's C=O) is no ether O: as a
        // vinylogous amide it takes the amide's constants (CONH2, Table I of the Chem. Rev. 1991
        // survey), not a ketone's; with a ring O and no ring N on that carbon (a 2-pyrone or a
        // coumarin) it is a lactone's C=O, so an ester's (CO2Me)
        if (others.length === 0 && arom.has(from) && nb[x].some(([b, bo]) => b === from && bo === 2)) {
          const ring = heavy(from).filter((b) => b !== x && arom.has(b));
          return ring.some((b) => z[b] === 8) && !ring.some((b) => z[b] === 7) ? 'CO2R' : 'CONR2';
        }
        if (others.some(isCarbonyl)) return 'OCOR';
        if (others.some((b) => arom.has(b))) return 'OAr';
        return 'OR';
      case 7: {
        if (arom.has(x)) return 'aryl';
        // (a nitro group: two terminal O, one of them double-bonded or charged, as the Joback check reads it; N(OH)OH, with an H on each O, is no nitro group)
        const tO = others.filter((b) => z[b] === 8 && deg(b) === 1);
        if (oxo(x).length === 2 || (tO.length === 2 && tO.every((b) => hs[b] === 0) && tO.some((b) => chg[b] !== 0 || nb[x].some(([n, bo]) => n === b && bo === 2)))) return 'NO2';
        // (N,N-dihydroxy, N(OH)2, has no row in Table I: no Hammett constant, and not an amine's)
        if (tO.length === 2 && tO.every((b) => hs[b] > 0) && chg[x] === 0) return 'NOH2';
        if (nb[x].some(([b, bo]) => b === from && bo === 3)) return 'CN';
        // an N with a double or triple bond (azide, azo, isocyanate, imine N, nitroso, isocyanide,
        // diazonium) is no amino group: its own Table I constants (UNSAT_N_ROWS), or none
        if (nb[x].some(([, bo]) => bo >= 2)) return unsatN(x, from);
        // an azide drawn [N-][N+]#N: the N+ beyond has a triple bond to a terminal N
        if (others.length === 1 && z[others[0]] === 7 && chg[others[0]] > 0 && nb[others[0]].some(([b, bo]) => bo === 3 && z[b] === 7 && deg(b) === 1)) return 'N3';
        if (others.some(isCarbonyl)) return 'NHCOR';
        if (others.some(isSulfonyl)) return 'NHSO2R';
        // (a quaternary ammonium, with no H and three carbons besides the ring, has its own Table I row; any other charged N keeps the ammonium's old reading, which has no σ)
        if (chg[x] > 0 && hs[x] === 0 && others.length === 3 && others.every((b) => z[b] === 6)) return 'NMe3';
        if (chg[x] > 0) return 'NH3';
        return hs[x] >= 2 ? 'NH2' : hs[x] === 1 ? 'NHR' : 'NR2';
      }
      case 16: {
        const o = oxo(x).length;
        if (o === 2) return others.some((b) => z[b] === 8 && hs[b]) ? 'SO3H' : others.some((b) => z[b] === 7) ? 'SO2NR2' : 'SO2R';
        if (o === 1) return 'SOR';
        return hs[x] ? 'SH' : 'SR';
      }
      case 6: {
        if (arom.has(x)) return 'aryl';
        if (nb[x].some(([b, bo]) => bo === 3 && z[b] === 7)) return 'CN';
        if (nb[x].some(([, bo]) => bo === 3)) return 'alkynyl';
        if (isCarbonyl(x)) {
          if (others.some((b) => z[b] === 8 && hs[b] && deg(b) === 1)) return 'CO2H';
          if (others.some((b) => z[b] === 8 && deg(b) === 2)) return 'CO2R';
          if (others.some((b) => z[b] === 7)) return 'CONR2';
          return hs[x] ? 'CHO' : 'COR';
        }
        if (nb[x].some(([, bo]) => bo === 2)) return 'vinyl';
        const hal = others.filter((b) => z[b] === 9).length, cl = others.filter((b) => z[b] === 17).length;
        if (hal === 3) return 'CF3';
        if (cl === 3) return 'CCl3';
        return hs[x] === 3 ? 'Me' : 'alkyl';
      }
    }
    return 'alkyl';
  };

  /** Taft σ* of the group that starts at atom a (attached to `from`); H is 0.49. `path`: the atoms
   *  already walked, from the ionising group on, which a ring (cyclopropyl) leads back to and
   *  which are not counted again. */
  const sigmaStar = (a: number, from: number, depth = 0, path: number[] = [from]): number => {
    if (z[a] === 6 && sp3C(a)) {
      const parts: number[] = [];
      const here = [...path, a];
      for (const b of heavy(a)) {
        if (b === from || path.includes(b)) continue;
        if (depth < 3 && sp3C(b)) parts.push(0.4 * sigmaStar(b, a, depth + 1, here) - 0.1);
        else parts.push(0.4 * g(b, a, depth === 0));
      }
      if (parts.some(Number.isNaN)) return NaN;
      // several pulling groups on one carbon add up less than fully (CHCl2, CCl3)
      const pos = parts.filter((p) => p > 0).sort((p, q) => q - p);
      return pos.reduce((s, p, k) => s + p * 0.85 ** k, 0) + parts.filter((p) => p <= 0).reduce((s, p) => s + p, 0);
    }
    return g(a, from, depth === 0);
  };
  /** g of a group, an amine nitrogen counted as protonated (as it is near an acid in water).
   *  `near`: the group is on the first carbon from the site. */
  const g = (a: number, from: number, near = false): number => {
    if (z[a] === 6 && arom.has(a)) return G.aryl + 0.3 * Math.max(0, ...ringsOf(a).map(aromNs));
    let k = key(a, from);
    if ((k === 'NH2' || k === 'NHR' || k === 'NR2') && amineN(a)) k = 'NH3';
    // no Taft value here for an N with a multiple bond (azide, isocyanide, diazonium …): on the
    // first carbon from the site its pull is too large to leave out, so no estimate; further
    // out, where each carbon passes on only 0.4 of it, it is left out (counted as 0)
    return UNSAT_N.has(k) ? (near ? NaN : 0) : G[k] ?? 0;
  };

  /** An sp3 amine nitrogen: not aromatic, not on a ring carbon, carbonyl, sulfonyl, C=N, N or O. */
  const amineN = (a: number) =>
    z[a] === 7 && !arom.has(a) && chg[a] === 0 && deg(a) + hs[a] === 3 && nb[a].every(([b, bo]) => bo === 1 && z[b] === 6 && !arom.has(b) && !isCarbonyl(b) && !nb[b].some(([c, bo2]) => bo2 >= 2 && c !== a));

  // ---------------------------------------------------------------- Hammett sums on a ring

  /**
   * Σσ for the substituents of the six-membered aromatic ring that atom r (the ring atom bearing
   * the site, or the ring N itself) belongs to. `minus`: para acceptors use σp⁻. `skip` is the site.
   */
  const hammett = (r: number, skip: number, opts: { minus?: boolean; ortho: 'max' | 'twice-meta' }): { sum: number; ortho: number } | null => {
    const ring = ringsOf(r).find((rg) => rg.length === 6 && rg.every((a) => arom.has(a)));
    if (!ring) return null;
    // distance round the ring from r
    const dist = new Map<number, number>([[r, 0]]);
    const queue = [r];
    while (queue.length) {
      const a = queue.shift()!;
      for (const b of heavy(a)) if (ring.includes(b) && !dist.has(b)) { dist.set(b, dist.get(a)! + 1); queue.push(b); }
    }
    let sum = 0, ortho = 0;
    const atN = z[r] === 7;
    const sigma = (s: [number, number, number], d: number) => {
      if (d === 2) return s[0];
      const p = opts.minus ? s[2] : s[1];
      if (d === 3) return p;
      return opts.ortho === 'twice-meta' ? 2 * s[0] : Math.max(p, s[0]);
    };
    for (const c of ring) {
      const d = dist.get(c)!;
      if (d === 0) continue;
      // (a pyrrole-type ring N, the NH or N-R of a 2- or 4-pyridone, is no pyridine-type aza N)
      if (z[c] === 7 && !(chg[c] === 0 && (hs[c] > 0 || deg(c) === 3))) sum += d === 1 && z[r] === 7 ? 0.5 : sigma(SIGMA.aza, d);
      for (const x of heavy(c)) {
        if (ring.includes(x) || x === skip) continue;
        // at a ring N (quinoline, isoquinoline, acridine), a ring fused on (naphthalene type: x in
        // another ring with c and with the other fusion atom of this ring) counts once, from the
        // fusion atom farther from the N, and still as a group beside the N when the nearer one is
        // ortho. Counting it from both fusion atoms put quinoline (measured 4.90) at 4.2 and
        // acridine (5.45) at 3.1 (values: tests/nmr-lows-829.test.ts); for a naphthol counting it
        // once moved the estimate away from the measured value, so other sites keep the older rule
        if (!atN && arom.has(x) && sameRing(x, c) && heavy(x).some((y) => y !== c && ring.includes(y))) continue;
        if (atN && arom.has(x)) {
          const twin = rings.find((rg) => rg !== ring && rg.includes(x) && rg.includes(c) && rg.some((y) => y !== c && ring.includes(y)))?.find((y) => y !== c && ring.includes(y));
          // (in a six-membered ring two bonded atoms are never the same distance from the N)
          if (twin !== undefined && dist.get(twin)! > d) { if (d === 1) ortho++; continue; }
        }
        const k = key(x, c);
        sum += k === 'unsatN' ? NaN : sigma(SIGMA[k] ?? [0, 0, 0], d);
        if (d === 1) ortho++;
      }
    }
    return { sum, ortho };
  };

  const sites: PkaSite[] = [];
  const add = (atom: number, kind: 'acid' | 'base', pka: number, group: string) => {
    // (NaN: a group the rules have no constant for, so no estimate)
    if (!Number.isFinite(pka)) return;
    // (a drawn oxonium, R–OH₂⁺, is a strong acid the rules have no value for: not its alcohol's)
    if (kind === 'acid' && z[atom] === 8 && chg[atom] > 0) return;
    // (an alcohol up to 17: a diol's far OH is still a site, near ethanol's 15.9)
    if (kind === 'acid' ? pka <= (group === 'alcohol OH' ? 17 : 16) : pka >= -2) sites.push({ atom, kind, pka: r1(pka), group });
  };
  /** An amine's increment for group k one (0) or two (1) carbons away; an N with a multiple bond
   *  has none: on the carbon next to the amine no estimate, further out 0 (as in g). */
  const inc = (k: string, at: 0 | 1) => (UNSAT_N.has(k) && at === 0 ? NaN : AMINE_INC[k]?.[at] ?? 0);
  const attachedAryl = (a: number) => heavy(a).find((b) => arom.has(b) && z[b] === 6);

  for (let a = 0; a < n; a++) {
    // ------------------------------------------------------------ acids
    if (z[a] === 8 && hs[a] && deg(a) === 1) {
      const c = heavy(a)[0];
      if (isCarbonyl(c)) {
        const rest = heavy(c).filter((b) => b !== a && !oxo(c).includes(b));
        if (rest.some((b) => z[b] === 8 || z[b] === 7)) continue; // carbonic and carbamic acids
        const R = rest[0];
        if (R === undefined) add(a, 'acid', 4.66 - 1.62 * 0.49, 'carboxylic acid');
        else if (arom.has(R)) {
          const h = hammett(R, c, { ortho: 'max' });
          if (h) add(a, 'acid', 4.2 - 1.0 * h.sum - 0.5 * h.ortho, 'carboxylic acid');
          else add(a, 'acid', 3.5, 'carboxylic acid');
        } else add(a, 'acid', 4.66 - 1.62 * sigmaStar(R, c), 'carboxylic acid');
        continue;
      }
      if (z[c] === 6 && arom.has(c)) {
        const h = hammett(c, a, { minus: true, ortho: 'max' });
        if (h) add(a, 'acid', 9.92 - 2.23 * h.sum, 'phenol OH');
        continue;
      }
      if (sp3C(c)) { add(a, 'acid', 15.5 - 3.4 * sigmaStar(c, a), 'alcohol OH'); continue; }
      if (z[c] === 16 && oxo(c).length === 2) {
        // one value per S, from the first of its OH groups
        if (heavy(c).find((b) => z[b] === 8 && hs[b] && deg(b) === 1) !== a) continue;
        // an S with a second OH (or an O−, given its proton back above) is sulfuric acid, no sulfonic
        // acid. Its first pKa is far below the range the rules are made for, and published values
        // of it differ by several units, so it gets no estimate rather than a sulfonic acid's.
        if (heavy(c).some((b) => b !== a && z[b] === 8 && deg(b) === 1 && !oxo(c).includes(b))) continue;
        const arylS = attachedAryl(c) !== undefined;
        add(a, 'acid', heavy(c).some((b) => b !== a && z[b] === 8 && deg(b) === 2) ? -3 : arylS ? -2.8 : -1.9, heavy(c).some((b) => z[b] === 8 && deg(b) === 2) ? 'sulfate' : 'sulfonic acid');
        continue;
      }
      if (z[c] === 15 && oxo(c).length) {
        // one value per P, from the first of its OH groups
        if (heavy(c).find((b) => z[b] === 8 && hs[b] && deg(b) === 1) !== a) continue;
        const esters = heavy(c).filter((b) => z[b] === 8 && deg(b) === 2).length;
        if (hs[c] && !heavy(c).some((b) => z[b] === 6)) {
          // phosphorous acid, HP(=O)(OH)2, has its own: 2.0 (Kolthoff, Treatise on Analytical Chemistry, Interscience, 1959, as in the
          // Acids and Bases table). The published values of hypophosphorous acid, H2P(=O)OH, are more than one
          // unit apart, and the rules have none for esters and amides with a P–H: no estimate
          if (hs[c] === 1 && heavy(c).length === 3 && heavy(c).every((b) => z[b] === 8 && deg(b) === 1)) add(a, 'acid', 2.0, 'phosphorous acid');
          continue;
        }
        const carbons = heavy(c).filter((b) => z[b] === 6).length;
        // a phosphonic acid's carbon group moves it as it moves a carboxylic acid, less strongly:
        // σ* for an alkyl carbon, Hammett σ for an aryl one (ρ about 1.0 for both, fitted to
        // measured halomethyl- and nitroarylphosphonic acids in water, a quarter held back)
        let shift = 0;
        if (carbons === 1 && !hs[c]) {
          const R = heavy(c).find((b) => z[b] === 6)!;
          if (arom.has(R)) shift = hammett(R, c, { ortho: 'max' })?.sum ?? 0;
          else shift = Math.min(1.2, Math.max(0, sigmaStar(R, c))); // (it levels off: CHCl₂ and CCl₃ are no stronger than CH₂Cl)
        }
        add(a, 'acid', carbons >= 2 ? 3.1 : carbons === 1 ? 2.4 - 1.0 * shift : esters ? 1.5 : 2.1, carbons && carbons + hs[c] >= 2 ? 'phosphinic acid' : carbons ? 'phosphonic acid' : 'phosphoric acid');
        continue;
      }
      if (z[c] === 5) {
        if (heavy(c).find((b) => z[b] === 8 && hs[b]) !== a) continue;
        // boric acid itself, B(OH)3, a Lewis acid that takes OH− rather than losing a proton: its
        // measured pKa, 9.27 (CRC Handbook of Chemistry and Physics, 84th ed., Dissociation
        // Constants of Inorganic Acids and Bases, 20 °C), as the Acids and Bases table uses
        // (B itself with no H and no charge: [BH-](O)(O)O, a hydroxyborohydride, is not boric acid)
        if (deg(c) === 3 && !hs[c] && !chg[c] && heavy(c).every((b) => z[b] === 8 && hs[b] && deg(b) === 1)) { add(a, 'acid', 9.27, 'boric acid'); continue; }
        // a boronic acid has one B–C bond; borate esters have none, and a borinic acid, R2B–OH,
        // two: the rules have no value for them (nor for a boronate or B–H, [BH-](c1ccccc1)(O)O: as for boric acid)
        if (hs[c] || chg[c]) continue;
        if (heavy(c).filter((b) => z[b] === 6).length !== 1) continue;
        const ar = attachedAryl(c);
        const h = ar !== undefined ? hammett(ar, c, { ortho: 'max' }) : null;
        add(a, 'acid', ar !== undefined ? 8.8 - 2.1 * (h?.sum ?? 0) : 10.4, 'boronic acid');
        continue;
      }
      if (z[c] === 7) {
        const acyl = heavy(c).filter(isCarbonyl).length;
        if (acyl >= 2) add(a, 'acid', 6.0, 'N-hydroxyimide OH');
        else if (acyl === 1) add(a, 'acid', 9.0, 'hydroxamic acid');
        else if (nb[c].some(([b, bo]) => bo === 2 && z[b] === 6)) {
          const cn = nb[c].find(([b, bo]) => bo === 2 && z[b] === 6)![0];
          // an aryl aldoxime (benzaldoxime) 10.7, an aryl ketoxime (acetophenone oxime) about 0.7
          // higher, an alkyl oxime 11.9; a carbonyl on the oxime carbon (an α-oximino ketone or
          // aldehyde) conjugates with C=N–O⁻ and lowers it by about 3.6 (fitted to measured values
          // in water; a quarter of them held back to check it)
          // A pyridinium ring (pralidoxime and its relatives) pulls harder: on the oxime carbon,
          // about 2.5 lower with N⁺ at the 2- or 4-position and 1.5 at the 3-position; through
          // the carbonyl of an α-oximino ketone, about 1.1 more (fitted the same way).
          const aryl = heavy(cn).some((b) => arom.has(b));
          const acyl = heavy(cn).filter((k) => isCarbonyl(k) && heavy(k).every((x) => z[x] === 6 || oxo(k).includes(x))); // a ketone or aldehyde only
          const nPlus = (r: number): number => {
            const ring = ringsOf(r).find((rg) => rg.length === 6 && rg.every((x) => arom.has(x)));
            const np = ring?.find((x) => z[x] === 7 && chg[x] > 0 && !heavy(x).some((o) => z[o] === 8)); // not an N-oxide
            if (np === undefined) return -1;
            const d1 = heavy(r).includes(np), d2 = heavy(r).some((x) => heavy(x).includes(np));
            return d1 ? 1 : d2 ? 2 : 3;
          };
          let v = (aryl ? (hs[cn] ? 10.7 : 11.4) : 11.9) - (acyl.length ? 3.6 : 0);
          for (const b of heavy(cn)) if (arom.has(b)) { const d = nPlus(b); if (d > 0) v -= d === 2 ? 1.5 : 2.5; }
          if (acyl.some((k) => heavy(k).some((b) => arom.has(b) && nPlus(b) > 0))) v -= 1.1;
          add(a, 'acid', v, 'oxime OH');
        }
        continue;
      }
    }
    if (z[a] === 16 && hs[a] && deg(a) === 1) {
      const c = heavy(a)[0];
      if (z[c] === 6 && arom.has(c)) {
        const h = hammett(c, a, { minus: true, ortho: 'max' });
        if (h) add(a, 'acid', 6.62 - 2.18 * h.sum, 'thiophenol SH');
      } else if (sp3C(c)) add(a, 'acid', 10.3 - 3.5 * sigmaStar(c, a), 'thiol SH');
      continue;
    }
    if (z[a] === 7 && hs[a] && !arom.has(a)) {
      const sulf = heavy(a).filter(isSulfonyl);
      const acyl = heavy(a).filter(isCarbonyl);
      if (sulf.length >= 2) add(a, 'acid', 1.5, 'sulfonimide NH');
      else if (sulf.length === 1) {
        const other = heavy(a).find((b) => b !== sulf[0]);
        const arylS = attachedAryl(sulf[0]) !== undefined;
        if (other === undefined) add(a, 'acid', arylS ? 10.1 : 10.8, 'sulfonamide NH');
        else if (isCarbonyl(other)) add(a, 'acid', 4.5, 'acylsulfonamide NH');
        else if (arom.has(other)) add(a, 'acid', ringsOf(other).some((r) => aromNs(r) > 0) ? 6.5 : 8.5, 'sulfonamide NH');
        else add(a, 'acid', 11.0, 'sulfonamide NH');
      } else if (acyl.length >= 2) {
        const urea = acyl.some((c) => heavy(c).some((b) => b !== a && z[b] === 7));
        const aroyl = acyl.every((c) => attachedAryl(c) !== undefined);
        const sixRing = ringsOf(a).some((r) => r.length === 6);
        add(a, 'acid', urea ? 9.2 : aroyl ? 8.3 : sixRing ? 11.4 : 9.6, 'imide NH');
      }
    }
    if (z[a] === 7 && hs[a] && arom.has(a)) {
      const r5 = ringsOf(a).find((r) => r.length === 5 && r.every((b) => arom.has(b)));
      const r6 = ringsOf(a).find((r) => r.length === 6 && r.every((b) => arom.has(b)));
      if (r5) {
        const k = r5.filter((b) => b !== a && z[b] === 7).length;
        const benzo = r5.some((b) => ringsOf(b).some((r) => r !== r5 && r.length === 6));
        const v = [17.5, 14.4, 9.8, 4.9][Math.min(k, 3)] - (benzo ? 1.5 : 0);
        add(a, 'acid', v, k === 3 ? 'tetrazole NH' : 'azole NH');
      } else if (r6) {
        const co = heavy(a).filter((b) => oxo(b).length || nb[b].some(([c, bo]) => bo === 2 && z[c] === 8)).length;
        // a pyridine-type N elsewhere in the ring pulls the charge of the anion as a Hammett aza
        // group does (ρ about 3.6, fitted to measured 2-pyridone, pyridazinone, pyrimidinone,
        // pyrazinone, quinazolinone and quinoxalinone values in water, a quarter held back)
        const azaSum = (): number => {
          const dist = new Map<number, number>([[a, 0]]);
          const queue = [a];
          while (queue.length) { const x = queue.shift()!; for (const b of heavy(x)) if (r6.includes(b) && !dist.has(b)) { dist.set(b, dist.get(x)! + 1); queue.push(b); } }
          let sum = 0;
          for (const b of r6) {
            if (b === a) continue;
            const d = dist.get(b)!;
            if (z[b] === 7 && !hs[b] && deg(b) === 2 && chg[b] === 0) sum += d === 1 ? 0.5 : d === 2 ? SIGMA.aza[0] : SIGMA.aza[1];
            // and the groups on the ring carbons (an amino group pushes back: cytosine)
            if (z[b] !== 6) continue;
            for (const x of heavy(b)) {
              if (r6.includes(x) || oxo(b).includes(x) || ringsOf(x).some((r) => ringsOf(b).includes(r))) continue;
              const sg = SIGMA[key(x, b)];
              if (sg) sum += d === 2 ? sg[0] : d === 3 ? sg[1] : Math.max(sg[0], sg[1]);
            }
          }
          return sum;
        };
        if (co === 1) add(a, 'acid', 11.6 - 3.6 * azaSum(), 'pyridone NH');
        else if (co >= 2) add(a, 'acid', 9.4, 'uracil-type NH');
        else if (r6.some((b) => oxo(b).length && !heavy(a).includes(b))) add(a, 'acid', 11.1, 'pyridone NH'); // a 4-pyridone
      }
    }
    if (z[a] === 6 && hs[a] && sp3C(a)) {
      // carbon acids: between two carbonyls (or nitriles), or next to a nitro group
      const nitro = heavy(a).filter((b) => key(b, a) === 'NO2');
      if (nitro.length) { add(a, 'acid', 10.2 - 0.8 * heavy(a).filter((b) => b !== nitro[0] && z[b] === 6).length - 3 * (nitro.length - 1), 'nitroalkane CH'); continue; }
      const ewg = heavy(a).map((b) => key(b, a)).filter((k) => ['COR', 'CHO', 'CO2R', 'CONR2', 'CN', 'SO2R'].includes(k));
      if (ewg.length >= 2) {
        const val: Record<string, number> = { COR: 4.5, CHO: 4.5, CO2R: 6.5, CONR2: 7.5, CN: 5.6, SO2R: 6.0 };
        const twoMost = ewg.map((k) => val[k]).sort((p, q) => p - q).slice(0, 2);
        let v = twoMost[0] + twoMost[1] - 3 * (ewg.length - 2);
        const carbonyls = heavy(a).filter(isCarbonyl);
        if (carbonyls.length >= 2 && carbonyls.every((c) => sameRing(a, c))) v -= ewg.includes('COR') ? 3.7 : ewg.includes('CONR2') ? 11 : 8.2;
        add(a, 'acid', Math.max(v, 1), '1,3-dicarbonyl CH');
      }
    }

    // ------------------------------------------------------------ bases
    if (z[a] === 7 && !arom.has(a) && chg[a] === 0) {
      if (amineN(a)) {
        const carbons = heavy(a);
        const nonMethyl = carbons.filter((c) => !(hs[c] === 3)).length;
        let v = carbons.length === 1 ? 10.65 : carbons.length === 2 ? 10.75 + 0.2 * nonMethyl : 9.8 + 0.3 * nonMethyl;
        if (carbons.length === 0) v = 9.25; // ammonia
        if (ringsOf(a).some((r) => r.length === 3)) v -= 3;
        for (const ca of carbons) {
          for (const x of heavy(ca)) {
            if (x === a) continue;
            if (sp3C(x)) {
              for (const y of heavy(x)) {
                if (y === ca || y === a) continue;
                if (sp3C(y)) {
                  for (const w of heavy(y)) {
                    if (w === x || w === a || sp3C(w)) continue;
                    v += 0.45 * inc(key(w, y), 1);
                  }
                } else v += inc(key(y, x), 1);
              }
            } else if (arom.has(x) && ringsOf(x).some((r) => aromNs(r) > 0)) v += -1.8; // a heteroaryl
            else v += inc(key(x, ca), 0);
          }
        }
        add(a, 'base', v, carbons.length === 3 ? 'tertiary amine' : carbons.length === 2 ? 'secondary amine' : carbons.length === 1 ? 'primary amine' : 'ammonia');
        continue;
      }
      // anilines (N on an aromatic carbon of a six-membered ring, not an amide or sulfonamide)
      const ar = heavy(a).filter((b) => arom.has(b) && z[b] === 6);
      if (ar.length && deg(a) + hs[a] === 3 && nb[a].every(([b, bo]) => bo === 1 && !isCarbonyl(b) && !isSulfonyl(b) && (arom.has(b) || sp3C(b)))) {
        if (ar.length >= 2) { add(a, 'base', 0.8, 'diarylamine N'); continue; }
        const h = hammett(ar[0], a, { minus: true, ortho: 'max' });
        if (h) {
          const alkyls = deg(a) - 1;
          add(a, 'base', [4.6, 4.85, 5.07][alkyls] - 2.89 * h.sum - 0.6 * h.ortho, 'aniline N');
        }
        continue;
      }
      // amidines and guanidines (the =N takes the proton), and imines
      const dbl = nb[a].find(([b, bo]) => bo === 2 && z[b] === 6 && !arom.has(b));
      if (dbl && !heavy(a).some((b) => z[b] === 8 || z[b] === 7 || isCarbonyl(b) || isSulfonyl(b) || isSulfinyl(b))) {
        const c = dbl[0];
        // a cumulated C (carbodiimide R-N=C=N-R, ketenimine) is not an amidine or an imine
        if (nb[c].some(([b, bo]) => b !== a && bo >= 2)) continue;
        const ns = nb[c].filter(([b, bo]) => b !== a && z[b] === 7 && bo === 1).map(([b]) => b);
        const allN = [a, ...ns];
        // an N-cyano or N-nitro amidine, guanidine or imine is hardly basic at all (cyanoguanidine
        // pKb 14.4, so pKaH about -0.4: Güthner and Mertschenk, "Cyanamides", Ullmann's
        // Encyclopedia of Industrial Chemistry, Wiley-VCH; nitroguanidines: Bonner and Lockhart,
        // J. Chem. Soc. 1958, 3858): no estimate rather than one near guanidine's
        // (an N-nitroso one likewise: N=O draws the lone pair away as NO2 does; nor have the rules a value for a sulfinyl one)
        const cyano = (b: number) => z[b] === 6 && nb[b].some(([d, bo]) => bo === 3 && z[d] === 7);
        if (allN.some((m) => heavy(m).some((b) => b !== c && (cyano(b) || nitroOrNitroso(b) || isSulfinyl(b))))) continue;
        const acylated = allN.some((m) => heavy(m).some((b) => b !== c && (isCarbonyl(b) || isSulfonyl(b))));
        const aryl = allN.some((m) => heavy(m).some((b) => b !== c && arom.has(b)));
        if (ns.length >= 2) add(a, 'base', 13.6 - (acylated ? 5.6 : 0) - (aryl ? 2.8 : 0), 'guanidine N');
        else if (ns.length === 1) {
          // alkyl groups on the nitrogens (DBU) make an amidine a little stronger
          const alkyls = allN.reduce((t, m) => t + heavy(m).filter((b) => b !== c && sp3C(b)).length, 0);
          add(a, 'base', 12.4 + 0.3 * alkyls - (acylated ? 5 : 0) - (aryl ? 2.5 : 0) - (heavy(c).some((b) => arom.has(b)) ? 0.8 : 0), 'amidine N');
        }
        else if (!heavy(c).some((b) => z[b] === 8 || z[b] === 16)) add(a, 'base', aryl || heavy(c).some((b) => arom.has(b)) ? 5.5 : 7.0, 'imine N');
        continue;
      }
      // hydroxylamines and hydrazines
      // not a nitramine or nitrosamine N (N-NO2, N-N=O), which is hardly basic, whatever else it
      // carries (an N-hydroxy one, CN(O)N=O, is no hydroxylamine either)
      if (deg(a) + hs[a] === 3 && nb[a].every(([, bo]) => bo === 1) && !heavy(a).some((b) => isCarbonyl(b) || isSulfonyl(b) || isSulfinyl(b) || arom.has(b) || nitroOrNitroso(b))) {
        if (heavy(a).some((b) => z[b] === 8)) add(a, 'base', 5.9, 'hydroxylamine N');
        // nor is the NH2 on such an N (CN(N)N=O), any more than an acyl or sulfonyl hydrazide's (the N=O draws
        // on the other N as a C=O does); an N-alkoxy one (R-O-N-NH2) still is a hydrazine N
        // (nor a sulfinyl one's, R-S(=O)-NH-NH2: the rules have no value for either of its N)
        else if (heavy(a).some((b) => z[b] === 7 && !arom.has(b) && !heavy(b).some((d) => isCarbonyl(d) || isSulfonyl(d) || isSulfinyl(d) || nitroOrNitroso(d)) && !nitroOrNitroso(b))) add(a, 'base', 8.1, 'hydrazine N');
      }
    }
    // aromatic N with a lone pair in the ring's plane (pyridine-type)
    if (z[a] === 7 && arom.has(a) && !hs[a] && deg(a) === 2 && chg[a] === 0) {
      const r6 = ringsOf(a).find((r) => r.length === 6 && r.every((b) => arom.has(b)));
      const r5 = ringsOf(a).find((r) => r.length === 5 && r.every((b) => arom.has(b)));
      if (r6) {
        // A pyridone's ring N–H is an amide, not a base; another ring N of such a ring (a
        // pyrimidinone's or cytosine's N3) takes a proton weakly: about 2.0, and 2.4 more with an
        // amino group on a carbon beside it, as in cytosine (both fitted to measured values in
        // water: 2- and 4-pyrimidinones and their N-methyls, cytosine and its nucleosides; a
        // quarter held back)
        if (r6.some((b) => oxo(b).length)) {
          // (only in a ring of its own: in a fused one, as in guanine, the other ring's N may be the
          // basic site, and the fitted value does not cover it)
          if (r6.some((b) => ringsOf(b).length > 1)) continue;
          const amino = heavy(a).some((c) => r6.includes(c) && heavy(c).some((x) => !r6.includes(x) && z[x] === 7 && !arom.has(x) && ['NH2', 'NHR', 'NR2'].includes(key(x, c))));
          add(a, 'base', 2.0 + (amino ? 2.4 : 0), 'pyrimidinone N');
          continue;
        }
        const h = hammett(a, -1, { ortho: 'twice-meta' });
        if (h) add(a, 'base', 5.25 - 5.9 * h.sum, ringsOf(a).length > 1 || r6.some((b) => ringsOf(b).length > 1) ? 'aza-arene N' : 'pyridine N');
      } else if (r5) {
        const others = r5.filter((b) => b !== a && z[b] !== 6);
        const adjacent = others.filter((b) => heavy(a).includes(b));
        const pyrroleN = others.filter((b) => z[b] === 7 && (hs[b] || deg(b) === 3));
        let v: number;
        if (others.length === 1 && !adjacent.length) v = z[others[0]] === 7 ? 7.0 : z[others[0]] === 16 ? 2.5 : 0.8;
        else if (others.length === 1) v = z[others[0]] === 7 ? 2.5 : -3;
        else v = pyrroleN.length ? 2.0 : -2;
        // groups on the ring carbons: alkyl and amino push electrons in, acceptors pull them out
        for (const c of r5) {
          if (z[c] !== 6) continue;
          const between = heavy(c).filter((b) => r5.includes(b) && z[b] !== 6).length === 2;
          for (const x of heavy(c)) {
            if (r5.includes(x)) continue;
            if (arom.has(x) && sameRing(x, c)) { v -= 0.75; continue; } // a fused ring (counted from both carbons)
            const k = key(x, c);
            const s = k === 'unsatN' ? NaN : SIGMA[k]?.[1] ?? 0;
            if (k === 'NH2' || k === 'NHR' || k === 'NR2') v += between ? 2.9 : 1.5;
            else if (k === 'Me' || k === 'alkyl') v += between ? 0.9 : 0.5;
            else v -= 4 * Math.max(0, s);
          }
        }
        // a fused ring that pulls electrons out: ring nitrogens (purine), carbonyls (caffeine)
        for (const fr of rings) {
          if (fr === r5 || fr.filter((b) => r5.includes(b)).length < 2) continue;
          v -= 1.5 * fr.filter((b) => !r5.includes(b) && z[b] === 7 && !hs[b] && deg(b) === 2).length;
          v -= 2.5 * fr.filter((b) => oxo(b).length).length;
        }
        add(a, 'base', v, 'azole N');
      }
    }
  }
  if (extras) {
    const withAcid = new Set(sites.filter((s) => s.kind === 'acid').map((s) => s.atom));
    for (let a = 0; a < n; a++) {
      if (z[a] !== 6 || !hs[a] || withAcid.has(a)) continue;
      const c = weakCHClass(a);
      if (c === UNCLASSIFIED) extras.candidates.push(a);
      else if (c) extras.weakCH.push({ atom: a, value: CH_PARENTS[c.cls].value, solvent: CH_PARENTS[c.cls].solvent, cls: c.cls, parent: CH_PARENTS[c.cls], features: c.features, bond: 'C–H' });
    }
    for (let a = 0; a < n; a++) {
      if (z[a] !== 7 || !hs[a] || withAcid.has(a) || chg[a] !== 0) continue;
      const c = weakNHClass(a);
      if (c) extras.weakCH.push({ atom: a, value: CH_PARENTS[c.cls].value, solvent: CH_PARENTS[c.cls].solvent, cls: c.cls, parent: CH_PARENTS[c.cls], features: c.features, bond: 'N–H' });
    }
    for (let a = 0; a < n; a++) {
      // (a second or third O–H on the same P, S or C as an acid site is a later proton, which is
      // never calculated, not a site left out)
      const later = (z[a] === 8 || z[a] === 16) && heavy(a).length === 1 && heavy(heavy(a)[0]).some((o) => o !== a && z[o] === z[a] && withAcid.has(o));
      if (later) continue;
      if ((z[a] === 8 || z[a] === 16 || z[a] === 34 || z[a] === 7) && hs[a]) extras.candidates.push(a);
      else if (z[a] === 7 && !hs[a] && chg[a] === 0 && (amineN(a) || (arom.has(a) && deg(a) === 2))) extras.candidates.push(a);
    }
  }
  const acids = sites.filter((s) => s.kind === 'acid').sort((p, q) => p.pka - q.pka);
  const bases = sites.filter((s) => s.kind === 'base').sort((p, q) => q.pka - p.pka);
  return [...acids, ...bases];

  /** A benzene ring with nothing but hydrogens and alkyl carbons on it, not fused to another. */
  function plainPhenyl(b: number, from: number): boolean {
    const r = ringsOf(b).find((x) => x.length === 6);
    if (!r || !r.every((c) => z[c] === 6 && arom.has(c) && ringsOf(c).length === 1)) return false;
    return r.every((c) => heavy(c).every((d) => d === from || r.includes(d) || (sp3C(d) && heavy(d).every((e) => z[e] === 6))));
  }
  /** A C=C with only carbons and hydrogens on it. */
  function plainVinyl(b: number, from: number): boolean {
    // (only sp3 carbons on it: a C=O, C≡N or second C=C one bond further makes a vinylogous
    // carbonyl or a dienyl C–H, far more acidic than propene's)
    const o = nb[b].find(([d, bo]) => bo === 2 && z[d] === 6)?.[0];
    return o !== undefined && [b, o].every((c) => heavy(c).every((d) => d === from || d === b || d === o || sp3C(d)));
  }

  /** The class of a C–H the rules give no value for, by what is on the carbon, and the features
   *  that make it acidic (the ones an explanation names). Classes are tried from the most specific. */
  function weakCHClass(a: number): { cls: string; features: string[] } | typeof UNCLASSIFIED | null {
    if (chg[a] !== 0) return null; // a drawn carbanion or carbocation: no C–H to take off here
    // a terminal alkyne C–H (sp carbon)
    if (nb[a].some(([b, bo]) => bo === 3 && z[b] === 6) && deg(a) === 1) return { cls: 'terminal alkyne', features: ['sp carbon'] };
    // C2–H between N+ and S or N of an azolium ring (thiazolium, imidazolium): an ylide or carbene
    if (arom.has(a)) {
      const r5 = ringsOf(a).find((r) => r.length === 5);
      if (!r5) return null;
      const ns = heavy(a).filter((b) => r5.includes(b));
      const ringN = r5.filter((b) => z[b] === 7).length;
      if (ns.length === 2 && ns.some((b) => z[b] === 7 && chg[b] > 0)) {
        if (ringN === 1 && ns.some((b) => z[b] === 16) && r5.filter((b) => z[b] === 16).length === 1) return { cls: 'thiazolium', features: ['positive charge next to the carbon'] };
        if (ringN === 2 && ns.every((b) => z[b] === 7)) return { cls: 'imidazolium', features: ['positive charge next to the carbon'] };
        return UNCLASSIFIED; // a triazolium, an oxazolium...: more acidic than either parent
      }
      return null;
    }
    if (!sp3C(a)) return null;
    // Only a carbon with a group that can take the negative charge is a weak acid worth listing: an
    // aryl, a multiple bond, or a P, S, Se, Si or B (an onium among them). An N-methyl, even on an
    // ammonium or azolium N, is not. A C–H next to a plain O, N or
    // halogen is no more acidic than an alkane's and is not listed at all.
    const activating = (b: number) => (arom.has(b) ? z[b] === 6 : nb[b].some(([, bo]) => bo > 1)) || [5, 14, 15, 16, 34].includes(z[b]) || key(b, a) === 'CF3';
    if (!heavy(a).some(activating)) return null;
    const ks = heavy(a).map((b) => key(b, a));
    // (a carboxylic acid's C–H comes off only after the O–H, from the carboxylate, so it is not
    // listed, whatever else is on the carbon)
    if (ks.includes('CO2H')) return null;
    // duplicate-ok: the groups that hold a carbanion's charge, sulfinyl included; pka-why's ACCEPTOR is the ring resonance acceptors and leaves it out
    const STRONG = ['COR', 'CHO', 'CO2R', 'CO2H', 'CONR2', 'CN', 'SO2R', 'SOR', 'NO2'];
    const strong = ks.filter((k) => STRONG.includes(k));
    const aryls = ks.filter((k) => k === 'aryl').length;
    const alkylOnly = (b: number) => { const k = key(b, a); return k === 'Me' || k === 'alkyl'; };
    // a phosphonium next to the carbon: the ylide, moved further by what else is on the carbon;
    // the parents are triphenylphosphonium salts, so P must carry three phenyls
    const pPlus = heavy(a).find((b) => z[b] === 15 && chg[b] > 0);
    if (pPlus !== undefined) {
      const onP = heavy(pPlus).filter((b) => b !== a);
      if (onP.length !== 3 || !onP.every((b) => arom.has(b) && plainPhenyl(b, pPlus))) return UNCLASSIFIED;
      const others = heavy(a).filter((b) => b !== pPlus);
      const ok = others.every((b) => alkylOnly(b) || (key(b, a) === 'aryl' && plainPhenyl(b, a)) || (isCarbonyl(b) && plainCarbonyl(b, a)));
      if (!ok || strong.length > 1) return UNCLASSIFIED;
      if (strong.includes('COR')) return { cls: 'acyl phosphonium ylide', features: ['positive charge next to the carbon', 'carbonyl'] };
      if (strong.includes('CO2R')) return { cls: 'ester phosphonium ylide', features: ['positive charge next to the carbon', 'carbonyl'] };
      if (strong.length) return UNCLASSIFIED;
      return aryls ? { cls: 'benzylic phosphonium ylide', features: ['positive charge next to the carbon', 'aryl'] } : { cls: 'phosphonium ylide', features: ['positive charge next to the carbon'] };
    }
    // a ring whose anion is aromatic: all-carbon five-membered ring, every other ring atom sp2;
    // anything but alkyl on the acidic carbon itself (an ester, a nitrile, a phenyl) moves it by
    // five to fifteen units, so then the site is left out
    for (const r of ringsOf(a)) {
      if (r.length !== 5 || !r.every((b) => z[b] === 6)) continue;
      const others = r.filter((b) => b !== a);
      if (!others.every((b) => arom.has(b) || nb[b].some(([d, bo]) => bo === 2 && r.includes(d)))) continue;
      if (!heavy(a).every((b) => r.includes(b) || alkylOnly(b))) return UNCLASSIFIED;
      const benzo = rings.filter((fr) => fr.length === 6 && fr.filter((b) => r.includes(b)).length === 2 && fr.every((b) => arom.has(b))).length;
      const features = ['aromatic conjugate base', ...(benzo ? ['fused benzene ring'] : [])];
      return { cls: benzo === 0 ? 'cyclopentadiene' : benzo === 1 ? 'indene' : 'fluorene', features };
    }
    // two strong groups or a nitro group with no rule site (a carboxylic acid or sulfoxide among them)
    if (strong.length >= 2 || strong.includes('NO2')) return UNCLASSIFIED;
    // between the two sulfurs of a 1,3-dithiane (in one six-membered ring), with at most a phenyl
    const ss = heavy(a).filter((b) => key(b, a) === 'SR');
    if (ss.length === 2 && !strong.length && ringsOf(a).some((r) => r.length === 6 && ss.every((b) => r.includes(b)))
      && heavy(a).every((b) => ss.includes(b) || (key(b, a) === 'aryl' && plainPhenyl(b, a)))) {
      return aryls ? { cls: 'aryl dithiane', features: ['two sulfurs', 'aryl'] } : { cls: 'dithiane', features: ['two sulfurs'] };
    }
    // Anything else on the carbon (a sulfide, an onium, a thiocarbonyl, a halogen, a phosphorus)
    // or a substituted or fused aryl moves the value too far for one parent to stand for it: the
    // site is left out rather than given a parent that could be ten or more units off.
    const plain = new Set(['Me', 'alkyl', 'aryl', 'vinyl', ...strong]);
    if (ks.some((k) => !plain.has(k))) return UNCLASSIFIED;
    // two π groups that are not a single class (a doubly allylic or an allylic and benzylic C–H)
    if (!strong.length && ks.includes('vinyl') && (aryls || ks.filter((k) => k === 'vinyl').length > 1)) return UNCLASSIFIED;
    if (heavy(a).some((b) => key(b, a) === 'aryl' && !plainPhenyl(b, a))) return UNCLASSIFIED;
    if (heavy(a).some((b) => key(b, a) === 'vinyl' && !plainVinyl(b, a))) return UNCLASSIFIED;
    if (strong.length === 1) {
      const k = strong[0];
      const f = (x: string) => [x, ...(aryls ? ['aryl'] : [])];
      const g = heavy(a).find((b) => key(b, a) === k)!;
      // (a carboxylic acid's C–H comes off only after the O–H, from the carboxylate, so it is not listed)
      if (k === 'CO2H') return null;
      if (k === 'CHO' || k === 'COR' || k === 'CO2R' || k === 'CONR2') {
        if (!plainCarbonyl(g, a)) return UNCLASSIFIED; // an acyl halide, thioester, anhydride, imide...
        if (k === 'CHO') return { cls: 'aldehyde', features: f('carbonyl') };
        if (k === 'COR') return { cls: 'ketone', features: f('carbonyl') };
        if (k === 'CO2R') return { cls: 'ester', features: f('carbonyl') };
        return { cls: 'amide', features: f('carbonyl') };
      }
      if (k === 'CN') return { cls: aryls ? 'benzylic nitrile' : 'nitrile', features: f('nitrile') };
      // a sulfone or sulfoxide: one plain alkyl or phenyl on the far side of S (a CF3 makes a
      // triflone, an O a sulfonate ester), and an uncharged S (not a sulfoxonium)
      if (chg[g] !== 0) return UNCLASSIFIED;
      const far = heavy(g).filter((b) => b !== a && !oxo(g).includes(b));
      if (far.length !== 1 || !far.every((b) => (sp3C(b) && heavy(b).every((c) => c === g || z[c] === 6)) || (arom.has(b) && plainPhenyl(b, g)))) return UNCLASSIFIED;
      if (k === 'SOR') return { cls: 'sulfoxide', features: f('sulfinyl') };
      return { cls: far.some((b) => arom.has(b)) ? 'aryl sulfone' : 'sulfone', features: f('sulfonyl') };
    }
    if (aryls === 1) return { cls: 'one aryl', features: ['aryl'] };
    if (aryls === 2) return { cls: 'two aryls', features: ['aryl', 'aryl'] };
    if (aryls >= 3) return { cls: 'three aryls', features: ['aryl', 'aryl', 'aryl'] };
    if (ks.includes('vinyl')) return { cls: 'allylic', features: ['vinyl'] };
    return null;
  }

  /** The class of an N–H the rules give no value for (an amide's, an amine's, a pyrrole's): these
   *  are weak acids measured in DMSO. Anything else (a hydrazide, a sulfinamide...) gets none. */
  function weakNHClass(a: number): { cls: string; features: string[] } | null {
    // Only plain groups keep the parent's value: an alkyl with carbons only on it (and no halogen or
    // charge one bond further), an unsubstituted phenyl. Anything else (4-nitroaniline's N–H is
    // ten units below aniline's, trifluoroacetamide's eight below acetamide's) is left out.
    const plainAlkyl = (b: number, from: number) => sp3C(b) && heavy(b).every((e) => e === from || (z[e] === 6 && chg[e] === 0 && heavy(e).every((x) => ![9, 17, 35, 53].includes(z[x]) && chg[x] === 0)));
    const plainGroup = (b: number, from: number) => plainAlkyl(b, from) || (arom.has(b) && plainPhenyl(b, from));
    if (arom.has(a)) {
      const r5 = ringsOf(a).find((r) => r.length === 5 && r.every((b) => arom.has(b)));
      if (!r5 || r5.some((b) => b !== a && z[b] !== 6)) return null; // an azole: its own rule
      // (an indole or carbazole has a rule value; only a pyrrole falls through to here, and only
      // with alkyls at most on its carbons)
      if (!r5.every((b) => b === a || heavy(b).every((d) => r5.includes(d) || plainAlkyl(d, b)))) return null;
      return { cls: 'pyrrole N–H', features: ['aromatic ring'] };
    }
    if (!nb[a].every(([, bo]) => bo === 1)) return null;
    const hv = heavy(a);
    const acyl = hv.filter(isCarbonyl);
    if (acyl.length === 1) {
      const c = acyl[0];
      const rest = hv.filter((b) => b !== c);
      if (!rest.every((b) => plainGroup(b, a))) return null;
      const far = heavy(c).filter((b) => b !== a && !oxo(c).includes(b));
      if (far.length !== 1) return null;
      const g = far[0];
      const outer = heavy(g).filter((d) => d !== c);
      if (z[g] === 8) return outer.every((d) => plainAlkyl(d, g)) ? { cls: 'carbamate N–H', features: ['carbonyl'] } : null;
      if (z[g] === 7) return !arom.has(g) && nb[g].every(([, bo]) => bo === 1) && outer.every((d) => plainAlkyl(d, g)) ? { cls: 'urea N–H', features: ['carbonyl'] } : null;
      if (!plainGroup(g, c)) return null;
      if (rest.some((b) => arom.has(b))) return { cls: 'anilide N–H', features: ['carbonyl', 'aryl'] };
      if (rest.length) return { cls: 'N-alkyl amide N–H', features: ['carbonyl'] };
      return arom.has(g) ? { cls: 'aryl amide N–H', features: ['carbonyl', 'aryl'] } : { cls: 'amide N–H', features: ['carbonyl'] };
    }
    if (acyl.length || !hv.every((b) => plainGroup(b, a))) return null;
    const ar = hv.filter((b) => arom.has(b)).length;
    return ar >= 2 ? { cls: 'diaryl amine N–H', features: ['aryl', 'aryl'] } : ar === 1 ? { cls: 'aryl amine N–H', features: ['aryl'] } : { cls: 'amine N–H', features: [] };
  }


  /** A carbonyl whose other group is the plain one its class's parent has: a carbon or H for a
   *  ketone or aldehyde, an O–alkyl or O–aryl for an ester, an N with only carbons and hydrogens on
   *  it (not in a ring of aromatic atoms, not an imide) for an amide. */
  function plainCarbonyl(c: number, from: number): boolean {
    const o = oxo(c);
    const rest = heavy(c).filter((b) => b !== from && !o.includes(b));
    return rest.every((b) => {
      if (z[b] === 6) return !nb[b].some(([d, bo]) => bo > 1 && z[d] !== 6) || arom.has(b);
      if (z[b] === 8) return chg[b] === 0 && heavy(b).every((d) => d === c || (z[d] === 6 && !isCarbonyl(d)));
      if (z[b] === 7) return !arom.has(b) && chg[b] === 0 && heavy(b).every((d) => d === c || (z[d] === 6 && !isCarbonyl(d) && !arom.has(d)));
      return false;
    });
  }
}
