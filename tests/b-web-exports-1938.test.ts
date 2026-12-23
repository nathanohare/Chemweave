// @vitest-environment jsdom
//
// An export, a picture or another copy saved over a file that is open in a tab: a browser has emptied the file by
// then, so the tab keeps its contents, unsaved, and is asked about; the desktop app refuses the file.
// All files here are made up in the tests.

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const sys = vi.hoisted(() => ({ disk: new Map<string, Uint8Array>(), errors: [] as string[], saveTo: null as string | null, picked: null as unknown, next: [] as unknown[], offered: [] as string[], wrote: [] as string[], fail: '', stamp: 1 as number | null }));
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
  saveFileDialog: async (n: string) => (sys.offered.push(n), sys.next.length ? sys.next.shift() : sys.picked ? { name: 'a.cdxml', ref: { kind: 'handle', handle: sys.picked } } : sys.saveTo ? { name: sys.saveTo.split('/').pop()!, ref: { kind: 'path', path: sys.saveTo } } : null),
  showError: async (m: string) => { sys.errors.push(m); },
  writeFile: async (ref: { path?: string }, name: string) => { if (sys.fail) throw new Error(sys.fail); sys.wrote.push(ref.path ?? name); },
  stampOf: async () => (sys.stamp === null ? null : { modified: sys.stamp, size: 1 }),
}));

import { newDocument } from '../src/document/document';
import { writeCdxml } from '../src/io/cdxml-write';
import { Doc } from '../src/model';
import { Workspace, type WorkspaceHooks } from '../src/workspace';

afterEach(() => { document.body.replaceChildren(); });

const measure = (t: string, s: number) => t.length * s * 0.5;
const enc = (t: string) => new TextEncoder().encode(t);
function workspace() {
  const held = { on: false, focus: null as unknown }, flashes: string[] = [], entered: string[] = [], asked: string[] = [], answers: ('save' | 'discard' | '')[] = [], secured: unknown[] = [];
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: (t) => entered.push(t.name), changed: () => {}, flash: (m) => flashes.push(m),
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure,
    typingHeld: () => held.on,
    focused: () => (held.focus ?? ws.active) as typeof ws.active,
    sheets: { read: async () => { throw new Error('no sheets here'); }, write: async () => '' },
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array() },
    secure: (tabs) => { secured.push({ tabs: [...tabs], dirty: tabs.every((t) => t.dirty), wrote: sys.wrote.length, asked: asked.length }); },
    // (the name asked about, and the tab showing then; a question with no answer given here ends the test)
    replaced: async (n) => {
      asked.push(`${n} in ${ws.active.name}, ${ws.active.dirty ? 'unsaved' : 'saved'}`);
      if (!answers.length) throw new Error('asked once too often');
      return answers.shift()!;
    },
  };
  const ws = new Workspace(new Doc(), hooks);
  return { ws, held, flashes, entered, asked, answers, secured };
}
function drawing(name: string): void {
  const d = new Doc();
  d.bulk(() => { const a = d.addAtom(0, 0, 6), b = d.addAtom(14, 8, 8); d.addBond(a.id, b.id, 1); });
  sys.disk.set(`/w/${name}`, enc(writeCdxml(d, { name, textMeasure: measure })));
}
const open = (ws: Workspace, name: string) => ws.openBytes(sys.disk.get(`/w/${name}`)!, name, { kind: 'path', path: `/w/${name}` });

// (new with this change: loaded in the tests, so that the others here can run without it)
const at = '../src/io/save-copy';
const load = async () => await import(/* @vite-ignore */ at) as typeof import('../src/io/save-copy');
const MOLFILE = { description: 'Molfile', extension: 'mol', mime: 'chemical/x-mdl-molfile' };
// (the browser's Save window empties the file chosen: https://wicg.github.io/file-system-access/#api-showsavefilepicker, step 8)
const handle = () => ({ name: 'a.cdxml', of: 'a', isSameEntry: async (o: { of?: string }) => o.of === 'a' });
const picked = () => ({ name: 'a.cdxml', ref: { kind: 'handle', handle: handle() } });
const setUp = async (path = false) => {
  sys.disk.clear();
  for (const n of ['a.cdxml', 'b.cdxml']) drawing(n);
  const made = workspace();
  await made.ws.openBytes(sys.disk.get('/w/a.cdxml')!, 'a.cdxml', (path ? { kind: 'path', path: '/w/a.cdxml' } : { kind: 'handle', handle: handle() }) as never);
  const a = made.ws.active;
  await open(made.ws, 'b.cdxml');
  sys.errors = []; sys.wrote = []; sys.offered = []; sys.next = []; sys.fail = ''; sys.stamp = 1;
  return { ...made, a, b: made.ws.active };
};

describe('a copy saved over a file open in a tab', () => {
  afterEach(async () => { sys.next = []; sys.fail = ''; (await load()).setOpenFiles(null); });
  it('keeps what the tab holds, writes the copy, then asks about the tab', async () => {
    const { ws, a, b, asked, answers, secured } = await setUp();
    const { saveCopy, setOpenFiles } = await load();
    setOpenFiles(ws.openFiles);
    sys.next = [picked(), { name: 'c.cdxml', ref: { kind: 'path', path: '/w/c.cdxml' } }];
    answers.push('save');
    const got = await saveCopy('b.mol', MOLFILE, async (t) => { sys.wrote.push(`export to ${t.name}`); expect(asked).toEqual([]); expect(a.dirty).toBe(true); expect(a.ref.kind).toBe('none'); return 'done'; });
    expect(got).toBe('done');
    expect(secured).toHaveLength(1);
    expect(asked).toEqual(['a.cdxml in a.cdxml, unsaved']);
    expect(sys.wrote).toEqual(['export to a.cdxml', '/w/c.cdxml']);
    expect(a).toMatchObject({ name: 'c.cdxml', dirty: false });
    expect(ws.active).toBe(b);
  });
  it('asks about the tab showing too, its own file being the one replaced', async () => {
    const { ws, a, asked, answers } = await setUp();
    const { saveCopy, setOpenFiles } = await load();
    setOpenFiles(ws.openFiles);
    ws.activate(a);
    sys.next = [picked()];
    answers.push('discard');
    await saveCopy('a.mol', MOLFILE, async () => {});
    expect(asked).toEqual(['a.cdxml in a.cdxml, unsaved']);
    expect(ws.tabs).not.toContain(a);
  });
  it('asks as well when the copy could not be made: the file is empty all the same', async () => {
    const { ws, asked, answers } = await setUp();
    const { saveCopy, setOpenFiles } = await load();
    setOpenFiles(ws.openFiles);
    sys.next = [picked()];
    answers.push('discard');
    await expect(saveCopy('b.mol', MOLFILE, async () => { throw new Error('no picture'); })).rejects.toThrow('no picture');
    expect(asked).toHaveLength(1);
  });
  it('goes by the tab the export comes from, a canvas beside the one in front, and marks that one unsaved when its own file is saved over', async () => {
    const { ws, held, a, b } = await setUp(true);
    const { saveCopy, setOpenFiles } = await load();
    setOpenFiles(ws.openFiles);
    held.focus = a;
    const write = vi.fn(async () => { sys.stamp! += 5; return 1; });
    sys.next = [{ name: 'b.cdxml', ref: { kind: 'path', path: '/w/b.cdxml' } }, { name: 'a.cdxml', ref: { kind: 'path', path: '/w/a.cdxml' } }];
    expect(await saveCopy('a.mol', MOLFILE, write)).toBeNull();
    expect(sys.errors).toHaveLength(1);
    expect(await saveCopy('a.mol', MOLFILE, write)).toBe(1);
    expect([a.dirty, b.dirty]).toEqual([true, false]);
    expect(a.ref).toEqual({ kind: 'path', path: '/w/a.cdxml' });
  });
  it('leaves the tab as it was in the desktop app when nothing was written to its own file', async () => {
    const { ws, a, held } = await setUp(true);
    const { saveCopy, setOpenFiles } = await load();
    setOpenFiles(ws.openFiles);
    held.focus = a;
    const own = { name: 'a.cdxml', ref: { kind: 'path', path: '/w/a.cdxml' } };
    sys.next = [own, own, own];
    await expect(saveCopy('a.mol', MOLFILE, async () => { throw new Error('no picture'); })).rejects.toThrow('no picture');
    expect(await saveCopy('a.mol', MOLFILE, async () => null)).toBeNull();
    expect(a.dirty).toBe(false);
    // (what can't be told counts as written)
    sys.stamp = null;
    expect(await saveCopy('a.mol', MOLFILE, async () => 1)).toBe(1);
    expect(a.dirty).toBe(true);
  });
  it('refuses the file of another tab in the desktop app, and writes over any other', async () => {
    const { ws, a, b } = await setUp(true);
    const { saveCopy, setOpenFiles } = await load();
    setOpenFiles(ws.openFiles);
    const write = vi.fn(async () => 1);
    sys.next = [{ name: 'a.cdxml', ref: { kind: 'path', path: '/w/a.cdxml' } }, { name: 'd.mol', ref: { kind: 'path', path: '/w/d.mol' } }];
    expect(await saveCopy('b.mol', MOLFILE, write)).toBeNull();
    expect(write).not.toHaveBeenCalled();
    expect(sys.errors).toEqual(['a.cdxml is open in another tab: close it first, or choose another name.']);
    expect(await saveCopy('b.mol', MOLFILE, write)).toBe(1);
    expect([a.dirty, b.dirty]).toEqual([false, false]);
  });
  it('and every save that is not a tab’s own goes through it', () => {
    // (Save As, SI projects and workspaces look for the other tab themselves)
    const dir = join(__dirname, '../src');
    const found: string[] = [];
    for (const f of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
      if (!f.endsWith('.ts') || ['workspace.ts', 'io/files.ts', 'io/save-copy.ts'].includes(f.replaceAll('\\', '/'))) continue;
      for (const l of readFileSync(join(dir, f), 'utf8').split('\n')) if (l.includes('saveFileDialog(') && !/, (CHEMSI|WORKSPACE)\)/.test(l)) found.push(`${f}: ${l.trim()}`);
    }
    expect(found).toEqual([]);
  });
});

describe('Save As in a browser, when something else happens meanwhile', () => {
  afterEach(() => { sys.next = []; sys.fail = ''; });
  it('ends when the same file is chosen again after a question asks for another place', async () => {
    const { ws, b, asked, answers } = await setUp();
    // (the question asked as a file is written: Keep the CSV Format?, say)
    let asks = 0;
    (ws as unknown as { hooks: WorkspaceHooks }).hooks.beforeWrite = async () => (asks++ ? 'go' : 'save-as');
    sys.next = [picked(), picked()];
    answers.push('discard');
    expect(await ws.saveAs(b)).toBe(true);
    expect(asked).toHaveLength(1);
    expect(b).toMatchObject({ name: 'a.cdxml', dirty: false });
    expect((ws as unknown as { going: Set<unknown> }).going.size).toBe(0);
  });
  it('makes one of two tabs wait that are saved onto the file of a third still being saved', async () => {
    const { ws, a, b, asked, answers } = await setUp();
    await ws.openBytes(sys.disk.get('/w/b.cdxml')!, 'c.cdxml', { kind: 'none' });
    const c = ws.active;
    const writing = (ws as unknown as { writing: Map<unknown, Promise<unknown>> }).writing;
    writing.set(a, new Promise<void>((r) => setTimeout(r, 20)).then(() => { writing.delete(a); }));
    sys.next = [picked(), picked()];
    answers.push('discard', 'discard');
    expect(await Promise.all([ws.saveAs(b), ws.saveAs(c)])).toEqual([true, true]);
    expect(asked).toHaveLength(2);
    expect(ws.tabs.filter((t) => t.ref.kind === 'handle')).toEqual([c]);
  });
  it('leaves one tab on the file when a tab is saved onto it twice at the same time, the first asking for another place', async () => {
    const { ws, a, b, answers } = await setUp();
    await ws.openBytes(sys.disk.get('/w/b.cdxml')!, 'c.cdxml', { kind: 'none' });
    const c = ws.active;
    // (b's first save is asked for another place, and none is chosen; its second takes longer than c's, which has to wait for it)
    let go!: () => void, asks = 0;
    const waits = new Promise<void>((r) => { go = r; });
    (ws as unknown as { hooks: WorkspaceHooks }).hooks.beforeWrite = async (tab: unknown) => {
      if (tab === c) return 'go';
      if (!asks++) { await waits; return 'save-as'; }
      await new Promise((r) => setTimeout(r, 40));
      return 'go';
    };
    sys.next = [picked(), picked(), picked(), null];
    answers.push('discard', 'discard', 'discard');
    const saves = [ws.saveAs(b), ws.saveAs(b), ws.saveAs(c)];
    await new Promise((r) => setTimeout(r, 10));
    go();
    expect(await Promise.all(saves)).toEqual([false, true, true]);
    expect(ws.tabs.filter((t) => t.ref.kind === 'handle')).toEqual([c]);
    expect(ws.tabs).not.toContain(a);
  });
  it('asks at the next save when the file’s own date can’t be read after its window emptied it', async () => {
    const { ws, a } = await setUp();
    ws.activate(a);
    sys.next = [picked()];
    sys.fail = 'no room';
    sys.stamp = null;
    expect(await ws.saveAs(a)).toBe(false);
    expect(a).toMatchObject({ dirty: true, stamp: null, stampUnknown: true });
  });
  it('leaves a tab unsaved when a save over its own file fails', async () => {
    const { ws, a, secured } = await setUp();
    ws.activate(a);
    expect(a.dirty).toBe(false);
    sys.next = [picked()];
    sys.fail = 'no room';
    expect(await ws.saveAs(a)).toBe(false);
    expect(a.dirty).toBe(true);
    expect(a.ref.kind).toBe('handle');
    expect(secured).toHaveLength(1);
    sys.fail = '';
    expect(await ws.save(a)).toBe(true);
    expect(a.dirty).toBe(false);
  });
  it('asks about the first of two tabs saved onto one file at the same time', async () => {
    const { ws, a, b, asked, answers } = await setUp();
    await ws.openBytes(sys.disk.get('/w/b.cdxml')!, 'c.cdxml', { kind: 'none' });
    const c = ws.active;
    // (b is saved onto a file no tab has; c onto the same one while b is still being written)
    const h = () => ({ name: 'x.cdxml', of: 'x', isSameEntry: async (o: { of?: string }) => o.of === 'x' });
    let written!: () => void;
    const slow = new Promise<void>((r) => { written = r; });
    const encode = vi.spyOn(ws as unknown as { encode: (...x: unknown[]) => Promise<unknown> }, 'encode');
    const real = encode.getMockImplementation();
    expect(real).toBeUndefined();
    const own = Object.getPrototypeOf(ws).encode as (...x: unknown[]) => Promise<unknown>;
    encode.mockImplementationOnce(async (...x) => { await slow; return own.apply(ws, x); });
    sys.next = [{ name: 'x.cdxml', ref: { kind: 'handle', handle: h() } }, { name: 'x.cdxml', ref: { kind: 'handle', handle: h() } }];
    const first = ws.saveAs(b);
    await new Promise((r) => setTimeout(r, 5));
    answers.push('discard');
    const second = ws.saveAs(c);
    await new Promise((r) => setTimeout(r, 5));
    written();
    expect(await first).toBe(true);
    expect(await second).toBe(true);
    expect(asked).toEqual(['x.cdxml in x.cdxml, unsaved']);
    expect(ws.tabs).not.toContain(b);
    expect(ws.tabs).toContain(a);
    expect(c).toMatchObject({ name: 'x.cdxml', dirty: false });
  });
  it('asks without leaving a cell whose typing an alert holds', async () => {
    const { ws, b, held, asked, answers, entered } = await setUp();
    held.on = true;
    entered.length = 0;
    sys.next = [picked()];
    answers.push('discard');
    expect(await ws.saveAs(b)).toBe(true);
    expect(asked).toEqual(['a.cdxml in a.cdxml, saved']);
    expect(entered).toEqual([]);
    expect(ws.active).toBe(b);
  });
});
