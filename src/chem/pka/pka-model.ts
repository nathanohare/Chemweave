// pKa values for a drawn molecule: every acidic hydrogen and basic atom, each with one value, where
// it came from and its range. A measured value in water (or DMSO) is used wherever the pKa tables
// have one for the drawn compound; otherwise the trained network (pka-net.ts) predicts it in water.
// Sites the network hasn't shown it predicts well are left out with a reason rather than given a
// poor number (the maintainer, 2027-01-02: honest gaps beat confident wrong values). A group is
// given values only where held-out compounds (three sealed test sets and textbook values, 452 in
// all) showed a mean error within 1 unit over 10 or more compounds, confirmed on the Williams
// compilation's compounds outside its training (PROVEN below). The others:
//  - groups that missed: azole and aromatic N–H acids (mean error 2.8), imine N bases (3.5), weak
//    oxygen bases (2.4), plain carboxamide N–H (acetamide 13.6 against about 15 to 17);
//  - groups with too few measured compounds to tell (alcohols, thiols, oximes, guanidines,
//    boronic, phosphoric and sulfonic acids and other strong acids): strong acids have the measured
//    values below instead;
//  - carbon acids next to a carbonyl, nitrile or nitro group: the rules (src/chem/pka.ts) were far
//    closer (mean error 0.4 against 1.5), so they give that whole group, marked as estimated;
//  - acids too weak to predict in water (the network's own cutoffs: N–H and O–H above 16.3, C–H
//    above 13.8), which it gets far wrong (acetonitrile 18.5, measured about 29): C–H and amide
//    N–H ones are listed with that reason, as students look for them; weak bases are not listed;
//  - a site whose 80% range is 5 units or wider: those were off by 2 on average.
// C–H bonds with no neighbor that stabilizes the anion are not reported at all.

import { ours, said } from '../../error-text';
import { estimatePka } from '../pka';
import { PkaNet, PKA_MODEL_FILE, type PkaRdkitPrediction, type PkaSitePrediction } from './pka-net';
import { PKA_VALUES, type PkaValue } from '../../kb/pka';
import KEY from '../../kb/pka-key.json';
import NEAR from '../../kb/pka-near.json';
import SITES from '../../kb/pka-sites.json';

/** Where a value comes from. */
export type PkaOrigin =
  | { how: 'predicted' }
  | { how: 'estimated' }
  | {
    how: 'measured'; name: string; paper: string; approx: boolean; cid?: number;
    /** A note on the value: the source's, as printed (carbonic acid's: it counts dissolved CO₂), or the curated site table's (cysteine's overlapping steps). */
    note?: string;
    /** From the curated site table, how its site was settled: a source assigns it ('paper'), groups of clearly different kinds 3 or more apart ('gap'), symmetry, or the compound's one site ('single'). */
    basis?: 'paper' | 'gap' | 'symmetry' | 'single';
    /** The steps that follow at equivalent atoms (succinic acid's 5.48 after 4.19). */
    later?: number[];
    /** Atoms whose step overlaps this one (cysteine's S–H and NH₃⁺): neither value belongs to one group alone. */
    coupled?: number[];
  };

/** One acidic hydrogen (kind 'acid') or basic atom (kind 'base': the value is its conjugate acid's pKa). */
export interface PkaSiteValue {
  kind: 'acid' | 'base';
  /** The heavy atom that loses or takes the proton, as an index into the RDKit JSON passed in. */
  atom: number;
  /** Symmetry-equivalent atoms, `atom` included. */
  alike: number[];
  group: string;
  /** Unrounded. */
  value: number;
  /** Predicted: the network's 80% range. Estimated: the rules' usual error, ±1. Measured: the spread between sources. */
  range: [number, number];
  solvent: 'water' | 'DMSO';
  from: PkaOrigin;
}

/**
 * For a left-out site: the most similar compound the tables give a measured water value for, at a
 * site of the same group and kind. A comparison only, never the site's own pKa. `similarity` is the
 * Tanimoto similarity of the two molecules (Morgan fingerprints, radius 2), 0 to 1; `atom` is the
 * compound's site in its SMILES.
 */
export interface PkaNearest { name: string; smiles: string; atom: number; value: number; paper: string; similarity: number }

/**
 * Measured values the tables give for the whole compound but don't say the site or step of: never
 * put on an atom. `values` are the compound's successive steps as the source prints them, lowest
 * first; `parent` when the drawing is an ion or zwitterion and the values are its neutral parent's
 * (named in `name`).
 */
export interface PkaCompoundValue { name: string; solvent: 'water' | 'DMSO'; values: number[]; paper: string; approx: boolean; note: string; parent: boolean; cid?: number }

export interface PkaAnswer {
  /** Acids by rising value, then bases by falling value; water before DMSO. */
  sites: PkaSiteValue[];
  /** Measured values for the compound as a whole, not on any atom. */
  compound: PkaCompoundValue[];
  /** Sites with no value, each with a short reason a person can read. */
  leftOut: { atom: number; alike: number[]; kind: 'acid' | 'base'; group: string; why: string; nearest?: PkaNearest }[];
  /** A message about the whole molecule (an element the network doesn't know), if any. */
  note?: string;
}

/** What predictPka needs of the RDKit module, to find the drawn compound in the measured tables. */
export interface PkaRdkit {
  get_mol(input: string): { is_valid(): boolean; get_smiles(details?: string): string; get_substruct_match(q: unknown): string; get_morgan_fp?(details?: string): string; get_substruct_matches?(q: unknown, details?: string): string; get_json?(): string; delete(): void } | null;
  get_qmol?(smarts: string): { is_valid(): boolean; delete(): void } | null;
}

/** The groups (as the network names them) it has been shown to predict within the targets. */
const PROVEN = new Set(['carboxylic acid', 'phenol/enol OH', 'sulfonamide/imide/amide NH', 'tertiary amine', 'secondary amine', 'primary amine', 'aniline/arylamine N', 'pyridine/aza-arene N', 'azole N']);
/** Groups it was tested on and missed. */
const MISSED = new Set(['azole/aromatic NH', 'imine/sp2 N', 'N-oxide/weak oxygen base']);
const FROM_RULES = 'activated C-H';
const UNREPORTED = 'unactivated C-H / weak X-H';
const CARBON = new Set(['sp C-H (alkyne/HCN)', FROM_RULES, UNREPORTED]);
const WIDEST = 5;

/** The rules' usual error (Perrin, Dempsey and Serjeant: 0.5 to 1 unit). */
const RULE_ERROR = 1;

export const WHY_INACCURATE = "The pKa model isn't accurate enough for this kind of group yet.";
export const WHY_UNPROVEN = "The pKa model hasn't been checked against enough measured values for this kind of group yet.";
export const WHY_WEAK = 'Too weak an acid for the model to predict in water.';
/** Why a site held by a hydrogen bond inside the molecule gets no prediction. */
export const WHY_HBOND = "This group is held by a hydrogen bond inside the molecule, which the pKa model doesn't account for.";
/** Why a drawn ion's site equivalent to its charged atom gets no prediction. */
export const WHY_ION = "The pKa model can't tell this ion's later steps apart; draw the neutral compound for its measured values.";
/** The note for a radical. */
export const WHY_RADICAL = 'This structure is a radical. The pKa model learned only molecules without unpaired electrons, so its values here may be far off.';
export const WHY_UNSURE = "The pKa model's range for this site is too wide to give a useful value.";
export const WHY_NO_RULE = 'No reliable value for this kind of C–H acid.';

/** Too weak to predict in water, as the network's default view decides it: not one of its candidate
 *  sites, or past its cutoffs (N–H and O–H acids above 16.3, C–H above 13.8, bases below −2.5). */
const tooWeak = (s: PkaSitePrediction, cand: boolean) => !cand || (s.kind === 'base' ? s.pka < -2.5 : s.pka > (CARBON.has(s.groupName) ? 13.8 : 16.3));

let net: PkaNet | null = null;
let loading: Promise<void> | null = null;

/** Loads the network file once. Rejects if it can't be read (and tries again on the next call). */
export function loadPkaModel(url = `${import.meta.env.BASE_URL ?? '/'}pka/${PKA_MODEL_FILE}`): Promise<void> {
  if (net) return Promise.resolve();
  if (!loading) {
    loading = fetch(url)
      .then((r) => { if (!r.ok) throw said`The pKa model could not be downloaded (${ours(String(r.status))}).`; return r.arrayBuffer(); })
      .then((b) => { net = new PkaNet(b); })
      .catch((e: unknown) => { loading = null; throw e instanceof Error ? e : new Error(String(e)); });
  }
  return loading;
}

/** For tests and the desktop app: use a network file already read. */
export function usePkaModel(buffer: ArrayBuffer): void {
  net = new PkaNet(buffer);
}

interface JsonMol {
  atoms: { z?: number; impHs?: number; chg?: number }[];
  bonds: { bo?: number; atoms: [number, number] }[];
}

/** (RDKit reads a JSON molecule only with its defaults block) */
/** More atoms than any table compound has by far: larger drawings skip the lookup, which RDKit can't
 *  write as SMILES past about 600 atoms. */
const MAX_LOOKUP = 300;

const JSON_DEFAULTS = { atom: { z: 6, impHs: 0, chg: 0, nRad: 0, isotope: 0, stereo: 'unspecified' }, bond: { bo: 1, stereo: 'unspecified' } };

const first = (pka: string): number => Number.parseFloat(pka.replace(/^~/, '').replace('−', '-').split(',')[0]);

/**
 * Strong acids the Williams compilation lacks or gives one old value for. [name, SMILES, pKa, the
 * atom whose H comes off, source]. Each value is from a standard compilation (as PubChem's
 * Hazardous Substances Data Bank quotes it) where one gives it; the rest are from Reich's water
 * table (H. J. Reich, Equilibrium pKa Table (H₂O Solvent), ACS Division of Organic Chemistry,
 * updated 2024; the same compiler's DMSO table is src/kb/pka-dmso.json), which gives no paper for
 * them. Values below 0 can't be measured directly in water, and published ones differ by a unit or
 * more, so they are shown as approximate; where Williams has the acid too, both values are shown
 * as a range.
 */
const REICH_WATER = 'Reich, Equilibrium pKa Table (H₂O Solvent), ACS Division of Organic Chemistry, 2024';
const MERCK_15 = "The Merck Index, 15th ed., Royal Society of Chemistry, 2013, p. 888 (PubChem CID 14917)";
const MERCK_13 = "The Merck Index, 13th ed., Merck and Co., 2001, p. 1725 (PubChem CID 6422)";
const CRC_95 = 'CRC Handbook of Chemistry and Physics, 95th ed., 2014, p. 5-97, at 24 °C (PubChem CID 6954)';
const STRONG: [string, string, number, number, string][] = [
  ['Hydrogen iodide', 'I', -10.3, 0, REICH_WATER],
  ['Hydrogen bromide', 'Br', -9.8, 0, REICH_WATER],
  ['Hydrogen chloride', 'Cl', -7.3, 0, REICH_WATER],
  ['Hydrogen fluoride', 'F', 3.19, 0, MERCK_15],
  ['Trifluoromethanesulfonic acid', 'OS(=O)(=O)C(F)(F)F', -14, 0, REICH_WATER],
  ['Methanesulfonic acid', 'CS(=O)(=O)O', -2.6, 4, REICH_WATER],
  ['Trifluoroacetic acid', 'OC(=O)C(F)(F)F', 0.3, 0, MERCK_13],
  ['Picric acid', 'Oc1c([N+](=O)[O-])cc([N+](=O)[O-])cc1[N+](=O)[O-]', 0.42, 0, CRC_95],
];
const strongAtom = new WeakMap<PkaValue, number>();
const STRONG_ROWS: PkaValue[] = STRONG.map(([name, smiles, pka, atom, paper]) => {
  const v: PkaValue = { name, smiles, pka: pka < 0 ? `~${pka}` : String(pka), solvent: 'Water', site: '', cls: 'Strong acids', notes: '', papers: [paper], dois: [''], cid: null, from: 'reich' };
  strongAtom.set(v, atom);
  return v;
});

/** (canonical SMILES without stereo) */
const FLAT = JSON.stringify({ doIsomericSmiles: false });
/** Each table row's own canonical SMILES, stereo included. */
const rowKey = new WeakMap<PkaValue, string>();
/** The measured tables by canonical SMILES without stereo (the engine's own, so a drawing matches), built once. */
let measured: Map<string, PkaValue[]> | null = null;
function measuredIndex(rd: PkaRdkit): Map<string, PkaValue[]> {
  if (measured) return measured;
  const m = new Map<string, PkaValue[]>();
  for (const v of [...PKA_VALUES, ...STRONG_ROWS]) {
    if (v.solvent !== 'Water' && v.solvent !== 'DMSO') continue;
    if (!Number.isFinite(first(v.pka))) continue;
    const mol = rd.get_mol(v.smiles);
    try {
      if (!mol?.is_valid()) continue;
      const key = mol.get_smiles(FLAT);
      rowKey.set(v, mol.get_smiles());
      m.set(key, [...(m.get(key) ?? []), v]);
    } finally { mol?.delete(); }
  }
  return (measured = m);
}

/** [group, name, SMILES, water pKa, its papers, DMSO pKa, its papers, acidic hydrogen, note, PubChem CID] */
type KeyRow = [number, string, string, string, number[], string, number[], string, string, number];
const K = KEY as unknown as { papers: string[]; rows: KeyRow[] };
/** The Key pKa Values' water values by canonical SMILES without stereo, each with its kind and the
 *  element whose H comes off: checked against their papers one by one, so they are used in place of
 *  the compilation's for the same hydrogen. The table names no atom: the value goes to the network's
 *  site of that element and kind it fits (src/kb/pka-key.json: groups 8 to 10 are conjugate acids). */
interface KeyValue { row: PkaValue; kind: 'acid' | 'base'; z: number; atom?: number }
const ELEMENT: Record<string, number> = { C: 6, N: 7, O: 8, F: 9, P: 15, S: 16, Cl: 17, Se: 34, Br: 35, I: 53 };
/**
 * The atom (in the row's SMILES) of each Key pKa Values row whose structure alone doesn't say which
 * atom it is: the table names the hydrogen in words ("C2–H", the conjugate acid of DMAP's ring N).
 * Every other row's compound has one symmetry class of sites of its element and kind.
 */
const KEY_ATOM: Record<string, number> = {
  'Hydrogen sulfate ion': 4, 'DMAP-H+': 6, Dimedone: 6, Acetylacetone: 3, 'Ethyl acetoacetate': 5,
  '3,4-Dimethylthiazolium (C2–H)': 4, '1,3-Dimethylimidazolium (C2–H)': 6, Triphenylmethane: 4,
  Diphenylmethane: 4, 'Thiazole (C2–H)': 3, Toluene: 0, Propene: 2,
};
let keyWater: Map<string, KeyValue[]> | null = null;
function keyIndex(rd: PkaRdkit): Map<string, KeyValue[]> {
  if (keyWater) return keyWater;
  const m = new Map<string, KeyValue[]>();
  for (const [g, name, smiles, water, wp, dmso, dp, site, note, cid] of K.rows) {
    const z = ELEMENT[site.split('–')[0]];
    if (!z) continue;
    const mol = rd.get_mol(smiles);
    try {
      if (!mol?.is_valid()) continue;
      const key = mol.get_smiles(FLAT);
      for (const [pka, papers, solvent] of [[water, wp, 'Water'], [dmso, dp, 'DMSO']] as const) {
        if (!pka || !Number.isFinite(first(pka))) continue;
        const row: PkaValue = { name, smiles, pka, solvent, site, cls: '', notes: solvent === 'Water' ? note : '', papers: papers.map((i) => K.papers[i]), dois: [], cid: cid || null, from: solvent === 'Water' ? 'williams' : 'reich' };
        m.set(key, [...(m.get(key) ?? []), { row, kind: g >= 8 && g <= 10 ? 'base' : 'acid', z, atom: KEY_ATOM[name] }]);
      }
    } finally { mol?.delete(); }
  }
  return (keyWater = m);
}

type JsonAtom = { z?: number; impHs?: number; chg?: number; isotope?: number; [k: string]: unknown };
type JsonBond = { bo?: number; atoms: [number, number]; stereoAtoms?: number[]; [k: string]: unknown };

/** (every mapping, not one per atom set: benzimidazole's two N trade places in the second) */
const ALL_MAPS = JSON.stringify({ uniquify: false, maxMatches: 64 });
/** (a molecule onto itself: its automorphisms) */
const SELF_MAPS = JSON.stringify({ uniquify: false, maxMatches: 1000 });
/** The molecule without RDKit's extensions (ring and aromaticity records), which no longer fit a drawing whose atoms were renumbered, and then make RDKit refuse it. */
function plainJson(json: string): string {
  const j = JSON.parse(json);
  const m = j.molecules?.[0];
  // (RDKit's reader refuses a molecule with coordinates but no extensions, as a Molfile's JSON has)
  if (!m?.extensions && !m?.conformers) return json;
  const { extensions: _, conformers: _c, ...rest } = m;
  return JSON.stringify({ ...j, defaults: j.defaults ?? JSON_DEFAULTS, molecules: [rest] });
}

/** RDKit's substructure matches: an array, or "{}" when there are none. */
function matchesOf(text: string): { atoms?: number[] }[] {
  const m: unknown = JSON.parse(text || '[]');
  return Array.isArray(m) ? (m as { atoms?: number[] }[]) : [];
}

const solventOf = (v: PkaValue) => (v.solvent === 'DMSO' ? 'DMSO' : 'water');

/** Each atom's hydrogen count in RDKit JSON. */
function hsOf(json: string): number[] {
  if (!json) return [];
  const j = JSON.parse(json);
  const d = j.defaults?.atom?.impHs ?? 0;
  return (j.molecules?.[0]?.atoms ?? []).map((a: { impHs?: number }) => a.impHs ?? d);
}

/**
 * The compounds the tables could list for a drawing: each piece of it (a lone metal ion or halide
 * set aside), first as drawn, as the water table lists ions too (H₂PO₄⁻, a phthalate monoanion),
 * then with a drawn anion given its proton back and an ammonium its extra one taken off, as
 * estimatePka reads a drawing. Stereo is kept, so a table row with the same stereo is found first
 * (RDKit's JSON reader keeps chirality but not E/Z, so maleic and fumaric acid look alike and their
 * values, 1.9 and 3.0, too far apart to give); drawn hydrogens are folded into their atoms and isotopes dropped, so [2H] or an explicit H finds the compound. Each
 * has its RDKit JSON and each of its atoms' index in the drawing.
 */
/** A drawing's piece: `skip` counts the protons the drawn ion lacks (an anion) or has over (a cation) beside its neutral parent. */
interface Piece { json: string; atoms: number[]; neutral: boolean; skip: { acid: number; base: number }; hs: number[]; changed: number[]; z: number[] }
function piecesOf(json: string): Piece[] {
  const j = JSON.parse(json);
  const defs = j.defaults ?? {};
  const mol: { atoms: JsonAtom[]; bonds?: JsonBond[] } | undefined = j.molecules?.[0];
  if (!mol?.atoms?.length) return [];
  const n = mol.atoms.length;
  const bondsIn = (mol.bonds ?? []).filter((b) => b.atoms[0] >= 0 && b.atoms[0] < n && b.atoms[1] >= 0 && b.atoms[1] < n);
  const z = mol.atoms.map((a) => a.z ?? defs.atom?.z ?? 6);
  const hs = mol.atoms.map((a) => a.impHs ?? defs.atom?.impHs ?? 0);
  const chg = mol.atoms.map((a) => a.chg ?? defs.atom?.chg ?? 0);
  const nb: number[][] = Array.from({ length: n }, () => []);
  for (const b of bondsIn) {
    const [p, q] = b.atoms;
    // (a drawn H joins its atom's count)
    if (z[p] === 1 && z[q] !== 1) { hs[q]++; continue; }
    if (z[q] === 1 && z[p] !== 1) { hs[p]++; continue; }
    nb[p].push(q); nb[q].push(p);
  }
  const piece = new Int32Array(n).fill(-1);
  const out: Piece[] = [];
  for (let s0 = 0; s0 < n; s0++) {
    if (piece[s0] >= 0 || z[s0] === 1) continue;
    const p: number[] = [s0];
    piece[s0] = s0;
    for (let i = 0; i < p.length; i++) for (const b of nb[p[i]]) if (piece[b] < 0) { piece[b] = s0; p.push(b); }
    // (a counter-ion: Na⁺, Cl⁻ and the like)
    if (p.length === 1 && chg[p[0]] !== 0 && hs[p[0]] === 0) continue;
    const keep = p.sort((x, y) => x - y);
    const at = new Map(keep.map((x, i) => [x, i]));
    const bonds = bondsIn.filter((b) => at.has(b.atoms[0]) && at.has(b.atoms[1])).map((b) => ({
      ...b, bo: b.bo ?? defs.bond?.bo ?? 1, atoms: [at.get(b.atoms[0])!, at.get(b.atoms[1])!],
      ...(b.stereoAtoms ? { stereoAtoms: b.stereoAtoms.map((x) => at.get(x) ?? -1) } : {}),
    // (a bond whose stereo names a drawn H, folded into its atom's count, keeps its order, not its stereo)
    })).map((b) => (b.stereoAtoms && !b.stereoAtoms.every((x) => x >= 0) ? (({ stereoAtoms: _, ...rest }) => ({ ...rest, stereo: 'unspecified' }))(b) : b));
    const make = (neutral: boolean) => {
      const skip = { acid: 0, base: 0 };
      const changed: number[] = [];
      const atoms = keep.map((x) => {
        let c = chg[x], h = hs[x];
        if (neutral && c === -1 && (z[x] === 8 || z[x] === 16 || z[x] === 7) && !nb[x].some((y) => chg[y] > 0)) { c = 0; h++; skip.acid++; changed.push(x); }
        else if (neutral && c === 1 && z[x] === 7 && h > 0 && !nb[x].some((y) => chg[y] < 0)) { c = 0; h--; skip.base++; changed.push(x); }
        return { ...mol.atoms[x], z: z[x], impHs: h, chg: c, isotope: 0 };
      });
      return { changed: skip.acid + skip.base > 0, moved: changed, skip, hs: atoms.map((a) => a.impHs), json: JSON.stringify({ rdkitjson: { version: 11 }, defaults: JSON_DEFAULTS, molecules: [{ atoms, bonds }] }) };
    };
    const dr = make(false);
    const zs = keep.map((x) => z[x]);
    out.push({ json: dr.json, atoms: keep, neutral: false, skip: { acid: 0, base: 0 }, hs: dr.hs, changed: [], z: zs });
    const nt = make(true);
    if (nt.changed) out.push({ json: nt.json, atoms: keep, neutral: true, skip: nt.skip, hs: nt.hs, changed: nt.moved, z: zs });
  }
  return out;
}

/** The N atoms of a plain carboxamide or thioamide N–H: one C=O or C=S on the N, no sulfonyl or second acyl group. */
function carboxamideNs(json: string): Set<number> {
  const j = JSON.parse(json);
  const defs = j.defaults ?? {};
  const mol: JsonMol | undefined = j.molecules?.[0];
  const out = new Set<number>();
  if (!mol) return out;
  const z = mol.atoms.map((a) => a.z ?? defs.atom?.z ?? 6);
  const nb: [number, number][][] = mol.atoms.map(() => []);
  for (const b of mol.bonds) { const bo = b.bo ?? defs.bond?.bo ?? 1; nb[b.atoms[0]].push([b.atoms[1], bo]); nb[b.atoms[1]].push([b.atoms[0], bo]); }
  const acyl = (c: number) => z[c] === 6 && nb[c].some(([o, bo]) => bo === 2 && (z[o] === 8 || z[o] === 16));
  for (let a = 0; a < z.length; a++) {
    if (z[a] !== 7) continue;
    const near = nb[a].map(([b]) => b);
    if (near.filter(acyl).length === 1 && !near.some((b) => z[b] === 16 || z[b] === 15)) out.add(a);
  }
  return out;
}

/**
 * A row's values, lowest first. Left out: a row that prints a later step without the first
 * ("--, 5.57", "strong"), and a value its notes put in a solvent mixture.
 */
/**
 * Rows whose values other sources dispute, left out until a citable value settles them (the outside
 * reviewers, 2027-01-02): threonine's 2.63 and 10.43 (Dawson et al.), against about 2.1 and 9.1 in
 * most tables, and 10.43 some 1.4 from every other simple amino acid's ammonium.
 */
const DISPUTED = new Set(['Threonine|2.63, 10.43']);
const usable = (v: PkaValue) => !/--|strong|%|ethanol|dioxane|acetone|cellosolve/i.test(v.notes) && !DISPUTED.has(`${v.name}|${v.pka}`);
const valuesOf = (v: PkaValue): number[] => v.pka.replace(/~/g, '').replace(/−/g, '-').split(',').map((x) => Number.parseFloat(x)).filter(Number.isFinite);

/** The rows the tables have for one piece of the drawing, as drawn or as its neutral parent. */
interface Hit { piece: Piece; rows: PkaValue[]; keys: KeyValue[] }

/** The tables' rows for each piece of the drawing: as drawn, or, where the drawn ion has none, its neutral parent's. */
function lookUp(rd: PkaRdkit, json: string): Hit[] {
  const out: Hit[] = [];
  // (the solvents the ion as drawn has rows for: its parent's are used only for the others)
  const drawnHad = new Map<number[], Set<string>>();
  for (const piece of piecesOf(json)) {
    if (piece.atoms.length > MAX_LOOKUP) continue;
    const mol = rd.get_mol(piece.json);
    try {
      if (!mol?.is_valid()) continue;
      const flat = mol.get_smiles(FLAT), own = mol.get_smiles();
      const had = piece.neutral ? drawnHad.get(piece.atoms) : undefined;
      const all = (measuredIndex(rd).get(flat) ?? []).filter((v) => usable(v) && !had?.has(solventOf(v)));
      // (the rows with the drawing's stereo; if none, all of them: enantiomers share their pKa values)
      const same = all.filter((v) => rowKey.get(v) === own);
      const rows = same.length ? same : all;
      const keys = (keyIndex(rd).get(flat) ?? []).filter((k) => !had?.has(solventOf(k.row)));
      if (!rows.length && !keys.length) continue;
      out.push({ piece, rows, keys });
      if (!piece.neutral) drawnHad.set(piece.atoms, new Set([...rows, ...keys.map((k) => k.row)].map(solventOf)));
    } finally { mol?.delete(); }
  }
  return out;
}

/**
 * The curated site table (src/kb/pka-sites.json): compounds whose steps a source or a plain chemical
 * argument settles atom by atom. Each entry is drawn in its most protonated form with every site
 * atom-mapped, and gives its steps in order, [site, pKa, paper], each taking one proton off its mapped
 * atom. `basis`
 * says how the sites were settled: 'paper' (a source assigns them), 'gap' (groups of clearly
 * different kinds whose steps lie 3 or more apart: an amino acid's COOH and NH₃⁺) or 'symmetry'
 * (equivalent sites) or 'single' (the compound's one site). `coupled` lists steps, by index, that overlap between two sites (cysteine's
 * S–H and NH₃⁺): each site shows its step with a note that neither belongs to one group alone.
 */
interface SiteEntry { name: string; smiles: string; steps: [number, number, number][]; papers: number[]; basis: 'paper' | 'gap' | 'symmetry' | 'single'; why: string; note?: string; coupled?: number[][]; cid?: number; /** Values cited by the entry itself, not taken from a table row (tyrosine). */ cited?: boolean; /** False: not a comparison for the nearest-compound table (a later step that belongs to an ion). */ near?: boolean; /** Usually drawn uncharged, though its steps' order makes that a minor form (an amino acid drawn neutral, not as its zwitterion): an uncharged drawing then gets each site's steps as they are. */ drawnNeutral?: boolean }
const SITE_DATA = SITES as unknown as { papers: string[]; rows: SiteEntry[] };

/** The atom-map number of each atom of a SMILES, in its atoms' order (0 where none). */
function mapsOf(smiles: string): number[] {
  const out: number[] = [];
  // bounded: one per atom token of the SMILES
  for (const m of smiles.matchAll(/\[[^\]]+\]|Br|Cl|[BCNOPSFIbcnops]/g)) out.push(m[0].startsWith('[') ? Number(/:(\d+)\]$/.exec(m[0])?.[1] ?? 0) : 0);
  return out;
}

/** A curated entry, read: its neutral form's JSON and SMILES key, its H count at each atom, and each mapped site's atom. */
interface SiteRef { e: SiteEntry; json: string; hs: number[]; at: Map<number, number> }
let siteIndex: Map<string, SiteRef[]> | null = null;
function sitesIndex(rd: PkaRdkit): Map<string, SiteRef[]> {
  if (siteIndex) return siteIndex;
  const m = new Map<string, SiteRef[]>();
  for (const e of SITE_DATA.rows) {
    const mol = rd.get_mol(e.smiles.replace(/:\d+\]/g, ']'));
    try {
      if (!mol?.is_valid()) continue;
      const ps = piecesOf(mol.get_json?.() ?? "");
      const drawn = ps.find((x) => !x.neutral), neutral = ps.find((x) => x.neutral) ?? drawn;
      if (!drawn || !neutral) continue;
      const nm = rd.get_mol(neutral.json);
      try {
        if (!nm?.is_valid()) continue;
        const key = nm.get_smiles(FLAT);
        const at = new Map<number, number>();
        mapsOf(e.smiles).forEach((n, i) => { if (n) at.set(n, i); });
        m.set(key, [...(m.get(key) ?? []), { e, json: neutral.json, hs: drawn.hs, at }]);
      } finally { nm?.delete(); }
    } finally { mol?.delete(); }
  }
  return (siteIndex = m);
}

/** A curated value at a drawn atom. */
interface SiteValue { atom: number; kind: 'acid' | 'base'; value: number; paper: number; e: SiteEntry; later: number[]; coupled: number[] }

/**
 * The curated values of the drawing's pieces, as drawn: an atom that has lost the protons of some of
 * its steps is a base with the last of them, and an acid with its next step if it has one (glycine
 * drawn neutral: its NH₂ a base, 9.6, its COOH an acid, 2.34; drawn as the zwitterion, its COO⁻ a
 * base, 2.34, its NH₃⁺ an acid, 9.6). The steps a drawing has taken must be the entry's first ones,
 * in order, under some mapping of the entry onto it; if none is, the drawing is a minor form and gets
 * none. Equivalent drawn atoms share their next step, an acid's lowest and a base's highest, and the
 * steps after it are given as `later`. Also the pieces covered.
 */
function curatedFor(rd: PkaRdkit, json: string): { values: SiteValue[]; pieces: number[][] } {
  const values: SiteValue[] = [];
  const pieces: number[][] = [];
  const ps = piecesOf(json);
  for (const dr of ps) {
    if (dr.neutral || dr.atoms.length > MAX_LOOKUP) continue;
    const nt = ps.find((x) => x.neutral && x.atoms === dr.atoms) ?? dr;
    const mol = rd.get_mol(nt.json);
    try {
      if (!mol?.is_valid() || !mol.get_substruct_matches) continue;
      const refs = sitesIndex(rd).get(mol.get_smiles(FLAT)) ?? [];
      for (const ref of refs) {
        const q = rd.get_mol(ref.json);
        try {
          if (!q?.is_valid()) continue;
          const found = stepsTaken(ref, matchesOf(mol.get_substruct_matches(q, SELF_MAPS)), dr.hs, nt === dr);
          if (!found) continue;
          pieces.push(dr.atoms);
          const orbit = orbitsOf(rd, dr.json);
          // bounded: one per site of the entry
          for (const v of showSteps(ref, found.map, found.gone, orbit)) values.push({ ...v, atom: dr.atoms[v.atom], coupled: v.coupled.map((x) => dr.atoms[x]) });
          break;
        } finally { q?.delete(); }
      }
    } finally { mol?.delete(); }
  }
  return { values, pieces };
}

/**
 * The mapping of the entry onto the drawing, and the steps gone at each site. A mapping under which
 * the steps gone are the entry's first ones, in order, is taken first (hydrogen oxalate's O⁻ is the
 * first step's); otherwise any under which each site has lost no more than its own steps (glycine
 * drawn neutral: its NH₂ has lost its step, its COOH not yet).
 */
function stepsTaken(ref: SiteRef, maps: { atoms?: number[] }[], hs: number[], plain: boolean): { map: number[]; gone: Map<number, number> } | null {
  const steps = ref.e.steps;
  const sites = new Set(ref.at.values());
  let any: { map: number[]; gone: Map<number, number> } | null = null;
  // bounded: the mappings RDKit gives, at most SELF_MAPS' limit
  for (const m of maps) {
    const map = m.atoms;
    if (!map) continue;
    let ok = true;
    const gone = new Map<number, number>();
    for (const [n, i] of ref.at) { const d = ref.hs[i] - hs[map[i]]; if (d < 0 || d > steps.filter((x) => x[0] === n).length) ok = false; gone.set(n, d); }
    // (every other atom must carry its H as in the entry)
    for (let i = 0; i < map.length && ok; i++) if (!sites.has(i) && ref.hs[i] !== hs[map[i]]) ok = false;
    if (!ok) continue;
    const taken = [...gone.values()].reduce((x, y) => x + y, 0);
    const first = new Map<number, number>();
    for (const [n] of steps.slice(0, taken)) first.set(n, (first.get(n) ?? 0) + 1);
    if ([...gone].every(([n, d]) => (first.get(n) ?? 0) === d)) return { map, gone };
    // (out of order only for an uncharged drawing of an entry usually drawn so, as glycine or lysine
    // drawn neutral; a minor ion, as barbituric acid's N-anion or lysine's α-NH₃⁺ ε-NH₂ form, gets none)
    if (plain && ref.e.drawnNeutral) any ??= { map, gone };
  }
  return any;
}

function showSteps(ref: SiteRef, map: number[], gone: Map<number, number>, orbit: number[] | null): SiteValue[] {
  const { e } = ref;
  const stepOf = (i: number) => ({ atom: map[ref.at.get(e.steps[i][0])!], value: e.steps[i][1], paper: e.steps[i][2], i });
  const coupledTo = (i: number) => (e.coupled ?? []).find((c) => c.includes(i))?.filter((j) => j !== i).map((j) => map[ref.at.get(e.steps[j][0])!]) ?? [];
  // (each site's steps in order: those it has lost are behind it, the rest ahead)
  const bases: ReturnType<typeof stepOf>[] = [], acids: ReturnType<typeof stepOf>[] = [];
  for (const [n, d] of gone) {
    const own = e.steps.map((x, i) => (x[0] === n ? i : -1)).filter((i) => i >= 0);
    if (d > 0) bases.push(stepOf(own[d - 1]));
    if (d < own.length) acids.push(stepOf(own[d]));
  }
  acids.sort((x, y) => x.value - y.value);
  bases.sort((x, y) => y.value - x.value);
  const out: SiteValue[] = [];
  const same = (x: number, y: number) => x === y || (orbit !== null && orbit[x] === orbit[y]);
  // (an acid: its next step; a base: the last step it lost; equivalent atoms share the first of
  // theirs, an acid's lowest and a base's highest, and the rest follow it)
  for (const [kind, list] of [['acid', acids], ['base', bases]] as const) {
    const seen = new Set<number>();
    for (const st of list) {
      if (seen.has(st.atom)) continue;
      const mates = list.filter((x) => same(x.atom, st.atom));
      for (const x of mates) seen.add(x.atom);
      const later = mates.filter((x) => x !== st).map((x) => x.value);
      for (const at of new Set(mates.map((x) => x.atom))) out.push({ atom: at, kind, value: st.value, paper: st.paper, e, later, coupled: coupledTo(st.i) });
    }
  }
  return out;
}

/** Sources more than this far apart are measuring something different (another step, another
 *  convention); below 0, where water can't measure, they are shown as a range instead. */
const MOST_SPREAD = 1;

/** A measured value at its atom. */
interface Placed { atom: number; kind: 'acid' | 'base'; solvent: 'water' | 'DMSO'; value: number; row: PkaValue; key?: true }

/** The atom of `site` in `smiles`, found in the drawn piece (every mapping, on an atom with as many H). */
function mapAtom(rd: PkaRdkit, piece: Piece, smiles: string, site: number): number | undefined {
  const mol = rd.get_mol(piece.json), q = rd.get_mol(smiles);
  try {
    if (!mol?.is_valid() || !q?.is_valid()) return undefined;
    const maps = mol.get_substruct_matches ? matchesOf(mol.get_substruct_matches(q, ALL_MAPS)) : [JSON.parse(mol.get_substruct_match(q) || '{}') as { atoms?: number[] }];
    const qh = hsOf(q.get_json?.() ?? '')[site];
    const m = maps.find((x) => x.atoms?.[site] !== undefined && (qh === undefined || piece.hs[x.atoms[site]] === qh));
    const a = m?.atoms?.[site];
    return a === undefined ? undefined : piece.atoms[a];
  } finally { mol?.delete(); q?.delete(); }
}

/** A site class of the drawing: a kind and its symmetry-equivalent atoms, with the network's prediction. */
interface SiteClass { kind: 'acid' | 'base'; atoms: number[]; s: PkaSitePrediction; active: boolean; turned?: boolean }

/** The element a table row's site names, when it names one ("O–H"; not "N–H, O–H" or "N–H or O–H"). */
const oneElement = (site: string): number | undefined => { const m = /^([A-Z][a-z]?)–H$/.exec(site.trim()); return m ? ELEMENT[m[1]] : undefined; };

/**
 * Where the measured values go. A value goes on an atom only where nothing has to be guessed
 * (the maintainer and the outside reviewers, 2027-01-02: the tables give a compound's steps, not
 * which atom each is, and matching them to atoms by fit kept putting right numbers on wrong sites):
 *  - a strong-acid row, which names its atom, and a Key pKa Values row, whose atom is the one class
 *    of its element and kind in the compound, or written in by hand (KEY_ATOM);
 *  - a compilation row in water, its first step, when the drawn compound has one site that counts in
 *    water (a class of symmetric atoms), of the element the row names, the row has one step per atom of
 *    it, and no other site of that element and kind is there;
 *  - a DMSO row, when it names one element and the compound has one class of acid sites of it;
 *  - a drawn ion: a hand-annotated Key row whose atom is the one atom the ion changed (DMAP-H⁺), or
 *    the certain steps stepBack finds.
 * Everything else is listed for the compound as a whole (PkaCompoundValue).
 */
function place(rd: PkaRdkit, hits: Hit[], classes: SiteClass[], z: (atom: number) => number, amides: Set<number>, curated: Set<string>): { placed: Placed[]; compound: PkaCompoundValue[] } {
  const placed: Placed[] = [];
  const compound: PkaCompoundValue[] = [];
  const whole = (row: PkaValue, parent: boolean) => {
    const values = valuesOf(row), solvent = solventOf(row);
    if (!values.length || compound.some((c) => c.name === row.name && c.solvent === solvent && c.values.join() === values.join())) return;
    compound.push({ name: row.name, solvent, values, paper: row.papers.join('; '), approx: row.pka.includes('~'), note: row.notes, parent, ...(row.cid ? { cid: row.cid } : {}) });
  };
  for (const hit of hits) {
    const { piece } = hit;
    // (a compound in the curated site table takes its water values from there alone)
    const mineCurated = curated.has(piece.atoms.join());
    const rows = mineCurated ? hit.rows.filter((r) => solventOf(r) !== 'water') : hit.rows;
    const keys = mineCurated ? hit.keys.filter((k) => solventOf(k.row) !== 'water') : hit.keys;
    const mine = classes.filter((c) => piece.atoms.includes(c.atoms[0]));
    // (the class of this element and kind, if there is just one; unreported C–H only where there is no other)
    const onlyOf = (kind: 'acid' | 'base', el: number): SiteClass | null => {
      let c = mine.filter((x) => x.kind === kind && z(x.atoms[0]) === el);
      const firm = c.filter((x) => x.s.groupName !== UNREPORTED);
      if (firm.length) c = firm;
      return c.length === 1 ? c[0] : null;
    };
    const charge = piece.skip.base - piece.skip.acid;
    if (!piece.neutral) {
      for (const k of keys) {
        const vals = valuesOf(k.row), v = k.kind === 'acid' ? vals[0] : vals[vals.length - 1];
        const atom = k.atom !== undefined ? mapAtom(rd, piece, k.row.smiles, k.atom) : onlyOf(k.kind, k.z)?.atoms[0];
        if (atom === undefined || (k.kind === 'acid' && solventOf(k.row) === 'water' && amides.has(atom))) whole(k.row, false);
        else placed.push({ atom, kind: k.kind, solvent: solventOf(k.row), value: v, row: k.row, key: true });
      }
      for (const row of rows) {
        const vals = valuesOf(row);
        const at = strongAtom.get(row);
        if (at !== undefined) { const atom = mapAtom(rd, piece, row.smiles, at); if (atom !== undefined) { placed.push({ atom, kind: 'acid', solvent: 'water', value: vals[0], row }); continue; } }
        if (solventOf(row) === 'DMSO') {
          // (Bordwell's table gives acidities: a base's conjugate acid is drawn as the cation; the atom
          // only if the element has one class of acid sites)
          const el = oneElement(row.site), c = el === undefined ? null : onlyOf('acid', el);
          if (c) placed.push({ atom: c.atoms[0], kind: 'acid', solvent: 'DMSO', value: vals[0], row });
          else whole(row, false);
          continue;
        }
        // (a compilation row: only where the compound has one site that counts in water (one class of
        // symmetric atoms), the row has one step per atom of it and names its element, and no other site of that element and kind is
        // there, weak ones included; lactic acid's 3.86 is listed for the compound, as its alcohol
        // O–H is a site too, and creatinine's 4.84 is never put on its CH₂)
        const el = oneElement(row.site), act = mine.filter((c) => c.active && !c.turned);
        const one = act.length === 1 && vals.length === act[0].atoms.length && el !== undefined && z(act[0].atoms[0]) === el ? act[0] : null;
        const alone = one && mine.filter((c) => c.kind === one.kind && z(c.atoms[0]) === el && c.s.groupName !== UNREPORTED).length === 1;
        if (one && alone && !(one.kind === 'acid' && amides.has(one.atoms[0]))) placed.push({ atom: one.atoms[0], kind: one.kind, solvent: 'water', value: one.kind === 'acid' ? vals[0] : vals[vals.length - 1], row });
        else whole(row, false);
      }
      continue;
    }
    // (a drawn ion under its neutral parent)
    // (a Key pKa Values row whose atom is written in and is the one atom the ion changed: DMAP-H⁺)
    const single = piece.changed.length === 1 ? keys.filter((k) => k.atom !== undefined && valuesOf(k.row).length === 1 && mapAtom(rd, piece, k.row.smiles, k.atom!) === piece.changed[0]) : [];
    for (const k of single) placed.push({ atom: piece.changed[0], kind: charge > 0 ? 'acid' : 'base', solvent: solventOf(k.row), value: valuesOf(k.row)[0], row: k.row, key: true });
    if (single.length) continue;
    const split = stepBack(rd, piece, rows, keys.map((k) => k.row));
    // bounded: two per row of the parent
    for (const x of split) placed.push({ ...x, key: keys.some((k) => k.row === x.row) || undefined } as Placed);
    // (the parent's other rows are its own, listed for the compound)
    for (const row of [...rows, ...keys.map((k) => k.row)]) if (!split.some((x) => x.row === row)) whole(row, true);
  }
  return { placed, compound };
}

/** Each atom's symmetry class (its lowest equivalent atom), from the molecule's automorphisms; null without RDKit's matcher. */
function orbitsOf(rd: PkaRdkit, json: string): number[] | null {
  // (over the heavy atoms with drawn H folded into their counts and isotopes cleared, so a drawn H or
  // a [2H] label doesn't split atoms that are alike)
  const j = JSON.parse(json), d = { ...JSON_DEFAULTS.atom, ...(j.defaults?.atom ?? {}) };
  const atoms: { z?: number; impHs?: number; chg?: number; nRad?: number; isotope?: number; stereo?: string }[] = j.molecules?.[0]?.atoms ?? [];
  const bonds: { bo?: number; atoms: [number, number]; stereo?: string }[] = j.molecules?.[0]?.bonds ?? [];
  const n = atoms.length;
  if (n > MAX_LOOKUP) return null;
  const zOf = (i: number) => atoms[i]?.z ?? d.z;
  const heavy: number[] = [];
  { let h = 0; for (let i = 0; i < n; i++) heavy.push(zOf(i) === 1 ? -1 : h++); }
  const hs = atoms.map((a) => a.impHs ?? d.impHs);
  for (const b of bonds) { const [p, q] = b.atoms; if (zOf(p) === 1 && zOf(q) !== 1) hs[q]++; else if (zOf(q) === 1 && zOf(p) !== 1) hs[p]++; }
  const hAtoms = atoms.map((a, i) => ({ z: zOf(i), impHs: hs[i], chg: a.chg ?? d.chg, nRad: a.nRad ?? d.nRad, isotope: 0, stereo: a.stereo ?? d.stereo })).filter((_, i) => heavy[i] >= 0);
  const hBonds = bonds.filter((b) => heavy[b.atoms[0]] >= 0 && heavy[b.atoms[1]] >= 0).map((b) => ({ bo: b.bo ?? j.defaults?.bond?.bo ?? 1, atoms: [heavy[b.atoms[0]], heavy[b.atoms[1]]], stereo: b.stereo ?? j.defaults?.bond?.stereo ?? 'unspecified' }));
  const mol = rd.get_mol(JSON.stringify({ rdkitjson: { version: 11 }, defaults: JSON_DEFAULTS, molecules: [{ atoms: hAtoms, bonds: hBonds }] }));
  try {
    if (!mol?.is_valid() || !mol.get_substruct_matches) return null;
    const m0 = hAtoms.length;
    const o = Array.from({ length: m0 }, (_, i) => i);
    for (const m of matchesOf(mol.get_substruct_matches(mol, SELF_MAPS))) m.atoms?.forEach((a, i) => { if (a < o[i]) o[i] = a; });
    // (twice, so a class joined through a later mapping ends on its lowest atom)
    for (let i = 0; i < m0; i++) o[i] = o[o[i]];
    // (back to the drawing's atoms; a drawn H is its own class, after every heavy atom's)
    return heavy.map((h, i) => (h < 0 ? m0 + i : o[h]));
  } finally { mol?.delete(); }
}

/**
 * A drawn ion's steps from its neutral parent's row, where they are certain: the ion has taken one
 * proton from (or added one to) a parent whose only site that counts is one class of atoms, of the
 * element the row names, holding the changed atom. Its changed atom then gets the parent's first step
 * (acetate's O⁻: acetic acid's 4.76, as a base; pyridinium: pyridine's 5.14, as an acid). A compilation
 * row must give one step per atom of the class, as it doesn't always print them in order of step
 * otherwise (carbonic acid's "6.37, 6.35, 3.58"); a Key pKa Values row gives the first step. The
 * class's one other atom, if it has just one, gets the next step (hydrogen oxalate's O–H, 4.19);
 * with more, which is next isn't certain (pyromellitate).
 */
function stepBack(rd: PkaRdkit, piece: Piece, rows: PkaValue[], keyRows: PkaValue[]): Omit<Placed, 'key'>[] {
  if (piece.skip.acid + piece.skip.base !== 1) return [];
  const parent = net?.predictFromRdkitJson(piece.json, { includeWeak: true });
  const orbit = parent ? orbitsOf(rd, piece.json) : null;
  if (!parent || !orbit) return [];
  const anion = piece.skip.acid > 0, kind = anion ? 'acid' : 'base';
  const changed = piece.atoms.indexOf(piece.changed[0]);
  const heavy: number[] = [];
  { let h = 0; for (const zz of piece.z) heavy.push(zz === 1 ? -1 : h++); }
  const counts = parent.sites.filter((x) => x.groupName !== UNREPORTED
    && !tooWeak(x, !!(x.kind === 'acid' ? parent.atoms[heavy[x.atomIdx]]?.isAcidCand : parent.atoms[heavy[x.atomIdx]]?.isBaseCand)));
  const classes = new Set(counts.map((x) => `${x.kind} ${orbit[x.atomIdx]}`));
  if (classes.size !== 1 || !classes.has(`${kind} ${orbit[changed]}`)) return [];
  const members = orbit.map((o, i) => (o === orbit[changed] ? i : -1)).filter((i) => i >= 0);
  const n = members.length, rest = members.filter((i) => i !== changed);
  const out: Omit<Placed, 'key'>[] = [];
  for (const row of [...rows, ...keyRows]) {
    const vals = valuesOf(row), key = keyRows.includes(row);
    if (solventOf(row) !== 'water' || oneElement(row.site) !== piece.z[changed] || !(vals.length === n || (key && vals.length === 1))) continue;
    // (a base's steps: the row's last value is the free base's)
    const first = anion ? vals[0] : vals[vals.length - 1];
    out.push({ atom: piece.changed[0], kind: anion ? 'base' : 'acid', solvent: 'water', value: first, row });
    if (rest.length === 1 && vals.length === n && n === 2) out.push({ atom: piece.atoms[rest[0]], kind, solvent: 'water', value: anion ? vals[1] : vals[0], row });
  }
  return out;
}

/** One measured value from its rows: where sources differ a little, their mean, with their spread as the range; none where they differ by more. */
function measuredValue(ps: Placed[], atom: number, alike: number[], group: string): PkaSiteValue | null {
  // (the Key pKa Values' water value, where it has the compound, in place of the compilation's)
  const keyed = ps.filter((p) => p.key);
  if (keyed.length) ps = keyed;
  const vals = ps.map((p) => p.value);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo > MOST_SPREAD && hi >= 0) return null;
  const value = vals.reduce((a, b) => a + b, 0) / vals.length;
  const approx = hi - lo > 0.3 || ps.some((p) => p.row.pka.startsWith('~'));
  const papers = [...new Set(ps.flatMap((p) => p.row.papers))];
  const r0 = ps[0].row;
  return {
    kind: ps[0].kind, atom, alike, group, value, range: [lo, hi], solvent: ps[0].solvent,
    from: { how: 'measured', name: r0.name, paper: papers.join('; '), approx, ...(r0.cid ? { cid: r0.cid } : {}), ...(r0.notes ? { note: r0.notes } : {}) },
  };
}

/** [name, SMILES, the site's atom in it, 0 acid | 1 base, water pKa, its sources in papers] (scripts/kb/build-pka-near.mjs) */
type NearRow = [string, string, number, 0 | 1, number, number];
const NR = NEAR as unknown as { papers: string[]; groups: Record<string, NearRow[]> };
const FP = JSON.stringify({ radius: 2, nBits: 2048 });
/** Each table compound's fingerprint's set bits, made the first time it is compared. */
const fpOf = new Map<string, Uint16Array | null>();
function bits(rd: PkaRdkit, input: string): Uint16Array | null {
  const mol = rd.get_mol(input);
  try {
    const fp = mol?.is_valid() ? mol.get_morgan_fp?.(FP) : undefined;
    if (!fp) return null;
    const on: number[] = [];
    for (let i = 0; i < fp.length; i++) if (fp.charCodeAt(i) === 49) on.push(i); // bounded: 2048 bits
    return Uint16Array.from(on);
  } finally { mol?.delete(); }
}
function tanimoto(a: Uint16Array, b: Uint16Array): number {
  let i = 0, j = 0, both = 0;
  while (i < a.length && j < b.length) { // bounded: each step moves i or j on
    if (a[i] === b[j]) { both++; i++; j++; } else if (a[i] < b[j]) i++; else j++;
  }
  const any = a.length + b.length - both;
  return any ? both / any : 0;
}
/** The most similar measured compound for a left-out site of this group and kind, if the tables have one. */
function nearestFor(rd: PkaRdkit, drawn: Uint16Array, group: string, kind: 'acid' | 'base'): PkaNearest | undefined {
  let best: PkaNearest | undefined;
  for (const [name, smiles, atom, base, value, paper] of NR.groups[group] ?? []) {
    if ((base ? 'base' : 'acid') !== kind) continue;
    if (!fpOf.has(smiles)) fpOf.set(smiles, bits(rd, smiles));
    const fp = fpOf.get(smiles);
    if (!fp) continue;
    const similarity = tanimoto(drawn, fp);
    if (!best || similarity > best.similarity) best = { name, smiles, atom, value, paper: NR.papers[paper] ?? '', similarity };
  }
  return best;
}

/**
 * Atoms held in a six-membered ring by a hydrogen bond across a rigid frame, which shifts their pKa
 * far from a lone group's and which the network doesn't see: an O–H next to a C=O, N=O or S=O on an
 * aromatic ring or a C=C (salicylic acid's phenol, whose second pKa is about 13 against the 8.7 the
 * network gives), and two amine N on the peri positions of a fused ring (proton sponge).
 */
const HBOND = [
  '[OX2H1]-[#6]=,:[#6]-[#6,#7,#16,#15]=[O]',
  '[NX3;!$(N-[#6,#16]=[O,S,N])]-c:[c;R2]:c-[NX3,n]',
];
function heldByHBond(rd: PkaRdkit, json: string): Set<number> {
  const out = new Set<number>();
  if (!rd.get_qmol || hsOf(json).length > MAX_LOOKUP) return out;
  const mol = rd.get_mol(plainJson(json));
  try {
    if (!mol?.is_valid() || !mol.get_substruct_matches) return out;
    for (const smarts of HBOND) {
      const q = rd.get_qmol(smarts);
      try {
        if (!q?.is_valid()) continue;
        for (const m of matchesOf(mol.get_substruct_matches(q))) { if (!m.atoms) continue; out.add(m.atoms[0]); if (smarts.includes('R2')) out.add(m.atoms[4]); }
      } finally { q?.delete(); }
    }
  } finally { mol?.delete(); }
  return out;
}

/**
 * The pKa values of one molecule given as RDKit JSON. `rd`, the RDKit module, finds the drawn
 * compound in the measured tables; without it every value is predicted. Null until loadPkaModel
 * has finished. The same answer for any atom order.
 */
export function predictPka(json: string, rd?: PkaRdkit): PkaAnswer | null {
  if (!net) return null;
  try {
    return answerFor(net, json, rd);
  } catch {
    // (a drawing that can't be read: no values, said so)
    return { sites: [], compound: [], leftOut: [], note: 'This structure could not be read for pKa values.' };
  }
}

function answerFor(net: PkaNet, json: string, rd?: PkaRdkit): PkaAnswer {
  const all: PkaRdkitPrediction = net.predictFromRdkitJson(json, { includeWeak: true });

  const g0 = (g: SiteClass) => g.s.atomIdx;
  // symmetry-equivalent atoms, from the molecule's automorphisms (without RDKit, the network's
  // own: it is exactly invariant to atom order, so equivalent sites get bit-identical values)
  const orbit = rd ? orbitsOf(rd, json) : null;
  // (at a drawn ion's charged atom the network gives the step between it and its neutral form, under
  // the neutral form's kind: an O⁻'s value is its conjugate acid's, so a base's, and an NH⁺'s an acid's)
  const j0 = JSON.parse(json), atoms0: { z?: number; chg?: number }[] = j0.molecules?.[0]?.atoms ?? [];
  const chgOf = (a: number) => atoms0[a]?.chg ?? j0.defaults?.atom?.chg ?? 0;
  const turned = new Set<PkaSitePrediction>();
  const flipped = all.sites.map((x): PkaSitePrediction => {
    const k: 'acid' | 'base' | null = x.kind === 'acid' && chgOf(x.atomIdx) < 0 ? 'base' : x.kind === 'base' && chgOf(x.atomIdx) > 0 ? 'acid' : null;
    if (!k) return x;
    const y = { ...x, kind: k };
    turned.add(y);
    return y;
  });
  const groups: SiteClass[] = [];
  for (const s of flipped) {
    const atom = s.atomIdx;
    // (one site per atom and kind: a turned one over the network's own, as an NH₃⁺'s N–H acid)
    const dup = groups.find((g) => g.kind === s.kind && g.atoms.includes(atom));
    if (dup) { if (turned.has(s) && g0(dup) === atom) dup.s = s; continue; }
    const same = groups.find((g) => g.kind === s.kind && (orbit ? orbit[g.atoms[0]] === orbit[atom] : g.s.groupName === s.groupName && g.s.pka === s.pka && g.s.pkaSd === s.pkaSd));
    if (same) same.atoms.push(atom); else groups.push({ kind: s.kind, atoms: [atom], s, active: false, turned: turned.has(s) });
  }
  for (const g of groups) g.atoms.sort((a, b) => a - b);

  let rules: { atom: number; kind: 'acid' | 'base'; pka: number; group: string }[] | null = null;
  const ruleSites = () => (rules ??= (() => { try { return estimatePka(json); } catch { return []; } })());

  const amides = carboxamideNs(json);
  // (in a drawn ion, its charged atoms and the sites they were equivalent to in the neutral compound:
  // the network gives them all the first step again, as it does bicarbonate's O–H, 3.5 against 10.3)
  const ionMates = new Set<number>();
  if (rd) for (const p of piecesOf(json)) {
    if (!p.neutral) continue;
    const po = orbitsOf(rd, p.json);
    if (!po) continue;
    const cls = new Set(p.changed.map((a) => po[p.atoms.indexOf(a)]));
    for (const c of cls) { const members = p.atoms.filter((_, i) => po[i] === c); if (members.length > 1) for (const a of members) ionMates.add(a); }
  }
  let held: Set<number> | null = null;
  const bonded = () => (held ??= rd ? heldByHBond(rd, json) : new Set<number>());
  // (the network's per-atom results count heavy atoms only)
  const heavyOf: number[] = [];
  const zOf: number[] = [];
  { const j = JSON.parse(json), z0 = j.defaults?.atom?.z ?? 6; let h = 0; for (const a of j.molecules?.[0]?.atoms ?? []) { const z = a.z ?? z0; zOf.push(z); heavyOf.push(z === 1 ? -1 : h++); } }
  // (too weak, judged under the kind the network gave: a turned site keeps its candidacy)
  const weakOf = (x: PkaSitePrediction) => {
    const a = all.atoms[heavyOf[x.atomIdx]], k: 'acid' | 'base' = turned.has(x) ? (x.kind === 'acid' ? 'base' : 'acid') : x.kind;
    return tooWeak({ ...x, kind: k }, !!(k === 'acid' ? a?.isAcidCand : a?.isBaseCand));
  };
  // (a site that counts in water: not too weak, or a C–H acid the rules give)
  for (const g of groups) {
    const weak = weakOf(g.s);
    g.active = g.s.groupName !== UNREPORTED && (!weak || (g.s.groupName === FROM_RULES && ruleSites().some((x) => x.kind === 'acid' && g.atoms.includes(x.atom))));
  }
  const cur = rd ? curatedFor(rd, json) : { values: [] as SiteValue[], pieces: [] as number[][] };
  const { placed, compound } = rd ? place(rd, lookUp(rd, json), groups, (a) => zOf[a], amides, new Set(cur.pieces.map((x) => x.join()))) : { placed: [] as Placed[], compound: [] as PkaCompoundValue[] };
  const curSite = (v: SiteValue, alike: number[], group: string): PkaSiteValue => ({
    kind: v.kind, atom: alike[0], alike, group, value: v.value, range: [v.value, v.value], solvent: 'water',
    from: {
      how: 'measured', name: v.e.name, paper: SITE_DATA.papers[v.paper], approx: false, ...(v.e.cid ? { cid: v.e.cid } : {}),
      // (an entry's note on overlapping steps goes only on the sites it is about)
      ...(v.e.note && (!v.e.coupled || v.coupled.length) ? { note: v.e.note } : {}), basis: v.e.basis, ...(v.later.length ? { later: v.later } : {}), ...(v.coupled.length ? { coupled: v.coupled } : {}),
    },
  });
  const curUsed = new Set<SiteValue>();
  const sites: PkaSiteValue[] = [];
  const leftOut: PkaAnswer['leftOut'] = [];
  const used = new Set<Placed>();
  for (const g of groups) {
    const { s } = g;
    const atom = g.atoms[0];
    // (the values at any of its equivalent atoms, together)
    const c0 = cur.values.find((v) => v.kind === g.kind && g.atoms.includes(v.atom));
    if (c0) {
      for (const v of cur.values) if (v.kind === g.kind && g.atoms.includes(v.atom)) curUsed.add(v);
      sites.push(curSite(c0, g.atoms, s.groupName));
      // (its DMSO values stay)
      const dm = placed.filter((p) => p.kind === g.kind && p.solvent === 'DMSO' && g.atoms.includes(p.atom));
      for (const p of dm) used.add(p);
      if (dm.length) { const v = measuredValue(dm, atom, g.atoms, s.groupName); if (v) sites.push(v); }
      continue;
    }
    const here = placed.filter((p) => p.kind === g.kind && g.atoms.includes(p.atom));
    for (const p of here) used.add(p);
    // (one row's values at equivalent atoms are its successive steps there: the group's own is the
    // first, an acid's lowest and a base's highest; succinic acid's 4.19, not 5.48 as well)
    const mine = here.filter((p) => !here.some((q) => q !== p && q.row === p.row && q.solvent === p.solvent && (g.kind === 'acid' ? q.value < p.value : q.value > p.value)));
    const dmso = mine.filter((p) => p.solvent === 'DMSO');
    if (dmso.length) { const v = measuredValue(dmso, atom, g.atoms, s.groupName); if (v) sites.push(v); }
    const wet = mine.filter((p) => p.solvent === 'water');
    const water = wet.length ? measuredValue(wet, atom, g.atoms, s.groupName) : null;
    if (water) { sites.push(water); continue; }
    if (s.groupName === UNREPORTED) continue;
    const out = (why: string) => leftOut.push({ atom, alike: g.atoms, kind: g.kind, group: s.groupName, why });
    const at = all.atoms[heavyOf[s.atomIdx]];
    const weak = weakOf(s);
    if (s.groupName === FROM_RULES) {
      // (the rules give C–H acids up to 16, so a weak one they cover is still shown)
      const r = ruleSites().find((x) => x.kind === 'acid' && g.atoms.includes(x.atom));
      if (r) sites.push({ kind: 'acid', atom, alike: g.atoms, group: s.groupName, value: r.pka, range: [r.pka - RULE_ERROR, r.pka + RULE_ERROR], solvent: 'water', from: { how: 'estimated' } });
      else out(weak ? WHY_WEAK : WHY_NO_RULE);
      continue;
    }
    if (g.kind === 'acid' && g.atoms.some((a) => amides.has(a))) { out(weak ? WHY_WEAK : WHY_INACCURATE); continue; }
    // (a weak acid's H is listed with why, a weak base, such as every carbonyl oxygen, is not)
    if (weak) { if (CARBON.has(s.groupName) || (g.kind === 'acid' && at?.isAcidCand)) out(WHY_WEAK); continue; }
    if (!PROVEN.has(s.groupName)) { out(MISSED.has(s.groupName) ? WHY_INACCURATE : WHY_UNPROVEN); continue; }
    if (s.rangeHigh - s.rangeLow >= WIDEST) { out(WHY_UNSURE); continue; }
    if (g.atoms.some((a) => bonded().has(a))) { out(WHY_HBOND); continue; }
    if (g.atoms.some((a) => ionMates.has(a))) { out(WHY_ION); continue; }
    sites.push({ kind: g.kind, atom, alike: g.atoms, group: s.groupName, value: s.pka, range: [s.rangeLow, s.rangeHigh], solvent: 'water', from: { how: 'predicted' } });
  }
  // (measured values at an atom the network has no site for: guanidine's 13.71, arsenous acid's 9.22)
  const rest = new Map<string, Placed[]>();
  for (const p of placed) if (!used.has(p)) { const k = `${p.atom}|${p.kind}|${p.solvent}`; rest.set(k, [...(rest.get(k) ?? []), p]); }
  for (const ps of rest.values()) { const o = orbit?.[ps[0].atom]; const alike = o === undefined ? [ps[0].atom] : orbit!.map((x, i) => (x === o ? i : -1)).filter((i) => i >= 0); const v = measuredValue(ps, ps[0].atom, alike, ps[0].row.cls); if (v) sites.push(v); }
  // (curated values at atoms the network has no site for, as amidines')
  for (const v of cur.values) {
    if (curUsed.has(v)) continue;
    const alike = cur.values.filter((w) => w.kind === v.kind && w.value === v.value && w.e === v.e && (orbit ? orbit[w.atom] === orbit[v.atom] : w.atom === v.atom)).map((w) => w.atom).sort((a, b) => a - b);
    for (const w of cur.values) if (w.kind === v.kind && alike.includes(w.atom)) curUsed.add(w);
    sites.push(curSite(v, alike, v.e.name));
  }
  const rank = (x: PkaSiteValue) => (x.solvent === 'water' ? 0 : 2) + (x.kind === 'acid' ? 0 : 1);
  sites.sort((a, b) => rank(a) - rank(b) || (a.kind === 'acid' ? a.value - b.value : b.value - a.value) || a.atom - b.atom);
  // (each left-out site's nearest measured compound, as a comparison)
  const drawn = rd && leftOut.length ? bits(rd, plainJson(json)) : null;
  if (rd && drawn) for (const l of leftOut) { const n = nearestFor(rd, drawn, l.group, l.kind); if (n) l.nearest = n; }
  // (a compound-level value that is already on an atom, from the same compound, isn't listed twice)
  const onAtoms = sites.filter((x) => x.from.how === 'measured');
  // (by the compound's name: in a drawing of several compounds, another's value doesn't hide it)
  const listed = compound.filter((c) => !c.values.every((v) => onAtoms.some((x) => x.solvent === c.solvent && x.from.how === 'measured' && x.from.name === c.name && Math.abs(x.value - v) <= MOST_SPREAD)));
  const answer: PkaAnswer = { sites, compound: listed, leftOut };
  // (flagged, not withheld: the network learned closed-shell molecules only)
  const r0 = j0.defaults?.atom?.nRad ?? 0;
  if ((j0.molecules?.[0]?.atoms ?? []).some((a: { nRad?: number }) => (a.nRad ?? r0) > 0)) answer.note = WHY_RADICAL;
  if (all.unsupportedAtoms?.length) answer.note = sites.length ? 'Part of this structure has an element the pKa model has not learned: only measured values are shown for it.' : 'Part of this structure has an element the pKa model has not learned, so it has no values.';
  return answer;
}
