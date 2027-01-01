// Check Data: reads a measured peak list (as an SI writes it) and compares it with the predicted
// shifts and multiplicities of the structure: which measured peak belongs to which set of atoms,
// which are far from their prediction, which predicted signals are missing, and which measured
// peaks belong to nothing (with the solvent or impurity they may be).

import { charBefore, guarded } from '../../regex-behind';
import { LIST_END, decimalCommas } from './decimal-comma';
import { bracketCloses, bracketStop, multParts, plainDelta, plainDigits, plainMinus, plainSpaces, peakCount, peakMultiplicity, plainJSpaces } from './peak-details';
import { J_ASSIGNED, J_READ, J_VALUE, withoutSigns, withoutUncertainties } from './j-label';
import { reportSolvent, samplesOf, withoutEarlyReference, withoutHeadReference } from './known-peaks';
import { mostlyWater, ratioAsOrder } from './exchange';
import { preferredSolvent, plainChars } from './solvents';
import { leftOutAt, longNumberNote, shortenLongNumbers, standsAsShift, type LongNumber } from './long-numbers';
import { LITERATURE_SQUARE, lastNumberEnd, gluedCarbon, listAfterHeading, ATOM_LABEL, plainHeading, MAX_CARBON, NAMES_COMPOUND, locantsEnd, largeShift, withoutLaterLiterature, withoutLiteratureShifts, PEAK_DETAILS_START, SHIFT_DECIMAL, isCarbonCondition, labeledCarbon, isCited, isCitedPeak, temperatureTwice, listStartsAt, reportFrequency, reportHeader, withoutFrequencies, withoutDecimalRatios, withoutFrequencyBrackets, withoutHeadingNote, withoutLiteratureList, headerParts, MULTIPLET_LETTER, conditionsToColon, carbonCountAt, withoutListLabels, withoutRatios, isAcidity, shiftsAfter, withoutDelays } from './frequency';
import { bareNumbers, otherBrackets, withoutRangeLabels, withoutRangeNotes, withoutSquareNotes, holdsAnotherShift, LABELED_CARBON_BRACKET, outsideBrackets, withBracketedLists, plainReport, RELAXATION, unreadGroups, withJoinedLabels, withoutGroupLabels, withoutShiftLabels, withRoundBrackets } from './shift-labels';

/** Whether the text has a whole number with a peak's details in brackets after it, "7 (s, 1H)", "128 (2C)", "7 (d, J = 8 Hz)", "170 (C=O)"; not a
 *  heading's number with a note, "of 3 (R = 4-MeOC6H4)", "3 (major isomer, 60%)", "5 (crude)", "4 (2 equiv)". */
function wholeNumberPeak(t: string): boolean {
  for (const m of t.matchAll(/(?:^|[^A-Za-z\d.])\d+\s*\(/g)) {
    const details = t.slice(m.index! + m[0].length, m.index! + m[0].length + 40);
    if (PEAK_DETAILS_START.test(details) || ATOM_LABEL.test(details)) return true;
  }
  return false;
}

/** A J value with its Hz at the start or after a comma that follows no digit ("15.9 Hz, 7.1 Hz"; "7,5 Hz" is one value). */
const LATER_HZ = guarded(/(?:^|,)\s*(\d+(?:[.,]\d+)?)\s*[Hh][Zz]/g, (m, t) => m[0][0] !== ',' || !/\d/.test(charBefore(t, m.index)));

export type CheckNucleus = '1H' | '13C';

/** One measured peak: a shift or a range (lo..hi), with what the list says about it. */
export interface MeasuredPeak {
  /** Shift, ppm (the middle of a range). */
  value: number;
  lo: number;
  hi: number;
  /** Multiplicity as written (s, d, dd, m, br s, app t ...), lower case. */
  mult?: string;
  /** Coupling constants, Hz, largest first. */
  j?: number[];
  /** The same as written, when that is another order: "dt, J = 3.1, 6.2 Hz" is a doublet of 3.1. */
  jWritten?: number[];
  /** Integral (1H, number of H) or carbon count (13C, "(2C)"). */
  n?: number;
  /** The text the peak was read from. */
  text: string;
}

export interface MeasuredList {
  nuc: CheckNucleus;
  sf?: number;
  solvent?: string;
  /** The solvent is D2O with as much water or more, "H2O/D2O 9:1": hydrogens that exchange are seen (exchange.ts). */
  water?: boolean;
  /** Said when the header's solvent name left the deuteration out (acetone) or gave one D of methanol's four, so the solvent is an assumption. */
  solventNote?: string;
  /** What to say of numbers typed with too many digits (longNumberNote). */
  longNote?: string;
  peaks: MeasuredPeak[];
}

/** A predicted set of equivalent atoms (a row of the NMR list). */
export interface PredictedRow {
  shift: number;
  /** Expected error, ppm. */
  spread: number;
  /** H on the set (1H) or atoms in the set (13C). */
  n: number;
  mult?: string;
  j?: number[];
  /** Each of its carbons has two hydrogens, which may be apart (diastereotopic). */
  pairs?: boolean;
  /** 13C: the most signals its carbons may give, more than 1 when some may differ (menthol's two isopropyl CH₃, chem/symmetry-classes.ts); 1 without it. */
  signals?: number;
  /** 13C: like groups on one end of a double bond, whose signals are furthest apart. */
  onDouble?: boolean;
  /** Hydrogens on O, N or S: they exchange, so their shift moves and they may not be seen. */
  exchangeable?: boolean;
  /** One that exchanged with the solvent's deuterium (D2O, CD3OD): not seen, so no peak is its. */
  gone?: boolean;
  /** OH/NH/SH: where this kind of group usually appears (ppm, low to high). */
  range?: [number, number];
  /** How the atoms are named in sentences ("H5", "C3, C4", "OH"). */
  label: string;
}

/** A peak a solvent or impurity gives in this solvent. */
export interface KnownPeak { name: string; shift: number }

export type CheckStatus = 'ok' | 'off' | 'missing' | 'extra';

export interface RowMatch {
  row: number;
  /** Index into the measured list's peaks, or null when no peak was matched. */
  peak: number | null;
  /** Measured minus predicted, ppm (0 inside a measured range). */
  delta: number;
  status: CheckStatus;
  /** Multiplicity or coupling differences, as a sentence fragment. */
  pattern?: string;
}

export interface ExtraPeak { peak: number; /** H or C left over. */ n: number; maybe?: string }

export interface Finding { severity: 'ok' | 'warn' | 'bad' | 'info'; text: string; row?: number; peak?: number }

export interface CheckResult {
  nuc: CheckNucleus;
  rows: RowMatch[];
  extras: ExtraPeak[];
  findings: Finding[];
  /** Predicted signals found / predicted signals expected to show. */
  found: number;
  expected: number;
  /** Measured total (H or C, peaks of the structure only) and the structure's own. */
  measuredTotal: number | null;
  structureTotal: number;
  /** What of the structure was matched to each measured peak: H for 1H, predicted rows (sets of equivalent carbons) for 13C, a row's second signal counted too. */
  matched?: number[];
  /** 13C peaks taken as another signal of a row that has one (PredictedRow.signals). */
  second?: SecondSignal[];
}

// ---------------------------------------------------------------------------------------------
// Reading peak lists

// (at most 6 digits before the point and 8 after it, so a long run of digits costs no more than a few
// steps at each place: a longer number is no shift, and tooLong skips it whole)
const NUM = String.raw`-?\d{1,6}(?:\.\d{1,8})?`;
/**
 * Whether a peak match `m` (its numbers in [1] and [2]) is part of a number longer than NUM reads:
 * a digit straight before it or straight after either number. Such a number is never a shift.
 */
function tooLong(body: string, m: RegExpExecArray): boolean {
  const digit = (i: number) => i >= 0 && i < body.length && body.charCodeAt(i) >= 48 && body.charCodeAt(i) <= 57;
  if (digit(m.index - 1) || digit(m.index + m[1].length)) return true;
  return m[2] !== undefined && digit(m.index + m[0].lastIndexOf(m[2]) + m[2].length);
}
const RANGE_END = /\s*[-‒–—−]\s*-?\d[\d.\-‒–—−]*/y;
/** Where the run of digits, points and dashes from `at` ends (a range's dash of any kind, spaced too, so a too-long number's range is skipped whole). */
function digitsEnd(body: string, at: number): number {
  let i = at;
  while (i < body.length && /[\d.\-‒–—−]/.test(body[i])) i++;
  RANGE_END.lastIndex = i;
  if (RANGE_END.test(body)) i = RANGE_END.lastIndex;
  return Math.max(i, at + 1);
}
const num = (s: string): number => Number(s.replace('−', '-'));
const DASH = String.raw`\s*[-‒–—−]\s*`;
/** A shift or a range of them in a 1H list, with [3] its bracket, and in a 13C list (made once: a long report has thousands of lists). */
const PROTON_PEAK = new RegExp(`(${NUM})(?:${DASH}(${NUM}))?(?:\\s*(\\()|\\s{0,3}(?:ppm\\s{0,3})?(?=[,;](?!\\s{0,3}(?:[a-z]{1,4}|\\d{1,2}\\s?H)\\b)|\\.?\\s{0,8}$))`, 'g');
const CARBON_PEAK = new RegExp(`(${NUM})(?:${DASH}(${NUM}))?(?:\\s*(\\())?`, 'g');
// A shift starts outside a label or other number.
const NON_SHIFT_PREFIX = /[\p{L}\p{N}_]/u;

/** Whether the number at `at` belongs to a label or another number (C1, H₁₂), so is not a shift. A δ
 *  (or δH, δC) right before it starts a shift, as in "δ7.30 (d, 2H), δ6.85 (d, 2H)". */
function inLabel(body: string, at: number): boolean {
  const c = charBefore(body, at);
  if (c === 'δ' || ((c === 'H' || c === 'C') && charBefore(body, at - 1) === 'δ')) return false;
  // (a point ends a number only after a digit, as in 1.2.3; "ca.2.5" and "(s, 3H).1.25" are shifts)
  if (c === '.') return /\d/.test(charBefore(body, at - 1));
  return NON_SHIFT_PREFIX.test(c);
}

export { plainDigits };

/** Splits pasted text into 1H and 13C lists (an SI paragraph often holds both). */
export const parsePeakLists = (text: string): MeasuredList[] => parsePeakReport(text).lists;

/** The heading of a DEPT list: "13C DEPT-135 NMR (…)", "DEPT-135 13C NMR (…)", "13C NMR DEPT-135 (…)" or "DEPT-90 δ" (a DEPTQ has every carbon, as a ¹³C list). */
const DEPT_LIST = /(?:\b13C\s{0,3}(?:\{[^{}]{0,40}\})?[\s\-‐-―]{0,3}(?:NMR[\s\-‐-―]{0,3})?)?\b(DEPT|Dept)(?:[\s\-‐-―]{0,3}(?:45|90|135)°?)?(?:[\s\-‐-―]{0,3}13C\s{0,3}(?:\{[^{}]{0,40}\})?)?(?:[\s\-‐-―]{0,3}NMR)?(?=\s{0,3}(?:\([^()]{0,60}\bMHz|δ|:\s{0,3}δ))/g;
/** The heading of a DEPTQ list, "DEPTQ (…)", "13C DEPTQ NMR (…)" or "DEPTQ-135 13C NMR (…)": it shows every carbon, so it is read as "13C NMR (…)". */
const DEPTQ_LIST = /(?:\b13C\s{0,3}(?:\{[^{}]{0,40}\})?[\s\-‐-―]{0,3}(?:NMR[\s\-‐-―]{0,3})?)?\bDEPT-?Q(?:[\s\-‐-―]{0,3}(?:45|90|135)°?)?(?:[\s\-‐-―]{0,3}13C\s{0,3}(?:\{[^{}]{0,40}\})?)?(?:[\s\-‐-―]{0,3}NMR)?(?=\s{0,3}(?:\([^()]{0,60}\bMHz|δ|:\s{0,3}δ))/gi;
/** Where a heading starts: the text's start, a new line or the end of a sentence; not "13C NMR and DEPT NMR" or "from DEPT NMR", which only name it. */
const HEADS_ITS_LIST = /(?:^|\n|[.;])\s{0,3}$/;
/** A heading that goes on over a line's end, "13C NMR and⏎DEPT NMR". */
const GOES_ON = /(?:[&+/]|\b(?:and|or|from|with|by|via|using|the))\s{0,3}$/i;

/** The lists of a report, and what to say of one none of whose numbers could be read, each with too many digits (longNumberNote). */
export function parsePeakReport(text: string): { lists: MeasuredList[]; leftOut: string[]; /** The nucleus of the list each of those notes is about, beside lists with peaks. */ leftOutOf?: CheckNucleus[] } {
  // (a non-breaking hyphen, as in "DMSO‑d₆", or a Unicode hyphen is a hyphen; the minus sign
  // U+2212 that journals and Copy as SI Text print, as in "−5.3", and its full-width and small
  // forms are a minus, not a positive shift. An en dash or figure dash is a range's dash, "7.40–7.28",
  // so it is a minus only where no range can be, as in "18.3, –5.3" or "δC: –5.3" (plainMinus, as the SI
  // Project reads it). A line that starts with one after a number is a range, "7.40\n–7.28")
  // (and a non-breaking, thin or narrow no-break space is a space: "Elemental\u00a0analysis" still ends the list)
  // (a range's en dash and figure dash stay: plainJSpaces would make them hyphens)
  // (and an italic 𝛿 from a PDF is a δ)
  // (and a solvent ratio's decimals, "CDCl3/CD3OD 9.5/0.5", are no shifts; one of D2O and water says first which there is more of)
  // (and a literature's shifts after the measured ones, "; lit. δH 7.30", are left out)
  // (and a label with a space before its number, "C 1 (170.5)", is read as "C1 (170.5)")
  // (and a list in square brackets, "δ [170, 128, 21]", without them)
  // (and the shift the heading says it was referenced to, before "ref. δC 77.16; δC 170.5" is taken for two lists)
  const t = withoutHeadReference(withJoinedLabels(withRoundBrackets(withBracketedLists(withoutLiteratureShifts(withoutRatios(withoutDecimalRatios(ratioAsOrder(plainReport(withoutSquareNotes(plainHeading(plainDigits(plainMinus(plainSpaces(plainDelta(text))))))))))
    // (a heading joined by hyphens or dashes, "1H-NMR", "13C–NMR", "13C{1H}-NMR", "13C-{1H} NMR", with a space
    // instead, as Import SI reads it, so every pattern below knows it)
    // (a line may break at the hyphen, "1H-\nNMR", and APT come between, "13C APT-NMR": it shows every carbon,
    // as a 13C spectrum does; a DEPT leaves some out, so it is no 13C list)
    .replace(/\b(\d{1,3}[ \t]?[A-Z][a-z]?)[ \t]{0,3}[-\u2012-\u2015]?\s{0,3}(\{[^{}]{0,30}\})?[ \t]{0,3}[-\u2012-\u2015]?\s{0,3}(?:APT[ \t]{0,3}[-\u2012-\u2015]?\s{0,3})?(?=NMR\b)/g, (_m, nuc: string, dec?: string) => `${nuc}${dec ?? ''} `)
    // (a heading with a space after its mass number, "1 H NMR", "13 C{1H} NMR", as Import SI reads it)
    .replace(/\b(\d{1,3})[ \t]+([A-Z][a-z]?)(?=(?:\s*\{[^}]*\})?\s*NMR\b)/g, '$1$2')
    // (and in its decoupling note, "13C {1 H} NMR")
    .replace(/\{\s*(\d{1,3})[ \t]+([A-Z][a-z]?)\s*\}(?=\s*NMR\b)/g, '{$1$2}')
    // (and one with a dash before NMR, "1H-NMR", "13C{1H}–NMR", as printing and Import SI read it)
    .replace(/(\d[A-Z][a-z]?(?:\s?\{[^{}]{0,40}\})?)\s{0,3}[-\u2012-\u2014]\s{0,3}(?=NMR\b)/g, '$1 ')
    // (nor are a literature's shifts in square brackets, "171.4 [lit. δ 171.5]", as the SI Project leaves out every square bracket)
    .replace(LITERATURE_SQUARE, ' ')))))
    .replace(DEPTQ_LIST, (all, at: number, whole: string) => (HEADS_ITS_LIST.test(whole.slice(Math.max(0, at - 4), at)) && !GOES_ON.test(whole.slice(Math.max(0, at - 9), at)) ? '13C NMR' : all)));
  const marks: { at: number; nuc: CheckNucleus; head: boolean }[] = [];
  // (a δH or δC glued to its first shift or label, "δH7.26", "δC1 (14.1)", "δH−0.05", is a mark too,
  // though not a solvent, "δ H2O 4.79", nor a δC or δH inside a peak's brackets, "7.26 (s, 1H, δC128.4)")
  const inside = pairedInside(t);
  const re = /\b(1H|13C)(?:\s*\{[^{}]{0,40}\})?\s*NMR|δ\s*([HC])(?![A-Za-z]|\d+[A-Z])/g;
  for (let m: RegExpExecArray | null; (m = re.exec(t));) if (m[1] || !inside(m.index)) marks.push({ at: m.index, nuc: m[1] ? (m[1] as CheckNucleus) : m[2] === 'H' ? '1H' : '13C', head: !m[1] });
  // (a DEPT leaves some carbons out, so its list is no 13C list, and neither its heading nor the δC right after that starts one)
  const depts = [...t.matchAll(DEPT_LIST)].filter((d) => !inside(d.index!) && HEADS_ITS_LIST.test(t.slice(Math.max(0, d.index! - 4), d.index!)) && !GOES_ON.test(t.slice(Math.max(0, d.index! - 9), d.index!)));
  for (const d of depts) {
    const end = d.index! + d[0].length;
    for (let k = marks.length - 1; k >= 0; k--) {
      const m = marks[k];
      if (m.at >= d.index! && (m.at < end || (m.head && m.nuc === '13C' && m.at - end < 160 && /^\s{0,3}(?:\((?:[^()]|\([^()]{0,40}\)){0,120}\))?[\s:,;=]{0,4}$/.test(t.slice(end, m.at))))) marks.splice(k, 1);
    }
  }
  // (the first list's heading may name no nucleus, "NMR (101 MHz, DMSO-d6) δC 145": its solvent and frequency are that list's)
  if (marks[0]?.head) {
    const from = Math.max(0, marks[0].at - 160), own = /(?:^|[\s;.,])(NMR\s{0,3}:?\s{0,3}\((?:[^()]|\([^()]{0,40}\)){0,120}\)[\s:,;]{0,4})$/.exec(t.slice(from, marks[0].at));
    if (own && !/\d{1,3}[A-Z][a-z]?(?:\s?\{[^{}]{0,20}\})?[\s-]{0,3}$/.test(t.slice(from, from + own.index + 1))) marks[0].at -= own[1].length;
  }
  // where a list stops short of the next 1H or 13C mark: another nucleus's list (19F, 31P NMR) or
  // the rest of the paragraph (HRMS, IR, mp, [α]D, Rf), whose numbers aren't shifts
  const ends = [...[...t.matchAll(LIST_END)].filter((m) => !m[1] || (m[1] !== '1H' && m[1] !== '13C')), ...depts].sort((a, b) => a.index! - b.index!);
  // (but not a word inside a peak's brackets, "128.4 (C-F, 19F NMR coupled)")
  const stops = ends.map((m) => m.index!).filter((x) => !inside(x) || (t[x] === '(' && (!x || !inside(x - 1) || /[)\]}]/.test(t[x - 1]))));
  // merge marks that follow each other closely ("1H NMR ... δH" is one list)
  // (dec: whether the list holds a decimal number outside a frequency, kept as the list grows)
  const blocks: { nuc: CheckNucleus; text: string; dec?: boolean; bare?: boolean }[] = [];
  // (with no 1H or 13C mark, a list is guessed from the numbers up to the next stop. Text that
  // starts with another nucleus's list, "31P NMR (162 MHz) δ 25.3", has none to guess from; text
  // that starts with other data, "Rf 0.35 (hexanes/EtOAc 4:1); δ 7.26 (s, 1H)" or "mp 120 °C. δ …",
  // is read from after it)
  const lead = t.search(/\S/);
  const leadEnd = lead >= 0 ? ends.find((m) => m.index === lead) : undefined;
  if (!marks.length && !leadEnd?.[1]) {
    const from = leadEnd ? lead + leadEnd[0].length : 0;
    // (guessed from the list's own numbers, not an HRMS m/z after it)
    const text = withoutDecimalRatios(decimalCommas(t.slice(from, stops.find((x) => x > 0 && x >= from) ?? t.length)));
    blocks.push({ nuc: guessNucleus(text), text });
  }
  marks.forEach((m, k) => {
    const end = Math.min(k + 1 < marks.length ? marks[k + 1].at : t.length, stops.find((x) => x > m.at) ?? t.length);
    const last = blocks[blocks.length - 1];
    // (and a δH or δC written again before each shift of the same list, "δH 7.26 (…), δH 0.00 (…)",
    // goes on the list rather than starting another, which would go unchecked; only straight after a
    // comma, with no heading of its own in brackets, so a second compound's or solvent's list, "…
    // 2.10 (s, 3H). Compound 2: δH 7.30 …", "δH (DMSO-d6) …", stays a list of its own)
    // (never across data that ended the earlier list, "δH 7.26 (s, 1H), HRMS m/z 123.45. δH 2.10 …")
    const more = m.head && /,\s*$/.test(last?.text ?? '') && /^δ\s*[HC]\s*[-−]?\d/.test(t.slice(m.at))
      && !stops.some((x) => k > 0 && x > marks[k - 1].at && x < m.at);
    // (decimal commas, "7,05 (s, 1H)", as points, a list at a time)
    // (and once more without the literature's, "lit. δ 5,32, 2,12", now that its decimals are read)
    const part = withoutLiteratureShifts(withoutDecimalRatios(decimalCommas(t.slice(m.at, end))));
    // (a number with its details in brackets, "7 (s, 1H)", counts too, but only after the heading: a heading of its
    // own, "1H NMR (400 MHz, CDCl3, 298 K) of 3 (major isomer):", has a number and a bracket with no shift in it)
    const dec = (x: string) => {
      // (the heading's own numbers are none: a frequency, a temperature, "of 3 (major isomer)")
      const t = withoutHeadingNote(withoutFrequencies(withoutFrequencyBrackets(x)));
      // (a ratio's colon, "dr 3:1", starts no list)
      const d = t.search(/δ/), colon = t.search(/:(?!\d)|(?:^|\D):|:(?=\d{1,3}\s{0,3}\()/);
      // (after a δ or a colon the list has started: a number with any bracket is a peak, "170 (C=O)"; with neither, a heading may still be
      // all there is, so only a bracket that looks like a peak's details counts: "7 (s, 1H)", not "of 3 (R = 4-MeOC6H4)",
      // "3 (major isomer, 60%)" or "5 (crude)"; outside review of PR #1269)
      const from = d >= 0 ? d : colon >= 0 ? colon + 1 : -1;
      return SHIFT_DECIMAL.test(t) || (from >= 0 ? /(?:^|[^A-Za-z\d.]|δ\s?[HC])\d+\s*\(/.test(t.slice(from)) : wholeNumberPeak(t));
    };
    // (a list of bare whole numbers after the δ, "δC 170, 128, 21", counts too where a new heading follows; not where a δC is written again
    // in the same report)
    const bareList = (x: string): boolean => { const d = x.indexOf('δ'); return d >= 0 && listStartsAt(x.slice(d + 1, d + 81).replace(/^\s{0,3}[HC](?=[\s\d-])/, ''), 0); };
    if (last) { last.dec ??= dec(last.text); last.bare ??= bareList(last.text); }
    // (a heading with a header of its own after one with none of its peaks is another report's: "1H NMR (400 MHz, CDCl3), compound 3. 1H NMR
    // (500 MHz, DMSO-d6) δ …"; only after the end of a sentence or line, so never one it cites, "in accordance with the reported 1H NMR (500 MHz, …)")
    const tail = last?.text.slice(-60) ?? '';
    const another = !m.head && !!last && (/\n\s*$/.test(tail) || (/[.;]\s*$/.test(tail) && !/(?:^|[^A-Za-z])(?:lit|cf|ref)\.\s*$/i.test(tail))) && !!reportHeader(part) && !!reportHeader(last.text);
    if (last && last.nuc === m.nuc && (more || !(last.dec || (last.bare && !m.head))) && !another) { last.text += part; last.dec = last.dec || dec(part); last.bare = last.bare || bareList(part); }
    else blocks.push({ nuc: m.nuc, text: part });
  });
  const lists = blocks.map((b) => parseBlock(b.text, b.nuc, text));
  const read = lists.filter((l) => l.peaks.length), none = lists.filter((l) => !l.peaks.length && l.longNote);
  return { lists: read, leftOut: none.map((l) => l.longNote!), ...(read.length && none.length ? { leftOutOf: none.map((l) => l.nuc) } : {}) };
}

/** Whether a place in the text lies inside a pair of round brackets (one never closed doesn't count). */
function pairedInside(t: string): (at: number) => boolean {
  const spans: [number, number][] = [];
  const open: number[] = [];
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '(') open.push(i);
    else if (t[i] === ')' && open.length) {
      const a = open.pop()!;
      // (only the outermost pair is kept: an inner one lies within it)
      if (!open.length) spans.push([a, i]);
    }
  }
  return (at) => {
    let lo = 0, hi = spans.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (spans[mid][1] < at) lo = mid + 1;
      else if (spans[mid][0] > at) hi = mid - 1;
      else return true;
    }
    return false;
  };
}

function guessNucleus(t: string): CheckNucleus {
  // (a coupling constant, "J = 47.5 Hz" or "J = 47.5", a spectrometer frequency, "400.1 MHz" or "400.13-MHz", a width
  // in Hz and a temperature, "298.2 K" or "25.0 °C", is no shift; every pattern is bounded, so a long text is read in one pass)
  const shifts = withoutFrequencies(plainJSpaces(withoutSigns(t))).replace(J_READ, ' ').replace(J_ASSIGNED, ' ')
    .replace(/\d{1,5}(?:[.,]\d{1,6})?\s{0,3}-?\s{0,3}[Mm][Hh][Zz]\b/g, ' ').replace(/\d{1,5}(?:[.,]\d{1,6})?\s{0,3}[Hh][Zz]\b/g, ' ')
    .replace(/\d{1,5}(?:[.,]\d{1,6})?\s{0,3}(?:°\s{0,3}[CK]|K)\b/g, ' ');
  // (each number read whole, decimals or not, so a long run of digits is one match, not tried again from each digit)
  const v = [...shifts.matchAll(/\d+(?:\.\d+)?/g)].filter((m) => m[0].includes('.')).map((m) => Number(m[0]));
  return v.some((x) => x > 20) ? '13C' : '1H';
}

function parseBlock(given: string, nuc: CheckNucleus, /** The whole report as typed. */ typed = given): MeasuredList {
  // (as the SI Project reads it: no reference's shift in a bracket before the frequency, and no delay's time)
  const text = withoutEarlyReference(withoutDelays(given));
  const out: MeasuredList = { nuc, peaks: [] };
  // header: (400 MHz, CDCl3)
  // (one level of brackets inside it: (400 MHz, (CD3)2SO))
  // (a frequency with decimals, 125.75 MHz or with a decimal comma 125,75 MHz, is read whole)
  const head = reportHeader(text);
  // (its header's frequency, else one written before the first shift; never a later one, "cf. lit. 300 MHz")
  const freq = reportFrequency(text);
  if (freq) out.sf = Number(freq);
  // (the solvent as the SI Project reads it, reportSolvent: a part of the header naming one as the
  // Knowledge Base and known peaks do, chloroform-d, MeOD, dimethyl sulfoxide-d6, deuterium oxide, C5D5N;
  // a plain name, chloroform or benzene, is the fully deuterated solvent here, where the header names
  // the solvent, and plain acetone and methanol-d say so in a note; with no bracketed header, a solvent
  // on its own before the first δ)
  // (the one of a reference in a bracket before it too, "(CDCl3, δ 77.16) (101 MHz)")
  const named = reportSolvent(plainChars(text)) ?? (head && !head.late ? reportSolvent(plainChars(withoutDelays(given))) : null);
  if (named) { out.solvent = named.solvent; if (named.note) out.solventNote = named.note; }
  else if (head) {
    // (else a solvent's usual name anywhere in the header, "CDCl3 + D2O", from the shared table of solvents; not a
    // reference's, "CDCl3 capillary", "external reference (TMS, CDCl3)", nor the lock's: samplesOf, outside review of PR #1282)
    const sol = preferredSolvent(samplesOf(headerParts(head.before + ', ' + head.after)).join(', '));
    if (sol) out.solvent = sol.name;
  }
  if (out.solvent === 'D2O' && mostlyWater(plainChars(head ? `${head.before}, ${head.after}` : text.slice(0, Math.max(0, text.indexOf('δ')))))) out.water = true;
  // (a header after the shifts, "δ 7.26 (s, 1H) (400 MHz, CDCl3)", is taken out of the text; the shifts stay)
  // (and the shifts of a literature comparison before the list, "cf. lit. (δ 171.36, 60.49); δ 171.4, 60.5", are not measured ones)
  const own = withoutLiteratureList(text);
  // (with only conditions after a late header, "7 (ArH) (400 MHz, CDCl3), 25 C", the list ends there, as in the SI Project)
  const conditionsAfter = !!head?.late && lastNumberEnd(text) < head.index + head.length;
  let body = head && !head.late ? own.slice(head.index + head.length) : head ? own.slice(0, head.index) + ' ' + (conditionsAfter ? '' : own.slice(head.index + head.length)) : own;
  // (the list may stand in a bracket before the header's, with nothing after them, "13C NMR (δ 25.6) (101 MHz, CDCl3)")
  const early = head && !head.late ? own.slice(0, head.index) : '', at = early.search(/δ[\s:=,]{0,4}(?:ppm|[HC])?[\s:=,]{0,4}[-−]?\d/);
  // (not a literature's or a reference's there, "(lit. δ 14.0)", "(referenced to CDCl3, δ 77.16)")
  if (at >= 0 && !shiftsAfter(body) && !/(?:^|[^A-Za-z])(?:lit|cf|ref|reported|literature|reference|referenced|relative|TMS)(?![A-Za-z])/i.test(early.slice(0, at))) body = early;
  // (a frequency outside the header, "13C NMR, 100.6 MHz, δ 170.5" or a later "(cf. lit. 100.6 MHz, CDCl3)", is no shift)
  // (every one, and only a whole number: "128.45,100 MHz" is a shift and a 100 MHz)
  body = withoutFrequencies(body);
  // (a note on which compound it is, "of 3 (major isomer)", before the first shift: its number is none; outside review of PR #1244)
  body = withoutHeadingNote(body);
  const delta = body.search(/δ/);
  // Accept compact δH and δC headings while keeping leading atom labels intact.
  // (not the C or H of a label with its shift in brackets, as in "δC1 (170.5)")
  // (the δ of the heading, not one written again after a comma before a later shift of the same
  // list: "δH (400 MHz, CDCl3) 7.26 (s, 1H), δH 2.10 (s, 3H)")
  // (but a δ after the header's comma, "(101 MHz, CDCl3), δ 171, 60", is the heading: outside review of PR #1290)
  const sliced = delta >= 0 && (!/,\s*$/.test(body.slice(0, delta)) || /^[\s,]*$/.test(body.slice(0, delta)));
  // (a list that starts with a δ, or right after its heading, has started: a plain C after its first number is a carbon's)
  const started = sliced || listAfterHeading(text);
  if (sliced) body = body.slice(delta + 1);
  // (a shift with too many digits is read rounded, and said so)
  const long: LongNumber[] = [];
  body = shortenLongNumbers(body, long);
  if (sliced) body = withoutShiftLabels(body, true);
  // (and with a space before the H or C, "δ H7 (s, 1H)", where a proton's or carbon's details show that the number is the shift)
  body = body.replace(/^\s{1,3}[HC](?=(?:[-−]?\d{1,3}(?:\.\d{1,3})?|\d{1,3}\.\d{1,3}\s{0,3}[-‒–—−]\s{0,3}\d{1,3}(?:\.\d{1,3})?)\s{0,3}\(\s{0,3}(?:\d{1,3}\s{0,3}[HC]|(?:br\s{0,3})?[sdtqm]{1,4})\b)/, '');
  // ("ppm" between a shift and its brackets, as in "7.26 ppm (s, 1H)")
  body = body.replace(/(\d)\s*ppm\s*(?=\()/g, '$1 ');
  // (a δC or δH written again later in the list before a label with its shift in brackets, "δC1
  // (170.5), δC2 (141.2)": the label's number isn't a shift)
  // ("δC128 (2C)" is a shift with its count, so its δ stays: only a decimal in the brackets is a shift)
  body = body.replace(/δ\s*(?=[HC][-−]?\d+\s*\(\s*[-−]?\d+\.\d)/g, ' ');
  // (a carbon's partners in square brackets, all of protons, "170.5 [H-2, 3.4]", are none of its list)
  const squares: string[] = [];
  if (nuc === '13C') body = body.replace(/((?:\d\.\d{1,3}|(?:^|[\s,;])\d{2,3})\s{0,3}(?:ppm\s{0,3})?(?:\([^()]{0,60}\)\s{0,3})?)\[([^[\]]{1,80})\]/g, (w: string, shift: string, inside: string) => { const n = inside.match(/\d{1,3}\.\d{1,3}/g) ?? []; return n.length && n.every((x) => Number(x) < 15) ? (bareNumbers(inside) && squares.push(`[${inside}]`), shift) : w; });
  // (nor are a literature's in the bracket straight after the heading, "(101 MHz, CDCl3) (lit. 77.0)")
  body = body.replace(/^\s{0,3}\(\s{0,3}(?:cf\.?\s{0,3})?(?:lit|literature|reported)(?![A-Za-z])(?:[^()]|\([^()]{0,40}\)){0,300}\)/i, ' ');
  if (nuc === '13C') body = withoutRangeNotes(withoutRangeLabels(body));
  body = withoutGroupLabels(body, nuc === '1H' ? 'H' : 'C');
  body = withoutListLabels(body).replace(/^\s*[HC](?=\s|[:=()]|$)/, '').replace(/^(?:[\s:=()]|ppm)+/, '');
  // (labels before the shifts of a list, "C 1 171, C 2 60", "C2: 128.4", as the SI Project reads past them: withoutShiftLabels)
  body = withoutShiftLabels(body, false);
  // (a proton's label with its shift and details in brackets, "H-2 (7.26, d, J = 8.0 Hz)", as the shift with its details, as the SI Project reads it)
  if (nuc === '1H') {
    const outside = outsideBrackets();
    body = body.replace(/(^\s*|[,;]\s*)(?:CH[23]?|NH2?|OH|[A-Z][a-z]?)-?\d{1,2}[a-z'′″]{0,2}\s{0,3}\(\s{0,3}(-?\d{1,2}\.\d{1,3}(?:\s?[-‒–—−]\s?-?\d{1,2}\.\d{1,3})?)\s{0,3}(?:ppm\s{0,3})?,(?!\s{0,3}-?\d{1,2}\.\d{1,3}(?!\d|\s?H))\s{0,3}((?:[^()]|\([^()]{0,40}\)){1,120})\)/g, (w: string, pre: string, v: string, more: string, at: number, all: string) => (outside(all, at) && !RELAXATION.test(w) && !holdsAnotherShift(more) ? `${pre}${v} (${more})` : w));
  }
  // (and a carbon's, "C-2 (128.4, d, J = 8.0 Hz)", "C-3 (21.4, HMBC to 7.26)", as the SI Project reads it)
  else {
    const outside = outsideBrackets();
    body = body.replace(LABELED_CARBON_BRACKET, (w: string, pre: string, v: string, more: string, at: number, all: string) => (outside(all, at) && !holdsAnotherShift(more) ? `${pre}${v} (${more})` : w));
  }
  // (two signals of one carbon in rotamers, "δC 170/169")
  if (nuc === '13C' && delta >= 0) body = (/^\d{2,3}\/\d/.test(body) ? body.replace(/(^|[,;]\s{0,3})(\d{2,3})\/(\d{2,3})(?=\s{0,3}(?:ppm|[,;(]|$))/g, '$1$2, $3') : body).replace(/^(\d{2,3}, \d{2,3})\s{0,3}ppm/, '$1');
  // (nor the literature's after its own, "cf. lit. CDCl3: δ 7.30 (s, 1H)")
  body = withoutLaterLiterature(body);
  // (nor those in round brackets after a peak's own, "7.26 (d, 1H) (lit. 7.30 (d, J = 8.1 Hz))")
  body = body.replace(/(\)\s{0,3})\(\s{0,3}(?:cf\.?\s{0,3})?(?:lit|literature|reported)(?![A-Za-z])(?:[^()]|\((?:[^()]|\([^()]{0,40}\)){0,120}\)){0,300}\)/gi, '$1');
  const closes = bracketCloses(body), leftOut: string[] = [], range: string[] = [], readAt: [number, number][] = [];
  if (nuc === '1H') {
    // (a multiplet's range may have no details, "7.26–7.20, 2.10 (s, 3H)"; a shift alone needs its bracket, and so does a range in what follows the list)
    let peaksEnd = 0;
    const re = PROTON_PEAK;
    re.lastIndex = 0;
    for (let m: RegExpExecArray | null; (m = re.exec(body));) {
      if (tooLong(body, m)) { const end = digitsEnd(body, m.index); leftOut.push(leftOutAt(body, m.index, end)); re.lastIndex = end; continue; }
      // (a label's number: a shift may still follow it in brackets, as in "C1 (170.5)")
      if (inLabel(body, m.index)) { re.lastIndex = m.index + m[1].length; continue; }
      // (a temperature given both ways at the end of the heading, "(δ 20 (293 K)): 7.26", is no shift)
      if (m[2] === undefined && temperatureTwice(body, m.index, m.index + m[1].length)) { re.lastIndex = m.index + m[0].length; continue; }
      // ("pH 7.4 (phosphate buffer)": what the solvent is, as in a 13C list)
      if (isAcidity(body, m.index)) continue;
      // (nor "See Figure 2.1 (s)", the number of what the text turns to after the list)
      if (out.peaks.length && isCitedPeak(body, m.index, m.index + m[0].length - (m[3] ? 1 : 0))) continue;
      const a = num(m[1]), b = m[2] !== undefined ? num(m[2]) : a;
      if (m[3] === undefined && !(m[1].includes('.') && m[2]?.includes('.') && (a >= b ? a - b <= 3 : b - a <= 0.3) && /^[\s,;]{0,6}$/.test(body.slice(peaksEnd, m.index)))) continue;
      if (a > 20 || b > 20) { if (a > 0 && standsAsShift(body, m.index, m.index + m[1].length)) range.push(m[2] === undefined ? m[1] : `${m[1]}–${m[2]}`); continue; }
      if (m[3] === undefined) { peaksEnd = m.index + m[0].length; readAt.push([m.index, peaksEnd]); out.peaks.push({ value: (a + b) / 2, lo: Math.min(a, b), hi: Math.max(a, b), text: m[0].trim() }); continue; }
      const whole = peakBracket(body, m.index + m[0].length, closes);
      const p: MeasuredPeak = { value: (a + b) / 2, lo: Math.min(a, b), hi: Math.max(a, b), text: body.slice(m.index, whole.end), ...readParen(whole.details, nuc) };
      re.lastIndex = peaksEnd = whole.end;
      readAt.push([m.index, m.index + m[0].length]);
      out.peaks.push(p);
    }
  } else {
    const re = CARBON_PEAK;
    // (a whole number is a shift in the run of numbers that starts the list straight after an early header or a δ, "(101
    // MHz, CDCl3) 170, 128, 21", "C=O 170, CH 128.4", "δ 171 C, 60 CH2, 21 CH3", as the SI Project reads it (listStartsAt;
    // after a δ: outside review of PR #1282); elsewhere bare whole numbers are no shifts: years, counts)
    // (the first one with its atom's label in brackets too, "14 (C2), 21, 128.4 (C3), 130")
    // (or, with neither, after the heading's colon, "13C NMR: 171 (2×C); 97")
    const opening = delta < 0 && !head ? /^[^\d]{0,20}13C\s?(?:\{[^{}]{0,20}\})?[\s-]{0,3}NMR\s{0,3}(?:\([^()]{0,60}\)\s{0,3})?:\s{0,3}(?=(?:[3-9]\d|1\d\d|2[01]\d)(?!\d|\s?C))/.exec(body)?.[0].length ?? 0 : 0;
    let run = (delta >= 0 || (!!head && !head.late) || opening > 0) && (listStartsAt(body, opening) || LABELED_START.test(body.slice(opening, opening + 200))), runEnd = opening;
    re.lastIndex = opening;
    // (a count written before its shift, "2CH 130.1": the next shift's)
    let pending: number | undefined;
    // (a label's bracket with another shift among its details, "C-1 (128.4, d, 60.1, d)" or "C-3 (21.4 and minor 20.1)", is left out and named in the note, as in the SI Project)
    const unread = [...body.matchAll(LABELED_CARBON_BRACKET)].filter((m) => holdsAnotherShift(m[3])).map((m) => [m.index + m[1].length, m.index + m[0].length] as const).concat(otherBrackets(body)).sort((x, y) => x[0] - y[0]);
    for (let m: RegExpExecArray | null; (m = re.exec(body));) {
      const at = m.index;
      while (unread.length && unread[0][1] <= at) unread.shift();
      if (unread.length && unread[0][0] <= at) { runEnd = re.lastIndex = unread[0][1]; continue; }
      // (a number too long to be a shift is passed over, and the run goes on after it, "170, 123456789012, 128")
      if (tooLong(body, m)) { const end = digitsEnd(body, m.index); leftOut.push(leftOutAt(body, m.index, end)); if (run && RUN_GAP.test(body.slice(runEnd, m.index))) runEnd = end; re.lastIndex = end; continue; }
      // (a label's number: a shift may still follow it in brackets, as in "C1 (170.5)")
      if (inLabel(body, m.index)) { re.lastIndex = m.index + m[1].length; continue; }
      // (a compound's number with a colon after it, "of compound 1.2: 170.5", is no shift; nor, before the list starts (a δ
      // or the first shift), one with a full stop or closing bracket and more numbers after it, "of compound 1.2. 170.5",
      // "(entry 3.1) 170.5". In the list it is one, also at its end: "minor isomer 170.9, 60.1", "…; minor isomer 21.04.")
      if (!m[2] && NAMES_COMPOUND.test(body.slice(Math.max(0, m.index - 12), m.index)) && (/^\s{0,3}:/.test(body.slice(m.index + m[1].length, m.index + m[1].length + 4))
        || (delta < 0 && !out.peaks.length && conditionsToColon(body, m.index, m.index + m[1].length))
        || (delta < 0 && !out.peaks.length && /^\s{0,3}(?:\.(?!\d)|\))[^\d]*\d/.test(body.slice(m.index + m[1].length))))) continue;
      // (nor, after the list, the number of a compound or table the text turns to, "See compound 1.2.")
      if (isAcidity(body, m.index) || (out.peaks.length && isCited(body, m.index))) { run = false; continue; }
      if (run && !RUN_GAP.test(body.slice(runEnd, m.index))) run = false;
      // (a list of the product's starts again after another's, "170.5. Product 45, 29.70, 22.65")
      const named = run ? null : /(?:^|[^A-Za-z])((?:Product|Compound)\s{1,3})$/.exec(body.slice(Math.max(0, m.index - 12), m.index));
      if (named && !isCited(body, m.index) && listStartsAt(body, m.index - named[1].length)) { run = true; runEnd = m.index; }
      // (nor are the locants of a name in the list, "21.0, 1,2,3-trichlorobenzene")
      const locants = locantsEnd(body, m.index);
      // (and the run of whole numbers goes on past the name, "170, 128, 1,2-Dichloroethane-d4 43, 21")
      if (locants >= 0) { re.lastIndex = locants + /^(?:[A-Za-z()[\]'-]|\d{1,2}(?![\d.)])){0,60}/.exec(body.slice(locants, locants + 64))![0].length; if (run) runEnd = re.lastIndex; continue; }
      // (a count of carbons, "2C" or "2xC" (carbonCountAt), is no shift, as in the SI Project: it is the count of the shift
      // just before it, "130.1 2C", "130.1, 2C", "130.1 CH, 2C", or, with a shift straight after it and a comma or nothing
      // before it, of that one, "C=O 171.2, 2CH 130.1"; the run goes on past it)
      const gap = body.slice(runEnd, m.index);
      const count = m[2] === undefined && !m[1].includes('.') ? carbonCountAt(body, m.index, out.peaks.length > 0 && /^\s{1,3}$/.test(gap)) : null;
      if (count) {
        const last = out.peaks[out.peaks.length - 1];
        if (/^\s{1,3}[-−]?\d/.test(body.slice(count.end, count.end + 5)) && (!last || /[,;\n]/.test(gap))) pending = count.n;
        else if (last && COUNT_GAP.test(gap)) last.n ??= count.n;
        runEnd = re.lastIndex = count.end;
        continue;
      }
      // (a number with a unit after it, or a year, is a condition and no shift, and ends the list's first run: "170.5,
      // 128.4; 16 scans", "…, 25 °C", "(101 MHz, CDCl3), 25.0 °C" after the shifts; isCarbonCondition, as the SI Project reads
      // them; outside review of PR #1282)
      // (nor "at 25.0C", with the C glued to it: gluedCarbon)
      if (!m[3] && m[1].includes('.') && body[m.index + m[0].length] === 'C' && !gluedCarbon(body, m.index, m.index + m[0].length, m[1])) { run = false; continue; }
      if (temperatureTwice(body, m.index, m.index + m[1].length) || (!m[3] && isCarbonCondition(body, m.index, m.index + m[0].length, started || out.peaks.length > 0))) { run = false; continue; }
      // (any other word that starts with a whole number, "3F", is no shift either, and the run goes on past it; but one with a
      // multiplicity's letter, its unit or, above 100, a bare C is, "171, 162d, 115", "14ppm", "171C")
      if (!m[3] && m[2] === undefined && !m[1].includes('.')) {
        const rest = body.slice(re.lastIndex, re.lastIndex + 14), word = /^[A-Za-z][\w=]{0,12}/.exec(rest);
        if (word && !MULTIPLET_LETTER.test(rest) && word[0] !== 'ppm' && !(word[0] === 'C' && Number(m[1]) > 100)) { runEnd = re.lastIndex += word[0].length; continue; }
      }
      // (but a range's start is one whose end has decimals close to it, "δC76 – 77.5")
      // (and one with a bare C after it is a shift with its label, "171.4, 60 C")
      if (!m[1].includes('.') && !m[3] && !run && !((started || out.peaks.length > 0) && labeledCarbon(body, m.index, m.index + m[0].length)) && !(m[2]?.includes('.') && num(m[2]) > num(m[1]) && num(m[2]) - num(m[1]) <= 5 && !out.peaks.length && !NAMES_COMPOUND.test(body.slice(Math.max(0, m.index - 12), m.index)))) continue;
      const a = num(m[1]), b = m[2] !== undefined ? num(m[2]) : a;
      const whole = m[3] ? peakBracket(body, m.index + m[0].length, closes) : null;
      // (a number no carbon's shift can be, "1234" in "170, 1234, 128, 21", is passed over with its bracket, and the run goes on after a bare
      // one between commas; not "; 310 (M+), 105, 77")
      const large = m[2] === undefined ? largeShift(a, !m[1].includes('.'), gap, body.slice(m.index + m[1].length, m.index + m[1].length + 24), out.peaks[0]?.value, out.peaks[out.peaks.length - 1]?.value) : 'shift';
      if (large === 'end') break;
      if (large === 'skip') { if (a > MAX_CARBON && standsAsShift(body, m.index, m.index + m[1].length)) range.push(m[1]); if (run) runEnd = re.lastIndex; continue; }
      if (Math.min(a, b) < -50 || Math.max(a, b) > MAX_CARBON) { if (standsAsShift(body, m.index, m.index + m[1].length)) range.push(m[2] === undefined ? m[1] : `${m[1]}–${m[2]}`); if (whole) re.lastIndex = whole.end; if (run && !whole && (/^\s{0,3},\s{0,3}$/.test(gap) || (!out.peaks.length && !gap.trim()))) runEnd = re.lastIndex; continue; }
      const p: MeasuredPeak = { value: (a + b) / 2, lo: Math.min(a, b), hi: Math.max(a, b), text: whole ? body.slice(m.index, whole.end) : m[0], ...(whole ? readParen(whole.details, nuc) : {}) };
      if (whole) re.lastIndex = whole.end;
      else if (MULTIPLET_LETTER.test(body.slice(re.lastIndex, re.lastIndex + 5))) re.lastIndex++;
      if (pending !== undefined) { p.n ??= pending; pending = undefined; }
      out.peaks.push(p);
      readAt.push([m.index, m.index + m[0].length]);
      runEnd = re.lastIndex;
    }
  }
  const shifts = out.peaks.flatMap((p) => [p.lo, p.hi]);
  const note = longNumberNote(long, shifts, leftOut, { range, groups: unreadGroups(body, readAt, typed), squares, carbon: nuc === '13C' });
  if (note) out.longNote = note;
  return out;
}
/** A list whose first shift has a bracket after it and another number next, "14 (C2), 21", "170.5 (C1), 14 (C2), 21", "170.5 (C=O), 128, 60", "197 (q, JCF = 32.1 Hz); 135". */
const LABELED_START = /^[-−]?\d{1,3}(?:\s{0,3}|\.\d{1,3}\s{0,3}(?=\(C-?\d|\((?:C=[ONSC]|C[qNO]?|(?:[ON]?C)?H[23]?|[ONS]?Me|Ar(?:-?CH?)?|Ph|[sdtq]|\d{1,2}\s?C)\)\s{0,3}[,;]\s{0,3}\d{2,3}\s{0,3}(?:[,;(]|\.?\s{0,3}$)))\((?:[^()]|\([^()]{0,40}\)){1,60}\)\s{0,3}[,;]\s{0,3}[-−]?\d/;
/** What may stand between a count of carbons with no bracket, "2C" (carbonCountAt), and the shift before it: its "ppm", a carbon's label and a comma. */
const COUNT_GAP = /^(?:\s{0,3}ppm(?![A-Za-z]))?(?:\s{1,3}C(?:q|[HD][23₂₃]?)?)?\s{0,3},?\s{0,3}$/;
/** What may stand between two shifts of a list's first run: a carbon's label after the shift before ("171 C, 60 CH2";
 *  outside review of PR #1282), a comma, semicolon or line break, and a short label ("CH"). */
const RUN_GAP = /^(?:\s{1,3}C(?:q|[HD][23₂₃]?)?(?![A-Za-z\d{=≡(‐‑‒–—−-]))?[\s,;]{0,8}(?:(?:[A-Z][A-Za-z0-9=]{0,5}|Product|Compound)\s{1,3})?$/;

/**
 * A peak's brackets, `from` being the place just after its "(": their details and where they end. Brackets inside them, a J label
 * "J(C,P)", are counted. A bracket never closed, "(2H, J(H,P) = 12.0 Hz, s (broad" or "(d, J = 8 Hz, 2H, 1.25 (s, 3H)", has all
 * the text after its "(" as its details, up to the next peak ("…, 1.2 (s, 3H)", "…. 1.2 (s, 3H)", "… 1.2 (s, 3H)": the reader goes
 * on there) or a bare decimal after its Hz ("J(C,P) = 245.0 Hz, 128.5, 77.2"), or with no J ("(2C, 128.5, 77.2"), or the end of the text, so the multiplicity after
 * a label is read, the label's P is not, and the peaks after it are not lost (outside review of PRs #1244 and #1269).
 */
function peakBracket(body: string, from: number, closes: (open: number) => number): { details: string; end: number } {
  const close = closes(from - 1);
  const limit = close >= 0 ? close : body.length;
  const stop = bracketStop(body, from, limit, close < 0);
  // (a ")" just before the stop is the peak's own, whose label was left open: "(d, J(H,H = 8.5 Hz, 2H), 6.85 (…" keeps its 2H)
  if (stop >= 0) return { details: close < 0 ? body.slice(from, stop).replace(/\)\s*$/, '') : body.slice(from, stop), end: stop };
  return { details: body.slice(from, limit), end: close >= 0 ? close + 1 : body.length };
}

/** Reads "(dd, J = 15.9, 7.1 Hz, 2H)" or "(2C)". */
function readParen(s: string, nuc: CheckNucleus): Partial<MeasuredPeak> {
  const out: Partial<MeasuredPeak> = {};
  // (the multiplicity is the first part that is one, wherever it comes: "(d, J = 8.0 Hz, 2H)",
  // "(2H, d, J = 8.0 Hz)", "(2H, ArH, d, J = 8.0 Hz)", "(H-3, d, J = 7 Hz, 1H)", "(2H, J = 7.0 Hz,
  // t)", "(3F, s)"; a letter before a hyphen or dash is a name, so "t-Bu" (or "t‑Bu" with a
  // non-breaking hyphen) is no triplet; nor one before a number and a letter other than a count,
  // so "D2O exchangeable" is no doublet, while "s2H" is a singlet of two H. With no part a
  // multiplicity, none is read: "(t-Bu, 9H)" has none)
  const mult = peakMultiplicity(s);
  if (mult) out.mult = mult;
  // (J labeled by its position or its nuclei too: "J(C,F) = 21.5 Hz", "JCF = 21.5 Hz", "3JC–F =
  // 8.1 Hz", "²JCF", "J₂", "J1,2 3.6 Hz", "J_CF", "J_{CF}", "JF", "JC−F" with a minus sign or a
  // non-breaking hyphen, and with a colon, ≈ or ~, or nothing, before the value: "JC-F: 245 Hz",
  // "J(C–F) 245 Hz". The J stands alone, after no letter)
  // (its dashes as plain hyphens first, as the SI Project checks read them: a figure dash or a horizontal bar,
  // "J 19F‒1H" or "J 19F―1H"; outside review of PR #1244)
  const read = [...plainJSpaces(s = withoutUncertainties(s)).matchAll(J_READ)].flatMap((m) => [...m[1].matchAll(J_VALUE)].map((v) => ({ v: Number(v[0].replace(',', '.')), at: m.index })));
  // "J = 15.9 Hz, 7.1 Hz" (or "15.9 Hz and 7.1 Hz", "15.9 Hz & 7.1 Hz": an "and" or "&" after Hz)
  // puts later values outside the first match
  // (a comma between digits is a decimal comma: "J = 7,5 Hz" is one value, "21,1 Hz and 7,9 Hz" two)
  // (the comma's own check looks at the character before it, so the Hz just read isn't taken from the next value: "15.9 Hz, 7.1 Hz, 2.0 Hz")
  const later = [...s.matchAll(LATER_HZ), ...s.matchAll(/[Hh][Zz]\s*(?:and|AND|&)\s*(\d+(?:[.,]\d+)?)(?=\s*[Hh][Zz])/g)];
  const had = new Set(read.map((x) => x.v));
  for (const m of later) { const v = Number(m[1].replace(',', '.')); if (!had.has(v)) { had.add(v); read.push({ v, at: m.index }); } }
  if (read.length) {
    // (as written, for the drawn multiplet, whose first letter has the first J; and largest first, to compare with the predicted ones)
    const written = read.sort((a, b) => a.at - b.at).map((x) => x.v).filter((x) => Number.isFinite(x) && x > 0);
    out.j = [...written].sort((a, b) => b - a);
    if (written.some((x, i) => x !== out.j![i])) out.jWritten = written;
  }
  const n = peakCount(s, nuc === '1H' ? 'H' : 'C');
  if (n !== null) out.n = n;
  return out;
}

// ---------------------------------------------------------------------------------------------
// Matching

/** How far a measured peak is from a shift, ppm (0 inside a range). */
const dist = (p: MeasuredPeak, v: number) => (v < p.lo ? p.lo - v : v > p.hi ? v - p.hi : 0);

/** Multiplet letters, ignoring br/app; null when nothing can be compared (m, br, missing). */
function pattern(m?: string): string | null {
  if (!m) return null;
  const w = m.replace(/^(br|app)\s*/, '');
  return !w || w === 'm' || w === 'br' ? null : w;
}

/** The widest range, ppm, a solvent's residual or water peak is listed as in a 1H list. */
const SOLVENT_WIDTH = 0.05;
/** How far, ppm, the second 13C signal of one row's carbons may be from the first and from the prediction: menthol's isopropyl CH₃ are 5.0 apart (21.80 and 16.80: Härtner & Reinscheid, J. Mol. Struct. 2008, 872, 145). */
const PAIR_GAP = 6;
/** The same for two groups on a double bond: the two CH₃ of a terpene's (CH₃)₂C=CH are about 8 apart. */
const DOUBLE_BOND_GAP = 9;

/** A 13C peak taken as the other signal of a row's two carbons, and the impurity it may be instead. */
export interface SecondSignal { peak: number; row: number; maybe?: string }

/** A cost no assignment takes: a row barred from a peak (checkData). */
const BARRED = 1e6;

/** Tolerances: below these a difference is never called off. */
const TOL: Record<CheckNucleus, { shift: number; unmatched: number }> = { '1H': { shift: 0.1, unmatched: 4 }, '13C': { shift: 2, unmatched: 4 } };

/** Compares a measured list with the predicted rows. known: solvent and impurity peaks to name extra peaks. */
export function checkData(list: MeasuredList, rows: PredictedRow[], known: KnownPeak[] = []): CheckResult {
  const nuc = list.nuc, tol = TOL[nuc];
  const peaks = list.peaks;
  const hasN = nuc === '1H' ? peaks.some((p) => p.n !== undefined) : false;
  // capacity of each peak, in units (H for 1H; atom sets for 13C, one per listed peak unless "(2C)");
  // a 1H peak listed without an integral takes what fits, as in a list with none; where other peaks
  // have one, a single peak without one (not a range or an m, which may cover several sets of H)
  // takes no more than one set (the most H of any row), so it, perhaps an impurity's, can't take the
  // H of several rows and hide that the integrals fall short
  const counted = (p: MeasuredPeak) => hasN && p.n !== undefined;
  // (any point peak but an m or br, whatever else its brackets say: "2.05 (CH3)", "(J = 7.1 Hz)";
  // though not one its brackets say covers several sets of H: "7.30 (Ph)", "(ArH)", "(complex)")
  const single = (p: MeasuredPeak) => hasN && p.n === undefined && p.hi <= p.lo && !(p.mult && pattern(p.mult) === null)
    && !/\b(?:Ph|Ar\w*|aryl|arom\w*|complex|overlap\w*|mult\w*|bm|br)\b/i.test(p.text);
  const units = rows.map((r) => (nuc === '1H' ? Math.max(1, Math.round(r.n)) : 1));
  const oneSet = Math.max(1, ...units);
  const cap = peaks.map((p) => (nuc === '1H' ? (counted(p) ? Math.round(p.n!) : single(p) ? oneSet : 1e6) : Math.max(1, p.n ?? 1)));
  const sig = (r: PredictedRow) => Math.max(r.spread, tol.shift / 2);
  // peaks on the solvent's own residual or water shift: a compound peak can hide there, but
  // only when nothing else fits (a wide range, "1.70–1.55 (m, 2H)" over water's 1.56, is no solvent's narrow peak)
  const solventPeak = peaks.map((p) => !(nuc === '1H' && p.hi - p.lo > SOLVENT_WIDTH) && known.some((q) => (q.name === 'Water' || q.name.startsWith('Residual')) && dist(p, q.shift) <= (nuc === '1H' ? 0.02 : 0.2)));
  const cost = (r: PredictedRow, p: MeasuredPeak, pi: number) => {
    // (one that exchanged with the solvent's deuterium is not seen, so no peak is its; an amide's, slow to exchange, may still be, near where it usually comes)
    if (r.gone && !(r.range && p.hi >= r.range[0] && p.lo <= r.range[1] + 1)) return BARRED;
    // OH/NH move with concentration and water: almost any peak will do, the integral decides
    let c = r.exchangeable ? 0.5 + 0.1 * (r.range ? Math.max(0, r.range[0] - p.hi, p.lo - r.range[1]) : dist(p, r.shift)) : dist(p, r.shift) / sig(r);
    const a = pattern(r.mult), b = pattern(p.mult);
    if (nuc === '1H' && !r.exchangeable && a && b && a !== b) c += 0.5;
    if (solventPeak[pi]) c += 2;
    return c;
  };
  // (beyond its capacity a peak with an integral takes more at a cost, the integral being rarely
  // exact; a single peak without one, in a list with integrals, none: it has no integral to be off)
  const overflow = nuc === '1H' ? (hasN ? (pi: number) => (single(peaks[pi]) ? Infinity : 2.5) : 0) : 1.5;
  // (and such a single peak takes the H of one row only, the one given most of it: a 9H and two
  // 3H rows can't all sit on one bare singlet; the others are matched again without it)
  const costs = rows.map((r) => peaks.map((p, pi) => cost(r, p, pi)));
  let flow = minCostAssign(units, cap, costs, (k) => (rows[k].exchangeable ? 1.5 : tol.unmatched), overflow);
  // (the row kept is the one given most H, then one that doesn't exchange, then the nearest; every
  // shared peak is settled in one pass before matching again)
  const better = (k: number, b: number, pi: number) => flow[k][pi] !== flow[b][pi] ? flow[k][pi] > flow[b][pi]
    : !!rows[k].exchangeable !== !!rows[b].exchangeable ? !rows[k].exchangeable : costs[k][pi] < costs[b][pi];
  // (the peak holding most of a row's units, the nearest of several alike)
  const mainPeak = (k: number): number | null => {
    let best: number | null = null;
    flow[k].forEach((u, pi) => { if (u > 0 && (best === null || u > flow[k][best] || (u === flow[k][best] && dist(peaks[pi], rows[k].shift) < dist(peaks[best], rows[k].shift)))) best = pi; });
    return best;
  };
  const farOff = (r: PredictedRow, half: boolean): number => Math.max(2 * r.spread, r.pairs && half ? 1 : tol.shift);
  // (a part of a row's H on another peak than its own, too far away to be of it. The two H of a CH2, or each half of
  // several, may be up to 1 ppm apart, as diastereotopic ones are)
  const tooFar = (k: number): number[] => {
    if (nuc !== '1H' || rows[k].exchangeable) return [];
    const main = mainPeak(k), r = rows[k];
    return flow[k].flatMap((u, pi) => (u > 0 && pi !== main && dist(peaks[pi], r.shift) > farOff(r, 2 * u === units[k]) ? [pi] : []));
  };
  // bounded: one round for each peak and row
  for (let round = 0; round < peaks.length + rows.length; round++) {
    const far = rows.map((_r, k) => tooFar(k));
    far.forEach((pis, k) => {
      if (!pis.length) return;
      for (const pi of pis) costs[k][pi] = BARRED;
      // (after a few rounds with every other peak as far off, or a long list, whose peaks come up one at a time, would take
      // minutes; not at once, as another signal may take this one's peak, and one far off is then all it has)
      const main = mainPeak(k);
      // (the other H of a CH2 may be up to 1 ppm away, so those peaks are left for longer)
      if (round >= 12) peaks.forEach((p, pi) => { if (pi !== main && dist(p, rows[k].shift) > farOff(rows[k], round < 40)) costs[k][pi] = BARRED; });
    });
    const shared = peaks.map((_p, pi) => pi).filter((pi) => nuc === '1H' && single(peaks[pi]) && rows.filter((_r, k) => flow[k][pi] > 0).length > 1);
    if (!shared.length && !far.some((x) => x.length)) break;
    for (const pi of shared) {
      const keep = rows.reduce((b, _r, k) => (flow[k][pi] > 0 && better(k, b, pi) ? k : b), rows.findIndex((_r, k) => flow[k][pi] > 0));
      rows.forEach((_r, k) => { if (k !== keep) costs[k][pi] = BARRED; });
    }
    flow = minCostAssign(units, cap, costs, (k) => (rows[k].exchangeable ? 1.5 : tol.unmatched), overflow);
  }
  const impurity = (p: MeasuredPeak) => known.map((q) => ({ q, d: Math.abs(q.shift - p.value) })).filter((x) => x.d <= (nuc === '1H' ? 0.03 : 0.3)).sort((a, b) => a.d - b.d)[0]?.q.name;
  const second = nuc === '13C' ? freeCarbonPeaks() : [];
  /**
   * 13C peaks no carbon took: that of a carbon now sharing another's peak, when so near that it would
   * have taken this one had it been the only one; or the second signal of carbons one row holds
   * (signals), of as many as the row still has, "26.0 (2C), 18.0 (2C)" for four CH₃.
   */
  function freeCarbonPeaks(): SecondSignal[] {
    const pairs: SecondSignal[] = [];
    const load = peaks.map((_p, pi) => flow.reduce((t, f) => t + f[pi], 0));
    const mains = rows.map((_r, k) => mainPeak(k));
    const carbons = (pi: number): number => peaks[pi].n ?? 1;
    const fits = (pi: number, k: number, shared: boolean): boolean => {
      const on = mains[k];
      if (on === null || load[pi] > 0 || pairs.some((x) => x.peak === pi)) return false;
      return shared ? load[on] > cap[on] && takes(pi, k) : isSecond(pi, k);
    };
    // (near enough that the row would take it were it the only peak)
    const takes = (pi: number, k: number): boolean => carbons(pi) <= 1 && !impurity(peaks[pi]) && dist(peaks[pi], rows[k].shift) < tol.unmatched * sig(rows[k]);
    const isSecond = (pi: number, k: number): boolean => {
      const p = peaks[pi], r = rows[k], on = mains[k];
      if (on === null || on === pi) return false;
      const gap = r.onDouble ? DOUBLE_BOND_GAP : PAIR_GAP;
      const seen = pairs.filter((x) => x.row === k);
      return seen.reduce((t, x) => t + carbons(x.peak), carbons(on) + carbons(pi)) <= r.n && dist(p, peaks[on].value) <= gap && dist(p, r.shift) <= gap && seen.length + 1 < (r.signals ?? 1);
    };
    const move = (k: number, pi: number): void => {
      load[mains[k]!]--;
      mains[k] = pi;
      load[pi] = 1;
      flow[k] = flow[k].map((_u, x) => (x === pi ? 1 : 0));
    };
    // (the nearest first, and a peak an impurity may give last)
    const free = peaks.map((_p, pi) => pi).filter((pi) => load[pi] === 0 && !solventPeak[pi]);
    const options = free.flatMap((pi) => rows.flatMap((r, k) => [true, false].filter((shared) => fits(pi, k, shared))
      .map((shared) => ({ pi, k, shared, far: dist(peaks[pi], r.shift) + (impurity(peaks[pi]) ? 1000 : 0) }))))
      .sort((x, y) => x.far - y.far);
    for (const { pi, k, shared } of options) {
      if (!fits(pi, k, shared)) continue;
      if (shared) move(k, pi);
      else pairs.push({ peak: pi, row: k, maybe: impurity(peaks[pi]) });
    }
    // (or the free peak is that of a carbon now on a pair's second signal: geraniol's CH₃ at 16 has taken the 17.7 of its
    // (CH₃)₂C=CH)
    for (const pi of free) {
      if (load[pi] > 0 || pairs.some((x) => x.peak === pi)) continue;
      const pairOf = (from: number): number => rows.findIndex((_r, k) => isSecond(from, k));
      const alone = rows.findIndex((_r, k) => mains[k] !== null && load[mains[k]!] === 1 && (peaks[mains[k]!].n ?? 1) <= 1 && takes(pi, k) && pairOf(mains[k]!) >= 0);
      if (alone < 0) continue;
      const from = mains[alone]!;
      pairs.push({ peak: from, row: pairOf(from), maybe: impurity(peaks[from]) });
      move(alone, pi);
    }
    return pairs;
  }
  const out: RowMatch[] = rows.map((r, k) => {
    // the peak holding most of the row's units
    const best = mainPeak(k);
    if (best === null) return { row: k, peak: null, delta: 0, status: 'missing' as CheckStatus };
    const p = peaks[best];
    const d = r.shift < p.lo ? p.lo - r.shift : r.shift > p.hi ? p.hi - r.shift : 0;
    const off = !r.exchangeable && Math.abs(d) > Math.max(2 * r.spread, tol.shift);
    const m: RowMatch = { row: k, peak: best, delta: d, status: off ? 'off' : 'ok' };
    if (nuc === '1H' && !r.exchangeable) {
      const a = pattern(r.mult), b = pattern(p.mult);
      if (a && b && a !== b) m.pattern = `predicted ${r.mult}${r.j?.length ? `, J = ${r.j.map((x) => x.toFixed(1)).join(', ')} Hz` : ''}`;
      else if (a && b && r.j?.length && p.j?.length === r.j.length) {
        const worst = Math.max(...r.j.map((x, i) => Math.abs(x - p.j![i])));
        if (worst > 1.5) m.pattern = `J = ${p.j.map((x) => x.toFixed(1)).join(', ')} Hz, predicted ${r.j.map((x) => x.toFixed(1)).join(', ')} Hz`;
      }
    }
    return m;
  });
  // (what is still too far away after the last round is no match: the peak is an extra one)
  rows.forEach((_r, k) => { for (const pi of tooFar(k)) flow[k][pi] = 0; });
  // measured peaks with units left over
  const used = peaks.map((_, pi) => rows.reduce((t, _r, k) => t + flow[k][pi], 0) + (second.some((x) => x.peak === pi) ? 1 : 0));
  const extras: ExtraPeak[] = [];
  peaks.forEach((p, pi) => {
    // (a 13C peak of several carbons, "(2C)", keeps those its matched rows' carbons leave over)
    const left = nuc === '1H' ? (counted(p) ? p.n! - used[pi] : used[pi] ? 0 : 1) : (p.n ?? 1) - rows.reduce((t, r, k) => t + flow[k][pi] * r.n, 0);
    if (left < (nuc === '1H' ? 0.3 : 1) && !(nuc === '1H' && counted(p) && used[pi] === 0 && p.n! >= 0.1)) return;
    if (used[pi] > 0 && nuc === '1H' && left < 0.6) return;
    if (second.some((x) => x.peak === pi)) return;
    extras.push({ peak: pi, n: Math.round(left * 100) / 100, maybe: impurity(p) });
  });
  // totals
  const structureTotal = rows.reduce((t, r) => t + r.n, 0);
  const extraUnits = extras.reduce((t, e) => t + e.n, 0);
  // (a 1H peak without an integral counts as 0 H, as the SI Project's check counts it, and is said below: maintainer, 2026-12-21)
  const listTotal = nuc === '1H'
    ? (hasN ? peaks.reduce((t, p) => t + (counted(p) ? p.n! : 0), 0) - extras.reduce((t, e) => t + (counted(peaks[e.peak]) ? e.n : 0), 0) : null)
    : peaks.reduce((t, p) => t + (p.n ?? 1), 0) - extraUnits;
  const visible = rows.map((_, k) => k).filter((k) => !rows[k].exchangeable);
  const found = visible.filter((k) => out[k].peak !== null).length;
  return { nuc, rows: out, extras, findings: findings(list, rows, out, extras, second, found, visible.length, listTotal, structureTotal), found, expected: visible.length, measuredTotal: listTotal, structureTotal, matched: used, ...(second.length ? { second } : {}) };
}

// (with the minus sign, ui-style S27, and none on a value that rounds to zero: 0.00, not −0.00;
// src/ui/minus-text.ts fixedText writes shifts the same way)
const f2 = (v: number, nuc: CheckNucleus) => { const t = v.toFixed(nuc === '1H' ? 2 : 1); return Number(t) === 0 ? t.replace('-', '') : t.replace('-', '−'); };

function peakName(p: MeasuredPeak, nuc: CheckNucleus): string {
  const where = p.hi > p.lo ? `${f2(p.hi, nuc)}–${f2(p.lo, nuc)}` : f2(p.value, nuc);
  const bits = [p.mult, p.n !== undefined ? `${p.n}${nuc === '1H' ? 'H' : 'C'}` : ''].filter(Boolean);
  return bits.length ? `${where} (${bits.join(', ')})` : where;
}

/** "7.26 has no integral, so it counts as 0 H in the total.": said by Check NMR Data and the SI Project's check alike. */
export function noIntegralText(names: readonly string[]): string {
  const more = names.length - 5;
  const shown = more > 1 ? `${names.slice(0, 5).join(', ')} and ${more} more` : names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
  return names.length === 1 ? `The peak at ${shown} has no integral, so it counts as 0 H in the total.` : `The peaks at ${shown} have no integral, so they count as 0 H in the total.`;
}

function findings(list: MeasuredList, rows: PredictedRow[], m: RowMatch[], extras: ExtraPeak[], second: SecondSignal[], found: number, expected: number, listTotal: number | null, structureTotal: number): Finding[] {
  const nuc = list.nuc, unit = nuc === '1H' ? 'H' : 'C';
  const out: Finding[] = [];
  const sig = nuc === '1H' ? 'signals' : 'carbons';
  const tot = listTotal !== null ? ` · ${nuc === '1H' ? 'integrals' : 'listed'} ${+listTotal.toFixed(1)}${unit}, structure ${structureTotal}${unit}` : '';
  out.push({ severity: found >= expected - (expected > 6 ? 1 : 0) ? 'ok' : 'warn', text: `${found} of ${expected} predicted ${sig} found${tot}` });
  if (list.solventNote) out.push({ severity: 'warn', text: list.solventNote });
  if (list.longNote) out.push({ severity: 'warn', text: list.longNote });
  for (const e of extras) {
    const p = list.peaks[e.peak];
    const solvent = e.maybe && (e.maybe === 'Water' || e.maybe.startsWith('Residual'));
    if (solvent) out.push({ severity: 'info', peak: e.peak, text: `${peakName(p, nuc)}: ${e.maybe === 'Water' ? 'water' : e.maybe!.replace('Residual', 'residual')}.` });
    // (part of a peak counted for more than one, one carbon of a "128.5 (2C)", says how much: the rest matched)
    else if (p.n !== undefined && e.n > 0 && e.n < p.n) out.push({ severity: 'bad', peak: e.peak, text: `${peakName(p, nuc)}: ${+e.n.toFixed(2)}${unit} of its ${+p.n.toFixed(2)}${unit} ${+e.n.toFixed(2) <= 1 ? 'has' : 'have'} no match in the structure.${e.maybe ? ` ${e.maybe}?` : ''}` });
    else out.push({ severity: 'bad', peak: e.peak, text: `${peakName(p, nuc)} has no match in the structure.${e.maybe ? ` ${e.maybe}?` : ''}` });
  }
  for (const x of second) out.push({ severity: 'info', row: x.row, peak: x.peak, text: `${peakName(list.peaks[x.peak], nuc)} is taken as a second signal of ${rows[x.row].label}: two carbons that look alike can each give one in a molecule with a stereocenter, on a double bond or on an amide’s N.${x.maybe ? ` ${x.maybe}?` : ''}` });
  m.forEach((x, k) => {
    const r = rows[k];
    if (x.status === 'off') out.push({ severity: 'warn', row: k, peak: x.peak!, text: `${peakName(list.peaks[x.peak!], nuc)} is ${f2(Math.abs(x.delta), nuc)} ppm from ${r.label}'s prediction (${f2(r.shift, nuc)} ±${f2(r.spread, nuc)}). Check the assignment or the structure.` });
    else if (x.status === 'missing' && !r.exchangeable) out.push({ severity: 'warn', row: k, text: `No peak for ${r.label} (predicted ${f2(r.shift, nuc)}${nuc === '1H' ? `, ${r.n}H` : ''}).` });
    else if (x.status === 'missing' && r.exchangeable) out.push({ severity: 'info', row: k, text: `${r.label} not listed: ${r.gone ? 'it exchanges with the solvent’s deuterium, so it is not seen' : 'it exchanges, so it is often broad or not seen'}.` });
  });
  m.forEach((x, k) => { if (x.pattern) out.push({ severity: 'info', row: k, peak: x.peak ?? undefined, text: `${peakName(list.peaks[x.peak!], nuc)}: ${x.pattern}.` }); });
  // (peaks without an integral in a list with integrals: they count as 0 H, so say so)
  // (one that is a solvent's or impurity's is named as that above)
  const named = new Set(extras.filter((e) => e.maybe).map((e) => e.peak));
  const bare = nuc === '1H' && listTotal !== null ? list.peaks.filter((p, pi) => p.n === undefined && !named.has(pi)) : [];
  if (bare.length) out.push({ severity: 'info', text: noIntegralText(bare.map((p) => peakName(p, nuc))) });
  if (listTotal !== null && Math.abs(listTotal - structureTotal) >= 1 && nuc === '1H') {
    const exch = rows.filter((r, k) => r.exchangeable && m[k].peak === null).reduce((t, r) => t + r.n, 0);
    if (Math.abs(listTotal + exch - structureTotal) >= 1) out.push({ severity: 'warn', text: `The integrals add up to ${+listTotal.toFixed(1)}H; the structure has ${structureTotal}H.` });
  }
  if (nuc === '13C' && listTotal !== null && listTotal < expected) out.push({ severity: 'info', text: `${expected} different carbons are expected; the list has ${listTotal}.` });
  return out;
}

/**
 * Min-cost assignment of row units to peak capacity (successive shortest paths; the problem is
 * small). Each row's units can also go unmatched at unmatchedCost(row) per unit, and a peak can
 * take units beyond its capacity at overflow per unit (integrals are rarely exact; a function gives
 * each peak its own).
 * Returns flow[row][peak] in units.
 */
function minCostAssign(units: number[], cap: number[], cost: number[][], unmatchedCost: (row: number) => number, overflow: number | ((peak: number) => number)): number[][] {
  const over = typeof overflow === 'number' ? () => overflow : overflow;
  const R = units.length, P = cap.length;
  const flow = units.map(() => new Array(P).fill(0));
  const load = new Array(P).fill(0);
  // nodes: 0 source, 1..R rows, R+1..R+P peaks, R+P+1 sink
  const S = 0, T = R + P + 1, N = T + 1;
  const left = [...units];
  for (let guard = 0; guard < 10000; guard++) {
    if (left.every((u) => u === 0)) break;
    // Bellman-Ford over the residual graph
    const dist = new Array(N).fill(Infinity), prev: [number, number][] = new Array(N);
    dist[S] = 0;
    for (let it = 0; it < N; it++) {
      let changed = false;
      const relax = (a: number, b: number, c: number, tag: number) => { if (dist[a] + c < dist[b] - 1e-12) { dist[b] = dist[a] + c; prev[b] = [a, tag]; changed = true; } };
      for (let r = 0; r < R; r++) if (left[r] > 0) relax(S, 1 + r, 0, 0);
      for (let r = 0; r < R; r++) {
        relax(1 + r, T, unmatchedCost(r), -1); // unmatched
        for (let p = 0; p < P; p++) {
          relax(1 + r, 1 + R + p, cost[r][p], 1); // row -> peak
          if (flow[r][p] > 0) relax(1 + R + p, 1 + r, -cost[r][p], 2); // undo
        }
      }
      for (let p = 0; p < P; p++) relax(1 + R + p, T, load[p] < cap[p] ? 0 : over(p), 3);
      if (!changed) break;
    }
    if (dist[T] === Infinity) break;
    // walk back the path and push one unit
    let v = T, row = -1;
    const steps: [number, number, number][] = [];
    while (v !== S) { const [u, tag] = prev[v]; steps.push([u, v, tag]); v = u; }
    for (const [u, w, tag] of steps.reverse()) {
      if (tag === 0) row = w - 1;
      else if (tag === 1) flow[u - 1][w - 1 - R]++;
      else if (tag === 2) flow[w - 1][u - 1 - R]--;
      else if (tag === 3) load[u - 1 - R]++;
    }
    // a path that ends unmatched: rows -> sink directly (flow not recorded)
    if (row >= 0) left[row]--;
    else break;
  }
  return flow;
}

// ---------------------------------------------------------------------------------------------
// Drawing a measured list

const SPLIT: Record<string, number> = { s: 0, d: 1, t: 2, q: 3, p: 4, sext: 5, sept: 6, oct: 7, non: 8 };
/** The most lines one measured peak is drawn with. */
const MAX_LINES = 1000;

/** Line positions for a measured 1H list as written (first order: each letter of the multiplicity
 *  splits by its J), Hz from 0 ppm at sf MHz; ranges and m become an even spread of lines. */
export function measuredLines(list: MeasuredList, sf: number, width = 0.9, matched: number[] = []): { hz: Float64Array; intensity: Float64Array; width: Float64Array; sf: number } {
  const HZ: number[] = [], I: number[] = [], W: number[] = [];
  for (const [pi, p] of list.peaks.entries()) {
    // (a peak listed without an integral, in a list with integrals, is drawn as the H matched to it
    // when `matched` is given; else as 1H)
    const n = p.n ?? (matched[pi] || 1);
    const w = (p.mult ?? '').replace(/^(br|app)\s*/, '');
    const broad = /^br/.test(p.mult ?? '');
    if (p.hi > p.lo || w === 'm' || !w && p.mult) {
      // a range or a plain "m": a flat top across the range (at least 8 Hz) with soft shoulders,
      // made of lines close enough together that they blend into one smooth shape
      const lo = p.hi > p.lo ? p.lo : p.value - 4 / sf, hi = p.hi > p.lo ? p.hi : p.value + 4 / sf;
      const span = (hi - lo) * sf, w = Math.max(width * 1.6, 0.18 * span, broad ? 12 : 0);
      const k = Math.max(2, Math.ceil(span / (w / 3)) + 1);
      for (let i = 0; i < k; i++) { HZ.push((lo + ((hi - lo) * i) / (k - 1)) * sf); I.push(n / k); W.push(w); }
      continue;
    }
    // (each part of the multiplicity in turn: "dsept" is d then sept, as the predicted multiplets write it)
    const letters = multParts(w);
    let lines: [number, number][] = [[p.value * sf, n]];
    // (a multiplicity of more lines than any real one, as "nonnonnonnonnon" would be with 59,049, is
    // drawn as the plain peak)
    if (letters.reduce((k, l) => k * ((SPLIT[l] ?? 0) + 1), 1) > MAX_LINES) letters.length = 0;
    const js = p.jWritten ?? p.j;
    letters.forEach((l, i) => {
      const k = SPLIT[l] ?? 0, j = js?.[i] ?? js?.[js.length - 1] ?? 7;
      if (!k) return;
      const bin = [1];
      for (let a = 0; a < k; a++) bin.push((bin[a] * (k - a)) / (a + 1));
      const next: [number, number][] = [];
      for (const [f, v] of lines) bin.forEach((c, m) => next.push([f + (m - k / 2) * j, (v * c) / 2 ** k]));
      lines = next;
    });
    for (const [f, v] of lines) { HZ.push(f); I.push(v); W.push(broad ? Math.max(width, 12) : width); }
  }
  const o = HZ.map((_, i) => i).sort((a, b) => HZ[a] - HZ[b]);
  return { hz: Float64Array.from(o, (i) => HZ[i]), intensity: Float64Array.from(o, (i) => I[i]), width: Float64Array.from(o, (i) => W[i]), sf };
}
