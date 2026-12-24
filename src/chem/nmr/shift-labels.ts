// The headings and atom labels of a peak list, "δC1: 171.36, C2: 60.5" or "C1 – 171, C2 – 60", read past the same way by Check
// NMR Data and the SI Project checks, so neither takes a label's number for a shift.

import { ISOMER_BEFORE, labelsFromFirst, PEAK_DETAILS_START, withoutListLabels } from './frequency';
import { peakMultiplicity } from './peak-details';
import { findSolvent } from './solvents';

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

/** Whether the dash after the number of "δC76 – 77.5" is a range's, the C being the heading's: a number too large for a label; or, with the C
 *  right after the δ, a multiplet's, "δC20 – 30 (m)", or in a list with no other label one of whole numbers or close by, "δC20 – 21.5".
 *  "C1 – 171.36", "C14 – 17.2, C15 – 22.6" and "δ C5 – 9.8" are labels. */
function isRange(list: string, w: string, spaced: boolean, n: number, shift: string): boolean {
  if (spaced && n <= 30) return false;
  if (Number(shift) <= n || /^\s{0,3}\(\s{0,3}(?:m|br)\b/.test(list.slice(w.length + shift.length))) return true;
  const later = LATER_LABEL.exec(list);
  // (a number over 50 with a much smaller label after it, "δC76 – 77.5, C1: 170.5", starts no labels, which stand in order)
  if (later) return n > 50 && Number(later[1]) < n - 1 && Number(shift) - n <= 5;
  return (n > 30 || !shift.includes('.') || Number(shift) - n <= 5);
}

/** A report with a label that has a space before its number and its shift in brackets, "δ C 1 (170.5), C 2 (128,4, CH)", as "C1 (170.5)", which each
 *  reader reads as the shift, and with the first alone of several labels for one shift, "H-2/H-6 (7.26, 2H, d)"; not a whole-number shift with its couplings, "δ C 63 (21.5, 3.0 Hz)". */
export function withJoinedLabels(text: string): string {
  const outside = outsideBrackets(), inGroup = outsideBrackets();
  return text.replace(/(^\s*|[,;:=)\]]\s{0,3}|δ[CH]?\s{0,3}|ppm\s{1,3})([CH])\s{1,3}(?=(\d{1,2})[a-z'′″]{0,2}\s{0,3}\(\s{0,3}[−-]?\d{1,3}[.,]\d{1,3}\s{0,3}(?:ppm\s{0,3})?[,)‒–—−-])(?!\d{1,2}[a-z'′″]{0,2}\s{0,3}\([^()J]{0,40}Hz)/g, (w: string, pre: string, x: string, n: string, at: number, all: string) => (outside(all, at + pre.length) && !(pre.trim() === 'δ' && Number(n) > 30) ? pre + x : w))
    .replace(/(^\s*|[,;:=)\]]\s{0,3}|δ[CH]?\s{0,3})([CH]-?\d{1,2}[a-z'′″]{0,2})(?:\s?(?:[/&]\s?|and\s|,\s?(?=[CH])|,(?=\d)|[–—-](?=[CH\d]))[CH]?-?\d{1,2}[a-z'′″]{0,2}){1,4}(?=\s{0,3}\(\s{0,3}[−-]?\d{1,3}[.,]\d{1,3}\s{0,3}(?:ppm\s{0,3})?[,)‒–—−-])(?!\d{1,2}[a-z'′″]{0,2}\s{0,3}\([^()J]{0,40}Hz)/g, (w: string, pre: string, first: string, at: number, all: string) => (inGroup(all, at + pre.length) ? pre + first : w));
}

/** A report with an atom's or group's label whose shift is in square brackets, "H-2 [7.26, 2H, d]", "C1 [170.5 (C=O)]", "NH [8.10, s]", as with round
 *  ones: "H-2 (7.26, 2H, d)", "C1 (170.5, C=O)". Not a proton's with a carbon's shift, "HMBC: H2 [128.4]", nor one in a peak's own details. */
export function withRoundBrackets(text: string): string {
  const outside = outsideBrackets();
  return text.replace(/((?:^|[^A-Za-z\d])(?:C(?:q|H[23]?)?-?\d{1,2}[a-z'′″]{0,2}|(?:[A-GI-Z]|H(?!-?\d{1,2}[a-z'′″]{0,2}\s{0,3}\[\s{0,3}(?:[2-9]\d|1\d\d)))[A-Za-z₂₃23=]{0,8}(?:-?\d{1,2}[a-z'′″]{0,2})?)\s{0,3})\[(\s{0,3}[−-]?\d{1,3}[.,]\d{1,3}(?![\d.])(?:[^[\]()]|\([^()]{0,40}\)){0,120})\]/g,
    (w: string, label: string, inside: string, at: number, all: string) => !outside(all, at) ? w : `${label}(${inside.replace(/^(\s{0,3}[−-]?\d{1,3}[.,]\d{1,3}\s{0,3}(?:ppm\s{0,3})?)\(([^()]*)\)\s{0,3}(?=$|,)/, '$1, $2')})`);
}

/** What a peak list names in the same way that is no atom of the compound: a solvent, a standard, an impurity, another value; so is a whole word, "Water", "Grease". */
const NO_ATOM = /^(?:CHCl3|CH2Cl2|CH3CN|CH3OH|H2O|HDO|HOD|TMS|DSS|TSP|Me4Si|SiMe4|DMF|DMA|DMSO|NMP|Et2O|DCM|DCE|EtOAc|AcOEt|PhMe|PhH|MeOH|EtOH|i-?PrOH|t-?BuOH|MeCN|MeNO2|THF|AcOH|TFA|MTBE|TBME|NEt3|Et3N|BHT|DME|C6H6|Me2CO|PPh3|Hex|Tol|Lit|Ref|Cf|Rf|pKa|Conc|MP)$/i;

/** A proton's or carbon's peak list with a group's label and its shift in brackets, "NH (8.10, 1H, s)", "Ha (7.26, d, J = 8.0 Hz)", "OMe (3.80, 3H, s)" or, of 13C,
 *  "C=O (170.5)", as the shift with its details. A proton's needs a count or a multiplicity; never what NO_ATOM names, "EtOAc (2.05, s)", nor a bracket of
 *  two shifts, "ArC (140.2, 128.4)". */
export function withoutGroupLabels(list: string, element: 'H' | 'C'): string {
  const outside = outsideBrackets();
  const item = (w: string, pre: string, label: string, v: string, more: string | undefined, at: number, all: string): string => {
    if (!outside(all, at) || NO_ATOM.test(label) || /[a-z]{4}/.test(label) || findSolvent(label)) return w;
    if (element === 'H' && !(more && (/^\s{0,3}\d{1,2}\s?H(?![A-Za-z])|[,;]\s{0,3}\d{1,2}\s?H(?![A-Za-z])/.test(more) || peakMultiplicity(more)))) return w;
    return `${pre}${v}${more ? ` (${more.trim()})` : ''}`;
  };
  return element === 'H'
    ? list.replace(/(^\s{0,3}(?:[:=]\s{0,3})?(?:H\s{1,3})?|[,;]\s{0,3})((?:(?:[nitsomp]|tert|[αβγ])-?)?[A-Z][A-Za-z\d₂₃]{0,8}(?:[-‐‑–=][A-Za-z\d]{1,6})?['′″’]{0,2})\s{0,3}\(\s{0,3}([−-]?\d{1,2}\.\d{1,3}(?:\s?[-‒–—−]\s?[−-]?\d{1,2}\.\d{1,3})?)\s{0,3}(?:ppm\s{0,3})?,((?:[^()]|\([^()]{0,40}\)){1,120})\)/g, item)
    : list.replace(/(^\s{0,3}(?:[:=]\s{0,3})?(?:C\s{1,3})?|[,;]\s{0,3})((?:[nit]-?)?[A-Z][A-Za-z₂₃23=]{0,8}(?:[-‐‑–=≡][A-Za-z]{1,6})?)\s{0,3}\(\s{0,3}([−-]?\d{2,3}\.\d{1,3})\s{0,3}(?:ppm\s{0,3})?(?:,(?!\s{0,3}\d{1,3}\.\d)((?:[^()]|\([^()]{0,40}\)){1,120}))?\)/g, item);
}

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

/** A list in the literature's words before the measured one, "lit. δ 7.30, 2.12; found δ 7.26, 2.10": what is before "found". */
const LITERATURE_BEFORE = /(^|[^A-Za-z\d-])(?:[Cc]f\.?\s{0,3})?(?:[Ll]it(?:erature|\.)?:?)\s{0,3}(?:δ|𝛿)[^;\n]{1,600};\s{0,3}(?=(?:[Ff]ound|[Mm]easured|[Oo]bserved|[Oo]bs\.|[Tt]his\swork):?\s{0,3}(?:δ|𝛿))/gu;
/** Whether the literature's list and what follows it, LITERATURE_BEFORE, is one stretch: in no bracket that closes, with no sentence's end or other list in it. */
function staysInList(w: string): boolean {
  let depth = 0;
  for (const ch of w) { if (ch === '(') depth++; else if (ch === ')' && --depth < 0) return false; }
  return !/NMR|\.\s{1,3}[A-Z\d]/.test(w);
}
/** The numbers of references, no shifts: "; see ref. 12, 13", ", as in lit. 12, 13 and 14", "lit. 12–14", "lit. 14:", "Data match
 *  ref. 14.". [1] what is before, [2] "ref". */
const REFERENCES = /([,;.]\s{0,3}(?:(?!NMR|HRMS|MS|IR)[A-Za-z]{1,14}\s{1,3}){0,8}?)(?:(?:see|as\sin|cf\.?|from|in)\s{1,3})?(?:(refs?|references?)|lit(?:erature)?)(?:\.\s{0,3}|\s{1,3})\[?\d{1,3}(?:\s{0,3}(?:,|and|&|[-‒–—−])\s{0,3}\d{1,3}(?!\d|\.\d)){0,8}\]?(?=\s{0,3}(?:$|[;)\n:]|\.(?!\d)))/gi;
/** One shift of the literature's in a whole number after one of the list's in decimals, "170.5, lit. 171, 128.4". */
const WHOLE_COMPARED = /(\d{1,3}[.,]\d{1,4})(\s{0,3}(?:ppm\s{0,3})?(?:\([^()]{0,60}\)\s{0,3})?),\s{0,3}lit(?:erature|\.)?:?\s{1,3}(\d{1,3})(?=\s{0,3}(?:ppm\s{0,3})?,\s{0,3}\d{1,3}[.,]\d)/gi;
/** Labels as withoutGroupLabels and withJoinedLabels know them, by what is written: [1] what is before, then the rest up to the bracket with the shift. */
const LABELS: [RegExp, string][] = [
  // N(CH3)2 is NMe2, 2×CH3 and 7-CH3 are CH3, =CH is CH, Cp* is Cp, and Cq 3 is Cq-3
  [/([,;:=]\s{0,3}|δ[CH]?\s{0,3})N\(CH[3₃]\)[2₂](?=\s{0,3}[([]\s{0,3}\d{1,3}[.,]\d)/g, '$1NMe2'],
  [/([,;:=]\s{0,3}|δ[CH]?\s{0,3})(?:\d\s?[x×]\s?|\d{1,2}[a-z'′]?-)(?=(?:CH[23₂₃]?|OMe|OCH[3₃]|Me|OH|NH[2₂]?)\s{0,3}[([]\s{0,3}\d{1,3}[.,]\d)/g, '$1'],
  [/([,;:]\s{0,3}|δ[CH]?\s{0,3})=(?=CH?[2₂]?\s{0,3}[([]\s{0,3}\d{1,3}[.,]\d)/g, '$1'],
  [/((?:[,;:=]|δ[CH]?)\s{0,3}Cp)\*(?=\s{0,3}[([]\s{0,3}\d{1,3}[.,]\d)/g, '$1'],
  [/([,;:=]\s{0,3}|δ[CH]?\s{0,3})(C(?:q|H[23₂₃]?))\s(?=\d{1,2}[a-z'′]{0,2}\s{0,3}[([]\s{0,3}\d{1,3}[.,]\d)/g, '$1$2-'],
  // (several labels of one shift: the first alone, "CH3-1, CH3-2 (21.0)", "H 2/H 6 (7.26, 2H, d)", "C-2,6 [128.4]")
  [/([,;:=]\s{0,3}|δ[CH]?\s{0,3})((?:C(?:q|H[23₂₃]?)?|H)[\s-]?\d{1,2}[a-z'′]{0,2})(?:\s{0,3}(?:[/&]|,)\s{0,3}(?:(?:C(?:q|H[23₂₃]?)?|H)[\s-]?|(?=\d{1,2}(?:\s{0,3},\s{0,3}\d{1,2}){0,3}\s{0,3}\[))\d{1,2}[a-z'′]{0,2}){1,4}(?=\s{0,3}[([]\s{0,3}\d{1,3}[.,]\d)/g, '$1$2'],
  // (a range in words, "H-2 (7.26 to 7.20, 2H, m)")
  [/([([]\s{0,3}\d{1,3}\.\d{1,3})\s{1,3}to\s{1,3}(?=\d{1,3}\.\d{1,3}\s{0,3}(?:ppm\s{0,3})?,)/g, '$1–'],
];
/** A range with its multiplicity and no bracket, "7.26–7.20 m, 2.10 (s, 3H)". */
const BARE_RANGE = /([,;:]\s{0,3}|δH?\s{0,3})(\d{1,2}\.\d{1,3}\s?[-‒–—−]\s?\d{1,2}\.\d{1,3})\s{1,3}(m|br\ss|s|d|t|q|dd)(?=\s{0,3}(?:[,;]|\.?\s{0,3}$))/g;
/** A shift alone with its multiplicity and no bracket, "2.10 s", which no reader takes: a list with one is not read in part. */
const BARE_PEAK = /(?:^|[^\d.–-])\d{1,2}\.\d{1,3}\s{1,3}(?:m|br\ss|s|d|t|q|dd)\s{0,3}(?:[,;]|\.?\s{0,3}$)/;
/** A carbon's label with a whole-number shift in its bracket, "C1 (170)": [1] what is before, [2] the shift. */
const WHOLE_LABELED = /([,;:=]\s{0,3}|δC?\s{0,3})C(?:q|H[23₂₃]?)?-?\d{1,2}[a-z'′]{0,2}\s{0,3}\(\s{0,3}(\d{2,3})\s{0,3}(?:ppm\s{0,3})?\)/g;
/** A group of carbons with the shifts of each in one bracket, "ArC (140.2, 128.4)", "aromatic C [140.2; 128.4 ppm]": [1] what is before, [2] the shifts. */
const SHIFTS_IN_BRACKET = /([,;:=]\s{0,3}|δC?\s{0,3})(?:Ar(?:-?CH?)?|C-?Ar|CHAr|[Aa]rom(?:atic|\.)?(?:\sCH?)?|C(?:q|H[23₂₃]?)?|C=[OCN]|C≡[CN]|CO|Ph)\s{0,3}[([]\s{0,3}(\d{2,3}\.\d{1,3}(?:\s{0,3}ppm)?(?:\s{0,3}[,;]\s{0,3}\d{2,3}\.\d{1,3}(?:\s{0,3}ppm)?){1,8})\s{0,3}[)\]]/g;
/** A solvent's, standard's or impurity's shifts in its bracket, "DMSO (39.5, 40.1)": [1] what is before, [2] the name. */
const OTHERS_IN_BRACKET = /([,;]\s{0,3})([A-Z][A-Za-z₂₃\d]{0,8}(?:-d\d{1,2})?)\s{0,3}\(\s{0,3}\d{1,3}\.\d{1,3}(?:\s{0,3},\s{0,3}\d{1,3}\.\d{1,3}){1,8}\s{0,3}\)/g;
/** The heading of a list and its element, the last before a place: "13C NMR", "δH". */
const HEADINGS = /(?:13|¹³)\s?(C)|(?:1|¹)\s?(H)(?=\s?(?:\{|[-‐-―]?\s?NMR))|δ\s?([CH])(?![a-z])/g;
/** Words after which numbers are not the list's: a 2D or edited spectrum, a chromatogram, an analysis. */
const OTHER_DATA = /DEPT|HMBC|HSQC|HMQC|COSY|NOE|ROE|TOCSY|HPLC|INADEQUATE|[Ff]ound|[Cc]alc|[Aa]nal/;
/** Whether a place stands in a list of carbon shifts, with no other data begun before it. */
function inCarbonList(all: string, at: number): boolean {
  const before = all.slice(Math.max(0, at - 3000), at);
  let last: RegExpExecArray | null = null;
  for (const m of before.matchAll(HEADINGS)) last = m;
  return !!last && !!(last[1] || last[3] === 'C') && !OTHER_DATA.test(before.slice(last.index));
}

/**
 * A report in the words the readers know: labels of a list written in less usual ways as the usual ones, and without the literature's numbers that are
 * told by the words beside them (a list before the measured one, references, one whole number compared). One step for Check NMR Data and the SI Project.
 */
export function plainReport(textIn: string): string {
  // (a label's raised or lowered 3, "CH₃-1", as typed plainly)
  let text = textIn.replace(/CH([₂₃])(?=-\d)/g, (_w, n: string) => (n === '₂' ? 'CH2' : 'CH3'));
  if (/lit|ref/i.test(text)) {
    text = text.replace(LITERATURE_BEFORE, (w: string, pre: string) => (staysInList(w.slice(pre.length)) ? pre : w))
      // (a reference's number only after a shift with decimals: "δ 170, 128, lit. 171, 129" has shifts; nor "lit. 170,6", a shift with a decimal comma)
      .replace(REFERENCES, (w: string, pre: string, ref: string | undefined, at: number, all: string) => (ref || /[-‒–—−]\s{0,3}\d/.test(w) || /(?:^|[^\d.])\d{1,3}\.\d{1,3}(?![\d.])[^;\n]{0,80}$/.test(all.slice(Math.max(0, at - 90), at)) || (!/\d,\d/.test(w) && /(?:^|[^\d.,])\d{1,3},\d{1,2}(?![\d.,]\d?)[^;\n]{0,80}$/.test(all.slice(Math.max(0, at - 90), at))) ? pre + (all[at + w.length] === ':' ? 'lit.' : '') : w))
      .replace(WHOLE_COMPARED, (w: string, shift: string, details: string, whole: string) => (Math.abs(Number(shift.replace(',', '.')) - Number(whole)) <= 1.5 ? shift + details : w))
      // (the literature's conditions, "lit. (CDCl3, 400 MHz) 5.32, 2.12", after a shift of the list)
      .replace(/([,;.]\s{0,3}lit(?:erature|\.)?:?)\s{0,3}\([^()]{0,40}MHz[^()]{0,40}\)\s{0,3}:?(?=\s{0,3}\d{1,3}[.,]\d)/gi, (w: string, word: string, at: number, all: string) => (/δ[^δ]*\d/.test(all.slice(Math.max(0, at - 400), at)) ? word : w));
  }
  // ("…, reported: 5.32, 2.12" as "lit.: 5.32, 2.12")
  if (/eported:/.test(text)) text = text.replace(/([,;.]\s{0,3})[Rr]eported:(?=\s{0,3}\d{1,3}[.,]\d)/g, (w: string, pre: string, at: number, all: string) => (/δ[^δ]*\d/.test(all.slice(Math.max(0, at - 400), at)) && !ISOMER_BEFORE.test(all.slice(Math.max(0, at - 60), at + 1)) ? `${pre}lit.:` : w));
  for (const [re, to] of LABELS) text = text.replace(re, to);
  if (!BARE_PEAK.test(text.replace(BARE_RANGE, '$1'))) text = text.replace(BARE_RANGE, '$1$2 ($3)');
  // (carbons' labels with whole-number shifts, two or more, "C1 (170), C2 (128)": one alone may be a shift with its count)
  // (and not in the words after a list whose shifts stand on their own, "170.5 (C1), 21.0; C1 (15), C2 (20) were assigned")
  const wholes = /13\s?C|¹³C/.test(text) ? [...text.matchAll(WHOLE_LABELED)] : [];
  if (wholes.length > 1) {
    // (its own list alone, from its δ or heading: a ¹H list before it has decimals of its own)
    const first = wholes[0].index + wholes[0][1].length, list = text.slice(Math.max(0, first - 3000), first);
    const start = Math.max(0, list.lastIndexOf('δ'), list.lastIndexOf('13C'), list.lastIndexOf('13 C'), list.lastIndexOf('¹³C'));
    if (!/[,;:=δ]\s{0,3}\d{1,3}\.\d{1,3}(?!\d|\s?MHz)/.test(list.slice(start))) text = text.replace(WHOLE_LABELED, '$1$2');
  }
  return text.replace(OTHERS_IN_BRACKET, (w: string, pre: string, label: string) => (NO_ATOM.test(label) || findSolvent(label) ? pre : w))
    .replace(SHIFTS_IN_BRACKET, (w: string, pre: string, shifts: string, at: number, all: string) => (inCarbonList(all, at + pre.length) ? pre + shifts.replace(/;/g, ',') : w));
}
