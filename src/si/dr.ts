// A diastereomer ratio as papers print it: two parts ("90:10") or more ("90:5:5"). The one pattern
// every reader of a dr uses (Manuscript Check in ms-parse.ts and ms-check.ts, Import SI in
// si-import.ts), so that all of them stop at the same place when another number and colon stand
// beside it ("Compound 3: 10:1 dr", "dr = 10:1: 2.3 g").

import { oneSpace } from '../text/space-runs';

/** What makes the number before it an amount, a time or a percentage, not a part of a ratio. */
const UNIT = String.raw`\s*(?:[%°×]|(?:h|hr|hrs|hours?|min|s|d|days?|[mkµμ]?g|[mµμ]?mol|[mµμ]?L|m?M|equiv|eq|ppm|M?Hz|K|psi|atm|bar)\b)`;
/** Where the last part may end: not in the middle of a number, and not before a unit or a letter ("3a", "1H", "2-methyl"); a dr right after it is its own label. */
const END = String.raw`(?!\.?\d|(?!d\.?r)[A-Za-zα-ωµ]|-[A-Za-z(]|${UNIT})`;

/** A footnote's letter, or letters, right after a number in a cell ("90:5:5a", "90:5:5b,c"). */
export const CELL_NOTE = String.raw`(?!d\.?r)[a-z](?:,[a-z])*(?![\w-])`;

/** Three parts or more, every colon spaced the same way, or the first set apart ("90 : 5:5"; not the last, "dr 10:1 : 5 examples"), or, in a cell, which holds the ratio alone, any way; `num` is the pattern of one part. */
const partsOf = (num: string, cell: boolean): string => {
  // (in a cell, not before another part, "90:5:5 : 23"; what has a unit or a word after it, ": 23 mg", ": 1H NMR", is no part)
  const last = `(?:(?!${UNIT})(?=${CELL_NOTE})|${END})`;
  const end = cell ? `(?:(?=${CELL_NOTE})|${END})(?!\\s*:\\s*\\d+(?:\\.\\d+)?${last})` : END;
  const more = (colon: string): string => String.raw`${num}(?:${colon}${num}){2,6}${end}`;
  return `(?:${more(':')}|${more(String.raw`\s+:\s+`)}|${more(String.raw`:\s+`)}|${num}\\s+:\\s+${num}(?::${num}){1,5}${end}|${more(cell ? String.raw`\s*:\s*` : String.raw`\s+:`)})`;
};

/** The pattern of a dr: all its parts, else its two. `cell`: in a table's cell or a value of its own, where a letter after it is a footnote's, not a unit. */
export const drPattern = (num: string, cell = false): string => String.raw`(?:${partsOf(num, cell)}|${num}\s*:\s*${num})`;

/** A ratio that is the label's own, after it ("dr" in "at 12:30:45 dr 5:1"), not one with a label of its own ("10:1 dr 5:1 rr"); read in text with single spaces. */
const OWN_AFTER = /^\s?[=:]?\s?[<>≥≤]?\s?\d+(?:\.\d+)?(?:\s?:\s?\d+(?:\.\d+)?)+(?!\.?\d|\s?:\s?\d|\s?(?:[der]\.?r\b|r\.?s\b|[EZ]\s?\/))/i;
/** Words a compound's or an entry's number follows: that number is a label, though a colon comes after it. */
const LABELLED = /\b(?:compounds?|cmpds?|entry|entries|example|run|no\.?)\s*$/i;
const PRODUCT = /\b(?:products?|isomers?|for)\s*$/i;

/**
 * Whether a ratio written before its "dr" label is that dr as a whole: not with a compound's number
 * taken as its first part ("entry 4:5:1 dr"), and not a ratio or a time standing before a dr that
 * has its ratio after it ("at 12:30:45 dr 5:1"). `value`: the ratio; `end`: where the label ends.
 */
export function drBeforeLabel(text: string, at: number, end: number, value: string): boolean {
  const before = text.slice(Math.max(0, at - 24), at);
  const parts = value.split(':');
  const inside = /[\d.]$|\d\s*:\s*$/.test(before);
  if ((parts.length > 2 || inside) && OWN_AFTER.test(oneSpace(text.slice(end, end + 80)))) return false;
  if (parts.length === 2) return true;
  if (/[\d.]$/.test(before)) return false;
  // (no label has a sign: "compound >20:1:1 dr")
  if (/^[<>≥≤]/.test(value)) return true;
  const [a, b] = parts.map((p) => parseFloat(p));
  // (a first number set apart from the rest, "product 12 : 10:1 dr", is a label unless the parts add up to 100, "90 : 5:5 dr")
  if (/^[\d.]+\s+:\s+[\d.]+:[\d.]/.test(value) && Math.abs(parts.reduce((t, p) => t + parseFloat(p), 0) - 100) > 1) return false;
  // (a first number smaller than the next is a label where the text says or spaces it so: "product 12:90:10 dr", "3: 10: 1 dr", "12 : 95 : 5 dr")
  return !(LABELLED.test(before) || (a < b && (PRODUCT.test(before) || /^[\d.]+\s*:\s/.test(value))));
}
