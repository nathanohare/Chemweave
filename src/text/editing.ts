// Editing styled text: the caret, the selection, and every change typing, the keys and the
// buttons make. It knows nothing about the screen, so the caption editor, and later slides
// and documents, all edit text the same way, and every rule here can be tested on its own.
//
// Offsets count characters of the plain text, with each line break (between paragraphs)
// counting as one. `anchor` is where a selection started and `focus` where it ends (the caret).

import { UNSEEN } from './graphemes';
import type { Justify, ParaStyle, TextRun } from '../model';
import type { Rect } from '../geom';
import * as rt from '../richtext';
import { charAfter, charBefore } from './clusters';
import { caretPos, layoutText, lineEndCaret, lineOf, offsetAt, placeAt, placeInLine, selectionRects, wordAt, type Measure, type Place, type TextFrame, type TextLayout } from './layout';
import { copiedParas, cleanPara, editParas, fitParas, indentPatch, itemPatches, listPatch, wholeItems, paraAt, paraCount, paraRange, wholeParas, paraShared, storedParas } from './paragraphs';
import type { CharLook, FixEdit } from './chemtext';
import { parseRev, revText, trackFormatting, trackFormattingIn, trackedReplace, trackedReplaceAll, trackingFormatting } from '../document/revisions';
import { LINK_LOOK, linkAt, removeLink as removeLinkRuns, setLink as setLinkRuns, type LinkSpan } from '../links';
import { paintParas, paintRange, paintRuns, paraLook, picksParagraph, runLook, type TextLook } from '../format-painter';

/** A styled text with its paragraph formatting: what a caption, a text box or a slide holds. */
export interface RichText {
  runs: TextRun[];
  /** One per paragraph. */
  paras: ParaStyle[];
  justify: Justify;
  wrap?: number;
  width?: number;
  lineHeight?: number;
  lineSpacing?: number;
  /** A slide's placeholder and its text direction (TextFrame): text running down or up is cut to its line. */
  ph?: string;
  dir?: string;
}

/**
 * A text with a new line or more put in up to `caret`, with Track Changes on, in the paragraph at `start`: where all that is before the last of them
 * is put in too, those lines are new, and the paragraph's bookmarks, index entries and marked citations go down with its own text.
 */
function withMarksBelow(t: RichText, start: number, caret: number): RichText {
  const text = rt.plainText(t.runs), p = paraAt(text, start), { marks, xe, ta, ...rest } = t.paras[p] ?? {}, q = paraAt(text, caret);
  if (q === p || !(marks || xe || ta)) return t;
  const isNew = (r: TextRun) => !r.text || (r.rev !== undefined && parseRev(r.rev)?.kind === 'ins'), last = paraRange(text, q);
  if (!rt.sliceRuns(t.runs, paraRange(text, p).start, last.start).every(isNew) || rt.sliceRuns(t.runs, last.start, last.end).every(isNew)) return t;
  const paras = t.paras.slice(), own = paras[q] ?? {}, both = <T>(a?: T[], b?: T[]) => (a || b ? [...(a ?? []), ...(b ?? [])] : undefined);
  paras[p] = rest;
  paras[q] = cleanPara({ ...own, marks: both(marks, own.marks), xe: both(xe, own.xe), ta: both(ta, own.ta) });
  return { ...t, paras };
}

/** Indent added by each press of Tab in a paragraph that isn't in a list (points). */
export const INDENT_STEP = 18;

/** A step of Undo: the text, the selection, and whether the caret was at the end of its line (TextEditing.upstream); `special`: see markStep. */
interface Snap { t: RichText; anchor: number; focus: number; upstream?: boolean; typedTo?: number; special?: boolean }

/** What TextEditing.mark keeps, for goBack. */
export interface EditMark extends Snap { upstream: boolean; pending: Partial<rt.RunStyle> | null; held: Snap | null; lastKind: { kind: string; time: number; at: number }; joined: boolean; undo: Snap[]; redo: Snap[] }

export type Move = 'left' | 'right' | 'wordLeft' | 'wordRight' | 'up' | 'down' | 'lineStart' | 'lineEnd' | 'textStart' | 'textEnd';

/** What changed, for whoever is listening (the screen redraws, the bar updates). */
export type ChangeKind = 'text' | 'selection';

/** Is the unit at a place part of a word? A half of a letter beyond the basic plane (𝑥) is, and an accent or a character with no width when its letter is (not the mark that makes ❤ an emoji). */
function isWordChar(text: string, i: number): boolean {
  // (from the first half of a mark beyond the basic plane, a variation selector's, to its second)
  if (isLow(text[i + 1]) && /^\p{M}/u.test(text.slice(i, i + 2))) i++;
  // (a run of marks longer than any letter has is not walked back over)
  for (let k = 0; k < 32 && i > 0; k++) {
    if (!(/\p{M}/u.test(text[i]) || UNSEEN.test(text[i]) || (isLow(text[i]) && /\p{M}/u.test(text.slice(i - 1, i + 1))))) break;
    i -= isLow(text[i]) ? 2 : 1;
  }
  if (i > 0 && isLow(text[i])) i--;
  return i >= 0 && i < text.length && /^[\p{L}\p{N}_'’]/u.test(text.slice(i, i + 2));
}
/** How far Backspace takes the caret back: over a whole emoji, but over an accent typed after its letter alone, as in Word. */
const backspaceTo = (text: string, at: number): number => {
  const from = charBefore(text, at);
  return /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(text.slice(from, at)) ? from : at - (isLow(text[at - 1]) ? 2 : 1);
};
const isLow = (ch: string | undefined) => !!ch && ch.charCodeAt(0) >= 0xdc00 && ch.charCodeAt(0) <= 0xdfff;

/** How each character of some runs looks: its position, formula style worked out, and italics. */
export function charLooks(runs: TextRun[]): CharLook[] {
  const looks: CharLook[] = [], partsOf = rt.formulaReader(runs);
  for (const [k, r] of runs.entries()) {
    const italic = !!r.italic;
    if (r.sub || r.sup) for (let i = 0; i < r.text.length; i++) looks.push({ pos: r.sub ? 'sub' : 'sup', italic });
    else if (r.formula) for (const p of partsOf(k)) for (let i = 0; i < p.text.length; i++) looks.push({ pos: p.pos, italic, derived: true });
    else for (let i = 0; i < r.text.length; i++) looks.push({ pos: 'base', italic });
  }
  return looks;
}

export class TextEditing {
  t: RichText;
  anchor = 0;
  focus = 0;
  /**
   * The caret is at the end of the line it is on, not the start of the next: where a line breaks
   * after a hyphen, a slash or a dash, the place after its last character is also the next line's
   * start (End, a click past the line's end, and typing there put it on this line).
   */
  upstream = false;
  /** A style picked with nothing selected: it applies to what is typed next. */
  pending: Partial<rt.RunStyle> | null = null;
  /** Text being put together by an input method (Chinese, Japanese, accents): shown, not yet typed. */
  composing: string | null = null;
  /** Whether a run is only the anchor of something that isn't in the text (ink on a document's pages): the caret goes past it, and Backspace, Delete and typing over part of a paragraph leave it. */
  isAnchor: ((r: TextRun) => boolean) | null = null;
  /** Which paragraphs are a table, contents or list of their own, that no line goes on from (documents: ownParagraph). */
  alone: (() => (p: number) => boolean) | null = null;
  /** Called after every change. */
  onChange: (kind: ChangeKind) => void = () => {};
  /** Called after text is typed (chemistry formatting hooks in here). */
  onTyped: (typed: string) => void = () => {};
  /** The clock, for joining a burst of typing into one undo step (replaceable in tests). */
  now: () => number = () => performance.now();
  /** Lays the text out in place of layoutText (a document lays it out on pages). */
  layoutWith: ((frame: TextFrame) => TextLayout) | null = null;
  /** The look typing takes in an empty paragraph (a document's: that of the paragraph's style). */
  emptyParaStyle: ((para: number) => rt.RunStyle) | null = null;
  /** Indent added by Tab outside a list, in points. */
  indentStep = INDENT_STEP;
  /**
   * Tracked changes (documents): while set, typing, pasting and deleting mark the text as
   * inserted or deleted by this person instead of changing it outright (see document/revisions).
   */
  track: (() => { author: string; date: string } | null) | null = null;
  /**
   * Documents under Review > Restrict Editing: whether a change may be made, from the text as it
   * is to the text after it. A change turned away is not made (nor undone or redone), and
   * `refused` is told. `back`: Undo or Redo of a step marked with markStep asks.
   */
  guard: ((before: RichText, after: RichText, back?: boolean) => boolean) | null = null;
  refused: () => void = () => {};
  /** Whether the last change made was turned away. */
  turnedAway = false;
  /** Where the text last typed or pasted here ends (-1: none since it was opened). */
  typedTo = -1;
  /** How much of the last tracked deletion stayed in place, struck through. */
  private keptLast = 0;

  private goalX: number | null = null;
  private undoStack: Snap[] = [];
  private redoStack: Snap[] = [];
  private lastKind = { kind: '', time: 0, at: -1 };
  private lay: TextLayout | null = null;

  constructor(initial: Partial<RichText> & { runs: TextRun[] }, public defaults: rt.RunStyle, public measure: Measure, public defaultSize: number) {
    const runs = rt.normalizeRuns(initial.runs.map((r) => ({ ...r })));
    this.t = {
      ...initial,
      runs,
      paras: fitParas(initial.paras, paraCount(rt.plainText(runs))),
      justify: initial.justify ?? 'left',
    };
    this.anchor = this.focus = this.text.length;
  }

  // ------------------------------------------------------------------ reading

  get text(): string {
    // asked for many times per key press, and the text only changes with a new `t`
    if (this.textCache?.t !== this.t) this.textCache = { t: this.t, text: rt.plainText(this.t.runs) };
    return this.textCache.text;
  }
  private textCache: { t: RichText; text: string } | null = null;
  get start(): number { return Math.min(this.anchor, this.focus); }
  get end(): number { return Math.max(this.anchor, this.focus); }
  get collapsed(): boolean { return this.anchor === this.focus; }
  get canUndo(): boolean { return this.undoStack.length > 0; }
  get canRedo(): boolean { return this.redoStack.length > 0; }

  /** The text as it is to be stored (paragraph styles only when some paragraph has one). */
  result(): Omit<RichText, 'paras'> & { paras?: ParaStyle[] } {
    return { ...this.t, runs: rt.normalizeRuns(this.t.runs), paras: storedParas(fitParas(this.t.paras, paraCount(this.text))) };
  }

  /** What is laid out and drawn: the text, with any input-method text shown at the caret. */
  frame(): TextFrame {
    if (this.composing === null || !this.composing) return this.t;
    const style = { ...this.typingStyle(), underline: true };
    // (shown in place of the selected text, which the confirmed text will replace in one step of Undo)
    const [a, b] = rt.typedRange(this.t.runs, this.start, this.end);
    const runs = rt.replaceRange(this.t.runs, a, b, [{ ...style, text: this.composing }]);
    return { ...this.t, runs, paras: editParas(this.t.paras, this.text, a, b, this.composing) };
  }

  layout(): TextLayout {
    this.lay ??= this.layoutWith ? this.layoutWith(this.frame()) : layoutText(this.frame(), this.defaultSize, this.measure);
    return this.lay;
  }

  /** Lay the text out again next time (something the layout depends on changed, such as the page size). */
  relayout(): void {
    this.lay = null;
  }

  /** The caret: x, top and bottom of its line, relative to the text's origin. */
  caret(): { x: number; y1: number; y2: number; line: number } {
    const lay = this.layout();
    const at = (this.composing ? this.start : this.focus) + (this.composing?.length ?? 0);
    const c = caretPos(lay, at, this.upstream && !this.composing);
    const l = lay.lines[c.line];
    return { x: c.x, y1: l.y - l.ascent, y2: l.y + l.descent, line: c.line };
  }

  /** Rectangles covering the selection, relative to the text's origin. */
  selectionRects(): Rect[] {
    return this.collapsed || this.composing ? [] : selectionRects(this.layout(), this.start, this.end);
  }

  /** The style new typing takes. */
  typingStyle(): rt.RunStyle {
    if (this.emptyParaStyle && this.collapsed) {
      const text = this.text;
      const p = paraAt(text, this.focus);
      const r = paraRange(text, p);
      if (r.start === r.end) return rt.cleanStyle({ ...this.emptyParaStyle(p), ...this.pending, field: undefined });
    }
    // (typed text is never part of a slide number or date field beside it)
    return rt.cleanStyle({ ...rt.typingStyle(this.t.runs, this.start, this.end, this.defaults), ...this.pending, field: undefined });
  }

  /** The style shown on the bar: what the selection has in common, or what typing will use. */
  currentStyle(): rt.RunStyle {
    return this.collapsed ? this.typingStyle() : rt.commonStyle(this.t.runs, this.start, this.end);
  }

  /** First and last paragraph the selection touches (not one it only reaches the start of, as after Shift+Down, unless the whole text is selected). */
  selectedParas(): [number, number] {
    return this.parasIn(this.start, this.end);
  }

  /** The paragraphs selected, each whole: with the lines Shift+Enter made in it (documents), which a paragraph's settings are for. */
  wholeSelected(): [number, number] {
    return wholeParas(fitParas(this.t.paras, paraCount(this.text)), ...this.selectedParas(), this.alone?.());
  }

  private parasIn(start: number, end: number): [number, number] {
    const text = this.text;
    const before = end > start && text[end - 1] === '\n' && !(start === 0 && end === text.length);
    return [paraAt(text, start), paraAt(text, before ? end - 1 : end)];
  }

  /** The style of the paragraph the caret is in (the last one selected, when the selection only reaches the start of the next). */
  currentPara(): ParaStyle {
    return this.t.paras[Math.min(paraAt(this.text, this.focus), this.selectedParas()[1])] ?? {};
  }

  /** The space before and after the paragraphs selected (the caret's), null where they differ. */
  spacingLook(): { before: number | null; after: number | null } {
    const [a, b] = this.selectedParas(), paras = Array.from({ length: b - a + 1 }, (_, i) => this.t.paras[a + i]);
    return { before: paraShared(paras, 'spaceBefore'), after: paraShared(paras, 'spaceAfter') };
  }

  /** How the caret's paragraph is lined up. */
  currentAlign(): Justify {
    return this.currentPara().align ?? this.t.justify;
  }

  // ------------------------------------------------------------------ changing the text

  /** While set (inside together()): the steps made join one, the first one made. */
  private joined: { done: boolean } | null = null;

  /** Make the changes `fn` makes one step of Undo (a command made of several edits, such as Enter then a page break). */
  together(fn: () => void): void {
    if (this.joined) { fn(); return; }
    this.joined = { done: false };
    try { fn(); } finally { this.joined = null; }
  }

  private snapshot(kind: string, at: number): void {
    if (this.joined) {
      if (this.joined.done) return;
      this.joined.done = true;
      this.lastKind = { kind: '', time: 0, at: -1 };
    }
    const now = this.now();
    const l = this.lastKind;
    // a burst of typing in one place undoes in one step
    if (kind === 'type' && l.kind === 'type' && now - l.time < 1000 && l.at === this.start && this.collapsed) {
      l.time = now;
      l.at = at;
      return;
    }
    this.lastKind = { kind, time: now, at };
    this.pushStep(this.snap());
  }

  private snap(): Snap { return { t: this.t, anchor: this.anchor, focus: this.focus, upstream: this.upstream, typedTo: this.typedTo }; }

  /** A step of Undo made by a command that changed nothing, made after all if a change follows it. */
  private held: Snap | null = null;

  private pushStep(st: Snap): void {
    this.undoStack.push(st);
    if (this.undoStack.length > 300) this.undoStack.shift();
    this.redoStack.length = 0;
  }

  /**
   * Make a change (kind null: part of the change before, as while dragging, so no new undo step).
   * False when the document's protection turned it away (it says so itself): a command that tells
   * what it did asks this first (update, replace, replaceSelection, setParas and fix answer it too).
   */
  private commit(kind: string | null, t: RichText, anchor: number, focus = anchor): boolean {
    this.turnedAway = !!this.guard && !this.guard(this.t, t);
    if (this.turnedAway) { this.refused(); return false; }
    if (kind !== null) {
      // a command that changes nothing (Decrease Indent at no indent, a look already set) makes no
      // step of Undo, so Undo never seems to do nothing; a change it goes on to make (kind null)
      // still gets a step of its own (it is not added to the step before, which is another command's)
      if (sameText(this.t, t)) this.held = this.snap();
      else { this.held = null; this.snapshot(kind, focus); }
    } else if (this.held) {
      if (!sameText(this.t, t)) { this.pushStep(this.held); this.held = null; }
    }
    this.t = t;
    this.anchor = anchor;
    // (after typing, the caret stays after what was typed, at the end of its line where it wraps
    // there; another change that moves the caret leaves it at the start of the next line)
    if (kind === 'type') this.upstream = true;
    else if (focus !== this.focus) this.upstream = false;
    this.focus = focus;
    this.pending = null;
    this.goalX = null;
    this.lay = null;
    this.onChange('text');
    return true;
  }

  /** Whether a changed text would be let through (a protected document turns some away). */
  allows(t: RichText): boolean { return !this.guard || this.guard(this.t, t); }

  /** Put a changed text in place as one undo step (a document's style or a figure changed); kind null adds to the last step. False when it was refused (commit). */
  update(t: RichText, kind: string | null = 'edit', anchor = this.anchor, focus = this.focus): boolean {
    const n = rt.plainText(t.runs).length;
    // (a command that gave the text the look it has: the runs as they were, so it makes no step of Undo)
    if (kind !== null && t.runs !== this.t.runs && sameRunsByValue(this.t.runs, t.runs)) t = { ...t, runs: this.t.runs };
    return this.commit(kind, { ...t, paras: fitParas(t.paras, paraCount(rt.plainText(t.runs))) }, Math.min(anchor, n), Math.min(focus, n));
  }

  /** Put runs (and their paragraph styles, when they bring their own) in place of the selection. */
  replaceSelection(runs: TextRun[], paras?: ParaStyle[], kind = 'paste'): boolean {
    return this.replace(this.start, this.end, runs, paras, kind);
  }

  /** The line being put in is Shift+Enter's, at the start of a paragraph (enter). */
  private softLine = false;

  /** Put runs in place of the text between two places, leaving the caret after them (kind null: part of the change before). False when it was refused (commit). */
  replace(start: number, end: number, runs: TextRun[], paras?: ParaStyle[], kind: string | null = 'edit'): boolean {
    // (nothing goes inside a citation or a slide's field, which would cut it in two)
    if (runs.length) [start, end] = rt.typedRange(this.t.runs, start, end);
    // tracked whether a step of its own or part of the one before (a paste puts its objects in first)
    const who = this.track?.();
    if (who) {
      const got = trackedReplace(this.t, start, end, runs, paras, who);
      this.keptLast = got.kept;
      // (paragraphs pasted with a look of their own bring their marks, and may be moved ones: those stay as document/revisions puts them)
      if (!paras && !this.softLine && runs.some((r) => r.text.includes('\n'))) got.t = withMarksBelow(got.t, start, got.caret);
      const stay = new Set(this.anchorsIn(start, end).map((r) => r.obj));
      if (stay.size) got.t = { ...got.t, runs: got.t.runs.map((r) => (r.rev && r.obj !== undefined && stay.has(r.obj) ? { ...r, rev: undefined } : r)) };
      const made = this.commit(kind, got.t, got.caret);
      if (this.t === got.t) this.placeTyped(start, end - start - got.kept, runs);
      return made;
    }
    const text = this.text;
    const inserted = rt.plainText(runs), anchors = this.anchorsIn(start, end);
    const t: RichText = {
      ...this.t,
      runs: rt.replaceRange(this.t.runs, start, end, [...anchors, ...runs]),
      paras: editParas(this.t.paras, text, start, end, inserted, paras),
    };
    const made = this.commit(kind, t, start + anchors.length + inserted.length);
    if (this.t === t) this.placeTyped(start, end - start - anchors.length, runs);
    return made;
  }

  /** The anchors in parts of paragraphs, which stay when the text there is replaced (those of whole paragraphs go with them, as in Word). */
  private anchorsIn(start: number, end: number, runs = this.t.runs): TextRun[] {
    if (!this.isAnchor || end <= start) return [];
    const text = runs === this.t.runs ? this.text : rt.plainText(runs), first = text.indexOf('\n', start), last = text.lastIndexOf('\n', end - 1);
    const of = (a: number, b: number) => rt.sliceRuns(runs, a, b).filter(this.isAnchor!);
    if (first < 0 || first >= end) return of(start, end);
    // (over a paragraph's end: the first keeps its own when text before the place is left in it, the last when text after is)
    const before = start > 0 && text[start - 1] !== '\n', after = end < text.length && text[end] !== '\n';
    return [...(before ? of(start, first) : []), ...(after ? of(last + 1, end) : [])];
  }

  /** A place past the anchors beside it, before (-1) or after (1). */
  private pastAnchors(at: number, way: -1 | 1): number {
    if (!this.isAnchor) return at;
    for (const n = this.text.length; way < 0 ? at > 0 : at < n; at += way) { // bounded: once a character
      const from = way < 0 ? at - 1 : at, r = rt.sliceRuns(this.t.runs, from, from + 1)[0];
      if (!r || !this.isAnchor(r)) break;
    }
    return at;
  }

  /** Keep `typedTo` after `gone` characters from `start` went and `runs` came in. */
  private placeTyped(start: number, gone: number, runs: TextRun[]): void {
    if (runs.some((r) => r.text)) this.typedTo = this.focus;
    else if (this.typedTo > start) this.typedTo = Math.max(start, this.typedTo - gone);
  }

  /** Type text at the caret, in the typing style. */
  type(text: string): void {
    if (!text) return;
    text = text.replace(/\r\n?/g, '\n');
    if (text === '\n') { this.enter(false); return; }
    this.replace(this.start, this.end, [{ ...this.typingStyle(), text }], undefined, text.includes('\n') ? 'paste' : 'type');
    this.onTyped(text);
  }

  /** Paste plain text: it takes the style of the text it goes into. */
  pastePlain(text: string): void {
    text = text.replace(/\r\n?/g, '\n');
    if (!text) return;
    // (a line break alone at the start of a paragraph is a paragraph before it, as Enter makes)
    const down = text === '\n' ? this.goesDown() : null, before = this.t;
    this.replaceSelection([{ ...this.typingStyle(), text }], undefined, 'paste');
    if (down !== null && this.t !== before) this.marksDown(down);
  }

  /** The paragraph that a new line at the caret moves down whole, with its bookmarks, index entries and marked citations: the caret is at the start of its text, or after what is anchored there. Null for none. */
  private goesDown(): number | null {
    const text = this.text, p = paraAt(text, this.start), ps = this.t.paras[p] ?? {}, range = paraRange(text, p);
    return this.collapsed && this.start <= this.pastAnchors(range.start, 1) && range.end > this.start && !!(ps.marks || ps.xe || ps.ta) ? p : null;
  }

  /** Paragraph `p`'s bookmarks, index entries and marked citations put on the one after it (with Track Changes on they have gone down already: withMarksBelow). */
  private marksDown(p: number): void {
    const { marks, xe, ta, ...rest } = this.t.paras[p] ?? {};
    if (!marks && !xe && !ta) return;
    const paras = this.t.paras.slice();
    paras[p] = rest;
    paras[p + 1] = cleanPara({ ...paras[p + 1], marks, xe, ta });
    this.t = { ...this.t, paras };
    this.lay = null;
    this.onChange('text');
  }

  /**
   * Enter: a new paragraph, carrying on a list. In an empty list item it ends the list instead,
   * as in Word. With Shift, a list item goes on in a new paragraph without a bullet of its own.
   */
  /**
   * Enter, or Shift+Enter (soft): a new line in a list item carries on the item. With `line`
   * (documents), Shift+Enter's new line carries on the paragraph above, as Word's line break.
   */
  enter(soft: boolean, line = false): void {
    const text = this.text;
    const p = paraAt(text, this.start);
    const ps = this.t.paras[p] ?? {};
    const range = paraRange(text, p);
    if (!soft && this.collapsed && ps.list && this.pastAnchors(range.start, 1) >= range.end) {
      this.setParas(p, p, { list: undefined, level: undefined, cont: undefined }, 'list');
      return;
    }
    const style = this.typingStyle();
    const before = this.t;
    // (Enter there moves the paragraph down whole; Shift+Enter's line stays part of it, and the marks at its start)
    const down = soft ? null : this.goesDown();
    // (after new words typed there they go down with the paragraph's own text: withMarksBelow)
    this.softLine = soft && this.collapsed && this.start <= this.pastAnchors(range.start, 1);
    try { this.replace(this.start, this.end, [{ ...style, text: '\n' }], undefined, 'line'); } finally { this.softLine = false; }
    if (this.t === before) return;
    if (down !== null) this.marksDown(down);
    // the new line carries on the paragraph (or list item) above after Shift+Enter, and not after Enter
    // (the paragraph the new line splits: under tracked changes the deleted selection stays, and the
    // line goes in after it, so that is the paragraph where the selection ends, not where it starts)
    const next = paraAt(this.text, this.focus);
    const split = this.t.paras[next - 1] ?? ps;
    const carry = soft && line;
    if ((soft && split.list) || !!this.t.paras[next]?.soft !== carry) {
      const paras = this.t.paras.slice();
      paras[next] = cleanPara({ ...paras[next], cont: soft && split.list ? true : paras[next]?.cont, soft: carry || undefined });
      this.t = { ...this.t, paras };
      this.lay = null;
      this.onChange('text');
    }
    this.onTyped('\n');
  }

  /**
   * Backspace (Ctrl: the word before). At the start of a list item it takes the bullet off
   * first, and at the start of an indented paragraph the indent, before joining paragraphs. At the
   * start of a line made with Shift+Enter it takes that line break out.
   */
  backspace(word = false): void {
    if (!this.collapsed) { this.replace(this.start, this.end, [], undefined, 'delete'); return; }
    const at = this.pastAnchors(this.focus, -1);
    const p0 = this.t.paras[0];
    if (at === 0 && !p0?.list && !((p0?.indent ?? 0) > 0) && !p0?.firstLine && !p0?.pageBreak && !p0?.colBreak) return;
    const text = this.text;
    const p = paraAt(text, at);
    if (paraRange(text, p).start === at) {
      const ps = this.t.paras[p] ?? {};
      // (a section break first: the text joins the section before)
      if (ps.section) { this.setParas(p, p, { section: undefined }, 'break'); return; }
      if (ps.pageBreak || ps.colBreak) { this.setParas(p, p, { pageBreak: undefined, colBreak: undefined }, 'break'); return; }
      if (!at || !(ps.cont || ps.soft)) {
        if (ps.list) { this.setParas(p, p, { list: undefined, level: undefined, cont: undefined }, 'list'); return; }
        if (ps.firstLine && ps.firstLine > 0) { this.setParas(p, p, { firstLine: undefined }, 'indent'); return; }
        // (a hanging indent goes with it: left on its own it would put the first line in the margin)
        if (ps.indent && ps.indent > 0) { this.setParas(p, p, { indent: undefined, ...((ps.firstLine ?? 0) < 0 ? { firstLine: undefined } : {}) }, 'indent'); return; }
      }
      if (!at) return;
    }
    const from = Math.max(0, word ? wordStart(text, at) : backspaceTo(text, at));
    this.keptLast = 0;
    this.replace(from, at, [], undefined, 'delete');
    // tracked: the deleted text stays, struck through, and the caret goes before it
    if (this.keptLast) this.setCaret(from);
  }

  /** Delete (Ctrl: the word after). */
  deleteForward(word = false): void {
    if (!this.collapsed) { this.replace(this.start, this.end, [], undefined, 'delete'); return; }
    const text = this.text;
    const at = this.pastAnchors(this.focus, 1);
    if (at >= text.length) return;
    const to = word ? wordEnd(text, at) : charAfter(text, at);
    this.keptLast = 0;
    this.replace(at, Math.min(text.length, to), [], undefined, 'delete');
    // tracked: the deleted text stays, struck through, and the caret goes past it
    if (this.keptLast) this.setCaret(at + this.keptLast);
  }

  // ------------------------------------------------------------------ the caret and selection

  /** Put the caret somewhere (Shift: stretch the selection there); a place from placeAt keeps the line it is on. */
  setCaret(place: number | Place, extend = false): void {
    const at = Math.max(0, Math.min(this.text.length, typeof place === 'number' ? place : place.offset));
    if (!extend) this.anchor = at;
    this.focus = at;
    this.upstream = typeof place !== 'number' && place.upstream;
    this.pending = null;
    this.goalX = null;
    this.onChange('selection');
  }

  select(anchor: number, focus: number): void {
    const n = this.text.length;
    this.anchor = Math.max(0, Math.min(n, anchor));
    this.focus = Math.max(0, Math.min(n, focus));
    this.upstream = false;
    this.pending = null;
    this.goalX = null;
    this.onChange('selection');
  }

  selectAll(): void { this.select(0, this.text.length); }

  /** The word at a place (double-click). */
  selectWord(at: number): void {
    const [a, b] = wordAt(this.text, at);
    this.select(a, b);
  }

  /** The paragraph at a place (triple-click). */
  selectParagraph(at: number): void {
    const text = this.text;
    const r = paraRange(text, paraAt(text, at));
    this.select(r.start, r.end);
  }

  /** The place nearest a point (relative to the text's origin). */
  offsetAt(x: number, y: number): number {
    return offsetAt(this.layout(), x, y);
  }

  /** The place nearest a point, with the line it is on (for setCaret: a click past the end of a line broken after a hyphen stays on it). */
  placeAt(x: number, y: number): Place {
    return placeAt(this.layout(), x, y);
  }

  /** Move the caret with the arrow keys, Home and End (Shift: stretch the selection). */
  move(how: Move, extend: boolean): void {
    const text = this.text;
    const n = text.length;
    if (!extend && !this.collapsed && (how === 'left' || how === 'right')) {
      // an arrow key on a selection goes to its start or end
      this.setCaret(how === 'left' ? this.start : this.end);
      return;
    }
    const at = this.focus;
    let to: number | Place = at;
    let keepGoal = false;
    switch (how) {
      case 'left': { const a = this.pastAnchors(at, -1); to = charBefore(text, a); break; }
      case 'right': { const a = this.pastAnchors(at, 1); to = charAfter(text, a); break; }
      case 'wordLeft': to = wordStart(text, at); break;
      case 'wordRight': to = nextWord(text, at); break;
      case 'textStart': to = 0; break;
      case 'textEnd': to = n; break;
      case 'lineStart':
      case 'lineEnd': {
        const lay = this.layout();
        const l = lay.lines[lineOf(lay, at, this.upstream)];
        // (End after a hyphen, slash or dash that a line breaks at: after it, on this line; before
        // the spaces a wrapped line ends with otherwise)
        const end = lineEndCaret(l);
        to = how === 'lineStart' ? l.start : { offset: end, upstream: !l.last && end === l.end && end > l.start };
        break;
      }
      case 'up':
      case 'down': {
        const lay = this.layout();
        const li = lineOf(lay, at, this.upstream);
        const goal = this.goalX ?? caretPos(lay, at, this.upstream).x;
        const target = li + (how === 'up' ? -1 : 1);
        to = target < 0 ? 0 : target >= lay.lines.length ? n : placeInLine(lay, target, goal);
        this.goalX = goal;
        keepGoal = true;
        break;
      }
    }
    const goal = this.goalX;
    this.setCaret(to, extend);
    if (keepGoal) this.goalX = goal;
  }

  // ------------------------------------------------------------------ styles

  /** Bold, italic and so on: on the selection, or for what is typed next. */
  toggle(key: rt.Toggle): void {
    if (this.collapsed) {
      this.pending = { ...this.pending, ...rt.togglePatch(this.typingStyle(), key, this.defaults) };
      this.onChange('selection');
      return;
    }
    this.commit('style', { ...this.t, runs: this.restyled(rt.toggleStyle(this.t.runs, this.start, this.end, key, this.defaults)) }, this.anchor, this.focus);
  }

  /** Home > Change Case: the selection (or the word at the caret) in another case. */
  changeCase(mode: rt.CaseMode): void {
    let a = this.start, b = this.end;
    if (a === b) [a, b] = wordAt(this.text, a);
    if (a === b) return;
    const runs = rt.changeCase(this.t.runs, a, b, mode);
    // nothing to change (no letters, or already in that case): no step of Undo
    const before = this.text, after = rt.plainText(runs);
    if (after === before) return;
    const who = this.track?.();
    if (!who) { this.commit('case', { ...this.t, runs }, this.anchor, this.focus); return; }
    // tracked: each stretch of letters that changed is marked deleted, with its new case inserted
    // after it, in one walk over the text (a long selection stays quick); text already marked
    // deleted, and objects, are left as they are, and text that is itself a tracked insertion
    // just takes the new case
    const same = after.length === before.length;
    const delRev = revText({ kind: 'del', ...who }), insRev = revText({ kind: 'ins', ...who });
    const out: TextRun[] = [];
    let at = 0, grow = 0, changed = false;
    for (const r of this.t.runs) {
      const len = r.text.length;
      const x = Math.max(a, at), y = Math.min(b, at + len);
      const rev = r.rev ? parseRev(r.rev) : null;
      if (y <= x || r.obj !== undefined || rev?.kind === 'del') { out.push(r); at += len; continue; }
      if (x > at) out.push({ ...r, text: r.text.slice(0, x - at) });
      const old = r.text.slice(x - at, y - at);
      // (a change of case that changes the length, ß to SS: the run's part on its own)
      const now = same ? after.slice(x, y) : rt.plainText(rt.changeCase([{ ...r, text: old }], 0, old.length, mode));
      if (now !== old) changed = true;
      if (rev?.kind === 'ins') { out.push({ ...r, text: now }); grow += now.length - old.length; }
      else if (!same) {
        if (now === old) out.push({ ...r, text: old });
        else { out.push({ ...r, text: old, rev: delRev }, { ...r, text: now, rev: insRev }); grow += now.length; }
      } else {
        // (by whole characters: half of one of two code units, marked on its own, could not be saved)
        const size = (k: number): number => ((old.codePointAt(k) ?? 0) > 0xffff ? 2 : 1);
        const unlike = (k: number): boolean => old.slice(k, k + size(k)) !== now.slice(k, k + size(k));
        for (let i = 0; i < old.length;) {
          let j = i;
          const differs = unlike(i);
          // bounded: each step takes at least one character of the run
          while (j < old.length && unlike(j) === differs) j += size(j);
          if (differs) { out.push({ ...r, text: old.slice(i, j), rev: delRev }, { ...r, text: now.slice(i, j), rev: insRev }); grow += j - i; }
          else out.push({ ...r, text: old.slice(i, j) });
          i = j;
        }
      }
      if (at + len > y) out.push({ ...r, text: r.text.slice(y - at) });
      at += len;
    }
    if (!changed) return;
    // the selection still covers the words, now with their old case before the new
    const moved = (x: number) => (x >= b ? x + grow : x);
    this.commit('case', { ...this.t, runs: rt.normalizeRuns(out) }, moved(this.anchor), moved(this.focus));
  }

  /** Clear Formatting: the selection back to plain text (or what is typed next, with nothing selected). */
  clearFormatting(): void {
    if (this.collapsed) {
      this.pending = rt.clearPatch(this.typingStyle());
      this.onChange('selection');
      return;
    }
    this.commit('style', { ...this.t, runs: this.restyled(rt.clearFormatting(this.t.runs, this.start, this.end)) }, this.anchor, this.focus);
  }

  /** Format Painter: the look of the selection (and of its paragraph, for a caret or whole paragraphs). */
  pickLook(): TextLook {
    const text = this.text;
    const look: TextLook = { run: runLook(this.currentStyle()) };
    if (picksParagraph(text, this.start, this.end)) look.para = paraLook(this.t.paras[paraAt(text, this.start)] ?? {});
    return look;
  }

  /** Format Painter: give the selection (or the word at the caret) a look picked up. False when there was nothing to paint. */
  paintLook(look: TextLook): boolean {
    const text = this.text;
    const [a, b] = paintRange(text, this.start, this.end);
    if (a === b && !look.para) return false;
    // while changes are tracked, the look the text had is kept as a formatting change
    const painted = paintRuns(this.t.runs, a, b, look.run);
    const who = this.track?.();
    const runs = who && trackingFormatting() && b > a ? trackFormatting(this.t.runs, painted, a, b, who) : painted;
    const t: RichText = { ...this.t, runs: sameRunsByValue(this.t.runs, runs) ? this.t.runs : runs };
    // (a text box's look gives its paragraph's only to whole paragraphs, not for a few words in one)
    if (look.para && (!look.ofObject || picksParagraph(text, this.start, this.end))) t.paras = paintParas(this.t.paras, ...this.parasIn(a, b), look.para);
    this.commit('Format Painter', t, this.anchor, this.focus);
    return true;
  }

  // ------------------------------------------------------------------ links

  /** The link the selection or caret is on (see links.linkAt). */
  linkHere(): LinkSpan | null {
    return linkAt(this.t.runs, this.start, this.end);
  }

  /** A link right-clicked at `place`: the caret goes into it, unless the click was in the selection, which stays for Cut, Copy and the rest. */
  linkClicked(span: LinkSpan, place: Place): void {
    if (this.collapsed || place.offset < this.start || place.offset > this.end) this.goIntoLink(span, place);
  }

  /**
   * The caret into the link right-clicked at `place`, as its Edit Link or Remove Link is run, so they act
   * on that one and not on others selected with it or elsewhere. A selection all inside it stays.
   */
  goIntoLink(span: LinkSpan, place: Place): void {
    if (!this.collapsed && this.start >= span.start && this.end <= span.end) return;
    const at = place.offset;
    // (past the whole of its first character: an emoji is two or more of the text's)
    this.setCaret(at > span.start && at <= span.end ? place : Math.max(Math.min(charAfter(this.text, span.start), span.end), Math.min(at, span.end)));
  }

  /**
   * Insert > Link: the selection (or the link the caret is in, when nothing is selected) links
   * to `link`, its text replaced by `text` when that is given and different. With nothing
   * selected and no link here, `text` (or the address) is typed at the caret as the link.
   */
  setLink(link: string, text?: string): void {
    let start = this.start, end = this.end;
    const here = this.collapsed ? this.linkHere() : null;
    if (here) { start = here.start; end = here.end; }
    // with Track Changes on, new or changed link text is a tracked insertion (and the old text a
    // tracked deletion), as typing it would be
    const who = this.track?.();
    const newText = start === end ? text || link.replace(/^mailto:/i, '') : text;
    // (compared with the text as it reads: a tracked deletion in it is not its text)
    const reads = start === end ? '' : rt.plainText(rt.sliceRuns(this.t.runs, start, end).filter((r) => !(r.rev && parseRev(r.rev)?.kind === 'del')));
    if (who && newText !== undefined && newText !== reads) {
      const style = start === end ? { ...this.typingStyle(), link: undefined } : rt.typingStyle(this.t.runs, start, end, {});
      const got = trackedReplace(this.t, start, end, newText ? [{ ...style, link, ...LINK_LOOK, text: newText }] : [], undefined, who);
      this.keptLast = got.kept;
      this.commit('link', got.t, start === end || this.collapsed ? got.caret : got.caret - newText.length, got.caret);
      return;
    }
    // (the text as it reads, asked for again: only the address changes, the tracked change kept)
    if (who && start !== end && text === reads) text = undefined;
    if (start === end) {
      const shown = text || link.replace(/^mailto:/i, '');
      const style = { ...this.typingStyle(), link: undefined };
      const runs = rt.replaceRange(this.t.runs, start, end, [{ ...style, text: shown }]);
      const got = setLinkRuns(runs, start, start + shown.length, link);
      const t: RichText = { ...this.t, runs: got.runs, paras: editParas(this.t.paras, this.text, start, end, shown) };
      this.commit('link', t, got.end);
      return;
    }
    const before = this.text;
    // (new words over the old: the ink anchored there stays)
    const anchors = text === undefined || text === before.slice(start, end) ? [] : this.anchorsIn(start, end);
    const got = setLinkRuns(this.t.runs, start, end, link, text);
    if (anchors.length ) { got.runs = rt.replaceRange(got.runs, start, start, anchors); got.end += anchors.length; }
    const inserted = rt.plainText(got.runs).slice(start, got.end);
    const t: RichText = { ...this.t, runs: got.runs, paras: text !== undefined ? editParas(this.t.paras, before, start, end, inserted) : this.t.paras };
    if (sameRunsByValue(this.t.runs, t.runs)) t.runs = this.t.runs;
    this.commit('link', t, this.collapsed ? got.end : start, got.end);
  }

  /** Link start..end to `link`, leaving the selection as it is (a link made as it is typed, so Undo puts the caret back where it was, not around the address). `level`: formula style comes off it, and with `lowered` figures of it set lower as those of a formula (Fe3O4@SiO2, before the rest was typed) go back on the line; an address wholly lowered stays so, and a raised reference mark against it stays raised. */
  linkRange(start: number, end: number, link: string, level = false, lowered = level): void {
    const got = setLinkRuns(this.t.runs, start, end, link);
    if (level) {
      const all = !lowered || rt.sliceRuns(got.runs, start, end).every((r) => r.sub);
      got.runs = rt.applyStyle(got.runs, start, end, { formula: undefined, ...(all ? {} : { sub: undefined }) });
    }
    this.commit('link', { ...this.t, runs: got.runs }, this.anchor, this.focus);
  }

  /** Remove Link: on the selection, or on the whole link the caret is in. */
  removeLink(): void {
    let start = this.start, end = this.end;
    if (this.collapsed) {
      const here = this.linkHere();
      if (!here) return;
      start = here.start; end = here.end;
    }
    const runs = removeLinkRuns(this.t.runs, start, end);
    this.commit('link', { ...this.t, runs: sameRunsByValue(this.t.runs, runs) ? this.t.runs : runs }, this.anchor, this.focus);
  }

  /** Size, font or colour: on the selection, or for what is typed next. */
  setStyle(patch: Partial<rt.RunStyle>): void {
    if (this.collapsed) {
      this.pending = { ...this.pending, ...patch };
      this.onChange('selection');
      return;
    }
    this.commit('style', { ...this.t, runs: this.restyled(rt.applyStyle(this.t.runs, this.start, this.end, patch)) }, this.anchor, this.focus);
  }

  /**
   * A change that depends on each run's own look (a size stepped up from the size it has): on
   * every run in the selection, as one step of Undo; with nothing selected, on what is typed next.
   * `range`: that stretch of the text instead of the selection, which stays where it is.
   */
  setStyleEach(patchOf: (style: rt.RunStyle) => Partial<rt.RunStyle>, range?: { start: number; end: number }): void {
    const { start, end } = range ?? this;
    if (!range && this.collapsed) { this.setStyle(patchOf(this.typingStyle())); return; }
    const edits: { start: number; end: number; patch: Partial<rt.RunStyle> }[] = [];
    let at = 0;
    for (const r of this.t.runs) {
      const a = Math.max(start, at), b = Math.min(end, at + r.text.length);
      if (b > a) edits.push({ start: a, end: b, patch: patchOf(rt.cleanStyle(r)) });
      at += r.text.length;
    }
    this.commit('style', { ...this.t, runs: this.restyled(rt.applyStyles(this.t.runs, edits), start, end) }, this.anchor, this.focus);
  }

  /**
   * The selection restyled: while changes are tracked, its look before is kept as a formatting
   * change. The runs as they were when it had that look already (so it makes no step of Undo).
   */
  private restyled(runs: TextRun[], start = this.start, end = this.end): TextRun[] {
    const who = this.track?.();
    const out = who && trackingFormatting() ? trackFormatting(this.t.runs, runs, start, end, who) : runs;
    return sameRunsByValue(this.t.runs, out) ? this.t.runs : out;
  }

  /** Change the selected paragraphs' formatting (one undo step); a page or column break goes before the lines the selection is in only, not before each line of their paragraphs. */
  setSelectedParas(patch: Partial<ParaStyle>, kind = 'para'): void {
    const [a, b] = this.wholeSelected(), [first, last] = this.selectedParas();
    const { pageBreak: _page, colBreak: _col, ...rest } = patch;
    this.setEachPara(a, b, (_p, i) => (i < first || i > last ? rest : patch), kind);
  }

  /** Change the paragraphs from `first` to `last`. */
  setParas(first: number, last: number, patch: Partial<ParaStyle>, kind: string | null): boolean {
    const paras = fitParas(this.t.paras, paraCount(this.text)).map((p, i) => (i < first || i > last ? p : cleanPara({ ...p, ...patch })));
    return this.commit(kind, { ...this.t, paras }, this.anchor, this.focus);
  }

  /** Change each of the paragraphs from `first` to `last` by its own patch, in one change (one relayout, one step to undo). */
  setEachPara(first: number, last: number, patch: (p: ParaStyle, i: number) => Partial<ParaStyle>, kind: string | null): void {
    const paras = fitParas(this.t.paras, paraCount(this.text)).map((p, i) => (i < first || i > last ? p : cleanPara({ ...p, ...patch(p, i) })));
    this.commit(kind, { ...this.t, paras }, this.anchor, this.focus);
  }

  /**
   * Line up the selected paragraphs. When that is all of them, the whole text is lined up that
   * way (which is also what ChemDraw can show); otherwise just those paragraphs.
   */
  align(j: Justify): void {
    const n = paraCount(this.text);
    const [a, b] = this.wholeSelected();
    let paras = fitParas(this.t.paras, n);
    let justify = this.t.justify;
    if (a === 0 && b === n - 1) {
      justify = j;
      paras = paras.map((p) => cleanPara({ ...p, align: undefined }));
    } else {
      paras = paras.map((p, i) => (i < a || i > b ? p : cleanPara({ ...p, align: j === justify ? undefined : j })));
      // every paragraph lined up the same way is the same as lining up the whole text
      const aligns = new Set(paras.map((p) => p.align ?? justify));
      if (aligns.size === 1) { justify = [...aligns][0]; paras = paras.map((p) => cleanPara({ ...p, align: undefined })); }
    }
    this.commit('align', { ...this.t, justify, paras }, this.anchor, this.focus);
  }

  /** The paragraphs from `a` to `b`, out to the whole of the items their Shift+Enter lines are in. */
  private wholeItems(of: [number, number]): [number, number] {
    return wholeItems(fitParas(this.t.paras, paraCount(this.text)), of);
  }

  /** Bullets or numbers on the selected paragraphs; off again if they all have them already. */
  list(kind: 'bullet' | 'number'): void {
    const [a, b] = this.wholeItems(this.selectedParas());
    this.setItems(listPatch(fitParas(this.t.paras, paraCount(this.text)).slice(a, b + 1), kind));
  }

  /** Make the selected paragraphs (or those from `of[0]` to `of[1]`) list items (`patch`: their bullet or numbering); a Shift+Enter line stays a line of the item above it. */
  setItems(patch: Partial<ParaStyle>, of: [number, number] = this.selectedParas()): void {
    const [a, b] = this.wholeItems(of);
    const each = itemPatches(fitParas(this.t.paras, paraCount(this.text)).slice(a, b + 1), patch);
    this.setEachPara(a, b, (_p, i) => each[i - a], 'list');
  }

  /** Tab and Shift+Tab: a list item goes a level deeper or back out; other paragraphs indent. `room`: which of the selected ones can (the first is 0). */
  indent(delta: 1 | -1, room: (i: number) => boolean = () => true): void {
    // (the lines Shift+Enter made in a paragraph go with it, by the room of the nearest one selected)
    const [a, b] = this.wholeSelected(), [first, last] = this.selectedParas();
    let changed = false;
    const paras = fitParas(this.t.paras, paraCount(this.text)).map((p, i) => {
      if (i < a || i > b || !room(Math.min(last, Math.max(first, i)) - first)) return p;
      const next = cleanPara({ ...p, ...indentPatch(p, delta, this.indentStep) });
      changed ||= (['indent', 'level', 'firstLine'] as const).some((k) => (p[k] ?? 0) !== (next[k] ?? 0));
      return next;
    });
    // (no indent to take off, or the deepest level already: no step of Undo, and Redo stays)
    if (!changed) return;
    this.commit('indent', { ...this.t, paras }, this.anchor, this.focus);
  }

  /** Space before and after the selected paragraphs (points). */
  paraSpacing(patch: { spaceBefore?: number; spaceAfter?: number }): void {
    const [a, b] = this.wholeSelected();
    this.setParas(a, b, patch, 'spacing');
  }

  /** Line spacing for the whole text, as a multiple of single spacing. */
  lineSpacing(v: number): void {
    const t = { ...this.t, lineSpacing: v > 0 && Math.abs(v - 1) > 1e-6 ? v : undefined };
    delete t.lineHeight;
    this.commit('spacing', t, this.anchor, this.focus);
  }

  /**
   * The width lines wrap to (undefined: lines only break where Enter was pressed). While a
   * handle is dragged, only the first change starts an undo step (`record` false after that).
   */
  setWrap(w: number | undefined, record = true): void {
    const t = { ...this.t, wrap: w !== undefined ? Math.max(4, w) : undefined };
    if (t.wrap !== undefined) delete t.width;
    else delete t.wrap;
    this.commit(record ? 'wrap' : null, t, this.anchor, this.focus);
  }

  // ------------------------------------------------------------------ chemistry fixes

  private lookCache: { t: RichText; looks: CharLook[] } | null = null;

  /** How each character looks: its position (formula style worked out) and italics. */
  /** The looks of the characters from `from` up to `to` (a few words, without going through the whole text). */
  looksBetween(from: number, to: number): CharLook[] {
    if (this.lookCache?.t === this.t) return this.lookCache.looks.slice(from, to);
    const out: CharLook[] = [], partsOf = rt.formulaReader(this.t.runs);
    let at = 0;
    for (const [k, r] of this.t.runs.entries()) {
      const n = r.text.length;
      if (at + n > from && at < to) {
        const italic = !!r.italic;
        const parts = r.formula && !r.sub && !r.sup ? partsOf(k) : null;
        const pos: CharLook['pos'][] = [];
        if (parts) for (const p of parts) for (let i = 0; i < p.text.length; i++) pos.push(p.pos);
        for (let i = Math.max(0, from - at); i < Math.min(n, to - at); i++) out.push({ pos: r.sub ? 'sub' : r.sup ? 'sup' : parts ? pos[i] : 'base', italic });
      }
      at += n;
      if (at >= to) break;
    }
    return out;
  }

  looks(): CharLook[] {
    if (this.lookCache?.t === this.t) return this.lookCache.looks;
    const looks = charLooks(this.t.runs);
    this.lookCache = { t: this.t, looks };
    return looks;
  }

  /**
   * Make changes found by the chemistry rules (subscripts, superscripts, italics, replaced
   * text) as one undo step, keeping the caret where it was in the text. False when it was refused (commit).
   */
  fix(edits: FixEdit[], kind = 'format'): boolean {
    if (!edits.length) return true;
    let paras = this.t.paras;
    const styled: { start: number; end: number; patch: Partial<rt.RunStyle> }[] = [];
    for (const e of edits) {
      const patch: Partial<rt.RunStyle> = {};
      if (e.pos) Object.assign(patch, { sub: e.pos === 'sub' || undefined, sup: e.pos === 'sup' || undefined, formula: undefined });
      if (e.italic !== undefined) patch.italic = e.italic || undefined;
      if (e.bold !== undefined) patch.bold = e.bold || undefined;
      if (Object.keys(patch).length && e.end > e.start) styled.push({ start: e.start, end: e.end, patch });
    }
    let runs = rt.applyStyles(this.t.runs, styled);
    // (nothing changed, the look was already there: no step of Undo that does nothing)
    if (!edits.some((e) => e.text !== undefined) && sameRunsByValue(this.t.runs, runs)) return true;
    let anchor = this.anchor, focus = this.focus, typedTo = this.typedTo;
    const moved = (at: number, e: FixEdit, len: number) => (at >= e.end ? at + len - (e.end - e.start) : at > e.start ? e.start + len : at);
    const who = this.track?.();
    if (who && trackingFormatting() && styled.length) {
      // (tracked like formatting by hand: the places in order and apart, as trackFormattingIn takes them)
      const places: [number, number][] = [];
      for (const e of [...styled].sort((a, b) => a.start - b.start)) {
        const last = places[places.length - 1];
        if (last && e.start <= last[1]) last[1] = Math.max(last[1], e.end);
        else places.push([e.start, e.end]);
      }
      runs = trackFormattingIn(this.t.runs, runs, places, who);
    }
    let words = edits.filter((x) => x.text !== undefined).sort((a, b) => b.start - a.start);
    // (ink anchored in a word changed with changes tracked stays, as it does without: not marked deleted with the word)
    const inkIn = new Set(who ? words.flatMap((e) => this.anchorsIn(e.start, e.end, runs)).filter((r) => !r.rev).map((r) => r.obj) : []);
    // (many words changed with changes tracked, as Change All does: in one pass, not one over the whole text for each)
    if (who && words.length > 1) {
      const text = rt.plainText(runs);
      const asc = [...words].reverse();
      if (asc.every((e, i) => e.start >= 0 && e.end > e.start && e.end <= text.length && (!i || asc[i - 1].end <= e.start) && !e.text!.includes('\n') && !text.slice(e.start, e.end).includes('\n'))) {
        const got = trackedReplaceAll(runs, asc.map((e) => ({ start: e.start, end: e.end, text: (was) => [{ ...rt.typingStyle(was, 0, e.end - e.start, this.defaults), text: e.text! }] })), who);
        const shift = (at: number): number => {
          // (the last place that starts before it)
          let lo = 0, hi = asc.length;
          while (lo < hi) { const m = (lo + hi) >> 1; if (asc[m].start < at) lo = m + 1; else hi = m; }
          if (!lo) return at;
          const e = asc[lo - 1];
          return got.carets[lo - 1] + Math.max(0, at - e.end);
        };
        anchor = shift(anchor);
        focus = shift(focus);
        runs = got.runs;
        paras = fitParas(paras, paraCount(text));
        words = [];
      }
    }
    for (const e of words) {
      const text = rt.plainText(runs);
      const style = rt.typingStyle(runs, e.start, e.end, this.defaults);
      if (who) {
        // tracked: what was there is marked deleted (or just goes, if it was typed while tracking) and the fix inserted
        const got = trackedReplace({ ...this.t, runs, paras }, e.start, e.end, [{ ...style, text: e.text! }], undefined, who);
        const delta = rt.plainText(got.t.runs).length - text.length;
        const shift = (at: number) => (at >= e.end ? at + delta : at > e.start ? got.caret : at);
        runs = got.t.runs;
        paras = got.t.paras;
        anchor = shift(anchor);
        focus = shift(focus);
        typedTo = shift(typedTo);
        continue;
      }
      paras = editParas(paras, text, e.start, e.end, e.text!);
      const stay = this.anchorsIn(e.start, e.end, runs);
      runs = rt.replaceRange(runs, e.start, e.end, [...stay, { ...style, text: e.text! }]);
      anchor = moved(anchor, e, stay.length + e.text!.length);
      focus = moved(focus, e, stay.length + e.text!.length);
      typedTo = moved(typedTo, e, stay.length + e.text!.length);
    }
    if (inkIn.size) runs = runs.map((r) => (r.rev && r.obj !== undefined && inkIn.has(r.obj) ? { ...r, rev: undefined } : r));
    // (Undo of this change leaves the word as typed: it is not changed again when the box is closed)
    const was = this.t, before = this.typedTo;
    this.typedTo = -1;
    const made = this.commit(kind, { ...this.t, runs, paras }, anchor, focus);
    this.typedTo = this.t === was ? before : typedTo;
    return made;
  }

  // ------------------------------------------------------------------ undo

  undo(): void { this.restore(this.undoStack, this.redoStack); }
  redo(): void { this.restore(this.redoStack, this.undoStack); }

  /** The last step of Undo, to know it again later (dropStep). */
  get lastStep(): object | undefined { return this.undoStack[this.undoStack.length - 1]; }
  /** Mark the last step of Undo: the guard is told when it is undone or redone. */
  markStep(): void { const s = this.undoStack[this.undoStack.length - 1]; if (s) s.special = true; }
  /** The step Redo would bring back next, to know it again later. */
  get nextRedo(): object | undefined { return this.redoStack[this.redoStack.length - 1]; }

  /**
   * Take back the last step of Undo when it is `step` and changed nothing after all (`same`: the
   * text before it is like the text now), as if it had never been made. `redo`: a text for Redo
   * to bring back instead. True when the step was taken back.
   */
  dropStep(step: object | undefined, same: (before: RichText) => boolean, redo?: RichText): boolean {
    const s = this.undoStack[this.undoStack.length - 1];
    if (!s || s !== step || !same(s.t)) return false;
    this.undoStack.pop();
    this.lastKind = { kind: '', time: 0, at: -1 };
    if (redo) this.redoStack.push({ t: redo, anchor: this.anchor, focus: this.focus, upstream: this.upstream });
    return true;
  }

  /** The text, the selection and the steps of Undo and Redo as they are now, for goBack. */
  mark(): EditMark {
    return { t: this.t, anchor: this.anchor, focus: this.focus, upstream: this.upstream, pending: this.pending, held: this.held, lastKind: { ...this.lastKind }, joined: !!this.joined?.done, undo: [...this.undoStack], redo: [...this.redoStack] };
  }

  /**
   * Back to how all was at `m`, as if nothing had been done since: for a change of several parts
   * turned away partway, whose first parts must not stay. The guard isn't asked: nothing new is made.
   */
  goBack(m: EditMark): void {
    this.t = m.t;
    this.anchor = m.anchor;
    this.focus = m.focus;
    this.upstream = m.upstream;
    this.pending = m.pending;
    this.held = m.held;
    this.lastKind = { ...m.lastKind };
    if (this.joined) this.joined.done = m.joined;
    this.undoStack = [...m.undo];
    this.redoStack = [...m.redo];
    this.goalX = null;
    this.lay = null;
    this.onChange('text');
  }

  /**
   * Undo here goes back to `t` (the text before the last change) and no further: what was done
   * before it is taken back another way (a document's box, whose document has a step in between).
   */
  undoOnlyTo(t: RichText): void {
    const last = this.undoStack[this.undoStack.length - 1];
    const n = rt.plainText(t.runs).length;
    const at = Math.max(0, Math.min(n, this.focus - (this.text.length - n)));
    this.undoStack = [last?.t === t ? last : { t, anchor: at, focus: at, upstream: false }];
  }

  /** The furthest text Redo would bring back (before any of it is redone), if any. */
  get redoneText(): RichText | undefined { return this.redoStack[0]?.t; }

  private restore(from: Snap[], to: Snap[]): void {
    this.held = null;
    const s = from.pop();
    if (!s) return;
    if (this.guard && !this.guard(this.t, s.t, s.special)) { from.push(s); this.refused(); return; }
    to.push({ ...this.snap(), special: s.special });
    this.t = s.t;
    this.anchor = s.anchor;
    this.focus = s.focus;
    this.upstream = !!s.upstream;
    this.typedTo = s.typedTo ?? -1;
    this.lastKind = { kind: '', time: 0, at: -1 };
    this.pending = null;
    this.goalX = null;
    this.lay = null;
    this.onChange('text');
  }

  // ------------------------------------------------------------------ input methods

  compositionStart(): void {
    // a selection is not deleted here: the confirmed text replaces it in one step (Undo puts both back at once)
    this.composing = '';
  }

  compositionUpdate(text: string): void {
    this.composing = text;
    this.lay = null;
    this.onChange('selection');
  }

  compositionEnd(text: string): void {
    this.composing = null;
    this.lay = null;
    if (text) this.type(text);
    else this.onChange('selection');
  }

  // ------------------------------------------------------------------ copying

  /** The selected text with the styles of the paragraphs it touches. */
  selected(): { runs: TextRun[]; paras: ParaStyle[] } {
    // (one style for each line break in it and one more, also for a paragraph it only reaches the start of)
    const text = this.text;
    const a = paraAt(text, this.start), b = paraAt(text, this.end);
    return {
      runs: rt.sliceRuns(this.t.runs, this.start, this.end),
      paras: copiedParas(fitParas(this.t.paras, paraCount(this.text)).slice(a, b + 1), text, this.start, this.end),
    };
  }
}

// ------------------------------------------------------------------ words

/** Start of the word before a place (Ctrl+Left, Ctrl+Backspace): back over spaces, then the word. */
export function wordStart(text: string, at: number): number {
  let i = at;
  while (i > 0 && !isWordChar(text, i - 1) && text[i - 1] !== '\n') i--;
  if (i === at && text[i - 1] === '\n') return i - 1;
  while (i > 0 && isWordChar(text, i - 1)) i--;
  return i;
}

/** End of the word after a place (Ctrl+Delete): the word, then the spaces after it. */
export function wordEnd(text: string, at: number): number {
  let i = at;
  if (text[i] === '\n') return i + 1;
  while (i < text.length && isWordChar(text, i)) i++;
  if (i === at) while (i < text.length && !isWordChar(text, i) && text[i] !== '\n' && text[i] !== ' ') i++;
  while (i < text.length && text[i] === ' ') i++;
  return i;
}

/** Start of the next word (Ctrl+Right), as on Windows. */
export function nextWord(text: string, at: number): number {
  return wordEnd(text, at);
}

/** Whether two lists of runs are the same, run for run and look for look. */
function sameRunsByValue(a: readonly TextRun[], b: readonly TextRun[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i] as unknown as Record<string, unknown>, y = b[i] as unknown as Record<string, unknown>;
    const kx = Object.keys(x);
    if (kx.length !== Object.keys(y).length || kx.some((k) => x[k] !== y[k])) return false;
  }
  return true;
}

/**
 * Whether a changed text is the same as it was: only its paragraph styles, objects or settings
 * made afresh with the same values (the runs themselves are compared as they are, not by value:
 * comparing them would cost time on every key press in a long document).
 */
export function sameText(a: RichText, b: RichText): boolean {
  if (a === b) return true;
  if (a.runs !== b.runs) return false;
  const x = a as unknown as Record<string, unknown>, y = b as unknown as Record<string, unknown>;
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) {
    const u = x[k], v = y[k];
    if (u === v) continue;
    if (k === 'runs') return false;
    if (k === 'paras' && Array.isArray(u) && Array.isArray(v)) {
      if (u.length !== v.length) return false;
      for (let i = 0; i < u.length; i++) if (u[i] !== v[i] && JSON.stringify(u[i]) !== JSON.stringify(v[i])) return false;
      continue;
    }
    if (k === 'objects' && u && v && typeof u === 'object' && typeof v === 'object') {
      const p = u as Record<string, unknown>, q = v as Record<string, unknown>;
      const pk = Object.keys(p);
      if (pk.length !== Object.keys(q).length || pk.some((id) => p[id] !== q[id])) return false;
      continue;
    }
    if (JSON.stringify(u) !== JSON.stringify(v)) return false;
  }
  return true;
}
