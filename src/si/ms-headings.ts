// What a column's heading or a label in an HRMS report says of the masses it names: calculated, measured, or not enough. Only headings
// made wholly of words known here are answered, in whatever order they stand ("Calculated exact m/z", "m/z (found)", "Actual ion mass");
// any other word leaves the question open, as it may say the opposite of what is guessed.

/** 'soft': "Exp. m/z" (experimental or expected) and "Accurate mass", which is measured but where another column says so of itself; 'exact': see expColumns. */
export type HeadingKind = 'calc' | 'meas' | 'soft' | 'exact' | 'plain';

const words = (s: string): Set<string> => new Set(s.split(' '));
const CALC = words('calc calcd calculated theor theo theory theoretical expected pred predicted computed required requires target tgt simulated sim reference ref');
const MEAS = words('found meas measured obs obsd observed experimental exptl detected act actual');
const EXP = words('exp expt');
/** Words that say nothing of which mass it is: of the ion, its unit, and the instrument. */
const BESIDE = words('ion ions value values da amu u th esi apci appi ei ci fab fd fi ldi maldi dart tof q qtof qqq orbitrap ft fticr icr ltq trap uplc uhplc hplc hr lr hrms lrms hresi ms lc gc nesi hesi dci asap pos neg positive negative mode peak centroid precursor for of');

/** The words of a heading, the name of a mass as "mz", without the ion they are of ("Found [M+H]+", "Calcd (M+H)+") and a unit in brackets. */
export function headingWords(text: string): string[] {
  return text.slice(0, 200).toLowerCase().replace(/_/g, ' ').replace(/[[(]\d?m\s?[+\-−⁺⁻•·][^\][()]{0,30}[\])]\s?\d?[+⁺−⁻-]?/g, ' ').replace(/m\s?\/\s?z(?![a-z])|\bm\.z\.|\bmass(?:es)?(?![a-z])/g, (m) => (m.startsWith('mass') ? ' mass ' : ' mz '))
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
  return accurate ? 'soft' : 'plain';
}
