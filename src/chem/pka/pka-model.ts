// pKa values for a drawn molecule: every acidic hydrogen and basic atom, each with one value, where
// it came from and its range. A measured value in water (or DMSO) is used wherever the pKa tables
// have one for the drawn compound; otherwise the trained network (pka-net.ts) predicts it in water.
// Sites the network handles badly are left out with a reason rather than given a poor number
// (the maintainer, 2027-01-02: honest gaps beat confident wrong values):
//  - groups that missed the accuracy targets (within 1.0 for pKa 1 to 25, 2 for 25 to 35, 3 beyond)
//    on 452 held-out and textbook compounds: azole and aromatic N–H acids (mean error 2.8) and
//    imine N bases (3.5). The rule-based estimator (src/chem/pka.ts) missed them too.
//  - carbon acids next to a carbonyl, nitrile or nitro group: the rules were far closer there (mean
//    error 0.4 against 1.5), so the rules give that whole group, marked as a rule-based estimate,
//    and any such C–H they don't cover is left out;
//  - acids and bases too weak to matter in water (the network's own cutoffs: N–H and O–H above
//    16.3, C–H above 13.8, bases below −2.5) are not listed: on known compounds its values there
//    are far off (acetonitrile 18.5, measured about 29);
//  - a site whose 80% range is 5 units or wider: those were off by 2 on average.
// C–H bonds with no neighbor that stabilizes the anion are not reported at all.

import { ours, said } from '../../error-text';
import { estimatePka } from '../pka';
import { PkaNet, PKA_MODEL_FILE, type PkaRdkitPrediction, type PkaSitePrediction } from './pka-net';
import { PKA_VALUES, acidicSite, type PkaValue } from '../../kb/pka';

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

const NOT_ACCURATE = new Set(['azole/aromatic NH', 'imine/sp2 N']);
const FROM_RULES = 'activated C-H';
const UNREPORTED = 'unactivated C-H / weak X-H';
const WIDEST = 5;
/** The rules' usual error (Perrin, Dempsey and Serjeant: 0.5 to 1 unit). */
const RULE_ERROR = 1;

export const WHY_INACCURATE = "The pKa model isn't accurate enough for this kind of group yet.";
export const WHY_UNSURE = "The pKa model's range for this site is too wide to give a useful value.";
export const WHY_NO_RULE = 'No reliable value for this kind of C–H acid.';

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

/**
 * The compound as the tables list it: the largest piece of the drawing (a salt's counter-ion set
 * aside), with a drawn anion given its proton back and an ammonium its extra one taken off, as
 * estimatePka reads a drawing. Its RDKit JSON, and each of its atoms' index in the drawing.
 */
function parentOf(json: string): { json: string; atoms: number[] } | null {
  const j = JSON.parse(json);
  const defs = j.defaults ?? {};
  const mol: JsonMol | undefined = j.molecules?.[0];
  if (!mol) return null;
  const n = mol.atoms.length;
  const z = mol.atoms.map((a) => a.z ?? defs.atom?.z ?? 6);
  const hs = mol.atoms.map((a) => a.impHs ?? defs.atom?.impHs ?? 0);
  const chg = mol.atoms.map((a) => a.chg ?? defs.atom?.chg ?? 0);
  const nb: number[][] = Array.from({ length: n }, () => []);
  for (const b of mol.bonds) { nb[b.atoms[0]].push(b.atoms[1]); nb[b.atoms[1]].push(b.atoms[0]); }
  const piece = new Int32Array(n).fill(-1);
  const pieces: number[][] = [];
  for (let s = 0; s < n; s++) {
    if (piece[s] >= 0) continue;
    const p: number[] = [s];
    piece[s] = pieces.length;
    for (let i = 0; i < p.length; i++) for (const b of nb[p[i]]) if (piece[b] < 0) { piece[b] = pieces.length; p.push(b); }
    pieces.push(p);
  }
  const heavy = (p: number[]) => p.filter((a) => z[a] !== 1).length;
  const keep = pieces.reduce((a, b) => (heavy(b) > heavy(a) ? b : a), pieces[0] ?? []);
  if (!keep.length) return null;
  const at = new Map(keep.map((a, i) => [a, i]));
  const atoms = keep.map((a) => {
    let c = chg[a], h = hs[a];
    if (c === -1 && (z[a] === 8 || z[a] === 16 || z[a] === 7) && !nb[a].some((b) => chg[b] > 0)) { c = 0; h++; }
    else if (c === 1 && z[a] === 7 && h > 0 && !nb[a].some((b) => chg[b] < 0)) { c = 0; h--; }
    return { z: z[a], impHs: h, chg: c, nRad: 0 };
  });
  const bonds = mol.bonds.filter((b) => at.has(b.atoms[0]) && at.has(b.atoms[1]))
    .map((b) => ({ bo: b.bo ?? defs.bond?.bo ?? 1, atoms: [at.get(b.atoms[0]), at.get(b.atoms[1])] }));
  return { json: JSON.stringify({ rdkitjson: { version: 11 }, defaults: JSON_DEFAULTS, molecules: [{ atoms, bonds }] }), atoms: keep };
}

interface Found { atom: number; kind: 'acid' | 'base'; solvent: 'water' | 'DMSO'; rows: PkaValue[] }

/** The tables' values for the drawn compound, each at its atom of the drawing. */
function lookUp(rd: PkaRdkit, json: string): Found[] {
  const parent = parentOf(json);
  if (!parent) return [];
  const mol = rd.get_mol(parent.json);
  try {
    if (!mol?.is_valid()) return [];
    const rows = measuredIndex(rd).get(mol.get_smiles()) ?? [];
    const found: Found[] = [];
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
        const atom = parent.atoms[a], kind = site[1] ? 'base' : 'acid', solvent = v.solvent === 'DMSO' ? 'DMSO' : 'water';
        const same = found.find((f) => f.atom === atom && f.kind === kind && f.solvent === solvent);
        if (same) same.rows.push(v); else found.push({ atom, kind, solvent, rows: [v] });
      } finally { q?.delete(); }
    }
    return found;
  } finally { mol?.delete(); }
}

/** One measured value from its rows: where sources disagree, their mean, with their spread as the range. */
function measuredValue(f: Found, alike: number[], group: string): PkaSiteValue {
  const vals = f.rows.map((r) => first(r.pka));
  const lo = Math.min(...vals), hi = Math.max(...vals);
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
  const all: PkaRdkitPrediction = net.predictFromRdkitJson(json, { includeWeak: true });
  const shown = net.predictFromRdkitJson(json);
  const visible = new Set(shown.sites.map((s) => `${s.kind}:${s.atomIdx}`));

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

  const sites: PkaSiteValue[] = [];
  const leftOut: PkaAnswer['leftOut'] = [];
  const used = new Set<Found>();
  for (const g of groups) {
    const { s } = g;
    const atom = g.atoms[0];
    const water = found.find((f) => f.solvent === 'water' && f.kind === g.kind && g.atoms.includes(f.atom));
    if (water) { used.add(water); sites.push(measuredValue(water, g.atoms, s.groupName)); continue; }
    if (s.groupName === UNREPORTED) continue;
    const out = (why: string) => leftOut.push({ atom, alike: g.atoms, kind: g.kind, group: s.groupName, why });
    const weak = !visible.has(`${g.kind}:${atom}`);
    if (s.groupName === FROM_RULES) {
      // (the rules give C–H acids up to 16, so a weak one they cover is still shown)
      const r = ruleSites().find((x) => x.kind === 'acid' && g.atoms.includes(x.atom));
      if (r) sites.push({ kind: 'acid', atom, alike: g.atoms, group: s.groupName, value: r.pka, range: [r.pka - RULE_ERROR, r.pka + RULE_ERROR], solvent: 'water', from: { how: 'estimated' } });
      else if (!weak) out(WHY_NO_RULE);
      continue;
    }
    // (too weak to matter in water, as every carbonyl oxygen's pKaH is: not listed at all)
    if (weak) continue;
    if (NOT_ACCURATE.has(s.groupName)) { out(WHY_INACCURATE); continue; }
    if (s.rangeHigh - s.rangeLow >= WIDEST) { out(WHY_UNSURE); continue; }
    sites.push({ kind: g.kind, atom, alike: g.atoms, group: s.groupName, value: s.pka, range: [s.rangeLow, s.rangeHigh], solvent: 'water', from: { how: 'predicted' } });
  }
  // measured values at sites the network has none for, and every DMSO value (never mixed with water's)
  for (const f of found) {
    if (used.has(f) || (f.solvent === 'water' && sites.some((x) => x.solvent === 'water' && x.kind === f.kind && x.alike.includes(f.atom)))) continue;
    const g = groups.find((x) => x.kind === f.kind && x.atoms.includes(f.atom));
    const v = measuredValue(f, g?.atoms ?? [f.atom], g?.s.groupName ?? f.rows[0].cls);
    sites.push(v);
    if (f.solvent === 'water') {
      const i = leftOut.findIndex((l) => l.kind === f.kind && l.alike.includes(f.atom));
      if (i >= 0) leftOut.splice(i, 1);
    }
  }
  const rank = (x: PkaSiteValue) => (x.solvent === 'water' ? 0 : 2) + (x.kind === 'acid' ? 0 : 1);
  sites.sort((a, b) => rank(a) - rank(b) || (a.kind === 'acid' ? a.value - b.value : b.value - a.value) || a.atom - b.atom);
  const answer: PkaAnswer = { sites, leftOut };
  if (all.unsupportedAtoms?.length) answer.note = 'Part of this structure has an element the pKa model has not learned, so it has no values.';
  return answer;
}
