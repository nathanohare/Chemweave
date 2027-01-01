// The headings and atom labels of a peak list, "δC1: 171.36, C2: 60.5" or "C1 – 171, C2 – 60", read past the same way by Check
// NMR Data and the SI Project checks, so neither takes a label's number for a shift.

import { LIST_END } from './decimal-comma';
import { ISOMER_BEFORE, labelsFromFirst, PEAK_DETAILS_START, withoutListLabels } from './frequency';
import { residualPeaks } from './known-peaks';
import { peakMultiplicity } from './peak-details';
import { findSolvent, isSolventName, preferredSolvent } from './solvents';

/** Tells whether a place in a text is outside brackets, the places asked in order from the start of each text. */
export function outsideBrackets(): (text: string, at: number) => boolean {
  let last = '', counted = 0, depth = 0;
  return (text, at) => {
    if (text !== last || at < counted) { last = text; counted = 0; depth = 0; }
    for (; counted < at; counted++) { if (text[counted] === '(') depth++; else if (text[counted] === ')' && depth) depth--; }
    return depth === 0;
  };
}

/** A carbon's label with a dash between it and its shift, at the start, "C1 – 171.36": [1] the space before it, [2] its number, [3] the shift, whole or not. */
const DASHED_FIRST = /^(\s*)C(?:-|\s{1,2})?(\d{1,2})[a-z'′″]{0,2}\s{1,3}[–—-]\s{1,3}(?=(\d{1,3}(?:\.\d{1,6})?)(?![\d.])(?!\s{0,3}[:=]))/;
/** A later carbon's label in the same list, "…, C2 – 60.5", "…; C2: 60": [1] its number. */
const LATER_LABEL = /[,;]\s{0,3}C(?:-|\s{1,2})?(\d{1,2})[a-z'′″]{0,2}\s{0,3}(?:[:=,]|[–—-]\s)/;
/** The heading "δC" with a space before the first whole-number shifts and a label after them, "δC 170, C2: 128.4", "δC 14, 22, C3: 31": [1] the
 *  numbers, [2] the label's, if a carbon's stands after them. */
const SPACED_HEADING = /^C(?=(\s{1,3}\d{1,3}(?:\s{0,3}[,;]\s{0,3}\d{1,3}(?![\d.])){0,8})\s{0,3}[,;](?:\s{0,3}C-?(\d{1,2}))?)/;
/** Whether those numbers are shifts and the C the heading's: one is too large for a label, or larger than the label after them, as the
 *  labels of one shift go up, "δC 2, C6: 129.0". */
const shiftsBefore = (numbers: string, label: string | undefined): boolean => {
  const most = (numbers.match(/\d+/g) ?? []).reduce((x, n) => (Number(n) > x ? Number(n) : x), 0);
  return most > 30 || (label !== undefined && most > Number(label));
};
/** The first of two or more labels each with a comma after it, "C1, 171.36, C2, 60.5", "C1, 171.36 (C=O), C2, 60.5": withoutListLabels takes them all. */
const COMMA_LABELED = /^\s*([CH])-?\d{1,2}[a-z'′″]{0,2}\s{0,2},\s{0,3}\d{1,3}\.\d{1,3}\s{0,3}(?:\([^()]{0,60}\)\s{0,3})?[,;]\s{0,3}\1-?\d{1,2}[a-z'′″]{0,2}\s{0,2},\s{0,3}\d{1,3}\.\d|^\s*([CH])-?\d{1,2}[a-z'′″]{0,2}\s{0,2},\s{0,3}(?:3[1-9]|[4-9]\d|[12]\d\d)\s{0,3}(?:\([^()]{0,60}\)\s{0,3})?[,;]\s{0,3}\2-?\d{1,2}[a-z'′″]{0,2}\s{0,2},\s{0,3}\d{1,3}(?![\d:=])/;

const commaLabeled = (list: string): boolean => COMMA_LABELED.test(list) || labelsFromFirst(list);

/** Whether a stretch of a list has a comma or semicolon outside its brackets, round, square or one in another. */
function itemEndIn(text: string): boolean {
  let depth = 0;
  for (const ch of text) {
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    else if (!depth && (ch === ',' || ch === ';')) return true;
  }
  return false;
}

/** Whether the dash after the number of "δC76 – 77.5" is a range's, the C being the heading's: a number too large for a label; or, with the C
 *  right after the δ, a multiplet's, "δC20 – 30 (m)", or in a list with no other label one of whole numbers or close by, "δC20 – 21.5".
 *  "C1 – 171.36", "C14 – 17.2, C15 – 22.6" and "δ C5 – 9.8" are labels. */
function isRange(list: string, w: string, spaced: boolean, n: number, shift: string): boolean {
  if (spaced && n <= 30) return false;
  if (Number(shift) <= n) return true;
  const later = LATER_LABEL.exec(list);
  // (not where the next label goes on from it, "δC1 – 130.0 (m), C2 – 125.0 (m)", or the ends are too far apart for a multiplet)
  // (a label only after other shifts, "δC20 – 22.5 (m), 14.1, C25: 60.5", doesn't make the first one a label)
  // (unless it is the next number, "δC20 – 22.5 (m), 14.1, C21 – 23.5 (m)", or the ends are wider apart than a multiplet, "δC1 – 14.1 (m), 22.5, C2 – 60.5")
  const goesOn = later && Number(later[1]) >= n && (Number(later[1]) === n + 1 || Number(shift) - n > 5 || !itemEndIn(list.slice(w.length + shift.length, later.index)));
  // (but "δC 10 – 30.5 (br)", with the heading's C apart from the number, is a range however wide)
  if ((/C\s/.test(w) || (Number(shift) - n <= 15 && !goesOn)) && /^\s{0,3}\(\s{0,3}(?:m|br)\b/.test(list.slice(w.length + shift.length))) return true;
  // (a number over 50 with a much smaller label after it, "δC76 – 77.5, C1: 170.5", starts no labels, which stand in order)
  if (later) return n > 50 && Number(later[1]) < n - 1 && Number(shift) - n <= 5;
  return (n > 30 || !shift.includes('.') || Number(shift) - n <= 5);
}

/** Whether a report has a bracket that starts with a number, other than that of the header it starts with, "13C NMR (101 MHz": without one, no label or
 *  group has its shift in a bracket, and the many rewrites of those, of which most reports need none, are left out. It must hold for every text one of
 *  those rewrites changes: as many spaces as any of them allows after the bracket, and a header after other text, "2-NMR (400 MHz", counts, as a label's may. */
const NUMBER_IN_BRACKET = /[([]\s{0,3}(?:~|≈|∼|ca\.\s|br\.?,?\s)?\s{0,3}[−-]?\d/;
const OWN_FREQUENCY = /^\s{0,3}(?:\d{1,3}|[⁰¹²³⁴-⁹]{1,3})[A-Z][a-z]?(?:\{[^\s{}]{1,6}\})?[\s-]{0,3}NMR\s{0,3}\(\s{0,3}\d{2,4}(?:[.,]\d{1,6})?\s{0,3}MHz/;
const hasNumberInBracket = (text: string): boolean => NUMBER_IN_BRACKET.test(text) && NUMBER_IN_BRACKET.test(text.replace(OWN_FREQUENCY, 'NMR'));

// A necessary start for the joined labels, group labels and LABELS rewrites below.
const BRACKETED_SHIFT_START = /[([]\s{0,3}[−-]?\d{1,3}[.,]\d/;

/** A report with a label that has a space before its number and its shift in brackets, "δ C 1 (170.5), C 2 (128,4, CH)", as "C1 (170.5)", which each
 *  reader reads as the shift, and with the first alone of several labels for one shift, "H-2/H-6 (7.26, 2H, d)"; not a whole-number shift with its couplings, "δ C 63 (21.5, 3.0 Hz)". */
export function withJoinedLabels(text: string): string {
  if (!BRACKETED_SHIFT_START.test(text)) return text;
  const outside = outsideBrackets(), inGroup = outsideBrackets();
  return text.replace(/(^\s*|[,;:=)\]]\s{0,3}|δ[CH]?\s{0,3}|ppm\s{1,3})([CH])\s{1,3}(?=(\d{1,2})[a-z'′″]{0,2}\s{0,3}\(\s{0,3}[−-]?\d{1,3}[.,]\d{1,3}\s{0,3}(?:ppm\s{0,3})?[,)‒–—−-])(?!\d{1,2}[a-z'′″]{0,2}\s{0,3}\([^()J]{0,40}Hz)/g, (w: string, pre: string, x: string, n: string, at: number, all: string) => (outside(all, at + pre.length) && !(pre.trim() === 'δ' && Number(n) > 30) ? pre + x : w))
    .replace(/(^\s*|[,;:=)\]]\s{0,3}|δ[CH]?\s{0,3})([CH]-?\d{1,2}[a-z'′″]{0,2})(?:\s?(?:[/&]\s?|and\s|,\s?(?=[CH])|,(?=\d)|[–—-](?=[CH\d]))[CH]?-?\d{1,2}[a-z'′″]{0,2}){1,4}(?=\s{0,3}\(\s{0,3}[−-]?\d{1,3}[.,]\d{1,3}\s{0,3}(?:ppm\s{0,3})?[,)‒–—−-])(?!\d{1,2}[a-z'′″]{0,2}\s{0,3}\([^()J]{0,40}Hz)/g, (w: string, pre: string, first: string, at: number, all: string) => (inGroup(all, at + pre.length) ? pre + first : w));
}

/** A bracket with shifts or ranges of them and nothing else, whole numbers and decimal commas too: "170, 128, 21", "170,5, 128,4", "7,40–7,28 (m, 5H), 3,10 (s, 3H)". */
const ONLY_SHIFTS = /^\s{0,3}[-−]?\d{1,3}(?:[.,]\d{1,3})?(?:\s?[-–]\s?\d{1,3}(?:[.,]\d{1,3})?)?(?:\s{0,3}\([^()]{0,120}\))?(?:\s{0,3}(?:;|,(?=\s))\s{0,3}[-−]?\d{1,3}(?:[.,]\d{1,3})?(?:\s?[-–]\s?\d{1,3}(?:[.,]\d{1,3})?)?(?:\s{0,3}\([^()]{0,120}\))?)+\s{0,3}$/;
/** Whether a bracket after `before` is a list of shifts. Right after a frequency with no δ or colon, "(400 MHz) [3, 5]", whole numbers are references cited: each shift has decimals there. */
export const isShiftList = (before: string, inside: string): boolean => ONLY_SHIFTS.test(inside)
  && (!/MHz[^()]{0,40}\)\s{0,3}$/.test(before.slice(-60)) || inside.replace(/\([^()]{0,120}\)/g, '').split(/;|,(?=\s)/).every((x) => /\d[.,]\d/.test(x)));
/** `text` with a list written in square brackets, "δ [170, 128, 21]", without them, where no shift follows the bracket (it is then a reference's). */
export const withBracketedLists = (text: string): string => text.replace(/((?:δ\s{0,3}[HC]?\s{0,3}(?:\(\s?ppm\s?\)|\/?\s?ppm)?\s{0,3}[:=]?|MHz[^()]{0,40}\)\s{0,3}:?)\s{0,3})\[([^[\]]{1,8000})\](?![^\dA-Za-z]{0,6}\d)/g,
  (all, before: string, inside: string) => (isShiftList(before, inside) ? `${before} ${inside} ` : all));

/** A report with an atom's or group's label whose shift is in square brackets, "H-2 [7.26, 2H, d]", "C1 [170.5 (C=O)]", "NH [8.10, s]", as with round
 *  ones: "H-2 (7.26, 2H, d)", "C1 (170.5, C=O)". Not a proton's with a carbon's shift, "HMBC: H2 [128.4]", nor one in a peak's own details. */
export function withRoundBrackets(text: string): string {
  if (!text.includes('[')) return text;
  const outside = outsideBrackets();
  return text.replace(/((?:^|[^A-Za-z\d])(?:C(?:q|H[23]?)?-?\d{1,2}[a-z'′″]{0,2}|(?:[A-GI-Z]|H(?!-?\d{1,2}[a-z'′″]{0,2}\s{0,3}\[\s{0,3}(?:[2-9]\d|1\d\d)))[A-Za-z₂₃23=]{0,8}(?:-?\d{1,2}[a-z'′″]{0,2})?)\s{0,3})\[(\s{0,3}[−-]?\d{1,3}[.,]\d{1,3}(?![\d.])(?:[^[\]()]|\([^()]{0,40}\)){0,120})\]/g,
    (w: string, label: string, inside: string, at: number, all: string) => !outside(all, at) ? w : `${label}(${inside.replace(/^(\s{0,3}[−-]?\d{1,3}[.,]\d{1,3}\s{0,3}(?:ppm\s{0,3})?)\(([^()]*)\)\s{0,3}(?=$|,)/, '$1, $2')})`);
}

/** How many couplings a peak's multiplicity says stand after what is before a "J =", "2H, dd, ": 0 where it says none. One "J =" after another has one value. */
function couplingsSaid(before: string): number {
  if (/J[^=(),;]{0,14}=[^=]*$/.test(before.slice(-60))) return 1;
  const letters = /(?:^|[\s,;(])([dtq]{1,5}|quint|sext|sept|hept)\s{0,3},?\s{0,3}(?:\d{1,2}\s?H\s{0,3},?\s{0,3})?$/.exec(before.slice(-24))?.[1];
  return letters ? (/^[dtq]+$/.test(letters) ? letters.length : 1) : 0;
}

/** A carbon's label with its shift and more in brackets, "C-2 (128.4, d, J = 8.0 Hz)", "C-3 (21.4 and minor 20.1)": [1] what is before, [2] the shift, [3] the rest. */
export const LABELED_CARBON_BRACKET = /(^\s*|[,;]\s*)C(?:q|H[23]?)?-?\d{1,2}[a-z'′″]{0,2}(?:\s?\/\s?C?-?\d{1,2}[a-z'′″]{0,2}){0,3}\s{0,3}\(\s{0,3}(-?\d{1,3}\.\d{1,3})\s{0,3}(?:ppm\s{0,3})?(?:[,;]|and\s)\s{0,3}((?:\d{1,2}\s?(?:[x×]\s?)?(?!Hz)[A-Z]|[^()\s\d.-])(?:[^()]|\([^()]{0,40}\)){0,120})\)/g;
/** Whether what follows a shift in its label's bracket has another shift, "d, 7.30, d", "2×C, 128.4": not a coupling, "J = 8.0, 1.5, 0.5 Hz", nor a literature value.
 *  Couplings with no Hz, "dd, J = 8.0, 1.5, 2H", are as many as the multiplicity says; with none, those not before a multiplicity or a count of H. */
export function holdsAnotherShift(more: string): boolean {
  // (decimal commas, "d, J = 8,0, 7,30, d", as points)
  if (!/\d\.\d/.test(more)) more = more.replace(/(\d),(?=\d)/g, '$1.');
  const rest = more.replace(/(?:\d{1,3}(?:\.\d{1,3})?\s{0,3}(?:,|and|&)\s{0,3}){0,8}\d{1,3}(?:\.\d{1,3})?\s{0,3}Hz/g, ' Hz').replace(/J[^=(),;]{0,14}=\s{0,3}((?:\d{1,3}(?:\.\d{1,3})?(?![\d.]|\s?H(?!z))\s{0,3}(?:,|and|&)?\s{0,3}){1,8})/g, (w: string, values: string, at: number, all: string) => {
    // (or the multiplicity typed after the values, "J = 8.0, 1.5, dd, 2H": it says how many they are)
    // (not one that has a J of its own after it: that one is the next peak's)
    const rest = all.slice(at + w.length);
    const after = /J[^=(),;]{0,14}=/.test(rest) ? undefined : /^\s{0,3}([dtq]{2,5})(?![A-Za-z])/.exec(rest.slice(0, 10))?.[1];
    const said = couplingsSaid(all.slice(0, at)) || (after?.length ?? 0), typed = [...values.matchAll(/\d{1,3}(?:\.\d{1,3})?/g)];
    let n = said || typed.length;
    // (with no multiplicity to say how many, the last of several right before a letter or a count of H is a shift's)
    if (!said && n > 1 && /^(?:br\s|[sdtqm]{1,4}\b|\d{1,2}\s?H)/.test(all.slice(at + w.length))) n--;
    return n >= typed.length ? ' ' : `, ${values.slice(typed[n].index)}`;
  });
  return /(?:^|[,;])\s{0,3}(?:(?:and\s|&)\s{0,3})?[−-]?\d{1,3}[.,]\d{1,3}\s{0,3}(?:[-‒–—−]\s{0,3}\d{1,3}[.,]\d{1,3}\s{0,3})?(?:ppm\s{0,3})?(?:[,;(]|$)/.test(rest);
}

/** What a peak list names in the same way that is no atom of the compound: a solvent, a standard, an impurity, another value; so is a whole word, "Water", "Grease". */
const NO_ATOM = /^(?:CHCl3|CH2Cl2|CH3CN|CH3OH|H2O|HDO|HOD|TMS|DSS|TSP|Me4Si|SiMe4|DMF|DMA|DMSO|NMP|Et2O|DCM|DCE|EtOAc|AcOEt|PhMe|PhH|MeOH|EtOH|i-?PrOH|t-?BuOH|MeCN|MeNO2|THF|AcOH|TFA|MTBE|TBME|NEt3|Et3N|BHT|DME|C6H6|Me2CO|PPh3|Hex|Tol|Lit|Ref|Cf|Rf|pKa|Conc|MP)$/i;

/** A relaxation time in brackets after its symbol, "T1 (2.50, inversion recovery)", "T2 (0.80, CPMG)"; not the shift of an atom called T1, "T1 (7.26, d, 1H)". */
export const RELAXATION = /^[\s,;]{0,6}T[12]\s{0,3}\([^()]{0,60}(?:recover|CPMG|relax|echo|satura)/i;
/** A proton's or carbon's peak list with a group's label and its shift in brackets, "NH (8.10, 1H, s)", "Ha (7.26, d, J = 8.0 Hz)", "OMe (3.80, 3H, s)" or, of 13C,
 *  "C=O (170.5)", as the shift with its details. A proton's needs a count or a multiplicity; never what NO_ATOM names, "EtOAc (2.05, s)", nor a bracket of
 *  two shifts, "ArC (140.2, 128.4)". */
export function withoutGroupLabels(list: string, element: 'H' | 'C'): string {
  if (!BRACKETED_SHIFT_START.test(list)) return list;
  const outside = outsideBrackets();
  const item = (w: string, pre: string, label: string, v: string, more: string | undefined, at: number, all: string): string => {
    if (!outside(all, at) || RELAXATION.test(w) || NO_ATOM.test(label) || /[a-z]{4}/.test(label) || findSolvent(label) || (more && (holdsAnotherShift(more) || /^\s{0,3}(?:[−-]\s?\d{1,3}|\d{2,3})\s{0,3}(?:$|[,;])/.test(more)))) return w;
    if (element === 'H' && !(more && (/(?:^|[,;])\s{0,3}\d{1,2}(?:\.\d{1,2})?\s?H(?![A-Za-z])/.test(more) || peakMultiplicity(more)))) return w;
    return `${pre}${v}${more ? ` (${more.trim()})` : ''}`;
  };
  return element === 'H'
    ? list.replace(/(^\s{0,3}(?:[:=]\s{0,3})?(?:H\s{1,3})?|[,;]\s{0,3})((?:(?:[nitsomp]|tert|[αβγ])-?)?[A-Z][A-Za-z\d₂₃]{0,8}(?:[-‐‑–=][A-Za-z\d]{1,6})?['′″’]{0,2})\s{0,3}\(\s{0,3}([−-]?\d{1,2}\.\d{1,3}(?:\s?[-‒–—−]\s?[−-]?\d{1,2}\.\d{1,3})?)\s{0,3}(?:ppm\s{0,3})?,(?!\s{0,3}[−-]?\d{1,2}\.\d{1,3}(?!\d|\s?H))((?:[^()]|\([^()]{0,40}\)){1,120})\)/g, item)
    : list.replace(/(^\s{0,3}(?:[:=]\s{0,3})?(?:C\s{1,3})?|[,;]\s{0,3})((?:[nit]-?)?[A-Z][A-Za-z₂₃23=]{0,8}(?:[-‐‑–=≡][A-Za-z]{1,6})?)\s{0,3}\(\s{0,3}([−-]?\d{2,3}\.\d{1,3})\s{0,3}(?:ppm\s{0,3})?(?:,(?!\s{0,3}[−-]?\d{1,3}(?:\.\d|,\d{1,2}\s{0,3}[,;)]))((?:[^()]|\([^()]{0,40}\)){1,120}))?\)/g, item);
}

/** A range of carbon shifts with the same label after each end, "14.1 C to 14.3 C" or "14.1 (C) to 14.3 (C)", as one with none, "14.1–14.3": as an item of the list, with ends at
 *  most 1 ppm apart, as a range of temperatures is wider. A minus glued to the second number, "1.2 CH3 −0.5 CH3", joins none. */
export const withoutRangeLabels = (list: string): string => (!/\d\s{0,3}\(?\s?(?:\d{1,2}\s?[×x]?\s?)?C/.test(list) ? list : list.replace(/(\d{1,3}\.\d{1,3})\s{0,3}(?:C(q|H[23₂₃]?)?|\(\s?(?:(\d{1,2})\s?[×x]?\s?)?C(q|H[23₂₃]?)?\s?\))(?:\s{0,3}(?:[‐‑‒–—]\s{0,3}|to\s{1,3})|\s{1,3}[-−]\s{1,3}|[-−])(\d{1,3}\.\d{1,3})\s{0,3}(?:C(q|H[23₂₃]?)?|\(\s?(?:(\d{1,2})\s?[×x]?\s?)?C(q|H[23₂₃]?)?\s?\))(?=\s{0,3}(?:ppm\b\s{0,3})?(?:[,;(]|\.?\s{0,3}$|\.\s)|\s{1,3}\d)/g,
  (w: string, a: string, one: string | undefined, n: string | undefined, oneIn: string | undefined, b: string, two: string | undefined, n2: string | undefined, twoIn: string | undefined, at: number, all: string) =>
    ((one ?? oneIn) === (two ?? twoIn) && Math.abs(Number(a) - Number(b)) <= 1 && /(?:^\s{0,3}(?:δ\s{0,3})?(?:C(?=[\s:=]))?\s{0,3}(?:\(\s?ppm\s?\)|ppm(?=[\s:=]))?\s{0,3}[:=]?|\d[^\d,;]{0,80}[,;])\s{0,3}(?:and\s{1,3})?$/.test(all.slice(Math.max(0, at - 90), at)) ? `${a}–${b}${n && n2 ? ` (${Number(n) + Number(n2)}C)` : ''}` : w)));

/** A range of carbon shifts with a bracket or a group after its lower end, or after both, "29.3 (2C, CH2)–29.7 (2C, CH2)", "29.3 (2C)-29.7": [1] and [3] the ends, [2] and [4] what stands after them. */
const RANGE_NOTED = /(\d{1,3}\.\d{1,3})\s{0,3}(\([^()]{1,30}\))(?:\s{0,3}[‐‑‒–—]\s{0,3}|\s{1,3}[-−]\s{1,3}|[-−])(\d{1,3}\.\d{1,3})(?:\s{0,3}(\([^()]{1,30}\)))?(?=\s{0,3}(?:ppm\b\s{0,3})?(?:[,;]|and\s|\.?\s{0,3}$|\.\s))/g;
/** The same as "29.3–29.7 (4C, CH2)": ends at most 1 ppm apart, and of 12 ppm or more, below which the second may be a shift below zero, "5.3 (SiCH3)–5.4 (SiCH3)". */
export const withoutRangeNotes = (list: string): string => (!/\d\s{0,3}\([^()]{1,30}\)\s{0,3}[‐‑‒–—−-]\s{0,3}\d/.test(list) ? list : list.replace(RANGE_NOTED, (w: string, a: string, one: string, b: string, two: string | undefined) => {
  if (Number(a) < 12 || Math.abs(Number(a) - Number(b)) > 1) return w;
  const inside = one.slice(1, -1).trim(), after = two?.slice(1, -1).trim(), n = /^(\d{1,2})\s?[×x]?\s?(?=C)/.exec(inside);
  return `${a}–${b} (${after === undefined || after === inside ? (n && after ? `${2 * Number(n[1])}${inside.slice(n[0].length)}` : inside) : `${inside}, ${after}`})`;
}));

/** A square bracket with a remark in it, "[note 99.9, 88.8]", "[the other sample gave 99.9, 88.8]": it starts with a word or a δ and has three words in a row, or is called a note. */
const SQUARE_NOTE = /^\[\s{0,3}(?:[Nn]otes?\b|(?=[A-Za-zδ]|1(?:3C|H)(?![A-Za-z\d]))[^[\]]{0,300}?(?:^|[\s\d,;])(?:[A-Za-z][a-z]{1,20}\s{1,3}){3})/;
/** A report without the remarks in square brackets, whose numbers are no shifts of its list, as long as shifts stand outside them: "[1H NMR (400 MHz, CDCl3) of the major isomer: 7.26 (s, 1H)]" is the report. */
export function withoutSquareNotes(text: string): string {
  if (!text.includes('[')) return text;
  const out = text.replace(/\[[^[\]]{1,3000}\]/g, (w) => (/\d[.,]\d/.test(w) && SQUARE_NOTE.test(w) && (/^\[\s{0,3}[Nn]ote/.test(w) || !/MHz|:\s{0,3}(?:δ\s{0,3}[HC]?\s{0,3}=?\s{0,3})?[-−]?\d{1,3}[.,]\d/.test(w)) ? ' ' : w));
  return out === text || !/δ[^\n]{0,400}?\d|MHz[^()]{0,40}\)[^\n]{0,40}?\d/.test(out) ? text : out;
}

/** Whether what stands in the square brackets after a carbon's shift is bare numbers, "170.5 [9.8]": taken for its protons' shifts, as in "[H-2, 3.4]", they may
 *  as well be a carbon's, so a reader says that it read none of them. */
const BARE_NUMBERS = /^\s{0,3}\d{1,3}\.\d{1,3}(?:\s{0,3}[,;]\s{0,3}\d{1,3}\.\d{1,3}){0,8}\s{0,3}(?:ppm\s{0,3})?$/;
export const bareNumbers = (inside: string): boolean => BARE_NUMBERS.test(inside);

/** A peak list, from just after its δ (`afterDelta`) or with none, without the heading's H or C and without its atom labels before a
 *  shift: "C7 – 6.8" of a δC is a range, "C1 – 171.36" none. A label in brackets, or in a peak's, stays. */
export function withoutShiftLabels(data: string, afterDelta: boolean): string {
  // (the brackets counted on from the place asked before, so a long list is read in one pass)
  const outside = outsideBrackets();
  const drop = (w: string, pre: string, at: number, all: string): string => (outside(all, at) ? pre : w);
  if (afterDelta) {
    // (a colon or "=" after the δ, "δ: C1 (170.5)", "δ (ppm) = C1: 170.5")
    data = data.replace(/^\s{0,3}(?:[CH]\s{0,2}(?=[:=]))?(?:[/,]?\s{0,3}\(?ppm\)?\s{0,3})?[:=]\s{0,3}(?=[CH][a-zH\s-]{0,2}\d)/, ' ');
    // (the heading's letter with a label after it, "δC C-1 (170.5)", "δH H 2: 7.26")
    data = data.replace(/^\s*([HC])\s{1,3}(?=\1[a-z]?[-\s]{0,2}\d{1,2}[a-z'′″]{0,2}\s{0,3}[(:=,–—-])/, ' ');
    data = data.replace(SPACED_HEADING, (w: string, numbers: string, label?: string) => (shiftsBefore(numbers, label) ? '' : w));
    data = data.replace(DASHED_FIRST, (w: string, space: string, n: string, v: string) => (isRange(data, w, !!space, Number(n), v) ? w : ' '));
    if (!commaLabeled(data)) data = data.replace(HEADING_LETTER, '').replace(SPACED_LETTER, '').replace(SPACED_COUNTED, (w: string, n: string, details: string) => (PEAK_DETAILS_START.test(details) ? n : w));
  }
  return withoutListLabels(data)
    // (an atom's label with a space before its number and none of ":" or "=" after it, "C 1 171.36")
    .replace(/(^\s*|[,;]\s*)[CH]\s{1,3}\d{1,2}[a-z'′]{0,2}\s{1,3}(?=\d{1,3}\.\d)/g, drop)
    // (an atom's label with a space before its number, or several with a slash or comma, with a ":" or "=" after it: "C 1: 171.36",
    // "C1/3: 171.36", "C2, 6 = 128.4", "CH3-1, CH3-2: 21.0")
    .replace(/(^\s*|[,;]\s*)(?:C(?:q|H[23]?)?|H)(?:\s{1,3}\d{1,3}|-?\d{1,3})[a-z'′″]{0,2}(?:\s{0,2}(?:[/,–—-]|and|&)\s{0,2}(?:(?:C(?:q|H[23]?)?|H)\s?)?-?\d{1,3}[a-z'′″]{0,2}){0,4}\s{0,3}[:=]\s{0,3}(?=[−-]?\d)/g, drop)
    // (and with a dash between it and its shift, "C1 – 171.36", "C2 – 60": no range)
    .replace(/([,;]\s*)C[\s-]{0,2}\d{1,2}[a-z'′″]{0,2}\s{1,3}[–—-]\s{1,3}(?=\d{1,3}(?:\.\d|(?![\d.])))/g, drop);
}
/** The H or C of a heading glued to its first shift, "δH7.26", "δC170": never a label's, "δC1 (170.5)", "δC1: 171", "δC1–C3: 60", "δC1, C2: 128.4", "δC1–C3, C4: 128.4", "δC1 171.36". */
const HEADING_LETTER = /^[HC](?=[−-]?\d)(?![−-]?\d{1,3}[a-z'′″]*\s*\(\s*[−-]?\d+\.\d)(?!\d{1,2}[a-z'′″]{0,2}\s{0,2}[–—-]\s{0,2}(?:[CH]\d{1,2}[a-z'′″]{0,2}\s{0,2},\s{0,3}[CH]|\d{1,2}[a-z'′″]{0,2}\s{0,2},\s{0,3})\d{1,3}[a-z'′″]{0,2}\s{0,3}[:=])(?![−-]\d+[a-z'′″]*(?:\s|:))(?!\d{1,2}[a-z'′″]{0,2}(?:[–—-]|\s{1,3}(?:and|[–—])\s{1,3})[CH]?\d{1,2}[a-z'′″]{0,2}\s{0,3}:|\d{1,3}[a-z'′″]*\s{0,3}(?:[:=]|\/\s{0,3}(?:[CH]\d|\d{1,3}[a-z'′]{0,2}\s{0,3}[:=]))|\d{1,2}[a-z'′]*\s{1,3}\d{1,3}(?:\.\d|\s{0,3}(?:[,;(]|$))|(?:[12]?\d|30)[a-z'′]{0,2}\s{0,3},\s{0,3}[CH]?\d{1,3}[a-z'′]{0,2}\s{0,3}[:=])/;
/** The H or C of a heading with a space before it, "δ H7.26", "δ C170": only before a number that is a shift, as "δ C1, 171.36", "δ C-33 (170.5)", "δ C7 −5.2"
 *  and "δ C2,6 128.4" start with a label. */
const SPACED_LETTER = /^\s+[HC](?![−-]?\d{1,3}[a-z'′″]{0,2}\s{0,3}(?:[:=]|\(\s{0,3}[−-]?\d{1,3}[.,]\d))(?=[−-]?(?:\d{1,3}\.\d|(?:3[1-9]|[4-9]\d|[12]\d\d)(?!\d)))/;
/** The same with a peak's details after a smaller number, "δ H7 (s, 1H)": "δ C1 (C=O)" is a label and its atom's group. */
const SPACED_COUNTED = /^\s+[HC]([−-]?\d{1,3}\s{0,3}\(([^()]{0,60}))/;

/** A list in the literature's words before the measured one, "lit. δ 7.30, 2.12; found δ 7.26, 2.10", "lit. (ref. 12) δ 7.30, found δ 7.26": what is before "found". */
const LITERATURE_BEFORE = /(^|[^A-Za-z\d-])(?:[Cc]f\.?\s{0,3})?(?:[Ll]it(?:erature|\.)?:?)\s{0,3}(?:[([]?\s{0,3}(?:[Rr]ef\.?\s{0,3})?[([]?\d{1,3}[)\]]{0,2}:?\s{0,3})?(?:δ|𝛿)(?:(?!(?:[Ff]ound|[Mm]easured|[Oo]bserved|[Oo]bs\.|[Tt]his\swork):?\s{0,3}(?:δ|𝛿))[^\n]){1,600}[;,]\s{0,3}(?=(?:[Ff]ound|[Mm]easured|[Oo]bserved|[Oo]bs\.|[Tt]his\swork):?\s{0,3}(?:δ|𝛿))/gu;
/** The same with no δ before one of them or with the sample's name between, "lit. 175.0, 61.0; found: 170.5", "; found 170.5", "lit. δ 175.0. Sample found δ 170.5", straight after the header: [1] what is before. */
const LITERATURE_THEN_FOUND = /((?:MHz(?:[^()]|\([^()]{0,30}\)){0,60}\)|NMR(?:\s{0,3}\([^()]{0,60}\))?)\s{0,3}[:;,]?\s{0,3}(?:δ\s{0,3})?)(?:[Cc]f\.?\s{0,3})?[Ll]it(?:erature|\.)?:?\s{0,3}(?:δ\s{0,3}[HC]?\s{0,3})?(\d{1,3}(?:[.,]\d{1,3})?(?!\d|\.\d)(?:(?![Ff]ound|[Mm]easured|[Oo]bserved|[Cc]alc|HRMS|(?:ESI|EI|CI|APCI|MALDI|FAB|LC|LR)[\s-]|MS[\s(]|m\/z|Anal)[^\nδ]){0,600})[;,.]\s{0,3}(?:(?:[Tt]he\s)?(?:[Ss]ample|[Cc]ompound|[Pp]roduct)\s{1,3})?(?:[Ff]ound|[Mm]easured|[Oo]bserved)(?::\s{0,3}δ?|\s{0,3}δ|(?=\s\d{1,3}[.,]\d))\s{0,3}(?=[HC]?\s?[-−]?\d)/g;
/** A literature's list of whole numbers with semicolons, up to the end of the sentence, after shifts with decimals, "170.5, 60.5; lit. 175; 61": [1] the last shift. */
const LITERATURE_WHOLES = /(\d\.\d{1,3}\s{0,3}(?:ppm\s{0,3})?(?:\([^()]{0,60}\)\s{0,3})?)[;.]\s{0,3}(?:[Cc]f\.?\s{0,3})?[Ll]it(?:erature|\.)?:?\s{1,3}\d{1,3}(?:;\s{0,3}\d{1,3}){1,20}(?=\s{0,3}(?:$|\n|\.(?!\d)))/g;
/** The literature's peak in a peak's own details, with its multiplicity or its own bracket, "7.26 (d, J = 8.0 Hz, lit. 7.30, d, J = 8.1 Hz, 1H)", up to a second J or "found": [1] the
 *  measured part, [2] a count after the literature's. */
const LITERATURE_IN_DETAILS = /(\d\.\d{1,3}\s{0,3}(?:ppm\s{0,3})?\([^()]{1,80}?)[,;]\s{0,3}(?:cf\.?\s{0,3})?(?:lit(?:erature|\.)?|reported):?\s{0,3}(?:δ\s{0,3}[HC]?\s{0,3})?\d{1,3}\.\d{1,3}\s{0,3}(?:ppm\s{0,3})?(?:\([^()]{1,80}\)|,\s{0,3}(?:(?:br|app)\.?\s)?(?:[sdtqm]{1,4}|quint?|sext|sept|hept)(?![A-Za-z])(?:,\s{0,3}(?:[²³⁴]|\d)?J(?:[HCFP]{2}|\([^()]{0,12}\))?\s{0,3}[=:]?\s{0,3}\d{1,3}(?:\.\d{1,2})?(?:\s{0,3}Hz)?(?:(?:,|\sand)\s{0,3}\d{1,3}\.\d{1,2}(?:\s{0,3}Hz)?){0,5})?)(?:[,;]\s{0,3}(\d{1,2}\s?H)(?![A-Za-z]))?(?=\s{0,3}[),;])/gi;
/** The literature's peak in a bracket after the measured one's, "7.26 (s, 1H) (reported δ 7.30, d, J = 8.0 Hz)": [1] the end of the measured one's. */
const LITERATURE_BRACKET = /(\d\.\d{1,3}\s{0,3}(?:ppm\s{0,3})?\([^()]{1,80}\))\s{0,3}\(\s{0,3}(?:cf\.?\s{0,3})?(?:lit(?:erature|\.)?|reported)(?![A-Za-z])(?:[^()]|\([^()]{0,40}\)){1,120}\)/gi;
/** A reference's number right after a shift, "170.5 ref. 12, 60.5": [1] the shift. */
const REFERENCE_AFTER = /(\d[.,]\d{1,3}\s{0,3}(?:ppm\s{0,3})?(?:\([^()]{0,60}\)\s{0,3})?)refs?(?:\.\s{0,3}|\s{1,3})\d{1,3}(?=\s{0,3}(?:[,;]|\.?\s{0,3}$|\.\s{1,3}[A-Z\d]))/gi;
/** Whether the literature's list and what follows it, LITERATURE_BEFORE, is one stretch: in no bracket that closes, with no sentence's end or other list in it. */
function staysInList(w: string): boolean {
  let depth = 0;
  for (const ch of w) { if (ch === '(') depth++; else if (ch === ')' && --depth < 0) return false; }
  return !/NMR|\.\s{1,3}[A-Z\d]/.test(w.replace(/(?:[Ll]it\.\s{0,3}(?=[([]?(?:\d|[Rr]ef))|[Rr]ef\.\s{0,3}(?=[([]?\d))/g, ' '));
}
/** The numbers of references, no shifts: "; see ref. 12, 13", ", as in lit. 12, 13 and 14", "lit. 12–14", "lit. 14:", "Data match
 *  ref. 14.". [1] what is before, [2] "ref". */
const REFERENCES = /([,;.]\s{0,3}(?:(?!NMR|HRMS|MS|IR)[A-Za-z]{1,14}\s{1,3}){0,8}?)(?:(?:see|as\sin|cf\.?|from|in)\s{1,3})?(?:(refs?|references?)|lit(?:erature)?)(?:\.\s{0,3}|\s{1,3})\[?\d{1,3}(?:\s{0,3}(?:,|and|&|[-‒–—−])\s{0,3}\d{1,3}(?!\d|\.\d)){0,8}\]?(?=\s{0,3}(?:$|[;)\n:]|\.(?!\d)))/gi;
/** One shift of the literature's in a whole number after one of the list's in decimals, "170.5, lit. 171, 128.4". */
const WHOLE_COMPARED = /(\d{1,3}[.,]\d{1,4})(\s{0,3}(?:ppm\s{0,3})?(?:\([^()]{0,60}\)\s{0,3})?),\s{0,3}lit(?:erature|\.)?:?\s{1,3}(\d{1,3})(?=\s{0,3}(?:ppm\s{0,3})?,\s{0,3}\d{1,3}[.,]\d)/gi;
/** Labels as withoutGroupLabels and withJoinedLabels know them, by what is written: [1] what is before, then the rest up to the bracket with the shift. */
const LABELS: [RegExp, string][] = [
  // (how many of a group there are, "2×Boc (28.3)", "2 x SiMe3 (-1.1)")
  [/([,;:=]\s{0,3}(?:and\s{1,3})?|δ[CH]?\s{0,3}|\sand\s{1,3}|MHz(?:[^()]|\([^()]{0,30}\)){0,60}\)\s{0,3})\d{1,2}\s?[x×]\s?(?=[A-Za-z][A-Za-z\d₂₃=≡.()-]{0,18}(?:\s[A-Za-z\d①-⑳][A-Za-z\d₂₃]{0,11}){0,2}\s{0,3}[([]\s{0,3}[−-]?\d)/g, '$1'],
  // N(CH3)2 is NMe2, 2×CH3 and 7-CH3 are CH3, =CH is CH, Cp* is Cp, and Cq 3 is Cq-3
  [/([,;:=]\s{0,3}|δ[CH]?\s{0,3})N\(CH[3₃]\)[2₂](?=\s{0,3}[([]\s{0,3}\d{1,3}[.,]\d)/g, '$1NMe2'],
  [/([,;:=]\s{0,3}|δ[CH]?\s{0,3})\d{1,2}[a-z'′]?(?:,\d{1,2}[a-z'′]?){0,3}-(?=(?:CH[23₂₃]?|OMe|OCH[3₃]|Me|OH|NH[2₂]?)\s{0,3}[([]\s{0,3}\d{1,3}[.,]\d)/g, '$1'],
  // (another atom's place before it, "1-P (30.5)", as "P-1")
  [/([,;:=]\s{0,3}|δ[CH]?\s{0,3})(\d{1,2}[a-z'′]?)-(P|N|B|Si)(?=\s{0,3}[([]\s{0,3}[−-]?\d)/g, '$1$3-$2'],
  // (any other group's place, "2-Py (149.9, 123.8)", "3-H (8.10)", "5-CH3 (18)", "3,5-Me (21.0)")
  [/([,;:=]\s{0,3}|δ[CH]?\s{0,3}|MHz(?:[^()]|\([^()]{0,30}\)){0,60}\)\s{0,3}:?\s{0,3})\d{1,2}[a-z'′]?(?:,\d{1,2}[a-z'′]?){0,3}-(?=[A-Z][A-Za-z\d₂₃]{0,8}\s{0,3}[([]\s{0,3}[−-]?\d{1,3}(?:[.,]\d|\s{0,3}[),]))/g, '$1'],
  [/([,;:]\s{0,3}|δ[CH]?\s{0,3})=(?=CH?[2₂]?\s{0,3}[([]\s{0,3}\d{1,3}[.,]\d)/g, '$1'],
  [/((?:[,;:=]|δ[CH]?)\s{0,3}Cp)\*(?=\s{0,3}[([]\s{0,3}\d{1,3}[.,]\d)/g, '$1'],
  [/([,;:=]\s{0,3}|δ[CH]?\s{0,3})(C(?:q|H[23₂₃]?))\s(?=\d{1,2}[a-z'′]{0,2}\s{0,3}[([]\s{0,3}\d{1,3}[.,]\d)/g, '$1$2-'],
  // (several labels of one shift: the first alone, "CH3-1, CH3-2 (21.0)", "H 2/H 6 (7.26, 2H, d)", "C-2,6 [128.4]")
  [/([,;:=]\s{0,3}|δ[CH]?\s{0,3})((?:C(?:q|H[23₂₃]?)?|H)[\s-]?\d{1,2}[a-z'′]{0,2})(?:\s{0,3}(?:[/&]|,)\s{0,3}(?:(?:C(?:q|H[23₂₃]?)?|H)[\s-]?|(?=\d{1,2}(?:\s{0,3},\s{0,3}\d{1,2}){0,3}\s{0,3}\[))\d{1,2}[a-z'′]{0,2}){1,4}(?=\s{0,3}[([]\s{0,3}\d{1,3}[.,]\d)/g, '$1$2'],
  // (a range in words, "H-2 (7.26 to 7.20, 2H, m)")
  [/([([]\s{0,3}\d{1,3}\.\d{1,3})\s{1,3}to\s{1,3}(?=\d{1,3}\.\d{1,3}\s{0,3}(?:ppm\s{0,3})?,)/g, '$1–'],
];
/** A range in words outside brackets, "7.26 to 7.20 (m, 2H)", "from 169.0 to 168.0": [1] what is before, [2] and [3] its ends, [4] a multiplet's details, [5] what follows a range with none. */
const RANGE_IN_WORDS = /([,;:]\s{0,3}|δ[HC]?\s{0,3})(?:[Ff]rom\s{1,3})?(\d{1,3}[.,]\d{1,3})\s{1,3}[Tt]o\s{1,3}(\d{1,3}[.,]\d{1,3})(?=\s{0,3}(?:ppm\s{0,3})?(?:(\(\s{0,3}(?:(?:\d{1,2}\s?H\s{0,3},\s{0,3})?(?:br\s{0,3})?m(?![A-Za-z\d])|[^()]{0,30}\sm,))|\(\s{0,3}(?:[A-Za-z][^()\d]{0,24}\s)?(?:\d{1,2}\s?H|br|[sdtqm]{1,4})(?![A-Za-z\d])|([,;]|\.?\s{0,3}$)))/g;
/** A shift or range with its multiplicity before its bracket, "7.26–7.20 m (2H)": [1] what is before, [2] the shift, [3] the multiplicity. */
const LETTER_BEFORE_BRACKET = /([,;:]\s{0,3}|δH?\s{0,3})(\d{1,2}[.,]\d{1,3}(?:\s?[-‒–—−]\s?\d{1,2}[.,]\d{1,3})?)\s{1,3}(m|(?:br\s)?[sdtq]{1,4}|quint|sext|sept)\s{0,3}\(\s{0,3}(?=(?:[A-Za-z][A-Za-z\d-]{0,11}\s{0,3},\s{0,3})?(?:\d{1,2}\s?H(?![A-Za-z\d])|[²³⁴\d]?J\s?(?:\([A-Za-z\d,\s–-]{1,12}\)|[A-Z]{2})?\s?=))/g;
/** A range with its multiplicity and no bracket, "7.26–7.20 m, 2.10 (s, 3H)". */
const BARE_RANGE = /([,;:]\s{0,3}|δH?\s{0,3})(\d{1,2}[.,]\d{1,3}\s?[-‒–—−]\s?\d{1,2}[.,]\d{1,3})\s{1,3}(m|br\ss|s|d|t|q|dd)(?=\s{0,3}(?:[,;]|\.?\s{0,3}$))/g;
/** A shift alone with its multiplicity and no bracket, "2.10 s", which no reader takes: a list with one is not read in part. */
const BARE_PEAK = /(?:^|[^\d.,–-])\d{1,2}[.,]\d{1,3}\s{1,3}(?:m|br\ss|s|d|t|q|dd)\s{0,3}(?:[,;]|\.?\s{0,3}$)/;
/** A carbon's or its group's label with a whole-number shift in its bracket, "C1 (170)", "C=O (170)": [1] what is before, [2] the shift. */
const WHOLE_LABELED = /([,;:=]\s{0,3}|δC?\s{0,3}|MHz(?:[^()]|\([^()]{0,30}\)){0,60}\)\s{0,3}:?\s{0,3})(?:C(?:q|H[23₂₃]?)?-?\d{1,2}[a-z'′]{0,2}|C=[OCN]|C≡[CN]|CO|Cq|CH|[ON]?CH[23₂₃]|[ON]?Me|Ar(?:-?CH?)|CH?-?Ar)\s{0,3}[([]\s{0,3}(\d{2,3})\s{0,3}(?:ppm\s{0,3})?[)\]]/g;
/** Carbons' labels with whole-number shifts, two or more from the start of the list, with no brackets, "C-1 145, C-2 136, C=O 101", or some in them, "C-1 145, CH (81)": [1] what is before, [2] the list. */
const LABELED_WHOLES = /((?:MHz(?:[^()]|\([^()]{0,30}\)){0,60}\)\s{0,3}:?|δC?)\s{0,3})((?:(?:and\s{1,3})?C(?:-?\d{1,2}[a-z'′]?|=[OCN]|q|H[23₂₃]?)(?:\s{1,3}\d{2,3}(?!\d|\.\d)|\s{0,3}\(\s{0,3}\d{2,3}\s{0,3}\))(?:\s{0,3}ppm)?(?:\s{0,3}[,;]\s{0,3}|(?=\s{0,3}(?:\.?\s{0,3}(?:$|\n)|\.\s{1,3}[A-Z\d[])))){2,60})/g;
/** The same with nothing between them, "δ C1 12 C2 13". */
const LABELED_UNPARTED = /(δC?\s{0,3})(C-?\d{1,2}\s{1,3}\d{2,3}(?:\s{1,3}C-?\d{1,2}\s{1,3}\d{2,3}){1,60})(?=\s{0,3}(?:ppm\s{0,3})?(?:$|[,;(\n]|\.(?!\d)))/g;
/** The same after a shift with decimals, "170.5, C-1 145, C-2 136": [1] the shift and its comma, [2] the labels and their shifts. */
const LABELED_AFTER = /(\d\.\d{1,3}\s{0,3}(?:ppm\s{0,3})?(?:\([^()]{0,60}\)\s{0,3})?[,;]\s{0,3})(C-?\d{1,2}\s{1,3}\d{2,3}(?!\d|\.\d)(?:\s{0,3}[,;]\s{0,3}C-?\d{1,2}\s{1,3}\d{2,3}(?!\d|\.\d)){1,60})(?=\s{0,3}(?:ppm\s{0,3})?(?:$|[,;(\n]|\.(?!\d)))/g;
/** The shifts of such a list where its labels go up, as a chain with an N or O in it leaves some out, "C-1 145, C-3 136"; else null. */
function labeledInOrder(list: string): string[] | null {
  const items = [...list.matchAll(/C-?(\d{1,2})\s{1,3}(\d{2,3})/g)];
  return items.every((m, k) => !k || Number(m[1]) > Number(items[k - 1][1])) ? items.map((m) => m[2]) : null;
}
/** A text with a carbon list's heading in it. */
const CARBON_LIST = /13\s?C|¹³C|[Cc]arbon\s?NMR|δ\s?C(?![a-z])/;
/** Words in a carbon list whose bracket "(15) were assigned" is a remark's, no shift's: after WHOLE_LABELED, more of them and then a word. */
const REMARK_AFTER = /^(?:\s{0,3}(?:,|and|&)\s{0,3}(?:and\s{1,3})?C[A-Za-z\d'′-]{0,5}\s{0,3}\(\d{1,3}\)){0,6}\s{1,3}(?:(?:(?:was|were|is|are)\s{1,3}(?:tentatively\s{1,3})?)?(?:assigned|not\s{1,3}(?:assigned|observed|detected|seen|found|visible))|could\s{1,3}not|cannot)(?![a-z])/;
/** The names of a compound's groups: symbols, protecting groups and words. A bracket of numbers after any other word, "melting point (120.5)",
 *  "vacuum grease (29.7)", "minor conformer (79.5)", may hold other data, so only these are read. */
const GROUPS = /^(?:Ar(?:-?CH?)?|C-?Ar|CHAr|[Aa]rom(?:atic|\.)?(?:\sCH?)?|C(?:q|H[23₂₃]?)?|C=[OCN]|C≡[CN]|CO|Ph|(?:[ONS]-?)?Me|[ONS]?(?:C(?:Me|Et)|N(?:Me|Et)|Si(?:Me|Et))[23₂₃]|[ONS]?SiMe|[ONS]?CHEt[2₂]|Me[3₃]Si|MeO|EtO|C?O[2₂](?:Me|Et|[ist]-?(?:Pr|Bu)|Bn)|[ONS]CH[23₂₃]|(?:[ONS]-?)?(?:[nist]-?|tert-|sec-|iso-)?(?:Et|Pr|Bu)|Cp|[Mm]ajor(?:\s(?:iso|rota|diastereo|confor)mer)?(?:\s[AB①-⑳])?|(?:[Rr]ota|[Dd]iastereo|[Ii]so|[Cc]onfor)mers?(?:\s[AB①-⑳])?|(?:[ONS]-?|NH)?(?:Boc|Cbz|Fmoc|Alloc|Troc|Bn|Bz|Ac|Ts|Tos|Piv|PMB|MOM|TBS|TBDMS|TES|TIPS|TBDPS|SEM|Trt?)|[Ss]ignals|[Pp]eaks|[Cc]arbons|(?:[Aa]r(?:yl|omatic)|[Aa]lk(?:yl|enyl|ynyl|ene|yne|oxy)|[Oo]lefin(?:ic)?|[Vv]inyl(?:ic)?|[Aa]llyl(?:ic)?|[Bb]enzyl(?:ic)?|[Aa]liphatic|[Qq]uaternary|[Cc]arbo(?:nyl|xyl)|[Aa]cet(?:yl|al)|[Kk]et(?:al|one)|[Ee]ster|[Aa]mide|[Aa]ldehyde|[Nn]itrile|[Mm]eth(?:yl|ylene|ine|oxy)|[Ee]th(?:yl|oxy)|[Pp]henyl|(?:tert-|[Ii]so|[Cc]yclo)?(?:[Bb]utyl|[Pp]ropyl))(?:\s(?:CH?[23]?|carbons?|ring|groups?|signals?|peaks?))?)$/;
/** More of them: acids, esters, sulfonates and silyl groups by their formula, protecting groups, rings, and the words for several of a kind. */
const MORE_GROUPS = /^(?:CO[2₂]H|COOH|COO?(?:Me|Et|Bn|[ist]-?(?:Pr|Bu))|(?:CO[2₂]|COO|NH|[ONS])-(?:Me|Et|Bn|Boc|Cbz|Ac|[ist]-?(?:Pr|Bu)|SiMe[23₂₃]?)|[ONS]?CH[2₂]CH[23₂₃]|CONMe[2₂]|CONH[2₂]?|CON|(?:[ONS]-?)?(?:Ms|Tf|THP|TMS|Cy|Ad|Mes|Tol|Py|Vin(?:yl)?|All(?:yl)?)|OBz|CN|SO[2₂](?:Me|Ph|Ar|CH[3₃])|(?:[ONS]-?)?Si(?:Me|Et|Ph)[23₂₃]?(?:Ph|tBu|t-Bu)?|Et[3₃]Si|Ph[3₃](?:C|Si)|CPh[3₃]|[Mm]ixture\sof\s(?:rota|diastereo|iso|confor)mers|(?:[Cc]arbon|[Kk]et|[Ee]st|[Aa]mid|[Aa]ldehyd|[Nn]itril|[Aa]cet|[Mm]eth|[Ee]th|[Pp]hen|[Aa]lken|[Aa]lkyn)(?:yl|on|er|al|ylene|oxy|e|)s)$/;
const isGroup = (name: string): boolean => GROUPS.test(name) || MORE_GROUPS.test(name);
/** A group's formula this file has no symbol for, its count made small by FORMULA_COUNT: "Si(iPr)₃", "P(OEt)₂". */
const FORMULA_NAME = /^(?!Si\((?:CH3|Me)\)₄|(?:Ag|Al|Ce|Co|Cu|Eu|Fe|Hg|In|La|Mg|Mn|Ni|Pb|Pd|Pr|Rh|Ru|Sc|Yb|Zn)\((?:OAc|OTf|OTFA|TFA|acac)\))(?:[ONS]-?)?(?:PO|[A-Z][a-z]?)\((?:[nist]-?)?[A-Z][A-Za-z\d₂₃]{0,8}\)[₂-₉]$/;
/** A carbon's label with its number, whose bracket may hold a shift of each isomer: "C-1 (95.2, 94.8)". */
const LABELED_CARBON = /^C(?:q?-?|H[23₂₃]?-)\d{1,2}[a-z'′]{0,2}$/;
/** A group and its bracket of numbers, "ArC (140.2, 128.4)", "aromatic C [140.2; 128.4 ppm]", "Rotamers (80.1/79.5)", straight after the header too: [1] what
 *  is before, [2] the group, one of GROUPS or a FORMULA_NAME, [3] what the bracket holds, which shiftsIn reads whole or not at all. */
const GROUP_BRACKET = /(^\s{0,3}|[,;:=]\s{0,3}(?:and\s{1,3})?|(?:[\d)\]]|ppm)\s{1,3}and\s{1,3}|δC?\s{0,3}|MHz(?:[^()]|\([^()]{0,30}\)){0,60}\)\s{0,3}:?\s{0,3})([A-Za-z][A-Za-z\d₂₃=≡.-]{0,18}(?:\((?:[nist]-?)?[A-Z][A-Za-z\d₂₃]{0,8}\)[₂-₉]|(?:\s[A-Za-z\d①-⑳][A-Za-z\d₂₃]{0,11}(?:\s(?:[AB①-⑳]|(?:rota|diastereo|iso|confor)mers))?)?))\s{0,3}[([](?=\s{0,3}(?:~|≈|∼|ca\.\s)?\s{0,2}[−-]?\d)((?:[^()[\]]|\([^()[\]]{1,40}\)){1,400})[)\]]/g;
/** The groups whose carbons may be below 10 ppm: "CH3 (14.1, 8.5)", "Cp (95.4, 9.8)", "SiMe3 (-4.5, -4.8)". */
const LOW_GROUP = /^(?:CH[3₃]|(?:[ONS]-?)?Me|OCH[3₃]|[ONS]?SiMe[23₂₃]?|Cp|[Mm]ethyl(?:\s.*)?|(?:[Mm]ajor|[Rr]otamer|[Dd]iastereomer|[Ii]somer|[Cc]onformer).*)$/;
/** Those next to an O or on a metal, whose carbons are all well above 5: "OMe (55.3, 3.80)" has a proton's. */
const NO_LOW_CARBON = /^(?:O-?Me|MeO|OCH[3₃]|Cp)$/;
/** An alkyl group whose carbons may be between 5 and 10 ppm, "CH2 (8.5, 7.0)", "Et (14.1, 8.5)": below 5, "CH2 (2.45, 2.31)", they are its protons'. */
const LOW_ALKYL = /^(?:[Ee]thyl|[ONS]?CH[2₂]CH[3₃]|[ONS]?CH[23₂₃]|[ONS]?(?:[nist]-?|tert-)?(?:Et|Pr|Bu))$/;
/** The compound's own isomer before its shifts, one or more, "Major (169.5)", "Rotamer A (169.5, 60.4)". */
const OWN_ISOMER = /^(?:major|mixture\sof\s(?:\w{1,8}\s)?(?:rota|diastereo|iso|confor)mers|rotamer|diastereomer|isomer|conformer)/i;
/** A methyl or Cp, whose bracket may hold its carbon's shift and its proton's: "OMe (55.3, 3.80)", "methyl carbon (14.1, 0.90)". */
const WITH_PROTON = /^(?:(?:[ONS]-?)?(?:Me|CH[3₃])|MeO|Cp|[Mm]eth(?:yl|oxy)(?:\s.*)?)$/;
/** A silyl group, whose carbons may be near or below 0: "SiMe3 (-1.1)", "TBS (25.9, 18.2, -4.5)". */
const SILYL = /^(?:[ONS]?Si(?:Me|Et)[23₂₃]?|Me[3₃]Si|(?:[ONS]-?)?Si(?:Me|Et|Ph)[23₂₃]?(?:Ph|tBu|t-Bu)?|Et[3₃]Si|[ONS]?-?(?:TBS|TBDMS|TES|TIPS|TBDPS|SEM|TMS))$/;
/** A group written as its formula, before its shift in a bracket: [1] what is before, [2] an ester's CO2, O, N or S, [3] its atom, [4] what the atom carries, [5] how many. */
const FORMULA_GROUP = /(^\s{0,3}|[,;:]\s{0,3}(?:and\s{1,3})?|(?:[\d)]|ppm)\s{1,3}and\s{1,3}|δ[CH]?\s{0,3}|MHz(?:[^()]|\([^()]{0,30}\)){0,60}\)\s{0,3}:?\s{0,3}|(?:[Ll]it\.?|LIT\.?|[Ll]iterature):?\s{1,3})(?:(?:[omp]|\d{1,2}[a-z'′]?)-|\d\s?[x×]\s?)?((?:CO[2₂]?|NH|[ONS])?-?)(CH?|Si|N)(?:\(OH\))?\((CH[3₃]|Me|Et)\)([23₂₃])(?:\((?:OH|tBu|t-Bu|Ph)\)|OH|t-?Bu|Ph)?\s{0,3}(?=[([]\s{0,3}[−-]?\d)/g;
/** Another formula's count after a bracket and before its shift's, "P(OEt)2 (62.1)", "Si(iPr)3 (18.2)", which would be read as a shift: [1] what is before, [2] the count. */
const FORMULA_COUNT = /([A-Za-z₂₃\d]\((?:[nist]-?)?[A-Z][A-Za-z\d₂₃]{0,8}\))([2-9])(?=\s{0,3}[([]|[A-Z])/g;
/** A formula's group as its symbol: "C(CH3)3" tBu, "CH(CH3)2" iPr, "Si(CH3)3" SiMe3, "N(Et)2" NEt2. */
function symbolOf(atom: string, on: string, count: string): string {
  const n = count === '3' || count === '₃' ? 3 : 2;
  if (on !== 'Et' && atom === 'C' && n === 3) return 'tBu';
  if (on !== 'Et' && atom === 'CH' && n === 2) return 'iPr';
  return `${atom}${on === 'Et' ? 'Et' : 'Me'}${n}`;
}
/** A list without what its peaks' brackets hold, "170.0 (C=O, lit. 170.9), 14.1 (HMBC)": remarks of one peak each. */
const withoutDetails = (list: string): string => list.replace(/(\d\s{0,3}(?:ppm\s{0,3})?)\((?:[^()]|\([^()]{0,60}\)){0,200}\)/g, '$1 ').replace(/\[[^\]]{0,200}\]/g, ' ');
/** Remarks that name the literature and give none of its lists: "in agreement with lit. values,", "reported as two rotamers,". */
const REMARKS = /(?:agreement|agrees?|consistent|accordance|identical|matche?s?|matching)\s(?:with\s|to\s)?(?:the\s)?(?:lit(?:erature|\.)?|reported)\s(?:values?|data)(?=\s{0,3}[,;])|reported\s{1,3}as\s{1,3}(?:(?:an?|two|three)\s)?[a-z\s]{1,30}(?=[,;])/gi;
/** The start of the literature's own list with its heading, after the measured one: "; cf. lit. 13C NMR", ", lit.[12] ¹H NMR", ". Lit. 13C{1H} NMR". [1] and [2] the nucleus. */
const LITERATURE_REPORT = /(?:[;,]\s{0,3}(?:cf\.?\s{0,3}(?:lit(?:erature|\.)?)?|lit(?:erature|\.)?)|\.\s{1,3}(?:Cf\.?\s{0,3}(?:lit(?:erature|\.)?)?|Lit(?:erature|\.)?))\s?(?:\[\d{1,3}\]|\(ref\.\s\d{1,3}\))?(?:\s(?:values?|data))?[:\s]{1,3}(13|¹³|1|¹)\s?([CH])(?:\s?\{[^{}]{0,20}\})?[\s-]{0,3}NMR/g;
const HEADING_OF = /(13|¹³|1|¹)\s?([CH])(?:\s?\{[^{}]{0,20}\})?[\s-]{0,3}NMR/g;
/** A word that ends with a period inside a sentence: "ref.", "et al." and a journal's name, "J. Org. Chem. 2010, 75, 1234", "Angew. Chem. Int. Ed.". */
const ABBREVIATED = /(?:^|[^A-Za-z])(?:ref|lit|cf|al|no|J|Org|Chem|Biochem|Biomol|Am|Soc|Lett|Angew|Int|Ed|Engl|Eur|Adv|Synth|Catal|Commun|Acta|Helv|Chim|Bull|Rev|Res|Proc|Natl|Acad|Sci|Inorg|Biol|Med|Bioorg|Phys|Ber|Ann|Nat|Prod|Jpn|Can|Aust|Asian|Mol|Pharm|Heterocycl|Organomet|Polym|Mater|Trans|Perkin|Dalton|Liebigs|Justus|Monatsh|Recl|Trav|Pol|Spectrosc|Magn|Reson|Macromol|Curr|Opin|Theor|Comput|Struct|Technol|Dev|Suppl|vol|pp?)$/i;
/** A report without the literature's own list of a nucleus whose measured list stands before it, up to the end of its sentence, a blank line, the next heading or other
 *  data; its brackets, with a journal's name or a ";" in them, and a line that goes on belong to it. */
function withoutLiteratureReport(text: string): string {
  if (!/NMR/.test(text) || !/[Ll]it|[Cc]f/.test(text)) return text;
  const plain = (mass: string): string => (mass === '13' || mass === '¹³' ? '13' : '1');
  const heads = [...text.matchAll(HEADING_OF)].map((m) => ({ at: m.index, of: plain(m[1]) + m[2] }));
  let out = '', from = 0;
  for (const m of text.matchAll(LITERATURE_REPORT)) {
    const start = m.index + m[0].length, of = plain(m[1]) + m[2];
    if (m.index < from || !heads.some((h) => h.at < m.index && h.of === of)) continue;
    const next = heads.find((h) => h.at >= start)?.at ?? text.length;
    let end = start, depth = 0;
    for (; end < next; end++) {
      const ch = text[end];
      if (ch === '(' || ch === '[') depth++;
      else if (ch === ')' || ch === ']') { if (--depth < 0) break; }
      else if (ch === '\n' && /^\n\s{0,3}\n/.test(text.slice(end, end + 6))) break;
      else if (!depth && ch === '.' && /^\.(?:\s{1,3}[^\sa-z]|\s{0,3}$)/.test(text.slice(end, end + 6)) && !ABBREVIATED.test(text.slice(Math.max(0, end - 12), end))) break;
    }
    // (the data a paragraph goes on with, "; HRMS …")
    LIST_END.lastIndex = 0;
    const other = text.slice(start, end).search(LIST_END);
    if (other >= 0) end = start + other;
    // (what was before it and what goes on after it stay apart, "14.1; lit. …; 1H NMR": not "14.11H NMR")
    out += text.slice(from, m.index) + (/\n\s{0,3}$/.test(text.slice(Math.max(start, end - 4), end)) ? '\n' : /^\s{0,3}(?:[;.\n)\]]|$)/.test(text.slice(end, end + 5)) ? '' : '; ');
    from = end;
  }
  return from ? out + text.slice(from) : text;
}
/** Whether a list has turned to the literature before a place, "…; lit. C=O (171.0), " (not a peak's own remark, "170.0 (lit. 170.9), "). */
function afterLiterature(before: string): boolean {
  const heading = before.lastIndexOf('NMR'), delta = before.lastIndexOf('δ');
  // (the literature's own heading, "lit. 13C NMR: Boc (28.3, 80.1)", but not a sentence before the measured one, "as reported. 13C NMR …")
  if ([heading, delta].some((at) => at >= 0 && /(?:^|[^A-Za-z])(?:(?:[Ll]it|LIT|cf)\.?|[Ll]iterature|[Rr]eported)[:\s]{1,3}(?:(?:values?|data|for)[:\s]{1,3})?[¹³\d\s]{0,5}[CH]?(?:\{[^{}]{0,9}\})?[\s-]{0,3}$/.test(before.slice(Math.max(0, at - 60), at)))) return true;
  // (nor a remark in a group's own bracket, "C=O (170.5, lit. 170.9), ", one on the whole list, "in agreement with lit.
  // values, ", or a count, "reported as 2 rotamers, ")
  const own = withoutDetails(before.slice(Math.max(heading, delta) + 1)).replace(/\(\s{0,3}[−-]?\d(?:[^()]|\([^()]{0,40}\)){0,200}\)/g, ' ').replace(REMARKS, ' ');
  return /(?:[,;.]|\bwith)\s{0,3}(?:the\s)?(?:[Ll]it|LIT|[Ll]iterature|[Rr]eported|cf)(?![A-Za-z])/.test(own);
}
/** Whether the numbers of a group's bracket are its carbons' shifts: all from 10 ppm, or lower ones where the group may have them. */
function areCarbons(group: string, shifts: string, /** Whether the bracket says how many carbons one is, or its details, "CH3 (2C, 28.3)", "Cq (123.8 (d, J = 8.0 Hz))". */ counted = false): boolean {
  if (!isGroup(group)) return false;
  const low = /(?:^|[^\d.,])(?:[−-]\d{1,3}|\d)[.,]\d/.test(shifts);
  if (!SEVERAL.test(shifts) && !low && !OWN_ISOMER.test(group)) return counted || !/^(?:C|H)[A-Za-z\d=≡]{0,3}$/.test(group);
  // (two or more all from 0 to 5, "CH3 (1.25, 0.88)", are protons', and so is one of an OMe's)
  const numbers = [...shifts.replace(/\d\s?C(?![A-Za-z\d])/g, ' ').matchAll(/(?:^|[^\d.,])([−-]?)(\d{1,3})[.,]\d/g)], small = numbers.filter((m) => !m[1] && Number(m[2]) < 5).length;
  if (SEVERAL.test(shifts) && !SILYL.test(group) && small && (small === numbers.length || NO_LOW_CARBON.test(group))) return false;
  // (one alone below 5, "OMe (3.80)", is its proton's, but a silyl's)
  if (!SEVERAL.test(shifts) && !OWN_ISOMER.test(group) && !SILYL.test(group) && /(?:^|[^\d.,−-])[0-4][.,]\d/.test(shifts)) return false;
  return !low || LOW_GROUP.test(group) || SILYL.test(group) || (LOW_ALKYL.test(group) && !/(?:^|[^\d.,])[0-4][.,]\d/.test(shifts));
}
/** A decimal number with a unit, which is no shift: a frequency, a temperature, an amount. */
const UNIT_DECIMAL = /\d{1,3}\.\d{1,3}\s{0,3}-?(?:[kMGm]?[Hh][Zz]|[°%º˚℃]|(?:deg|K|C|T|m?M|[mµμ]?[gL]|mm|mmol|mol|h|s|min|equiv|scans?)(?![A-Za-z\d]))/g;
/** The shifts of a list before a place, without its header's bracket, "(100.6 MHz, CDCl3, 25.0 °C)", and its peaks' details. */
function listBefore(before: string): string {
  const delta = before.lastIndexOf('δ'), heading = before.lastIndexOf('NMR');
  return withoutDetails(before.slice(Math.max(delta, heading) + 1).replace(delta > heading ? /^([\s:=]{0,3})\((?:[^()]|\([^()]{0,40}\)){0,200}\)/ : /^([^()]{0,40})\((?:[^()]|\([^()]{0,40}\)){0,200}\)/, '$1 ')).replace(UNIT_DECIMAL, ' ');
}
/** The decimal sign of a list, by its shifts outside all brackets, before a place (listBefore) and after it to the next ";", or, with none there, to the list's end: ''
 *  where they have none. No other datum's counts, "HRMS 123.4567", "25.0 °C", nor a longer number. As many of each, and the place's own bracket (`inside`) settles it. */
function decimalsOf(before: string, after: string, inside: string): '.' | ',' | '' {
  const bare = (t: string): string => t.replace(/\((?:[^()]|\([^()]{0,60}\)){0,200}\)|\[[^\]]{0,200}\]/g, ' ');
  const cut = after.search(LIST_END), rest = bare(cut < 0 ? after : after.slice(0, cut)).split(/\.\s|\n|NMR/)[0];
  for (const near of [rest.split(';')[0], rest]) {
    const list = `${bare(before)} | ${near}`.replace(UNIT_DECIMAL, ' ');
    const commas = (list.match(/(?:^|[^\d,.])\d{1,3},\d{1,2}(?!\d|[.,]\d)/g) ?? []).length, points = (list.match(/(?:^|[^\d.])\d{1,3}\.\d{1,2}(?![\d.])/g) ?? []).length;
    if (commas && commas === points) return /\d\.\d/.test(inside.replace(/\([^()]*\)/g, ' ')) ? '.' : ',';
    if (commas || points) return commas > points ? ',' : '.';
  }
  return '';
}
/** The groups whose whole-number shifts are read out of their bracket: isomers, and a group known by its symbol. */
const WHOLES_OF = /^(?:(?:[Mm]ajor|[Rr]ota|[Dd]iastereo|[Ii]so|[Cc]onfor).*|(?:CO[2₂]|[ONS])?(?:[CN](?:Me|Et)|Si(?:Me|Et)|CHEt)[23₂₃]|(?:CO[2₂]|[ONS]-?)?(?:tBu|iPr)|Boc)$/;
/** One shift of a group's bracket, its whole part (with its sign) and its decimals, how many carbons it says, "80.1, 2C", and its own details, "140.2 (CH)". */
interface GroupShift { whole: string; decimals: string; count: string; details: string }
/**
 * The shifts in a group's bracket, or null where any of it is something else, which is then left as typed for unreadGroups to name: nothing is read in part.
 * With points the commas stand between shifts; without, a comma with no space after it is a decimal one, "140,2, 128,4", and several in a row go in pairs,
 * "140,2,128,4", but for a list with points (`points`), where they may be whole shifts.
 */
function shiftsIn(inside: string, points: boolean): { shifts: GroupShift[]; commas: boolean } | null {
  // ("~28.3", a sign after the last one, a count typed as "28.3 × 3" and one letter of a multiplicity after the last, "128.4, br")
  inside = inside.replace(/(^|[,;/]\s{0,3})(?:~|≈|∼|ca\.\s)\s{0,2}(?=\d)/g, '$1').replace(/\s{0,3}[,;]\s{0,3}$/, '').replace(/(\d)\s{0,3}\(?[x×]\s?(\d{1,2})\)?(?=\s{0,3}(?:[,;]|$))/g, '$1 ($2C)').replace(/(\d\s{0,3}),\s{0,3}(br)\s{0,3}$/, '$1 ($2)');
  const shifts: GroupShift[] = [];
  const own: string[] = [];
  // (each shift's own bracket is kept aside: \u0001 stands for it)
  const text = inside.replace(/\(\s?(\d{1,2}\s?(?:[x×]\s?)?C)\s?\)/g, ', $1').replace(/(\d)\s{0,3}\(([A-Za-z][^()]{0,40})\)/g, (_w, d: string, details: string) => { own.push(details); return `${d}\u0001`; });
  const commas = !/\d\.\d/.test(text) && /\d,\d/.test(text), items = text.split(commas ? /,(?=\s)|,$|[;/]|\sand\s/ : /[,;/]|\sand\s/);
  let first = '';
  // (points and decimal commas in one bracket, "3.80, 3,80", can't be told apart)
  if (!commas && /\d\.\d/.test(text) && /(?:^|[^\d.])\d{1,3},\d{1,2}(?![\d.])/.test(text)) return null;
  let kept = 0;
  for (const typed of items) {
    const details = typed.includes('\u0001') ? own[kept++] : '', item = typed.replace('\u0001', '').trim().replace(/^and\s{1,3}/, '').replace(/\s{0,3}ppm$/, ''), count = /^(\d{1,2})\s?(?:[x×]\s?)?C$/.exec(item);
    // (a count belongs to the shift before it, or, first of all, to the only one after it)
    if (count) {
      if (!shifts.length && !first) first = count[1];
      else if (shifts.length && !shifts[shifts.length - 1].count) shifts[shifts.length - 1].count = count[1];
      else return null;
      continue;
    }
    const one = /^([−-]?\d{1,3})(?:([.,])(\d{1,6}))?$/.exec(item);
    // (in a list with points "28,80" is as well two whole shifts)
    if (one && !(one[2] === ',' && (one[3].length > 2 || (points && one[3].length > 1)))) { shifts.push({ whole: one[1], decimals: one[3] ?? '', count: '', details }); continue; }
    if (!commas || points || !/^[−-]?\d{1,3},\d{1,2}(?:,[−-]?\d{1,3},\d{1,2}){1,30}$/.test(item)) return null;
    const parts = item.split(',');
    for (let k = 0; k < parts.length; k += 2) shifts.push({ whole: parts[k], decimals: parts[k + 1], count: '', details: k + 2 < parts.length ? '' : details });
  }
  if (first && shifts.length === 1 && !shifts[0].count) shifts[0].count = first;
  return shifts.length && shifts.length <= 30 ? { shifts, commas } : null;
}
/** Two shifts or more in a bracket. */
const SEVERAL = /\d[.,]\d[^]*?(?:[,;)/]|and\s)\s{0,3}[−-]?\d{1,3}[.,]\d/;
/** A solvent's, standard's or impurity's shifts in its bracket, "DMSO (39.5, 40.1)", "Acetone (206.3)", or numbers that are other
 *  data, "HPLC (12.4, 13.5)", "HPLC [12.4]", "Minor (169.5)" (NOT_A_GROUP): [1] what is before, [2] the name. */
const OTHERS_IN_BRACKET = /([,;]\s{0,3}|δC?\s{0,3})([A-Za-z][A-Za-z₂₃\d]{0,18}(?:\s[A-Za-z][a-z]{2,11})?(?:\s[AB①-⑳])?(?:-d\d{0,2})?)\s{0,3}[([]\s{0,3}[−-]?\d{1,3}(?:[.,]\d{1,3})?(?:\s{0,3}ppm)?(?:\s{0,3},\s{0,3}[−-]?\d{1,3}(?:[.,]\d{1,3})?(?:\s{0,3}ppm)?){0,8}\s{0,3}[)\]]/g;
/** A word before a bracket of numbers that are not the compound's list: another isomer, a 2D or edited spectrum, a chromatogram, a coupling. */
const NOT_A_GROUP = /^(?:[Mm]inor(?:\s(?:[Ii]so|[Rr]ota|[Dd]iastereo|[Cc]onfor)mer)?(?:\s[AB①-⑳])?|HPLC|GC|DEPT\d{0,3}|APT|HMBC|HSQC|HMQC|COSY|NOESY|NOE|ROESY|TOCSY|J|(?:[A-Za-z]+\s)?(?:point|yield|purity|conversion|rotation|grease|impurity|plasticizer|contaminant|byproduct|standard|solvent|weight|mass|time|wavelength|coupling|calculated|predicted)|[Mm]inor\s[a-z]+|(?:[Oo]ther|[Ss]econd)\s(?:isomer|rotamer|conformer|diastereomer|epimer|species|compound|product))$/;
/** The heading of a list and its element, the last before a place: "13C NMR", "δH". */
const HEADINGS = /((?:13|¹³)\s?C|[Cc]arbon(?=\s?NMR))|(?:1|¹)\s?(H)(?=\s?(?:\{|[-‐-―]?\s?NMR))|δ\s?([CH])(?![A-Za-z]|\d+[A-Z])/g;
/** Words after which numbers are not the list's: a 2D or edited spectrum, a chromatogram, an analysis. */
const OTHER_DATA = /DEPT|HMBC|HSQC|HMQC|COSY|NOE|ROE|TOCSY|HPLC|INADEQUATE|[Ff]ound|[Cc]alc|[Aa]nal/;
/** Whether the list a place stands in, up to its sentence's end or the next heading, has a shift alone with its multiplicity (BARE_PEAK). */
function besideBarePeak(all: string, at: number): boolean {
  const before = all.slice(Math.max(0, at - 3000), at), after = all.slice(at, at + 3000), end = after.search(/NMR|\n\s{0,3}\n|\.\s{1,3}[A-Z]/);
  return BARE_PEAK.test((before.slice(Math.max(0, before.lastIndexOf('NMR'))) + (end < 0 ? after : after.slice(0, end))).replace(BARE_RANGE, '$1'));
}
/** Whether a place stands in a list of carbon shifts, with no other data begun before it. */
function inCarbonList(all: string, at: number, /** Whether a text with no heading is a carbon list. */ carbon = false): boolean {
  const before = all.slice(Math.max(0, at - 3000), at);
  let last: RegExpExecArray | null = null;
  for (const m of before.matchAll(HEADINGS)) last = m;
  const from = before.slice(last?.index ?? 0), list = last?.[1] ? from.replace(/^([^()]{0,40})\((?:[^()]|\([^()]{0,40}\)){0,200}\)/, '$1 ') : from;
  // (never past the end of a sentence with other data after it, "128.4. Purity: CO (95)"; the header's own bracket says how the list was assigned, "(101 MHz, CDCl3, assigned by HMBC)")
  return (last ? !!(last[1] || last[3] === 'C') : carbon) && !/\.\s{1,3}[A-Z][a-z]{2}/.test(list) && !OTHER_DATA.test(withoutDetails(list));
}

/** The reference of the shifts as an item of a list, "CDCl3 = 77.16 ppm", "residual CDCl3 set to 77.16"; and in brackets, "(CDCl3, 77.16 ppm)". */
const REFERENCE_ITEM = /(δ\s{0,3}|[,;]\s{0,3})(?:(?:residual|internal|standard|solvent)\s{1,3}){0,2}(?:CDCl[3₃]|CHCl[3₃]|CD[2₂]Cl[2₂]|CDHCl[2₂]|CD[3₃]OD|MeOD(?:-d[4₄])?|methanol-d[4₄]|CHD[2₂]OD|CD[3₃]CN|CHD[2₂]CN|C[6₆]D[6₆]|C[6₆]HD[5₅]|D[2₂]O|HDO|HOD|TMS|(?:d[6₆]-)?DMSO(?:-d[56₅₆])?|acetone(?:-d[56₅₆])?)\s{0,3}(?:=|(?:set\s{1,3}(?:to|at)|at)(?=\s))\s{0,3}(?:δ\s{0,3})?\d{1,3}\.\d{1,3}(?:\s{0,3}ppm)?(\s{0,3}[,;]\s{0,3}|(?=\s{0,3}(?:\.?\s{0,3}$|\.\s)))/gi;
const REFERENCE_PAIR = /(\(\s{0,3}(?:CDCl[3₃]|CHCl[3₃]|CD[2₂]Cl[2₂]|CDHCl[2₂]|CD[3₃]OD|MeOD(?:-d[4₄])?|methanol-d[4₄]|CHD[2₂]OD|CD[3₃]CN|CHD[2₂]CN|C[6₆]D[6₆]|C[6₆]HD[5₅]|D[2₂]O|HDO|HOD|TMS|(?:d[6₆]-)?DMSO(?:-d[56₅₆])?|acetone(?:-d[56₅₆])?))\s{0,3}[,:]\s{0,3}(?:δ\s{0,3})?\d{1,3}\.\d{1,3}\s{0,3}ppm\s{0,3}(?=\))/gi;
/** A solvent with a number after it that may be the shift the list was referenced to, "CDCl3: 77.16", "CDCl3 = 77.16 (t)", "CDCl3 = 77": [1] what is before, [2] the solvent, [3] the colon or =, [4] the number, [5] what is after. */
const SOLVENT_SHIFT = /(δ\s{0,3}|[,;]\s{0,3})((?:CDCl|CHCl|CD[2₂]Cl|CDHCl|CD[3₃]|CHD[2₂]|C[6₆][DH]|MeOD|methanol|D[2₂]O|HDO|HOD|d[6₆]-|DMSO|acetone|chloroform|benzene-|TMS)[A-Za-z\d₂₃₄₅₆-]{0,8})\s{0,3}([:=])\s{0,3}(\d{1,3}(?:\.\d{1,3})?)(?:\s{0,3}ppm)?(?:\s{0,3}\(\s{0,3}(?:s|t|q|quint|sept|m|residual|ref\.?|reference)(?:,\s{0,3}J\s{0,3}=\s{0,3}\d{1,3}(?:\.\d{1,2})?\s{0,3}(?:Hz)?)?\s{0,3}\))?(\s{0,3}[,;]\s{0,3}|(?=\s{0,3}(?:\.?\s{0,3}$|\.\s)))/gi;
/** Whether a number is the shift of a solvent's own signal, the whole number next to it included. */
function ownShift(solvent: string, n: string, /** Whether a list in that solvent could start there, "δ CDCl3: 77.3, 75.1, 72.0": only its shift as printed, with two decimals, is its own then. */ mayBeList: boolean): boolean {
  if (/^TMS$/i.test(solvent)) return Number(n) === 0;
  const name = preferredSolvent(solvent)?.name, v = Number(n);
  return !!name && (residualPeaks(name, '13C').some((x) => Math.abs(x - v) <= (mayBeList ? (/\.\d\d/.test(n) ? 0.08 : -1) : n.includes('.') ? 0.3 : 0.5)) || (n.includes('.') && residualPeaks(name, '1H').some((x) => Math.abs(x - v) <= 0.03)));
}
/** The hydrogens a peak's bracket counts and what else it says, "2H, br s" or "d, J = 8.0 Hz, 2H"; null with no count. */
function withCount(inside: string): { n: number; rest: string } | null {
  const parts = inside.split(',').map((x) => x.trim()), k = parts.findIndex((x) => /^\d{1,2}\s?H$/.test(x));
  return k < 0 ? null : { n: Number.parseInt(parts[k], 10), rest: parts.filter((_x, i) => i !== k).join(', ') };
}
/** Numbers before the atom they are of, "2,6-C", "2-C, 6-C", with their atom first: "C-2,6", "C-2, C-6". */
const atomFirst = (labels: string): string => labels.replace(/(\d{1,2}['′]?(?:,\d{1,2}['′]?){0,5})-C/g, 'C-$1');
/** The major isomer's list in square brackets with the word beside it, "major: [170.5, 21.0]" or "[170.5, 21.0] major": [1] what is before, [2] or [3] the list. */
const MAJOR_BRACKETS = /(δ\s{0,3}|[,;.]\s{1,3})(?:major(?:\s(?:isomer|rotamer|diastereomer|conformer))?\s{0,3}:?\s{0,3}\[\s{0,3}(\d{1,3}\.\d[^[\]]{0,600})\]|\[\s{0,3}(\d{1,3}\.\d[^[\]]{0,600})\]\s{0,3}\(?major(?:\s(?:isomer|rotamer|diastereomer|conformer))?\)?)/gi;
/** The minor one's, to be left out: [1] what is before, [2] the comma after it. */
const MINOR_LIST = /(δ\s{0,3}|[,;]\s{0,3}|\.\s{1,3})(?:\[\s{0,3}(?:δ\s{0,3})?\d{1,3}\.\d[^[\]]{0,300}\]\s{0,3}minor(?:\s(?:isomer|rotamer|diastereomer|conformer))?|minor(?:\s(?:isomer|rotamer|diastereomer|conformer))?\s{0,3}:?\s{0,3}(?:δ\s{0,3})?\[\s{0,3}(?:δ\s{0,3})?\d{1,3}\.\d[^[\]]{0,300}\]|\(\s{0,3}\d{1,3}\.\d{1,3}(?:\s{0,3},\s{0,3}\d{1,3}\.\d{1,3}){1,60}\s{0,3}\)\s{0,3}\(\s{0,3}minor(?:\s(?:isomer|rotamer|diastereomer|conformer))?\s{0,3}\))(?:(\s{0,3}[,;]\s{0,3})|(?=\s{0,3}(?:\.|$)))/gi;
/** Whether a place in a text is in a ¹⁹F list: the nucleus named last before it is fluorine, not one it was only decoupled from, "¹³C{¹⁹F}"; or none is, and none but fluorine is named at all. */
function inFluorineList(all: string, at: number): boolean {
  const last = [...all.slice(Math.max(0, at - 4000), at).matchAll(/(?:^|[^\d¹{])(?:(19\s?F|¹⁹F)|(?:13\s?C|1\s?H|31\s?P|11\s?B|¹³C|¹H|³¹P|¹¹B))(?![A-Za-z])/g)].pop();
  return last ? !!last[1] : !/(?:^|[^\d¹{])(?:13\s?C|1\s?H|¹³C|¹H)(?=[\s-]?NMR|\{)/.test(all);
}
/** Items of a list written in less usual ways as the usual ones: a reference's shift taken out, "2-C, 6-C (128.4)" as "C-2, C-6 (128.4)", "2 × 128.4" as "128.4 (2C)". */
function plainItems(textIn: string): string {
  let text = textIn.replace(REFERENCE_ITEM, (_w, pre: string, after: string) => (pre.startsWith('δ') || !after ? pre : after)).replace(REFERENCE_PAIR, '$1')
    // (with a colon, a multiplicity or a whole number only the solvent's own shift: "CDCl3: 170.5, 21.0" is a list in it)
    .replace(SOLVENT_SHIFT, (w: string, pre: string, solvent: string, sign: string, n: string, after: string) => (ownShift(solvent, n, sign === ':' && pre.startsWith('δ')) ? (pre.startsWith('δ') || !after ? pre : after) : w))
    .replace(/([,;δ]\s{0,3})(?:Si\(CH[3₃]\)[4₄]|\(CH[3₃]\)[4₄]Si)(?=\s{0,3}\(?\s{0,3}[-−–]?\d)/g, '$1SiMe4')
    // (a relaxation time by its unit, "T1 (0.8 s)")
    .replace(/([,;]\s{0,3})T[12₁₂]\*?\s{0,3}\(\s{0,3}\d{1,4}(?:\.\d{1,3})?\s{0,3}m?s\s{0,3}\)(?=\s{0,3}(?:[,;.]|$))/g, '$1')
    // (the main isomer's name before its list in square brackets or first in them, "major: [170.5, 128.4]", "[major: 170.5, 128.4]")
    .replace(/([δ:]\s{0,3})(?:\(\s?major(?:\s[a-z]{1,16})?\s?\)|major(?:\s[a-z]{1,16})?)\s{0,2}:?\s{0,3}(?=\[\s{0,3}(?:δ\s{0,3})?\d{1,3}\.\d)/gi, '$1')
    .replace(/([δ:]\s{0,3}\[\s{0,3})major(?:\s[a-z]{1,16})?\s{0,2}:\s{0,3}(?=(?:δ\s{0,3})?\d{1,3}\.\d)/gi, '$1')
    // (a minor isomer's list in square brackets after the main one, "170.5, 128.4, [170.1, 128.0] (minor)")
    .replace(/([,;]\s{0,3})\[\s{0,3}(?:δ\s{0,3})?\d{1,3}\.\d[^[\]]{0,300}\]\s{0,3}\(\s{0,3}minor(?![^()]{0,30}(?:omitted|not\s))[^()]{0,30}\)/gi, '$1')
    // (or with the word right after or before it, "[170.1, 128.0] minor", "minor: [170.1, 20.8]", or in round brackets, "(170.1, 128.0) (minor)"; the major one's without its own brackets)
    .replace(MAJOR_BRACKETS, (w: string, pre: string, a: string | undefined, b: string | undefined, _at: number, all: string) => (/minor/i.test(all) ? pre + (a ?? b) : w))
    .replace(MINOR_LIST, (_w, pre: string, after: string | undefined) => (pre.startsWith('δ') || !after ? pre : /^\s{0,3}[,;.]/.test(pre) ? after : pre))
    // (the same for what stands for a group, "Ar (br, 128.4)", "Cq (br, 128.4)")
    .replace(/([,;δ]\s{0,3}(?:C(?:q|H[23₂₃]?)|Ar(?:C|CH)?|Ph|C[=≡][OCN])\s{0,3}\()\s{0,3}(br\.?(?:\s?[sd])?|[sdtqm])\s{0,3},\s{0,3}(\d{2,3}\.\d{1,3})\s{0,3}(?=\))/g, '$1$3, $2')
    // (what the signal is before its shift, "C2,6 (br, 128.4)")
    .replace(/([,;δ]\s{0,3}C-?\d{1,2}[a-z'′]?(?:\s{0,3}[,/]\s{0,3}(?:C-?)?\d{1,2}[a-z'′]?){0,3}\s{0,3}\()\s{0,3}(br\.?(?:\s?[sd])?|[sdtqm]|C(?:q|H[23₂₃]?)?)\s{0,3},\s{0,3}(\d{2,3}(?:\.\d{1,3})?)\s{0,3}(?=\))/g, '$1$3, $2')
    // (a ring named in small letters, "2-thienyl (128.4)", "pyridyl (150.1, 124.0)", "thiophen-2-yl (128.4)")
    .replace(/([,;δ]\s{0,3})(?:(?:\d{1,2}['′]?-)?(?:thi(?:en|ophen)|fur(?:an)?|pyrid(?:in)?|pyrrol|indol|imidazol|naphth(?:alen)?|phen|tol|quinol(?:in)?|pyrimidin|pyrazol|thiazol|oxazol)yl|(?:thiophen|furan|pyridin|naphthalen|pyrimidin|quinolin|pyrrol|indol|pyrazol|thiazol|oxazol)-\d{1,2}-yl)(?=\s{0,3}\(\s{0,3}\d{1,3}\.\d)/gi, '$1Ar')
    .replace(/(\d\.\d{1,3}\s{1,3})TO(?=\s{1,3}\d{1,3}\.\d)/g, '$1to')
    // (a heading's C before a label, "δC C-1 (145.0)")
    .replace(/δ\s{0,3}C\s{1,3}(?=C-?\d{1,2}\s)/g, 'δ ');
  // (a number before its atom, "2-C, 6-C (128.4)", "2,6-C 128.4", "4-F (−115.2)"; an aryl fluoride's carbon, "4-F (162.5, d, J = 245.0 Hz)", is a carbon's)
  text = text.replace(/([,;δ:]\s{0,3})((?:\d{1,2}['′]?(?:,|-C\s{0,3}[,/]\s{0,3}|-C\sand\s)){0,5}\d{1,2}['′]?-C)(?=\s{0,3}(?:\(\s{0,3})?\d{2,3}(?:\.\d|\s{0,3}[),]))/g, (_w, pre: string, labels: string) => pre + atomFirst(labels));
  if (/19\s?F|¹⁹F/.test(text)) text = text.replace(/([,;δ:]\s{0,3})((?:\d{1,2}['′]?(?:,|-F\s{0,3}[,/]\s{0,3}|-F\sand\s)){0,5}\d{1,2}['′]?-F)(?=\s{0,3}:?\s{0,3}(?:\(\s{0,3})?[-−–]?\d{1,3}(?:\.\d|\s{0,3}[),]))/g, (w: string, pre: string, labels: string, at: number, all: string) => (inFluorineList(all, at) ? `${pre}F-${/(\d{1,2}['′]?)-F$/.exec(labels)![1]}` : w))
    // (a fluorine or a group with it told by its place, "4-CF3 (−62.5)", "p-F (−115.2, m)", "4-CF3: −62.5", as the shift with its details, those before it too, "CF3 (s, −62.5)")
    .replace(/([,;δ:]\s{0,3})((?:(?:\d{1,2}['′]?(?:,\d{1,2}['′]?){0,3}|[omp]|ortho|meta|para)-)?(?:(?:Ar-?|[OSNC]-?)?(?:CH?F[2₂3₃]?|F)|\(CF[3₃]\)[23₂₃]|SF[5₅]|[BP]F[46₄₆][-−⁻]?))(?:\s{0,3}\(\s{0,3}((?:\d{0,2}[A-Za-z]{1,5}\s{0,3},\s{0,3}){0,3})([-−–]?\d{1,3}(?:\.\d{1,3})?)\s{0,3}(?:ppm\s{0,3})?(?:,\s{0,3}([^()]{1,80}))?\)|\s{0,3}:\s{0,3}([-−–]\d{1,3}\.\d{1,3})(?![\d.]))/g, (w: string, pre: string, label: string, first: string | undefined, shift: string | undefined, more: string | undefined, alone: string | undefined, at: number, all: string) =>
      (!inFluorineList(all, at) ? w : alone ? `${pre}${alone}` : `${pre}${shift} (${[first?.replace(/\s{0,3},\s{0,3}$/, ''), more].filter(Boolean).join(', ') || label})`))
    // (fluorines that share a shift are one label, as an "F-2,6" would leave its 2 and 6 as shifts)
    .replace(/([,;δ:]\s{0,3})F-?\d{1,2}(?:(?:,|\s?\/\s?|,\s{0,3}F-|\/F-|\sand\sF-)(?:F-?)?\d{1,2}){0,4}(?:,|\s?\/\s?|,\s{0,3}F-|\/F-|\sand\sF-)(?:F-?)?(\d{1,2})(?=\s{0,3}\(\s{0,3}[-−–]?\d{1,3}\.\d)/g, (w: string, pre: string, last: string, at: number, all: string) => (inFluorineList(all, at) ? `${pre}F-${last}` : w));
  if (/(?:^|[^\d])1\s?H(?=[\s-]|\{)|¹H/.test(text)) {
    // ("2-H, 6-H (7.10)" as "H-2, H-6 (7.10)")
    text = text.replace(/([,;δ:]\s{0,3})((?:\d{1,2}['′]?-H\s{0,3}(?:,|\/|and\s)\s{0,3}){1,5}\d{1,2}['′]?-H)(?=\s{0,3}\(\s{0,3}\d{1,2}\.\d)/g, (_w, pre: string, labels: string) => pre + labels.replace(/(\d{1,2}['′]?)-H/g, 'H-$1'))
      // (and with no brackets, "2-H, 6-H 7.10 (d, 2H)": the last alone)
      .replace(/([,;δ:]\s{0,3})(?:(?:\d{1,2}['′]?-H|H-\d{1,2}['′]?)\s{0,3}(?:,|\/|and\s)\s{0,3}){1,5}(?:(\d{1,2})['′]?-H|H-(\d{1,2})['′]?)(?=\s{0,3}(?::\s{0,3}|\s)\s{0,3}\d{1,2}\.\d)/g, (_w, pre: string, a?: string, b?: string) => `${pre}H-${a ?? b}`)
      // (a range with each end's hydrogens, "7.30 (2H, d)–7.26 (2H, d)", as "7.30–7.26 (4H, d)"; a hyphen with spaces may part two signals, "3.80 (3H, s) - 3.75 (3H, s)")
      .replace(/(\d{1,2}\.\d{1,3})\s{0,3}\(([^()]{1,60})\)(?:[-‒–—]|\s{1,3}[‒–—]\s{1,3})(\d{1,2}\.\d{1,3})\s{0,3}\(([^()]{1,60})\)/g, (w: string, a: string, one: string, b: string, two: string) => {
        const x = withCount(one), y = withCount(two);
        return x && y && Number(a) > Number(b) && Number(a) - Number(b) <= (Number(b) < 1 ? 0.3 : 1) ? `${a}–${b} (${[`${x.n + y.n}H`, x.rest === y.rest ? x.rest : 'm'].filter(Boolean).join(', ')})` : w;
      });
  }
  // (labels of one carbon shift in a whole number, "C-2, C-6 (128)", or with no brackets, "C-2, C-6 128.4": the last alone, as their numbers could be shifts too)
  text = text.replace(/([,;δ:]\s{0,3})C-\d{1,2}['′]?(?:\s{0,3}(?:,|\/|and\s)\s{0,3}C-\d{1,2}['′]?|[,/]\d{1,2}['′]?){0,4}(?:\s{0,3}(?:,|\/|and\s)\s{0,3}C-|[,/])(\d{1,2})['′]?(?=\s{0,3}\(\s{0,3}\d{2,3}\s{0,3}[),]|\s{0,3}(?::\s{0,3}|\s)\s{0,3}\d{2,3}\.\d)/g, '$1C-$2');
  // (a count before a carbon's shift, "2 × 128", "2 × 128.4 (CH)"; not a proton's)
  return /(?:^|[^\d])1\s?H(?=[\s-]|\{)|¹H/.test(text) && !/13\s?C|¹³C/.test(text) ? text
    : text.replace(/([,;δ:]\s{0,3})(\d{1,2})\s{0,3}[xX×*]\s{0,3}(\d{2,3}(?:\.\d{1,3})?)(?:\s{0,3}ppm)?(?:\s{0,3}(\()(?!\s{0,3}\d{1,2}\s?C\s?[),])|(?=\s{0,3}(?:[,;]|and\s|\.(?!\d)|$)))/g, (_w, pre: string, n: string, shift: string, open?: string) => `${pre}${shift} (${n}C${open ? ', ' : ')'}`)
      // (or after it, "128.4 × 2", "128.4 (CH) × 2")
      .replace(/([,;δ:]\s{0,3}\d{2,3}(?:\.\d{1,3})?)\s{0,3}(?:ppm\s{0,3})?(?:\(\s{0,3}([A-Z][^()\s\d]{0,5}[23₂₃]?)\s{0,3}\)\s{0,3})?[xX×*]\s{0,3}(\d{1,2})\s?C?(?:\s{0,3}\(\s{0,3}([A-Z][^()\s\d]{0,5}[23₂₃]?)\s{0,3}\))?(?=\s{0,3}(?:[,;]|and\s|\.(?!\d)|$))/g, (_w, pre: string, is: string | undefined, n: string, is2: string | undefined) => `${pre} (${n}C${is ?? is2 ? `, ${is ?? is2}` : ''})`);
}

/** Whole reports in square brackets, each "[13C NMR (101 MHz, CDCl3) δ 170.5 [2C], 21.0]", as the text without those brackets; any other text as it is. */
export function withoutOuterSquares(text: string): string {
  if (!/^\s{0,3}\[/.test(text)) return text;
  const REPORT = /\[(?=[^[\]]{0,20}NMR)((?:[^[\]]|\[[^[\]]{0,60}\]){1,20000})\]/g;
  return /^[\s;.,]*$/.test(text.replace(REPORT, '')) ? text.replace(REPORT, '$1') : text;
}

/**
 * A report in the words the readers know: labels of a list written in less usual ways as the usual ones, and without the literature's numbers that are
 * told by the words beside them (a list before the measured one, references, one whole number compared). One step for Check NMR Data and the SI Project.
 */
export function plainReport(textIn: string, /** Whether a text with no heading is a carbon list. */ carbon = false): string {
  // (a label's raised or lowered 3, "CH₃-1", as typed plainly)
  // (and full-width digits, "１２８．4", and a raised decimal point, "128·4", not the dot of a hydrate, "2·2H2O")
  // (a whole report in square brackets, "[13C NMR (101 MHz, CDCl3) δ 170.5, 21.0]", without them)
  const plain = withoutOuterSquares(textIn).replace(/[０-９]/g, (c) => String(c.charCodeAt(0) - 0xff10)).replace(/(\d)．(?=\d)/g, '$1.').replace(/(\d)·(?=\d{1,12}(?!\d|[ABD-Z[]|C[\w(]))/g, '$1.')
    // (another raised dot may part two numbers, "170.5•128.4", "128•130", "1•3-diaxial": a point only between a whole number and one digit, or a small one and two)
    .replace(/(^|[^\d.,·∙⋅•・˙])(\d{1,3})[∙⋅•・˙](\d{1,2})(?![\d.,]\d|[\d·∙⋅•・˙+⁺A-Za-z]|-[a-z])/g, (w: string, pre: string, a: string, b: string) => (b.length === 1 || Number(a) < 15 ? `${pre}${a}.${b}` : w));
  // (a count of carbons in square brackets, "140.2 [2C]", as in round ones)
  let text = plain.replace(/(\d[.,]\d{1,3}\s{0,3})\[\s?(\d{1,2}\s?C)\s?\]/g, '$1($2)').replace(/CH([₂₃])(?=-\d)/g, (_w, n: string) => (n === '₂' ? 'CH2' : 'CH3'))
    // (a group on an O, N or S typed with a long dash, "O–TMS (0.0)")
    .replace(/((?:^|[,;])\s{0,3}(?:O|S|NH?))[‐‒–—](?=[A-Za-z][A-Za-z\d₂₃]{0,8}\s{0,3}[([]\s{0,3}[−-]?\d)/g, '$1-')
    // (a label, or a pair of them, typed with a long dash, "H–2 (7.26, d)", "C–2/C–6 (128.4)", or with its place on the ring, "C-ipso-1 (128.4)", "Cipso (128.4)")
    .replace(/((?:^|[,;δ])\s{0,3})((?:C(?:q|H[23]?)?|H[a-z]?|NH|Ar)[‒–—-]\d{1,2}[a-z'′]{0,2}(?:\s?\/\s?(?:C(?:q|H[23]?)?|H[a-z]?|NH|Ar)?[‒–—-]?\d{1,2}[a-z'′]{0,2}){0,3})(?=\s{0,3}[([])/g, (_w: string, pre: string, label: string) => pre + label.replace(/[‒–—]/g, '-'))
    .replace(/((?:^|[,;δ])\s{0,3}C)-?(ipso|ortho|meta|para)(?:(-?\d{1,2})|)(?=\s{0,3}[([]\s{0,3}\d)/g, (_w: string, pre: string, place: string, n?: string) => (n ? `${pre}-${n.replace('-', '')}` : `${pre}${place === 'ipso' ? 'q' : ''}`));
  text = plainItems(text);
  if (/lit|ref|reported/i.test(text)) {
    text = text.replace(LITERATURE_BEFORE, (w: string, pre: string, at: number, all: string) => (staysInList(w.slice(pre.length)) && !(/,\s{0,3}$/.test(w) && /δ[^δ]*\d(?:(?!NMR)[^δ]){0,300}$/.test(all.slice(Math.max(0, at - 400), at))) ? pre : w))
      .replace(LITERATURE_THEN_FOUND, (w: string, pre: string, list: string) => (staysInList(list) ? `${pre.replace(/δ\s{0,3}$/, '')}δ ` : w))
      .replace(LITERATURE_WHOLES, '$1')
      .replace(LITERATURE_IN_DETAILS, (_w: string, own: string, count: string | undefined) => (count && !/\d\s?H(?![A-Za-z])/.test(own) ? `${own}, ${count}` : own))
      .replace(LITERATURE_BRACKET, '$1')
      .replace(REFERENCE_AFTER, '$1')
      // (the shift the list is referenced to, "21.0 ref. δ 77.16", one alone after the list)
      .replace(/(\d[.,]\d{1,3}\s{0,3}(?:ppm\s{0,3})?(?:\([^()]{0,60}\)\s{0,3})?)[,;.]?\s{0,3}\(?[Rr]ef(?:\.|erence)?:?\s{0,3}δ\s{0,3}[HC]?\s{0,3}=?\s{0,3}\d{1,3}[.,]\d{1,3}(?:\s{0,3}ppm)?\)?(?=\s{0,3}(?:$|\n|;|\.(?!\d)))/g, '$1')
      // (the literature's own list in square brackets, "lit. [170.5, 21.0]")
      .replace(/([^A-Za-z])(?:[Ll]it(?:erature|\.)?(?:\s(?:values?|data|shifts?))?|[Rr]eported):?\s{0,3}\[\s{0,3}\d{1,3}\.\d[^[\]]{0,2000}\]/g, '$1')
      // (a reference's number only after a shift with decimals: "δ 170, 128, lit. 171, 129" has shifts; nor "lit. 170,6", a shift with a decimal comma)
      .replace(REFERENCES, (w: string, pre: string, ref: string | undefined, at: number, all: string) => (ref || /[-‒–—−]\s{0,3}\d/.test(w) || /(?:^|[^\d.])\d{1,3}\.\d{1,3}(?![\d.])[^;\n]{0,80}$/.test(all.slice(Math.max(0, at - 90), at)) || (!/\d,\d/.test(w) && /(?:^|[^\d.,])\d{1,3},\d{1,2}(?![\d.,]\d?)[^;\n]{0,80}$/.test(all.slice(Math.max(0, at - 90), at))) ? pre + (all[at + w.length] === ':' ? 'lit.' : '') : w))
      .replace(WHOLE_COMPARED, (w: string, shift: string, details: string, whole: string) => (Math.abs(Number(shift.replace(',', '.')) - Number(whole)) <= 4 ? shift + details : w))
      // (the literature's conditions, "lit. (CDCl3, 400 MHz) 5.32, 2.12", after a shift of the list)
      .replace(/([,;.]\s{0,3}lit(?:erature|\.)?:?)\s{0,3}\([^()]{0,40}MHz[^()]{0,40}\)\s{0,3}:?(?=\s{0,3}\d{1,3}[.,]\d)/gi, (w: string, word: string, at: number, all: string) => (/δ[^δ]*\d/.test(all.slice(Math.max(0, at - 400), at)) ? word : w));
  }
  // ("…, reported: 5.32, 2.12" as "lit.: 5.32, 2.12")
  if (/eported:/.test(text)) text = text.replace(/([,;.]\s{0,3})[Rr]eported:(?=\s{0,3}\d{1,3}[.,]\d)/g, (w: string, pre: string, at: number, all: string) => (/δ[^δ]*\d/.test(all.slice(Math.max(0, at - 400), at)) && !ISOMER_BEFORE.test(all.slice(Math.max(0, at - 60), at + 1)) ? `${pre}lit.:` : w));
  // (labels with commas, one after another, from the heading on: "δC14, 22, C15, 28" is no "δC 14")
  text = text.replace(/(δ\s{0,3})C-?(\d{1,2}),\s{0,3}(\d{1,3}(?:[.,]\d{1,2})?)((?:\s{0,3}[,;]\s{0,3}C-?\d{1,2},\s{0,3}\d{1,3}(?:[.,]\d{1,2})?){1,60})(?![\d.]|\s{0,3}[:=(])/g, (w: string, d: string, n: string, shift: string, more: string) => {
    const rest = [...more.matchAll(/C-?(\d{1,2}),\s{0,3}(\d{1,3}(?:[.,]\d{1,2})?)/g)];
    return rest.every((m, k) => Number(m[1]) === Number(n) + k + 1) ? `${d.trimEnd()}C ${[shift, ...rest.map((m) => m[2])].join(', ')}` : w;
  })
    // (and labels glued to their shifts, "C1170,5, C2 128,4, C3 21,0", when each is one more than the one before)
    .replace(/((?:MHz[^()]{0,40}\)|[,;:δ])\s{0,3})(C\d\s?\d{2,3}[.,]\d{1,2}(?:\s{0,3}[,;]\s{1,3}C\d\s?\d{2,3}[.,]\d{1,2}){1,8})(?!\d|[.,]\d)/g, (w: string, pre: string, list: string) => {
      const items = [...list.matchAll(/C(\d)(\s?)(\d{2,3}[.,]\d{1,2})/g)];
      // ("δC170.5, C2 128.4" is a heading and its first shift, no C1 at 70.5; "δC1170.5" can only be a label's)
      if (pre.includes('δ') && !items[0][2] && Number.parseInt(items[0][3], 10) < 100) return w;
      return items.some((m) => !m[2]) && items.every((m, k) => Number(m[1]) === Number(items[0][1]) + k) ? pre + items.map((m) => `C${m[1]} (${m[3]})`).join(', ') : w;
    });
  // (one number compared with the shift before it or a reference's, "170.0, cf. 14.2, Boc (80.1, 28.3)", "170.0, lit. 12, Boc (…)", before a group: never the first of a literature's list)
  if (/cf|lit/i.test(text)) text = text.replace(/(\d{1,3}(?:[.,]\d{1,3})?)(\s{0,3}(?:\([^()]{0,60}\)\s{0,3})?),\s{0,3}(cf\.?|lit(?:erature|\.)?)\s{1,3}(\d{1,3}(?:[.,]\d{1,3})?)(?=\s{0,3},\s{0,3}[A-Za-z][^\s,;()]{0,18}\s?\(\s{0,3}\d)/gi, (w: string, shift: string, details: string, word: string, n: string) => (/^cf/i.test(word) || /^(?:[12]?\d|30)$/.test(n) || (!/[.,]/.test(n) && Math.abs(Number(shift.replace(',', '.')) - Number(n)) <= 4) ? shift + details : w));
  // (how many isomers or signals there are, "reported as 2 rotamers")
  text = text.replace(/([a-z]\s)\d{1,2}\s(?=(?:(?:rota|diastereo|iso|confor)mers|signals|peaks|carbons|species)(?![A-Za-z]))/g, '$1');
  // (the shift the list is referenced to, after it, "14.1; referenced to 77.16 ppm")
  if (/referenced|calibrated|relative/i.test(text)) text = text.replace(/(\d[.,]\d{1,3}\s{0,3}(?:ppm\s{0,3})?(?:\([^()]{0,60}\)\s{0,3})?)[,;.]\s{0,3}(?:(?:(?:chemical\s)?shifts|spectra|spectrum|all)\s(?:were\s|was\s|are\s|is\s)?)?(?:referenced|calibrated|relative)\s(?:to|at|against)\s(?:[^\s,;()]{1,20}\s){0,4}\(?(?:δ\s{0,3}[HC]?\s{0,3}=?\s{0,3})?\d{1,3}[.,]\d{1,3}(?!\d)(?:\s{0,3}ppm)?\)?(?=\s{0,3}(?:[.;,)\n]|$))/gi, '$1');
  text = withoutLiteratureReport(text);
  // (a group's formula with brackets of its own before its shift, "C(CH3)3 (28.3)", "Si(CH3)3 (-1.1)", as its symbol, so that its 3 is no shift)
  // (a phosphonate's, "P(O)(OEt)2 (62.1)", as the phosphite's group, and a chain's, "(CH2)3 (28.3)", as one CH2)
  const inBrackets = hasNumberInBracket(text);
  if (inBrackets) text = text.replace(/P\(=?O\)(?=\((?:[nist]-?)?[A-Z][A-Za-z\d₂₃]{0,8}\)[2₂]\s{0,3}[([]\s{0,3}[−-]?\d)/g, 'P')
    .replace(/([,;:=]\s{0,3}|δC?\s{0,3})\(CH[2₂]\)(?:\d{1,2}|[₂-₉n])(?=\s{0,3}[([]\s{0,3}[−-]?\d)/g, '$1CH2');
  // (and the ones written from their methyls, "(CH3)3C (28.3)", "(CH3)3Si (-1.1)")
  if (inBrackets) text = text.replace(/(^\s{0,3}|[,;:]\s{0,3}(?:and\s{1,3})?|δ[CH]?\s{0,3})\(CH[3₃]\)([23₂₃])(CH?|Si|N)(-?O)?(?=\s{0,3}[([]\s{0,3}[−-]?\d)/g, (_w: string, pre: string, count: string, atom: string, o?: string) => `${pre}${o ? 'O' : ''}${symbolOf(atom, 'CH3', count)}`);
  if (inBrackets) text = text.replace(FORMULA_GROUP, (_w: string, pre: string, o: string, atom: string, on: string, count: string) => `${pre}${o.replace('-', '').replace('NH', 'N')}${symbolOf(atom, on, count)} `);
  text = text.replace(FORMULA_COUNT, (_w: string, before: string, n: string) => before + String.fromCharCode(0x2080 + Number(n)));
  // (an isomer's number before its bracket, "Rotamer 1 (80.1)", as a circled one, so that it is no shift: unreadGroups gives it back as typed)
  if (inBrackets) text = text.replace(/([Mm]ajor|[Mm]inor|[Rr]otamer|[Dd]iastereomer|[Ii]somer|[Cc]onformer)\s{1,3}(1\d|20|[1-9])\s{0,3}(?=[([]\s{0,3}[−-]?\d)/g, (_w: string, name: string, n: string) => `${name} ${String.fromCharCode(0x245f + Number(n))} `);
  // (the count before a group's name with its shift after it is no shift, "2×Boc 28.4")
  text = text.replace(/(^\s{0,3}|[,;:=]\s{0,3}(?:and\s{1,3})?|δ[CH]?\s{0,3}|\sand\s{1,3}|\)\s{0,3})\d{1,2}\s?[x×]\s?(?!C(?:H[\d₂₃]?|q)\s)(?=[A-Z][A-Za-z][A-Za-z\d₂₃]{0,8}\s{1,3}[−-]?\d{1,3}\.\d)/g, '$1');
  // (a whole shift too, "2×Boc (28)": the count before a group is no shift)
  if (inBrackets) {
    for (const [re, to] of LABELS) text = text.replace(re, to);
  }
  // (a range with no details from its higher end, "7.20 to 7.80" too: the readers take one written so)
  if (/[Tt]o\s/.test(text)) text = text.replace(RANGE_IN_WORDS, (w: string, pre: string, a: string, b: string, multiplet?: string, bare?: string) => (Math.abs(Number(a.replace(',', '.')) - Number(b.replace(',', '.'))) <= (multiplet ? 5 : bare !== undefined ? 1 : 3) ? (bare !== undefined && Number(a.replace(',', '.')) < Number(b.replace(',', '.')) ? `${pre}${b}–${a}` : `${pre}${a}–${b}`) : w));
  text = text.replace(LETTER_BEFORE_BRACKET, '$1$2 ($3, ')
    .replace(BARE_RANGE, (w: string, pre: string, range: string, letter: string, at: number, all: string) => (besideBarePeak(all, at) ? w : `${pre}${range} (${letter})`))
    // (labels with a comma after them, then one with its bracket, "δ C1, 14, C2 (21.0)")
    .replace(/(δC?\s{0,3}|[,;]\s{0,3})C-?(\d{1,2}),\s{0,3}(\d{1,3}(?:\.\d{1,3})?)(?=\s{0,3}[,;]\s{0,3}C-?(\d{1,2})\s{0,3}\(\s{0,3}\d{1,3}[.,]\d)/g, (w: string, pre: string, n: string, shift: string, next: string) => (Number(next) === Number(n) + 1 ? pre + shift : w));
  // (carbons' labels with whole-number shifts, two or more, "C1 (170), C2 (128)", or one too large for a count, "C1 (170)")
  // (and not in the words after a list whose shifts stand on their own, "170.5 (C1), 21.0; C1 (15), C2 (20) were assigned")
  // (labels with whole-number shifts and no brackets, two or more from the start of the list, "δ C-1 145, C-2 136", as the shifts; straight after the header the list gets the δ it leaves out)
  // (and the C, where only its labels said that it is a carbon list)
  // (named before the list, not in what comes after it, "…; sodium carbonate")
  const carbonNamed = (before: string): boolean => /13\s?C|¹³C|[Cc]arbon(?![a-z])/.test(before.slice(-400));
  if (CARBON_LIST.test(text)) {
    text = text.replace(LABELED_UNPARTED, (w: string, pre: string, list: string) => { const shifts = labeledInOrder(list); return shifts ? pre + shifts.join(', ') : w; })
      // (with a decimal each, as the shifts around them have)
      .replace(LABELED_AFTER, (w: string, pre: string, list: string, at: number, all: string) => { const shifts = labeledInOrder(list); return shifts && inCarbonList(all, at + pre.length, carbon) ? `${pre}${shifts.map((x) => `${x}.0`).join(', ')}` : w; });
  }
  if (CARBON_LIST.test(text)) text = text.replace(LABELED_WHOLES, (w: string, pre: string, list: string, at: number, all: string) => REMARK_AFTER.test(`, ${all.slice(at + w.length, at + w.length + 160)}`) ? w : `${pre}${pre.startsWith('MHz') ? 'δ ' : ''}${!/C/.test(pre) && !carbonNamed(all.slice(0, at)) ? 'C ' : ''}${list.replace(/(?:and\s{1,3})?C(?:-?\d{1,2}[a-z'′]?|=[OCN]|q|H[23₂₃]?)(?:\s{0,3}\(\s{0,3}(\d{2,3})\s{0,3}\)|\s{1,3}(?=\d))/g, '$1')}`);
  // (a carbon's kind after its bracket, "C1 (170) quaternary, C2 (128)", says nothing of its shift)
  if (CARBON_LIST.test(text)) text = text.replace(/(C-?\d{1,2}[a-z'′]{0,2}\s{0,3}\(\s{0,3}\d{2,3}\s{0,3}\))\s{1,3}(?:quat(?:ernary|\.)?|tertiary|secondary|primary|aromatic|aliphatic|olefinic|vinylic|carbonyl)(?=\s{0,3}(?:[,;]|\.?\s{0,3}$))/g, '$1');
  // (first without a remark's, "C1 (15) was assigned", "C=O (165) not observed")
  if (CARBON_LIST.test(text)) text = text.replace(WHOLE_LABELED, (w: string, pre: string, _shift: string, at: number, all: string) => (REMARK_AFTER.test(all.slice(at + w.length, at + w.length + 160)) ? pre : w));
  const wholes = CARBON_LIST.test(text) ? [...text.matchAll(WHOLE_LABELED)] : [];
  // (one alone of 30 or less only where it is the whole list, "δ C1 (17)")
  const alone = wholes[0];
  if (wholes.length > 1 || Number(alone?.[2]) > 30 || (alone?.[1].startsWith('δ') && /^\s{0,3}(?:\.?\s{0,3}$|\.\s{1,3}[A-Z\d])/.test(text.slice(alone.index + alone[0].length)))) {
    // (its own list alone, from its δ or heading: a ¹H list before it has decimals of its own)
    const first = wholes[0].index + wholes[0][1].length, list = text.slice(Math.max(0, first - 3000), first);
    const start = Math.max(0, list.lastIndexOf('δ'), list.lastIndexOf('13C'), list.lastIndexOf('13 C'), list.lastIndexOf('¹³C'));
    if (!/[,;:=δ]\s{0,3}\d{1,3}\.\d{1,3}(?!\d|\s?MHz)/.test(list.slice(start))) {
      // (straight after the header the list gets the δ it leaves out)
      text = text.replace(WHOLE_LABELED, (w: string, pre: string, shift: string, at: number, all: string) => (inCarbonList(all, at + pre.length) ? `${pre}${pre.startsWith('MHz') ? 'δ ' : ''}${shift}${wholes.length > 1 ? '' : ' (C)'}` : w));
    }
  }
  // (a name with places and its shift glued to it, "1,2-Dichloroethane(43)", as with a space, "1,2-Dichloroethane 43")
  text = text.replace(/([,;]\s{0,3}|δ[CH]?\s{0,3})(\d{1,2}(?:,\d{1,2}){1,2}-[A-Z][a-z]{3,20})\((\d{1,3}(?:\.\d{1,3})?)\)/g, (w: string, pre: string, name: string, shift: string, at: number, all: string) => (Number(shift) >= 10 && inCarbonList(all, at + pre.length) ? `${pre}${name} ${shift}` : w));
  // (a solvent's full name, "Acetone (206.3)", only at the end of the list: elsewhere it may be the compound's group, "Pyridine (150.1, 124.0), 21.0")
  const outside = outsideBrackets();
  if (inBrackets) text = text.replace(OTHERS_IN_BRACKET, (w: string, pre: string, label: string, at: number, all: string) => (outside(all, at + pre.length) && (!pre.startsWith('δ') || /^\s{0,3}[,;]/.test(all.slice(at + w.length, at + w.length + 4))) && (NO_ATOM.test(label) || NOT_A_GROUP.test(label) || findSolvent(label) || (isSolventName(label) && /^\s{0,3}(?:$|[.;\n])/.test(all.slice(at + w.length, at + w.length + 4)))) ? pre : w));
  // (the isomers' ratio, "rotamers (60.0/40.0)", is no shift)
  text = text.replace(/[,;]\s{0,3}(?:[Rr]ota|[Dd]iastereo|[Ii]so|[Cc]onfor)mers\s{0,3}\(\s{0,3}(\d{1,2}(?:\.\d{1,2})?)\s{0,3}[/:]\s{0,3}(\d{1,2}(?:\.\d{1,2})?)\s{0,3}\)(?=\s{0,3}(?:[,;\n]|\.(?!\d)|$))/g, (w: string, a: string, b: string, at: number, all: string) => (Math.abs(Number(a) + Number(b) - 100) < 0.6 && outside(all, at) ? '' : w));
  // (no rewrite above puts a number after a bracket that had none)
  if (!inBrackets) return text;
  const unwrap = (w: string, pre: string, group: string, inside: string, at: number): string | null => {
    const from = at + pre.length, formula = FORMULA_NAME.test(group) || LABELED_CARBON.test(group);
    if (!(formula || isGroup(group)) || !inCarbonList(text, from, carbon)) return null;
    const before = text.slice(Math.max(0, from - 400), from), after = text.slice(at + w.length, at + w.length + 400);
    const start = listBefore(before), sign = decimalsOf(start, after, inside);
    // (whether numbers stand before it, a label's own aside, "C1")
    const numbered = /(?:^|[\s,;])\d/.test(start);
    const read = shiftsIn(inside, sign === '.');
    if (!read) return null;
    const isWhole = read.shifts.every((x) => !x.decimals);
    // (a ratio is none of its shifts, "rotamers (60/40)", "diastereomers (85, 15)", nor a share or a count, "major (60)", "rotamers (2)", "C(CH3)3 (9)")
    const whole = read.shifts.filter((x) => !x.decimals), sum = read.shifts.reduce((t, x) => t + Number(`${x.whole}.${x.decimals || 0}`.replace('−', '-')), 0);
    if ((inside.includes('/') && ((whole.length > 0 && sum <= 100) || (OWN_ISOMER.test(group) && Math.abs(sum - 100) < 0.6))) || (isWhole && ((OWN_ISOMER.test(group) && Math.abs(sum - 100) < 1.5) || (/^[Mm]ajor(?!.*[①-⑳])/.test(group) && sum <= 100)))) return null;
    if (whole.some((x) => (/^[−-]/.test(x.whole) ? isWhole && !SILYL.test(group) : Number(x.whole) < 10))) return null;
    // (whole numbers of a group that stand alone are read elsewhere, "C=O (170)", and may be a remark's, "C1 (15) was assigned")
    if (isWhole && (REMARK_AFTER.test(after) || LABELED_CARBON.test(group) || !(formula || WHOLES_OF.test(group)))) return null;
    // (one shift with a comma, "tBu (28,3)", only in a list with decimals: in one of whole numbers it may be two)
    if (read.commas && read.shifts.length === 1 && !sign && numbered) return null;
    // (of a carbon's shift and its proton's, "OMe (55.3, 3.80)" or "CH3 (1.25, 9.8)", the carbon's)
    let shifts = read.shifts;
    const protons = shifts.filter((x) => x.decimals && !/^[−-]/.test(x.whole) && Number(x.whole) < 5);
    if (shifts.length === 2 && protons.length === 1 && !whole.length && WITH_PROTON.test(group)) shifts = shifts.filter((x) => x !== protons[0]);
    // (of three or more, "Me (14.1, 13.8, 1.25)", nobody says which are the protons')
    if (read.shifts.length > 2 && protons.length && WITH_PROTON.test(group)) return null;
    // (a whole number gets a decimal: alone in a list it may be a count or a label)
    const pointed = shifts.map((x) => `${x.whole}.${x.decimals || '0'}`).join(', ');
    if (!(shifts.length < read.shifts.length || (formula ? !/(?:^|[^\d.−-])[0-4]\.\d/.test(pointed) : areCarbons(group, shifts.filter((x) => x.decimals || !/^[−-]/.test(x.whole)).map((x) => `${x.whole}.${x.decimals || '0'}`).join(', '), shifts.some((x) => x.count || x.details)))) || afterLiterature(before)) return null;
    // (its decimals written as the list around it writes them)
    const comma = sign ? sign === ',' : read.commas && !numbered;
    return shifts.map((x) => `${x.whole}${comma ? ',' : '.'}${x.decimals || '0'}${x.count || x.details ? ` (${[x.count && `${x.count}C`, x.details].filter(Boolean).join(', ')})` : ''}`).join(', ');
  };
  let out = '', done = 0;
  GROUP_BRACKET.lastIndex = 0;
  for (let m = GROUP_BRACKET.exec(text); m; m = GROUP_BRACKET.exec(text)) {
    // (its closing bracket stands before the next one's "and")
    GROUP_BRACKET.lastIndex--;
    const shifts = unwrap(m[0], m[1], m[2], m[3], m.index);
    if (shifts === null) continue;
    out += text.slice(done, m.index + m[1].length) + shifts;
    done = m.index + m[0].length;
  }
  return out + text.slice(done);
}

/** A group or a labeled atom with its numbers in a bracket as an item of a list, "NH (8.10)", "CH2 (2.45, 2.31)": [1] what is before, [2] the item, [3] its name (of GROUPS or LABELED_ITEM), [4] its numbers. */
const GROUP_ITEM = /(^\s{0,3}(?:[HC]\s{1,3})?(?:[:=]\s{0,3})?|[,;:]\s{0,3}(?:and\s{1,3})?|(?:[\d)]|ppm)\s{1,3}and\s{1,3})(([A-Za-z][A-Za-z\d₂₃=≡'′.-]{0,18}(?:\((?:[nist]-?)?[A-Z][A-Za-z\d₂₃]{0,8}\)[₂-₉]|(?:\s[A-Za-z\d①-⑳][A-Za-z\d₂₃]{0,11}(?:\s[AB①-⑳])?)?))\s{0,3}\(\s{0,3}(?:(?:~|≈|∼|ca\.\s|br\.?,?\s)\s{0,3})?([−-]?\d{1,3}[.,]\d{1,6}(?:\s{0,3}\([^()]{1,40}\))?(?:(?:\s{0,3}ppm)?\s{0,3}(?:[,;/]|and|[‒–—−-])\s{0,3}[−-]?\d{1,3}(?:[.,]\d{1,3}(?:\s{0,3}\([^()]{1,40}\))?|(?![\d.,]|\s{0,3}[A-Za-z(])|(?=,\s))){0,40}|[−-]?\d{1,3}(?=\s{0,3}(?:ppm\s{0,3})?[),])(?:\s{0,3},\s{1,3}[−-]?\d{1,3}(?:[.,]\d{1,3})?(?![\d.,]\d|\d|\s{0,3}[A-Za-z(])){0,20})\s{0,3}(?:ppm\s{0,3})?(?:(?:[,;]|and\s)\s{0,3}(?![−-]?\d{1,3}[.,]\d{1,3}(?!\d|\s?H))(?:[^()]|\([^()]{0,40}\)){1,80}|[,;]\s{0,3})?\))/g;
/** Names of a list's other items whose numbers may be shifts: a labeled atom, an exchangeable hydrogen, a fluorinated carbon. */
const LABELED_ITEM = /^(?:(?:[CH]|H[a-z]|Ar|Cq|CH[23]?-|NH-)-?\d{1,2}[a-z'′]{0,2}|H[a-z]?|NH[2₂]?|[OS]H|[ONS]-H|Ar-?H|CF[23₂₃]?)$/;
/** What a bracket of whole numbers counts, "carbons (12)", or gives the ratio of, "rotamers (85, 15)": no shifts. */
const COUNTED = /(?:carbons|signals|peaks|(?:rota|diastereo|iso|confor)mers)$/i;
/** A group's formula or symbol, "CH2CH2Br", "C6F5", no word, solvent or method. */
const looksLikeGroup = (name: string): boolean => /^[A-Z][A-Za-z\d₂-₉=()-]{0,18}$/.test(name) && !/[a-z]{4}|^[A-Z]{3,}\d{0,3}$/.test(name) && !NO_ATOM.test(name) && !NOT_A_GROUP.test(name) && !findSolvent(name) && !isSolventName(name) && !/^(?:Si\((?:CH3|Me)\)[4₄]|T[12]|[A-Z]|[EKJ][a-z]?|Fig|Ref|(?:F|P|B|N|Si|Se|Sn)-?\d{1,2}[a-z'′]?)$/.test(name);
/** An atom that is no carbon, with its place or its hydrogens, "F-2", "NH", "OH". */
const OTHER_ATOM = /^(?:(?:F|P|N|B|Si|Se|Sn)-?\d{1,2}[a-z'′]?|N-?H[2₂]?|[OS]-?H)$/;
/** A metal's carboxylate, triflate or acetylacetonate, "Pd(OAc)2": a salt added to the sample or a reagent, no group. */
const SALT = /^(?:Ag|Al|Ce|Co|Cu|Eu|Fe|Hg|In|La|Mg|Mn|Ni|Pb|Pd|Pr|Rh|Ru|Sc|Yb|Zn)\((?:OAc|OTf|OTFA|TFA|acac)\)[\d₂-₉]$/;
/** Where the brackets of numbers stand in a carbon list, from the item's name on, that no reader takes for its carbons once the ones withJoinedLabels knows are
 *  read: a proton's shifts, "Ar (7.40, 7.30)", another atom's, "F-2 (141.2)", or the literature's, "lit. Rotamer 1 (80.1)". */
export function otherBrackets(list: string): [number, number][] {
  const outside = outsideBrackets(), out: [number, number][] = [];
  for (const m of list.matchAll(/(^\s{0,3}|[,;:]\s{0,3}(?:and\s{1,3})?|[\d)]\s{1,3}and\s{1,3})((?:(?:lit|cf)\.?\s{1,3})?([A-Z][^\s()[\],;:]{0,18}(?:\([^()]{1,12}\)[\d₂-₉]?)?|[a-z]{4,13}(?:\sof\s[a-z]{4,14})?)(?:\s[A-Z①-⑳])?)\s{0,3}\(\s{0,3}(?:(?:~|≈|∼|ca\.\s|br,?\s)\s{0,2})?([−-]?\d{1,3}[.,]\d(?:[^()]|\([^()]{0,40}\)){0,300})\)/gi)) {
    const at = m.index + m[1].length;
    if (!outside(list, at)) continue;
    // (only what is plainly no carbon's: any other bracket stays for the reader)
    const numbers = [...m[4].matchAll(/(?:^|[^\d.])(\d{1,3}\.\d{1,3})(?!\s?(?:H|Hz)(?![a-z]))/g)].map((n) => Number(n[1]));
    const ofProtons = isGroup(m[3]) && !/[−-]\d/.test(m[4]) && numbers.length > 0 && (numbers.every((n) => n < 10) || (NO_LOW_CARBON.test(m[3]) && numbers.some((n) => n < 5))) && !areCarbons(m[3], m[4]);
    if (/^(?:lit|cf)\.?\s/i.test(m[2]) || OTHER_ATOM.test(m[2]) || SALT.test(m[2]) || ofProtons || afterLiterature(list.slice(Math.max(0, at - 400), at))) out.push([at, m.index + m[0].length]);
  }
  return out;
}
/** An item of a list the way it was typed, "C(CH3)3 (1.25)" for "tBu (1.25)": the words before its bracket where that stands once in the report; else null. */
function asTyped(typed: string, item: string): string | null {
  const open = item.lastIndexOf('(', item.search(/\(\s{0,3}(?:[~≈∼−-]|ca|br|\d)/)), inside = open < 0 ? '' : item.slice(open), at = inside ? typed.indexOf(inside) : -1;
  if (at < 0) return null;
  const nameAt = (at: number): string | undefined => /(?:^|[,;:=]\s{0,3}|\sand\s{1,3}|δ[CH]?\s{0,3})(?:and\s{1,3})?([^\s,;:=δ](?:[^,;:δ]|,(?=\d)){0,30})$/.exec(typed.slice(Math.max(0, at - 60), at))?.[1].replace(/^[^]*\sand\s/, '');
  const name = nameAt(at);
  // (the same bracket after another name says nothing of this one's)
  for (let next = typed.indexOf(inside, at + 1), n = 0; next >= 0; next = typed.indexOf(inside, next + 1)) if (++n > 50 || nameAt(next) !== name) return null;
  // (the header's end before it, "CDCl3) tBu", is none of its name)
  let depth = 0;
  for (const ch of name ?? '') { if (ch === '(') depth++; else if (ch === ')' && --depth < 0) return null; }
  return name && !depth ? name + inside : null;
}
/** The groups of a list with a number that a reader took for no shift, as typed, so it can say so: up to the end of the list's sentence. `read`: where in the
 *  list each shift it read, or range, starts and ends, in order, so that a number that stands elsewhere in the list too is no reason to say nothing. */
export function unreadGroups(list: string, read: readonly (readonly [number, number])[], /** The report as typed. */ typed = ''): string[] {
  if (!hasNumberInBracket(list)) return [];
  const outside = outsideBrackets(), out: string[] = [], end = list.search(/\.\s{1,3}[A-Z][a-z]{2}|\n\s{0,3}\n/);
  const part = end < 0 ? list : list.slice(0, end);
  let next = 0;
  GROUP_ITEM.lastIndex = 0;
  for (let m = GROUP_ITEM.exec(part); m; m = GROUP_ITEM.exec(part)) {
    // (its closing bracket stands before the next one's "and")
    GROUP_ITEM.lastIndex--;
    if (!(isGroup(m[3]) || FORMULA_NAME.test(m[3]) || LABELED_ITEM.test(m[3]) || looksLikeGroup(m[3])) || (COUNTED.test(m[3]) && !/\d[.,]\d/.test(m[4])) || (/^[1-9]$/.test(m[4]) && !LABELED_ITEM.test(m[3])) || !outside(list, m.index + m[1].length)) continue;
    const before = list.slice(Math.max(0, m.index - 400), m.index);
    if (afterLiterature(before) || OTHER_DATA.test(withoutDetails(before))) continue;
    const from = m.index + m[1].length + m[3].length;
    const all = [...m[4].replace(/\([^()]*\)/g, (w) => ' '.repeat(w.length)).matchAll(/\d{1,3}(?:[.,]\d{1,3})?/g)].map((n) => list.indexOf(m![4], from) + n.index);
    while (next < read.length && read[next][1] <= from) next++;
    const near: (readonly [number, number])[] = [];
    for (let k = next; k < read.length && read[k][0] < m.index + m[0].length; k++) near.push(read[k]);
    if (!all.every((n) => near.some(([a, b]) => a <= n && n < b))) out.push(asTyped(typed, m[2]) ?? m[2].replace(/[①-⑳]/g, (c) => String(c.charCodeAt(0) - 0x245f)).replace(/\)([₂-₉])/, (_w, c: string) => `)${c.charCodeAt(0) - 0x2080}`));
  }
  return out;
}
