// @vitest-environment jsdom
// Outside-review findings on the app shell mediums (#810, #811, #940).
import { describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { Workspace, type WorkspaceHooks } from '../src/workspace';

describe('Saving while a structure is drawn in the drawing area', () => {
  it('is refused when the structure was started while the save waited (a question about the file)', async () => {
    let lent = false;
    const flash = vi.fn();
    const hooks: WorkspaceHooks = {
      leave: () => {}, enter: () => {}, changed: () => {}, flash,
      pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
      measure: (t: string, s: number) => t.length * s * 0.5,
      sheets: { read: async () => { throw new Error('no sheets here'); }, write: async () => '' },
      documents: { read: async () => { throw new Error('no documents here'); }, write: async () => new Uint8Array() },
      // (the check before the wait passes; a Draw window opens while it waits)
      beforeWrite: async () => { lent = true; return 'go'; },
      drawingLent: () => lent,
    };
    const ws = new Workspace(new Doc(), hooks);
    const t = ws.active;
    t.ref = { kind: 'path', path: '/tmp/example.cdxml' };
    t.name = 'example.cdxml';
    t.dirty = true;
    const encode = vi.spyOn(ws as unknown as { encode: () => Promise<unknown> }, 'encode');
    expect(await ws.save(t)).toBe(false);
    expect(encode).not.toHaveBeenCalled();
    expect(flash.mock.calls.some(([m]) => /was not saved: finish the structure/.test(String(m)))).toBe(true);
    expect(t.dirty).toBe(true);
  });
});

describe('Saving while a structure is drawn: after encode waits', () => {
  it('is refused when the structure was started while pictures were decoded for the file', async () => {
    let calls = 0;
    const flash = vi.fn();
    const hooks: WorkspaceHooks = {
      leave: () => {}, enter: () => {}, changed: () => {}, flash,
      pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
      measure: (t: string, s: number) => t.length * s * 0.5,
      sheets: { read: async () => { throw new Error('no sheets here'); }, write: async () => '' },
      documents: { read: async () => { throw new Error('no documents here'); }, write: async () => new Uint8Array() },
      beforeWrite: async () => 'go',
      // (free when the save starts; lent once encode has waited for the pictures)
      drawingLent: () => ++calls > 1,
    };
    const ws = new Workspace(new Doc(), hooks);
    const t = ws.active;
    t.ref = { kind: 'path', path: '/tmp/example.cdxml' };
    t.name = 'example.cdxml';
    t.dirty = true;
    expect(await ws.save(t)).toBe(false);
    expect(calls).toBeGreaterThan(1);
    expect(flash.mock.calls.some(([m]) => /was not saved: finish the structure/.test(String(m)))).toBe(true);
    expect(t.dirty).toBe(true);
  });
});

describe('Library Location: a move that fails', () => {
  it('keeps a change made while the new place is written, on the library as it was, not the merged one', async () => {
    const { cleanCompound, parseLibrary } = await import('../src/library/library');
    const { Library } = await import('../src/library/library-store');
    type Place = import('../src/library/library-store').LibraryPlace;
    const cpd = (id: string, smiles: string) => cleanCompound({ id, smiles, molfile: '', label: '', modified: 1, added: 1 })!;
    const mk = (text: string | null, write: (p: { text: string | null }, t: string) => Promise<void>) => {
      const p = {
        text,
        async read() { return p.text; },
        async write(t: string) { await write(p, t); },
        async readFile() { return null; }, async writeFile() {}, async removeFile() {},
        async where() { return 'memory'; }, async filePath() { return null; },
      };
      return p as typeof p & Place;
    };
    const here = mk(null, async (p, t) => { p.text = t; });
    const lib = new Library(here, 0, 60_000);
    await lib.load();
    lib.change((d) => ({ ...d, compounds: [cpd('c1', 'CCO')] }));
    await lib.saveNow();
    // (the new place holds a library of its own; writing there fails after a change is made meanwhile)
    const other = (await import('../src/library/library')).emptyLibrary();
    const thereText = JSON.stringify({ ...other, compounds: [cpd('x9', 'CCCl')] });
    const there = mk(thereText, async () => {
      lib.change((d) => ({ ...d, compounds: [...d.compounds, cpd('c2', 'CCN')] }));
      throw new Error('Access is denied');
    });
    await expect(lib.moveTo(there)).rejects.toThrow(/not moved/);
    expect(lib.place).toBe(here);
    const ids = lib.data.compounds.map((c) => c.id).sort();
    // (the change made meanwhile is kept; the new place's compound is not brought back)
    expect(ids).toEqual(['c1', 'c2']);
    await lib.saveNow();
    expect(parseLibrary(here.text!).compounds.map((c) => c.id).sort()).toEqual(['c1', 'c2']);
  });
});

describe('Library Location: a change made while the new place is read', () => {
  it('is saved where the library stays when the move fails', async () => {
    const { cleanCompound } = await import('../src/library/library');
    const { Library } = await import('../src/library/library-store');
    type Place = import('../src/library/library-store').LibraryPlace;
    const cpd = (id: string, smiles: string) => cleanCompound({ id, smiles, molfile: '', label: '', modified: 1, added: 1 })!;
    const here = { text: null as string | null, async read() { return here.text; }, async write(t: string) { here.text = t; }, async readFile() { return null; }, async writeFile() {}, async removeFile() {}, async where() { return 'memory'; }, async filePath() { return null; } };
    const lib = new Library(here as typeof here & Place, 0, 60_000);
    await lib.load();
    lib.change((d) => ({ ...d, compounds: [cpd('c1', 'CCO')] }));
    await lib.saveNow();
    let once = true;
    const there = {
      async read() { if (once) { once = false; lib.change((d) => ({ ...d, compounds: [...d.compounds, cpd('c3', 'CCS')] })); } return null; },
      async write() { throw new Error('Access is denied'); },
      async readFile() { return null; }, async writeFile() {}, async removeFile() {}, async where() { return 'memory'; }, async filePath() { return null; },
    };
    await expect(lib.moveTo(there as typeof there & Place)).rejects.toThrow(/not moved/);
    expect(lib.data.compounds.map((c) => c.id).sort()).toEqual(['c1', 'c3']);
    // (still to be saved, so it is written where the library stays, at the latest as the app closes)
    await lib.flush();
    const { parseLibrary } = await import('../src/library/library');
    expect(parseLibrary(here.text!).compounds.map((c) => c.id).sort()).toEqual(['c1', 'c3']);
  });
});

describe('Check Figure for Journal on a canvas slide', () => {
  // (main.ts is the app's shell and can't be loaded in a test: its pane host is checked in its source)
  it('takes the picked keyframe as part of what was checked, and Export for Journal waits for a structure being drawn', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('src/main.ts', 'utf8');
    const at = src.indexOf('    whose: () => {');
    expect(at).toBeGreaterThan(0);
    expect(src.slice(at, src.indexOf('\n    },', at))).toMatch(/canvas\?\.keys\[canvasKeys\.picked\(deck\)\]/);
    const ex = src.slice(src.indexOf('    exportFor: (r) => {'), src.indexOf('    open: (url) =>'));
    expect(ex.indexOf('if (cellEdit)')).toBeGreaterThan(0);
    expect(ex.indexOf('if (cellEdit)')).toBeLessThan(ex.indexOf('finishTab()'));
  });
});

// (by a path Vite doesn't follow, so this file still loads on a base without it, for the fix-tests check)
const VERSION_HANDLES = '../src/keep/version-handles';
const versionHandles = () => import(/* @vite-ignore */ VERSION_HANDLES) as Promise<typeof import('../src/keep/version-handles')>;

describe('Version History in the web version: keys', () => {
  const handle = (folder: string) => ({ name: 'results.cdxml', folder, isSameEntry: async (o: { folder: string }) => o.folder === folder }) as never;
  it('a file only looked at in Version History claims no key; the file saved first keeps the plain one', async () => {
    const { browserVersionKey } = await versionHandles();
    const kept: { key: string; handle: never }[] = [];
    const store = { all: async () => kept, put: async (key: string, h: never) => { kept.push({ key, handle: h }); } };
    // (B's history looked at first: nothing is claimed, and no versions kept by name (perhaps A's) are listed)
    expect(await browserVersionKey(handle('B'), 'results.cdxml', store, true)).toBeNull();
    expect(kept).toEqual([]);
    // (A saves first and keeps the plain key; B's history then lists nothing of A's)
    expect(await browserVersionKey(handle('A'), 'results.cdxml', store)).toBe('browser:results.cdxml');
    expect(await browserVersionKey(handle('B'), 'results.cdxml', store, true)).toBeNull();
  });
  it('two windows saving files of one name at once never both take the plain key (Web Locks)', async () => {
    // (two pages: each with its own module, sharing one store and one lock)
    const kept: { key: string; handle: never }[] = [];
    const store = { all: async () => [...kept], put: async (key: string, h: never) => { await new Promise((r) => setTimeout(r, 5)); kept.push({ key, handle: h }); } };
    let held: Promise<unknown> = Promise.resolve();
    const locks = { request: <T,>(_n: string, f: () => Promise<T>) => { const p = held.then(f); held = p.catch(() => {}); return p; } };
    vi.stubGlobal('navigator', { ...globalThis.navigator, locks });
    try {
      vi.resetModules();
      const one = await versionHandles();
      vi.resetModules();
      const two = await versionHandles();
      const [ka, kb] = await Promise.all([one.browserVersionKey(handle('A'), 'results.cdxml', store), two.browserVersionKey(handle('B'), 'results.cdxml', store)]);
      expect(ka).not.toBe(kb);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('Settings import and the welcome card (source)', () => {
  it('a file of shortcuts only rebuilds only the Keyboard Shortcuts page, and says so in the window', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('src/main.ts', 'utf8');
    const at = src.indexOf('async function importSettingsFile(');
    const b = src.slice(at, src.indexOf('\n}\n', at));
    expect(b).toMatch(/settingsWindow\.reloadPage\(\['hotkeys'\], \['hotkeys'\]\)/);
    expect(b).toMatch(/sayInTopWindow\(m[,)]/);
    const sw = readFileSync('src/ui/settings-window.ts', 'utf8');
    expect(sw).toMatch(/if \(pages && !pages\.includes\(this\.page\)\) \{/);
    expect(sw).toMatch(/for \(const k of keys\) settings\[k\] = now\[k\];/);
  });
  it('the welcome card and Start view are not put up under a window opened just before', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('src/main.ts', 'utf8');
    for (const head of ['function showWelcome(', 'function showStartView(']) {
      const at = src.indexOf(head);
      const b = src.slice(at, src.indexOf('\n}\n', at));
      expect(b, head).toMatch(/windowShowing\(\)/);
    }
    // (every window opened counts while it shows, not only the last; the Periodic Table says it opened too)
    expect(src).toMatch(/onWindowOpen\(\(w\) => \{ openedWindows\.add\(w\); welcomeAside\?\.\(\); \}\)/);
    expect(readFileSync('src/ui/periodic-table.ts', 'utf8')).toMatch(/windowOpened\(d\)/);
    // (picture import's Place waits for a structure being drawn, never placing into it)
    const helper = src.slice(src.indexOf('function placeReadIn('), src.indexOf('\n}\n', src.indexOf('function placeReadIn(')));
    expect(helper.indexOf('if (cellEdit)')).toBeGreaterThan(0);
    expect(helper.indexOf('if (cellEdit)')).toBeLessThan(helper.indexOf('place(chosen)'));
  });
});

describe('Saving slides while a structure is drawn in the drawing area', () => {
  it('is refused for a slides tab when the structure was started while the file was written', async () => {
    let calls = 0;
    const flash = vi.fn();
    const hooks: WorkspaceHooks = {
      leave: () => {}, enter: () => {}, changed: () => {}, flash,
      pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
      measure: (t: string, s: number) => t.length * s * 0.5,
      sheets: { read: async () => { throw new Error('no sheets here'); }, write: async () => '' },
      documents: { read: async () => { throw new Error('no documents here'); }, write: async () => new Uint8Array() },
      beforeWrite: async () => 'go',
      // (free when the save starts; lent once the slides writer has been loaded)
      drawingLent: () => ++calls > 1,
    };
    const ws = new Workspace(new Doc(), hooks);
    const t = ws.newSlides();
    t.ref = { kind: 'path', path: '/tmp/example.pptx' };
    t.name = 'example.pptx';
    t.dirty = true;
    expect(await ws.save(t)).toBe(false);
    expect(calls).toBeGreaterThan(1);
    expect(flash.mock.calls.some(([m]) => /was not saved: finish the structure/.test(String(m)))).toBe(true);
    expect(t.dirty).toBe(true);
  });
});

describe('Library Location: a change made while the PDFs are copied', () => {
  const setup = async () => {
    const { cleanCompound } = await import('../src/library/library');
    const { blankRef } = await import('../src/document/references');
    const { Library } = await import('../src/library/library-store');
    type Place = import('../src/library/library-store').LibraryPlace;
    const cpd = (id: string, smiles: string) => cleanCompound({ id, smiles, molfile: '', label: '', modified: 1, added: 1 })!;
    const mk = (files: Map<string, Uint8Array>, writeFile: (name: string, b: Uint8Array) => Promise<void>) => {
      const p = {
        text: null as string | null,
        async read() { return p.text; },
        async write(t: string) { p.text = t; },
        async readFile(name: string) { return files.get(name) ?? null; },
        writeFile, async removeFile() {},
        async where() { return 'memory'; }, async filePath() { return null; },
      };
      return p as typeof p & Place;
    };
    const hereFiles = new Map([['r-1.pdf', new Uint8Array([37, 80, 68, 70])]]);
    const here = mk(hereFiles, async (n, b) => { hereFiles.set(n, b); });
    const lib = new Library(here, 0, 60_000);
    await lib.load();
    lib.change((d) => ({ ...d, compounds: [cpd('c1', 'CCO')], references: [{ ...blankRef('article', 'r-1'), title: 'A', pdf: 'r-1.pdf', added: 1, modified: 1 }] }));
    await lib.saveNow();
    return { lib, here, mk, cpd };
  };

  it('is kept at the new place when the move goes through', async () => {
    const { lib, mk, cpd } = await setup();
    const { parseLibrary } = await import('../src/library/library');
    const thereFiles = new Map<string, Uint8Array>();
    const there = mk(thereFiles, async (n, b) => {
      lib.change((d) => ({ ...d, compounds: [...d.compounds, cpd('c2', 'CCN')] }));
      thereFiles.set(n, b);
    });
    await lib.moveTo(there);
    expect(lib.place).toBe(there);
    expect(thereFiles.has('r-1.pdf')).toBe(true);
    expect(parseLibrary(there.text!).compounds.map((c) => c.id).sort()).toEqual(['c1', 'c2']);
  });

  it('is kept where the library stays, and saved there, when a PDF can’t be copied', async () => {
    const { lib, here, mk, cpd } = await setup();
    const { parseLibrary } = await import('../src/library/library');
    const there = mk(new Map(), async () => {
      lib.change((d) => ({ ...d, compounds: [...d.compounds, cpd('c2', 'CCN')] }));
      throw new Error('Access is denied');
    });
    await expect(lib.moveTo(there)).rejects.toThrow(/not moved/);
    expect(lib.place).toBe(here);
    expect(lib.data.compounds.map((c) => c.id).sort()).toEqual(['c1', 'c2']);
    await lib.saveNow();
    expect(parseLibrary(here.text!).compounds.map((c) => c.id).sort()).toEqual(['c1', 'c2']);
  });
});
