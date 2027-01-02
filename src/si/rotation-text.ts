// What stands in brackets after an optical rotation, "[α]D20 +12.5 (c 1.0, CHCl3; >99% ee)", for Import SI: its
// concentration, solvent, temperature and wavelength. A box is only filled from a piece read to its end: a number with anything
// after it that isn't known (a unit, an exponent, a range) is no concentration. What is read as none of these is given back as text, so nothing is lost.

import { pushAll } from '../io/min-max';
import { trimEndChars } from '../text/space-runs';
import { rotationWavelength } from './fields';

/** What the brackets say; `left` is what no box holds. */
export interface RotationBrackets { c?: string; solvent?: string; temperature?: string; wavelength?: string; left: string[] }

const D_LINE = /^589(?:\.[0-6]\d*)?$/;
/** Solvents by name, abbreviation or formula, each a word of its own (SPACED ones first made one). */
const SOLVENT = new Set(`chcl3 chloroform ch2cl2 dcm dce dichloromethane 1,2-dichloroethane dichloroethane cl(ch2)2cl clch2ch2cl ccl4 cs2 thf 2-methf 2-methyltetrahydrofuran tetrahydrofuran
  meoh etoh proh n-proh i-proh iproh 2-proh ipa buoh n-buoh i-buoh s-buoh t-buoh tbuoh methanol ethanol propanol 1-propanol 2-propanol n-propanol isopropanol i-propanol butanol 1-butanol n-butanol t-butanol tert-butanol isopropylalcohol tfe hfip trifluoroethanol
  mecn acn acetonitrile acetone me2co (ch3)2co ch3coch3 mek 2-butanone butanone et2o ether diethylether mtbe tbme cpme methyltert-butylether petroleumether dioxane 1,4-dioxane glyme dme
  etoac acoet ea ethylacetate methylacetate meoac acoh hoac aceticacid ch3cooh ch3co2h tfa trifluoroaceticacid cf3cooh cf3co2h formicacid hcooh hco2h
  benzene phh toluene phme xylene xylenes mesitylene phcl chlorobenzene phcf3 anisole hexane hexanes n-hexane pentane n-pentane heptane heptanes n-heptane cyclohexane isooctane i-octane octane
  water h2o d2o dmso dmf dma dmac nmp dimethylsulfoxide dimethylformamide n,n-dimethylformamide dimethylacetamide n,n-dimethylacetamide n-methylpyrrolidone hmpa pyridine py c5h5n meno2 nitromethane et3n triethylamine morpholine
  hcl naoh koh h2so4 hno3 nh3 nh4oh aqnh3 h3po4 hclo4 nacl na2co3 nahco3 pbs buffer cdcl3 cd2cl2 cd3od cd3cn dmso-d6 d6-dmso acetone-d6 methylenechloride methylenedichloride carbontetrachloride carbondisulfide
  2-me-thf sulfolane trifluorotoluene benzotrifluoride benzonitrile phcn cyclopentane cyclohexanone cumene decalin diglyme triglyme diisopropylether ipr2o i-pr2o dibutylether bu2o nitrobenzene phno2 bromobenzene fluorobenzene 1,2-dichlorobenzene o-dichlorobenzene
  propylenecarbonate ethyleneglycol glycerol formamide 2,2,2-trifluoroethanol cf3ch2oh (cf3)2choh hexafluoroisopropanol 1,1,2,2-tetrachloroethane tetrachloroethane trichloroethylene octanol 1-octanol pentanol 1-pentanol isobutanol`.split(/\s+/));
const SPACED = /\b(ethyl|methyl|acetic|trifluoroacetic|formic|diethyl|petroleum|isopropyl|diisopropyl|dibutyl|propylene|ethylene|dimethyl|methylene|carbon|methyl tert-butyl)\s(tert-butyl|acetate|acid|ether|alcohol|sulfoxide|formamide|chloride|dichloride|tetrachloride|disulfide|carbonate|glycol)\b/gi;
const FORMULA = /^(?!(?:CO|CHO|COOH|CO2H|CN)$)C\d{0,2}(?:[HDFNO]|Cl|Br|S)[A-Z\dlr()]{0,12}$/;
/** What a solvent is said with: "abs. EtOH", "1 M HCl", "95% EtOH", "MeOH/H2O 1:1 v/v". */
const BESIDE = /^(?:abs|absolute|dry|anhydrous|aq|aqueous|distilled|spectroscopic|hplc|grade|sat|saturated|v\/v|and|with|containing|phosphate|ph|m|n|%|=|\d+(?:[.,]\d+)?[mn%]?|\d+(?:\.\d+)?(?::\d+(?:\.\d+)?)+)$/;

/** Whether a text is the name of a solvent, or of a mixture of them, and nothing else. */
export function isSolventText(text: string): boolean {
  if (text.length > 80) return false;
  let named = false;
  const is = (w: string): boolean => SOLVENT.has(w.replace(/[₀-₉]/g, (d) => String(d.charCodeAt(0) - 0x2080)).toLowerCase()) || FORMULA.test(w);
  const fits = (w: string): boolean | null => (!w || BESIDE.test(w.toLowerCase()) ? null : is(w));
  for (const word of text.replace(/\bN,\sN-/, 'N,N-').replace(SPACED, '$1$2').replace(SPACED, '$1$2').split(/,?\sv\/v|[\s/+]+/)) {
    // (the brackets of "MeOH (9:1)", not those of "(CH3)2CO"; "CHCl3-MeOH" and "MeOH:H2O" are two)
    const w = is(word) ? word : word.replace(/^\(|^\[D\d{1,2}\]-?/i, '').replace(/[).:]{1,3}$/, ''), whole = fits(w), parts = whole === false ? w.split(/[-–:]/).map(fits) : [whole];
    if (parts.includes(false)) return false;
    if (parts.includes(true)) named = true;
  }
  return named;
}

/** A number written with its point `by` places to the right (to the left when negative): "1.0" by −1 is "0.10". */
function movePoint(n: string, by: number): string {
  const [whole, part = ''] = n.split('.'), at = whole.length + by, digits = whole + part;
  const all = at <= 0 ? '0'.repeat(1 - at) + digits : digits.padEnd(at, '0'), cut = Math.max(at, 1);
  return all.slice(0, cut).replace(/^0+(?=\d)/, '') + (all.length > cut ? `.${all.slice(cut)}` : '');
}

/** To `digits` significant digits, with no exponent. */
const significant = (x: number, digits: number): string => { const t = x.toPrecision(Math.min(digits, 9)); return /e/.test(t) ? String(Number(t)) : t; };

const MASS: Record<string, number> = { ng: -9, 'µg': -6, 'μg': -6, ug: -6, mg: -3, MG: -3, g: 0, G: 0, kg: 3 }, VOLUME: Record<string, number> = { 'µl': -3, 'μl': -3, ul: -3, ml: 0, cm: 0, dl: 2, l: 3, dm: 3, m: 6 };
/** "mg/mL", "g/100 mL", "mg mL−1", "g dm−3", "mg in 2 mL", "mg (2 mL)−1" after a number. */
const PER = /^\s?(ng|[µμu]g|mg|MG|kg|g|G)(?:\s?([/·∙⋅•*.×]|per\s|in\s)\s?|\s)\(?\s?(?:(\d{1,5}(?:\.\d{1,4})?)\s?)?([µμu]L|[mM][lL]|d[lL]|[lL]|(?:cm|dm|m)(?=\s?[-−–⁻]?\s?[3³]))\s?\)?\s?([-−–⁻]?\s?[13¹³])?(?![A-Za-z\d])/;
/** The same in brackets of its own, "c 1.0 (mg/mL)" and "c (g/100 mL) = 1.0". */
const PER_IN_BRACKETS = /^\s?[([]\s?([^()[\]]{3,14})[)\]]/;

/** A concentration in g/100 mL, as [α] has it, from its number and the unit after it ("1.0" and "mg/mL in CHCl3": 0.10), and how much of that is the unit; null where no mass in a volume stands there. */
function per100ml(n: string, after: string): { c: string; used: number } | null {
  const own = PER_IN_BRACKETS.exec(after), unit = PER.exec(own ? own[1] : after);
  // (with nothing between them it is "per" by its exponent: not the "g l = 1 dm" of a cell's length)
  // (and by the one of its unit: "mL−1", "cm−3")
  if (!unit || !(unit[2] || /^\s?[-−–⁻]/.test(unit[5] ?? '')) || (unit[5] && /[3³]$/.test(unit[5]) !== /m$/.test(unit[4])) || (own && unit[0].length < own[1].trimEnd().length)) return null;
  const by = MASS[unit[1]] + 2 - VOLUME[unit[4].toLowerCase()], per = unit[3] ?? '1';
  if (!(Number(per) > 0)) return null;
  // (a power of ten moves the decimal point, so the digits given stay as they are)
  const ten = /^(10*)(?:\.0+)?$/.exec(per);
  const c = ten ? movePoint(n, by - (ten[1].length - 1)) : significant(Number(n) * 10 ** by / Number(per), Math.max(2, n.replace(/^[0.]+/, '').replace('.', '').length));
  return { c, used: own ? own[0].length : unit[0].length };
}

/** Another measurement than this one, to the end of the brackets: "lit. +12.0, c 0.5, MeOH". */
const LITERATURE = /(?:^|[\s;,([])(?:lit|litt|literature|reported|published|previously|references?|refs?|natural|authentic|known|cf)(?![A-Za-z\d-])/i;
/** An ee, er, de or dr said beside a rotation: ">99% ee", "99% e.e.", "98:2 e.r.", "enantiomeric ratio 98:2". */
const EE_OR_DR = /(?:%|\d)\s?[ed]\.?\s?[er](?![A-Za-z-])|^[ed]\.?\s?[er]\.?[\s=:<>≥≤]{0,4}\d|\b(?:enantiomeric|diastereomeric|optical)(?:ly)?\s(?:excess|ratio|purity|pure)\b/i;
/** The line it was measured at ("546 nm", "at λ = 546", "Hg 546 nm") and the temperature ("25 °C", "T = 25 °C"). */
const LINE_NM = /^(?:at\s)?(?:(?:(?:λ|Hg)\s?[=:]?\s?)(\d{3,4}(?:\.\d{1,3})?)(?:\s?nm)?|(\d{3,4}(?:\.\d{1,3})?)\s?nm)$/, CELSIUS = /^(?:at\s|T\s?=?\s?)?([+\-−–]?\d{1,3}(?:\.\d{1,2})?)\s?(?:[°º◦o]\s?C|℃|deg\.?\s?C)$/;
/** The D line and the cell, which are said for completeness (a length in dm, cm or mm: "1 mM" is a concentration). */
const PLAIN = /^(?:at\s)?(?:(?:[Nn]a|[Ss]odium)?[-\s]{0,3}(?:[Dd]|[Dd][-\s][Ll]ine|[Ll]amp)|[Nn]a|(?:l\s?=\s?)?\d+(?:\.\d+)?\s?[dcm]m|l\s?=\s?\d+(?:\.\d+)?)$/;
/** What is no solvent, by how it starts or by being a number. */
const REMARK = /^(?:for|ref|see|at|from|as|ee|er|dr|de|rt|r\.t\.|conc|T\s?=)(?![A-Za-z])|^[^A-Za-z]*$|^[<>≥≤~≈+\-−–]?\s?\d+(?:\.\d+)?\s?(?:K|%|[mk]?g|[mµμ]?L|[mµμun]?M|°|º)$/i;
/** What stands after a solvent with no comma between: "(99% ee)", ">99% ee", "25 °C", "T = 25 °C", "at 20 °C", "l = 1 dm". */
const AFTER_SOLVENT = /^(?:[(<>≥≤~+\-−–\d]|(?:T|l|λ|at|for|ee|er|dr)(?![A-Za-z]))/;
/** The solvent a text starts with and what is said after it; null when it starts with none known. */
function solventStart(text: string): [string, string] | null {
  if (isSolventText(text)) return [text, ''];
  for (let i = text.lastIndexOf(' ', 80); i > 0; i = text.lastIndexOf(' ', i - 1)) {
    if (AFTER_SOLVENT.test(text.slice(i + 1)) && !/\([^()]*$/.test(text.slice(0, i)) && isSolventText(text.slice(0, i))) return [text.slice(0, i), text.slice(i + 1).replace(/^\(([^()]*)\)$/, '$1').trim()];
  }
  return null;
}
/** The label of the concentration and its number: "c 1.0", "c = 1.0", "C 1.0" at the start, "c (mg/mL) 1.0". */
const CONC = /(?:(?:^|\s)c\s?[=:]?|^C(?=[\s=:])\s?[=:]?)\s?([([][^()[\]]{3,14}[)\]]\s?[=:]?\s?)?(\d{1,9}(?:\.\d{1,9})?)(?![\d.]*\d|,\d)/;
/** Numbers joined by commas before a name, "1,2-" or "1,1,2-", that say where its groups are (a c's number can stand first). */
const LOCANTS = /^\d{1,3}(?:,\d{1,3}){1,5}-[A-Za-z]/;

/** A unit on its own between two commas. */
const UNIT_ALONE = /^[([]?\s?(?:(?:ng|[µμu]g|mg|MG|kg|g|G|[mµμun]?mol)\s?(?:[/·∙⋅•*.×]|per\s|in\s|\s).{1,12}|[mµμun]?M|N|(?:wt\s?)?%(?:\s?\(?w\/[vw]\)?)?)\s?[)\]]?$/;
/** A concentration with no "c" before it, by its unit: "10 mg/mL". */
const BARE = /^()(\d{1,9}(?:\.\d{1,9})?)(?=\s?(?:ng|[µμu]g|mg|MG|g)\s?(?:[/·∙⋅•*.×]|per\s|in\s\d|[mdµμu]?[lL]|[cd]?m))/;
const bareC = (p: string): string | undefined => { const m = BARE.exec(p); return m ? per100ml(m[2], p.slice(m[0].length))?.c : undefined; };
/** Another value of a rotation, "+14.2 at 25 °C in EtOH". */
const OTHER_VALUE = /(?:^|[\s:=(])[+\-−–]\s?\d{1,4}(?:\.\d{1,3})?(?:\s?°)?(?=$|[,;]|\s(?:at|in|\())/;

/**
 * The text with the decimal commas of its concentration and its amounts as points: "c 1,5 MeOH", "23,5 °C". Those of a name stay,
 * "1,2-dichloroethane", and of a list, "entries 1,2". Where the c's own number stands against a name's, "c 1,5,2-methyltetrahydrofuran",
 * the split that leaves a solvent is taken; with none, or two, the commas stay and the number is not read as a concentration.
 */
function decimalPoints(text: string): string {
  let out = '';
  for (let i = 0; i < text.length;) {
    const run = /\d/.test(text[i]) && !/[\d.]$|\d,$/.test(text.slice(Math.max(0, i - 2), i)) ? /^\d{1,9}(?:,\d{1,9})+/.exec(text.slice(i, i + 80)) : null;
    if (!run) { out += text[i++]; continue; }
    const parts = run[0].split(','), named = LOCANTS.test(text.slice(i, i + 80));
    // ("c 1,95% EtOH": 1 in ethanol of 95%, as it is sold; any other is a decimal comma, "c 0,95% EtOH", "c 1,50% MeOH")
    const isOf = parts.length === 2 && parts[0] !== '0' && /^9[569]$/.test(parts[1]) && /^\s?%\s?(?:aq(?:ueous|\.)?\s)?(?:EtOH|ethanol)(?![A-Za-z])/i.test(text.slice(i + run[0].length, i + run[0].length + 20));
    const isC = /(?:^|[\s;,])c\s?[=:]?\s?$|^C\s?[=:]?\s?$/.test(out.slice(-12));
    // ("c 1,000 mg/L" can be a thousand, or 1.000)
    if (parts.length === 2 && parts[0] !== '0' && parts[1].length === 3) out += run[0];
    else if (isC && isOf) out += `${parts[0]}; ${parts[1]}`;
    else if (isC && (named || parts.length > 2)) {
      const name = /^[^\s;,()]{0,60}/.exec(text.slice(i + run[0].length, i + run[0].length + 60))![0];
      const one = SOLVENT.has(`${parts.slice(1).join(',')}${name}`.toLowerCase()), two = SOLVENT.has(`${parts.slice(2).join(',')}${name}`.toLowerCase());
      out += one === two || SOLVENT.has(`${run[0]}${name}`.toLowerCase()) ? run[0] : one ? `${parts[0]}; ${parts.slice(1).join(',')}` : `${parts[0]}.${parts[1]}; ${parts.slice(2).join(',')}`;
    } else out += named || parts.length !== 2 || !(isC || /^\s?(?:[°º◦℃%]|(?:nm|deg|[mk]?g|[µμmd]?[lL]|[cdm]m|M|mM)(?![A-Za-z]))/.test(text.slice(i + run[0].length, i + run[0].length + 6))) ? run[0] : parts.join('.');
    i += run[0].length;
  }
  return out;
}

/** The pieces between the commas and semicolons that are in no brackets, between no two numbers ("entries 1,2"), and in no name ("1,2-dichloroethane", "N,N-dimethylformamide", also with a space after the comma). */
const pieces = (text: string): string[] => piecesAfter(text).map((p) => p.text);
/** The pieces, with whether each comes after a semicolon. */
function piecesAfter(text: string): { text: string; semi: boolean }[] {
  const out: { text: string; semi: boolean }[] = [];
  let depth = 0, from = 0, semi = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    else if ((ch === ';' || ch === ',') && !depth) {
      if (ch === ',' && /\d/.test(text[i + 1] ?? '') && /(?:^|[\s=:c])\d{1,9}$/.test(text.slice(Math.max(from, i - 11), i))) continue;
      if (ch === ',' && /(?:^|[\s;,(])(?:\d{1,2}|N|O)[′']?$/.test(text.slice(Math.max(from, i - 5), i)) && !(/[NO]/.test(text[i + 1] ?? '') && /(?:^|[\s;,])[cC]\s?[=:]?\s?\d+$/.test(text.slice(Math.max(from - 1, i - 12, 0), i))) && (/^(?:\d{1,2}|N|O)[′']?(?:,(?:\d{1,2}|N|O)[′']?){0,4}-/.test(text.slice(i + 1, i + 30)) || (text[i - 1] === 'N' && /^\sN-/.test(text.slice(i + 1, i + 4))))) continue;
      out.push({ text: text.slice(from, i).trim(), semi });
      semi = ch === ';' || (semi && !text.slice(from, i).trim());
      from = i + 1;
    }
  }
  out.push({ text: text.slice(from).trim(), semi });
  return out.filter((p) => p.text);
}

/** Whether the piece with a concentration names its solvent too: "c 1.0 in CHCl3", "c 1.0 CHCl3". */
const hasSolvent = (p: string): boolean => {
  for (let i = p.indexOf(' '); i >= 0; i = p.indexOf(' ', i + 1)) if (solventStart(p.slice(i + 1))) return true;
  return false;
};

/** Reads what is in the brackets. `known`: what [α] itself says. */
export function readRotationBrackets(text: string, known: { isD: boolean; temperature?: string; wavelength?: string }): RotationBrackets {
  const out: RotationBrackets = { left: [], temperature: known.temperature, wavelength: known.wavelength };
  /** What can be the solvent; `beside`: what "in" or the concentration itself says is one. `at`: which piece it was in. */
  const solvents: { text: string; known: boolean; beside: boolean; at: number }[] = [];
  let cAt = -1;
  let plain = decimalPoints(text.slice(0, 2000));
  const rest = [text.slice(2000)];
  // (a literature value has a concentration, a solvent and a temperature of its own)
  const lit = LITERATURE.exec(plain);
  if (lit) { const from = lit.index + (/^[A-Za-z]/.test(lit[0]) ? 0 : 1); rest.unshift(plain.slice(from)); plain = trimEndChars(plain.slice(0, from), ' ;,(['); }
  const parted = piecesAfter(plain), list = parted.map((p) => p.text), semis = parted.map((p) => p.semi);
  // (a unit after a comma, "c 1.0, mg/mL, CHCl3", is still the number's)
  for (let i = list.length - 1; i > 0; i--) if (UNIT_ALONE.test(list[i]) && CONC.exec(list[i - 1])?.[0].length === list[i - 1].length) { list.splice(i - 1, 2, `${list[i - 1]} ${list[i]}`); semis.splice(i, 1); }
  // (and so has a second measurement: another c, or another value, "+14.2 at 25 °C in EtOH"; the same c in another unit is none, "10 mg/mL, c 1.0")
  const cOf = (p: string): string | undefined => { const m = CONC.exec(p); return m ? per100ml(m[2], m[1] || p.slice(m.index + m[0].length))?.c ?? m[2] : bareC(p); };
  const firstC = list.findIndex((p) => CONC.test(p) || bareC(p) !== undefined);
  const again = (p: string, i: number): boolean => !CONC.test(list[firstC]) && Number(cOf(p)) === Number(cOf(list[firstC])) && !list.slice(firstC, i).some((x) => isSolventText(x) || hasSolvent(x));
  // ("5 mg/mL" after "c 1.0" is another one's; "10 mg/mL" is the same again)
  const isOther = (p: string): boolean => bareC(p) !== undefined && Number(bareC(p)) !== Number(cOf(list[firstC]));
  const second = list.findIndex((p, i) => i > 0 && ((i > firstC && firstC >= 0 && (CONC.test(p) ? !again(p, i) : isOther(p))) || (OTHER_VALUE.test(p) && !CELSIUS.test(p) && !solventStart(p))));
  // (its solvent and temperature can stand before its c: "CHCl3, c 1.0; MeOH, 25 °C, c 0.5", "c 1.0, CHCl3; MeOH, 25 °C, c 0.5". It
  // begins after the last semicolon, or with its solvent, where the first has a c and a solvent of its own by then)
  const cut = ((): number => {
    if (second <= 0 || firstC < 0 || second <= firstC) return second;
    const isSolvent = list.slice(0, second).map((p, i) => !!solventStart(p) || (i === firstC && !!hasSolvent(p)));
    const whole = (to: number): boolean => to > firstC && isSolvent.slice(0, to).includes(true);
    for (let i = second; i > firstC; i--) if (semis[i] && whole(i)) return i;
    for (let i = firstC + 1; i < second; i++) if (isSolvent[i] && whole(i)) return i;
    return second;
  })();
  if (cut > 0) rest.unshift(list.splice(cut).join('; '));

  const solvent = (p: string, at: number, beside: boolean): void => {
    const known = solventStart(p);
    solvents.push({ text: known?.[0] ?? p, known: !!known, beside, at });
    // (another measurement's brackets, "CHCl3 (+14.2, MeOH, 25 °C)", say nothing of this one)
    if (known?.[1] && OTHER_VALUE.test(known[1]) && !CELSIUS.test(known[1])) out.left.push(known[1]);
    else if (known?.[1]) for (const x of pieces(known[1])) piece(x, -1);
  };
  /** The c and what is said with it; false when the number is not read. */
  const concentration = (p: string, at: number): boolean => {
    const conc = CONC.exec(p), number = conc ?? BARE.exec(p);
    if (!number || (!conc && cAt >= 0)) return false;
    // (one is read already, "10 mg/mL": what another says is not put over it)
    if (cAt >= 0 && Number(cOf(p)) !== Number(out.c)) { out.left.push(p); return true; }
    const n = number[2], after = p.slice(number.index + number[0].length), got = per100ml(n, number[1] || after);
    if (!conc && !got) return false;
    const used = got ? (number[1] ? 0 : got.used) : /^\s?%(?:\s?\(?w\/v\)?)?(?![A-Za-z/])/.exec(after)?.[0].length ?? 0;
    // ("c 1.0 in CHCl3", "c 1.0 CHCl3", "c 1.0/CHCl3", "c 1.0 (CHCl3)", "c 1.0 at 20 °C"; whatever else follows is part of the number)
    const said = after.slice(used).trim(), open = said.replace(/^\(([^()]*)\)$/, '$1').trim(), isIn = /^(?:in|of)\s(?:[^\d\s]|\d+(?:\.\d+)?\s?(?:%|[mn]?M\s)|\d{1,2}(?:,\d{1,2}){0,4}-[A-Za-z])/i.test(open), more = open.replace(/^(?:(?:in|of)\s|[:/]\s?)/i, '').replace(/^\(([^()]*)\)$/, '$1').trim();
    const [first, ...others] = isIn ? [more] : pieces(more), aside = /^(?:at|for)\s/i.test(said);
    if (!(Number(n) > 0) || /^\s?[-−–]\s?\d(?!(?:,\d){0,4}-[A-Za-z])/.test(after) || (number[1] && !got) || (said && !isIn && !aside && !(first && solventStart(first) && !/^[mµμun]?[MN]\s/.test(open)))) {
      // (in moles, a range, a power of ten: kept as it is, with its solvent read)
      const inAt = /^[^()]*?\sin\s(?=[^\d\s])/.exec(after);
      out.left.push(p.slice(0, inAt ? number.index + number[0].length + inAt[0].length - 4 : p.length).trim());
      if (inAt) piece(after.slice(inAt[0].length).trim(), at, true);
      return true;
    }
    out.c = got ? got.c : n;
    cAt = at;
    piece(p.slice(0, number.index).trim(), at);
    if (first) piece(first, at, isIn);
    for (const o of others) piece(o, at);
    return true;
  };
  const piece = (p: string, at: number, isIn = false): void => {
    if (!p || (!isIn && at >= 0 && concentration(p, at))) return;
    const cut = /\s(?:for|at)\s/i.exec(p);
    if (cut && cut.index > 0) {
      // ("CHCl3 at 25 °C"; not the 40 °C of "dried at 40 °C")
      const before = p.slice(0, cut.index).trim(), said = p.slice(cut.index).trim(), isAt = /^at\s/i.test(said);
      if (isAt && !isIn && !solventStart(before) && !/^(?:measured|recorded|taken|determined)$/i.test(before)) { out.left.push(p); return; }
      if (solventStart(before) || isIn) piece(before, at, isIn); else out.left.push(before);
      if (isAt) piece(said, -1); else out.left.push(said);
      return;
    }
    const line = LINE_NM.exec(p), warm = CELSIUS.exec(p);
    if (line) {
      const nm = line[1] ?? line[2];
      // (589 is the D line, the empty box)
      if (D_LINE.test(nm) ? !out.wavelength : nm === out.wavelength) return;
      if (!known.isD && !out.wavelength && rotationWavelength(nm)) out.wavelength = nm;
      else out.left.push(p);
    } else if (warm) {
      const t = warm[1].replace(/[−–]/, '-').replace(/^\+/, '');
      if (out.temperature === undefined && Number(t) >= 0 && Number(t) <= 100) out.temperature = t;
      else if (Number(t) !== Number(out.temperature)) out.left.push(p);
    } else if (PLAIN.test(p)) return;
    else if (/^in\s/i.test(p)) piece(p.slice(3).trim(), at, true);
    else if (!solventStart(p) && (EE_OR_DR.test(p) || REMARK.test(p))) out.left.push(p);
    else solvent(p, at, isIn);
  };
  list.forEach((p, i) => piece(p, i));
  // (the solvent stands after the concentration, or else before it. One that isn't known by name counts only where "in" says so: "major diastereomer" isn't one)
  const nearest = (which: typeof solvents) => which.find((s) => s.at >= cAt) ?? which.at(-1);
  const before = second > 0 ? solvents.find((s) => s.known && s.at < cAt) : undefined;
  const best = before ?? nearest(solvents.filter((s) => s.known)) ?? nearest(solvents.filter((s) => s.beside));
  if (best) out.solvent = best.text.replace(/\s?\.$/, '');
  for (const s of solvents) if (s !== best) out.left.push(s.text);
  pushAll(out.left, rest.map((x) => x.trim()).filter(Boolean));
  if (out.temperature === undefined) delete out.temperature;
  if (out.wavelength === undefined) delete out.wavelength;
  return out;
}
