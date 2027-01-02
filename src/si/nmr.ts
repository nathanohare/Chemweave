// Reading NMR peak reports (as pasted from MestReNova) for the checks, the ways a report writes
// its solvent, and the solvent and impurity peaks a reported peak may be. The same rules as Chem
// SI Assistant (core/nmr_parse.py, solvents.py, impurities.py), so both give the same warnings.
//
//   "1H NMR (400 MHz, CDCl3) δ 7.36 – 7.29 (m, 5H), 6.52 (d, J = 7.9 Hz, 1H), 2.08 (s, 3H)"
//   "13C NMR (101 MHz, CDCl3) δ 171.2, 138.6, 128.9 (2C), 162.3 (d, J = 247 Hz)"
//
// Best-effort readings: anything unexpected is simply not counted, and the checks that use
// them say they are approximate.
//
// Solvent and impurity shifts: "NMR Chemical Shifts of Trace Impurities:
// Common Laboratory Solvents, Organics, and Gases in Deuterated Solvents Relevant to the
// Organometallic Chemist", Organometallics 2010, 29, 2176–2179. Only ¹H singlets are listed (a
// reported singlet at exactly one of these shifts is suspicious) and only distinctive ¹³C peaks.

// ---------------------------------------------------------------- solvents
import { markFloat } from './pyjson';
import { SYMBOLS } from '../chem/elements';
import { after, notAfter } from '../regex-behind';
import { LIST_END, decimalCommas } from '../chem/nmr/decimal-comma';
import { bracketCloses, bracketStop, peakCount, peakMultiplicity, plainDelta, plainDigits, plainJSpaces, plainMinus } from '../chem/nmr/peak-details';
import { J_LABEL, J_SPACE, J_VALUE, withoutUncertainties } from '../chem/nmr/j-label';
import { gluedCarbon, labeledCarbon, listAfterHeading, LABEL_JUST_BEFORE, LITERATURE_SQUARE, MAX_CARBON, plainHeading, NAMES_COMPOUND, locantsEnd, largeShift, withoutLaterLiterature, withoutLiteratureShifts, conditionsToColon, PEAK_DETAILS_START, bracketOfReference, headerParts, isCondition, isCarbonCondition, lastNumberEnd, listStartsAt, preambleEnd, reportFrequency, referenceAt, reportHeader, withoutFrequencies, withoutLiteratureBrackets, withoutLiteratureList, withoutHeadingNote, withoutOutsideReferences, withoutReference, carbonCountAt, labelNumberAt, isCitedPeak, shiftsAfter, temperatureTwice, withoutDecimalRatios, withoutRatios, withoutDelays, isAcidity } from '../chem/nmr/frequency';
import { leftOutAt, longNumberNote, standsAsShift, shortenLongNumbers, tooManyDigits, type LongNumber } from '../chem/nmr/long-numbers';
import { bareNumbers, withoutRangeLabels, withoutRangeNotes, holdsAnotherShift, isShiftList, unreadGroups, outsideBrackets, withJoinedLabels, withoutGroupLabels, withoutShiftLabels, plainReport, withRoundBrackets } from '../chem/nmr/shift-labels';
import { namesProtiated, nmrSolventOf, reportSolvent, samplesOf, withoutEarlyReference, withoutExchange, withoutLock, withoutLockParts, withoutLocks } from '../chem/nmr/known-peaks';
import { ALIASES, SOLVENT_NAMES, plainChars, findSolvent, plainSolvent, preferredSolvent } from '../chem/nmr/solvents';

export { SOLVENT_NAMES, findSolvent, plainSolvent };

/** The usual name of a solvent typed on its own ("cdcl3" → "CDCl3"); the text (trimmed) if it isn't one. */
export function canonicalSolvent(t: string): string {
  // (remembered per text, as SI Assistant's lru_cache: the check asks for every table row at every peak)
  let got = canonicalSeen.get(t);
  if (got === undefined) {
    got = ALIASES.get(plainSolvent(t)) ?? t.trim();
    if (canonicalSeen.size >= 1024) canonicalSeen.clear();
    canonicalSeen.set(t, got);
  }
  return got;
}
const canonicalSeen = new Map<string, string>();

/** "CDCl3" → "CDCl₃" for messages. */
export const prettySolvent = (name: string): string => name.replace(after(/(\d+)/g, /[A-Za-z]/), (d) => [...d].map((c) => String.fromCharCode(0x2080 + Number(c))).join(''));

// ---------------------------------------------------------------- peak reports

export interface Peak {
  /** δ, or the start of a range. */
  shift: number;
  /** The end of a range ("7.36 – 7.29"), else null. */
  end: number | null;
  /** What was in the brackets: "m, 5H" / "d, J = 8.3 Hz, 1H" / "2C". */
  details: string;
  /** Whether the next peak's brackets are its too: 4.32 in "4.32 and 4.22 (2 × s, 9H, rotamers)". */
  shared?: true;
}
// (the part that is a multiplicity wherever it stands, as Check NMR Data reads it: "(9H, s)", "(2H, d,
// J = 8 Hz)", "(1H, broad s)" is "br s"; with none, '')
export const multiplicity = (p: Peak): string => peakMultiplicity(p.details);
export const integration = (p: Peak): number | null => peakCount(p.details, 'H');

const num = (t: string): number => Number(t.replace('−', '-'));

/** The spectrometer frequency a report gives ("400 MHz"), or null: its header's, else one written before the
 *  first shift, never a later one ("(cf. lit. 300 MHz, acetone)"). */
export function frequency(text: string): number | null {
  const f = reportFrequency(text);
  return f === null ? null : Number(f);
}

/** The usual name of the solvent a report names, or '': the header's ("(400 MHz, acetone)", read as
 *  Check NMR Data reads it, plain names too) first, else the one `namedSolvent` finds. */
export const solventOf = (text: string, header = headerSolvent(text)): string => header?.name ?? namedSolvent(text)?.name ?? '';

/** A solvent of the preamble that belongs to a literature comparison, up to its comma: "cf. lit. CD3OD,"; the sample's own in "in accord with lit. in CDCl3:". */
const LITERATURE_PART = /\b(?:cf\.?(?:\s{0,3}lit\.?)?|compare)\s{1,3}(?:in\s{1,3})?[^\s,;:.()δ]{1,30}(?=\s{0,3}[,;])|\bcf\.?\s{0,3}lit\.?\s{1,3}(?:in\s{1,3})?[^\s,;:.()δ]{1,30}(?=\s{0,3}:?$)|\b(?:cf|lit|compare)\.?\s{1,3}(?:in\s{1,3})?[^\s,;:.()δ]{1,30}(?=\s{0,3}:$)/gi;

/** The solvent a report names when its header names none: one named in the header's text and the preamble before the first shift,
 *  "1H NMR (400 MHz) 10% CD3OD in CDCl3 δ 7.26" or "10% [D4]-methanol in CDCl3" (the one after "in"); else the first deuterated one, or the first named, in the
 *  rest of the text, outside the brackets of a peak ("exchanges in D2O") and before a literature comparison ("lit. in DMSO-d6"). The
 *  "in" rule is for the preamble only (outside review of PRs #1262 and #1269). One reader for the SI Project checks and the spectrum
 *  pages. */
export function namedSolvent(text: string): { name: string; written: string } | null {
  const t = plainChars(text);
  const head = reportHeader(t), end = preambleEnd(t);
  // (each part of the header and the preamble read only up to where it turns to a reference, as the header's own reader
  // reads it: "2H NMR (61 MHz, CDCl3 capillary)" names no solvent of the sample; outside review of PR #1282)
  // (never a literature comparison's bracket in the preamble, "cf. lit. (300 MHz, acetone)", as Check NMR Data reads it)
  // (a lock's solvent in the header, "CH2Cl2 (C6D6 lock)", was looked at with the header's own parts)
  const lead = withoutLiteratureBrackets(t.slice(0, end + (t[end] === ':' ? 1 : 0)))
    .replace(LITERATURE_PART, (part, at: number, all: string) => (all[at + part.length] === ':' && /\b(?:accord|accordance|agreement|agrees?|consistent)\s{1,3}with\s{1,3}(?:the\s{1,3}|that\s{1,3}(?:in|of)\s{1,3}(?:the\s{1,3})?)?$/i.test(all.slice(Math.max(0, at - 44), at)) ? part : ' '));
  // (one in the text before it is the sample's only where no other solvent is named, "CDCl3 lock. 1H NMR (400 MHz)")
  const named = (text: string) => samplesOf(headerParts(withoutExchange(`${head ? `${head.before}, ${head.after}, ` : ''}${text}`))).join(', ');
  const where = named(withoutLocks(lead));
  const lit = t.search(/(?:^|[^A-Za-z])(?:lit|cf|compare|literature)\b/i);
  // (the rest only up to a reference kept outside the sample, "external reference (TMS, CDCl3)", "CDCl3 capillary": after
  // "TMS as internal standard in CDCl3" or "referenced to TMS in CDCl3" the solvent named is the sample's; cut before a
  // formula's brackets are read past, "CDCl3 (capillary)")
  // (each reference taken out only to the end of its own bracket, part or sentence, so the text after it is still read and
  // a peak's bracket stays closed: withoutOutsideReferences; outside review of PR #1290)
  // (and a compound named as the standard, "C6D6 as internal standard", is no solvent of the sample, though what follows
  // it may be, "TMS as internal standard in CDCl3"; outside review of PR #1315)
  // (nor one named as the external one, "CDCl3 as the external reference", "C6D6 (0.5 mL) used as external lock": its name goes
  // with the reference)
  const rest = withoutExchange(withoutOutsideReferences(withoutLocks(lit < 0 ? t : t.slice(0, lit)).replace(/[^\s,;()[\]]{1,40}\s{1,3}(?:\([^()]{0,40}\)\s{1,3})?(?:(?:used|added|sealed|solution|employed|signal|peak)\s{1,3}){0,2}as\s{1,3}(?:(?:an?|the)\s{1,3})?(?=external\s)/gi, ' '))).replace(/(\d)\s{0,3}(?:ppm\s{0,3})?\((?:[^()]|\([^()]*\))*\)/g, '$1 ')
    .replace(/[^\s,;()[\]]{1,40}\s{1,3}(?:(?:used|added|employed|signal|peak)\s{1,3}){0,2}as\s{1,3}(?:(?:an?|the)\s{1,3})?internal\s{1,3}(?:standard|reference)/gi, ' ');
  return preferredSolvent(where) ?? (namesProtiated(withoutLocks(where)) ? null : preferredSolvent(named(lead))) ?? preferredSolvent(rest, false);
}

/** The solvent the report's header names, "(400 MHz, CDCl3)" or "(acetone, 400MHz)", read as Check NMR Data
 *  reads it (`reportSolvent`: only the header before the first shift, or a solvent on its own before it): `name`,
 *  the deuterated solvent's usual name; `written`, the solvent as the author wrote it; `plain`, whether the
 *  deuteration was left out or wrong, so `name` is the reading; and the note for a name that leaves out the
 *  deuteration of acetone or gives methanol one D (the maintainer's decision, 2026-12); null when the header
 *  names none. The plain names (chloroform, benzene) read as their deuterated solvent only here, where the
 *  header names the solvent: elsewhere in a report acetone or benzene is more likely an impurity. */
export function headerSolvent(text: string): { name: string; written: string; plain: boolean; note: string | null } | null {
  const found = reportSolvent(plainChars(text));
  return found ? { name: found.solvent, written: found.written, plain: found.plain, note: found.note } : null;
}
/** The first part of the report's header that names no frequency, shift unit, temperature, concentration, time or
 *  reference, as written ("CHCl3" in "(61 MHz, CHCl3)", "(61 MHz, 0.1 M, in CHCl3, ref. CDCl3)" and "2H NMR (CHCl3) δ
 *  7.26"), whether it is a known solvent or not; '' when there is none. For a report of a nucleus run in a protiated
 *  solvent, whose solvent is not read as a deuterated one: the first named, never a deuterated reference after it. */
export function headerWritten(text: string): string {
  // (an amount in a bracket inside the solvent's own, "(61 MHz, CHCl3 (CH2Cl2 (0.5 mL)))", is taken out first: a header is read
  // with one bracket inside its own)
  const t = plainChars(text).replace(/\s{0,3}\(([^()]{1,30})\)(?=[^()]{0,60}\)[^()]{0,60}\))/g, (all, y: string) => (NUMBER_UNIT.test(y.trim()) ? '' : all));
  const head = reportHeader(t);
  // (a comma between digits is a locant's, "1,2-dichloroethane", not a part's end)
  // (each part read up to where it turns to a reference, "CHCl3 ref. TMS" (withoutReference), with no amount in brackets
  // after it, "CH3OH (0.5 mL)", and as the solvent in its brackets when what is before them names none, "sample (CHCl3)")
  // (split at commas outside brackets only, so a reference's bracket stays with its word: "external reference (TMS, CDCl3)")
  const partsOf = (inside: string) => withoutLockParts(headerParts(inside.replace(/(\d),(?=\d)/g, '$1\u0001')).map((x) => x.replace(/\u0001/g, ','))).map((x) => cleanPart(x))
    // (what the TMS is in, "0.03% TMS in CHCl3", "0.03% TMS (v/v) in CHCl3", "1% TMS/CHCl3")
    .map((x) => x.replace(/^(?:(?:δ|𝛿)\s{0,3})?(?:[\d.,]{1,8}\s{0,3}(?:vol|wt)?\.?\s{0,3}%\s{0,3}(?:\(?[vw]\/[vw]\)?\s{0,3})?)?TMS\s{0,3}(?:\(?[vw]\/[vw]\)?\s{0,3})?(?:\/\s{0,3}|in\s{1,3})(?=\S)/i, ''))
    // (a condition written after a δ, "δ 25 °C", is no solvent either)
    .filter((x) => x && !isShiftUnit(x) && !NUMBER_UNIT.test(x) && !NUMBER_UNIT.test(x.replace(/^(?:δ|𝛿)\s{0,3}/, '')) && !ISOTOPE.test(plainDigits(x)) && !/NMR/i.test(x) && !/^(?:(?:(?:δ|𝛿)\s{0,3})?(?:[\d.,]{1,8}\s{0,3}(?:vol|wt)?\.?\s{0,3}%\s{0,3}(?:\(?[vw]\/[vw]\)?\s{0,3})?)?TMS|r\.?t\.?|room\s+temp)(?![a-z])/i.test(x));
  const firstPart = (inside: string): string | undefined => partsOf(inside)[0];
  if (head) return firstPart(`${head.before},${head.after}`) ?? '';
  // (a bracket with no frequency in the preamble, "2H NMR (CHCl3) δ 7.26": its contents, when it names a solvent, by a
  // deuterated or a plain name ("chloroform", "MeOH"), or a formula; "(major isomer)" is none. A bracket around the
  // whole, "((CH3)2SO)", is read whole, so its formula's own brackets stay)
  // (read from after the NMR label and its colon, so a solvent in the label's own part is read: "2H NMR: CHCl3, 61 MHz",
  // "2H NMR in CHCl3"; outside review of PR #1315)
  const end = preambleEnd(t), label = /NMR\s{0,3}:?/i.exec(t);
  let n = 0;
  // (never a literature comparison's bracket, "2H NMR; cf. lit. (61 MHz, CHCl3); δ 7.26", as Check NMR Data reads it)
  const pre = withoutLiteratureBrackets(t.slice(label ? label.index + label[0].length : 0, end));
  for (const b of pre.matchAll(/\(((?:[^()]|\([^()]{0,40}\)){1,80})\)/g)) {
    if (++n > 20) break;
    // (not a reference's bracket, "external reference (TMS, CDCl3)"; outside review of PR #1282)
    if (bracketOfReference(pre, b.index)) continue;
    const part = firstPart(b[1]);
    if (part && solventLike(part)) return part;
  }
  // (else the preamble's own parts, outside brackets, "2H NMR, 61 MHz, CHCl3, external reference (TMS, CDCl3)": the
  // first that is a known solvent, else the first that is a formula and nothing else, never the reference's (cleanPart);
  // of "X in Y", Y: "sample 3b in CHCl3" is CHCl3. A compound, "3a-d5", "Me3Si derivative", an instrument, "Bruker
  // AV400", or a setting, "D1 = 2 s", is none; outside review of PR #1290)
  // (Y of "X in Y" read first, so "of 3b in CHCl3" is CHCl3; then the first that is a known solvent or a formula, in the
  // order written: "CHCl3, CDCl3" is CHCl3; outside review of PR #1315)
  const found = partsOf(withoutFrequencies(pre)).map(afterIn).filter((x) => !/^(?:of|for)\s/i.test(x));
  return found.find((x) => knownSolvent(x) || onlyFormulas(x)) ?? '';
}
/** What a part of a preamble names after its last "in": "sample 3b in CHCl3" → "CHCl3"; else the part. In one pass, so a
 *  long part with many "in" is read in linear time (outside review of PR #1315). */
function afterIn(x: string): string {
  let last: RegExpExecArray | null = null;
  for (const m of x.matchAll(/\sin\s+(?=\S)/gi)) last = m;
  return last ? x.slice(last.index + last[0].length).trim() : x;
}
/** Whether a part of a header is a known solvent and nothing else: "CHCl3", "chloroform", "acetone-d6", "MeOH", "water". */
function knownSolvent(x: string): boolean {
  if (nmrSolventOf(x, true, true) || PROTIATED_NAME.test(x)) return true;
  const f = preferredSolvent(x, false);
  return !!f && f.start === 0 && f.end === x.length;
}
/** Whether a part of a header is formulas only, one or several with "/" or "+" between, and no spaces in a formula:
 *  "CHCl3", "CH2Cl2/CHCl3", "(CH3)2SO"; not "Me3Si derivative" or "3a-d5". */
const onlyFormulas = (x: string): boolean => x.split(/\s{0,3}[/+]\s{0,3}/).every((w) => (formulaShaped(w) && !ACQUISITION_SETTING.test(w)) || knownSolvent(w));
/** A spectrometer's acquisition setting written as a word, its name and value with no space: "NS16" (scans), "DS4", "TD64",
 *  "SI32", "SW20", "RG101": no formula of a solvent (outside review of PR #1315). */
const ACQUISITION_SETTING = /^(?:NS|DS|TD|SI|SW|RG|AQ)\d{1,6}$/;
/** Element symbols, and the short groups a solvent's formula is written with ("Et2O"), for `formulaShaped`. */
const FORMULA_SYMBOLS: ReadonlySet<string> = new Set([...SYMBOLS.filter(Boolean), 'D', 'Me', 'Et', 'Bu', 'Ph']);
/** Whether a word is a formula: element symbols (or Me, Et, Bu, Ph) with counts and brackets, two symbols at least and a
 *  digit ("CH2Cl2", "Et2O", "C2H5OH", "CH3CH2OH", "(CH3)2SO"); not "AB123", "C12" or "run". CHCl3 in any case, "CHCL3",
 *  as the author wrote it. */
export function formulaShaped(w: string): boolean {
  if (/^chcl3(?:-d)?$/i.test(w)) return true;
  if (!/\d/.test(w) || w.length > 40) return false;
  let symbols = 0, other = false;
  const rest = w.replace(/[()]\d*|([A-Z][a-z]?)\d*/g, (_g, sym?: string) => {
    if (sym) { if (FORMULA_SYMBOLS.has(sym)) symbols++; else other = true; }
    return '';
  });
  return !rest && !other && symbols >= 2;
}

/** Whether a part of a header names a solvent: a deuterated or a plain name ("chloroform", "MeOH", "water", "EtOH"), or
 *  a formula ("CHCl3", "(CH3)2SO", "1,2-dichloroethane"). */
const solventLike = (x: string): boolean => !!(preferredSolvent(x) || nmrSolventOf(x, true, true) || PROTIATED_NAME.test(x) || /[A-Za-z)\]]\d/.test(x) || /^\d[\d,]{0,8}-[A-Za-z]{3,}/.test(x));
/** Whether a part inside a header's bracket is a solvent, as kept beside another: a known solvent, formulas only (with a
 *  ratio after them or not, "CHCl3/CH2Cl2 9:1"), a part that names a known solvent ("10% CD3OD"), or a name with locants
 *  ("1,2-dichloroethane"); never a setting, "D1 = 2 s", an instrument, "AV400", or a compound, "3a-d5" (outside review of
 *  PR #1315). */
const bracketSolvent = (x: string): boolean => knownSolvent(x) || onlyFormulas(x.replace(/\s{1,3}\(?\d{1,4}(?:\.\d{1,3})?\s{0,3}:\s{0,3}\d{1,4}(?:\.\d{1,3})?\)?$/, '')) || !!preferredSolvent(x) || /^\d[\d,]{0,8}-[A-Za-z]{3,}/.test(x);
/** Plain names of common solvents that are not in the table of NMR solvents, for a report run in a protiated solvent (2H). */
const PROTIATED_NAME = /^(?:water|ethanol|EtOH|DMF|dimethylformamide|hexanes?|n-hexane|diethyl\s+ether|Et2O|ether|MeCN|ethyl\s+acetate|EtOAc)$/i;
/** A part of a header as headerWritten reads it: no "in" before it, no reference after it, no amount in brackets after it
 *  ("CH3OH (0.5 mL)"), and the solvent in its brackets when what is before them names none ("sample (CHCl3)"). */
/** A solvent's key by any of its names, a protiated formula read as its deuterated one ("CHCl3" as CDCl3, "(CH3)2SO" as
 *  DMSO-d6), only to tell whether two names are of one solvent (sameSolvent). */
const sameKey = (y: string): string | null =>
  /^water$/i.test(y.trim()) ? 'D2O' : nmrSolventOf(y, true, true) ?? (H_FORMULA.test(y.trim()) ? nmrSolventOf(y.trim().replace(/H/g, 'D'), true, true) : null);
/** A formula with hydrogen written out and no deuterium: "CHCl3", "H2O", "(CH3)2SO". */
const H_FORMULA = /^(?=[^H]*H)(?=[^\d]*\d)[A-CE-Z(][A-CE-Za-z0-9()]*$/;
/** A name that says it is deuterated: "D2O", "CDCl3", "MeOD", "DMSO-d6", "d6-DMSO", "deuterium oxide". */
const WRITTEN_DEUTERATED = /D(?:\d|Cl|O|$)|(?:^|-)d\d{0,2}(?:-|$)|deuter/;
/** Whether two names are of one solvent, "CHCl3" and "chloroform", "(CH3)2SO" and "DMSO"; never a protiated formula and the
 *  deuterated solvent, "H2O" and "D2O", which a 2H report's caption tells apart. */
function sameSolvent(a: string, b: string): boolean {
  const k = sameKey(a);
  if (!k || k !== sameKey(b)) return false;
  const [x, y] = [a.trim(), b.trim()];
  return !((H_FORMULA.test(x) && WRITTEN_DEUTERATED.test(y)) || (H_FORMULA.test(y) && WRITTEN_DEUTERATED.test(x)));
}
/** An amount before a solvent ("10% CDCl3", "0.5 mL of CH2Cl2", "1:9 CD3OD") and after it ("CD3OD 10%", "CD3OD 9:1"). */
const AMOUNT_BEFORE = /^(?:(?:ca\.?|~)\s{0,3})?\d{1,4}(?:[.,]\d{1,3})?\s{0,3}(?:(?:vol|wt|v\/v)?\s{0,3}%|[mµ]L(?![A-Za-z])|drops?(?![A-Za-z])|:\s{0,3}\d{1,3}(?!\d))\s{0,3}(?:(?:v\/v|w\/w|of)\s{1,3})?(?=\S)/i;
const AMOUNT_AFTER = /\s{1,3}\d{1,4}(?:[.,]\d{1,3})?\s{0,3}(?:%|[mµ]L|:\s{0,3}\d{1,3})$/i;
/** An item of a solvent's bracket without the word or amount around its solvent: "with D2O" → "D2O", "10% CDCl3" →
 *  "CDCl3"; a mixture keeps its own ratio, "CH2Cl2/MeOH 9:1". */
function bareItem(item: string): string {
  let y = item.trim().replace(/^(?:in|with|using|containing|plus|and)\s{1,3}/i, '');
  if (!/[/+&]|\sand\s/i.test(y.replace(/[vw]\/[vw]/gi, ''))) y = y.replace(AMOUNT_BEFORE, '').replace(AMOUNT_AFTER, '');
  return y || item;
}
/** A word that makes a bracket's solvent no solvent of the sample: a reference's, a lock's, an insert's or a capillary's. */
const NOT_SAMPLE_WORD = /\b(?:insert|lock|capillary|ext|external|internal|ref|reference|standard)\b/i;
function cleanPart(part: string): string {
  let x = part.trim().replace(/^(?:in|using|with)\s+/i, '');
  // (brackets around a bracket of the whole part, "((CHCl3))", read as the one inside, "(CHCl3)"; at most 4 levels)
  for (let n = 0; n < 4 && x.startsWith('(') && closesAtEnd(x); n++) {
    const y = x.slice(1, -1).trim();
    if (!(y.startsWith('(') && closesAtEnd(y))) break;
    x = y;
  }
  // (a solvent with another one's lock in its bracket, "CHCl3 (CDCl3 lock)" or "CHCl3 (D2O, lock)", is the first alone)
  x = withoutLock(x, (y) => !!solventLike(y)) ?? x;
  // (a reference after an amount in the trailing bracket, "CHCl3 (0.5 mL, ref. TMS)", is taken out of the bracket only, so
  // it stays closed; a bracket that is all reference, "CDCl3 (capillary)", is the reference of what is before it; outside
  // review of PR #1290)
  const r = /^(.*?)\s{0,3}\(([^()]{1,60})\)$/.exec(x);
  // (the bracket's parts before the one that turns to a reference; none when its first does, "acetone-d6 (TMS ref.)", whose
  // bracket is all reference: the part is then cut at the bracket, "acetone-d6")
  let inside = '';
  if (r && r[1] && referenceAt(r[1]) < 0) {
    // (a locant's comma is no part's end, "1,2-dichloroethane ref. TMS"; and the part that turns to a reference keeps
    // what it names before it, "0.5 mL, CHCl3 ref. TMS"; outside review of PR #1315)
    const ps = headerParts(r[2].replace(/(\d),(?=\d)/g, '$1\u0001')).map((y) => y.replace(/\u0001/g, ',')), k = ps.findIndex((y) => referenceAt(y) >= 0);
    inside = (k < 0 ? r[2] : [...ps.slice(0, k), k > 0 ? withoutReference(ps[k]) : ''].filter((y) => y.trim()).join(',')).trim();
  }
  // (a bracket around the whole part stays one after its reference is cut, so its amount is still taken out below:
  // "(CHCl3, 0.5 mL, ref. TMS)" is "CHCl3"; outside review of PR #1315)
  const whole = x.startsWith('(') && closesAtEnd(x);
  x = (inside && inside !== r![2].trim() ? `${r![1]} (${inside})` : withoutReference(x));
  if (whole && x && !(x.startsWith('(') && closesAtEnd(x))) x = `(${x})`;
  // (spaces, colons, points and "=" taken off both ends by a walk, so a long run of them is read in linear time)
  let lo = 0, hi = x.length;
  while (lo < hi && /[\s:.=]/.test(x[lo])) lo++;
  while (hi > lo && /[\s:.=]/.test(x[hi - 1])) hi--;
  x = x.slice(lo, hi);
  // (a trailing square bracket read as a round one, "sample [CHCl3, CH2Cl2]")
  const b = /^(.*?)\s{0,3}(?:\(([^()]{1,60})\)|\[([^[\]()]{1,60})\])$/.exec(x);
  const held = b ? b[2] ?? b[3] : '';
  if (b && !b[1]) {
    // (the part is one bracket: its solvents, each a part of its own, never its amount: "(CHCl3, 0.5 mL)" is "CHCl3")
    const inner = headerParts(held.replace(/(\d),(?=\d)/g, '$1\u0001')).map((y) => y.replace(/\u0001/g, ',').trim()).filter(Boolean);
    const solvents = inner.filter((y) => !NUMBER_UNIT.test(y) && bracketSolvent(y));
    if (solvents.length) x = solvents.join(', ');
  } else if (b && b[1]) {
    // (the bracket read part by part, "sample (CHCl3, 0.5 mL)": its solvent, never its amount; a locant's comma,
    // "1,2-dichloroethane", is no part's end; outside review of PR #1290)
    const inner = headerParts(held.replace(/(\d),(?=\d)/g, '$1\u0001')).map((y) => y.replace(/\u0001/g, ',').trim()).filter(Boolean);
    const lead = b[1].trim();
    if (inner.every((y) => NUMBER_UNIT.test(y))) x = lead;
    else if (!solventLike(lead)) {
      // (every solvent of the bracket, "sample (CHCl3, CH2Cl2)" is "CHCl3, CH2Cl2"; outside review of PR #1290)
      const solvents = inner.filter((y) => !NUMBER_UNIT.test(y) && bracketSolvent(y));
      if (solvents.length) x = solvents.join(', ');
    } else if (!inner.some((y) => NOT_SAMPLE_WORD.test(y))) {
      // (a solvent with another in its bracket, "CHCl3 (CH2Cl2, 0.5 mL)", is the two, as "sample (CHCl3, CH2Cl2)" is,
      // never the amount; a bracket that names the same solvent again, "(CD3)2CO (acetone-d6)", or holds no other
      // solvent, "CHCl3 (anhydrous)", is left as written)
      // (the same solvent by any of its names, a protiated formula's too, "CHCl3 (chloroform)"; one of a mixture with
      // it, "CHCl3 (CHCl3/CH2Cl2)"; and a bracket with a reference's, lock's or insert's word anywhere in it, "CHCl3
      // (CDCl3 insert)", "CHCl3 (D2O, coaxial insert)", is left whole: rule-6 review of batch 1446)
      const same = (y: string) => sameSolvent(y, lead);
      const inMixture = (y: string) => y.split(/\s{0,3}[/+&:]\s{0,3}|\s+and\s+/i).some((z) => z.trim().toLowerCase() === lead.toLowerCase() || same(z.trim()));
      const solvents = inner.filter((y) => !NUMBER_UNIT.test(y)).map(bareItem).filter((y) => bracketSolvent(y) && !same(y) && !inMixture(y) && y.toLowerCase() !== lead.toLowerCase());
      if (solvents.length) x = [lead, ...solvents].join(', ');
    }
  }
  return x;
}
/** Whether the "(" a text starts with is closed by its last character: "((CHCl3))", not "(CD3)2(CO)". */
function closesAtEnd(x: string): boolean {
  let depth = 0;
  for (let i = 0; i < x.length; i++) {
    if (x[i] === '(') depth++;
    else if (x[i] === ')' && --depth === 0) return i === x.length - 1;
  }
  return false;
}
/** A part of a header that is only the shift's name or unit: "δ", "ppm", "δ/ppm", "δ ppm", "δ (ppm)", "δ in ppm", "ppm
 *  (δ)", "δH", "δ H", "δ2H", "δ 13C", "δ29Si", "δ7Li", "δ(2H)", "δ{2H}", "δ(D)", "chemical shift"; read with plain digits
 *  too, "δ²H" (isShiftUnit). */
const SHIFT_UNIT = /^(?:chemical\s{1,3}shifts?\s{0,3})?(?:[(/]\s{0,3}|(?:δ|𝛿)\s{0,3}(?:[({]\s{0,3}(?:\d{1,3}\s{0,3})?[A-Z][a-z]?\s{0,3}[)}]|(?:\d{1,3}\s{0,3})?(?:[A-Z][a-z]?)?)\s{0,3}(?:\/|in\s)?\s{0,3}\(?\s{0,3})?(?:ppm\)?)?(?:\s{0,3}\(\s{0,3}(?:δ|𝛿)\s{0,3}\))?$/i;
const isShiftUnit = (x: string): boolean => SHIFT_UNIT.test(x) || SHIFT_UNIT.test(plainDigits(x));
/** A part of a header that is a nucleus, "2H", "13C{1H}", "²H" (with plain digits), "D": no solvent. */
const ISOTOPE = /^(?:\d{1,3}[A-Z][a-z]?|D)(?:\s{0,3}\{[^}]{0,20}\})?$/;
/** A part of a header that is only a number with its unit: a temperature, concentration, amount, time, percentage,
 *  pressure or count of scans ("25 °C", "25 C", "0.1 M", "24 h", "5 mg", "10%", "1 atm", "16 scans"). */
const NUMBER_UNIT = /^[-+−]?[\d.,]{1,12}\s{0,3}(?:[°º˚]\s{0,3}[CK]?|℃|C|deg(?:rees?)?\s{0,3}C|[Kh%]|hrs?|min|m?M|m?g|m?L|µL|m?mol|equiv|atm|mm|wt\s{0,3}%|scans?)?$/;
/** The note for a report whose header gives acetone with no deuteration, or methanol-d; null otherwise. */
export const solventAssumption = (text: string): string | null => headerSolvent(text)?.note ?? null;

/** What says that the shift in a square bracket is a reference's, "[4.79, HOD]", "[77.16, CDCl3 reference]". */
const REFERENCE_NOTE = /(?:^|[^A-Za-z])(?:ref(?![a-df-rt-z])|TMS|DSS|TSP|solvent|residual|H[OD]D|D2O|CDCl3|CHCl3|DMSO|(?:1,4-)?dioxane|C6D6|CD[23]|lit(?![a-df-z]))/i;
/** What stands in round brackets after a peak, with its hydrogens: "(s, 9H, TMS)" names a group there, no reference. */
const PEAK_NOTE = /\((?=[^()]{0,80}\d\s?H\b)[^()]{0,120}\)/g;
/** A shift or a range of them with a decimal, as an item of a list. */
const LIST_ITEM = /(?:^|[,;]|\band)\s{0,3}[-−]?\d{1,3}\.\d{1,3}(?:\s{0,3}[-–−]\s{0,3}\d{1,3}\.\d{1,3})?(?=\s{0,3}(?:[,;(]|and\b|$))/g;
/**
 * A report without its square-bracketed notes over 1,000 characters, whatever stands in them (notes in brackets of their own, a δ): each gone with
 * its inner ones. One right after the list's δ or header, or that starts with a δ or a heading, or is mostly numbers, is the list; its brackets go.
 */
function withoutLongNotes(text: string): string {
  if (!text.includes('[')) return text;
  // (each bracket with its own end; one that is never closed is none)
  const opens: number[] = [], pairs: [number, number][] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '[') opens.push(i);
    else if (text[i] === ']' && opens.length) pairs.push([opens.pop()!, i]);
  }
  let out = '', from = 0, past = -1;
  for (const [open, end] of pairs.sort((a, b) => a[0] - b[0])) {
    // (only the outermost)
    if (open < past) continue;
    past = end;
    const inside = text.slice(open + 1, end), long = inside.length > 1000, after = /(?:δ\s{0,3}[HC]?\s{0,3}(?:\(\s?ppm\s?\)|\/?\s?ppm)?\s{0,3}[:=]?|MHz[^()]{0,40}\)\s{0,3}:?|\[[^()]{0,30}MHz[^()]{0,40}\]\s{0,3}:?)\s{0,3}$/.test(text.slice(Math.max(0, open - 60), open));
    // ("δ [170.5, 128.4]" at any length, not "δ [25 °C]" or a reference's shift, "δ [4.79, HOD]")
    // (with no shift right after the bracket, it is the list whatever its notes say, "δ [170.5, 0.1 (TMS)]", and with whole numbers or decimal commas)
    const alone = after && !/^[^\dA-Za-z]{0,6}\d/.test(text.slice(end + 1, end + 9));
    const list = (after && /^\s{0,3}[-−]?\d{1,3}\.\d/.test(inside) && (inside.match(LIST_ITEM)?.length ?? 0) > 1 && (alone || !REFERENCE_NOTE.test(inside.replace(PEAK_NOTE, ' ')))) || (alone && isShiftList(text.slice(Math.max(0, open - 60), open), inside)) || (long && (/^\s{0,3}(?:δ|(?:13C|1H)[^δ]{0,20}NMR)/.test(inside) || (inside.match(/[\d.,\s]/g)?.length ?? 0) > inside.length * 0.8));
    if (!list && !long) continue;
    out += `${text.slice(from, open)} ${list ? inside : ''} `;
    from = end + 1;
  }
  return out + text.slice(from);
}

/** The peak list: everything after "δ" (or after the "(400 MHz, CDCl3)" header). */
export function dataPart(text: string, /** Gets the shifts with too many digits, which are rounded. */ long: LongNumber[] = [], /** The report's own nucleus, for a text with no heading. */ nucleus = ''): string {
  // (every way a minus is typed, "–62.1" with an en dash too, as in Check NMR Data)
  // (and an italic 𝛿 from a PDF as δ)
  // (and a heading "RMN 13C" as "13C NMR")
  // (and with no literature's shifts after the measured ones, as in Check NMR Data)
  text = withRoundBrackets(withoutLiteratureShifts(plainReport(plainHeading(plainMinus(plainDelta(text))), isCarbon(plainDigits(nucleus))).replace(LITERATURE_SQUARE, ' ')));
  // (nor a reference's in a bracket before the frequency, or a delay's time, as in Check NMR Data)
  text = withoutEarlyReference(withoutDelays(text));
  // (labels right after the header, "13C NMR (101 MHz, CDCl3) C=O (176.0), CH3 (23.2)", with the δ left out)
  if (!text.includes('δ')) text = text.replace(/(NMR\s{0,3}\([^()]{0,40}MHz[^()]{0,40}\)\s{0,3}:?\s{0,3})(?=[A-Z][A-Za-z\d=]{0,8}\s{0,3}\(\s{0,3}\d{1,3}\.\d)/, '$1δ ');
  // (square-bracketed notes, such as "[MISSING: 13C NMR peak list]", are never peaks)
  // (first a temperature given in both units, "δ 298 [25 °C]: 171.4", blanked while its bracket still says it is one)
  if (text.includes('[')) text = text.replace(/(^|[^\w.])([-−]?\d{1,3}(?:\.\d{1,2})?)(?=\s{0,3}\[)/g, (all, before: string, n: string, at: number) => (temperatureTwice(text, at + before.length, at + all.length) ? before + ' '.repeat(n.length) : all));
  // (and a mass spectrum's ion, "298.2 [M+H]+", as "[M+]": largeShift ends the list there)
  // (but an optical rotation's [α] or [a]D stays, never a footnote's [a], so that its number ends the list: withoutOtherData)
  // (a longer one is no ion's, "[note … 99.9, 88.8]"; one after the list's δ is the list)
  text = withoutLongNotes(text);
  text = text.replace(/\[[^\]]{0,1000}\]/g, (g, at: number) => (/^\[\s?(?:\d?M(?:H|(?:\s?[+\-−]\s?\d?[A-Z][A-Za-z\d]{0,8}){1,3})?)[+•·⁺]{0,2}\]$/.test(g) ? '[M+]' : /^\[C\d{1,3}H\d{1,3}[A-Za-z\d]{0,30}\]$/.test(g) && /^\s?[+\-−⁺⁻]/.test(text.slice(at + g.length, at + g.length + 2)) ? g : g === '[α]' || (g === '[a]' && /^\s?[_^]?\s?(?:(?:\d\d|[⁰¹²³⁴-⁹]{2})\s?_?)?(?:D|[₀-₉]{3})/.test(text.slice(at + 3, at + 12))) ? g : ' '));
  // (decimal commas, "170,5, 128,4", as points, and a solvent ratio's decimals, "CDCl3/CD3OD 9.5/0.5", taken out, as in Check NMR Data)
  // (and once more without the literature's, "lit. δ 5,32, 2,12", now that its decimals are read)
  text = withoutLiteratureShifts(withoutRatios(withoutDecimalRatios(decimalCommas(withJoinedLabels(text)))));
  // (nor a literature comparison's before the list, "cf. lit. (δ 171.36, 60.49); δ 171.4, 60.5", as in Check NMR Data)
  text = withoutLiteratureList(text);
  // (the header is no peak list, also with a δ in it: "13C NMR (δ, ppm, 101 MHz, DMSO, 25 °C): 170.5")
  const head = reportHeader(text), read = text;
  if (head) text = text.slice(0, head.index) + ' '.repeat(head.length) + text.slice(head.index + head.length);
  // (a bracket of the preamble with a δ in it and no frequency, "13C NMR (δ, ppm, DMSO, 25 °C): 170.5", is the header
  // too: blanked, so its temperature is no shift)
  text = withoutDeltaBrackets(text);
  // (a δ after a second heading, "1H NMR (400 MHz, CDCl3): 8.75 (s, 1H). 13C NMR (101 MHz, CDCl3) δ 170.5", is not the first list's)
  let d = text.indexOf('δ');
  const second = d > 0 && head && !head.late ? text.lastIndexOf('NMR', d) : -1;
  if (second > (head?.index ?? 0) && /\d\.\d|\d\s{0,3}\(/.test(text.slice(head!.index + head!.length, second))) d = -1;
  let data: string;
  if (d >= 0) data = text.slice(d + 1);
  else {
    // (with no δ, what follows the preamble: not a compound's number, "13C NMR of 3 (101 MHz, CDCl3): 170.5, 21.0"; but
    // from the header's end when a peak list starts there that the scanner did not read as one: "(101 MHz, CDCl3) 170,
    // 128.4", "C=O 170, CH 128.4" or "C1 (170.5)" (listStartsAt). Never when the preamble ends at a colon: what stands
    // before it, "of 3:", ", 1024 scans:", "3 signals:", is no shift)
    let e = preambleEnd(text);
    const headEnd = head && !head.late ? head.index + head.length : -1;
    // (also when nothing ends the preamble, "13C NMR of 3 (101 MHz, CDCl3) C=O 170, CH 128": the list after the header is
    // read, never the compound's number before it)
    if (headEnd >= 0 && headEnd < e && text[e] !== ':' && listStartsAt(text, headEnd)) e = headEnd;
    // (a header after the shifts with the preamble's end after it, "7 (ArH), 2 (CH3) (400 MHz, CDCl3).": the shifts stand
    // before it, so they are read from the NMR label on (never a compound's number or a melting point before the label,
    // "Compound 1: 1H NMR 7 (ArH), …", "mp 85. 13C NMR 171 (C=O), …"), and the list ends at the header, as in Check NMR Data)
    if (head?.late && e >= head.index) {
      const label = /NMR\s{0,3}:?/i.exec(text.slice(0, head.index));
      e = label ? label.index + label[0].length : 0;
    }
    // (a label's bracket that ends the preamble, "C1 (170.5), C2 (60.5)", is read with its label)
    if (text[e] === '(') e -= LABEL_JUST_BEFORE.exec(text.slice(Math.max(0, e - 14), e))?.[0].length ?? 0;
    let start = e < text.length ? e : /^[^()]*NMR\s*\([^)]*\)\s*:?/.exec(read)?.[0].length ?? 0;
    // (nor the pH of a heading, "13C NMR (101 MHz, D2O), pH 7.4: 171.4, 60.5", with its margin, another buffer's or a note: "pH 7.4 ± 0.1",
    // "pH 7.4, 9.0 buffers", "pH 7.4 (50 mM phosphate)", "pH 7.4 phosphate buffer")
    const acid = /^\d{1,2}(?:\.\d{1,2})?(?:\s?[-–−±]\s?\d{1,2}(?:\.\d{1,2})?)?(?:(?:\s{0,3}(?:,|and|or)\s{0,3}\d{1,2}(?:\.\d{1,2})?){0,3}\s{0,3}buffers?\b)?(?:\s{1,3}[A-Za-z][A-Za-z-]{0,15}){0,2}\s{0,3}(?:\((?![^()]{0,40}\d\s?H\b)[^()]{1,40}\)|[)\]])?\s{0,3}(?:,\s{0,3}\d{3}(?:\.\d{1,2})?\s?K\s{0,3})?[:;,]/.exec(text.slice(start, start + 100));
    if (acid && isAcidity(text, start)) start += acid[0].length;
    data = text.slice(start);
  }
  // (a header after the shifts with only conditions after it, "7 (ArH), 2 (CH3) (400 MHz, CDCl3), 25 °C" or ", 2019":
  // the list ends at the header, as in Check NMR Data)
  if (head?.late && lastNumberEnd(read) < head.index + head.length) {
    const cut = data.length - (text.length - head.index);
    if (cut >= 0) data = data.slice(0, cut);
  }
  // (a frequency outside brackets, "13C NMR, 100.6 MHz, 170.5", is no shift, as in Check NMR Data)
  // (and a note on which compound it is, "of 3 (major isomer)", before the first shift, as in Check NMR Data)
  const kept = shortenLongNumbers(withoutOtherData(withoutLaterLiterature(data)), long);
  return unlabelled(withoutHeadingNote(withoutFrequencies(d >= 0 ? kept : kept.replace(/^\s{0,3}:\s{0,3}/, ''))), d >= 0, ownElement(read) || (isCarbon(plainDigits(nucleus)) ? 'C' : /^\s*(?:1\s?H(?![a-z])|proton)/i.test(plainDigits(nucleus)) ? 'H' : ''));
}

/** A peak list without the data an SI paragraph goes on with after its shifts, "; [α]D 25.3 (c 1.0, CHCl3)", "; HRMS … Found: 123.0443", as
 *  Check NMR Data ends its lists (LIST_END); a word inside a peak's brackets, "(C-F, 19F NMR coupled)", ends none, nor another nucleus's list. */
function withoutOtherData(data: string): string {
  const outside = outsideBrackets(), first = data.search(/\d/);
  if (first < 0) return data;
  for (const m of data.matchAll(LIST_END)) if (!m[1] && first < m.index && outside(data, m.index)) return data.slice(0, m.index);
  return data;
}

/** The element of the nucleus a report's heading names, "Si" of "29Si NMR", or ''. */
const ownElement = (text: string): string => /\b\d{1,3}\s?([A-Z][a-z]?)(?:\s?\{[^{}]{0,40}\})?[\s\-‐-―−]{0,3}NMR/.exec(plainHeading(plainDigits(text.slice(0, 400))))?.[1] ?? '';

/** Whether a text ends with a solvent's name or a mixture with one in it: "in CDCl3", "CDCl3 / TFA", "dimethyl sulfoxide-d6". */
function endsWithSolvent(text: string): boolean {
  const t = text.replace(/\s{0,3}[/+&]\s{0,3}|\s{1,3}and\s{1,3}/gi, '/');
  if (t.split(/\s/).pop()!.split(/[/:]|-(?=[A-Z(])/).some((z) => !!z && (!!sameKey(z) || knownSolvent(z)))) return true;
  const last = t.slice(Math.max(t.lastIndexOf('/'), t.lastIndexOf(','), t.lastIndexOf(';')) + 1).trim();
  return !!last && preferredSolvent(last, false)?.end === last.length;
}
/** Whether a text starts with a solvent, or says that a ratio stands before it: " CDCl3/CD3OD", " v/v", " mixture of …". */
function startsWithSolvent(text: string): boolean {
  if (/^\s{0,3}(?:v\/v|mixture)(?![A-Za-z])/i.test(text)) return true;
  const w = /^\)?\s{0,3}(?:(?:in|of)\s{1,3})?([^\s,;]{1,40})/i.exec(text);
  return !!w && w[1].split(/[/+:]/).some((z) => !!z && (!!sameKey(z) || knownSolvent(z)));
}
/** Whether the number from `at` to `end` is part of a solvent ratio, "CDCl3/CD3OD 9:1", "1:1 CDCl3/CD3OD", "9:1:1": whole
 *  numbers of one or two digits or 100, none after a letter or a stop, with a solvent beside them and no peak's details after them;
 *  never a label's or a shift's colon, "C1: 171.36", "entry 3: 171.4", "isomer 1: 7 (s, 1H)", "C-1: 7", "170.5:128.4"
 *  (rule-6 review of batch 1446). */
function inRatio(text: string, at: number, end: number): boolean {
  if (!/^(?:\d{1,2}|100)$/.test(text.slice(at, end)) || /[\w.]/.test(text[at - 1] ?? '')) return false;
  const left = /(?:^|[^\w.:/])((?:(?:\d{1,2}|100)\s{0,3}[:/]\s{0,3}){1,3})$/.exec(text.slice(Math.max(0, at - 30), at))?.[1].length ?? 0;
  const right = /^(?:\s{0,3}[:/]\s{0,3}(?:100|\d{1,2})(?!\w|[.,]\d)){1,3}/.exec(text.slice(end, end + 40))?.[0].length ?? 0;
  if (!left && !right) return false;
  // (a longer run of numbers, "1/1/1/1/1", is no ratio)
  // (but a solvent's colon before it, "CDCl3/CD3OD: 9:1", is none of its numbers')
  if (!left && /[:/]\s{0,3}$/.test(text.slice(Math.max(0, at - 4), at)) && !(right && endsWithSolvent(text.slice(Math.max(0, at - 60), at).replace(/\s{0,3}:\s{0,3}$/, '')))) return false;
  const after = text.slice(end + right, end + right + 60);
  const details = /^\s{0,3}\(/.exec(after);
  if (details && PEAK_DETAILS_START.test(after.slice(details[0].length))) return false;
  const before = text.slice(Math.max(0, at - left - 60), at - left).replace(/[\s,(:]{0,6}(?:v\/v[\s,(:]{0,6})?$/i, '');
  return endsWithSolvent(before) || startsWithSolvent(after);
}
/** Whether the number from `at` to `end` is a label's, with a colon after it: a compound's or an entry's, "isomer 1: 7 (s,
 *  1H)", "entry 3: 171.4", or an atom's with a hyphen, "C-1: 7". */
const isLabelNumber = (text: string, at: number, end: number): boolean =>
  NAMES_COMPOUND.test(text.slice(Math.max(0, at - 12), at)) && conditionsToColon(text, at, end) || /^\s{0,3}:/.test(text.slice(end, end + 4)) && (NAMES_COMPOUND.test(text.slice(Math.max(0, at - 12), at)) || /(?:^|[^A-Za-z])[A-Z][a-z]?-$/.test(text.slice(Math.max(0, at - 4), at)));
/** How many numbers between `from` and `to` may be shifts: none after a letter (a formula's "CDCl3"), none that is a
 *  condition, "25 °C" (isCondition), and none of a ratio, "9:1" (inRatio). */
function shiftsIn(text: string, from: number, to: number, ratios = false): number {
  let n = 0;
  for (const x of text.slice(from, to).matchAll(/[-−]?\d{1,5}(?:[.,]\d{1,6})?/g)) {
    const at = from + x.index;
    if (/[\w.]/.test(text[at - 1] ?? '') || isCondition(text, at, at + x[0].length)) continue;
    // (nor a name's locant, "1,2,3-trichlorobenzene")
    if (/^[\d,'′]{1,40}[-‐][A-Za-z]/.test(text.slice(at, at + 42))) continue;
    // (nor a ratio's, "CDCl3/CD3OD 9:1")
    if (!ratios && inRatio(text, at, at + x[0].length)) continue;
    n++;
  }
  return n;
}
/** Whether what follows a δ in its bracket is one shift alone, "170.5", "170.5 ppm", or with a peak's details after it,
 *  "170.5 (s)", "7.26 (s, 1H)", "128 (2C)" (PEAK_DETAILS_START); never with a reference's or a solvent's bracket after it,
 *  "77.16 (CDCl3 as reference)", "77.16 (ref. CDCl3)" (rule-6 review of batch 1446). */
function oneShift(inside: string, after: string): boolean {
  const first = /[-−]?\d+(?:\.\d+)?/.exec(inside);
  // (one with decimals and no shifts after the bracket, "(δ 25.6 (299 K))", is the shift)
  if (first && temperatureTwice(inside, first.index, first.index + first[0].length, true)) return first[0].includes('.') && !shiftsAfter(after);
  const m = /^[\s:]*[-−]?\d{1,5}(?:[.,]\d{1,6})?\s*(?:ppm\s*)?(?:\(([^()]{0,80})\)\s*)?$/.exec(inside);
  if (!m) return false;
  const details = m[1];
  return details === undefined || (PEAK_DETAILS_START.test(details) && !/\b(?:refs?|referenced?|references|standard|TMS|lock(?:ed)?|capillary)\b/i.test(details) && !findSolvent(details));
}
/** The text with each bracket that opens before the end of the preamble and holds the first δ blanked, up to 8 of them;
 *  never one with the peak list in it. */
function withoutDeltaBrackets(text: string): string {
  for (let n = 0; n < 8; n++) {
    const d = text.indexOf('δ');
    if (d < 0) return text;
    // (the innermost bracket open at the δ)
    const open: number[] = [];
    for (let i = 0; i < d; i++) { if (text[i] === '(') open.push(i); else if (text[i] === ')') open.pop(); }
    const at = open.length ? open[open.length - 1] : -1;
    if (at < 0 || at >= preambleEnd(text)) return text;
    let depth = 0, close = -1;
    for (let i = at; i < text.length; i++) { if (text[i] === '(') depth++; else if (text[i] === ')' && --depth === 0) { close = i; break; } }
    if (close < 0) return text;
    // (not a bracket that holds the peak list after its δ, "(δ 170.5, 128.4)", "(CDCl3, δ 170.5, 128.4)", or the one
    // shift alone, "(δ 170.5)": only one that holds no shift after its δ, "(δ, ppm, DMSO, 25 °C)", or a reference's
    // one, "(CDCl3, δ 77.16 as reference)")
    // (the one shift may have its own details after it, "(δ 170.5 (s))", "(δ 7.26 (s, 1H))": a peak's details, never a
    // reference or a solvent, "(δ 77.16 (CDCl3 as reference))" (oneShift))
    // (a ratio's numbers count toward the two only beside a shift, "(δ, CDCl3/CD3OD 9:1, 170.5)"; alone, "(δ, ppm,
    // CDCl3/CD3OD 9:1, 25 °C)", the bracket is the header's)
    const shifts = shiftsIn(text, d + 1, close);
    const inside = text.slice(d + 1, close), one = oneShift(inside, text.slice(close + 1, close + 400));
    // (never a literature comparison's one shift, "cf. lit. (δ 171.36 (s))"; a decimal comma before a peak's details,
    // "(δ 171,36 (s))", is read as the point it is, never as two shifts)
    if (one && withoutLiteratureBrackets(text.slice(0, close + 1))[at] === '(') {
      return text.slice(0, d + 1) + inside.replace(/^([\s:]*[-−]?\d{1,5}),(?=\d{1,6}\s*(?:ppm\s*)?\()/, '$1.') + text.slice(close);
    }
    if (!one && (shifts >= 2 || (shifts >= 1 && shiftsIn(text, d + 1, close, true) >= 2))) return text;
    text = text.slice(0, at) + ' '.repeat(close + 1 - at) + text.slice(close + 1);
  }
  return text;
}

/**
 * The peak list without the headings and atom labels Check NMR Data reads past too (chem/nmr/check.ts
 * parseBlock): a δH or δC heading, glued to the first shift or not ("δH7.26", "δC 170.5"; though not
 * the C of a label, "δC1 (170.5)", "δH-2 7.26"), and written again before later shifts; an atom label
 * with its shift in brackets ("C1 (170.5)", "C-2 (77.2)"), read as the shift; a hyphenated label
 * before a shift ("C-1 170.5", "H-2 7.26", "Cq-4 128.4"); and "ppm" between a shift and its brackets
 * ("7.26 ppm (s, 1H)"). Labels are taken only where a peak starts (at the start, after a comma or
 * semicolon, or after a δ) and outside any brackets, so "H-2 and H-6" in a peak's details and "C12
 * (144.0000)" in an HRMS line after the list stay as written, and "T1 (2.50)" is not read as a shift.
 */
function unlabelled(data: string, afterDelta: boolean, element = ''): string {
  // (the brackets counted on from the place asked before, so a long list is read in one pass)
  const outside = outsideBrackets();
  // (another nucleus glued to its shift, "δF-62.1", "δ31P5.3", or "ppm", "δ ppm-62.1", so the shift is read with its sign)
  if (afterDelta) data = data.replace(/^\s*ppm(?=[−-]?\d)/, '').replace(OTHER_NUCLEUS, '');
  data = data.replace(LATER_NUCLEUS, ' ');
  if (element === 'C') data = withoutRangeNotes(withoutRangeLabels(data));
  if (element === 'H' || element === 'C') data = withoutGroupLabels(data, element);
  // (δF and δP too, whose shifts are often negative: "δF-63 (s, 3F)", "δP–12"; not a label's number, "δF-1 -63.2", "δF-1 (-63.2)")
  if (afterDelta) data = data.replace(/^\s*[FP][−–-](?=\d+(?:\.\d+)?\s{0,3}(?:$|[,;]|ppm|\((?!\s{0,3}[−-]?\d+\.\d)))/, '-');
  // (and a later list's heading with a label after it, "…. 13C NMR (101 MHz, CDCl3) δC C-1 (170.5)")
  data = data.replace(/δ\s{0,3}[HC]\s{1,3}(?=[HC]-?\d)/g, ', ');
  return withoutShiftLabels(data, afterDelta)
    // (a whole-number shift with its count, "δC128 (2C)", "δH0 (s, 9H)", too: only a label has a
    // decimal shift in its brackets, "δC1 (170.5)")
    .replace(/δ\s*[HC]?(?=\s*[−-]?\d+\.\d|\s*[−-]?\d+\s*\((?!\s*[−-]?\d+\.\d))/g, ' ')
    .replace(/δ\s*(?=[HC][−-]?\d)/g, ', ')
    // (a carbon's or hydrogen's label, "C1", "Cq-4", "Ha-2", "Ar-2", gives its shift, of at most three
    // decimals, so an HRMS "C12 (144.0000)" stays as written; any other label, "T1 (2.50)", "F-2
    // (141.2)", is dropped with its brackets, neither it nor its number a shift)
    // (what follows the shift in its brackets stays as its details, "C2 (128.4 ppm, CH)", "H-2 (7.26, 2H, d)", "C2 (128.4, 2C)", and so
    // does the other end of a multiplet's range, "H-2 (7.26–7.20, 2H, m)"; and an atom of the list's own nucleus, "Si1
    // (−5.2)" of 29Si, gives its shift too)
    // (not a group's formula, whose 2 or 3 is no label's: "NH2 (5.20)", "CH2 (2.45, -0.10)")
    .replace(/(^\s*|[,;]\s*)(?![CN]H[23]\s*\(\s*[−-]?\d+[.,]\d)(C(?:H[23]?)|NH2?|OH|[A-Z][a-z]?)-?\d+[a-z'′″]*\s*\(\s*([−-]?\d+(?:\.\d{1,3})?(?:\s?[‒–—−-]\s?[−-]?\d+\.\d{1,3})?)\s*(?:ppm\s*)?(?:\)|((?:[,;]|and\s)\s*(?:\d{1,2}(?:\.\d{1,2})?\s?(?:[x×]\s?)?(?!Hz)[A-Z]|[^()\s\d])(?:[^()]|\([^()]{0,40}\)){0,120})\))/g, (w, pre: string, label: string, v: string, more: string | undefined, at: number, all: string) => (!outside(all, at) || (more && holdsAnotherShift(more.replace(/^(?:[,;]|and)/, ''))) ? w : /^(?:[CH][a-z]?|CH[23]?|Ar|Ph)$/.test(label) || label === element || (more && /\d\s?H(?![A-Za-z])/.test(more)) ? pre + v + (more ? ` (${more.replace(/^(?:[,;]|and)/, '').trim()})` : '') : pre))
    .replace(/(^\s*|[,;]\s*)[A-Z][a-z]?-\d+[a-z']*(?=\s+[−-]?\d)/g, (w, pre: string, at: number, all: string) => (outside(all, at) ? pre : w))
    .replace(/(\d)\s*ppm\s*(?=\()/g, '$1 ');
}

/** A nucleus other than 1H and 13C right before its shift, at the start of what follows the heading's δ ("δF-62.1") or
 *  after a later δ ("…, δF-113.4"); not a label with its shift in brackets, "δF-2 (141.2)". */
const OTHER_NUCLEUS = /^\s*_?\{?(?:\d{1,3})?(?:F|P|B|N|D|Si|Sn|Se|Te|Li|Al|Hg|Pt)\}?(?=[−-]?\d+(?:\.\d|\s*\((?!\s*[−-]?\d+\.\d)))/;
const LATER_NUCLEUS = /δ\s*_?\{?(?:\d{1,3})?(?:F|P|B|N|D|Si|Sn|Se|Te|Li|Al|Hg|Pt)\}?(?=[−-]?\d+(?:\.\d|\s*\((?!\s*[−-]?\d+\.\d)))/g;

const NUMBER = '[−-]?\\d+(?:\\.\\d+)?';
// (a number run into letters or other digits, as in "13C" or "400MHz", is not a shift)
const PEAK_NUMBER = notAfter(new RegExp(`(${NUMBER})(?:\\s*[‒–—−-]\\s*(${NUMBER}))?(?!(?![sdtqm]\\s{0,3}(?:[,;]|$)|ppm(?![A-Za-z])|C(?:q|H[23]?)?(?![\\w{=≡-]))\\w|\\.\\d)\\s*`, 'g'), /[\w.]/);

/** The headings of a text, [1] the nucleus or "carbon": "13C{1H} NMR", "13C-APT NMR", "Carbon NMR". */
const HEADING = /\b(\d{1,3}\s?[A-Z][a-z]?|[Cc]arbon|[Pp]roton)(?:[\s\-‐-―−]{0,2}\{[^{}]{0,40}\})?[\s\-‐-―−]{0,3}(?:APT[\s-]{0,3})?NMR/g;
const plainNucleus = (nucleus: string): string => nucleus.replace(/\s/, '').toLowerCase();
const isProton = (nucleus: string): boolean => /^\s{0,3}(?:1\s?H(?![a-z])|proton)/i.test(nucleus);
const isCarbon = (nucleus: string): boolean => /^\s{0,3}(?:13\s?C(?![a-z])|carbon)/i.test(nucleus);

/** Every peak in a report, with the bracketed details after it (which may hold brackets of their own). */
export const peaks = (text: string): Peak[] => readPeaks(text).peaks;

/** An atom's label up to its number, "H-2", "C-1", as an item of a list. */
const LABEL_BEFORE_NUMBER = /(?:^|[,;:=δ𝛿]|(?:^|\s)and)\s{0,3}[CHN](?:q|H[23]?)?-?$/u;
/** The bare numbers in square brackets after the shifts read, "170.5 [9.8]", as typed: dataPart leaves them out. */
function squaresOf(read: readonly Peak[], text: string): string[] {
  if (!text.includes('[')) return [];
  const shifts = new Set(read.flatMap((p) => [p.shift, p.end]));
  return [...text.matchAll(/(\d{1,3}(?:\.\d{1,3})?)\s{0,3}(?:ppm\s{0,3})?(?:\([^()]{0,60}\)\s{0,3})?\[([^[\]]{1,80})\]/g)].filter((m) => bareNumbers(m[2]) && shifts.has(Number(m[1]))).map((m) => `[${m[2]}]`);
}
/** Every peak, and what to say of numbers typed with too many digits, read rounded or left out (longNumberNote), or null. */
export function readPeaks(text: string, /** The report's own nucleus, "13C{1H}", for a text with no heading. */ nucleus = ''): { peaks: Peak[]; note: string | null } {
  const long: LongNumber[] = [], leftOut: string[] = [], range: string[] = [];
  const data = dataPart(text, long, nucleus);
  const out: Peak[] = [], readAt: [number, number][] = [];
  // (`depth`: how many more "(" than ")" stand between `base` and `counted`, kept as the list is read, so a long one is
  // read in one pass)
  const closes = bracketCloses(data);
  const normalized = plainHeading(plainDigits(text));
  // (a number no carbon's shift can be, "1234", is none in a 13C report (on its own: another nucleus's may follow in the text); a carbene's or a metal carbonyl's, up to about 400, is one)
  const carbonHeading = /^[^δ𝛿]*?(?:\b(?:13\s?C|[Cc]arbon)(?:\s*\{[^{}]{0,40}\})?[\s\-‐-―−]{0,3}(?:APT[\s-]{0,3})?NMR)/u.test(normalized) && !/(?:NMR|RMN)[^]{1,4000}(?:NMR|RMN)/.test(text);
  // (whether the shift at a place is a carbon's, by the last heading before it, the report's own nucleus where it has none: the headings
  // later in the list are passed in step with it)
  // (plainDigits: "¹³C NMR" too; it changes no place)
  const later = data.includes('NMR') ? [...plainDigits(data).matchAll(HEADING)] : [];
  const whole = text.includes('[') ? plainHeading(plainDigits(text.replace(/\[[^\]]{0,1000}\]/g, ' '))) : normalized;
  const headings = [...whole.matchAll(HEADING)];
  const first = headings[0]?.index < 400 ? headings[0] : undefined;
  // (a list with no heading of its own is of the nucleus the report is kept under)
  const carbon = carbonHeading || (!headings.length && isCarbon(plainDigits(nucleus)));
  let next = 0, ofCarbon = isCarbon(first ? first[1] : plainDigits(nucleus)), ofProton = !!first && isProton(first[1]);
  // (a list with a δ, or that stands right after its heading, has started: each nucleus's own, never by the δ of another's)
  const begun = (part: string): boolean => /[δ𝛿]/u.test(part) || listAfterHeading(part);
  const begunFor = new Map<string, boolean[]>();
  headings.forEach((h, i) => { const of = plainNucleus(h[1]), all = begunFor.get(of), is = begun(whole.slice(h.index, headings[i + 1]?.index)); if (all) all.push(is); else begunFor.set(of, [is]); });
  // (whether the next list of a nucleus has started: two 13C lists each by their own)
  const nextBegun = (heading: string): boolean => begunFor.get(plainNucleus(heading))?.shift() ?? false;
  let started = first ? nextBegun(first[1]) || begun(whole.slice(0, first.index)) : begun(whole.slice(0, headings[0]?.index)), before = 0;
  let pos = 0, base = 0, counted = 0, depth = 0, lastEnd = 0;
  for (;;) {
    PEAK_NUMBER.lastIndex = pos;
    const m = PEAK_NUMBER.exec(data);
    if (!m) break;
    const mEnd = m.index + m[0].length;
    pos = mEnd;
    // numbers inside brackets (J values, "2C") are part of the details
    // (counted from the end of a bracket never closed, whose "(" would otherwise hide every later peak)
    if (counted < base) { counted = base; depth = 0; }
    for (; counted < m.index; counted++) { if (data[counted] === '(') depth++; else if (data[counted] === ')' && depth) depth--; }
    if (depth > 0) continue;
    for (; next < later.length && later[next].index < m.index; next++) { ofCarbon = isCarbon(later[next][1]); ofProton = isProton(later[next][1]); started = nextBegun(later[next][1]); before = out.length; }
    // (a C glued to a number is a carbon's label only on a shift, "25.0C", "171C": not "2C", "13C" or "at 25.0C")
    const glued = /\s$/.test(m[0]) ? '' : data[mEnd];
    if (glued === 'C' && (!ofCarbon || !gluedCarbon(data, m.index, mEnd, m[1]))) continue;
    // (and "ppm" glued to one is a shift's only in the list, not in the words after it, "referenced to TMS at 0ppm")
    if (glued === 'p' && !/(?:^|[,;:)]|\d|(?:^|[^A-Za-z])and|&|(?:^|[,;])\s{0,3}(?:C|H|Ar|OMe|Me|Ph)[A-Za-z\d=]{0,5})\s{0,3}$/.test(data.slice(Math.max(0, m.index - 14), m.index))) continue;
    // (nor are the locants of a name in the list, "21.0, 1,2,3-trichlorobenzene", as Check NMR Data reads it)
    const locants = locantsEnd(data, m.index);
    if (locants >= 0) { pos = lastEnd = locants; continue; }
    // (the number of a label after a shift, "113.8 C-3", "171.36 Cq-4", is no shift, as Check NMR Data reads it; but
    // "δF-63 (s, 3F)", with no shift before the F, is; nor is a count of carbons, "130.1, 2×C")
    if (/^\d{1,3}$/.test(m[1]) && (labelNumberAt(data, m.index) || carbonCountAt(data, m.index, /ppm\s{0,3},\s{0,3}$/.test(data.slice(Math.max(0, m.index - 9), m.index))))) { lastEnd = m.index + m[1].length; continue; }
    // (nor a label's before a bracket that wasn't read, "H-2 (7.26, d, 7.30, d)", which the note names)
    if (/^[−-]?\d{1,2}$/.test(m[1]) && LABEL_BEFORE_NUMBER.test(data.slice(Math.max(0, m.index - 12), m.index)) && /^\(\s{0,3}[−-]?\d{1,3}[.,]\d/.test(data.slice(mEnd, mEnd + 12))) { lastEnd = m.index + m[1].length; continue; }
    // (a number with a unit after it, or a year, is a condition and no shift: "170.5, 128.4; 16 scans", "…, 25 °C"
    // (isCondition, as Check NMR Data reads it; outside review of PR #1282)
    // (and a later list's heading with no brackets may end in its temperature, "…. 13C NMR, 101 MHz, CDCl3, 25 C, 171.4", as the first one's does: dataPart)
    const numberEnd = m.index + (m[2] ? m[0].trimEnd().length : m[1].length);
    const hasDetails = data.startsWith('(', mEnd);
    if (next > 0 && ofCarbon && !started && out.length === before && !hasDetails && labeledCarbon(data, m.index, numberEnd)) continue;
    if (temperatureTwice(data, m.index, m.index + m[1].length) || !hasDetails && (ofCarbon ? isCarbonCondition(data, m.index, numberEnd, started || out.length > before) : isCondition(data, m.index, numberEnd))) continue;
    // (nor the number of a compound or table the text turns to after the list, "See compound 1.", as in Check NMR Data)
    if (isAcidity(data, m.index) || (out.length && isCitedPeak(data, m.index, mEnd))) continue;
    // (nor a count that starts a sentence or a note after the list: "39.5. 12 of 13 carbons observed.", "2.10 (s, 3H), 2 OH not observed")
    if (out.length && !m[2] && /^\d{1,2}$/.test(m[1]) && !hasDetails && /[.;,]\s{1,3}$/.test(data.slice(Math.max(0, m.index - 4), m.index)) && (/^\s?[ONS]H(?![A-Za-z\d])/.test(data.slice(numberEnd, numberEnd + 5)) || (/\.\s{1,3}$/.test(data.slice(Math.max(0, m.index - 4), m.index)) && /^\s?(?:of\s|(?!broad|apparent)[a-z]{4})/.test(data.slice(numberEnd, numberEnd + 10))))) { lastEnd = numberEnd; continue; }
    // (nor a ratio's number, "(δ ppm, CDCl3 1:1, 170.5)", as the δ bracket's reader reads it)
    // (nor a label's before a colon, "isomer 1: 7 (s, 1H)", "C-1: 7")
    if (!m[2] && (inRatio(data, m.index, m.index + m[1].length) || isLabelNumber(data, m.index, m.index + m[1].length))) continue;
    // (nor a number with more digits than a shift has, as Check NMR Data reads it)
    const overlong = tooManyDigits(m[1]);
    if (overlong) leftOut.push(leftOutAt(data, m.index, numberEnd));
    // (nor a mass spectrum's fragments after a 13C list, "…, 21.0; 310, 105, 77": the list ends there, as in Check NMR Data)
    const large = carbon && !m[2] ? largeShift(num(m[1]), !m[1].includes('.'), data.slice(lastEnd, m.index), data.slice(numberEnd, numberEnd + 24), out[0]?.shift, out[out.length - 1]?.shift) : 'shift';
    if (large === 'end') break;
    if (large === 'skip') { if (num(m[1]) > MAX_CARBON && standsAsShift(data, m.index, m.index + m[1].length)) range.push(m[1]); lastEnd = numberEnd; continue; }
    let details = '';
    if (hasDetails) {
      const close = closes(mEnd);
      // (a bracket never closed, "7.26 (d, J = 8 Hz, 2H, 1.25 (s, 3H)": its details are what follows its "(" up to the next peak,
      // a bare decimal (bracketStop) or the end, as Check NMR Data reads it, so its multiplicity and count are kept; outside review
      // of PR #1269)
      const stop = bracketStop(data, mEnd + 1, close >= 0 ? close : data.length, close < 0);
      if (stop >= 0) { details = (close < 0 ? data.slice(mEnd + 1, stop).replace(/\)\s*$/, '') : data.slice(mEnd + 1, stop)).trim(); pos = stop; base = stop; }
      else if (close >= 0) { details = data.slice(mEnd + 1, close).trim(); pos = close + 1; }
      else { details = data.slice(mEnd + 1).trim(); pos = data.length; base = pos; }
    }
    lastEnd = Math.max(numberEnd, pos === mEnd ? 0 : pos);
    const a = num(m[1]), b = m[2] ? num(m[2]) : a;
    // (the limits of Check NMR Data, for both ends of a range)
    if (!overlong && (carbon || ofCarbon ? Math.min(a, b) < -50 || Math.max(a, b) > MAX_CARBON : ofProton && Math.max(a, b) > 20 && standsAsShift(data, m.index, m.index + m[1].length))) { if (standsAsShift(data, m.index, m.index + m[1].length)) range.push(m[2] ? `${m[1]}–${m[2]}` : m[1]); }
    else if (!overlong) { readAt.push([m.index, mEnd]); out.push({ shift: num(m[1]), end: m[2] ? num(m[2]) : null, details }); }
  }
  for (let k = out.length - 2, others = 0; k >= 0; k--) {
    const next = out[k + 1], holder = out[k + 1 + others];
    others = !out[k].details && holder.details && pairedBy(data.slice(readAt[k][1], readAt[k + 1][0]), holder.details, others + 2) ? others + 1 : 0;
    if (others && (next.shared || next === holder)) out[k].shared = true;
  }
  const shifts = out.flatMap((p) => (p.end === null ? [p.shift] : [p.shift, p.end]));
  return { peaks: out, note: longNumberNote(long, shifts, leftOut, { range, groups: unreadGroups(data, readAt, text), squares: carbon ? squaresOf(out, text) : [], carbon: headings.length ? headings.every((h) => isCarbon(h[1])) : carbon }) };
}

// A coupling constant: "J = 8.3 Hz", "J = 8.3, 2.0 Hz", "2J = 14.0 Hz", "JH–F = 47.6 Hz",
// "J(H,F) = 47.6 Hz", decimal commas (each value as J_VALUE reads it). Before "=" the label may be
// any short one ("Jgem", "Jcis", "JAB"); before a colon, ≈ or ~ only a position or nuclei label, as
// Check NMR Data reads ("JH–F: 47.6 Hz", "JHF ≈ 47.6 Hz"), so "dr: 95:5" after a peak is none.
// A value followed by ":" and a digit is a ratio ("30:1"), not a coupling.
// (J_LABEL, J_SPACE and J_VALUE are literals: this joins their fixed sources, nothing from text)
const [LABEL, SP, VALUE] = [J_LABEL.source, J_SPACE.source, J_VALUE.source];
// With no sign, a label only as J_LABEL reads one and only when its values end in Hz ("J 7.5 Hz",
// "J1,2 3.6 Hz", "JHF 47.6 Hz"), as Check NMR Data reads it (J_READ); tried first, so a "=" further
// on ("J 7.5 Hz, dr = 3") is never read as this J's. A later value is no J of this one's when a J
// ("2J 12 Hz, 3J 7 Hz") or a
// frequency's unit ("J 8.1 Hz, 400 MHz", "400 mhz", "400-MHz"; mHz as frequency.ts has it) follows it, on the next line too.
const COUPLING = notAfter(new RegExp(`J(?:(${LABEL})${SP}(?=${VALUE}(?:${SP}(?:,(?:${SP}(?:and|AND))?|and|AND|&)${SP}${VALUE})*${SP}[Hh][Zz])|([^=:≈~;\\n]{0,15}?)\\s*=|(${LABEL})${SP}[:≈~])${SP}(${VALUE}(?:\\s*[Hh][Zz])?(?:\\s*(?:,(?:${SP}(?:and|AND))?|and|AND|&)\\s*${VALUE}(?:\\s*[Hh][Zz])?(?!\\s*(?:J|-?\\s*(?!mHz)[KkMmGg][Hh][Zz])))*)(?!${SP}:${SP}\\d)`, 'g'), /[A-Za-z]/);

export interface Coupling {
  /** Hz. */
  value: number;
  /** As in the report: "8.3" or "8,3". */
  written: string;
  /** What names the coupling: "" / "H–F" / "(H,F)" / "1". */
  which: string;
}

/** Whether a J stands where a peak's coupling does, by the text before it: in an open bracket, "(d, ", or after a comma or semicolon of
 *  details written without one, "-4500, t, "; never after a closed bracket, "(d, 1H); J 2019", or a word that points to a paper, "see J 2019". */
function inDetails(before: string): boolean {
  if (/(?:^|[^A-Za-z])(?:see|cf|lit|refs?|references?)\.?\s{0,3}(?:\[?\d{1,3}[a-z]?\]?\s{0,3}[,;]\s{0,3}){0,3}$/i.test(before)) return false;
  let depth = 0;
  for (let i = before.length - 1; i >= 0; i--) {
    if (before[i] === ')') depth++;
    else if (before[i] === '(' && --depth < 0) return true;
  }
  return /[^\s)]\s{0,3}[,;][^(),;]{0,40}$/.test(before);
}

/** Every coupling constant in a report, in order. */
export function couplings(text: string): Coupling[] {
  // (nor a literature peak's, "; lit. δ 7.30 (d, J = 8.1 Hz)", as `peaks` leaves it out)
  // (read through the same steps where the literature is named, so its couplings go with an italic 𝛿, a decimal comma or square brackets too)
  if (/(?:^|[^A-Za-z])(?:lit|literature|cf|reported)(?![A-Za-z])/i.test(text)) {
    const read = withoutLiteratureShifts(decimalCommas(withoutLiteratureBrackets(withRoundBrackets(withoutLiteratureShifts(plainReport(plainHeading(plainDelta(text))).replace(LITERATURE_SQUARE, ' '))))));
    // (each list from its own δ on, so "in agreement with lit.: δ 7.26 (d, J = 8.0 Hz)" keeps its coupling)
    text = read.split(/(?=NMR)/).map((list) => { const at = list.indexOf('δ') + 1; return at ? list.slice(0, at) + withoutLaterLiterature(list.slice(at)) : list; }).join('');
  }
  text = withoutUncertainties(text);
  const found: [number, Coupling][] = [];
  // (read as Check NMR Data reads it: thin and narrow no-break spaces are spaces, and every hyphen and minus a "-")
  // (the label is given as typed: the plain text has the same length, so its place is the text's)
  for (const m of plainJSpaces(text).matchAll(COUPLING)) {
    const plain = m[1] ?? m[2] ?? m[3], at = m.index! + m[0].indexOf(plain);
    const which = text.slice(at, at + plain.length).trim();
    const read = plain.trim();
    if (read.length > 12 || /[A-Za-z]{4,}/.test(read)) continue;
    // (a label that closes a bracket it never opened, or holds an integration, runs on past the
    // peak's details: "(d, J 8, 2H), dr = 95")
    // (a nucleus's mass number, "1H-19F", "13C,1H" or "F-1H", is no integration)
    // (a label written J_1H-19F or J_{1H-19F}: its nuclei read without the _ and braces)
    const bare = read.replace(/^_?\{?|\}$/g, '').replace(/\([^()]*\)/g, '')
      .replace(/(?:^|\b)(\d{0,3})([A-Z][a-z]?)\s*[-–—−‐‑‒\/,]\s*(\d{0,3})([A-Z][a-z]?)\b/g, (w: string, a: string, x: string, b: string, y: string) => (a || b ? `${x}-${y}` : w));
    if (/[()]/.test(bare) || /\d\s*H(?![a-z])/.test(bare)) continue;
    // (a journal's J before a year, "see J 2019, 7 Hz", is no coupling)
    // (but "(s, 1JPtP 2012 Hz)" and "(d, J 2012, 35 Hz)" are: a value with its Hz, or one in a peak's bracket or after a comma)
    if (m[1] !== undefined && /^(?:19|20)\d\d(?![\d.])(?!\s{0,3}Hz)/i.test(m[4]) && !m[1].trim() && !inDetails(text.slice(Math.max(0, m.index - 200), m.index))) continue;
    // (a number with no Hz after ones that have it is a shift after a bracket never closed, "J = 245.3, 8.1 Hz, 128.9", as in Check NMR Data)
    const lastHz = /^[^()]{0,200}\)/.test(text.slice(m.index + m[0].length, m.index + m[0].length + 201)) ? -1 : m[4].toLowerCase().lastIndexOf('hz');
    // (one in Hz with no J of its own just before it, "(dd, 7.5 Hz, J = 2.0 Hz)", or two, as Check NMR Data reads it)
    const bareJ = /\(\s{0,3}(?:\d{1,2}\s?H\s{0,3},\s{0,3})?(?:(?:br|app)\.?\s)?(?:[dtqsh]{1,5}|quint|sext|sept),\s{0,3}(?:\d{1,2}\s?H\s{0,3},\s{0,3})?((?:\d{1,3}(?:[.,]\d{1,2})?\s{0,3}(?:Hz\s{0,3})?[,;]\s{1,3}){0,3}\d{1,3}(?:[.,]\d{1,2})?\s{0,3}Hz\s{0,3}(?:[,;]|and\s)\s{0,3})$/.exec(text.slice(Math.max(0, m.index - 90), m.index));
    for (const [, v] of bareJ?.[1].matchAll(/(\d{1,3}(?:[.,]\d{1,2})?)(?=\s{0,3}(?:Hz|[,;]\s))/g) ?? []) found.push([m.index, { value: Number(v.replace(',', '.')), written: v, which: '' }]);
    for (const v of m[4].matchAll(J_VALUE)) if (lastHz < 0 || v.index < lastHz) found.push([m.index, { value: Number(v[0].replace(',', '.')), written: v[0], which }]);
  }
  // (a peak whose values have no J at all, "7.20 (ddd, 10.2 Hz, 7.5 Hz, 2.0 Hz, 1H)": as many as its multiplicity says)
  for (const m of text.matchAll(/\(\s{0,3}(?:\d{1,2}\s?H\s{0,3},\s{0,3})?(?:(?:br|app)\.?\s)?([dtqh]{1,5}|quint|sext|sept)\s{0,3},\s{0,3}(?:\d{1,2}\s?H\s{0,3},\s{0,3})?((?:\d{1,3}(?:[.,]\d{1,2})?\s{0,3}(?:Hz\s{0,3})?(?:[,;]|and\s)\s{0,3}){0,4}\d{1,3}(?:[.,]\d{1,2})?\s{0,3}Hz)(?=\s{0,3}[,;)])(?=[^()J]{0,80}\))/g)) {
    const values = [...m[2].matchAll(/\d{1,3}(?:[.,]\d{1,2})?(?=\s{0,3}(?:Hz|[,;]\s|and\s))/g)].map((v) => v[0]);
    if (values.length <= (/^[dtqh]+$/.test(m[1]) ? m[1].length : 1)) for (const v of values) found.push([m.index, { value: Number(v.replace(',', '.')), written: v, which: '' }]);
  }
  return found.sort((a, b) => a[0] - b[0]).map(([, c]) => c);
}

/** Listed ¹³C signals (a "(2C)" note still counts as one). */
export const carbonSignalCount = (text: string, read: readonly Peak[] = peaks(text)): number => read.length;
/** The carbons of the listed signals, a "(2C)" as two. */
export const carbonCount = (read: readonly Peak[]): number => read.reduce((n, p) => n + (peakCount(p.details, 'C') ?? 1), 0);
/** Whether what stands between two shifts joins them as one peak's: "4.32 and 4.22 (…)", or a comma where the brackets tell of that many, "1.46, 1.41 (2 × s, 9H)". */
const pairedBy = (between: string, details: string, many: number): boolean => (many === 2 && /^\s{0,3}(?:ppm\s{0,3})?(?:and|&|\/)\s{0,3}$/.test(between))
  || (/^\s{0,3}(?:,|and|&|\/)\s{0,3}$/.test(between) && Number(/^([2-4])\s{0,2}[×x]?\s{0,2}(?:br\s{0,2})?[sdtqm]/i.exec(details)?.[1] ?? (/rotamer/i.test(details) ? 2 : 0)) >= many);
/** Sum of the integrations: "(m, 5H)" + "(d, 1H)" = 6. */
export const protonCount = (text: string, read: readonly Peak[] = peaks(text)): number => read.reduce((n, p) => n + (integration(p) ?? 0), 0);
/** The peaks with no integration: 0 H each in protonCount. */
export const noIntegral = (read: readonly Peak[]): Peak[] => read.filter((p) => !p.shared && integration(p) === null);

// ---------------------------------------------------------------- solvent and impurity peaks

/** ¹H singlets, by solvent. (The CD₃OD and CD₂Cl₂ rows checked against Table 1 of "NMR Chemical Shifts of Trace
 * Impurities…Relevant to the Organometallic Chemist", Organometallics 2010, 29, 2176:
 * chloroform CH 7.90 in CD₃OD and 7.32 in CD₂Cl₂; in CD₂Cl₂ water 1.52, acetone 2.12, ethyl acetate CH₃CO 2.00,
 * methanol CH₃ 3.42.) */
const PROTON_SINGLETS: Record<string, [number, string][]> = {
  CDCl3: [[7.26, 'residual CHCl₃'], [1.56, 'water'], [2.17, 'acetone'], [2.10, 'acetonitrile or acetic acid'], [7.36, 'benzene'], [5.30, 'CH₂Cl₂'], [2.62, 'DMSO'], [3.71, '1,4-dioxane'], [2.05, 'ethyl acetate'], [3.49, 'methanol'], [2.36, 'toluene (CH₃)'], [8.02, 'DMF'], [2.96, 'DMF'], [2.88, 'DMF'], [0.07, 'silicone grease'], [1.28, 'tert-butanol'], [4.33, 'nitromethane']],
  'DMSO-d6': [[2.50, 'residual DMSO'], [3.33, 'water'], [2.09, 'acetone'], [2.07, 'acetonitrile'], [7.37, 'benzene'], [5.76, 'CH₂Cl₂'], [8.32, 'chloroform'], [1.99, 'ethyl acetate'], [3.16, 'methanol'], [2.30, 'toluene (CH₃)'], [7.95, 'DMF'], [2.89, 'DMF'], [2.73, 'DMF'], [3.57, '1,4-dioxane']],
  CD3OD: [[3.31, 'residual CHD₂OD'], [4.87, 'water'], [2.15, 'acetone'], [2.03, 'acetonitrile'], [5.49, 'CH₂Cl₂'], [7.90, 'chloroform'], [2.01, 'ethyl acetate'], [3.34, 'methanol'], [2.32, 'toluene (CH₃)']],
  'acetone-d6': [[2.05, 'residual acetone-d₅'], [2.84, 'water'], [5.63, 'CH₂Cl₂'], [8.02, 'chloroform'], [1.97, 'ethyl acetate'], [3.31, 'methanol'], [2.32, 'toluene (CH₃)'], [2.52, 'DMSO']],
  C6D6: [[7.16, 'residual C₆HD₅'], [0.40, 'water'], [1.55, 'acetone'], [4.27, 'CH₂Cl₂'], [6.15, 'chloroform'], [1.65, 'ethyl acetate'], [3.07, 'methanol'], [2.11, 'toluene (CH₃)']],
  CD2Cl2: [[5.32, 'residual CHDCl₂'], [1.52, 'water'], [2.12, 'acetone'], [7.32, 'chloroform'], [2.00, 'ethyl acetate'], [3.42, 'methanol']],
  CD3CN: [[1.94, 'residual CHD₂CN'], [2.13, 'water'], [2.08, 'acetone'], [5.44, 'CH₂Cl₂'], [7.58, 'chloroform'], [1.97, 'ethyl acetate'], [3.28, 'methanol']],
  D2O: [[4.79, 'residual HDO'], [2.22, 'acetone'], [2.06, 'acetonitrile'], [3.34, 'methanol'], [2.71, 'DMSO']],
};
/** Distinctive ¹³C peaks, by solvent. (The CD₃CN row checked against Table 2 of the same paper,
 * Organometallics 2010, 29, 2176, doi:10.1021/om100106e: CH₂Cl₂ is 55.32 there; 54.24 is its shift in CD₂Cl₂.) */
const CARBON_PEAKS: Record<string, [number, string][]> = {
  CDCl3: [[77.16, 'CDCl₃ (solvent)'], [207.07, 'acetone'], [30.92, 'acetone'], [53.52, 'CH₂Cl₂'], [40.76, 'DMSO'], [50.41, 'methanol'], [116.43, 'acetonitrile'], [1.89, 'acetonitrile'], [128.37, 'benzene'], [67.14, '1,4-dioxane']],
  'DMSO-d6': [[39.52, 'DMSO-d₆ (solvent)'], [206.31, 'acetone'], [54.84, 'CH₂Cl₂'], [79.16, 'chloroform'], [48.59, 'methanol'], [117.91, 'acetonitrile']],
  CD3OD: [[49.00, 'CD₃OD (solvent)'], [209.67, 'acetone'], [54.78, 'CH₂Cl₂'], [79.44, 'chloroform']],
  'acetone-d6': [[29.84, 'acetone-d₆ (solvent)'], [206.26, 'acetone-d₆ (solvent)'], [54.95, 'CH₂Cl₂'], [79.19, 'chloroform'], [49.77, 'methanol']],
  C6D6: [[128.06, 'C₆D₆ (solvent)'], [204.43, 'acetone'], [53.46, 'CH₂Cl₂'], [77.79, 'chloroform'], [49.97, 'methanol']],
  CD2Cl2: [[53.84, 'CD₂Cl₂ (solvent)'], [206.78, 'acetone'], [77.99, 'chloroform'], [50.45, 'methanol']],
  CD3CN: [[1.32, 'CD₃CN (solvent)'], [118.26, 'CD₃CN (solvent)'], [207.43, 'acetone'], [55.32, 'CH₂Cl₂'], [79.17, 'chloroform']],
};

export interface ImpurityRow { solvent: string; nucleus: string; shift: number | string; what: string; on: boolean }

/** The built-in table as rows. */
export function defaultImpurityTable(): ImpurityRow[] {
  const rows: ImpurityRow[] = [];
  for (const [nucleus, table] of [['1H', PROTON_SINGLETS], ['13C', CARBON_PEAKS]] as const) {
    for (const [solvent, list] of Object.entries(table)) for (const [shift, what] of list) rows.push({ solvent, nucleus, shift, what, on: true });
  }
  return rows;
}

/** The built-in rows, made once and never changed: every compound's check asks for them. */
const BUILT_IN: readonly Readonly<ImpurityRow>[] = Object.freeze(defaultImpurityTable().map((r) => Object.freeze(r)));

/** The project's own table if it was edited (Project settings ▸ NMR impurities in SI Assistant), else the built-in one. */
export function projectImpurityTable(settings: Record<string, unknown>): readonly Readonly<ImpurityRow>[] {
  const t = settings.impurity_table;
  if (!Array.isArray(t)) return BUILT_IN;
  return t.filter((r): r is ImpurityRow => !!r && typeof r === 'object' && !Array.isArray(r))
    // (a row the built-in table had wrong, copied into the project's own when that was first saved: see CARBON_PEAKS)
    .map((r) => (r.solvent === 'CD3CN' && r.nucleus === '13C' && Number(r.shift) === 54.24 && r.what === 'CH₂Cl₂' ? { ...r, shift: 55.32 } : r));
}

const PROTON_TOLERANCE = 0.010, CARBON_TOLERANCE = 0.050;
const OLD_DEFAULTS = [0.005, 0.03];
const nonNeg = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
};

/** (¹H, ¹³C) match tolerances in ppm: the project's own, else the defaults. */
export function impurityTolerances(settings: Record<string, unknown>): [number, number] {
  const keys = ['impurity_tolerance_1H_ppm', 'impurity_tolerance_13C_ppm'], old = ['impurity_tolerance_1H', 'impurity_tolerance_13C'];
  const defaults = [PROTON_TOLERANCE, CARBON_TOLERANCE];
  const out = keys.map((k, i) => {
    let v = nonNeg(settings[k]);
    if (v === null) {
      v = nonNeg(settings[old[i]]);
      if (v !== null && Math.abs(v - OLD_DEFAULTS[i]) < 1e-9) v = null;
    }
    return v ?? defaults[i];
  });
  return [out[0], out[1]];
}

/** What an observed peak may be ('' when it matches no known impurity). ¹H peaks match only as singlets. */
export function impurityMatch(solvent: string, nucleus: string, shift: number, singlet: boolean, table: readonly Readonly<ImpurityRow>[], tolH = PROTON_TOLERANCE, tolC = CARBON_TOLERANCE): string {
  let tol: number;
  if (nucleus === '1H') { if (!singlet) return ''; tol = tolH; } else if (nucleus === '13C') tol = tolC;
  else return '';
  const hits: string[] = [];
  for (const row of table) {
    if (!(row.on === undefined ? true : row.on) || row.nucleus !== nucleus) continue;
    if (canonicalSolvent(String(row.solvent ?? '')) !== solvent) continue;
    const v = typeof row.shift === 'number' ? row.shift : Number(row.shift);
    if (typeof row.shift === 'string' ? !row.shift.trim() : typeof row.shift !== 'number' || !Number.isFinite(v)) continue;
    if (Math.abs(v - shift) <= tol + 1e-9) hits.push(String(row.what ?? '') || 'a listed impurity');
  }
  return [...new Set(hits)].join(' / ');
}

// ---------------------------------------------------------------- editing the table (Project Settings ▸ NMR Impurities)

export const DEFAULT_TOLERANCES: readonly [number, number] = [PROTON_TOLERANCE, CARBON_TOLERANCE];
const NUCLEUS_NAMES: Record<string, string> = { '1h': '1H', '¹h': '1H', h: '1H', '13c': '13C', '¹³c': '13C', c: '13C' };

/** A row as typed in the table: the solvent by its usual name, the nucleus as 1H or 13C, the shift a number (null when it isn't one: the row is left out). */
export function impurityRowFrom(on: boolean, solvent: string, nucleus: string, shift: string, what: string): ImpurityRow | null {
  // (a minus typed any way, an en dash too, and a decimal comma)
  // (a plain decimal only: not "0x10" or "1e3", which Number would take)
  const t = shift.trim().replace(/^[‐-―−\uFE58\uFE63\uFF0D]/, '-').replace(',', '.'), v = Number(t);
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(t) || !Number.isFinite(v)) return null;
  const n = nucleus.trim();
  return { solvent: canonicalSolvent(solvent) || solvent.trim(), nucleus: NUCLEUS_NAMES[n.toLowerCase().replace(/\s/g, '')] ?? n, shift: v, what, on };
}

const sameRow = (a: ImpurityRow, b: ImpurityRow): boolean =>
  a.solvent === b.solvent && a.nucleus === b.nucleus && Number(a.shift) === Number(b.shift) && a.what === b.what && !!a.on === !!b.on;

/** Keep the table in the project's settings, as SI Assistant does: an unedited table is not stored, so the project follows the built-in one. */
export function storeImpurityTable(settings: Record<string, unknown>, rows: ImpurityRow[]): void {
  const def = defaultImpurityTable();
  if (rows.length === def.length && rows.every((r, i) => sameRow(r, def[i]))) { delete settings.impurity_table; return; }
  settings.impurity_table = rows.map((r) => {
    const out = { solvent: r.solvent, nucleus: r.nucleus, shift: Number(r.shift), what: r.what, on: !!r.on };
    markFloat(out, 'shift');
    return out;
  });
}

/** Keep the match tolerances: a value equal to the default is not stored (the project then follows the default); the older keys go. */
export function storeImpurityTolerances(settings: Record<string, unknown>, proton: number, carbon: number): void {
  const keys = ['impurity_tolerance_1H_ppm', 'impurity_tolerance_13C_ppm'], old = ['impurity_tolerance_1H', 'impurity_tolerance_13C'];
  [proton, carbon].forEach((v, i) => {
    delete settings[old[i]];
    if (Math.abs(v - DEFAULT_TOLERANCES[i]) < 1e-9) delete settings[keys[i]];
    else { settings[keys[i]] = v; markFloat(settings, keys[i]); }
  });
}
