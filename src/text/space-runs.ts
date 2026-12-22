// Long runs of spaces in text a person typed or pasted, or read from a file. A regular expression
// that can begin at any space of a run and look past it (an end-anchored `\s+$`, or `\s*\(?\s*cm`
// where the run can be split between its pieces) is tried again from each space, so its time grows
// with the square or cube of the run's length: seconds at tens of thousands of spaces. These read
// the run once.

/** `text` without the characters at its end that `drop` says go: what `/[…]+$/` takes off, in one pass. */
export function trimEndWhere(text: string, drop: (c: string) => boolean): string {
  let end = text.length;
  while (end > 0 && drop(text[end - 1])) end--;
  return end === text.length ? text : text.slice(0, end);
}

/** `text` without the characters at its end that are in `chars` (`trimEndChars(name, '. ')` for `/[. ]+$/`). */
export const trimEndChars = (text: string, chars: string): string => trimEndWhere(text, (c) => chars.includes(c));

/** `text` without the characters at either end that are in `chars` (`/^['’]+|['’]+$/g`). */
export function trimChars(text: string, chars: string): string {
  let from = 0;
  while (from < text.length && chars.includes(text[from])) from++;
  return trimEndChars(from ? text.slice(from) : text, chars);
}

/** `text` without the line breaks at its end (`/\n+$/`). */
export const trimEndNewlines = (text: string): string => trimEndWhere(text, (c) => c === '\n');

/** `text` without the spaces (U+0020 only) at its end (`/ +$/`). */
export const trimEndSpaces = (text: string): string => trimEndWhere(text, (c) => c === ' ');

/**
 * `text` cut to at most `max` UTF-16 units, never between the two halves of a character outside the
 * Basic Multilingual Plane (an emoji, a rare CJK character): for a label or a name a damaged or
 * hostile file can make any length.
 */
export function cutTo(text: string, max: number): string {
  if (text.length <= max) return text;
  const c = text.charCodeAt(max - 1);
  return text.slice(0, c >= 0xd800 && c <= 0xdbff ? max - 1 : max);
}

/**
 * `text` with each run of two or more white-space characters made one: a line break when the run
 * holds one, else a space. For reading values out of prose, where the length of a gap says nothing.
 * It changes the text (a blank line between paragraphs becomes one line break, "\r\n" becomes
 * "\n", "a  b" becomes "a b") and its offsets: test or read values from the copy, but never give
 * it back where the text itself is kept or shown (citations in si-import.ts keeps the text as given
 * for that reason; reagentPieces' names, read from a text box, have their gaps made one space).
 */
export function oneSpace(text: string): string {
  return text.replace(/\s{2,}/g, (run) => (run.includes('\n') ? '\n' : run.includes('\r') ? '\r' : ' '));
}
