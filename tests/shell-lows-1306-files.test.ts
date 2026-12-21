// @vitest-environment jsdom
//
// App shell, desktop and settings lows (batch 1306): what a document linked to an SI project sees
// change, a PDF attached while the library moves, the structure reader closed while it starts, xtb
// runs nobody waits for, cells pasted from another window, and the sample torsion chart. The
// folders, library, clipboard and worker here are built in the test.

import { afterEach, describe, expect, it, vi } from 'vitest';

const app = vi.hoisted(() => ({ files: new Map<string, (v: ArrayBuffer) => void>() }));
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: (cmd: string, a: { name?: string }) => {
    if (cmd === 'recognise_native_ready') return Promise.reject(new Error('not here'));
    if (cmd === 'pack_read') return new Promise<ArrayBuffer>((ok) => { app.files.set(a.name!, ok); });
    return Promise.reject(new Error('unexpected ' + cmd));
  },
}));

import { MemoryFolder } from '../src/si/folder';
import { blankRef } from '../src/document/references';
import { emptyLibrary, libraryText, type LibReference } from '../src/library/library';
import { Library, type LibraryPlace } from '../src/library/library-store';
import { LocalReader } from '../src/recognise/reader';
import { Doc } from '../src/model';
import { Workbook } from '../src/sheet/workbook';
import { DocumentMode } from '../src/ui/doc-mode';
import { ownClipText, reviveBlock } from '../src/ui/sheet-mode';
import type { Profile } from '../src/chem/torsion-profile';

/** A module new in this batch, read inside its test so the file loads on the code before it. */
const fresh = async <T,>(at: string): Promise<T> => await import(/* @vite-ignore */ at) as T;
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('A document linked to an SI project ▸ what counts as a change to the project', () => {
  it('a section’s text, a table and a spectrum’s PDF do; the Trash and hidden files don’t', async () => {
    const { folderMarks } = await fresh<typeof import('../src/si/folder-marks')>('../src/si/folder-marks');
    const f = new MemoryFolder('Example');
    const put = (path: string, text: string) => { f.files.set(path, new TextEncoder().encode(text)); };
    put('project.json', '{}');
    put('sections/s1_text/content.txt', 'One.');
    const marks = async () => JSON.stringify(await folderMarks(f));
    let was = await marks();
    for (const path of ['sections/s1_text/content.txt', 'sections/s1_text/tables/t-1.json', 'compounds/c1/spectra/1h.pdf']) {
      put(path, 'Something longer.');
      const now = await marks();
      expect(now, path).not.toBe(was);
      was = now;
    }
    for (const path of ['trash/x/entry.json', 'build/out.pdf', '.lock']) put(path, 'x');
    expect(await marks()).toBe(was);
  });
});

/** A place for a library, in memory. */
function placeOf(name: string): LibraryPlace & { pdfs: Map<string, Uint8Array>; text: string | null } {
  const pdfs = new Map<string, Uint8Array>();
  const p = {
    pdfs, text: null as string | null,
    read: async () => p.text, write: async (t: string) => { p.text = t; },
    readFile: async (n: string) => pdfs.get(n) ?? null, writeFile: async (n: string, b: Uint8Array) => { pdfs.set(n, b); }, removeFile: async (n: string) => { pdfs.delete(n); },
    where: async () => name, filePath: async (n: string) => `${name}/${n}`,
  };
  return p as unknown as LibraryPlace & { pdfs: Map<string, Uint8Array>; text: string | null };
}

describe('Library Location ▸ a PDF attached while the library is being moved', () => {
  it('is moved with the others', async () => {
    const ref = (id: string, pdf?: string): LibReference => ({ ...blankRef('article', id), title: id, added: 1, modified: 1, ...(pdf ? { pdf } : {}) });
    const from = placeOf('Here'), to = placeOf('There');
    from.text = libraryText({ ...emptyLibrary(), references: [ref('r-1', 'r-1.pdf'), ref('r-2')] });
    from.pdfs.set('r-1.pdf', new Uint8Array([1]));
    const lib = new Library(from, 0, 1e9);
    await lib.load();
    const write = to.writeFile.bind(to);
    let once = true;
    to.writeFile = async (n: string, b: Uint8Array) => {
      await write(n, b);
      if (!once) return;
      once = false;
      // (attached to the other reference while the first PDF is copied)
      await from.writeFile('r-2.pdf', new Uint8Array([2, 2]));
      lib.change((l) => ({ ...l, references: l.references.map((r) => (r.id === 'r-2' ? { ...r, pdf: 'r-2.pdf', modified: 5 } : r)) }));
    };
    await lib.moveTo(to);
    expect([...to.pdfs.keys()].sort()).toEqual(['r-1.pdf', 'r-2.pdf']);
    expect(lib.now.references.find((r) => r.id === 'r-2')?.pdf).toBe('r-2.pdf');
  });
});

describe('The structure reader ▸ closed while it is starting', () => {
  afterEach(() => { vi.unstubAllGlobals(); app.files.clear(); });
  const workers: { ended: boolean }[] = [];
  class FakeWorker { ended = false; onmessage = null; onerror = null; constructor() { workers.push(this); } postMessage(): void { /* never ready */ } terminate(): void { this.ended = true; } }
  const giveFiles = () => { for (const [name, ok] of app.files) ok(name === 'vocab.json' ? new TextEncoder().encode('{}').buffer as ArrayBuffer : new ArrayBuffer(4)); };

  it('starts nothing that goes on running, and tells what waits for it', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    // closed while its files are read
    const a = new LocalReader({ native: false });
    const reading = a.load().then(() => 'ready', () => 'closed');
    await vi.waitFor(() => expect(app.files.size).toBeGreaterThan(3));
    a.dispose();
    giveFiles();
    expect(await reading).toBe('closed');
    expect(workers.filter((w) => !w.ended)).toEqual([]);
    // closed while its worker starts
    app.files.clear();
    const b = new LocalReader({ native: false });
    const starting = b.load().then(() => 'ready', () => 'closed');
    await vi.waitFor(() => expect(app.files.size).toBeGreaterThan(3));
    const n = workers.length;
    giveFiles();
    await vi.waitFor(() => expect(workers.length).toBeGreaterThan(n));
    await tick();
    b.dispose();
    expect(await Promise.race([starting, new Promise((r) => setTimeout(() => r('still waiting'), 200))])).toBe('closed');
    expect(workers.filter((w) => !w.ended)).toEqual([]);
  });
});

describe('Newman Projection ▸ xtb runs for a method left for another', () => {
  it('start no more, go on when it is chosen again, and end with the window', async () => {
    const { WantedRuns } = await fresh<typeof import('../src/chem/wanted-runs')>('../src/chem/wanted-runs');
    const { xtbScanEnergies } = await import('../src/chem/xtb');
    const shapes = { atoms: [{ z: 1 }, { z: 1 }], bonds: [], conformers: [1, 2, 3].map(() => ({ xyz: [0, 0, 0, 0.74, 0, 0], energy: 0 })) } as never;
    const runs = new WantedRuns();
    let ran = 0;
    const energies = (at: (n: number) => void) => xtbScanEnergies(shapes, ['a', 'b', 'c'], { exe: 'xtb', solvent: '' } as never, async () => { at(++ran); return { xyz: '', energy: -1 }; }, runs.stopped('xtb'));
    runs.want('xtb');
    await expect(energies(() => runs.want('mmff'))).rejects.toThrow('stopped');
    expect(ran).toBe(1);
    ran = 0;
    runs.want('xtb');
    expect(await energies((n) => { if (n === 1) { runs.want('mmff'); runs.want('xtb'); } })).toHaveLength(3);
    ran = 0;
    await expect(energies(() => runs.end())).rejects.toThrow('stopped');
    expect(ran).toBe(1);
  });
});

describe('Spreadsheet ▸ cells pasted from another window', () => {
  const block = () => {
    const wb = new Workbook(['Sheet1']), s = wb.sheet;
    const d = new Doc();
    d.bulk(() => { const a = d.addAtom(0, 0, 6), b = d.addAtom(14, 0, 8); d.addBond(a.id, b.id, 1); });
    wb.edit('t', () => { s.setInput(0, 0, 'Methanol'); s.setStructure(0, 1, d.contents()); });
    return { wb, copy: () => JSON.parse(ownClipText(s.copy({ r1: 0, c1: 0, r2: 0, c2: 1 }), wb)).block };
  };

  it('keep their structures', () => {
    const { wb, copy } = block();
    const got = reviveBlock(copy(), '', wb);
    expect(got.cells[0][0]?.input).toBe('Methanol');
    expect(got.cells[0][1]?.structure?.contents.atoms).toHaveLength(2);
  });

  it('leave out a structure that isn’t sound, and refuse what isn’t laid out as cells', () => {
    const { wb, copy } = block();
    const bad = copy();
    bad.cells[0][1].structure.contents.atoms[0].x = 'far away';
    bad.cells[0][0].input = { not: 'text' };
    const got = reviveBlock(bad, '', wb);
    expect(got.cells[0][1]?.structure).toBeUndefined();
    expect(got.cells[0][0]?.input).toBeUndefined();
    for (const wrong of [{ rows: 'many' }, { rows: 0 }, { cells: [[{}, {}, {}]] }, { cells: ['row'] }]) expect(() => reviveBlock({ ...copy(), ...wrong } as never, '', wb), JSON.stringify(wrong)).toThrow();
  });
});

describe('Newman and Torsion Settings ▸ the sample butane chart', () => {
  it('its curve passes through the energies written under it, for either method', async () => {
    const { sampleButane } = await fresh<typeof import('../src/chem/torsion-sample')>('../src/chem/torsion-sample');
    const at = (p: Profile, phi: number) => p.a.reduce((e, a, i) => e + a * Math.cos((i + 1) * phi * Math.PI / 180), p.a0);
    for (const xtb of [false, true]) {
      const { profile, extrema } = sampleButane(xtb);
      expect(extrema).toHaveLength(6);
      for (const x of extrema) expect(at(profile, x.phi), `${xtb} ${x.phi}`).toBeCloseTo(x.energy, 6);
    }
  });
});

describe('A document linked to an SI project that could not be read', () => {
  it('is read afresh by Update from SI, and one that was read is not', async () => {
    const { siWasUnread } = await fresh<typeof import('../src/si/unread-link')>('../src/si/unread-link');
    expect(await siWasUnread({ view: Promise.resolve(null) })).toBe(true);
    expect(await siWasUnread({ view: Promise.reject(new Error('offline')) })).toBe(true);
    expect(await siWasUnread({ view: Promise.resolve({ title: 'Example' }) })).toBe(false);
    expect(await siWasUnread(undefined)).toBe(false);
  });
});

describe('Assistant ▸ the whole document’s text', () => {
  it('is the whole text, so what is cut from it is said', () => {
    const text = 'word '.repeat(8000);
    const mode = { file: { ed: { text } } } as unknown as DocumentMode;
    expect(DocumentMode.prototype.documentText.call(mode)).toHaveLength(text.length);
  });
});
