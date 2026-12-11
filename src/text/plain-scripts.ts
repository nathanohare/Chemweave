// Subscript and superscript digits and signs written as plain characters (CH₃ → CH3, NH₃⁺ → NH3+),
// so text typed on a keyboard finds names and table cells written with real subscripts.

const PLAIN: Record<string, string> = { '⁺': '+', '₊': '+', '⁻': '-', '₋': '-' };
'₀₁₂₃₄₅₆₇₈₉'.split('').forEach((c, i) => (PLAIN[c] = String(i)));
'⁰¹²³⁴⁵⁶⁷⁸⁹'.split('').forEach((c, i) => (PLAIN[c] = String(i)));

/** The text with sub- and superscript digits and signs as plain ones. */
export function plainScripts(text: string): string {
  return text.replace(/[₀-₉⁰¹²³⁴-⁹⁺₊⁻₋]/g, (c) => PLAIN[c]);
}

const SUBS = '₀₁₂₃₄₅₆₇₈₉', SUPS = '⁰¹²³⁴⁵⁶⁷⁸⁹';

/**
 * The pattern for one character of the search. A digit, + or - finds itself or its subscript
 * character (H2O finds H₂O); a superscript character finds itself or the plain one (m² finds a
 * typed m² and an m2 formatted as superscript), but never the subscript one, so O²⁻ does not
 * find O₂⁻. A plain digit never finds a superscript one: a search for 2 must not find m².
 */
function charPattern(c: string): string {
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const i = SUBS.indexOf(c), j = SUPS.indexOf(c);
  if (j >= 0) return `[${j}${c}]`;
  if (c === '⁺') return '[+⁺]';
  if (c === '⁻') return '[\\-⁻]';
  if (i >= 0) return `[${i}${c}]`;
  if (/[0-9]/.test(c)) return `[${c}${SUBS[+c]}]`;
  if (c === '+' || c === '₊') return '[+₊]';
  if (c === '-' || c === '₋') return '[\\-₋]';
  return esc(c);
}

/** A pattern (for a 'u' RegExp) finding the text the way charPattern says, one text character for each of the search's. */
export const scriptsPattern = (q: string): string => [...q].map(charPattern).join('');

/** Does the text have a subscript or superscript digit or sign? */
export const hasScripts = (q: string): boolean => /[₀-₉⁰¹²³⁴-⁹⁺₊⁻₋]/.test(q);
