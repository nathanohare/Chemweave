// Which Windows code page 8-bit text without a mark was written in (a spreadsheet's CSV, an instrument's report, a project's text file).
/**
 * The Windows code page of 8-bit text that isn't UTF-8: Cyrillic (windows-1251) when most of the
 * letters past ASCII are in runs of three or more made mostly of the bytes C0 to FF (whole words:
 * А to я are those bytes there), else Western European (windows-1252), whose accented letters
 * sit one or two at a time among ASCII ones (café, Größe). Bytes 80 to A0 are punctuation and
 * spaces in both (“ ” … and the no-break space), not letters, and part of no word.
 */
export function guessCodePage(bytes) {
    let letters = 0, inRuns = 0, run = 0, upper = 0;
    for (let i = 0; i <= bytes.length; i++) {
        const b = i < bytes.length ? bytes[i] : 0;
        if (b > 0xa0) {
            letters++;
            run++;
            if (b >= 0xc0)
                upper++;
            continue;
        }
        if (run >= 3 && upper * 3 >= run * 2)
            inRuns += run;
        run = 0;
        upper = 0;
    }
    return letters && inRuns * 2 >= letters ? 'windows-1251' : 'windows-1252';
}
/** The letters most used beside another accented one in Western European text (å ä æ é ö ø ü ß, and ð ý þ of Icelandic “þýðing”), as Windows-1252 bytes, small. */
const WESTERN = new Set([0xe5, 0xe4, 0xe6, 0xe9, 0xf6, 0xf8, 0xfc, 0xff, 0xf0, 0xfd, 0xfe]);
/**
 * Whether 8-bit text is surely Cyrillic: guessCodePage takes it so, and its words of such letters hold at least three
 * different letters besides those Western European text has side by side, so "Æøå æøå", "ÅÄÖ", "Þýðing" and "ÉÉÉ" stay as they are.
 * (A spreadsheet's CSV has its File Origin to choose, so it goes by guessCodePage alone.)
 */
function surelyCyrillic(b) {
    if (guessCodePage(b) !== 'windows-1251')
        return false;
    const seen = new Set();
    for (let i = 0, from = 0; i <= b.length && seen.size < 3; i++) {
        if (i < b.length && b[i] > 0xa0)
            continue;
        // (a capital C0 to DF and its small letter E0 to FF count once)
        if (i - from >= 3)
            for (let k = from; k < i; k++)
                if (b[k] >= 0xc0 && !WESTERN.has(b[k] | 0x20))
                    seen.add(b[k] | 0x20);
        from = i + 1;
    }
    return seen.size >= 3;
}
/** How many bytes the UTF-8 character starting at `i` takes (0: the byte there is not the start of one). */
function utf8Length(b, i) {
    const c = b[i];
    if (c < 0x80)
        return 1;
    const cont = (k, lo = 0x80, hi = 0xbf) => i + k < b.length && b[i + k] >= lo && b[i + k] <= hi;
    if (c >= 0xc2 && c <= 0xdf)
        return cont(1) ? 2 : 0;
    if (c === 0xe0)
        return cont(1, 0xa0) && cont(2) ? 3 : 0;
    if (c === 0xed)
        return cont(1, 0x80, 0x9f) && cont(2) ? 3 : 0;
    if (c >= 0xe1 && c <= 0xef)
        return cont(1) && cont(2) ? 3 : 0;
    if (c === 0xf0)
        return cont(1, 0x90) && cont(2) && cont(3) ? 4 : 0;
    if (c >= 0xf1 && c <= 0xf3)
        return cont(1) && cont(2) && cont(3) ? 4 : 0;
    if (c === 0xf4)
        return cont(1, 0x80, 0x8f) && cont(2) && cont(3) ? 4 : 0;
    return 0;
}
/** Whether more of the bytes past ASCII are no part of a UTF-8 character than there are UTF-8 characters: a pair or two in
 *  Windows-1251 text can be read as one by chance ("№—", "СЁ"), and UTF-8 text can hold a stray byte (0xB0 for °). */
function mostlyNotUtf8(b) {
    let good = 0, bad = 0;
    for (let i = 0; i < b.length;) {
        const n = utf8Length(b, i);
        if (b[i] >= 0x80) {
            if (n)
                good++;
            else
                bad++;
        }
        i += n || 1;
    }
    return bad > good;
}
/** Text that is mostly UTF-8: only the bytes that are not are read as Windows-1252 (0xB0 → °), so a δ beside them stays a δ. */
function decodeMixed(b) {
    const utf8 = new TextDecoder('utf-8');
    const cp1252 = new TextDecoder('windows-1252');
    let out = '';
    let good = 0;
    for (let i = 0; i < b.length;) {
        const n = utf8Length(b, i);
        if (n) {
            i += n;
            continue;
        }
        out += utf8.decode(b.subarray(good, i)) + cp1252.decode(b.subarray(i, i + 1));
        good = ++i;
    }
    return out + utf8.decode(b.subarray(good));
}
/**
 * Text with no mark of its encoding (a project's text file, an instrument's report): UTF-8 when all of it is; Windows-1251
 * when it is Cyrillic text; else UTF-8 with each byte that isn't read as Windows-1252.
 */
export function decodeUnmarked(b) {
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(b);
    }
    catch {
        return mostlyNotUtf8(b) && surelyCyrillic(b) ? new TextDecoder('windows-1251').decode(b) : decodeMixed(b);
    }
}
