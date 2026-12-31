// Which m/z values of a report's text or table surely were measured. ms-reports.ts reads the values, and goes on to a guess where a layout
// is new to it; whatever way it found one, a value equal to the calculated m/z is filled in only when it is among those told here. This reads
// a few plain shapes and no others, so a file it does not follow leaves the Found box to the chemist: a blank takes a moment to fill, and a
// calculated mass given as found is a false result.
//
//  - a table whose header has a cell for each of a row's, with a name known for every column that holds masses: under a word for a measured
//    mass; or under "m/z" beside the calculated mass of the same ion, an intensity or an error;
//  - a list of masses and intensities with no header, under no title that says or may say it is calculated;
//  - a number with a word for a measured mass right by it, or right over it.
//
// A table ends at the next line that is no row of it: no other gets its columns.
import { CALC, MEAS, NO_VALUE, OTHER, allKnown, columnKind, headingWords, knownWord, listWord, provenLabel, titleKind, type HeadingKind } from './ms-headings';
import { guarded } from '../regex-behind';
import { cellNumber, massNames, r6, splitCells } from './ms-reports';

/** A mass as a report writes one. */
const MASS = guarded(/\d{2,4}\.\d{3,17}(?!\d|\.\d)/g, (m, s) => m.index === 0 || !/[\w.]/.test(s[m.index - 1]));
const ONE_MASS = /(?:^|[^\w.])(\d{2,4}\.\d{3,17})(?!\d|\.\d)/;

const isMass = (v: number): boolean => v >= 40 && v <= 6000;
const massOf = (cell: string): number | null => { const m = /^\s*"?(\d{2,4}\.\d{3,17})"?\s*$/.exec(cell); return m && isMass(Number(m[1])) ? Number(m[1]) : null; };
/** Of one ion: as near as a calculated and a measured mass are, or the same. */
const near = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-4 * a;
const hasLetters = (line: string): boolean => /\p{L}/u.test(line) && /\p{L}/u.test(line.replace(/\d[eE][+-]?\d/g, ''));
/** What a title of masses that were not measured, or may not have been, has in it. */
const NOT_OF_SAMPLE = /calc|theo|simul|\bsim\b|predic|\bpred\b|expect|comput(?:ed|ation)|generat|silico|\bideal|distribut|model|librar|referen|\bref\b|standard|isotop|pattern|envelope|target|\btgt\b|requir|formula|database|literature|\blit\b|lock\W?mass(?!\W*(?:on|corrected)\b)|berech|calib(?!\w*\W*(?:passed|ok|on|internal)\b)/i;
/** A setting or a sample's data, "Method: ESI_standard": only these words in it say something of the masses. */
const SETTING = /^[^:]{1,40}:\s*\S/, IN_SETTING = /calc|theo|simul|predic|expect|isotop|pattern|formula/i;
/** A title (not a longer remark) that surely says the masses under it are calculated. */
const TITLE_CALC = /^(?!.*(?:found|meas|observ|exper|detect|using|toleranc|formula))\W*(?:calculated|theoretical|simulated|predicted)\b[^:]{0,60}$/i;
/** A line that is only an ion's formula, "C9H12NO2+". */
const ONLY_FORMULA = /^\W*C\d{0,3}H\d{1,3}[A-Za-z\d]{0,30}\W*$/;
/** A row of units, "(Da),(Da),%". */
const UNITS = new Set(['da', 'amu', 'u', 'th', 'ppm', 'mda', 'cps', 'counts', 'min', 's']);
export const onlyUnits = (line: string): boolean => { const w = line.length < 200 ? headingWords(line) : []; return w.length > 0 && w.every((x) => UNITS.has(x)); };
/** A line between the rows of one table: a page's or a compound's number. */
const BETWEEN = /^\W*(?:page|compound|sample|entry)\s(?:no\.?\s?)?[\w.-]{1,8}(?:\s?(?:of|\/)\s?\d{1,4})?\W*$/i;
const INTENSITY = /^\W*(?:I|RA|%)\W*$|intens|abund|\bint\b|counts|height|area/i, ERROR = /^(?!.*toleran).*(?:err|diff|\bdev|delta|ppm|\bmda\b)/i;

/** The ways a line's cells are set apart, but for single spaces. */
const SPLITS: ((line: string) => string[])[] = ['\t', ';', ','].map((d) => (line: string) => splitCells(line, d).map((c) => c.trim())).concat([(line) => line.trim().split(/\s{2,}/)]);

interface Column { /** A formula's, ion's or compound's name, whose mass may stand after it. */ names: boolean; kind: HeadingKind | null; /** What the column holds is known. */ known: boolean; intensity: boolean; error: boolean }
function columnOf(name: string): Column {
  const words = headingWords(name), said = columnKind(name);
  // (the mass of the neutral molecule is no m/z; a precursor's is as often the one that was set)
  if (words.includes('neutral')) return { names: false, kind: null, known: true, intensity: false, error: false };
  const kind = said === 'plain' && words.includes('precursor') ? 'soft' : said, of = kind === null && !words.some((w) => w === 'mz' || w === 'mass' || !knownWord(w)) && words.some((w) => OTHER.has(w));
  return { names: kind === null && /formula|composition|species|\bion\b/i.test(name) || /^\s*\d{1,3}[A-Z][a-z]?\s*$/.test(name), kind, known: kind !== null || of, intensity: kind === null && INTENSITY.test(name) && !ERROR.test(name), error: kind === null && ERROR.test(name) };
}

/** The masses of a row that were surely measured, by what its columns are. */
function ofRow(masses: { v: number; of: Column }[], intensity: boolean, error: boolean): number[] {
  if (masses.some(({ of }) => !of.known)) return [];
  return masses.filter((x) => {
    const beside = masses.filter((y) => y !== x && near(x.v, y.v)), { kind } = x.of;
    // (two that are both called measured, and differ: either may be the calculated one)
    if (kind === 'meas') return !beside.some((y) => y.of.kind === 'meas' && y.v !== x.v);
    if (kind !== 'plain' && kind !== 'soft' && kind !== 'accurate') return false;
    if (beside.length) return beside.every((y) => y.of.kind === 'calc');
    return kind !== 'soft' && (intensity || (kind === 'plain' && error));
  }).map(({ v }) => v);
}

/** The columns of a header and the rows under it, by the cells they have as many of. */
interface Table { split: (line: string) => string[]; columns: Column[] }
function columnsFor(heads: string[], row: string): Table | null {
  const low = heads[heads.length - 1], top = heads[heads.length - 2];
  for (const split of SPLITS) {
    const names = split(low), n = split(row).length;
    if (n < 2 || names.length !== n) continue;
    let columns = names.map(columnOf);
    const over = top === undefined ? [] : split(top);
    // ("Calculated" and "Found" over "m/z" twice)
    if (columns.filter((c) => c.kind === 'plain').length > 1 && over.length === n) {
      let group = '';
      columns = names.map((name, c) => { if (over[c]) group = over[c]; return columns[c].kind === 'plain' ? columnOf(`${group} ${name}`) : columns[c]; });
    }
    return { split, columns };
  }
  return null;
}

/** The masses surely measured in a row under a header of single spaces: every word of that is known, and it names as many masses as the row has. */
function inOrder(head: string, row: string, suspect: boolean, calc: (v: number) => void): number[] {
  const words = headingWords(head), all = [...row.matchAll(MASS)].map((m) => Number(m[0]));
  if (!words.length || !allKnown(head)) return [];
  const names = massNames(head);
  // ("Mass Intensity": the first number, also where the intensity has as many decimals)
  const numbers = names.length === 1 && names[0][0] <= 1 && all.length && row.trimStart().startsWith(ONE_MASS.exec(row)?.[1] ?? ' ') ? all.slice(0, 1) : all;
  if (names.length !== numbers.length || !numbers.every(isMass)) return [];
  const masses = names.map(([a, b, k], i) => {
    const kind = (k === 'exp' ? 'soft' : k) as HeadingKind;
    // ("Ion Formula m/z": of the formula, or beside it)
    return { v: numbers[i], of: { names: false, kind: kind === 'plain' && /(?:formula|compound|name|entry|species)\s*$/i.test(head.slice(0, a)) ? 'exact' as const : kind, known: b > a, intensity: false, error: false } };
  });
  const more = row.replace(MASS, ' ').split(/\s+/).some((c) => (cellNumber(c, false) ?? 0) > 0);
  for (const { v, of } of masses) if (of.kind === 'calc') calc(v);
  return ofRow(masses, more && !suspect && INTENSITY.test(head), !suspect && ERROR.test(head));
}

/** What a word right after a number, with nothing after it that it could belong to, says it is. */
const CALC_AFTER = /^\s?\(?\s?(?:calc(?:ulated|['\u2019]?d)?|sim(?:ulated)?|ref(?:erence)?|lit(?:erature)?|target|theo(?:r(?:y|etical)?)?|expected|predicted|computed|required|exact(?: mass)?)\b\.?\s*(?:[),;]|$)/i;
/** The word of the number before: "166.0870 found, 166.0863". */
const OF_LAST = /^\s?(?:\(\s?)?[a-z]{1,15}\.?(?:\s?\))?(?=\s*[,;])/i;
const FOUND_AT_END = /^\s?(?:found|measured|observed)\s*$/i;
/** "found C9H12NO2, 166.0863": the mass is as well the formula's. */
const FORMULA = /\bC\d{1,3}H\d{1,3}[A-Za-z\d]{0,30}/;

/** Words for a calculated mass that are not used for anything else in a report's sentences. */
const SAYS_CALC = new Set(['calc', 'calcd', 'calculated', 'theor', 'theo', 'theory', 'theoretical', 'predicted', 'computed', 'required', 'requires', 'simulated', 'expected']);
/** The masses of a line of running text with a word for a measured one right by them; those with one for a calculated go to `calc`. `open`: the line after may have what the words at this one's end belong to; `begun`: the line before ends in "calcd for". */
function inText(line: string, open: boolean, begun: boolean, calc: (v: number) => void): number[] {
  if (line.length > 20_000) return [];
  const numbers = [...line.matchAll(MASS)].map((m) => ({ v: Number(m[0]), at: m.index, end: m.index + m[0].length })).filter(({ v }) => isMass(v));
  return numbers.filter(({ v, at, end }, k) => {
    const from = k ? numbers[k - 1].end : 0, lead = line.slice(Math.max(from, at - 200), at), before = k && from >= at - 200 ? lead.replace(OF_LAST, '') : lead, after = line.slice(end, end + 40);
    const others = numbers.filter((x, j) => j !== k && near(x.v, v));
    // ("calcd, found: 166.0863, 166.0871": the words name the numbers after them in turn)
    const heads = headingWords(before), told = heads.filter((w) => MEAS.has(w) || SAYS_CALC.has(w));
    if (CALC_AFTER.test(after) || (told.length ? told.every((w) => SAYS_CALC.has(w)) : begun && !k && !/^\s?\(\s?(?:found|meas|obs|exp)/i.test(after))) { calc(v); return false; }
    if (heads.some((w) => MEAS.has(w)) && (heads.some((w) => CALC.has(w)) || /\b(?:exact|monoisotopic)\s(?:mass|m\/z)\s?[,;|(&/]/i.test(before))) return false;
    const last = Math.max(...[...before.matchAll(/found|meas|obs|exp|det|act/gi)].map((m) => m.index), -1);
    if (last >= 0 && FORMULA.test(before.slice(last))) return false;
    const says = provenLabel(before, (open || (begun && !k)) && FOUND_AT_END.test(after) ? '' : after);
    return says === 'meas' || (says === 'soft' && others.some((x) => headingWords(line.slice(Math.max(0, x.at - 60), x.at)).some((w) => CALC.has(w))) && !headingWords(line).some((w) => MEAS.has(w)));
  }).map(({ v }) => v);
}

/** The values (rounded as ReportData.measured) of a report's text that were surely measured, and those it calls calculated with the numbers of the lines that do. `comma`: its numbers have decimal commas. */
export function surelyMeasured(text: string, comma = false): { sure: Set<number>; calc: Map<number, Set<number>> } {
  const lines = (comma ? text.replace(/(\d),(\d{3,17})(?![\d,.])/g, '$1.$2') : text.replace(/([\t"])(\d),(\d{3}\.\d)/g, '$1$2$3')).split(/\r\n?|\n/), out = new Set<number>(), calc = new Map<number, Set<number>>();
  let n = 0;
  const isCalc = (v: number): void => { const at = calc.get(r6(v)); if (at) at.add(n); else calc.set(r6(v), new Set([n])); };
  const add = (of: number[]): void => { for (const v of of) out.add(r6(v)); };
  /** The lines of words since the last row of numbers, not yet known to be titles or a header. */
  let words: string[] = [], gap = false, suspect = false, calculated = false;
  let table: Table | null = null, spaced: string | null = null, single = false;
  /** The titles over a table or list: a word for calculated in any of them counts, and one for measured only with none. */
  const titles = (of: string[]): void => {
    // ("Peak list", after a calculated spectrum)
    if (of.length) calculated = false;
    if (of.some((line) => (SETTING.test(line) ? IN_SETTING : NOT_OF_SAMPLE).test(line) || ONLY_FORMULA.test(line))) { suspect = true; if (of.some((line) => titleKind(line.trim()) === 'calc' || TITLE_CALC.test(line))) calculated = true; }
    else if (of.some((line) => !SETTING.test(line) && titleKind(line.trim()) === 'meas')) suspect = calculated = false;
  };
  const end = (): void => { table = null; spaced = null; single = false; };
  const masses = (line: string): boolean => ONE_MASS.test(line.length > 20_000 ? line.slice(0, 20_000) : line);
  /** The mass a row of a list begins with, under a title that says it is calculated. */
  const first = (line: string): void => { const v = calculated && line.length < 1000 ? ONE_MASS.exec(line)?.[1] : undefined; if (v && isMass(Number(v))) isCalc(Number(v)); };
  const isName = (cell: string): boolean => /[a-z]/i.test(cell) && columnKind(cell) !== null;
  const textBy = (n: number, by: 1 | -1): string => { for (let k = 1; k < 5; k++) if (lines[n + by * k]?.trim()) return lines[n + by * k]; return ''; };
  for (; n < lines.length; n++) { // bounded: by the lines
    const line = lines[n];
    if (!/[^\s,;]/.test(line)) { if (!words.length) end(); gap = true; continue; }
    if (!masses(line)) {
      // (a row of numbers with no mass)
      if (!hasLetters(line) || line.length > 1000) { if (words.length) { titles(words); words = []; end(); } continue; }
      if (!words.length && (table || spaced) && !gap && BETWEEN.test(line)) continue;
      if (words.length && onlyUnits(line)) continue;
      const under: Table | null = gap || line.length > 1000 ? null : words.length ? columnsFor(words, line) : table;
      if (under) {
        const { split, columns } = under, cells = split(line);
        if (cells.length === columns.length && columns.some((c) => c.kind !== null) && cells.every((c, k) => columns[k].kind === null || NO_VALUE.test(c))) continue;
      }
      end();
      words.push(line);
      if (words.length > 20) titles([words.shift()!]);
      gap = false;
      continue;
    }
    const letters = hasLetters(line);
    if (words.length) {
      // the header, if the last of the lines of words is one, and the titles over it
      const head = words[words.length - 1], found = columnsFor(words, line), named = !!found?.columns.some((c) => c.kind !== null);
      const alone = SPLITS.every((split) => split(head).filter(Boolean).length < 2), kind = alone ? columnKind(head.replace(/\s*:\s*$/, '')) : null;
      const names = !found && !kind && massNames(head).length > 0, order = names && allKnown(head);
      titles(named || order || kind ? words.slice(0, -1) : words);
      if (kind && kind !== 'meas' && kind !== 'plain' && kind !== 'accurate') { suspect = true; if (kind === 'calc' && line.match(MASS)?.length === 1) calculated = true; }
      // (running text: "calcd for C9H12NO2:", with its value on the next line)
      if (letters && !table || kind === 'meas') calculated = false;
      words = [];
      // (names of single spaces, or of another number than the row has, that are not known: what is under them can be anything)
      const cells = line.trim().split(/\s+/).length;
      const other = !gap && ((found && !named) || (!found && !kind && !order && cells > 1 && !headingWords(head).every(listWord) && ((names && !/report|analysis|results?\b|\blist|spectr|\bdata\b/i.test(head)) || head.trim().split(/\s+/).length === cells || !alone)));
      table = named ? found : null; spaced = order ? head : null; single = kind === 'meas';
      gap = false;
      if (other && !letters) { first(line); while (n + 1 < lines.length && lines[n + 1].trim() && !hasLetters(lines[n + 1])) first(lines[++n]); continue; }
    } else if (gap) { end(); gap = false; }
    // (a list or a plain column under a title that says it is calculated, however far its values are from ours)
    if (!letters && !(table as Table | null)?.columns.some((c) => c.kind === 'meas')) first(line);
    if (table) {
      const { split, columns } = table, cells = split(line);
      if (cells.length === columns.length && !cells.some(isName)) {
        // ("Target" over names of compounds: the masses beside them may be the targets')
        const named = cells.some((c, k) => columns[k].kind === 'calc' && massOf(c) === null) || columns.some((c, k) => c.kind === 'plain' && columns[k - 1]?.names) || columns.some((c) => c.names && !c.known);
        for (const [k, c] of cells.entries()) { const v = columns[k].kind === 'calc' ? massOf(c) : null; if (v !== null) isCalc(v); }
        const number = (is: (c: Column) => boolean): boolean => cells.some((c, k) => is(columns[k]) && cellNumber(c, false) !== null);
        add(ofRow(cells.flatMap((c, k) => { const v = massOf(c); return v === null || columns[k].intensity || columns[k].error ? [] : [{ v, of: columns[k] }]; }), !suspect && !named && cells.some((c, k) => columns[k].intensity && (cellNumber(c, false) ?? 0) > 0), !suspect && number((c) => c.error)));
        continue;
      }
      // (as the text of a PDF has it, with wide gaps in its header only)
      end();
    }
    if (spaced !== null && !(letters && line.trim().split(/\s+/).some(isName))) { add(inOrder(spaced, line, suspect, isCalc)); continue; }
    if (letters) {
      end();
      const next = textBy(n, 1), last = textBy(n, -1);
      // ("Calculated spectrum of 166.0863")
      if (/spectr|\blist|peaks/i.test(line)) titles([line]);
      add(inText(line, masses(next), !masses(last) && SAYS_CALC.has(headingWords(last.slice(-200)).slice(-4).filter((w) => MEAS.has(w) || SAYS_CALC.has(w)).at(-1) ?? ''), isCalc));
      continue;
    }
    const numbers = [...line.matchAll(MASS)];
    if (single) { if (numbers.length === 1 && !/\d/.test(line.replace(MASS, ''))) add([Number(numbers[0][0])]); else single = false; continue; }
    // a list with no header: the masses first, and beside them intensities (not errors in ppm)
    const split = [...SPLITS, (l: string) => l.trim().split(/\s+/)].find((of) => of(line).length > 1), rows: string[][] = [];
    if (!split) continue;
    const width = split(line).length;
    for (; n < lines.length && lines[n].trim() && !hasLetters(lines[n]); n++) { // bounded: the lines of the text
      const row = split(lines[n]); if (row.length !== width) break;
      first(lines[n]);
      rows.push(row);
    }
    n--;
    const second = rows.map((r) => cellNumber(r[1], false) ?? -1), most = second.reduce((a, b) => Math.max(a, b), 0);
    if (!suspect && second.every((v) => v >= 0) && (most >= 50 || (most === 1 && rows.length > 2))) for (const [k, r] of rows.entries()) { const v = massOf(r[0]); if (v !== null && second[k] > 0 && !r.slice(1).some((c) => near(v, massOf(c) ?? 0))) out.add(r6(v)); }
  }
  return { sure: out, calc };
}
