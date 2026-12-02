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
import { newDocument } from '../src/document/document';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import { writeCdxml } from '../src/io/cdxml-write';
import { workspaceText } from '../src/io/workspace-file';

const measure = (t: string, s: number) => t.length * s * 0.5;
const enc = (t: string) => new TextEncoder().encode(t);

function workspace(extra: Partial<WorkspaceHooks> = {}) {
  const flashes: string[] = [];
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: (m) => flashes.push(m),
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure,
    sheets: { read: async () => { throw new Error('no sheets here'); }, write: async () => '' },
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array() },
    ...extra,
  };
  const host = new Doc();
  return { ws: new Workspace(host, hooks), host, flashes };
}

describe('Open Workspace on workspaces that list each other', () => {
  it('opens each once, and says the one that came round again was not opened again', async () => {
    const d = new Doc();
    d.bulk(() => { const a = d.addAtom(0, 0, 6), b = d.addAtom(14, 8, 8); d.addBond(a.id, b.id, 1); });
    disk.clear();
    disk.set('/home/jdoe/ws/a.cdxml', enc(writeCdxml(d, { name: 'a.cdxml', textMeasure: measure })));
    const A = workspaceText({ tabs: [{ file: 'a.cdxml' }, { file: 'B.ciworkspace' }], active: 0 });
    const B = workspaceText({ tabs: [{ file: 'A.ciworkspace' }], active: 0 });
    disk.set('/home/jdoe/ws/A.ciworkspace', enc(A));
    disk.set('/home/jdoe/ws/B.ciworkspace', enc(B));
    const { ws, flashes } = workspace();
    // (a stack overflow, or never finishing, is what the unguarded code does)
    await ws.openBytes(enc(A), 'A.ciworkspace', { kind: 'path', path: '/home/jdoe/ws/A.ciworkspace' });
    expect(ws.tabs.map((t) => t.name)).toEqual(['a.cdxml']);
    expect(flashes.some((m) => /already being opened/.test(m))).toBe(true);
  });

  it('on Linux, where capital letters tell files apart, a workspace listing a differently capitalized one is not a cycle', async () => {
    const d = new Doc();
    d.bulk(() => { const a = d.addAtom(0, 0, 6), b = d.addAtom(14, 8, 8); d.addBond(a.id, b.id, 1); });
    disk.clear();
    disk.set('/home/jdoe/ws/a.cdxml', enc(writeCdxml(d, { name: 'a.cdxml', textMeasure: measure })));
    const small = workspaceText({ tabs: [{ file: 'a.cdxml' }], active: 0 });
    const big = workspaceText({ tabs: [{ file: 'a.ciworkspace' }], active: 0 });
    disk.set('/home/jdoe/ws/a.ciworkspace', enc(small));
    disk.set('/home/jdoe/ws/A.ciworkspace', enc(big));
    const { ws, flashes } = workspace();
    await ws.openBytes(enc(big), 'A.ciworkspace', { kind: 'path', path: '/home/jdoe/ws/A.ciworkspace' });
    expect(flashes.some((m) => /already being opened/.test(m))).toBe(false);
    expect(ws.tabs.map((t) => t.name)).toEqual(['a.cdxml']);
  });

  it('can open the same workspace again afterwards, and keeps its quiet state straight', async () => {
    disk.clear();
    const { ws } = workspace();
    const text = workspaceText({ tabs: [], active: 0 });
    await ws.openWorkspace(text, '/home/jdoe/ws/E.ciworkspace');
    await ws.openWorkspace(text, '/home/jdoe/ws/E.ciworkspace');
    expect(ws.workspacePath).toBe('/home/jdoe/ws/E.ciworkspace');
  });
});

describe('a canvas beside a document, replaced by Reload from disk', () => {
  it('stays beside the document, which keeps showing', async () => {
    disk.clear();
    const { ws, host } = workspace();
    const d = ws.active;
    host.edit('draw', () => host.addAtom(0, 0));
    ws.noteChange();
    const w = ws.newDocument();
    // (a document opened from a file: a new, untouched one would be taken for a spare and closed by the file opened)
    w.ref = { kind: 'path', path: '/home/jdoe/ws/w.docx' };
    w.name = 'w.docx';
    ws.setSplit({ left: w, right: d });
    expect(ws.active).toBe(w);
    expect(ws.pane).toBe(d);
    const src = new Doc();
    src.bulk(() => { const a = src.addAtom(0, 0, 6), b = src.addAtom(14, 8, 8); src.addBond(a.id, b.id, 1); });
    const t = (await ws.openAs(enc(writeCdxml(src, { name: 'x.cdxml', textMeasure: measure })), 'x.cdxml', { name: d.name, ref: d.ref, dirty: false, stamp: null, replace: d }))!;
    expect(ws.tabs).not.toContain(d);
    expect(ws.split).toEqual({ left: w, right: t });
    expect(ws.active).toBe(w);
    expect(ws.pane).toBe(t);
    expect(ws.docOf(t).atoms.size).toBe(2);
  });
});

describe('Open Workspace whose last tab is the one already showing', () => {
  it('still enters it, so the window fits the drawing that came in beside it', async () => {
    const d = new Doc();
    d.bulk(() => { d.addAtom(0, 0, 6); });
    disk.clear();
    disk.set('/home/jdoe/ws/a.cdxml', enc(writeCdxml(d, { name: 'a.cdxml', textMeasure: measure })));
    disk.set('/home/jdoe/ws/w.docx', new Uint8Array([1]));
    // what the beside pane was each time a tab was entered
    const entered: (string | undefined)[] = [];
    const later: { ws?: ReturnType<typeof workspace>['ws'] } = {};
    const { ws } = workspace({ enter: () => entered.push(later.ws?.pane?.name) });
    later.ws = ws;
    const doc = ws.newDocument();
    doc.ref = { kind: 'path', path: '/home/jdoe/ws/w.docx' };
    doc.name = 'w.docx';
    await ws.openWorkspace(workspaceText({ tabs: [{ file: 'a.cdxml', beside: 1 }, { file: 'w.docx' }], active: 1 }), '/home/jdoe/ws/P.ciworkspace');
    expect(ws.active).toBe(doc);
    expect(ws.pane?.name).toBe('a.cdxml');
    // (the last time the document was entered, the drawing was in beside it)
    expect(entered.at(-1)).toBe('a.cdxml');
  });
});
