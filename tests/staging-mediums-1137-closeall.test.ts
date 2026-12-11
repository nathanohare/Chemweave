// @vitest-environment jsdom
//
// Closing the window (outside review of #1137, the high already on staging): a tab answered first and
// changed again while a later tab's slow save is written is asked about again, not closed unsaved
// with its recovery copies deleted.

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
import { Workspace, type WorkspaceHooks, type Tab } from '../src/workspace';

const hooks: WorkspaceHooks = {
  leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
  pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
  measure: (t: string, s: number) => t.length * s * 0.5,
  sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
  documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array([1]) },
};

describe('Closing the window ▸ an earlier tab changed while a later tab is saved', () => {
  for (const first of ['save', 'discard'] as const) {
    it(`is asked about again (first answered ${first === 'save' ? 'Save' : 'Don’t Save'})`, { timeout: 3000 }, async () => {
      asked.length = 0;
      const ws = new Workspace(new Doc(), hooks);
      const a = ws.newDocument(), b = ws.newDocument();
      Object.assign(a, { name: 'a.docx', dirty: true });
      Object.assign(b, { name: 'b.docx', dirty: true });
      ws.drop(ws.tabs.find((t) => t !== a && t !== b)!);
      let release!: () => void;
      const gate = new Promise<void>((r) => { release = r; });
      // (b's save is slow; a is changed while it is written)
      ws.save = async (t: Tab = ws.active) => {
        if (t === b) { await gate; }
        t.dirty = false;
        return true;
      };
      answers.length = 0;
      answers.push(first, 'save', 'cancel');
      const closing = ws.closeAll();
      await new Promise((r) => setTimeout(r, 10));
      a.document!.edits++;
      a.dirty = true;
      a.changes++;
      release();
      expect(await closing).toBe(false);
      expect(asked).toEqual(['a.docx', 'b.docx', 'a.docx']);
    });
  }
});
