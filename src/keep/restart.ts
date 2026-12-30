// Installing an update restarts the desktop app. Just before it closes, every open tab is written
// down (in order, with the tab showing, the split screen, other windows of a document, each
// canvas's zoom and the slide it was on), and each tab with unsaved changes is copied into the
// app's own folder (as recovery copies are). The files on disk are not touched. The first start
// after that opens the tabs again as they were: unsaved tabs come back unsaved, with their files
// still theirs, so the update loses nothing and asks nothing (maintainer, 2026-11-26).
//
// The list stays until the tabs are open again and the recovery copies have them, so a crash in
// between, or an update that failed after the app began closing, loses nothing either.

import type { Workspace, Tab } from '../workspace';
import type { View } from '../render/renderer';
import type { FileStamp } from './recovery';
import type { KeepStore } from './store';
import { ANSWER_MS, getText, getChecked, inTime, putText, keyPart } from './store';
import { sameStamp } from './shared';
import { readPath, fileMissing, stampOf, baseName, extensionOf, type FileRef } from '../io/files';
import { samePath } from '../io/same-path';

/** The place in the keep folder (the desktop app's keep.rs must list it too: tests/keep-roots.test.ts). */
export const RESTART_FOLDER = 'restart';
const FOLDER = RESTART_FOLDER;
const LIST = 'tabs.json';
/** Where a list tried too often is set aside, with its copies (restart/given-up/<when it was made>/). */
export const GIVEN_UP = 'given-up';
/** Starts that may try a list before it is left alone (a file that stops the app as it opens would otherwise do so at every start). */
export const MAX_TRIES = 3;

/** An SI project as the restart keeps it: its file, and its working copy when it holds unsaved changes. */
export interface RestartSi {
  file: string | null;
  stamp: FileStamp | null;
  /** The working copy (kept, not discarded, as the app closes) when it has changes not saved to the file. */
  working?: { working: string; root: string };
  title: string;
}

/** One tab as it was. */
export interface RestartTab {
  name: string;
  mode: string;
  /** Its file on disk, if it has one. */
  path: string | null;
  stamp: FileStamp | null;
  /** Unsaved changes: the copy in the restart folder that holds them. */
  copy?: string;
  /** Another window of the document or workbook in this entry. */
  windowOf?: number;
  /** Where it was in the tab row (the entries list the other windows of a document last). */
  place?: number;
  /** A tab without a file and without unsaved changes (a dropped file, say): its copy is all there is of it. */
  clean?: boolean;
  /** Saved back as V3000 (a molfile, SD or RXN file opened as V3000). */
  v3000?: boolean;
  /** A Ketcher file named .json: saved back as Ketcher. */
  ketJson?: boolean;
  /** A Word file under an RTF or OpenDocument name: Save asks for a .docx. */
  wordInside?: boolean;
  /** Documents and workbooks: the zoom. */
  zoom?: number;
  si?: RestartSi;
  autoSave?: boolean;
  /** AutoSave was holding off this tab until it is saved by hand (a failed AutoSave, changes on disk to settle). */
  paused?: boolean;
  view?: View;
  fitted?: boolean;
  /** Presentations and designs: the slide showing. */
  slide?: number;
  /**
   * Reopened, but its recovery copy couldn't be made then: this copy is all there is until one
   * is (settleRestart lets it go then).
   */
  unsecured?: boolean;
}

export interface RestartList {
  kind: 'restart';
  made: number;
  tabs: RestartTab[];
  /** The tab showing, by position (-1: none of those kept). */
  active: number;
  /** Split screen: left and right, by position. */
  split?: [number, number];
  /** Starts that have tried to open it. */
  tries?: number;
  /** Starts that, after it was tried too often, tried to set aside a copy of it that couldn't be read. */
  asideTries?: number;
  /** Said at the next start: why the update didn't install, when it didn't. */
  note?: string;
  /** Said at the next start: a damaged list from an earlier restart was set aside, with its copies, in this folder. */
  damaged?: string;
}

/** The drive or share a path is on, as far as its name tells ("//server/share", "c:", "/volumes/data"). */
export function driveOf(path: string): string {
  const p = path.replace(/\\/g, '/').toLowerCase();
  if (/^[a-z]:/.test(p)) return p.slice(0, 2);
  const parts = p.split('/').filter(Boolean);
  return (p.startsWith('//') ? '//' : '/') + parts.slice(0, Math.min(2, parts.length - 1)).join('/');
}

export interface RestartHooks {
  /** The canvas's zoom and scroll on screen now (the pane beside, or the tab showing). */
  liveView(): { view: View; fitted: boolean } | null;
  /** An SI tab: its project's file and working copy, or null when it can't be kept (one held in memory only). */
  siOf?(tab: Tab): RestartSi | null;
  /** Open an SI project again: from its working copy when it has one, otherwise from its file. */
  openSi?(si: RestartSi): Promise<Tab | null>;
  /** Whether AutoSave is holding off a tab until it is saved by hand. */
  paused?(tab: Tab): boolean;
  /** Hold AutoSave off a reopened tab until it is saved by hand. */
  pause?(tab: Tab): void;
  /** Make recovery copies of the reopened tabs now (before the restart's own copies go). */
  secure?(): Promise<unknown>;
  /** Whether a reopened tab's recovery copy holds it as it is now (when secure() didn't manage every tab). */
  kept?(tab: Tab): boolean;
  /** A document's or workbook's zoom on screen now, when it is the tab showing (null: the one it keeps). */
  zoomOf?(tab: Tab): number | null;
  /**
   * A reopened unsaved tab's copy is its recovery copy as it is (it needn't be made again).
   * `token`: the tab's edit count right after it was opened, so a change made while the other tabs
   * were still opening is not taken for part of the copy.
   */
  adopt?(tab: Tab, file: string, data: Uint8Array, token?: number): void;
}

/** Tabs whose zoom and scroll are the canvas's (documents and sheets keep theirs elsewhere). */
const canvasView = (t: Tab) => t.mode === 'drawing' || !!t.deck;

/** The zoom a document or workbook keeps while another tab shows (null: none yet). */
function keptZoom(t: Tab): number | null {
  const z = (t.sheetState as { zoom?: unknown } | null)?.zoom;
  return typeof z === 'number' && isFinite(z) && z > 0 ? z : null;
}

/** Show a document or workbook at this zoom when it shows next. */
function setZoom(t: Tab, zoom: number): void {
  if (t.mode === 'document') t.sheetState = { zoom, top: 0, left: 0 };
  else if (t.mode === 'sheet') t.sheetState = { sheet: t.book?.active ?? 0, sels: new Map(), scroll: new Map(), zoom };
}

/** The start of the copies' names one restart makes (so they are told from an earlier restart's). */
const stemOf = (made: number) => `t${made.toString(36)}`;
/** Named as a restart's copies are (the stem, the tab's number and its file type), not a file the system puts in folders (.DS_Store, Thumbs.db, desktop.ini). */
const isCopyName = (name: string) => /^t[0-9a-z]+-[0-9]+\.[0-9a-z]+$/.test(name);

/** Where a damaged list found by the restart made then is set aside, with its copies. */
const damagedFolder = (made: number) => `${FOLDER}/${GIVEN_UP}/${keyPart(`damaged-${stemOf(made)}`)}`;

async function readList(store: KeepStore): Promise<RestartList | null> {
  return parseRestart(await getText(store, `${FOLDER}/${LIST}`).catch(() => null));
}

/**
 * Write down the open tabs and copy the unsaved ones, for the start after the update. Returns
 * the names of tabs with unsaved changes that couldn't be kept (an empty list when all were).
 * Copies left from an earlier restart that couldn't be opened then are kept, at the end.
 */
export async function keepForRestart(ws: Workspace, store: KeepStore, hooks: RestartHooks, now = Date.now()): Promise<string[]> {
  // Reading for display can treat an unavailable list as absent. Replacing it cannot: tidy would
  // delete the only copies of tabs that an earlier restart failed to open, so a list that is there
  // but can't be read (locked, a disk error) stops the update and nothing is written or deleted.
  // (said after “The update didn’t install: ”, as the other reasons are: lowercase, no full stop)
  const unread = 'the list of tabs kept from an earlier restart couldn’t be read, so nothing was written over them. Install again later';
  let previous: Uint8Array | null;
  try { previous = await getChecked(store, `${FOLDER}/${LIST}`); } catch { throw new Error(unread); }
  const earlier = previous ? parseRestart(new TextDecoder().decode(previous)) : null;
  // A list that was read but is damaged (an empty file, broken JSON) can't be read at a later try
  // either: it and every copy beside it go into a folder of their own, as a list tried too often
  // does, and this update goes on (said at the next start).
  const damaged = previous !== null && !earlier ? await setAsideDamaged(store, previous, now).catch(() => {
    throw new Error(unread);
  }) : undefined;
  if (!earlier && !damaged && (await store.list(FOLDER)).some((f) => f.name === LIST)) throw new Error(unread);
  // (where it went is written down at once, so it is said at the next start even if the app stops
  // before this restart's own list is written: a list naming no tabs, which reopens nothing)
  if (damaged) await putText(store, `${FOLDER}/${LIST}`, JSON.stringify({ kind: 'restart', made: now, tabs: [], active: -1, damaged } satisfies RestartList)).catch(() => {});
  ws.noteChange(); // (the tab showing: its unsaved mark as it is now)
  const lost: string[] = [];
  const tabs: RestartTab[] = [];
  const at = new Map<Tab, number>();
  const seenToken = new Map<Tab, number>();
  const failedCopy = new Set<Tab>();
  const live = ws.pane ?? ws.active;
  const liveView = canvasView(live) ? hooks.liveView() : null;
  // (each restart's copies have names of their own, so an earlier list's copies are never written over)
  const stem = stemOf(now);
  const zoomOf = (t: Tab, e: RestartTab) => {
    if (t.mode !== 'document' && t.mode !== 'sheet') return;
    const z = hooks.zoomOf?.(t) ?? keptZoom(t);
    if (z) e.zoom = z;
  };
  const copyTab = async (t: Tab, e: RestartTab, slot: number): Promise<boolean> => {
    try {
      const tok = ws.token(t);
      const c = await ws.copyOf(t);
      const file = `${stem}-${slot}.${(extensionOf(c.name) || 'bin').toLowerCase()}`;
      await store.put(`${FOLDER}/${file}`, c.data);
      e.copy = file;
      if (!t.dirty) e.clean = true;
      else delete e.clean;
      seenToken.set(t, tok);
      failedCopy.delete(t);
      return true;
    } catch {
      failedCopy.add(t);
      if (t.dirty && !lost.includes(t.name)) lost.push(t.name);
      return false;
    }
  };
  const addMainTab = async (place: number, t: Tab): Promise<void> => {
    if (t.windowOf || at.has(t)) return;
    // a new tab nothing was done in (a file opened from Word for editing comes back only if changed, without its link);
    // one without a file that isn't new (a dropped file) comes back from a copy
    if (!t.dirty && t.ref.kind !== 'path' && t.mode !== 'si' && (t.fresh || t.ref.kind === 'embedded')) return;
    const e: RestartTab = { name: t.name, mode: t.mode, path: t.ref.kind === 'path' ? t.ref.path : null, stamp: t.ref.kind === 'path' ? t.stamp : null, place };
    if (t.mode === 'si') {
      const si = hooks.siOf?.(t) ?? null;
      if (!si || (!si.file && !si.working)) { if (t.dirty && !lost.includes(t.name)) lost.push(t.name); return; }
      e.si = si;
    } else if (t.dirty || t.ref.kind !== 'path') {
      if (!(await copyTab(t, e, tabs.length))) return;
    } else {
      seenToken.set(t, ws.token(t));
    }
    if (typeof t.autoSave === 'boolean') e.autoSave = t.autoSave;
    if (hooks.paused?.(t)) e.paused = true;
    if (t.v3000) e.v3000 = true;
    if (t.ketJson) e.ketJson = true;
    if (t.wordInside) e.wordInside = true;
    if (canvasView(t)) {
      const v = t === live ? liveView : t.view ? { view: t.view, fitted: !!t.fitted } : null;
      if (v) { e.view = { ...v.view }; e.fitted = v.fitted; }
    }
    zoomOf(t, e);
    // (in Slide Master view, the slide the deck itself is on, not the layout's page)
    const slide = t.deck ? t.deck.outOfView(() => t.deck!.index) : 0;
    if (slide > 0) e.slide = slide;
    at.set(t, tabs.length);
    tabs.push(e);
  };
  for (const [place, t] of ws.tabs.entries()) await addMainTab(place, t);
  // (a tab changed while another was being copied: re-copy it, or copy a previously skipped tab that became dirty)
  let settled = false;
  for (let pass = 0; pass < 3; pass++) {
    for (const t of ws.tabs) if (t.mode !== 'si') ws.noteChange(t);
    let changed = false;
    for (const [place, t] of ws.tabs.entries()) {
      if (t.windowOf || t.mode === 'si' || failedCopy.has(t)) continue;
      const idx = at.get(t);
      if (idx === undefined) {
        if (t.dirty) { changed = true; await addMainTab(place, t); }
        continue;
      }
      if (ws.token(t) !== seenToken.get(t) || (t.dirty && !tabs[idx].copy)) {
        changed = true;
        await copyTab(t, tabs[idx], idx);
      }
    }
    if (!changed) { settled = true; break; }
  }
  // (still changing after those passes, as a program writing into it through the live link can: what it holds now isn't in its copy)
  if (!settled) {
    for (const t of ws.tabs) {
      if (t.windowOf || t.mode === 'si') continue;
      ws.noteChange(t);
      if (t.dirty && (!at.has(t) || ws.token(t) !== seenToken.get(t)) && !lost.includes(t.name)) lost.push(t.name);
    }
  }
  // other windows of a document or workbook (View ▸ New Window): opened again from their file's tab, then put back in their place
  for (const [place, t] of ws.tabs.entries()) {
    const m = t.windowOf ? at.get(t.windowOf) : undefined;
    if (m === undefined) continue;
    at.set(t, tabs.length);
    const e: RestartTab = { name: t.name, mode: t.mode, path: null, stamp: null, windowOf: m, place };
    zoomOf(t, e);
    tabs.push(e);
  }
  // unsaved copies an earlier restart couldn't open: still kept
  for (const e of earlier?.tabs ?? []) if (e.copy) tabs.push({ ...e, windowOf: undefined, place: undefined });
  // (the starts that already tried the copies kept from earlier go on counting, so an update that keeps failing
  // can't reset the count each time; the note about why an earlier update didn't install is not carried: this one may install)
  const list: RestartList = { kind: 'restart', made: now, tabs, active: at.get(ws.active) ?? (ws.active.windowOf ? at.get(ws.active.windowOf) : undefined) ?? -1, ...(earlier?.tries && !earlier.asideTries && earlier.tabs.some((e) => e.copy) ? { tries: earlier.tries } : {}), ...(damaged ?? earlier?.damaged ? { damaged: damaged ?? earlier?.damaged } : {}) };
  const l = ws.split ? at.get(ws.split.left) : undefined, r = ws.split ? at.get(ws.split.right) : undefined;
  if (l !== undefined && r !== undefined) list.split = [l, r];
  await putText(store, `${FOLDER}/${LIST}`, JSON.stringify(list));
  await tidy(store, list, earlier);
  return lost;
}

/** The copies a list names. */
const copiesIn = (l: RestartList | null | undefined): string[] => (l?.tabs ?? []).flatMap((t) => (t.copy ? [t.copy] : []));
/** A file a stopped save left half written: no copy. */
const halfWritten = (name: string) => name.startsWith('.~saving.') || name.endsWith('.saving');

/**
 * Once a restart's list is written: its own files that the list doesn't name go, as do those an
 * earlier list named that this one doesn't, and files left half written. Other copies are from an
 * update that stopped before its list was: they stay for the next start, which sets them aside and
 * says so (setAsideUnlisted).
 */
async function tidy(store: KeepStore, list: RestartList, was?: RestartList | null): Promise<void> {
  const named = new Set(copiesIn(list)), old = new Set(copiesIn(was));
  const mine = `${stemOf(list.made)}-`;
  for (const f of await store.list(FOLDER).catch(() => [])) {
    if (f.folder || f.name === LIST || named.has(f.name)) continue;
    if (f.name.startsWith(mine) || old.has(f.name) || halfWritten(f.name)) await store.remove(`${FOLDER}/${f.name}`).catch(() => {});
  }
}

/** Delete the list and every copy (lists set aside stay). */
async function clear(store: KeepStore): Promise<void> {
  for (const f of await store.list(FOLDER).catch(() => [])) {
    if (!f.folder) await store.remove(`${FOLDER}/${f.name}`).catch(() => {});
  }
}

/**
 * A list is done with (or `keep` has been written in its place): the copies it names go, and the
 * list itself when nothing takes its place. A copy it doesn't name was written by an update that
 * stopped before its own list was: nothing here has opened it, so it stays (setAsideUnlisted). A
 * file a stopped save left half written is no copy, and goes too.
 */
async function letGo(store: KeepStore, was: RestartList, keep?: RestartList): Promise<void> {
  const stays = new Set(copiesIn(keep));
  const goes = new Set(copiesIn(was).filter((c) => !stays.has(c)));
  for (const f of await store.list(FOLDER).catch(() => [])) {
    if (!f.folder && (f.name === LIST ? !keep : halfWritten(f.name) || goes.has(f.name))) await store.remove(`${FOLDER}/${f.name}`).catch(() => {});
  }
}

/**
 * A list tried too often: it and its copies go into a folder of their own (restart/given-up/…),
 * where nothing reopens or deletes them, so it is said once and the copies are kept. A copy that is
 * there but can't be read is left where it is, with a list naming only it, and set aside at a later
 * start if it can be read then (MAX_TRIES starts at most). Returns that folder's key, and whether a
 * copy was left.
 */
async function setAside(store: KeepStore, list: RestartList): Promise<{ to: string; left: boolean }> {
  const to = `${FOLDER}/${GIVEN_UP}/${keyPart(stemOf(list.made))}`;
  // the copies there now, by name (null when the folder can't be listed: every copy not read is kept)
  let there: Set<string> | null | undefined;
  const moved: RestartTab[] = [], left: RestartTab[] = [];
  for (const t of list.tabs) {
    if (!t.copy) { moved.push(t); continue; }
    const b = await store.get(`${FOLDER}/${t.copy}`).catch(() => null);
    if (b) { await store.put(`${to}/${t.copy}`, b); moved.push(t); continue; }
    // a copy that is there but couldn't be read this time: left as it is, with its entry
    if (there === undefined) there = await store.list(FOLDER).then((fs) => new Set(fs.filter((f) => !f.folder).map((f) => f.name)), () => null);
    // (not marked unsecured there: settleRestart lets go of unsecured entries and their copies, and this copy has not been opened)
    if (!there || there.has(t.copy)) { const { unsecured: _, ...kept } = t; left.push(kept); }
  }
  // (a copy set aside at a later start joins those set aside before, in the same folder)
  // (a list there that can't be read, or is damaged, is never written over: the copies it names stay listed)
  const beforeText = await getChecked(store, `${to}/${LIST}`).then((b) => (b ? new TextDecoder().decode(b) : null), () => undefined);
  const before = parseRestart(beforeText ?? null);
  // (one there that couldn't be read or is damaged stays as it is: this list goes beside it, under a name of its own)
  const listKey = beforeText !== null && !before ? `${to}/list-${Date.now()}.json` : `${to}/${LIST}`;
  const aside: RestartList = { ...list, tabs: [...(before?.tabs ?? []), ...moved], active: -1 };
  delete aside.split;
  if (moved.some((t) => t.copy) || !before) await putText(store, listKey, JSON.stringify(aside));
  if (!left.length) { await letGo(store, list); return { to, left: false }; }
  const stays: RestartList = { ...list, tabs: left, active: -1, asideTries: (list.asideTries ?? 0) + 1 };
  delete stays.split;
  await putText(store, `${FOLDER}/${LIST}`, JSON.stringify(stays));
  for (const t of moved) if (t.copy) await store.remove(`${FOLDER}/${t.copy}`).catch(() => {});
  return { to, left: true };
}

/**
 * A restart list that was read but is damaged: nothing can tell which copies it names, so it and
 * every copy in the restart folder go into restart/given-up/damaged-<when>/, where nothing reopens
 * or deletes them. Returns that folder's key. Throws (and moves nothing) when the folder can't be
 * listed or a copy can't be read, so nothing is lost.
 */
async function setAsideDamaged(store: KeepStore, bytes: Uint8Array, now: number): Promise<string> {
  const to = damagedFolder(now);
  // (a half-written copy left by a save that stopped, .~saving.<name>, or a file of the system's
  // may not be readable through the store, and is no copy: it is left where it is)
  const files = (await store.list(FOLDER)).filter((f) => !f.folder && isCopyName(f.name));
  const got: [string, Uint8Array][] = [];
  for (const f of files) {
    const b = await getChecked(store, `${FOLDER}/${f.name}`);
    if (b) got.push([f.name, b]);
  }
  for (const [name, b] of got) await store.put(`${to}/${name}`, b);
  await store.put(`${to}/${LIST}`, bytes);
  for (const [name] of got) await store.remove(`${FOLDER}/${name}`).catch(() => {});
  await store.remove(`${FOLDER}/${LIST}`).catch(() => {});
  return to;
}

/**
 * Copies that no list names (an update stopped after copying unsaved tabs, before its list was
 * written) go into restart/given-up/unlisted-<when>/, where nothing deletes them. `was` is the list
 * this start read: what it names is not theirs, even a file that couldn't be deleted. Returns that
 * folder's key, or undefined when there are none. A copy that can't be read stays, for the next
 * start; so does everything when a list is there that can't be read, as it may name them. A file
 * not named as copies are isn't one: it is left alone, and nothing is said about it.
 */
async function setAsideUnlisted(store: KeepStore, was: RestartList | null, now: number): Promise<string | undefined> {
  const bytes = await getChecked(store, `${FOLDER}/${LIST}`);
  const list = bytes ? parseRestart(new TextDecoder().decode(bytes)) : null;
  if (bytes && !list) return undefined;
  const named = new Set([...copiesIn(was), ...copiesIn(list)]);
  const to = `${FOLDER}/${GIVEN_UP}/${keyPart(`unlisted-${stemOf(now)}`)}`;
  let any = false;
  for (const f of await store.list(FOLDER)) {
    if (f.folder || named.has(f.name) || !isCopyName(f.name)) continue;
    try {
      const b = await getChecked(store, `${FOLDER}/${f.name}`);
      if (!b) continue;
      await store.put(`${to}/${f.name}`, b);
      any = true;
    } catch { continue; }
    await store.remove(`${FOLDER}/${f.name}`).catch(() => {});
  }
  return any ? to : undefined;
}

/** The restart list kept before an update, or null (none, or not readable). */
export function parseRestart(text: string | null): RestartList | null {
  if (!text) return null;
  let r: unknown;
  try { r = JSON.parse(text); } catch { return null; }
  const o = r as Record<string, unknown>;
  if (!o || o.kind !== 'restart' || !Array.isArray(o.tabs)) return null;
  const num = (x: unknown) => (typeof x === 'number' && isFinite(x) ? x : undefined);
  const n = o.tabs.length;
  const idx = (x: unknown) => (Number.isInteger(x) && (x as number) >= 0 && (x as number) < n ? (x as number) : undefined);
  const stamp = (s: unknown): FileStamp | null => { const q = s as FileStamp | null; return q && typeof q.modified === 'number' && typeof q.size === 'number' ? { modified: q.modified, size: q.size } : null; };
  const tabs: RestartTab[] = (o.tabs as unknown[]).map((x) => {
    const t = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
    const e: RestartTab = { name: typeof t.name === 'string' ? t.name : 'Untitled', mode: String(t.mode ?? ''), path: typeof t.path === 'string' ? t.path : null, stamp: stamp(t.stamp) };
    if (typeof t.copy === 'string' && /^[A-Za-z0-9._-]+$/.test(t.copy) && t.copy !== LIST) e.copy = t.copy;
    const w = idx(t.windowOf);
    if (w !== undefined) e.windowOf = w;
    const place = num(t.place);
    if (place !== undefined && place >= 0) e.place = Math.floor(place);
    if (t.clean === true && e.copy) e.clean = true;
    if (t.v3000 === true) e.v3000 = true;
    if (t.ketJson === true) e.ketJson = true;
    if (t.wordInside === true) e.wordInside = true;
    const z = num(t.zoom);
    if (z !== undefined && z > 0) e.zoom = z;
    const si = t.si as Record<string, unknown> | undefined;
    if (si && typeof si === 'object') {
      const wk = si.working as Record<string, unknown> | undefined;
      e.si = { file: typeof si.file === 'string' ? si.file : null, stamp: stamp(si.stamp), title: typeof si.title === 'string' ? si.title : e.name,
        ...(wk && typeof wk.working === 'string' && typeof wk.root === 'string' ? { working: { working: wk.working, root: wk.root } } : {}) };
    }
    if (typeof t.autoSave === 'boolean') e.autoSave = t.autoSave;
    if (t.paused === true) e.paused = true;
    const v = t.view as Record<string, unknown> | undefined;
    if (v && num(v.scale) && num(v.ox) !== undefined && num(v.oy) !== undefined) { e.view = { scale: v.scale as number, ox: v.ox as number, oy: v.oy as number }; e.fitted = t.fitted === true; }
    const s = num(t.slide);
    if (s !== undefined && s >= 0) e.slide = Math.floor(s);
    if (t.unsecured === true) e.unsecured = true;
    return e;
  });
  // (another window of another window, or of itself, has no file to come back from)
  for (const e of tabs) if (e.windowOf !== undefined && (tabs[e.windowOf] === e || tabs[e.windowOf].windowOf !== undefined)) delete e.windowOf;
  const split = Array.isArray(o.split) && o.split.length === 2 ? [idx(o.split[0]), idx(o.split[1])] : null;
  const tries = num(o.tries), asideTries = num(o.asideTries);
  return {
    kind: 'restart', made: num(o.made) ?? 0, tabs, active: idx(o.active) ?? -1,
    ...(split && split[0] !== undefined && split[1] !== undefined && split[0] !== split[1] ? { split: [split[0], split[1]] as [number, number] } : {}),
    ...(tries ? { tries: Math.floor(tries) } : {}),
    ...(asideTries ? { asideTries: Math.floor(asideTries) } : {}),
    ...(typeof o.note === 'string' && o.note ? { note: o.note } : {}),
    ...(typeof o.damaged === 'string' && o.damaged ? { damaged: o.damaged } : {}),
  };
}

/** Whether tabs were kept for a restart. */
export async function restartWaiting(store: KeepStore): Promise<boolean> {
  return !!(await readList(store));
}

/** The update didn't install after the app began closing: say why at the start that reopens the tabs. */
export async function noteRestart(store: KeepStore, note: string): Promise<void> {
  const list = await readList(store);
  if (list) await putText(store, `${FOLDER}/${LIST}`, JSON.stringify({ ...list, note }));
}

/**
 * The recovery copies have the reopened tabs now (a later copy worked, or they were saved or
 * closed): the restart's own copies kept for them go. Copies that couldn't be opened stay.
 */
export async function settleRestart(store: KeepStore): Promise<void> {
  const list = await readList(store);
  if (!list || !list.tabs.some((t) => t.unsecured)) return;
  const rest = list.tabs.filter((t) => !t.unsecured);
  if (!rest.length) { await letGo(store, list); return; }
  const keep: RestartList = { ...list, tabs: rest, active: -1 };
  delete keep.split;
  await putText(store, `${FOLDER}/${LIST}`, JSON.stringify(keep));
  await letGo(store, list, keep);
}

/**
 * Forget the tabs kept for a restart, and their copies. With `made` (keeping the tabs then
 * failed), only what that attempt wrote goes: copies an earlier restart couldn't open stay.
 */
export async function forgetRestart(store: KeepStore, made?: number): Promise<void> {
  if (made === undefined) return clear(store);
  const mine = `${stemOf(made)}-`;
  // (a list that is there but can't be read, locked or on a failing disk, may name copies that are the
  // only ones: nothing is written over it or deleted)
  let kept: Uint8Array | null;
  try { kept = await getChecked(store, `${FOLDER}/${LIST}`); } catch { return; }
  const list = kept ? parseRestart(new TextDecoder().decode(kept)) : null;
  // (the attempt didn't get as far as writing its own list: only its own copies go, and any of them left half written)
  if (!list || list.made !== made) {
    for (const f of await store.list(FOLDER).catch(() => [])) if (!f.folder && (f.name.startsWith(mine) || f.name.startsWith(`.~saving.${mine}`))) await store.remove(`${FOLDER}/${f.name}`).catch(() => {});
    // (it set a damaged list aside, but the note saying where couldn't be written then: written now, so the next start says it)
    const aside = damagedFolder(made);
    if (!list && (await store.list(aside).catch(() => [])).length) {
      await putText(store, `${FOLDER}/${LIST}`, JSON.stringify({ kind: 'restart', made, tabs: [], active: -1, damaged: aside } satisfies RestartList));
    }
    return;
  }
  const keep = list.tabs.filter((t) => t.copy && !t.copy.startsWith(mine)).map((t) => ({ ...t, windowOf: undefined }));
  // (a list naming no copies is kept only to say where a damaged earlier list was set aside)
  // (nor a copy left by an update that stopped before its list was written: the next start sets it aside)
  if (!keep.length && !list.damaged) { await tidy(store, { ...list, tabs: [] }, list); await store.remove(`${FOLDER}/${LIST}`).catch(() => {}); return; }
  // (the tries made so far and the note about why it didn't install stay with the tabs that stay; the tab positions no longer match, so the split goes)
  const back: RestartList = { ...list, tabs: keep, active: -1 };
  delete back.split;
  await putText(store, `${FOLDER}/${LIST}`, JSON.stringify(back));
  await tidy(store, back, list);
}

export interface RestartResult {
  /** Tabs opened again. */
  opened: number;
  /** Files that are no longer where they were (or no longer open). */
  missing: string[];
  /** Files not opened because the drive they are on didn't answer in time. */
  slow?: string[];
  /** Tabs with unsaved changes whose file is no longer where it was: reopened, with AutoSave holding off. */
  moved: string[];
  /** Tabs with unsaved changes reopened apart from their file (it is open already, or open somewhere else): Save As keeps them. */
  separate: string[];
  /** Unsaved copies that couldn't be opened (kept for the next start). */
  failed: string[];
  /** When the list was made (as the app began closing for the update). */
  made: number;
  /** The list named no tabs and was kept only to say where a damaged list was set aside: no restart
   * happened at `made`, so the recovery copies of sessions before it are still offered. */
  noTabs?: boolean;
  /** Why the update didn't install, when it didn't. */
  note?: string;
  /** A damaged list from an earlier restart was set aside, with its copies, in this folder of the keep folder. */
  damaged?: string;
  /** Copies no list named (an update that stopped before its list was written) were set aside in this folder of the keep folder. */
  unlisted?: string;
  /** The list was tried too often: it was set aside, with its copies, in the keep folder's `aside`. */
  gaveUp?: boolean;
  aside?: string;
  /** Copies that couldn't be read to set them aside: they stay in the restart folder. */
  asideLeft?: boolean;
}

/**
 * The first start after an update: open the tabs kept for it, as they were, then forget the list
 * (once the recovery copies have the unsaved tabs). Null when there was nothing kept. Unsaved
 * copies that can't be opened stay for the next start; those no list names are set aside.
 */
export async function reopenAfterRestart(ws: Workspace, store: KeepStore, hooks: RestartHooks, now = Date.now()): Promise<RestartResult | null> {
  const list = await readList(store);
  const got = list ? await reopenList(ws, store, hooks, list) : null;
  const unlisted = await setAsideUnlisted(store, list, now).catch(() => undefined);
  if (!unlisted) return got;
  // (with nothing else to say there was no restart to speak of: the recovery copies of the app that stopped are still offered)
  return { ...(got ?? { opened: 0, missing: [], moved: [], separate: [], failed: [], made: 0, noTabs: true }), unlisted };
}

async function reopenList(ws: Workspace, store: KeepStore, hooks: RestartHooks, list: RestartList): Promise<RestartResult | null> {
  const tries = (list.tries ?? 0) + 1;
  if (tries > MAX_TRIES) {
    // a copy that couldn't be read to set it aside, tried at MAX_TRIES starts: left alone from now on
    const already = list.asideTries ?? 0;
    if (already >= MAX_TRIES) return null;
    // said once: the list and its copies go where nothing opens them again (a copy that can't be
    // read stays where it is, and is tried again quietly at the next start)
    const aside = await setAside(store, list).catch(() => undefined);
    if (already > 0) return null;
    return { opened: 0, missing: [], moved: [], separate: [], failed: list.tabs.filter((t) => t.copy && !t.clean).map((t) => t.name), made: list.made, gaveUp: true, ...(aside ? { aside: aside.to } : {}), ...(aside?.left ? { asideLeft: true } : {}), ...(list.damaged ? { damaged: list.damaged } : {}), ...(list.tabs.length || !list.damaged ? {} : { noTabs: true }) };
  }
  // (counted first: should opening one stop the app, the next start knows)
  await putText(store, `${FOLDER}/${LIST}`, JSON.stringify({ ...list, tries })).catch(() => {});
  const opened: (Tab | null)[] = list.tabs.map(() => null);
  const missing: string[] = [];
  const slow: string[] = [];
  const moved: string[] = [];
  const separate: string[] = [];
  const failed: number[] = [];
  const releases: (() => void)[] = [];
  /** Unsaved tabs reopened from their copies: the copy, to be their recovery copy as it is. */
  const copies: { tab: Tab; file: string; data: Uint8Array; token: number }[] = [];
  // Each tab opens behind the tab showing, never coming to the front, so none is drawn,
  // recalculated or analyzed as it opens: only the tab that was showing is, once, at the end. Each
  // goes after the one opened before it, in the list's order. The new, untouched tab showing as
  // they open goes at the end, as it would had they opened in front of it.
  const spare = ws.spareShowing();
  const spareChanges = spare?.changes ?? 0;
  let last: Tab | null = null;
  // (each tab opened is held, so opening the next one never takes the place of one still new)
  const got = (i: number, t: Tab | null) => {
    if (!t) return;
    opened[i] = t;
    releases.push(ws.hold(t));
    if (last && last !== t && ws.tabs.includes(last) && ws.tabs.includes(t) && !t.windowOf) {
      ws.tabs.splice(ws.tabs.indexOf(t), 1);
      ws.tabs.splice(ws.tabs.indexOf(last) + 1, 0, t);
    }
    if (!t.windowOf) last = t;
  };
  /**
   * What a file's drive is asked, for no longer than ANSWER_MS: AutoSave and recovery copies start
   * only once the tabs are back, so a share that doesn't answer must not hold them up. After the first
   * that doesn't, the others on the same drive are given less. (`whole`: more for reading a whole file, as one from a slow share.)
   */
  const unanswering = new Set<string>();
  const WHOLE = 4;
  const NO_ANSWER = 'the drive does not answer';
  const asked = async <T>(path: string, p: Promise<T>, whole = 1): Promise<T> => {
    const drive = driveOf(path);
    try { return await inTime(p, (unanswering.has(drive) ? 3_000 : ANSWER_MS) * whole, NO_ANSWER); } catch (e) {
      if (noAnswer(e)) unanswering.add(drive);
      throw e;
    }
  };
  const noAnswer = (e: unknown) => e instanceof Error && e.message === NO_ANSWER;
  const isOpen = (path: string) => ws.tabs.find((o) => o.ref.kind === 'path' && samePath(o.ref.path, path)) ?? null;
  /**
   * AutoSave writes a reopened tab's unsaved changes to its file only while the file is as it was
   * when the list was made: one moved or changed since (or a list naming a path it never had a
   * stamp for) waits for a Save by hand.
   */
  const guard = async (t: Tab, path: string, stamp: FileStamp | null, name: string) => {
    try {
      const gone = await asked(path, fileMissing(path));
      if (gone) moved.push(name);
      if (gone || !stamp || !sameStamp(await asked(path, stampOf({ kind: 'path', path })), stamp)) hooks.pause?.(t);
    } catch (e) {
      // (the tab is open: only its file can't be looked at now)
      if (!noAnswer(e)) throw e;
      hooks.pause?.(t);
    }
  };
  await ws.quietly(async () => {
    for (const [i, e] of list.tabs.entries()) {
      if (e.windowOf !== undefined) continue;
      try {
        if (e.si) {
          // (it may ask something first, as whether to open one that is open elsewhere: a longer wait, which says
          // nothing of the drive. One that opens later is held off its file as it would have been)
          const { file, working, stamp } = e.si, opening = hooks.openSi?.(e.si) ?? Promise.resolve(null);
          let late = false;
          void opening.then(async (t) => { if (late && t && file && working && t.ref.kind === 'path') await guard(t, file, stamp, e.name); }).catch(() => {});
          const t = await inTime(opening, ANSWER_MS * WHOLE, NO_ANSWER).catch((err) => { late = true; throw err; });
          got(i, t);
          // (a working copy that won't open is offered again by the SI projects' own recovery)
          if (!t) missing.push(e.si.file ?? e.name);
          else if (e.si.file && t.ref.kind !== 'path') separate.push(e.name);
          else if (e.si.file && e.si.working) await guard(t, e.si.file, e.si.stamp, e.name);
        } else if (e.copy) {
          const bytes = await store.get(`${FOLDER}/${e.copy}`);
          // (a file the person opened meanwhile: this copy opens beside it, unsaved, without its file)
          const taken = !!e.path && !!isOpen(e.path);
          const ref: FileRef = e.path && !taken ? { kind: 'path', path: e.path } : { kind: 'none' };
          const t = bytes ? await ws.openAs(bytes, e.copy, { name: e.name, ref, dirty: !e.clean, stamp: ref.kind === 'path' ? e.stamp : null, stampUnknown: ref.kind === 'path' && !e.stamp, background: true }) : null;
          if (!t) { failed.push(i); continue; }
          got(i, t);
          if (taken) separate.push(e.name);
          if (e.v3000) t.v3000 = true;
          if (e.ketJson) t.ketJson = true;
          if (e.wordInside) t.wordInside = true;
          if (!e.clean && bytes) copies.push({ tab: t, file: e.copy, data: bytes, token: hooks.adopt ? ws.token(t) : 0 });
          // (one kept from an earlier start, where it was open already: it may have been saved as another file since)
          if (e.paused || e.unsecured) hooks.pause?.(t);
          // its file moved, deleted or changed since: AutoSave doesn't write it by itself
          if (t.ref.kind === 'path') await guard(t, t.ref.path, e.stamp, e.name);
        } else if (e.path) {
          let bytes: Uint8Array | null = null;
          // (stamped before it is read, so a change written meanwhile is seen at the next save)
          const stamp = await asked(e.path, stampOf({ kind: 'path', path: e.path }));
          try { bytes = await asked(e.path, readPath(e.path), WHOLE); } catch (err) { (noAnswer(err) ? slow : missing).push(e.path); }
          if (bytes) {
            const had = new Set(ws.tabs);
            const ok = await ws.openBytes(bytes, baseName(e.path), { kind: 'path', path: e.path }, baseName(e.path), stamp, { behind: true });
            // (a damaged file opened anyway is a new drawing beside it, not the file)
            const t = ok ? isOpen(e.path) ?? ws.tabs.find((x) => !had.has(x)) ?? null : null;
            // (a file that is there but couldn't be opened was said as it was tried, as any file is)
            got(i, t);
          }
        }
      } catch (err) {
        if (e.copy) failed.push(i);
        else (noAnswer(err) ? slow : missing).push(e.path ?? e.name);
      }
      const t = opened[i];
      if (t && e.autoSave !== undefined) t.autoSave = e.autoSave;
      if (t && e.paused && !e.copy) hooks.pause?.(t);
    }
    // the other windows of documents and workbooks
    for (const [i, e] of list.tabs.entries()) {
      if (e.windowOf === undefined) continue;
      const main = opened[e.windowOf];
      if (!main || !ws.tabs.includes(main) || (!main.document && !main.book)) continue;
      got(i, ws.newWindow(main));
    }
  });
  for (const r of releases) r();
  for (const [i, t] of opened.entries()) if (t && !ws.tabs.includes(t)) opened[i] = null;
  // each tab back in its place in the tab row (other windows were opened beside their file's tab)
  const placed = list.tabs.flatMap((e, i) => (opened[i] && e.place !== undefined ? [{ t: opened[i]!, place: e.place }] : []));
  const slots = placed.map((p) => ws.tabs.indexOf(p.t)).sort((a, b) => a - b);
  [...placed].sort((a, b) => a.place - b.place).forEach((p, k) => { ws.tabs[slots[k]] = p.t; });
  // the slide each deck was on
  list.tabs.forEach((e, i) => {
    const d = opened[i]?.deck;
    if (d && e.slide !== undefined && e.slide < d.slides.length && e.slide !== d.index) {
      if (opened[i] === ws.active) d.go(e.slide);
      else d.index = e.slide;
    }
  });
  if (list.split) {
    const [l, r] = list.split.map((i) => opened[i]);
    if (l && r && l !== r) ws.setSplit({ left: l, right: r });
  }
  // each canvas's zoom and scroll, and each document's and workbook's zoom
  const apply = (only?: (t: Tab) => boolean) => list.tabs.forEach((e, i) => {
    const t = opened[i];
    if (!t || (only && !only(t))) return;
    if (e.view) { t.view = { ...e.view }; t.fitted = e.fitted; }
    if (e.zoom) setZoom(t, e.zoom);
  });
  const show = (list.active >= 0 ? opened[list.active] : null) ?? opened.find((t) => t) ?? null;
  if (!show) apply();
  else if (show === ws.active || show === ws.pane) { apply(); ws.reshow(); }
  else {
    const was = [ws.active, ws.pane];
    apply();
    ws.activate(show);
    // (leaving the tab that showed while opening wrote its view on screen over the one kept; the
    // canvas beside the tab showing now may be that one, and showed with it)
    apply((t) => was.includes(t));
    if (ws.pane && was.includes(ws.pane)) ws.reshow();
  }
  if (spare && show && !opened.includes(spare)) ws.dropUntouched(spare, spareChanges);
  // an unsaved tab's copy is its recovery copy, unless it has changed since it opened
  for (const c of copies) if (ws.tabs.includes(c.tab)) hooks.adopt?.(c.tab, c.file, c.data, c.token);
  // the unsaved tabs have recovery copies of their own before the restart's copies go
  // (if they couldn't be made, the restart's copies of the unsaved tabs are all there is: they stay for the next start)
  // (tried twice: a write that failed once, such as a file held for a moment, may go the second time)
  const attempt = () => (hooks.secure ? hooks.secure().then(() => true, () => false) : Promise.resolve(true));
  const secured = (await attempt()) || (await attempt());
  // only the tabs whose recovery copy is missing keep theirs here (one tab that can't be copied
  // doesn't keep everyone's)
  const unsecured = secured ? [] : list.tabs.flatMap((e, i) => (e.copy && !e.clean && opened[i] && !failed.includes(i) && !(hooks.kept?.(opened[i]!) ?? false) ? [i] : []));
  const keepIdx = [...failed, ...unsecured];
  if (keepIdx.length) {
    const keep: RestartList = { kind: 'restart', made: list.made, tabs: keepIdx.map((i) => ({ ...list.tabs[i], windowOf: undefined, place: undefined, unsecured: unsecured.includes(i) ? true : undefined })), active: -1, tries };
    await putText(store, `${FOLDER}/${LIST}`, JSON.stringify(keep));
    await letGo(store, list, keep);
  } else {
    await letGo(store, list);
  }
  return { opened: opened.filter((t) => t).length, missing, ...(slow.length ? { slow } : {}), moved, separate, failed: failed.map((i) => list.tabs[i].name), made: list.made, ...(list.note ? { note: list.note } : {}), ...(list.damaged ? { damaged: list.damaged } : {}), ...(list.tabs.length || !list.damaged ? {} : { noTabs: true }) };
}
