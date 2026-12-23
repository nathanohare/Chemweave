// @vitest-environment jsdom
//
// The outside review of the SI unpack, link and Check NMR Data changes: a workspace opened from a
// link that lists files on another computer. Every file here is built in the test; the disk is a map.
import { afterEach, describe, expect, it, vi } from 'vitest';

const disk = new Map<string, Uint8Array>();
const reads: string[] = [];
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: unknown) => {
    const a = args as Record<string, string>;
    if (cmd === 'read_binary_file') {
      reads.push(a.path);
      const b = disk.get(a.path);
      if (!b) throw new Error('not found');
      return b.slice().buffer;
    }
    if (cmd === 'write_lock_file' || cmd === 'remove_lock_file') return;
    if (cmd === 'path_exists') return disk.has(a.path);
    if (cmd === 'file_held') return false;
    // (the desktop app's own look at a path not written as a share's: none here is on one)
    if (cmd === 'path_on_network') return false;
    if (cmd === 'file_stamp') return null;
    if (cmd === 'who_am_i') return { user: 'jdoe', host: 'EXAMPLE-PC' };
    throw new Error('unexpected ' + cmd);
  },
}));

// (the desktop app's question is drawn by the page: window.confirm gives a promise there, not an answer)
const dialog = vi.hoisted(() => ({ ask: vi.fn(async (_title: string, _message: string) => 'cancel') }));
vi.mock('../src/ui/ask', () => ({ ask: async () => null, askChoice: dialog.ask }));

import { Doc } from '../src/model';
import { newDocument } from '../src/document/document';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import { writeCdxml } from '../src/io/cdxml-write';
import { workspaceText } from '../src/io/workspace-file';

const measure = (t: string, s: number) => t.length * s * 0.5;
const realAgent = navigator.userAgent;
const agent = (ua: string) => Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true });
afterEach(() => { agent(realAgent); vi.restoreAllMocks(); disk.clear(); reads.length = 0; });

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

function drawing(): Uint8Array {
  const d = new Doc();
  d.bulk(() => { d.addAtom(0, 0, 6); });
  return new TextEncoder().encode(writeCdxml(d, { name: 'a.cdxml', textMeasure: measure }));
}

describe('A workspace opened from a link ▸ files it lists on another computer', () => {
  const FAR = '\\\\server\\share\\b.cdxml';
  function setUp() {
    agent('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
    disk.set('C:\\Work\\a.cdxml', drawing());
    disk.set(FAR, drawing());
    return workspaceText({ tabs: [{ file: 'a.cdxml' }, { file: FAR }], active: 0 });
  }

  it('asks first, and reads none of them on No', async () => {
    const text = setUp();
    const ask = dialog.ask.mockClear().mockResolvedValue('cancel');
    const { ws, flashes } = workspace();
    ws.fromLink = 1;
    await ws.openWorkspace(text, 'C:\\Work\\P.ciworkspace');
    expect(ask).toHaveBeenCalledTimes(1);
    expect(String(ask.mock.calls[0][1])).toContain(FAR);
    expect(ask.mock.calls[0][0]).toBe('Open This File?');
    expect(String(ask.mock.calls[0][1])).toMatch(/lists a file on[^]*Open it\?/);
    expect(reads).not.toContain(FAR);
    expect(reads).toContain('C:\\Work\\a.cdxml');
    expect(flashes.at(-1)).toMatch(/Not opened \(on another computer\)/);
  });

  it('opens them on Yes, and asks again when the person opens the same workspace (a yes is for that link alone)', async () => {
    const text = setUp();
    const ask = dialog.ask.mockClear().mockResolvedValue('open');
    const { ws } = workspace();
    ws.fromLink = 1;
    await ws.openWorkspace(text, 'C:\\Work\\P.ciworkspace');
    expect(reads).toContain(FAR);
    ws.fromLink = 0;
    ask.mockClear();
    reads.length = 0;
    const other = workspace().ws;
    await other.openWorkspace(text, 'C:\\Work\\P.ciworkspace');
    expect(ask).toHaveBeenCalledTimes(1);
    expect(reads).toContain(FAR);
  });

  it('knows a network path in each way it is written', async () => {
    // (loaded here: on a branch without it, only this test fails)
    const { networkPath } = await import('../src/io/path-name') as unknown as { networkPath(p: string): boolean };
    for (const p of ['\\\\server\\share\\a.cdxml', '//server/share/a.cdxml', ' \\\\server\\a', '\\??\\UNC\\server\\a']) expect(networkPath(p)).toBe(true);
    for (const p of ['C:\\Work\\a.cdxml', '/home/jdoe/a.cdxml', 'a.cdxml']) expect(networkPath(p)).toBe(false);
  });
});
