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

/** One character (one UTF-16 unit) of BLANK_START's set: for trimming a text's end in a loop, which a regular expression would do by trying again from every character of a long run inside. */
export const BLANK_CHAR = /^[\s\p{Cc}\p{Cf}\p{DI}\u2800]$/u;
