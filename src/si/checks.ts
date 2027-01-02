// The automatic checks of a compound page, as Chem SI Assistant makes them (core/checks.py):
// every result is a warning, never a block. A warning can be dismissed for a compound (with a
// reason); the dismissal keeps a fingerprint of the data the warning was about, worked out
// exactly as SI Assistant works it out (pyrepr.ts), so it comes back if that data changes, and
// a dismissal made in either program holds in the other.
//
// The checks: HRMS (ppm error against the nearest isotope peak, an adduct or typed formula that
// can't be used, an already-charged M, a typed M formula unlike the structure's); ¹³C signal
// count; ¹H integration; solvent and impurity peaks; large ¹H couplings; yield from mass, scale
// and MW; spectra present; NMR frequencies; heteroatom NMR; IDs; broken mentions and citations;
// the general procedure chosen (gone, a placeholder without a value, {scale} unlike the field,
// a Purification sentence it doesn't print).

import * as chem from './chem';
import { type MolFacts, type MolInfo, ChemError } from './chem';
import { UNDECIDED_KEY } from './suggestions';
import { ADDUCT_TYPED_KEY, ROTATION_NM, rotationWavelength, defaultAdduct, eiIonization, fieldDef, hrmsAdduct, nucleusLabel, partText, reportNucleus, NUCLEI, SPECTRUM_TYPES } from './fields';
import { parseMarkup, mentionsIn, citationsIn } from './markup';
import * as nmr from './nmr';
import { noIntegralText } from '../chem/nmr/check';
import { NON_METALS } from '../text/charge-digits';
import { headingInText, nearHeading } from './nmr-heading';
import { fp, pyF, pyG, pyRepr, PyTuple, pySigned1 } from './pyrepr';
import { sha } from '../sha';
import { isFloat } from './pyjson';
import { type IdReport } from './compound-ids';
import { labelTwoD } from './spectrum-2d';
import { type SiCompound, type SiProject, fieldKeys, fieldsOf, valuesOf } from './project';
import { normCdf, normPdf } from '../sheet/stats';
import { differsMessage, FOUND_FROM_KEY, foundIsFromReport, foundIsPicked, formatMz, hasFourDecimals, isCalculatedMz, r6, type Match } from './ms-reports';
import { reportItems, isProtiatedReport, leadingIsotope } from './spectra';
import { plainDigits } from '../chem/nmr/peak-details';
import type { SiLabels } from './labels';

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const obj = (v: unknown): Json => (isObj(v) ? v : {});

export const ID_KEY = 'id';
export const GENERIC_STRUCTURE_KEY = 'structure:generic';
export const LARGE_J_HZ = 20;

export interface SiWarning {
  check: string;
  /** The field it is about ("id" for ID problems). */
  field: string;
  message: string;
  /** Which warning of the compound it is (a dismissal is kept under it). */
  key: string;
  /** Worked out when first read (a dismissal of this key, or dismissing it), from the data as it was checked. */
  readonly fingerprint: string;
  /** The fingerprint an earlier SI Assistant gave the same warning ('' if none). */
  readonly legacy: string;
}

/** A fingerprint: given, or worked out when first asked for. */
type Fp = string | (() => string);

/**
 * fp(...parts) for later: the text it hashes (Python's repr of the parts) is made now, from the
 * data as it is, and hashed only when the fingerprint is read — most warnings are never
 * dismissed, so most are never hashed (the hashing was a third of a check of every compound).
 * (Texts never change, so of texts alone the repr too is left until then.)
 */
function later(...parts: unknown[]): () => string {
  const repr = parts.every((p) => typeof p === 'string') ? null : pyRepr(new PyTuple(parts));
  let got: string | null = null;
  return () => (got ??= repr === null ? fp(...parts) : hashOf(repr));
}
const hashOf = (repr: string): string => [...sha('SHA-1', new TextEncoder().encode(repr))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 12);
/** fp of an ID's message, which is in the warning's key and so needed at once: kept for the next check, which nearly always has the same ones. */
const messageFps = new Map<string, string>();
function messageFp(message: string): string {
  let got = messageFps.get(message);
  if (got === undefined) {
    if (messageFps.size >= 5000) messageFps.clear();
    messageFps.set(message, got = fp(message));
  }
  return got;
}
/** sortedFp(...parts) for later (sets sorted now; '' when a set mixes text and None, as sortedFp). */
function sortedLater(...parts: unknown[]): Fp {
  const out: unknown[] = [];
  for (const p of parts) {
    if (!(p instanceof Set)) { out.push(p); continue; }
    const items = [...p];
    if (items.some((x) => typeof x !== 'string') && items.some((x) => typeof x === 'string')) return '';
    out.push(items.sort((a, b) => (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0)));
  }
  return later(...out);
}
const read = (f: Fp): string => (typeof f === 'string' ? f : f());

function w(check: string, field: string, message: string, key: string, fingerprint: Fp, legacy: Fp = ''): SiWarning {
  const x = { check, field, message, key } as SiWarning;
  let fpGot: string | null = null, legacyGot: string | null = null;
  Object.defineProperty(x, 'fingerprint', { get: () => (fpGot ??= read(fingerprint)), enumerable: true });
  Object.defineProperty(x, 'legacy', { get: () => (legacyGot ??= read(legacy)), enumerable: true });
  return x;
}

export const genericStructureMessage = (atoms: string[]): string =>
  `The structure has a generic atom (${atoms.join(', ')}), so no formula or masses can be calculated. Draw the actual group, or type the M formula in the HRMS field (✎) if you need the calculated m/z.`;

// ---------------------------------------------------------------- HRMS

export interface HrmsResult {
  adduct: string;
  peaks: chem.Peak[];
  found: number | null;
  /** The calculated peak nearest the found value. */
  matched: chem.Peak | null;
  ppm: number | null;
  tolerance: number;
}
export const monoisotopic = (r: HrmsResult): chem.Peak => r.peaks.find((p) => p.mono) ?? r.peaks[0];
/** Whether a found mass is outside the tolerance: one whose error couldn't be calculated (not a number) is a problem too, never a check mark. */
export const outOfTolerance = (r: HrmsResult): boolean => r.ppm !== null && !(Math.abs(r.ppm) <= r.tolerance);
/** An HRMS error as a compound's card and the SI dashboard show it ("+1.2 ppm"); one that isn't a number says so in words. */
export const ppmText = (ppm: number): string => (Number.isFinite(ppm) ? `${ppm > -0.05 ? '+' : '−'}${Math.abs(ppm).toFixed(1)} ppm` : 'error not calculated');

/** A number typed in a box ("145,0625", "−3" and "–25.3" with an en dash too); null when it isn't one ("120–122", a range). */
export function parseNumber(text: unknown): number | null {
  const t = partText(text).trim().replace(/,/g, '.').replace(/−/g, '-').replace(/^[‐-–\uFE63\uFF0D]/, '-');
  if (!t || !/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t.replace(/_/g, ''))) {
    return /^[+-]?(inf(inity)?|nan)$/i.test(t) ? null : null;
  }
  const n = Number(t.replace(/_/g, ''));
  return Number.isFinite(n) ? n : null;
}

/** The calculated isotope peaks, and the ppm error against the nearest one. Throws ChemError for an adduct that can't be used. */
export function hrmsCalc(info: MolInfo, adduct: string, foundText: string, tolerance: number): HrmsResult {
  adduct = adduct || '[M+H]+';
  const peaks = chem.isotopePattern(info, adduct, 1, 12);
  if (!peaks.some((p) => p.mono)) peaks.push(chem.monoisotopicPeak(info, adduct));
  const r: HrmsResult = { adduct, peaks, found: null, matched: null, ppm: null, tolerance };
  const found = parseNumber(foundText);
  if (found !== null && found > 0) {
    r.found = found;
    r.matched = chem.nearestPeak(peaks, found);
    r.ppm = chem.ppmError(found, r.matched.mz);
    if (outOfTolerance(r)) {
      r.matched = monoisotopic(r);
      r.ppm = chem.ppmError(found, r.matched.mz);
    }
  }
  return r;
}

export interface HrmsSpecies {
  info: MolInfo;
  /** The M formula was typed. */
  manual: boolean;
  /** A salt's pieces: [key, label, info]. */
  choices: [string, string, MolInfo][] | null;
  /** The piece chosen ('' = automatic). */
  key: string;
  /** The piece Automatic stands for. */
  automatic: [string, string, MolInfo] | null;
}

/** The structure's formula can't be worked out (MolFacts.error): said in the HRMS field, never a warning of its own (SI Assistant has none). */
export class StructureError extends ChemError {}

/**
 * How the HRMS field names a salt's piece chosen as M: "frag:" and its SMILES (as SI Assistant
 * stores it), or, for a piece of a structure too large for the engine to write SMILES for, its
 * place among the pieces ("frag:#1"), so each piece can still be chosen.
 */
const pieceKey = (p: { smiles: string; drawn?: number }, k: number): string => (p.smiles ? `frag:${p.smiles}` : `frag:#${p.drawn ?? k}`);

/** M for the HRMS field: the typed formula, else the chosen piece of a salt, else the whole structure; null without a structure. Throws StructureError when the structure's formula can't be worked out. */
export function hrmsSpecies(facts: MolFacts | null, value: Json): HrmsSpecies | null {
  const formula = partText(value.formula).trim();
  if (formula) {
    const [counts, charge] = chem.parseMFormulaAndCharge(formula);
    return { info: chem.infoFromCounts(counts, charge), manual: true, choices: null, key: '', automatic: null };
  }
  if (!facts?.info) {
    if (facts?.error && !facts.generic.length) throw new StructureError(facts.error);
    return null;
  }
  if (facts.pieces.length <= 1) return { info: facts.info, manual: false, choices: null, key: '', automatic: null };
  const choices: [string, string, MolInfo][] = [['whole', `Whole structure (${chem.speciesLabel(facts.info)})`, facts.info]];
  facts.pieces.forEach((p, k) => choices.push([pieceKey(p, k), chem.speciesLabel(p.info), p.info]));
  let automatic = choices[1 + chem.mainSpecies(facts.pieces)];
  // [M−Br]+ and the like for a salt drawn with its counter-ion: M is the whole salt as drawn, which
  // loses that drawn piece (never an atom of the compound itself: the aryl Br of a
  // 4-bromobenzylpyridinium bromide stays)
  if (drawnCounterIonLoss(facts, hrmsAdduct(value))) {
    // (a neutral piece drawn beside the salt that is neither the compound nor the counter-ion taken
    // away, such as the water of a hydrate, is left out of M: the ion seen has none)
    const extra = saltExtras(facts, hrmsAdduct(value));
    if (!extra.size) automatic = choices[0];
    else {
      const counts: chem.Counts = new Map(facts.info.counts);
      for (const [k, n] of extra) { const left = (counts.get(k) ?? 0) - n; if (left) counts.set(k, left); else counts.delete(k); }
      const info = chem.infoFromCounts(counts, facts.info.charge);
      automatic = ['', `The salt without ${chem.hillFormula(extra)} (${chem.speciesLabel(info)})`, info];
    }
  }
  let key = String(value.species ?? '');
  let chosen = choices.find((c) => c[0] === key);
  if (!chosen) { key = ''; chosen = automatic; }
  return { info: chosen[2], manual: false, choices, key, automatic };
}

// ---- salts that lose a counter-ion drawn with them ([M−Br]+, [M−OTf]+, [M−2Br]2+…)

const ALKALI = new Set(['Li', 'Na', 'K', 'Rb', 'Cs']);

/** What an adduct only takes away ({Br: 1} for [M−Br]+, and for [M−Br−Boc+H]+, whose compound has lost a group too); null when it adds anything else than the metal that gives it its charge, takes nothing away or can't be read. */
function adductLosses(adduct: string): chem.Counts | null {
  return adductLoss(adduct)?.loss ?? null;
}
/** An alkali metal taken on, [M−HCl+Na]+, is counted off: what goes is the same as in [M−HCl+H]+, and `charge` is that without the metal. */
function adductLoss(adduct: string): { loss: chem.Counts; charge: number; multimer: number } | null {
  let a: chem.Adduct;
  try { a = chem.parseAdduct(adduct.trim() || '[M+H]+'); } catch (e) { if (e instanceof ChemError) return null; throw e; }
  const out: chem.Counts = new Map();
  let metals = 0;
  for (const [k, d] of a.delta) {
    const n = d + (a.swapped.get(k) ?? 0);
    if (n > 0 && ALKALI.has(k)) metals += n;
    else if (n > 0) return null;
    else if (n < 0) out.set(k, -n);
  }
  // (hydrogens alone, [M−H+2Na]+, are the compound's own)
  if (metals && ![...out.keys()].some((k) => k !== 'H')) return null;
  return out.size ? { loss: out, charge: a.charge - metals, multimer: a.multimer } : null;
}

const timesCounts = (c: chem.Counts, n: number): chem.Counts => new Map([...c].map(([k, v]) => [k, v * n]));

/** Every piece but the compound itself (the automatic M) added up, each as many times as drawn. */
function counterIonTotal(pieces: chem.Piece[]): chem.Counts {
  const main = chem.mainSpecies(pieces);
  const total: chem.Counts = new Map();
  pieces.forEach((p, i) => { if (i !== main) for (const [k, v] of p.info.counts) total.set(k, (total.get(k) ?? 0) + v * (p.copies ?? 1)); });
  return total;
}

/** M's own ion, to choose instead of an adduct that takes a counter-ion away: [M]⁺, [M]⁻ or [M]²⁺, by M's charge (the adduct's, where M has none). */
const ownIon = (info: MolInfo, adduct: string): string => {
  const charge = info.charge || (adductLoss(adduct)?.charge ?? 1);
  return chem.adductDisplay(`[M]${Math.abs(charge) > 1 ? Math.abs(charge) : ''}${charge < 0 ? '-' : '+'}`);
};

/** Acetate and formate too, which a compound's own ester loses as often: they are no sign that a counter-ion is missing. */
const isAnion = (counts: chem.Counts): boolean => (namedIon(counts)?.[1] ?? 0) < 0 || ['C2H3O2', 'CHO2'].includes(chem.hillFormula(counts));

/** Whether `n` of a neutral piece are the anions taken away with a proton each: CF₃CO₂H for CF₃CO₂⁻. Only of a usual counter-ion: the water of a hydrate is none. */
const isAcidOf = (p: chem.Piece, n: number, loss: chem.Counts): boolean => [...loss.values()].every((v) => v % n === 0) && isAnion(new Map([...loss].map(([k, v]) => [k, v / n]))) && chem.sameFormula(timesCounts(p.info.counts, n), new Map(loss).set('H', (loss.get('H') ?? 0) + n));

/**
 * True when the adduct takes away whole pieces drawn in the structure: [M−Br]+ with a Br⁻ drawn
 * beside the cation, [M−2Br]2+ with two of them, or [M−BF4]+ with BF₄⁻ drawn in parts (BF₃ and F⁻,
 * all the pieces but the compound together). M is then the whole salt as drawn.
 */
export function drawnCounterIonLoss(facts: MolFacts | null, adduct: string): boolean {
  const got = adductLoss(adduct);
  if (!facts?.info || !got || facts.pieces.length < 2) return false;
  const { loss, charge, multimer } = got;
  // (the ion's charge must be what taking those pieces off leaves: [M−Br]+, [M−2Br]2+, never [M−Br]−;
  // a cluster [2M−Br]+ of a neutral salt is the same)
  const leaves = (removed: number): boolean => charge === multimer * (facts.info?.charge ?? 0) - removed;
  for (const p of facts.pieces) for (let n = 1; n <= (p.copies ?? 1); n++) if (chem.sameFormula(timesCounts(p.info.counts, n), loss) && leaves(n * p.info.charge)) return true;
  const main = chem.mainSpecies(facts.pieces);
  // (an acid drawn beside the free amine, with no charges: its anion is what goes, its proton stays)
  for (const [i, p] of facts.pieces.entries()) if (i !== main && !p.info.charge) for (let n = 1; n <= (p.copies ?? 1); n++) if (isAcidOf(p, n, loss) && leaves(-n)) return true;
  const othersCharge = facts.pieces.reduce((t, p, i) => (i === main ? t : t + p.info.charge * (p.copies ?? 1)), 0);
  return chem.sameFormula(counterIonTotal(facts.pieces), loss) && leaves(othersCharge);
}

/**
 * The neutral pieces that are neither the compound nor a counter-ion, nor taken away by the adduct
 * (the water of a hydrate drawn beside a salt), added up; empty when there are none, or the adduct
 * takes away every piece but the compound (a counter-ion drawn in parts).
 */
function saltExtras(facts: MolFacts, adduct: string): chem.Counts {
  const loss = adductLosses(adduct);
  const out: chem.Counts = new Map();
  if (!loss || chem.sameFormula(counterIonTotal(facts.pieces), loss)) return out;
  const main = chem.mainSpecies(facts.pieces);
  facts.pieces.forEach((p, i) => {
    if (i === main || p.info.charge || p.counterIon) return;
    if ([...Array(p.copies ?? 1)].some((_x, n) => chem.sameFormula(timesCounts(p.info.counts, n + 1), loss) || isAcidOf(p, n + 1, loss))) return;
    for (const [k, v] of p.info.counts) out.set(k, (out.get(k) ?? 0) + v * (p.copies ?? 1));
  });
  return out;
}

/** The usual counter-ions by formula (Hill order) → how an adduct names them, with their charge. */
const NAMED_IONS: [string, string, number][] = [
  ['F', 'F', -1], ['Cl', 'Cl', -1], ['Br', 'Br', -1], ['I', 'I', -1], ['BF4', 'BF4', -1], ['PF6', 'PF6', -1],
  ['SbF6', 'SbF6', -1], ['AsF6', 'AsF6', -1], ['ClO4', 'ClO4', -1], ['NO3', 'NO3', -1], ['CF3SO3', 'OTf', -1],
  ['C2F6NO4S2', 'NTf2', -1], ['CH3SO3', 'OMs', -1], ['C7H7SO3', 'OTs', -1], ['C2F3O2', 'CF3CO2', -1],
  ['C32H12BF24', 'BArF', -1], ['C24H20B', 'BPh4', -1],
  ['Li', 'Li', 1], ['Na', 'Na', 1], ['K', 'K', 1], ['Rb', 'Rb', 1], ['Cs', 'Cs', 1], ['NH4', 'NH4', 1],
];
let ionNames: Map<string, [string, number]> | null = null;
const namedIon = (counts: chem.Counts): [string, number] | undefined => {
  ionNames ??= new Map(NAMED_IONS.map(([f, name, z]) => [chem.hillFormula(chem.labeledFormula(f)), [name, z]]));
  return ionNames.get(chem.hillFormula(counts));
};

/**
 * The counter-anion ("Br⁻", "2Br⁻", "OTf⁻") an adduct such as [M−Br]+ takes away when the structure
 * has no such piece drawn; '' when it is drawn, or the adduct takes away no common counter-anion.
 */
export function counterIonMissing(facts: MolFacts | null, adduct: string): string {
  const loss = adductLosses(adduct);
  if (!facts?.info || !loss || drawnCounterIonLoss(facts, adduct)) return '';
  for (let n = 1; n <= 3; n++) {
    if ([...loss.values()].some((v) => v % n)) continue;
    const ion = namedIon(new Map([...loss].map(([k, v]) => [k, v / n])));
    if (ion && ion[1] < 0) return `${n > 1 ? n : ''}${ion[0]}⁻`;
  }
  return '';
}

/**
 * For a salt drawn with its counter-ion(s), the adduct that names them: [M−Br]+ for a pyridinium
 * bromide, [M−2Br]2+ for a dibromide, [M−BF4]+ for BF₄⁻ drawn as BF₃ and F⁻, [M−Na]− for a sodium
 * carboxylate. Null when the structure is not such a salt: one piece, charges that don't add up to
 * zero, or other pieces that aren't one common counter-ion.
 */
export function suggestedSaltAdduct(facts: MolFacts | null): string | null {
  if (!facts?.info || facts.info.charge || facts.pieces.length < 2) return null;
  const main = chem.mainSpecies(facts.pieces);
  // (two copies of the compound, as a dication's sulfate: which ion is seen is not clear)
  if ((facts.pieces[main].copies ?? 1) !== 1) return null;
  const others = facts.pieces.filter((_p, i) => i !== main);
  let name: string, n: number, z: number;
  if (others.length > 1) {
    // (a counter-ion drawn in parts, BF₄⁻ as BF₃ and F⁻: named by them all together)
    const ion = namedIon(counterIonTotal(facts.pieces));
    const charge = others.reduce((t, p) => t + p.info.charge * (p.copies ?? 1), 0);
    if (!ion || !charge || charge !== ion[1]) return null;
    [name, n, z] = [ion[0], 1, -charge];
  } else {
    const o = others[0];
    if (!o.info.charge || !o.counterIon) return null;
    n = o.copies ?? 1;
    name = o.name ?? namedIon(o.info.counts)?.[0] ?? chem.hillFormula(o.info.counts);
    z = -o.info.charge * n;
  }
  return `[M−${n > 1 ? n : ''}${name}]${Math.abs(z) > 1 ? Math.abs(z) : ''}${z > 0 ? '+' : '−'}`;
}

// ---- how the ion is printed (SI Assistant SPEC §13f.3)

/**
 * Project setting: how a salt's ion is labeled when M is its charged piece and the adduct is plain
 * [M]⁺/[M]⁻. "piece" prints the adduct as it is ([M]⁺, M = the cation); "whole" prints it for M =
 * the whole salt with the other pieces taken off ([M−Br]⁺). Chemweave's default, when the project
 * doesn't say, is "whole" (maintainer, 2026-11-23); SI Assistant's is "piece", so Chemweave writes the
 * choice into project.json whenever it is made.
 */
export const SALT_LABEL_KEY = 'hrms_salt_ion_label';
export type SaltLabel = 'piece' | 'whole';
/** Per compound, in the HRMS field: the label printed instead (empty: automatic). */
export const ION_LABEL_KEY = 'ion_label';

export const saltLabelStyle = (settings: Json | null | undefined): SaltLabel => (settings?.[SALT_LABEL_KEY] === 'piece' ? 'piece' : 'whole');

/**
 * The ion written for M = the whole salt: "[M-Br]+" for a pyridinium bromide whose cation is M with
 * the adduct [M]+, "[M-2Br]2+" for a dibromide, "[M-Na]-" for a sodium carboxylate. Null when this
 * doesn't apply: one piece, a typed M formula, the whole structure chosen as M, an adduct that adds
 * or removes atoms, a charge other than the piece's, two copies of M, or pieces whose charges don't
 * add up to a neutral salt (the adduct is printed as it is then). The m/z is the charged piece's
 * either way.
 */
export function saltIonLabel(facts: MolFacts | null, value: Json, adduct: string): string | null {
  if (!facts?.info || partText(value.formula).trim()) return null;
  let sp: HrmsSpecies | null;
  let a: chem.Adduct;
  try { sp = hrmsSpecies(facts, value); a = chem.parseAdduct(adduct || '[M+H]+'); } catch (e) { if (e instanceof ChemError) return null; throw e; }
  if (!sp?.choices || sp.manual) return null;
  const key = sp.key || sp.automatic?.[0] || '';
  if (!key.startsWith('frag:')) return null;
  if ([...a.delta.values()].some((n) => n !== 0) || a.multimer !== 1 || a.radical || !sp.info.charge || a.charge !== sp.info.charge) return null;
  const me = facts.pieces.find((x, k) => pieceKey(x, k) === key);
  if (!me || (me.copies ?? 1) !== 1) return null;   // (two copies of M: which one is the ion is not clear)
  const others = facts.pieces.filter((x) => x !== me).sort((x, y) => (x.drawn ?? 0) - (y.drawn ?? 0));
  if (!others.length || others.some((x) => !x.smiles)) return null;
  if (others.reduce((t, x) => t + (x.copies ?? 1) * x.info.charge, 0) !== -sp.info.charge) return null;   // (not a neutral salt as drawn)
  const terms = others.map((x) => { const n = x.copies ?? 1; return `-${n > 1 ? n : ''}${x.name ?? chem.hillFormula(x.info.counts)}`; });
  const z = Math.abs(a.charge);
  return `[M${terms.join('')}]${z > 1 ? z : ''}${a.charge > 0 ? '+' : '-'}`;
}

/** The ion label printed in the HRMS sentence: the compound's own typed label, else [M−X]⁺ for a salt when the project asks for it, else the adduct. */
export function printedIonLabel(settings: Json | null | undefined, facts: MolFacts | null, value: Json): string {
  const typed = partText(value[ION_LABEL_KEY]).trim();
  if (typed) return typed;
  const adduct = hrmsAdduct(value);
  if (!adduct) return '';
  return saltLabelStyle(settings) === 'whole' ? saltIonLabel(facts, value, adduct) ?? adduct : adduct;
}

/** For an ion already charged as drawn: [M]+, [M]2+, [M]-… */
export function suggestedAdduct(info: MolInfo): string | null {
  if (!info.charge) return null;
  const n = Math.abs(info.charge);
  return `[M]${n > 1 ? n : ''}${info.charge > 0 ? '+' : '-'}`;
}

/** A gentle warning when M is already an ion but the adduct adds atoms or charge. */
export function chargedAdductHint(info: MolInfo, adduct: string): string {
  if (!info.charge) return '';
  let a: chem.Adduct;
  try { a = chem.parseAdduct(adduct || '[M+H]+'); } catch { return ''; }
  if (!a.delta.size && a.charge === info.charge && a.multimer === 1) return '';
  return `M is already charged (${chem.speciesLabel(info)}); it is usually reported as ${chem.adductDisplay(suggestedAdduct(info)!)}.`;
}

/** The project's HRMS tolerance in ppm (5 unless it says otherwise). */
export function hrmsTolerance(settings: Json): number {
  const v = settings.hrms_tolerance_ppm;
  const n = v === undefined ? 5 : typeof v === 'number' ? v : typeof v === 'string' ? Number(v.trim() || 'x') : NaN;
  return Number.isFinite(n) && n > 0 ? n : 5;
}

/**
 * For an M formula that ends in a count and one sign with no space, "Fe2+": the count is read as atoms with a
 * charge of 1, and could be meant as the charge. How to write the charge; '' when there is no doubt: another form, an
 * ordinary organic ion ("C12H12N2+"), or a count the structure bears out. `facts`: the structure's.
 */
export function chargeCountHint(formula: string, facts: MolFacts | null): string {
  const t = formula.trim();
  const m = /([A-Z][a-z]?)([2-9])([+\-−–⁺⁻])$/.exec(t);
  // (an alkali metal has no charge but 1+: "Na2+" is two of them)
  if (!m || ['Li', 'Na', 'K', 'Rb', 'Cs'].includes(m[1])) return '';
  let asCount: [chem.Counts, number], asCharge: [chem.Counts, number];
  const sign = '+⁺'.includes(m[3]) ? '+' : '−', digit = m[2];
  const rewritten = `${t.slice(0, -2)} ${digit}${sign}`;
  try { asCount = chem.parseMFormulaAndCharge(t); asCharge = chem.parseMFormulaAndCharge(rewritten); } catch (e) { if (e instanceof ChemError) return ''; throw e; }
  const known = [...(facts?.info ? [facts.info] : []), ...(facts?.pieces ?? []).map((p) => p.info)];
  const drawn = (c: chem.Counts): boolean => known.some((k) => chem.sameFormula(k.counts, c));
  if (drawn(asCount[0])) return '';
  if (!drawn(asCharge[0]) && NON_METALS.has(m[1])) return '';
  return `Read as ${digit} ${m[1]} with a charge of 1${sign}. For one ${m[1]} with a charge of ${digit}${sign}, type “${rewritten}”.`;
}

/** How the problem of a typed cation M formula with a counter-ion loss begins (its own warning key). */
const TYPED_CATION = 'The typed M formula';

/** [result, problem] for a compound's HRMS field (problem '' when none). */
export function compoundHrms(project: SiProject, c: SiCompound, facts: MolFacts | null): [HrmsResult | null, string] {
  if (!fieldKeys(c).includes('hrms')) return [null, ''];
  const value = obj(valuesOf(c).hrms);
  let sp: HrmsSpecies | null;
  try { sp = hrmsSpecies(facts, value); } catch (e) { if (e instanceof StructureError) return [null, e.message]; if (e instanceof ChemError) return [null, `HRMS formula: ${e.message}`]; throw e; }
  if (!sp) return [null, ''];
  const adduct = hrmsAdduct(value);
  // (not decided yet: nothing is calculated)
  if (!adduct) return [null, ''];
  // (typed with its charge, or the drawn compound's own formula without one)
  const main = facts?.pieces.length ? facts.pieces[chem.mainSpecies(facts.pieces)] : null;
  if (sp.manual && (sp.info.charge || (main && chem.sameFormula(sp.info.counts, main.info.counts))) && drawnCounterIonLoss(facts, adduct)) {
    // (the typed M is the compound without its counter-ion, and the adduct takes that away again)
    let r: HrmsResult | null = null;
    try { r = hrmsCalc(sp.info, adduct, partText(value.found), hrmsTolerance(project.settings)); } catch (e) { if (!(e instanceof ChemError)) throw e; }
    return [r, `${TYPED_CATION} (${chem.speciesLabel(sp.info)}) is the compound without its counter-ion, but ${chem.adductDisplay(adduct)} takes the counter-ion away from M. Clear the M formula box (the structure's own counter-ion is then used), or choose ${ownIon(sp.info, adduct)}.`];
  }
  let r: HrmsResult;
  try { r = hrmsCalc(sp.info, adduct, partText(value.found), hrmsTolerance(project.settings)); } catch (e) { if (e instanceof ChemError) return [null, e.message]; throw e; }
  if (outOfTolerance(r)) return [r, Number.isFinite(r.ppm) ? `HRMS error ${pySigned1(r.ppm!)} ppm is outside the ±${pyG(r.tolerance)} ppm tolerance.` : 'The HRMS error could not be calculated from the found mass; check the found m/z.'];
  return [r, ''];
}

/** The compounds whose typed found m/z is the calculated one, when there are too many of them for chance. */
export type TypedHrms = ReadonlySet<string>;

/** The least error of a found m/z (standard deviation, ppm): the best instruments with a lock mass. A larger one makes chance matches rarer. */
const LEAST_PPM = 0.2;
/** How seldom chance may give as many matches before they are said. */
const CHANCE = 0.01;
/** A compound's typed found m/z against the calculated one, by what it was read from (a check runs at every change of any compound). `step`: how
 *  many steps of 0.0001 apart the two are (NaN: nothing to compare). `pair`: the two, as one compound entered twice has one measurement. */
interface TypedRead { facts: MolFacts | null; key: string; step: number; mz: number; pair: string }
const typedRead = new WeakMap<SiCompound, TypedRead>();

function readTyped(project: SiProject, c: SiCompound, value: Json, facts: MolFacts | null): TypedRead {
  const key = JSON.stringify([value, hrmsTolerance(project.settings)]), was = typedRead.get(c);
  if (was && was.facts === facts && was.key === key) return was;
  let r: HrmsResult | null = null;
  try { if (hasFourDecimals(value)) [r] = compoundHrms(project, c, facts); } catch { /* (said by the compound's own checks) */ }
  const mz = r?.matched?.mz ?? NaN, found = r?.found ?? NaN;
  const read = { facts, key, mz, step: Math.round((Number(formatMz(found)) - Number(formatMz(mz))) * 1e4), pair: `${formatMz(mz)} ${formatMz(found)}` };
  typedRead.set(c, read);
  return read;
}

/**
 * The compounds whose typed found m/z is the calculated one, when the project has more of them than measurements give by chance (null
 * otherwise). One alone says nothing: near m/z 300 a good value is equal to four decimals about one time in four. Copied values stand out as a
 * peak at a difference of exactly 0: real errors spread evenly around it, so of the values within 0.0001 of the calculated one, about as
 * many or more differ by 0.0001. So only those are counted, each with the chance of no difference that the best instrument gives at its
 * m/z, and the chance of as many matches or more has to be below 1%. Values farther off, good or wrong, change nothing.
 */
export function typedAsCalculated(project: SiProject, factsOf: (c: SiCompound) => MolFacts | null): TypedHrms | null {
  const ids = new Set<string>(), seen = new Set<string>(), odds: number[] = [];
  let same = 0;
  for (const c of project.compounds) {
    const value = obj(valuesOf(c).hrms);
    if (!partText(value.found).trim() || foundIsFromReport(value) || !fieldKeys(c).includes('hrms')) continue;
    const { step, mz, pair } = readTyped(project, c, value, factsOf(c));
    if (!(Math.abs(step) <= 1)) continue;
    if (!step) ids.add(c.id);
    if (seen.has(pair)) continue;
    seen.add(pair);
    odds.push(sameOdds(mz));
    if (!step) same++;
  }
  return same && chanceOf(same, odds) < CHANCE ? ids : null;
}

/** The chance that a found m/z is the calculated one to four decimals, of those that differ by 0.0001 at most, for the best instrument. */
function sameOdds(mz: number): number {
  // (both numbers are rounded, so a difference of k steps comes from an error of k steps, less often the farther from it, up to one step off)
  const sd = LEAST_PPM * 1e-6 * mz / 1e-4, g = (x: number): number => x * normCdf(x / sd) + sd * normPdf(x / sd);
  const at = (k: number): number => g(k + 1) - 2 * g(k) + g(k - 1);
  return at(0) / (at(0) + 2 * at(1));
}

/** The chance that at least `n` of the events with these odds happen. */
function chanceOf(n: number, odds: number[]): number {
  // (fewer[k]: the chance of exactly k so far, for k below n)
  const fewer = new Array<number>(n).fill(0);
  fewer[0] = 1;
  for (const p of odds) for (let k = n - 1; k >= 0; k--) fewer[k] = fewer[k] * (1 - p) + (k ? fewer[k - 1] * p : 0);
  return 1 - fewer.reduce((a, b) => a + b, 0);
}

// ---------------------------------------------------------------- the checks

const NMR_RATIOS: Record<string, number> = { '13C': 0.2515, '19F': 0.9408, '31P': 0.4048, '11B': 0.3209, '15N': 0.1014, '29Si': 0.1987, '2H': 0.1535 };
const MASS_TO_MG: Record<string, number> = { mg: 1, g: 1000, kg: 1e6, 'µg': 0.001, ug: 0.001 };
const AMOUNT_TO_MMOL: Record<string, number> = { mmol: 1, mol: 1000, 'µmol': 0.001, umol: 0.001 };
/** A unit as the tables above spell it: the Greek mu typed (μ, U+03BC) as the micro sign (µ, U+00B5), as Import SI reads it. */
const unitKey = (u: string): string => u.trim().replace(/\u03bc/g, '\u00b5');

/** The lines of a report's text, one a paragraph: joined by spaces for a warning's fingerprint (as it always was, so a dismissed
 *  warning stays dismissed), line breaks for the readers, which read a solvent on the line after the frequency. */
const reportLines = (r: Json): string[] => parseMarkup(partText(r.text)).map((p) => p.runs.map((x) => x.text).join(''));

/** One NMR report (or spectrum entry) as the checks read it: odd values read as text, a missing id as its position. */
function cleanReport(r: unknown, i = 0): Json {
  if (!isObj(r)) return {};
  const out: Json = { ...r };
  for (const k of ['id', 'nucleus', 'label', 'type']) if (r[k] !== undefined && r[k] !== null && typeof r[k] !== 'string') out[k] = partText(r[k]);
  if (out.id === '' && r.id !== '') out.id = String(i);
  return out;
}

const pyStrOf = (v: unknown): string => (v === undefined || v === null || v === '' || v === false || v === 0 ? '' : typeof v === 'string' ? v : partText(v));

/** A value from a project file, kept a decimal when it was written as one ("5.0"), for fingerprints. */
function asRead(holder: Json, key: string): unknown {
  const v = holder[key];
  return typeof v === 'number' && isFloat(holder, key) ? pyF(v) : v;
}

// (an adduct of only spaces is read as none, as hrmsAdduct reads it, so the ionization's default goes in;
// one typed goes in as written, as before)
function hrmsFp(smiles: string, value: Json, tolerance: unknown): () => string {
  return later(smiles, pyStrOf(value.formula).trim(), pyStrOf(value.species), (pyStrOf(value.adduct).trim() ? pyStrOf(value.adduct) : defaultAdduct(pyStrOf(value.ionization).trim())), pyStrOf(value.found).trim(), tolerance);
}

/** The placeholders of a general procedure's sentence, as written, in order, once each. */
export function placeholders(sentence: string): string[] {
  const seen = new Set<string>(), out: string[] = [];
  for (const p of parseMarkup(sentence)) for (const r of p.runs) {
    if (r.ref) continue;
    for (const m of r.text.matchAll(/\{([^{}]+)\}/g)) {
      const k = gpKey(m[1]);
      if (!seen.has(k)) { seen.add(k); out.push(m[1].trim()); }
    }
  }
  return out;
}
export const gpKey = (name: string): string => name.toLowerCase().split(/\s+/).filter(Boolean).join(' ');

/** What the automatic placeholders become (only whether there is a value matters here). */
function autoValues(c: SiCompound): Set<string> {
  const keys = fieldKeys(c), v = valuesOf(c);
  const out = new Set(['gp', 'product']);
  if (keys.includes('scale') && partText(obj(v.scale).value).trim()) out.add('scale');
  if (keys.includes('yield') && partText(obj(v.yield).percent).trim()) out.add('yield');
  if (keys.includes('purification') && partText(obj(v.purification).method).trim()) out.add('purification');
  return out;
}

const SCALE = /^\s*(\d*[.,]?\d+)\s*(mmol|[µμu]mol|mol)\s*\.?\s*$/i;
function parseScale(text: string): [string, string] | null {
  const m = SCALE.exec(text);
  if (!m) return null;
  const u = unitKey(m[2].toLowerCase());
  const unit = u === 'umol' ? 'µmol' : u;
  let n = m[1].replace(',', '.');
  if (n.startsWith('.')) n = '0' + n;
  return [n, unit];
}
const scaleMmol = (v: string, unit: string): number | null => { const n = Number(v.replace(',', '.')); return Number.isFinite(n) && v.trim() ? n * (AMOUNT_TO_MMOL[unitKey(unit) || 'mmol'] ?? 1) : null; };

/** The {scale} box and the Reaction scale field disagree ('' when they agree or either is empty). */
function scaleConflict(c: SiCompound, gp: Json): string {
  if (!fieldKeys(c).includes('scale')) return '';
  const typedEntry = Object.entries(obj(obj(valuesOf(c).procedure).values)).find(([n]) => gpKey(n) === 'scale');
  const typed = typedEntry ? partText(typedEntry[1]).trim() : '';
  if (!typed || !placeholders(partText(gp.sentence)).map(gpKey).includes('scale')) return '';
  const field = obj(valuesOf(c).scale);
  const value = partText(field.value).trim(), unit = partText(field.unit).trim() || 'mmol';
  if (!value) return '';
  const plain = parseMarkup(typed).map((p) => p.runs.map((r) => r.text).join('')).filter((x, i, a) => x || i < a.length).join(' ').trim();
  const parsed = parseScale(plain);
  if (parsed) {
    const x = scaleMmol(...parsed), y = scaleMmol(value, unit);
    if (x !== null && y !== null && Math.abs(x - y) <= 1e-9 * Math.max(Math.abs(x), Math.abs(y), 1e-12)) return '';
  }
  return `The {scale} box of “${partText(gp.name) || 'the general procedure'}” says “${plain}”, but the Reaction scale field says ${value} ${unit}. The Reaction scale field is printed: change whichever is wrong.`;
}

/**
 * Whether a structure has atoms of one nucleus: the element as found in nature, or labeled with
 * that mass number. Fluorine and phosphorus are all ¹⁹F and ³¹P in nature, and boron mostly ¹¹B
 * (IUPAC, Isotopic compositions of the elements 2013, Pure Appl. Chem. 2016, 88, 293), so an ¹⁸F,
 * ³²P or ¹⁰B label is another nucleus, with no such spectrum or couplings.
 */
const hasNucleus = (info: MolInfo, sym: string, mass: number): boolean => (info.counts.get(sym) ?? 0) > 0 || (info.counts.get(`${mass}${sym}`) ?? 0) > 0;

/** The NMR reports a structure calls for beyond ¹H and ¹³C. */
export function heteroatomNuclei(settings: Json, info: MolInfo): string[] {
  const out: string[] = [];
  if (hasNucleus(info, 'F', 19)) out.push('19F');
  if (hasNucleus(info, 'P', 31) && settings.auto_nmr_31P) out.push('31P');
  if (hasNucleus(info, 'B', 11) && settings.auto_nmr_11B) out.push('11B');
  return out;
}

const hetero = (which: string): string => {
  const l = which.replace(/[^A-Za-z]/g, '').toUpperCase();
  for (const a of ['F', 'P']) if (l === 'H' + a || l === a + 'H') return a;
  return '';
};

/** What the checks read from one NMR report's text, each worked out once, and only when a check asks. Shared by every check of
 *  the same text (nmrReading), so never changed. */
interface NmrReading {
  readonly peaks: readonly nmr.Peak[]; readonly longNote: string | null; readonly header: ReturnType<typeof nmr.headerSolvent>;
  readonly solvent: ReturnType<typeof nmr.solventOf>; readonly frequency: number | null;
  /** Its ¹³C signals, its ¹H integration and its coupling constants. */
  readonly signals: number; readonly protons: number; readonly couplings: readonly nmr.Coupling[];
}
function readNmr(text: string, nucleus: string): NmrReading {
  const once = <T>(read: () => T): (() => T) => { let got: { v: T } | null = null; return () => (got ??= { v: read() }).v; };
  const read = once(() => nmr.readPeaks(text, nucleus)), header = once(() => nmr.headerSolvent(text));
  const solvent = once(() => nmr.solventOf(text, header())), frequency = once(() => nmr.frequency(text));
  const signals = once(() => nmr.carbonSignalCount(text, read().peaks)), protons = once(() => nmr.protonCount(text, read().peaks)), couplings = once(() => nmr.couplings(text));
  return {
    get peaks() { return read().peaks; }, get longNote() { return read().note; }, get header() { return header(); },
    get solvent() { return solvent(); }, get frequency() { return frequency(); },
    get signals() { return signals(); }, get protons() { return protons(); }, get couplings() { return couplings(); },
  };
}
/** The readings of the reports checked last, by nucleus and text. A project is checked as a whole again and again (a changed
 *  label or setting, a compound added, its structures read), nearly always with its reports as they were, and a reading
 *  depends on nothing but the two. */
const readings = new Map<string, NmrReading>();
/** How much is kept: reports, and characters of their text. A longer text is read each time. */
export const KEPT_READINGS = { reports: 10_000, characters: 4_000_000, one: 100_000 };
let keptCharacters = 0;
/** How many reports are kept, and their characters (for the tests). */
export const keptReadings = (): { reports: number; characters: number } => ({ reports: readings.size, characters: keptCharacters });
function nmrReading(text: string, nucleus: string): NmrReading {
  // (the nucleus with its length before it: one with a line break in it, in a file changed by hand, is never read as the text's start)
  const key = `${nucleus.length}:${nucleus}${text}`;
  let got = readings.get(key);
  // (the one just used goes to the end, so the one unused for longest is dropped first)
  if (got) readings.delete(key);
  else {
    got = readNmr(text, nucleus);
    if (key.length > KEPT_READINGS.one) return got;
    keptCharacters += key.length;
  }
  readings.set(key, got);
  for (const old of readings.keys()) {
    if (readings.size <= KEPT_READINGS.reports && keptCharacters <= KEPT_READINGS.characters) break;
    readings.delete(old);
    keptCharacters -= old.length;
  }
  return got;
}

/** A peak as the integration warning names it: its shift, or its range from high to low. */
const shownShift = (p: nmr.Peak): string => {
  const f = (v: number): string => v.toFixed(2).replace(/^-(?=0\.00$)/, '').replace('-', '−');
  return p.end === null ? f(p.shift) : `${f(Math.max(p.shift, p.end))}–${f(Math.min(p.shift, p.end))}`;
};

function largeJMessage(r: Json, large: nmr.Coupling[], fpAtoms: string[]): string {
  const label = r.label ? ` (${r.label})` : '';
  const listed = (vs: nmr.Coupling[]): string => {
    const plain = vs.filter((c) => !hetero(c.which)).map((c) => `${c.written} Hz`);
    const out = plain.length ? [`J = ${plain.join(', ')}`] : [];
    for (const c of vs) if (hetero(c.which)) out.push(`J${c.which} = ${c.written} Hz`);
    return out.join(', ');
  };
  const be = (vs: unknown[]): string => (vs.length === 1 ? 'is' : 'are');
  const head = `¹H NMR${label}: `;
  const limit = `larger than ${pyG(LARGE_J_HZ)} Hz`;
  const het = large.filter((c) => hetero(c.which)), plain = large.filter((c) => !hetero(c.which));
  if (fpAtoms.length) {
    const atoms = [...new Set([...fpAtoms, ...het.map((c) => hetero(c.which))])];
    let text = `${head}${listed(large)} ${be(large)} ${limit}, which may be correct: the structure contains ${fpAtoms.join(' and ')}, and ${atoms.map((a) => `H–${a}`).join(' or ')} couplings can be this large.`;
    if (plain.length) {
      const one = plain.length === 1;
      const who = het.length ? listed(plain) : one ? 'it' : 'they';
      text += ` If ${who} ${one ? 'is an H–H coupling' : 'are H–H couplings'}, check for a typo.`;
    }
    return text;
  }
  const parts: string[] = [];
  if (plain.length) parts.push(`${listed(plain)} ${be(plain)} ${limit}. H–H coupling constants are rarely this large: check ${plain.length === 1 ? 'it' : 'them'} for a typo.`);
  if (het.length) {
    const kinds = [...new Set(het.map((c) => hetero(c.which)))].map((a) => `H–${a}`).join(' and ');
    const one = het.length === 1;
    parts.push(`${listed(het)} ${be(het)} ${limit}, which may be correct: ${one ? 'it is labeled as an' : 'they are labeled as'} ${kinds} coupling${one ? '' : 's'}, and these can be this large.`);
  }
  return head + parts.join(' ');
}

/**
 * Every warning for a compound, dismissed or not. `facts`: its structure's (null: none, or
 * unreadable). `labels` (labels.ts computeLabels, worked out once for all compounds): with them,
 * a mention of a deleted figure, table or scheme is reported too. `typed` (typedAsCalculated, for all compounds): with
 * it, a typed found m/z that is the calculated one is, where too many are for chance. Cheap to call for one compound:
 * fingerprints are only worked out when read.
 */
export function allWarnings(project: SiProject, c: SiCompound, ids: IdReport, facts: MolFacts | null, reportMatch: Match | null = null, labels: SiLabels | null = null, typed: TypedHrms | null = null): SiWarning[] {
  const out: SiWarning[] = [];
  const keys = new Set(fieldKeys(c));
  const values = valuesOf(c);
  const info = facts?.info ?? null;
  const smiles = info?.smiles ?? '';

  // IDs
  for (const msg of ids.compoundWarnings.get(c.id) ?? []) { const f = messageFp(msg); out.push(w('id', ID_KEY, msg, `id:${f}`, f)); }

  // a generic atom (R, X…): kept, but no formula or masses
  if (facts && !facts.info && keys.has('structure') && facts.generic.length) out.push(w('structure', 'structure', genericStructureMessage(facts.generic), GENERIC_STRUCTURE_KEY, later(facts.generic)));

  // charges that don't add up to zero: usually a salt drawn without its counter-ion, which then
  // can't be named in the HRMS adduct ([M−Br]⁺)
  if (info?.charge && keys.has('structure')) {
    out.push(w('structure', 'structure', `The structure's charges add up to ${info.charge > 0 ? '+' : '−'}${Math.abs(info.charge)}, not zero. If it is a salt, draw its counter-ion (such as Br⁻) beside it: it is then part of the structure shown in the SI and named in the HRMS adduct ([M−Br]⁺).`, 'structure:charge', later(smiles)));
  }

  // 1. HRMS
  if (keys.has('hrms')) {
    const value = obj(values.hrms);
    const tol = asRead(project.settings, 'hrms_tolerance_ppm');
    let sp: HrmsSpecies | null = null, unreadable: string | null = null;
    try { sp = hrmsSpecies(facts, value); } catch (e) { if (!(e instanceof ChemError)) throw e; if (!(e instanceof StructureError)) unreadable = e.message; }
    // (a salt on Automatic whose M skips a counter-ion: the M used is part of the fingerprint, and there is no legacy one)
    const salt = sp?.automatic && !sp.key && sp.automatic !== sp.choices![1] ? chem.speciesLabel(sp.info) : null;
    const base = hrmsFp(smiles, value, tol);
    const f: Fp = salt === null ? base : (() => { let got: string | null = null; return () => (got ??= fp(base(), salt)); })();
    // (without the typed mark, which SI Assistant's values never have)
    const { [ADDUCT_TYPED_KEY]: _mark, [UNDECIDED_KEY]: _undecided, ...asStored } = value;
    const old: Fp = salt === null ? later(smiles, asStored, tol) : '';
    if (unreadable !== null) out.push(w('hrms', 'hrms', `HRMS formula: ${unreadable}`, 'hrms:formula-unreadable', f, old));
    const [hrms, problem] = compoundHrms(project, c, facts);
    // (EI gives the radical ion: an [M+H]+ in the Adduct box is most often the one new pages used to come with)
    // (and negative ESI the deprotonated one)
    const byIon = defaultAdduct(partText(value.ionization).trim());
    const eiHint = hrms && outOfTolerance(hrms) && byIon !== '[M+H]+' && partText(value.adduct).trim() === '[M+H]+'
      ? ` The ionization is ${eiIonization(partText(value.ionization)) ? 'EI' : 'negative ESI'}, which gives ${chem.adductDisplay(byIon)}: clear the Adduct box to use it.` : '';
    if (problem && !problem.startsWith('HRMS formula') && problem !== facts?.error) out.push(w('hrms', 'hrms', problem + eiHint, problem.startsWith(`${TYPED_CATION} (`) && problem.includes('Clear the M formula box') ? 'hrms:typed-cation' : 'hrms:ppm', f, old));
    // (the calculated m/z read as the found one, as from a calculated spectrum's file, or typed: a typed one has too few decimals to tell alone)
    const from = foundIsFromReport(value) ? obj(value[FOUND_FROM_KEY]) : null;
    if (hrms?.matched && (from || typed?.has(c.id)) && isCalculatedMz(value, hrms.found!, hrms.matched.mz)) {
      const file = from ? partText(from.file) : '', calc = hrms.matched.mz;
      // (as many decimals as were compared, so that the two numbers said are the same or nearly so)
      const shown = from && Number(from.mz) !== Number(formatMz(Number(from.mz))) ? 5 : 4;
      const same = shown === 5 ? `The found m/z, ${Number(from!.mz).toFixed(5)} in ${file}, matches the calculated one, ${calc.toFixed(5)}, to within rounding.` : `The found m/z is identical to the calculated one (${formatMz(calc)}).`;
      // (one chosen from a report's list is a number the report gives; one filled in is a spectrum's peak)
      const check = !from ? `So are the typed values of ${typed!.size - 1} other compounds, more than chance explains. Check that it is the measured value.` : foundIsPicked(value) ? `Check in ${file} that it is the measured value.` : `Check that ${file} is a measured spectrum, not a calculated one.`;
      out.push(w('hrms', 'hrms', `${same} ${check}`, 'hrms:identical', from ? () => fp(read(f), file, pyF(Number(from.mz))) : f));
    }
    const missing = partText(value.formula).trim() || !hrmsAdduct(value) ? '' : counterIonMissing(facts, hrmsAdduct(value));
    if (missing) out.push(w('hrms', 'hrms', `The adduct ${chem.adductDisplay(hrmsAdduct(value))} takes away a ${missing} counter-ion, but the structure has none drawn as a separate piece, so the atoms are taken from the compound itself. If it is a salt, draw the counter-ion in the structure (or choose another adduct).`, 'hrms:counter-ion', f, old));
    if (sp) {
      const hint = hrmsAdduct(value) ? chargedAdductHint(sp.info, hrmsAdduct(value)) : '';
      if (hint) out.push(w('hrms', 'hrms', hint, 'hrms:charged', f, old));
      const radical = hrms ? chem.radicalByLoss(sp.info, hrmsAdduct(value)) : '';
      if (radical) out.push(w('hrms', 'hrms', radical, 'hrms:radical', f, old));
      // a piece chosen as M while the adduct takes away a drawn counter-ion: its atoms are taken from that piece
      if (!sp.manual && sp.key.startsWith('frag:') && hrmsAdduct(value) && drawnCounterIonLoss(facts, hrmsAdduct(value))) out.push(w('hrms', 'hrms', `M is set to one piece (${chem.speciesLabel(sp.info)}), but ${chem.adductDisplay(hrmsAdduct(value))} takes away a counter-ion drawn in the structure, so its atoms are taken from that piece. Set “M is” to Automatic (the whole salt), or choose ${ownIon(sp.info, hrmsAdduct(value))}.`, 'hrms:chosen-piece', f, old));
      if (sp.manual && info) {
        let auto: HrmsSpecies | null = null;
        try { auto = hrmsSpecies(facts, { ...value, formula: '' }); } catch { auto = null; }
        // (a salt's free amine or acid, and the whole salt, are what is drawn too)
        if (auto && !chem.isDrawnM(sp.info, facts!) && !chem.sameFormula(auto.info.counts, sp.info.counts)) out.push(w('hrms', 'hrms', `The typed M formula (${sp.info.formula}) differs from the structure's (${auto.info.formula}).`, 'hrms:formula-differs', f, old));
      }
    }
    // a found m/z typed by hand that the report files don't back up (§13n.3a); `reportMatch`: the reports' value, read by the caller
    if (reportItems(c).length && reportMatch) {
      const message = differsMessage(value, reportMatch, hrmsTolerance(project.settings));
      if (message) {
        const where = [reportMatch.file, pyF(r6(reportMatch.mz))];
        out.push(w('hrms', 'hrms', message, 'hrms:report-differs', () => fp(read(f), ...where), old ? () => fp(read(old), ...where) : ''));
      }
    }
  }

  const raw = keys.has('nmr') && Array.isArray(values.nmr) ? (values.nmr as unknown[]) : [];
  const reports = raw.map((r, i) => cleanReport(r, i));
  // a report's id, or its place in the list when it has none, an empty one or one another report
  // has too (so two reports never share their text or their warnings). The place is written as SI
  // Assistant writes it ("0"), so a dismissal made in either program still holds, unless a report's
  // own id is that already: then it is "#0" (with another "#" while even that is taken)
  const reportIds = reports.map((r) => (r.id === undefined || r.id === null ? '' : String(r.id)));
  const own = new Set(reportIds.filter((id, i) => id !== '' && reportIds.indexOf(id) === i && reportIds.lastIndexOf(id) === i));
  const reportKeys = reportIds.map((id, i) => {
    if (own.has(id)) return id;
    let k = String(i);
    while (own.has(k)) k = `#${k}`;
    return k;
  });
  const idOf = (_r: Json, i: number): string => reportKeys[i];
  const paragraphs = reports.map(reportLines);
  const texts = paragraphs.map((p) => p.join(' ')), lines = paragraphs.map((p) => p.join('\n'));
  const textOf = (_r: Json, i: number): string => texts[i] ?? '';
  const nmrRead = lines.map((t, i) => nmrReading(t, String(reports[i].nucleus ?? '')));

  // (a 1D spectrum's nucleus, 13C for "13C{1H}", "13C (1H decoupled)", "13C-NMR" and "13C (101 MHz)"; none for a DEPT's or a 2D spectrum's, which lists some of the signals or other ones; the "2O" of "13C (D2O)" and "298K" are no nucleus)
  const oneDs = new Map<Json, string>();
  const oneD = (r: Json): string => {
    let got = oneDs.get(r);
    if (got === undefined) oneDs.set(r, got = readOneD(r));
    return got;
  };
  const readOneD = ({ nucleus, label }: Json): string => {
    // (nor for one whose label says that it is such a spectrum: 1H with "HSQC")
    if (labelTwoD(label)) return '';
    const written = plainDigits(String(nucleus ?? '')).replace(/\{[^{}]{0,20}\}|[([]\s?1H\s?[)\]]|(?:(?:broadband|BB)[\s-])?(?:1H|19F|31P)[\s-](?:(?:broadband|BB)[\s-])?dec(?:oupled|oupling|\.)/gi, ''), iso = leadingIsotope(written);
    return /DEPT|COSY|TOCSY|HSQC|HMQC|HMBC|NOE|ROE|DOSY|INADEQUATE|EXSY|H2BC|J-?RES/i.test(written) || /\d[A-Z][a-z]?(?![A-Za-z]).*[^\dA-Za-z.](?:[12]H|7Li|1[01]B|13C|1[45]N|17O|19F|29Si|31P|77Se|119Sn|195Pt)(?![A-Za-z])/.test(written) ? '' : iso;
  };
  // (the nucleus whose shifts and frequency a report lists: a DEPT's too, never one of a 2D spectrum's two, "1H-13C HSQC" or "1H-13C HSQC-DEPT")
  const listed = (nucleus: string): string => readOneD({ nucleus }) || (/DEPT/i.test(nucleus) && !/COSY|HSQC|HMQC|HMBC|H2BC/i.test(nucleus) ? leadingIsotope(nucleus) : '');
  // 2. ¹³C signal count, 3. ¹H integration (approximate by design)
  if (facts?.info) {
    reports.forEach((r, i) => {
      const rid = idOf(r, i), text = textOf(r, i);
      if (!text.trim()) return;
      const label = r.label ? ` (${r.label})` : '';
      if (oneD(r) === '13C') {
        const n = nmrRead[i].signals;
        // (from the count without stereochemistry, SI Assistant's, to the count with diastereotopic
        // carbons told apart, which often overlap: any number in between is right)
        const all = facts.uniqueCarbons, lo = facts.uniqueCarbonsAveraged ?? all, hi = Math.max(all, facts.uniqueCarbonsMax ?? all);
        // (nor where a "(2C)" says that two carbons share a signal, and with such notes every carbon of the structure is there)
        const carbons = nmr.carbonCount(nmrRead[i].peaks), drawn = [...facts.info!.counts].reduce((t, [k, c]) => t + (/^(?:\[13C\]|13C|C)$/.test(k) ? c : 0), 0);
        // (a carbon on boron is often not seen, so a report may leave it out)
        if (n && (n < lo - (facts.boronCarbons ?? 0) || n > hi) && !(n < lo && carbons === drawn)) {
          const azole = lo < all ? `, or ${lo} if a hydrogen or charge drawn on one of two alike nitrogens is on both` : '';
          const has = hi === all ? `${all} symmetry-distinct carbons${azole}` : `${all} symmetry-distinct carbons${azole}, or ${hi} if its paired carbons (diastereotopic, or on a double bond or an amide’s N) each give their own signal`;
          out.push(w('c13', 'nmr', `¹³C NMR${label} lists ${n} signal${n === 1 ? '' : 's'}; the structure has ${has}. (Approximate: C–F coupling, rotamers and overlapping signals can make these differ.)`, `c13:${rid}`, later(text, smiles)));
        }
      }
      if (oneD(r) === '1H') {
        const total = nmrRead[i].protons;
        // (a peak with no integral counts as 0 H, and is said, as Check NMR Data says it; in a list with none at all there is no total)
        const bare = total ? nmr.noIntegral(nmrRead[i].peaks) : [];
        const gap = bare.length ? ` ${noIntegralText(bare.map(shownShift))}` : '';
        if (total && Math.abs(total - facts.hTotal) > 0.05) {
          let note = '';
          if (facts.hExch && Math.abs(facts.hTotal - total - facts.hExch) <= 0.05) note = ` The difference matches the ${facts.hExch} NH/OH hydrogen${facts.hExch !== 1 ? 's' : ''}, which often exchange and are not seen.`;
          out.push(w('h1', 'nmr', `¹H NMR${label} integrations add up to ${pyG(total)} H; the structure has ${facts.hTotal} H.${note}${gap}`, `h1:${rid}`, later(text, smiles)));
        } else if (gap) out.push(w('h1', 'nmr', `¹H NMR${label}:${gap}`, `h1:${rid}`, later(text, smiles)));
      }
    });
  }

  // 4. solvent and impurity peaks ("NMR Chemical Shifts of Trace Impurities: Common Laboratory
  // Solvents, Organics, and Gases in Deuterated Solvents Relevant to the Organometallic Chemist",
  // Organometallics 2010, 29, 2176, doi:10.1021/om100106e)
  let table: ReturnType<typeof nmr.projectImpurityTable> | null = null;
  const [tolH, tolC] = nmr.impurityTolerances(project.settings);
  reports.forEach((r, i) => {
    const rid = idOf(r, i), text = textOf(r, i);
    const reading = nmrRead[i], solvent = reading.solvent;
    const nucleus = String(r.nucleus ?? '');
    // (the note about an assumed solvent, for a report of any nucleus; kept under the impurity check, which turns off with the solvent peaks)
    // (not for a nucleus run in a protiated solvent, 2H, where no deuteration is assumed; and with no nucleus, or one that is
    // none ("2D NMR"), the note stands without a label)
    const assumed = isProtiatedReport(nucleus, text) ? null : reading.header?.note ?? null;
    const isNuc = (NUCLEI as readonly string[]).includes(nucleus) || /^\d+[A-Z][a-z]?(?=$|[^A-Za-z\s])/.test(plainDigits(nucleus));
    if (assumed) out.push(w('impurity', 'nmr', isNuc ? `${nucleusLabel(nucleus)} NMR: ${assumed}` : assumed, `solvent:${rid}`, later(text)));
    const iso = listed(nucleus);
    if (!solvent || (iso !== '1H' && iso !== '13C')) return;
    table ??= nmr.projectImpurityTable(project.settings);
    for (const p of reading.peaks) {
      if (p.end !== null) continue;
      // (a ¹³C peak matches whatever its multiplicity: impurityMatch)
      const mult = iso === '1H' ? nmr.multiplicity(p) : '', singlet = mult === 's' || mult === 'br s';
      const what = nmr.impurityMatch(solvent, iso, p.shift, singlet, table, tolH, tolC);
      if (what) out.push(w('impurity', 'nmr', `${nucleusLabel(nucleus)} NMR: δ ${pyG(p.shift)}${mult ? ` (${mult})` : ''} is where ${what} appears in ${nmr.prettySolvent(solvent)} — check it isn't a solvent or impurity peak.`, `impurity:${rid}:${pyG(p.shift)}`, later(text)));
    }
  });

  // 4a. shifts typed with too many digits, read rounded or left out
  reports.forEach((r, i) => {
    const note = nmrRead[i].longNote, nucleus = String(r.nucleus ?? '');
    if (note) out.push(w('nmr_digits', 'nmr', nucleus.trim() ? `${nucleusLabel(nucleus)} NMR: ${note}` : note, `nmr_digits:${idOf(r, i)}`, later(note)));
  });

  // 4b. large ¹H coupling constants (H–F and H–P can be that large)
  const fpAtoms = info ? (['F', 'P'] as const).filter((a) => hasNucleus(info, a, a === 'F' ? 19 : 31)) : [];
  reports.forEach((r, i) => {
    if (oneD(r) !== '1H') return;
    const large = nmrRead[i].couplings.filter((x) => x.value > LARGE_J_HZ);
    if (large.length) out.push(w('coupling', 'nmr', largeJMessage(r, large, fpAtoms), `coupling:${idOf(r, i)}`, later(large.map((x) => x.written))));
  });

  // 4c. a heading printing doesn't read as one ("1h nmr", "H NMR"): the report would print under two
  reports.forEach((r, i) => {
    // (read from the text as stored, as printing reads it)
    const near = headingInText(partText(r.text)) ? null : nearHeading(partText(r.text));
    if (near) out.push(w('nmr_heading', 'nmr', `The report starts with “${near.heading}”, which isn't read as a heading, so it prints under a second one. Write it as “${near.nucleus} NMR”, or leave the heading out.`, `nmr_heading:${idOf(r, i)}`, later(near.heading)));
  });

  // 4d. a rotation's wavelength that is none a polarimeter has ("0", "5460")
  if (keys.has('rotation')) {
    const nm = partText(obj(values.rotation).wavelength).trim();
    if (nm && !rotationWavelength(nm)) out.push(w('rotation', 'rotation', `“${nm.slice(0, 20)}” is not a wavelength a rotation is measured at (${ROTATION_NM[0]} to ${ROTATION_NM[1]} nm). Leave λ empty for the sodium D line.`, 'rotation:wavelength', later(nm)));
  }

  // 5. yield
  if (keys.has('yield') && info) {
    const y = obj(values.yield), s = keys.has('scale') ? obj(values.scale) : {};
    const pct = parseNumber(y.percent), mass = parseNumber(y.mass), scale = parseNumber(s.value);
    const massUnit = partText(y.mass_unit) || 'mg', scaleUnit = partText(s.unit) || 'mmol';
    // (a unit it doesn't know is not checked, rather than taken as mg or mmol)
    const mk = unitKey(massUnit), sk = unitKey(scaleUnit);
    const toMg = Object.hasOwn(MASS_TO_MG, mk) ? MASS_TO_MG[mk] : null, toMmol = Object.hasOwn(AMOUNT_TO_MMOL, sk) ? AMOUNT_TO_MMOL[sk] : null;
    if (pct !== null && mass && scale && toMg !== null && toMmol !== null) {
      const expected = ((mass * toMg) / (scale * toMmol * info.mw)) * 100;
      // (beside 1%, what the mass was rounded to, 1.4 mg can be 1.35 to 1.45, up to a twentieth of it; and "1,426 mg" can be a thousand or 1.426)
      const typedMass = partText(y.mass).trim(), decimals = /[.,](\d+)$/.exec(typedMass)?.[1].length ?? 0;
      const inThousands = /^[1-9]\d{0,2},\d{3}$/.test(typedMass), shown = inThousands && Math.abs(expected * 1000 - pct) < Math.abs(expected - pct) ? expected * 1000 : expected;
      const within = Math.abs(expected - pct) <= 1 + expected * Math.min(0.05, (0.5 * 10 ** -decimals) / mass);
      if (!within && !(inThousands && Math.abs(shown - pct) <= 1)) out.push(w('yield', 'yield', `${partText(y.mass)} ${massUnit} of this compound (MW ${info.mw.toFixed(2)}) from ${partText(s.value)} ${scaleUnit} is ${shown.toFixed(1)}%, not ${pyG(pct)}%.`, 'yield', later(y, s, smiles)));
    }
  }

  // (a report's 1D nucleus, "13C{1H}" and "¹³C" as 13C, but not "1H-13C HSQC" or "13C DEPT-135" (reportNucleus), for checks 6 and 8)
  // (nor one whose label says it is another experiment)
  const nucleusOf = (r: { nucleus?: unknown; label?: unknown }): string | undefined => (labelTwoD(r.label) ? undefined : typeof r.nucleus === 'string' ? reportNucleus(r.nucleus) : r.nucleus as undefined);

  // 6. spectra present
  if (keys.has('nmr') && keys.has('spectra')) {
    const reported = new Set(reports.flatMap((r, i) => (textOf(r, i).trim() ? [nucleusOf(r)] : [])));
    const items = (Array.isArray(values.spectra) ? (values.spectra as unknown[]) : []).filter(isObj).map((x) => cleanReport(x));
    const attached = new Set(items.map((x) => x.type as string | undefined));
    const old = sortedLater(new Set([...reported].map((x) => x ?? null)), new Set([...attached].map((x) => x ?? null)));
    for (const n of [...reported].filter((x): x is string => typeof x === 'string' && (SPECTRUM_TYPES as readonly string[]).includes(x)).sort()) {
      if (attached.has(n)) continue;
      const idsN = reports.flatMap((r, i) => (nucleusOf(r) === n && textOf(r, i).trim() ? [idOf(r, i)] : [])).sort();
      out.push(w('spectra', 'spectra', `There is a ${nucleusLabel(n)} NMR report but no ${nucleusLabel(n)} spectrum attached.`, `spectra:missing:${n}`, later('missing', n, idsN), old));
    }
    for (const n of [...attached].filter((x): x is string => typeof x === 'string' && (NUCLEI as readonly string[]).includes(x)).sort()) {
      if (reported.has(n)) continue;
      const files = items.filter((x) => x.type === n).map((x) => (x.file ? pyStrOf(x.file) : '')).sort();
      out.push(w('spectra', 'nmr', `A ${nucleusLabel(n)} spectrum is attached but there is no ${nucleusLabel(n)} NMR report.`, `spectra:extra:${n}`, later('extra', n, files), old));
    }
  }

  // 7. NMR frequencies (¹³C ≈ ¹H × 0.2515: 400 → 101 MHz)
  const hFreqs = reports.flatMap((r, i) => (listed(String(r.nucleus ?? '')) === '1H' ? [nmrRead[i].frequency] : [])).filter((x): x is number => !!x);
  if (hFreqs.length) {
    reports.forEach((r, i) => {
      const n = String(r.nucleus ?? ''), text = textOf(r, i);
      const f = nmrRead[i].frequency;
      // (the leading isotope: 13C{1H} is 13C)
      const iso = listed(n) in NMR_RATIOS ? listed(n) : n;
      if (!(iso in NMR_RATIOS) || !f) return;
      const expected = hFreqs.map((h) => h * NMR_RATIOS[iso]);
      if (expected.every((e) => Math.abs(f - e) / e > 0.03)) {
        const hs = [...new Set(hFreqs)].sort((a, b) => a - b), es = [...new Set(expected)].sort((a, b) => a - b);
        out.push(w('frequency', 'nmr', `${nucleusLabel(n)} NMR at ${pyG(f)} MHz doesn't match ¹H at ${hs.map(pyG).join(', ')} MHz (expected ≈ ${es.map((e) => e.toFixed(0)).join(', ')} MHz).`, `frequency:${idOf(r, i)}`, later(text, hFreqs.map(pyF))));
      }
    });
  }

  // 8. heteroatom NMR
  if (info && keys.has('nmr')) {
    const have = new Set(reports.flatMap((r, i) => (textOf(r, i).trim() ? [nucleusOf(r)] : [])));
    for (const n of heteroatomNuclei(project.settings, info)) {
      if (have.has(n)) continue;
      const element = n.replace(/^\d+/, '');
      out.push(w('heteroatom', 'nmr', `The structure contains ${element} but there is no ${nucleusLabel(n)} NMR data.`, `heteroatom:${n}`, later(smiles, n), sortedLater(smiles, new Set([...have].map((x) => x ?? null)))));
    }
  }

  // 9. broken mentions and citations
  const seen = new Set<string>();
  let exists: Set<string> | null = null; // (made only when a text mentions a compound)
  const gp = project.compoundGp(c);
  const places: [string, string][] = [];
  for (const e of fieldsOf(c)) {
    const def = fieldDef(e);
    if (!def) continue;
    if (def.kind === 'richtext') places.push([def.key, project.compoundText(c, def.key)]);
    else if (def.kind === 'citations') {
      const refs = obj(values[def.key]).refs;
      if (Array.isArray(refs) && refs.length) places.push([def.key, '@cite{' + refs.map(String).join(',') + '}']);
    }
  }
  if (gp) {
    const used = new Set(placeholders(partText(gp.sentence)).map(gpKey));
    for (const [name, v] of Object.entries(obj(obj(values.procedure).values))) if (used.has(gpKey(name))) places.push(['procedure', String(v)]);
  }
  for (const [field, text] of places) {
    const ps = parseMarkup(text);
    // (a figure, table or scheme is known to be gone only when the labels are given)
    const gone = [...new Set(mentionsIn(ps))].filter((m) => (mentionKind(m) === 'compound' ? !(exists ??= new Set(project.compounds.map((x) => x.id))).has(m) : !!labels && !labels.byId.has(m)));
    const missing = [...new Set(citationsIn(ps))].filter((r) => !project.reference(r));
    for (const id of gone) {
      const x = w('mention', field, 'This text ' + goneText(project, id), `mention:${field}:${id}`, later(id));
      if (!seen.has(x.key)) { seen.add(x.key); out.push(x); }
    }
    for (const id of missing) {
      const x = w('citation', field, 'This cites a reference that is no longer in the References list; it will be omitted from the SI.', `citation:${field}:${id}`, later(id));
      if (!seen.has(x.key)) { seen.add(x.key); out.push(x); }
    }
  }

  // the general procedure chosen
  const choice = obj(values.procedure);
  if (keys.has('procedure') && choice.gp) {
    if (!gp) out.push(w('gp', 'procedure', 'The general procedure chosen for this compound no longer exists (it may have been deleted). Choose another, or restore it from the Trash.', 'gp:missing', later(choice.gp)));
    else {
      const typedRaw = choice.values;
      const typed = obj(typedRaw);
      const sentence = partText(gp.sentence);
      const typedKeys = new Set(Object.entries(typed).filter(([, v]) => partText(v).trim()).map(([k]) => gpKey(k)));
      const auto = autoValues(c);
      const name = partText(gp.name);
      for (const ph of placeholders(sentence)) {
        const k = gpKey(ph);
        if (typedKeys.has(k) || auto.has(k)) continue;
        out.push(w('gp', 'procedure', `“${name || 'The general procedure'}” needs a value for {${ph}} (it would be printed as [${ph}]).`, `gp:value:${k}`, later(sentence, k), later(sentence, typedRaw ?? {})));
      }
      const conflict = scaleConflict(c, gp);
      if (conflict) out.push(w('gp', 'procedure', conflict, 'gp:scale-differs', later(typedRaw ?? {}, values.scale)));
      const pur = values.purification;
      const own = isObj(pur) ? pyStrOf(pur.sentence).trim() : '';
      if (keys.has('purification') && own && placeholders(sentence).map(gpKey).includes('purification')) {
        out.push(w('gp', 'purification', `“${name || 'The general procedure'}” places {purification} itself, so the sentence typed in “Printed as” is not printed. To print custom wording, type it in the {purification} box under the general procedure (Experimental procedure field), or take {purification} out of the general procedure's sentence.`, 'gp:purification-sentence', later(own, sentence)));
      }
    }
  }

  // pages of an attached PDF that could not be drawn when it was last compiled or previewed
  // (only while the file is still attached to that field)
  for (const [at, pages] of project.undrawnPages.get(c.id) ?? []) {
    const [field, file] = at.split('\n');
    if (!keys.has(field)) continue;
    const attached = field === 'hrms' ? reportItems(c) : field === 'structure' ? [{ file: obj(values.structure).image_override }] : (Array.isArray(values[field]) ? (values[field] as unknown[]) : []);
    if (!attached.some((i) => isObj(i) && i.file === file)) continue;
    out.push(w('pdf_pages', field, undrawnPagesMessage(file, pages), `pdf_pages:${field}:${file}`, later(field, file, pages)));
  }
  return out;
}

/** The warning for pages of an attached PDF that could not be drawn (each printed as a gray box), or lack a picture (minus their number); no pages: the whole file. */
export function undrawnPagesMessage(file: string, pages: readonly number[]): string {
  if (!pages.length) return `${file} could not be read as a PDF, so the compiled SI leaves it out. Check the PDF (open it, or print it again to PDF from the instrument's software) and attach it again.`;
  const lost = pages.filter((n) => n < 0).map((n) => -n), bad = pages.filter((n) => n > 0);
  const said = [
    bad.length === 0 ? '' : `${bad.length === 1 ? `Page ${bad[0]}` : `Pages ${bad.join(', ')}`} of ${file} could not be drawn, so the compiled SI prints a gray box saying so in ${bad.length === 1 ? 'its' : 'their'} place.`,
    lost.length === 0 ? '' : `A picture on ${lost.length === 1 ? `page ${lost[0]}` : `pages ${lost.join(', ')}`} of ${file} could not be read, so it is missing from the compiled SI.`,
  ].filter(Boolean).join(' ');
  return `${said} Check the PDF (open it, or print it again to PDF from the instrument's software) and attach it again.`;
}

/** "compound", "figure", "table" or "scheme" for a mentioned id. */
const A_KIND: Record<string, string> = { compound: 'a compound', figure: 'a figure', table: 'a table', scheme: 'a scheme' };

/**
 * "mentions … (printed as “??”) …" for a mention whose target has no label: deleted, or a scheme
 * printed without its label and caption (the default).
 */
export function goneText(project: SiProject, id: string): string {
  if (mentionKind(id) === 'scheme') {
    const k = project.schemes.find((x) => x.id === id);
    if (k) {
      const name = typeof k.data.name === 'string' && k.data.name ? k.data.name : 'Scheme';
      return `mentions scheme “${name}”, which is printed without a label (printed as “??”). Check “Label and caption” in the scheme's Layout…, or remove the mention.`;
    }
  }
  return `mentions ${A_KIND[mentionKind(id)]} that has been deleted (printed as “??”). Restore it from the Trash, or remove the mention.`;
}

export function mentionKind(id: string): string {
  if (!id.includes('-')) return 'compound';
  return ({ f: 'figure', t: 'table', k: 'scheme' } as Record<string, string>)[id.split('-')[0]] ?? 'compound';
}

/** Whether a warning is dismissed for its compound (and its data hasn't changed since). */
export function isDismissed(c: SiCompound, x: SiWarning): boolean {
  const d = obj(c.data.dismissed)[x.key];
  return isObj(d) && (d.fingerprint === x.fingerprint || d.fingerprint === (x.legacy || x.fingerprint));
}

/** The warnings shown (not dismissed), by field. */
export function activeByField(list: SiWarning[], c: SiCompound): Map<string, SiWarning[]> {
  const out = new Map<string, SiWarning[]>();
  for (const x of list) if (!isDismissed(c, x)) out.set(x.field, [...(out.get(x.field) ?? []), x]);
  return out;
}
