// @vitest-environment jsdom
//
// Batch 1053: Restore Version when another tab is brought to the front while it works, and closing
// the window while a save is being written. Tabs, stores and files are built in the test.

import { describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: async () => { throw new Error('no desktop'); } }));
vi.mock('../src/ui/keep-ui', async (orig) => ({ ...(await orig<typeof import('../src/ui/keep-ui')>()), choose: vi.fn(async () => 1) }));

import { Doc } from '../src/model';
import { newDocument } from '../src/document/document';
import { Keeper } from '../src/keep/keeper';
import { memoryStore } from '../src/keep/store';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import { Workspace, type Tab, type WorkspaceHooks } from '../src/workspace';

const bytes = (s: string) => new TextEncoder().encode(s);

describe('Version History ▸ Restore Version while another tab comes to the front', () => {
  it('opens the restored version behind the tab showing, not in front of it', async () => {
    const tab = { id: 1, name: 'a.cdxml', ref: { kind: 'path', path: '/w/a.cdxml' }, stamp: null, dirty: true } as unknown as Tab;
    const asked: { behind?: boolean; replace?: Tab }[] = [];
    const ws = {
      tabs: [tab], fileTabs: [tab],
      copyOf: async () => ({ name: 'a.cdxml', data: bytes('now') }), token: () => 0,
      openAs: async (_b: Uint8Array, _f: string, as: { behind?: boolean; replace?: Tab }) => { asked.push(as); return tab; },
    } as unknown as Workspace;
    const prefs = { ...DEFAULT_KEEP, versionsKeep: 30, versionsDays: 0, autoSave: false, recoveryMinutes: 0 };
    const said: string[] = [];
    const keeper = new Keeper({ ws, prefs: () => prefs, setPrefs: () => {}, flash: (m: string) => { said.push(m); }, refresh: () => {} }, memoryStore());
    await keeper.versions.add('/w/a.cdxml', bytes('one'), 'saved', { keep: 30, days: 0, ext: 'cdxml' });
    const v = (await keeper.versions.list('/w/a.cdxml'))[0];
    const restore = (keeper as unknown as { restoreVersion(t: Tab, k: string, v: unknown): Promise<boolean> }).restoreVersion.bind(keeper);
    expect(await restore(tab, '/w/a.cdxml', v)).toBe(true);
    // (the workspace keeps it behind only when the tab it replaces isn't the one showing by then)
    expect(asked[0]).toMatchObject({ replace: tab, behind: true });
    // (restored behind the tab showing: the message names the tab)
    expect(said.join(' ')).toContain('Restored a.cdxml to the version from');
  });
});

describe('Closing the window ▸ while a save is being written', () => {
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure: (t: string, s: number) => t.length * s * 0.5,
    sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array([1]) },
  };

  it('waits for the save to finish before the window goes', { timeout: 3000 }, async () => {
    const ws = new Workspace(new Doc(), hooks);
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    (ws as unknown as { writing: Map<unknown, Promise<unknown>> }).writing.set(ws.active, gate);
    let done = false;
    const closing = ws.closeAll().then((ok) => { done = true; return ok; });
    await new Promise((r) => setTimeout(r, 20));
    expect(done).toBe(false);
    release();
    expect(await closing).toBe(true);
  });

  it('waits too for a save started while it waits', { timeout: 3000 }, async () => {
    const ws = new Workspace(new Doc(), hooks);
    const writing = (ws as unknown as { writing: Map<unknown, Promise<unknown>> }).writing;
    let releaseFirst!: () => void, releaseNext!: () => void;
    writing.set(ws.active, new Promise<void>((r) => { releaseFirst = r; }).then(() => {
      // (the first save over, another starts: AutoSave's, say)
      writing.delete(ws.active);
      writing.set('another tab', new Promise<void>((r) => { releaseNext = r; }));
    }));
    let done = false;
    const closing = ws.closeAll().then((ok) => { done = true; return ok; });
    releaseFirst();
    await new Promise((r) => setTimeout(r, 20));
    expect(done).toBe(false);
    releaseNext();
    expect(await closing).toBe(true);
  });

  it('closes anyway once the wait for a save that never ends runs out', { timeout: 3000 }, async () => {
    const ws = new Workspace(new Doc(), hooks);
    (ws as unknown as { closeWait: number }).closeWait = 20;
    (ws as unknown as { writing: Map<unknown, Promise<unknown>> }).writing.set(ws.active, new Promise(() => {}));
    expect(await ws.closeAll()).toBe(true);
  });
});
