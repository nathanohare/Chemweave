// @vitest-environment jsdom
//
// Save As in a browser onto a file that is open in another tab: that tab keeps its contents, unsaved.
// All files here are made up in the tests.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';

const sys = vi.hoisted(() => ({ disk: new Map<string, Uint8Array>(), errors: [] as string[], saveTo: null as string | null, picked: null as unknown, wrote: [] as string[], fail: '' }));
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => false,
  invoke: async (cmd: string, args: unknown) => {
    const a = args as Record<string, string>;
    if (cmd === 'read_binary_file') {
      const b = sys.disk.get(a.path);
      if (!b) throw new Error('not found');
      return b.slice().buffer;
    }
    throw new Error('unexpected ' + cmd);
  },
}));
vi.mock('../src/io/files', async (orig) => ({
  ...(await orig<typeof import('../src/io/files')>()),
  saveFileDialog: async () => (sys.picked ? { name: 'a.cdxml', ref: { kind: 'handle', handle: sys.picked } } : sys.saveTo ? { name: sys.saveTo.split('/').pop()!, ref: { kind: 'path', path: sys.saveTo } } : null),
  showError: async (m: string) => { sys.errors.push(m); },
  writeFile: async (ref: { path?: string }, name: string) => { if (sys.fail) throw new Error(sys.fail); sys.wrote.push(ref.path ?? name); },
  stampOf: async () => ({ modified: 1, size: 1 }),
}));

import { newDocument } from '../src/document/document';
import { writeCdxml } from '../src/io/cdxml-write';
import { Doc } from '../src/model';
import { Workspace, type WorkspaceHooks } from '../src/workspace';

const main = readFileSync(join(__dirname, '../src/main.ts'), 'utf8');
function body(start: string): string {
  const at = main.indexOf(start);
  expect(at, start).toBeGreaterThan(-1);
  return main.slice(at, main.indexOf('\n}\n', at) + 2);
}
const run = <T>(src: string, deps: Record<string, unknown>): T =>
  new Function(...Object.keys(deps), `return (${ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText.trim().replace(/;$/, '')});`)(...Object.values(deps)) as T;

afterEach(() => { document.body.replaceChildren(); });

const measure = (t: string, s: number) => t.length * s * 0.5;
const enc = (t: string) => new TextEncoder().encode(t);
function workspace() {
  const flashes: string[] = [], entered: string[] = [];
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: (t) => entered.push(t.name), changed: () => {}, flash: (m) => flashes.push(m),
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure,
    sheets: { read: async () => { throw new Error('no sheets here'); }, write: async () => '' },
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array() },
  };
  return { ws: new Workspace(new Doc(), hooks), flashes, entered };
}
function drawing(name: string): void {
  const d = new Doc();
  d.bulk(() => { const a = d.addAtom(0, 0, 6), b = d.addAtom(14, 8, 8); d.addBond(a.id, b.id, 1); });
  sys.disk.set(`/w/${name}`, enc(writeCdxml(d, { name, textMeasure: measure })));
}
const open = (ws: Workspace, name: string) => ws.openBytes(sys.disk.get(`/w/${name}`)!, name, { kind: 'path', path: `/w/${name}` });

describe('Save As in a browser onto a file open in another tab', () => {
  // (the browser's Save window empties the file chosen, so it can't be refused: https://wicg.github.io/file-system-access/#api-showsavefilepicker, step 8)
  const handle = () => ({ name: 'a.cdxml', of: 'a', isSameEntry: async (o: { of?: string }) => o.of === 'a' });
  const setUp = async (first: (ws: Workspace) => Promise<unknown> = (ws) => ws.openBytes(sys.disk.get('/w/a.cdxml')!, 'a.cdxml', { kind: 'handle', handle: handle() } as never)) => {
    sys.disk.clear();
    for (const n of ['a.cdxml', 'b.cdxml']) drawing(n);
    const made = workspace();
    await first(made.ws);
    const a = made.ws.active;
    await open(made.ws, 'b.cdxml');
    sys.errors = []; sys.wrote = [];
    sys.picked = handle();
    return { ...made, a };
  };
  afterEach(() => { sys.picked = null; sys.fail = ''; });
  it('saves it, and the other tab is kept as an unsaved file, saying so', async () => {
    const { ws, a, flashes } = await setUp();
    expect(await ws.saveAs(ws.active)).toBe(true);
    expect(sys.wrote).toEqual(['a.cdxml']);
    expect(ws.active.dirty).toBe(false);
    expect(ws.tabs).toContain(a);
    expect(a.ref).toEqual({ kind: 'none' });
    ws.noteChange(a);
    expect(a.dirty).toBe(true);
    expect(flashes.join()).toMatch(/Another tab had a\.cdxml open and is unsaved now/);
    // (and AutoSave has nowhere to write it)
    expect(ws.canAutoSave(a)).toBe(false);
  });
  it('keeps a document unsaved too, however often its changes are counted, and when the save fails', async () => {
    const { ws, a } = await setUp((w) => w.openBytes(enc('PK\u0003\u0004'), 'a.docx', { kind: 'handle', handle: handle() } as never));
    expect(a.mode).toBe('document');
    expect(a.dirty).toBe(false);
    sys.fail = 'no room';
    expect(await ws.saveAs(ws.active)).toBe(false);
    ws.noteChange(a);
    expect(a.dirty).toBe(true);
    expect(a.ref).toEqual({ kind: 'none' });
  });
  it('leaves alone a tab whose own Save As moves it to another file first', async () => {
    const { ws, a } = await setUp();
    const moving = Promise.resolve().then(() => { a.ref = { kind: 'path', path: '/w/moved.cdxml' }; });
    (ws as unknown as { writing: Map<unknown, Promise<unknown>> }).writing.set(a, moving);
    void moving.then(() => (ws as unknown as { writing: Map<unknown, unknown> }).writing.delete(a));
    expect(await ws.saveAs(ws.active)).toBe(true);
    expect(a.ref).toEqual({ kind: 'path', path: '/w/moved.cdxml' });
    expect(a.dirty).toBe(false);
  });
  it('and so for an SI project, saved over another tab’s file or having its own replaced', async () => {
    const p = { readOnly: false }, tab = { si: p, name: 'Example.chemsi' };
    const st = { ref: { kind: 'none' } as unknown, stamp: null as unknown, counter: { saved: 0, changes: 3, get dirty() { return this.saved !== this.changes; } }, folder: { files: new Map() }, saving: null, name: 'Example.chemsi', recoveryId: 'r' };
    const said: string[] = [], released: unknown[] = [];
    const save = run<(tab: unknown, how: string, as: boolean) => Promise<boolean>>(body('async function saveSiWeb('), {
      siWebStates: new Map([[p, st]]), flash: (m: string) => said.push(m), siWebSaveName: () => st.name, canSaveBack: () => true, canKeepHandles: () => false, CHEMSI: { extension: 'chemsi' },
      saveFileDialog: async () => ({ name: 'Other.chemsi', ref: { kind: 'handle', handle: 'h' } }), siMode: { saved: async () => {} }, packWeb: async () => new Uint8Array(1), writeFile: async () => {}, stampOf: async () => null,
      ws: { noteChange: () => {}, releaseHandle: async (...a: unknown[]) => { released.push(a); return ['The other tab is unsaved now.']; } }, renderTabs: () => {}, updateTitle: () => {}, siWebKept: async () => ({ remove: async () => {} }),
    });
    expect(await save(tab, 'saved', true)).toBe(true);
    // (whatever kind of tab has it, this one apart)
    expect(released).toEqual([['h', 'Other.chemsi', tab]]);
    expect(said).toEqual(['Saved Other.chemsi. The other tab is unsaved now.']);
    // its own replaced: no file, and all of it unsaved, though it was open read-only
    const from = main.indexOf('    released: (t) => {'), release = main.slice(from, main.indexOf('\n    },\n', from) + 6).replace('released: ', '');
    p.readOnly = true;
    run<(t: unknown) => void>(release, { siWebStates: new Map([[p, st]]) })(tab);
    expect(st.ref).toEqual({ kind: 'none' });
    expect(st.counter.dirty).toBe(true);
    expect(p).toMatchObject({ readOnly: true, stoppedSaving: true });
  });
});
