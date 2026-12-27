// @vitest-environment jsdom
//
// The question about a CSV file's format in a browser, and a library folder shared by two computers with two Zotero
// libraries (coordinators issues 2242 and 2208). All files here are made up in the tests.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sys = vi.hoisted(() => ({ steps: [] as string[], target: null as unknown }));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: async () => null }));
vi.mock('../src/io/files', async (orig) => ({
  ...(await orig<typeof import('../src/io/files')>()),
  saveFileDialog: async (name: string) => { sys.steps.push(`window ${name}`); return sys.target; },
  showError: async (m: string) => { sys.steps.push(m); },
  stampOf: async () => ({ modified: 1, size: 1 }),
  writeFile: async () => {},
}));

import { emptyLibrary, mergeLibraries, type LibraryData } from '../src/library/library';
import { applyZotero, type ZoteroLink } from '../src/library/online';
import { Doc } from '../src/model';
import { Workbook } from '../src/sheet/workbook';
import { Workspace, type WorkspaceHooks } from '../src/workspace';

beforeEach(() => { sys.steps = []; sys.target = null; });

function workspace(answer: 'keep' | 'cancel' | 'save-as') {
  const flashes: string[] = [];
  const hooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: (m: string) => flashes.push(m), measure: (t: string, s: number) => t.length * s * 0.5,
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    sheets: { read: async () => new Workbook(['S']), write: async (_b: unknown, name: string) => name },
    documents: { read: async () => { throw new Error('none here'); }, write: async () => new Uint8Array() },
    valuesFile: async (name: string) => { sys.steps.push(`asked ${name}`); return answer; },
  } as unknown as WorkspaceHooks;
  return { ws: new Workspace(new Doc(), hooks), flashes };
}

describe('Save As of a CSV file in a browser with a Save window', () => {
  // (that window empties the file chosen before the app hears of it: https://wicg.github.io/file-system-access/#api-showsavefilepicker, step 8)
  const csv = async (answer: 'keep' | 'cancel') => {
    const made = workspace(answer);
    const book = new Workbook(['S']);
    book.edit('Type', () => { book.sheets[0].setInput(0, 0, '1'); book.sheets[0].setInput(0, 1, '=A1+1'); });
    made.ws.newSheet(book).name = 'a.csv';
    sys.target = { name: 'a.csv', ref: { kind: 'handle', handle: { name: 'a.csv', isSameEntry: async () => false } } };
    return made;
  };
  it('asks about the format before a file is chosen, and once', async () => {
    const { ws } = await csv('cancel');
    expect(await ws.saveAs()).toBe(false);
    expect(sys.steps).toEqual(['asked a.csv']);
    sys.steps = [];
    const kept = await csv('keep');
    expect(await kept.ws.saveAs()).toBe(true);
    expect(sys.steps).toEqual(['asked a.csv', 'window a.csv']);
    // (another format chosen in the window is asked about on its own)
    sys.steps = [];
    const other = await csv('keep');
    sys.target = { name: 'a.sdf', ref: { kind: 'handle', handle: { name: 'a.sdf', isSameEntry: async () => false } } };
    await other.ws.saveAs();
    expect(sys.steps).toEqual(['asked a.csv', 'window a.csv', 'asked a.sdf']);
    // (a workbook saved as CSV in that window can only be asked about after it: Cancel says what is left)
    const book = await csv('cancel');
    book.ws.active.name = 'a.xlsx';
    expect(await book.ws.saveAs()).toBe(false);
    expect(book.flashes.join()).toContain('a.csv was not saved. It is empty now');
  });
});

describe('a library shared by two computers with two Zotero libraries', () => {
  const link = (library: string): ZoteroLink => ({ library, key: 'k', version: 0 });
  const got = (name: string, item: string) => ({ collections: [{ key: 'SAMEKEY1', data: { name } }, { key: 'SUB', data: { name: `${name} sub`, parentCollection: 'SAMEKEY1' } }], items: [{ key: item, version: 1, data: { itemType: 'journalArticle', title: `Paper ${item}`, collections: ['SAMEKEY1'] } }] });
  const names = (l: LibraryData) => l.collections.map((c) => `${c.parent ? `${l.collections.find((p) => p.id === c.parent)?.name} > ` : ''}${c.name}`).sort();
  const inside = (l: LibraryData) => l.references.map((r) => `${r.title}: ${r.collections?.map((id) => l.collections.find((c) => c.id === id)?.name).join()}`).sort();
  it('keeps both collections of one key, each with its papers', () => {
    const one = applyZotero(emptyLibrary(), got('Kinetics', 'A1') as never, link('users/1'), 1000).lib;
    const two = applyZotero(emptyLibrary(), got('Catalysis', 'B1') as never, link('users/2'), 2000).lib;
    const want = { names: ['Catalysis', 'Catalysis > Catalysis sub', 'Kinetics', 'Kinetics > Kinetics sub'], inside: ['Paper A1: Kinetics', 'Paper B1: Catalysis'] };
    for (const both of [mergeLibraries(one, two), mergeLibraries(two, one)]) {
      expect({ names: names(both), inside: inside(both) }).toEqual(want);
      // merged again with what each computer still has, and synced again there, nothing is doubled
      const again = mergeLibraries(mergeLibraries(both, two), one);
      expect(names(again)).toEqual(want.names);
      for (const [n, item, lib] of [['Kinetics', 'A1', 'users/1'], ['Catalysis', 'B1', 'users/2']] as const) {
        const synced = applyZotero(again, got(n, item) as never, link(lib), 3000).lib;
        expect({ names: names(synced), inside: inside(synced) }).toEqual(want);
      }
    }
  });
  it('takes away only the collection that is gone from its own Zotero library', () => {
    const one = applyZotero(emptyLibrary(), got('Kinetics', 'A1') as never, link('users/1'), 1000).lib;
    const two = applyZotero(emptyLibrary(), got('Catalysis', 'B1') as never, link('users/2'), 2000).lib;
    const gone = applyZotero(two, { collections: [], items: [] }, link('users/2'), 5000).lib;
    const want = ['Kinetics', 'Kinetics > Kinetics sub'];
    for (const [x, y] of [[one, gone], [gone, one]]) expect(names(mergeLibraries(x, y))).toEqual(want);
    // (also when the two were together before)
    expect(names(mergeLibraries(mergeLibraries(one, two), gone))).toEqual(want);
    // (and the other way round, and one's own that is gone does go)
    const first = applyZotero(one, { collections: [], items: [] }, link('users/1'), 5000).lib;
    expect(names(mergeLibraries(mergeLibraries(one, two), first))).toEqual(['Catalysis', 'Catalysis > Catalysis sub']);
    expect(names(mergeLibraries(first, one))).toEqual([]);
  });
  it('has one collection where a computer synced both libraries', () => {
    const both = applyZotero(applyZotero(emptyLibrary(), got('Kinetics', 'A1') as never, link('users/1'), 1000).lib, got('Group', 'C1') as never, link('groups/2'), 2000).lib;
    const b = applyZotero(emptyLibrary(), got('Group', 'C1') as never, link('groups/2'), 3000).lib;
    for (const m of [mergeLibraries(both, b), mergeLibraries(b, both)]) expect(names(m)).toEqual(['Group', 'Group > Group sub', 'Kinetics', 'Kinetics > Kinetics sub']);
  });
});
