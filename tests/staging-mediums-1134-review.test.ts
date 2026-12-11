// @vitest-environment jsdom
//
// The outside review of the staging fixes for #1121-#1125 (coordinators #1090-#1093, #1097): the
// places those fixes left open. Every document and file here is built in the test.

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
import { splitPasteLine } from '../src/ui/energy-dialog';

function workspace(over: Partial<WorkspaceHooks> = {}) {
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure: (t: string, s: number) => t.length * s * 0.5,
    sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array([1]) },
    ...over,
  };
  return new Workspace(new Doc(), hooks);
}

describe('Closing the window ▸ an SI project answered Don’t Save', () => {
  it('is asked about again when it changes while the window waits for a save', { timeout: 3000 }, async () => {
    asked.length = 0;
    let changes = 1;
    const discarded = vi.fn();
    const ws = workspace({
      si: {
        dirty: () => changes > 0, save: async () => true, saveAs: async () => true, open: async () => {},
        flush: async () => {}, discarded, changes: () => changes,
      },
    });
    const si = (ws as unknown as { newTab(m: string, n: string): Tab }).newTab('si', 'Project.chemsi');
    ws.tabs.push(si);
    si.dirty = true;
    let release!: () => void;
    (ws as unknown as { writing: Map<unknown, Promise<unknown>> }).writing.set('a save', new Promise<void>((r) => { release = r; }));
    answers.push('discard');
    const closing = ws.closeAll();
    await new Promise((r) => setTimeout(r, 10));
    // (typed in the project while the window waits)
    changes++;
    release();
    expect(await closing).toBe(false);
    expect(asked).toEqual(['Project.chemsi', 'Project.chemsi']);
    expect(discarded).not.toHaveBeenCalled();
  });
});

describe('Reload ▸ another window of the document showing, with something being typed there', () => {
  it('puts the typing into the document before deciding, and does not reload over it', async () => {
    let main!: Tab;
    // (leaving the window puts what is being typed into the document: it has changes now)
    const enter = vi.fn();
    const ws = workspace({ leave: (w: Tab) => { if (main && w.windowOf === main) main.document!.edits++; }, enter });
    main = ws.newDocument();
    Object.assign(main, { ref: { kind: 'path', path: '/files/report.docx' }, name: 'report.docx' });
    const other = ws.newWindow()!;
    ws.activate(other);
    enter.mockClear();
    const still = () => !main.dirty;
    const t = await ws.openAs(new Uint8Array([80, 75, 3, 4]), 'report.docx', { name: 'report.docx', ref: main.ref, dirty: false, stamp: null, replace: main, still, behind: true });
    expect(t).toBeNull();
    // (the document kept, with the typing; the window shows again)
    expect(ws.tabs).toContain(main);
    expect(main.dirty).toBe(true);
    expect(ws.active).toBe(other);
    expect(enter).toHaveBeenCalledWith(other, false);
  });
});

describe('Energy Diagram ▸ pasting a decimal-comma value with an exponent and a unit', () => {
  it('keeps "1,5e-3 kcal/mol" as one value', () => {
    expect(splitPasteLine('1,5e-3 kcal/mol')).toEqual(['1,5e-3 kcal/mol']);
    expect(splitPasteLine('-2,0E+1')).toEqual(['-2,0E+1']);
  });
});
