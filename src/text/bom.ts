// The byte order mark. A text file saved by Notepad, Excel or another Windows program may start
// with U+FEFF; it is no part of the text. Each reader used to strip it its own way (or forgot),
// so one does it for all (tests/single-entry-point.test.ts counts the raw forms).

/** The text without a byte order mark at its start (only there: one inside the text is kept). */
export function withoutBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}
