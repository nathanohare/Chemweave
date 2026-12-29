// The working copy of a shared project: the folder an open .chemsi is unpacked to (packed.ts), as
// `Session` reads it and puts others' changes in it, and what is kept beside it so that a crash,
// at any moment, never makes others' changes look taken back by this person or loses a word.
//
//   "share.json"          who this working copy is, which of the two histories below is the one
//                         that goes with its files, and, while others' changes are being put in,
//                         which files that is about
//   "history-a.json", "history-b.json"   the history as of the last time, and the time before
//   "history/files/<SHA-256>"   the replaced files it names
//
// Others' changes go in file by file. Before the first one, share.json says which files are
// about to be changed, from what to what; once all are in, it names the history they go with.
// Found half done (the program or the computer stopped), those that were changed are put back
// from the person's own backup, and come again with the next save.

import { UNDO_HOLDING, type SiFolder } from '../folder';
import { hashOf, HISTORY_DIR, HISTORY_FILE, isContent, type Files } from '../merge/items';
import { isObj } from '../merge/registers';
import { isSnapshotDocx } from '../snapshot-docx';
import { backUp, backups, openBackup, type BackupFolder } from './backups';
import { isHash } from './change-file';
import type { Copy } from './session';

/** The place beside the project's folder. (Every file is written whole or not at all.) */
export interface Beside { read(name: string): Promise<Uint8Array | null>; write(name: string, bytes: Uint8Array): Promise<void> }

/** The working copy can't be read or put right now: nothing may be saved from it until it can. */
export class WorkingCopyError extends Error {}

type Touched = [path: string, from: string | null, to: string | null];
interface Note { version: 1; who: string; history: { name: string; hash: string } | null; applying: { backup: string; files: Touched[] } | null }
interface Seen { stamp: string; at: number; bytes: Uint8Array }

/** How long after a file was written a later change to it may still have the same time (FAT keeps two seconds). */
const COARSE = 3000;
const NOTE = 'share.json', SLOTS = ['history-a.json', 'history-b.json'] as const;
const enc = (v: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(v) + '\n');
/** What of the folder is the project's content: not the Word snapshot, which is made again from it, nor the mark Office keeps beside a file it has open, which a project file never holds (unpack-memory.ts). */
export const isOurs = (p: string): boolean => isContent(p) && !isSnapshotDocx(p) && !p.split('/').some((x) => x.startsWith('~$'));

function readNote(b: Uint8Array): Note | null {
  let v: unknown;
  try { v = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(b)); } catch { return null; }
  const isHashOr = (x: unknown): boolean => x === null || (typeof x === 'string' && isHash(x));
  if (!isObj(v) || v.version !== 1 || typeof v.who !== 'string' || !v.who) return null;
  const { history: h, applying: a } = v;
  if (h !== null && !(isObj(h) && (SLOTS as readonly unknown[]).includes(h.name) && typeof h.hash === 'string' && isHash(h.hash))) return null;
  if (a !== null && !(isObj(a) && typeof a.backup === 'string' && Array.isArray(a.files) && a.files.every((f) => Array.isArray(f) && typeof f[0] === 'string' && isOurs(f[0]) && isHashOr(f[1]) && isHashOr(f[2])))) return null;
  return v as unknown as Note;
}

export class WorkingCopy implements Copy {
  private seen = new Map<string, Seen>();
  /** Everything in the folder at the last look, also what is not the project's content. */
  private all = new Set<string>();
  private note: Note;
  /** Others' changes are half in: put right before anything else. */
  private isHalf = false;
  private readAt = -1;

  /**
   * `folder`: the project's folder itself, under its Undo history. `changes`: goes up with each
   * change made in it here (ChangeCounter). `isBusy`: something is being typed or written that is
   * not in the files yet.
   */
  constructor(readonly folder: SiFolder, private readonly beside: Beside, private readonly own: BackupFolder, who: string, private readonly o: { changes: () => number; isBusy?: () => boolean; now?: () => Date }) {
    this.note = { version: 1, who, history: null, applying: null };
  }
  private now(): Date { return this.o.now?.() ?? new Date(); }

  /** One left by a crash: who it was and the history its files go with, once it is put right. Null when there is none that can be read (it is then a copy of its own: what it was made from is not known). */
  static async left(folder: SiFolder, beside: Beside, own: BackupFolder, o: { changes: () => number; isBusy?: () => boolean; now?: () => Date }): Promise<{ copy: WorkingCopy; who: string; history: Files } | null> {
    const b = await beside.read(NOTE), note = b && readNote(b);
    if (!note?.history) return null;
    const text = await beside.read(note.history.name);
    if (!text || hashOf(text) !== note.history.hash) return null;
    const copy = new WorkingCopy(folder, beside, own, note.who, o), history: Files = new Map([[HISTORY_FILE, text]]);
    copy.note = note; copy.isHalf = !!note.applying;
    for (const h of filesNamed(text)) { const x = await beside.read(`history/files/${h}`); if (x && hashOf(x) === h) history.set(`${HISTORY_DIR}/files/${h}`, x); }
    await copy.putRight();
    return { copy, who: note.who, history };
  }

  async read(): Promise<Files> {
    await this.putRight();
    // (read again when something was changed here meanwhile: a compound half-way through a move is in neither place)
    // bounded: three times, and then as it is
    for (let i = 0; ; i++) {
      const at = this.o.changes(), { files, all } = await this.look();
      if (at !== this.o.changes() && i < 2) continue;
      this.readAt = at; this.all = all;
      return files;
    }
  }

  /** Every file as it is now; one that hasn't changed since the last look is not read again. */
  private async look(): Promise<{ files: Files; all: Set<string> }> {
    const files: Files = new Map(), all = new Set<string>(), seen = new Map<string, Seen>(), dirs = [''];
    // bounded: each folder in the project's folder once (links to others are not followed)
    for (let dir = dirs.pop(); dir !== undefined; dir = dirs.pop()) {
      for (const e of await this.folder.entries(dir, { hidden: true })) {
        const path = dir ? `${dir}/${e.name}` : e.name;
        if (e.link || e.appData) { all.add(path); continue; }
        if (e.folder) { if (path !== 'build') dirs.push(path); continue; }
        all.add(path);
        if (!isOurs(path)) continue;
        const stamp = e.modified || e.change ? `${e.size} ${e.modified ?? ''} ${e.change ?? ''}` : '', was = this.seen.get(path), at = this.now().getTime();
        const bytes = was && stamp && was.stamp === stamp ? was.bytes : await this.folder.readBytes(path);
        if (!bytes) throw new WorkingCopyError(`${path} could not be read.`);
        files.set(path, bytes);
        if (stamp && (e.change || at - e.modified! > COARSE)) seen.set(path, { stamp, at, bytes });
      }
    }
    // (one that was there and is not listed now: gone, and not only left out of the list)
    const low = lowerOf(all);
    for (const p of this.seen.keys()) if (!all.has(p) && !low.has(p.toLowerCase()) && await this.folder.exists(p)) throw new WorkingCopyError(`${p} could not be read.`);
    this.seen = seen;
    return { files, all };
  }

  hasFile(path: string): Promise<boolean> { return this.folder.exists(path); }

  /** Gives the name of the backup that has them (made now, or the newest one, when nothing changed since it). */
  async backUp(files: Files): Promise<string | null> { return ((await backUp(this.own, files, this.now())) ?? (await backups(this.own))[0])?.name ?? null; }

  async apply(files: Files, before: Files, backup: string | null): Promise<boolean | { clash: string }> {
    const touched: Touched[] = [];
    for (const p of new Set([...before.keys(), ...files.keys()])) {
      if (!isOurs(p)) continue;
      const a = before.get(p), b = files.get(p), x = a ? hashOf(a) : null, y = b ? hashOf(b) : null;
      if (x !== y) touched.push([p, x, y]);
    }
    // (nothing to put in: what is being typed is in no one's way)
    if (!touched.length) return true;
    if (this.o.isBusy?.() || this.o.changes() !== this.readAt) return false;
    // (as they were read, each of them: another program may have changed one since)
    for (const [p, from] of touched) {
      const b = from === null ? (this.all.has(p) ? await this.folder.readBytes(p) : null) : await this.folder.readBytes(p);
      if ((b ? hashOf(b) : null) !== from) return false;
    }
    const gone = new Set(touched.filter(([, , to]) => to === null).map(([p]) => p));
    // (a name that is another's in other capitals, where those are one file: writing it would write over that one)
    const left = lowerOf(gone);
    for (const [p, from] of touched) if (from === null && !this.all.has(p) && !left.has(p.toLowerCase()) && await this.folder.exists(p)) {
      const other = [...this.all].find((x) => x.toLowerCase() === p.toLowerCase());
      return other ? { clash: `${other} and ${p}` } : false;
    }
    if (!backup) return false;
    if (this.o.isBusy?.() || this.o.changes() !== this.readAt) return false;
    try { await this.write({ ...this.note, applying: { backup, files: touched } }); } catch { return false; }
    try {
      await this.takeOut(gone, new Set(files.keys()));
      const names = new Map<string, string>();
      for (const [p, from, to] of touched) {
        if (to === null) continue;
        // (two of them that differ only in capitals, on a disk where those are one file: the second would write over the first)
        const other = names.get(p.toLowerCase());
        if (other !== undefined && from === null && await this.folder.exists(p)) {
          this.isHalf = true;
          await this.putRight(before);
          return { clash: `${other} and ${p}` };
        }
        names.set(p.toLowerCase(), p);
        await this.folder.writeBytes(p, files.get(p)!);
      }
    } catch {
      // (something in the way, or the disk full: as it was, and again at the next save)
      this.isHalf = true;
      await this.putRight(before);
      return false;
    }
    return true;
  }

  /** The history that goes with the files as they are now, and who this copy is in it. */
  async remember(history: Files, who = this.note.who): Promise<void> {
    const text = history.get(HISTORY_FILE)!, name = SLOTS[this.note.history?.name === SLOTS[0] ? 1 : 0], hash = hashOf(text);
    if (this.note.history?.hash === hash && this.note.who === who && !this.note.applying) return;
    for (const [p, b] of history) if (p !== HISTORY_FILE && !this.kept.has(p)) { await this.beside.write(`history/${p.slice(HISTORY_DIR.length + 1)}`, b); this.kept.add(p); }
    await this.beside.write(name, text);
    await this.write({ ...this.note, who, history: { name, hash }, applying: null });
  }
  private kept = new Set<string>();

  private async write(note: Note): Promise<void> { await this.beside.write(NOTE, enc(note)); this.note = note; }

  /** Files that are not in the project any more: set aside in build/ (never part of it), with their folder when nothing else is in it. */
  private async takeOut(gone: ReadonlySet<string>, stay: ReadonlySet<string>): Promise<void> {
    if (!gone.size) return;
    // the folders that something else is in, or goes in
    const used = new Set<string>(['']);
    for (const p of [...[...this.all].filter((x) => !gone.has(x)), ...stay]) for (let i = p.lastIndexOf('/'); i > 0; i = p.lastIndexOf('/', i - 1)) used.add(p.slice(0, i));
    const tops = new Set([...gone].map((p) => { let top = p; for (let i = p.lastIndexOf('/'); i > 0 && !used.has(p.slice(0, i)); i = p.lastIndexOf('/', i - 1)) top = p.slice(0, i); return top; }));
    const at = `${UNDO_HOLDING}/${this.now().getTime().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    let n = 0;
    for (const p of tops) await this.folder.move(p, `${at}/${++n}/${p.slice(p.lastIndexOf('/') + 1)}`);
  }

  /** Files that others' changes went into, but not into all: as they were before. `before`: what they were, when that is at hand. */
  private async putRight(before?: Files): Promise<void> {
    const a = this.note.applying;
    if (!this.isHalf || !a) return;
    const had = before ?? (await openBackup(this.own, a.backup))?.files;
    const { all } = await this.look();
    this.all = all;
    const back: [string, Uint8Array][] = [], out = new Set<string>();
    for (const [p, from, to] of a.files) {
      const b = all.has(p) ? await this.folder.readBytes(p) : null, is = b ? hashOf(b) : null;
      // (one that is neither was changed after all of them were in: it stays)
      if (is === from || is !== to) continue;
      if (from === null) { out.add(p); continue; }
      const was = had?.get(p);
      if (!was || hashOf(was) !== from) throw new WorkingCopyError(`${p} could not be put back as it was.`);
      back.push([p, was]);
    }
    await this.takeOut(out, new Set(back.map(([p]) => p)));
    for (const [p, b] of back) await this.folder.writeBytes(p, b);
    await this.write({ ...this.note, applying: null });
    this.isHalf = false;
  }
}

const lowerOf = (l: Iterable<string>): Set<string> => new Set([...l].map((x) => x.toLowerCase()));

/** The replaced files a history names (each by its SHA-256). */
function filesNamed(text: Uint8Array): Set<string> {
  return new Set([...new TextDecoder().decode(text).matchAll(/[0-9a-f]{64}/g)].map((m) => m[0]));
}
