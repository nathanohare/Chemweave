// @vitest-environment jsdom
//
// The library where the app shell batches meet: its place while the setting that names it is blank,
// a move with a change or a damaged file in the way, and what is said of a library that couldn't be read.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyLibrary, libraryText, parseLibrary, type LibraryData, type LibReference } from '../src/library/library';
import { DamagedPlaceError, forgetDamagedPlace, Library, moveLibrary, placeOnceChosen, readPlaceChoice, type LibraryPlace } from '../src/library/library-store';
import { getText, memoryStore, putText } from '../src/keep/store';
import { blankRef } from '../src/document/references';
import { CITE_PRESETS } from '../src/document/cite-styles';
import { RefsBox } from '../src/ui/refs-box';

// (a module this change added is loaded in the test that needs it, so the others still run on the code before it)
const at = '../src/library/saved-reports';
const reports = () => import(/* @vite-ignore */ at) as Promise<typeof import('../src/library/saved-reports')>;

afterEach(() => { document.body.replaceChildren(); });

const ref = (id: string): LibReference => ({ ...blankRef('article', id), title: `Title ${id}`, doi: `10.1/${id}`, added: 1, modified: 1 });
const holding = (...ids: string[]) => libraryText({ ...emptyLibrary(), references: ids.map(ref) });
const add = (id: string) => (l: LibraryData) => ({ ...l, references: [...l.references, ref(id)] });
const ids = (text: string | null) => parseLibrary(text).references.map((r) => r.id).sort();
const NEWER = holding('r-9').replace(/"version":\s*\d+/, '"version": 99');
const CUT = holding('r-1').slice(0, 100);

/** A place holding one file's text. */
function place(text: string | null) {
  const p = {
    text, onWrite: (): void => {},
    read: async () => p.text,
    write: async (t: string) => { p.onWrite(); p.text = t; },
    readFile: async () => null, writeFile: async () => {}, removeFile: async () => {}, where: async () => 'Example Lab', filePath: async () => null,
  } satisfies LibraryPlace & Record<string, unknown>;
  return p;
}

describe('a Library Location setting left blank, as by a power cut', () => {
  it('is a damaged one: nothing is written to the app\'s own library, and Forget This Setting takes it', async () => {
    const store = memoryStore();
    await putText(store, 'library/place.json', '');
    await expect(readPlaceChoice(store)).rejects.toBeInstanceOf(DamagedPlaceError);
    const lib = new Library(placeOnceChosen(store), 1e6, 1e9);
    await lib.load();
    expect(lib.problem).toMatch(/Library Location setting could not be read \(damaged/);
    lib.change(add('r-1'));
    await lib.saveNow();
    expect(await getText(store, 'library/library.json')).toBeNull();
    expect(await forgetDamagedPlace(store)).toEqual({ folder: null });
    await lib.saveNow();
    expect(lib.problem).toBe('');
    expect(ids(await getText(store, 'library/library.json'))).toEqual(['r-1']);
  });
});

describe('Library Location ▸ a move', () => {
  it('that fails keeps a change made just as it began: it is saved where the library stays', async () => {
    const here = place(holding('r-1')), there = place(null);
    const lib = new Library(here, 1e6, 1e9);
    await lib.load();
    lib.change(add('r-2'));
    // (made while the first change is written, before the move copies anything)
    let once = true;
    here.onWrite = () => { if (once) { once = false; lib.change(add('r-3')); } };
    there.onWrite = () => { throw new Error('read-only'); };
    await expect(lib.moveTo(there)).rejects.toThrow(/not moved.*read-only/);
    expect(ids(here.text)).toEqual(['r-1', 'r-2']);
    // (closing the app saves what is waiting)
    expect(await lib.finish(1000)).toBe(true);
    expect(ids(here.text)).toEqual(['r-1', 'r-2', 'r-3']);
  });

  it('of a library whose file was damaged, or replaced by a newer Chemweave\'s, since it was read says that what was last read was moved', async () => {
    for (const [now, why] of [[CUT, /damaged/], [NEWER, /newer version/]] as const) {
      const here = place(holding('r-1')), there = place(null), store = memoryStore();
      const lib = new Library(here, 1e6, 1e9);
      await lib.load();
      here.text = now;
      const note = await moveLibrary(lib, store, there, { folder: '/share' });
      expect(note).toMatch(/what was last read from it.* was moved/);
      expect(note).toMatch(why);
      expect([here.text, ids(there.text), lib.problem]).toEqual([now, ['r-1'], '']);
    }
  });
  it('of one that can still be read says nothing more, and takes what another computer added since', async () => {
    const here = place(holding('r-1')), there = place(null);
    const lib = new Library(here, 1e6, 1e9);
    await lib.load();
    here.text = holding('r-1', 'r-2');
    expect(await moveLibrary(lib, memoryStore(), there, { folder: '/share' })).toBe('');
    expect(ids(there.text)).toEqual(['r-1', 'r-2']);
  });
  it('whose setting then can\'t be kept says both', async () => {
    const here = place(holding('r-1'));
    const lib = new Library(here, 1e6, 1e9);
    await lib.load();
    here.text = CUT;
    const store = { ...memoryStore(), put: async () => { throw new Error('the disk is full'); } };
    await expect(moveLibrary(lib, store, place(null), { folder: '/share' })).rejects.toThrow(/setting could not be saved \(the disk is full\).*what was last read from it/);
  });
});

describe('NMR ▸ Check Data ▸ From Library', () => {
  // (ethanol; its saved report is a placeholder, only kept and given back)
  const holdingEthanol = (measured: boolean): LibraryData => ({ ...emptyLibrary(), compounds: [{ id: 'c-1', smiles: 'CCO', name: 'ethanol', spectra: measured ? [{ id: 's-1', kind: 'measured', text: 'report 1', solvent: '', saved: 1 }, { id: 's-2', kind: 'measured', text: 'report 2', solvent: '', saved: 2 }] : [] }] as unknown as LibraryData['compounds'] });
  it('a save that failed doesn\'t hide that no measured report is saved', async () => {
    const { measuredReports } = await reports();
    const here = place(holding('r-1'));
    const lib = new Library(here, 1e6, 1e9);
    await lib.load();
    here.onWrite = () => { throw new Error('disk full'); };
    lib.change(add('r-2'));
    await lib.saveNow();
    expect(lib.problem).toMatch(/could not be saved/);
    expect(measuredReports(lib, 'CCO')).toEqual([]);
  });
  it('a library that couldn\'t be read is said, also after a change couldn\'t be saved, but not in place of a report there is', async () => {
    const { measuredReports } = await reports();
    const here = place(CUT);
    const lib = new Library(here, 1e6, 1e9);
    await lib.load();
    expect(() => measuredReports(lib, 'CCO')).toThrow(/^Your library could not be read: .*damaged/);
    lib.change(() => holdingEthanol(false));
    await lib.saveNow();
    expect(() => measuredReports(lib, 'CCO')).toThrow(/^Your library could not be read: .*damaged/);
    lib.change(() => holdingEthanol(true));
    expect(measuredReports(lib, 'CCO')).toEqual(['report 2', 'report 1']);
    here.text = holding('r-1');
    await lib.saveNow();
    expect(measuredReports(lib, 'CCCO')).toEqual([]);
  });
});

it('the References box says why the library is missing below the references of the file itself', () => {
  const PROBLEM = 'Your library could not be read: the file there is damaged, so it was left as it is';
  const text = (library: LibReference[], problem: string) => {
    const b = new RefsBox({
      state: () => ({ list: [ref('r-1')], ticked: [], cited: new Set(), style: 'acs', format: CITE_PRESETS.acs.format }),
      library: () => library, libraryProblem: () => problem, tick: vi.fn(), cite: vi.fn(), setStyle: vi.fn(), addFromLibrary: vi.fn(), addWithZotero: vi.fn(), look: vi.fn(),
    });
    b.open({ left: 10, top: 300, bottom: 340, width: 200 });
    const got = document.querySelector('.refs-box .rfb-list')!.textContent!;
    b.close();
    return got;
  };
  expect(text([], PROBLEM)).toMatch(/Title r-1[^]*Your library could not be read/);
  expect(text([ref('r-2')], PROBLEM)).not.toContain('could not be read');
  expect(text([], '')).not.toContain('could not be read');
});
