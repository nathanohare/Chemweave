// Shifts typed with far more digits than a shift has, "128.400000000" from a program's export or "0000128.4" from a slip.
// Check NMR Data and the SI Project's checks both read them through here, rounded, and say so.

/** A number of a report with too many digits: as typed, and what it was shortened to. */
export interface LongNumber { typed: string; short: string }

/** More digits than this before the point, or after it, are too many (the limits of a shift's number in check.ts). */
const WHOLE = 6, DECIMALS = 8;

/** The text with each number of too many digits that can be a shift, one of at most three digits before its point once its leading
 *  zeros are gone, rounded to two decimals; and those numbers. Any other is left as it is, for the readers to leave out. */
export function shortenLongNumbers(text: string): { text: string; long: LongNumber[] } {
  const long: LongNumber[] = [];
  const out = text.replace(/\d+(?:[.,]\d+)?/g, (typed, at: number) => {
    const mark = typed.search(/[.,]/), whole = mark < 0 ? typed : typed.slice(0, mark), decimals = mark < 0 ? '' : typed.slice(mark + 1);
    if (whole.length <= WHOLE && decimals.length <= DECIMALS) return typed;
    // (part of a longer number, "1.2.128400000", or of a name)
    const before = text[at - 1] ?? '', next = text[at + typed.length] ?? '';
    if (/[A-Za-z_.]/.test(before) && !/δ\s?[HC]$/.test(text.slice(Math.max(0, at - 3), at)) && !(before === '.' && !/\d/.test(text[at - 2] ?? ''))) return typed;
    if (next === '.' && /\d/.test(text[at + typed.length + 1] ?? '')) return typed;
    const plain = whole.replace(/^0+(?=\d)/, '');
    if (plain.length > 3) return typed;
    // (a comma may part two shifts, "0000128,45", where few digits follow it: only the zeros go)
    const short = !decimals ? plain : text[at + mark] === ',' && decimals.length <= DECIMALS ? `${plain},${decimals}`
      : String(Number(Number(`${plain}.${decimals}`).toFixed(2))).replace('.', text[at + mark]);
    long.push({ typed, short });
    return short;
  });
  return { text: out, long };
}

const shown = (typed: string): string => (typed.length > 24 ? `${typed.slice(0, 20)}… (${typed.length} characters)` : typed);
const listed = (of: string[]): string => (of.length > 5 ? `${of.slice(0, 5).join(', ')} and ${of.length - 5} more` : of.length > 1 ? `${of.slice(0, -1).join(', ')} and ${of[of.length - 1]}` : of[0]);

/** What to say of the numbers with too many digits: the shortened ones that were read as one of these shifts, and those left out; null when there are none. */
export function longNumberNote(long: readonly LongNumber[], shifts: readonly number[], leftOut: readonly string[]): string | null {
  const values = new Set(shifts.map(Math.abs));
  const read = [...new Map(long.filter((n) => values.has(Number(n.short.replace(',', '.')))).map((n) => [n.typed, n.short]))];
  const out: string[] = [];
  if (read.length) out.push(`${listed(read.map(([typed, short]) => `${shown(typed)} was read as ${short}`))}: typed with more digits than a shift has.`);
  if (leftOut.length) out.push(`${listed([...new Set(leftOut)].map(shown))} ${new Set(leftOut).size > 1 ? 'were' : 'was'} left out: too many digits for a shift.`);
  return out.length ? out.join(' ') : null;
}
