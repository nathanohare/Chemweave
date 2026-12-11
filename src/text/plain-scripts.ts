// Subscript and superscript digits and signs written as plain characters (CH₃ → CH3, NH₃⁺ → NH3+),
// so text typed on a keyboard finds names and table cells written with real subscripts.

const PLAIN: Record<string, string> = { '⁺': '+', '₊': '+', '⁻': '-', '₋': '-', '−': '-' };
'₀₁₂₃₄₅₆₇₈₉'.split('').forEach((c, i) => (PLAIN[c] = String(i)));
'⁰¹²³⁴⁵⁶⁷⁸⁹'.split('').forEach((c, i) => (PLAIN[c] = String(i)));

/** The text with sub- and superscript digits and signs as plain ones, and a minus sign (−) as a hyphen. */
export function plainScripts(text: string): string {
  return text.replace(/[₀-₉⁰¹²³⁴-⁹⁺₊⁻₋−]/g, (c) => PLAIN[c]);
}

const SUBS = '₀₁₂₃₄₅₆₇₈₉', SUPS = '⁰¹²³⁴⁵⁶⁷⁸⁹';

/**
 * The pattern for one character of the search. A digit, + or - finds itself or its subscript
 * character (H2O finds H₂O); a superscript character finds itself or the plain one (m² finds a
 * typed m² and an m2 formatted as superscript), but never the subscript one, so O²⁻ does not
 * find O₂⁻. A plain digit never finds a superscript one: a search for 2 must not find m².
 * `loose`: a plain digit or sign finds all three (Fe3⁺ finds Fe³⁺), for searches that look at
 * words rather than replace them. A minus sign (−) counts as a hyphen everywhere.
 */
function charPattern(c: string, loose: boolean): string {
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const i = SUBS.indexOf(c), j = SUPS.indexOf(c);
  if (j >= 0) return `[${j}${c}]`;
  if (c === '⁺') return '[+⁺]';
  if (c === '⁻') return '[\\-−⁻]';
  if (i >= 0) return `[${i}${c}]`;
  if (/[0-9]/.test(c)) return `[${c}${SUBS[+c]}${loose ? SUPS[+c] : ''}]`;
  if (c === '+' || c === '₊') return c === '+' && loose ? '[+₊⁺]' : '[+₊]';
  if (c === '-' || c === '−' || c === '₋') return c !== '₋' && loose ? '[\\-−₋⁻]' : '[\\-−₋]';
  return esc(c);
}

/** A pattern (for a 'u' RegExp) finding the text the way charPattern says, one text character for each of the search's. */
export const scriptsPattern = (q: string, loose = false): string => [...q].map((c) => charPattern(c, loose)).join('');

/** scriptsPattern as a RegExp, or null for a search too long to make one of (it then finds nothing). */
export function scriptsRegExp(q: string, flags: string, loose = false): RegExp | null {
  try {
    const re = new RegExp(scriptsPattern(q, loose), flags);
    // (the engine builds a long pattern only when first used, and fails there: try it once here)
    re.test('');
    re.lastIndex = 0;
    return re;
  } catch {
    return null;
  }
}

/** Does the text have a subscript or superscript digit or sign? */
export const hasScripts = (q: string): boolean => /[₀-₉⁰¹²³⁴-⁹⁺₊⁻₋]/.test(q);
