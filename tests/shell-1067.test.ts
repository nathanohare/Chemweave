// @vitest-environment jsdom
//
// App shell, desktop and settings lows (coordinators #1067 and #1438). The desktop app on Windows is
// stood in for: its clipboard, its files (a map) and its answer to whether a path is on the network.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { board, disk, reads, far } = vi.hoisted(() => {
  Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chemweave', configurable: true });
  return {
    board: new Map<string, Uint8Array>(), disk: new Map<string, Uint8Array>(), reads: [] as string[],
    // what the app answers about a path: true, false, or an error
    far: { of: (_p: string): boolean => false },
  };
});
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: unknown) => {
    const a = args as Record<string, string>;
    if (cmd === 'clipboard_read') {
      const { packFormats } = await import('../src/io/clipboard');
      const name = (args as { names: string[] }).names.find((n) => board.has(n));
      return name ? packFormats([[name, board.get(name)!]]).buffer : new ArrayBuffer(0);
    }
    if (cmd === 'path_on_network') return far.of(a.path);
    if (cmd === 'read_binary_file') {
      reads.push(a.path);
      const b = disk.get(a.path);
      if (!b) throw new Error('not found');
      return b.slice().buffer;
    }
    if (cmd === 'path_exists') return disk.has(a.path);
    if (cmd === 'file_held') return false;
    if (cmd === 'file_stamp') return null;
    if (cmd === 'who_am_i') return { user: 'jdoe', host: 'EXAMPLE-PC' };
    return null;
  },
}));

// (the system's own windows: a message is taken as read, and Save As waits until the test answers)
const { saveWindow } = vi.hoisted(() => ({ saveWindow: { answer: null as null | ((path: string | null) => void) } }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ message: async () => {}, ask: async () => true, save: () => new Promise((r) => { saveWindow.answer = r; }) }));
vi.mock('../src/ui/keep-ui', async (orig) => ({ ...(await orig<typeof import('../src/ui/keep-ui')>()), choose: vi.fn(async () => 1) }));

// (the desktop app's question is drawn by the page: window.confirm gives a promise there, not an answer)
const dialog = vi.hoisted(() => ({ ask: vi.fn(async (_title: string, _message: string) => 'cancel') }));
vi.mock('../src/ui/ask', async (orig) => ({ ...(await orig<typeof import('../src/ui/ask')>()), askChoice: dialog.ask }));

import * as pageGrid from '../src/page-grid';
import * as chemFormats from '../src/io/chem-formats';
import * as reactionIo from '../src/chem/reaction-io';
import { cxSmilesLeftOut } from '../src/chem/reaction-io';
import { plainMeasure } from '../src/chem/reaction';
import { proposalLeftOut, type AssistantMode } from '../src/ai/assistant';
import * as ai from '../src/ai/link';
import { AssistantBar, type AssistantHost } from '../src/ui/assistant-bar';
import { threadCard } from '../src/ui/comment-cards';
import { newChartBox, sizedBox, type ChartBox } from '../src/sheet/chart-box';
import { closeChartPane, openChartPane, type ChartBinding } from '../src/ui/chart-editor';
import { Diagnostics, joinTails, logOptions } from '../src/diagnostics';
import { getText, memoryStore, putText, type KeepStore } from '../src/keep/store';
import { Keeper } from '../src/keep/keeper';
import { choose } from '../src/ui/keep-ui';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import { followLink, setLinkHost } from '../src/ui/links-ui';
import { atomsBox } from '../src/editor/arrange';
import { newArrowSizes } from '../src/style';
import { pastedReactionNote } from '../src/editor/can-run';
import { Doc, enhancedGroupsFor, enhancedGroupsFrom, usedStereoGroups } from '../src/model';
import { newDocument } from '../src/document/document';
import { Workspace, type Tab, type WorkspaceHooks } from '../src/workspace';
import { writeCdxml } from '../src/io/cdxml-write';
import { workspaceText } from '../src/io/workspace-file';
import { moveStructure } from '../src/chem/move-structure';

afterEach(() => { vi.restoreAllMocks(); board.clear(); disk.clear(); reads.length = 0; far.of = () => false; document.body.replaceChildren(); });

const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8');

describe('Print ▸ a page grid past 10,000 pages', () => {
  const grid = (r1: number) => ({ c0: 0, r0: 0, c1: 0, r1 }) as pageGrid.Extent;
  it('says only the first 10,000 are printed', () => {
    expect(pageGrid.printLimitNote(grid(12344), new Set(), false)).toBe('Only the first 10,000 of the drawing\'s 12,345 pages are printed');
    const used = new Set(Array.from({ length: 10002 }, (_, r) => pageGrid.pageKey(0, r)));
    // (a page in use outside the grid isn't counted)
    used.add(pageGrid.pageKey(3, 0));
    expect(pageGrid.printLimitNote(grid(12344), used, true)).toBe('Only the first 10,000 of the drawing\'s 10,002 pages in use are printed');
  });
  it('is told with the pages, by the function the Print screen gets them from', () => {
    const got = pageGrid.printedPages(grid(12344), new Set(), false);
    expect(got.list).toHaveLength(10000);
    expect(got.note).toContain('first 10,000');
    expect(pageGrid.printedPages(grid(2), new Set(), false)).toEqual({ list: [{ c: 0, r: 0 }, { c: 0, r: 1 }, { c: 0, r: 2 }], note: null });
    expect(main).toMatch(/const \{ list, note: limit \} = printedPages\([\s\S]{0,1500}note: \[limit, missedNote\(missed, pic\.missed\)\]/);
  });
  it('says nothing when every page asked for is printed', () => {
    expect(pageGrid.printLimitNote(grid(9999), new Set(), false)).toBeNull();
    expect(pageGrid.printLimitNote(grid(12344), new Set(['0,0', '0,12000']), true)).toBeNull();
  });
});

// a molfile whose one bond is of type 8, "any bond" (Dalby et al., J. Chem. Inf. Comput. Sci. 1992, 32, 244, the
// CTfile bond block), as RDKit writes the SMILES C~C
const ANY_BOND = '\n  test\n\n  2  1  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0\n    1.5000    0.0000    0.0000 C   0  0\n  1  2  8  0\nM  END\n';

describe('What a drawn SMILES leaves out', () => {
  it('an atom label with LN: in it is no link node', () => {
    // (ChemAxon CXSMILES: atom labels are $…$, link nodes LN:<atom>:<min>.<max>)
    expect(cxSmilesLeftOut('$R1,LN:1;;$')).toEqual([]);
    expect(cxSmilesLeftOut('$R1;;$,LN:1:1.3')).toEqual(['link nodes']);
    expect(cxSmilesLeftOut('LN:1:1.3,$a;LO:;b$')).toEqual(['link nodes']);
    expect(cxSmilesLeftOut('$_AV:x;y$')).toEqual(['atom values']);
  });
  it('the Assistant says an any-bond was drawn as a single bond', () => {
    const d = new Doc(), query: chemFormats.QueryCounts = {};
    d.edit('Draw', () => { chemFormats.addMolfile(d, ANY_BOND, 0, 0, { query }); });
    expect(proposalLeftOut('C~C', query)).toMatch(/^ 1 query bond was read as a single bond/);
    expect(proposalLeftOut('CC')).toBe('');
  });
  it('a pasted reaction SMILES says an any-bond was drawn as a single bond', async () => {
    // (pasteReaction as main.ts has it, with the app round it stood in for)
    const src = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8');
    const fn = (head: string) => { const at = src.indexOf(head); return src.slice(at, src.indexOf('\n}\n', at) + 2); };
    const run = <T>(name: string, code: string, deps: Record<string, unknown>): T =>
      new Function(...Object.keys(deps), `${ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText}; return ${name};`)(...Object.values(deps)) as T;
    const doc = new Doc(), flashes: string[] = [];
    const pasteReaction = run<(t: string, c: { x: number; y: number }) => Promise<boolean>>('pasteReaction', fn('async function pasteReaction('), {
      is3D: () => false, flatten3D: async (m: string) => ({ molblock: m, failed: false }),
      askStereoGroups: async () => 'renumber',
      ...reactionIo, ...chemFormats, atomsBox, newArrowSizes, pastedReactionNote, doc, sameDrawing: () => ({ left: () => false }),
      chem: { ready: true, smilesToMol: async () => ANY_BOND }, enhancedGroupsFor, enhancedGroupsFrom, usedStereoGroups,
      flash: (m: string) => flashes.push(m), finishTyping: () => {}, renderer: { useStyle: () => {} },
      editor: { measure: () => plainMeasure(doc), cleanUpReaction: () => {}, placeClear: () => {}, changed: () => {} },
      placingPage: () => null, selectPastedReaction: () => {}, keepPasteInside: async () => {}, moveStructure,
    });
    expect(await pasteReaction('C~C>>C~C', { x: 0, y: 0 })).toBe(true);
    expect(doc.bonds.size).toBe(2);
    expect(flashes.join(' ')).toContain('2 query bonds were read as single bonds');
  });
});

describe('The Assistant\'s proposal card', () => {
  const card = (smiles: string, mode = 'drawing') => {
    const bar = new AssistantBar({ mode: () => mode, position: () => [], tab: () => ({}) } as unknown as AssistantHost);
    return (bar as unknown as { card(a: unknown, tab: object, page: unknown[], mode: string): HTMLElement }).card({ type: 'structure', smiles, replace: false }, {}, [], mode);
  };
  it('goes by what the question was asked in, not by the tab in front when the answer comes', async () => {
    localStorage.clear();
    const asked = async (from: AssistantMode, to: AssistantMode) => {
      let mode = from, answer!: (t: string) => void;
      const tab = {};
      vi.spyOn(ai, 'aiAsk').mockImplementation(() => new Promise<string>((r) => { answer = r; }));
      const bar = new AssistantBar({ mode: () => mode, position: () => [], tab: () => tab, items: async () => [], prefs: () => ({ provider: 'compatible', model: 'qwen3', base: 'http://localhost:11434/v1', localOnly: true, assistant: true }) } as unknown as AssistantHost);
      const b = bar as unknown as { input: HTMLTextAreaElement; send(): Promise<void>; msgs: HTMLElement };
      b.input.value = 'Draw propane with a link node';
      const sent = b.send();
      await vi.waitFor(() => expect(answer).toBeTruthy());
      mode = to;
      answer('```json\n{"actions":[{"type":"structure","smiles":"CCC |LN:1:1.3|"}]}\n```');
      await sent;
      expect(b.msgs.querySelector('.ai-smiles')?.textContent).toContain('LN:1');
      return !!b.msgs.querySelector('.ai-left-out');
    };
    expect(await asked('drawing', 'document')).toBe(true);
    expect(await asked('document', 'drawing')).toBe(false);
  });
  it('says before Accept what the drawing would leave out', () => {
    expect(card('CCC |LN:1:1.3|').textContent).toContain('Its CXSMILES link nodes will be left out');
    expect(card('CCC').querySelector('.ai-left-out')).toBeNull();
    // (Accept copies the SMILES as it is there, link nodes and all)
    for (const mode of ['document', 'sheet', 'si']) expect(card('CCC |LN:1:1.3|', mode).querySelector('.ai-left-out')).toBeNull();
  });
});

/** A paste as the Windows app gets it after a drawing was copied as an object: a picture, no text. */
function paste(data: Record<string, string> = {}): Event {
  const e = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'clipboardData', { value: { types: ['Files'], getData: (t: string) => data[t] ?? '', files: [] } });
  return e;
}

describe('Pasting a drawing copied as an object for Word into the app\'s own boxes', () => {
  it('a comment\'s text box lets the window see the paste, which types the SMILES in', () => {
    const none = () => {};
    const el = threadCard({ id: 1, author: 'Robin', date: '', text: '' }, { active: true, editing: true, actions: { edit: none, reply: none, removeReply: none, resolve: none, remove: none, focus: none, cancelNew: none } });
    document.body.append(el);
    const seen = vi.fn();
    window.addEventListener('paste', seen);
    window.addEventListener('copy', seen);
    el.querySelector('textarea')!.dispatchEvent(paste());
    expect(seen).toHaveBeenCalledTimes(1);
    // (copying stays the box's own)
    el.querySelector('textarea')!.dispatchEvent(new Event('copy', { bubbles: true }));
    expect(seen).toHaveBeenCalledTimes(1);
    window.removeEventListener('paste', seen);
    window.removeEventListener('copy', seen);
  });

  describe('the chart pane\'s cells', () => {
    let now: ChartBox | null;
    const behind = vi.fn();
    beforeEach(() => {
      vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0));
      vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
      document.body.innerHTML = '<main id="work"></main>';
      HTMLCanvasElement.prototype.getContext = (() => new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: String(t).length * 6 }) : () => undefined), set: () => true })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
      now = newChartBox('column');
      const b: ChartBinding = { current: () => now, commit: (x) => { now = sizedBox(x, x.chart.w, x.chart.h); }, remove: () => { now = null; }, undo: () => {}, redo: () => {}, closed: () => {} };
      openChartPane(b, () => {});
      behind.mockClear();
      window.addEventListener('paste', behind);
    });
    afterEach(() => { closeChartPane(); window.removeEventListener('paste', behind); vi.unstubAllGlobals(); });
    const grid = () => document.querySelector<HTMLElement>('#chart-pane .cpane-grid')!;
    const cells = () => JSON.stringify(now, (_k, v) => (v instanceof Map ? [...v] : v));

    it('take its SMILES', async () => {
      // (ethanol, CCO, PubChem CID 702)
      board.set('SMILES', new TextEncoder().encode('CCO\0'));
      const e = paste();
      grid().dispatchEvent(e);
      expect(e.defaultPrevented).toBe(true);
      await new Promise((r) => setTimeout(r, 30));
      closeChartPane();
      expect(cells()).toContain('CCO');
      expect(behind).not.toHaveBeenCalled();
    });
    it('leave a picture with no text to the page behind, as before', async () => {
      grid().dispatchEvent(paste());
      await vi.waitFor(() => expect(behind).toHaveBeenCalledTimes(1));
    });
  });
});

describe('Logs kept beside the main one', () => {
  it('join it once it can be read, oldest first, and are taken away', async () => {
    let now = 1000;
    const store = memoryStore(() => now);
    await putText(store, 'diagnostics/log.txt', 'main log');
    now = 2000; await putText(store, 'diagnostics/log-b.txt', 'first beside');
    now = 3000; await putText(store, 'diagnostics/log-a.txt', 'second beside');
    await new Diagnostics({ store, oneCopy: true, now: () => now }).start();
    expect(await getText(store, 'diagnostics/log.txt')).toMatch(/^main log\nfirst beside\nsecond beside\n=== Started/);
    expect((await store.list('diagnostics')).map((e) => e.name)).toEqual(['log.txt']);
  });
  it('stay when the main log can\'t be saved, or another browser tab may still write them', async () => {
    const store = memoryStore();
    await putText(store, 'diagnostics/log-a.txt', 'beside');
    const full: KeepStore = { ...store, put: async () => { throw new Error('disk full'); }, get: store.get.bind(store), list: store.list.bind(store), remove: store.remove.bind(store) };
    await new Diagnostics({ store: full, oneCopy: true }).start();
    expect(await getText(store, 'diagnostics/log-a.txt')).toBe('beside');
    await new Diagnostics({ store }).start();
    expect(await getText(store, 'diagnostics/log-a.txt')).toBe('beside');
  });
  /** A store whose files `bad` names can't be read. */
  const unreadable = (store: KeepStore, bad: (k: string) => boolean): KeepStore => ({ ...store, put: store.put.bind(store), get: store.get.bind(store), list: store.list.bind(store), remove: store.remove.bind(store), getChecked: async (k) => { if (bad(k)) throw new Error('denied'); return store.get(k); } });
  const beside = async (store: KeepStore) => (await store.list('diagnostics')).map((e) => e.name).filter((n) => n.startsWith('log-')).sort();

  it('are kept to the newest five while the main log can\'t be read', async () => {
    let now = 1000;
    const store = memoryStore(() => now);
    await putText(store, 'diagnostics/log.txt', 'main log');
    for (let i = 0; i < 7; i++) { now += 1000; await putText(store, `diagnostics/log-${i}.txt`, `beside ${i}`); }
    now += 1000;
    await new Diagnostics({ store: unreadable(store, (k) => k.endsWith('/log.txt')), oneCopy: true, now: () => now }).start();
    const names = await beside(store);
    expect(names).toHaveLength(5);
    for (const n of ['log-3.txt', 'log-4.txt', 'log-5.txt', 'log-6.txt']) expect(names).toContain(n);
    expect(await getText(store, 'diagnostics/log.txt')).toBe('main log');
  });
  it('that can\'t be read themselves are kept to the newest five', async () => {
    let now = 1000;
    const store = memoryStore(() => now);
    for (let i = 0; i < 8; i++) { now += 1000; await putText(store, `diagnostics/log-${i}.txt`, `beside ${i}`); }
    await new Diagnostics({ store: unreadable(store, (k) => k.includes('/log-')), oneCopy: true, now: () => now }).start();
    expect(await beside(store)).toEqual(['log-3.txt', 'log-4.txt', 'log-5.txt', 'log-6.txt', 'log-7.txt']);
  });
  it('are left alone in the browser while another tab may still write them, and only in the browser', async () => {
    // (as main.ts asks for: src/main.ts, `new Diagnostics`)
    expect(main).toContain('new Diagnostics({ store: keepStore(), ...logOptions({ app: isTauri(), iPad: iPadApp }), state: () => appState() })');
    expect(logOptions({ app: true, iPad: false })).toEqual({ markers: true, oneCopy: true });
    expect(logOptions({ app: true, iPad: true })).toEqual({ markers: false, oneCopy: true });
    const web = logOptions({ app: false, iPad: false });
    expect(web).toEqual({ markers: false, oneCopy: false });
    let now = 1_000_000;
    const store = memoryStore(() => now);
    for (let i = 0; i < 7; i++) await putText(store, `diagnostics/log-${i}.txt`, `beside ${i}`);
    // (the main log readable, and not: none of the seven, all just written, is taken away)
    now += 60_000;
    await new Diagnostics({ store, ...web, now: () => now }).start();
    expect(await beside(store)).toHaveLength(7);
    await new Diagnostics({ store: unreadable(store, (k) => k.endsWith('/log.txt')), ...web, now: () => now }).start();
    expect(await beside(store)).toHaveLength(8);
    // (a day on, their tabs are gone)
    now += 25 * 3_600_000;
    await new Diagnostics({ store, ...web, now: () => now }).start();
    expect(await beside(store)).toEqual([]);
    expect(await getText(store, 'diagnostics/log.txt')).toContain('beside 6');
  });
  it('are not cut away for a full main log written after them: its oldest lines make room', async () => {
    let now = 1000;
    const store = memoryStore(() => now);
    await putText(store, 'diagnostics/log-late.txt', 'beside, joining late');
    // (what the desktop app wrote as it stopped joins at the same start)
    now = 2000; await putText(store, 'diagnostics/log.txt', `first main line\n${'main line\n'.repeat(24_000)}newest main line`);
    now = 3000; await putText(store, 'diagnostics/panic-1.txt', `stopped here ${'x'.repeat(5000)}`);
    now = 4000; await new Diagnostics({ store, oneCopy: true, now: () => now }).start();
    const text = (await getText(store, 'diagnostics/log.txt'))!;
    expect(text).toMatch(/^beside, joining late\nmain line\n/);
    expect(text).toMatch(/main line\nnewest main line\n[^\n]*stopped here/);
    expect(text).not.toContain('first main line');
    expect(text.length).toBeLessThan(200_200);
    expect(await beside(store)).toEqual([]);
  });
  it('give way longest first, each keeping its newest lines', () => {
    expect(joinTails(['a', '', 'b'], 100)).toBe('a\nb');
    expect(joinTails(['old\nnew', 'x', 'older\nnewer'], 13)).toBe('new\nx\nnewer');
    expect(joinTails(['abc'], 3)).toBe('abc');
    expect(joinTails([], 10)).toBe('');
  });
  it('never push the newest entries out: an older one goes before the main log\'s text', async () => {
    let now = 1000;
    const store = memoryStore(() => now);
    await putText(store, 'diagnostics/log-old.txt', 'old line\n'.repeat(25_000));
    now = 2000; await putText(store, 'diagnostics/log.txt', 'main log, newer');
    now = 3000; await new Diagnostics({ store, oneCopy: true, now: () => now }).start();
    const text = (await getText(store, 'diagnostics/log.txt'))!;
    expect(text).toMatch(/old line\nmain log, newer\n=== Started/);
    expect(await beside(store)).toEqual([]);
  });
});

describe('Reload while the tab is being saved', () => {
  function setUp() {
    const tab = { id: 1, name: 'a.cdxml', ref: { kind: 'path', path: 'C:\\Work\\a.cdxml' }, stamp: null, dirty: true, mode: 'drawing' } as unknown as Tab;
    const state = { saving: false, opened: 0, flashes: [] as string[] };
    const ws = {
      tabs: [tab], fileTabs: [tab], token: () => 7, canAutoSave: () => true, saving: () => state.saving,
      openAs: async (_b: Uint8Array, _f: string, as: { still?: () => boolean }) => { if (as.still && !as.still()) return null; state.opened++; return {} as Tab; },
    } as unknown as Workspace;
    disk.set('C:\\Work\\a.cdxml', new TextEncoder().encode('theirs'));
    const keeper = new Keeper({ ws, prefs: () => ({ ...DEFAULT_KEEP, recoveryMinutes: 0 }), setPrefs: () => {}, flash: (m: string) => { state.flashes.push(m); }, refresh: () => {} }, memoryStore());
    return { tab, state, keeper };
  }
  it('leaves the tab as it is, and says why', async () => {
    const { tab, state, keeper } = setUp();
    state.saving = true;
    expect(await keeper.reload(tab)).toBe(false);
    expect(state.opened).toBe(0);
    expect(state.flashes).toEqual(['a.cdxml was not reloaded: it is being saved.']);
    expect(reads).toEqual([]);
    state.saving = false;
    expect(await keeper.reload(tab)).toBe(true);
  });
  it('nor when the save starts while the file is read', async () => {
    const { tab, state, keeper } = setUp();
    const going = keeper.reload(tab);
    state.saving = true;
    expect(await going).toBe(false);
    expect(state.opened).toBe(0);
  });
});

describe('Restore Version while the tab is being saved', () => {
  it('leaves the tab as it is, whenever the save starts', async () => {
    const tab = { id: 1, name: 'a.cdxml', ref: { kind: 'path', path: '/w/a.cdxml' }, stamp: null, dirty: false } as unknown as Tab;
    const flashes: string[] = [];
    let saving = false, opened = 0, inCopy = () => {}, inOpen = () => {};
    const ws = {
      tabs: [tab], fileTabs: [tab], token: () => 0, saving: () => saving,
      copyOf: async () => { inCopy(); return { name: 'a.cdxml', data: new TextEncoder().encode('now') }; },
      openAs: async (_b: Uint8Array, _f: string, as: { still: () => boolean }) => { inOpen(); if (!as.still()) return null; opened++; return tab; },
    } as unknown as Workspace;
    const keeper = new Keeper({ ws, prefs: () => ({ ...DEFAULT_KEEP, recoveryMinutes: 0 }), setPrefs: () => {}, flash: (m: string) => { flashes.push(m); }, refresh: () => {} }, memoryStore());
    await keeper.versions.add('/w/a.cdxml', new TextEncoder().encode('one'), 'saved', { keep: 30, days: 0, ext: 'cdxml' });
    const [v] = await keeper.versions.list('/w/a.cdxml');
    const restore = async () => {
      flashes.length = 0;
      return (keeper as unknown as { restoreVersion(t: Tab, k: string, v: unknown): Promise<boolean> }).restoreVersion(tab, '/w/a.cdxml', v);
    };
    const said = ['The version wasn’t restored: a.cdxml is being saved. Restore it again once it is saved.'];
    saving = true;
    expect(await restore()).toBe(false);
    expect(choose).not.toHaveBeenCalled();
    expect(flashes).toEqual(said);
    saving = false; inCopy = () => { saving = true; };
    expect(await restore()).toBe(false);
    expect(flashes).toEqual(said);
    saving = false; inCopy = () => {}; inOpen = () => { saving = true; };
    expect(await restore()).toBe(false);
    expect(flashes).toEqual(said);
    expect(opened).toBe(0);
    saving = false; inOpen = () => {};
    expect(await restore()).toBe(true);
  });
});

const measure = (t: string, s: number) => t.length * s * 0.5;
function drawing(): Uint8Array {
  const d = new Doc();
  d.bulk(() => { d.addAtom(0, 0, 6); });
  return new TextEncoder().encode(writeCdxml(d, { name: 'a.cdxml', textMeasure: measure }));
}
function workspace(more: Partial<WorkspaceHooks> = {}) {
  const flashes: string[] = [];
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: (m) => flashes.push(m),
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure,
    sheets: { read: async () => { throw new Error('no sheets here'); }, write: async () => '' },
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array() },
    ...more,
  };
  return { ws: new Workspace(new Doc(), hooks), flashes };
}

describe('Files on a mapped network drive', () => {
  it('a link to one asks before anything is read', async () => {
    const openHere = vi.fn(async () => true);
    setLinkHost({ goTo: () => false, flash: () => {}, openHere });
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    try {
      far.of = (p) => p.startsWith('Z:');
      const ask = dialog.ask.mockClear().mockResolvedValue('cancel');
      await followLink('file:///Z:/x.cdxml');
      expect(ask).toHaveBeenCalledTimes(1);
      expect(String(ask.mock.calls[0][1])).toContain('on another computer on the network');
      expect(openHere).not.toHaveBeenCalled();
      await followLink('file:///C:/x.cdxml');
      expect(ask).toHaveBeenCalledTimes(1);
      expect(openHere).toHaveBeenCalledWith('C:/x.cdxml');
      // (the app can't say: asked, never opened unasked)
      far.of = () => { throw new Error('no such command'); };
      await followLink('file:///C:/y.cdxml');
      expect(ask).toHaveBeenCalledTimes(2);
      expect(openHere).toHaveBeenCalledTimes(1);
    } finally { delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__; }
  });

  describe('listed by a workspace opened from a link', () => {
    beforeEach(() => {
      (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
      far.of = (p) => p.startsWith('Z:');
      disk.set('C:\\Work\\a.cdxml', drawing());
      disk.set('Z:\\b.cdxml', drawing());
    });
    afterEach(() => { delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__; });
    const text = workspaceText({ tabs: [{ file: 'a.cdxml' }, { file: 'Z:\\b.cdxml' }], active: 0 });

    it('are asked about, and not read on No', async () => {
      const ask = dialog.ask.mockClear().mockResolvedValue('cancel');
      const { ws } = workspace();
      ws.fromLink = 1;
      await ws.openWorkspace(text, 'C:\\Work\\P.ciworkspace');
      expect(ask).toHaveBeenCalledTimes(1);
      expect(String(ask.mock.calls[0][1])).toContain('Z:\\b.cdxml');
      expect(String(ask.mock.calls[0][1])).not.toContain('a.cdxml');
      expect(reads).toEqual(['C:\\Work\\a.cdxml']);
    });
    it('left closed, Save Workspace has no file to write back to, so the list keeps them', async () => {
      const ask = dialog.ask.mockClear().mockResolvedValue('cancel');
      const { ws, flashes } = workspace();
      // (a share's path, known without asking the app)
      const share = workspaceText({ tabs: [{ file: 'a.cdxml' }, { file: '\\\\server\\share\\b.cdxml' }], active: 0 });
      ws.fromLink = 1;
      await ws.openWorkspace(share, 'C:\\Work\\P.ciworkspace');
      expect(ws.workspacePath).toBeNull();
      expect(flashes.at(-1)).toContain('Save Workspace asks where to save and offers another name, so that P.ciworkspace keeps its list.');
      // a workspace that lists it, whose own files all opened, is not written back to either
      disk.set('C:\\Work\\P.ciworkspace', new TextEncoder().encode(share));
      await ws.openWorkspace(workspaceText({ tabs: [{ file: 'a.cdxml' }, { file: 'P.ciworkspace' }], active: 0 }), 'C:\\Work\\Q.ciworkspace');
      expect(ws.workspacePath).toBeNull();
      // and once all are opened, it is again
      ask.mockResolvedValue('open');
      disk.set('\\\\server\\share\\b.cdxml', drawing());
      await ws.openWorkspace(share, 'C:\\Work\\P.ciworkspace');
      expect(ws.workspacePath).toBe('C:\\Work\\P.ciworkspace');
    });
    it('not found or not readable, Save Workspace offers another name, so the list is never written over', async () => {
      const { ws, flashes } = workspace();
      expect(ws.workspaceNameOffered).toBe('Workspace.ciworkspace');
      const P = 'C:\\Work\\P.ciworkspace';
      // (gone, or on a drive not there now)
      await ws.openWorkspace(workspaceText({ tabs: [{ file: 'a.cdxml' }, { file: 'gone.cdxml' }], active: 0 }), P);
      expect(ws.workspacePath).toBeNull();
      expect(ws.workspaceNameOffered).toBe('P (copy).ciworkspace');
      expect(flashes.at(-1)).toContain('Not found: gone.cdxml.');
      expect(flashes.at(-1)).toContain('P.ciworkspace keeps its list');
      // (there, but it can't be opened)
      disk.set('C:\\Work\\bad.xlsx', new TextEncoder().encode('not a workbook'));
      await ws.openWorkspace(workspaceText({ tabs: [{ file: 'a.cdxml' }, { file: 'bad.xlsx' }], active: 0 }), P);
      expect(ws.workspacePath).toBeNull();
      expect(flashes.at(-1)).toContain('Could not be opened: bad.xlsx.');
      // (a workspace it lists that can't be read)
      disk.set('C:\\Work\\Q.ciworkspace', new TextEncoder().encode('{'));
      await ws.openWorkspace(workspaceText({ tabs: [{ file: 'a.cdxml' }, { file: 'Q.ciworkspace' }], active: 0 }), P);
      expect(ws.workspacePath).toBeNull();
      // (damaged, and opened anyway: as a recovered copy that isn't the file)
      disk.set('C:\\Work\\cut.cdxml', drawing().slice(0, -12));
      const { ws: ws2, flashes: said } = workspace({ damagedFile: async () => 'open' });
      await ws2.openWorkspace(workspaceText({ tabs: [{ file: 'a.cdxml' }, { file: 'cut.cdxml' }], active: 0 }), P);
      expect(ws2.tabs.map((t) => t.name)).toContain('cut (Recovered).cdxml');
      expect(ws2.workspacePath).toBeNull();
      expect(ws2.workspaceNameOffered).toBe('P (copy).ciworkspace');
      expect(said.at(-1)).toContain('Not opened as the file itself: cut.cdxml.');
      // (a workspace it lists has no tab of its own: opened whole, it doesn't count)
      disk.set('C:\\Work\\Q.ciworkspace', new TextEncoder().encode(workspaceText({ tabs: [{ file: 'a.cdxml' }], active: 0 })));
      await ws2.openWorkspace(workspaceText({ tabs: [{ file: 'a.cdxml' }, { file: 'Q.ciworkspace' }], active: 0 }), P);
      expect(ws2.workspacePath).toBe(P);
      // every file opened: its own again
      await ws.openWorkspace(workspaceText({ tabs: [{ file: 'a.cdxml' }], active: 0 }), P);
      expect(ws.workspacePath).toBe(P);
      expect(ws.workspaceNameOffered).toBe('P.ciworkspace');
      expect(main).toContain('saveFileDialog(ws.workspaceNameOffered, WORKSPACE)');
    });
  });
});

describe('Workspace.saving', () => {
  it('is true from Save As\'s window opening until the file is written or it is canceled', async () => {
    const { ws } = workspace();
    const tab = ws.active;
    expect(ws.saving(tab)).toBe(false);
    const going = ws.saveAs(tab);
    expect(ws.saving(tab)).toBe(true);
    await vi.waitFor(() => expect(saveWindow.answer).toBeTruthy());
    expect(ws.saving(tab)).toBe(true);
    saveWindow.answer!(null);
    expect(await going).toBe(false);
    expect(ws.saving(tab)).toBe(false);
  });
  it('is true while a save waits on a question of its own', async () => {
    const { ws } = workspace();
    const tab = ws.active;
    tab.ref = { kind: 'path', path: 'C:\\Work\\a.cdxml' }; tab.name = 'a.cdxml';
    let answer!: (go: 'stop') => void;
    (ws as unknown as { hooks: WorkspaceHooks }).hooks.beforeWrite = () => new Promise((r) => { answer = r; });
    const going = ws.save(tab);
    await vi.waitFor(() => expect(answer).toBeTruthy());
    expect(ws.saving(tab)).toBe(true);
    answer('stop');
    expect(await going).toBe(false);
    expect(ws.saving(tab)).toBe(false);
  });
});
