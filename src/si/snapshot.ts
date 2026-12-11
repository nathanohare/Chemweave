// Project ▸ Save Snapshot in the SI Project tab: the whole project zipped, as Chem SI Assistant saves
// snapshots, for milestones such as "submitted version": snapshots/<date>_<time>_<label>.zip
// inside the project, holding the project folder (by its own name) without build/, snapshots/,
// the .lock or other hidden files, or the Word snapshot (snapshot-docx.ts: it is made again from
// the project, and can be large). Files that are compressed already (PDFs, pictures, zips) are
// stored as they are, which is much faster.

import { zipSync, type Zippable } from 'fflate';
import { slugify } from './ids';
import { SiProjectError, type SiProject } from './project';
import { besideFolderOf, isSnapshotDocx } from './snapshot-docx';

export const SNAPSHOTS_DIR = 'snapshots';
const SKIP_TOP = new Set(['build', SNAPSHOTS_DIR]);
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
// (and no more than a zip without ZIP64, as zipSync writes, can count: 65,535 entries)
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
  const walk = async (rel: string): Promise<void> => {
    for (const e of await p.folder.entries(rel)) {
      if (count > SNAPSHOT_MAX_FILES) return;
      if (!rel && (SKIP_TOP.has(e.name) || (!e.folder && isSnapshotDocx(e.name)))) continue;
      if (e.name.startsWith('.tmp-') || e.name.startsWith('.') || e.link || e.appData) continue;
      // (Office's owner files, and the AI keys by any of their names, as packing leaves them out)
      // (the live link's port and key, live-link.json, are left out with the data folder that holds them,
      // which it marks as one: a file of that name elsewhere is the project's own)
      if (e.name.startsWith('~$') || /^ai-keys\.json/i.test(e.name)) continue;
      // (a name with a backslash, which only a Mac or Linux folder can hold, would be read as a path
      // through the folder named before it, perhaps a link elsewhere: left out)
      if (e.name.includes('\\')) continue;
      const path = join(rel, e.name);
      count++;
      if (e.folder) await walk(path);
      else { out.push(path); bytes += Math.max(0, e.size ?? 0); }
    }
  };
  await walk('');
  return { files: out.sort(), bytes, count };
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
  const top = p.folder.where.replace(/\\/g, '/').replace(/\/+$/, '').split('/').pop() || 'SI project';
  const { files, bytes: listed, count } = await snapshotList(p);
  const tooBig = () => new SiProjectError(`This project is too large for a snapshot (more than ${SNAPSHOT_MAX_FILES.toLocaleString('en-US')} files and folders, or ${SNAPSHOT_MAX_BYTES / 1024 ** 3} GB). To keep a copy of it, copy the project folder in your file manager, or move large data files out of the project.`);
  if (count > SNAPSHOT_MAX_FILES || listed > SNAPSHOT_MAX_BYTES) throw tooBig();
  const tree: Zippable = {};
  let read = 0;
  for (const f of files) {
    const bytes = await p.folder.readBytes(f);
    if (!bytes) continue;
    // (a size the listing didn't give, or a file grown since: counted as read)
    read += bytes.length;
    if (read > SNAPSHOT_MAX_BYTES) throw tooBig();
    tree[`${top}/${f}`] = [bytes, { level: STORED.test(f) ? 0 : 6 }];
  }
  const zip = zipSync(tree, { mtime: now });
  const beside = besideFolderOf(p);
  const into = beside ?? p.folder;
  const dir = beside ? `${(p.file ?? '').replace(/\\/g, '/').split('/').pop()?.replace(/\.[^.]*$/, '') || top} Snapshots` : SNAPSHOTS_DIR;
  let dest = join(dir, `${name}.zip`);
  for (let n = 2; await into.exists(dest); n++) dest = join(dir, `${name} (${n}).zip`);
  await into.writeBytes(dest, zip);
  return dest;
}
