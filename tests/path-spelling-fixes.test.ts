// @vitest-environment jsdom
//
// Paths compared the way the computer's file system does (io/same-path.ts): a workspace's file
// already open under another spelling of its path is that tab, and a file's lock stays while
// another tab has the same file open under another spelling.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const disk = new Map<string, Uint8Array>();
const removed: string[] = [];
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: unknown) => {
    const a = args as Record<string, string>;
    if (cmd === 'read_binary_file') {
      const b = disk.get(a.path);
      if (!b) throw new Error('not found');
      return b.slice().buffer;
    }
    if (cmd === 'write_lock_file') { disk.set(a.path, new TextEncoder().encode(a.contents)); return; }
    if (cmd === 'remove_lock_file') { removed.push(a.path); disk.delete(a.path); return; }
    if (cmd === 'path_exists' || cmd === 'path_found') return disk.has(a.path);
    if (cmd === 'file_held') return false;
    if (cmd === 'file_stamp') return null;
    if (cmd === 'who_am_i') return { user: 'jdoe', host: 'EXAMPLE-PC' };
    throw new Error('unexpected ' + cmd);
  },
}));

import { Doc } from '../src/model';
import { newDocument } from '../src/document/document';
import { Workspace, type Tab, type WorkspaceHooks } from '../src/workspace';
import { writeCdxml } from '../src/io/cdxml-write';
import { workspaceText } from '../src/io/workspace-file';
import { Keeper } from '../src/keep/keeper';
import { memoryStore } from '../src/keep/store';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import { lockPath } from '../src/keep/shared';

const measure = (t: string, s: number) => t.length * s * 0.5;
const enc = (t: string) => new TextEncoder().encode(t);
const realAgent = navigator.userAgent;
const agent = (ua: string) => Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true });
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';
afterEach(() => agent(realAgent));

function workspace() {
  const flashes: string[] = [];
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: (m) => flashes.push(m),
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure,
    sheets: { read: async () => { throw new Error('no sheets here'); }, write: async () => '' },
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array() },
  };
  return { ws: new Workspace(new Doc(), hooks), flashes };
}

describe('Open Workspace for a file already open under another spelling of its path', () => {
  it('counts the tab already there, on Windows', async () => {
    agent(WINDOWS);
    const d = new Doc();
    d.bulk(() => { const a = d.addAtom(0, 0, 6), b = d.addAtom(14, 8, 8); d.addBond(a.id, b.id, 1); });
    const bytes = enc(writeCdxml(d, { name: 'a.cdxml', textMeasure: measure }));
    disk.clear();
    disk.set('C:\\Work\\a.cdxml', bytes);
    const { ws, flashes } = workspace();
    await ws.openBytes(bytes, 'A.cdxml', { kind: 'path', path: 'c:/work/A.cdxml' });
    await ws.openWorkspace(workspaceText({ tabs: [{ file: 'a.cdxml' }], active: 0 }), 'C:\\Work\\P.ciworkspace');
    expect(ws.tabs.filter((t) => t.ref.kind === 'path')).toHaveLength(1);
    expect(flashes.at(-1)).toMatch(/: 1 file\./);
  });
});

describe('a file locked from two tabs, spelled two ways', () => {
  it('keeps the lock when one tab closes while the other has the file open, on Windows', async () => {
    agent(WINDOWS);
    disk.clear();
    removed.length = 0;
    const one = { id: 1, name: 'A.cdxml', ref: { kind: 'path', path: 'C:\\Work\\A.cdxml' } } as unknown as Tab;
    const two = { id: 2, name: 'a.cdxml', ref: { kind: 'path', path: 'c:/work/a.cdxml' } } as unknown as Tab;
    const ws = { tabs: [one, two], fileTabs: [one, two] } as unknown as Workspace;
    const prefs = { ...DEFAULT_KEEP, warnOpenElsewhere: true, lockFiles: true };
    const keeper = new Keeper({ ws, prefs: () => prefs, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore());
    await keeper.lockFor(one, 'C:\\Work\\A.cdxml');
    expect(disk.has(lockPath('C:\\Work\\A.cdxml'))).toBe(true);
    await keeper.unlockFor(one, 'C:\\Work\\A.cdxml');
    expect(removed).toEqual([]);
  });

  it('(the same, on Linux, where the two spellings are two files) takes the lock away', async () => {
    agent('Mozilla/5.0 (X11; Linux x86_64)');
    disk.clear();
    removed.length = 0;
    const one = { id: 1, name: 'A.cdxml', ref: { kind: 'path', path: '/w/A.cdxml' } } as unknown as Tab;
    const two = { id: 2, name: 'a.cdxml', ref: { kind: 'path', path: '/w/a.cdxml' } } as unknown as Tab;
    const ws = { tabs: [one, two], fileTabs: [one, two] } as unknown as Workspace;
    const prefs = { ...DEFAULT_KEEP, warnOpenElsewhere: true, lockFiles: true };
    const keeper = new Keeper({ ws, prefs: () => prefs, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore());
    await keeper.lockFor(one, '/w/A.cdxml');
    await keeper.unlockFor(one, '/w/A.cdxml');
    expect(removed).toEqual([lockPath('/w/A.cdxml')]);
  });
});

describe('every comparison of two files\' paths in the shell uses the shared one', () => {
  const read = (f: string) => readFileSync(join(__dirname, '..', f), 'utf8');
  it('the restore check, the lock lookup and the workspace lookup do not compare with ===', () => {
    const keeper = read('src/keep/keeper.ts');
    expect(keeper).not.toMatch(/o\.ref\.path === /);
    expect(keeper).toContain("samePath(o.ref.path, t.path!)");
    expect(read('src/workspace.ts')).not.toMatch(/t\.ref\.path === full/);
  });
  it('the app\'s own folderKey and samePath are the shared ones', () => {
    const main = read('src/main.ts');
    expect(main).toMatch(/import \{ (?:PathMap, )?pathKey, samePath \} from '\.\/io\/same-path'/);
    expect(main).not.toMatch(/const samePath = /);
  });
});
