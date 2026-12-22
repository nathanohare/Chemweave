// @vitest-environment jsdom
//
// Saving a Word file that was opened under an RTF or OpenDocument name: Save asks for a file, a .docx
// first, so the original is never turned into a format that keeps less.

import { describe, expect, it, vi } from 'vitest';
import { strToU8, zipSync } from 'fflate';

const asked: { name: string; first: string }[] = [];
const written: string[] = [];
let answer: { ref: { kind: 'path'; path: string }; name: string } | null = null;
vi.mock('../src/io/files', async (orig) => ({
  ...(await orig<typeof import('../src/io/files')>()),
  saveFileDialog: async (name: string, types: { extension: string }[]) => { asked.push({ name, first: types[0].extension }); return answer; },
  pathExists: async () => false,
  writeFile: async (_ref: unknown, name: string) => { written.push(name); },
}));

const picked = vi.hoisted(() => ({ next: null as unknown }));
vi.mock('../src/ui/keep-ui', async (orig) => ({ ...(await orig<typeof import('../src/ui/keep-ui')>()), recoverDialog: async () => picked.next }));

import { Keeper } from '../src/keep/keeper';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import { parseSession } from '../src/keep/recovery';
import { keepForRestart, reopenAfterRestart } from '../src/keep/restart';
import { memoryStore } from '../src/keep/store';
import { Doc } from '../src/model';
import { newDocument } from '../src/document/document';
import { Workspace, type WorkspaceHooks } from '../src/workspace';

function workspace() {
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure: (t: string, s: number) => t.length * s * 0.5,
    sheets: { read: async () => { throw new Error('no sheets here'); }, write: async () => '' },
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array([1]) },
  };
  return new Workspace(new Doc(), hooks);
}
const word = zipSync({ '[Content_Types].xml': strToU8('<Types/>'), 'word/document.xml': strToU8('<w/>') });
const rtf = strToU8('{\\rtf1 Text\\par}');
const at = (name: string) => ({ kind: 'path' as const, path: `/home/jdoe/${name}` });

describe('Save on a Word file named .rtf or .odt', () => {
  for (const ext of ['rtf', 'odt']) {
    it(`asks where to save a Word file named .${ext}, as .docx, and saves there from then on`, async () => {
      asked.length = written.length = 0;
      const ws = workspace();
      expect(await ws.openBytes(word, `Report.${ext}`, at(`Report.${ext}`))).toBe(true);
      expect(ws.active.mode).toBe('document');
      expect(await ws.save(ws.active, 'autosaved')).toBe(false);
      answer = null;
      expect(await ws.save()).toBe(false);
      expect(asked).toEqual([{ name: 'Report.docx', first: 'docx' }]);
      expect(written).toEqual([]);
      answer = { ref: at('Report.docx'), name: 'Report.docx' };
      expect(await ws.save()).toBe(true);
      expect(await ws.save()).toBe(true);
      expect(asked).toHaveLength(2);
      expect(written).toEqual(['Report.docx', 'Report.docx']);
    });
  }

  it('a real RTF file is still saved in place', async () => {
    asked.length = written.length = 0;
    const ws = workspace();
    await ws.openBytes(rtf, 'Report.rtf', at('Report.rtf'));
    expect(await ws.save()).toBe(true);
    expect(asked).toEqual([]);
    expect(written).toEqual(['Report.rtf']);
  });

  it('Save Workspace writes it into the folder as .docx', async () => {
    asked.length = written.length = 0;
    const ws = workspace();
    await ws.openBytes(word, 'Report.rtf', at('Report.rtf'));
    expect(await ws.saveWorkspace('/home/jdoe/set/All.ciworkspace', { copyIn: true, saveChanges: true })).toBe(true);
    expect(written).toContain('Report.docx');
    expect(written).not.toContain('Report.rtf');
  });

  /** Save on the tab showing asks for a .docx and writes nothing over the file. */
  const asksForDocx = async (ws: Workspace, name: string) => {
    expect(ws.active.name).toBe(name);
    asked.length = written.length = 0;
    answer = null;
    expect(await ws.save()).toBe(false);
    expect(asked).toEqual([{ name: 'Report.docx', first: 'docx' }]);
    expect(written).toEqual([]);
  };
  const dirtied = async (name: string) => {
    const ws = workspace();
    await ws.openBytes(word, name, at(name));
    ws.active.document!.edits++;
    ws.active.dirty = true;
    return ws;
  };

  it('still asks after Recover Unsaved Work', async () => {
    const store = memoryStore();
    const keeper = (ws: Workspace) => new Keeper({ ws, prefs: () => ({ ...DEFAULT_KEEP, recoveryMinutes: 0 }), setPrefs: () => {}, flash: () => {}, refresh: () => {} }, store);
    const first = keeper(await dirtied('Report.rtf'));
    await first.copyNow();
    const list = first.recovery as unknown as { tabs: Map<number, object> };
    const session = parseSession(JSON.stringify({ session: 'old', beat: 1, tabs: [...list.tabs.values()] }))!;
    expect(session.tabs).toHaveLength(1);
    const ws = workspace(), next = keeper(ws);
    vi.spyOn(next.recovery, 'read').mockResolvedValue(word);
    vi.spyOn(next.recovery, 'forget').mockResolvedValue();
    picked.next = { action: 'reopen', picked: session.tabs.map((tab) => ({ session, tab })) };
    await (next as unknown as { offer(s: unknown[], atStart: boolean): Promise<void> }).offer([session], false);
    await asksForDocx(ws, 'Report.rtf');
  });

  it('still asks after the tabs are reopened by an update', async () => {
    const store = memoryStore(), hooks = {} as never;
    await keepForRestart(await dirtied('Report.odt'), store, hooks, 3000);
    const ws = workspace();
    await reopenAfterRestart(ws, store, hooks, 4000);
    ws.activate(ws.tabs.find((t) => t.name === 'Report.odt')!);
    await asksForDocx(ws, 'Report.odt');
  });
});
