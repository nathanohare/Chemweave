// The checks in an SI project's text boxes, as Chem SI Assistant has them (SPEC §13k.1):
//
// - Spelling, with chemistry: Chemweave's own speller (the word lists SI Assistant uses, and
//   chemistry words, abbreviations and systematic names, see text/spelling.ts) rather than the
//   browser's, which underlines MeOH, equiv and CDCl3. Misspelled words get a wavy red line.
//   Right-click: corrections, Add to the project's dictionary (dictionary.txt in the project
//   folder, shared with co-authors and SI Assistant), Add to My Dictionary (this computer, all
//   projects: the same list as Document mode's, Edit ▸ Typing and Spelling) and Ignore.
// - Chemistry formatting (src/text/chemtext.ts): a formula without subscripts (PdCl2), a number
//   glued to its unit (1.2mmol), a hyphen in a number range, "1H NMR" without its superscript,
//   an unformatted deuterated solvent. A wavy blue line; right-click: Fix, Fix All in This Text,
//   Leave as Written in This Project (the word goes in dictionary.txt: never underlined,
//   subscripted or formatted when compiling) and Ignore.
// - Formatting as you type (when Edit ▸ Typing and Spelling formats chemistry): a formula's
//   digits go down as its word is finished (H2SO4 → H₂SO₄); Ctrl+Z takes it back.
//
// The lines are CSS highlights, so the text itself is not changed; only a correction or a Fix
// changes it (through the browser's editing, so Ctrl+Z undoes it). Home ▸ Spelling goes to the
// next problem on the page. Where the browser can't draw highlights (older Linux and Mac web
// views) its own spelling check is left on.

import { loadSpeller, SPELLER_RETRY_MS, type Speller } from '../text/spelling';
import { leftAsWritten, typingPrefs, setTypingPrefs } from '../text/typing';
import { findIssues, typingFormats, type CharLook, type FixEdit, type Issue } from '../text/chemtext';
import { dismissPopupMenu, popupMenu } from './popup-menu';
import { italicBy, raisedBy } from './si-formula';

/** The open project's dictionary (dictionary.txt), for the checks; null with none open. */
export interface SiDictionary {
  words: readonly string[];
  /** Add a word (false when the project is read-only or the word could not be saved). */
  add(word: string): Promise<boolean>;
  readOnly: boolean;
}

/** Words ignored in SI text while Chemweave is open (lower case). */
const ignored = leftAsWritten;
let speller: Speller | null = null;
let asked = false;
/** The speller could not be loaded: the browser's own check stays on for the boxes. */
let spellerFailed = false;
let project: SiDictionary | null = null;
let projectWords = new Set<string>();
/** The personal words the speller was last given (null: none given yet, or the project changed). */
let personalSeen: { own: readonly string[]; project: ReadonlySet<string>; given: ReadonlySet<string> } | null = null;
const misspelled = new Map<HTMLElement, Range[]>();
/** A formatting problem found in a box, and where it is on the page (its places in the text are those when it was found). */
interface Found { r: Range; issue: Issue; /** Its text then. */ text: string }
const formatting = new Map<HTMLElement, Found[]>();
const SPELL = 'si-misspelled', FORMAT = 'si-format';

const supported = (): boolean => typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight !== 'undefined';

/** The project open in the SI tab: its words are spelled right and printed as written. */
export function setSiDictionary(d: SiDictionary | null): void {
  project = d;
  projectWords = new Set((d?.words ?? []).map((w) => w.toLowerCase()));
  // (given again even when there are none now: an emptied dictionary's words are no longer spelled right)
  personalSeen = null;
  recheckAll();
}

/** Words the formatting check leaves alone: the project's dictionary and those ignored. */
const leave = (): ReadonlySet<string> => new Set([...projectWords, ...ignored]);

type At = [Text | null, number];

/**
 * A paragraph of a box: the nodes it is made of (asked for again after an edit, which can replace them), and the element around them, whose
 * own look is not the text's.
 */
interface Block { nodes: () => readonly Node[]; top: () => Node }

/** The text of a box's paragraph (its text nodes, outside links), with where each character is. */
function textOf(block: Block): { text: string; at: At[] } {
  let text = '';
  const at: At[] = [];
  const walk = (n: Node): void => {
    if (n.nodeType === Node.TEXT_NODE) {
      const t = n as Text;
      for (let i = 0; i < t.data.length; i++) at.push([t, i]);
      text += t.data;
      return;
    }
    if (n instanceof HTMLElement && (n.dataset.ref || n.tagName === 'BR')) { text += ' '; at.push([null, 0]); return; }
    for (const c of n.childNodes) walk(c);
  };
  for (const n of block.nodes()) walk(n);
  return { text, at };
}

/** How a character looks now (subscript, superscript, italic), for the formatting check. */
function lookOf(at: At[], block: Block): (i: number) => CharLook {
  const top = block.top();
  return (i) => {
    const look: CharLook = { pos: 'base', italic: false };
    let n: Node | null = at[i]?.[0] ?? null;
    let pos: CharLook['pos'] | null = null;
    while (n && n !== top) {
      if (n instanceof HTMLElement) {
        pos ??= raisedBy(n);
        if (italicBy(n)) look.italic = true;
      }
      n = n.parentNode;
    }
    look.pos = pos ?? 'base';
    return look;
  };
}

/**
 * A box's paragraphs: each <div> or <p> is one, and so is what stands between them (the first line of a box, which the browser puts in none:
 * H<sub>2</sub>O is one paragraph's text, not three).
 */
function blocksOf(box: HTMLElement): Block[] {
  const own = (n: Node): boolean => n instanceof HTMLElement && (n.tagName === 'DIV' || n.tagName === 'P');
  const kids = [...box.childNodes];
  if (!kids.some(own)) return [{ nodes: () => [box], top: () => box }];
  const out: Block[] = [];
  let before: Node | null = null, open = false;
  for (const n of kids) {
    if (own(n)) { out.push({ nodes: () => [n], top: () => n }); before = n; open = false; continue; }
    if (open) continue;
    open = true;
    // (known by the paragraph before it, as an edit puts other nodes in its place)
    const from = before;
    out.push({
      nodes: () => {
        const got: Node[] = [];
        if (from && from.parentNode !== box) return got;
        for (let x = from ? from.nextSibling : box.firstChild; x && !own(x); x = x.nextSibling) got.push(x);
        return got;
      },
      top: () => box,
    });
  }
  return out;
}

function rangeOf(at: At[], start: number, end: number): Range | null {
  const a = at[start], b = at[end - 1];
  if (!a?.[0] || !b?.[0]) return null;
  const r = document.createRange();
  r.setStart(a[0], a[1]);
  r.setEnd(b[0], b[1] + 1);
  return r;
}

let painting = false;
/**
 * Draw the lines again, once for all the boxes checked in a row: each box of a page asks for it, and drawn at each one's
 * asking a page of 20,000 table cells took minutes. (Boxes just put on the page are checked in timers already waiting,
 * so this one comes after them.)
 */
function paintSoon(): void {
  if (painting || !supported()) return;
  painting = true;
  setTimeout(() => { painting = false; paint(); }, 0);
}

function paint(): void {
  if (!supported()) return;
  for (const [name, map] of [[SPELL, misspelled], [FORMAT, formatting]] as const) {
    const all = new Highlight();
    for (const [box, list] of map as Map<HTMLElement, (Range | { r: Range })[]>) {
      if (!box.isConnected) { map.delete(box); continue; }
      for (const x of list) all.add(x instanceof Range ? x : x.r);
    }
    CSS.highlights.set(name, all);
  }
}

/**
 * Check a box's text again (spelling once the speller has loaded, the first time). `clicked`: where the box was right-clicked;
 * a word there is checked even with the caret at its end, as the click itself can put it there, and one underlined
 * already stays so.
 */
export function checkSpelling(box: HTMLElement, clicked?: { x: number; y: number }): void {
  if (!supported()) { box.spellcheck = typingPrefs.spelling; return; }
  // (Chemweave's own check draws the lines: the browser's is off, unless the speller could not be loaded)
  box.spellcheck = spellerFailed && typingPrefs.spelling;
  // (the word being typed is not underlined until the caret leaves it, or the box: its menu, open, has the keys)
  const sel = getSelection();
  const caret = sel && sel.rangeCount && sel.isCollapsed && box.contains(sel.anchorNode) && box.contains(document.activeElement) ? sel.getRangeAt(0) : null;
  const sameEnd = (a: Range, b: Range): boolean => a.endContainer === b.endContainer && a.endOffset === b.endOffset;
  const drawn = clicked ? [...(formatting.get(box) ?? []).map((f) => f.r), ...(misspelled.get(box) ?? [])] : [];
  const atCaret = (r: Range): boolean => !!caret && caret.startContainer === r.endContainer && caret.startOffset === r.endOffset
    && !(clicked && (hit(r, clicked.x, clicked.y) || drawn.some((d) => sameEnd(d, r))));
  const words = leave();
  const issues: Found[] = [];
  if (typingPrefs.chemCheck !== false) {
    for (const block of blocksOf(box)) {
      const { text, at } = textOf(block);
      for (const issue of findIssues(text, lookOf(at, block), words, typingPrefs.chemCheckRules)) {
        const r = rangeOf(at, issue.start, issue.end);
        if (r && !atCaret(r)) issues.push({ r, issue, text: text.slice(issue.start, issue.end) });
      }
    }
  }
  formatting.set(box, issues);
  if (!typingPrefs.spelling) { misspelled.delete(box); paintSoon(); return; }
  if (!speller) {
    paintSoon();
    if (!asked) {
      asked = true;
      void loadSpeller().then((got) => {
        speller = got;
        if (!got) { spellerFailed = true; setTimeout(() => { asked = false; }, SPELLER_RETRY_MS); for (const b of document.querySelectorAll<HTMLElement>('.si-rich')) b.spellcheck = typingPrefs.spelling; return; }
        spellerFailed = false;
        recheckAll();
      });
    }
    return;
  }
  // (the lists are replaced, never added to, when a word is added: joined for each box, a long dictionary took longer than the checks)
  // (and given again when another editor, which knows no project, has given the speller its own since: it is one for all of them)
  if (personalSeen?.own !== typingPrefs.dictionary || personalSeen.project !== projectWords || personalSeen.given !== speller.personal) {
    speller.setPersonal([...typingPrefs.dictionary, ...projectWords]);
    for (const w of ignored) speller.ignore(w);
    personalSeen = { own: typingPrefs.dictionary, project: projectWords, given: speller.personal };
  }
  const ranges: Range[] = [];
  for (const block of blocksOf(box)) for (const r of misspelledIn(block, speller)) if (!atCaret(r)) ranges.push(r);
  misspelled.set(box, ranges);
  paintSoon();
}

/** The misspelled words of a paragraph. */
function misspelledIn(block: Block, words: Speller): Range[] {
  const { text, at } = textOf(block);
  const look = lookOf(at, block);
  return words.misspelled(text, (i) => look(i).pos === 'sup').map(([s, e]) => rangeOf(at, s, e)).filter((r) => r !== null);
}

const hit = (r: Range, x: number, y: number): boolean => [...r.getClientRects()].some((rect) => x >= rect.left - 1 && x <= rect.right + 1 && y >= rect.top - 1 && y <= rect.bottom + 1);

/**
 * Make the changes of a Fix (or of formatting as typed) in a paragraph, through the browser's
 * editing, so the box saves them and one Ctrl+Z undoes them all.
 */
let applying = false;
function applyEdits(box: HTMLElement, block: Block, edits: readonly FixEdit[]): void {
  if (!edits.length) return;
  applying = true;
  try { if (!editAtOnce(box, block, edits)) editAll(box, block, edits); } finally { applying = false; }
}

/** A paragraph's place in its text of one end of the selection; null when it is beside a mention or outside the text. */
function indexOf(at: At[], node: Node, offset: number): number | null {
  for (let i = 0; i < at.length; i++) {
    if (at[i][0] !== node) continue;
    if (at[i][1] === offset) return i;
    if (at[i][1] + 1 === offset) return i + 1;
  }
  return null;
}

/** Where the caret (or selection) was before a change made here: the box as it was, and the places in its paragraph. */
interface Before { html: string; block: number; from: number; to: number }
const before = new WeakMap<HTMLElement, Before[]>();

/** Where the caret (or selection) is in a box; null when it is in none of its paragraphs' text. */
function caretIn(box: HTMLElement): Before | null {
  const sel = getSelection();
  if (!sel?.rangeCount || !box.contains(sel.anchorNode)) return null;
  const r = sel.getRangeAt(0), blocks = blocksOf(box);
  const block = blocks.findIndex((b) => b.nodes().some((n) => n.contains(r.startContainer)));
  if (block < 0) return null;
  const { at } = textOf(blocks[block]);
  const from = indexOf(at, r.startContainer, r.startOffset), to = r.collapsed ? from : indexOf(at, r.endContainer, r.endOffset);
  return from === null || to === null ? null : { html: box.innerHTML, block, from, to };
}

/**
 * Called before a change made here, with where the caret was: Ctrl+Z then puts it back there too. The browser's own Undo
 * selects the characters that were changed, so what is typed next would take the place of a digit.
 */
function rememberCaret(box: HTMLElement, was: Before | null): void {
  if (!was) return;
  const list = before.get(box);
  if (list) { list.push(was); if (list.length > 20) list.shift(); return; }
  before.set(box, [was]);
  box.addEventListener('input', (e) => { if ((e as InputEvent).inputType === 'historyUndo') caretBack(box); });
}

/** After Ctrl+Z: the caret where it was before the change just taken back, when that was one made here. */
function caretBack(box: HTMLElement): void {
  const list = before.get(box) ?? [], html = box.innerHTML;
  const i = list.map((b) => b.html).lastIndexOf(html);
  if (i < 0) return;
  const { block, from, to } = list[i];
  list.length = i;
  const b = blocksOf(box)[block], sel = getSelection();
  if (!b || !sel) return;
  const { at } = textOf(b);
  const place = (k: number): [Text, number] | null => { const p = at[k - 1], q = at[k]; return p?.[0] ? [p[0], p[1] + 1] : q?.[0] ? [q[0], q[1]] : null; };
  const a = place(from), z = place(to);
  if (a && z) sel.setBaseAndExtent(...a, ...z);
}

interface Look { pos: 'base' | 'sub' | 'sup'; italic: boolean; bold: boolean; underline: boolean }

/** How a character of the paragraph looks now (as the box reads it back). */
function fullLookOf(t: Text, top: Node): Look {
  const look: Look = { pos: 'base', italic: false, bold: false, underline: false };
  let pos: Look['pos'] | null = null;
  for (let n: Node | null = t.parentNode; n && n !== top; n = n.parentNode) {
    if (!(n instanceof HTMLElement)) continue;
    pos ??= raisedBy(n);
    if (italicBy(n)) look.italic = true;
    if (n.tagName === 'B' || n.tagName === 'STRONG' || n.style.fontWeight === 'bold' || Number(n.style.fontWeight) >= 600) look.bold = true;
    if (n.tagName === 'U' || /underline/.test(n.style.textDecoration)) look.underline = true;
  }
  look.pos = pos ?? 'base';
  return look;
}

const escapeHtml = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * The changes made at once: the stretch of the paragraph they cover written again with them (as
 * the box writes formatting: b, i, u, then sub or sup) and put in with one insertHTML, so they
 * are one undo step. False (nothing done) when the stretch holds a mention or a line break.
 */
function editAtOnce(box: HTMLElement, block: Block, edits: readonly FixEdit[]): boolean {
  const { text, at } = textOf(block);
  const first = Math.min(...edits.map((e) => e.start)), hi = Math.max(...edits.map((e) => e.end));
  // (a browser can drop a space that what is put in starts with, the one of "2 mmol": the character before it goes with it)
  const lo = edits.some((e) => e.start === first && e.text?.startsWith(' ')) && at[first - 1]?.[0] ? first - 1 : first;
  if (lo < 0 || hi > text.length || hi <= lo) return false;
  const chars: { ch: string; look: Look }[] = [], top = block.top();
  for (let i = lo; i < hi; i++) {
    const t = at[i][0];
    if (!t) return false;
    chars.push({ ch: text[i], look: fullLookOf(t, top) });
  }
  // the formatting first (where the characters are now), then the new text, from the end back,
  // each piece looking like the first character it replaces (as the document editor does it)
  for (const e of edits) {
    for (let i = e.start; i < e.end; i++) {
      const l = chars[i - lo].look = { ...chars[i - lo].look };
      if (e.pos) l.pos = e.pos;
      if (e.italic !== undefined) l.italic = e.italic;
      if (e.bold !== undefined) l.bold = e.bold;
    }
  }
  for (const e of [...edits].filter((x) => x.text !== undefined).sort((a, b) => b.start - a.start)) {
    const look = (chars[e.start - lo] ?? chars[e.start - lo - 1] ?? chars[0]).look;
    chars.splice(e.start - lo, e.end - e.start, ...[...e.text!].map((ch) => ({ ch, look })));
  }
  let html = '';
  for (let i = 0; i < chars.length;) {
    const l = chars[i].look;
    let j = i;
    let t = '';
    const same = (m: Look): boolean => m.pos === l.pos && m.italic === l.italic && m.bold === l.bold && m.underline === l.underline;
    while (j < chars.length && same(chars[j].look)) t += chars[j++].ch;
    let h = escapeHtml(t);
    if (l.pos !== 'base') h = `<${l.pos}>${h}</${l.pos}>`;
    if (l.underline) h = `<u>${h}</u>`;
    if (l.italic) h = `<i>${h}</i>`;
    if (l.bold) h = `<b>${h}</b>`;
    html += h;
    i = j;
  }
  const r = rangeOf(at, lo, hi);
  const sel = getSelection();
  if (!r || !sel) return false;
  if (document.activeElement !== box) box.focus();
  sel.removeAllRanges();
  sel.addRange(r);
  if (!document.execCommand('insertHTML', false, html)) return false;
  // (Chromium makes the space beside what is put in a non-breaking one, which would be saved as the writer's own)
  const now = textOf(block);
  for (const [i, was] of [[lo - 1, text[lo - 1]], [lo + chars.length, text[hi]]] as const) {
    const t = now.at[i]?.[0];
    if (t && was === ' ' && now.text[i] === '\u00a0') t.replaceData(now.at[i][1], 1, ' ');
  }
  return true;
}

/** The changes one by one (each its own undo step): where they can't be made at once. */
function editAll(box: HTMLElement, block: Block, edits: readonly FixEdit[]): void {
  if (document.activeElement !== box) box.focus();
  const sel = getSelection();
  if (!sel) return;
  for (const e of [...edits].sort((a, b) => b.start - a.start)) {
    // (each change leaves the characters before it where they were)
    const r = rangeOf(textOf(block).at, e.start, e.end);
    if (!r) continue;
    sel.removeAllRanges();
    sel.addRange(r);
    if (e.text !== undefined) document.execCommand('insertText', false, e.text);
    if (e.pos === 'sub') document.execCommand('subscript');
    else if (e.pos === 'sup') document.execCommand('superscript');
    if (e.italic) document.execCommand('italic');
  }
}

/**
 * Fix one formatting problem: the caret goes after it. It is looked for in the text as it is now, by where its range
 * ends (the browser moves a range with the text around it): the places its changes are at were counted when it was
 * found, and text typed or fixed before it since moves them. Nothing is changed when it is no longer there.
 */
function fix(box: HTMLElement, found: Found): void {
  const { endContainer, endOffset, collapsed } = found.r, was = caretIn(box);
  box.focus();
  if (collapsed || !box.contains(endContainer) || found.r.toString() !== found.text) return;
  const block = blocksOf(box).find((b) => b.nodes().some((n) => n.contains(endContainer)));
  if (!block) return;
  const { text, at } = textOf(block);
  const issue = findIssues(text, lookOf(at, block), leave(), typingPrefs.chemCheckRules)
    .find((i) => i.kind === found.issue.kind && i.fixed === found.issue.fixed && at[i.end - 1][0] === endContainer && at[i.end - 1][1] + 1 === endOffset);
  if (!issue) return;
  rememberCaret(box, was);
  applyEdits(box, block, issue.edits);
  caretAt(block, issue.end + growth(issue.edits));
}

/** How many characters longer these changes make their text. */
const growth = (edits: readonly FixEdit[]): number => edits.reduce((n, e) => n + (e.text !== undefined ? e.text.length - (e.end - e.start) : 0), 0);

/** The caret after character `index - 1` of a paragraph. */
function caretAt(block: Block, index: number): void {
  const { at } = textOf(block);
  const sel = getSelection();
  if (!sel) return;
  const r = document.createRange();
  const before = at[index - 1];
  if (before?.[0]) r.setStart(before[0], before[1] + 1);
  else if (at[index]?.[0]) r.setStart(at[index][0]!, at[index][1]);
  else return;
  r.collapse(true);
  sel.removeAllRanges();
  sel.addRange(r);
  // (after the ₄ of H₂SO₄ what is typed next is on the line, not part of the subscript)
  const look = lookOf(at, block), pos = look(index - 1).pos;
  const command = pos === 'sub' ? 'subscript' : 'superscript';
  if (before?.[0] && pos !== 'base' && look(index).pos !== pos && document.queryCommandState?.(command)) document.execCommand(command);
}

/** Every formatting problem in a box fixed (Fix All in This Text). */
function fixAll(box: HTMLElement): number {
  let n = 0;
  rememberCaret(box, caretIn(box));
  for (const block of blocksOf(box)) {
    const { text, at } = textOf(block);
    const issues = findIssues(text, lookOf(at, block), leave(), typingPrefs.chemCheckRules);
    if (!issues.length) continue;
    n += issues.length;
    const edits = issues.flatMap((i) => i.edits);
    applyEdits(box, block, edits);
    caretAt(block, issues.reduce((e, i) => Math.max(e, i.end), 0) + growth(edits));
  }
  checkSpelling(box);
  return n;
}

/** Replace a word in the box as if typed (so the box saves it); nothing when the word is no longer there. */
function replace(box: HTMLElement, r: Range, word: string, text: string): void {
  const was = caretIn(box);
  box.focus();
  if (r.toString() !== word || !box.contains(r.commonAncestorContainer)) return;
  // (nor when letters typed beside it since have made it part of another word)
  const block = blocksOf(box).find((b) => b.nodes().some((n) => n.contains(r.startContainer)));
  const same = (a: Range): boolean => a.compareBoundaryPoints(Range.START_TO_START, r) === 0 && a.compareBoundaryPoints(Range.END_TO_END, r) === 0;
  if (!block || !speller || !misspelledIn(block, speller).some(same)) return;
  rememberCaret(box, was);
  const sel = getSelection()!;
  sel.removeAllRanges();
  sel.addRange(r);
  document.execCommand('insertText', false, text);
}

async function addToProject(word: string): Promise<void> {
  if (!project || project.readOnly) return;
  if (await project.add(word)) {
    projectWords.add(word.toLowerCase());
    personalSeen = null;
  }
  recheckAll();
}

type Item = [string, () => void, boolean?] | null;

/** The right-click menu on an underlined word: corrections or a Fix, and the dictionaries. True when it was shown. */
export function spellingMenu(box: HTMLElement, e: MouseEvent, at?: { x: number; y: number }): boolean {
  const x = e.clientX, y = e.clientY;
  // (checked again first: the lines drawn are those of the last check, which waits for a pause in the typing)
  checkSpelling(box, { x, y });
  const f = (formatting.get(box) ?? []).find((i) => hit(i.r, x, y));
  const items: Item[] = [];
  if (f) {
    const word = f.r.toString();
    const all = (formatting.get(box) ?? []).length;
    items.push([f.issue.message, () => {}, false]);
    items.push([`Fix: ${f.issue.fixed}`, () => fix(box, f)]);
    if (all > 1) items.push([`Fix All ${all} Formatting Problems in This Text`, () => void fixAll(box)]);
    items.push(null);
    if (f.issue.kind === 'formula' || f.issue.kind === 'solvent') items.push([`Leave “${word}” as Written in This Project`, () => void addToProject(word), !!project && !project.readOnly]);
    items.push([`Ignore “${word}” Until Chemweave Closes`, () => { ignored.add(word.toLowerCase()); recheckAll(); }]);
  } else {
    if (!speller) return false;
    const r = (misspelled.get(box) ?? []).find((m) => hit(m, x, y));
    if (!r) return false;
    const word = r.toString();
    const sugg = speller.suggestions(word);
    for (const w of sugg) items.push([w, () => replace(box, r, word, w)]);
    if (!sugg.length) items.push(['No Suggestions', () => {}, false]);
    items.push(null);
    items.push([`Add “${word}” to This Project’s Dictionary`, () => void addToProject(word), !!project && !project.readOnly]);
    items.push([`Add “${word}” to My Dictionary (All Projects)`, () => { setTypingPrefs({ dictionary: [...typingPrefs.dictionary, word] }); personalSeen = null; recheckAll(); }]);
    items.push([`Ignore “${word}” Until Chemweave Closes`, () => { ignored.add(word.toLowerCase()); speller?.ignore(word); recheckAll(); }]);
  }
  e.preventDefault();
  const menu = popupMenu(at?.x ?? x, at?.y ?? y, items);
  // (text put in while it is open, a paste or a word typed after Shift+Tab: its items are for the text as it was)
  box.addEventListener('input', () => { if (menu.isConnected) dismissPopupMenu(); }, { once: true });
  return true;
}

function recheckAll(): void { for (const b of document.querySelectorAll<HTMLElement>('.si-rich')) checkSpelling(b); }

/**
 * A word was just finished in a box (the key typed is before the caret): its chemistry is
 * formatted (H2SO4 → H₂SO₄, 1H NMR → ¹H NMR, DMSO-d6 → DMSO-d₆), when formatting as you type is on.
 */
export function formatTyped(box: HTMLElement): void {
  if (!typingPrefs.chemistry || applying) return;
  const sel = getSelection();
  if (!sel || !sel.rangeCount || !sel.isCollapsed || !box.contains(sel.anchorNode)) return;
  const caret = sel.getRangeAt(0);
  const block = blocksOf(box).find((b) => b.nodes().some((n) => n.contains(caret.startContainer)));
  if (!block) return;
  const { text, at } = textOf(block);
  // (the caret's place in the paragraph's text)
  let index = -1;
  for (let i = 0; i < at.length; i++) if (at[i][0] === caret.startContainer && at[i][1] + 1 === caret.startOffset) { index = i + 1; break; }
  if (index < 1) return;
  const edits = typingFormats(text, index - 1, lookOf(at, block), leave(), typingPrefs.autoChemRules);
  if (!edits.length) return;
  rememberCaret(box, caretIn(box));
  applyEdits(box, block, edits);
  caretAt(block, index);
}

/**
 * Go to the next problem on the page after the caret (Home ▸ Spelling): a misspelled word or
 * a formatting problem, selected, with its menu open. False when there is none.
 */
export function nextMisspelled(page: HTMLElement): boolean {
  recheckAll();
  const boxes = [...page.querySelectorAll<HTMLElement>('.si-rich')];
  const all = boxes.flatMap((b) => [...(misspelled.get(b) ?? []), ...(formatting.get(b) ?? []).map((f) => f.r)].map((r) => ({ b, r })))
    .sort((p, q) => (p.b === q.b ? p.r.compareBoundaryPoints(Range.START_TO_START, q.r) : boxes.indexOf(p.b) - boxes.indexOf(q.b)));
  if (!all.length) return false;
  const sel = getSelection();
  const here = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
  const after = here ? all.find(({ r }) => r.compareBoundaryPoints(Range.START_TO_END, here) >= 0 && !(r.startContainer === here.startContainer && r.startOffset === here.startOffset)) : undefined;
  const { b, r } = after ?? all[0];
  b.focus();
  sel?.removeAllRanges();
  sel?.addRange(r.cloneRange());
  (r.startContainer.parentElement ?? b).scrollIntoView({ block: 'center' });
  const rect = r.getBoundingClientRect();
  const fake = new MouseEvent('contextmenu', { clientX: rect.left + 1, clientY: rect.top + rect.height / 2, cancelable: true });
  // (the menu opens under the word, so the word stays in sight)
  spellingMenu(b, fake, { x: rect.left, y: rect.bottom + 2 });
  return true;
}
