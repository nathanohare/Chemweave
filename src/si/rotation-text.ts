// What stands in brackets after an optical rotation, "[α]D20 +12.5 (c 1.0, CHCl3; >99% ee)", for Import SI: its
// concentration, solvent, temperature and wavelength. What is read as none of these is given back as text, so nothing is lost.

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
  hcl naoh koh h2so4 hno3 nh3 nh4oh aqnh3 h3po4 hclo4 nacl na2co3 nahco3 pbs buffer cdcl3 cd2cl2 cd3od cd3cn dmso-d6 d6-dmso acetone-d6 methylenechloride methylenedichloride carbontetrachloride carbondisulfide`.split(/\s+/));
const SPACED = /\b(ethyl|methyl|acetic|trifluoroacetic|formic|diethyl|petroleum|isopropyl|dimethyl|methylene|carbon|methyl tert-butyl)\s(tert-butyl|acetate|acid|ether|alcohol|sulfoxide|formamide|chloride|dichloride|tetrachloride|disulfide)\b/gi;
const FORMULA = /^C\d{0,2}(?:[HDFNO]|Cl|Br|S)[A-Z\dlr()]{0,12}$/;
/** What a solvent is said with: "abs. EtOH", "1 M HCl", "95% EtOH", "MeOH/H2O 1:1 v/v". */
const BESIDE = /^(?:abs|absolute|dry|anhydrous|aq|aqueous|distilled|spectroscopic|hplc|grade|sat|saturated|v\/v|and|with|containing|m|n|\d+(?:[.,]\d+)?[mn%]?|\d+(?:\.\d+)?(?::\d+(?:\.\d+)?)+)$/;

/** Whether a text is the name of a solvent, or of a mixture of them, and nothing else. */
export function isSolventText(text: string): boolean {
  if (text.length > 80) return false;
  let named = false;
  const is = (w: string): boolean => SOLVENT.has(w.replace(/[₀-₉]/g, (d) => String(d.charCodeAt(0) - 0x2080)).toLowerCase()) || FORMULA.test(w);
  const fits = (w: string): boolean | null => (!w || BESIDE.test(w.toLowerCase()) ? null : is(w));
  for (const word of text.replace(SPACED, '$1$2').replace(SPACED, '$1$2').split(/\sv\/v|[\s/+]+/)) {
    // (the brackets of "MeOH (9:1)", not those of "(CH3)2CO"; "CHCl3-MeOH" and "MeOH:H2O" are two)
    const w = is(word) ? word : word.replace(/^\(/, '').replace(/[).:]{1,3}$/, ''), whole = fits(w), parts = whole === false ? w.split(/[-–:]/).map(fits) : [whole];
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

const MASS: Record<string, number> = { ng: -9, 'µg': -6, 'μg': -6, ug: -6, mg: -3, g: 0, kg: 3 }, VOLUME: Record<string, number> = { 'µl': -3, 'μl': -3, ul: -3, ml: 0, cm: 0, dl: 2, l: 3, dm: 3, m: 6 };
/** "mg/mL", "g/100 mL", "mg mL−1", "g dm−3", "mg in 2 mL", "mg (2 mL)−1" after a number. */
const PER = /^\s?(ng|[µμu]g|mg|kg|g)(?:\s?([/·∙⋅•*.×]|per\s|in\s)\s?|\s)\(?\s?(?:(\d{1,5}(?:\.\d{1,4})?)\s?)?([µμu]L|[mM][lL]|d[lL]|[lL]|(?:cm|dm|m)(?=\s?[-−–⁻]?\s?[3³]))\s?\)?\s?([-−–⁻]?\s?[13¹³])?(?![A-Za-z\d])/;
/** A unit of something else than a mass in a volume, or one that isn't read: the number alone would be wrong. */
const OTHER_UNIT = /^\s?(?:[mµμun]?M(?:olar)?|[mµμun]?mol|N|equiv|wt|mass|ng|[µμu]g|mg|kg|g(?=\s?[/·∙⋅•*.×(]|\s(?:per|in\s\d|[mdc]?[lLm]))|[x×·]\s?10|[-−–]\s?\d)(?![A-Za-z]|-[A-Za-z]|,)/;

/** A concentration in g/100 mL, as [α] has it, from its number and what stands after it ("1.0" and " mg/mL in CHCl3": 0.10), and how much of that is its unit; null for one in another unit. `none`: whether a number with no unit is one. */
function per100ml(n: string, after: string, none: boolean): { c: string; used: number } | null {
  const unit = PER.exec(after);
  // (with nothing between them it is "per" by its exponent: not the "g l = 1 dm" of a cell's length)
  if (unit && (unit[2] || unit[5])) {
    const by = MASS[unit[1]] + 2 - VOLUME[unit[4].toLowerCase()], per = unit[3] ?? '1';
    if (!(Number(per) > 0)) return null;
    // (a power of ten moves the decimal point, so the digits given stay as they are)
    const ten = /^(10*)(?:\.0+)?$/.exec(per);
    const c = ten ? movePoint(n, by - (ten[1].length - 1)) : significant(Number(n) * 10 ** by / Number(per), Math.max(2, n.replace(/^[0.]+/, '').replace('.', '').length));
    return { c, used: unit[0].length };
  }
  if (!none || OTHER_UNIT.test(after)) return null;
  return { c: n, used: /^\s?(?:g|%)(?![A-Za-z])/.exec(after)?.[0].length ?? 0 };
}

/** An ee, er, de or dr said beside a rotation: ">99% ee", "99% e.e.", "98:2 e.r.", "enantiomeric ratio 98:2". */
const EE_OR_DR = /(?:%|\d)\s?[ed]\.?\s?[er](?![A-Za-z-])|^[ed]\.?\s?[er]\.?[\s=:<>≥≤]{0,4}\d|\b(?:enantiomeric|diastereomeric|optical)(?:ly)?\s(?:excess|ratio|purity|pure)\b/i;
/** The line it was measured at ("546 nm", "at λ = 546", "Hg 546 nm") and the temperature ("25 °C", "T = 25 °C"). */
const LINE_NM = /^(?:at\s)?(?:(?:(?:λ|Hg)\s?[=:]?\s?)(\d{3,4}(?:\.\d{1,3})?)(?:\s?nm)?|(\d{3,4}(?:\.\d{1,3})?)\s?nm)$/, CELSIUS = /^(?:at\s|T\s?=?\s?)?([+\-−–]?\d{1,3}(?:\.\d{1,2})?)\s?(?:[°º◦]\s?C|℃|deg\.?\s?C)$/;
/** The D line and the cell, which are said for completeness. */
const PLAIN = /^(?:at\s)?(?:(?:Na|sodium)?[-\s]{0,3}(?:D|D[-\s]line|lamp)|Na|l\s?=\s?\d+(?:\.\d+)?(?:\s?[dcm]m)?|\d+(?:\.\d+)?\s?[dcm]m)$/i;

/** Reads what is in the brackets. `known`: what [α] itself says. */
export function readRotationBrackets(text: string, known: { isD: boolean; temperature?: string; wavelength?: string }): RotationBrackets {
  const out: RotationBrackets = { left: [], temperature: known.temperature, wavelength: known.wavelength };
  const solvents: { text: string; sure: boolean }[] = [];
  let typed: string | null = null;
  // (the c's own decimal comma: "c 1,0, CHCl3"; not that of "1,2-dichloroethane", nor the one of "N,N-dimethylformamide")
  const plain = text.slice(0, 2000).replace(/((?:^|[\s;,])c\s?[=:]?\s?|^C(?:\s?[=:]\s?|\s))(\d{1,3}),(\d{1,3})(?=\s?(?:,|;|$|[nµμumk]?g|in\b))/, '$1$2.$3');
  if (text.length > 2000) out.left.push(text.slice(2000));
  const piece = (p: string, sure: boolean): void => {
    if (!p) return;
    const conc = /(?:^|\s)c\s?[=:]?\s?(\d{1,9}(?:\.\d{1,9})?)(?![\d.]*\d)|^C(?:\s?[=:]\s?|\s)(\d{1,9}(?:\.\d{1,9})?)(?![\d.]*\d)/.exec(p);
    const bare = conc ? null : /^(\d{1,9}(?:\.\d{1,9})?)(?=\s?(?:ng|[µμu]g|mg|g)\b)/.exec(p), number = conc ?? bare;
    if (number) {
      const n = number[1] ?? number[2], after = p.slice(number.index + number[0].length), got = per100ml(n, after, !!conc);
      if (got && (typed === null || typed === got.c)) {
        out.c = typed = got.c;
        piece(p.slice(0, number.index).trim(), false);
        const rest = after.slice(got.used).trim();
        // ("(c 1.0 in CHCl3)", "(c 1.0 CHCl3)", "(c 1.0/CHCl3)", "(c 1.0 (CHCl3))")
        const isIn = /^in\s/i.test(rest);
        piece(rest.replace(/^(?:in\s|[:/]\s?)/i, '').replace(/^\(([^()]*)\)$/, '$1').trim(), isIn);
        return;
      }
      if (conc) {
        // (in moles, a range, a second one: kept as it is, with its solvent read)
        const at = /\sin\s(?=[^\d\s])/.exec(after), end = conc.index + conc[0].length + (at ? at.index : after.length);
        out.left.push(p.slice(0, end).trim());
        if (at) piece(after.slice(at.index + at[0].length).trim(), true);
        return;
      }
    }
    const cut = /\s(?:for|at)\s/i.exec(p);
    if (cut && cut.index > 0) { piece(p.slice(0, cut.index).trim(), sure); const rest = p.slice(cut.index).trim(); if (/^at\s/i.test(rest)) piece(rest, false); else out.left.push(rest); return; }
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
    else if (/^in\s/i.test(p)) piece(p.slice(3).trim(), true);
    else if (EE_OR_DR.test(p) || /^(?:for|lit|ref|see|cf|at|from|as|ee|er|dr|de|rt|r\.t\.|T\s?=)(?![A-Za-z])|^[^A-Za-z]*$|^[<>≥≤~≈+\-−–]?\s?\d+(?:\.\d+)?\s?(?:K|%|[mk]?g|[mµμ]?L|°|º)$/i.test(p)) out.left.push(p);
    else solvents.push({ text: p, sure: sure || isSolventText(p) });
  };
  for (const p of plain.split(/[;,](?!\d+[-,]|\s?N-)/)) piece(p.trim(), false);
  // (the last that is sure to be one, else the last that can be: what else is there is kept as text)
  const best = solvents.filter((s) => isSolventText(s.text)).at(-1) ?? solvents.filter((s) => s.sure).at(-1) ?? solvents.at(-1);
  if (best) out.solvent = best.text;
  for (const s of solvents) if (s !== best) out.left.push(s.text);
  if (out.temperature === undefined) delete out.temperature;
  if (out.wavelength === undefined) delete out.wavelength;
  return out;
}
