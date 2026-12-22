// @vitest-environment jsdom
//
// Batch #1163 (keep, versions, restart): recovered/restored tabs with null stamps check before
// saving over disk, restoreVersion flushes another window's typing before taking its snapshot,
// unreadable paths count as there via fileMissing, Version History tidy expires old unlisted
// copies, savedOverCheck distinguishes missing vs unknown, and keepForRestart re-copies tabs
// edited while another tab is being copied.

import { afterEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  files: new Map<string, Uint8Array>(),
  stamps: new Map<string, { modified: number; size: number }>(),
  unreadable: new Set<string>(),
  answer: 0,
  asked: [] as string[],
}));

vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: unknown) => {
    const a = (args ?? {}) as Record<string, string>;
    if (cmd === 'who_am_i') return { user: 'Researcher', host: 'EXAMPLE-PC' };
    if (cmd === 'read_binary_file') {
      if (state.unreadable.has(a.path)) throw new Error('permission denied');
      const b = state.files.get(a.path);
      if (!b) throw new Error('not found');
      return b.slice().buffer;
    }
    if (cmd === 'path_found') {
      if (state.unreadable.has(a.path)) throw new Error('could not be looked at');
      return state.files.has(a.path);
    }
    if (cmd === 'path_exists') return !state.unreadable.has(a.path) && state.files.has(a.path);
    if (cmd === 'file_stamp') return state.unreadable.has(a.path) ? null : state.stamps.get(a.path) ?? null;
    if (cmd === 'file_held') return false;
    if (cmd === 'write_lock_file') { state.files.set(a.path, new TextEncoder().encode(a.contents)); return; }
    if (cmd === 'remove_lock_file') { state.files.delete(a.path); return; }
    throw new Error('unexpected ' + cmd);
  },
}));

vi.mock('../src/ui/keep-ui', async (orig) => ({
  ...(await orig<typeof import('../src/ui/keep-ui')>()),
  choose: vi.fn(async (title: string) => { state.asked.push(title); return state.answer; }),
  recoverDialog: vi.fn(async (sessions: { session: string; tabs: unknown[] }[]) => ({
    action: 'reopen' as const,
    picked: sessions.flatMap((s) => s.tabs.map((tab) => ({ session: s, tab }))),
  })),
}));

import { Doc } from '../src/model';
import { newDocument } from '../src/document/document';
import { writeCdxml } from '../src/io/cdxml-write';
import { Workspace, type WorkspaceHooks, type Tab } from '../src/workspace';
import { Keeper } from '../src/keep/keeper';
import { memoryStore } from '../src/keep/store';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import { Versions, fileKey } from '../src/keep/versions';
import { keepForRestart, reopenAfterRestart, type RestartHooks } from '../src/keep/restart';
import { lockPath } from '../src/keep/shared';
import type { Session } from '../src/keep/recovery';

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);
const measure = (t: string, s: number) => t.length * s * 0.5;

function cdxml(atoms: number): Uint8Array {
  const d = new Doc();
  d.edit('draw', () => { for (let i = 0; i < atoms; i++) d.addAtom(i * 15, 0, 6); });
  return enc(writeCdxml(d, { name: 'a.cdxml', textMeasure: measure }));
}

function workspace(over: Partial<WorkspaceHooks> = {}) {
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure,
    sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array([1, 2]) },
    ...over,
  };
  return new Workspace(new Doc(), hooks);
}

afterEach(() => {
  state.files.clear();
  state.stamps.clear();
  state.unreadable.clear();
  state.answer = 0;
  state.asked.length = 0;
  document.body.replaceChildren();
});

describe('Keeper restore with null stamp ▸ saved-over check', () => {
  it('checks before saving over a file recovered with a null stamp', async () => {
    const ws = workspace();
    const store = memoryStore();
    const prefs = { ...DEFAULT_KEEP, versionsKeep: 0, recoveryMinutes: 0, lockFiles: false };
    const keeper = new Keeper({ ws, prefs: () => prefs, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, store);
    const path = '/files/report.cdxml';
    state.files.set(path, cdxml(2));
    state.stamps.set(path, { modified: 9000, size: 200 });
    const s: Session = {
      session: 'old', started: 1, beat: 2,
      tabs: [{ id: 1, name: 'report.cdxml', mode: 'drawing', path, stamp: null, file: 'tab-1.cdxml', copied: 1 }],
    };
    await store.put('recovery/old/tab-1.cdxml', cdxml(1));
    await (keeper as unknown as { offer(left: Session[], atStart: boolean): Promise<void> }).offer([s], false);
    const tab = ws.tabs.find((t) => t.name === 'report.cdxml')!;
    expect(tab.stamp).toBeNull();
    expect(tab.stampUnknown).toBe(true);
    // AutoSave stops; manual Save asks before overwriting
    expect(await keeper.beforeWrite(tab, tab.ref, tab.name, 'autosaved')).toBe('stop');
    state.answer = 0;
    expect(await keeper.beforeWrite(tab, tab.ref, tab.name, 'saved')).toBe('stop');
    expect(state.asked).toEqual(['File Changed on Disk']);
  });

  it('does not silently overwrite when stampOf returns null for an unreadable path', async () => {
    const ws = workspace();
    const store = memoryStore();
    const prefs = { ...DEFAULT_KEEP, versionsKeep: 0, recoveryMinutes: 0, lockFiles: false };
    const keeper = new Keeper({ ws, prefs: () => prefs, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, store);
    const path = '/files/locked.cdxml';
    state.unreadable.add(path);
    const tab = { id: 1, name: 'locked.cdxml', mode: 'drawing', ref: { kind: 'path', path }, stamp: { modified: 1000, size: 50 }, dirty: true } as unknown as Tab;
    ws.tabs.push(tab);
    state.answer = 0;
    expect(await keeper.beforeWrite(tab, tab.ref, tab.name, 'saved')).toBe('stop');
    expect(state.asked).toEqual(['File Changed on Disk']);
  });
});

describe('Keeper ▸ a copy found after its session was declined', () => {
  it('asks at the start only about that copy, and Recover Unsaved Work lists the others too', async () => {
    for (const atStart of [true, false]) {
      const ws = workspace();
      const store = memoryStore();
      const prefs = { ...DEFAULT_KEEP, versionsKeep: 0, recoveryMinutes: 0, lockFiles: false };
      const keeper = new Keeper({ ws, prefs: () => prefs, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, store);
      const tab = (id: number, name: string) => ({ id, name, mode: 'drawing', path: null, stamp: null, file: `tab-${id}.cdxml`, copied: 1 });
      const s: Session = { session: 'old', started: 1, beat: 2, offered: false, asked: ['tab-1.cdxml'], tabs: [tab(1, 'declined.cdxml'), tab(2, 'found.cdxml')] };
      await store.put('recovery/old/tab-1.cdxml', cdxml(1));
      await store.put('recovery/old/tab-2.cdxml', cdxml(1));
      await (keeper as unknown as { offer(left: Session[], atStart: boolean): Promise<void> }).offer([s], atStart);
      expect(ws.tabs.map((t) => t.name).filter((n) => n === 'declined.cdxml' || n === 'found.cdxml')).toEqual(atStart ? ['found.cdxml'] : ['declined.cdxml', 'found.cdxml']);
      // (the declined copy stays, and isn't asked about at the next start)
      expect(store.files.has('recovery/old/tab-1.cdxml')).toBe(atStart);
      if (atStart) expect(JSON.parse(dec(store.files.get('recovery/old/session.json')!.data))).toMatchObject({ offered: true, tabs: [{ name: 'declined.cdxml' }] });
    }
  });
});

describe('Keeper AutoSave ▸ a stamped file that cannot be read just now', () => {
  it('pauses AutoSave and lets it go on by itself once the file is seen again as it was', async () => {
    const ws = workspace();
    const prefs = { ...DEFAULT_KEEP, versionsKeep: 0, recoveryMinutes: 0, lockFiles: false };
    const keeper = new Keeper({ ws, prefs: () => prefs, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore());
    const path = '/files/share.cdxml';
    const stamp = { modified: 1000, size: 50 };
    state.files.set(path, cdxml(1));
    state.stamps.set(path, stamp);
    state.unreadable.add(path);
    const tab = { id: 7, name: 'share.cdxml', mode: 'drawing', ref: { kind: 'path', path }, stamp, dirty: true } as unknown as Tab;
    ws.tabs.push(tab);
    expect(await keeper.beforeWrite(tab, tab.ref, tab.name, 'autosaved')).toBe('stop');
    expect(keeper.isPaused(tab)).toBe(true);
    // (the share is back, the file as it was): the next look at the disk lets AutoSave go on
    state.unreadable.delete(path);
    await (keeper as unknown as { checkDisk(t: Tab): Promise<void> }).checkDisk(tab);
    expect(keeper.isPaused(tab)).toBe(false);
  });
});

describe('OneDrive conflict copy ▸ a copy that cannot be looked at', () => {
  it('is not taken for a new conflict copy', async () => {
    const ws = workspace();
    const prefs = { ...DEFAULT_KEEP, versionsKeep: 0, recoveryMinutes: 0, lockFiles: false };
    const keeper = new Keeper({ ws, prefs: () => prefs, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore());
    (keeper as unknown as { me: { user: string; host: string } }).me = { user: 'jdoe', host: 'LAB-PC' };
    const path = '/home/jdoe/OneDrive/Scheme.cdxml';
    const tab = { id: 8, name: 'Scheme.cdxml', mode: 'drawing', ref: { kind: 'path', path }, stamp: null, dirty: false } as unknown as Tab;
    ws.tabs.push(tab);
    const check = (keeper as unknown as { checkLocks(t: Tab): Promise<void> }).checkLocks.bind(keeper);
    await check(tab);
    state.unreadable.add('/home/jdoe/OneDrive/Scheme-LAB-PC.cdxml');
    await check(tab);
    expect([...document.querySelectorAll('button')].some((b) => b.textContent === 'Open a Copy')).toBe(false);
  });
});

describe('Free names ▸ a place that cannot be looked at', () => {
  it('is never taken for a free name (pathExists rejects rather than answering "not there")', async () => {
    const { pathExists } = await import('../src/io/files');
    state.unreadable.add('/out/one.mol');
    await expect(pathExists('/out/one.mol')).rejects.toThrow();
    expect(await pathExists('/out/two.mol')).toBe(false);
  });
});

describe('Version History ▸ restoreVersion flushes another window before taking its snapshot', () => {
  it('captures uncommitted typing from the second window in the backup version', async () => {
    let pending = 'uncommitted edit';
    let main!: Tab;
    const ws = workspace({
      leave: (w) => {
        if (main && w.windowOf === main && pending) {
          main.document!.ed.type(pending);
          pending = '';
        }
      },
      documents: {
        read: async () => ({ doc: newDocument(), warnings: [] }),
        write: async (d) => enc(d.runs.map((r) => r.text).join('')),
      },
    });
    main = ws.newDocument();
    const path = '/files/notes.docx';
    Object.assign(main, { ref: { kind: 'path', path }, name: 'notes.docx', stamp: { modified: 100, size: 10 } });
    const second = ws.newWindow()!;
    ws.activate(second);
    const store = memoryStore();
    const prefs = { ...DEFAULT_KEEP, versionsKeep: 10, versionsDays: 0, recoveryMinutes: 0, lockFiles: false };
    const keeper = new Keeper({ ws, prefs: () => prefs, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, store);
    await keeper.versions.add(path, enc('earlier'), 'saved', { keep: 10, days: 0, ext: 'docx' });
    const [v] = await keeper.versions.list(path);
    state.answer = 1;
    const restore = (keeper as unknown as { restoreVersion(t: Tab, k: string, ver: unknown): Promise<boolean> }).restoreVersion.bind(keeper);
    expect(await restore(second, path, v)).toBe(true);
    const kept = (await keeper.versions.list(path)).find((x) => x.how === 'restored')!;
    expect(dec((await keeper.versions.read(path, kept))!)).toContain('uncommitted edit');
  });

  it('is not restored over typing made while the current state was being kept', async () => {
    const ws = workspace({ documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async (d) => enc(d.runs.map((r) => r.text).join('')) } });
    const main = ws.newDocument();
    const path = '/files/report.docx';
    Object.assign(main, { ref: { kind: 'path', path }, name: 'report.docx', stamp: { modified: 100, size: 10 } });
    const flashes: string[] = [];
    const prefs = { ...DEFAULT_KEEP, versionsKeep: 10, versionsDays: 0, recoveryMinutes: 0, lockFiles: false };
    const keeper = new Keeper({ ws, prefs: () => prefs, setPrefs: () => {}, flash: (m: string) => flashes.push(m), refresh: () => {} }, memoryStore());
    await keeper.versions.add(path, enc('earlier'), 'saved', { keep: 10, days: 0, ext: 'docx' });
    const [v] = await keeper.versions.list(path);
    // (typed while the backup version is written)
    const add = keeper.versions.add.bind(keeper.versions);
    keeper.versions.add = async (...args: Parameters<typeof add>) => { const r = await add(...args); main.document!.ed.type('typed meanwhile'); ws.noteChange(main); return r; };
    // (and typed while the copy kept first was being made)
    const copy = ws.copyOf.bind(ws);
    let typedInCopy = false;
    ws.copyOf = async (t) => { const r = await copy(t); if (!typedInCopy) { typedInCopy = true; main.document!.ed.type('typed in copy'); ws.noteChange(main); } return r; };
    state.answer = 1;
    const restore = (keeper as unknown as { restoreVersion(t: Tab, k: string, ver: unknown): Promise<boolean> }).restoreVersion.bind(keeper);
    expect(await restore(main, path, v)).toBe(false);
    expect(ws.tabs.includes(main)).toBe(true);
    expect(dec((await ws.copyOf(main)).data as Uint8Array)).toContain('typed meanwhile');
    expect(flashes.some((m) => m.includes('was changed while its current state was being kept'))).toBe(true);
  });
});

describe('Unreadable paths ▸ treated as present via fileMissing', () => {
  it('holder treats an unreadable lock file as held by someone unknown', async () => {
    const ws = workspace();
    const prefs = { ...DEFAULT_KEEP, lockFiles: true, warnOpenElsewhere: true, recoveryMinutes: 0 };
    const keeper = new Keeper({ ws, prefs: () => prefs, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore());
    const path = '/files/shared.cdxml';
    state.unreadable.add(lockPath(path));
    const h = await keeper.heldBy(path);
    expect(h?.by).toBe('unknown');
  });

  it('reopenAfterRestart does not report an unreadable file path as moved, while still pausing AutoSave', async () => {
    const ws = workspace();
    const store = memoryStore();
    const path = '/files/share.cdxml';
    state.unreadable.add(path);
    await store.put('restart/tab-0.cdxml', cdxml(1));
    await store.put('restart/tabs.json', enc(JSON.stringify({
      kind: 'restart', made: 1000,
      tabs: [{ name: 'share.cdxml', mode: 'drawing', path, stamp: { modified: 100, size: 50 }, copy: 'tab-0.cdxml' }],
      active: 0,
    })));
    const paused: Tab[] = [];
    const res = await reopenAfterRestart(ws, store, { liveView: () => null, pause: (t) => { paused.push(t); } } as RestartHooks);
    expect(res?.moved).toEqual([]);
    expect(paused).toHaveLength(1);
  });
});

describe('Version History tidy ▸ unlisted copies', () => {
  it('removes unlisted copies and the empty folder once past days', async () => {
    let now = 1_000_000;
    const store = memoryStore(() => now);
    const v = new Versions(store, () => now);
    const path = '/files/old.cdxml';
    await v.add(path, enc('v1'), 'saved', { keep: 5, days: 30, ext: 'cdxml' });
    const folder = `versions/${fileKey(path)}`;
    await store.put(`${folder}/stray.cdxml`, enc('unlisted'));
    now += 40 * 86_400_000;
    await v.tidy({ keep: 5, days: 30 });
    expect(await store.list(folder)).toEqual([]);
  });
});

describe('Update install ▸ keepForRestart re-copies tabs edited during copying', () => {
  it('includes an edit made to an earlier tab while a later tab is being copied', async () => {
    const ws = workspace();
    const a = ws.newDocument();
    const b = ws.newDocument();
    a.name = 'a.docx'; a.document!.ed.type('v1'); ws.noteChange(a);
    b.name = 'b.docx'; b.document!.ed.type('b1'); ws.noteChange(b);
    let edited = false;
    const origCopyOf = ws.copyOf.bind(ws);
    ws.copyOf = async (t: Tab) => {
      if (t === b && !edited) {
        edited = true;
        a.document!.ed.type('-v2');
      }
      const out = await origCopyOf(t);
      return { name: out.name, data: t === a ? enc(a.document!.t.runs.map((r) => r.text).join('')) : out.data };
    };
    const store = memoryStore();
    expect(await keepForRestart(ws, store, { liveView: () => null })).toEqual([]);
    expect(edited).toBe(true);
    const list = JSON.parse(dec((await store.get('restart/tabs.json'))!)) as { tabs: { name: string; copy: string }[] };
    const entryA = list.tabs.find((t) => t.name === 'a.docx')!;
    expect(dec((await store.get(`restart/${entryA.copy}`))!)).toBe('v1-v2');
  });
});
