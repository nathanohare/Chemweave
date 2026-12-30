// The look ahead the RTF reader makes from the start of a header or footer, for a \trowd of its own before the group ends.

/** How much work look aheads may do in all: past it they find nothing (a file made to make each one run on to its end costs a fixed amount, not that for each section). */
export function lookBudget(length: number): { left: number } {
  return { left: 16 * length + 65536 };
}

const NONE: ReadonlySet<string> = new Set();

/**
 * Whether a \trowd comes before the group that `from` is in ends. \binN data and nested destinations (a text box's table,
 * \*) are not looked into, as the reader skips them; a \binN in a picture is read as the reader does, its count checked
 * against where the data ends. `skip` names the other destinations the reader passes over (\object ...). `end` is where the look ended, and `steps` how many characters it went through (taken from `work`).
 */
export function rowAheadIn(s: string, from: number, work: { left: number }, skip: ReadonlySet<string> = NONE): { found: boolean; end: number; steps: number } {
  let depth = 0;
  // (the depth of the destination being passed over, as a text box's, when inside one; and of a picture's, whose \binN count is checked)
  let skipAt = -1, pictAt = -1;
  let j = from;
  // bounded: j only goes forward, a \bin count past the end of the text ends the loop, and the work left runs out
  for (; j < s.length && work.left > 0; j++) {
    work.left--;
    const c = s[j];
    if (c === '\\') {
      const w = /^([a-zA-Z]+)(-?\d+)?/.exec(s.slice(j + 1, j + 40));
      if (w && w[1] === 'bin' && w[2] !== undefined) {
        // (\binN: N bytes of data follow, after one delimiting space, whatever they hold)
        j += 1 + w[0].length;
        if (s[j] === ' ') j++;
        const n = Math.max(0, Number(w[2]));
        let len = Math.min(s.length - j, n);
        if (len > 0 && pictAt >= 0) {
          // (as the reader's readBin: a count that does not end at a brace or control word is wrong, and the data ends at the first brace)
          let k = j + n;
          while (k < s.length && (s[k] === '\r' || s[k] === '\n' || s[k] === ' ')) k++;
          if (k > s.length || (k < s.length && s[k] !== '}' && s[k] !== '\\' && s[k] !== '{')) {
            const close = s.indexOf('}', j);
            if (close >= 0) len = close - j;
          }
        }
        j += len - 1;
        continue;
      }
      if (skipAt < 0 && w && w[1] === 'trowd' && w[2] === undefined) return { found: true, end: j, steps: j - from };
      if (w && w[1] === 'pict' && pictAt < 0) pictAt = depth;
      j++;
    } else if (c === '{') {
      depth++;
      // (a line break after the brace is nothing, as where the group itself is read: rtf.ts groupOpened)
      const at = s[j + 1] === '\r' && s[j + 2] === '\n' ? j + 3 : s[j + 1] === '\n' || s[j + 1] === '\r' ? j + 2 : j + 1;
      if (skipAt < 0 && (s.startsWith('\\*', at) || s.startsWith('\\shp', at) || s.startsWith('\\pict', at) || skip.has(/^\\([a-zA-Z]+)/.exec(s.slice(at, at + 39))?.[1] ?? ''))) skipAt = depth;
    } else if (c === '}') {
      if (skipAt === depth) skipAt = -1;
      if (pictAt === depth) pictAt = -1;
      if (--depth < 0) break;
    }
  }
  return { found: false, end: j, steps: j - from };
}
