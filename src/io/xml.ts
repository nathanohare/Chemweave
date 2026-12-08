// Fast walks over a parsed XML tree. Live DOM collections (getElementsByTagName, children)
// can be slow on large files in some XML engines, so these build plain arrays once.

/** Element children of `e`, in order. */
export function kids(e: Element): Element[] {
  const out: Element[] = [];
  for (let c = e.firstElementChild; c; c = c.nextElementSibling) out.push(c);
  return out;
}

/** Every element below `root`, in document order (the same order as getElementsByTagName('*')). */
export function descendants(root: Element): Element[] {
  const out: Element[] = [];
  const visit = (e: Element) => {
    for (let c = e.firstElementChild; c; c = c.nextElementSibling) {
      out.push(c);
      visit(c);
    }
  };
  visit(root);
  return out;
}

/** Text with each lone half of a surrogate pair (left when text is cut inside an emoji, or pasted
 * from some PDFs) made U+FFFD: XML can't hold one, and the desktop app's JSON reader refuses one. */
export function wellFormed(text: string): string {
  return text.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g, (c) => (c.length === 2 ? c : '\uFFFD'));
}

/**
 * XML text without its DOCTYPE, internal subset included, so a file can neither fetch a DTD
 * nor declare entities that swell into a huge text. A DOCTYPE that can't be cut out cleanly
 * (so might still declare something) is refused.
 */
export function withoutDoctype(text: string): string {
  const refuse = () => new Error('This file declares XML entities, which are not allowed.');
  // A scan by hand, each character looked at once: a regular expression for the internal subset
  // backtracked over the rest of the text at every unclosed "<!DOCTYPE[", so a crafted file froze
  // the app before it was refused (review F626).
  // (found in the text itself, never in a lower-cased copy, whose length can differ: İ becomes two
  // characters; review of batch 03)
  // (comments, CDATA sections and processing instructions are stepped over whole: "<!DOCTYPE x>" or
  // "<!ENTITY" written as text in one is text, kept as it is; one left unclosed is refused, so it can
  // never hide a DOCTYPE from this scan that the parser would still read; review of PR #1085)
  const parts: string[] = [];
  let from = 0, at = 0;
  for (let lt = text.indexOf('<', at); lt >= 0; lt = text.indexOf('<', at)) {
    const next = text[lt + 1];
    if (next === '?') { const e = text.indexOf('?>', lt + 2); if (e < 0) throw refuse(); at = e + 2; continue; }
    if (next !== '!') { at = lt + 1; continue; }
    if (text.startsWith('<!--', lt)) { const e = text.indexOf('-->', lt + 4); if (e < 0) throw refuse(); at = e + 3; continue; }
    if (text.startsWith('<![CDATA[', lt)) { const e = text.indexOf(']]>', lt + 9); if (e < 0) throw refuse(); at = e + 3; continue; }
    if (/^entity/i.test(text.slice(lt + 2, lt + 8))) throw refuse();
    if (!/^doctype/i.test(text.slice(lt + 2, lt + 9))) { at = lt + 2; continue; }
    parts.push(text.slice(from, lt));
    let i = lt + 9, inSubset = false, end = -1;
    while (i < text.length) {
      const c = text[i];
      if (inSubset) {
        if (c === ']') inSubset = false;
        else if (c === '"' || c === "'") { const q = text.indexOf(c, i + 1); if (q < 0) throw refuse(); i = q; }
      } else if (c === '[') inSubset = true;
      else if (c === '>') { end = i; break; }
      i++;
    }
    if (end < 0) throw refuse();
    from = at = end + 1;
  }
  if (!from) return text;
  parts.push(text.slice(from));
  return parts.join('');
}

/**
 * Text parsed as XML with its DOCTYPE cut out, so entities it declares are never expanded (a use of
 * one is then a parser error); a DOCTYPE left unclosed or a stray ENTITY gives a parser error too,
 * so callers that check for one need no other check.
 */
export function parseNoDoctype(text: string, type: DOMParserSupportedType = 'application/xml'): Document {
  let cut: string;
  try { cut = withoutDoctype(text); } catch { cut = '<parsererror/>'; }
  return new DOMParser().parseFromString(cut, type);
}

/**
 * A package part (content.xml) read as XML, its DOCTYPE cut out (withoutDoctype: entities it
 * declares are never expanded, a use of one making it unreadable; an unclosed DOCTYPE throws), or
 * null when the part is missing or isn't XML.
 */
export function xmlPart(bytes: Uint8Array | undefined): Document | null {
  if (!bytes) return null;
  const doc = new DOMParser().parseFromString(withoutDoctype(new TextDecoder().decode(bytes)), 'application/xml');
  return doc.getElementsByTagName('parsererror').length ? null : doc;
}
