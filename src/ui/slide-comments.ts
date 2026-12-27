// Comments on slides, as in PowerPoint (Review > New Comment): each one pinned to a point on the
// slide, shown there as a small marker (on screen only: never in the slide show, pictures or
// print), with its card in the Comments pane beside the slide. Markers can be dragged; the cards
// reply, resolve, edit and delete. Every change is a step of the deck's Undo.

import type { Deck } from '../deck/deck';
import { initials, withNoteRuns, type NoteRun, type PinnedComment } from '../document/comments';
import { reviewAuthor, revisionDate } from '../document/revisions';
import { authorColour, threadCard, type ThreadActions } from './comment-cards';
import type { View } from '../render/renderer';
import { dragPress } from './drag-press';

export interface SlideCommentsHooks {
  /** The deck showing in Slides mode (null in other modes). */
  deck(): Deck | null;
  /**
   * Where a new comment goes: beside what is selected, or null for the slide's corner (`fit`: the
   * slide's width and a marker's, in points, so it goes on the left where the right has no room).
   */
  anchor(fit?: CommentFit): { x: number; y: number } | null;
  /** The drawing's view (for placing the markers over it). */
  view(): View;
  /** Make sure there is a name to put on comments (asks the first time). */
  askName(): Promise<boolean>;
  flash(msg: string): void;
  /** Back to the slide. */
  focus(): void;
  /** Close Slide Master view (its pages take no comments: the slides are put back first). */
  closeMaster(): void;
  /** Make the Comments pane visible (the side panel it is in may be folded away). */
  reveal(): void;
}


/** The slide's width and a comment marker's, in points. */
export interface CommentFit { slideW: number; markerW: number }

/**
 * Where a new comment goes when something is selected: just right of the selection's box, level with
 * its top (null with nothing selected that has a box, so the comment goes in the slide's corner).
 * `box` is the selection's box as drawn (the editor's, with text and labels measured as the
 * renderer lays them out), asked for only when something is selected. With `fit`, a selection at the
 * slide's right edge gets its comment just left of it instead, as a marker kept on the slide would
 * otherwise sit over it (outside review); with no room either side it stays on the right.
 */
export function commentAnchor(sel: { atoms: Set<number>; captions: Set<number>; arrows: Set<number>; shapes: Set<number> }, box: () => { x1: number; y1: number; x2: number; y2: number } | null, fit?: CommentFit): { x: number; y: number } | null {
  if (!(sel.atoms.size + sel.captions.size + sel.arrows.size + sel.shapes.size)) return null;
  const b = box();
  if (!b) return null;
  if (fit && b.x2 + 4 + fit.markerW > fit.slideW && b.x1 - 4 - fit.markerW >= 0) return { x: b.x1 - 4 - fit.markerW, y: b.y1 };
  return { x: b.x2 + 4, y: b.y1 };
}

/** The slide a comment's card was made for. */
interface CardSlide { deck: Deck; slide: Deck['slides'][number] }

/** A marker's size on screen, in pixels (with room for its initials and number). */
const MARKER_W = 40, MARKER_H = 24;

/**
 * Where a new comment's marker goes: at `at` (kept on the slide), or the first place below it
 * (then in the next column across) that no other marker covers. Markers keep their size on screen
 * whatever the zoom, so how far apart they must be in points depends on `scale` (pixels per point).
 */
export function freeSpot(at: { x: number; y: number }, others: readonly { x: number; y: number }[], size: { w: number; h: number }, scale = 1): { x: number; y: number } {
  const w = MARKER_W / scale, h = MARKER_H / scale;
  const clamp = (x: number, y: number) => ({ x: Math.round(Math.max(0, Math.min(size.w - w, x))), y: Math.round(Math.max(0, Math.min(size.h - h, y))) });
  const taken = (p: { x: number; y: number }) => others.some((o) => Math.abs(o.x - p.x) < w - 1 && Math.abs(o.y - p.y) < h - 1);
  let p = clamp(at.x, at.y);
  const x0 = p.x, y0 = p.y;
  for (let col = 0; taken(p) && col < 40; col++) {
    for (let y = y0; y <= size.h - h; y += h) {
      p = clamp(x0 + col * w, y);
      if (!taken(p)) break;
    }
  }
  return p;
}

const PICK_COMMENT = 'Click a comment’s marker or card first.';
const NO_COMMENTS = 'There are no comments on this slide.';

export class SlideComments {
  /** Review > Show Comments: the markers and the pane. */
  shown = false;
  /** The comment looked at. */
  active: number | null = null;
  private editing: number | null = null;
  private list: HTMLDivElement;
  private empty: HTMLParagraphElement;
  private markers: HTMLDivElement;
  private key = '';

  constructor(private section: HTMLElement, host: HTMLElement, private hooks: SlideCommentsHooks) {
    const h = document.createElement('h2');
    h.textContent = 'Comments';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'an-close';
    close.textContent = '×';
    close.title = 'Close the Comments pane';
    close.setAttribute('aria-label', 'Close the Comments pane');
    close.addEventListener('click', () => this.show(false));
    h.append(close);
    const bar = document.createElement('div');
    bar.className = 'an-bar';
    const add = document.createElement('button');
    add.type = 'button';
    add.textContent = '+ New';
    add.title = 'New Comment (Ctrl+Alt+M): a note pinned to the slide, beside what is selected';
    add.addEventListener('click', () => void this.add());
    const prev = document.createElement('button');
    prev.type = 'button';
    prev.textContent = '◀';
    prev.title = 'The comment before (on this slide or an earlier one)';
    prev.addEventListener('click', () => this.step(false));
    const next = document.createElement('button');
    next.type = 'button';
    next.textContent = '▶';
    next.title = 'The next comment (on this slide or a later one)';
    next.addEventListener('click', () => this.step(true));
    bar.append(add, prev, next);
    this.list = document.createElement('div');
    this.list.className = 'cmt-pane';
    this.empty = document.createElement('p');
    this.empty.className = 'muted small';
    this.empty.textContent = 'No comments on this slide. New Comment pins one beside what is selected, or in the corner; drag its marker to move it.';
    section.replaceChildren(h, bar, this.list, this.empty);
    this.markers = document.createElement('div');
    this.markers.className = 'slide-cmt-markers';
    host.append(this.markers);
  }

  /** A new comment being typed: on the slide only once it has some text (one Undo step). */
  private draft: { slide: number; c: PinnedComment } | null = null;

  /** The slide's comments (with one being written). */
  private comments(): PinnedComment[] {
    const cur = this.hooks.deck()?.current;
    const list = cur?.comments ?? [];
    return this.draft && cur?.id === this.draft.slide ? [...list, this.draft.c] : list;
  }

  private change(list: PinnedComment[], label: string): void {
    const d = this.draft?.c.id;
    // a comment still being written lives only here: moved, it stays where it was put; deleted, it goes
    if (this.draft) {
      const mine = list.find((c) => c.id === d);
      this.draft = mine ? { slide: this.draft.slide, c: mine } : null;
    }
    this.hooks.deck()?.setComments(list.filter((c) => c.id !== d), label);
  }

  /** Change a comment: on the slide showing, or on the slide its card was made for (`at`), which may no longer show. */
  private patch(id: number, fn: (c: PinnedComment) => PinnedComment, label: string, at?: CardSlide): void {
    if (at && this.gone(at)) {
      const k = at.deck.slides.indexOf(at.slide);
      if (k >= 0) at.deck.setComments((at.slide.comments ?? []).map((c) => (c.id === id ? fn(c) : c)), label, k);
      return;
    }
    let changed = false;
    const list = this.comments().map((c) => { if (c.id !== id) return c; const n = fn(c); changed ||= n !== c; return n; });
    // (nothing changed, as an Edit left as it was: no step)
    if (changed) this.change(list, label);
  }

  /** Whether another slide (or tab) shows than the one a card was made for: comments are numbered on each slide, so its number is another comment there. */
  private gone(at: CardSlide): boolean {
    const d = this.hooks.deck();
    return d !== at.deck || d.current !== at.slide;
  }

  // ---------------------------------------------------------------- showing

  /** Show or hide the pane and the markers. */
  show(on: boolean): void {
    // (a comment being typed is kept as the pane closes, as it is when another slide is shown)
    if (!on) this.leaveTyping();
    this.shown = on;
    document.querySelector('[data-sl-cmt="show"]')?.setAttribute('aria-pressed', String(on));
    document.querySelector('[role="menuitemcheckbox"][data-cmd="show-comments"]')?.setAttribute('aria-checked', String(on));
    this.update();
  }

  /** Leave the box being typed in, so its comment is kept. */
  private leaveTyping(): void {
    const typing = document.activeElement;
    if (typing instanceof HTMLElement && this.list.contains(typing)) typing.blur();
  }

  /** The slide the cards showing were made for. */
  private made: CardSlide | null = null;

  /** Cards made for another slide, or for another open copy of the presentation (whose slides and comments have the same numbers), are made again: what is typed in one goes on its own slide first. */
  private leaveOthers(): void {
    if (!this.made || !this.gone(this.made)) return;
    this.made = null;
    this.key = '';
    this.leaveTyping();
    this.draft = null;
    this.editing = null;
  }

  /** The slide the comment picked is on: comments are numbered on each slide by itself, so the same number on another slide is another comment. */
  private pickedOn: { deck: Deck; slide: number } | null = null;

  /** No comment is picked once another slide shows. */
  private leavePicked(): void {
    const deck = this.hooks.deck(), slide = deck?.current?.id;
    const was = this.pickedOn;
    if (was && was.deck === deck && was.slide === slide) return;
    this.pickedOn = deck && slide !== undefined ? { deck, slide } : null;
    if (was) this.active = null;
  }

  /** Show what there is for the mode and slide (the deck changed, or another slide is shown). */
  update(): void {
    this.leaveOthers();
    this.leavePicked();
    const deck = this.hooks.deck();
    this.section.hidden = !(deck && this.shown);
    this.markers.hidden = !(deck && this.shown);
    if (!deck || !this.shown) { this.key = ''; this.markers.replaceChildren(); return; }
    const list = this.comments();
    if (this.active !== null && !list.some((c) => c.id === this.active)) this.active = null;
    const key = `${deck.current?.id}|${this.active}|${this.editing}|${JSON.stringify(list)}`;
    if (key !== this.key) {
      this.key = key;
      this.made = deck.current ? { deck, slide: deck.current } : null;
      this.list.replaceChildren(...list.map((c, i) => {
        const card = threadCard(c, { active: c.id === this.active, editing: c.id === this.editing, actions: this.actions(c.id), label: `Comment ${i + 1}`, rich: true });
        return card;
      }));
      this.empty.hidden = list.length > 0;
      this.markers.replaceChildren(...list.map((c, i) => this.marker(c, i)));
      if (this.active !== null) this.list.querySelector('.cmt-card.active')?.scrollIntoView({ block: 'nearest' });
    }
    this.place();
  }

  /** Put the markers over their points on the slide (the view moved or zoomed). */
  place(): void {
    if (this.markers.hidden) return;
    const v = this.hooks.view();
    const list = this.comments();
    [...this.markers.children].forEach((m, i) => {
      const c = list[i];
      if (!c) return;
      (m as HTMLElement).style.transform = `translate(${Math.round(v.ox + c.x * v.scale)}px, ${Math.round(v.oy + c.y * v.scale)}px)`;
    });
  }

  private marker(c: PinnedComment, i: number): HTMLElement {
    const m = document.createElement('button');
    m.type = 'button';
    m.className = 'slide-cmt-marker' + (c.id === this.active ? ' active' : '') + (c.done ? ' done' : '');
    m.textContent = `${initials(c.author)}${i + 1}`;
    m.style.setProperty('--who', authorColour(c.author));
    m.title = `${c.author || 'Author'}: ${c.text}${c.replies?.length ? ` (${c.replies.length} ${c.replies.length === 1 ? 'reply' : 'replies'})` : ''}\nDrag to move it.`;
    // click to look at it; drag to move it
    m.addEventListener('pointerdown', (e) => {
      if (!dragPress(e)) return;
      e.preventDefault();
      e.stopPropagation();
      m.setPointerCapture(e.pointerId);
      const v = this.hooks.view();
      const sx = e.clientX, sy = e.clientY;
      let moved = false;
      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - sx, dy = ev.clientY - sy;
        if (!moved && Math.hypot(dx, dy) < 3) return;
        moved = true;
        m.style.transform = `translate(${Math.round(v.ox + c.x * v.scale + dx)}px, ${Math.round(v.oy + c.y * v.scale + dy)}px)`;
      };
      const done = () => {
        m.removeEventListener('pointermove', onMove);
        m.removeEventListener('pointerup', onUp);
        m.removeEventListener('pointercancel', onCancel);
      };
      // a drag the system took over (a touch scroll, a gesture) ends at no place of its own: the marker goes back
      const onCancel = () => { done(); this.place(); };
      const onUp = (ev: PointerEvent) => {
        done();
        if (!moved) { this.active = c.id; this.key = ''; this.update(); return; }
        const size = this.hooks.deck()?.size ?? { w: 960, h: 540 };
        const x = Math.max(0, Math.min(size.w, c.x + (ev.clientX - sx) / v.scale));
        const y = Math.max(0, Math.min(size.h, c.y + (ev.clientY - sy) / v.scale));
        this.active = c.id;
        this.patch(c.id, (x0) => ({ ...x0, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 }), 'Move Comment');
        this.update();
      };
      m.addEventListener('pointermove', onMove);
      m.addEventListener('pointerup', onUp);
      m.addEventListener('pointercancel', onCancel);
    });
    return m;
  }

  // ---------------------------------------------------------------- changes

  private actions(id: number): ThreadActions {
    const deck = this.hooks.deck(), slide = deck?.current;
    const at = deck && slide ? { deck, slide } : undefined;
    const note = (text: string, runs?: NoteRun[] | null) => withNoteRuns({ author: reviewAuthor() || 'Author', date: revisionDate(), text }, text, runs);
    return {
      edit: (text, reply, runs) => {
        this.editing = null;
        // (built again even when nothing changed: an edit left as it was, or Escaped, leaves its box in the card)
        this.key = '';
        const d = this.draft;
        if (d && d.c.id === id) {
          this.draft = null;
          const k = at ? at.deck.slides.indexOf(at.slide) : -1;
          if (at && k >= 0) at.deck.setComments([...(at.slide.comments ?? []), withNoteRuns(d.c, text, runs)], 'New Comment', k);
          this.update();
          this.hooks.focus();
          return;
        }
        this.patch(id, (c) => {
          if (reply === undefined) return withNoteRuns(c, text, runs);
          const was = c.replies?.[reply];
          const now = was && withNoteRuns(was, text, runs);
          if (!was || now === was) return c;
          const replies = [...(c.replies ?? [])];
          replies[reply] = now!;
          return { ...c, replies };
        }, 'Edit Comment', at);
        this.update();
        this.hooks.focus();
      },
      reply: async (text, runs) => {
        if (!reviewAuthor() && !(await this.hooks.askName())) return false;
        this.active = id;
        this.patch(id, (c) => ({ ...c, replies: [...(c.replies ?? []), note(text, runs)] }), 'Reply to Comment', at);
        this.update();
        return true;
      },
      removeReply: (i) => { this.patch(id, (c) => { const replies = (c.replies ?? []).filter((_, k) => k !== i); const { replies: _, ...rest } = c; return replies.length ? { ...rest, replies } : rest; }, 'Delete Reply', at); this.update(); },
      resolve: (done) => { this.patch(id, (c) => { const { done: _, ...rest } = c; return done ? { ...rest, done: true } : rest; }, done ? 'Resolve Comment' : 'Reopen Comment', at); this.update(); },
      remove: () => this.remove(id),
      focus: () => { if (this.active !== id) { this.active = id; this.update(); } },
      // a new comment left empty goes as if never made
      cancelNew: () => { this.editing = null; if (this.draft?.c.id === id) this.draft = null; else if (!at || !this.gone(at)) this.remove(id); this.update(); this.hooks.focus(); },
    };
  }

  /** Review > New Comment: pinned beside what is selected, or in the slide's corner. */
  async add(): Promise<void> {
    const deck = this.hooks.deck();
    if (!deck?.current) return;
    if (!reviewAuthor() && !(await this.hooks.askName())) return;
    // (another file came to the front while the name was asked for)
    if (this.hooks.deck() !== deck) return;
    // Slide Master view's pages go when it closes, a comment on one with them: it goes on the slide
    if (deck.inMasterView) this.hooks.closeMaster();
    if (!deck.current) return;
    const list = this.comments();
    const scale = this.hooks.view().scale;
    const at = freeSpot(this.hooks.anchor({ slideW: deck.size.w, markerW: MARKER_W / scale }) ?? { x: 8, y: 8 }, list, deck.size, scale);
    const id = list.reduce((n, c) => Math.max(n, c.id + 1), 0);
    const c: PinnedComment = { id, x: at.x, y: at.y, author: reviewAuthor() || 'Author', date: revisionDate(), text: '' };
    this.leavePicked();
    this.draft = { slide: deck.current.id, c };
    this.active = id;
    this.editing = id;
    this.hooks.reveal();
    this.show(true);
  }

  /** Why Resolve or Delete Comment cannot run now (no comment looked at), or null (G5-28). */
  whyNoComment(): string | null {
    return this.active !== null && this.comments().some((c) => c.id === this.active) ? null : PICK_COMMENT;
  }

  /** Why Delete All Comments cannot run now, or null. */
  whyNoComments(): string | null {
    return this.comments().length ? null : NO_COMMENTS;
  }

  /** Delete a comment (the one looked at, when none is named). */
  remove(id = this.active): void {
    if (id === null || !this.comments().some((c) => c.id === id)) { this.hooks.flash(PICK_COMMENT); return; }
    if (this.active === id) this.active = null;
    this.change(this.comments().filter((c) => c.id !== id), 'Delete Comment');
    this.update();
  }

  /** Delete every comment on this slide. */
  removeAll(): void {
    if (!this.comments().length) { this.hooks.flash(NO_COMMENTS); return; }
    this.active = null;
    this.change([], 'Delete All Comments');
    this.update();
  }

  /** Mark the comment looked at as resolved (or open again). */
  toggleResolved(): void {
    const c = this.comments().find((x) => x.id === this.active);
    if (!c) { this.hooks.flash(PICK_COMMENT); return; }
    this.actions(c.id).resolve(!c.done);
  }

  /** The next comment in the deck (or the one before), going to its slide. */
  step(forward: boolean): void {
    const deck = this.hooks.deck();
    if (!deck) return;
    const all = deck.slides.flatMap((s, i) => (s.comments ?? []).map((c) => ({ i, id: c.id })));
    if (!all.length) { this.hooks.flash('There are no comments.'); return; }
    let k = all.findIndex((x) => x.i === deck.index && x.id === this.active);
    if (k < 0) {
      k = forward ? all.findIndex((x) => x.i >= deck.index) : all.length - 1 - [...all].reverse().findIndex((x) => x.i <= deck.index);
      if (k < 0 || k >= all.length) k = forward ? 0 : all.length - 1;
      if (all[k].i === deck.index && this.active !== null) k = (k + (forward ? 1 : all.length - 1)) % all.length;
    } else k = (k + (forward ? 1 : all.length - 1)) % all.length;
    const to = all[k];
    if (to.i !== deck.index) deck.go(to.i);
    this.active = to.id;
    this.show(true);
  }

  /** Another slide is shown: nothing on it is looked at yet. */
  slideChanged(): void {
    // (a comment still being typed is kept, on the slide it was typed on)
    this.leaveTyping();
    this.draft = null;
    this.leavePicked();
    if (!this.comments().some((c) => c.id === this.active)) this.active = null;
    this.editing = null;
    this.update();
  }
}
