// @vitest-environment jsdom
//
// A 3-D molfile opened twice while the chemistry engine is still laying out the first copy (an outside
// review of #920): the second open goes to the tab the first one made, so there are never two tabs
// editing the same file.

import { describe, it, expect, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => false,
  invoke: async (cmd: string) => {
    if (cmd === 'file_stamp') return { modified: 1, size: 1 };
    throw new Error('unexpected ' + cmd);
  },
}));

import { Doc } from '../src/model';
import { newDocument } from '../src/document/document';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import { Workbook } from '../src/sheet/workbook';

// a molfile with its atoms off the page's plane (the header says 3D), so it goes to the engine first
const MOL = ['methanol', '  test              3D', '', '  2  1  0  0  0  0  0  0  0  0999 V2000',
  '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
  '    1.3000    0.0000    0.5000 O   0  0  0  0  0  0  0  0  0  0  0  0',
  '  1  2  1  0', 'M  END', ''].join('\n');

describe('opening the same 3-D molfile twice', () => {
  it('makes one tab, even when the second open starts while the engine works on the first', async () => {
    let release!: () => void;
    const held = new Promise<void>((r) => { release = r; });
    const hooks: WorkspaceHooks = {
      leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
      pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
      measure: (t: string, s: number) => t.length * s * 0.5,
      sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
      documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array() },
      // the engine: each request waits until released
      flattenMolfile: async (molblock) => { await held; return { molblock, flattened: false, failed: false }; },
    };
    const ws = new Workspace(new Doc(), hooks);
    const bytes = new TextEncoder().encode(MOL);
    const ref = { kind: 'path' as const, path: '/work/methanol.mol' };
    const a = ws.openBytes(bytes, 'methanol.mol', ref), b = ws.openBytes(bytes, 'methanol.mol', ref);
    release();
    expect(await a).toBe(true);
    expect(await b).toBe(true);
    expect(ws.tabs.filter((t) => t.ref.kind === 'path' && t.ref.path === ref.path)).toHaveLength(1);
  });

  it('makes one tab for any file read in a moment: an SD file opened as a sheet, a document', async () => {
    let release!: () => void;
    const held = new Promise<void>((r) => { release = r; });
    const hooks: WorkspaceHooks = {
      leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
      pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
      measure: (t: string, s: number) => t.length * s * 0.5,
      // (reading waits until released)
      sheets: { read: async () => { await held; return { book: new Workbook(['Sheet1']), warnings: [] }; }, write: async () => '' },
      documents: { read: async () => { await held; return { doc: newDocument(), warnings: [] }; }, write: async () => new Uint8Array() },
    };
    const ws = new Workspace(new Doc(), hooks);
    const sdf = { kind: 'path' as const, path: '/work/set.sdf' }, rtf = { kind: 'path' as const, path: '/work/notes.rtf' };
    const sdBytes = new TextEncoder().encode(MOL + '$$$$\n'), rtfBytes = new TextEncoder().encode('{\\rtf1 Example}');
    const runs = [ws.openBytes(sdBytes, 'set.sdf', sdf), ws.openBytes(sdBytes, 'set.sdf', sdf), ws.openBytes(rtfBytes, 'notes.rtf', rtf), ws.openBytes(rtfBytes, 'notes.rtf', rtf)];
    release();
    expect(await Promise.all(runs)).toEqual([true, true, true, true]);
    for (const ref of [sdf, rtf]) expect(ws.tabs.filter((t) => t.ref.kind === 'path' && t.ref.path === ref.path), ref.path).toHaveLength(1);
  });
});
