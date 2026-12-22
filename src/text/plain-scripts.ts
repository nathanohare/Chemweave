// Subscript and superscript digits and signs written as plain characters (CH₃ → CH3, NH₃⁺ → NH3+),
// so text typed on a keyboard finds names and table cells written with real subscripts.

const PLAIN: Record<string, string> = { '⁺': '+', '₊': '+', '⁻': '-', '₋': '-', '−': '-', '\u2010': '-', '\u2011': '-' };
'₀₁₂₃₄₅₆₇₈₉'.split('').forEach((c, i) => (PLAIN[c] = String(i)));
'⁰¹²³⁴⁵⁶⁷⁸⁹'.split('').forEach((c, i) => (PLAIN[c] = String(i)));

/** The raised and lowered letters Unicode has (ⁿBuLi, ⁱPr, Cₙ), beside the plain letters they stand for. */
const SUP_LETTERS = 'ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻ', SUP_PLAIN = 'abcdefghijklmnoprstuvwxyz';
const SUB_LETTERS = 'ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ', SUB_PLAIN = 'aehijklmnoprstuvx';
/** Each of those letters: its plain one, and whether it is raised or lowered. */
const LETTERS = new Map<string, { plain: string; pos: 'sub' | 'sup' }>();
/** Each plain letter with its raised and lowered ones. */
const LETTER_FORMS = new Map<string, string>();
for (const [chars, plain, pos] of [[SUP_LETTERS, SUP_PLAIN, 'sup'], [SUB_LETTERS, SUB_PLAIN, 'sub']] as const) {
  [...chars].forEach((c, i) => {
    LETTERS.set(c, { plain: plain[i], pos });
    LETTER_FORMS.set(plain[i], (LETTER_FORMS.get(plain[i]) ?? plain[i]) + c);
    PLAIN[c] = plain[i];
  });
}

/** The text with sub- and superscript digits, signs and letters as plain ones, and a minus sign (−), Unicode hyphen (U+2010) or non-breaking hyphen as a hyphen. */
export function plainScripts(text: string): string {
  return text.replace(/[^\0-\x7f]/g, (c) => PLAIN[c] ?? c);
}

/** Where a subscript or superscript letter sits (ⁿ: 'sup'), or null for any other character. */
export const letterPlace = (c: string): 'sub' | 'sup' | null => LETTERS.get(c)?.pos ?? null;

const SUBS = '₀₁₂₃₄₅₆₇₈₉', SUPS = '⁰¹²³⁴⁵⁶⁷⁸⁹';

/**
 * The pattern for one character of the search. A digit, + or - finds itself or its subscript
 * character (H2O finds H₂O); a superscript character finds itself or the plain one (m² finds a
 * typed m² and an m2 formatted as superscript), but never the subscript one, so O²⁻ does not
 * find O₂⁻. A plain digit never finds a superscript one: a search for 2 must not find m².
 * `loose`: a plain digit or sign finds all three (Fe3⁺ finds Fe³⁺), for searches that look at
 * words rather than replace them. A minus sign (−), the Unicode hyphen (U+2010) and a non-breaking
 * hyphen count as a hyphen everywhere. ⁻ also finds an en dash, which document/find.ts keeps only
 * where it is raised (the charge of O²–), never in a range. A letter finds its raised and lowered
 * characters (nBuLi finds ⁿBuLi), and those find themselves or the plain letter; a capital does when
 * capitals don't count (`anyCase`: there are no raised capitals to go by, and the i flag doesn't
 * pair N with ⁿ).
 */
function charPattern(c: string, loose: boolean, anyCase: boolean): string {
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const i = SUBS.indexOf(c), j = SUPS.indexOf(c);
  if (j >= 0) return `[${j}${c}]`;
  if (c === '⁺') return '[+⁺]';
  if (c === '⁻') return loose ? '[\\-−\u2010\u2011⁻]' : '[\\-−\u2010\u2011–⁻]';
  if (i >= 0) return `[${i}${c}]`;
  if (/[0-9]/.test(c)) return `[${c}${SUBS[+c]}${loose ? SUPS[+c] : ''}]`;
  if (c === '+' || c === '₊') return c === '+' && loose ? '[+₊⁺]' : '[+₊]';
  if (c === '-' || c === '−' || c === '\u2010' || c === '\u2011' || c === '₋') return c !== '₋' && loose ? '[\\-−\u2010\u2011₋⁻]' : '[\\-−\u2010\u2011₋]';
  const letter = LETTERS.get(c), forms = LETTER_FORMS.get(anyCase ? c.toLowerCase() : c);
  if (letter) return `[${letter.plain}${c}]`;
  if (forms) return `[${forms}]`;
  return esc(c);
}

/** A pattern (for a 'u' RegExp) finding the text the way charPattern says, one text character for each of the search's. */
export const scriptsPattern = (q: string, loose = false, anyCase = false): string => [...q].map((c) => charPattern(c, loose, anyCase)).join('');

/** scriptsPattern as a RegExp, or null for a search too long to make one of (it then finds nothing). */
export function scriptsRegExp(q: string, flags: string, loose = false): RegExp | null {
  try {
    const re = new RegExp(scriptsPattern(q, loose, flags.includes('i')), flags);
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
