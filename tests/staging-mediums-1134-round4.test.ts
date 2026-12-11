// @vitest-environment jsdom
//
// The data-loss lows from the second outside pass on #1134: a given-up restart list that can't be
// read, a caption typed in a split screen canvas while its Save is written, and a cell held by a
// data validation warning when the window closes.
import { describe, expect, it, vi } from 'vitest';

const asked: string[] = [];
const answers: ('save' | 'discard' | 'cancel')[] = [];
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: async () => { throw new Error('no desktop'); } }));
vi.mock('../src/io/files', async (orig) => ({
  ...(await orig<typeof import('../src/io/files')>()),
  askSaveChanges: async (name: string) => { asked.push(name); return answers.shift() ?? 'cancel'; },
}));

import { memoryStore, type KeepStore } from '../src/keep/store';
import { reopenAfterRestart, MAX_TRIES, type RestartHooks } from '../src/keep/restart';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import { Doc } from '../src/model';
import { newDocument } from '../src/document/document';
import { writeCdxml } from '../src/io/cdxml-write';

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

describe('Restart copies ▸ a given-up list there that cannot be read', () => {
  it('is not written over when more copies are set aside beside it', async () => {
    const made = 1_700_000_000_000;
    const list = (copy: string) => JSON.stringify({ kind: 'restart', made, tabs: [{ name: 'Scheme 1.cdxml', mode: 'drawing', path: null, stamp: null, copy }], active: 0, tries: MAX_TRIES });
    const mem = memoryStore();
    await mem.put('restart/tabs.json', enc(list('tab-1.cdxml')));
    await mem.put('restart/tab-1.cdxml', enc('first work'));
    const r = await reopenAfterRestart({} as Workspace, mem, {} as RestartHooks);
    const aside = r!.aside!;
    const first = dec(mem.files.get(`${aside}/tabs.json`)!.data);
    // a later give-up of the same start, while the list set aside then can't be read
    await mem.put('restart/tabs.json', enc(list('tab-2.cdxml')));
    await mem.put('restart/tab-2.cdxml', enc('second work'));
    // (the desktop store's get reads a file it can't read as missing; getChecked throws)
    const store: KeepStore = {
      ...mem,
      get: async (k) => (k === `${aside}/tabs.json` ? null : mem.get(k)),
      getChecked: async (k) => { if (k === `${aside}/tabs.json`) throw new Error('permission denied'); return mem.get(k); },
    };
    await reopenAfterRestart({} as Workspace, store, {} as RestartHooks);
    expect(dec(mem.files.get(`${aside}/tabs.json`)!.data)).toBe(first);
    const beside = [...mem.files.keys()].filter((k) => k.startsWith(`${aside}/list-`));
    expect(beside.length).toBe(1);
    expect(dec(mem.files.get(beside[0])!.data)).toContain('tab-2.cdxml');
  });
});

const measure = (t: string, s: number) => t.length * s * 0.5;
function workspace(over: Partial<WorkspaceHooks> = {}) {
  const flashes: string[] = [];
  const host = new Doc();
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: (m: string) => { flashes.push(m); },
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure,
    sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array([1]) },
    ...over,
  };
  return { ws: new Workspace(host, hooks), host, flashes };
}
function oneAtom(): Uint8Array {
  const d = new Doc();
  d.edit('draw', () => d.addAtom(10, 10));
  return new TextEncoder().encode(writeCdxml(d, { name: 'one.cdxml', textMeasure: measure }));
}

describe('Closing the window ▸ a caption typed in the split screen canvas while a save is written', () => {
  it('is put into the canvas and asked about', { timeout: 3000 }, async () => {
    asked.length = 0; answers.length = 0;
    let typing = false;
    const env = workspace({ paneLeave: () => { if (typing) { typing = false; env.host.edit('Type', () => env.host.addAtom(40, 40)); } } });
    const { ws } = env;
    await ws.openBytes(oneAtom(), 'one.cdxml', { kind: 'path', path: '/files/one.cdxml' });
    const canvas = ws.active;
    const words = ws.newDocument();
    ws.setSplit({ left: canvas, right: words });
    expect(ws.pane).toBe(canvas);
    let release!: () => void;
    (ws as unknown as { writing: Map<unknown, Promise<unknown>> }).writing.set('a save', new Promise<void>((r) => { release = r; }));
    const closing = ws.closeAll();
    await new Promise((r) => setTimeout(r, 10));
    typing = true;
    release();
    expect(await closing).toBe(false);
    expect(asked).toEqual(['one.cdxml']);
  });
});

describe('Closing the window ▸ a cell held by a data validation alert', () => {
  it('waits for the alert, as the typing is not in the workbook yet', async () => {
    asked.length = 0; answers.length = 0;
    const { ws, flashes } = workspace({ typingHeld: () => true });
    expect(await ws.closeAll()).toBe(false);
    expect(flashes.some((m) => /data validation alert/.test(m))).toBe(true);
    expect(await ws.close(ws.active)).toBe(false);
  });
  it('waits before closing another window of the workbook, too', async () => {
    let held = false;
    const { ws } = workspace({ typingHeld: () => held });
    const main = ws.newDocument();
    const other = ws.newWindow()!;
    ws.activate(other);
    held = true;
    expect(await ws.close(other)).toBe(false);
    expect(ws.tabs).toContain(other);
    expect(ws.tabs).toContain(main);
  });
});
