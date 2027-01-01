// Review > Compare for slides: a box beside the deck listing each difference from the other
// version (slides inserted, deleted or changed there), with the two versions side by side in
// small pictures. Accept takes the other version's slide into this deck (one undo step each);
// Reject leaves this deck as it is. Accept All and Reject All do the rest; End Review closes it.

import { FloatBox } from './float-box';
import { slideLabels } from '../deck/behind';
import { paintSlide } from '../deck/slide-view';
import { onImageReady } from '../render/images';
import { onStereoWorkedOut } from '../chem/off-screen-stereo';
import type { Contents, Doc } from '../model';
import { compareDecks, matchSlides, slideTitle, stable, type SlideChange, type SlideView } from '../deck/compare';
import { isBuiltinLayout, layoutDef, type Deck, type Slide } from '../deck/deck';
import { shareHash } from '../long-hash';

export interface SlideCompareHost {
  /** The deck showing now (Accept works only on the deck being compared). */
  deck(): Deck | null;
  flash(msg: string, ms?: number): void;
  /** Called after a change is accepted (the slide list and editor redraw). */
  changed(): void;
  /** Close Slide Master view, putting the deck's slides back. */
  closeMaster(): void;
}

/** A deck's slides as compared. */
export function viewsOf(d: Deck): SlideView[] {
  // (a layout of the deck's own by what it is, not its id: each deck numbers its own u1, u2…, and
  // Accept brings another version's u1 in under a new id when this deck's u1 is another layout)
  // (built once a layout, not once a slide: a layout can hold large pictures)
  const keys = new Map<string, string>();
  const layout = (id: string) => {
    if (isBuiltinLayout(id)) return id;
    let key = keys.get(id);
    if (key === undefined) keys.set(id, (key = `own:${stable({ ...layoutDef(d.master, id), id: '' })}`));
    return key;
  };
  // (a reference by what it is, not by the id each deck gives it: the same paper cited in both versions is no change;
  // a References slide set to list them all shows the deck's whole list, which Accept brings over with it)
  // (one deleted from the deck's list since shows nothing on the slide, so it is none)
  const refOf = (id: string): unknown[] => { const r = d.references.find((x) => x.id === id); if (!r) return []; const { id: _id, ...rest } = r; return [rest]; };
  // (each picture's hash worked out on the slide's own picture, which stays, so the next comparison has it too)
  const contentsOf = (i: number) => {
    const doc = d.docOf(i), c = doc.contents();
    for (const s of c.shapes) if (s.kind === 'picture' && s.src) shareHash(doc.shapes.get(s.id), s, 'src', s.src);
    return c;
  };
  return d.slides.map((s, i) => ({ id: s.id, layout: layout(s.layout), contents: contentsOf(i), notes: s.notes, show: { transition: s.transition, anims: s.anims, hidden: s.hidden, background: s.background, hideGraphics: s.hideGraphics, hf: s.hf }, extra: { comments: s.comments, refs: (s.refList?.which === 'all' ? d.references.map((r) => r.id) : s.refs)?.flatMap(refOf), refLook: s.refLook, refList: s.refList, canvas: s.canvas, notesLook: s.notesLook, notesKept: s.notesKept, ownItems: s.ownItems } }));
}

/**
 * Slides of `theirs` that `matchSlides` didn't pair with a slide of the same title, though this deck
 * has one free (two slides swapped are paired by place, or as one deleted and one inserted): the one
 * with the same number when there are several, else the first.
 */
function titledElsewhere(mine: Deck, theirs: Deck, ours: SlideView[], others: SlideView[], pairs: [number, number][]): Map<Slide, Slide> {
  const title = (v: SlideView) => slideTitle(v.contents).toLowerCase();
  const a = ours.map(title), b = others.map(title);
  const alike = pairs.filter(([i, j]) => a[i] === b[j]);
  const taken = new Set(alike.map(([i]) => i)), done = new Set(alike.map(([, j]) => j));
  const out = new Map<Slide, Slide>();
  b.forEach((t, j) => {
    if (!t || done.has(j)) return;
    const free = a.flatMap((x, i) => (x === t && !taken.has(i) ? [i] : []));
    const i = free.find((x) => mine.slides[x].id === theirs.slides[j].id) ?? free[0];
    if (i === undefined) return;
    taken.add(i);
    out.set(theirs.slides[j], mine.slides[i]);
  });
  return out;
}

type State = 'open' | 'accepted' | 'rejected';

interface Item {
  change: SlideChange;
  state: State;
  /** This deck's slide it is about (changed, deleted), or the slide it goes in after (inserted; null: at the start). */
  slide: Slide | null;
  /** Accepted: the slide it put in (inserted, changed) or took out (deleted), to see whether Undo took it back. */
  made?: Slide;
}

const W = 132;

/** A picture in the list: the deck and place it shows (this deck's slide is followed by the slide itself, as slides go in and out around it). */
interface Thumb { cv: HTMLCanvasElement; d: Deck; i: number; slide?: Slide; /** The slide's drawing as it was when this was drawn (an edit of the slide since draws it again). */ v?: number; /** Its R/S and E/Z labels then (slideLabels). */ labels?: string | null }

export class SlideComparePane {
  private box: FloatBox;
  private summary: HTMLParagraphElement;
  private list: HTMLDivElement;
  private mine: Deck | null = null;
  private theirs: Deck | null = null;
  private items: Item[] = [];
  /** This deck's slides as they were when the review began (to find where an inserted slide goes once slides around it have gone). */
  private original: Slide[] = [];
  /** Slides put in by Accept in place of others (old → new). */
  private replaced = new Map<Slide, Slide>();
  /** The other version's slides matched with this deck's (as they were when the comparison began): where links to them go. */
  private pairs = new Map<Slide, Slide>();
  /** Slides of the other version whose title this deck has on another slide than the one they are matched with by place (two swapped): that slide. */
  private titled = new Map<Slide, Slide>();
  /** Where links to the other version's slides last went here (linksNow), also to a slide deleted since. */
  private went = new Map<number, number>();

  constructor(private host: SlideCompareHost) {
    // pinned, it stands down the right side of the window, as PowerPoint's Revisions pane
    this.box = new FloatBox('Compare', () => this.box.dock(!this.box.docked));
    this.box.el.classList.add('sc-pane');
    this.summary = document.createElement('p');
    this.summary.className = 'sc-summary';
    this.summary.setAttribute('role', 'status');
    const bar = document.createElement('div');
    bar.className = 'sc-bar';
    const btn = (label: string, title: string, run: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.title = title;
      b.addEventListener('click', run);
      return b;
    };
    bar.append(
      btn('Accept All', 'Take every remaining change from the other version', () => this.all(true)),
      btn('Reject All', 'Keep this presentation as is for every remaining change', () => this.all(false)),
      btn('End Review', 'Close the comparison (unaccepted changes are not applied)', () => this.close()),
    );
    this.list = document.createElement('div');
    this.list.className = 'sc-list';
    this.box.body.append(this.summary, bar, this.list);
    // closed with its × or Esc as well as End Review: the other version is let go and nothing is watched (F833)
    this.box.onClose = () => this.release();
  }

  get open(): boolean {
    return this.box.open;
  }

  close(): void {
    this.box.close();
    this.release();
  }

  /** Let go of both decks, the pictures and the image watcher. */
  private release(): void {
    this.mine = this.theirs = null;
    this.items = [];
    this.thumbs = [];
    this.queue = [];
    this.rows.clear();
    this.original = [];
    this.replaced.clear();
    this.pairs.clear();
    this.titled.clear();
    this.went.clear();
    this.seen = '';
    this.unwatch?.();
    this.unwatch = null;
    if (this.frame) { cancelAnimationFrame(this.frame); this.frame = 0; }
    clearTimeout(this.repaintTimer);
    this.list.replaceChildren();
  }

  private unwatch: (() => void) | null = null;
  private thumbs: Thumb[] = [];
  /** Pictures waiting to be drawn, a few to a frame, so a long list doesn't hold the window up (F184). */
  private queue: Thumb[] = [];
  private frame = 0;
  private repaintTimer = 0;
  /** Each change's row as last made, and what it showed, to keep it when nothing about it changed. */
  private rows = new Map<Item, { how: string; el: HTMLElement; thumbs: Thumb[] }>();
  private seen = '';

  /**
   * The deck changed (an edit, Undo or Redo): a change accepted and then undone is open again,
   * and one redone accepted again.
   */
  deckChanged(d: Deck): void {
    // (Slide Master view's pages are no part of the comparison: looked at again when it closes)
    if (!this.open || d !== this.mine || d.inMasterView) return;
    const key = `${d.slides.map((s) => s.id).join(',')}|${this.items.map((it) => this.stateOf(it)).join('')}`;
    if (key !== this.seen) this.render();
    // a slide of this deck edited while the pane is open: its picture is drawn again (F184)
    const stale = this.thumbs.filter((t) => {
      const k = t.slide ? d.slides.indexOf(t.slide) : -1;
      return k >= 0 && t.d === d && d.docOf(k).version !== t.v;
    });
    if (stale.length) this.enqueue(stale);
  }

  /** Where a change stands now: an accepted one whose slide Undo took back (or put back) is open again. */
  private stateOf(it: Item): State {
    if (it.state !== 'accepted' || !it.made || !this.mine) return it.state;
    // (the deck's own slides, also while Slide Master view shows its pages in their place)
    const d = this.mine, made = it.made;
    const there = d.outOfView(() => d.slides.includes(made));
    return (it.change.kind === 'deleted' ? !there : there) ? 'accepted' : 'open';
  }

  /** Compare `mine` (the deck showing) with `theirs` (another version, named `name`) and list the changes. */
  start(mine: Deck, theirs: Deck, name: string, near?: HTMLElement | null): number {
    this.mine = mine;
    this.theirs = theirs;
    this.original = mine.slides.slice();
    this.replaced.clear();
    this.went.clear();
    this.rows.clear();
    const ours = viewsOf(mine), others = viewsOf(theirs);
    const matched = matchSlides(ours, others), pairs = matched.pairs;
    const changes = compareDecks(ours, others, matched);
    this.pairs = new Map(pairs.map(([i, j]) => [theirs.slides[j], mine.slides[i]]));
    this.titled = titledElsewhere(mine, theirs, ours, others, pairs);
    this.items = changes.map((c) => ({
      change: c,
      state: 'open',
      slide: c.kind === 'inserted' ? (mine.slides[c.after] ?? null) : mine.slides[c.mine],
    }));
    this.box.title = `Compare with ${name}`;
    // pictures still loading draw grey at first: the thumbnails again once they are in
    this.unwatch?.();
    const labels = onStereoWorkedOut(() => {
      if (!this.open) return;
      // (those painted already whose labels have come since: the rest wait their turn)
      this.enqueue(this.thumbs.filter((t) => t.v !== undefined && !!this.docOf(t) && this.labelsOf(t) !== t.labels));
    });
    const pictures = onImageReady(() => {
      if (!this.open) return;
      // pictures load one after another: one repaint when they have stopped coming (F834)
      clearTimeout(this.repaintTimer);
      this.repaintTimer = window.setTimeout(() => { if (this.open) this.enqueue(this.thumbs); }, 150);
    });
    this.unwatch = () => { pictures(); labels(); };
    this.render();
    this.box.show(near);
    return changes.length;
  }

  /** Where a slide of the original deck is now (following slides put in its place, unless Undo took them back), or -1. */
  private where(s: Slide): number {
    let at: Slide = s;
    let found = this.mine!.slides.indexOf(at);
    for (let n = 0; this.replaced.has(at) && n < 1000; n++) {
      at = this.replaced.get(at)!;
      const k = this.mine!.slides.indexOf(at);
      if (k >= 0) found = k;
    }
    return found;
  }

  /**
   * The place an inserted slide goes in after: the slide put in before it at the same place when
   * it was (the other version's order is kept, whichever is accepted first), else its slide, or
   * the nearest earlier one still in the deck.
   */
  private after(it: Item): number {
    const theirs = (x: Item) => (x.change.kind === 'inserted' ? x.change.theirs : -1);
    let before: Item | undefined;
    for (const o of this.items) {
      if (o === it || o.change.kind !== 'inserted' || o.slide !== it.slide || !o.made || this.stateOf(o) !== 'accepted') continue;
      if (theirs(o) < theirs(it) && (!before || theirs(o) > theirs(before))) before = o;
    }
    if (before) {
      const k = this.mine!.slides.indexOf(before.made!);
      if (k >= 0) return k;
    }
    const anchor = it.slide;
    if (!anchor) return -1;
    for (let o = this.original.indexOf(anchor); o >= 0; o--) {
      const k = this.where(this.original[o]);
      if (k >= 0) return k;
    }
    return -1;
  }

  private ready(): boolean {
    if (!this.mine || this.host.deck() !== this.mine) {
      this.host.flash('Switch back to the presentation being compared to accept changes.');
      return false;
    }
    // a slide accepted into Slide Master view's pages would go with them when it closes
    if (this.mine.inMasterView) this.host.closeMaster();
    return true;
  }

  /**
   * Where links to the other version's slides go here now (their numbers to this deck's). `coming`: a change being
   * accepted now, counted as accepted. `all`: Accept All, every open change counted so.
   */
  private linksNow(coming?: Item, all = false): Map<number, number> {
    const mine = this.mine!, theirs = this.theirs!;
    const going = coming && coming.change.kind !== 'inserted' ? mine.slides[this.where(coming.slide!)] : undefined;
    // (each deck numbers its slides by their places when it is opened, so another version's numbers are this deck's
    // only by chance: a link to one of its slides goes to the slide here matched with it, where that is now, and
    // to a slide of theirs put in here by an earlier Accept, the slide it became, while it is still here)
    const links = new Map<number, number>();
    for (const [t, m] of this.pairs) { const k = this.where(m); if (k >= 0) links.set(t.id, mine.slides[k].id); }
    // (matched by place only, while its own slide still stands elsewhere here: that one, unless the other version's
    // slide went in, or goes in with this one (Accept All), at the place it is matched with)
    for (const [t, m] of this.titled) {
      const o = this.items.find((x) => x.change.kind !== 'deleted' && theirs.slides[x.change.theirs] === t);
      const state = !o ? 'open' : o === coming ? 'accepted' : this.stateOf(o);
      if (state === 'accepted' || (all && state === 'open')) continue;
      if (m !== going && mine.slides.includes(m)) links.set(t.id, m.id);
    }
    for (const o of this.items) {
      if (o.change.kind !== 'inserted' || !o.made || this.stateOf(o) !== 'accepted' || !mine.slides.includes(o.made)) continue;
      const t = theirs.slides[o.change.theirs];
      if (t) links.set(t.id, o.made.id);
    }
    return links;
  }

  /**
   * After an Accept: links in the slides accepted before (`earlier`) that went to where a slide of the other version was
   * (`before`, from linksNow) go to where it is now, so accepting in stages links as accepting all at once does.
   * Those let go, as the other version's slide had none here yet, come back once it has one.
   */
  private relinkEarlier(earlier: Slide[], before: ReadonlyMap<number, number>): void {
    const mine = this.mine!, now = this.linksNow();
    const to = new Map<number, number>(), unsure = new Set<number>();
    // (one that went to a slide deleted since goes on to the one put in for it)
    for (const [t, k] of new Map([...this.went, ...before])) {
      const n = now.get(t) ?? k;
      if (to.has(k) && to.get(k) !== n) unsure.add(k);
      to.set(k, n);
    }
    // (two of theirs that both went to one slide here and now go to two: which a link meant isn't known, so it stays)
    for (const [k, n] of [...to]) if (unsure.has(k) || k === n) to.delete(k);
    const still = new Set(earlier.filter((s) => mine.slides.includes(s)));
    if (to.size) mine.relinkTo([...still], to);
    const come = new Map([...now].filter(([t]) => !before.has(t)));
    if (come.size && still.size) {
      const theirs = this.theirs!;
      mine.linksBack(new Map(this.items.flatMap((it): [Slide, Contents][] => (it.change.kind !== 'deleted' && it.made && still.has(it.made) ? [[it.made, theirs.docOf(it.change.theirs).contents()]] : []))), come);
    }
    for (const [t, k] of [...before, ...now]) this.went.set(t, k);
  }

  /** The slides accepted from the other version so far that are still in the deck. */
  private taken(): Slide[] {
    return this.items.flatMap((it) => (it.change.kind !== 'deleted' && it.made && this.stateOf(it) === 'accepted' ? [it.made] : []));
  }

  /** Accept one change; false when it could not be made. `ids`: numbers set aside for the other version's slides going in with it (Accept All: `all`). */
  private accept(it: Item, ids?: Map<number, number>, all = false): boolean {
    const mine = this.mine!, theirs = this.theirs!;
    const c = it.change;
    const links = this.linksNow(it, all);
    const from = (k: number) => ({ ...theirs.copySlides([k]), version: true, theirRefs: theirs.references, ...(ids?.size ? { ids } : {}), links, theirs: theirs.slides.map((x) => x.id) });
    if (c.kind === 'inserted') {
      const after = this.after(it);
      mine.pasteSlides(from(c.theirs), false, after);
      it.made = mine.slides[after + 1];
    } else if (c.kind === 'deleted') {
      const i = this.where(it.slide!);
      if (i < 0) return false;
      const gone = mine.slides[i];
      if (!mine.remove([i])) { this.host.flash("The presentation's last slide can't be deleted."); return false; }
      it.made = gone;
      mine.dropTakenOut(gone, { uid: theirs.uid, refs: theirs.references });
    } else {
      const i = this.where(it.slide!);
      if (i < 0) return false;
      const old = mine.slides[i];
      if (!mine.replaceSlide(i, from(c.theirs))) return false;
      it.made = mine.slides[i];
      this.replaced.set(old, it.made);
      mine.dropTakenOut(old, { uid: theirs.uid, refs: theirs.references });
    }
    it.state = 'accepted';
    return true;
  }

  private decide(it: Item, yes: boolean): void {
    if (this.stateOf(it) !== 'open') return;
    if (yes) {
      if (!this.ready()) return;
      const earlier = this.taken(), before = this.linksNow();
      let done = false;
      this.mine!.group('Accept Change', () => { done = this.accept(it); if (done) this.relinkEarlier(earlier, before); });
      if (!done) return;
      this.host.changed();
    } else it.state = 'rejected';
    this.render();
  }

  private all(yes: boolean): void {
    if (yes && !this.ready()) return;
    let n = 0;
    // (the slides going in, each given its number here first: a link from one to another is kept, whichever goes in first)
    const coming = yes ? this.items.filter((it) => this.stateOf(it) === 'open' && it.change.kind === 'inserted').map((it) => this.theirs!.slides[(it.change as { theirs: number }).theirs]?.id).filter((x): x is number => x !== undefined) : [];
    const fresh = coming.length ? this.mine!.reserveSlideIds(coming.length) : [];
    const ids = new Map(coming.map((id, k) => [id, fresh[k]]));
    const earlier = yes ? this.taken() : [], before = yes ? this.linksNow() : new Map<number, number>();
    // (a References slide that lists them all goes in last: a reference stays in the list while a slide here still cites it)
    const listsAll = (it: Item) => it.change.kind !== 'deleted' && this.theirs!.slides[it.change.theirs]?.refList?.which === 'all';
    const order = [...this.items.filter((it) => !listsAll(it)), ...this.items.filter(listsAll)];
    const each = () => {
      for (const it of order) {
        if (this.stateOf(it) !== 'open') continue;
        if (!yes) { it.state = 'rejected'; n++; } else if (this.accept(it, ids, true)) n++;
      }
      if (yes && n) this.relinkEarlier(earlier, before);
    };
    // Accept All is one step: one Undo takes every accepted change back (F183)
    if (yes) this.mine!.group('Accept All Changes', each); else each();
    if (yes && n) this.host.changed();
    this.host.flash(`${yes ? 'Accepted' : 'Rejected'} ${n} change${n === 1 ? '' : 's'}.`);
    this.render();
  }

  /** Go to the slide a change is about (or the one it would go in after). */
  private goTo(it: Item): void {
    if (!this.mine || this.host.deck() !== this.mine) return;
    if (this.mine.inMasterView) this.host.closeMaster();
    const c = it.change;
    // a slide to go in at the start has none before it: its place is the first slide (F835)
    if (c.kind === 'inserted') { this.mine.go(Math.max(0, this.after(it))); return; }
    if (!it.slide) return;
    const i = this.where(it.slide);
    if (i >= 0) this.mine.go(i);
  }

  private render(): void {
    if (this.mine) this.seen = `${this.mine.slides.map((s) => s.id).join(',')}|${this.items.map((it) => this.stateOf(it)).join('')}`;
    const left = this.items.filter((i) => this.stateOf(i) === 'open').length;
    this.summary.textContent = !this.items.length
      ? 'The two versions are the same: no changes to review.'
      : left
        ? `${left} of ${this.items.length} change${this.items.length === 1 ? '' : 's'} to review.`
        : `All ${this.items.length} change${this.items.length === 1 ? '' : 's'} reviewed.`;
    // a change that looks as it did keeps its row (and its pictures): only the ones that changed are made again (F184)
    const rows = new Map<Item, { how: string; el: HTMLElement; thumbs: Thumb[] }>();
    const fresh: Thumb[] = [];
    for (const it of this.items) {
      const how = this.howOf(it);
      let r = this.rows.get(it);
      if (!r || r.how !== how) {
        this.thumbs = [];
        const el = this.row(it);
        r = { how, el, thumbs: this.thumbs };
        fresh.push(...r.thumbs);
      }
      rows.set(it, r);
    }
    this.rows = rows;
    this.thumbs = [...rows.values()].flatMap((r) => r.thumbs);
    this.list.replaceChildren(...[...rows.values()].map((r) => r.el));
    this.enqueue(fresh);
  }

  /** What a change's row shows: its state, and where in this deck its slide is now. */
  private howOf(it: Item): string {
    const state = this.stateOf(it);
    const at = state === 'open' && it.slide && it.change.kind !== 'inserted' ? this.where(it.slide) : -1;
    return `${state}|${at >= 0 ? this.mine!.slides[at].id : -1}`;
  }

  /** Draw these pictures, a few to a frame. */
  private enqueue(list: Thumb[]): void {
    for (const t of list) if (!this.queue.includes(t)) this.queue.push(t);
    if (this.frame || !this.queue.length) return;
    this.frame = requestAnimationFrame(() => { this.frame = 0; this.drain(); });
  }

  /** The drawing of a picture's slide, where it is now (null when it is gone). */
  private docOf(t: Thumb): Doc | null {
    const at = t.slide ? t.d.slides.indexOf(t.slide) : t.i;
    return at >= 0 && at < t.d.slides.length ? t.d.docOf(at) : null;
  }

  private labelsOf(t: Thumb): string | null { return slideLabels(t.d, t.slide ? t.d.slides.indexOf(t.slide) : t.i); }

  private drain(): void {
    const t0 = performance.now();
    while (this.queue.length) {
      const t = this.queue.shift()!;
      const at = t.slide ? t.d.slides.indexOf(t.slide) : t.i, doc = this.docOf(t);
      t.labels = this.labelsOf(t);
      this.paint(t.cv, t.d, at);
      if (doc) t.v = doc.version;
      if (performance.now() - t0 > 8) break;
    }
    if (this.queue.length) this.frame = requestAnimationFrame(() => { this.frame = 0; this.drain(); });
  }

  private thumb(d: Deck, i: number, label: string, follow = false): HTMLElement {
    const fig = document.createElement('figure');
    fig.className = 'sc-thumb';
    const cap = document.createElement('figcaption');
    cap.textContent = label;
    if (i >= 0 && i < d.slides.length) {
      const cv = document.createElement('canvas');
      cv.style.width = `${W}px`;
      cv.style.height = `${Math.round((W * d.size.h) / d.size.w)}px`;
      this.thumbs.push({ cv, d, i, ...(follow ? { slide: d.slides[i] } : {}) });
      fig.append(cv);
    } else {
      const none = document.createElement('div');
      none.className = 'sc-none';
      none.textContent = 'No slide';
      fig.append(none);
    }
    fig.append(cap);
    return fig;
  }

  private paint(cv: HTMLCanvasElement, d: Deck, i: number): void {
    if (i < 0 || i >= d.slides.length) return;
    const h = Math.round((W * d.size.h) / d.size.w);
    cv.style.width = `${W}px`;
    cv.style.height = `${h}px`;
    try {
      paintSlide(cv, W, h, window.devicePixelRatio || 1, d.page(i), d.docOf(i), '#fff');
    } catch { /* a slide that can't be drawn (no canvas in tests) still lists */ }
  }

  private row(it: Item): HTMLElement {
    const c = it.change;
    const row = document.createElement('div');
    const state = this.stateOf(it);
    row.className = `sc-item sc-${state}`;
    const head = document.createElement('button');
    head.type = 'button';
    head.className = 'sc-head';
    const kind = c.kind === 'inserted' ? 'Inserted slide' : c.kind === 'deleted' ? 'Deleted slide' : 'Changed slide';
    head.textContent = `${kind}${c.title ? `: ${c.title}` : ''}`;
    head.title = 'Go to it';
    head.addEventListener('click', () => this.goTo(it));
    const ul = document.createElement('ul');
    ul.className = 'sc-details';
    for (const d of c.details) {
      const li = document.createElement('li');
      li.textContent = d;
      ul.append(li);
    }
    const thumbs = document.createElement('div');
    thumbs.className = 'sc-thumbs';
    const mineAt = c.kind === 'inserted' ? -1 : state === 'open' && it.slide ? this.where(it.slide) : -1;
    if (state === 'open') thumbs.append(this.thumb(this.mine!, mineAt, 'This presentation', true));
    thumbs.append(this.thumb(this.theirs!, c.kind === 'deleted' ? -1 : c.theirs, 'Other version'));
    row.append(head, ul, thumbs);
    if (state === 'open') {
      const bar = document.createElement('div');
      bar.className = 'sc-act';
      const ok = document.createElement('button');
      ok.type = 'button';
      ok.textContent = 'Accept';
      ok.title = c.kind === 'inserted' ? 'Put this slide in' : c.kind === 'deleted' ? 'Delete this slide' : "Use the other version's slide";
      ok.addEventListener('click', () => this.decide(it, true));
      const no = document.createElement('button');
      no.type = 'button';
      no.textContent = 'Reject';
      no.title = 'Keep this presentation as is';
      no.addEventListener('click', () => this.decide(it, false));
      bar.append(ok, no);
      row.append(bar);
    } else {
      const s = document.createElement('p');
      s.className = 'muted small';
      s.textContent = state === 'accepted' ? 'Accepted' : 'Rejected';
      row.append(s);
    }
    return row;
  }
}
