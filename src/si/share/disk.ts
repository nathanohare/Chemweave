// The shared folder and a person's own backups on disk, in the desktop app
// (src-tauri/src/si_share.rs): what `Session` (session.ts) and backups.ts read and write.

import { MemoryFolder } from '../folder';
import { packMemoryInTurns, unpackToMemory } from '../unpack-memory';
import type { Files } from '../merge/items';
import type { BackupFolder } from './backups';
import { notAProject } from './session';
import type { Store } from './session';

type Invoke = <T>(cmd: string, args?: Record<string, unknown>, opts?: { headers: Record<string, string> }) => Promise<T>;
const headersOf = (o: Record<string, string | null | undefined>): { headers: Record<string, string> } => ({ headers: Object.fromEntries(Object.entries(o).flatMap(([k, v]) => (v === null || v === undefined ? [] : [[k, encodeURIComponent(v)]]))) });
const send = <T>(invoke: Invoke, cmd: string, bytes: Uint8Array, about: Record<string, string | null>): Promise<T> => invoke<T>(cmd, bytes as unknown as Record<string, unknown>, headersOf(about));
/** (The first byte says whether there is such a file.) */
async function get(invoke: Invoke, cmd: string, args: Record<string, unknown>): Promise<Uint8Array | null> {
  const b = new Uint8Array(await invoke<ArrayBuffer>(cmd, args));
  return b[0] ? b.subarray(1) : null;
}

/** The project file at `path`, and what is beside it. */
export class DiskStore implements Store {
  /** What the project file held besides the files a save writes: its hidden files (unpack-memory.ts). */
  hidden: ReadonlySet<string> = new Set<string>();
  /** What was renamed as the project file was unpacked, and the folder in it that is the project's (folder.ts, MemoryFolder). */
  renamed: readonly string[] = [];
  renamedRoot = '';
  constructor(readonly path: string, private readonly invoke: Invoke) {}

  private get name(): string { return this.path.replace(/\\/g, '/').split('/').pop()!; }
  stamp(): Promise<string | null> { return this.invoke<string | null>('si_share_stamp', { project: this.path }); }

  /** The project file's size in bytes (0 when it isn't there); it is the end of its stamp. */
  async size(): Promise<number> { return Number((await this.stamp())?.split(':')[1] ?? 0); }

  async project(): Promise<{ files: Files; stamp: string; accept(): void } | null> {
    // (stamped before it is read: one that arrives meanwhile has a newer stamp, and is read again)
    const stamp = await this.stamp();
    const bytes = stamp === null ? null : await get(this.invoke, 'si_share_project', { project: this.path });
    if (stamp === null || !bytes) return null;
    const folder = unpackToMemory(bytes, this.name);
    // (kept only once it is this project's: one that is refused leaves what the project here has)
    return { files: folder.files, stamp, accept: () => { this.hidden = folder.keptHidden; this.renamed = folder.renamed; this.renamedRoot = folder.renamedRoot; } };
  }
  async writeProject(files: Files, over: string | null, isOff?: () => boolean): Promise<string | null> {
    const folder = new MemoryFolder(this.path);
    folder.files = new Map(files); folder.keptHidden = new Set(this.hidden);
    const bytes = await packMemoryInTurns(folder);
    // (packing a large project takes a while: Don't Save may have been chosen meanwhile)
    return isOff?.() ? null : send<string | null>(this.invoke, 'si_share_replace', bytes, { project: this.path, over });
  }

  private async list(): Promise<{ changes: [string, string][]; files: string[]; copies: string[] }> { return this.invoke('si_share_list', { project: this.path }); }
  async changeFiles(): Promise<{ name: string; stamp: string }[]> { return (await this.list()).changes.map(([name, stamp]) => ({ name, stamp })); }
  async files(): Promise<string[]> { return (await this.list()).files; }
  async copies(): Promise<string[]> { return (await this.list()).copies; }

  private read(name: string): Promise<Uint8Array | null> { return get(this.invoke, 'si_share_read', { project: this.path, name }); }
  private write(name: string, bytes: Uint8Array): Promise<void> { return send(this.invoke, 'si_share_write', bytes, { project: this.path, name }); }
  private remove(name: string): Promise<void> { return this.invoke('si_share_remove', { project: this.path, name }); }
  readChange(name: string): Promise<Uint8Array | null> { return this.read(name); }
  writeChange(name: string, bytes: Uint8Array): Promise<void> { return this.write(name, bytes); }
  removeChange(name: string): Promise<void> { return this.remove(name); }
  readFile(hash: string): Promise<Uint8Array | null> { return this.read(`files/${hash}`); }
  writeFile(hash: string, bytes: Uint8Array): Promise<void> { return this.write(`files/${hash}`, bytes); }
  removeFile(hash: string): Promise<void> { return this.remove(`files/${hash}`); }

  async readCopy(name: string): Promise<Files | null> {
    const bytes = await get(this.invoke, 'si_share_project', { project: this.path, copy: name });
    if (!bytes) return null;
    // (a file named like the project that is no project file: said, so that it is not read again at every save)
    try { return unpackToMemory(bytes, this.name).files; } catch (e) { throw notAProject(e); }
  }
  putAway(name: string): Promise<void> { return this.invoke('si_share_put_away', { project: this.path, copy: name }); }
}

/** A project's backups in the app's own data folder; `key` says which project (letters, digits and "-", at most 64). */
export class DiskBackups implements BackupFolder {
  constructor(readonly key: string, private readonly invoke: Invoke) {}
  list(): Promise<string[]> { return this.invoke('si_backup_list', { backup: this.key }); }
  read(name: string): Promise<Uint8Array | null> { return get(this.invoke, 'si_share_read', { backup: this.key, name }); }
  write(name: string, bytes: Uint8Array): Promise<void> { return send(this.invoke, 'si_share_write', bytes, { backup: this.key, name }); }
  remove(name: string): Promise<void> { return this.invoke('si_share_remove', { backup: this.key, name }); }
}
