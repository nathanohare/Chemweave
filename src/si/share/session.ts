// One person's working copy of an SI project that others change too, and how it and the shared
// project keep in step, with nothing between the computers but a synchronized folder.
//
//   "Project.chemsi"            the project with its history: what counts
//   "Project Changes/"          everyone's change files (change-file.ts): what is on its way
//
// - `keep` writes what this person changed to their own change file, and takes in what the others
//   changed. `save` does that and then writes the project file, everyone's changes in it.
// - What a person changed is always in their own change file before the project file is written,
//   and stays there for KEEP_DAYS after it is in it, also when they closed the project. So when the synchronized folder puts another
//   computer's project file over it (two people saved at the same moment, or one was offline),
//   the changes come from the change file again, whoever saves next.
// - Every merge is looked over before it is used (mergeChecked). One that would lose something is
//   not used: both copies stay as they are, and `problems` says so.
// - What this person had is given to `backUp` before others' changes go into their copy, and
//   `apply` then puts them in. When either can't be done, nothing was taken in: what a history
//   says someone saw is always what they had before them, or their next save would undo it. For
//   that reason, too, one `keep` or `save` waits for the one before it, and reads the working
//   copy only then.
//
// Nothing here knows of the screen or the disk: `Store` is what the shared folder can do.

import { pushAll } from '../../io/min-max';
import { newState, type Entry } from '../merge/engine';
import { addEntries, HistoryError, historyFiles, LostError, mergeChecked, openHistory, OtherHistoryError, rankAll, record, SameEntryError, withoutHistory, type History } from '../merge/history';
import { filesOf, hashOf, itemsOf, ownerOf, type Blobs, type Files, type Items } from '../merge/items';
import { arrived, CHANGE_FILE_EXT, filesIn, openFrom, readChangeFile, readStart, startFile, startOf, writeChangeFile, type ChangeFile } from './change-file';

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
  /** The change files in the Changes folder. (Every file is written whole or not at all.) */
  changeFiles(): Promise<{ name: string; stamp: string }[]>;
  readChange(name: string): Promise<Uint8Array | null>;
  writeChange(name: string, bytes: Uint8Array): Promise<void>;
  removeChange(name: string): Promise<void>;
  /** A picture, spectrum or structure, by its SHA-256. */
  readFile(hash: string): Promise<Uint8Array | null>;
  writeFile(hash: string, bytes: Uint8Array): Promise<void>;
  removeFile(hash: string): Promise<void>;
  /** Project files beside this one whose names start with its name: what follows it ("-LAPTOP"), without the extension. */
  copies(): Promise<string[]>;
  readCopy(name: string): Promise<Files | null>;
  /** Move such a copy into the Changes folder. */
  putAway(name: string): Promise<void>;
}

/** The working copy: `read` gives it as it is, `backUp` keeps it as it was, `apply` writes it as it is to be (false: it was changed since it was read, so not now). */
export interface Copy { read(): Promise<Files>; backUp(files: Files): Promise<void>; apply(files: Files, before: Files): Promise<boolean> }

/** `computer`: its name; `device`: an ID of this installation; `by`: the person's name. */
export interface Me { by: string; computer: string; device: string }

/** `where`: a change file, a copy, or '' for the project file. `other`: it is of another project. `later`: something has not arrived, or can't be put in now; the next time will do. The rest: that source was left as it is. */
export type Problem = { what: 'later' | 'newer' | 'damaged' | 'other' | 'same-entry' | 'lost'; where: string; detail?: string };
export interface Got {
  /** Whether the working copy was changed. */
  isChanged: boolean;
  /** What came from others. */
  brought: Entry[];
  /** Files that nobody has the bytes of here: the one there before stays. */
  missing: string[];
  problems: Problem[];
}
export interface Saved extends Got { saved: boolean }

const slug = (s: string): string => s.normalize('NFKD').split(/[^A-Za-z0-9]+/).filter(Boolean).join('-').slice(0, 30) || 'computer';
/** A working copy's own ID: new each time a project is opened. The computer's name is in it, as OneDrive names a second version of a file by it. */
export const newWho = (computer: string, random: string): string => `${slug(computer).toUpperCase()}_${random.replace(/[^A-Za-z0-9]/g, '').slice(0, 32)}`;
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
/** (Whatever else goes wrong with what someone else wrote: it can't be used, and that never stops this person's own work.) */
const whyNot = (e: unknown): Problem['what'] => (e instanceof LostError ? 'lost' : e instanceof SameEntryError ? 'same-entry' : e instanceof OtherHistoryError ? 'other' : e instanceof HistoryError && e.why === 'newer' ? 'newer' : 'damaged');
const problemOf = (e: unknown, where: string): Problem => ({ what: whyNot(e), where, detail: e instanceof Error ? e.message : String(e) });
/** Whether two are one project, by the compounds and sections in them: at least half of the ones in the smaller (one without any is never the same as one with some). */
function isSameProject(a: Items, b: Items): boolean {
  const [x, y] = [a, b].map((l) => new Set([...l.keys()].map(ownerOf).filter(Boolean)));
  if (!x.size || !y.size) return x.size === y.size;
  return [...x].filter((id) => y.has(id)).length * 2 >= Math.min(x.size, y.size);
}
/** Changes of nobody known, made by another program: like one's own, kept in the change file, as one's own may be made after them. */
const isOutside = (e: Entry): boolean => e.who.startsWith('outside-');

export class Session {
  /** Entries in the project file as it was last read or written here. */
  private shared = new Set<string>();
  private stamp: string | null = null;
  /** The change files as last read. */
  private read = new Map<string, { stamp: string; file: ChangeFile }>();
  /** Since when each entry is in the project file. */
  private done = new Map<string, string>();
  /** The files (by their SHA-256) already in the Changes folder. */
  private written = new Set<string>();
  private readonly start: Uint8Array;
  private busy: Promise<unknown> = Promise.resolve();

  private constructor(readonly store: Store, readonly copy: Copy, readonly me: Me, readonly who: string, private history: History, readonly blobs: Blobs, private files: Files, private readonly now: () => Date) { this.start = startFile(history); }

  get state(): History['state'] { return this.history.state; }
  /** The history, for keeping with the working copy. */
  historyFiles(): Files { return historyFiles(this.history, this.blobs, this.who); }

  /** Open the shared project: `files` are what the working copy starts with. Null when there is no project file. */
  static async open(store: Store, copy: Copy, me: Me, o: { who: string; now?: () => Date }): Promise<{ session: Session; files: Files; got: Got } | null> {
    const at = await store.project();
    if (!at) return null;
    let { history, blobs, had } = openHistory(at.files);
    if (!had) { const from = await Session.origin(store, at.files, history.state.items); if (from) ({ history, blobs } = from); }
    const s = new Session(store, copy, me, o.who, history, blobs, at.files, o.now ?? (() => new Date()));
    s.stamp = at.stamp; s.shared = new Set(history.state.entries.map((e) => e.id));
    const got = await s.takeIn(false);
    return { session: s, files: s.files, got };
  }

  /** For a project file with no history: the history it had, as far as the change files know it. */
  private static async origin(store: Store, files: Files, items: Items): Promise<ReturnType<typeof openHistory> | null> {
    const found = new Map<string, { start: unknown[]; entries: Entry[] }>();
    for (const { name } of await store.changeFiles()) {
      const b = await store.readChange(name).catch(() => null), f = b && readChangeFile(b);
      if (!f || typeof f === 'string' || !f.start) continue;
      let x = found.get(f.history);
      if (!x) { const s = await store.readFile(f.start).catch(() => null), start = s && hashOf(s) === f.start ? readStart(s) : null; if (!start) continue; found.set(f.history, (x = { start, entries: [] })); }
      pushAll(x.entries, f.entries.filter((e) => f.done.has(e.id)));
    }
    // the one with the most in it, should there be two
    for (const [id, { start, entries }] of [...found].sort((a, b) => b[1].entries.length - a[1].entries.length || (a[0] < b[0] ? -1 : 1))) try {
      const { history: h } = openFrom(new Map(), id, start), was: History = { id, state: newState(h.state.start), ranks: new Map() };
      addEntries(was, entries);
      if (isSameProject(was.state.items, items)) return openFrom(files, id, start, was.state.entries);
    } catch { /* not one that can be read: left out */ }
    return null;
  }

  /** The end of the names of the change files made here. */
  private get device(): string { return `${slug(this.me.computer)}-${slug(this.me.device).slice(0, 8)}`; }
  /** The name of this working copy's own change file. */
  get ownFile(): string { return `${slug(this.me.by)} ${this.who.slice(this.who.lastIndexOf('_') + 1)} (${this.device})${CHANGE_FILE_EXT}`; }

  /** One at a time, each after the one before it. */
  private inTurn<T>(f: () => Promise<T>): Promise<T> {
    const next = this.busy.then(f);
    this.busy = next.catch(() => {});
    return next;
  }

  /** Note what this person changed in the working copy. */
  private async record(): Promise<void> {
    const files = await this.copy.read(), { items, blobs } = itemsOf(files);
    for (const [h, b] of blobs) if (!this.blobs.has(h)) this.blobs.set(h, b);
    record(this.state, { who: this.who, by: this.me.by, at: this.now().toISOString() }, items);
    this.files = files;
  }

  /** AutoSave: this person's changes to their change file, the others' into the working copy. */
  keep(): Promise<Got> {
    return this.inTurn(async () => { await this.record(); await this.writeOwn(); return this.takeIn(true); });
  }

  /** Save: as AutoSave, and then the project file with everyone's changes in it. */
  save(): Promise<Saved> { return this.inTurn(() => this.saveNow()); }

  private async saveNow(): Promise<Saved> {
    await this.record();
    await this.writeOwn();
    let got = await this.takeIn(true);
    const add = (more: Got): void => {
      const where = new Set(['', ...more.problems.map((p) => p.where)]);
      got = { isChanged: got.isChanged || more.isChanged, brought: [...got.brought, ...more.brought], missing: [...new Set([...got.missing, ...more.missing])], problems: [...got.problems.filter((p) => !where.has(p.where)), ...more.problems] };
    };
    for (let i = 0; i < TRIES; i++) {
      const at = await this.store.project();
      if ((at?.stamp ?? null) !== this.stamp) add(await this.takeIn(true));
      const copies = await this.takeCopies();
      if (copies.got.isChanged || copies.got.brought.length || copies.got.problems.length) add(copies.got);
      // (never over a project file whose changes are not all in this one, nor while the working copy can't take them)
      if (got.problems.some((p) => p.where === '')) return { ...got, saved: false };
      if ((at?.stamp ?? null) !== this.stamp) continue;
      // (their places in the project file are given on a copy: they count only once it is written)
      const history = rankAll({ ...this.history, ranks: new Map(this.history.ranks) });
      const before = withoutHistory(at?.files ?? this.files), { files: whole } = filesOf(this.state.items, this.blobs, before);
      for (const [p, b] of historyFiles(history, this.blobs)) whole.set(p, b);
      const stamp = await this.store.writeProject(whole, this.stamp);
      if (stamp === null) continue;
      this.stamp = stamp; this.history = history;
      this.shared = new Set(this.state.entries.map((e) => e.id));
      for (const name of copies.names) await this.store.putAway(name).catch(() => {});
      await this.writeOwn();
      await this.tidy().catch(() => {});
      return { ...got, saved: true };
    }
    return { ...got, saved: false };
  }

  /** Put in what the project file and the change files have that is not here. */
  private takeIn(isOpen: boolean): Promise<Got> {
    return this.taking(isOpen, async (problems) => { await this.takeProject(problems); await this.takeChanges(problems); });
  }

  /** Take something in, and put it in the working copy (`isOpen`: there is one already); all of it, or nothing. */
  private async taking(isOpen: boolean, take: (problems: Problem[]) => Promise<void>): Promise<Got> {
    const { history, stamp, shared } = this, problems: Problem[] = [], had = new Set(this.state.entries.map((e) => e.id));
    const back = (): void => { Object.assign(this, { history, stamp, shared }); };
    try {
      await take(problems);
      const brought = this.state.entries.filter((e) => !had.has(e.id));
      if (isOpen && this.history === history) return { isChanged: false, brought, missing: [], problems };
      const old = withoutHistory(this.files), { files, missing } = filesOf(this.state.view(this.who).items, this.blobs, old), isChanged = !isSameFiles(files, old);
      if (isChanged && isOpen) {
        await this.copy.backUp(old);
        if (!(await this.copy.apply(files, old))) { back(); return { isChanged: false, brought: [], missing: [], problems: [{ what: 'later', where: '' }] }; }
      }
      this.files = files;
      return { isChanged, brought, missing, problems };
    } catch (e) { back(); throw e; }
  }

  /** Merge another copy's history in, or say why not. */
  private merge(other: History, blobs: Blobs, where: string, problems: Problem[]): boolean {
    const all: Blobs = new Map([...blobs, ...this.blobs]);
    try { this.history = mergeChecked(this.history, other, all, this.who); } catch (e) { problems.push(problemOf(e, where)); return false; }
    for (const [h, b] of blobs) if (!this.blobs.has(h)) this.blobs.set(h, b);
    return true;
  }

  private async takeProject(problems: Problem[]): Promise<void> {
    const at = await this.store.project();
    // (gone: saved again whole, as it is here)
    if (!at) { this.stamp = null; this.shared = new Set(); return; }
    if (at.stamp === this.stamp) return;
    const got = this.openShared(at.files, problems);
    if (!got || !this.merge(got.history, got.blobs, '', problems)) return;
    this.stamp = at.stamp;
    this.shared = new Set(got.history.state.entries.map((e) => e.id));
  }

  /** Another version of the project file, read as one of this history. */
  private openShared(files: Files, problems: Problem[]): ReturnType<typeof openHistory> | null {
    try {
      const got = openHistory(files);
      if (got.history.id === this.history.id) return got;
      // (saved by a program that knows of no history: what was in the project file before is what it was made from)
      if (!got.had && isSameProject(got.history.state.items, this.state.items)) return openFrom(files, this.history.id, startOf(this.history), this.state.entries.filter((e) => this.shared.has(e.id)), this.history.ranks);
      problems.push({ what: 'other', where: '' });
    } catch (e) { problems.push(problemOf(e, '')); }
    return null;
  }

  /** The change files as they are now; `problems` says which can't be read. */
  private async readAll(problems: Problem[]): Promise<Map<string, ChangeFile>> {
    const out = new Map<string, ChangeFile>();
    for (const { name, stamp } of (await this.store.changeFiles()).filter((f) => f.name.endsWith(CHANGE_FILE_EXT)).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const was = this.read.get(name);
      if (was?.stamp === stamp) { out.set(name, was.file); continue; }
      const bytes = await this.store.readChange(name).catch(() => null), f = bytes ? readChangeFile(bytes) : 'partly';
      if (typeof f === 'string') { problems.push({ what: f === 'partly' ? 'later' : 'newer', where: name }); continue; }
      this.read.set(name, { stamp, file: f });
      out.set(name, f);
    }
    return out;
  }

  private async takeChanges(problems: Problem[]): Promise<void> {
    const sources: { name: string; entries: Entry[] }[] = [], have = new Set(this.state.entries.map((e) => e.id));
    for (const [name, file] of await this.readAll(problems)) {
      if (file.history !== this.history.id) { problems.push({ what: 'other', where: name }); continue; }
      const fresh = file.entries.filter((e) => !have.has(e.id));
      await this.fetch(fresh);
      const { here, missing } = arrived(fresh, this.blobs);
      if (missing.length) problems.push({ what: 'later', where: name });
      // (all of them, those here already too, so that two different ones by one name are found)
      sources.push({ name, entries: [...file.entries.filter((e) => have.has(e.id)), ...here] });
    }
    // everyone's at once, as one person's may be made after another's; one by one when that can't be done
    const isNew = (l: Entry[]): boolean => { const has = new Set(this.state.entries.map((e) => e.id)); return l.some((e) => !has.has(e.id)); };
    const all = sources.flatMap((s) => s.entries);
    if (!isNew(all)) return;
    if (!this.mergeEntries(all, '', [])) {
      // bounded: each round takes at least one of them in
      for (let left = sources, more = true; more && left.length;) {
        more = false;
        const next: typeof sources = [], said: Problem[] = [];
        for (const s of left) {
          const n = this.state.entries.length;
          // (nothing new in it: only whether it says something else by a name that is there)
          this.mergeEntries(s.entries, s.name, isNew(s.entries) ? said : problems);
          if (this.state.entries.length > n) more = true;
          if (isNew(s.entries)) next.push(s);
        }
        left = next;
        if (!more) pushAll(problems, said);
      }
    }
    const said = new Set(problems.map((p) => p.where));
    for (const s of sources) if (!said.has(s.name) && isNew(s.entries)) problems.push({ what: 'later', where: s.name });
  }

  private mergeEntries(entries: readonly Entry[], where: string, problems: Problem[]): boolean {
    const other: History = { id: this.history.id, state: newState(this.state.start), ranks: new Map(this.history.ranks) };
    try {
      const { added } = addEntries(other, [...this.state.entries, ...entries]);
      if (added.length === this.state.entries.length) return true;
    } catch (e) { problems.push(problemOf(e, where)); return false; }
    return this.merge(other, new Map(), where, problems);
  }

  private async fetch(entries: readonly Entry[]): Promise<void> {
    for (const h of new Set(entries.flatMap(filesIn))) {
      if (this.blobs.has(h)) continue;
      const b = await this.store.readFile(h).catch(() => null);
      if (b && hashOf(b) === h) this.blobs.set(h, b);
    }
  }

  /** Second versions of the project file that the synchronized folder made: what is in them, too. `names`: those that are in the history now. */
  private async takeCopies(): Promise<{ got: Got; names: string[] }> {
    const names: string[] = [];
    const got = await this.taking(true, async (problems) => { for (const name of await this.store.copies()) {
      if (!/^(-| \()/.test(name)) continue;
      const whos = [this.who, ...this.state.entries.map((e) => e.who)], isKnown = isConflictCopy(name, whos);
      const files = await this.store.readCopy(name).catch(() => null);
      if (!files) { if (isKnown) problems.push({ what: 'later', where: name }); continue; }
      let its: ReturnType<typeof openHistory>;
      try { its = openHistory(files); } catch { if (isKnown) problems.push({ what: 'damaged', where: name }); continue; }
      // (another project, or one without a history: said, and left alone)
      if (!its.had || its.history.id !== this.history.id) { if (isKnown) problems.push({ what: 'other', where: name }); continue; }
      // (the computer that made it may have changed nothing before that is known here: then it says so itself)
      if (!isKnown && !isConflictCopy(name, its.history.state.entries.map((e) => e.who))) continue;
      if (this.merge(its.history, its.blobs, name, problems)) names.push(name);
    } });
    return { got, names: got.problems.some((p) => p.where === '') ? [] : names };
  }

  private isDone(id: string): boolean { return this.now().getTime() - Date.parse(this.done.get(id) ?? '') > KEEP_DAYS * 86400e3; }

  /** This working copy's own change file: what this person changed, without what has been in the project file long enough. */
  private async writeOwn(): Promise<void> {
    for (const { file } of this.read.values()) for (const [id, at] of file.done) if (!this.done.has(id) || at < this.done.get(id)!) this.done.set(id, at);
    for (const id of this.done.keys()) if (!this.shared.has(id)) this.done.delete(id);
    for (const id of this.shared) if (!this.done.has(id)) this.done.set(id, this.now().toISOString());
    const name = this.ownFile, isOwn = this.state.entries.some((e) => e.who === this.who);
    const entries = isOwn ? this.state.entries.filter((e) => (e.who === this.who || isOutside(e)) && !this.isDone(e.id)) : [], was = this.read.get(name);
    if (!entries.length) { if (was) { await this.store.removeChange(name); this.read.delete(name); this.last = ''; } return; }
    // (the files first: a change file never names one that was not written)
    const start = hashOf(this.start);
    for (const h of [start, ...new Set(entries.flatMap(filesIn))]) { const b = h === start ? this.start : this.blobs.get(h); if (b && !this.written.has(h)) { await this.store.writeFile(h, b); this.written.add(h); } }
    // (also of the entries in this computer's other change files, which are not written any more)
    const ours = new Set([...entries, ...[...this.read].filter(([n]) => this.isOurs(n)).flatMap(([, x]) => x.file.entries)].map((e) => e.id));
    const file: ChangeFile = { history: this.history.id, by: this.me.by, computer: this.me.computer, start, done: new Map([...this.done].filter(([id]) => ours.has(id))), entries };
    const out = writeChangeFile(file);
    if (this.last === hashOf(out)) return;
    await this.store.writeChange(name, out);
    this.last = hashOf(out);
  }
  /** What was last written there. */
  private last = '';
  private isOurs(name: string): boolean { return name.endsWith(` (${this.device})${CHANGE_FILE_EXT}`); }

  /** This computer's change files whose changes have all been in the project file long enough go, and the files that only they named. */
  private async tidy(): Promise<void> {
    const problems: Problem[] = [], all = await this.readAll(problems), old = [...all].filter(([n, f]) => n !== this.ownFile && this.isOurs(n) && f.history === this.history.id && f.entries.every((e) => this.shared.has(e.id) && this.isDone(e.id)));
    for (const [n] of old) { await this.store.removeChange(n); this.read.delete(n); all.delete(n); }
    // (one that can't be read may name any of them)
    if (!old.length || problems.length) return;
    const used = new Set([...all.values()].flatMap((f) => [f.start, ...f.entries.flatMap(filesIn)]));
    for (const h of new Set(old.flatMap(([, f]) => [f.start, ...f.entries.flatMap(filesIn)]))) if (h && !used.has(h)) { await this.store.removeFile(h); this.written.delete(h); }
  }
}
