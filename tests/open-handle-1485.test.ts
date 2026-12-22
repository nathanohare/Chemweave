// @vitest-environment jsdom
//
// Chrome and Edge (coordinators #1485): a file opened again goes to its tab, as in the desktop app. The
// browser gives a new handle each time, and says with isSameEntry whether two are one file.

import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { newDocument } from '../src/document/document';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import type { FileHandle } from '../src/io/files';

const CDXML = '<?xml version="1.0"?><CDXML><page><fragment><n p="0 0"/><n p="14 0"/></fragment></page></CDXML>';
/** A handle for the file at `at`, as the picker makes one: a new object each time. */
interface Handle extends FileHandle { at: string }
const handle = (at: string, answer: () => Promise<void> = async () => {}): Handle => ({
  at, name: at.split('/').pop()!, getFile: async () => new File([CDXML], 'x'), createWritable: async () => ({ write: async () => {}, close: async () => {} }),
  isSameEntry: async (o) => { await answer(); return (o as Handle).at === at; },
});

function workspace() {
  const said: string[] = [];
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: (m) => { said.push(m); },
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure: (t, s) => t.length * s * 0.5,
    sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array() },
  };
  const host = new Doc();
  const ws = new Workspace(host, hooks);
  const open = (h: Handle) => ws.openBytes(new TextEncoder().encode(CDXML), h.name, { kind: 'handle', handle: h }, h.name, { modified: 1, size: 1 });
  return { ws, host, said, open, names: () => ws.tabs.map((t) => t.name) };
}

describe('the same browser file opened twice', () => {
  it('goes to its tab, keeping the changes there', async () => {
    const { ws, host, said, open } = workspace();
    await open(handle('/a/Scheme.cdxml'));
    const first = ws.active;
    host.edit('draw', () => host.addAtom(50, 50));
    ws.noteChange();
    const atoms = host.atoms.size;
    ws.newDrawing();
    const n = ws.tabs.length;
    expect(await open(handle('/a/Scheme.cdxml'))).toBe(true);
    expect(ws.tabs).toHaveLength(n);
    expect(ws.active).toBe(first);
    expect(host.atoms.size).toBe(atoms);
    expect(said.slice(-1)).toEqual(['Scheme.cdxml is already open (with changes not saved yet).']);
  });

  it('a file of the same name in another folder gets its own tab', async () => {
    const { open, names } = workspace();
    await open(handle('/a/Scheme.cdxml'));
    await open(handle('/b/Scheme.cdxml'));
    expect(names()).toEqual(['Scheme.cdxml', 'Scheme.cdxml']);
  });

  it('opened twice at once, it gets one tab', async () => {
    const { open, names } = workspace();
    await Promise.all([open(handle('/a/Scheme.cdxml')), open(handle('/a/Other.cdxml')), open(handle('/a/Scheme.cdxml')), open(handle('/a/Other.cdxml'))]);
    expect(names().sort()).toEqual(['Other.cdxml', 'Scheme.cdxml']);
  });

  it('a tab closed or saved elsewhere while the browser answers is not gone to', async () => {
    const { ws, open } = workspace();
    let during = () => {};
    await open(handle('/a/Scheme.cdxml', async () => { during(); }));
    const first = ws.active;
    during = () => { first.ref = { kind: 'none' }; };
    await open(handle('/a/Scheme.cdxml'));
    expect(ws.active).not.toBe(first);
    expect(ws.active.ref.kind).toBe('handle');
  });

  it('a browser that cannot compare handles, or fails to, opens the file as before', async () => {
    const { open, names } = workspace();
    const { isSameEntry: _, ...plain } = handle('/a/Scheme.cdxml');
    await open(plain);
    await open(handle('/a/Scheme.cdxml', async () => { throw new Error('no'); }));
    await open(handle('/a/Scheme.cdxml', async () => { throw new Error('no'); }));
    expect(names()).toHaveLength(3);
  });
});
