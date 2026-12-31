import { sameFile, type FileHandle, type FileRef } from '../io/files';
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
  /** What comes before the write, with the file held: checks, questions, making the data. Null writes nothing. Its own reads of a drive have limits. */
  prepare: (now: { ref: FileRef; isCurrent: () => boolean }) => Promise<W | null> | W | null;
  /** The write itself: the one step that may never end. */
  write: (what: W, ref: FileRef) => Promise<R>;
  /** What the tab takes from it. After a wait of its own (which has a limit) it looks at `isCurrent` again (and `isGivenUp`: which of the two it was). */
  apply: (got: R, how: { isLate: boolean; isCurrent: () => boolean; isGivenUp: () => boolean }) => Promise<void> | void;
  /** It failed: always said to the person who asked for it. Without `isCurrent` the tab doesn't count on it any more. */
  failed: (e: unknown, how: { isLate: boolean; isCurrent: boolean }) => Promise<void> | void;
  /** It was written, but changes the tab no more: `isGivenUp`, the tab gave the file up; else a later save gave it another. */
  passed?: (how: { isLate: boolean; isGivenUp: boolean }) => void;
  /** The file is let go of, whatever came of the save (not called for one that never had it). */
  over?: () => void;
  /** How long the write may take before it is no longer waited for. */
  ms?: number;
}

interface Going { owner: object; ref?: FileRef; /** The file it waits for, not held yet. */ next?: FileRef; turn: number; /** The tab gave its file up meanwhile. */ isGivenUp?: boolean; state: 'waiting' | 'preparing' | 'writing' | 'late'; /** Resolves when it has ended, however long that takes. */ over: Promise<void>; /** Resolves when it is no longer waited for. */ slow: Promise<void> }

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
  /** The tab's saves under way: one that didn't end in time only while the tab may yet have its file from it. */
  private under(owner: object): Going[] { return this.of(owner).filter((g) => g.state !== 'late' || this.isCurrent(g)); }
  /** Whether a save of the tab is under way, its questions and one that didn't end in time included. */
  isSaving(owner: object): boolean { return this.under(owner).length > 0; }
  /** The end of a save of the tab under way; null when there is none. */
  end(owner: object): Promise<void> | null { return this.under(owner)[0]?.over ?? null; }
  /** The file the tab gets when a save that didn't end in time lands. */
  awaited(owner: object): FileRef | undefined { return this.of(owner).filter((g) => g.state === 'late' && this.isCurrent(g)).pop()?.ref; }

  /**
   * Wait for the saves under way (of `owner` only), those begun meanwhile too, no longer than `ms`. One that is late
   * already isn't waited for, nor one in `skip`, which gets those that were not over in time: a second round doesn't wait for them again.
   */
  async finish(ms: number, owner?: object, skip = new Set<object>()): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined, isOver = false;
    const end = new Promise<void>((r) => { timer = setTimeout(() => { isOver = true; r(); }, ms); });
    const left = (): Going[] => (owner ? this.of(owner) : this.going).filter((g) => g.state !== 'late' && !skip.has(g));
    try { for (let all = left(); all.length && !isOver; all = left()) await Promise.race([Promise.all(all.map((g) => Promise.race([g.over, g.slow]))), end]); } finally { clearTimeout(timer); }
    if (isOver) for (const g of left()) skip.add(g);
  }

  private isCurrent(g: Going): boolean {
    return !g.isGivenUp && g.turn > (this.settled.get(this.now(g.owner)) ?? 0);
  }

  async save<W, R>(s: Save<W, R>): Promise<SaveEnd> {
    let over = (): void => {}, slow = (): void => {};
    const mine: Going = { owner: s.owner, turn: 0, state: 'waiting', over: new Promise((r) => { over = r; }), slow: new Promise((r) => { slow = r; }) };
    // (one save of a tab at a time, in the order they were asked for: an earlier one ending last would put older contents back)
    const before = this.of(s.owner);
    this.going.push(mine);
    const release = (): void => {
      if (!this.going.includes(mine)) return;
      this.going = this.going.filter((g) => g !== mine);
      try { if (mine.state !== 'waiting') s.over?.(); } finally { over(); }
    };
    const isCurrent = (): boolean => this.isCurrent(mine);
    let what: W | null, ref: FileRef | null;
    // (what fails here has written nothing)
    try {
      for (const g of before) await Promise.race([g.over, g.slow]);
      mine.turn = ++this.turns;
      ref = typeof s.ref === 'function' ? s.ref() : s.ref;
      if (!ref) { release(); return 'stopped'; }
      if (!(await this.take(mine, ref))) { release(); return 'busy'; }
      mine.state = 'preparing';
      what = isCurrent() ? await s.prepare({ ref, isCurrent }) : null;
    } catch (e) {
      release();
      await s.failed(e, { isLate: false, isCurrent: isCurrent() });
      return 'failed';
    }
    if (what === null || !isCurrent()) { release(); return 'stopped'; }
    mine.state = 'writing';
    const isLate = (): boolean => mine.state === 'late';
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<'late'>((r) => { timer = setTimeout(() => { mine.state = 'late'; slow(); r('late'); }, s.ms ?? ANSWER_MS); });
    const ended = (async (): Promise<SaveEnd> => {
      try {
        // (only the write is timed: what the tab takes from it has limits of its own)
        const got = await s.write(what, ref).finally(() => clearTimeout(timer));
        const isGivenUp = (): boolean => !!mine.isGivenUp;
        if (!isCurrent()) { s.passed?.({ isLate: isLate(), isGivenUp: isGivenUp() }); return 'passed over'; }
        this.settled.set(this.now(s.owner), mine.turn);
        // (from here on only a later one, or giving the file up, takes the tab from it)
        await s.apply(got, { isLate: isLate(), isGivenUp, isCurrent: () => !isGivenUp() && this.settled.get(this.now(s.owner)) === mine.turn });
        return 'saved';
      } catch (e) {
        await s.failed(e, { isLate: isLate(), isCurrent: isCurrent() || (!mine.isGivenUp && this.settled.get(this.now(s.owner)) === mine.turn) });
        return 'failed';
      } finally { release(); }
    })();
    // (what comes of it later is said by apply and failed)
    ended.catch(() => {});
    return Promise.race([ended, late]);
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
      await Promise.race([g.over, g.slow]);
      if (this.going.includes(g)) return false;
    }
    return true;
  }
}

/** How long the browser has to say whether two of its handles are one file: every save waits for it. */
const SAME_MS = 3000;
/** Whether two handles are one file. No answer in time: they may be if their names are the same, and are then taken as one, as a write to one file while another goes on could put older work over newer. */
async function maybeSame(a: FileHandle, b: FileHandle): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([sameFile(a, b), new Promise<boolean>((r) => { timer = setTimeout(() => r(a.name.toLowerCase() === b.name.toLowerCase()), SAME_MS); })]); } finally { clearTimeout(timer); }
}

/** Whether two places are one file, as far as can be told at once. */
function isOne(a: FileRef, b: FileRef): boolean {
  if (a.kind === 'path' && b.kind === 'path') return samePath(a.path, b.path);
  if (a.kind === 'handle' && b.kind === 'handle') return a.handle === b.handle;
  if (a.kind === 'embedded' && b.kind === 'embedded') return a.id === b.id;
  return false;
}
