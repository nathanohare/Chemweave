// @vitest-environment jsdom
//
// Batch #1163 (app shell, workspace, clipboard, command search): split pane caption on closeNow,
// in-flight AutoSave / Word snapshot stopped after Don't Save, live canvas paneEntered on reload,
// replacing a secondary window tab re-points owner and siblings, refused copy paste paths,
// closeAll re-entrancy, hung-write skip, SI re-check on edit during wait,
// single-tab closeNow wait, and script-aware Search Commands.

import { holdSave } from './saves-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const mocks = vi.hoisted(() => ({
  asked: [] as string[],
  answers: [] as ('save' | 'discard' | 'cancel')[],
  onAsk: null as null | (() => void),
  writes: 0,
}));

vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => false,
  invoke: async () => { throw new Error('no desktop'); },
}));

vi.mock('../src/io/files', async (orig) => ({
  ...(await orig<typeof import('../src/io/files')>()),
  askSaveChanges: async (name: string) => { mocks.asked.push(name); mocks.onAsk?.(); return mocks.answers.shift() ?? 'cancel'; },
  writeFile: async () => { mocks.writes++; },
}));

import { docMode } from './doc-mode-harness';
import { rig, stubBrowser } from './review-batch12-harness';
import { Doc } from '../src/model';
import { newDocument } from '../src/document/document';
import { writeCdxml } from '../src/io/cdxml-write';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import { holdSaveQuestion } from '../src/io/save-question';
import { matchScore, searchCommands } from '../src/ui/command-search';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';
import { SnapshotKeeper, snapshotDocxName } from '../src/si/snapshot-docx';
import { SiRichBox } from '../src/ui/si-rich';

const measure = (t: string, s: number) => t.length * s * 0.5;

function workspace(over: Partial<WorkspaceHooks> = {}) {
  const host = new Doc();
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure,
    sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array([1, 2, 3]) },
    ...over,
  };
  return { ws: new Workspace(host, hooks), host };
}

function oneAtom(): Uint8Array {
  const d = new Doc();
  d.edit('draw', () => d.addAtom(10, 10, 6));
  return new TextEncoder().encode(writeCdxml(d, { name: 'one.cdxml', textMeasure: measure }));
}

function oneAtomContents() {
  const d = new Doc();
  d.edit('draw', () => d.addAtom(10, 10, 6));
  return d.contents();
}

afterEach(async () => {
  mocks.asked.length = 0;
  mocks.answers.length = 0;
  mocks.onAsk = null;
  mocks.writes = 0;
  (await import('../src/io/clipboard')).forgetCopy();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('closeNow ▸ split pane caption when closing the active tab', () => {
  it('flushes the split screen canvas caption and marks it dirty', async () => {
    let typing = true;
    const env = workspace({
      paneLeave: () => { if (typing) { typing = false; env.host.edit('Type', () => env.host.addAtom(30, 30, 6)); } },
    });
    const { ws } = env;
    await ws.openBytes(oneAtom(), 'one.cdxml', { kind: 'path', path: '/files/one.cdxml' });
    const canvas = ws.active;
    const words = ws.newDocument();
    ws.setSplit({ left: canvas, right: words });
    expect(canvas.dirty).toBe(false);
    expect(await ws.close(words)).toBe(true);
    expect(canvas.dirty).toBe(true);
  });
});

describe('In-flight AutoSave and Word snapshot ▸ stopped after Don’t Save', () => {
  it('does not write an AutoSave that was encoding when Save Changes opened or Don’t Save was chosen', async () => {
    const { ws } = workspace();
    const doc = ws.newDocument();
    doc.ref = { kind: 'path', path: '/files/a.docx' };
    doc.name = 'a.docx';
    doc.dirty = true;
    let encodeStarted!: () => void;
    const started = new Promise<void>((r) => { encodeStarted = r; });
    let releaseEncode!: () => void;
    ws.encode = async () => {
      encodeStarted();
      await new Promise<void>((r) => { releaseEncode = r; });
      return { data: new Uint8Array([1]), type: { description: 'Word', extension: 'docx', mime: 'application/octet-stream' }, note: '' };
    };
    const autoSave = ws.save(doc, 'autosaved');
    await started;
    const releaseQuestion = holdSaveQuestion();
    releaseEncode();
    expect(await autoSave).toBe(false);
    releaseQuestion();
    expect(mocks.writes).toBe(0);
  });

  it('stops a Word snapshot in flight before writing when the project closes with Don’t Save', async () => {
    const folder = new MemoryFolder('Example');
    const p = await SiProject.create(folder, 'Example SI');
    let docxStarted!: () => void;
    const started = new Promise<void>((r) => { docxStarted = r; });
    let releaseDocx!: () => void;
    const keeper = new SnapshotKeeper({
      compileHost: () => ({ contentsOf: () => null, sizeOf: () => null, facts: async () => [] }),
      docx: async () => { docxStarted(); await new Promise<void>((r) => { releaseDocx = r; }); return new Uint8Array([1, 2, 3]); },
      saved: async () => {},
      flash: () => {},
    }, 60_000);
    keeper.changed(p);
    const run = keeper.snapshot(p, 'timer');
    await started;
    const closing = keeper.closing(p, false);
    releaseDocx();
    expect(await run).toBe('skipped');
    await closing;
    expect(await folder.exists(snapshotDocxName(p.title))).toBe(false);
  });

  it('stops a desktop SI AutoSave pack already running when Don\u2019t Save is chosen, before it replaces the file', async () => {
    const { SiFiles } = await import('../src/si/packed');
    const calls: [string, unknown][] = [];
    const files = new SiFiles((async (cmd: string, args: unknown) => { calls.push([cmd, args]); return 0; }) as never);
    await files.pack('/w/p', '/docs/p.chemsi', [], 'tok-1');
    await files.cancelPack('tok-1');
    expect(calls).toEqual([['si_pack', { root: '/w/p', file: '/docs/p.chemsi', skip: [], token: 'tok-1' }], ['si_pack_cancel', { token: 'tok-1' }]]);
    // (the app packs an AutoSave under a token, and Don't Save stops that token)
    const main = readFileSync(join(__dirname, '..', 'src', 'main.ts'), 'utf8');
    const save = main.slice(main.indexOf('async function saveSiFile('), main.indexOf('async function saveSiFileAs('));
    // (the stamp of the file it may replace goes with it: tests/c-si-keeps-2589.test.ts)
    expect(save).toContain("siPackAs(st, await siFiles(), st.working.root, file, skip, onlyOver, how === 'autosaved')");
    expect(save).toContain('if (isAuto) st.autoPack = token;');
    expect(save).toContain('await files.pack(root, file, skip, token, over);');
    expect(main).toMatch(/discarded: \(t\) => \{[\s\S]{0,400}stopSiAutoSave\(file\)/);
    expect(main).toMatch(/function stopSiAutoSave[\s\S]{0,200}cancelPack\(packing\)/);
    // (and a pack stopped is said nowhere: AutoSave isn't paused for it)
    expect(save).toContain('.startsWith(PACK_STOPPED)');
  });

  it('completes a timer Word snapshot in flight when closing() joins it while saveQuestionOpen is held', async () => {
    const folder = new MemoryFolder('Example');
    const p = await SiProject.create(folder, 'Example SI');
    let docxStarted!: () => void;
    const started = new Promise<void>((r) => { docxStarted = r; });
    let releaseDocx!: () => void;
    const keeper = new SnapshotKeeper({
      compileHost: () => ({ contentsOf: () => null, sizeOf: () => null, facts: async () => [] }),
      docx: async () => { docxStarted(); await new Promise<void>((r) => { releaseDocx = r; }); return new Uint8Array([1, 2, 3]); },
      saved: async () => {},
      flash: () => {},
    }, 60_000);
    keeper.changed(p);
    const run = keeper.snapshot(p, 'timer');
    await started;
    const releaseQuestion = holdSaveQuestion();
    try {
      const closing = keeper.closing(p, true);
      releaseDocx();
      expect(await run).toBe('written');
      expect(await closing).toBe('written');
      expect(await folder.exists(snapshotDocxName(p.title))).toBe(true);
    } finally {
      releaseQuestion();
    }
  });
});

describe('Reload ▸ active document with a live canvas beside it', () => {
  it('calls paneEntered for the live canvas so its zoom and scroll are restored', async () => {
    const paneEntered = vi.fn();
    const { ws } = workspace({ paneEntered });
    await ws.openBytes(oneAtom(), 'one.cdxml', { kind: 'path', path: '/files/one.cdxml' });
    const canvas = ws.active;
    const words = ws.newDocument();
    Object.assign(words, { name: 'report.docx', ref: { kind: 'path', path: '/files/report.docx' } });
    ws.setSplit({ left: canvas, right: words });
    paneEntered.mockClear();
    const reloaded = await ws.openAs(new Uint8Array([80, 75, 3, 4]), 'report.docx', { name: 'report.docx', ref: words.ref, dirty: false, stamp: null, replace: words, behind: true });
    expect(reloaded).not.toBeNull();
    expect(ws.pane).toBe(canvas);
    expect(paneEntered).toHaveBeenCalledWith(canvas);
  });
});

describe('openAs ▸ replacing a tab that is itself a window of a document', () => {
  it('replaces the owner tab and re-points every window to the new document', async () => {
    const { ws } = workspace();
    const main = ws.newDocument();
    Object.assign(main, { name: 'report.docx', ref: { kind: 'path', path: '/files/report.docx' } });
    const win2 = ws.newWindow()!;
    const win3 = ws.newWindow()!;
    ws.activate(win2);
    const replaced = await ws.openAs(new Uint8Array([80, 75, 3, 4]), 'report.docx', { name: 'report.docx', ref: main.ref, dirty: true, stamp: null, replace: win2, behind: true });
    expect(replaced).not.toBeNull();
    expect(ws.tabs).not.toContain(main);
    expect(win2.windowOf).toBe(replaced);
    expect(win3.windowOf).toBe(replaced);
    expect(win2.document).toBe(replaced!.document);
    expect(win3.document).toBe(replaced!.document);
    expect(ws.active).toBe(win2);
  });
});

describe('Paste after a refused figure copy', () => {
  it('does not paste stale clipboard text into a document text box or on Keep Text Only', async () => {
    const flashes: string[] = [];
    const { dm, f } = await docMode({}, {
      copyRefused: () => true,
      readPaste: async () => ({ drawing: oneAtomContents() }),
      flash: (m: string) => { flashes.push(m); },
    });
    const ev = () => {
      const e = new Event('paste', { cancelable: true }) as ClipboardEvent;
      Object.defineProperty(e, 'clipboardData', { value: { getData: (k: string) => (k === 'text/plain' ? 'stale text' : '') } });
      return e;
    };
    // Keep Text Only in the document body
    (dm as unknown as { plainPaste: boolean }).plainPaste = true;
    await dm.paste(ev());
    expect(f.t.runs.map((r) => r.text).join('')).not.toContain('stale text');
    expect(flashes.at(-1)).toMatch(/no text to paste/);
    // Paste into a text box
    const pasted: string[] = [];
    (f as unknown as { box: unknown }).box = { ed: { pastePlain: (t: string) => { pasted.push(t); }, replaceSelection: () => {} } };
    await dm.paste(ev());
    expect(pasted).toEqual([]);
    expect(flashes.at(-1)).toMatch(/no text to paste/);
  });

  it('readClipboardText returns empty string after a refused copy, and Sheet Paste Special names the drawing', async () => {
    const clip = await import('../src/io/clipboard');
    const g = globalThis as unknown as { ClipboardItem?: unknown; Path2D?: unknown };
    const realItem = g.ClipboardItem;
    const realClip = navigator.clipboard;
    g.ClipboardItem = class { static supports() { return false; } constructor(public items: Record<string, unknown>) {} };
    g.Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { write: async () => { throw new Error('NotAllowedError'); }, readText: async () => 'stale SMILES' },
    });
    try {
      const d = new Doc();
      d.edit('Draw', () => { const a = d.addAtom(0, 0, 6).id, b = d.addAtom(14.4, 0, 6).id; d.addBond(a, b); });
      await clip.copyDrawing(d, null);
      expect(await clip.readClipboardText()).toBe('');
    } finally {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: realClip });
      g.ClipboardItem = realItem;
    }
    stubBrowser();
    const { mode, flashes } = rig(['Sheet1'], {
      readCells: async () => ({ drawing: oneAtomContents(), foreign: true }),
    });
    await mode.pasteWith({ what: 'values', op: 'none', skipBlanks: false, transpose: false });
    expect(flashes.at(-1)).toBe('Paste Special pastes cells: the clipboard holds a drawing.');
  });

  it('Ctrl+V into SI rich boxes ignores stale clipboard text and routes figure-capable boxes to pasteObject', async () => {
    const clip = await import('../src/io/clipboard');
    const g = globalThis as unknown as { ClipboardItem?: unknown; Path2D?: unknown };
    const realItem = g.ClipboardItem;
    const realClip = navigator.clipboard;
    const realExec = document.execCommand;
    const exec = vi.fn(() => true);
    g.ClipboardItem = class { static supports() { return false; } constructor(public items: Record<string, unknown>) {} };
    g.Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { write: async () => { throw new Error('NotAllowedError'); }, readText: async () => 'stale text' },
    });
    document.execCommand = exec;
    try {
      const d = new Doc();
      d.edit('Draw', () => { const a = d.addAtom(0, 0, 6).id, b = d.addAtom(14.4, 0, 6).id; d.addBond(a, b); });
      await clip.copyDrawing(d, null);
      const makePaste = () => {
        const e = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
        Object.defineProperty(e, 'clipboardData', { value: { getData: (k: string) => (k === 'text/plain' ? 'stale text' : k === 'text/html' ? '<b>stale text</b>' : ''), files: [], types: ['text/plain', 'text/html'] } });
        return e;
      };
      expect(clip.pasteHoldsDrawing(makePaste())).toBe(true);
      const refused: string[] = [];
      const plainBox = new SiRichBox('', { label: (r) => r, changed: () => {}, refused: (m) => refused.push(m) }, false);
      document.body.append(plainBox.el);
      plainBox.el.dispatchEvent(makePaste());
      expect(exec).not.toHaveBeenCalled();
      expect(refused).toEqual(['There is no text to paste: the drawing copied last has none.']);
      let pastedObj = false;
      const secBox = new SiRichBox('', {
        label: (r) => r, changed: () => {},
        pasteObject: () => { pastedObj = true; },
        holdsObject: (e) => clip.pasteHoldsDrawing(e),
      }, true);
      document.body.append(secBox.el);
      secBox.el.dispatchEvent(makePaste());
      expect(pastedObj).toBe(true);
      expect(exec).not.toHaveBeenCalled();
    } finally {
      document.execCommand = realExec;
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: realClip });
      g.ClipboardItem = realItem;
    }
  });
});

describe('Closing the window ▸ input guard, re-entrancy, hung saves, SI re-check, and single-tab wait', () => {
  it('a second closeAll during the wait joins the first instead of asking twice', async () => {
    const { ws } = workspace();
    ws.active.dirty = true;
    mocks.answers.push('cancel');
    const a = ws.closeAll(), b = ws.closeAll();
    expect(await a).toBe(false);
    expect(await b).toBe(false);
    expect(mocks.asked).toHaveLength(1);
  });

  it('a hung save that timed out in round 1 is not waited on again in round 2', async () => {
    const { ws, host } = workspace();
    ws.closeWait = 80;
    const hung = new Promise<void>(() => {});
    holdSave(ws, {}, hung);
    let round2AskedAt = 0;
    mocks.onAsk = () => { round2AskedAt = Date.now(); };
    mocks.answers.push('discard');
    const closing = ws.closeAll();
    // edit during round 1's wait so round 2 runs
    await new Promise((r) => setTimeout(r, 15));
    host.edit('Draw', () => host.addAtom(0, 0, 6));
    expect(await closing).toBe(true);
    // round 2 finishes immediately without waiting another full closeWait (80 ms)
    expect(round2AskedAt).toBeGreaterThan(0);
    expect(Date.now() - round2AskedAt).toBeLessThan(50);
  });

  it('asks again when an SI tab answered Don’t Save is edited during the wait while another tab is active', async () => {
    let siChanges = 1, siPending = false, discarded = false;
    const { ws } = workspace({
      si: {
        dirty: () => true,
        changes: () => siChanges,
        flush: async () => { if (siPending) { siPending = false; siChanges++; } },
        discarded: () => { discarded = true; },
        save: async () => true,
        saveAs: async () => true,
        open: async () => {},
      },
    });
    const p = await SiProject.create(new MemoryFolder('Example'), 'Example SI');
    const siTab = ws.openSi(p);
    siTab.dirty = true;
    const docTab = ws.newDocument();
    docTab.name = 'notes.docx';
    docTab.dirty = true;
    let release!: () => void;
    holdSave(ws, docTab, new Promise<void>((r) => { release = r; }));
    mocks.answers.push('discard', 'discard', 'cancel');
    const closing = ws.closeAll();
    await new Promise((r) => setTimeout(r, 15));
    // docTab is active while finishWrites waits; an edit arrives in siTab meanwhile
    siPending = true;
    release();
    expect(await closing).toBe(false);
    expect(mocks.asked).toEqual(['Example SI', 'notes.docx', 'Example SI']);
    expect(discarded).toBe(false);
  });

  it('stops an SI AutoSave as soon as Don\u2019t Save is chosen for it, before the other tabs are asked about', async () => {
    const order: string[] = [];
    const { ws } = workspace({
      si: {
        dirty: () => true,
        changes: () => 1,
        flush: async () => {},
        discarded: () => { order.push('discarded'); },
        stopAutoSave: () => { order.push('stopped'); },
        save: async () => true,
        saveAs: async () => true,
        open: async () => {},
      },
    });
    const p = await SiProject.create(new MemoryFolder('Example'), 'Example SI');
    const siTab = ws.openSi(p);
    siTab.dirty = true;
    const docTab = ws.newDocument();
    docTab.name = 'notes.docx';
    docTab.dirty = true;
    mocks.onAsk = () => order.push(`asked ${mocks.asked.at(-1)}`);
    mocks.answers.push('discard', 'cancel');
    expect(await ws.closeAll()).toBe(false);
    expect(order).toEqual(['asked Example SI', 'stopped', 'asked notes.docx']);
    // (and Don't Save, taken back by Cancel, leaves AutoSave free again)
    expect(ws.discardChosen(siTab)).toBe(false);
  });

  it('closeNow waits for an in-flight write on a single tab before dropping it', async () => {
    const { ws } = workspace();
    const tab = ws.active;
    let release!: () => void;
    holdSave(ws, tab, new Promise<void>((r) => { release = r; }));
    let done = false;
    const closing = ws.close(tab).then((ok) => { done = true; return ok; });
    await new Promise((r) => setTimeout(r, 15));
    expect(done).toBe(false);
    expect(ws.tabs).toContain(tab);
    release();
    expect(await closing).toBe(true);
  });
});

describe('Search Commands ▸ subscript and superscript queries', () => {
  // Oxide (O²⁻) vs superoxide (O₂⁻): distinct inorganic ions (Greenwood & Earnshaw, Chemistry of the Elements, 2nd ed., 1997)
  const cmds = [
    { id: 'cmd:ch3', label: 'Terminal Methyls as CH₃', place: 'Structure menu' },
    { id: 'cmd:oxide', label: 'Insert Oxide O²⁻', place: 'Structure menu' },
    { id: 'cmd:superoxide', label: 'Insert Superoxide O₂⁻', place: 'Structure menu' },
    { id: 'cmd:nh4', label: 'Show NH₄⁺ Charges', place: 'Structure menu' },
  ];
  it('does not fold superscript queries into subscript labels while plain queries still match', () => {
    expect(matchScore(cmds[0], 'CH³')).toBeNull();
    expect(matchScore(cmds[0], 'CH₃')).not.toBeNull();
    expect(matchScore(cmds[0], 'ch3')).not.toBeNull();
    expect(searchCommands(cmds, 'O²⁻').map((c) => c.id)).toEqual(['cmd:oxide']);
    expect(searchCommands(cmds, 'O₂⁻').map((c) => c.id)).toEqual(['cmd:superoxide']);
    expect(searchCommands(cmds, 'o2').map((c) => c.id)).toEqual(['cmd:oxide', 'cmd:superoxide']);
    expect(matchScore(cmds[3], 'NH⁴⁺')).toBeNull();
    expect(matchScore(cmds[3], 'nh4+')).not.toBeNull();
    expect(() => matchScore(cmds[0], 'O²⁻'.repeat(30000))).not.toThrow();
  });
});
