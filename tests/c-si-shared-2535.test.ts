// @vitest-environment jsdom
// Shared SI projects (coordinators #2535, #2536, #2537): Save As while something is typed, Don't Save, a value
// that is NaN, a project file that arrives while a broken one is read, and a copy without the history.
import { Saves } from '../src/keep/saves';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import { LiveProject, WHOLE_EVERY } from '../src/si/share/live';
import { DiskStore } from '../src/si/share/disk';
import { HISTORY_DIR, HISTORY_FILE, type Files } from '../src/si/merge/items';
import { isEarlier, isHistory, plainFiles } from '../src/si/merge/history';
import { MemoryFolder, type SiFolder } from '../src/si/folder';
import { packMemoryInTurns, unpackToMemory } from '../src/si/unpack-memory';
import * as share from '../src/ui/si-share';
import { C, C2, enc } from './si-merge-helpers';
import { Cloud, Computer, settle } from './si-share-cloud';
import { Program, two } from './si-share-program';
import * as closing from '../src/si/closing';
import { ANSWER_MS, inTime } from '../src/keep/store';

/** A molfile of one carbon. */
const MOL = '\n  Test\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\nM  END\n';
const text = (b: Uint8Array | undefined): string => new TextDecoder().decode(b);
const checks = (u: Program): number => u.live.session.state.conflicts.filter((c) => c.kind === 'check' && c.state === 'open').length;
/** Go on in another project file just saved to, as Save As does; `saved`: what the save had. */
const goOn = async (u: Program, store: Computer, saved: unknown): Promise<LiveProject> => {
  const live = (await LiveProject.open({ ...u.place(), store, folder: u.disk, changes: () => u.counter.changes + 1 }, { isThere: true, saved } as Parameters<typeof LiveProject.open>[1]))!;
  await u.project.reload();
  return live;
};

describe('Save As of a shared project', () => {
  it('keeps what is typed while the file is written', async () => {
    const { cloud, a, b } = await two(), other = new Computer(new Cloud(), 'LAPTOP');
    await b.set(C2, '83'); await b.live.save(); settle(cloud); await a.live.sync();
    await a.set(C, '71');
    expect(await a.live.saveTo(other)).toBe(true);
    const saved = { files: a.live.session.savedAs, changes: 0, who: a.live.session.who };
    await a.set(C, '72');
    const next = await goOn(a, other, saved);
    expect([a.get(C), a.get(C2)]).toEqual(['72', '83']);
    // (still to be saved, and it is with the next save)
    expect(next.isOwnWhole).toBe(false);
    expect((await next.save()).saved).toBe(true);
    const folder = a.project.compound(C).folder;
    expect(JSON.parse(text((await other.project())!.files.get(`${folder}/compound.json`))).values.yield).toEqual({ percent: '72' });
    expect(next.session.state.entries.at(-1)!.changes.map((c) => c.key).every((k) => k.startsWith(`${C}:`))).toBe(true);
  });

  it('with a conflict open keeps it, and the other’s value, when something else is typed in that compound', async () => {
    const { cloud, a, b } = await two(), other = new Computer(new Cloud(), 'LAPTOP'), open = (l: LiveProject): number => l.session.state.conflicts.filter((c) => c.state === 'open').length;
    await a.set(C, '71'); await b.set(C, '72');
    await b.live.save(); settle(cloud); await a.live.save(); settle(cloud);
    expect(open(a.live)).toBe(1);
    expect(await a.live.saveTo(other)).toBe(true);
    const plain = await goOn(a, other, undefined);
    expect(open(plain)).toBe(1);
    const again = await two(), x = again.a, y = again.b, there = new Computer(new Cloud(), 'LAPTOP');
    await x.set(C, '71'); await y.set(C, '72');
    await y.live.save(); settle(again.cloud); await x.live.save();
    expect(await x.live.saveTo(there)).toBe(true);
    const saved = { files: x.live.session.savedAs, changes: 0, who: x.live.session.who }, c = x.project.compound(C);
    c.data.name = 'Example'; await x.project.saveCompound(c);
    const next = await goOn(x, there, saved);
    expect([x.get(C), x.project.compound(C).data.name]).toEqual(['71', 'Example']);
    expect((await next.save()).saved).toBe(true);
    // (their own value is shown as before, and the other's is still to be decided about)
    expect([open(next), x.get(C)]).toEqual([1, '71']);
  });

  it('with two structures to decide between, counts a rotation typed meanwhile with the one shown', async () => {
    const { cloud, a, b } = await two(), other = new Computer(new Cloud(), 'LAPTOP'), folder = a.project.compound(C).folder;
    const draw = async (u: Program, note: string): Promise<string> => { const p = [...u.disk.files.keys()].find((x) => x.startsWith(`${folder}/structure`))!; await u.folder.writeBytes(p, enc(text(u.disk.files.get(p)) + note)); return p; };
    const p = await draw(a, '\n'); await draw(b, '\n\n');
    await b.live.save(); settle(cloud); await a.live.save();
    const shown = text(a.disk.files.get(p));
    expect(await a.live.saveTo(other)).toBe(true);
    const saved = { files: a.live.session.savedAs, changes: 0, who: a.live.session.who };
    const c = a.project.compound(C); (c.data.values as Record<string, unknown>).rotation = { value: '+23.5' }; await a.project.saveCompound(c);
    const next = await goOn(a, other, saved);
    // (the page shows what it showed)
    expect(text(a.disk.files.get(p))).toBe(shown);
    expect((await next.save()).saved).toBe(true);
    const typed = next.session.state.entries.at(-1)!, change = typed.changes.find((x) => x.key.includes('rotation')) as unknown as { on: string[] };
    // (what it is noted to go with is what this person drew, not the other's)
    const mine = next.session.state.entries.find((e) => e.who === a.live.session.who && e.changes.some((x) => x.key.includes('structure')))!;
    expect([typed.who, change.on]).toEqual([a.live.session.who, [mine.id]]);
  });

  it('takes in what someone else saved in the new file meanwhile as another version, not over it nor under it', async () => {
    for (const isWhole of [true, false]) {
      const { a } = await two(), cloud = new Cloud(), other = new Computer(cloud, 'LAPTOP'), third = new Computer(cloud, 'DESKTOP-3');
      expect(await a.live.saveTo(other)).toBe(true);
      const saved = { files: a.live.session.savedAs, changes: 0, who: a.live.session.who };
      settle(cloud);
      const c = await new Program(third, 'C').open(), at = `${c.project.compound(C2).folder}/structure`;
      await c.set(C, '75');
      for (const p of [...c.disk.files.keys()].filter((x) => x.startsWith(at))) await c.folder.writeBytes(p, enc(text(c.disk.files.get(p)) + '\n'));
      await (isWhole ? c.live.save() : c.live.sync()); settle(cloud);
      await a.set(C, '72');
      const x = a.project.compound(C2); (x.data.values as Record<string, unknown>).rotation = { value: '+23.5' }; await a.project.saveCompound(x);
      const next = await goOn(a, other, saved), kinds = next.session.state.conflicts.filter((k) => k.state === 'open').map((k) => k.kind);
      // (both yields are there to choose from, and the rotation is to be compared with the structure it was typed for)
      expect([a.get(C), kinds.length, kinds.filter((k) => k === 'check').length]).toEqual(['72', 2, 1]);
      expect((await next.save()).saved).toBe(true);
    }
  });

  it('of a project never shared before, which someone else saved again before it was read here, takes back neither', async () => {
    const { a } = await two(), cloud = new Cloud(), other = new Computer(cloud, 'LAPTOP'), third = new Computer(cloud, 'DESKTOP-3');
    // (the file as the app packs it, with no history)
    other.put('P.chemsi', new Map([...a.disk.files].filter(([p]) => !p.startsWith('build/'))));
    settle(cloud);
    const c = await new Program(third, 'C').open();
    await c.set(C2, '83');
    expect((await c.live.save()).saved).toBe(true); settle(cloud);
    const was = a.get(C2);
    expect(was).not.toBe('83');
    await a.set(C, '72');
    const next = await goOn(a, other, { changes: 0 });
    expect([a.get(C), a.get(C2)]).toEqual(['72', '83']);
    expect((await next.save()).saved).toBe(true); settle(cloud); await c.live.sync();
    expect([c.get(C), c.get(C2)]).toEqual(['72', '83']);
  });

  it('leaves out of the new file, not of the project, what was deleted for good', async () => {
    const { a } = await two(), rest = (): string[] => [...(a.live.session as unknown as { rest: Files }).rest.keys()];
    // (in the project file it was opened with, and not in the working copy any more)
    const s = a.live.session as unknown as { rest: Files; opened: Set<string> };
    s.rest.set('.trash/x.txt', enc('x')); s.opened.add('.trash/x.txt');
    const other = new Computer(new Cloud(), 'LAPTOP');
    expect(await a.live.saveTo(other)).toBe(true);
    expect([(await other.project())!.files.has('.trash/x.txt'), rest().includes('.trash/x.txt')]).toEqual([false, true]);
  });

  it('of a project never shared before reads its new file once', async () => {
    const { a } = await two(), other = new Computer(new Cloud(), 'LAPTOP'), project = other.project.bind(other);
    other.put('P.chemsi', new Map([...a.disk.files].filter(([p]) => !p.startsWith('build/'))));
    let n = 0; other.project = async () => { n++; return project(); };
    await a.set(C, '72');
    await goOn(a, other, { changes: 0 });
    expect([n, a.get(C)]).toEqual([1, '72']);
  });

  it('of a project never shared before keeps it too', async () => {
    const { a } = await two(), other = new Computer(new Cloud(), 'LAPTOP');
    other.put('P.chemsi', new Map([...a.disk.files].filter(([p]) => !p.startsWith('build/'))));
    await a.set(C, '72');
    const next = await goOn(a, other, { changes: 0 });
    expect([a.get(C), next.isOwnWhole]).toEqual(['72', false]);
  });
});

describe('Don’t Save while a shared project is saved by itself', () => {
  it('stops before the project file is written', async () => {
    const { a } = await two();
    await a.set(C, '71'); await a.live.sync(); a.ms += WHOLE_EVERY;
    const file = await a.pc.stamp(), changes = a.pc.changeFiles.bind(a.pc);
    // (chosen while the change files are read)
    let isOver = false; a.pc.changeFiles = async () => { isOver = true; return changes(); };
    expect([await a.live.sync(() => isOver), await a.pc.stamp()]).toEqual([null, file]);
    isOver = false; a.pc.changeFiles = changes;
    expect((await a.live.sync(() => isOver))!.saved).toBe(true);
  });
  it('stops while this person’s changes are written for the others', async () => {
    const { a } = await two();
    await a.set(C, '71');
    let isOver = false; const write = a.pc.writeFile.bind(a.pc);
    a.pc.writeFile = async (h, b) => { isOver = true; return write(h, b); };
    expect(await a.live.sync(() => isOver)).toBeNull();
    expect([...a.pc.here.keys()].filter((p) => p.startsWith('changes/'))).toEqual([]);
  });
  it('takes back what it had written for the others by then', async () => {
    const { a, b, cloud } = await two();
    const mine = (): string[] => [...a.pc.here].filter(([p, x]) => p.endsWith('.chemchanges') && x.value).map(([p]) => p);
    let isOver = false; const write = a.pc.writeProject.bind(a.pc);
    a.pc.writeProject = async () => { isOver = true; return null; };
    await a.set(C, '71');
    expect([await a.live.save(() => isOver), mine()]).toEqual([null, []]);
    // (one that was there before is as it was)
    isOver = false; a.pc.writeProject = write;
    expect((await a.live.save(() => isOver))!.saved).toBe(true);
    const [name] = mine(), was = text((await a.pc.readChange(name.split('/').pop()!))!);
    a.pc.writeProject = async () => { isOver = true; return null; };
    await a.set(C, '72');
    expect([await a.live.save(() => isOver), text((await a.pc.readChange(name.split('/').pop()!))!) === was]).toEqual([null, true]);
    settle(cloud); await b.live.sync();
    expect(b.get(C)).toBe('71');
    // (and the next save has it)
    isOver = false; a.pc.writeProject = write;
    await a.live.save(() => isOver); settle(cloud); await b.live.sync();
    expect(b.get(C)).toBe('72');
  });
  it('stops after the file is packed', async () => {
    const sent: string[] = [], store = new DiskStore('/x/P.chemsi', (async (cmd: string) => { sent.push(cmd); return '1:1'; }) as ConstructorParameters<typeof DiskStore>[1]);
    const write = store.writeProject.bind(store) as (f: Files, over: null, isOff: () => boolean) => Promise<string | null>;
    expect([await write(new Map([['project.json', enc('{}')]]), null, () => true), sent]).toEqual([null, []]);
    expect([await write(new Map([['project.json', enc('{}')]]), null, () => false), sent]).toEqual(['1:1', ['si_share_replace']]);
  });
});

describe('A shared project file', () => {
  it('that arrives while a broken one is read comes in at the next look', async () => {
    const { a, b } = await two();
    await b.set(C, '82'); await b.live.save();
    const good = (await b.pc.project())!.files, real = a.pc.project.bind(a.pc);
    a.pc.put('P.chemsi', new Map());
    a.pc.project = async () => { a.pc.project = real; a.pc.put('P.chemsi', good); throw new Error('half there'); };
    expect((await a.live.sync())!.problems.map((p) => p.what)).toEqual(['damaged']);
    expect(await a.live.hasNews()).toBe(true);
    await a.live.sync();
    expect(a.get(C)).toBe('82');
  });

  it('with a value that is NaN in project.json is saved after a second person changed it', async () => {
    const { cloud, a, b } = await two();
    // (written before "format_version" so that the first one in the text is inside another value)
    const was = text(a.disk.files.get('project.json')), with_ = was.replace('{', '{\n  "more": {"format_version": 7, "x": NaN},');
    await a.folder.writeBytes('project.json', enc(with_)); await a.live.save(); settle(cloud);
    await b.live.sync(); await b.set(C2, '83');
    expect((await b.live.save()).saved).toBe(true);
    const now = text((await b.pc.project())!.files.get('project.json'));
    expect([now.includes('NaN'), /"format_version": 2\b/.test(now)]).toEqual([true, true]);
  });

  it('asks to compare a structure with a rotation, melting point or dr that someone else entered with the one before', async () => {
    for (const [field, value] of [['rotation', { value: '+23.5' }], ['ee', { value: '94% ee' }], ['dr', { value: '10:1' }], ['ir', { bands: '1715' }], ['mp', { value: '102–104' }], ['rf', { value: '0.35' }], ['xray', { ccdc: '1234567' }]] as const) {
      const { cloud, a, b } = await two(), at = `${a.project.compound(C).folder}/structure`;
      const c = b.project.compound(C); (c.data.values as Record<string, unknown>)[field] = value; await b.project.saveCompound(c);
      for (const p of [...a.disk.files.keys()].filter((x) => x.startsWith(at))) await a.folder.writeBytes(p, enc(text(a.disk.files.get(p)) + '\n'));
      await a.live.save(); settle(cloud); await b.live.save(); settle(cloud); await a.live.sync();
      expect([field, checks(a)]).toEqual([field, 1]);
    }
  });

  it('asks nothing about a field that someone only added, and asks once it is filled in or was emptied', async () => {
    for (const [field, steps, open] of [['mp', [''], 0], ['hrms', [''], 0], ['nmr', [''], 0], ['mp', ['102–104'], 1], ['mp', ['102–104', ''], 1], ['mp', ['102–104', '', ' '], 1], ['mp', [' ', ''], 0]] as const) {
      const { cloud, a, b } = await two(), id = (await a.project.addCompound(a.project.compound(C).sectionId, undefined, 'Test')).id;
      await a.project.setStructure(a.project.compound(id), MOL); await a.live.save(); settle(cloud); await b.live.sync();
      const c = b.project.compound(id), values = c.data.values as Record<string, unknown>;
      for (const key of ['mp', 'hrms', 'nmr']) delete values[key];
      c.data.fields = (c.data.fields as { key: string }[]).filter((x) => !['mp', 'hrms', 'nmr'].includes(x.key));
      await b.project.saveCompound(c); await b.live.save(); settle(cloud); await a.live.sync();
      // (added as Add Field adds it, with its ready-made choices)
      await b.project.addField(c, { key: field });
      for (const value of steps) { if (value || steps.length > 1) { values[field] = { value }; await b.project.saveCompound(c); } await b.live.save(); settle(cloud); }
      expect(Object.keys(values)).toContain(field);
      await a.project.setStructure(a.project.compound(id), MOL.replace(' C   0', ' N   0'));
      await a.live.save(); settle(cloud); await a.live.sync();
      expect([field, steps, checks(a)]).toEqual([field, steps, open]);
    }
  });

  it('asks nothing about a rotation in a history from before that was noted', async () => {
    const { cloud, a, b } = await two(), at = `${a.project.compound(C).folder}/structure`;
    const c = b.project.compound(C); (c.data.values as Record<string, unknown>).rotation = { value: '+23.5' }; await b.project.saveCompound(c);
    await b.live.save(); settle(cloud); await a.live.sync();
    for (const p of [...a.disk.files.keys()].filter((x) => x.startsWith(at))) await a.folder.writeBytes(p, enc(text(a.disk.files.get(p)) + '\n'));
    await a.live.save(); settle(cloud);
    const files = new Map(a.pc.here.get('P.chemsi')!.value as Files), history = JSON.parse(text(files.get(HISTORY_FILE))) as { entries: { changes: { key: string; on?: string[] }[] }[] };
    for (const e of history.entries) for (const x of e.changes) { if (x.key.includes('rotation')) delete x.on; else x.on = x.on?.filter((k) => !k.includes('rotation')); }
    files.set(HISTORY_FILE, enc(JSON.stringify(history)));
    const alone = new Cloud(), pc = new Computer(alone, 'LAPTOP');
    pc.put('P.chemsi', files);
    const opened = await new Program(pc, 'A').open();
    expect(checks(opened)).toBe(0);
  });

  it('asks about a rotation an older version of Chemweave entered apart from a new structure', async () => {
    const { cloud, a, b } = await two(), at = `${a.project.compound(C).folder}/structure`;
    const c = b.project.compound(C); (c.data.values as Record<string, unknown>).rotation = { value: '+23.5' }; await b.project.saveCompound(c);
    await b.live.save();
    for (const p of [...a.disk.files.keys()].filter((x) => x.startsWith(at))) await a.folder.writeBytes(p, enc(text(a.disk.files.get(p)) + '\n'));
    await a.live.save(); settle(cloud); await a.live.save(); settle(cloud);
    const files = new Map(a.pc.here.get('P.chemsi')!.value as Files), history = JSON.parse(text(files.get(HISTORY_FILE))) as { entries: { changes: { key: string; on?: string[] }[] }[] };
    for (const e of history.entries) for (const x of e.changes) { if (x.key.includes('rotation')) delete x.on; else x.on = x.on?.filter((k) => !k.includes('rotation')); }
    files.set(HISTORY_FILE, enc(JSON.stringify(history)));
    const pc = new Computer(new Cloud(), 'LAPTOP');
    pc.put('P.chemsi', files);
    expect(checks(await new Program(pc, 'A').open())).toBe(1);
  });

  it('is saved as a copy without its history, as it is shown', async () => {
    const { cloud, a, b } = await two(), other = new Computer(new Cloud(), 'LAPTOP');
    await b.set(C2, '83'); await b.live.save(); settle(cloud); await a.live.sync(); await a.set(C, '71');
    const had = a.live.session.state.entries.length;
    expect(await a.live.saveTo(other, true)).toBe(true);
    // (the project's own history is as it was: what is not saved yet is not in it)
    expect(a.live.session.state.entries.length).toBe(had);
    const files = (await other.project())!.files, folder = a.project.compound(C).folder;
    expect([...files.keys()].filter((p) => p === HISTORY_FILE || p.startsWith(`${HISTORY_DIR}/`))).toEqual([]);
    expect([text(files.get(`${folder}/compound.json`)).includes('"71"'), JSON.parse(text(files.get('project.json'))).format_version]).toEqual([true, 1]);
  });
});

describe('Save a Copy Without History', () => {
  /** The command as it is in main.ts, with the disk and the questions made here. */
  const command = (o: Record<string, unknown>) => {
    const main = readFileSync('src/main.ts', 'utf8'), cut = (name: string): string => { const at = main.indexOf(`async function ${name}(`); return main.slice(at, main.indexOf('\n}\n', at) + 3); };
    const js = ts.transpileModule((main.match(/^const (?:siStampOf|siGone|noAnswerFrom|notRead|siTakenNote|siIsStopped|PACK_STOPPED) = .*$/gm)!.join('\n') + '\n' + cut('siThere') + cut('isLinkTo') + cut('siMayBePlain') + cut('siPackAs') + cut('saveSiWithoutHistory') + main.match(/^class SiTaken .*$/m)![0]).replaceAll('import(', 'load('), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const said: string[] = [], packed: string[] = [], tab = { name: 'Example SI.zip' };
    const st = { counter: { entries: async () => [] }, working: { root: '/w' } };
    const deps = {
      siTabOf: () => tab, siFileStates: { get: () => st }, siWebStates: new Map(), CHEMSI: [], flash: (t: string) => said.push(t), showError: async (t: string) => { said.push(t); }, siTyped: async () => true, siMode: null, rememberFile: () => {},
      ws: { tabs: [tab], saves: new Saves() }, baseName: (x: string) => x.split('/').pop(), samePath: (a: string, b: string) => a === b, siTarget: async (x: string) => x, ...closing, inTime, ANSWER_MS, siCall: async () => null,
      saveFileDialog: async (name: string) => { said.push(name); return { ref: { kind: 'path', path: '/d/Copy.chemsi' } }; }, siFiles: async () => ({ pack: async () => {} }),
      load: async (m: string) => (m.endsWith('merge/items') ? { HISTORY_FILE } : m.endsWith('merge/history') ? { isEarlier, isHistory } : { asSiFile: (x: string) => x, saveSharedTo: async () => true, hasChangesBeside: async () => false, savePlainTo: async (_w: unknown, _f: unknown, file: string) => { packed.push(file); return true; } }),
      ...o,
    };
    const run = new Function(...Object.keys(deps), `${js}; return saveSiWithoutHistory;`)(...Object.values(deps)) as (p: unknown) => Promise<void>;
    return { said, packed, run: (file: string | null, names = ['project.json', 'Chemweave-History.json']) => run({ file, folder: { exists: async () => false, entries: async () => names.map((name) => ({ name })) } }) };
  };
  it('saves a zipped shared project, which has no file yet, without its history and snapshots', async () => {
    const it = command({});
    await it.run(null);
    expect(it.said).toEqual(['Example SI (no history).chemsi', 'Saved a copy without its history as Copy.chemsi.']);
    expect(it.packed).toEqual(['/d/Copy.chemsi']);
    await it.run(null, ['project.json']);
    expect(it.said.at(-1)).toContain('keeps no history');
  });
  it('doesn’t write over the project by a link, nor beside changes that would bring the history back', async () => {
    const link = command({ siCall: async () => '10:20' });
    await link.run('/d/Example SI.chemsi');
    expect([link.said.at(-1), link.packed]).toEqual([expect.stringContaining('is the project itself'), []]);
    const beside = command({ load: async (m: string) => (m.endsWith('merge/history') ? { isEarlier, isHistory } : { asSiFile: (x: string) => x, hasChangesBeside: async () => true }) });
    await beside.run('/d/Example SI.chemsi');
    expect([beside.said.at(-1), beside.packed]).toEqual([expect.stringContaining('has a folder of changes beside it'), []]);
    // (nor where it can't be told)
    const unread = command({ load: async (m: string) => (m.endsWith('merge/history') ? { isEarlier, isHistory } : { asSiFile: (x: string) => x, hasChangesBeside: async () => { throw new Error('no'); } }) });
    await unread.run('/d/Example SI.chemsi');
    expect([unread.said.at(-1), unread.packed]).toEqual([expect.stringContaining('could not be read'), []]);
  });
  /** A project open by itself, its working copy at /w/x, saved as /d/Copy.chemsi: what is written where. */
  const alone = async (own: Record<string, string>, o: { isTaken?: boolean; comes?: boolean } = {}) => {
    const folder = new MemoryFolder('P'), packs: string[] = [], sent: { at?: string; bytes: Uint8Array }[] = [];
    folder.files = new Map(Object.entries(own).map(([p, x]) => [p, enc(x)]));
    let zip = new Uint8Array();
    const call = (async (cmd: string, args: unknown, opts?: { headers: Record<string, string> }) => {
      if (cmd === 'si_share_stamp') return '1:1';
      const to = cmd === 'write_binary_file' ? decodeURIComponent(opts!.headers.path).replace(/\\/g, '/') : '';
      if (to.startsWith('/w/x/P/')) folder.files.set(to.slice(7), args as Uint8Array);
      if (cmd === 'si_share_project') return new Uint8Array([1, ...zip]).buffer;
      if (cmd === 'si_share_replace') { sent.push({ at: opts?.headers.project, bytes: args as Uint8Array }); return o.isTaken ? null : '1:2'; }
      return null;
    }) as Parameters<typeof share.savePlainTo>[3];
    const pack = async (_root: string, file: string, skip: string[], over?: string | null): Promise<void> => {
      packs.push(file);
      // (what the desktop app says when another file is there by then)
      if (o.comes && over !== undefined) throw 'Another program saved a file there, so /d/Copy.chemsi was left as it was.';
      const left = new MemoryFolder('P'); left.files = new Map([...folder.files].filter(([p]) => !skip.includes(p.split('/')[0])));
      zip = new Uint8Array(await packMemoryInTurns(left));
    };
    const done = await share.savePlainTo({ root: '/w/x/P', working: '/w/x' } as Parameters<typeof share.savePlainTo>[0], folder as SiFolder, '/d/Copy.chemsi', call, pack, o.comes ? '1:1' : undefined);
    return { done, packs, folder, sent: sent.length, files: done || sent.length ? unpackToMemory(sent[0]?.bytes ?? zip, 'Copy.chemsi').files : (new Map() as Files) };
  };
  it('gives a copy of a project that is open by itself the format of one that isn’t shared, in one write', async () => {
    const at = await alone({ 'project.json': '{"format_version": 2}', 'notes.txt': 'x', [HISTORY_FILE]: '{}', 'snapshots/a.zip': 'x' });
    expect([at.done, at.packs, at.sent]).toEqual([true, ['/w/x/without-history.chemsi'], 1]);
    expect([[...at.files.keys()].sort(), JSON.parse(text(at.files.get('project.json')))]).toEqual([['notes.txt', 'project.json'], { format_version: 1 }]);
    expect((await alone({ 'project.json': '{"format_version": 2}' }, { isTaken: true })).done).toBe(false);
    // (one with that format already is packed as any other is)
    expect((await alone({ 'project.json': '{"format_version": 1}', 'notes.txt': 'x' })).packs).toEqual(['/d/Copy.chemsi']);
  });
  it('is not written over a file that comes to its place while the copy is packed', async () => {
    expect((await alone({ 'project.json': '{"format_version": 1}', 'notes.txt': 'x' }, { comes: true })).done).toBe(false);
  });
  it('leaves out what was read of a manuscript, one deleted for good too', async () => {
    const files = { 'manuscript/check.json': '{"sources": [{"file": "Draft.docx"}]}', 'manuscript/Draft 2.docx': 'x' };
    for (const format of [1, 2]) {
      const at = await alone({ 'project.json': `{"format_version": ${format}}`, ...files });
      expect([at.done, text(at.files.get('manuscript/check.json')).includes('Draft'), at.files.has('manuscript/Draft 2.docx')], String(format)).toEqual([true, false, true]);
    }
    expect([...plainFiles(new Map(Object.entries(files).map(([p, t]) => [p, enc(t)]))).keys()]).toEqual(['manuscript/Draft 2.docx']);
  });
  it('leaves out the findings dismissed in the Manuscript check, which stay in the project', async () => {
    const kept = '{"k": {"message": "The yield of Example is 80%", "by": "Researcher"}}', made = ['manuscript/dismissed.json', 'manuscript/dismissed.damaged-2026-01-01_120000.json', "manuscript/check (Researcher's conflicted copy).json", 'Manuscript/Check-2.json'];
    for (const p of made) {
      const at = await alone({ 'project.json': '{"format_version": 1}', 'manuscript/Draft.docx': 'x', [p]: kept });
      expect([at.done, [...at.files.keys()].sort()], p).toEqual([true, ['manuscript/Draft.docx', 'project.json']]);
      expect(text(at.folder.files.get(p)), p).toBe(kept);
    }
    expect([...plainFiles(new Map(['manuscript/checklist.json', ...made].map((p) => [p, enc('{}')]))).keys()]).toEqual(['manuscript/checklist.json']);
  });
  it('does not write over what was saved there after it was chosen', async () => {
    let n = 0;
    const it = command({ siCall: async () => String(n++) });
    await it.run(null);
    expect([it.packed, it.said.at(-1)]).toEqual([[], expect.stringContaining('was changed by another program')]);
  });
  it('writes nothing for a project of a newer format', async () => {
    await expect(alone({ 'project.json': '{"format_version": 3}' })).rejects.toThrow('newer version');
  });
  it('keeps a person’s own Snapshots folder, without the snapshots in it', async () => {
    const at = await alone({ 'project.json': '{"format_version": 1}', 'Snapshots/gel.png': 'x', 'Snapshots/2026-01-01_120000.zip': 'x' });
    expect([...at.files.keys()].sort()).toEqual(['Snapshots/gel.png', 'project.json']);
    expect(['Snapshots/gel.png', 'Snapshots/2026-01-01_120000.zip', 'snapshots/x', 'Chemweave-History.json'].map(isEarlier)).toEqual([false, true, true, true]);
  });
  it('leaves out a hidden file deleted since, and the snapshots of a project that was a folder', async () => {
    const { cloud, a } = await two(), other = new Computer(new Cloud(), 'LAPTOP'), files = new Map(a.pc.here.get('P.chemsi')!.value as Files);
    for (const p of ['.kept', '.gone', 'snapshots/2026-01-01_a.zip']) files.set(p, enc('x'));
    a.pc.put('P.chemsi', files); settle(cloud);
    await a.open();
    a.disk.files.delete('.gone');
    expect(await a.live.saveTo(other, true)).toBe(true);
    const names = [...(await other.project())!.files.keys()];
    expect(names.filter((p) => p.startsWith('.') || p.startsWith('snap'))).toEqual(['.kept']);
  });
});

describe('The desktop app, for a shared project (its own tests are in si_share.rs)', () => {
  const rust = readFileSync('src-tauri/src/si_share.rs', 'utf8'), from = (name: string): string => { const at = rust.indexOf(`fn ${name}(`); return rust.slice(at, rust.indexOf('\n}\n', at)); };
  it('looks for another version before each try to put the project file in place', () => {
    expect(from('replace')).toContain('rename_retrying_unless(&tmp, &target, || is_another(&target, over))');
    expect(from('replace')).not.toContain('rename_retrying(&tmp, &target)');
  });
  it('checks for the AI keys file before a project file is read', () => {
    const read = from('si_share_project'), guard = read.indexOf('guard_key_file(&app, &project)?');
    expect(guard).toBeGreaterThan(0);
    expect(guard).toBeLessThan(read.indexOf('read_user_file'));
  });
});
