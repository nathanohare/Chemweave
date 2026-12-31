// @vitest-environment jsdom
//
// Saving while the person keeps working: a save (or AutoSave) takes a moment, and meanwhile the
// tab may be edited, or another tab brought to the front. Edits made during a save stay unsaved
// (marked, so closing asks), and a save never writes another tab's drawing into its file.

import { describe, it, expect, vi } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const disk = new Map<string, Uint8Array>();
/** While set, a write waits for it (the save is "in flight"). */
let gate: Promise<void> | null = null;
/** Gates for the next writes, one each, in order (a write with none goes straight through). */
const nextGates: (Promise<void> | null)[] = [];
const wait = async () => { const g = nextGates.length ? nextGates.shift() : gate; if (g) await g; };
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => false,
  invoke: async (cmd: string, args: unknown, opts?: { headers: Record<string, string> }) => {
    const a = args as Record<string, string>;
    if (cmd === 'write_text_file') { await wait(); disk.set(a.path, new TextEncoder().encode(a.contents)); return; }
    if (cmd === 'write_binary_file') { await wait(); disk.set(decodeURIComponent(opts!.headers.path), args as Uint8Array); return; }
    if (cmd === 'file_stamp') { const f = disk.get(a.path); return f ? { modified: 1, size: f.length } : null; }
    throw new Error('unexpected ' + cmd);
  },
}));

import { Doc } from '../src/model';
import { newDocument } from '../src/document/document';
import { Workspace, type WorkspaceHooks, type Tab } from '../src/workspace';

const measure = (t: string, s: number) => t.length * s * 0.5;

function workspace(picture?: () => void) {
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
    pptx: { async picture() { picture?.(); return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure,
    sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array() },
  };
  const host = new Doc();
  return { ws: new Workspace(host, hooks), host };
}

const drawSomething = (ws: Workspace, host: Doc) => { host.edit('draw', () => host.addAtom(0, 0)); ws.noteChange(); };

/** Hold writes until the returned function is called. */
function holdWrites(): () => void {
  let open!: () => void;
  gate = new Promise((r) => { open = r; });
  return () => { gate = null; open(); };
}

/** Let the save run up to the write it waits at. */
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)); };

describe('edits made while a drawing is being saved', () => {
  it('stay unsaved when the tab was in the background as AutoSave started', async () => {
    const { ws, host } = workspace();
    const a = ws.active;
    drawSomething(ws, host);
    a.ref = { kind: 'path', path: '/w/A.cdxml' };
    a.name = 'A.cdxml';
    ws.newDrawing();
    const release = holdWrites();
    const saving = ws.save(a, 'autosaved');
    await settle();
    // the person goes back to the drawing and changes it while it is written
    ws.activate(a);
    drawSomething(ws, host);
    expect(a.dirty).toBe(true);
    release();
    expect(await saving).toBe(true);
    expect(a.dirty).toBe(true);
  });

  it('stay unsaved when the person changes the drawing and goes to another tab', async () => {
    const { ws, host } = workspace();
    const a = ws.active;
    drawSomething(ws, host);
    a.ref = { kind: 'path', path: '/w/B.cdxml' };
    a.name = 'B.cdxml';
    const b = ws.newDrawing();
    ws.activate(a);
    const release = holdWrites();
    const saving = ws.save(a);
    await settle();
    drawSomething(ws, host);
    ws.activate(b);
    release();
    expect(await saving).toBe(true);
    expect(a.dirty).toBe(true);
  });

  it('are not counted when nothing changed', async () => {
    const { ws, host } = workspace();
    const a = ws.active;
    drawSomething(ws, host);
    a.ref = { kind: 'path', path: '/w/C.cdxml' };
    a.name = 'C.cdxml';
    const b = ws.newDrawing();
    ws.activate(a);
    const release = holdWrites();
    const saving = ws.save(a);
    await settle();
    ws.activate(b);
    release();
    expect(await saving).toBe(true);
    expect(a.dirty).toBe(false);
  });
});

describe('two saves of one tab at once', () => {
  it('write in order, so the later save is what the file keeps', async () => {
    const { ws, host } = workspace();
    const a = ws.active;
    drawSomething(ws, host);
    a.ref = { kind: 'path', path: '/w/D.cdxml' };
    a.name = 'D.cdxml';
    // the first save's write is slow; the second's (made after another change) is quick
    let open!: () => void;
    nextGates.push(new Promise<void>((r) => { open = r; }), null);
    const first = ws.save(a, 'autosaved');
    await settle();
    drawSomething(ws, host);
    const second = ws.save(a);
    await settle();
    open();
    expect(await first).toBe(true);
    expect(await second).toBe(true);
    const atoms = (strFromU8(disk.get('/w/D.cdxml')!).match(/<n\b/g) ?? []).length;
    expect(atoms).toBe(2);
    expect(a.dirty).toBe(false);
  });
});

describe('an AutoSave asked for while Save As is writing', () => {
  type WriteTo = { writeTo(t: Tab, ref: Tab['ref'], name: string): Promise<boolean> };

  it('saves to the new file, and the tab stays with the new file', async () => {
    const { ws, host } = workspace();
    const a = ws.active;
    drawSomething(ws, host);
    a.ref = { kind: 'path', path: '/w/E.cdxml' };
    a.name = 'E.cdxml';
    // Save As to F.cdxml is slow to write; the person keeps drawing, and AutoSave comes round
    let open!: () => void;
    nextGates.push(new Promise<void>((r) => { open = r; }), null);
    const saveAs = (ws as unknown as WriteTo).writeTo(a, { kind: 'path', path: '/w/F.cdxml' }, 'F.cdxml');
    await settle();
    drawSomething(ws, host);
    const auto = ws.save(a, 'autosaved');
    await settle();
    open();
    expect(await saveAs).toBe(true);
    expect(await auto).toBe(true);
    expect(a.name).toBe('F.cdxml');
    expect(a.ref).toEqual({ kind: 'path', path: '/w/F.cdxml' });
    expect(disk.has('/w/E.cdxml')).toBe(false);
    expect((strFromU8(disk.get('/w/F.cdxml')!).match(/<n\b/g) ?? []).length).toBe(2);
    expect(a.dirty).toBe(false);
  });

  it('is dropped when the new file is one AutoSave leaves alone', async () => {
    const { ws, host } = workspace();
    const a = ws.active;
    drawSomething(ws, host);
    a.ref = { kind: 'path', path: '/w/G.cdxml' };
    a.name = 'G.cdxml';
    let open!: () => void;
    nextGates.push(new Promise<void>((r) => { open = r; }), null);
    // (a CML file keeps the structures and none of the drawing: AutoSave doesn't write it)
    const saveAs = (ws as unknown as WriteTo).writeTo(a, { kind: 'path', path: '/w/G.cml' }, 'G.cml');
    await settle();
    drawSomething(ws, host);
    const auto = ws.save(a, 'autosaved');
    await settle();
    open();
    expect(await saveAs).toBe(true);
    await auto;
    expect(disk.has('/w/G.cdxml')).toBe(false);
    expect(a.name).toBe('G.cml');
    expect(a.dirty).toBe(true);
  });
});

describe('a slide deck saved while another tab is brought to the front', () => {
  it('saves its own slide, not the other tab’s drawing', async () => {
    let ws!: Workspace;
    let other: ReturnType<Workspace['newDrawing']> | null = null;
    // (the deck's first slide has a structure: while its picture is made, the person goes to the other tab)
    const made = workspace(() => { if (other && ws.active !== other) ws.activate(other); });
    ws = made.ws;
    const host = made.host;
    other = ws.newDrawing();
    host.edit('Text', () => host.addCaption({ x: 100, y: 100, runs: [{ text: 'Ferrocene' }], justify: 'left' }));
    ws.noteChange();
    const deckTab = ws.newSlides();
    const deck = deckTab.deck!;
    host.edit('draw', () => { const p = host.addAtom(100, 100), q = host.addAtom(130, 100); host.addBond(p.id, q.id); });
    deck.addSlide();
    host.edit('Text', () => host.addCaption({ x: 100, y: 100, runs: [{ text: 'Alanine' }], justify: 'left' }));
    ws.noteChange();
    expect(deck.index).toBe(1);
    deckTab.ref = { kind: 'path', path: '/w/Talk.pptx' };
    deckTab.name = 'Talk.pptx';
    expect(await ws.save(deckTab)).toBe(true);
    expect(ws.active).toBe(other);
    const files = unzipSync(disk.get('/w/Talk.pptx')!);
    const slides = Object.keys(files).filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).sort().map((k) => strFromU8(files[k]));
    expect(slides.join('\n')).toContain('Alanine');
    expect(slides.join('\n')).not.toContain('Ferrocene');
  });
});

// The SI project file's reload and close live in the app's shell (src/main.ts), which these tests
// can't run: what they must do is checked in its text.
describe('an SI project file reloaded or closed while it is being saved', () => {
  const main = readFileSync(join(__dirname, '..', 'src', 'main.ts'), 'utf8');
  const body = (fn: string) => { const at = main.indexOf(`async function ${fn}(`); return main.slice(at, main.indexOf('\n}\n', at)); };
  it('waits for the save before the working copy is read again or deleted', () => {
    const reload = body('reloadSiFile');
    expect(body('siSavesDone')).toMatch(/while \(st\.saving\) await st\.saving/);
    // (once at the start, and again after the question, when an AutoSave may have started)
    const ask = reload.indexOf("askChoice('Reload Project'");
    expect(reload.indexOf('await settle()')).toBeGreaterThan(-1);
    expect(reload.indexOf('await settle()')).toBeLessThan(ask);
    // (and once more after the second question, when a save may have been asked for while it was
    // up, through the helper that settles and asks again: tests/c-si-keeps-2589.test.ts)
    const between = reload.slice(ask, reload.indexOf('files.unpack(file)'));
    expect(between).toContain('await settle()');
    expect(reload.lastIndexOf('settle, isLeft')).toBeGreaterThan(reload.indexOf('files.unpack(file)'));
    const close = body('closeSiProject');
    // (what waits for the saves, and for sharing again, is in keep/saves.ts: tests/saves-si.test.ts)
    expect(reload).toContain('ws.saves.finish(ANSWER_MS, tab)');
    expect(close.indexOf('await ws.saves.over(st.tab)')).toBeGreaterThan(-1);
    expect(close.indexOf('await ws.saves.over(st.tab)')).toBeLessThan(close.indexOf('.discard(st.working)'));
  });
  it('closing waits for the saves before the project is let go, and Reload pauses AutoSave before it asks', () => {
    // a save still being written uses the lock and the journal: neither goes until it is done
    const close = body('closeSiProject');
    const waited = close.indexOf('await ws.saves.over(st.tab)');
    expect(waited).toBeGreaterThan(-1);
    expect(waited).toBeLessThan(close.indexOf('si.release()'));
    expect(waited).toBeLessThan(close.indexOf('.clear()'));
    expect(close.indexOf('await siSavesDone(web)')).toBeGreaterThan(-1);
    expect(close.indexOf('await siSavesDone(web)')).toBeLessThan(close.indexOf('si.release()'));
    // no AutoSave starts while "drop the changes?" is up (it would save the changes being dropped)
    const reload = body('reloadSiFile');
    const paused = reload.indexOf('st.autoPaused = true');
    expect(paused).toBeGreaterThan(-1);
    expect(paused).toBeLessThan(reload.indexOf("askChoice('Reload Project'"));
    // (after the save being written is done: a save that ends well takes the pause off)
    expect(paused).toBeGreaterThan(reload.indexOf('await settle()'));
    expect(paused).toBeLessThan(reload.indexOf('siMode?.saved(p)'));
    // and it is put back when the person cancels
    expect(reload).toMatch(/if \(pick !== 'reload'\) \{ st\.autoPaused = paused; return; \}/);
  });
  it('opens a read-only project read-only again, and puts back its unsaved mark if it stays open', () => {
    const reload = body('reloadSiFile');
    expect(reload).toMatch(/openSiWorking\(w, file, \{ stamp, readOnly \}\)/);
    expect(reload).toMatch(/st\.counter\.saved = saved/);
  });
  it('never saves a read-only project over its own file', () => {
    expect(body('siTarget')).toMatch(/tab\.si\.readOnly\) \{ await showError/);
  });
});
