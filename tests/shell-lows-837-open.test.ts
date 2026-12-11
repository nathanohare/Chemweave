// @vitest-environment jsdom
//
// Batch 837, opening a file: the stamp a tab keeps (when the file was last changed, and its size,
// which the next save compares with the file on disk) is taken before the file is read, so a change
// another program writes just after the read is seen at that save instead of being written over.

import { describe, expect, it, vi } from 'vitest';

// a file on disk whose stamp moves on each time it is read (another program writing it just after)
const disk = vi.hoisted(() => ({ files: new Map<string, Uint8Array>(), version: 1 }));
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => false,
  invoke: async (cmd: string, args: unknown) => {
    const a = args as Record<string, string>;
    if (cmd === 'read_binary_file') {
      const b = disk.files.get(a.path);
      if (!b) throw new Error('not found');
      disk.version++;
      return b.slice().buffer;
    }
    if (cmd === 'file_stamp') return disk.files.has(a.path) ? { modified: disk.version, size: 100 + disk.version } : null;
    throw new Error('unexpected ' + cmd);
  },
}));

import { Doc } from '../src/model';
import { newDocument } from '../src/document/document';
import { writeCdxml } from '../src/io/cdxml-write';
import { Workspace, type WorkspaceHooks } from '../src/workspace';

const measure = (t: string, s: number) => t.length * s * 0.5;

function workspace() {
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure,
    sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array() },
  } as unknown as WorkspaceHooks;
  return new Workspace(new Doc(), hooks);
}

describe('Opening a file ▸ the stamp the tab keeps', () => {
  it('is the file’s as it was before it was read, not after', async () => {
    const path = '/home/jdoe/Scheme 1.cdxml';
    const d = new Doc();
    d.edit('draw', () => d.addAtom(10, 10));
    disk.files.set(path, new TextEncoder().encode(writeCdxml(d, { name: 'x.cdxml', textMeasure: measure })));
    disk.version = 1;
    const ws = workspace();
    expect(await ws.openPath(path)).toBe(true);
    expect(ws.active.ref).toEqual({ kind: 'path', path });
    expect(ws.active.stamp).toEqual({ modified: 1, size: 101 });
  });
});
