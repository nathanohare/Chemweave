// View > Outline View: in place of the slide pictures beside the slide, every slide's title and
// body text as one outline to type in. Enter in a title goes on to its body; Tab and Shift+Tab
// move a body line in and out a level, and Shift+Tab on a line already all the way out makes it
// the title of a new slide (the lines after it go with it). Ctrl+Enter adds a slide after.
// Click a slide's number to edit that slide. Bold, italic, underline and sub- and superscripts
// show as on the slide, and Ctrl+B, Ctrl+I and Ctrl+U set them, as in PowerPoint's outline.

import { firstSlideNumber, type Deck } from '../deck/deck';
import type { Doc } from '../model';
import { applyOutline, holdOutline, outlineLooks, outlineRuns, outlineText, parseOutline, slideOutline, type OutlineLine, type OutlineLook, type TitleKept } from '../deck/outline';
import { RichInput } from './rich-input';
import type { RunLook, ToggleLook } from '../sheet/rich-text';

/** A character's look in the outline's box, and back. */
const boxLook = (l: OutlineLook | undefined): RunLook => ({
  ...(l?.bold ? { bold: true } : {}), ...(l?.italic ? { italic: true } : {}), ...(l?.underline ? { underline: true } : {}),
  ...(l?.strike ? { strike: true } : {}), ...(l?.sub ? { pos: 'sub' as const } : l?.sup ? { pos: 'sup' as const } : {}),
});
const lookOf = (l: RunLook | undefined): OutlineLook => ({
  ...(l?.bold ? { bold: true } : {}), ...(l?.italic ? { italic: true } : {}), ...(l?.underline ? { underline: true } : {}),
  ...(l?.strike ? { strike: true } : {}), ...(l?.pos === 'sub' ? { sub: true } : l?.pos === 'sup' ? { sup: true } : {}),
});

/** A box of the outline: a slide's title or its body lines, with each character's look. */
class OutlineBox extends RichInput {
  disabled = false;
  constructor(cls: string, label: string, placeholder: string, off: boolean, title: boolean) {
    super();
    this.className = cls;
    this.setAttribute('aria-label', label);
    this.el.dataset.placeholder = placeholder;
    this.disabled = off;
    if (off) { this.el.contentEditable = 'false'; this.el.setAttribute('aria-disabled', 'true'); }
    if (title) this.el.setAttribute('aria-multiline', 'false');
    // (Ctrl+Z and Ctrl+Y in the box are the box's own Undo, as every rich text box has)
    this.el.addEventListener('input', () => { this.marks(); this.note(); });
    // (text put in by an input method may only be final once its composition ends)
    this.el.addEventListener('compositionend', () => this.note());
  }

  /** Show text with its looks. */
  show(text: string, looks: (OutlineLook | undefined)[]): void {
    this.setText(text, Array.from({ length: text.length }, (_, i) => boxLook(looks[i])));
    this.marks();
    this.settle();
  }

  /** The text as it was at the last settle(), and how much of its start and end every edit since has left alone. */
  private before = '';
  private settled = '';
  private kept: TitleKept = { head: Infinity, tail: Infinity };

  /** Where the text changed, from the caret after the change: what follows the caret is as it was, so a space typed next to another goes where it was typed. */
  private note(): void {
    const now = this.value, was = this.before;
    const max = Math.min(was.length, now.length);
    const end = this.selectionEnd;
    const after = end >= 0 && end <= now.length ? now.length - end : now.length;
    let tail = 0;
    while (tail < max && tail < after && was[was.length - 1 - tail] === now[now.length - 1 - tail]) tail++;
    let head = 0;
    while (head < max - tail && was[head] === now[head]) head++;
    // (an edit undone by hand leaves nothing to tell: edits after it are counted afresh)
    this.kept = now === this.settled ? { head: Infinity, tail: Infinity } : { head: Math.min(this.kept.head, head), tail: Math.min(this.kept.tail, tail) };
    this.before = now;
  }

  /** How much of the text at its start and end the edits since the last settle() left alone. */
  edits(): TitleKept { return { ...this.kept }; }

  /** The text now is the slide's: edits are counted from here. */
  settle(): void { this.before = this.settled = this.value; this.kept = { head: Infinity, tail: Infinity }; this.was = this.print(); }

  /** Its text and looks at the last settle(). */
  private was = '';
  private print(): string { return JSON.stringify([this.value, this.lookList()]); }

  /** Has anything here been changed since the last settle()? */
  get edited(): boolean { return this.print() !== this.was; }

  /** Show the slide's text in place of what it had, the caret staying about where it is. */
  follow(text: string, looks: (OutlineLook | undefined)[]): void {
    if (JSON.stringify([text, Array.from({ length: text.length }, (_, i) => lookOf(boxLook(looks[i])))]) === this.was) return;
    const focused = document.activeElement === this.el, start = this.selectionStart, end = this.selectionEnd;
    this.show(text, looks);
    if (focused) this.setSelectionRange(Math.min(start, text.length), Math.min(end, text.length));
  }

  /** The looks the slide has now that its text is the box's (none for a character: it keeps its own, as a line break or a level's tab does). */
  takeLooks(looks: (OutlineLook | undefined)[]): void {
    const same = (a: RunLook, b: RunLook) => JSON.stringify(lookOf(a)) === JSON.stringify(lookOf(b));
    const next = this.charLooks.map((c, i) => { const l = looks[i] && boxLook(looks[i]); return l && !same(c, l) ? l : c; });
    if (next.every((l, i) => l === this.charLooks[i])) return;
    this.correctLooks(next);
    this.settle();
  }

  /** Each character's look. */
  lookList(): OutlineLook[] { return this.charLooks.map(lookOf); }

  /** Bold, Italic, Underline from the keys, as one step of the box's Undo. */
  toggleLook(key: ToggleLook): void { this.toggle(key); this.marks(); }

  private marks(): void { this.el.classList.toggle('empty', !this.value); }
}

export interface OutlineHooks {
  deck(): Deck | null;
  go(i: number): void;
  /** Done typing in the outline: back to the slide. */
  focusSlide(): void;
}

export class OutlineView {
  readonly el: HTMLDivElement;
  shown = false;
  private typing = 0;

  constructor(parent: HTMLElement, private hooks: OutlineHooks) {
    this.el = document.createElement('div');
    this.el.id = 'slide-outline';
    this.el.hidden = true;
    this.el.setAttribute('role', 'region');
    this.el.setAttribute('aria-label', 'Outline');
    parent.append(this.el);
  }

  show(on: boolean): void {
    if (!on) this.flush();
    this.shown = on;
    this.el.hidden = !on;
    if (on) this.rebuild(); else this.el.replaceChildren();
  }

  /** Keep what is being typed. */
  flush(): void {
    const el = document.activeElement;
    if (el instanceof HTMLElement && this.el.contains(el)) el.dispatchEvent(new Event('change'));
  }

  /** The slides the outline was last built from (to tell a change to one slide from a change to the list). */
  private built: readonly object[] = [];
  /** The presentation the rows were made from: what is typed in them goes only into it, whichever tab shows by then. */
  private builtFrom: Deck | null = null;

  /** Counts the times the rows were all made again. */
  private made = 0;

  /** Each row's boxes, and the slide's drawing (and its version) they were last made or brought up to date from. */
  private rows: { title: OutlineBox; body: OutlineBox; doc: Doc; version: number }[] = [];
  /** What is typed in a box is going onto its slide. */
  private writing = false;

  /** The row typed in and not yet written onto its slide (written after a moment's pause, or when it is left). */
  private pending: { slide: Deck['slides'][number]; title: OutlineBox; body: OutlineBox } | null = null;

  /** Are the rows made from these very slides, in this order? */
  private current(d: Deck): boolean {
    return d.slides.length === this.built.length && d.slides.every((s, k) => s === this.built[k]);
  }

  /**
   * The outline again from the slides. Not while typing in it, unless the slides themselves are
   * not the ones its rows were made from (each row knows its slide by its place in the list, so
   * rows left over from before a slide was added would write into the wrong slides), or `force`.
   */
  rebuild(force = false): void {
    const d = this.hooks.deck();
    if (!this.shown || !d) return;
    if (!force && this.el.contains(document.activeElement) && this.current(d)) { this.mark(d.index); this.sync(); return; }
    // what was typed a moment ago and not yet written goes onto its slide (found by the slide itself: its place may have changed)
    const was = this.pending;
    this.pending = null;
    clearTimeout(this.typing);
    if (was) {
      const k = this.builtFrom?.slides.indexOf(was.slide) ?? -1;
      if (k >= 0) this.commit(k, was.title, was.body);
    }
    this.made++;
    const scroll = this.el.scrollTop;
    this.built = d.slides.slice();
    this.builtFrom = d;
    this.rows = [];
    this.el.replaceChildren(...d.slides.map((_s, i) => this.row(d, i)));
    this.mark(d.index);
    this.el.scrollTop = scroll;
  }

  /**
   * After a change on slide i alone (typing on it, a drag there): only its row is made again, so
   * a long deck's outline is not rebuilt for each change. A change to the slides themselves (one
   * added, deleted or moved) rebuilds it all.
   */
  refresh(i: number): void {
    const d = this.hooks.deck();
    if (!this.shown || !d) return;
    if (d.slides.length !== this.built.length || d.slides.some((s, k) => s !== this.built[k])) { this.rebuild(); return; }
    if (this.el.contains(document.activeElement)) { this.mark(d.index); this.sync(); return; }
    const old = this.el.children[i];
    if (!old || !d.slides[i]) { this.rebuild(); return; }
    old.replaceWith(this.row(d, i));
    this.mark(d.index);
  }

  /**
   * Every row whose slide changed shows what the slide now holds: a command can change other slides
   * than the one being edited (a citation style's numbers). The boxes stay the same boxes, so one
   * being clicked or typed in is not taken away; one with typing not yet on its slide keeps it.
   */
  sync(): void {
    const d = this.hooks.deck();
    if (!this.shown || !d || !this.current(d)) return;
    d.slides.forEach((_s, i) => {
      const r = this.rows[i], doc = d.docOf(i);
      if (!r || (r.doc === doc && r.version === doc.version)) return;
      const text = boxTexts(doc);
      // (a title or text placeholder came or went: another row, once nothing in it is being typed)
      if (r.title.disabled !== text.noTitle || r.body.disabled !== text.noBody) {
        const old = this.el.children[i];
        if (old && !old.contains(document.activeElement)) { old.replaceWith(this.row(d, i)); this.mark(d.index); }
        return;
      }
      let all = true;
      for (const k of ['title', 'body'] as const) {
        const box = r[k];
        // (the box typed in is not written over by its own text going onto the slide)
        if (box.edited || (this.writing && document.activeElement === box.el)) all = false;
        else box.follow(text[k], text[`${k}Looks`]);
      }
      if (all) { r.doc = doc; r.version = doc.version; }
    });
  }

  /** Slide i's row of the outline: its number, title and body text. */
  private row(d: Deck, i: number): HTMLDivElement {
    const s = d.slides[i];
    {
      const doc = d.docOf(i);
      const o = slideOutline(doc), text = boxTexts(doc);
      const row = document.createElement('div');
      row.className = 'ol-slide';
      row.dataset.i = String(i);
      const num = document.createElement('button');
      num.type = 'button';
      num.className = 'ol-num';
      const no = i + firstSlideNumber(d.settings);
      num.textContent = `${no}`;
      num.title = `Edit slide ${no}${s.hidden ? ' (hidden in the show)' : ''}`;
      num.addEventListener('click', () => this.hooks.go(i));
      const col = document.createElement('div');
      col.className = 'ol-col';
      const title = new OutlineBox('ol-title', `Slide ${no} title`, o.title === null ? '(this layout has no title)' : 'Title', o.title === null, true);
      title.show(text.title, text.titleLooks);
      const body = new OutlineBox('ol-body', `Slide ${no} text`, o.body === null ? '(no text placeholder)' : 'Text', o.body === null, false);
      body.show(text.body, text.bodyLooks);
      this.rows[i] = { title, body, doc, version: doc.version };
      body.spellcheck = true;
      const made = this.made;
      const commit = () => {
        // (a row taken away with the caret in it says so as it goes: its words are on their slide already, and its
        // place in the list may be another slide's by now)
        if (made !== this.made) return;
        clearTimeout(this.typing);
        if (this.pending?.title === title) this.pending = null;
        this.commit(this.builtFrom?.slides.indexOf(s) ?? -1, title, body);
      };
      // what is typed goes onto the slide after a moment's pause (and when the box is left)
      const soon = () => { clearTimeout(this.typing); this.pending = { slide: s, title, body }; this.typing = window.setTimeout(commit, 400); };
      for (const el of [title, body]) {
        el.addEventListener('input', soon);
        el.addEventListener('change', commit);
        el.addEventListener('blur', commit);
        // Ctrl+B, Ctrl+I, Ctrl+U on the selected words (or on what is typed next)
        el.addEventListener('keydown', (e) => {
          const k = e.key.toLowerCase();
          if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || !/^[biu]$/.test(k) || el.disabled) return;
          e.preventDefault();
          e.stopPropagation();
          el.toggleLook(({ b: 'bold', i: 'italic', u: 'underline' } as const)[k as 'b' | 'i' | 'u']);
          commit();
        });
      }
      title.addEventListener('focus', () => this.hooks.deck()?.index !== i && this.hooks.go(i));
      body.addEventListener('focus', () => this.hooks.deck()?.index !== i && this.hooks.go(i));
      title.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commit(); this.addAfter(i); }
        else if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) { e.preventDefault(); body.focus(); body.setSelectionRange(0, 0); }
        else if (e.key === 'Escape') { commit(); this.hooks.focusSlide(); }
      });
      body.addEventListener('keydown', (e) => this.bodyKey(e, i, title, body));
      col.append(title.el, body.el);
      row.append(num, col);
      return row;
    }
  }

  /** Show which slide is being edited. */
  mark(i: number): void {
    for (const r of this.el.querySelectorAll<HTMLElement>('.ol-slide')) r.classList.toggle('ol-current', r.dataset.i === String(i));
  }

  private commit(i: number, title: OutlineBox, body: OutlineBox): void {
    const d = this.builtFrom;
    if (!d || !d.slides[i]) return;
    // (only a box changed here is written: one merely clicked into may show what its slide held before)
    const newTitle = title.edited, newBody = body.edited;
    if (!newTitle && !newBody) return;
    const doc = d.docOf(i), o = slideOutline(doc);
    // (a title is one line: a line break pasted in is a space)
    const t = o.title === null || !newTitle ? null : title.value.replace(/\n/g, ' ');
    const lines = parseOutline(body.value, o.body ?? [], Number.isFinite(body.edits().tail) ? body.edits().tail : 0);
    const b = o.body === null || !newBody ? null : lines;
    const looks = { title: title.lookList(), body: bodyLooks(body.value, body.lookList(), lines) };
    const now = outlineLooks(doc);
    const kept = { title: title.edits(), body: body.edits() };
    // (where the body's change starts in its lines' own text, without their levels' tabs)
    // (the body cut into its lines once, not again for each line)
    const rows = body.value.split('\n');
    const leads = body.value.slice(0, Number.isFinite(kept.body.head) ? kept.body.head : 0).split('\n').map((l, k) => Math.min(l.length, levelLength(rows, lines, k)));
    const bodyHead = kept.body.head - leads.reduce((n, l) => n + l, 0);
    title.settle();
    body.settle();
    const sameTitle = t === null || (t === o.title && JSON.stringify(looks.title) === JSON.stringify(now.title ?? []));
    const sameBody = b === null || (outlineText(b) === outlineText(o.body ?? []) && JSON.stringify(looks.body) === JSON.stringify(now.body ?? []));
    if (sameTitle && sameBody) return;
    this.writing = true;
    try { d.editSlides('Edit Outline', [i], (doc) => { applyOutline(doc, t, b, looks, kept.title, bodyHead); }); } finally { this.writing = false; }
    // (a box of the row that wasn't changed here shows what the slide holds too: the row is up to date)
    const r = this.rows[i], after = d.docOf(i);
    if (r?.title !== title) return;
    const text = boxTexts(after), written = outlineLooks(after);
    // (text typed inside a citation or a field goes after it on the slide, and bold set on part of one is on all of it: shown so here too)
    if (!newTitle) title.follow(text.title, text.titleLooks); else if (!text.noTitle && text.title !== t) reshow(title, text.title, text.titleLooks); else title.takeLooks(written.title ?? []);
    if (!newBody) body.follow(text.body, text.bodyLooks); else if (!text.noBody && text.body !== outlineText(b ?? [])) reshow(body, text.body, text.bodyLooks); else body.takeLooks(lines.flatMap((_, k) => [...Array<undefined>(levelLength(rows, lines, k)).fill(undefined), ...(written.body?.[k] ?? []), undefined]));
    r.doc = after;
    r.version = after.version;
  }

  private addAfter(i: number): void {
    const d = this.hooks.deck();
    if (!d) return;
    d.insertSlide(i + 1, 'title-content', () => {}, 'New Slide');
    if (!this.current(d)) this.rebuild(true);
    this.el.querySelectorAll<HTMLElement>('.ol-title')[i + 1]?.focus();
  }

  private bodyKey(e: KeyboardEvent, i: number, title: OutlineBox, body: OutlineBox): void {
    if (e.key === 'Escape') { body.el.dispatchEvent(new Event('change')); this.hooks.focusSlide(); return; }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); body.el.dispatchEvent(new Event('change')); this.addAfter(i); return; }
    if (e.key !== 'Tab') return;
    e.preventDefault();
    const v = body.value;
    const start = v.lastIndexOf('\n', body.selectionStart - 1) + 1;
    const endAt = v.indexOf('\n', body.selectionEnd);
    const end = endAt < 0 ? v.length : endAt;
    const lines = v.slice(start, end).split('\n');
    // a level in is a tab or four spaces, as the outline is read (parseOutline)
    const inBy = (l: string) => (l.startsWith('\t') ? 1 : l.startsWith('    ') ? 4 : 0);
    if (e.shiftKey && lines.every((l) => !inBy(l)) && lines.length === 1) {
      // all the way out already: this line and those after it become a new slide
      const d = this.hooks.deck();
      if (!d) return;
      // the lines taken out of this slide and the new slide they make are one step to undo
      const was = d.historyLength;
      // (what was just typed is written first, so the words' looks are the slide's own, a
      // citation's raised number with them)
      const line = v.slice(0, start).split('\n').length - 1;
      this.commit(i, title, body);
      const text = slideOutline(d.docOf(i)).body ?? [], looks = outlineLooks(d.docOf(i), true).body ?? [];
      const runs = outlineRuns(d.docOf(i));
      const moved = { title: looks[line], body: looks.slice(line + 1) };
      body.value = outlineText(text.slice(0, line));
      this.commit(i, title, body);
      d.insertSlide(i + 1, 'title-content', (doc) => { applyOutline(doc, text[line]?.text ?? '', text.slice(line + 1), moved); holdOutline(doc, runs[line] ?? [], runs.slice(line + 1)); }, 'New Slide');
      // (a citation shows the number its slide's reference lines give it: the new slide shows those it cites, as this one did)
      const from = d.slides[i], cited = d.citedOn(i + 1), refs = (from.refs ?? []).filter((id) => cited.has(id));
      if (refs.length) d.setSlideRefs([i + 1], refs, from.refLook ?? null, undefined, 'New Slide');
      d.joinSince(was, 'New Slide');
      if (!this.current(d)) this.rebuild(true);
      this.el.querySelectorAll<HTMLElement>('.ol-title')[i + 1]?.focus();
      return;
    }
    const caret = body.selectionStart, collapsed = caret === body.selectionEnd;
    const moved = lines.map((l) => (e.shiftKey ? l.slice(inBy(l)) : `\t${l}`)).join('\n');
    // each line keeps its own words' looks (subscripts, bold), its tab added or taken off before them
    const all = body.charLooks;
    const looks = all.slice(0, start);
    let p = start;
    lines.forEach((l, k) => {
      if (k) looks.push(all[p++] ?? {});
      const out = e.shiftKey ? inBy(l) : 0;
      p += out;
      if (!e.shiftKey) looks.push({});
      const n = l.length - out;
      for (let q = 0; q < n; q++) looks.push(all[p + q] ?? {});
      p += n;
    });
    for (let q = end; q < all.length; q++) looks.push(all[q]);
    body.setValueLooks(v.slice(0, start) + moved + v.slice(end), looks);
    // the caret moves with its line's text; several lines stay picked
    if (collapsed && lines.length === 1) { const p = Math.max(start, caret + moved.length - (end - start)); body.setSelectionRange(p, p); }
    else body.setSelectionRange(start, start + moved.length);
    body.el.dispatchEvent(new Event('input'));
    this.commit(i, title, body);
  }
}

/** Show a box's text as the slide has it, the caret kept before what follows it in both. */
function reshow(box: OutlineBox, text: string, looks: (OutlineLook | undefined)[]): void {
  const was = box.value;
  let tail = 0;
  const most = Math.min(was.length - box.selectionEnd, text.length);
  while (tail < most && was[was.length - 1 - tail] === text[text.length - 1 - tail]) tail++;
  box.show(text, looks);
  box.setSelectionRange(text.length - tail, text.length - tail);
}

/** A slide's title and body text as the outline's boxes show them, with each character's look. */
function boxTexts(doc: Doc): { title: string; titleLooks: (OutlineLook | undefined)[]; body: string; bodyLooks: (OutlineLook | undefined)[]; noTitle: boolean; noBody: boolean } {
  const o = slideOutline(doc), looks = outlineLooks(doc);
  return {
    title: o.title ?? '', titleLooks: looks.title ?? [], noTitle: o.title === null, noBody: o.body === null,
    body: outlineText(o.body ?? []),
    // (each line's tabs, for its level, have no look of their own)
    bodyLooks: (o.body ?? []).flatMap((l, k) => [...Array<undefined>(l.level).fill(undefined), ...(looks.body?.[k] ?? []), undefined]),
  };
}

/** How many characters at the start of line `k` of the body's box (`rows`: its text's lines) are its level (tabs, or four spaces), not its text. */
const levelLength = (rows: string[], lines: OutlineLine[], k: number): number => (rows[k] ?? '').length - (lines[k]?.text.length ?? 0);

/** Each body line's characters' looks, its level's tabs (or four spaces) at its start left out (`lines`: as parseOutline reads it). */
function bodyLooks(text: string, looks: OutlineLook[], lines: OutlineLine[]): OutlineLook[][] {
  if (!text) return [];
  let at = 0;
  return text.split('\n').map((line, i) => {
    const lead = line.length - lines[i].text.length;
    const l = looks.slice(at + lead, at + line.length);
    at += line.length + 1;
    return l;
  });
}
