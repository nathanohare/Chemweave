// @vitest-environment jsdom
//
// Version History and the restart copies: the data-loss lows from the outside review of #1117
// (coordinators #1112). Every file here is built in the test; the store is in memory.
import { afterEach, describe, expect, it, vi } from 'vitest';

const probe = vi.hoisted(() => ({ pathFound: 'throw' as boolean | 'throw' }));

vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => false,
  invoke: async (cmd: string) => {
    if (cmd === 'path_found' && probe.pathFound !== 'throw') return probe.pathFound;
    throw new Error('unreadable');
  },
}));
vi.mock('../src/ui/keep-ui', async (orig) => ({
  ...(await orig<typeof import('../src/ui/keep-ui')>()),
  choose: vi.fn(async () => 1),
}));

import { memoryStore, type KeepStore } from '../src/keep/store';
import { Versions, fileKey } from '../src/keep/versions';
import { Keeper } from '../src/keep/keeper';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import { MAX_TRIES, reopenAfterRestart, settleRestart, type RestartHooks } from '../src/keep/restart';
import type { Tab, Workspace } from '../src/workspace';

const bytes = (s: string) => new TextEncoder().encode(s);
const opts = { keep: 5, days: 0, ext: 'cdxml' };
afterEach(() => { probe.pathFound = 'throw'; document.body.replaceChildren(); });

describe('Version History ▸ a damaged list of versions', () => {
  it('is kept beside the new one, not written over, when a version is added', async () => {
    for (const bad of ['{"versions": [ damaged', '{"versions": {}}', '{"versions": [{"file": 5}]}']) {
      let now = 1_000_000;
      const store = memoryStore(() => now);
      const v = new Versions(store, () => now);
      const path = '/files/report.cdxml';
      await v.add(path, bytes('one'), 'saved', opts);
      const key = `versions/${fileKey(path)}/index.json`;
      await store.put(key, bytes(bad));
      now += 60_000;
      await v.add(path, bytes('two'), 'saved', opts);
      // (the damaged list kept under its own name, for the copies it names; versions are kept again)
      expect(new TextDecoder().decode((await store.get(`versions/${fileKey(path)}/index-damaged-${now}.json`))!)).toBe(bad);
      expect((await v.list(path)).length).toBe(1);
    }
  });
});

describe('Version History ▸ tidying a list that pruning empties', () => {
  it('keeps the folder when it holds a copy the list does not name', async () => {
    let now = 1_000_000;
    const store = memoryStore(() => now);
    const v = new Versions(store, () => now);
    const path = '/files/report.cdxml';
    await v.add(path, bytes('one'), 'saved', opts);
    now += 35 * 86_400_000;
    // a recent copy whose list write failed: in the folder, not in the list
    await store.put(`versions/${fileKey(path)}/unlisted-copy.cdxml`, bytes('recent'));
    now += 5 * 86_400_000;
    await v.tidy({ keep: 5, days: 30 });
    expect(await store.get(`versions/${fileKey(path)}/unlisted-copy.cdxml`)).not.toBeNull();
    // once the unlisted copy ages past the limit, tidy removes it and the empty folder
    now += 35 * 86_400_000;
    await v.tidy({ keep: 5, days: 30 });
    expect(await store.get(`versions/${fileKey(path)}/unlisted-copy.cdxml`)).toBeNull();
    expect(await store.list(`versions/${fileKey(path)}`)).toEqual([]);
  });
});

describe('Restart copies and backups ▸ what is never taken for gone', () => {
  it('stops AutoSave when a path cannot be checked before the first save, but allows a truly missing path', async () => {
    const tab = { id: 1, name: 'a.cdxml', mode: 'drawing', ref: { kind: 'path', path: '/w/a.cdxml' }, stamp: null, dirty: true } as unknown as Tab;
    const ws = { tabs: [tab], fileTabs: [tab], token: () => 1, canAutoSave: () => true } as unknown as Workspace;
    const prefs = { ...DEFAULT_KEEP, versionsKeep: 10, versionsDays: 0, recoveryMinutes: 0 };
    const keeper = new Keeper({ ws, prefs: () => prefs, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore());
    probe.pathFound = 'throw';
    expect(await keeper.beforeWrite(tab, tab.ref, tab.name, 'autosaved')).toBe('stop');
    const gone = { id: 2, name: 'gone.cdxml', mode: 'drawing', ref: { kind: 'path', path: '/w/gone.cdxml' }, stamp: null, dirty: true } as unknown as Tab;
    probe.pathFound = false;
    expect(await keeper.beforeWrite(gone, gone.ref, gone.name, 'autosaved')).toBe('go');
  });

  it('strips unsecured from an unreadable restart copy left behind so settleRestart keeps it', async () => {
    const mem = memoryStore();
    await mem.put('restart/tab-1.cdxml', bytes('unsaved'));
    await mem.put('restart/tabs.json', bytes(JSON.stringify({
      kind: 'restart', made: 1_700_000_000_000,
      tabs: [{ name: 'a.cdxml', mode: 'drawing', path: null, stamp: null, copy: 'tab-1.cdxml', unsecured: true }],
      active: 0, tries: MAX_TRIES,
    })));
    const store: KeepStore = {
      ...mem,
      get: async (k) => (k === 'restart/tab-1.cdxml' ? Promise.reject(new Error('permission denied')) : mem.get(k)),
    };
    await reopenAfterRestart({} as Workspace, store, {} as RestartHooks);
    const left = JSON.parse(new TextDecoder().decode((await mem.get('restart/tabs.json'))!)) as { tabs: { unsecured?: boolean }[] };
    expect(left.tabs[0].unsecured).toBeUndefined();
    await settleRestart(mem);
    expect(await mem.get('restart/tab-1.cdxml')).not.toBeNull();
  });

  it('keeps all earlier versions when restoring a version with Version History switched off', async () => {
    const tab = { id: 1, name: 'a.cdxml', mode: 'drawing', ref: { kind: 'path', path: '/w/a.cdxml' }, stamp: null, dirty: true } as unknown as Tab;
    const ws = {
      tabs: [tab], fileTabs: [tab], token: () => 1, canAutoSave: () => false,
      copyOf: async () => ({ name: 'a.cdxml', data: bytes('current') }), token: () => 0,
      openAs: async () => tab,
    } as unknown as Workspace;
    let now = 1_700_000_000_000;
    const prefs = { ...DEFAULT_KEEP, versionsKeep: 0, versionsDays: 0, recoveryMinutes: 0 };
    const keeper = new Keeper({ ws, prefs: () => prefs, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore(() => now));
    (keeper.versions as unknown as { now: () => number }).now = () => (now += 60_000);
    await keeper.versions.add('/w/a.cdxml', bytes('v1'), 'saved', { keep: 10, days: 0, ext: 'cdxml' });
    await keeper.versions.add('/w/a.cdxml', bytes('v2'), 'saved', { keep: 10, days: 0, ext: 'cdxml' });
    const [, old] = await keeper.versions.list('/w/a.cdxml');
    expect(await (keeper as unknown as { restoreVersion(t: Tab, k: string, v: unknown): Promise<boolean> }).restoreVersion(tab, '/w/a.cdxml', old)).toBe(true);
    expect((await keeper.versions.list('/w/a.cdxml')).length).toBe(3);
  });
});
