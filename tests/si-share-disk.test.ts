import { describe, expect, it } from 'vitest';
import { zipSync } from 'fflate';
import { DiskBackups, DiskStore } from '../src/si/share/disk';
import { backUp, backups, openBackup } from '../src/si/share/backups';
import { newWho, Session } from '../src/si/share/session';
import { HISTORY_FILE, type Files } from '../src/si/merge/items';
import { packMemory, unpackToMemory } from '../src/si/unpack-memory';
import { MemoryFolder } from '../src/si/folder';
import { fixture } from './si-merge-fixture';
import { C, C2, enc, Person, read } from './si-merge-helpers';

/** The desktop app's commands (src-tauri/src/si_share.rs, which has its own tests), over files in memory. */
class Desktop {
  files = new Map<string, { bytes: Uint8Array; stamp: string }>();
  private n = 0;
  put(path: string, bytes: Uint8Array): string { const stamp = `${++this.n}:${bytes.length}`; this.files.set(path, { bytes, stamp }); return stamp; }
  invoke = async <T>(cmd: string, args?: Record<string, unknown>, opts?: { headers: Record<string, string> }): Promise<T> => {
    const h = Object.fromEntries(Object.entries(opts?.headers ?? {}).map(([k, v]) => [k, decodeURIComponent(v)])), a = (args instanceof Uint8Array ? h : args) as Record<string, string | undefined>;
    const stem = a.project?.replace(/\.chemsi$/, ''), dir = stem ? `${stem} Changes/` : `backups/${a.backup}/`, names = (d: string): string[] => [...this.files.keys()].filter((p) => p.startsWith(d)).map((p) => p.slice(d.length));
    const at = (p: string): ArrayBuffer => { const b = this.files.get(p)?.bytes, out = new Uint8Array(1 + (b?.length ?? 0)); if (b) { out[0] = 1; out.set(b, 1); } return out.buffer; };
    const does: Record<string, () => unknown> = {
      si_share_stamp: () => this.files.get(a.project!)?.stamp ?? null,
      si_share_list: () => ({ changes: names(dir).filter((n) => n.endsWith('.chemchanges')).map((n) => [n, this.files.get(dir + n)!.stamp]), files: names(`${dir}files/`), copies: names(stem!).filter((n) => /^[^/]+\.chemsi$/.test(n) && n !== '.chemsi').map((n) => n.slice(0, -7)) }),
      si_share_project: () => at(a.copy ? `${stem}${a.copy}.chemsi` : a.project!),
      si_share_replace: () => ((this.files.get(a.project!)?.stamp ?? undefined) === a.over ? this.put(a.project!, args as unknown as Uint8Array) : null),
      si_share_put_away: () => { const p = `${stem}${a.copy}.chemsi`; this.put(`${dir}${p.split('/').pop()}`, this.files.get(p)!.bytes); this.files.delete(p); },
      si_share_read: () => at(dir + a.name),
      si_share_write: () => { this.put(dir + a.name, args as unknown as Uint8Array); },
      si_share_remove: () => { this.files.delete(dir + a.name); },
      si_backup_list: () => names(dir),
    };
    return does[cmd]() as T;
  };
}
const FILE = '/shared/My SI – é.chemsi';
const pack = (files: Files): Uint8Array => { const f = new MemoryFolder(); f.files = new Map(files); return packMemory(f); };

describe('a shared project on disk', () => {
  it('two people share it: changes, a second version, and backups', async () => {
    const pc = new Desktop(); pc.put(FILE, pack(fixture()));
    const user = async (by: string) => {
      const store = new DiskStore(FILE, pc.invoke), kept = new DiskBackups(by, pc.invoke), u = { files: new Map() as Files, kept, session: null as unknown as Session, set: (id: string, v: string) => { const p = Object.assign(Object.create(Person.prototype) as Person, { files: u.files }); p.compound(id, (o) => { o.values.yield = { percent: v }; }); } };
      const got = await Session.open(store, { read: async () => u.files, backUp: async (f) => { await backUp(kept, f, new Date(0)); }, apply: async (f) => { u.files = f; return true; } }, { by, computer: by, device: by }, { who: newWho(by, by) });
      u.session = got!.session; u.files = got!.files;
      return u;
    };
    const a = await user('ANN'), b = await user('BEN');
    const before = pc.files.get(FILE)!.bytes;
    a.set(C, '71'); expect((await a.session.save()).saved).toBe(true);
    b.set(C2, '82'); expect((await b.session.save()).saved).toBe(true);
    const now = unpackToMemory(pc.files.get(FILE)!.bytes, 'x').files;
    expect([read(now, C).values.yield.percent, read(now, C2).values.yield.percent, now.has(HISTORY_FILE)]).toEqual(['71', '82', true]);
    const [was] = await backups(b.kept), copy = (await openBackup(b.kept, was.name))!;
    expect([copy.damaged, read(copy.files, C2).values.yield.percent, read(copy.files, C).values.yield?.percent]).toEqual([[], '82', read(fixture(), C).values.yield?.percent]);
    // (a second version, with ANN's change alone)
    pc.put(FILE.replace('.chemsi', '-ANN.chemsi'), pc.files.get(FILE)!.bytes); pc.put(FILE, before);
    expect(await b.session.save()).toMatchObject({ saved: true });
    expect(await new DiskStore(FILE, pc.invoke).copies()).toEqual([]);
    expect(read(unpackToMemory(pc.files.get(FILE)!.bytes, 'x').files, C).values.yield.percent).toBe('71');
  });

  it('keeps the hidden files the project file had, and tells an empty file from none', async () => {
    const pc = new Desktop(), store = new DiskStore(FILE, pc.invoke);
    expect([await store.project(), await store.readChange('x.chemchanges')]).toEqual([null, null]);
    pc.put(FILE, zipSync({ 'project.json': enc('{}'), '.notes/a.txt': enc('mine'), 'empty.txt': new Uint8Array() }));
    const at = (await store.project())!; at.accept();
    expect(at.files.get('empty.txt')).toEqual(new Uint8Array());
    const stamp = await store.writeProject(at.files, at.stamp);
    expect(stamp).toBe(await store.stamp());
    expect([...(await store.project())!.files.keys()].sort()).toEqual(['.notes/a.txt', 'empty.txt', 'project.json']);
    expect(await store.writeProject(at.files, at.stamp)).toBe(null);
  });

  it('keeps this project’s hidden files when the file there is another project now', async () => {
    const pc = new Desktop(), store = new DiskStore(FILE, pc.invoke), copy = { files: new Map() as Files };
    pc.put(FILE, zipSync(Object.fromEntries([...fixture(), ['.notes/a.txt', enc('mine')]])));
    const hidden = (): string[] => [...store.hidden], got = (await Session.open(store, { read: async () => copy.files, backUp: async () => null, apply: async (f) => { copy.files = f; return true; } }, { by: 'ANN', computer: 'ANN', device: 'ANN' }, { who: newWho('ANN', 'ANN') }))!;
    copy.files = got.files;
    const was = hidden();
    expect(was.length).toBeGreaterThan(0);
    pc.put(FILE, zipSync({ 'project.json': enc('{"title":"Other","section_tree":[]}') }));
    expect((await got.session.save()).saved).toBe(false);
    expect(hidden()).toEqual(was);
  });
});
