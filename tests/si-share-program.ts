// People's programs with one shared SI project open, each with the project itself (SiProject) on
// its working copy, as the page has it: for the tests of src/si/share.
import { MemoryFolder, type SiFolder } from '../src/si/folder';
import { JournalFolder } from '../src/si/journal';
import { ChangeCounter } from '../src/si/packed';
import { SiProject } from '../src/si/project';
import type { BackupFolder } from '../src/si/share/backups';
import { LiveProject, type Place } from '../src/si/share/live';
import type { Beside } from '../src/si/share/working';
import { fixture } from './si-merge-fixture';
import { Cloud, Computer, settle } from './si-share-cloud';

const mapFolder = (m: Map<string, Uint8Array>): BackupFolder & Beside => ({ list: async () => [...m.keys()], read: async (n) => m.get(n) ?? null, write: async (n, b) => { m.set(n, b); }, remove: async (n) => { m.delete(n); } });

export class Program {
  disk = new MemoryFolder('copy'); beside = new Map<string, Uint8Array>(); own = new Map<string, Uint8Array>();
  counter!: ChangeCounter; folder!: SiFolder; project!: SiProject; live!: LiveProject;
  ms = Date.UTC(2026, 0, 1); isBusy = false; draws = 0;
  constructor(readonly pc: Computer, readonly by: string) {}
  place(): Place {
    this.counter = new ChangeCounter(this.disk); this.folder = new JournalFolder(this.counter);
    return { store: this.pc, folder: this.disk, beside: mapFolder(this.beside), own: mapFolder(this.own), me: { by: this.by, computer: this.pc.name, device: `id${this.pc.name}` }, changes: () => this.counter.changes, now: () => new Date(++this.ms) };
  }
  private async shown(live: LiveProject | null): Promise<this> {
    this.live = live!;
    this.project = await SiProject.open(this.folder);
    this.live.show({ isBusy: () => this.isBusy, put: async (put) => { if (await put()) { await this.project.reload(); this.draws++; } } });
    return this;
  }
  async open(): Promise<this> { this.disk = new MemoryFolder('copy'); this.beside.clear(); return this.shown(await LiveProject.open(this.place())); }
  async again(): Promise<this> { return this.shown(await LiveProject.recover(this.place())); }
  get(id: string, field = 'yield'): unknown { const v = this.project.compound(id).data.values as Record<string, { percent?: string; text?: string }>; return v[field]?.percent ?? v[field]?.text; }
  async set(id: string, percent: string): Promise<void> { const c = this.project.compound(id); (c.data.values as Record<string, unknown>).yield = { percent }; await this.project.saveCompound(c); }
}
export async function two() {
  const cloud = new Cloud(), pcs = ['LAPTOP', 'DESKTOP-2'].map((n) => new Computer(cloud, n));
  pcs[0].put('P.chemsi', fixture()); settle(cloud);
  return { cloud, a: await new Program(pcs[0], 'A').open(), b: await new Program(pcs[1], 'B').open() };
}
