// @vitest-environment jsdom
//
// App shell fixes in the workspace: a workspace that lists a workspace that lists the first again.

import { describe, it, expect, vi } from 'vitest';

const disk = new Map<string, Uint8Array>();
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => false,
  invoke: async (cmd: string, args: unknown) => {
    const a = args as Record<string, string>;
    if (cmd === 'read_binary_file') {
      const b = disk.get(a.path);
      if (!b) throw new Error('not found');
      return b.slice().buffer;
    }
    if (cmd === 'path_exists') return disk.has(a.path);
    throw new Error('unexpected ' + cmd);
  },
}));

import { Doc } from '../src/model';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import { writeCdxml } from '../src/io/cdxml-write';
import { workspaceText } from '../src/io/workspace-file';

const measure = (t: string, s: number) => t.length * s * 0.5;
const enc = (t: string) => new TextEncoder().encode(t);

function workspace() {
  const flashes: string[] = [];
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: (m) => flashes.push(m),
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure,
    sheets: { read: async () => { throw new Error('no sheets here'); }, write: async () => '' },
    documents: { read: async () => { throw new Error('no documents here'); }, write: async () => new Uint8Array() },
  };
  return { ws: new Workspace(new Doc(), hooks), flashes };
}

describe('Open Workspace on workspaces that list each other', () => {
  it('opens each once, and says the one that came round again was not opened again', async () => {
    const d = new Doc();
    d.bulk(() => { const a = d.addAtom(0, 0, 6), b = d.addAtom(14, 8, 8); d.addBond(a.id, b.id, 1); });
    disk.clear();
    disk.set('/home/n/ws/a.cdxml', enc(writeCdxml(d, { name: 'a.cdxml', textMeasure: measure })));
    const A = workspaceText({ tabs: [{ file: 'a.cdxml' }, { file: 'B.ciworkspace' }], active: 0 });
    const B = workspaceText({ tabs: [{ file: 'A.ciworkspace' }], active: 0 });
    disk.set('/home/n/ws/A.ciworkspace', enc(A));
    disk.set('/home/n/ws/B.ciworkspace', enc(B));
    const { ws, flashes } = workspace();
    // (a stack overflow, or never finishing, is what the unguarded code does)
    await ws.openBytes(enc(A), 'A.ciworkspace', { kind: 'path', path: '/home/n/ws/A.ciworkspace' });
    expect(ws.tabs.map((t) => t.name)).toEqual(['a.cdxml']);
    expect(flashes.some((m) => /already being opened/.test(m))).toBe(true);
  });

  it('can open the same workspace again afterwards, and keeps its quiet state straight', async () => {
    disk.clear();
    const { ws } = workspace();
    const text = workspaceText({ tabs: [], active: 0 });
    await ws.openWorkspace(text, '/home/n/ws/E.ciworkspace');
    await ws.openWorkspace(text, '/home/n/ws/E.ciworkspace');
    expect(ws.workspacePath).toBe('/home/n/ws/E.ciworkspace');
  });
});
