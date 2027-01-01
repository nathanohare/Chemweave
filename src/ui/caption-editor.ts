// Typing a caption or text box in place. The text is drawn on the drawing's top layer by the
// same layout that draws it on the page, so it looks exactly as it will once done, and the
// caret, selection and clicks all come from that layout. Keys arrive in a hidden text field
// (which is also how input methods for accents and other scripts, and the clipboard, work).
// A bar above the text has the buttons for character and paragraph styles.

import type { Caption, TextRun } from '../model';
import { turnAbout, type Rect, type Vec } from '../geom';
import { keymap, chordOf, parseAction } from '../editor/keymap';
import * as rt from '../richtext';
import { TextEditing, type Move, type RichText } from '../text/editing';
import { drawLayout } from '../text/draw';
import { layoutText, wavyLines, type Measure } from '../text/layout';
import { htmlToRich, leftOutNote, richToHtml, richToPlain } from '../text/html';
import { fitParas, numberedAsShown, paraCount, parasToPaste } from '../text/paragraphs';
import { afterTyping, finishTyped, FORMAT_TYPE, leaveAsWritten, leftAsWritten, setTypingPrefs, typingPrefs } from '../text/typing';
import { formatRules, slipIgnored, slipTypeShown, SPELLING } from '../warnings/text';
import type { FileChoices } from '../warnings/control';
import { findIssues, type Issue } from '../text/chemtext';
import { loadSpeller, SPELLER_RETRY_MS, type Speller } from '../text/spelling';
import { linkAtPoint } from '../links';
import { askLink, followLink, linkMenuLines, linkTip, type LinkPlace } from './links-ui';
import { touchOn } from './touch-ui';
import { placeTextMenu } from './text-menu';
import { buildTextBar, type TextBar } from './text-bar';
import { applyFormat } from '../text/format';
import { NO_TEXT_IN_DRAWING, copyWasRefused, nativeText, pasteLacksText } from '../io/clipboard';

/** What the editor needs from the drawing it sits on. */
export interface EditorHost {
  /** The element the bar and the hidden text field go in (over the drawing). */
  host: HTMLElement;
  view: { scale: number };
  toScreen(p: Vec): Vec;
  measure: Measure;
  /** Text size for runs that don't give one (the document's caption size). */
  defaultSize: number;
  /** Font for runs that don't give one (the document's caption font). */
  defaultFont?: string;
  /** Ask for the top layer to be drawn again. */
  redraw(): void;
  /** Keys the place being typed into handles itself (Tab moves between table cells); true when it did. */
  keys?(e: KeyboardEvent): boolean;
  /** The text has changed (a table's row grows with the text typed into a cell). */
  typed?(t: RichText): void;
  /** Where the text starts in a box it is put in the middle or at the bottom of, or in a shape: as it grows it moves up, as it shows once done. */
  startOf?(t: RichText): Vec;
  /** What the keys do, shown at the end of the bar (Tab moves between table cells). */
  hint?: string;
  /** An area the bar keeps clear of, besides the text (the whole table, for a cell). */
  around?(): Rect;
  /**
   * Enter finishes typing and Alt+Enter (Option+Enter on a Mac) starts a new line (Settings ▸
   * Preferences). Otherwise Enter starts a new line and Esc finishes.
   */
  enterFinishes?(): boolean;
  /**
   * The text sits in a text box that shows its own frame and handles (Slides, Design, as in
   * PowerPoint): no dashed box or width handle of the editor's own inside it.
   */
  framed?: boolean;
  /** Say why Ctrl+V pasted nothing (the last copy was a drawing the browser would not put on the clipboard, so the text there is older). */
  refused?(message: string): void;
}

/** A finished caption: the text and where it now starts. */
export interface CaptionResult extends Omit<RichText, 'paras'> {
  paras?: Caption['paras'];
  x: number;
  y: number;
}

/** In a window marked to type into the text being edited (Insert > Symbol): moving there doesn't end the editing. */
const keepsTyping = (n: Node | null): boolean => !!(n instanceof Element && n.closest('[data-keeps-typing]'));

const SELECTION = 'rgba(40, 120, 255, 0.25)';
const MISSPELLED = '#e0302f';
const FORMATTING = '#2f6fdf';
/** Words ignored with "Ignore" or "Leave as written" while the program is open (lower case). */
const ignored = leftAsWritten;
/** The dashed box round the text being typed: the usual blue, or Canvas mode's teal (setCaptionTint). */
let FRAME = 'rgba(47, 111, 223, 0.6)';

/** Draw the box round the text being typed in `hex` (Canvas mode's teal, as the selection is), or in the usual blue (null). */
export function setCaptionTint(hex: string | null): void {
  const c = hex && /^#[0-9a-f]{6}$/i.test(hex) ? [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) : [47, 111, 223];
  FRAME = `rgba(${c.join(', ')}, 0.6)`;
}
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** The keys shown at the end of the bar, with Enter finishing the text when `enterDone`. */
export function keyHint(hint: string, enterDone: boolean, mac = isMac): string {
  if (!enterDone) return hint;
  const alt = mac ? 'Option+Enter' : 'Alt+Enter';
  return hint.replace(/(^| )Enter: /g, `$1${alt}: `).replace('Esc: done', 'Enter: done');
}

export class CaptionEditor {
  readonly ed: TextEditing;
  private ta: HTMLTextAreaElement;
  private bar: HTMLDivElement;
  private textBar!: TextBar;
  /** The keys that work while typing here ("Enter: new paragraph · Tab: indent · Esc: done"): the status bar shows them. */
  readonly hint: string;
  private closed = false;
  private caretOn = true;
  private blink: ReturnType<typeof setInterval> | null = null;
  private plainPaste = false;
  private clicks = { n: 0, time: 0, at: { x: 0, y: 0 } };
  private dragging: 'text' | 'wrap' | null = null;
  private wrapDragged = false;
  private speller: Speller | null = null;
  private spellerAsked = false;
  private dictSeen: string[] | null = null;
  /** The speller's personal words as given then: another editor may have given it others since (it is one for all). */
  private dictGiven: ReadonlySet<string> | undefined;
  private prefsSig = '';
  private checked: { t: RichText; left: number; spell: [number, number][]; issues: Issue[] } | null = null;
  private menu: HTMLDivElement | null = null;
  /** Called when the right-click menu closes (its arrow keys go). */
  private menuDone: (() => void) | null = null;
  /** The link window is open: the text stays open while it is. */
  private asking = false;
  /** What the file has turned off and ignored of its warnings, set up by the app: not underlined. */
  static fileChoices: (() => FileChoices) | null = null;
  /** Places in the file a link can go to (slides in a deck), set up by the app. */
  static linkPlaces: (() => { places: LinkPlace[]; title?: string } | null) | null = null;
  /** Touch mode: the kind of pointer last pressed on the field over the text (a pen's double-tap is Scribble's). */
  private padPressed = '';
  /** Touch mode: the latest hover move over the field, sent on to the drawing at the next frame. */
  private padMove: PointerEvent | null = null;
  /** Where the text started, and where startOf put it then: the text moves by as much as startOf's answer does. */
  private readonly start: { at: Vec; was: Vec | undefined };
  private readonly closeMenuOutside = (e: Event) => { if (this.menu && !this.menu.contains(e.target as Node)) this.closeMenu(); };

  constructor(
    private h: EditorHost,
    /** Left end of the first line's baseline, in document points. */
    private at: Vec,
    initial: Partial<RichText> & { runs: TextRun[] },
    defaults: rt.RunStyle,
    private done: (result: CaptionResult) => void,
    /** Turned text: degrees clockwise about `at`. It is typed turned, as it shows on the page. */
    private turn = 0,
  ) {
    this.ed = new TextEditing(initial, defaults, h.measure, h.defaultSize);
    this.start = { at, was: h.startOf?.(this.ed.t) };
    this.ed.onChange = (kind) => this.changed(kind);
    this.ed.onTyped = (typed) => afterTyping(this.ed, typed);
    const d = h.host.ownerDocument;
    this.ta = d.createElement('textarea');
    this.ta.className = 'text-input';
    this.ta.setAttribute('aria-label', 'Caption text');
    this.ta.spellcheck = false;
    this.ta.autocomplete = 'off';
    this.ta.setAttribute('autocorrect', 'off');
    this.ta.setAttribute('autocapitalize', 'off');
    this.ta.wrap = 'off';
    this.bar = d.createElement('div');
    this.bar.className = 'caption-bar';
    this.bar.setAttribute('role', 'toolbar');
    this.bar.setAttribute('aria-label', 'Text style');
    this.buildBar();
    this.hint = keyHint(this.h.hint ?? 'Enter: new paragraph · Tab: indent · Esc: done', !!this.h.enterFinishes?.());
    CaptionEditor.typingHere = this;
    CaptionEditor.onHint?.(this.hint);
    // View > Window and Colours > Text Formatting Bar: along the top of the drawing (so it never covers what is
    // drawn), floating by the text, or hidden (the keys still work)
    this.bar.classList.toggle('docked', CaptionEditor.barPlace === 'docked');
    // (and with the Text Formatting toolbox showing, that is the bar: the same one isn't shown twice)
    this.bar.hidden = CaptionEditor.barPlace === 'hidden' || !!CaptionEditor.barElsewhere?.();
    h.host.append(this.ta, this.bar);

    const ta = this.ta;
    ta.addEventListener('keydown', (e) => this.onKey(e));
    ta.addEventListener('beforeinput', (e) => this.beforeInput(e));
    ta.addEventListener('input', () => this.onInput());
    // (an input method starting closes the right-click menu, as a key does: its fixes are for the text as it was)
    ta.addEventListener('compositionstart', () => { this.closeMenu(); this.ed.compositionStart(); });
    ta.addEventListener('compositionupdate', (e) => { this.closeMenu(); this.ed.compositionUpdate(e.data ?? ''); });
    ta.addEventListener('compositionend', (e) => { this.closeMenu(); this.ed.compositionEnd(e.data ?? ''); this.syncInput(); });
    ta.addEventListener('copy', (e) => this.copy(e, false));
    ta.addEventListener('cut', (e) => { this.closeMenu(); this.copy(e, true); });
    ta.addEventListener('paste', (e) => { this.closeMenu(); this.paste(e); });
    // touch mode: the field covers the text so Apple Pencil's Scribble can write into it
    for (const t of ['pointerdown', 'pointerup', 'pointercancel'] as const) ta.addEventListener(t, (e) => this.padPointer(e));
    // (and a right-click or the wheel over it goes to the drawing under it: its menu, zoom and scrolling;
    // a right-click on the text itself, with no spelling or chemistry menu of ours, gives the field's own menu)
    ta.addEventListener('contextmenu', (e) => { if (!this.ownMenuHere(e)) this.padPass(e, () => new MouseEvent(e.type, e)); });
    // (a double-click goes there too, but not a pen's double-tap, which Scribble uses to select a
    // word; and the pointer moving over it, a mouse's or a finger's, but not a pen pressed on it,
    // which is writing: the system has that)
    ta.addEventListener('dblclick', (e) => { if (this.padPressed !== 'pen') this.padPass(e, () => new MouseEvent(e.type, e)); });
    ta.addEventListener('pointermove', (e) => { if (e.pointerType !== 'pen' || !e.buttons) this.padHover(e); });
    ta.addEventListener('wheel', (e) => this.padPass(e, () => new WheelEvent(e.type, e)), { passive: false });
    for (const el of [ta, this.bar] as HTMLElement[]) {
      el.addEventListener('focusout', (e) => {
        const to = e.relatedTarget as Node | null;
        if (this.asking || (to && (to === ta || this.bar.contains(to) || keepsTyping(to)))) return;
        // a click on the bar (or in a window that types here, such as Insert Symbol) keeps the text open; anything else outside ends the editing
        setTimeout(() => { if (!this.closed && !this.asking && d.activeElement !== ta && !this.bar.contains(d.activeElement) && !keepsTyping(d.activeElement)) this.finish(); }, 0);
      });
    }
    this.blink = setInterval(() => { this.caretOn = !this.caretOn; this.h.redraw(); }, 530);
    ta.focus({ preventScroll: true });
    this.changed('text');
  }

  get isOpen(): boolean {
    return !this.closed;
  }

  // ------------------------------------------------------------------ screen

  /** The text's box in document points (with a little room round it for clicking). */
  box(): Rect {
    const b = this.ed.layout().box;
    return { x1: this.at.x + b.x1, y1: this.at.y + b.y1, x2: this.at.x + b.x2, y2: this.at.y + b.y2 };
  }

  /** Where the handle that sets the text box width is. */
  private wrapHandle(): Vec {
    const b = this.box();
    const lay = this.ed.layout();
    return { x: this.at.x + Math.max(lay.boxWidth, b.x2 - this.at.x), y: (b.y1 + b.y2) / 2 };
  }

  /** A point on the page as the text sees it (turned back, for turned text). */
  private local(p: Vec): Vec {
    return this.turn ? turnAbout(p, this.at, -this.turn) : p;
  }

  /** What is at a point: the text, the width handle, or nothing of this editor. */
  hit(p: Vec): 'text' | 'wrap' | null {
    if (this.closed) return null;
    p = this.local(p);
    const px = 1 / this.h.view.scale;
    const w = this.wrapHandle();
    if (!this.h.framed && Math.abs(p.x - w.x) <= 6 * px && Math.abs(p.y - w.y) <= 8 * px) return 'wrap';
    const b = this.box();
    const pad = 4 * px;
    return p.x >= b.x1 - pad && p.x <= b.x2 + pad && p.y >= b.y1 - pad && p.y <= b.y2 + pad ? 'text' : null;
  }

  /** The link under a point of the page, if any. */
  linkAt(p: Vec): string | null {
    p = this.local(p);
    return linkAtPoint(this.ed.layout(), this.ed.t.runs, p.x - this.at.x, p.y - this.at.y)?.link ?? null;
  }

  /** What to show when the mouse rests on a point: where a link goes. */
  tip(p: Vec): string {
    const link = this.linkAt(p);
    return link ? linkTip(link, true) : '';
  }

  /**
   * A press on the text (put the caret there, or select a word or paragraph) or on the handle.
   * Ctrl+click on a link follows it (true), as in Word.
   */
  pointerDown(p: Vec, shift: boolean, ctrl = false): boolean {
    const where = this.hit(p);
    if (!where) return false;
    if (ctrl && where === 'text') {
      const link = this.linkAt(p);
      if (link) { void followLink(link); return true; }
    }
    p = this.local(p);
    this.ta.focus({ preventScroll: true });
    if (where === 'wrap') { this.dragging = 'wrap'; this.wrapDragged = false; return false; }
    this.dragging = 'text';
    const now = performance.now();
    const c = this.clicks;
    const px = 1 / this.h.view.scale;
    c.n = now - c.time < 450 && Math.hypot(p.x - c.at.x, p.y - c.at.y) < 4 * px ? c.n + 1 : 1;
    c.time = now;
    c.at = p;
    const hit = this.ed.placeAt(p.x - this.at.x, p.y - this.at.y), o = hit.offset;
    if (c.n === 2) this.ed.selectWord(o);
    else if (c.n >= 3) this.ed.selectParagraph(o);
    else this.ed.setCaret(hit, shift);
    return false;
  }

  // ------------------------------------------------------------------ links

  /** Insert > Link (Ctrl+K): link the selection, change the link the caret is in, or type a new one. */
  async editLink(): Promise<void> {
    if (this.closed || this.asking) return;
    const ed = this.ed;
    const here = ed.linkHere();
    const range = here && ed.collapsed ? here : { start: ed.start, end: ed.end };
    const shown = ed.text.slice(range.start, range.end);
    const places = CaptionEditor.linkPlaces?.();
    this.asking = true;
    try {
      const got = await askLink({ text: shown.includes('\n') ? null : shown, link: here?.link, places: places?.places, placeTitle: places?.title });
      if (this.closed) return;
      if (!got) return;
      if ('remove' in got) ed.removeLink();
      else ed.setLink(got.link, got.text);
    } finally {
      this.asking = false;
      if (!this.closed) this.ta.focus({ preventScroll: true });
    }
  }

  /** A screen point (from a pointer event) as a point on the page. */
  private pagePoint(e: MouseEvent): Vec {
    const r = this.h.host.getBoundingClientRect(), o = this.h.toScreen({ x: 0, y: 0 }), k = this.h.view.scale;
    return { x: (e.clientX - r.left - o.x) / k, y: (e.clientY - r.top - o.y) / k };
  }

  /**
   * A press on the field while it covers the text (touch mode). The pencil puts the caret where
   * it touches (so what Scribble writes goes in there) and leaves the stroke to the system: no
   * dragging a selection while writing. A finger or mouse press goes on to what is under the
   * field (the drawing), as if the field weren't there.
   */
  private padPointer(e: PointerEvent): void {
    if (!this.ta.classList.contains('scribble-pad') || this.closed) return;
    if (e.type === 'pointerdown') this.padPressed = e.pointerType;
    if (e.pointerType === 'pen') {
      // (the pen's barrel button: the spelling and chemistry menu on the text, as a right-click
      // gives; with none for that spot, the field's own menu shows, ownMenuHere)
      if (e.type === 'pointerdown' && e.button === 2) {
        const p = this.pagePoint(e);
        if (this.hit(p) === 'text') this.contextMenu(p, e.clientX, e.clientY);
        return;
      }
      if (e.type === 'pointerdown' && e.button === 0) {
        const p = this.pagePoint(e);
        if (this.hit(p) === 'text') this.pointerDown(p, false);
        else this.ed.setCaret(this.ed.text.length, false);
      } else this.pointerUp();
      return;
    }
    if (e.type !== 'pointerdown') return;
    const under = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el !== this.ta);
    if (!under) return;
    e.preventDefault();
    e.stopPropagation();
    under.dispatchEvent(new PointerEvent(e.type, e));
  }

  /**
   * In touch mode, a right-click on the text itself when no spelling or chemistry menu of ours
   * came up for it: the field's own menu shows (Cut, Copy, Paste), as it would with no pad.
   */
  private ownMenuHere(e: MouseEvent): boolean {
    if (!this.ta.classList.contains('scribble-pad') || this.closed || this.menu) return false;
    return this.hit(this.pagePoint(e)) === 'text';
  }

  /**
   * In touch mode, the pointer moving over the field: sent on to what is under it once a frame,
   * the latest move only (finding what is under the pointer on every move costs too much).
   */
  private padHover(e: PointerEvent): void {
    if (!this.ta.classList.contains('scribble-pad') || this.closed) return;
    e.stopPropagation();
    const waiting = this.padMove !== null;
    this.padMove = e;
    if (waiting) return;
    requestAnimationFrame(() => {
      const m = this.padMove;
      this.padMove = null;
      if (m) this.padPass(m, () => new PointerEvent(m.type, m));
    });
  }

  /** In touch mode, an event on the field over the text (`e`) sent on, as a copy, to what is under it. */
  private padPass(e: MouseEvent, copy: () => MouseEvent): void {
    if (!this.ta.classList.contains('scribble-pad') || this.closed) return;
    const under = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el !== this.ta);
    if (!under) return;
    e.preventDefault();
    e.stopPropagation();
    under.dispatchEvent(copy());
  }

  pointerMove(p: Vec): void {
    p = this.local(p);
    if (this.dragging === 'text' && this.clicks.n === 1) this.ed.setCaret(this.ed.placeAt(p.x - this.at.x, p.y - this.at.y), true);
    else if (this.dragging === 'wrap') {
      this.ed.setWrap(Math.max(4, p.x - this.at.x), !this.wrapDragged);
      this.wrapDragged = true;
    }
  }

  pointerUp(): void {
    this.dragging = null;
  }

  /** The mouse pointer to show over a point. */
  cursor(p: Vec): string {
    const w = this.hit(p);
    return w === 'wrap' ? 'ew-resize' : w === 'text' ? 'text' : '';
  }

  /** Draw the text, the selection, the caret and the box (on the top layer, in document points). */
  draw(ctx: CanvasRenderingContext2D): void {
    if (this.closed) return;
    const px = 1 / this.h.view.scale;
    const { x, y } = this.at;
    const lay = this.ed.layout();
    const b = this.box();
    // the box, and its width handle
    ctx.save();
    if (this.turn) { ctx.translate(x, y); ctx.rotate((this.turn * Math.PI) / 180); ctx.translate(-x, -y); }
    ctx.lineWidth = px;
    ctx.strokeStyle = FRAME;
    if (!this.h.framed) {
      ctx.setLineDash([3 * px, 2 * px]);
      ctx.strokeRect(b.x1 - 2 * px, b.y1 - 2 * px, b.x2 - b.x1 + 4 * px, b.y2 - b.y1 + 4 * px);
      ctx.setLineDash([]);
      const w = this.wrapHandle();
      ctx.fillStyle = this.ed.t.wrap !== undefined ? FRAME : '#fff';
      ctx.fillRect(w.x - 2.5 * px, w.y - 5 * px, 5 * px, 10 * px);
      ctx.strokeRect(w.x - 2.5 * px, w.y - 5 * px, 5 * px, 10 * px);
    }
    // selection under the text
    ctx.fillStyle = SELECTION;
    for (const r of this.ed.selectionRects()) ctx.fillRect(x + r.x1, y + r.y1, r.x2 - r.x1, r.y2 - r.y1);
    drawLayout(ctx, lay, x, y);
    if (this.ed.composing === null) {
      const c = this.checks();
      for (const [a, b] of c.spell) this.squiggle(ctx, a, b, MISSPELLED);
      for (const i of c.issues) this.squiggle(ctx, i.start, i.end, FORMATTING);
    }
    if (this.caretOn && (this.ed.collapsed || this.ed.composing !== null)) {
      const c = this.ed.caret();
      // (in the color of the text typed there: a black one can't be seen on a dark slide)
      ctx.fillStyle = this.ed.typingStyle().color ?? this.ed.defaults.color ?? '#000';
      ctx.fillRect(x + c.x - 0.6 * px, y + c.y1, 1.2 * px, c.y2 - c.y1);
    }
    ctx.restore();
  }

  /** A wavy underline under the text between two places. */
  private squiggle(ctx: CanvasRenderingContext2D, a: number, b: number, color: string): void {
    const px = 1 / this.h.view.scale;
    const lay = this.ed.layout();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.1 * px;
    for (const r of wavyLines(lay, a, b)) {
      const y = this.at.y + r.y;
      const step = 2 * px;
      ctx.beginPath();
      for (let x = this.at.x + r.x1, k = 0; x <= this.at.x + r.x2 + 1e-9; x += step, k++) {
        const yy = y + (k % 2 ? step * 0.6 : 0);
        if (k) ctx.lineTo(x, yy); else ctx.moveTo(x, yy);
      }
      ctx.stroke();
    }
  }

  /** Misspelled words and chemistry formatting slips (not the word being typed). */
  private checks(): { spell: [number, number][]; issues: Issue[] } {
    // (not what is turned off or ignored in this file)
    const file = CaptionEditor.fileChoices?.(), rules = typingPrefs.chemCheck !== false ? formatRules('list', file) : null;
    const wantSpell = typingPrefs.spelling && slipTypeShown(SPELLING, 'list', file);
    const wantChem = !!rules;
    if (!wantSpell && !wantChem) return { spell: [], issues: [] };
    const sp = this.speller;
    // the word lists are read the first time there is text to check, not when the app starts
    if (!sp && wantSpell && !this.spellerAsked) {
      this.spellerAsked = true;
      void loadSpeller().then((got) => {
        this.speller = got;
        // (word lists that could not be read: asked for again a little later)
        if (!got) setTimeout(() => { this.spellerAsked = false; }, SPELLER_RETRY_MS);
        this.checked = null; this.h.redraw();
      });
    }
    if (sp && (this.dictSeen !== typingPrefs.dictionary || this.dictGiven !== sp.personal)) {
      sp.setPersonal(typingPrefs.dictionary);
      for (const w of ignored) sp.ignore(w);
      this.dictSeen = typingPrefs.dictionary;
      this.dictGiven = sp.personal;
      this.checked = null;
    }
    const sig = JSON.stringify([wantSpell, rules, file?.textIgnored]);
    if (sig !== this.prefsSig) {
      this.prefsSig = sig;
      this.checked = null;
    }
    // (left as written somewhere else since the last check: this caption is checked again too)
    if (!this.checked || this.checked.t !== this.ed.t || this.checked.left !== leftAsWritten.size) {
      const text = this.ed.text;
      const looks = this.ed.looks();
      const leave = new Set([...ignored, ...typingPrefs.dictionary.map((w) => w.toLowerCase())]);
      this.checked = {
        left: leftAsWritten.size,
        t: this.ed.t,
        spell: wantSpell && sp ? sp.misspelled(text, (i) => looks[i]?.pos === 'sup').filter(([a, b]) => !slipIgnored(file, SPELLING, text.slice(a, b))) : [],
        issues: rules ? findIssues(text, (i) => looks[i] ?? { pos: 'base', italic: false }, leave, rules).filter((i) => !slipIgnored(file, FORMAT_TYPE[i.kind], text.slice(i.start, i.end))) : [],
      };
    }
    // the word the caret is at the end of is still being typed
    const at = this.ed.collapsed ? this.ed.focus : -1;
    const typing = ([a, b]: [number, number]) => at > a && at <= b;
    return { spell: this.checked.spell.filter((s) => !typing(s)), issues: this.checked.issues.filter((i) => !typing([i.start, i.end])) };
  }

  /** Right-click on the text: suggestions for a misspelled word, or the fix for a formatting slip. */
  contextMenu(p: Vec, clientX: number, clientY: number): void {
    this.closeMenu();
    // (while an input method writes, the words' places are those of the text without it)
    if (this.ed.composing !== null) return;
    // (the point turned back, for text typed turned)
    const q = this.local(p);
    const hit = this.ed.placeAt(q.x - this.at.x, q.y - this.at.y), o = hit.offset;
    const c = this.checks();
    const near = (a: number, b: number) => o >= a && o <= b;
    const word = c.spell.find(([a, b]) => near(a, b));
    const issue = c.issues.find((i) => near(i.start, i.end));
    const under = linkAtPoint(this.ed.layout(), this.ed.t.runs, q.x - this.at.x, q.y - this.at.y);
    const link = under?.link ?? (this.ed.collapsed ? null : this.ed.linkHere()?.link ?? null);
    if (!word && !issue && !link) return;
    const d = this.h.host.ownerDocument;
    const menu = d.createElement('div');
    menu.className = 'text-menu';
    menu.setAttribute('role', 'menu');
    const item = (label: string, on: (() => void) | null, title?: string) => {
      const b = d.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'menuitem');
      b.textContent = label;
      if (title) b.title = title;
      b.disabled = !on;
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => { this.closeMenu(); on?.(); this.ta.focus({ preventScroll: true }); });
      menu.appendChild(b);
    };
    // (a line between the items, or the edge, takes no keys from the text)
    menu.addEventListener('mousedown', (e) => e.preventDefault());
    if (issue) {
      item(`${issue.message}: change to ${issue.fixed}`, () => this.ed.fix(issue.edits, 'fix'));
      item('Leave as Written', () => { leaveAsWritten(this.ed.text.slice(issue.start, issue.end)); this.checked = null; this.h.redraw(); });
    }
    if (word) {
      if (issue) menu.appendChild(d.createElement('hr'));
      const [a, b] = word;
      const text = this.ed.text.slice(a, b);
      const sugg = this.speller?.suggestions(text) ?? [];
      for (const w of sugg) item(w, () => this.ed.fix([{ start: a, end: b, text: w }], 'spell'));
      if (!sugg.length) item('No suggestions', null);
      menu.appendChild(d.createElement('hr'));
      item('Add to Dictionary', () => setTypingPrefs({ dictionary: [...typingPrefs.dictionary, text] }), 'Accept this word from now on (Edit ▸ Typing and Spelling lists your words)');
      item('Ignore', () => { leaveAsWritten(text); this.speller?.ignore(text); this.checked = null; this.h.redraw(); }, 'Accept this word until Chemweave is closed');
    }
    if (link) {
      if (word || issue) menu.appendChild(d.createElement('hr'));
      // the caret goes into the link, so the commands below act on all of it
      if (under) this.ed.linkClicked(under, hit);
      else if (this.ed.collapsed || !this.ed.linkHere()) this.ed.setCaret(hit);
      const into = () => { if (under) this.ed.goIntoLink(under, hit); };
      for (const l of linkMenuLines(link, () => { into(); void this.editLink(); }, () => { into(); this.ed.removeLink(); })) item(l.label, l.run, l.title);
    }
    // (a box of the text bar, its font size say, may have the keys: they are the text's again)
    if (d.activeElement !== this.ta) this.ta.focus({ preventScroll: true });
    this.menuDone = placeTextMenu(menu, clientX, clientY, this.ta, d, () => { this.closeMenu(); this.ta.focus({ preventScroll: true }); });
    this.menu = menu;
    d.addEventListener('pointerdown', this.closeMenuOutside, true);
  }

  private closeMenu(): void {
    if (!this.menu) return;
    this.menu.remove();
    this.menu = null;
    this.menuDone?.();
    this.menuDone = null;
    this.h.host.ownerDocument.removeEventListener('pointerdown', this.closeMenuOutside, true);
  }

  /** Keep the bar and the hidden text field by the text when the drawing is scrolled or zoomed. */
  place(): void {
    if (this.closed) return;
    let b = this.box();
    const a = this.h.around?.();
    if (a) b = { x1: Math.min(b.x1, a.x1), y1: Math.min(b.y1, a.y1), x2: Math.max(b.x2, a.x2), y2: Math.max(b.y2, a.y2) };
    const tl = this.h.toScreen({ x: b.x1, y: b.y1 }), br = this.h.toScreen({ x: b.x2, y: b.y2 });
    // the hidden field sits at the caret, so an input method's word list shows there
    const c = this.ed.caret();
    const cp = this.h.toScreen({ x: this.at.x + c.x, y: this.at.y + c.y1 });
    const ts = this.ta.style;
    const line = Math.max(8, (c.y2 - c.y1) * this.h.view.scale);
    const pad = touchOn();
    this.ta.classList.toggle('scribble-pad', pad);
    if (pad) {
      // Scribble writes into the field under the pencil: the field covers the text, with room
      // to the right and below to write more (presses on it are passed on: padPointer)
      const x1 = Math.min(tl.x, br.x), y1 = Math.min(tl.y, br.y), w = Math.abs(br.x - tl.x), hgt = Math.abs(br.y - tl.y);
      ts.left = `${x1 - 8}px`;
      ts.top = `${y1 - 8}px`;
      ts.width = `${Math.max(240, w + Math.max(160, w / 2)) + 16}px`;
      ts.height = `${Math.max(64, hgt + 1.5 * line) + 16}px`;
    } else {
      ts.left = `${cp.x}px`;
      ts.top = `${cp.y}px`;
      ts.width = '';
      ts.height = `${line}px`;
    }
    if (CaptionEditor.barPlace === 'docked' && !this.bar.hidden) {
      // along the top, clear of the floating toolboxes over it (they would hide its font box)
      // (all its rows: in a narrow window, or beside a toolbox, its buttons wrap onto a second)
      for (let h = 0, next = 34; next > h; h = next, next = Math.min(this.bar.offsetHeight, 200)) {
        // bounded: each turn's bar is taller than the one before, up to 200 px
        const free = this.clearOfToolboxes(0, next);
        // (no room clear of both rows: clear of the first)
        if (h && !free) break;
        this.bar.style.left = free ? `${free.x1}px` : '';
        this.bar.style.maxWidth = free ? `${free.x2 - free.x1}px` : '';
      }
    }
    if (CaptionEditor.barPlace !== 'floating') return;
    // the bar sits above the text, or below it near the top of the window
    const hb = this.bar.offsetHeight || 32;
    const below = tl.y - hb - 8 < 0, top = below ? br.y + 8 : tl.y - hb - 8;
    const wb = this.bar.offsetWidth || 420, free = this.clearOfToolboxes(top, top + hb, wb);
    const left = Math.max((free?.x1 ?? 0) + 4, Math.min(tl.x, (free?.x2 ?? this.h.host.clientWidth) - wb - 4));
    this.bar.style.left = `${left}px`;
    this.bar.style.top = `${top}px`;
  }

  /**
   * The widest stretch across the drawing with no floating toolbox over it, from `y1` to `y2` down
   * it, in the drawing's own pixels; null when none is in the way, or what is left is too narrow.
   */
  private clearOfToolboxes(y1: number, y2: number, least = 320): { x1: number; x2: number } | null {
    const host = this.h.host, o = host.getBoundingClientRect(), w = host.clientWidth;
    const over = [...host.ownerDocument.querySelectorAll('.toolbox.floating')].map((t) => t.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.bottom > o.top + y1 && r.top < o.top + y2 && r.right > o.left && r.left < o.left + w)
      .sort((a, b) => a.left - b.left);
    if (!over.length) return null;
    let best = { x1: 0, x2: 0 }, from = 0;
    for (const [l, r] of [...over.map((t) => [t.left - o.left, t.right - o.left]), [w, w]]) {
      if (l - from > best.x2 - best.x1) best = { x1: from, x2: l };
      from = Math.max(from, r);
    }
    return best.x2 - best.x1 >= least ? best : null;
  }

  /** True when the same bar shows elsewhere (the Text Formatting toolbox), so this one stays hidden. */
  static barElsewhere: (() => boolean) | null = null;

  /** Where the bar goes (View > Window and Colours > Text Formatting Bar). */
  static barPlace: 'docked' | 'floating' | 'hidden' = 'docked';

  /** Called whenever the text or the selection changes (the Slides ribbon shows how it looks). */
  static onState: (() => void) | null = null;

  /** Typing starts (the keys that work, for the status bar) or ends (null). */
  static onHint: ((hint: string | null) => void) | null = null;
  /** The text being typed in now, if any (so a box that closes after the next one opened says nothing). */
  private static typingHere: CaptionEditor | null = null;

  /** Put the keyboard back in the text (after a ribbon button or box). */
  focusText(): void {
    if (!this.closed) this.ta.focus({ preventScroll: true });
  }

  /** Stop editing and hand back the text. */
  finish(): void {
    if (this.closed) return;
    // the last word gets its chemistry formatting (CH2Cl2 typed in a table cell, then Tab)
    finishTyped(this.ed);
    this.closed = true;
    if (CaptionEditor.typingHere === this) { CaptionEditor.typingHere = null; CaptionEditor.onHint?.(null); }
    this.closeMenu();
    if (this.blink) clearInterval(this.blink);
    this.ta.remove();
    this.bar.remove();
    const r = this.ed.result();
    // how far the text's start moves along its line
    let along = 0;
    // a centred or right-aligned caption without a text box keeps its centre or right end
    if (r.wrap === undefined && r.width !== undefined) {
      const free = { ...r, width: undefined };
      const widest = layoutText(free, this.h.defaultSize, this.h.measure).boxWidth;
      if (r.justify === 'center') along = (r.width - widest) / 2;
      else if (r.justify === 'right') along = r.width - widest;
      r.width = r.justify === 'left' ? undefined : widest;
    }
    // (turned text runs along a line turned about where it starts)
    const t = (this.turn * Math.PI) / 180;
    // (from where it started: what was typed is put in its box, where that is kept, by the change itself)
    const { at } = this.start;
    this.done({ ...r, x: at.x + along * Math.cos(t), y: at.y + along * Math.sin(t) });
    this.h.redraw();
  }

  // ------------------------------------------------------------------ changes

  private changed(kind: 'text' | 'selection'): void {
    if (this.closed) return;
    this.caretOn = true;
    if (kind === 'text' || !this.ed.composing) this.syncInput();
    if (kind === 'text') this.h.typed?.(this.ed.t);
    const { at, was } = this.start, now = kind === 'text' && was ? this.h.startOf?.(this.ed.t) : undefined;
    if (now && was) this.at = { x: at.x + now.x - was.x, y: at.y + now.y - was.y };
    this.textBar.refresh();
    this.place();
    this.h.redraw();
    CaptionEditor.onState?.();
  }

  /**
   * Keep the selected text in the hidden field, selected, so the system's copy, screen readers
   * and input methods see what is selected here.
   */
  private syncInput(): void {
    if (this.ed.composing !== null) return;
    const sel = this.ed.collapsed ? '' : richToPlain(this.ed.selected());
    if (this.ta.value !== sel) this.ta.value = sel;
    this.ta.setSelectionRange(0, sel.length);
  }

  private onKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.isComposing || e.keyCode === 229) return;
    if (this.menu && e.key === 'Escape') { e.preventDefault(); this.closeMenu(); return; }
    this.closeMenu();
    if (this.h.keys?.(e)) { e.preventDefault(); return; }
    const ed = this.ed;
    const ctrl = isMac ? e.metaKey : e.ctrlKey;
    const run = (f: () => void) => { e.preventDefault(); f(); };
    // styling keys come from the key map (Edit > Hotkeys), so they can be changed
    const chord = chordOf(e);
    const action = chord ? keymap.lookup('text', chord, e) : undefined;
    // (Esc given a styling of its own does that, as it does in a document)
    if ((e.key === 'Escape' && !action) || (e.key === 'Enter' && ctrl)) return run(() => this.finish());
    // Settings ▸ Preferences: Enter finishes, Alt+Enter starts a new paragraph (Shift+Enter still breaks the line)
    if (e.key === 'Enter' && !e.altKey && !e.shiftKey && this.h.enterFinishes?.()) return run(() => this.finish());
    if (action && parseAction(action).arg === 'link') return run(() => void this.editLink());
    if (action) return run(() => ed.toggle(parseAction(action).arg as rt.Toggle));
    const shift = e.shiftKey;
    const word = isMac ? e.altKey : e.ctrlKey;
    const moves: Record<string, Move> = isMac && e.metaKey
      ? { ArrowLeft: 'lineStart', ArrowRight: 'lineEnd', ArrowUp: 'textStart', ArrowDown: 'textEnd' }
      : { ArrowLeft: word ? 'wordLeft' : 'left', ArrowRight: word ? 'wordRight' : 'right', ArrowUp: 'up', ArrowDown: 'down', Home: e.ctrlKey ? 'textStart' : 'lineStart', End: e.ctrlKey ? 'textEnd' : 'lineEnd' };
    if (moves[e.key]) return run(() => ed.move(moves[e.key], shift));
    switch (e.key) {
      case 'Enter': return run(() => ed.enter(shift));
      case 'Backspace': return run(() => ed.backspace(word));
      // (Shift+Delete with text selected is Cut on Windows and Linux: left to the text field, whose cut event does it)
      case 'Delete': if (shift && !ctrl && !isMac && !ed.collapsed) return; return run(() => ed.deleteForward(word));
      case 'Tab': return run(() => ed.indent(shift ? -1 : 1));
    }
    if (!ctrl) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !shift) run(() => ed.undo());
    else if (k === 'y' || (k === 'z' && shift)) run(() => ed.redo());
    else if (k === 'a') run(() => ed.selectAll());
    // Ctrl+Shift+V pastes the text without its styles
    else if (k === 'v' && shift) this.plainPaste = true;
  }

  private beforeInput(e: InputEvent): void {
    // (text can come without a key: an emoji picker, dictation)
    this.closeMenu();
    if (e.isComposing) return;
    const t = e.inputType;
    const ed = this.ed;
    if (t === 'insertCompositionText') return;
    e.preventDefault();
    if (t === 'insertText' || t === 'insertReplacementText') { if (e.data) ed.type(e.data); }
    else if (t === 'insertLineBreak' || t === 'insertParagraph') ed.enter(t === 'insertLineBreak');
    else if (t === 'deleteContentBackward') ed.backspace();
    else if (t === 'deleteContentForward') ed.deleteForward();
    else if (t === 'deleteWordBackward') ed.backspace(true);
    else if (t === 'deleteWordForward') ed.deleteForward(true);
    else if (t === 'historyUndo') ed.undo();
    else if (t === 'historyRedo') ed.redo();
    else if (t.startsWith('format')) {
      const f = ({ formatBold: 'bold', formatItalic: 'italic', formatUnderline: 'underline', formatSubscript: 'sub', formatSuperscript: 'sup' } as Record<string, rt.Toggle>)[t];
      if (f) ed.toggle(f);
    }
    // pasting and dropping arrive as their own events
  }

  /** Typing a browser didn't announce first (older ones): the field holds what was typed. */
  private onInput(): void {
    if (this.ed.composing !== null) return;
    this.closeMenu();
    const v = this.ta.value;
    const sel = this.ed.collapsed ? '' : richToPlain(this.ed.selected());
    if (v !== sel) this.ed.type(v);
    this.syncInput();
  }

  private copy(e: ClipboardEvent, cut: boolean): void {
    e.preventDefault();
    if (this.ed.collapsed || !e.clipboardData) return;
    const sel = this.ed.selected();
    // (other programs get the numbers a list shows here, copied from partway down too)
    const shown = { runs: sel.runs, paras: numberedAsShown(fitParas(this.ed.t.paras, paraCount(this.ed.text)), this.ed.selectedParas()[0], sel.paras) };
    e.clipboardData.setData('text/plain', richToPlain(shown));
    e.clipboardData.setData('text/html', richToHtml(shown, { justify: this.ed.t.justify, defaultSize: this.h.defaultSize, ownParas: sel.paras, looks: [{ size: this.h.defaultSize, ...(this.h.defaultFont ? { font: this.h.defaultFont } : {}) }] }));
    if (cut) this.ed.replaceSelection([], undefined, 'cut');
  }

  private paste(e: ClipboardEvent): void {
    e.preventDefault();
    e.stopPropagation();
    const plain = this.plainPaste;
    this.plainPaste = false;
    // (after a drawing copied here that the browser would not put on the clipboard, the text still there is
    // from before the copy: never pasted, as Paste elsewhere refuses it; coordinators #1164, from #1126)
    if (copyWasRefused()) { this.h.refused?.(NO_TEXT_IN_DRAWING); return; }
    const data = e.clipboardData;
    if (!data) return;
    const html = plain ? '' : data.getData('text/html');
    // (a structure or equation in text copied from a document isn't pasted with it: said, never dropped silently)
    const left = leftOutNote(html);
    if (left) this.h.refused?.(left);
    const rich = html ? htmlToRich(html) : null;
    if (rich) {
      // pasted text takes the font and size of the text it goes into, unless it brings its own
      const base = this.ed.typingStyle();
      const runs = rich.runs.map((r) => ({ ...r, size: r.size ?? base.size, ...(r.font || !base.font ? {} : { font: base.font }) }));
      this.ed.replaceSelection(rt.normalizeRuns(runs), parasToPaste(rich.paras));
      return;
    }
    const text = data.getData('text/plain');
    if (text) { this.ed.pastePlain(text); return; }
    // (in the Windows app, a drawing copied here as an object for Word has its SMILES only as "SMILES": that, read from the clipboard)
    if (pasteLacksText(data)) void nativeText().catch(() => '').then((t) => { if (t && !this.closed) { this.closeMenu(); this.ed.pastePlain(t); } });
  }

  // ------------------------------------------------------------------ the bar

  private buildBar(): void {
    const ed = this.ed;
    // the same bar as the Text Formatting toolbox's (src/ui/text-bar.ts)
    this.textBar = buildTextBar(this.bar, {
      format: (f) => { applyFormat(ed, f); return true; },
      type: (ch) => { ed.type(ch); return true; },
      link: () => void this.editLink(),
      state: () => {
        const p = ed.currentPara();
        return { style: ed.currentStyle(), align: ed.currentAlign(), list: p.list, line: ed.t.lineSpacing ?? 1, ...ed.spacingLook(), wrap: ed.t.wrap, link: !!ed.linkHere(), defaultFont: this.h.defaultFont, ...(ed.defaults.color ? { defaultColor: ed.defaults.color } : {}) };
      },
      back: () => { if (!this.closed) this.ta.focus({ preventScroll: true }); },
      resized: () => this.place(),
    });
    // (the keys that work while typing go in the status bar, so the bar is only as long as its buttons)
  }
}
