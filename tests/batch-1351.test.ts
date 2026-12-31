// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { expect, it, vi } from 'vitest';
import { memoryStore, getText } from '../src/keep/store';
import { combinations, validPick, splitChoices } from '../src/chem/markush';
import { rowNumbers, rowsForLabels, seriesNumbers } from '../src/chem/rgroup';
import { groupGiven } from '../src/chem/rgroup-draw';

const source = (file: string) => readFileSync(join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');
const main = source('src/main.ts');
function between(text: string, first: string, last: string): string {
  const i = text.indexOf(first);
  const j = text.indexOf(last, i + first.length);
  expect(i >= 0 && j > i, first).toBe(true);
  return text.slice(i, j);
}
function run<T>(src: string, result: string, deps: Record<string, unknown>): T {
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${result};`)(...Object.values(deps)) as T;
}
const fn = (head: string) => between(main, head, '\n}\n') + '\n}';

it('keeps an explicitly saved style when other settings are discarded', () => {
  let state = { myStyles: ['First'], zoom: 1 };
  const code = between(main, 'const RUNNING_SETTINGS =', 'const settingsWindow = new SettingsWindow');
  const host = run<{ snapshot(): object; restore(s: object): void }>(code, 'settingsHost', {
    currentSettings: () => state, applySettings: (s: typeof state) => { state = s; }, storeSettings: () => {},
  });
  const before = host.snapshot();
  state = { myStyles: ['First', 'Saved'], zoom: 2 };
  host.restore(before);
  expect(state).toEqual({ myStyles: ['First', 'Saved'], zoom: 1 });
});

it('reports failed Windows clipboard writes before Cut can remove the selection', () => {
  const win = source('src-tauri/src/clipboard.rs');
  const write = between(win, 'pub fn write(owner:', 'pub fn read(');
  expect(write).toMatch(/if unsafe \{ EmptyClipboard\(\) \} == 0 \{ return Err/);
  expect(write.match(/if SetClipboardData\([^\n]+\.is_null\(\) \{\s*(?:GlobalFree|DeleteEnhMetaFile)\([^)]+\);\s*return Err/g)).toHaveLength(3);
  expect(write).toMatch(/if id == 0 \{\s*return Err/);
});

it('stops SI packing on a directory entry or file type error', () => {
  const si = source('src-tauri/src/si_file.rs');
  const list = between(si, 'fn files_of_but(', 'pub(crate) fn pack(');
  // (an entry or file type that can't be read is an error, outside a hidden folder that is only
  // kept because every hidden file is, which the save leaves out when it can't be read)
  expect(list).not.toContain('entries.flatten()');
  expect(list).not.toMatch(/let Ok\(kind\) = e\.file_type\(\) else \{ continue \}/);
  expect(list).toMatch(/Err\(err\) => return Err\(format!\("Could not read an entry/);
  expect(list).toMatch(/Err\(err\) => return Err\(format!\("Could not check/);
  expect(list).toMatch(/Err\(_\) if optional => continue,\s*(?:\/\/[^\n]*\s*)?Err\(e\) => return Err\(ListError \{ said: format!\("Could not read the folder/);
  // (a file gone since the folder was listed is skipped, and a hidden one kept only because every
  // hidden file is is left out when its type can't be checked, as such a hidden folder is)
  expect(list).toMatch(/Err\(err\) if err\.kind\(\) == std::io::ErrorKind::NotFound => continue,\s*Err\(_\) if optional_here => continue,/);
  expect(list).toMatch(/let optional_here = optional \|\| \(hid && !\(hidden\.is_some\(\) && !every\)\);/);
});

const hooks = between(main, 'const slideListHooks =', 'const slideList = new SlideList');
it('clears a section menu target before the next ribbon command', () => {
  const removeSection = vi.fn(() => true);
  const deck = { sections: [{ id: 1 }, { id: 2 }], current: { section: 2 }, foldAll: vi.fn(), removeSection };
  const code = fn('let sectionPicked:') + '\n' + fn('function sectionCommand(') + '\nconst command = sectionCommand;\n' + hooks;
  const api = run<{ menu(x: number, y: number, id: number): void; command(name: string): void }>(code, '({ menu: slideListHooks.sectionMenu, command })', {
    ws: { active: { mode: 'slides' } }, deckNow: () => deck, finishTyping: () => {}, sectionItems: () => [], commandKey: () => '',
    showContextMenu: (_x: number, _y: number, _items: unknown, o: { run(c: string): void }) => o.run('collapse-sections'),
  });
  api.menu(0, 0, 1);
  api.command('remove-section-slides');
  expect(removeSection).toHaveBeenCalledWith(2, true);
});

it('selects a layout thumbnail without navigating to an ordinary slide', () => {
  const go = vi.fn();
  const ordinary = vi.fn();
  const select = run<(i: number) => void>(hooks, 'slideListHooks.go', {
    masterViewNow: () => ({ go }), leaveSlideBox: () => {}, finishTyping: () => {}, goSlide: ordinary,
  });
  select(3);
  expect(go).toHaveBeenCalledWith(3);
  expect(ordinary).not.toHaveBeenCalled();
});

it('keeps Slide Master view open for Next Slide, Previous Slide and the outline, going to the next layout', () => {
  const go = vi.fn();
  const ordinary = vi.fn();
  const deck = { index: 2 };
  const list = run<Record<string, () => unknown>>(`const c = ({${between(main, "  'next-slide':", "\n  'prev-slide'")}\n${between(main, "  'prev-slide':", '\n')}});`, 'c', {
    deckNow: () => deck, goSlide: ordinary, slideListHooks: { go },
  });
  list['next-slide']();
  list['prev-slide']();
  expect(go.mock.calls).toEqual([[3], [1]]);
  const outline = between(main, 'const outlineView = new OutlineView(', '\n});');
  expect(outline).toMatch(/go: \(i\) => slideListHooks\.go\(i\)/);
  expect(ordinary).not.toHaveBeenCalled();
});

it('invalidates the linked SI for the project whose journal changed', () => {
  const siChanged = vi.fn();
  const ws = { tabs: [] as { si: { folder: unknown; key: string } }[] };
  const make = run<() => { onChange(): void }>(fn('function siJournal('), 'siJournal', {
    JournalFolder: class {}, ws, refreshHistory: () => {}, siMode: null, siSnapshots: null, siChanged, fieldsSaved: () => {},
  });
  const folder = make();
  ws.tabs.push({ si: { folder: {}, key: 'Other.chemsi' } }, { si: { folder, key: 'Example.chemsi' } });
  folder.onChange();
  expect(siChanged).toHaveBeenCalledWith('Example.chemsi');
});

it('offers a web SI recovery project even when its display information is damaged', async () => {
  const store = memoryStore(() => 1);
  const bytes = new Uint8Array([1, 2, 3]);
  await store.put('si-recovery/old/project.chemsi', bytes);
  await store.put('si-recovery/old/meta.json', new TextEncoder().encode('{'));
  const openSiWeb = vi.fn();
  const recover = run<() => Promise<void>>(fn('async function recoverSiWeb('), 'recoverSiWeb', {
    isTauri: () => false, keepPrefs: { recoveryMinutes: 1 }, siWebKept: async () => store, getText,
    heldRecoveries: async () => new Set(), ws: { tabs: [] }, askChoice: async () => 'open', openSiWeb,
  });
  await recover();
  expect(openSiWeb.mock.calls[0]?.[0]).toEqual(bytes);
  expect(await store.get('si-recovery/old/project.chemsi')).toEqual(bytes);
});

it('checks positional assignments beyond the first 201 combinations of a table row', async () => {
  const ring = [1, 2, 3, 4];
  const sites = [{ kind: 'rgroup', label: 'R1', atoms: [1] }, ...ring.map((sub) => ({ kind: 'position', point: 5, sub, ring, order: 1, hydrogens: [1, 1, 1, 1] }))];
  const buildVariant = vi.fn(() => ({ atoms: new Map() }));
  const expand = run<() => Promise<void>>(fn('async function expandGeneric('), 'expandGeneric', {
    editor: { sel: { atoms: new Set([1]) } }, sameDrawing: () => ({ left: () => false }),
    doc: { atoms: new Map(ring.map((i) => [i, {}])), fragmentOf: () => ring, topStep: 1 },
    withGroupedIons: () => ring, typedIonsOf: () => [], genericSites: () => sites, combinations, validPick, splitChoices, buildVariant, EXPAND_MAX: 200,
    rGroupLast: { rows: [{ values: ['Me'] }], labels: ['R1'], prefix: '' },
    ask: async () => ({ mode: 'table', prefix: '', dedupe: 'false' }), flash: vi.fn(),
    rowNumbers, seriesNumbers, rowsForLabels, groupGiven,
  });
  await expand();
  // Four distinct positions assigned once each give 4! permutations.
  expect(buildVariant).toHaveBeenCalledTimes(24);
});

it('says only the notes, not “Reopened 0 tabs”, after a failed update, and keeps a crash’s copies offered', async () => {
  const flash = vi.fn();
  const code = fn('async function reopenTabsAfterUpdate(').replace("await import('./keep/restart')", 'restartModule');
  const result = { opened: 0, missing: [], moved: [], separate: [], failed: [], made: 3000, damaged: 'restart/given-up/damaged-1', noTabs: true };
  const reopen = run<() => Promise<number | null>>(code, 'reopenTabsAfterUpdate', {
    restartModule: { reopenAfterRestart: async () => result, MAX_TRIES: 3 }, ws: {}, restartHooks: {},
    keepStore: () => ({ where: async () => 'the data folder' }), flash, baseName: (p: string) => p,
  });
  // (no restart happened at `made`: Keeper.start then offers sessions that stopped before it)
  expect(await reopen()).toBeNull();
  expect(flash.mock.calls[0][0]).toMatch(/^A damaged list of tabs from an earlier restart was set aside/);
  // a real restart still says how many came back, and returns when it was made
  Object.assign(result, { opened: 2, noTabs: undefined });
  expect(await reopen()).toBe(3000);
  expect(flash.mock.calls[1][0]).toMatch(/^Reopened 2 tabs as they were before the update\. A damaged list/);
  // copies no list named: said with where they went
  Object.assign(result, { opened: 0, noTabs: true, damaged: undefined, unlisted: 'restart/given-up/unlisted-1' });
  expect(await reopen()).toBeNull();
  expect(flash.mock.calls[2][0]).toMatch(/^Copies of unsaved tabs .* set aside in the folder restart\/given-up\/unlisted-1 of the data folder\./);
});

it('says no position fits, not “type at least one choice”, when every combination is rejected', async () => {
  const ring = [1, 2, 3, 4];
  // (two attachments on a ring whose atoms have no hydrogens to give up)
  const sites = [{ kind: 'position', point: 5, sub: 1, ring, order: 1, hydrogens: [0, 0, 0, 0] }, { kind: 'position', point: 6, sub: 1, ring, order: 1, hydrogens: [0, 0, 0, 0] }];
  const buildVariant = vi.fn(() => ({ atoms: new Map() }));
  const flash = vi.fn();
  const expand = run<() => Promise<void>>(fn('async function expandGeneric('), 'expandGeneric', {
    editor: { sel: { atoms: new Set([1]) } }, sameDrawing: () => ({ left: () => false }),
    doc: { atoms: new Map(ring.map((i) => [i, {}])), fragmentOf: () => ring, topStep: 1 },
    withGroupedIons: () => ring, typedIonsOf: () => [], genericSites: () => sites, combinations, validPick, splitChoices, buildVariant, EXPAND_MAX: 200,
    rGroupLast: { rows: [], labels: [], prefix: '' }, ask: async () => ({ prefix: '', dedupe: 'false' }), flash, rowNumbers, rowsForLabels,
  });
  await expand();
  expect(buildVariant).not.toHaveBeenCalled();
  expect(flash.mock.calls.at(-1)?.[0]).toMatch(/no combination of these positions fits the ring/);
});

it('writes the R-Group Table message for several unknown formulas in the plural', () => {
  expect(main).toContain('compounds’ formulas couldn’t be determined (empty or unrecognized groups, or repeat groups that can’t be counted) and show ?.');
  expect(main).not.toMatch(/compound\$\{bad === 1 \? '\\'s' : 's\\''\} formula/);
});

it('words a failed Windows clipboard write plainly, after “Could not copy: ”', () => {
  const write = between(source('src-tauri/src/clipboard.rs'), 'pub fn write(owner:', 'pub fn read(');
  // (the Windows format names, CF_DIB and the like, mean nothing to the person copying)
  expect(write).not.toMatch(/Err\(format!\("Could not (copy|register)[^"]*\{name\}/);
  expect(write).not.toMatch(/Err\("Could not/);
});
