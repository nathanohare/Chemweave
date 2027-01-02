// Chemistry > Stoichiometry Table: the amounts for a reaction step, as a sheet to fill in at the
// bench. Each starting material, reagent and product of the step is a row of its own (the first
// column, Reagent, names it) with its formula and molecular weight: reagents written together over
// the arrow ("NaBH4, MeOH, 0 °C") are a row each. The temperature, time and atmosphere are not
// species: they go on one Conditions line under the table, outside its rows. The equivalents and the amount of the first starting material are typed in,
// and the millimoles, masses and volumes follow by formulas, so the sheet works the numbers out
// again as they are changed. A reagent less than pure (a purity or wt % typed in) is weighed out
// as more mass; one bought as a solution (n-BuLi 2.5 M, a concentration typed in) is measured
// by volume of the solution (mmol ÷ M), else a liquid's volume follows from its density.
//
// Under the table (after the conditions), the yield follows from the same numbers once the isolated mass is typed in.
// There are no green metrics (E-factor, PMI, atom economy): the maintainer, 2026-11-03 and 2026-11-28, not
// wanted. Tables made before keep the rows they were saved with.

import { Workbook, valueInput } from '../sheet/workbook';
import { oneSpace } from '../text/space-runs';

/** A species' role; Conditions is the text of the temperature, time and atmosphere, and of the yield and ee written with them, which is not a species. */
export type StoichRole = 'Starting material' | 'Reagent' | 'Product' | 'Conditions';

export interface StoichRow {
  role: StoichRole;
  /** What the drawing calls it: the text of a reagent, or the structure's formula. */
  name: string;
  formula?: string;
  /** Molecular weight (average, g/mol). */
  mw?: number;
  /** Equivalents written with it on the drawing, as "NaH (1.2 equiv)" (else 1). */
  equiv?: number;
  /** A note for its Equiv cell (SpeciesEntry.equivNote). */
  equivNote?: string;
  /** A solution's concentration written with it, as "n-BuLi (2.5 M in hexanes)" (mol/L). */
  conc?: number;
  /** Its strength written with it, as "NaH (60% in mineral oil, 1.2 equiv)" (% by mass). */
  purity?: number;
  /** A strength written with it that isn't read, as typed ("50 wt%", "conc."): the row has no mass until its purity is typed. */
  percent?: string;
  /** Drawn with an R group or an element list: several compounds, so no formula or weight of its own. */
  generic?: boolean;
}

/** The column headings, in order (A to K). */
export const STOICH_HEADINGS = ['Reagent', 'Role', 'Formula', 'MW (g/mol)', 'Equiv', 'mmol', 'Mass (mg)', 'Purity (%)', 'Density (g/mL)', 'Conc. (M)', 'Volume (µL)'];

/**
 * Where the lines under a table of this many species sit (sheet row indexes): the Conditions line
 * (when there are conditions) after a blank row, then the yield after another.
 */
export function yieldRows(n: number, conditions = false): { conditions: number; isolated: number; yield: number } {
  const at = conditions ? n + 4 : n + 2;
  return { conditions: n + 2, isolated: at, yield: at + 1 };
}

/** One thing named in a reagent text box: its name, with any amount written beside it. */
/** `text` is the piece as typed, its amounts included; `others` what stood in the brackets beside an amount and was read as nothing. */
export interface ReagentPiece { name: string; text?: string; equiv?: number; conc?: number; purity?: number; percent?: string; others?: string[] }

/** Whether a text says a percentage other than a loading or an ee, "60% in oil", "50 wt%" (not "5 mol%", "98% ee", "99% D"): it may be the reagent's strength. */
export const saysPercent = (text: string): boolean => /[%％﹪‰]|percent|per cent|\bpct\b/i.test(text.replace(/\b([ed])\.\s?e\b\.?/gi, '$1e').replace(/[\d.]+\s?(?:at(?:om)?\.?\s?)?%\s?(?:D|T|[23]H|1[1348][CNO]|[¹²³][³⁴⁵⁸]?[CNOH])(?![A-Za-z\d=-])/g, '').replace(/mol(?:ar|e)?\.?[\s-]?(?:%|percent)|%\s?(?:ee|de)(?![A-Za-z])|\b(?:ee|de)\s?[:=]?\s?[<>≥≤~]?\s?\d+(?:\.\d+)?\s?%/gi, ''));
/** Strength wording without a percentage: "aq.", "conc.", "50 wt", "50 g/100 mL", "dispersion in oil"; "concd in vacuo" and "diluted with Et2O" are steps. */
const WORD_STRENGTH = /\b(?:aq|aqueous|(?:concd?|concentrated)(?!\.?\s(?:in vacuo|under|to dryness|by))|dil|diluted?(?!\s(?:with|to|by))|sat|satd|saturated|fuming|wt|w\/[wv]|dispersion|disp|suspension|solution|soln|molar|in oil|(?:mineral|paraffin) oil)\b|\d\s?(?:m?g\s?\/\s?\d*\s?m?L|vol(?:s|umes)?)\b/i;
/** A concentration, "500 mM", "7 N", "1.6 mol L⁻¹", "500 mg/mL": not the N of Et3N or Bu4N⁺. */
const CONCENTRATION = /(?:^|[^A-Za-z\d.])\d+(?:[.,]\d+)?\s?(?:[mµμ]?M(?![A-Za-z])|N(?![A-Za-z\d])|(?:m?mol(?:es)?|[mµμ]?g)\s?(?:\/\s?|per\s|[·.]?\s?)\d{0,4}\s?(?:m?[Ll](?![A-Za-z]|-[a-z])|[cd]m|lit))/;
/** A piece that is only a concentration, "500 mM", "2 M in THF": of the reagent or the solvent just before it. */
export const isConcentrationAlone = (text: string): boolean => {
  const t = oneSpace(text).trim(), m = CONCENTRATION.exec(t);
  return !!m && m.index === 0 && /^(?:[⁻−-][¹³13])?(?:\s(?:aq\.?|aqueous|solution|soln\.?))?(?:\sin\s[^,;]{1,40})?$/.test(t.slice(m[0].length));
};
/** Whether a text beside a reagent, or in its name ("conc. HCl"), says a strength in any words. */
export const saysStrength = (text: string): boolean => saysPercent(text) || WORD_STRENGTH.test(text) || CONCENTRATION.test(text);
/**
 * The numbers of a step that are no strength, one kind a line: temperature; time; pressure, light, current and stirring; equivalents and amounts; ratios; a yield, ee, conversion or
 * isotope content, alone or with its word; counts of steps, times and a pH; a sieve's size; digits in a compound's name.
 */
const ORDINARY: RegExp[] = [
  /[−–+±-]?[.,]?\d[\d.,]*\s?(?:[°º˚o]\s?[CF]?|℃|[CK])(?![A-Za-z\d])/g,
  /[−–+±-]?[.,]?\d[\d.,]*\s?(?:h|hrs?|hours?|min|mins|minutes?|s|secs?|seconds?|d|days?|weeks?)(?![A-Za-z\d])/g,
  /[−–+±-]?[.,]?\d[\d.,]*\s?(?:atm|[mk]?bar|psig?|[kM]?Pa|[Tt]orr|mm\s?Hg|nm|[mk]?W|[mk]?V|[mµμ]?A(?:[\s/]\s?cm(?:2|²|[−-]2))?|[kM]?Hz|rpm|F(?:\/mol)?|LEDs?)(?![A-Za-z\d])/g,
  /[−–+±-]?[.,]?\d[\d.,]*\s?(?:mol(?:ar|e)?\s?%|equiv(?:alents?|s)?\b|eq\b|(?:[mµμn]?mol|[mµμk]?g|[mµμ]?[Ll]|drops?|vol(?:ume)?s)(?![A-Za-z\d%]|\s?[/·]|\s(?:per\s[\d.,]*\s?[mk]?[gL]|in\s[\d.,]*\s?[mk]?g)\b|\s?[µμmkdc]?[Lg][⁻−-]))/g,
  /\d+(?:[.,]\d+)?(?:\s?[:/]\s?\d+(?:[.,]\d+)?)+(?:\s?v\/v(?:\/v)?|\s?(?:[der]\.?\s?r\.?|E\s?[/:]\s?Z|Z\s?[/:]\s?E)(?![A-Za-z]))?(?!\s?[A-Za-zµμ%])/g,
  /(?:yield|ee|de|conv(?:ersion|\.)?|brsm)\s?[:=]?\s?[<>≥≤~≈]?\s?[−–+±-]?[.,]?\d[\d.,]*\s?%/gi,
  /[−–+±-]?[.,]?\d[\d.,]*\s?(?:at(?:om)?\.?\s?)?%\s?(?:(?:[A-Za-z]{2,12} )?yield|ee|de|isolated|combined|brsm|conv(?:ersion|\.)?|D|T|(?:2|3)H|1[1358][CNO])(?![A-Za-z\d])/g,
  /\b(?:steps?|runs?|cycles?|pH)\s?[=~]?\s?[−–+±-]?[.,]?\d[\d.,]*|\d+\s?(?:steps?|times|cycles?|portions?|runs?|[x×](?![A-Za-z]))|[x×]\s?\d+/g,
  // redos-ok: read only from a text cut at 300 characters
  /\d*[.,]?\d+\s?[mµμ]?L\s?(?:\/\s?min|min[⁻−-][¹1])|\d+\s?mg\s?\/\s?mmol|(?:^|[\s(])\d+[a-h](?=$|[\s),])/g,
  /\d+(?:[–-]\d+)?\s?(?:Å|mesh)|(?:1|13|19|31|11)[HCFPB]\sNMR/g,
  /[A-Za-z)\]′'][–-]?\d+(?:,\d+)*|(?:^|[\s(,[–-])\d+[a-zα-ω]?(?:,\d+[a-z]?)*['′]?[–-](?=[A-Za-z([])|\d+(?=[A-Z][a-z]?\d|[+−-](?:$|\s))/g,
];
/** A text without a step's ordinary numbers; "30–60 min" and "0 °C → rt" are read by their last number. */
const withoutOrdinary = (text: string): string => ORDINARY.reduce((t, x) => t.replace(x, ' '), text.slice(0, 300).replace(/[\d.,]*\d(?:\s?[°º]\s?C)?\s?(?:[–−-]|to|→|and)\s?(?=[−–+±-]?[.,]?\d)/g, ' ')); // redos-ok: cut at 300 characters
/** A percentage alone, or over some steps: "85%", "(85%)", "85% over 2 steps". */
const YIELD_ALONE = /(?:^|\()\s?(?:[<>≥≤~≈]|ca\.)?\s?\d+(?:[.,]\d+)?(?:\s?[–-]\s?\d+(?:[.,]\d+)?)?\s?%\s?(?:,?\s?(?:over|for|in)\s(?:\d|two|three|four|five|six)\ssteps|\s(?:in (?:one pot|a single step)|after [a-z]{1,20}(?: chromatography)?)(?![\sA-Za-z\d])|\)|(?=[,;])|$)/g;
/** A yield's brackets after it, with ordinary numbers and its own words only, "85% (2 steps)", "85% (1.2 g, white solid)", or a ratio, "85% (α:β = 3:1)". */
// redos-ok: read only from a text cut at 300 characters
const YIELD_WORDS = /^(?:[\s,;.:<>≥≤~≈]|(?:single\s)?(?:dia|en)[a-z]*mers?|(?:two|three|four|five|six)\ssteps|over|isolated|yield|after\s[a-z]{1,20}\.?(?:\schromatography)?|(?:brsm|rsm|combined|overall|unoptimized|LCMS|crude|by|scale|isomers?|¹?H?\s?NMR|GC|LC|HPLC)(?![a-z])|[de]\.?\s?r\.?|(?:white|yellow|colorless|off-white|pale|orange|red|brown)|solid|oil|crystals|foam|powder)*$/;
/** Whether a text has a number that is none of a step's ordinary ones (ORDINARY): it may be a reagent's strength, in whatever words. */
export function hasOddNumber(text: string): boolean {
  const t = oneSpace(text).slice(0, 300).replace(/^\s?\(?\d+[.)]\s/, '').replace(/\b([ed])\.\s?e\b\.?/gi, '$1e');
  const bare = t.replace(/(\d\s?%)\s?\(([^()]*)\)/g, (all, n: string, inside: string) => (YIELD_WORDS.test(withoutOrdinary(inside)) || /\d\s?:\s?\d/.test(inside) ? n : all));
  return /\d/.test(withoutOrdinary(bare.replace(YIELD_ALONE, ' ')));
}
/** Whether a piece that names no compound says a strength in a word: "conc. dropwise at 0 °C", "sat. aq. (ice bath)"; an "aq. workup" is a step after it. */
export const saysBareStrength = (text: string): boolean => WORD_STRENGTH.test(text) && !/\b(?:work-?\s?up|quench|wash|extract|then)/i.test(text);
/** What stands after a text's strength, or before it: a compound ("1 M HCl", "AcOH (aq.)"), nothing ("conc. (ice bath)"), or a word that may be one ("37% formaldehyde"). */
export function afterStrength(text: string): 'named' | 'none' | 'maybe' {
  // redos-ok: cut at 120 characters
  const all = oneSpace(text).trim().slice(0, 120), rest = all.replace(/^\(?(?:(?:(?:concd?|concentrated|dil|diluted?|sat|satd|saturated|fuming|glacial|aq|aqueous|solution|soln)\.?(?=[\s),;(]|$)|[<>≥≤~≈]?\d*[.,]?\d+(?:\s?[–-]\s?\d+)?\s?(?:wt\.?\s?)?(?:%|[mµμ]?M\b|N\b))[\s),;]*){1,4}/i, '').replace(/^\(/, '');
  const first = /^[^\s(,;]+/.exec(rest)?.[0] ?? '';
  // (a word written as a sentence starts, "Added as an aq. solution", is no sure name; "Amberlyst 15 (50 wt%)" and "10 mM Tris" are)
  const isName = /[A-Z]/.test(first) && (rest !== all || !/^[A-Z][a-z]{3,}$/.test(first) || (/\)$/.test(all) && !saysStrength(all.replace(/\([^()]*\)$/, ''))));
  return isName ? 'named' : !first || isCondition(rest.replace(/\)$/, '')) || /^ice/i.test(first) ? 'none' : 'maybe';
}
/** Whether a piece starts with such a number and then names nothing but its solution: "25% solution in MeOH", "4 M in 1,4-dioxane", "(500 mM)", "500 g/kg"; not "1 M HCl" or "10% Pd/C". */
export const isNumberAlone = (text: string): boolean => text.length < 120 && hasOddNumber(text)
  // redos-ok: under 120 characters
  && /^\(?\s?(?:[<>≥≤~≈]|ca\.?|about|approx\.?)?\s?\d*[.,]?\d+(?:\s?[–-]\s?\d+(?:[.,]\d+)?)?\s?(?:%|(?:[A-Z]|[a-zµμ][A-Za-zµμ]{0,3})(?:\s?\/\s?\d*\s?[A-Za-zµμ]{1,3}|\s[A-Za-z]{1,2}[⁻−-][¹³13])?)?(?:\)?$|\s(?:in|per|solution|soln\.?|by|at|of the|dispersion|suspension|purity|pure|assay)(?![A-Za-z])|\s?\()/.test(oneSpace(text).trim());
/** Words beside an amount that are about the reagent's role, its form or how it is added, and never its strength. */
const NO_STRENGTH = new Set('cat catalytic catalyst precatalyst photocatalyst cocatalyst organocatalyst ligand base acid additive oxidant reductant nucleophile electrophile initiator activator promoter scavenger reagent substrate excess slight large limiting each total dry dried anhydrous distilled redistilled fresh freshly prepared recrystallized sublimed purified activated degassed sparged flame oven finely ground crushed powdered powder granular pellets beads solid liquid gas balloon neat racemic rac dropwise portionwise portions batches batchwise slow slowly addition added syringe pump via one single two three portion over at to for then first last second rt reflux overnight minutes hours and heat microwave mw sealed tube vial light dark blue led leds under ar argon n2 nitrogen air inert atmosphere atm room ambient temp temperature with stirring anhyd pre co pc pd several supporting electrolyte terminal sacrificial reducing oxidizing agent lewis brønsted bronsted based on turnings dust foil wire glacial chiral external internal standard'.split(' '));
/** Whether a text beside an amount is known to be no strength: only such words, a step's ordinary numbers and a compound's label ("freshly distilled", "at 0 °C", "L1", "R = Me"). */
export const isPlainNote = (text: string): boolean => text.includes('=')
  || (withoutOrdinary(text).replace(/\bin (?= {0,3}(?:$|\w{0,5} ?(?:portions?|batches)\b))/gi, '').toLowerCase().match(/[a-zα-ω]+\d*/g) ?? []).every((w) => w.length === 1 || /^[a-zα-ω]\d+$/.test(w) || NO_STRENGTH.has(w));
/** What a strength is said with beside its number, and which of these words make a percentage one: "85% in EtOH" or "85% in one pot" is a yield. */
const STRENGTH_SAID = new Set('ca c approx approximately about as a an of by in the wt w v mass weight vol volume oil mineral paraffin disp dispersion stabilized suspension solution soln aq aqueous water h2o assay purity pure conc concd concentrated dil dilute diluted sat satd saturated commercial'.split(' '));
const MAKES_STRENGTH = /^(?:wt|w|mass|weight|oil|disp|dispersion|suspension|solution|soln|aq|aqueous|water|h2o|assay|purity|pure|concd?|concentrated|sat|satd|saturated)$/;
/**
 * A piece that is only the strength of the reagent before it: "60% in mineral oil", "(30% aq.)", "as a 60% dispersion in oil", "25 wt% in MeOH",
 * "60% (mineral oil)", "60% NaH in oil" after NaH (`before`), "conc."; not "50% aq. EtOH", nor "85%" or "85% (2 steps)", which are a yield.
 * Where a count of equivalents came with it, "60% (in oil, 1.2 equiv)", it is no yield (`hasAmount`).
 */
export const isStrengthAlone = (text: string, hasAmount = false, before: readonly string[] = []): boolean => {
  const t = plainDigits(oneSpace(text).trim()).replace(/^\(([^()]*)\)$/, '$1');
  if (!/\d\s?[a-z./]{0,6}\s?%/i.test(t)) return /^(?:(?:aq|aqueous|concd?|concentrated|dil|diluted?|sat|satd|saturated|fuming)\.?|(?:dispersion|suspension|solution|soln\.?)(?: in [^,;]{1,40})?|(?:in )?(?:mineral|paraffin) oil)$/i.test(t);
  const known = new Set(before.map((x) => plainDigits(x).toLowerCase()));
  // ("25 wt% in MeOH" is a solution; "85% in MeOH" may be a yield)
  const said = /\bwt\b|\bw\/[wv]\b|\baq\b/i.test(t) ? t.replace(/\sin [A-Za-z][^\s,;()]{0,40}\)?$/, '') : t;
  const words = (said.replace(/\d+(?:[.,]\d+)?/g, (d, at: number) => (/[A-Za-z]/.test(said[at - 1] ?? '') ? d : ' ')).toLowerCase().match(/[a-z][a-z\d]*/g) ?? []).filter((w) => !known.has(w));
  return words.every((w) => STRENGTH_SAID.has(w)) && (hasAmount || words.some((w) => MAKES_STRENGTH.test(w)));
};
/** The only forms of a strength that are read, "60% in mineral oil" for NaH and KH and "30% aq." for the strengths H2O2 and HCl are sold at: of any other the person is asked ("28% aq." of NH4OH is its NH3). */
function plainStrength(text: string, name: string): number | undefined {
  const m = /^(\d{2}(?:\.\d+)?)\s?(?:wt\.?\s?)?%\s(?:((?:dispersion\s)?in\s(?:mineral\s)?oil)|aq\.?)$/i.exec(text), of = plainDigits(name);
  return m && (m[2] ? /^(?:NaH|KH)$/.test(of) : /^(?:H2O2 (?:30|35|50)|HCl 3[5-8])$/.test(`${of} ${m[1]}`)) ? Number(m[1]) : undefined;
}
/** A formula with its lowered digits on the line, as a caption over an arrow gives them: H₂O₂ as H2O2. */
const plainDigits = (text: string): string => text.replace(/[₀-₉]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0x2050));

/**
 * Whether the comma at `i` joins locants inside one name: between digits (1,2-, 2,6-lutidine) or
 * between single-letter locants (N,N-dimethylformamide, N,O-, N,N'-).
 */
function locantComma(text: string, i: number): boolean {
  // the locant before the comma: digits or one letter, with any primes (2, N, N')
  let j = i;
  while (j > 0 && (text[j - 1] === '′' || text[j - 1] === "'")) j--;
  const digits = j > 0 && /\d/.test(text[j - 1]);
  if (digits) { while (j > 0 && /\d/.test(text[j - 1])) j--; }
  else if (j > 0 && /[A-Za-z]/.test(text[j - 1])) j--;
  else return false;
  // (it starts the name or follows a hyphen, a bracket or another locant's comma: the 4 of NaBH4 and
  // the O of Et2O end a formula, and the comma after one parts two reagents)
  const head = text.slice(Math.max(0, j - 12), j);
  // (or follows an adduct's dot, BH3·N,N-diethylaniline, though not a number's decimal point; a
  // rotation or racemate sign in brackets, (±)2,3-butanediol; or a comparison, >0,5 h)
  const starts = !head || /[\s,;:/+([\u2010-\u2013−·•⋅<>≤≥~≈±-]$/.test(head) || /[A-Za-z)\]]\d*\.$/.test(head) || /\([±+\u2010-\u2013−-]\)$/.test(head) || /(?:^|[\s,;])\(?(?:\d+|[ivx]+|[a-z])\)$/.test(head);
  if (!starts) return false;
  const after = text.slice(i + 1, i + 40);
  if (digits) {
    if (!/^\d/.test(after)) return false;
    // (a crown ether's name ends in its number of oxygens: 18-crown-6,2,6-lutidine is two reagents)
    if (/crown[\u2010-\u2013-]$/i.test(head)) return false;
    // ("18-crown-6,0 °C": a name's last number, then a condition; "0,5 h" alone is one number)
    return !(/[A-Za-z)\]][\u2010-\u2013-]$/.test(head) && isCondition(after.split(/[,;\r\n]/)[0]));
  }
  return /^[A-Za-z][′']*[,-]/.test(after);
}

/**
 * Whether a piece starting "(g) ", "(l) " or "(s) " after a name is that name's phase (HCl (g) in
 * dioxane) and not a step's letter: it is a step only right after the step before it, (f), (k) or
 * (r) (`last`, the step label just before; "" for none).
 */
function phaseLabel(piece: string, last: string): boolean {
  const p = /^\(([gls])\)\s/.exec(piece)?.[1];
  return !!p && last !== { g: 'f', l: 'k', s: 'r' }[p];
}

const ROMAN_STEPS = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'];
/** Steps numbered "i. NaH ii. MeI" as "i) NaH ii) MeI": from the number the text starts with on, each the next one (the v. of "5 v. H2O" is none). */
function romanSteps(text: string): string {
  let next = ROMAN_STEPS.indexOf(/^\s*([ivx]{1,4})\.\s/.exec(text)?.[1] ?? '');
  return next < 0 ? text : text.replace(/(^|[\s;,])([ivx]{1,4})\.(?=\s)/g, (all, before: string, n: string) => (n === ROMAN_STEPS[next] ? (next++, `${before}${n})`) : all));
}

/**
 * The separate things a reagent text box over or under an arrow names: "NaBH4, MeOH, 0 °C" is
 * NaBH4, MeOH and 0 °C. Commas (not those joining locants inside a name, as in 2,6-lutidine or
 * N,N-dimethylformamide, nor those in brackets), semicolons, new lines, "then" and numbered steps
 * ("1. NaH 2. MeI") part them; step labels ("1)", "(ii)", "a)") go. An amount in brackets after
 * a name is read, and one before it or after it with no brackets: equivalents ("1.2 equiv", "1.2 eq."), mol % (as equivalents) and, in brackets, a solution's
 * molarity ("2.5 M in hexanes"). With `withBrackets` a piece that is only amounts in brackets is kept, with no name.
 */
export function reagentPieces(textIn: string, withBrackets = false): ReagentPiece[] {
  // (runs of spaces read as one: the patterns below would try every split of a run, taking seconds at thousands of spaces)
  const text = romanSteps(oneSpace(textIn));
  const parts: string[] = [];
  let depth = 0, cur = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(' || ch === '[') depth++;
    if ((ch === ')' || ch === ']') && depth > 0) depth--;
    const cut = depth === 0 && (ch === ';' || ch === '\n' || ch === '\r' || (ch === ',' && !locantComma(text, i)));
    if (cut) { parts.push(cur); cur = ''; } else cur += ch;
  }
  parts.push(cur);
  const out: ReagentPiece[] = [];
  // ("then", and a numbered or lettered step after something: "1. NaH 2. MeI", "(i) LDA (ii) MeI";
  // letters in lowercase only, so "(S) " is not taken for a step)
  let last = '';
  const steps = parts.flatMap((x) => x.split(/(?:^|\s+)[Tt]hen\s+/)).flatMap((x) => {
    const out: string[] = [];
    for (const s of x.split(/\s+(?=\d+\.\s|\(?(?:\d+|[ivx]+|[a-z])\)\s)/)) {
      // (a gas's, liquid's or solid's label stays with the name before it)
      if (out.length && out[out.length - 1].trim() && phaseLabel(s, last)) { out[out.length - 1] += ` ${s}`; continue; }
      out.push(s);
      last = /^\s*\(?(\d+|[ivx]+|[a-z])\)\s/.exec(s)?.[1] ?? last;
    }
    return out;
  });
  for (const part of steps) {
    let t = part.replace(/^\s*(?:\(?(?:\d+|[ivx]+|[a-z])\)|\d+\.(?=\s))\s*/, '').trim();
    if (!t) continue;
    const piece: ReagentPiece = { name: t, ...(withBrackets ? { text: t } : {}) };
    const amounts = /\s*\(([^()]*)\)\s*$/.exec(t);
    if (amounts) {
      let read = false;
      const unread: string[] = [];
      // (a decimal comma, "1,5 equiv", is one number; "1,500 equiv" may be either and is left as written, its
      // comma kept from the split as \u0001; any other comma parts two amounts, "2 M,1.5 equiv")
      for (const bit of amounts[1].replace(/(\d),(\d{1,2})(?![\d-])/g, '$1.$2').replace(/(\d),(?=\d)/g, '$1\u0001').split(/[;,]/)) {
        const eq = /^\s*(\d*\.?\d+)\s*(?:(?:mol(?:ar|e)?\s+)?equiv(?:alent)?s?|eq)\.?\s*$/i.exec(bit);
        const pc = /^\s*(\d*\.?\d+)\s*mol\s*%\s*$/i.exec(bit);
        const molar = /^\s*(\d*\.?\d+)\s*(?:M|mol\s?\/\s?[Ll])\b/.exec(bit);
        if (eq) { piece.equiv = Number(eq[1]); read = true; }
        else if (pc) { piece.equiv = Number(pc[1]) / 100; read = true; }
        else if (molar) { piece.conc = Number(molar[1]); read = true; if (saysPercent(bit)) unread.push(bit); }
        else unread.push(bit);
      }
      if (read) {
        t = t.slice(0, amounts.index).trim();
        // (the brackets go from the name, so a percentage in them that no one reads must be said: without it the mass is the pure compound's)
        const left = unread.map((x) => x.replace(/\u0001/g, ',').trim()).filter(Boolean), strong = left.length === 1 ? plainStrength(left[0], t) : undefined;
        if (strong !== undefined) piece.purity = strong;
        else { const said = left.filter((x) => saysPercent(x) || (piece.conc === undefined && saysStrength(x)) || hasOddNumber(x)); if (said.length) piece.percent = said.join(', '); else if (left.length) piece.others = left; }
      }
    }
    // (an amount with no brackets, before the name or after it: "5 mol% Pd2(dba)3", "1.2 equiv of NaH", "K2CO3 2 equiv")
    const first = /^(\d{1,3}(?:\.\d{1,3}|,\d{1,2})?|\.\d{1,3}) ?(equiv(?:alents?|s)?|eq|mol ?%)\.? (?:of )?(?=\S)/i.exec(t), last = first ? null : / (\d{1,3}(?:\.\d{1,3}|,\d{1,2})?|\.\d{1,3}) ?(equiv(?:alents?|s)?|eq|mol ?%)\.?$/i.exec(t);
    const bare = first ?? last, name = first ? t.slice(first[0].length) : t.slice(0, last?.index);
    // (only with a name of one word: "2 equiv each of NaH and MeI", "NaH 1 to 2 equiv" and "MeI 2 equiv 0 °C" are left as written)
    if (bare && piece.equiv === undefined && /^\S*[^\s,;:.–—-]$/.test(name) && /[A-Za-z]/.test(name) && !/^(?:each|total|excess|additional|another|extra|more|ca|up|per)$/i.test(name)) {
      piece.equiv = Number(bare[1].replace(',', '.')) / (/%/.test(bare[2]) ? 100 : 1);
      t = name;
    }
    piece.name = t;
    // (brackets alone, "(30% aq., 5 equiv)" on the line below "H2O2", name nothing)
    if (!t && withBrackets) out.push({ ...piece, name: '' });
    if (t) out.push(piece);
  }
  return out;
}

/** A number standing on its own (not a count inside a formula, as in N2H4 or CuSO4·5H2O) with a unit of temperature, time, pressure, power or wavelength. */
const AMOUNT_WITH_UNIT = /(?:^|\s)[−–-]?\d+(?:[.,]\d+)?(?:\s?[–-]\s?\d+(?:[.,]\d+)?)?\s*(?:°\s*[CF]?|[º˚o]\s?C|℃|K|h|hr|hrs|hours?|min|mins|minutes?|s|sec|d|days?|weeks?|atm|bar|psi|kPa|MPa|W|nm)(?![A-Za-z0-9])/;

/**
 * A piece of reagent text that is a condition of the step, not a species: a temperature, a time,
 * a pressure or wavelength, light or heat, room temperature, reflux or overnight, or the
 * atmosphere it is run under ("under N2", "Ar atmosphere"; a bare "N2" or "O2" is a species). A
 * species with an amount or pressure in brackets after it ("H2 (1 atm)") is the species.
 */
export function isCondition(text: string): boolean {
  // (runs of spaces read as one: the patterns below would try every split of a run, taking seconds at thousands of spaces)
  const whole = oneSpace(text).trim();
  // (what is in brackets says how much of what is before them, when anything is)
  const bare = whole.replace(/\s*\([^()]*\)/g, '').trim();
  const t = bare || whole;
  if (AMOUNT_WITH_UNIT.test(t)) return true;
  if (/\d\s*°/.test(t)) return true;
  if (/^(?:r\.?t\.?|(?:room|ambient) temp(?:erature|\.)?|reflux|overnight|o\/n|heat|Δ|hν|hv|light|blue LEDs?|microwave|sonication|dark|in the dark)$/i.test(t)) return true;
  return /^under\s+\S+/i.test(t) || /\s+atm(?:osphere)?$/i.test(t);
}

/** What a solution's strength says in brackets with no compound named: "30% (aq.)", "37% (w/w)", "35% (in water)", "30% (w/w, aq.)"; not "(aq. workup)". */
const STRENGTH_WORDS = /^(?:(?:aq\.?|aqueous|(?:w|wt|v|vol|m)\.?\/(?:w|wt|v|vol|m)\.?|wt\.?%?|by (?:weight|mass|volume)|in (?:water|H2O)|solution|soln\.?)(?:[,;] ?| |$)){1,4}$/i;
/** Compounds used as solutions of a strength, or that one with "aq." or "conc." before or after it; any other in brackets is what a yield was got with. */
const SOLD_AS_STRENGTH = /^(?:(?:aq\.?|aqueous|concd?\.?|concentrated|diluted?|fuming) ?)?(?:HCl|HBr|HI|HF|H2SO4|HNO3|H3PO4|HClO4|HBF4|H2O2|NH3|NH4OH|NaOH|KOH|NaOCl|NaClO|HCHO|CH2O|N2H4|TBHP|(?:t-?|tert-)BuOOH|oleum|(?:sulfuric|hydrochloric|hydrobromic|nitric|phosphoric|perchloric|hydrofluoric) acid|hydrogen peroxide|ammonia|formaldehyde|formalin|bleach|sodium hydroxide|sodium hypochlorite)(?: \(?aq\.?)?$/i;

/**
 * Whether a piece of reagent text is a strength and no yield, "98% (H2SO4)": with the compound it is of named
 * ('named'), or without ("30% (aq.)", 'bare'). Ethanol is one at the strengths it is sold at (95 or 96%, and 70%):
 * at another percentage it is the solvent of a yield, as are methanol and the rest.
 */
export function strength(text: string): 'named' | 'bare' | null {
  // (a formula's digits lowered, as a caption over an arrow gives them: 98% (H₂SO₄))
  const m = /^(\d+(?:[.,]\d+)?(?: ?[–-] ?\d+(?:[.,]\d+)?)?) ?%((?: ?\([^()]*\)){1,3})$/.exec(plainDigits(oneSpace(text).trim()));
  if (!m) return null;
  const inside = [...m[2].matchAll(/\(([^()]*)\)/g)].map((x) => x[1].trim());
  const named = (x: string): boolean => SOLD_AS_STRENGTH.test(x.replace(/ (?:in (?:water|H2O)|solution)$/i, '')) || (/^(?:EtOH|ethanol)$/i.test(x) && /^(?:9[56](?: ?[–-] ?9[56])?|70)$/.test(m[1]));
  // (how much of it, 98% (H2SO4) (2 equiv), beside its name)
  const amount = (x: string): boolean => inside.some(named) && /^\d+(?:\.\d+)? ?(?:equiv\.?|eq\.?|[mµμ]?L|m?mol|m?g)$/.test(x);
  if (!inside.every((x) => STRENGTH_WORDS.test(x) || named(x) || amount(x))) return null;
  return inside.some(named) ? 'named' : 'bare';
}

/**
 * A piece of reagent text that says how the step went, not a species: a yield, conversion, ee, de,
 * er, dr or E/Z ratio ("85%", "96% ee", "dr 10:1", "NMR yield 85%", "68% over 2 steps"). "10% HCl"
 * and "5% Pd/C" are species, as is a strength with what it is of in brackets ("30% (aq.)", "98% (H2SO4)").
 */
export function isStepResult(text: string): boolean {
  if (strength(text)) return false;
  // (a decimal comma, "85,5%", and "e.e." and "d.e." read as "ee" and "de")
  const whole = oneSpace(text).trim().replace(/(\d),(?=\d)/g, '$1.').replace(/\b([ed])\. ?e\.?(?![A-Za-z])/gi, '$1e');
  // (a ratio with its name in brackets, "95:5 (dr)", "dr (95:5)")
  const t = whole.replace(/^([<>≥≤~]? ?\d+(?:\.\d+)? ?: ?\d+(?:\.\d+)?) ?\((e\.?r\.?|d\.? ?r\.?|r\.?r\.?|E[/:]Z|Z[/:]E)\)$/i, '$1 $2')
    .replace(/^(e\.?r\.?|d\.? ?r\.?|r\.?r\.?|E[/:]Z|Z[/:]E) ?\(([<>≥≤~]? ?\d+(?:\.\d+)? ?: ?\d+(?:\.\d+)?)\)$/i, '$1 $2')
    .replace(/\s*\([^()]*\)/g, '').trim() || whole.replace(/^\(|\)$/g, '').trim();
  // ("ca. 80%", "71% combined yield", "87% after recrystallization")
  const after = /^(?:ca\. ?|[<>≥≤~≈] ?)?\d+(?:\.\d+)? ?%(.*)$/i.exec(t)?.[1];
  if (after !== undefined && !/[A-Za-z]\d/.test(after) && YIELD_WORDS.test(withoutOrdinary(after))) return true;
  return /^[<>≥≤~]? ?\d+(?:\.\d+)?(?: ?[–-] ?\d+(?:\.\d+)?)? ?%(?: ?(?:(?:isolated |NMR |GC |HPLC )?yield|ee|de|brsm|conv(?:ersion|\.)?))?(?:,? (?:over|for|in) (?:\d+|two|three|four|five|six) steps)?$/i.test(t)
    || /^(?:(?:isolated |NMR |GC |HPLC )?yield|ee|de|conv(?:ersion|\.)?) ?[:=]? ?[<>≥≤~]? ?\d+(?:\.\d+)? ?%$/i.test(t)
    || /^[<>≥≤~]? ?\d+(?:\.\d+)? ?: ?\d+(?:\.\d+)? ?(?:e\.?r\.?|d\.? ?r\.?|r\.?r\.?|E[/:]Z|Z[/:]E)$/i.test(t)
    || /^(?:e\.?r\.?|d\.? ?r\.?|r\.?r\.?|E[/:]Z|Z[/:]E) ?[:=]? ?[<>≥≤~]? ?\d+(?:\.\d+)? ?: ?\d+(?:\.\d+)?$/i.test(t);
}

/**
 * A workbook with one sheet, "Stoichiometry": a heading row, then a row for each species. The
 * first starting material (or, with none, the first row with a weight) is the reference: 1 equivalent (or its own, where written) and
 * `mmol` millimoles, typed in; every other row's millimoles are its equivalents times that.
 * Rows given as Conditions are not species: their text goes on one Conditions line under the table.
 */
export function stoichiometryBook(given: readonly StoichRow[], mmol = 1): Workbook {
  const rows = given.filter((r) => r.role !== 'Conditions');
  const conditions = given.filter((r) => r.role === 'Conditions').map((r) => r.name.trim()).filter(Boolean).join(', ');
  const wb = new Workbook(['Stoichiometry']);
  const sh = wb.sheets[0];
  wb.edit('Stoichiometry Table', () => {
    STOICH_HEADINGS.forEach((h, c) => sh.setInput(0, c, h));
    sh.patchStyle({ r1: 0, c1: 0, r2: 0, c2: STOICH_HEADINGS.length - 1 }, { bold: true });
    // the reference row (sheet row index): the first starting material with a weight or drawn with an
    // R group (its weight typed by hand), else one that couldn't be read, "1a", where a reagent has equivalents of it written,
    // else the first row with a weight and no other equivalents written, else the first drawn with one
    const sm = rows.findIndex((r) => r.role === 'Starting material' && (r.mw || r.generic));
    const unread = rows.some((r) => r.equiv !== undefined) ? rows.findIndex((r) => r.role === 'Starting material') : -1;
    const whole = rows.findIndex((r) => r.mw && (r.equiv ?? 1) === 1), weighed = whole >= 0 ? whole : rows.findIndex((r) => r.mw);
    const refRow = (sm >= 0 ? sm : unread >= 0 ? unread : weighed >= 0 ? weighed : rows.findIndex((r) => r.generic)) + 1;
    // (every row with other equivalents written, "5 mol% DMAP, 2 equiv Et3N": the reference keeps its own)
    const refEquiv = sm >= 0 || unread >= 0 ? 1 : rows[refRow - 1]?.equiv || 1, per = refEquiv === 1 ? '' : `/$E$${refRow + 1}`;
    rows.forEach((r, i) => {
      const y = i + 1, n = y + 1;
      // (text kept as text: a compound numbered 2 or 1/2 is a name, not a number or a date)
      sh.setInput(y, 0, valueInput(r.name));
      sh.setInput(y, 1, r.role);
      if (r.formula) sh.setInput(y, 2, valueInput(r.formula));
      if (r.conc) sh.setInput(y, 9, String(r.conc));
      // (a strength that isn't read: no mass, rather than the pure compound's, until a purity is typed; nor where "55 wt%" is typed over one that was read)
      const isAsked = !!r.percent && r.purity === undefined, isDiluted = isAsked || r.purity !== undefined;
      if (r.purity !== undefined) sh.setInput(y, 7, String(r.purity));
      if (isAsked) sh.setNote(y, 7, { kind: 'note', author: '', date: '', text: `The drawing says “${r.percent}”. Type the purity here in % by mass, as 60 or 60% (0.6 is read as 60% too; 100 if that is no purity). The mass stays empty until then.`, noAuthorLine: true });
      if (r.equivNote) sh.setNote(y, 4, { kind: 'note', author: '', date: '', text: r.equivNote, noAuthorLine: true });
      const overPurity = `IF(OR(H${n}="",NOT(ISNUMBER(H${n}))),F${n}*D${n},IF(H${n}<=0,F${n}*D${n},IF(H${n}<=1,F${n}*D${n}/H${n},F${n}*D${n}*100/H${n})))`;
      const mass = isDiluted ? `IF(NOT(ISNUMBER(H${n})),"",IF(H${n}<=0,"",${overPurity}))` : overPurity;
      const solution = `IF(ISNUMBER(J${n}),J${n}>0,FALSE)`;
      // (a density of 0 or text, or a mass that is text, leaves the volume empty, not #DIV/0! or #VALUE!)
      const volume = `IF(${solution},1000*F${n}/J${n},IF(NOT(AND(ISNUMBER(I${n}),ISNUMBER(G${n}))),"",IF(I${n}<=0,"",G${n}/I${n})))`;
      if (!r.mw) {
        // a species the engine couldn't read (Rh(acac)(CO)2, dioxane): its weight is typed in by
        // hand, and the row works out as the others do once it is (and its equivalents, if not written)
        if (y === refRow) { sh.setInput(y, 4, String(refEquiv)); sh.setInput(y, 5, String(mmol * refEquiv)); }
        else {
          if (r.equiv !== undefined) sh.setInput(y, 4, String(r.equiv));
          sh.setInput(y, 5, `=IF(E${n}="","",E${n}${per}*$F$${refRow + 1})`);
        }
        sh.setInput(y, 6, `=IF(OR(D${n}="",F${n}=""),"",${mass})`);
        sh.setInput(y, 10, `=IF(F${n}="","",IF(AND(G${n}="",NOT(${solution})),"",${volume}))`);
        return;
      }
      sh.setInput(y, 3, r.mw.toFixed(2));
      if (y === refRow) { sh.setInput(y, 4, String(refEquiv)); sh.setInput(y, 5, String(mmol * refEquiv)); }
      else { sh.setInput(y, 4, String(r.equiv ?? 1)); sh.setInput(y, 5, `=E${n}${per}*$F$${refRow + 1}`); }
      // mass weighed out: the compound's own mass over its purity. 98, 98% and 0.98 all mean 98%
      // (a number of 1 or less is a fraction); empty, 0 or text: pure
      sh.setInput(y, 6, `=${mass}`);
      // volume: of the solution when a concentration is given (mmol ÷ mol/L = mL), else of the liquid
      // from its density (a concentration of 0 or text, as "neat", counts as none given)
      sh.setInput(y, 10, `=${volume}`);
    });
    const g = yieldRows(rows.length, !!conditions);
    // the conditions, on a line of their own under the table (not a row of it: they have no amounts)
    if (conditions) {
      sh.setInput(g.conditions, 0, 'Conditions');
      sh.setInput(g.conditions, 1, valueInput(conditions));
      sh.patchStyle({ r1: g.conditions, c1: 0, r2: g.conditions, c2: 0 }, { bold: true });
    }
    // the first product with a calculated or hand-entered weight supplies the yield
    const p = rows.findIndex((r) => r.role === 'Product' && (r.mw || r.generic));
    if (p >= 0) {
      const pr = p + 2;
      const iso = `D${g.isolated + 1}`;
      sh.setInput(g.isolated, 0, 'Product isolated (mg)');
      // (from the product's own theoretical mass, not column G: a purity typed on its row doesn't change the yield)
      sh.setInput(g.yield, 0, 'Yield (%)');
      // (blank, not #DIV/0! or #VALUE!, until the three are numbers and the theoretical mass isn't 0)
      sh.setInput(g.yield, 3, `=IF(NOT(AND(ISNUMBER(${iso}),ISNUMBER(F${pr}),ISNUMBER(D${pr}))),"",IF(F${pr}*D${pr}<=0,"",100*${iso}/(F${pr}*D${pr})))`);
      sh.patchStyle({ r1: g.yield, c1: 3, r2: g.yield, c2: 3 }, { numFmt: '0.0' });
    }
    sh.patchStyle({ r1: 1, c1: 3, r2: rows.length, c2: 3 }, { numFmt: '0.00' });
    sh.patchStyle({ r1: 1, c1: 5, r2: rows.length, c2: 6 }, { numFmt: '0.00' });
    sh.patchStyle({ r1: 1, c1: 10, r2: rows.length, c2: 10 }, { numFmt: '0.0' });
    // the purity as it is read: 98, 98% and 0.98 all show as 98.0%
    sh.patchStyle({ r1: 1, c1: 7, r2: rows.length, c2: 7 }, { numFmt: '[<=1]0.0%;0.0"%"' });
    [200, 130, 110, 90, 60, 70, 80, 75, 100, 75, 90].forEach((w, c) => sh.setColWidth(c, w));
  });
  return wb;
}
