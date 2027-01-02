// Every acidic or basic site of a structure in order, with why each comes where it does: against the
// next site of the same molecule, and against the closest simple compound whose pKa was measured.
// The sites and their values are given (src/chem/pka-answer.ts); the reasons come from
// src/chem/pka-why.ts, and are left out where they don't bear the values out.

import { neutralParent } from './pka';
import { WHY_HBOND, WHY_WEAK } from './pka/pka-model';
import type { PkaAnswer, PkaCompound, PkaLeftOut, PkaSiteValue } from './pka-answer';
import KEY from '../kb/pka-key.json';
import { groupName } from './pka-groups';
import { alkylOnly, explainPka, explainSites, geometryMatters, simplestLike, siteKind, type Explanation, type Factor } from './pka-why';

/** A simple compound with a measured value, its site the SMILES's first atom. */
interface Known { name: string; smiles: string; pka: number; paper: string; /** In water it is too weak an acid to have a value, so the one here is for DMSO. */ beyond?: boolean }

const BROWN = 'Brown, McDaniel and Häfliger, in Braude and Nachod, Determination of Organic Structures by Physical Methods, Academic Press, 1955';
const HALL = 'Hall, J. Am. Chem. Soc. 1957, 79, 5441';
const k = (name: string, smiles: string, pka: number, paper: string): Known => ({ name, smiles, pka, paper });
const ETHANOL = k('ethanol', 'OCC', 15.9, 'Ballinger and Long, J. Am. Chem. Soc. 1960, 82, 795');
const PHENOL = k('phenol', 'Oc1ccccc1', 9.94, BROWN);
const ACETIC = k('acetic acid', 'OC(C)=O', 4.76, 'Dippy, Hughes and Rozanski, J. Chem. Soc. 1959, 2492');
const BENZOIC = k('benzoic acid', 'OC(=O)c1ccccc1', 4.21, BROWN);
const AMMONIA = k('ammonia', 'N', 9.21, HALL);
const DIMETHYLAMINE = k('dimethylamine', 'N(C)C', 10.64, HALL);
const PIPERIDINE = k('piperidine', 'N1CCCCC1', 11.22, HALL);
const PYRIDINE = k('pyridine', 'n1ccccc1', 5.14, BROWN);
const CYCLOHEXYLAMINE = k('cyclohexylamine', 'NC1CCCCC1', 10.64, HALL);
const GUANIDINE = k('guanidine', 'N=C(N)N', 13.71, 'Albert, Goldacre and Phillips, J. Chem. Soc. 1948, 2240');
// A carbon acid or an amide is compared with the C–H or N–H that has nothing to stabilize its
// conjugate base. Their values are extrapolated.
const METHANE: Known = { ...k('methane', 'C', 56, 'Bordwell, Acc. Chem. Res. 1988, 21, 456'), beyond: true };
const AMMONIA_NH: Known = { ...k('ammonia', 'N', 41, 'Bordwell et al., J. Org. Chem. 1981, 46, 632'), beyond: true };

/**
 * The compounds to compare a site with, by its kind (siteKind), the closest first. Each after the
 * first is for when the structure is itself the one before: phenol is compared with ethanol.
 */
const KNOWN: Record<string, readonly Known[]> = {
  COOH: [ACETIC, ETHANOL],
  'aromatic acid': [BENZOIC, ACETIC],
  phenol: [PHENOL, ETHANOL],
  alcohol: [ETHANOL],
  thiol: [k('ethanethiol', 'SCC', 10.5, 'Danehy and Noel, J. Am. Chem. Soc. 1960, 82, 2511'), ETHANOL],
  thiophenol: [k('thiophenol', 'Sc1ccccc1', 6.52, 'Kreevoy et al., J. Am. Chem. Soc. 1960, 82, 4899'), PHENOL],
  'nitro C–H': [k('nitromethane', 'C[N+](=O)[O-]', 10.29, 'Bell, The Proton in Chemistry, Cornell University Press, 1959'), METHANE],
  'dicarbonyl C–H': [k('acetylacetone', 'C(C(C)=O)C(C)=O', 8.95, 'Pearson and Dillon, J. Am. Chem. Soc. 1953, 75, 2439'), k('acetone', 'CC(C)=O', 19.16, 'Chiang, Kresge, Tang and Wirz, J. Am. Chem. Soc. 1984, 106, 460')],
  'C–H': [METHANE],
  'N–H': [AMMONIA_NH],
  'primary amine': [k('ethylamine', 'NCC', 10.63, HALL), AMMONIA],
  'secondary amine': [DIMETHYLAMINE, AMMONIA],
  'cyclic amine': [PIPERIDINE, DIMETHYLAMINE],
  'tertiary amine': [k('trimethylamine', 'N(C)(C)C', 9.76, HALL), DIMETHYLAMINE],
  aniline: [k('aniline', 'Nc1ccccc1', 4.58, BROWN), CYCLOHEXYLAMINE],
  pyridine: [PYRIDINE, PIPERIDINE],
  azole: [k('imidazole', 'n1c[nH]cc1', 6.95, 'Bruice and Schmir, J. Am. Chem. Soc. 1958, 80, 148'), PYRIDINE],
  guanidine: [GUANIDINE, CYCLOHEXYLAMINE],
  amidine: [GUANIDINE],
};

export interface PkaWhy {
  /** Against the next site of the same kind in this molecule. */
  next?: Explanation;
  /** Against the closest simple compound measured. `pka` is null where it is too weak an acid to have a value in the site's solvent. */
  known?: Explanation & { name: string; pka: number | null; approx?: boolean; paper: string };
  /** Said instead of reasons. */
  note?: string;
  /** What the value leaves out. */
  caveat?: string;
  /** Which line of its list `next` is, from 1. */
  nextAt?: number;
  /** Of the atoms alike, those drawn without their H⁺ beside one that has it: HSO₄⁻'s O⁻. */
  ionized?: number[];
  /** A base drawn with its H⁺ on: its steps are told as losing them, in that order. */
  cation?: true;
  /** A base drawn as an anion: what its conjugate acid is called. */
  anion?: string;
  /** Its form without the H⁺ isn't shown: the drawn structure would lose another first. */
  noPreview?: boolean;
}
export type ExplainedSite = PkaSiteValue & PkaWhy;
/** One without a value: still compared with the C–H or N–H that has nothing to stabilize its conjugate base. */
export type ExplainedOut = PkaLeftOut & PkaWhy;
/** A line of the list. */
export type ListedSite = ExplainedSite | ExplainedOut;

/** The sites as listed: acids by rising value, then bases by falling value, and of each those in water before those in DMSO, which have an order of their own. A site with both is listed once, in water. */
export function listedSites(answer: PkaAnswer): PkaSiteValue[] {
  const solv = (s: PkaSiteValue) => (s.solvent === 'water' ? 0 : 1);
  const valued = answer.sites.filter((s) => Number.isFinite(s.value)), water = valued.filter((s) => s.solvent === 'water').map((s) => ({ ...s }));
  const alone = valued.filter((s) => {
    if (s.solvent === 'water') return false;
    const same = water.find((w) => w.kind === s.kind && w.alike.some((a) => s.alike.includes(a)));
    if (same && s.from.how === 'measured') same.dmso = { value: s.value, paper: s.from.paper, approx: s.from.approx };
    return !same;
  });
  const of = (kind: 'acid' | 'base', sign: number) => [...water, ...alone].filter((s) => s.kind === kind).sort((p, q) => solv(p) - solv(q) || sign * (p.value - q.value));
  return [...of('acid', 1), ...of('base', -1)];
}

/** The simplest compound of a weak acid's kind, with its value: in water where that was measured. */
function simplestOf(json: string, atom: number): { value: number; says: string } | null {
  const name = simplestLike(json, atom), row = name && KEY.rows.find((r) => r[1] === name);
  if (!row) return null;
  const water = !!row[3], value = String(water ? row[3] : row[5]), papers = (water ? row[4] : row[6]) as number[];
  return { value: Number(value.replace('~', '')), says: `The simplest compound of this kind, ${name.replace(/ \(.*/, '').toLowerCase()}, is ${value.replace('~', 'about ')} in ${water ? 'water' : 'DMSO'}.\n${papers.map((p) => KEY.papers[p]).join('; ')}` };
}

/**
 * What the model's nearest measured compound adds: said only when it is the site's parent, its whole
 * structure found in the drawn one with the same group at the same place (guanidine in
 * methylguanidine). One merely similar would mislead: a malonate's 13 beside a plain ester.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function parentOf(RDKit: any, json: string, o: PkaLeftOut): string | null {
  const n = o.nearest;
  if (!n || o.why === WHY_HBOND) return null;
  const like = read(RDKit, n.smiles);
  if (!like || groupName(like.json, n.atom, o.kind, '', []) !== groupName(json, o.atom, o.kind, '', [])) return null;
  const whole = RDKit.get_mol(json), part = RDKit.get_mol(n.smiles);
  try {
    const found: { atoms?: number[] }[] | { atoms?: number[] } = JSON.parse(whole.get_substruct_matches(part));
    // (only alkyl groups added to it: an acyl group on a guanidine changes the value by several units)
    const plain = (m: number[]) => m.every((x) => alkylOnly(json, x, m));
    if (!Array.isArray(found) || !found.some(({ atoms: m = [] }) => o.alike.includes(m[n.atom] ?? -1) && plain(m))) return null;
    return `The closest compound measured, ${n.name.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}, is ${n.value} in water.\n${n.paper}`;
  } finally { whole?.delete(); part?.delete(); }
}

/** The sites without a value, those of one group left out for one reason on one line, acids first; with what is known of the like. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function listedLeftOut(RDKit: any, json: string, out: readonly PkaLeftOut[]): ExplainedOut[] {
  // (nobody asks for the pKa of these, and nearly every structure has one)
  const idle = new Set(['C–H', 'aromatic C–H', 'acid α C–H']);
  const lines: ExplainedOut[] = [], big = JSON.parse(json).molecules[0].atoms.length > MOST_ATOMS, own = big ? json : neutralJson(json);
  for (const o of out.filter((x) => !(idle.has(x.group) && x.why === WHY_WEAK)).sort((p, q) => Number(p.kind === 'base') - Number(q.kind === 'base'))) {
    const like = o.kind === 'acid' && !big ? simplestOf(own, o.atom) : null, says = like?.says ?? (big || own !== json ? null : parentOf(RDKit, own, o)), why = says ? `${o.why}\n${says}` : o.why;
    const same = lines.find((x) => x.kind === o.kind && x.group === o.group && x.why === why);
    if (same) { same.alike = [...new Set([...same.alike, ...o.alike])]; continue; }
    const line: ExplainedOut = { ...o, why, ...(laterThanDrawn(json, o) ? { noPreview: true } : {}) };
    lines.push(line);
    if (!like || lines.length > MOST_SITES || !/^[CN]–H$/.test(siteKind(own, o.atom, o.kind))) continue;
    // (the direction is sure without a value of its own: methane and ammonia are weaker acids than any of these)
    try { line.known = knownOf(RDKit, own, '', o.atom, 'acid', like.value, 'water'); } catch { /* without its reasons */ }
  }
  return lines;
}

/** Which separate piece of the drawing each atom is in, and the sites without a counterion's own (the HCl of a hydrochloride). */
function piecesOf(json: string): number[] {
  const m = JSON.parse(json).molecules[0], n = m.atoms.length, in_ = new Array<number>(n).fill(-1), nb: number[][] = Array.from({ length: n }, () => []);
  for (const { atoms: [a, b] } of m.bonds ?? []) { nb[a].push(b); nb[b].push(a); }
  for (let a = 0; a < n; a++) {
    if (in_[a] >= 0) continue;
    in_[a] = a;
    for (const todo = [a]; todo.length;) for (const b of nb[todo.pop()!]) if (in_[b] < 0) { in_[b] = a; todo.push(b); }
  }
  return in_;
}
export function withoutCounterions(json: string, answer: PkaAnswer): PkaAnswer {
  const p = piecesOf(json);
  if (p.every((x) => x === p[0])) return answer;
  const j = JSON.parse(json), z = (a: number) => j.molecules[0].atoms[a].z ?? j.defaults?.atom?.z ?? 6, size = (a: number) => p.filter((x) => x === p[a]).length;
  // (with an organic piece beside it: HCl drawn with water is its own compound)
  const organic = (a: number) => p.some((x, b) => x !== p[a] && z(b) === 6), stays = (s: { atom: number }) => !([9, 17, 35, 53].includes(z(s.atom)) && size(s.atom) === 1 && organic(s.atom));
  return { ...answer, sites: answer.sites.filter(stays), leftOut: answer.leftOut.filter(stays) };
}

/** The atoms bonded to one, in RDKit's JSON. */
const bondedTo = (m: { bonds: { atoms: [number, number] }[] }, a: number): number[] => m.bonds.flatMap((b) => (b.atoms[0] === a ? [b.atoms[1]] : b.atoms[1] === a ? [b.atoms[0]] : []));

/** The molecule with its drawn ions made neutral, as the values are of it: an amino acid is explained alike however it is drawn. */
export function neutralJson(json: string): string {
  const j = JSON.parse(json), m = j.molecules[0], d = j.defaults?.atom ?? {};
  if (!m.atoms.some((a: { chg?: number }) => a.chg)) return json;
  const of = (key: 'z' | 'impHs' | 'chg', none: number): number[] => m.atoms.map((a: Record<string, number | undefined>) => a[key] ?? d[key] ?? none);
  const z = of('z', 6), hs = of('impHs', 0), chg = of('chg', 0);
  neutralParent(z, hs, chg, (a) => bondedTo(m, a));
  m.atoms.forEach((a: Record<string, number>, i: number) => { a.impHs = hs[i]; a.chg = chg[i]; });
  return JSON.stringify(j);
}

/** The neutral compound with the H⁺ still on these atoms, as they are drawn. */
function withProtons(json: string, drawn: string, atoms: readonly number[]): string {
  if (!atoms.length) return json;
  const j = JSON.parse(json), d = JSON.parse(drawn), none = d.defaults?.atom ?? {};
  for (const a of atoms) { const from = d.molecules[0].atoms[a]; Object.assign(j.molecules[0].atoms[a], { chg: from.chg ?? none.chg ?? 0, impHs: from.impHs ?? none.impHs ?? 0 }); }
  return JSON.stringify(j);
}

/**
 * The answer for the structure as drawn. An H⁺ on a drawn cation is a base's: anilinium's pKa is
 * aniline's pKaH, listed with the bases. Of atoms that are alike, the one that still has its H is
 * the site.
 */
export function withDrawnIons(json: string, answer: PkaAnswer): PkaAnswer {
  const j = JSON.parse(json), d = j.defaults?.atom ?? {}, atoms: { chg?: number; impHs?: number }[] = j.molecules[0].atoms;
  const chg = (a: number) => atoms[a]?.chg ?? d.chg ?? 0;
  if (!atoms.some((a) => a.chg)) return answer;
  const bonded = (a: number) => bondedTo(j.molecules[0], a), isH = (x: number) => (j.molecules[0].atoms[x].z ?? d.z ?? 6) === 1;
  const hs = (a: number) => (atoms[a]?.impHs ?? d.impHs ?? 0) + bonded(a).filter(isH).length;
  const of = <T extends { kind: 'acid' | 'base'; atom: number; alike: number[] }>(s: T): T & { ionized?: number[]; cation?: true } => {
    if (s.kind !== 'acid') return s;
    if (chg(s.atom) > 0 && hs(s.atom)) return { ...s, kind: 'base', cation: true };
    // (a source that names the acid's O⁻ means the oxygen beside it that still has its H⁺)
    const atom = s.alike.find((a) => hs(a)) ?? (chg(s.atom) < 0 ? acidOxygens(j.molecules[0], s.atom).find((a) => j.molecules[0].atoms[a].z === 8 && hs(a) && !chg(a)) : undefined);
    // (an O⁻ with no H⁺ left in its acid is a base: the number is its conjugate acid's, as with the cations above)
    if (atom === undefined) return chg(s.atom) < 0 && !bonded(s.atom).some((x) => chg(x) > 0) ? { ...s, kind: 'base' } : s;
    // (the same acid's other oxygens that have lost theirs, whether or not the source counts them as alike)
    const ionized = [...new Set([...s.alike, ...acidOxygens(j.molecules[0], atom)])].filter((a) => a !== atom && chg(a) < 0);
    return ionized.length ? { ...s, atom, alike: [...new Set([atom, ...s.alike])].filter((a) => chg(a) >= 0).sort((a, b) => a - b), ionized } : s;
  };
  const sites = answer.sites.map(of);
  return { ...answer, sites, leftOut: answer.leftOut.map(of).filter((o) => !sites.some((s) => s.kind === o.kind && s.alike.includes(o.atom))) };
}

/** The atoms on the atom that bears an acid's OH, its oxygens among them: of a hydrogen sulfate, all four. None on a charged atom, whose O⁻ (a nitric acid's) has lost no H⁺. */
const acidOxygens = (m: { atoms: { z?: number; chg?: number }[]; bonds: { atoms: [number, number] }[] }, atom: number): number[] => m.atoms[atom].z !== 8 ? [] : bondedTo(m, atom).filter((c) => !m.atoms[c].chg).flatMap((c) => bondedTo(m, c));

/** What the ion left after an acid's first H⁺ is called, and after each later one: its pKa is not the acid's own. */
const ION_NAMES: Record<string, string[]> = {
  'sulfuric acid': ['hydrogen sulfate ion', 'sulfate ion'], 'sulfurous acid': ['hydrogen sulfite ion', 'sulfite ion'], 'carbonic acid': ['hydrogen carbonate ion', 'carbonate ion'],
  'phosphoric acid': ['dihydrogen phosphate ion', 'hydrogen phosphate ion', 'phosphate ion'],
};
/** What the conjugate base of a group is called. */
const ANIONS: Record<string, string> = { 'carboxylic acid': 'carboxylate', 'phenol OH': 'phenoxide', 'alcohol OH': 'alkoxide', 'thiol SH': 'thiolate', 'thiophenol SH': 'thiophenolate' };
/** The answer with the sites of a drawn anion named as the ion's: 1.99 is the hydrogen sulfate ion's, and sulfuric acid's is about −3. */
export function withIonNames(json: string, answer: PkaAnswer): PkaAnswer {
  const j = JSON.parse(json), m = j.molecules[0], chg = (a: number) => m.atoms[a].chg ?? 0;
  if (!m.atoms.some((a: { chg?: number }) => (a.chg ?? 0) < 0)) return answer;
  const own = neutralJson(json);
  const named = <T extends { atom: number; kind: 'acid' | 'base'; group: string; ionized?: number[] }>(s: T): T & { anion?: string } => {
    // (an N-oxide's O⁻ is half of a charge-separated bond: it has lost no H⁺)
    if (s.kind === 'base' && chg(s.atom) < 0 && bondedTo(m, s.atom).some((x) => chg(x) > 0)) return { ...s, group: bondedTo(m, s.atom).some((x) => m.atoms[x].z === 7) ? 'N-oxide O' : 'oxygen' };
    const anion = s.kind === 'base' && chg(s.atom) < 0;
    if (!anion && !s.ionized) return s;
    const acid = anion ? groupName(own, s.atom, 'acid', '', []) : s.group;
    const near = acidOxygens(m, s.atom), lost = near.filter((a) => chg(a) < 0);
    // (an ester's or a phosphonic acid's has no such name of its own)
    const whole = near.every((a) => bondedTo(m, a).every((x) => (m.atoms[x].z ?? j.defaults?.atom?.z ?? 6) === 1 || bondedTo(m, s.atom).includes(x)));
    return { ...s, ...(anion ? { anion: acid } : {}), group: (whole && ION_NAMES[acid]?.[new Set(lost).size - 1]) || (anion && ANIONS[acid]) || `${acid} (anion)` };
  };
  return { ...answer, sites: answer.sites.map(named), leftOut: answer.leftOut.map(named) };
}

/** The sites without reasons where a value measured for the compound is nowhere near the one shown: they would explain a number that is likely wrong. */
export const unlessDisproved = (sites: ExplainedSite[], compound: readonly PkaCompound[]): ExplainedSite[] => sites.map((s) => {
  const rows = compound.filter((c) => !c.parent && c.solvent === s.solvent);
  if (s.from.how === 'measured' || !rows.length || rows.some((c) => c.values.some((v) => v > (s.range?.[0] ?? s.value - 1) - 0.5 && v < (s.range?.[1] ?? s.value + 1) + 0.5))) return s;
  const { known: _k, next: _n, nextAt: _a, ...rest } = s;
  return rest;
});

/** Whether an ammonium (or the like) drawn in the same piece loses its H⁺ before this site does: its conjugate base as drawn is never there. */
function laterThanDrawn(json: string, s: { kind: 'acid' | 'base'; atom: number }, value?: number): boolean {
  const j = JSON.parse(json), d = j.defaults?.atom ?? {}, atoms: { z?: number; chg?: number; impHs?: number }[] = j.molecules[0].atoms, piece = piecesOf(json);
  if (s.kind !== 'acid' || !atoms.some((a, i) => i !== s.atom && (a.z ?? d.z) === 7 && (a.chg ?? 0) > 0 && (a.impHs ?? d.impHs ?? 0) > 0 && piece[i] === piece[s.atom])) return false;
  return value === undefined ? ['N–H', 'C–H', 'alcohol'].includes(siteKind(json, s.atom, 'acid')) : value > LATE;
}
/** Above nearly every protonated nitrogen's own pKa. */
const LATE = 14;

/** More sites than this (a peptide, a polymer) are listed without reasons, and past this size none has one: nobody reads them, and the panel must keep up. */
const MOST_SITES = 12, MOST_ATOMS = 120;

const CIS_TRANS = 'The same for the cis and the trans isomer. Their real values can differ: only in the cis one are the two groups close enough for a hydrogen bond between them.';

const parsed = new Map<string, { json: string; key: string }>();
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function read(RDKit: any, smiles: string): { json: string; key: string } | null {
  const had = parsed.get(smiles);
  if (had) return had;
  const m = RDKit.get_mol(smiles);
  try {
    if (!m?.is_valid()) return null;
    const got = { json: m.get_json() as string, key: m.get_smiles() as string };
    parsed.set(smiles, got);
    return got;
  } finally { m?.delete?.(); }
}

/** An explanation that bears the values out, or nothing: one that finds no effect in the direction they go, or a larger one against it, would only mislead. */
function borneOut<T extends Explanation>(e: T): T | undefined {
  const sum = (l: readonly Factor[]) => l.reduce((n, f) => n + f.size, 0), one = !e.reasons.length && e.against.length > 0;
  if (e.verdict === 'same') return e;
  // (too small a difference to name a cause for: both sides are only listed)
  if (e.verdict === 'close') return one ? undefined : e;
  // (between two elements the sizes are rough: an acid's two oxygens against a thiol's sulfur)
  const rough = [...e.reasons, ...e.against].some((f) => f.cls === 'atom');
  return e.verdict === 'unexplained' || (!rough && sum(e.against) > sum(e.reasons)) ? undefined : e;
}

/** A site against the closest simple compound measured, other than the structure itself (`smiles`). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function knownOf(RDKit: any, json: string, smiles: string, atom: number, kind: 'acid' | 'base', value: number, solvent: 'water' | 'DMSO'): PkaWhy['known'] {
  for (const c of KNOWN[siteKind(json, atom, kind)] ?? []) {
    // (a compound measured in water says nothing of a value in DMSO)
    if (solvent === 'DMSO' && !c.beyond) continue;
    const ref = read(RDKit, c.smiles);
    // (nor is it compared with itself, beside a counterion or a solvent either)
    if (!ref || smiles.split('.').includes(ref.key)) continue;
    const e = borneOut(explainPka({ name: c.name, json: ref.json, atom: 0, pka: c.pka, rough: c.beyond }, { name: 'this compound', json, atom, pka: value }, kind));
    return e && { ...e, name: c.name, pka: c.beyond && solvent === 'water' ? null : c.pka, ...(c.beyond ? { approx: true } : {}), paper: c.paper };
  }
  return undefined;
}

/** The sites with their reasons; as given, without any, for a structure too big or that can't be read. `smilesOf` gives the structure's own canonical SMILES. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function explainAllSites(RDKit: any, drawn: string, smilesOf: () => string, sites: readonly PkaSiteValue[]): ExplainedSite[] {
  if (!sites.length || JSON.parse(drawn).molecules[0].atoms.length > MOST_ATOMS) return [...sites];
  // (its SMILES only now: writing one for a very long chain stops the engine, engine-guard.ts)
  const json = neutralJson(drawn);
  let smiles = '';
  if (json === drawn) smiles = smilesOf();
  else { const m = RDKit.get_mol(json); if (m) { smiles = m.get_smiles(); m.delete(); } }
  const pieces = piecesOf(json), d = JSON.parse(drawn).molecules[0];
  // (the reasons are found on the neutral compound, where a carboxylate drawn elsewhere in it would be told as a COOH group)
  const otherAnion = (a: number) => d.atoms.some((x: { chg?: number }, i: number) => i !== a && (x.chg ?? 0) < 0 && pieces[i] === pieces[a] && !bondedTo(d, i).some((y) => (d.atoms[y].chg ?? 0) > 0));
  // (the other ammoniums as drawn that keep their H⁺ until after a measured step: of ethylenediamine's two, 7.52 is beside an NH₃⁺ and 9.98 beside an NH₂)
  const stillOn = (s: PkaSiteValue): number[] => s.kind !== 'base' || s.from.how !== 'measured' || !s.from.basis ? [] : [
    ...((s as ExplainedSite).cation && s.from.later?.length ? s.alike : []),
    ...sites.filter((x) => (x as ExplainedSite).cation && x.value > s.value && pieces[x.atom] === pieces[s.atom]).flatMap((x) => x.alike),
  ].filter((a) => a !== s.atom);
  return sites.map((s0): ExplainedSite => {
    const s: ExplainedSite = s0;
    // (the value is its conjugate acid's. The reasons compare neutral bases, so an anion gets none)
    if (s.kind === 'acid' && otherAnion(s.atom)) return { ...s, ...(laterThanDrawn(drawn, s, s.value) ? { noPreview: true } : {}) };
    if (s.anion) return { ...s, caveat: `This is the pKa of the conjugate acid (${/^\S+ acid$/.test(s.anion) ? 'the ' : ''}${s.anion}).` };
    const mates = sites.filter((x) => x.kind === s.kind && x.solvent === s.solvent && pieces[x.atom] === pieces[s.atom]), at = mates.indexOf(s0);
    if (at >= MOST_SITES) return s;
    try {
      const boron = (x: PkaSiteValue) => x.kind === 'acid' && siteKind(json, x.atom, 'acid') === 'boron';
      if (boron(s)) return { ...s, note: 'This acid takes OH⁻ from water at its boron instead of losing an H⁺, so its conjugate base is a borate with four bonds to boron.' };
      const line = (x: PkaSiteValue) => sites.filter((y) => y.kind === s.kind).indexOf(x) + 1;
      const out: ExplainedSite = { ...s, ...(laterThanDrawn(drawn, s, s.value) ? { noPreview: true } : {}) }, first = mates[0], after = mates[at + 1];
      // (one weaker than about 14 is not ionized in water at all, and a value in DMSO says nothing of water)
      if (s.kind === 'acid' && s.solvent === 'water' && s.from.how !== 'measured' && first.value < 14 && s.value - first.value > 0.5 && !boron(first)) out.caveat = `Assumes site ${line(first)} still has its H⁺. In water, site ${line(first)} has lost it before this one would, and a second negative charge is harder to make, so the real value is higher (less acidic).`;
      if (s.solvent === 'water' && s.from.how !== 'measured' && geometryMatters(json, s.atom)) out.caveat = [out.caveat, CIS_TRANS].filter(Boolean).join('\n');
      const ranked = (x: PkaSiteValue) => ({ atom: x.atom, pka: x.value, group: x.group });
      if (after && !boron(after) && !(after as ExplainedSite).anion) { out.next = borneOut(explainSites(json, ranked(after), ranked(s), s.kind)); if (out.next) out.nextAt = line(after); }
      // (an acid salt's value is for its second H⁺, which the neutral compound says nothing of)
      if (!s.ionized) out.known = knownOf(RDKit, withProtons(json, drawn, stillOn(s)), smiles, s.atom, s.kind, s.value, s.solvent);
      return out;
    } catch { return s; }
  });
}
