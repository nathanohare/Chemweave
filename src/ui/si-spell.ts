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

import { putChar } from './si-insert';
import { cssLook, lookAround } from './si-look';
import { loadSpeller, SPELLER_RETRY_MS, type Speller } from '../text/spelling';
import { leftAsWritten, typingPrefs, setTypingPrefs } from '../text/typing';
import { findIssues, typingFormats, type CharLook, type FixEdit, type Issue } from '../text/chemtext';
import { formatRules, slipTypeShown, SPELLING } from '../warnings/text';
import { dismissPopupMenu, popupMenu } from './popup-menu';
import { raisedBy } from './si-formula';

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
let loadingSpeller: Promise<void> = Promise.resolve();
/** Load the speller, unless it is loaded or on its way; the boxes are checked again once it is there. */
function loadWords(): void {
  if (speller || asked) return;
  asked = true;
  loadingSpeller = loadSpeller().then((got) => {
    speller = got;
    if (!got) { spellerFailed = true; setTimeout(() => { asked = false; }, SPELLER_RETRY_MS); for (const b of document.querySelectorAll<HTMLElement>('.si-rich')) b.spellcheck = spellingHere(); return; }
    spellerFailed = false;
    recheckAll();
  });
}
/** Done once the speller has loaded, or could not be (Home ▸ Spelling waits for it, not to say that there is nothing to correct). */
export async function spellerReady(): Promise<void> { if (supported()) loadWords(); await loadingSpeller.catch(() => null); }
/** Why Chemweave can't say whether the page has misspelled words ('' when it can). */
export function siSpellingProblem(): string {
  if (!supported()) return 'This window can’t mark misspelled words itself. The system’s own spelling check underlines them as you type.';
  return !spellerFailed ? '' : 'The spelling word list could not be loaded, so misspelled words were not looked for.';
}
/** The speller could not be loaded: the browser's own check stays on for the boxes. */
let spellerFailed = false;
let project: SiDictionary | null = null;
let projectWords = new Set<string>();
/** The personal words the speller was last given (null: none given yet, or the project changed). */
let personalSeen: { own: readonly string[]; project: ReadonlySet<string>; given: ReadonlySet<string> } | null = null;
const misspelled = new Map<HTMLElement, Range[]>();
/** A formatting problem found in a box, and where it is on the page (its places in the text are those when it was found). */
interface Found { r: Range; issue: Issue }
const formatting = new Map<HTMLElement, Found[]>();
const SPELL = 'si-misspelled', FORMAT = 'si-format';

const supported = (): boolean => typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight !== 'undefined';

/** The project open in the SI tab: its words are spelled right and printed as written. */
export function setSiDictionary(d: SiDictionary | null): void {
  project = d;
  // (one with a non-breaking hyphen or an en dash with a plain hyphen too, as compiling reads it: leaveWords)
  projectWords = new Set((d?.words ?? []).flatMap((w) => [w.toLowerCase(), w.toLowerCase().replace(/[‐‑–]/g, '-')]));
  // (given again even when there are none now: an emptied dictionary's words are no longer spelled right)
  personalSeen = null;
  recheckAll();
}

/** The types of warnings turned off for the open project: their words are not underlined. */
let typesOffHere: readonly string[] | undefined;
export function setSiTypesOff(off: readonly string[] | undefined): void {
  if (off?.join() === typesOffHere?.join()) return;
  typesOffHere = off;
  recheckAll();
}
const spellingHere = (): boolean => typingPrefs.spelling && slipTypeShown(SPELLING, 'list', { warningsOff: typesOffHere as string[] | undefined });
const rulesHere = () => (typingPrefs.chemCheck === false ? null : formatRules('list', { warningsOff: typesOffHere as string[] | undefined }));

/** Words the formatting check leaves alone: the project's dictionary and those ignored. */
const leave = (): ReadonlySet<string> => new Set([...projectWords, ...ignored]);

/** Where a character is: its text and place there; a mention or a line break (one character) has no text, but the element it is. */
type At = [Text, number] | [null, number, HTMLElement];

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
    if (n instanceof HTMLElement && (n.dataset.ref || n.tagName === 'BR')) { text += ' '; at.push([null, 0, n]); return; }
    for (const c of n.childNodes) walk(c);
  };
  for (const n of block.nodes()) walk(n);
  return { text, at };
}

/** How a character looks now (subscript, superscript, italic), for the formatting check. */
function lookOf(at: At[], block: Block): (i: number) => CharLook {
  const top = block.top();
  return (i) => {
    let italic: boolean | undefined;
    let n: Node | null = at[i]?.[0] ?? null;
    let pos: CharLook['pos'] | null = null;
    while (n && n !== top) {
      if (n instanceof HTMLElement) {
        pos ??= raisedBy(n);
        italic ??= cssLook(n).italic ?? (n.tagName === 'I' || n.tagName === 'EM' ? true : undefined);
      }
      n = n.parentNode;
    }
    return { pos: pos ?? 'base', italic: !!italic };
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
    // (a figure's or table's tag is no text of the box: it can't be typed in)
    if (own(n) && (n as HTMLElement).classList.contains('si-object-line')) { before = n; open = false; continue; }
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
  if (!supported()) { box.spellcheck = spellingHere(); return; }
  // (Chemweave's own check draws the lines: the browser's is off, unless the speller could not be loaded)
  box.spellcheck = spellerFailed && spellingHere();
  // (the word being typed is not underlined until the caret leaves it, or the box: its menu, open, has the keys)
  const sel = getSelection();
  const caret = sel && sel.rangeCount && sel.isCollapsed && box.contains(sel.anchorNode) && box.contains(document.activeElement) ? sel.getRangeAt(0) : null;
  const sameEnd = (a: Range, b: Range): boolean => a.endContainer === b.endContainer && a.endOffset === b.endOffset;
  const drawn = clicked ? [...(formatting.get(box) ?? []).map((f) => f.r), ...(misspelled.get(box) ?? [])] : [];
  const atCaret = (r: Range): boolean => !!caret && caret.startContainer === r.endContainer && caret.startOffset === r.endOffset
    && !(clicked && (hit(r, clicked.x, clicked.y) || drawn.some((d) => sameEnd(d, r))));
  const words = leave();
  const issues: Found[] = [];
  if (rulesHere()) {
    for (const block of blocksOf(box)) {
      const { text, at } = textOf(block);
      for (const issue of findIssues(text, lookOf(at, block), words, rulesHere() ?? undefined)) {
        const r = rangeOf(at, issue.start, issue.end);
        if (r && !atCaret(r)) issues.push({ r, issue });
      }
    }
  }
  formatting.set(box, issues);
  if (!spellingHere()) { misspelled.delete(box); paintSoon(); return; }
  if (!speller) {
    paintSoon();
    loadWords();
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
/** How many changes were made here so far: each is a step of the browser's Undo. */
let steps = 0;
function applyEdits(box: HTMLElement, block: Block, edits: readonly FixEdit[], caret: Place | null, within?: Block): void {
  if (!edits.length) return;
  applying = true;
  try { if (!editAtOnce(box, block, edits, caret, within)) editAll(box, block, edits, caret, within); } finally { applying = false; }
}

/** The place in a text of one end of the selection; null when it is beside a mention or outside the text. */
function indexOf(at: At[], node: Node, offset: number): number | null {
  if (!(node instanceof Text)) {
    // (given as a child's number, as Select All gives it: after the last character that is before that child)
    const child = node.childNodes[offset];
    const past = (t: Node): boolean => !!((child ? child.compareDocumentPosition(t) : 0) & Node.DOCUMENT_POSITION_PRECEDING) || (!child && (node.contains(t) || !!(node.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_PRECEDING)));
    let i = at.length;
    while (i > 0 && !past(at[i - 1][0] ?? at[i - 1][2]!)) i--; // bounded: i goes down
    return i;
  }
  for (let i = 0; i < at.length; i++) {
    if (at[i][0] !== node) continue;
    if (at[i][1] === offset) return i;
    if (at[i][1] + 1 === offset) return i + 1;
  }
  return null;
}

/** Where the caret (or selection) is: a paragraph of a box, and the places in its text. */
export interface Place { block: number; from: number; to: number }

/** Where the caret (or selection) is in a box; null when it is in none of its paragraphs' text. */
export function caretIn(box: HTMLElement): Place | null {
  const sel = getSelection();
  if (!sel?.rangeCount || !box.contains(sel.anchorNode)) return null;
  const r = sel.getRangeAt(0), blocks = blocksOf(box);
  const block = blocks.findIndex((b) => b.nodes().some((n) => n.contains(r.startContainer)));
  if (block < 0) return null;
  // (a selection that ends in another paragraph is no place in this one's text)
  if (blocks.some((b, i) => i !== block && b.nodes().some((n) => n.contains(r.endContainer)) && !blocks[block].nodes().some((n) => n.contains(r.endContainer)))) return null;
  const { at } = textOf(blocks[block]);
  const from = indexOf(at, r.startContainer, r.startOffset), to = r.collapsed ? from : indexOf(at, r.endContainer, r.endOffset);
  return from === null || to === null ? null : { block, from, to };
}

/** The node and offset of a place in a paragraph's text (beside a mention or a structure with no text next to it: before or after it in what holds it). */
function spotAt(b: Block | undefined, k: number): [Node, number] | null {
  if (!b) return null;
  const { at } = textOf(b), p = at[k - 1], q = at[k];
  const byNode = (n: Node | undefined, after: number): [Node, number] | null => (n?.parentNode ? [n.parentNode, [...n.parentNode.childNodes].indexOf(n as ChildNode) + after] : null);
  return p?.[0] ? [p[0], p[1] + 1] : q?.[0] ? [q[0], q[1]] : byNode(p?.[2], 1) ?? byNode(q?.[2], 0);
}

export function putCaret(box: HTMLElement, { block, from, to }: Place): void {
  const b = blocksOf(box)[block], a = spotAt(b, from), z = spotAt(b, to);
  if (a && z) getSelection()?.setBaseAndExtent(...a, ...z);
}

/** One end of a selection: a line of a box, the place in its text, and the way down to it from the box where the line has no text. */
interface End { block: number; at: number | null; way: number[] }

/** The selection in a box, over any number of its lines, for the same box drawn again; null when it isn't all in the box. */
export function selectionIn(box: HTMLElement): { anchor: End; focus: End } | null {
  const sel = getSelection(), blocks = blocksOf(box);
  const end = (node: Node | null | undefined, offset: number): End | null => {
    if (!node || !box.contains(node)) return null;
    const way = [offset];
    for (let x = node; x !== box; x = x.parentNode!) way.unshift([...x.parentNode!.childNodes].indexOf(x as ChildNode)); // bounded: up to the box
    const block = blocks.findIndex((b) => b.nodes().some((n) => n.contains(node))), at = block < 0 ? [] : textOf(blocks[block]).at;
    return { block, at: at.length ? indexOf(at, node, offset) : null, way };
  };
  const anchor = end(sel?.anchorNode, sel?.anchorOffset ?? 0), focus = end(sel?.focusNode, sel?.focusOffset ?? 0);
  return anchor && focus ? { anchor, focus } : null;
}

/** Select in a box what selectionIn found. */
export function putSelection(box: HTMLElement, { anchor, focus }: { anchor: End; focus: End }): void {
  const blocks = blocksOf(box);
  const spot = ({ block, at, way }: End): [Node, number] | null => {
    if (at !== null) return spotAt(blocks[block], at);
    let n: Node | undefined = box;
    for (const i of way.slice(0, -1)) n = n?.childNodes[i];
    const to = way[way.length - 1];
    return n && to <= (n instanceof Text ? n.data.length : n.childNodes.length) ? [n, to] : null;
  };
  const a = spot(anchor), z = spot(focus);
  if (a && z) getSelection()?.setBaseAndExtent(...a, ...z);
}

/** One change made here: the box before and after it, where the caret was, and the text after it, with its ordinary and non-breaking spaces. */
interface Change { was: string; now: string; caret: Place | null; /** Where the caret was put after it. */ after?: Place | null; text: string }
interface Kept {
  changes: Change[];
  /** The box as it was at its last input or change made here. */
  now: string;
  /** The right-click menu open over it. */
  menu: HTMLElement | null;
  /** The spaces typed after a word that was formatted then, each by the text of its paragraph up to it (Undo and Redo put other nodes in). */
  typed: Set<string>;
  /** The last Fix Alls: the box before and after each, after its first step and before its last one, and how many of the browser's undo steps it is. */
  alls: { was: string; now: string; steps: number; caret: Place | null; /** The text after it, with its ordinary and non-breaking spaces. */ text: string; first: string; last: string; isUndone: boolean }[];
}
const kept = new WeakMap<HTMLElement, Kept>();
/** How many of a box's last changes are kept. */
const KEPT = 20;

/** A box was drawn again: what is typed next is compared with what it shows now. `isOther`: with a text that was not typed here, so none of its spaces were. */
export function boxRedrawn(box: HTMLElement, isOther = false): void {
  const k = kept.get(box);
  if (!k) return;
  k.now = box.innerHTML;
  if (isOther) { k.changes = []; k.typed.clear(); }
}

/** What is kept of a box for its Undo, and the one listener that uses it. */
function keptOf(box: HTMLElement): Kept {
  const had = kept.get(box);
  if (had) return had;
  const k: Kept = { changes: [], now: box.innerHTML, menu: null, typed: new Set(), alls: [] };
  kept.set(box, k);
  box.addEventListener('input', (e) => {
    // (text put in while the menu is open, a paste or a word typed after Shift+Tab: its items are for the text as it was)
    if (k.menu?.isConnected) dismissPopupMenu();
    k.menu = null;
    if (applying || !k.changes.length) return;
    const was = k.now, how = (e as InputEvent).inputType;
    stepAll(box, k, how, was);
    settleSpaces(box, k, how, was);
    k.now = box.innerHTML;
    // Ctrl+Z puts the caret back where it was before a change made here too: the browser's own Undo selects the characters
    // that were changed, so what is typed next would take the place of a digit
    if (how === 'historyUndo') {
      // (the latest one: the same change made twice is there twice)
      const c = [...k.changes].reverse().find((x) => plain(x.was) === plain(k.now) && plain(x.now) === plain(was));
      if (c?.caret) putCaret(box, c.caret);
    }
    // (and Redo makes the browser's non-breaking and ordinary spaces again, and leaves the caret in the subscript it made)
    if (how === 'historyRedo') {
      const redone = [...k.changes].reverse().filter((x) => plain(x.was) === plain(was) && plain(x.now) === plain(k.now)), c = redone.find((x) => x.was === was) ?? redone[0];
      if (c) sameSpaces(box, c.text);
      const block = c?.after && blocksOf(box)[c.after.block];
      if (block) caretAt(block, c.after!.to);
      if (c) { settleSpaces(box, k, how, was); k.now = box.innerHTML; }
    }
  });
  return k;
}

/** The box's ordinary and non-breaking spaces as they are in `was`, the same text. */
function sameSpaces(box: HTMLElement, was: string): void {
  const { text, at } = whole(box);
  for (let i = 0; i < at.length; i++) { const t = at[i]?.[0]; if (t && text[i] !== was[i] && /^[ \u00a0]{2}$/.test(text[i] + was[i])) putChar(t, at[i][1], was[i]); }
}

/** The rest of a Fix All undone (or done again) with its first step: it is one command, though each paragraph is a step of the browser's. */
function stepAll(box: HTMLElement, k: Kept, how: string, was: string): void {
  const back = how === 'historyUndo';
  // (what is done after an Undo takes the place of what was undone)
  if (!/^history/.test(how)) { k.alls = k.alls.filter((x) => !x.isUndone); return; }
  // (its own step, not another that ends in the same text: a letter typed and deleted since)
  const from = plain(was), to = plain(box.innerHTML), a = [...k.alls].reverse().find((x) => x.steps > 1 && x.isUndone !== back && from === plain(back ? x.now : x.was) && to === plain(back ? x.last : x.first));
  if (!a) return;
  a.isUndone = back;
  const end = plain(back ? a.was : a.now);
  // (after this event: a browser runs no command while one is running, the Undo button's)
  queueMicrotask(() => {
    applying = true;
    try { for (let i = 1; i < a.steps && plain(box.innerHTML) !== end; i++) if (!document.execCommand(back ? 'undo' : 'redo')) break; } finally { applying = false; }
    const done = plain(box.innerHTML) === end;
    if (done && !back) sameSpaces(box, a.text);
    k.now = box.innerHTML;
    if (done && back && a.caret) putCaret(box, a.caret);
  });
}

/** A box's HTML with the browser's non-breaking spaces as ordinary ones, to compare. */
const plain = (html: string): string => html.replace(/&nbsp;/g, ' ');
const spaced = (text: string): string => text.replace(/\u00a0/g, ' ');

/**
 * The spaces typed after a formatted word, which start a text of their own after a subscript: Chromium leaves each
 * non-breaking when something comes after it, and an ordinary one would not show at the end of its line. So: ordinary
 * with text or a mention after it, non-breaking at the end of its line (SiRichBox reads that one as an ordinary one). One that is at the end again because what came
 * after it was undone or deleted has the caret after it (Chromium puts it in the subscript, where typing would go on).
 */
function settleSpaces(box: HTMLElement, k: Kept, how: string, /** The paragraph it is for, or the box as it was before: every one that was changed since. */ since: string | Block): void {
  if (!k.typed.size) return;
  // (only the paragraphs that were changed: the same words in another one can have a non-breaking space someone wants there)
  // (texts beside each other as one: they are, once the HTML is read again)
  const htmlOf = (b: Block): string => b.nodes().map((n) => (n instanceof Element ? `\n${n.outerHTML}\n` : (n.textContent ?? ''))).join('').replace(/\r\n?/g, '\n');
  let changed: Block[];
  if (typeof since === 'string') {
    const old = document.createElement('template');
    old.innerHTML = `<div>${since}</div>`;
    // (the ones in the middle, between those that are as they were; of these, as many of one kind as there were are not changed)
    const was = blocksOf(old.content.firstChild as HTMLElement).map(htmlOf), blocks = blocksOf(box), now = blocks.map(htmlOf);
    let from = 0, end = 0;
    const most = Math.min(was.length, now.length);
    while (from < most && was[from] === now[from]) from++; // bounded: from goes up to most
    while (end < most - from && was[was.length - 1 - end] === now[now.length - 1 - end]) end++; // bounded: end goes up
    const left = new Map<string, number>();
    for (const x of was.slice(from, was.length - end)) left.set(x, (left.get(x) ?? 0) + 1);
    changed = blocks.slice(from, blocks.length - end).filter((_, i) => { const x = now[from + i], n = left.get(x) ?? 0; if (n) left.set(x, n - 1); return !n; });
  } else changed = [since];
  for (const block of changed) {
    const { text, at } = textOf(block), look = lookOf(at, block);
    for (let i = 1; i < text.length; i++) {
      const [t, start] = at[i];
      if (!t || start || !/[ \u00a0]/.test(text[i]) || look(i - 1).pos === 'base' || !k.typed.has(spaced(text.slice(0, i + 1)))) continue;
      const next = at[i + 1];
      const last = !next || next[2]?.tagName === 'BR';
      if (last && text[i] === ' ') {
        putChar(t, 0, '\u00a0');
        if (/^(?:history|delete)/.test(how) && getSelection()?.isCollapsed) getSelection()!.collapse(t, 1);
      } else if (!last && text[i] === '\u00a0' && !(next[0] && /\s/.test(text[i + 1]))) putChar(t, 0, ' ');
    }
  }
}

const whole = (box: HTMLElement): { text: string; at: At[] } => textOf({ nodes: () => [box], top: () => box });

/** The characters at these places of a box's text ordinary spaces, where the browser made them non-breaking ones. */
function ordinary({ text, at }: { text: string; at: At[] }, places: readonly number[]): void {
  for (const i of places) { const t = at[i]?.[0]; if (t && text[i] === '\u00a0') putChar(t, at[i][1], ' '); }
}

/**
 * A change to the selected text of a box through the browser's editing. Chromium makes the space beside what is put in a
 * non-breaking one, which would be saved as the writer's own: it is an ordinary space again. `caret`: where Ctrl+Z puts the
 * caret (or selection) back. `within`: the paragraph it is in, for one of so many changes that the box is not kept as it is before and after
 * each: only the last KEPT ones are.
 */
export function changeSelected(box: HTMLElement, change: () => boolean, caret: Place | null = caretIn(box), within?: Block): boolean {
  const k = keptOf(box), was = within ? '' : box.innerHTML, sel = getSelection(), read = () => (within ? textOf(within) : whole(box));
  const before = read(), r = sel?.rangeCount ? sel.getRangeAt(0) : null;
  const start = r && indexOf(before.at, r.startContainer, r.startOffset), end = r && indexOf(before.at, r.endContainer, r.endOffset);
  const outer = applying;
  applying = true;
  try { if (!change()) return false; } finally { applying = outer; }
  steps++;
  k.alls = k.alls.filter((x) => !x.isUndone);
  const spaces: number[] = [];
  if (start !== null && before.text[start - 1] === ' ') spaces.push(start - 1);
  if (end !== null && before.text[end] === ' ') spaces.push(read().text.length - (before.text.length - end));
  if (spaces.length) ordinary(read(), spaces);
  if (within) return true;
  k.now = box.innerHTML;
  k.changes.push({ was, now: k.now, caret, text: whole(box).text });
  if (k.changes.length > KEPT) k.changes.shift();
  return true;
}

interface Look { pos: 'base' | 'sub' | 'sup'; italic: boolean; bold: boolean; underline: boolean }

/** How a character of the paragraph looks now (as the box reads it back). */
function fullLookOf(t: Text, top: Node): Look {
  let pos: Look['pos'] | null = null;
  for (let n: Node | null = t.parentNode; n && n !== top; n = n.parentNode) if (n instanceof HTMLElement) pos ??= raisedBy(n);
  return { ...lookAround(t.parentNode, (n) => n === top), pos: pos ?? 'base' };
}

const escapeHtml = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * The changes made at once: the stretch of the paragraph they cover written again with them (as
 * the box writes formatting: b, i, u, then sub or sup) and put in with one insertHTML, so they
 * are one undo step. False (nothing done) when the stretch holds a mention or a line break.
 */
function editAtOnce(box: HTMLElement, block: Block, edits: readonly FixEdit[], caret: Place | null, within?: Block): boolean {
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
  return changeSelected(box, () => document.execCommand('insertHTML', false, html), caret, within);
}

/** The changes one by one (each its own undo step): where they can't be made at once. */
function editAll(box: HTMLElement, block: Block, edits: readonly FixEdit[], caret: Place | null, within?: Block): void {
  if (document.activeElement !== box) box.focus();
  const sel = getSelection();
  if (!sel) return;
  for (const e of [...edits].sort((a, b) => b.start - a.start)) {
    // (each change leaves the characters before it where they were)
    const select = (from: number, to: number): boolean => {
      const r = rangeOf(textOf(block).at, from, to);
      if (r) { sel.removeAllRanges(); sel.addRange(r); }
      return !!r;
    };
    if (!select(e.start, e.end)) continue;
    const did = (run: () => boolean): void => { changeSelected(box, () => { run(); return true; }, caret, within); };
    if (e.text !== undefined) did(() => document.execCommand('insertText', false, e.text));
    // (the commands turn off what is on already: only the characters that don't look so yet)
    const each = (is: (l: Look) => boolean, command: string): void => {
      if (e.text !== undefined) { did(() => document.execCommand(command)); return; }
      const { at } = textOf(block), top = block.top();
      for (let i = e.start; i < e.end;) {
        const has = (k: number): boolean => !!at[k][0] && !is(fullLookOf(at[k][0]!, top));
        let j = i + 1;
        if (has(i)) { while (j < e.end && has(j)) j++; if (select(i, j)) did(() => document.execCommand(command)); }
        i = j;
      }
    };
    if (e.pos === 'sub') each((l) => l.pos === 'sub', 'subscript');
    else if (e.pos === 'sup') each((l) => l.pos === 'sup', 'superscript');
    if (e.italic) each((l) => l.italic, 'italic');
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
  if (collapsed || !box.contains(endContainer)) return;
  const block = blocksOf(box).find((b) => b.nodes().some((n) => n.contains(endContainer)));
  if (!block) return;
  const { text, at } = textOf(block);
  const issue = findIssues(text, lookOf(at, block), leave(), rulesHere() ?? undefined)
    .find((i) => i.kind === found.issue.kind && i.fixed === found.issue.fixed && at[i.end - 1][0] === endContainer && at[i.end - 1][1] + 1 === endOffset);
  if (!issue) return;
  applyEdits(box, block, issue.edits, was);
  caretAfter(box, block, issue.end + growth(issue.edits));
  // (its underline goes with it, not after the wait for typing)
  checkSpelling(box);
}

/** The caret put after character `index - 1` of a paragraph just changed, where Redo puts it again. */
function caretAfter(box: HTMLElement, block: Block, index: number): void {
  caretAt(block, index);
  const last = keptOf(box).changes.at(-1);
  // (not an older one, where nothing could be changed)
  if (last && last.now === box.innerHTML) last.after = caretIn(box);
}

/** The caret after what `changeSelected` just put in a box, on the line and not in the subscript that ends it; Redo puts it there too. */
export function caretPast(box: HTMLElement): void {
  const p = getSelection()?.isCollapsed ? caretIn(box) : null;
  if (p) caretAfter(box, blocksOf(box)[p.block], p.to);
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
  const words = leave(), found = blocksOf(box).flatMap((block) => {
    const { text, at } = textOf(block);
    const issues = findIssues(text, lookOf(at, block), words, rulesHere() ?? undefined);
    return issues.length ? [{ block, issues }] : [];
  });
  let n = 0;
  const k = keptOf(box), was = box.innerHTML, caret = caretIn(box), before = steps;
  let first = '', last = '';
  for (const [i, { block, issues }] of found.entries()) {
    n += issues.length;
    const edits = issues.flatMap((x) => x.edits);
    // (those before the last ones, whose Undo is the browser's own, without reading the whole box for each)
    if (i === found.length - 1) last = box.innerHTML;
    if (i < found.length - KEPT) applyEdits(box, block, edits, null, block); else applyEdits(box, block, edits, caretIn(box));
    if (!i) first = box.innerHTML;
    if (i < found.length - KEPT) continue;
    caretAfter(box, block, issues.reduce((e, i) => Math.max(e, i.end), 0) + growth(edits));
  }
  k.alls.push({ was, now: box.innerHTML, steps: steps - before, caret, text: whole(box).text, first, last, isUndone: false });
  if (k.alls.length > KEPT) k.alls.shift();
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
  const sel = getSelection()!;
  sel.removeAllRanges();
  sel.addRange(r);
  changeSelected(box, () => document.execCommand('insertText', false, text), was);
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
  keptOf(box).menu = popupMenu(at?.x ?? x, at?.y ?? y, items);
  return true;
}

export function recheckAll(): void { for (const b of document.querySelectorAll<HTMLElement>('.si-rich')) checkSpelling(b); }

/**
 * A word was just finished in a box (the key typed is before the caret): its chemistry is
 * formatted (H2SO4 → H₂SO₄, 1H NMR → ¹H NMR, DMSO-d6 → DMSO-d₆), when formatting as you type is on.
 */
export function formatTyped(box: HTMLElement, key: string): void {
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
  applyEdits(box, block, edits, caretIn(box));
  caretAfter(box, block, index);
  // (the space typed after it, when it starts a text of its own after a subscript, is kept right from here on)
  const after = textOf(block);
  if (key === ' ' && /[ \u00a0]/.test(after.text[index - 1]) && after.at[index - 1][1] === 0) {
    const k = keptOf(box);
    if (k.typed.size > 500) k.typed.clear();
    k.typed.add(spaced(after.text.slice(0, index)));
    // (with bold text or a mention after it already, it is an ordinary one from the start: the box is saved now)
    settleSpaces(box, k, 'insertText', block);
    k.now = box.innerHTML;
  }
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
