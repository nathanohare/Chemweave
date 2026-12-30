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
 * Text for an XML or SVG file without the characters XML 1.0 can't write at all, escaped or not (its Char
 * production, section 2.2): one anywhere makes strict readers refuse the whole file. A vertical tab (a line
 * break in text from some programs) becomes a space and the others go, or all become `instead`, for a text
 * that gives a place for each of its characters.
 */
export function xmlChars(text: string, instead?: string): string {
  return wellFormed(text).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, (c) => instead ?? (c === '\u000B' ? ' ' : ''));
}

/** Whether XML 1.0 allows the character of this number (section 2.2, Char). */
const xmlCode = (c: number): boolean => c === 9 || c === 10 || c === 13 || (c >= 0x20 && c <= 0xd7ff) || (c >= 0xe000 && c <= 0xfffd) || (c >= 0x10000 && c <= 0x10ffff);

/**
 * An SVG picture as a data: address for an <img>. encodeURIComponent throws on a lone surrogate half
 * (text pasted or read from a file can hold one), which left the picture out, so it is made U+FFFD first;
 * and so is a control character XML 1.0 doesn't allow (section 2.2, Char), which made the browser refuse
 * the whole picture (a tab and line ends stay), written as itself or as a number (&#1;, which section 4.1 doesn't
 * allow either).
 */
export function svgDataUrl(svg: string): string {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xmlChars(svg, '\ufffd').replace(/&#(?:x([0-9a-f]+)|(\d+));/gi, (ref, hex?: string, dec?: string) => (xmlCode(hex ? parseInt(hex, 16) : Number(dec)) ? ref : '\ufffd')));
}

/**
 * XML text without its DOCTYPE, internal subset included, so a file can neither fetch a DTD
 * nor declare entities that swell into a huge text. A DOCTYPE that can't be cut out cleanly
 * (so might still declare something) is refused. Each internal subset cut out is added to
 * `subsets`, when given.
 */
export function withoutDoctype(text: string, subsets?: string[]): string {
  const got = cutDoctypes(text, subsets);
  // (the text either side of a DOCTYPE cut out, joined, must not make one: "<!DOC" + "<!DOCTYPE x>" +
  // "TYPE svg [...]" would. A file with only its own DOCTYPE has none left to find; one scan more,
  // never one for each DOCTYPE)
  if (got !== text && cutDoctypes(got) !== got) throw doctypeRefused();
  return got;
}

/** Whether the text's DOCTYPE declares entities (or can't be told from the text round it): Office opens no part that does. */
export function declaresEntities(text: string): boolean {
  const subsets: string[] = [];
  try { withoutDoctype(text, subsets); } catch { return true; }
  return subsets.some((x) => /<!entity/i.test(x));
}

// (one of the reader's own refusals: a file that declares entities is refused, never read in part)
const doctypeRefused = () => new PartRefused('This file declares XML entities, which are not allowed.');
/** Text that ends inside a comment, a CDATA section or a processing instruction, as one cut off while it was copied does. */
const cutOff = () => new PartCutOff('This file ends inside a comment or a similar part that is never closed.');

/**
 * Where the DOCTYPE starting at `lt` ends (the index of its closing '>'), its internal subset stepped
 * over with the quoted values, comments and processing instructions in it; -1 when it is never closed.
 * Each internal subset is added to `subsets`, when given, without its comments and processing instructions
 * (a space stands for each, so what is either side of one is never joined).
 */
function doctypeEnd(text: string, lt: number, subsets?: string[]): number {
  let i = lt + 9, inSubset = false, subsetAt = -1;
  const said: string[] = [];
  while (i < text.length) {
    const c = text[i];
    if (inSubset) {
      if (c === ']') { inSubset = false; if (subsets) { said.push(text.slice(subsetAt, i)); subsets.push(said.join(' ')); said.length = 0; } }
      else if (c === '"' || c === "'") { const q = text.indexOf(c, i + 1); if (q < 0) return -1; i = q; }
      // (a comment or processing instruction in the subset is stepped over whole: a quote or "]" in
      // one is its text)
      else if (text.startsWith('<!--', i)) { const q = text.indexOf('-->', i + 4); if (q < 0) return -1; if (subsets) said.push(text.slice(subsetAt, i)); i = q + 2; subsetAt = q + 3; }
      else if (text.startsWith('<?', i)) { const q = text.indexOf('?>', i + 2); if (q < 0) return -1; if (subsets) said.push(text.slice(subsetAt, i)); i = q + 1; subsetAt = q + 2; }
    } else if (c === '[') { inSubset = true; subsetAt = i + 1; }
    else if (c === '>') return i;
    i++;
  }
  return -1;
}

/** The text with each DOCTYPE cut out (withoutDoctype), once over. */
function cutDoctypes(text: string, subsets?: string[]): string {
  const refuse = doctypeRefused;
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
    if (next === '?') { const e = text.indexOf('?>', lt + 2); if (e < 0) throw cutOff(); at = e + 2; continue; }
    if (next !== '!') { at = lt + 1; continue; }
    if (text.startsWith('<!--', lt)) { const e = text.indexOf('-->', lt + 4); if (e < 0) throw cutOff(); at = e + 3; continue; }
    if (text.startsWith('<![CDATA[', lt)) { const e = text.indexOf(']]>', lt + 9); if (e < 0) throw cutOff(); at = e + 3; continue; }
    if (/^entity/i.test(text.slice(lt + 2, lt + 8))) throw refuse();
    if (!/^doctype/i.test(text.slice(lt + 2, lt + 9))) { at = lt + 2; continue; }
    parts.push(text.slice(from, lt));
    const end = doctypeEnd(text, lt, subsets);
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
 * as does text nested more than MAX_PART_NESTING deep (found before it is parsed, as for a part of
 * an Office or OpenDocument file: Node's parser takes minutes over one nested tens of thousands
 * deep), so callers that check for one need no other check.
 */
export function parseNoDoctype(text: string, type: DOMParserSupportedType = 'application/xml'): Document {
  let cut: string;
  try { cut = withoutDoctype(text); } catch { cut = '<parsererror/>'; }
  if (nestedDeeperThan(cut, partNestingLimit())) cut = '<parsererror/>';
  return new DOMParser().parseFromString(cut, type);
}

/** XML's predefined entities (XML 1.0 §4.6), never written in from a file's declaration. */
const PREDEFINED = new Set(['lt', 'gt', 'amp', 'apos', 'quot']);

/** The most characters an SVG's own entities may add to it when expanded (an Illustrator file adds a few hundred). */
const MOST_ENTITY_TEXT = 1_000_000;

/**
 * SVG text with its DOCTYPE cut out and the entities it declares written in, so a drawing program's
 * SVG still reads (Adobe Illustrator declares its namespaces as entities and writes
 * xmlns:x="&ns_extend;") while a file whose entities swell into a huge text is refused before any
 * parser sees it. Only plain entities are written in: ones declared in the file itself whose text
 * holds no reference of its own (no & or %, but for character references such as &#169;, which
 * can't name an entity) and no markup (<), adding at most 1 MB in all. Element, attribute-list and
 * notation declarations add no text and are cut out with the DOCTYPE (an attribute's default value
 * declared there is then not given). A DOCTYPE declaring anything else (parameter or external
 * entities, references to parameter entities) is refused, as is one that can't be cut out cleanly.
 * Throws when refused.
 */
export function withSvgEntities(text: string): string {
  const refuse = () => new Error('This picture declares XML entities that are not allowed.');
  const subsets: string[] = [];
  const cut = withoutDoctype(text, subsets);
  if (!subsets.length) return cut;
  const values = new Map<string, string>();
  // (each declaration matched in one pass: its quoted strings, where a > is text, stepped over whole)
  // (a quoted part may hold a %, as an attribute's default "50%" does: a parameter entity is not
  // read inside one, XML 1.0 §2.8 WFC PEs in Internal Subset; outside one a % is refused)
  const decl = /\s+|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!(?:ELEMENT|ATTLIST|NOTATION)\s[^<>"'%]*(?:(?:"[^"]*"|'[^']*')[^<>"'%]*)*>|<!ENTITY\s+([A-Za-z_][\w.-]*)\s*("[^"]*"|'[^']*')\s*>/y;
  for (const subset of subsets) {
    decl.lastIndex = 0;
    while (decl.lastIndex < subset.length) {
      const m = decl.exec(subset);
      if (!m) throw refuse();
      if (!m[1]) continue;
      const value = m[2].slice(1, -1);
      // (a character reference, XML 1.0 §4.1, names a character, never an entity: it can't nest. It is
      // written in as it is, so the parser reads it in the picture's text as that character: "&#60;g/&#62;"
      // shows as the text "<g/>", where a reader that expands it when the entity is declared, §4.5,
      // would draw a group. Safe, and only different in such a rare file)
      if (/[&%<]/.test(value.replace(/&#(?:[0-9]{1,7}|x[0-9A-Fa-f]{1,6});/g, ''))) throw refuse();
      // (the five predefined names, §4.6, keep their own meaning)
      if (PREDEFINED.has(m[1])) continue;
      // (the first declaration of a name is the one that counts, XML 1.0 §4.2; the quotes are written
      // as references, as the text may go into an attribute value)
      if (!values.has(m[1])) values.set(m[1], value.replace(/"/g, '&quot;').replace(/'/g, '&apos;'));
    }
  }
  if (!values.size) return cut;
  let added = 0;
  // (written in where the parser would read a reference, in text and attribute values: a comment,
  // CDATA section or processing instruction keeps its text as it is, so a value can't end one early
  // either, nor counts toward the limit there; each is closed, as withoutDoctype has checked)
  const out = cut.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|&([A-Za-z_][\w.-]*);/g, (ref, name: string | undefined) => {
    if (name === undefined) return ref;
    const v = values.get(name);
    if (v === undefined) return ref;
    if ((added += v.length) > MOST_ENTITY_TEXT) throw refuse();
    return v;
  });
  return out;
}

/**
 * SVG text as it is checked, to be saved or passed on in place of the text given: its DOCTYPE cut
 * out and its plain entities written in (withSvgEntities), so what is kept is what was checked and
 * no later reader expands anything; null when refused or (where there is a parser) not well-formed.
 */
export function checkedSvgText(text: string): string | null {
  let got: string;
  try { got = withSvgEntities(text); } catch { return null; }
  // (nested deeper than any part is read: refused before it is parsed, as xmlPart refuses one)
  if (nestedDeeperThan(got, partNestingLimit())) return null;
  if (typeof DOMParser !== 'undefined' && new DOMParser().parseFromString(got, 'image/svg+xml').getElementsByTagName('parsererror').length) return null;
  return got;
}

/** SVG text parsed with only its plain entities written in (withSvgEntities); a parser error when refused. */
export function parseSvgText(text: string): Document {
  let got: string;
  try { got = withSvgEntities(text); } catch { got = '<parsererror/>'; }
  // (nested deeper than any part is read: refused before it is parsed, which took the command line minutes)
  if (nestedDeeperThan(got, partNestingLimit())) got = '<parsererror/>';
  return new DOMParser().parseFromString(got, 'image/svg+xml');
}

/**
 * A package part (content.xml) read as XML, its DOCTYPE cut out (withoutDoctype: entities it
 * declares are never expanded, a use of one making it unreadable; an unclosed DOCTYPE throws), or
 * null when the part is missing or isn't XML.
 */
export function xmlPart(bytes: Uint8Array | undefined, name = 'A part of this file'): Document | null {
  if (!bytes) return null;
  const text = withoutDoctype(new TextDecoder().decode(bytes));
  if (nestedDeeperThan(text, partNestingLimit())) throw partTooDeep(name);
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  return doc.getElementsByTagName('parsererror').length ? null : doc;
}

/**
 * The most levels of elements inside elements an Office or OpenDocument part (a Word document, a
 * slide, a sheet, content.xml), and any XML text read through parseNoDoctype: as many as the
 * browser's own XML parser (Chromium's, in the web version and the desktop app on Windows) takes,
 * so whatever opened before still opens (an assumption for WebKit's and Firefox's parsers, which
 * were not checked). Real files nest a few dozen. Checked on the text before it is parsed
 * (nestedDeeperThan): Node's parser (jsdom, on the command line) takes time growing with the square
 * of the depth, about 40 s for a part 12,000 deep. Inside it, each reader walks its nesting without
 * calling itself or caps the levels it reads as structure (tests/hostile-office-nesting.test.ts).
 */
export const MAX_PART_NESTING = 5000;

/**
 * The command line's own limit (chemweave and its MCP server, which parse with jsdom): a part 4,900
 * deep took jsdom about 3 s to parse, and an OpenDocument file with sections in table cells nearer
 * the cap 7 to 12 s; 2,000 levels take it about half a second. `--max-nesting` sets another, up to
 * MAX_PART_NESTING.
 */
export const CLI_PART_NESTING = 2000;

let partNesting = MAX_PART_NESTING;

/** The most levels a part may nest here: MAX_PART_NESTING, unless the command line set its own (setPartNesting). */
export const partNestingLimit = (): number => partNesting;

/** Set the most levels a part may nest (1 to MAX_PART_NESTING), for every reader from now on. */
export function setPartNesting(levels: number): void {
  partNesting = Number.isFinite(levels) ? Math.max(1, Math.min(MAX_PART_NESTING, Math.round(levels))) : MAX_PART_NESTING;
}

/** A part a reader refuses with a reason of its own (nested too deep, not readable XML): the file is refused, never read in part. */
export class PartRefused extends Error {}

/** A part refused only for being nested deeper than partNestingLimit(): it may be whole all the same. */
export class PartTooDeep extends PartRefused {}

/** A part refused only because a comment, a CDATA section or a processing instruction in it is never closed. */
export class PartCutOff extends PartRefused {}

/** The error for a part nested deeper than partNestingLimit(): `name` cannot be read, it has `what` (parts, objects) nested too deep. */
export const partTooDeep = (name: string, what = 'parts') => new PartTooDeep(`${name} cannot be read: it has ${what} nested more than ${partNesting.toLocaleString('en-US')} levels deep.${partNesting < MAX_PART_NESTING ? ` (On the command line, --max-nesting sets a deeper limit, up to ${MAX_PART_NESTING.toLocaleString('en-US')}.)` : ''}`);

/**
 * Whether XML text has elements nested more than `max` levels deep, found in one pass over the text
 * without parsing it (comments, CDATA, processing instructions and quoted attribute values skipped).
 * Text that isn't well-formed may give either answer: the parser refuses it after.
 */
export function nestedDeeperThan(text: string, max: number): boolean {
  let depth = 0;
  const n = text.length;
  let i = text.indexOf('<');
  while (i >= 0) {
    const c = text.charCodeAt(i + 1);
    let end: number;
    if (c === 47) { depth--; end = text.indexOf('>', i); } // </...>
    else if (c === 33) { // <!-- -->, <![CDATA[ ]]> or a declaration
      if (text.startsWith('<!--', i)) { end = text.indexOf('-->', i + 4); if (end >= 0) end += 2; }
      else if (text.startsWith('<![CDATA[', i)) { end = text.indexOf(']]>', i + 9); if (end >= 0) end += 2; }
      // (a DOCTYPE to its true end, its internal subset included: a '>' or an end tag written in a
      // quoted value there is text, and would hide elements' nesting from this count if it ended the
      // declaration; outside review of PR #1310)
      else if (/^doctype/i.test(text.slice(i + 2, i + 9))) end = doctypeEnd(text, i);
      else end = text.indexOf('>', i);
    } else if (c === 63) { end = text.indexOf('?>', i + 2); if (end >= 0) end += 1; } // <? ?>
    else {
      // a start tag, to its '>' outside quoted values
      let j = i + 1;
      for (; j < n; j++) {
        const ch = text.charCodeAt(j);
        if (ch === 62) break;
        if (ch === 34 || ch === 39) { j = text.indexOf(ch === 34 ? '"' : "'", j + 1); if (j < 0) return false; }
      }
      if (j >= n) return false;
      if (text.charCodeAt(j - 1) !== 47 && ++depth > max) return true;
      end = j;
    }
    if (end < 0) return false;
    i = text.indexOf('<', end + 1);
  }
  return false;
}
