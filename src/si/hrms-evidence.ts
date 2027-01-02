// Which ion an HRMS line is about, when the line doesn't say. Import SI reads "calcd for C₈H₈Cl 139.0309"
// with no adduct: what else is known is asked first (the structure, else the name's, and the mass), and
// when that leaves one reading it is filled in. Only what it can't settle waits as a suggestion.

import * as chem from './chem';
import type { MolFacts, MolInfo } from './chem';
import { ChemError } from './chem';
import { hrmsSpecies } from './checks';
import { ADDUCT_TYPED_KEY, eiIonization, negativeEsi, negativeIonization, saysPositive, partText } from './fields';
import type { ImportedCompound } from './si-import';
import { setSuggestion, type Reading } from './suggestions';

/** An HRMS line of an import with no adduct printed. */
export interface AdductDoubt {
  why: string;
  readings: Reading[];
  /** The ion's formula as printed, without its charge ('' when none is). */
  ion: string;
  /** Its charge's sign as printed: 0 when none is. */
  sign: 1 | -1 | 0;
  /** The calculated m/z printed ('' when none is). */
  calcd: string;
  /** The line, and the part of it the adduct is read from. */
  text: string;
  mark: string;
  /** What the import window says of it, taken back once it is settled. */
  warnings: string[];
  /** What the ion could be by itself, "a quaternary ammonium ion", when its formula allows one. */
  quaternary?: string;
  /** What the compound's name says it is, and the name that was read. */
  named?: { name: string; facts: MolFacts };
  /** The adduct's box was changed by hand in the import window: emptied there, it isn't filled in again. */
  isEdited?: boolean;
  /** The reading last filled in. */
  filled?: Reading;
  /** (from a PDF) a picture of the line (PNG), shown after the import and never saved. */
  picture?: Uint8Array;
}

/** The ions tried against the mass of a known compound. */
const POSITIVE = ['[M+H]+', '[M+Na]+', '[M+NH4]+', '[M+K]+', '[M+Li]+', '[M−H2O+H]+', '[M+2H]2+', '[2M+H]+', '[2M+Na]+', '[M−H+2Na]+', '[M−H+2K]+'];
const NEGATIVE = ['[M−H]−', '[M+Cl]−', '[M+HCOO]−', '[M+CH3COO]−', '[M−2H]2−', '[2M−H]−'];
/** Ions that are real but rare enough to be asked about even when only they have the mass: a radical cation from a soft source, a hydride or a covalent halide lost. */
const RARE_POSITIVE = ['[M]+•', '[M−H]+', '[M−Cl]+', '[M−Br]+', '[M−I]+'], RARE_NEGATIVE = ['[M]−•'];
const RARE = new Set([...RARE_POSITIVE.slice(1), ...RARE_NEGATIVE]);
const RARE_EI = ['[M−H2O]+•', '[M−CH3]+', '[M−H]+', '[M+H]+'];

const ownIon = (info: MolInfo): string => `[M]${Math.abs(info.charge) > 1 ? Math.abs(info.charge) : ''}${info.charge < 0 ? '−' : '+'}`;
/** A formula for M as the M formula box takes it, with its charge: "C16H36N+". */
function formulaOf(info: MolInfo): string {
  const n = Math.abs(info.charge), digits = n > 1 ? '⁰¹²³⁴⁵⁶⁷⁸⁹'[n] ?? '' : '';
  return chem.hillFormula(info.counts) + (!n ? '' : n === 1 ? (info.charge > 0 ? '+' : '-') : digits + (info.charge > 0 ? '⁺' : '⁻'));
}
const shownFormula = (f: string): string => f.replace(/(\[\d+)|\d/g, (d, label?: string) => (label ? d : String.fromCharCode(0x2080 + Number(d)))).replace(/\+$/, '⁺').replace(/-$/, '⁻');

const quiet = <T>(f: () => T): T | null => { try { return f(); } catch (e) { if (e instanceof ChemError) return null; throw e; } };

/** Main-group elements with an odd number of electrons, and with an even one. */
const ODD = new Set('H D T Li B N F Na Al P Cl K Ga As Br Rb In Sb I Cs Tl Bi'.split(' ')), EVEN = new Set('C O Si S Se Ge Sn Te Mg Ca Sr Ba Be Pb'.split(' '));
/** Whether a formula has an unpaired electron: no ordinary compound then (false where a metal leaves it open). */
function isRadical(counts: chem.Counts, charge = 0): boolean {
  let n = charge;
  for (const [k, c] of counts) {
    const el = k.replace(/[^A-Za-z]/g, '');
    if (ODD.has(el)) n += c; else if (!EVEN.has(el)) return false;
  }
  return Math.abs(n) % 2 === 1;
}
const infoOfReading = (r: Reading): MolInfo | null => { const m = quiet(() => chem.parseMFormulaAndCharge(r.set.formula ?? '')); return m && chem.infoFromCounts(m[0], m[1]); };
const mzOf = (info: MolInfo, adduct: string): number | null => quiet(() => chem.ionMz(info, adduct))?.mz ?? null;
/** An ion's m/z at each of its main isotope peaks, the most common first: with several Br or Cl, papers quote the strongest. */
const peaksOf = (info: MolInfo, adduct: string): number[] => { const mz = mzOf(info, adduct); return mz === null ? [] : [mz, ...(quiet(() => chem.isotopePattern(info, adduct, 20)) ?? []).map((p) => p.mz)]; };
/** An N–H⁺ salt's free amine, or a carboxylate's acid: what its ion is reported as, however the salt is drawn. */
function neutralOf(info: MolInfo): MolInfo | null {
  if (Math.abs(info.charge) !== 1 || !(info.charge > 0 ? /\[(?:N|n)H\d?\+/ : /\[O-\]|\[S-\]/).test(info.smiles)) return null;
  const counts = new Map(info.counts);
  counts.set('H', (counts.get('H') ?? 0) - info.charge);
  return chem.infoFromCounts(counts);
}
const lastDigit = (t: string): number => 10 ** -(t.split('.')[1]?.length ?? 0);

/** What an ion read must agree with: the calculated m/z printed, else the one found. */
interface Printed { calcd: string; found: string; sign: 1 | -1 | 0; isEi: boolean }

/** Whether an m/z is the calculated one printed: to its last digit, and an electron's mass that writers leave in. */
const isCalcd = (mz: number, d: Printed): boolean => (d.calcd ? Math.abs(mz - Number(d.calcd)) <= 0.0006 + 0.6 * lastDigit(d.calcd) : isFound(mz, d));
const isFound = (mz: number, d: Printed): boolean => Number(d.found) > 0 && Math.abs(mz - Number(d.found)) <= mz * 10e-6 + 0.5 * lastDigit(d.found);
/** Whether a found m/z can be this ion's at all: a worse error is the ppm warning's, another ion's mass is not. */
const agrees = (peaks: readonly number[], d: Printed): boolean => !(Number(d.found) > 0) || peaks.some((mz) => Math.abs(mz - Number(d.found)) <= 0.02 + 0.6 * lastDigit(d.found));

/** The ions of `of` that have the printed mass: the usual ones and the rare. */
function byMass(of: (adduct: string) => MolInfo | null, d: Printed, fits = isCalcd): { usual: Reading[]; rare: Reading[] } {
  const ions = (list: readonly string[]): Reading[] => list.flatMap((adduct) => {
    const info = of(adduct);
    return info && peaksOf(info, adduct).some((mz) => fits(mz, d)) ? [{ label: chem.adductDisplay(adduct), note: `M is ${shownFormula(formulaOf(info))}`, set: { adduct, formula: formulaOf(info) } }] : [];
  });
  const drawn = of('');
  if (drawn?.charge) {
    const free = neutralOf(drawn), own = (): Reading[] => ions([ownIon(drawn)]), asFree = (): Reading[] => (free ? byMass(() => free, d, fits).usual : []);
    for (const tried of free && drawn.charge > 0 ? [asFree, own] : [own, asFree]) { const got = tried(); if (got.length) return { usual: got, rare: [] }; }
  }
  // ("calcd for" the compound itself, not its ion: only the mass found tells which ion it was)
  if (fits === isCalcd && d.calcd && !d.isEi && drawn && !drawn.charge && !isRadical(drawn.counts) && Math.abs(drawn.exact - Number(d.calcd)) <= 0.00025 + 0.5 * lastDigit(d.calcd)) return byMass(of, d, isFound);
  if (d.isEi) return { usual: ions([d.sign < 0 ? '[M]−•' : '[M]+•']), rare: d.sign < 0 ? [] : ions(RARE_EI) };
  return { usual: ions([...(d.sign < 0 ? [] : POSITIVE), ...(d.sign > 0 ? [] : NEGATIVE)]), rare: ions([...(d.sign < 0 ? [] : RARE_POSITIVE), ...(d.sign > 0 ? [] : RARE_NEGATIVE)]) };
}

/** Whether a reading's M is the structure, whole or one of its pieces. */
function isDrawn(r: Reading, facts: MolFacts): boolean {
  const m = infoOfReading(r);
  const own = [facts.info, ...facts.pieces.map((p) => p.info)];
  return !!m && [...own, ...own.map((i) => i && neutralOf(i))].some((i) => !!i && i.charge === m.charge && chem.sameFormula(i.counts, m.counts));
}

/** The readings of a formula printed for the ion itself, from its atoms alone. */
function ofIon(counts: chem.Counts, d: AdductDoubt, p: Printed): Reading[] {
  const without = (atoms: string, by = -1): MolInfo | null => {
    const left = new Map(counts);
    for (const [k, n] of chem.labeledFormula(atoms)) { const m = (left.get(k) ?? 0) + by * n; if (m < 0) return null; if (m) left.set(k, m); else left.delete(k); }
    return left.size && !isRadical(left) ? chem.infoFromCounts(left) : null;
  };
  const read = (adduct: string, m: MolInfo | null, note = ''): Reading[] => {
    const mz = m && mzOf(m, adduct);
    return m && mz && peaksOf(m, adduct).some((x) => isCalcd(x, p)) ? [{ label: chem.adductDisplay(adduct), note: note || `M is ${shownFormula(formulaOf(m))}`, set: { adduct, formula: formulaOf(m) } }] : [];
  };
  const own = chem.infoFromCounts(counts, 1);
  const plus = p.sign < 0 ? [] : [
    ...['Na', 'K', 'Li'].flatMap((m) => (counts.has(m) ? read(`[M+${m}]+`, without(m), `M is ${shownFormula(chem.hillFormula(without(m)?.counts ?? counts))}, which took on ${m}⁺`) : [])),
    ...read('[M+H]+', without('H')),
    ...(d.quaternary ? read('[M]+', own, `M is ${d.quaternary}, ${shownFormula(formulaOf(own))}`) : []),
  ];
  // (formate stays on what has hydrogen bonds to hold it, as a sugar; and an anion that is no acid's, a borate or PF₆⁻, or a sulfonate is a salt's own)
  const n = (el: string): number => counts.get(el) ?? 0, anion = chem.infoFromCounts(counts, -1);
  const minus = p.sign > 0 ? [] : [...read('[M−H]−', without('H', 1)), ...(n('Cl') ? read('[M+Cl]−', without('Cl')) : []), ...(p.sign < 0 && n('O') + n('N') >= 4 ? read('[M+HCOO]−', without('CHO2')) : []),
    ...(p.sign < 0 && (n('B') || (n('P') && n('F') >= 6) || (n('S') && n('O') >= 3)) ? read('[M]−', anion, `M is the anion itself, ${shownFormula(formulaOf(anion))}`) : [])];
  return [...plus, ...minus];
}

/** What the evidence says: the one reading it leaves, or those to ask about. */
function weigh(d: AdductDoubt, facts: MolFacts | null, p: Printed): { fill?: Reading; ask: Reading[]; isAgainst?: boolean } {
  const printed = d.readings.filter((r) => { const m = infoOfReading(r); return !m || !isRadical(m.counts, m.charge); });
  if (facts?.info) {
    const of = (adduct: string): MolInfo | null => quiet(() => hrmsSpecies(facts, { adduct }))?.info ?? null;
    // (an ion that is M as it is needs M to have a charge, or an electron taken off it)
    const drawn = printed.filter((r) => isDrawn(r, facts) && (p.isEi || infoOfReading(r)?.charge || !/^\[M\]/.test(r.set.adduct)));
    if (drawn.length === 1) return { fill: drawn[0], ask: [] };
    const { usual, rare } = byMass(of, p);
    if (usual.length === 1 && !rare.length) return { fill: usual[0], ask: [] };
    if (usual.length || rare.length) return { ask: [...usual, ...rare] };
    return { ask: printed.length ? printed : asPrinted(d, p).ask, isAgainst: true };
  }
  const own = asPrinted(d, p), isSame = (a: Reading, b: Reading): boolean => a.set.adduct === b.set.adduct && shownFormula(a.set.formula ?? '') === shownFormula(b.set.formula ?? '');
  return own.fill ? own : { ask: [...printed, ...own.ask.filter((r) => !printed.some((x) => isSame(x, r)))] };
}

/** What the line alone says: a formula with an unpaired electron is an ion's, which more than one compound can give; any other is M's own. */
function asPrinted(d: AdductDoubt, p: Printed): { fill?: Reading; ask: Reading[] } {
  const counts = d.ion ? quiet(() => chem.labeledFormula(d.ion)) : null;
  if (!counts) return { ask: [] };
  if (isRadical(counts)) return { ask: ofIon(counts, d, p) };
  const m = chem.infoFromCounts(counts), { usual, rare } = byMass(() => m, p);
  return usual.length === 1 && !rare.length ? { fill: usual[0], ask: [] } : { ask: [...usual, ...rare] };
}

const printedOf = (d: AdductDoubt, hrms: Record<string, unknown>): Printed => {
  const ion = partText(hrms.ionization);
  return { calcd: d.calcd, found: partText(hrms.found), isEi: eiIonization(ion), sign: d.sign || (negativeEsi(ion) || negativeIonization(ion) ? -1 : saysPositive(ion) ? 1 : 0) };
};

/** Whether a structure can be the compound of an HRMS line with no adduct printed: one of its ions has the mass. Null when the line has none to go by. */
export function fitsDoubt(c: ImportedCompound, facts: MolFacts | null): boolean | null {
  const d = c.adduct_doubt, hrms = c.values.hrms as Record<string, unknown> | undefined;
  if (!d || !hrms || !facts?.info || !(d.calcd || partText(hrms.found))) return null;
  return !weigh(d, facts, printedOf(d, hrms)).isAgainst;
}

/**
 * Settle an imported compound's HRMS adduct from `facts` (its structure's, else what its name says: `named`), or
 * leave its box empty with a suggestion. Called again when the compound goes into its page, whose structure may
 * say more; what was typed in the import window stands.
 */
export function settleAdduct(c: ImportedCompound, facts: MolFacts | null, from: { file?: string; named?: MolFacts | null } = {}): void {
  const d = c.adduct_doubt, hrms = c.values.hrms as Record<string, unknown> | undefined;
  if (!d || !hrms) return;
  if (from.named) d.named = { name: c.name, facts: from.named };
  const now = partText(hrms.adduct).trim(), isCleared = !!d.isEdited && !now;
  if (now && hrms[ADDUCT_TYPED_KEY] === true) {
    setSuggestion(hrms, 'adduct', null);
    // (M as the reading filled in before had it goes with that reading)
    if (d.filled && chem.adductDisplay(now) !== chem.adductDisplay(d.filled.set.adduct) && hrms.formula === d.filled.set.formula) delete hrms.formula;
    c.adduct_doubt = undefined;
    return;
  }
  // (a name changed since says something else)
  const known = facts?.info ? facts : d.named?.name === c.name ? d.named.facts : null, p = printedOf(d, hrms);
  const got = weigh(d, known, p);
  let { fill, ask } = got, isAgainst = !!got.isAgainst, why = got.isAgainst ? `The printed ion doesn’t fit the ${facts?.info ? 'structure' : 'name'}` : d.why;
  if (fill) {
    const m = infoOfReading(fill);
    if (m && !agrees(peaksOf(m, fill.set.adduct), p)) {
      // (the mass found is another ion's: shown with those of the same compound that have it)
      const at = byMass(() => m, p, isFound);
      ask = [fill, ...at.usual, ...at.rare];
      fill = undefined;
      isAgainst = true;
      why = 'The calculated and found m/z are of different ions';
    } else if (isCleared) { ask = [fill]; fill = undefined; isAgainst = true; why = 'Emptied in the import window'; }
  }
  const said = new Set(d.warnings);
  c.warnings = c.warnings.filter((w) => !said.has(w));
  d.warnings = [];
  if (fill) {
    hrms.adduct = fill.set.adduct;
    hrms.formula = fill.set.formula ?? '';
    d.filled = fill;
    const m = infoOfReading(fill), ion = m && quiet(() => chem.ionMz(m, fill.set.adduct)), f = d.ion ? quiet(() => chem.labeledFormula(d.ion)) : null;
    if (m && ion && f && ![m.counts, chem.labeledFormula(ion.formula)].some((x) => chem.sameFormula(x, f))) {
      d.warnings = [`HRMS: the m/z printed is that of ${fill.label}, but the formula printed, ${shownFormula(d.ion)}, is not: check it.`];
      c.warnings = [...c.warnings, ...d.warnings];
    }
    setSuggestion(hrms, 'adduct', null);
    return;
  }
  delete hrms.adduct;
  delete hrms.formula;
  setSuggestion(hrms, 'adduct', { why, readings: ask, ...(isAgainst || (ask.length === 1 && RARE.has(ask[0].set.adduct)) ? { doubtful: true } : {}), source: { text: d.text, mark: d.mark, ...(from.file ? { file: from.file } : {}), ...(c.page ? { page: c.page } : {}) } });
  d.warnings = [`HRMS adduct: ${why[0].toLowerCase()}${why.slice(1)}, so it is left empty. Review Suggestions asks about it after the import.`];
  c.warnings = [...c.warnings, ...d.warnings];
}

/** One line of what helps to decide, and whether it speaks for the reading (null: what couldn't be checked). */
export interface Check { isFor: boolean | null; text: string }

/** What the structure and the found mass say of each reading. */
export function readingChecks(facts: MolFacts | null, hrms: Record<string, unknown>, readings: readonly Reading[]): Check[] {
  const found = Number(partText(hrms.found));
  const each = readings.map((r) => {
    const info = infoOfReading(r);
    return { r, info, mz: (info && mzOf(info, r.set.adduct)?.toFixed(4)) ?? '' };
  });
  const drawn: Check[] = facts?.info ? each.flatMap(({ r, info }) => (info ? [{ isFor: isDrawn(r, facts), text: `${r.label}: M, ${shownFormula(formulaOf(info))}, is ${isDrawn(r, facts) ? '' : 'not '}the structure on the page` }] : [])) : [{ isFor: null, text: 'No structure to check M against' }];
  // (the readings of one ion have one mass: said once, as it can't tell them apart)
  const masses = [...new Set(each.map((x) => x.mz).filter(Boolean))];
  const mass = !(found > 0) ? [] : masses.map((first): Check => {
    // (of its main isotope peaks, the one nearest)
    const at = each.find((x) => x.mz === first)!, mz = peaksOf(at.info!, at.r.set.adduct).reduce((a, b) => (Math.abs(b - found) < Math.abs(a - found) ? b : a)).toFixed(4);
    const ppm = chem.ppmError(found, Number(mz)), who = masses.length > 1 ? each.filter((x) => x.mz === first).map((x) => x.r.label).join(' and ') : each.length > 1 ? 'Every reading' : each[0].r.label;
    return { isFor: Math.abs(ppm) <= 10, text: `${who} gives m/z ${mz}; found is ${ppm < 0 ? '−' : '+'}${Math.abs(ppm).toFixed(1)} ppm` };
  });
  return [...drawn, ...mass];
}

/** An HRMS value with its adduct decided: the M formula a reading filled in is left out when the structure gives the same one, so that it follows the structure. */
export function withoutKnownFormula(facts: MolFacts | null, hrms: Record<string, unknown>): Record<string, unknown> {
  const typed = quiet(() => chem.parseMFormulaAndCharge(partText(hrms.formula))), own = facts && quiet(() => hrmsSpecies(facts, { ...hrms, formula: '' }));
  if (!typed || !own || own.info.charge !== typed[1] || !chem.sameFormula(own.info.counts, typed[0])) return hrms;
  const { formula: _formula, ...rest } = hrms;
  return rest;
}
