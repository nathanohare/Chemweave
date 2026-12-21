// Which Windows code page 8-bit text without a mark was written in (a spreadsheet's CSV, an instrument's report, a project's text file).

/**
 * The Windows code page of 8-bit text that isn't UTF-8: Cyrillic (windows-1251) when most of the
 * letters past ASCII are in runs of three or more made mostly of the bytes C0 to FF (whole words:
 * А to я are those bytes there), else Western European (windows-1252), whose accented letters
 * sit one or two at a time among ASCII ones (café, Größe). Bytes 80 to A0 are punctuation and
 * spaces in both (“ ” … and the no-break space), not letters, and part of no word.
 */
export function guessCodePage(bytes: Uint8Array): string {
  let letters = 0, inRuns = 0, run = 0, upper = 0;
  for (let i = 0; i <= bytes.length; i++) {
    const b = i < bytes.length ? bytes[i] : 0;
    if (b > 0xa0) { letters++; run++; if (b >= 0xc0) upper++; continue; }
    if (run >= 3 && upper * 3 >= run * 2) inRuns += run;
    run = 0;
    upper = 0;
  }
  return letters && inRuns * 2 >= letters ? 'windows-1251' : 'windows-1252';
}
