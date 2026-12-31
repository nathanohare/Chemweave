// @vitest-environment jsdom
//
// Stability review of 2026-12-29, second round: a tab, slide or view that changes in the middle of a
// drag; an update that restarts the app while something waits for an answer or was just saved in
// another program; and SI projects whose changes could not be written.

import { Saves } from '../src/keep/saves';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: async () => null }));
const said: string[] = [];
vi.mock('@tauri-apps/plugin-dialog', () => ({ message: async (m: string) => { said.push(m); return 'Cancel'; }, ask: async () => false }));

import { Deck } from '../src/deck/deck';
import { newDocument } from '../src/document/document';
import { Editor } from '../src/editor/editor';
import { writeCdxml } from '../src/io/cdxml-write';
import { inTime } from '../src/keep/store';
import { Doc } from '../src/model';
import { Renderer } from '../src/render/renderer';
import { ChangeCounter, recoveryAction, SiFiles, type SiSource } from '../src/si/packed';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';
import { CanvasKeys } from '../src/ui/canvas-keys';
import { SiTableEditor, type SiTableHost } from '../src/ui/si-table';
import { questionOpen } from '../src/ui/window-drop';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import { fixture } from './si-merge-fixture';

const measure = (t: string, s: number) => t.length * s * 0.5;
const bytes = (s: string) => new TextEncoder().encode(s);

beforeAll(() => {
  const g = globalThis as { Path2D?: unknown; ResizeObserver?: unknown };
  g.Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
  g.ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, {
    get: (t, k: string) => (k in t ? t[k] : () => ({ width: 10, data: new Uint8ClampedArray(16) })),
    set: (t, k: string, v) => { t[k] = v; return true; },
  })) as never;
  window.requestAnimationFrame = () => 0;
});
beforeEach(() => { said.length = 0; });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); document.body.innerHTML = ''; });

const main = readFileSync('src/main.ts', 'utf8');
/** Stands for anything of main.ts a test doesn't give: it can be called, read and set, and gives itself. */
function anything(): unknown {
  const p: unknown = new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : k === Symbol.iterator ? function* () {} : p), apply: () => p, construct: () => p as object, set: () => true });
  return p;
}
/** Some of main.ts run by itself, with `deps` for what it uses (anything else is `anything`). `last`: what is handed back. */
function fromMain<T>(code: string, last: string, deps: Record<string, unknown>): T {
  const js = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const scope = new Proxy(deps, { has: (_, k) => typeof k === 'string' && (k in deps || !(k in globalThis)), get: (t, k) => (k === Symbol.unscopables ? undefined : k in t ? t[k as string] : anything()), set: (t, k, v) => { t[k as string] = v; return true; } });
  return new Function('scope', `with (scope) { ${js}\nreturn ${last}; }`)(scope) as T;
}
const part = (from: string) => { const i = main.indexOf(from); return i < 0 ? '' : main.slice(i, main.indexOf('\n}\n', i) + 2); };

function workspace(extra: Partial<WorkspaceHooks> = {}) {
  const host = new Doc();
  const ws = new Workspace(host, {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {}, measure,
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array(1) },
    ...extra,
  } as unknown as WorkspaceHooks);
  return { ws, host };
}
/** A drawing with an atom at 0, 0, and that atom. */
function drawn(d: Doc): number { return d.edit('draw', () => d.addAtom(0, 0)).id; }

const pointer = (type: string, x: number, y: number, more: Record<string, unknown> = {}) => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1 });
  Object.assign(e, { pointerId: 1, pointerType: 'mouse' }, more);
  return e as PointerEvent;
};
function editorOn(doc: Doc) {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  overlay.setPointerCapture = () => {};
  const r = new Renderer(scene, overlay);
  const editor = new Editor(doc, r, host);
  r.view = { scale: 1, ox: 0, oy: 0 };
  return { editor, press: (type: string, x: number, y: number) => r.overlay.dispatchEvent(pointer(type, x, y)) };
}

describe('leaving a drawing in the middle of a drag', () => {
  it('a drawing in a split screen keeps what it has when its side closes', () => {
    const { ws, host } = workspace();
    const id = drawn(host), drawing = ws.active;
    ws.noteChange();
    const words = ws.newDocument();
    ws.setSplit({ left: drawing, right: words });
    expect(ws.pane).toBe(drawing);
    host.begin('Move');
    host.moveAtoms([id], 30, 0);
    ws.setSplit(null);
    expect(ws.docOf(drawing).atoms.get(id)!.x).toBe(30);
    expect(host.atoms.size).toBe(0);
    ws.activate(drawing);
    expect(host.atoms.get(id)!.x).toBe(30);
    host.undo();
    expect(host.atoms.get(id)!.x).toBe(0);
  });
  it('the drawing behind a structure box comes back', () => {
    const doc = new Doc(), behind = new Doc(), kept: unknown[] = [];
    drawn(doc);
    doc.swap(behind);                        // (the box's own, empty drawing is in the app's document)
    doc.begin('Draw');
    doc.addAtom(5, 5); doc.addAtom(9, 9);
    const deps: Record<string, unknown> = { doc, cellEdit: { saved: behind, done: (r: unknown) => kept.push(r), owner: null }, place: null, kbArea: null, kbLent: null };
    fromMain<(keep: boolean) => void>(part('function finishCellStructure('), 'finishCellStructure', deps)(true);
    expect(doc.atoms.size).toBe(1);
    expect(deps.cellEdit).toBeNull();
    expect((kept[0] as { atoms: unknown[] }).atoms).toHaveLength(2);
  });
  it('a slide put away then still counts the change', () => {
    const host = new Doc(), deck = Deck.blank(host);
    deck.attach();
    host.begin('Draw');
    host.addAtom(5, 5);
    const before = deck.edits;
    deck.detach();
    expect(deck.isAttached).toBe(false);
    expect(deck.edits).toBeGreaterThan(before);
    deck.attach();
    expect(host.atoms.size).toBe(1);
  });
  it('a file whose tab could not be shown still knows how its file was', async () => {
    const { ws, host } = workspace({ leave: () => { throw new Error('not now'); } });
    drawn(host);
    ws.noteChange();
    const d = new Doc();
    drawn(d);
    const file = bytes(writeCdxml(d, { name: 'b.cdxml', textMeasure: measure }));
    expect(await ws.openBytes(file, 'b.cdxml', { kind: 'path', path: '/share/b.cdxml' }, 'b.cdxml', { modified: 5, size: file.length })).toBe(false);
    const t = ws.tabs.find((x) => x.name === 'b.cdxml');
    expect(t?.stamp).toEqual({ modified: 5, size: file.length });
    // (one no stamp could be taken of is asked about at its first save)
    await ws.openBytes(file, 'c.cdxml', { kind: 'path', path: '/share/c.cdxml' }, 'c.cdxml', null as never);
    expect(ws.tabs.find((x) => x.name === 'c.cdxml')?.stampUnknown).toBe(true);
  });
  it('a pen stroke stays in the drawing it was begun in', () => {
    const doc = new Doc(), other = new Doc(), { editor, press } = editorOn(doc);
    editor.setTool('ink-pen');
    press('pointerdown', 10, 10);
    for (let i = 1; i < 12; i++) press('pointermove', 10 + i * 5, 10 + (i % 3) * 8);
    editor.finishUnfinished();
    doc.swap(other);
    press('pointermove', 200, 200);
    press('pointerup', 220, 220);
    expect(doc.shapes.size).toBe(0);
    expect(other.shapes.size).toBe(1);
  });
  it('a press that hadn’t moved, or a move begun, goes no further in the next drawing', () => {
    const doc = new Doc(), other = new Doc(), { editor, press } = editorOn(doc);
    const id = drawn(doc), there = drawn(other);
    editor.setTool('select');
    press('pointerdown', 0, 0);
    editor.finishUnfinished();
    doc.swap(other);
    press('pointermove', 60, 60);
    press('pointerup', 60, 60);
    expect(doc.atoms.get(there)).toMatchObject({ x: 0, y: 0 });
    // (moved already: it ends where it got to, as one step)
    doc.swap(other);
    press('pointerdown', 0, 0);
    press('pointermove', 20, 0);
    press('pointermove', 40, 0);
    editor.finishUnfinished();
    expect(doc.editing).toBe(false);
    expect(doc.atoms.get(id)!.x).not.toBe(0);
    doc.undo();
    expect(doc.atoms.get(id)!.x).toBe(0);
  });
  it('a text box being drawn isn’t typed in once another drawing is here', () => {
    const doc = new Doc(), { editor, press } = editorOn(doc);
    editor.setTool('text');
    press('pointerdown', 10, 10);
    press('pointermove', 200, 90);
    editor.finishUnfinished();
    expect((editor as unknown as { captionEd: unknown }).captionEd).toBeFalsy();
  });
  it('a press is forgotten, with no step, when Undo goes to another slide', () => {
    const doc = new Doc(), { editor, press } = editorOn(doc), id = drawn(doc);
    editor.setTool('select');
    press('pointerdown', 0, 0);
    press('pointermove', 20, 0);
    press('pointermove', 40, 0);
    editor.dropUnfinished();
    expect(doc.editing).toBe(false);
    expect(doc.atoms.get(id)!.x).toBe(0);
  });
  it('a guide being dragged is let go where it was', () => {
    const view = { showGuides: true, guides: { x: [100], y: [] } }, set = vi.fn();
    const deck = { size: { w: 720, h: 540 }, settings: { view }, setSettings: set };
    const deps = { host: document.body, renderer: { overlay: document.createElement('div'), view: { ox: 0, oy: 0, scale: 1 }, repaintAll: () => {} }, rulerPrefs: { units: 'in', from: 'edge' }, dropGuideDrag: null };
    const at = main.indexOf('function dropSlideDrags(');
    const { start, drop } = fromMain<{ start: (...a: unknown[]) => void; drop: () => void }>(
      `${at < 0 ? 'function dropSlideDrags() {}' : part('function dropSlideDrags(')}\n${part('function startGuideDrag(')}`, '{ start: startGuideDrag, drop: dropSlideDrags }', deps);
    const moving = { ...view, guides: { x: [100], y: [] } };
    start(deck, moving, { axis: 'x', i: 0 }, pointer('pointerdown', 100, 10), 'Move Guide', view);
    window.dispatchEvent(pointer('pointermove', 180, 10));
    drop();
    window.dispatchEvent(pointer('pointermove', 260, 10));
    window.dispatchEvent(pointer('pointerup', 260, 10));
    expect(set).not.toHaveBeenCalled();
    expect(deck.settings.view.guides.x).toEqual([100]);
    // (both ways of leaving call it off: another tab, and another slide)
    expect(main).toMatch(/leave: \(tab\) => \{\s*dropSlideDrags\(\);/);
    expect(main).toMatch(/deck\.onLeave = \(\) => \{ dropSlideDrags\(\);/);
  });
  it('a keyframe being dragged is let go where it was', () => {
    const deck = Deck.blank(new Doc());
    deck.attach();
    deck.addCanvasSlide();
    const overlay = document.createElement('div');
    let at = { x: 5, y: 5 };
    const keys = new CanvasKeys(overlay, { deck: () => deck, view: () => ({ scale: 1 }) as never, pointAt: () => ({ p: at, taken: false }), repaint: () => {}, begin: () => {}, picked: () => {} });
    const before = JSON.stringify(deck.current!.canvas);
    overlay.dispatchEvent(pointer('pointerdown', 5, 5));
    at = { x: 105, y: 85 };
    window.dispatchEvent(pointer('pointermove', 105, 85));
    expect((keys as unknown as { live: unknown }).live).not.toBeNull();
    keys.drop();
    expect((keys as unknown as { live: unknown }).live).toBeNull();
    window.dispatchEvent(pointer('pointerup', 105, 85));
    expect(JSON.stringify(deck.current!.canvas)).toBe(before);
  });
});

describe('restarting for an update', () => {
  /** What the app does before the installer runs, with `ws` as given; `kept` is called when the tabs are kept. */
  function closing(ws: Record<string, unknown>, deps: Record<string, unknown> = {}) {
    const i = main.indexOf('  closing: async () => {\n    restartMade = null;'), body = main.slice(i, main.indexOf('  // (only what this attempt kept goes', i));
    const kept = vi.fn(async () => [] as string[]);
    const all: Record<string, unknown> = {
      ws: { tabs: [], typingWaits: false, finishWrites: async () => {}, bringInSaves: async () => {}, ...ws }, siSavedAll: async () => [], finishForUpdate: async () => {}, saveQuestionOpen: () => false, questionOpen,
      inTime, ANSWER_MS: 1000, KEEP_TABS_MS: 1000, KEPT_CLOSE_MS: 1000, updates: { unkeptAgreed: [] }, load: async () => ({ keepForRestart: kept, forgetRestart: async () => {} }), keptWritten: async () => {}, within: async () => {}, releaseSiProjects: async () => {}, unblockUpdate: null, ...deps,
    };
    const { closing: go } = fromMain<{ closing: () => Promise<void> }>(`const o = {\n${body.replace(/import\('\.\/keep\/restart'\)/g, 'load()')}\n};`, 'o', all);
    return { go, kept };
  }
  it('goes ahead with nothing in the way', async () => {
    const { go, kept } = closing({});
    await go();
    expect(kept).toHaveBeenCalledOnce();
  });
  it('is called off while a cell’s validation alert waits for its answer', async () => {
    const { go, kept } = closing({ typingWaits: true });
    await expect(go()).rejects.toThrow('needs an answer first');
    expect(kept).not.toHaveBeenCalled();
  });
  it('goes ahead beside a tool’s window that stays open, such as Find and Replace', async () => {
    document.body.innerHTML = '<dialog class="ask" open></dialog>';
    const { go, kept } = closing({});
    await go();
    expect(kept).toHaveBeenCalledOnce();
  });
  it('is called off when an SI project’s latest change could not be written', async () => {
    const { go, kept } = closing({}, { siSavedAll: async (lost: string[] = []) => { lost.push('Example.chemsi'); return []; } });
    await expect(go()).rejects.toThrow('the latest change to Example.chemsi could not be written');
    expect(kept).not.toHaveBeenCalled();
  });
  it('is called off while an SI project’s save asks what to keep, before or during it', async () => {
    document.body.innerHTML = '<dialog class="ask is-modal" open></dialog>';
    const one = closing({});
    await expect(one.go()).rejects.toThrow('needs an answer first');
    document.body.innerHTML = '';
    // (the question comes up while the save is waited for)
    const si = {}, tab = { si }, saves = new Saves(), two = closing({ tabs: [tab], saves }, { ANSWER_MS: 30, siFileStates: new Map([[si, {}]]) });
    void saves.save({ owner: tab, ref: { kind: 'path', path: '/x/Example.chemsi' }, prepare: () => new Promise<null>(() => { setTimeout(() => { document.body.innerHTML = '<dialog class="ask is-modal" open></dialog>'; }, 5); }), write: async () => {}, apply: () => {}, failed: () => {} });
    await expect(two.go()).rejects.toThrow('needs an answer first');
    expect(two.kept).not.toHaveBeenCalled();
  });
  it('is called off while an SI project is being saved to a drive that doesn’t answer', async () => {
    const si = {}, tab = { si }, saves = new Saves(), { go, kept } = closing({ tabs: [tab], saves }, { ANSWER_MS: 30, siFileStates: new Map([[si, {}]]) });
    void saves.save({ owner: tab, ms: 10, ref: { kind: 'path', path: '/x/Example.chemsi' }, prepare: () => true, write: () => new Promise(() => {}), apply: () => {}, failed: () => {} });
    await expect(go()).rejects.toThrow('an SI project is still being saved');
    expect(kept).not.toHaveBeenCalled();
  });
  it('brings in what was just saved in the program an object is open in', async () => {
    const order: string[] = [], bringIn = vi.fn(async () => { order.push('in'); });
    const { ws } = workspace({ bringIn });
    const { go, kept } = closing({ bringInSaves: () => ws.bringInSaves() });
    kept.mockImplementation(async () => { order.push('kept'); return []; });
    await go();
    expect(order).toEqual(['in', 'kept']);
  });
});

describe('an SI project whose changes could not be written', () => {
  const w = { working: '/data/si-working/1-2', root: '/data/si-working/1-2/Example SI' };
  const note = (unsaved: boolean): SiSource => ({ file: '/share/Example.chemsi', title: 'Example SI', opened: '', unsaved, stamp: null, root: w.root });
  it('is offered back when its note couldn’t be written over the one there', async () => {
    const files = new Map<string, string>();
    let held = false;
    const si = new SiFiles((async (cmd: string, a: { path: string; contents: string }) => {
      if (cmd === 'write_text_file') { if (held && a.path.endsWith('/source.json')) throw new Error('in use'); files.set(a.path, a.contents); return; }
      const got = files.get(a.path);
      if (got === undefined) throw new Error('not found');
      return got;
    }) as never);
    const left = { working: w.working, modified: Date.now(), mine: false, root: w.root };
    const what = async () => recoveryAction(left, await si.source(w.working), new Set());
    await si.note(w, note(false));
    expect(await what()).toBe('discard');
    held = true;
    await si.note(w, note(true)).catch(() => {});
    expect(await what()).toBe('offer');
    expect((await si.source(w.working))?.file).toBe('/share/Example.chemsi');
    // (saved since: nothing to offer; and a note that nothing is unsaved never goes in the other file)
    await expect(si.note(w, note(false))).rejects.toThrow('in use');
    expect(await what()).toBe('offer');
    held = false;
    await si.note(w, note(false));
    expect(await what()).toBe('discard');
  });
  it('is offered back also when the computer’s clock was set back since', async () => {
    const files = new Map<string, string>();
    let held = false;
    const run = () => new SiFiles((async (cmd: string, a: { path: string; contents: string }) => {
      if (cmd === 'write_text_file') { if (held && a.path.endsWith('/source.json')) throw new Error('in use'); files.set(a.path, a.contents); return; }
      const got = files.get(a.path);
      if (got === undefined) throw new Error('not found');
      return got;
    }) as never);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(9_000_000);
    await run().note(w, note(false));
    clock.mockReturnValue(1_000_000);
    held = true;
    const next = run();
    await next.note(w, note(true));
    expect((await next.source(w.working))?.unsaved).toBe(true);
  });
  /** An SI project open over a folder that can be made to fail, with `siTyped` asking `saved` to write what is typed. */
  async function project() {
    const disk = new MemoryFolder();
    disk.files = new Map(fixture());
    const counter = new ChangeCounter(disk), p = await SiProject.open(counter);
    const typed = (saved: () => Promise<unknown>) => fromMain<(p: unknown, wait: (x: Promise<void>) => Promise<void>) => Promise<boolean>>(part('async function siTyped('), 'siTyped', {
      siMode: { saved, failures: () => 0, unwritten: () => false }, siFileStates: new Map([[p, { counter }]]), siWebStates: new Map(),
    })(p, (x) => x);
    const full = () => { disk.writeText = async () => { throw new Error('disk full'); }; disk.writeBytes = async () => { throw new Error('disk full'); }; };
    return { p, disk, typed, full };
  }
  it('counts a table’s cell that could not be written, which its own page says', async () => {
    const { p, typed, full } = await project(), section = p.sections.find((x) => x.id === 's-c1aa3466')!, flashes: string[] = [];
    const e = new SiTableEditor({ project: p, section, flash: (m: string) => { flashes.push(m); }, label: () => '', mentionable: () => [], selectionChanged: () => {}, remove: async () => {}, cellsBeside: () => 0, textWidth: () => 468, painter: () => null, stopPainting: () => {}, step: (_: string, f: () => Promise<void>) => f() } as unknown as SiTableHost, 't-1ece4eb2', 'Table S1');
    document.body.replaceChildren(e.el);
    await e.load();
    const type = async (text: string) => {
      const box = e.el.querySelector('td[data-r="1"][data-c="1"] .si-rich')!;
      box.dispatchEvent(new Event('focus')); box.textContent = text; box.dispatchEvent(new Event('input', { bubbles: true }));
      await e.commit(); await e.settled();
    };
    expect(await typed(() => type('98'))).toBe(true);
    full();
    expect(await typed(() => type('99'))).toBe(false);
    expect(flashes.at(-1)).toContain('disk full');
  });
  it('counts a text that another program’s save stands in the way of', async () => {
    const { p, disk, typed } = await project();
    p.readFrontText('general');
    const path = [...disk.files.keys()].find((k) => k.endsWith('general.md') || k.includes('general'));
    expect(path).toBeTruthy();
    disk.files.set(path!, bytes('Theirs'));
    expect(await typed(() => p.writeFrontText('general', 'Mine', ['What was read']).catch(() => {}))).toBe(false);
  });
  /** saveSiFile with a project whose typing fails to be written `fails` times. */
  function saving(fails: number) {
    const flashes: string[] = [], errors: string[] = [], si = {}, tab: { si: { file: string; refusals: number } } & Record<string, unknown> = { id: 1, name: 'Example.chemsi', mode: 'si', si: { file: '/x/Example.chemsi', refusals: 0 } };
    const counter = { changes: 4, saved: 1, failed: 0, get dirty() { return this.changes !== this.saved; }, touch() { this.changes++; }, entries: async () => [] };
    const st = { counter, working: w, stamp: null, autoPaused: false, untilSaved: false, notedDirty: false };
    let failed = 0;
    const deps = {
      siWebStates: new Map(), siFileStates: new Map([[tab.si, st]]), inTime, samePath: (a: string, b: string) => a === b,
      siMode: { saved: async () => { failed += fails; }, failures: () => failed, isAskingOf: () => questionOpen(), unwritten: () => false }, questionOpen, ANSWER_MS: 1000, saveQuestionOpen: () => false, savedOverCheck: () => null, stampOf: async () => ({ modified: 1, size: 1 }), fileMissing: async () => false,
      load: async () => ({ asSiFile: (f: string) => f, packSkips: () => [] }), siCall: async () => 'x', siFiles: async () => ({ pack: async () => 1 }), noteSiSource: async () => true, baseName: (p: string) => p.slice(p.lastIndexOf('/') + 1),
      flash: (m: string) => flashes.push(m), showError: async (m: string) => { errors.push(m); }, ws: { discardChosen: () => false, noteChange: () => {}, saves: new Saves(), tabs: [tab] }, renderTabs: () => {}, updateTitle: () => {}, siSlowNote: () => '',
    };
    const code = `${part('async function siTyped(')}\n${main.match(/^const siNotAllNote = .*$/m)?.[0] ?? ''}\n${part('function siNotAll(')}\n${main.match(/^const siGone = .*$/m)![0]}\n${part('function siPackWay(').replaceAll("import('./si/packed')", 'load()')}\n${part('async function saveSiFile(')}`;
    const save = fromMain<(t: unknown, how: string) => Promise<boolean>>(code, 'saveSiFile', deps);
    return { save: (how: string) => save(tab, how), st, flashes, errors, si };
  }
  it('doesn’t read as saved when what was typed never reached its folder', async () => {
    const ok = saving(0);
    expect(await ok.save('saved')).toBe(true);
    expect(ok.flashes).toEqual(['Saved Example.chemsi']);
    expect(ok.st.counter.dirty).toBe(false);
    const bad = saving(1);
    await bad.save('saved');
    expect(bad.flashes).not.toContain('Saved Example.chemsi');
    expect(bad.errors.join()).toContain('without your latest change');
    expect(bad.st.counter.dirty).toBe(true);
    // (AutoSave says so once and stops, as for any save it can't make)
    const auto = saving(1);
    await auto.save('autosaved');
    expect(auto.st.counter.dirty).toBe(true);
    expect(auto.st.autoPaused).toBe(true);
  });
  it('leaves it to the question when another program’s change stands in the way', async () => {
    document.body.innerHTML = '<dialog class="ask is-modal" open></dialog>';
    const s = saving(1);
    await s.save('autosaved');
    await s.save('saved');
    expect([s.errors, s.flashes, s.st.autoPaused]).toEqual([[], [], false]);
  });
  it('keeps Chemweave open when it closes, with that question or Save Changes', async () => {
    const flush = vi.fn(async () => { document.body.innerHTML = '<dialog class="ask is-modal" open></dialog>'; return true; });
    const { ws } = workspace({ si: { flush, changes: () => 0, dirty: () => false, discarded: () => {} } as never });
    const tab = ws.active;
    tab.mode = 'si';
    expect(await ws.closeAll()).toBe(false);
    expect(await ws.close(tab)).toBe(false);
    expect(flush).toHaveBeenCalledTimes(2);
    expect(ws.tabs).toContain(tab);
  });
  it('isn’t offered back when a later note says all of it is saved', async () => {
    const files = new Map<string, string>();
    let fail: (e: Error) => void = () => {}, isFirst = true;
    const si = new SiFiles((async (cmd: string, a: { path: string; contents: string }) => {
      if (cmd === 'write_text_file') {
        if (isFirst) { isFirst = false; await new Promise((_, no) => { fail = no; }); }
        files.set(a.path, a.contents);
        return;
      }
      const got = files.get(a.path);
      if (got === undefined) throw new Error('not found');
      return got;
    }) as never);
    const slow = si.note(w, note(true));
    await si.note(w, note(false));
    fail(new Error('in use'));
    await slow;
    expect((await si.source(w.working))?.unsaved).toBe(false);
  });
  it('every way of saving one looks for changes that couldn’t be written', () => {
    for (const name of ['siPackWay', 'siSharedWay', 'siSharedAsWay', 'saveSiWithoutHistory', 'saveSiWeb']) {
      const b = part(`function ${name}(`);
      expect(b, name).toMatch(/all = \(?await siTyped\(/);
      expect(b, name).toMatch(/if \(!all\) siNotAll\(|siNotAllNote\(/);
    }
  });
});
