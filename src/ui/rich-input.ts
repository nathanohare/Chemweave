// The box a cell is typed in: plain text as a textarea would hold it, and a look for each
// character so part of it can be made bold, italic or underlined while typing (issue #503), as
// in Excel. It answers to the parts of a textarea the sheet uses (value, selectionStart,
// setRangeText…). The browser edits the text; the looks follow by comparing the text before and
// after, so typed characters take the look of the one before them.

import { copyWasRefused, nativeText, pasteLacksText } from '../io/clipboard';
import { type RunLook, type TextRun, type ToggleLook, cleanLook, runsFrom, spliceLooks, toggleLooks, toggledLook } from '../sheet/rich-text';

/** What a box held, for its own Undo. */
interface BoxState { text: string; looks: RunLook[]; at: number }

export class RichInput {
  readonly el: HTMLDivElement;
  private text = '';
  private looks: RunLook[] = [];
  /** The selection when the box last had it (a ribbon button takes the focus before it acts). */
  private sel = { start: 0, end: 0 };
  /** Bold, Italic… pressed with nothing selected: the look of what is typed next, there. */
  private typing: { at: number; look: RunLook } | null = null;
  private composing = false;

  constructor() {
    const el = document.createElement('div');
    el.contentEditable = 'true';
    el.setAttribute('role', 'textbox');
    el.setAttribute('aria-multiline', 'true');
    this.el = el;
    el.addEventListener('compositionstart', () => { this.composing = true; });
    el.addEventListener('compositionend', () => { this.composing = false; this.read(); this.remember(); });
    // the browser's own Bold and Italic would put its markup in; Ctrl+B is the sheet's
    el.addEventListener('beforeinput', (e) => { if (e.inputType.startsWith('format')) e.preventDefault(); });
    // Enter (or Shift+Enter) where the box's owner lets it through is a new line, put in here: the
    // browser's own would add a <div> or <br> that the box, drawn again in its own markup, can lose
    el.addEventListener('beforeinput', (e) => {
      if (e.inputType !== 'insertParagraph' && e.inputType !== 'insertLineBreak') return;
      e.preventDefault();
      this.insert('\n');
    });
    el.addEventListener('input', () => { this.read(); this.remember(); });
    // Ctrl+Z and Ctrl+Y take back and bring again what was typed or set in the box, as a
    // textarea's own Undo does. The browser's own Undo can't: the box is drawn again in its own
    // markup after every change, which leaves the browser's history pointing at markup that has
    // gone (F3 Needs Owner 9). With nothing to take back here the keys go on to the page, and the
    // browser's own Undo is never let through.
    el.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      const redo = k === 'y' || (k === 'z' && e.shiftKey);
      if ((k === 'z' || redo) && this.step(redo)) { e.preventDefault(); e.stopPropagation(); }
    });
    el.addEventListener('beforeinput', (e) => {
      if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') { e.preventDefault(); this.step(e.inputType === 'historyRedo'); }
    });
    // pasted or dropped text comes in plain
    el.addEventListener('paste', (e) => {
      // (after a refused copy of a drawing the text on the clipboard is older than the copy: the window says so instead)
      if (copyWasRefused()) return;
      const t = e.clipboardData?.getData('text/plain');
      e.preventDefault();
      if (t) this.insert(t.replace(/\r\n?/g, '\n'));
      // (in the Windows app, a drawing copied here as an object for Word has its SMILES only as "SMILES": that, while the box still has the focus)
      else if (pasteLacksText(e.clipboardData)) void nativeText().catch(() => '').then((s) => { if (s && document.activeElement === el) this.insert(s.replace(/\r\n?/g, '\n')); });
    });
    // text dropped here goes in where it is let go; the box's own text, dragged, moves there (with
    // Ctrl, or Option on a Mac, it is copied), its looks with it
    let own: { start: number; end: number } | null = null;
    el.addEventListener('dragstart', () => { this.keepSelection(); own = this.sel.end > this.sel.start ? { ...this.sel } : null; });
    el.addEventListener('dragend', () => { own = null; });
    el.addEventListener('drop', (e) => {
      e.preventDefault();
      const from = own;
      own = null;
      const t = e.dataTransfer?.getData('text/plain');
      if (!t) return;
      const at = this.placeAt(e.clientX, e.clientY);
      if (from) this.dropOwn(from, at ?? from.end, e.ctrlKey || e.altKey);
      else {
        if (at !== null) this.setSelectionRange(at, at);
        this.insert(t.replace(/\r\n?/g, '\n'));
      }
    });
    // (only while the box has the focus: boxes made and dropped, as Outline View's are, leave nothing behind)
    const onSel = () => this.keepSelection();
    el.addEventListener('focus', () => document.addEventListener('selectionchange', onSel));
    el.addEventListener('blur', () => document.removeEventListener('selectionchange', onSel));
  }

  // ---------------------------------------------------------------- the textarea's ways

  get value(): string { return this.text; }

  /** New text, keeping the looks of what stayed the same (the formula bar typed in). */
  set value(v: string) { this.setTypedValue(v); }

  /**
   * New text typed elsewhere (the formula bar), with the caret where it is once the change is made:
   * the caret says which of two alike characters changed (deleting the first a of "aa" keeps the second's look).
   */
  setTypedValue(v: string, caret?: number): void {
    if (v === this.text) return;
    this.looks = spliceLooks(this.text, v, this.looks, null, caret);
    this.text = v;
    this.typing = null;
    const end = Math.min(this.sel.end, v.length);
    this.render();
    this.sel = { start: Math.min(this.sel.start, end), end };
    this.remember();
  }

  /** New text with each character's look given (a change the box works out itself, such as indenting lines), as one step of its Undo. */
  setValueLooks(v: string, looks: RunLook[]): void {
    if (looks.length !== v.length) { this.value = v; return; }
    this.looks = looks.map(cleanLook);
    this.text = v;
    this.typing = null;
    const end = Math.min(this.sel.end, v.length);
    this.render();
    this.sel = { start: Math.min(this.sel.start, end), end };
    this.remember();
  }

  get hidden(): boolean { return !!this.el.hidden; }
  set hidden(h: boolean) { this.el.hidden = h; }
  get style(): CSSStyleDeclaration { return this.el.style; }
  get scrollHeight(): number { return this.el.scrollHeight; }
  set className(c: string) { this.el.className = c; }
  set spellcheck(on: boolean) { this.el.spellcheck = on; }
  setAttribute(name: string, value: string): void { this.el.setAttribute(name, value); }
  addEventListener<K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void): void { this.el.addEventListener(type, fn); }

  get selectionStart(): number { this.keepSelection(); return this.sel.start; }
  get selectionEnd(): number { this.keepSelection(); return this.sel.end; }

  focus(opts?: FocusOptions): void {
    this.el.focus(opts);
    this.place(this.sel.start, this.sel.end);
  }

  setSelectionRange(start: number, end: number): void {
    const n = this.text.length;
    this.sel = { start: Math.max(0, Math.min(start, n)), end: Math.max(0, Math.min(end, n)) };
    if (this.sel.end < this.sel.start) this.sel.end = this.sel.start;
    this.typing = null;
    if (this.el.isConnected && document.activeElement === this.el) this.place(this.sel.start, this.sel.end);
  }

  select(): void { this.setSelectionRange(0, this.text.length); }

  /** Put text in place of part of it, as a textarea's setRangeText does ('end' puts the caret after it). */
  setRangeText(t: string, start: number, end: number, mode: 'select' | 'start' | 'end' | 'preserve' = 'preserve'): void {
    const before = this.text;
    const after = before.slice(0, start) + t + before.slice(end);
    const like = this.typing && this.typing.at === start ? this.typing.look : null;
    this.looks = [...this.looks.slice(0, start), ...Array.from({ length: t.length }, () => ({ ...(like ?? this.looks[start - 1] ?? this.looks[end] ?? {}) })), ...this.looks.slice(end)];
    this.text = after;
    this.typing = null;
    this.render();
    if (mode === 'end') this.setSelectionRange(start + t.length, start + t.length);
    else if (mode === 'start') this.setSelectionRange(start, start);
    else if (mode === 'select') this.setSelectionRange(start, start + t.length);
    this.remember(true);
  }

  /**
   * Several replacements as one change (one Undo step): each `at` is a place in the text as it is
   * before any of them, and they may come in any order (bullets on several lines).
   */
  setRangeTexts(edits: readonly { at: number; remove: number; insert: string }[]): void {
    if (!edits.length) return;
    const was = this.text, had = this.looks;
    // (the kept pieces and the new ones, joined once: many bullets in long notes don't copy it all for each.
    // Of two at one place, the later in the list comes first.)
    const texts: string[] = [], looks: RunLook[] = [];
    const keep = (from: number, to: number) => { texts.push(was.slice(from, to)); for (let i = from; i < to; i++) looks.push(had[i]); };
    let at = 0;
    for (const e of edits.map((x, i) => ({ ...x, i })).sort((a, b) => a.at - b.at || b.i - a.i)) {
      keep(at, e.at);
      const like = had[e.at - 1] ?? had[e.at + e.remove] ?? {};
      texts.push(e.insert);
      for (let i = 0; i < e.insert.length; i++) looks.push({ ...like });
      at = Math.max(at, e.at + e.remove);
    }
    keep(at, was.length);
    this.text = texts.join('');
    this.looks = looks;
    this.typing = null;
    this.render();
    this.remember(true);
  }

  // ---------------------------------------------------------------- formatting

  /** New text and its looks (a cell opened for typing). */
  setText(text: string, looks?: RunLook[]): void {
    this.text = text;
    this.looks = looks && looks.length === text.length ? looks.map(cleanLook) : Array.from({ length: text.length }, () => ({}));
    this.typing = null;
    this.sel = { start: text.length, end: text.length };
    this.render();
    // (a box opened with new text starts its Undo there)
    this.past = [];
    this.future = [];
    this.last = this.snap();
    this.lastAt = 0;
  }

  /** Each character's look put right to what was made of the last change, as part of that change: the box's Undo, caret and the look for what is typed next stay. */
  correctLooks(looks: RunLook[]): void {
    if (looks.length !== this.text.length) return;
    this.keepSelection();
    const typing = this.typing;
    this.looks = looks.map(cleanLook);
    this.render();
    if (this.el.isConnected && document.activeElement === this.el) this.place(this.sel.start, this.sel.end);
    this.typing = typing;
    this.last = this.snap();
  }

  /** The look of each character. */
  get charLooks(): RunLook[] { return this.looks; }

  /** The text as runs, or undefined when it has one look throughout. */
  get runs(): TextRun[] | undefined { return runsFrom(this.text, this.looks); }

  /**
   * Bold, Italic, Underline: on or off for the selected text, or for what is typed next when
   * nothing is selected. `base`: whether the cell itself has the look; `ukind`: its underline's kind.
   */
  toggle(key: ToggleLook, base = false, ukind?: string): void {
    // (the selection as it is now: Ctrl+I can come before the browser says Shift+arrow moved it)
    this.keepSelection();
    const { start, end } = this.sel;
    if (start === end) {
      const look = this.typing?.at === start ? this.typing.look : this.looks[start - 1] ?? this.looks[start] ?? {};
      this.typing = { at: start, look: toggledLook(look, key, base, ukind) };
      return;
    }
    this.looks = toggleLooks(this.looks, start, end, key, base, ukind);
    this.render();
    this.place(start, end);
    this.remember(true);
  }

  /** Subscript or superscript on or off: for the selected text, or for what is typed next. */
  togglePos(pos: 'sub' | 'sup'): void {
    this.keepSelection();
    const { start, end } = this.sel;
    const flip = (l: RunLook, on: boolean): RunLook => { const { pos: _, ...rest } = l; return on ? { ...rest, pos } : rest; };
    if (start === end) {
      const look = this.typing?.at === start ? this.typing.look : this.looks[start - 1] ?? this.looks[start] ?? {};
      this.typing = { at: start, look: flip(look, look.pos !== pos) };
      return;
    }
    const on = !this.looks.slice(start, end).every((l) => l.pos === pos);
    this.looks = this.looks.map((l, i) => (i >= start && i < end ? flip(l, on) : l));
    this.render();
    this.place(start, end);
    this.remember(true);
  }

  /** Whether the selected text (or what is typed next) has a look, as the ribbon shows it pressed. */
  has(key: ToggleLook, base = false): boolean {
    this.keepSelection();
    const { start, end } = this.sel;
    if (start === end) {
      const look = this.typing?.at === start ? this.typing.look : this.looks[start - 1] ?? this.looks[start] ?? {};
      return look[key] ?? base;
    }
    return this.looks.slice(start, end).every((l) => l[key] ?? base);
  }

  // ---------------------------------------------------------------- the box's own Undo

  private past: BoxState[] = [];
  private future: BoxState[] = [];
  private last: BoxState = { text: '', looks: [], at: 0 };
  private lastAt = 0;

  /** Whether the box's own Undo (or Redo) has something to take back (or bring again). */
  get canUndo(): boolean { return this.past.length > 0; }
  get canRedo(): boolean { return this.future.length > 0; }

  private snap(): BoxState { return { text: this.text, looks: this.looks.map((l) => ({ ...l })), at: this.sel.end }; }

  /**
   * After a change: what was there before it is a step to take back. Typing in quick succession
   * is one step; `alone` (a look set, text put in by a command) is a step of its own.
   */
  private remember(alone = false): void {
    if (this.composing) return;
    const now = this.snap();
    if (now.text === this.last.text && JSON.stringify(now.looks) === JSON.stringify(this.last.looks)) { this.last = now; return; }
    const t = Date.now();
    if (alone || !this.past.length || t - this.lastAt > 800) this.past.push(this.last);
    if (this.past.length > 200) this.past.shift();
    this.lastAt = alone ? 0 : t;
    this.future = [];
    this.last = now;
  }

  /** Undo (or Redo) in the box: false when there is nothing to take back (or bring again). */
  step(redo: boolean): boolean {
    const from = redo ? this.future : this.past, to = redo ? this.past : this.future;
    const s = from.pop();
    if (!s) return false;
    to.push(this.snap());
    this.text = s.text;
    this.looks = s.looks.map((l) => ({ ...l }));
    this.typing = null;
    this.render();
    this.sel = { start: s.at, end: s.at };
    if (this.el.isConnected && document.activeElement === this.el) this.place(s.at, s.at);
    this.last = this.snap();
    this.lastAt = 0;
    // (whoever follows the box's text takes it as after any change)
    this.el.dispatchEvent(new Event('input'));
    return true;
  }

  // ---------------------------------------------------------------- inside

  private insert(t: string): void {
    this.keepSelection();
    this.setRangeText(t, this.sel.start, this.sel.end, 'end');
    this.el.dispatchEvent(new Event('input', { bubbles: true }));
  }

  /** The place in the text under a point on the screen, or null when the point is not over the text. */
  private placeAt(x: number, y: number): number | null {
    const doc = this.el.ownerDocument as Document & {
      caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null;
      caretRangeFromPoint?(x: number, y: number): Range | null;
    };
    const p = doc.caretPositionFromPoint?.(x, y);
    const r = p ? null : doc.caretRangeFromPoint?.(x, y);
    const node = p?.offsetNode ?? r?.startContainer, offset = p?.offset ?? r?.startOffset ?? 0;
    return node && this.el.contains(node) ? Math.min(offsetIn(this.el, node, offset), this.text.length) : null;
  }

  /** Part of the box's own text dropped at another place in it: moved there (or copied), as one step of its Undo. */
  private dropOwn(from: { start: number; end: number }, at: number, copy: boolean): void {
    const { start, end } = from;
    // let go on itself: nothing moves
    if (!copy && at >= start && at <= end) { this.setSelectionRange(start, end); return; }
    const t = this.text.slice(start, end), l = this.looks.slice(start, end);
    let text = this.text, looks = this.looks, to = at;
    if (!copy) {
      text = text.slice(0, start) + text.slice(end);
      looks = [...looks.slice(0, start), ...looks.slice(end)];
      if (at > end) to -= end - start;
    }
    this.text = text.slice(0, to) + t + text.slice(to);
    this.looks = [...looks.slice(0, to), ...l.map((x) => ({ ...x })), ...looks.slice(to)];
    this.typing = null;
    this.render();
    this.setSelectionRange(to, to + t.length);
    this.remember(true);
    this.el.dispatchEvent(new Event('input', { bubbles: true }));
  }

  /** The browser changed the text: the looks follow, and the box is drawn again in its own markup. */
  private read(): void {
    if (this.composing) return;
    const after = textOf(this.el);
    if (after === this.text && this.el.childNodes.length && this.drawn()) return;
    const caret = this.domSelection();
    const typed = this.typing;
    this.looks = spliceLooks(this.text, after, this.looks, typed && caret && caret.end > typed.at ? typed.look : null, caret?.end);
    // (the look pressed for what is typed next is used up by typing, and dropped by any other change, a
    // Backspace too; an input method's word given up changes nothing and leaves it)
    if (typed && after !== this.text) this.typing = null;
    this.text = after;
    this.render();
    if (caret) { this.sel = caret; this.place(caret.start, caret.end); }
  }

  /** Is the box's markup what render() makes (the browser can add its own while typing)? */
  private drawn(): boolean {
    for (const n of Array.from(this.el.childNodes)) {
      if (n.nodeType === Node.TEXT_NODE) return false;
      const e = n as HTMLElement;
      if (e.tagName === 'BR' && e.dataset.end !== undefined) continue;
      if (e.tagName !== 'SPAN' || e.childNodes.length !== 1 || e.firstChild!.nodeType !== Node.TEXT_NODE) return false;
    }
    return true;
  }

  private render(): void {
    const el = this.el;
    el.textContent = '';
    for (const run of runsFrom(this.text, this.looks) ?? (this.text ? [{ text: this.text }] : [])) {
      const span = document.createElement('span');
      span.textContent = run.text;
      const l = cleanLook(run);
      if (l.bold !== undefined) span.style.fontWeight = l.bold ? 'bold' : 'normal';
      if (l.italic !== undefined) span.style.fontStyle = l.italic ? 'italic' : 'normal';
      const lines = [l.underline ? 'underline' : '', l.strike ? 'line-through' : ''].filter(Boolean).join(' ');
      // (turned off in a cell that has it: none, so the cell's own line isn't shown under it)
      if (lines || l.underline === false || l.strike === false) span.style.textDecoration = lines || 'none';
      if (l.color) span.style.color = l.color;
      if (l.font) span.style.fontFamily = `"${l.font}"`;
      // (a subscript or superscript is 70% of its own size, when it has one, not of the box's)
      const small = l.pos === 'sub' || l.pos === 'sup' ? 0.7 : 1;
      if (l.size) span.style.fontSize = `${Math.round(((l.size * 4) / 3) * small * 100) / 100}px`;
      else if (small < 1) span.style.fontSize = '70%';
      if (small < 1) span.style.verticalAlign = l.pos === 'sub' ? 'sub' : 'super';
      el.append(span);
    }
    // the line after a last new line shows, and an empty box keeps its height
    if (!this.text || this.text.endsWith('\n')) {
      const br = document.createElement('br');
      br.dataset.end = '';
      el.append(br);
    }
  }

  /** Remember where the selection is while the box has it. */
  private keepSelection(): void {
    if (document.activeElement !== this.el) return;
    const got = this.domSelection();
    if (got && (got.start !== this.sel.start || got.end !== this.sel.end)) {
      this.sel = got;
      // (an input method moves the caret along the word being written: the look waits for the word)
      if (this.typing && !this.composing && this.typing.at !== got.start) this.typing = null;
    }
  }

  private domSelection(): { start: number; end: number } | null {
    const s = this.el.ownerDocument.getSelection();
    if (!s || !s.rangeCount) return null;
    const r = s.getRangeAt(0);
    if (!this.el.contains(r.startContainer) || !this.el.contains(r.endContainer)) return null;
    const a = offsetIn(this.el, r.startContainer, r.startOffset), b = offsetIn(this.el, r.endContainer, r.endOffset);
    return { start: Math.min(a, b), end: Math.max(a, b) };
  }

  private place(start: number, end: number): void {
    const doc = this.el.ownerDocument;
    const s = doc.getSelection();
    if (!s || document.activeElement !== this.el) return;
    const a = pointAt(this.el, start), b = pointAt(this.el, end);
    const r = doc.createRange();
    r.setStart(a.node, a.offset);
    r.setEnd(b.node, b.offset);
    s.removeAllRanges();
    s.addRange(r);
  }
}

/** The text of the box as the browser left it: <br> and new blocks are new lines. */
export function textOf(el: HTMLElement): string {
  let out = '';
  const walk = (n: Node) => {
    for (const k of Array.from(n.childNodes)) {
      if (k.nodeType === Node.TEXT_NODE) out += (k as Text).data;
      else if (k.nodeType === Node.ELEMENT_NODE) {
        const e = k as HTMLElement;
        if (e.tagName === 'BR') { if (e.dataset.end === undefined) out += '\n'; continue; }
        const block = e.tagName === 'DIV' || e.tagName === 'P';
        if (block && out && !out.endsWith('\n')) out += '\n';
        walk(e);
      }
    }
  };
  walk(el);
  return out;
}

/** A place in the box's markup as a place in its text. */
function offsetIn(root: HTMLElement, node: Node, offset: number): number {
  let n = 0;
  let found = -1;
  const walk = (p: Node): boolean => {
    if (p === node && p.nodeType !== Node.TEXT_NODE) {
      // a place between children: the text of the children before it
      const kids = Array.from(p.childNodes);
      for (let i = 0; i < offset && i < kids.length; i++) n += textOf(wrap(kids[i])).length;
      found = n;
      return true;
    }
    for (const k of Array.from(p.childNodes)) {
      if (k === node && k.nodeType === Node.TEXT_NODE) { found = n + offset; return true; }
      if (k.nodeType === Node.TEXT_NODE) n += (k as Text).data.length;
      else if (k.nodeType === Node.ELEMENT_NODE) {
        const e = k as HTMLElement;
        if (e.tagName === 'BR') { if (e === node) { found = n; return true; } if (e.dataset.end === undefined) n++; continue; }
        if (walk(e)) return true;
      }
    }
    return false;
  };
  walk(root);
  return found < 0 ? n : found;
}

/** A node's text, read as the box's would be. */
function wrap(k: Node): HTMLElement {
  const d = document.createElement('div');
  d.append(k.cloneNode(true));
  return d;
}

/** A place in the text as a place in the box's markup (as render() draws it). */
function pointAt(root: HTMLElement, at: number): { node: Node; offset: number } {
  let n = 0;
  for (const k of Array.from(root.childNodes)) {
    const t = k.firstChild;
    if (k.nodeType === Node.ELEMENT_NODE && (k as HTMLElement).tagName === 'SPAN' && t?.nodeType === Node.TEXT_NODE) {
      const len = (t as Text).data.length;
      if (at <= n + len) return { node: t, offset: at - n };
      n += len;
    }
  }
  return { node: root, offset: root.childNodes.length - (root.lastChild && (root.lastChild as HTMLElement).dataset?.end !== undefined ? 1 : 0) };
}
