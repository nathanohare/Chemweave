// d-Orbital splitting diagrams (Chemistry ▸ Orbitals ▸ d-Orbital Splitting): a metal ion's five d
// orbitals on the left, as in the free ion, and the levels they split into in a coordination
// field on the right, joined by dashed lines and filled with the ion's d electrons in the
// high-spin or low-spin way. The diagram is an MO diagram (mo.ts) with MoSpec.dsplit set, so its
// levels are dragged, clicked and renamed on the page as an MO diagram's are, and it is saved
// wherever an MO diagram is. Everything here is filled in automatically from the dialog or Side
// Panel's choices, and every part can still be changed by hand.
//
// The chemistry is from Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed. (Pearson, 2014),
// chapter 10, and Krishnamurthy and Schaap, J. Chem. Educ. 1969, 46, 799, cited where each value
// is used.

import type { MoLevel, MoSpec } from './mo';
import type { Finding } from '../warnings/control';
import { SYMBOLS, elementNumber, tablePosition } from '../chem/elements';

export type DGeometry = 'oh' | 'td' | 'sq' | 'tbp' | 'spy' | 'jt' | 'lin' | 'tpl' | 'pbp';

/** What a d-orbital splitting diagram is of (MoSpec.dsplit). */
export interface DSplit {
  geometry: DGeometry;
  /** The metal ion, as markup (Co^{3+}); text that is no ion is kept as typed. */
  ion: string;
  /** The d electrons, 0 to 10: from the ion when it is typed, and changeable by hand. */
  d: number;
  /** How they are put in: one in each orbital before any pair (high), or the lower levels filled first (low). */
  spin: 'high' | 'low';
  /** The splitting's name, as markup (Δ_{o}). */
  label: string;
  /** A double-headed arrow with the splitting's name between the top level and the one below it. */
  arrow: boolean;
  /** Two short lines under the diagram: the spin, d count and unpaired electrons, and the LFSE (or the spin-only moment). */
  readouts: boolean;
  /** A dotted line across the split levels at their weighted average energy (the barycenter). */
  barycenter?: boolean;
  /** Flip the free ion and split levels horizontally (split levels on the left, free ion on the right). */
  mirrored?: boolean;
  /**
   * The sample complex's formula put as the middle title by picking it (DSPLIT_PRESETS): while the title
   * is still this text it is automatic, and another ion or geometry changes it. Empty: the title is no
   * sample's, so one typed by hand stays, even when it is a sample complex's formula. Not set: a diagram
   * saved before there was a mark (see sampleOf).
   */
  presetTitle?: string;
}

/** One set of d orbitals in a field: its name (markup), how many orbitals, its energy in units of the splitting and where it is drawn (0 to 1). */
export interface DSet { label: string; n: number; lf?: number; at: number }

export interface DGeo { id: DGeometry; name: string; pointGroup?: string; cn?: number; delta: string; sets: DSet[] }

/** Where a set is drawn from its energy in units of the splitting: the free ion's level (the average) at 0.55. */
const place = (lf: number): number => Math.round((0.55 + 0.7 * lf) * 1000) / 1000;

/**
 * The coordination fields.
 * - Octahedral (Oh, CN 6): t2g at −2/5 Δo and eg at +3/5 Δo relative to the barycenter
 *   (Miessler, Fischer and Tarr, 5th ed., section 10.3.3, p. 374, and Figure 10.11).
 * - Tetrahedral (Td, CN 4): e at −3/5 Δt below t2 at +2/5 Δt (section 10.3.5, p. 381, Figure 10.18).
 * - Square planar (D4h, CN 4): b2g (dxy) < eg (dxz, dyz) < a1g (dz²) ≪ b1g (dx²−y²)
 *   (section 10.3.4, pp. 379–380, Figure 10.16).
 * - Trigonal bipyramidal (D3h, CN 5): e″ (dxz, dyz at −0.272 Δo) < e′ (dxy, dx²−y² at −0.082 Δo)
 *   < a1′ (dz² at +0.706 Δo) (Table 10.4, p. 363).
 * - Square pyramidal (C4v, CN 5): e (dxz, dyz at −0.457 Δo) < b2 (dxy at −0.086 Δo)
 *   < a1 (dz² at +0.086 Δo) < b1 (dx²−y² at +0.914 Δo) (Table 10.4, p. 363).
 * - Tetragonal elongated (D4h, CN 6, Jahn–Teller axial z-out distortion of Oh):
 *   eg (dxz, dyz) < b2g (dxy) < a1g (dz²) < b1g (dx²−y²) (section 10.3.4, pp. 377–379, Figure 10.14).
 * - Linear (D∞h, CN 2): δg (dx²−y², dxy at −0.628 Δo) < πg (dxz, dyz at +0.114 Δo)
 *   < σg+ (dz² at +1.028 Δo) (Table 10.4, p. 363).
 * - Trigonal planar (D3h, CN 3): e″ (dxz, dyz at −0.386 Δo) < a1′ (dz² at −0.321 Δo)
 *   < e′ (dxy, dx²−y² at +0.546 Δo) (Krishnamurthy and Schaap, J. Chem. Educ. 1969, 46, 799, Table II).
 * - Pentagonal bipyramidal (D5h, CN 7): e1″ (dxz, dyz at −0.528 Δo) < e2′ (dxy, dx²−y² at +0.282 Δo)
 *   < a1′ (dz² at +0.493 Δo) (Table 10.4, p. 363).
 *
 * Non-cubic geometries depend on more than one splitting parameter, so lf is omitted (lfse is null
 * and readoutLines shows the spin-only magnetic moment μS).
 */
export const D_GEOMETRIES: DGeo[] = [
  { id: 'oh', name: 'Octahedral', pointGroup: 'O_{h}', cn: 6, delta: 'Δ_{o}', sets: [{ label: 't_{2g}', n: 3, lf: -0.4, at: place(-0.4) }, { label: 'e_{g}', n: 2, lf: 0.6, at: place(0.6) }] },
  { id: 'td', name: 'Tetrahedral', pointGroup: 'T_{d}', cn: 4, delta: 'Δ_{t}', sets: [{ label: 'e', n: 2, lf: -0.6, at: place(-0.6) }, { label: 't_{2}', n: 3, lf: 0.4, at: place(0.4) }] },
  {
    id: 'sq', name: 'Square Planar', pointGroup: 'D_{4h}', cn: 4, delta: 'Δ_{1}',
    sets: [{ label: 'b_{2g}', n: 1, at: 0.06 }, { label: 'e_{g}', n: 2, at: 0.2 }, { label: 'a_{1g}', n: 1, at: 0.36 }, { label: 'b_{1g}', n: 1, at: 0.97 }],
  },
  {
    id: 'tbp', name: 'Trigonal Bipyramidal', pointGroup: 'D_{3h}', cn: 5, delta: 'Δ',
    sets: [{ label: 'e″', n: 2, at: 0.14 }, { label: 'e′', n: 2, at: 0.40 }, { label: 'a_{1}′', n: 1, at: 0.95 }],
  },
  {
    id: 'spy', name: 'Square Pyramidal', pointGroup: 'C_{4v}', cn: 5, delta: 'Δ',
    sets: [{ label: 'e', n: 2, at: 0.08 }, { label: 'b_{2}', n: 1, at: 0.30 }, { label: 'a_{1}', n: 1, at: 0.50 }, { label: 'b_{1}', n: 1, at: 0.95 }],
  },
  {
    id: 'jt', name: 'Tetragonal Elongated', pointGroup: 'D_{4h}', cn: 6, delta: 'Δ',
    sets: [{ label: 'e_{g}', n: 2, at: 0.10 }, { label: 'b_{2g}', n: 1, at: 0.30 }, { label: 'a_{1g}', n: 1, at: 0.72 }, { label: 'b_{1g}', n: 1, at: 0.95 }],
  },
  {
    id: 'lin', name: 'Linear', pointGroup: 'D_{∞h}', cn: 2, delta: 'Δ',
    sets: [{ label: 'δ_{g}', n: 2, at: 0.10 }, { label: 'π_{g}', n: 2, at: 0.48 }, { label: 'σ_{g}^{+}', n: 1, at: 0.95 }],
  },
  {
    id: 'tpl', name: 'Trigonal Planar', pointGroup: 'D_{3h}', cn: 3, delta: 'Δ',
    sets: [{ label: 'e″', n: 2, at: 0.12 }, { label: 'a_{1}′', n: 1, at: 0.34 }, { label: 'e′', n: 2, at: 0.95 }],
  },
  {
    id: 'pbp', name: 'Pentagonal Bipyramidal', pointGroup: 'D_{5h}', cn: 7, delta: 'Δ',
    sets: [{ label: 'e_{1}″', n: 2, at: 0.10 }, { label: 'e_{2}′', n: 2, at: 0.68 }, { label: 'a_{1}′', n: 1, at: 0.95 }],
  },
];

/** A textbook coordination complex preset for starting a d-orbital splitting diagram. */
export interface DSplitPreset {
  id: string;
  name: string;
  title: string;
  geometry: DGeometry;
  ion: string;
  d: number;
  spin: 'high' | 'low';
  note: string;
}

export const DSPLIT_PRESETS: readonly DSplitPreset[] = [
  { id: 'co-nh3-6', name: '[Co(NH₃)₆]³⁺', title: '[Co(NH_{3})_{6}]^{3+}', geometry: 'oh', ion: 'Co^{3+}', d: 6, spin: 'low', note: 'Octahedral low-spin d⁶' },
  { id: 'fe-h2o-6', name: '[Fe(H₂O)₆]²⁺', title: '[Fe(H_{2}O)_{6}]^{2+}', geometry: 'oh', ion: 'Fe^{2+}', d: 6, spin: 'high', note: 'Octahedral high-spin d⁶' },
  { id: 'ni-cn-4', name: '[Ni(CN)₄]²⁻', title: '[Ni(CN)_{4}]^{2−}', geometry: 'sq', ion: 'Ni^{2+}', d: 8, spin: 'low', note: 'Square planar diamagnetic d⁸' },
  { id: 'cu-h2o-6', name: '[Cu(H₂O)₆]²⁺', title: '[Cu(H_{2}O)_{6}]^{2+}', geometry: 'jt', ion: 'Cu^{2+}', d: 9, spin: 'low', note: 'Jahn–Teller elongated d⁹' },
  { id: 'fe-co-5', name: 'Fe(CO)₅', title: 'Fe(CO)_{5}', geometry: 'tbp', ion: 'Fe', d: 8, spin: 'low', note: 'Trigonal bipyramidal d⁸' },
  { id: 'co-cl-4', name: '[CoCl₄]²⁻', title: '[CoCl_{4}]^{2−}', geometry: 'td', ion: 'Co^{2+}', d: 7, spin: 'high', note: 'Tetrahedral high-spin d⁷' },
  { id: 'ag-nh3-2', name: '[Ag(NH₃)₂]⁺', title: '[Ag(NH_{3})_{2}]^{+}', geometry: 'lin', ion: 'Ag^{+}', d: 10, spin: 'low', note: 'Linear two-coordinate d¹⁰' },
];

export const dGeometry = (id: DGeometry | string | undefined): DGeo => D_GEOMETRIES.find((g) => g.id === id) ?? D_GEOMETRIES[0];

const SUP: Record<string, string> = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁺': '+', '⁻': '-', '−': '-' };
const ROMAN: Record<string, number> = { 0: 0, I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9 };

/**
 * A metal ion as typed: Co3+, Co^{3+}, Co³⁺, Co+3, Co(III), Fe(−II), Fe2+, Fe+++, fe3+, Cu+, Ni
 * (no charge). The symbol may be typed in lower case. Null: not an element and a charge.
 */
export function parseIon(text: string): { symbol: string; z: number; charge: number } | null {
  const t = [...text].map((c) => SUP[c] ?? c).join('').replace(/[\s^{}_]/g, '');
  const el = '([A-Za-z][a-z]?)';
  let m = new RegExp(`^${el}\\(([+-]?)([0IVX]+)\\)$`).exec(t);
  let sym: string, charge: number;
  if (m) {
    if (!(m[3] in ROMAN)) return null;
    sym = m[1]; charge = ROMAN[m[3]] * (m[2] === '-' ? -1 : 1);
  } else if ((m = new RegExp(`^${el}(\\d+)([+-])$`).exec(t))) {
    sym = m[1]; charge = Number(m[2]) * (m[3] === '-' ? -1 : 1);
  } else if ((m = new RegExp(`^${el}(\\++|-+)$`).exec(t))) {
    // one sign for each charge: Fe+++
    sym = m[1]; charge = m[2].length * (m[2][0] === '-' ? -1 : 1);
  } else if ((m = new RegExp(`^${el}([+-])(\\d+)$`).exec(t))) {
    sym = m[1]; charge = Number(m[3]) * (m[2] === '-' ? -1 : 1);
  } else if ((m = new RegExp(`^${el}$`).exec(t))) {
    sym = m[1]; charge = 0;
  } else return null;
  const symbol = sym[0].toUpperCase() + sym.slice(1).toLowerCase();
  const z = elementNumber(symbol);
  if (!z || SYMBOLS[z] !== symbol) return null;
  return { symbol, z, charge };
}

/** An ion as markup: Co^{3+}, Cu^{+}, Ni. */
export const ionMarkup = (ion: { symbol: string; charge: number }): string =>
  (ion.charge ? `${ion.symbol}^{${Math.abs(ion.charge) > 1 ? Math.abs(ion.charge) : ''}${ion.charge > 0 ? '+' : '−'}}` : ion.symbol);

const POST_TRANSITION_Z = new Set([31, 32, 49, 50, 51, 81, 82, 83]);
const ANOMALOUS_S1_Z = new Set([24, 29, 41, 42, 44, 45, 47, 78, 79]);
const SUP_OUT: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };

/** Non-negative digits as Unicode superscripts (6 → ⁶, 10 → ¹⁰). */
export const supDigits = (n: number): string => [...String(n)].map((c) => SUP_OUT[c] ?? c).join('');

/**
 * The d electrons of a d-block ion (its group number less its charge, since a transition metal ion
 * loses its s electrons first: Miessler, Fischer and Tarr, 5th ed., section 2.2.4; Table 10.6,
 * p. 374, lists V²⁺ to Zn²⁺ as d³ to d¹⁰ and Ti³⁺ to Co³⁺ as d¹ to d⁶) or of a post-transition
 * main-group metal cation in rows 4 to 6 (Ga, Ge, In, Sn, Sb, Tl, Pb, Bi) whose outer s/p electrons
 * are partially or fully removed leaving the closed (n−1)d¹⁰ core intact (Table 2.2, p. 36).
 * Null: not such an ion, or a count outside 0 to 10.
 */
export function dCount(z: number, charge: number): number | null {
  const p = tablePosition(z);
  if (!p || p.row < 4 || p.row > 6) return null;
  if (p.col >= 3 && p.col <= 12) {
    const d = p.col - charge;
    return d >= 0 && d <= 10 ? d : null;
  }
  if (POST_TRANSITION_Z.has(z) && charge >= 1 && p.col - 10 - charge >= 0) return 10;
  return null;
}

/** The d shell's name: 3d for row 4, 4d for row 5 and 5d for row 6 (d-block and post-transition d¹⁰ metals). */
export function dShell(z: number): string | null {
  const p = tablePosition(z);
  if (!p || p.row < 4 || p.row > 6) return null;
  return (p.col >= 3 && p.col <= 12) || POST_TRANSITION_Z.has(z) ? `${p.row - 1}d` : null;
}

/**
 * The d electrons in the ground-state electron configuration of a neutral gas-phase d-block atom
 * (Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., Table 2.2, p. 36): Pd is 4d¹⁰; Cr, Cu,
 * Nb, Mo, Ru, Rh, Ag, Pt and Au are s¹d^{col−1}; the other d-block atoms in rows 4 to 6 are s²d^{col−2}.
 */
export function freeAtomD(z: number): number | null {
  const p = tablePosition(z);
  if (!p || p.row < 4 || p.row > 6 || p.col < 3 || p.col > 12) return null;
  if (z === 46) return 10;
  if (ANOMALOUS_S1_Z.has(z)) return Math.min(10, p.col - 1);
  return p.col - 2;
}

/** The d electrons a typed ion gives, or null when it gives none (not a d-block ion, or a count outside 0 to 10): d Electrons is then left as it is. */
export function ionD(text: string): number | null {
  const ion = parseIon(text);
  return ion ? dCount(ion.z, ion.charge) : null;
}

/** Electrons in each of a level's orbitals, by Hund's rule, counted as unpaired. */
const singles = (n: number, e: number): number => (e <= n ? e : 2 * n - e);

/**
 * The d electrons put into levels listed lowest first (each { n } orbitals). High spin: one in
 * every orbital, lowest first, before any pair; low spin: each level filled before the next.
 */
export function dFill(levels: { n: number }[], d: number, spin: 'high' | 'low'): number[] {
  const room = levels.reduce((t, l) => t + 2 * l.n, 0);
  let left = Math.max(0, Math.min(room, Math.round(d)));
  const out = levels.map(() => 0);
  if (spin === 'low') {
    levels.forEach((l, i) => { const k = Math.min(left, 2 * l.n); out[i] = k; left -= k; });
    return out;
  }
  for (const pass of [0, 1]) {
    levels.forEach((l, i) => { const k = Math.min(left, l.n); out[i] += k; left -= k; });
    if (!left || pass) break;
  }
  return out;
}

/** Whether high and low spin fill this many d electrons differently in these levels (lowest first). */
export const spinMatters = (levels: { n: number }[], d: number): boolean => dFill(levels, d, 'high').join() !== dFill(levels, d, 'low').join();

/** The split levels of a diagram, lowest first. */
export const splitLevels = (spec: MoSpec): MoLevel[] => spec.levels.filter((l) => l.column === 'middle' && Number.isFinite(l.e)).sort((a, b) => a.e - b.e);

/** The free ion's level (the left column's first). */
const freeIon = (spec: MoSpec): MoLevel | undefined => spec.levels.find((l) => l.column === 'left');

/** A whole diagram for these choices. `shell` names the free ion's level when the ion is not one dShell knows. */
export function fromDSplit(ds: DSplit, shell = '3d'): MoSpec {
  const g = dGeometry(ds.geometry);
  const ion = parseIon(ds.ion);
  const name = (ion && dShell(ion.z)) || shell;
  const d = Math.max(0, Math.min(10, Math.round(ds.d)));
  const fill = dFill(g.sets, d, ds.spin);
  const bary = Math.round((g.sets.reduce((t, s) => t + s.n * s.at, 0) / 5) * 1000) / 1000;
  const levels: MoLevel[] = [
    { column: 'left', label: name, e: bary, n: 5, electrons: d, auto: true },
    ...g.sets.map((s, i): MoLevel => ({ column: 'middle', label: s.label, e: s.at, n: s.n, electrons: fill[i], from: name, auto: true, ...(s.lf !== undefined ? { lf: s.lf } : {}) })),
  ];
  return { levels, titles: [`${ds.ion} free ion`, g.name, ''], axis: true, rich: true, relative: true, labelBack: 'white', dsplit: { ...ds, d, presetTitle: ds.presetTitle ?? '' } };
}

/** A new diagram: cobalt(III), octahedral and low spin, as [Co(NH₃)₆]³⁺ (d⁶ low spin: Miessler, Fischer and Tarr, 5th ed., Table 10.7). */
export const newDSplit = (): MoSpec => fromDSplit({ geometry: 'oh', ion: 'Co^{3+}', d: 6, spin: 'low', label: 'Δ_{o}', arrow: true, readouts: true });

/** A diagram built from one of DSPLIT_PRESETS, with the complex's formula as the middle column title. */
export function fromDSplitPreset(id: string): MoSpec | null {
  const p = DSPLIT_PRESETS.find((x) => x.id === id);
  if (!p) return null;
  const spec = fromDSplit({ geometry: p.geometry, ion: p.ion, d: p.d, spin: p.spin, label: dGeometry(p.geometry).delta, arrow: true, readouts: true });
  return { ...spec, titles: [spec.titles[0], p.title, spec.titles[2]], dsplit: { ...spec.dsplit!, presetTitle: p.title } };
}

/**
 * The sample complex whose formula is still the automatic middle title. A diagram saved before there was
 * a mark (presetTitle not set) is taken as picked while its title, ion, geometry, d count and spin are all
 * the sample's; undefined: the title is the geometry's name or typed by hand.
 */
export function sampleOf(spec: MoSpec): DSplitPreset | undefined {
  const ds = spec.dsplit;
  if (!ds || (ds.presetTitle !== undefined && ds.presetTitle !== spec.titles[1])) return undefined;
  return DSPLIT_PRESETS.find((p) => p.title === spec.titles[1]
    && (ds.presetTitle !== undefined || (p.geometry === ds.geometry && p.ion === ds.ion && p.d === ds.d && p.spin === ds.spin)));
}

/** The diagram with a column's title typed by hand (0 left, 1 middle, 2 right): the middle one is no longer a sample complex's, whatever is typed. */
export function withTitle(spec: MoSpec, column: number, text: string): MoSpec {
  const titles = spec.titles.map((t, i) => (i === column ? text : t)) as MoSpec['titles'];
  return { ...spec, titles, ...(spec.dsplit && column === 1 ? { dsplit: { ...spec.dsplit, presetTitle: '' } } : {}) };
}

/**
 * The diagram with its choices changed, as one change. Only a new geometry draws the levels again
 * (with the titles that are still automatic). A new ion sets the d count (when it is a d-block
 * ion whose count is 0 to 10, and no count is given too), the free ion's level name (3d, 4d or 5d,
 * while it is still one of those), the first title (while it is still the automatic one) and a
 * sample complex's formula as the middle title (back to the geometry's name), and
 * fills the levels again; dragged, renamed and added levels stay. A new d count or a spin (even
 * the one already chosen) fills the levels that are there again, where they now are; the rest
 * only changes the style. Text that is no ion is kept as typed.
 */
export function setDSplit(spec: MoSpec, patch: Partial<DSplit>): MoSpec {
  const was = spec.dsplit;
  if (!was) return spec;
  const next: DSplit = { ...was, ...patch };
  const ion = patch.ion !== undefined ? parseIon(patch.ion) : null;
  if (patch.ion !== undefined) {
    next.ion = ion ? ionMarkup(ion) : patch.ion.trim();
    const d = ion ? dCount(ion.z, ion.charge) : null;
    if (patch.d === undefined && d !== null) next.d = d;
  }
  if (patch.geometry !== undefined && patch.geometry !== was.geometry) {
    // tetrahedral splitting is small, so tetrahedral complexes are high spin (section 10.3.5);
    // square planar's top level lies far above the rest, almost always more than the pairing
    // energy, so it stays empty below d⁹ (p. 380): low spin
    if (patch.spin === undefined && patch.geometry === 'td') next.spin = 'high';
    if (patch.spin === undefined && patch.geometry === 'sq') next.spin = 'low';
    if (patch.label === undefined && was.label === dGeometry(was.geometry).delta) next.label = dGeometry(patch.geometry).delta;
  }
  next.d = Math.max(0, Math.min(10, Math.round(next.d)));
  const titles: MoSpec['titles'] = [...spec.titles];
  if (next.ion !== was.ion && titles[0] === `${was.ion} free ion`) titles[0] = `${next.ion} free ion`;
  // a sample complex's formula (still the automatic title, as picked) names its own metal: another ion gives the geometry's name instead
  // (a title typed by hand is kept, even one that is a sample complex's formula: sampleOf)
  const sample = sampleOf(spec);
  next.presetTitle = sample?.title ?? '';
  if (sample && next.ion !== was.ion && sample.ion !== next.ion) {
    titles[1] = dGeometry(next.geometry).name;
    next.presetTitle = '';
  }
  if (next.geometry !== was.geometry) {
    const made = fromDSplit(next, freeIon(spec)?.label || '3d');
    if (titles[1] === dGeometry(was.geometry).name || sample) titles[1] = made.titles[1];
    return { ...spec, levels: made.levels, titles, dsplit: { ...made.dsplit!, presetTitle: '' } };
  }
  let levels = spec.levels;
  if (next.ion !== was.ion) {
    // the free ion's level named for the new ion's d shell, while it has an automatic name; the split levels made from it follow
    const shell = ion && dShell(ion.z);
    const left = freeIon(spec);
    if (shell && left && /^[3-6]d$/.test(left.label.trim()) && left.label !== shell) {
      const old = left.label;
      levels = levels.map((l) => (l === left ? { ...l, label: shell } : l.from === old ? { ...l, from: shell } : l));
    }
  }
  if (next.ion !== was.ion || next.d !== was.d || patch.spin !== undefined) return { ...spec, titles, dsplit: next, levels: refill(levels, next) };
  return { ...spec, titles, dsplit: next };
}

/**
 * Reset Levels: the split levels back as the geometry has them (their heights, names and how many),
 * filled again; the ion, d count, spin, the free ion's level, levels in other columns and the
 * titles stay.
 */
export function resetDSplitLevels(spec: MoSpec): MoSpec {
  const ds = spec.dsplit;
  if (!ds) return spec;
  const left = freeIon(spec);
  const made = fromDSplit(ds, left?.label || '3d');
  const fromName = left?.label ?? made.levels[0].label;
  const split = made.levels.filter((l) => l.column === 'middle').map((l) => ({ ...l, from: fromName }));
  const levels = [...spec.levels.filter((l) => l.column !== 'middle'), ...split];
  return { ...spec, levels: refill(levels, ds) };
}

/**
 * After electrons are clicked on a split level: d Electrons becomes the number drawn (0 to 10)
 * and the free ion's level holds as many, so the Side Panel, the free ion and the readout agree.
 */
export function followDrawn(spec: MoSpec): MoSpec {
  const ds = spec.dsplit;
  if (!ds) return spec;
  const d = Math.max(0, Math.min(10, splitLevels(spec).reduce((t, l) => t + l.electrons, 0)));
  const levels = spec.levels.map((l) => (l.column === 'left' && l.auto ? { ...l, electrons: Math.min(2 * l.n, d) } : l));
  // (a diagram saved without the mark gets it here, while its d count is still the sample's)
  return { ...spec, levels, dsplit: { ...ds, d, presetTitle: sampleOf(spec)?.title ?? '' } };
}

/** The levels with the d electrons put in again: all on the free ion, and in the split levels in the order they are now drawn. */
function refill(levels: MoLevel[], ds: DSplit): MoLevel[] {
  const split = levels.map((l, i) => ({ l, i })).filter((x) => x.l.column === 'middle' && Number.isFinite(x.l.e)).sort((a, b) => a.l.e - b.l.e);
  const fill = dFill(split.map((x) => x.l), ds.d, ds.spin);
  const out = levels.map((l) => ({ ...l }));
  split.forEach((x, k) => { out[x.i].electrons = fill[k]; });
  const ion = out.findIndex((l) => l.column === 'left' && l.auto);
  if (ion >= 0) out[ion].electrons = Math.min(2 * out[ion].n, ds.d);
  return out;
}

/** What the split levels add up to, from the electrons drawn in them. */
export interface DReadout {
  /** t_{2g}^{6} e_{g}^{0}, lowest first (markup). */
  config: string;
  electrons: number;
  unpaired: number;
  /**
   * The LFSE in fifths of the splitting (−12 for −12/5 Δo); null when a level has no energy in
   * units of the splitting (square planar, or one added by hand), or the levels are drawn in
   * another order than those energies (one dragged past another).
   */
  lfse: number | null;
  /** The spin-only moment, √(n(n + 2)) Bohr magnetons. */
  moment: number;
  /** Which way the drawn electrons are put in, when high and low spin differ and they match one of them. */
  spin: 'high' | 'low' | null;
}

/**
 * The readout. LFSE: each electron's energy relative to the five orbitals' average, added up, as
 * Miessler, Fischer and Tarr define it (5th ed., section 10.3.3, p. 374; Table 10.7, p. 375 for
 * octahedral values), without the pairing energy. Spin-only moment: μS = √(n(n + 2)) μB for n
 * unpaired electrons (p. 360, and Table 10.3, p. 361).
 */
export function dReadout(spec: MoSpec): DReadout {
  const split = splitLevels(spec);
  const electrons = split.reduce((t, l) => t + l.electrons, 0);
  const unpaired = split.reduce((t, l) => t + singles(l.n, l.electrons), 0);
  // (levels dragged out of the order of their energies in units of the splitting have no LFSE)
  const inOrder = split.every((l, i) => i === 0 || (split[i - 1].lf ?? 0) <= (l.lf ?? 0));
  const lfse = split.length && inOrder && split.every((l) => typeof l.lf === 'number') ? Math.round(split.reduce((t, l) => t + l.electrons * l.lf!, 0) * 5) || 0 : null;
  const drawn = split.map((l) => l.electrons).join();
  const hs = dFill(split, electrons, 'high').join(), ls = dFill(split, electrons, 'low').join();
  const spin = hs === ls ? null : drawn === hs ? 'high' : drawn === ls ? 'low' : null;
  const config = split.map((l) => {
    const s = l.label.trim();
    return `${s.includes('^') ? `(${s})` : s}^{${l.electrons}}`;
  }).join(' ');
  return { config, electrons, unpaired, lfse, moment: Math.sqrt(unpaired * (unpaired + 2)), spin };
}

/** An LFSE in fifths as markup with the splitting's name: −12/5 Δ_{o}, or 0. */
export const lfseMarkup = (fifths: number, label: string): string => (fifths === 0 ? '0' : `${fifths < 0 ? '−' : ''}${Math.abs(fifths)}/5 ${label}`);

/** The two lines drawn under the diagram (markup). */
export function readoutLines(spec: MoSpec): [string, string] {
  const r = dReadout(spec), ds = spec.dsplit;
  const spin = r.spin === 'high' ? 'High spin ' : r.spin === 'low' ? 'Low spin ' : '';
  const first = `${spin}d^{${r.electrons}}, ${r.unpaired} unpaired`;
  const second = r.lfse !== null ? `LFSE = ${lfseMarkup(r.lfse, ds?.label || 'Δ')}` : `μ_{S} = ${r.moment.toFixed(2)} μ_{B}`;
  return [first, second];
}

const SUB_CHARS: Record<string, string> = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9', 'ₒ': 'o', 'ₜ': 't' };

/** A splitting name typed in the dialog or Side Panel as markup: Δo or Δₒ becomes Δ_{o}; markup is kept. */
export function deltaMarkup(text: string): string {
  const t = text.trim();
  if (/[_^\\]/.test(t)) return t;
  const norm = [...t].map((c) => SUB_CHARS[c] ?? c).join('');
  const m = /^Δ\s*([A-Za-z0-9]+)$/.exec(norm);
  return m ? `Δ_{${m[1]}}` : t;
}

const GEO_IDS: readonly string[] = D_GEOMETRIES.map((g) => g.id);

/**
 * MoSpec.dsplit as read from a file or the clipboard, made sound: the geometry one of D_GEOMETRIES,
 * d a whole number 0 to 10, spin high or low, the texts texts and the switches true or false.
 * A field that isn't falls back to a new diagram's (or, for the barycenter, is left out); null
 * when it is not an object at all.
 */
export function sanitizeDSplit(v: unknown): DSplit | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const base = newDSplit().dsplit!;
  const geometry = typeof o.geometry === 'string' && GEO_IDS.includes(o.geometry) ? (o.geometry as DGeometry) : base.geometry;
  const out: DSplit = {
    geometry,
    ion: typeof o.ion === 'string' ? o.ion : base.ion,
    d: typeof o.d === 'number' && Number.isInteger(o.d) && o.d >= 0 && o.d <= 10 ? o.d : base.d,
    spin: o.spin === 'high' || o.spin === 'low' ? o.spin : base.spin,
    label: typeof o.label === 'string' ? o.label : dGeometry(geometry).delta,
    arrow: typeof o.arrow === 'boolean' ? o.arrow : base.arrow,
    readouts: typeof o.readouts === 'boolean' ? o.readouts : base.readouts,
  };
  if (typeof o.barycenter === 'boolean') out.barycenter = o.barycenter;
  if (typeof o.mirrored === 'boolean' && o.mirrored) out.mirrored = true;
  if (typeof o.presetTitle === 'string') out.presetTitle = o.presetTitle;
  return out;
}

/** A plate (PlateData) as read, with its MO diagram's dsplit made sound (sanitizeDSplit) or dropped. Anything else is returned as it is. */
export function soundPlateDSplit<T>(plate: T): T {
  if (!plate || typeof plate !== 'object') return plate;
  const mo = (plate as { mo?: unknown }).mo;
  if (!mo || typeof mo !== 'object' || Array.isArray(mo) || !('dsplit' in mo)) return plate;
  const { dsplit, ...rest } = mo as Record<string, unknown>;
  const ds = sanitizeDSplit(dsplit);
  return { ...plate, mo: ds ? { ...rest, dsplit: ds } : rest };
}

const ionTextOf = (ion: { symbol: string; charge: number }): string =>
  ion.charge ? `${ion.symbol}${Math.abs(ion.charge) > 1 ? supDigits(Math.abs(ion.charge)) : ''}${ion.charge > 0 ? '⁺' : '⁻'}` : ion.symbol;

export interface DSplitChemWarning {
  expected: number;
  drawn: number;
  shell: string;
  ionText: string;
  kind: 'mismatch' | 'free-atom';
  message: string;
}

/**
 * Chemistry warning when the electrons drawn on the split levels do not match the metal ion's
 * coordination d-electron count (group less charge, or d¹⁰ for post-transition main-group cations).
 * Distinguishes neutral gas-phase free-atom configurations (e.g. Fe 3d⁶4s² vs d⁸ in Fe(CO)₅).
 */
export function dSplitChemWarning(spec: MoSpec): DSplitChemWarning | null {
  const ion = spec.dsplit ? parseIon(spec.dsplit.ion) : null;
  if (!ion) return null;
  const expected = dCount(ion.z, ion.charge);
  if (expected === null) return null;
  const drawn = splitLevels(spec).reduce((t, l) => t + l.electrons, 0);
  if (drawn === expected) return null;
  const ionText = ionTextOf(ion);
  const shell = dShell(ion.z) ?? 'd';
  if (ion.charge === 0 && freeAtomD(ion.z) === drawn) {
    return {
      expected,
      drawn,
      shell,
      ionText,
      kind: 'free-atom',
      message: `${ionText} has d${supDigits(expected)} in a coordination complex (or ${shell}${supDigits(drawn)} in the isolated gas-phase atom).`,
    };
  }
  return {
    expected,
    drawn,
    shell,
    ionText,
    kind: 'mismatch',
    message: `${ionText} has ${shell}${supDigits(expected)} (${expected} d electron${expected === 1 ? '' : 's'}), not d${supDigits(drawn)}.`,
  };
}

/** That warning as one of the Warnings list's (warnings/types.ts), for the label under the diagram; null for none. */
export function dSplitFinding(spec: MoSpec): Finding | null {
  const w = dSplitChemWarning(spec);
  return w && { type: 'structure.d-count', text: w.message, facts: `${w.ionText}:${w.drawn}` };
}
