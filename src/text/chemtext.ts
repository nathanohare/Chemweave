// Recognising chemistry in text: formulas, deuterated solvents, nuclei before "NMR", numbers
// glued to their units and hyphens in number ranges. Used to format chemistry as it is typed
// and by the formatting check (blue underlines). Rewritten from SI Assistant's chemtext.py.

import { pushAll } from '../io/min-max';
import { trimEndWhere } from './space-runs';
import { ALKYL_MARKS, MARKS, PIN_MARK, markFormulaLetters } from './formula-marks';
import { guardedAt, notAfter, guarded } from '../regex-behind';
import { AFTER_NUCLEUS, NUCLEUS } from './nucleus';
import { formulaUnits } from '../chem/r-numbers';
import { bracketCharge, chargeDigitEdits, chargeNote, dimerUnit, ionsAsTyped, leftAsTyped, sureCharges } from './charge-digits';
import { descriptorLetters } from '../chem/stereo-descriptors';

// Element symbols: IUPAC Periodic Table of the Elements (https://iupac.org/what-we-do/periodic-table-of-elements/),
// plus D and T for the hydrogen isotopes. Pr is also propyl and Ac also acetyl:
// a word like Ac2O reads the same either way (Ac2O is acetic anhydride, not actinium oxide).
const ELEMENTS = ('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn '
  + 'Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce '
  + 'Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra '
  + 'Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr D T').split(' ');
const UNITS_READ = formulaUnits(ELEMENTS, ALKYL_MARKS);
// (one list with the R-number and label readers. TBS and TIPS need no entry: they read as the elements
// T, B, S and T, I, P, S; formulaUnits leaves out every name readable as a run of other units.)
// Ligands written in lower case: part of a formula inside brackets (Pd2(dba)3, Ni(cod)2,
// [Ir(cod)Cl]2); "pin" also straight after B (B2pin2).
const LIGANDS = ['dba', 'cod', 'nbd', 'bpy', 'bipy', 'dtbbpy', 'dtbpy', 'ppy', 'phen', 'py', 'acac',
  'pin', 'cat', 'dppf', 'dppe', 'dppp', 'dppb', 'tmeda', 'o-tol', 'p-tol'];
const BARE_LIGANDS = ['pin'];

const alternatives = (words: string[]) => [...words].sort((a, b) => b.length - a.length).join('|');

// one unit of a formula: an element, a group, or an alkyl group with an i/n/s/t in front
// (iPr2NEt, nBu4NI, tBu3P, N(iPr)2, Ti(OiPr)4)
// (the i, n, s or t that counts is marked first: see formula-marks.ts)
const UNIT = `(?:[${ALKYL_MARKS}]-?(?:Pr|Bu)|${UNITS_READ})`;
/** The subscript digits, as a character range: a count of a formula may be written with them already. */
const SUBSCRIPT_DIGITS = '\u2080-\u2089';
// A count in a formula, typed as a digit or already written as a subscript character (text pasted
// from a paper or a web page: CuSO₄·5H2O). Only the typed digits are offered for lowering.
const COUNT = `[0-9${SUBSCRIPT_DIGITS}]`;
const INNER = `(?:${alternatives(LIGANDS).replace(/\bpin\b/, `[p${PIN_MARK}]in`)}|${UNIT})`;
const PAREN = `\\((?:${INNER}${COUNT}*)+\\)${COUNT}*`;
// (a bracket around brackets, counted or not: PdCl2(P(o-tol)3)2, Pd(dppf)Cl2·CH2Cl2)
const NESTED = `\\((?:${INNER}${COUNT}*|${PAREN})+\\)${COUNT}*`;
const BRACKET = `\\[(?:${INNER}${COUNT}*|${NESTED})+\\]${COUNT}*`;
const ITEM = `(?:${UNIT}${COUNT}*|(?:${alternatives(BARE_LIGANDS).replace('p', PIN_MARK)})${COUNT}*|${NESTED}|${BRACKET})`;

// Words that look like formulas but are not: SN1/SN2 mechanisms, transition states, IC50
// values, photosystems, optical density, supplementary labels, protein and cell-line names.
const EXCEPTION_WORDS = /S[NE][12]|TS\d+|IC\d+|CC\d+|[IL]D\d+|PS[12]|OD\d+|SI\d+|NIH3T3|COVID\d*|HCT\d+|HT\d+|PC\d+|PI3K\w*|CDK\d+|CDC\d+|CYP\w+|CB\d+|P2[XY]\d+|INT\d+|HSP\d+|NS\d+|HIV\d*|NK\d+|SH[23]|PDK\d+|CK\d+|TBK\d+|U2OS|UV\d*|Ho2C|H\d{1,2}N1|H3N2|H7N9|B16F\d+/;
// (U2OS, UV\d* and Ho2C: read as elements once U, V and Ho became elements: the U2OS cell line, UV
// lamps and UV wavelengths (UV254), and HO2C (the carboxyl group) written with a lower-case o; H1N1, H5N1, H3N2
// and H7N9, strains of influenza (others, H2N2, can be formulas); the B16F10 cell line;
// names such as HAdV5 and TrCP1, readable as Ad and Tr with elements, are told apart by formulaUnits)
const FORMULA_EXCEPTIONS = EXCEPTION_WORDS.source;

/** Is this whole word one of those (SN2, IC50, HCT116), so not a formula whatever its letters? */
export function isFormulaException(word: string): boolean {
  const m = EXCEPTION_WORDS.exec(word);
  return !!m && m.index === 0 && m[0].length === word.length;
}
// Molecules of one element. Their names are also atom labels ("1H, H2", "N2-alkylation"), so
// they count as formulas only in context: halogens and ozone unless next to a dash, the
// others only when the words around them show the gas ("under N2", "H2 (1 atm)").
const ALWAYS_MOLECULES = ['Cl2', 'Br2', 'I2', 'O3'];
const CONTEXT_MOLECULES = ['H2', 'D2', 'N2', 'O2', 'F2'];
const SINGLE_ELEMENT = [...ALWAYS_MOLECULES, ...CONTEXT_MOLECULES];
const MOLECULE_BEFORE = new Set(('under atmosphere balloon atm bar psi purged flushed backfilled sparged bubbled degassed '
  + 'evacuated dry anhydrous gaseous liquid pressurized pressure stream flow filled charged '
  + 'saturated excess hydrogenated hydrogenation').split(' '));
const MOLECULE_BRIDGE = new Set(['of', 'with', 'a', 'an', 'the']);
const MOLECULE_AFTER = new Set(('gas atmosphere atmospheres balloon atm bar psi mpa kpa torr pressure stream flow line '
  + 'inlet purge uptake evolution sparging bubbling manifold').split(' '));
const MOLECULE_HYPHEN = new Set(['filled', 'free', 'saturated', 'purged', 'flushed', 'atmosphere', 'sparged']);

// A formula-like word: two or more units with a digit after one of them (CDCl3, Na2SO4,
// Pd(PPh3)4, [Ir(cod)Cl]2), or a molecule of one element (checked in context).
const FORMULA = notAfter(new RegExp(
  '(?=\\S{1,100}(?!\\S))'
  + `(?!(?:${FORMULA_EXCEPTIONS})(?![A-Za-z0-9${MARKS}]))`
  + `(?:(?=[A-Za-z${MARKS}()\\[\\]-]*${COUNT})(?:${ITEM}{2,}`
  + `|\\[(?:${INNER}${COUNT}*|${PAREN}){2,}\\]${COUNT}*${ITEM}*)`
  // oxalyl chloride, the one reagent that is a group counted in brackets and no more: any other, (VOCs)4, may be a word with the number of a reference
  + '|\\(COCl\\)2'
  + `|(?:${SINGLE_ELEMENT.join('|')}))`
  + `(?![A-Za-z0-9${SUBSCRIPT_DIGITS}${MARKS}])`, 'g'), /[A-Za-z0-9\uFDD0-\uFDD4]/);

/** A word in any capitals, as a regex (JavaScript has no inline (?i:) everywhere yet). */
const anyCase = (w: string) => w.replace(/[A-Za-z]/g, (c) => `[${c.toLowerCase()}${c.toUpperCase()}]`);
const DEUTERATED_NAMES = 'DMSO|DMF|acetone|THF|toluene|benzene|methanol|MeOH|MeOD|MeCN|acetonitrile|pyridine|DCM|'
  + 'dichloromethane|chloroform|dioxane|cyclohexane|nitromethane|EtOH|ethanol|AcOH|acetic acid';
const NAMES_ANY_CASE = DEUTERATED_NAMES.split('|').map(anyCase).join('|');
// "DMSO-d6", "methanol-d4", "chloroform-d" (no digits): group 1 the name, group 2 the digits
// (no digits only for chloroform-d); the hyphen may be Word's non-breaking hyphen (U+2011), U+2010 or an en dash
const CHLOROFORM_D = /[cC][hH][lL][oO][rR][oO][fF][oO][rR][mM][-\u2010\u2011\u2013]d$/;
const DEUTERATED = guarded(new RegExp(`\\b(${NAMES_ANY_CASE})[-\u2010\u2011\u2013]d(\\d+|)(?![A-Za-z0-9])`, 'g'),
  (m) => m[2] !== '' || CHLOROFORM_D.test(m[0]));
// the same the other way round: "d6-DMSO"
const DEUTERATED_PREFIX = notAfter(new RegExp(`d(\\d+)[-\u2010\u2011\u2013](?=(?:${NAMES_ANY_CASE})\\b)`, 'g'), /[A-Za-z0-9]/);
/** The D or d and its count in "[D6]DMSO", "DMSO(d6)" and "DMSO (d6)", as other journals and people write them. */
const DEUTERATED_NAME_SET: ReadonlySet<string> = new Set(DEUTERATED_NAMES.toLowerCase().split('|'));
function deuteratedBrackets(text: string): (Found & { /** Where the solvent's name starts, or for the first form ends. */ name: number })[] {
  const out: ReturnType<typeof deuteratedBrackets> = [];
  for (const m of text.matchAll(/\[(D\d{1,3})\]([A-Za-z]{1,20}(?: acid)?)(?![A-Za-z0-9])|\b([A-Za-z]{1,20}(?: acid)?) ?\((d\d{1,3})\)/g)) {
    const label = m[1] ?? m[4], start = m.index! + (m[1] ? 1 : m[0].length - label.length - 1);
    if (DEUTERATED_NAME_SET.has((m[2] ?? m[3]).toLowerCase())) out.push({ start, end: start + label.length, text: label, name: m[1] ? m.index! + m[0].length : m.index! });
  }
  return out;
}
export const SOLVENT_FORMULAS = ['CDCl3', 'CD2Cl2', 'CD3OD', 'CD3CN', 'C6D6', 'D2O', 'CD3SOCD3'];
const RANGE_CHAIN = /\d[\d.]*(?:-\d[\d.]*)+/g;

/** Units written after a number with a space (ACS: "1.2 mmol", "8.0 Hz", "25 °C"). */
export const UNITS = ['mmol', 'µmol', 'μmol', 'nmol', 'mol', 'mg', 'µg', 'μg', 'kg', 'mL', 'µL', 'μL', 'nL',
  'mM', 'µM', 'μM', 'nM', 'Hz', 'kHz', 'MHz', 'GHz', 'min', 'nm', 'cm', 'mm', 'µm', 'μm',
  '°C', 'equiv', 'ppm', 'psi', 'mbar', 'bar', 'atm', 'Torr', 'kcal', 'kJ', 'wt%', 'mol%'];
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\%]/g, '\\$&');
const LONG_UNITS = [...UNITS].sort((a, b) => b.length - a.length).map(esc).join('|');
const GLUED_UNITS = [
  notAfter(new RegExp(`(\\d+(?:\\.\\d+)?)(${LONG_UNITS})(?![A-Za-z%])`, 'g'), /[\w.,]/),
  notAfter(/(\d+\.\d+)([ghs])(?![A-Za-z%])/g, /[\w.,]/),
  notAfter(/(\d+(?:\.\d+)?)([LMK])(?![A-Za-z%])/g, /[\w.,]/),
];
const UNIT_START = new RegExp(`^(?:${LONG_UNITS}|wt|[ghsLMK])(?![A-Za-z])`);
const URL = guardedAt(/\S*?(?:https?:\/\/|www\.|doi\.org|doi:)\S*|\b10\.\d{4,}\/\S+/gi,
  (at, s) => at === 0 || /\s/.test(s[at - 1]) || s.startsWith('10.', at));

const DASHES = "-–—‐'′’";

/** Is the one-element word text[start..end] (N2, Cl2…) the molecule here, not an atom label? */
function molecule(text: string, start: number, end: number): boolean {
  const word = text.slice(start, end);
  const after = text.slice(end, end + 30);
  const hy = /^-([A-Za-z]+)/.exec(after);
  if (hy && MOLECULE_HYPHEN.has(hy[1].toLowerCase())) return true; // "N2-filled glovebox"
  if ((after && DASHES.includes(after[0])) || (start > 0 && DASHES.includes(text[start - 1]))) return false;
  if (ALWAYS_MOLECULES.includes(word)) return true;
  let before = text.slice(Math.max(0, start - 50), start);
  for (let k = 0; k < 3; k++) {
    // "under N2", "purged with N2", "under an atmosphere of N2"
    const m = /([A-Za-z]+)[\s(]*$/.exec(before);
    if (!m) break;
    const prev = m[1].toLowerCase();
    if (MOLECULE_BEFORE.has(prev)) return true;
    if (!MOLECULE_BRIDGE.has(prev)) break;
    before = before.slice(0, m.index);
  }
  const m = /^\s*\(?\s*(?:\d+(?:\.\d+)?\s*)?([A-Za-z]+)/.exec(after);
  return !!m && MOLECULE_AFTER.has(m[1].toLowerCase());
}

export interface Found { start: number; end: number; text: string }

/** The formulas in a text, with the context rules applied. Words in `leave` (lower case) are skipped. */
export function formulaMatches(text: string, leave: ReadonlySet<string> = new Set()): Found[] {
  const out: Found[] = [];
  // (the 5 of CuSO4·5H2O counts the water after it: no part of a word)
  const words = text.replace(/([A-Za-z\d\u2080-\u2089)\]][·⋅•])(\d{1,3}(?:\.\d{1,3})?)(?=[A-Z])/g, (_, before: string, n: string) => before + ' '.repeat(n.length))
    // (a digit typed on the line where a count is already written as a subscript character is no part
    // of the formula: it is the charge of a pasted ion, SO₄2-, or a number that lost its place, and
    // it is left as it was written. The same for the digits that end such a word before a sign, B₁₂H122-)
    .replace(/([\u2080-\u2089])(\d{1,3})/g, (_, sub: string, n: string) => sub + ' '.repeat(n.length))
    .replace(/([\u2080-\u2089][A-Za-z]{1,20})(\d{1,3})(?=[+\-−–](?![A-Za-z0-9]))/g, (_, before: string, n: string) => before + ' '.repeat(n.length));
  for (const m of markFormulaLetters(words, true).matchAll(FORMULA)) {
    const word = text.slice(m.index, m.index! + m[0].length);
    const start = m.index!;
    if (leave.has(word.toLowerCase())) continue;
    if (/[DT]\d{3}/.test(word)) continue; // OD600, HCT116
    // the same word is no formula in brackets either, nor with its digits already written as
    // subscript characters: [H1N1], (B16F10), IC₅₀
    const bare = word.replace(/[₀-₉]/g, (c) => String(c.charCodeAt(0) - 0x2080)).replace(/^[([](.*)[)\]]$/, '$1');
    if (bare !== word && isFormulaException(bare)) continue;
    if (SINGLE_ELEMENT.includes(word) && !molecule(text, start, start + word.length)) continue;
    out.push({ start, end: start + word.length, text: word });
  }
  return out;
}

/**
 * The formulas in chemistry written at an arrow or on its own (K2CO3, 80-90 °C, H2), rather than in a
 * paragraph: a word that is only H2, O2 or N2 is the gas, and a number before a formula (2 H2O, 2H2O,
 * CuSO4·5H2O) counts it. One group counted in brackets, (COCl)2, and the d6 of DMSO-d6 are formulas too.
 */
export function drawnFormulas(text: string): Found[] {
  const t = text.replace(/(^|[\s(·⋅•])(\d+)(?=[A-Z[(])/g, (_, before: string, n: string) => before + ' '.repeat(n.length));
  const gases = [...t.matchAll(/(^|[\s(,/])([HDNOF]2)(?![^\s),;/])/g)].map((m) => ({ start: m.index! + m[1].length, end: m.index! + m[0].length, text: m[2] }));
  // (a formula of its own: "(2)" and "(R)2" are none, and the 2 of (SO4)2- may be its charge)
  const counted = [...t.matchAll(/(^|[\s,/·(["“).:\-–])(\((?:[A-Z][a-z]?\d*){2,}\)\d+)(?![A-Za-z0-9(]|[+\-−–](?![A-Za-z0-9]))/g)].map((m) => ({ start: m.index! + m[1].length, end: m.index! + m[0].length, text: m[2] }));
  const labels = [...t.matchAll(DEUTERATED), ...t.matchAll(DEUTERATED_PREFIX)].flatMap((m) => {
    const d = /d\d+/.exec(m[0]);
    return d ? [{ start: m.index! + d.index, end: m.index! + d.index + d[0].length, text: d[0] }] : [];
  });
  pushAll(labels, deuteratedBrackets(t));
  const apart = (all: Found[]) => (g: Found) => !all.some((f) => f.start < g.end && g.start < f.end);
  // (the longer of two at one place: (COCl)2 rather than its COCl, (NH4)2[PtCl6] rather than its (NH4)2)
  const words = formulaMatches(t), groups = counted.filter((g) => !words.some((f) => f.start <= g.start && f.end >= g.end));
  const found = [...groups, ...words.filter(apart(groups))];
  return [...found, ...[...gases, ...labels].filter(apart(found))].sort((a, b) => a.start - b.start);
}

/** Is this word on its own a formula whose digits should be subscripts? */
export function isFormula(word: string): boolean {
  return formulaMatches(word).some((m) => m.start === 0 && m.end === word.length);
}

/**
 * Whether one part of a core@shell word (Fe3O4@SiO2, Au@CeO2) is a formula, or ends in one
 * (γ-Fe2O3), closing brackets and punctuation after it apart; `elements`: or element symbols with
 * no number (Au, CdS).
 */
export function formulaPart(part: string, elements = false): boolean {
  const rest = (end: number): boolean => /^[.,;:!?)\]}"'”’»]*$/.test(part.slice(end));
  if (formulaMatches(part).some((m) => rest(m.end))) return true;
  const m = elements ? /^[([{]*((?:[A-Z][a-z]?)+)/.exec(part) : null;
  return !!m && rest(m[0].length) && m[1].match(/[A-Z][a-z]?/g)!.every((el) => ELEMENTS.includes(el));
}

/** A formula of an organic compound: carbon and hydrogen (but for hydrogen carbonate), or three carbons or more. */
const CARBON_FORMULA = /^(?!HCO3$)(?=.*C(?![a-z]))(?:.*H(?![a-z])|.*C(?:[3-9]|\d\d))/;

/**
 * Where an ion's charge is when a formula match is followed by a sign: the places of its digit
 * and of the sign (text/charge-digits.ts reads it, by the IUPAC rule: a sign no letter or digit
 * follows). Empty when there is none (C6H12-based, C6H12-1,2-diol, Fe2(SO4)3 with no sign).
 */
function chargeAfter(text: string, m: Found, look: (i: number) => CharLook): Set<number> {
  const sign = text[m.end];
  if (!sign || !/[+\-−–]/.test(sign)) return new Set();
  // (an en dash is a dash as often: a minus after an ion with no carbon chain in it, SO42–, not after a neutral compound, C42H70O35– or C12F25–(CH2)2OH)
  if (sign === '–' && (text[m.end + 1] === '(' || CARBON_FORMULA.test(text.slice(m.start, m.end)))) return new Set();
  const saved = chargeNote.text;
  const edits = chargeDigitEdits(text.slice(m.start, m.end + 2), () => false, 0, m.end - m.start + 1);
  chargeNote.text = saved;
  // already written as a charge (C12H₂₅⁻, C6H₁₂⁺: sign raised, digits before it lowered): the digits are the person's own count. Typing lowers every digit but never raises the sign, so a plain sign after lowered digits (SO₄₂-) still gets its Fix
  // (only what the run itself carries counts: formula style shows SO42- as SO₄₂⁻ with no choice made)
  const own = (i: number) => { const l = look(i); return l.derived ? 'base' : l.pos; };
  if (own(m.end) === 'sup' && edits.some((e) => own(e.start + m.start) === 'sub')) return new Set();
  // a charge the rule leaves to the person (NO31-: a count of 31, or NO₃ with a charge of 1-) that
  // they raised by hand, the sign and the digits before it: theirs, not lowered with the count
  if (!edits.length && own(m.end) === 'sup') {
    const raised = new Set<number>();
    for (let i = m.end - 1; i > m.start && /\d/.test(text[i]) && own(i) === 'sup'; i--) raised.add(i);
    if (raised.size) raised.add(m.end);
    return raised;
  }
  // (the 2 of a metal dimer before a dash, [Rh(cod)Cl]2- (R)-BINAP, is a count: as over an arrow, arrow-text.ts)
  if (sign !== '+' && /\]\d{1,2}$/.test(m.text) && own(m.end) !== 'sup' && !m.text.endsWith(']1') && dimerUnit(m.text.slice(m.text.lastIndexOf('[')))) return new Set();
  return new Set(edits.map((e) => e.start + m.start));
}

/** Positions of the digits of the formulas in a text (only the one ending at `end`, when given). */
export function formulaDigits(text: string, end?: number, leave?: ReadonlySet<string>): number[] {
  const out: number[] = [];
  for (const m of formulaMatches(text, leave)) {
    if (end !== undefined && m.end !== end) continue;
    for (let i = 0; i < m.text.length; i++) if (/\d/.test(m.text[i])) out.push(m.start + i);
  }
  return out;
}

/**
 * Hyphens in number ranges ("7.36-7.29", "1-3"). Left alone: chains with more than one hyphen
 * (CAS numbers, dates), numbers stuck to a word before them (C2-3) and numbers followed by
 * letters that are not a unit (6-31G).
 */
export function rangeHyphens(text: string): number[] {
  const out: number[] = [];
  for (const c of text.matchAll(RANGE_CHAIN)) {
    const start = c.index!, end = start + c[0].length;
    if ((c[0].match(/-/g) ?? []).length > 1) continue;
    if (/[A-Za-z][-–]?$|\d[-–]$/.test(text.slice(Math.max(0, start - 2), start))) continue;
    const rest = text.slice(end, end + 12);
    if (/^[-–]\d/.test(rest)) continue;
    if (/^\+*[A-Za-z]/.test(rest) && !UNIT_START.test(rest)) continue;
    out.push(text.indexOf('-', start));
  }
  return out;
}

// ------------------------------------------------------------------ the formatting check

/** How a character looks now, for the check: its position (base, sub, sup) and italics. */
export interface CharLook {
  pos: 'base' | 'sub' | 'sup';
  italic: boolean;
  /** The position comes from formula style (richtext formulaParts), not from the run's own subscript or superscript. */
  derived?: boolean;
}

/** One change a Fix makes to characters start..end: new text, and/or position and italics. */
/** A change to make in text: a style (pos 'base' puts characters back on the line) or new text. */
export interface FixEdit { start: number; end: number; pos?: 'sub' | 'sup' | 'base'; italic?: boolean; bold?: boolean; text?: string }

export type IssueKind = 'formula' | 'solvent' | 'unit' | 'range' | 'nucleus';
export const ISSUE_KINDS: readonly IssueKind[] = ['formula', 'solvent', 'nucleus', 'unit', 'range'];

export type ChemCheckRules = Record<IssueKind, boolean>;
export const DEFAULT_CHEM_CHECK_RULES: ChemCheckRules = {
  formula: true,
  solvent: true,
  nucleus: true,
  unit: true,
  range: true,
};

export interface AutoChemRules {
  formula: boolean;
  solvent: boolean;
  nucleus: boolean;
}
export const DEFAULT_AUTO_CHEM_RULES: AutoChemRules = {
  formula: true,
  solvent: true,
  nucleus: true,
};

export interface Issue {
  kind: IssueKind;
  start: number;
  end: number;
  /** What is wrong, in plain words. */
  message: string;
  /** How it will look once fixed, for the menu ("PdCl₂"). */
  fixed: string;
  edits: FixEdit[];
}

export const ISSUE_MESSAGES: Record<IssueKind, string> = {
  formula: 'Formula without subscripts',
  solvent: 'Deuterated solvent not formatted (italic d, subscript digits)',
  unit: 'Number written without a space before its unit',
  range: 'Hyphen in a number range (use an en dash)',
  nucleus: 'Nucleus before “NMR” not superscripted',
};

/** A deuterated solvent written as a formula (CDCl3, D2O): only its digits go down, its D stays upright. */
export const SOLVENT_FORMULA_MESSAGE = 'Deuterated solvent without subscripts';

const SUB_DIGITS = '₀₁₂₃₄₅₆₇₈₉';
const SUP_DIGITS = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const subDigits = (s: string) => s.replace(/\d/g, (d) => SUB_DIGITS[Number(d)]);
const supDigits = (s: string) => s.replace(/\d/g, (d) => SUP_DIGITS[Number(d)]);

/**
 * Chemistry formatting problems in a text, in order and not overlapping. `look(i)` tells how
 * character i looks now. Issues whose text (lower case) is in `leave` are not reported.
 */
export function findIssues(text: string, look: (i: number) => CharLook, leave: ReadonlySet<string> = new Set(), rules?: Partial<ChemCheckRules>): Issue[] {
  const skip = new Uint8Array(text.length);
  for (const m of text.matchAll(URL)) skip.fill(1, m.index!, m.index! + m[0].length);
  const taken = new Uint8Array(text.length);
  const found: Issue[] = [];
  // (EtOH-d6 left alone is left with any dash: Word's non-breaking hyphen, an en dash)
  const isLeft = (t: string) => leave.has(t) || (/[-\u2010\u2011\u2013]/.test(t) && ['-', '\u2010', '\u2011', '\u2013'].some((d) => leave.has(t.replace(/[-\u2010\u2011\u2013]/g, d))));
  const add = (kind: IssueKind, start: number, end: number, fixed: string, edits: FixEdit[], message = ISSUE_MESSAGES[kind]) => {
    if (rules && rules[kind] === false) return;
    if (!edits.length || skip.subarray(start, end).some((x) => x) || (kind === 'solvent' ? isLeft : (t: string) => leave.has(t))(text.slice(start, end).toLowerCase())) return;
    if (taken.subarray(start, end).some((x) => x)) return;
    // (in a raised note or a lowered label, "ᵃ in H2O": its digits have no line to be lowered from, and are left as typing leaves them)
    if (kind !== 'range' && text.slice(start, end).split('').every((c, i) => !/[A-Za-z]/.test(c) || look(start + i).pos !== 'base')) return;
    taken.fill(1, start, end);
    found.push({ kind, start, end, message, fixed, edits });
  };
  for (const m of text.matchAll(DEUTERATED)) {
    const s2 = m.index! + m[1].length + 2;
    const d = s2 - 1;
    const e2 = s2 + m[2].length;
    let done = look(d).italic;
    for (let i = s2; i < e2; i++) if (look(i).pos !== 'sub') done = false;
    if (done) continue;
    const edits: FixEdit[] = [{ start: d, end: d + 1, italic: true }];
    if (m[2]) edits.push({ start: s2, end: e2, pos: 'sub' });
    add('solvent', m.index!, m.index! + m[0].length, `${m[1]}${text[d - 1]}d${subDigits(m[2])}`, edits);
  }
  // the same written the other way round, "d6-DMSO" (as typingFormats formats it)
  for (const m of text.matchAll(DEUTERATED_PREFIX)) {
    const nameEnd = m.index! + m[0].length + (/^(?:acetic acid|[A-Za-z]+)/i.exec(text.slice(m.index! + m[0].length))?.[0].length ?? 0);
    const edits: FixEdit[] = [];
    if (!look(m.index!).italic) edits.push({ start: m.index!, end: m.index! + 1, italic: true });
    for (let i = m.index! + 1; i <= m.index! + m[1].length; i++) if (look(i).pos !== 'sub') edits.push({ start: i, end: i + 1, pos: 'sub' });
    add('solvent', m.index!, nameEnd, `d${subDigits(m[1])}${text.slice(m.index! + m[0].length - 1, nameEnd)}`, edits);
  }
  // and in brackets, "[D6]DMSO" (its D upright), "DMSO(d6)" and "DMSO (d6)"
  for (const m of deuteratedBrackets(text)) {
    const edits: FixEdit[] = [];
    if (m.text[0] === 'd' && !look(m.start).italic) edits.push({ start: m.start, end: m.start + 1, italic: true });
    for (let i = m.start + 1; i < m.end; i++) if (look(i).pos !== 'sub') edits.push({ start: i, end: i + 1, pos: 'sub' });
    const [from, to] = m.text[0] === 'd' ? [m.name, m.end + 1] : [m.start - 1, m.name];
    add('solvent', from, to, text.slice(from, m.start + 1) + subDigits(text.slice(m.start + 1, m.end)) + text.slice(m.end, to), edits, m.text[0] === 'd' ? undefined : SOLVENT_FORMULA_MESSAGE);
  }
  for (const m of formulaMatches(text, leave)) {
    // an ion's charge written after its formula (SO42−, Cr2O72-, B12H122-): the charge's digit and sign are raised, the digits before it are the count (the IUPAC rule of charge-digits.ts); a hyphen a name goes on after (C6H12-based) is no charge
    const charge = chargeAfter(text, m, look);
    const todo: FixEdit[] = [];
    let fixed = '';
    for (let i = m.start; i < m.end; i++) {
      const c = text[i];
      if (/\d/.test(c) && !charge.has(i)) { fixed += SUB_DIGITS[Number(c)]; if (look(i).pos !== 'sub') todo.push({ start: i, end: i + 1, pos: 'sub' }); }
      else if (charge.has(i)) { fixed += SUP_DIGITS[Number(c)]; if (look(i).pos !== 'sup') todo.push({ start: i, end: i + 1, pos: 'sup' }); }
      else fixed += c;
    }
    if (charge.has(m.end)) { fixed += text[m.end] === '+' ? '⁺' : '⁻'; if (look(m.end).pos !== 'sup') todo.push({ start: m.end, end: m.end + 1, pos: 'sup' }); }
    if (!todo.length) continue;
    if (SOLVENT_FORMULAS.includes(m.text)) add('solvent', m.start, charge.has(m.end) ? m.end + 1 : m.end, fixed, todo, SOLVENT_FORMULA_MESSAGE);
    else add('formula', m.start, charge.has(m.end) ? m.end + 1 : m.end, fixed, todo);
  }
  for (const m of text.matchAll(NUCLEUS)) {
    const todo: FixEdit[] = [];
    for (let i = m.index!; i < m.index! + m[1].length; i++) if (look(i).pos !== 'sup') todo.push({ start: i, end: i + 1, pos: 'sup' });
    if (todo.length) add('nucleus', m.index!, m.index! + m[0].length, supDigits(m[1]) + m[2], todo);
  }
  for (const re of GLUED_UNITS) {
    for (const m of text.matchAll(re)) {
      const unitStart = m.index! + m[1].length;
      if (look(unitStart).pos !== 'base' || look(m.index!).pos !== 'base') continue;
      const unit = m[2];
      const newUnit = unit === 'mol%' ? 'mol %' : unit;
      add('unit', m.index!, m.index! + m[0].length, `${m[1]} ${newUnit}`, [{ start: unitStart, end: m.index! + m[0].length, text: ' ' + newUnit }]);
    }
  }
  for (const h of rangeHyphens(text)) {
    if (look(h).pos !== 'base') continue;
    let start = h;
    while (start > 0 && /[\d.]/.test(text[start - 1])) start--;
    const tail = /^(?:[\d.]*\d)?/.exec(text.slice(h + 1, h + 41))![0];
    const end = h + 1 + tail.length;
    add('range', start, end, `${text.slice(start, h)}–${text.slice(h + 1, end)}`, [{ start: h, end: h + 1, text: '–' }]);
  }
  return found.sort((a, b) => a.start - b.start);
}

// ------------------------------------------------------------------ formatting as you type

/** Keys that end a word, so the word before them is looked at. */
export const WORD_ENDS = ' ,.;:!?)]}/–-\t\r\n ';

/** The places of the digits of a formula with two or more before its sign that are its charge, or that may be: the 2 of Cr2O72-, the 31 of NO31-. */
export function notCounts(word: string): Set<number> {
  const out = new Set<number>();
  if (!/\d\d[+\-−–]/.test(word)) return out;
  for (const i of sureCharges(word)) if (/\d/.test(word[i])) out.add(i);
  // (not a cluster's of one element, C60-)
  for (const { start, end, text } of ionsAsTyped(word)) if (end - start > 2 && /[A-Z].*[A-Z]/.test(text)) for (let i = start; i < end; i++) out.add(i);
  return out;
}

/**
 * The formatting to give the word that ends at `end` (just before a word-ending key): its
 * formula digits go down, a nucleus before "NMR" goes up, a deuterated solvent's d goes italic
 * and its digits down. A word before it that this word shows to be a gas ("N2 atmosphere") is
 * formatted too, unless it was already a formula before (then the person has seen it). An ion's charge
 * after its bracket ([SO4]2-) stays as typed when the sign ends the word.
 */
export function typingFormats(text: string, end: number, look: (i: number) => CharLook, leave: ReadonlySet<string> = new Set(), rules?: Partial<AutoChemRules>): FixEdit[] {
  const upto = text.slice(0, end);
  const wordStart = trimEndWhere(upto, (c) => !/\s/.test(c)).length;
  const out: FixEdit[] = [];
  if (rules?.formula !== false) {
    const digits = formulaDigits(upto, end, leave);
    const before = new Set(formulaMatches(upto.slice(0, wordStart), leave).map((m) => m.start));
    for (const m of formulaMatches(upto, leave)) {
      // (a core and its shell are one word, Fe3O4@SiO2: the core goes with it, but not the name in an e-mail address)
      if (m.start >= wordStart && upto[m.end] === '@' && !/^\S*\.\p{L}/u.test(text.slice(m.end))) for (let i = m.start; i < m.end; i++) if (/\d/.test(upto[i])) digits.push(i);
      // (and a salt with its water, CuSO4·5H2O)
      if (m.start >= wordStart && m.end < end && /^[·⋅•]/.test(upto.slice(m.end))) for (let i = m.start; i < m.end; i++) if (/\d/.test(upto[i])) digits.push(i);
      if (m.end <= wordStart && !before.has(m.start)) for (let i = m.start; i < m.end; i++) if (/\d/.test(upto[i])) digits.push(i);
    }
    // (the sign that ends the word says what the number after a bracket is: [SO4]2-)
    const charge = end - bracketCharge(text, end);
    // (nor is the 2 of Cr2O72- or S2O32- a count, nor the 31 of NO31-, which may be either: they stay as typed, for Raise Charge Digits)
    const word = text.slice(wordStart, /[+\-−–]/.test(text[end] ?? '') ? end + 1 : end), typed = notCounts(word);
    for (const i of digits) if (i < charge && !typed.has(i - wordStart) && look(i).pos === 'base') out.push({ start: i, end: i + 1, pos: 'sub' });
  }
  // a nucleus in this word ("13C{1H}"), just before an "NMR" typed now ("1H NMR", "1H–NMR"), or before or in the braces typed now ("13C {1H}", "{1H, 19F}")
  if (rules?.nucleus !== false) {
    for (const m of text.slice(0, end + 1).matchAll(NUCLEUS)) {
      const nucEnd = m.index! + m[0].length;
      if (nucEnd > end || !(m.index! >= wordStart || AFTER_NUCLEUS.test(text.slice(nucEnd, end)))) continue;
      for (let i = m.index!; i < m.index! + m[1].length; i++) if (look(i).pos === 'base') out.push({ start: i, end: i + 1, pos: 'sup' });
    }
  }
  if (rules?.solvent !== false) {
    for (const m of upto.matchAll(DEUTERATED)) {
      if (m.index! + m[0].length !== end) continue;
      const s2 = m.index! + m[1].length + 2;
      // (not in a raised or lowered note, whose digits stay as they are too)
      if (!look(s2 - 1).italic && look(s2 - 1).pos === 'base') out.push({ start: s2 - 1, end: s2, italic: true });
      for (let i = s2; i < s2 + m[2].length; i++) if (look(i).pos === 'base') out.push({ start: i, end: i + 1, pos: 'sub' });
    }
    for (const m of upto.matchAll(DEUTERATED_PREFIX)) {
      const nameEnd = /^(?:acetic acid|[A-Za-z]+)/i.exec(upto.slice(m.index! + m[0].length));
      if (!nameEnd || m.index! + m[0].length + nameEnd[0].length !== end) continue;
      if (!look(m.index!).italic && look(m.index!).pos === 'base') out.push({ start: m.index!, end: m.index! + 1, italic: true });
      for (let i = m.index! + 1; i <= m.index! + m[1].length; i++) if (look(i).pos === 'base') out.push({ start: i, end: i + 1, pos: 'sub' });
    }
  }
  // one change per character
  const seen = new Set<string>();
  return out.filter((e) => { const k = `${e.start}:${e.pos ?? ''}:${e.italic ?? ''}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

// ------------------------------------------------------------------ compound numbers and stereodescriptors

/** CIP and double-bond descriptors in parentheses in front of a name: (S)-, (R,R)-, (2E,4Z)-, (1R*,2S*)-, (1RS,2SR)-, (1r,4r)-, (3aR,7aS)-, (1'R)-. */
// (a lowercase r or s is a pseudo-asymmetric center, and its locant carries a ring-fusion letter at
// most, (1r,4r)-, (3aR,5r,6aS)-, (12bS,13r)-: a to d, the letters fused rings are numbered with, so
// that a unit before it, "10ns", "20ms" or "100fs", stays the time it is and no descriptor)
const STEREO_PREFIX = /(?:^|[\s([{\[–—])\(((?:(?:\d{1,3}[a-z]?['′″]{0,2})?(?:RS|SR|[RSEZ]\*?)|(?:\d{1,3}[a-d]?['′″]{0,2})?[rs]\*?)(?:,\s?(?:(?:\d{1,3}[a-z]?['′″]{0,2})?(?:RS|SR|[RSEZ]\*?)|(?:\d{1,3}[a-d]?['′″]{0,2})?[rs]\*?))*)\)$/;
/** A compound number in parentheses: (4), (4a), (12b), (4a,b), (4a–c), (3,4). Not years (2019) or amounts (5%). */
const NUMBER_IN_BRACKETS = /(?:^|[\s[{–—])\((\d{1,3}[a-z]?(?:\s?[,–]\s?(?:\d{1,3}[a-z]?|[a-z]))*)$/;
/** A compound number after "compound" or "compounds": compound 4, compounds 4a. */
const NUMBER_AFTER_WORD = /\b[Cc]ompounds?\s(\d{1,3}[a-z]?)(\.?)$/;

/**
 * As a key ends a word: the letters of stereodescriptors in italics as a name goes on after them
 * ("(S)-" typed: S italic, as IUPAC names print them), and compound numbers in bold ("(4)" or "compound 4"),
 * each when asked for. `text[end]` is the key just typed.
 */
export function nameFormats(text: string, end: number, opts: { stereo: boolean; numbers: boolean }): FixEdit[] {
  const upto = text.slice(0, end);
  const key = text[end];
  const out: FixEdit[] = [];
  if (opts.stereo && key === '-') {
    const m = STEREO_PREFIX.exec(upto);
    if (m) {
      const at = end - 1 - m[1].length;
      for (const i of descriptorLetters(m[1])) out.push({ start: at + i, end: at + i + 1, italic: true });
    }
  }
  if (opts.numbers) {
    // ("compound 4-nitrophenol", "compound 2.5": a hyphen, dash or slash goes on into a name, and a
    // dot into a number, so the 4 is a locant there: a number a sentence ends on, "compound 4.", is
    // bolded by the key after the dot)
    const goesOn = key === '-' || key === '–' || key === '/' || key === '.';
    const m = key === ')' ? NUMBER_IN_BRACKETS.exec(upto) : goesOn ? null : NUMBER_AFTER_WORD.exec(upto);
    if (m) {
      const to = end - (m[2]?.length ?? 0);
      out.push({ start: to - m[1].length, end: to, bold: true });
    }
  }
  return out;
}

/** One descriptor in a parenthesised set: 2R, 4aS, 1'R*, Ra, Sp, P, M, RS, rel, rac. */
const DESCRIPTOR = /^(?:\d{0,3}[a-z]?['′″]{0,2}(?:[RS][ap]?|[EZ]|[PM]|RS|SR|a[RS])\*?|rel|rac)$/;
/** A parenthesised descriptor set: (S), (2R,3S), (E), (1R*,2S*), (Ra), (rac). */
const DESCRIPTOR_SET = /\(([^()]{1,80})\)/g;
/**
 * Prefixes printed in italics before a hyphen in a name (IUPAC P-16.6, P-93): cis-, trans-, syn-,
 * endo-, rel-, sec-, tert-, meso-, threo-; the n-, i-, s-, t- of alkyl groups (n-BuLi, t-BuOK);
 * and o-, m-, p- before a name. Element locants (N-, O-) are left as they are: "N-H bond" is not one.
 */
const PREFIX_WORD = notAfter(/(cis|trans|syn|anti|endo|exo|rel|rac|sec|tert|meso|erythro|threo|ent|epi|[nist](?=-(?:Bu|Pr|Pent|Hex|Am|Oct|Dec|C\d))|[omp](?=-[A-Za-z]))-/g, /[A-Za-z0-9]/);

/**
 * The letters of the stereodescriptors and italic prefixes found in text[from, to): letters in
 * a descriptor set such as (2R,3S) or (E) that a name goes on from (a hyphen follows) or that
 * has locants, and prefixes such as cis-, tert-, n-, p-. Each letter once, in order.
 */
export function stereoLetters(text: string, from = 0, to = text.length): number[] {
  const out: number[] = [];
  const inside = (i: number) => i >= from && i < to;
  for (const m of text.matchAll(DESCRIPTOR_SET)) {
    const start = m.index! + 1;
    const tokens = m[1].split(',');
    // (and two or more of small r and s with their locants before a name, (1r,4r)-4-methylcyclohexanol: one alone may be a time or an orbital, (2s)-)
    const pseudo = text[m.index! + m[0].length] === '-' && tokens.length > 1 && tokens.every((t) => /^\d{1,3}[a-d]?['′″]{0,2}[RSrs]$/.test(t.trim()));
    if (!pseudo && !tokens.every((t) => DESCRIPTOR.test(t.trim()))) continue;
    // (R) and (S) are descriptors wherever they stand ("the (S) isomer"); a lone E, Z, P or M only
    // when a name follows it, "(E)-" but not "panel (E)"
    const named = text[m.index! + m[0].length] === '-' || /\d/.test(m[1]) || tokens.length > 1 || /^(?:rel|rac|[RS]\*?|[RS][ap]|RS|SR|a[RS])$/.test(m[1].trim());
    if (!named) continue;
    let at = start;
    for (const t of tokens) {
      // a locant stays upright, its letter too (the 3a of 3aR, the 11a of 11aRa), as IUPAC prints
      // (3aR,7aS)-octahydro-1H-indole and (11aRa)-… in P-93.5.4.1
      // (https://iupac.qmul.ac.uk/BlueBook/P9.html); a token with no digits (aR, Ra, rel) is all descriptor
      const locant = pseudo ? t.trimEnd().length - 1 : /^\s*\d+[a-z]?/.exec(t)?.[0].length ?? 0;
      for (let i = locant; i < t.length; i++) if (/[A-Za-z]/.test(t[i])) { const k = at + i; if (inside(k)) out.push(k); }
      at += t.length + 1;
    }
  }
  for (const m of text.matchAll(PREFIX_WORD)) for (let i = 0; i < m[1].length; i++) { const k = m.index! + i; if (inside(k)) out.push(k); }
  return [...new Set(out)].sort((a, b) => a - b);
}

/**
 * The one-click italic stereodescriptors: italics on every descriptor letter in text[from, to),
 * or, when they are all italic already, off again.
 */
export function stereoItalics(text: string, italicAt: (i: number) => boolean, from = 0, to = text.length): FixEdit[] {
  const at = stereoLetters(text, from, to);
  if (!at.length) return [];
  const on = !at.every(italicAt);
  const out: FixEdit[] = [];
  for (const i of at) {
    const last = out[out.length - 1];
    if (last && last.end === i) last.end = i + 1;
    else out.push({ start: i, end: i + 1, italic: on });
  }
  return out;
}

// ------------------------------------------------------------------ typing replacements

/** Replacements made as you type (each can be changed or removed in Typing and Spelling). */
export const DEFAULT_REPLACEMENTS: [string, string][] = [
  ['oC', '°C'],
  ['+/-', '±'],
  ['->', '→'],
  ['<-', '←'],
  ['<->', '↔'],
  ['<=>', '⇌'],
  ['--', '–'],
  ['uL', 'µL'],
  ['umol', 'µmol'],
  ['ug', 'µg'],
  ['uM', 'µM'],
];

/**
 * The replacement for the text just before a word-ending key, if one applies: [start, new text].
 * A replacement that starts with a letter needs something other than a letter in front of it
 * (so "65 oC" and "65oC" change, but "ZnoC" doesn't); others apply after anything.
 */
export function replacementAt(text: string, end: number, list: readonly [string, string][]): [number, string] | null {
  let best: [number, string] | null = null;
  let bestLen = 0;
  for (const [from, to] of list) {
    if (!from || from.length <= bestLen || end < from.length) continue;
    if (text.slice(end - from.length, end) !== from) continue;
    const start = end - from.length;
    const prev = text[start - 1];
    if (/^\p{L}/u.test(from) && prev && /\p{L}/u.test(prev)) continue;
    best = [start, to];
    bestLen = from.length;
  }
  return best;
}

// ------------------------------------------------------------------ text with markup

/**
 * Text typed with a little markup, as styled runs: `_x` or `_{xy}` a subscript, `^x` or `^{xy}`
 * a superscript, and the digits of formulas dropped as subscripts (L_nPd^0, ArPd^{II}X,
 * ArB(OH)2, [Rh(CO)2I2]^−). Used for the species and labels the cycle and energy diagram
 * tools write.
 */
export function chemRuns(text: string): { text: string; sub?: boolean; sup?: boolean }[] {
  const out: { text: string; sub?: boolean; sup?: boolean }[] = [];
  const put = (t: string, pos?: 'sub' | 'sup') => {
    if (!t) return;
    const last = out[out.length - 1];
    if (last && !!last.sub === (pos === 'sub') && !!last.sup === (pos === 'sup')) { last.text += t; return; }
    out.push({ text: t, ...(pos ? { [pos]: true } : {}) });
  };
  const plain = (t: string) => {
    // (a number before a formula counts it: the first 2 of 2Cr2O72-)
    const digits = new Set(formulaDigits(t.replace(/(^|[\s(+])(\d+)(?=[A-Z[(])/g, (_, before: string, n: string) => before + ' '.repeat(n.length))));
    // an ion's charge written on the line (SO42-, Hg22+, [Fe(CN)6]4-): raised, its count alone lowered
    const up = sureCharges(t);
    // a count after a bracket is a subscript even where the rest isn't a known formula (ROB(OH)2)
    for (let i = 1; i < t.length; i++) if (/\d/.test(t[i]) && (/[)\]]/.test(t[i - 1]) || digits.has(i - 1))) digits.add(i);
    // (the count before a charge: the first 2 of Hg22+)
    for (const i of up) { for (let k = i - 1; !up.has(k) && /\d/.test(t[k] ?? ''); k--) digits.add(k); }
    // (a charge sign that ends a word of chemistry is raised, as a structure's own label draws it:
    // PPh3+, NH3+, CH2SO3−, OH−, O−, and each ion of "NH4+ NO3−". Only a plus or a true minus
    // sign, which is no bond: a hyphen there may be a bond or a dash (C12F25-, INT23-), and a dash
    // in front makes the sign one too (−C6H4−, a linker). An ion whose digits may be its charge
    // instead (NO31−, VO2+) is left as it was written, as Raise Charge Digits leaves it)
    const betweenReagents = (sign: number): boolean => {
      const next = /^\s+(\S+)/.exec(t.slice(sign + 1, sign + 200))?.[1];
      return t[sign] === '+' && next !== undefined && !/^(?:[+→⇌]|[-=]{1,3}>)$|[-−–]$/.test(next);
    };
    for (const w of t.matchAll(/\S+/g)) {
      const word = w[0], at = w.index!, sign = at + word.length - 1, head = word.slice(0, -1);
      if (!/[+−]$/.test(word) || /^[-−–]/.test(word) || up.has(sign) || leftAsTyped(word).has(word.length - 1)) continue;
      if (!/[A-Za-z)\]]$/.test(head) && !digits.has(sign - 1)) continue;
      // (a plus with another word after it may stand between two reagents, "K2CO3+ MeI": only one whose partner is an ion too,
      // "NH4+ NO3−", or that has a plus or an arrow of its own after it, "Na+ + Cl−", is surely a charge)
      if (betweenReagents(sign)) continue;
      if (formulaPart(head, true)) up.add(sign);
    }
    // (an ion whose digits may be its count or its charge, VO2+ or NO31−, keeps them as they were typed, as converted ink does; not a
    // reagent with a plus and the next one after it, "OsO4+ NMO", whose digits can only be its count)
    for (const { start, end } of ionsAsTyped(t)) if (!betweenReagents(end - 1)) for (let i = start; i < end; i++) { digits.delete(i); up.delete(i); }
    // (the 2 of (SO4)2-, 2(SO4)2- and (SO4)2-(aq) may be its charge: as it was typed)
    for (const m of t.matchAll(/(?:^|[^A-Za-z0-9)\]])\d{0,3}\((?:[A-Z][a-z]?\d*){2,}\)\d[+\-−](?![A-Za-z0-9[]|\([A-Z])/g)) digits.delete(m.index! + m[0].length - 2);
    const pos = (i: number) => (up.has(i) ? 'sup' : digits.has(i) ? 'sub' : undefined);
    let run = '';
    for (let i = 0; i < t.length; i++) {
      if (pos(i) !== pos(i - 1) && run) { put(run, pos(i - 1)); run = ''; }
      run += t[i];
    }
    put(run, pos(t.length - 1));
  };
  const re = /([_^])(?:\{([^}]*)\}|(\S))/g;
  let at = 0;
  for (const m of text.matchAll(re)) {
    plain(text.slice(at, m.index));
    put(m[2] ?? m[3], m[1] === '_' ? 'sub' : 'sup');
    at = m.index! + m[0].length;
  }
  plain(text.slice(at));
  return out.length ? out : [{ text: '' }];
}
