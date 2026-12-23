import { describe, expect, it } from 'vitest';
import { backUp, backups, kept, openBackup, type BackupFolder } from '../src/si/share/backups';

const enc = (s: string) => new TextEncoder().encode(s);
class Folder implements BackupFolder {
  files = new Map<string, Uint8Array>();
  async list() { return [...this.files.keys()]; }
  async read(n: string) { return this.files.get(n) ?? null; }
  async write(n: string, b: Uint8Array) { this.files.set(n, b); }
  async remove(n: string) { this.files.delete(n); }
}
const at = (hours: number) => new Date(Date.UTC(2026, 0, 1) + hours * 3600e3);
const project = (...l: string[]) => new Map(l.map((t, i) => [`f${i}.txt`, enc(t)]));

describe('a person’s own copies of a shared project', () => {
  it('gives back each as it was, and keeps a file they share once', async () => {
    const f = new Folder();
    const one = await backUp(f, project('same', 'first'), at(0)), two = await backUp(f, project('same', 'second'), at(1));
    expect((await backups(f)).map((b) => b.at)).toEqual([at(1).toISOString(), at(0).toISOString()]);
    expect((await openBackup(f, one!.name))!.files).toEqual(project('same', 'first'));
    expect((await openBackup(f, two!.name))!.files).toEqual(project('same', 'second'));
    expect((await f.list()).filter((n) => n.startsWith('files/')).length).toBe(3);
  });
  it('keeps the same project once, and two made in one moment both', async () => {
    const f = new Folder();
    await backUp(f, project('a'), at(0));
    expect(await backUp(f, project('a'), at(1))).toBe(null);
    await backUp(f, project('b'), at(2), 'x'); await backUp(f, project('c'), at(2), 'y');
    const all = await backups(f);
    expect(await Promise.all(all.map(async (b) => new TextDecoder().decode((await openBackup(f, b.name))!.files.get('f0.txt'))))).toEqual(['c', 'b', 'a']);
  });
  it('writes a file again that is not there any more, and says which are damaged', async () => {
    const f = new Folder(), one = await backUp(f, project('a', 'b'), at(0));
    const name = (await f.list()).find((n) => n.startsWith('files/'))!;
    f.files.set(name, enc('x'));
    expect((await openBackup(f, one!.name))!.damaged.length).toBe(1);
    f.files.delete(name);
    expect(await backUp(f, project('a', 'b'), at(1))).not.toBe(null);
    expect((await openBackup(f, one!.name))!.damaged).toEqual([]);
  });
  it('thins the old ones out, and never takes a file one that stays needs', async () => {
    const f = new Folder();
    for (let i = 0; i < 24 * 70; i += 7) await backUp(f, project('same', `text ${i}`), at(i));
    const all = await backups(f);
    expect(all.length).toBeGreaterThan(60); expect(all.length).toBeLessThan(85);
    expect(Date.parse(all[0].at) - Date.parse(all[all.length - 1].at)).toBeGreaterThan(58 * 24 * 3600e3);
    for (const b of all) expect((await openBackup(f, b.name))!.damaged).toEqual([]);
    expect((await f.list()).filter((n) => n.startsWith('files/')).length).toBe(all.length + 1);
  });
  it('takes nothing away while one of the copies can’t be read', async () => {
    const f = new Folder();
    for (let i = 0; i < 21; i++) await backUp(f, project(`t${i}`), at(i * 0.01));
    f.files.set((await backups(f))[3].name, enc('{'));
    const n = f.files.size;
    await backUp(f, project('new'), at(100));
    expect(f.files.size).toBe(n + 2);
  });
  it('writes a file again that was only half written when the disk was full', async () => {
    const f = new Folder(), write = f.write.bind(f);
    f.write = async (n, b) => { await write(n, b.slice(0, 1)); throw new Error('disk full'); };
    await expect(backUp(f, project('long text'), at(0))).rejects.toThrow('disk full');
    f.write = write;
    const b = await backUp(f, project('long text'), at(1));
    expect((await openBackup(f, b!.name))!.damaged).toEqual([]);
  });
  it('two windows that keep one at the same moment keep both, whole', async () => {
    const f = new Folder();
    for (let i = 0; i < 25; i++) await backUp(f, project(`t${i}`), at(i * 0.01));
    const made = await Promise.all([backUp(f, project('one'), at(9)), backUp(f, project('two'), at(9)), backUp(f, project('t2'), at(9))]);
    for (const b of made) expect(await openBackup(f, b!.name)).toMatchObject({ damaged: [] });
  });
  it('a copy that names a file outside the folder is not read', async () => {
    const f = new Folder();
    f.files.set('2026-01-01T00-00-00-000Z-a.json', enc('{"version": 1, "files": [["x", "../../secret"]]}'));
    expect(await openBackup(f, '2026-01-01T00-00-00-000Z-a.json')).toBe(null);
  });
  it('the newest 20 stay however old', () => {
    const all = Array.from({ length: 30 }, (_, i) => ({ name: `${i}`, at: at(-i).toISOString() }));
    expect(kept(all, at(24 * 365)).length).toBe(20);
  });
  it('a file that another window’s new copy names while the old ones go stays', async () => {
    const f = new Folder();
    for (let i = 0; i < 30; i++) await backUp(f, project(`text ${i}`), at(i * 24 * 3));
    let made: { name: string } | null = null, isBusy = false;
    const old = (await backups(f)).at(-1)!, files = (await openBackup(f, old.name))!.files, remove = f.remove.bind(f);
    // (just before the file itself goes, its copy's list gone already)
    f.remove = async (n) => { if (n.startsWith('files/') && !isBusy) { isBusy = true; made = await backUp(f, files, at(24 * 200 + 1), 'two'); } return remove(n); };
    await backUp(f, project('last'), at(24 * 200), 'one');
    expect(made).not.toBe(null);
    expect(await openBackup(f, made!.name)).toEqual({ files, damaged: [] });
  });
  it('a file that a second window took and a third one keeps again stays', async () => {
    const f = new Folder();
    for (let i = 0; i < 30; i++) await backUp(f, project(`text ${i}`), at(i * 24 * 3));
    let made: { name: string } | null = null, isBusy = false, gone = '';
    const old = (await backups(f)).at(-1)!, files = (await openBackup(f, old.name))!.files, remove = f.remove.bind(f), read = f.read.bind(f);
    f.remove = async (n) => { if (n === old.name) gone = 'soon'; return remove(n); };
    // (read here just after the second window took it, and kept by the third before this one goes on)
    f.read = async (n) => {
      if (gone !== 'soon' || !n.startsWith('files/') || isBusy) return read(n);
      isBusy = true; await remove(n);
      made = await backUp(f, files, at(24 * 200 + 1), 'three');
      return null;
    };
    await backUp(f, project('last'), at(24 * 200), 'one');
    expect(made).not.toBe(null);
    expect(await openBackup(f, made!.name)).toEqual({ files, damaged: [] });
  });
});
