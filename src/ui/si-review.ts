// The Review tab of a shared SI project (src/si/share/review.ts has what there is to review): the
// Reviewing Pane at the right, with a card for each conflict and each thing others changed; the
// marks on the page, under the field each is about; and what the ribbon's Tracking and Changes
// groups do. The person's own page never changes by looking: only Accept and Reject do that.

import { diff } from '../document/compare';
import { MENTION, parseMarkup, type Run } from '../si/markup';
import type { SiProject } from '../si/project';
import type { LiveProject } from '../si/share/live';
import { isSameComputer, type Reviewed, type ReviewStep } from '../si/share/session';
import { markSeen, mergeSeen, readSeen, Reviewer, foldSeen, seenAll, takenOff, undoSteps, type ConflictCard, type DoneCard, type Remark, type ReviewCard, type Said, type Seen, type UpdateCard } from '../si/share/review';
import { ActGone, type Act } from '../si/journal';
import { authorColour } from './comment-cards';
import { paneEdge } from './pane-edge';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string): HTMLElementTagNameMap[K] => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const count = (n: number, one: string, more = `${one}s`): string => `${n} ${n === 1 ? one : more}`;

export type Display = 'all' | 'simple' | 'none';
type Tab = 'conflicts' | 'updates' | 'reviewed';
type Open = ConflictCard | UpdateCard;

/** What the page does for a review. */
export interface ReviewHost {
  /** What a compound's ID prints as; null when it has none, or isn't in the project. */
  idOf(p: SiProject, compound: string): string | null;
  /** The pages of the project in their order, by what they are of ('' for the project's own), and whether there is one. */
  orderOf(p: SiProject, owner: string): number;
  /** What `idOf` and `orderOf` say of all of it: another text once one of them changes. */
  namesOf(p: SiProject): string;
  /** Show the page a card is on. */
  go(owner: string, what: string): void;
  pictureOf(molfile: string): string | null;
  flash(text: string, ms?: number): void;
  /** Run `f`, which changes the project's files, with nothing else changing them, and what is typed in them first. */
  run(p: SiProject, f: () => Promise<Reviewed>): Promise<Reviewed>;
  did(p: SiProject, label: string, act: Act): void;
  /** The tree, the marks and the status bar are out of date. */
  changed(): void;
}

/** What someone has seen, kept on this computer. */
const SEEN = 'chemweave-si-seen:';
const seenKey = (history: string): string => `${SEEN}${history}`;
/** How many projects' marks are kept here, newest first: the rest are of projects not opened for a long time. */
const SEEN_KEPT = 50;
/**
 * What was seen, with the hour it was last written: so that the marks of projects that are not opened again
 * don't pile up here for ever (tidySeen), and another window's marks are not written away (mergeSeen).
 */
function keepSeen(key: string, seen: Seen): void {
  const mine = JSON.stringify({ ...seen, at: Date.now() });
  try { localStorage.setItem(key, mine); } catch {
    // (no room: once the projects not opened for a long time are off, there is room again)
    tidySeen();
    try { localStorage.setItem(key, mine); } catch { /* (shown again the next time) */ }
    return;
  }
  tidySeen();
}
/** The marks of the projects opened least recently, past SEEN_KEPT of them, taken off this computer. */
function tidySeen(): void {
  try {
    const keys: { key: string; at: number }[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(SEEN)) continue;
      let at = 0;
      try { const v: unknown = JSON.parse(localStorage.getItem(key) ?? ''); at = isObj(v) && typeof v.at === 'number' ? v.at : 0; } catch { at = 0; }
      keys.push({ key, at });
    }
    if (keys.length <= SEEN_KEPT) return;
    keys.sort((a, b) => b.at - a.at);
    for (const { key } of keys.slice(SEEN_KEPT)) localStorage.removeItem(key);
  } catch { /* (left as it is) */ }
}
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;
function loadSeen(live: LiveProject, before?: Seen): Seen {
  let t: string | null = null;
  try { t = localStorage.getItem(seenKey(live.session.historyId)); } catch { /* (not kept) */ }
  // (opened here for the first time: all of it is new to this person, so none of it is)
  const seen = readSeen(t) ?? (before && structuredClone(before)) ?? seenAll(live.session.state);
  return seen;
}

/** The review of one shared project. */
class Shared {
  seen: Seen;
  tab: Tab = 'conflicts';
  /** The card that Accept, Reject, Previous and Next go on from, and the one a comment is being written on. */
  current = '';
  /** `kind` and `at`: the card it was started on, so that it stays there and not on another card of the same field. */
  asked: { id: string; text: string; wasOpen: boolean; kind: 'open' | 'done'; at: string } | null = null;
  who = '';
  private at = '';
  private seenAt = 0;
  /** How many cards of a list are made (Show More makes more). */
  most = CARDS;
  private known: { open: Open[]; done: DoneCard[] } = { open: [], done: [] };
  constructor(readonly p: SiProject, readonly live: LiveProject, private readonly host: ReviewHost, before?: Seen) {
    this.seen = loadSeen(live, before);
    // (all of it seen: what was noted card by card is one count for each person again)
    if (!this.cards.open.some((c) => c.type === 'update')) {
      this.seen = foldSeen(this.seen, live.session.state);
      this.seenAt++;
      // (written as it is: what is stored has just been read, and merged with it the cards would be back)
      keepSeen(seenKey(live.session.historyId), this.seen);
    } else this.keep();
  }

  /** What another window of the same project has marked as seen since, taken in here as well. */
  refresh(): void {
    const there = (() => { try { return readSeen(localStorage.getItem(seenKey(this.live.session.historyId))); } catch { return null; } })();
    if (there) this.seen = mergeSeen(there, this.seen);
  }

  /**
   * What was seen changed. `was`: what this window held before it put marks back (Undo, Reopen), so that the
   * merge with the other windows' marks doesn't put those marks back too.
   */
  keep(was?: Seen): void {
    this.seenAt++;
    const mine = structuredClone(this.seen);
    this.refresh();
    if (was) this.seen = takenOff(this.seen, mine, was);
    keepSeen(seenKey(this.live.session.historyId), this.seen);
  }
  /** (Worked out again only when something was added to the history, or seen.) */
  get cards(): { open: Open[]; done: DoneCard[] } {
    const { session } = this.live, at = `${session.historyId} ${session.state.entries.length} ${session.state.entries.at(-1)?.id} ${this.seenAt} ${this.host.namesOf(this.p)}`;
    if (at !== this.at) {
      const r = new Reviewer(session.state, session.who, { compound: (id) => this.host.idOf(this.p, id), isMine: (e) => e.who === session.who || (e.by === session.me.by && isSameComputer(e.who, session.who)) });
      this.known = { open: r.open(this.seen, (o) => this.host.orderOf(this.p, o)), done: r.done(this.seen) };
      this.at = at;
    }
    return this.known;
  }
  private isShown = (c: ReviewCard): boolean => !this.who || c.by === this.who || c.remarks.some((r) => r.by === this.who);
  get open(): Open[] { return this.cards.open.filter(this.isShown); }
  get done(): DoneCard[] { return this.cards.done.filter(this.isShown); }
  get people(): string[] { return [...new Set([...this.cards.open, ...this.cards.done].map((c) => c.by).filter(Boolean))].sort((a, b) => a.localeCompare(b)); }
}

const DISPLAYS: readonly Display[] = ['all', 'simple', 'none'];
/** A width the window has room for: wide enough to read a card in, and never more than half the window. */
const paneWidth = (px: number, room = 0): number => {
  // (what app.css leaves the pane of the page it is on, or else of the window)
  const most = (room || (typeof window === 'undefined' ? 1024 : window.innerWidth)) * 0.4;
  return Math.round(Math.max(240, Math.min(Math.max(most, 240), px)));
};
/** How often a review step tries again while something is being typed or coming in, and the first wait between tries, which doubles each time (3.1 seconds in all). */
const LATER_TRIES = 5, LATER_WAIT_MS = 100;
const read = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string): void => { try { localStorage.setItem(k, v); } catch { /* (not kept) */ } };

export class SiReview {
  readonly el = el('div', 'si-review');
  private readonly of = new WeakMap<SiProject, Shared>();
  private now: Shared | null = null;
  private display: Display = DISPLAYS.find((d) => d === read('si.reviewDisplay')) ?? 'all';
  private isOpen = read('si.reviewPane') !== 'off';
  /** How many decisions are under way (one can be undone while another is made). */
  private running = 0;
  /** How a wait between tries is made; the tests give their own. */
  rest: (ms: number) => Promise<void> = (ms) => new Promise((r) => { setTimeout(r, ms); });
  private get busy(): boolean { return this.running > 0; }
  private painted: unknown[] = [];
  /** A character is being put together in the comment box, which stays as it is until it is there. */
  private isComposing = false;

  /** The edge the pane's width is dragged on, as the chart pane's is. */
  private readonly grip = el('div', 'si-review-grip');

  /** The width in pixels this person dragged the pane to, held to what the window has room for; null: the usual one. */
  private width: number | null = null;

  constructor(private readonly host: ReviewHost, private readonly pane: HTMLElement, private readonly ribbon: HTMLElement) {
    this.el.setAttribute('role', 'complementary');
    this.el.setAttribute('aria-label', 'Reviewing Pane');
    this.el.hidden = true;
    this.el.addEventListener('compositionstart', () => { this.isComposing = true; });
    this.el.addEventListener('compositionend', () => { this.isComposing = false; setTimeout(() => this.host.changed()); });
    pane.append(this.el);
    this.setUpGrip();
    ribbon.addEventListener('change', (e) => {
      const s = (e.target as HTMLElement).closest<HTMLSelectElement>('select[data-si-review]');
      if (!s) return;
      if (s.dataset.siReview === 'display') { this.display = DISPLAYS.find((d) => d === s.value) ?? 'all'; write('si.reviewDisplay', this.display); } else if (this.now) this.now.who = s.value;
      this.host.changed();
    });
  }

  /**
   * The pane's width: dragged or moved by key on its edge and kept on this computer, held to what the window
   * has room for (a width saved on a wide screen would leave no page on a narrow one).
   */
  private setUpGrip(): void {
    const saved = parseFloat(read('si.reviewWidth') ?? '');
    this.width = Number.isFinite(saved) && saved > 0 ? saved : null;
    this.setWidth();
    // (the window leaves the pane another width now, so its edge says another one too)
    window.addEventListener('resize', () => { this.setWidth(); edge?.refresh(); });
    const edge = paneEdge({
      grip: this.grip, pane: this.el, name: 'Reviewing Pane',
      width: () => this.width,
      shown: () => this.el.getBoundingClientRect().width || paneWidth(0, this.room()),
      held: (px) => paneWidth(px, this.room()),
      set: (px, how) => { this.width = px; this.setWidth(); if (how === 'ended') write('si.reviewWidth', String(px ?? '')); },
    });
  }

  /** What the page the pane is on leaves it (0: not on a page yet, so the window says). */
  private room(): number { return this.el.parentElement?.clientWidth ?? 0; }

  private setWidth(): void {
    if (this.width === null) this.el.style.removeProperty('--si-review-w');
    else this.el.style.setProperty('--si-review-w', `${paneWidth(this.width, this.room())}px`);
    this.pane.style.setProperty('--si-review-w', this.el.style.getPropertyValue('--si-review-w'));
  }

  /** A project is shared from now on (null: not any more). */
  share(p: SiProject, live: LiveProject | null): void { 
    const was = this.of.get(p);
    if (was) this.seenOf.set(p, was.seen);
    // (saved as another file, its history goes on: what was seen of it was seen)
    if (live) { if (was?.live !== live) this.of.set(p, new Shared(p, live, this.host, this.seenOf.get(p))); } else this.of.delete(p);
  }
  private readonly seenOf = new WeakMap<SiProject, Seen>();

  /** How many conflicts and how many new updates there are by page, for the tree; and in all. */
  counts(p: SiProject): { of: (owner: string) => [conflicts: number, updates: number]; all: [number, number] } | null {
    const s = this.of.get(p);
    if (!s) return null;
    const by = new Map<string, [number, number]>(), all: [number, number] = [0, 0];
    for (const c of s.cards.open) {
      const o = this.host.orderOf(p, c.owner) < 0 ? '' : c.owner, n = by.get(o) ?? [0, 0], i = c.type === 'conflict' ? 0 : 1;
      n[i]++; by.set(o, n);
    }
    for (const c of s.cards.open) all[c.type === 'conflict' ? 0 : 1]++;
    return { of: (o) => by.get(o) ?? [0, 0], all };
  }

  // ---------------------------------------------------------------- the ribbon

  /** The ribbon's groups, the pane and the marks, for the project that shows. */
  paint(p: SiProject | null, page: HTMLElement, owner: string): void {
    const s = (this.now = p ? this.of.get(p) ?? null : null);
    for (const g of this.ribbon.querySelectorAll<HTMLElement>('[data-si-shared]')) g.hidden = !s;
    this.el.hidden = !s || !this.isOpen;
    this.pane.classList.toggle('si-reviewing', !this.el.hidden);
    if (!s || !p) return;
    const { open } = s;
    if (!open.some((c) => c.id === s.current)) s.current = '';
    const set = (cmd: string, isOff: boolean): void => { for (const b of this.ribbon.querySelectorAll<HTMLButtonElement>(`[data-si="${cmd}"]`)) b.disabled = isOff; };
    const c = this.current, isFixed = p.readOnly || this.busy;
    set('review-accept', !c || isFixed); set('review-reject', !c || isFixed || !this.canReject(c));
    for (const x of ['review-accept-all', 'review-reject-all']) set(x, !open.length || isFixed);
    for (const x of ['review-prev', 'review-next']) set(x, !open.length);
    for (const b of this.ribbon.querySelectorAll('[data-si="review-pane"]')) b.setAttribute('aria-pressed', String(this.isOpen));
    const d = this.ribbon.querySelector<HTMLSelectElement>('select[data-si-review="display"]'), w = this.ribbon.querySelector<HTMLSelectElement>('select[data-si-review="who"]');
    if (d) d.value = this.display;
    if (w) {
      const l = s.people;
      if (s.who && !l.includes(s.who)) s.who = '';
      const want = ['', ...l];
      if ([...w.options].map((o) => o.value).join('\n') !== want.join('\n')) w.replaceChildren(...want.map((x) => new Option(x || 'All Reviewers', x)));
      w.value = s.who;
    }
    this.paintPane(s, isFixed);
    this.paintPage(s, page, owner, isFixed);
  }

  /** The card that Accept and Reject are about: the one gone to, or the first. */
  private get current(): Open | undefined { const l = this.now?.open ?? []; return l.find((c) => c.id === this.now!.current) ?? l[0]; }
  private canReject(c: Open): boolean { return c.type === 'conflict' ? !!c.reject : c.reject.length > 0; }

  /** A command of the ribbon. */
  async command(cmd: string): Promise<void> {
    const s = this.now;
    if (cmd === 'review-pane') { this.isOpen = !this.isOpen; write('si.reviewPane', this.isOpen ? 'on' : 'off'); this.host.changed(); return; }
    if (!s) return;
    const l = s.open, c = this.current;
    switch (cmd) {
      case 'review-accept': case 'review-reject': if (c) await this.decide(s, [c], cmd === 'review-accept'); return;
      case 'review-accept-all': case 'review-reject-all': await this.decide(s, l, cmd === 'review-accept-all'); return;
      case 'review-prev': case 'review-next': {
        if (!l.length) return;
        const i = l.findIndex((x) => x.id === s.current), n = cmd === 'review-next' ? i + 1 : i < 0 ? l.length - 1 : i - 1;
        this.goTo(s, l[(n + l.length) % l.length]);
      }
    }
  }

  /** Show a card: its page, and its place in the pane. */
  private goTo(s: Shared, c: ReviewCard | undefined): void {
    s.current = c?.id ?? '';
    if (!c) { this.host.changed(); return; }
    if (c.type !== 'done') s.tab = c.type === 'conflict' ? 'conflicts' : 'updates';
    this.host.go(this.host.orderOf(s.p, c.owner) < 0 ? '' : c.owner, c.what);
    this.host.changed();
    const find = (root: HTMLElement): HTMLElement | undefined => [...root.querySelectorAll<HTMLElement>('[data-card]')].find((x) => x.dataset.card === c.id);
    for (const x of [find(this.el), find(this.pane.querySelector<HTMLElement>('.si-page') ?? this.pane)]) x?.scrollIntoView?.({ block: 'nearest' });
  }

  // ---------------------------------------------------------------- deciding

  private async decide(s: Shared, cards: readonly Open[], isAccept: boolean, note = ''): Promise<void> {
    if (this.busy || s.p.readOnly) return;
    const doing = cards.filter((c) => isAccept || this.canReject(c)), text = note.trim();
    if (!doing.length) return;
    const list = s.open, at = list.findIndex((c) => c.id === doing[0].id), steps: ReviewStep[] = [], seeing: UpdateCard[] = [];
    for (const c of doing) {
      if (c.type === 'conflict') { for (const x of (isAccept ? c.accept : c.reject)!) steps.push(text && 'decide' in x ? { ...x, note: text } : x); continue; }
      const { about } = c;
      // (`on`: the change it was written about, so that it is shown on the card for that change and on no other of the same field)
      const on = c.entries.at(-1) ?? c.id;
      if (isAccept) { seeing.push(c); if (text && about.length) steps.push({ note: { text, about, on } }); } else c.reject.forEach((x, i) => { steps.push(text && i === 0 && 'undo' in x ? { ...x, note: { text, about, on } } : x); });
    }
    s.refresh();
    const label = `${isAccept ? 'Accept' : 'Reject'}${doing.length > 1 ? ` ${doing.length} Changes` : ''}`, before = JSON.stringify(s.seen);
    let made: string[] = [];
    if (steps.length) {
      const got = await this.run(s, () => s.live.review(steps));
      if (!got) return;
      // (a comment alone changes nothing: there is nothing of it to take back)
      made = got.made.filter((id) => s.live.session.state.entries.some((e) => e.id === id && (e.changes.length || e.decisions?.length)));
      if (got.left.length || got.stuck.length) this.host.flash(doing.length === 1 ? `${doing[0].name}${doing[0].what ? ` ▸ ${doing[0].what}` : ''}: ${got.isIn ? 'part of it' : 'it'} was changed again since, so ${got.isIn ? 'that part' : 'it'} stays as it is.` : `${count(got.left.length || 1, 'change')} stayed as ${got.left.length > 1 ? 'they are' : 'it is'}: changed again since.`, 7000);
      if (!got.isIn && !seeing.length) { this.host.changed(); return; }
    }
    for (const c of seeing) markSeen(s.seen, c);
    s.asked = null;
    s.keep();
    this.host.did(s.p, label, this.takeBack(s, undoSteps(made), before));
    const left = s.open;
    this.goTo(s, left[Math.min(Math.max(at, 0), left.length - 1)]);
  }
  /** What Undo does about it: the entries taken back, and what was seen as it was. */
  private takeBack(s: Shared, steps: readonly ReviewStep[], seen: string): Act {
    return async () => {
      if (this.of.get(s.p) !== s) throw new ActGone('That decision was made before the project was saved as another file, so it can’t be undone here. Undo again takes back the change before it.');
      let made: string[] = [];
      if (steps.length) {
        const got = await this.run(s, () => s.live.review(steps, true), true);
        if (!got?.isIn) throw new ActGone('What was decided was changed again since, so it can’t be undone. Undo again takes back the change before it.');
        made = got.made;
      }
      // (what this window held, before the other windows' marks are taken in: theirs are not this Undo's to put back)
      const held = structuredClone(s.seen);
      s.refresh();
      const was = JSON.stringify(s.seen);
      s.seen = readSeen(seen) ?? s.seen;
      s.keep(held);
      return this.takeBack(s, undoSteps(made), was);
    };
  }
  private async reopen(s: Shared, c: DoneCard): Promise<void> {
    if (this.busy || s.p.readOnly) return;
    s.refresh();
    const before = JSON.stringify(s.seen);
    let made: string[] = [];
    // (listing a card under Updates again takes a mark off, which the merge with the other windows must leave off)
    const held = structuredClone(s.seen);
    if (c.unsee !== undefined) delete s.seen.cards[c.unsee];
    else if (c.reopen) {
      const got = await this.run(s, () => s.live.review(c.reopen!, true));
      if (!got) return;
      if (!got.isIn) { this.host.flash('It was changed again since, so it can’t be opened again. Change it on its page.', 7000); this.host.changed(); return; }
      made = got.made;
    }
    s.keep(held);
    this.host.did(s.p, 'Reopen', this.takeBack(s, undoSteps(made), before));
    this.goTo(s, s.open.find((x) => x.owner === c.owner && x.what === c.what));
  }
  /** Do it; null when nothing was done, which has been said (`isUndo`: thrown, for Undo to say). */
  private async run(s: Shared, f: () => Promise<Reviewed>, isUndo = false): Promise<Reviewed | null> {
    this.running++;
    try {
      let got = await this.host.run(s.p, f);
      // (something was typed, or others' changes were going in, just as this was to: waited for, a
      // little longer each time, since it is over in a moment and the person would otherwise be told
      // to click again for something they can do nothing about)
      for (let i = 0; i < LATER_TRIES && got.problems.some((p) => p.what === 'later'); i++) {
        await this.rest(LATER_WAIT_MS * 2 ** i);
        // (the project was saved as another file, or closed, while it waited: what it would do is of the project it was shown for)
        if (this.of.get(s.p) !== s) throw new Error('The project was saved as another file, so nothing was changed. Try again on the project as it is now.');
        // (it stopped saving, or the lock went, while it waited: nothing of it is changed from here)
        if (s.p.readOnly) throw new Error('The project is read-only now, so nothing was changed.');
        got = await this.host.run(s.p, f);
      }
      if (got.missing.length) throw new Error(`That version needs ${got.missing.slice(0, 3).join(', ')}, which was not kept, so nothing was changed.`);
      if (got.problems.length) throw new Error(got.problems.some((p) => p.what === 'later') ? 'Something is being changed on the page. Finish that, then try again.' : got.problems.some((p) => p.what === 'names') ? 'A file in that version has a name that differs from one here only in capital letters, which this computer can’t keep side by side. Rename the one here first.' : 'That would have lost something, so nothing was changed.');
      return got;
    } catch (e) {
      if (isUndo) throw e;
      this.host.flash(e instanceof Error ? e.message : String(e), 8000);
      return null;
    } finally { this.running--; }
  }

  // ---------------------------------------------------------------- the pane

  private paintPane(s: Shared, isFixed: boolean): void {
    if (this.el.hidden || this.isComposing) return;
    // (made again only when it says something else, so that what is being read or written there stays)
    // (whether the comment box has anything in it, which says whether Comment can be pressed)
    // (not whether the comment box has anything in it: that would make the box again under what is being typed,
    // which takes the keys away and puts the page's own Undo in the middle of it. The Comment button is set apart.)
    const of = [s.cards, s.tab, s.current, s.who, s.asked?.id, s.asked?.kind, s.asked?.at, s.most, isFixed];
    if (of.length === this.painted.length && of.every((x, i) => x === this.painted[i])) return;
    this.painted = of;
    const { open, done } = s, l = { conflicts: open.filter((c) => c.type === 'conflict'), updates: open.filter((c) => c.type === 'update'), reviewed: done };
    // (a comment being written when someone else decides that card: the card is under Reviewed now, so the pane
    // goes there with the comment, which stays as it was typed instead of going with the card)
    const went = s.asked?.wasOpen ? done.find((c) => c.id === s.asked!.id && !open.some((x) => x.id === s.asked!.id)) : undefined;
    if (s.asked && went) { s.asked = { ...s.asked, wasOpen: false, kind: 'done', at: this.lastOf(went) }; s.tab = 'reviewed'; s.current = s.asked.id; }
    const top = this.el.querySelector('.si-review-list')?.scrollTop ?? 0, hadKeys = document.activeElement instanceof HTMLElement && this.el.contains(document.activeElement) ? document.activeElement.dataset.key ?? '' : null, was = document.activeElement instanceof HTMLTextAreaElement ? [document.activeElement.selectionStart, document.activeElement.selectionEnd] : null;
    const head = el('div', 'si-review-head'), title = el('span', 'si-review-title', 'Reviewing Pane'), shut = el('button', 'si-mini', '✕');
    shut.type = 'button'; shut.title = 'Close the Reviewing Pane'; shut.setAttribute('aria-label', 'Close the Reviewing Pane'); shut.dataset.key = 'close';
    shut.addEventListener('click', () => void this.command('review-pane'));
    head.append(title, shut);
    const tabs = el('div', 'si-review-tabs');
    tabs.setAttribute('role', 'tablist');
    for (const [t, name] of [['conflicts', 'Conflicts'], ['updates', 'Updates'], ['reviewed', 'Reviewed']] as const) {
      const b = el('button', '', `${name} (${l[t].length})`);
      b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(s.tab === t)); b.dataset.key = t;
      b.title = { conflicts: 'What two people changed differently: yours stays on your page until one of them is chosen', updates: 'What others changed since you last looked: it is in the project already', reviewed: 'What was decided, and by whom' }[t];
      b.addEventListener('click', () => { s.tab = t; s.most = CARDS; this.paintPane(s, isFixed); });
      tabs.append(b);
    }
    const list = el('div', 'si-review-list');
    const shown = l[s.tab], at = shown.findIndex((c) => c.id === s.current);
    if (at >= s.most) s.most = at + CARDS;
    for (const c of shown.slice(0, s.most)) list.append(this.card(s, c, isFixed));
    if (shown.length > s.most) { const b = el('button', 'si-btn', `Show More (${shown.length - s.most})`); b.type = 'button'; b.dataset.key = 'more'; b.addEventListener('click', () => { s.most += CARDS; this.paintPane(s, isFixed); }); list.append(b); }
    if (!l[s.tab].length) list.append(el('p', 'si-review-none muted', { conflicts: 'No conflicts to review.', updates: 'No new updates.', reviewed: 'Nothing reviewed yet.' }[s.tab]));
    this.el.replaceChildren(this.grip, head, tabs, list);
    list.scrollTop = top;
    if (hadKeys !== null) ([...this.el.querySelectorAll<HTMLElement>('[data-key]')].find((x) => x.dataset.key === hadKeys) ?? tabs.querySelector<HTMLElement>('[aria-selected="true"]'))?.focus({ preventScroll: true });
    if (was && document.activeElement instanceof HTMLTextAreaElement) document.activeElement.setSelectionRange(was[0], was[1]);
  }

  private card(s: Shared, c: ReviewCard, isFixed: boolean): HTMLElement {
    const e = el('div', 'si-review-card');
    e.dataset.card = c.id;
    e.classList.toggle('on', c.id === s.current);
    e.style.setProperty('--who', authorColour(c.by));
    const top = el('div', 'si-review-by'), when = el('span', 'muted', whenText(c.at));
    if (c.at) when.title = new Date(c.at).toLocaleString();
    top.append(el('span', 'si-review-who', c.type === 'done' && c.isMine && c.of === 'conflict' ? 'You' : c.by || 'You'), when);
    const at = el('button', 'si-review-at', c.what ? `${c.name} ▸ ${c.what}` : c.name);
    at.type = 'button'; at.title = 'Go to it on its page'; at.dataset.key = `at ${c.id}`;
    e.append(top, at);
    e.addEventListener('click', (ev) => { if (!(ev.target as HTMLElement).closest('button:not(.si-review-at), textarea') && !String(getSelection() ?? '')) this.goTo(s, c); });
    if (c.type === 'conflict') {
      if (c.kind === 'check') e.append(this.said(s, c.here));
      else for (const [who, v] of [[c.isHereTheirs ? c.hereBy : c.hereBy ? `On your page (${c.hereBy})` : 'Yours', c.here], [c.otherBy || 'Your other version', c.other]] as const) { const row = el('div', 'si-review-v'); row.append(el('span', 'muted', `${who}: `), this.said(s, v)); e.append(row); }
    } else if (c.type === 'update') e.append(...this.changes(s, c));
    else {
      if (c.now) e.append(this.said(s, c.now));
      e.append(el('div', 'si-review-note', `${c.isMine ? 'You' : c.by || 'Someone'} ${c.of === 'update' && c.choice === 'accepted' ? 'saw this' : c.of === 'update' ? 'put the old version back' : c.choice === 'accepted' ? 'accepted this' : 'rejected the other version'}`));
    }
    for (const r of c.remarks) e.append(remark(r));
    if (c.type !== 'done') e.append(this.buttons(s, c, isFixed, true));
    else {
      const row = el('div', 'si-review-acts'), asks = this.isAsked(s, c);
      if (asks) row.append(this.whyBox(s, c, isFixed));
      const b = el('button', 'si-btn', 'Reopen');
      b.type = 'button'; b.disabled = isFixed; b.dataset.key = `reopen ${c.id}`;
      b.title = c.of === 'conflict' ? 'Take this decision back, for everyone: both versions are there again' : c.unsee !== undefined ? 'List it under Updates again' : 'Take this back, for everyone';
      b.addEventListener('click', () => void this.reopen(s, c));
      row.append(b);
      // (a comment on what was decided: it changes nothing, and everyone sees it on the card)
      {
        const say = el('button', 'si-btn', asks ? 'Comment' : 'Add Comment');
        say.type = 'button'; say.disabled = isFixed || (asks && !s.asked?.text.trim()); say.dataset.key = `comment ${c.id}`;
        say.title = asks ? 'Put this comment on the card, for everyone to see' : 'Say something about this, for everyone to see';
        say.addEventListener('click', () => { if (asks) void this.remark(s, c); else { s.current = c.id; s.asked = this.asking(c, false); this.paintPane(s, isFixed); this.el.querySelector<HTMLElement>('.si-review-why')?.focus(); } });
        row.append(say);
      }
      e.append(row);
    }
    return e;
  }

  /** A comment being written, on the card it was started on. */
  private asking(c: ReviewCard, wasOpen: boolean): NonNullable<Shared['asked']> {
    return { id: c.id, text: '', wasOpen, kind: c.type === 'done' ? 'done' : 'open', at: this.lastOf(c) };
  }
  /**
   * Whether what is being written is being written on this card: another card of the same field is another card.
   * (the card the comment was started on, which still shows that change even when another one has come since)
   */
  private isAsked(s: Shared, c: ReviewCard): boolean {
    const a = s.asked;
    if (!a || a.id !== c.id || a.kind !== (c.type === 'done' ? 'done' : 'open')) return false;
    return a.at === '' ? this.lastOf(c) === '' : this.entriesOf(c).includes(a.at);
  }
  /** The changes a card shows, where it shows any. */
  private entriesOf(c: ReviewCard): readonly string[] { return (c.type === 'update' || c.type === 'done' ? c.entries : undefined) ?? []; }
  /** The last change a card shows, where it shows any. */
  private lastOf(c: ReviewCard): string { return this.entriesOf(c).at(-1) ?? ''; }

  /** The box a comment is written in, on a card of any kind. */
  private whyBox(s: Shared, c: ReviewCard, isFixed: boolean, by = ''): HTMLTextAreaElement {
    const t = el('textarea', 'si-review-why');
    t.value = s.asked?.text ?? ''; t.rows = 2; t.dataset.key = `why ${c.id}`; t.setAttribute('aria-label', 'Comment on this decision');
    t.placeholder = `Why? ${by || 'Everyone'} will see this.`;
    t.addEventListener('input', () => {
      if (s.asked) s.asked.text = t.value;
      // (the button alone: the box itself is left where it is, with the keys in it)
      const key = `comment ${c.id}`;
      for (const b of this.el.querySelectorAll('button')) if (b.dataset.key === key) b.disabled = isFixed || !t.value.trim();
    });
    t.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); s.asked = null; this.paintPane(s, isFixed); } });
    return t;
  }

  /** A comment alone on a card that was decided: nothing of the project changes, so there is nothing to take back. */
  private async remark(s: Shared, c: DoneCard): Promise<void> {
    const text = s.asked?.text.trim() ?? '';
    if (this.busy || s.p.readOnly || !text) return;
    // (`on`: the card it was written on, so that it is shown there and on no other card of the same field)
    const got = await this.run(s, () => s.live.review([{ note: { text, about: c.about ?? [], on: c.entries?.at(-1) ?? c.id } }]));
    if (!got) return;
    s.asked = null;
    this.painted = [];
    this.host.changed();
  }

  /** Accept and Reject (`isPane`: with Add Comment). */
  private buttons(s: Shared, c: Open, isFixed: boolean, isPane: boolean): HTMLElement {
    const row = el('div', 'si-review-acts'), asks = isPane && this.isAsked(s, c), isCheck = c.type === 'conflict' && !c.reject, by = c.type === 'conflict' ? c.otherBy : c.by;
    const btn = (text: string, title: string, key: string, f: () => void): HTMLButtonElement => { const b = el('button', 'si-btn', text); b.type = 'button'; b.title = title; b.disabled = isFixed; b.dataset.key = `${key} ${c.id}`; b.addEventListener('click', f); return b; };
    const say = (): string => s.asked?.text ?? '';
    if (asks) row.append(this.whyBox(s, c, isFixed, by));
    // (a row or column is there or not: a cell of it that two typed in has a card of its own, so no one's version of it is promised here)
    const line = c.type === 'conflict' ? c.line : undefined, kept = 'with what everyone typed in it', whose = c.type === 'conflict' && c.hereBy ? `${c.hereBy}’s` : 'your';
    const [yes, no] = line ? (line.isHere ? [line.hasMore ? `Let ${whose} text in it go: the ${line.what} is deleted when no one keeps it` : `Delete the ${line.what}`, `Keep the ${line.what}, ${kept}`] : [`Put the ${line.what} back, ${kept}`, `Leave the ${line.what} deleted`]) : c.type === 'conflict' ? [isCheck ? 'Mark as checked: it belongs together' : `Use ${c.otherBy ? `${c.otherBy}’s` : 'your other'} version`, c.isHereTheirs ? `Keep ${c.hereBy}’s version` : c.hereBy ? `Keep the version on your page (${c.hereBy}’s)` : 'Keep your version'] : c.reject.length ? ['Mark as seen', c.did === 'added' ? 'Take it out again' : 'Put the old version back'] : ['Mark as seen', ''];
    const more = asks ? ' with Comment' : '';
    row.append(btn(`Accept${more}`, yes, 'accept', () => void this.decide(s, [c], true, asks ? say() : '')));
    if (this.canReject(c)) row.append(btn(`Reject${more}`, no, 'reject', () => void this.decide(s, [c], false, asks ? say() : '')));
    if (isPane && !asks) row.append(btn('Add Comment', 'Say why, for everyone to see', 'comment', () => { s.current = c.id; s.asked = this.asking(c, true); this.paintPane(s, isFixed); this.el.querySelector<HTMLElement>('.si-review-why')?.focus(); }));
    return row;
  }

  /** What an update changed: each part, the old version struck through and the new one underlined. */
  private changes(s: Shared, c: UpdateCard): HTMLElement[] {
    const what = { added: 'Added to the project', deleted: 'Deleted', moved: '' }[c.did as 'added' | 'deleted' | 'moved'] ?? '';
    if (what) return [el('div', 'si-review-v', what)];
    const rows = c.parts.slice(0, MOST).map((x) => {
      const row = el('div', 'si-review-v');
      if (x.what) row.append(el('span', 'muted', `${x.what}: `));
      row.append(...this.compared(s, x.old, x.now));
      return row;
    });
    if (c.parts.length > MOST) rows.push(el('div', 'si-review-v muted', `and ${count(c.parts.length - MOST, 'more change')}`));
    return rows;
  }
  /** Two versions together: only the words that differ are marked when they are texts that are mostly alike. `beside`: the old one is there to be read already. */
  private compared(s: Shared, old: Said | null, now: Said | null, beside = false): Node[] {
    const plain = (v: Said | null): v is Said => !!v && !v.files && !v.isNote;
    if (plain(old) && plain(now) && old.text.length + now.text.length < 20_000) {
      const [a, b] = [old, now].map((v) => words(runsOf(v))), ops = diff(a.map((w) => w.key), b.map((w) => w.key));
      const same = ops.reduce((n, o) => n + (o === 'eq' ? 1 : 0), 0);
      if (same * 2 >= Math.max(a.length, b.length) && a.length > 3) {
        const out: Node[] = [];
        // (long stretches that are the same are left out)
        const near = ops.map(() => false);
        ops.forEach((o, n) => { if (o !== 'eq') near.fill(true, Math.max(0, n - NEAR), n + NEAR + 1); });
        const isLong = ops.length > 6 * NEAR;
        let i = 0, j = 0, isOut = false;
        for (const [n, o] of ops.entries()) {
          if (isLong && !near[n]) { if (!isOut) out.push(document.createTextNode(' … ')); isOut = true; i++; j++; continue; }
          isOut = false;
          if (o === 'eq') { out.push(this.runNode(s, b[j].run)); i++; j++; } else { const x = el(o); x.append(this.runNode(s, o === 'del' ? a[i++].run : b[j++].run)); out.push(x); }
        }
        return out;
      }
    }
    const put = (tag: 'del' | 'ins', v: Said | null): Node[] => { if (!v) return []; if (v.isNote) return [this.said(s, v)]; const x = el(tag); x.append(this.said(s, v)); return [x]; };
    const l = beside ? [] : put('del', old), r = put('ins', now);
    return l.length && r.length ? [...l, document.createTextNode(' → '), ...r] : [...l, ...r];
  }

  /** A value: a structure drawn, a text with its subscripts, or what is said of it. */
  private said(s: Shared, v: Said): HTMLElement {
    if (v.isNote) return el('span', 'muted', v.text);
    const e = el('span', 'si-review-said');
    if (v.files) {
      const mol = v.files.find(([n]) => /\.mol$/i.test(n)), b = mol && s.live.session.blobs.get(mol[1]), pic = b ? this.host.pictureOf(new TextDecoder().decode(b)) : null;
      if (pic) { const box = el('span', 'si-review-pic'); box.innerHTML = pic; e.append(box); } else e.textContent = v.text;
      return e;
    }
    const long = v.text.length > LONG;
    for (const r of runsOf(long ? { ...v, text: v.text.slice(0, LONG) } : v)) e.append(this.runNode(s, r));
    if (long) { e.append('…'); e.title = v.text.slice(0, 4000); }
    return e;
  }
  private runNode(s: Shared, r: Run): Node {
    if (r.ref !== undefined) return el('b', '', r.ref.startsWith(MENTION) ? this.host.idOf(s.p, r.ref.slice(MENTION.length)) ?? '…' : '[…]');
    let n: Node = document.createTextNode(r.text);
    const wrap = (t: 'b' | 'i' | 'u' | 'sub' | 'sup'): void => { const x = el(t); x.append(n); n = x; };
    if (r.valign === 'sub') wrap('sub'); else if (r.valign === 'super') wrap('sup');
    if (r.italic) wrap('i');
    if (r.bold) wrap('b');
    if (r.underline) wrap('u');
    return n;
  }

  // ---------------------------------------------------------------- the page

  /** The bar beside each field that has something to review, and under it who changed it to what. */
  private paintPage(s: Shared, page: HTMLElement, owner: string, isFixed: boolean): void {
    for (const e of page.querySelectorAll('.si-review-mark, .si-review-strip')) e.remove();
    for (const e of page.querySelectorAll('.si-review-c, .si-review-u')) e.classList.remove('si-review-c', 'si-review-u');
    if (this.display === 'none') return;
    const sheet = page.querySelector<HTMLElement>('.si-sheet'), strip: HTMLElement[] = [];
    if (!sheet) return;
    for (const c of s.open) {
      if ((this.host.orderOf(s.p, c.owner) < 0 ? '' : c.owner) !== owner) continue;
      const row = c.field ? (c.field === 'structure' ? sheet.querySelector<HTMLElement>('.si-cpd-head') : [...sheet.querySelectorAll<HTMLElement>('.si-field')].find((x) => x.dataset.key === c.field)) : undefined;
      row?.classList.add(c.type === 'conflict' ? 'si-review-c' : 'si-review-u');
      if (this.display !== 'all') continue;
      const m = el('div', 'si-review-mark');
      m.dataset.card = c.id;
      m.style.setProperty('--who', authorColour(c.by));
      m.classList.toggle('on', c.id === s.current);
      const said = el('span', 'si-review-what');
      const isOwn = !!row && !c.what.startsWith('Comment');
      if (!isOwn) said.append(el('b', '', c.owner === owner ? c.what : `${c.name} ▸ ${c.what}`), ' ');
      const [x] = c.type === 'update' ? c.parts : [];
      if (c.type === 'conflict') said.append(...(c.kind === 'check' ? [this.said(s, c.here)] : this.compared(s, c.here, c.other, true)));
      else if (isOwn && c.parts.length === 1 && x.old && x.now) { const old = x.old.isNote || x.old.files ? this.said(s, x.old) : el('del'); if (!old.childNodes.length) old.append(this.said(s, x.old)); if (x.old.isNote) old.textContent = x.old.text.charAt(0).toLowerCase() + x.old.text.slice(1); said.append('was ', old); } else said.append(...this.changes(s, c));
      for (const r of c.remarks) said.append(remark(r));
      m.append(el('span', 'si-review-who', c.by || 'You'), said, this.buttons(s, c, isFixed, false));
      m.addEventListener('focusin', () => { s.current = c.id; });
      if (!row) strip.push(m); else if (row.classList.contains('si-cpd-head')) row.append(m); else row.querySelector('.si-fbody')?.append(m);
    }
    if (strip.length) { const card = el('div', 'si-card si-review-strip'); card.append(...strip); sheet.prepend(card); }
  }
}

/** The most parts of one change that are shown, and the most of one text. */
const MOST = 8, LONG = 600;
/** How many words of what stayed the same show around a change in a long text, and how many cards are made at once. */
const NEAR = 20, CARDS = 60;

function remark(r: Remark): HTMLElement { const e = el('div', 'si-review-note'); e.append(el('b', '', `${r.by || 'Someone'}: `), r.text); return e; }

/** "Today, 2:14 PM", "Yesterday, 4:30 PM", "December 18, 11:05 AM" */
export function whenText(at: string, now = new Date()): string {
  const d = new Date(at);
  if (!at || Number.isNaN(d.getTime())) return '';
  const day = (x: Date): number => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), ago = Math.round((day(now) - day(d)) / 86400e3);
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return `${ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) })}, ${time}`;
}

const runsOf = (v: Said): Run[] => (v.markup ? parseMarkup(v.text).flatMap((p, i) => (i ? [{ text: ' ' }, ...p.runs] : p.runs)) : [{ text: v.text }]);
/** Texts in words, each with its look. */
function words(runs: readonly Run[]): { key: string; run: Run }[] {
  return runs.flatMap((r) => (r.ref !== undefined ? [{ key: `@${r.ref}`, run: r }] : (r.text.match(/\s+|[^\s]+/g) ?? []).map((t) => ({ key: `${t}|${r.bold ? 'b' : ''}${r.italic ? 'i' : ''}${r.valign ?? ''}`, run: { ...r, text: t } }))));
}
