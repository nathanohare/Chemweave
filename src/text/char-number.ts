// A character written by its number (&#955; or &#x3BB; in XML and HTML, U+03BB typed in Insert
// Symbol): the one rule every reader of such numbers keeps.

/**
 * The character numbered `n`, or null when there is none to give: NUL, a surrogate half
 * (U+D800 to U+DFFF, never a character on its own) or a number past U+10FFFF, the last one
 * Unicode has (String.fromCodePoint would throw).
 */
export function charOfNumber(n: number): string | null {
  if (!Number.isInteger(n) || n < 1 || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) return null;
  return String.fromCodePoint(n);
}
