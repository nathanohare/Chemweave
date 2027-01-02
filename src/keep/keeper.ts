// Keeping work safe, for every kind of tab: recovery copies of unsaved work and the offer to
// reopen them after a crash, AutoSave, Version History, and the shared-folder checks (a file
// changed on disk or open somewhere else, OneDrive's conflict copies). The workspace calls in
// before and after each save; a timer does the rest.

import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Workspace, Tab, SaveHow } from '../workspace';
import { type FileRef, stampOf, readRef, readPath, LOCK_FILE_MOST, showError, fileMissing, pathFound, baseName, extensionOf, withExtension, saveQuestionOpen } from '../io/files';
import { readWebStamp } from '../ui/shell-guards';
import { mayWrite, waitsForPermission } from '../recent-handles';
import { isModal } from '../ui/popup-host';
import { browserVersionKey } from './version-handles';
import { samePath, sameRef, PathMap } from '../io/same-path';
import { ANSWER_MS, inTime, keepStore, within, type KeepStore } from './store';
import { Recovery, BEAT_MS, toOffer, type Copyable, type Session } from './recovery';
import { Versions, contentHash, type Version } from './versions';
import { AutoSaveClock } from './autosave';
import { parseKeepPrefs, type KeepPrefs } from './prefs';
import { sameStamp, savedOverCheck, lockPath, lockText, lockSession, parseLock, officeOwnerPaths, parseOfficeOwner, holderText, oneDriveConflictPath, inOneDrive, lockAlreadyHeld, type Holder } from './shared';
import { notice, closeNotice, hasNotice, choose, recoverDialog, versionDialog, optionsDialog, when } from '../ui/keep-ui';

export interface KeeperHost {
  ws: Workspace;
  prefs(): KeepPrefs;
  setPrefs(p: KeepPrefs): void;
  flash(msg: string, ms?: number): void;
  /** A tab's name, unsaved mark or AutoSave switch changed: show it. */
  refresh(): void;
  /** Every tab with unsaved changes has a recovery copy of it as it is now (after a round of copies). */
  allKept?(): void;
  /**
   * The tab's drawing is set aside while its drawing area holds a structure drawn for something
   * else (a cell, a figure, the Knowledge Base's Draw window, an Energy Diagram): a recovery copy
   * now would hold that structure, not the tab's drawing.
   */
  lent?(t: Tab): boolean;
}

const desktop = isTauri();
/** How often the timer looks for work. */
const TICK_MS = 2000;
/** The "told" mark for a tab whose file has gone missing. */
const MISSING = 'missing';
/** The notice about tabs with no recovery copy. */
const UNCOPIED = 'recovery-uncopied';

/**
 * What a file's drive is asked before a save, for no longer than ANSWER_MS (`times` it, for reading the
 * whole file): a share that has stopped answering never ends it, and the save, with every later one of the
 * tab, would wait for ever unsaid. Nothing has been written yet, so the save fails and says why.
 */
const answers = <T>(p: Promise<T>, times = 1): Promise<T> => inTime(p, ANSWER_MS * times, 'the drive it is on isn’t answering. File ▸ Save As keeps your work somewhere else');
/** How often files are checked for changes made elsewhere, and for lock files. */
const DISK_MS = 5000;
const LOCK_MS = 15000;
/** How many checks in a row a changed file that can't be read is reloaded at, before the change is offered as any other. */
const UNREAD_TRIES = 6;
/** As the app closes, how long the recovery copies wait for the lock files to go before they go too (and at a start, how long the ones a crash left are waited for). */
const LOCKS_END_MS = 2000;
/** How long one tab's disk or lock check holds up the others'. It goes on by itself after that, and what it finds still counts. */
const CHECK_MS = 2000;
/** The longest one tab's AutoSave holds up the others': one that takes longer (a network drive that stopped answering) goes on by itself. */
const AUTO_SAVE_MS = 120_000;
/** The web version's browser lock for a running session is this plus the session's id. */
const SESSION_LOCK = 'chemweave-session:';

/** Where a file's versions are filed: its path, or in a browser its name. */
/** When a kept version was saved, for the name of the tab that opens it ("Dec 4, 14.05"). Save As
 *  suggests the tab name, so it holds no character a Windows file name can't (a dot, not a colon,
 *  between hours and minutes). */
export function versionStamp(at: number): string {
  const d = new Date(at), two = (n: number) => String(n).padStart(2, '0');
  return `${d.toLocaleDateString('en-US', { month: 'short' })} ${d.getDate()}, ${two(d.getHours())}.${two(d.getMinutes())}`;
}

async function versionKey(ref: FileRef, name: string, look = false): Promise<string | null> {
  if (ref.kind === 'path') return ref.path;
  // (a browser file by a key of its own, not its name alone: two files of one name in different folders have one each;
  // `look`, for Version History, claims none)
  if (ref.kind === 'handle') return browserVersionKey(ref.handle, name, undefined, look);
  return null;
}

/**
 * A modal window is open (one opened with showModal(); tool windows opened with show() stay open
 * beside the work), or the system's Save Changes question, which no dialog element shows.
 */
function modalOpen(): boolean {
  if (saveQuestionOpen()) return true;
  for (const d of document.querySelectorAll('dialog[open]')) {
    if (isModal(d)) return true;
  }
  return false;
}

export class Keeper {
  readonly recovery: Recovery;
  readonly versions: Versions;
  private auto = new AutoSaveClock();
  private me: { user: string; host: string } = { user: '', host: '' };
  private meAsked: Promise<void> | null = null;
  /** Lock files this app wrote, by tab. */
  private locks = new Map<number, string>();
  /** Who else has each tab's file open, as last told. */
  private holders = new Map<number, string>();
  /** Whether each tab's OneDrive conflict copy was there when last checked. */
  private conflicts = new Map<number, boolean>();
  /** Tabs AutoSave leaves alone until they are saved by hand (a failed AutoSave, or changes on disk to settle). */
  private paused = new Set<number>();
  /** Those of them that only a save by hand lets go on (reopened from a recovery copy, say), not AutoSave switched off and on. */
  private untilSaved = new Set<number>();
  /** Changed-on-disk notices shown, by tab: the disk's stamp they were about. */
  private told = new Map<number, string>();
  /** Files changed on disk that reloading by itself couldn't open or read, by tab: the disk's stamp then (tried and said once for each change). */
  private notReloaded = new Map<number, { mark: string; unread: boolean; tries: number }>();
  /** Tabs AutoSave holds off only because their file went missing (a file coming back as it was lifts just these). */
  private missingPaused = new Set<number>();
  /**
   * Writes of each tab's file under way now (an AutoSave and a Save can overlap): the file changes
   * under the disk checks, so they leave it alone. Counted up in beforeWrite, down in written().
   */
  private writing = new Map<number, FileRef[]>();
  /** Writes started, by tab: a disk check that began before a write isn't trusted after it. */
  private writes = new Map<number, number>();
  private saving = false;
  /** Tabs whose AutoSave isn't over, one that outlasted AUTO_SAVE_MS too: not saved again until it is. */
  private slow = new Set<number>();
  /** The window that took over the file of a tab closed while its AutoSave was still being written: its own waits for that one. */
  private slowHeir = new Map<number, number>();
  private pointerDown = false;
  /** When the last key, wheel turn or pointer press came: a big drawing takes a moment to save, so not in the middle of typing or panning. */
  private lastInput = 0;
  private lastCopy = 0;
  private lastBeat = 0;
  /** The tabs' switches as the list of recovery copies last had them. */
  private flagsSaid = '';
  private lastDisk = 0;
  private lastLocks = 0;
  private checking = false;
  /** Checks under way, by tab, each with the file it looks at: one on a drive that has stopped answering is not asked again. */
  private diskChecks = new Map<number, FileRef>();
  private lockChecks = new Map<number, FileRef>();
  private timer = 0;
  private ended = false;
  /** Lock files being written now, each giving its path once it is there (null: it isn't this app's), with where it is to be. */
  private lockWrites = new Map<Promise<string | null>, string>();
  /** Lock files of this app's being taken away, or that couldn't be: they may still be there. */
  private going = new PathMap<string>();
  /** The last thing asked of each lock file: the shell's file work isn't done in the order it is asked for. */
  private lockTurns = new PathMap<Promise<unknown>>();

  constructor(private host: KeeperHost, store: KeepStore = keepStore()) {
    this.recovery = new Recovery(store);
    // the desktop app runs one copy at a time (its single-instance plugin)
    this.recovery.oneCopy = desktop;
    this.versions = new Versions(store);
    if (!desktop) this.holdLock();
  }

  /**
   * The web version holds a browser lock for as long as the page runs, so a start soon after a
   * reload can tell at once that the page before it has stopped and offer its copies, instead of
   * taking it for another window still running until its beat is two minutes old.
   */
  private holdLock(): void {
    const locks = typeof navigator !== 'undefined' && 'locks' in navigator ? navigator.locks : null;
    if (!locks?.request || !locks.query) return;
    void locks.request(SESSION_LOCK + this.recovery.session, () => {
      this.recovery.holdsLock = true;
      return new Promise<void>(() => {}); // held until the page goes
    }).catch(() => {});
    this.recovery.heldNow = async () => {
      const q = await locks.query();
      return new Set((q.held ?? []).flatMap((l) => (l.name?.startsWith(SESSION_LOCK) ? [l.name.slice(SESSION_LOCK.length)] : [])));
    };
  }

  /**
   * Before the web version reloads itself for a new version: copy every tab with unsaved changes
   * now, so the copies are offered as soon as the page is back. False when that can't be promised
   * (recovery copies are switched off, or a copy failed): the browser's own "Leave site?" question
   * then stays.
   */
  async keepForReload(): Promise<boolean> {
    if (!this.ws.anyDirty) return true;
    if (this.prefs.recoveryMinutes <= 0 || this.ended) return false;
    try { await this.copyNow(); } catch { return false; }
    if (!this.workKept()) return false;
    // (offered straight after the reload even where the browser has no locks)
    await this.recovery.stop().catch(() => {});
    return true;
  }

  /** Every tab with unsaved changes has a recovery copy of it as it is now. */
  workKept(): boolean {
    return !this.ended && this.ws.fileTabs.every((t) => !t.dirty || this.recovery.copied(t.id, this.ws.token(t)));
  }

  private get ws(): Workspace {
    return this.host.ws;
  }

  private get prefs(): KeepPrefs {
    return this.host.prefs();
  }

  /**
   * Who is using the app here (written in lock files), asked once: files can open before start()
   * (the tabs reopened after an update), and their locks must say who has them.
   */
  private whoAmI(): Promise<void> {
    this.meAsked ??= desktop ? invoke<{ user: string; host: string }>('who_am_i').then((m) => { this.me = m; }, () => { /* names stay blank */ }) : Promise.resolve();
    return this.meAsked;
  }

  /**
   * Once settings are read (and after the tabs kept over an update are open again): start the
   * timer, offer any left-over copies, tidy old versions. `restartMade`: the first start after an
   * update, whose tabs were kept then. Copies left by the run that kept them (stopped after keeping
   * them, before it could tidy up) are the same tabs, open again now: they are not offered at start
   * (Recover Unsaved Work still has them).
   */
  async start(restartMade?: number): Promise<void> {
    for (const type of ['keydown', 'wheel', 'pointerdown']) window.addEventListener(type, () => { this.lastInput = Date.now(); }, true);
    window.addEventListener('pointerdown', () => { this.pointerDown = true; }, true);
    window.addEventListener('pointerup', () => { this.pointerDown = false; }, true);
    window.addEventListener('pointercancel', () => { this.pointerDown = false; }, true);
    // (let go of where the page isn't told: in another window, a dialog of the system's, or outside a browser's)
    window.addEventListener('blur', () => { this.pointerDown = false; });
    window.addEventListener('pointermove', (e) => { this.pointerDown = e.buttons !== 0; }, true);
    window.addEventListener('focus', () => { this.lastDisk = 0; this.lastLocks = 0; });
    if (desktop) {
      await this.whoAmI();
      // (one on a drive that doesn't answer never holds up the timer: no recovery copies would be made)
      await within(this.clearStrayLocks(), LOCKS_END_MS);
    }
    this.timer = window.setInterval(() => void this.tick(), TICK_MS);
    // files opened before the timer started (a workspace, a file given when starting)
    for (const t of this.ws.fileTabs) if (t.ref.kind === 'path') void this.checkLocks(t);
    try {
      let left = (await this.recovery.leftOver(this.prefs.recoveryDays)).filter((s) => !s.offered);
      if (restartMade !== undefined) {
        for (const s of left) if (s.started <= restartMade) await this.recovery.markOffered(s).catch(() => {});
        left = left.filter((s) => s.started > restartMade);
      }
      if (left.length) await this.offer(left, true);
    } catch (e) {
      this.host.flash(`Could not search for recovery copies: ${e instanceof Error ? e.message : String(e)}`, 12000);
    }
    void this.versions.tidy({ keep: this.prefs.versionsKeep, days: this.prefs.versionsDays }).catch(() => {});
  }

  /**
   * The app is closing normally (after the unsaved-changes questions): copies and locks go. Lock files
   * on a drive that has stopped answering don't keep the recovery copies here from going: their list
   * stays, with only those lock files in it, for the next start to take them away. This then never
   * ends, so whoever waits for it sets a limit (keptWritten, store.ts).
   */
  async end(): Promise<void> {
    if (this.ended) return;
    this.ended = true;
    clearInterval(this.timer);
    const locks = this.endLocks();
    await within(locks, LOCKS_END_MS);
    const left = this.locksLeft();
    await this.recovery.end(left).catch(() => {});
    await locks;
    // (gone after all)
    if (left.length) await this.recovery.end(this.locksLeft()).catch(() => {});
  }

  /** The lock files that may still be there though no tab has them: being written, being taken away, or that couldn't be. */
  private locksLeft(): string[] {
    return [...this.going.values(), ...this.lockWrites.values()];
  }

  /** Take away every lock file this app wrote, one still being written (on a slow share) once it is there. */
  private async endLocks(): Promise<void> {
    const mine = [...new Set(this.locks.values())];
    const take = (p: string | null) => (p === null ? undefined : this.removeLock(p, this.recovery.session));
    this.locks.clear();
    await Promise.all([...mine.map(take), ...[...this.lockWrites.keys()].map((w) => w.then(take))]);
    // (and one a tab closed just before is having taken away)
    while (this.lockTurns.size) await Promise.all([...this.lockTurns.values()]);
  }

  // ---------------------------------------------------------------- the timer

  /**
   * Something is being dragged, or a modal window is open: not the moment to save. Tool windows
   * (Symbol, a sheet's PivotTable fields) stay open beside the work, so they don't count.
   */
  private busy(): boolean {
    return this.pointerDown || Date.now() - this.lastInput < 400 || modalOpen();
  }

  /** An AutoSave is over: its tab, and any window that took over its file meanwhile, may be saved again. */
  private autoSaved(id: number): void {
    for (let at: number | undefined = id, next: number | undefined; at !== undefined; at = next) {
      next = this.slowHeir.get(at);
      this.slowHeir.delete(at);
      this.slow.delete(at);
      this.auto.done(at);
    }
  }

  private async tick(): Promise<void> {
    if (this.ended) return;
    let now = Date.now();
    const p = this.prefs;
    // AutoSave, one tab at a time
    if (!this.saving && !this.busy()) {
      const due = this.auto.due(this.ws.fileTabs.map((t) => ({ id: t.id, token: this.ws.token(t), dirty: t.dirty, on: this.autoOn(t) && !this.slow.has(t.id) })), now, p.autoSaveSeconds * 1000);
      const tab = this.ws.tabs.find((t) => t.id === due[0]);
      if (tab) {
        this.saving = true;
        this.slow.add(tab.id);
        await within(this.ws.save(tab, 'autosaved').finally(() => this.autoSaved(tab.id)), AUTO_SAVE_MS);
        this.saving = false;
        now = Date.now();
      }
    }
    // recovery copies, and saying the app is still running
    if (p.recoveryMinutes > 0) {
      if (now - this.lastCopy >= p.recoveryMinutes * 60_000 && !this.busy()) {
        this.lastCopy = this.lastBeat = now;
        await this.copyNow().catch(() => {});
        if (this.workKept()) this.host.allKept?.();
      } else if (now - this.lastBeat >= BEAT_MS) {
        this.lastBeat = now;
        await this.beat();
      }
    } else if (this.lastCopy) {
      // switched off: the copies made so far go
      // (the list of lock files stays: the files are still open)
      // (but for those of tabs reopened from one and not saved since)
      this.lastCopy = 0;
      // (nor is anything said any more of one that couldn't be made)
      this.uncopied.clear();
      closeNotice(UNCOPIED);
      await this.recovery.dropCopies((id) => this.recovery.reopened.has(id) && this.ws.fileTabs.some((t) => t.id === id && t.dirty)).catch(() => {});
    } else if (this.recovery.count) {
      // (a tab reopened from a copy keeps it with copies switched off too, until it is saved or closed: edited after a save, the copy is an old one)
      await this.recovery.dropCopies((id) => this.recovery.reopened.has(id) && this.ws.fileTabs.some((t) => t.id === id && t.dirty)).catch(() => {});
      if (this.recovery.count && now - this.lastBeat >= BEAT_MS) { this.lastBeat = now; await this.beat(); }
    }
    // (AutoSave switched, or held off for a file, since the list was written: said now, not at the next beat)
    if (this.recovery.count && this.flagsSaid !== JSON.stringify(this.flagsNow())) await this.beat();
    if (this.checking) return;
    this.checking = true;
    try {
      if (now - this.lastDisk >= DISK_MS) {
        this.lastDisk = now;
        for (const t of this.ws.fileTabs) if (this.ws.tabs.includes(t)) await this.check(this.diskChecks, t, () => this.checkDisk(t));
      }
      if (desktop && now - this.lastLocks >= LOCK_MS) {
        this.lastLocks = now;
        for (const t of this.ws.fileTabs) if (t.ref.kind === 'path') await this.check(this.lockChecks, t, () => this.checkLocks(t));
        // (an SI project's too: written again after a colleague's took its place and went)
        for (const t of [...this.ws.tabs]) if (t.si && t.ref.kind === 'path') await this.check(this.lockChecks, t, () => this.checkSiLock(t));
      }
    } finally {
      this.checking = false;
    }
  }

  /** Say the app is still running; the list then has each tab's AutoSave switch as it is now. */
  private beat(): Promise<void> {
    const now = this.flagsNow();
    this.flagsSaid = JSON.stringify(now);
    return this.recovery.beat(now).catch(() => {});
  }

  private flagsNow() {
    return this.ws.fileTabs.map((t) => ({ id: t.id, name: t.name, path: t.ref.kind === 'path' ? t.ref.path : null, ...this.flagsOf(t) }));
  }

  /** What a tab's recovery copy says about it besides its contents (recovery.ts Copyable). */
  private flagsOf(t: Tab): { v3000: boolean; ketJson: boolean; wordInside: boolean; autoSave?: boolean; paused: boolean } {
    return { v3000: !!t.v3000, ketJson: !!t.ketJson, wordInside: !!t.wordInside, autoSave: t.autoSave ?? undefined, paused: this.paused.has(t.id) };
  }

  /**
   * One tab's check, waited for no longer than CHECK_MS: a file on a drive that has stopped
   * answering keeps no other tab's from being checked. Not begun while the last one of the same
   * file is still under way.
   */
  private async check(under: Map<number, FileRef>, t: Tab, f: () => Promise<void>): Promise<void> {
    const ref = t.ref, was = under.get(t.id);
    if (was && sameRef(was, ref)) return;
    under.set(t.id, ref);
    await within(f().finally(() => { if (under.get(t.id) === ref) under.delete(t.id); }), CHECK_MS);
  }

  /** A tab reopened after an update: the copy it opened from is its recovery copy (when it hasn't changed since). */
  adopt(t: Tab, file: string, data: Uint8Array, token = this.ws.token(t)): void {
    if (this.ended || !t.dirty) return;
    // (`token`: its edit count when it was opened from the copy, so a change since is copied again)
    void this.recovery.adopt({ id: t.id, name: t.name, mode: t.mode, path: t.ref.kind === 'path' ? t.ref.path : null, stamp: t.stamp, token, ...this.flagsOf(t) }, file, data).catch(() => {});
  }

  /** Copy every tab with unsaved changes now (and delete copies no longer needed). */
  copyNow(): Promise<number> {
    const ws = this.ws, host = this.host, flags = (t: Tab) => this.flagsOf(t);
    // (whether its drawing is lent out, and what it holds, are read when its turn comes to be
    // copied: the copies wait for others being made first, and a structure may be drawn meanwhile)
    // (its name, file and how the file is written are read together, when its turn comes, as its token is:
    // a Save As meanwhile changes them all, never the format alone beside the old name)
    const tabs: Copyable[] = ws.fileTabs.map((t) => ({
      id: t.id, get name() { return t.name; }, mode: t.mode, get path() { return t.ref.kind === 'path' ? t.ref.path : null; }, get stamp() { return t.stamp; },
      get dirty() { return t.dirty; }, get token() { return ws.token(t); }, copy: () => ws.copyOf(t, true, true), get held() { return !!host.lent?.(t) && !ws.setAside(t); },
      get v3000() { return !!t.v3000; }, get ketJson() { return !!t.ketJson; }, get wordInside() { return !!t.wordInside; }, get autoSave() { return flags(t).autoSave; }, get paused() { return flags(t).paused; },
    }));
    return this.recovery.copy(tabs).finally(() => this.tellUncopied());
  }

  /** The tabs with no recovery copy of their latest changes, as last told. */
  private uncopied = new Set<number>();

  /**
   * After a round of copies: tabs that couldn't be copied are said once, in one notice, and not
   * again each time they are tried (until one is copied, saved or closed, and fails anew).
   */
  private tellUncopied(): void {
    if (this.ended) return;
    const failed = [...this.recovery.failed].filter(([id]) => this.ws.fileTabs.some((t) => t.id === id && t.dirty));
    const fresh = failed.some(([id]) => !this.uncopied.has(id));
    const fewer = failed.length < this.uncopied.size;
    this.uncopied = new Set(failed.map(([id]) => id));
    if (!failed.length) { closeNotice(UNCOPIED); return; }
    // (a notice still showing is made to name only the tabs it is still about)
    if (!fresh && !(fewer && hasNotice(UNCOPIED))) return;
    console.warn('A recovery copy could not be made', failed[0][1]);
    this.sayUncopied();
  }

  /** Say which tabs have no recovery copy of their latest changes. */
  private sayUncopied(): void {
    const tabs = this.ws.fileTabs.filter((t) => this.uncopied.has(t.id));
    if (!tabs.length) { closeNotice(UNCOPIED); return; }
    const names = tabs.length < 3 ? tabs.map((t) => t.name).join(' and ') : `${tabs.length} files`;
    // (Save leaves the notice until the file is saved: a canceled Save As settles nothing)
    notice(UNCOPIED, `Couldn’t make a recovery copy of ${names}`, `${tabs.length < 3 ? '' : `${tabs.map((t) => t.name).join(', ')}.\n`}Your work is still here, but the latest changes couldn’t be recovered after a crash: save ${tabs.length > 1 ? 'these files' : 'this file'} now.`, [
      ...(tabs.length === 1 ? [{ label: 'Save', run: () => void this.ws.save(tabs[0]), main: true, stay: true }] : []),
      { label: 'Dismiss', run: () => {} },
    ]);
  }

  /** A tab saved or closed needs no recovery copy: a notice still showing names only the others, or goes. */
  private copyNotNeeded(tab: Tab): void {
    if (this.uncopied.delete(tab.id) && hasNotice(UNCOPIED)) this.sayUncopied();
  }

  // ---------------------------------------------------------------- AutoSave

  /** Whether AutoSave is holding off a tab until it is saved by hand. */
  isPaused(t: Tab): boolean {
    return this.paused.has(this.own(t).id);
  }

  /** The tab that owns a tab's file: AutoSave is the document's, whichever of its windows is asked about. */
  private own(t: Tab): Tab {
    return this.ws.mainOf?.(t) ?? t;
  }

  /** Hold AutoSave off a tab until it is saved by hand (a tab reopened after an update whose file has moved, or that was held off before). */
  pause(t: Tab): void {
    t = this.own(t);
    this.paused.add(t.id);
    this.untilSaved.add(t.id);
    this.missingPaused.delete(t.id);
  }

  /** Whether AutoSave is on for a tab's document (its own switch, or the option), whatever else stops it. */
  autoSaveWanted(t: Tab): boolean {
    return this.own(t).autoSave ?? this.prefs.autoSave;
  }

  /** Whether AutoSave saves a tab as things are now: switched on, for a file it can write, and not paused. */
  autoOn(t: Tab): boolean {
    return this.autoSaveWanted(t) && this.ws.canAutoSave(t) && !this.paused.has(t.id);
  }

  /** Why AutoSave leaves the tab's kind of file alone, and what to save it as instead ('' when it is another reason, as for a tab never saved). */
  private whyNoAutoSave(tab: Tab): string {
    const ext = extensionOf(tab.name);
    if (tab.ref.kind === 'none' || tab.ref.kind === 'embedded') return '';
    if (tab.book?.macros && !tab.macrosLeftOut && ext !== 'xlsm') return `AutoSave is off because saving a .${ext} file would leave out this workbook’s macros. Save as .xlsm (File ▸ Save As) to keep them and use AutoSave.`;
    const drawing = tab.mode !== 'sheet' && (ext === 'sdf' || ext === 'sd');
    const [keeps, instead] = !drawing && ['csv', 'tsv', 'txt', 'sdf', 'sd'].includes(ext) ? ['keep only one sheet\'s values', 'xlsx']
      : ['rtf', 'odt'].includes(ext) ? ['keep structures only as pictures', 'docx']
        : drawing || ['mol', 'rxn', 'mrv', 'ket', 'cml', 'json'].includes(ext) ? ['keep only part of what a drawing can hold', 'cdxml'] : ['', ''];
    return keeps && `AutoSave is off for .${ext} files, which ${keeps}. Save as .${instead} (File ▸ Save As) to use AutoSave.`;
  }

  /** File > AutoSave: switch it for the document of the tab showing, in all its windows. A tab never saved is saved first. */
  async toggleAutoSave(shown: Tab): Promise<void> {
    let tab = this.own(shown);
    const on = !this.autoSaveWanted(tab);
    if (on && !this.ws.canAutoSave(tab)) {
      const why = this.whyNoAutoSave(tab);
      if (why) { this.host.flash(why, 8000); return; }
      if (!desktop && tab.ref.kind === 'none' && !('showSaveFilePicker' in window)) {
        this.host.flash('AutoSave needs a browser that can save back to a file (Chrome or Edge), or the desktop app.', 8000);
        return;
      }
      this.host.flash('Choose where to save the file; AutoSave then keeps it saved.', 5000);
      if (!(await this.ws.saveAs(tab))) return;
      // (another window may own the file by now)
      tab = this.own(shown);
      if (!this.ws.canAutoSave(tab)) {
        // (saved in a kind of file AutoSave leaves alone)
        const now = this.whyNoAutoSave(tab);
        if (now) this.host.flash(now, 8000);
        return;
      }
    }
    tab.autoSave = on;
    const waits = this.untilSaved.has(tab.id);
    if (!waits) this.paused.delete(tab.id);
    this.host.flash(on ? waits ? `AutoSave on for ${tab.name}: it starts once you save the file (Ctrl+S).` : `AutoSave on for ${tab.name}: it saves automatically ${this.prefs.autoSaveSeconds} seconds after the last change.` : `AutoSave off for ${tab.name}: press Ctrl+S to save.`, 5000);
    this.host.refresh();
    if (this.recovery.count && !this.ended) void this.beat();
  }

  // ---------------------------------------------------------------- the workspace's save hooks

  async beforeWrite(tab: Tab, ref: FileRef, name: string, how: SaveHow): Promise<'go' | 'stop' | 'save-as'> {
    if (ref.kind === 'none') return 'go';
    const p = this.prefs;
    // saving over a file someone or something else has changed since it was opened or saved here
    if (sameRef(tab.ref, ref) && (tab.stamp || tab.stampUnknown) && p.changedOnDisk !== 'ignore' && !this.isWriting(tab)) {
      const writes = this.writes.get(tab.id) ?? 0;
      // (after a reload the browser asks again before a file can be looked at: asked here, straight after the
      // click or key, or a change made meanwhile would be written over with nothing said)
      if (how === 'saved' && ref.kind === 'handle' && 'requestPermission' in ref.handle && await waitsForPermission(ref.handle) && !(await mayWrite(ref.handle, true))) {
        this.host.flash(`The browser didn’t allow saving to ${name}. File ▸ Save As saves it elsewhere.`, 8000);
        return 'stop';
      }
      // (AutoSave takes one that doesn't answer as one that can't be read for now: it goes on by itself once it can)
      const web = ref.kind === 'handle' ? await answers(readWebStamp(ref.handle)).catch((e: unknown) => { if (how === 'autosaved' && tab.stamp) return { now: null, missing: false }; throw e; }) : null;
      const disk = web ? web.now : await answers(stampOf(ref));
      // (a path the browser can't look at is taken as gone, as before: AutoSave waits rather than writing a new file; a browser that has to ask for permission first says nothing of the file)
      const missing = disk ? undefined : ref.kind === 'path' ? (desktop ? await answers(fileMissing(ref.path)) : true) : web && ref.kind === 'handle' && !(await waitsForPermission(ref.handle)) ? web.missing : undefined;
      // (another save of this tab started meanwhile: the stamp may be its half-written file)
      const ours = this.isWriting(tab) || (this.writes.get(tab.id) ?? 0) !== writes;
      const seen = ours ? null : savedOverCheck(tab.stamp, !!tab.stampUnknown, disk, missing);
      // the file has gone missing (moved, or a sync or drive away for a moment): AutoSave waits
      // rather than making a new file in its place; saving by hand recreates it
      if (seen === 'missing') {
        if (how === 'autosaved') {
          this.missing(tab);
          return 'stop';
        }
      } else if (seen) {
        const unknown = seen === 'unknown';
        if (how === 'autosaved') {
          if (disk) {
            this.paused.add(tab.id);
            await this.changedOnDisk(tab, disk, unknown);
          } else if (tab.stamp) {
            // (a file kept a stamp of that can't be looked at for now, as a network drive away a moment:
            // AutoSave waits, and goes on by itself once the file is seen again as it was, as for a missing one)
            if (this.told.get(tab.id) !== MISSING) {
              this.told.set(tab.id, MISSING);
              if (!this.paused.has(tab.id)) { this.paused.add(tab.id); this.missingPaused.add(tab.id); }
              notice(`disk-${tab.id}`, `AutoSave paused for ${tab.name}`, `${name} can’t be read just now, so it couldn’t be checked for changes made outside Chemweave. AutoSave goes on once it can be read again; Save saves it now.`, [
                { label: 'Save As…', run: () => void this.ws.saveAs(tab), main: true },
                { label: 'Dismiss', run: () => {} },
              ]);
            }
          } else {
            this.paused.add(tab.id);
            this.missingPaused.delete(tab.id);
            notice(`disk-${tab.id}`, `AutoSave stopped for ${tab.name}`, `${name} couldn’t be checked for changes made outside Chemweave. AutoSave waits until you save it yourself (Ctrl+S).`, [
              { label: 'Save As…', run: () => void this.ws.saveAs(tab), main: true },
              { label: 'Dismiss', run: () => {} },
            ]);
          }
          return 'stop';
        }
        const i = await choose('File Changed on Disk', unknown
          ? `${name} may have been changed by another program or person since it was opened or recovered here${disk ? ` (${when(disk.modified)})` : ''}. Saving now overwrites anything saved there.`
          : `${name} was changed by another program or person since you opened or saved it (${when(disk!.modified)}). Saving now overwrites those changes.`,
          ['Cancel', 'Save As…', 'Save Anyway'], 1);
        if (i === 1) return 'save-as';
        if (i !== 2) return 'stop';
      }
    }
    // the file as it was, before this session first writes over it
    const key = await answers(versionKey(ref, name));
    if (key && this.versions.firstSave(key)) {
      const slow = setTimeout(() => this.host.flash(`${name} is still being read, to keep it as an earlier version before it is saved.`, 9000), ANSWER_MS);
      const was = p.versionsKeep > 0 ? await answers(readRef(ref), 10).finally(() => clearTimeout(slow)) : null;
      clearTimeout(slow);
      // the file is there with something in it, but couldn't be read: no copy of it can be kept
      let failed: string | null = null;
      if (was && was.length) {
        failed = await this.versions.add(key, was, 'before', { keep: p.versionsKeep, days: p.versionsDays, ext: extensionOf(name) })
          .then(() => null, (e: unknown) => (e instanceof Error ? e.message : String(e)) || 'it couldn’t be written');
      } else if (p.versionsKeep > 0 && !was) {
        // (and when even its size can't be looked at, it may be there with something in it: asked too,
        // unless it is plainly not there)
        const st = await answers(stampOf(ref));
        if (st ? st.size > 0 : await answers(this.mayBeThere(ref))) failed = 'the file couldn’t be read';
      }
      if (failed !== null && !(await this.overwriteUnkept(tab, name, how, failed))) return 'stop';
      // (Save Anyway is the answer for this session: later saves, AutoSave's too, don't ask again,
      // and a file too big to read for a copy is AutoSaved once it has been saved by hand)
      if (failed !== null || !(was && was.length)) this.versions.saw(key);
    }
    // the file is being written from here until written(): not "changed on disk"
    this.writing.set(tab.id, [...(this.writing.get(tab.id) ?? []), ref]);
    this.writes.set(tab.id, (this.writes.get(tab.id) ?? 0) + 1);
    return 'go';
  }

  /** Whether a file that couldn't be looked at may be there all the same (true when that can't be told either). */
  private async mayBeThere(ref: FileRef): Promise<boolean> {
    if (ref.kind === 'handle') return !(await readWebStamp(ref.handle)).missing;
    if (ref.kind !== 'path') return false;
    // (path_found, as fileMissing: a path whose details can't be read counts as there, never as missing)
    return fileMissing(ref.path).then((missing) => !missing, () => true);
  }

  /**
   * The file as it was before this session's first save couldn't be kept in Version History
   * (`why`). AutoSave doesn't write over it: it waits, and says so. Saving by hand asks first.
   * True: write over it anyway.
   */
  private async overwriteUnkept(tab: Tab, name: string, how: SaveHow, why: string): Promise<boolean> {
    const text = `${name} as it is on disk couldn’t be kept in Version History before saving over it (${why}).`;
    if (how === 'autosaved') {
      this.paused.add(tab.id);
      this.missingPaused.delete(tab.id);
      notice(`autosave-${tab.id}`, `AutoSave didn’t save ${tab.name}`, `${text}\nAutoSave waits until you save it yourself (Ctrl+S). Your changes are still here${this.recovery.copied(tab.id, this.ws.token(tab)) ? ', and in the recovery copies' : ''}.`, [
        { label: 'Save As…', run: () => void this.ws.saveAs(tab), main: true },
        { label: 'Dismiss', run: () => {} },
      ]);
      return false;
    }
    return (await choose('Save Without a Copy?', `${text} Saving now writes over it with no earlier version kept.`, ['Cancel', 'Save Anyway'], 0)) === 1;
  }

  /** The write beforeWrite let go has ended, saved or not. */
  written(tab: Tab, ref?: FileRef): void {
    const left = [...(this.writing.get(tab.id) ?? [])];
    const i = ref ? left.indexOf(ref) : 0;
    left.splice(i < 0 ? 0 : i, 1);
    if (left.length) this.writing.set(tab.id, left);
    else this.writing.delete(tab.id);
  }

  private isWriting(t: Tab): boolean {
    // (a save to a drive that stopped answering is still being written while the tab, saved as another file
    // since, is that file's: it is looked at as any)
    return (this.writing.get(t.id) ?? []).some((r) => t.ref.kind === 'none' || r === t.ref || sameRef(r, t.ref) || !this.ws.isSlowSave?.(r));
  }

  /** Whether a save of the tab is under way: being written, waiting on a question, or its Save As window open. */
  private isSaving(t: Tab): boolean {
    return this.isWriting(t) || !!this.ws.saving?.(t);
  }

  saved(tab: Tab, data: Uint8Array, how: SaveHow, was: FileRef): void {
    const p = this.prefs;
    // (a save whose stamp couldn't be taken stays unknown: the workspace has set it)
    if (tab.stamp) tab.stampUnknown = false;
    // (changed again while it was written, it still needs one)
    if (!tab.dirty) { this.copyNotNeeded(tab); this.recovery.reopened.delete(tab.id); }
    // (an AutoSave let go just before the file went missing settles nothing: AutoSave stays paused
    // until the file is seen back, or the tab is saved by hand)
    if (how === 'saved' || !this.isMissing(tab)) {
      if (how === 'saved') { this.paused.delete(tab.id); this.untilSaved.delete(tab.id); closeNotice(`autosave-${tab.id}`); }
      // a changed-on-disk notice this save has settled (the file is now what the tab holds): AutoSave goes on
      else if (this.told.has(tab.id)) this.paused.delete(tab.id);
      this.told.delete(tab.id);
      this.missingPaused.delete(tab.id);
      closeNotice(`disk-${tab.id}`);
    }
    void versionKey(tab.ref, tab.name).then((key) => { if (key) void this.versions.add(key, data, how, { keep: p.versionsKeep, days: p.versionsDays, every: how === 'autosaved' ? p.versionMinutes : 0, ext: extensionOf(tab.name) }).catch(() => {}); });
    // Save As somewhere else: the lock moves with it
    // (and who had the old file open says nothing about the new one: no "no longer open" notice for it)
    if (!sameRef(was, tab.ref)) {
      this.newFile(tab);
      this.holders.delete(tab.id);
      closeNotice(`lock-${tab.id}`);
      void this.unlock(tab, was).then(() => this.checkLocks(tab));
      this.conflicts.delete(tab.id);
    }
  }

  /** The tab has another file than before: its recovery copy stops naming that one (Recovery.unfile). */
  private newFile(tab: Tab): void {
    if (!this.ended) void this.recovery.unfile(tab.id, tab.name).catch(() => {});
  }

  /** Whether the tab's file was missing when last looked at (also as the window that had the file before it found it). */
  private isMissing(t: Tab): boolean {
    return this.told.get(t.id) === MISSING || this.missingPaused.has(t.id);
  }

  autoSaveFailed(tab: Tab, message: string): void {
    this.paused.add(tab.id);
    this.missingPaused.delete(tab.id);
    notice(`autosave-${tab.id}`, `AutoSave couldn’t save ${tab.name}`, `${message}\nAutoSave waits until you save it yourself (Ctrl+S). Your changes are still here${this.recovery.copied(tab.id, this.ws.token(tab)) ? ', and in the recovery copies' : ''}.`, [
      { label: 'Save As…', run: () => void this.ws.saveAs(tab), main: true },
      { label: 'Dismiss', run: () => {} },
    ]);
  }

  opened(tab: Tab): void {
    this.told.delete(tab.id);
    if (tab.ref.kind === 'path') void this.checkLocks(tab);
  }

  /** A tab closed; `heir`: the window of the same document that takes over its file, with its recovery copy and what holds AutoSave off it. */
  dropped(tab: Tab, heir?: Tab): void {
    if (heir) {
      for (const held of [this.paused, this.untilSaved, this.missingPaused]) if (held.has(tab.id)) held.add(heir.id);
      if (this.slow.has(tab.id)) { this.slow.add(heir.id); this.slowHeir.set(tab.id, heir.id); }
      if (!this.ended) void this.recovery.move(tab.id, heir.id).catch(() => {});
    } else if (!this.ended) void this.recovery.closed(tab.id).catch(() => {});
    this.copyNotNeeded(tab);
    void this.unlock(tab, tab.ref);
    this.locks.delete(tab.id);
    this.holders.delete(tab.id);
    this.conflicts.delete(tab.id);
    this.paused.delete(tab.id);
    this.untilSaved.delete(tab.id);
    this.missingPaused.delete(tab.id);
    this.told.delete(tab.id);
    this.notReloaded.delete(tab.id);
    this.auto.done(tab.id);
    this.writing.delete(tab.id);
    this.writes.delete(tab.id);
    this.diskChecks.delete(tab.id);
    this.lockChecks.delete(tab.id);
    // (exact keys: closing tab 1 must not close tab 12's notices)
    closeNotice(`disk-${tab.id}`);
    closeNotice(`lock-${tab.id}`);
    closeNotice(`onedrive-${tab.id}`);
    closeNotice(`autosave-${tab.id}`);
  }

  // ---------------------------------------------------------------- changed on disk

  private async checkDisk(t: Tab): Promise<void> {
    if (t.ref.kind === 'none' || !t.stamp || this.prefs.changedOnDisk === 'ignore' || this.isSaving(t)) return;
    const writes = this.writes.get(t.id) ?? 0, ref = t.ref;
    const disk = await stampOf(ref);
    // (saved somewhere else meanwhile: an answer that took its time is about another file)
    if (!sameRef(ref, t.ref)) return;
    // this app wrote the file meanwhile (or is writing it): the stamp read may be from half way through
    if (this.isSaving(t) || (this.writes.get(t.id) ?? 0) !== writes) return;
    if (!this.ws.tabs.includes(t)) return;
    if (sameStamp(disk, t.stamp)) {
      // back as it was after being missing for a while (a sync putting it back): AutoSave goes on
      // again, unless it was held off for another reason too (a failed AutoSave, say)
      if (this.isMissing(t)) {
        this.told.delete(t.id);
        if (this.missingPaused.delete(t.id)) this.paused.delete(t.id);
        closeNotice(`disk-${t.id}`);
      }
      return;
    }
    if (!disk) {
      if (t.ref.kind === 'path') this.missing(t);
      return;
    }
    if (!t.dirty && this.prefs.changedOnDisk === 'reload') {
      const mark = `${disk.modified}:${disk.size}`, last = this.notReloaded.get(t.id);
      // (one that couldn't be read just now, locked while a sync writes it, is tried again; one that couldn't be opened isn't, until it changes)
      if (last?.mark !== mark || last.unread) {
        if (last?.mark !== mark) this.notReloaded.delete(t.id);
        if (await this.reload(t, true, mark)) { this.host.flash(`${t.name} was changed outside Chemweave, so it has been reloaded.`, 6000); return; }
        const now = this.notReloaded.get(t.id);
        // (one that still can't be read after a few checks is offered, with the notice's own Reload, not tried for good)
        if (!now || (now.unread && now.tries < UNREAD_TRIES) || !this.ws.tabs.includes(t)) return;
        now.unread = false;
      }
    }
    await this.changedOnDisk(t, disk);
  }

  /**
   * The tab's file is missing (moved, renamed or deleted): said once; saving by hand puts it back.
   * The tab keeps the file's stamp, so a file that comes back changed (a sync, a copy put back) is
   * still noticed, and AutoSave waits meanwhile rather than writing a file in its place.
   */
  private missing(t: Tab): void {
    if (t.ref.kind === 'none' || this.told.get(t.id) === MISSING) return;
    this.told.set(t.id, MISSING);
    if (!this.paused.has(t.id)) { this.paused.add(t.id); this.missingPaused.add(t.id); }
    notice(`disk-${t.id}`, `${t.name} is no longer on disk`, `${t.ref.kind === 'path' ? t.ref.path : t.name} was moved, renamed or deleted, or its drive is offline. Your work is still in this tab: Save recreates the file, or Save As saves it elsewhere.`, [
      { label: 'Save As…', run: () => void this.ws.saveAs(t), main: true },
      { label: 'Dismiss', run: () => {} },
    ]);
  }

  /** Ask what to do about a file changed elsewhere (once for each change). */
  private async changedOnDisk(t: Tab, disk: { modified: number; size: number }, unknown = false): Promise<void> {
    const mark = `${disk.modified}:${disk.size}`;
    if (this.told.get(t.id) === mark) return;
    this.told.set(t.id, mark);
    this.paused.add(t.id);
    this.missingPaused.delete(t.id);
    const wasDirty = t.dirty;
    const keepMine = () => { t.stamp = disk; t.stampUnknown = false; this.paused.delete(t.id); this.untilSaved.delete(t.id); this.told.delete(t.id); };
    // Reload on a notice given while the tab had no unsaved changes, clicked after some were made:
    // asked again, with the words for throwing them away
    const reload = () => {
      if (t.dirty && !wasDirty) {
        this.told.delete(t.id);
        this.host.flash(`You have changed ${t.name} since: reloading would discard your changes.`, 6000);
        void this.changedOnDisk(t, disk);
        return;
      }
      // (a reload cut short, the tab edited while the file was read: the notice comes back at the next
      // look at the file, as AutoSave stays paused, so Reload, Keep My Version and Open Their Version are offered again)
      void this.reload(t).then((ok) => { if (!ok && this.ws.tabs.includes(t) && this.told.get(t.id) === mark) this.told.delete(t.id); });
    };
    notice(`disk-${t.id}`, `${t.name} changed on disk`,
      (unknown
        ? `It may have been changed outside Chemweave (last changed ${when(disk.modified)}): by another program, someone else in a shared folder, or OneDrive bringing in changes.`
        : `It was changed ${when(disk.modified)} outside Chemweave: by another program, someone else in a shared folder, or OneDrive bringing in changes.`) +
      (t.dirty ? ' You also have unsaved changes. Reload discards them, Keep My Version overwrites theirs on the next save, and Open Their Version opens theirs in a new tab to compare.' : ' Reload shows their version; Keep My Version leaves the tab as it is.'), [
        { label: t.dirty ? 'Reload and Discard Mine' : 'Reload', run: reload, main: !t.dirty },
        { label: 'Keep My Version', run: keepMine, main: t.dirty },
        // (AutoSave stays paused: their version is only opened beside, so the next save of this tab
        // still asks before writing over it; the notice stays, to choose once they are compared)
        { label: 'Open Their Version', run: () => void this.openDiskCopy(t), stay: true },
      ]);
  }

  /** What to finish before a tab can be replaced (a structure drawn for it, a cell being typed in), or null. */
  private unfinished(t: Tab): string | null {
    return this.ws.drawnOver?.(t) ? 'finish the structure being drawn (Apply or Cancel)'
      : this.ws.typingOver?.(t) ? 'finish typing in the cell (Enter or Esc)' : null;
  }

  /**
   * Read the tab's file again, in place of what the tab has. A tab with no unsaved changes when
   * the reload starts (always so when the app reloads by itself, `auto`) is not replaced when it is
   * changed meanwhile: those changes were never agreed to be thrown away. `mark`: the change on disk
   * the app reloads it for; when the file couldn't be read or opened, that is noted (notReloaded).
   */
  async reload(t: Tab, auto = false, mark = ''): Promise<boolean> {
    // (a structure for a figure or cell drawn while this canvas waits aside, beside the document or
    // sheet, or a cell being typed in: reloaded when it is next checked after that is finished; asked for, it says why not)
    const busy = () => {
      const why = this.unfinished(t);
      if (!why) return false;
      if (!auto) {
        this.host.flash(`${t.name} was not reloaded: ${why} first. The change on disk is offered again then.`, 6000);
        // (the notice that offered it is closed: offered again at the next check)
        this.told.delete(t.id);
      }
      return true;
    };
    // (nor while the tab is being saved: the save would go on writing the file for the tab taken away,
    // over what was reloaded, and the new tab would take that for someone else's change)
    const isSaving = () => this.isSaving(t);
    const saving = () => {
      if (!isSaving()) return false;
      if (!auto) {
        this.host.flash(`${t.name} was not reloaded: it is being saved.`, 6000);
        this.told.delete(t.id);
      }
      return true;
    };
    if (busy() || saving()) return false;
    const ref = t.ref;
    const wasDirty = t.dirty && !auto;
    // what the tab held when the reload was asked for: only those changes were agreed to be thrown away
    const asked = wasDirty ? this.ws.token(t) : 0;
    // (closed, saved somewhere else, or edited while the file was read: nothing is reopened or thrown away)
    const still = () => this.ws.tabs.includes(t) && !isSaving() && (t.ref === ref || sameRef(t.ref, ref)) && (wasDirty ? this.ws.token(t) === asked : !t.dirty);
    // (the stamp is taken before the bytes are read: a change made between the two then shows as a
    // change on disk at the next save, which asks, rather than new bytes passing for the ones read)
    const stamp = await stampOf(ref);
    const bytes = await readRef(ref);
    if (busy() || saving()) return false;
    if (!still()) {
      if (!auto && this.ws.tabs.includes(t) && t.dirty) this.host.flash(`${t.name} was not reloaded: you changed it while it was being read.`, 6000);
      return false;
    }
    if (!bytes) {
      if (!auto || this.notReloaded.get(t.id)?.mark !== mark) this.host.flash(`Couldn’t read ${t.name} again.`);
      const last = this.notReloaded.get(t.id);
      if (auto) this.notReloaded.set(t.id, { mark, unread: true, tries: last?.mark === mark ? last.tries + 1 : 1 });
      return false;
    }
    const n = await this.ws.openAs(bytes, t.name, { name: t.name, ref, dirty: false, stamp, stampUnknown: !stamp && ref.kind !== 'embedded', replace: t, still, behind: true });
    // (refused because a structure was started while the file was read: said, and offered again, as above)
    if (!n && busy()) { this.told.delete(t.id); return false; }
    if (!n && saving()) return false;
    // (refused because something was typed while the file was read, in another window of it say: said, and offered again)
    if (!n && this.ws.tabs.includes(t) && t.dirty && !wasDirty) {
      if (!auto) this.host.flash(`${t.name} was not reloaded: you changed it while it was being read.`, 6000);
      this.told.delete(t.id);
      return false;
    }
    if (!n && auto && still()) this.notReloaded.set(t.id, { mark, unread: false, tries: 0 });
    return !!n;
  }

  private async openDiskCopy(t: Tab): Promise<void> {
    const bytes = await readRef(t.ref);
    if (!bytes) { this.host.flash(`Couldn’t read ${t.name} on disk just now. Try again in a moment.`, 6000); return; }
    const stem = t.name.replace(/\.[^.]*$/, ''), ext = t.name.slice(stem.length);
    await this.ws.openAs(bytes, t.name, { name: `${stem} (on disk)${ext}`, ref: { kind: 'none' }, dirty: false, stamp: null });
  }

  // ---------------------------------------------------------------- open elsewhere

  /** Someone else holding the file: a lock file (ours or LibreOffice's) or an Office owner file. */
  private async holder(path: string): Promise<Holder | null> {
    await this.whoAmI();
    const lock = lockPath(path);
    let read: Uint8Array | null = null;
    try { read = await readPath(lock, LOCK_FILE_MOST); } catch {
      // (no lock file is no one; one that is there but can't be read, no permission or open in
      // another program, is someone's, as the desktop shell takes it too: someone unknown. This
      // app's own lock is known without reading it)
      // (a file that can't be opened can still be seen to be there, as the shell's own check does)
      const missing = await fileMissing(lock);
      if (!this.hasLock(lock)) { if (!missing) return { user: '', host: '', since: '', by: 'unknown' }; }
      // (this app's own is gone, a sync or a person having deleted it: to be written again)
      else if (missing) this.lockReplaced(lock);
    }
    if (read) {
      const h = parseLock(new TextDecoder().decode(read));
      if (h) {
        const mine = h.by === 'app' && h.session === this.recovery.session;
        // left behind by a copy of this app on this computer that has stopped: it goes
        const stale = h.by === 'app' && h.user === this.me.user && h.host === this.me.host && !!h.session && !(await this.recovery.running(h.session));
        if (stale && h.session && !this.hasLock(lock)) await this.removeLock(lock, h.session);
        // (a sync put it in the place of this app's own: ours is gone, to be written again once theirs is)
        if (!mine && !stale) { this.lockReplaced(lock); return h; }
      }
    }
    const owners = officeOwnerPaths(path);
    for (const p of owners) {
      try { const h = parseOfficeOwner(await readPath(p, LOCK_FILE_MOST)); if (h) return h; } catch { /* none */ }
    }
    // Word editing a file in OneDrive with AutoSave on writes no owner file, but still holds the file
    if (owners.length && (await invoke<boolean>('file_held', { path }).catch(() => false))) return { user: '', host: '', since: '', by: 'office' };
    return null;
  }

  /** Put this app's lock file beside `path`. False: someone else's is there (it is left as it is). */
  private writeLock(path: string): Promise<boolean> {
    const lock = lockPath(path);
    const made = this.lockTurn(lock, () => this.makeLock(lock));
    const under = made.then((ours) => (ours ? lock : null), () => null);
    this.lockWrites.set(under, lock);
    void under.then(() => this.lockWrites.delete(under));
    return made;
  }

  /** Work on one lock file at a time, in the order asked: a file closed and opened again keeps its new lock. */
  private lockTurn<T>(lock: string, f: () => Promise<T>): Promise<T> {
    const was = this.lockTurns.get(lock);
    const turn = was ? was.then(f) : f();
    const done = turn.then(() => {}, () => {});
    this.lockTurns.set(lock, done);
    void done.then(() => { if (this.lockTurns.get(lock) === done) this.lockTurns.delete(lock); });
    return turn;
  }

  private async makeLock(lock: string): Promise<boolean> {
    // (asked for before the app began to close, but only got here now: nothing would take it away)
    if (this.ended) return false;
    try {
      await invoke('write_lock_file', { path: lock, contents: lockText(this.me, this.recovery.session) });
      return true;
    } catch (e) {
      const held = lockAlreadyHeld(e, this.recovery.session);
      if (!held) throw e;
      return held.mine;
    }
  }

  private async checkLocks(t: Tab): Promise<void> {
    if (!desktop || t.ref.kind !== 'path') return;
    const path = t.ref.path, p = this.prefs;
    const h = await this.holder(path);
    if (!this.ws.tabs.includes(t) || t.ref.kind !== 'path' || t.ref.path !== path) return;
    if (h) {
      const text = holderText(h);
      if (p.warnOpenElsewhere && this.holders.get(t.id) !== text) {
        notice(`lock-${t.id}`, `${t.name} is open elsewhere`, `Open by ${text}. If you both save, the last save wins and the other changes are lost. Work on a copy, or agree who saves.`, [
          { label: 'Work on a Copy', run: () => this.workOnCopy(t) },
          { label: 'Dismiss', run: () => {}, main: true },
        ]);
      }
      this.holders.set(t.id, text);
    } else {
      if (this.holders.has(t.id)) {
        this.holders.delete(t.id);
        closeNotice(`lock-${t.id}`);
        // a notice that stays until it is read (a flash could pass unseen while working in Word)
        if (p.warnOpenElsewhere) {
          notice(`lock-${t.id}`, `${t.name} is no longer open elsewhere`, 'No one else has it open now, so saving won\'t overwrite their changes. If it was changed, you\'ll see a “changed on disk” notice offering to reload.', [
            { label: 'Dismiss', run: () => {}, main: true },
          ]);
        }
      }
      if (p.lockFiles && this.locks.get(t.id) !== lockPath(path)) {
        try {
          // (a lock file someone else made a moment ago stays theirs: the next check shows who)
          if (await this.writeLock(path)) {
            this.locks.set(t.id, lockPath(path));
            this.noteLocks();
            // closed (or saved somewhere else) while the lock was being written: it goes again
            if (this.ended || !this.ws.tabs.includes(t) || t.ref.kind !== 'path' || t.ref.path !== path) await this.unlock(t, { kind: 'path', path });
          }
        } catch { /* a read-only folder: no lock, nothing else changes */ }
      } else if (!p.lockFiles && this.locks.has(t.id)) await this.unlock(t, t.ref);
    }
    // OneDrive's copy with this computer's name, when a change here and one elsewhere collided
    const copy = p.warnOpenElsewhere && inOneDrive(path) ? oneDriveConflictPath(path, this.me.host) : null;
    if (copy) {
      // (only a copy seen to be there counts: one that can't be looked at just now leaves what was known)
      const found = await pathFound(copy);
      const before = this.conflicts.get(t.id);
      if (found !== null) this.conflicts.set(t.id, found);
      if (found === true && before === false) {
        notice(`onedrive-${t.id}`, 'OneDrive kept a second copy', `OneDrive created ${baseName(copy)} beside ${t.name} because the file was changed in two places at once. Open it to compare and copy over what you need.`, [
          // (opened by its path, as File ▸ Open does: stamped before it is read, so a change OneDrive writes meanwhile is seen at a save)
          { label: 'Open a Copy', run: () => void this.ws.openPath(copy).catch((e: unknown) => this.host.flash(`Could not open ${baseName(copy)}: ${e instanceof Error ? e.message : String(e)}`)), main: true },
          { label: 'Dismiss', run: () => {} },
        ]);
      }
    }
  }

  // ---------------------------------------------------------------- SI project files
  // (.chemsi: their tabs aren't among the files this keeps, which are saved from what the tab
  // holds; an SI project saves its own working copy, src/main.ts. They are locked the same way.)

  /** Someone else holding the file at `path` (null: no one, or not known). */
  heldBy(path: string): Promise<Holder | null> {
    return desktop ? this.holder(path) : Promise.resolve(null);
  }

  /** Lock the file at `path` for tab `t` (a lock file beside it, as for the other files), when locks are on. */
  async lockFor(t: Tab, path: string): Promise<void> {
    if (!desktop || this.ended || !this.prefs.lockFiles || this.locks.get(t.id) === lockPath(path)) return;
    await this.whoAmI();
    try {
      if (!(await this.writeLock(path)) || this.ended) return;
      // (saved under another name while the lock was being written: the tab has the new file's lock, and this one goes again; so it does when the tab was closed, the project turned read-only or shared, or locks were turned off)
      if (!this.prefs.lockFiles || !this.ws.tabs.includes(t) || t.si?.readOnly || t.si?.isShared || t.ref.kind !== 'path' || !samePath(t.ref.path, path)) { if (!this.hasLock(lockPath(path))) await this.removeLock(lockPath(path), this.recovery.session); return; }
      this.locks.set(t.id, lockPath(path));
      this.noteLocks();
    } catch { /* a read-only folder: no lock */ }
  }

  /** Looks at the lock file of an SI project open to edit, as `checkLocks` does for other files: tells of someone else's, and puts this app's back when it is gone. */
  private async checkSiLock(t: Tab): Promise<void> {
    if (t.ref.kind !== 'path') return;
    // (read-only since: whose it is has been said)
    // (nor has one that several work on at once a lock file: anyone may have it open)
    if (t.si?.readOnly || t.si?.isShared) { if (this.holders.delete(t.id)) closeNotice(`lock-${t.id}`); await this.unlock(t, t.ref); return; }
    const path = t.ref.path, open = () => !this.ended && this.ws.tabs.includes(t) && !t.si?.readOnly && !t.si?.isShared && t.ref.kind === 'path' && t.ref.path === path;
    const h = await this.holder(path);
    if (!open()) { if ((t.si?.readOnly || t.si?.isShared) && this.holders.delete(t.id)) closeNotice(`lock-${t.id}`); return; }
    const text = h ? holderText(h) : '';
    if (h) {
      if (this.prefs.warnOpenElsewhere && this.holders.get(t.id) !== text) {
        notice(`lock-${t.id}`, `${t.name} is open elsewhere`, `Open by ${text}. If you both save, the last save wins and the other changes are lost. Agree who saves, or use Save As for a copy.`, [
          { label: 'Dismiss', run: () => {}, main: true },
        ]);
      }
      this.holders.set(t.id, text);
      return;
    }
    if (this.holders.delete(t.id)) closeNotice(`lock-${t.id}`);
    if (!this.prefs.lockFiles) { await this.unlock(t, t.ref); return; }
    await this.lockFor(t, path);
    // closed (or saved somewhere else) while the lock was being written: it goes again
    if (!open()) await this.unlockFor(t, path);
  }

  /** Take tab `t`'s lock off the file at `path` (saved somewhere else, or closed). */
  unlockFor(t: Tab, path: string): Promise<void> {
    return this.unlock(t, { kind: 'path', path });
  }

  /** Stop saving to a file someone else has open: the tab becomes an unsaved copy. */
  private workOnCopy(t: Tab): void {
    void this.unlock(t, t.ref);
    const stem = t.name.replace(/\.[^.]*$/, ''), ext = t.name.slice(stem.length);
    this.ws.letGoOfFile(t);
    t.ref = { kind: 'none' };
    t.name = `${stem} (copy)${ext}`;
    t.stamp = null;
    t.stampUnknown = false;
    t.dirty = true;
    if (t.deck || t.book || t.document) t.savedEdits = -1;
    // (every window of the document is one of the copy: one still tied to the original would be taken for it when that is opened)
    this.ws.syncWindows?.(t);
    this.newFile(t);
    this.holders.delete(t.id);
    this.host.refresh();
    this.host.flash(`Working on a copy: Save asks where to put ${t.name}.`, 6000);
  }

  /** Take this app's lock off a file, unless another tab still has the file open. */
  private async unlock(t: Tab, ref: FileRef): Promise<void> {
    const lock = this.locks.get(t.id);
    // (the same file under another spelling is the same lock)
    if (!lock || ref.kind !== 'path' || !samePath(lock, lockPath(ref.path))) return;
    this.locks.delete(t.id);
    const other = this.ended ? undefined : this.ws.fileTabs.find((o) => o !== t && o.ref.kind === 'path' && samePath(o.ref.path, ref.path));
    // the other tab takes the lock under its own spelling, as it will ask for it when it closes
    if (other && other.ref.kind === 'path') { this.locks.set(other.id, lockPath(other.ref.path)); return; }
    if (!this.hasLock(lock)) await this.removeLock(lock, this.recovery.session);
    this.noteLocks();
  }

  /**
   * Take a lock file away, only when it is still the one `session` wrote: a sync tool may have put a
   * colleague's lock in its place meanwhile, which says the file is open on their computer. One that
   * can't be read here is left to the desktop shell, which reads it again and removes it only when
   * it is that session's. False: it couldn't be taken away (its drive or share is away, say).
   */
  private removeLock(path: string, session: string): Promise<boolean> {
    const own = session === this.recovery.session;
    if (own) this.going.set(path, path);
    return this.lockTurn(path, async () => {
      let owner: string | null | undefined;
      try { owner = lockSession(new TextDecoder().decode(await readPath(path, LOCK_FILE_MOST))); } catch { owner = undefined; }
      // (a tab that opened the file again meanwhile has the lock now)
      if (own && this.hasLock(path)) { this.going.delete(path); return true; }
      const gone = (owner !== undefined && owner !== session) || (await invoke('remove_lock_file', { path, session }).then(() => true, () => false));
      if (gone && own) this.going.delete(path);
      return gone;
    });
  }

  /** Another user's lock file is where this app's was, or none is: no tab has a lock there any more. */
  private lockReplaced(path: string): void {
    const tabs = [...this.locks].filter(([, l]) => samePath(l, path));
    for (const [id] of tabs) this.locks.delete(id);
    if (tabs.length) this.noteLocks();
  }

  private hasLock(path: string): boolean {
    return [...this.locks.values()].some((l) => samePath(l, path));
  }

  /** Write down the lock files there are now (one that couldn't be taken away too), for the start after a crash. */
  private noteLocks(): void {
    if (!this.ended) void this.recovery.setLocks([...this.locks.values(), ...this.going.values()]).catch(() => {});
  }

  /**
   * Take away the lock files a crashed copy of this app left beside files (only those it wrote
   * itself), each by itself, so one on a drive that doesn't answer holds up no other. One that
   * can't be taken away now stays in that copy's list, for a later start.
   */
  private async clearStrayLocks(): Promise<void> {
    const all = await this.recovery.strayLocks();
    await Promise.all(all.flatMap((s) => s.paths.map(async (path) => {
      if (await this.removeLock(path, s.session)) await this.recovery.locksGone(s.session, [path]).catch(() => {});
    })));
  }

  // ---------------------------------------------------------------- Recover Unsaved Work

  /** File > Versions and Recovery > Recover Unsaved Work…: copies left by sessions that stopped unexpectedly. */
  async recoverCommand(): Promise<void> {
    let left: Session[] = [];
    try { left = await this.recovery.leftOver(this.prefs.recoveryDays); } catch (e) {
      await showError(`Could not search for recovery copies: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
    if (!left.length) {
      const m = this.prefs.recoveryMinutes;
      await choose('Recover Unsaved Work', `There is nothing to recover. ${m ? `While you work, each tab with unsaved changes is copied every ${m === 1 ? 'minute' : `${m} minutes`}; the copies are offered here if Chemweave closes before they are saved.` : 'Recovery copies are switched off (File ▸ Versions and Recovery ▸ AutoSave and Recovery Options).'}`, ['Close']);
      return;
    }
    await this.offer(left, false);
  }

  private async offer(left: Session[], atStart: boolean): Promise<void> {
    // (at a start, only what wasn't asked about before; Recover Unsaved Work lists every copy)
    const shown = atStart ? left.map(toOffer) : left;
    const r = await recoverDialog(shown, atStart);
    if (!r || r.action === 'later') {
      if (atStart) for (const s of left) await this.recovery.markOffered(s).catch(() => {});
      return;
    }
    if (r.action === 'discard') {
      const n = r.picked.length;
      if ((await choose('Delete Copies', `Delete ${n === 1 ? 'this copy' : `these ${n} copies`} of unsaved work? This can’t be undone.`, ['Cancel', 'Delete'], 0)) !== 1) {
        if (atStart) for (const s of left) await this.recovery.markOffered(s).catch(() => {});
        return;
      }
    }
    let opened = 0, unread = 0, waiting = 0;
    for (const [i, s] of left.entries()) {
      const mine = r.picked.filter((x) => x.session === shown[i]).map((x) => x.tab);
      // only the copies that are open in a tab now go: one that couldn't be read or opened stays to be tried again
      let done = mine, held = 0;
      if (r.action === 'reopen') {
        done = [];
        for (const t of mine) {
          const bytes = await this.recovery.read(s.session, t.file);
          if (!bytes) continue;
          const taken = t.path && this.ws.fileTabs.some((o) => o.ref.kind === 'path' && samePath(o.ref.path, t.path!));
          const ref: FileRef = t.path && desktop && !taken ? { kind: 'path', path: t.path } : { kind: 'none' };
          const stem = t.name.replace(/\.[^.]*$/, ''), ext = t.name.slice(stem.length);
          const tab = await this.ws.openAs(bytes, t.file, { name: taken ? `${stem} (recovered)${ext}` : t.name, ref, dirty: true, stamp: ref.kind === 'path' ? t.stamp : null, stampUnknown: ref.kind === 'path' && !t.stamp });
          if (tab) {
            // written as its file was: a V3000 molfile, a Ketcher .json (the copy is a .cdxml, which can't say)
            if (t.v3000) tab.v3000 = true;
            if (t.ketJson) tab.ketJson = true;
            // (a Word file named .rtf or .odt: Save still asks for a .docx, not written over in that format)
            if (t.wordInside) tab.wordInside = true;
            if (t.autoSave !== undefined) tab.autoSave = t.autoSave;
            // (a copy says what its tab held some time before the app stopped, and the file may have been left
            // as it was on purpose, by a Save As just after: AutoSave never writes a reopened copy over it. It
            // waits for a Save by hand)
            this.pause(tab);
            if (this.autoSaveWanted(tab) && this.ws.canAutoSave(tab)) waiting++;
            opened++;
            // the copy it opened from is its recovery copy until the next one is made, as a tab reopened
            // after an update has it (adopt): its old copy is deleted below, and the app may stop again first
            // (when the new copy couldn't be written, or the app is closing, the old one is kept: it is the only copy)
            const adopted = !tab.dirty || (!this.ended && await this.recovery.adopt({ id: tab.id, name: tab.name, mode: tab.mode, path: tab.ref.kind === 'path' ? tab.ref.path : null, stamp: tab.stamp, token: this.ws.token(tab), ...this.flagsOf(tab) }, t.file, bytes).then(() => true, () => false));
            if (adopted) done.push(t);
            else held++;
          }
        }
        unread += mine.length - done.length - held;
      }
      // (counted before: forget leaves only the copies that stay in its list)
      const all = s.tabs.length;
      if (done.length) await this.recovery.forget(s, done.map((t) => t.file)).catch(() => {});
      if (atStart && done.length < all) await this.recovery.markOffered(s).catch(() => {});
    }
    const kept = unread ? ` ${unread === 1 ? 'One copy' : `${unread} copies`} couldn’t be opened; ${unread === 1 ? 'it is' : 'they are'} kept, and File ▸ Versions and Recovery ▸ Recover Unsaved Work can try again.` : '';
    if (r.action === 'reopen') this.host.flash((opened ? `Recovered ${opened} file${opened === 1 ? '' : 's'}, not saved yet: Save keeps ${opened === 1 ? 'it' : 'them'} (files that had been saved are saved to their original location).${waiting ? ` AutoSave waits until you save ${opened === 1 ? 'it' : 'them'} yourself (Ctrl+S).` : ''}` : 'The copies couldn’t be read.') + kept, 8000);
    else this.host.flash('Deleted the copies.');
  }

  // ---------------------------------------------------------------- Version History

  /** File > Versions and Recovery > Version History…: the kept versions of the tab's file. */
  async historyCommand(tab: Tab): Promise<void> {
    tab = this.ws.mainOf?.(tab) ?? tab;
    // (only looked up: a browser file just looked at claims no key, so the versions kept under its name before
    // stay with the file that saves first; one with no key of its own yet has no versions listed)
    const found = await versionKey(tab.ref, tab.name, true);
    const key = found ?? (tab.ref.kind === 'handle' ? '' : null);
    const p = this.prefs;
    if (key === null) {
      await choose('Version History', `${tab.name} hasn’t been saved as a file yet. Once it is, a version is kept each time it’s saved${p.versionsKeep ? '' : ' (when Version History is switched on in File ▸ Versions and Recovery ▸ AutoSave and Recovery Options)'}.`, ['Close'], 0, undefined, 'keep-choose-narrow');
      return;
    }
    const list = key ? await this.versions.list(key).catch(() => [] as Version[]) : [];
    const place = tab.ref.kind === 'path' ? tab.ref.path : tab.name;
    const note = p.versionsKeep
      ? `Up to ${p.versionsKeep} versions are kept${p.versionsDays ? `, for ${p.versionsDays} days` : ''} (File ▸ Versions and Recovery ▸ AutoSave and Recovery Options).`
      : 'Version History is switched off: File ▸ Versions and Recovery ▸ AutoSave and Recovery Options switches it on. Versions kept before are still here.';
    versionDialog(tab.name, place, list, note, {
      open: (v) => void this.openVersion(tab, key, v),
      restore: (v) => this.restoreVersion(tab, key, v),
      // (a list that couldn't be read is left as it is: said, and the version stays listed)
      remove: (v) => this.versions.remove(key, v).catch((e: unknown) => {
        this.host.flash(`That version couldn’t be deleted: ${e instanceof Error ? e.message : String(e)}`, 8000);
        throw e;
      }),
    });
  }

  private async openVersion(tab: Tab, key: string, v: Version): Promise<void> {
    const bytes = await this.versions.read(key, v);
    if (!bytes) { this.host.flash('That version couldn’t be read.'); return; }
    const ext = '.' + (extensionOf(v.file) || extensionOf(tab.name));
    const stem = tab.name.replace(/\.[^.]*$/, '');
    await this.ws.openAs(bytes, withExtension(v.file, ext.slice(1)), { name: `${stem} (${versionStamp(v.at)})${ext}`, ref: { kind: 'none' }, dirty: false, stamp: null });
  }

  private async restoreVersion(tab: Tab, key: string, v: Version): Promise<boolean> {
    tab = this.ws.mainOf?.(tab) ?? tab;
    if (!this.ws.tabs.includes(tab)) return false;
    // (nor while the tab is being saved, as for Reload: the save would go on for the tab taken away)
    const refused = () => {
      const busy = this.unfinished(tab);
      const why = busy ? `${busy} first, then restore it.`
        : this.isSaving(tab) ? `${tab.name} is being saved. Restore it again once it is saved.` : '';
      if (why) this.host.flash(`The version wasn’t restored: ${why}`, 6000);
      return !!why;
    };
    if (refused()) return false;
    const i = await choose('Restore Version', `Replace the current contents of ${tab.name} with the version from ${when(v.at)}? The current state is saved as a version first, so this can be undone from Version History.`, ['Cancel', 'Restore'], 1);
    if (i !== 1) return false;
    if (refused()) return false;
    const bytes = await this.versions.read(key, v);
    if (!bytes) { this.host.flash('That version couldn’t be read.'); return false; }
    const p = this.prefs;
    // (what the tab had when it was kept: changed after that, the restore would throw the change away unkept)
    let mark: ReturnType<Workspace['token']> | undefined;
    try {
      // a tab with no changes since it was saved, whose file is kept as a version already, has
      // nothing more to keep (a copy of it in the tab's own kind, below, would never match that
      // version, and each restore would add one, pushing out the oldest real version)
      const kept = await this.versions.list(key);
      if (!this.ws.tabs.includes(tab)) return false;
      if (refused()) return false;
      // (another window of the document, or a split screen canvas, may have uncommitted typing: put it
      // into the document before checking dirty or taking the snapshot, so nothing misses the snapshot)
      this.ws.flushTab?.(tab);
      // (nor is it so for a tab saved here in a kind that keeps only part of it, a workbook as .csv, or one whose
      // file is no longer as the tab opened or saved it: what the tab has is then in no version, so it is kept)
      // (no time and size on either side says nothing: such a file isn't known to be the tab's)
      const inFile = !tab.dirty && !!tab.stamp && kept.length > 0 && !(tab.savedAt && this.ws.partOnly?.(tab)) && sameStamp(await stampOf(tab.ref), tab.stamp);
      let disk = inFile ? await readRef(tab.ref) : null;
      // (typing put in while the file was read: the tab no longer matches it, so it is kept below)
      if (disk) { this.ws.flushTab?.(tab); if (tab.dirty) disk = null; }
      const hash = disk ? contentHash(disk) : null;
      mark = this.ws.token(tab);
      if (!hash || !kept.some((k) => k.hash === hash)) {
        // (in the tab's own full kind, as a recovery copy is: a .csv or .sdf file keeps only values, an .rtf or .odt one
        // only pictures of structures, so the tab's own file kind would lose part of what it has now)
        // (the mark taken before the copy: a change made while it was encoded refuses the restore, as it isn't in the copy)
        const now = await this.ws.copyOf(tab);
        // Version History switched off: keep this one too, but leave every version kept before as it is
        const limits = p.versionsKeep > 0
          ? { keep: p.versionsKeep, days: p.versionsDays }
          : { keep: Number.POSITIVE_INFINITY, days: 0 };
        // (a structure started while the tab's contents were read: refused before keeping anything, so no version is pushed out)
        if (refused()) return false;
        await this.versions.add(key, now.data, 'restored', { ...limits, ext: extensionOf(now.name) });
      }
    } catch (e) {
      // what the tab has now couldn't be kept, so restoring would lose it: the tab stays as it is
      this.host.flash(`The version wasn’t restored: what ${tab.name} has now couldn’t be kept as a version first (${e instanceof Error ? e.message : String(e)}). Save it, or save a copy with Save As, and try again.`, 10000);
      return false;
    }
    // (`behind`: another tab brought to the front while the version was read and the tab's contents
    // kept stays in front; the restored tab takes its place behind it, and the message names it)
    const t = await this.ws.openAs(bytes, withExtension(v.file, extensionOf(v.file) || extensionOf(tab.name)), { name: tab.name, ref: tab.ref, dirty: true, stamp: tab.stamp, stampUnknown: tab.ref.kind !== 'none' && !tab.stamp, replace: tab, behind: true, still: () => !this.isSaving(tab) && this.ws.token(tab) === mark });
    if (!t && this.ws.tabs.includes(tab) && refused()) return false;
    if (!t && this.ws.tabs.includes(tab) && this.ws.token(tab) !== mark) this.host.flash(`The version wasn’t restored: ${tab.name} was changed while its current state was being kept. Restore it again to keep that change first.`, 6000);
    if (t) this.host.flash(`Restored ${t === this.ws.active || (this.ws.active && this.ws.mainOf?.(this.ws.active) === t) ? 'the version' : `${t.name} to the version`} from ${when(v.at)}. ${this.autoOn(t) ? 'AutoSave saves it shortly.' : 'Save to keep it.'}`, 6000);
    return !!t;
  }

  // ---------------------------------------------------------------- options

  async optionsCommand(): Promise<void> {
    let where = 'the app’s data folder';
    try { where = await (desktop ? invoke<string>('keep_folder') : Promise.resolve('this browser’s storage for the page')); } catch { /* the plain words */ }
    const typed = await optionsDialog(this.prefs, where, desktop);
    if (!typed) return;
    // held to the same limits as when the settings are read (2 s at least between AutoSaves, a day at least for copies)
    const next = parseKeepPrefs(typed);
    this.host.setPrefs(next);
    this.lastCopy = next.recoveryMinutes ? Date.now() - next.recoveryMinutes * 60_000 : this.lastCopy;
    this.lastLocks = 0;
    this.host.flash(`Saved. ${next.autoSave ? 'AutoSave is on for saved files.' : 'AutoSave is off (File ▸ AutoSave switches it for one file).'} ${next.recoveryMinutes ? `Unsaved work is copied every ${next.recoveryMinutes === 1 ? 'minute' : `${next.recoveryMinutes} minutes`}.` : 'Recovery copies are off.'}`, 6000);
  }
}

