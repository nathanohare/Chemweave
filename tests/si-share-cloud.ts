// A folder that is synchronized between computers (OneDrive), for the tests of src/si/share.
// Each computer has its own copy of every file; files go up and come down one at a time, late,
// in any order, and sometimes only partly at first. When two computers changed one file apart,
// the one that comes second gets the first's, and its own is kept as "<name>-<COMPUTER>".

import type { Store } from '../src/si/share/session';
import type { Files } from '../src/si/merge/items';

type Value = Files | Uint8Array | null;
interface Here { value: Value; rev: number; isChanged: boolean; stamp: number }

export class Cloud {
  files = new Map<string, { value: Value; rev: number }>();
  computers: Computer[] = [];
  /** How often two versions of the project file met. */
  splits = 0;
}

let stamps = 0;
export class Computer implements Store {
  here = new Map<string, Here>();
  /** Called between reading and writing the project file (someone else's arrives just then). */
  between: (() => void) | null = null;
  constructor(readonly cloud: Cloud, readonly name: string) { cloud.computers.push(this); }

  private get(path: string): Value { return this.here.get(path)?.value ?? null; }
  put(path: string, value: Value): void { this.here.set(path, { value, rev: this.here.get(path)?.rev ?? 0, isChanged: true, stamp: ++stamps }); }

  async project() { const x = this.here.get('P.chemsi'); return x?.value ? { files: x.value as Files, stamp: String(x.stamp) } : null; }
  async stamp() { const x = this.here.get('P.chemsi'); return x?.value ? String(x.stamp) : null; }
  async writeProject(files: Files, over: string | null) {
    this.between?.(); this.between = null;
    if ((await this.stamp()) !== over) return null;
    this.put('P.chemsi', new Map(files));
    return String(this.here.get('P.chemsi')!.stamp);
  }
  async changeFiles() { return [...this.here].filter(([p, x]) => p.startsWith('changes/') && x.value).map(([p, x]) => ({ name: p.slice(8), stamp: String(x.stamp) })); }
  async readChange(n: string) { return this.get(`changes/${n}`) as Uint8Array | null; }
  async writeChange(n: string, b: Uint8Array) { this.put(`changes/${n}`, b); }
  async removeChange(n: string) { this.put(`changes/${n}`, null); }
  async readFile(h: string) { return this.get(`files/${h}`) as Uint8Array | null; }
  async files() { return [...this.here].filter(([p, x]) => p.startsWith('files/') && x.value).map(([p]) => p.slice(6)); }
  async writeFile(h: string, b: Uint8Array) { this.put(`files/${h}`, b); }
  async removeFile(h: string) { this.put(`files/${h}`, null); }
  async copies() { return [...this.here].filter(([p, x]) => /^P.+\.chemsi$/.test(p) && x.value).map(([p]) => p.slice(1, -7)); }
  async readCopy(n: string) { return this.get(`P${n}.chemsi`) as Files | null; }
  async putAway(n: string) { this.put(`put away/P${n}.chemsi`, this.get(`P${n}.chemsi`)); this.put(`P${n}.chemsi`, null); }

  /** The files that have something to go up or come down. */
  get due(): string[] { return [...new Set([...this.here.keys(), ...this.cloud.files.keys()])].filter((p) => this.here.get(p)?.isChanged || (this.cloud.files.get(p)?.rev ?? 0) !== (this.here.get(p)?.rev ?? 0)); }
  /** Synchronize one file. `partly`: only the beginning of it has arrived. */
  sync(path: string, partly = false): void {
    const mine = this.here.get(path), theirs = this.cloud.files.get(path);
    if (mine?.isChanged && (theirs?.rev ?? 0) === mine.rev) {
      this.cloud.files.set(path, { value: mine.value, rev: mine.rev + 1 });
      this.here.set(path, { ...mine, rev: mine.rev + 1, isChanged: false });
      return;
    }
    if (!theirs || theirs.rev === mine?.rev) return;
    if (mine?.isChanged && mine.value && theirs.value) {
      // two versions of one file
      const dot = path.lastIndexOf('.'), at = dot > path.lastIndexOf('/') ? dot : path.length;
      if (!path.startsWith('files/')) this.put(`${path.slice(0, at)}-${this.name}${path.slice(at)}`, mine.value);
      if (path === 'P.chemsi') this.cloud.splits++;
    }
    if (partly && theirs.value instanceof Uint8Array) { this.here.set(path, { value: theirs.value.slice(0, theirs.value.length >> 1), rev: -1, isChanged: false, stamp: ++stamps }); return; }
    this.here.set(path, { value: theirs.value, rev: theirs.rev, isChanged: false, stamp: ++stamps });
  }
  syncAll(): void { for (const p of this.due) this.sync(p); }
}
/** Until every computer has the same files. */
export function settle(cloud: Cloud): void {
  for (let i = 0; cloud.computers.some((c) => c.due.length); i++) { if (i > 20) throw new Error('never in step'); for (const c of cloud.computers) c.syncAll(); }
}
