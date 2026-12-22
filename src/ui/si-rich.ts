// A box for SI text with its formatting (a procedure, an NMR report, a section's text): bold,
// italic, underline, superscript and subscript, and mentions of compounds that show their
// current ID. What is typed is kept in SI Assistant's text format (src/si/markup.ts).
//
// Ctrl+B, Ctrl+I and Ctrl+U as in Word; Ctrl+= subscript, Ctrl+Shift+= superscript; typing
// "@" offers the project's compounds to mention.

import { startsAsCdxml } from '../io/cdxml-sniff';
import { copyWasRefused, nativeText, pasteLacksText } from '../io/clipboard';
import { popupHost } from './popup-host';
import { cleanPastedHtml, hasFormatting } from './si-paste-html';
import { checkSpelling, formatTyped, spellingMenu } from './si-spell';
import { WORD_ENDS } from '../text/chemtext';
import { MENTION, STRUCT, parseMarkup, writeMarkup, type Paragraph, type Run, type VAlign } from '../si/markup';

export interface SiRichHost {
  /** How a link shows: a mention as its compound's ID ("2b"), citations as numbers. */
  label(ref: string): string;
  /** The compounds that can be mentioned (for "@"): id and how it shows ("2b 1-Phenylethanol"). */
  mentionable?(): { id: string; label: string; text: string }[];
  /** A structure in the text (@struct{s-…}, in a scheme's conditions) as an SVG picture; null shows its label. */
  picture?(ref: string): string | null;
  /** Whether a structure in the text (@struct{s-…}) pasted here is one this box has (its scheme's own); without this, none is. */
  hasStructure?(ref: string): boolean;
  /** Typing stopped (or the box was left) with this text. */
  changed(text: string): void;
  /**
   * A paste with no text on the clipboard (a drawing or a picture) or a CDXML drawing as text:
   * the host makes it an object of the text (a figure). `place` puts the object's paragraph where
   * the caret was (on an empty line, in its place; else after the caret's line) and gives the
   * box's text with it, for the host to save. Without this, such a paste does nothing.
   */
  pasteObject?(e: ClipboardEvent, place: (p: Paragraph) => string): void;
  /** Whether a paste with text is a drawing all the same (the text only its SMILES); it then goes to pasteObject too. */
  holdsObject?(e: ClipboardEvent): boolean;
  /**
   * What a figure's or table's tag in the text says ("[Table] - Caption"). With it, a figure or
   * table line is that tag alone, which can be dragged to another place in the text (its caption
   * is the object's own: object-captions.ts); without it, the line shows its caption, to type in.
   */
  objectTitle?(kind: 'figure' | 'table', id: string): string;
  /** Something typed was refused, and why (a figure's or table's tag deleted from the keyboard). */
  refused?(why: string): void;
}

/**
 * Which SI links a paste into a box keeps: mentions and citations always; an inline structure
 * (@struct{…}) only in a box whose host has it (a structure is kept in its own scheme's folder, so
 * pasted into another scheme or a procedure box it would show as "?" and be dropped from the SI).
 */
export function refKeeper(host: Pick<SiRichHost, 'hasStructure'>): (ref: string) => boolean {
  return (ref) => !ref.startsWith(STRUCT) || host.hasStructure?.(ref) === true;
}

export const KEEP_TAGS = 'A table or figure leaves the text with Delete Table or Delete Figure (it goes to the Trash); drag its tag to move it.';

/** A figure's or table's tag in the text (with the host's objectTitle). */
function objectTag(div: HTMLElement, kind: 'figure' | 'table', id: string, host: SiRichHost): void {
  div.classList.add('si-object-line');
  div.contentEditable = 'false';
  const tag = document.createElement('span');
  tag.className = 'si-mention si-object-tag';
  tag.textContent = host.objectTitle!(kind, id);
  div.title = `Where the ${kind} goes in the text. Drag it to move it; double-click or ${isMac ? '⌘' : 'Ctrl'}+click it to go to the ${kind}.`;
  div.replaceChildren(tag);
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

const TAGS: Record<string, keyof Run | 'sup' | 'sub'> = { B: 'bold', STRONG: 'bold', I: 'italic', EM: 'italic', U: 'underline', SUP: 'sup', SUB: 'sub' };

/** Paragraphs as the editor's HTML. */
function render(box: HTMLElement, ps: Paragraph[], host: SiRichHost, multiline: boolean): void {
  const kids: HTMLElement[] = [];
  for (const p of multiline ? ps : ps.slice(0, 1)) {
    const div = document.createElement('div');
    if (p.heading) div.className = `si-h${p.heading}`;
    // figures, tables and alignment (made in SI Assistant) are kept in the paragraph's own attributes
    for (const k of ['figure', 'table', 'image', 'align'] as const) if (p[k]) div.dataset[k] = p[k];
    if (p.figure || p.table || p.image) div.classList.add('si-object');
    if (p.figure || p.table) div.title = `${isMac ? '⌘' : 'Ctrl'}+click to go to the ${p.figure ? 'figure' : 'table'}`;
    // (a line that still holds a caption, an older project's, shows it to be typed in, as before)
    if ((p.figure || p.table) && host.objectTitle && multiline && !p.runs.length) {
      objectTag(div, p.figure ? 'figure' : 'table', (p.figure ?? p.table)!, host);
      kids.push(div);
      continue;
    }
    for (const r of p.runs) {
      let n: Node;
      if (r.ref) {
        const s = document.createElement('span');
        s.className = r.ref.startsWith(MENTION) ? 'si-mention' : r.ref.startsWith(STRUCT) ? 'si-inline-struct' : 'si-cite';
        s.contentEditable = 'false';
        s.dataset.ref = r.ref;
        const pic = r.ref.startsWith(STRUCT) ? host.picture?.(r.ref) : null;
        if (pic) s.innerHTML = pic; else s.textContent = host.label(r.ref);
        n = s;
      } else n = document.createTextNode(r.text);
      const wrap = (tag: string): void => { const e = document.createElement(tag); e.append(n); n = e; };
      if (r.valign === 'super') wrap('sup');
      if (r.valign === 'sub') wrap('sub');
      if (r.underline) wrap('u');
      if (r.italic) wrap('i');
      if (r.bold) wrap('b');
      div.append(n);
    }
    if (!div.childNodes.length) div.append(document.createElement('br'));
    kids.push(div);
  }
  // (an empty line to type in before a tag on the first line or after another tag, and after one on
  // the last line: a caret can't stop beside a line that can't be typed in. Left out when read
  // back while nothing is typed in it.)
  const out: HTMLElement[] = [];
  const isTag = (d: HTMLElement | undefined): boolean => !!d?.classList.contains('si-object-line');
  const gap = (): HTMLElement => { const d = document.createElement('div'); d.className = 'si-gap'; d.append(document.createElement('br')); return d; };
  kids.forEach((d, i) => {
    if (isTag(d) && (i === 0 || isTag(kids[i - 1]))) out.push(gap());
    out.push(d);
    if (isTag(d) && i === kids.length - 1) out.push(gap());
  });
  box.replaceChildren(...out);
}

/**
 * A text node's text as stored. The browser writes a non-breaking space for a space at the
 * start or end of a line and next to another space, so those are spaces again; one between two
 * words ("400\u00a0MHz", typed or pasted) is the writer's own and is kept.
 */
function spaces(t: string, first: boolean, last: boolean): string {
  let s = t.replace(/\n/g, ' ');
  if (!s.includes('\u00a0')) return s;
  s = s.replace(/\u00a0/g, (c: string, at: number, all: string) => (/[ \u00a0]/.test(all[at + 1] ?? '') || /[ \u00a0]/.test(all[at - 1] ?? '') ? ' ' : c));
  if (first) s = s.replace(/^\u00a0/, ' ');
  if (last) s = s.replace(/\u00a0$/, ' ');
  return s;
}

/**
 * A caption's line just split with Enter: the browser copies the line's attributes to both halves,
 * so the half without the caption (or the second, when both have words) is made a plain paragraph
 * again, not a second copy of the figure, table or picture. Only those two halves: a figure or
 * table the text names twice on purpose keeps both.
 */
function splitObjectLine(box: HTMLElement): void {
  const sel = getSelection();
  let at: Node | null = sel && sel.rangeCount ? sel.getRangeAt(0).startContainer : null;
  while (at && at.parentNode !== box) at = at.parentNode;
  const second = at instanceof HTMLElement && at.tagName === 'DIV' ? at : null;
  const first = second?.previousElementSibling;
  if (!second || !(first instanceof HTMLElement) || first.tagName !== 'DIV') return;
  const worded = (d: HTMLElement): boolean => !!(d.textContent ?? '').replace(/\uFFFC/g, '').trim() || !!d.querySelector('[data-ref]');
  // (Enter on an empty line beside a tag: the new line is a line typed, kept when saved; Enter in
  // one typed in already: both halves are)
  if (first.classList.contains('si-gap') && second.classList.contains('si-gap')) {
    second.classList.remove('si-gap');
    if (worded(first) || worded(second)) first.classList.remove('si-gap');
  }
  for (const k of ['figure', 'table', 'image'] as const) {
    if (!first.dataset[k] || first.dataset[k] !== second.dataset[k]) continue;
    const plain = worded(first) || !worded(second) ? second : first;
    delete plain.dataset[k];
    if (!plain.dataset.figure && !plain.dataset.table && !plain.dataset.image) { plain.classList.remove('si-object'); plain.removeAttribute('title'); }
  }
}

/** The editor's HTML as paragraphs (`multiline` false: a line break is a space). */
function read(box: HTMLElement, multiline = true): Paragraph[] {
  const out: Paragraph[] = [];
  // line breaks inside a paragraph (Shift+Enter, or pasted) waiting for the text after them: each starts a new paragraph
  let breaks = 0;
  const begin = (): Paragraph => {
    if (breaks && cur) {
      if (!multiline) { cur.runs.push({ text: ' ' }); breaks = 0; return cur; }
      out.push(cur);
      for (let i = 1; i < breaks; i++) out.push({ runs: [] });
      cur = { runs: [] };
    }
    breaks = 0;
    return (cur ??= para(null));
  };
  const para = (el: HTMLElement | null): Paragraph => {
    const p: Paragraph = { runs: [] };
    if (el) {
      const h = /si-h(\d)/.exec(el.className);
      if (h) p.heading = Number(h[1]);
      for (const k of ['figure', 'table', 'image', 'align'] as const) if (el.dataset[k]) p[k] = el.dataset[k];
    }
    return p;
  };
  let cur: Paragraph | null = null;
  const walk = (node: Node, f: { bold?: boolean; italic?: boolean; underline?: boolean; valign?: VAlign }): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      // (U+FFFC stands for a picture or an equation in the Live Preview's text: never kept in a field, however it got there)
      const t = spaces((node.textContent ?? '').replace(/\uFFFC/g, ''), !cur?.runs.length || breaks > 0, !following(node));
      if (t) begin().runs.push({ text: t, ...f });
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    if (node.dataset.ref) { begin().runs.push({ text: '', ...f, ref: node.dataset.ref }); return; }
    // (a break with nothing after it in its paragraph is the browser's own, to keep the line open)
    if (node.tagName === 'BR') { if (following(node)) breaks++; return; }
    const k = TAGS[node.tagName];
    const g = { ...f };
    if (k === 'sup') g.valign = 'super';
    else if (k === 'sub') g.valign = 'sub';
    else if (k) (g as Record<string, unknown>)[k] = true;
    // a browser's own formatting (bold set with a style rather than a tag)
    const st = node.style;
    if (st.fontWeight === 'bold' || Number(st.fontWeight) >= 600) g.bold = true;
    if (st.fontStyle === 'italic') g.italic = true;
    if (/underline/.test(st.textDecoration)) g.underline = true;
    for (const c of node.childNodes) walk(c, g);
  };
  /** Whether anything shows after `node` in its paragraph (text or a link). */
  const following = (node: Node): boolean => {
    for (let n: Node | null = node; n && n !== box; n = n.parentNode) {
      if (n instanceof HTMLElement && (n.tagName === 'DIV' || n.tagName === 'P') && n.parentNode === box) return false;
      for (let s = n.nextSibling; s; s = s.nextSibling) {
        if (s instanceof HTMLElement && (s.tagName === 'DIV' || s.tagName === 'P') && s.parentNode === box) return false;
        if (s.nodeType === Node.TEXT_NODE ? !!s.textContent : s instanceof HTMLElement && (!!s.dataset.ref || !!s.textContent || !!s.querySelector('[data-ref]'))) return true;
      }
    }
    return false;
  };
  for (const n of box.childNodes) {
    if (n instanceof HTMLElement && (n.tagName === 'DIV' || n.tagName === 'P')) {
      // (an empty line beside a tag, there to type in: nothing of the text's own)
      if (n.classList.contains('si-gap') && !n.textContent && !n.querySelector('[data-ref]')) continue;
      if (cur) out.push(cur);
      breaks = 0;
      cur = para(n);
      // (a figure's or table's tag: its line holds no caption, the object keeps it)
      if (!n.classList.contains('si-object-line')) for (const c of n.childNodes) walk(c, {});
      out.push(cur);
      cur = null;
      breaks = 0;
    } else walk(n, {});
  }
  if (cur) out.push(cur);
  // (simple runs: the same formatting merged when written)
  for (const p of out) for (const r of p.runs) { if (!r.bold) delete r.bold; if (!r.italic) delete r.italic; if (!r.underline) delete r.underline; if (!r.valign || r.valign === 'normal') delete r.valign; }
  return out.length ? out : [{ runs: [] }];
}

/** Whether the text selected in a box takes in a figure's or table's tag: nothing is pasted or put over it. */
export function selectionHasTag(box: HTMLElement): boolean {
  const sel = getSelection();
  if (!sel?.rangeCount || sel.isCollapsed || !box.contains(sel.anchorNode) && !box.contains(sel.focusNode)) return false;
  const r = sel.getRangeAt(0);
  return [...box.querySelectorAll(':scope > .si-object-line')].some((t) => r.intersectsNode(t));
}

/**
 * A command's text (a symbol, Keep Text Only) typed over the selection of an SI box, as a paste of
 * it goes: a one-line box takes the lines as one, and a figure's or table's tag is never replaced.
 */
export function typeInto(box: HTMLElement, text: string, flash: (m: string) => void): void {
  if (selectionHasTag(box)) { flash(KEEP_TAGS); return; }
  const t = text.replace(/\uFFFC/g, '');
  // (a table's cell takes a paste as one line too: si-table.ts)
  const oneLine = box.classList.contains('si-rich') && (!box.classList.contains('si-multi') || !!box.closest('.si-table-card .si-tgrid'));
  document.execCommand('insertText', false, oneLine ? t.replace(/\s*\n\s*/g, ' ') : t);
}

/** A rich text box over SI text. `multiline` false keeps it to one paragraph (an NMR report). */
export class SiRichBox {
  readonly el: HTMLDivElement;
  private last: string | null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private menu: HTMLDivElement | null = null;
  /** A one-line box's stored paragraphs after its first (a value another program wrote on several lines): not shown, kept as they are when the first is saved. */
  private rest: Paragraph[] = [];
  /** Its text couldn't be read (load()): locked until set() gives it. */
  private unread = false;

  constructor(text: string, private host: SiRichHost, private multiline = true, placeholder = '') {
    const el = (this.el = document.createElement('div'));
    el.className = 'si-rich' + (multiline ? ' si-multi' : '');
    el.contentEditable = 'true';
    el.spellcheck = true;
    if (placeholder) el.dataset.placeholder = placeholder;
    el.setAttribute('role', 'textbox');
    if (multiline) el.setAttribute('aria-multiline', 'true');
    this.show(text);
    // (as the box reads it back, so a file is only saved again when something is typed: leaving
    // a box untouched never rewrites a file another program wrote its own way)
    this.last = this.text;
    this.empty();
    // (once the box is on the page)
    setTimeout(() => checkSpelling(el), 0);
    el.addEventListener('input', (e) => {
      // (a word just finished: its chemistry formatted, H2SO4 → H₂SO₄)
      const ie = e as InputEvent;
      if ((ie.inputType === 'insertText' && ie.data && WORD_ENDS.includes(ie.data))) formatTyped(el);
      if (ie.inputType === 'insertParagraph') splitObjectLine(el);
      this.empty(); this.later(); this.offerMentions(); this.spellLater();
    });
    el.addEventListener('blur', () => { this.commit(); checkSpelling(el); setTimeout(() => this.closeMenu(), 150); });
    el.addEventListener('contextmenu', (e) => { spellingMenu(el, e); });
    el.addEventListener('keydown', (e) => this.key(e));
    if (multiline && host.objectTitle) { this.dragTags(); this.keepTags(); }
    el.addEventListener('paste', (e) => {
      // pasted text keeps its bold, italics, sub- and superscripts (from Word or MestReNova), nothing else
      e.preventDefault();
      // (a bare U+FFFC, copied from a document with a picture or equation in it, is left out)
      const raw = e.clipboardData?.getData('text/plain') ?? '';
      const plain = raw.replace(/\uFFFC/g, '');
      const html = e.clipboardData?.getData('text/html') ?? '';
      // a drawing or picture: a figure where the caret is (when the box's text can hold one)
      const refused = copyWasRefused();
      if (multiline && this.host.pasteObject && (refused || (!raw.trim() && !html.trim()) || startsAsCdxml(plain) || this.host.holdsObject?.(e) === true)) {
        const sel = getSelection();
        const at = sel && sel.rangeCount && el.contains(sel.getRangeAt(0).startContainer) ? sel.getRangeAt(0).cloneRange() : null;
        this.host.pasteObject(e, (p) => this.place(at, p));
        return;
      }
      // (over a figure's or table's tag: refused, as typing is; the browser sends no beforeinput for what is put in below)
      if (selectionHasTag(el)) { this.host.refused?.(KEEP_TAGS); return; }
      // (after a drawing copied here that the browser would not put on the clipboard, never paste older clipboard text)
      if (refused) {
        this.host.refused?.('There is no text to paste: the drawing copied last has none.');
        return;
      }
      const left = { out: false };
      const clean = html ? cleanPastedHtml(html, multiline, refKeeper(this.host), left) : '';
      // (with an inline structure left out, the text without it: the copied text/plain still has the structure's label or "?")
      if (clean && (hasFormatting(clean) || left.out)) { document.execCommand('insertHTML', false, clean); return; }
      if (left.out) return;
      // (in the Windows app, a drawing copied here as an object for Word has its SMILES only as "SMILES": that, where the caret was, while the box still has the focus)
      if (!raw && !html && pasteLacksText(e.clipboardData)) {
        const sel = getSelection();
        const at = sel && sel.rangeCount && el.contains(sel.getRangeAt(0).startContainer) ? sel.getRangeAt(0).cloneRange() : null;
        void nativeText().catch(() => '').then((s) => {
          if (!s || !el.contains(document.activeElement)) return;
          if (at?.startContainer.isConnected) { const now = getSelection(); now?.removeAllRanges(); now?.addRange(at); }
          document.execCommand('insertText', false, multiline ? s : s.replace(/\s*\n\s*/g, ' '));
        });
        return;
      }
      document.execCommand('insertText', false, multiline ? plain : plain.replace(/\s*\n\s*/g, ' '));
    });
  }

  /**
   * A figure's or table's tag dragged to another place in the text: it goes between the lines it
   * is let go over (a line shows where), saved as typing is. Esc while dragging leaves it.
   * (Pointer events, not the browser's drag and drop, which moves text inside an editable box.)
   */
  private dragTags(): void {
    const el = this.el;
    el.addEventListener('pointerdown', (e) => {
      const line = (e.target as Element | null)?.closest?.('.si-object-tag')?.parentElement;
      if (e.button !== 0 || !line || line.parentElement !== el || el.contentEditable !== 'true' || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      // (whatever box was being typed in is left, and saved, as a click would)
      (document.activeElement as HTMLElement | null)?.blur?.();
      const x0 = e.clientX, y0 = e.clientY;
      let moving = false;
      let before: Element | null | undefined;
      const mark = (to: Element | null | undefined): void => {
        for (const m of el.querySelectorAll('.si-drop-before, .si-drop-after')) m.classList.remove('si-drop-before', 'si-drop-after');
        if (to === undefined) return;
        if (to) to.classList.add('si-drop-before');
        else el.lastElementChild?.classList.add('si-drop-after');
      };
      const move = (m: PointerEvent): void => {
        if (!moving && Math.hypot(m.clientX - x0, m.clientY - y0) < 4) return;
        if (!moving) { moving = true; line.classList.add('si-dragging'); }
        // (the first line whose middle is below the pointer: the tag goes before it; none, at the end)
        before = [...el.children].find((c) => { const r = c.getBoundingClientRect(); return r.top + r.height / 2 > m.clientY; }) ?? null;
        mark(before);
      };
      const stop = (keep: boolean): void => {
        removeEventListener('pointermove', move);
        removeEventListener('pointerup', up);
        removeEventListener('pointercancel', cancel);
        removeEventListener('keydown', esc, true);
        mark(undefined);
        line.classList.remove('si-dragging');
        // (the box drawn again meanwhile: nothing to move)
        if (!keep || !moving || before === undefined || !line.isConnected || line.parentElement !== el || (before && before.parentElement !== el)) return;
        if (before === line || before === line.nextElementSibling) return;
        el.insertBefore(line, before);
        this.commit();
        // (drawn again, with the empty lines to type in beside the tags where they are now)
        this.show(this.text);
      };
      const up = (): void => stop(true);
      const cancel = (): void => stop(false);
      const esc = (k: KeyboardEvent): void => { if (k.key === 'Escape') { k.preventDefault(); k.stopPropagation(); stop(false); } };
      addEventListener('pointermove', move);
      addEventListener('pointerup', up);
      addEventListener('pointercancel', cancel);
      addEventListener('keydown', esc, true);
    });
  }

  /**
   * A figure's or table's tag is never deleted, cut or typed over from the keyboard (its figure or
   * table would be left out of the text, out of reach): Delete Table and Delete Figure take it out.
   */
  private keepTags(): void {
    const el = this.el;
    const tags = (): HTMLElement[] => [...el.querySelectorAll<HTMLElement>(':scope > .si-object-line')];
    const touches = (r: AbstractRange): boolean => {
      if (r.collapsed) return false;
      const x = document.createRange();
      try { x.setStart(r.startContainer, r.startOffset); x.setEnd(r.endContainer, r.endOffset); } catch { return false; }
      return tags().some((t) => x.intersectsNode(t));
    };
    const refuse = (e: Event): void => { e.preventDefault(); this.host.refused?.(KEEP_TAGS); };
    el.addEventListener('beforeinput', (e) => {
      // (Bold, Italic, Underline and the like over a tag change its line's looks, never the tag)
      if (['formatBold', 'formatItalic', 'formatUnderline'].includes((e as InputEvent).inputType)) return;
      const sel = getSelection();
      const live = sel && sel.rangeCount && el.contains(sel.getRangeAt(0).startContainer) ? sel.getRangeAt(0) : null;
      const ranges: AbstractRange[] = [...(e.getTargetRanges?.() ?? []), ...(live ? [live] : [])];
      if (ranges.some(touches)) refuse(e);
    });
    // (Backspace at the start of the line after a tag, Delete at the end of the line before one)
    el.addEventListener('keydown', (e) => {
      if ((e.key !== 'Backspace' && e.key !== 'Delete') || e.defaultPrevented) return;
      const sel = getSelection();
      if (!sel || !sel.rangeCount || !sel.isCollapsed) return;
      const at = sel.getRangeAt(0);
      let line: Node | null = at.startContainer;
      while (line && line.parentNode !== el) line = line.parentNode;
      if (!(line instanceof HTMLElement)) return;
      const r = document.createRange();
      r.selectNodeContents(line);
      if (e.key === 'Backspace') r.setEnd(at.startContainer, at.startOffset); else r.setStart(at.startContainer, at.startOffset);
      const empty = !r.toString() && !r.cloneContents().querySelector?.('[data-ref]');
      // (an empty line goes, as an empty line does, leaving the tag)
      if (!line.textContent && !line.querySelector('[data-ref]')) return;
      const next = e.key === 'Backspace' ? line.previousElementSibling : line.nextElementSibling;
      if (empty && next?.classList.contains('si-object-line')) refuse(e);
    });
  }

  /** Figures' and tables' tags say what they are now (a caption or label changed). */
  refreshObjects(): void {
    if (!this.host.objectTitle) return;
    for (const line of this.el.querySelectorAll<HTMLElement>(':scope > .si-object-line')) {
      const kind = line.dataset.table ? 'table' : 'figure';
      const tag = line.querySelector('.si-object-tag');
      if (tag) tag.textContent = this.host.objectTitle(kind, (line.dataset.table ?? line.dataset.figure)!);
    }
  }

  /** Whether the box may be typed in once its text is there: not on the page of a project open read-only (si-mode.ts renderPage). */
  private editable(): 'true' | 'false' {
    return this.el.closest('.si-read-only') ? 'false' : 'true';
  }

  /** The text as stored. */
  get text(): string {
    if (!this.rest.length) return writeMarkup(read(this.el, this.multiline));
    // (an emptied first line still holds its place, so the lines after it stay lines)
    const first = read(this.el, this.multiline);
    return writeMarkup([...(first.length ? first : [{ runs: [] }]), ...this.rest]);
  }

  private show(text: string): void {
    const ps = parseMarkup(text);
    this.rest = this.multiline ? [] : ps.slice(1);
    render(this.el, ps, this.host, this.multiline);
  }

  /** Show text still being read: the box can't be typed into until it is there (typing would be replaced by it). */
  load(text: Promise<string>): void {
    this.el.contentEditable = 'false';
    this.el.setAttribute('aria-busy', 'true');
    const done = (): void => { this.el.contentEditable = this.editable(); this.el.removeAttribute('aria-busy'); };
    // (text that couldn't be read stays locked: typing into the empty box would save over it)
    void text.then((t) => { done(); this.set(t); }, () => { this.el.removeAttribute('aria-busy'); this.unread = true; this.el.title = 'This text could not be read. Reopen the project to try again.'; });
  }

  /** Show other text (the page was changed elsewhere). */
  set(text: string): void {
    // (text read after all: the box can be typed into again)
    if (this.unread) { this.unread = false; this.el.contentEditable = this.editable(); this.el.removeAttribute('title'); }
    if (text === this.last) return;
    this.show(text);
    this.last = this.text;
    this.empty();
    setTimeout(() => checkSpelling(this.el), 0);
  }

  private spellTimer: ReturnType<typeof setTimeout> | null = null;
  private spellLater(): void {
    if (this.spellTimer) clearTimeout(this.spellTimer);
    this.spellTimer = setTimeout(() => checkSpelling(this.el), 350);
  }

  /** Mentions show their compounds' IDs as they are now. */
  relabel(): void {
    for (const s of this.el.querySelectorAll<HTMLElement>('[data-ref]')) if (!s.dataset.ref!.startsWith(STRUCT)) s.textContent = this.host.label(s.dataset.ref!);
  }

  /**
   * Put a link (a structure, a mention) where the caret is in the box, else at its end, and save.
   * `save` false: the caller saves it, in a step of its own (with the text given back, taken as
   * saved), so leaving the box doesn't save it a second time.
   */
  insertRef(ref: string, save = true): string {
    const tmp = document.createElement('div');
    render(tmp, [{ runs: [{ text: '', ref }] }], this.host, false);
    const node = tmp.firstElementChild?.firstChild;
    if (!node) return this.text;
    const sel = getSelection();
    const r = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
    if (r && this.el.contains(r.startContainer)) {
      if (selectionHasTag(this.el)) {
        // (never over a figure's or table's tag, nor inside one: after the lines selected)
        r.collapse(false);
        const tag = (r.endContainer instanceof Element ? r.endContainer : r.endContainer.parentElement)?.closest('.si-object-line');
        if (tag) {
          const line = document.createElement('div');
          tag.after(line);
          r.setStart(line, 0);
          r.collapse(true);
        }
      } else r.deleteContents();
      r.insertNode(node);
      r.setStartAfter(node);
      r.collapse(true);
    } else {
      const last = this.el.lastElementChild instanceof HTMLDivElement ? this.el.lastElementChild : this.el;
      if (last.lastChild instanceof HTMLBRElement) last.lastChild.remove();
      last.append(node);
    }
    this.empty();
    if (!save) { this.last = this.text; if (this.timer) { clearTimeout(this.timer); this.timer = null; } return this.last; }
    this.commit();
    return this.text;
  }

  /** Put a paragraph (a figure's) at `at`'s line: in place of an empty line, else after it (at the end with no caret); gives the text with it, taken as saved. */
  private place(at: Range | null, p: Paragraph): string {
    const tmp = document.createElement('div');
    render(tmp, [p], this.host, true);
    // (a figure's tag, without the empty lines put beside it)
    const div = tmp.querySelector(':scope > .si-object-line') ?? tmp.firstElementChild;
    if (!div) return this.text;
    let line: Node | null = at && this.el.contains(at.startContainer) ? at.startContainer : null;
    while (line && line.parentNode !== this.el) line = line.parentNode;
    const blank = line instanceof HTMLElement && (line.tagName === 'DIV' || line.tagName === 'P') && !line.textContent?.trim() && !line.querySelector('[data-ref]') && !line.classList.contains('si-object');
    if (blank) (line as HTMLElement).replaceWith(div);
    else if (line) (line as ChildNode).after(div);
    else this.el.append(div);
    // (drawn again, with empty lines to type in beside the tag where it needs them)
    if (div.classList.contains('si-object-line')) this.show(this.text);
    this.empty();
    // (the host saves it: leaving the box doesn't save it again)
    this.last = this.text;
    return this.last;
  }

  private empty(): void { this.el.classList.toggle('si-empty', !this.el.textContent?.trim() && !this.el.querySelector('[data-ref]')); }

  private later(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.commit(), 700);
  }

  /** What was typed could not be saved: it is saved again when the box is next left (or the page goes). */
  unsaved(): void { this.last = null; }

  /** The box is gone for good: nothing of it waits to run. What was typed is saved first (commit()), never here. */
  dispose(): void {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (this.spellTimer) { clearTimeout(this.spellTimer); this.spellTimer = null; }
  }

  /** Save what was typed, if it changed. */
  commit(): void {
    // (text that couldn't be read isn't saved over)
    if (this.unread) return;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    const t = this.text;
    if (t === this.last) return;
    this.last = t;
    this.host.changed(t);
  }

  private key(e: KeyboardEvent): void {
    if (this.menu && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === 'Escape')) {
      e.preventDefault();
      const items = [...this.menu.querySelectorAll<HTMLButtonElement>('button')];
      const at = items.findIndex((b) => b.classList.contains('hot'));
      if (e.key === 'Escape') { this.closeMenu(); return; }
      if (e.key === 'Enter') { items[Math.max(0, at)]?.click(); return; }
      const next = (at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items.forEach((b, i) => b.classList.toggle('hot', i === next));
      return;
    }
    // (the caret moves off the “@”: the menu is for what is typed there)
    if (this.menu && ['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) this.closeMenu();
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === 'Enter' && !this.multiline) { e.preventDefault(); this.commit(); return; }
    if (!mod) return;
    const k = e.key.toLowerCase();
    const cmd = k === 'b' ? 'bold' : k === 'i' ? 'italic' : k === 'u' ? 'underline' : (k === '=' || k === '+') ? (e.shiftKey ? 'superscript' : 'subscript') : '';
    if (!cmd) return;
    e.preventDefault();
    e.stopPropagation();
    document.execCommand(cmd);
    this.later();
  }

  /** After "@": the compounds to mention, filtered by what follows it. */
  private offerMentions(): void {
    const list = this.host.mentionable?.();
    if (!list) return;
    const sel = getSelection();
    const node = sel?.anchorNode;
    if (!sel || !node || node.nodeType !== Node.TEXT_NODE) { this.closeMenu(); return; }
    const end = sel.anchorOffset;
    const before = (node.textContent ?? '').slice(0, end);
    const m = /@([^\s@]*)$/.exec(before);
    if (!m) { this.closeMenu(); return; }
    // (the "@…" as it is now: what is chosen takes its place, wherever in it the caret has gone since)
    const start = end - m[0].length;
    const q = m[1].toLowerCase();
    const hits = list.filter((c) => !q || c.label.toLowerCase().startsWith(q) || c.text.toLowerCase().includes(q)).slice(0, 8);
    if (!hits.length) { this.closeMenu(); return; }
    this.closeMenu();
    const menu = (this.menu = document.createElement('div'));
    menu.className = 'si-mention-menu';
    hits.forEach((c, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = i === 0 ? 'hot' : '';
      b.innerHTML = `<b></b> <span></span>`;
      b.querySelector('b')!.textContent = c.label;
      b.querySelector('span')!.textContent = c.text;
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => {
        if (!this.el.contains(node) || (node.textContent ?? '').slice(start, end) !== m[0]) { this.closeMenu(); return; }
        const range = document.createRange();
        range.setStart(node, start);
        range.setEnd(node, end);
        range.deleteContents();
        const chip = document.createElement('span');
        chip.className = 'si-mention';
        chip.contentEditable = 'false';
        chip.dataset.ref = MENTION + c.id;
        chip.textContent = c.label;
        range.insertNode(chip);
        const after = document.createTextNode(' ');
        chip.after(after);
        sel.collapse(after, 1);
        this.closeMenu();
        this.commit();
      });
      menu.append(b);
    });
    const r = sel.getRangeAt(0).getBoundingClientRect();
    menu.style.left = `${r.left}px`;
    menu.style.top = `${r.bottom + 4}px`;
    popupHost(this.el).append(menu);
    // (the caret gone from the "@…", by a click or the arrows: nothing to choose for)
    const moved = (): void => { if (sel.anchorNode !== node || sel.anchorOffset <= start || sel.anchorOffset > end) this.closeMenu(); };
    document.addEventListener('selectionchange', moved);
    this.menuGone = () => document.removeEventListener('selectionchange', moved);
  }

  private menuGone: (() => void) | null = null;

  private closeMenu(): void {
    this.menuGone?.();
    this.menuGone = null;
    this.menu?.remove();
    this.menu = null;
  }
}
