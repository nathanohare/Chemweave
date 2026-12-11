// @vitest-environment jsdom
//
// The rule 6 review of the second batch of staging fixes: what those fixes still left open.
import { describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: async () => { throw new Error('no desktop'); } }));

import { Doc } from '../src/model';
import { newDocument } from '../src/document/document';
import { Workspace, type WorkspaceHooks, type Tab } from '../src/workspace';
import { ACS_1996 } from '../src/style';

// ethane, written by hand (two carbons, one bond)
const ETHANE = '\n  hand\n\n  2  1  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n    1.5000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n  1  2  1  0  0  0  0\nM  END\n';

describe('Reload ▸ a structure being drawn in another window of the document showing', () => {
  it('is checked before the window is left, so it is not ended into the copy dropped', async () => {
    let main!: Tab, drawing = false;
    const leave = vi.fn();
    const hooks: WorkspaceHooks = {
      leave, enter: () => {}, changed: () => {}, flash: () => {},
      pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
      measure: (t: string, s: number) => t.length * s * 0.5,
      sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
      documents: { read: async () => { drawing = true; return { doc: newDocument(), warnings: [] }; }, write: async () => new Uint8Array([1]) },
      drawingStructure: () => drawing,
    };
    const ws = new Workspace(new Doc(), hooks);
    main = ws.newDocument();
    Object.assign(main, { ref: { kind: 'path', path: '/files/report.docx' }, name: 'report.docx' });
    const other = ws.newWindow()!;
    ws.activate(other);
    leave.mockClear();
    // (a structure is started while the copy is read: Restore Version passes no `still`)
    const t = await ws.openAs(new Uint8Array([80, 75, 3, 4]), 'report.docx', { name: 'report.docx', ref: main.ref, dirty: true, stamp: null, replace: main, behind: true });
    expect(t).toBeNull();
    expect(leave).not.toHaveBeenCalledWith(other);
    expect(ws.tabs).toContain(main);
  });
});

describe('Batch Convert ▸ a SMILES file with CXSMILES parts a drawing leaves out', () => {
  it('counts the structures whose parts were left out, to say so', async () => {
    const { readBatchFile } = await import('../src/io/batch-convert');
    const deps = { style: ACS_1996, smilesToMol: async () => ETHANE, molToSmiles: async () => 'CC' };
    // poly(ethylene) repeat unit with polymer brackets (Daylight CXSMILES Sg field), and plain ethane
    const got = await readBatchFile('x.smi', new TextEncoder().encode('*CC* |Sg:n:1,2::ht| polyethylene\nCC ethane\n'), deps);
    expect(got.items.length).toBe(2);
    expect(got.cxLeftOut).toBe(1);
  });
});
