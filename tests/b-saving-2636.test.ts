// @vitest-environment jsdom
//
// Saving over, exporting to and opening one file at the same time, in a browser and the desktop app, and a workspace
// saved while a CSV file in it is changed (coordinators #2636). Every file is made here.

import { afterEach, describe, expect, it, vi } from 'vitest';

const sys = vi.hoisted(() => ({ disk: new Map<string, Uint8Array>(), links: new Map<string, string>(), errors: [] as string[], next: [] as unknown[], onWrite: null as ((path: string) => void) | null }));
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => false,
  invoke: async (cmd: string, args: unknown, opts?: { headers: Record<string, string> }) => {
    const a = args as Record<string, string>;
    if (cmd === 'file_real_path') return sys.links.get(a.path) ?? (sys.disk.has(a.path) ? a.path : null);
    if (cmd === 'file_stamp') { const f = sys.disk.get(a.path); return f ? { modified: 1, size: f.length } : null; }
    if (cmd === 'read_binary_file' && sys.disk.has(a.path)) return sys.disk.get(a.path)!.slice().buffer;
    if (cmd === 'path_found' || cmd === 'path_exists') return sys.disk.has(a.path);
    if (cmd === 'write_text_file') { sys.onWrite?.(a.path); sys.disk.set(a.path, new TextEncoder().encode(a.contents)); return; }
    if (cmd === 'write_binary_file') { const p = decodeURIComponent(opts!.headers.path); sys.onWrite?.(p); sys.disk.set(p, args as Uint8Array); return; }
    throw new Error('unexpected ' + cmd);
  },
}));
vi.mock('../src/io/files', async (orig) => ({
  ...(await orig<typeof import('../src/io/files')>()),
  saveFileDialog: async () => sys.next.shift() ?? null,
  showError: async (m: string) => { sys.errors.push(m); },
}));

import { newDocument } from '../src/document/document';
import { Doc } from '../src/model';
import { FILE_THERE_ALREADY, type FileHandle } from '../src/io/files';
import { WORKSPACE } from '../src/io/workspace-file';
import { bookFromText } from '../src/io/sheet-files';
import { saveCopy, setOpenFiles } from '../src/io/save-copy';
import { Workspace, type Tab, type WorkspaceHooks } from '../src/workspace';

const cdxml = (n: number) => `<?xml version="1.0"?><CDXML><page><fragment>${Array.from({ length: n }, (_, i) => `<n p="${i * 14} 0"/>`).join('')}</fragment></page></CDXML>`;
const enc = (t: string) => new TextEncoder().encode(t);
const moment = (ms = 10) => new Promise((r) => setTimeout(r, ms));

function setUp(more: Partial<WorkspaceHooks> = {}) {
  sys.disk.clear(); sys.links.clear(); sys.errors = []; sys.next = []; sys.onWrite = null;
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure: (t, s) => t.length * s * 0.5,
    sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array() },
    ...more,
  };
  const host = new Doc();
  return { host, ws: new Workspace(host, hooks) };
}
/** A browser's handle of file `of`; `asked`: what each comparison waits for; `write`: what each write waits for. */
const handle = (of: string, o: { asked?: () => Promise<unknown>; write?: () => Promise<unknown>; held?: string } = {}): FileHandle => ({
  name: `${of}.cdxml`, of,
  isSameEntry: async (x: { of: string }) => { await o.asked?.(); return x.of === of; },
  createWritable: async () => ({ write: async () => { await o.write?.(); }, close: async () => {} }),
  getFile: async () => ({ lastModified: 7, size: 0, arrayBuffer: async () => enc(o.held ?? '').buffer }) as unknown as File,
}) as unknown as FileHandle;
const never = () => new Promise<never>(() => {});
afterEach(() => { vi.useRealTimers(); setOpenFiles(null); });

describe('a browser’s file opened while its own tab saves it', () => {
  it('goes to that tab at once', async () => {
    const { ws } = setUp();
    await ws.openBytes(enc(cdxml(2)), 'a.cdxml', { kind: 'handle', handle: handle('a', { write: never }) }, 'a.cdxml');
    const a = ws.active;
    a.ref = { kind: 'handle', handle: handle('a', { write: never }) };
    ws.newDrawing();
    sys.next = [{ name: 'a.cdxml', ref: { kind: 'handle', handle: handle('a', { write: never }) } }];
    void ws.saveAs(a);
    await moment(30);
    // (the browser emptied the file as it was chosen)
    const opened = ws.openBytes(new Uint8Array(0), 'a.cdxml', { kind: 'handle', handle: handle('a') }, 'a.cdxml');
    expect(await Promise.race([opened, moment(500).then(() => 'waits')])).toBe(true);
    expect(ws.active).toBe(a);
    expect(sys.errors).toEqual([]);
  });
});

describe('a tab saved under another name while its old file is taken from it', () => {
  it('keeps its new file', async () => {
    const { ws } = setUp();
    await ws.openBytes(enc(cdxml(2)), 'a.cdxml', { kind: 'handle', handle: handle('a') }, 'a.cdxml');
    const a = ws.active, moved = { kind: 'handle' as const, handle: handle('c') };
    let n = 0;
    // (its Save As ends while the browser is asked whether the two files are one)
    a.ref = { kind: 'handle', handle: handle('a', { asked: async () => { if (++n === 2) { await moment(); a.ref = moved; a.dirty = false; } } }) };
    expect(await ws.releaseHandle(handle('a'))).toEqual([]);
    expect(a.ref).toBe(moved);
    expect(a.dirty).toBe(false);
  });
});

describe('a file saved over while a save of it never ends', () => {
  it('is not written, and the reason is said, instead of waiting forever', async () => {
    const { ws } = setUp();
    await ws.openBytes(enc(cdxml(2)), 'a.cdxml', { kind: 'handle', handle: handle('a', { write: never }) }, 'a.cdxml');
    const a = ws.active;
    a.dirty = true;
    void ws.save(a);
    await moment(30);
    setOpenFiles(ws.openFiles);
    vi.useFakeTimers();
    sys.next = [{ name: 'a.cdxml', ref: { kind: 'handle', handle: handle('a') } }];
    const write = vi.fn(async () => true), saved = saveCopy('a.cdxml', {} as never, write);
    await vi.advanceTimersByTimeAsync(70_000);
    expect(await Promise.race([saved, Promise.resolve('waits')])).toBeNull();
    expect(write).not.toHaveBeenCalled();
    expect(sys.errors.join()).toContain('Another save to this file has not finished');
    expect(a.ref.kind).toBe('handle');
  });
});

describe('a copy saved over a file of the desktop app', () => {
  const path = (p: string) => ({ kind: 'path' as const, path: p });
  it('is refused where it is another name of an open tab’s file', async () => {
    const { ws } = setUp();
    sys.disk.set('/w/a.cdxml', enc(cdxml(2)));
    sys.links.set('/links/a.cdxml', '/w/a.cdxml');
    await ws.openBytes(sys.disk.get('/w/a.cdxml')!, 'a.cdxml', path('/w/a.cdxml'), 'a.cdxml');
    ws.newDrawing();
    expect(await ws.openFiles.take(path('/links/a.cdxml'))).toBeNull();
    expect(await ws.openFiles.take(path('/w/new.cdxml'))).not.toBeNull();
    // (and the other way about: the tab has the link)
    ws.tabs.find((t) => t.name === 'a.cdxml')!.ref = path('/links/a.cdxml');
    expect(await ws.openFiles.take(path('/w/a.cdxml'))).toBeNull();
  });
  it('is not a second tab when it is opened through a link', async () => {
    const { ws } = setUp();
    sys.disk.set('/w/a.cdxml', enc(cdxml(2)));
    sys.links.set('/links/a.cdxml', '/w/a.cdxml');
    await ws.openBytes(sys.disk.get('/w/a.cdxml')!, 'a.cdxml', path('/w/a.cdxml'), 'a.cdxml');
    const tab = ws.tabs.find((t) => t.name === 'a.cdxml')!, n = ws.tabs.length;
    ws.newDrawing();
    expect([await ws.openPath('/links/a.cdxml'), ws.tabs.length, ws.active === tab]).toEqual([true, n + 1, true]);
    // (from Recent Files and the system too, which read it first)
    ws.newDrawing();
    expect([await ws.openBytes(sys.disk.get('/w/a.cdxml')!, 'a.cdxml', path('/links/a.cdxml'), 'a.cdxml'), ws.tabs.length, ws.active === tab]).toEqual([true, n + 2, true]);
  });
  it('is one tab when it and a link to it are opened together', async () => {
    const { ws } = setUp();
    sys.disk.set('/w/a.cdxml', enc(cdxml(2)));
    sys.links.set('/links/a.cdxml', '/w/a.cdxml');
    await Promise.all(['/w/a.cdxml', '/links/a.cdxml'].map((p) => ws.openBytes(sys.disk.get('/w/a.cdxml')!, 'a.cdxml', path(p), 'a.cdxml')));
    expect(ws.tabs.filter((t) => t.ref.kind === 'path').length).toBe(1);
  });
  it('is opened as the file itself by a workspace that lists it through a link, or twice', async () => {
    for (const [had, files] of [['/w/a.cdxml', ['/links/a.cdxml']], ['/links/a.cdxml', ['/w/a.cdxml']], [null, ['/w/a.cdxml', '/links/a.cdxml']]] as const) {
      const said: string[] = [], { ws } = setUp({ flash: (m) => { said.push(m); } }), a = enc(cdxml(2)), list = enc(JSON.stringify({ kind: 'workspace', tabs: files.map((file) => ({ file })), active: 0 }));
      sys.links.set('/links/a.cdxml', '/w/a.cdxml');
      for (const p of ['/w/a.cdxml', '/links/a.cdxml']) sys.disk.set(p, a);
      if (had) await ws.openBytes(a, 'a.cdxml', path(had), 'a.cdxml');
      await ws.openBytes(list, `All.${WORKSPACE.extension}`, path(`/w/All.${WORKSPACE.extension}`));
      expect([ws.tabs.filter((t) => t.ref.kind === 'path').length, ws.workspacePath, said.at(-1)]).toEqual([1, `/w/All.${WORKSPACE.extension}`, `Opened workspace All.${WORKSPACE.extension}: 1 file.`]);
    }
  });
  it('leaves the tab unsaved where it is another name of the tab’s own file', async () => {
    const { ws } = setUp();
    sys.disk.set('/w/a.cdxml', enc(cdxml(2)));
    sys.links.set('/links/a.cdxml', '/w/a.cdxml');
    await ws.openBytes(sys.disk.get('/w/a.cdxml')!, 'a.cdxml', path('/w/a.cdxml'), 'a.cdxml');
    const tab = ws.tabs.find((t) => t.name === 'a.cdxml')!;
    ws.activate(tab);
    let atoms = 2;
    for (const [own, to] of [['/w/a.cdxml', '/links/a.cdxml'], ['/links/a.cdxml', '/w/a.cdxml']]) {
      tab.ref = path(own);
      tab.dirty = false;
      const written = (await ws.openFiles.take(path(to)))!;
      sys.disk.set('/w/a.cdxml', enc(cdxml(++atoms)));
      await written();
      expect(tab.dirty, to).toBe(true);
    }
  });
  it('is refused where the file is just being opened', async () => {
    let read!: () => void;
    const { ws } = setUp({ documents: { read: () => new Promise((r) => { read = () => r({ doc: newDocument(), warnings: [] }); }), write: async () => new Uint8Array() } });
    sys.disk.set('/w/a.docx', enc('PK\u0003\u0004'));
    const opening = ws.openBytes(sys.disk.get('/w/a.docx')!, 'a.docx', path('/w/a.docx'), 'a.docx');
    await vi.waitFor(() => expect(read).toBeDefined());
    const took = ws.openFiles.take(path('/w/a.docx'));
    await moment();
    ws.newDrawing();
    read();
    await opening;
    ws.activate(ws.tabs[0]);
    expect(await took).toBeNull();
  });
});

describe('a workspace saved while a CSV file in it is changed', () => {
  it('asks again about what CSV leaves out before it is written under the next name', async () => {
    const asked: string[] = [];
    const { ws } = setUp({ valuesFile: async (_n: string, _k: string, lost: string) => { asked.push(lost); return 'keep'; }, sheets: { read: async (b: Uint8Array) => ({ book: bookFromText(new TextDecoder().decode(b), 'auto'), warnings: [] }), write: async () => 'a' } } as unknown as Partial<WorkspaceHooks>);
    await ws.openBytes(enc('a,b\r\n1,2\r\n'), 'data.csv', { kind: 'none' }, 'data.csv');
    const t = ws.active;
    expect(t.book).toBeTruthy();
    const { writeTo } = ws as unknown as { writeTo: (...a: unknown[]) => Promise<boolean> }, given: unknown[] = [];
    (ws as unknown as { writeTo: unknown }).writeTo = async (...a: unknown[]) => {
      given.push(a[5]);
      if (given.length < 3) {
        if (given.length === 1) t.book!.edit('type', () => t.book!.sheets[0].setInput(0, 2, '=A2+B2'));
        throw new Error(`${FILE_THERE_ALREADY}data.csv`);
      }
      return writeTo.apply(ws, a);
    };
    await ws.saveWorkspace('/w/all.ciworkspace', { copyIn: true, saveChanges: true });
    // (changed since it was asked about: asked again. Not changed since: not again)
    expect(given.slice(0, 3)).toEqual([false, false, true]);
  });
});

describe('an SI project whose save failed, opened again beside another project', () => {
  it('counts as unsaved, not the other project', async () => {
    const made: Tab[] = [];
    const { ws } = setUp({ si: { openBytes: async (_b: Uint8Array, name: string, ref: Tab['ref']) => {
      // (another project finishes opening meanwhile, its tab before this one's)
      for (const [title, r] of [[name, ref], ['other', { kind: 'handle', handle: handle('other') }]] as const) {
        const t = ws.openSi({ key: title, title } as never, { behind: true });
        t.ref = r as Tab['ref'];
        made.push(t);
      }
      return true;
    } } as unknown as WorkspaceHooks['si'] });
    const saving = await ws.takeHandle(handle('p'));
    // (its bytes read before the save emptied it, and nothing in the file once that is over)
    const opened = ws.openBytes(enc('PK'), 'p.chemsi', { kind: 'handle', handle: handle('p') }, 'p.chemsi');
    await moment();
    saving.end();
    expect(await opened).toBe(true);
    expect(made.map((t) => [t.name, t.dirty])).toEqual([['p.chemsi', true], ['other', false]]);
  });
});
