// Shifts typed with far more digits than a shift has, "128.400000000" from a program's export or "0000128.4" from a slip.
// Check NMR Data and the SI Project's checks both read them through here, rounded, and say so.

import { trimEndChars } from '../../text/space-runs';

/** A number of a peak list with too many digits: as typed, and what it was shortened to. */
export interface LongNumber { typed: string; short: string }

/** More digits than this before the point, or after it, are too many (the limits of a shift's number in check.ts). */
const WHOLE = 6, DECIMALS = 8;
/** Whether a number has too many digits to be read as it is. */
export const tooManyDigits = (n: string): boolean => { const s = n.replace(/^[-−]/, ''), point = s.indexOf('.'); return (point < 0 ? s.length : point) > WHOLE || (point >= 0 && s.length - point - 1 > DECIMALS); };

/** What may stand before a shift with no decimals: the list's start (with the H or C of a heading's δH or δC), a separator, a bracket, δ or a range's dash. A word before one, "batch 0000128", makes it none. */
const STARTS_ITEM = /(?:^(?:\s{0,3}[HC])?|[,;:(\n]|δ\s?[HC]?|\d\s{0,3}[-‒–—−])\s{0,3}[-−–]?$/;
/** The number with too many digits at `at` of a list, read whole, when it stands where a shift would; else ''. `to`: where its digits, or its range's, end. */
export function leftOutAt(list: string, at: number, to: number): string {
  let from = at;
  while (from > 0 && /[\d.]/.test(list[from - 1])) from--;
  return STARTS_ITEM.test(list.slice(Math.max(0, from - 12), from)) ? trimEndChars(list.slice(from, to), '.-‒–—− ') : '';
}
/** What stands before or after a number that is a coupling's or a frequency's: "J = 8.000000000", "8.000000000 Hz", "101.000000000 MHz". */
const NAMED = /=\s{0,3}[-−–]?$/, UNIT = /^\s{0,3}-?\s{0,3}[kMG]?Hz(?![A-Za-z])/i;

/** The equals sign of a list's heading, no coupling's: "δ = 128.400000000", "δC (ppm) = ", also with the δ cut off, " = ". */
const HEADING_EQUALS = /δ\s{0,3}[HC]?\s{0,3}(?:\(?ppm\)?\s{0,3})?=\s{0,3}[-−–]?$/, CUT_EQUALS = /^\s{0,3}[HC]?\s{0,3}(?:\(?ppm\)?\s{0,3})?=\s{0,3}[-−–]?$/;

/** The digits of a number rounded to two decimals, half up, by its written digits, with one decimal at least: "128.400000000" as "128.4", "5.000000000" as "5.0". */
function rounded(whole: string, decimals: string): string {
  const cents = Number(whole + decimals.slice(0, 2).padEnd(2, '0')) + (decimals.charCodeAt(2) >= 53 ? 1 : 0);
  return (cents / 100).toFixed(2).replace(/0$/, '');
}

/** A peak list (its decimal commas already points) with each shift of too many digits, once its leading zeros are gone of at most five
 *  before its point, rounded to two decimals; `long` gets those numbers. Any other is left as it is, for the readers to leave out. */
export function shortenLongNumbers(list: string, long: LongNumber[]): string {
  // Exceeding either limit (six whole digits or eight fractional digits) requires a run of at least seven.
  if (!/\d{7}/.test(list)) return list;
  return list.replace(/\d+(?:\.\d+)?/g, (typed, at: number) => {
    if (!tooManyDigits(typed)) return typed;
    const before = list.slice(Math.max(0, at - 12), at), end = at + typed.length;
    // (part of a longer number, "1.2.128400000", or of a name)
    if (/[A-Za-z_]$/.test(before) && !/δ\s?[HC]$/.test(before) && !(at < 5 && /^\s{0,3}[HC]$/.test(before)) || /\d\.$/.test(before) || (list[end] === '.' && /\d/.test(list[end + 1] ?? ''))) return typed;
    const heading = HEADING_EQUALS.test(before) || (at <= 12 && CUT_EQUALS.test(before));
    if ((NAMED.test(before) && !heading) || UNIT.test(list.slice(end, end + 12))) return typed;
    const point = typed.indexOf('.'), whole = (point < 0 ? typed : typed.slice(0, point)).replace(/^0+(?=\d)/, '');
    if (whole.length > 5) return typed;
    // (a registry or batch number is no shift: "0000128-37-0", "batch 0000128")
    if (point < 0 && ((!heading && !STARTS_ITEM.test(before)) || /^-\d/.test(list.slice(end, end + 2)))) return typed;
    const short = point < 0 ? whole : rounded(whole, typed.slice(point + 1));
    const minus = /(?:^|[^\d\s])\s{0,3}([-−–])$/.exec(before)?.[1] ? '−' : '';
    long.push({ typed: minus + typed, short: minus + short });
    return short;
  });
}

const shown = (typed: string): string => (typed.length > 24 ? `${typed.slice(0, 20)}… (${typed.length} characters)` : typed);
const listed = (of: string[]): string => (of.length > 5 ? `${of.slice(0, 5).join(', ')} and ${of.length - 5} more` : of.length > 1 ? `${of.slice(0, -1).join(', ')} and ${of[of.length - 1]}` : of[0]);

/** What a reader leaves out of a list for another reason than its digits: numbers no shift of the nucleus can be, and groups whose numbers it could not tell for shifts. */
export interface LeftOut { range: string[]; groups: string[]; /** Numbers alone in square brackets after a carbon's shift, "[9.8]". */ squares?: string[]; /** Whether the list is of carbon, for the note's example. */ carbon?: boolean }
/** Whether a number out of a nucleus's range stands where a shift would, between a list's commas and in no bracket: "…, 401.0, …", "25 (s, 1H)", not "[M+H]+ 421.2",
 *  "ν = 2950 (m)" or "FTIR (770.5, 698.2)". A whole number only with a count of its nucleus, or between two commas. */
export function standsAsShift(list: string, at: number, end: number): boolean {
  const before = list.slice(Math.max(0, at - 200), at), after = list.slice(end, end + 80);
  if (!/(?:^(?:\s{0,3}(?:[HC](?=[\s:=]))?\s{0,3}(?:\(?ppm\)?)?\s{0,3}[:=]?)|[,;δ\n]|δ\s?[HC]\s{0,3}[:=]?|δ\s{0,3}[:=]|(?:[\d)]|ppm)\s{1,3}and)\s{0,3}$/.test(before) || before.lastIndexOf('(') > before.lastIndexOf(')')) return false;
  if (/\.\d/.test(list.slice(at, end))) return /^(?:C(?:q|H[23₂₃]?)?(?![A-Za-z\d]))?\s{0,3}(?:ppm\s{0,3})?(?:(?:br\s)?[sdtqm]\s{0,3}(?=$|[,;(\n.]))?(?:$|[,;(\n]|\.(?!\d)|and\s|[‒–—−-]\s{0,3}[−-]?\d)/.test(after);
  // (with its group in a bracket, "401 (C=O)", or at one end of the list, "401, 170.0", "14.1, 401.")
  if (end - at === 3 && (/^\s{0,3}\(\s?(?:C=[ONSC]|CO|C[qH]?|CH[23₂₃]|C-?\d{1,2})\s?\)/.test(after) || (!/[\d)]/.test(before.replace(/^\s{0,3}[HC]\s/, '')) && /^\s{0,3}(?:ppm\s{0,3})?,\s{0,3}\d{1,3}\.\d/.test(after)) || (/\d\s{0,3}(?:\([^()]{0,40}\)\s{0,3})?,\s{0,3}$/.test(before) && /^\s{0,3}(?:ppm\s{0,3})?(?:$|\.\s{0,3}$)/.test(after)))) return true;
  return /^\s{0,3}\((?:[^()]{0,40}[\s,;])?\d{1,2}\s?[HC](?![A-Za-z\d])/.test(after) || (/,\s{0,3}$/.test(before) && /^\s{0,3}(?:ppm\s{0,3})?,\s{0,3}\d{1,3}(?:\.\d|\s{0,3}(?:[,;.(]|$))/.test(after));
}
/** What to say of the numbers with too many digits: the shortened ones that were read as one of these shifts, and those left out, `other` too; null when there are none. */
export function longNumberNote(long: readonly LongNumber[], shifts: readonly number[], leftOut: readonly string[], other: LeftOut = { range: [], groups: [] }): string | null {
  if (!long.length && !leftOut.length && !other.range.length && !other.groups.length && !other.squares?.length) return null;
  const values = new Set(shifts.map(Math.abs));
  const read = [...new Map(long.filter((n) => values.has(Math.abs(Number(n.short.replace('−', '-'))))).map((n) => [n.typed, n.short]))];
  const out: string[] = [], gone = [...new Set(leftOut)].filter(Boolean).map((n) => shown(n.replace(/^-/, '−')));
  if (read.length) out.push(`${listed(read.map(([typed, short]) => `${shown(typed)} was read as ${short}`))}: typed with more digits than a shift has.`);
  if (gone.length) out.push(`${listed(gone)} ${gone.length > 1 ? 'were' : 'was'} left out: too many digits for a shift.`);
  const { range, groups } = other;
  if (range.length) out.push(`${listed([...new Set(range)].map((n) => n.replace(/^-/, '−')))} ${new Set(range).size > 1 ? 'were' : 'was'} left out: outside the range of this nucleus’s shifts.`);
  if (groups.length) out.push(`${listed([...new Set(groups)])} ${new Set(groups).size > 1 ? 'were' : 'was'} not read, or not in full: type each shift before its bracket, as in “${other.carbon ? '28.3 (tBu)' : '8.10 (NH)'}”.`);
  const squares = [...new Set(other.squares)];
  if (squares.length) out.push(`${listed(squares)} ${squares.length > 1 ? 'were' : 'was'} not read: numbers in square brackets after a carbon’s shift are taken for its protons’. Type a carbon’s shift without brackets.`);
  return out.length ? out.join(' ') : null;
}
