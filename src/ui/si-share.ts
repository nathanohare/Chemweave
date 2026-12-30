// A shared SI project in the desktop app: the parts of src/si/share put together for one open
// project file. main.ts opens, saves and closes with it, and the page (si-mode.ts `screenOf`)
// shows what others changed.
//
// The Review tab (si-review.ts) shows conflicts and who changed what. To look into a problem without
// sharing: localStorage 'chemweave-si-share' = '0' in the developer tools, then open the file again.

import { pushAll } from '../io/min-max';
import { DiskFolder, type SiFolder } from '../si/folder';
import { isEarlier, isFromManuscript, plainFiles, READ_BEFORE } from '../si/merge/history';
import { ChangeCounter, isPackTaken, packSkips, type SiWorking } from '../si/packed';
import { DiskBackups, DiskStore } from '../si/share/disk';
import { backupKey, LiveProject, problemText, type Place } from '../si/share/live';
import { CHANGE_FILE_EXT } from '../si/share/change-file';
import { lowered, type Got, type Me, type Problem } from '../si/share/session';
import type { Files } from '../si/merge/items';
import type { Beside } from '../si/share/working';

type Call = <T>(cmd: string, args?: Record<string, unknown>, opts?: { headers: Record<string, string> }) => Promise<T>;

/** An open project that is shared: `counter` is the working copy's change counter, for the page's folder. */
export interface SharedFile { live: LiveProject; counter: ChangeCounter; renamed: readonly string[]; renamedRoot: string }

/** Who works here, and on which computer, as the change files say it. */
async function me(call: Call, device: string): Promise<Me> {
  const at = await call<{ user: string; host: string }>('who_am_i').catch(() => ({ user: '', host: '' }));
  return { by: at.user, computer: at.host || 'computer', device };
}
const besideOf = (w: SiWorking, call: Call): Beside => {
  const at = new DiskFolder(w.working, call);
  return { read: (name) => at.readBytes(name), write: (name, bytes) => at.writeBytes(name, bytes) };
};
async function placeOf(path: string, w: SiWorking, counter: ChangeCounter, call: Call, device: string): Promise<Place & { store: DiskStore }> {
  return { store: new DiskStore(path, call), folder: counter.inner, beside: besideOf(w, call), own: new DiskBackups(backupKey(path), call), me: await me(call, device), changes: () => counter.changes };
}
const newCounter = (w: SiWorking, call: Call): ChangeCounter => new ChangeCounter(new DiskFolder(w.root, call));

/** Open the project file at `path` into the empty working copy `w`. Null when there is no such file; what can't be shared (saved by a newer version, a damaged history) is thrown. */
export async function openShared(path: string, w: SiWorking, call: Call, device: string): Promise<SharedFile | null> {
  const counter = newCounter(w, call), at = await placeOf(path, w, counter, call, device), live = await LiveProject.open(at);
  return live && { live, counter, renamed: at.store.renamed, renamedRoot: at.store.renamedRoot };
}
/** Go on with a working copy that a crash left. 'alone': it was shared, but what it was made from can't be read any more. Null: it never was. */
export async function recoverShared(path: string, w: SiWorking, call: Call, device: string): Promise<SharedFile | 'alone' | null> {
  if (!(await besideOf(w, call).read('share.json'))) return null;
  const counter = newCounter(w, call), live = await LiveProject.recover(await placeOf(path, w, counter, call, device));
  return live ? { live, counter, renamed: [], renamedRoot: '' } : 'alone';
}
/** Share a project that was just saved to `path` from this working copy. */
export async function shareSaved(path: string, w: SiWorking, counter: ChangeCounter, call: Call, device: string, /** The counter when the copy was saved: what was changed since stays. */ saved: { changes: number; files?: Files | null; who?: string }): Promise<LiveProject | null> {
  return LiveProject.open(await placeOf(path, w, counter, call, device), { isThere: true, saved });
}
/** Save As: the project and its history to another file (`isPlain`: without the history; `over`: what was there when it was chosen). False when something else was written there meanwhile. */
export function saveSharedTo(live: LiveProject, path: string, call: Call, isPlain = false, over?: string | null): Promise<boolean> {
  const to = new DiskStore(path, call), from = live.session.store;
  // (the hidden files its project file was opened with go along)
  if (from instanceof DiskStore) to.hidden = from.hidden;
  return live.saveTo(to, isPlain, over);
}
/** Whether the project file at `path` has others' changes in the folder beside it (also one that is not there any more). */
export async function hasChangesBeside(path: string, call: Call): Promise<boolean> {
  const at = new DiskStore(path, call);
  return (await at.changeFiles()).length > 0 || (await at.files()).length > 0;
}

/**
 * What the change files beside the project file at `path` are now, as one text to compare with a
 * later look: a project shared with others changes in them without its own file changing at all,
 * so a reader that only watches the file would never see their work. '' when there are none.
 */
export async function changesBeside(path: string, call: Call): Promise<string> {
  const at = new DiskStore(path, call);
  // (what the session itself counts as theirs, and the files their changes name, which a cloud
  // folder can deliver after the change file that names them; thrown where the folder can't be
  // listed, so the caller keeps what it had rather than read everything again)
  const [changes, files] = await Promise.all([at.changeFiles(), at.files()]);
  return [...changes.filter((f) => f.name.endsWith(CHANGE_FILE_EXT)).map((f) => `${f.name}@${f.stamp}`), ...files.map((f) => `f:${f}`)].sort().join('\n');
}
/**
 * Save a copy without its history of a project that is open by itself (a .zip of a shared one, say). False when
 * something else was written there meanwhile; `path` is written once, whole, or not at all. It keeps no format
 * only a shared one has: an older version opens it too, and this one doesn't open it as one that can't be shared.
 */
export async function savePlainTo(w: SiWorking, folder: SiFolder, path: string, call: Call, pack: (root: string, file: string, skip: string[], over?: string | null) => Promise<unknown>, was?: string | null): Promise<boolean> {
  const names = (await folder.entries('', { hidden: true })).map((e) => e.name), skip = [...packSkips(names), ...names.filter(isEarlier)];
  const made: string[] = [];
  for (const dir of names.filter((n) => n.toLowerCase() === 'manuscript')) pushAll(made, (await folder.entries(dir, { hidden: true })).map((e) => `${dir}/${e.name}`).filter(isFromManuscript));
  // (findings dismissed stay in the project: a copy that leaves them out is written another way, below)
  const isOnlyRead = made.every((p) => p === READ_BEFORE);
  // (what was read of a manuscript, maybe one deleted since: it is read again when it is needed)
  // (emptied past the change counter: nothing of the project is changed by it)
  if (isOnlyRead && made.length) await new DiskFolder(w.root, call).writeBytes(READ_BEFORE, new TextEncoder().encode('{}'));
  const own = await folder.readBytes('project.json'), held: Files = new Map(own ? [['project.json', own]] : []);
  // (as it is: nothing in it has to be left out or written another way)
  if (isOnlyRead && lowered(held) === held && !names.some((n) => n !== 'snapshots' && n.toLowerCase() === 'snapshots')) {
    if (was !== undefined && await new DiskStore(path, call).stamp() !== was) return false;
    // (and once more as it is put there: packing a large project takes a while)
    try { await pack(w.root, path, skip, was); } catch (e) { if (isPackTaken(e)) return false; throw e; }
    return true;
  }
  const beside = new DiskFolder(w.working, call), name = 'without-history.chemsi', from = new DiskStore(`${w.working}/${name}`, call), to = new DiskStore(path, call), over = was === undefined ? await to.stamp() : was;
  try {
    await pack(w.root, from.path, skip);
    const got = await from.project();
    if (!got) throw new Error('it could not be read again');
    got.accept();
    to.hidden = from.hidden;
    return await to.writeProject(plainFiles(lowered(got.files)), over) !== null;
    // (emptied: it goes with the working copy when the project closes)
  } finally { await beside.writeBytes(name, new Uint8Array()).catch(() => {}); }
}

/**
 * What there is to tell about what came from others, or couldn't. `lasting`: what stays so until someone does
 * something about it; `kind` says when it may be taken off the page again (sharedWords).
 */
export function wordsOf(got: Got, name: string): { came: string; lasting: Said[] } {
  const by = [...new Set(got.brought.map((e) => e.by || 'Someone'))], last = by.pop();
  const said = got.problems.flatMap((p): Said[] => { const text = problemText(p, name); return text ? [{ text, kind: kindOf(p), where: p.where }] : []; });
  return {
    came: last && got.isChanged ? `${by.length ? `${by.join(', ')} and ${last}` : last} changed ${name}. The changes are in the project now, and listed in Review ▸ Reviewing Pane.` : '',
    lasting: [...said, ...(got.missing.length ? [{ text: `The new version of ${got.missing.slice(0, 3).join(', ')}${got.missing.length > 3 ? ` and ${got.missing.length - 3} more` : ''} has not arrived, so the one from before is kept.`, kind: 'once' as const }] : [])],
  };
}

/**
 * One thing told about sharing, and when it may be taken off the page again: `round` at the next look that
 * doesn't say it again (the project file and the change files are read at every look), `copy` only when the
 * project file is written (the copies beside it are read only then), `once` never by itself (it is said as it
 * happens, and nothing looks for it again).
 */
export interface Said { text: string; kind: 'round' | 'copy' | 'once'; /** The file it is about, as in Problem. */ where?: string }
const kindOf = (p: Problem): Said['kind'] =>
  p.what === 'older' ? 'once' : p.ofCopy ? 'copy' : !p.where || p.where.endsWith(CHANGE_FILE_EXT) ? 'round' : 'copy';

/**
 * What the page says about sharing after this look or save: `was` is what it said before, `sawCopies` whether
 * the copies beside the project were read this time (only a save reads them). `news` is to be said aloud,
 * `gone` to be taken off the page, `lasting` what this look or save itself has to say (`shown` is the page,
 * which keeps what an earlier one said).
 */
export function sharedWords(got: Got, name: string, was: readonly Said[], sawCopies: boolean): { came: string; shown: Said[]; news: string[]; gone: string[]; lasting: string[] } {
  const { came, lasting } = wordsOf(got, name), now = new Set(lasting.map((x) => x.text));
  // (a file that could not be read this time says nothing: what was wrong with it stays. One that was read, and waits for a picture to arrive, is in order)
  const unread = new Set(got.problems.flatMap((p) => (p.what === 'later' && !p.isWaiting ? [p.where] : [])));
  const mayGo = (x: Said): boolean => !(x.where !== undefined && unread.has(x.where)) && (x.kind === 'copy' ? sawCopies : x.kind === 'round');
  const kept = was.filter((x) => !now.has(x.text) && !mayGo(x));
  const gone = was.filter((x) => !now.has(x.text) && mayGo(x)).map((x) => x.text);
  const news = lasting.filter((x) => !was.some((y) => y.text === x.text)).map((x) => x.text);
  return { came, shown: [...kept, ...lasting], news, gone, lasting: lasting.map((x) => x.text) };
}
