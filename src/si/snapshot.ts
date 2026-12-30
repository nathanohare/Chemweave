// Project ▸ Save Snapshot in the SI Project tab: the whole project zipped, as Chem SI Assistant saves
// snapshots, for milestones such as "submitted version": snapshots/<date>_<time>_<label>.zip
// inside the project, holding the project folder (by its own name) without build/, snapshots/,
// the .lock or other hidden files (but with those a project file opened here held, as saving it
// keeps them), or the Word snapshot (snapshot-docx.ts: it is made again from
// the project, and can be large). Files that are compressed already (PDFs, pictures, zips) are
// stored as they are, which is much faster.

import { trimEndChars } from '../text/space-runs';
import { fitStem, slugify } from './ids';
import { zipInTurns, type PackFile } from './unpack-memory';
import { SiProjectError, type SiProject } from './project';
import { besideFolderOf, isSnapshotDocx } from './snapshot-docx';
import { MemoryFolder, isAppFile, isKeyFileName, ownInSpecial, sharedSpecialFolder, type SiFolder } from './folder';

export const SNAPSHOTS_DIR = 'snapshots';
const STORED = /\.(pdf|png|jpe?g|gif|zip|docx|xlsx|pptx|7z|gz|mp4|tif?f|webp)$/i;
const join = (...parts: string[]): string => parts.filter(Boolean).join('/');
const pad = (n: number): string => String(n).padStart(2, '0');

/**
 * The most files and bytes a snapshot holds: as many files as an SI project file may hold when it
 * is opened (si_file.rs MAX_ENTRIES, folders counted too), and what can be zipped in memory at once
 * (the files and the zip are held together, then written in one piece). A project past
 * either is not snapshotted, rather than written as a zip that can't be made or opened.
 * (coordinators #808, from #585)
 */
// (and no more than a zip without ZIP64, as fflate writes, can count: 65,535 entries)
export const SNAPSHOT_MAX_FILES = 65_535;
export const SNAPSHOT_MAX_BYTES = 1024 ** 3;

/** Every file of the project that goes in a snapshot, as paths from the project folder. */
export async function snapshotFiles(p: SiProject): Promise<string[]> {
  return (await snapshotList(p)).files;
}

/**
 * The snapshot's files with their size together. Links (to a file or folder elsewhere) and a
 * portable copy's data folder are left out, as when a project is packed into a file: they are not the project's own, and a linked
 * folder listed as a file would stop the snapshot. The walk stops once past the file limit.
 */
async function snapshotList(p: SiProject): Promise<{ files: string[]; bytes: number; count: number }> {
  const out: string[] = [];
  let bytes = 0, count = 0;
  const kept = await keptHidden(p);
  // (a hidden file goes in when the project file held it, by its whole path, and a hidden folder is
  // walked when such a file is in it: a file inside a hidden folder is hidden too, so one listed
  // file there never brings in the rest, as packing (si_file.rs files_of_but) keeps them)
  const under = new Set([...(kept === 'all' ? [] : kept)].flatMap((k) => k.split('/').slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join('/'))));
  const keep = (path: string, folder: boolean): boolean => kept === 'all' || (folder ? under.has(path) : kept.has(path));
  // (a Build/ or Snapshots/ of the person's own that Chemweave's build/ or snapshots/ files land in,
  // on a disk that doesn't tell case apart: kept, but for those files: folder.ts sharedSpecialFolder)
  const shared = new Map<string, 'build' | 'snapshots'>();
  const walk = async (rel: string, inHidden: boolean): Promise<void> => {
    const list = await p.folder.entries(rel, { hidden: kept === 'all' || kept.size > 0 });
    if (!rel) {
      for (const n of ['build', SNAPSHOTS_DIR] as const) {
        const s = await sharedSpecialFolder(p.folder, list, n);
        if (s !== null) shared.set(s, n);
      }
    }
    const special = shared.get(rel);
    for (const e of list) {
      if (count > SNAPSHOT_MAX_FILES) return;
      // (build/ and snapshots/ by those very names: Chemweave's own)
      if (!rel && (e.name === 'build' || e.name === SNAPSHOTS_DIR || (!e.folder && isSnapshotDocx(e.name)))) continue;
      if (special && ownInSpecial(special, e.name, e.folder)) continue;
      if (e.name.startsWith('.tmp-') || e.link || e.appData) continue;
      const hidden = inHidden || e.name.startsWith('.');
      if (e.name.startsWith('.') && isAppFile(e.name)) continue;
      if (hidden && !keep(join(rel, e.name), e.folder)) continue;
      // (Office's owner files, and the AI keys by any of their names, as packing leaves them out)
      // (the live link's port and key, live-link.json, are left out with the data folder that holds them,
      // which it marks as one: a file of that name elsewhere is the project's own)
      if (e.name.startsWith('~$') || isKeyFileName(e.name)) continue;
      // (a name with a backslash, which only a Mac or Linux folder can hold, would be read as a path
      // through the folder named before it, perhaps a link elsewhere: left out)
      if (e.name.includes('\\')) continue;
      const path = join(rel, e.name);
      count++;
      if (e.folder) await walk(path, hidden);
      else { out.push(path); bytes += Math.max(0, e.size ?? 0); }
    }
  };
  await walk('', false);
  return { files: out.sort(), bytes, count };
}

/** Where a desktop working copy lists the hidden files its project file held (si_file.rs KEPT_HIDDEN). */
const KEPT_HIDDEN = '.~hidden-kept';

/** Where it keeps the moves inside the project that could not be written into that list (si_file.rs KEPT_HIDDEN_MOVED). */
const KEPT_HIDDEN_MOVED = '.~hidden-kept.moved';

/**
 * The hidden files (not the app's own) that saving the project keeps, as a snapshot keeps them
 * too: those the project file it was opened from held (the web version's folder in memory lists
 * them; a desktop working copy, of a project file or of a .zip opened, lists them in
 * .~hidden-kept, and one of a project file made by an earlier version, with no list, keeps every
 * one, as si_file.rs pack_working does). A project folder of the person's own keeps none: a .git
 * or .venv there is no part of the project.
 */
async function keptHidden(p: SiProject): Promise<ReadonlySet<string> | 'all'> {
  // (through every wrapper the app puts round the folder: the web version's is
  // JournalFolder(ChangeCounter(MemoryFolder)), each holding the next as `inner`)
  let f: SiFolder = p.folder;
  while ((f as { inner?: SiFolder }).inner) f = (f as unknown as { inner: SiFolder }).inner;
  if (f instanceof MemoryFolder) return f.keptHidden;
  // (a list that is there but can't be read stops the snapshot, as it stops a save in
  // si_file.rs pack_working: never read as "keep every hidden file", which would pack a .env or .git)
  const unreadable = (why: string) => new SiProjectError(`No snapshot was made: the list of hidden files this project keeps (${KEPT_HIDDEN}) could not be read (${why}). Try again, or close and open the project again.`);
  // (whether there is one is asked of the folder's listing, so nothing is read when there is none)
  let listed: { link?: boolean; folder: boolean } | undefined;
  try {
    listed = (await p.folder.entries('', { hidden: true })).find((e) => e.name === KEPT_HIDDEN);
  } catch (e) {
    throw unreadable(e instanceof Error ? e.message : String(e));
  }
  // (a working copy of a project file made by an earlier version, with no list, keeps every one, as
  // saving it does; a folder with no list and no project file keeps none)
  if (!listed) return p.file ? 'all' : new Set();
  // (a link is no list of the app's own, and reading never goes through one: never read as "none there, keep every one")
  if (listed.link || listed.folder) throw unreadable('it is not an ordinary file');
  let bytes: Uint8Array | null;
  try {
    bytes = await p.folder.readBytes(KEPT_HIDDEN);
  } catch (e) {
    throw unreadable(e instanceof Error ? e.message : String(e));
  }
  if (!bytes) throw unreadable('it could not be found');
  const text = new TextDecoder().decode(bytes);
  const kept = text.split(text.includes('\0') ? '\0' : /\r?\n/).filter((l) => l && l !== '*');
  // (with the changes that could not be written into the list applied over it, as a save applies
  // them: a hidden file moved or copied inside the project goes into the snapshot where it is now,
  // si_file.rs kept_hidden_of. Records are "m" or "c", then the old and the new path, each ending in a NUL.)
  let moved: Uint8Array | null = null;
  try {
    moved = (await p.folder.entries('', { hidden: true })).some((e) => e.name === KEPT_HIDDEN_MOVED) ? await p.folder.readBytes(KEPT_HIDDEN_MOVED) : null;
  } catch (e) {
    // (never read as "nothing was kept", which would leave a moved file out of the snapshot)
    throw unreadable(e instanceof Error ? e.message : String(e));
  }
  const parts = moved ? new TextDecoder().decode(moved).split('\0') : [];
  let after = kept;
  for (let i = 0; i + 2 < parts.length; i += 3) {
    const [kind, from, to] = [parts[i], parts[i + 1], parts[i + 2]];
    if ((kind !== 'm' && kind !== 'c') || !from || !to) continue;
    const moveOf = (k: string): string | null => (k === from ? to : k.startsWith(`${from}/`) ? `${to}${k.slice(from.length)}` : null);
    after = kind === 'c'
      ? [...after, ...after.map(moveOf).filter((k): k is string => !!k && !after.includes(k))]
      : after.map((k) => moveOf(k) ?? k);
  }
  return new Set(after);
}

/**
 * Zip the project into snapshots/ and give the snapshot's path from the project folder. A
 * project file's snapshots go beside the file instead, in "<file name> Snapshots" (inside the
 * file, each would make the file to share, and every save, bigger by a whole project); the path
 * is then from the file's folder.
 */
export async function saveSnapshot(p: SiProject, label = '', now = new Date()): Promise<string> {
  if (p.readOnly) throw new SiProjectError('This SI project is open read-only.');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const name = label.trim() ? `${stamp}_${slugify(label, 40)}` : stamp;
  const top = trimEndChars(p.folder.where.replace(/\\/g, '/'), '/').split('/').pop() || 'SI project';
  const { files, bytes: listed, count } = await snapshotList(p);
  const tooBig = () => new SiProjectError(`This project is too large for a snapshot (more than ${SNAPSHOT_MAX_FILES.toLocaleString('en-US')} files and folders, or ${SNAPSHOT_MAX_BYTES / 1024 ** 3} GB). To keep a copy of it, copy the project folder in your file manager, or move large data files out of the project.`);
  if (count > SNAPSHOT_MAX_FILES || listed > SNAPSHOT_MAX_BYTES) throw tooBig();
  const tree: PackFile[] = [];
  let read = 0;
  for (const f of files) {
    const bytes = await p.folder.readBytes(f);
    if (!bytes) continue;
    // (a size the listing didn't give, or a file grown since: counted as read)
    read += bytes.length;
    if (read > SNAPSHOT_MAX_BYTES) throw tooBig();
    tree.push({ path: `${top}/${f}`, bytes, level: STORED.test(f) ? 0 : 6 });
  }
  // (a little at a time, so the window answers while a large project is packed)
  const zip = await zipInTurns(tree, { mtime: now });
  const beside = besideFolderOf(p);
  const into = beside ?? p.folder;
  const dir = beside ? `${fitStem((p.file ?? '').replace(/\\/g, '/').split('/').pop()?.replace(/\.[^.]*$/, '') || top, ' Snapshots')} Snapshots` : SNAPSHOTS_DIR;
  let dest = join(dir, `${name}.zip`);
  for (let n = 2; await into.exists(dest); n++) dest = join(dir, `${name} (${n}).zip`);
  await into.writeBytes(dest, zip);
  return dest;
}
