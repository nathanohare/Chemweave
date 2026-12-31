// Phonetic guides: the small text over characters that says how they are read (furigana and ruby in Japanese, pinyin in
// Chinese), as Word's Phonetic Guide makes them. Documents here have none, so a file's text is read without its guides:
// the characters under them are text like any other.

import { mathText } from '../document/math';
import { fromSymbolFont, isSymbolFont } from '../richtext';
import { eqFieldTex, eqLook, eqPos, ownLooks, type EqLook } from './eq-field';
import { symbolSign } from './doc-build';
import { pushAll } from './min-max';

/** Said when phonetic guides are left out of a file opened. */
export const GUIDES_NOTE = 'Phonetic guides (the small text over characters) were left out. The text under them was kept.';
/** Said when characters laid over one another are put one after another. */
export const LAID_OVER_NOTE = 'Characters laid over one another (Word\'s EQ fields) were put side by side.';
/** Said when an equation field with no result of its own is left out. */
export const EQUATION_NOTE = 'Equations made with Word\'s EQ fields were left out.';
/** Said when a circle or another sign drawn round a character is left out. */
export const ENCLOSED_NOTE = 'Signs drawn round or over characters (Word\'s Enclose Characters) were left out. The characters were kept.';

/** The most elements of runs' looks (w:rPr) copied to the text taken out of the runs, in one part: a small damaged file could ask for millions. (What the look hides is copied past it: see splitRun.) */
const MAX_COPIED = 200_000;

/** The elements of a name in a part (* for all), in order: walked to, as reading them from the list getElementsByTagNameNS gives takes longer the more there are in some DOMs. */
function elementsNamed(doc: Document, name: string): Element[] {
  const out: Element[] = [];
  if (!doc.getElementsByTagNameNS('*', name).length) return out;
  const walk = doc.createTreeWalker(doc, 1);
  // bounded: each pass goes on to the next element of the part
  for (let n = walk.nextNode(); n; n = walk.nextNode()) if (name === '*' || named(n, name)) out.push(n as Element);
  return out;
}

/**
 * A Word part with each phonetic guide (w:ruby, ECMA-376 Part 1, 17.3.3.25: the guide in w:rt, the text under it in w:rubyBase) taken
 * out of its run: the text's own runs stand in its place, between what the run had before and after it. So whatever reads the
 * part's runs, a field's result or a header's text among them, reads that text and not the guide. Whether it had any.
 * `most`: how many elements of looks may be copied in it (MAX_COPIED; given here for the tests).
 */
export function withoutGuides(doc: Document, most = MAX_COPIED): boolean {
  // what holds a run with a guide (or the guide itself, outside a run)
  const holders = new Set<Element>();
  for (const el of elementsNamed(doc, 'ruby')) {
    const up = el.parentElement, holder = up?.localName === 'r' ? up.parentElement : up;
    if (holder) holders.add(holder);
  }
  const room = { left: most };
  // (from the last, so that a guide in the text of another is out of it before the other is; and each holder is filled again in one
  // pass, as putting things in among thousands of others takes longer the more there are)
  for (const holder of Array.from(holders).reverse()) {
    const now: Node[] = [];
    for (const n of emptied(holder)) {
      if (named(n, 'ruby') && holder.localName !== 'r') pushAll(now, underGuide(n as Element));
      else if (named(n, 'r') && held(n as Element).some((c) => named(c, 'ruby'))) pushAll(now, splitRun(n as Element, room));
      else now.push(n);
    }
    for (const n of now) holder.appendChild(n);
  }
  return holders.size > 0;
}

const named = (n: Node, name: string): boolean => n.nodeType === 1 && (n as Element).localName === name;

/** What an element has in it, in order (not by its childNodes or children: those lists follow each change, which takes longer the more there are). */
function held(el: Element): Node[] {
  const out: Node[] = [];
  for (let n = el.firstChild; n; n = n.nextSibling) out.push(n);
  return out;
}

/** What an element held, taken out of it. */
function emptied(el: Element): Node[] {
  const out = held(el);
  for (const n of out) el.removeChild(n);
  return out;
}

/** What the text under a guide is made of. */
function underGuide(ruby: Element): Node[] {
  return held(ruby).filter((c) => named(c, 'rubyBase')).flatMap((c) => emptied(c as Element));
}

/** A run with guides as the runs it stands for: what it has between them in runs like it, and the text under each. `room`: how many more elements of looks may be copied. */
function splitRun(run: Element, room: { left: number }): Node[] {
  const inside = emptied(run);
  // (w:rPr comes first in a run)
  const first = inside.find((n) => n.nodeType === 1), look = first && named(first, 'rPr') ? first as Element : null;
  const size = look ? look.getElementsByTagName('*').length + 1 : 0;
  // what the look says is not shown at all (w:vanish, w:webHidden): kept even where there is no
  // room for the rest of it, or text Word hides would come out of the guide's run as ordinary text
  // (one of each, by itself: a damaged file could hold thousands of them, and they are toggles)
  const hiding = ['vanish', 'webHidden'].flatMap((name) => { const c = look && held(look).find((x) => named(x, name)); return c ? [c as Element] : []; });
  const copy = (): Node | null => {
    if (!look) return null;
    if (room.left < size) {
      if (!hiding.length) return null;
      const small = look.cloneNode(false) as Element;
      for (const c of hiding) small.appendChild(c.cloneNode(false));
      room.left -= hiding.length + 1;
      return small;
    }
    room.left -= size;
    return look.cloneNode(true);
  };
  const out: Node[] = [];
  let own: Element | null = null;
  for (const n of inside) {
    if (n === look) continue;
    if (named(n, 'ruby')) {
      own = null;
      for (const c of underGuide(n as Element)) {
        // (text with no look of its own has its run's, in a tracked change or a link too)
        const runs = !look || c.nodeType !== 1 ? [] : named(c, 'r') ? [c as Element] : Array.from((c as Element).getElementsByTagNameNS('*', 'r'));
        for (const r of runs) {
          const its = r.firstElementChild?.localName !== 'rPr' ? copy() : null;
          if (its) r.insertBefore(its, r.firstChild);
        }
        out.push(c);
      }
      continue;
    }
    if (!own) {
      own = run.cloneNode(false) as Element;
      const its = copy();
      if (its) own.appendChild(its);
      out.push(own);
    }
    own.appendChild(n);
  }
  return out;
}

/** What an EQ field that lays characters over one another shows: the text under a guide, what a sign is drawn round, or all of it. */
export interface Overlaid {
  text: string;
  /** Said when it is read; '' where nothing of the field is lost. */
  note: string;
  /** The text in its parts, where it is an index under a charge: each lowered or raised. */
  parts?: { text: string; at: 'do' | 'up' }[];
  /** The equation it shows, as LaTeX, where it is more than text. */
  tex?: string;
}

/** The signs Word's Enclose Characters draws round a character: circles, squares, triangles and diamonds. */
const ENCLOSING = /^[○〇◯□△▲◇]$/u;

/**
 * The text of an EQ field that lays characters over one another and does nothing more (Word's field codes, EQ \o), which has no result
 * of its own: of Word's Phonetic Guide in older files, EQ \* jc2 \* hps10 \o\ad(\s\up 9(guide),text), known by \* jc or \ad, the text; of its Enclose
 * Characters, EQ \o\ac(○,1), what the sign is drawn round; of any other all the characters, the lowered ones (\s\do) and
 * then the raised ones last, as an index and a charge are written. null for any other field, or where a part is more than text raised or lowered.
 */
export function overlaidText(inst: string): Overlaid | null {
  const eq = /^\s*EQ\s*/i.exec(inst);
  if (!eq) return null;
  let i = pastSwitches(inst, eq[0].length);
  const before = inst.slice(0, i);
  const start = /^\\o\s*(?:\\a[clrd]\s*)*\(/i.exec(inst.slice(i, i + 200));
  if (!start) return null;
  const guided = /\\\*\s*(?:jc|hps)\d/i.test(before) || /\\ad/i.test(start[0]);
  i += start[0].length;
  // its parts, between commas (or semicolons, where the comma is the decimal sign: the first one says which) outside any other
  // brackets; a backslash before a bracket, comma or backslash makes it an ordinary character
  const parts = [''];
  let depth = 0, closed = false, between = '', comma = false;
  for (; i < inst.length && !closed; i++) {
    const ch = inst[i];
    if (ch === '\\' && /[\\(),;]/.test(inst[i + 1] ?? '')) { parts[parts.length - 1] += ch + inst[++i]; comma ||= /[,;]/.test(inst[i]); continue; }
    if (ch === ')' && depth === 0) { closed = true; continue; }
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (depth === 0 && (between ? ch === between : ch === ',' || ch === ';')) { between = ch; parts.push(''); } else parts[parts.length - 1] += ch;
  }
  // (one part alone is laid over nothing; but with a comma as text it is what shows)
  if (!closed || (parts.length < 2 && !comma) || pastSwitches(inst, i) < inst.length) return null;
  const read = parts.map(overlaidPart);
  if (read.some((x) => !x)) {
    // (a guide that is more than text costs nothing: it is left out)
    const last = read[read.length - 1];
    return guided && read.length === 2 && last && /^\s*\\s\s*\\up/i.test(parts[0]) ? { text: last.text, note: GUIDES_NOTE } : null;
  }
  const all = read as { text: string; at: string }[], last = all[all.length - 1];
  if (all.length === 2 && ENCLOSING.test(all[0].text.trim())) return { text: last.text, note: ENCLOSED_NOTE };
  if (guided && all.length === 2 && all[0].at === 'up') return { text: last.text, note: GUIDES_NOTE };
  const inOrder = ['', 'do', 'up'].flatMap((at) => all.filter((x) => x.at === at)), text = inOrder.map((x) => x.text).join('');
  // (a raised and a lowered part and nothing else: a subscript and a superscript)
  const scripts = all.every((x) => x.at) && inOrder[0].at !== inOrder[inOrder.length - 1].at;
  return { text, note: scripts ? '' : LAID_OVER_NOTE, ...(scripts ? { parts: inOrder.map((x) => ({ text: x.text, at: x.at as 'do' | 'up' })) } : {}) };
}

/** Is this an EQ field? */
export const isEq = (inst: string): boolean => /^\s*EQ\s/i.test(inst);
/** The same of a field `f` whose instruction is still read, kept on it once it is one: asked for each field in that instruction, thousands in a crafted
 *  file, the whole instruction so far would be gone through each time (text put together from pieces is copied into one before it can be searched). */
export const isEqCode = (f: { eqCode?: boolean }, inst: string): boolean => (f.eqCode ||= isEq(inst));
/** LaTeX of nothing but raised and lowered text. */
const ONLY_SCRIPTS = /^\{\}(?:[\^_]\{\\text\{[^\\{}]*\}\}){1,2}$/;

/** What a field with this instruction (`looks`: how its text looks) and no result shows instead: text (overlaidText), or for any other EQ field its equation, or nothing but a note that it was left out where it can't be read; null for other fields. */
export function equationText(inst: string, looks: readonly EqLook[] = []): Overlaid | null {
  const over = overlaidText(inst);
  if (over || !isEq(inst)) return over;
  const tex = eqFieldTex(inst, looks);
  // (one that only raises and lowers text, EQ \s\do2(2) in H2O: subscripts and superscripts)
  if (ONLY_SCRIPTS.test(tex)) {
    const parts = Array.from(tex.matchAll(/([\^_])\{\\text\{([^\\{}]*)\}\}/g), (m) => ({ text: m[2], at: m[1] === '^' ? 'up' as const : 'do' as const })).sort((a, b) => Number(a.at === 'up') - Number(b.at === 'up'));
    return { text: parts.map((p) => p.text).join(''), note: '', parts };
  }
  return { text: '', note: tex ? '' : EQUATION_NOTE, ...(tex ? { tex } : {}) };
}

/** The raised and the lowered characters Unicode has of its own, and the ordinary ones they are. */
const RAISED = ['0123456789+-−=()n', '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻⁼⁽⁾ⁿ'], LOWERED = ['0123456789+-−=()', '₀₁₂₃₄₅₆₇₈₉₊₋₋₌₍₎'];
/** Raised or lowered text as plain text: in Unicode's own characters (10³, SO₄²⁻), or where one has none as an equation in one line has it (x^(n+1)). */
function scriptText(p: { text: string; at: 'do' | 'up' }): string {
  const [from, to] = p.at === 'up' ? RAISED : LOWERED, chars = [...p.text];
  return chars.every((c) => from.includes(c)) ? chars.map((c) => to[from.indexOf(c)]).join('') : mathText(`{}${p.at === 'up' ? '^' : '_'}{\\text{${p.text}}}`);
}

/** What an EQ field shows where it can be plain text only: overlaidText's, its raised and lowered text, or its equation in one line. */
export const plainOfEq = (got: Overlaid): string => (got.tex !== undefined ? mathText(got.tex) : got.parts ? got.parts.map(scriptText).join('') : got.text);

/** The text an EQ field shows where it can be shown as text only (plainOfEq). */
export function shownOfEq(inst: string, looks: readonly EqLook[] = []): Overlaid | null {
  const got = equationText(inst, looks);
  return got?.tex !== undefined ? { text: plainOfEq(got), note: '' } : got?.text ? { ...got, text: plainOfEq(got) } : null;
}

/** An instruction read so far, with the looks of its text. */
export interface EqCode { inst: string; looks: EqLook[]; eqCode?: boolean }

/**
 * A field in an EQ field's instruction, onto that one's: another EQ field is a part of the equation (its own switches), one that lays characters over
 * one another or gives a sign (`sign`: a SYMBOL field's) is text, whose brackets, commas and backslashes are ordinary characters. Any other field without
 * a result (no `got`) or that can't be read makes the whole equation one that can't, rather than one with a part missing.
 */
export function eqWithin(outer: EqCode, inner: EqCode, got: Overlaid | null, sign?: string): void {
  const start = outer.inst.length;
  const was = outer.looks[outer.looks.length - 1];
  if (sign !== undefined || (got && got.tex === undefined && got.note !== EQUATION_NOTE && !got.parts)) {
    eqLook(outer.looks, start, was?.pos);
    outer.inst += (sign ?? got!.text).replace(/[\\(),;]/g, '\\$&');
  } else if (!got || got.note === EQUATION_NOTE) outer.inst += '\\q()';
  else {
    const from = /^\s*EQ\s+/i.exec(inner.inst)?.[0].length ?? 0;
    eqLook(outer.looks, start, undefined);
    // (in order: each one's place in the outer instruction)
    for (const l of ownLooks(inner.looks)) eqLook(outer.looks, start + Math.max(0, l.at - from), l.pos, l.symbol);
    outer.inst += inner.inst.slice(from).trimEnd();
  }
  // (what comes next says its own look)
}

/** Where a field's instruction goes on after white space and the switches any field can have (\* MERGEFORMAT, \* "Font:MS Mincho"). */
function pastSwitches(inst: string, from: number): number {
  const one = /\s*\\\*\s*(?:"(?:[^"\\]|\\[\s\S])*"|[^\s\\"]+)/y, space = /\s*/y;
  let i = from;
  // bounded: each pass goes on past one switch, and it ends at the first thing that is not one
  for (;;) { one.lastIndex = i; const m = one.exec(inst); if (!m) break; i += m[0].length; }
  space.lastIndex = i;
  return i + (space.exec(inst)?.[0].length ?? 0);
}

/** A character with a backslash before it that makes it an ordinary one: not a letter or sign of ASCII but the five that part or end what a switch holds. */
// eslint-disable-next-line no-control-regex
const ESCAPED = /\\([\\(),;]|[^\u0000-\u007f])/gu;

/** A part of what EQ \o lays down: its text, and whether \s raises ('up') or lowers ('do') it; null for more than that. */
function overlaidPart(part: string): { text: string; at: string } | null {
  const moved = /^\s*\\s\s*\\(up|do)(?:\s*-?[\d.]+)?\s*\(/i.exec(part);
  const end = part.trimEnd();
  const text = moved && end.endsWith(')') ? end.slice(moved[0].length, -1) : part;
  // (any other switch, or brackets that are not in pairs with the one taken off; a backslash before one of these signs, or before a character of no switch, makes it that character)
  const bare = text.replace(ESCAPED, '');
  if (bare.includes('\\') || (moved && /[()]/.test(bare))) return null;
  // (nor does a character that ends a paragraph, a cell or a page in the file it is from)
  // eslint-disable-next-line no-control-regex
  return { text: text.replace(ESCAPED, '$1').replace(/[\u0000-\u001f\u007f]/g, ''), at: moved ? moved[1].toLowerCase() : '' };
}

/** What a field's result can show without text. */
const SHOWS = ['sym', 'drawing', 'pict', 'object', 'noBreakHyphen', 'softHyphen'];

/** Whether an element is in text deleted, or moved from there, with Track Changes (in its paragraph). */
function takenOut(el: Element): boolean {
  // bounded: each pass goes up one element
  for (let up = el.parentElement; up && up.localName !== 'p'; up = up.parentElement) if (up.localName === 'del' || up.localName === 'moveFrom') return true;
  return false;
}

/** Text in place of an element of a run, `at`: raised and lowered parts as runs of their own after its run, or plain. */
function putText(at: Element, got: Overlaid): void {
  const doc = at.ownerDocument, ns = at.namespaceURI, run = at.parentElement;
  const text = (s: string): Element => { const t = doc.createElementNS(ns, 'w:t'); t.textContent = s; return t; };
  if (!got.parts || run?.localName !== 'r') { at.replaceWith(text(got.text)); return; }
  const look = Array.from(run.children).find((c) => c.localName === 'rPr');
  let after: Element = run;
  for (const p of got.parts) {
    const r = doc.createElementNS(ns, 'w:r'), its = (look?.cloneNode(true) ?? doc.createElementNS(ns, 'w:rPr')) as Element, v = doc.createElementNS(ns, 'w:vertAlign');
    for (const c of Array.from(its.children)) if (c.localName === 'vertAlign' || c.localName === 'position') c.remove();
    v.setAttributeNS(ns, 'w:val', p.at === 'up' ? 'superscript' : 'subscript');
    its.appendChild(v);
    r.append(its, text(p.text));
    after.after(r);
    after = r;
  }
  at.remove();
}

/**
 * A Word part whose EQ fields with no result of their own have as text what they show (shownOfEq): for the readers
 * that read a part's text and no fields.
 */
export function withOverlaidText(doc: Document): void {
  for (const el of elementsNamed(doc, 'fldSimple')) {
    const got = shownOfEq(el.getAttributeNS(el.namespaceURI, 'instr') ?? '');
    // (a result of nothing but spaces is none, as docx-read has it; one with a field in it is that field's)
    if (!got || ['fldSimple', 'tab', 'br', ...SHOWS].some((n) => el.getElementsByTagNameNS('*', n).length) || (el.textContent ?? '').trim()) continue;
    for (const blank of Array.from(el.getElementsByTagNameNS('*', 't'))) blank.textContent = '';
    const r = doc.createElementNS(el.namespaceURI, 'w:r'), t = doc.createElementNS(el.namespaceURI, 'w:t');
    r.appendChild(t);
    el.appendChild(r);
    putText(t, got);
  }
  if (!elementsNamed(doc, 'instrText').length) return;
  const attr = (el: Element | undefined, name: string): string => el?.getAttributeNS(el.namespaceURI, name) ?? '';
  /** The look of the run an element is in: raised or lowered, and its font. */
  const lookOf = (el: Element): { pos: EqLook['pos']; font: string } => {
    const props = Array.from(Array.from(el.parentElement?.children ?? []).find((c) => c.localName === 'rPr')?.children ?? []);
    const of = (name: string, at: string): string => attr(props.find((c) => c.localName === name), at), v = of('vertAlign', 'val');
    return { pos: eqPos(v === 'superscript', v === 'subscript', v ? 0 : Number(of('position', 'val')) / 2 || 0), font: of('rFonts', 'ascii') };
  };
  // (`first`: the instruction's first element, whose place the text takes)
  const open: { code: EqCode; first: Element | null; font: string; blank: Element[]; inCode: boolean; shown: boolean }[] = [];
  for (const el of elementsNamed(doc, '*')) {
    const top = open[open.length - 1];
    if (el.localName === 'instrText') {
      if (!top?.inCode || takenOut(el)) continue;
      const { pos, font } = lookOf(el);
      if (!top.first) { top.first = el; top.font = font; }
      eqLook(top.code.looks, top.code.inst.length, pos, isSymbolFont(font));
      top.code.inst += el.textContent ?? '';
      continue;
    }
    if (el.localName === 'sym' && top?.inCode && isEqCode(top.code, top.code.inst)) {
      // (a sign put in an equation's instruction is a letter of it; one of a font such as Wingdings has none, and the equation can't be read)
      if (!takenOut(el)) {
        const n = parseInt(attr(el, 'char'), 16), font = attr(el, 'font'), symbol = !font || isSymbolFont(font);
        const ch = Number.isFinite(n) && (symbol || n < 0xe000) ? String.fromCharCode(n >= 0xf000 ? n - 0xf000 : n) : '';
        eqLook(top.code.looks, top.code.inst.length, lookOf(el).pos);
        top.code.inst += ch ? (isSymbolFont(font) ? fromSymbolFont(ch) : ch).replace(/[\\(),;]/g, '\\$&') : '\\q()';
      }
      el.remove();
      continue;
    }
    if (el.localName === 't' && !(el.textContent ?? '').trim()) { if (top && !top.inCode) top.blank.push(el); continue; }
    if (el.localName === 't' || SHOWS.includes(el.localName)) { if (top) top.shown = true; continue; }
    if (el.localName !== 'fldChar') continue;
    const type = el.getAttributeNS(el.namespaceURI, 'fldCharType') ?? el.getAttribute('w:fldCharType');
    if (type === 'begin') open.push({ code: { inst: '', looks: [] }, first: null, font: '', blank: [], inCode: true, shown: false });
    else if (type === 'separate') { if (top) top.inCode = false; } else if (type === 'end' && top) {
      open.pop();
      const outer = open[open.length - 1], code = top.code;
      // (in another equation it is a part of that one: its switches, or the sign it gives, in its place in that one's instruction)
      if (outer?.inCode && isEqCode(outer.code, outer.code.inst)) {
        if (takenOut(el) || !top.first) continue;
        const sign = top.shown ? null : symbolSign(code.inst, top.font);
        eqWithin(outer.code, code, top.shown ? null : equationText(code.inst, code.looks), sign && !sign.sign ? (isSymbolFont(sign.font ?? top.font) ? fromSymbolFont(sign.ch) : sign.ch) : undefined);
        continue;
      }
      const got = !outer?.inCode && !top.shown && top.first ? shownOfEq(code.inst, code.looks) : null;
      if (got && top.first) {
        putText(top.first, got);
        for (const blank of top.blank) blank.textContent = '';
      }
    }
  }
}
