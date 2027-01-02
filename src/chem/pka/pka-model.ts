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
import { PKA_VALUES, acidicSite, type PkaValue } from '../../kb/pka';
import KEY from '../../kb/pka-key.json';
import NEAR from '../../kb/pka-near.json';

/** Where a value comes from. */
export type PkaOrigin =
  | { how: 'predicted' }
  | { how: 'estimated' }
  | { how: 'measured'; name: string; paper: string; approx: boolean; cid?: number };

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

export interface PkaAnswer {
  /** Acids by rising value, then bases by falling value; water before DMSO. */
  sites: PkaSiteValue[];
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
interface KeyValue { row: PkaValue; kind: 'acid' | 'base'; z: number }
const ELEMENT: Record<string, number> = { C: 6, N: 7, O: 8, F: 9, P: 15, S: 16, Cl: 17, Se: 34, Br: 35, I: 53 };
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
        m.set(key, [...(m.get(key) ?? []), { row, kind: g >= 8 && g <= 10 ? 'base' : 'acid', z }]);
      }
    } finally { mol?.delete(); }
  }
  return (keyWater = m);
}

type JsonAtom = { z?: number; impHs?: number; chg?: number; isotope?: number; [k: string]: unknown };
type JsonBond = { bo?: number; atoms: [number, number]; stereoAtoms?: number[]; [k: string]: unknown };

/** (every mapping, not one per atom set: benzimidazole's two N trade places in the second) */
const ALL_MAPS = JSON.stringify({ uniquify: false, maxMatches: 64 });
/** The molecule without RDKit's extensions (ring and aromaticity records), which no longer fit a drawing whose atoms were renumbered, and then make RDKit refuse it. */
function plainJson(json: string): string {
  const j = JSON.parse(json);
  const m = j.molecules?.[0];
  if (!m?.extensions) return json;
  const { extensions: _, ...rest } = m;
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
interface Piece { json: string; atoms: number[]; neutral: boolean; skip: { acid: number; base: number }; hs: number[] }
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
    })).filter((b) => !b.stereoAtoms || b.stereoAtoms.every((x) => x >= 0));
    const make = (neutral: boolean) => {
      const skip = { acid: 0, base: 0 };
      const atoms = keep.map((x) => {
        let c = chg[x], h = hs[x];
        if (neutral && c === -1 && (z[x] === 8 || z[x] === 16 || z[x] === 7) && !nb[x].some((y) => chg[y] > 0)) { c = 0; h++; skip.acid++; }
        else if (neutral && c === 1 && z[x] === 7 && h > 0 && !nb[x].some((y) => chg[y] < 0)) { c = 0; h--; skip.base++; }
        return { ...mol.atoms[x], z: z[x], impHs: h, chg: c, isotope: 0 };
      });
      return { changed: skip.acid + skip.base > 0, skip, hs: atoms.map((a) => a.impHs), json: JSON.stringify({ rdkitjson: { version: 11 }, defaults: JSON_DEFAULTS, molecules: [{ atoms, bonds }] }) };
    };
    const dr = make(false);
    out.push({ json: dr.json, atoms: keep, neutral: false, skip: { acid: 0, base: 0 }, hs: dr.hs });
    const nt = make(true);
    if (nt.changed) out.push({ json: nt.json, atoms: keep, neutral: true, skip: nt.skip, hs: nt.hs });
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

/** `skip`: the parent's first steps a drawn ion has already taken (hydrogen oxalate: oxalic acid's 1.23), and `atoms` the drawn piece's. */
interface Found { atom: number; kind: 'acid' | 'base'; solvent: 'water' | 'DMSO'; rows: PkaValue[]; skip?: Piece['skip']; atoms?: number[] }
/** A Key pKa Values row the drawing matched, with the drawing's atoms of its piece. */
interface KeyFound { key: KeyValue; atoms: number[]; skip: Piece['skip'] }

/**
 * A row's values, lowest first. Left out: a row that prints a later step without the first
 * ("--, 5.57", "strong"), and a value its notes put in a solvent mixture.
 */
const usable = (v: PkaValue) => !/--|strong|%|ethanol|dioxane|acetone|cellosolve/i.test(v.notes);
const valuesOf = (v: PkaValue): number[] => v.pka.replace(/~/g, '').replace(/−/g, '-').split(',').map((x) => Number.parseFloat(x)).filter(Number.isFinite);
/** (an acid's first proton is its lowest value, a base's first, the pKaH of the free base, its highest) */
const valueOf = (v: PkaValue, kind: 'acid' | 'base'): number => { const all = valuesOf(v); return kind === 'acid' ? all[0] : all[all.length - 1]; };

/** The tables' values for the drawn compound, each at its atom of the drawing (the Key pKa Values' rows, which name no atom, apart). */
function lookUp(rd: PkaRdkit, json: string): { found: Found[]; keys: KeyFound[] } {
  const found: Found[] = [];
  const keys: KeyFound[] = [];
  for (const piece of piecesOf(json)) {
    const mol = rd.get_mol(piece.json);
    try {
      if (!mol?.is_valid()) continue;
      const flat = mol.get_smiles(FLAT), own = mol.get_smiles();
      const all = (measuredIndex(rd).get(flat) ?? []).filter(usable);
      // (the rows with the drawing's stereo; if none, all of them: enantiomers share their pKa values)
      const same = all.filter((v) => rowKey.get(v) === own);
      const rows = same.length ? same : all;
      const here: Found[] = [];
      for (const v of rows) {
        const at = strongAtom.get(v);
        const site: [number, 0 | 1] | null = at !== undefined ? [at, 0] : acidicSite(v as unknown as Record<string, string>);
        if (!site) continue;
        const q = rd.get_mol(v.smiles);
        try {
          if (!q?.is_valid()) continue;
          // (the mapping that puts the row's atom on a drawn atom with as many H: a symmetric or
          // tautomeric ring can map imidazole's N–H onto its other N, which gave the N–H the ring's
          // conjugate acid value for some atom orders)
          const maps = mol.get_substruct_matches
            ? matchesOf(mol.get_substruct_matches(q, ALL_MAPS))
            : [JSON.parse(mol.get_substruct_match(q) || '{}') as { atoms?: number[] }];
          const qh = hsOf(q.get_json?.() ?? '')[site[0]];
          const m0 = maps.find((m) => m.atoms?.[site[0]] !== undefined && (qh === undefined || piece.hs[m.atoms[site[0]]] === qh));
          const a = m0?.atoms?.[site[0]];
          if (a === undefined) continue;
          const atom = piece.atoms[a], kind = site[1] ? 'base' : 'acid', solvent = v.solvent === 'DMSO' ? 'DMSO' : 'water';
          const f = here.find((x) => x.atom === atom && x.kind === kind && x.solvent === solvent);
          if (f) f.rows.push(v); else here.push({ atom, kind, solvent, rows: [v], skip: piece.skip, atoms: piece.atoms });
        } finally { q?.delete(); }
      }
      const mine = (keyIndex(rd).get(flat) ?? []).map((key) => ({ key, atoms: piece.atoms, skip: piece.skip }));
      // (the neutral parent adds only what the ion as drawn had none of: a drawn monoanion keeps its
      // own value, not its parent acid's first)
      const had = new Set(found.filter((f) => piece.atoms.includes(f.atom)).map((f) => `${f.kind}|${f.solvent}`));
      for (const k of keys) if (k.atoms === piece.atoms) had.add(`${k.key.kind}|${solventOf(k.key.row)}`);
      for (const f of here) if (!piece.neutral || !had.has(`${f.kind}|${f.solvent}`)) found.push(f);
      for (const k of mine) if (!piece.neutral || !had.has(`${k.key.kind}|${solventOf(k.key.row)}`)) keys.push(k);
    } finally { mol?.delete(); }
  }
  return { found, keys };
}

/** Sources more than this far apart are measuring something different (another step, another
 *  convention); below 0, where water can't measure, they are shown as a range instead. */
const MOST_SPREAD = 1;
/** A measured value this far from the network's at an atom belongs to another site or step. */
const MOST_OFF = 5;
/** A row's later value goes to another site only this close to the network's value there. */
const MOST_SPREAD_OTHER = 2;

/** A measured value placed at its atom: the table's, or, where it fits the network there, as the other kind. */
interface Placed { atom: number; kind: 'acid' | 'base'; solvent: 'water' | 'DMSO'; value: number; row: PkaValue; key?: true }

/**
 * Where each measured value goes. The tables' site for a row is worked out by rough rules and each
 * row's first value (scripts/kb/build-pka-acidic.mjs), so a water value is checked against the
 * network at that atom: it stays there if it fits, moves to the other kind at the same atom if it
 * fits that (ammonia's 9.25 is ammonium's), and otherwise stays only if it is a row's one value and
 * fits no site in the molecule (the network, not the table, is then off: nitroethane's 8.6). A row
 * of several values gives the one nearest the network's there. DMSO values, which the network
 * doesn't predict, stay as the table has them.
 */
function place(found: Found[], keys: KeyFound[], net: Map<string, number>, sites: PkaSitePrediction[], z: (atom: number) => number, amides: Set<number>): Placed[] {
  const out: Placed[] = [];
  const nearest = (vals: number[], p: number) => vals.reduce((a, b) => (Math.abs(b - p) < Math.abs(a - p) ? b : a));
  const fit = (atom: number, kind: 'acid' | 'base', vals: number[]): number | null => {
    const p = net.get(`${atom}|${kind}`);
    if (p === undefined) return null;
    const v = nearest(vals, p);
    return Math.abs(v - p) <= MOST_OFF ? v : null;
  };
  const other = (k: 'acid' | 'base') => (k === 'acid' ? 'base' : 'acid');
  for (const f of found) for (const row of f.rows) {
    if (f.solvent === 'DMSO' || strongAtom.has(row)) { out.push({ atom: f.atom, kind: f.kind, solvent: f.solvent, value: valueOf(row, f.kind), row }); continue; }
    let vals = valuesOf(row);
    // (a drawn ion: its parent's steps it has already taken are not its own; an acid's come first, a base's last)
    const sk = f.skip?.[f.kind] ?? 0;
    if (sk && vals.length > sk) vals = f.kind === 'acid' ? vals.slice(sk) : vals.slice(0, vals.length - sk);
    let kind = f.kind, value = fit(f.atom, kind, vals);
    if (value === null && (value = fit(f.atom, other(kind), vals)) !== null) kind = other(kind);
    if (value === null && vals.length === 1 && !sites.some((x) => x.atomIdx !== f.atom && Math.abs(x.pka - vals[0]) <= MOST_OFF)) value = vals[0];
    // (never on a plain amide N–H, far too weak an acid for any water value: a peptide's row lists its side chains' and ends' steps)
    if (value === null || (kind === 'acid' && amides.has(f.atom))) continue;
    out.push({ atom: f.atom, kind, solvent: 'water', value, row });
    // (a row's other values, each at the network's site in the piece nearest it, if close enough:
    // lysine's 8.95 and 10.53 at its two amines; only at a group the network is proven on, nearest pairs first)
    const rest = vals.filter((_, i) => i !== vals.indexOf(value!));
    const taken = new Set([`${f.atom}|${kind}`]);
    const pairs = rest.flatMap((v) => sites.filter((x) => f.atoms?.includes(x.atomIdx) && PROVEN.has(x.groupName) && !(x.kind === 'acid' && amides.has(x.atomIdx)) && Math.abs(x.pka - v) <= MOST_SPREAD_OTHER).map((x) => ({ v, x, d: Math.abs(x.pka - v) })));
    pairs.sort((a, b) => a.d - b.d);
    const done = new Set<number>();
    for (const { v, x } of pairs) {
      const k = `${x.atomIdx}|${x.kind}`;
      if (taken.has(k) || done.has(v)) continue;
      taken.add(k); done.add(v);
      out.push({ atom: x.atomIdx, kind: x.kind, solvent: 'water', value: v, row });
    }
  }
  // (a Key pKa Values row: at the site of its element and kind nearest its value)
  for (const { key, atoms, skip } of keys) {
    const vals = valuesOf(key.row);
    const sk = skip[key.kind];
    if (sk >= vals.length) continue;
    const v = key.kind === 'acid' ? vals[sk] : vals[vals.length - 1 - sk];
    // (an unactivated C–H only where the compound has no other: ethyl acetate's is the acetyl CH₃)
    const can = sites.filter((x) => x.kind === key.kind && atoms.includes(x.atomIdx) && z(x.atomIdx) === key.z);
    const firm = can.filter((x) => x.groupName !== UNREPORTED);
    // (in DMSO, where the network's water values don't compare, the compound's strongest site of that element)
    const dmso = key.row.solvent === 'DMSO';
    const score = (x: PkaSitePrediction) => (dmso ? (key.kind === 'acid' ? x.pka : -x.pka) : Math.abs(x.pka - v));
    let best: PkaSitePrediction | null = null;
    for (const x of firm.length ? firm : can) if ((dmso || key.kind !== 'acid' || !amides.has(x.atomIdx)) && (!best || score(x) < score(best))) best = x;
    if (best) out.push({ atom: best.atomIdx, kind: key.kind, solvent: dmso ? 'DMSO' : 'water', value: v, row: key.row, key: true });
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
    from: { how: 'measured', name: r0.name, paper: papers.join('; '), approx, ...(r0.cid ? { cid: r0.cid } : {}) },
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
  if (!rd.get_qmol) return out;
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
    return { sites: [], leftOut: [], note: 'This structure could not be read for pKa values.' };
  }
}

function answerFor(net: PkaNet, json: string, rd?: PkaRdkit): PkaAnswer {
  const all: PkaRdkitPrediction = net.predictFromRdkitJson(json, { includeWeak: true });

  // symmetry-equivalent atoms: the network is exactly invariant to atom order, so equivalent sites
  // get bit-identical values and classes
  const groups: { kind: 'acid' | 'base'; atoms: number[]; s: PkaSitePrediction }[] = [];
  for (const s of all.sites) {
    const atom = s.atomIdx;
    const same = groups.find((g) => g.kind === s.kind && g.s.groupName === s.groupName && g.s.pka === s.pka && g.s.pkaSd === s.pkaSd);
    if (same) same.atoms.push(atom); else groups.push({ kind: s.kind, atoms: [atom], s });
  }
  for (const g of groups) g.atoms.sort((a, b) => a - b);

  const { found, keys } = rd ? lookUp(rd, json) : { found: [], keys: [] };
  let rules: { atom: number; kind: 'acid' | 'base'; pka: number; group: string }[] | null = null;
  const ruleSites = () => (rules ??= (() => { try { return estimatePka(json); } catch { return []; } })());

  const amides = carboxamideNs(json);
  let held: Set<number> | null = null;
  const bonded = () => (held ??= rd ? heldByHBond(rd, json) : new Set<number>());
  // (the network's per-atom results count heavy atoms only)
  const heavyOf: number[] = [];
  const zOf: number[] = [];
  { const j = JSON.parse(json), z0 = j.defaults?.atom?.z ?? 6; let h = 0; for (const a of j.molecules?.[0]?.atoms ?? []) { const z = a.z ?? z0; zOf.push(z); heavyOf.push(z === 1 ? -1 : h++); } }
  const netAt = new Map(all.sites.map((x) => [`${x.atomIdx}|${x.kind}`, x.pka] as [string, number]));
  const placed = place(found, keys, netAt, all.sites, (a) => zOf[a], amides);
  const sites: PkaSiteValue[] = [];
  const leftOut: PkaAnswer['leftOut'] = [];
  const used = new Set<Placed>();
  for (const g of groups) {
    const { s } = g;
    const atom = g.atoms[0];
    // (the values at any of its equivalent atoms, together)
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
    const weak = tooWeak(s, !!(s.kind === 'acid' ? at?.isAcidCand : at?.isBaseCand));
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
    sites.push({ kind: g.kind, atom, alike: g.atoms, group: s.groupName, value: s.pka, range: [s.rangeLow, s.rangeHigh], solvent: 'water', from: { how: 'predicted' } });
  }
  // (measured values at an atom the network has no site for: guanidine's 13.71, arsenous acid's 9.22)
  const rest = new Map<string, Placed[]>();
  for (const p of placed) if (!used.has(p)) { const k = `${p.atom}|${p.kind}|${p.solvent}`; rest.set(k, [...(rest.get(k) ?? []), p]); }
  for (const ps of rest.values()) { const v = measuredValue(ps, ps[0].atom, [ps[0].atom], ps[0].row.cls); if (v) sites.push(v); }
  const rank = (x: PkaSiteValue) => (x.solvent === 'water' ? 0 : 2) + (x.kind === 'acid' ? 0 : 1);
  sites.sort((a, b) => rank(a) - rank(b) || (a.kind === 'acid' ? a.value - b.value : b.value - a.value) || a.atom - b.atom);
  // (each left-out site's nearest measured compound, as a comparison)
  const drawn = rd && leftOut.length ? bits(rd, plainJson(json)) : null;
  if (rd && drawn) for (const l of leftOut) { const n = nearestFor(rd, drawn, l.group, l.kind); if (n) l.nearest = n; }
  const answer: PkaAnswer = { sites, leftOut };
  // (flagged, not withheld: the network learned closed-shell molecules only)
  const j0 = JSON.parse(json), r0 = j0.defaults?.atom?.nRad ?? 0;
  if ((j0.molecules?.[0]?.atoms ?? []).some((a: { nRad?: number }) => (a.nRad ?? r0) > 0)) answer.note = WHY_RADICAL;
  if (all.unsupportedAtoms?.length) answer.note = sites.length ? 'Part of this structure has an element the pKa model has not learned: only measured values are shown for it.' : 'Part of this structure has an element the pKa model has not learned, so it has no values.';
  return answer;
}
