// A shared SI project open in the app (src/si/share/live.ts): several people's programs, each with
// the project itself (SiProject) on its working copy, as the page has it.
import { describe, expect, it } from 'vitest';
import { MemoryFolder, type SiFolder } from '../src/si/folder';
import { JournalFolder } from '../src/si/journal';
import { ChangeCounter } from '../src/si/packed';
import { SiProject, SPECTRA_ID } from '../src/si/project';
import type { BackupFolder } from '../src/si/share/backups';
import { backupKey, LiveProject, problemText, WHOLE_EVERY, type Place } from '../src/si/share/live';
import { SHARED_FORMAT } from '../src/si/share/session';
import type { Beside } from '../src/si/share/working';
import { fixture } from './si-merge-fixture';
import { C, C2, enc } from './si-merge-helpers';
import { Cloud, Computer, settle } from './si-share-cloud';

const mapFolder = (m: Map<string, Uint8Array>): BackupFolder & Beside => ({ list: async () => [...m.keys()], read: async (n) => m.get(n) ?? null, write: async (n, b) => { m.set(n, b); }, remove: async (n) => { m.delete(n); } });

class Program {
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
async function two() {
  const cloud = new Cloud(), pcs = ['LAPTOP', 'DESKTOP-2'].map((n) => new Computer(cloud, n));
  pcs[0].put('P.chemsi', fixture()); settle(cloud);
  return { cloud, a: await new Program(pcs[0], 'A').open(), b: await new Program(pcs[1], 'B').open() };
}

describe('a shared project open in the app', () => {
  it('shows another person’s change after their AutoSave, before the project file is written', async () => {
    const { cloud, a, b } = await two(), file = await b.pc.stamp();
    expect(await a.live.hasNews()).toBe(false);
    await b.set(C, '82');
    expect((await b.live.sync())!.saved).toBe(false);
    expect([b.live.isWhole, await b.pc.stamp()]).toEqual([false, file]);
    settle(cloud);
    expect(await a.live.hasNews()).toBe(true);
    expect((await a.live.sync())!.brought.map((e) => e.by)).toEqual(['B']);
    expect([a.get(C), a.draws, a.counter.dirty, await a.live.hasNews()]).toEqual(['82', 1, false, false]);
  });

  it('writes the project file at a save, and by itself once changes have waited long enough', async () => {
    const { cloud, a, b } = await two();
    await b.set(C, '82');
    expect([(await b.live.save()).saved, b.live.isWhole]).toEqual([true, true]);
    await b.set(C2, '83');
    expect(b.live.isWhole).toBe(false);
    await b.live.sync();
    expect(b.live.isWhole).toBe(false);
    b.ms += WHOLE_EVERY;
    expect([(await b.live.sync())!.saved, b.live.isWhole]).toEqual([true, true]);
    settle(cloud); await a.live.sync();
    expect([a.get(C), a.get(C2)]).toEqual(['82', '83']);
  });

  it('waits while something is typed, and tries again without anything new', async () => {
    const { cloud, a, b } = await two();
    await b.set(C, '82'); await b.live.sync(); settle(cloud);
    a.isBusy = true;
    expect(await a.live.sync())!.toMatchObject({ isChanged: false, problems: [{ what: 'later' }] });
    expect([a.draws, await a.live.hasNews()]).toEqual([0, true]);
    a.isBusy = false;
    await a.live.sync();
    expect([a.get(C), a.draws, await a.live.hasNews()]).toEqual(['82', 1, false]);
  });

  it('is asked once about a change file that can’t be read, not at every look', async () => {
    const { a } = await two();
    a.pc.put('changes/x.chemchanges', enc('x'));
    expect(await a.live.hasNews()).toBe(true);
    expect((await a.live.sync())!.problems).toHaveLength(1);
    expect(await a.live.hasNews()).toBe(false);
  });

  it('goes on after a crash with what was typed, and what others changed meanwhile', async () => {
    const { cloud, a, b } = await two();
    await a.set(C, '71');
    await b.set(C2, '83'); await b.live.save(); settle(cloud);
    await a.again();
    expect([a.get(C), a.get(C2)]).toEqual(['71', '83']);
    expect((await a.live.save()).saved).toBe(true);
    settle(cloud); await b.live.sync();
    expect([b.get(C), b.get(C2)]).toEqual(['71', '83']);
  });

  it('says so when a file can’t be kept beside another with the same name in other capitals', async () => {
    const { cloud, a, b } = await two(), at = `${a.project.compound(C).folder}/spectra`;
    // (a computer where those are one file)
    const { exists } = a.disk; a.disk.exists = async (p) => (await exists.call(a.disk, p)) || [...a.disk.files.keys()].some((x) => x.toLowerCase() === p.toLowerCase());
    await a.folder.writeBytes(`${at}/NMR.pdf`, enc('mine')); await b.folder.writeBytes(`${at}/nmr.pdf`, enc('theirs'));
    await b.live.save(); settle(cloud);
    expect(await a.live.sync())!.toMatchObject({ isChanged: false, problems: [{ what: 'names', detail: `${at}/NMR.pdf and ${at}/nmr.pdf` }] });
    await a.folder.move(`${at}/NMR.pdf`, `${at}/NMR 2.pdf`);
    expect((await a.live.save()).problems).toEqual([]);
    expect([...a.disk.files.keys()].filter((p) => p.startsWith(at)).map((p) => p.slice(at.length + 1)).filter((n) => /nmr/i.test(n)).sort()).toEqual(['NMR 2.pdf', 'nmr.pdf']);
  });

  it('doesn’t write one of two new files over the other when their names differ only in capitals, and puts back what was', async () => {
    const { cloud, a, b } = await two(), at = `${a.project.compound(C).folder}/spectra`;
    const { exists } = a.disk; a.disk.exists = async (p) => (await exists.call(a.disk, p)) || [...a.disk.files.keys()].some((x) => x.toLowerCase() === p.toLowerCase());
    await b.folder.writeBytes(`${at}/NMR.pdf`, enc('one')); await b.folder.writeBytes(`${at}/nmr.pdf`, enc('two')); await b.set(C, '82');
    await b.live.save(); settle(cloud);
    const before = new Map(a.disk.files), names = [`${at}/NMR.pdf`, `${at}/nmr.pdf`], got = (await a.live.sync())!;
    expect(got).toMatchObject({ isChanged: false, problems: [{ what: 'names' }] });
    expect(names.every((n) => got.problems[0].detail!.includes(n))).toBe(true);
    const ours = (m: Map<string, Uint8Array>): [string, Uint8Array][] => [...m].filter(([p]) => !p.startsWith('build/')).sort(([x], [y]) => (x < y ? -1 : 1));
    expect(ours(a.disk.files)).toEqual(ours(before));
    // (once there is one of them, the rest comes in)
    await b.folder.move(`${at}/nmr.pdf`, `${at}/NMR 2.pdf`); await b.live.save(); settle(cloud);
    expect((await a.live.sync())!.problems).toEqual([]);
    expect([a.get(C), a.disk.files.has(`${at}/NMR.pdf`), a.disk.files.has(`${at}/NMR 2.pdf`)]).toEqual(['82', true, true]);
  });

  it('names a second version of the project by its file name', () => {
    expect(problemText({ what: 'other', where: '-LAPTOP' }, 'My SI.chemsi')).toContain('“My SI-LAPTOP.chemsi” belongs');
    expect(problemText({ what: 'newer', where: 'A 1 (LAPTOP).chemchanges' }, 'My SI.chemsi')).toContain('“A 1 (LAPTOP).chemchanges” was');
    expect(problemText({ what: 'other', where: '' }, 'My SI.chemsi')).toContain('My SI.chemsi is');
  });

  it('gives an old project one Spectra section when two people open it', async () => {
    const { cloud, a, b } = await two();
    for (const u of [a, b]) await u.project.ensureSpectraSection();
    for (let i = 0; i < 2; i++) for (const u of [a, b]) { await u.live.save(); settle(cloud); }
    for (const u of [a, b]) expect([u.project.sections.filter((s) => s.type === 'spectra').length, u.live.session.state.conflicts.filter((c) => c.state === 'open')]).toEqual([1, []]);
  });

  const formatIn = async (pc: Computer): Promise<unknown> => (JSON.parse(new TextDecoder().decode((await pc.project())!.files.get('project.json'))) as { format_version?: unknown }).format_version;
  it('marks a project file that a second person changed, so an older Chemweave opens it read-only, and nobody has made that change', async () => {
    const { cloud, a, b } = await two();
    await a.set(C, '71'); await a.live.save(); settle(cloud);
    expect(await formatIn(a.pc)).toBe(1);
    await b.set(C2, '83'); await b.live.save(); settle(cloud);
    expect(await formatIn(b.pc)).toBe(SHARED_FORMAT);
    const n = b.live.session.state.entries.length;
    await a.live.sync();
    expect(a.live.session.state.entries).toHaveLength(n);
    // (the working copy never has it, and it stays on the file)
    expect(JSON.parse((await a.disk.readText('project.json'))!)).toMatchObject({ format_version: 1 });
    await a.set(C, '72'); await a.live.save();
    expect([await formatIn(a.pc), a.live.session.state.entries.length]).toEqual([SHARED_FORMAT, n + 1]);
    // (as a program that knows of no shared projects has it)
    const old = new MemoryFolder('old'); old.files = new Map((await a.pc.project())!.files);
    expect((await SiProject.open(old)).readOnly).toBe(true);
    expect([(await new Program(b.pc, 'C').open()).project.readOnly]).toEqual([false]);
  });

  it('leaves a project file of a newer format alone', async () => {
    const { cloud, a, b } = await two(), files = new Map((await a.pc.project())!.files);
    files.set('project.json', enc(new TextDecoder().decode(files.get('project.json')).replace(/"format_version"\s*:\s*\d+/, `"format_version": ${SHARED_FORMAT + 1}`)));
    a.pc.put('P.chemsi', files); settle(cloud);
    await b.set(C, '82');
    expect(await b.live.save()).toMatchObject({ saved: false, problems: [{ what: 'newer', where: '' }] });
    expect(await formatIn(b.pc)).toBe(SHARED_FORMAT + 1);
    await expect(new Program(a.pc, 'C').open()).rejects.toThrow('newer version');
  });

  it('saves to another file with the history, and goes on there without the first one', async () => {
    const { cloud, a, b } = await two(), other = new Computer(new Cloud(), 'LAPTOP');
    await b.set(C2, '83'); await b.live.save(); settle(cloud); await a.live.sync();
    await a.set(C, '71');
    expect(await a.live.saveTo(other)).toBe(true);
    // (an older version was there, and what someone changed in it still waits beside it)
    const first = a.live, next = await LiveProject.open({ ...a.place(), store: other, folder: a.disk, changes: () => 0 }, { isThere: true });
    expect([next!.session.state.entries.map((e) => e.by).sort(), next!.isWhole, first.session.state.entries.length]).toEqual([['A', 'B'], true, 2]);
    settle(cloud); await b.live.sync();
    expect([b.get(C), b.get(C2)]).not.toContain('71');
  });

  it('undoes only what was changed here, and nothing over what someone else changed since', async () => {
    const { cloud, a, b } = await two(), j = a.folder as JournalFolder;
    await j.step('Yield', () => a.set(C, '71')); await a.live.sync(); settle(cloud); await b.live.sync();
    await b.set(C2, '83'); await b.live.sync(); settle(cloud); await a.live.sync();
    // (another compound's: nothing in the way)
    expect(await j.undo()).toBe('Yield'); await a.project.reload();
    expect([a.get(C) === '71', a.get(C2)]).toEqual([false, '83']);
    await j.step('Yield again', () => a.set(C, '72')); await a.live.sync(); settle(cloud); await b.live.sync();
    await b.set(C, '90'); await b.live.sync(); settle(cloud); await a.live.sync();
    expect(a.get(C)).toBe('90');
    await expect(j.undo()).rejects.toThrow('someone else');
    expect(a.get(C)).toBe('90');
  });

  it('puts others’ changes in with nothing else of the project changing between, and reads it again once', async () => {
    const p = await SiProject.create(new MemoryFolder('new'), 'New'), order: string[] = [];
    let go = (): void => {};
    const put = p.takeIn(async () => { order.push('in'); await new Promise<void>((r) => { go = r; }); order.push('done'); return true; });
    const add = p.addSection('text', 'Mine').then(() => order.push('added'));
    await new Promise((r) => setTimeout(r, 5)); go();
    expect(await put).toBe(true); await add;
    expect([order, p.sections.map((x) => x.name)]).toEqual([['in', 'done', 'added'], ['Mine']]);
    expect(await p.takeIn(async () => false)).toBe(false);
  });

  it('brings in others’ changes with AutoSave off, giving away nothing unsaved here', async () => {
    const { cloud, a, b } = await two();
    await b.set(C, '82'); await b.live.sync(); settle(cloud);
    let isUnsaved = false;
    expect((await a.live.look(() => isUnsaved))!.brought).toHaveLength(1);
    expect(a.get(C)).toBe('82');
    // (something changed here, just as it looks)
    await a.set(C2, '99'); await b.set(C, '83'); await b.live.sync(); settle(cloud);
    isUnsaved = true;
    expect(await a.live.look(() => isUnsaved)).toBeNull();
    settle(cloud); await b.live.sync();
    expect([b.get(C2) === '99', a.get(C)]).toEqual([false, '82']);
    // (Don't Save, chosen while an AutoSave is on its way)
    let asked = 0;
    expect(await a.live.sync(() => ++asked > 1)).toBeNull();
    settle(cloud); await b.live.sync();
    expect(b.get(C2) === '99').toBe(false);
  });

  it('writes the project file by itself only for one’s own changes, and that long after them', async () => {
    const { cloud, a, b } = await two(), file = await a.pc.stamp();
    a.ms += 3 * WHOLE_EVERY; b.ms += 3 * WHOLE_EVERY;
    await b.set(C, '82');
    expect(b.live.isDue).toBe(false);
    await b.live.sync(); settle(cloud);
    expect([a.live.isDue, (await a.live.sync())!.saved]).toEqual([false, false]);
    a.ms += 2 * WHOLE_EVERY;
    expect([a.live.isDue, a.live.isOwnWhole, await a.pc.stamp()]).toEqual([false, true, file]);
  });

  it('reads the project file only when it changed, and goes on when it can’t be read', async () => {
    const { cloud, a, b } = await two();
    let reads = 0;
    const { project } = a.pc;
    a.pc.project = async () => { reads++; return project.call(a.pc); };
    await a.set(C, '82'); await a.live.sync();
    expect(reads).toBe(0);
    await a.live.save();
    expect(reads).toBe(1);
    await a.live.save();
    expect(reads).toBe(1);
    settle(cloud); await b.live.save(); settle(cloud);
    await b.set(C, '83'); await b.live.save(); settle(cloud);
    a.pc.project = async () => { throw new Error('invalid zip data'); };
    await a.set(C2, '71');
    const got = await a.live.save();
    expect([got.saved, got.problems.map((x) => x.what)]).toEqual([false, ['damaged']]);
    settle(cloud); await b.live.sync();
    expect(b.get(C2)).toBe('71');
    a.pc.project = project;
    expect((await a.live.save()).saved).toBe(true);
  });

  it('doesn’t open over each other two files whose names differ only in capitals, on a disk that can’t tell them apart', async () => {
    const { cloud, a, b } = await two(), at = `${a.project.compound(C).folder}/spectra`;
    await a.folder.writeBytes(`${at}/NMR.pdf`, new Uint8Array([1])); await a.live.save();
    await b.folder.writeBytes(`${at}/nmr.pdf`, new Uint8Array([2])); await b.live.sync(); settle(cloud);
    const place = b.place(), folder = new MemoryFolder('copy');
    folder.exists = async (p) => [...folder.files.keys()].some((x) => x.toLowerCase() === p.toLowerCase());
    await expect(LiveProject.open({ ...place, folder })).rejects.toThrow('only in capital letters');
  });

  it('gives Save As a history of its own, so neither file’s changes go into the other', async () => {
    const { cloud, a } = await two();
    await a.set(C, '82'); await a.live.save(); settle(cloud);
    const there = new Computer(new Cloud(), 'LAPTOP');
    expect(await a.live.saveTo(there)).toBe(true);
    const [x, y] = [await a.pc.project(), await there.project()].map((p) => (JSON.parse(new TextDecoder().decode([...p!.files].find(([n]) => n.endsWith('chemweave-history.json'))![1])) as { id: string; entries: unknown[] }));
    expect([x.id === y.id, y.entries.length]).toEqual([false, x.entries.length]);
  });

  it('gives the Spectra section one ID wherever it is added', async () => {
    const p = await SiProject.create(new MemoryFolder('new'), 'New');
    expect((await p.ensureSpectraSection())!.id).toBe(SPECTRA_ID);
  });

  it('keeps each project file’s backups in one place, whatever way its path is written', () => {
    expect(backupKey('C:\\Work\\My SI.chemsi')).toBe(backupKey('c:/work/my si.chemsi'));
    expect(backupKey('/a/x.chemsi')).toMatch(/^[0-9a-f]{32}$/);
  });
});
