// Telling the parts of a formula's text that are not formula apart from the rest: text in
// quotes, a sheet name in single quotes (only when a ! follows it: 'My Sheet'!A1), and a table
// reference in brackets (Table1['#Moles], where the ' is an escape and not a quote).

/**
 * The formula cut into pieces that alternate: plain formula text, then a protected piece, then
 * plain again… (the first and last pieces are plain, possibly empty). The pieces joined are the
 * text again.
 */
export function formulaParts(text: string): string[] {
  const parts: string[] = [];
  let from = 0;
  const protect = (start: number, end: number) => { parts.push(text.slice(from, start), text.slice(start, end)); from = end; };
  // Where the text in single quotes that begins at `i` closes: the run of 's after it closes it when it is odd ('' is a quote inside it),
  // else the next odd run does. Each run is gone through once, however many 's no ! follows (a file can have thousands in a row).
  let runEnd = -1, odd = -1;
  const closing = (i: number): number => {
    if (runEnd < i) { runEnd = i; while (text[runEnd + 1] === "'") runEnd++; }
    if ((runEnd - i) % 2) return runEnd;
    if (odd <= runEnd) {
      for (odd = runEnd + 1; odd < text.length; odd++) {
        if (text[odd] !== "'") continue;
        const from = odd;
        while (text[odd + 1] === "'") odd++;
        if ((odd - from) % 2 === 0) break;
      }
    }
    return odd;
  };
  for (let i = 0; i < text.length;) {
    const ch = text[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < text.length && !(text[j] === '"' && text[j + 1] !== '"')) j += text[j] === '"' ? 2 : 1;
      protect(i, Math.min(text.length, j + 1));
      i = from;
    } else if (ch === "'") {
      // a quoted sheet name, when a ! follows it
      const j = closing(i);
      if (j < text.length && text[j + 1] === '!') { protect(i, j + 1); i = from; } else i++;
    } else if (ch === '[') {
      // brackets may nest ([[#This Row],[Col]]); a ' inside takes the next character as a plain one
      let depth = 0, j = i;
      for (; j < text.length; j++) {
        if (text[j] === "'") j++;
        else if (text[j] === '[') depth++;
        else if (text[j] === ']' && --depth === 0) break;
      }
      protect(i, Math.min(text.length, j + 1));
      i = from;
    } else i++;
  }
  parts.push(text.slice(from));
  return parts;
}

/** `fn` applied to the plain parts of a formula, the protected parts kept as they are. */
export function mapPlain(text: string, fn: (plain: string) => string): string {
  return formulaParts(text).map((p, i) => (i % 2 ? p : fn(p))).join('');
}

/**
 * The formula with each protected part held back as a marker (so that a pattern can still see
 * "a sheet name was here"), and how to put them back.
 */
export function maskParts(text: string): { masked: string; unmask: (s: string) => string } {
  const parts = formulaParts(text);
  const held: string[] = [];
  const masked = parts.map((p, i) => (i % 2 ? `\u0001${held.push(p) - 1}\u0002` : p)).join('');
  return { masked, unmask: (s) => s.replace(/\u0001(\d+)\u0002/g, (_, n: string) => held[Number(n)]) };
}
