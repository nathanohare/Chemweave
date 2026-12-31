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
import { differences, newState, type Entry } from '../merge/engine';
import { addEntries, addEntry, copyId, HistoryError, historyFiles, isSameEntry, LostError, mergeChecked, openHistory, OtherHistoryError, plainFiles, rankAll, record, recordOutside, SameEntryError, stateAt, stateOf, withoutHistory, type History } from '../merge/history';
import { besideContent, filesOf, foldersWith, hashOf, isContent, itemsOf, ownerOf, type Blobs, type Files, type Items } from '../merge/items';
import { decisionOn, undoing } from '../merge/record';
import { isObj } from '../merge/registers';
import { FORMAT_VERSION } from '../project';
import { dumpPyJson, parsePyJson } from '../pyjson';
import { arrived, CHANGE_FILE_EXT, filesIn, madeFrom, openFrom, readChangeFile, readStart, startFile, startOf, writeChangeFile, type ChangeFile } from './change-file';

/** How long a change stays in its maker's change file once it is in the project file. */
export const KEEP_DAYS = 14;
/** How often a save starts again because someone else's got in between. */
const TRIES = 5;
/**
 * How coarse a disk's own times can be: FAT keeps them in steps of 2 seconds. A file saved again
 * within the step of the one that was read, and of the same length, has the stamp it had, so a stamp
 * that has not changed is believed only once that step is over (`isSure`).
 */
const CLOCK_STEP_MS = 2000;
/** How long a change file that could not be read is left alone before it is tried again, and the longest that wait becomes. */
const BROKEN_WAIT_MS = 15_000;
const BROKEN_WAIT_MAX_MS = 5 * 60_000;
/** How long the look that follows a check for news may use what that check listed of the Changes folder. */
const LIST_AGAIN_MS = 1000;
/** How long a file beside the project that is no second version of it is left unread (it may be written anew). */
const COPY_AGAIN_MS = 60_000;

/** The shared folder. Reading gives null for what is not there (yet), and throws for what can't be read now. */
export interface Store {
  /** Which of the files that are not the project's content (hidden ones) it writes; not there: all. */
  hidden?: ReadonlySet<string>;
  /** The project file as it is now: `stamp` changes when it does. */
  project(): Promise<{ files: Files; stamp: string; /** It is gone on with (called only once it was found to be this project's, and could be read). */ accept?(): void } | null>;
  /** The project file's stamp alone; null when it isn't there. */
  stamp(): Promise<string | null>;
  /** Put the project file in the place of the one with this stamp (null: there was none). Null when that is not the one there any more. */
  writeProject(files: Files, over: string | null, /** Asked right before it is put there: it is not to be any more (then null). */ isOff?: () => boolean): Promise<string | null>;
  /** The change files in the Changes folder. (Every file is written whole or not at all.) */
  changeFiles(): Promise<{ name: string; stamp: string }[]>;
  readChange(name: string): Promise<Uint8Array | null>;
  writeChange(name: string, bytes: Uint8Array): Promise<void>;
  /** (One that is not there any more is no error; so too for `removeFile`.) */
  removeChange(name: string): Promise<void>;
  /** The SHA-256 of each picture, spectrum and structure that is there. */
  files(): Promise<string[]>;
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

/** Which of these are in the working copy (some at a time: each is asked of the disk). */
async function hasFiles(copy: Copy, paths: readonly string[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (let i = 0; i < paths.length; i += 64) await Promise.all(paths.slice(i, i + 64).map(async (p) => { if (await copy.hasFile!(p)) out.add(p); }));
  return out;
}

/** The working copy: `read` gives it as it is, `backUp` keeps it as it was, `apply` writes it as it is to be (false: it was changed since it was read, so not now; `clash`: it can't hold two files whose names differ only in capitals). */
export interface Copy { read(): Promise<Files>; /** Whether a file of any kind, a hidden one too, is there. */ hasFile?(path: string): Promise<boolean>; backUp(files: Files): Promise<string | null>; /** `backup`: the name of the backup that has `before` in it. */ apply(files: Files, before: Files, backup: string | null): Promise<boolean | { clash: string }>; /** Keep the history that goes with the files as they are now, to go on from after a crash (`resume`). */ remember?(history: Files, who: string): Promise<void> }

/** `computer`: its name; `device`: an ID of this installation; `by`: the person's name. */
export interface Me { by: string; computer: string; device: string }

/** `where`: a change file, a copy, or '' for the project file. `other`: it is of another project. `later`: something has not arrived, or can't be put in now; the next time will do. `names`: two files' names differ only in capitals, and this computer has room for one of them. `older`: the project file was saved from an older copy; what had been saved after that copy was opened was kept. The rest: that source was left as it is. */
export type Problem = { what: 'later' | 'names' | 'older' | 'newer' | 'damaged' | 'other' | 'same-entry' | 'lost'; where: string; detail?: string; /** Read whole, but what it needs has not arrived. */ isWaiting?: boolean; /** Whether it was found while the copies beside the project file were read (they are read only by a save). */ ofCopy?: boolean };
export interface Got {
  /** Whether the working copy was changed. */
  isChanged: boolean;
  /** What came from others. */
  brought: Entry[];
  /** Files that nobody has the bytes of here: the one there before stays. */
  missing: string[];
  problems: Problem[];
  /** Nothing of this person's was saved (Don't Save, or something typed since), but this had come in from others by then: it is to be told. */
  isOff?: boolean;
}
/** What a save that was stopped has to say: what came from others by then, if anything did. */
const stopped = (got: Got): Got | null => (got.isChanged || got.brought.length || got.missing.length || got.problems.length ? { ...got, isOff: true } : null);
export interface Saved extends Got { saved: boolean; /** Whether the copies beside the project file were read this time (only a save reads them). */ sawCopies: boolean }

/** One thing a person does in a review: decide a conflict, take back what an entry changed (`keys`: only these registers of it), or say something about a change. */
export type ReviewStep = { decide: string; choice: 'accept' | 'reject'; note?: string } | { undo: string; keys?: readonly string[]; note?: Entry['note'] } | { note: NonNullable<Entry['note']> };
/** `isIn`: it was done, all that could be. */
export interface Reviewed {
  isIn: boolean;
  isChanged: boolean;
  /** The entries it made. */
  made: string[];
  /** Steps that could not be done: what they were about was settled, or changed again since. */
  left: ReviewStep[];
  /** Registers that stay as they are, as they were changed again since. */
  stuck: string[];
  /** Files that would have to be there and were not kept: nothing was done. */
  missing: string[];
  problems: Problem[];
}

/** (What has letters that are not in A to Z gets a hash in place of them, so that two such names are not one.) */
function slug(s: string): string {
  const t = s.normalize('NFKD').replace(/\p{M}/gu, ''), short = t.split(/[^A-Za-z0-9]+/).filter(Boolean).join('-');
  // eslint-disable-next-line no-control-regex
  if (/[^\x00-\x7f]/.test(t.replace(/[^\p{L}\p{N}]/gu, ''))) return `${short.slice(0, 21)}${short ? '-' : ''}${hashOf(new TextEncoder().encode(t.toUpperCase())).slice(0, 8)}`;
  return short.slice(0, 30) || 'computer';
}
/** A working copy's own ID: new each time a project is opened. The computer's name is in it, as OneDrive names a second version of a file by it. */
export const newWho = (computer: string, random: string): string => `${slug(computer).toUpperCase()}_${random.replace(/[^A-Za-z0-9]/g, '').slice(0, 24)}`;
/** The ID a copy goes on by in another history ("LAPTOP_4c1f", "LAPTOP_4c1f-2", "LAPTOP_4c1f-3"), and the one it had first. */
const nextWho = (who: string): string => { const first = firstWho(who), n = `-${who === first ? 2 : Number(who.slice(first.length + 1)) + 1}`; return first.slice(0, 64 - n.length) + n; };
const firstWho = (who: string): string => who.replace(/(_[^_]*?)-\d+$/, '$1');
/** Whether two working copies are of one computer. */
export const isSameComputer = (a: string, b: string): boolean => computerOf(a) !== '' && computerOf(a) === computerOf(b);
const computerOf = (who: string): string => (who.includes('_') ? who.slice(0, who.lastIndexOf('_')) : '');

/**
 * Whether what follows the project's name in a file's name says it is a second version made by a
 * synchronized folder: OneDrive's "-<a computer's name>" (and a number), of a computer that
 * changed this project; Dropbox's "(… conflicted copy …)". Never one a person named themselves.
 */
export function isConflictCopy(rest: string, whos: Iterable<string>): boolean {
  // (a name in it can have parentheses too)
  if (rest.startsWith(' (') && rest.endsWith(')') && rest.toLowerCase().includes('conflicted copy')) return true;
  const m = /^-(.+?)(?:-\d+)?$/.exec(rest);
  if (!m) return false;
  const names = new Set([...whos].map(computerOf).filter(Boolean));
  return names.has(slug(rest.slice(1)).toUpperCase()) || names.has(slug(m[1]).toUpperCase());
}

/** What files hold, told by a hash. */
const printOf = (files: Files): string => hashOf(new TextEncoder().encode([...files].map(([p, b]) => `${JSON.stringify(p)} ${b.length} ${hashOf(b)}`).sort().join('\n')));
const isSameFiles = (a: Files, b: Files): boolean => a.size === b.size && [...a].every(([p, x]) => { const y = b.get(p); return !!y && (x === y || (x.length === y.length && hashOf(x) === hashOf(y))); });
/** (Whatever else goes wrong with what someone else wrote: it can't be used, and that never stops this person's own work.) */
const whyNot = (e: unknown): Problem['what'] => (e instanceof LostError ? 'lost' : e instanceof SameEntryError ? 'same-entry' : e instanceof OtherHistoryError ? 'other' : e instanceof HistoryError && e.why === 'newer' ? 'newer' : 'damaged');
/** A mark on an error from `Store.readCopy`: the file is no project file, so reading it again gives the same error. */
const NOT_A_PROJECT = 'siNotAProject';
/** Mark an error from `readCopy` as one that reading the file again would give again (see `isNotAProject`). */
export const notAProject = (e: unknown): Error => Object.assign(e instanceof Error ? e : new Error(String(e)), { [NOT_A_PROJECT]: true });
/** Whether `readCopy` said that the file is no project file at all. */
export const isNotAProject = (e: unknown): boolean => typeof e === 'object' && e !== null && (e as Record<string, unknown>)[NOT_A_PROJECT] === true;
const problemOf = (e: unknown, where: string): Problem => ({ what: whyNot(e), where, detail: e instanceof Error ? e.message : String(e) });
/** Whether two are one project, by the compounds and sections in them: at least half of the ones in the smaller (one without any is never the same as one with some). */
function isSameProject(a: Items, b: Items): boolean {
  const [x, y] = [a, b].map((l) => new Set([...l.keys()].map(ownerOf).filter(Boolean)));
  if (!x.size || !y.size) return x.size === y.size;
  return [...x].filter((id) => y.has(id)).length * 2 >= Math.min(x.size, y.size);
}
/** Changes of nobody known, made by another program: like one's own, kept in the change file, as one's own may be made after them. */
const isOutside = (e: Entry): boolean => e.who.startsWith('outside-');

/**
 * The project.json format of a project file that more than one person changed. A Chemweave that
 * knows of no histories opens it read-only, where it would save it without one. It is put on the
 * project file only: a working copy never has it, so it is nobody's change.
 */
export const SHARED_FORMAT = 2;
const PROJECT = 'project.json', FORMAT = /("format_version"\s*:\s*)\d+/;
function formatOf(files: Files): number {
  try { const v: unknown = parsePyJson(new TextDecoder().decode(files.get(PROJECT))); return isObj(v) && typeof v.format_version === 'number' ? v.format_version : 1; } catch { return 1; }
}
function withFormat(files: Files, to: number): Files {
  const enc = new TextEncoder(), was = new TextDecoder().decode(files.get(PROJECT)), text = was.replace(FORMAT, `$1${to}`);
  const bytes = enc.encode(text), out = new Map(files);
  // (the first one in the text is the project's own, or it is written again whole)
  if (formatOf(new Map([[PROJECT, bytes]])) === to) { out.set(PROJECT, bytes); return out; }
  // (as Python reads it: a value can be NaN)
  const v = parsePyJson(was) as Record<string, unknown>;
  v.format_version = to;
  out.set(PROJECT, enc.encode(dumpPyJson(v)));
  return out;
}
/** The project file's files as a working copy has them. One of a format newer than any known here can't be taken in. */
export function lowered(files: Files): Files {
  const format = formatOf(files);
  if (format > SHARED_FORMAT) throw new HistoryError('newer', 'It was saved by a newer version of Chemweave.');
  return format === SHARED_FORMAT ? withFormat(files, FORMAT_VERSION) : files;
}
const raised = (files: Files, isShared: boolean): Files => (isShared && files.has(PROJECT) && formatOf(files) < SHARED_FORMAT ? withFormat(files, SHARED_FORMAT) : files);

export class Session {
  /** Entries in the project file as it was last read or written here. */
  private shared = new Set<string>();
  private stamp: string | null = null;
  /** The change files as last read. */
  private read = new Map<string, { stamp: string; file: ChangeFile; at: number }>();
  /** Since when each entry is in the project file. */
  private done = new Map<string, string>();
  /** Entries that were not in the project file when it was last looked at. */
  private absent = new Set<string>();
  /** The files (by their SHA-256) written to the Changes folder here. */
  private written = new Set<string>();
  /** The files that change files of this computer named which no longer do. */
  private loose = new Set<string>();
  private start: Uint8Array;
  private busy: Promise<unknown> = Promise.resolve();

  private constructor(readonly store: Store, readonly copy: Copy, readonly me: Me, public who: string, private history: History, readonly blobs: Blobs, private files: Files, private readonly now: () => Date) { this.start = startFile(history); }

  get state(): History['state'] { return this.history.state; }
  get historyId(): string { return this.history.id; }
  /** The history, for keeping with the working copy. */
  historyFiles(): Files { return historyFiles(this.history, this.blobs, this.who); }

  /**
   * Open the shared project: `files` are what the working copy starts with. Null when there is no project file.
   * `isTyped`: the working copy is there already, as this file was saved from it, with something changed in it since:
   * that is noted first, beside what the person saw, and only then is what others changed taken in. `saved`: the
   * file as it was saved (Save As), which someone else may have saved again by now: it is gone on from that one.
   * `known`: the changes that were in the file as it was saved, for one saved without its files being at hand.
   */
  static async open(store: Store, copy: Copy, me: Me, o: { who: string; now?: () => Date; isTyped?: boolean; saved?: Files | null; known?: ReadonlySet<string>; /** The working copy has the project's files already. */ isThere?: boolean }): Promise<{ session: Session; files: Files; /** With `isTyped`: the working copy's files as they were read. */ typed: Files | null; got: Got } | null> {
    // (when the reading starts, not when it ends: the stamp is of the file as it was then, and a large project takes a while to read)
    const read = (o.now ?? (() => new Date()))().getTime();
    const at: { files: Files; stamp: string | null; accept?(): void } | null = o.isTyped && o.saved ? { files: o.saved, stamp: null } : await store.project();
    if (!at) return null;
    const its = lowered(at.files), plain = openHistory(its), from = plain.had ? null : await Session.origin(store, its, plain.history.state.items), { history, blobs } = from ?? plain;
    const s = new Session(store, copy, me, o.who, history, blobs, its, o.now ?? (() => new Date()));
    at.accept?.();
    s.keepRest(at.files); s.opened = await s.inCopy(!!o.isThere); s.stamp = at.stamp; s.shared = new Set(history.state.entries.map((e) => e.id)); s.readAt = read;
    // (what was in it before and was replaced or taken out is only in the change files)
    if (from) await s.fetch(history.state.entries);
    // (typed in since, and someone else saved the file again before it was read here: what was typed was typed on the one
    // before theirs, and is noted as that, so that the two are put together and neither takes back the other)
    const before = o.isTyped && !o.saved && o.known ? history.state.entries.findIndex((e) => !o.known!.has(e.id) && !isOutside(e)) : -1;
    if (before >= 0) {
      // (a change known here can stand after one that isn't: every known one is kept)
      const had = history.state.entries.filter((e, i) => o.known!.has(e.id) || (i < before && isOutside(e)));
      s.shared = new Set(had.map((e) => e.id));
      s.history = { ...history, state: stateOf(history.state.start, had), ranks: new Map([...history.ranks].filter(([id]) => s.shared.has(id))) };
      s.stamp = null;
    }
    if (o.isTyped) await s.record();
    const typed = o.isTyped ? s.files : null, got = await s.takeIn(false);
    if (from?.older) { got.problems.push({ what: 'older', where: '' }); await copy.backUp(its); }
    return { session: s, files: s.files, typed, got };
  }

  /** Go on with a working copy that was left by a crash: `history` is what it had kept (`remember`), and `who` it was. What was changed in it since then is this person's. */
  static async resume(store: Store, copy: Copy, me: Me, o: { who: string; history: Files; now?: () => Date }): Promise<{ session: Session; got: Got }> {
    const now = o.now ?? (() => new Date()), files = await copy.read(), { history, blobs } = openHistory(new Map([...withoutHistory(files), ...o.history]), o.who, { by: me.by, at: now().toISOString() });
    const s = new Session(store, copy, me, o.who, history, blobs, files, now);
    await s.fetch(history.state.entries);
    await s.remember();
    const got = await s.takeIn(true);
    // (which of them were in the working copy before the crash isn't known: one that isn't there now counts as deleted)
    s.opened = await s.inCopy(false);
    return { session: s, got };
  }

  /** For a project file with no history: the history it had, as far as the change files know it. */
  private static async origin(store: Store, files: Files, items: Items): Promise<ReturnType<typeof openFrom> | null> {
    const found = new Map<string, { id: string; start: unknown[]; entries: Entry[]; done: Set<string>; by: Map<string, Entry> }>();
    for (const { name } of await store.changeFiles()) {
      if (!name.endsWith(CHANGE_FILE_EXT)) continue;
      const b = await store.readChange(name).catch(() => null), f = b && readChangeFile(b);
      if (!f || typeof f === 'string' || !f.start) continue;
      const key = `${f.history} ${f.start}`;
      let x = found.get(key);
      if (!x) { const s = await store.readFile(f.start).catch(() => null), start = s && hashOf(s) === f.start ? readStart(s) : null; if (!start) continue; found.set(key, (x = { id: f.history, start, entries: [], done: new Set(), by: new Map() })); }
      // (one that says something else by a name that is there is left out, and all that its file has after it)
      const clash = f.entries.findIndex((e) => { const was = x.by.get(e.id); return !!was && !isSameEntry(e, was); });
      for (const e of clash < 0 ? f.entries : f.entries.slice(0, clash)) if (!x.by.has(e.id)) { x.by.set(e.id, e); x.entries.push(e); }
      for (const id of f.done.keys()) x.done.add(id);
    }
    // the one with the most in it, should there be two
    for (const [, { id, start, entries, done }] of [...found].sort((a, b) => b[1].entries.length - a[1].entries.length || (a[0] < b[0] ? -1 : 1))) try {
      const { history: h } = openFrom(new Map(), id, start), was: History = { id, state: newState(h.state.start), ranks: new Map() };
      addEntries(was, entries);
      if (isSameProject(was.state.items, items)) return openFrom(files, id, start, was.state.entries, new Map(), done);
    } catch { /* not one that can be read: left out */ }
    return null;
  }

  /** The end of the names of the change files made here. */
  private get device(): string { return `${slug(this.me.computer)}-${slug(this.me.device).slice(0, 8)}`; }
  /** The name of this working copy's own change file: the same one when it goes on with another history, as what it says there replaces what it said before. */
  get ownFile(): string { return `${slug(this.me.by)} ${firstWho(this.who).slice(this.who.lastIndexOf('_') + 1)} (${this.device})${CHANGE_FILE_EXT}`; }

  /** Keep the history beside the working copy (also by whoever opened it, once `files` are written there). What can't be kept now is kept the next time: this person's work never waits for it. */
  async remember(): Promise<void> { await this.copy.remember?.(this.historyFiles(), this.who).catch(() => {}); }

  /** How many turns are asked for and not over. */
  private waiting = 0;
  /** Whether it is doing something, or has something to do yet. */
  get isWorking(): boolean { return this.waiting > 0; }

  /** How many turns have been taken: the listing of a check for news is for the turn that follows it (listChanges). */
  private turns = 0;
  /** One at a time, each after the one before it. */
  private inTurn<T>(f: () => Promise<T>): Promise<T> {
    this.waiting++;
    const next = this.busy.then(async () => { this.turns++; return f(); }).finally(() => { this.waiting--; });
    this.busy = next.catch(() => {});
    return next;
  }

  /** The project file as it was last found to hold just what it is to (its stamp), and with how many changes. */
  private made: { stamp: string; count: number } | null = null;

  /** Whether every change made in this copy is in the project file. */
  get isOwnIn(): boolean { return this.stamp !== null && this.state.entries.every((e) => (e.who !== this.who && !isOutside(e)) || this.shared.has(e.id)); }

  /** Whether every change that is here is in the project file. */
  get isWhole(): boolean { return this.stamp !== null && this.state.entries.every((e) => this.shared.has(e.id)); }

  /** The stamps of the project file ('') and the change files as they were last looked at, whether or not they could be used. */
  private looked = new Map<string, string | null>();
  /** Whether the project file and the others' change files are as they were at the last look. */
  async isCurrent(): Promise<boolean> {
    const took = this.now().getTime(), now = await this.store.changeFiles(), at = await this.store.stamp(), theirs = now.filter((f) => f.name.endsWith(CHANGE_FILE_EXT) && f.name !== this.ownFile);
    const is = (at === this.stamp || (this.looked.has('') && this.looked.get('') === at))
      // (a stamp the disk's own step could be hiding a save in: looked at again, which is what settles it)
      // (one that could not be read is of the step it was tried in, not of the step of the read before it)
      && this.isSure(at, this.tried.get('') === undefined || this.looked.get('') !== at ? this.readAt : Math.max(this.readAt, this.tried.get('')!))
      && theirs.length === [...this.looked.keys()].filter((n) => n && n !== this.ownFile).length
      // (a change file's stamp says as little while the step it was read in is on: AutoSave goes through these)
      && theirs.every((f) => this.looked.get(f.name) === f.stamp && this.isSure(f.stamp, Math.max(this.read.get(f.name)?.at ?? 0, this.tried.get(f.name) ?? 0)));
    // (what it listed is for the look this answer brings on, so that one look lists the folder once)
    this.listed = is ? null : { at: took, turn: this.turns, files: now };
    return is;
  }

  /** Note what this person changed in the working copy. False, and nothing noted: `isOff` says it is not to be any more. */
  private async record(isOff?: () => boolean): Promise<boolean> {
    const files = await this.copy.read();
    if (isOff?.()) return false;
    const { items, blobs } = itemsOf(files);
    for (const [h, b] of blobs) if (!this.blobs.has(h)) this.blobs.set(h, b);
    record(this.state, { who: this.who, by: this.me.by, at: this.now().toISOString() }, items);
    this.files = files;
    await this.remember();
    return true;
  }

  /** AutoSave: this person's changes to their change file, the others' into the working copy. Null, with nothing written: `isOff` (asked once the copy is read, and before it is written) says this is not to be done any more. */
  keep(isOff?: () => boolean): Promise<Got | null> {
    return this.inTurn(() => this.unlessOff(isOff, async () => {
      if (!(await this.record(isOff)) || isOff?.()) return null;
      await this.writeOwn(isOff);
      if (isOff?.()) return null;
      const got = await this.takeIn(true, isOff);
      // (Don't Save chosen while others' changes came in)
      return isOff?.() ? stopped(got) : got;
    }));
  }

  /** What `run` does; one that `isOff` stopped leaves this person's change file as it was before it. */
  private async unlessOff<T extends Got>(isOff: (() => boolean) | undefined, run: () => Promise<T | null>): Promise<T | null> {
    if (!isOff) return run();
    const name = this.ownFile, was = await this.store.readChange(name).catch(() => undefined);
    let got: T | null = null;
    try { got = await run(); } finally {
      if ((got === null || got.isOff) && isOff() && was !== undefined) {
        const now = await this.store.readChange(name).catch(() => null);
        if (now && !was) await this.store.removeChange(name).catch(() => {});
        else if (now && was && hashOf(now) !== hashOf(was)) await this.store.writeChange(name, was).catch(() => {});
      }
    }
    return got;
  }

  /** Save: as AutoSave, and then the project file with everyone's changes in it. Null, or `isOff` in what is given: `isOff` said meanwhile that this is not to be done any more, and nothing was written after that. */
  save(): Promise<Saved>;
  save(isOff: (() => boolean) | undefined): Promise<Saved | null>;
  save(isOff?: () => boolean): Promise<Saved | null> { return this.inTurn(() => this.unlessOff(isOff, () => this.saveNow(isOff))); }

  private async saveNow(isOff?: () => boolean): Promise<Saved | null> {
    if (!(await this.record(isOff)) || isOff?.()) return null;
    await this.writeOwn(isOff);
    if (isOff?.()) return null;
    let got = await this.takeIn(true, isOff);
    // (what was wrong with the project file, or had not arrived, is so until it is read again)
    const add = (more: Got, isRead: boolean): void => {
      const where = new Set(more.problems.map((p) => p.where).filter(Boolean));
      got = { isChanged: got.isChanged || more.isChanged, brought: [...got.brought, ...more.brought], missing: [...new Set([...got.missing, ...more.missing])], problems: [...got.problems.filter((p) => !where.has(p.where) && (!isRead || p.what === 'older' || (p.where && p.what !== 'later'))), ...more.problems] };
    };
    const off = (): Saved | null => { const g = stopped(got); return g && { ...g, saved: false, sawCopies: false }; };
    for (let i = 0; i < TRIES; i++) {
      if (isOff?.()) return off();
      const now = await this.store.stamp();
      if (now !== this.stamp || !this.isSure(now)) add(await this.takeIn(true, isOff), true);
      if (isOff?.()) return off();
      const copies = await this.takeCopies();
      if (copies.got.isChanged || copies.got.brought.length || copies.got.problems.length) add(copies.got, false);
      // (never over a project file whose changes are not all in this one, nor while the working copy can't take them)
      if (got.problems.some((p) => p.where === '' && p.what !== 'older')) return isOff?.() ? off() : { ...got, saved: false, sawCopies: true };
      // (nothing new for it: not read nor written, so the folder has nothing to send, nor to make a second version of)
      if (this.made && !copies.names.size && this.made.stamp === this.stamp && this.isSure(this.stamp) && this.made.count === this.state.entries.length && await this.store.stamp() === this.stamp) {
        if (isOff?.()) return off();
        await this.tidy(this.whole(this.history, null)).catch(() => {});
        return { ...got, saved: true, sawCopies: true };
      }
      const read = this.now().getTime();
      const at = await this.store.project().catch(() => null);
      if (isOff?.()) return off();
      if ((at?.stamp ?? null) !== this.stamp) continue;
      // (their places in the project file are given on a copy: they count only once it is written)
      const history = rankAll({ ...this.history, ranks: new Map(this.history.ranks) });
      const whole = this.whole(history, at?.files ?? null);
      // (nothing new in it: not written, so the folder has nothing to send, nor to make a second version of)
      const wrote = this.now().getTime();
      const stamp = at && (!this.state.entries.length || isSameFiles(whole, at.files)) ? at.stamp : isOff?.() ? null : await this.store.writeProject(whole, this.stamp, isOff);
      if (stamp === null) continue;
      // (the project file is as this one left it, read just now or written just now: a stamp of that
      // moment's own step is no news, and one of a step after it is)
      this.stamp = stamp; this.readAt = stamp === at?.stamp ? read : wrote; this.history = history;
      this.shared = new Set(this.state.entries.map((e) => e.id));
      this.made = { stamp, count: this.shared.size };
      for (const [name, read] of copies.names) {
        // (one the synchronized folder wrote again since it was read stays, for the next save to take in)
        const now = await this.store.readCopy(name).catch(() => null);
        if (now && printOf(now) === read) await this.store.putAway(name).catch(() => {});
      }
      await this.writeOwn();
      await this.tidy(whole).catch(() => {});
      return { ...got, saved: true, sawCopies: true };
    }
    if (isOff?.()) return off();
    return { ...got, saved: false, sawCopies: true };
  }

  /** What the project file is to hold: everyone's changes and the history. `there`: what it holds now. */
  private whole(history: History, there: Files | null, rest = this.rest): Files {
    const { files } = filesOf(this.state.items, this.blobs, withoutHistory(there ? lowered(there) : new Map([...rest, ...this.files])));
    for (const [p, b] of historyFiles(history, this.blobs)) files.set(p, b);
    return raised(files, (there !== null && formatOf(there) >= SHARED_FORMAT) || this.isOfSeveral);
  }
  /** Whether more than one person changed it (by their names and their computers': two people can both be "user"). */
  private get isOfSeveral(): boolean { return new Set(this.state.entries.filter((e) => !isOutside(e)).map((e) => `${e.by} ${computerOf(e.who)}`)).size > 1; }

  /** What the last Save As wrote, for going on in that file. */
  savedAs: Files | null = null;

  /** Save As: the project and its history in another project file, which then goes its own way. `isPlain`: without its history, as it is shown here. `over`: what was there when it was chosen (looked at now when not given). False when something else was written there meanwhile. */
  saveTo(store: Store, isPlain = false, over?: string | null): Promise<boolean> {
    return this.inTurn(async () => {
      // (without the history, the copy is read only: this project's own history gets nothing new by it)
      const plain = isPlain ? await this.copy.read() : null;
      if (!plain) await this.record();
      // (a hidden file taken out of the project since it was opened is not put back)
      // (only of this file: undoing Empty Trash brings it back into the project)
      // (one that came with someone else's save is not in the working copy, which only takes the project's own content: it goes along)
      const { copy } = this, rest = new Map(this.rest);
      // (but not one in the folder of something that was deleted here since; one in a folder that was moved is in it there)
      const beside = besideContent([...(plain ?? this.files).keys()], this.restFolders), mine = [...rest.keys()].filter((p) => this.opened.has(p));
      const isThere = copy.hasFile ? await hasFiles(copy, [...new Set(mine.flatMap((p) => [p, beside(p).to]))]) : null;
      let hidden: Set<string> | null = null;
      for (const [p, bytes] of [...rest]) {
        const { to, isGone, isOrphan } = beside(p), isMine = this.opened.has(p);
        // (one of something deleted for good before the project was opened came back with the project file)
        if (isOrphan || (isMine ? isThere && !isThere.has(p) && !isThere.has(to) : isGone)) { rest.delete(p); continue; }
        if (to === p || rest.has(to)) continue;
        rest.delete(p); rest.set(to, bytes);
        if (store.hidden?.has(p)) (hidden ??= new Set(store.hidden)).add(to);
      }
      if (hidden) store.hidden = hidden;
      const was = over === undefined ? await store.stamp() : over;
      if (plain) return (await store.writeProject(plainFiles(new Map([...rest, ...plain])), was)) !== null;
      // (a history of its own from here on: the synchronized folder's second versions of the one, and the change files of the other, never go into this one)
      const id = copyId(this.history.id);
      const whole = this.whole(rankAll({ ...this.history, id, ranks: new Map(this.history.ranks) }), null, rest), isSaved = (await store.writeProject(whole, was)) !== null;
      this.savedAs = isSaved ? whole : null;
      return isSaved;
    });
  }

  /** Put in what the project file and the change files have that is not here. */
  private async takeIn(isOpen: boolean, isOff?: () => boolean): Promise<Got> {
    const { id } = this.history, had = this.shared;
    let isStopped = false;
    const got = await this.taking(isOpen, async (problems) => { await this.takeProject(problems); isStopped = !!isOff?.(); if (!isStopped) await this.takeChanges(problems); }, () => isStopped);
    // (also when something is not in the project file any more: it may have left the change file long ago)
    if (this.history.id !== id || [...had].some((x) => !this.shared.has(x))) await this.writeOwn(isOff);
    return got;
  }

  /** Take something in, and put it in the working copy (`isOpen`: there is one already); all of it, or nothing. */
  private async taking(isOpen: boolean, take: (problems: Problem[]) => Promise<void>, isStopped?: () => boolean): Promise<Got> {
    const { history, stamp, shared, start, who, readAt } = this, looked = this.looked.get(''), problems: Problem[] = [], had = new Set(this.state.entries.map((e) => e.id));
    // (`readAt` with the rest: a take that was rolled back read nothing that stands, so the next look asks again)
    const back = (): void => { Object.assign(this, { history, stamp, shared, start, who, readAt }); };
    try {
      await take(problems);
      // (stopped before it was all read: nothing comes into the working copy)
      // (nor does the next look take the project file for looked at)
      if (isStopped?.()) { back(); if (looked === undefined) this.looked.delete(''); else this.looked.set('', looked); return { isChanged: false, brought: [], missing: [], problems }; }
      const brought = this.state.entries.filter((e) => e.who !== this.who && !had.has(e.id));
      if (isOpen && this.history === history) return { isChanged: false, brought, missing: [], problems };
      const old = withoutHistory(this.files), { files, missing } = filesOf(this.state.view(this.who).items, this.blobs, old), isChanged = !isSameFiles(files, old);
      if (isChanged && isOpen) {
        const isIn = await this.copy.apply(files, old, await this.copy.backUp(old));
        // (what was found before this is still so: it is said with the one that stopped it, not in its place)
        if (isIn !== true) { back(); return { isChanged: false, brought: [], missing: [], problems: [...problems, isIn ? { what: 'names', where: '', detail: isIn.clash } : { what: 'later', where: '' }] }; }
      }
      this.files = files;
      if (isOpen) await this.remember();
      return { isChanged, brought, missing, problems };
    } catch (e) { back(); throw e; }
  }

  /**
   * What this person decides about others' changes: into the history and the working copy, all of
   * it or nothing. It goes to the others as what they type does, with the next AutoSave or Save.
   * `isWhole`: nothing is done when any of it can't be.
   */
  review(steps: readonly ReviewStep[], isWhole = false): Promise<Reviewed> {
    return this.inTurn(async () => {
      await this.record();
      const made: string[] = [], left: ReviewStep[] = [], stuck = new Set<string>(), missing: string[] = [], me = { who: this.who, by: this.me.by, at: this.now().toISOString() };
      const got = await this.taking(true, async (problems) => {
        // (on a copy: a history that is in use is never changed by what may not be done)
        const s = stateAt(this.state, this.state.entries.length), next: History = { ...this.history, state: s };
        for (const step of steps) {
          let e: Entry | null = null;
          if ('decide' in step) {
            const c = s.conflicts.find((x) => x.id === step.decide);
            // (someone else decided meanwhile: that stands, until it is opened again)
            if (c?.state === 'open') e = addEntry(s, me, { decisions: [decisionOn(s, c, step.choice, step.note)] });
          } else if ('undo' in step) {
            const was = s.entries.find((x) => x.id === step.undo);
            if (was) {
              const { stuck: stays, ...draft } = undoing(s, this.who, was, step.keys ? was.changes.filter((c) => step.keys!.includes(c.key)) : was.changes);
              for (const k of stays) stuck.add(k);
              // (that a structure and its data were looked at changes nothing: taken back by saying the other)
              const checked = draft.changes.length ? [] : (was.decisions ?? []).filter((d) => d.was.kind === 'check').flatMap((d) => { const c = s.conflicts.find((x) => x.id === d.conflict); return c ? [decisionOn(s, c, d.choice === 'accept' ? 'reject' : 'accept')] : []; });
              if (draft.changes.length || checked.length) e = addEntry(s, me, { ...draft, decisions: checked, undid: was.id, note: step.note });
            }
          } else e = addEntry(s, me, { note: step.note });
          if (e) made.push(e.id); else left.push(step);
        }
        if (!made.length || (isWhole && (left.length || stuck.size))) { made.length = 0; return; }
        const had = [this.state.items, this.state.view(this.who).items];
        for (const items of [s.items, s.view(this.who).items]) for (const [k, it] of items) {
          if (it.kind === 'blob' && had.every((x) => x.get(k)?.value !== it.value)) for (const [name, hash] of JSON.parse(it.value) as [string, string][]) if (!this.blobs.has(hash) && !missing.includes(name)) missing.push(name);
        }
        if (missing.length) return;
        this.merge(next, new Map(), '', problems);
      });
      const isIn = made.length > 0 && !missing.length && !got.problems.length;
      return { isIn, isChanged: got.isChanged, made: isIn ? made : [], left, stuck: [...stuck], missing, problems: got.problems };
    });
  }

  /** Merge another copy's history in, or say why not. */
  private merge(other: History, blobs: Blobs, where: string, problems: Problem[]): boolean {
    const all: Blobs = new Map([...blobs, ...this.blobs]);
    try { this.history = mergeChecked(this.history, other, all, this.who); } catch (e) { problems.push(problemOf(e, where)); return false; }
    for (const [h, b] of blobs) if (!this.blobs.has(h)) this.blobs.set(h, b);
    return true;
  }

  /** When the project file was last read: a stamp from the disk's own step around it says nothing (CLOCK_STEP_MS). */
  private readAt = 0;
  /** Whether a stamp that has not changed means that the file has not: not while it could be saved again within the step it was read in. */
  private isSure(stamp: string | null, readAt = this.readAt): boolean {
    const at = Number(/^(\d+):/.exec(stamp ?? '')?.[1]) / 1e6;
    // (a folder whose stamps say no time: they are what it has, and they are believed. One whose times are
    // ahead of this computer's keeps another clock, which this can't follow: its steps are left to it.)
    // (nothing read yet (0): nothing to be sure of either)
    return !Number.isFinite(at) || (readAt > 0 && (at > readAt + CLOCK_STEP_MS || at + CLOCK_STEP_MS <= readAt));
  }

  private async takeProject(problems: Problem[]): Promise<void> {
    // (when the reading starts, not when it ends: the stamp is of the file as it was then, and a large project takes a while to read)
    const readAt = this.now().getTime();
    // (its stamp first: reading a large project takes a while, and mostly nothing is new in it)
    const now = this.stamp !== null ? await this.store.stamp() : await this.store.stamp().catch(() => null);
    if (this.stamp !== null && now === this.stamp && this.isSure(now)) { this.looked.set('', this.stamp); return; }
    let at: Awaited<ReturnType<Store['project']>>;
    try { at = await this.store.project(); } catch (e) {
      // (half arrived, or broken: this person's work goes on, and it is read again once it changes; by the stamp from before it was read, as a whole one may have come since)
      // (`readAt` stays where it was: nothing of the file was read. When it was tried is kept instead, so that
      // the stamp it had then is looked at again until that step is over, as a read one is.)
      this.looked.set('', now);
      this.tried.set('', readAt);
      problems.push({ what: 'damaged', where: '', detail: e instanceof Error ? e.message : String(e) });
      return;
    }
    this.looked.set('', at?.stamp ?? null);
    // (gone: saved again whole, as it is here)
    if (!at) { this.tried.delete(''); this.readAt = readAt; this.stamp = null; this.shared = new Set(); return; }
    // (the same stamp from the step the file was read in BEFORE this one says nothing: what was read is
    // looked at, which is what settles it. Measured from that read, not from this one, which is always within its own step.)
    if (at.stamp === this.stamp && this.isSure(at.stamp)) { this.tried.delete(''); this.readAt = readAt; return; }
    const got = await this.openShared(at.files, problems);
    // (turned away (an archive that can't be opened, a merge that was rolled back): what it holds is still unread,
    // so `readAt` stays where it was and the next look asks about this stamp again)
    if (!got || !(got.history.id === this.history.id ? this.merge(got.history, got.blobs, '', problems) : this.adopt(got, problems))) { this.tried.set('', readAt); return; }
    this.keepRest(at.files);
    at.accept?.();
    this.tried.delete('');
    this.readAt = readAt;
    this.stamp = at.stamp;
    this.shared = new Set(got.history.state.entries.map((e) => e.id));
  }

  /** What the project file has that is not the project's content (hidden files, the Word snapshot): it goes along when the project is saved to another file. */
  private rest: Files = new Map();
  /** Those of them that the project was opened with, so that are in the working copy unless taken out there. */
  private opened = new Set<string>();
  private async inCopy(isThere: boolean): Promise<Set<string>> {
    const all = [...this.rest.keys()], { copy } = this;
    if (!isThere || !copy.hasFile) return new Set(all);
    // (saved again by someone else before it was opened here: a file that came with it is not in the working copy)
    return hasFiles(copy, all);
  }
  /** The folders that had content as those came. */
  private restFolders: ReadonlySet<string> = new Set();
  private keepRest(files: Files): void {
    this.rest = new Map([...withoutHistory(files)].filter(([p]) => !isContent(p)));
    // (the hidden files of a folder that was deleted stay in the project file: that the folder had content is still known)
    const had = this.restFolders;
    this.restFolders = new Set([...foldersWith([...files.keys()].filter(isContent)), ...[...foldersWith(this.rest.keys())].filter((x) => had.has(x))]);
  }

  /** Another version of the project file, read as one of this history. */
  private async openShared(raw: Files, problems: Problem[]): Promise<ReturnType<typeof openHistory> | null> {
    try {
      const files = lowered(raw);
      const got = openHistory(files);
      if (got.history.id === this.history.id) {
        // (the project as it was before anyone's changes, saved again)
        if (!got.had && this.shared.size) problems.push({ what: 'older', where: '' });
        return got;
      }
      if (got.had && isSameProject(got.history.state.items, this.state.items)) return got;
      // (saved by a program that knows of no history: what was in the project file before is what it was made from)
      if (!got.had && isSameProject(got.history.state.items, this.state.items)) {
        const its = openFrom(files, this.history.id, startOf(this.history), this.state.entries, this.history.ranks, this.shared);
        // (not all of it was taken: it can be opened from the backups)
        if (its.older) { problems.push({ what: 'older', where: '' }); await this.copy.backUp(files); }
        return its;
      }
      problems.push({ what: 'other', where: '' });
    } catch (e) { problems.push(problemOf(e, '')); }
    return null;
  }

  /**
   * Go on with the history the project file has now, which is of this project but not this one:
   * two people opened it for the first time from different versions, or its history was lost. What
   * this copy has that the other history's start hasn't is one change of this person in it, and
   * the other side of each conflict that is open here is one beside it, so that it still waits.
   * They are by a new `who`: this copy may have been in that history before, and changed something
   * else there under the same name.
   */
  private adopt(theirs: { history: History; blobs: Blobs }, problems: Problem[]): boolean {
    const { history, start, who } = this, items = theirs.history.state.start, was: History = { id: history.id, state: newState(this.state.start), ranks: new Map(history.ranks) };
    let me = nextWho(who);
    // (after a crash it may have been there already by a name it doesn't know of)
    // bounded: once for each name that is there
    for (const all = new Set([...theirs.history.state.entries, ...[...this.read.values()].flatMap((f) => (f.file.history === theirs.history.id ? f.file.entries : []))].map((e) => e.who)); all.has(me);) me = nextWho(me);
    try {
      addEntries(was, this.state.entries.filter((e) => this.shared.has(e.id)), history.ranks);
      const from: History = { ...was, state: newState(this.state.start) };
      addEntries(from, madeFrom(was, items), history.ranks);
      recordOutside(from.state, items);
      const all: Blobs = new Map([...theirs.blobs, ...this.blobs]), both = mergeChecked(history, from, all, this.who).state, mine = both.view(this.who).items;
      const next: History = { id: theirs.history.id, state: newState(items), ranks: new Map() }, at = this.now().toISOString();
      const sides = [{ by: '', items: both.items }, ...both.conflicts.filter((c) => c.state === 'open' && c.kind !== 'check').map((c) => {
        const t = stateAt(both, both.entries.length), side = 'outside-side';
        addEntry(t, { who: side, by: '', at: '' }, { decisions: [decisionOn(t, c, 'accept')] });
        return { by: c.by, items: t.view(side).items };
      })].filter((x) => differences(x.items, mine).length).map((x, i) => ({ ...x, who: `outside-${hashOf(new TextEncoder().encode(`${me} ${next.id} ${i}`)).slice(0, 16)}` }));
      const each = [{ by: this.me.by, items: mine, who: me }, ...sides];
      for (const x of each) {
        const t = newState(items), same = (k: string): boolean => items.get(k)?.value === x.items.get(k)?.value;
        // (what one side has as the other history starts would be no change of theirs, and the other side would just replace it: said as one, back from the other's)
        for (const o of each) if (differences(x.items, o.items).some(same)) record(t, { who: x.who, by: x.by, at }, o.items);
        record(t, { who: x.who, by: x.by, at }, x.items);
        addEntries(next, t.entries);
      }
      this.history = next; this.start = startFile(next); this.who = me;
    } catch (e) { problems.push(problemOf(e, '')); return false; }
    if (this.merge(theirs.history, theirs.blobs, '', problems)) return true;
    this.history = history; this.start = start; this.who = who;
    return false;
  }

  /**
   * The Changes folder as it is. The look that follows the check for news uses what that check listed,
   * so that one look lists the folder once: on a network folder each listing costs a turn of its own.
   */
  private listed: { at: number; turn: number; files: { name: string; stamp: string }[] } | null = null;
  private async listChanges(): Promise<{ name: string; stamp: string }[]> {
    const was = this.listed;
    this.listed = null;
    // (of the turn before this one, and not long ago: any other check was not for this look, so the folder is listed again)
    const isMine = was && was.turn === this.turns - 1 && this.now().getTime() - was.at <= LIST_AGAIN_MS;
    if (isMine) { this.listedAt = was!.at; return was!.files; }
    this.listedAt = this.now().getTime();
    return this.store.changeFiles();
  }
  /** When the listing the change files are being read from was taken: their stamps are of that moment (`isSure`). */
  private listedAt = 0;
  /** When each change file, and the project file ('', when it could not be read), was last tried: one that can't be read yet is of its own step too. */
  private tried = new Map<string, number>();
  /** A change file that could not be read, by the stamp it had then: tried again after `wait`, which doubles, so a file that stays broken is not read at every look. */
  private broke = new Map<string, { stamp: string; at: number; wait: number; what: Problem['what'] }>();

  /** The change files as they are now; `problems` says which can't be read. */
  private async readAll(problems: Problem[]): Promise<Map<string, ChangeFile>> {
    const out = new Map<string, ChangeFile>(), all = await this.listChanges(), names = new Set(all.map((f) => f.name));
    for (const n of [...this.read.keys()]) if (!names.has(n)) this.read.delete(n);
    for (const n of [...this.tried.keys()]) if (n && !names.has(n)) this.tried.delete(n);
    for (const n of [...this.broke.keys()]) if (!names.has(n)) this.broke.delete(n);
    this.looked = new Map([['', this.looked.get('') ?? null], ...all.filter((f) => f.name.endsWith(CHANGE_FILE_EXT)).map((f): [string, string] => [f.name, f.stamp])]);
    for (const { name, stamp } of all.filter((f) => f.name.endsWith(CHANGE_FILE_EXT)).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const was = this.read.get(name);
      // (a stamp from the disk's own step around the last read says nothing: the file is read again until the step is over)
      if (was?.stamp === stamp && this.isSure(stamp, was.at)) { out.set(name, was.file); continue; }
      // (one that broke and has not changed since is left alone for a while, instead of being read at every look;
      // what was read of it before, if anything, stays until it can be read again)
      const broke = this.broke.get(name);
      if (broke && broke.stamp === stamp && this.listedAt < broke.at + broke.wait) { problems.push({ what: broke.what, where: name }); continue; }
      const bytes = await this.store.readChange(name).catch(() => null), f = bytes ? readChangeFile(bytes) : 'partly';
      this.tried.set(name, this.listedAt);
      if (typeof f === 'string') {
        const wait = broke && broke.stamp === stamp ? Math.min(broke.wait * 2, BROKEN_WAIT_MAX_MS) : BROKEN_WAIT_MS;
        const what = f === 'partly' ? 'later' as const : f;
        this.broke.set(name, { stamp, at: this.listedAt, wait, what });
        problems.push({ what, where: name });
        continue;
      }
      this.broke.delete(name);
      this.read.set(name, { stamp, file: f, at: this.listedAt });
      out.set(name, f);
    }
    return out;
  }

  private async takeChanges(problems: Problem[]): Promise<void> {
    const sources: { name: string; entries: Entry[] }[] = [], have = new Set(this.state.entries.map((e) => e.id));
    for (const [name, file] of await this.readAll(problems)) {
      // (its own is written again when this copy went on with another history)
      if (file.history !== this.history.id && name === this.ownFile) continue;
      if (file.history !== this.history.id) { problems.push({ what: 'other', where: name }); continue; }
      for (const e of file.entries) if (!this.shared.has(e.id)) this.absent.add(e.id);
      const fresh = file.entries.filter((e) => !have.has(e.id));
      await this.fetch(fresh);
      const { here, missing } = arrived(fresh, this.blobs);
      if (missing.length) problems.push({ what: 'later', where: name, isWaiting: true });
      // (all of them, those here already too, so that two different ones by one name are found)
      sources.push({ name, entries: [...file.entries.filter((e) => have.has(e.id)), ...here] });
    }
    // everyone's at once, as one person's may be made after another's; one by one when that can't be done
    const isNew = (l: Entry[]): boolean => { const has = new Set(this.state.entries.map((e) => e.id)); return l.some((e) => !has.has(e.id)); };
    const all = sources.flatMap((s) => s.entries);
    if (!isNew(all)) {
      // (nothing new, but one may say something else by a name that is there)
      const by = new Map(this.state.entries.map((e) => [e.id, e]));
      for (const s of sources) if (s.entries.some((e) => !isSameEntry(e, by.get(e.id)!))) this.mergeEntries(s.entries, s.name, problems);
      return;
    }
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
    for (const s of sources) if (!said.has(s.name) && isNew(s.entries)) problems.push({ what: 'later', where: s.name, isWaiting: true });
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

  /** Second versions of the project file that the synchronized folder made: what is in them, too. `names`: those that are in the history now, as they were read. */
  private async takeCopies(): Promise<{ got: Got; names: Map<string, string> }> {
    // (what each held, to know it by: a large project's copies are not kept whole while it is written)
    const names = new Map<string, string>();
    const got = await this.taking(true, async (problems) => { for (const name of await this.store.copies()) {
      if (!/^(-| \()/.test(name)) continue;
      const whos = [this.who, ...this.state.entries.map((e) => e.who)], isKnown = isConflictCopy(name, whos);
      // (one that a person named: read once, for whether the computer it may be named by is in it)
      const not = this.notCopies.get(name);
      if (!isKnown && not !== undefined && this.now().getTime() < not) continue;
      // (a file that is no project file at all is not read again for a while, as one whose history rules it out)
      const files = await this.store.readCopy(name).catch((e: unknown) => { if (!isKnown && isNotAProject(e)) this.notCopies.set(name, this.now().getTime() + COPY_AGAIN_MS); return null; });
      if (!files) { if (isKnown) problems.push({ what: 'later', where: name }); continue; }
      let its: ReturnType<typeof openHistory>;
      // (one that can't be read, or that is of another project: not read again for a while, since every save
      // would otherwise read every file a person named like the project, which is slow on a network folder)
      try { its = openHistory(lowered(files)); } catch (e) { if (isKnown) problems.push(problemOf(e, name)); else this.notCopies.set(name, this.now().getTime() + COPY_AGAIN_MS); continue; }
      // (another project, or one without a history: said, and left alone)
      if (!its.had || its.history.id !== this.history.id) { if (isKnown) problems.push({ what: 'other', where: name }); else this.notCopies.set(name, this.now().getTime() + COPY_AGAIN_MS); continue; }
      // (the computer that made it may have changed nothing before that is known here: then it says so itself)
      if (!isKnown && !isConflictCopy(name, its.history.state.entries.map((e) => e.who))) { this.notCopies.set(name, Infinity); continue; }
      if (this.merge(its.history, its.blobs, name, problems)) names.set(name, printOf(files));
    } });
    // (a clash in the working copy while the copies were being read belongs to them: it is said again only when they are read again)
    const problems = got.problems.map((p): Problem => (p.what === 'names' && !p.where ? { ...p, ofCopy: true } : p));
    return { got: { ...got, problems }, names: problems.some((p) => p.where === '') ? new Map() : names };
  }

  /** Copies read and of no use, by when they may be read again (Infinity: their own history says they never are). */
  private notCopies = new Map<string, number>();

  private isDone(id: string): boolean { return this.now().getTime() - Date.parse(this.done.get(id) ?? '') > KEEP_DAYS * 86400e3; }

  /** This working copy's own change file: what this person changed, without what has been in the project file long enough. `isOff` (asked before each thing is written): it is not to be written any more. */
  private async writeOwn(isOff?: () => boolean): Promise<void> {
    // (one that was gone from the project file and is in it again counts from now; of two times the later one, which only keeps it longer)
    for (const id of this.done.keys()) if (!this.shared.has(id)) this.done.delete(id);
    const now = this.now().toISOString();
    for (const id of this.absent) if (this.shared.has(id)) { this.done.set(id, now); this.absent.delete(id); }
    for (const { file } of this.read.values()) for (const [id, at] of file.done) if (this.shared.has(id) && Date.parse(at) > (Date.parse(this.done.get(id) ?? '') || 0)) this.done.set(id, at);
    for (const id of this.shared) if (!this.done.has(id)) this.done.set(id, now);
    const name = this.ownFile, isOwn = this.state.entries.some((e) => e.who === this.who);
    const entries = isOwn ? this.state.entries.filter((e) => (e.who === this.who || isOutside(e)) && !this.isDone(e.id)) : [];
    // (also since when the entries in this computer's other change files are in the project: those are not written any more)
    const ours = new Set([...entries, ...[...this.read].filter(([n]) => n !== name && this.isOurs(n)).flatMap(([, x]) => x.file.entries)].map((e) => e.id)), done = new Map([...this.done].filter(([id]) => ours.has(id)));
    const there = await this.store.readChange(name).catch(() => null);
    for (const e of this.read.get(name)?.file.entries ?? []) if (this.isDone(e.id)) for (const h of filesIn(e)) this.loose.add(h);
    if (!entries.length && !done.size) { if (there) { await this.store.removeChange(name); this.read.delete(name); this.listed = null; } return; }
    // (the files first: a change file never names one that was not written, or that has gone since)
    const start = hashOf(this.start), files = new Set(await this.store.files());
    for (const h of [start, ...new Set(entries.flatMap(filesIn))]) { const b = h === start ? this.start : this.blobs.get(h); if (isOff?.()) return; if (b && !(this.written.has(h) && files.has(h))) { await this.store.writeFile(h, b); this.written.add(h); } }
    const out = writeChangeFile({ history: this.history.id, by: this.me.by, computer: this.me.computer, start, done, entries });
    if (!isOff?.() && (!there || hashOf(there) !== hashOf(out))) await this.store.writeChange(name, out);
  }
  private isOurs(name: string): boolean { return name.endsWith(` (${this.device})${CHANGE_FILE_EXT}`); }

  /**
   * This computer's change files whose changes have all been in the project file long enough go,
   * and the files that only they named. Of those, only the ones the project (`whole`) has: what
   * someone just attached may be the same file, with a change file that has not arrived.
   */
  private async tidy(whole: Files): Promise<void> {
    const looked = this.looked, problems: Problem[] = [], all = await this.readAll(problems);
    // (one that came in since the last look has been read here only for this: its changes are still to be taken, so the next look sees it as new)
    this.looked = looked;
    // (nor one that says something else by the name of a change that is here: it is the only place that has it)
    const by = new Map(this.state.entries.map((e) => [e.id, e])), agrees = (f: ChangeFile): boolean => f.entries.every((e) => { const was = by.get(e.id); return !was || isSameEntry(e, was); });
    for (const [n, f] of [...all]) if (n !== this.ownFile && this.isOurs(n) && f.history === this.history.id && agrees(f) && [...f.entries.map((e) => e.id), ...f.done.keys()].every((id) => this.shared.has(id) && this.isDone(id))) {
      await this.store.removeChange(n); this.read.delete(n); this.looked.delete(n); all.delete(n);
      for (const h of f.entries.flatMap(filesIn)) this.loose.add(h);
    }
    // (one that can't be read may name any of them)
    if (!this.loose.size || problems.length) return;
    const used = new Set([...all.values()].flatMap((f) => f.entries.flatMap(filesIn))), has = new Set([...whole.values()].map(hashOf));
    for (const h of this.loose) { if (!used.has(h) && has.has(h)) await this.store.removeFile(h); this.loose.delete(h); }
  }
}
