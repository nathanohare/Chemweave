// A one-line text field that shows subscripts and superscripts as they will look (the Smart
// Scheme pane's rows). It keeps its own text: each character is plain, subscript or superscript,
// either set by hand (the formatting bar, Ctrl+= and Ctrl+Shift+=) or worked out by chemical
// interpretation as you type (the digits of formulas drop, as they do in a ready-made
// cycle's species). Turning interpretation off leaves the text as typed. Where the field's text can
// hold them (`looks`), characters can also be bold, italic or underlined (Ctrl+B, Ctrl+I, Ctrl+U).

import { chemRuns } from '../text/chemtext';
import type { TextPart } from '../chem/smart-scheme';
import { raisedBy } from './si-formula';

export type Pos = '' | 'sub' | 'sup';
/** Bold, italic and underline, as bits. */
const BOLD = 1, ITALIC = 2, UNDER = 4;
export type FieldLook = 'bold' | 'italic' | 'underline';
const BIT: Record<FieldLook, number> = { bold: BOLD, italic: ITALIC, underline: UNDER };
interface Ch { c: string; pos: Pos; set: boolean; look?: number }
const lookOf = (p: TextPart): number => (p.bold ? BOLD : 0) | (p.italic ? ITALIC : 0) | (p.underline ? UNDER : 0);
const lookParts = (n: number): Partial<TextPart> => ({ ...(n & BOLD ? { bold: true } : {}), ...(n & ITALIC ? { italic: true } : {}), ...(n & UNDER ? { underline: true } : {}) });

export interface RichFieldOptions {
  placeholder: string;
  label: string;
  /** Is chemical interpretation on? */
  chem(): boolean;
  /** The text was changed and finished (Enter, or the caret left the field). */
  done(parts: TextPart[]): void;
  /** The caret moved, or the formatting where it is changed (the bar shows it). */
  onState?(f: RichField): void;
  /** Bold, italic and underline can be set on characters (the text they go to keeps them). */
  looks?: boolean;
  /** A key pressed in the field, before the field takes it: true when it was dealt with. */
  keys?(e: KeyboardEvent, f: RichField): boolean;
  /**
   * Undo (redo false) or Redo with nothing typed in the field to take back or bring again: the
   * drawing's own, as a document's text box hands Ctrl+Z to the document once its own typing is undone.
   */
  history?(redo: boolean): void;
}

/** Where each character of `text` goes with chemical interpretation on. */
export function chemPositions(text: string): Pos[] {
  // markup characters are taken as plain text here (the bar sets sub- and superscripts)
  const safe = text.replace(/[_^]/g, ' ');
  const out: Pos[] = [];
  // one place for each UTF-16 unit, as the field's characters and the page's selection offsets count
  for (const r of chemRuns(safe)) for (let i = 0; i < r.text.length; i++) out.push(r.sub ? 'sub' : r.sup ? 'sup' : '');
  while (out.length < text.length) out.push('');
  return out.slice(0, text.length);
}

export class RichField {
  readonly el: HTMLDivElement;
  private chars: Ch[] = [];
  private was = '';
  /** What the next typed characters are: set by the bar with nothing selected (null: as the text before the caret). */
  private pending: Pos | 'auto' | null = null;
  /** Bold, italic, underline set by the keys with nothing selected, for the next typed characters (null: as the character before). */
  private pendingLook: number | null = null;
  private caretAt = -1;
  private undo: Ch[][] = [];
  /** What Ctrl+Z took back in the field, for Ctrl+Y to put back (emptied by the next change). */
  private redo: Ch[][] = [];
  private composing = false;
  /** The selection as it last was, for what a script or an input method then puts in its place. */
  private selWas: [number, number] | null = null;

  constructor(parts: TextPart[], private o: RichFieldOptions) {
    const el = document.createElement('div');
    this.el = el;
    el.className = 'sp-rich';
    el.contentEditable = 'true';
    el.tabIndex = 0;
    el.spellcheck = false;
    el.setAttribute('role', 'textbox');
    el.setAttribute('aria-label', o.label);
    // (it pastes text only: the window types a paste's text in where the clipboard has no plain text, in main.ts)
    el.dataset.pasteTextOnly = '';
    el.dataset.placeholder = o.placeholder;
    this.load(parts);
    this.was = this.key();
    this.wasParts = this.parts();
    this.render(null);
    el.addEventListener('beforeinput', (e) => this.onInput(e));
    // an input method (Chinese, Japanese, a dead-key accent) is mid-word until compositionend: redrawing
    // the text then would end the composition and leave raw letters
    el.addEventListener('compositionstart', () => { this.selWas = this.selection(); this.composing = true; });
    el.addEventListener('compositionend', () => { this.composing = false; this.resync(); });
    // text a script put in the box itself (execCommand, as the window types a copied drawing's SMILES in): a
    // browser tells of it only here, with no beforeinput (what the field takes in there never gets this far)
    el.addEventListener('input', (e) => { if (!this.composing && !(e as InputEvent).isComposing) this.resync(); });
    el.addEventListener('keydown', (e) => this.onKey(e));
    el.addEventListener('focus', () => { document.addEventListener('selectionchange', this.onSel); this.onSel(); });
    // (what the bar or the keys set for the next characters is for here and now: not for when the field is next clicked in)
    el.addEventListener('blur', () => { document.removeEventListener('selectionchange', this.onSel); this.forgetNext(); this.commit(); });
    // (the app's file keys, Ctrl+S, finish what is typed first)
    el.addEventListener('change', () => this.commit());
    // pasted text comes in as plain text (through beforeinput)
    el.addEventListener('drop', (e) => e.preventDefault());
  }

  // ---------------------------------------------------------------- the text

  private load(parts: TextPart[]): void {
    this.chars = parts.flatMap((p) => p.text.split('').map((c) => ({ c, pos: (p.sub ? 'sub' : p.sup ? 'sup' : '') as Pos, set: false, ...(this.o.looks && lookOf(p) ? { look: lookOf(p) } : {}) })));
    this.settle(true);
  }

  /** The text's characters as pieces of plain, subscript and superscript text. */
  parts(): TextPart[] {
    const out: TextPart[] = [];
    for (const ch of this.chars) {
      const last = out[out.length - 1];
      const pos = ch.pos;
      const look = ch.look ?? 0;
      if (last && (pos === 'sub') === !!last.sub && (pos === 'sup') === !!last.sup && look === lookOf(last)) last.text += ch.c;
      else out.push({ text: ch.c, ...(pos ? { [pos]: true } : {}), ...lookParts(look) });
    }
    return out;
  }

  text(): string { return this.chars.map((c) => c.c).join(''); }
  private key(): string { return this.chars.map((c) => c.c + c.pos + (c.look ? c.look : '')).join('|'); }

  /**
   * Characters not set by hand go where interpretation puts them. With `mark`, a character that
   * sits where interpretation wouldn't put it counts as set by hand (text loaded, or pasted).
   */
  private settle(mark = false): void {
    const want = this.o.chem() ? chemPositions(this.text()) : this.chars.map(() => '' as Pos);
    this.chars.forEach((ch, i) => {
      if (mark) ch.set = ch.pos !== want[i];
      else if (!ch.set) ch.pos = want[i];
      // set by hand to where interpretation puts it anyway: left to interpretation
      else if (ch.pos === want[i]) ch.set = false;
    });
  }

  /** Chemical interpretation was turned on or off: the text is worked out again. */
  rechem(): void {
    this.remember();
    this.settle();
    this.render(this.selection());
  }

  // ---------------------------------------------------------------- the caret

  private offsetOf(node: Node, off: number): number {
    const r = document.createRange();
    r.setStart(this.el, 0);
    r.setEnd(node, off);
    return r.toString().length;
  }

  /** The selection in the field, as character offsets (start ≤ end). */
  selection(): [number, number] | null {
    const s = document.getSelection();
    if (!s || !s.rangeCount || !this.el.contains(s.anchorNode) || !this.el.contains(s.focusNode)) return null;
    const a = this.offsetOf(s.anchorNode!, s.anchorOffset), b = this.offsetOf(s.focusNode!, s.focusOffset);
    return a <= b ? [a, b] : [b, a];
  }

  private spot(at: number): [Node, number] {
    const walk = document.createTreeWalker(this.el, NodeFilter.SHOW_TEXT);
    let n: Node | null, left = at, last: Node | null = null;
    while ((n = walk.nextNode())) {
      const len = n.textContent?.length ?? 0;
      if (left <= len) return [n, left];
      left -= len;
      last = n;
    }
    return last ? [last, last.textContent?.length ?? 0] : [this.el, 0];
  }

  select(a: number, b = a): void {
    const s = document.getSelection();
    if (!s) return;
    const [n1, o1] = this.spot(a), [n2, o2] = this.spot(b);
    s.setBaseAndExtent(n1, o1, n2, o2);
    this.caretAt = a === b ? a : -1;
    this.selWas = this.selection();
  }

  focusAll(): void { this.el.focus(); this.select(0, this.chars.length); }

  private onSel = (): void => {
    const sel = this.selection();
    // (an input method moves it as it goes: what its word replaces is what was selected when it began)
    if (!this.composing) this.selWas = sel;
    // the caret moved somewhere else: what the bar set for the next characters is forgotten
    if (!sel || sel[0] !== sel[1] || sel[0] !== this.caretAt) { this.pending = null; this.pendingLook = null; this.caretAt = sel && sel[0] === sel[1] ? sel[0] : -1; }
    this.o.onState?.(this);
  };

  /** Where the next character typed at `at` goes (what the bar shows with nothing selected). */
  private nextPos(at: number): { pos: Pos; set: boolean; look?: number } {
    const prev = this.chars[at - 1];
    // bold, italic, underline: as set for what is typed next, else as the character before (as in Word)
    const look = this.pendingLook ?? prev?.look ?? 0;
    const l = look ? { look } : {};
    if (this.pending === 'auto') return { pos: '', set: false, ...l };
    if (this.pending) return { pos: this.pending, set: true, ...l };
    return prev?.set ? { pos: prev.pos, set: true, ...l } : { pos: '', set: false, ...l };
  }

  /** Is bold (italic, underline) on where the caret is, or over all that is selected? */
  hasLook(key: FieldLook): boolean {
    const sel = this.selection();
    if (!sel) return false;
    const [a, b] = sel;
    const bit = BIT[key];
    if (a === b) return !!((this.pendingLook ?? this.chars[a - 1]?.look ?? 0) & bit);
    return this.chars.slice(a, b).every((c) => (c.look ?? 0) & bit);
  }

  /** Bold, italic or underline on or off: over the selection, or for what is typed next. */
  toggleLook(key: FieldLook): void {
    if (!this.o.looks) return;
    const sel = this.selection();
    if (!sel) return;
    const [a, b] = sel;
    const bit = BIT[key];
    if (a === b) {
      this.pendingLook = (this.pendingLook ?? this.chars[a - 1]?.look ?? 0) ^ bit;
      this.caretAt = a;
      this.o.onState?.(this);
      return;
    }
    this.remember();
    const off = this.chars.slice(a, b).every((c) => (c.look ?? 0) & bit);
    for (const ch of this.chars.slice(a, b)) {
      const n = off ? (ch.look ?? 0) & ~bit : (ch.look ?? 0) | bit;
      if (n) ch.look = n; else delete ch.look;
    }
    this.render([a, b]);
  }

  /** Is subscript (or superscript) on where the caret is, or over all that is selected? */
  state(pos: 'sub' | 'sup'): boolean {
    const sel = this.selection();
    if (!sel) return false;
    const [a, b] = sel;
    if (a === b) {
      if (this.pending) return this.pending === pos;
      const prev = this.chars[a - 1];
      return !!prev && prev.pos === pos;
    }
    return this.chars.slice(a, b).every((c) => c.pos === pos);
  }

  // ---------------------------------------------------------------- changes

  /** Forget what the bar or the keys set for the next characters typed. */
  private forgetNext(): void { this.pending = null; this.pendingLook = null; this.caretAt = -1; }

  private remember(): void {
    this.redo = [];
    this.undo.push(this.chars.map((c) => ({ ...c })));
    if (this.undo.length > 100) this.undo.shift();
  }

  /** Put text in place of the selection (or at the caret), as the bar's symbols do. */
  insert(text: string): void {
    const [a, b] = this.selection() ?? [this.chars.length, this.chars.length];
    const t = text.replace(/\s*[\r\n]+\s*/g, ' ');
    this.remember();
    const how = this.nextPos(a);
    // the field's characters are UTF-16 units, like the page's selection offsets
    this.put(a, b, t, how);
    this.settle();
    const at = a + t.length;
    this.render([at, at]);
  }

  /** The characters from `a` to `b` replaced by `text`'s (of any length: they are never passed as arguments). */
  private put(a: number, b: number, text: string, how: Omit<RichField['chars'][number], 'c'>): void {
    this.chars = this.chars.slice(0, a).concat(text.split('').map((c) => ({ c, ...how })), this.chars.slice(b));
  }

  private remove(a: number, b: number): void {
    if (b <= a) return;
    this.remember();
    this.chars.splice(a, b - a);
    this.settle();
    this.render([a, a]);
  }

  /** Subscript or superscript on or off: over the selection, or for what is typed next. */
  toggle(pos: 'sub' | 'sup'): void {
    const sel = this.selection();
    if (!sel) return;
    const [a, b] = sel;
    if (a === b) {
      this.pending = this.state(pos) ? 'auto' : pos;
      this.caretAt = a;
      this.o.onState?.(this);
      return;
    }
    this.remember();
    const off = this.chars.slice(a, b).every((c) => c.pos === pos);
    for (const ch of this.chars.slice(a, b)) { ch.pos = off ? '' : pos; ch.set = true; }
    this.settle();
    this.render([a, b]);
  }

  private onInput(e: InputEvent): void {
    const len = this.chars.length;
    const [a, b] = this.selection() ?? [len, len];
    const word = (i: number, dir: -1 | 1) => {
      const t = this.text();
      let j = i;
      if (dir < 0) { while (j > 0 && /\s/.test(t[j - 1])) j--; while (j > 0 && !/\s/.test(t[j - 1])) j--; } else { while (j < t.length && /\s/.test(t[j])) j++; while (j < t.length && !/\s/.test(t[j])) j++; }
      return j;
    };
    // one character left or right of `i`: both halves of a pair that is one character (an emoji) go together
    const before = (i: number) => (i >= 2 && /[\uDC00-\uDFFF]/.test(this.chars[i - 1].c) && /[\uD800-\uDBFF]/.test(this.chars[i - 2].c) ? i - 2 : Math.max(0, i - 1));
    const after = (i: number) => (i + 2 <= len && /[\uD800-\uDBFF]/.test(this.chars[i].c) && /[\uDC00-\uDFFF]/.test(this.chars[i + 1].c) ? i + 2 : Math.min(len, i + 1));
    switch (e.inputType) {
      case 'insertText': case 'insertReplacementText': case 'insertFromPaste': case 'insertFromDrop': case 'insertFromYank': {
        const t = e.data ?? e.dataTransfer?.getData('text/plain') ?? '';
        e.preventDefault();
        if (t) this.insert(t);
        return;
      }
      case 'deleteContentBackward': e.preventDefault(); this.remove(a === b ? before(a) : a, b); return;
      case 'deleteContentForward': e.preventDefault(); this.remove(a, a === b ? after(b) : b); return;
      case 'deleteWordBackward': e.preventDefault(); this.remove(a === b ? word(a, -1) : a, b); return;
      case 'deleteWordForward': e.preventDefault(); this.remove(a, a === b ? word(b, 1) : b); return;
      case 'deleteSoftLineBackward': case 'deleteHardLineBackward': e.preventDefault(); this.remove(a === b ? 0 : a, b); return;
      case 'deleteSoftLineForward': case 'deleteHardLineForward': e.preventDefault(); this.remove(a, a === b ? len : b); return;
      case 'deleteByCut': case 'deleteContent': case 'deleteByDrag': e.preventDefault(); this.remove(a, b); return;
      case 'insertParagraph': case 'insertLineBreak': e.preventDefault(); return;
      case 'historyUndo': e.preventDefault(); this.undoKey(false); return;
      case 'formatSubscript': e.preventDefault(); this.toggle('sub'); return;
      case 'formatSuperscript': e.preventDefault(); this.toggle('sup'); return;
      case 'formatBold': e.preventDefault(); this.toggleLook('bold'); return;
      case 'formatItalic': e.preventDefault(); this.toggleLook('italic'); return;
      case 'formatUnderline': e.preventDefault(); this.toggleLook('underline'); return;
      case 'historyRedo': e.preventDefault(); this.undoKey(true); return;
      // (an input method's steps are read when it finishes, at compositionend)
      default: if (!this.composing && !e.isComposing) setTimeout(() => this.resync());
    }
  }

  /** Ctrl+Z or Ctrl+Y: the field's own typing first, then the drawing's. */
  private undoKey(redo: boolean): void {
    if (!redo && this.undo.length) { this.back(); return; }
    if (redo && this.redo.length) { this.forward(); return; }
    // (typed and not finished: the drawing's Undo or Redo would lose it)
    if (this.unfinished()) return;
    // the drawing's history moves on: what the field took back is no longer there to put back,
    // and what the bar set for the next characters was for the text as it was
    this.redo = [];
    this.forgetNext();
    this.o.history?.(redo);
  }

  private back(): void {
    const prev = this.undo.pop();
    if (!prev) return;
    this.redo.push(this.chars);
    this.chars = prev;
    this.forgetNext();
    this.render([this.chars.length, this.chars.length]);
  }

  /** Ctrl+Y: put back what Ctrl+Z took back in the field. */
  private forward(): void {
    const next = this.redo.pop();
    if (!next) return;
    this.undo.push(this.chars);
    this.chars = next;
    this.forgetNext();
    this.render([this.chars.length, this.chars.length]);
  }

  /** Something changed the field the field didn't do itself (an input method, a script's typing): read it again. */
  private resync(): void {
    const sel = this.selection();
    const out: Ch[] = [];
    const walk = (n: Node, pos: Pos, look: number) => {
      if (n.nodeType === Node.TEXT_NODE) { for (const c of (n.textContent ?? '').split('')) out.push({ c, pos, set: false, ...(look ? { look } : {}) }); return; }
      const el = n as HTMLElement;
      const tag = el.tagName;
      const p: Pos = raisedBy(el) ?? pos;
      const st = el.style;
      const l = !this.o.looks ? 0 : look | (tag === 'B' || tag === 'STRONG' || st?.fontWeight === 'bold' ? BOLD : 0) | (tag === 'I' || tag === 'EM' || st?.fontStyle === 'italic' ? ITALIC : 0) | (tag === 'U' || st?.textDecoration === 'underline' ? UNDER : 0);
      for (const k of n.childNodes) walk(k, p, l);
    };
    for (const k of this.el.childNodes) walk(k, '', 0);
    if (out.map((c) => c.c + c.pos + (c.look ? c.look : '')).join('|') === this.key()) return;
    if (this.takeTyped(out.map((c) => c.c).join(''), sel)) return;
    this.remember();
    this.chars = out;
    this.settle(true);
    this.render(sel);
  }

  /**
   * The box's text is now `now`: what is new in it goes in as typing does (in one step, where
   * interpretation or the text before it puts it), whatever piece of the page it landed in, and the
   * rest stays as it was. False when the text is the same (only its formatting was changed), or when the
   * caret has left the field, so there is no telling where the new text ends: the page is read instead.
   */
  private takeTyped(now: string, sel: [number, number] | null): boolean {
    const was = this.text();
    if (now === was || !sel) return false;
    // the same text at both ends, the end's no further back than the caret: it stands after what was typed
    const most = Math.min(was.length, now.length);
    let tail = 0, head = 0;
    while (tail < Math.min(most, now.length - sel[1]) && was[was.length - 1 - tail] === now[now.length - 1 - tail]) tail++;
    // and the start's no further than where the selection it replaced began, so letters it repeats are new ones
    // too (as `insert` has it; only when that selection ends where the text kept does)
    const from = this.selWas && this.selWas[1] === was.length - tail ? this.selWas[0] : most;
    while (head < Math.min(most - tail, from) && was[head] === now[head]) head++;
    const typed = now.slice(head, now.length - tail);
    this.remember();
    const how = this.nextPos(head);
    this.put(head, was.length - tail, typed, how);
    this.settle();
    const at = head + typed.length;
    this.render([at, at]);
    return true;
  }

  private onKey(e: KeyboardEvent): void {
    // (Enter and Escape during an input-method composition belong to the method: they accept or drop the candidate)
    if (e.isComposing || this.composing || e.keyCode === 229) return;
    const mod = e.ctrlKey || e.metaKey;
    if (this.o.keys?.(e, this)) { e.preventDefault(); return; }
    if (e.key === 'Enter') { e.preventDefault(); this.el.blur(); return; }
    if (e.key === 'Escape') { e.preventDefault(); this.undo = []; this.redo = []; this.load(this.wasParts); this.render(null); this.el.blur(); return; }
    if (mod && !e.altKey && (e.key === '=' || e.key === '+')) { e.preventDefault(); this.toggle(e.shiftKey || e.key === '+' ? 'sup' : 'sub'); return; }
    if (mod && !e.altKey && (e.key.toLowerCase() === 'z' || (!e.shiftKey && e.key.toLowerCase() === 'y'))) { e.preventDefault(); this.undoKey(e.shiftKey || e.key.toLowerCase() === 'y'); return; }
    // Ctrl+B, Ctrl+I, Ctrl+U on the selected characters, or on what is typed next
    if (mod && !e.altKey && !e.shiftKey && this.o.looks && /^[biu]$/i.test(e.key)) { e.preventDefault(); this.toggleLook(({ b: 'bold', i: 'italic', u: 'underline' } as const)[e.key.toLowerCase() as 'b' | 'i' | 'u']); }
  }

  /** The text as last finished (Escape goes back to it). */
  private wasParts: TextPart[] = [];

  /** Typed and not finished yet (it goes to the drawing on Enter or when the caret leaves). */
  unfinished(): boolean { return this.key() !== this.was; }

  /** Show other text (a preset chosen in a window): it counts as finished. */
  setParts(parts: TextPart[]): void {
    this.load(parts);
    this.render(null);
    this.undo = [];
    this.redo = [];
    this.was = this.key();
    this.wasParts = this.parts();
  }

  /** Hand what is typed on to another field: this one then has nothing of its own to finish. */
  handOver(to: RichField): void {
    if (this.unfinished()) { to.load(this.parts()); to.render(null); }
    this.was = this.key();
  }

  /** Finished: the text goes to the drawing if it changed. */
  commit(): void {
    const k = this.key();
    // (unchanged, as it was finished: what Ctrl+Z took back and forth here is over with all the same,
    // or a Ctrl+Y after the field is clicked in again would bring back text taken back before)
    if (k === this.was) { this.undo = []; this.redo = []; return; }
    this.was = k;
    this.wasParts = this.parts();
    // finished: it is the drawing's now, and Ctrl+Z takes it back there
    this.undo = [];
    this.redo = [];
    this.o.done(this.parts());
  }

  /** Show the text, with the selection at these offsets (null: leave the caret alone). */
  private render(sel: [number, number] | null): void {
    const frag = document.createDocumentFragment();
    for (const p of this.parts()) {
      const styled = p.bold || p.italic || p.underline;
      if (p.sub || p.sup || styled) {
        const e = document.createElement(p.sub ? 'sub' : p.sup ? 'sup' : 'span');
        e.textContent = p.text;
        if (p.bold) e.style.fontWeight = 'bold';
        if (p.italic) e.style.fontStyle = 'italic';
        if (p.underline) e.style.textDecoration = 'underline';
        frag.append(e);
      } else frag.append(document.createTextNode(p.text));
    }
    this.el.replaceChildren(frag);
    this.el.classList.toggle('empty', !this.chars.length);
    if (sel && document.activeElement === this.el) this.select(sel[0], sel[1]);
    this.o.onState?.(this);
  }
}
