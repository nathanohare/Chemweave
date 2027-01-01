// Crystal structures from CIF files: the atoms of a data block in Cartesian space, the molecule
// completed by symmetry, its bonds, and the crystal data table. Ported from Chem SI Assistant
// (si_assistant/core/crystal.py, same author and licence).
//
// * `structureFromCif(block)`: the cell, the symmetry operations, the atoms of the asymmetric unit
//   (element, fractional position, displacement parameters U as a 3 × 3 Cartesian matrix in Å²,
//   occupancy, disorder part).
// * `grow(structure)`: the molecules: every atom reached from the asymmetric unit through bonds,
//   also to atoms of symmetry-related copies (a molecule on an inversion centre is completed),
//   each copy once. Bonds come from the covalent radii ("Covalent radii revisited", Dalton Trans. 2008, 2832; DOI: 10.1039/b801115j) + 0.45 Å; atoms of two
//   different disorder parts (1 and 2) are never bonded.
// * `crystalTable(block)`: the crystal data and structure refinement table, in the order journals
//   use: rows (label, value) in chemistry text marks (*italic*, _{sub}, ^{sup}); rows with no value
//   in the CIF are left out.

import { CifBlock, cifMarked, cifNumber, cifPlain } from './cif';
import { notAfter } from '../regex-behind';
import { elementNumber } from './elements';

export type V3 = [number, number, number];
export type M3 = [V3, V3, V3];

// ---------------------------------------------------------------- 3 × 3 algebra

export const mmul = (a: M3, b: M3): M3 => [0, 1, 2].map((i) => [0, 1, 2].map((j) => a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j])) as M3;
export const mvec = (a: M3, v: V3): V3 => [a[0][0] * v[0] + a[0][1] * v[1] + a[0][2] * v[2], a[1][0] * v[0] + a[1][1] * v[1] + a[1][2] * v[2], a[2][0] * v[0] + a[2][1] * v[1] + a[2][2] * v[2]];
export const mT = (a: M3): M3 => [[a[0][0], a[1][0], a[2][0]], [a[0][1], a[1][1], a[2][1]], [a[0][2], a[1][2], a[2][2]]];
export const ident3 = (): M3 => [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
export const det3 = (a: M3): number => a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]);
export function inv3(a: M3): M3 {
  const d = det3(a) || 1e-12;
  const c = (i: number, j: number) => {
    const r = [0, 1, 2].filter((x) => x !== i), s = [0, 1, 2].filter((x) => x !== j);
    return ((i + j) % 2 ? -1 : 1) * (a[r[0]][s[0]] * a[r[1]][s[1]] - a[r[0]][s[1]] * a[r[1]][s[0]]);
  };
  return [0, 1, 2].map((i) => [0, 1, 2].map((j) => c(j, i) / d)) as M3;
}
export const sub3 = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const norm3 = (a: V3): number => Math.hypot(a[0], a[1], a[2]);

/** Eigenvalues (ascending) and eigenvectors (columns) of a symmetric 3 × 3 matrix (Jacobi). */
export function eigSym3(m: M3): { w: V3; v: M3 } {
  const a = m.map((r) => [...r]) as M3;
  const v = ident3();
  for (let sweep = 0; sweep < 50; sweep++) {
    const off = a[0][1] ** 2 + a[0][2] ** 2 + a[1][2] ** 2;
    if (off < 1e-22) break;
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]] as const) {
      if (Math.abs(a[p][q]) < 1e-300) continue;
      const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 3; k++) {
        const akp = a[k][p], akq = a[k][q];
        a[k][p] = c * akp - s * akq;
        a[k][q] = s * akp + c * akq;
      }
      for (let k = 0; k < 3; k++) {
        const apk = a[p][k], aqk = a[q][k];
        a[p][k] = c * apk - s * aqk;
        a[q][k] = s * apk + c * aqk;
      }
      for (let k = 0; k < 3; k++) {
        const vkp = v[k][p], vkq = v[k][q];
        v[k][p] = c * vkp - s * vkq;
        v[k][q] = s * vkp + c * vkq;
      }
    }
  }
  const order = [0, 1, 2].sort((i, j) => a[i][i] - a[j][j]);
  return { w: order.map((i) => a[i][i]) as V3, v: [0, 1, 2].map((r) => order.map((i) => v[r][i])) as M3 };
}

// ---------------------------------------------------------------- the structure

/** Covalent radii in Å ("Covalent radii revisited", Dalton Trans. 2008, 2832; DOI: 10.1039/b801115j; sp3 C). */
export const COVALENT: Record<string, number> = {
  H: 0.31, He: 0.28, Li: 1.28, Be: 0.96, B: 0.84, C: 0.76, N: 0.71, O: 0.66, F: 0.57, Ne: 0.58, Na: 1.66, Mg: 1.41, Al: 1.21, Si: 1.11, P: 1.07, S: 1.05,
  Cl: 1.02, Ar: 1.06, K: 2.03, Ca: 1.76, Sc: 1.70, Ti: 1.60, V: 1.53, Cr: 1.39, Mn: 1.39, Fe: 1.32, Co: 1.26, Ni: 1.24, Cu: 1.32, Zn: 1.22, Ga: 1.22,
  Ge: 1.20, As: 1.19, Se: 1.20, Br: 1.20, Kr: 1.16, Rb: 2.20, Sr: 1.95, Y: 1.90, Zr: 1.75, Nb: 1.64, Mo: 1.54, Tc: 1.47, Ru: 1.46, Rh: 1.42,
  Pd: 1.39, Ag: 1.45, Cd: 1.44, In: 1.42, Sn: 1.39, Sb: 1.39, Te: 1.38, I: 1.39, Xe: 1.40, Cs: 2.44, Ba: 2.15, La: 2.07, Ce: 2.04, Pr: 2.03,
  Nd: 2.01, Sm: 1.98, Eu: 1.98, Gd: 1.96, Tb: 1.94, Dy: 1.92, Ho: 1.92, Er: 1.89, Tm: 1.90, Yb: 1.87, Lu: 1.87, Hf: 1.75, Ta: 1.70, W: 1.62,
  Re: 1.51, Os: 1.44, Ir: 1.41, Pt: 1.36, Au: 1.36, Hg: 1.32, Tl: 1.45, Pb: 1.46, Bi: 1.48, U: 1.96, D: 0.31,
};
/** The same table's other radii, apart from COVALENT because elementOf reads any label with letters in that one as the element: PA1, CM1 and PO1 are a P, a C and a P unless the formula has Pa, Cm or Po. */
const RARE: Record<string, number> = { Pm: 1.99, Po: 1.40, At: 1.50, Rn: 1.50, Fr: 2.60, Ra: 2.21, Ac: 2.15, Th: 2.06, Pa: 2.00, Np: 1.90, Pu: 1.87, Am: 1.80, Cm: 1.69 };
/** (U too, which has its radius in COVALENT) */
const ACTINIDES = new Set(['Ac', 'Th', 'Pa', 'U', 'Np', 'Pu', 'Am', 'Cm', 'Bk', 'Cf']);
/** An element's covalent radius (Å), 1.5 for one with none. */
export const covalent = (el: string): number => (Object.hasOwn(COVALENT, el) ? COVALENT[el] : Object.hasOwn(RARE, el) ? RARE[el] : 1.5);
const BOND_TOLERANCE = 0.45;
/**
 * How far apart (Å) an actinide and an atom bonded to it are at most; undefined for any other pair, and for uranium and an atom
 * other than H and N, which go by the usual room over their radii. An actinide's sum of radii is the length of its longest bonds,
 * a cyclopentadienyl's carbons (Th–C 2.70 to 2.9 Å), so it has less room: the nitrogen of a nitrate bound by two oxygens is about
 * 3 Å off, which is no bond. A hydride is at about 2.1 Å; a tetrahydroborate's hydrogens, farther off, are the boron's alone.
 */
export function actinideReach(a: string, b: string): number | undefined {
  const [metal, other] = ACTINIDES.has(a) ? [a, b] : [b, a];
  if (!ACTINIDES.has(metal)) return undefined;
  if (other === 'H' || other === 'D') return 2.26;
  return metal !== 'U' || other === 'N' ? covalent(metal) + covalent(other) + 0.15 : undefined;
}
/** Growing stops here (a polymer or a network). */
export const MAX_ATOMS = 2000;

export interface XAtomSite {
  label: string;
  element: string;
  frac: V3;
  /** Cartesian U (Å²); isotropic: Uiso × I. */
  u: M3;
  anisotropic: boolean;
  occupancy: number;
  /** Disorder part ("" = none). */
  part: string;
}

export interface Structure {
  name: string;
  cell: [number, number, number, number, number, number];
  symops: [M3, V3][];
  atoms: XAtomSite[];
  /** Fractional → Cartesian (Å). */
  orth: M3;
  /** The space group the CIF names (not P 1) when it lists no symmetry operations for it but the identity (x,y,z): the structure is the asymmetric unit alone. */
  noSymmetry?: string;
  /** How many of the symmetry operations the CIF lists could not be read (and were left out). */
  unreadOps?: number;
  /**
   * Sites the CIF shares between two or more elements (a mixed-occupancy Fe/Mn site): each is drawn
   * as one atom, the element with the largest share (the first listed on a tie), and listed here with
   * every element's share, so what was left out is said.
   */
  sharedSites?: SharedSite[];
}

/** A site shared by two or more elements: the label drawn and each element's share (its occupancy). */
export interface SharedSite { label: string; shares: { element: string; occupancy: number }[] }

export interface GrownAtom {
  site: number;
  label: string;
  element: string;
  xyz: V3;
  u: M3;
  anisotropic: boolean;
  part: string;
  /** Its site's occupancy (_atom_site_occupancy), 1 when the file gives none. */
  occupancy: number;
  molecule: number;
  /** The asymmetric unit's own atom (not a copy): the one labelled. */
  own: boolean;
}

export interface Grown {
  atoms: GrownAtom[];
  bonds: [number, number][];
  molecules: number;
  /** False: stopped at MAX_ATOMS (a polymer). */
  complete: boolean;
}

/** A CIF that holds no structure that can be drawn, in plain words. */
export class CrystalError extends Error {}

/** Fractional → Cartesian (Å): a along x, b in the xy plane (the usual convention). */
export function orthogonalisation(a: number, b: number, c: number, alpha: number, beta: number, gamma: number): M3 {
  const [al, be, ga] = [alpha, beta, gamma].map((d) => (d * Math.PI) / 180);
  const v = Math.sqrt(Math.max(1e-12, 1 - Math.cos(al) ** 2 - Math.cos(be) ** 2 - Math.cos(ga) ** 2 + 2 * Math.cos(al) * Math.cos(be) * Math.cos(ga)));
  return [
    [a, b * Math.cos(ga), c * Math.cos(be)],
    [0, b * Math.sin(ga), (c * (Math.cos(al) - Math.cos(be) * Math.cos(ga))) / Math.sin(ga)],
    [0, 0, (c * v) / Math.sin(ga)],
  ];
}

/** "-x+1/2, y+1/2, -z+1/2" → [rotation, translation]. */
export function parseSymop(text: string): [M3, V3] {
  text = cifPlain(text).trim().replace(/^['"]|['"]$/g, '');
  const parts = text.toLowerCase().split(',').map((p) => p.trim());
  if (parts.length !== 3) throw new CrystalError(`The symmetry operation “${text}” could not be read.`);
  const rot: M3 = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const trans: V3 = [0, 0, 0];
  parts.forEach((part, row) => {
    // (each part only terms such as -x, +1/2, 2*y or x-y: "foo" is no operation, not a row of zeros;
    // a number is a decimal or one fraction, so 1/2/3 is no number rather than read as 1/2)
    if (!/^[+-]?(?:(?:\d+(?:\.\d*)?|\.\d+)(?:\/(?:\d+(?:\.\d*)?|\.\d+))?\*?[xyz]?|[xyz])(?:[+-](?:(?:\d+(?:\.\d*)?|\.\d+)(?:\/(?:\d+(?:\.\d*)?|\.\d+))?\*?[xyz]?|[xyz]))*$/.test(part.replace(/\s+/g, ''))) throw new CrystalError(`The symmetry operation “${text}” could not be read.`);
    for (const m of part.replace(/\s+/g, '').matchAll(/([+-]?)([\d./]*)\*?([xyz]?)/g)) {
      const [, sign, coef, v] = m;
      if (!coef && !v) continue;
      let value = 1;
      if (coef) {
        if (coef.includes('/')) { const [n, d] = coef.split('/'); value = parseFloat(n) / parseFloat(d); } else value = parseFloat(coef);
        if (!Number.isFinite(value)) throw new CrystalError(`The symmetry operation “${text}” could not be read.`);
      }
      if (sign === '-') value = -value;
      if (v) rot[row]['xyz'.indexOf(v)] += value; else trans[row] += value;
    }
  });
  // (a symmetry operation keeps volumes: its rotation's determinant is 1 or -1)
  if (Math.abs(Math.abs(det3(rot)) - 1) > 1e-6) throw new CrystalError(`The symmetry operation “${text}” could not be read.`);
  return [rot, trans];
}

/** Capital letter pairs that are a group's formula in a type symbol or label (NO3, PO4, CN), not an element. */
const FORMULA_PAIRS = new Set(['NO', 'PO', 'CN', 'CO', 'SO', 'OH', 'NH', 'CH', 'BO', 'HO', 'ON', 'OC', 'NC', 'CS', 'SC', 'BH', 'HN', 'HC', 'BF', 'PF', 'SF']);

/** Whether an operation is the identity, x,y,z (no turn, no shift, or a shift of whole cells). */
const isIdentity = ([rot, t]: [M3, V3]): boolean => rot.every((row, i) => row.every((v, j) => Math.abs(v - (i === j ? 1 : 0)) < 1e-9)) && t.every((v) => Math.abs(v - Math.round(v)) < 1e-9);

/**
 * Whether a space group's name is P 1, the group of the identity alone, however the CIF writes it:
 * the Hermann–Mauguin symbol with or without spaces, its full form P 1 1 1, with the group's number
 * after it in brackets ("P1 (1)"), or the Hall symbol P 1.
 */
function isP1(name: string): boolean {
  const n = cifPlain(name).replace(/[\s_'"]/g, '').replace(/\(1\)$/, '').toLowerCase();
  return n === 'p1' || n === 'p111';
}

const TWO_LETTER_UNLIKELY = new Set(['Cs', 'Ca', 'Co', 'Cu', 'Cd', 'Ce', 'Hf', 'Os', 'Np', 'Nb', 'Sc', 'Sn', 'In', 'Ho', 'Pb']);
/** Whether a symbol is an element's (any, also one not in COVALENT: Pu, Np, Th…). */
const isElement = (sym: string): boolean => sym === 'D' || (sym !== 'T' && elementNumber(sym) !== undefined);

/**
 * The element of an atom: its type symbol ("C", "O2-", "Cl1-" → "C", "O", "Cl"), else the letters its label starts with ("CL1" → "Cl",
 * "C12A" → "C"; "Cu1" → "Cu", but not where the file's `formula` has no copper). The formula's elements, when known.
 */
export function elementOf(label: string, typeSymbol: string | null | undefined, formula?: ReadonlySet<string>): string {
  for (const source of [typeSymbol, label]) {
    if (!source) continue;
    const m = /^([A-Za-z]{1,2})/.exec(source);
    if (!m) continue;
    const letters = m[1];
    const two = letters[0].toUpperCase() + letters.slice(1, 2).toLowerCase();
    // (a type symbol may name any element, Pu or Np, but one with no radius here only written exactly,
    // with nothing but a number or charge after it, so "NO3", "PO4" and "CN" stay N, P and C; a
    // label's letters only an element with a radius here, as before)
    const rest = source.slice(letters.length);
    // (a type symbol compared without case, PU or pu as Pu; and a label that is an element's
    // letters as written and a number, Pu1 with no type symbol, names that element too; review of PR #1074)
    const exact = (el: string) => source.toLowerCase().startsWith(el.toLowerCase()) && (el.length === letters.length ? /^[\d.+\-]*$/.test(rest) : true);
    // (but a capital pair that is a group's formula, NO3, PO4, CN, is never No, Po or Cn)
    // (a label in capitals, CM1, keeps its old reading: only a type symbol is compared without case)
    const asWritten = (el: string) => source.startsWith(el) || (source === typeSymbol && el.length === 2 && !FORMULA_PAIRS.has(el.toUpperCase()));
    // (and never one past curium, which no crystal structure here holds: CF3 stays C, HS H, OG O)
    // (and in a label where the file's formula has it: Np1, Pu, or Cf1 of "Cf4 C24 O24")
    const inFormula = (el: string) => el.length === 2 && !!formula?.has(el) && source.startsWith(el) && !/^[A-Za-z]/.test(rest);
    const known = (el: string) => el in COVALENT || (isElement(el) && inFormula(el)) || (isElement(el) && (elementNumber(el) ?? 0) <= 96 && exact(el) && asWritten(el) && (source === typeSymbol || (el.length === 2 && /^\d/.test(rest) && !TWO_LETTER_UNLIKELY.has(el))));
    // (in capitals CA1 and CU1 are carbons more often than calcium or copper; written Cu1, a capital, a small letter and a number, it is copper;
    // Cu or Cu(1) where the formula has copper. Ho1, with no formula to ask, is a hydrogen on oxygen)
    const spelled = letters === two && (formula ? formula.has(two) && !/^[A-Za-z]/.test(rest) : /^\d/.test(rest) && two[0] !== 'H');
    if (letters.length === 2 && known(two) && (source === typeSymbol || !TWO_LETTER_UNLIKELY.has(two) || spelled)) return two;
    const one = letters[0].toUpperCase();
    if (known(one)) return one;
    if (known(two)) return two;
  }
  return 'C';
}

/** The structure of a CIF data block. */
export function structureFromCif(block: CifBlock): Structure {
  const cell = ['length_a', 'length_b', 'length_c', 'angle_alpha', 'angle_beta', 'angle_gamma'].map((k) => cifNumber(block.get(`_cell_${k}`)));
  if (cell.some((v) => v === null || v <= 0)) throw new CrystalError('The CIF has no complete unit cell (a, b, c, α, β, γ).');
  const c6 = cell as [number, number, number, number, number, number];
  const orth = orthogonalisation(...c6);
  let opsText: string[] = [];
  // (the CIF 1.1 tags, the older _symmetry_ ones, and the dotted tags of DDLm CIF dictionaries)
  const OPS = ['_space_group_symop_operation_xyz', '_symmetry_equiv_pos_as_xyz', '_space_group_symop.operation_xyz'];
  for (const tag of OPS) {
    const loop = block.loopWith(tag);
    if (loop) { opsText = loop.get(tag)!; break; }
  }
  if (!opsText.length) { const one = block.get(...OPS); if (one) opsText = [one]; }
  // (CIF's ? and . are no value)
  opsText = opsText.filter((t) => !['', '?', '.'].includes(t.trim()));
  const symops: [M3, V3][] = [];
  for (const t of opsText.length ? opsText : ['x, y, z']) { try { symops.push(parseSymop(t)); } catch { /* skipped, and counted */ } }
  const unread = opsText.length - (opsText.length ? symops.length : 0);
  // (no operations other than the identity that can be read, for a space group that is not P 1: only the asymmetric unit can be drawn, which is said)
  let noSymmetry: string | undefined;
  if (symops.every(isIdentity)) {
    const value = (v: string | null) => (v === null || ['', '?', '.'].includes(v.trim()) ? null : v);
    const named = value(block.get('_space_group_name_h-m_alt', '_symmetry_space_group_name_h-m', '_space_group.name_h-m_alt', '_space_group_name_h-m_full', '_space_group.name_h-m_full',
      '_space_group_name_hall', '_symmetry_space_group_name_hall', '_space_group.name_hall'));
    const number = cifNumber(block.get('_space_group_it_number', '_symmetry_int_tables_number', '_space_group.it_number'));
    if (named !== null ? !isP1(named) : number !== null && number !== 1) noSymmetry = named !== null ? cifPlain(named).replace(/_/g, ' ').replace(/^['"]|['"]$/g, '').trim() : `No. ${number}`;
  }
  if (!symops.length) symops.push([ident3(), [0, 0, 0]]);
  const rows = block.rows('_atom_site_label');
  if (!rows.length) throw new CrystalError('The CIF lists no atoms (no _atom_site_ table).');
  const aniso = new Map(block.rows('_atom_site_aniso_label').map((r) => [r.get('_atom_site_aniso_label')!, r]));
  // U (in the CIF, relative to the reciprocal axes) → Cartesian: A N U N Aᵀ
  const recip = mT(inv3(orth));
  const nd = [0, 1, 2].map((k) => Math.hypot(recip[0][k], recip[1][k], recip[2][k]));
  const N: M3 = [[nd[0], 0, 0], [0, nd[1], 0], [0, 0, nd[2]]];
  const atoms: XAtomSite[] = [];
  const sum = block.get('_chemical_formula_sum') ?? '', formula = new Set(sum.match(/[A-Z][a-z]?/g) ?? []);
  for (const r of rows) {
    const label = r.get('_atom_site_label')!;
    const frac = ['x', 'y', 'z'].map((k) => cifNumber(r.get(`_atom_site_fract_${k}`)));
    if (frac.some((v) => v === null)) continue;
    const element = elementOf(label, r.get('_atom_site_type_symbol'), formula.size ? formula : undefined);
    let uiso = cifNumber(r.get('_atom_site_u_iso_or_equiv'));
    const biso = cifNumber(r.get('_atom_site_b_iso_or_equiv'));
    if (uiso === null && biso !== null) uiso = biso / (8 * Math.PI ** 2);
    const ui = uiso && uiso > 0 ? uiso : 0.03;
    let u: M3 = [[ui, 0, 0], [0, ui, 0], [0, 0, ui]];
    let anisotropic = false;
    const a = aniso.get(label);
    if (a) {
      const vals = ['11', '22', '33', '12', '13', '23'].map((ij) => cifNumber(a.get(`_atom_site_aniso_u_${ij}`)));
      if (vals.every((v) => v !== null)) {
        const [u11, u22, u33, u12, u13, u23] = vals as number[];
        u = mmul(mmul(mmul(mmul(orth, N), [[u11, u12, u13], [u12, u22, u23], [u13, u23, u33]]), N), mT(orth));
        anisotropic = true;
      }
    }
    const occ = cifNumber(r.get('_atom_site_occupancy'));
    const part = r.get('_atom_site_disorder_group') ?? '';
    atoms.push({ label, element, frac: frac as V3, u, anisotropic, occupancy: occ ?? 1, part: part === '.' || part === '?' ? '' : part });
  }
  if (!atoms.length) throw new CrystalError("The CIF's atoms have no positions.");
  const { kept, shared } = oneAtomPerSite(atoms);
  return { name: block.name, cell: c6, symops, atoms: kept, orth, ...(noSymmetry ? { noSymmetry } : {}), ...(unread ? { unreadOps: unread } : {}), ...(shared.length ? { sharedSites: shared } : {}) };
}

/**
 * A site shared by two or more elements (substitutional disorder: one place, the same disorder part,
 * an Fe and an Mn listed with their occupancies) as one atom, the element with the largest share (the
 * first listed on a tie), the way crystallography programs show such a site by default (Diamond draws
 * its representative atom; the CSD keeps a single representative position), rather than two atoms on
 * top of each other that a formula would count in full. The sites are given back so the figure can say
 * which they are (review of PR #1074).
 */
/**
 * The atom that stands for a site shared by several elements: the one with the largest share, the
 * first listed on a tie (as the figure draws the site, and as the molecule's formula counts it).
 */
export function siteMain<T>(site: readonly T[], share: (a: T) => number): T {
  return site.reduce((m, a) => (share(a) > share(m) ? a : m), site[0]);
}

function oneAtomPerSite(atoms: XAtomSite[]): { kept: XAtomSite[]; shared: SharedSite[] } {
  const at = (a: XAtomSite) => `${a.part}|${a.frac.map((v) => Math.round((v - Math.floor(v + 1e-6)) * 2000) % 2000).join(',')}`;
  const bySite = new Map<string, XAtomSite[]>();
  for (const a of atoms) { const k = at(a); const l = bySite.get(k); if (l) l.push(a); else bySite.set(k, [a]); }
  const drop = new Set<XAtomSite>();
  const shared: SharedSite[] = [];
  for (const l of bySite.values()) {
    if (new Set(l.map((a) => a.element)).size < 2) continue;
    const main = siteMain(l, (a) => a.occupancy);
    for (const a of l) if (a !== main) drop.add(a);
    shared.push({ label: main.label, shares: l.map((a) => ({ element: a.element, occupancy: a.occupancy })) });
  }
  return { kept: drop.size ? atoms.filter((a) => !drop.has(a)) : atoms, shared };
}

function bonded(a: XAtomSite, b: XAtomSite, distance: number): boolean {
  if (distance < 0.1) return false;
  if (a.part && b.part && a.part !== b.part && a.part !== '0' && b.part !== '0') return false;
  if ((a.element === 'H' || a.element === 'D') && (b.element === 'H' || b.element === 'D')) return false;
  return distance <= (actinideReach(a.element, b.element) ?? covalent(a.element) + covalent(b.element) + BOND_TOLERANCE);
}

/** A disorder part disordered about a special position (SHELXL's PART -1): it lies on top of its own symmetry copies, and bonds none of them. */
const ownCopiesOnly = (a: XAtomSite, b: XAtomSite): boolean => a.part === b.part && a.part.startsWith('-') && a.part !== '-0';

/** A cell and the 26 round it. */
const AROUND: V3[] = [0, -1, 1].flatMap((a) => [0, -1, 1].flatMap((b) => [0, -1, 1].map((c) => [a, b, c] as V3)));

/** The molecules of a structure: the asymmetric unit completed through bonds to its symmetry-related copies. */
export function grow(s: Structure): Grown {
  const ops = s.symops;
  const isIdent = (r: M3, t: V3) => r.every((row, i) => row.every((v, j) => Math.abs(v - (i === j ? 1 : 0)) < 1e-6)) && t.every((v) => Math.abs(v) < 1e-6);
  let identity = ops.findIndex(([r, t]) => isIdent(r, t));
  if (identity < 0) identity = 0;
  const fracOf = (i: number, op: number, shift: V3): V3 => {
    const [r, t] = ops[op];
    const f = mvec(r, s.atoms[i].frac);
    return [f[0] + t[0] + shift[0], f[1] + t[1] + shift[1], f[2] + t[2] + shift[2]];
  };
  const placed: GrownAtom[] = [];
  const where = new Map<string, number>();
  const key = (f: V3) => f.map((v) => Math.round(v * 2000)).join(',');
  const orthInv = inv3(s.orth);
  // which copy of the asymmetric unit each placed atom belongs to (an atom on a special position, to several)
  const copies: Set<string>[] = [];
  const copyOf = (i: number, op: number, shift: V3): string => {
    const own = mvec(ops[op][0], shiftOf[i] ?? [0, 0, 0]);
    return `${op}|${shift.map((v, k) => Math.round(v - own[k])).join(',')}`;
  };
  const add = (i: number, op: number, shift: V3): number | null => {
    const f = fracOf(i, op, shift);
    // (a place is one atom only for the same element and disorder part: two disordered sites on one place, such as Cl and Br, are both kept)
    const k = `${s.atoms[i].element}|${s.atoms[i].part}|${key(f)}`;
    const had = where.get(k);
    if (had !== undefined) { copies[had].add(copyOf(i, op, shift)); return had; }
    if (placed.length >= MAX_ATOMS) return null;
    copies.push(new Set([copyOf(i, op, shift)]));
    const rc = mmul(mmul(s.orth, ops[op][0]), orthInv);
    const at = s.atoms[i];
    placed.push({ site: i, label: at.label, element: at.element, xyz: mvec(s.orth, f), u: mmul(mmul(rc, at.u), mT(rc)), anisotropic: at.anisotropic, part: at.part, occupancy: at.occupancy, molecule: 0, own: false });
    where.set(k, placed.length - 1);
    return placed.length - 1;
  };
  // The asymmetric unit put together through its bonds first: a molecule written with some atoms
  // wrapped round to the other side of the cell (A at x = 0.99, B at x = 0.01) has the wrapped
  // ones moved back by a whole cell, next to the atoms they are bonded to, so the molecule is
  // placed once (and not again, one cell along, from the bonds across the cell face).
  // (only atoms in the same or a touching box of the cell, counted round the cell's faces, can be
  // bonded: boxes at least as thick as the longest bond, so the search isn't every pair; review F391)
  const far = 2 * s.atoms.reduce((m, a) => Math.max(m, covalent(a.element)), 0) + BOND_TOLERANCE;
  const axis = [0, 1, 2].map((k) => [s.orth[0][k], s.orth[1][k], s.orth[2][k]] as V3);
  const cross = (u: V3, v: V3): V3 => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const volume = Math.abs(det3(s.orth));
  // boxes along each axis: the cell's thickness across the other two axes over the bond length
  const per = [0, 1, 2].map((k) => Math.max(1, Math.min(64, Math.floor(volume / (norm3(cross(axis[(k + 1) % 3], axis[(k + 2) % 3])) || 1) / far) || 1)));
  const boxOf = (f: V3) => f.map((v, k) => Math.min(per[k] - 1, Math.floor((v - Math.floor(v)) * per[k]))) as V3;
  const boxKey = (b: V3) => (b[0] * per[1] + b[1]) * per[2] + b[2];
  const inBox = new Map<number, number[]>();
  s.atoms.forEach((a, i) => { const k = boxKey(boxOf(a.frac)); const l = inBox.get(k); if (l) l.push(i); else inBox.set(k, [i]); });
  const nearSites = (i: number): number[] => {
    const b = boxOf(s.atoms[i].frac);
    const keys = new Set<number>();
    for (let d0 = -1; d0 <= 1; d0++) for (let d1 = -1; d1 <= 1; d1++) for (let d2 = -1; d2 <= 1; d2++) {
      const w = (v: number, d: number, n: number) => (((v + d) % n) + n) % n;
      keys.add(boxKey([w(b[0], d0, per[0]), w(b[1], d1, per[1]), w(b[2], d2, per[2])]));
    }
    return [...keys].flatMap((k) => inBox.get(k) ?? []).sort((p, q) => p - q);
  };
  const shiftOf: (V3 | null)[] = s.atoms.map(() => null);
  for (let root = 0; root < s.atoms.length; root++) {
    if (shiftOf[root]) continue;
    shiftOf[root] = [0, 0, 0];
    const todo = [root];
    while (todo.length) {
      const i = todo.pop()!;
      const fi = s.atoms[i].frac, si = shiftOf[i]!;
      for (const j of nearSites(i)) {
        if (shiftOf[j]) continue;
        const fj = s.atoms[j].frac;
        // j moved as i was (as written, for most files), or else the copy of j nearest to i (i where it now is): by
        // its distance, among the cells round the one nearest along each axis, which in a slanted cell is not always it
        const apart = (t: V3) => norm3(mvec(s.orth, [fj[0] + t[0] - fi[0] - si[0], fj[1] + t[1] - fi[1] - si[1], fj[2] + t[2] - fi[2] - si[2]]));
        let t: V3 | null = bonded(s.atoms[i], s.atoms[j], apart(si)) ? si : null;
        if (!t) {
          const near: V3 = [0, 1, 2].map((k) => si[k] - Math.round(fj[k] - fi[k])) as V3;
          let least = Infinity;
          for (const c of AROUND) { const at: V3 = [near[0] + c[0], near[1] + c[1], near[2] + c[2]], d = apart(at); if (d < least && bonded(s.atoms[i], s.atoms[j], d)) { least = d; t = at; } }
        }
        if (!t) continue;
        shiftOf[j] = [t[0], t[1], t[2]];
        todo.push(j);
      }
    }
  }
  // (an asymmetric unit of more atoms than MAX_ATOMS is cut off here already: the structure is not complete)
  let complete = true;
  for (let i = 0; i < s.atoms.length; i++) { const k = add(i, identity, shiftOf[i]!); if (k !== null) placed[k].own = true; else complete = false; }
  // every copy of every atom that a placed atom is bonded to (each operation, at the lattice
  // shift nearest to it and the shifts next to that) is placed too, and so on
  const images = ops.map(([r, t]) => s.atoms.map((a) => { const f = mvec(r, a.frac); return [f[0] + t[0], f[1] + t[1], f[2] + t[2]] as V3; }));
  // (each image's place in Å, and each of the 27 neighbouring cells' offset in Å, worked out once:
  // a network grown to MAX_ATOMS in a high-symmetry group checks millions of candidates)
  const imageXyz = images.map((f0) => f0.map((f) => mvec(s.orth, f)));
  // an atom on a special position is the same image under many operations (48 of Fm-3m's 192 for
  // Na in NaCl): each place is tried once
  const tried: [number, number][] = [];
  const seenImage = new Set<string>();
  images.forEach((f0, op) => f0.forEach((f, j) => {
    const k = `${j}:${f.map((v) => Math.round((v - Math.floor(v)) * 2000) % 2000).join(',')}`;
    // (but every one of a part that bonds within its own copy, which says which copy it is)
    if (s.atoms[j].part.startsWith('-')) tried.push([op, j]);
    else if (!seenImage.has(k)) { seenImage.add(k); tried.push([op, j]); }
  }));
  const O = s.orth;
  // (a loop, not Math.max(...list), which overflows the stack past about 125,000 atoms)
  let largest = -Infinity;
  for (const a of s.atoms) largest = Math.max(largest, covalent(a.element));
  const reach = 2 * largest + BOND_TOLERANCE;
  const reach2 = reach * reach, nearly = reach + 1e-9;
  const spacing = orthInv.map((row) => 1 / Math.hypot(row[0], row[1], row[2]));
  // (the images by the box of the cell each is in, boxes at least as thick as the reach: only those in the same or a
  // touching box can come within it, so a placed atom isn't measured against every image of a large cell)
  const parts = spacing.map((d) => Math.max(1, Math.min(64, Math.floor(d / (reach + 1e-6)) || 1)));
  const partOf = (v: number, k: number) => Math.min(parts[k] - 1, Math.floor((v - Math.floor(v)) * parts[k]));
  const partKey = (a: number, b: number, c: number) => (a * parts[1] + b) * parts[2] + c;
  const imagesIn = new Map<number, number[]>();
  tried.forEach(([op, j], i) => {
    const f = images[op][j], k = partKey(partOf(f[0], 0), partOf(f[1], 1), partOf(f[2], 2)), l = imagesIn.get(k);
    if (l) l.push(i); else imagesIn.set(k, [i]);
  });
  // (in the order they are tried in, which gives the placed atoms their order; one list for each box, as many placed atoms share one)
  const nearLists = new Map<number, number[]>();
  const imagesNear = (f: readonly number[]): number[] => {
    const at = [0, 1, 2].map((k) => partOf(f[k], k)), key = partKey(at[0], at[1], at[2]);
    let list = nearLists.get(key);
    if (!list) {
      const round = (k: number) => [...new Set([-1, 0, 1].map((d) => (at[k] + d + parts[k]) % parts[k]))];
      list = [];
      for (const a of round(0)) for (const b of round(1)) for (const c of round(2)) for (const i of imagesIn.get(partKey(a, b, c)) ?? []) list.push(i);
      nearLists.set(key, list.sort((p, q) => p - q));
    }
    return list;
  };
  const queue = placed.map((_, i) => i);
  const queued = new Set(queue);
  // (an atom found to be in one more copy after it was looked at is looked at again: a part's own bonds go by its copies)
  const looked = new Map<number, number>();
  for (let qi = 0; qi < queue.length; qi++) {
    const here = placed[queue[qi]];
    looked.set(queue[qi], copies[queue[qi]].size);
    const hf = mvec(orthInv, here.xyz);
    const [hx, hy, hz] = here.xyz;
    for (const i of imagesNear(hf)) {
      const [op, j] = tried[i];
      const f = images[op][j], c = imageXyz[op][j];
      const n0 = Math.round(hf[0] - f[0]), n1 = Math.round(hf[1] - f[1]), n2 = Math.round(hf[2] - f[2]);
      // a neighbouring cell along an axis is tried only when it can come within reach (an image
      // u cells along an axis is at least u × the spacing of the cell's faces across it away)
      const u0 = f[0] + n0 - hf[0], u1 = f[1] + n1 - hf[1], u2 = f[2] + n2 - hf[2];
      // (u is at most half a cell, so when the image itself is out of reach along an axis, so is the
      // one a cell either side of it: most images are passed over here. Rounding can leave u a hair
      // over half, 0.5000000000000001, with the image on its other side within reach: hence the slack)
      if (Math.abs(u0) * spacing[0] > nearly || Math.abs(u1) * spacing[1] > nearly || Math.abs(u2) * spacing[2] > nearly) continue;
      for (let a = -1; a <= 1; a++) {
        if (Math.abs(u0 + a) * spacing[0] > reach) continue;
        for (let b = -1; b <= 1; b++) {
          if (Math.abs(u1 + b) * spacing[1] > reach) continue;
          for (let e = -1; e <= 1; e++) {
            if (Math.abs(u2 + e) * spacing[2] > reach) continue;
            const t0 = n0 + a, t1 = n1 + b, t2 = n2 + e;
            const dx = c[0] + O[0][0] * t0 + O[0][1] * t1 + O[0][2] * t2 - hx;
            const dy = c[1] + O[1][0] * t0 + O[1][1] * t1 + O[1][2] * t2 - hy;
            const dz = c[2] + O[2][0] * t0 + O[2][1] * t1 + O[2][2] * t2 - hz;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 > reach2) continue;
            const d = Math.sqrt(d2);
            if (!bonded(s.atoms[here.site], s.atoms[j], d)) continue;
            if (ownCopiesOnly(s.atoms[here.site], s.atoms[j]) && !copies[queue[qi]].has(copyOf(j, op, [t0, t1, t2]))) continue;
            const g = add(j, op, [t0, t1, t2]);
            if (g === null) complete = false;
            else if (!queued.has(g)) { queued.add(g); queue.push(g); }
            else if (s.atoms[j].part.startsWith('-') && looked.has(g) && copies[g].size > looked.get(g)!) { looked.delete(g); queue.push(g); }
          }
        }
      }
    }
  }
  // bonds between the atoms placed: only atoms in the same or a touching box can be bonded (boxes
  // as wide as the longest bond the growth above accepts, 4 Å at least, so no bond it grew along is missed)
  const bonds: [number, number][] = [];
  const box = Math.max(4, reach);
  const cell = (v: number) => Math.floor(v / box);
  const boxes = new Map<string, number[]>();
  placed.forEach((p, i) => {
    const k = `${cell(p.xyz[0])},${cell(p.xyz[1])},${cell(p.xyz[2])}`;
    const list = boxes.get(k);
    if (list) list.push(i); else boxes.set(k, [i]);
  });
  for (let i = 0; i < placed.length; i++) {
    const [x, y, z] = placed[i].xyz;
    const cx = cell(x), cy = cell(y), cz = cell(z);
    const near: number[] = [];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) for (const j of boxes.get(`${cx + a},${cy + b},${cz + c}`) ?? []) if (j > i) near.push(j);
    near.sort((p, q) => p - q);
    for (const j of near) {
      const d = norm3(sub3(placed[j].xyz, placed[i].xyz));
      const p = s.atoms[placed[i].site], q = s.atoms[placed[j].site];
      if (d <= reach && bonded(p, q, d) && (!ownCopiesOnly(p, q) || [...copies[i]].some((c) => copies[j].has(c)))) bonds.push([i, j]);
    }
  }
  // molecules: connected pieces
  const parent = placed.map((_, i) => i);
  const find = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  for (const [i, j] of bonds) parent[find(i)] = find(j);
  const roots = new Map<number, number>();
  placed.forEach((g, i) => { const r = find(i); if (!roots.has(r)) roots.set(r, roots.size); g.molecule = roots.get(r)!; });
  return { atoms: placed, bonds, molecules: roots.size, complete };
}

// ---------------------------------------------------------------- the table

/** "C12 H14 N O2" → "C_{12}H_{14}NO_{2}". */
function formulaMarked(text: string): string {
  const out = [...text.matchAll(/([A-Z][a-z]?)\s*([\d.]*)/g)].map(([, el, n]) => el + (n && n !== '1' ? `_{${n}}` : ''));
  return out.join('') || cifMarked(text);
}

/** A Hermann–Mauguin symbol as printed: "P 21/c" and "P2(1)/c" → "*P*2_{1}/*c*", "P -1" → "*P*1̄"; a monoclinic full symbol in its short form ("P 1 21/c 1" → *P*2_{1}/*c*). */
export function spaceGroupMarked(text: string): string {
  // (a screw axis written with an underscore, "P 2_1/c", is 2₁ as "P 21/c" writes it: never split
  // into 2 and 1; one straight after it, "P2_12_12_1", is the next part. An underscore between two
  // numbers that is not a screw axis n_m, m less than n ("P_21_21_21"), is a space as any other;
  // so is every underscore of a symbol written with them for spaces from its lattice letter on,
  // "P_4_2_2" or "P_43_21_2")
  // (SHELXL writes a screw axis in brackets, "P2(1)/c", "Pna2(1)")
  // (a full symbol with no spaces, "P121/c1", "C12/c1", in its short form too; the setting of an R lattice after a colon, "R -3 c H")
  const plain = cifPlain(text).trim().replace(/([2346])\(([1-5])\)/g, (all, n: string, m: string) => (Number(m) < Number(n) ? `${n}_${m}` : all)).replace(/^([A-Z])1((?:2(?:_?1)?)?(?:\/?[a-z])?)1$/, (all, l: string, axis: string) => (axis ? `${l} ${axis}` : all))
    .replace(/^(R.*\S)\s+:?([HR])$/i, (_all, symbol: string, setting: string) => `${symbol}:${setting.toUpperCase()}`);
  const screws = /^[A-Za-z]_/.test(plain) ? plain : plain.replace(/(\d)_(\d)(?=(\d)?)/g, (all, n: string, m: string, more?: string) => (Number(m) < Number(n) ? `${n}\u2060${m}` + (more ? ' ' : '') : all));
  let parts = screws.replace(/_/g, ' ').split(/\s+/).filter(Boolean);
  if (parts.length === 4 && parts.filter((p) => p === '1').length === 2) parts = [parts[0], ...parts.slice(1).filter((p) => p !== '1')];
  // (with its screw axes written with underscores, two other digits together are two rotation axes: the 22 of "P6_522",
  // the 32 of "P4_332"; with none, two digits are a screw axis only where one n_m has m less than n: "P 65 2 2", not "F23")
  // (nor on an R lattice, whose "R32" is R 3 2, also in its hexagonal setting, "H32"; nor the 31 of "P31m" and "P31c", P 3 1 m
  // and P 3 1 c: no space group has a 3_1 axis with a mirror or glide after it. International Tables, vol. A, nos. 155, 157, 159)
  // (a 21 beside an axis with an underscore, "P 4_3 21 2", is still 2_1: a fourfold axis has no 2 1 after it, as a threefold one has, "P3_121")
  const marked = screws.includes('\u2060'), trigonal = /31\s*[mc]/i.test(plain), tetragonal = /4\u2060/.test(screws), rhombohedral = /^\s*[RH]/i.test(plain);
  const axes = (p: string) => (marked ? p.replace(/(\d)\u2060(\d)/g, '$1_{$2}').replace(/^21(?=2?$)/, (axis) => (tetragonal ? '2_{1}' : axis)) : p.replace(notAfter(/(\d)(\d)(?!\d)/g, /[\d_]/), (all, n: string, m: string) => (!rhombohedral && Number(m) < Number(n) && !(trigonal && n + m === '31') ? `${n}_{${m}}` : all)));
  return parts.map((p) => axes(p.replace(/-(\d)/g, '$1̅')).replace(/([A-Za-z])/g, '*$1*')).join('').replace(/\*\*/g, '');
}

/**
 * The criterion for an observed reflection as the table prints it ("I>2\s(I)" → "*I* > 2σ(*I*)",
 * "I>2u(I)" → "*I* > 2*u*(*I*)"), from the CIF's _reflns_threshold_expression (or the older
 * _reflns_observed_criterion it replaced). The tag is free text: σ is written \s, s, sig or sigma,
 * a standard uncertainty u (the CIF core dictionary's own example, 'I>2u(I)'), and the quantity I,
 * F, Fo or F² (F^2^, F2); text of another form is shown as the CIF gives it. The usual
 * "*I* ≥ 2σ(*I*)" only when the CIF gives none.
 */
export function thresholdMarked(expression: string | null): string {
  if (expression === null || ['', '?', '.'].includes(expression.trim())) return '*I* ≥ 2σ(*I*)';
  // (SHELXL-97's ">2sigma(I)" leaves the quantity out)
  const said = cifPlain(expression).trim(), of = /^[>≥].*\(\s*([^()\s]{1,6})\s*\)$/.exec(said)?.[1] ?? '';
  const m = /^\s*(I|F(?:o|~o~)?(?:\^?2\^?)?)\s*(>=|≥|>)\s*(\d+(?:\.\d+)?)\s*\*?\s*(σ|sigma|sig|s|u)\s*\(\s*(I|F(?:o|~o~)?(?:\^?2\^?)?)\s*\)\s*$/i.exec(of + said);
  if (!m || m[1].toLowerCase() !== m[5].toLowerCase()) return cifMarked(expression.trim());
  // (F², however it is written, as the table writes it; Fo as F with the subscript o)
  const q = (t: string) => { const sq = /2\^?$/.test(t), o = /o~?$/i.test(t.replace(/\^?2\^?$/, '')); return `*F*${o ? '_{o}' : ''}${sq ? '^{2}' : ''}`; };
  const v = /^i$/i.test(m[1]) ? '*I*' : q(m[1]);
  return `${v} ${m[2] === '>' ? '>' : '≥'} ${m[3]}${m[4].toLowerCase() === 'u' ? '*u*' : 'σ'}(${v})`;
}

/** [key, label, value] rows of the crystal data and structure refinement table (see the module's text); `keepEmpty`: rows the CIF has no value for too, with ''. */
export function crystalTable(block: CifBlock, keepEmpty = false): [string, string, string][] {
  const g = (...t: string[]) => block.get(...t);
  const val = (tag: string) => { const v = g(tag); return v !== null ? cifMarked(v) : null; };
  const join = (parts: (string | null)[], sep = ', ') => { const f = parts.filter((p): p is string => !!p); return f.length ? f.join(sep) : null; };
  const rows: [string, string, string | null][] = [];
  let ccdc = g('_database_code_depnum_ccdc_archive', '_database_code_ccdc');
  if (ccdc) ccdc = cifPlain(ccdc).replace(/^CCDC\s*/i, '').trim();
  rows.push(['code', 'Identification code', block.name || null]);
  rows.push(['ccdc', 'CCDC deposition number', ccdc]);
  const formula = g('_chemical_formula_sum');
  rows.push(['formula', 'Empirical formula', formula ? formulaMarked(formula) : null]);
  rows.push(['weight', 'Formula weight', val('_chemical_formula_weight')]);
  const temp = g('_diffrn_ambient_temperature', '_cell_measurement_temperature');
  rows.push(['temperature', 'Temperature/K', temp ? cifMarked(temp) : null]);
  rows.push(['system', 'Crystal system', val('_space_group_crystal_system') ?? val('_symmetry_cell_setting')]);
  const sg = g('_space_group_name_h-m_alt', '_symmetry_space_group_name_h-m');
  rows.push(['space_group', 'Space group', sg ? spaceGroupMarked(sg) : null]);
  for (const [k, label, tag] of [
    ['a', '*a*/Å', '_cell_length_a'], ['b', '*b*/Å', '_cell_length_b'], ['c', '*c*/Å', '_cell_length_c'],
    ['alpha', 'α/°', '_cell_angle_alpha'], ['beta', 'β/°', '_cell_angle_beta'], ['gamma', 'γ/°', '_cell_angle_gamma'],
    ['volume', 'Volume/Å^{3}', '_cell_volume'], ['z', '*Z*', '_cell_formula_units_z'],
    ['density', 'ρ_{calc}/g cm^{−3}', '_exptl_crystal_density_diffrn'], ['mu', 'μ/mm^{−1}', '_exptl_absorpt_coefficient_mu'],
    ['f000', '*F*(000)', '_exptl_crystal_f_000'],
  ]) rows.push([k, label, val(tag)]);
  const size = ['max', 'mid', 'min'].map((k) => g(`_exptl_crystal_size_${k}`));
  rows.push(['size', 'Crystal size/mm^{3}', size.every(Boolean) ? size.map((s) => cifPlain(s!)).join(' × ') : null]);
  let rad = g('_diffrn_radiation_type');
  const wave = g('_diffrn_radiation_wavelength');
  if (rad) rad = cifPlain(rad).replace(/^\s*([A-Z][a-z]?)\s*K\s*(?:α|a\b)/, '$1 Kα');
  rows.push(['radiation', 'Radiation', join([rad ? cifMarked(rad) : null, wave ? (rad ? `(λ = ${cifPlain(wave)})` : `λ = ${cifPlain(wave)}`) : null], ' ')]);
  const t0 = cifNumber(g('_diffrn_reflns_theta_min')), t1 = cifNumber(g('_diffrn_reflns_theta_max'));
  rows.push(['two_theta', '2Θ range for data collection/°', t0 !== null && t1 !== null ? `${(2 * t0).toFixed(2)} to ${(2 * t1).toFixed(2)}` : null]);
  const limits: string[] = [];
  for (const axis of 'hkl') {
    const lo = g(`_diffrn_reflns_limit_${axis}_min`), hi = g(`_diffrn_reflns_limit_${axis}_max`);
    if (lo !== null && hi !== null) limits.push(`${lo.replace('-', '−')} ≤ *${axis}* ≤ ${hi}`);
  }
  rows.push(['index', 'Index ranges', limits.length === 3 ? limits.join(', ') : null]);
  rows.push(['collected', 'Reflections collected', val('_diffrn_reflns_number')]);
  const total = g('_reflns_number_total');
  const rint = g('_diffrn_reflns_av_r_equivalents'), rsig = g('_diffrn_reflns_av_uneti/neti', '_diffrn_reflns_av_sigmai/neti');
  const extra = join([rint ? `*R*_{int} = ${rint}` : null, rsig ? `*R*_{sigma} = ${rsig}` : null]);
  rows.push(['independent', 'Independent reflections', total ? total + (extra ? ` [${extra}]` : '') : null]);
  const drp = [g('_refine_ls_number_reflns'), g('_refine_ls_number_restraints'), g('_refine_ls_number_parameters')];
  rows.push(['data', 'Data/restraints/parameters', drp.every((v) => v !== null) ? drp.join('/') : null]);
  rows.push(['gof', 'Goodness-of-fit on *F*^{2}', val('_refine_ls_goodness_of_fit_ref')]);
  const r1 = g('_refine_ls_r_factor_gt'), wr2 = g('_refine_ls_wr_factor_gt');
  rows.push(['r_gt', `Final *R* indexes [${thresholdMarked(g('_reflns_threshold_expression', '_reflns_observed_criterion'))}]`, join([r1 ? `*R*_{1} = ${r1}` : null, wr2 ? `w*R*_{2} = ${wr2}` : null])]);
  const r1a = g('_refine_ls_r_factor_all'), wr2a = g('_refine_ls_wr_factor_ref');
  rows.push(['r_all', 'Final *R* indexes [all data]', join([r1a ? `*R*_{1} = ${r1a}` : null, wr2a ? `w*R*_{2} = ${wr2a}` : null])]);
  const peak = g('_refine_diff_density_max'), hole = g('_refine_diff_density_min');
  rows.push(['peak', 'Largest diff. peak/hole/e Å^{−3}', peak && hole ? `${peak}/${hole.replace('-', '−')}` : null]);
  rows.push(['flack', 'Flack parameter', val('_refine_ls_abs_structure_flack')]);
  if (keepEmpty) return rows.map(([k, l, v]) => [k, l, v ?? '']);
  return rows.filter((r): r is [string, string, string] => !!r[2]);
}

/** Table text marks (*italic*, _{sub}, ^{sup}) as HTML. */
export function marksHtml(text: string): string {
  const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return esc.replace(/\*([^*]+)\*/g, '<i>$1</i>').replace(/_\{([^}]*)\}/g, '<sub>$1</sub>').replace(/\^\{([^}]*)\}/g, '<sup>$1</sup>');
}

/** Table text marks as plain text (for a tab-separated copy). */
export const marksPlain = (text: string): string => text.replace(/\*([^*]+)\*/g, '$1').replace(/_\{([^}]*)\}/g, '$1').replace(/\^\{([^}]*)\}/g, '$1');
