// Shared SI projects (coordinators #2535, #2536, #2537): Save As while something is typed, Don't Save, a value
// that is NaN, a project file that arrives while a broken one is read, and a copy without the history.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LiveProject, WHOLE_EVERY } from '../src/si/share/live';
import { DiskStore } from '../src/si/share/disk';
import { HISTORY_DIR, HISTORY_FILE, type Files } from '../src/si/merge/items';
import { C, C2, enc } from './si-merge-helpers';
import { Cloud, Computer, settle } from './si-share-cloud';
import { two, type Program } from './si-share-program';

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
    const saved = { files: a.live.filesThen, changes: 0 };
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
    const plain = await goOn(a, other, undefined), without = a.get(C);
    expect(open(plain)).toBe(1);
    const again = await two(), x = again.a, y = again.b, there = new Computer(new Cloud(), 'LAPTOP');
    await x.set(C, '71'); await y.set(C, '72');
    await y.live.save(); settle(again.cloud); await x.live.save();
    expect(await x.live.saveTo(there)).toBe(true);
    const saved = { files: x.live.filesThen, changes: 0 }, c = x.project.compound(C);
    c.data.name = 'Example'; await x.project.saveCompound(c);
    const next = await goOn(x, there, saved);
    expect([x.get(C), x.project.compound(C).data.name]).toEqual([without, 'Example']);
    expect((await next.save()).saved).toBe(true);
    expect([open(next), x.get(C)]).toEqual([1, without]);
  });

  it('of a project never shared before keeps it too', async () => {
    const { a } = await two(), other = new Computer(new Cloud(), 'LAPTOP');
    other.put('P.chemsi', new Map([...a.disk.files].filter(([p]) => !p.startsWith('build/'))));
    await a.set(C, '72');
    const next = await goOn(a, other, { files: null, changes: 0 });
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

  it('is saved as a copy without its history, as it is shown', async () => {
    const { cloud, a, b } = await two(), other = new Computer(new Cloud(), 'LAPTOP');
    await b.set(C2, '83'); await b.live.save(); settle(cloud); await a.live.sync(); await a.set(C, '71');
    expect(await a.live.saveTo(other, true)).toBe(true);
    const files = (await other.project())!.files, folder = a.project.compound(C).folder;
    expect([...files.keys()].filter((p) => p === HISTORY_FILE || p.startsWith(`${HISTORY_DIR}/`))).toEqual([]);
    expect([text(files.get(`${folder}/compound.json`)).includes('"71"'), JSON.parse(text(files.get('project.json'))).format_version]).toEqual([true, 1]);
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
