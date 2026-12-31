// Which halides of a complex typed with no square brackets are on its metal and which are ions beside it: Co(NH3)6Cl3 is hexaamminecobalt(III)
// chloride. One answer for the saved structure (species.ts), Expand Label (aloneGraph), Electron Count and Check Structure, worked out from the label
// as it is typed, before a reader takes its brackets off.

import { GROUP_LIKE, SYMBOLS, elementNumber, groupNumber, namedBipyridine } from './elements';
import { looseLigands } from './loose-ligands';
import { HIGHEST_STATE } from './metal-oxides';
import { NICKNAMES, writesOxidation } from './labels';
import { LIGANDS } from './ligands';

/** A complex and the ions beside it, [Co(NH3)5Cl]Cl2: `inner` Co(NH3)5Cl, `charge` 2, and Cl twice in `ions`. */
export interface Spheres { inner: string; charge: number; ions: string[] }

/** The Ligand Library's bipyridines, phenanthrolines and terpyridines by every name each has, terpy, tpy and terpyridine, with the places each takes on a metal. */
const DIIMINES: Readonly<Record<string, number>> = Object.fromEntries(LIGANDS.filter((l) => l.family === 'bipyridines' && !l.x).flatMap((l) => l.abbr.map((name) => [name, l.l])));
/** Whether a ligand is one of them, by any of its names. */
export const isDiimine = (name: string): boolean => Object.hasOwn(DIIMINES, name);
/** Neutral ligands, by the places each takes on a metal. */
const PLACES: Readonly<Record<string, number>> = {
  ...DIIMINES,
  NH3: 1, H2O: 1, OH2: 1, MeCN: 1, NCMe: 1, py: 1, CO: 1, DMSO: 1, dmso: 1, DMF: 1, THF: 1, MeOH: 1, en: 2, dien: 3,
};
/** Anions that stay on the metal where a halide after them doesn't, the NO2 of Co(NH3)5(NO2)Cl2. */
const HELD: ReadonlySet<string> = new Set(['NO2', 'ONO', 'NCS', 'SCN', 'N3', 'CN', 'OH']);
/** The charge of each ion that may be beside a complex. */
const IONS: Readonly<Record<string, number>> = { F: 1, Cl: 1, Br: 1, I: 1, NO3: 1, ClO4: 1, SO4: 2 };
/**
 * The metals with six places round them in such complexes, by the charges they have there; four round platinum(II) and palladium(II)
 * (C. E. Housecroft and A. G. Sharpe, Inorganic Chemistry, 5th ed., 2018, chs. 7, 12, 13 and 20 to 22).
 */
const CHARGES: Readonly<Record<string, readonly number[]>> = {
  Mg: [2], Al: [3], Ga: [3], Ti: [3], V: [2, 3], Cr: [2, 3], Mn: [2, 3], Fe: [2, 3], Co: [2, 3], Ni: [2], Cu: [2], Zn: [2], Cd: [2], Ru: [2, 3], Rh: [3], Os: [2, 3], Ir: [3], Pd: [2, 4], Pt: [2, 4],
};
/** Whether a metal is one of them. */
export const hasSixPlaces = (z: number): boolean => Object.hasOwn(CHARGES, SYMBOLS[z]);
/** Metals with no d electrons, known with six places only where ligands fill all of them, and those that keep six with 18 electrons or fewer. */
const MAIN: ReadonlySet<string> = new Set(['Mg', 'Al', 'Ga']), EARLY: ReadonlySet<string> = new Set(['Ti', 'V', 'Cr', 'Mn']);
const PART = /\(([A-Za-z\d]{1,13})\)(\d?)|(F|Cl|Br|I|SO4(?!\d))(?![a-z])(\d?)/y;

/** A label's metal and the parts after it, each with its count; null for any label with something else in it. */
function partsOf(label: string): { metal: string; parts: { name: string; n: number }[] } | null {
  const metal = /^[A-Z][a-z]?/.exec(label)?.[0], parts: { name: string; n: number }[] = [];
  if (!metal) return null;
  for (PART.lastIndex = metal.length; PART.lastIndex < label.length;) {
    const m = PART.exec(label), name = m?.[1] ?? m?.[3] ?? '', n = Number(m?.[2] || m?.[4] || 1);
    // (a count of 0 is no formula)
    if (!m || !n || !(Object.hasOwn(PLACES, name) || HELD.has(name) || Object.hasOwn(IONS, name))) { PART.lastIndex = 0; return null; }
    parts.push({ name, n });
  }
  PART.lastIndex = 0;
  return { metal, parts };
}

/**
 * The spheres of a label with more ligands than its metal has places for; 'ambiguous' where the text doesn't say which are bound, CoCl2(H2O)6 or
 * Pt(NH3)4Cl2Br2, or the metal isn't known for six places; null for any other label, one with square brackets or a charge included.
 * Halides written before the ligands are on the metal, as in RuCl2(PPh3)3 and CoCl2(py)4: only later ones are moved.
 */
export function outerSphere(label: string): Spheres | 'ambiguous' | null {
  if (label.length > 60 || NICKNAMES[label]) return null;
  const text = label.trim().normalize('NFKC'), plain = text.replace(/^(?:cis|trans|fac|mer)-/, ''), read = partsOf(looseLigands(namedBipyridine(plain))), z = read ? elementNumber(read.metal) : undefined;
  // (Co(I)(NH3)5Cl2: the (I) may be the metal's oxidation number)
  if (!read || !z || GROUP_LIKE.has(read.metal) || writesOxidation(plain, 0)) return null;
  const { metal, parts } = read, group = groupNumber(z) ?? 0;
  const count = (of: { name: string; n: number }[], each: (name: string) => number): number => of.reduce((s, p) => s + p.n * each(p.name), 0);
  const isIon = (p: { name: string }) => Object.hasOwn(IONS, p.name), fixed = parts.filter((p) => !isIon(p)), anions = parts.filter(isIon), carbonyl = fixed.some((p) => p.name === 'CO');
  const neutral = count(fixed, (n) => PLACES[n] ?? 0), places = count(fixed, (n) => PLACES[n] ?? 1), charge = places - neutral, state = charge + count(anions, (n) => IONS[n]);
  const held = fixed.filter((p) => HELD.has(p.name)).reduce((s, p) => s + p.n, 0), beside = count(anions, () => 1);
  if (!neutral || state > (HIGHEST_STATE[metal] ?? 2)) return null;
  // (four places round platinum(II) or palladium(II): [Pt(NH3)4]Cl2 and [Pt(terpy)Cl]Cl)
  const square = /^P[dt]$/.test(metal) && state === 2, room = square ? 4 : 6;
  if (places + beside <= room || (square && places < 3)) return null;
  // (platinum(II) with five ligands or more, Pt(NH3)5Cl2, is no complex it has)
  if (square && places > 4) return 'ambiguous';
  // (and more than 18 electrons: a seven-coordinate TaCl(CO)3(py)3 has just them. Titanium(III) to manganese(III) have six places with fewer too; so have magnesium and aluminum)
  if (!square && !(group > 3 && group < 13 && group + 2 * neutral + held + count(anions, (n) => IONS[n]) > 18) && !(EARLY.has(metal) && !carbonyl) && !MAIN.has(metal)) return null;
  const kept = room - places, last = parts.lastIndexOf(fixed[fixed.length - 1]), before = anions.filter((p) => parts.indexOf(p) < last), after = anions.filter((p) => !before.includes(p));
  if (!Object.hasOwn(CHARGES, metal) || !CHARGES[metal].includes(state) || kept < 0 || !after.length) return 'ambiguous';
  // (platinum(IV) and palladium(IV) have six; copper(II) and zinc with five ligands may have just those; a carbonyl of an early metal may be seven-coordinate; cis or trans says that some are bound)
  if ((!square && /^P[dt]$/.test(metal) && state !== 4) || (kept && (MAIN.has(metal) || /^(?:Cu|Zn|Cd)$/.test(metal))) || (carbonyl && (square || group < 8 || neutral === count(fixed, (n) => (n === 'CO' ? 1 : 0)))) || kept > (metal === 'Pt' ? 3 : 2) || (!kept && plain !== text)) return 'ambiguous';
  // those on the metal: the ones before the ligands, CoCl(NH3)5Cl2; or the first of one kind, or a halide before nitrates or perchlorates, Co(NH3)5Cl(NO3)2
  const halide = (p: { name: string }) => /^(?:F|Cl|Br|I)$/.test(p.name), [first, ...rest] = after;
  let bound: { name: string; n: number }[] = [], ions = after;
  if (before.length) {
    if (count(before, () => 1) !== kept) return 'ambiguous';
    bound = before;
  } else if (kept) {
    if (!halide(first) && first.name !== 'NO3') return 'ambiguous';
    if (rest.some((p) => p.name !== first.name) && !(first.n === kept && halide(first) && rest.every((p) => p.name === 'NO3' || p.name === 'ClO4'))) return 'ambiguous';
    const all = rest.every((p) => p.name === first.name) ? count(after, () => 1) : first.n;
    if (all < kept) return 'ambiguous';
    bound = [{ name: first.name, n: kept }];
    ions = [...(all > kept ? [{ name: first.name, n: all - kept }] : []), ...rest.filter((p) => p.name !== first.name)];
  }
  const written = (p: { name: string; n: number }) => `${halide(p) ? p.name : `(${p.name})`}${p.n > 1 ? p.n : ''}`;
  return { inner: `${metal}${[...fixed, ...bound].map(written).join('')}`, charge: count(ions, (n) => IONS[n]), ions: ions.flatMap((p) => Array<string>(p.n).fill(p.name)) };
}
