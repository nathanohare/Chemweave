// @vitest-environment jsdom
//
// Save As in a browser onto a file that is open in another tab: that tab keeps its contents, and is asked about
// at once, until they are saved under another name or discarded.
// All files here are made up in the tests.

import { webSaving } from './si-web-saves-helpers';
import { holdSave } from './saves-helpers';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';

const sys = vi.hoisted(() => ({ disk: new Map<string, Uint8Array>(), errors: [] as string[], saveTo: null as string | null, picked: null as unknown, next: [] as unknown[], offered: [] as string[], wrote: [] as string[], fail: '' }));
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
  stampOf: async () => ({ modified: 1, size: 1 }),
}));

import { newDocument } from '../src/document/document';
import { writeCdxml } from '../src/io/cdxml-write';
import { freeName } from '../src/io/workspace-file';
import * as closing from '../src/si/closing';
import { ANSWER_MS, inTime } from '../src/keep/store';
import { Doc } from '../src/model';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import { maybeSame } from '../src/keep/saves';

const main = readFileSync(join(__dirname, '../src/main.ts'), 'utf8');
function body(start: string): string {
  const at = main.indexOf(start);
  expect(at, start).toBeGreaterThan(-1);
  return main.slice(at, main.indexOf('\n}\n', at) + 2);
}
const run = <T>(src: string, deps: Record<string, unknown>): T =>
  new Function(...Object.keys(deps), `return (${ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText.replace(/^"use strict";\n/, '').trim().replace(/;$/, '')});`)(...Object.values(deps)) as T;

afterEach(() => { document.body.replaceChildren(); });

const measure = (t: string, s: number) => t.length * s * 0.5;
const enc = (t: string) => new TextEncoder().encode(t);
function workspace() {
  const flashes: string[] = [], entered: string[] = [], asked: string[] = [], answers: ('save' | 'discard' | '')[] = [], secured: unknown[] = [];
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: (t) => entered.push(t.name), changed: () => {}, flash: (m) => flashes.push(m),
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure,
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
  return { ws, flashes, entered, asked, answers, secured };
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
    sys.errors = []; sys.wrote = []; sys.offered = [];
    sys.picked = handle();
    return { ...made, a };
  };
  afterEach(() => { sys.picked = null; sys.next = []; sys.fail = ''; });
  const other = { name: 'c.cdxml', ref: { kind: 'path', path: '/w/c.cdxml' } };
  it('saves it, then asks about the other tab at once and saves that one under another name', async () => {
    const { ws, a, asked, answers } = await setUp();
    const b = ws.active;
    sys.next = [{ name: 'a.cdxml', ref: { kind: 'handle', handle: handle() } }, other];
    answers.push('save');
    expect(await ws.saveAs(b)).toBe(true);
    expect(asked).toEqual(['a.cdxml in a.cdxml, unsaved']);
    expect(sys.wrote).toEqual(['a.cdxml', '/w/c.cdxml']);
    expect(a).toMatchObject({ name: 'c.cdxml', ref: other.ref, dirty: false });
    // (not offered the name of the file just replaced)
    expect(sys.offered).toEqual(['b.cdxml', 'a (2).cdxml']);
    // (back to the tab that was saved)
    expect(ws.active).toBe(b);
    expect(b.dirty).toBe(false);
  });
  it('asks again after no answer, a canceled Save window and a save that failed, the contents kept meanwhile', async () => {
    const { ws, a, asked, answers } = await setUp();
    const b = ws.active;
    sys.next = [{ name: 'a.cdxml', ref: { kind: 'handle', handle: handle() } }, null, other, other];
    answers.push('', 'save', 'save', 'save');
    const write = vi.spyOn(sys.wrote, 'push');
    write.mockImplementationOnce(() => 1).mockImplementationOnce(() => { throw new Error('no room'); });
    expect(await ws.saveAs(b)).toBe(true);
    write.mockRestore();
    expect(asked).toEqual(Array(4).fill('a.cdxml in a.cdxml, unsaved'));
    expect(sys.errors).toHaveLength(1);
    expect(a).toMatchObject({ name: 'c.cdxml', dirty: false });
    expect(ws.active).toBe(b);
    ws.activate(a);
    expect(ws.host.atoms.size).toBe(2);
  });
  it('closes the other tab on Discard, with the other windows of its document, and asks nothing more', async () => {
    const { ws, a, asked, answers } = await setUp((w) => w.openBytes(enc('PK\u0003\u0004'), 'a.docx', { kind: 'handle', handle: handle() } as never));
    const b = ws.active;
    ws.activate(a);
    const w = ws.newWindow()!;
    expect(w.windowOf).toBe(a);
    ws.activate(b);
    answers.push('discard');
    expect(await ws.saveAs(b)).toBe(true);
    expect(asked).toHaveLength(1);
    expect(ws.tabs).not.toContain(a);
    expect(ws.tabs).not.toContain(w);
    expect(ws.active).toBe(b);
  });
  it('asks when the save itself fails too, as the file is empty by then', async () => {
    const { ws, a, asked, answers } = await setUp((w) => w.openBytes(enc('PK\u0003\u0004'), 'a.docx', { kind: 'handle', handle: handle() } as never));
    expect(a.dirty).toBe(false);
    sys.fail = 'no room';
    answers.push('discard');
    expect(await ws.saveAs(ws.active)).toBe(false);
    expect(asked).toEqual(['a.docx in a.docx, unsaved']);
  });
  it('asks about a third tab whose file the second one’s Save As replaces', async () => {
    const { ws, a, asked, answers } = await setUp();
    const b = ws.active;
    const h = { name: 'd.cdxml', of: 'd', isSameEntry: async (o: { of?: string }) => o.of === 'd' };
    await ws.openBytes(sys.disk.get('/w/b.cdxml')!, 'd.cdxml', { kind: 'handle', handle: h } as never);
    const d = ws.active;
    ws.activate(b);
    sys.next = [{ name: 'a.cdxml', ref: { kind: 'handle', handle: handle() } }, { name: 'd.cdxml', ref: { kind: 'handle', handle: h } }];
    answers.push('save', 'discard');
    expect(await ws.saveAs(b)).toBe(true);
    expect(asked).toEqual(['a.cdxml in a.cdxml, unsaved', 'd.cdxml in d.cdxml, unsaved']);
    expect(ws.tabs).toContain(a);
    expect(a).toMatchObject({ name: 'd.cdxml', dirty: false });
    expect(ws.tabs).not.toContain(d);
    expect(ws.active).toBe(b);
  });
  it('makes a recovery copy of the other tab before the save is written, and before asking', async () => {
    const { ws, a, answers, secured } = await setUp();
    answers.push('discard');
    await ws.saveAs(ws.active);
    expect(secured).toEqual([{ tabs: [a], dirty: true, wrote: 0, asked: 0 }]);
  });
  it('waits for a save of the other tab that begins while its file is looked up', async () => {
    const { ws, a, asked, answers } = await setUp();
    let looks = 0;
    // (the save writes to the file it had, and leaves the tab on it, as a save does)
    const own = { ...handle(), isSameEntry: async (o: { of?: string }) => {
      if (++looks === 2) {
        const save = Promise.resolve().then(() => new Promise((r) => setTimeout(r, 5))).then(() => { sys.wrote.push('AutoSave'); a.ref = { kind: 'handle', handle: own } as never; });
        holdSave(ws, a, save);
      }
      return o.of === 'a';
    } };
    a.ref = { kind: 'handle', handle: own } as never;
    answers.push('discard');
    expect(await ws.saveAs(ws.active)).toBe(true);
    expect(sys.wrote).toEqual(['AutoSave', 'a.cdxml']);
    expect(asked).toHaveLength(1);
    expect(ws.tabs).not.toContain(a);
  });
  // (a browser that can't say whether two of its files are one: the names decide)
  const throwing = () => ({ name: 'a.cdxml', isSameEntry: async () => { throw new Error('no'); } }), silent = () => ({ name: 'a.cdxml', isSameEntry: () => new Promise(() => {}) });
  const hold = (ws: Workspace, owner: object, until: Promise<unknown>, unsure: () => unknown = () => throwing()) => ws.saves.save({ owner, ms: 5, ref: { kind: 'handle', handle: unsure() } as never, prepare: () => 0, write: () => until, apply: () => {}, failed: () => {} });
  it('says that the file chosen is empty where an earlier save of the tab to one of its name never ends', async () => {
    const { ws } = await setUp(async () => {});
    const b = ws.active;
    expect(await hold(ws, b, new Promise(() => {}), silent)).toBe('late');
    sys.picked = silent();
    expect(await ws.saveAs(b)).toBe(false);
    expect(sys.wrote).toEqual([]);
    expect(sys.errors.join(' ')).toContain('a.cdxml was emptied as it was chosen, and nothing was written to it');
  }, 20_000);
  it('writes an export only once a slow save to that file is over, though the browser can’t tell it is that file', async () => {
    const { ws, a } = await setUp();
    let land = (): void => {};
    expect(await hold(ws, a, new Promise<void>((r) => { land = r; }))).toBe('late');
    let isTaken = false;
    const taken = ws.openFiles.take({ kind: 'handle', handle: throwing() } as never).then((over) => { isTaken = true; return over; });
    await new Promise((r) => setTimeout(r, 20));
    expect(isTaken).toBe(false);
    land();
    await (await taken)?.();
    expect(isTaken).toBe(true);
  });
  it('offers no name an open SI project’s file has, though its tab shows a title', async () => {
    const { ws } = await setUp();
    Object.assign(ws.tabs[0], { si: { fileName: 'x (2).chemsi' } });
    expect(ws.namesOpen).toEqual(expect.arrayContaining([ws.tabs[0].name, 'x (2).chemsi']));
  });
  it('leaves alone a tab whose own Save As moves it to another file first', async () => {
    const { ws, a } = await setUp();
    const moving = Promise.resolve().then(() => { a.ref = { kind: 'path', path: '/w/moved.cdxml' }; });
    holdSave(ws, a, moving);
    expect(await ws.saveAs(ws.active)).toBe(true);
    expect(a.ref).toEqual({ kind: 'path', path: '/w/moved.cdxml' });
    expect(a.dirty).toBe(false);
  });
  it('asks about the window that took over when the other tab was closed meanwhile', async () => {
    const { ws, a, asked, answers } = await setUp((w) => w.openBytes(enc('PK\u0003\u0004'), 'a.docx', { kind: 'handle', handle: handle() } as never));
    const b = ws.active;
    ws.activate(a);
    const w = ws.newWindow()!;
    ws.activate(b);
    const spy = vi.spyOn(sys.wrote, 'push').mockImplementationOnce(() => { void ws.close(a); return 1; });
    answers.push('discard');
    expect(await ws.saveAs(b)).toBe(true);
    spy.mockRestore();
    expect(asked).toHaveLength(1);
    expect(ws.tabs).toEqual([b]);
    expect(ws.tabs).not.toContain(w);
  });
  it('and a read-only SI project recovered after its file was replaced counts as unsaved, one just opened does not', async () => {
    const src = body('async function openSiWeb(').replaceAll('import(', 'load(');
    const openOne = async (unsaved: boolean) => {
      const project = { readOnly: true, stoppedSaving: false, warnings: [], folder: {}, addOpenWarning: () => {} };
      const counter = { saved: 0, changes: 0 };
      const load = async (at: string) => ({
        './si/project': { SiProject: { open: async () => project }, SiProjectError: Error },
        './si/unpack-memory': { unpackToMemory: () => ({ renamed: [], leftBeside: [] }), SiUnpackError: Error },
        './si/packed': { siFileStem: (n: string) => n, asSiFile: (n: string) => n, ChangeCounter: function () { return counter; }, renamedNote: () => '', leftBesideNote: () => '' },
        './si/folder': { MemoryFolder: Object }, './si/ids': {},
      } as Record<string, unknown>)[at];
      const nothing = () => {};
      await run<(...a: unknown[]) => Promise<unknown>>(src, {
        load, ws: { tabs: [], noteChange: nothing, openSi: () => ({}) }, siIds: null, siJournal: nothing, reviewAuthor: nothing, stampOf: async () => null, holdRecovery: nothing, siWebStates: new Map(), siTabOf: nothing, loadSiMode: async () => {},
        siChanged: nothing, renderTabs: nothing, updateTitle: nothing, flash: nothing, siWebTabOf: async () => undefined, showError: async (e: string) => { throw new Error(e); },
      })(new Uint8Array(1), 'Example.chemsi', { kind: 'none' }, undefined, unsaved, 'r');
      return project.stoppedSaving;
    };
    expect(await openOne(true)).toBe(true);
    expect(await openOne(false)).toBe(false);
  });
  it('and so for an SI project, saved over another tab’s file or having its own replaced', async () => {
    const p = { readOnly: false }, tab = { si: p, name: 'Example.chemsi' };
    const st = { ref: { kind: 'none' } as unknown, stamp: null as unknown, counter: { saved: 0, changes: 3, get dirty() { return this.saved !== this.changes; } }, folder: { files: new Map() }, name: 'Example.chemsi', recoveryId: 'r' }, saving = webSaving(tab);
    const said: string[] = [], released: unknown[] = [], asked: unknown[] = [], offered: string[] = [];
    const save = run<(tab: unknown, how: string, as: boolean, another?: boolean) => Promise<boolean>>(body('async function saveSiWeb('), {
      siWebStates: new Map([[p, st]]), flash: (m: string) => said.push(m), siWebSaveName: () => st.name, canSaveBack: () => true, canKeepHandles: () => false, mayWrite: async () => true, saveQuestionOpen: () => false, CHEMSI: { extension: 'chemsi' },
      freeName, siAutoSaveOn: () => true, saveFileDialog: async (n: string) => { offered.push(n); return { name: 'Other.chemsi', ref: { kind: 'handle', handle: 'h' } }; }, siTyped: async () => true, siMode: { saved: async () => {} }, packWeb: async () => new Uint8Array(1), webTooBig: async () => null, writeFile: async () => {}, stampOf: async () => null, webStampSoon: async () => ({ now: null }), webSlowNote: () => '', ...closing, inTime, ANSWER_MS,
      ws: { ...saving, namesOpen: ['Example.chemsi', 'example (2).chemsi'], discardChosen: () => false, noteChange: () => {}, takeHandle: async (...a: unknown[]) => { released.push(a); return { replaced: ['the other tab'], end: () => { asked.push('over'); } }; }, askReplaced: async (t: unknown) => { asked.push(t, st.counter.dirty); } }, maybeSame, sameFile: async (x: unknown, y: unknown) => x === y, keepPrefs: { recoveryMinutes: 0 }, renderTabs: () => {}, updateTitle: () => {}, siWebKept: async () => ({ remove: async () => {} }),
    });
    expect(await save(tab, 'saved', true)).toBe(true);
    // (whatever kind of tab has it, this one apart)
    expect(released).toEqual([['h', tab]]);
    // (asked about once this one is saved)
    expect(asked).toEqual(['over', ['the other tab'], false]);
    expect(said).toEqual(['Saved Other.chemsi']);
    expect(await save(tab, 'saved', true, true)).toBe(true);
    expect(offered).toEqual(['Example.chemsi', 'Other (2).chemsi']);
    // (an AutoSave that waited while its file was replaced downloads nothing, and leaves it unsaved)
    st.ref = { kind: 'handle', handle: 'h' };
    st.counter.changes++;
    const auto = save(tab, 'autosaved', false);
    st.ref = { kind: 'none' };
    expect(await auto).toBe(false);
    expect(st.counter.dirty).toBe(true);
    // its own replaced: no file, and all of it unsaved, though it was open read-only
    const from = main.indexOf('    released: (t) => {'), release = main.slice(from, main.indexOf('\n    },\n', from) + 6).replace('released: ', '');
    p.readOnly = true;
    run<(t: unknown) => void>(release, { siWebStates: new Map([[p, st]]) })(tab);
    expect(st.ref).toEqual({ kind: 'none' });
    expect(st.counter.dirty).toBe(true);
    expect(p).toMatchObject({ readOnly: true, stoppedSaving: true });
  });
});
