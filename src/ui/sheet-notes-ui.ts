// Notes and comments on cells in Sheet mode, as Excel shows them. Pointing at a cell with a red
// (note) or purple (comment) corner shows its card beside the cell; clicking into the card keeps
// it open. A note's card is a yellow sticky note to type in; a comment's card is the same
// conversation card as Word's and PowerPoint's comments here (reply, resolve, edit, delete).
// Notes set to show all the time (Show Note, or View > Sheet > Show All Notes) sit beside their cells.
// Every change is a step of the workbook's Undo.

import { copyWasRefused } from '../io/clipboard';
import type { Sheet } from '../sheet/workbook';
import type { CellNote } from '../sheet/notes';
import { copyNote } from '../sheet/notes';
import { keyOf, rowOf, colOf, cellName, inRange, type Range } from '../sheet/refs';
import { reviewAuthor, revisionDate } from '../document/revisions';
import { body, looksOf, runsOf, threadCard, type ThreadActions } from './comment-cards';
import { RichInput } from './rich-input';
import { noteRuns, withNoteRuns } from '../document/comments';
import type { SheetView } from './sheet-view';

export interface NotesHost {
  readonly view: SheetView;
  /** One undoable change to the sheet showing. */
  edit(label: string, fn: (s: Sheet) => void): boolean | void;
  /** One undoable change to a sheet that may not be the one showing. */
  editSheet?(s: Sheet, label: string, fn: (s: Sheet) => void, at: Range): void;
  flash(msg: string, ms?: number): void;
  /** Make sure there is a name to put on notes (asks the first time). */
  askName(): Promise<boolean>;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

export class SheetNotes {
  /** View > Sheet > Show All Notes. */
  showAll = false;
  /** The card showing, for which cell, and whether it stays open (clicked, or being typed in). */
  private card: { el: HTMLElement; sheet: Sheet; r: number; c: number; pinned: boolean } | null = null;
  /** A note or comment being written: on the cell only once it has some text. */
  private draft: { sheet: Sheet; r: number; c: number; note: CellNote } | null = null;
  private hideTimer = 0;
  private layerKey = '';

  constructor(private host: NotesHost) {
    // a click outside the card closes it (a click on another cell with a note opens that one)
    document.addEventListener('pointerdown', (e) => {
      const card = this.card;
      if (!card || card.el.contains(e.target as Node)) return;
      if ((e.target as HTMLElement).closest?.('dialog, .popup-menu')) return;
      this.close();
    }, true);
  }

  private get view(): SheetView {
    return this.host.view;
  }

  private noteOn(s: Sheet, r: number, c: number): CellNote | undefined {
    const d = this.draft;
    if (d && d.sheet === s && d.r === r && d.c === c) return d.note;
    return s.noteAt(r, c);
  }

  // ---------------------------------------------------------------- the card

  /** The pointer moved onto a cell with a note (or off it). */
  hover(cell: { r: number; c: number } | null, box: DOMRect | null): void {
    clearTimeout(this.hideTimer);
    if (this.card?.pinned) return;
    const s = this.view.sheet;
    if (!cell || !box || !s) {
      // a moment to reach the card (its Reply button), then it goes
      this.hideTimer = window.setTimeout(() => { if (!this.card?.pinned && !this.card?.el.matches(':hover')) this.close(); }, 350);
      return;
    }
    // a note shown all the time needs no card
    const n = s.noteAt(cell.r, cell.c);
    if (!n || (n.kind === 'note' && (n.shown || this.showAll))) { this.close(); return; }
    this.open(s, cell.r, cell.c, false, box);
  }

  /** Show a cell's card beside it; `pinned` keeps it until a click elsewhere. */
  private open(s: Sheet, r: number, c: number, pinned: boolean, box = this.view.screenRect(r, c), editing = false): void {
    const n = this.noteOn(s, r, c);
    if (!n || !box) { this.close(); return; }
    if (this.card && (this.card.sheet !== s || this.card.r !== r || this.card.c !== c || pinned || editing)) this.close(false);
    if (!this.card) {
      const cardEl = n.kind === 'comment' ? this.threadEl(s, r, c, n, editing) : this.noteEl(s, r, c, n, editing);
      cardEl.classList.add('sh-note-card');
      // clicking into a card keeps it open
      cardEl.addEventListener('pointerdown', () => { if (this.card) this.card.pinned = true; });
      cardEl.addEventListener('pointerleave', () => this.hover(null, null));
      cardEl.addEventListener('pointerenter', () => clearTimeout(this.hideTimer));
      document.body.append(cardEl);
      this.card = { el: cardEl, sheet: s, r, c, pinned };
    }
    this.card.pinned ||= pinned;
    this.placeCard(box);
  }

  private placeCard(box: DOMRect): void {
    const el = this.card?.el;
    if (!el) return;
    const w = el.offsetWidth || 240, h = el.offsetHeight || 120;
    // past the next column, so the cells beside and below the note's cell can still be clicked
    const next = this.card ? this.view.screenRect(this.card.r, this.card.c + 1) : null;
    let x = (next && next.left >= box.right - 1 ? next.right : box.right) + 10, y = box.top - 4;
    if (x + w > innerWidth - 6) x = Math.max(6, box.left - w - 10);
    y = Math.max(6, Math.min(y, innerHeight - h - 6));
    el.style.left = `${Math.round(x)}px`;
    el.style.top = `${Math.round(y)}px`;
  }

  /** What is still being typed in a note or comment goes into it (before a save, or leaving the tab). */
  commitTyping(): void {
    // (either box takes its text on "change", as from the file keys)
    this.card?.el.querySelector<HTMLElement>('.sh-note-input, .cmt-input')?.dispatchEvent(new Event('change', { bubbles: true }));
  }

  /** Close the card (a note being written with nothing in it goes). */
  close(keepDraft = false): void {
    clearTimeout(this.hideTimer);
    const card = this.card;
    if (!card) return;
    this.card = null;
    // a box being typed in saves as it loses the focus, before the card goes
    const typing = card.el.querySelector<HTMLElement>('textarea, .sh-note-rich');
    if (typing && document.activeElement === typing) typing.blur();
    card.el.remove();
    if (!keepDraft && this.draft) this.draft = null;
  }

  /** A note's yellow card: its author, and its text (a box to type in when editing). */
  private noteEl(s: Sheet, r: number, c: number, n: CellNote, editing: boolean): HTMLElement {
    const card = el('div', 'sh-note');
    if (n.author) card.append(el('div', 'sh-note-who', `${n.author}:`));
    if (!editing) {
      // its words with their looks (bold, italic, subscripts…), as Excel shows a note's rich text
      const text = body(n);
      text.className = 'sh-note-text';
      text.title = 'Click to change the note';
      text.addEventListener('click', () => { this.close(); this.open(s, r, c, true, undefined, true); });
      card.append(text);
      return card;
    }
    // a rich text box: Ctrl+B, Ctrl+I, Ctrl+U, Ctrl+= and Ctrl+Shift+= set bold, italic, underline,
    // sub- and superscript, saved as the note's rich text in Excel (F3 Needs Owner 5, F8b)
    const ri = new RichInput();
    ri.setText(n.text, looksOf(n.text, noteRuns(n)));
    const ta = ri.el;
    ta.className = 'sh-note-input sh-note-rich';
    ta.spellcheck = true;
    ta.dataset.placeholder = 'Type your note';
    ta.setAttribute('aria-label', 'Note');
    // (a typing box takes the focus on its own; the tab stop keeps that true where contenteditable isn't known)
    ta.tabIndex = 0;
    const marks = () => ta.classList.toggle('empty', !ri.value);
    marks();
    ta.addEventListener('input', marks);
    let done = false;
    const finish = (keep: boolean) => {
      if (done) return;
      done = true;
      const text = ri.value.trimEnd();
      const next = withNoteRuns(n, text, runsOf(text, ri.charLooks.slice(0, text.length)));
      const draft = this.draft && this.draft.note === n ? this.draft : null;
      if (draft) this.draft = null;
      if (keep && next !== n && !(draft && !text)) {
        const label = draft ? 'New note' : text ? 'Edit note' : 'Delete note';
        if (s === this.view.sheet) this.host.edit(label, (sh) => sh.setNote(r, c, text ? next : undefined));
        else if (s.wb === this.view.wb && this.view.wb.sheets.includes(s)) {
          // another sheet is showing now: the words are saved on the sheet they were typed on
          this.view.wb.edit(label, () => s.setNote(r, c, text ? next : undefined));
          this.view.refresh();
        }
      }
      if (this.card?.el === card) this.close();
      this.view.focus();
    };
    // in a note, Enter starts a new line (as in Excel); Escape or a click elsewhere finishes
    ta.addEventListener('keydown', (e) => {
      e.stopPropagation();
      // (Escape meant for an input method's word is its own)
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') { e.preventDefault(); finish(true); return; }
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (!e.shiftKey && /^[biu]$/.test(k)) { e.preventDefault(); ri.toggle(({ b: 'bold', i: 'italic', u: 'underline' } as const)[k as 'b' | 'i' | 'u']); }
      else if (k === '=' || k === '+') { e.preventDefault(); ri.togglePos(e.shiftKey || k === '+' ? 'sup' : 'sub'); }
    });
    ta.addEventListener('blur', () => finish(true));
    ta.addEventListener('change', () => finish(true));
    // (a paste after a refused copy goes on to the window, which leaves out the older text and says why)
    for (const ev of ['keyup', 'keypress', 'paste', 'copy', 'cut'] as const) ta.addEventListener(ev, (e) => { if (ev !== 'paste' || !copyWasRefused()) e.stopPropagation(); });
    card.append(ta);
    queueMicrotask(() => { ri.focus(); ri.setSelectionRange(ri.value.length, ri.value.length); });
    return card;
  }

  /** A comment's card, with its replies and the buttons to answer it. */
  private threadEl(s: Sheet, r: number, c: number, n: CellNote, editing: boolean): HTMLElement {
    return threadCard(n, { active: true, editing, actions: this.actions(s, r, c), label: cellName(r, c) });
  }

  private actions(s: Sheet, r: number, c: number): ThreadActions {
    const now = () => ({ author: reviewAuthor() || 'Author', date: revisionDate() });
    const change = (label: string, fn: (n: CellNote) => CellNote | undefined) => {
      const n = this.noteOn(s, r, c);
      if (!n) return;
      const draft = this.draft && this.draft.sheet === s && this.draft.r === r && this.draft.c === c;
      this.draft = null;
      const next = fn(copyNote(n));
      // (another sheet shown while a name was asked for: the answer still goes on its comment)
      if (s !== this.view.sheet) { this.host.editSheet?.(s, label, (sh) => sh.setNote(r, c, next), { r1: r, c1: c, r2: r, c2: c }); return; }
      this.host.edit(draft ? 'New Comment' : label, (sh) => sh.setNote(r, c, next));
      this.reopen(s, r, c);
    };
    return {
      edit: (text, reply) => change('Edit Comment', (n) => {
        if (reply === undefined) return { ...n, text };
        if (n.replies?.[reply]) n.replies[reply] = { ...n.replies[reply], text };
        return n;
      }),
      reply: (text) => {
        const add = () => change('Reply', (n) => ({ ...n, replies: [...(n.replies ?? []), { ...now(), text }] }));
        // (at once when there is a name: the tab may be about to be left or closed)
        if (reviewAuthor()) { add(); return true; }
        // (a sort that ends while the name is asked for takes the comment along: the reply goes where it is then)
        const was = this.noteOn(s, r, c), same = (n: CellNote | undefined) => !!was && !!n && n.text === was.text && n.author === was.author && n.date === was.date;
        return this.host.askName().then((ok) => {
          // (the comment itself first: a copy of it, with the same author, date and text, can be where it was)
          const itself = was && [...s.notes].find(([, n]) => n === was)?.[0];
          if (!ok || (itself === undefined ? same(this.noteOn(s, r, c)) : itself === keyOf(r, c))) { if (ok) add(); return ok; }
          const at = itself ?? [...s.notes].find(([, n]) => same(n))?.[0];
          if (at !== undefined) void this.actions(s, rowOf(at), colOf(at)).reply(text);
          return at !== undefined;
        });
      },
      // (the ids the file gave the replies and their people go with the reply, so the ones after it keep their own)
      removeReply: (i) => change('Delete Reply', (n) => {
        const ids = n.tcIds;
        const without = <T,>(list: T[]) => list.filter((_, j) => j !== i);
        return {
          ...n, replies: without(n.replies ?? []),
          ...(ids ? { tcIds: { ...ids, replies: without(ids.replies), ...(ids.replyPeople ? { replyPeople: without(ids.replyPeople) } : {}) } } : {}),
        };
      }),
      resolve: (done) => change(done ? 'Resolve Comment' : 'Reopen Comment', (n) => ({ ...n, done: done || undefined })),
      remove: () => { change('Delete Comment', () => undefined); this.close(); this.view.focus(); },
      focus: () => { if (this.view.sheet === s) this.view.selectCell(r, c); },
      cancelNew: () => { this.draft = null; this.close(); this.view.focus(); },
    };
  }

  /** Show the card again after a change (its new state), still open. */
  private reopen(s: Sheet, r: number, c: number): void {
    const was = this.card;
    if (!was || was.sheet !== s || was.r !== r || was.c !== c) return;
    this.close(true);
    if (this.noteOn(s, r, c)) this.open(s, r, c, true);
  }

  // ---------------------------------------------------------------- commands

  private active(): { s: Sheet; r: number; c: number } | null {
    const s = this.view.sheet;
    if (!s || s.dashboard) return null;
    const { r, c } = this.view.sel.active;
    return { s, r, c };
  }

  /** Review > New Note (Shift+F2): a note on the active cell, or its note opened to change. */
  async newNote(): Promise<void> {
    const a = this.active();
    if (!a) return;
    const had = a.s.noteAt(a.r, a.c);
    if (had?.kind === 'comment') { this.host.flash('This cell has a comment: reply to it, or delete it first to leave a note.'); this.open(a.s, a.r, a.c, true); return; }
    if (had) { this.edit(); return; }
    if (!reviewAuthor() && !(await this.host.askName())) return;
    this.view.commitEdit();
    if (this.view.editing) return; // (refused by its cell's rule: the alert is answered first)
    this.close();
    this.view.reveal(a.r, a.c);
    this.draft = { sheet: a.s, r: a.r, c: a.c, note: { kind: 'note', author: reviewAuthor(), date: revisionDate(), text: '' } };
    this.close(true);
    this.open(a.s, a.r, a.c, true, undefined, true);
  }

  /** Review > New Comment (Ctrl+Alt+M): a comment on the active cell, or its comment opened to reply. */
  async newComment(): Promise<void> {
    const a = this.active();
    if (!a) return;
    const had = a.s.noteAt(a.r, a.c);
    if (had?.kind === 'note') { this.host.flash('This cell has a note: change it, or use Convert to Comments to turn notes into comments.'); this.edit(); return; }
    if (had) { this.open(a.s, a.r, a.c, true); return; }
    if (!reviewAuthor() && !(await this.host.askName())) return;
    this.view.commitEdit();
    if (this.view.editing) return; // (refused by its cell's rule: the alert is answered first)
    this.close();
    this.view.reveal(a.r, a.c);
    this.draft = { sheet: a.s, r: a.r, c: a.c, note: { kind: 'comment', author: reviewAuthor(), date: revisionDate(), text: '' } };
    this.close(true);
    this.open(a.s, a.r, a.c, true, undefined, true);
  }

  /** Edit Note: the active cell's note opened to type in (a comment's card opened). */
  edit(): void {
    const a = this.active();
    const n = a && a.s.noteAt(a.r, a.c);
    if (!a || !n) { this.host.flash('There is no note on this cell. New Note (Shift+F2) adds one.'); return; }
    this.view.reveal(a.r, a.c);
    this.close();
    this.open(a.s, a.r, a.c, true, undefined, n.kind === 'note');
  }

  /** Delete the notes and comments in the selection. */
  remove(): void {
    const s = this.view.sheet;
    if (!s) return;
    const areas = this.view.areas();
    if (![...s.notes.keys()].some((k) => areas.some((R) => inRange(R, rowOf(k), colOf(k))))) { this.host.flash('There are no notes or comments in the selected cells.'); return; }
    this.close();
    this.host.edit('Delete Notes', (sh) => { for (const R of areas) sh.clear(R, 'notes'); });
  }

  /** Show/Hide Note: the active cell's note shown all the time, or only when pointed at. */
  toggleShown(): void {
    const a = this.active();
    const n = a && a.s.noteAt(a.r, a.c);
    if (!a || !n) { this.host.flash('There is no note on this cell.'); return; }
    if (n.kind === 'comment') { this.host.flash('Comments show when you point at their cell; use Previous and Next to go through them.'); return; }
    this.close();
    this.host.edit(n.shown ? 'Hide Note' : 'Show Note', (sh) => sh.setNote(a.r, a.c, { ...n, shown: !n.shown || undefined }));
  }

  /** View > Sheet > Show All Notes. */
  toggleShowAll(): void {
    this.showAll = !this.showAll;
    this.close();
    this.layerKey = '';
    this.view.refresh();
  }

  /** Review > Convert to Comments: every note on the sheet becomes a comment that can be replied to. */
  convertNotes(): void {
    const s = this.view.sheet;
    const notes = s ? [...s.notes].filter(([, n]) => n.kind === 'note') : [];
    if (!notes.length) { this.host.flash('There are no notes on this sheet to convert.'); return; }
    this.close();
    if (this.host.edit('Convert Notes to Comments', (sh) => {
      for (const [k, n] of notes) sh.setNote(rowOf(k), colOf(k), { kind: 'comment', author: n.author, date: n.date || revisionDate(), text: n.text });
    }) === false) return;
    this.host.flash(`${notes.length} note${notes.length > 1 ? 's' : ''} became comment${notes.length > 1 ? 's' : ''}.`);
  }

  /** Previous and Next: the notes and comments of the sheet in turn, row by row, each opened. */
  step(next: boolean): void {
    const s = this.view.sheet;
    if (!s || !s.notes.size) { this.host.flash('There are no notes or comments on this sheet.'); return; }
    const keys = [...s.notes.keys()].sort((a, b) => rowOf(a) - rowOf(b) || colOf(a) - colOf(b));
    const here = keyOf(this.view.sel.active.r, this.view.sel.active.c);
    const k = next ? keys.find((x) => rowOf(x) > rowOf(here) || (rowOf(x) === rowOf(here) && colOf(x) > colOf(here))) ?? keys[0]
      : [...keys].reverse().find((x) => rowOf(x) < rowOf(here) || (rowOf(x) === rowOf(here) && colOf(x) < colOf(here))) ?? keys[keys.length - 1];
    this.close();
    this.view.selectCell(rowOf(k), colOf(k));
    this.view.draw();
    this.open(s, rowOf(k), colOf(k), true);
  }

  // ---------------------------------------------------------------- notes shown all the time

  /** Lay the notes shown all the time over the grid (after each drawing of it). */
  layout(): void {
    const v = this.view;
    const s = v.sheet;
    const layer = v.noteLayer;
    // (what the notes are is told by the sheet, its changes so far and whether all are shown: not by writing each one out, for every drawing of the grid)
    const key = s && !s.dashboard && s.notes.size ? `${s.uid}|${s.wb.edits}|${s.notes.size}|${this.showAll}` : '';
    if (key !== this.layerKey) {
      this.layerKey = key;
      const list = key ? [...s!.notes].filter(([, n]) => n.kind === 'note' && (n.shown || this.showAll)) : [];
      layer.replaceChildren(...list.map(([k, n]) => {
        const box = el('div', 'sh-note sh-note-shown');
        box.dataset.key = String(k);
        if (n.author) box.append(el('div', 'sh-note-who', `${n.author}:`));
        const text = body(n);
        text.className = 'sh-note-text';
        box.append(text);
        box.title = 'Click to change the note';
        box.addEventListener('pointerdown', (e) => {
          e.stopPropagation();
          e.preventDefault();
          v.selectCell(rowOf(k), colOf(k));
          this.edit();
        });
        return box;
      }));
    }
    // follow the cells as the sheet scrolls
    for (const box of layer.children as HTMLCollectionOf<HTMLElement>) {
      const k = Number(box.dataset.key);
      const rect = s && !s.hiddenRows.has(rowOf(k)) && !s.hiddenCols.has(colOf(k)) ? v.layerRect(rowOf(k), colOf(k)) : null;
      box.hidden = !rect;
      if (rect) { box.style.left = `${rect.x + rect.w + 8}px`; box.style.top = `${Math.max(0, rect.y - 4)}px`; }
    }
    // an open card follows its cell too
    const card = this.card;
    if (card && card.sheet === s) {
      const box = v.screenRect(card.r, card.c);
      if (box) this.placeCard(box);
    } else if (card) this.close();
  }
}
