// Where the lines of a ChemDraw text start, for the CDXML reader and Manuscript Check.

import { maxOf } from './min-max';

/**
 * Which of a text's characters start a line after the first, by ChemDraw's LineStarts `ends`: bytes of
 * UTF-8, or characters in some older files (ChemDraw 21), which the last one, the length of the whole
 * text, tells apart. Null for offsets that don't fit the text (a line that would start past its end).
 */
export function lineStartsIn(chars: readonly string[], ends: readonly number[]): number[] | null {
  const size = (ch: string) => { const cp = ch.codePointAt(0)!; return cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4; };
  const byteLen = chars.reduce((n, c) => n + size(c), 0), last = maxOf(ends);
  const inChars = last === chars.length && last !== byteLen;
  if (!inChars && maxOf(ends.filter((e) => e < last)) > byteLen) return null;
  const want = new Set(ends), out: number[] = [];
  let at = 0;
  chars.forEach((c, i) => { if (i > 0 && want.has(at)) out.push(i); at += inChars ? 1 : size(c); });
  return out;
}
