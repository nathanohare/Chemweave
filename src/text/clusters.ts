// A text's whole characters as people see them: a letter with its combining accents, an emoji with
// what joins to it, or one of the characters beyond the basic plane (𝛼), which are two UTF-16 units.

let segmenter: Intl.Segmenter | null | undefined;
const own = (): Intl.Segmenter | null => (segmenter ??= typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null);

/** Without Intl.Segmenter: a flag's two letters, or one code point with the marks and joined emoji after it. */
const WHOLE = /\p{Regional_Indicator}{2}|.(?:[\p{M}\p{Emoji_Modifier}]|\u200d\p{Extended_Pictographic}|[\u200c\u200d])*/gsu;

/**
 * Where each whole character of `text` starts, or null when every UTF-16 unit is one (all text of
 * letters below U+0300: found by one quick test, as text is drawn many times a second).
 */
export function charStarts(text: string, by: Intl.Segmenter | null = own()): number[] | null {
  if (!/[\u0300-\uffff]/.test(text)) return null;
  const out: number[] = [];
  if (by) for (const s of by.segment(text)) out.push(s.index);
  else for (const s of text.matchAll(WHOLE)) out.push(s.index!);
  return out.length === text.length ? null : out;
}

/** How many whole characters `text` has (character spacing goes after each). */
export const charCount = (text: string): number => charStarts(text)?.length ?? text.length;
