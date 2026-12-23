// @vitest-environment jsdom
//
// App shell lows (batch 1808): the library's file and its Zotero connection, linked SI folders that
// can't be listed for a moment, SI import's Crossref lookup, a workspace listed in a workspace, and
// Save As over a file open in another tab. All files here are made up in the tests.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';

const sys = vi.hoisted(() => ({ disk: new Map<string, Uint8Array>(), errors: [] as string[], saveTo: null as string | null, picked: null as unknown, wrote: [] as string[], fail: '' }));
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => false,
  invoke: async (cmd: string, args: unknown) => {
    const a = args as Record<string, string>;
    if (cmd === 'read_binary_file') {
      const b = sys.disk.get(a.path);
      if (!b) throw new Error('not found');
      return b.slice().buffer;
    }
    throw new Error('unexpected ' + cmd);
  },
}));
vi.mock('../src/io/files', async (orig) => ({
  ...(await orig<typeof import('../src/io/files')>()),
  saveFileDialog: async () => (sys.picked ? { name: 'a.cdxml', ref: { kind: 'handle', handle: sys.picked } } : sys.saveTo ? { name: sys.saveTo.split('/').pop()!, ref: { kind: 'path', path: sys.saveTo } } : null),
  showError: async (m: string) => { sys.errors.push(m); },
  writeFile: async (ref: { path?: string }, name: string) => { if (sys.fail) throw new Error(sys.fail); sys.wrote.push(ref.path ?? name); },
  stampOf: async () => ({ modified: 1, size: 1 }),
}));

import { newDocument } from '../src/document/document';
import { writeCdxml } from '../src/io/cdxml-write';
import { workspaceText } from '../src/io/workspace-file';
import * as online from '../src/library/online';
import * as lib from '../src/library/library';
import { Library, placeOnceChosen, type LibraryPlace } from '../src/library/library-store';
import { Doc } from '../src/model';
import * as marks from '../src/si/folder-marks';
import { libraryHolder, type LibraryRefsHost } from '../src/ui/library-refs';
import * as wait from '../src/ui/message-wait';
import { Workspace, type WorkspaceHooks } from '../src/workspace';

const { applyZotero } = online;
const { emptyLibrary, libraryText, libraryTextProblem, mergeLibraries, parseLibrary } = lib;

const main = readFileSync(join(__dirname, '../src/main.ts'), 'utf8');
function body(start: string): string {
  const at = main.indexOf(start);
  expect(at, start).toBeGreaterThan(-1);
  return main.slice(at, main.indexOf('\n}\n', at) + 2);
}
const run = <T>(src: string, deps: Record<string, unknown>): T =>
  new Function(...Object.keys(deps), `return (${ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText.trim().replace(/;$/, '')});`)(...Object.values(deps)) as T;

afterEach(() => { document.body.replaceChildren(); });

/** A library place in memory; `fail`: its writes fail with this. */
function memPlace(text: string | null): LibraryPlace & { text: string | null; fail: string } {
  const p = {
    text, fail: '',
    read: async () => p.text,
    write: async (t: string) => { if (p.fail) throw new Error(p.fail); p.text = t; },
    readFile: async () => null, writeFile: async () => {}, removeFile: async () => {}, where: async () => 'memory', filePath: async () => null,
  };
  return p;
}

describe('Zotero collections of two libraries with one key', () => {
  const link = (library: string): online.ZoteroLink => ({ library, key: 'k', version: 0 });
  const got = (name: string, item: string) => ({
    collections: [{ key: 'AAA', data: { name } }, { key: 'BBB', data: { name: `${name} inside`, parentCollection: 'AAA' } }],
    items: [{ key: item, version: 3, data: { itemType: 'journalArticle', title: `A paper of ${name}`, collections: ['BBB'] } }],
  });
  it('stay two collections, each with its own references, however often either is synced', () => {
    let l = applyZotero(emptyLibrary(), got('First', 'I1'), link('users/1'), 10, null).lib;
    l = applyZotero(l, got('Second', 'I2'), link('groups/2'), 20, 'users/1').lib;
    l = applyZotero(l, got('First', 'I1'), link('users/1'), 30, 'groups/2').lib;
    l = applyZotero(l, got('Second', 'I2'), link('groups/2'), 40, 'users/1').lib;
    const named = (n: string) => l.collections.filter((c) => c.name === n);
    for (const [n, owner] of [['First', 'users/1'], ['Second', 'groups/2']]) {
      expect(named(n)).toHaveLength(1);
      expect(named(n)[0].zotero).toBe(owner);
      expect(named(`${n} inside`)[0].parent).toBe(named(n)[0].id);
      expect(l.references.find((r) => r.title === `A paper of ${n}`)?.collections).toEqual([named(`${n} inside`)[0].id]);
    }
    expect(new Set(l.collections.map((c) => c.id)).size).toBe(4);
    // (one library's stay when the other's are gone from Zotero)
    const gone = applyZotero(l, { collections: [], items: [] }, link('groups/2'), 50, 'users/1').lib;
    expect(gone.collections.map((c) => c.name).sort()).toEqual(['First', 'First inside']);
  });
});

describe('the Zotero connection kept on this computer', () => {
  it('is none only when none is kept: a damaged one says so', () => {
    expect(online.parseZoteroLink(null)).toBeNull();
    expect(online.parseZoteroLink('null')).toBeNull();
    expect(online.parseZoteroLink('{"library":"users/1","key":"k","version":4}')).toEqual({ library: 'users/1', key: 'k', version: 4 });
    for (const bad of ['', '{"library":"us', '7', '[]', '"x"', '{}', '{"library":1,"key":"k"}']) expect(() => online.parseZoteroLink(bad), bad).toThrow(online.DamagedZoteroLinkError);
  });

  const sync = async (read: () => Promise<online.ZoteroLink | null>): Promise<{ said: string[]; dialog: HTMLDialogElement | null }> => {
    // (jsdom has no modal windows)
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    const said: string[] = [];
    const host = { files: () => [], zotero: { read, write: async () => {} } } as unknown as LibraryRefsHost;
    const holder = libraryHolder(new Library(memPlace(null)), host);
    const panel = holder.panel!({ picked: () => [], refresh: () => {}, flash: (m: string) => said.push(m) } as never);
    document.body.append(panel.el);
    [...panel.el.querySelectorAll('button')].find((b) => /Zotero/.test(b.textContent!))!.click();
    await new Promise((r) => setTimeout(r, 0));
    return { said, dialog: document.querySelector('dialog') };
  };
  it('that can’t be read just now is said, and Sync with Zotero doesn’t open as if there were none', async () => {
    const { said, dialog } = await sync(async () => { throw new Error('the file is locked'); });
    expect(said.join()).toMatch(/could not be read \(the file is locked\)/);
    expect(dialog).toBeNull();
  });
  it('that is damaged can be made again, saying why the window is empty', async () => {
    const { said, dialog } = await sync(async () => online.parseZoteroLink('{"libr'));
    expect(said).toEqual([expect.stringMatching(/is damaged, so enter your library and API key again/)]);
    expect(dialog!.textContent).toMatch(/API key/);
  });
});

describe('the library’s file', () => {
  const whole = { id: 'c-1', smiles: 'CCO', name: 'Ethanol', modified: 5, added: 5 };
  const broken = { id: 'c-2', name: 'No structure', notes: 'typed by hand' };
  const file = JSON.stringify({ version: 1, references: ['not a reference'], compounds: [whole, broken, null], collections: [{ id: 'k-1' }], deleted: {} });

  it('keeps items that can’t be read, through a save and a merge, and says how many there are', async () => {
    const back = JSON.parse(libraryText(parseLibrary(file))) as Record<string, unknown[]>;
    expect(back.compounds).toEqual([expect.objectContaining({ id: 'c-1' }), broken, null]);
    expect(back.references).toEqual(['not a reference']);
    expect(back.collections).toEqual([{ id: 'k-1' }]);
    expect('unread' in back).toBe(false);
    // (each once, whichever copy has it)
    const both = mergeLibraries(parseLibrary(file), parseLibrary(file));
    expect(libraryText(both)).toBe(libraryText(parseLibrary(file)));
    expect(lib.unreadNote(both)).toMatch(/^4 items in your library/);
    expect(lib.unreadNote(emptyLibrary())).toBe('');

    const place = memPlace(file);
    const open = new Library(place, 60_000);
    await open.load();
    expect(open.now.compounds.map((c) => c.id)).toEqual(['c-1']);
    open.change((l) => ({ ...l, compounds: l.compounds.map((c) => ({ ...c, notes: 'changed', modified: 9 })) }));
    await open.flush();
    expect(open.problem).toBe('');
    const saved = JSON.parse(place.text!) as { compounds: unknown[] };
    expect(saved.compounds).toEqual([expect.objectContaining({ notes: 'changed' }), broken, null]);
  });

  it('lets go of an item that can’t be read once it is put right, changed or deleted elsewhere', () => {
    const mine = parseLibrary(file);
    const there = (compounds: unknown[], deleted = {}) => parseLibrary(JSON.stringify({ version: 1, references: [], compounds, collections: [], deleted }));
    const after = (l: lib.LibraryData) => (JSON.parse(libraryText(mergeLibraries(l, mine))) as { compounds: { id: string }[] }).compounds.filter((c) => c?.id === 'c-2');
    // put right
    expect(after(there([{ ...whole, id: 'c-2' }]))).toEqual([expect.objectContaining({ id: 'c-2', smiles: 'CCO' })]);
    // changed, and still not readable: as the file has it
    expect(after(there([{ ...broken, name: 'Renamed' }]))).toEqual([{ ...broken, name: 'Renamed' }]);
    // deleted
    expect(after(there([], { 'c-2': 99 }))).toEqual([]);
    // (one that can be read, but is older than what can't be: both stay)
    const newer = { ...broken, modified: 200 };
    expect((JSON.parse(libraryText(mergeLibraries(there([newer]), there([{ ...whole, id: 'c-2' }])))) as { compounds: unknown[] }).compounds).toEqual([expect.objectContaining({ smiles: 'CCO' }), newer]);
    // (untouched there: it stays)
    expect(after(there([broken]))).toEqual([broken]);
  });
  it('is not one when it holds none of a library’s lists', () => {
    for (const other of ['{}', '{"version":1}', '{"version":1,"lockfileVersion":3,"packages":{}}', '{"name":"x"}', '{"version":1,"deleted":{}}']) expect(libraryTextProblem(other), other).toMatch(/not a library/);
    for (const own of [libraryText(emptyLibrary()), '{"compounds":[]}']) expect(libraryTextProblem(own), own).toBeNull();
  });
});

describe('a library save that fails after “Added …” was said', () => {
  const start = async (fail: string) => {
    const box = document.createElement('div');
    box.className = 'show';
    box.textContent = 'Added 1 compound to your library.';
    document.body.append(box);
    const place = memPlace(null);
    const open = new Library(place, 60_000, 60_000);
    await open.load();
    place.fail = fail;
    open.change((l) => ({ ...l, deleted: { x: 1 } }));
    const said: string[] = [];
    await wait.sayIfNotSaved(open, box, (t) => said.push(t));
    return { box, said };
  };
  it('is said once that message has gone', async () => {
    const { box, said } = await start('the drive is full');
    expect(said).toEqual([]);
    box.classList.remove('show');
    await new Promise((r) => setTimeout(r, 0));
    expect(said).toEqual([expect.stringMatching(/not saved yet\. .*the drive is full\.$/)]);
  });
  it('says nothing when it is saved', async () => {
    const { box, said } = await start('');
    box.classList.remove('show');
    await new Promise((r) => setTimeout(r, 0));
    expect(said).toEqual([]);
  });
});

describe('Library Location ▸ Keep it', () => {
  const offered = async (place: Partial<LibraryPlace>, folder: string | null): Promise<string> => {
    let value = '';
    await run<() => Promise<void>>(body('async function libraryLocation('), {
      useLibrary: async () => ({ isBlank: async () => false, place: { where: async () => '', ...place } }),
      isTauri: () => true, readPlaceChoice: async () => ({ folder }), keepStore: () => ({}), DamagedPlaceError: class extends Error {}, LIBRARY_FILE: 'Library.json',
      ask: async (_t: string, f: { value: string }[]) => { value = f[0].value; return null; },
    })();
    return value;
  };
  it('offers where the library is, not a folder the setting still names', async () => {
    // (moved to this computer, and the setting could not be written)
    expect(await offered({}, '/shared/lab')).toBe('here');
    expect(await offered({ folder: '/shared/lab' }, '/shared/lab')).toBe('folder');
    expect(await offered({}, null)).toBe('here');
    // (the setting couldn't be read at the start: it says where the library is once it can)
    expect(placeOnceChosen({} as never).unsure).toBe(true);
    expect(await offered({ unsure: true }, '/shared/lab')).toBe('folder');
  });
});

describe('a linked SI project with a folder that can’t be listed for a moment', () => {
  const was = ['a.txt|1|5', 'sections/a/content.txt|1|5', 'sections/a/x/t.json|1|5', 'sections/ab/content.txt|1|5'];
  it('is as it was, and what changes in the folder meanwhile is seen once it can be listed', () => {
    const known = marks.knownMarks(was, ['a.txt|1|5', 'sections/a/|unread', 'sections/ab/content.txt|1|5']);
    expect(known).toEqual(was);
    expect(marks.knownMarks(known, was)).toEqual(was);
    const changed = was.map((l) => l.replace('t.json|1|5', 't.json|1|6'));
    expect(marks.knownMarks(known, changed)).not.toEqual(known);
  });
  it('and so for a file that can’t be read, and the project’s whole folder', () => {
    expect(marks.knownMarks(was, was.map((l) => l.replace('a.txt|1|5', 'a.txt|1|unread')))).toEqual(was);
    expect(marks.knownMarks(was, ['/|unread'])).toEqual(was);
    // (another folder's change is still one)
    expect(marks.knownMarks(was, ['a.txt|1|6', 'sections/a/|unread', 'sections/ab/content.txt|1|5'])).not.toEqual(was);
    // (nothing known from before)
    expect(marks.knownMarks(['a.txt|1|5'], ['a.txt|1|5', 'b.txt|1|unread'])).toEqual(['a.txt|1|5', 'b.txt|1|unread']);
    // (a folder that was empty, so that nothing is known of it)
    expect(marks.knownMarks(was, [...was, 'sections/empty/|unread'])).toEqual(was);
  });
  it('is not compiled again', async () => {
    const old = {}, fresh = {};
    const signed = (files: string[]) => Promise.resolve(JSON.stringify(['Title', {}, [], [], [], [files, 'a molfile']]));
    const sigs = new Map<object, Promise<string>>([[old, signed(was)], [fresh, signed(['a.txt|1|5', 'sections/a/|unread', 'sections/ab/content.txt|1|5'])]]);
    const bumped = vi.fn(), siSignature = (p: object) => sigs.get(p);
    const keepKnownFiles = run<(p: object, old: object) => Promise<void>>(body('async function keepKnownFiles(').replaceAll("import('./si/folder-marks')", 'Promise.resolve(folderMarksModule)'), {
      siSignature, siSignatures: sigs, folderMarksModule: marks,
    });
    const again = run<(path: string, always: boolean) => Promise<boolean>>(body('function rereadLinkedSi('), {
      ws: { tabs: [] }, samePath: () => false, siLinked: new Map([['/si', old]]), siRereading: new Map(), siLinkedCopies: new Map(), siProjectAt: async () => fresh,
      siSignature, keepKnownFiles, siBump: bumped,
    });
    expect(await again('/si', false)).toBe(false);
    expect(bumped).not.toHaveBeenCalled();
    // (kept as known, for the next check)
    expect(await sigs.get(fresh)).toBe(await sigs.get(old));
  });
});

describe('Save As of a web SI project that became read-only while open', () => {
  it('counts the copy as saved, so closing doesn’t ask again', async () => {
    const p = { readOnly: true, stoppedSaving: true }, tab = { si: p, name: 'Example.chemsi' };
    const st = { ref: { kind: 'none' }, counter: { saved: 0, changes: 3, get dirty() { return this.saved !== this.changes; } }, folder: { files: new Map() }, saving: null, autoPaused: true, name: 'Example.chemsi', recoveryId: 'r' };
    const removed: string[] = [];
    const said: string[] = [], wrote = vi.fn(async () => {});
    const save = run<(tab: unknown, how: string, as: boolean) => Promise<boolean>>(body('async function saveSiWeb('), {
      siWebStates: new Map([[p, st]]), flash: (m: string) => said.push(m), siWebSaveName: () => st.name, canSaveBack: () => true, CHEMSI: { extension: 'chemsi' },
      saveFileDialog: async () => ({ name: 'Copy.chemsi', ref: { kind: 'none' } }), siMode: { saved: async () => {} }, packWeb: async () => new Uint8Array(1), writeFile: wrote,
      ws: { noteChange: () => {} }, renderTabs: () => {}, updateTitle: () => {}, siWebKept: async () => ({ remove: async (k: string) => { removed.push(k); } }),
    });
    expect(await save(tab, 'saved', true)).toBe(true);
    expect(wrote).toHaveBeenCalledTimes(1);
    expect(said.join()).toMatch(/Saved a copy as Copy\.chemsi/);
    expect(st.counter.dirty).toBe(false);
    // (and nothing is left to recover)
    await Promise.resolve();
    expect(removed).toEqual(['si-recovery/r']);
    // (the tab stays the project it was)
    expect(st.name).toBe('Example.chemsi');
  });
  it('and so in the desktop app', async () => {
    const p = { readOnly: true, stoppedSaving: true, file: '/w/Example.chemsi' }, tab = { si: p, name: 'Example.chemsi' };
    const st = { counter: { saved: 0, changes: 3 } };
    const as = run<(tab: unknown) => Promise<boolean>>(body('async function saveSiFileAs(').replaceAll(/import\('[^']*'\)/g, 'Promise.resolve({ SI_FILE_EXT: "chemsi" })'), {
      siFileStates: new Map([[p, st]]), siWebStates: new Map(), CHEMSI: {}, saveFileDialog: async () => ({ name: 'Copy.chemsi', ref: { kind: 'path', path: '/w/Copy.chemsi' } }), siTarget: async (f: string) => f,
      saveSiFile: async () => { st.counter.saved = st.counter.changes; return true; }, rememberFile: () => {}, flash: () => {}, baseName: (f: string) => f,
    });
    expect(await as(tab)).toBe(true);
    expect(st.counter.saved).toBe(3);
  });
});

describe('Import SI ▸ Look Up DOIs on Crossref', () => {
  it('a DOI changed while its lookup fails doesn’t get the old one’s error, and one taken out is not asked for', async () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    const I = await import('../src/si/si-import');
    const { askImport } = await import('../src/ui/si-import-dialog');
    const asked: string[] = [];
    let fail!: () => void;
    vi.stubGlobal('fetch', (url: string) => { asked.push(decodeURIComponent(String(url))); return new Promise((ok) => { fail = () => ok({ ok: false, status: 404, json: async () => ({}), text: async () => '' }); }); });
    try {
      const plan = I.analyse([]);
      const reference = (n: string) => ({ number: n, text: `Entry ${n}`, keep: true, looked_up: '', ref: { id: `r-${n}`, type: 'article', authors: [], title: '', doi: `10.1000/example.${n}` } });
      (plan as unknown as { references: unknown[] }).references = [reference('1'), reference('2')];
      void askImport(plan, { paras: [], notes: [] } as never, { pictureOf: () => null, analyze: async () => null, sections: () => [] } as never);
      [...document.querySelectorAll<HTMLElement>('dialog .si-imp-row, dialog [role=option], dialog button, dialog li')].find((e) => /^References/.test(e.textContent!.trim()))!.click();
      const dois = () => [...document.querySelectorAll<HTMLInputElement>('.si-imp-refs input')].filter((i) => i.value.startsWith('10.1000/') || i.dataset.was);
      const [one, two] = dois();
      [...document.querySelectorAll('button')].find((b) => /DOIs on Crossref/.test(b.textContent!))!.click();
      const type = (i: HTMLInputElement, v: string) => { i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); };
      type(one, '10.1000/other');
      type(two, '');
      fail();
      await new Promise((r) => setTimeout(r, 20));
      expect(asked).toHaveLength(1);
      const refs = (plan as unknown as { references: { looked_up: string }[] }).references;
      expect(refs.map((r) => r.looked_up)).toEqual(['', '']);
      expect(document.querySelector('.si-imp-refs')!.innerHTML).not.toContain('Crossref:');
      expect(document.querySelector('.si-imp-refs')!.textContent).not.toMatch(/could not be/);
    } finally { vi.unstubAllGlobals(); }
  });
});

const measure = (t: string, s: number) => t.length * s * 0.5;
const enc = (t: string) => new TextEncoder().encode(t);
function workspace() {
  const flashes: string[] = [], entered: string[] = [];
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: (t) => entered.push(t.name), changed: () => {}, flash: (m) => flashes.push(m),
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure,
    sheets: { read: async () => { throw new Error('no sheets here'); }, write: async () => '' },
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array() },
  };
  return { ws: new Workspace(new Doc(), hooks), flashes, entered };
}
function drawing(name: string): void {
  const d = new Doc();
  d.bulk(() => { const a = d.addAtom(0, 0, 6), b = d.addAtom(14, 8, 8); d.addBond(a.id, b.id, 1); });
  sys.disk.set(`/w/${name}`, enc(writeCdxml(d, { name, textMeasure: measure })));
}
const open = (ws: Workspace, name: string) => ws.openBytes(sys.disk.get(`/w/${name}`)!, name, { kind: 'path', path: `/w/${name}` });

describe('Open Workspace on one that lists another', () => {
  const setUp = (outerActive: number) => {
    sys.disk.clear();
    for (const n of ['a.cdxml', 'b.cdxml', 'c.cdxml']) drawing(n);
    sys.disk.set('/w/In.ciworkspace', enc(workspaceText({ tabs: [{ file: 'b.cdxml' }, { file: 'c.cdxml' }], active: 1 })));
    sys.disk.set('/w/Out.ciworkspace', enc(workspaceText({ tabs: [{ file: 'a.cdxml' }, { file: 'In.ciworkspace' }], active: outerActive })));
  };
  it('shows only the outer one’s own tab, never the inner one’s first', async () => {
    setUp(0);
    const { ws, entered } = workspace();
    await open(ws, 'Out.ciworkspace');
    expect(ws.tabs.map((t) => t.name)).toEqual(['a.cdxml', 'b.cdxml', 'c.cdxml']);
    expect(ws.active.name).toBe('a.cdxml');
    expect(entered).not.toContain('c.cdxml');
  });
  it('shows the inner one’s tab when that is what the outer one was showing, or has no files of its own', async () => {
    setUp(1);
    const { ws } = workspace();
    await open(ws, 'Out.ciworkspace');
    expect(ws.active.name).toBe('c.cdxml');
    sys.disk.set('/w/Out.ciworkspace', enc(workspaceText({ tabs: [{ file: 'In.ciworkspace' }], active: 0 })));
    const other = workspace();
    await open(other.ws, 'Out.ciworkspace');
    expect(other.ws.tabs.map((t) => t.name)).toEqual(['b.cdxml', 'c.cdxml']);
    expect(other.ws.active.name).toBe('c.cdxml');
    // (nothing left over for a workspace opened next)
    sys.disk.set('/w/Next.ciworkspace', enc(workspaceText({ tabs: [{ file: 'a.cdxml' }], active: 0 })));
    await open(other.ws, 'Next.ciworkspace');
    expect(other.ws.active.name).toBe('a.cdxml');
  });
});

describe('two workspaces opened at once', () => {
  it('each bring their own tab to the front', async () => {
    sys.disk.clear();
    for (const n of ['a.cdxml', 'b.cdxml', 'c.cdxml']) drawing(n);
    sys.disk.set('/w/One.ciworkspace', enc(workspaceText({ tabs: [{ file: 'a.cdxml' }], active: 0 })));
    sys.disk.set('/w/Two.ciworkspace', enc(workspaceText({ tabs: [{ file: 'b.cdxml' }, { file: 'c.cdxml' }], active: 1 })));
    const { ws, entered } = workspace();
    await Promise.all([open(ws, 'One.ciworkspace'), open(ws, 'Two.ciworkspace')]);
    expect(entered).toEqual(expect.arrayContaining(['a.cdxml', 'c.cdxml']));
    expect(ws.active.name).toBe('c.cdxml');
  });
});

describe('Save As in a browser onto a file open in another tab', () => {
  // (the browser's Save window empties the file chosen, so it can't be refused: https://wicg.github.io/file-system-access/#api-showsavefilepicker, step 8)
  const handle = () => ({ name: 'a.cdxml', of: 'a', isSameEntry: async (o: { of?: string }) => o.of === 'a' });
  const setUp = async (first: (ws: Workspace) => Promise<unknown> = (ws) => ws.openBytes(sys.disk.get('/w/a.cdxml')!, 'a.cdxml', { kind: 'handle', handle: handle() } as never)) => {
    sys.disk.clear();
    for (const n of ['a.cdxml', 'b.cdxml']) drawing(n);
    const made = workspace();
    await first(made.ws);
    const a = made.ws.active;
    await open(made.ws, 'b.cdxml');
    sys.errors = []; sys.wrote = [];
    sys.picked = handle();
    return { ...made, a };
  };
  afterEach(() => { sys.picked = null; sys.fail = ''; });
  it('saves it, and the other tab is kept as an unsaved file, saying so', async () => {
    const { ws, a, flashes } = await setUp();
    expect(await ws.saveAs(ws.active)).toBe(true);
    expect(sys.wrote).toEqual(['a.cdxml']);
    expect(ws.active.dirty).toBe(false);
    expect(ws.tabs).toContain(a);
    expect(a.ref).toEqual({ kind: 'none' });
    ws.noteChange(a);
    expect(a.dirty).toBe(true);
    expect(flashes.join()).toMatch(/Another tab had a\.cdxml open and is unsaved now/);
    // (and AutoSave has nowhere to write it)
    expect(ws.canAutoSave(a)).toBe(false);
  });
  it('keeps a document unsaved too, however often its changes are counted, and when the save fails', async () => {
    const { ws, a } = await setUp((w) => w.openBytes(enc('PK\u0003\u0004'), 'a.docx', { kind: 'handle', handle: handle() } as never));
    expect(a.mode).toBe('document');
    expect(a.dirty).toBe(false);
    sys.fail = 'no room';
    expect(await ws.saveAs(ws.active)).toBe(false);
    ws.noteChange(a);
    expect(a.dirty).toBe(true);
    expect(a.ref).toEqual({ kind: 'none' });
  });
  it('leaves alone a tab whose own Save As moves it to another file first', async () => {
    const { ws, a } = await setUp();
    const moving = Promise.resolve().then(() => { a.ref = { kind: 'path', path: '/w/moved.cdxml' }; });
    (ws as unknown as { writing: Map<unknown, Promise<unknown>> }).writing.set(a, moving);
    void moving.then(() => (ws as unknown as { writing: Map<unknown, unknown> }).writing.delete(a));
    expect(await ws.saveAs(ws.active)).toBe(true);
    expect(a.ref).toEqual({ kind: 'path', path: '/w/moved.cdxml' });
    expect(a.dirty).toBe(false);
  });
  it('and so for an SI project, saved over another tab’s file or having its own replaced', async () => {
    const p = { readOnly: false }, tab = { si: p, name: 'Example.chemsi' };
    const st = { ref: { kind: 'none' } as unknown, stamp: null as unknown, counter: { saved: 0, changes: 3, get dirty() { return this.saved !== this.changes; } }, folder: { files: new Map() }, saving: null, name: 'Example.chemsi', recoveryId: 'r' };
    const said: string[] = [], released: unknown[] = [];
    const save = run<(tab: unknown, how: string, as: boolean) => Promise<boolean>>(body('async function saveSiWeb('), {
      siWebStates: new Map([[p, st]]), flash: (m: string) => said.push(m), siWebSaveName: () => st.name, canSaveBack: () => true, canKeepHandles: () => false, CHEMSI: { extension: 'chemsi' },
      saveFileDialog: async () => ({ name: 'Other.chemsi', ref: { kind: 'handle', handle: 'h' } }), siMode: { saved: async () => {} }, packWeb: async () => new Uint8Array(1), writeFile: async () => {}, stampOf: async () => null,
      ws: { noteChange: () => {}, releaseHandle: async (...a: unknown[]) => { released.push(a); return ['The other tab is unsaved now.']; } }, renderTabs: () => {}, updateTitle: () => {}, siWebKept: async () => ({ remove: async () => {} }),
    });
    expect(await save(tab, 'saved', true)).toBe(true);
    // (whatever kind of tab has it, this one apart)
    expect(released).toEqual([['h', 'Other.chemsi', tab]]);
    expect(said).toEqual(['Saved Other.chemsi. The other tab is unsaved now.']);
    // its own replaced: no file, and all of it unsaved, though it was open read-only
    const from = main.indexOf('    released: (t) => {'), release = main.slice(from, main.indexOf('\n    },\n', from) + 6).replace('released: ', '');
    p.readOnly = true;
    run<(t: unknown) => void>(release, { siWebStates: new Map([[p, st]]) })(tab);
    expect(st.ref).toEqual({ kind: 'none' });
    expect(st.counter.dirty).toBe(true);
    expect(p).toMatchObject({ readOnly: true, stoppedSaving: true });
  });
});

describe('Save As onto a file open in another tab', () => {
  it('is refused, saying so; onto the tab’s own file or a free name it saves', async () => {
    sys.disk.clear();
    for (const n of ['a.cdxml', 'b.cdxml']) drawing(n);
    const { ws } = workspace();
    await open(ws, 'a.cdxml');
    await open(ws, 'b.cdxml');
    sys.errors = []; sys.wrote = [];
    sys.saveTo = '/w/a.cdxml';
    expect(await ws.saveAs(ws.active)).toBe(false);
    expect(sys.errors).toEqual([expect.stringMatching(/a\.cdxml is open in another tab/)]);
    expect(sys.wrote).toEqual([]);
    expect(ws.active.ref).toEqual({ kind: 'path', path: '/w/b.cdxml' });
    for (const to of ['/w/b.cdxml', '/w/new.cdxml']) { sys.saveTo = to; expect(await ws.saveAs(ws.active)).toBe(true); }
    expect(sys.wrote).toEqual(['/w/b.cdxml', '/w/new.cdxml']);
    expect(sys.errors).toHaveLength(1);
  });
});
