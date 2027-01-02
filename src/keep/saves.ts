import { type FileHandle, type FileRef } from '../io/files';
import { samePath } from '../io/same-path';
import { ANSWER_MS } from './store';

/**
 * Every save goes through here: one place that decides what may write to a file, and whose tab a
 * save that ends (in time, late, or never) still changes.
 *
 * A write that a drive doesn't answer can't be stopped, only no longer waited for, and it may land
 * later. So two things are kept apart: the file, which is held until its write has really ended
 * (no two writes to one file at a time), and the tab, which a save changes only while nothing newer
 * asked for has given it its file, and it has not given up the one written.
 */
export type SaveEnd =
  /** Written, and the tab has it. */
  | 'saved'
  /** `prepare` said not to write. */
  | 'stopped'
  /** An earlier save to the same file has not ended: nothing was written. */
  | 'busy'
  /** Not ended in time: it goes on, and changes the tab when it lands if nothing newer did. */
  | 'late'
  | 'failed'
  /** Written, but the tab gave that file up meanwhile, or has its file from a save asked for later. */
  | 'passed over';

export interface Save<W, R> {
  /** Whose save it is (a tab). */
  owner: object;
  /** The file, or what tells it once the tab's earlier saves are over (they may give it another); null then writes nothing. */
  ref: FileRef | (() => FileRef | null);
  /** What comes before the write, with the file held: checks, questions, making the data. Null writes nothing. What it asks of a drive goes through `drive`, which times it as the write is (a question isn't timed). */
  prepare: (now: { ref: FileRef; isCurrent: () => boolean; drive: <T>(work: Promise<T>) => Promise<T> }) => Promise<W | null> | W | null;
  /** The write itself: the one step that may never end. */
  write: (what: W, ref: FileRef) => Promise<R>;
  /** What the tab takes from it. After a wait of its own (which has a limit) it looks at `isCurrent` again (and `isGivenUp`: which of the two it was). */
  apply: (got: R, how: { isLate: boolean; isCurrent: () => boolean; isGivenUp: () => boolean }) => Promise<void> | void;
  /** It failed: always said to the person who asked for it. Without `isCurrent` the tab doesn't count on it any more. */
  failed: (e: unknown, how: { isLate: boolean; isCurrent: boolean }) => Promise<void> | void;
  /** It was written, but changes the tab no more: `isGivenUp`, the tab gave the file up; else a later save gave it another. */
  passed?: (how: { isLate: boolean; isGivenUp: boolean }) => void;
  /** It leaves the tab with the file it has (a copy, a look at the file): the tab's other saves are not passed over for it. */
  isAside?: boolean;
  /** The file is let go of, whatever came of the save (not called for one that never had it). */
  over?: () => void;
  /** How long the write, or one wait in `prepare`, may take before it is no longer waited for. */
  ms?: number;
}

interface Going { owner: object; isAside: boolean; ref?: FileRef; /** The file it waits for, not held yet. */ next?: FileRef; turn: number; /** The tab gave its file up meanwhile. */ isGivenUp?: boolean; state: 'waiting' | 'preparing' | 'writing' | 'late' | /** Written after it was late: the tab is taking it. */ 'landed'; /** Its `prepare` is not over yet. */ isChoosing?: boolean; /** Resolves once it is, or the save is. */ chosen: Promise<void>; /** Resolves when it has ended, however long that takes. */ over: Promise<void>; /** Resolves when it is no longer waited for. */ slow: Promise<void> }

export class Saves {
  private turns = 0;
  /** Every save not over yet, in the order they were asked for. */
  private going: Going[] = [];
  /** The latest turn whose file each tab has. */
  private settled = new WeakMap<object, number>();
  private heirs = new WeakMap<object, object>();
  /** (whether two of a browser's handles are one file takes a wait: asked one save after another, so that no two take a file at once) */
  private taking: Promise<unknown> = Promise.resolve();

  /** The file `ref` is no longer the tab's (Work on a Copy): what is still being written to it changes the tab no more. Its saves to other files go on. */
  letGo(owner: object, ref: FileRef): void {
    for (const g of this.of(owner)) { const its = g.ref ?? g.next; if (its && (its === ref || isOne(its, ref))) g.isGivenUp = true; }
  }

  /** Another window of the same document takes over from a tab. */
  handOver(from: object, to: object): void {
    if (this.now(to) === from) return;
    this.heirs.set(from, to);
    this.settled.set(to, Math.max(this.settled.get(from) ?? 0, this.settled.get(to) ?? 0));
  }

  /** The tab that has `owner`'s document now. */
  private now(owner: object): object {
    let at = owner;
    for (let next = this.heirs.get(at); next; next = this.heirs.get(at)) at = next; // bounded: handOver makes no ring
    return at;
  }

  private of(owner: object): Going[] { return this.going.filter((g) => this.now(g.owner) === this.now(owner)); }

  /** Whether a write to a file has not ended in time. */
  isLate(ref: FileRef): boolean { return this.going.some((g) => g.state === 'late' && isOne(g.ref!, ref)); }
  /** Until every save of the tab has really ended, however long that takes: those that change it no more too. */
  async over(owner: object): Promise<void> {
    for (let all = this.of(owner); all.length; all = this.of(owner)) await all[0].over; // bounded: until none is left
  }
  /** Until no write to a file goes on, however long that takes. */
  async freed(ref: FileRef): Promise<void> {
    for (let g = this.going.find((x) => x.ref && isOne(x.ref, ref)); g; g = this.going.find((x) => x.ref && isOne(x.ref, ref))) await g.over; // bounded: until none is left
  }
  /** The ends of the writes going on to a browser's file, by any tab but `not`: late ones and ones given up too, as they may still land. */
  async writesTo(handle: FileHandle, not?: object): Promise<Promise<void>[]> {
    const out: Promise<void>[] = [];
    for (const g of [...this.going]) if (!(not && this.now(g.owner) === this.now(not)) && g.ref?.kind === 'handle' && await maybeSame(g.ref.handle, handle)) out.push(g.over);
    return out;
  }
  /** Whether something of the tab's, a copy or a look too, still waits for a drive that didn't answer in time. */
  hasLate(owner: object): boolean { return this.of(owner).some((g) => g.state === 'late'); }
  /** What is asked for last counts: saves of the tab that didn't end in time, to files other than these, change it no more. */
  giveUp(owner: object, but: FileRef[]): void {
    for (const g of this.of(owner)) if (this.isAwaited(g) && !but.some((x) => isOne(g.ref!, x))) g.isGivenUp = true;
  }
  /** `g` over, or no longer waited for; one that landed after that is waited for again: the tab is just taking its file from it. */
  private async ended(g: Going): Promise<void> {
    await Promise.race([g.over, g.slow]);
    if (g.state === 'landed') await g.over;
  }
  /** Whether the tab may yet have its file from a save that didn't end in time. */
  private isAwaited(g: Going): boolean { return g.state === 'late' && !g.isAside && this.isCurrent(g); }
  /** The tab's saves under way: one that didn't end in time only while the tab may yet have its file from it. */
  private under(owner: object): Going[] { return this.of(owner).filter((g) => g.state !== 'late' || this.isAwaited(g)); }
  /** Whether a save of the tab is under way, its questions and one that didn't end in time included. */
  isSaving(owner: object): boolean { return this.under(owner).length > 0; }
  /** The end of a save of the tab under way; null when there is none. */
  end(owner: object): Promise<void> | null { return this.under(owner)[0]?.over ?? null; }
  /** The file the tab gets when a save that didn't end in time lands. */
  awaited(owner: object): FileRef | undefined { return this.of(owner).filter((g) => this.isAwaited(g)).pop()?.ref; }

  /**
   * Wait for the saves under way (of `owner` only), those begun meanwhile too, no longer than `ms`. One that is late
   * already isn't waited for, nor one in `skip`, which gets those that were not over in time: a second round doesn't wait for them again.
   */
  async finish(ms: number, owner?: object, skip = new Set<object>()): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined, isOver = false;
    const end = new Promise<void>((r) => { timer = setTimeout(() => { isOver = true; r(); }, ms); });
    const left = (): Going[] => (owner ? this.of(owner) : this.going).filter((g) => g.state !== 'late' && !skip.has(g));
    try { for (let all = left(); all.length && !isOver; all = left()) await Promise.race([Promise.all(all.map((g) => this.ended(g))), end]); } finally { clearTimeout(timer); }
    if (isOver) for (const g of left()) skip.add(g);
  }

  /** A later save of the tab's own whose `prepare` is not over. */
  private choosing(than: Going): Going | undefined { return this.of(than.owner).find((g) => g.isChoosing && g.state !== 'late' && !g.isAside && g.turn > than.turn); }

  private isCurrent(g: Going): boolean {
    return g.isAside || !g.isGivenUp && g.turn > (this.settled.get(this.now(g.owner)) ?? 0);
  }

  async save<W, R>(s: Save<W, R>): Promise<SaveEnd> {
    let over = (): void => {}, slow = (): void => {}, late = (): void => {}, chosen = (): void => {};
    const mine: Going = { owner: s.owner, isAside: !!s.isAside, turn: 0, state: 'waiting', over: new Promise((r) => { over = r; }), slow: new Promise((r) => { slow = r; }), chosen: new Promise((r) => { chosen = r; }) };
    // (one save of a tab at a time, in the order they were asked for: an earlier one ending last would put older contents back)
    const before = this.of(s.owner);
    this.going.push(mine);
    const release = (): void => {
      if (!this.going.includes(mine)) return;
      this.going = this.going.filter((g) => g !== mine);
      mine.isChoosing = false;
      chosen();
      try { if (mine.state !== 'waiting') s.over?.(); } finally { over(); }
    };
    const isCurrent = (): boolean => this.isCurrent(mine), isLate = (): boolean => mine.state === 'late', isGivenUp = (): boolean => !!mine.isGivenUp;
    const isLateNow = new Promise<'late'>((r) => { late = () => { mine.state = 'late'; slow(); r('late'); }; });
    /** Only what a drive is asked for is timed; what goes on too long is no longer waited for, but goes on. */
    const drive = <T>(work: Promise<T>): Promise<T> => {
      const timer = setTimeout(late, s.ms ?? ANSWER_MS);
      return work.finally(() => clearTimeout(timer));
    };
    const ended = (async (): Promise<SaveEnd> => {
      let what: W | null, ref: FileRef | null;
      // (what fails here has written nothing)
      try {
        for (const g of before) await this.ended(g);
        // (one of them may have landed while a later one was waited for)
        for (let g = before.find((x) => x.state === 'landed' && this.going.includes(x)); g; g = before.find((x) => x.state === 'landed' && this.going.includes(x))) await g.over; // bounded: each is over once
        mine.turn = ++this.turns;
        mine.isChoosing = true;
        ref = typeof s.ref === 'function' ? s.ref() : s.ref;
        if (!ref) { release(); return 'stopped'; }
        if (!(await this.take(mine, ref))) { release(); return 'busy'; }
        mine.state = 'preparing';
        what = isCurrent() ? await s.prepare({ ref, isCurrent, drive }) : null;
        // (an earlier one landed while this waited too long: the tab takes that first)
        if (isLate()) for (const g of before) if (g.state === 'landed') await g.over;
      } catch (e) {
        release();
        await s.failed(e, { isLate: isLate(), isCurrent: isCurrent() });
        return 'failed';
      }
      if (what === null || !isCurrent()) { release(); return 'stopped'; }
      mine.isChoosing = false;
      chosen();
      if (!isLate()) mine.state = 'writing';
      /** Whether the tab still has its file from this save: only a later one, or giving the file up, takes it away. */
      const isIts = (): boolean => mine.isAside || !isGivenUp() && this.settled.get(this.now(s.owner)) === mine.turn;
      try {
        // (what the tab takes from it has limits of its own)
        const got = await drive(s.write(what, ref));
        // (one that lands late while a later save is still asking or making its data: whether the tab takes this one is
        // that save's to say, as the two would otherwise change the tab side by side; one that waits for its own drive too long says nothing)
        if (isLate() && !mine.isAside) for (let g = this.choosing(mine); g; g = this.choosing(mine)) await Promise.race([g.chosen, g.slow]); // bounded: until no later one is choosing
        if (!isCurrent()) { s.passed?.({ isLate: isLate(), isGivenUp: isGivenUp() }); return 'passed over'; }
        const wasLate = isLate();
        if (wasLate) mine.state = 'landed';
        if (!mine.isAside) this.settled.set(this.now(s.owner), mine.turn);
        await s.apply(got, { isLate: wasLate, isGivenUp, isCurrent: isIts });
        return 'saved';
      } catch (e) {
        await s.failed(e, { isLate: isLate() || mine.state === 'landed', isCurrent: isCurrent() || isIts() });
        return 'failed';
      } finally { release(); }
    })();
    // (what comes of it later is said by apply and failed)
    ended.catch(() => {});
    return Promise.race([ended, isLateNow]);
  }

  /** Hold the file for a save, once what holds it has ended; false when that doesn't end in time. */
  private async take(mine: Going, ref: FileRef): Promise<boolean> {
    mine.next = ref;
    const asked = this.taking.then(async () => {
      const before: Going[] = [];
      for (const g of [...this.going]) if (g.ref && (isOne(g.ref, ref) || (g.ref.kind === 'handle' && ref.kind === 'handle' && await maybeSame(g.ref.handle, ref.handle)))) before.push(g);
      mine.ref = ref;
      return before;
    });
    this.taking = asked.catch(() => {});
    // (each before it, in the order they came)
    for (const g of await asked) {
      await this.ended(g);
      if (this.going.includes(g)) return false;
    }
    return true;
  }
}

/** How long the browser has to say whether two of its handles are one file: every save waits for it. */
const SAME_MS = 3000;
/** Whether two handles are one file. No answer in time: they may be if their names are the same, and are then taken as one, as a write to one file while another goes on could put older work over newer. `isSure`: only where the browser says that they are, for what would be lost if they were not (whose file it is). */
export async function maybeSame(a: FileHandle, b: FileHandle, isSure = false): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const named = () => !isSure && a.name.toLowerCase() === b.name.toLowerCase();
  // (a browser that can't tell, by throwing or by not asking itself, is no answer either: sameFile
  // takes that for "not the same", which is the wrong side to err on where a save is waiting)
  const asked = async (): Promise<boolean> => {
    if (a === b) return true;
    if (!a.isSameEntry) return named();
    try { return await a.isSameEntry(b); } catch { return named(); }
  };
  try { return await Promise.race([asked(), new Promise<boolean>((r) => { timer = setTimeout(() => r(named()), SAME_MS); })]); } finally { clearTimeout(timer); }
}

/** Whether two places are one file, as far as can be told at once. */
function isOne(a: FileRef, b: FileRef): boolean {
  if (a.kind === 'path' && b.kind === 'path') return samePath(a.path, b.path);
  if (a.kind === 'handle' && b.kind === 'handle') return a.handle === b.handle;
  if (a.kind === 'embedded' && b.kind === 'embedded') return a.id === b.id;
  return false;
}
