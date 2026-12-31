// Where in an HRMS report's text each of its masses stands: its line and the heading over that. The Found box is not filled in from
// a report's text (ms-reports.ts); the values it gives are listed under the box, each with this, for the chemist to choose from.
import { CALC, MEAS, headingWords } from './ms-headings';
import { onlyUnits } from './ms-proof';

/** A line of a report, its cells set apart by a bar, and the heading over it when it is a row of a table or list. */
export interface ReportLine { row: string; head?: string }

// ("1,137.0590" with a comma for the thousands stands in a cell of its own; "2,179.0233" is two cells of a CSV row)
const NUMBER = /([\t"])(\d{1,3}(?:,\d{3})+\.\d+)|\d+\.\d+/g;
/** Lines that are no heading: a setting ("Operator: jdoe"), and a page's or a compound's number between the rows of a table. */
const NO_HEADING = /^[^:\t]{1,40}:\s*\S|^\W*(?:page|compound|sample|entry)\s(?:no\.?\s?)?[\w.-]{1,8}(?:\s?(?:of|\/)\s?\d{1,4})?\W*$/i;
/** The longest line shown, and how much of a longer one stands before the number. */
const MOST = 120, BEFORE = 70;
/** The most values a report's lines are kept for. */
const MOST_VALUES = 20_000;

const cellsOf = (line: string): string[] => line.trim().split(/\s*\t\s*|\s{2,}|\s*;\s*|\s*,\s*/);
const shown = (line: string, at = 0): string => {
  const cut = line.length > MOST * 3 ? line.slice(Math.max(0, at - BEFORE), at + MOST) : line, text = cut.replace(/\t/g, ' | ').replace(/\s+/g, ' ').trim();
  if (text.length <= MOST && cut === line) return text;
  const from = cut === line ? Math.max(0, Math.min(at - BEFORE, text.length - MOST)) : 0;
  return `${from || (cut !== line && at > BEFORE) ? '\u2026' : ''}${text.slice(from, from + MOST).trim()}\u2026`;
};
const told: ReadonlySet<string> = new Set([...CALC, ...MEAS]);
const saysMeasured = (text: string): boolean => headingWords(text).some((w) => MEAS.has(w));

/**
 * The line of each of `values` (rounded to 6 decimals), and those that stand only where `calc` (by the numbers of the lines) says the
 * report calls them calculated. Of several lines, one that is not calculated, and then one with a word for a measured mass, is given.
 */
export function linesOf(text: string, values: readonly number[], round: (v: number) => number, comma: boolean, calc: ReadonlyMap<number, ReadonlySet<number>>): { lines: Map<number, ReportLine>; onlyCalculated: Set<number> } {
  const wanted = new Set(values.slice(0, MOST_VALUES).map(round)), best = new Map<number, { line: ReportLine; rank: number }>(), elsewhere = new Set<number>();
  // the heading over the rows; the lines of words since the last row, which may have the next one; and the line before
  let head = '', columns = 0, block: string[] = [], gap = false, before = '';
  const settle = (): void => {
    const names = block.filter((line) => !NO_HEADING.test(line) && !onlyUnits(line)), low = names.at(-1);
    block = [];
    // ("Printed by …" between the rows of a table)
    if (!low || (!gap && columns > 1 && cellsOf(low).length < 2)) return;
    const top = names.at(-2), two = top !== undefined && cellsOf(top).length > 1 && cellsOf(top).length === cellsOf(low).length;
    head = two ? `${shown(top)} / ${shown(low)}` : shown(low);
    columns = cellsOf(low).length;
  };
  for (const [n, raw] of text.split(/\r\n?|\n/).entries()) {
    if (!raw.trim()) { gap = true; continue; }
    const line = comma ? raw.replace(/(\d),(\d{1,17})(?![\d,.])/g, '$1.$2') : raw, letters = /\p{L}/u.test(line);
    if (letters && !/\d\.\d{3}/.test(line)) { block.push(raw); if (block.length > 5) block.shift(); before = raw; continue; }
    if (block.length) settle();
    gap = false;
    const here = new Set<number>(), numbers = [...line.matchAll(NUMBER)].map((m) => ({ at: m.index, v: round(Number((m[2] ?? m[0]).replace(/,/g, ''))) })).filter(({ v }) => wanted.has(v));
    if (!numbers.length) { before = raw; continue; }
    const cells = cellsOf(line).length;
    // ("… 166.0863; found" on the line before)
    const lead = !letters && cells < 2 && /\p{L}/u.test(before.slice(-60)) && (/\d\.\d{3}/.test(before) || told.has(headingWords(before.slice(-60)).at(-1) ?? '')) ? before.trim().slice(-60) : '', under = head && !lead && (!letters || (columns > 1 && cells > 1)) ? head : '';
    const measured = [line.slice(0, 1000), lead, under].some(saysMeasured) ? 1 : 0;
    for (const { v, at } of numbers) {
      const isCalc = !!calc.get(v)?.has(n);
      // (twice in one line: once as the calculated one, and once not)
      if (!isCalc || here.has(v)) elsewhere.add(v);
      if (here.has(v)) continue;
      here.add(v);
      const rank = (isCalc ? 0 : 2) + measured, old = best.get(v);
      if (!old || rank > old.rank) best.set(v, { line: { row: `${lead ? `${lead.length === 60 ? '\u2026' : ''}${lead} ` : ''}${shown(raw, at)}`, ...(under ? { head: under } : {}) }, rank });
    }
    before = raw;
  }
  return { lines: new Map([...best].map(([v, { line }]) => [v, line])), onlyCalculated: new Set([...calc.keys()].filter((v) => best.has(v) && !elsewhere.has(v))) };
}
