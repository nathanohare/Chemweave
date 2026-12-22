// @vitest-environment jsdom
//
// The desktop app's file commands run on several threads now (coordinators #1485), so the page keeps
// the order: two writes to one kept copy, a copy then its delete, a lock file made then taken away.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/** The shell's answers, held back until a test lets each go, in any order. */
interface Call { cmd: string; key: string; go: () => void; fail: () => void }
const calls: Call[] = [];
const kept = new Map<string, Uint8Array>();
const locks = new Map<string, string>();
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: (cmd: string, a: unknown, o?: { headers: { key: string } }) => {
    if (cmd === 'who_am_i') return Promise.resolve({ user: 'jdoe', host: 'example-lab' });
    if (cmd === 'file_held') return Promise.resolve(false);
    const args = a as { key?: string; path?: string; contents?: string };
    const key = o?.headers.key ?? args.key ?? args.path ?? '';
    if (cmd === 'path_found') return Promise.resolve(locks.has(key));
    if (cmd === 'read_binary_file') return locks.has(key) ? Promise.resolve(new TextEncoder().encode(locks.get(key)).buffer) : Promise.reject(new Error('not found'));
    const bytes = cmd === 'keep_put' ? (a as Uint8Array) : null;
    return new Promise((resolve, reject) => {
      calls.push({ cmd, key, fail: () => reject(new Error('disk full')), go: () => {
        if (bytes) kept.set(key, bytes.slice());
        if (cmd === 'keep_remove') for (const k of [...kept.keys()]) if (k === key || k.startsWith(`${key}/`)) kept.delete(k);
        if (cmd === 'write_lock_file') locks.set(key, args.contents!);
        if (cmd === 'remove_lock_file') locks.delete(key);
        if (cmd === 'keep_get') { const b = kept.get(key); if (b) resolve(b.slice().buffer); else reject(`not kept: ${key}`); } else resolve(cmd === 'keep_list' ? [] : undefined);
      } });
    });
  },
}));

import { desktopStore, keptWritten, putText, getText } from '../src/keep/store';
import { Keeper } from '../src/keep/keeper';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import { memoryStore } from '../src/keep/store';
import { lockPath, lockText } from '../src/keep/shared';
import { parseSession, Recovery } from '../src/keep/recovery';
import type { Tab, Workspace } from '../src/workspace';

const tick = () => new Promise((r) => setTimeout(r, 0));
const names = () => calls.map((c) => `${c.cmd} ${c.key}`);
/** Let every held call go, newest first (the worst order), until none are left. */
async function letAllGo() {
  for (await tick(); calls.length; await tick()) calls.pop()!.go();
}

beforeEach(() => { calls.length = 0; kept.clear(); locks.clear(); });
afterEach(letAllGo);

describe('kept copies, with the shell working on several threads', () => {
  it('two writes to one key: the second waits for the first, with the bytes as they were when asked', async () => {
    const data = new Uint8Array([2]);
    const a = desktopStore.put('recovery/s/tab-1.cdxml', new Uint8Array([1]));
    const b = desktopStore.put('recovery/s/tab-1.cdxml', data);
    data[0] = 9;
    expect(calls).toHaveLength(1);
    await letAllGo();
    await Promise.all([a, b]);
    expect([...kept.get('recovery/s/tab-1.cdxml')!]).toEqual([2]);
  });

  it('a copy, then its folder deleted: the copy is not written again after the delete', async () => {
    const all = [putText(desktopStore, 'recovery/s/tab-1.cdxml', 'x'), putText(desktopStore, 'recovery/s/session.json', '{}'), desktopStore.remove('recovery/s')];
    await tick();
    expect(names()).toEqual(['keep_put recovery/s/tab-1.cdxml', 'keep_put recovery/s/session.json']);
    await letAllGo();
    await Promise.all(all);
    expect(kept.size).toBe(0);
  });

  it('a read sees the write asked for before it; other keys and other reads do not wait', async () => {
    const put = putText(desktopStore, 'library/library.json', 'new');
    const got = getText(desktopStore, 'library/library.json');
    const other = desktopStore.list('library2');
    const more = desktopStore.list('versions');
    expect(names()).toEqual(['keep_put library/library.json', 'keep_list library2', 'keep_list versions']);
    await letAllGo();
    await Promise.all([put, other, more]);
    expect(await got).toBe('new');
  });

  it('a write that fails says so, and the next one still runs', async () => {
    const a = putText(desktopStore, 'kb/x.json', '1');
    const failed = expect(a).rejects.toThrow('disk full');
    const b = putText(desktopStore, 'kb/x.json', '2');
    calls.pop()!.fail();
    await failed;
    await letAllGo();
    await b;
    expect(new TextDecoder().decode(kept.get('kb/x.json'))).toBe('2');
  });

  it('closing waits for the copies being written and what follows them, but not for ever', async () => {
    // (a version: its file, then the list of versions)
    void putText(desktopStore, 'versions/a/1.cdxml', 'x').then(() => putText(desktopStore, 'versions/a/index.json', '[]'));
    let closed = false;
    const close = keptWritten().then(() => { closed = true; });
    await tick();
    expect(closed).toBe(false);
    calls.pop()!.go();
    await tick(); await tick();
    expect(names()).toEqual(['keep_put versions/a/index.json']);
    expect(closed).toBe(false);
    await letAllGo();
    await close;
    expect([...kept.keys()]).toEqual(['versions/a/1.cdxml', 'versions/a/index.json']);
    // one that never finishes
    void putText(desktopStore, 'versions/b/1.cdxml', 'x');
    await keptWritten([() => new Promise(() => {})], 20);
    expect(calls).toHaveLength(1);
  });

  it('closing does every step in turn, and ends though a step waits on a copy that never finishes', async () => {
    const did: string[] = [];
    // (the recovery copies' delete waits behind a copy on a stick that has stopped answering)
    void putText(desktopStore, 'recovery/s/tab-1.cdxml', 'x');
    const gone = desktopStore.remove('recovery/s');
    await keptWritten([
      async () => { did.push('copies'); await gone; did.push('never'); },
      () => { did.push('log'); throw new Error('disk full'); },
      () => { did.push('library'); },
    ], 80);
    expect(did).toEqual(['copies', 'log', 'library']);
  });

  it('two spellings of one key are one file where capitals do not count', async () => {
    const was = navigator.userAgent;
    Object.defineProperty(navigator, 'userAgent', { value: 'Windows NT 10.0', configurable: true });
    try {
      const all = [putText(desktopStore, 'versions/A/1.cdxml', 'x'), desktopStore.remove('versions/a')];
      expect(names()).toEqual(['keep_put versions/A/1.cdxml']);
      await letAllGo();
      await Promise.all(all);
    } finally { Object.defineProperty(navigator, 'userAgent', { value: was, configurable: true }); }
  });
});

describe('lock files, with the shell working on several threads', () => {
  const make = (store = memoryStore(), open = true) => {
    const tab = { id: 1, name: 'a.cdxml', ref: { kind: 'path', path: '/w/a.cdxml' } } as unknown as Tab;
    const ws = { tabs: open ? [tab] : [], fileTabs: open ? [tab] : [] } as unknown as Workspace;
    const prefs = { ...DEFAULT_KEEP, lockFiles: true };
    return { tab, keeper: new Keeper({ ws, prefs: () => prefs, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, store) };
  };

  it('a lock still being written as the app closes is taken away', async () => {
    const { tab, keeper } = make();
    const lock = keeper.lockFor(tab, '/w/a.cdxml');
    await tick();
    expect(names()).toEqual([`write_lock_file ${lockPath('/w/a.cdxml')}`]);
    const end = keeper.end();
    await letAllGo();
    await Promise.all([lock, end]);
    expect(locks.size).toBe(0);
  });

  it('a lock asked for before closing, but only reached after it, is not written', async () => {
    const { tab, keeper } = make();
    // (still finding out who is using the app as closing begins: once by the SI project's way in, once by an opened file's)
    void keeper.lockFor(tab, '/w/a.cdxml');
    keeper.opened(tab);
    await keeper.end();
    for (let i = 0; i < 5; i++) await tick();
    expect(names().filter((n) => n.startsWith('write_lock_file'))).toEqual([]);
    expect(locks.size).toBe(0);
  });

  it('closing waits for a lock a closed tab is having taken away', async () => {
    const { tab, keeper } = make();
    void keeper.lockFor(tab, '/w/a.cdxml');
    await letAllGo();
    void keeper.unlockFor(tab, '/w/a.cdxml');
    let ended = false;
    const end = keeper.end().then(() => { ended = true; });
    for (let i = 0; i < 5; i++) await tick();
    expect(names()).toEqual([`remove_lock_file ${lockPath('/w/a.cdxml')}`]);
    expect(ended).toBe(false);
    await letAllGo();
    await end;
    expect(locks.size).toBe(0);
  });

  it('a lock file that is never written keeps neither the recovery copies nor the other locks', async () => {
    const store = memoryStore();
    const { tab, keeper } = make(store);
    await putText(store, `recovery/${keeper.recovery.session}/tab-1.cdxml`, 'x');
    const other = { ...tab, id: 2 } as Tab;
    void keeper.lockFor(other, '/w/b.cdxml');
    await letAllGo();
    void keeper.lockFor(tab, '/w/a.cdxml');
    await tick();
    const stuck = calls.splice(0);
    expect(stuck).toHaveLength(1);
    const closed = keptWritten([() => keeper.end()], 5000);
    await letAllGo();
    await closed;
    expect(locks.size).toBe(0);
    // (the copies are gone; the list stays, with only that lock in it, for the next start)
    const list = `recovery/${keeper.recovery.session}/session.json`;
    expect([...store.files.keys()]).toEqual([list]);
    expect(parseSession(await getText(store, list))).toMatchObject({ tabs: [], locks: [lockPath('/w/a.cdxml')] });
  }, 10_000);

  it('a lock slower to go than closing waits for: its list goes once it is gone', async () => {
    const store = memoryStore();
    const { tab, keeper } = make(store);
    void keeper.lockFor(tab, '/w/a.cdxml');
    await letAllGo();
    const list = `recovery/${keeper.recovery.session}/session.json`;
    const end = keeper.end();
    await vi.waitFor(async () => expect(parseSession(await getText(store, list))?.locks).toEqual([lockPath('/w/a.cdxml')]));
    await new Promise((r) => setTimeout(r, 2300));
    expect(names()).toEqual([`remove_lock_file ${lockPath('/w/a.cdxml')}`]);
    expect(parseSession(await getText(store, list))?.locks).toEqual([lockPath('/w/a.cdxml')]);
    await letAllGo();
    await end;
    expect(store.files.size).toBe(0);
  }, 10_000);

  it('a lock that could not be taken away stays in the list, and a later start takes it', async () => {
    const store = memoryStore();
    const { tab, keeper } = make(store);
    void keeper.lockFor(tab, '/w/a.cdxml');
    await letAllGo();
    void keeper.unlockFor(tab, '/w/a.cdxml'); // the file is closed while its share is away
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    calls.pop()!.fail();
    await tick();
    const end = keeper.end();
    await letAllGo();
    await end;
    const list = `recovery/${keeper.recovery.session}/session.json`;
    expect(parseSession(await getText(store, list))?.locks).toEqual([lockPath('/w/a.cdxml')]);
    // the next start: the share is still away, and the one after it is back
    const start = async (answer: (c: Call) => void) => {
      const k = make(store, false).keeper;
      const going = k.start();
      await vi.waitFor(() => expect(names()).toContain(`remove_lock_file ${lockPath('/w/a.cdxml')}`));
      answer(calls.splice(calls.findIndex((c) => c.cmd === 'remove_lock_file'), 1)[0]);
      await going;
      return k;
    };
    locks.set(lockPath('/w/a.cdxml'), lockText({ user: 'jdoe', host: 'example-lab' }, keeper.recovery.session));
    const away = await start((c) => c.fail());
    expect(parseSession(await getText(store, list))?.locks).toEqual([lockPath('/w/a.cdxml')]);
    const back = await start((c) => c.go());
    expect(locks.size).toBe(0);
    expect(await getText(store, list)).toBeNull();
    for (const k of [away, back]) clearInterval((k as unknown as { timer: number }).timer);
  });

  it('a left lock on a share that never answers does not keep the timer from starting', async () => {
    const store = memoryStore();
    await new Recovery(store, 'old').setLocks([lockPath('/w/a.cdxml')]);
    locks.set(lockPath('/w/a.cdxml'), lockText({ user: 'jdoe', host: 'example-lab' }, 'old'));
    const { keeper } = make(store, false);
    await keeper.start();
    expect((keeper as unknown as { timer: number }).timer).not.toBe(0);
    clearInterval((keeper as unknown as { timer: number }).timer);
  }, 10_000);

  it('two spellings of one path take turns where capitals do not count', async () => {
    const was = navigator.userAgent;
    Object.defineProperty(navigator, 'userAgent', { value: 'Windows NT 10.0', configurable: true });
    try {
      const { tab, keeper } = make();
      void keeper.lockFor(tab, 'C:\\X\\a.cdxml');
      void keeper.lockFor({ ...tab, id: 2 } as Tab, 'c:\\x\\A.cdxml');
      await tick();
      expect(calls).toHaveLength(1);
    } finally { Object.defineProperty(navigator, 'userAgent', { value: was, configurable: true }); }
  });

  it('a file closed and opened again straight away keeps its new lock', async () => {
    const { tab, keeper } = make();
    const first = keeper.lockFor(tab, '/w/a.cdxml');
    await letAllGo();
    await first;
    const off = keeper.unlockFor(tab, '/w/a.cdxml');
    const on = keeper.lockFor(tab, '/w/a.cdxml');
    await letAllGo();
    await Promise.all([off, on]);
    expect([...locks.keys()]).toEqual([lockPath('/w/a.cdxml')]);
  });
});
