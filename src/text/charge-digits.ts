// Raise Charge Digits (F8a; the maintainer's answer to F2 Needs Owner "formula charges"): formula style lowers
// every number, as ChemDraw does, so Fe3+ shows as Fe₃⁺ and SO42- as SO₄₂⁻; text alone can't always
// tell a count from a charge. This command, run on selected text, raises the charge's digits before
// a final + or − sign the way chemists write the ion (Fe³⁺, SO₄²⁻), and the sign with them.
//
// How the digits right before a final sign are read (IUPAC Red Book 2005, IR-3.4 and IR-4.4.2.2:
// the charge goes after the formula as a right superscript, its number before its sign, and a
// count of 1 or a charge of 1 is not written; a charge's digit is never 0):
// - after a closing square bracket: all of them are the charge, the bracket closing the formula
//   ([Fe(CN)6]4- → [Fe(CN)₆]⁴⁻, [Co(NH3)6]3+, [M+10H]10+);
// - two or more digits after an element or a ")": the last one is the charge and the rest the
//   count before it (SO42- → SO₄²⁻, PO43-, Cr2O72-, S2O82-, Hg22+, B12H122-, Fe(CN)63-);
//   if that last digit is 0 it is all count and nothing is raised (C60-); two digits starting with 1
//   are all count too, a count of 1 never being written (C22H28NaO12+ has 12 O and a charge of 1,
//   B12H12-); if the last digit is 1 it is left
//   and said why, a charge of 1 having no digit (C12H22O11+ is a count of 11) though NO31- may be
//   typed for nitrate, NO₃⁻, with a charge digit of 1; carbon alone with two
//   digits can't be told either (C78+ is the fullerene cation C₇₈⁺; C22- is acetylide C₂²⁻, which
//   is raised), so all but C22- are left and said why;
// - one digit after a formula of two or more elements, or after a ")": it is the count of what
//   comes before it and the charge is 1, so nothing is raised (NH4+, BF4-, PF6-, NO3-, ClO4-,
//   HSO4-, H2PO4-, MnO4-, CH3+, NBu4+);
// - one digit after a lone metal: the charge, a metal atom having no count in a simple ion
//   (Fe3+ → Fe³⁺, Ca2+, Al3+, Cu2+);
// - one digit after a lone non-metal: it can't tell (N3- is nitride N³⁻ or azide N₃⁻, O2- oxide
//   O²⁻ or superoxide O₂⁻, I3- triiodide I₃⁻), so it leaves it and says why (chargeNote);
// - one digit and a + after a metal and one O: it can't tell either (VO2+ is vanadyl VO²⁺ or
//   dioxovanadium VO₂⁺, TiO2+), so the same (an anion such as MnO4- keeps its count).
// - one digit after one group in brackets on its own: the same ((SO4)2-: two of it, or its charge).
// Nothing else in the text changes. A sign counts as final when no letter or digit follows it
// (Red-Al and the ranges of C8-12 are left alone).

import type { FixEdit } from './chemtext';
import { elementNumber } from '../chem/elements';
import { FORMULA_GROUP_NAMES, formulaSymbols } from '../chem/r-numbers';

/** The non-metals (and metalloids that form anions), whose lone-digit ions are ambiguous. */
export const NON_METALS: ReadonlySet<string> = new Set(['H', 'D', 'T', 'He', 'B', 'C', 'N', 'O', 'F', 'Ne', 'Si', 'P', 'S', 'Cl', 'Ar', 'As', 'Se', 'Br', 'Kr', 'Te', 'I', 'Xe', 'At', 'Rn']);

/** The most ions left as typed that the message names. */
const MOST_NAMED = 5;

/** Why the last run left an ion as it was ('' when it left none): for the status bar. */
export const chargeNote = { text: '' };

/** Atoms of which a formula has many, as an organic one does: the 25 of C12F25- counts them all. */
const MANY: ReadonlySet<string> = new Set(['H', 'D', 'F', 'Cl', 'Br', 'I']);

/** Ligands that take a negative charge each, with their count: a ring such as Cp, those that bridge two metals, others of one charge, and those of two. */
const RINGS = /(?:Cp|C5H5|C5Me5|allyl|C3H5)\*?\)?(\d*)/g;
const BRIDGES = /(?:Cl|Br|I(?![a-z])|O(?:H|Me|Et|iPr|tBu|Ac|Piv|Tf|Bz)(?![a-z]))\)?(\d*)/g;
const SINGLY = /(?:F(?![a-z])|N3|NO2|NCS|SCN|CN(?![A-Za-z])|S(?:H|Me|Et|Ph|tBu)(?![a-z])|\((?:acac|ppy)(?=\)))\)?(\d*)/g;
const DOUBLY = /(?:C2O4|SO4|CO3|CrO4|\((?:ox|cat|mnt)(?=\)))\)?(\d*)/g;
/** Symbols that are most often part of a group's name in a formula (OAc, iPr, OTs). */
const IN_GROUPS: ReadonlySet<string> = new Set(['Ac', 'Pr', 'Ts']);

/**
 * Whether a bracket's formula is half of a metal dimer rather than a dianion, as in [Rh(cod)Cl]2, [Ir(cod)(OMe)]2 and
 * [Cp*RhCl2]2: a metal with one ring ligand, or with one or two of a group that bridges two metals. The charges of its
 * ligands tell it from a dianion: with four or more ([PtCl2Br2]2-, [PtCl2(ox)]2-, [Cp2TiCl2]2-), or three and no other ligand
 * ([CuCl2I]2-), it is the ion of a metal in a usual oxidation state, and with fewer the ion's metal would be at +1 or less.
 */
export function dimerUnit(formula: string): boolean {
  if (![...formula.matchAll(/[A-Z][a-z]?/g)].some(([x]) => elementNumber(x) !== undefined && !NON_METALS.has(x) && !IN_GROUPS.has(x))) return false;
  const counts = (re: RegExp) => [...formula.matchAll(re)].map((m) => Number(m[1] || 1)), sum = (l: number[]) => l.reduce((a, b) => a + b, 0);
  const rings = sum(counts(RINGS)), bridges = counts(BRIDGES);
  if (rings === 1 || formula.includes('cymene')) return true;
  if (!rings && !bridges.some((n) => n <= 2)) return false;
  const charges = rings + sum(bridges) + sum(counts(SINGLY)) + 2 * sum(counts(DOUBLY));
  if (charges !== 3) return charges < 3;
  // (what is left is the metal alone, with no other ligand; [Ir(ppy)2Cl]2 is a dimer)
  return /\((?:acac|ppy)\)/.test(formula) || !/^\[?[A-Z][a-z]?\d?[\](]*\d*$/.test([BRIDGES, SINGLY, DOUBLY].reduce((t, re) => t.replace(re, ''), formula));
}

/** The bracket that closes just before `end` in `text`, whole: the [Cp*Fe] of [Cp*Fe]2- (looked for 200 characters back at most). */
function bracketBefore(text: string, end: number): string {
  let i = end - 1, depth = 0;
  do { if (text[i] === ']') depth++; else if (text[i] === '[') depth--; } while (depth > 0 && --i > end - 200 && i >= 0);
  return text.slice(Math.max(0, i), end);
}

/**
 * The places of the digits and signs of the charges in `text` that are raised without being asked for
 * (labels of schemes and diagrams, converted ink): what Raise Charge Digits raises, less what is as
 * likely something else. Those are a bond or an arrow after a count (Fe2-μ-OH, Co2-(CO)8, [Rh(cod)Cl]2-(BINAP), TS23->INT23),
 * and a count of two digits of a cluster or an organic group (Au25-, Au38(SR)24-, C12F25-). What is in
 * brackets after a whole ion, (aq.), (0.1 M) or (H2O), is no bond: only a lone metal's count and a hyphen has one there.
 */
export function sureCharges(text: string): Set<number> {
  const out = new Set<number>(), said = chargeNote.text;
  // (a number before an ion counts it, 2Fe3+, and the bracket round one ion is no part of it, (Fe3+))
  const t = text.replace(/(^|[\s(+,;/])(\d+)(?=[A-Z[(])/g, (_, before: string, n: string) => before + ' '.repeat(n.length)).replace(/\((?=[A-Za-z0-9]{1,40}[+\-−][),;/])/g, ' ');
  const edits = chargeDigitEdits(t, () => false);
  chargeNote.text = said;
  let run: number[] = [];
  for (const { start: i } of edits) {
    run.push(i);
    if (/\d/.test(t[i])) continue;
    const ion = run;
    run = [];
    let from = i, word = i;
    while (from > 0 && /\d/.test(t[from - 1])) from--;
    for (word = from; word > 0 && /[A-Za-z0-9()[\]]/.test(t[word - 1]);) word--;
    const formula = t.slice(word, from), symbols = formulaSymbols(formula) ?? [], last = symbols[symbols.length - 1], count = t.slice(from, i);
    // (TS23- and INT23-: the number of a transition state or an intermediate, not tritium's)
    if (symbols.includes('T')) continue;
    // (a plus is never a bond)
    const next = t.slice(i + 1, i + 3);
    if (t[i] !== '+' && (/^(?:>|\(?[\u0370-\u03ff\u00b5])/.test(next) || (count.length === 1 && !formula.endsWith(']') && /^(?:\[|\([A-Z[])/.test(next)))) continue;
    // (nor is the 2 of a metal dimer with a dash after it, [Rh(cod)Cl]2-(BINAP), as in the text over arrows)
    if (t[i] !== '+' && /^[24]$/.test(count) && t[from - 1] === ']' && dimerUnit(bracketBefore(t, from))) continue;
    if (count.length >= 2 && !formula.endsWith(']')) {
      // (of one element, only what is always written so: Hg22+, and the likes of O22-, S42- and C22-; Au25-, Bi95+ and P25- can't be told)
      if (elementNumber(formula) !== undefined && !(formula === 'Hg' ? count === '22' : NON_METALS.has(formula) && formula !== 'B' && count.length === 2 && count[1] === '2')) continue;
      if (count.length === 2 && symbols.length > 1 && ((symbols.includes('C') && MANY.has(last)) || (formula.endsWith(')') && /[a-z]\d{2}/.test(formula)))) continue;
    }
    for (const k of ion) out.add(k);
  }
  return out;
}

/**
 * The changes Raise Charge Digits makes to `text` between `from` and `to`: each charge's digits and
 * sign raised, where `isUp(i)` says whether character i already sits raised (it is then left as it
 * is). Sets chargeNote to the reason when it leaves an ion it can't read.
 */
export function chargeDigitEdits(text: string, isUp: (i: number) => boolean, from = 0, to = text.length): FixEdit[] {
  const out: FixEdit[] = [];
  const unsure: string[] = [];
  chargeNote.text = '';
  const raise = (i: number) => { if (!isUp(i)) out.push({ start: i, end: i + 1, pos: 'sup' }); };
  for (const m of text.matchAll(/(\d+)([+\-−])(?![A-Za-z0-9])/g)) {
    const at = m.index!, digits = m[1];
    const sign = at + digits.length;
    if (sign < from || sign >= to) continue;
    const prev = text[at - 1];
    if (prev === undefined) continue;
    let n = 0;
    if (prev === ']') n = digits.length;
    else if (prev === ')' || /[A-Za-z]/.test(prev)) {
      // the formula before the digits: back to a space or the start of the text
      let s = at;
      while (s > 0 && /[A-Za-z0-9()[\]]/.test(text[s - 1])) s--;
      const formula = text.slice(s, at);
      const symbols = formulaSymbols(formula);
      if (!symbols?.length || symbols.some((x) => elementNumber(x) === undefined && x !== 'Py' && !FORMULA_GROUP_NAMES.includes(x))) continue;
      if (digits.length >= 2) {
        // carbon clusters/fullerenes (C78+, C84+) and C/H/D/T organic ions (C12H25+, C6H13+)
        // commonly have multi-digit counts; only acetylide C22- is raised automatically
        if (symbols.every((x) => x === 'C' || x === 'H' || x === 'D' || x === 'T') && !(formula === 'C' && digits === '22' && m[2] !== '+')) {
          unsure.push(formula + digits + m[2]);
          continue;
        }
        // (a last digit of 1: by the Red Book part of the count, a charge of 1 not being written, so
        // C12H22O11+ is a count of 11 and a charge of 1; but NO31- may be typed meaning a charge of
        // 1-, so it is left as typed and said, not raised)
        if (digits.endsWith('1')) { unsure.push(formula + digits + m[2]); continue; }
        // (12 to 19: the 1 can't be a count on its own, so both digits are the count and the charge is 1)
        n = digits.length === 2 && digits[0] === '1' ? 0 : 1;
      }
      // (a metal and one O with a lone digit and a + sign: an oxo cation, VO²⁺ or VO₂⁺, TiO²⁺ or TiO₂⁺)
      else if (m[2] === '+' && symbols.length === 2 && formula === symbols.join('') && symbols[1] === 'O' && !NON_METALS.has(symbols[0])) { unsure.push(formula + digits + m[2]); continue; }
      // (one group in brackets and nothing else, (SO4)2-: two of it, or its charge)
      else if (/^\([^()]*\)$/.test(formula) && symbols.length > 1) { unsure.push(formula + digits + m[2]); continue; }
      else if (prev === ')' || symbols.length > 1 || formula !== symbols[0]) n = 0;
      // (nor a group alone, Boc2+ or Ph2+: no ion of one group has a charge of two, so the digit may count them)
      else if (NON_METALS.has(formula) || elementNumber(formula) === undefined) { unsure.push(formula + digits + m[2]); continue; }
      else n = 1;
    } else continue;
    if (n === 0 || /^0+$/.test(digits.slice(digits.length - n)) || digits[digits.length - n] === '0') continue;
    for (let i = sign - n; i < sign; i++) if (i >= from) raise(i);
    raise(sign);
  }
  // (each ion once, and only the first few by name: a paper's formulas can be hundreds)
  const kinds = [...new Set(unsure)];
  const named = kinds.length > MOST_NAMED ? `${kinds.slice(0, MOST_NAMED).join(', ')} and ${kinds.length - MOST_NAMED} more` : kinds.join(', ');
  if (unsure.length) chargeNote.text = `Left ${named} as typed: the digit could be a count or the charge. Raise it with Superscript if it is the charge.`;
  return out;
}
