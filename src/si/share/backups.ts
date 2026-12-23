// Each person's own copies of a shared SI project, kept on their computer as it was before others'
// changes went in, so that they can always open or put back what they had, whatever happens to
// the shared folder. Files are kept once each, by their SHA-256, so a copy costs only what changed.
//
//   "2026-01-31T09-05-10-123Z-4f2a.json"   one copy: when, and its files' names and SHA-256
//   "files/<SHA-256>"                 the files

import { hashOf, type Files } from '../merge/items';
import { isObj } from '../merge/registers';
import { isHash } from './change-file';

/** (Every file is written whole or not at all.) */
export interface BackupFolder {
  list(): Promise<string[]>;
  read(name: string): Promise<Uint8Array | null>;
  write(name: string, bytes: Uint8Array): Promise<void>;
  remove(name: string): Promise<void>;
}
export interface Backup { name: string; at: string }
type Listed = [path: string, hash: string][];

const NAME = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-\w+\.json$/, HOUR = 3600e3, DAY = 24 * HOUR;
const timeOf = (name: string): string => name.replace(/^(.{10}T\d\d)-(\d\d)-(\d\d)-(\d{3}Z).*$/, '$1:$2:$3.$4');

/** The copies there are, the newest first. */
export async function backups(folder: BackupFolder): Promise<Backup[]> {
  return (await folder.list()).filter((n) => NAME.test(n)).sort((a, b) => timeOf(b).localeCompare(timeOf(a)) || (a < b ? 1 : -1)).map((name) => ({ name, at: timeOf(name) }));
}

async function listed(folder: BackupFolder, name: string): Promise<Listed | null> {
  const b = await folder.read(name);
  if (!b) return null;
  try {
    const v: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(b));
    if (!isObj(v) || !Array.isArray(v.files) || !v.files.every((f) => Array.isArray(f) && typeof f[0] === 'string' && typeof f[1] === 'string' && isHash(f[1]))) return null;
    return v.files as Listed;
  } catch { return null; }
}

/** Which copies stay: the newest 20, one an hour for two days, and one a day for 60 days. */
export function kept(all: readonly Backup[], now: Date): Backup[] {
  const slots = new Set<string>();
  return all.filter((b, i) => {
    const age = now.getTime() - Date.parse(b.at), slot = b.at.slice(0, age < 2 * DAY ? 13 : 10), isFirst = !slots.has(slot);
    slots.add(slot);
    return i < 20 || (isFirst && age < 60 * DAY);
  });
}

/** Keep a copy, unless the newest is the same. The older ones that are no longer needed go. */
export async function backUp(folder: BackupFolder, files: Files, now: Date, tag = Math.random().toString(36).slice(2, 8)): Promise<Backup | null> {
  const list: Listed = [...files].map(([p, b]): [string, string] => [p, hashOf(b)]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const all = await backups(folder), last = all.length ? await listed(folder, all[0].name) : null;
  // (a file counts as there once a copy names it: one that was being written when the disk was full may be only half there)
  const named = new Set(last?.map(([, h]) => h)), there = new Set((await folder.list()).filter((n) => named.has(n.slice(6))));
  if (last && JSON.stringify(last) === JSON.stringify(list) && list.every(([, h]) => there.has(`files/${h}`))) return null;
  // (the files first: a copy never names one that was not written)
  const write = async (): Promise<void> => { for (const [p, h] of list) if (!there.has(`files/${h}`)) { await folder.write(`files/${h}`, files.get(p)!); there.add(`files/${h}`); } };
  await write();
  // (two windows may keep one at the same moment)
  const name = `${now.toISOString().replace(/[:.]/g, '-')}-${tag}.json`;
  await folder.write(name, new TextEncoder().encode(JSON.stringify({ version: 1, at: now.toISOString(), files: list }) + '\n'));
  // (what another window's tidying took away just before this copy named it)
  const still = new Set(await folder.list());
  for (const n of [...there]) if (!still.has(n)) there.delete(n);
  await write();
  await tidy(folder, name, now);
  return { name, at: now.toISOString() };
}

async function tidy(folder: BackupFolder, made: string, now: Date): Promise<void> {
  const all = await backups(folder), stay = new Set([made, ...kept(all, now).map((b) => b.name)]), used = new Set<string>();
  const old = all.filter((b) => !stay.has(b.name));
  if (!old.length) return;
  for (const name of stay) {
    const l = await listed(folder, name);
    // (one that can't be read now: which files it needs is not known, so all stay)
    if (!l) return;
    for (const [, h] of l) used.add(`files/${h}`);
  }
  // (only files that a copy going away named: others may be of one being made now)
  const loose = new Set<string>();
  for (const b of old) for (const [, h] of (await listed(folder, b.name)) ?? []) if (!used.has(`files/${h}`)) loose.add(`files/${h}`);
  for (const b of old) await folder.remove(b.name);
  // (another window may have made a copy meanwhile that names one: that copy was there before the file went, so it is seen now)
  const known = new Set(all.map((b) => b.name));
  for (const n of loose) {
    const bytes = await folder.read(n);
    // (gone already: another window's tidying took it, and puts it back if it must)
    if (!bytes) continue;
    await folder.remove(n);
    for (const b of await backups(folder)) if (!known.has(b.name)) {
      const l = await listed(folder, b.name);
      if (!l || l.some(([, h]) => n === `files/${h}`)) { await folder.write(n, bytes); break; }
    }
  }
}

/** A copy's files; `damaged`: those that can't be read any more, or are not what was kept. Null when there is no such copy. */
export async function openBackup(folder: BackupFolder, name: string): Promise<{ files: Files; damaged: string[] } | null> {
  const list = await listed(folder, name);
  if (!list) return null;
  const files: Files = new Map(), damaged: string[] = [];
  for (const [p, h] of list) { const b = await folder.read(`files/${h}`); if (b && hashOf(b) === h) files.set(p, b); else damaged.push(p); }
  return { files, damaged };
}
