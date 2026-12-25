// The working copy of a shared project (src/si/share/working.ts): what is typed in it, others'
// changes going into it, and the program stopping at any moment on the way.
import { describe, expect, it } from 'vitest';
import { MemoryFolder } from '../src/si/folder';
import { withoutHistory } from '../src/si/merge/history';
import type { Files } from '../src/si/merge/items';
import type { BackupFolder } from '../src/si/share/backups';
import { newWho, Session, type Me, type Store } from '../src/si/share/session';
import { WorkingCopy, type Beside } from '../src/si/share/working';
import { fixture } from './si-merge-fixture';
import { C, C2, dec, dice, enc, read } from './si-merge-helpers';
import { Cloud, Computer, settle } from './si-share-cloud';

/** What is on one computer's disk: it stays when the program stops. */
class Disk { folder = new MemoryFolder('copy'); beside = new Map<string, Uint8Array>(); own = new Map<string, Uint8Array>(); }
class Stopped extends Error {}
/** The program: it can be stopped before (or in the middle of) any reading or writing; nothing it does after that has any effect. */
class Run {
  isStopped = false; left = Infinity;
  private step(): void { if (this.isStopped || --this.left < 0) { this.isStopped = true; throw new Stopped('stopped'); } }
  through<T extends object>(o: T): T { return new Proxy(o, { get: (t, k) => { const v = Reflect.get(t, k) as unknown; return typeof v === 'function' ? (...a: unknown[]): unknown => { this.step(); return (v as (...x: unknown[]) => unknown).apply(t, a); } : v; } }); }
}
const mapFolder = (m: Map<string, Uint8Array>): BackupFolder & Beside => ({ list: async () => [...m.keys()], read: async (n) => m.get(n) ?? null, write: async (n, b) => { m.set(n, b); }, remove: async (n) => { m.delete(n); } });

let opened = 0;
class User {
  disk = new Disk(); run = new Run(); session!: Session; copy!: WorkingCopy; changes = 0; days = 0; isBusy = (): boolean => false;
  me: Me;
  constructor(readonly pc: Computer, by: string) { this.me = { by, computer: pc.name, device: `id${pc.name}` }; }
  now = (): Date => new Date(Date.UTC(2026, 0, 1 + this.days) + ++opened);
  get files(): Files { return this.disk.folder.files; }
  private parts() { const { run, disk } = this; return { store: run.through<Store>(this.pc), folder: run.through(disk.folder), beside: run.through(mapFolder(disk.beside)), own: run.through(mapFolder(disk.own)), o: { changes: () => this.changes, isBusy: () => this.isBusy(), now: this.now } }; }
  async open(): Promise<this> {
    const { own } = this.disk; this.disk = new Disk(); this.disk.own = own; this.run = new Run();
    const p = this.parts(), who = newWho(this.pc.name, String(++opened));
    this.copy = new WorkingCopy(p.folder, p.beside, p.own, who, p.o);
    const got = (await Session.open(p.store, this.copy, this.me, { who, now: this.now }))!;
    this.session = got.session;
    for (const [n, b] of withoutHistory(got.files)) await this.disk.folder.writeBytes(n, b);
    await this.session.remember();
    return this;
  }
  /** The program started again after it stopped. */
  async again(): Promise<this> {
    this.run = new Run();
    const p = this.parts(), left = (await WorkingCopy.left(p.folder, p.beside, p.own, p.o))!;
    this.copy = left.copy;
    this.session = (await Session.resume(p.store, left.copy, this.me, { who: left.who, history: left.history, now: this.now })).session;
    return this;
  }
  path(id: string, rel = 'compound.json'): string { return [...this.files.keys()].find((k) => k.includes(`/${id}_`) && k.endsWith(`/${rel}`))!; }
  set(id: string, field: string, v: string): void { const p = this.path(id), o = JSON.parse(dec(this.files.get(p))); o.values[field] = field === 'yield' ? { percent: v } : { text: v }; this.write(p, enc(JSON.stringify(o, null, 2) + '\n')); }
  get(id: string, field: string): string { const v = read(this.files, id).values[field]; return field === 'yield' ? v?.percent : v?.text; }
  write(p: string, b: Uint8Array): void { this.files.set(p, b); this.changes++; }
}
async function two() {
  const cloud = new Cloud(), one = new Computer(cloud, 'LAPTOP'), other = new Computer(cloud, 'DESKTOP-2');
  one.put('P.chemsi', fixture()); settle(cloud);
  return { cloud, a: await new User(one, 'A').open(), b: await new User(other, 'B').open() };
}

describe('the working copy of a shared project', () => {
  it('goes on after a crash as who it was in the history it had gone on with', async () => {
    const { a } = await two(), far = new Computer(new Cloud(), 'OFFICE'), files = fixture(), key = [...files.keys()].find((k) => k.includes(`/${C}_`) && k.endsWith('/compound.json'))!, o = JSON.parse(dec(files.get(key)!));
    o.values.name = { text: 'New' }; files.set(key, enc(JSON.stringify(o, null, 2) + '\n')); far.put('P.chemsi', files);
    const c = await new User(far, 'C').open(); c.set(C2, 'name', 'Other'); await c.session.save();
    a.set(C, 'yield', '71'); await a.session.save(); a.pc.put('P.chemsi', far.here.get('P.chemsi')!.value as Files);
    await a.session.save(); const who = a.session.who; await a.again();
    expect(a.session.who).toBe(who);
    a.set(C2, 'yield', '82');
    expect(await a.session.save()).toMatchObject({ saved: true, problems: [] });
    expect([a.get(C, 'yield'), a.get(C2, 'yield'), a.get(C2, 'name'), a.session.state.conflicts.length]).toEqual(['71', '82', 'Other', 0]);
  });
  it('gets what others changed, added and deleted, and keeps what is not part of the project', async () => {
    const { cloud, a, b } = await two(), hidden = a.path(C2).replace('compound.json', '.mine'), folder = b.path(C).replace('/compound.json', '');
    a.disk.folder.files.set(hidden, enc('x')); a.disk.folder.files.set('build/out.pdf', enc('pdf'));
    b.set(C2, 'yield', '82'); b.write(b.path(C2).replace('compound.json', 'spectra/new.pdf'), enc('new'));
    for (const p of [...b.files.keys()]) if (p.startsWith(`${folder}/`)) b.files.delete(p);
    await b.session.save(); settle(cloud);
    expect(await a.session.keep()).toMatchObject({ isChanged: true, problems: [] });
    expect([a.get(C2, 'yield'), dec(a.files.get(a.path(C2, 'spectra/new.pdf'))), dec(a.files.get(hidden)), dec(a.files.get('build/out.pdf'))]).toEqual(['82', 'new', 'x', 'pdf']);
    // (deleted: set aside in build/, its folder too)
    expect([...a.files.keys()].filter((p) => p.startsWith(folder))).toEqual([]);
    expect([...a.files.keys()].some((p) => p.startsWith('build/chemweave-undo/') && p.endsWith('/compound.json'))).toBe(true);
  });

  it('takes nothing in while something is typed, or over a file another program has just changed', async () => {
    const { cloud, a, b } = await two();
    b.set(C, 'yield', '82'); await b.session.save(); settle(cloud);
    a.isBusy = () => true;
    expect(await a.session.keep()).toMatchObject({ isChanged: false, problems: [{ what: 'later' }] });
    a.isBusy = () => false;
    // (between reading the files and writing: not counted, as this program did not do it)
    const { backUp } = a.copy; a.copy.backUp = async (f) => { const name = await backUp.call(a.copy, f); a.set(C, 'name', 'by hand'); a.changes--; return name; };
    expect(await a.session.keep()).toMatchObject({ isChanged: false, problems: [{ what: 'later' }] });
    a.copy.backUp = backUp;
    await a.session.keep();
    expect([a.get(C, 'name'), a.get(C, 'yield')]).toEqual(['by hand', '82']);
  });

  it('never takes a file that can’t be read for a deleted one', async () => {
    const { a } = await two(), path = a.path(C), { entries } = a.disk.folder;
    await a.session.keep();
    a.disk.folder.entries = async (rel, o) => (await entries.call(a.disk.folder, rel, o)).filter((e) => `${rel}/${e.name}` !== path);
    await expect(a.session.keep()).rejects.toThrow('could not be read');
    a.disk.folder.entries = entries;
    a.changes++; const { readBytes } = a.disk.folder; a.files.set(path, new Uint8Array(a.files.get(path)!));
    a.disk.folder.readBytes = async (p) => (p === path ? null : readBytes.call(a.disk.folder, p));
    await expect(a.session.keep()).rejects.toThrow('could not be read');
    a.disk.folder.readBytes = readBytes;
    await a.session.keep();
    expect(a.session.state.entries).toEqual([]);
  });

  it('puts the files back when one of them can’t be written', async () => {
    const { cloud, a, b } = await two();
    b.set(C, 'yield', '82'); b.set(C2, 'yield', '83'); await b.session.save(); settle(cloud);
    const was = new Map(a.files), { writeBytes } = a.disk.folder; let n = 0;
    a.disk.folder.writeBytes = async (p, x) => { if (++n === 2) throw new Error('in use'); return writeBytes.call(a.disk.folder, p, x); };
    expect(await a.session.keep()).toMatchObject({ isChanged: false, problems: [{ what: 'later' }] });
    a.disk.folder.writeBytes = writeBytes;
    expect(a.files).toEqual(was);
    await a.session.save();
    expect([a.get(C, 'yield'), a.get(C2, 'yield'), a.session.state.entries.length]).toEqual(['82', '83', 1]);
  });

  it('goes on after the program stopped at any moment of a save: nothing typed is lost, nobody’s change taken back', async () => {
    for (let at = 0, done = false; !done; at++) {
      expect(at).toBeLessThan(2000);
      const { cloud, a, b } = await two();
      b.set(C, 'yield', '82'); b.set(C2, 'name', 'theirs'); b.write(b.path(C).replace('compound.json', 'spectra/new.pdf'), enc('new'));
      await b.session.save(); settle(cloud);
      a.set(C2, 'yield', 'typed');
      a.run.left = at;
      done = await a.session.save().then(() => true, (e) => { if (!(e instanceof Stopped)) throw e; return false; });
      // (also when nothing threw: something it did not wait for was stopped)
      done = done && !a.run.isStopped;
      await a.again();
      expect((await a.session.save()).saved, `stopped at ${at}`).toBe(true);
      settle(cloud); await b.session.save();
      for (const u of [a, b]) expect([u.get(C, 'yield'), u.get(C2, 'name'), u.get(C2, 'yield'), dec(u.files.get(u.path(C, 'spectra/new.pdf')))], `stopped at ${at}`).toEqual(['82', 'theirs', 'typed', 'new']);
      expect(a.session.state.conflicts.filter((c) => c.state === 'open'), `stopped at ${at}`).toEqual([]);
    }
  }, 120_000);
});

// Three people, a folder that synchronizes as it likes, and programs that stop at any moment.
//   SI_SHARE_RUNS=200 SI_SHARE_FROM=1000 npx vitest run tests/si-share-working
const RUNS = Number(process.env.SI_SHARE_RUNS ?? 15), FROM = Number(process.env.SI_SHARE_FROM ?? 0);
describe('programs that stop at any moment', () => {
  for (let seed = FROM; seed < FROM + RUNS; seed++) it(`run ${seed}`, async () => {
    const r = dice(seed + 99), pick = <X>(l: readonly X[]): X => l[Math.floor(r() * l.length)];
    const cloud = new Cloud(), pcs = ['LAPTOP', 'DESKTOP-2', 'OFFICE'].map((n) => new Computer(cloud, n)), users = pcs.map((pc, i) => new User(pc, 'ABC'[i]));
    pcs[0].put('P.chemsi', fixture()); settle(cloud);
    for (const u of users) await u.open();
    // (one field each, that nobody else changes, and files)
    const own: [string, string][] = [[C2, 'yield'], [C, 'yield'], [C2, 'name']], last = new Map<number, string>(), files: string[] = [];
    let n = 0;
    for (let i = 0; i < 40; i++) {
      const at = Math.floor(r() * 3), u = users[at], act = r();
      if (act < 0.25) { const v = `v${++n}`; last.set(at, v); u.set(...own[at], v); }
      else if (act < 0.35) { const v = `w${++n}w`; files.push(v); u.write(u.path(C).replace('compound.json', `spectra/${v}.pdf`), enc(v)); }
      else if (act < 0.7) {
        if (r() < 0.4) u.run.left = Math.floor(r() * 90);
        await (r() < 0.6 ? u.session.keep() : u.session.save()).catch((e) => { if (!(e instanceof Stopped)) throw e; });
        u.run.left = Infinity;
        if (u.run.isStopped) { if (r() < 0.5) u.days += 20; await u.again(); }
      } else if (u.pc.due.length) u.pc.sync(pick(u.pc.due), r() < 0.15);
    }
    for (let i = 0; i < 4; i++) for (const u of users) { settle(cloud); const got = await u.session.save(); if (i === 3) expect([got.saved, got.problems]).toEqual([true, []]); }
    settle(cloud);
    for (const u of users) {
      for (const [at, v] of last) expect(u.get(...own[at]), `${u.me.by}: ${own[at].join(' ')}`).toBe(v);
      for (const v of files) expect(u.path(C, `spectra/${v}.pdf`), v).toBeTruthy();
      expect(u.session.state.conflicts.filter((c) => c.state === 'open')).toEqual([]);
    }
  });
});
