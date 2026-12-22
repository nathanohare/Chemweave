// Characters that show as nothing, read past at a link's ends wherever a link is judged: when a
// copied link is kept (own-copy.ts allowedLink) and when a link is followed (links-ui.ts
// followLink). One set, here, so the two read a link the same way.

/**
 * At the start of a text, a run of characters that show as nothing and are no space: control and
 * format characters (\p{Cc}, \p{Cf}), every other Default_Ignorable_Code_Point (Unicode's
 * DerivedCoreProperties.txt: a combining grapheme joiner, a Hangul filler, a variation selector, a
 * tag character) and U+2800 BRAILLE PATTERN BLANK (a symbol that is drawn blank).
 */
export const INVISIBLE_START = /^[\p{Cc}\p{Cf}\p{DI}\u2800]+/u;

/**
 * The same with every kind of space too: \s, which holds Unicode's spaces (\p{Zs}), its line and
 * paragraph separators (\p{Zl}, \p{Zp}), tabs and line breaks.
 */
export const BLANK_START = /^[\s\p{Cc}\p{Cf}\p{DI}\u2800]+/u;

/** One character of BLANK_START's set: for trimming a text's end in a loop, which a regular expression would do by trying again from every character of a long run inside. */
export const BLANK_CHAR = /^[\s\p{Cc}\p{Cf}\p{DI}\u2800]$/u;

/**
 * Where `t` ends once BLANK_START's set is trimmed from its end: the same characters as at its
 * start, a character beyond U+FFFF (a tag character, U+E0020 to U+E007F) too, which is two UTF-16
 * units and is tested whole.
 */
export function blankEnd(t: string): number {
  let e = t.length;
  // bounded: e falls by 1 or 2 each time round, from the text's length to 0
  while (e > 0) {
    // (a low surrogate after a high one: the two are one character)
    const pair = e > 1 && /[\udc00-\udfff]/.test(t[e - 1]) && /[\ud800-\udbff]/.test(t[e - 2]);
    const n = pair ? 2 : 1;
    if (!BLANK_CHAR.test(t.slice(e - n, e))) break;
    e -= n;
  }
  return e;
}
