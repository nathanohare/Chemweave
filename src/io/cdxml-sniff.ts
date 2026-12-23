// Whether text is a CDXML document: <CDXML after the prolog (an XML declaration, a DOCTYPE, and
// any comments or processing instructions; Chemweave keeps a file's own prolog when it writes it
// back, so a CDXML with a comment before <CDXML must read as one). One check for every place that
// tells CDXML text from other text: opening a file, pasting, a picture's drawing inside.

/** Whether `text` starts as a CDXML document (after any prolog). */
export function startsAsCdxml(text: string): boolean {
  return cdxmlRootAt(text) >= 0;
}

/** Where the <CDXML root element starts, after any prolog (a "<CDXML" inside a comment doesn't count); -1 when the text doesn't start as CDXML. */
export function cdxmlRootAt(text: string): number {
  let at = 0;
  // (by index, not one regular expression: a long comment can't make it slow)
  for (;;) {
    while (at < text.length && /\s/.test(text[at])) at++;
    if (text.startsWith('<?', at)) { const end = text.indexOf('?>', at + 2); if (end < 0) return -1; at = end + 2; continue; }
    if (text.startsWith('<!--', at)) { const end = text.indexOf('-->', at + 4); if (end < 0) return -1; at = end + 3; continue; }
    if (/^<!DOCTYPE/i.test(text.slice(at, at + 9))) { const end = doctypeEnd(text, at); if (end < 0) return -1; at = end; continue; }
    break;
  }
  return /^<CDXML[\s>/]/i.test(text.slice(at, at + 7)) ? at : -1;
}

/**
 * Where the DOCTYPE starting at `at` ends (just after its closing >), or -1 when it doesn't. An
 * internal subset, <!DOCTYPE CDXML [ <!ELEMENT CDXML ANY> ]>, has > of its own, and a quoted
 * literal, a comment or a processing instruction in it can hold [, ] or > (XML 1.0, 2.8): each character is looked at once.
 */
export function doctypeEnd(text: string, at: number): number {
  let inSubset = false;
  for (let i = at + 9; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'") { const close = text.indexOf(c, i + 1); if (close < 0) return -1; i = close; }
    else if (inSubset && c === '<' && text.startsWith('<!--', i)) { const close = text.indexOf('-->', i + 4); if (close < 0) return -1; i = close + 2; }
    else if (inSubset && c === '<' && text[i + 1] === '?') { const close = text.indexOf('?>', i + 2); if (close < 0) return -1; i = close + 1; }
    else if (c === '[' && !inSubset) inSubset = true;
    else if (c === ']' && inSubset) inSubset = false;
    else if (c === '>' && !inSubset) return i + 1;
  }
  return -1;
}

/** Where the root element starts in XML text: after whitespace, declarations, comments and a DOCTYPE (by index, so nothing can backtrack); -1 when a prolog part isn't closed. */
export function xmlRootAt(text: string): number {
  let at = 0;
  for (;;) {
    while (at < text.length && /\s/.test(text[at])) at++;
    if (text.startsWith('<?', at)) { const end = text.indexOf('?>', at + 2); if (end < 0) return -1; at = end + 2; continue; }
    if (text.startsWith('<!--', at)) { const end = text.indexOf('-->', at + 4); if (end < 0) return -1; at = end + 3; continue; }
    if (/^<!DOCTYPE/i.test(text.slice(at, at + 9))) { const end = doctypeEnd(text, at); if (end < 0) return -1; at = end; continue; }
    return at;
  }
}

/** Whether XML text is an SVG document: <svg is its root, after any prolog (an XML declaration and comments, in any number and order). */
export function startsAsSvg(text: string): boolean {
  const at = xmlRootAt(text);
  return at >= 0 && /^<(?:[A-Za-z_][\w.-]*:)?svg[\s>/]/i.test(text.slice(at, at + 80));
}

/** How many "<svg" with no end are passed over in looking for the root's start tag. */
const MOST_STARTS = 16;

/**
 * Where an SVG's root start tag starts and ends (past its ">"), any ">" inside quoted attribute values
 * skipped, and a "<svg" written before the root (in a comment, a DOCTYPE or a processing instruction)
 * not taken for it; null when there is none.
 */
export function svgStartTag(svg: string): { start: number; end: number } | null {
  const root = xmlRootAt(svg);
  if (root < 0) return null;
  const start = /<svg\b/g;
  start.lastIndex = root;
  for (let n = 0; n < MOST_STARTS; n++) {
    const m = start.exec(svg);
    if (!m) return null;
    for (let i = start.lastIndex; i < svg.length; i++) {
      const c = svg[i];
      if (c === '>') return { start: m.index, end: i + 1 };
      if (c !== '"' && c !== "'") continue;
      i = svg.indexOf(c, i + 1);
      if (i < 0) break;
    }
  }
  return null;
}
