import { describe, expect, it } from 'vitest';
import { itemsOf, HISTORY_FILE, type Files } from '../src/si/merge/items';
import { withoutHistory } from '../src/si/merge/history';
import { isConflictCopy, KEEP_DAYS, newWho, Session, type Me } from '../src/si/share/session';
import { readChangeFile, writeChangeFile } from '../src/si/share/change-file';
import { fixture } from './si-merge-fixture';
import { C, C2, dec, dice, enc, Person, read, sameItems } from './si-merge-helpers';
import { Cloud, Computer, settle } from './si-share-cloud';

let opened = 0;
/** Someone at a computer, with the project open. */
class User {
  session!: Session; files!: Files; backups: Files[] = []; days = 0; isBusy = (): boolean => false;
  me: Me;
  constructor(readonly pc: Computer, readonly by: string) { this.me = { by, computer: pc.name, device: `id${pc.name}` }; }
  now = () => new Date(Date.UTC(2026, 0, 1 + this.days));
  async open(): Promise<this> {
    const got = await Session.open(this.pc, this.me, { who: newWho(this.pc.name, String(++opened)), now: this.now, backUp: async (f) => { this.backups.push(f); }, apply: async () => !this.isBusy() });
    this.session = got!.session; this.files = got!.got.files!;
    return this;
  }
  edit(f: (p: Person) => unknown): this { const p = Object.assign(Object.create(Person.prototype) as Person, { files: new Map(this.files) }); f(p); this.files = p.files; return this; }
  yield(id: string, v: string): this { return this.edit((p) => p.compound(id, (o) => { o.values.yield = { percent: v }; })); }
  async keep() { const got = await this.session.keep(this.files); this.files = got.files ?? this.files; return got; }
  async save() { const got = await this.session.save(this.files); this.files = got.files ?? this.files; return got; }
  percent(id: string): string { return read(this.files, id).values.yield?.percent; }
  get open_() { return this.session.state.conflicts.filter((c) => c.state === 'open'); }
}
async function two(base = fixture()) {
  const cloud = new Cloud(), one = new Computer(cloud, 'LAPTOP'), other = new Computer(cloud, 'DESKTOP-2');
  one.put('P.chemsi', base); settle(cloud);
  return { cloud, a: await new User(one, 'A').open(), b: await new User(other, 'B').open() };
}
const inFile = (pc: Computer): Files => pc.here.get('P.chemsi')!.value as Files;

describe('a shared SI project', () => {
  it('AutoSave takes what each changed to the other, without the project file', async () => {
    const { cloud, a, b } = await two(), was = inFile(a.pc);
    await a.yield(C, '71').keep(); await b.yield(C2, '82').keep();
    settle(cloud);
    expect((await a.keep()).brought.map((e) => e.by)).toEqual(['B']);
    await b.keep();
    for (const u of [a, b]) expect([u.percent(C), u.percent(C2)]).toEqual(['71', '82']);
    expect(inFile(a.pc)).toBe(was);
  });

  it('gives what the person had to the backup before others’ changes go in, and only then', async () => {
    const { cloud, a, b } = await two();
    await a.yield(C, '71').keep();
    expect(a.backups).toEqual([]);
    await b.yield(C2, '82').save(); settle(cloud);
    await a.yield(C, '72').save();
    expect(a.backups.map((f) => [read(f, C).values.yield.percent, read(f, C2).values.yield?.percent])).toEqual([['72', read(fixture(), C2).values.yield?.percent]]);
  });

  it('takes nothing in when the working copy can’t be kept or written now, and the next save undoes nothing', async () => {
    const { cloud, a, b } = await two();
    const got = await Session.open(a.pc, a.me, { who: newWho('LAPTOP', 'z'), backUp: async () => { if (full) throw new Error('disk full'); }, apply: async () => !busy });
    let full = true, busy = false;
    const s = got!.session, files = got!.got.files!;
    await b.yield(C2, '82').save(); settle(cloud);
    await expect(s.keep(files)).rejects.toThrow('disk full');
    full = false; busy = true;
    expect(await s.save(files)).toMatchObject({ saved: false, files: null, brought: [], problems: [{ what: 'later', where: '' }] });
    busy = false;
    const last = await s.save(files);
    expect([last.saved, read(last.files!, C2).values.yield.percent, s.state.entries.length]).toEqual([true, '82', 1]);
    settle(cloud);
  });

  it('one field changed by both: each keeps their own in front of them, and the project says so', async () => {
    const { cloud, a, b } = await two();
    await a.yield(C, '71').save(); await b.yield(C, '82').keep(); settle(cloud);
    await b.save(); settle(cloud); await a.keep();
    expect([a.percent(C), b.percent(C)]).toEqual(['71', '82']);
    expect(a.open_.length).toBe(1);
    expect(read(inFile(a.pc), C).values.yield.percent).toBe('71');
    // (it waits in the project file itself: someone who opens it from there alone has it too)
    a.pc.here.forEach((_, p) => { if (p !== 'P.chemsi') a.pc.here.delete(p); });
    const c = await new User(a.pc, 'C').open();
    expect(c.open_.length).toBe(1);
  });

  it('two who save at the same moment: the version the folder put aside is taken in and moved away', async () => {
    const { cloud, a, b } = await two();
    await a.yield(C, '71').save(); await b.yield(C2, '82').save();
    settle(cloud);
    expect(cloud.splits).toBe(1);
    await b.save(); settle(cloud); await a.keep();
    expect([a.percent(C), a.percent(C2)]).toEqual(['71', '82']);
    expect(await a.pc.copies()).toEqual([]);
    expect([...a.pc.here].filter(([p, x]) => p.startsWith('put away/') && x.value).length).toBe(1);
  });

  it('a version put over by another computer’s comes back from the change file, whoever saves next', async () => {
    const { cloud, a, b } = await two();
    await a.yield(C, '71').save(); settle(cloud);
    const before = inFile(b.pc);
    await a.yield(C2, '82').save(); settle(cloud);
    // the project file is put back to what it was, and A is not there any more
    b.pc.put('P.chemsi', before); settle(cloud);
    await b.save();
    expect(read(inFile(b.pc), C2).values.yield.percent).toBe('82');
  });

  it('starts again when the project file changes just before it is written', async () => {
    const { cloud, a, b } = await two();
    await b.yield(C2, '82').save();
    b.pc.syncAll();
    a.yield(C, '71'); a.pc.between = () => a.pc.sync('P.chemsi');
    expect((await a.save()).saved).toBe(true);
    settle(cloud);
    expect(cloud.splits).toBe(0);
    expect([read(inFile(b.pc), C).values.yield.percent, read(inFile(b.pc), C2).values.yield.percent]).toEqual(['71', '82']);
  });

  it('a change file or a spectrum that has not all arrived waits for the next time', async () => {
    const { cloud, a, b } = await two();
    a.edit((p) => p.files.set(p.path(C, 'compound.json').replace('compound.json', 'spectra/new.pdf'), enc('%PDF new'))); await a.keep(); a.pc.syncAll();
    const file = b.pc.due.find((p) => p.startsWith('changes/'))!, bytes = b.pc.due.find((p) => p.startsWith('files/'))!;
    b.pc.sync(file, true);
    expect((await b.keep()).problems).toEqual([{ what: 'later', where: file.slice(8) }]);
    b.pc.sync(file);
    const got = await b.keep();
    expect([got.brought.length, got.problems[0].what]).toEqual([0, 'later']);
    b.pc.sync(bytes);
    expect((await b.keep()).problems).toEqual([]);
    expect(dec([...b.files].find(([p]) => p.endsWith('/spectra/new.pdf'))![1])).toBe('%PDF new');
    settle(cloud);
  });

  it('a project file saved by a program that knows no history is one change of someone unknown', async () => {
    const { cloud, a, b } = await two();
    await a.yield(C, '71').save(); settle(cloud); await b.keep();
    // (it keeps nothing it doesn't know)
    const plain = withoutHistory(inFile(b.pc)), p = Object.assign(Object.create(Person.prototype) as Person, { files: new Map(plain) });
    p.compound(C2, (o) => { o.values.yield = { percent: '82' }; });
    b.pc.put('P.chemsi', p.files); settle(cloud);
    a.edit((x) => x.compound(C, (o) => { o.values.name = { text: 'New name' }; }));
    expect((await a.save()).saved).toBe(true); settle(cloud); await b.keep();
    for (const u of [a, b]) expect([u.percent(C), u.percent(C2), read(u.files, C).values.name.text]).toEqual(['71', '82', 'New name']);
    expect(inFile(b.pc).has(HISTORY_FILE)).toBe(true);
  });

  it('is never saved over another project that has its name now', async () => {
    const { a } = await two();
    const other = new Map([...fixture()].map(([p, b]) => [p.replace(/\b([sc]k?|gp|t)-[0-9a-f]{4}/g, '$1-ffff'), /\.(json|txt)$/.test(p) ? enc(dec(b).replace(/\b([sc]k?|gp|t)-[0-9a-f]{4}/g, '$1-ffff')) : b]));
    a.pc.put('P.chemsi', other);
    const got = await a.yield(C, '71').save();
    expect([got.saved, got.problems[0].what]).toEqual([false, 'other']);
    expect(inFile(a.pc)).toBe(other);
    // (and what was typed is in the change file)
    const f = readChangeFile((await a.pc.readChange(a.session.ownFile))!);
    expect(typeof f === 'object' && f.entries.length).toBe(1);
  });

  it('a damaged project file is not written over', async () => {
    const { a } = await two();
    await a.yield(C, '71').save();
    const bad = new Map(inFile(a.pc)).set(HISTORY_FILE, enc('{"version": 1'));
    a.pc.put('P.chemsi', bad);
    expect((await a.yield(C, '72').save())).toMatchObject({ saved: false, problems: [{ what: 'damaged', where: '' }] });
    expect(inFile(a.pc)).toBe(bad);
  });

  it('a change stays in the change file for a while after it is saved, then goes', async () => {
    const { cloud, a } = await two();
    await a.yield(C, '71').save();
    const has = async () => { const b = await a.pc.readChange(a.session.ownFile), f = b && readChangeFile(b); return f && typeof f === 'object' ? f.entries.length : 0; };
    a.days = KEEP_DAYS - 1; await a.save(); expect(await has()).toBe(1);
    a.days = KEEP_DAYS + 1; await a.save(); expect(await has()).toBe(0);
    settle(cloud);
  });

  it('a change made long ago but only saved now is not taken out of the change file at once', async () => {
    const { a } = await two();
    await a.yield(C, '71').keep();
    a.days = 60; await a.save();
    const f = readChangeFile((await a.pc.readChange(a.session.ownFile))!);
    expect(typeof f === 'object' && f.entries.length).toBe(1);
  });

  it('leaves no change file behind for someone who works alone, but does once two have', async () => {
    const { cloud, a, b } = await two();
    await a.yield(C, '71').save(); await a.session.close();
    expect(await a.pc.changeFiles()).toEqual([]);
    settle(cloud); await b.yield(C2, '82').save(); await b.session.close();
    expect((await b.pc.changeFiles()).length).toBe(1);
  });

  it('two windows on one computer do not write over each other’s changes', async () => {
    const { a } = await two(), again = await new User(a.pc, 'A').open();
    await a.yield(C, '71').keep(); await again.yield(C2, '82').keep(); await a.keep();
    expect([a.percent(C), a.percent(C2)]).toEqual(['71', '82']);
  });

  it('knows a second version made by the folder from a copy someone named', () => {
    const who = [newWho('Desktop-2', 'x1'), newWho('LAPTOP', 'y')];
    for (const s of ['-DESKTOP-2', '-LAPTOP', '-LAPTOP-2', ' (A’s conflicted copy 2026-01-01)']) expect(isConflictCopy(s, who), s).toBe(true);
    for (const s of ['-v2', '-final', ' (2)', '-OTHERPC', '2', ' - Copy']) expect(isConflictCopy(s, who), s).toBe(false);
  });

  it('a change file that was changed on the way is not read', () => {
    const b = writeChangeFile({ history: 'h', by: 'A', computer: 'X', start: null, done: new Map(), entries: [] });
    expect(readChangeFile(b)).toMatchObject({ history: 'h', entries: [] });
    expect(readChangeFile(b.slice(0, -1))).toBe('partly');
    b[80] ^= 1;
    expect(readChangeFile(b)).toBe('partly');
  });
});

// Anything in any order, and at the end everything anyone changed is in the project file.
//   SI_SHARE_RUNS=200 SI_SHARE_FROM=1000 npx vitest run tests/si-share-session
const RUNS = Number(process.env.SI_SHARE_RUNS ?? 25), FROM = Number(process.env.SI_SHARE_FROM ?? 0);
describe('three computers and a folder that synchronizes as it likes', () => {
  for (let seed = FROM; seed < FROM + RUNS; seed++) it(`run ${seed}`, async () => {
    const r = dice(seed), pick = <X>(l: readonly X[]): X => l[Math.floor(r() * l.length)];
    const cloud = new Cloud(), pcs = ['LAPTOP', 'DESKTOP-2', 'OFFICE'].map((n) => new Computer(cloud, n)), users = pcs.map((pc, i) => new User(pc, 'ABC'[i]));
    pcs[0].put('P.chemsi', fixture()); settle(cloud);
    for (const u of users) { u.isBusy = () => r() < 0.1; await u.open(); }
    const made = new Set<string>(), typed = new Map<string, string>();
    const note = (u: User): void => { for (const e of u.session.state.entries) made.add(e.id); };
    let n = 0;
    for (let i = 0; i < 40; i++) {
      const u = pick(users), act = r();
      if (act < 0.3) { const v = `w${++n}w`, id = pick([C, C2]), f = pick(['yield', 'name', 'pdf']); typed.set(v, f); u.edit((p) => { if (f === 'pdf') p.files.set(p.path(id, 'compound.json').replace('compound.json', `spectra/${v}.pdf`), enc(v)); else p.compound(id, (o) => { o.values[f] = f === 'yield' ? { percent: v } : { text: v }; }); }); }
      else if (act < 0.5) { await u.keep(); note(u); }
      else if (act < 0.62) { await u.save(); note(u); }
      else if (act < 0.68) { await u.save(); note(u); await u.session.close(); u.days += pick([0, 1, 20]); await u.open(); }
      else if (u.pc.due.length) u.pc.sync(pick(u.pc.due), r() < 0.15);
    }
    for (const u of users) { u.isBusy = () => false; await u.keep(); note(u); }
    for (let i = 0; i < 4; i++) for (const u of users) { settle(cloud); const got = await u.save(); note(u); if (i === 3) expect([got.saved, got.problems, got.missing]).toEqual([true, [], []]); }
    settle(cloud);
    const last = await new User(pcs[1], 'D').open(), all = last.session.state;
    expect([...made].filter((id) => !all.entries.some((e) => e.id === id))).toEqual([]);
    const now = itemsOf(inFile(pcs[0])).items;
    for (const u of users) { sameItems(u.session.state.items, now); expect(u.open_.map((c) => c.id).sort()).toEqual(last.open_.map((c) => c.id).sort()); }
    for (const [v, f] of typed) if (f === 'pdf') expect([...inFile(pcs[2]).keys()].some((p) => p.endsWith(`/spectra/${v}.pdf`)), v).toBe(true);
    for (const pc of pcs) expect(await pc.copies()).toEqual([]);
  });
});
