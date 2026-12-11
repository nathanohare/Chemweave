// @vitest-environment jsdom
//
// Coordinators #1097 (outside review of the staging change for closing the window while a save is
// being written), the medium item: a change made while the window waits is asked about too.

import { describe, expect, it, vi } from 'vitest';

const asked: string[] = [];
const answers: ('save' | 'discard' | 'cancel')[] = [];
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: async () => { throw new Error('no desktop'); } }));
vi.mock('../src/io/files', async (orig) => ({
  ...(await orig<typeof import('../src/io/files')>()),
  askSaveChanges: async (name: string) => { asked.push(name); return answers.shift() ?? 'cancel'; },
}));

import { Doc } from '../src/model';
import { newDocument } from '../src/document/document';
import { Workspace, type WorkspaceHooks } from '../src/workspace';

const hooks: WorkspaceHooks = {
  leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
  pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
  measure: (t: string, s: number) => t.length * s * 0.5,
  sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
  documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array([1]) },
};

describe('Closing the window ▸ a change made while it waits for a save', () => {
  it('asks about it, and stays open on Cancel', { timeout: 3000 }, async () => {
    const host = new Doc();
    const ws = new Workspace(host, hooks);
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    (ws as unknown as { writing: Map<unknown, Promise<unknown>> }).writing.set(ws.active, gate);
    expect(ws.active.dirty).toBe(false);
    const closing = ws.closeAll();
    await new Promise((r) => setTimeout(r, 10));
    // (typed while the window waits: the tab was clean when the window was asked to close)
    host.edit('Draw', () => host.addAtom(0, 0, 6));
    release();
    expect(await closing).toBe(false);
    expect(asked).toEqual([ws.active.name]);
  });

  it('asks again about a tab answered Don\u2019t Save and changed while it waits', { timeout: 3000 }, async () => {
    asked.length = 0;
    const host = new Doc();
    const ws = new Workspace(host, hooks);
    host.edit('Draw', () => host.addAtom(0, 0, 6));
    ws.noteChange();
    expect(ws.active.dirty).toBe(true);
    let release!: () => void;
    (ws as unknown as { writing: Map<unknown, Promise<unknown>> }).writing.set('another tab', new Promise<void>((r) => { release = r; }));
    answers.push('discard');
    const closing = ws.closeAll();
    await new Promise((r) => setTimeout(r, 10));
    host.edit('Draw', () => host.addAtom(14, 0, 6));
    release();
    expect(await closing).toBe(false);
    expect(asked).toEqual([ws.active.name, ws.active.name]);
  });
});
