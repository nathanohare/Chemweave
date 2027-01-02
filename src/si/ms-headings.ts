// What a column's heading or a label in an HRMS report says of the masses it names: calculated, measured, or not enough. Only headings
// made wholly of words known here are answered, in whatever order they stand ("Calculated exact m/z", "m/z (found)", "Actual ion mass");
// any other word leaves the question open, as it may say the opposite of what is guessed.

/** 'soft': "Exp. m/z" (experimental or expected); 'accurate': "Accurate mass", measured but where another says so of itself; 'exact': see expColumns. */
export type HeadingKind = 'calc' | 'meas' | 'soft' | 'accurate' | 'exact' | 'plain';

const words = (s: string): Set<string> => new Set(s.split(' '));
export const CALC = words('calc calcd calculated theor theo theory theoretical expected pred predicted computed required requires target tgt simulated sim reference ref');
export const MEAS = words('found meas measured obs obsd observed experimental exptl detected act actual');
const EXP = words('exp expt');
/** Words that say nothing of which mass it is: of the ion, its unit, and the instrument. */
const BESIDE = words('ion ions value values da amu u th esi apci appi ei ci fab fd fi ldi maldi dart tof q qtof qqq orbitrap ft fticr icr ltq trap uplc uhplc hplc hr lr hrms lrms hresi ms lc gc nesi hesi dci asap pos neg positive negative mode peak base centroid precursor for of');

/** Words that say how a measured mass was treated ("Lock mass" by itself is another mass). */
const CORRECTED = words('corrected lock average averaged calibrated recalibrated');

/** The words of a heading, the name of a mass as "mz", without the ion they are of ("Found [M+H]+", "Calcd (M+H)+") and a unit in brackets. ("Found At Mass" and "Found At RT": SCIEX's) */
export function headingWords(text: string): string[] {
  // ("m/z (th.)", beside "m/z (exp.)"; as a unit it has no point)
  return text.slice(0, 200).toLowerCase().replace(/_/g, ' ').replace(/\bfound\s{1,3}at(?=\s{1,3}(?:mass|m\s?\/\s?z))/g, 'found').replace(/\bfound\s{1,3}at\s{1,3}rt\b/g, 'rt').replace(/calc['\u2019]d/g, 'calcd').replace(/\bth\./g, 'theor').replace(/\bmass\s?\/\s?charge\b/g, 'm/z').replace(/\bmh\b\+?|\bm\s?\+\s?(?:h|na|k|nh4)\b\+?/g, ' ').replace(/[[(]\d?m\s?[+\-−⁺⁻•·][^\][()]{0,30}[\])]\s?\d?[+⁺−⁻-]?/g, ' ').replace(/m\s?\/\s?z(?![a-z])|\bm\.z\.|\bmass(?:es)?(?![a-z])/g, (m) => (m.startsWith('mass') ? ' mass ' : ' mz '))
    .split(/[^a-zµμ0-9]+/).filter(Boolean);
}

/** The kind of mass a heading names; null when it names none, has a word not known here, or says two things. */
export function headingKind(text: string): HeadingKind | null {
  // (a wide gap may be one between two columns)
  if (/\S(?:\t|\s\s)/.test(text.trimEnd())) return null;
  const all = headingWords(text), nouns = all.filter((w) => w === 'mz' || w === 'mass');
  if (!nouns.length || nouns.length > 2 || all.length > 10) return null;
  // ("Calculated mass, m/z", "Mass (m/z)": the unit after it; "m/z calcd m/z found" is two)
  if (nouns.length === 2 && !/(?:[,([]m\/z[\])]?|m\/z[([]mass[\])])$/i.test(text.replace(/\s/g, ''))) return null;
  let calc = false, meas = false, corrected = false, exp = false, exact = false, accurate = false;
  for (const w of all) {
    if (CALC.has(w)) calc = true; else if (MEAS.has(w)) meas = true; else if (EXP.has(w)) exp = true;
    else if (w === 'exact' || w === 'monoisotopic') exact = true; else if (w === 'accurate') accurate = true;
    else if (CORRECTED.has(w)) corrected = true;
    else if (w !== 'mz' && w !== 'mass' && !BESIDE.has(w)) return null;
  }
  if ((calc && (meas || exp)) || (corrected && !meas)) return null;
  if (calc) return 'calc';
  if (meas) return 'meas';
  if (exp) return 'soft';
  // ("Exact mass" is the calculated one in every program that has it; an "Exact m/z" is not always)
  if (exact) return nouns[0] === 'mass' && !all.includes('monoisotopic') ? 'calc' : 'exact';
  return accurate ? 'accurate' : 'plain';
}

/** A cell with no value in it. */
export const NO_VALUE = /^(?:|-+|[\u2013\u2014]|n\.?\s?[\/.]?\s?[adfo]\.?|not (?:found|detected|observed))$/i;
/** Words of a table's other columns, and those between a label and its number. */
export const OTHER = words('df n m e norm rank possible unsaturation number cross best match abs absolute cps iso fit i equiv conf rule msigma mmu difference intensity intens int inten abund abundance rel relative ra height area counts ppm mda error err diff delta dev deviation formula composition dbe rdb score no nr id compound sample entry name z charge adduct species rt retention time min s sec');
export const knownWord = (w: string): boolean => w === 'mz' || w === 'mass' || w === 'exact' || w === 'monoisotopic' || w === 'accurate' || CALC.has(w) || MEAS.has(w) || EXP.has(w) || BESIDE.has(w) || OTHER.has(w) || /^\d+$/.test(w);
/** Whether every word of a header line of single spaces is known, but for those not beside a mass's name: only then does the order of its names say which number is which. */
export function allKnown(line: string): boolean {
  const all = line.length <= 300 ? headingWords(line) : [], names = (w: string | undefined): boolean => w !== undefined && knownWord(w) && !OTHER.has(w) && !/^\d+$/.test(w);
  return all.length > 0 && all.every((w, k) => knownWord(w) || !(names(all[k - 1]) || names(all[k + 1])));
}

/** The kind of a table's column by its name: headingKind, or that of a name with no "mass" in it ("Calcd", "Found [M+H]+"). */
export function columnKind(cell: string): HeadingKind | null {
  const kind = headingKind(cell);
  if (kind || !cell.trim()) return kind;
  const bare = headingWords(cell).some((w) => w === 'mz' || w === 'mass') ? null : headingKind(`${cell.trim()} mass`);
  return bare === 'plain' || bare === 'exact' || bare === 'accurate' ? null : bare;
}

/**
 * Which columns surely hold a measured mass, by the kinds of all of a table's: a value equal to the calculated m/z is filled in from
 * these only. An "Exp. m/z" or a plain "m/z" is one only beside a calculated column, with no other that may be the measured one.
 */
export function provenColumns(of: (string | null)[], names: string[]): boolean[] {
  // (a "Mass" beside a "m/z" is that of the neutral molecule)
  const mz = of.some((k, c) => k === 'plain' && /m\s?\/\s?z|m\.z\./i.test(names[c])), kinds = of.map((k, c) => (mz && k === 'plain' && !/m\s?\/\s?z|m\.z\./i.test(names[c]) ? null : k));
  const has = (...of: string[]): boolean => kinds.some((k) => k !== null && of.includes(k)), calc = has('calc', 'exact'), one = (k: string): boolean => kinds.indexOf(k) === kinds.lastIndexOf(k);
  return kinds.map((k) => k === 'meas' || (calc && ((k === 'soft' && one(k) && !has('meas', 'plain', 'accurate')) || (k === 'accurate' && one(k) && !has('meas', 'plain', 'soft')) || (k === 'plain' && one(k) && !has('meas', 'soft', 'accurate')))));
}

/** A word after a number that says it was measured, with nothing after it that it could belong to: "166.0871 (found)", "166.0871 found,". */
const MEAS_AFTER = /^\s?(?:\(\s?(?:found|meas(?:ured|\.)|observed|obsd\.?)\s?\)|(?:found|measured|observed)\s*(?:[),;.]|$))/i;
/**
 * What the words by a number in running text surely say of it: `before` from the number before it (or the line's start), `after` up to the
 * line's end. "meas" only for a known word for it with nothing unknown between ("Found [M+H]+: 166.0871"), nor before it ("not found", "lit. found").
 */
export function provenLabel(before: string, after: string): 'meas' | 'soft' | null {
  // ("166.0871 (found), ": the word of the number before)
  const text = before.slice(-200).replace(/^\s?\([a-z.\s]{1,20}\)(?=\s*(?:[,;]|and|vs))/i, '');
  if (/\b(?:not|none|never|no(?!\.?\s*[\d:#=]|\.))(?![a-z])/i.test(text)) return null;
  // (a formula says nothing: "C9H12NO2")
  const all = headingWords(text.replace(/\b(?=[A-Za-z]*\d)(?:[A-Z][a-z]?\d*){2,}/g, ' ')), after1 = MEAS_AFTER.test(after) ? 'meas' : null;
  let k = all.length - 1;
  while (k >= 0 && (['mz', 'mass', 'exact', 'monoisotopic', 'accurate', 'was', 'at'].includes(all[k]) || BESIDE.has(all[k]))) k--;
  if (k < 0) return after1;
  if (!(MEAS.has(all[k]) || EXP.has(all[k]))) return CALC.has(all[k]) && !/^\s?\(/.test(after) ? null : after1;
  const kind = MEAS.has(all[k]) ? 'meas' : 'soft', prior = all[k - 1], at = text.toLowerCase().lastIndexOf(all[k]), lead = text.slice(0, Math.max(0, at)), clause = lead.slice(Math.max(...[';', ',', ':', '|', '\t', '(', '. '].map((mark) => lead.lastIndexOf(mark))) + 1);
  // ("Calculated m/z of observed ion", "Detected ion: [M+H]+, exact mass")
  if (headingWords(clause).some((w) => CALC.has(w)) || /[,;].*\b(?:exact|monoisotopic)\b/i.test(text.slice(at))) return null;
  if (/\b(?:lit|ref|reported)\.?\s*$/i.test(lead)) return null;
  const marked = at >= 0 && (!clause.trim() || /\s{2}$/.test(lead));
  return marked || prior === undefined || ['mz', 'mass', 'and', 'accurate', 'exact'].includes(prior) || BESIDE.has(prior) ? kind : null;
}

const LIST_WORDS = words('spectrum spectra peak peaks list lists value values data pattern isotope isotopic distribution ms profile table masses the of compound');
/** Whether a word says nothing of masses but that they are a list of peaks. */
export const listWord = (w: string): boolean => LIST_WORDS.has(w) || BESIDE.has(w);
/** A title that says the masses under it are calculated ("Calculated spectrum", "Theoretical peaks"), or measured; null for any other line. */
export function titleKind(line: string): 'calc' | 'meas' | null {
  if (line.length > 80 || !/calc|theo|expected|pred|computed|simul|model|reference|library|found|meas|obs|experimental|detected/i.test(line)) return null;
  const all = headingWords(line.replace(/\b(?=[A-Za-z]*\d)(?:[A-Z][a-z]?\d*){2,}[+-]?/g, ' ')).filter((w) => !/^\d+[a-z]?$/.test(w)), is = (set: Set<string>): boolean => all.some((w) => set.has(w)), model = all.includes('model') || all.includes('library');
  if (!all.length || !all.every((w) => CALC.has(w) || MEAS.has(w) || LIST_WORDS.has(w) || BESIDE.has(w) || w === 'mz' || w === 'mass' || w === 'model' || w === 'library')) return null;
  return is(CALC) || model ? 'calc' : is(MEAS) ? 'meas' : null;
}
