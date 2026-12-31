// @vitest-environment jsdom
//
// App shell fixes from the outside review of the "app shell lows" change: overlapping Newman
// recalculations, Version History's list when a store call stalls, the Analysis panel after a save, moving
// the Library, overwriting a file in a shared folder, Attach Descriptors for a salt, the slide's References
// box, the size of an SI project file, a damaged Newman projection and the Assistant's cards.
// main.ts runs the whole app when imported, so the parts of it tested here are taken from its source and run
// with what they use passed in.

import { methodNamed } from '../src/chem/energy-method';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, writeFile, readdir, chmod, link, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { Versions, fileKey } from '../src/keep/versions';
import { memoryStore, type KeepStore } from '../src/keep/store';
import { Doc } from '../src/model';
import { MemoryFolder } from '../src/si/folder';
import { packMemory, unpackToMemory, SiUnpackError } from '../src/si/unpack-memory';
import { Library, type LibraryPlace } from '../src/library/library-store';
import { emptyLibrary, libraryText, parseLibrary } from '../src/library/library';
import { blankRef } from '../src/document/references';
import { structureKey } from '../src/design/newman';
import { PerDrawing, newmanBasis, newmanAfterWait } from '../src/ui/shell-guards';
import { AssistantBar, type AssistantHost } from '../src/ui/assistant-bar';
import { clearRequestLog, type SendItem } from '../src/ai/assistant';
import type { AiPrefs } from '../src/ai/link';
import { gate } from './mid-await';

/** The text of a top-level function of main.ts, from its first line to the line that closes it. */
function mainFunction(name: string): string {
  const src = readFileSync(join(__dirname, '../src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
  const at = [`\nasync function ${name}(`, `\nfunction ${name}(`].map((h) => src.indexOf(h)).find((i) => i >= 0);
  if (at === undefined) throw new Error(`${name} is not in main.ts`);
  return src.slice(at, src.indexOf('\n}\n', at + 1) + 3);
}

/** A function of main.ts made runnable, with what it uses from the rest of the app passed in. */
function runnable<T>(src: string, name: string, deps: Record<string, unknown>): T {
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
}

const lazy = <T>(at: string): Promise<T> => import(/* @vite-ignore */ at) as Promise<T>;

describe('Newman Projection: two recalculations overlap and a group is added meanwhile', () => {
  it('keeps the later recalculation, which has the added group, not the earlier one that finishes after it', async () => {
    const { fragmentKey } = await lazy<typeof import('../src/design/newman')>('../src/design/newman');
    const doc = new Doc();
    let a = 0, b = 0, c = 0;
    doc.edit('Draw', () => { a = doc.addAtom(0, 0).id; b = doc.addAtom(40, 0).id; doc.addBond(a, b); });
    const id = 7;
    const put: { atoms: number[]; key: string }[] = [];
    const shape = { id, newman: { kind: 'newman', turn: 0, look: 'plain', method: 'as drawn', source: 'drawn', link: { atoms: [a, b], front: a, back: b, key: structureKey(doc, [a, b]) } } as Record<string, unknown> };
    (doc.shapes as unknown as Map<number, unknown>).set(id, shape);
    const gates = [gate<{ view: object }>(), gate<{ view: object }>()];
    let runs = 0;
    const newmanWork = (front: number) => {
      const ids = [...doc.fragmentOf(front)];
      const mine = gates[runs++];
      return { ids, ex: { molblock: '' }, drawn: () => mine.promise };
    };
    const editor = {
      putNewmanProjection: (d: { link: { atoms: number[]; key: string } }) => { put.push({ atoms: d.link.atoms, key: d.link.key }); shape.newman = { ...shape.newman, ...d }; return id; },
    };
    const redoNewman = runnable<(id: number) => Promise<void>>(mainFunction('redoNewman'), 'redoNewman', {
      doc, structureKey, fragmentKey, newmanStep: new PerDrawing(), newmanRedo: new PerDrawing(), newmanRuns: new PerDrawing(),
      newmanBasis, newmanAfterWait, newmanWork, conformerTools: () => ({}), methodNamed, newmanWhenShown: () => {}, lookChoice: () => ({}), flash: () => {}, editor,
      newmanData: (w: { ids: number[] }) => ({ kind: 'newman', link: { atoms: w.ids, front: a, back: b, key: structureKey(doc, w.ids) }, method: 'as drawn', source: 'drawn', turn: 0, look: 'plain' }),
    });
    // the structure is edited, and its recalculation begins (it takes a while)
    doc.edit('Double bond', () => { doc.bonds.get([...doc.bonds.keys()][0])!.order = 2; });
    const first = redoNewman(id);
    // a group is added to it meanwhile, and the recalculation that edit asked for begins too
    doc.edit('Add group', () => { c = doc.addAtom(70, 20).id; doc.addBond(b, c); });
    const second = redoNewman(id);
    expect(runs).toBe(2);
    // the earlier one finishes last-but-one: after the group was added, before the later one
    gates[0].open({ view: {} });
    await first;
    gates[1].open({ view: {} });
    await second;
    expect(put).toHaveLength(1);
    expect(put[0].atoms).toContain(c);
    expect(put[0].key).toBe(structureKey(doc, doc.fragmentOf(a)));
  });
  it('refuses a projection from the Newman window when a group was added while it was open', () => {
    const body = mainFunction('newmanProjection');
    // (the structure as the window opened on it is compared with the structure when the projection is put)
    expect(body).toMatch(/const openedOn = built \? null : fragmentKey\(doc, front\)/);
    expect(body.match(/fragmentKey\(doc, front\) !== openedOn/g)).toHaveLength(2);
  });
});

describe('Version History: a save whose store calls stall while old versions are taken out', () => {
  const bytes = (s: string) => new TextEncoder().encode(s);
  const opts = { keep: 1, days: 0, ext: 'cdxml' };
  const path = '/w/prune.cdxml';
  async function withWait<T>(f: () => Promise<T>): Promise<T> {
    const was = Versions.waitMs;
    Versions.waitMs = 40;
    try { return await f(); } finally { Versions.waitMs = was; }
  }
  it('never lists a version whose file is gone when taking out an old one stalls', () => withWait(async () => {
    const mem = memoryStore();
    let t = 1_700_000_000_000;
    let hold = false;
    let release: () => void = () => {};
    // (the old file is deleted at once, but the answer stalls)
    const store: KeepStore = { ...mem, remove: (k) => (hold && !k.endsWith('index.json') ? mem.remove(k).then(() => new Promise<void>((res) => { release = res; })) : mem.remove(k)) };
    const v = new Versions(store, () => (t += 61_000));
    await v.add(path, bytes('one'), 'saved', opts);
    hold = true;
    await expect(v.add(path, bytes('two'), 'saved', opts)).rejects.toThrow(/too long/);
    const listed = await v.list(path);
    expect(listed.length).toBeGreaterThan(0);
    for (const x of listed) expect(await v.read(path, x)).not.toBeNull();
    release();
  }));
  it('takes out the new copy again when the list could not be written, so nothing keeps an unlisted copy', () => withWait(async () => {
    const mem = memoryStore();
    let t = 1_700_000_000_000;
    let writes = 0;
    const store: KeepStore = { ...mem, put: (k, d) => (k.endsWith('index.json') && ++writes > 1 ? Promise.reject(new Error('No space left on device')) : mem.put(k, d)) };
    const v = new Versions(store, () => (t += 61_000));
    await v.add(path, bytes('one'), 'saved', opts);
    await expect(v.add(path, bytes('two'), 'saved', opts)).rejects.toThrow(/No space/);
    const files = (await mem.list(`versions/${fileKey(path)}`)).map((e) => e.name).filter((n) => n !== 'index.json');
    expect(files).toHaveLength(1);
    const listed = await v.list(path);
    expect(listed).toHaveLength(1);
    expect(await v.read(path, listed[0])).not.toBeNull();
  }));
  it('still keeps the new version when an old file cannot be taken out afterwards', () => withWait(async () => {
    const mem = memoryStore();
    let t = 1_700_000_000_000;
    let busy = false;
    // (a file in use: the list is written, then the old file refuses to go)
    const store: KeepStore = { ...mem, remove: (k) => (busy && !k.endsWith('index.json') ? Promise.reject(new Error('EBUSY: resource busy or locked')) : mem.remove(k)) };
    const v = new Versions(store, () => (t += 61_000));
    await v.add(path, bytes('one'), 'saved', opts);
    busy = true;
    await expect(v.add(path, bytes('two'), 'saved', opts)).resolves.toBe(true);
    const listed = await v.list(path);
    expect(listed).toHaveLength(1);
    expect(new TextDecoder().decode((await v.read(path, listed[0]))!)).toBe('two');
  }));
  it('does not report a failure when removing a version has written the list but its file cannot be taken out', () => withWait(async () => {
    const mem = memoryStore();
    let t = 1_700_000_000_000;
    let busy = false;
    const store: KeepStore = { ...mem, remove: (k) => (busy && !k.endsWith('index.json') ? Promise.reject(new Error('EBUSY: resource busy or locked')) : mem.remove(k)) };
    const v = new Versions(store, () => (t += 61_000));
    await v.add(path, bytes('one'), 'saved', { keep: 5, days: 0, ext: 'cdxml' });
    await v.add(path, bytes('two'), 'saved', { keep: 5, days: 0, ext: 'cdxml' });
    const [newest, older] = await v.list(path);
    busy = true;
    await expect(v.remove(path, older)).resolves.toBeUndefined();
    expect(await v.list(path)).toEqual([newest]);
  }));
});

describe('Analysis panel: insert buttons after a save that gave up its own step', () => {
  it('works the results out again when the drawing’s count of restored versions changed with its version the same', async () => {
    const { analysisRunKey, analysisCurrent } = await lazy<typeof import('../src/ui/shell-guards')>('../src/ui/shell-guards');
    const doc = new Doc();
    doc.edit('Draw', () => { doc.addAtom(0, 0); });
    const structures = '1+';
    const keyBefore = analysisRunKey(doc, 0, structures);
    const results = { shown: doc.contentsKey, version: doc.version, restores: doc.restores };
    // a save writes the file inside a step it then gives up: the version goes back to what it was, the count goes up
    const was = doc.version;
    doc.restoreVersion(was);
    expect(doc.version).toBe(was);
    // (the buttons refuse results that are marked out of date, so the run must not be skipped as "the same")
    expect(analysisCurrent(results, doc.contentsKey, doc.version, doc.restores)).toBe(false);
    expect(analysisRunKey(doc, 0, structures)).not.toBe(keyBefore);
  });
  it('is how the app keys its run', () => {
    const body = mainFunction('runAnalysis');
    expect(body).toMatch(/analysisRunKey\(doc, /);
  });
  it('starts the calculation again when it refuses an insert because the structure changed', () => {
    const src = readFileSync(join(__dirname, '../src/main.ts'), 'utf8');
    expect(src).toMatch(/being calculated again\. Try again in a moment\.'\); scheduleAnalysis\(true\); return;/);
  });
});

describe('Library: moving it when another reference’s PDF has the name a renamed copy would take', () => {
  const mk = (files: Map<string, Uint8Array>, text: string | null) => {
    const p = {
      text,
      files,
      async read() { return p.text; },
      async write(t: string) { p.text = t; },
      async readFile(name: string) { return files.get(name) ?? null; },
      async writeFile(name: string, b: Uint8Array) { files.set(name, b); },
      async removeFile() {},
      async where() { return 'memory'; },
      async filePath() { return null; },
    };
    return p as typeof p & LibraryPlace;
  };
  const ref = (id: string, pdf: string, modified: number) => ({ ...blankRef('article', id), title: id, pdf, added: 1, modified });
  it('does not give two references one file', async () => {
    const x = new Uint8Array([9, 9, 9, 9, 9]), y = new Uint8Array([1, 2, 3, 4, 5, 6]), z = new Uint8Array([7, 7, 7, 7, 7, 7, 7]);
    // (A changed here since the other place's copy, and the other place holds a different r-1.pdf; B's PDF is named as A's renamed one would be)
    const here = mk(new Map([['r-1.pdf', x], ['r-1-2.pdf', z]]), libraryText({ ...emptyLibrary(), references: [ref('r-1', 'r-1.pdf', 80), ref('r-2', 'r-1-2.pdf', 80)] }));
    const there = mk(new Map([['r-1.pdf', y]]), libraryText({ ...emptyLibrary(), references: [ref('r-1', 'r-1.pdf', 5)] }));
    const lib = new Library(here, 0, 60_000);
    await lib.load();
    await lib.moveTo(there);
    const refs = parseLibrary(there.text).references;
    const a = refs.find((r) => r.id === 'r-1')!, b = refs.find((r) => r.id === 'r-2')!;
    expect([...there.files.get(a.pdf!)!]).toEqual([...x]);
    expect([...there.files.get(b.pdf!)!]).toEqual([...z]);
    expect(a.pdf).not.toBe(b.pdf);
    // (the PDF that was there stays as it was)
    expect([...there.files.get('r-1.pdf')!]).toEqual([...y]);
  });
  it('does not take a name of another reference’s PDF that differs from it only in capitals', async () => {
    const x = new Uint8Array([9, 9, 9, 9, 9]), y = new Uint8Array([1, 2, 3, 4, 5, 6]), z = new Uint8Array([7, 7, 7, 7, 7, 7, 7]);
    // (a place that does not tell capitals apart, as on Windows and the Mac: its files are found by any case)
    const caseless = (files: Map<string, Uint8Array>, text: string | null) => {
      const p = mk(files, text) as LibraryPlace & { findFile: (n: string) => Promise<Uint8Array | null> };
      p.findFile = async (n: string) => { for (const [k, v] of files) if (k.toLowerCase() === n.toLowerCase()) return v; return null; };
      return p;
    };
    const here = caseless(new Map([['r-1.pdf', x], ['R-1-2.pdf', z]]), libraryText({ ...emptyLibrary(), references: [ref('r-1', 'r-1.pdf', 80), ref('r-2', 'R-1-2.pdf', 80)] }));
    const there = caseless(new Map([['r-1.pdf', y]]), libraryText({ ...emptyLibrary(), references: [ref('r-1', 'r-1.pdf', 5)] }));
    const lib = new Library(here, 0, 60_000);
    await lib.load();
    await lib.moveTo(there);
    const refs = parseLibrary(there.text).references;
    const a = refs.find((r) => r.id === 'r-1')!, b = refs.find((r) => r.id === 'r-2')!;
    expect(a.pdf!.toLowerCase()).not.toBe(b.pdf!.toLowerCase());
    expect([...there.files.get(a.pdf!)!]).toEqual([...x]);
    expect([...there.files.get(b.pdf!)!]).toEqual([...z]);
  });
});

describe('Library: moving it when the other place deleted a reference that was changed here since', () => {
  it('shows the brought-back reference its own PDF, not the old one kept there', async () => {
    const mk = (files: Map<string, Uint8Array>, text: string | null) => {
      const p = {
        text,
        files,
        async read() { return p.text; },
        async write(t: string) { p.text = t; },
        async readFile(name: string) { return files.get(name) ?? null; },
        async writeFile(name: string, b: Uint8Array) { files.set(name, b); },
        async removeFile() {},
        async where() { return 'memory'; },
        async filePath() { return null; },
      };
      return p as typeof p & LibraryPlace;
    };
    const mine = new Uint8Array([9, 9, 9, 9, 9]), old = new Uint8Array([1, 2, 3, 4, 5, 6]);
    const r = { ...blankRef('article', 'r-1'), title: 'A', pdf: 'r-1.pdf', added: 1, modified: 80 };
    const here = mk(new Map([['r-1.pdf', mine]]), libraryText({ ...emptyLibrary(), references: [r] }));
    // (deleted there at 50, which is before the change made here at 80, so the merge keeps the reference)
    const there = mk(new Map([['r-1.pdf', old]]), libraryText({ ...emptyLibrary(), deleted: { 'r-1': 50 } }));
    const lib = new Library(here, 0, 60_000);
    await lib.load();
    await lib.moveTo(there);
    const kept = parseLibrary(there.text).references.find((x) => x.id === 'r-1')!;
    expect(kept).toBeTruthy();
    expect([...there.files.get(kept.pdf!)!]).toEqual([...mine]);
    expect([...there.files.get('r-1.pdf')!]).toEqual([...old]);
  });
  const mk2 = (files: Map<string, Uint8Array>, text: string | null) => {
    const p = {
      text, files,
      async read() { return p.text; },
      async write(t: string) { p.text = t; },
      async readFile(name: string) { return files.get(name) ?? null; },
      async writeFile(name: string, b: Uint8Array) { files.set(name, b); },
      async removeFile() {},
      async where() { return 'memory'; },
      async filePath() { return null; },
    };
    return p as typeof p & LibraryPlace;
  };
  it('keeps the reference’s own PDF when the other place has no record of the reference at all', async () => {
    const mine = new Uint8Array([9, 9, 9, 9, 9]), other = new Uint8Array([1, 2, 3, 4, 5, 6]);
    const r = { ...blankRef('article', 'r-1'), title: 'A', pdf: 'r-1.pdf', added: 1, modified: 80 };
    const here = mk2(new Map([['r-1.pdf', mine]]), libraryText({ ...emptyLibrary(), references: [r] }));
    // (a deleted mark that expired, or a place whose own library was never told of it: another PDF of the same name is there, for another reference)
    for (const text of [libraryText(emptyLibrary()), null]) {
      const there = mk2(new Map([['r-1.pdf', other]]), text);
      const lib = new Library(here, 0, 60_000);
      await lib.load();
      await lib.moveTo(there);
      const kept = parseLibrary(there.text).references.find((x) => x.id === 'r-1')!;
      expect([...there.files.get(kept.pdf!)!]).toEqual([...mine]);
      expect([...there.files.get('r-1.pdf')!]).toEqual([...other]);
    }
  });
});

describe('Command line: overwriting a file in a folder where only its owner may replace files', () => {
  it('writes into the file itself when the new file cannot be moved over it', async () => {
    if (process.platform === 'win32') return;
    const { replaceFile } = await import('../src/cli/files');
    const dir = await mkdtemp(join(tmpdir(), 'of4-sticky-'));
    const path = join(dir, 'out.txt');
    await writeFile(path, 'previous output');
    await chmod(path, 0o640);
    // (a sticky folder such as /tmp refuses to replace a file someone else owns, whoever may write it)
    let tried = 0;
    // (a file of another user: the process is told it is not the owner)
    const other = (await stat(path)).uid + 1;
    await replaceFile(path, 'new output', async () => { tried++; throw Object.assign(new Error('operation not permitted'), { code: 'EPERM' }); }, other);
    expect(tried).toBeGreaterThan(0);
    expect(await readFile(path, 'utf8')).toBe('new output');
    expect(await readdir(dir)).toEqual(['out.txt']);
  }, 30_000);
  it('writes a shorter text over a longer one in place, leaving none of the old text, and without making the file', async () => {
    if (process.platform === 'win32') return;
    const { replaceFile } = await import('../src/cli/files');
    const dir = await mkdtemp(join(tmpdir(), 'of4-link-'));
    const path = join(dir, 'a.txt');
    await writeFile(path, 'a much longer previous output');
    // (a file with another name is written in place, so both names see the new text)
    await link(path, join(dir, 'b.txt'));
    await replaceFile(path, 'short', async () => { throw new Error('not used'); });
    expect(await readFile(join(dir, 'b.txt'), 'utf8')).toBe('short');
    expect(await readFile(path, 'utf8')).toBe('short');
  }, 30_000);
  it('does not write into a file the person owns when it cannot be replaced: that is an error, and no temporary file stays', async () => {
    if (process.platform === 'win32') return;
    const { replaceFile } = await import('../src/cli/files');
    const dir = await mkdtemp(join(tmpdir(), 'of4-own-'));
    const path = join(dir, 'out.txt');
    await writeFile(path, 'previous output');
    const me = (await stat(path)).uid;
    await expect(replaceFile(path, 'new output', async () => { throw Object.assign(new Error('operation not permitted'), { code: 'EPERM' }); }, me)).rejects.toThrow(/not permitted/);
    expect(await readFile(path, 'utf8')).toBe('previous output');
    expect(await readdir(dir)).toEqual(['out.txt']);
  }, 30_000);
});

describe('Attach Descriptors: a grouped salt whose chloride has the lower ID', () => {
  it('ties the descriptors to the whole salt, not to the one ion that was found first', async () => {
    const { attachedAtoms } = await import('../src/editor/attached');
    const doc = new Doc();
    let cl = 0, na = 0;
    doc.edit('Salt', () => {
      cl = doc.addAtom(0, 0, 17, { charge: -1, grp: 1 } as never).id;
      na = doc.addAtom(80, 0, 11, { charge: 1, grp: 1 } as never).id;
    });
    const attach = { atoms: [cl, na], side: 'below' as const, gap: 6, shift: 0, role: 'descriptors' as const };
    expect([...attachedAtoms(doc, attach)].sort()).toEqual([cl, na].sort());
    // (a label or a caption stays with the one structure it was put on)
    expect([...attachedAtoms(doc, { ...attach, role: 'label' })]).toEqual([cl]);
  });
  it('takes descriptors saved for one ion of the salt as current, without marking the file changed', async () => {
    const { descriptorSig, descriptorSigNow } = await import('../src/editor/attached');
    const doc = new Doc();
    let cl = 0, na = 0;
    doc.edit('Salt', () => {
      cl = doc.addAtom(0, 0, 17, { charge: -1, grp: 1 } as never).id;
      na = doc.addAtom(80, 0, 11, { charge: 1, grp: 1 } as never).id;
    });
    // (saved before the salt's descriptors were worked out for the whole salt: its signature is over the one ion)
    const attach = { atoms: [cl], side: 'below' as const, gap: 6, shift: 0, role: 'descriptors' as const, sig: descriptorSig(doc, doc.fragmentOf(cl)) };
    const before = doc.version;
    const whole = new Set([cl, na]);
    const r = descriptorSigNow(doc, attach, whole);
    expect(r.current).toBe(true);
    expect(attach.sig).toBe(r.sig);
    expect(doc.version).toBe(before);
    // (a signature of neither the ion nor the salt is still out of date)
    expect(descriptorSigNow(doc, { ...attach, sig: 'nothing' }, whole).current).toBe(false);
  });
  it('ties descriptors found for a caption near a grouped salt to the whole salt', async () => {
    const { fillAttachments } = await import('../src/editor/attached');
    const doc = new Doc();
    let cl = 0, na = 0, cap = 0;
    doc.edit('Salt', () => {
      cl = doc.addAtom(0, 0, 17, { charge: -1, grp: 1 } as never).id;
      na = doc.addAtom(80, 0, 11, { charge: 1, grp: 1 } as never).id;
    });
    doc.edit('Caption', () => { cap = doc.addCaption({ x: 0, y: 30, runs: [{ text: 'd' }], attach: { atoms: [], side: 'below', gap: 6, shift: 0, role: 'descriptors' } } as never).id; });
    doc.edit('Fit', () => fillAttachments(doc, undefined, new Map([[cap, { atom: cl }]]) as never));
    expect([...doc.captions.get(cap)!.attach!.atoms].sort()).toEqual([cl, na].sort());
  });
});

describe('Slide References box: its list opens only where it still may after the library loads', () => {
  const blocked = (over: { mode?: string; master?: boolean; view?: string; tool?: string; typing?: unknown; sel?: number }) => {
    const sel = { atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() };
    for (let i = 0; i < (over.sel ?? 0); i++) sel.atoms.add(i);
    const fn = runnable<(s: object) => boolean>(mainFunction('refsPopupBlocked'), 'refsPopupBlocked', {
      ws: { active: { mode: over.mode ?? 'slides' } }, masterViewNow: () => over.master ?? false, slideViewNow: () => over.view ?? 'normal',
      editor: { tool: { kind: over.tool ?? 'select' }, typingCaption: over.typing ?? null, sel },
    });
    return fn({});
  };
  it('is not blocked in Normal view with nothing typed or selected', () => {
    expect(blocked({})).toBe(false);
  });
  it('is blocked in Slide Sorter, in the master, while typing, with something selected or with another tool', () => {
    expect(blocked({ view: 'sorter' })).toBe(true);
    expect(blocked({ master: true })).toBe(true);
    expect(blocked({ typing: {} })).toBe(true);
    expect(blocked({ sel: 1 })).toBe(true);
    expect(blocked({ tool: 'bond' })).toBe(true);
    expect(blocked({ mode: 'drawing' })).toBe(true);
  });
  it('is looked at again when the library has loaded', () => {
    const src = readFileSync(join(__dirname, '../src/main.ts'), 'utf8');
    expect(src).toMatch(/continueAfter\(useLibrary\(\), \(\) => [^\n]*refsPopupBlocked\(slide\)\)[^\n]*refsBox\.open\(slideBoxOnScreen\(box\), 'tick'\)/);
  });
  it('does not open where the box was when its place changed, or it went, while the library loaded', () => {
    const src = readFileSync(join(__dirname, '../src/main.ts'), 'utf8');
    expect(src).toMatch(/const boxMoved = \(\) => \{ const b = refsBoxRect\(d\.master, slide\.layout, d\.size\); return !b \|\| /);
    expect(src).toMatch(/continueAfter\(useLibrary\(\), \(\) => [^\n]*boxMoved\(\)[^\n]*refsPopupBlocked\(slide\)\)/);
  });
});

describe('SI Project: a project file’s folder paths counted in bytes, as the desktop app counts them', () => {
  it('refuses a project whose folder names are over the limit in UTF-8 bytes though not in UTF-16 units', () => {
    const folder = new MemoryFolder('Example');
    folder.files.set('project.json', strToU8('{}'));
    // two nested folders of ten two-byte letters and a file: 70 UTF-16 units of path keys, 120 bytes
    const dir = 'é'.repeat(10);
    folder.files.set(`${dir}/${dir}/a.txt`, strToU8('x'));
    const units = 12 + 10 + 21 + 27, bytes = 12 + 20 + 41 + 47;
    // a limit the key lengths in units fit and those in bytes don't
    expect(() => packMemory(folder, [], { planChars: units })).toThrow(SiUnpackError);
    expect(() => packMemory(folder, [], { planChars: bytes })).not.toThrow();
  });
  it('refuses the same project when it is opened, counting its folder names in bytes too', () => {
    const dir = 'é'.repeat(10);
    const zip = zipSync({ 'project.json': strToU8('{}'), [`${dir}/${dir}/a.txt`]: strToU8('x') });
    const units = 12 + 10 + 21 + 27, bytes = 12 + 20 + 41 + 47;
    expect(() => unpackToMemory(zip, 'Example.chemsi', 'Example', { planChars: units })).toThrow(SiUnpackError);
    expect(() => unpackToMemory(zip, 'Example.chemsi', 'Example', { planChars: bytes })).not.toThrow();
  });
});

describe('SI Project: a file named with a backslash in a project saved from the web version', () => {
  it('counts its folders as the reader does, so a path the reader would refuse is refused when saved', () => {
    const folder = new MemoryFolder('Example');
    folder.files.set('project.json', strToU8('{}'));
    // 63 folders and a file named a\b.txt: 65 parts when the file is opened again
    folder.files.set(`${'d/'.repeat(63)}a\\b.txt`, strToU8('x'));
    expect(() => packMemory(folder)).toThrow(SiUnpackError);
    const ok = new MemoryFolder('Example');
    ok.files.set('project.json', strToU8('{}'));
    ok.files.set(`${'d/'.repeat(10)}a\\b.txt`, strToU8('x'));
    expect(Object.keys(unzipSync(packMemory(ok)))).toHaveLength(2);
  });
});

describe('Newman Projection: editing one whose saved method is not text', () => {
  it('starts with the default method instead of failing', async () => {
    const { newmanMethodOf } = await import('../src/ui/shell-guards');
    for (const damaged of [12, true, {}, ['MMFF94s+']]) expect(newmanMethodOf(damaged as never, 'xtb')).toBe('xtb');
    expect(newmanMethodOf(7 as never, 'mmff')).toBe('mmff');
    expect(newmanMethodOf('MMFF94s+', 'xtb')).toBe('mmff');
    expect(newmanMethodOf('GFN2-xTB', 'mmff')).toBe('xtb');
  });
});

describe('Assistant: a refused proposal after the drawing changed', () => {
  afterEach(() => { vi.unstubAllGlobals(); clearRequestLog(); document.body.replaceChildren(); });
  it('does not tell the person to try again while Accept stays off: it says to ask again', async () => {
    const answer = 'The ester.\n\n```json\n{"actions":[{"type":"structure","smiles":"CC(=O)OC","replace":true}]}\n```';
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: answer } }] }), { status: 200, headers: { 'content-type': 'application/json' } })));
    let step = 0;
    const prefs: AiPrefs = { provider: 'compatible', model: 'qwen3', base: 'http://localhost:11434/v1', localOnly: true, assistant: true };
    const items: SendItem[] = [{ id: 'selection', label: 'the selected structure as SMILES', text: 'CC(=O)O', on: true }];
    const tab = {};
    const host: AssistantHost = {
      prefs: () => prefs, savePrefs: () => {}, mode: () => 'drawing', items: async () => items.map((i) => ({ ...i })),
      // (a bond is drawn while the structure is read: the proposal is refused and the drawing has moved on)
      apply: async () => { step++; return 'The selection or the structure changed while the structure was read, so nothing was replaced. Select the structure to replace and try again.'; },
      markStep: () => true, undo: () => {}, position: () => [step], openSettings: async () => {}, area: () => new DOMRect(0, 0, 1000, 700), tab: () => tab,
    };
    const bar = new AssistantBar(host);
    await bar.show();
    bar.el.querySelector('textarea')!.value = 'Make the methyl ester';
    [...bar.el.querySelectorAll('button')].find((x) => x.textContent === 'Send')!.click();
    await vi.waitFor(() => expect(bar.el.querySelector('.ai-prop')).not.toBeNull());
    const buttons = () => [...bar.el.querySelectorAll('.ai-prop button')] as HTMLButtonElement[];
    buttons().find((x) => x.textContent === 'Accept')!.click();
    await vi.waitFor(() => expect(bar.el.querySelector('.ai-prop')!.textContent).toContain('ask again'));
    const card = bar.el.querySelector('.ai-prop')!.textContent!;
    expect(buttons().find((x) => x.textContent === 'Accept')!.disabled).toBe(true);
    // (the host's own "try again" is not kept beside it, and the card can still be dismissed)
    expect(card).not.toMatch(/try again/i);
    expect(card).not.toMatch(/since this was proposed/i);
    expect(buttons().find((x) => x.textContent === 'Reject')!.disabled).toBe(false);
  });
});
