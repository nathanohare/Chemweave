// Paragraphs of a styled text. The text itself is a list of runs (see richtext.ts), with a line
// break between paragraphs; each paragraph's own formatting (list, level, alignment, spacing) is
// kept in a list beside it, one entry per paragraph. These functions keep the two in step as
// the text is edited, and work out the bullets and numbers of lists.

import type { ParaStyle, TextRun } from '../model';

const KEYS = ['list', 'level', 'cont', 'soft', 'align', 'rtl', 'spaceBefore', 'spaceAfter', 'indent', 'style', 'pageBreak', 'colBreak', 'firstLine', 'line', 'keepNext', 'keepLines', 'clear', 'frame', 'noWidow', 'indentRight', 'linePt', 'lineRule', 'section', 'noLineNumbers', 'noHyphen', 'marks', 'tabs', 'scheme', 'bullet', 'numType', 'startAt', 'restart', 'numLook', 'border', 'shade', 'xe', 'ta', 'cc', 'ppx', 'wpx', 'leftOut'] as const;

/** A paragraph style with nothing unset or zero, so two styles compare simply. */
export function cleanPara(p: ParaStyle | undefined): ParaStyle {
  const o: Record<string, unknown> = {};
  if (!p) return o;
  for (const k of KEYS) {
    const v = p[k];
    // (a list can start at 0: its startAt is kept)
    if (v === undefined || v === null || v === false || (v === 0 && k !== 'startAt') || v === '') continue;
    if (Array.isArray(v) && !v.length) continue;
    o[k] = v;
  }
  // a level or a continuation means nothing outside a list
  if (!o.list) { delete o.level; delete o.cont; delete o.scheme; delete o.bullet; delete o.numType; delete o.startAt; delete o.restart; delete o.numLook; }
  else if (o.list === 'bullet') { delete o.scheme; delete o.numType; delete o.startAt; delete o.restart; delete o.numLook; }
  else delete o.bullet;
  return o as ParaStyle;
}

/**
 * The paragraphs as they are laid out: one that carries on the paragraph above after a line break
 * (soft) has no space between it and that one, and no first-line indent, as Word sets the lines of
 * one paragraph. `alone`: the paragraphs that are a table, contents or list of their own (ownParagraph), which no line goes on from.
 */
export function laidParas(paras: ParaStyle[], alone: (p: number) => boolean = () => false): ParaStyle[] {
  if (!paras.some((p) => p.soft)) return paras;
  return paras.map((p, i) => {
    const on = !!p.soft && i > 0 && !alone(i) && !alone(i - 1), goesOn = !!paras[i + 1]?.soft && !alone(i) && !alone(i + 1);
    if (!on && !goesOn) return p;
    const q: ParaStyle = { ...p };
    if (on) { q.spaceBefore = 0; q.firstLine = 0; }
    if (goesOn) q.spaceAfter = 0;
    return q;
  });
}

/** Whether two paragraphs have the same settings. For whether a line goes in the paragraph above, use `continuesLine`, which compares what counts for that. */
export function samePara(a: ParaStyle | undefined, b: ParaStyle | undefined): boolean {
  return JSON.stringify(cleanPara(a)) === JSON.stringify(cleanPara(b));
}

/** What decides whether a paragraph carries on the one above it (see `continuesLine`). */
export interface LineJoinOptions {
  /** A page or column break before the line doesn't keep it out of the paragraph (Word writes one inside a paragraph as w:br; RTF and OpenDocument can't). */
  acrossBreaks?: boolean;
  /** What of the kept Word properties (`wpx`) counts when comparing two paragraphs (default: none of it). */
  wpx?: (wpx: string | undefined) => string | undefined;
}

/**
 * What a paragraph looks like apart from what is only its own line's (its line, page or section break above, bookmarks,
 * index entries, Word's kept properties), and, with `numberless`, its item's number's (Start At, Restart Numbering).
 */
const lineless = (p: ParaStyle, wpx: LineJoinOptions['wpx'], numberless: boolean): ParaStyle => ({ ...p, soft: undefined, cont: undefined, marks: undefined, xe: undefined, ta: undefined, pageBreak: undefined, colBreak: undefined, section: undefined, leftOut: undefined, ...(numberless ? { startAt: undefined, restart: undefined } : {}), wpx: wpx ? wpx(p.wpx) : undefined });

/**
 * Whether paragraph `ps` carries on the one before it (`prev`) after a line break (Shift+Enter,
 * `soft`) and looks the same, so it is a line of that paragraph. The one definition of "the same
 * paragraph" for every file format: the Word writer and `lineGroups` (RTF, OpenDocument) both use it.
 * A paragraph starting a section never carries on, but its own lines do. A line that goes on in its item (`cont`), or has no
 * list, has no number of its own: the Start At or restart on it or on the paragraph before are its item's, not
 * its lines'. A list line that is not a continuation is an item of its own, with its own number or bullet,
 * and is a paragraph of its own.
 */
export function continuesLine(prev: ParaStyle | undefined, ps: ParaStyle, o: LineJoinOptions = {}): boolean {
  if (!ps.soft || !prev || ps.section || (!o.acrossBreaks && (ps.pageBreak || ps.colBreak))) return false;
  // (a list line that is not a continuation is an item of its own, numbered or bulleted by the counter: it never joins the line above)
  if (ps.list && !ps.cont) return false;
  const numberless = !!ps.cont || !ps.list;
  return samePara(lineless(prev, o.wpx, numberless), lineless(ps, o.wpx, numberless));
}

/**
 * The paragraphs as one paragraph each with its lines, for a file whose paragraphs hold line breaks
 * (RTF's \line, OpenDocument's text:line-break): a paragraph carrying on the one above after a line
 * break (Shift+Enter, `soft`) that looks the same goes in that one's group (`continuesLine`, as the
 * Word writer joins them into one Word paragraph). One after a page or column break, one starting a
 * section, and any `alone` says can't join (a table's paragraph) start their own. Each group is its
 * paragraphs' indexes.
 */
export function lineGroups(paras: ParaStyle[], alone: (p: number) => boolean = () => false): number[][] {
  const out: number[][] = [];
  for (let p = 0; p < paras.length; p++) {
    if (p > 0 && !alone(p) && !alone(p - 1) && continuesLine(paras[p - 1], paras[p])) out[out.length - 1].push(p);
    else out.push([p]);
  }
  return out;
}

/** The lines from `first` to `last`, with the rest of the paragraphs they are in: a line after a line break (Shift+Enter) goes with the one above it, but for any `alone` says can't join (a table's paragraph). */
export function wholeParas(paras: ParaStyle[], first: number, last: number, alone: (p: number) => boolean = () => false): [number, number] {
  const joins = (p: number): boolean => !!paras[p] && !alone(p) && !alone(p - 1) && continuesLine(paras[p - 1], paras[p]);
  while (first > 0 && joins(first)) first--;
  while (last + 1 < paras.length && joins(last + 1)) last++;
  return [first, last];
}

/** The paragraphs in another order (`order` gives each one's old place), none of them carrying on a paragraph (`soft`) that it didn't carry on before. */
export function reorderedParas(paras: ParaStyle[], order: number[]): ParaStyle[] {
  return order.map((p, i) => {
    const ps = paras[p] ?? {};
    if (!ps.soft || !i || (order[i - 1] === p - 1 && (p === i || !ps.section)) || !continuesLine(paras[order[i - 1]], { ...ps, section: undefined })) return ps;
    const { soft: _s, ...rest } = ps;
    return rest;
  });
}

/** Number of paragraphs in a text (one more than its line breaks). */
export function paraCount(text: string): number {
  let n = 1;
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) n++;
  return n;
}

/** A setting's value where all these paragraphs have the same, null where they differ. */
export function paraShared(paras: readonly (ParaStyle | undefined)[], key: 'spaceBefore' | 'spaceAfter'): number | null {
  const v = paras[0]?.[key] ?? 0;
  return paras.every((p) => (p?.[key] ?? 0) === v) ? v : null;
}

/** One style per paragraph: missing ones filled in as plain, extra ones dropped. */
export function fitParas(paras: ParaStyle[] | undefined, n: number): ParaStyle[] {
  const out: ParaStyle[] = [];
  for (let i = 0; i < n; i++) out.push(cleanPara(paras?.[i]));
  return out;
}

/** The paragraph styles to store: none at all when every paragraph is plain. */
export function storedParas(paras: ParaStyle[]): ParaStyle[] | undefined {
  const clean = paras.map(cleanPara);
  return clean.some((p) => Object.keys(p).length) ? clean : undefined;
}

/** Which paragraph a place in the text is in. */
export function paraAt(text: string, offset: number): number {
  let n = 0;
  for (let i = text.indexOf('\n'); i >= 0 && i < offset; i = text.indexOf('\n', i + 1)) n++;
  return n;
}

/** Where a paragraph starts and ends in the text (the end is before its line break). */
export function paraRange(text: string, index: number): { start: number; end: number } {
  let start = 0;
  for (let k = 0; k < index; k++) {
    const nl = text.indexOf('\n', start);
    if (nl < 0) return { start: text.length, end: text.length };
    start = nl + 1;
  }
  const nl = text.indexOf('\n', start);
  return { start, end: nl < 0 ? text.length : nl };
}

/** The paragraphs that the text between two places touches (first and last index). */
export function parasBetween(text: string, start: number, end: number): [number, number] {
  return [paraAt(text, start), paraAt(text, end)];
}

/** The style of a new paragraph made after one of this style, as Enter makes it. */
export function carriedPara(base: ParaStyle): ParaStyle {
  const p = { ...base };
  delete p.cont;
  // a list restart or start number belongs to the item that starts it, not the next item made by Enter
  delete p.restart;
  delete p.startAt;
  // a page break stays with the first part of a paragraph split in two
  delete p.pageBreak;
  delete p.colBreak;
  delete p.section;
  // (nor are the pages left out before or after it left out again)
  delete p.leftOut;
  // (and starting below the figures beside it)
  delete p.clear;
  // and so do bookmarks, index entries and marked citations
  delete p.marks;
  delete p.xe;
  delete p.ta;
  return p;
}

/**
 * The style of the paragraph left when the ones before it, from the start of `first`, are deleted
 * whole: its own. Only where the text is stays from the first (a section, page or column break
 * before it, starting below the figures beside it, the number its list starts at), and it carries
 * on the paragraph or list item above only if the first did too.
 */
export function paraAfterDeleted(first: ParaStyle, left: ParaStyle): ParaStyle {
  const p: ParaStyle = { ...left, section: left.section ?? first.section, pageBreak: left.pageBreak || first.pageBreak, colBreak: left.colBreak || first.colBreak, clear: left.clear || first.clear, soft: left.soft && first.soft, cont: left.cont && first.cont };
  if (first.list === 'number' && left.list === 'number' && (first.level ?? 0) === (left.level ?? 0)) {
    p.startAt = left.startAt ?? first.startAt;
    p.restart = left.restart || first.restart;
  }
  return cleanPara(p);
}

/** A paragraph's style with the bookmarks, index entries and marked citations of others that are now part of it. */
export function withMarksOf(p: ParaStyle, ...others: (ParaStyle | null | undefined)[]): ParaStyle {
  const from = others.filter((o): o is ParaStyle => !!(o?.marks || o?.xe || o?.ta));
  if (!from.length) return p;
  return cleanPara({ ...p, marks: [...new Set([...(p.marks ?? []), ...from.flatMap((o) => o.marks ?? [])])], xe: onceEach(p.xe, from.flatMap((o) => o.xe ?? [])), ta: onceEach(p.ta, from.flatMap((o) => o.ta ?? [])) });
}

/** The index entries and marked citations of text copied and pasted with Track Changes on: they go when it is rejected. */
export const copiedEntries = new WeakSet<object>();

/** What an index entry or marked citation says, to tell two that say the same, in whatever order each was written. */
export const saysOf = (x: object): string => JSON.stringify(Object.entries(x).filter(([, v]) => v !== undefined && v !== false).sort(([a], [b]) => (a < b ? -1 : 1)));

/** Index entries or marked citations with others put after them, less those that say the same as one there (of one the document had and one copied with Track Changes on, the document's stays, for when the copy is rejected). */
export function onceEach<T extends object>(own: readonly T[] | undefined, more: readonly T[] | undefined): T[] {
  const out = [...(own ?? [])], said = new Map<string, number>();
  out.forEach((x, i) => { const k = saysOf(x); if (!said.has(k)) said.set(k, i); });
  for (const x of more ?? []) {
    const k = saysOf(x), at = said.get(k);
    if (at === undefined) said.set(k, out.push(x) - 1);
    else if (copiedEntries.has(out[at]) && !copiedEntries.has(x)) out[at] = x;
  }
  return out;
}

/** A paragraph's style without the index entries and citations that pasted paragraphs bring back in place of text of its own. */
function withoutSame(p: ParaStyle, pasted: ParaStyle[]): ParaStyle {
  if (!p.xe && !p.ta) return p;
  const said = new Set(pasted.flatMap((x) => [...(x?.xe ?? []), ...(x?.ta ?? [])]).map(saysOf));
  return said.size ? cleanPara({ ...p, xe: p.xe?.filter((x) => !said.has(saysOf(x))), ta: p.ta?.filter((x) => !said.has(saysOf(x))) }) : p;
}

/** A pasted paragraph's marks on the one it is pasted into (`own`), which keeps its own: an index entry or citation both have is there once. */
function withPastedMarks(p: ParaStyle, own: ParaStyle, pasted: ParaStyle): ParaStyle {
  if (!own.marks && !own.xe && !own.ta) return withMarksOf(p, pasted);
  const { marks: _m, xe: _x, ta: _t, ...bare } = p;
  return cleanPara({ ...bare, marks: [...new Set([...(pasted.marks ?? []), ...(own.marks ?? [])])], xe: onceEach(own.xe, pasted.xe), ta: onceEach(own.ta, pasted.ta) });
}

/** The bookmarks (by name, in any case), index entries and marked citations of some paragraphs, for withoutMarks. */
export interface HeldMarks { names: Set<string>; entries: Set<object> }
export function marksOf(paras: Iterable<ParaStyle | null | undefined>, { names, entries }: HeldMarks = { names: new Set(), entries: new Set() }): HeldMarks {
  for (const p of paras) {
    for (const m of p?.marks ?? []) names.add(m.toLowerCase());
    for (const x of p?.xe ?? []) entries.add(x);
    for (const x of p?.ta ?? []) entries.add(x);
  }
  return { names, entries };
}

/**
 * A paragraph's style without the marks in `held`. A bookmark is known by its name, as there is one of each; an index entry
 * or marked citation is the entry itself, not one that reads the same: a word is often marked in many paragraphs (Mark All).
 */
export function withoutMarks(p: ParaStyle, held: HeldMarks): ParaStyle {
  const has = (x: object) => held.entries.has(x);
  if (!p.marks?.some((m) => held.names.has(m.toLowerCase())) && !p.xe?.some(has) && !p.ta?.some(has)) return p;
  return cleanPara({ ...p, marks: p.marks?.filter((m) => !held.names.has(m.toLowerCase())), xe: p.xe?.filter((x) => !has(x)), ta: p.ta?.filter((x) => !has(x)) });
}

/**
 * The paragraph styles after the text between `start` and `end` is replaced by `inserted`.
 * Paragraphs joined by the change keep the style of the first one (one left whole, when those
 * before it are deleted, keeps its own); new paragraphs (each line break typed or pasted) carry
 * on the style of the one they were split from, as Enter does in a list, unless `insertedParas`
 * gives styles of their own (text pasted with its formatting).
 */
export function editParas(paras: ParaStyle[], text: string, start: number, end: number, inserted: string, insertedParas?: ParaStyle[]): ParaStyle[] {
  const all = fitParas(paras, paraCount(text));
  const a = paraAt(text, start), b = paraAt(text, end);
  const breaks = paraCount(inserted) - 1;
  // (the change starts at a paragraph's start; it ends at a later one's, whose text is all left)
  const atStart = start === 0 || text[start - 1] === '\n', restWhole = b > a && text[end - 1] === '\n';
  // (empty paragraphs deleted before one: Enter at its start left its marks on them, and Backspace puts them back)
  const kept = (): ParaStyle => {
    const left = paraAfterDeleted(all[a], all[b]);
    return b - a === end - start ? withMarksOf(left, ...all.slice(a, b)) : left;
  };
  if (atStart && restWhole && !inserted) return [...all.slice(0, a), kept(), ...all.slice(b + 1)];
  // text put in that ends in a line break: what comes after it starts a paragraph of its own
  const endsLine = inserted.endsWith('\n'), apart = endsLine && restWhole;
  // (typed over paragraphs selected whole: in the one left, as when they are deleted first)
  const over = atStart && restWhole && !breaks;
  // (paragraphs put in after other text, or with no style of their own: what is left of the last one replaced ends the last of them, and has its own marks)
  const tail = b > a && !apart && (!atStart || !insertedParas) && breaks > 0 && end < text.length && text[end] !== '\n';
  let base = over ? kept() : all[a];
  // bookmarks, index entries and citations marked in the paragraph joined on keep their place (those of paragraphs deleted whole go with them)
  // (less those that come back in paragraphs pasted after text before them, as when they are copied and pasted over themselves)
  if (b > a && !apart && !over && !tail) base = withMarksOf(base, insertedParas && breaks > 0 && !atStart && !restWhole ? withoutSame(all[b], insertedParas) : all[b]);
  const carry = (): ParaStyle => cleanPara(carriedPara(base));
  const mid: ParaStyle[] = [base];
  for (let k = 1; k <= breaks; k++) mid.push(insertedParas?.[k] ? cleanPara(insertedParas[k]) : carry());
  if (apart) mid[breaks] = all[b];
  else if (endsLine && insertedParas) {
    // (copied text that ends in a line break brings the style of what followed it there, which is
    // not pasted: the paragraph pasted into keeps its own, and the number its list starts at when
    // the paragraphs went in front of it and are no items of that list)
    const own = carry();
    delete own.soft;
    // (a line that goes on in an item still does, after items of the same list)
    const above = insertedParas[breaks - 1];
    if (atStart && base.cont && above?.list === base.list && (above?.level ?? 0) === (base.level ?? 0)) { own.cont = true; own.soft = base.soft; }
    if (atStart && insertedParas[breaks - 1]?.list !== 'number') { own.startAt = base.startAt; own.restart = base.restart; }
    mid[breaks] = cleanPara(own);
  }
  // pasted paragraphs replace the style of the one pasted into when they start it
  // (but what carry() leaves with the first part of a split paragraph is where the paragraph is,
  // not how it looks: a section break, a page or column break before it, starting below the
  // figures beside it; they stay, so pasting at a section's first paragraph keeps the section.
  // Its bookmarks, index entries and marked citations go down with its text, when it has any left)
  if (insertedParas?.[0] && breaks > 0 && atStart) {
    const got = insertedParas[0];
    const keep: Partial<ParaStyle> = {};
    if (base.section) keep.section = base.section;
    if (base.pageBreak) keep.pageBreak = base.pageBreak;
    if (base.colBreak) keep.colBreak = base.colBreak;
    if (base.clear) keep.clear = base.clear;
    if (base.leftOut) keep.leftOut = base.leftOut;
    const below = !apart && end < text.length && text[end] !== '\n';
    mid[0] = cleanPara({ ...got, ...keep });
    // (paragraphs pasted over themselves: an entry that comes back with them is not put in a second time; the last one, when
    // none of its text was replaced, keeps its own)
    const own = !(end > start && b > a) ? base : (restWhole && !apart) || below ? withMarksOf(withoutSame(all[a], insertedParas), all[b]) : withoutSame(base, insertedParas);
    if (below) mid[breaks] = withPastedMarks(mid[breaks], own, mid[breaks]);
    else mid[0] = withPastedMarks(mid[0], own, got);
  } else if (insertedParas?.[0] && breaks > 0) {
    // (pasted after other text, the first pasted paragraph is part of that one now: its marks with it)
    mid[0] = withPastedMarks(mid[0], mid[0], insertedParas[0]);
    // (and what follows a last line break has the marks given for it: a line's end cut and put right back)
    if (endsLine && !apart) mid[breaks] = withMarksOf(mid[breaks], insertedParas[breaks]);
  }
  // (text with line breaks put in at the start of a paragraph: what the paragraph's marks are of is below it now, as after Enter there; a line break alone is Enter's own to say: Shift+Enter keeps them)
  if (atStart && b === a && breaks > 0 && inserted !== '\n' && !insertedParas && end < text.length && text[end] !== '\n' && (base.marks || base.xe || base.ta)) {
    const { marks: _m, xe: _x, ta: _t, ...bare } = mid[0];
    mid[0] = bare;
    mid[breaks] = withMarksOf(mid[breaks], base);
  }
  // (less only what the paragraph it ends in brings: one that says the same in another of them is of other text)
  if (tail) mid[breaks] = withMarksOf(mid[breaks], all[b]);
  // (one list item pasted where a paragraph has no other text: that paragraph is an item now, as in Word; a line that goes on in an item, with no number or bullet, is none)
  const item = insertedParas?.[0];
  if (item?.list && !item.cont && !breaks && inserted && !base.list && atStart && (end === text.length || text[end] === '\n')) {
    const { list, level, bullet, scheme, numType, numLook, startAt, restart } = item;
    mid[0] = cleanPara({ ...mid[0], list, level, bullet, scheme, numType, numLook, startAt, restart });
  }
  return [...all.slice(0, a), ...mid, ...all.slice(b + 1)];
}

/** The change that makes a list item an ordinary paragraph, whatever else it has. */
export const NO_LIST: Partial<ParaStyle> = { list: undefined, level: undefined, bullet: undefined, scheme: undefined, numType: undefined, startAt: undefined, restart: undefined, cont: undefined, soft: undefined };

/** The styles that go with a copied stretch of text: words out of one list item are words, not an item (as in Word, where the item's own paragraph mark holds its bullet). */
export function copiedParas(paras: ParaStyle[], text: string, start: number, end: number): ParaStyle[] {
  const whole = (start === 0 || text[start - 1] === '\n') && (end === text.length || text[end] === '\n');
  return paras.length === 1 && paras[0].list && !whole ? [cleanPara({ ...paras[0], ...NO_LIST })] : paras;
}

/** The paragraphs of pasted text that go with it: those of several, or of one that is a list item (one of other text takes the look of where it goes). */
export const parasToPaste = (paras: ParaStyle[]): ParaStyle[] | undefined => (paras.length > 1 || paras[0]?.list ? paras : undefined);

/** Change the style of the paragraphs from `first` to `last`. */
export function patchParas(paras: ParaStyle[], first: number, last: number, patch: Partial<ParaStyle>): ParaStyle[] {
  return paras.map((p, i) => (i < first || i > last ? p : cleanPara({ ...p, ...patch })));
}

// ------------------------------------------------------------------ list markers

/** Bullets for each level, as PowerPoint and Word use them. All can be saved for ChemDraw. */
export const BULLETS = ['•', '–', '•', '–', '»'];
/** The bullet a list level shows when the paragraph names none (levels 0 to 8; a level out of that range is read as the nearest). */
export function defaultBullet(level: number): string { return BULLETS[Math.max(0, Math.min(8, level)) % BULLETS.length]; }

/** Bullets of symbol fonts (Symbol and Wingdings, at U+F020 to U+F0FF; LibreOffice's OpenSymbol; Courier New's o), as the characters they show. */
const SYMBOL_BULLETS = new Map([['\uf0b7', '•'], ['\uf0a7', '■'], ['\uf0d8', '➢'], ['\uf0fc', '✓'], ['\uf076', '◆'], ['\uf0a8', '◆'], ['\uf06f', '○'], ['o', '○'], ['\uf0ab', '★'], ['\uf02d', '–'], ['\ue00a', '•'], ['\ue00c', '■']]);
/**
 * More bullets of Wingdings alone, by the font's letters, as characters most fonts for signs have: the boxes of a checklist, squares, diamonds, circles and arrows
 * (Unicode's own mapping of the font, L2/11-344; a check in a box, U+1F5F9 there, as the ☑ older fonts have). The PowerPoint reader has them too.
 */
export const WINGDINGS_SIGNS: Readonly<Record<string, string>> = { '§': '■', n: '■', l: '●', q: '❑', r: '❒', v: '❖', Ø: '➢', ü: '✓', þ: '☑', è: '➔', w: '◆', u: '◆', o: '□', '¨': '□' };
/**
 * The bullet of a file's Wingdings letter that SYMBOL_BULLETS doesn't have, or has as another font's sign (Symbol's ◆ is Wingdings' □, and its ο Wingdings' □).
 */
const OF_WINGDINGS: ReadonlyMap<string, string> = new Map(['n', 'l', 'q', 'r', 'v', 'þ', 'è', 'w', 'u', 'o', '¨'].map((c) => [String.fromCharCode(0xf000 + c.charCodeAt(0)), WINGDINGS_SIGNS[c]]));
/** Fonts whose letters are signs: a character's code in one is its place in the font (OpenSymbol and StarSymbol are not: they have Unicode's own characters). */
const SIGN_FONTS = /^["']?(symbol|wingdings|webdings|marlett|(?:itc )?zapf ?dingbats|monotype sorts)(?!(?!(?:itc|bt|std|mt|ps|regular)+(?![a-z]))[a-z])/i;
/** Wingdings 2, Wingdings 3 and the like, whose signs are at other places than the ones known here. */
const OTHER_SIGNS = /^["']?(wingdings ?[23]|webdings|marlett|(?:itc )?zapf ?dingbats|monotype sorts)(?!(?!(?:itc|bt|std|mt|ps|regular)+(?![a-z]))[a-z])/i;
/**
 * The bullet a file's list level shows: its sign, in the font the level names, if any, as a character any font can show, or a few characters
 * of a font of letters, "->" or "--";
 * undefined for none, and for a sign of a symbol font not known here, whose letter would be another sign.
 */
export function bulletIn(text: string | null | undefined, font?: string): string | undefined {
  const ch = [...(text ?? '')][0];
  if (!ch) return undefined;
  if (font && OTHER_SIGNS.test(font.trim())) return undefined;
  const whole = (text ?? '').trim();
  if (whole.length > 1 && whole.length <= 8 && /^[!-~\u2010-\u203a\u2190-\u21ff\u2212]+$/.test(whole) && !(font && SIGN_FONTS.test(font.trim()))) return whole;
  const sign = font && SIGN_FONTS.test(font.trim()) && ch.charCodeAt(0) < 0x100 ? String.fromCharCode(0xf000 + ch.charCodeAt(0)) : ch;
  const got = (font && /^["']?wingdings["']?\s*(?:,|$)/i.test(font.trim()) ? OF_WINGDINGS.get(sign) : undefined) ?? SYMBOL_BULLETS.get(sign) ?? sign;
  // (nor a character that shows nothing: a zero-width space, a soft hyphen)
  return got.trim() && !/[\p{Cc}\p{Cf}\ue000-\uf8ff]/u.test(got) ? got : undefined;
}

/** How a level's numbers are written, by Word's names. */
export type NumFormat = 'decimal' | 'lowerLetter' | 'upperLetter' | 'lowerRoman' | 'upperRoman';

/** One level of a multilevel list: how its number is written, and its label, with %1, %2… standing for the numbers of levels 1, 2… (Word's lvlText). */
export interface SchemeLevel { fmt: NumFormat; text: string }

/** A multilevel list scheme (Home > Multilevel List): nine levels, as Word's list library has them. */
export interface ListScheme { id: string; name: string; levels: SchemeLevel[] }

const nine = (f: (i: number) => SchemeLevel): SchemeLevel[] => Array.from({ length: 9 }, (_, i) => f(i));
const CYCLE: NumFormat[] = ['decimal', 'lowerLetter', 'lowerRoman'];

/**
 * The multilevel lists offered. The first (1. a. i.) is the one a numbered list has unless
 * another is chosen; the rest are those of Word's list library that papers and reports use.
 */
export const LIST_SCHEMES: ListScheme[] = [
  { id: '', name: '1. a. i.', levels: nine((i) => ({ fmt: CYCLE[i % 3], text: `%${i + 1}.` })) },
  { id: 'outline', name: '1. 1.1. 1.1.1.', levels: nine((i) => ({ fmt: 'decimal', text: Array.from({ length: i + 1 }, (_, k) => `%${k + 1}`).join('.') + '.' })) },
  { id: 'legal', name: '1 1.1 1.1.1', levels: nine((i) => ({ fmt: 'decimal', text: Array.from({ length: i + 1 }, (_, k) => `%${k + 1}`).join('.') })) },
  { id: 'roman', name: 'I. A. 1. a. i.', levels: nine((i) => ({ fmt: (['upperRoman', 'upperLetter', 'decimal', 'lowerLetter', 'lowerRoman'] as NumFormat[])[i % 5], text: `%${i + 1}.` })) },
  { id: 'paren', name: '1) a) i)', levels: nine((i) => ({ fmt: CYCLE[i % 3], text: `%${i + 1})` })) },
  { id: 'brackets', name: '(1) (a) (i)', levels: nine((i) => ({ fmt: CYCLE[i % 3], text: `(%${i + 1})` })) },
  { id: 'steps', name: 'Step 1. a. i.', levels: nine((i) => (i === 0 ? { fmt: 'decimal', text: 'Step %1.' } : { fmt: CYCLE[i % 3], text: `%${i + 1}.` })) },
];

export function schemeOf(id: string | undefined): ListScheme {
  return LIST_SCHEMES.find((s) => s.id === (id ?? '')) ?? (id?.startsWith(OWN) ? ownScheme(id) : null) ?? LIST_SCHEMES[0];
}

/**
 * A list's own multilevel scheme, as a Word file has it when it isn't one of the library's
 * (A. then 1., say): written in its id, so it goes wherever the id goes and back into Word.
 * The id is "own:" and each level's format letter (1, a, A, i, I) and label, joined by tabs.
 */
const OWN = 'own:';
const FMT_CODE: Record<NumFormat, string> = { decimal: '1', lowerLetter: 'a', upperLetter: 'A', lowerRoman: 'i', upperRoman: 'I' };
const CODE_FMT = Object.fromEntries(Object.entries(FMT_CODE).map(([f, c]) => [c, f])) as Record<string, NumFormat>;
const owns = new Map<string, ListScheme>();

/**
 * The id of a list's own scheme with these levels (up to nine; the library's 1. a. i. below them); null when a label can't be kept in one (it has a tab
 * or a | in it). A level given as undefined has no number of its own (one of bullets, or left out): the library's, but plain numbers where a level below
 * shows it, so 1-1-1 under two levels of bullets isn't 1-a-1.
 */
export function ownSchemeId(given: (SchemeLevel | undefined)[]): string | null {
  const levels = given.slice(0, 9).map((l, i): SchemeLevel => l
    ?? (given.slice(i + 1, 9).some((d) => d?.text.includes(`%${i + 1}`)) ? { fmt: 'decimal', text: `%${i + 1}.` } : LIST_SCHEMES[0].levels[i]));
  if (levels.some((l) => /[\t|]/.test(l.text))) return null;
  // (a line break in a label, from a damaged file, is a space: a file's label is one line. A carriage return and
  // the line feed after it are that one break, and a form feed is a break too, which RTF would write as it is)
  return OWN + levels.map((l) => FMT_CODE[l.fmt] + l.text.replace(/\r\n|[\u0000-\u001f\u007f]/g, ' ')).join('\t');
}

function ownScheme(id: string): ListScheme | null {
  let s = owns.get(id);
  if (s) return s;
  const parts = id.slice(OWN.length).split('\t');
  const levels = LIST_SCHEMES[0].levels.map((l, i) => {
    const p = parts[i];
    const fmt = p ? CODE_FMT[p[0]] : undefined;
    return fmt ? { fmt, text: p.slice(1) } : l;
  });
  s = { id, name: levels.slice(0, 3).map((l, i) => l.text.replace(/%(\d)/g, (_, d: string) => formatNumber(1, levels[Number(d) - 1]?.fmt ?? 'decimal')).trim() || `${i + 1}`).join(' '), levels };
  owns.set(id, s);
  return s;
}

/**
 * The bullet library (Home > Bullets ▾): the bullets offered for a level, as in Word's. Every
 * one is a character of the text's own font or a common symbol font, so files show them too.
 */
export const BULLET_LIBRARY = ['•', '○', '■', '◆', '➢', '✓', '–', '★'];
/** The bullet library's names (Home ▸ Bullets ▾), in its order. */
export const BULLET_NAMES = ['Round', 'Hollow', 'Square', 'Diamond', 'Arrow', 'Check Mark', 'Dash', 'Star'];

const roman = (n: number): string => {
  const parts: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
  let s = '';
  for (const [v, r] of parts) while (n >= v) { s += r; n -= v; } // bounded: formatNumber passes n ≤ 3,999
  return s;
};
/** a to z, then aa, bb, cc (Word's way, as noteLabel numbers notes and pages); in digits where the letter would repeat more than 100 times. */
const letters = (n: number): string => (n > 26 * 100 ? String(n) : n < 1 ? '' : String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.floor((n - 1) / 26) + 1));
/** a to z, then aa, ab, ac: counting in letters. */
const countedLetters = (n: number): string => {
  let s = '';
  while (n > 0) { n--; s = String.fromCharCode(97 + (n % 26)) + s; n = Math.floor(n / 26); }
  return s;
};

/** A number written in a format: 3, c, C, iii, III. */
export function formatNumber(n: number, fmt: NumFormat): string {
  // (a count read from a file can be any number: past what Roman numerals reach, or not a number at all, it is written in digits as Word writes it)
  if (!Number.isFinite(n) || (n > 3999 && (fmt === 'lowerRoman' || fmt === 'upperRoman')) || n > 1e9) return String(n);
  switch (fmt) {
    case 'lowerLetter': return letters(n);
    case 'upperLetter': return letters(n).toUpperCase();
    case 'lowerRoman': return roman(n);
    case 'upperRoman': return roman(n).toUpperCase();
    default: return String(n);
  }
}

/** A level's label from the counts of its level and the levels above it (counts[0] is level 1's). */
export function schemeLabel(scheme: ListScheme, level: number, counts: number[]): string {
  return scheme.levels[level].text.replace(/%(\d)/g, (_, d: string) => {
    const k = Number(d) - 1;
    // (a decimal count can be 0, a list that starts there; letters and Roman numerals begin at 1)
    const fmt = scheme.levels[k]?.fmt ?? 'decimal';
    return formatNumber(Math.max(fmt === 'decimal' ? 0 : 1, counts[k] ?? 1), fmt);
  });
}

/** How the n-th item (from 1) of a numbered list at a level is numbered: 1. then a. then i. */
export function numberLabel(n: number, level: number): string {
  const counts: number[] = [];
  counts[level] = n;
  return schemeLabel(LIST_SCHEMES[0], level % 9, counts);
}

/** Each paragraph's bullet or number (null for none), and whether a numbered list starts again there (at its top level); a numbered one's number at its level (n). */
export interface ListInfo { marker: string | null; start: boolean; n?: number; /** How many items its level has come to: a number's own, and a bullet's, which the number of an item below it counts (2.1). */ count?: number }

/**
 * A number as one of PowerPoint's numbering types (a:buAutoNum's type: arabicPeriod, alphaUcParenR,
 * romanLcParenBoth and the like); null for a type this program doesn't write numbers in.
 */
export function autoNumLabel(type: string, n: number): string | null {
  const m = /^(arabic|alphaLc|alphaUc|romanLc|romanUc)(Period|ParenR|ParenBoth|Plain)$/.exec(type);
  if (!m) return null;
  const fmt: Record<string, NumFormat> = { arabic: 'decimal', alphaLc: 'lowerLetter', alphaUc: 'upperLetter', romanLc: 'lowerRoman', romanUc: 'upperRoman' };
  // (letters counted on after z, aa then ab, as before: not checked in PowerPoint)
  const k = Math.max(1, n), counted = m[1].startsWith('alpha') && k > 26 && k <= 1e9 ? countedLetters(k) : null;
  const v = counted === null ? formatNumber(k, fmt[m[1]]) : m[1] === 'alphaUc' ? counted.toUpperCase() : counted;
  return m[2] === 'Period' ? `${v}.` : m[2] === 'ParenR' ? `${v})` : m[2] === 'ParenBoth' ? `(${v})` : v;
}

/**
 * The bullet or number shown in front of each paragraph, and where numbered lists start.
 * Numbers count up through a list and start again after a paragraph that is not in it; a
 * deeper level starts again under each item of the level above, and a level of another kind
 * (or another scheme) starts again too. A list starts at its startAt; further on, an item whose
 * startAt the item before it at its level doesn't share starts the list again from it (Word's
 * Restart Numbering), and the items after count on.
 */
export function listInfo(paras: ParaStyle[]): ListInfo[] {
  const c = new ListCounter();
  return paras.map((p) => c.step(p));
}

/**
 * listInfo one paragraph at a time: `step` gives the next paragraph's marker and number, and
 * `clone` a counter to try a paragraph on without moving this one on (linear where calling
 * listInfo again for each paragraph would be quadratic).
 */
export class ListCounter {
  private counts: number[] = [];
  private kinds: (string | undefined)[] = [];
  private ats: (number | undefined)[] = [];

  clone(): ListCounter {
    const c = new ListCounter();
    c.counts = this.counts.slice();
    c.kinds = this.kinds.slice();
    c.ats = this.ats.slice();
    return c;
  }

  step(p: ParaStyle): ListInfo {
    const { counts, kinds, ats } = this;
    if (!p.list) { counts.length = 0; kinds.length = 0; ats.length = 0; return { marker: null, start: false }; }
    const level = Math.max(0, Math.min(8, p.level ?? 0));
    if (p.cont) return { marker: null, start: false };
    const kind = p.list === 'number' ? `n${p.scheme ?? ''}${p.numType ?? ''}` : 'b';
    // (a start from 0 up; restart: the numbering starts again here even at the start the item before had)
    const at = p.list === 'number' && p.startAt !== undefined && p.startAt >= 0 ? p.startAt : undefined;
    if (kinds[level] !== kind) counts[level] = at !== undefined && at !== 1 ? at - 1 : 0;
    else if (p.list === 'number' && (p.restart || (at !== undefined && at !== ats[level]))) counts[level] = (at ?? 1) - 1;
    kinds[level] = kind;
    ats[level] = p.startAt;
    counts[level] = (counts[level] ?? 0) + 1;
    counts.length = level + 1;
    kinds.length = level + 1;
    ats.length = level + 1;
    if (p.list === 'bullet') return { marker: p.bullet || BULLETS[level % BULLETS.length], start: false, count: counts[level] };
    const own = p.numType ? autoNumLabel(p.numType, counts[level]) : null;
    return { marker: own ?? schemeLabel(schemeOf(p.scheme), level, counts), start: level === 0 && counts[0] === (at !== undefined && at !== 1 ? at : 1), n: counts[level], count: counts[level] };
  }
}

/**
 * A selection's paragraphs as other programs are to number them: each numbered item whose number
 * counted from the selection alone isn't the one it has here (a list copied from partway down, a
 * level whose items above were left out) starts at its own number. `all`: every paragraph of the
 * text (fitted), `first`: the place of the selection's first paragraph among them. Only for the
 * copies other programs read; Chemweave's own copy keeps the paragraphs as they are, so pasted back
 * into a list the items follow on from the ones before them.
 */
export function numberedAsShown(all: ParaStyle[], first: number, sel: ParaStyle[]): ParaStyle[] {
  if (!sel.some((p) => p.list === 'number')) return sel;
  const here = listInfo(all.slice(0, first + sel.length)).slice(first);
  const c = new ListCounter();
  return sel.map((p, k) => {
    const want = here[k]?.n;
    let q = p;
    if (p.list === 'number' && !p.cont && want !== undefined && c.clone().step(p).n !== want) q = { ...p, startAt: want, restart: true };
    c.step(q);
    return q;
  });
}

/** The bullet or number shown in front of each paragraph (null for none). */
export function listMarkers(paras: ParaStyle[]): (string | null)[] {
  return listInfo(paras).map((x) => x.marker);
}

// ------------------------------------------------------------------ text helpers

/** Split runs at line breaks into the runs of each paragraph (empty paragraphs give []). */
/**
 * Each paragraph's mark: the run holding the line break that ends it (undefined for the last).
 * An empty paragraph is as tall as its mark's font and size make it, as in Word.
 */
export function paragraphMarks(runs: TextRun[]): (TextRun | undefined)[] {
  const out: (TextRun | undefined)[] = [];
  for (const r of runs) for (let n = paraCount(r.text); n > 1; n--) out.push(r);
  out.push(undefined);
  return out;
}

export function splitParagraphs(runs: TextRun[]): TextRun[][] {
  const out: TextRun[][] = [[]];
  for (const r of runs) {
    r.text.split('\n').forEach((t, i) => {
      if (i > 0) out.push([]);
      if (t) out[out.length - 1].push({ ...r, text: t });
    });
  }
  return out;
}

/** The deepest list level (0 is the outermost). */
export const MAX_LIST_LEVEL = 8;

/** A line made with Shift+Enter that goes on in the item (or paragraph) above it. */
export const goesOn = (p: ParaStyle): boolean => !!p.cont || (!!p.soft && !p.list);

/**
 * Bullets or Numbering pressed on these paragraphs (Word's): they all become items of that kind,
 * or, when they all are already (lines that go on in an item apart), stop being list items.
 */
export function listPatch(selected: readonly ParaStyle[], kind: 'bullet' | 'number'): Partial<ParaStyle> {
  const items = selected.filter((p) => !goesOn(p));
  const all = items.length > 0 && items.every((p) => p.list === kind);
  return all ? { list: undefined, level: undefined, cont: undefined } : { list: kind, cont: undefined };
}

/** The paragraphs [a, b] with the whole of the items they are in: the lines made with Shift+Enter above and below that go on in them. */
export function wholeItems(paras: readonly ParaStyle[], [a, b]: [number, number]): [number, number] {
  while (a > 0 && paras[a] && goesOn(paras[a])) a--;
  while (paras[b + 1] && goesOn(paras[b + 1])) b++;
  return [a, b];
}

/** `patch` (one that makes list items) for each of these paragraphs: a line that goes on in an item among them stays a line of it. */
export function itemPatches(selected: readonly ParaStyle[], patch: Partial<ParaStyle>): Partial<ParaStyle>[] {
  return selected.map((p, i) => (patch.list && i > 0 && goesOn(p) ? { ...patch, cont: true } : patch));
}

/** Increase or Decrease Indent (Tab, Shift+Tab) on a paragraph: a list item a level deeper or back out, any other paragraph indented by `step` points (never pushed back into the margin past where it is, a hanging first line neither). */
export function indentPatch(p: ParaStyle, delta: 1 | -1, step: number): Partial<ParaStyle> {
  if (p.list) return { level: Math.max(0, Math.min(MAX_LIST_LEVEL, (p.level ?? 0) + delta)) };
  const cur = p.indent ?? 0;
  const indent = Math.max(Math.min(0, cur), cur + delta * step), first = p.firstLine ?? 0;
  const least = Math.min(0, cur + first) - indent;
  return { indent, ...(first < 0 && first < least ? { firstLine: least || undefined } : {}) };
}

/**
 * Multilevel List's extent (Word's): a number format is for the whole list, so the paragraphs
 * [a, b] reach out to the numbered items next to them when they are numbered themselves.
 */
export function numberedListRange(paras: readonly ParaStyle[], a: number, b: number): [number, number] {
  let first = a, last = b;
  while (first > 0 && paras[first - 1]?.list === 'number' && paras[a]?.list === 'number') first--;
  while (last + 1 < paras.length && paras[last + 1]?.list === 'number' && paras[b]?.list === 'number') last++;
  return [first, last];
}

/** Which of some pieces (paragraphs, runs, a table's rows), given where each starts in order, a place is in. */
export function lastStart(starts: number[], at: number): number {
  let lo = 0, hi = starts.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= at) lo = mid; else hi = mid - 1; }
  return lo;
}
