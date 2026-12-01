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
    if (/^<!DOCTYPE/i.test(text.slice(at, at + 9))) {
      // (an internal subset, <!DOCTYPE CDXML [ <!ELEMENT CDXML ANY> ]>, has > of its own: the
      // DOCTYPE ends at the first > after its ])
      const end = text.indexOf('>', at), open = text.indexOf('[', at);
      const close = open >= 0 && (end < 0 || open < end) ? text.indexOf(']', open) : -1;
      const last = close >= 0 ? text.indexOf('>', close) : open >= 0 && open < end ? -1 : end;
      if (last < 0) return -1;
      at = last + 1;
      continue;
    }
    break;
  }
  return /^<CDXML[\s>/]/i.test(text.slice(at, at + 7)) ? at : -1;
}
