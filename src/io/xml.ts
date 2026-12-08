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

/**
 * The most levels of elements inside elements a ChemDraw drawing is read or written with (a group
 * in a group in a group; a real drawing has a few). Reading one goes through the levels by calling
 * itself, so a file much deeper than this would overflow the stack (about 1,500 levels fill a 1 MB
 * stack); CDXML and CDX use the same number, so what opens can be saved, copied and embedded.
 */
export const MAX_NESTING = 1000;

/**
 * The largest id a ChemDraw object may have: CDX gives each object's ID as a UINT32 (ChemDraw's CDX
 * format documentation), so 2^32 - 1. CDXML ids, and the ids a paste of a drawing read from one
 * carries, are held to the same.
 */
export const MAX_OBJECT_ID = 2 ** 32 - 1;

/** How many levels of elements lie below `root` (0 for none), counted without calling itself, so any depth can be measured. */
export function nestingDepth(root: Element): number {
  let deepest = 0;
  let depth = 0;
  let e: Element | null = root;
  // (down to the first child, else across to the next sibling, else up until one has a next sibling)
  while (e) {
    if (e.firstElementChild) { e = e.firstElementChild; depth++; if (depth > deepest) deepest = depth; continue; }
    while (e && e !== root && !e.nextElementSibling) { e = e.parentElement; depth--; }
    if (!e || e === root) break;
    e = e.nextElementSibling;
  }
  return deepest;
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
  const find = /<!doctype/gi;
  const parts: string[] = [];
  let from = 0;
  for (let m = find.exec(text); m; find.lastIndex = from, m = find.exec(text)) {
    const at = m.index;
    parts.push(text.slice(from, at));
    let i = at + 9, inSubset = false, end = -1;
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
    from = end + 1;
  }
  if (!from) { if (/<!ENTITY/i.test(text)) throw refuse(); return text; }
  parts.push(text.slice(from));
  const out = parts.join('');
  if (/<!(?:DOCTYPE|ENTITY)/i.test(out)) throw refuse();
  return out;
}
