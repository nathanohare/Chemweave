import { sameFile, type FileRef } from '../io/files';
import { samePath } from '../io/same-path';
import { ANSWER_MS } from './store';

/**
 * Every save goes through here: one place that decides what may write to a file, and whose tab a
 * save that ends (in time, late, or never) still changes.
 *
 * A write that a drive doesn't answer can't be stopped, only no longer waited for, and it may land
 * later. So two things are kept apart: the file, which is held until its write has really ended
 * (no two writes to one file at a time), and the tab, which a save changes only while nothing newer
 * asked for has given it its file, and it is still open.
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
  /** Ended, but the tab is closed, or has its file from a save asked for later. */
  | 'passed over';

export interface Save<W, R> {
  /** Whose save it is (a tab). */
  owner: object;
  ref: FileRef;
  /** When it was asked for (`turn()`), when that was before a Save window was open. */
  turn?: number;
  /** What comes before the write, with the file held: checks, questions, making the data. Null writes nothing. Its own reads of a drive have limits. */
  prepare: (now: { isCurrent: () => boolean }) => Promise<W | null> | W | null;
  /** The write itself: the one step that may never end. */
  write: (what: W) => Promise<R>;
  /** What the tab takes from it. After a wait of its own it looks at `isCurrent` again. */
  apply: (got: R, how: { isLate: boolean; isCurrent: () => boolean }) => Promise<void> | void;
  /** It failed, and the tab still counts on it. */
  failed: (e: unknown, how: { isLate: boolean }) => Promise<void> | void;
  /** How long the write may take before it is no longer waited for. */
  ms?: number;
}

interface Held { ref: FileRef; owner: object; turn: number; state: 'preparing' | 'writing' | 'late'; over: Promise<void>; slow: Promise<void> }

export class Saves {
  private turns = 0;
  private files: Held[] = [];
  /** The latest turn whose file each tab has, or that it gave up on (closed, a copy made of it). */
  private settled = new WeakMap<object, number>();
  private closed = new WeakSet<object>();
  private heirs = new WeakMap<object, object>();
  /** (whether two of a browser's handles are one file takes a wait: asked one save after another, so that no two take a file at once) */
  private taking: Promise<unknown> = Promise.resolve();

  /** The place of a save in the order they were asked for: the one asked for last decides a tab's file. */
  turn(): number { return ++this.turns; }

  /** The tab closed, or its file is no longer its own (Work on a Copy): what is still being written for it changes it no more. */
  letGo(owner: object, isClosed = false): void {
    this.settled.set(owner, this.turns);
    if (isClosed) this.closed.add(owner);
  }

  /** Another window of the same document takes over from a tab. */
  handOver(from: object, to: object): void {
    if (from === to || this.now(to) === from) return;
    this.heirs.set(from, to);
    this.settled.set(to, Math.max(this.settled.get(from) ?? 0, this.settled.get(to) ?? 0));
  }

  /** The tab that has `owner`'s document now. */
  now(owner: object): object {
    let at = owner;
    for (let next = this.heirs.get(at); next; next = this.heirs.get(at)) at = next; // bounded: handOver makes no ring
    return at;
  }

  /** Whether a file is being written (or a save of it is being made ready). `isSame` compares two of a browser's handles where that is known. */
  isWriting(ref: FileRef): boolean { return this.files.some((f) => isOne(f.ref, ref) && f.state !== 'preparing'); }
  /** Whether a write to a file has not ended in time. */
  isLate(ref: FileRef): boolean { return this.files.some((f) => isOne(f.ref, ref) && f.state === 'late'); }
  /** Whether a save of the tab is under way; with `late`, one that didn't end in time counts too. */
  isSaving(owner: object, late = true): boolean { return this.files.some((f) => this.now(f.owner) === this.now(owner) && (late || f.state !== 'late')); }

  /** Wait for the writes under way (of `owners` only), no longer than `ms`: the tabs whose write has not ended. One that is late already isn't waited for. */
  async finish(ms: number, owners?: readonly object[]): Promise<object[]> {
    const of = this.files.filter((f) => !owners || owners.some((o) => this.now(o) === this.now(f.owner)));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const end = new Promise<void>((r) => { timer = setTimeout(r, ms); });
    try { await Promise.race([Promise.all(of.map((f) => Promise.race([f.over, f.slow]))), end]); } finally { clearTimeout(timer); }
    return [...new Set(of.filter((f) => this.files.includes(f)).map((f) => this.now(f.owner)))];
  }

  async save<W, R>(s: Save<W, R>): Promise<SaveEnd> {
    const turn = s.turn ?? this.turn();
    const isCurrent = (): boolean => { const o = this.now(s.owner); return !this.closed.has(o) && turn > (this.settled.get(o) ?? 0); };
    const taken = await this.take(s, turn);
    if (!taken) return 'busy';
    const { held, release, slow } = taken;
    let what: W | null;
    // (what fails here has written nothing)
    try {
      what = isCurrent() ? await s.prepare({ isCurrent }) : null;
    } catch (e) {
      release();
      if (!isCurrent()) return 'passed over';
      await s.failed(e, { isLate: false });
      return 'failed';
    }
    if (what === null || !isCurrent()) { release(); return 'stopped'; }
    held.state = 'writing';
    const isLate = (): boolean => held.state === 'late';
    const ended = (async (): Promise<SaveEnd> => {
      try {
        const got = await s.write(what);
        if (!isCurrent()) return 'passed over';
        this.settled.set(this.now(s.owner), turn);
        // (from here on only a later one, or closing, takes the tab from it)
        await s.apply(got, { isLate: isLate(), isCurrent: () => { const o = this.now(s.owner); return !this.closed.has(o) && this.settled.get(o) === turn; } });
        return 'saved';
      } catch (e) {
        const o = this.now(s.owner);
        if (this.closed.has(o) || turn < (this.settled.get(o) ?? 0)) return 'passed over';
        await s.failed(e, { isLate: isLate() });
        return 'failed';
      } finally { release(); }
    })();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<'late'>((r) => { timer = setTimeout(() => { held.state = 'late'; slow(); r('late'); }, s.ms ?? ANSWER_MS); });
    // (what it says of itself later is said by apply and failed)
    ended.catch(() => {});
    try { return await Promise.race([ended, late]); } finally { clearTimeout(timer); }
  }

  /** Hold the file for a save, once what holds it has ended; null when that doesn't end in time. */
  private async take(s: { owner: object; ref: FileRef }, turn: number): Promise<{ held: Held; release: () => void; slow: () => void } | null> {
    const mine = this.taking.then(async () => {
      const before: Held[] = [];
      for (const f of this.files) if (isOne(f.ref, s.ref) || (f.ref.kind === 'handle' && s.ref.kind === 'handle' && await sameFile(f.ref.handle, s.ref.handle))) before.push(f);
      if (before.some((f) => f.state === 'late' && this.files.includes(f))) return null;
      let over = (): void => {}, slow = (): void => {};
      const held: Held = { ref: s.ref, owner: s.owner, turn, state: 'preparing', over: new Promise((r) => { over = r; }), slow: new Promise((r) => { slow = r; }) };
      this.files.push(held);
      return { held, before, slow, release: () => { this.files = this.files.filter((f) => f !== held); over(); } };
    });
    this.taking = mine.catch(() => {});
    const got = await mine;
    if (!got) return null;
    // (each before it, in the order they came)
    for (const f of got.before) {
      await Promise.race([f.over, f.slow]);
      if (this.files.includes(f)) { got.release(); return null; }
    }
    return got;
  }
}

/** Whether two places are one file, as far as can be told at once. */
function isOne(a: FileRef, b: FileRef): boolean {
  if (a.kind === 'path' && b.kind === 'path') return samePath(a.path, b.path);
  if (a.kind === 'handle' && b.kind === 'handle') return a.handle === b.handle;
  if (a.kind === 'embedded' && b.kind === 'embedded') return a.id === b.id;
  return false;
}
