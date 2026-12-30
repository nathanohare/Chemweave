// @vitest-environment jsdom
//
// Stability review of 2026-12-29, first batch: Save Workspace while tabs close and with cells far
// apart, tabs opened or copied while a structure is being drawn, recovery copies, the settings
// file, drags left under way, and an embedded file saved as its document closes.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const disk = new Map<string, string>();
/** What each file command does first (a write that waits, say). */
let first: (cmd: string, path: string) => Promise<void> | void = () => {};
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: Record<string, unknown>) => {
    const path = String(args?.path);
    await first(cmd, path);
    if (cmd === 'write_text_file') { disk.set(path, String(args.contents)); return; }
    if (cmd === 'path_found' || cmd === 'path_exists') return disk.has(path);
    if (cmd === 'settings_write') { disk.set('settings', String(args.contents)); return; }
    if (cmd === 'settings_read') return disk.get('settings') ?? null;
    if (cmd === 'settings_backup_read') return disk.get('backup') ?? null;
    if (cmd === 'settings_backup_write') { disk.set('backup', String(args.contents)); return; }
    throw new Error(`unexpected ${cmd}`);
  },
}));

const said: string[] = [];
vi.mock('@tauri-apps/plugin-dialog', () => ({ message: async (m: string) => { said.push(m); return "Don't Save"; }, ask: async () => false }));

import { docMode } from './doc-mode-harness';
import { newDocument } from '../src/document/document';
import { readFileSync } from 'node:fs';
import { sdfPlan } from '../src/io/sdf-plan';
import { Keeper } from '../src/keep/keeper';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import { Recovery, STALE_MS, type Copyable } from '../src/keep/recovery';
import { memoryStore } from '../src/keep/store';
import { Doc } from '../src/model';
import { isAppFile } from '../src/si/folder';
import { flushSettings, parseSettings, saveSettings } from '../src/settings';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { SheetView, type SheetViewHost } from '../src/ui/sheet-view';
import { WATCH_EVERY_MS, watchObjectFile } from '../src/ui/watch-object-file';
import { valuesFileLoses, Workspace, type Tab, type WorkspaceHooks } from '../src/workspace';

const bytes = (s: string) => new TextEncoder().encode(s);
beforeEach(() => { disk.clear(); said.length = 0; first = () => {}; });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); document.body.innerHTML = ''; });

function workspace(extra: Partial<WorkspaceHooks> = {}) {
  const host = new Doc();
  const ws = new Workspace(host, {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {}, message: () => {}, confirmDiscard: async () => 'discard',
    measure: (t: string, s: number) => t.length * s * 0.5,
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array(1) },
    ...extra,
  } as unknown as WorkspaceHooks);
  return { ws, host };
}
const CDXML = '<?xml version="1.0"?><CDXML BondLength="14.4"><page id="1"><fragment id="2"><n id="3" p="10 10"/><n id="4" p="24 10"/><b id="5" B="3" E="4"/></fragment></page></CDXML>';

/** A sheet of one structure, its header, and one value far down and right. */
function farApart() {
  const wb = new Workbook(['Sheet1']), s = wb.sheets[0];
  s.setInput(0, 0, 'Structure');
  s.setInput(0, 1, 'Code');
  s.setInput(1, 1, 'A1');
  const d = new Doc();
  d.edit('draw', () => { d.addAtom(0, 0); });
  s.setStructure(1, 0, d.contents());
  s.setInput(90_000, 12_000, 'far');
  return { wb, s };
}

describe('a sheet with a value far from the rest', () => {
  /** What `f` gives, and how many times a cell was looked at (stopped long before the billion between are). */
  function counted<T>(s: Sheet, f: () => T): { asked: number; got: T | null } {
    let asked = 0;
    const once = () => { if (++asked > 1_000_000) throw new Error('every cell is looked at'); };
    const { shownText, value, cell } = s;
    const spies = [
      vi.spyOn(s, 'shownText').mockImplementation((r, c) => { once(); return shownText.call(s, r, c); }),
      vi.spyOn(s, 'value').mockImplementation((r, c) => { once(); return value.call(s, r, c); }),
      vi.spyOn(s, 'cell').mockImplementation((r, c) => { once(); return cell.call(s, r, c); }),
    ];
    let got: T | null = null;
    try { got = f(); } catch { /* counted */ }
    for (const x of spies) x.mockRestore();
    return { asked, got };
  }
  it('looks only at the cells in use for an SD file', () => {
    const { s } = farApart();
    const { asked, got } = counted(s, () => sdfPlan(s));
    expect(asked).toBeLessThan(1_000_000);
    expect(got?.records.map((r) => r.r)).toContain(1);
    expect(got?.records[0].data).toContainEqual(['Code', 'A1']);
  });
  it('isn’t looked through for a file that keeps everything', () => {
    const { s } = farApart();
    expect(counted(s, () => valuesFileLoses(s, 'xlsx'))).toEqual({ asked: 0, got: false });
    expect(counted(s, () => valuesFileLoses(s, 'csv')).got).toBe(true);
  });
});

describe('Save Workspace', () => {
  it('leaves out a tab closed with Don’t Save while another was being written', async () => {
    const { ws, host } = workspace();
    host.edit('Draw', () => { host.addAtom(10, 10); });
    ws.noteChange();
    const a = ws.active;
    const b = ws.newDrawing();
    host.edit('Draw', () => { host.addAtom(20, 20); });
    ws.noteChange();
    ws.activate(a);
    let closed: Promise<unknown> | null = null;
    first = async (cmd) => { if (cmd === 'write_text_file' && !closed) { closed = ws.close(b); await closed; } };
    expect(await ws.saveWorkspace('/data/W.ciworkspace', { copyIn: true, saveChanges: true })).toBe(true);
    expect(ws.tabs).not.toContain(b);
    expect([...disk.keys()].filter((k) => k.endsWith('.cdxml'))).toHaveLength(1);
    expect((JSON.parse(disk.get('/data/W.ciworkspace')!) as { tabs: unknown[] }).tabs).toHaveLength(1);
  });
  it('writes a tab answered Don’t Save as the window closed, once that was cancelled, and none still marked so', async () => {
    for (const cancelled of [true, false]) {
      disk.clear();
      const { ws, host } = workspace();
      const tabs: Tab[] = [];
      for (let k = 0; k < 3; k++) {
        if (k) ws.newDrawing();
        host.edit('Draw', () => { host.addAtom(10, 10); });
        ws.noteChange();
        tabs.push(ws.active);
      }
      const marked = (ws as unknown as { discardedTabs: Set<Tab> }).discardedTabs;
      let writes = 0;
      first = (cmd) => { if (cmd === 'write_text_file') { writes++; if (writes === 1) marked.add(tabs[1]); if (writes === 2 && cancelled) marked.delete(tabs[1]); } };
      expect(await ws.saveWorkspace('/data/W.ciworkspace', { copyIn: true, saveChanges: true })).toBe(true);
      expect((JSON.parse(disk.get('/data/W.ciworkspace')!) as { tabs: unknown[] }).tabs).toHaveLength(cancelled ? 3 : 2);
    }
  });
});

describe('while a structure for a figure is drawn in the drawing area', () => {
  /** A document beside a canvas, whose drawing area is lent to a figure's structure (as the app does it). */
  function lent() {
    const flash = vi.fn();
    const { ws, host } = workspace({ drawingLent: (t) => t === d && !!ws.aside, flash });
    const d = ws.active;
    host.edit('draw', () => { host.addAtom(0, 0); host.addAtom(20, 0); });
    ws.noteChange();
    const w = ws.newDocument();
    ws.setSplit({ left: w, right: d });
    const saved = new Doc();
    host.swap(saved);
    ws.aside = saved;
    return { ws, host, d, w, flash };
  }

  it('no copy is made of what the drawing area holds then', async () => {
    const { ws, d } = lent();
    ws.aside = null; // (a structure for a floating window: the drawing isn't put aside)
    const { ws: other } = workspace({ drawingLent: () => true });
    expect(await other.copyOf(other.active).then(() => 'copied', () => 'refused')).toBe('refused');
    expect(ws.tabs).toContain(d);
  });

  it('opening a file leaves the document in front', () => {
    const { ws, w, flash } = lent();
    expect(ws.active).toBe(w);
    const other = { ...w, id: 99 } as Tab;
    ws.tabs.push(other);
    (ws as unknown as { showOpened: (...a: unknown[]) => void }).showOpened(other, null, null, w, new Set([other]), null, 0);
    expect(flash).toHaveBeenCalledWith(expect.stringContaining('behind the structure'));
    expect(ws.active).toBe(w);
    expect(ws.aside).not.toBeNull();
  });
});

describe('Reload of a file that is another kind now', () => {
  it('takes the other windows of the old kind away', async () => {
    const { ws } = workspace();
    const w = ws.newDocument();
    w.ref = { kind: 'path', path: '/w/a.docx' };
    const other = ws.newWindow(w)!;
    expect(other.windowOf).toBe(w);
    expect(await ws.openAs(bytes(CDXML), 'a.cdxml', { name: 'a.docx', ref: w.ref, dirty: false, stamp: { modified: 1, size: 1 }, replace: w })).not.toBeNull();
    expect(ws.tabs.filter((t) => t.mode === 'document' && !t.document)).toEqual([]);
    expect(ws.tabs).not.toContain(other);
  });
});

function copyable(over: Partial<Copyable>): Copyable {
  return { id: 1, name: 'A.cdxml', mode: 'drawing', path: null, stamp: null, dirty: true, token: 1, copy: async () => ({ name: 'A.cdxml', data: bytes('a') }), ...over };
}

describe('recovery copies', () => {
  it('are found though an old empty session’s folder can’t be taken away', async () => {
    let now = 10_000_000;
    const store = memoryStore(() => now);
    await new Recovery(store, 'empty', () => now).beat();
    const old = new Recovery(store, 'old', () => now);
    await old.beat();
    await old.copy([copyable({})]);
    now += STALE_MS + 1;
    const remove = store.remove.bind(store);
    store.remove = async (k) => { if (k === 'recovery/empty') throw new Error('in use'); return remove(k); };
    const found = await new Recovery(store, 'next', () => now).leftOver(7).then((l) => l.map((s) => s.session), (e) => String(e));
    expect(found).toEqual(['old']);
  });
  it('a copy stopped by a structure drawn in its place is no failure', async () => {
    const rec = new Recovery(memoryStore(), 's');
    const t = copyable({ copy: async () => { t.held = true; throw new Error('lent'); } }) as Copyable & { held?: boolean };
    await rec.copy([t]).catch(() => {});
    expect((rec as unknown as { failed: Map<number, unknown> }).failed.size).toBe(0);
  });
  it('Recover Unsaved Work says so when the copies can’t be looked for', async () => {
    const { ws } = workspace();
    const keeper = new Keeper({ ws, prefs: () => DEFAULT_KEEP, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore());
    (keeper as unknown as { recovery: { leftOver(): Promise<never> } }).recovery.leftOver = async () => { throw new Error('the disk is gone'); };
    void keeper.recoverCommand();
    await vi.waitFor(() => expect([...said, document.body.textContent].join('')).toMatch(/recover/i));
    expect(said).toContain('Could not search for recovery copies: the disk is gone');
  });
});

describe('AutoSave', () => {
  it('goes on after a drag let go outside the window', async () => {
    const { ws } = workspace();
    const keeper = new Keeper({ ws, prefs: () => ({ ...DEFAULT_KEEP, recoveryMinutes: 0, lockFiles: false }), setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore()) as unknown as { start(): Promise<void>; end(): Promise<void>; pointerDown: boolean };
    await keeper.start();
    window.dispatchEvent(new MouseEvent('pointerdown', { buttons: 1 }));
    window.dispatchEvent(new MouseEvent('pointermove', { buttons: 1 }));
    expect(keeper.pointerDown).toBe(true);
    window.dispatchEvent(new MouseEvent('pointermove', { buttons: 0 }));
    expect(keeper.pointerDown).toBe(false);
    window.dispatchEvent(new MouseEvent('pointerdown', { buttons: 1 }));
    window.dispatchEvent(new Event('blur'));
    expect(keeper.pointerDown).toBe(false);
    await keeper.end();
  });
});

describe('the settings file', () => {
  it('is written before the window closes, a write already begun too', async () => {
    vi.useFakeTimers();
    let end = () => {};
    first = (cmd) => (cmd === 'settings_write' ? new Promise<void>((r) => { end = r; }) : undefined);
    saveSettings({ ...parseSettings(null), reviewName: 'Researcher' });
    await vi.advanceTimersByTimeAsync(1000); // (its write has begun)
    let closed = false;
    void flushSettings().then(() => { closed = true; });
    await vi.advanceTimersByTimeAsync(10);
    expect(closed).toBe(false);
    end();
    await vi.advanceTimersByTimeAsync(10);
    expect([closed, parseSettings(disk.get('settings')!).reviewName]).toEqual([true, 'Researcher']);
  });
  it('is written in the order it changed, though the first write is slow', async () => {
    let let1 = () => {}, writes = 0;
    first = (cmd) => (cmd === 'settings_write' && ++writes === 1 ? new Promise<void>((r) => { let1 = r; }) : undefined);
    saveSettings({ ...parseSettings(null), reviewName: 'First' });
    const a = flushSettings();
    saveSettings({ ...parseSettings(null), reviewName: 'Second' });
    const b = flushSettings();
    await new Promise((r) => setTimeout(r, 20));
    let1();
    await Promise.all([a, b]);
    expect(parseSettings(disk.get('settings')!).reviewName).toBe('Second');
  });
});

describe('a drag under way as another file comes to the front', () => {
  it('ends in a spreadsheet', async () => {
    await docMode({}); // (canvases that draw nothing)
    const view = new SheetView(document.body.appendChild(document.createElement('div')), new Proxy({}, { get: () => () => false }) as unknown as SheetViewHost);
    view.show(new Workbook(['Sheet1']));
    const v = view as unknown as { drag: unknown; sizePreview: unknown };
    const sheet = (view as unknown as { sheet: Sheet }).sheet;
    // (a column being dragged wider shows its new width already)
    sheet.colWidths.set(0, 300);
    v.sizePreview = { kind: 'col', index: 0, size: 300 };
    v.drag = { kind: 'resize-col', col: 0, start: 0, size: 64, orig: undefined, pointer: 1 };
    view.show(new Workbook(['Other']));
    expect(v.drag).toBeNull();
    expect(sheet.colWidths.has(0)).toBe(false);
  });
  it('ends in a document', async () => {
    const { dm } = await docMode({});
    const d = dm as unknown as { dragging: unknown; leave(): void };
    d.dragging = { kind: 'text' };
    d.leave();
    expect(d.dragging).toBeNull();
  });
});

describe('an embedded file saved in the moment its document closes', () => {
  it('is said to be kept, before its folder is dealt with', async () => {
    vi.useFakeTimers();
    let stamp = 's1', alive = true;
    const calls: string[] = [];
    watchObjectFile({ stamp: async () => stamp, read: async () => new Uint8Array(1), changed: () => { calls.push('changed'); }, alive: () => alive, missed: () => { calls.push('missed'); }, gone: () => { calls.push('gone'); } }, 's1');
    await vi.advanceTimersByTimeAsync(2 * WATCH_EVERY_MS);
    stamp = 's2';
    alive = false;
    await vi.advanceTimersByTimeAsync(3 * WATCH_EVERY_MS);
    expect(calls).toEqual(['missed', 'gone']);
  });
});

describe('lock files', () => {
  it('are never read whole when they are far too large', () => {
    const src = readFileSync('src/keep/keeper.ts', 'utf8');
    expect([...src.matchAll(/await readPath\(([^)]*)\)/g)].map((m) => m[1]).filter((a) => /^(lock|p|path)\b/.test(a) && !a.includes('LOCK_FILE_MOST'))).toEqual([]);
  });
});

describe('the AI keys file’s name', () => {
  it('is told from a file of the person’s own, as the desktop app tells it (ai.rs)', () => {
    expect(['ai-keys.json', 'AI-Keys.JSON.damaged-5', 'ai-keys.json:x', 'ai-keys.json '].map(isAppFile)).toEqual([true, true, true, true]);
    expect(['ai-keys.jsonl', 'my-ai-keys.json'].map(isAppFile)).toEqual([false, false]);
  });
});
