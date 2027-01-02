// Which ion an HRMS line is about, when the line doesn't say. Import SI reads "calcd for C₈H₈Cl 139.0309"
// with no adduct: what else is known is asked first (the structure, else the name's, and the mass), and
// when that leaves one reading it is filled in. Only what it can't settle waits as a suggestion.

import * as chem from './chem';
import type { MolFacts, MolInfo } from './chem';
import { ChemError } from './chem';
import { hrmsSpecies } from './checks';
import { ADDUCT_TYPED_KEY, negativeEsi, negativeIonization, partText } from './fields';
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
  /** The ion's formula was printed with its charge, so the usual reading ([M+H]⁺) was taken: it still needs the structure or the name to bear it out. */
  isUsual?: boolean;
  /** The structure or the name settled it. */
  isSettled?: boolean;
  /** What the ion could be by itself, "a quaternary ammonium ion", when its formula allows one. */
  quaternary?: string;
  /** The metal that either the adduct or the compound holds. */
  metal?: string;
  /** (from a PDF) a picture of the line (PNG), shown after the import and never saved. */
  picture?: Uint8Array;
}

/** The ions tried against the mass of a known compound; one with a charge as drawn is its own ion first. */
const POSITIVE = ['[M+H]+', '[M+Na]+', '[M+NH4]+', '[M+K]+', '[M+Li]+', '[M]+', '[M−H]+', '[M−H2O+H]+', '[M+2H]2+', '[2M+H]+', '[2M+Na]+', '[M−Cl]+', '[M−Br]+', '[M−I]+'];
const NEGATIVE = ['[M−H]−', '[M+Cl]−', '[M+HCOO]−', '[M+CH3COO]−', '[M]−', '[M−2H]2−', '[2M−H]−'];

const ownIon = (info: MolInfo): string => `[M]${Math.abs(info.charge) > 1 ? Math.abs(info.charge) : ''}${info.charge < 0 ? '−' : '+'}`;
/** A formula for M as the M formula box takes it, with its charge: "C16H36N+". */
function formulaOf(info: MolInfo): string {
  const n = Math.abs(info.charge), digits = n > 1 ? '⁰¹²³⁴⁵⁶⁷⁸⁹'[n] ?? '' : '';
  return chem.hillFormula(info.counts) + (!n ? '' : n === 1 ? (info.charge > 0 ? '+' : '-') : digits + (info.charge > 0 ? '⁺' : '⁻'));
}
const shownFormula = (f: string): string => f.replace(/(\[\d+)|\d/g, (d, label?: string) => (label ? d : String.fromCharCode(0x2080 + Number(d)))).replace(/\+$/, '⁺').replace(/-$/, '⁻');

const quiet = <T>(f: () => T): T | null => { try { return f(); } catch (e) { if (e instanceof ChemError) return null; throw e; } };

/** How far a calculated m/z may be from the one printed: its last digit, and an electron's mass that writers leave in. */
const printedWithin = (t: string): number => 0.0006 + 0.6 * 10 ** -(t.split('.')[1]?.length ?? 0);

/** The usual ions of `of` that have the printed mass. */
function byMass(of: (adduct: string) => MolInfo | null, d: AdductDoubt, hrms: Record<string, unknown>): Reading[] {
  const found = partText(hrms.found), mz = Number(d.calcd || found), ionization = partText(hrms.ionization);
  if (!(mz > 0)) return [];
  const within = d.calcd ? printedWithin(d.calcd) : mz * 10e-6;
  const fits = (adduct: string): Reading | null => {
    const info = of(adduct), got = info && quiet(() => chem.ionMz(info, adduct));
    return got && Math.abs(got.mz - mz) <= within ? { label: chem.adductDisplay(adduct), set: { adduct, formula: formulaOf(info) } } : null;
  };
  const drawn = of('');
  if (drawn?.charge) { const own = fits(ownIon(drawn)); if (own) return [own]; }
  const isNegative = d.sign ? d.sign < 0 : negativeEsi(ionization) || negativeIonization(ionization);
  return (isNegative ? NEGATIVE : POSITIVE).map(fits).filter((r): r is Reading => !!r);
}

/** Whether a reading's M is the structure, whole or one of its pieces. */
function isDrawn(r: Reading, facts: MolFacts): boolean {
  const m = quiet(() => chem.parseMFormulaAndCharge(r.set.formula ?? ''));
  return !!m && [facts.info, ...facts.pieces.map((p) => p.info)].some((i) => !!i && i.charge === m[1] && chem.sameFormula(i.counts, m[0]));
}

const METAL_NAMES: Record<string, RegExp> = { Na: /sodi|natri|\bNa\b/i, K: /potass|kali|\bK\b/i, Li: /lithi|\bLi\b/i };

/** The one reading the evidence leaves, or the ones it can't tell apart. */
function weigh(c: ImportedCompound, d: AdductDoubt, facts: MolFacts | null): Reading | Reading[] {
  const hrms = c.values.hrms as Record<string, unknown>;
  if (facts?.info) {
    const drawn = d.readings.filter((r) => isDrawn(r, facts));
    if (drawn.length === 1) return drawn[0];
    if (!drawn.length) {
      const got = byMass((adduct) => quiet(() => hrmsSpecies(facts, { adduct }))?.info ?? null, d, hrms);
      if (got.length === 1) return got[0];
      if (got.length) return got;
    }
  }
  // (a compound whose name has no sodium in it took the sodium on in the spectrometer)
  if (d.metal && c.name.trim() && !METAL_NAMES[d.metal]?.test(c.name)) return d.readings[0];
  if (d.readings.length || !d.ion) return d.readings;
  // the formula printed: M's own when a usual ion of it has the mass, else the ion's
  const counts = quiet(() => chem.labeledFormula(d.ion));
  if (!counts) return [];
  const m = chem.infoFromCounts(counts), got = byMass(() => m, d, hrms);
  if (got.length !== 1) return got;
  const own = got[0].set.adduct;
  if (!/^\[M\][+−]$/.test(own)) return got[0];
  const sign = own.endsWith('−') ? -1 : 1, h = (counts.get('H') ?? 0) - sign, ion = chem.hillFormula(counts);
  if (h < 0) return [];
  const neutral = new Map(counts);
  if (h) neutral.set('H', h); else neutral.delete('H');
  const proton = sign < 0 ? '[M−H]−' : '[M+H]+', f = chem.hillFormula(neutral);
  return [
    { label: chem.adductDisplay(proton), note: `M is ${shownFormula(f)}`, set: { adduct: proton, formula: f } },
    // (any other ion that is the compound itself is rare: it can be typed)
    ...(d.quaternary && sign > 0 ? [{ label: chem.adductDisplay(own), note: `M is ${d.quaternary}, ${shownFormula(ion + '+')}`, set: { adduct: own, formula: ion + '+' } }] : []),
  ];
}

/**
 * Settle an imported compound's HRMS adduct from `facts` (its structure's, or with `isName` its name's), or
 * leave its box empty with a suggestion. Called again when more is known; an adduct typed meanwhile stands.
 */
export function settleAdduct(c: ImportedCompound, facts: MolFacts | null, from: { file?: string; isName?: boolean } = {}): void {
  const d = c.adduct_doubt, hrms = c.values.hrms as Record<string, unknown> | undefined;
  if (!d || !hrms) return;
  if (partText(hrms.adduct).trim() && hrms[ADDUCT_TYPED_KEY] === true) { setSuggestion(hrms, 'adduct', null); c.adduct_doubt = undefined; return; }
  // (settled before, and nothing new is known)
  if (d.isSettled && !facts?.info) return;
  const got = weigh(c, d, facts);
  const said = new Set(d.warnings);
  c.warnings = c.warnings.filter((w) => !said.has(w));
  d.warnings = [];
  if (!Array.isArray(got)) {
    hrms.adduct = got.set.adduct;
    hrms.formula = got.set.formula ?? '';
    setSuggestion(hrms, 'adduct', null);
    // (kept: it may still meet the structure of the page it is merged into)
    d.isSettled = true;
    return;
  }
  delete hrms.adduct;
  delete hrms.formula;
  d.isSettled = false;
  const why = d.isUsual && facts?.info ? `The printed ion doesn’t fit the ${from.isName ? 'name' : 'structure'}` : d.why;
  setSuggestion(hrms, 'adduct', { why, readings: got, source: { text: d.text, mark: d.mark, ...(from.file ? { file: from.file } : {}), ...(c.page ? { page: c.page } : {}) } });
  d.warnings = [`HRMS adduct: ${why[0].toLowerCase()}${why.slice(1)}, so it is left empty. Review Suggestions asks about it after the import.`];
  c.warnings = [...c.warnings, ...d.warnings];
}

/** One line of what helps to decide, and whether it speaks for the reading (null: what couldn't be checked). */
export interface Check { isFor: boolean | null; text: string }

/** What the structure and the found mass say of each reading. */
export function readingChecks(facts: MolFacts | null, hrms: Record<string, unknown>, readings: readonly Reading[]): Check[] {
  const found = Number(partText(hrms.found));
  const each = readings.map((r) => {
    const m = quiet(() => chem.parseMFormulaAndCharge(r.set.formula ?? '')), info = m && chem.infoFromCounts(m[0], m[1]);
    return { r, info, mz: (info && quiet(() => chem.ionMz(info, r.set.adduct))?.mz.toFixed(4)) ?? '' };
  });
  const drawn: Check[] = facts?.info ? each.flatMap(({ r, info }) => (info ? [{ isFor: isDrawn(r, facts), text: `${r.label}: M, ${shownFormula(formulaOf(info))}, is ${isDrawn(r, facts) ? '' : 'not '}the structure on the page` }] : [])) : [{ isFor: null, text: 'No structure to check M against' }];
  // (the readings of one ion have one mass: said once, as it can't tell them apart)
  const masses = [...new Set(each.map((x) => x.mz).filter(Boolean))];
  const mass = !(found > 0) ? [] : masses.map((mz): Check => {
    const ppm = chem.ppmError(found, Number(mz)), who = masses.length > 1 ? each.filter((x) => x.mz === mz).map((x) => x.r.label).join(' and ') : each.length > 1 ? 'Every reading' : each[0].r.label;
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
