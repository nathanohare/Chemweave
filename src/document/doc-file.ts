// An open document: its text with the editing (caret, selection, Undo) and its layout on pages.
// The workspace keeps one for each document tab, so switching tabs keeps each document's
// Undo history and place.

import { caretPos, type Measure, type TextFrame } from '../text/layout';
import { TextEditing, type ChangeKind, type EditMark, type RichText } from '../text/editing';
import { documentMeasure } from '../text/font-measure';
import { isInkObject } from './ink-objects';
import { cellMargins } from './table-styles';
import { DocLayouter, boxTextTop, movedLayout, showsPages, type DocLayout } from './doc-layout';
import { goneInView, hasChangesAnywhere, reviewAuthor, revisionDate, type ReviewView } from './revisions';
import { setPart } from '../table';
import { FigurePictures } from './figures';
import { BOX_PAD, fieldTexts, innerObjects, newDocument, objectOffsets, ownParagraph, nextObjectId, noteStyle, runStyleOf, styleOf, type DocObject, type DocText, type HfKey } from './document';
import { bodyAsZones, hfKeyFor, plainLook, zonesAsBody } from './hf-bodies';
import { bibliographies } from './references';
import { changeSection, sectionsOf } from './sections';
import { allowedEdit } from './protect';
import { pageOfPlace, placeInside, withParas, type InnerPages, type PageOf } from './inner-objects';
import { needsPages } from './fields';
import type { ParaStyle, TextRun } from '../model';
import { storedParas } from '../text/paragraphs';
import { PRINT_VIEW, continuous, firstLinesOnly, hiddenParas, screenText, type ScreenView } from './doc-views';
import * as rt from '../richtext';

let screenMeasure: Measure = (t, s) => t.length * s * 0.5;

/** How fonts without published widths are measured (the app sets this to the screen's fonts). */
export function setScreenMeasure(m: Measure): void {
  screenMeasure = m;
}

/** Text widths for documents: published widths for Times New Roman, Arial and Courier New, the screen's for other fonts. */
export const docMeasure: Measure = documentMeasure((t, s, f, st) => screenMeasure(t, s, f, st));

/** Pictures of every document's drawings (shared, so a drawing pasted into two documents is drawn once). */
export const figures = new FigurePictures();

/** Indent added by Tab outside a list, as Word's Increase Indent (half an inch). */
const INDENT = 36;

/** Each paragraph's page number as last laid out, by document (for the contents' page numbers in Word files). */
export const paragraphPages = new WeakMap<DocText, string[]>();
/** How many pages each document was last laid out in (for the number of pages a Word file's fields show). */
export const pageTotals = new WeakMap<DocText, number>();
/** The markup view each document was last laid out in. */
const reviewViews = new WeakMap<DocText, ReviewView>();
/**
 * Which text the markup view a document was last laid out in leaves out, so a saved file's numbers are those shown: deleted text only.
 * None when nothing is tracked, and none in Original: the file holds the insertions that view hides as live text, which needs numbers of its own.
 */
export function goneAsShown(t: DocText): ((r: TextRun) => boolean) | undefined {
  const v = reviewViews.get(t);
  return v && v.mode !== 'original' && hasChangesAnywhere(t) ? (r) => goneInView(r, v) : undefined;
}
/** Each endnote's page number as last laid out, by document (for the pages of the index entries and citations in it). */
export const endnotePages = new WeakMap<DocText, Map<number, string>>();
/** The pages of each document's table rows and text boxes as last laid out (for a Word file's page references to a bookmark in one). */
export const innerPages = new WeakMap<DocText, InnerPages>();

/**
 * A text box, note or table cell being typed into: its own editing, the object it makes of the
 * box's text, and the step of the document's Undo its changes went into (once recorded).
 */
interface Box {
  id: number;
  cell?: { r: number; c: number };
  /** A header or footer being typed into on its page (Word's header and footer editing): `id` is -1. */
  hf?: HfPlace;
  ed: TextEditing;
  recorded: boolean;
  /** The document with the box's text as `x` (null when the box has gone). */
  made: (x: { runs: TextRun[]; paras: ParaStyle[] }) => DocText | null;
  /** The box's text as the session started. */
  start: RichText;
  /** The step of the document's Undo the last change went into, and the session's first one. */
  step?: object;
  first?: object;
  /** The box's text after the last change recorded. */
  last?: RichText;
  /** The next change goes in the step just made, whatever it is (joinBox). */
  joining?: boolean;
  /** A header or footer: the document before it was typed into. */
  before?: DocText;
  /** A header or footer opened again after a change made while it was typed into: Undo takes back that change, not only this opening. */
  again?: boolean;
}

/** A header or footer on a page: its page, header or footer, which of the section's, and the section it belongs to (a section linked to the one before shows that one's). */
export interface HfPlace { page: number; kind: 'header' | 'footer'; key: HfKey; section: number }

export class DocFile {
  readonly ed: TextEditing;
  readonly layouter: DocLayouter;
  /** Changes made (for the unsaved mark). */
  edits = 0;
  /** Called after every change to the text or the selection. */
  listener: (kind: ChangeKind) => void = () => {};
  /** Called when a change is turned away because the document is protected (Review > Restrict Editing). */
  onRefused: () => void = () => {};
  private memo: { frame: TextFrame; view: ScreenView; lay: DocLayout } | null = null;
  /** Print Layout's pages while another view shows (for printing, PDFs and the contents' page numbers). */
  private printer: { layouter: DocLayouter; memo: { t: DocText; lay: DocLayout } | null } | null = null;
  /**
   * Each paragraph's page number and the number of pages, as last laid out on pages, and the text
   * they are of: what the views without pages show in a contents, an index or a page field.
   */
  private numbers: { t: DocText; numbers: string[]; count: number; ends: Map<number, string>; inner: InnerPages } | null = null;
  /** Lays the pages out in another markup view than the screen's, for File > Print. */
  private markupPrinter: DocLayouter | null = null;
  /** How the document is shown (View > Views): Print Layout unless another view is chosen. */
  private shown: ScreenView = PRINT_VIEW;
  /**
   * The text box or table cell being typed into, if any: its own editing, whose changes go back
   * into the document.
   */
  box: Box | null = null;

  /** figures.loadTick when this document was made: one laid out before it is first shown is checked against it (DocMode.show). */
  readonly figuresTick = figures.loadTick;

  constructor(t: DocText = newDocument()) {
    this.layouter = new DocLayouter({ measure: docMeasure, drawingSize: (c, s) => figures.size(c, s) });
    this.ed = new TextEditing(t, runStyleOf(styleOf(t, t.paras[0])), docMeasure, t.styles.Normal?.size ?? 11);
    this.ed.anchor = this.ed.focus = 0;
    this.ed.layoutWith = (frame) => this.layoutOf(frame).text;
    this.ed.emptyParaStyle = (p) => runStyleOf(styleOf(this.t, this.t.paras[p]));
    // Review > Track Changes: edits to the text are marked with who made them and when
    this.ed.track = () => (this.t.track ? { author: reviewAuthor() || 'Author', date: revisionDate() } : null);
    this.ed.indentStep = INDENT;
    this.ed.isAnchor = (r) => r.obj !== undefined && isInkObject(this.t.objects[r.obj]);
    this.ed.alone = () => ownParagraph(this.t);
    // Review > Restrict Editing: only the changes the protection allows
    // (`back`: Undo or Redo)
    this.ed.guard = (before, after, back) => allowedEdit(before as DocText, after as DocText, this.zoteros || (!!back && (this.byZotero.has(before) || this.byZotero.has(after))));
    this.ed.refused = () => this.onRefused();
    this.ed.onChange = (kind) => {
      // (a cell, box or note typed into may have moved, whatever changed)
      if (kind === 'text') { if (!this.quiet) this.edits++; this.box?.ed.relayout(); }
      this.listener(kind);
    };
  }

  /** While set: a change that isn't the person's (quietly), so the document isn't marked as changed for it. */
  private quiet = false;

  /** Put a text in place without it counting as a change made: a header opened to type into, or closed as it was. */
  private quietly(t: DocText, kind: string | null): void {
    this.quiet = true;
    try { this.ed.update(t, kind); } finally { this.quiet = false; }
  }

  /** How tracked changes show (Review > Display for Review), on the screen and when printed. */
  get review(): ReviewView {
    return this.layouter.review;
  }
  set review(v: ReviewView) {
    this.layouter.review = v;
    if (this.printer) { this.printer.layouter.review = v; this.printer.memo = null; }
    this.numbers = null;
    this.memo = null;
    this.relayoutEditing();
  }

  /** The text's layout forgotten, and that of the box, note or cell being typed into (its caret is where the page now has it). */
  private relayoutEditing(): void {
    this.ed.relayout();
    this.box?.ed.relayout();
  }

  /** Which text the markup view shown leaves out, for numbers given to people as the page shows them (none when nothing is tracked). */
  get gone(): ((r: TextRun) => boolean) | undefined {
    const v = this.review;
    return hasChangesAnywhere(this.t) ? (r) => goneInView(r, v) : undefined;
  }

  /** Where typing and the text buttons go: the text box being typed into, or the document. */
  get textEd(): TextEditing {
    return this.box?.ed ?? this.ed;
  }

  /**
   * Start typing into a text box. Its text is edited on its own (its caret and selection, laid
   * out where the box is on its page), and each change goes back into the document, all of
   * one session as one step of the document's Undo.
   */
  editBox(id: number): TextEditing | null {
    const cur0 = this.t.objects[id];
    if (cur0?.kind === 'note') return this.editNote(id);
    if (cur0?.kind !== 'textbox') return null;
    if (this.box?.id === id) return this.box.ed;
    if (this.box) this.endBox();
    const o = this.t.objects[id];
    if (o?.kind !== 'textbox') return null;
    const N = styleOf(this.t, {});
    const ed = new TextEditing({ runs: o.runs, paras: o.paras ?? [], justify: 'left', wrap: o.w - 2 * BOX_PAD.x }, runStyleOf(N), docMeasure, N.size);
    ed.anchor = ed.focus = ed.text.length;
    ed.layoutWith = (frame) => {
      const cur = this.t.objects[id];
      const docLay = this.layout();
      const lay = this.layouter.boxText(this.t, frame.runs, frame.paras, cur?.kind === 'textbox' ? cur.w : o.w, docLay.fields, docLay.maths, docLay.sizes);
      const at = docLay.objects.find((x) => x.id === id);
      // the same top as the painter: a shape's text sits in its middle (boxTextTop)
      return at ? movedLayout(lay, at.x + BOX_PAD.x, boxTextTop(cur?.kind === 'textbox' ? cur : o, at, lay)) : lay;
    };
    // tracked like the document's own text, and protected with it
    ed.track = this.ed.track;
    const made = this.withObject(id, (cur, x) => (cur?.kind === 'textbox' ? { ...cur, runs: x.runs, paras: storedParas(x.paras) } : null));
    this.guardBox(ed, made);
    const box: Box = { id, ed, recorded: false, made, start: ed.t };
    ed.onChange = (kind) => {
      if (kind === 'text') {
        const t = made(ed.t);
        if (t) this.record(box, t, 'Edit Text Box');
        ed.relayout();
      }
      this.listener(kind);
    };
    this.box = box;
    return ed;
  }

  /**
   * Start typing into a footnote or endnote, as editBox does for a text box: its text laid out
   * where the note is (at the foot of its page, or after the text), every change going back into it.
   */
  editNote(id: number): TextEditing | null {
    const cur0 = this.t.objects[id];
    if (cur0?.kind !== 'note') return null;
    if (this.box?.id === id) return this.box.ed;
    if (this.box) this.endBox();
    const o = this.t.objects[id];
    if (o?.kind !== 'note') return null;
    const st = noteStyle(this.t);
    const ed = new TextEditing({ runs: o.runs, paras: o.paras ?? [], justify: 'left', wrap: 100 }, runStyleOf(st), docMeasure, st.size);
    ed.anchor = ed.focus = ed.text.length;
    ed.layoutWith = (frame) => {
      const lay = this.layout();
      const at = lay.notes.get(id);
      const nl = this.layouter.noteText(this.t, frame.runs, frame.paras, lay.fields.get(id) ?? '', at?.w ?? lay.textW, lay.fields, lay.maths, lay.sizes);
      return at ? movedLayout(nl, at.x, at.y - nl.box.y1) : nl;
    };
    // tracked like the document's own text, and protected with it
    ed.track = this.ed.track;
    const made = this.withObject(id, (cur, x) => (cur?.kind === 'note' ? { ...cur, runs: x.runs, paras: storedParas(x.paras) } : null));
    this.guardBox(ed, made);
    const box: Box = { id, ed, recorded: false, made, start: ed.t };
    ed.onChange = (kind) => {
      if (kind === 'text') {
        const t = made(ed.t);
        const cur = this.t.objects[id];
        if (t) this.record(box, t, cur?.kind === 'note' && cur.end ? 'Edit Endnote' : 'Edit Footnote');
        ed.relayout();
      }
      this.listener(kind);
    };
    this.box = box;
    return ed;
  }

  /**
   * Start typing into a cell of a table in the text, as editBox does for a text box: the cell's
   * text laid out where the cell is, every change going back into the table.
   */
  editCell(id: number, r: number, c: number): TextEditing | null {
    const cur0 = this.t.objects[id];
    if (cur0?.kind !== 'table') return null;
    if (!cur0.table.rows[r]?.[c]) return null;
    if (this.box?.id === id && this.box.cell?.r === r && this.box.cell.c === c) return this.box.ed;
    if (this.box) this.endBox();
    const o = this.t.objects[id];
    if (o?.kind !== 'table') return null;
    const cell = o.table.rows[r]?.[c];
    if (!cell) return null;
    const N = styleOf(this.t, {});
    const ed = new TextEditing({ runs: cell.runs, paras: cell.paras ?? [], justify: 'left', wrap: 100 }, runStyleOf(N), docMeasure, N.size);
    ed.anchor = ed.focus = ed.text.length;
    ed.layoutWith = (frame) => {
      const cur = this.t.objects[id];
      const lay = this.layout();
      const tb = lay.tables.get(id);
      const tab = cur?.kind === 'table' ? cur.table : o.table;
      const cl = this.layouter.cellNow(tab, r, c, frame.runs, frame.paras) ?? tb?.cells[r]?.[c];
      const at = tb?.rows[r];
      if (!cl) return this.layouter.boxText(this.t, frame.runs, frame.paras, 100, lay.fields, lay.maths);
      // (the margins the page draws it with: the row's top line adds its width)
      const m = tb?.pads[r]?.[c] ?? cellMargins(tab, r, c);
      return at && tb ? movedLayout(cl, at.x + tb.xs[c] + m.left, at.y + m.top + (tb.drop[r]?.[c] ?? 0) - cl.box.y1) : cl;
    };
    ed.alone = () => ownParagraph({ runs: ed.t.runs, objects: this.t.objects });
    // tracked like the document's own text, and protected with it
    ed.track = this.ed.track;
    const made = this.withObject(id, (cur, x) => (cur?.kind === 'table' && cur.table.rows[r]?.[c] ? { ...cur, table: setPart(cur.table, { r, c }, { runs: x.runs, paras: storedParas(x.paras) }) } : null));
    this.guardBox(ed, made);
    const box: Box = { id, cell: { r, c }, ed, recorded: false, made, start: ed.t };
    ed.onChange = (kind) => {
      if (kind === 'text') {
        const t = made(ed.t);
        if (t) this.record(box, t, 'Edit Table');
        ed.relayout();
      }
      this.listener(kind);
    };
    this.box = box;
    return ed;
  }

  /** The document's text, steps of Undo and Redo and count of changes as they are now, for goBack. */
  mark(): { ed: EditMark; edits: number } {
    return { ed: this.ed.mark(), edits: this.edits };
  }

  /** Back to `m`, as if nothing had been done since: Redo and the unsaved mark too. */
  goBack(m: { ed: EditMark; edits: number }): void {
    // (going back is told as a change, which counts one)
    this.edits = m.edits - 1;
    this.ed.goBack(m.ed);
  }

  /**
   * A cell's text to change on its own, by a command that changes several at once (the misspelled
   * words of a table, the cells dragged across): edited as the cell typed into is, and tracked as it
   * is, but put back in the document by the command.
   */
  apart(text: { runs: TextRun[]; paras: ParaStyle[] }): TextEditing {
    const N = styleOf(this.t, {});
    const ed = new TextEditing({ runs: text.runs, paras: text.paras, justify: 'left', wrap: 100 }, runStyleOf(N), docMeasure, N.size);
    ed.track = this.ed.track;
    ed.isAnchor = this.ed.isAnchor;
    ed.alone = () => ownParagraph({ runs: ed.t.runs, objects: this.t.objects });
    return ed;
  }

  /** Make a change the protection would turn away (stopping it, once its password is given). */
  unprotected(f: () => void): void {
    const g = this.ed.guard;
    this.ed.guard = null;
    try { f(); } finally { this.ed.guard = g; }
  }

  /** While set: the changes are Zotero's (asZotero). */
  private zoteros = false;
  /** The documents as Zotero left them: Undo and Redo may take its changes back and make them again. */
  private byZotero = new WeakSet<object>();

  /** Make a change that is Zotero's: a protected document also lets through what only Zotero keeps in it. */
  asZotero<T>(fn: () => T): T {
    const was = this.t;
    this.zoteros = true;
    try { return fn(); } finally {
      this.zoteros = false;
      if (this.t !== was) this.byZotero.add(this.t);
    }
  }

  /** The document with an object changed by the text typed into it (`change` gives the object, or null when it has gone). */
  private withObject(id: number, change: (cur: DocObject | undefined, x: { runs: TextRun[]; paras: ParaStyle[] }) => DocObject | null): Box['made'] {
    return (x) => {
      const o = change(this.t.objects[id], x);
      return o ? { ...this.t, objects: { ...this.t.objects, [id]: o } } as DocText : null;
    };
  }

  /** A text box's, note's, cell's or header's changes are let through when the document with them would be. */
  private guardBox(ed: TextEditing, made: Box['made']): void {
    ed.guard = (_before, after) => {
      if (!this.t.protect) return true;
      const t = made(after as { runs: TextRun[]; paras: ParaStyle[] });
      return !!t && allowedEdit(this.t, t, this.zoteros);
    };
    ed.refused = () => this.onRefused();
  }

  /**
   * A change typed into a text box, note, cell or header goes back into the document: the session's
   * first as a step of Undo, the rest added to it. After another step of the document (a figure
   * resized, a chart changed) it is a step of its own again, so each is taken back by itself.
   */
  private record(box: Box, t: DocText, label: string): void {
    const was = this.t, before = this.ed.lastStep;
    const joins = box.recorded && (!!box.joining || before === box.step);
    this.ed.update(t, joins ? null : label);
    if (this.t === was) return;
    const last = box.last ?? box.start;
    box.last = box.ed.t;
    // (nothing changed after all: no step was made, and the one before is another command's)
    if (!joins && this.ed.lastStep === before) return;
    // the box's own Undo stops where this step starts: the one in between is the document's to take back
    if (!joins && box.step && !box.hf) { box.ed.undoOnlyTo(last); box.start = last; }
    box.recorded = true;
    box.step = this.ed.lastStep;
    box.first ??= box.step;
  }

  /** Change the box's text as part of the document's step just made (a figure put in the document, then its place in the box). */
  joinBox(change: () => void): void {
    const b = this.box;
    if (!b) { change(); return; }
    b.recorded = b.joining = true;
    try { change(); } finally { b.joining = false; }
  }

  /** Another step of the document was made since the box's last change: Undo takes that one back first. */
  get stepOverBox(): boolean {
    const b = this.box;
    return !!b?.step && !b.hf && (!b.recorded || this.ed.lastStep !== b.step);
  }

  /**
   * Start typing into the header or footer of a page, on the page (Word's double-click on a
   * header): its text edited on its own, laid out where it is drawn, every change going back
   * into the section it belongs to (the one before, for a section linked to it), all of it one
   * step of Undo. A plain header (left, centre and right text) becomes Word's paragraphs to type
   * into, and plain text again when it is done if it still is (endBox).
   */
  editHf(page: number, kind: 'header' | 'footer'): TextEditing | null {
    if (continuous(this.shown.kind)) return null;
    const pg = this.layout().pages[page];
    if (!pg) return null;
    const secs = sectionsOf(this.t);
    let section = pg.section;
    while (section > 0 && secs[section].linked) section--;
    const key = hfKeyFor(pg.hf, kind, !!pg.starts, pg.n ?? page + 1);
    if (this.box?.hf && this.box.hf.page === page && this.box.hf.key === key && this.box.hf.kind === kind) return this.box.ed;
    if (this.box) this.endBox();
    const sec = sectionsOf(this.t)[section];
    const textW = Math.max(36, sec.page.w - sec.page.left - sec.page.right);
    const before = this.t;
    let body = sec.hf.bodies?.[key];
    const plain = !body;
    if (!body) {
      // plain text: as Word's paragraphs (its page number a PAGE field), the session's first step
      const objects = { ...before.objects };
      let next = nextObjectId(before);
      body = zonesAsBody(before, sec.hf, key, textW, () => { const id = next++; objects[id] = { kind: 'field', code: 'page' }; return id; });
      this.quietly(changeSection({ ...before, objects }, section, { hf: { ...sec.hf, bodies: { ...sec.hf.bodies, [key]: body } } }), kind === 'header' ? 'Edit Header' : 'Edit Footer');
      // refused (a protected document): no step was made, so there is nothing to type into
      if (this.t === before) return null;
    }
    const look = plainLook(this.t, sec.hf);
    const ed = new TextEditing({ runs: body.runs, paras: body.paras ?? [], justify: 'left', wrap: textW }, look, docMeasure, look.size ?? 10);
    ed.anchor = ed.focus = ed.text.length;
    // laid out as the page shows it (the document's own layout of it, so the caret is where the text is drawn)
    ed.layoutWith = () => this.layout().hfs.find((h) => h.page === page && h.kind === kind)?.whole
      ?? { lines: [], boxWidth: textW, box: { x1: 0, y1: 0, x2: 0, y2: 0 }, length: 0, measure: docMeasure };
    ed.alone = () => ownParagraph({ runs: ed.t.runs, objects: this.t.objects });
    // (Word can track changes in headers; here they go in as typed)
    const made: Box['made'] = (x) => {
      const cur = sectionsOf(this.t)[section]?.hf;
      if (!cur) return null;
      return changeSection(this.t, section, { hf: { ...cur, bodies: { ...cur.bodies, [key]: { runs: rt.normalizeRuns(x.runs), paras: storedParas(x.paras) } } } });
    };
    this.guardBox(ed, made);
    const box: Box = { id: -1, hf: { page, kind, key, section }, ed, recorded: plain, made, start: ed.t, before, ...(plain ? { step: this.ed.lastStep, first: this.ed.lastStep } : {}) };
    ed.onChange = (k) => {
      if (k === 'text') {
        const t = made(ed.t);
        if (t) this.record(box, t, kind === 'header' ? 'Edit Header' : 'Edit Footer');
        ed.relayout();
      }
      this.listener(k);
    };
    this.box = box;
    return ed;
  }

  /**
   * Stop typing into the text box. When everything typed into it was undone there, its step of
   * the document's Undo changes nothing and goes (Undo then takes back the step before), and
   * Redo brings back what the box could still redo. A header or footer goes back to plain text
   * when that is all it is.
   */
  endBox(forUndo = false): void {
    const b = this.box;
    this.box = null;
    if (!b) return;
    if (b.hf) { this.endHf(b, b.hf, forUndo); return; }
    if (!b.recorded) return;
    const runs = this.t.runs;
    const ahead = b.ed.redoneText;
    const t = ahead && b.made(ahead as { runs: TextRun[]; paras: ParaStyle[] });
    // the box's text is the very text it started with: everything typed was undone
    this.ed.dropStep(b.step, (before) => b.ed.t === b.start && (before as DocText).runs === runs, t || undefined);
  }

  /**
   * A header or footer typed into: plain text again if that is all it is; one left as it was
   * (everything typed undone) as it was, with no step of Undo. `forUndo`: stopped by Undo, a plain
   * one never typed into is left to Redo as it was opened, so Redo opens it again.
   */
  private endHf(b: Box, at: HfPlace, forUndo = false): void {
    if (b.recorded && b.before && b.ed.t === b.start && this.ed.lastStep === b.first) {
      // (what was typed and undone there can still be brought back by Redo, as in Word)
      const ahead = b.ed.redoneText;
      const t = ahead ? b.made(ahead as { runs: TextRun[]; paras: ParaStyle[] }) : forUndo ? this.t : null;
      this.quietly(b.before, null);
      this.ed.dropStep(b.step, () => true, t || undefined);
      return;
    }
    if (!b.recorded) return;
    const sec = sectionsOf(this.t)[at.section];
    const body = sec?.hf.bodies?.[at.key];
    if (!body) return;
    const plain = bodyAsZones(body, this.t, sec.hf, at.key, Math.max(36, sec.page.w - sec.page.left - sec.page.right));
    if (plain) this.ed.update(changeSection(this.t, at.section, { hf: plain }), null);
  }

  get t(): DocText {
    return this.ed.t as DocText;
  }

  /** The pages as they are now (with any text an input method is putting together). */
  layout(): DocLayout {
    this.ed.layout();
    return this.memo!.lay;
  }

  /** Lay out again from scratch (fonts finished loading). */
  relayout(): void {
    this.layouter.clear();
    this.printer?.layouter.clear();
    if (this.printer) this.printer.memo = null;
    this.numbers = null;
    this.markupPrinter = null;
    this.memo = null;
    this.relayoutEditing();
  }

  /** The view the document is shown in (View > Views). */
  get view(): ScreenView {
    return this.shown;
  }

  /** Show the document in another view, or the same view changed (Outline's folds, Web Layout's width). */
  set view(v: ScreenView) {
    if (v === this.shown) return;
    this.shown = v;
    this.relayoutEditing();
  }

  /**
   * The pages as they print, whatever view shows (printing, PDFs, the contents' page numbers in Word files).
   * With `review`, as that markup view would show them (File > Print: All Markup, or No Markup with Print Markup off).
   */
  printLayout(review?: ReviewView): DocLayout {
    if (review && JSON.stringify(review) !== JSON.stringify(this.layouter.review)) {
      // (laid out apart, so the screen's own pages and the page numbers it keeps aren't changed)
      this.markupPrinter ??= new DocLayouter({ measure: docMeasure, drawingSize: (c, s) => figures.size(c, s) });
      this.markupPrinter.review = review;
      return this.markupPrinter.layout(this.t);
    }
    if (!continuous(this.shown.kind)) return this.layout();
    // (and what the screen shows is brought up to date with them)
    this.freshNumbers();
    return this.printed(this.t);
  }

  /** The page of each place in the text and how many pages there are, for text that shows page numbers elsewhere (a copy, for another program): none, and nothing laid out, when no field shows any. */
  pagesForFields(): { pages?: PageOf; count?: number } {
    if (!Object.values(this.t.objects).some((o) => o.kind === 'field' && needsPages(o))) return {};
    const lay = this.printLayout(), t = this.t;
    if (this.numbers?.t !== t) return { pages: pageOfPlace(lay.paraTops.map((pt) => lay.pages[pt.page]?.number ?? '')), count: lay.pages.length };
    return { pages: pageOfPlace(this.numbers.numbers, this.numbers.inner), count: this.numbers.count };
  }

  /** Text laid out on the pages it prints on, while a view without pages shows. */
  private printed(t: DocText): DocLayout {
    this.printer ??= { layouter: new DocLayouter({ measure: docMeasure, drawingSize: (c, s) => figures.size(c, s) }), memo: null };
    this.printer.layouter.review = this.layouter.review;
    reviewViews.set(t, this.layouter.review);
    if (this.printer.memo?.t !== t) {
      const lay = this.printer.layouter.layout(t);
      this.printer.memo = { t, lay };
    }
    if (this.numbers?.t !== t) this.keepNumbers(t, this.printer.memo.lay, this.printer.layouter);
    return this.printer.memo.lay;
  }

  /** Keep the page numbers of text laid out on its pages. */
  private keepNumbers(t: DocText, lay: DocLayout, layouter: DocLayouter): void {
    const numbers = lay.paraTops.map((pt) => lay.pages[pt.page]?.number ?? '');
    paragraphPages.set(t, numbers);
    pageTotals.set(t, lay.pages.length);
    endnotePages.set(t, layouter.endPages(t, lay));
    innerPages.set(t, layouter.innerPagesOf(t, lay));
    this.numbers = { t, numbers, count: lay.pages.length, ends: endnotePages.get(t)!, inner: innerPages.get(t)! };
  }

  /**
   * The printed page numbers a view without pages shows. The pages aren't laid out again for every
   * key typed: until freshNumbers does it, the last ones are shown, each still at its own paragraph.
   */
  private shownNumbers(t: DocText): { numbers: string[]; count: number; ends: Map<number, string>; inner: InnerPages } {
    if (!this.numbers) this.printed(t);
    const { t: was, numbers, count, ends, inner } = this.numbers!;
    const more = was === t ? 0 : t.paras.length - numbers.length;
    if (!more) return { numbers, count, ends, inner };
    // (paragraphs put in or taken out: the numbers after them move along)
    const a = rt.plainText(was.runs), b = rt.plainText(t.runs);
    let i = 0, p = 0;
    for (; i < a.length && a[i] === b[i]; i++) if (a[i] === '\n') p++;
    const moved = <T>(xs: readonly T[], none: T): T[] => (more > 0 ? [...xs.slice(0, p), ...Array.from({ length: more }, () => xs[p] ?? none), ...xs.slice(p)] : [...xs.slice(0, p), ...xs.slice(p - more)]);
    return { numbers: moved(numbers, ''), count, ends, inner: withParas(inner, (paras) => moved(paras, paras.at(-1) ?? 0)) };
  }

  /** The view shows page numbers from before the last changes to the text (freshNumbers brings them up to date). */
  get numbersOld(): boolean {
    return continuous(this.shown.kind) && !!this.numbers && this.numbers.t !== this.t && showsPages(this.t);
  }

  /** Bring the page numbers a view without pages shows up to date, once typing has stopped. */
  freshNumbers(): void {
    if (!this.numbersOld) return;
    this.printed(this.t);
    this.memo = null;
    this.ed.relayout();
    this.box?.ed.relayout();
  }

  /**
   * A part of this document laid out on pages by itself (File > Print > Print Selection), the document's own pages left as they
   * are. Its fields, references, note numbers, bibliography, contents and indexes read as in the whole document printed the same way.
   */
  layoutApart(t: DocText, review: ReviewView): DocLayout {
    const l = new DocLayouter({ measure: docMeasure, drawingSize: (c, s) => figures.size(c, s) });
    l.review = review;
    const whole = this.printLayout(review), numbers = whole.paraTops.map((pt) => whole.pages[pt.page]?.number ?? '');
    const gone = hasChangesAnywhere(this.t) ? (r: TextRun) => goneInView(r, review) : undefined;
    l.fieldsFrom = fieldTexts(this.t, pageOfPlace(numbers, l.innerPagesOf(this.t, whole)), whole.pages.length, gone);
    l.entriesFrom = bibliographies(this.t, gone);
    l.partOf(this.t, whole);
    return l.layout(t);
  }

  /** The page of `lay` (the pages as they print) the cursor is on, in the views with no pages of their own to be on; else null. */
  caretPage(lay: DocLayout): number | null {
    if (!continuous(this.shown.kind)) return null;
    // (in a table's cell, a text box or a note, or one inside another: the page a note is printed on, or the place in the text that has it)
    let at = this.ed.focus;
    if (this.box) {
      const tops = objectOffsets(this.t.runs), holder = new Map<number, number>(), seen = new Set<number>();
      for (const k of Object.keys(this.t.objects).map(Number)) for (const inner of innerObjects(this.t.objects[k])) if (!holder.has(inner)) holder.set(inner, k);
      // bounded: each object once, a damaged file's tables that hold each other too
      let cell = this.box.cell;
      for (let id: number | undefined = this.box.id; id !== undefined && !seen.has(id); id = holder.get(id)) {
        seen.add(id);
        const note = lay.notes.get(id), top = tops.get(id);
        if (note) return note.page;
        // (a table runs over pages: the row's; a text box can be on a later page than its paragraph)
        const own = cell ? lay.tables.get(id)?.rows[cell.r]?.page : lay.objects.find((o) => o.id === id)?.page;
        if (own !== undefined) return own;
        cell = placeInside(this.t.objects, id)?.cell;
        if (top !== undefined) { at = top; break; }
      }
    }
    const { line } = caretPos(lay.text, at, !this.box && this.ed.upstream);
    return Math.max(0, lay.pages.findIndex((p) => line >= p.first && line < p.end));
  }

  private layoutOf(frame: TextFrame): DocLayout {
    const v = this.shown;
    if (this.memo?.frame !== frame || this.memo.view !== v) {
      const t = frame as DocText;
      reviewViews.set(t, this.layouter.review);
      let lay: DocLayout;
      // (a contents, an index or a page field shows the printed pages' numbers in the views without pages too)
      const printed = () => (showsPages(t) ? { printed: this.shownNumbers(t) } : {});
      if (!continuous(v.kind)) {
        lay = this.layouter.layout(t);
        this.keepNumbers(t, lay, this.layouter);
      } else if (v.kind === 'outline' && v.outline) {
        const hidden = hiddenParas(t, v.outline);
        let firstLine: Set<number> | undefined;
        if (v.outline.firstLine) {
          const { cut, left } = firstLinesOnly(t);
          firstLine = cut;
          for (const p of left) hidden.add(p);
        }
        lay = this.layouter.layout(screenText(t, v), { hidden, firstLine, notesAtEnd: true, ...printed() });
      } else lay = this.layouter.layout(screenText(t, v), { notesAtEnd: true, ...printed() });
      this.memo = { frame, view: v, lay };
    }
    return this.memo.lay;
  }
}
