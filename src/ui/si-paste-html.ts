// Text pasted into an SI text box from Word or MestReNova keeps its bold, italics, underline,
// sub- and superscripts (Chem SI Assistant's SPEC §5: "pasting preserves formatting"), and
// nothing else: fonts, colors, sizes, links and the like are left behind. Text copied from
// another SI text box keeps its mentions and citations (@2b, [3]) as the links they are.

import { CITE, MENTION, STRUCT } from '../si/markup';

const esc = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

interface Look { b: boolean; i: boolean; u: boolean; pos: '' | 'sub' | 'sup' }
const attr = (t: string): string => esc(t).replace(/"/g, '&quot;');

/** Whether cleaned HTML holds anything plain text would lose (formatting, or a link). */
export const hasFormatting = (clean: string): boolean => /<(b|i|u|sub|sup)>|<span /.test(clean);

const BLOCKS = new Set(['P', 'DIV', 'LI', 'TR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6']);
const CELLS = new Set(['TD', 'TH']);
/** Elements that start on a line of their own (or a cell of their own): white space beside one is only the markup's. */
const APART = new Set([...BLOCKS, ...CELLS, 'UL', 'OL', 'TABLE', 'TBODY', 'THEAD', 'TFOOT', 'BR', 'HR', 'BLOCKQUOTE', 'PRE']);
/** Elements whose text is never pasted: styles, scripts, the page's head and title, and an SVG's description, metadata and definitions. */
const NOT_TEXT = new Set(['STYLE', 'SCRIPT', 'HEAD', 'TITLE', 'DESC', 'METADATA', 'DEFS']);

/** What pasted HTML holds, in order: words in a look, line breaks, cell breaks, and SI links. */
type Piece = { k: 'text'; s: string; look: Look } | { k: 'br' } | { k: 'tab'; cell?: true } | { k: 'ref'; ref: string; cls: string; label: string; look: Look };

/**
 * The pasted HTML as pieces, keeping only bold, italic, underline, sub- and superscript (the one
 * walk both kinds of paste share). With `cells`, a table's cells are apart by tabs and its rows
 * by line breaks, as their text/plain has them.
 */
function pieces(html: string, cells: boolean, keep: (ref: string) => boolean = () => true, left?: { out: boolean }, listOnly = false): Piece[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: Piece[] = [];
  let startedAt = -1;
  let startedIn: Element | null = null;
  const walk = (node: Node, look: Look, inList = false): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      if (listOnly && !inList) return;
      // (a non-breaking space, as in "400\u00a0MHz", is kept: only ordinary white space is folded)
      // (a bare U+FFFC, a picture or equation's place in the copied text, is left out)
      const t = (node.textContent ?? '').replace(/\uFFFC/g, '').replace(/[\r\n\t ]+/g, ' ');
      if (!t) return;
      // (the line break or indent of the HTML between two blocks is not text: it must not add a space or a second break)
      if (t === ' ' && ((node.previousSibling instanceof Element && APART.has(node.previousSibling.tagName)) || (node.nextSibling instanceof Element && APART.has(node.nextSibling.tagName)))) return;
      out.push({ k: 'text', s: t, look });
      return;
    }
    if (!(node instanceof Element)) return;
    // (upper case: an SVG's <style> and <title> keep their tag names in lower case; an SVG's <desc>, <metadata> and <defs> are not shown either)
    const tag = node.tagName.toUpperCase();
    if (NOT_TEXT.has(tag)) return;
    const listed = inList || tag === 'LI' || (tag === 'P' && /mso-list\s*:\s*l\d/i.test(node.getAttribute('style') ?? ''));
    if (listOnly && !listed) {
      for (const k of node.childNodes) walk(k, look, false);
      return;
    }
    if (tag === 'BR') { out.push({ k: 'br' }); return; }
    // (with `cells`, a tab as Word writes one: the spaces inside it are only for programs that don't know it, as in Document's paste)
    const tabs = cells ? /mso-tab-count\s*:\s*(\d+)/i.exec(node.getAttribute('style') ?? '') : null;
    if (tabs) { for (let n = Math.max(1, Math.min(Number(tabs[1]), 50)); n > 0; n--) out.push({ k: 'tab' }); return; }
    // a mention, citation or inline structure copied from an SI text box: the link itself (its label is drawn again)
    const ref = (node as HTMLElement).dataset?.ref;
    if (ref && (ref.startsWith(MENTION) || ref.startsWith(CITE) || ref.startsWith(STRUCT))) {
      // (one the box pasted into can't show, a structure kept in another scheme's folder, is left out:
      // it would show as "?" there and be dropped from the SI without a word)
      if (!keep(ref)) { if (left) left.out = true; return; }
      out.push({ k: 'ref', ref, cls: ref.startsWith(CITE) ? 'si-cite' : ref.startsWith(STRUCT) ? 'si-inline-struct' : 'si-mention', label: (node.textContent ?? '').trim() || '?', look });
      return;
    }
    const st = (node as HTMLElement).style;
    const next: Look = { ...look };
    if (tag === 'B' || tag === 'STRONG' || /^(bold|[6-9]00)$/.test(st?.fontWeight ?? '')) next.b = true;
    if (st?.fontWeight === 'normal' || st?.fontWeight === '400') next.b = false;
    if (tag === 'I' || tag === 'EM' || st?.fontStyle === 'italic') next.i = true;
    if (st?.fontStyle === 'normal') next.i = false;
    // (a link's own underline is its look, not the text's)
    const deco = `${st?.textDecoration ?? ''} ${st?.textDecorationLine ?? ''}`;
    if (tag === 'U' || (tag !== 'A' && /underline/.test(deco))) next.u = true;
    else if (/\bnone\b/.test(deco)) next.u = false;
    const va = st?.verticalAlign ?? '';
    if (tag === 'SUB' || va === 'sub') next.pos = 'sub';
    else if (tag === 'SUP' || va === 'super') next.pos = 'sup';
    else if (va === 'baseline') next.pos = '';
    // (one break between blocks, not one for each that starts: a list item holding a paragraph is one line;
    // the cells of a table row are kept apart by a tab with `cells`, else by a space)
    // (a block that starts right inside the one that just started adds none: <li><p>, or Word's <td><p>;
    // a blank paragraph or a <br> before a block still counts)
    const last = out[out.length - 1];
    const inside = startedAt === out.length && !!startedIn && startedIn !== node && startedIn.contains(node);
    const started = (): void => { startedAt = out.length; startedIn = node; };
    if (cells && CELLS.has(tag) && node.previousElementSibling) { out.push({ k: 'tab', cell: true }); started(); }
    else if (BLOCKS.has(tag) && out.length > 0 && !inside) { out.push({ k: 'br' }); started(); }
    else if (BLOCKS.has(tag) && out.length > 0) { startedIn = node; }
    else if (!cells && CELLS.has(tag) && last && last.k !== 'br' && !(last.k === 'text' && last.s.endsWith(' '))) { out.push({ k: 'text', s: ' ', look: { b: false, i: false, u: false, pos: '' } }); started(); }
    for (const k of node.childNodes) walk(k, next, listed);
  };
  walk(doc.body, { b: false, i: false, u: false, pos: '' });
  return out;
}

/** Text lines belonging to web or Word list items, with HTML entities decoded. */
export function pastedListLines(html: string): string[] {
  const lines = [''];
  for (const p of pieces(html, false, undefined, undefined, true)) {
    if (p.k === 'br') lines.push('');
    else if (p.k === 'text') lines[lines.length - 1] += p.s;
    else if (p.k === 'ref') lines[lines.length - 1] += p.label;
  }
  return lines;
}

const wrap = (s: string, look: Look): string => {
  if (look.pos) s = `<${look.pos}>${s}</${look.pos}>`;
  if (look.u) s = `<u>${s}</u>`;
  if (look.i) s = `<i>${s}</i>`;
  if (look.b) s = `<b>${s}</b>`;
  return s;
};

/**
 * The pasted HTML as plain text with only <b>, <i>, <u>, <sub>, <sup> and SI links (line breaks as <br> when `multiline`,
 * else spaces); `keep` says which links the box pasted into keeps (all of them without it), and `left.out` is set when
 * one was left out: then the copied text/plain, which still has its label, must not be pasted in its place.
 */
export function cleanPastedHtml(html: string, multiline: boolean, keep?: (ref: string) => boolean, left?: { out: boolean }): string {
  const out = pieces(html, false, keep, left).map((p) => {
    switch (p.k) {
      case 'text': return wrap(esc(p.s), p.look);
      case 'ref': return wrap(`<span class="${p.cls}" contenteditable="false" data-ref="${attr(p.ref)}">${esc(p.label)}</span>`, p.look);
      default: return multiline ? '<br>' : ' ';
    }
  });
  return out.join('').replace(/^(\s|<br>)+|(\s|<br>)+$/g, '');
}

/** One stretch of pasted text with the looks it keeps (Keep Source Formatting in the Live Preview). */
export interface PastedLook { a: number; b: number; look: Partial<Record<'bold' | 'italic' | 'underline' | 'sub' | 'sup', true>> }

/**
 * Pasted HTML as its plain text (a table's cells apart by tabs, its rows and paragraphs by line
 * breaks, with no stray spaces at their edges) and the stretches of it that are bold, italic,
 * underlined, subscript or superscript (those alike next to each other joined), for the Live
 * Preview, which takes text and formats it as Home ▸ Font does.
 */
export function pastedLooks(html: string): { text: string; looks: PastedLook[]; leftOut?: true } {
  let text = '';
  const looks: PastedLook[] = [];
  /** Spaces before a break go (and what they formatted). */
  const trimEnd = (): void => {
    while (text.endsWith(' ')) text = text.slice(0, -1);
    for (const l of looks) l.b = Math.min(l.b, text.length);
    while (looks.length && looks[looks.length - 1].b <= looks[looks.length - 1].a) looks.pop();
  };
  const add = (t: string, look: Look): void => {
    // (spaces after a break, or at the start, go)
    if (!text || text.endsWith('\n') || text.endsWith('\t')) t = t.replace(/^ +/, '');
    if (!t) return;
    const a = text.length;
    text += t;
    const l: PastedLook['look'] = {};
    if (look.b) l.bold = true;
    if (look.i) l.italic = true;
    if (look.u) l.underline = true;
    if (look.pos === 'sub') l.sub = true;
    if (look.pos === 'sup') l.sup = true;
    if (!Object.keys(l).length) return;
    const last = looks[looks.length - 1];
    if (last && last.b === a && JSON.stringify(last.look) === JSON.stringify(l)) last.b = text.length;
    else looks.push({ a, b: text.length, look: l });
  };
  // (an inline structure, @struct{…}, is a picture in a scheme's conditions: the Live Preview takes
  // text only, so it is left out rather than pasted as its "?")
  const left = { out: false };
  for (const p of pieces(html, true, (ref) => !ref.startsWith(STRUCT), left)) {
    if (p.k === 'text') add(p.s, p.look);
    else if (p.k === 'ref') add(p.label, p.look);
    // (a tab between cells at the very start is a first cell left empty: kept, or the cells after it move left; a tab Word wrote at the start of a paragraph is not)
    else { trimEnd(); if (p.k === 'tab') { if (text || p.cell) text += '\t'; } else if (text) text += '\n'; }
  }
  trimEnd();
  // (no line breaks at the end)
  while (text.endsWith('\n')) { text = text.slice(0, -1); trimEnd(); }
  // (`leftOut`: an inline structure was left out, so the copied text/plain, which has its label, is not to be pasted instead)
  return { text, looks, ...(left.out ? { leftOut: true as const } : {}) };
}
