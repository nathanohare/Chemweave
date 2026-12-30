// Peaks that are not the compound's: the NMR solvent's residual and water peaks, and any shift table
// the user imported into the Knowledge Base (their own copy of a published impurity table). Check
// Data names extra peaks from these.

import { cellShiftRanges, isKbTable, type Cell, type KbColumn, type KbTable } from '../../kb/tables';
import type { CheckNucleus, KnownPeak } from './check';
import { bracketOfReference, headerParts, preambleEnd, preambleParts, reportHeader, reportHeaders, shiftsAfter, withoutLiteratureBrackets, withoutReference } from './frequency';
import { plainDigits } from './peak-details';
import { columnNames, endsInDeuterated, findSolvent, headerOnlyNames, impurityPlainNames, preferredSolvent } from './solvents';
import { subscriptFormula } from '../lab-calc';
import { prettyChem } from '../../kb/pretty';
import { trimChars } from '../../text/space-runs';

/** Residual 1H and 13C peaks and the water (HDO/H2O) peak of the common deuterated solvents, ppm
 *  ("NMR Chemical Shifts of Trace Impurities: Common Laboratory Solvents, Organics, and Gases in
 *  Deuterated Solvents Relevant to the Organometallic Chemist", Organometallics 2010, 29, 2176–2179,
 *  doi:10.1021/om100106e; "NMR Chemical Shifts of Common Laboratory Solvents as Trace Impurities",
 *  J. Org. Chem. 1997, 62, 7512–7515, doi:10.1021/jo971176v). */
const SOLVENT_PEAKS: Record<string, { h: string; c: string | null; water: string | null }> = {
  CDCl3: { h: '7.26', c: '77.16', water: '1.56' },
  'acetone-d6': { h: '2.05', c: '29.84, 206.26', water: '2.84' },
  'DMSO-d6': { h: '2.50', c: '39.52', water: '3.33' },
  C6D6: { h: '7.16', c: '128.06', water: '0.40' },
  CD3CN: { h: '1.94', c: '1.32, 118.26', water: '2.13' },
  CD3OD: { h: '3.31, 4.87 (OH)', c: '49.00', water: '4.87' },
  D2O: { h: '4.79', c: null, water: '4.79' },
  CD2Cl2: { h: '5.32', c: '53.84', water: '1.52' },
  'THF-d8': { h: '3.58, 1.72', c: '67.21, 25.31', water: '2.46' },
  'toluene-d8': { h: '7.09, 7.01, 6.97, 2.08', c: '137.48, 128.87, 127.96, 125.13, 20.43', water: '0.43' },
  'pyridine-d5': { h: '8.74, 7.58, 7.22', c: '150.35, 135.91, 123.87', water: null },
};

/** The names a column label or a solvent cell may give each solvent, as people write them (its
 *  deuterated name, its formula, and a plain name that is rarely an impurity's); matched as whole
 *  words, case aside. */
const SOLVENT_NAMES: Record<string, string[]> = columnNames();
/** Plain names that are also common impurities (chloroform, benzene, methanol, acetonitrile,
 *  dichloromethane, tetrahydrofuran): a solvent only in a cell of a column headed Solvent, never in a shift
 *  column's label or a column found by its contents, where they name the impurity. */
const PLAIN_NAMES: Record<string, string[]> = impurityPlainNames();

const isWordChar = (ch: string | undefined) => ch !== undefined && ((ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9'));
const norm = (t: string) => t.normalize('NFKC').replace(/[\u2010-\u2014\u2212]/g, '-').toLowerCase();
/** Whether text holds a name as a whole word (not inside a longer word), case aside. */
function holdsWord(text: string, name: string): boolean {
  // (NFKC: a label written with real subscripts, "1H CDCl₃", holds CDCl3; Unicode hyphens count as "-")
  const t = norm(text), n = norm(name);
  if (!n) return false;
  for (let i = t.indexOf(n); i >= 0; i = t.indexOf(n, i + 1)) {
    if (!isWordChar(t[i - 1]) && !isWordChar(t[i + n.length])) return true;
  }
  return false;
}
// (NFKC first: a name written with real subscripts, CDCl₃, is CDCl3)
const squash = (t: string) => t.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]/g, '');
/** Letters or digits outside ASCII left after NFKC ("CDCl3/水"). */
const nonAscii = (t: string) => /[^\x00-\x7f]/.test(norm(t).replace(/[^\p{L}\p{N}]/gu, ''));
/** The canonical key in SOLVENT_NAMES for a solvent name (subscripts, case and aliases aside), or
 *  null; `plain`: a plain name (PLAIN_NAMES) counts too; `dCell`: a header's MeOH and DCM count after a "d-" too, as in a table's cell "d-MeOH". */
function solventKey(solvent: string, plain = false, header = false, dCell = false): string | null {
  // (a name with letters outside A-Z left after NFKC, "CDCl3/水", is compared only as text, so a
  // mixture never squashes into its first solvent)
  if (nonAscii(solvent)) return null;
  const s = squash(solvent);
  if (!s) return null;
  const key = KEY_OF.get(s) ?? (plain ? PLAIN_KEY_OF.get(s) ?? null : null) ?? (header ? HEADER_KEY_OF.get(s) ?? null : null);
  if (key) return key;
  // (a "d-" before a solvent's name, "d-DMSO", "d-acetone", "d-benzene", is that deuterated solvent, as
  // looksDeuterated reads it, plain names too, and in a header MeOH and DCM: "(400 MHz, d-MeOH)"; outside review of PRs #1244 and #1269)
  // (with a count, "d6-acetone", only the solvent's own: "d1-methanol" is no CD3OD)
  const d = /^d(\d*)-\s{0,3}([a-z][a-z0-9]*)$/.exec(norm(solvent).trim());
  const k = d ? KEY_OF.get(d[2]) ?? PLAIN_KEY_OF.get(d[2]) ?? (header || dCell ? HEADER_KEY_OF.get(d[2]) ?? null : null) : null;
  return k && d && (!d[1] || Number(d[1]) === deuteriumCount(k)) ? k : null;
}
/** How many deuterium atoms a solvent's key (SOLVENT_NAMES's) names: "DMSO-d6" 6, "CD3OD" 4, "CDCl3" 1, "D2O" 2. */
function deuteriumCount(key: string): number {
  const named = /-d(\d+)$/.exec(key);
  if (named) return Number(named[1]);
  let n = 0;
  for (const m of key.matchAll(/D(\d*)/g)) n += m[1] ? Number(m[1]) : 1;
  return n;
}
/** Each squashed name's key, built once (the first solvent listing a name keeps it). */
function keysOf(lists: Record<string, string[]>): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, names] of Object.entries(lists)) for (const n of names) if (!out.has(squash(n))) out.set(squash(n), k);
  return out;
}
const KEY_OF = keysOf(SOLVENT_NAMES), PLAIN_KEY_OF = keysOf(PLAIN_NAMES), HEADER_KEY_OF = keysOf(headerOnlyNames());
/** The NMR solvent a name stands for (CDCl3, DMSO-d6 …: SOLVENT_NAMES's key), or null: chloroform-d,
 *  MeOD, dimethyl sulfoxide-d6, deuterium oxide and C5D5N as much as CDCl3; `plain`: a plain name that is also an
 *  impurity's (chloroform, methanol) counts too; `header`: and the short plain spellings of a header (MeOH, DCM). */
export const nmrSolventOf = (name: string, plain = false, header = false): string | null => solventKey(name, plain, header);

/** The note for a header that gives the solvent as plain acetone (the maintainer's decision, 2026-12). */
export const ACETONE_NOTE = 'The solvent is given as acetone, with no deuteration: acetone-d₆ was assumed. Check that this is what was meant.';
/** The note for a header that gives the solvent as methanol-d (one deuterium, CH3OD). */
export const ACETONE_D_NOTE = 'The solvent is given as acetone-d (one deuterium), which is read as acetone-d₆ ((CD₃)₂CO). Check whether acetone-d₆ was meant.';
export const METHANOL_D_NOTE = 'The solvent is given as methanol-d (one deuterium, CH₃OD), which is read as methanol-d₄ (CD₃OD). Check whether methanol-d₄ was meant.';
/** The note for a header that gives the solvent as DMSO-d (the maintainer's decision, 2026-12-16: read as DMSO-d6, as acetone-d is read as acetone-d6). */
export const DMSO_D_NOTE = 'The solvent is given as DMSO-d (one deuterium), which is read as DMSO-d₆ ((CD₃)₂SO). Check whether DMSO-d₆ was meant.';
/** The note for a bracketed header that gives the solvent as CHCl3, the formula of the protiated solvent (the
 *  maintainer's decision, 2026-12-16: read as CDCl3, the deuterated formula; isotopically modified compounds, IUPAC
 *  Nomenclature of Organic Chemistry, Section H, doi:10.1515/iupac.51.0015). */
export const CHCL3_NOTE = 'The solvent is given as CHCl₃ (undeuterated chloroform): CDCl₃ was assumed. Check that this is what was meant.';
/** The note for a bracketed header that gives the solvent as CHCl3-d, read as CDCl3 (chloroform-d) as CHCl3 is. */
export const CHCL3_D_NOTE = 'The solvent is given as CHCl₃-d, which is read as CDCl₃ (chloroform-d). Check whether CDCl₃ was meant.';

/** A solvent name that leaves the deuteration out or gives it wrong, which is read as the fully
 *  deuterated solvent all the same (the maintainer's decision, 2026-12): plain "acetone" and "acetone-d" are read as
 *  acetone-d6, "DMSO-d" as DMSO-d6, "methanol-d" (one D, CH3OD) as methanol-d4 (CD3OD), and, in a bracketed header
 *  only (`bracketed`), "CHCl3" (the protiated formula) as CDCl3. `note` says so, for the person
 *  to check; null for any other name (the word itself only, case and outer spaces aside: "acet-one" and
 *  "acetone." are no acetone, and `headerSolventOf` reads neither as a solvent). Every other plain name
 *  (chloroform, DMSO, benzene) is read as its deuterated solvent without a note. Only the header
 *  readers use this: a table or column never reads methanol-d. */
export function assumedDeuteration(name: string, bracketed = false): { solvent: string; note: string } | null {
  const s = norm(name).trim();
  if (s === 'acetone') return { solvent: 'acetone-d6', note: ACETONE_NOTE };
  if (s === 'acetone-d') return { solvent: 'acetone-d6', note: ACETONE_D_NOTE };
  if (s === 'dmso-d') return { solvent: 'DMSO-d6', note: DMSO_D_NOTE };
  if (s === 'methanol-d') return { solvent: 'CD3OD', note: METHANOL_D_NOTE };
  // (CHCl3 only in a bracketed spectrometer header, "(400 MHz, CHCl3)": in a preamble it is more likely an
  // eluent, and a table or column never reads it, as MeOH and DCM; the maintainer's decision, 2026-12-16)
  if (bracketed && s === 'chcl3') return { solvent: 'CDCl3', note: CHCL3_NOTE };
  if (bracketed && s === 'chcl3-d') return { solvent: 'CDCl3', note: CHCL3_D_NOTE };
  return null;
}
/** What a report's header names as its solvent. `solvent`: SOLVENT_NAMES's key (the deuterated solvent);
 *  `written`: the part of the header as the author wrote it; `plain`: it leaves the deuteration out (or
 *  gives it wrong), so `solvent` is the reading and not what was written; `note`: what to check. */
export interface HeaderSolvent { solvent: string; written: string; plain: boolean; note: string | null }
/** A part of a header as written: outer spaces, commas, colons and full stops off, and a bracket with no partner. */
function tidy(part: string): string {
  let t = part.trim().replace(/\s+/g, ' ').replace(/^[\s,;:.=]+/, '');
  // (the signs at the end taken off by a walk back, so a long run of them is read in linear time; outside review of PR #1290)
  let end = t.length;
  while (end > 0 && /[\s,;:.=]/.test(t[end - 1])) end--;
  t = t.slice(0, end);
  if (t.startsWith('(') && !t.includes(')')) t = t.slice(1).trim();
  if (t.endsWith(')') && !t.includes('(')) t = t.slice(0, -1).trim();
  // (each pair of brackets around the whole, "((CD3)2SO)", is no part of the name; a formula's own, "(CD3)2SO", stays.
  // Every bracket's partner is found in one pass, so deep nesting is read in one pass too)
  if (!t.startsWith('(') || !t.endsWith(')')) return t;
  const partner = new Map<number, number>(), open: number[] = [];
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '(') open.push(i);
    else if (t[i] === ')' && open.length) partner.set(open.pop()!, i);
  }
  let lo = 0, hi = t.length - 1;
  while (t[lo] === '(' && t[hi] === ')' && partner.get(lo) === hi) {
    lo++; hi--;
    while (lo <= hi && /\s/.test(t[lo])) lo++;
    while (hi >= lo && /\s/.test(t[hi])) hi--;
  }
  return t.slice(lo, hi + 1);
}
/** A lock in a bracket whose words are parted by commas, with a temperature, "25 °C", "298 K", "25.0 C", "rt", or none (withoutLocks). */
const LOCK_IN_BRACKET = /([([])(?:\s{0,3}(?:r\.?t\.?|(?:room|ambient)\s{1,3}temp(?:erature|\.)?|[-−+]?\d{1,3}(?:[.,]\d{1,2})?\s{0,3}(?:(?:[°º˚]|deg(?:rees?)?\.?)\s{0,2}[CF]|℃|℉|K|C))\s{0,3},)?\s{0,3}[^\s,;()[\]]{1,20}\s{0,3}(?:,\s{0,3}(?:r\.?t\.?|(?:room|ambient)\s{1,3}temp(?:erature|\.)?|[-−+]?\d{1,3}(?:[.,]\d{1,2})?\s{0,3}(?:(?:[°º˚]|deg(?:rees?)?\.?)\s{0,2}[CF]|℃|℉|K|C))\s{1,3}|,\s{0,3}(?:(?:r\.?t\.?|(?:room|ambient)\s{1,3}temp(?:erature|\.)?|[-−+]?\d{1,3}(?:[.,]\d{1,2})?\s{0,3}(?:(?:[°º˚]|deg(?:rees?)?\.?)\s{0,2}[CF]|℃|℉|K|C))\s{0,3},\s{0,3})?)(?:[a-z]{1,12}\.?\s{1,3})?lock(?:ed)?(?:\s{0,3}[,;][^()[\]]{0,40})?\s{0,3}(?=[)\]])/gi;
/** A bracket in a header's part that names the lock's solvent: "(CDCl3 lock)", "[D2O external lock]", "(D2O, lock)", "(CDCl3-lock)", "(CDCl3 locked)",
 *  "(CDCl3 lock, 25 °C)", "(CDCl3, 25 °C, lock)", with some words after it, "at 25 °C", one bracket more, "(298 K)", and a second solvent after that, "/ CD3OD"; [1] what is before it, [2] what is after it. */
const LOCK_BRACKET = /^(.*?)\s{0,3}[([](?:\s{0,3}(?:r\.?t\.?|(?:room|ambient)\s{1,3}temp(?:erature|\.)?|[-−+]?\d{1,3}(?:[.,]\d{1,2})?\s{0,3}(?:(?:[°º˚]|deg(?:rees?)?\.?)\s{0,2}[CF]|℃|℉|K|C))\s{0,3},)?\s{0,3}[^\s,;()[\]]{1,20}?(?:\s{0,3},\s{0,3}(?:r\.?t\.?|(?:room|ambient)\s{1,3}temp(?:erature|\.)?|[-−+]?\d{1,3}(?:[.,]\d{1,2})?\s{0,3}(?:(?:[°º˚]|deg(?:rees?)?\.?)\s{0,2}[CF]|℃|℉|K|C)))?(?:\s{0,3},\s{0,3}|\s{1,3}|-)(?:[a-z]{1,12}\.?\s{1,3})?lock(?:ed)?(?:\s{0,3}[,;][^()[\]]{0,40})?[)\]]((?:\s{0,3}[^\s()[\]][^()[\]]{0,60})?(?:\s{0,3}[([][^()[\]]{1,40}[)\]])?(?:\s{0,3}[/+:&][^()[\]]{0,60}|\s{1,3}(?:and|in)\s[^()[\]]{0,60})?)$/i;
/** The temperature or bracket straight after a lock's, "(298 K)" of "(CDCl3 lock) (298 K) / CD3OD", "at 25 °C (298 K)". */
const BRACKET_FIRST = /^(?:\s{0,3}at\s{1,3}[-−+]?\d{1,3}(?:[.,]\d{1,2})?\s{0,3}(?:[°º˚]\s{0,2}C|℃|K|C)(?![A-Za-z\d]))?(?:\s{0,3}[([][^()[\]]{1,40}[)\]])?/;
/** The lock's solvent as a part of its own, "acetone, CDCl3 lock". */
const LOCK_PART = /^\s{0,3}[^\s,;()[\]]{1,20}(?:\s{1,3}|-)(?:[a-z]{1,12}\.?\s{1,3})?(?:lock(?:ed)?|\(lock(?:ed)?\))\s{0,3}$/i;
/** Whether text names a solvent, deuterated or not. */
const isSolvent = (text: string): boolean => !!(solventKey(text, true, true) || assumedDeuteration(text, true) || preferredSolvent(text)) || (text.length <= 60 && PROTIATED_BESIDE.test(text));
/** A header's part with another solvent's lock in a bracket taken out: "acetone (CDCl3 lock)" is "acetone", and "acetone (CDCl3 lock) / CD3OD", with
 *  a second solvent of the sample's after it, "acetone / CD3OD"; null where there is none, or nothing before it names a solvent (`names`). `alone`: one solvent only, the first, or a deuterated one
 *  other than D2O after a plain one, "CD3OD", as a header with a frequency is read. */
export function withoutLock(part: string, names: (text: string) => boolean = isSolvent, alone = false): string | null {
  const m = LOCK_BRACKET.exec(part.trim()), own = m?.[1].trim();
  if (!m || !own || !names(own)) return null;
  const after = m[2].replace(BRACKET_FIRST, ''), joined = /^\s{0,3}(?:[/+:&]|and\s|in\s)\s{0,3}/i.exec(after);
  const second = joined ? after.slice(joined[0].length).trim() : '';
  if (!second || !names(second)) return own;
  if (alone) {
    // (only its name, without a ratio or a temperature, "CD3OD 9:1"; a capillary's or a reference's is no solvent of the sample)
    const other = withoutReference(second) === second && !/\b(?:capillary|insert|tube)\b/i.test(second) ? preferredSolvent(second) : null;
    return other && other.name !== 'D2O' && looksDeuterated(other.written) && !looksDeuterated(own) ? other.written : own;
  }
  return own + after;
}
/** The D2O a sample was shaken with to exchange its OH and NH, no solvent of the spectrum: "exchanges in D2O", "exchange
 *  checked with D2O", "exch. with D2O", "disappears on addition of D2O", "shaken with D2O", "D2O exchangeable", "D2O shake", "on D2O addition". */
const EXCHANGE = /(?:exch(?:ang[a-z]{0,8})?\.?|shak(?:en|ing)|(?:disappear|vanish)[a-z]{0,4})\s{1,3}(?:(?!and\s)[a-z]{1,12}\s{1,3}){0,2}(?:in|with|by|on|upon|of|after)\s{1,3}(?:[a-z]{1,12}\s{1,3}){0,2}D2O(?![A-Za-z\d])|addition\s{1,3}(?:of\s{1,3})?(?:(?:a|one|few|some|\d{1,2})\s{1,3}|drops?\s{1,3}(?:of\s{1,3})?){0,3}D2O(?![A-Za-z\d])|(in\s{1,3})?D2O[\s-]{1,3}(?:exch|shak|addition)[a-z]{0,8}/gi;
/** A text without its exchanges (EXCHANGE); "in D2O exchangeable protons are not seen" names the solvent. */
export const withoutExchange = (t: string): string => t.replace(EXCHANGE, (w: string, solvent?: string) => (solvent ? w : ' '));
/** A header's part up to where it turns to a reference (withoutReference), and with no lock's solvent after the sample's
 *  own (withoutLock). "sample (CDCl3 lock)", which names no other, keeps its bracket. */
const sampleOf = (part: string, alone = false): string => withoutReference(withoutLock(part, isSolvent, alone) ?? part);
/** What is dissolved in a sample's solvent as often as it is the solvent: water and acids. */
const ADDITIVE = /^(?:H2O|water|TFA|CF3CO2H|CF3COOH|AcOH|CH3CO2H|CH3COOH|H2SO4|(?:trifluoroacetic|acetic|formic)\s{1,3}acid)$/i;
/** A percentage without its "v/v", "10% v/v CH2Cl2", whose slash parts no two solvents. */
const perVolume = (part: string): string => part.replace(/(%|\d)\s{0,3}\(?(?:v\/v|w\/w|w\/v|vol\.?|by\s{1,3}volume)\)?(?![A-Za-z])/gi, '$1');
/** Whether a part of a header is a solvent and no more than how much of it there is or what is in it: "acetone", "0.1 M in CH2Cl2", "neat",
 *  "CH2Cl2 (0.5 mL)", "0.1 M CH2Cl2", "90% H2O / 10% D2O"; not one with other words, "water suppression", "TFA as external standard", nor CFCl3, the 19F reference. */
function whollySolvent(given: string): boolean {
  // (its temperature is no amount: "water (25 °C)")
  const part = given.replace(/\s{0,3}\(\s{0,3}(?:r\.?t\.?|(?:room|ambient)\s{1,3}temp(?:erature|\.)?|[-−+]?\d{1,3}(?:[.,]\d{1,2})?\s{0,3}(?:(?:[°º˚]|deg(?:rees?)?\.?)\s{0,2}[CF]|℃|℉|K|C))\s{0,3}\)\s{0,3}$/i, '');
  const t = perVolume(part.trim()).replace(/^.{0,40}\sin\s{1,3}/i, '').replace(/\s{0,3}\([^()]{0,30}\)$/, '').replace(/^[\d.]{1,8}\s{0,3}(?:m?M|[mµμu][Ll])\s{1,3}/, '').replace(/\s{1,3}[\d.]{1,8}\s{0,3}(?:m?M|[mµμu][Ll])$/, '').trim();
  if (!t || t.length > 60 || /^CFCl3$/i.test(t) || withoutReference(part) !== part) return false;
  // (an acid or water with an amount, "5% TFA", "0.1 M water", is dissolved in the lock's solvent)
  if ((/^\d/.test(part.trim()) || t !== part.trim()) && ADDITIVE.test(t.replace(/^[\d.]{1,8}\s{0,3}%\s{0,3}/, ''))) return false;
  return !!(solventKey(t, true, true) || assumedDeuteration(t, true)) || PROTIATED_BESIDE.exec(t)?.[0] === t || onlySolvents(t, true);
}
/** The parts of a header with the lock's own left out, "CDCl3 lock", where another names a solvent. */
export const withoutLockParts = (parts: string[]): string[] => (parts.some((p) => LOCK_PART.test(p)) && parts.some((p) => !LOCK_PART.test(p) && whollySolvent(p)) ? parts.filter((p) => !LOCK_PART.test(p)) : parts);
/** The parts of a header read for the sample's solvent only (withoutLockParts, sampleOf). */
export const samplesOf = (parts: string[]): string[] => withoutLockParts(parts).map((p) => sampleOf(p));
/** Text with each solvent named as a lock taken out: "C6D6 lock", "CDCl3 external lock", "D2O-locked", "C6D6 for lock", "(D2O, lock)", "(D2O, 25 °C, lock)". */
export const withoutLocks = (text: string): string => text.replace(/(?=[^\s,;()[\]\d]{0,20}\d)[^\s,;()[\]]{1,20}?(?:\s{1,3}|-)(?:(?:external|ext\.?|insert|coaxial|deuterium|internal|for|as)\s{1,3}){0,2}\(?lock(?:ed)?(?![A-Za-z])/gi, ' ')
  .replace(LOCK_IN_BRACKET, '$1');
/** Whether text names a solvent with no deuterium, "CH2Cl2", "neat". */
export const namesProtiated = (text: string): boolean => PROTIATED_BESIDE.test(text);
/** The solvent a report header names, from the text before and after its frequency (`bracketed`: they are the contents of a bracketed spectrometer header, where MeOH and DCM name a solvent too), "(acetone, 400 MHz)"
 *  or "(400 MHz, acetone)": the first part (split at commas and semicolons) that is a deuterated solvent
 *  ("(400 MHz, acetone, CDCl3)" is CDCl3), else the first that is a plain name, with the note of
 *  `assumedDeuteration` where it applies; null when it names none. */
export function headerSolventOf(before: string, after: string, bracketed = false, protiated = false): HeaderSolvent | null {
  // (a part is read only up to where it turns to a reference, a lock or a standard: "CHCl3 + D2O ref. TMS" is "CHCl3 +
  // D2O", "external reference CDCl3", "CDCl3 capillary" and "CDCl3 in capillary" name no solvent of the sample;
  // withoutReference. Split at commas outside brackets, so "external reference (TMS, CDCl3)" is one part: headerParts)
  const parts = samplesOf(headerParts(`${before},${after}`).map((part) => part.replace(/^\s*(?:in|using|with)\s+/i, '')));
  // (a deuterated name first; then, in a bracketed header only, a part that holds a solvent among other words or several
  // solvents, "CDCl3 + D2O", "10% CD3OD in CDCl3", "CDCl3 with 0.03% TMS": only the solvent is written unless the part
  // is nothing but solvents and their ratios, so a plain name in another part never beats it; then a plain name.
  // `protiated`: the report is of a nucleus run in a protiated solvent, 2H: CHCl3 is then no CDCl3)
  for (const pass of ['deuterated', 'mixture', 'plain'] as const) {
    if (pass === 'mixture' && !bracketed) continue;
    for (const part of parts) {
      const written = tidy(part);
      if (pass === 'mixture') {
        // (CHCl3 in a mixture, "CHCl3 + D2O", is CDCl3, with the note, as on its own; but beside another deuterated
        // solvent, "CD3OD + CHCl3", that one is the solvent read, and the mixture is written as it is)
        if (!protiated && holdsChcl3(part)) return { solvent: 'CDCl3', written, plain: true, note: holdsWord(part, 'CHCl3-d') || D_CHCL3.test(part) ? CHCL3_D_NOTE : CHCL3_NOTE };
        if (solventKey(part.trim(), true, true)) continue;
        const mixed = preferredSolvent(written);
        if (mixed && looksDeuterated(mixed.written)) return { solvent: mixed.name, written: onlySolvents(written) ? written : mixed.written, plain: false, note: null };
        continue;
      }
      const deuterated = pass === 'deuterated';
      const a = assumedDeuteration(part, bracketed && !protiated);
      if (a) { if (!deuterated) return { solvent: a.solvent, written, plain: true, note: a.note }; continue; }
      // (MeOH and DCM name a solvent only inside a bracketed spectrometer header, "(400 MHz, MeOH)", not in a preamble, where they are an eluent)
      const k = solventKey(part.trim(), true, bracketed);
      // (acetone spelled any other way, "acet-one", is no solvent here: its deuteration is only assumed for the word itself)
      if (k === 'acetone-d6' && squash(part) === 'acetone') continue;
      if (k && looksDeuterated(written) === deuterated) return { solvent: k, written, plain: !deuterated, note: null };
    }
  }
  return null;
}
/** CHCl3 written with its d before it, "d-CHCl3". */
const D_CHCL3 = /(?:^|[^A-Za-z\d])d-CHCl3/i;
/** Whether a part of a header holds CHCl3 among other solvents or words ("CHCl3 + D2O"), as a word of its own, and
 *  no deuterated solvent but D2O (the maintainer's decision, 2026-12-16: CHCl3 with D2O is CDCl3; "CD3OD + CHCl3" is
 *  read as CD3OD). */
function holdsChcl3(part: string): boolean {
  if (!(/[+/:&]|\band\b/i.test(part) && holdsWord(part, 'CHCl3') && !holdsWord(part, 'CDCl3'))) return false;
  // (CHCl3-d is deuterated itself)
  if (holdsWord(part, 'CHCl3-d') || D_CHCL3.test(part)) return true;
  const rest = part.replace(/CHCl3/gi, ' '), other = preferredSolvent(rest, false);
  if (other?.name !== 'D2O') return !other || !looksDeuterated(other.written);
  // (with D2O and another deuterated solvent, "D2O + CD3OD + CHCl3", it is none either)
  const third = preferredSolvent(`${rest.slice(0, other.start)} ${rest.slice(other.end)}`, false);
  return !third || third.name === 'D2O' || !looksDeuterated(third.written);
}
/** Whether a part of a header is nothing but solvents, their ratios and the signs between them ("CDCl3 + D2O", "CDCl3/CD3OD 9:1", "CD3OD in CDCl3 (1:1)"); `protiated`: one with no deuterium counts too, "H2O/D2O 9:1". */
function onlySolvents(part: string, protiated = false): boolean {
  const pieces = perVolume(part).replace(/\(\s{0,3}[\d:.]{1,12}\s{0,3}\)/g, ' ').split(/[+/:&,]|\band\b|\bin\b/i).map((x) => x.trim().replace(/^[\d.]{1,8}\s{0,3}(?:%|v\/v|\bparts?\b)?\s{0,3}/i, '').replace(/\s{1,3}[\d:.]{1,8}$/, '').trim()).filter(Boolean);
  return pieces.length > 0 && pieces.length <= 8 && pieces.every((x) => !!solventKey(x, true, true) || x.toLowerCase().replace(/[^a-z0-9]/g, '') === 'chcl3' || (protiated && PROTIATED_BESIDE.exec(x)?.[0] === x));
}
/** The solvent a whole report names, as the header readers of Check NMR Data and the SI Project both
 *  read it: the bracketed header's ("(400 MHz, CDCl3)", `reportHeader`) when it names one; else a part of the
 *  preamble (after the last "NMR" label, before the first δ, shift or colon) that is a solvent's name on its own
 *  ("1H NMR, 400 MHz, acetone, δ …", "1H NMR (methanol-d) (400 MHz) δ …"); else a header after the shifts. null
 *  when it names none. */
export function reportSolvent(text: string): HeaderSolvent | null {
  // (the D2O a sample was shaken with, "(400 MHz, DMSO, D2O exchange)", is the solvent only where nothing else is named)
  const own = withoutExchange(text);
  return (own === text ? null : solventRead(own)) ?? solventRead(text);
}
/** What the short headers read last name: a paper writes the same "(400 MHz, CDCl3)" before every compound's list. */
const headersRead = new Map<string, HeaderSolvent | null>();
function repeatedHeader(before: string, after: string, protiated: boolean): HeaderSolvent | null {
  if (before.length + after.length > 200) return headerSolventOf(before, after, true, protiated);
  const key = `${protiated ? 1 : 0}${before}\0,${after}`;
  let got = headersRead.get(key);
  if (got === undefined) {
    if (headersRead.size >= 100) headersRead.clear();
    headersRead.set(key, (got = headerSolventOf(before, after, true, protiated)));
  }
  return got && { ...got };
}
function solventRead(text: string): HeaderSolvent | null {
  const heads = reportHeaders(text);
  const early = heads.find((h) => !h.late);
  // (a report of 2H, run in a protiated solvent: its CHCl3 is no CDCl3)
  const label = /(?:^|[^\w])(\d{1,3}[A-Z][a-z]?)[\s-]{0,3}(?:\{[^{}]{0,40}\})?[\s\-‐‑–—−]{0,3}NMR/.exec(plainDigits(text));
  const protiated = !!label && label[1] === '2H';
  const fromEarly = early ? repeatedHeader(early.before, early.after, protiated) : null;
  if (fromEarly) return fromEarly;
  // (a literature comparison's bracket in the preamble names no solvent of this sample: "1H NMR; cf. lit. (300 MHz, acetone); δ")
  let pre = withoutLiteratureBrackets(text.slice(0, preambleEnd(text)));
  // (the header was read above and names no solvent: what is inside it is not read again, "(400 MHz, (acetone))")
  if (early && early.index < pre.length) pre = pre.slice(0, early.index) + ',' + pre.slice(early.index + early.length);
  let start = 0;
  for (let m = /NMR/gi.exec(pre); m; m = /NMR/gi.exec(pre.slice(start))) start += m.index + 3;
  // (the brackets' contents as parts of their own at any depth, "(acetone)", "((CD3)2CO, 25 °C)", "(CDCl3 (0.03% TMS))",
  // but not a formula's, "(CD3)2SO", nor a reference's, "external reference (TMS, CDCl3)" (preambleParts; outside review
  // of PR #1282); a frequency in a part of its own is no solvent)
  // (a part whose reference is cut out of its bracket, "sample (CDCl3, TMS ref.)" → "sample (CDCl3)", is split again, so
  // the solvent left in the bracket is a part of its own; outside review of PR #1315)
  const all = preambleParts(pre.slice(start)).map((p) => p.replace(/^\s*(?:in|using|with)\s+/i, ''));
  const parts = withoutLockParts(all).map((p) => {
    const kept = sampleOf(p, true);
    return kept === p ? p : preambleParts(kept).join(',');
  }).join(',');
  const fromParts = headerSolventOf(parts, '', false, protiated);
  if (fromParts) return fromParts;
  // (beside a lock, a part that is nothing but solvents is the sample's with no frequency too, "(C6D6 lock, 90% H2O / 10% D2O)")
  if (all.some((p) => LOCK_PART.test(p))) for (const part of samplesOf(headerParts(parts))) {
    if (LOCK_PART.test(part)) continue;
    const written = tidy(part), mixed = onlySolvents(written, true) ? preferredSolvent(written) : null;
    if (mixed && looksDeuterated(mixed.written)) return { solvent: mixed.name, written, plain: false, note: null };
  }
  // (CHCl3 in a bracket of its own that holds no frequency, "2H NMR (CHCl3) δ …": a bracketed header too; not one before the label)
  if (!protiated) {
    let n = 0;
    const after = pre.slice(start);
    for (const m of after.matchAll(/\(([^()]{1,80})\)/g)) {
      if (++n > 20) break;
      // (not a reference's bracket, "external reference (TMS, CHCl3)")
      if (bracketOfReference(after, m.index)) continue;
      const strip = (x: string) => withoutReference(x.replace(/^\s*(?:in|using|with)\s+/i, ''));
      const part = m[1].split(/[,;]/).map(strip).find((x) => assumedDeuteration(x, true)?.solvent === 'CDCl3' && !/[+/:&]/.test(x));
      if (part) return { solvent: 'CDCl3', written: tidy(part), plain: true, note: assumedDeuteration(part, true)!.note };
    }
  }
  // (else a solvent's usual name anywhere in the early header, "(400 MHz, DMSO/acetone)": a later bracket never overrides it)
  // (not a reference's, "acetone, locked on CDCl3", "acetone (external reference CDCl3)")
  const named = early ? preferredSolvent(samplesOf(headerParts(`${early.before},${early.after}`)).join(' ')) : null;
  if (named) return { solvent: named.name, written: named.written, plain: !looksDeuterated(named.written), note: null };
  // (else, in a 1H or 13C report, a deuterated solvent named as the standard itself, "(400 MHz, CDCl3 as internal
  // standard)": the sample is in it, as nothing else is named)
  const own = !label || label[1] === '1H' || label[1] === '13C';
  const asStandard = own ? solventAsStandard(early ? `${early.before},${early.after}` : '') ?? solventAsStandard(pre.slice(start)) : null;
  if (asStandard) return asStandard;
  const late = heads.find((h) => h.late);
  if (!late) return null;
  return headerSolventOf(late.before, late.after, true, protiated) ?? (own ? solventAsStandard(`${late.before},${late.after}`) : null);
}
/** What makes the compound before it the internal standard or reference, "CDCl3 as internal standard", "residual CD3OD as an
 *  internal reference"; not "as external reference", kept outside the sample. */
const AS_STANDARD = /\sas\s{1,3}(?:an?\s{1,3}|the\s{1,3})?(?:(?:internal|int\.?)\s{1,3}(?:standard|std|reference|ref)|standard|reference)(?![A-Za-z])/i;
/** A solvent with no deuterium written in the header beside the standard, "H2O, CD3OD as internal standard", or a sample with
 *  none, "neat": the sample is not in the standard. */
const PROTIATED_BESIDE = /(?:^|[^A-Za-z\d])(?:neat|H2O|water|CH3OH|CHCl3|CH2Cl2|CH3CN|MeCN|\(CH3\)2SO|CCl4|C6H6|C6H5F|C6H5Cl|PhF|PhCl|DME|CS2|CFCl3|SO2|H2SO4|TFA|CF3CO2H|CF3COOH|trifluoroacetic\s{1,3}acid|AcOH|CH3CO2H|CH3COOH|acetic\s{1,3}acid|formic\s{1,3}acid|dioxane|ethanol|EtOH|iPrOH|isopropanol|DMF|DMA|NMP|hexanes?|pentane|heptane|cyclohexane|Et2O|ether|EtOAc|ethyl\s{1,3}acetate|HFIP|TFE|DCE|(?:acetone|THF|toluene|benzene|MeOH|methanol|DCM|chloroform|pyridine)(?!-?d\d|-?\[))(?![A-Za-z\d])/i;
/** The protiated form of the standard's own solvent, which is no other solvent: "residual CHCl3 in CDCl3". */
const RESIDUAL_FORM = /(?:residual\s{1,3}(?:CHCl3|CH2Cl2|CHDCl2|CH3OH|CH3CN|H2O|water)|(?:CHCl3|CH3OH|CH2Cl2|CH3CN|H2O)(?=\s{1,3}in\s))/gi;
/** A bracket that gives only how much of the standard there is, "C6D6 (0.05%) as internal standard": the sample is not in it. */
const AMOUNT_ONLY = /^\s{0,3}(?:ca\.?\s{0,3}|~\s{0,3})?[\d.,]{1,10}\s{0,3}(?:(?:wt|vol|mol)?\s{0,3}%|m?M|mmol|[mµu]?L|mg|equiv|drops?)(?:\s{0,3}(?:v\/v|w\/w|w\/v))?\s{0,3}$/;
/** What stands between the standard's name and "as": "used", "residual peak"; read at the end of the text. */
const BEFORE_AS = /\s(?:used|employed|serving|acting|taken|chosen|set|solvent|residual|peaks?|signals?|resonances?)$/i;
/** The solvent of a sample whose header names one only with its internal standard (AS_STANDARD), or null: the one named after
 *  the standard, "C6D6 as internal standard in CDCl3", else the deuterated solvent that is the standard itself, "CDCl3 as
 *  internal standard", "CDCl3 (0.03% TMS) as internal standard", when no other solvent is named. */
function solventAsStandard(header: string): HeaderSolvent | null {
  const m = AS_STANDARD.exec(header);
  if (!m) return null;
  const after = preferredSolvent(withoutReference(headerParts(header.slice(m.index + m[0].length, m.index + m[0].length + 200))[0]));
  if (after) return { solvent: after.name, written: after.written, plain: !looksDeuterated(after.written), note: null };
  // (only the end of what stands before is read, so a long header costs one short pass)
  let upTo = header.slice(Math.max(0, m.index - 200), m.index).trimEnd();
  // bounded: at most eight words and brackets are taken off
  for (let n = 0; n < 8; n++) {
    const word = BEFORE_AS.exec(upTo);
    if (word) { upTo = upTo.slice(0, word.index).trimEnd(); continue; }
    // (a bracket after the name, "(7.26 ppm)", "(0.03% TMS)"; a formula's own, "(CD3)2SO", never ends it)
    const bracket = /\s{0,3}\(([^()]{0,60})\)$/.exec(upTo);
    if (!bracket) break;
    if (AMOUNT_ONLY.test(bracket[1]) || findSolvent(bracket[1])) return null;
    upTo = upTo.slice(0, bracket.index).trimEnd();
  }
  if (!endsInDeuterated(upTo) || PROTIATED_BESIDE.test(header.replace(RESIDUAL_FORM, ' '))) return null;
  // (the last solvent named before "as", "10% D2O/CD3OD as internal standard")
  const last = upTo.slice(-60);
  let found: ReturnType<typeof findSolvent> = null;
  // bounded: each turn starts after the solvent found before, in at most 60 characters
  for (let from = 0; from < last.length;) { const f = findSolvent(last.slice(from)); if (!f) break; found = f; from += Math.max(f.end, 1); }
  return found ? { solvent: found.name, written: found.written, plain: false, note: null } : null;
}
/** The names of a solvent as asked for: its own list when it is one of the solvents above (`plain`:
 *  with its plain name). */
function namesOf(solvent: string, plain = false): string[] {
  const k = solventKey(solvent, true);
  if (k) return [...SOLVENT_NAMES[k], ...(plain ? PLAIN_NAMES[k] ?? [] : [])];
  const t = solvent.trim();
  return norm(t).trim() ? [t] : [];
}
/** A solvent name compared as text: subscripts, Unicode hyphens, case and outer spaces aside (any script). */
const asText = (t: string) => norm(t).trim();
/** Whether a column's label names one of the solvents (a column of one solvent's shifts). */
// (also a plain name with a note of its deuterium count after it, "1H benzene (d6)", as looksDeuterated reads one;
// outside review of PR #1244)
export const namesSolvent = (label: string) => Object.values(SOLVENT_NAMES).some((names) => names.some((n) => holdsWord(label, n))) || notedAfter(norm(label)) !== null;

/** The value in `values` (a column headed Solvent) naming the same NMR solvent as `wanted`
 *  (subscripts, case and aliases aside, plain names too), or null. */
export function matchSolvent(values: string[], wanted: string): string | null {
  const key = (v: string) => solventKey(v, true) ?? asText(v);
  const w = key(wanted);
  if (!w) return null;
  // (the spelling asked for when the table has it, so CDCl₃ stays CDCl₃ beside CDCl3)
  return values.find((v) => typeof v === 'string' && v.trim() === wanted.trim()) ?? values.find((v) => typeof v === 'string' && key(v) === w) ?? null;
}

/** Whether a column heading names the solvent or medium ("Solvent", "NMR Solvent", "Deuterated
 *  solvent", "Solvent name", "Medium", not "Solvent class" or "Solvent-free"). */
export function isSolventHeading(label: unknown): boolean {
  return typeof label === 'string' && /^(nmr\s+|deuterated\s+)?(solvents?|medium|media)(\s+(names?|used))?(\s*\([^)]*\))?$/i.test(label.normalize('NFKC').trim());
}

/** Whether a cell names one of the NMR solvents by a deuterated name or formula (not a plain name). */
export const isNmrSolventName = (v: unknown): boolean => typeof v === 'string' && solventKey(v) !== null && looksDeuterated(v);
/**
 * Whether a column's cells are all NMR solvents: at least half of them deuterated names, the rest plain names of the same solvents
 * ("DMSO" beside CDCl3 and CD3OD). Cells that say there is none ("-", "n/a") count for nothing. A list with more
 * plain names than deuterated ones (acetone, ethyl acetate, water (D2O)) is one of impurities.
 */
export function listsNmrSolvents(cells: readonly string[]): boolean {
  const said = cells.filter((v) => /[\p{L}\p{N}]/u.test(v) && !/^\W*(?:n\/?a|n\.\s?[ad]\.|nd|none|not (?:applicable|available|given|reported))\W*$/i.test(v.trim()));
  const deuterated = said.filter(looksDeuterated).length;
  return deuterated > 0 && deuterated * 2 >= said.length && (deuterated === said.length || said.every((v) => looksDeuterated(v) || solventKey(v, true) !== null));
}
/** A name that says it is deuterated (CDCl3, DMSO-d6, C6D6, [D8]THF, MeOD, D2O, Chloroform-d), not a
 *  plain name that also names an impurity (acetone, toluene, THF). */
export function looksDeuterated(v: string): boolean {
  const n = norm(v);
  if (/(?:^|[^a-z0-9])d\d+-|(?:^|[^a-z0-9])d-chloroform(?![a-z])|cd|c\d+d\d|[\s-]d\d*\b|\[d\d*\]|deuter|meod|^d2o$|\bd2o\b/.test(n)) return true;
  // (a note of the deuterium count after the name, "acetone (d6)", "THF(d8)", "acetone_d6", when the whole is a solvent's name)
  if (notedAfter(n)) return true;
  // (a "d-" before a solvent's plain name, "d-acetone", "d-DMSO", "1H (d-CHCl3)", but not "D-glucose")
  // (every word tried, not only the first that looks like one: "1H (product(d), acetone(d6))", "1H recorded THF(d8)";
  // each from the start of a word only, so a long run of letters is read in one pass; outside review of PR #1244)
  // (a "d6-" with its count is said deuterated above; and the space allowed after the "-" is the one solventKey allows)
  const before = /(?:^|[^a-z0-9])d-\s{0,3}([a-z][a-z0-9]*)/g;
  for (let m: RegExpExecArray | null; (m = before.exec(n));) if (D_PREFIXED.has(m[1]) || solventKey(m[1], true) !== null) return true;
  return false;
}
/** The solvent (SOLVENT_NAMES's key) that a word of `n` (normalized) names with a note of its deuterium count after
 *  it, "benzene (d6)", "THF(d8)", "acetone_d6", or null. Every word is tried, each from its start only. */
function notedAfter(n: string): string | null {
  const after = /(?:^|[^a-z0-9])([a-z][a-z0-9]*)[\s_]*[([_]?d(\d*)[)\]]?(?![a-z0-9])/g;
  for (let m: RegExpExecArray | null; (m = after.exec(n));) {
    const k = KEY_OF.get(squash(`${m[1]}d${m[2]}`));
    if (k) return k;
  }
  return null;
}
/** The plain names of solvents that a "d-" in front of makes the deuterated solvent. */
const D_PREFIXED = new Set(['chloroform', 'chcl3', 'dmso', 'dimethylsulfoxide', 'acetone', 'benzene', 'methanol', 'meoh', 'dichloromethane', 'dcm', 'acetonitrile', 'mecn', 'thf', 'tetrahydrofuran', 'toluene', 'pyridine', 'nitromethane']);

/**
 * The best column headed Solvent or Medium among `ok` ones: one whose cells name NMR solvents
 * first, then one after the first column, then a plain Solvent heading over Medium or one with a
 * note in brackets. So a later "Medium" column never overrides an earlier "Solvent" one.
 */
export function bestSolventHeading(t: { columns: KbColumn[]; rows: Record<string, Cell>[] }, ok: (c: KbColumn, k: number) => boolean): { col: KbColumn; k: number } | undefined {
  let best: { col: KbColumn; k: number; score: number } | undefined;
  t.columns.forEach((col, k) => {
    if (!ok(col, k) || !isSolventHeading(col.label)) return;
    const label = String(col.label).normalize('NFKC').trim();
    // (a column after the first beats the first, which may list the compounds, unless the first
    // holds deuterated names; then a plain Solvent heading beats Medium or one with a note in brackets)
    const score = (t.rows.some((r) => isNmrSolventName(r[col.key])) ? 4 : 0) + (k > 0 ? 2 : 0) + (/^(medium|media)\b|\(/i.test(label) ? 0 : 1);
    if (!best || score > best.score) best = { col, k, score };
  });
  return best && { col: best.col, k: best.k };
}

// (a range's two ends, "7.40−7.28", not a negative second shift)
const nums = (c: Cell | undefined) => (c === undefined || c === null ? [] : cellShiftRanges(c).flatMap(([lo, hi]) => (lo === hi ? [lo] : [lo, hi])));

/** Solvent and impurity peaks for a solvent (case-insensitive name, as a peak list writes it).
 *  imported: the Knowledge Base's imported tables (JSON) or null. */
export async function knownPeaks(solvent: string, nuc: CheckNucleus, imported: string | null = null): Promise<KnownPeak[]> {
  const key = solventKey(solvent, true) ?? solvent;
  const out: KnownPeak[] = [];
  const row = Object.hasOwn(SOLVENT_PEAKS, key) ? SOLVENT_PEAKS[key] : undefined;
  if (row) {
    for (const v of nums(nuc === '1H' ? row.h : row.c)) out.push({ name: `Residual ${subscriptFormula(key)}`, shift: v });
    if (nuc === '1H') for (const v of nums(row.water)) out.push({ name: 'Water', shift: v });
  }
  out.push(...importedPeaks(imported, key, nuc));
  return out;
}

/**
 * The Knowledge Base's imported tables as Check Data uses them: their JSON, and a note when some or
 * all of them can't be read, so a peak they would name is not taken for one nothing explains.
 */
export async function importedForCheck(read: (() => Promise<string | null>) | undefined): Promise<{ json: string | null; note: string }> {
  const note = (what: string, where = 'them') => `${what} could not be read, so a peak in ${where} is not named here.`;
  let json: string | null = null;
  try {
    json = (await read?.()) ?? null;
    if (!json?.trim()) return { json: null, note: '' };
    const list = JSON.parse(json) as unknown;
    if (!Array.isArray(list)) throw new Error('not a list of tables');
    const good = list.filter(isKbTable), bad = list.length - good.length;
    return bad ? { json: JSON.stringify(good), note: list.length === 1 ? note('The table you imported into the Knowledge Base', 'it') : note(`${bad} of the ${list.length} tables you imported into the Knowledge Base`) } : { json, note: '' };
  } catch {
    return { json: null, note: note('The tables you imported into the Knowledge Base') };
  }
}

/**
 * A table's column of solvents, which its rows are for: one whose header is only solvent or
 * medium ("Solvent", "NMR Solvent", "Solvent name", "Medium", not "Solvent class" or
 * "Solvent-free"; `headed` when it is after the first column, so it filters rows also beside
 * columns per solvent, while a first column so headed may be the compounds' names); or else a column after the first that holds this solvent's name, under a
 * header that doesn't say it holds compounds. The first column, where the compounds' names are,
 * counts only by its header: a table of acetone, THF and toluene as impurities is never one.
 */
function solventColumn(t: KbTable, sameSolvent: (v: Cell | undefined) => boolean): { col: KbColumn; headed: boolean } | undefined {
  const headed = bestSolventHeading(t, (c) => !c.shift);
  if (headed) return { col: headed.col, headed: headed.k > 0 };
  const label = (c: KbColumn) => (typeof c.label === 'string' ? c.label.normalize('NFKC') : '');
  const other = t.columns.find((c, k) => k > 0 && !c.shift && !/compound|impurit|substance|\bname\b|analyte|species|chemical|reagent|formula|smiles|\bcas\b|inchi|note|remark|comment|reference|source/i.test(label(c)) && t.rows.some((r) => sameSolvent(r[c.key])));
  return other ? { col: other, headed: false } : undefined;
}

/** An impurity's name from its shift column's label, without the nucleus, unit or "chemical shift"
 *  ("13C Acetone", "1H NMR: Acetone (ppm)" -> Acetone), or '' when the label names nothing else
 *  ("Chemical shift, 1H (ppm)"). */
function columnName(c: KbColumn, columns: readonly KbColumn[] = []): string {
  if (typeof c.label !== 'string') return '';
  // (a heading the table has twice is numbered when it is imported, "1H (2)": the number names nothing. A table
  // imported before that was kept with it: one with nothing but the number left to name it)
  const own = c.label, first = own.replace(/ \(\d{1,4}\)$/, '');
  if (c.heading === undefined && first !== own && columns.some((x) => typeof x.label === 'string' && x.label.toLowerCase() === first.toLowerCase()) && !headingName(first)) return '';
  return headingName(typeof c.heading === 'string' ? c.heading : own);
}

/** What a shift column's heading names besides the nucleus, the unit and "chemical shift" (columnName). */
function headingName(heading: string): string {
  let l = trimChars(heading.normalize('NFKC')
    .replace(/\(\s*ppm\s*\)|\/\s*ppm|\bppm\b|\b(?:chemical\s+)?shifts?\b|\bnmr\b|δ\s*[HC]?\b|δ|\b1H\b|\b13C\b/gi, ' ')
    .replace(/\(\s*\)/g, ' ').replace(/\s+/g, ' '), ' :,;-–/').trim();
  const outer = /^\((.*)\)$/.exec(l);
  if (outer && !/[()]/.test(outer[1])) l = outer[1].trim();
  return /[\p{L}\p{N}]/u.test(l) ? l : '';
}

/** Peaks from imported tables: every column marked as a shift of this nucleus. A table with a
 *  column naming solvents gives only the rows for this solvent (or a column per solvent: only that
 *  column). The row's first column names it, with real subscripts. */
export function importedPeaks(json: string | null, solvent: string, nuc: CheckNucleus): KnownPeak[] {
  if (!json) return [];
  let tables: KbTable[];
  try { tables = JSON.parse(json) as KbTable[]; } catch { return []; }
  if (!Array.isArray(tables)) return [];
  const out: KnownPeak[] = [];
  const names = namesOf(solvent);
  // (a cell with letters outside A-Z, "CDCl3/水", is compared only as text, as in solventKey)
  // (and a "d-" name, "d-DMSO", "d-acetone", that solventKey reads as this solvent: isNmrSolventName calls it one, so its rows count)
  const wanted = solventKey(solvent, true);
  const same = (list: string[], plain: boolean) => (v: Cell | undefined) => typeof v === 'string' && (list.some((n) => asText(n) === asText(v) || (!!squash(n) && !nonAscii(v) && squash(n) === squash(v))) || (wanted !== null && solventKey(v, plain, false, true) === wanted));
  // (in a column headed Solvent a plain name, Chloroform, is the solvent; in a column found by its
  // contents only a deuterated name or formula is, so a column of impurities is never taken for one)
  const sameSolvent = same(names, false), sameHeaded = same(namesOf(solvent, true), true);
  for (const t of tables) {
    if (!t || !Array.isArray(t.rows) || !Array.isArray(t.columns)) continue;
    const shiftCols = t.columns.filter((c) => c.shift === nuc);
    if (!shiftCols.length) continue;
    // a column per solvent ("CDCl3", "1H DMSO", "(CD3)2SO" ...): use only this solvent's. A table with
    // none for this solvent gives nothing (never another solvent's shifts) when its columns name
    // solvents, or when it has two or more of this nucleus (one per solvent, by names not known here)
    // and no column of solvents for its rows
    const solventCol = solventColumn(t, sameSolvent);
    // (a first column of NMR solvents: a row per solvent, so the shift columns are impurities, "13C
    // C5D5N" pyridine's, never this solvent's. A Solvent column after the first, beside "1H CDCl3" and
    // "1H DMSO-d6", leaves those columns per solvent)
    // (a later Solvent column is a row per solvent too when no shift column names a deuterated
    // solvent: "Source, Solvent, 1H Acetone, 1H Toluene")
    // (and so is a later one whose shift columns name no deuterated solvent: "Source, Solvent, 1H
    // Acetone, 1H Water" beside CDCl3 rows is impurities, acetone among them; "1H CDCl3, 1H DMSO-d6"
    // beside them is a column per solvent. Plain names in the labels, "1H Chloroform", stay impurities)
    const labelsPerSolvent = solventCol?.col !== t.columns[0] && shiftCols.some((c) => typeof c.label === 'string' && namesSolvent(c.label) && looksDeuterated(c.label));
    const rowsBySolvent = !!solventCol && t.rows.some((r) => isNmrSolventName(r?.[solventCol.col.key])) && !labelsPerSolvent;
    // (a label with a note of the count after a plain name, "1H benzene (d6)", is this solvent's column too, as namesSolvent reads it)
    const perSolvent = rowsBySolvent ? [] : shiftCols.filter((c) => typeof c.label === 'string' && (names.some((n) => holdsWord(c.label, n)) || (wanted !== null && notedAfter(norm(c.label)) === wanted)));
    // (a plain name, Chloroform, is the solvent only in a column after the first headed Solvent: a
    // first column so headed may list the impurities, Chloroform among them)
    // (a first column so headed counts only deuterated names: acetone or toluene there are impurities)
    const inCol = solventCol?.headed && isSolventHeading(solventCol.col.label) ? sameHeaded
      : solventCol?.col === t.columns[0] ? (v: Cell | undefined) => sameSolvent(v) && typeof v === 'string' && looksDeuterated(v) : sameSolvent;
    // (shift columns naming other solvents: a table per solvent with none for this one, unless its
    // column of solvents holds NMR solvents, so its shift columns are impurities, "13C C5D5N" pyridine's)
    if (!perSolvent.length && ((shiftCols.length > 1 && !solventCol) || labelsPerSolvent || (!rowsBySolvent && shiftCols.some((c) => typeof c.label === 'string' && namesSolvent(c.label))))) continue;
    const cols = perSolvent.length ? perSolvent : shiftCols;
    const nameKey = t.columns[0]?.key;
    // (rows by solvent with a column of names, "Solvent, Impurity, 1H": the row's name beside its solvent)
    const nameCol = rowsBySolvent ? t.columns.find((c) => !c.shift && c !== solventCol?.col) : undefined;
    const rowName = (r: KbTable['rows'][number]) => { const v = nameCol ? r[nameCol.key] : undefined; return typeof v === 'string' && v.trim() ? v : undefined; };
    for (const r of t.rows) {
      // (a column headed Solvent says which rows are for this solvent, also beside columns per solvent)
      if (solventCol && (solventCol.headed || !perSolvent.length) && !inCol(r[solventCol.col.key])) continue;
      // (the name with its formulas written properly, CH₂Cl₂ not CH2Cl2, as the Knowledge Base shows it)
      // (rows by solvent: each peak is the impurity its column names, "13C Acetone" -> Acetone)
      for (const c of cols) for (const v of nums(r[c.key])) out.push({ name: prettyChem(rowsBySolvent ? (columnName(c, t.columns) || String(rowName(r) ?? t.title)) : String(r[nameKey] ?? t.title)), shift: v });
    }
  }
  return out;
}

/** The residual peaks of a solvent (for referencing a measured spectrum). */
export function residualPeaks(solvent: string, nuc: CheckNucleus): number[] {
  const key = solventKey(solvent, true) ?? solvent;
  const row = Object.hasOwn(SOLVENT_PEAKS, key) ? SOLVENT_PEAKS[key] : undefined;
  if (!row) return [];
  const cell = nuc === '1H' ? row.h : row.c;
  // methanol-d4's OH (4.87) moves; reference to the CHD2 line
  return nums(cell === null ? null : cell.replace(/[\d.]+\s*\(OH\)/, ''));
}

/** Whether the one shift in a bracket is no measured one: its solvent's own, which the spectrum was referenced to, "(CDCl3, δ 77.16)", a standard's at 0, "(DSS, δ 0.0)", or a literature value, "(δ 25.6, lit.)". */
function onlyReference(before: string, after: string, /** The report's nucleus where the bracket is the only place with a shift: the other nucleus's peak is no reference then, "1H NMR (CD3CN, δ 1.32) (400 MHz)". */ alone: CheckNucleus | null): boolean {
  const shifts = [...after.matchAll(/(?:^|[^\w.])([-−]?\d{1,3}(?:\.\d{1,4})?)/g)].map((m) => m[1]);
  if (shifts.length !== 1) return false;
  if (/(?:^|[^A-Za-z])calibrated(?![A-Za-z])/i.test(before) || /,?\s?(?:lit|literature|ref|reference)\.?\s?$/i.test(after)) return true;
  const v = Number(shifts[0].replace('−', '-'));
  if (Math.abs(v) <= 0.05 && /(?:^|[^A-Za-z])(?:std|standards?|TMS|DSS|TSP|Me4Si)(?![A-Za-z])/i.test(`${before} ${after}`)) return true;
  const named = preferredSolvent(`${before} ${after}`);
  // (77.0, 77.16 and 77.23 are all printed for CDCl3)
  return !!named && (!(alone === '1H' && v < 15) && residualPeaks(named.name, '13C').some((x) => Math.abs(x - v) <= 0.3) || (v < 15 && alone !== '13C' && residualPeaks(named.name, '1H').some((x) => Math.abs(x - v) <= 0.03)));
}
/** A report without the 0.00 of what it says it was referenced to, "referenced to TMS (0.00)", not a compound's own "C–TMS (0.0)" (as many characters). */
const withoutTmsZero = (text: string): string => text.replace(/(\b(?:[Rr]ef(?![A-Za-df-z])[a-z]{0,8}\.?|[Cc]alibrated|[Rr]elative|[Ss]tandard|vs\.?|against)[^()\d;]{0,30}[^\w\-‐-―](?:TMS|DSS|TSP|Me4Si|SiMe4|[Tt]etramethylsilane)\s{0,3})(\(\s{0,3}(?:δ\s{0,3}[CH]?\s{0,3}=?\s{0,3})?0[.,]0{1,8}(?:\s{0,3}ppm)?\s{0,3}\))/g, (_m, words: string, shift: string) => words + ' '.repeat(shift.length));
/** A heading's reference with its shift, where the list has a δ of its own after it: "ref. δ 77.16; δ", "(ref. δ 77.16) δ", "referenced to CDCl3 (δ 77.16); δ", "ref. CDCl3, δ 77.16; δ". Not a peak with its details, "ref. CD3CN δ 1.20 (t, 3H)". */
const HEAD_REFERENCE = /(NMR[^δ]{0,120}?[\s,;(])((?:ref(?:\.|erenced?)?|calibrated|internal\s{1,3}standard)[\s:]{1,3}(?:[^\s,;:δ()[\]]{1,20}(?:\s{1,3}|,\s{0,3}(?=δ))){0,6}\(?)δ\s{0,3}(?:[HC]\s{0,3})?(?:=\s{0,3})?(\d{1,3}\.\d{1,3})((?:\s{0,3}ppm)?\s{0,3}(?:\)|\((?!\s{0,3}(?:br\.?\s{0,3})?[sdtqm]{1,5}\s{0,3}[,)]|[^()δ]{0,18}\d\s?[HC](?![\w]))[^()δ]{1,20}\))?\s{0,3}[;,:.)]?\s{0,3})(?=δ)/gi;
/** A report without the shift its heading says it was referenced to: a solvent's own, or a standard's 0 (as many characters; the heading's own closing bracket stays). */
export const withoutHeadReference = (text: string): string => text.replace(HEAD_REFERENCE, (all, before: string, words: string, shift: string, rest: string) => {
  const v = Number(shift), zero = /(?:^|[^A-Za-z])(?:TMS|DSS|TSP|Me4Si|SiMe4|tetramethylsilane|H3PO4|CFCl3)(?![A-Za-z])/i.test(words), named = preferredSolvent(words);
  const own = (solvent: string): boolean => residualPeaks(solvent, '13C').some((x) => Math.abs(x - v) <= 0.3) || residualPeaks(solvent, '1H').some((x) => Math.abs(x - v) <= 0.03);
  if (!(zero ? v <= 0.05 : named ? own(named.name) : v <= 0.05 || Object.keys(SOLVENT_PEAKS).some(own))) return all;
  // (the brackets the reference opened close with it: any more are the heading's)
  let open = words.endsWith('(') ? 1 : 0;
  const kept = [...rest].map((ch) => (ch === '(' ? (open++, ' ') : ch === ')' && open-- <= 0 && !before.endsWith('(') ? ')' : ' ')).join('');
  return before + ' '.repeat(all.length - before.length - rest.length) + kept;
});
/**
 * A report without a reference's or literature's shift in a bracket before its header's, "13C NMR (CDCl3, δ 77.16) (101 MHz)",
 * and without the literature value beside a measured one there, "(δ 25.6, lit. 25.4)" (as many characters). One reader for
 * Check NMR Data and the SI Project.
 */
export function withoutEarlyReference(report: string): string {
  const text = withoutHeadReference(withoutTmsZero(report));
  // The remaining rule needs a δ and its closing parenthesis before the header.
  if (!/δ[^()δ]{0,300}\)/.test(text)) return text;
  const head = reportHeader(text);
  if (!head || head.late) return text;
  const early = text.slice(0, head.index), m = /\(([^()δ]{0,60})(δ[^()]{1,300})\)\s{0,3}$/.exec(early.slice(-380));
  if (!m) return text;
  const start = Math.max(0, early.length - 380) + m.index, end = start + m[0].length;
  // (the nearest heading's, "1H NMR (CDCl3). 13C NMR (CDCl3, δ 7.26) (101 MHz)")
  const nucleus = [...plainDigits(early.slice(-380)).matchAll(/(13C|1H)(?:\{[^{}]{0,20}\})?[\s\-‐-―−]{0,3}NMR/g)].pop()?.[1] as CheckNucleus | undefined;
  const listed = shiftsAfter(text.slice(head.index + head.length)), alone = nucleus && !listed ? nucleus : null;
  // (the one shift of a bracket before a list of its own is what the spectrum was referenced to, "13C NMR (D2O, δ 67.4) (101 MHz): 171.4, 60.5")
  const own = onlyReference(m[1], m[2], alone) || (listed && (/(?:^|[^A-Za-z])(?:ref|dioxane)/i.test(m[1]) || !!preferredSolvent(m[1])) && /^δ\s{0,3}[CH]?\s{0,3}=?\s{0,3}[-−]?\d{1,3}\.\d{1,3}\s{0,3}(?:ppm\s{0,3})?$/.test(m[2])) ? ' '.repeat(m[0].length) : m[0].replace(/[,;]\s?(?:cf\.?\s?)?lit(?:\.|erature)[^()]{0,40}(?=\))/i, (x) => ' '.repeat(x.length));
  return text.slice(0, start) + own + text.slice(end);
}
