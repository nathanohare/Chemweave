// @vitest-environment jsdom

// AutoSave and Work on a Copy, objects open in their own programs, the library, crystals, R-group tables, Newman projections and the
// Assistant: coordinators #2585. One describe for each line of changes/c-slides-1-2585.md, in its order.

import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const disk = new Map<string, { data: Uint8Array; modified: number }>();
let clock = 1_000_000;
let onWrite: (() => void) | null = null;
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => false,
  invoke: async (cmd: string, args: unknown, opts?: { headers: Record<string, string> }) => {
    const a = args as Record<string, string>;
    const put = (path: string, data: Uint8Array) => { onWrite?.(); disk.set(path, { data, modified: ++clock }); };
    if (cmd === 'write_text_file') { put(a.path, new TextEncoder().encode(a.contents)); return; }
    if (cmd === 'write_binary_file') { put(decodeURIComponent(opts!.headers.path), args as Uint8Array); return; }
    if (cmd === 'path_exists' || cmd === 'path_found') return disk.has(a.path);
    if (cmd === 'file_stamp') { const f = disk.get(a.path); return f ? { modified: f.modified, size: f.data.length } : null; }
    throw new Error('unexpected ' + cmd);
  },
}));

const asked = vi.hoisted(() => ({ n: 0, saves: 0, answers: [] as string[] }));
const mapping = vi.hoisted(() => ({ read: null as null | (() => unknown[]) }));
vi.mock('../src/morph/numbers', async (load) => { const real = await load<Record<string, unknown>>(); return { ...real, readMapping: (...a: unknown[]) => (mapping.read ? mapping.read() : (real.readMapping as (...x: unknown[]) => unknown)(...a)) }; });
vi.mock('../src/io/files', async (load) => ({ ...await load<Record<string, unknown>>(), askSaveChanges: async () => { asked.saves++; return asked.answers.shift() ?? 'cancel'; }, openFileDialog: async () => ({ name: 'p.mapping.json', text: '{}' }), saveFileDialog: async () => { asked.n++; return null; } }));

import { mirrorFileLabels } from '../src/chem/stereo';
import { extractDrawing } from '../src/io/extract-drawing';
import { remapFrames } from '../src/io/remap-refs';
import { Doc, type Arrow, type Bond } from '../src/model';
import { Workspace, type Tab, type WorkspaceHooks } from '../src/workspace';
import * as watch from '../src/ui/watch-object-file';
import * as newman from '../src/design/newman';
import { DocFile } from '../src/document/doc-file';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { formulaOf } from '../src/ui/crystal-dialog';
import { isHeader } from '../src/ui/rgroup-grid';
import { AssistantBar, type AssistantHost } from '../src/ui/assistant-bar';
import { AnimateDialog } from '../src/ui/animate-dialog';
import { plainMeasure } from '../src/chem/reaction';
import { savedMolfile } from '../src/chem/molfile';
import { CompoundLibraryWindow, type CompoundLibraryHost } from '../src/ui/compound-library';
import { emptyLibrary, libraryText, parseLibrary, type LibraryData } from '../src/library/library';
import { blankRef } from '../src/document/references';
import { Library, type LibraryPlace } from '../src/library/library-store';
import { clearRequestLog } from '../src/ai/assistant';

const measure = (t: string, s: number) => t.length * s * 0.5;

function workspace(over: Partial<WorkspaceHooks> = {}) {
  const host = new Doc(), flashes: string[] = [];
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: (m) => flashes.push(m),
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } }, measure,
    sheets: { read: async () => { throw new Error('no sheets here'); }, write: async () => '' },
    documents: { read: async () => { throw new Error('no documents here'); }, write: async () => new Uint8Array() },
    ...over,
  };
  return { host, ws: new Workspace(host, hooks), flashes };
}
const drawing = (n: number) => { const d = new Doc(); d.bulk(() => { for (let i = 0; i < n; i++) d.addAtom(i * 14, 0, 6); }); return new TextEncoder().encode(writeCdxml(d, { name: 'x.cdxml', textMeasure: measure })); };
/** What Work on a Copy does to a tab (keep/keeper.ts workOnCopy). */
const copyOf = (ws: Workspace, t: Tab) => { ws.letGoOfFile(t); t.ref = { kind: 'none' }; t.name = 'd (copy).cdxml'; t.stamp = null; t.dirty = true; };

describe('Work on a Copy while a save is under way', () => {
  beforeEach(() => { disk.clear(); });
  afterEach(() => { onWrite = null; });
  const open = async () => {
    const w = workspace();
    disk.set('/w/d.cdxml', { data: drawing(1), modified: 10 });
    await w.ws.openBytes(drawing(1), 'd.cdxml', { kind: 'path', path: '/w/d.cdxml' });
    w.host.edit('add', () => w.host.addAtom(40, 0, 8));
    w.ws.noteChange();
    return { ...w, tab: w.ws.active };
  };
  it('leaves the file alone when nothing was written yet', async () => {
    const { ws, tab } = await open(), real = ws.encode.bind(ws);
    ws.encode = async (...a: Parameters<typeof real>) => { const r = await real(...a); copyOf(ws, tab); return r; };
    expect(await ws.save(tab)).toBe(false);
    expect(disk.get('/w/d.cdxml')!.modified).toBe(10);
    expect([tab.ref.kind, tab.name, tab.dirty]).toEqual(['none', 'd (copy).cdxml', true]);
  });
  it('keeps the copy a copy when the file was being written, and says so', async () => {
    const { ws, tab, flashes } = await open();
    onWrite = () => copyOf(ws, tab);
    expect(await ws.save(tab)).toBe(false);
    expect([tab.ref.kind, tab.name, tab.dirty]).toEqual(['none', 'd (copy).cdxml', true]);
    expect(flashes.join(' ')).toContain('d.cdxml was already being saved when the copy was made');
  });
});

describe('a Save waiting for its turn when Work on a Copy is chosen', () => {
  it('asks where the copy goes', async () => {
    disk.clear();
    const { ws, host } = workspace();
    disk.set('/w/d.cdxml', { data: drawing(1), modified: 10 });
    await ws.openBytes(drawing(1), 'd.cdxml', { kind: 'path', path: '/w/d.cdxml' });
    host.edit('add', () => host.addAtom(40, 0, 8));
    ws.noteChange();
    const tab = ws.active, before = asked.n;
    onWrite = () => copyOf(ws, tab);
    const [, second] = await Promise.all([ws.save(tab, 'autosaved'), ws.save(tab)]);
    onWrite = null;
    expect([second, asked.n - before, tab.dirty, tab.ref.kind]).toEqual([false, 1, true, 'none']);
  });
});

describe('an embedded object saved in its program as its tab closes', () => {
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const zip = (n: number) => { const b = new Uint8Array(n + 22); b.set([0x50, 0x4b, 3, 4]); b.set([0x50, 0x4b, 5, 6], n); return b; };
  it('is brought into the document before Save Changes is asked, and only for that tab', async () => {
    const mine = {}, other = {}, got: number[] = [];
    let now = 's1';
    const stop = watch.watchObjectFile({ stamp: async () => now, read: async () => new Uint8Array([1, 2]), changed: async (b) => { await settle(); got.push(b.length); }, alive: () => true, owner: () => mine }, 's1');
    await watch.bringInObjectSaves(mine);
    expect(got).toEqual([]);
    now = 's2';
    await watch.bringInObjectSaves(other);
    expect(got).toEqual([]);
    await watch.bringInObjectSaves(mine);
    expect(got).toEqual([2]);
    await watch.bringInObjectSaves();
    expect(got).toEqual([2]);
    stop();
  });
  it('is asked for by closing a tab and by closing the window', async () => {
    const calls: unknown[] = [];
    const { ws } = workspace({ bringIn: async (t?: Tab) => { calls.push(t); } } as Partial<WorkspaceHooks>);
    const tab = ws.newDocument();
    ws.newDrawing();
    expect(tab.document).toBeInstanceOf(DocFile);
    expect(await ws.closeAll()).toBe(true);
    expect(calls).toEqual([undefined]);
    ws.cancelClose();
    expect(await ws.close(tab)).toBe(true);
    expect(calls).toEqual([undefined, tab]);
  });
  it('is asked about when it came in after Don’t Save was chosen for its document', async () => {
    let saves = 0;
    const w = workspace({ bringIn: async () => { if (asked.saves === 1 && !saves++) { tab.document!.edits++; tab.changes++; tab.dirty = true; } } } as Partial<WorkspaceHooks>), tab = w.ws.newDocument();
    tab.name = 'a.docx';
    tab.document!.edits++;
    tab.changes++;
    asked.saves = 0;
    asked.answers = ['discard', 'cancel'];
    expect(await w.ws.closeAll()).toBe(false);
    expect(asked.saves).toBe(2);
  });
  it('leaves the document to a window opened meanwhile', async () => {
    let opened: Tab | null = null;
    const w = workspace({ bringIn: async () => { opened = w.ws.newWindow(first); } } as Partial<WorkspaceHooks>), first = w.ws.newDocument();
    expect(await w.ws.close(first)).toBe(true);
    expect(w.ws.tabs).toContain(opened);
    expect(opened!.windowOf ?? null).toBeNull();
  });
  it('never holds the closing up for good, and takes no text file emptied for a moment', async () => {
    vi.useFakeTimers();
    try {
      const missed = vi.fn(), got: number[] = [];
      const stuck = watch.watchObjectFile({ stamp: async () => 's2', read: async () => new Uint8Array([1]), changed: () => new Promise(() => {}), alive: () => true, missed }, 's1');
      let over = false;
      void watch.bringInObjectSaves().then(() => { over = true; });
      await vi.advanceTimersByTimeAsync(60_000);
      expect([over, missed.mock.calls.length]).toEqual([true, 1]);
      stuck();
      let b = new Uint8Array(0), now = 's2';
      const text = watch.watchObjectFile({ stamp: async () => now, read: async () => b, changed: (x) => { got.push(x.length); }, alive: () => true, emptyOk: true }, 's1');
      void watch.bringInObjectSaves();
      await vi.advanceTimersByTimeAsync(900);
      b = new Uint8Array(5); now = 's3';
      await vi.advanceTimersByTimeAsync(5000);
      expect(got).toEqual([5]);
      text();
    } finally { vi.useRealTimers(); }
  });
  it('is not taken while only part of the file is there', async () => {
    vi.useFakeTimers();
    try {
      const got: number[] = [], whole = zip(200);
      let now = 's1', b = whole.slice(0, 40);
      const stop = watch.watchObjectFile({ stamp: async () => now, read: async () => b, changed: (x) => { got.push(x.length); }, alive: () => true, whole: (x) => watch.wholeObjectFile('t.xlsx', x) }, 's1');
      now = 's2';
      await vi.advanceTimersByTimeAsync(6 * watch.WATCH_EVERY_MS);
      expect(got).toEqual([]);
      b = whole; now = 's3';
      await vi.advanceTimersByTimeAsync(3 * watch.WATCH_EVERY_MS);
      expect(got).toEqual([222]);
      stop();
    } finally { vi.useRealTimers(); }
    expect(watch.wholeObjectFile('t.docx', new Uint8Array(500))).toBe(false);
    // (a workbook with a password is no zip, and a text file can't be told)
    expect(watch.wholeObjectFile('t.xlsx', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0]))).toBe(true);
    expect(watch.wholeObjectFile('t.txt', new Uint8Array([65]))).toBe(true);
  });
  it('is not taken for whole by a workbook inside it, and the last look at a document only half there is not read again', async () => {
    const outer = new Uint8Array([...zip(200), ...new Uint8Array(300)]);
    expect(watch.wholeObjectFile('t.docx', outer)).toBe(false);
    // (nor by an end record that is there while the list it names is not)
    const cut = zip(200);
    cut.set([40, 0, 0, 0, 10, 0, 0, 0], 212);
    expect(watch.wholeObjectFile('t.docx', cut)).toBe(false);
    cut.set([0x50, 0x4b, 1, 2], 10);
    expect(watch.wholeObjectFile('t.docx', cut)).toBe(true);
    vi.useFakeTimers();
    try {
      const read = vi.fn(async () => outer), stop = watch.watchObjectFile({ stamp: async () => 's2', read, changed: () => {}, alive: () => true, whole: (x) => watch.wholeObjectFile('t.docx', x) }, 's1');
      await vi.advanceTimersByTimeAsync(10 * watch.WATCH_EVERY_MS);
      expect(read).toHaveBeenCalledTimes(1);
      stop();
    } finally { vi.useRealTimers(); }
  });
  it('is waited for while its program puts a new file in the old one\'s place, or writes a file that doesn\'t say where it ends', async () => {
    vi.useFakeTimers();
    try {
      const got: number[] = [];
      let now = '', b = new Uint8Array(3);
      const stop = watch.watchObjectFile({ stamp: async () => now, read: async () => b, changed: (x) => { got.push(x.length); }, alive: () => true, steady: watch.WATCH_EVERY_MS }, 's1');
      void watch.bringInObjectSaves();
      await vi.advanceTimersByTimeAsync(700);
      now = 's2';
      await vi.advanceTimersByTimeAsync(700);
      expect(got).toEqual([]);
      b = new Uint8Array(9); now = 's3';
      await vi.advanceTimersByTimeAsync(4000);
      expect(got).toEqual([9]);
      stop();
    } finally { vi.useRealTimers(); }
  });
  it('is said not to be in the document when the file went before it was read, or the document failed to take it', async () => {
    vi.useFakeTimers();
    try {
      const missed = vi.fn();
      let now = 's2';
      const cut = watch.watchObjectFile({ stamp: async () => now, read: async () => new Uint8Array([1]), changed: () => {}, alive: () => true, missed, whole: () => false }, 's1');
      void watch.bringInObjectSaves();
      await vi.advanceTimersByTimeAsync(3000);
      now = '';
      await vi.advanceTimersByTimeAsync(5000);
      expect(missed.mock.calls).toEqual([[true]]);
      cut();
      missed.mockClear();
      let ok = false;
      const got: number[] = [];
      const stop = watch.watchObjectFile({ stamp: async () => 's2', read: async () => new Uint8Array([1, 2]), changed: async (b) => { if (!ok) throw new Error('no room'); got.push(b.length); }, alive: () => true, missed }, 's1');
      await vi.advanceTimersByTimeAsync(4 * watch.WATCH_EVERY_MS);
      expect(missed.mock.calls).toEqual([[false]]);
      // (tried once more as the tab closes)
      ok = true;
      void watch.bringInObjectSaves();
      await vi.advanceTimersByTimeAsync(2000);
      expect([got, missed.mock.calls.length]).toEqual([[2], 1]);
      stop();
    } finally { vi.useRealTimers(); }
  });
  it('is said not to be in the document when the document didn’t take it, or it went half written before the tab closed', async () => {
    vi.useFakeTimers();
    try {
      const missed = vi.fn(), changed = vi.fn(() => false);
      const stop = watch.watchObjectFile({ stamp: async () => 's2', read: async () => new Uint8Array([1, 2]), changed, alive: () => true, missed }, 's1');
      await vi.advanceTimersByTimeAsync(4 * watch.WATCH_EVERY_MS);
      // (why was said by what puts it in)
      expect([changed.mock.calls.length, missed.mock.calls.length]).toEqual([1, 0]);
      void watch.bringInObjectSaves();
      await vi.advanceTimersByTimeAsync(3000);
      expect(missed.mock.calls).toEqual([[true]]);
      stop();
      missed.mockClear();
      let now = 's1';
      const gone = watch.watchObjectFile({ stamp: async () => now, read: async () => new Uint8Array([1]), changed: () => {}, alive: () => true, missed, whole: () => false }, 's1');
      now = 's2';
      await vi.advanceTimersByTimeAsync(3 * watch.WATCH_EVERY_MS);
      now = '';
      await vi.advanceTimersByTimeAsync(2 * watch.WATCH_EVERY_MS);
      void watch.bringInObjectSaves();
      await vi.advanceTimersByTimeAsync(3000);
      expect(missed.mock.calls).toEqual([[true]]);
      gone();
      // (a file that can't be looked at isn't one that is gone)
      missed.mockClear();
      let down = false;
      const share = watch.watchObjectFile({ stamp: async () => { if (down) throw new Error('no answer'); return 's1'; }, read: async () => null, changed: () => {}, alive: () => true, missed }, 's1');
      down = true;
      void watch.bringInObjectSaves();
      await vi.advanceTimersByTimeAsync(3000);
      expect(missed).not.toHaveBeenCalled();
      down = false;
      await vi.advanceTimersByTimeAsync(1000);
      expect(missed).not.toHaveBeenCalled();
      down = true;
      void watch.bringInObjectSaves();
      await vi.advanceTimersByTimeAsync(watch.BRING_IN_MS + 1000);
      expect(missed.mock.calls).toEqual([[true]]);
      share();
      // (and the app hands on what the document said)
      expect(readFileSync('src/main.ts', 'utf8')).toMatch(/const last = lastSave\(changed\);[^]{0,3000}\bchanged: last\.put,/);
    } finally { vi.useRealTimers(); }
  });
  it('is left alone once its document is closed', async () => {
    const changed = vi.fn(), gone = vi.fn();
    watch.watchObjectFile({ stamp: async () => 's2', read: async () => new Uint8Array([1]), changed, alive: () => false, gone }, 's1');
    await watch.bringInObjectSaves();
    // (once the file's last look has answered)
    await vi.waitFor(() => expect(gone).toHaveBeenCalledTimes(1));
    expect(changed).not.toHaveBeenCalled();
  });
  it('goes on being watched in the window that takes the document over', () => {
    const { ws } = workspace(), first = ws.newDocument(), second = ws.newWindow!(first)!;
    void ws.close(first);
    expect(ws.tabs).not.toContain(first);
    expect((ws as unknown as { heirOf(t: Tab): Tab }).heirOf(first)).toBe(second);
  });
});

describe('a label typed over one with bonds at its later letters', () => {
  it('lets go of every bond\'s letter', () => {
    const d = new Doc();
    let a = 0;
    d.edit('Draw', () => { a = d.addAtom(0, 0, 6, { label: 'CF3CO2' }).id; for (let i = 0; i < 4; i++) d.updateBond(d.addBond(a, d.addAtom(20 * i, 20, 6).id)!.id, { beginAttach: i + 1 }); });
    d.edit('Label', () => d.updateAtom(a, { label: 'OTf' }));
    expect([...d.bonds.values()].map((b) => b.beginAttach)).toEqual([undefined, undefined, undefined, undefined]);
  });
});

describe('a loop over an atom\'s bonds that changes them', () => {
  it('meets each of them: a structure mirrored turns the label of every bond', () => {
    const d = new Doc();
    let a = 0;
    d.edit('Draw', () => { a = d.addAtom(0, 0, 6).id; for (let i = 0; i < 4; i++) d.updateBond(d.addBond(a, d.addAtom(20 * i, 20, 6).id)!.id, { stereoLabel: { text: '(R)', fromFile: true } as Bond['stereoLabel'] }); });
    const ids = new Set(d.atoms.keys());
    d.edit('Flip', () => mirrorFileLabels(d, ids, [a], () => true));
    expect([...d.bonds.values()].map((b) => b.stereoLabel?.text)).toEqual(['(S)', '(S)', '(S)', '(S)']);
  });
});

describe('moving the library to a folder with an earlier version of a PDF', () => {
  const place = (text: string | null, files: Record<string, string>) => {
    const has = new Map(Object.entries(files).map(([k, v]) => [k, new TextEncoder().encode(v)]));
    const p = { text, has, read: async () => p.text, write: async (t: string) => { p.text = t; }, readFile: async (n: string) => has.get(n) ?? null, writeFile: async (n: string, b: Uint8Array) => { has.set(n, b); }, removeFile: async () => {}, where: async () => 'memory', filePath: async () => null };
    return p as typeof p & LibraryPlace;
  };
  const first = '%PDF-1.7 one %%EOF\n', later = `${first}two %%EOF\n`;
  const moved = async (there: string) => {
    const refs = [{ ...blankRef('article', 'r-1'), id: 'r-1', title: 'A', pdf: 'a.pdf', added: 1, modified: 5 }];
    const here = place(libraryText({ ...emptyLibrary(), references: refs }), { 'a.pdf': later }), to = place(null, { 'a.pdf': there });
    const lib = new Library(here, 1e6, 1e9);
    await lib.load();
    await lib.moveTo(to);
    const name = parseLibrary(to.text).references[0].pdf!, text = (n: string) => new TextDecoder().decode(to.has.get(n));
    return { there: text('a.pdf'), shown: text(name) };
  };
  it('keeps it, and finishes one that was cut short', async () => {
    // (a PDF with changes added at its end: ISO 32000-1, 7.5.6)
    expect(await moved(first)).toEqual({ there: first, shown: later });
    expect(await moved(later.slice(0, 12))).toEqual({ there: later, shown: later });
  });
  it('and takes the newer one where both references are dated alike', async () => {
    const refs = [{ ...blankRef('article', 'r-1'), id: 'r-1', title: 'A', pdf: 'a.pdf', added: 1, modified: 5 }];
    const text = libraryText({ ...emptyLibrary(), references: refs });
    const here = place(text, { 'a.pdf': later }), to = place(text, { 'a.pdf': first });
    const lib = new Library(here, 1e6, 1e9);
    await lib.load();
    await lib.moveTo(to);
    expect(new TextDecoder().decode(to.has.get(parseLibrary(to.text).references[0].pdf!))).toBe(later);
  });
});

describe('an SD file with two isomers of one SMILES', () => {
  it('gives each its own CAS number, notes and tags', async () => {
    const proto = HTMLDialogElement.prototype as unknown as { showModal?: unknown };
    proto.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    (HTMLElement.prototype as unknown as { scrollIntoView?: unknown }).scrollIntoView ??= () => {};
    const pt = (ligands: number[]) => {
      const d = new Doc();
      d.edit('Draw', () => { const m = d.addAtom(0, 0, 78).id; ligands.forEach((z, i) => d.addBond(m, d.addAtom([-14, 14, 14, -14][i], [-14, -14, 14, 14][i], z).id)); });
      return savedMolfile(d, [...d.atoms.keys()], '').molblock;
    };
    // CAS Registry Numbers of cisplatin and transplatin: CAS Common Chemistry (commonchemistry.cas.org)
    const sd = [[pt([7, 7, 17, 17]), 'cis-1', '15663-27-1'], [pt([7, 17, 7, 17]), 'trans-1', '14913-33-8']]
      .map(([mol, id, cas]) => `${mol.trimEnd()}\n> <ID>\n${id}\n\n> <CAS>\n${cas}\n\n> <Notes>\nnote of ${id}\n\n> <Tags>\n${id}\n\n$$$$\n`).join('');
    let data: LibraryData = emptyLibrary();
    const said: string[] = [];
    const lib = { load: async () => {}, get now() { return data; }, onChange: () => () => {}, change: (f: (l: LibraryData) => LibraryData) => { data = f(data); }, problem: '' } as unknown as Library;
    await new CompoundLibraryWindow(lib, {
      flash: (m: string) => { said.push(m); }, picture: () => null, contains: vi.fn(), fileName: () => '', location: async () => {}, insertsInto: () => 'the drawing',
      pickSdf: async () => ({ name: 'pt.sdf', text: sd }), fromMolfiles: async (m: string[]) => m.map((molfile) => ({ molfile, smiles: 'N[Pt](N)(Cl)Cl', formula: 'Cl2H6N2Pt', mw: 300 })),
    } as unknown as CompoundLibraryHost).open([]);
    [...document.querySelectorAll('dialog.compound-library button')].find((x) => x.textContent === 'Import SD File…')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await vi.waitFor(() => expect(data.compounds.some((c) => c.cas), said.join()).toBe(true), { timeout: 8000 });
    expect(data.compounds.map((c) => [c.label, c.cas, c.notes, c.tags])).toEqual([['cis-1', '15663-27-1', 'note of cis-1', ['cis-1']], ['trans-1', '14913-33-8', 'note of trans-1', ['trans-1']]]);
  }, 20000);
});

describe('a crystal with a site shared by three metals and one shared by two halogens', () => {
  it('has an atom of each in its formula, and says so', () => {
    // no source needed: made-up shares, each site one atom (40/30/30 and 50/50)
    const at = (el: string, occ: number, x: number) => ({ el, occ, label: el, xyz: [x, 0, 0] as const }), notes: string[] = [];
    const f = formulaOf([at('Fe', 0.4, 0), at('Co', 0.3, 0), at('Ni', 0.3, 0), at('Cl', 0.5, 2.3), at('Br', 0.5, 2.3)], notes);
    expect(f).toBe('ClFe');
    expect(notes.join(' ')).toContain('count as one atom each');
    // no source needed: two sites two fifths there come to four fifths of an atom
    const part: string[] = [];
    formulaOf([at('C', 1, 5), at('Fe', 0.2, 0), at('Co', 0.2, 0), at('Cl', 0.2, 2.3), at('Br', 0.2, 2.3)], part);
    expect(part.join(' ')).toContain('count as 1 atom in all');
    // no source needed: two sites two fifths there come to four fifths of an atom, which is one
    expect(formulaOf([at('C', 1, 5), at('C', 1, 7), at('Fe', 0.2, 0), at('Co', 0.2, 0), at('Cl', 0.2, 2.3), at('Br', 0.2, 2.3)])).toBe('C2Fe');
  });
});

describe('an R-group table\'s pasted heading', () => {
  it('may list labels with no number in another order', () => {
    expect(isHeader(['R', 'X'], ['X', 'R'], 1)).toBe(true);
    expect(isHeader(['', 'Ar', 'R'], ['R', 'Ar'], 0)).toBe(true);
    expect(isHeader(['R', 'X', 'Yield'], ['X', 'R'], 1)).toBe(true);
    // (a compound's own groups)
    expect(isHeader(['OMe', 'Cl'], ['X', 'R'], 1)).toBe(false);
    expect(isHeader(['1a', 'R', 'X'], ['X', 'R'], 0)).toBe(false);
    expect(isHeader(['R', 'Cl'], ['X', 'R'], 1)).toBe(false);
    expect(isHeader(['X', 'R', 'OMe'], ['X', 'R'], 0)).toBe(false);
    // (a number and a result that read as labels, outside the groups' columns)
    expect(isHeader(['X', 'Me', 'R'], ['X', 'R'], 0)).toBe(false);
  });
});

describe('a Newman projection saved before its structure\'s last change was drawn', () => {
  it('is drawn again after the file is opened', () => {
    let c1 = 0, c2 = 0, x = 0;
    const fresh = () => {
      const d = new Doc();
      d.edit('Draw', () => { c1 = d.addAtom(100, 100, 6).id; c2 = d.addAtom(114, 100, 6).id; x = d.addAtom(121, 112, 17).id; d.addBond(c1, c2); d.addBond(c2, x); });
      const g = (label: string, angle: number) => ({ label, angle } as newman.NewmanData['front'][number]);
      d.edit('Newman', () => newman.putNewman(d, plainMeasure(d), {
        kind: 'newman', front: [g('H', 0), g('H', 120), g('H', 240)], back: [g('H', 60), g('Cl', 180), g('H', 300)], turn: 0, conformer: 0, source: 'stable', look: structuredClone(newman.NEWMAN_LOOK),
        link: { atoms: [c1, c2, x], front: c1, back: c2, key: newman.structureKey(d, [c1, c2, x]) },
      }, { x: 300, y: 100 }));
      return d;
    };
    const d = fresh();
    const stale = (doc: Doc) => newman.staleNewman(readCdxml(writeCdxml(doc)).doc).length;
    expect(stale(d)).toBe(0);
    d.edit('Element', () => d.updateAtom(x, { z: 35 }));
    expect(stale(d)).toBe(1);
    // (and a copy of it made before then)
    const back = readCdxml(writeCdxml(d)).doc, same = (ids: Iterable<number>) => new Map([...ids].map((id) => [id, id]));
    back.edit('Copy', () => remapFrames(back, { atoms: same(back.atoms.keys()), captions: same(back.captions.keys()), arrows: same(back.arrows.keys()), shapes: same(back.shapes.keys()) } as never));
    expect(newman.staleNewman(back)).toHaveLength(1);
    // (nor is a copy made while it waits taken for drawn: only the one of the changed structure)
    const waits = (doc: Doc) => [...extractDrawing(doc, null).shapes.values()].flatMap((s) => (s.newman?.link ? [s.newman.link.key === ''] : []));
    expect([waits(d), waits(fresh())]).toEqual([[true], [false]]);
    // (and one whose file was open already, saved with only the structure changed)
    const doc = readCdxml(writeCdxml(fresh())).doc, br = [...doc.atoms.values()].find((a) => a.z === 17)!.id;
    doc.edit('Element', () => doc.updateAtom(br, { z: 35 }));
    expect(stale(doc)).toBe(1);
    // (one with something else put inside its frame isn't drawn again by itself, which would take that away; it stays
    // known as out of date, in a copy and in the next file too)
    const f = [...d.shapes.values()].find((s) => s.newman)!;
    d.edit('Note', () => d.addCaption({ x: (f.x1 + f.x2) / 2, y: (f.y1 + f.y2) / 2, runs: [{ text: '1' }] }));
    // (where the file no longer lists what the frame holds, so it takes what lies inside it)
    const again = (from: Doc) => readCdxml(writeCdxml(from)).doc, held = readCdxml(writeCdxml(d).replace(/<objecttag\b[^>]*Name="Chem Illustrator settings"[^>]*\/>/g, '')).doc;
    const all = (o: Doc) => [newman.staleNewman(o).length, newman.heldNewman(o).length];
    expect([all(held), all(again(held)), all(extractDrawing(held, null))]).toEqual([[0, 1], [0, 1], [0, 1]]);
    held.edit('Copy', () => remapFrames(held, { atoms: same(held.atoms.keys()), captions: same(held.captions.keys()), arrows: same(held.arrows.keys()), shapes: same(held.shapes.keys()) } as never));
    expect(all(held)).toEqual([0, 1]);
    // (nor is it when the structure is moved or changed: drawn again by itself, it would take the note away)
    const [on] = [...held.shapes.values()].flatMap((s) => (s.newman?.link ? [s.newman.link.front] : [])), was = structuredClone(held.atoms.get(on)!);
    held.edit('Move', () => held.updateAtom(on, { x: was.x + 3 }));
    expect(newman.refitNewman(held, new Map([['a' + on, was]]))).toEqual([]);
    expect(newman.refitNewman(doc, new Map([['a' + br, { ...doc.atoms.get(br)!, z: 17 }]]))).toHaveLength(1);
  });
});

describe('the Assistant with another tab in front', () => {
  afterEach(() => { vi.unstubAllGlobals(); clearRequestLog(); document.body.replaceChildren(); });
  it('lists what that tab would send before anything is sent', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetch);
    const a = { s: 'CCO' }, b = { s: 'CCN' };
    let tab = a, fails = false;
    const bar = new AssistantBar({
      prefs: () => ({ provider: 'compatible', model: 'm', base: 'http://localhost:11434/v1', localOnly: true, assistant: true }), savePrefs: () => {}, mode: () => 'drawing',
      items: async () => { if (fails) throw new Error('busy'); return [{ id: 'selection', label: `SMILES of ${tab.s}`, text: tab.s, on: true }]; }, apply: async () => '', markStep: () => true, undo: () => {}, position: () => [], openSettings: async () => {},
      area: () => new DOMRect(0, 0, 1000, 700), tab: () => tab,
    } as unknown as AssistantHost);
    await bar.show();
    tab = b;
    const box = bar.el.querySelector('textarea')!, send = () => [...bar.el.querySelectorAll('button')].find((x) => x.textContent === 'Send')!.click();
    box.value = 'What is it?';
    send();
    await vi.waitFor(() => expect(bar.el.textContent).toContain('SMILES of CCN'));
    expect(fetch).not.toHaveBeenCalled();
    expect(box.value).toBe('What is it?');
    send();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    expect(String((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body)).toContain('CCN');
    // (back on the first tab, before it is listed anew: something else may be selected there now)
    tab = a;
    a.s = 'CCS';
    await vi.waitFor(() => expect(box.disabled).toBe(false));
    box.value = 'And now?';
    send();
    await vi.waitFor(() => expect(bar.el.textContent).toContain('SMILES of CCS'));
    await new Promise((r) => setTimeout(r, 20));
    expect(fetch).toHaveBeenCalledTimes(1);
    // (one that couldn't be read when it was listed)
    const c = { s: 'CCF' };
    fails = true;
    tab = c;
    await vi.waitFor(() => expect(box.disabled).toBe(false));
    box.dispatchEvent(new FocusEvent('focus'));
    await bar.show();
    fails = false;
    box.value = 'And this?';
    send();
    await vi.waitFor(() => expect(bar.el.textContent).toContain('SMILES of CCF'));
    await new Promise((r) => setTimeout(r, 20));
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('the Assistant just opened', () => {
  afterEach(() => { vi.unstubAllGlobals(); clearRequestLog(); document.body.replaceChildren(); });
  it('sends nothing before the list of what would be sent is there', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetch);
    let answer: () => void = () => {}, reads = 0;
    const tab = {}, items = [{ id: 'selection', label: 'SMILES of CCO', text: 'CCO', on: true }];
    const bar = new AssistantBar({
      prefs: () => ({ provider: 'compatible', model: 'm', base: 'http://localhost:11434/v1', localOnly: true, assistant: true }), savePrefs: () => {}, mode: () => 'drawing',
      items: () => (reads++ ? Promise.resolve(items) : new Promise((r) => { answer = () => r(items); })), apply: async () => '', markStep: () => true, undo: () => {}, position: () => [], openSettings: async () => {},
      area: () => new DOMRect(0, 0, 1000, 700), tab: () => tab,
    } as unknown as AssistantHost);
    const shown = bar.show();
    const box = bar.el.querySelector('textarea')!, send = () => [...bar.el.querySelectorAll('button')].find((x) => x.textContent === 'Send')!.click();
    await vi.waitFor(() => expect(box.disabled).toBe(false));
    box.value = 'What is it?';
    send();
    await vi.waitFor(() => expect(bar.el.textContent).toContain('SMILES of CCO'));
    await new Promise((r) => setTimeout(r, 20));
    expect(fetch).not.toHaveBeenCalled();
    expect(box.value).toBe('What is it?');
    answer();
    await shown;
    send();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  });
});

describe('Import Pairing with a step that can\'t use the file', () => {
  afterEach(() => { mapping.read = null; });
  it('leaves that step the pairing it had', async () => {
    const doc = new Doc(), mine = { pairs: [[1, 2]] }, bad = { pairs: [[9, 9]] }, good = { pairs: [[3, 4]] }, said: string[] = [];
    const arrows = [0, 50].map((y) => doc.edit('arrow', () => doc.addArrow({ headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5, tail: { x: 0, y }, head: { x: 80, y } } as unknown as Omit<Arrow, 'id'>)).id);
    doc.edit('Pair', () => doc.updateArrow(arrows[0], { morph: mine as never }));
    mapping.read = () => [bad, good];
    const fake = {
      hooks: { doc: () => doc, name: () => 'x.cdxml', setMorph: (arrow: number, m: unknown) => doc.edit('Animation Pairing', () => doc.updateArrow(arrow, { morph: m as never })) },
      plan: { arrows }, steps: [{}, {}] as { error?: string }[], morphs: [mine, undefined] as unknown[],
      rebuild() { this.steps = this.morphs.map((m) => (m === bad ? { error: 'no such atom' } : {})); }, say: (t: string) => { said.push(t); },
    };
    await (AnimateDialog.prototype as unknown as { importMapping(): Promise<void> }).importMapping.call(fake);
    expect(arrows.map((a) => doc.arrows.get(a)!.morph)).toEqual([mine, good]);
    expect(said.at(-1)).toContain('1 step could not use it and kept');
  });
});
