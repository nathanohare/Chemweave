// The SI Project tab's Live Preview: the whole SI as it compiles, beside the SI page, where it
// can be read and typed into as in Word.
//
//   - The page chosen in the list is in view, everything else washed out lightly, a bar in the SI color
//     beside it; clicking text in the preview chooses its page in the list.
//   - Hovering a field on the SI page lights up the text it makes here, and hovering text here
//     lights up its field (source-map.ts says where each stretch came from).
//   - Typing into a field's text changes the field (one step of Undo, the project's); text the
//     program makes ("calcd for …") can't be typed into: a click goes to its field. Text typed
//     where no field is is the person's own (custom-text.ts), kept in its place and flagged.

import { BRUSH, IBEAM } from '../editor/cursors';
import { NO_TEXT_IN_DRAWING, nativeText, pasteLacksText } from '../io/clipboard';
import { fitParas, paraAt, paraCount, paraRange } from '../text/paragraphs';
import { DocView, HIDE_SPACE_CURSOR, SHOW_SPACE_CURSOR, type TextMarks } from './doc-view';
import { DocFind } from './doc-find';
import { DocComments } from './doc-comments';
import type { ThreadActions } from './comment-cards';
import { DocFile } from '../document/doc-file';
import { OBJECT_CHAR, equationRun, floatOf, nextObjectId, styleOf, type DocText } from '../document/document';
import { bookmarkPara } from '../document/bookmarks';
import { askEquation } from './equation-dialog';
import { askLink, followLink, linkMenuLines, linkTip, type LinkPlace } from './links-ui';
import { LINK_COLOUR, linkAt, linkAtPoint, shownLinkAt } from '../links';
import { textsUnder } from '../document/text-under';
import { showContextMenu, type MenuItem } from './context-menu';
import * as rt from '../richtext';
import type { ParaStyle, TextRun } from '../model';
import type { RichText } from '../text/editing';
import type { CompiledSi, SiStructureRef, SiTableRef } from '../si/compile-doc';
import { borderDragRange, borderInsideSpan, borderWidthChange } from '../si/table-format';
import { paraStyleAt } from '../document/doc-layout';
import { blockAt, editableSrc, markedPara, fieldOfSrc, pageToFollow, parseSrc, readingLine, spanAt, type SourceBlock, type SourceSpan } from '../si/source-map';
import { EditLog, applyEdits, applyToRaw, customIdOf, customSrc, editKind, keptCaptionsOf, locateEdit, isCustomSrc, markupOf, printedOf, shiftSpans, type TakenOut } from '../si/preview-edit';
import { customAnchor, customKey, customPiece, customShown, newCustomId, followGone, type CustomText, type PlacedCustom } from '../si/custom-text';
import { siPreviewPrefs } from './mode-prefs';
import { pastedLooks } from './si-paste-html';
import { wordAt, type Place } from '../text/layout';
import { rulerGeometryOf, type RulerGeometry } from './ruler';
import { addFormat, blockSrc, clearFormats, clearRaised, linkPieceOn, removeLinks, reanchorFormats, LOOK_KEYS, markupFormat, markupOnly, printedFor, paraLookOf, type FormatLook, type ParaLook, type PreviewFormat, type RunFormatLook } from '../si/preview-format';
import { dragPress } from './drag-press';
import { inchesShown, lengthUnit } from './length-unit';

/** The SI accent (the bar beside the page chosen, a field's text): the SI color the person chose (View > Mode Colors). */
function siAccent(): string {
  // (read from the window's own style, where mode-colours.ts sets it: no style recalculation on each paint)
  const v = document.documentElement.style.getPropertyValue('--mode-si').trim();
  return /^#[0-9a-f]{6}$/i.test(v) ? v : '#8a2c6f';
}
/** The SI accent, lightly, as a wash over a field's text. */
function siTint(): string {
  const c = siAccent();
  return `rgba(${[1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).join(', ')}, 0.16)`;
}
const LOCKED = '#5f6570';
const CUSTOM = '#c27a00';

/** Said when typing, pasting or cutting (or formatting) while a structure or figure is selected. */
const PICKED_FORMAT = 'Click in the text to format there: a structure or figure is selected.';
const PICKED_TYPING = 'Click in the text to type there: a structure or figure is selected.';

/** What a flag's card asks for (flag-threads.ts): its anchor, and the change. */
export type FlagChange = { what: 'reply'; text: string } | { what: 'edit'; reply: number | null; text: string } | { what: 'remove-reply'; reply: number } | { what: 'resolve'; done: boolean } | { what: 'delete' };

export interface SiPreviewHost {
  flash(message: string, ms?: number): void;
  /** Whether Paste gives a drawing copied here that the browser would not put on the clipboard. */
  copyRefused?(): boolean;
  /** A change from a flag's card beside the preview (one step of Undo). */
  flag?(anchor: string, change: FlagChange): Promise<void>;
  /** Who can be @mentioned in a flag's notes. */
  people?(): readonly string[];
  /** Choose a page of the list (text clicked in the preview). */
  pick(node: string): void;
  /** Light up (or stop lighting up) the field a stretch of the preview came from. */
  hoverSource(src: string | null): void;
  /** Go to the field (or setting) that makes some text. */
  goToSource(src: string): void;
  /** The field's name, as the SI page shows it ("HRMS"). */
  labelOf(src: string): string;
  /** A field's stored value, in the project the text shown was compiled from (`owner`). */
  read(src: string, owner: unknown): Promise<string | null>;
  /** Write a field's new stored value: one step of Undo. */
  write(src: string, text: string, owner: unknown, /** The stored text it was made from. */ was: string): Promise<void>;
  /** Save the person's own text (all of it). */
  writeCustom(change: (items: CustomText[]) => CustomText[], owner: unknown, label?: string): Promise<void>;
  /** Formatting done here: fields' new formatted text, and the change to the formatting file (preview-format.ts); one step of Undo. */
  writeFormat(fields: { src: string; text: string; /** The stored text it was made from: if the field has changed since, nothing is written. */ from: string }[], change: ((items: PreviewFormat[]) => PreviewFormat[]) | null, owner: unknown, what?: string): Promise<void>;
  undo(redo: boolean): void;
  /** `f`'s changes to the project as one step of Undo (a paste whose text and formatting are written one after the other). */
  oneStep?(label: string, owner: unknown, f: () => Promise<void>): Promise<void>;
  /** Compile again (after a write that failed: the stored text is shown again). */
  refresh(): void;
  /** A compound's structure or a figure picked in the preview, by its placement key (si/placement.ts; null: none now): its Picture Format tab shows. */
  structureChosen(key: string | null): void;
  /** Right-click on a compound's structure or a figure (picked first): its menu at the pointer. */
  structureMenu(key: string, x: number, y: number): void;
  /** Double-click on a compound's structure: the drawing tools open on it. */
  editStructure(key: string): void;
  /** The formatting file's pieces (preview-format.ts), in the project the text shown was compiled from. */
  readFormats(owner: unknown): Promise<PreviewFormat[]>;
  /** The places in the SI a link can go to (Insert ▸ Link's "Place in this SI"): compounds, figures, tables, schemes. */
  linkPlaces?(): LinkPlace[];
  /**
   * A table's column border dragged (`widths`: every column's new width, in points) or
   * double-clicked (`fit`: that column back to fitting its text), `table` being the table's file:
   * one step of Undo.
   */
  resizeColumns?(table: SiTableRef, change: { widths: number[]; shift?: { col: number; by: number } } | { fit: number }, owner: unknown): void;
}

/** What is being shown: the whole SI (which can be typed into), or the Spectra section's pages. */
export interface ShownSi {
  compiled: Pick<CompiledSi, 'doc' | 'sources' | 'blocks' | 'custom'> & { structures?: SiStructureRef[]; tables?: SiTableRef[]; ownCaptions?: CompiledSi['ownCaptions']; stored?: CompiledSi['stored'] };
  key: string;
  editable: boolean;
  /** Why it can't be typed into (said when someone tries). */
  why?: string;
  /** What it was compiled from (the project): what is typed is written there, whatever shows by then. */
  owner: unknown;
  /** `generation` when the compile started: older than the typing since, it isn't shown (the typing would go). */
  gen?: number;
  /** Pages whose margins hold what is shown (the spectra's): the white space between them is never hidden. */
  keepSpace?: boolean;
  /** The flags and comments shown as cards beside the pages: each comment's anchor and its card's label, by comment id. */
  flags?: { anchors: Map<number, string>; labels: Map<number, string> };
}

const ctrlKeyOf = (e: KeyboardEvent): boolean => e.ctrlKey || e.metaKey || e.altKey;

/** Waiting this long after the last key before a field is written (a burst of typing is one step of Undo). */
const WRITE_AFTER = 700;
/** This many edits of a field in different places are written without waiting for a pause. */
const MAX_STEPS = 40;
/** Synchronous Scrolling: waiting this long after the person stops scrolling before the page it rests on is followed. */
const SCROLL_SETTLE = 450;
/** Where in the window the page being read is taken to be (a third of the way down), and how far either side of it the page chosen still counts as read (hysteresis). */
const READ_AT = 0.3;
const READ_BAND = 0.12;

/** How many characters from a paragraph's start keep its own look (Home ▸ Paragraph with the caret in it). */
const PARA_ANCHOR = 24;

export class SiPreview {
  readonly view: DocView;
  private file: DocFile | null = null;
  private readonly ta: HTMLTextAreaElement;
  private key = '';
  private editable = false;
  /** The spectra's pages shown: their white space is never hidden. */
  private keepSpace = false;
  private why = '';
  private owner: unknown = null;
  /** The text as compiled, and where its stretches came from then. */
  private base = { text: '', spans: [] as SourceSpan[] };
  /** Where the stretches are now (moved by what was typed since). */
  private spans: SourceSpan[] = [];
  private blocks: SourceBlock[] = [];
  /** The figures and tables whose own captions the preview shown printed (CompiledSi.ownCaptions). */
  private ownCaptions: ReadonlySet<string> | undefined;
  private custom: PlacedCustom[] = [];
  /** Fields and custom text typed into and not written yet. */
  private dirty = new Set<string>();
  /** A field written since the text was compiled: its printed text and stored value then (the next write starts from them). */
  private written = new Map<string, { printed: string; raw: string }>();
  /** Custom text started here, not saved yet. */
  private fresh = new Map<string, Omit<CustomText, 'text'>>();
  private writeTimer = 0;
  private writing: Promise<void> = Promise.resolve();
  /** A newer compile that came while typing: shown once the typing is written. */
  private waiting: ShownSi | null = null;
  /** Edits let through so far, and how many of them were written (or on their way, in the project's queue). */
  private editGen = 0;
  private writtenGen = 0;
  /** Fields being written now: a compile that comes waits. */
  private busy = false;
  /** A write of the preview's own ended while typing still waited to be written (bumpWritten). */
  private bumpPending = false;
  /** The edit the last write that stored something was made at. */
  private realGen = 0;
  /** Custom text taken out to nothing (and so out of the file): put back where it was if typed again. */
  private gone = new Map<string, CustomText>();
  /** The page chosen in the list. */
  private focusNode: string | null = null;
  /** The field lit up from the SI page (a source, or a field: "c:<id>|yield"). */
  private litFromPage: string | null = null;
  /** The stretch under the pointer. */
  private hovered: SourceSpan | null = null;
  /** The last edit's kind, from the guard to the change it lets through. */
  private allowed: ReturnType<typeof editKind> | null = null;
  private caretOn = true;
  private blink = 0;
  private drag: { from: number } | null = null;
  /** The compounds' structures and the figures in the text shown, and the one picked, by its placement key (it stays picked through a compile). */
  private structures: SiStructureRef[] = [];
  private pickedStructure: string | null = null;
  private downAt: { x: number; y: number; src: string | null } | null = null;
  /** The SI's own tables in the text shown, by their objects: their column borders can be dragged. */
  private tableRefs = new Map<number, SiTableRef>();
  /**
   * A column border pressed: the table's file, the border (k: the right edge of column k − 1),
   * the columns' edges and where the border may go (document points), how far from the border it
   * was grabbed, where the press was, whether it has moved enough to be a drag, and its line on screen.
   */
  private colDrag: { ref: SiTableRef; k: number; xs: number[]; left: number; top: number; page: number; centered: boolean; textW: number; lo: number; hi: number; x: number; grab: number; from: { x: number; y: number }; started: boolean; guide: HTMLElement | null; tip: HTMLElement | null } | null = null;

  /**
   * Called a little after the person stops scrolling the preview (the wheel, the scrollbar, keys,
   * touch), never after it scrolls by itself (a page chosen, a compile shown): Synchronous Scrolling.
   */
  onScrollSettled: (() => void) | null = null;
  /** When the person last scrolled (wheel, keys, touch, or the scrolling that follows from them), and whether a button is held on the preview (dragging its scrollbar). */
  private userScrollAt = -Infinity;
  private pressed = false;
  /** The page at the reading line when the person first scrolled since `fromFor` was chosen (what a follow is measured from). */
  private from: string | null = null;
  private fromFor: string | null | undefined = undefined;
  /** The preview scrolled while a button was held (the scrollbar dragged, a selection dragged past the edge). */
  private movedWhilePressed = false;
  private settleTimer = 0;

  constructor(readonly host: HTMLElement, private readonly api: SiPreviewHost) {
    this.view = new DocView(host);
    // (beside the project: it fits its width, and Synchronous Scrolling follows the wheel)
    this.view.wheelBySettings = false;
    this.view.overlay = () => this.overlay();
    // the flags and comments, as cards beside the pages (as Word's comments)
    this.comments = new DocComments(host, this.view, {
      file: () => this.file,
      focus: () => this.ta.focus({ preventScroll: true }),
      flash: (m, ms) => this.api.flash(m, ms),
      askName: async () => true,
      actions: (id) => this.flagActions(id),
      // (a flag's card has a red edge; a comment's is a comment's)
      card: (id) => { const label = this.flagCards.labels.get(id); return { label, cls: label?.startsWith('Flag') ? 'si-flag-card' : '', people: this.api.people?.() ?? [], rich: false }; },
      // (the pane beside the SI page is too narrow for a column of cards beside readable pages)
      narrow: () => host.clientWidth < 900,
    });
    this.view.onMove = () => { this.comments.place(); this.onView(); };
    // Page Width fills the pane, with no grey beside the pages, and is kept as the pane is resized
    this.view.padX = 0;
    this.view.fitSlack = 0;
    this.view.stickyFit = true;
    this.view.hideSpace = !siPreviewPrefs.whiteSpace;
    this.ta = document.createElement('textarea');
    // (not .doc-input: the file keys, Ctrl+S, work from here as from the SI page's boxes)
    this.ta.className = 'text-input si-preview-input';
    this.ta.setAttribute('aria-label', 'Live Preview text');
    this.ta.spellcheck = false;
    this.ta.autocomplete = 'off';
    this.ta.setAttribute('autocorrect', 'off');
    this.ta.setAttribute('autocapitalize', 'off');
    this.ta.wrap = 'off';
    host.append(this.ta);
    this.wire();
  }

  /** The flags' and comments' cards beside the pages. */
  readonly comments: DocComments;
  private flagCards: { anchors: Map<number, string>; labels: Map<number, string> } = { anchors: new Map(), labels: new Map() };

  /** What a flag's card does: each through the SI page's flag (one step of Undo); null for none. */
  private flagActions(id: number): ThreadActions | null {
    const anchor = this.flagCards.anchors.get(id);
    const change = this.api.flag;
    if (!anchor || !change) return null;
    const run = (c: FlagChange): void => { void change.call(this.api, anchor, c).catch((e: unknown) => this.api.flash(e instanceof Error ? e.message : String(e), 8000)); };
    return {
      edit: (text, reply) => run({ what: 'edit', reply: reply ?? null, text }),
      reply: (text) => run({ what: 'reply', text }),
      removeReply: (i) => run({ what: 'remove-reply', reply: i }),
      resolve: (done) => run({ what: 'resolve', done }),
      remove: () => run({ what: 'delete' }),
      focus: () => this.comments.goTo(id),
    };
  }

  /** The anchor of the flag whose card is looked at (null: none). */
  get activeFlag(): string | null { return this.comments.active !== null ? this.flagCards.anchors.get(this.comments.active) ?? null : null; }

  /** Show the card of a flag (its anchor), as after adding it. */
  showFlag(anchor: string): void {
    for (const [id, a] of this.flagCards.anchors) if (a === anchor) { this.comments.shown = true; this.comments.goTo(id); return; }
  }

  /**
   * Where a comment at the caret goes (Review ▸ New Comment): the compound field whose text it
   * is in; else the nearest heading of the SI page above it, a section's or a compound's (its
   * name); null on the cover page and General Information, which have none.
   */
  commentTarget(): { compound: string; field: string } | { section: string } | null {
    const ed = this.file?.ed;
    if (!ed) return null;
    const at = Math.min(ed.start, Math.max(0, (this.base?.text.length ?? 1) - 1));
    const span = spanAt(this.spans, at);
    const ps = span ? parseSrc(span.src) : null;
    if (ps?.owner === 'c' && ps.id) return { compound: ps.id, field: ps.field };
    if (ps?.owner === 's' && ps.id) return { section: ps.id };
    if (ps?.owner === 'g' && ps.id) return { section: ps.id.split('/')[0] };
    const b = blockAt(this.blocks.filter((x) => /^(compound|section):/.test(x.node)), at);
    if (!b) return null;
    const [kind, id] = [b.node.slice(0, b.node.indexOf(':')), b.node.slice(b.node.indexOf(':') + 1)];
    return kind === 'compound' ? { compound: id, field: 'name' } : { section: id };
  }

  get focused(): boolean { return document.activeElement === this.ta; }

  /** The preview's own text box (where its typing goes). */
  get input(): HTMLElement { return this.ta; }

  /** The person's own text in the SI shown, and whether each piece is where it was put. */
  get customText(): readonly PlacedCustom[] { return this.custom; }

  /** The edits written so far (for a compile to say which typing it has). */
  get generation(): number { return this.writtenGen; }

  /** The newest edit the text shown has (a compile with it shown). */
  private shownGen = 0;
  private shownWaiters: (() => void)[] = [];

  /**
   * Whether the text shown is the stored text: typing written, and the compile after the last
   * write (typing, formatting, Replace) shown. Commands that read the shown text (Replace, a
   * toggle, Increase Indent) wait for it, so they never act on words already changed; false
   * (said) when it doesn't come in time.
   */
  async ready(): Promise<boolean> {
    // (one command after another: two waiting for the same compile would both work from the look it shows)
    const before = this.readyTurn;
    let mine = (): void => {};
    const turn = new Promise<void>((r) => { mine = r; });
    this.readyTurn = turn;
    try {
      // (the command before starts its change as soon as it is told: the next looks after that)
      if (before) { await before; await new Promise((r) => setTimeout(r)); }
      return await this.readyNow();
    } finally {
      mine();
      setTimeout(() => { if (this.readyTurn === turn) this.readyTurn = null; });
    }
  }
  private readyTurn: Promise<void> | null = null;

  private async readyNow(): Promise<boolean> {
    const late = (): boolean => { this.api.flash('The Live Preview is still updating. Try again in a moment.'); return false; };
    const until = performance.now() + 20000;
    while (this.formatting) {
      if (performance.now() >= until) return late();
      let t = 0;
      await Promise.race([this.formatting, new Promise<void>((r) => { t = window.setTimeout(r, until - performance.now()); })]);
      clearTimeout(t);
    }
    if (this.dirty.size || this.fresh.size) await this.writeNow();
    // (it couldn't be written: said by the write)
    if (this.stuck) return false;
    if (this.shownGen >= this.editGen || !this.file) return true;
    const owner = this.owner;
    const ok = await new Promise<boolean>((done) => {
      const t = window.setTimeout(() => { this.shownWaiters = this.shownWaiters.filter((x) => x !== go); done(false); }, 20000);
      const go = (): void => { clearTimeout(t); done(true); };
      this.shownWaiters.push(go);
    });
    // (another project's text by now: the command was for the one left)
    if (this.owner !== owner) return false;
    return ok ? !!this.file : late();
  }

  /** Whether something typed in `owner`'s text couldn't be written yet, and is only here: closing it, or saying that it is saved, would lose it. */
  unwritten(owner: unknown): boolean { return this.stuck && this.owner === owner; }

  /** `owner` was closed: what is still held of it is never written there. */
  closed(owner: object): void {
    this.closedOnes.add(owner);
    if (this.owner === owner && !this.busy) this.giveUp();
  }
  private closedOnes = new WeakSet<object>();
  private isClosed(owner: unknown): boolean { return typeof owner === 'object' && !!owner && this.closedOnes.has(owner); }

  /** What was typed and couldn't be written is given up; what is shown next is as new as the last edit. */
  private giveUp(): void {
    clearTimeout(this.writeTimer);
    this.stuck = false;
    this.retryAfter = 0;
    this.forgetTried();
    this.dirty.clear();
    this.fresh.clear();
    this.edits = new EditLog();
    this.bumpPending = false;
    this.writtenGen = this.realGen = this.shownGen = this.editGen;
  }

  /** Whether what it holds is `owner`'s (true with nothing in it yet). */
  holds(owner: unknown): boolean { return !this.file || this.owner === owner; }

  /** Not typed into, nor changed in any other way, until the next compile shows (`why`: said when it is tried); what was typed before is still written where it belongs. */
  lock(why: string): void {
    this.editable = false;
    this.why = why;
    // (a compile of the text it holds, kept until its typing is written, would open it again)
    this.waiting = null;
  }

  /**
   * Whether something typed in the Live Preview has not reached the project yet: an edit waiting
   * for its 700 ms, one being written, or a composition in the text it is in. The page closing
   * asks about it (SiMode.typingLeft).
   */
  typingLeft(): boolean { return this.dirty.size > 0 || this.fresh.size > 0 || this.busy || (!!this.file && this.file.ed.composing !== null); }

  /**
   * Show a compile. Typing not yet written keeps the text it is in: the compile waits for it. A
   * compile started before the last typing was written is not shown (a newer one follows the
   * write), unless `force` (after a write failed: the stored text again).
   */
  show(s: ShownSi, force = false): void {
    // (another project's text, while what was typed in this one's still can't be written: said, with its words)
    if (this.stuck && s.owner !== this.owner && !this.busy) {
      this.api.flash(`What you typed in the other project’s Live Preview could not be saved: “${[...this.dirty].map((src) => this.wordsTyped(src)).join(' … ')}”`, 30000);
      this.giveUp();
    }
    if (typeof s.owner === 'object' && s.owner) this.closedOnes.delete(s.owner);
    if (this.dirty.size || this.fresh.size || this.busy || (this.file && this.file.ed.composing !== null)) { this.waiting = s; return; }
    // (`owner`: another project's text, which no typing here is in)
    if (!force && !this.failed && s.owner === this.owner && s.gen !== undefined && s.gen < this.editGen && this.file) return;
    this.failed = false;
    // (another project's text has none of the typing here in it)
    this.shownGen = force || s.gen === undefined || s.owner !== this.owner ? this.editGen : Math.max(this.shownGen, s.gen);
    for (const [src, gen] of this.replaced) if (gen <= this.shownGen) this.replaced.delete(src);
    const same = s.key === this.key && s.owner === this.owner && !!this.file;
    if (!same || s.owner !== this.owner) { clearTimeout(this.settleTimer); this.fromFor = undefined; }
    const v = this.view;
    const top = v.scroller.scrollTop, left = v.scroller.scrollLeft;
    // the caret's place, as where in which field it was, to put it back there
    const keep = same && this.file ? this.placeOf(this.file.ed.focus) : null;
    const anchorKeep = same && this.file ? this.placeOf(this.file.ed.anchor) : null;
    // (the page chosen is in view now: it stays in view if this compile moves it to another page, but never while the preview itself is typed in)
    const saw = same && !!this.focusNode && this.nodeInView(this.focusNode);
    const text = rt.plainText(s.compiled.doc.runs);
    this.file = new DocFile(s.compiled.doc as DocText);
    this.file.ed.guard = (before, after) => this.guard(rt.plainText(before.runs), rt.plainText(after.runs), before.runs, after.runs) && this.guardParas(before, after);
    this.file.ed.refused = () => {};
    this.file.listener = (kind) => this.changed(kind);
    this.key = s.key;
    this.editable = s.editable;
    this.keepSpace = !!s.keepSpace;
    v.hideSpace = !this.keepSpace && !siPreviewPrefs.whiteSpace;
    this.why = s.why ?? 'This preview can’t be typed into.';
    this.owner = s.owner;
    this.base = { text, spans: s.compiled.sources };
    this.spans = s.compiled.sources.map((x) => ({ ...x }));
    this.blocks = s.compiled.blocks;
    this.ownCaptions = s.compiled.ownCaptions;
    this.asStored = s.compiled.stored;
    this.custom = s.compiled.custom;
    this.structures = s.compiled.structures ?? [];
    this.tableRefs = new Map((s.compiled.tables ?? []).map((x) => [x.obj, x]));
    // (a border being dragged on the text shown before: let go, nothing changed)
    this.endColDrag(false);
    // (a structure picked stays picked while it is still there)
    if (this.pickedStructure && !this.structures.some((x) => x.key === this.pickedStructure)) this.unpickStructure();
    this.written.clear();
    this.writtenCustom.clear();
    this.edits = new EditLog();
    this.hovered = null;
    v.file = this.file;
    v.resize();
    if (same) { v.sizeSpace(); v.scroller.scrollTop = top; v.scroller.scrollLeft = left; v.refit(); }
    else { v.fitWidth(); v.scroller.scrollTop = 0; }
    if (keep !== null) {
      const f = this.whereIs(keep), a = anchorKeep !== null ? this.whereIs(anchorKeep) : f;
      this.file.ed.select(a, f);
    }
    if (this.focusNode && (!same || (saw && document.activeElement !== this.ta && !this.nodeInView(this.focusNode)))) this.revealNode(this.focusNode);
    // (the card looked at stays the same flag's: the comments are numbered again by each compile)
    const looked = this.activeFlag;
    this.flagCards = s.flags ?? { anchors: new Map(), labels: new Map() };
    this.comments.active = null;
    if (looked) for (const [id, a] of this.flagCards.anchors) if (a === looked) this.comments.active = id;
    this.findAgain();
    v.redraw();
    this.comments.update();
    this.caretWhere = '';
    this.onCaret();
    this.releaseShown();
  }

  /** The number of the last page shown (for the spectra's pages to go on from). */
  lastPageNumber(): number | null {
    const lay = this.file?.layout();
    const last = lay?.pages[lay.pages.length - 1];
    return last?.n ?? null;
  }

  /** The page chosen in the list: brought into view (`reveal`) and the rest washed out. */
  setFocus(node: string | null, reveal: boolean): void {
    // (another page chosen: a follow on its way is dropped)
    if (node !== this.focusNode) clearTimeout(this.settleTimer);
    this.focusNode = node;
    if (node && reveal) this.revealNode(node);
    this.view.redraw();
  }

  /** A field of the SI page hovered or chosen: its text lit up here (and brought into view, `reveal`). */
  lightField(src: string | null, reveal = false): void {
    this.litFromPage = src;
    if (src && reveal) {
      const s = this.spans.find((x) => this.isOf(x.src, src));
      if (s) { const r = this.view.rangeRects(s.start, s.end)[0]; if (r) this.view.reveal(r, 48); }
    }
    this.view.redraw();
  }

  /** Synchronous Scrolling from the SI page: the page chosen brought to the top (the preview scrolling by itself). */
  revealFocus(): void {
    if (!this.focusNode) return;
    this.selfScroll(() => this.revealNode(this.focusNode!));
  }

  /**
   * Synchronous Scrolling from the SI page: the preview scrolled so a field's text (on the page
   * chosen) is `at` (0 to 1) of the way down the window. False when the field has no text shown.
   */
  alignSource(src: string, at: number): boolean {
    const b = this.focusNode ? this.block(this.focusNode) : null;
    const s = this.spans.find((x) => this.isOf(x.src, src) && (!b || (x.start >= b.start && x.start < b.end)));
    return s ? this.alignAt(s.start, Math.min(s.end, s.start + 1), at, b) : false;
  }

  /**
   * The preview scrolled so a table's, figure's or scheme's caption (the paragraph the compile
   * marked with `mark`, siMark of its id) is `at` (0 to 1) of the way down the window: Synchronous
   * Scrolling over its card on the SI page, or the card picked. False when it isn't shown.
   */
  alignMark(mark: string, at: number): boolean {
    const t = this.file?.t;
    if (!t) return false;
    const b = this.focusNode ? this.block(this.focusNode) : null;
    const text = this.file!.ed.text;
    const inPage = markedPara(text, t.paras, mark, b);
    // (the preview a compile behind the page chosen: found anywhere, not kept to that page)
    const got = inPage ?? markedPara(text, t.paras, mark);
    return got ? this.alignAt(got.start, got.end, at, inPage ? b : null) : false;
  }

  /** The preview scrolled so the text from `start` to `end` is `at` of the way down, keeping to the page chosen (`b`) when it fits. */
  private alignAt(start: number, end: number, at: number, b: SourceBlock | null): boolean {
    const r = this.view.rangeRects(start, Math.min(end, start + 1))[0];
    if (!r) return false;
    const sc = this.view.scroller;
    this.selfScroll(() => {
      let d = this.view.toScreen(r.x1, r.y1).y - sc.clientHeight * at;
      // (never above the page's start, nor past its end: the page stays in view)
      if (b) {
        const top = this.view.rangeRects(b.start, Math.min(b.end, b.start + 1))[0];
        const last = this.view.rangeRects(Math.max(b.start, b.end - 1), b.end)[0];
        const lo = top ? this.view.toScreen(top.x1, top.y1).y - 24 : -Infinity;
        const hi = last ? this.view.toScreen(last.x1, last.y2).y + 24 - sc.clientHeight : Infinity;
        d = Math.max(lo, Math.min(Math.max(lo, hi), d));
      }
      sc.scrollTop += d;
    });
    return true;
  }

  /** The preview scrolled by itself (nothing to follow for Synchronous Scrolling). */
  private selfScroll(f: () => void): void {
    this.userScrollAt = -Infinity;
    clearTimeout(this.settleTimer);
    f();
  }

  /** The page chosen now (as the preview last showed it). */
  get focusedNode(): string | null { return this.focusNode; }

  /** The characters at the reading line and a little above and below it (Synchronous Scrolling), or null. */
  private readingPlaces(): { mid: number; edges: number[] } | null {
    if (!this.file || !this.blocks.length) return null;
    const sc = this.view.scroller;
    const r = sc.getBoundingClientRect();
    if (r.height <= 0) return null;
    const k = readingLine(sc.scrollTop, sc.scrollHeight - sc.clientHeight, sc.clientHeight, READ_AT);
    const at = (f: number): number | null => {
      const p = this.view.toDoc(r.left + r.width / 2, r.top + r.height * Math.max(0, Math.min(1, f)));
      return this.file!.ed.offsetAt(p.x, p.y);
    };
    const mid = at(k);
    if (mid === null) return null;
    const edges = [at(k - READ_BAND), at(k + READ_BAND)].filter((x): x is number => x !== null);
    return { mid, edges };
  }

  /**
   * The page of the list the preview has been scrolled to, for Synchronous Scrolling (null: stay
   * on the page chosen). See pageToFollow: the page at the reading line, once the scrolling has
   * clearly left the page it started on.
   */
  nodeToFollow(): string | null {
    const at = this.readingPlaces();
    if (!at) return null;
    const from = this.fromFor === this.focusNode ? this.from : null;
    return pageToFollow(this.blocks, at.mid, at.edges, this.focusNode, from);
  }

  /** A page followed: what the next scrolling is measured from (before the compile shows it chosen). */
  followed(node: string): void {
    this.focusNode = node;
    this.from = node;
    this.fromFor = node;
    this.view.redraw();
  }

  /** The person is scrolling (or about to: called before the scroll happens). The first time since a page was chosen, the page at the reading line is noted. */
  private userScrolled(): void {
    this.userScrollAt = performance.now();
    if (this.fromFor !== this.focusNode && this.onScrollSettled) {
      const at = this.readingPlaces();
      this.from = at ? blockAt(this.blocks, at.mid)?.node ?? null : null;
      this.fromFor = this.focusNode;
    }
  }

  /**
   * The preview scrolled. Scrolling the person started (and what goes on from it: a fling, a
   * smooth scroll's tail, close after one another) waits for them to stop; the preview scrolling
   * by itself (a page chosen, a compile shown, a zoom) is left alone, and leaves a wait alone.
   */
  private scrolled(): void {
    if (!this.onScrollSettled) return;
    const now = performance.now();
    if (!this.pressed && now - this.userScrollAt > 300) return;
    this.userScrollAt = now;
    clearTimeout(this.settleTimer);
    // (held: waits for the button to be let go)
    if (this.pressed) { this.movedWhilePressed = true; return; }
    this.settleTimer = window.setTimeout(() => this.onScrollSettled?.(), SCROLL_SETTLE);
  }

  /** Preferences ▸ SI Live Preview changed: drawn again in the look chosen (the white space between pages hidden or shown). */
  applyPrefs(): void {
    const hide = !this.keepSpace && !siPreviewPrefs.whiteSpace;
    if (this.view.hideSpace !== hide) this.setHideSpace(hide);
    this.view.redraw();
  }

  /**
   * Hide white space (a double-click between pages, as in Word): each page's top and bottom
   * margins hidden, or shown again, keeping the text under the pointer where it is. Remembered
   * with the settings (Preferences ▸ SI Live Preview).
   */
  private setHideSpace(hide: boolean, clientY?: number): void {
    const v = this.view;
    if (v.hideSpace !== hide) {
      const r = v.scroller.getBoundingClientRect();
      const y = clientY ?? r.top + v.scroller.clientHeight / 2;
      const d = v.toDoc(r.left + v.scroller.clientWidth / 2, y);
      // (the preview scrolling by itself: Synchronous Scrolling follows no page for it)
      this.userScrollAt = -Infinity;
      clearTimeout(this.settleTimer);
      v.hideSpace = hide;
      v.sizeSpace();
      // the same text under the pointer (the preview scrolling by itself: no page followed)
      const s = v.toScreen(d.x, d.y);
      v.scroller.scrollTop += s.y - (y - r.top);
      // (a scrollbar that came or went: Page Width fitted again)
      v.refit();
      v.paint();
      v.onMove();
      this.placeInput();
    }
    if (!this.keepSpace && siPreviewPrefs.whiteSpace === hide) { siPreviewPrefs.whiteSpace = !hide; siPreviewPrefs.save?.(); }
  }

  /** Write what was typed now (before Undo, before leaving the project). */
  async flush(): Promise<void> {
    clearTimeout(this.writeTimer);
    await this.writeNow();
  }

  // ---------------------------------------------------------------- places

  private block(node: string): SourceBlock | null {
    // (a page's own block: the first, outermost when a page is printed once)
    return this.blocks.find((b) => b.node === node) ?? null;
  }

  private revealNode(node: string): void {
    const b = this.block(node);
    if (!b) return;
    const r = this.view.rangeRects(b.start, Math.min(b.end, b.start + 1))[0];
    if (r) this.view.revealTop(r, 24);
  }

  /** Is the start of this part of the SI in the window? */
  private nodeInView(node: string): boolean {
    const b = this.block(node);
    const r = b && this.view.rangeRects(b.start, Math.min(b.end, b.start + 1))[0];
    return !!r && this.view.shows(r);
  }

  /** Does a stretch's source belong to `lit` (a source, or a whole field "c:<id>|yield")? */
  private isOf(src: string, lit: string): boolean {
    return src === lit || fieldOfSrc(src) === lit;
  }

  /** A place in the text as its source and how far into that source's printed text (`starts`: at the start of a stretch, after a label the program writes and not before it). */
  private placeOf(at: number): { src: string; offset: number; starts?: boolean } | { at: number } {
    const s = spanAt(this.spans, at) ?? this.spans.find((x) => x.end === at) ?? null;
    if (!s || !this.file) return { at };
    const { at: into } = printedOf(this.file.ed.text, this.spans, s.src);
    return { src: s.src, offset: into(at), ...(at === s.start ? { starts: true } : {}) };
  }

  /** Where a kept place is in the text now. */
  private whereIs(p: { src: string; offset: number; starts?: boolean } | { at: number }): number {
    if ('at' in p) return Math.min(p.at, this.file?.ed.text.length ?? 0);
    const mine = this.spans.filter((s) => s.src === p.src).sort((a, b) => a.start - b.start);
    let left = p.offset;
    for (let i = 0; i < mine.length; i++) {
      const len = mine[i].end - mine[i].start;
      const joined = i < mine.length - 1 && !this.file?.ed.text.slice(mine[i].end, mine[i + 1].start).includes('\n');
      if (left < len || (left === len && !(p.starts && left > 0 && joined))) return mine[i].start + left;
      left -= len + (joined ? 0 : 1);
    }
    return mine.length ? mine[mine.length - 1].end : 0;
  }

  // ---------------------------------------------------------------- what is drawn over the text

  private overlay(): ReturnType<DocView['overlay']> {
    const f = this.file;
    const ed = f?.ed;
    const marks: TextMarks = { tints: [], brackets: [], flagged: [] };
    const ACCENT = siAccent(), TINT = siTint();
    if (this.focusNode && siPreviewPrefs.dim) {
      const b = this.block(this.focusNode);
      if (b) marks.focus = { start: b.start, end: b.end, bar: ACCENT };
    } else if (this.focusNode) {
      // (not washed out: the bar alone marks the page)
      const b = this.block(this.focusNode);
      if (b) marks.focus = { start: b.start, end: b.end, bar: ACCENT, wash: false };
    }
    // the person's own text, flagged as text no field holds
    for (const s of this.spans) if (isCustomSrc(s.src)) marks.flagged!.push({ start: s.start, end: s.end, color: CUSTOM, look: siPreviewPrefs.custom });
    // a field lit up: from the SI page, or the text under the pointer
    const lit = this.litFromPage ?? (this.hovered && !isCustomSrc(this.hovered.src) ? this.hovered.src : null);
    if (lit) {
      const locked = !this.litFromPage && !editableSrc(lit);
      const label = this.api.labelOf(lit);
      const mine = this.spans.filter((s) => (this.litFromPage ? this.isOf(s.src, lit) : s.src === lit));
      mine.forEach((s, i) => {
        if (locked) marks.brackets!.push({ start: s.start, end: s.end, color: LOCKED, boxed: true, dashed: true, ...(i ? {} : { label: `Locked: made from ${label}. Click to go to the field` }) });
        else if (siPreviewPrefs.link === 'bracket') marks.brackets!.push({ start: s.start, end: s.end, color: ACCENT, ...(i ? {} : { label }) });
        else {
          marks.tints!.push({ start: s.start, end: s.end, color: TINT });
          if (!i) marks.brackets!.push({ start: s.start, end: s.end, color: ACCENT, label, tagOnly: true });
        }
      });
    }
    const focused = this.focused;
    const picked = this.pickedObj();
    // (a structure picked: no caret beside it, only its handles)
    const showCaret = !!ed && focused && this.caretOn && picked === null && (ed.collapsed || ed.composing !== null);
    return {
      selection: ed && !ed.collapsed && !ed.composing && picked === null ? [ed.start, ed.end] : null,
      caret: showCaret ? ed!.caret() : null,
      squiggles: [], picked, found: this.finder?.open ? this.finder.hits : [], framed: null,
      comments: this.comments.shading(),
      marks,
    };
  }

  // ---------------------------------------------------------------- typing

  /**
   * Whether a change of the text may be made: into a field's own text, or the person's own;
   * never into the words the program makes, nor a change of formatting (the SI page sets it).
   */
  private guard(before: string, after: string, beforeRuns: readonly TextRun[], afterRuns: readonly TextRun[]): boolean {
    this.allowed = null;
    if (!this.editable) { this.api.flash(this.why); return false; }
    if (before === after) {
      // (the same text in another look: formatting, which the SI page's fields keep)
      if (JSON.stringify(beforeRuns) !== JSON.stringify(afterRuns)) this.api.flash('Change formatting on the SI page: the Live Preview takes typing only.');
      return before === after && JSON.stringify(beforeRuns) === JSON.stringify(afterRuns);
    }
    // (where: the editor's selection before the change settles a change that could be in more than one place)
    const ed = this.file?.ed;
    // (an equation put in: where it was put, not where a diff would say, which next to another
    // equation could be on its far side)
    const { start, end, typed } = this.equationHere !== null ? { start: this.equationHere, end: this.equationHere, typed: OBJECT_CHAR } : locateEdit(before, after, ed?.start ?? 0, ed?.end ?? 0);
    let k = editKind(this.spans, start, end, typed, before);
    // (an equation put in at a field's edge: text of the SI's own, as fields hold no equations)
    if (this.equationHere !== null && !(k.kind === 'field' && isCustomSrc(k.src))) k = { kind: 'custom', at: start };
    if (k.kind === 'locked') {
      const why = !k.src ? 'Chemweave writes this (a heading, a number, the layout): it can’t be changed here.'
        : typed.includes('\n') && editableSrc(k.src) ? `${this.api.labelOf(k.src)} holds one paragraph.` : `This is made from ${this.api.labelOf(k.src)}: change it there (click it to go to the field).`;
      this.api.flash(why);
      return false;
    }
    if (k.kind === 'across') { this.api.flash('Change one field at a time: the selection runs into the next one.'); return false; }
    // (its words were replaced and the text shown is still the one before: typed there, the replacement would be lost or misplaced)
    if (k.kind === 'field' && this.replaced.has(k.src)) { this.allowed = null; this.api.flash('The Live Preview is still updating. Try again in a moment.'); return false; }
    this.allowed = k;
    this.pendingEdit = { start, end, typed };
    if (k.kind === 'field' && !isCustomSrc(k.src)) {
      // (the field's text before is the one the last edit left, but for the place of what is taken out)
      const known = typed && start === end ? this.edits.now(k.src) : undefined;
      if (known !== undefined) this.pendingFrom = { marked: known, took: { start: 0, end: 0 } };
      else { const { marked, at } = printedOf(before, this.spans, k.src); this.pendingFrom = { marked, took: { start: at(start), end: at(end) } }; }
    }
    return true;
  }

  /** The fields whose words Replace or Change Case just wrote, with the edit whose compile shows them (`show`). */
  private replaced = new Map<string, number>();

  /**
   * A key that changes a paragraph's settings and none of its words (Backspace at the start of a
   * list item, or of an indented paragraph, takes that off): kept as Home ▸ Paragraph keeps them,
   * as the text shown is made from the stored text each time and would lose it. True for any other change.
   */
  private guardParas(before: RichText, after: RichText): boolean {
    if (rt.plainText(before.runs) !== rt.plainText(after.runs)) return true;
    const n = paraCount(rt.plainText(before.runs)), was = fitParas(before.paras, n), now = fitParas(after.paras, n);
    const at = was.findIndex((x, i) => JSON.stringify(x) !== JSON.stringify(now[i]));
    // (an empty line has no words to keep its look by)
    if (at < 0 || !rt.plainText(before.runs).split('\n')[at]?.trim()) return true;
    const patch: Record<string, unknown> = {};
    for (const key of Object.keys({ ...was[at], ...now[at] }) as (keyof ParaStyle)[]) if (JSON.stringify(was[at][key]) !== JSON.stringify(now[at][key])) patch[key] = now[at][key];
    // (a list taken off: its bullet and number format too, as the Bullets button does)
    if ('list' in patch && !patch.list) { patch.bullet = undefined; patch.scheme = undefined; }
    const look = paraLookOf(patch as Partial<ParaStyle>);
    if (!Object.keys(look).length) { this.api.flash('Chemweave writes this (a heading, a number, the layout): it can’t be changed here.'); return false; }
    void this.paraFormat(look, 'list' in patch ? 'Remove List' : 'pageBreak' in patch ? 'Page Break' : 'Indent', { range: [at, at] });
    return false;
  }

  /** The edits made to each field since it was last written. */
  private edits = new EditLog();
  /** The text of the field of `pendingEdit` before it, and what of it the edit takes out. */
  private pendingFrom: { marked: string; took: TakenOut } | null = null;
  private pendingEdit: { start: number; end: number; typed: string } | null = null;
  /** The name of the next write of custom text's step of Undo (Insert Equation), when it isn't typing. */
  private writeLabel: string | null = null;
  /** Where an equation is being put in (Insert ▸ Equation): there it is text of the SI's own. */
  private equationHere: number | null = null;

  /** A change let through: the stretches moved along, its field or custom text to write. */
  private changed(kind: string): void {
    if (kind === 'text' && this.pendingEdit && this.allowed) {
      const { start, end, typed } = this.pendingEdit;
      const delta = typed.length - (end - start);
      let src: string;
      if (this.allowed.kind === 'custom') {
        if (!typed) { this.pendingEdit = null; this.allowed = null; return; }
        // new text of the person's own, typed where no field is
        const id = newCustomId();
        src = customSrc(id);
        this.fresh.set(id, { id, ...customAnchor(this.file!.ed.text, this.spans, this.blocks, start) });
        this.shift(start, end, delta, null);
        this.edits.other();
        this.spans.push({ start, end: start + typed.length, src });
        this.spans.sort((a, b) => a.start - b.start || a.end - b.end);
      } else if (this.allowed.kind === 'field') {
        src = this.allowed.src;
        this.shift(start, end, delta, src);
        if (isCustomSrc(src) || !this.pendingFrom) this.edits.other();
        else {
          const from = this.pendingFrom;
          this.edits.add(src, this.pendingEdit, from.marked, printedOf(this.file!.ed.text, this.spans, src).marked, from.took);
          // (a long run of edits in different places, with no pause: written as it goes)
          if ((this.edits.of(src)?.steps.length ?? 0) >= MAX_STEPS) void this.writeNow();
        }
        this.pendingFrom = null;
      } else return;
      this.dirty.add(src);
      this.editGen++;
      this.pendingEdit = null;
      this.allowed = null;
      clearTimeout(this.writeTimer);
      this.writeTimer = window.setTimeout(() => void this.writeNow(), WRITE_AFTER);
    }
    this.caretOn = true;
    this.placeInput();
    // (the ribbon and boxes follow the selection: told only when it, or the text, changed, not as the view scrolls)
    const ed = this.file?.ed;
    const where = ed ? `${ed.start}:${ed.end}` : '';
    if (kind === 'text' || where !== this.caretWhere) { this.caretWhere = where; this.onCaret(); }
    if (this.finder?.open) { if (kind === 'text') this.findAgain(); else this.finder.showCount(); }
    this.view.redraw();
  }

  /** The stretches after an edit of [start, end) by `delta` characters: the one edited (`into`) grows or shrinks. */
  private shift(start: number, end: number, delta: number, into: string | null): void {
    this.spans = shiftSpans(this.spans, start, end, delta, into);
    // (the pages' stretches and the custom text's places move along too: the wash and new custom text's places use them)
    const put = end - start + delta;
    const move = (x: number, edge: 'start' | 'end'): number => (x < start || (x === start && (edge === 'start' || end > start)) ? x : x >= end ? x + delta : edge === 'start' ? start : start + put);
    this.blocks = this.blocks.map((b) => ({ ...b, start: move(b.start, 'start'), end: move(b.end, 'end') }));
    this.custom = this.custom.map((c) => ({ ...c, start: move(c.start, 'start'), end: move(c.end, 'end') }));
  }

  /** Write the fields and custom text typed into. */
  private writeNow(): Promise<void> {
    const job = this.writing.then(() => this.writeDirty());
    this.writing = job.catch(() => {});
    return job;
  }

  private async writeDirty(): Promise<void> {
    if (!this.file || (!this.dirty.size && !this.fresh.size)) return;
    // (the text and its stretches as they are now: keys typed while this writes move the live ones)
    const text = this.file.ed.text;
    const doc = this.file.t;
    const spans = this.spans.map((x) => ({ ...x }));
    const gen = this.editGen;
    const owner = this.owner;
    const srcs = [...this.dirty];
    this.dirty.clear();
    const edits = this.edits;
    this.edits = new EditLog();
    this.busy = true;
    let wrote = true;
    const again = this.stuck;
    this.stuck = false;
    try { wrote = await this.writeEach(text, spans, srcs, owner, doc, edits); } finally { this.busy = false; }
    // (its project was closed while this was written)
    if (this.isClosed(owner)) { this.giveUp(); this.showWaiting(); return; }
    // (what couldn't be written waits, with the text shown as it was typed: tried again with the next letter, or by itself, less and less often)
    if (this.stuck) {
      // (said once, not at each try)
      if (!again) this.api.flash(`Could not save the change: ${this.stuckWhy}. What you typed stays in the Live Preview and is saved as soon as it can be.`, 8000);
      this.retryAfter = Math.min(60_000, this.retryAfter * 2 || 5_000);
      clearTimeout(this.writeTimer);
      this.writeTimer = window.setTimeout(() => void this.writeNow(), this.retryAfter);
      // (another project's text that came meanwhile doesn't wait for this one's)
      if (this.waiting && this.waiting.owner !== owner) { const w = this.waiting; this.waiting = null; this.show(w); }
      return;
    }
    this.retryAfter = 0;
    this.forgetTried();
    this.writtenGen = Math.max(this.writtenGen, gen);
    if (this.bumpPending && !this.dirty.size && !this.fresh.size) { this.bumpPending = false; this.writtenGen = this.editGen; }
    // (nothing to write, as a letter typed and taken out again: no compile follows, and the text
    // shown is the stored text already, so commands waiting for it go ahead)
    if (wrote) this.realGen = gen;
    if (!wrote && gen === this.editGen && !this.dirty.size && !this.fresh.size) {
      // (unless an earlier write's compile isn't shown yet: it would be dropped as older, so ask for a new one)
      if (this.shownGen < this.realGen) this.api.refresh();
      else { this.shownGen = Math.max(this.shownGen, gen); this.releaseShown(); }
    }
    this.showWaiting();
  }

  /**
   * After a write of the preview's own (formatting, Replace) begun at edit `gen0`: one edit more,
   * and written, unless there was typing while it was saved (that isn't written yet: the
   * compile after this write doesn't have it, so it isn't shown until the typing is written too).
   */
  private bumpWritten(gen0: number): void {
    const typed = this.editGen !== gen0;
    this.editGen++;
    this.realGen = this.editGen;
    // (typing already written while this one saved: all written; typing still to write: its write says so)
    if (!typed || (!this.dirty.size && !this.fresh.size && !this.busy)) this.writtenGen = this.editGen;
    else this.bumpPending = true;
  }

  /** Commands waiting for the stored text to be shown (ready()) go ahead, once it is. */
  private releaseShown(): void {
    if (this.shownGen >= this.editGen && this.shownWaiters.length) { const w = this.shownWaiters; this.shownWaiters = []; for (const go of w) go(); }
  }

  /** A compile that came while typing or writing, shown now (when nothing waits to be written). */
  private showWaiting(): void {
    const w = this.waiting;
    if (!w || this.dirty.size || this.fresh.size || this.busy || this.file?.ed.composing != null) return;
    this.waiting = null;
    this.show(w);
  }

  /** Something typed couldn't be written (a full disk, a locked file): it is kept, and written again later. */
  private stuck = false;
  private retryAfter = 0;
  /** Whether a write's failure is one that may be over when it is tried again. */
  private mayPass(e: unknown): boolean {
    if ((e as { isKept?: unknown } | null)?.isKept !== true) return false;
    this.stuckWhy = (e instanceof Error ? e.message : String(e)).replace(/\.$/, '');
    return true;
  }
  private stuckWhy = '';
  /** The fields whose write failed so, as they were stored when it was first tried: the edit is of that text, not of one changed since. */
  private tried = new Map<string, { printed: string; raw: string }>();
  /** The fields and custom text that couldn't even be read then: what is stored, once it can be, may not be what was typed into. */
  private unread = new Set<string>();
  /** The custom text whose write failed so, and the one written since the last compile shown, as stored then (customKey). */
  private triedCustom = new Map<string, string>();
  private writtenCustom = new Map<string, string>();
  /** What the text shown was compiled from, as stored then (CompiledSi.stored). */
  private asStored: CompiledSi['stored'];
  /** Whether what is stored now (`raw`) is no longer what the text shown was compiled from. */
  private changedSinceShown(src: string, raw: string): boolean { const was = this.asStored?.get(src); return was !== undefined && was !== raw; }
  private forgetTried(): void { this.tried.clear(); this.unread.clear(); this.triedCustom.clear(); }

  /** The words typed in a field since it was last shown as stored, for a message about ones that can't be kept. */
  private wordsTyped(src: string): string {
    const of = (text: string, spans: readonly SourceSpan[]) => spans.filter((x) => x.src === src).map((x) => text.slice(x.start, x.end)).join('');
    const was = of(this.base.text, this.base.spans), now = of(this.file?.ed.text ?? '', this.spans);
    let a = 0, b = 0;
    while (a < now.length && a < was.length && now[a] === was[a]) a++;
    while (b < now.length - a && b < was.length - a && now[now.length - 1 - b] === was[was.length - 1 - b]) b++;
    const typed = now.slice(a, now.length - b) || now;
    return typed.length > 2000 ? `${typed.slice(0, 2000)}…` : typed;
  }

  /** A write failed since the last compile shown: the next shows the stored text, whenever it was started. */
  private failed = false;

  /** Whether anything was written (or a write failed). */
  private async writeEach(text: string, spans: SourceSpan[], srcs: string[], owner: unknown, doc: DocText, edits: EditLog): Promise<boolean> {
    const ownCaptions = this.ownCaptions;
    const customs: { id: string; text: string; math?: string[] }[] = [];
    let failed = false;
    let wrote = false;
    for (const src of srcs) {
      if (isCustomSrc(src)) {
        // (its equations with it: the LaTeX of each, from the document's objects)
        customs.push({ id: customIdOf(src), ...customPiece(doc, spans.filter((s) => s.src === src).map((s): [number, number] => [s.start, s.end])) });
        continue;
      }
      // (its project was closed while the one before was written)
      if (this.isClosed(owner)) break;
      const tried = this.tried.get(src);
      let before = tried ?? this.written.get(src);
      if (!before || tried) {
        // (a field that can't be read now: said, and the stored text shown again)
        let raw: string | null;
        try { raw = await this.api.read(src, owner); } catch (e) {
          if (this.mayPass(e)) { this.stuck = true; if (!tried) this.unread.add(src); this.dirty.add(src); this.edits.putBack(src, edits.of(src)); continue; }
          failed = true;
          this.api.flash(`Could not save the change: ${e instanceof Error ? e.message : String(e)}`, 8000);
          continue;
        }
        const shown = tried ?? { printed: printedOf(this.base.text, this.base.spans, src).marked, raw: raw ?? '' };
        if (tried ? shown.raw !== (raw ?? '') : this.unread.has(src) && this.changedSinceShown(src, shown.raw)) {
          failed = true;
          this.tried.delete(src);
          this.unread.delete(src);
          this.api.flash(`${this.api.labelOf(src)} was changed meanwhile, so what you typed could not be saved there: “${this.wordsTyped(src)}”`, 30000);
          continue;
        }
        this.unread.delete(src);
        before = shown;
      }
      const now = printedOf(text, spans, src).marked;
      // (each edit on its own: two in one write leave what is between them as stored)
      const next = applyEdits(before.raw, before.printed, now, markupOf(src), edits.of(src), keptCaptionsOf(src, ownCaptions));
      if (next === null) {
        this.api.flash(`That edit affects auto-generated text, so it was not saved to ${this.api.labelOf(src)}. Edit it on the SI page instead.`, 8000);
        failed = true;
        continue;
      }
      if (next === before.raw) continue;
      if (this.isClosed(owner)) break;
      try {
        wrote = true;
        await this.api.write(src, next, owner, before.raw);
        this.written.set(src, { printed: now, raw: next });
        this.tried.delete(src);
      } catch (e) {
        if (this.mayPass(e)) { this.stuck = true; this.tried.set(src, before); this.dirty.add(src); this.edits.putBack(src, edits.of(src)); continue; }
        failed = true;
        // (a write that was refused has said why already)
        if (!(e instanceof Error && e.name === 'SaidAlready')) this.api.flash(`Could not save the change: ${e instanceof Error ? e.message : String(e)}`, 8000);
      }
    }
    if (customs.length && !this.isClosed(owner)) {
      wrote = true;
      // (the places of the new pieces written now; one typed since waits for its own write)
      const fresh = new Map([...this.fresh].filter(([id]) => customs.some((c) => c.id === id)));
      for (const id of fresh.keys()) this.fresh.delete(id);
      // (as each is stored when this reads it, and those another program changed since what was typed was typed there)
      const stored = new Map<string, string>(), meanwhile = new Set<string>();
      const changedSince = (id: string, old: CustomText | undefined): boolean => {
        const was = this.triedCustom.get(id);
        if (was !== undefined) return was !== customKey(old);
        if (!this.unread.has(customSrc(id)) || fresh.has(id) || this.gone.has(id)) return false;
        return this.writtenCustom.has(id) ? this.writtenCustom.get(id) !== customKey(old) : this.changedSinceShown(customSrc(id), customKey(old));
      };
      const label = this.writeLabel ?? undefined, gone = new Map(this.gone);
      this.writeLabel = null;
      await this.api.writeCustom((items) => {
        let out = [...items];
        for (const c of customs) {
          const old = out.find((x) => x.id === c.id);
          stored.set(c.id, customKey(old));
          if (changedSince(c.id, old)) { meanwhile.add(c.id); continue; }
          const put = (x: Omit<CustomText, 'text' | 'math'>): CustomText => { const { math: _m, ...rest } = x as CustomText; return { ...rest, text: c.text, ...(c.math ? { math: c.math } : {}) }; };
          if (old && c.text) out = out.map((x) => (x.id === c.id ? put(x) : x));
          else if (old) { this.gone.set(c.id, old); out = out.filter((x) => x.id !== c.id); }
          else {
            // (new, or taken out to nothing and typed again: where it was put)
            const at = fresh.get(c.id) ?? this.gone.get(c.id);
            if (at && c.text) { out.push(put({ ...at, id: c.id })); this.gone.delete(c.id); }
            // (new and taken out to nothing before it was first written: its place kept, for the text typed again there)
            else if (at) this.gone.set(c.id, { ...at, id: c.id, text: '' });
          }
        }
        // (a note typed after one taken out stays where it is)
        return followGone(out, this.gone);
      }, owner, label).then(() => {
        for (const c of customs) {
          this.triedCustom.delete(c.id);
          this.unread.delete(customSrc(c.id));
          if (!meanwhile.has(c.id)) { this.writtenCustom.set(c.id, customKey(c.text ? c : undefined)); continue; }
          failed = true;
          this.api.flash(`Your text was changed meanwhile, so what you typed could not be saved there: “${this.wordsTyped(customSrc(c.id))}”`, 30000);
        }
      }, (e) => {
        if (this.mayPass(e)) {
          this.stuck = true;
          for (const c of customs) {
            this.dirty.add(customSrc(c.id));
            const as = stored.get(c.id);
            if (as === undefined) { if (!this.triedCustom.has(c.id)) this.unread.add(customSrc(c.id)); } else if (!this.triedCustom.has(c.id)) this.triedCustom.set(c.id, as);
          }
          for (const [id, at] of fresh) if (!this.fresh.has(id)) this.fresh.set(id, at);
          this.gone = gone;
          this.writeLabel ??= label ?? null;
          return;
        }
        failed = true; if (!(e instanceof Error && e.name === 'SaidAlready')) this.api.flash(`Could not save your text: ${e instanceof Error ? e.message : String(e)}`, 8000); });
    }
    // (after a failure: the stored text again, from the compile waiting or a new one)
    if (failed) {
      this.failed = true;
      // (one started before the newest edit can't stand in for it: commands waiting for the stored text would wait on)
      if (this.waiting?.gen !== undefined && this.waiting.gen < this.editGen) this.waiting = null;
      if (!this.waiting) this.api.refresh();
    }
    return wrote || failed;
  }

  // ---------------------------------------------------------------- keys, pointer

  private wire(): void {
    const ta = this.ta, v = this.view;
    ta.addEventListener('keydown', (e) => this.onKey(e));
    ta.addEventListener('beforeinput', (e) => this.beforeInput(e));
    // (an input method's typing, as typing is: not over a structure picked, and off a structure's place)
    let refused = false;
    ta.addEventListener('compositionstart', () => {
      refused = !!this.pickedStructure;
      if (refused) { this.api.flash(PICKED_TYPING); return; }
      this.offAnchor();
      this.file?.ed.compositionStart();
    });
    ta.addEventListener('compositionupdate', (e) => { if (!refused) this.file?.ed.compositionUpdate(e.data ?? ''); });
    ta.addEventListener('compositionend', (e) => { if (!refused) this.file?.ed.compositionEnd(e.data ?? ''); refused = false; this.syncInput(); this.showWaiting(); });
    ta.addEventListener('copy', (e) => this.copy(e, false));
    ta.addEventListener('cut', (e) => { if (this.pickedStructure) { e.preventDefault(); this.api.flash(PICKED_TYPING); return; } this.copy(e, true); });
    ta.addEventListener('paste', (e) => {
      e.preventDefault();
      // (Ctrl+V keeps the copied bold, italics, underline, sub- and superscripts, as Word's Keep Source Formatting; Ctrl+Shift+V just before, the text only)
      const plain = performance.now() - this.plainPasteAt < 1000;
      this.plainPasteAt = -Infinity;
      if (this.pickedStructure) { this.api.flash(PICKED_TYPING); return; }
      if (this.api.copyRefused?.()) { this.api.flash(NO_TEXT_IN_DRAWING); return; }
      this.offAnchor();
      // (an object character pasted as a letter would be an equation's place with no equation: left out)
      const t = (e.clipboardData?.getData('text/plain') ?? '').replace(/\uFFFC/g, '');
      const html = e.clipboardData?.getData('text/html') ?? '';
      if (html && !plain) void this.pasteFormatted(html, t);
      else if (t) this.file?.ed.pastePlain(t);
      // (in the Windows app, a drawing copied here as an object for Word has its SMILES only as "SMILES": that, for the file still shown)
      else if (pasteLacksText(e.clipboardData)) { const f = this.file; void nativeText().catch(() => '').then((s) => { if (s && f && this.file === f) f.ed.pastePlain(s.replace(/\uFFFC/g, '')); }); }
    });
    ta.addEventListener('focus', () => { this.startBlink(); v.redraw(); });
    ta.addEventListener('blur', () => { clearInterval(this.blink); v.redraw(); void this.flush(); });
    const scroller = v.scroller;
    // (Synchronous Scrolling: scrolling the person does, told from the preview scrolling itself)
    scroller.addEventListener('wheel', (e) => {
      // (Ctrl+wheel zooms; a button let go of where the preview didn't hear it)
      if (e.ctrlKey || e.metaKey) return;
      if (this.pressed && !(e.buttons & 1)) release();
      this.userScrolled();
    }, { passive: true });
    scroller.addEventListener('touchstart', () => this.userScrolled(), { passive: true });
    scroller.addEventListener('touchmove', () => this.userScrolled(), { passive: true });
    scroller.addEventListener('pointerdown', (e) => {
      if (!dragPress(e)) return;
      this.pressed = true;
      this.movedWhilePressed = false;
      this.userScrolled();
    });
    const release = (): void => {
      if (!this.pressed) return;
      this.pressed = false;
      // (let go after scrolling with it held: the wait starts from now; a plain click chooses its own page)
      if (!this.movedWhilePressed) return;
      this.movedWhilePressed = false;
      this.userScrolled();
      this.scrolled();
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('blur', release);
    scroller.addEventListener('scroll', () => this.scrolled(), { passive: true });
    scroller.addEventListener('pointerdown', (e) => this.down(e));
    scroller.addEventListener('pointermove', (e) => this.move(e));
    scroller.addEventListener('pointerup', (e) => this.up(e));
    // (the drag lost: a column border dragged goes back)
    scroller.addEventListener('pointercancel', () => this.endColDrag(false));
    scroller.addEventListener('lostpointercapture', () => this.endColDrag(false));
    scroller.addEventListener('pointerleave', () => { if (this.hovered) { this.hovered = null; this.api.hoverSource(null); v.redraw(); } scroller.style.cursor = ''; scroller.title = ''; });
    scroller.addEventListener('dblclick', (e) => {
      // between pages: the white space hidden, or shown again (Word's double-click)
      const space = this.spaceAt(e);
      if (space) { e.preventDefault(); this.setHideSpace(space === 'hide', e.clientY); this.hoverSpace(e); return; }
      // a column border: the column to its left fits its text again (Word's double-click on a border)
      const border = this.editable && !this.brush ? this.colBorderAt(e) : null;
      const table = border ? this.tableRefs.get(border.obj) : undefined;
      if (border && table) { e.preventDefault(); this.api.resizeColumns?.(table, { fit: border.k - 1 }, this.owner); return; }
      const ref = this.structureUnder(e);
      if (ref) { e.preventDefault(); this.api.editStructure(ref.key); return; }
      const at = this.offsetAt(e);
      // an equation: the equation window on it
      const eq = at !== null ? this.equationUnder(at) : null;
      if (eq !== null) { e.preventDefault(); void this.editEquation(eq); return; }
      if (at !== null) this.file?.ed.selectWord(at);
    });
    scroller.addEventListener('contextmenu', (e) => this.contextMenu(e));
  }

  private startBlink(): void {
    clearInterval(this.blink);
    this.caretOn = true;
    this.blink = window.setInterval(() => { this.caretOn = !this.caretOn; this.view.redraw(); }, 530);
  }

  /** The place in the text at a pointer, or null off the pages. */
  private offsetAt(e: PointerEvent | MouseEvent): number | null {
    return this.placeAt(e)?.offset ?? null;
  }

  /** The place for the caret at a pointer, with the line it is on, or null off the pages. */
  private placeAt(e: PointerEvent | MouseEvent): Place | null {
    if (!this.file) return null;
    const p = this.view.toDoc(e.clientX, e.clientY);
    return this.file.ed.placeAt(p.x, p.y);
  }

  /**
   * The stretch whose characters are under a pointer (not just nearest to it). A paragraph's lines
   * count as meeting (the gaps between them shared out), so moving between them never loses it.
   */
  private spanUnder(e: PointerEvent | MouseEvent): SourceSpan | null {
    const at = this.offsetAt(e);
    if (at === null) return null;
    const p = this.view.toDoc(e.clientX, e.clientY);
    for (const o of [at, at - 1]) {
      if (o < 0) continue;
      const r = this.view.rangeRects(o, o + 1, true)[0];
      if (r && p.x >= r.x1 - 1 && p.x <= r.x2 + 1 && p.y >= r.y1 && p.y <= r.y2) return spanAt(this.spans, o);
    }
    return null;
  }

  // ---------------------------------------------------------------- column borders

  /**
   * The column border of one of the SI's tables under a pointer (within a few pixels): its table,
   * which border (k, 1 to the number of columns: the right edge of column k − 1; the table's left
   * edge isn't one, nor a line inside a cell spanning columns), the columns' edges, and the row's
   * left in the document. Null elsewhere.
   */
  private colBorderAt(e: PointerEvent | MouseEvent): { obj: number; k: number; xs: number[]; left: number; page: number } | null {
    if (!this.file || !this.tableRefs.size || !this.api.resizeColumns) return null;
    const p = this.view.toDoc(e.clientX, e.clientY);
    const lay = this.file.layout();
    const tol = 4 / Math.max(this.view.zoom, 0.1);
    for (const [obj, tb] of lay.tables) {
      if (tb.depth || !this.tableRefs.has(obj)) continue;
      const o = this.file.t.objects[obj];
      const td = o?.kind === 'table' ? o.table : null;
      const n = tb.xs.length - 1;
      for (const [i, row] of tb.rows.entries()) {
        if (p.y < row.y || p.y > row.y + (tb.hs[i] ?? 0) || p.x < row.x - tol || p.x > row.x + tb.xs[n] + tol) continue;
        let best = -1, dist = tol;
        for (let k = 1; k <= n; k++) { const d = Math.abs(p.x - (row.x + tb.xs[k])); if (d <= dist) { best = k; dist = d; } }
        // (inside a cell across columns no line is drawn: the click is the cell's)
        const inside = td && best > 0 && best < n && borderInsideSpan(td, i, best);
        if (best > 0 && !inside) return { obj, k: best, xs: tb.xs, left: row.x, page: row.page };
      }
    }
    return null;
  }

  /**
   * A press on a column border: the drag starts once the pointer moves a few pixels (a click or
   * double-click alone changes nothing), the border keeping its distance from the pointer.
   */
  private startColDrag(b: NonNullable<ReturnType<SiPreview['colBorderAt']>>, e: PointerEvent): void {
    const ref = this.tableRefs.get(b.obj);
    if (!ref) return;
    const MIN = 18;
    const n = b.xs.length - 1;
    const page = this.file!.layout().pages[b.page];
    const textW = page ? page.w - page.setup.left - page.setup.right : b.xs[n];
    // (an inside border between its two columns; the right edge no wider than the text, unless the table already is)
    // (centered on the page, as SI tables are unless their alignment was changed)
    const line = this.file!.layout().text.lines.find((l) => l.pieces.some((g) => g.obj === b.obj));
    const centered = !!line && paraStyleAt(this.file!.t, line.para).align === 'center';
    const { lo, hi } = borderDragRange(b.xs, b.k, b.left, textW, MIN, centered);
    // (Escape, in the preview's keys, puts it back)
    this.ta.focus({ preventScroll: true });
    const at = b.left + b.xs[b.k];
    this.colDrag = { ref, k: b.k, xs: b.xs, left: b.left, top: page?.top ?? 0, page: b.page, centered, textW, lo, hi, x: at, grab: this.pointerX(e.clientX, b.page) - at, from: { x: e.clientX, y: e.clientY }, started: false, guide: null, tip: null };
    this.view.scroller.setPointerCapture(e.pointerId);
  }

  /** How far across page `page` the pointer is (points). */
  private pointerX(clientX: number, page: number): number {
    const box = this.file!.layout().pages[page];
    return box ? this.view.xOnPage(clientX, box) : this.view.toDoc(clientX, 0).x;
  }

  private moveColDrag(e: PointerEvent): void {
    const d = this.colDrag!;
    if (!d.started) {
      if (Math.hypot(e.clientX - d.from.x, e.clientY - d.from.y) < 3) return;
      d.started = true;
      d.guide = document.createElement('div');
      d.guide.className = 'si-col-guide';
      d.tip = document.createElement('div');
      d.tip.className = 'si-col-tip';
      this.host.append(d.guide, d.tip);
    }
    // (across the table's own page: the pointer may be nearer the page beside it)
    d.x = Math.max(d.lo, Math.min(d.hi, this.pointerX(e.clientX, d.page) - d.grab));
    const sc = this.view.scroller.getBoundingClientRect(), host = this.host.getBoundingClientRect();
    // (on the page the table is on: the pointer may be over the page beside it)
    const x = sc.left - host.left + this.view.toScreen(d.x, d.top).x;
    d.guide!.style.left = `${Math.round(x)}px`;
    d.guide!.style.top = `${sc.top - host.top}px`;
    d.guide!.style.height = `${sc.height}px`;
    const w = d.xs[d.k] - d.xs[d.k - 1] + borderWidthChange(d.x - d.left - d.xs[d.k], d.k, d.xs, d.textW, d.centered);
    d.tip!.textContent = `${Number(inchesShown(w / 72)).toFixed(2)} ${lengthUnit()}`;
    d.tip!.style.left = `${Math.round(x + 6)}px`;
    d.tip!.style.top = `${Math.round(e.clientY - host.top - 24)}px`;
  }

  /** Let go of a column border (`keep`), or Escape: the new widths written, as one step of Undo. */
  private endColDrag(keep: boolean): void {
    const d = this.colDrag;
    if (!d) return;
    this.colDrag = null;
    d.guide?.remove();
    d.tip?.remove();
    const moved = borderWidthChange(d.x - (d.left + d.xs[d.k]), d.k, d.xs, d.textW, d.centered);
    if (!keep || !d.started || Math.abs(moved) < 0.01) return;
    const widths = d.xs.slice(1).map((x, i) => x - d.xs[i]);
    widths[d.k - 1] += moved;
    // (an inside border: the column to its right gives or takes the same, so the table keeps its width)
    if (d.k < widths.length) widths[d.k] -= moved;
    this.api.resizeColumns?.(d.ref, { widths, shift: { col: d.k - 1, by: moved } }, this.owner);
  }

  // ---------------------------------------------------------------- structures

  /** The object showing the picked structure or figure (null: none picked). */
  private pickedObj(): number | null {
    return this.pickedStructure ? this.structures.find((x) => x.key === this.pickedStructure)?.obj ?? null : null;
  }

  /** The structure or figure under a pointer (its box on the page), or null. */
  private structureUnder(e: PointerEvent | MouseEvent): SiStructureRef | null {
    if (!this.file || !this.structures.length) return null;
    const p = this.view.toDoc(e.clientX, e.clientY);
    const lay = this.file.layout();
    // (front first: the last placed is drawn over the others)
    for (const o of [...lay.objects].reverse()) {
      if (p.x < o.x || p.x > o.x + o.w || p.y < o.y || p.y > o.y + o.h) continue;
      const ref = this.structures.find((x) => x.obj === o.id);
      // (one behind the text: a click on the text over it goes to the text)
      if (ref && o.wrap === 'behind' && this.spanUnder(e)) continue;
      if (ref) return ref;
    }
    return null;
  }

  /** Pick a compound's structure or a figure: its page chosen in the list, its handles shown, its Picture Format tab. */
  private pickStructure(ref: SiStructureRef): void {
    this.pickedStructure = ref.key;
    // (the text selected before is no longer shown as selected, so no command acts on it)
    const ed = this.file?.ed;
    if (ed && !ed.collapsed) ed.setCaret(ed.focus);
    const at = this.objectOffset(ref.obj);
    const b = at === null ? null : blockAt(this.blocks, at);
    if (b && b.node !== this.focusNode) this.api.pick(b.node);
    this.api.structureChosen(ref.key);
    this.view.redraw();
  }

  /**
   * The caret off a floating structure's place at the start of a paragraph (that character is no
   * field's: typing before it would be text of the preview's own), to just after it.
   */
  private offAnchor(): void {
    const ed = this.file?.ed;
    if (!ed || !ed.collapsed || !this.structures.length) return;
    const at = ed.start;
    if (at > 0 && ed.text[at - 1] !== '\n') return;
    let i = 0;
    for (const r of this.file!.t.runs) {
      if (i === at) { if (r.obj !== undefined && this.structures.some((x) => x.obj === r.obj)) ed.setCaret(at + 1); return; }
      i += r.text.length;
      if (i > at) return;
    }
  }

  /** Where the picked structure or figure is in the text (the caret goes on from there when it is let go by the arrows). */
  private pickedAt(): number | null {
    const id = this.pickedObj();
    return id === null ? null : this.objectOffset(id);
  }

  /** Let go of the structure picked (another figure was picked on the SI page). */
  letGo(): void { this.unpickStructure(); }

  private unpickStructure(): void {
    if (!this.pickedStructure) return;
    this.pickedStructure = null;
    this.api.structureChosen(null);
    this.view.redraw();
  }

  /** Where an object's character is in the text. */
  private objectOffset(id: number): number | null {
    let at = 0;
    for (const r of this.file?.t.runs ?? []) { if (r.obj === id) return at; at += r.text.length; }
    return null;
  }

  /** Right-click: on a structure, it is picked and its menu shows; on a link or an equation, theirs. */
  private contextMenu(e: MouseEvent): void {
    const ref = this.structureUnder(e);
    if (!ref) { this.textMenu(e); return; }
    e.preventDefault();
    this.ta.focus({ preventScroll: true });
    this.pickStructure(ref);
    this.api.structureMenu(ref.key, e.clientX, e.clientY);
  }

  private down(e: PointerEvent): void {
    // (not Control-click on a Mac, that system's right-click: its menu, not a caret or a drag)
    if (!dragPress(e) || !this.file) return;
    // on a table's column border: dragged to a new width, as in Word
    const border = this.editable && !this.brush ? this.colBorderAt(e) : null;
    if (border) { e.preventDefault(); this.startColDrag(border, e); return; }
    // a structure clicked: picked (no caret goes beside it)
    const ref = this.structureUnder(e);
    if (ref) {
      e.preventDefault();
      this.ta.focus({ preventScroll: true });
      this.pickStructure(ref);
      return;
    }
    // between pages: nothing happens on a click there (a double-click hides or shows the white space)
    if (this.spaceAt(e)) { e.preventDefault(); return; }
    const at = this.offsetAt(e);
    if (at === null) return;
    // Ctrl+click (⌘-click) on a link follows it, as in Word
    const link = (e.ctrlKey || e.metaKey) && !this.brush ? this.linkAtPointer(e) : null;
    if (link) { e.preventDefault(); void followLink(link); return; }
    e.preventDefault();
    this.unpickStructure();
    this.ta.focus({ preventScroll: true });
    this.file.ed.setCaret(this.placeAt(e) ?? at, e.shiftKey);
    this.drag = { from: at };
    const s = this.spanUnder(e);
    this.downAt = { x: e.clientX, y: e.clientY, src: s?.src ?? null };
    this.view.scroller.setPointerCapture(e.pointerId);
  }

  private move(e: PointerEvent): void {
    if (this.colDrag) { this.moveColDrag(e); return; }
    if (this.drag && this.file && e.buttons & 1) {
      const at = this.placeAt(e);
      if (at !== null) this.file.ed.setCaret(at, true);
      return;
    }
    if (this.hoverSpace(e)) {
      if (this.hovered) { this.hovered = null; this.api.hoverSource(null); this.view.redraw(); }
      return;
    }
    // over a table's column border: the pointer says it can be dragged
    if (this.editable && !this.brush && this.colBorderAt(e)) {
      this.view.scroller.style.cursor = 'col-resize';
      const tip = 'Drag to change the column’s width. Double-click to fit the column to its text.';
      if (this.view.scroller.title !== tip) this.view.scroller.title = tip;
      if (this.hovered) { this.hovered = null; this.api.hoverSource(null); this.view.redraw(); }
      return;
    }
    const s = this.spanUnder(e);
    const link = this.linkAtPointer(e);
    const tip = link ? linkTip(link, true) : '';
    if (this.view.scroller.title !== tip) this.view.scroller.title = tip;
    const same = (s?.src ?? null) === (this.hovered?.src ?? null);
    this.hovered = s;
    this.view.scroller.style.cursor = this.brush && (s || this.view.onPage(e.clientX, e.clientY)) ? BRUSH : this.structureUnder(e) ? 'default' : s && this.editable && !editableSrc(s.src) && !isCustomSrc(s.src) ? 'pointer' : s || this.view.onPage(e.clientX, e.clientY) ? IBEAM : '';
    if (!same) { this.api.hoverSource(s && !isCustomSrc(s.src) ? s.src : null); this.view.redraw(); }
  }

  /** Between pages: what a double-click there does, as the pointer and its tooltip (null: not between pages). */
  private spaceAt(e: MouseEvent): 'hide' | 'show' | null {
    return this.keepSpace ? null : this.view.spaceAt(e.clientX, e.clientY);
  }

  /** The pointer and tooltip for between pages (or neither); whether the pointer is there. */
  private hoverSpace(e: MouseEvent): boolean {
    const sc = this.view.scroller;
    const space = this.spaceAt(e);
    const tip = space === 'hide' ? 'Double-click to hide white space' : space === 'show' ? 'Double-click to show white space' : '';
    if (sc.title !== tip) sc.title = tip;
    if (space) sc.style.cursor = space === 'hide' ? HIDE_SPACE_CURSOR : SHOW_SPACE_CURSOR;
    else if (sc.style.cursor === HIDE_SPACE_CURSOR || sc.style.cursor === SHOW_SPACE_CURSOR) sc.style.cursor = '';
    return !!space;
  }

  private up(e: PointerEvent): void {
    if (this.colDrag) { this.endColDrag(true); return; }
    const d = this.downAt;
    this.drag = null;
    this.downAt = null;
    if (!d || !this.file) return;
    const still = Math.abs(e.clientX - d.x) < 4 && Math.abs(e.clientY - d.y) < 4;
    if (this.brush) { this.paintHere(); return; }
    if (!still) return;
    const at = this.file.ed.focus;
    // a click: its page chosen in the list; on words the program makes, its field
    const b = blockAt(this.blocks, at);
    if (b && b.node !== this.focusNode) this.api.pick(b.node);
    if (d.src && this.editable && !editableSrc(d.src) && !isCustomSrc(d.src)) this.api.goToSource(d.src);
  }

  private onKey(e: KeyboardEvent): void {
    const ed = this.file?.ed;
    if (!ed) return;
    // Page Up, Page Down: the preview scrolls a window's height (the caret stays)
    if ((e.key === 'PageUp' || e.key === 'PageDown') && !ctrlKeyOf(e)) {
      e.preventDefault();
      e.stopPropagation();
      this.userScrolled();
      const sc = this.view.scroller;
      sc.scrollTop += (e.key === 'PageDown' ? 1 : -1) * sc.clientHeight * 0.9;
      return;
    }
    if (e.isComposing || e.keyCode === 229) { e.stopPropagation(); return; }
    // (keys the preview takes go no further; the rest go on to the SI pane's and the app's: Ctrl+Shift+L, Ctrl+S, F7)
    const run = (f: () => void): void => { e.preventDefault(); e.stopPropagation(); f(); };
    const ctrl = e.ctrlKey || e.metaKey;
    const shift = e.shiftKey;
    // (on a Mac, Option goes by words and ⌘ to the ends of the line and the text, as in Document mode)
    const mac = /mac|iphone|ipad/i.test(navigator.platform);
    const word = mac ? e.altKey : e.ctrlKey;
    const option = mac && e.altKey && !ctrl;
    const moves: Record<string, Parameters<typeof ed.move>[0]> = mac && e.metaKey ? { ArrowLeft: 'lineStart', ArrowRight: 'lineEnd', ArrowUp: 'textStart', ArrowDown: 'textEnd', Home: 'lineStart', End: 'lineEnd' } : { ArrowLeft: word ? 'wordLeft' : 'left', ArrowRight: word ? 'wordRight' : 'right', ArrowUp: 'up', ArrowDown: 'down', Home: e.ctrlKey ? 'textStart' : 'lineStart', End: e.ctrlKey ? 'textEnd' : 'lineEnd' };
    // a structure or figure picked: Escape lets it go, the arrows go on from it; it can't be deleted
    // or typed over here (its page has it), and nothing is typed, pasted or cut at the caret hidden meanwhile
    if (this.colDrag && e.key === 'Escape') return run(() => this.endColDrag(false));
    if (this.brush && e.key === 'Escape' && !ctrl) return run(() => this.stopPainting());
    if (this.pickedStructure && (!e.altKey || option)) {
      const k = e.key.toLowerCase();
      if (e.key === 'Escape' && !ctrl) return run(() => this.unpickStructure());
      if (e.key === 'Delete' || e.key === 'Backspace') return run(() => this.api.flash(this.pickedStructure?.startsWith('f:') ? 'Edit or delete this figure on its section page (click it there for Picture Format); here you can adjust its placement (Picture Format).' : 'Double-click a compound’s structure to edit it; here you can adjust its placement (Picture Format).'));
      if (e.key === 'Enter' || (ctrl && (k === 'v' || k === 'x'))) return run(() => this.api.flash(PICKED_TYPING));
      if (moves[e.key]) return run(() => { const at = this.pickedAt(); this.unpickStructure(); if (at !== null) ed.setCaret(at); ed.move(moves[e.key], shift); });
      if (ctrl && k === 'a') this.unpickStructure();
    }
    if (moves[e.key] && (!e.altKey || (option && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')))) return run(() => { this.unpickStructure(); ed.move(moves[e.key], shift); });
    if (option && e.key === 'Backspace') return run(() => ed.backspace(true));
    if (option && e.key === 'Delete') return run(() => ed.deleteForward(true));
    if (!ctrl && !e.altKey) {
      switch (e.key) {
        case 'Enter': return run(() => { this.offAnchor(); ed.enter(shift); });
        case 'Backspace': return run(() => ed.backspace(false));
        // (Shift+Delete with text selected is Cut on Windows and Linux: left to the text field, whose cut event does it)
        case 'Delete': if (shift && !/mac/i.test(navigator.platform) && !ed.collapsed) { e.stopPropagation(); return; } return run(() => ed.deleteForward(false));
        case 'Tab': return;
        case 'Escape': return run(() => this.ta.blur());
      }
    }
    if (ctrl && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 'z' && !shift) return run(() => void this.flush().then(() => this.api.undo(false)));
      if (k === 'y' || (k === 'z' && shift)) return run(() => void this.flush().then(() => this.api.undo(true)));
      if (k === 'a') return run(() => ed.selectAll());
      if (k === 'f' && !shift) return run(() => this.showFind());
      if (k === 'k' && !shift) return run(() => void this.editLink());
      if (k === 'backspace') return run(() => ed.backspace(true));
      if (k === 'delete') return run(() => ed.deleteForward(true));
      if (k === 'b' || k === 'i' || k === 'u') {
        const key = k === 'b' ? 'bold' : k === 'i' ? 'italic' : 'underline';
        return run(() => void this.toggleLook(key, k === 'b' ? 'Bold' : k === 'i' ? 'Italic' : 'Underline'));
      }
      if (k === ' ' && !shift) return run(() => void this.format('clear', 'Clear All Formatting'));
      if ((k === '=' || k === '+') && !e.altKey) { const key = shift || k === '+' ? 'sup' : 'sub'; return run(() => void this.toggleLook(key, key === 'sup' ? 'Superscript' : 'Subscript')); }
      if (k === 'v') this.plainPasteAt = shift ? performance.now() : -Infinity;
      if (k === 'c' || k === 'x' || k === 'v') { e.stopPropagation(); return; }
    }
  }

  private beforeInput(e: InputEvent): void {
    const ed = this.file?.ed;
    if (!ed || e.isComposing) return;
    const t = e.inputType;
    if (t === 'insertCompositionText') return;
    e.preventDefault();
    // (nothing typed over a structure picked: click in the text to type)
    if (this.pickedStructure) { this.api.flash(PICKED_TYPING); return; }
    this.offAnchor();
    if ((t === 'insertText' || t === 'insertReplacementText') && e.data) ed.type(e.data);
    else if (t === 'insertLineBreak' || t === 'insertParagraph') ed.enter(t === 'insertLineBreak');
    else if (t === 'deleteContentBackward') ed.backspace();
    else if (t === 'deleteContentForward') ed.deleteForward();
    else if (t === 'deleteWordBackward') ed.backspace(true);
    else if (t === 'deleteWordForward') ed.deleteForward(true);
  }

  private copy(e: ClipboardEvent, cut: boolean): void {
    const ed = this.file?.ed;
    if (!ed || ed.collapsed) return;
    e.preventDefault();
    // (an equation as its LaTeX, in brackets, never as an object character)
    e.clipboardData?.setData('text/plain', customShown(customPiece(this.file!.t, [[ed.start, ed.end]])));
    if (cut) ed.replace(ed.start, ed.end, []);
  }

  /** Keep the hidden text field at the caret (for input methods) holding the selection (for the system's copy). */
  private placeInput(): void {
    const ed = this.file?.ed;
    if (!ed || ed.composing !== null) return;
    this.syncInput();
    const c = ed.caret();
    // (toScreen is from the view's top left, where the pane's host starts)
    const s = this.view.toScreen(c.x, c.y1);
    this.ta.style.left = `${Math.max(0, s.x)}px`;
    this.ta.style.top = `${Math.max(0, s.y)}px`;
    this.ta.style.height = `${Math.max(8, (c.y2 - c.y1) * this.view.zoom)}px`;
  }

  private syncInput(): void {
    const ed = this.file?.ed;
    if (!ed || ed.composing !== null) return;
    const sel = ed.collapsed ? '' : ed.text.slice(ed.start, ed.end);
    if (this.ta.value !== sel) this.ta.value = sel;
    this.ta.setSelectionRange(0, sel.length);
  }

  // ---------------------------------------------------------------- the ribbon's commands

  /** Find (Ctrl+F) and Replace (Ctrl+H): Document mode's Find box over the preview; replacing writes the fields the words print from. */
  private finder: DocFind | null = null;

  showFind(replace = false): void {
    if (!this.file) return;
    if (!this.finder) {
      this.finder = new DocFind(this.host, {
        file: () => this.file,
        focus: () => this.ta.focus(),
        flash: (m, ms) => this.api.flash(m, ms),
        redraw: () => { this.placeInput(); this.view.redraw(); },
        found: () => this.foundShown(),
      }, { replace: (ranges, with_, also) => this.replaceAt(ranges, with_, also), ready: () => this.ready() });
    }
    this.finder.show(replace);
  }

  /** While the text changes under an open Find box: its places looked for again (nothing is moved into view). */
  private findAgain(): void {
    if (this.finder?.open) this.finder.refresh();
  }

  /** The place found and selected: in view, and its page chosen in the list. */
  private foundShown(): void {
    const ed = this.file?.ed;
    if (ed && !ed.collapsed && this.finder?.open) {
      const r = this.view.rangeRects(ed.start, ed.end)[0];
      if (r) this.view.reveal(r, 60);
      const b = blockAt(this.blocks, ed.start);
      if (b && b.node !== this.focusNode) this.api.pick(b.node);
    }
    this.placeInput();
    this.view.redraw();
  }

  /** Select All in the preview. */
  selectAll(): void {
    this.unpickStructure();
    this.file?.ed.selectAll();
    this.ta.focus();
  }

  /** Copy or cut the selection (the ribbon's Copy and Cut): as Ctrl+C and Ctrl+X do. */
  copyOut(cut: boolean): boolean {
    const ed = this.file?.ed;
    if (!ed || ed.collapsed) return false;
    this.ta.focus();
    this.syncInput();
    return document.execCommand(cut ? 'cut' : 'copy');
  }

  /** When Ctrl+Shift+V was pressed: the paste that follows straight after is of the text only. */
  private plainPasteAt = -Infinity;

  /**
   * Paste ▸ Keep Source Formatting (and Ctrl+V): the copied text at the caret, with its bold,
   * italics, underline, sub- and superscripts (si-paste-html.ts) put on it as Home ▸ Font does,
   * so they are kept across compiles; the text and its formatting are one step of Undo. With
   * nothing to keep, the copied text/plain goes in as it is (tabs and line breaks kept).
   */
  async pasteFormatted(html: string, text: string): Promise<void> {
    const ed = this.file?.ed;
    if (!ed) return;
    if (this.pickedStructure) { this.api.flash(PICKED_TYPING); return; }
    const got = pastedLooks(html);
    // (an inline structure left out: the text without it, not the copied text/plain, which still has its label)
    if (!got.looks.length || !got.text) { this.pasteText(got.leftOut ? got.text : text || got.text); return; }
    this.ta.focus();
    const n = got.text.length, owner = this.owner;
    const go = async (): Promise<void> => {
      // (another compile may have been shown while the step waited its turn)
      const ed = this.file?.ed;
      if (!ed || this.owner !== owner) { this.api.flash('The text was not pasted: the Live Preview shows another project now. Paste it again there.', 8000); return; }
      const before = ed.text, at = ed.start;
      ed.pastePlain(got.text);
      // (refused: into words Chemweave writes, said why; or the text came out otherwise than pasted)
      if (this.file?.ed !== ed || ed.text === before || ed.text.slice(at, at + n) !== got.text) return;
      const after = ed.start;
      // (the text written first: its formatting is worked out from the stored text, all at once)
      if (this.dirty.size || this.fresh.size) await this.writeNow();
      const f = this.file;
      if (!f || f.ed.text.slice(at, at + n) !== got.text) {
        this.api.flash('The text was pasted, but its formatting couldn’t be put on it: the Live Preview changed meanwhile. Format it with Home ▸ Font.', 8000);
        return;
      }
      await this.formatRanges(got.looks.map((l) => ({ s: at + l.a, e: at + l.b, look: l.look })), 'Paste');
      if (this.file === f) f.ed.setCaret(Math.min(after, f.ed.text.length));
    };
    await (this.api.oneStep ? this.api.oneStep('Paste', this.owner, go) : go());
  }

  /** Paste plain text at the caret (Paste ▸ Keep Text Only, Ctrl+Shift+V, Insert ▸ Symbol); false when it could not be. */
  pasteText(text: string): boolean {
    const ed = this.file?.ed;
    if (!ed) return false;
    if (this.pickedStructure) { this.api.flash(PICKED_TYPING); return false; }
    this.ta.focus();
    const t = text.replace(/\uFFFC/g, '');
    if (t) { this.offAnchor(); ed.pastePlain(t); }
    return true;
  }

  /** A drawing's picture finished loading after the preview was laid out: laid out again, with the picture measured. */
  picturesLoaded(): void {
    if (!this.file) return;
    this.file.relayout();
    this.view.sizeSpace();
    this.view.redraw();
  }

  /** Show/Hide ¶ in the preview. */
  get showMarks(): boolean { return this.view.showMarks; }
  set showMarks(on: boolean) { this.view.showMarks = on; this.view.redraw(); }

  /** Multiple Pages: two pages in each row (or one). */
  get multiplePages(): boolean { return this.view.perRow > 1; }
  set multiplePages(on: boolean) {
    const v = this.view;
    const page = v.currentPage();
    v.perRow = on ? 2 : 1;
    v.sizeSpace();
    if (on) v.fitPages(); else v.fitWidth();
    v.scrollToPage(page);
    v.redraw();
  }

  /** The number of pages shown. */
  get pageCount(): number { return this.file?.layout().pages.length ?? 0; }

  /** The page whose printed number is `label` ("12", "iv"; an "S" before it is left out), from 0; -1 for none. */
  pageIndexOf(label: string): number {
    const pages = this.file?.layout().pages ?? [];
    const asked = label.trim().toLowerCase(), want = asked.replace(/^s(?=\d)/, '');
    if (!want) return -1;
    // (as printed, with the prefix the project has: ESI-3, Siv; or the number alone)
    const printed = pages.findIndex((p) => (p.number ?? '').toLowerCase() === asked);
    if (printed >= 0) return printed;
    const i = pages.findIndex((p) => (p.num ?? (p.n !== undefined ? String(p.n) : '')).toLowerCase() === want);
    if (i >= 0) return i;
    // (pages without printed numbers: counted from the first)
    const n = Number(want);
    return pages.every((p) => p.n === undefined && !p.num) && Number.isInteger(n) && n >= 1 && n <= pages.length ? n - 1 : -1;
  }

  /** Go To the page at `index` (from 0). */
  goToPage(index: number): void {
    this.userScrolled();
    this.view.scrollToPage(index);
    this.view.redraw();
  }

  // ---------------------------------------------------------------- formatting (preview-format.ts)

  /** Format Painter: the look being copied, and whether it stays on after one use (double-click). */
  private brush: { look: RunFormatLook; keep: boolean } | null = null;
  /** Format Painter turned on or off (the ribbon button shows it). */
  onPainting: (on: boolean) => void = () => {};
  get painting(): boolean { return !!this.brush; }

  /**
   * Format Painter: copy the look of the selection (or of the words at the caret) to the words
   * clicked or dragged over next; `keep` (a double-click on the button) goes on until Esc.
   */
  startPainting(keep: boolean): void {
    if (!this.file) return;
    if (!this.editable) { this.api.flash(this.why); return; }
    const look: RunFormatLook = {};
    // (a link isn't formatting: Format Painter never copies it, nor the blue and underline it came with, as in Word)
    const linked = !!this.selectionValue('link');
    for (const k of LOOK_KEYS) {
      if (k === 'link' || (linked && (k === 'color' || k === 'underline'))) continue;
      const v = this.selectionValue(k);
      // (on or off for each look, so the words painted match; a font, size or color only when it has one)
      // ('' for none: painted words lose a font, size, color or highlight the copied ones don't have)
      if (k === 'font' || k === 'size' || k === 'color' || k === 'highlight') (look as Record<string, unknown>)[k] = v === undefined ? '' : v;
      // (character spacing in points: 0 for none)
      else if (k === 'spacing') look.spacing = typeof v === 'number' ? v : 0;
      else (look as Record<string, unknown>)[k] = !!v;
    }
    this.brush = { look, keep };
    this.onPainting(true);
  }

  stopPainting(): void {
    if (!this.brush) return;
    this.brush = null;
    this.view.scroller.style.cursor = '';
    this.onPainting(false);
  }

  /** A click or drag with the brush: the words dragged over (or the word clicked) get its look. */
  private paintHere(): void {
    const b = this.brush, ed = this.file?.ed;
    if (!b || !ed) return;
    if (ed.collapsed) ed.selectWord(ed.start);
    if (!b.keep) this.stopPainting();
    if (ed.collapsed) return;
    // only what differs is changed: words already so get no piece of their own
    const patch: FormatLook = {};
    for (const [k, v] of Object.entries(b.look) as [keyof RunFormatLook, RunFormatLook[keyof RunFormatLook]][]) {
      const differs = typeof v === 'boolean' ? (v ? !this.selectionHas(k) : this.selectionAny(k)) : v === '' || (k === 'spacing' && v === 0) ? this.selectionAny(k) : this.selectionAny(k, v);
      if (differs) (patch as Record<string, unknown>)[k] = v;
    }
    // (one paint after another: a drag while the last is being written waits for it)
    if (Object.keys(patch).length) this.paints = this.paints.then(() => this.format(patch, 'Format Painter')).then(() => {}, () => {});
  }
  private paints: Promise<void> = Promise.resolve();

  /**
   * Replace (Home ▸ Editing): the found places [a, b) of the preview's text become `with_` in the
   * fields they print from, all in one step of Undo (`also`: what to say of others left out before, when some are left here); places in words the program writes (an ID, a
   * heading, a label) are left, and said so.
   */
  replaceAt(ranges: readonly [number, number][], with_: string, also = ''): Promise<number> {
    return this.replaceEach(ranges.map(([a, b]) => ({ a, b, with: with_ })), 'Replace', also);
  }

  /**
   * Change Case (Home ▸ Font ▸ Font box): the selection (or the word at the caret) in another
   * case, written into the fields the words print from as Replace writes them, in one step of
   * Undo. Words Chemweave writes (an ID, a heading, a label) keep their case, and it says so.
   */
  async changeCase(mode: rt.CaseMode): Promise<void> {
    // (typing not yet shown is shown first: the words changed are the stored ones)
    if (!(await this.ready())) return;
    const f = this.file;
    if (!f || this.pickedRefuses()) return;
    if (!this.editable) { this.api.flash(this.why); return; }
    const ed = f.ed;
    let a = ed.start, b = ed.end;
    if (a === b) [a, b] = wordAt(ed.text, a);
    if (a === b) { this.api.flash('Select the text to change first.'); return; }
    const was = f.ed.text, now = rt.plainText(rt.changeCase(f.t.runs, a, b, mode));
    // each stretch of changed letters, cut where the stretch it prints from ends (the stretches walked once, in order)
    const spans = this.spans.filter((x) => x.end > a && x.start < b).sort((x, y) => x.start - y.start);
    const edges = [...new Set(spans.flatMap((x) => [x.start, x.end]))].sort((x, y) => x - y);
    const places: { a: number; b: number; with: string }[] = [];
    let k = 0;
    for (let i = a; i < b;) {
      if (now[i] === was[i]) { i++; continue; }
      while (k < edges.length && edges[k] <= i) k++;
      const stop = Math.min(b, k < edges.length ? edges[k] : b);
      let j = i + 1;
      while (j < stop && now[j] !== was[j]) j++;
      places.push({ a: i, b: j, with: now.slice(i, j) });
      i = j;
    }
    if (!places.length) { this.api.flash('Nothing to change: the selected text is already in that case.'); return; }
    await this.replaceEach(places, 'Change Case');
  }

  /** Replace or Change Case: each place [a, b) of the preview's text becomes its own `with` in the field it prints from (one step of Undo). */
  private async replaceEach(items: readonly { a: number; b: number; with: string }[], what: 'Replace' | 'Change Case', also = ''): Promise<number> {
    // (one at a time: a second would start from words the first is changing)
    if ([...this.replaced.values()].includes(Infinity)) { this.api.flash('The Live Preview is still updating. Try again in a moment.'); return 0; }
    try { return await this.replaceEachNow(items, what, also); } finally {
      // (a field that was not written after all can be typed in again)
      for (const [src, gen] of this.replaced) if (gen === Infinity) this.replaced.delete(src);
    }
  }

  private async replaceEachNow(items: readonly { a: number; b: number; with: string }[], what: 'Replace' | 'Change Case', also: string): Promise<number> {
    if (!this.file || !items.length) return 0;
    if (!this.editable) { this.api.flash(this.why); return 0; }
    // (the places were found in the text shown: it must still be the stored text)
    if (this.dirty.size || this.fresh.size || this.shownGen < this.editGen) { this.api.flash('The Live Preview is still updating. Try again in a moment.'); return 0; }
    const f = this.file;
    const owner = this.owner, text = f.ed.text, ownCaptions = this.ownCaptions;
    const gen0 = this.editGen;
    const spansNow = this.spans.map((x) => ({ ...x }));
    const printedCache = new Map<string, ReturnType<typeof printedOf>>();
    const printedOfSrc = (src: string): ReturnType<typeof printedOf> => {
      let x = printedCache.get(src);
      if (!x) { x = printedOf(text, spansNow, src); printedCache.set(src, x); }
      return x;
    };
    // each place by the field it is in; a place across two fields, in a general procedure (every
    // compound using it would change), in text typed in the preview, or in words Chemweave writes, is left
    const bySrc = new Map<string, [number, number, string][]>();
    let left = 0;
    for (const { a, b, with: w } of items) {
      const sp = spansNow.find((x) => x.start <= a && x.end >= b);
      if (!sp || !editableSrc(sp.src) || isCustomSrc(sp.src) || parseSrc(sp.src)?.owner === 'g') { left++; continue; }
      const at = printedOfSrc(sp.src).at(a);
      const l = bySrc.get(sp.src);
      if (l) l.push([at, at + b - a, w]); else bySrc.set(sp.src, [[at, at + b - a, w]]);
    }
    // (nothing is typed into them from here until the compile with the new words shows)
    for (const src of bySrc.keys()) this.replaced.set(src, Infinity);
    const fields: { src: string; text: string; from: string }[] = [];
    // (each field's printed text before and after: Change Case keeps the formatting file's pieces on the same letters)
    const changedPrinted: [string, string, string][] = [];
    let done = 0;
    for (const [src, places] of bySrc) {
      const raw = await this.api.read(src, owner);
      if (raw === null) { left += places.length; continue; }
      let printed = printedOfSrc(src).printed, out = raw;
      // (from the last place back, each against the printed text as it is by then)
      for (const [pa, pb, w] of [...places].sort((x, y) => y[0] - x[0])) {
        // (a place that already reads so is left as it is, its formatting too; a step of Undo is made only for a field that changed)
        if (printed.slice(pa, pb) === w) { done++; continue; }
        const next = applyToRaw(out, printed, pa, pb, w, markupOf(src), false, keptCaptionsOf(src, ownCaptions));
        if (next === null) { left++; continue; }
        out = next;
        done++;
        printed = printed.slice(0, pa) + w + printed.slice(pb);
      }
      if (out !== raw) { fields.push({ src, text: out, from: raw }); changedPrinted.push([src, printedOfSrc(src).printed, printed]); }
    }
    if (fields.length) {
      try {
        const keep = what === 'Change Case' && changedPrinted.length ? (items: PreviewFormat[]): PreviewFormat[] => changedPrinted.reduce((acc, [src, b4, af]) => reanchorFormats(acc, src, b4, af), items) : null;
        await this.api.writeFormat(fields, keep, owner, what);
      } catch (err) {
        if (!(err instanceof Error && err.name === 'SaidAlready')) this.api.flash(`Could not ${what === 'Replace' ? 'replace' : 'change the case'}: ${err instanceof Error ? err.message : String(err)}`, 8000);
        return 0;
      }
      // (another project may be shown by now: nothing kept here is of its text)
      if (this.owner !== owner) return done;
      // (the text shown was the stored text when this began, so the next write starts from the compile shown)
      for (const x of fields) this.written.delete(x.src);
      this.bumpWritten(gen0);
      for (const x of fields) this.replaced.set(x.src, this.editGen);
    }
    if (what === 'Change Case') {
      const why = 'auto-generated text (IDs, headings, labels), general procedures, and text typed in the Live Preview cannot be changed here';
      if (!done && left) this.api.flash(`Nothing changed: ${why}. Change them where they come from.`, 9000);
      else if (left) this.api.flash(`Changed case in source fields; ${why}.`, 9000);
      return done;
    }
    const placesSaid = (n: number) => (n === 1 ? 'one place' : `${n} places`);
    const why = 'in a general procedure, typed in the Live Preview, or written by Chemweave (an ID, a heading)';
    if (done && !fields.length) {
      this.api.flash(`Nothing replaced: the text already reads so.${left ? ` ${left === 1 ? 'One place was' : `${left} places were`} left: ${why}.` : ''}${also && ` ${also}`}`, left || also ? 9000 : 4000);
      return 0;
    }
    if (!done && left) this.api.flash(`Nothing replaced: ${left === 1 ? 'the place is' : 'the places are'} ${why}. Change ${left === 1 ? 'it' : 'them'} where ${left === 1 ? 'it comes' : 'they come'} from.${also && ` ${also}`}`, 9000);
    else if (left) this.api.flash(`Replaced ${placesSaid(done)}. ${left === 1 ? 'One place was' : `${left} places were`} left: ${why}.${also && ` ${also}`}`, 9000);
    else if (done > 1) this.api.flash(`Replaced ${placesSaid(done)}. Ctrl+Z restores them.`, 4000);
    return done;
  }

  /** The first selected paragraph's own `key` (its alignment, indent…), or undefined. */
  paraValue<K extends keyof ParaLook>(key: K): ParaStyle[K] | undefined {
    return this.currentPara()?.[key];
  }

  /** The caret went to another paragraph, or the text shown changed (Bullets, Numbering, the Ruler and the Paragraph and Font boxes follow it). */
  onCaret: () => void = () => {};
  /** The view scrolled or zoomed (View ▸ Ruler follows it). */
  onView: () => void = () => {};
  private caretWhere = '';

  /** Where the paragraph the caret is in sits on screen, for View ▸ Ruler (as Document mode's). */
  rulerGeometry(): RulerGeometry | null {
    return this.file ? rulerGeometryOf(this.file, this.view) : null;
  }

  /** The settings of each paragraph selected (the caret's, when nothing is): Bullets and Numbering go by them all. */
  selectedParas(): ParaStyle[] {
    const f = this.file;
    if (!f) return [];
    const a = paraAt(f.ed.text, f.ed.start), b = paraAt(f.ed.text, Math.max(f.ed.start, f.ed.end - (f.ed.collapsed ? 0 : 1)));
    return Array.from({ length: b - a + 1 }, (_, i) => f.t.paras?.[a + i] ?? {});
  }

  /** How the words selected look (the Font box shows their All Caps and character spacing), or null with no text shown. */
  fontLook(): rt.RunStyle | null {
    if (!this.file) return null;
    return { allCaps: this.selectionValue('allCaps'), spacing: this.selectionValue('spacing'), noKern: this.selectionValue('noKern') };
  }

  /** The first selected paragraph's settings (the Paragraph box, Tabs and the Ruler show them), or null with no text shown. */
  currentPara(): ParaStyle | null {
    const f = this.file;
    if (!f) return null;
    return f.t.paras?.[paraAt(f.ed.text, f.ed.start)] ?? {};
  }

  /** The first selected paragraph's settings as it shows: its alignment the style's when it has none of its own (the Paragraph box). */
  effectivePara(): ParaStyle | null {
    const f = this.file, p = this.currentPara();
    return f && p ? { ...p, align: p.align ?? styleOf(f.t, p).align } : null;
  }

  /** Every paragraph selected, as effectivePara gives one. */
  effectiveParas(): ParaStyle[] {
    const f = this.file, at = this.selectedParaRange();
    return f && at ? f.ed.t.paras.slice(at[0], at[1] + 1).map((p) => ({ ...p, align: p?.align ?? styleOf(f.t, p ?? {}).align })) : [];
  }

  /** The paragraphs selected (the caret's, when nothing is), from 0: [first, last]. */
  selectedParaRange(): [number, number] | null {
    const f = this.file;
    if (!f) return null;
    const ed = f.ed;
    return [paraAt(ed.text, ed.start), paraAt(ed.text, Math.max(ed.start, ed.end - (ed.collapsed ? 0 : 1)))];
  }

  /** Every paragraph's settings as shown (for a list's whole extent). */
  allParas(): ParaStyle[] {
    const f = this.file;
    return f ? fitParas(f.t.paras, paraCount(f.ed.text)) : [];
  }

  /** Refused (said) while a structure or figure is picked: the caret and the text selected before aren't shown, so nothing is done to them. */
  private pickedRefuses(): boolean {
    if (this.pickedStructure) this.api.flash(PICKED_FORMAT);
    return !!this.pickedStructure;
  }

  /**
   * Home ▸ Paragraph on the paragraphs selected (the caret's, when nothing is), or on
   * [first, last]: kept across compiles as Font's looks are, one piece for each paragraph,
   * kept by its first words (typing later in it, or in another paragraph, doesn't lose it).
   * `look` may be worked out from each paragraph's own settings (Increase Indent steps each
   * from its own). One step of Undo, named `what`.
   */
  async paraFormat(look: ParaLook | ((p: ParaStyle) => ParaLook), what = 'Paragraph', opts: { one?: boolean; range?: [number, number] } = {}): Promise<boolean> {
    const f = this.file;
    if (!f || this.pickedRefuses()) return false;
    const t = f.ed.text;
    const sel = this.selectedParaRange()!;
    const [first, last] = opts.range ?? (opts.one ? [sel[0], sel[0]] : sel);
    const paras = this.allParas();
    const starts = [0];
    for (let i = t.indexOf('\n'); i >= 0; i = t.indexOf('\n', i + 1)) starts.push(i + 1);
    const list: { s: number; e: number; look: FormatLook }[] = [];
    for (let i = first; i <= last && i < starts.length; i++) {
      const a = starts[i], b = i + 1 < starts.length ? starts[i + 1] - 1 : t.length;
      // (an empty line, or a picture alone, has no words to keep it by)
      if (!t.slice(a, b).replace(/\uFFFC/g, '').trim()) continue;
      const l = typeof look === 'function' ? look(paras[i] ?? {}) : look;
      if (Object.keys(l).length) list.push({ s: a, e: Math.min(b, a + PARA_ANCHOR), look: l });
    }
    if (!list.length) {
      if (this.editable) this.api.flash(first === last ? 'This paragraph cannot be formatted: it contains no editable text (only an image or an empty line).' : 'Click in a paragraph containing text first.');
      else this.api.flash(this.why);
      return false;
    }
    return this.formatRanges(list, what);
  }

  /** Whether any character selected has `key` (with a value other than `but`, when given). */
  private selectionAny(key: keyof RunFormatLook, but?: unknown): boolean {
    const ed = this.file?.ed;
    if (!ed || ed.collapsed) return false;
    let at = 0;
    for (const run of this.file!.t.runs) {
      const end = at + run.text.length;
      if (end > ed.start && at < ed.end && run.text && (but === undefined ? !!run[key] : run[key] !== but)) return true;
      at = end;
      if (at >= ed.end) break;
    }
    return false;
  }

  /** The first selected character's `key` (its size, for Grow Font), or undefined. */
  selectionValue<K extends keyof TextRun>(key: K): TextRun[K] | undefined {
    const ed = this.file?.ed;
    if (!ed) return undefined;
    let at = 0;
    for (const run of this.file!.t.runs) {
      const end = at + run.text.length;
      if (end > ed.start && run.text) return run[key];
      at = end;
    }
    return undefined;
  }

  /** The selection as stretches of one size each, in order (undefined: the text's own size). */
  selectionSizes(): { start: number; end: number; size: number | undefined }[] {
    const ed = this.file?.ed;
    const out: { start: number; end: number; size: number | undefined }[] = [];
    if (!ed || ed.collapsed) return out;
    let at = 0;
    for (const run of this.file!.t.runs) {
      const a = Math.max(at, ed.start), b = Math.min(at + run.text.length, ed.end);
      at += run.text.length;
      if (b <= a) { if (at >= ed.end) break; continue; }
      const last = out[out.length - 1];
      if (last && last.size === run.size && last.end === a) last.end = b;
      else out.push({ start: a, end: b, size: run.size });
      if (at >= ed.end) break;
    }
    return out;
  }

  /**
   * Format stretches of the selection each its own way (Grow Font on mixed sizes), as one write
   * (so one Undo step, named `what`). False when there was nothing to do.
   */
  async formatEach(stretches: { start: number; end: number; look: FormatLook }[], what = 'Format'): Promise<boolean> {
    if (!this.file || !stretches.length) return false;
    return this.formatRanges(stretches.map((x) => ({ s: x.start, e: x.end, look: x.look })), what);
  }

  /** Whether every character selected has `key` (Bold pressed again takes it off). */
  selectionHas(key: keyof RunFormatLook, range: { start: number; end: number } | undefined = this.file?.ed): boolean {
    const ed = range;
    if (!ed || ed.start === ed.end) return false;
    let at = 0, any = false;
    for (const run of this.file!.t.runs) {
      const end = at + run.text.length;
      if (end > ed.start && at < ed.end && run.text) { any = true; if (!run[key]) return false; }
      at = end;
      if (at >= ed.end) break;
    }
    return any;
  }

  /**
   * Format the selection (`look`; 'clear': Clear All Formatting). Bold, italic, underline,
   * subscript and superscript on a field kept as formatted text go into the field (SI Assistant
   * shows them too); the rest, and any formatting on words the program writes, go in the
   * formatting file. Either way it is kept across compiles. False when there was nothing to do.
   * 'unlink' (Remove Link) takes the formatting file's links off, with their blue and underline;
   * a link Chemweave makes (a mention) is the field's, and stays (said).
   */
  async format(look: FormatLook | 'clear' | 'unlink', what = 'Format', range?: { start: number; end: number }): Promise<boolean> {
    if (!this.file) return false;
    if (!this.editable) { this.api.flash(this.why); return false; }
    const { start, end } = range ?? this.file.ed;
    if (start === end) { this.api.flash('Select the text to format first.'); return false; }
    return this.formatRanges([{ s: start, e: end, look }], what);
  }

  /**
   * Bold, Italic and the like: the look put on the selection, or taken off where it has it, worked
   * out from the text as last formatted. What was selected when it was asked for is formatted,
   * though something else is selected by the time the preview has caught up.
   */
  async toggleLook(key: keyof RunFormatLook & keyof FormatLook, what: string): Promise<void> {
    const ed = this.file?.ed;
    if (!ed) return;
    const from = this.placeOf(ed.start), to = this.placeOf(ed.end);
    if (!(await this.ready()) || !this.file) return;
    const range = { start: this.whereIs(from), end: this.whereIs(to) };
    await this.format({ [key]: !this.selectionHas(key, range) }, what, range);
  }

  /**
   * Format stretches [s, e) of the preview's text, each with its own look, all worked out from
   * the text as it is now and written at once: one step of Undo, named `what`.
   */
  private formatRanges(list: readonly { s: number; e: number; look: FormatLook | 'clear' | 'unlink' }[], what = 'Format'): Promise<boolean> {
    const run = this.formatRangesNow(list, what);
    const done = run.then(() => {}, () => {}).then(() => { if (this.formatting === done) this.formatting = null; });
    this.formatting = done;
    return run;
  }

  /** Formatting being written: a command that works from the look shown waits for it (ready()). */
  private formatting: Promise<void> | null = null;

  private async formatRangesNow(list: readonly { s: number; e: number; look: FormatLook | 'clear' | 'unlink' }[], what: string): Promise<boolean> {
    if (!this.file) return false;
    if (!this.editable) { this.api.flash(this.why); return false; }
    // (typing not yet written goes first: what is formatted is what is stored)
    if (this.dirty.size || this.fresh.size) await this.writeNow();
    const f = this.file;
    if (!f) return false;
    const owner = this.owner, ownCaptions = this.ownCaptions;
    const text = f.ed.text;
    const gen0 = this.editGen;
    // (the text's sources as they are now: a compile shown while the fields are read below doesn't move them)
    const spansNow = this.spans.map((x) => ({ ...x }));
    const blocksNow = this.blocks.map((x) => ({ ...x }));
    const printedCache = new Map<string, ReturnType<typeof printedOf>>();
    const printedOfSrc = (src: string): ReturnType<typeof printedOf> => {
      let x = printedCache.get(src);
      if (!x) { x = printedOf(text, spansNow, src); printedCache.set(src, x); }
      return x;
    };
    /** Each stretch as stretches of the printed text of each source (`off`: formatting is taken off, so also what a compound's page holds on the words of an X-ray structure printed in it). */
    const partsOf = (s: number, e: number, off: boolean): Map<string, [number, number]> => {
      const parts = new Map<string, [number, number]>();
      const put = (src: string, a: number, b: number): void => {
        const was = parts.get(src);
        parts.set(src, was ? [Math.min(was[0], a), Math.max(was[1], b)] : [a, b]);
      };
      let pos = s;
      const spans = spansNow.filter((x) => x.end > s && x.start < e).sort((a, b) => a.start - b.start);
      const gap = (a: number, b: number): void => {
        for (let i = a; i < b;) {
          const k = blockAt(blocksNow, i);
          if (!k) { i++; continue; }
          const hi = Math.min(b, k.end);
          // (paragraph marks and the places of pictures alone aren't formatted)
          if (text.slice(i, hi).replace(/[\n\uFFFC]/g, '').trim()) {
            for (const w of off && k.node.startsWith('section:') ? blocksNow.filter((x) => x === k || (x.node.startsWith('compound:') && x.start <= i && x.end >= hi)) : [k]) put(blockSrc(w.node), i - w.start, Math.max(i + 1, hi) - w.start);
          }
          i = Math.max(i + 1, hi);
        }
      };
      for (const sp of spans) {
        const lo = Math.max(s, sp.start), hi = Math.min(e, sp.end);
        if (lo > pos) gap(pos, lo);
        if (hi > lo) { const a = printedOfSrc(sp.src).at(lo); put(sp.src, a, a + hi - lo); }
        pos = Math.max(pos, hi);
      }
      if (pos < e) gap(pos, e);
      return parts;
    };
    const stretches = list.map((x) => ({ ...x, parts: partsOf(x.s, x.e, x.look === 'clear' || x.look === 'unlink') }));
    if (!stretches.some((x) => x.parts.size)) return false;
    // (every printed text worked out before the fields are read: nothing below depends on what shows by then)
    const printedNow = new Map<string, string>();
    for (const { parts } of stretches) for (const src of parts.keys()) if (!printedNow.has(src)) printedNow.set(src, src.startsWith('b:') ? printedFor(text, spansNow, blocksNow, src) : printedOfSrc(src).printed);
    if (stretches.some((x) => x.look === 'unlink')) {
      // (only links put on here can be taken off: nothing is written when none is on the words)
      const items = await this.api.readFormats(owner).catch(() => []);
      if (!stretches.some((x) => x.look === 'unlink' && [...x.parts].some(([src, [a, b]]) => linkPieceOn(items, src, printedNow.get(src)!, a, b)))) {
        this.api.flash('This link is made by Chemweave (a mention of a compound, figure or table, or a citation): change the mention on the SI page.', 7000);
        return false;
      }
    }
    // the fields' stored text: read once, then each stretch's formatting on what the last left
    const stored = new Map<string, { from: string; now: string } | null>();
    const later: ((items: PreviewFormat[]) => PreviewFormat[])[] = [];
    for (const { look, parts } of stretches) {
      const sideFile = (src: string, printed: string, a: number, b: number): void => {
        later.push((items) => (look === 'clear' ? clearFormats(items, src, printed, a, b) : look === 'unlink' ? removeLinks(items, src, printed, a, b) : addFormat(items, src, printed, a, b, look)));
      };
      const offKeys = look === 'clear' || look === 'unlink' ? [] : (Object.keys(look) as (keyof FormatLook)[]).filter((k) => look[k] === false);
      const onKeys = look === 'clear' || look === 'unlink' ? [] : (Object.keys(look) as (keyof FormatLook)[]).filter((k) => look[k] !== false);
      for (const [src, [a, b]] of parts) {
        const printed = printedNow.get(src)!;
        // (a compound name is markup only for its italics, nameRuns: its other looks, and its italics put on here, go in the side file)
        const inField = look !== 'unlink' && markupOf(src) === true && editableSrc(src) && (look === 'clear' || markupOnly(look));
        if (!inField) { sideFile(src, printed, a, b); continue; }
        if (!stored.has(src)) { const raw = await this.api.read(src, owner); stored.set(src, raw === null ? null : { from: raw, now: raw }); }
        const st = stored.get(src);
        if (!st) { sideFile(src, printed, a, b); continue; }
        const got = markupFormat(st.now, printed, a, b, look === 'clear' ? 'clear' : look, keptCaptionsOf(src, ownCaptions));
        if (got.raw !== null) st.now = got.raw;
        if (got.raw === null || look === 'clear' || offKeys.length) {
          // (taking a look off, and Clear All Formatting, also cover what the program put on: a title's bold, the 1 of ¹H)
          sideFile(src, printed, a, b);
          continue;
        }
        // (a look put back in the field: an earlier piece taking it off there goes; first, so the
        // pieces for the words the program writes, put in next, stay)
        if (onKeys.length) later.push((items) => clearFormats(clearRaised(items, src, printed, a, b, look), src, printed, a, b, onKeys));
        for (const [ma, mb] of got.missed) sideFile(src, printed, ma, mb);
      }
    }
    const fields = [...stored].flatMap(([src, st]) => (st && st.now !== st.from ? [{ src, text: st.now, from: st.from }] : []));
    if (!fields.length && !later.length) return false;
    const change = later.length ? (items: PreviewFormat[]): PreviewFormat[] => later.reduce((acc, fn) => fn(acc), items) : null;
    try {
      await this.api.writeFormat(fields, change, owner, what);
    } catch (err) {
      if (!(err instanceof Error && err.name === 'SaidAlready')) this.api.flash(`Could not save the formatting: ${err instanceof Error ? err.message : String(err)}`, 8000);
      return false;
    }
    if (this.owner !== owner) return true;
    // (the fields' stored text has changed: typing next starts from it, and a compile started before
    // isn't shown; the printed text is as it was, as formatting doesn't change the words)
    for (const x of fields) this.written.set(x.src, { printed: x.src.startsWith('b:') ? printedNow.get(x.src)! : printedOfSrc(x.src).marked, raw: x.text });
    // (the formatting file alone changed too: the look shown is an earlier one until the compile that follows the write)
    this.bumpWritten(gen0);
    return true;
  }

  // ---------------------------------------------------------------- equations and links

  /** The link of the words under a pointer (never one beside the end of a line), or null: Document mode's test. */
  private linkAtPointer(e: MouseEvent): string | null {
    const f = this.file;
    if (!f) return null;
    const p = this.view.toDoc(e.clientX, e.clientY);
    const lay = f.layout().text;
    return this.boxedLinkAt(e) ?? linkAtPoint(lay, f.t.runs, p.x, p.y)?.link ?? shownLinkAt(lay, p.x, p.y);
  }

  /** The link under a pointer in a table's cell, a text box or a note, which are not typed in here, or null. */
  private boxedLinkAt(e: MouseEvent): string | null {
    const f = this.file;
    if (!f) return null;
    const p = this.view.toDoc(e.clientX, e.clientY);
    for (const u of textsUnder(f.t, f.layout(), p)) {
      const link = linkAtPoint(u.lay, u.runs, u.x, u.y)?.link;
      if (!link) continue;
      // (a box behind the text: a link of the text drawn over it goes first, as in Document mode)
      if (floatOf(f.t.objects[u.id])?.wrap === 'behind') { const lay = f.layout().text; if (linkAtPoint(lay, f.t.runs, p.x, p.y) || shownLinkAt(lay, p.x, p.y)) return null; }
      return link;
    }
    return null;
  }

  /** The equation (its object's id) at `at` or just before it, or null. */
  private equationUnder(at: number): number | null {
    const f = this.file;
    if (!f) return null;
    for (const o of [at, at - 1]) {
      const id = o >= 0 ? rt.sliceRuns(f.t.runs, o, o + 1)[0]?.obj : undefined;
      if (id !== undefined && f.t.objects[id]?.kind === 'math') return id;
    }
    return null;
  }

  /** The font of the text at the caret (an equation's letters match it). */
  private fontHere(): string {
    const f = this.file!;
    return this.selectionValue('font') ?? styleOf(f.t, f.t.paras[paraAt(f.ed.text, f.ed.start)]).font;
  }

  /** Right-click on text: a link's commands, and Edit Equation on an equation (no menu otherwise). */
  private textMenu(e: MouseEvent): void {
    const at = this.offsetAt(e);
    if (at === null || !this.file) return;
    const boxed = this.boxedLinkAt(e);
    if (boxed) {
      e.preventDefault();
      this.ta.focus({ preventScroll: true });
      showContextMenu(e.clientX, e.clientY, linkMenuLines(boxed), { run: () => {} });
      return;
    }
    const link = this.linkAtPointer(e), eq = this.equationUnder(at);
    if (!link && eq === null) return;
    e.preventDefault();
    this.ta.focus({ preventScroll: true });
    const items: MenuItem[] = [];
    if (link) {
      const ed = this.file.ed;
      const here = linkAt(this.file.t.runs, at);
      if (here && (ed.collapsed || ed.start > here.start || ed.end < here.end)) ed.select(here.start, here.end);
      // (one that is only shown, a line of a contents, has no words of its own to change)
      items.push(...(here ? linkMenuLines(link, () => void this.editLink(), () => void this.removeLink()) : linkMenuLines(link)));
    }
    if (eq !== null) items.push(...(items.length ? [null] : []), { label: 'Edit Equation…', run: () => void this.editEquation(eq), title: 'Change it in the equation window (or double-click it)' });
    showContextMenu(e.clientX, e.clientY, items, { run: () => {} });
  }

  /** Why an equation can't go at `at` (it goes in text of the SI's own, never inside a field's words), or null. */
  private equationBlocked(at: number): string | null {
    const inside = this.spans.find((s) => s.start < at && at < s.end && !isCustomSrc(s.src));
    if (!inside) return null;
    return editableSrc(inside.src)
      ? `Equations can only be inserted in custom SI text, not inside ${this.api.labelOf(inside.src)} (fields do not support equations). Click at the end of the field or in custom text and insert it there.`
      : 'Equations can only be inserted in custom SI text. Click at the end of a field or in custom text and insert it there.';
  }

  /**
   * Insert ▸ Equation: an equation typed as LaTeX (the equation window Document mode uses), in
   * the line at the caret. It is text of the SI's own (custom-text.ts keeps its LaTeX), so it is
   * in the preview, the compiled document and the Word file (as a Word equation).
   */
  insertEquation(): Promise<boolean> { return this.once(false, () => this.insertEquationNow()); }

  /** A window of Link or Equation is open, or about to be (a second Ctrl+K meanwhile opens no second one). */
  private asking = false;
  private async once<T>(none: T, f: () => Promise<T>): Promise<T> {
    if (this.asking) return none;
    this.asking = true;
    try { return await f(); } finally { this.asking = false; }
  }

  private async insertEquationNow(): Promise<boolean> {
    if (!this.file) return false;
    if (!this.editable) { this.api.flash(this.why); return false; }
    if (this.pickedStructure) { this.api.flash(PICKED_TYPING); return false; }
    if (!(await this.ready())) return false;
    const f = this.file;
    if (!f) return false;
    const at = f.ed.end;
    const why = this.equationBlocked(at);
    if (why) { this.api.flash(why, 9000); return false; }
    const got = await askEquation({ tex: '', font: this.fontHere(), ok: 'Insert' });
    this.ta.focus({ preventScroll: true });
    // (a compile shown meanwhile: the place is looked for again in what shows now)
    if (!got || !this.file) return false;
    const g = this.file;
    const place = g === f ? at : g.ed.end;
    if (g !== f && this.equationBlocked(place)) { this.api.flash(this.equationBlocked(place)!, 9000); return false; }
    const id = nextObjectId(g.t);
    // (no link or field on it: the stored text holds only its LaTeX)
    const run = equationRun(id, { ...rt.typingStyle(g.t.runs, place, place, {}), link: undefined, field: undefined });
    this.equationHere = place;
    try {
      g.ed.update({ ...g.t, objects: { ...g.t.objects, [id]: { kind: 'math', tex: got.tex } }, runs: rt.replaceRange(g.t.runs, place, place, [run]) } as DocText, 'Insert Equation', place + 1, place + 1);
    } finally { this.equationHere = null; }
    // (written now, as a step of Undo of its own and with its name)
    this.writeLabel = 'Insert Equation';
    clearTimeout(this.writeTimer);
    await this.writeNow();
    return true;
  }

  /** Change an equation (double-click it, or Edit Equation): its LaTeX in the equation window; one step of Undo. */
  editEquation(id: number): Promise<void> { return this.once(undefined, () => this.editEquationNow(id)); }

  private async editEquationNow(id: number): Promise<void> {
    if (!this.file || this.file.t.objects[id]?.kind !== 'math') return;
    if (!this.editable) { this.api.flash(this.why); return; }
    // (what it is is read from the stored text: the last change shown first)
    const at0 = this.objectOffset(id);
    if (!(await this.ready()) || at0 === null) return;
    // the equation by its piece of custom text and its place among that piece's equations, which a compile keeps (its object's id it doesn't)
    const where = this.equationPlace(this.objectOffset(id) ?? at0);
    const o = this.file?.t.objects[id];
    if (!where || o?.kind !== 'math') { this.api.flash('This equation can’t be changed here.'); return; }
    const got = await askEquation({ tex: o.tex, font: this.fontHere(), ok: 'Apply' });
    this.ta.focus({ preventScroll: true });
    if (!got || got.tex === o.tex) return;
    const f = this.file;
    const now = f ? this.equationAt(where.src, where.index) : null;
    if (!f || now === null) { this.api.flash('The equation is gone (deleted, or taken back by Undo) while it was being changed, so the change wasn’t made.', 8000); return; }
    f.ed.update({ ...f.t, objects: { ...f.t.objects, [now]: { kind: 'math', tex: got.tex } } } as DocText, 'Change Equation');
    const span = { src: where.src };
    // (written as typing is: the piece with its equations)
    this.writeLabel = 'Change Equation';
    this.dirty.add(span.src);
    this.editGen++;
    clearTimeout(this.writeTimer);
    await this.writeNow();
  }

  /** The link the caret is in, selected (with nothing selected); false when there is none and nothing is selected. */
  private selectLink(): boolean {
    const ed = this.file?.ed;
    if (!ed) return false;
    if (!ed.collapsed) return true;
    const here = ed.linkHere();
    if (!here) return false;
    ed.select(here.start, here.end);
    return true;
  }

  /**
   * Insert ▸ Link (Ctrl+K): the words selected (or the link the caret is in) linked to a web page,
   * DOI, email address, file or a place in this SI, in the link window Document mode uses. Kept
   * in the formatting file (preview-format.ts) as a look, so it is a real link in the Word file.
   */
  editLink(): Promise<boolean> { return this.once(false, () => this.editLinkNow()); }

  private async editLinkNow(): Promise<boolean> {
    if (!this.file || this.pickedRefuses()) return false;
    if (!this.editable) { this.api.flash(this.why); return false; }
    // (what is linked is the stored text: the last change shown first)
    if (!(await this.ready()) || !this.file) return false;
    if (!this.selectLink()) { this.api.flash('Select the text to link first.'); return false; }
    const here = this.file.ed.linkHere();
    const got = await askLink({ text: null, link: here?.link, places: this.api.linkPlaces?.() ?? [], placeTitle: 'Place in this SI' });
    this.ta.focus({ preventScroll: true });
    // (a compile shown meanwhile keeps the selection on the same words: it is linked in what shows now)
    if (!got || !this.file) return false;
    if ('remove' in got) return this.removeLinkNow();
    if (this.file.ed.collapsed) { this.api.flash('The selected text is no longer available. Select it and try again.'); return false; }
    return this.format({ link: got.link, color: LINK_COLOUR, underline: true }, 'Link');
  }

  /** Remove Link: the links on the words selected (or the link the caret is in) taken off, with their blue and underline. */
  removeLink(): Promise<boolean> { return this.once(false, () => this.removeLinkNow()); }

  private async removeLinkNow(): Promise<boolean> {
    if (!this.file) return false;
    if (!(await this.ready()) || !this.file) return false;
    if (!this.selectLink() || !this.selectionAny('link')) { this.api.flash('Put the cursor in a link first.'); return false; }
    return this.format('unlink', 'Remove Link');
  }

  /** Where an equation at `at` is: its piece of custom text and its place among that piece's object characters; null when it isn't in custom text. */
  private equationPlace(at: number): { src: string; index: number } | null {
    const span = spanAt(this.spans, at);
    if (!span || !isCustomSrc(span.src) || !this.file) return null;
    const text = this.file.ed.text;
    let index = 0;
    for (const s of this.spans.filter((x) => x.src === span.src).sort((a, b) => a.start - b.start)) {
      for (let i = s.start; i < s.end; i++) {
        if (i === at) return { src: span.src, index };
        if (text[i] === OBJECT_CHAR) index++;
      }
    }
    return null;
  }

  /** The equation (its object's id) that is the `index`th object character of a piece of custom text in what shows now, or null. */
  private equationAt(src: string, index: number): number | null {
    const f = this.file;
    if (!f) return null;
    const text = f.ed.text;
    let k = 0;
    for (const s of this.spans.filter((x) => x.src === src).sort((a, b) => a.start - b.start)) {
      for (let i = s.start; i < s.end; i++) {
        if (text[i] !== OBJECT_CHAR) continue;
        if (k++ === index) { const id = rt.sliceRuns(f.t.runs, i, i + 1)[0]?.obj; return id !== undefined && f.t.objects[id]?.kind === 'math' ? id : null; }
      }
    }
    return null;
  }

  /** Go to a bookmark (a link's place, "#si_…") in the text shown; false when it isn't shown. */
  goToMark(name: string): boolean {
    const f = this.file;
    if (!f) return false;
    const para = bookmarkPara(f.t, name);
    if (para < 0) return false;
    const at = paraRange(f.ed.text, para).start;
    f.ed.setCaret(at);
    const r = this.view.rangeRects(at, at + 1)[0];
    if (r) this.view.revealTop(r, 24);
    this.ta.focus({ preventScroll: true });
    this.view.redraw();
    return true;
  }

}
