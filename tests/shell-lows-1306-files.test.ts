// @vitest-environment jsdom
//
// App shell, desktop and settings lows (batch 1306): what a document linked to an SI project sees
// change, the structure reader closed while it starts, xtb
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
    // (one changed to another of the same size, in a folder that doesn't know when)
    put('sections/s1_text/content.txt', 'Something shorter');
    expect(await marks()).not.toBe(was);
    was = await marks();
    for (const path of ['trash/x/entry.json', 'build/out.pdf', 'Build/out.pdf', '.lock', 'sections/s1_a/compounds/c1_x/private/raw/fid', 'sections/s1_a/compounds/c1_x/Private/fid']) put(path, 'x');
    expect(await marks()).toBe(was);
    // (a folder named private that isn't a compound's is the project's own)
    put('sections/private/content.txt', 'x');
    expect(await marks()).not.toBe(was);
  });

  it('a folder that can’t be listed reads the same each time, and the others are still seen', async () => {
    const { folderMarks } = await fresh<typeof import('../src/si/folder-marks')>('../src/si/folder-marks');
    const f = new MemoryFolder('Example');
    for (const path of ['sections/a/content.txt', 'sections/b/content.txt']) f.files.set(path, new TextEncoder().encode('x'));
    const list = f.entries.bind(f);
    f.entries = async (rel, o) => { if (rel === 'sections/a') throw new Error('offline'); return list(rel, o); };
    const was = await folderMarks(f);
    expect(was).toHaveLength(2);
    expect(await folderMarks(f)).toEqual(was);
    f.files.set('sections/b/content.txt', new TextEncoder().encode('changed'));
    expect(await folderMarks(f)).not.toEqual(was);
  });

  it('a project of 300 compounds with raw data takes one listing for each folder printed from, eight at a time', async () => {
    const { folderMarks } = await fresh<typeof import('../src/si/folder-marks')>('../src/si/folder-marks');
    // (a folder on disk: it says when each file last changed, so no file is read)
    const dir = (...names: string[]) => names.map((name) => ({ name, folder: true }));
    const file = (name: string) => ({ name, folder: false, size: 10, modified: 1 });
    let calls = 0, now = 0, most = 0;
    const folder = {
      entries: async (rel: string) => {
        calls++; most = Math.max(most, ++now);
        await tick();
        now--;
        const depth = rel ? rel.split('/').length : 0;
        if (!depth) return dir('sections');
        if (depth === 1) return dir('s1_x');
        if (depth === 2) return dir('compounds');
        if (depth === 3) return dir(...Array.from({ length: 300 }, (_, i) => `c${i}`));
        if (depth === 4) return [...dir('spectra', 'private'), file('compound.json')];
        return rel.endsWith('/spectra') ? [file('1h.pdf')] : dir('raw');
      },
      readBytes: async () => { throw new Error('nothing is read'); },
    } as unknown as MemoryFolder;
    expect(await folderMarks(folder)).toHaveLength(600);
    expect(calls).toBe(4 + 300 * 2);
    expect(most).toBe(8);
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
    const energies = (at: (n: number) => void) => xtbScanEnergies(shapes, ['a', 'b', 'c'], { exe: 'xtb', solvent: '' } as never, async () => { at(++ran); return { xyz: '', energy: -1 }; }, runs.run('xtb').stopped);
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

  it('left partway and chosen again: the part worked out is never kept as the whole', async () => {
    const { KeptRuns, WantedRuns } = await fresh<typeof import('../src/chem/wanted-runs')>('../src/chem/wanted-runs');
    const { refineWithXtb } = await import('../src/chem/xtb');
    // dihydrogen, three conformers
    const m = { atoms: [{ z: 1, charge: 0 }, { z: 1, charge: 0 }], bonds: [], conformers: [1, 2, 3].map(() => ({ xyz: [0, 0, 0, 0.74, 0, 0], energy: 0 })) } as never;
    const runs = new WantedRuns(), kept = new KeptRuns<{ conformers: unknown[] }>();
    let ran = 0, at = (_n: number) => {}, held = () => {};
    const list = () => {
      runs.want('xtb');
      return kept.get('xtb', () => runs.run('xtb'), async (stopped) => {
        const got = await refineWithXtb(m, { exe: 'xtb', solvent: '', opt: false, count: 3 }, async () => { at(++ran); return { xyz: '', energy: -1 }; }, undefined, stopped);
        // (as the module that compares the shapes is awaited, the choice can be gone back to)
        await new Promise<void>((ok) => { held = ok; });
        return got;
      });
    };
    at = (n) => { if (n === 1) runs.want('mmff'); };
    const first = list().then(() => 'kept', (e: Error) => e.message);
    await tick();
    expect(ran).toBe(1);
    const letFirst = held;
    const again = list();
    letFirst();
    expect(await first).toBe('stopped');
    await tick();
    held();
    expect((await again).conformers).toHaveLength(3);
    // whole, it is kept, whatever is chosen meanwhile
    runs.want('mmff');
    expect(list()).toBe(again);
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
