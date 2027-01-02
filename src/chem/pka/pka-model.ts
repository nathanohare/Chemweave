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

export interface PkaAnswer {
  /** Acids by rising value, then bases by falling value; water before DMSO. */
  sites: PkaSiteValue[];
  /** Sites with no value, each with a short reason a person can read. */
  leftOut: { atom: number; alike: number[]; kind: 'acid' | 'base'; group: string; why: string }[];
  /** A message about the whole molecule (an element the network doesn't know), if any. */
  note?: string;
}

/** What predictPka needs of the RDKit module, to find the drawn compound in the measured tables. */
export interface PkaRdkit {
  get_mol(input: string): { is_valid(): boolean; get_smiles(): string; get_substruct_match(q: unknown): string; delete(): void } | null;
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
 * Strong acids the Williams compilation lacks or gives one old value for, from Reich's water table
 * (H. J. Reich, Equilibrium pKa Table (H₂O Solvent), ACS Division of Organic Chemistry, updated
 * 2024; the same compiler's DMSO table is src/kb/pka-dmso.json). [name, SMILES, pKa, the atom
 * whose H comes off]. Values below 0 can't be measured directly in water, and published ones
 * differ by a unit or more, so they are shown as approximate; where Williams has the acid too,
 * both values are shown as a range.
 */
const REICH_WATER = 'Reich, Equilibrium pKa Table (H₂O Solvent), ACS Division of Organic Chemistry, 2024';
const STRONG: [string, string, number, number][] = [
  ['Hydrogen iodide', 'I', -10.3, 0],
  ['Hydrogen bromide', 'Br', -9.8, 0],
  ['Hydrogen chloride', 'Cl', -7.3, 0],
  ['Hydrogen fluoride', 'F', 3.2, 0],
  ['Trifluoromethanesulfonic acid', 'OS(=O)(=O)C(F)(F)F', -14, 0],
  ['Methanesulfonic acid', 'CS(=O)(=O)O', -2.6, 4],
  ['Trifluoroacetic acid', 'OC(=O)C(F)(F)F', -0.3, 0],
  ['Picric acid', 'Oc1c([N+](=O)[O-])cc([N+](=O)[O-])cc1[N+](=O)[O-]', 0.3, 0],
];
/** The atom of each strong-acid row (the tables' own rows have theirs in src/kb/pka-acidic.json). */
const strongAtom = new WeakMap<PkaValue, number>();
const STRONG_ROWS: PkaValue[] = STRONG.map(([name, smiles, pka, atom]) => {
  const v: PkaValue = { name, smiles, pka: pka < 0 ? `~${pka}` : String(pka), solvent: 'Water', site: '', cls: 'Strong acids', notes: '', papers: [REICH_WATER], dois: [''], cid: null, from: 'reich' };
  strongAtom.set(v, atom);
  return v;
});

/** The measured tables by canonical SMILES (the engine's own, so a drawing matches), built once. */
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
      const key = mol.get_smiles();
      m.set(key, [...(m.get(key) ?? []), v]);
    } finally { mol?.delete(); }
  }
  return (measured = m);
}

/** [group, name, SMILES, water pKa, its papers, DMSO pKa, its papers, acidic hydrogen, note, PubChem CID] */
type KeyRow = [number, string, string, string, number[], string, number[], string, string, number];
const K = KEY as unknown as { papers: string[]; rows: KeyRow[] };
/** The Key pKa Values' water values by canonical SMILES: checked against their papers one by one,
 *  so they are used in place of the compilation's for the same hydrogen. */
let keyWater: Map<string, PkaValue[]> | null = null;
function keyIndex(rd: PkaRdkit): Map<string, PkaValue[]> {
  if (keyWater) return keyWater;
  const m = new Map<string, PkaValue[]>();
  for (const [, name, smiles, water, wp, , , site, note, cid] of K.rows) {
    if (!water || !Number.isFinite(first(water))) continue;
    const mol = rd.get_mol(smiles);
    try {
      if (!mol?.is_valid()) continue;
      const key = mol.get_smiles();
      const v: PkaValue = { name, smiles, pka: water, solvent: 'Water', site, cls: '', notes: note, papers: wp.map((i) => K.papers[i]), dois: [], cid: cid || null, from: 'williams' };
      m.set(key, [...(m.get(key) ?? []), v]);
    } finally { mol?.delete(); }
  }
  return (keyWater = m);
}

type JsonAtom = { z?: number; impHs?: number; chg?: number; isotope?: number; [k: string]: unknown };
type JsonBond = { bo?: number; atoms: [number, number]; stereoAtoms?: number[]; [k: string]: unknown };

/**
 * The compounds the tables could list for a drawing: each piece of it (a lone metal ion or halide
 * set aside), first as drawn, as the water table lists ions too (H₂PO₄⁻, a phthalate monoanion),
 * then with a drawn anion given its proton back and an ammonium its extra one taken off, as
 * estimatePka reads a drawing. Stereo is kept (maleic and fumaric acid differ); drawn hydrogens are
 * folded into their atoms and isotopes dropped, so [2H] or an explicit H finds the compound. Each
 * has its RDKit JSON and each of its atoms' index in the drawing.
 */
function piecesOf(json: string): { json: string; atoms: number[]; neutral: boolean }[] {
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
  const out: { json: string; atoms: number[]; neutral: boolean }[] = [];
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
      let changed = false;
      const atoms = keep.map((x) => {
        let c = chg[x], h = hs[x];
        if (neutral && c === -1 && (z[x] === 8 || z[x] === 16 || z[x] === 7) && !nb[x].some((y) => chg[y] > 0)) { c = 0; h++; changed = true; }
        else if (neutral && c === 1 && z[x] === 7 && h > 0 && !nb[x].some((y) => chg[y] < 0)) { c = 0; h--; changed = true; }
        return { ...mol.atoms[x], z: z[x], impHs: h, chg: c, isotope: 0 };
      });
      return { changed, json: JSON.stringify({ rdkitjson: { version: 11 }, defaults: JSON_DEFAULTS, molecules: [{ atoms, bonds }] }) };
    };
    out.push({ json: make(false).json, atoms: keep, neutral: false });
    const nt = make(true);
    if (nt.changed) out.push({ json: nt.json, atoms: keep, neutral: true });
  }
  return out;
}

/** The N atoms of a plain carboxamide N–H: one C=O on the N, no sulfonyl or second acyl group. */
function carboxamideNs(json: string): Set<number> {
  const j = JSON.parse(json);
  const defs = j.defaults ?? {};
  const mol: JsonMol | undefined = j.molecules?.[0];
  const out = new Set<number>();
  if (!mol) return out;
  const z = mol.atoms.map((a) => a.z ?? defs.atom?.z ?? 6);
  const nb: [number, number][][] = mol.atoms.map(() => []);
  for (const b of mol.bonds) { const bo = b.bo ?? defs.bond?.bo ?? 1; nb[b.atoms[0]].push([b.atoms[1], bo]); nb[b.atoms[1]].push([b.atoms[0], bo]); }
  const acyl = (c: number) => z[c] === 6 && nb[c].some(([o, bo]) => bo === 2 && z[o] === 8);
  for (let a = 0; a < z.length; a++) {
    if (z[a] !== 7) continue;
    const near = nb[a].map(([b]) => b);
    if (near.filter(acyl).length === 1 && !near.some((b) => z[b] === 16 || z[b] === 15)) out.add(a);
  }
  return out;
}

interface Found { atom: number; kind: 'acid' | 'base'; solvent: 'water' | 'DMSO'; rows: PkaValue[] }

/**
 * A row's value for the hydrogen it names. A row of several lists them lowest first: an acid's first
 * proton is its lowest, a base's first (the pKaH of the free base) its highest. Left out: a later step
 * printed without the first ("--, 5.57", "strong"), and a value its notes put in a solvent mixture.
 */
const usable = (v: PkaValue) => !/--|strong|%|ethanol|dioxane|acetone|cellosolve/i.test(v.notes);
const valueOf = (v: PkaValue, kind: 'acid' | 'base'): number => {
  const all = v.pka.replace(/~/g, '').replace(/−/g, '-').split(',').map((x) => Number.parseFloat(x)).filter(Number.isFinite);
  return kind === 'acid' ? all[0] : all[all.length - 1];
};

/** The tables' values for the drawn compound, each at its atom of the drawing. */
function lookUp(rd: PkaRdkit, json: string): Found[] {
  const found: Found[] = [];
  for (const piece of piecesOf(json)) {
    const mol = rd.get_mol(piece.json);
    try {
      if (!mol?.is_valid()) continue;
      const canon = mol.get_smiles();
      const rows = (measuredIndex(rd).get(canon) ?? []).filter(usable);
      if (!rows.length) continue;
      const here: Found[] = [];
      for (const v of rows) {
        const own = strongAtom.get(v);
        const site: [number, 0 | 1] | null = own !== undefined ? [own, 0] : acidicSite(v as unknown as Record<string, string>);
        if (!site) continue;
        const q = rd.get_mol(v.smiles);
        try {
          if (!q?.is_valid()) continue;
          const match = JSON.parse(mol.get_substruct_match(q) || '{}') as { atoms?: number[] };
          const a = match.atoms?.[site[0]];
          if (a === undefined) continue;
          const atom = piece.atoms[a], kind = site[1] ? 'base' : 'acid', solvent = v.solvent === 'DMSO' ? 'DMSO' : 'water';
          const same = here.find((f) => f.atom === atom && f.kind === kind && f.solvent === solvent);
          if (same) same.rows.push(v); else here.push({ atom, kind, solvent, rows: [v] });
        } finally { q?.delete(); }
      }
      // (the Key pKa Values' water value, where it has the compound, in place of the compilation's for
      // that hydrogen: the two tables then agree with each other)
      for (const k of keyIndex(rd).get(canon) ?? []) {
        const f = here.find((x) => x.solvent === 'water' && x.rows.some((r) => r.site === k.site));
        if (f) f.rows = [k, ...f.rows.filter((r) => strongAtom.has(r))];
      }
      // (the neutral parent adds only what the ion as drawn had none of: a drawn monoanion keeps its
      // own value, not its parent acid's first)
      const had = new Set(found.filter((f) => piece.atoms.includes(f.atom)).map((f) => `${f.kind}|${f.solvent}`));
      found.push(...(piece.neutral ? here.filter((f) => !had.has(`${f.kind}|${f.solvent}`)) : here));
    } finally { mol?.delete(); }
  }
  return found;
}

/** Sources more than this far apart are measuring something different (another step, another convention). */
const MOST_SPREAD = 1;
/** A measured value this far from the network's at the same atom is most likely another site's or step's. */
const MOST_OFF = 5;

/** One measured value from its rows: where sources differ a little, their mean, with their spread as the range; none where they differ by more. */
function measuredValue(f: Found, alike: number[], group: string): PkaSiteValue | null {
  const vals = f.rows.map((r) => valueOf(r, f.kind));
  const lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo > MOST_SPREAD) return null;
  const value = vals.reduce((a, b) => a + b, 0) / vals.length;
  const approx = hi - lo > 0.3 || f.rows.some((r) => r.pka.startsWith('~'));
  const papers = [...new Set(f.rows.flatMap((r) => r.papers))];
  const r0 = f.rows[0];
  return {
    kind: f.kind, atom: f.atom, alike, group, value, range: [lo, hi], solvent: f.solvent,
    from: { how: 'measured', name: r0.name, paper: papers.join('; '), approx, ...(r0.cid ? { cid: r0.cid } : {}) },
  };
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

  const found = rd ? lookUp(rd, json) : [];
  let rules: { atom: number; kind: 'acid' | 'base'; pka: number; group: string }[] | null = null;
  const ruleSites = () => (rules ??= (() => { try { return estimatePka(json); } catch { return []; } })());

  const amides = carboxamideNs(json);
  // (the network's per-atom results count heavy atoms only)
  const heavyOf: number[] = [];
  { const j = JSON.parse(json), z0 = j.defaults?.atom?.z ?? 6; let h = 0; for (const a of j.molecules?.[0]?.atoms ?? []) heavyOf.push((a.z ?? z0) === 1 ? -1 : h++); }
  const sites: PkaSiteValue[] = [];
  const leftOut: PkaAnswer['leftOut'] = [];
  const used = new Set<Found>();
  for (const g of groups) {
    const { s } = g;
    const atom = g.atoms[0];
    // (the rows at any of its equivalent atoms, together; one far from the network's value is most
    // likely another site's or another step's, as the tables' site notes can be)
    const mine = found.filter((f) => f.kind === g.kind && g.atoms.includes(f.atom));
    for (const f of mine) used.add(f);
    const waterRows = mine.filter((f) => f.solvent === 'water').flatMap((f) => f.rows).filter((r) => Math.abs(valueOf(r, g.kind) - s.pka) <= MOST_OFF || strongAtom.has(r));
    const dmsoRows = mine.filter((f) => f.solvent === 'DMSO').flatMap((f) => f.rows);
    if (dmsoRows.length) { const v = measuredValue({ atom, kind: g.kind, solvent: 'DMSO', rows: dmsoRows }, g.atoms, s.groupName); if (v) sites.push(v); }
    const water = waterRows.length ? measuredValue({ atom, kind: g.kind, solvent: 'water', rows: waterRows }, g.atoms, s.groupName) : null;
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
    if (weak) { if (CARBON.has(s.groupName)) out(WHY_WEAK); continue; }
    if (!PROVEN.has(s.groupName)) { out(MISSED.has(s.groupName) ? WHY_INACCURATE : WHY_UNPROVEN); continue; }
    if (s.rangeHigh - s.rangeLow >= WIDEST) { out(WHY_UNSURE); continue; }
    sites.push({ kind: g.kind, atom, alike: g.atoms, group: s.groupName, value: s.pka, range: [s.rangeLow, s.rangeHigh], solvent: 'water', from: { how: 'predicted' } });
  }
  const rank = (x: PkaSiteValue) => (x.solvent === 'water' ? 0 : 2) + (x.kind === 'acid' ? 0 : 1);
  sites.sort((a, b) => rank(a) - rank(b) || (a.kind === 'acid' ? a.value - b.value : b.value - a.value) || a.atom - b.atom);
  const answer: PkaAnswer = { sites, leftOut };
  if (all.unsupportedAtoms?.length) answer.note = sites.length ? 'Part of this structure has an element the pKa model has not learned: only measured values are shown for it.' : 'Part of this structure has an element the pKa model has not learned, so it has no values.';
  return answer;
}
