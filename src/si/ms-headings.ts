// What a column's heading or a label in an HRMS report says of the masses it names: calculated, measured, or not enough. Only headings
// made wholly of words known here are answered, in whatever order they stand ("Calculated exact m/z", "m/z (found)", "Actual ion mass");
// any other word leaves the question open, as it may say the opposite of what is guessed.

/** 'soft': "Exp. m/z" (experimental or expected); 'accurate': "Accurate mass", measured but where another says so of itself; 'exact': see expColumns. */
export type HeadingKind = 'calc' | 'meas' | 'soft' | 'accurate' | 'exact' | 'plain';

const words = (s: string): Set<string> => new Set(s.split(' '));
const CALC = words('calc calcd calculated theor theo theory theoretical expected pred predicted computed required requires target tgt simulated sim reference ref');
const MEAS = words('found meas measured obs obsd observed experimental exptl detected act actual');
const EXP = words('exp expt');
/** Words that say nothing of which mass it is: of the ion, its unit, and the instrument. */
const BESIDE = words('ion ions value values da amu u th esi apci appi ei ci fab fd fi ldi maldi dart tof q qtof qqq orbitrap ft fticr icr ltq trap uplc uhplc hplc hr lr hrms lrms hresi ms lc gc nesi hesi dci asap pos neg positive negative mode peak centroid precursor for of');

/** The words of a heading, the name of a mass as "mz", without the ion they are of ("Found [M+H]+", "Calcd (M+H)+") and a unit in brackets. */
export function headingWords(text: string): string[] {
  // ("m/z (th.)", beside "m/z (exp.)"; as a unit it has no point)
  return text.slice(0, 200).toLowerCase().replace(/_/g, ' ').replace(/calc['\u2019]d/g, 'calcd').replace(/\bth\./g, 'theor').replace(/[[(]\d?m\s?[+\-−⁺⁻•·][^\][()]{0,30}[\])]\s?\d?[+⁺−⁻-]?/g, ' ').replace(/m\s?\/\s?z(?![a-z])|\bm\.z\.|\bmass(?:es)?(?![a-z])/g, (m) => (m.startsWith('mass') ? ' mass ' : ' mz '))
    .split(/[^a-zµμ0-9]+/).filter(Boolean);
}

/** The kind of mass a heading names; null when it names none, has a word not known here, or says two things. */
export function headingKind(text: string): HeadingKind | null {
  // (a wide gap may be one between two columns)
  if (/\S(?:\t|\s{2,})\S/.test(text)) return null;
  const all = headingWords(text), nouns = all.filter((w) => w === 'mz' || w === 'mass');
  if (!nouns.length || nouns.length > 2 || all.length > 10) return null;
  // ("Calculated mass, m/z", "Mass (m/z)": the unit after it; "m/z calcd m/z found" is two)
  if (nouns.length === 2 && !/(?:[,([]\s*m\s?\/\s?z\s*[\])]?|m\s?\/\s?z\s*[([]\s*mass\s*[\])])\s*$/i.test(text)) return null;
  let calc = false, meas = false, exp = false, exact = false, accurate = false;
  for (const w of all) {
    if (CALC.has(w)) calc = true; else if (MEAS.has(w)) meas = true; else if (EXP.has(w)) exp = true;
    else if (w === 'exact' || w === 'monoisotopic') exact = true; else if (w === 'accurate') accurate = true;
    else if (w !== 'mz' && w !== 'mass' && !BESIDE.has(w)) return null;
  }
  if (calc && (meas || exp)) return null;
  if (calc) return 'calc';
  if (meas) return 'meas';
  if (exp) return 'soft';
  // ("Exact mass" is the calculated one in every program that has it; an "Exact m/z" is not always)
  if (exact) return nouns[0] === 'mass' && !all.includes('monoisotopic') ? 'calc' : 'exact';
  return accurate ? 'accurate' : 'plain';
}

/** Words of a table's other columns, and those between a label and its number. */
const OTHER = words('intensity intens int inten abund abundance rel relative ra height area counts ppm mda error err diff delta dev deviation formula composition dbe rdb score no nr id compound sample entry name z charge adduct species rt min');
const knownWord = (w: string): boolean => w === 'mz' || w === 'mass' || w === 'exact' || w === 'monoisotopic' || w === 'accurate' || CALC.has(w) || MEAS.has(w) || EXP.has(w) || BESIDE.has(w) || OTHER.has(w) || /^\d+$/.test(w);
/** Whether every word of a header line of single spaces is known: only then does the order of its names say which number is which. */
export const allKnown = (line: string): boolean => line.length <= 200 && headingWords(line).every(knownWord);

/**
 * Which columns surely hold a measured mass, by the kinds of all of a table's: a value equal to the calculated m/z is filled in from
 * these only. An "Exp. m/z" or a plain "m/z" is one only beside a calculated column, with no other that may be the measured one.
 */
export function provenColumns(kinds: (string | null)[]): boolean[] {
  const has = (...of: string[]): boolean => kinds.some((k) => k !== null && of.includes(k)), calc = has('calc', 'exact'), one = (k: string): boolean => kinds.indexOf(k) === kinds.lastIndexOf(k);
  return kinds.map((k) => k === 'meas' || (calc && ((k === 'soft' && one(k) && !has('meas', 'plain', 'accurate')) || (k === 'accurate' && one(k) && !has('meas', 'plain', 'soft')) || (k === 'plain' && one(k) && !has('meas', 'soft', 'accurate')))));
}

const CALC_AFTER = /^[\s([,:]{0,4}(?:calc|theor|expected|predicted|required|computed|reference|lit)/i, MEAS_AFTER = /^\s?(?:\(\s?)?(?:found|meas(?:ured|\.)|observed|obsd)(?![a-z])(?![\s:=,;]{0,4}(?:m\/z)?[\s:=]{0,3}\d)/i;
/**
 * What the words by a number in running text surely say of it: `before` from the number before it (or the line's start), `after` up to the
 * line's end. "meas" only for a known word for it with nothing unknown between ("Found [M+H]+: 166.0871"), nor before it ("not found", "lit. found").
 */
export function provenLabel(before: string, after: string): 'meas' | 'soft' | null {
  if (CALC_AFTER.test(after)) return null;
  if (MEAS_AFTER.test(after)) return 'meas';
  // (the words after the last mark before the label: "HRMS (ESI): calcd for ..., found")
  const all = headingWords(before.slice(-120).replace(/\b(?:[A-Z][a-z]?\d*){2,}\d*(?![a-z])/g, ' '));
  let k = all.length - 1;
  while (k >= 0 && (all[k] === 'mz' || all[k] === 'mass' || all[k] === 'exact' || all[k] === 'monoisotopic' || all[k] === 'accurate' || all[k] === 'was' || all[k] === 'at' || BESIDE.has(all[k]))) k--;
  if (k < 0 || !(MEAS.has(all[k]) || EXP.has(all[k]))) return null;
  const kind = MEAS.has(all[k]) ? 'meas' : 'soft', prior = all[k - 1], at = before.toLowerCase().lastIndexOf(all[k]), marked = at >= 0 && /(?:^|[;:,|\t\n)]|\s{2})\s*$/.test(before.slice(0, at));
  return marked || prior === undefined || prior === 'mz' || prior === 'mass' || prior === 'and' || prior === 'accurate' || prior === 'exact' || BESIDE.has(prior) ? kind : null;
}

const LIST_WORDS = words('spectrum spectra peak peaks list lists value values data pattern isotope isotopic distribution ms profile table masses the of');
/** A title that says the masses under it are calculated ("Calculated spectrum", "Theoretical peaks"), or measured; null for any other line. */
export function titleKind(line: string): 'calc' | 'meas' | null {
  if (line.length > 80 || !/calc|theo|expected|pred|computed|simul|model|reference|library|found|meas|obs|experimental|detected/i.test(line)) return null;
  const all = headingWords(line), is = (set: Set<string>): boolean => all.some((w) => set.has(w)), model = all.includes('model') || all.includes('library');
  if (!all.length || !all.every((w) => CALC.has(w) || MEAS.has(w) || LIST_WORDS.has(w) || BESIDE.has(w) || w === 'mz' || w === 'mass' || w === 'model' || w === 'library')) return null;
  return is(CALC) || model ? 'calc' : is(MEAS) ? 'meas' : null;
}
