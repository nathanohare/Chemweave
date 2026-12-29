// @vitest-environment jsdom
//
// The library while its file can't be read or saved: what is said, what can still be done with it,
// and that closing asks before changes only in memory are lost. And imported shift tables that
// can't be read are said in Check Data and the Knowledge Base.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// a pretend disk for the desktop app's file commands
const disk = new Map<string, string>();
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: Record<string, string>) => {
    if (cmd === 'path_found') return disk.has(args.path);
    if (cmd === 'read_text_file') return disk.get(args.path)!;
    if (cmd === 'write_text_file') { disk.set(args.path, args.contents); return; }
    throw new Error('unexpected ' + cmd);
  },
}));

import { emptyLibrary, libraryText, libraryTextProblem, parseLibrary, type LibReference } from '../src/library/library';
import * as libraryStore from '../src/library/library-store';
import { Library, LIBRARY_FILE, folderPlace, moveLibrary, readPlaceChoice, writePlaceChoice, storePlace, type LibraryPlace } from '../src/library/library-store';
import { getText, memoryStore, putText } from '../src/keep/store';
import { blankRef } from '../src/document/references';
import { CITE_PRESETS } from '../src/document/cite-styles';
import { RefsBox } from '../src/ui/refs-box';
import { chooseRefsToInsert } from '../src/ui/insert-ref-dialog';
import { importedForCheck } from '../src/chem/nmr/known-peaks';
import { NmrPanel } from '../src/ui/nmr-panel';
import { KnowledgeBaseWindow, type KnowledgeBaseHost } from '../src/ui/knowledge-base';

// (modules this change added are loaded in the tests that need them, so the others still run on the code before it)
const at = { closing: '../src/library/closing', messages: '../src/ui/message-wait' };
const closing = () => import(/* @vite-ignore */ at.closing) as Promise<typeof import('../src/library/closing')>;
const messages = () => import(/* @vite-ignore */ at.messages) as Promise<typeof import('../src/ui/message-wait')>;

beforeAll(() => {
  Element.prototype.scrollIntoView ??= function () {};
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
});
beforeEach(() => disk.clear());
afterEach(() => { document.body.replaceChildren(); });

const ref = (id: string): LibReference => ({ ...blankRef('article', id), title: `Title ${id}`, doi: `10.1/${id}`, added: 1, modified: 1 });
const whole = libraryText({ ...emptyLibrary(), references: [ref('r-1'), ref('r-2')] });
const cut = whole.slice(0, 200);
const add = (id: string) => (l: ReturnType<typeof emptyLibrary>) => ({ ...l, references: [...l.references, ref(id)] });
const ids = (text: string | null | undefined) => parseLibrary(text).references.map((r) => r.id).sort();

/** A place holding one file's text and its PDFs. */
function place(text: string | null) {
  const files = new Map<string, Uint8Array>();
  const p = {
    text, files, why: '',
    read: async () => p.text,
    write: async (t: string) => { if (p.why) throw new Error(p.why); p.text = t; },
    readFile: async (n: string) => files.get(n) ?? null, writeFile: async (n: string, d: Uint8Array) => { files.set(n, d); }, removeFile: async () => {}, where: async () => 'Example Lab', filePath: async () => null,
  } satisfies LibraryPlace & Record<string, unknown>;
  return p;
}
const PROBLEM = 'Your library could not be read: the file there is damaged, so it was left as it is';

describe('moving a library while its file is in trouble', () => {
  it('read whole, then damaged with a change unsaved: everything is here, so it can be moved', async () => {
    const here = place(whole), there = place(null);
    const lib = new Library(here, 1e6, 1e9);
    await lib.load();
    here.text = cut;
    lib.change(add('r-3'));
    await lib.saveNow();
    expect(lib.problem).toMatch(/could not be saved: .*damaged/);
    await lib.moveTo(there);
    expect(ids(there.text)).toEqual(['r-1', 'r-2', 'r-3']);
    expect([here.text, lib.problem]).toEqual([cut, '']);
  });

  it('a failed move after a failed save still says the change could not be saved', async () => {
    const here = place(whole), there = place(null);
    const lib = new Library(here, 1e6, 1e9);
    await lib.load();
    here.why = 'disk full';
    lib.change(add('r-3'));
    await lib.saveNow();
    there.why = 'read-only';
    await expect(lib.moveTo(there)).rejects.toThrow(/read-only/);
    expect(lib.problem).toBe('Your library could not be saved: disk full');
    expect(lib.unsavedWhy).toBe(lib.problem);
    await lib.reload();
    expect(lib.problem).toBe('Your library could not be saved: disk full');
  });

  it('a damaged library in the new place stops the move before a PDF is copied there', async () => {
    const here = place(libraryText({ ...emptyLibrary(), references: [{ ...ref('r-1'), pdf: 'r-1.pdf' }] })), there = place(cut);
    here.files.set('r-1.pdf', new Uint8Array([1, 2]));
    const lib = new Library(here, 1e6, 1e9);
    await expect(lib.moveTo(there)).rejects.toThrow(/not moved, because the library already in the new place could not be read \(.*damaged.*nothing was copied/);
    expect([there.files.size, there.text]).toEqual([0, cut]);
    expect(lib.place).toBe(here);
  });
});

describe('Library Location ▸ On this computer', () => {
  const home = libraryStore.moveLibraryHome;
  it('moves it back from a folder whose choice could not be kept', async () => {
    const store = memoryStore(), put = store.put;
    const lib = new Library(storePlace(store), 1e6, 1e9);
    await lib.load();
    lib.change(add('r-1'));
    store.put = async (k, d) => { if (k === 'library/place.json') throw new Error('disk full'); await put.call(store, k, d); };
    await expect(moveLibrary(lib, store, folderPlace('S:/Lab'), { folder: 'S:/Lab' })).rejects.toThrow(/setting could not be saved/);
    store.put = put;
    const choice = await readPlaceChoice(store);
    expect([choice.folder, lib.place.folder]).toEqual([null, 'S:/Lab']);
    expect(await home(lib, store, choice)).toBe('');
    expect(lib.place.folder).toBeUndefined();
    lib.change(add('r-2'));
    await lib.saveNow();
    expect(ids(await getText(store, 'library/library.json'))).toEqual(['r-1', 'r-2']);
  });
  it('kept there already by choice, nothing is moved; chosen elsewhere, it is', async () => {
    const store = memoryStore();
    const lib = new Library(storePlace(store), 1e6, 1e9);
    await lib.load();
    expect(await home(lib, store, { folder: null })).toBeNull();
    await writePlaceChoice(store, { folder: 'S:/Lab' });
    expect(await home(lib, store, { folder: 'S:/Lab' })).toBe('');
    expect(await readPlaceChoice(store)).toEqual({ folder: null });
  });
});

describe('an emptied library file', () => {
  const FILE = `S:/Lab/${LIBRARY_FILE}`;
  it('is said, left as it is, and starts a new library only when told to, with what was added meanwhile', async () => {
    const store = memoryStore();
    for (const blank of ['', '\ufeff', ' \r\n']) {
      disk.set(FILE, blank);
      await putText(store, 'library/library.json', blank);
      for (const [at, text] of [[folderPlace('S:/Lab'), async () => disk.get(FILE)], [storePlace(store), () => getText(store, 'library/library.json')]] as const) {
        const lib = new Library(at, 1e6, 1e9);
        await lib.load();
        expect(lib.problem).toMatch(/could not be read: the file there is empty/);
        lib.change(add('r-3'));
        await lib.saveNow();
        expect((await text())?.trim()).toBe('');
        await expect(lib.moveTo(place(null))).rejects.toThrow(/not moved.*empty/);
        expect(await lib.isBlank()).toBe(true);
        await lib.startNew();
        expect(lib.problem).toBe('');
        expect(ids(await text())).toEqual(['r-3']);
        expect(await lib.isBlank()).toBe(false);
      }
    }
  });
  it('put back before a new one is started: it is merged, never written over', async () => {
    disk.set(FILE, '');
    const lib = new Library(folderPlace('S:/Lab'), 1e6, 1e9);
    await lib.load();
    lib.change(add('r-3'));
    disk.set(FILE, whole);
    await lib.startNew();
    expect(ids(disk.get(FILE))).toEqual(['r-1', 'r-2', 'r-3']);
  });
  it('put back just as a new one is started: it is merged too', async () => {
    const here = place(whole);
    let reads = 0;
    // (empty as it is asked about and as the start reads it, whole after)
    here.read = async () => { if (++reads <= 3) throw new libraryStore.BlankLibraryError(); return here.text; };
    const lib = new Library(here, 1e6, 1e9);
    await lib.load();
    expect(await lib.isBlank()).toBe(true);
    lib.change(add('r-3'));
    await lib.startNew();
    expect(ids(here.text)).toEqual(['r-1', 'r-2', 'r-3']);
  });
  it('emptied right after a save wrote it: the save failed, and the changes stay unsaved', async () => {
    const here = place(whole);
    const lib = new Library(here, 1e6, 1e9);
    await lib.load();
    lib.change(add('r-3'));
    const read = here.read;
    here.write = async () => { here.read = async () => { throw new libraryStore.BlankLibraryError(); }; };
    await lib.saveNow();
    expect(lib.unsavedWhy).toMatch(/could not be saved: the file there is empty/);
    // (once an earlier copy is back, the change goes into it)
    here.read = read;
    here.write = async (t: string) => { here.text = t; };
    await lib.saveNow();
    expect([lib.unsavedWhy, ids(here.text)]).toEqual(['', ['r-1', 'r-2', 'r-3']]);
  });
  it('in the new place: the move says what to do about it', async () => {
    disk.set(FILE, '');
    const lib = new Library(place(whole), 1e6, 1e9);
    await expect(lib.moveTo(folderPlace('S:/Lab'))).rejects.toThrow(/its file is empty: delete it, or choose another folder/);
    expect(disk.get(FILE)).toBe('');
  });
});

it('a library file that starts with a byte order mark is read, and saved over with what it holds', async () => {
  expect(libraryTextProblem(`\ufeff${whole}`)).toBeNull();
  const here = place(`\ufeff${whole}`);
  const lib = new Library(here, 1e6, 1e9);
  await lib.load();
  expect(lib.problem).toBe('');
  lib.change(add('r-3'));
  await lib.saveNow();
  expect(ids(here.text)).toEqual(['r-1', 'r-2', 'r-3']);
});

describe('changes that aren\'t saved', () => {
  it('are told from saved ones, and said with the message that something was added', async () => {
    const { notSavedYet } = await messages();
    const here = place(cut);
    const lib = new Library(here, 1e6, 1e9);
    await lib.load();
    expect(lib.unsavedWhy).toBe('');
    lib.change(add('r-3'));
    expect(lib.unsavedWhy).toBe(PROBLEM);
    expect(notSavedYet(lib.unsavedWhy)).toBe(` This is not saved yet. ${PROBLEM}.`);
    here.text = whole;
    await lib.saveNow();
    expect(notSavedYet(lib.unsavedWhy)).toBe('');
  });

  it('count from the change until they are written, so a browser page asks before it closes', async () => {
    const here = place(whole);
    const lib = new Library(here, 1e6, 1e9);
    await lib.load();
    expect(lib.unwritten).toBe(false);
    lib.change(add('r-3'));
    expect(lib.unwritten).toBe(true);
    let done = () => {};
    const write = here.write;
    here.write = async (t) => { await new Promise<void>((r) => { done = r; }); await write(t); };
    const saved = lib.saveNow();
    await new Promise((r) => setTimeout(r, 0));
    expect(lib.unwritten).toBe(true);
    done();
    await saved;
    expect(lib.unwritten).toBe(false);
    here.write = write;
    here.why = 'disk full';
    lib.change(add('r-4'));
    await lib.saveNow();
    expect(lib.unwritten).toBe(true);
  });

  it('closing asks before they are lost, and not when they could be saved', async () => {
    const { finishForUpdate, libraryMayClose } = await closing();
    const here = place(cut);
    const lib = new Library(here, 1e6, 1e9);
    await lib.load();
    const ask = vi.fn(async (_title: string, _message: string, _buttons: string[]) => 0);
    expect(await libraryMayClose(lib, ask, () => {})).toBe(true);
    expect(ask).not.toHaveBeenCalled();
    lib.change(add('r-3'));
    for (const [answer, may] of [[0, false], [-1, false], [1, true]] as const) {
      ask.mockResolvedValueOnce(answer);
      expect(await libraryMayClose(lib, ask, () => {})).toBe(may);
    }
    expect(ask.mock.calls[0][1]).toMatch(/^Changes to your library are not saved\. Your library could not be saved: .*damaged.* these changes are lost\.$/);
    await expect(finishForUpdate(lib)).rejects.toThrow(/changes to your library are not saved/);
    ask.mockClear();
    here.text = whole;
    expect(await libraryMayClose(lib, ask, () => {})).toBe(true);
    await finishForUpdate(lib);
    expect(ask).not.toHaveBeenCalled();
    expect(ids(here.text)).toEqual(['r-1', 'r-2', 'r-3']);
  });

  it('a place that never answers: closing says it waits, then asks', async () => {
    const { libraryMayClose } = await closing();
    const here = place(whole);
    const lib = new Library(here, 1e6, 1e9);
    await lib.load();
    here.write = () => new Promise<never>(() => {});
    lib.change(add('r-3'));
    const say = vi.fn(), ask = vi.fn(async (_t: string, _m: string) => 0);
    expect(await libraryMayClose(lib, ask, say, 20)).toBe(false);
    expect(say).toHaveBeenCalledTimes(1);
    expect(ask.mock.calls[0][1]).toMatch(/does not answer/);
  });
});

describe('a library that couldn\'t be read is not said to be empty', () => {
  it('Insert ▸ Reference', () => {
    const shown = (...refs: LibReference[]) => {
      document.body.replaceChildren();
      void chooseRefsToInsert([{ name: 'File', refs }, { key: 'library', name: 'My Library', refs: [], problem: PROBLEM }], async () => null, async () => []);
      return document.querySelector('.slide-refs-list')!.textContent!;
    };
    for (const text of [shown(), shown(ref('r-1'))]) {
      expect(text).toContain(PROBLEM);
      expect(text).not.toContain('No references.');
    }
  });

  it('the References box on a slide', () => {
    const box = (library: LibReference[], libraryProblem: string) => {
      document.body.replaceChildren();
      const b = new RefsBox({
        state: () => ({ list: [], ticked: [], cited: new Set(), style: 'acs', format: CITE_PRESETS.acs.format }),
        library: () => library, libraryProblem: () => libraryProblem, tick: () => {}, cite: () => {}, setStyle: () => {}, addFromLibrary: () => {}, addWithZotero: () => {}, look: () => {},
      });
      b.open({ left: 10, top: 300, bottom: 340, width: 200 });
      const list = () => document.querySelector('.refs-box .rfb-list')!.textContent!;
      const before = list();
      const find = document.querySelector<HTMLInputElement>('.refs-box .rb-find')!;
      find.value = 'zzz';
      find.dispatchEvent(new Event('input'));
      const after = list();
      b.close();
      return [before, after];
    };
    expect(box([], PROBLEM)).toEqual([PROBLEM, PROBLEM]);
    expect(box([ref('r-1')], PROBLEM)[1]).toBe('No reference matches.');
    expect(box([], '')[0]).toContain('No references.');
  });

  it('SI Project ▸ From Compound Library, Cite from My Library and Add to Compound Library', async () => {
    const { SiMode } = await import('../src/ui/si-mode');
    const call = (name: string, self: object, arg: unknown) => (SiMode.prototype as unknown as Record<string, (this: object, a: unknown) => Promise<void>>)[name].call(self, arg);
    const lib = new Library(place(cut), 1e6, 1e9);
    await lib.load();
    const flash = vi.fn();
    const self = {
      project: { key: 'Example SI' }, structureIn: async () => ({ molfile: '', smiles: 'CCO', formula: 'C2H6O', mw: 46.07, label: '1', name: 'ethanol' }),
      host: { flash, library: async () => ({ now: lib.now, change: lib.change.bind(lib), problem: lib.problem, unsavedWhy: () => lib.unsavedWhy }) },
    };
    for (const name of ['fromLibrary', 'citeFromLibrary']) {
      const done = call(name, self, name === 'fromLibrary' ? { id: 's-1' } : null);
      await vi.waitFor(() => expect(document.querySelector('.si-pick-list')).toBeTruthy());
      expect(document.querySelector('.si-pick-list')!.textContent).toBe(PROBLEM);
      document.querySelector('dialog')!.close();
      await done;
      document.body.replaceChildren();
    }
    await call('toLibrary', self, [{}]);
    expect(flash.mock.calls[0][0]).toMatch(/1 added.* This is not saved yet\. Your library could not be read: .*damaged/);
  }, 60_000);

  it('NMR ▸ Check Data ▸ From Library', async () => {
    const flash = vi.fn();
    const self = { items: [{ molblock: '' }], checkState: () => ({ text: '' }), host: { flash, savedReports: async () => { throw new Error(PROBLEM); } } };
    await (NmrPanel.prototype as unknown as { fromLibrary(this: object, i: number, d: HTMLElement): Promise<void> }).fromLibrary.call(self, 0, document.body);
    expect(flash.mock.calls.map((c) => c[0])).toEqual([PROBLEM]);
  });
});

describe('a message nobody asked for waits for the one showing', () => {
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const showing = (text: string) => { const box = document.createElement('div'); box.textContent = text; box.className = 'show'; return box; };
  it('and is said once it has gone, or at once when none shows', async () => {
    const { sayWhenClear } = await messages();
    const box = showing('Saved Example.cdxml.'), say = vi.fn();
    sayWhenClear(box, PROBLEM, say);
    // (another message takes its place: still waiting)
    box.textContent = 'Opened Example.cdxml.';
    await settle();
    expect(say).not.toHaveBeenCalled();
    box.classList.remove('show');
    await settle();
    box.classList.add('show');
    box.classList.remove('show');
    await settle();
    expect(say).toHaveBeenCalledTimes(1);
    sayWhenClear(box, PROBLEM, say);
    expect(say).toHaveBeenCalledTimes(2);
  });
  it('and is left out when a message shown meanwhile said it', async () => {
    const { sayWhenClear } = await messages();
    const box = showing('Saved Example.cdxml.'), say = vi.fn();
    sayWhenClear(box, PROBLEM, say);
    box.textContent = `Added 1 compound to your library. This is not saved yet. ${PROBLEM}.`;
    await settle();
    box.classList.remove('show');
    await settle();
    expect(say).not.toHaveBeenCalled();
  });
});

describe('imported tables that can\'t be read', () => {
  const good = { id: 'user-1', title: 'Impurities', about: '', sources: [], columns: [{ key: 'n', label: 'Compound' }, { key: 'h', label: '1H', shift: '1H' }], rows: [{ n: 'Example', h: 2.5 }] };
  const bad = [{ id: 'user-2', title: 'No rows' }, null, { ...good, columns: [null] }];

  it('Check Data says so, and uses the tables that can be read', async () => {
    for (const read of [async () => '[{"id": "us', async () => '{"id": 1}', async () => { throw new Error('locked'); }]) {
      expect(await importedForCheck(read)).toEqual({ json: null, note: expect.stringMatching(/^The tables you imported .* could not be read/) });
    }
    const some = await importedForCheck(async () => JSON.stringify([good, ...bad]));
    expect(JSON.parse(some.json!)).toEqual([good]);
    expect(some.note).toMatch(/^3 of the 4 tables you imported .* could not be read/);
    // (the only one there is)
    expect((await importedForCheck(async () => JSON.stringify([bad[0]]))).note).toBe('The table you imported into the Knowledge Base could not be read, so a peak in it is not named here.');
    for (const read of [undefined, async () => null, async () => ' ', async () => JSON.stringify([good])]) expect((await importedForCheck(read)).note).toBe('');
  });

  it('the note is among what Check Data found', async () => {
    const st = { text: '1H NMR (400 MHz, CDCl3) δ 5.55 (s, 1H).', results: new Map<string, { res: { findings: { text: string }[] } }>() };
    const self = {
      checkState: () => st, shown: new Map([[0, { rows: [], molblock: '', solvent: 'CDCl3' }]]), host: { importedTables: async () => '[{' }, solvent: 'CDCl3', nuc: '1H', nucOf: () => '1H', render: () => {},
    };
    await (NmrPanel.prototype as unknown as { runCheck(this: object, i: number, d: HTMLElement): Promise<void> }).runCheck.call(self, 0, document.body);
    expect(st.results.get('1H')!.res.findings.map((f) => f.text).join(' ')).toMatch(/tables you imported into the Knowledge Base could not be read/);
  });

  it('Knowledge Base: single tables left out are counted, and stay in the file', async () => {
    const flash = vi.fn();
    let kept = JSON.stringify([good, bad[0]]);
    const host = { flash, readImported: async () => kept, writeImported: async (t: string) => { kept = t; }, pickTable: async () => null, copyText: async () => true, openUrl: () => {}, canonical: async () => null } as unknown as KnowledgeBaseHost;
    const kb = new KnowledgeBaseWindow(host);
    await kb.open();
    await vi.waitFor(() => expect(flash.mock.calls.map((c) => String(c[0])).join(' ')).toMatch(/1 of the 2 tables you imported could not be read, so it isn't shown/));
    await (kb as unknown as { saveImported(f: (t: unknown[]) => unknown[]): Promise<boolean> }).saveImported((t) => t);
    expect(JSON.parse(kept)).toEqual([bad[0], good]);
    // (the only one there is)
    kept = JSON.stringify([bad[0]]);
    flash.mockClear();
    document.body.replaceChildren();
    await new KnowledgeBaseWindow(host).open();
    await vi.waitFor(() => expect(flash.mock.calls.map((c) => c[0])).toEqual(['The table you imported could not be read, so it isn\'t shown. It stays in the file.']));
  });
});
