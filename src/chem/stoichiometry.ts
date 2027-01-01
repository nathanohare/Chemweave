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
  /** Its purity written with it, as "NaH (60% in mineral oil)" (% by mass; else pure). */
  purity?: number;
  /** A percentage written with it that can't be told from a loading or a yield, "50 wt%": no mass is given until its purity is typed. */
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
export interface ReagentPiece { name: string; equiv?: number; conc?: number; purity?: number; percent?: string }

/** Reagents sold as a part of what is weighed, whose "60%" or "30% aq." is by mass. Beside any other, a percentage alone may be a yield. */
const SOLD_IMPURE = /^(?:NaH|KH|(?:m-?|3-?)CPBA|H2O2|HCl|HBr|HI|HF|H2SO4|HNO3|H3PO4|HClO4|TBHP|(?:t-?|tert-)BuOOH)$/i;
/** What may stand after a purity's percent sign. */
const AFTER_PERCENT = /^(?:w\/w )?(?:(?:dispersion |suspension )?(?:in )?(?:(?:mineral |min\. |paraffin )?oil|water|H[2₂]O)|(?:oil )?dispersion|purity|pure|(?:w\/w )?(?:aq\.?|aqueous)(?: solution| soln\.?)?|w\/w|by (?:weight|mass)|solution|)\.?$/i;
/** The purity a note in brackets gives: "60% in mineral oil", "95% purity", "50 wt% aq.", or "77%" of one sold so; else undefined. */
function purityOf(note: string, name: string): number | undefined {
  const m = /^\s?(\d{1,2}(?:[.,]\d+)?)\s?((?:wt|mass|weight)\.?-?\s?)?%\s?([^%]{0,40})$/i.exec(oneSpace(note)), after = m?.[3].trim() ?? '';
  if (!m || !AFTER_PERCENT.test(after)) return undefined;
  const isSaid = /oil|dispersion|pur/i.test(after) || (/aq|water|H[2₂]O/i.test(after) && (!!m[2] || /w\/w/i.test(after)));
  const n = Number(m[1].replace(',', '.'));
  // (the column reads a number of 1 or less as a fraction: 1% is 0.01 there)
  return !(n > 0) || !(isSaid || SOLD_IMPURE.test(name.replace(/[₀-₉]/g, (d) => String(d.charCodeAt(0) - 0x2080)))) ? undefined : n <= 1 ? n / 100 : n;
}
/** A percentage in a text that is no mol %, ee, yield or the like: it may be a purity. */
const percentIn = (text: string): string | undefined => {
  const m = /[<>≤≥~]?\s?\d+(?:[.,]\d+)?\s?(?!mol)(?:[A-Za-z][A-Za-z./-]{0,7}\s?)?%(?!\s?(?:(?:ee|e\.e|de|d\.e|D|RH)(?![A-Za-z])|yield|conv))/i.exec(text);
  return !m || /(?:^|[\s(])(?:ee|de|yield)[\s:=]{0,3}$/i.test(text.slice(Math.max(0, m.index - 10), m.index)) ? undefined : m[0].trim();
};

const AMOUNT_FIRST = /^(\d+(?:\.\d+|,\d{1,2})?|\.\d+) ?(equiv(?:alent)?s?\.?|eq\.?|mol ?%) (?:of )?(?!in )((?:[A-Za-z([]|\d+(?:,\d+)*-|\d+(?:\.\d+)? ?M ).*)$/i, AMOUNT_LAST = /^(.*[A-Za-z0-9₀-₉⁺⁻)\]]) (\d+(?:\.\d+|,\d{1,2})?|\.\d+) ?(equiv(?:alent)?s?\.?|eq\.?|mol ?%)$/i;
/** What is left of a text that says more than one reagent's amount: "NaH 2 x", "LDA 1.1 to", "each of NaH and MeI". */
const NOT_ONE = /\d ?[x×](?: |$)|(?:^| )(?:[x×+]|to|or|and|each|of|up|ca\.?|about)(?: |$)|equiv|\beq\b|\bmol ?%/i;
/** What a concentration may be of without naming a reagent: "c 0.1 M", "[S] 0.1 M", and "4M MS" (sieves, whose Å was typed so). */
const NO_SOLUTE = /^(?:c|conc\.?|\[.*|MS)$/i;
const MOLAR_FIRST = /^(\d+(?:\.\d+|,\d{1,2})?|\.\d+) ?M (?:aq\.? |aqueous )?(?!in |solution)([A-Za-z([][^ ]*)(?: \(?aq\.?\)?| in [^ ]+(?: (?:ether|acetate|acid|alcohol))?)?$/;
/** ("THF 0.1 M" is the reaction's concentration, so one after the name needs its solvent.) */
const MOLAR_LAST = /^([^ ]+) (\d+(?:\.\d+|,\d{1,2})?|\.\d+) ?M(?: aq\.?| in [^ ]+(?: (?:ether|acetate|acid|alcohol))?)$/;

/**
 * A reagent with its amount or purity written beside the name instead of in brackets after it: "K2CO3 2 equiv", "5 mol% Pd(OAc)2",
 * "4 M HCl in dioxane", "n-BuLi 2.5 M in hexanes", "NaH (60%)". One with none of these is given back as it is.
 */
export function looseAmount(piece: ReagentPiece): ReagentPiece {
  const { name } = piece, num = (v: string): number => Number(v.replace(',', '.'));
  if (name.length > 200) return piece;
  if (piece.equiv === undefined) {
    const first = AMOUNT_FIRST.exec(name), last = first ? null : AMOUNT_LAST.exec(name);
    const [v, unit, rest] = first ? [first[1], first[2], first[3]] : last ? [last[2], last[3], last[1]] : ['', '', ''];
    if (v && !NOT_ONE.test(rest)) return looseAmount({ ...piece, name: rest, equiv: /%$/.test(unit) ? num(v) / 100 : num(v) });
  }
  if (piece.conc !== undefined || piece.purity !== undefined) return piece;
  // (M is mol/L; "4 M HCl in dioxane" is HCl)
  const first = MOLAR_FIRST.exec(name), last = first ? null : MOLAR_LAST.exec(name);
  if (first && !NO_SOLUTE.test(first[2])) return { ...piece, name: first[2], conc: num(first[1]) };
  if (last && !NO_SOLUTE.test(last[1])) return { ...piece, name: last[1], conc: num(last[2]) };
  // (not a bracket with no name before it, on a line of its own)
  const pure = /[^\s(] ?\(([^()]{1,60})\)$/.test(name) ? / ?\(([^()]{1,60})\)$/.exec(name) : null, inside = pure ? /^(\d+(?:\.\d+|,\d{1,2})?|\.\d+) ?M(?: aq\.?| in [^,;]+)?$/.exec(pure[1]) : null;
  if (inside) return looseAmount({ ...piece, name: name.slice(0, pure!.index), conc: num(inside[1]) });
  // ("NaH 1.2 equiv (60%)": the name without its amount says what is sold so)
  const bare = pure ? looseAmount({ ...piece, name: name.slice(0, pure.index) }) : piece, purity = pure ? purityOf(pure[1], bare.name) : undefined;
  if (purity !== undefined) return { ...bare, purity };
  const percent = percentIn(name);
  return percent && !piece.percent ? { ...piece, percent } : piece;
}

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
 * a name is read: equivalents ("1.2 equiv", "1.2 eq."), mol % (as equivalents) and a solution's
 * molarity ("2.5 M in hexanes").
 */
export function reagentPieces(textIn: string): ReagentPiece[] {
  // (runs of spaces read as one: the patterns below would try every split of a run, taking seconds at thousands of spaces)
  const text = romanSteps(oneSpace(textIn.replace(/[\u00a0\u2009\u202f]/g, ' ')));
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
    const piece: ReagentPiece = { name: t };
    const amounts = /\s*\(([^()]*)\)\s*$/.exec(t);
    if (amounts) {
      let read = false;
      // (a decimal comma, "1,5 equiv", is one number; "1,500 equiv" may be either and is left as written, its
      // comma kept from the split as \u0001; any other comma parts two amounts, "2 M,1.5 equiv")
      for (const bit of amounts[1].replace(/(\d),(\d{1,2})(?!\d)/g, '$1.$2').replace(/(\d),(?=\d)/g, '$1\u0001').split(/[;,]/)) {
        const eq = /^\s*(\d*\.?\d+)\s*(?:(?:mol(?:ar|e)?\s+)?equiv(?:alent)?s?|eq)\.?\s*$/i.exec(bit);
        const pc = /^\s*(\d*\.?\d+)\s*mol\s*%\s*$/i.exec(bit);
        const molar = /^\s*(\d*\.?\d+)\s*M\b/.exec(bit);
        if (eq) { piece.equiv = Number(eq[1]); read = true; }
        else if (pc) { piece.equiv = Number(pc[1]) / 100; read = true; }
        else if (molar) { piece.conc = Number(molar[1]); read = true; }
        else {
          const purity = purityOf(bit, looseAmount({ name: t.slice(0, amounts.index).trim() }).name), percent = purity === undefined ? percentIn(bit) : undefined;
          if (purity !== undefined) piece.purity = purity;
          if (percent) piece.percent = percent;
        }
      }
      if (read) t = t.slice(0, amounts.index).trim(); else { delete piece.purity; delete piece.percent; }
    }
    piece.name = t;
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
const SOLD_AS_STRENGTH = /^(?:(?:aq\.?|aqueous|conc\.?|concentrated|dilute|fuming) ?)?(?:HCl|HBr|HI|HF|H2SO4|HNO3|H3PO4|HClO4|HBF4|H2O2|NH3|NH4OH|NaOH|KOH|NaOCl|NaClO|HCHO|CH2O|N2H4|TBHP|(?:t-?|tert-)BuOOH|oleum|(?:sulfuric|hydrochloric|hydrobromic|nitric|phosphoric|perchloric|hydrofluoric) acid|hydrogen peroxide|ammonia|formaldehyde|formalin|bleach|sodium hydroxide|sodium hypochlorite)(?: \(?aq\.?)?$/i;

/**
 * Whether a piece of reagent text is a strength and no yield, "98% (H2SO4)": with the compound it is of named
 * ('named'), or without ("30% (aq.)", 'bare'). Ethanol is one at the strengths it is sold at (95 or 96%, and 70%):
 * at another percentage it is the solvent of a yield, as are methanol and the rest.
 */
export function strength(text: string): 'named' | 'bare' | null {
  // (a formula's digits lowered, as a caption over an arrow gives them: 98% (H₂SO₄))
  const m = /^(\d+(?:[.,]\d+)?(?: ?[–-] ?\d+(?:[.,]\d+)?)?) ?%((?: ?\([^()]*\)){1,3})$/.exec(oneSpace(text).trim().replace(/[₀-₉]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0x2050)));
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
  return /^[<>≥≤~]? ?\d+(?:\.\d+)?(?: ?[–-] ?\d+(?:\.\d+)?)? ?%(?: ?(?:(?:isolated |NMR |GC |HPLC )?yield|ee|de|brsm|conv(?:ersion|\.)?))?(?:,? (?:over|for|in) (?:\d+|two|three|four|five|six) steps)?$/i.test(t)
    || /^(?:(?:isolated |NMR |GC |HPLC )?yield|ee|de|conv(?:ersion|\.)?) ?[:=]? ?[<>≥≤~]? ?\d+(?:\.\d+)? ?%$/i.test(t)
    || /^[<>≥≤~]? ?\d+(?:\.\d+)? ?: ?\d+(?:\.\d+)? ?(?:e\.?r\.?|d\.? ?r\.?|r\.?r\.?|E[/:]Z|Z[/:]E)$/i.test(t)
    || /^(?:e\.?r\.?|d\.? ?r\.?|r\.?r\.?|E[/:]Z|Z[/:]E) ?[:=]? ?[<>≥≤~]? ?\d+(?:\.\d+)? ?: ?\d+(?:\.\d+)?$/i.test(t);
}

/**
 * A workbook with one sheet, "Stoichiometry": a heading row, then a row for each species. The
 * first starting material (or the first row with a weight) is the reference: 1 equivalent and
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
    // R group (its weight typed by hand), else the first row with a weight, else the first drawn with one
    const sm = rows.findIndex((r) => r.role === 'Starting material' && (r.mw || r.generic));
    const weighed = rows.findIndex((r) => r.mw);
    const refRow = (sm >= 0 ? sm : weighed >= 0 ? weighed : rows.findIndex((r) => r.generic)) + 1;
    rows.forEach((r, i) => {
      const y = i + 1, n = y + 1;
      // (text kept as text: a compound numbered 2 or 1/2 is a name, not a number or a date)
      sh.setInput(y, 0, valueInput(r.name));
      sh.setInput(y, 1, r.role);
      if (r.formula) sh.setInput(y, 2, valueInput(r.formula));
      if (r.conc) sh.setInput(y, 9, String(r.conc));
      if (r.purity) sh.setInput(y, 7, String(r.purity));
      if (r.percent && !r.purity) sh.setNote(y, 7, { kind: 'note', author: '', date: '', text: `The drawing says “${r.percent}”. If that is the purity, type it here; if not, type 100. The mass is left empty until then.`, noAuthorLine: true });
      if (r.equivNote) sh.setNote(y, 4, { kind: 'note', author: '', date: '', text: r.equivNote, noAuthorLine: true });
      const pure = `IF(OR(H${n}="",NOT(ISNUMBER(H${n}))),F${n}*D${n},IF(H${n}<=0,F${n}*D${n},IF(H${n}<=1,F${n}*D${n}/H${n},F${n}*D${n}*100/H${n})))`;
      const mass = r.percent && !r.purity ? `IF(H${n}="","",${pure})` : pure;
      const solution = `IF(ISNUMBER(J${n}),J${n}>0,FALSE)`;
      // (a density of 0 or text, or a mass that is text, leaves the volume empty, not #DIV/0! or #VALUE!)
      const volume = `IF(${solution},1000*F${n}/J${n},IF(NOT(AND(ISNUMBER(I${n}),ISNUMBER(G${n}))),"",IF(I${n}<=0,"",G${n}/I${n})))`;
      if (!r.mw) {
        // a species the engine couldn't read (Rh(acac)(CO)2, dioxane): its weight is typed in by
        // hand, and the row works out as the others do once it is (and its equivalents, if not written)
        if (y === refRow) { sh.setInput(y, 4, '1'); sh.setInput(y, 5, String(mmol)); }
        else {
          if (r.equiv !== undefined) sh.setInput(y, 4, String(r.equiv));
          sh.setInput(y, 5, `=IF(E${n}="","",E${n}*$F$${refRow + 1})`);
        }
        sh.setInput(y, 6, `=IF(OR(D${n}="",F${n}=""),"",${mass})`);
        sh.setInput(y, 10, `=IF(F${n}="","",IF(AND(G${n}="",NOT(${solution})),"",${volume}))`);
        return;
      }
      sh.setInput(y, 3, r.mw.toFixed(2));
      if (y === refRow) { sh.setInput(y, 4, '1'); sh.setInput(y, 5, String(mmol)); }
      else { sh.setInput(y, 4, String(r.equiv ?? 1)); sh.setInput(y, 5, `=E${n}*$F$${refRow + 1}`); }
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
