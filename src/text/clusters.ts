// A text's whole characters as people see them: a letter with its combining accents, an emoji with
// what joins to it, or one of the characters beyond the basic plane (𝛼), which are two UTF-16 units.

let segmenter: Intl.Segmenter | null | undefined;
const own = (): Intl.Segmenter | null => (segmenter ??= typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null);

/** Without Intl.Segmenter, roughly the same: a flag's two letters, a line break of two units, or one code point with the marks, tags (a region's flag) and joined emoji after it. */
const WHOLE = /\p{Regional_Indicator}{2}|\r\n|.(?:[\p{M}\p{Emoji_Modifier}\u{e0020}-\u{e007f}]|\u200d\p{Extended_Pictographic}|[\u200c\u200d])*/gsu;

/**
 * Where each whole character of `text` starts, or null when every UTF-16 unit is one (all text of
 * letters below U+0300: found by one quick test, as text is drawn many times a second).
 */
export function charStarts(text: string, by?: Intl.Segmenter | null): readonly number[] | null {
  if (by !== undefined) return findStarts(text, by);
  if (last?.text !== text) last = { text, starts: findStarts(text, own()) };
  return last.starts;
}

/** The last text looked at: drawing or clicking a spaced text asks about the same one for each of its characters. */
let last: { text: string; starts: readonly number[] | null } | null = null;

function findStarts(text: string, by: Intl.Segmenter | null): number[] | null {
  if (!/[\u0300-\uffff]/.test(text)) return null;
  const out: number[] = [];
  if (by) for (const s of by.segment(text)) out.push(s.index);
  else for (const s of text.matchAll(WHOLE)) out.push(s.index!);
  // (an object in the text, ￼, is a character of its own, whatever mark follows it)
  for (let i = text.indexOf('\ufffc'); i >= 0; i = text.indexOf('\ufffc', i + 1)) out.push(i, i + 1);
  const starts = text.includes('\ufffc') ? [...new Set(out)].filter((i) => i < text.length).sort((a, b) => a - b) : out;
  return starts.length === text.length ? null : starts;
}

/** The whole characters of `text`. */
export const wholeChars = (text: string): string[] => { const at = charStarts(text); return at ? at.map((a, i) => text.slice(a, at[i + 1])) : [...text]; };

/** How many whole characters `text` has (character spacing goes after each). */
export const charCount = (text: string): number => charStarts(text)?.length ?? text.length;

/** How many whole characters start before the `k`-th unit of `text`. */
export function charsBefore(text: string, k: number): number {
  const starts = charStarts(text);
  if (!starts) return Math.min(k, text.length);
  let a = 0, b = starts.length;
  while (a < b) { const m = (a + b) >> 1; if (starts[m] < k) a = m + 1; else b = m; }
  return a;
}

/** The line of `text` a place is in, as [start, end]: characters never go over a line break, and a long document is not read whole for one key. */
export const lineAround = (text: string, at: number): [number, number] => {
  const end = text.indexOf('\n', at);
  return [at > 0 ? text.lastIndexOf('\n', at - 1) + 1 : 0, end < 0 ? text.length : end];
};

/** Where the whole character that ends at or holds the place `at` starts (the caret one to the left). */
export function charBefore(text: string, at: number): number {
  if (at <= 0) return 0;
  const [a, b] = lineAround(text, at);
  if (at === a) return at - 1;
  const starts = charStarts(text.slice(a, b));
  if (!starts) return at - 1;
  return a + starts[Math.max(0, charsBefore(text.slice(a, b), at - a) - 1)];
}

/** Where the whole character that starts at or holds the place `at` ends (the caret one to the right). */
export function charAfter(text: string, at: number): number {
  if (at >= text.length) return text.length;
  const [a, b] = lineAround(text, at);
  if (at === b) return at + 1;
  const line = text.slice(a, b), starts = charStarts(line);
  if (!starts) return at + 1;
  return a + (starts[charsBefore(line, at - a + 1)] ?? line.length);
}
