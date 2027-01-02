// The decimal commas of a compound's data, "49,5 mg, 81,5%", as points, for Import SI's readers. (Those of an NMR report:
// src/chem/nmr/decimal-comma.ts; those of a ratio: ratioPoints, dr.ts.)

/** A number with one comma before a unit, or before the other end of its range: not after a letter, a bracket or another number, "S1,5%", "97:3,5%", "95/5,1 mL/min". */
const BEFORE_UNIT = /(^|[^\w,.:)\]/]|[A-Za-z][:,]|[^\d]\/)(\d{1,3}),(\d{1,3})(?=\s?(?:(%)|(?:[mkµμ]?g|[mµμ]?mol|mL|min)(?!\w)|(?:[°º˚o]\s?C|℃)(?!\w)|(?:[-‐-―−~]|and\s|to\s)\s?\d{1,3}(?:,\d{1,2})?\s?(?:[°º˚o]\s?C|℃|min)(?!\w)))/g;
/** A melting point's numbers, also with no unit after them, "mp 120,5–121,5". */
const MELTING = /\b(?:[Mm]\.?\s?[Pp]\.?|[Mm]elting\s[Pp]oint)[\s:=]{0,3}\d{2,3}(?:,\d)?(?:\s?[-‐-―−]\s?\d{2,3}(?:,\d)?)?(?![\d,]\d|\d)/g;
/** What a percentage or a temperature that is not the compound's stands after: a rotation's concentration, "c 1,95% EtOH", and an NMR report's conditions, "(400 MHz, CDCl3, 80,5 °C)". */
const NOT_OWN = /\bc\s?=?\s?$|\([^()]{0,40}MHz[^()]{0,60}$/;
/** A mass of four or five decimals, "123,0804", but not two bands of an IR spectrum, "1735,1602" (the words that say which of them the numbers after them are are matched too); and an Rf, "Rf = 0,35". */
const EXACT_MASS = /(\b(?:FT-?)?IR\b|[νṽ]|\b[Ii]nfrared\b)|([A-Za-z]MS\b|\bMS\b|\bm\/z\b|\[M|\b[Cc]alc|\b[Ff]ound\b|\b[Mm]ass\b)|(^|[^\w,.])(\d{2,4}),(\d{4,5})(?!\d|[.,]\d|\s?cm\b)/g;
const exactMasses = (text: string): string => {
  let bands = false;
  return text.replace(EXACT_MASS, (all: string, ir: string | undefined, ms: string | undefined, before: string, int: string, dec: string) => {
    if (ir || ms) bands = !!ir;
    return ir || ms || bands ? all : `${before}${int}.${dec}`;
  });
};
const RETENTION_FACTOR = /(\bR_?f\s?(?:\([^()]{1,60}\)\s?)?[=:]?\s?)(0),(\d{1,3})(?!\d|[.,]\d)/g;
/** An elemental analysis's percentage, "C, 78,65;", where the text has one. */
const ANALYSIS = /\b(?:[Aa]nal\.|[Ee]lemental\s[Aa]nalysis|EA\s?[:(]|EA\s[Cc]alc)/;
const ELEMENT = /(\b(?:C|H|N|S|O|F|P|B|I|Cl|Br|Si|Se)[,:]?\s)(\d{1,2}),(\d{1,2})(?!\d|[.,]\d)/g;

/**
 * The text with those commas as points, as many characters as before. "1,250 g" may be 1250 and stays; "85,95%" may be two values, and is one
 * only where the text has another decimal comma. Nothing else is changed: a name's "1,2-", an NMR report.
 */
export function decimalPoints(text: string): string {
  if (!/\d,\d/.test(text)) return text;
  const point = (_: string, before: string, int: string, dec: string): string => `${before}${int}.${dec}`;
  const units = (t: string, percents: boolean): string => t.replace(BEFORE_UNIT, (all: string, before: string, int: string, dec: string, percent: string | undefined, at: number) =>
    // (after a ratio, "95 : 5,1 mL/min", the comma may part two values)
    (/\d\s?[:/]\s$/.test(t.slice(Math.max(0, at - 6), at + before.length)) || NOT_OWN.test(t.slice(Math.max(0, at - 110), at + before.length)) || (dec.length === 3 ? int !== '0' : dec.length === 2 && percent && !percents) ? all : point(all, before, int, dec)));
  const start = text.search(ANALYSIS), plain = start < 0 ? text : text.slice(0, start) + text.slice(start).replace(ELEMENT, point);
  const once = units(exactMasses(plain).replace(RETENTION_FACTOR, point).replace(MELTING, (m) => m.replace(/,/g, '.')), false);
  return once === text ? text : units(once, true);
}

/** An amount as a number with a point, "1,5" as 1.5; '' for one that may be read two ways, "1,250". */
export const amountPoints = (v: string): string => (/^[1-9]\d*,\d{3,}$/.test(v) ? '' : v.replace(',', '.'));
