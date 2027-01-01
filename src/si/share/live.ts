// A shared SI project that is open in the app: its session (session.ts), its working copy
// (working.ts) and its backups together, and when each thing is done. Nothing here knows of the
// screen: `Screen` is what the page has to do when others' changes go in.
//
// - AutoSave and others' changes: `sync`, which writes this person's own change file. The project
//   file itself is written by `save` (Ctrl+S, closing), and by `sync` after WHOLE_EVERY of work.
// - `hasNews` says whether anything came from others since: cheap enough to ask every few seconds.

import type { SiFolder } from '../folder';
import { hashOf, HISTORY_FILE, type Files } from '../merge/items';
import { withoutHistory } from '../merge/history';
import { CHANGE_FILE_EXT } from './change-file';
import type { BackupFolder } from './backups';
import { newWho, Session, type Copy, type Got, type Me, type Problem, type Reviewed, type ReviewStep, type Saved, type Store } from './session';
import { isOurs, WorkingCopy, type Beside } from './working';
import { said } from '../../error-text';

/** How long changes may be in the change file only before the project file is written too. */
export const WHOLE_EVERY = 10 * 60_000;

/** The page of the open project. */
export interface Screen {
  /** Something is being typed, or is on its way to the files. */
  isBusy(): boolean;
  /** Run `put` with nothing else changing the project; when it gives true, the project's files were changed: read and draw it again before anything else changes it. */
  put(put: () => Promise<boolean>): Promise<void>;
}

/** Where a project's working copy is, and what it shares. `folder`: the project's folder under its Undo history; `changes`: goes up with each change made in it here. */
export interface Place { store: Store; folder: SiFolder; beside: Beside; own: BackupFolder; me: Me; changes: () => number; now?: () => Date }

/** The project's backups are kept under this name (disk.ts, DiskBackups): one place for each project file. */
export const backupKey = (path: string): string => hashOf(new TextEncoder().encode(path.replace(/\\/g, '/').toLowerCase())).slice(0, 32);

export class LiveProject {
  private screen: Screen | null = null;
  /** What holds the working copy (`hold`), and how each goes on. */
  private holds = new Set<() => void>();
  /** The project has another file now, and the working copy with it: what this session still had to do reads and changes nothing of it. */
  isLeft = false;
  /** Since when something made here is not in the project file (null: all of it is). */
  private waits: number | null = null;
  /** When to try something again, with nothing new in the folder; and how long after that the time after. */
  private again = Infinity;
  private wait = 0;
  /** `changes` when the files were last read for a save or an AutoSave that worked. */
  private keptAt = -1;

  /** Nothing of this session reads or changes the working copy until what is given is called (it is saved elsewhere meanwhile, as the project's own drive doesn't answer), or at all once the project is left. */
  hold(): () => void {
    let go = (): void => {};
    const over = new Promise<void>((r) => { go = r; }), end = (): void => { this.holds.delete(end); go(); };
    this.held = Promise.all([this.held, over]);
    this.holds.add(end);
    return end;
  }
  private held: Promise<unknown> = Promise.resolve();
  /** The project goes on as another file, with this working copy. */
  leave(): void { this.isLeft = true; for (const end of [...this.holds]) end(); }
  /** Until the working copy is this session's to use; false once it never will be. */
  private async isFree(): Promise<boolean> {
    this.waiting++;
    try { while (this.holds.size && !this.isLeft) await this.held; /* bounded: each hold ends, or the project is left */ } finally { this.waiting--; }
    return !this.isLeft;
  }
  private waiting = 0;
  /** Whether something this session has to do waits only for the working copy: the project's own drive has answered. */
  get isWaitingForHold(): boolean { return this.holds.size > 0 && this.waiting > 0; }
  /** Whether the working copy is held. */
  get isHeld(): boolean { return this.holds.size > 0; }
  /** Whether it is doing something, or has something to do yet: another save through it would wait. */
  get isWorking(): boolean { return this.session.isWorking; }

  private constructor(readonly session: Session, private readonly at: Place, /** What opening it brought, or could not. */ readonly first: Got) { this.after(first); }
  private now(): number { return (this.at.now?.() ?? new Date()).getTime(); }

  private static copyFor(at: Place, live: () => LiveProject | null, make: (o: { changes: () => number; isBusy: () => boolean; now?: () => Date }) => WorkingCopy): Copy {
    return LiveProject.shown(make({ changes: at.changes, isBusy: () => !!live()?.screen?.isBusy(), now: at.now }), live);
  }
  /** The working copy, with others' changes going in only while nothing else changes it, and shown at once. */
  private static shown(copy: Copy, live: () => LiveProject | null): Copy {
    return {
      // (what is changed in the project once it has another file is never for the one it had, which others may have too)
      read: async () => {
        if (live() && !(await live()!.isFree())) throw new Error('the project is saved as another file now');
        const files = await copy.read();
        if (live()?.isLeft) throw new Error('the project is saved as another file now');
        return files;
      },
      hasFile: (p) => copy.hasFile!(p), backUp: (f) => copy.backUp(f), remember: async (h, w) => { if (!live() || await live()!.isFree()) await copy.remember!(h, w); },
      apply: async (files, before, backup) => {
        if (live() && !(await live()!.isFree())) return false;
        const s = live()?.screen;
        if (!s) return copy.apply(files, before, backup);
        let isIn: Awaited<ReturnType<Copy['apply']>> = false;
        await s.put(async () => (isIn = !live()?.isLeft && !live()?.holds.size && await copy.apply(files, before, backup)) === true);
        return isIn;
      },
    };
  }

  /** Open the project file at `at.store`, into its (empty) folder. Null when there is no such file (or, with `isThere`, when what others changed can't go in now). */
  static async open(at: Place, o: { /** Its folder has the files of the project file already (it was just saved there). */ isThere?: boolean; /** With `isThere`: `changes` when the folder was saved. What was changed in it since stays, and is still to be saved. `who`: whose copy it was in the project it was saved from (Save As): it goes on as the same one, so that a conflict still shows it what it showed, and what was typed counts with that. */ saved?: { changes: number; /** The project file as it was written (Save As). */ files?: Files | null; who?: string } } = {}): Promise<LiveProject | null> {
    const it: { live: LiveProject | null } = { live: null }, who = o.saved?.who ?? newWho(at.me.computer, hashOf(crypto.getRandomValues(new Uint8Array(16))));
    const copy = LiveProject.copyFor(at, () => it.live, (o) => new WorkingCopy(at.folder, at.beside, at.own, who, o));
    const isTyped = (): boolean => !!o.saved && o.saved.changes !== at.changes();
    // (the changes that the file was saved with: its folder has them as it was packed)
    const kept = o.isThere && !o.saved?.files ? await at.folder.readBytes(HISTORY_FILE).catch(() => null) : null;
    let known = new Set<string>();
    if (kept) try { known = new Set((JSON.parse(new TextDecoder().decode(kept)) as { entries: { id: string }[] }).entries.map((e) => e.id)); } catch { /* not one that can be read: opening the file says so */ }
    const open = () => Session.open(at.store, copy, at.me, { who, now: at.now, isTyped: isTyped(), saved: o.saved?.files, known, isThere: o.isThere });
    let got = await open();
    if (!got) return null;
    if (o.isThere) {
      // (others' changes may be waiting for this file already, from before it was saved over)
      let isIn = false;
      // (something typed while the copy is read or backed up: read again, and noted before others' changes are taken in)
      for (let i = 0; i < 3 && !isIn; i++) {
        if (i && !(got = await open())) return null;
        const before = got.typed ?? await copy.read(), its = withoutHistory(got.files);
        if (!got.typed && isTyped()) continue;
        const differ = [...new Set([...its.keys(), ...before.keys()])].filter((p) => { const x = its.get(p), y = before.get(p); return isOurs(p) && !(x && y && hashOf(x) === hashOf(y)); });
        isIn = await copy.apply(its, before, differ.length ? await copy.backUp(before) : null) === true;
        // (the page shows what was here: it is to be drawn again)
        if (isIn && differ.length) got.got.isChanged = true;
      }
      if (!isIn) return null;
    } else {
      const names = new Map<string, string>();
      for (const [path, b] of withoutHistory(got.files)) {
        // (two people each added a file of one name in other capitals: a disk that takes them for one would lose the first)
        const other = names.get(path.toLowerCase());
        if (other !== undefined && await at.folder.exists(path)) throw said`it has two files whose names differ only in capital letters, ${other} and ${path}, which this computer can’t keep side by side: rename one of them on another computer`;
        names.set(path.toLowerCase(), path);
        await at.folder.writeBytes(path, b);
      }
    }
    // (from here on it can be gone on with after a crash: before, there was nothing in it to lose)
    await got.session.remember();
    it.live = new LiveProject(got.session, at, got.got);
    it.live.keptAt = o.saved?.changes ?? at.changes();
    return it.live;
  }

  /** Go on with a working copy that a crash left. Null when it was not a shared one, or what it was made from can't be read any more: it is then a project of its own, to be saved elsewhere. */
  static async recover(at: Place): Promise<LiveProject | null> {
    const it: { live: LiveProject | null } = { live: null };
    const left = await WorkingCopy.left(at.folder, at.beside, at.own, { changes: at.changes, isBusy: () => !!it.live?.screen?.isBusy(), now: at.now });
    if (!left) return null;
    const { session, got } = await Session.resume(at.store, LiveProject.shown(left.copy, () => it.live), at.me, { who: left.who, history: left.history, now: at.now });
    return (it.live = new LiveProject(session, at, got));
  }

  /** The project's page, once there is one: until then others' changes go into the files only. */
  show(screen: Screen | null): void { this.screen = screen; }

  /** Whether something is being typed, or on its way: others' changes would wait. */
  get isBusy(): boolean { return !!this.screen?.isBusy(); }

  /** Whether all this person changed is in the project file (what others changed is theirs to put there). */
  get isOwnWhole(): boolean { return this.keptAt === this.at.changes() && this.session.isOwnIn; }

  /** Whether all that is here is in the project file. */
  get isWhole(): boolean { return this.keptAt === this.at.changes() && this.session.isWhole; }

  /** Whether others changed anything since the last look, or something is to be tried again. */
  async hasNews(): Promise<boolean> { return this.now() >= this.again || !(await this.session.isCurrent()); }

  /** Whether the project file has waited long enough for what is in the change file only (`sync` then writes it). */
  get isDue(): boolean { return this.waits !== null && this.now() - this.waits >= WHOLE_EVERY; }

  /** AutoSave: this person's changes to where the others see them, and the others' into this copy. `saved`: whether the project file has everything now. Null, with nothing written: `isOver` says by now that nothing is to be saved (Don't Save). */
  async sync(isOver?: () => boolean): Promise<Saved | null> {
    if (this.isDue && !isOver?.()) return this.save(isOver);
    const at = this.at.changes(), got = await this.session.keep(isOver);
    if (!got) return null;
    this.after(got, at);
    return { ...got, saved: !got.isOff && this.isWhole, sawCopies: false };
  }

  /** Only the others' changes into this copy, while it has nothing that is not saved (`isUnsaved`: then nothing is done, and null). */
  async look(isUnsaved: () => boolean): Promise<Got | null> {
    const at = this.at.changes(), got = await this.session.keep(isUnsaved);
    if (got) this.after(got, at);
    return got;
  }

  /** Save: the project file with everyone's changes in it. */
  async save(): Promise<Saved>;
  async save(isOver: (() => boolean) | undefined): Promise<Saved | null>;
  async save(isOver?: () => boolean): Promise<Saved | null> {
    const at = this.at.changes(), got = await this.session.save(isOver);
    if (!got) return null;
    this.after(got, at);
    // (also when it could not be written: the next try is a while later, not at every AutoSave)
    // (not one that Don't Save stopped before it was tried)
    if (this.waits !== null && !got.isOff) this.waits = this.now();
    return got;
  }

  /** Decide about others' changes (Review tab). It is not in a file the others see until the next AutoSave or Save. */
  async review(steps: readonly ReviewStep[], isWhole = false): Promise<Reviewed> {
    const got = await this.session.review(steps, isWhole);
    this.waits = this.session.isOwnIn ? null : this.waits ?? this.now();
    return got;
  }

  /** Save As: the project and its history in another project file. */
  saveTo(store: Store, isPlain = false, over?: string | null): Promise<boolean> { return this.session.saveTo(store, isPlain, over); }

  /** Whose copy this is, in the history. */
  get who(): string { return this.session.who; }

  /** What the last Save As wrote (for `open` with `isThere`). */
  get savedAs(): Files | null { return this.session.savedAs; }

  private after(got: Got, kept?: number): void {
    const at = got.isOff ? undefined : kept;
    const late = got.problems.filter((p) => p.what === 'later');
    // (something typed here: at the next look; a file that has not all arrived, or never will: less and less often)
    this.wait = late.some((p) => p.where) ? Math.min(Math.max(this.wait * 2, 5000), 5 * 60_000) : 0;
    this.again = late.length ? this.now() + (late.some((p) => !p.where) ? 0 : this.wait) : Infinity;
    if (at !== undefined) this.keptAt = at;
    this.waits = this.session.isOwnIn ? null : this.waits ?? this.now();
  }
}

/** What to tell the person about something that could not be taken in; null for what the next look settles by itself. `name`: the project file's. */
export function problemText(p: Problem, name: string): string | null {
  // (a copy is known by what follows the project's name in its own)
  const what = !p.where ? name : `“${p.where.endsWith(CHANGE_FILE_EXT) ? p.where : `${name.replace(/\.chemsi$/i, '')}${p.where}.chemsi`}”`;
  switch (p.what) {
    case 'later': return null;
    case 'names': return `Someone added a file whose name differs from one here only in capital letters, which this computer can’t keep side by side: ${p.detail ?? ''}. Rename or remove the one here, and the others’ changes come in.`;
    case 'older': return `${name} was saved by a program that doesn’t keep its history. Its version was kept beside what was saved in Chemweave, and in your backups.`;
    case 'newer': return `${what} was saved by a newer version of Chemweave. Update Chemweave to get those changes.`;
    case 'damaged': return `${what} can’t be read, so the changes in it were not brought in. It was left as it is.`;
    case 'other': return p.where ? `${what} belongs to another project, so it was left as it is.` : `${name} is another project now, so nothing was saved over it. File ▸ Save As keeps yours in a new file.`;
    case 'same-entry': return `${what} doesn’t agree with what is here about a change already made, so it was left as it is.`;
    case 'lost': return `Bringing in the changes in ${what} would have lost something, so it was not done. Both versions are as they were.`;
  }
}
