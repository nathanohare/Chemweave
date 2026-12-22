// @vitest-environment jsdom
//
// Batch 1165: a workbook changed on disk, or a version of it restored, while a cell is being typed
// in. Every workbook here is made in the test; there is no disk.

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => false,
  invoke: async () => { throw new Error('no disk here'); },
}));
const asked = vi.hoisted(() => [] as string[]);
vi.mock('../src/ui/keep-ui', async (orig) => ({
  ...(await orig<typeof import('../src/ui/keep-ui')>()),
  choose: vi.fn(async (title: string) => { asked.push(title); return 1; }),
}));

import { Doc } from '../src/model';
import { newDocument } from '../src/document/document';
import { Workbook } from '../src/sheet/workbook';
import { Workspace, type WorkspaceHooks, type Tab } from '../src/workspace';
import { Keeper } from '../src/keep/keeper';
import { memoryStore } from '../src/keep/store';
import { DEFAULT_KEEP } from '../src/keep/prefs';

const bytes = new Uint8Array([80, 75, 3, 4]);
const measure = (t: string, s: number) => t.length * s * 0.5;

function workspace(over: Partial<WorkspaceHooks> = {}) {
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure,
    sheets: { read: async () => ({ book: new Workbook(), warnings: [] }), write: async () => '' },
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array([1]) },
    ...over,
  } as WorkspaceHooks;
  return new Workspace(new Doc(), hooks);
}
const reloadOf = (ws: Workspace, old: Tab) =>
  ws.openAs(bytes, 'data.xlsx', { name: 'data.xlsx', ref: old.ref, dirty: false, stamp: null, replace: old, behind: true });

afterEach(() => { asked.length = 0; document.body.replaceChildren(); });

describe('a workbook reloaded while a cell is typed in', () => {
  for (const other of [false, true]) {
    it(`waits, and leaves the typing alone, in ${other ? 'another window of it' : 'its own tab'}`, async () => {
      let typing = false;
      let go!: () => void;
      const held = new Promise<void>((r) => { go = r; });
      const leave = vi.fn();
      const ws = workspace({ leave, typingCell: () => typing, sheets: { read: async () => { await held; return { book: new Workbook(), warnings: [] }; }, write: async () => '' } } as Partial<WorkspaceHooks>);
      const sheet = ws.newSheet();
      Object.assign(sheet, { ref: { kind: 'path', path: '/files/data.xlsx' }, name: 'data.xlsx' });
      const book = sheet.book;
      if (other) ws.newWindow();
      const shown = ws.active;
      leave.mockClear();
      // typing starts while the file is being read
      const done = reloadOf(ws, sheet);
      typing = true;
      go();
      expect(await done).toBeNull();
      expect(ws.active).toBe(shown);
      expect(sheet.book).toBe(book);
      expect(ws.tabs).toContain(sheet);
      expect(leave).not.toHaveBeenCalled();
      // finished: reloaded then
      typing = false;
      expect(await reloadOf(ws, sheet)).not.toBeNull();
      expect(ws.tabs).not.toContain(sheet);
    });
  }
  it('is reloaded when the cell typed in is another workbook\'s', async () => {
    const ws = workspace({ typingCell: () => true });
    const sheet = ws.newSheet();
    ws.newSheet();
    expect(await reloadOf(ws, sheet)).not.toBeNull();
    expect(ws.tabs).not.toContain(sheet);
  });
});

describe('Restore Version while a cell is typed in', () => {
  it('says to finish the typing, and restores nothing', async () => {
    const ws = workspace({ typingCell: () => true });
    const sheet = ws.newSheet();
    const flashes: string[] = [];
    const prefs = { ...DEFAULT_KEEP, recoveryMinutes: 0, lockFiles: false };
    const keeper = new Keeper({ ws, prefs: () => prefs, setPrefs: () => {}, flash: (m: string) => { flashes.push(m); }, refresh: () => {} } as never, memoryStore());
    const k = keeper as unknown as { versions: { read: unknown }; restoreVersion(t: Tab, key: string, v: object): Promise<boolean> };
    k.versions.read = async () => bytes;
    expect(await k.restoreVersion(sheet, 'key', { at: 1000, file: '1.xlsx' })).toBe(false);
    expect(ws.tabs).toContain(sheet);
    expect(asked).toEqual([]);
    expect(flashes.at(-1)).toMatch(/finish typing in the cell/);
  });
});
