// High-resolution mass spectrometry: the m/z of an ion such as [M+H]+, [M+Na]+, [M−H]− or
// [2M+NH4]+ from a molecule's monoisotopic (exact) mass.
//
// m/z = (n·M + the masses added − the masses taken away − z·mₑ) / |z|
//
// Masses are of the most abundant isotope of each element, from NIST's "Atomic Weights and
// Isotopic Compositions" (values of the 2016 Atomic Mass Evaluation); the electron mass is the
// CODATA 2018 value. An ion's charge comes from its electrons, so z electron masses are taken
// off for a cation and added for an anion. An isotope written in an adduct ([M+⁷Li]+) is weighed
// as that isotope (isotope-masses.ts, from the same evaluation).

import { FIXED_CATIONS } from './metal-charges';
import { isotopeMassOf, mostCommonIsotope } from '../si/isotope-masses';
import { trimEndChars } from '../text/space-runs';

/** Mass of the electron, u (CODATA 2018). */
export const ELECTRON = 0.000548579909065;

/** The longest adduct read, not counting spaces: no adduct is this long. */
export const MAX_ADDUCT_LENGTH = 100;

/** Monoisotopic masses (u) of the elements that make up adducts and losses. */
export const MONOISOTOPIC: Record<string, number> = {
  H: 1.00782503223, D: 2.01410177812, Li: 7.0160034366, Be: 9.012183065, B: 11.00930536, C: 12, N: 14.00307400443, O: 15.99491461957,
  F: 18.99840316273, Na: 22.989769282, Mg: 23.985041697, Si: 27.97692653465, P: 30.97376199842, S: 31.9720711744,
  Cl: 34.968852682, K: 38.9637064864, Ca: 39.962590863, Fe: 55.93493633, Cu: 62.92959772, Zn: 63.92914201,
  As: 74.92159457, Se: 79.9165218, Br: 78.9183376, Rb: 84.9117897379, Sr: 87.9056125, Ag: 106.9050916, Pd: 105.9034804, Sn: 119.90220163, Sb: 120.903812,
  I: 126.9044719, Cs: 132.905451961, Ba: 137.905247, Pt: 194.9647917, Au: 196.96656879, Tl: 204.9744278,
};

/** Common groups written in adducts, as formulas. */
export const ALIASES: Record<string, string> = {
  HCOO: 'CHO2', CH3COO: 'C2H3O2', OAc: 'C2H3O2', ACN: 'C2H3N', MeCN: 'C2H3N', MeOH: 'CH4O', FA: 'CH2O2', TFA: 'C2HF3O2', DMSO: 'C2H6OS',
  // counter-anions a salt's ion loses, as in [M−OTf]+ (each read whole: OTs is tosylate, never O + Ts)
  OTf: 'CF3SO3', TfO: 'CF3SO3', OTs: 'C7H7SO3', TsO: 'C7H7SO3', OMs: 'CH3SO3', MsO: 'CH3SO3',
  NTf2: 'C2F6NO4S2', Tf2N: 'C2F6NO4S2', BArF: 'C32H12BF24', BPh4: 'C24H20B', CF3CO2: 'C2F3O2',
  OTF: 'CF3SO3', OTS: 'C7H7SO3', OMS: 'CH3SO3', BARF: 'C32H12BF24', AcO: 'C2H3O2',
  // their acids, lost from a salt drawn with the acid ([M−TsOH]+): never H + O + Ts
  TfOH: 'CHF3O3S', HOTf: 'CHF3O3S', TsOH: 'C7H8O3S', HOTs: 'C7H8O3S', MsOH: 'CH4O3S', HOMs: 'CH4O3S',
  HNTf2: 'C2HF6NO4S2', AcOH: 'C2H4O2', HOAc: 'C2H4O2',
  // groups a compound loses, as in [M−Boc+2H]+ and [M−tBu]+
  Boc: 'C5H9O2', Cbz: 'C8H7O2', Fmoc: 'C15H11O2', tBu: 'C4H9', Bu: 'C4H9', iPr: 'C3H7', Me: 'CH3', Et: 'C2H5', Ph: 'C6H5', Bn: 'C7H7',
  TMS: 'C3H9Si', TES: 'C6H15Si', TBS: 'C6H15Si', TBDMS: 'C6H15Si', TIPS: 'C9H21Si',
};
const LOST_GROUPS = new Set(['Boc', 'Cbz', 'Fmoc', 'tBu', 'Bu', 'iPr', 'Me', 'Et', 'Ph', 'Bn', 'TMS', 'TES', 'TBS', 'TBDMS', 'TIPS']);

/** A group's name with its hyphen left out: −t-Bu as −tBu. */
export const plainGroupNames = (adduct: string): string => adduct.replace(/([+\-−–]\s?\d?)([ti])[-−–‐‑](?=(?:Bu|Pr)(?![a-z]))/g, '$1$2');

/**
 * What to write in place of an adduct that loses a group by name and would leave a radical, [M−Boc+H]+: most often meant is the group changed
 * for a proton, [M−Boc+2H]+, one hydrogen more. '' where the electrons are paired. `parts`: each part's count (below 0 taken away) and its name.
 */
export function lostGroupAdvice(parts: readonly { n: number; name: string }[], z: number): string {
  const lost = parts.find((p) => p.n < 0 && LOST_GROUPS.has(p.name));
  if (!lost) return '';
  // (each H, halogen, alkali metal, N, P or B makes an odd number of bonds: the ion's electrons are paired where their number and the charge are both odd or both even)
  const odd = parts.reduce((t, p) => t + p.n * [...unalias(p.name).matchAll(/(H|F|Cl|Br|I|Li|Na|K|Rb|Cs|N|P|B|Ag|Cu|Au|D)(?![a-z])(\d*)/g)].reduce((s, m) => s + Number(m[2] || 1), 0), 0);
  return (odd - z) % 2 ? `would be a radical. Where the ${lost.name} group is lost and a hydrogen takes its place, write one H more, like “[M-${lost.name}+2H]+”; for a radical write “•” before the charge.` : '';
}

/** An alias's formula, or the text itself (an own key only: "constructor" is not an alias). */
export const unalias = (formula: string): string => (Object.hasOwn(ALIASES, formula) ? ALIASES[formula] : formula);

/** The charge each ion brings when it is added (taking it away brings the opposite). Anything else is neutral. */
const ION_CHARGE: Record<string, number> = {
  ...FIXED_CATIONS, H: 1, D: 1, NH4: 1, Cu: 1, H3O: 1,
  Cl: -1, Br: -1, I: -1, F: -1, HCOO: -1, CH3COO: -1, OAc: -1, AcO: -1, CF3COO: -1, CF3CO2: -1,
  OTf: -1, TfO: -1, OTs: -1, TsO: -1, OMs: -1, MsO: -1, NTf2: -1, Tf2N: -1, BArF: -1, BPh4: -1,
  OTF: -1, OTS: -1, OMS: -1, BARF: -1, CF3SO3: -1, C7H7SO3: -1, CH3SO3: -1, C2F6NO4S2: -1,
  BF4: -1, PF6: -1, SbF6: -1, AsF6: -1, ClO4: -1, NO3: -1,
};

/** The charge a part of an adduct brings when it is added: its formula as written (an isotope's mass number, plain in brackets or raised, left out). */
export const partCharge = (formula: string): number => { const bare = formula.replace(/\[\d+([A-Z][a-z]?)\]/g, '$1').replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, ''); return Object.hasOwn(ION_CHARGE, bare) ? ION_CHARGE[bare] : 0; };

/**
 * Whether the TFA an adduct takes away is the acid, not a salt's anion: where the charge comes out only so. [M−TFA+H]⁺ of
 * an amine's trifluoroacetate is the amine's [M+H]⁺, and [M−TFA]⁺ the salt's cation. `count`: how many TFA; `others`: the
 * charge the other parts bring; `z`: the charge written, null for none.
 */
export const lostTfaIsAcid = (count: number, others: number, z: number | null): boolean => (z === null ? others !== 0 : others === z && others + count !== z);

/** The isotopes of the light elements that are found in nature or used as labels (IUPAC, Isotopic compositions of the elements 2013; carbon-14, fluorine-18 and sodium-22 besides). */
const LIGHT_ISOTOPES: Record<string, number[]> = { Li: [6, 7], Be: [7, 9, 10], B: [10, 11], C: [12, 13, 14], N: [14, 15], O: [16, 17, 18], F: [18, 19], Na: [22, 23] };

/**
 * An adduct with a mass number typed below the line raised, [M+₇Li]+ → [M+⁷Li]+: only where the element has that isotope,
 * and not for a number that is as well how many: under 6 (₂H, ₃Li), before H (₆H₂O) or a group's short name (₁₆OAc), or of an
 * isotope nobody weighs (₁₀NH₄, ₁₆NH₄, ₁₈Na), or that is the ion's charge ([M+₆Li]6+).
 */
export const raisedMassNumbers = (text: string): string => text.replace(/([+\-−–‐‑‒]\s{0,20})([₀-₉]{1,3})(?=([A-Z][a-z]?)([A-Za-z0-9₀-₉]{0,20}))/g, (all, sign: string, d: string, sym: string, more: string, at: number) => {
  const digits = Array.from(d, (c) => c.charCodeAt(0) - 0x2080);
  // (as many as the ion's charge is how many, [M+₆Li]6+: one of them alone would not bring it)
  const z = /^[A-Za-z0-9₀-₉]{0,24}[\])]\s?([\d⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3})\s?[•·]?[+⁺\-−–⁻]/.exec(text.slice(at + all.length, at + all.length + 32))?.[1];
  // (only of the one atom it adds: in [M+5H+₆Li]6+ the protons bring the rest)
  if (z && /M\s{0,3}$/.test(text.slice(Math.max(0, at - 4), at)) && z.replace(/[^\d]/g, (c) => String('⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c))) === digits.join('')) return sign + digits.join('');
  const mass = Number(digits.join('')), usual = mostCommonIsotope(sym)?.[0] ?? 0;
  const near = Object.hasOwn(LIGHT_ISOTOPES, sym) ? LIGHT_ISOTOPES[sym].includes(mass) : mass > 20 && mass >= usual - 12;
  const group = Object.hasOwn(ALIASES, (sym + more).replace(/[₀-₉]/g, (c) => String(c.charCodeAt(0) - 0x2080)));
  return mass < 6 || usual < 2 || !near || group || isotopeMassOf(sym, mass) === null ? all : sign + digits.map((n) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[n]).join('');
});

/** Mass of a formula such as H2O, NH4 or C2H3N. Null when it holds an element not in the table. */
export function formulaMass(formula: string): number | null {
  const f = unalias(formula);
  let m = 0;
  // (an element, or one isotope of it written with its mass number, [7Li])
  const re = /(?:\[(\d+)([A-Z][a-z]?)\]|([A-Z][a-z]?))(\d*)/g;
  let pos = 0;
  for (let g; (g = re.exec(f)); ) {
    if (g.index !== pos || !g[0]) return null;
    pos = g.index + g[0].length;
    const mass = g[1] ? isotopeMassOf(g[2], Number(g[1])) ?? undefined : (Object.hasOwn(MONOISOTOPIC, g[3]) ? MONOISOTOPIC[g[3]] : undefined);
    if (mass === undefined) return null;
    m += mass * (g[4] ? Number(g[4]) : 1);
  }
  return pos === f.length && f.length > 0 ? m : null;
}

export interface Adduct {
  /** How many molecules: 2 for [2M+H]+. */
  n: number;
  /** Groups added (+) or taken away (−), each with its mass. */
  parts: { sign: 1 | -1; count: number; formula: string; mass: number }[];
  /** Charge of the ion: +1, −1, +2… */
  z: number;
  /** Written neatly: [M+H]+. */
  label: string;
}

/** An adduct's charge written as its signs, [M+2H]++ or [M−2H]−−, as a number and one sign, [M+2H]2+, and a sign typed full width as the plain one. Nothing else changes. */
export function countedSigns(typed: string): string {
  const text = typed.replace(/[＋－]/g, (c) => (c === '＋' ? '+' : '-'));
  const close = text.lastIndexOf(']') + 1, tail = text.slice(close).trim();
  if (!close || tail.length < 2 || tail.length > 4 || !(/^[+⁺]+$/.test(tail) || /^[-−–⁻]+$/.test(tail))) return text;
  return `${text.slice(0, close)}${tail.length}${tail[0]}`;
}

/**
 * Read an adduct: "[M+H]+", "[M+H]⁺", "M+Na", "[M-H]-", "[M+2H]2+", "[2M+NH4]+", "[M+H-H2O]+", "[M]+".
 * When the charge isn't written it comes from the ions (M+Na is +1, M−H is −1). Throws with a
 * plain message when the text can't be read.
 */
export function parseAdduct(text: string): Adduct {
  // (no adduct is this long: a cap keeps a long run of raised digits from slowing the reading below)
  if (text.replace(/\s+/g, '').length > MAX_ADDUCT_LENGTH) throw new Error(`“${text.slice(0, 20)}…” is too long to be an adduct. Write it like “[M+H]+”.`);
  text = plainGroupNames(countedSigns(text));
  // (a charge raised as ⁺ ⁻ ² … is read as + − 2 …)
  const raised: Record<string, string> = { '⁺': '+', '⁻': '-', '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9' };
  const plain = (d: string) => d.replace(/[⁺⁻⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (c) => raised[c]!);
  // (a raised number at the start is the number of M, ²M+H; one before an element is its mass
  // number, as in [M+⁷Li]+, written [7Li]; the rest is raised only after the closing bracket, or at
  // the end without one, where it is the charge, never a count)
  // (a radical's mark at the end, M+•, M+H+•, is left off first)
  let t = trimEndChars(raisedMassNumbers(text).replace(/[A-Za-z)][₀-₉]+/g, (x) => x[0] + x.slice(1).replace(/./g, (c) => String(c.charCodeAt(0) - 0x2080))).replace(/\s+/g, ''), '·•.').replace(/^(\[?)([⁰¹²³⁴⁵⁶⁷⁸⁹]+)(?=M)/, (_, b: string, d: string) => b + plain(d));
  // (a charge written half raised is read whole: M²+ and M2⁺ are M²⁺, and so is [M+2H]²+; a plain
  // number before a raised sign is the charge only straight after M or the closing bracket)
  t = t.replace(/^(\[?\d*M\]?|.*\])([⁰¹²³⁴⁵⁶⁷⁸⁹]+)([+\-−])$/, (_, a: string, d: string, sg: string) => a + plain(d) + sg).replace(/^(\[?\d*M\]?|.*\])(\d+)([⁺⁻])$/, (_, a: string, d: string, sg: string) => a + d + plain(sg));
  const close = t.lastIndexOf(']') + 1;
  let tail = close ? t.slice(close) : t.slice(trimEndChars(t, '⁺⁻⁰¹²³⁴⁵⁶⁷⁸⁹·•.').length);
  let head = t.slice(0, t.length - tail.length).replace(/([⁰¹²³⁴⁵⁶⁷⁸⁹]+)([A-Z][a-z]?)/g, (all, d: string, sym: string) => {
    if (isotopeMassOf(sym, Number(plain(d))) === null) throw new Error(`In “${text}”, ${all} is not an isotope Chemweave knows. A raised number before an element is its mass number, as in ⁷Li.`);
    return `[${plain(d)}${sym}]`;
  });
  if (!close && /[⁺⁻⁰¹²³⁴⁵⁶⁷⁸⁹]/.test(tail) && !head.startsWith('[')) head = `[${head}]`;
  // (a radical's dot next to the sign, [M]•+ or [M].+; one inside the charge, [M+H]1.5+ or 1·5+, is
  // kept, so it is refused rather than read as 15+)
  tail = plain(tail).replace(/[·•.]+(?=[+\-−]$)/, '').replace(/([+\-−])[·•.]+$/, '$1');
  t = head + tail;
  const s = t.replace(/[−–‐‑‒]/g, '-');
  // redos-ok: an adduct is at most MAX_ADDUCT_LENGTH characters (checked above)
  const m = /^\[?(\d*)M((?:[+-]\d*(?:\[\d+[A-Z][a-z]?\]|[A-Za-z])(?:\[\d+[A-Z][a-z]?\]|[A-Za-z0-9])*)*)\]?(\d*)([+-]?)$/.exec(s);
  if (!m) throw new Error(`“${text}” is not an adduct Chemweave can read. Write it like “[M+H]+”, “[M+Na]+” or “[M-H]-”.`);
  const n = m[1] ? Number(m[1]) : 1;
  // (no M at all, [0M+H]+, is no ion of the compound: refused rather than printed as M)
  if (n === 0) throw new Error(`In “${text}”, the number of M can't be 0. Write it like “[M+H]+” or “[2M+Na]+”.`);
  const parts: Adduct['parts'] = [];
  let ionCharge = 0;
  const written = m[4] ? (m[3] ? Number(m[3]) : 1) * (m[4] === '+' ? 1 : -1) : null, lost = { count: 0, others: 0 };
  const pieces = [...m[2].matchAll(/([+-])(\d*)((?:\[\d+[A-Z][a-z]?\]|[A-Za-z])(?:\[\d+[A-Z][a-z]?\]|[A-Za-z0-9])*)/g)];
  for (const p of pieces) {
    const n = p[2] ? Number(p[2]) : 1;
    if (p[1] === '-' && p[3] === 'TFA') lost.count += n; else lost.others += (p[1] === '+' ? n : -n) * partCharge(p[3]);
  }
  for (const p of pieces) {
    const sign = p[1] === '+' ? 1 : -1;
    const count = p[2] ? Number(p[2]) : 1;
    if (count === 0) throw new Error(`In “${text}”, “${p[1]}${p[2]}${p[3]}” adds or takes away none: leave it out, or write how many.`);
    // (TFA added, as in [M+TFA−H]−, is the acid; taken away from a TFA salt, its anion CF3CO2⁻, unless a proton is added too)
    const formula = p[3] === 'TFA' && sign < 0 && !lostTfaIsAcid(lost.count, lost.others, written) ? 'CF3CO2' : p[3];
    const mass = formulaMass(formula);
    if (mass === null) throw new Error(`"${p[3]}" in ${text} is not a formula Chemweave can weigh.`);
    parts.push({ sign, count, formula, mass });
    ionCharge += sign * count * partCharge(formula);
  }
  let z: number;
  if (written !== null) z = written;
  else if (m[3]) throw new Error(`Add + or − after the charge in ${text}.`);
  else z = ionCharge;
  const advice = /[•·.]/.test(text) ? '' : lostGroupAdvice(pieces.map((p) => ({ n: (p[1] === '+' ? 1 : -1) * Number(p[2] || 1), name: p[3] })), z);
  if (advice && z) throw new Error(`“${text}” ${advice}`);
  if (z === 0) throw new Error(`“${text}” has no charge. Write the charge after it, like “[M+H]+”.`);
  // (an isotope written back raised: [M+⁷Li]+)
  const up = (d: string) => d.replace(/\d/g, (c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(c)]);
  const body = parts.map((p) => `${p.sign > 0 ? '+' : '-'}${p.count > 1 ? p.count : ''}${p.formula.replace(/\[(\d+)([A-Z][a-z]?)\]/g, (_, d: string, sym: string) => up(d) + sym)}`).join('');
  const label = `[${n > 1 ? n : ''}M${body}]${Math.abs(z) > 1 ? Math.abs(z) : ''}${z > 0 ? '+' : '-'}`;
  return { n, parts, z, label };
}

/**
 * m/z of the ion, from the neutral molecule's monoisotopic mass. (RDKit's exact mass of a charged
 * molecule already allows for its missing or extra electrons: that molecule is its own ion, with
 * m/z = exact mass / |charge|.)
 */
export function ionMz(exactMass: number, adduct: Adduct | string): number {
  const a = typeof adduct === 'string' ? parseAdduct(adduct) : adduct;
  let m = a.n * exactMass;
  for (const p of a.parts) m += p.sign * p.count * p.mass;
  m -= a.z * ELECTRON;
  return m / Math.abs(a.z);
}

/** The adducts offered in lists, most used first. */
export const COMMON_ADDUCTS = ['[M+H]+', '[M+Na]+', '[M+K]+', '[M+NH4]+', '[M]+', '[M+2H]2+', '[2M+H]+', '[2M+Na]+', '[M+H-H2O]+', '[M-H]+',
  '[M-Cl]+', '[M-Br]+', '[M-I]+', '[M-BF4]+', '[M-PF6]+', '[M-OTf]+', '[M-OTs]+', '[M-NTf2]+', '[M-H]-', '[M+Cl]-', '[M+HCOO]-'];
