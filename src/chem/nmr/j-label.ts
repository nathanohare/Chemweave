// The pieces of a coupling constant as reports write it, shared by Check NMR Data, the SI Project
// checks and the SI text formatting, so the three read the same labels. Written out as literals
// (no pattern is built from text here): J_READ and J_ITALIC hold J_LABEL, J_SPACE and J_VALUE
// as they stand, which tests/nmr-lows-1032.test.ts checks. The whitespace in each is bounded, so
// a long run of spaces after a J costs no backtracking.

/** Up to three spaces, tabs or no-break spaces. */
export const J_SPACE = /[ \t\u00a0]{0,3}/;

/**
 * What may stand between a J and the sign before its value: a position label or subscript
 * ("J₂", "J1,2", "J_{2,3}"), then the nuclei ("J(C,F)", "JCF", "JC–F", "JC−F", "J_CF", "J_{CF}",
 * "JF"), each perhaps with its mass number ("J13C–19F", "J¹³C–¹⁹F", "J1H-19F"). A position label
 * comes right after the J, so "J 8, 2 Hz" is two values, not a label. The nuclei are element
 * symbols, capital first, so "J ca 7 Hz" has none; nor is a unit or the next J one ("2J 47Hz, 3J 7Hz":
 * no ⁴⁷Hz and ³J).
 */
export const J_LABEL = /(?:[₀-₉]{1,3}(?:,[₀-₉]{1,3})*|_?\{?\d{1,2}(?:,\d{1,2})*\}?(?![\d.]))?[ \t\u00a0]{0,3}(?:\([^()\n]{0,15}\)|_?\{?(?:\d{1,3}|[⁰¹²³⁴-⁹]{1,3})?(?!Hz|J)[A-Z][a-z]?(?:[ \t\u00a0]{0,3}[-–—−‐‑‒\/,]?[ \t\u00a0]{0,3}(?:\d{1,3}|[⁰¹²³⁴-⁹]{1,3})?(?!Hz|J)[A-Z][a-z]?)?\}?)?/;

/**
 * One coupling value: "8.3", or "8,3" with a decimal comma. A number followed by "H" (or "C", "F", "P") is an
 * integration, not a J; and never only the whole part of one: "21.5H" is no J of 21 Hz (a number
 * without its decimals matches only when no decimals follow it).
 */
export const J_VALUE = /\d+(?:[.,]\d+(?!\d)|(?![.,]?\d))(?![ \t\u00a0]{0,3}[HCFP](?![a-zA-Z]))/g;

/** Right after a J and its label, with no bracket between: a list of couplings that J heads, not the "9.0 Hz and" of "ddd, 9.0 Hz and 4.0 Hz, J = 1.5 Hz". */
const AFTER_J = /J(?:\([^()\n]{0,15}\))?[^()J]{0,100}$/;

/** Couplings with one Hz for them all, each given its own, or joined by commas: with a semicolon between, "J = 8.0; 2.0 Hz", "J = 245.0 Hz; 21.0; 8.5 Hz", "J = 245.0; 21.0, 8.0 Hz", or the
 *  next J, "2JHH = 11.0(1), 3JHH = 4.5(1) Hz". */
const withOwnHz = (t: string): string => (/J/.test(t) && /[Hh][Zz]/.test(t) ? t
  .replace(/(J(?:\([^()\n]{0,15}\)|[^=;()\n]{0,8})\s?=\s{0,3}\d{1,4}(?:[.,]\d{1,3})?)(?:\(\d{1,2}\))?(?=\s{0,3}[,;]\s{0,3}(?:\d|[²³⁴])?J(?:\([^()\n]{0,15}\)|[^=;()\n]{0,8})\s?=\s{0,3}\d{1,4}(?:[.,]\d{1,3})?(?:\(\d{1,2}\))?\s{0,3}(?:[Hh][Zz]|[,;]\s{0,3}(?:\d|[²³⁴])?J))/g, '$1 Hz')
  // (each value with its own Hz, "J = 8.0 Hz, 2.0 Hz; 1.0 Hz" or "J = 13.1 Hz, 13.1 Hz": one Hz at the end of the list does)
  .replace(/(\d(?:[.,]\d{1,3})?)\s{0,3}[Hh][Zz]\s{0,3}(,|(?:,\s{1,3})?[Aa][Nn][Dd]\s|&)\s{0,3}(?=\d{1,4}(?:[.,]\d{1,3})?\s{0,3}[Hh][Zz])/g, (all, value: string, by: string, at: number, whole: string) => (by === ',' || AFTER_J.test(whole.slice(Math.max(0, at - 120), at)) ? `${value}, ` : all))
  .replace(/(\d(?:[.,]\d{1,3})?)(?:\(\d{1,2}\))?\s{0,3}(?:[Hh][Zz]\s{0,3})?;(?=\s{0,3}\d{1,3}(?:[.,]\d{1,3})?(?:\(\d{1,2}\))?\s{0,3}(?:[;,]\s{0,3}\d{1,3}(?:[.,]\d{1,3})?(?:\(\d{1,2}\))?\s{0,3}){0,7}[Hh][Zz])/g, '$1, ') : t);

/** A text with a space for the sign of each negative coupling, "J = −12.5, 7.0 Hz", "J(C,F) = −245.0 Hz": reports give a J's size, and it is what lines are apart by. */
export const withoutSigns = (t: string): string => (/J/.test(t) ? t
  .replace(/([=:≈~][ \t\u00a0\u2009\u202f]{0,2})[-−–‐‑‒](?=\d)/g, '$1 ')
  .replace(/((?:J(?:\([^()\n]{0,15}\))?|[,;]|and|&)[ \t\u00a0\u2009\u202f]{0,2})[-−–‐‑‒](?=\d{1,4}(?:[.,]\d{1,3})?(?:\(\d{1,2}\))?[ \t\u00a0\u2009\u202f]{0,3}(?:(?:[,;]|and|&)[ \t\u00a0\u2009\u202f]{0,3}[-−–‐‑‒]?\d{1,4}(?:[.,]\d{1,3})?(?:\(\d{1,2}\))?[ \t\u00a0\u2009\u202f]{0,3}){0,5}[Hh][Zz])/g, '$1 ') : t);

/** A text without the uncertainties of its couplings, "J = 8.0(2) Hz", "J = 8.0(2), 3.1(1) Hz", "J = 8.0(2), 2.0, 1.5 Hz", "J = 8,0(2), 3,1(1) Hz": the value alone, and without their signs. */
export const withoutUncertainties = (t: string): string => withOwnHz(withoutSigns(t).replace(/(\d)\s?\(\d{1,2}\)(?=(?:\s{0,3}(?:,(?:\s{0,3}(?:and|AND))?|and|AND|&)\s{0,3}\d{1,4}(?:[.,]\d{1,3})?(?!\d)\s?(?:\(\d{1,2}\))?){0,6}\s{0,3}[Hh][Zz])/g, '$1'));

/**
 * A coupling in a peak's details, [1] its values: "J = 15.9, 7.1 Hz", "JC–F: 245 Hz",
 * "J1,2 3.6 Hz": a J after no letter, J_LABEL, an optional =, :, ≈ or ~, J_VALUE values joined by
 * a comma, "and" (or "AND") or "&", and Hz in any case.
 */
// redos-ok: the lists of numbers split one way: a label's number ends only where no digit or point follows, and a value's comma with a digit after it is always its decimal comma
export const J_READ = /(?:^|[^A-Za-z])J(?:[₀-₉]{1,3}(?:,[₀-₉]{1,3})*|_?\{?\d{1,2}(?:,\d{1,2})*\}?(?![\d.]))?[ \t\u00a0]{0,3}(?:\([^()\n]{0,15}\)|_?\{?(?:\d{1,3}|[⁰¹²³⁴-⁹]{1,3})?(?!Hz|J)[A-Z][a-z]?(?:[ \t\u00a0]{0,3}[-–—−‐‑‒\/,]?[ \t\u00a0]{0,3}(?:\d{1,3}|[⁰¹²³⁴-⁹]{1,3})?(?!Hz|J)[A-Z][a-z]?)?\}?)?[ \t\u00a0]{0,3}(?:[=:≈~][ \t\u00a0]{0,3})?(\d+(?:[.,]\d+(?!\d)|(?![.,]?\d))(?![ \t\u00a0]{0,3}[HCFP](?![a-zA-Z]))(?:[ \t\u00a0]{0,3}(?:,(?:[ \t\u00a0]{0,3}(?:and|AND))?|and|AND|&)[ \t\u00a0]{0,3}\d+(?:[.,]\d+(?!\d)|(?![.,]?\d))(?![ \t\u00a0]{0,3}[HCFP](?![a-zA-Z])))*)[ \t\u00a0]{0,3}[Hh][Zz]/g;

/**
 * The J of a coupling, for italics: "J = 8.0", "J 8.0", "JC–F: 245 Hz", "J(C,F) ≈ 245 Hz",
 * "JCF 245 Hz". With a label and no sign only when values and Hz follow, so "JOC 2010" keeps its
 * J upright. (A letter before the J is checked by the caller.) A value here holds no comma, so a
 * comma is only ever a separator ("8,3 Hz" reads as two values, which italicizes the J all the same)
 * and a long list with no Hz after it fails at once instead of trying every way to split it.
 */
export const J_ITALIC = /J(?=[ \t\u00a0]{0,3}\d|(?:[₀-₉]{1,3}(?:,[₀-₉]{1,3})*|_?\{?\d{1,2}(?:,\d{1,2})*\}?(?![\d.]))?[ \t\u00a0]{0,3}(?:\([^()\n]{0,15}\)|_?\{?(?:\d{1,3}|[⁰¹²³⁴-⁹]{1,3})?(?!Hz|J)[A-Z][a-z]?(?:[ \t\u00a0]{0,3}[-–—−‐‑‒\/,]?[ \t\u00a0]{0,3}(?:\d{1,3}|[⁰¹²³⁴-⁹]{1,3})?(?!Hz|J)[A-Z][a-z]?)?\}?)?[ \t\u00a0]{0,3}(?:[=:≈~]|\d{1,5}(?:\.\d{1,5})?(?:[ \t\u00a0]{0,3}(?:,(?:[ \t\u00a0]{0,3}(?:and|AND))?|and|AND|&)[ \t\u00a0]{0,3}\d{1,5}(?:\.\d{1,5})?)*[ \t\u00a0]{0,3}[Hh][Zz]))/g;

/**
 * A coupling written with an equals sign and no Hz ("J = 47.5", "J(H,F) = 47.5, 8.0", "JC–F ≈ 245"): its
 * numbers are no shifts. Bounded like J_READ, so a long text of "J 1 J 1" is read in one pass. [0] starts with the
 * character before the J (a letter before it is no J).
 */
export const J_ASSIGNED = /(?:^|[^A-Za-z])J(?:[₀-₉]{1,3}(?:,[₀-₉]{1,3})*|_?\{?\d{1,2}(?:,\d{1,2})*\}?(?![\d.]))?[ \t\u00a0]{0,3}(?:\([^()\n]{0,15}\)|_?\{?(?:\d{1,3}|[⁰¹²³⁴-⁹]{1,3})?(?!Hz|J)[A-Z][a-z]?(?:[ \t\u00a0]{0,3}[-–—−‐‑‒\/,]?[ \t\u00a0]{0,3}(?:\d{1,3}|[⁰¹²³⁴-⁹]{1,3})?(?!Hz|J)[A-Z][a-z]?)?\}?)?[ \t ]{0,3}[=≈~][ \t ]{0,3}\d+(?:[.,]\d+)?(?:[ \t ]{0,3}(?:,(?:[ \t ]{0,3}(?:and|AND))?|and|AND|&)[ \t ]{0,3}\d+(?:[.,]\d+)?)*/g;
