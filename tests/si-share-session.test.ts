import { describe, expect, it } from 'vitest';
import { hashOf, itemsOf, HISTORY_FILE, type Files } from '../src/si/merge/items';
import { addEntries, newHistory, openHistory, record, withoutHistory } from '../src/si/merge/history';
import { lowered, isConflictCopy, KEEP_DAYS, newWho, notAProject, Session, type Me } from '../src/si/share/session';
import { madeFrom, openFrom, readChangeFile, startOf, writeChangeFile } from '../src/si/share/change-file';
import { fixture } from './si-merge-fixture';
import { C, C2, dec, dice, enc, Person, read, sameItems } from './si-merge-helpers';
import { Cloud, Computer, settle } from './si-share-cloud';

const readHistoryId = (f: Files): string => (JSON.parse(dec(f.get(HISTORY_FILE)!)) as { id: string }).id;
let opened = 0;
/** Someone at a computer, with the project open. */
class User {
  session!: Session; files!: Files; backups: Files[] = []; days = 0; isBusy = (): boolean => false; full?: () => unknown; slow?: () => Promise<unknown>;
  me: Me;
  constructor(readonly pc: Computer, readonly by: string) { this.me = { by, computer: pc.name, device: `id${pc.name}` }; }
  now = () => new Date(Date.UTC(2026, 0, 1 + this.days));
  async open(): Promise<this> {
    const got = await Session.open(this.pc, { read: async () => this.files, backUp: async (f) => { await this.full?.(); this.backups.push(f); }, apply: async (f) => { await this.slow?.(); if (this.isBusy()) return false; this.files = f; return true; } }, this.me, { who: newWho(this.pc.name, String(++opened).padEnd(40, 'x')), now: this.now });
    this.session = got!.session; this.files = got!.files;
    return this;
  }
  edit(f: (p: Person) => unknown): this { const p = Object.assign(Object.create(Person.prototype) as Person, { files: new Map(this.files) }); f(p); this.files = p.files; return this; }
  yield(id: string, v: string): this { return this.edit((p) => p.compound(id, (o) => { o.values.yield = { percent: v }; })); }
  keep() { return this.session.keep(); }
  save() { return this.session.save(); }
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
    await b.yield(C2, '82').save(); settle(cloud);
    a.full = () => { throw new Error('disk full'); };
    await expect(a.keep()).rejects.toThrow('disk full');
    a.full = undefined; a.isBusy = () => true;
    expect(await a.save()).toMatchObject({ saved: false, isChanged: false, brought: [], problems: [{ what: 'later', where: '' }] });
    a.isBusy = () => false;
    expect([(await a.save()).saved, a.percent(C2), a.session.state.entries.length]).toEqual([true, '82', 1]);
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
    const file = b.pc.due.find((p) => p.startsWith('changes/'))!, bytes = b.pc.due.filter((p) => p.startsWith('files/'));
    b.pc.sync(file, true);
    expect((await b.keep()).problems).toEqual([{ what: 'later', where: file.slice(8) }]);
    b.pc.sync(file);
    const got = await b.keep();
    expect([got.brought.length, got.problems[0].what]).toEqual([0, 'later']);
    for (const p of bytes) b.pc.sync(p);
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

  it('two save at once and one of them never comes back: what they saved is taken in', async () => {
    const { cloud, a, b } = await two();
    await a.yield(C, '71').save(); await b.yield(C2, '82').save(); b.pc.syncAll(); settle(cloud);
    // (their change file is lost, too: only the version the folder put aside has it, of a computer not heard of before)
    for (const { name } of await b.pc.changeFiles()) if (name.includes('LAPTOP')) await b.pc.removeChange(name);
    expect(await b.pc.copies()).toEqual(['-LAPTOP']);
    await b.save();
    expect([b.percent(C), b.percent(C2), await b.pc.copies()]).toEqual(['71', '82', []]);
  });

  it('a version put aside stays there while the working copy can’t take it in', async () => {
    const { cloud, a, b } = await two();
    await a.yield(C, '71').save(); await b.yield(C2, '82').save(); b.pc.syncAll(); settle(cloud);
    for (const { name } of await b.pc.changeFiles()) if (name.includes('LAPTOP')) await b.pc.removeChange(name);
    b.isBusy = () => true;
    expect((await b.save()).saved).toBe(false);
    expect(await b.pc.copies()).toEqual(['-LAPTOP']);
    b.isBusy = () => false; await b.save();
    expect(b.percent(C)).toBe('71');
  });

  it('two saves at once wait for each other, so neither takes back what a colleague changed', async () => {
    const { cloud, a, b } = await two();
    await b.yield(C2, '82').save(); settle(cloud);
    a.slow = () => new Promise((f) => setTimeout(f, 5)); a.yield(C, '71');
    await Promise.all([a.keep(), a.keep(), a.save()]);
    expect([a.percent(C), a.percent(C2), a.open_.length]).toEqual(['71', '82', 0]);
    settle(cloud);
  });

  it('the value that was in the project file first stays when a save has to start again', async () => {
    for (const names of [['DESK', 'LAPTOP'], ['LAPTOP', 'DESK']]) {
      const cloud = new Cloud(), [one, other] = names.map((n) => new Computer(cloud, n));
      one.put('P.chemsi', fixture()); settle(cloud);
      const a = await new User(one, 'A').open(), b = await new User(other, 'B').open();
      await a.yield(C, '71').save(); one.syncAll();
      b.yield(C, '82'); other.between = () => other.sync('P.chemsi');
      expect((await b.save()).saved).toBe(true);
      expect(read(inFile(other), C).values.yield.percent, names[0]).toBe('71');
    }
  });

  it('a project with nothing in it is another project, not everything deleted', async () => {
    const { a } = await two(), empty: Files = new Map([['project.json', enc('{\n  "title": "New",\n  "section_tree": []\n}\n')]]);
    a.pc.put('P.chemsi', empty);
    expect(await a.save()).toMatchObject({ saved: false, problems: [{ what: 'other', where: '' }] });
    expect(inFile(a.pc)).toBe(empty);
    expect(a.percent(C)).toBeTruthy();
  });

  it('someone who opens the project after its history was lost goes on with the same one', async () => {
    const { cloud, a, b } = await two();
    await a.yield(C, '71').save(); settle(cloud);
    b.pc.put('P.chemsi', withoutHistory(inFile(b.pc))); settle(cloud);
    const c = await new User(b.pc, 'C').open();
    await c.yield(C2, '82').keep(); settle(cloud);
    await a.save(); settle(cloud);
    expect((await a.keep()).problems).toEqual([]);
    expect([a.percent(C), a.percent(C2), a.open_.length]).toEqual(['71', '82', 0]);
    expect((await c.save()).saved).toBe(true);
  });

  it('a change made after one by another program is never left waiting for it', async () => {
    const { cloud, a, b } = await two();
    await a.yield(C, '71').save(); settle(cloud);
    const other = (v: string): void => { const p = Object.assign(Object.create(Person.prototype) as Person, { files: new Map(inFile(b.pc)) }); p.compound(C, (o) => { o.values.name = { text: v }; }); b.pc.put('P.chemsi', p.files); };
    other('One');
    const c = await new User(b.pc, 'C').open();
    await c.yield(C2, '82').keep();
    other('Two'); settle(cloud);
    expect(await a.save()).toMatchObject({ saved: true, problems: [] });
    expect(a.percent(C2)).toBe('82');
  });

  it('a file in the Changes folder that can’t be read stops nobody', async () => {
    const { a } = await two(), read = a.pc.readChange.bind(a.pc);
    await a.pc.writeChange('x.chemchanges', enc('not one'));
    a.pc.readChange = async (n) => { if (n.startsWith('x')) throw new Error('locked'); return read(n); };
    expect(await a.yield(C, '71').save()).toMatchObject({ saved: true, problems: [{ what: 'later', where: 'x.chemchanges' }] });
  });

  it('two entries by one name: said, and neither replaces the other', async () => {
    const { cloud, a, b } = await two();
    await a.yield(C, '71').keep(); settle(cloud);
    const f = readChangeFile((await b.pc.readChange(a.session.ownFile))!);
    if (typeof f === 'string') throw new Error(f);
    const text = JSON.stringify(f.entries).replace(/71/g, '99');
    await b.pc.writeChange('forged.chemchanges', writeChangeFile({ ...f, entries: JSON.parse(text) }));
    await a.yield(C2, '82').keep(); settle(cloud);
    const got = await b.keep();
    expect([b.percent(C), b.percent(C2)]).toEqual(['71', '82']);
    expect(got.problems).toEqual([expect.objectContaining({ what: 'same-entry', where: 'forged.chemchanges' })]);
  });

  it('a computer clears its own old change files and their pictures, and never what another still names', async () => {
    const { cloud, a, b } = await two();
    a.edit((p) => p.files.set(p.path(C, 'compound.json').replace('compound.json', 'spectra/new.pdf'), enc('%PDF new'))); await a.save(); settle(cloud);
    await b.yield(C2, '82').save(); settle(cloud);
    const again = await new User(a.pc, 'A').open(); again.days = 1;
    await again.yield(C, '72').save();
    expect((await a.pc.changeFiles()).length).toBe(3);
    again.days = KEEP_DAYS + 2; await again.save(); await again.save();
    expect((await a.pc.changeFiles()).map((f) => f.name)).toEqual([b.session.ownFile]);
    // (how the project started is still named by the other's)
    expect([...a.pc.here].filter(([p, x]) => p.startsWith('files/') && x.value).length).toBe(1);
  });

  it('an old change file of this computer stays while it says something else by the name of a known change', async () => {
    const { a } = await two();
    await a.yield(C, '71').save();
    const name = a.session.ownFile, f = readChangeFile((await a.pc.readChange(name))!);
    if (typeof f === 'string') throw new Error(f);
    await a.pc.writeChange(name, writeChangeFile({ ...f, entries: JSON.parse(JSON.stringify(f.entries).replace(/71/g, '99')) }));
    const again = await new User(a.pc, 'A').open(); again.days = KEEP_DAYS + 2;
    await again.save(); await again.save();
    expect((await a.pc.changeFiles()).map((x) => x.name)).toContain(name);
    expect(again.percent(C)).toBe('71');
  });

  it('a long computer’s name and a long random part still make an ID that can be saved', async () => {
    const pc = new Computer(new Cloud(), 'A very long name for a computer in an office'); pc.put('P.chemsi', fixture());
    const u = new User(pc, 'A'); opened = 1; await u.open();
    expect(newWho(pc.name, '123e4567-e89b-12d3-a456-426614174000').length).toBeLessThanOrEqual(64);
    expect((await u.yield(C, '71').save()).saved).toBe(true);
  });

  it('two windows on one computer do not write over each other’s changes', async () => {
    const { a } = await two(), again = await new User(a.pc, 'A').open();
    await a.yield(C, '71').keep(); await again.yield(C2, '82').keep(); await a.keep();
    expect([a.percent(C), a.percent(C2)]).toEqual(['71', '82']);
  });

  it('knows a second version made by the folder from a copy someone named', () => {
    const who = [newWho('Desktop-2', 'x1'), newWho('LAPTOP', 'y')];
    for (const s of ['-DESKTOP-2', '-LAPTOP', '-LAPTOP-2', ' (A’s conflicted copy 2026-01-01)', ' (Jo (Lab)’s conflicted copy 2026-01-01)']) expect(isConflictCopy(s, who), s).toBe(true);
    for (const s of ['-v2', '-final', ' (2)', '-OTHERPC', '2', ' - Copy']) expect(isConflictCopy(s, who), s).toBe(false);
  });

  /** The project saved by a program that knows no history. */
  const plain = (files: Files, f: (p: Person) => unknown): Files => { const p = Object.assign(Object.create(Person.prototype) as Person, { files: new Map(withoutHistory(files)) }); f(p); return p.files; };
  const set = (p: Person, id: string, v: string): void => p.compound(id, (o) => { o.values.yield = { percent: v }; }) as void;
  const pdf = (u: User, name: string, text = `%PDF ${name}`): User => u.edit((p) => p.files.set(p.path(C, 'compound.json').replace('compound.json', `spectra/${name}.pdf`), enc(text)));
  const hasPdf = (f: Files, name: string): boolean => [...f.keys()].some((p) => p.endsWith(`/spectra/${name}.pdf`));

  it('two who open it for the first time from different versions end up with one history and everyone’s changes', async () => {
    for (const both of [false, true]) {
      const cloud = new Cloud(), one = new Computer(cloud, 'LAPTOP'), other = new Computer(cloud, 'DESKTOP-2');
      one.put('P.chemsi', fixture()); settle(cloud);
      one.put('P.chemsi', plain(fixture(), (p) => p.compound(C, (o) => { o.values.name = { text: 'Newer' }; })));
      const a = await new User(one, 'A').open(), b = await new User(other, 'B').open();
      await b.yield(C2, '82').keep(); await a.yield(C, '71').save();
      if (both) { a.pc.syncAll(); await b.save(); }
      settle(cloud);
      expect(await b.save()).toMatchObject({ saved: true });
      settle(cloud); await a.keep();
      for (const u of [a, b]) expect([u.percent(C), u.percent(C2), read(u.files, C).values.name.text, u.open_.length]).toEqual(['71', '82', 'Newer', 0]);
      const f = readChangeFile((await a.pc.readChange(b.session.ownFile))!);
      expect(typeof f === 'object' && f.history).toBe(a.session.state.entries.length ? readHistoryId(inFile(a.pc)) : '');
    }
  });

  it('someone whose first changes had only been sent goes on with the history that reached the project file', async () => {
    const { cloud, a, b } = await two();
    await a.yield(C, '71').keep();
    b.pc.put('P.chemsi', plain(inFile(b.pc), (p) => set(p, C2, '82')));
    const c = await new User(b.pc, 'C').open();
    await c.edit((p) => p.compound(C, (o) => { o.values.name = { text: 'New' }; })).save(); settle(cloud);
    expect((await a.save()).saved).toBe(true); settle(cloud); await c.keep();
    for (const u of [a, c]) expect([u.percent(C), u.percent(C2), read(u.files, C).values.name.text]).toEqual(['71', '82', 'New']);
  });

  it('both changed one field before their histories met: both values stay, and it says so', async () => {
    const { cloud, a, b } = await two();
    b.pc.put('P.chemsi', plain(inFile(b.pc), (p) => set(p, C2, '82')));
    const c = await new User(b.pc, 'C').open();
    await a.yield(C, '71').keep(); await c.yield(C, '60').save(); settle(cloud);
    await a.save();
    expect([a.percent(C), read(inFile(a.pc), C).values.yield.percent, a.open_.length]).toEqual(['71', '60', 1]);
  });

  for (const computer of ['LAPTOP', 'The-Computer-With-A-Very-Long-Name-Upstairs']) it(`someone goes back to a history they were in before, and changed something else there: ${computer.slice(0, 12)}`, async () => {
    const cloud = new Cloud(), pc = new Computer(cloud, computer); pc.put('P.chemsi', fixture());
    const a = await new User(pc, 'A').open(), far = new Computer(new Cloud(), 'OFFICE');
    far.put('P.chemsi', plain(fixture(), (p) => p.compound(C, (o) => { o.values.name = { text: 'New' }; })));
    const c = await new User(far, 'C').open(); await c.edit((p) => p.compound(C2, (o) => { o.values.name = { text: 'Other' }; })).save();
    await a.yield(C, '71').save();
    const first = inFile(a.pc), name = a.session.ownFile;
    a.pc.put('P.chemsi', inFile(far));
    expect(await a.yield(C2, '82').save()).toMatchObject({ saved: true, problems: [] });
    a.pc.put('P.chemsi', first);
    // (and to one after that)
    for (const files of [null, inFile(far), first]) {
      if (files) a.pc.put('P.chemsi', files);
      expect(await a.save()).toMatchObject({ saved: true, problems: [] });
      const all = await new User(a.pc, 'D').open();
      for (const u of [a, all]) expect([u.percent(C), u.percent(C2), read(u.files, C2).values.name.text]).toEqual(['71', '82', 'Other']);
      expect([a.session.ownFile, a.session.who.length <= 64]).toEqual([name, true]);
    }
  });

  it('a conflict that is open when their histories meet still waits after it', async () => {
    const { cloud, a, b } = await two();
    await a.yield(C, '71').keep(); await b.yield(C, '60').keep(); settle(cloud); await a.keep();
    expect(a.open_.length).toBe(1);
    for (const { name } of await b.pc.changeFiles()) await b.pc.removeChange(name);
    b.pc.put('P.chemsi', plain(inFile(b.pc), (p) => set(p, C2, '82')));
    await (await new User(b.pc, 'C').open()).edit((p) => p.compound(C, (o) => { o.values.name = { text: 'New' }; })).save(); settle(cloud);
    expect((await a.save()).saved).toBe(true);
    expect([a.percent(C), a.percent(C2), read(a.files, C).values.name.text]).toEqual(['71', '82', 'New']);
    expect(a.open_.length).toBe(1);
    const c = a.open_[0], shared = read(inFile(a.pc), C).values.yield.percent;
    expect(new Set([shared, JSON.stringify(c.other).includes('60') ? '60' : '71'])).toEqual(new Set(['60', '71']));
  });

  it('a conflict stays open whichever of its sides the other history starts with', async () => {
    for (const start of ['71', '60', '50']) for (const other of [false, true]) {
      const { cloud, a, b } = await two();
      await a.yield(C, '71').keep(); await b.yield(C, '60').keep(); settle(cloud); await a.keep();
      if (other) a.edit((p) => p.compound(C2, (o) => { o.values.name = { text: 'Mine' }; }));
      for (const { name } of await b.pc.changeFiles()) await b.pc.removeChange(name);
      b.pc.put('P.chemsi', plain(inFile(b.pc), (p) => set(p, C, start)));
      await (await new User(b.pc, 'C').open()).edit((p) => p.compound(C, (o) => { o.values.name = { text: 'New' }; })).save(); settle(cloud);
      expect(await a.save(), `${start} ${other}`).toMatchObject({ saved: true, problems: [] });
      expect([a.percent(C), read(a.files, C).values.name.text, a.open_.length], `${start} ${other}`).toEqual(['71', 'New', start === '50' ? 2 : 1]);
      // (a third value, that the other program put there, waits too)
      expect(new Set([read(inFile(a.pc), C).values.yield.percent, ...a.open_.map((c) => JSON.parse(c.other!).yield.percent)]), `${start} ${other}`).toEqual(new Set(['60', '71', ...(start === '50' ? ['50'] : [])]));
    }
  });

  it('reads a file a person named like the project, and that is no version of it, once a minute at most', async () => {
    const { cloud, a } = await two();
    // (a copy of another project, kept beside this one under a name of this one's kind)
    a.pc.put('P-v2.chemsi', plain(fixture(), (p) => set(p, C2, '82'))); settle(cloud);
    const was = a.pc.readCopy.bind(a.pc);
    let reads = 0;
    a.pc.readCopy = async (n: string) => { reads++; return was(n); };
    await a.yield(C, '71').save();
    await a.yield(C, '72').save();
    expect(reads).toBe(1);
    // (read again later, since the folder may put another file there under that name)
    a.days += 1;
    await a.yield(C, '73').save();
    expect(reads).toBe(2);
  });

  it('reads the project file again while a disk that keeps times in steps could be hiding a save', async () => {
    const { cloud, a, b } = await two();
    // (stamps as the desktop app gives them: the file's time in nanoseconds, then its length)
    const was = a.pc.stamp.bind(a.pc), at = a.now().getTime() * 1e6, step = (s: string | null) => (s === null ? null : `${at}:${s}`);
    a.pc.stamp = async () => step(await was());
    let reads = 0;
    const read = a.pc.project.bind(a.pc);
    a.pc.project = async () => { reads++; const got = await read(); return got && { ...got, stamp: step(got.stamp)! }; };
    await a.keep();
    await a.keep();
    // (the file was read in the step its own time is in: another save could fall in that step, so it is read again)
    expect(reads).toBe(2);
    await b.yield(C2, '82').save(); settle(cloud);
    await a.keep();
    expect([reads, a.percent(C2)]).toEqual([3, '82']);
    // (once the step is over, the next look reads it a last time, and a stamp that has not changed is believed from then on)
    a.days += 1;
    await a.keep();
    await a.keep();
    expect(reads).toBe(4);
  });

  it('takes in a save to the project file that a disk whose times go in steps could have hidden', async () => {
    const { cloud, a, b } = await two();
    // (a disk that gives both saves one stamp: the same step, and the same length)
    const at = a.now().getTime() * 1e6, same = (s: string | null): string | null => (s === null ? null : `${at}:1`);
    const stamp = a.pc.stamp.bind(a.pc), project = a.pc.project.bind(a.pc);
    a.pc.stamp = async () => same(await stamp());
    a.pc.project = async () => { const got = await project(); return got && { ...got, stamp: same(got.stamp)! }; };
    const only = async (): Promise<void> => { for (const { name } of await b.pc.changeFiles()) await b.pc.removeChange(name); settle(cloud); };
    await b.yield(C2, '82').save(); await only();
    await a.keep();
    expect(a.percent(C2)).toBe('82');
    await b.yield(C2, '83').save(); await only();
    await a.keep();
    expect(a.percent(C2)).toBe('83');
  });

  it('takes in a save made in the step the project file was read in, however long after it is looked for', async () => {
    const cloud = new Cloud(), one = new Computer(cloud, 'LAPTOP'), other = new Computer(cloud, 'DESKTOP-2');
    one.put('P.chemsi', fixture()); settle(cloud);
    // (a clock in milliseconds: the look comes a poll after the read, not in the same moment)
    let ms = 0;
    const a = new User(one, 'A');
    a.now = () => new Date(Date.UTC(2026, 0, 1) + ms);
    await a.open();
    const b = await new User(other, 'B').open();
    // (a disk that keeps file times in steps of 2 seconds: both of B's saves are stamped with one step)
    const step = `${Date.UTC(2026, 0, 1) * 1e6}:1`, same = (x: string | null): string | null => (x === null ? null : step);
    const stamp = a.pc.stamp.bind(a.pc), project = a.pc.project.bind(a.pc);
    a.pc.stamp = async () => same(await stamp());
    a.pc.project = async () => { const got = await project(); return got && { ...got, stamp: same(got.stamp)! }; };
    // (only the project file carries them: B's change file is taken away after each save)
    const only = async (): Promise<void> => { for (const { name } of await b.pc.changeFiles()) await b.pc.removeChange(name); settle(cloud); };
    await b.yield(C2, '82').save(); await only();
    ms = 100;
    await a.keep();
    expect(a.percent(C2)).toBe('82');
    // (saved again within the step the read fell in, and looked for a poll later: the stamp says nothing
    // about that step, so what was read now is what settles it)
    await b.yield(C2, '83').save(); await only();
    ms = 6100;
    await a.keep();
    expect(a.percent(C2)).toBe('83');
  });

  it('takes in a save made in the step this one wrote the project file in', async () => {
    const cloud = new Cloud(), one = new Computer(cloud, 'LAPTOP'), other = new Computer(cloud, 'DESKTOP-2');
    one.put('P.chemsi', fixture()); settle(cloud);
    let ms = 0;
    const a = new User(one, 'A');
    a.now = () => new Date(Date.UTC(2026, 0, 1) + ms);
    await a.open();
    const b = await new User(other, 'B').open();
    const step = `${Date.UTC(2026, 0, 1) * 1e6}:1`, same = (x: string | null): string | null => (x === null ? null : step);
    const stamp = a.pc.stamp.bind(a.pc), project = a.pc.project.bind(a.pc);
    a.pc.stamp = async () => same(await stamp());
    a.pc.project = async () => { const got = await project(); return got && { ...got, stamp: same(got.stamp)! }; };
    const only = async (): Promise<void> => { for (const { name } of await b.pc.changeFiles()) await b.pc.removeChange(name); settle(cloud); };
    // (this one writes the project file, and the other saves within the step that write's time is in)
    await a.yield(C, '71').save(); settle(cloud);
    await b.yield(C2, '82').save(); await only();
    ms = 6100;
    await a.keep();
    expect(a.percent(C2)).toBe('82');
  });

  it('asks again about a change file it could not read only while the step it tried in is on', async () => {
    const cloud = new Cloud(), one = new Computer(cloud, 'LAPTOP'), other = new Computer(cloud, 'DESKTOP-2');
    one.put('P.chemsi', fixture()); settle(cloud);
    let ms = 0;
    const a = new User(one, 'A');
    a.now = () => new Date(Date.UTC(2026, 0, 1) + ms);
    await a.open();
    const b = await new User(other, 'B').open();
    // (stamps as the desktop app gives them: the file's time in nanoseconds, then its length)
    const at = Date.UTC(2026, 0, 1) * 1e6, files = a.pc.changeFiles.bind(a.pc);
    a.pc.changeFiles = async () => (await files()).map((f) => ({ ...f, stamp: `${at}:1` }));
    await b.yield(C2, '82').keep(); settle(cloud);
    // (half written, or damaged: it can't be read, and is said so)
    a.pc.readChange = async () => new Uint8Array([1, 2, 3]);
    // (the look comes a poll after it was written, so the step its time is in is over by then)
    ms = 6100;
    expect((await a.keep())?.problems.map((p) => p.where && p.what)).toContain('later');
    // (its stamp has not changed since it was tried: there is no news in it to look for again and again)
    expect(await a.session.isCurrent()).toBe(true);
  });

  it('is no surer of a project file it could not read than it was before it tried', async () => {
    const cloud = new Cloud(), one = new Computer(cloud, 'LAPTOP'), other = new Computer(cloud, 'DESKTOP-2');
    one.put('P.chemsi', fixture()); settle(cloud);
    let ms = 0;
    const a = new User(one, 'A');
    a.now = () => new Date(Date.UTC(2026, 0, 1) + ms);
    await a.open();
    const b = await new User(other, 'B').open();
    // (a disk that keeps file times in steps of 2 seconds: both of B's saves are stamped with one step)
    const step = `${Date.UTC(2026, 0, 1) * 1e6}:1`, same = (x: string | null): string | null => (x === null ? null : step);
    const stamp = a.pc.stamp.bind(a.pc), project = a.pc.project.bind(a.pc);
    const asIs = async () => { const got = await project(); return got && { ...got, stamp: same(got.stamp)! }; };
    a.pc.stamp = async () => same(await stamp());
    a.pc.project = asIs;
    const only = async (): Promise<void> => { for (const { name } of await b.pc.changeFiles()) await b.pc.removeChange(name); settle(cloud); };
    await b.yield(C2, '82').save(); await only();
    ms = 100;
    await a.keep();
    expect(a.percent(C2)).toBe('82');
    // (saved again within the step that read fell in, and this time the file can't be read: nothing of it was taken in)
    await b.yield(C2, '83').save(); await only();
    a.pc.project = async () => { throw new Error('half written'); };
    ms = 6100;
    expect((await a.keep()).problems.map((p) => p.what)).toContain('damaged');
    // (so the look that follows asks about the file again, instead of counting the moment it failed in as the moment it was read)
    a.pc.project = asIs;
    ms = 6200;
    await a.keep();
    expect(a.percent(C2)).toBe('83');
  });

  it('looks again at a project file it could not read while the step it tried in is on', async () => {
    const cloud = new Cloud(), one = new Computer(cloud, 'LAPTOP'), other = new Computer(cloud, 'DESKTOP-2');
    one.put('P.chemsi', fixture()); settle(cloud);
    let ms = 0;
    const a = new User(one, 'A');
    a.now = () => new Date(Date.UTC(2026, 0, 1) + ms);
    await a.open();
    const b = await new User(other, 'B').open();
    // (a disk that keeps file times in steps of 2 seconds: a file written now is stamped with the step it falls in)
    const inStep = (): string => `${(Date.UTC(2026, 0, 1) + Math.floor(ms / 2000) * 2000) * 1e6}:1`;
    const stamp = a.pc.stamp.bind(a.pc), project = a.pc.project.bind(a.pc), at = new Map<string, string>();
    const stampOf = (x: string | null): string | null => { if (x === null) return null; const was = at.get(x); if (was) return was; at.set(x, inStep()); return at.get(x)!; };
    const asIs = async () => { const got = await project(); return got && { ...got, stamp: stampOf(got.stamp)! }; };
    a.pc.stamp = async () => stampOf(await stamp());
    a.pc.project = asIs;
    const only = async (): Promise<void> => { for (const { name } of await b.pc.changeFiles()) await b.pc.removeChange(name); settle(cloud); };
    await b.yield(C2, '82').save(); await only();
    ms = 100;
    await a.keep();
    expect(a.percent(C2)).toBe('82');
    // (saved again six seconds later, and this time the file can't be read)
    ms = 6000;
    await b.yield(C2, '83').save(); await only();
    ms = 6050;
    a.pc.project = async () => { throw new Error('half written'); };
    expect((await a.keep()).problems.map((p) => p.what)).toContain('damaged');
    a.pc.project = asIs;
    // (the stamp it had then is of the step it was tried in, so another save could be hiding in it: looked at again)
    ms = 6100;
    expect(await a.session.isCurrent()).toBe(false);
    await a.keep();
    expect(a.percent(C2)).toBe('83');
  });

  it('leaves a change file that keeps breaking alone for a while, instead of reading it at every look', async () => {
    const cloud = new Cloud(), one = new Computer(cloud, 'LAPTOP'), other = new Computer(cloud, 'DESKTOP-2');
    one.put('P.chemsi', fixture()); settle(cloud);
    let ms = 0;
    const a = new User(one, 'A');
    a.now = () => new Date(Date.UTC(2026, 0, 1) + ms);
    await a.open();
    const b = await new User(other, 'B').open();
    const at = Date.UTC(2026, 0, 1) * 1e6, files = a.pc.changeFiles.bind(a.pc);
    a.pc.changeFiles = async () => (await files()).map((f) => ({ ...f, stamp: `${at}:1` }));
    await b.yield(C2, '82').keep(); settle(cloud);
    let reads = 0;
    const theirs = (await a.pc.changeFiles()).map((f) => f.name).filter((n) => !n.includes('A'));
    const was = a.pc.readChange.bind(a.pc);
    // (only the other computer's file is broken: this one's own is read as it was)
    a.pc.readChange = async (name: string) => { if (!theirs.includes(name)) return was(name); reads++; return new Uint8Array([1, 2, 3]); };
    ms = 6100;
    expect((await a.keep()).problems.map((p) => p.what)).toContain('later');
    // (looked at twice more within the wait: the same broken file is not read again, and is still said to be there)
    ms = 7000; await a.keep();
    ms = 11000;
    expect([(await a.keep()).problems.map((p) => p.what), reads]).toEqual([['later'], 1]);
    // (once the wait is over it is tried again, in case it has mended)
    ms = 30000; await a.keep();
    expect(reads).toBe(2);
  });

  it('looks at a change file again while the step its stamp was read in is on', async () => {
    const { cloud, a, b } = await two();
    const at = a.now().getTime() * 1e6, was = a.pc.changeFiles.bind(a.pc);
    a.pc.changeFiles = async () => (await was()).map((f) => ({ ...f, stamp: `${at}:1` }));
    await b.yield(C2, '82').keep(); settle(cloud);
    await a.keep();
    expect(a.percent(C2)).toBe('82');
    // (the same change file, saved again in the step it was read in: its stamp says nothing, so there is news)
    await b.yield(C2, '83').keep(); settle(cloud);
    expect(await a.session.isCurrent()).toBe(false);
    await a.keep();
    expect(a.percent(C2)).toBe('83');
  });

  it('lists the Changes folder once for the look that the check for news brought on', async () => {
    const { cloud, a, b } = await two();
    await b.yield(C2, '82').keep(); settle(cloud);
    let lists = 0;
    const was = a.pc.changeFiles.bind(a.pc);
    a.pc.changeFiles = async () => { lists++; return was(); };
    expect(await a.session.isCurrent()).toBe(false);
    await a.keep();
    expect([lists, a.percent(C2)]).toEqual([1, '82']);
    // (a look that no check brought on lists it itself)
    await a.keep();
    expect(lists).toBe(2);
  });

  it('reads a file named like the project that is no project file at all once a minute at most too', async () => {
    const { cloud, a } = await two();
    a.pc.put('P-notes.chemsi', new Map([['notes.txt', new Uint8Array([1])]])); settle(cloud);
    const was = a.pc.readCopy.bind(a.pc);
    let reads = 0;
    // (the folder's own reader says that the file is no project file: the desktop app's does the same, by notAProject)
    a.pc.readCopy = async (n: string) => { reads++; if (n === '-notes') throw notAProject(new Error('not a .chemsi file')); return was(n); };
    await a.yield(C, '71').save();
    await a.yield(C, '72').save();
    expect(reads).toBe(1);
    a.days += 1;
    await a.yield(C, '73').save();
    expect(reads).toBe(2);
  });

  it('says that a save read the copies beside the project, and that AutoSave did not', async () => {
    const { a } = await two();
    expect(await a.yield(C, '71').save()).toMatchObject({ sawCopies: true });
  });

  it('keeps what it found about the others when the working copy can’t take the changes now', async () => {
    const { cloud, a, b } = await two();
    // (a second version of the project file, made by the synchronized folder, that is no project of this one)
    a.pc.put('P-LAPTOP.chemsi', new Map([['project.json', new Uint8Array([1])]]));
    await b.yield(C2, '82').save(); settle(cloud);
    a.isBusy = () => true;
    const got = await a.save();
    expect(got.problems.some((p) => p.where === '-LAPTOP')).toBe(true);
    expect(got.problems.some((p) => p.what === 'later' && p.where === '')).toBe(true);
  });

  it('an older copy saved by a program that knows no history takes back nothing', async () => {
    const { cloud, a, b } = await two(), old = inFile(b.pc);
    pdf(a, 'new'); await a.yield(C, '71').save(); settle(cloud); await b.keep();
    b.pc.put('P.chemsi', plain(old, (p) => set(p, C2, '82'))); settle(cloud);
    expect(await a.save()).toMatchObject({ saved: true, problems: [{ what: 'older', where: '' }] }); settle(cloud); await b.keep();
    for (const u of [a, b]) expect([u.percent(C), u.percent(C2), hasPdf(u.files, 'new'), u.open_.length]).toEqual(['71', '82', true, 0]);
    expect((await a.save()).problems).toEqual([]);
    // (nor when someone opens it from there)
    b.pc.put('P.chemsi', plain(old, (p) => set(p, C2, '83')));
    const c = await new User(b.pc, 'C').open();
    // (83 was put in a copy from before the 82, so it waits beside it)
    expect([c.percent(C), c.percent(C2), c.open_.length]).toEqual(['71', '82', 1]);
    expect(c.open_[0].other).toContain('83');
  });

  for (const names of ['aaa', 'aba', 'abb']) it(`an older copy takes back nothing when a field was saved several times since, by one or by two (${names})`, async () => {
    for (const from of [0, 1, 2]) {
      const { cloud, a, b } = await two(), old: Files[] = [inFile(a.pc)];
      let v = 70;
      for (const n of names) { const u = n === 'a' ? a : b; await u.keep(); await u.yield(C, String(++v)).save(); settle(cloud); old.push(inFile(a.pc)); }
      await b.keep(); a.pc.put('P.chemsi', withoutHistory(old[from])); settle(cloud);
      expect(await b.save(), `${names} ${from}`).toMatchObject({ saved: true, problems: [{ what: 'older', where: '' }] });
      settle(cloud); await a.keep();
      for (const u of [a, b]) expect([u.percent(C), u.open_.length], `${names} ${from}`).toEqual(['73', 0]);
      a.pc.put('P.chemsi', withoutHistory(old[from]));
      expect((await new User(a.pc, 'D').open()).percent(C)).toBe('73');
    }
  });

  for (let seed = FROM; seed < FROM + RUNS; seed++) it(`run ${seed}: a copy from any moment, changed or not, is told from what was saved since`, () => {
    const r = dice(seed + 99), pick = <X>(l: readonly X[]): X => l[Math.floor(r() * l.length)], FIELDS = ['yield', 'name', 'mass', 'notes'];
    const put = (p: Person, id: string, f: string, v: string): Person => p.compound(id, (o) => { o.values[f] = { text: v }; });
    const p = new Person('x', fixture()), h = newHistory(itemsOf(p.files).items), was: Files[] = [new Map(p.files)], did: string[] = [];
    for (let i = 0, n = 4 + Math.floor(r() * 25); i < n; i++) {
      const id = pick([C, C2]), f = pick(FIELDS);
      // (few values, so that they are often changed back)
      put(p, id, f, `v${Math.floor(r() * 3)}`);
      if (record(h.state, { who: pick(['a', 'b']), by: '', at: '' }, itemsOf(p.files).items)) { was.push(new Map(p.files)); did.push(`${id} ${f}`); }
    }
    const at = Math.floor(r() * was.length), id = pick([C, C2]), f = pick(FIELDS), isEdited = r() < 0.6;
    const files = isEdited ? put(new Person('y', was[at]), id, f, 'EDIT').files : was[at];
    const got = openFrom(files, h.id, startOf(h), h.state.entries, h.ranks), from = got.history.state.entries.filter((e) => !e.who.startsWith('outside-'));
    // (all that the copy says is there for whoever changed it; in a field that someone saved before, what was saved stays and that waits)
    const s = got.history.state, isTouched = isEdited && from.some((e) => e.changes.some((c) => c.key.startsWith(`${id}:`) && c.key.endsWith(`/${f}`)));
    if (got.outside) sameItems(s.view(got.outside.who).items, itemsOf(files).items); else sameItems(s.items, itemsOf(files).items);
    if (!isTouched) sameItems(s.items, itemsOf(files).items); else { const all = newHistory(new Map(h.state.start)); addEntries(all, from); sameItems(s.items, all.state.items); }
    expect(s.conflicts.filter((c) => c.state === 'open')).toHaveLength(isTouched ? 1 : 0);
    expect(got.history.state.entries.filter((e) => e.who.startsWith('outside-')).flatMap((e) => e.changes).length).toBeLessThanOrEqual(isEdited ? 1 : 0);
    // (what was saved in that field after the copy was made is not said to have been before the one who changed it, unless the copy could as well be from now)
    if (from.length < h.state.entries.length) expect(did.slice(at, from.length).filter((x) => isEdited && x === `${id} ${f}`)).toEqual([]);
    // (and there is nothing of all that was saved that the project then has not)
    if (!isEdited && at < h.state.entries.length) { const all = newHistory(new Map(h.state.start)); addEntries(all, [...from, ...h.state.entries]); sameItems(all.state.items, h.state.items); }
  });

  for (let seed = FROM; seed < FROM + RUNS; seed++) it(`run ${seed}: whatever a program that knows no history does, all that was saved in Chemweave is still what the project says`, () => {
    const r = dice(seed + 555), pick = <X>(l: readonly X[]): X => l[Math.floor(r() * l.length)], TEXT = 's-c1aa3466', TABLE = 'tables/t-1ece4eb2.json';
    let n = 0;
    const change = (p: Person): void => {
      const v = `t${++n}`, id = pick([C, C2]), at = (rel: string): string | undefined => [...p.files.keys()].find((k) => k.includes(`/${TEXT}_`) && k.endsWith(`/${rel}`)), text = at('content.txt'), table = at(TABLE), has = [...p.files.keys()].some((k) => k.includes(`/${id}_`) && k.endsWith('/compound.json')), act = r();
      if (act < 0.35 && has) p.compound(id, (o) => { if (r() < 0.2) delete o.values[pick(['yield', 'name'])]; else o.values[pick(['yield', 'name', 'notes'])] = { text: v }; });
      else if (act < 0.5 && has) p.files.set(p.path(id, 'compound.json').replace('compound.json', `spectra/${pick(['a', 'b'])}.pdf`), enc(v));
      else if (act < 0.7 && text) p.text(text, (t) => { const l = t.split('\n'), i = Math.floor(r() * l.length), how = r(); if (how < 0.5) l[i] = `${l[i]} ${v}`; else if (how < 0.8) l.splice(i, 0, `New ${v}`); else l.splice(i, 1); return l.join('\n'); });
      else if (act < 0.95 && table) p.json(table, (t) => { const i = Math.floor(r() * t.rows.length), how = r(); if (how < 0.5 && t.rows[i]) t.rows[i][pick([0, 1, 2])] = { text: v }; else if (how < 0.75) t.rows.splice(i, 0, t.columns.map(() => ({ text: v }))); else if (t.rows.length > 2) t.rows.splice(i, 1); });
      else { const files = [...p.files.keys()].filter((k) => k !== 'project.json'), f = pick(files), dir = r() < 0.5 && has ? p.path(id, 'compound.json').replace('compound.json', '') : ''; for (const k of files) if (dir ? k.startsWith(dir) : k === f && !k.endsWith('.json')) p.files.delete(k); }
    };
    const p = new Person('x', fixture()), first = itemsOf(p.files), h = newHistory(first.items), was: Files[] = [new Map(p.files)];
    for (let i = 0, m = 2 + Math.floor(r() * 8); i < m; i++) { change(p); if (record(h.state, { who: pick(['a', 'b']), by: '', at: '' }, itemsOf(p.files).items)) was.push(new Map(p.files)); }
    const copy = new Person('y', pick(was));
    // (also as no version of Chemweave does it: files broken or of another shape, folders moved)
    const wreck = (): void => {
      const files = [...copy.files.keys()].filter((k) => k.endsWith('.json') && k !== 'project.json'), f = pick(files), text = dec(copy.files.get(f)!), how = r();
      if (how < 0.25) { const id = pick([C, C2]), k = files.find((x) => x.includes(`/${id}_`)); if (k) { const dir = k.slice(0, k.indexOf('/', k.indexOf(`/${id}_`) + 1) + 1); for (const [x, b] of [...copy.files]) if (x.startsWith(dir)) { copy.files.delete(x); copy.files.set(`trash/20260101-000000/${dir.split('/').at(-2)}/${x.slice(dir.length)}`, b); } } }
      else if (how < 0.45) copy.files.set(f, enc(text.slice(0, Math.floor(r() * text.length))));
      else if (how < 0.9) { let o: any; try { o = JSON.parse(text); } catch { return; } const at = r() < 0.3 && o.values ? o.values : o, k = pick(Object.keys(at)); if (k === undefined) return; at[k] = pick([null, 'broken', 7, [], {}, [null], [['x']]]); copy.files.set(f, enc(JSON.stringify(o))); }
      else copy.files.set(f, enc(pick(['', 'null', '[]', '"x"', '{}'])));
    };
    for (let i = 0, m = 1 + Math.floor(r() * 5); i < m; i++) try { if (r() < 0.35) wreck(); else change(copy); } catch { /* (a file broken before) */ }
    const { history: { state: s } } = openFrom(copy.files, h.id, startOf(h), h.state.entries, h.ranks), from = newHistory(new Map(h.state.start));
    addEntries(from, s.entries.filter((e) => !e.who.startsWith('outside-')));
    const had = from.state.view(null), now = s.view(null), keys = new Set(from.state.entries.flatMap((e) => e.changes.map((c) => c.key)));
    // (where a row, paragraph or list is may change with what is put beside it)
    expect([...keys].filter((k) => !k.endsWith('@pos') && (had.shown(k)?.value ?? null) !== (now.shown(k)?.value ?? null))).toEqual([]);
    for (const [k, it] of from.state.items) if (it.kind !== 'rows' && it.kind !== 'text' && keys.has(k)) expect(s.items.get(k)?.value, k).toBe(it.value);
  });

  it('finds the moment an older copy is from among 1,000 saves of two people', () => {
    const p = new Person('x', fixture()), h = newHistory(itemsOf(p.files).items);
    let old = p.files;
    for (let i = 0; i < 1000; i++) {
      p.compound(i % 2 ? C : C2, (o) => { o.values[i % 3 ? 'yield' : 'name'] = i % 3 ? { percent: `${i % 7}` } : { text: `n${i}` }; });
      record(h.state, { who: i % 5 ? 'x' : 'y', by: '', at: '' }, itemsOf(p.files).items);
      if (i === 400) old = new Map(p.files);
    }
    const t = performance.now(), from = (f: Files): number => madeFrom(h, itemsOf(f).items).length;
    expect([from(old), from(p.files), from(new Person('z', p.files).compound(C, (o) => { o.values.yield = { percent: 'x' }; }).files)]).toEqual([401, 1000, 1000]);
    // (about 2 seconds; one comparison for each save, and again for each left out, took minutes)
    expect(performance.now() - t).toBeLessThan(30_000);
  }, 60_000);

  it('a field changed in an older copy waits beside what was saved there since', async () => {
    const { cloud, a, b } = await two(), old = inFile(a.pc);
    a.edit((p) => p.compound(C2, (o) => { o.values.name = { text: 'N' }; }));
    await a.yield(C, '71').save(); await a.yield(C, '72').save(); settle(cloud); await b.keep();
    for (const v of ['73', '74']) await a.yield(C, v).save();
    a.edit((p) => p.compound(C2, (o) => { o.values.name = { text: 'M' }; })); await a.save(); settle(cloud); await b.keep();
    a.pc.put('P.chemsi', plain(withoutHistory(old), (p) => set(p, C, '50'))); settle(cloud);
    expect(await b.save()).toMatchObject({ saved: true, problems: [{ what: 'older', where: '' }] });
    expect([b.percent(C), read(b.files, C2).values.name.text, b.open_.length]).toEqual(['74', 'M', 1]);
    expect(b.open_[0].other).toContain('50');
  });
  it('a value put in a copy from before two people’s saves waits beside the later one', async () => {
    const { cloud, a, b } = await two(), old = inFile(a.pc);
    await b.yield(C2, '82').save(); settle(cloud); await a.yield(C, '71').save(); settle(cloud); await b.keep();
    a.pc.put('P.chemsi', plain(withoutHistory(old), (p) => set(p, C, '60'))); settle(cloud);
    for (const u of [a, b]) { await u.save(); settle(cloud); }
    for (const u of [a, b]) expect([u.percent(C), u.percent(C2), u.open_.length]).toEqual(['71', '82', 1]);
    expect(a.open_[0].other).toContain('60');
  });
  it('an open conflict stays when a program that knows no history saves the project unchanged', async () => {
    for (const order of ['ab', 'ba']) for (const again of ['', 'a', 'b', 'ab']) {
      const { cloud, a, b } = await two(), [x, y] = order === 'ab' ? [a, b] : [b, a];
      a.yield(C, '71'); b.yield(C, '60');
      await x.save(); settle(cloud); await y.save(); settle(cloud);
      for (const n of again) { await (n === 'a' ? a : b).keep(); settle(cloud); }
      const was = read(inFile(a.pc), C).values.yield.percent;
      a.pc.put('P.chemsi', withoutHistory(inFile(a.pc))); settle(cloud);
      const c = await new User(a.pc, 'C').open();
      expect([c.percent(C), c.open_.length], `${order} ${again}`).toEqual([was, 1]);
    }
  });
  it('a file that was deleted is still in the history made again after a program that knows no history saved', async () => {
    const { cloud, a } = await two();
    pdf(a, 'gone'); await a.save(); a.edit((p) => { for (const k of [...p.files.keys()]) if (k.endsWith('/spectra/gone.pdf')) p.files.delete(k); }); await a.save(); settle(cloud);
    const inHistory = (): number => [...inFile(a.pc)].filter(([k, x]) => k !== HISTORY_FILE && !k.endsWith('.pdf') && dec(x) === '%PDF gone').length, had = inHistory();
    expect(had).toBe(1);
    a.pc.put('P.chemsi', withoutHistory(inFile(a.pc)));
    const c = await new User(a.pc, 'C').open();
    await c.yield(C, '71').save();
    expect(inHistory()).toBe(1);
  });
  it('a change file whose dates were written by hand does not make this one go early', async () => {
    const { cloud, a, b } = await two();
    a.days = b.days = 100;
    await a.yield(C, '71').save(); settle(cloud); await b.yield(C2, '82').save(); settle(cloud); await a.save(); settle(cloud);
    const id = a.session.state.entries.find((e) => e.by === 'A')!.id, own = a.session.ownFile, theirs = readChangeFile((await a.pc.readChange(b.session.ownFile))!);
    if (typeof theirs === 'string') throw new Error(theirs);
    await a.pc.writeChange(b.session.ownFile, writeChangeFile({ ...theirs, start: theirs.start, done: new Map([...theirs.done, [id, 'May 1 2000']]) }));
    await a.keep(); await a.save();
    expect((await a.pc.changeFiles()).map((f) => f.name)).toContain(own);
  });
  it('what a program that knows no history puts in a field someone changed always waits', async () => {
    // (saved, only AutoSaved or only typed; from a copy made before it, or after)
    for (const how of ['save', 'keep', 'type']) for (const from of ['before', 'after']) for (const first of [false, true]) {
      const { cloud, a, b } = await two();
      if (first) { a.edit((p) => p.compound(C2, (o) => { o.values.name = { text: 'N' }; })); await a.save(); }
      const before = inFile(a.pc);
      a.yield(C, '71'); if (how === 'save') await a.save(); else if (how === 'keep') await a.keep();
      a.pc.put('P.chemsi', plain(from === 'before' ? before : inFile(a.pc), (p) => set(p, C, '60')));
      await a.keep(); await a.save(); settle(cloud); await b.save(); settle(cloud); await a.save(); settle(cloud);
      const c = await new User(b.pc, 'C').open(), what = [how, from, first].join(' ');
      expect([a.percent(C), a.open_.length], what).toEqual(['71', 1]);
      for (const u of [b, c]) expect([new Set([u.percent(C), JSON.parse(u.open_[0]?.other ?? '{}').yield?.percent]), u.open_.length], what).toEqual([new Set(['60', '71']), 1]);
    }
  });
  it('nor when it lands before one has read what the other saved', async () => {
    const { cloud, a, b } = await two(), old = inFile(a.pc);
    await a.yield(C, '71').save(); settle(cloud); await b.yield(C2, '82').save(); settle(cloud);
    a.pc.put('P.chemsi', plain(old, (p) => set(p, C, '60'))); settle(cloud);
    for (const u of [a, b, a]) { await u.save(); settle(cloud); }
    for (const u of [a, b]) expect([u.percent(C), u.percent(C2), u.open_.length]).toEqual(['71', '82', 1]);
  });
  it('such a program takes out only what nobody changed, and what it adds and changes elsewhere is there', async () => {
    const { cloud, a, b } = await two();
    await pdf(a, 'mine').yield(C, '71').save(); settle(cloud); await b.keep();
    const TEXT = 's-c1aa3466', TABLE = 'tables/t-1ece4eb2.json', rows = (f: Files): string[] => read(f, TEXT, TABLE).rows.map((r: any[]) => r.map((c) => c?.text ?? '').join('|'));
    a.edit((p) => p.json(p.path(TEXT, TABLE), (t) => { t.rows[2][1].text = 'typed here'; })); await a.save(); settle(cloud); await b.keep();
    const was = rows(a.files);
    a.pc.put('P.chemsi', plain(inFile(a.pc), (p) => {
      for (const k of [...p.files.keys()]) if (k.includes(`/${C}_`)) p.files.delete(k);
      p.compound(C2, (o) => { o.values.name = { text: 'Other name' }; delete o.values.yield; });
      p.json(p.path(TEXT, TABLE), (t) => { t.rows.splice(2, 2); t.rows.push(t.rows[1].map(() => ({ text: 'new row' }))); });
    }));
    for (const u of [a, b, a]) { await u.save(); settle(cloud); }
    for (const u of [a, b]) {
      expect([u.percent(C), hasPdf(u.files, 'mine'), read(u.files, C2).values.name.text, u.percent(C2)]).toEqual(['71', true, 'Other name', undefined]);
      expect(rows(u.files).filter((r) => !r.includes('new row'))).toEqual(was.filter((_, i) => i !== 3));
      expect(rows(u.files).filter((r) => r.includes('new row'))).toHaveLength(1);
    }
  });
  it('a change that is not in the project any more after weeks is in the change file again at once', async () => {
    const { cloud, a, b } = await two(), old = inFile(a.pc);
    await a.yield(C, '71').save(); settle(cloud);
    const own = async (): Promise<number> => { const x = await a.pc.readChange(a.session.ownFile), f = x && readChangeFile(x); return f && typeof f !== 'string' ? f.entries.length : 0; };
    a.days = KEEP_DAYS + 1; await a.keep();
    expect(await own()).toBe(0);
    a.pc.put('P.chemsi', withoutHistory(old)); await a.keep();
    expect(await own()).toBe(1);
    void b;
  });
  it('a change file that says something else by a name that is known is reported, also with nothing new in it', async () => {
    const { cloud, a, b } = await two();
    await b.yield(C, '60').keep(); settle(cloud); await a.keep();
    const name = b.session.ownFile, f = readChangeFile((await a.pc.readChange(name))!);
    if (typeof f === 'string') throw new Error(f);
    await a.pc.writeChange(name, writeChangeFile({ ...f, entries: f.entries.map((e) => ({ ...e, changes: e.changes.map((c) => ({ ...c, after: c.after!.replace('60', '61') })) })) }));
    for (let i = 0; i < 2; i++) expect((await a.keep()).problems).toMatchObject([{ what: 'same-entry', where: name }]);
    expect(a.percent(C)).toBe('60');
  });
  it('what such a program saved is among the backups when something of it was not taken', async () => {
    const { cloud, a } = await two();
    await a.yield(C, '71').save(); settle(cloud);
    a.pc.put('P.chemsi', plain(inFile(a.pc), (p) => { p.files.set(p.path(C, 'compound.json'), enc('{"broken')); })); const its = inFile(a.pc);
    await a.save();
    expect([a.percent(C), read(inFile(a.pc), C).values.yield.percent]).toEqual(['71', '71']);
    expect(a.backups).toContainEqual(its);
    a.pc.put('P.chemsi', its);
    const c = await new User(a.pc, 'C').open();
    expect([c.percent(C), c.backups]).toEqual(['71', [its]]);
  });
  it('a comment opened again stays open when such a program saves it as it was resolved', async () => {
    const ON = `${C}:yield`, FLAGS = 'chemweave-flags.json', base = new Person('x', fixture());
    base.compound(C, (o) => { o.flags = { yield: 'ask' }; }).files.set(FLAGS, enc(JSON.stringify({ version: 1, threads: { [ON]: { replies: [{ text: 'first', by: 'a', at: '1' }], resolved: { by: 'A', at: '2' } } } })));
    const { a } = await two(base.files), isResolved = (f: Files): boolean => !!JSON.parse(dec(f.get(FLAGS)!)).threads[ON].resolved;
    expect(isResolved(a.files)).toBe(true);
    a.edit((p) => p.json(FLAGS, (o) => { delete o.threads[ON].resolved; })); await a.save();
    a.pc.put('P.chemsi', plain(inFile(a.pc), (p) => p.json(FLAGS, (o) => { o.threads[ON].resolved = { by: 'Z', at: '3' }; })));
    await a.save();
    expect([isResolved(a.files), isResolved(inFile(a.pc))]).toEqual([false, false]);
  });
  it('one change file that says something else does not hide the history of the others', async () => {
    const { cloud, a, b } = await two();
    await a.yield(C, '71').save(); settle(cloud); await b.yield(C2, '82').save(); settle(cloud);
    const f = readChangeFile((await a.pc.readChange(a.session.ownFile))!); if (typeof f === 'string') throw new Error(f);
    await a.pc.writeChange('z.chemchanges', writeChangeFile({ ...f, entries: f.entries.map((e) => ({ ...e, changes: e.changes.map((c) => ({ ...c, after: c.after!.replace('71', '70') })) })) }));
    a.pc.put('P.chemsi', withoutHistory(inFile(a.pc)));
    const c = await new User(a.pc, 'C').open();
    expect([c.percent(C), c.percent(C2), c.session.state.entries.map((e) => e.by).sort()]).toEqual(['71', '82', ['A', 'B']]);
  });
  it('a change file with another start does not hide the history of the others', async () => {
    for (const at of ['0 first', 'z last']) {
    const { cloud, a } = await two();
    await a.yield(C, '71').save(); settle(cloud);
    const f = readChangeFile((await a.pc.readChange(a.session.ownFile))!); if (typeof f === 'string') throw new Error(f);
    const wrong = enc('[]\n'), h = hashOf(wrong);
    await a.pc.writeFile(h, wrong); await a.pc.writeChange(`${at}.chemchanges`, writeChangeFile({ ...f, start: h, entries: [] }));
    a.pc.put('P.chemsi', withoutHistory(inFile(a.pc)));
    expect((await new User(a.pc, 'C').open()).session.state.entries.map((e) => e.by)).toEqual(['A']);
    }
  });
  // (each a test of its own: together they take half of a test's time limit)
  it.each(['71 N 70', '71 N 72 70', '71 72 N 70 M', '71 N 70 M 71 70', 'N 71 M 70'])('an older copy takes back nothing when a field was changed since and changed back (%s)', async (steps) => {
    const name = (u: User, t: string): User => { u.edit((p) => p.compound(C2, (o) => { o.values.name = { text: t }; })); return u; };
    for (const from of [0, 1]) {
      const { cloud, a, b } = await two();
      await a.yield(C, '70').save(); settle(cloud); await b.keep();
      const old = [inFile(a.pc)]; let last = '';
      for (const x of steps.split(' ')) { if (/\d/.test(x)) a.yield(C, x); else name(a, (last = x)); await a.save(); old.push(inFile(a.pc)); }
      settle(cloud); await b.keep();
      a.pc.put('P.chemsi', withoutHistory(old[from])); settle(cloud);
      expect(await b.save(), `${steps} ${from}`).toMatchObject({ saved: true, problems: [{ what: 'older', where: '' }] });
      expect([b.percent(C), read(b.files, C2).values.name.text, b.open_.length], `${steps} ${from}`).toEqual(['70', last, 0]);
    }
  });

  it('an older copy with the same field changed waits as a conflict, when it is seen to be older', async () => {
    const { a } = await two(), old = inFile(a.pc);
    pdf(a, 'new'); await a.yield(C, '71').save();
    a.pc.put('P.chemsi', plain(old, (p) => set(p, C, '60')));
    await a.save();
    expect([a.percent(C), a.open_.length]).toEqual(['71', 1]);
  });

  it('a change that came back from an old change file stays there for the whole time again', async () => {
    const { cloud, a } = await two(), before = inFile(a.pc);
    await a.yield(C, '71').save(); const saved = a.session.ownFile;
    await a.yield(C2, '82').save(); settle(cloud);
    for (const days of [20, 21, 33]) {
      const again = new User(a.pc, 'A'); again.days = days;
      if (days === 20) a.pc.put('P.chemsi', before);
      await again.open(); await again.save();
      expect((await a.pc.changeFiles()).map((f) => f.name), String(days)).toContain(saved);
    }
    a.pc.put('P.chemsi', before);
    const last = new User(a.pc, 'A'); last.days = 33; await last.open();
    expect(last.percent(C)).toBe('71');
    await last.save();
    for (const days of [50, 51]) { last.days = days; await last.save(); }
    expect(await a.pc.changeFiles()).toEqual([]);
  });

  it('the change file of someone who only sent goes in time, also when they change nothing later', async () => {
    const { cloud, a, b } = await two();
    await a.yield(C, '71').keep(); settle(cloud); await b.save(); settle(cloud);
    for (const days of [1, 10, 17, 18]) { const u = new User(a.pc, 'A'); u.days = days; await u.open(); await u.save(); await u.save(); }
    expect((await a.pc.changeFiles()).map((f) => f.name)).toEqual([]);
  });

  it('a file that went from the Changes folder is written again while a change still names it', async () => {
    const { cloud, a, b } = await two();
    await pdf(a, 'new').keep();
    const files = (await a.pc.files()), name = a.session.ownFile;
    for (const h of files) await a.pc.removeFile(h);
    await a.pc.removeChange(name);
    await a.keep();
    expect([(await a.pc.files()).sort(), (await a.pc.changeFiles()).map((f) => f.name)]).toEqual([files.sort(), [name]]);
    settle(cloud); await b.keep();
    expect(hasPdf(b.files, 'new')).toBe(true);
  });

  it('a file is not cleared when the project does not have it: someone may be attaching it now', async () => {
    const { a } = await two();
    // (over 1 MB: the history doesn't keep it)
    await pdf(a, 'new', 'x'.repeat(1100000)).save();
    await a.edit((p) => { for (const k of p.files.keys()) if (k.endsWith('/spectra/new.pdf')) p.files.delete(k); }).save();
    const files = (await a.pc.files()).length;
    const again = new User(a.pc, 'A'); again.days = KEEP_DAYS + 2; await again.open(); await again.save(); again.days *= 2; await again.save(); await again.save();
    expect(await a.pc.changeFiles()).toEqual([]);
    expect((await a.pc.files()).length).toBe(files);
  });

  it('a save with nothing new does not write the project file', async () => {
    const { cloud, a, b } = await two(), first = inFile(a.pc);
    expect((await a.save()).saved).toBe(true); expect(inFile(a.pc)).toBe(first);
    await a.yield(C, '71').save(); settle(cloud); const second = inFile(b.pc);
    expect((await b.save()).saved).toBe(true); expect(inFile(b.pc)).toBe(second);
    expect(b.percent(C)).toBe('71');
  });

  it('a change file that arrives while the project is saved is not said to be missing afterwards', async () => {
    const { cloud, a, b } = await two();
    await b.yield(C2, '82').save(); b.pc.syncAll();
    const file = a.pc.due.find((p) => p.startsWith('changes/'))!;
    a.pc.sync(file, true);
    a.yield(C, '71'); a.pc.between = () => { a.pc.syncAll(); };
    expect(await a.save()).toMatchObject({ saved: true, problems: [] });
    expect([a.percent(C), a.percent(C2)]).toEqual(['71', '82']);
    settle(cloud);
  });

  it('says why the project file was not saved, also when a version beside it is damaged', async () => {
    const { a } = await two();
    await a.yield(C, '71').save();
    const bad = new Map(inFile(a.pc)).set(HISTORY_FILE, enc('{'));
    a.pc.put('P.chemsi', bad); a.pc.put('P-LAPTOP.chemsi', bad);
    const got = await a.save();
    expect([got.saved, got.problems.map((p) => [p.what, p.where]).sort()]).toEqual([false, [['damaged', ''], ['damaged', '-LAPTOP']]]);
  });

  it('computer names in other scripts are told apart', () => {
    expect(isConflictCopy('-最终版', [newWho('张的电脑', 'x')])).toBe(false);
    expect(isConflictCopy('-张的电脑-2', [newWho('张的电脑', 'x')])).toBe(true);
    expect(isConflictCopy('-Büro', [newWho('BÜRO', 'x')])).toBe(true);
  });

  it('a change file that was changed on the way is not read', () => {
    const b = writeChangeFile({ history: 'h', by: 'A', computer: 'X', start: '', done: new Map(), entries: [] });
    expect(readChangeFile(b)).toMatchObject({ history: 'h', entries: [] });
    expect(readChangeFile(b.slice(0, -1))).toBe('partly');
    b[80] ^= 1;
    expect(readChangeFile(b)).toBe('partly');
    const odd = enc('{"version": 1}\n');
    expect(readChangeFile(enc(`${hashOf(odd)}\n${dec(odd)}`))).toBe('damaged');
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
      else if (act < 0.68) { await u.save(); note(u); u.days += pick([0, 1, 20]); await u.open(); }
      else if (u.pc.due.length) u.pc.sync(pick(u.pc.due), r() < 0.15);
    }
    for (const u of users) { u.isBusy = () => false; await u.keep(); note(u); }
    // (in every other run only one of them ever comes back: what the others had only sent is taken in all the same)
    const left = seed % 2 ? [pick(users)] : users;
    for (let i = 0; i < 4; i++) for (const u of left) { settle(cloud); const got = await u.save(); note(u); if (i === 3) expect([got.saved, got.problems, got.missing]).toEqual([true, [], []]); }
    settle(cloud);
    const last = await new User(pcs[1], 'D').open(), all = last.session.state;
    expect([...made].filter((id) => !all.entries.some((e) => e.id === id))).toEqual([]);
    const now = itemsOf(lowered(inFile(pcs[0]))).items;
    for (const u of left) { sameItems(u.session.state.items, now); expect(u.open_.map((c) => c.id).sort()).toEqual(last.open_.map((c) => c.id).sort()); }
    for (const [v, f] of typed) if (f === 'pdf') expect([...inFile(pcs[2]).keys()].some((p) => p.endsWith(`/spectra/${v}.pdf`)), v).toBe(true);
    // (one of a computer that never changed anything can't be told from a file someone named so: it stays, and nothing is in it alone)
    for (const pc of pcs) for (const name of await pc.copies()) {
      expect(all.entries.map((e) => e.who).filter((w) => isConflictCopy(name, [w])), name).toEqual([]);
      expect(openHistory((await pc.readCopy(name))!).history.state.entries.filter((e) => !all.entries.some((x) => x.id === e.id)), name).toEqual([]);
    }
  });
});

// As above, with a program that knows no history saving over the project file now and then, from a
// copy it opened any time before, also before anyone's first open: what the others typed stays.
describe('and a program that knows nothing of it', () => {
  for (let seed = FROM; seed < FROM + RUNS; seed++) it(`run ${seed} with one`, async () => {
    const r = dice(seed + 7), pick = <X>(l: readonly X[]): X => l[Math.floor(r() * l.length)];
    const cloud = new Cloud(), pcs = ['LAPTOP', 'DESKTOP-2', 'OFFICE'].map((n) => new Computer(cloud, n)), users = pcs.map((pc, i) => new User(pc, 'ABC'[i])), old: Files[] = [];
    let n = 0;
    const saveOld = (pc: Computer): void => { const p = Object.assign(Object.create(Person.prototype) as Person, { files: new Map(withoutHistory(pick(old))) }); p.compound(C, (o) => { o.values.name = { text: `old${++n}` }; }); if (r() < 0.5) p.compound(pick([C, C2]), (o) => { o.values.yield = { percent: `old${++n}` }; }); pc.put('P.chemsi', p.files); };
    pcs[0].put('P.chemsi', fixture()); settle(cloud); old.push(fixture());
    if (r() < 0.6) saveOld(pick(pcs));
    for (const u of users) await u.open();
    const typed: string[] = [];
    // (one field each, that nobody else changes)
    const own: [id: string, field: string][] = [[C2, 'yield'], [C, 'yield'], [C2, 'name']], lastTyped = new Map<number, string>();
    const valueOf = (f: Files, [id, field]: [string, string]): string => { const v = read(f, id).values[field]; return field === 'yield' ? v?.percent : v?.text; };
    for (let i = 0; i < 40; i++) {
      const u = pick(users), act = r();
      if (act < 0.15) { const at = users.indexOf(u), [id, field] = own[at], v = `v${++n}`; lastTyped.set(at, v); u.edit((p) => p.compound(id, (o) => { o.values[field] = field === 'yield' ? { percent: v } : { text: v }; })); }
      else if (act < 0.25) { const v = `w${++n}w`; typed.push(v); u.edit((p) => p.files.set(p.path(pick([C, C2]), 'compound.json').replace('compound.json', `spectra/${v}.pdf`), enc(v))); }
      else if (act < 0.45) await u.keep();
      else if (act < 0.6) await u.save();
      else if (act < 0.65) { old.push(inFile(u.pc)); saveOld(u.pc); }
      else if (u.pc.due.length) u.pc.sync(pick(u.pc.due), r() < 0.15);
    }
    for (let i = 0; i < 4; i++) for (const u of users) { settle(cloud); const got = await u.save(); if (i === 3) expect([got.saved, got.problems.filter((p) => !p.where)]).toEqual([true, []]); }
    settle(cloud);
    // (in the project, or waiting there where two copies had begun a history each; always so in their own copy)
    for (const [at, v] of lastTyped) {
      expect(valueOf(users[at].files, own[at]), `${own[at].join(' ')} of one's own`).toBe(v);
      expect([valueOf(inFile(pcs[2]), own[at]), ...users[(at + 1) % 3].open_.map((c) => c.other ?? '')].some((x) => x === v || x?.includes(`"${v}"`)), `${own[at].join(' ')} ${v}`).toBe(true);
    }
    for (const v of typed) expect([...inFile(pcs[2]).keys()].some((p) => p.endsWith(`/spectra/${v}.pdf`)), v).toBe(true);
  });
});
