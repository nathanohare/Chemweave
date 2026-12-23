// The headings and atom labels of a peak list, "δC1: 171.36, C2: 60.5" or "C1 – 171, C2 – 60", read past the same way by Check
// NMR Data and the SI Project checks, so neither takes a label's number for a shift.

import { withoutListLabels } from './frequency';

/** Tells whether a place in a text is outside brackets, the places asked in order from the start of each text. */
export function outsideBrackets(): (text: string, at: number) => boolean {
  let last = '', counted = 0, depth = 0;
  return (text, at) => {
    if (text !== last || at < counted) { last = text; counted = 0; depth = 0; }
    for (; counted < at; counted++) { if (text[counted] === '(') depth++; else if (text[counted] === ')') depth--; }
    return depth === 0;
  };
}

/** A carbon's label with a dash between it and its shift, at the start, "C1 – 171.36": [1] its number, [2] the shift, whole or not. */
const DASHED_FIRST = /^\s*C-?(\d{1,2})[a-z'′″]{0,2}\s{1,3}[–—-]\s{1,3}(?=(\d{1,3}(?:\.\d{1,6})?)(?![\d.]))/;
/** A later carbon's label in the same list, "…, C2 – 60.5", "…; C2: 60". */
const LATER_LABEL = /[,;]\s{0,3}C-?\d{1,2}[a-z'′″]{0,2}\s{0,3}(?:[:=,]|[–—-]\s)/;
/** The C of the heading "δC" with a space before the first shift and a label after it, "δC 170, C2: 128.4", "δC 170, 128, C1″: 60": the
 *  number is the shift where a label's would be small, or where the next one has its C with no space ("δC 14, C2: …", not "δC 1, 2: …"). */
const SPACED_HEADING = /^C(?=\s{1,3}(?:(?:3[1-9]|[4-9]\d|[12]\d\d)\s{0,3}[,;]|\d{1,2}\s{0,3}[,;]\s{0,3}C-?\d))/;
/** The first of two or more labels each with a comma after it, "C1, 171.36, C2, 60.5": withoutListLabels takes them all. */
const COMMA_LABELED = /^\s*C-?\d{1,2}[a-z'′″]{0,2}\s{0,2},\s{0,3}\d{1,3}\.\d{1,3}\s{0,3}[,;]\s{0,3}C-?\d{1,2}[a-z'′″]{0,2}\s{0,2},\s{0,3}\d{1,3}\.\d/;

/** Whether a dash after the number of "C76 – 77.5" is a range's, the C being the heading's: a number too large for a label, or one just
 *  below the shift in a list with no other label; "C1 – 171.36" and "C14 – 17.2, C15 – 22.6" are labels. */
const isRange = (list: string, n: number, shift: number): boolean => shift <= n || (!LATER_LABEL.test(list) && (n > 30 || shift - n <= 5));

/** A peak list, from just after its δ (`afterDelta`) or with none, without the heading's H or C and without its atom labels before a
 *  shift: "C7 – 6.8" of a δC is a range, "C1 – 171.36" none. A label in brackets, or in a peak's, stays. */
export function withoutShiftLabels(data: string, afterDelta: boolean): string {
  // (the brackets counted on from the place asked before, so a long list is read in one pass)
  const outside = outsideBrackets();
  const drop = (w: string, pre: string, at: number, all: string): string => (outside(all, at) ? pre : w);
  if (afterDelta) {
    data = data.replace(SPACED_HEADING, '').replace(DASHED_FIRST, (w: string, n: string, v: string) => (isRange(data, Number(n), Number(v)) ? w : ' '));
    if (!COMMA_LABELED.test(data)) data = data.replace(HEADING_LETTER, '');
  }
  return withoutListLabels(data)
    // (an atom's label with a space before its number and none of ":" or "=" after it, "C 1 171.36")
    .replace(/(^\s*|[,;]\s*)[CH]\s{1,3}\d{1,2}[a-z'′]{0,2}\s{1,3}(?=\d{1,3}\.\d)/g, drop)
    // (an atom's label with a space before its number, or several with a slash or comma, with a ":" or "=" after it: "C 1: 171.36",
    // "C1/3: 171.36", "C2, 6 = 128.4")
    .replace(/(^\s*|[,;]\s*)(?:C(?:q|H[23]?)?|H)(?:\s{1,3}\d{1,3}|-?\d{1,3})[a-z'′″]{0,2}(?:\s{0,2}(?:[/,–—-]|and|&)\s{0,2}(?:[CH]\s?)?-?\d{1,3}[a-z'′″]{0,2}){0,4}\s{0,3}[:=]\s{0,3}(?=[−-]?\d)/g, drop)
    // (and with a dash between it and its shift, "C1 – 171.36", "C2 – 60": no range)
    .replace(/([,;]\s*)C-?\d{1,2}[a-z'′″]{0,2}\s{1,3}[–—-]\s{1,3}(?=\d{1,3}(?:\.\d|(?![\d.])))/g, drop);
}
/** The H or C of a heading glued to its first shift, "δH7.26", "δC170": never a label's, "δC1 (170.5)", "δC1: 171", "δC1–C3: 60", "δC1, C2: 128.4", "δC1 171.36". */
const HEADING_LETTER = /^\s*[HC](?=[−-]?\d)(?![−-]?\d{1,3}[a-z']*\s*\(\s*[−-]?\d+\.\d)(?![−-]\d+[a-z'′″]*(?:\s|:))(?!\d{1,2}(?:[–—-]|\s{1,3}(?:and|[–—])\s{1,3})[CH]?\d{1,2}\s{0,3}:|\d{1,3}[a-z'′″]*\s{0,3}(?:[:=]|\/\s{0,3}(?:[CH]\d|\d{1,3}[a-z'′]{0,2}\s{0,3}[:=]))|\d{1,2}[a-z'′]*\s{1,3}\d{1,3}(?:\.\d|\s{0,3}(?:[,;(]|$))|(?:[12]?\d|30)[a-z'′]{0,2}\s{0,3},\s{0,3}[CH]?\d{1,3}[a-z'′]{0,2}\s{0,3}[:=])/;
