// @vitest-environment jsdom
// Medium finding from coordination batch #940: closing a tab right after Save.
import { holdSave } from './saves-helpers';
import { describe, expect, it, vi } from 'vitest';

const answers: ('save' | 'discard' | 'cancel')[] = [];
let asked = 0;
vi.mock('../src/io/files', async (orig) => ({
  ...(await orig<typeof import('../src/io/files')>()),
  askSaveChanges: async () => { asked++; return answers.shift() ?? 'cancel'; },
}));

import { Doc } from '../src/model';
import { Workspace, type WorkspaceHooks, type Tab } from '../src/workspace';

function workspace() {
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure: (t: string, s: number) => t.length * s * 0.5,
    sheets: { read: async () => { throw new Error('no sheets here'); }, write: async () => '' },
    documents: { read: async () => { throw new Error('no documents here'); }, write: async () => new Uint8Array() },
  };
  return new Workspace(new Doc(), hooks);
}

/** A Save during which the tab is changed again the first time (a slow save and a quick edit), and not after. */
function editedDuringFirstSave(ws: Workspace) {
  let saves = 0;
  ws.save = async (t?: Tab) => { saves++; t!.dirty = saves === 1; return true; };
  return () => saves;
}

describe('Closing after Save', () => {
  it('asks about cell typing that began while an existing save was finishing', async () => {
    const ws = workspace();
    const tab = ws.newSheet();
    const state = ws as unknown as { hooks: WorkspaceHooks };
    let pending = false;
    state.hooks.closing = () => {
      if (!pending) return;
      pending = false;
      tab.book!.edit('Type', () => tab.book!.sheet.setInput(0, 0, 'later'));
    };
    let finish!: () => void;
    holdSave(ws, tab, new Promise<void>((resolve) => { finish = resolve; }));
    answers.length = 0; asked = 0;
    const closing = ws.close(tab);
    pending = true;
    finish();
    expect(await closing).toBe(false);
    expect(asked).toBe(1);
    expect(ws.tabs).toContain(tab);
  });

  it('asks again when the tab was changed while it was being saved, rather than closing it', async () => {
    const ws = workspace();
    const a = ws.active;
    ws.newDrawing();
    ws.activate(a);
    a.dirty = true;
    const saves = editedDuringFirstSave(ws);
    answers.length = 0; asked = 0;
    answers.push('save', 'cancel');
    expect(await ws.close(a)).toBe(false);
    expect(asked).toBe(2);
    expect(ws.tabs).toContain(a);
    answers.push('save');
    expect(await ws.close(a)).toBe(true);
    expect(saves()).toBe(2);
    expect(ws.tabs).not.toContain(a);
  });

  it('closing the window does the same', async () => {
    const ws = workspace();
    const a = ws.active;
    a.dirty = true;
    editedDuringFirstSave(ws);
    answers.length = 0; asked = 0;
    answers.push('save', 'cancel');
    expect(await ws.closeAll()).toBe(false);
    expect(asked).toBe(2);
  });
});
