// @vitest-environment jsdom
//
// What is done just before a Save As (ChemDraw objects converted to pictures) has something to say: it is
// told in the save's own message, as each message takes the place of the one before it.

import { beforeEach, describe, it, expect, vi } from 'vitest';

type Target = { ref: { kind: 'path'; path: string }; name: string } | null;
const at = vi.hoisted(() => ({ targets: [] as unknown[], fail: false }));
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => false,
  invoke: async (cmd: string) => {
    if (cmd === 'file_stamp') return null;
    if (cmd === 'write_binary_file') { if (at.fail) throw new Error('the disk is full'); return; }
    throw new Error('unexpected ' + cmd);
  },
}));
vi.mock('../src/io/files', async (orig) => ({ ...(await orig<typeof import('../src/io/files')>()), saveFileDialog: async () => at.targets.shift() ?? null, showError: async () => {} }));

import { Doc } from '../src/model';
import { newDocument } from '../src/document/document';
import { Workspace, type WorkspaceHooks } from '../src/workspace';

const to = (name: string): Target => ({ ref: { kind: 'path', path: `/w/${name}` }, name });
const NOTE = '1 ChemDraw object couldn\'t be read and stays unchanged.';

describe('what a Save As had to say before writing', () => {
  let shown = '', flashes: string[] = [], answers: ('go' | 'stop' | 'save-as')[] = [], said: string[][] = [];
  const open = async () => {
    const hooks: WorkspaceHooks = {
      leave: () => {}, enter: () => {}, changed: () => {}, flash: (m) => { shown = m; flashes.push(m); },
      pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
      measure: (t: string, s: number) => t.length * s * 0.5,
      sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
      documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array(4) },
      beforeSaveAs: async () => said.shift() ?? [],
      beforeWrite: async () => answers.shift() ?? 'go',
    };
    const ws = new Workspace(new Doc(), hooks);
    await ws.openBytes(new TextEncoder().encode('{}'), 'a.docx', { kind: 'path', path: '/w/a.docx' });
    expect(ws.active.mode).toBe('document');
    shown = ''; flashes = [];
    return ws;
  };
  beforeEach(() => { at.targets = []; at.fail = false; answers = []; said = []; });

  it('is in the message that the file was saved', async () => {
    const ws = await open();
    at.targets = [to('b.docx')]; said = [[NOTE]];
    expect(await ws.saveAs()).toBe(true);
    expect(shown).toBe(`Saved b.docx. ${NOTE}`);
    // (the next save has nothing to say)
    expect(await ws.save()).toBe(true);
    expect(shown).toBe('Saved b.docx');
  });

  it('is still said when the file could not be written, or no other place was chosen', async () => {
    const ws = await open();
    at.targets = [to('b.docx')]; said = [[NOTE]]; at.fail = true;
    expect(await ws.saveAs()).toBe(false);
    expect(flashes).toEqual([NOTE]);
    at.fail = false; flashes = [];
    at.targets = [to('b.docx'), null]; said = [[NOTE]]; answers = ['save-as'];
    expect(await ws.saveAs()).toBe(false);
    expect(flashes).toEqual([NOTE]);
  });

  it('is in the message of the Save As to another place that followed', async () => {
    const ws = await open();
    at.targets = [to('b.docx'), to('c.docx')]; said = [[NOTE]]; answers = ['save-as'];
    expect(await ws.saveAs()).toBe(true);
    expect(flashes).toEqual([`Saved c.docx. ${NOTE}`]);
  });

  it('is nothing for a Save As canceled', async () => {
    const ws = await open();
    expect(await ws.saveAs()).toBe(false);
    expect(flashes).toEqual([]);
  });
});
