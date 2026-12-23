// One person's working copy of an SI project that others change too, and how it and the shared
// project keep in step, with nothing between the computers but a synchronized folder.
//
//   "Project.chemsi"            the project with its history: what counts
//   "Project Changes/"          everyone's change files (change-file.ts): what is on its way
//
// - `keep` writes what this person changed to their own change file, and takes in what the others
//   changed. `save` does that and then writes the project file, everyone's changes in it.
// - What a person changed is always in their own change file before the project file is written,
//   and stays there for KEEP_DAYS after it is in it. So when the synchronized folder puts another
//   computer's project file over it (two people saved at the same moment, or one was offline),
//   the changes come from the change file again, whoever saves next.
// - Every merge is looked over before it is used (mergeChecked). One that would lose something is
//   not used: both copies stay as they are, and `problems` says so.
// - What this person had is given to `backUp` before others' changes go into their copy, and
//   `apply` then puts them in. When either can't be done, nothing was taken in: what a history
//   says someone saw is always what they had before them, or their next save would undo it.
//
// Nothing here knows of the screen or the disk: `Store` is what the shared folder can do.

import { pushAll } from '../../io/min-max';
import { newState, type Entry } from '../merge/engine';
import { addEntries, HistoryError, historyFiles, LostError, mergeChecked, newHistory, openHistory, OtherHistoryError, rankAll, record, SameEntryError, withoutHistory, type History } from '../merge/history';
import { filesOf, hashOf, itemsOf, ownerOf, type Blobs, type Files, type Items } from '../merge/items';
import { arrived, CHANGE_FILE_EXT, filesIn, openFrom, readChangeFile, startOf, writeChangeFile, type ChangeFile } from './change-file';

/** How long a change stays in its maker's change file once it is in the project file. */
export const KEEP_DAYS = 14;
/** How often a save starts again because someone else's got in between. */
const TRIES = 5;

/** The shared folder. Reading gives null for what is not there (yet), and throws for what can't be read now. */
export interface Store {
  /** The project file as it is now: `stamp` changes when it does. */
  project(): Promise<{ files: Files; stamp: string } | null>;
  /** Put the project file in the place of the one with this stamp (null: there was none). Null when that is not the one there any more. */
  writeProject(files: Files, over: string | null): Promise<string | null>;
  /** The names in the Changes folder. */
  changeFiles(): Promise<string[]>;
  readChange(name: string): Promise<Uint8Array | null>;
  writeChange(name: string, bytes: Uint8Array): Promise<void>;
  removeChange(name: string): Promise<void>;
  /** A picture, spectrum or structure, by its SHA-256. */
  readFile(hash: string): Promise<Uint8Array | null>;
  writeFile(hash: string, bytes: Uint8Array): Promise<void>;
  /** Project files beside this one whose names start with its name: what follows it ("-LAPTOP"), without the extension. */
  copies(): Promise<string[]>;
  readCopy(name: string): Promise<Files | null>;
  /** Move such a copy into the Changes folder. */
  putAway(name: string): Promise<void>;
}

/** The working copy: `backUp` keeps it as it was, `apply` writes it as it is to be (false: it was changed meanwhile, so not now). */
export interface Copy { backUp?: (files: Files) => Promise<void>; apply?: (files: Files, before: Files) => Promise<boolean> }

/** `computer`: its name; `device`: an ID of this installation; `by`: the person's name. */
export interface Me { by: string; computer: string; device: string }

/** `other`: the project file is another project now. `later`: something has not arrived, or can't be put in now; the next time will do. The rest: that source was left as it is. */
export type Problem = { what: 'later' | 'newer' | 'damaged' | 'other' | 'same-entry' | 'lost'; where: string; detail?: string };
export interface Got {
  /** The working copy's files as they are to be now; null when they are as they were. */
  files: Files | null;
  /** What came from others. */
  brought: Entry[];
  /** Files that nobody has the bytes of here: the one there before stays. */
  missing: string[];
  problems: Problem[];
}
export interface Saved extends Got { saved: boolean }

const slug = (s: string): string => s.normalize('NFKD').split(/[^A-Za-z0-9]+/).filter(Boolean).join('-').slice(0, 30) || 'computer';
/** A working copy's own ID: new each time a project is opened. The computer's name is in it, as OneDrive names a second version of a file by it. */
export const newWho = (computer: string, random: string): string => `${slug(computer).toUpperCase()}_${random}`;
const computerOf = (who: string): string => (who.includes('_') ? who.slice(0, who.lastIndexOf('_')) : '');

/**
 * Whether what follows the project's name in a file's name says it is a second version made by a
 * synchronized folder: OneDrive's "-<a computer's name>" (and a number), of a computer that
 * changed this project; Dropbox's "(… conflicted copy …)". Never one a person named themselves.
 */
export function isConflictCopy(rest: string, whos: Iterable<string>): boolean {
  if (/^ \([^()]*conflicted copy[^()]*\)$/i.test(rest)) return true;
  const m = /^-(.+?)(?:-\d+)?$/.exec(rest);
  if (!m) return false;
  const names = new Set([...whos].map(computerOf).filter(Boolean));
  return names.has(slug(rest.slice(1)).toUpperCase()) || names.has(slug(m[1]).toUpperCase());
}

const isSameFiles = (a: Files, b: Files): boolean => a.size === b.size && [...a].every(([p, x]) => { const y = b.get(p); return !!y && (x === y || (x.length === y.length && hashOf(x) === hashOf(y))); });
const whyNot = (e: unknown): Problem['what'] | null => (e instanceof LostError ? 'lost' : e instanceof SameEntryError ? 'same-entry' : e instanceof OtherHistoryError ? 'other' : e instanceof HistoryError ? (e.why === 'newer' ? 'newer' : 'damaged') : null);
/** Whether two are one project, by the compounds and sections in them: at least half of the ones in the smaller. */
function isSameProject(a: Items, b: Items): boolean {
  const [x, y] = [a, b].map((l) => new Set([...l.keys()].map(ownerOf).filter(Boolean)));
  const least = Math.min(x.size, y.size);
  return !least || [...x].filter((id) => y.has(id)).length * 2 >= least;
}

export class Session {
  /** Entries in the project file as it was last read or written here. */
  private shared = new Set<string>();
  private stamp: string | null = null;
  private read = new Map<string, { hash: string; file: ChangeFile }>();
  private hadHistory = false;
  /** Since when each of this person's entries is in the project file (one taken out of the change file is not put in it again). */
  private done = new Map<string, string>();
  /** The files (by their SHA-256) already in the Changes folder. */
  private written = new Set<string>();

  private constructor(readonly store: Store, readonly me: Me, readonly who: string, private history: History, readonly blobs: Blobs, private files: Files, private readonly now: () => Date, private readonly copy: Copy) {}

  get state(): History['state'] { return this.history.state; }
  /** The history, for keeping with the working copy. */
  historyFiles(): Files { return historyFiles(this.history, this.blobs, this.who); }

  /** Open the shared project: the working copy's files are in `files`. Null when there is no project file. */
  static async open(store: Store, me: Me, o: { who: string; now?: () => Date } & Copy): Promise<{ session: Session; got: Got } | null> {
    const at = await store.project();
    if (!at) return null;
    let { history, blobs, had } = openHistory(at.files);
    const from = had ? null : await Session.startIn(store, at.files, itemsOf(at.files).items);
    if (from) ({ history, blobs } = openFrom(at.files, from.history, from.start!));
    const s = new Session(store, me, o.who, history, blobs, at.files, o.now ?? (() => new Date()), o);
    s.stamp = at.stamp; s.hadHistory = had; s.shared = new Set(history.state.entries.map((e) => e.id));
    const got = await s.takeIn(false);
    return { session: s, got: { ...got, files: s.files } };
  }

  /** For a project file with no history: how the project started, if someone's change file says it (and it is not from another project). */
  private static async startIn(store: Store, files: Files, items: Items): Promise<ChangeFile | null> {
    const id = newHistory(items).id;
    let best: ChangeFile | null = null;
    for (const name of (await store.changeFiles()).filter((n) => n.endsWith(CHANGE_FILE_EXT)).sort()) {
      const b = await store.readChange(name), f = b && readChangeFile(b);
      if (!f || typeof f === 'string' || !f.start) continue;
      // (the project file is as it was at the start: nothing to find out)
      if (f.history === id) return null;
      try { if (!best && isSameProject(openFrom(files, f.history, f.start).history.state.start, items)) best = f; } catch { /* not one that can be read: left out */ }
    }
    return best;
  }

  /** The name of this computer's own change file. */
  get ownFile(): string { return `${slug(this.me.by)} (${slug(this.me.computer)}-${slug(this.me.device).slice(0, 8)})${CHANGE_FILE_EXT}`; }

  /** Note what this person changed: `files` are the working copy's as they are now. */
  record(files: Files): Entry | null {
    const { items, blobs } = itemsOf(files);
    for (const [h, b] of blobs) if (!this.blobs.has(h)) this.blobs.set(h, b);
    const e = record(this.state, { who: this.who, by: this.me.by, at: this.now().toISOString() }, items);
    this.files = files;
    return e;
  }

  /** AutoSave: this person's changes to their change file, the others' into the working copy. */
  async keep(files: Files): Promise<Got> {
    this.record(files);
    await this.writeOwn();
    return this.takeIn(true);
  }

  /** Save: as AutoSave, and then the project file with everyone's changes in it. */
  async save(files: Files): Promise<Saved> {
    this.record(files);
    await this.writeOwn();
    let got = await this.takeIn(true);
    const add = (more: Got): void => { got = { files: more.files ?? got.files, brought: [...got.brought, ...more.brought], missing: [...new Set([...got.missing, ...more.missing])], problems: more.problems }; };
    for (let i = 0; i < TRIES; i++) {
      const at = await this.store.project();
      if ((at?.stamp ?? null) !== this.stamp) { add(await this.takeIn(true)); }
      // (never over a project file whose changes are not all in this one)
      if (got.problems.some((p) => p.where === '')) return { ...got, saved: false };
      if ((at?.stamp ?? null) !== this.stamp) continue;
      const copies = await this.takeCopies();
      if (copies.brought.length || copies.problems.length) add({ ...copies, problems: [...got.problems, ...copies.problems] });
      rankAll(this.history);
      const before = withoutHistory(at?.files ?? this.files), { files: whole } = filesOf(this.state.items, this.blobs, before);
      for (const [p, b] of historyFiles(this.history, this.blobs)) whole.set(p, b);
      const stamp = await this.store.writeProject(whole, this.stamp);
      if (stamp === null) continue;
      this.stamp = stamp; this.hadHistory = true;
      this.shared = new Set(this.state.entries.map((e) => e.id));
      for (const name of copies.names) await this.store.putAway(name).catch(() => {});
      await this.writeOwn();
      return { ...got, saved: true };
    }
    return { ...got, saved: false };
  }

  /** After the last save: a project that only this computer ever changed needs no change file. */
  async close(): Promise<void> {
    const mine = computerOf(this.who);
    if (!this.state.entries.every((e) => this.shared.has(e.id) && computerOf(e.who) === mine)) return;
    const names = (await this.store.changeFiles()).filter((n) => n.endsWith(CHANGE_FILE_EXT)), bytes = names.length === 1 && names[0] === this.ownFile ? await this.store.readChange(names[0]) : null;
    const f = bytes && readChangeFile(bytes);
    if (f && typeof f === 'object' && f.history === this.history.id && f.entries.every((e) => this.shared.has(e.id))) await this.store.removeChange(names[0]);
  }

  /** Put in what the project file and the change files have that is not here. */
  private takeIn(isOpen: boolean): Promise<Got> {
    return this.taking(isOpen, async (problems) => { await this.takeProject(problems); await this.takeChanges(problems); });
  }

  /** Take something in, and put it in the working copy (`isOpen`: there is one already); all of it, or nothing. */
  private async taking(isOpen: boolean, take: (problems: Problem[]) => Promise<void>): Promise<Got> {
    const { history, stamp, shared, hadHistory } = this, problems: Problem[] = [], had = new Set(this.state.entries.map((e) => e.id));
    const back = (): void => { Object.assign(this, { history, stamp, shared, hadHistory }); };
    try {
      await take(problems);
      const brought = this.state.entries.filter((e) => !had.has(e.id));
      if (isOpen && this.history === history) return { files: null, brought, missing: [], problems };
      const old = withoutHistory(this.files), { files, missing } = filesOf(this.state.view(this.who).items, this.blobs, old), isSame = isSameFiles(files, old);
      if (!isSame && isOpen) {
        await this.copy.backUp?.(old);
        if (this.copy.apply && !(await this.copy.apply(files, old))) { back(); return { files: null, brought: [], missing: [], problems: [{ what: 'later', where: '' }] }; }
      }
      this.files = files;
      return { files: isSame ? null : files, brought, missing, problems };
    } catch (e) { back(); throw e; }
  }

  /** Merge another copy's history in, or say why not. */
  private merge(other: History, blobs: Blobs, where: string, problems: Problem[]): boolean {
    const all: Blobs = new Map([...blobs, ...this.blobs]);
    try { this.history = mergeChecked(this.history, other, all, this.who); } catch (e) {
      const what = whyNot(e);
      if (!what) throw e;
      problems.push({ what, where, detail: (e as Error).message });
      return false;
    }
    for (const [h, b] of blobs) if (!this.blobs.has(h)) this.blobs.set(h, b);
    return true;
  }

  private async takeProject(problems: Problem[]): Promise<void> {
    const at = await this.store.project();
    // (gone: saved again whole, as it is here)
    if (!at) { this.stamp = null; this.shared = new Set(); return; }
    if (at.stamp === this.stamp) return;
    const got = this.openShared(at.files, '', problems);
    if (!got || !this.merge(got.history, got.blobs, '', problems)) return;
    this.stamp = at.stamp; this.hadHistory = got.had;
    this.shared = new Set(got.history.state.entries.map((e) => e.id));
  }

  /** Another version of the project, read as one of this history. */
  private openShared(files: Files, where: string, problems: Problem[]): ReturnType<typeof openHistory> | null {
    try {
      const got = openHistory(files);
      if (got.history.id === this.history.id) return got;
      if (!got.had && isSameProject(got.history.state.start, this.state.items)) {
        // (saved by a program that knows of no history: what was in the project file before is what it was made from)
        const base = this.state.entries.filter((e) => this.shared.has(e.id));
        return { ...openFrom(files, this.history.id, startOf(this.history), base, this.history.ranks), had: false };
      }
      problems.push({ what: 'other', where });
    } catch (e) {
      const what = whyNot(e);
      if (!what) throw e;
      problems.push({ what, where, detail: (e as Error).message });
    }
    return null;
  }

  private async takeChanges(problems: Problem[]): Promise<void> {
    const sources: { name: string; entries: Entry[] }[] = [];
    for (const name of (await this.store.changeFiles()).filter((n) => n.endsWith(CHANGE_FILE_EXT)).sort()) {
      const bytes = await this.store.readChange(name);
      if (!bytes) { problems.push({ what: 'later', where: name }); continue; }
      const hash = hashOf(bytes);
      let file = this.read.get(name)?.hash === hash ? this.read.get(name)!.file : null;
      if (!file) {
        const f = readChangeFile(bytes);
        if (typeof f === 'string') { problems.push({ what: f === 'partly' ? 'later' : 'newer', where: name }); continue; }
        this.read.set(name, { hash, file: (file = f) });
      }
      if (file.history !== this.history.id) { problems.push({ what: 'other', where: name }); continue; }
      const have = new Set(this.state.entries.map((e) => e.id)), fresh = file.entries.filter((e) => !have.has(e.id));
      await this.fetch(fresh);
      const { here, missing } = arrived(fresh, this.blobs);
      if (missing.length) problems.push({ what: 'later', where: name });
      // (all of them, those here already too, so that two different ones by one name are found)
      sources.push({ name, entries: [...file.entries.filter((e) => have.has(e.id)), ...here] });
    }
    // everyone's at once, as one person's may be made after another's; one by one when that can't be done
    const isNew = (l: Entry[]): boolean => { const have = new Set(this.state.entries.map((e) => e.id)); return l.some((e) => !have.has(e.id)); };
    const all = [...new Map(sources.flatMap((s) => s.entries).map((e) => [e.id, e])).values()];
    if (!isNew(all)) return;
    if (this.mergeEntries(all, 'all', [])) { this.noteWaiting(sources, problems); return; }
    // bounded: each round takes at least one of them in
    for (let left = sources, more = true; more && left.length;) {
      more = false;
      const next: typeof sources = [], said: Problem[] = [];
      for (const s of left) {
        const n = this.state.entries.length;
        if (!isNew(s.entries)) continue;
        this.mergeEntries(s.entries, s.name, said);
        if (this.state.entries.length > n) more = true;
        if (isNew(s.entries)) next.push(s);
      }
      left = next;
      if (!more) pushAll(problems, said);
    }
    this.noteWaiting(sources, problems);
  }

  private noteWaiting(sources: readonly { name: string; entries: Entry[] }[], problems: Problem[]): void {
    const have = new Set(this.state.entries.map((e) => e.id)), said = new Set(problems.map((p) => p.where));
    for (const s of sources) if (!said.has(s.name) && s.entries.some((e) => !have.has(e.id))) problems.push({ what: 'later', where: s.name });
  }

  private mergeEntries(entries: readonly Entry[], where: string, problems: Problem[]): boolean {
    const other: History = { id: this.history.id, state: newState(this.state.start), ranks: new Map(this.history.ranks) };
    try {
      const { added } = addEntries(other, [...this.state.entries, ...entries]);
      if (added.length === this.state.entries.length) return true;
    } catch (e) {
      const what = whyNot(e);
      if (!what) throw e;
      problems.push({ what, where, detail: (e as Error).message });
      return false;
    }
    return this.merge(other, new Map(), where, problems);
  }

  private async fetch(entries: readonly Entry[]): Promise<void> {
    for (const h of new Set(entries.flatMap(filesIn))) {
      if (this.blobs.has(h)) continue;
      const b = await this.store.readFile(h);
      if (b && hashOf(b) === h) this.blobs.set(h, b);
    }
  }

  /** Second versions of the project file that the synchronized folder made: what is in them, too. */
  private async takeCopies(): Promise<Got & { names: string[] }> {
    const names: string[] = [];
    const got = await this.taking(true, async (problems) => { for (const name of await this.store.copies()) {
      if (!isConflictCopy(name, [this.who, ...this.state.entries.map((e) => e.who)])) continue;
      const files = await this.store.readCopy(name).catch(() => null);
      if (!files) { problems.push({ what: 'later', where: name }); continue; }
      let its: ReturnType<typeof openHistory>;
      try { its = openHistory(files); } catch { problems.push({ what: 'damaged', where: name }); continue; }
      // (another project, or one without a history: a person's own file, left alone)
      if (!its.had || its.history.id !== this.history.id) continue;
      if (this.merge(its.history, its.blobs, name, problems)) names.push(name);
    } });
    return { ...got, names };
  }

  /** This computer's own change file: what is in it already, and what this person changed, without what has been in the project file long enough. */
  private async writeOwn(): Promise<void> {
    const name = this.ownFile, bytes = await this.store.readChange(name), f = bytes && readChangeFile(bytes);
    // (one that can't be read, or of another project that had this name, is left as it is, and another begun)
    const isOurs = !!f && typeof f === 'object' && f.history === this.history.id, own = f && !isOurs ? name.replace(CHANGE_FILE_EXT, ` ${this.who.slice(-6)}${CHANGE_FILE_EXT}`) : name;
    const mine = isOurs ? (f as ChangeFile) : null, now = this.now(), since = now.getTime() - KEEP_DAYS * 86400e3;
    const all = new Map([...(mine?.entries ?? []), ...this.state.entries.filter((e) => e.who === this.who)].map((e) => [e.id, e]));
    const done = new Map([...all.keys()].filter((id) => this.shared.has(id)).map((id) => [id, this.done.get(id) ?? mine?.done.get(id) ?? now.toISOString()]));
    this.done = done;
    const entries = [...all.values()].filter((e) => !(Date.parse(done.get(e.id) ?? '') < since));
    const start = this.hadHistory ? null : startOf(this.history);
    if (!entries.length) { if (isOurs) await this.store.removeChange(name); return; }
    // (the files first: a change file never names one that was not written)
    for (const h of new Set(entries.flatMap(filesIn))) { const b = this.blobs.get(h); if (b && !this.written.has(h)) { await this.store.writeFile(h, b); this.written.add(h); } }
    const out = writeChangeFile({ history: this.history.id, by: this.me.by, computer: this.me.computer, start, done: new Map(entries.flatMap((e) => (done.has(e.id) ? [[e.id, done.get(e.id)!]] : []))), entries });
    if (own === name && bytes && hashOf(bytes) === hashOf(out)) return;
    await this.store.writeChange(own, out);
  }
}
