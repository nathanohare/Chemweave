// Recovery copies: every few minutes (File > Versions and Recovery > AutoSave and Recovery Options) each open tab with
// unsaved changes is copied to the app's own folder, with a small list of the tabs (the session's
// manifest) that the app rewrites every half minute while it runs. Closing the app normally
// deletes the copies. If the app stops without closing (a crash, a power cut, Windows restarting
// for updates), the copies stay and the next start offers to reopen them.

import type { KeepStore } from './store';
import { ANSWER_MS, getText, getChecked, inTime, putText, keyPart } from './store';

/** A recovery copy begun: what it is a copy of, whether it is done, and whether its tab needs none any more. */
interface Making { of: string; /** The tab's token as it began, and its name and file, with when that was saved. */ token: number; place: string; copy: ReturnType<Copyable['copy']>; done: boolean; dropped?: boolean }

/** The longest one tab's recovery copy holds up the other tabs'. */
const COPY_MS = 30_000;

/** When a file on disk last changed, and its size (to notice changes made elsewhere). */
export interface FileStamp {
  modified: number;
  size: number;
}

/** A tab, as far as recovery needs it. */
export interface Copyable {
  id: number;
  name: string;
  mode: string;
  /** The file it was opened from or saved to (desktop app), or null when it has never been saved. */
  path: string | null;
  stamp: FileStamp | null;
  dirty: boolean;
  /** Changes whenever the tab's contents change (read when the tab's turn comes to be copied). */
  token: number;
  /** How the tab's own file is written, which its copy (a .cdxml) doesn't say: a molfile as V3000, a .json as Ketcher's (workspace.ts Tab). */
  v3000?: boolean;
  ketJson?: boolean;
  /** A Word file under an RTF or OpenDocument name, which Save doesn't write over in that format (workspace.ts Tab). */
  wordInside?: boolean;
  /** Its own AutoSave switch (left out: it follows the option), and whether AutoSave is holding it off until it is saved by hand. */
  autoSave?: boolean;
  paused?: boolean;
  /** The tab's contents as a file of its own kind (name decides how it reopens). */
  copy(): Promise<{ name: string; data: Uint8Array }>;
  /**
   * What it holds now isn't its own (a Canvas tab whose drawing area holds a structure being drawn
   * for something else): no copy is made now, and its last copy, if any, stays. Read when the tab's
   * turn comes to be copied.
   */
  held?: boolean;
}

export interface CopiedTab {
  id: number;
  name: string;
  mode: string;
  path: string | null;
  stamp: FileStamp | null;
  /** The copy's file in the session's folder. */
  file: string;
  /** When it was copied. */
  copied: number;
  /** As Copyable has them: put back on the tab when it is reopened, so Save writes its file as it was. */
  v3000?: boolean;
  ketJson?: boolean;
  wordInside?: boolean;
  /** As Copyable has them: put back too, so AutoSave doesn't write recovered changes over a file it was off for. */
  autoSave?: boolean;
  paused?: boolean;
}

export interface Session {
  session: string;
  started: number;
  /** Rewritten every half minute while the app runs. */
  beat: number;
  /** The start-up question has been asked about it once (it stays in File > Versions and Recovery > Recover Unsaved Work). */
  offered?: boolean;
  tabs: CopiedTab[];
  /** The lock files it has beside open files (so a later start can take away those a crash left). */
  locks?: string[];
  /** Copies it was deleting when this list was written: one still in its folder was saved or discarded, so it isn't offered. */
  gone?: string[];
  /**
   * It holds a browser lock while it runs (Web Locks): whether it still runs is then told by the
   * lock, which the browser lets go the moment the page closes or reloads, not by its last beat.
   */
  held?: boolean;
  /** It said it was stopping (a reload for a new version), so it is offered at once without locks too. */
  stopped?: boolean;
  /**
   * Its list of tabs couldn't be read, so it was made up from the copies in its folder (names and
   * places are lost; each copy's kind is in its file name): 'none' when it had no list, or one that
   * was read but isn't a list (damaged: a new list is written for it from the copies); 'unreadable'
   * when it has one that couldn't be read just now (never written over: the read may work another
   * time; that it was offered is kept beside it, in offered.json).
   */
  rebuilt?: 'none' | 'unreadable';
  /**
   * Its copies that were offered at a start already, by file, when a copy found since is offered on its
   * own (toOffer). Never written in its list.
   */
  asked?: string[];
}

/** What a start asks about: of a session offered before, only the copies found since. */
export function toOffer(s: Session): Session {
  return s.asked ? { ...s, tabs: s.tabs.filter((t) => !s.asked!.includes(t.file)) } : s;
}

/** A recovery copy's file in a session's folder, as Recovery.copy names it: tab-<id>.<ext>. */
const COPY_FILE = /^tab-(\d+)\.([a-z0-9]+)$/;

/**
 * A session made up from what its folder holds, for one whose list of tabs can't be read: one tab
 * for each copy, named "Recovered 1.cdxml" and so on (its own name and file are in the list), or
 * null when it holds no copies. `taken`: names its other tabs have (a list kept from an earlier
 * start can hold a "Recovered 1" already), which no copy is given again.
 */
export function rebuiltSession(session: string, files: { name: string; modified: number; folder: boolean }[], listThere: boolean, taken: string[] = []): Session | null {
  const copies = files.filter((f) => !f.folder && COPY_FILE.test(f.name)).sort((a, b) => a.modified - b.modified);
  if (!copies.length) return null;
  const stem = (name: string) => name.replace(/\.[^.]*$/, '');
  const used = new Set(taken.map(stem));
  let k = 0;
  const tabs: CopiedTab[] = copies.map((f) => {
    const [, id, ext] = COPY_FILE.exec(f.name)!;
    do k++; while (used.has(`Recovered ${k}`)); // bounded: one step past each name in `used`
    return { id: Number(id), name: `Recovered ${k}.${ext}`, mode: '', path: null, stamp: null, file: f.name, copied: f.modified };
  });
  const last = Math.max(...copies.map((f) => f.modified));
  return { session, started: Math.min(...copies.map((f) => f.modified)), beat: last, tabs, rebuilt: listThere ? 'unreadable' : 'none' };
}

/** How often a running app says it is still running. */
export const BEAT_MS = 30_000;
/** A session that hasn't said so for this long has stopped. */
export const STALE_MS = 4 * BEAT_MS;

const FOLDER = 'recovery';
const MANIFEST = 'session.json';
/** Beside a list that couldn't be read: its copies were offered at a start already (Session.offered). */
const OFFERED = 'offered.json';

export function newSessionId(now = Date.now()): string {
  return now.toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

export function parseSession(text: string | null): Session | null {
  if (!text) return null;
  let r: unknown;
  try { r = JSON.parse(text); } catch { return null; }
  if (!r || typeof r !== 'object') return null;
  const o = r as Record<string, unknown>;
  if (typeof o.session !== 'string' || typeof o.beat !== 'number' || !Array.isArray(o.tabs)) return null;
  const tabs = o.tabs.filter((t): t is CopiedTab => !!t && typeof t === 'object' && typeof (t as CopiedTab).file === 'string' && typeof (t as CopiedTab).name === 'string')
    .map((t) => ({ id: Number(t.id) || 0, name: t.name, mode: String(t.mode ?? ''), path: typeof t.path === 'string' ? t.path : null,
      stamp: t.stamp && typeof t.stamp.modified === 'number' && typeof t.stamp.size === 'number' ? { modified: t.stamp.modified, size: t.stamp.size } : null,
      file: keyPart(t.file), copied: Number(t.copied) || 0, ...flagsOf(t) }));
  const locks = Array.isArray(o.locks) ? o.locks.filter((l): l is string => typeof l === 'string') : [];
  const gone = Array.isArray(o.gone) ? o.gone.filter((f): f is string => typeof f === 'string') : [];
  return { session: o.session, started: typeof o.started === 'number' ? o.started : o.beat, beat: o.beat, offered: o.offered === true, tabs, ...(locks.length ? { locks } : {}), ...(gone.length ? { gone } : {}), ...(o.held === true ? { held: true } : {}), ...(o.stopped === true ? { stopped: true } : {}) };
}

type Flags = Pick<CopiedTab, 'v3000' | 'ketJson' | 'wordInside' | 'autoSave' | 'paused'>;
/** How a tab's file is written and its AutoSave switch (Copyable's flags) as its list keeps them: only those set. */
const flagsOf = (t: Flags): Flags => ({
  ...(t.v3000 === true ? { v3000: true } : {}), ...(t.ketJson === true ? { ketJson: true } : {}), ...(t.wordInside === true ? { wordInside: true } : {}),
  ...(typeof t.autoSave === 'boolean' ? { autoSave: t.autoSave } : {}), ...(t.paused === true ? { paused: true } : {}),
});
const setFlags = (had: CopiedTab, t: Flags): void => {
  delete had.v3000; delete had.ketJson; delete had.wordInside; delete had.autoSave; delete had.paused;
  Object.assign(had, flagsOf(t));
};

/** A session as its list is written (a made-up one's list then holds the names it was given). */
const withoutRebuilt = (s: Session): Session => { const { rebuilt: _, asked: _asked, ...rest } = s; return rest; };

/** A write that took too long, and may end yet (`end`). */
class StillWriting extends Error {
  constructor(why: string, readonly end: Promise<void>) { super(why); }
}

export class Recovery {
  private tabs = new Map<number, CopiedTab>();
  /** Each copied tab's token when it was copied. */
  private tokens = new Map<number, number>();
  /** The tabs reopened from a copy and not saved since: the copy is all there is of their changes, so it stays with recovery copies switched off too. */
  readonly reopened = new Set<number>();
  private locks: string[] = [];
  /** Copies being deleted, or that couldn't be yet, by file; and those the list on disk says so of. */
  private gone = new Set<string>();
  private goneListed: ReadonlySet<string> = new Set();
  /** The tabs the last round of copies couldn't copy, and why (Keeper tells the person). */
  failed: ReadonlyMap<number, unknown> = new Map();
  readonly started: number;
  private busy: Promise<unknown> = Promise.resolve();
  /**
   * Only one copy of the app can run at a time (the desktop app), so every other session has
   * stopped, however lately it wrote: ended from Task Manager and started again straight away.
   */
  oneCopy = false;
  /**
   * The sessions whose browser locks are held now (the web version, where the browser has Web
   * Locks), or null when that can't be told. A session that says it holds one and doesn't has
   * stopped, however lately it beat: the page was reloaded or closed a moment ago.
   */
  heldNow: (() => Promise<Set<string> | null>) | null = null;
  /** This session holds its browser lock (written in its list, so other sessions go by the lock). */
  holdsLock = false;
  /** The next list written says this session is stopping (only that one: a later beat takes it back). */
  private stopping = false;

  constructor(private store: KeepStore, readonly session = newSessionId(), private now: () => number = Date.now) {
    this.started = now();
  }

  private key(file: string): string {
    return `${FOLDER}/${keyPart(this.session)}/${file}`;
  }

  /** The writes and deletes that took too long and are still under way, by key. */
  private stuck = new Set<string>();

  /**
   * One change to the store, waited for no longer than ANSWER_MS: one that never ends must not hold up
   * every later copy. Until it ends, nothing more is asked for under its key (each would only wait
   * behind it, a copy of a whole tab with it).
   */
  private async change(key: string, f: () => Promise<void>): Promise<void> {
    const why = 'the place recovery copies are kept in does not answer';
    if (this.stuck.has(key)) throw new Error(why);
    const p = f();
    let over = false;
    const done = () => { over = true; this.stuck.delete(key); };
    p.then(done, done);
    try { await inTime(p, ANSWER_MS, why); } catch (e) {
      if (over) throw e;
      this.stuck.add(key);
      throw new StillWriting(why, p);
    }
  }

  private put(key: string, data: Uint8Array): Promise<void> {
    return this.change(key, () => this.store.put(key, data));
  }

  private remove(key: string): Promise<void> {
    return this.change(key, () => this.store.remove(key));
  }

  /** One thing at a time, so a slow copy and a beat never write the manifest out of order. */
  private serial<T>(f: () => Promise<T>): Promise<T> {
    const p = this.busy.then(f, f);
    this.busy = p.catch(() => {});
    return p;
  }

  /**
   * Copy the tabs with unsaved changes that changed since they were last copied, and delete the
   * copies of tabs that are saved or closed. Returns how many were copied.
   */
  copy(tabs: Copyable[]): Promise<number> {
    return this.serial(async () => {
      let n = 0;
      const live = new Set<number>();
      // one tab that can't be copied doesn't stop the others (its last copy, if any, stays)
      const failed = new Map<number, unknown>(), held = new Map<number, unknown>();
      for (const t of tabs) {
        if (!t.dirty) continue;
        live.add(t.id);
        // (read now, just before it is copied; what it holds when the copy starts is what the copy is of)
        // (one that couldn't be copied before still couldn't)
        if (t.held) { if (this.failed.has(t.id)) held.set(t.id, this.failed.get(t.id)); continue; }
        const token = t.token;
        const had = this.tabs.get(t.id);
        if (had && this.tokens.get(t.id) === token) {
          // unchanged, but its name or file may have been changed by Save As
          Object.assign(had, { name: t.name, path: t.path, stamp: t.stamp, mode: t.mode });
          setFlags(had, t);
          continue;
        }
        // (its name, file and how it is written, read together as the copy starts: a Save As while it is
        // made records the new name only with the next copy, of what the tab then holds)
        const meta = { name: t.name, mode: t.mode, path: t.path, stamp: t.stamp, ...flagsOf(t) };
        try {
          const { c, of } = await this.made(t, token);
          // (saved while its copy was waited for: it needs none)
          if (!t.dirty) { live.delete(t.id); continue; }
          const ext = /\.([A-Za-z0-9]+)$/.exec(c.name)?.[1] ?? 'bin';
          const file = `tab-${t.id}.${ext.toLowerCase()}`;
          const kept = async () => {
            if (had && had.file !== file) await this.remove(this.key(had.file)).catch(() => {});
            this.tabs.set(t.id, { id: t.id, ...meta, file, copied: this.now() });
            // (one made before its last changes: the next round copies it again)
            this.tokens.set(t.id, of);
          };
          try { await this.putCopy(file, c.data); } catch (e) {
            // (a slow disk rather than a dead one: once it is written after all, it is the tab's copy, unless
            // the tab was saved (even if changed again), closed or given another file meanwhile)
            if (e instanceof StillWriting) void e.end.then(() => this.serial(async () => {
              if (!t.dirty || !this.awaited.has(t.id) || t.name !== meta.name || t.path !== meta.path || t.stamp !== meta.stamp) return;
              this.awaited.delete(t.id);
              await kept();
              await this.writeManifest();
            })).catch(() => {});
            if (e instanceof StillWriting) this.awaited.add(t.id);
            throw e;
          }
          await kept();
          n++;
        } catch (e) {
          // (a structure drawn in its place since: it is copied once that is done, as one held from the start)
          if (t.held) { if (this.failed.has(t.id)) held.set(t.id, this.failed.get(t.id)); } else failed.set(t.id, e);
        }
      }
      this.failed = new Map([...held, ...failed]);
      for (const id of this.making.keys()) if (!live.has(id)) this.dropMaking(id);
      await this.dropTabs([...this.tabs.keys()].filter((id) => !live.has(id)));
      // (said after the others are copied and the list is written)
      if (failed.size) throw failed.values().next().value;
      return n;
    });
  }

  /** Copies begun and not kept yet, by tab. */
  private making = new Map<number, Making>();

  /**
   * The tab's copy, waited for no longer than COPY_MS, so that one that never finishes holds up the other tabs' only that long, and
   * only once: it is not begun again beside itself. One that finishes later is the next round's. Where the tab was changed since, that
   * round begins another and keeps the late one (`of`: the token it is of) if the new one takes too long as well, as a tab always being
   * typed in would have no copy otherwise; not one of a tab renamed or saved to a file since.
   */
  private async made(t: Copyable, token: number): Promise<{ c: Awaited<ReturnType<Copyable['copy']>>; of: number }> {
    const place = JSON.stringify([t.name, t.path, t.stamp]), of = JSON.stringify([token, t.name, t.path]);
    let m = this.making.get(t.id);
    if (m && !m.done) throw new Error('its last recovery copy is still being made');
    const before = m && m.of !== of && m.place === place ? m : undefined;
    if (m?.of !== of) {
      const begun: Making = { of, token, place, copy: t.copy(), done: false };
      m = begun;
      this.making.set(t.id, begun);
      // (a copy that failed, or whose tab was closed or saved since, is no round's: it isn't kept)
      const over = (failed: boolean) => { begun.done = true; if ((failed || begun.dropped) && this.making.get(t.id) === begun) this.making.delete(t.id); };
      begun.copy.then(() => over(false), () => over(true));
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error('making its recovery copy took too long')), COPY_MS); });
    try { return { c: await Promise.race([m!.copy, late]), of: m!.token }; } catch (e) {
      if (!before || m!.done) throw e;
      return { c: await before.copy, of: before.token };
    } finally {
      clearTimeout(timer);
      if (m!.done) this.making.delete(t.id);
    }
  }

  /**
   * A tab's copy made already, as it is now (a tab reopened after an update from the copy kept
   * for it): it becomes the tab's recovery copy as it is, without being written out again from the
   * tab. `file` names the copy's kind by its extension.
   */
  adopt(t: Omit<Copyable, 'copy' | 'dirty'>, file: string, data: Uint8Array): Promise<void> {
    // (marked now, not once it is written: with copies switched off, the ones of no reopened tab go meanwhile)
    this.reopened.add(t.id);
    return this.serial(async () => {
      const ext = /\.([A-Za-z0-9]+)$/.exec(file)?.[1] ?? 'bin';
      const name = `tab-${t.id}.${ext.toLowerCase()}`;
      const had = this.tabs.get(t.id);
      await this.putCopy(name, data);
      if (had && had.file !== name) await this.remove(this.key(had.file)).catch(() => {});
      this.tabs.set(t.id, { id: t.id, name: t.name, mode: t.mode, path: t.path, stamp: t.stamp, file: name, copied: this.now(), ...flagsOf(t) });
      this.tokens.set(t.id, t.token);
      this.reopened.add(t.id);
      await this.writeManifest();
    });
  }

  /** Say the app is still running (and keep the list of copies current: `now`, the tabs' flags as they are now). */
  beat(now: (Pick<CopiedTab, 'id' | 'name' | 'path'> & Flags)[] = []): Promise<void> {
    return this.serial(() => {
      // (never on a copy made before a Save As, which still names the file before: AutoSave switched on for
      // the new file would then save that copy over the old one, reopened after a crash)
      for (const t of now) { const had = this.tabs.get(t.id); if (had && had.name === t.name && had.path === t.path) setFlags(had, t); }
      return this.writeManifest();
    });
  }

  /**
   * The tab has another file now (Save As, Work on a Copy): its copy, made before that, stops naming the
   * first one at once. What it holds is not that file's any more, so reopened after a crash it is a file
   * never saved, whose Save asks where. The next round of copies gives a tab with unsaved changes a copy
   * with its new file's place.
   */
  unfile(id: number, name: string): Promise<void> {
    return this.serial(async () => {
      const had = this.tabs.get(id);
      if (!had || (had.path === null && had.name === name)) return;
      Object.assign(had, { name, path: null, stamp: null });
      await this.writeManifest();
    });
  }

  /**
   * Delete these tabs' copies. The list says so first: should the app stop in between, it names no copy that
   * isn't there, and a copy still there is not offered as one its list hasn't got yet (leftOver). One that
   * can't be deleted stays named so, and is tried again the next time. A list that can't be written (a full
   * disk) stops no copy from going: that makes the room, and it is written then.
   */
  private async dropTabs(ids: readonly number[]): Promise<void> {
    for (const id of ids) { const had = this.tabs.get(id); if (had) this.gone.add(had.file); this.forgetTab(id); }
    const listed = await this.writeManifest().then(() => true, () => false);
    let failed: unknown;
    for (const file of [...this.gone]) try { await this.remove(this.key(file)); this.gone.delete(file); } catch (e) { failed ??= e; }
    if (!listed) await this.writeManifest();
    if (failed) throw failed;
  }

  /**
   * Write a copy, also under the name of one being deleted. That one goes first, then the list stops saying it is being
   * deleted, so whatever stops the app or the write, neither the old copy is offered again nor the new one held back. One
   * that still can't be deleted is called so until it is written over.
   */
  private async putCopy(file: string, data: Uint8Array): Promise<void> {
    if (this.gone.has(file)) await this.remove(this.key(file)).then(() => this.gone.delete(file), () => {});
    if (this.goneListed.has(file) && !this.gone.has(file)) await this.writeManifest();
    await this.put(this.key(file), data);
    // (a list that can't be written still calls it so)
    if (this.gone.delete(file)) try { await this.writeManifest(); } catch (e) { this.gone.add(file); throw e; }
  }

  /** The tabs whose copy is still being written, after it was given up waiting for. */
  private awaited = new Set<number>();

  private forgetTab(id: number): void {
    this.awaited.delete(id);
    this.tabs.delete(id);
    this.tokens.delete(id);
    this.reopened.delete(id);
    this.dropMaking(id);
  }

  /** The tab needs no copy now: one being made goes as soon as it is done. */
  private dropMaking(id: number): void {
    const m = this.making.get(id);
    if (m?.done) this.making.delete(id);
    else if (m) m.dropped = true;
  }

  /** The tab is closed: its copy goes now, not with the next round of copies, so a crash before that doesn't bring back what was saved or discarded. */
  closed(id: number): Promise<void> {
    return this.serial(async () => {
      this.making.delete(id);
      this.awaited.delete(id);
      if (this.tabs.has(id)) await this.dropTabs([id]);
    });
  }

  /** The closed tabs whose copy is to become another's (move) once its turn comes. */
  private moving = new Set<number>();

  /** Another tab holds what tab `from` held (a window that takes over a document as its first window closes): the copy is that tab's now. */
  move(from: number, to: number): Promise<void> {
    this.moving.add(from);
    return this.serial(async () => {
      this.moving.delete(from);
      const had = this.tabs.get(from), token = this.tokens.get(from);
      if (!had || this.tabs.has(to)) return;
      if (this.reopened.has(from)) this.reopened.add(to);
      this.forgetTab(from);
      this.tabs.set(to, { ...had, id: to });
      if (token !== undefined) this.tokens.set(to, token);
      await this.writeManifest();
    });
  }

  /**
   * While recovery copies are switched off: delete the copies there are, but for those of the tabs
   * `asked` says to keep, once its turn comes, and those on their way to another tab: a copy may be on its way to another window (reopened from a copy and not saved yet: it is all there is of their changes). The
   * list stays while it names lock files, which a start after a crash takes away.
   */
  dropCopies(asked: (id: number) => boolean = () => false): Promise<void> {
    const keep = (id: number) => this.moving.has(id) || asked(id);
    return this.serial(async () => {
      const gone = [...this.tabs].filter(([id]) => !keep(id));
      for (const id of [...this.making.keys()]) if (!keep(id)) this.making.delete(id);
      if (this.tabs.size === gone.length && !this.locks.length) {
        this.tabs.clear();
        this.tokens.clear();
        this.awaited.clear();
        this.reopened.clear();
        this.gone.clear();
        await this.remove(`${FOLDER}/${keyPart(this.session)}`);
        return;
      }
      if (!gone.length) return;
      await this.dropTabs(gone.map(([id]) => id));
    });
  }

  /** The lock files this app has beside open files now: written down at once, in case it stops without closing. */
  setLocks(paths: string[]): Promise<void> {
    const next = [...new Set(paths)].sort();
    if (next.join('\n') === this.locks.join('\n')) return this.busy.then(() => {});
    this.locks = next;
    return this.serial(() => this.writeManifest());
  }

  /**
   * Say this session is stopping (the page is about to reload): a start straight after offers its
   * copies even where browser locks can't tell. Should the page stay after all, its next beat
   * says it runs again.
   */
  stop(): Promise<void> {
    return this.serial(() => { this.stopping = true; return this.writeManifest(); });
  }

  private async writeManifest(): Promise<void> {
    const stopped = this.stopping;
    this.stopping = false;
    const s: Session = { session: this.session, started: this.started, beat: this.now(), tabs: [...this.tabs.values()], ...(this.locks.length ? { locks: this.locks } : {}), ...(this.gone.size ? { gone: [...this.gone] } : {}),
      ...(this.holdsLock ? { held: true } : {}), ...(stopped ? { stopped: true } : {}) };
    await this.put(this.key(MANIFEST), new TextEncoder().encode(JSON.stringify(s)));
    this.goneListed = new Set(s.gone);
  }

  /**
   * The app is closing normally (or recovery copies were switched off): its copies aren't needed.
   * Lock files that are still there (`locks`) stay in its list, so a later start can take them away.
   */
  end(locks: string[] = []): Promise<void> {
    return this.serial(async () => {
      this.tabs.clear();
      this.tokens.clear();
      this.awaited.clear();
      this.making.clear();
      this.gone.clear();
      this.locks = [...new Set(locks)].sort();
      await this.remove(`${FOLDER}/${keyPart(this.session)}`);
      if (this.locks.length) await this.writeManifest();
    });
  }

  /** Whether a tab's copy holds it as it is now (its token when copied is this one). */
  copied(id: number, token: number): boolean {
    return this.tabs.has(id) && this.tokens.get(id) === token;
  }

  /** How many tabs have copies now. */
  get count(): number {
    return this.tabs.size;
  }

  /**
   * Whether a session that last said it was running at `beat` still is. One that said it was
   * stopping has stopped; one that holds a browser lock runs exactly while the lock is held (when
   * the locks can be read); others go by their beat.
   */
  private alive(s: { session: string; beat: number; held?: boolean; stopped?: boolean }, now: number, held: Set<string> | null): boolean {
    if (this.oneCopy || s.stopped) return false;
    if (s.held && held) return held.has(s.session);
    return now - s.beat < STALE_MS;
  }

  private async held(): Promise<Set<string> | null> {
    try { return (await this.heldNow?.()) ?? null; } catch { return null; }
  }

  /** Whether another session is running now (it said so lately). */
  async running(session: string): Promise<boolean> {
    if (session === this.session) return true;
    const s = parseSession(await getText(this.store, `${FOLDER}/${keyPart(session)}/${MANIFEST}`));
    return !!s && this.alive(s, this.now(), await this.held());
  }

  /** Lock files listed by sessions that stopped without closing (a crash, the app being ended from Task Manager). */
  async strayLocks(): Promise<{ session: string; paths: string[] }[]> {
    const out: { session: string; paths: string[] }[] = [];
    const now = this.now();
    const held = await this.held();
    for (const e of await this.store.list(FOLDER)) {
      if (!e.folder || e.name === keyPart(this.session)) continue;
      const s = parseSession(await getText(this.store, `${FOLDER}/${e.name}/${MANIFEST}`));
      if (!s?.locks?.length || this.alive(s, now, held)) continue;
      out.push({ session: s.session, paths: s.locks });
    }
    return out;
  }

  /** Lock files of a stopped session that are gone now: out of its list (leftOver takes away a list with nothing left in it). */
  locksGone(session: string, paths: string[]): Promise<void> {
    return this.serial(async () => {
      const folder = `${FOLDER}/${keyPart(session)}`;
      const s = parseSession(await getText(this.store, `${folder}/${MANIFEST}`));
      if (!s?.locks) return;
      s.locks = s.locks.filter((l) => !paths.includes(l));
      await putText(this.store, `${folder}/${MANIFEST}`, JSON.stringify(s));
    });
  }

  /**
   * Sessions that stopped without closing and left copies, newest first. Stopped sessions with
   * nothing left in them (no copies, and no lock files still to be taken away), and any older than
   * `days`, are deleted on the way.
   */
  async leftOver(days: number): Promise<Session[]> {
    const out: Session[] = [];
    const now = this.now();
    const held = await this.held();
    for (const e of await this.store.list(FOLDER)) {
      if (!e.folder || e.name === keyPart(this.session)) continue;
      const s = parseSession(await getText(this.store, `${FOLDER}/${e.name}/${MANIFEST}`).catch(() => null));
      if (s && this.alive(s, now, held)) continue;
      // A copy is written before its manifest. Even a valid list can be one write behind.
      const inside = await this.store.list(`${FOLDER}/${e.name}`).catch(() => null);
      // (a folder that can't be listed just now is never deleted, but one older than `days` isn't offered)
      if (!inside) { if (s?.tabs.length && now - s.beat <= days * 86_400_000) out.push(s); continue; }
      let last = s?.beat ?? inside.reduce((t, f) => Math.max(t, f.modified), e.modified);
      if (!s && this.alive({ session: e.name, beat: last }, now, held)) continue;
      if (s) {
        const named = new Set([...s.tabs.map((t) => t.file), ...(s.gone ?? [])]);
        // (a copy its tab's listed one took the place of, of another kind and written after it, which couldn't
        // be deleted then: it is only an older state of that tab, so it isn't offered beside it)
        const listed = new Map(s.tabs.map((t) => [Number(COPY_FILE.exec(t.file)?.[1] ?? NaN), inside.find((f) => !f.folder && f.name === t.file)?.modified]));
        const replaced = (f: { name: string; modified: number }) => (listed.get(Number(COPY_FILE.exec(f.name)?.[1] ?? NaN)) ?? -Infinity) > f.modified;
        const extra = rebuiltSession(e.name, inside.filter((f) => !named.has(f.name) && !replaced(f)), false, s.tabs.map((t) => t.name));
        if (extra) {
          // (asked about once already: the start asks about the copies its list hasn't, not the declined ones again)
          if (s.offered) s.asked = s.tabs.map((t) => t.file);
          s.tabs.push(...extra.tabs);
          s.beat = last = Math.max(last, extra.beat);
          s.offered = false;
        }
      }
      // (offered all the same, made up from the copies in its folder, rather than kept unseen until
      // it is `days` old)
      if (!s && now - last <= days * 86_400_000 && inside!.some((f) => f.name !== MANIFEST && f.name !== OFFERED)) {
        const made = rebuiltSession(e.name, inside!, inside!.some((f) => f.name === MANIFEST) && !(await this.damaged(e.name)));
        if (made?.rebuilt === 'unreadable' && inside!.some((f) => f.name === OFFERED)) made.offered = true;
        if (made) out.push(made);
        // (anything else in the folder, with no copy to offer, waits until it is `days` old)
        continue;
      }
      if (s && !s.tabs.length && s.locks?.length && now - last <= days * 86_400_000) continue;
      if (!s || !s.tabs.length || now - last > days * 86_400_000) {
        // (one that can't be taken away just now is no reason to say there are no copies)
        await this.store.remove(`${FOLDER}/${e.name}`).catch(() => {});
        continue;
      }
      out.push(s);
    }
    return out.sort((a, b) => b.beat - a.beat);
  }

  /**
   * Whether a session's list, there but not a list, was read and is damaged (true), rather than
   * couldn't be read just now (false: a store that can't tell the two apart says this too).
   */
  private async damaged(session: string): Promise<boolean> {
    if (!this.store.getChecked) return false;
    try { return !!(await getChecked(this.store, `${FOLDER}/${session}/${MANIFEST}`)); } catch { return false; }
  }

  /** A left-over copy's bytes. */
  read(session: string, file: string): Promise<Uint8Array | null> {
    return this.store.get(`${FOLDER}/${keyPart(session)}/${keyPart(file)}`);
  }

  /**
   * Delete some of a left-over session's copies (all of them when `files` is left out). An older copy of
   * the same tab, which couldn't be deleted when the newer took its place and so isn't in the list
   * (leftOver), goes with it; a newer one, or one of the same time, stays to be offered.
   */
  forget(s: Session, files?: string[]): Promise<void> {
    return this.serial(() => this.forgetNow(s, files));
  }

  private async forgetNow(s: Session, files?: string[]): Promise<void> {
    const folder = `${FOLDER}/${keyPart(s.session)}`;
    const keep = files ? s.tabs.filter((t) => !files.includes(t.file)) : [];
    if (!keep.length) {
      // (its lock files still to be taken away stay in its list, as it is now)
      const now = s.locks?.length ? parseSession(await getText(this.store, `${folder}/${MANIFEST}`)) : null;
      await this.store.remove(folder);
      if (now?.locks?.length) await putText(this.store, `${folder}/${MANIFEST}`, JSON.stringify({ ...now, tabs: [] }));
      return;
    }
    const inside = await this.store.list(folder).catch(() => []);
    for (const f of files ?? []) {
      const at = inside.find((x) => !x.folder && x.name === f)?.modified, id = COPY_FILE.exec(f)?.[1];
      // (the older first: stopped half way, the newer one still hides it)
      for (const x of inside) {
        if (at === undefined || id === undefined || x.folder || COPY_FILE.exec(x.name)?.[1] !== id || !(x.modified < at) || s.tabs.some((t) => t.file === x.name)) continue;
        await this.store.remove(`${folder}/${x.name}`).catch(() => {});
      }
      await this.store.remove(`${folder}/${keyPart(f)}`);
    }
    s.tabs = keep;
    // (the copies asked about at a start before stay marked so: those found since are left out of the list
    // written, so they are found again and asked about on their own; with none of the first left, the list has the others)
    const asked = keep.filter((t) => s.asked?.includes(t.file));
    const listed: Session = asked.length ? { ...s, tabs: asked, offered: true } : s;
    if (s.rebuilt !== 'unreadable') { await putText(this.store, `${folder}/${MANIFEST}`, JSON.stringify(withoutRebuilt(listed))); return; }
    // (a list that couldn't be read isn't written over: once no copy is left beside it, the folder goes)
    const left = await this.store.list(folder).catch(() => null);
    if (left && !left.some((f) => !f.folder && COPY_FILE.test(f.name))) await this.store.remove(folder);
  }

  /** Don't ask about this session when the app starts again (File > Versions and Recovery > Recover Unsaved Work still has it). */
  markOffered(s: Session): Promise<void> {
    return this.serial(() => this.markOfferedNow(s));
  }

  private async markOfferedNow(s: Session): Promise<void> {
    s.offered = true;
    // (a list that is there but couldn't be read is never written over: that it was offered is kept beside it)
    if (s.rebuilt === 'unreadable') { await putText(this.store, `${FOLDER}/${keyPart(s.session)}/${OFFERED}`, JSON.stringify({ offered: true })); return; }
    await putText(this.store, `${FOLDER}/${keyPart(s.session)}/${MANIFEST}`, JSON.stringify(withoutRebuilt(s)));
  }
}
