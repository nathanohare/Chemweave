// The isotope pattern of an ion in a sheet: ISOMZ(B2,"[M+H]+",2) is the m/z of the M+2 peak of
// the [M+H]+ ion of the structure in B2, and ISOABUND(B2,"[M+H]+",2) its height as a % of the
// tallest peak. The structure can be a drawn structure, SMILES, or a molecular formula
// (C10H12N2O), so a pattern can be worked out for a compound that hasn't been drawn.
//
// The pattern is the one the Analysis panel shows (src/chem/analysis.ts): isotopologues one mass
// unit apart are summed into one peak at their mean m/z, as a mass spectrometer shows them.

import { isotopePattern, peakWindow, groupTakesLabel, ionCounts, formulaCounts, isotopesOf, labeledCounts, tooManyForPattern, type IsotopePeak } from '../chem/analysis';
export { labeledCounts };
import { parseAdduct, type Adduct } from '../chem/hrms';
import { writtenIon } from './cell-text';
import { chargeAtEnd, hasWildcard, withoutCharge } from '../chem/formula';
import { CellError, ERR, isError, type Value } from './values';
import { colIndex, parseCellRef } from './refs';
import { elementNumber } from '../chem/elements';
import type { MolProps } from './properties';

export const ISOTOPE_FUNCTIONS: Record<string, { label: string; help: string }> = {
  ISOMZ: { label: 'Isotope peak m/z', help: 'm/z of a peak of the isotope pattern: ISOMZ(B2,"[M+H]+",2) for M+2. B2 can be a structure, SMILES or a formula such as C10H12N2O' },
  ISOABUND: { label: 'Isotope peak height (%)', help: 'Height of a peak of the isotope pattern as % of the tallest: ISOABUND(B2,"[M+H]+",2)' },
  ISOION: { label: 'Ion of the isotope pattern', help: 'The ion ISOMZ and ISOABUND use: the one given, or a charged compound\'s own: ISOION(B2,"[M+H]+")' },
};

/** Any element, with or without a mass number ([13C]), including those with no stable isotope (T, Tc): for telling a formula from a cell. */
export const anyElement = (el: string): boolean => elementNumber(el.replace(/^\[\d+|\]$/g, '')) !== undefined;

/** Whether a cell named in Insert ▸ Isotope Pattern holds a compound: a structure or text, or a
 *  formula still being worked out (#BUSY!), which will give one; a number or another error is none. */
export function holdsCompound(v: Value | undefined, structure: boolean): boolean {
  return structure || (typeof v === 'string' && v !== '') || (isError(v) && v.code === '#BUSY!');
}

/**
 * Does this text read as a molecular formula rather than SMILES? A formula names each element
 * once, with counts (CO2, C10H12N2O, CH2Cl2, C8H11N4O2+), so SMILES such as CCO or C1CCCCC1
 * (which repeat an element) are left as SMILES. A formula needs a number or an H in it, so CN
 * and CO stay SMILES too. T is tritium (T2O, CT4), weighed as [3H] is.
 */
export function readsAsFormula(text: string, known: (el: string) => boolean = (el) => el === 'T' || !!isotopesOf(el)): boolean {
  const t = text.trim();
  const m = /^((?:(?:\[\d+[A-Z][a-z]?\]|[A-Z][a-z]?)\d*)+)((?:\s+\d+)?[+\-−])?$/.exec(t);
  if (!m) return false;
  const seen = new Set<string>();
  for (const g of m[1].matchAll(/(\[\d+[A-Z][a-z]?\]|[A-Z][a-z]?)(\d*)/g)) {
    if (seen.has(g[1]) || !known(g[1])) return false;
    seen.add(g[1]);
  }
  // (C0 has no atom: no formula; C10H0 is one)
  if (noAtoms(t)) return false;
  // (the mass number of a labeled atom is no count: [3H]OC is SMILES, [13C]H4 a formula)
  const bare = m[1].replace(/\[[^\]]*\]/g, ' ');
  // text SMILES can't be is the formula: an element outside SMILES's organic subset with no
  // brackets (Na[37Cl]) or a charge outside the brackets ([37Cl]-)
  const notSmiles = !!m[2] || [...bare.matchAll(/[A-Z][a-z]?/g)].some((g) => !/^(?:B|C|N|O|P|S|F|Cl|Br|I)$/.test(g[0]));
  return (/\d/.test(bare) || seen.has('H') || notSmiles) && !ringSmiles(t);
}

/** Is this text written as a formula whose every count is 0 (C0, C0H0), so it has no atom? */
export function noAtoms(text: string): boolean {
  const t = text.trim();
  if (!/^((?:(?:\[\d+[A-Z][a-z]?\]|[A-Z][a-z]?)\d*)+)(?:(?:\s+\d+)?[+\-−])?$/.test(t)) return false;
  const counts = [...t.matchAll(/(?:\[\d+[A-Z][a-z]?\]|[A-Z][a-z]?)(\d*)/g)].map((g) => g[1]);
  return counts.length > 0 && counts.every((c) => c !== '' && Number(c) === 0);
}

/**
 * Is this text a ring written as SMILES that only looks like a formula, as C1NO1 (oxaziridine),
 * [13C]1NO1 or C12NO1S2 do: atoms of the organic subset or labeled ones ([13C]), each followed by
 * ring-closure digits that pair up with at least one atom between, and no atom in a ring that
 * takes only one bond (a halogen or a hydrogen)? Written formulas give their counts to elements
 * next to each other or leave them unpaired, so C2H6O, CO2, C2N2 and N2O4 are still formulas (#373).
 */
function ringSmiles(t: string): boolean {
  const parts = [...t.matchAll(/(\[\d+[A-Z][a-z]?\]|Cl|Br|[BCNOPSFI])(\d*)/g)];
  if (parts.map((p) => p[0]).join('') !== t) return false;
  const single = (p: RegExpMatchArray) => /^(?:F|Cl|Br|I|\[\d+H\])$/.test(p[1]);
  const open = new Map<string, number>();
  const pairs = new Set<string>();
  let closed = 0;
  for (let i = 0; i < parts.length; i++) {
    for (const d of parts[i][2]) {
      const from = open.get(d);
      if (from === undefined) { open.set(d, i); continue; }
      // (a closure onto the same or the next atom would be a second bond to it, so not a ring;
      // nor two closures between the same two atoms, as the counts of C12NO12 or C10NO10 would be)
      if (i - from < 2 || parts.slice(from, i + 1).some(single) || pairs.has(`${from} ${i}`)) return false;
      pairs.add(`${from} ${i}`);
      open.delete(d);
      closed++;
    }
  }
  return closed > 0 && !open.size;
}

/**
 * Insert ▸ Isotope Pattern's compound text read as a cell (B2, $C$10), or null to read it as a
 * formula. CO2, C10 and B2 are both: such text is a cell only when written with $ or when that cell
 * has something in it (`filled`, by 0-based row and column); otherwise it is the formula.
 */
export function isotopeCell(text: string, filled: (row: number, col: number) => boolean): RegExpExecArray | null {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(text.trim());
  if (!m) return null;
  // no cell past the sheet's edges (C0, XFE2, A2000000): such text is a formula or nothing
  // (leading zeros are no digits of the row: C00000010 is C10)
  if (!parseCellRef(`${m[1].toUpperCase()}${m[2].replace(/^0+(?=\d)/, '')}`)) return null;
  // (TcO2 is a formula, though it has no isotope pattern)
  if (text.includes('$') || !readsAsFormula(text, anyElement)) return m;
  const row = Number(m[2]) - 1, col = colIndex(m[1].toUpperCase());
  return row >= 0 && col >= 0 && filled(row, col) ? m : null;
}

/**
 * The element counts of a formula and its charge: C8H11N4O2+ is +1, C4H12N2 2+ (a space before a
 * charge bigger than one) is +2, and so is Ca2+, read as the cell shows it (cell-text.ts).
 */
export function formulaWithCharge(text: string): { counts: Map<string, number>; charge: number } | null {
  const t = text.trim().replace(/[−–]/g, '-'), c = writtenIon(t) ?? chargeAtEnd(t);
  const counts = formulaCounts((c?.body ?? t).trim());
  if (!counts) return null;
  return { counts, charge: c ? (c.sign === '+' ? 1 : -1) * (c.size ? Number(c.size) : 1) : 0 };
}

/** The molecule an isotope function was given: a structure's properties, or a formula. */
export type IsotopeSource = { mol: MolProps } | { formula: string };

const kept = new Map<string, IsotopePeak[] | null>();

/**
 * The isotope peaks of an ion, by nominal mass: entry k is the M+k peak (undefined where there is
 * none). A molecule that already has a charge is its own ion ([M]+), whatever adduct is asked for.
 */
export function ionPeaks(src: IsotopeSource, adductText: string): { peaks: (IsotopePeak | undefined)[]; adduct: Adduct } | CellError {
  let counts: Map<string, number> | null, charge: number;
  if ('mol' in src) {
    // a wildcard (*, R) stands for any atom: there is no one formula, so no isotope pattern (a SMILES with * is caught here too)
    if (hasWildcard(src.mol)) return ERR.value('This structure has a wildcard or unknown atom (*), so it has no isotope pattern');
    // the formula ends with its charge (C4H12N2 2+ for a dication, C8H11N4O2+ for a cation), so drop
    // exactly that: the count before a single + belongs to the last element
    counts = formulaCounts(withoutCharge(src.mol.formula, src.mol.charge));
    charge = src.mol.charge;
    if (counts && src.mol.smiles) {
      counts = labeledCounts(counts, src.mol.smiles);
      if (!counts) return ERR.value('This structure has an isotope label the isotope pattern doesn\'t know');
    }
  } else {
    const f = formulaWithCharge(src.formula);
    if (!f) return ERR.value(`"${src.formula}" is not a formula Chemweave can read`);
    if (![...f.counts.values()].some((n) => n > 0)) return ERR.value(`"${src.formula}" has no atoms`);
    counts = f.counts;
    charge = f.charge;
  }
  if (!counts) return ERR.value('This structure has atoms the isotope pattern can\'t weigh');
  let adduct: Adduct;
  if (charge) adduct = { n: 1, parts: [], z: charge, label: `[M]${Math.abs(charge) > 1 ? Math.abs(charge) : ''}${charge > 0 ? '+' : '-'}` };
  else {
    try {
      adduct = parseAdduct(adductText.trim() || '[M+H]+');
    } catch (e) {
      return ERR.value((e as Error).message);
    }
  }
  if (groupTakesLabel(counts, adduct)) return ERR.na('The ion loses atoms of an isotope label that can\'t be weighed');
  const ion = ionCounts(counts, adduct);
  if (!ion) return ERR.value(`${adduct.label} removes atoms the molecule does not have, or every atom of it`);
  const key = [...ion].sort().map(([e, n]) => `${e}${n}`).join('') + `|${adduct.z}`;
  let list = kept.get(key);
  if (list === undefined) {
    list = isotopePattern(ion, adduct.z, 0);
    if (kept.size > 2000) kept.clear();
    kept.set(key, list);
  }
  if (!list) {
    if (tooManyForPattern(ion)) return ERR.value('This formula has too many atoms for an isotope pattern');
    // (named: tritium and elements with no stable isotope, such as Tc, have no natural pattern)
    const odd = [...ion.keys()].filter((e) => !/^\d/.test(e) && !isotopesOf(e));
    if (odd.length) return ERR.value(`There is no isotope pattern for ${odd.join(', ')}: ${odd.length > 1 ? 'these elements have' : 'this element has'} no stable isotopes found in nature`);
    return ERR.value('This structure has an element the isotope pattern doesn\'t know');
  }
  // place each peak at its nominal offset from the lightest isotopologue, M (z = 2: half a unit of m/z apart);
  // for a very large molecule that one is too small to be kept, and the first peak left is then M+1 or more
  const peaks: (IsotopePeak | undefined)[] = [];
  const first = list[0];
  for (const p of list) peaks[p.k ?? Math.round((p.mz - (first?.mz ?? 0)) * Math.abs(adduct.z))] = p;
  return { peaks, adduct };
}

/** The ion the pattern is of, for the table's Ion cell: the adduct asked for, or a charged molecule's own ion (SO4 2-: [M]2-), whatever was asked for. */
export function patternIon(src: IsotopeSource, adductText: string): string {
  const charge = 'mol' in src ? src.mol.charge : formulaWithCharge(src.formula)?.charge, got = charge ? ionPeaks(src, adductText) : null;
  return got && 'adduct' in got ? got.adduct.label : adductText;
}

/** ISOMZ, ISOABUND or ISOION of a molecule: "" past the end of the pattern. */
export function isotopeValue(name: string, src: IsotopeSource, adductText: string, k: number): Value | CellError {
  if (name === 'ISOION') {
    const got = ionPeaks(src, adductText);
    return 'code' in got ? got : patternIon(src, adductText.trim() || '[M+H]+');
  }
  if (!Number.isInteger(k) || k < 0) return ERR.value(`The peak is a whole number: 0 for M, 1 for M+1, 2 for M+2…`);
  const got = ionPeaks(src, adductText);
  if ('code' in got) return got;
  const p = got.peaks[k];
  if (!p) return '';
  return name === 'ISOMZ' ? p.mz : p.rel;
}

/**
 * The peaks worth listing, by nominal offset, as the Analysis panel lists them: from the first peak of at
 * least `min` % of the tallest to the last such one (so there are no gaps), at most 12 of them, the
 * tallest among them (peakWindow). For
 * most molecules that starts at M; for a very large one whose M is too small it starts at M+1 or later,
 * and each number is still the peak's own offset (M+3 stays M+3).
 */
export function listedPeaks(src: IsotopeSource, adductText: string, min = 0.5): number[] | CellError {
  const got = ionPeaks(src, adductText);
  if ('code' in got) return got;
  // (a hole where a peak is too small to keep, M itself of Br50 among them, is a 0: map would skip it)
  const w = peakWindow(Array.from(got.peaks, (p) => p?.rel ?? 0), min);
  return w ? Array.from({ length: w[1] - w[0] + 1 }, (_, i) => w[0] + i) : [];
}

/** A peak's name: M, M+1, M+2… */
export const peakName = (k: number): string => (k ? `M+${k}` : 'M');
