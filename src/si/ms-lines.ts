// Where in an HRMS report's text each of its masses stands: its line and the heading over that. The Found box is not filled in from
// a report's text (ms-reports.ts); the values it gives are listed under the box, each with this, for the chemist to choose from.
import { MEAS, headingWords } from './ms-headings';

/** A line of a report, its cells set apart by a bar, and the heading over it when it is a row of a table or list. */
export interface ReportLine { row: string; head?: string }

// ("1,137.0590" with a comma for the thousands stands in a cell of its own; "2,179.0233" is two cells of a CSV row)
const NUMBER = /([\t"])(\d{1,3}(?:,\d{3})+\.\d+)|\d+\.\d+/g;
/** The longest line shown, and how much of a longer one stands before the number. */
const MOST = 120, BEFORE = 70;
/** The most values a report's lines are kept for. */
const MOST_VALUES = 20_000;

const cellsOf = (line: string): string[] => line.trim().split(/\s*\t\s*|\s{2,}|\s*;\s*|\s*,(?=\D|\d+\.\d|$)\s*/);
const shown = (line: string, at = 0): string => {
  const cut = line.length > MOST * 3 ? line.slice(Math.max(0, at - BEFORE), at + MOST) : line, text = cut.replace(/\t/g, ' | ').replace(/\s+/g, ' ').trim();
  if (text.length <= MOST && cut === line) return text;
  const from = cut === line ? Math.max(0, Math.min(at - BEFORE, text.length - MOST)) : 0;
  return `${from || (cut !== line && at > BEFORE) ? '\u2026' : ''}${text.slice(from, from + MOST).trim()}\u2026`;
};
const saysMeasured = (text: string): boolean => headingWords(text).some((w) => MEAS.has(w));

/**
 * The line of each of `values` (rounded to 6 decimals), and those that stand only where `calc` (by the numbers of the lines) says the
 * report calls them calculated. Of several lines, one that is not calculated, and then one with a word for a measured mass, is given.
 */
export function linesOf(text: string, values: readonly number[], round: (v: number) => number, comma: boolean, calc: ReadonlyMap<number, ReadonlySet<number>>): { lines: Map<number, ReportLine>; onlyCalculated: Set<number> } {
  const wanted = new Set(values.slice(0, MOST_VALUES).map(round)), best = new Map<number, { line: ReportLine; rank: number }>(), elsewhere = new Set<number>();
  let head = '', columns = 0;
  for (const [n, raw] of text.split(/\r\n?|\n/).entries()) {
    const line = comma ? raw.replace(/(\d),(\d{1,17})(?![\d,.])/g, '$1.$2') : raw, here = new Set<number>(), letters = /\p{L}/u.test(line);
    let numbers = 0;
    for (const m of line.matchAll(NUMBER)) {
      const v = round(Number((m[2] ?? m[0]).replace(/,/g, '')));
      numbers++;
      if (!wanted.has(v)) continue;
      const isCalc = !!calc.get(v)?.has(n);
      // (twice in one line: once as the calculated one, and once not)
      if (!isCalc || here.has(v)) elsewhere.add(v);
      if (here.has(v)) continue;
      here.add(v);
      const under = head && (!letters || (columns > 1 && cellsOf(line).length > 1)) ? head : '';
      const rank = (isCalc ? 0 : 2) + (saysMeasured(line.slice(0, 1000)) || (under && saysMeasured(under)) ? 1 : 0), old = best.get(v);
      if (!old || rank > old.rank) best.set(v, { line: { row: shown(raw, m.index), ...(under ? { head: under } : {}) }, rank });
    }
    if (letters && !numbers) { head = shown(raw); columns = cellsOf(raw).length; }
  }
  return { lines: new Map([...best].map(([v, { line }]) => [v, line])), onlyCalculated: new Set([...calc.keys()].filter((v) => best.has(v) && !elsewhere.has(v))) };
}
