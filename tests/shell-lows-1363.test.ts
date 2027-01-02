// @vitest-environment jsdom
//
// App shell low-severity fixes (batch 1363): the Library moved back, Version History's list after a
// stalled store call, overwriting a file from the command line, the Assistant's dative bonds and
// replacement, Newman projections, NMR ▸ Save to Library, web AutoSave, Insert ▸ Reference, macro-enabled
// template copies, the Analysis panel's insert buttons, grouped salts, the empty spreadsheet's problems
// and the list of opened windows.

import { describe, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, writeFile, readdir, link, chmod, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { strToU8 } from 'fflate';
import { Versions, fileKey } from '../src/keep/versions';
import { Doc } from '../src/model';
import { MemoryFolder } from '../src/si/folder';
import { packMemory, SiUnpackError } from '../src/si/unpack-memory';
import { changeWhileAwaiting } from './mid-await';
import { memoryStore, type KeepStore } from '../src/keep/store';
import { Library, type LibraryPlace } from '../src/library/library-store';
import { emptyLibrary, libraryText, parseLibrary } from '../src/library/library';
import { blankRef } from '../src/document/references';
import { parseAnswer } from '../src/ai/assistant';

const guardsAt = '../src/ui/shell-guards';
const guards = () => import(/* @vite-ignore */ guardsAt) as Promise<typeof import('../src/ui/shell-guards')>;

/** The text of a top-level function of main.ts, from its first line to the line that closes it. */
function mainFunction(name: string): string {
  const src = readFileSync(join(__dirname, '../src/main.ts'), 'utf8');
  const at = [`\nasync function ${name}(`, `\nfunction ${name}(`].map((h) => src.indexOf(h)).find((i) => i >= 0);
  if (at === undefined) throw new Error(`${name} is not in main.ts`);
  const end = src.indexOf('\n}\n', at + 1);
  return src.slice(at, end + 3);
}

describe('Library: moving a library back to a place that holds another copy of a reference’s PDF', () => {
  const mk = (files: Map<string, Uint8Array>, text: string | null) => {
    const writes: string[] = [];
    const p = {
      text,
      writes,
      async read() { return p.text; },
      async write(t: string) { p.text = t; },
      async readFile(name: string) { return files.get(name) ?? null; },
      async writeFile(name: string, b: Uint8Array) { writes.push(name); files.set(name, b); },
      async removeFile() {},
      async where() { return 'memory'; },
      async filePath() { return null; },
    };
    return p as typeof p & LibraryPlace;
  };
  const refAt = (modified: number) => ({ ...blankRef('article', 'r-1'), title: 'A', pdf: 'r-1.pdf', added: 1, modified });
  it('shows the newer reference its own PDF, kept beside the one there, which stays byte for byte', async () => {
    const mine = new Uint8Array([9, 9, 9, 9, 9]);
    const theirs = new Uint8Array([1, 2, 3, 4, 5, 6]);
    // (place A: the library as it was moved to B, with the PDF it held then)
    const filesA = new Map([['r-1.pdf', theirs]]);
    const a = mk(filesA, libraryText({ ...emptyLibrary(), references: [refAt(1)] }));
    // (place B, here: only the reference's title was edited since, so its clock is ahead; its PDF is another file)
    const b = mk(new Map([['r-1.pdf', mine]]), libraryText({ ...emptyLibrary(), references: [{ ...refAt(50), title: 'A, edited' }] }));
    const lib = new Library(b, 0, 60_000);
    await lib.load();
    await lib.moveTo(a);
    expect([...filesA.get('r-1.pdf')!]).toEqual([...theirs]);
    const moved = parseLibrary(a.text!).references[0];
    expect(moved.title).toBe('A, edited');
    expect(moved.pdf).not.toBe('r-1.pdf');
    expect([...(await a.readFile(moved.pdf))!]).toEqual([...mine]);
  });
  it('keeps the copy beside it when moved there again, and writes nothing for a PDF that is the same', async () => {
    const mine = new Uint8Array([9, 9, 9, 9, 9]);
    const filesA = new Map([['r-1.pdf', new Uint8Array([1, 2, 3, 4, 5, 6])]]);
    const a = mk(filesA, libraryText({ ...emptyLibrary(), references: [refAt(1)] }));
    const b = mk(new Map([['r-1.pdf', mine]]), libraryText({ ...emptyLibrary(), references: [refAt(50)] }));
    const lib = new Library(b, 0, 60_000);
    await lib.load();
    await lib.moveTo(a);
    const first = parseLibrary(a.text!).references[0].pdf;
    a.writes.length = 0;
    await lib.moveTo(b);
    await lib.moveTo(a);
    expect(parseLibrary(a.text!).references[0].pdf).toBe(first);
    expect(a.writes).toEqual([]);
    const same = mk(new Map([['r-1.pdf', mine]]), libraryText({ ...emptyLibrary(), references: [refAt(1)] }));
    const lib2 = new Library(b, 0, 60_000);
    await lib2.load();
    await lib2.moveTo(same);
    expect(same.writes).toEqual([]);
  });
  it('keeps a PDF the other place has for a reference that is not older here', async () => {
    const theirs = new Uint8Array([1, 2, 3, 4, 5, 6]);
    const there = { ...emptyLibrary(), references: [refAt(80)] };
    const filesA = new Map([['r-1.pdf', theirs]]);
    const a = mk(filesA, libraryText(there));
    const b = mk(new Map([['r-1.pdf', new Uint8Array([9, 9, 9, 9, 9])]]), libraryText({ ...there, references: [refAt(5)] }));
    const lib = new Library(b, 0, 60_000);
    await lib.load();
    await lib.moveTo(a);
    expect([...filesA.get('r-1.pdf')!]).toEqual([...theirs]);
    expect(a.writes).toEqual([]);
  });
});

describe('Version History: a store call that stalls past the wait and then answers', () => {
  const bytes = (s: string) => new TextEncoder().encode(s);
  const opts = { keep: 10, days: 0, ext: 'cdxml' };
  const path = '/w/c.cdxml';
  const texts = async (v: Versions) => Promise.all((await v.list(path)).map(async (x) => new TextDecoder().decode((await v.read(path, x))!)));
  async function withWait<T>(f: () => Promise<T>): Promise<T> {
    const was = Versions.waitMs;
    Versions.waitMs = 40;
    try { return await f(); } finally { Versions.waitMs = was; }
  }
  it('does not write its old list over the list of the save that went ahead, nor leave its copy unlisted', () => withWait(async () => {
    const mem = memoryStore();
    let release: () => void = () => {};
    let stalled = false;
    // the first copy's write stalls past the wait, then finishes
    const store: KeepStore = { ...mem, put: (k, d) => (!stalled && !k.endsWith('index.json') ? (stalled = true, new Promise<void>((res) => { release = () => { void mem.put(k, d).then(res); }; })) : mem.put(k, d)) };
    let t = 1_700_000_000_000;
    const v = new Versions(store, () => (t += 61_000));
    const first = v.add(path, bytes('one'), 'saved', opts);
    await expect(first).rejects.toThrow(/too long/);
    const second = v.add(path, bytes('two'), 'saved', opts);
    setTimeout(() => release(), 20);
    expect(await second).toBe(true);
    await new Promise((r) => setTimeout(r, 30));
    expect(await texts(v)).toEqual(['two']);
    // (the copy that landed late is taken out again: nothing lists it)
    const files = (await mem.list(`versions/${fileKey(path)}`)).map((e) => e.name).filter((n) => n !== 'index.json');
    expect(files).toHaveLength(1);
  }));
  it('does not lose the save that follows when the list’s own write stalls and then lands', () => withWait(async () => {
    const mem = memoryStore();
    let release: () => void = () => {};
    let stalled = false;
    const store: KeepStore = { ...mem, put: (k, d) => (!stalled && k.endsWith('index.json') ? (stalled = true, new Promise<void>((res) => { release = () => { void mem.put(k, d).then(res); }; })) : mem.put(k, d)) };
    let t = 1_700_000_000_000;
    const v = new Versions(store, () => (t += 61_000));
    await expect(v.add(path, bytes('one'), 'saved', opts)).rejects.toThrow(/too long/);
    const second = v.add(path, bytes('two'), 'saved', opts);
    setTimeout(() => release(), 20);
    expect(await second).toBe(true);
    // (the stalled write has landed by now, if it is going to)
    await new Promise((r) => setTimeout(r, 40));
    expect(await texts(v)).toContain('two');
  }));
  it('never lists a version whose file is gone when the removal stalls', () => withWait(async () => {
    const mem = memoryStore();
    let t = 1_700_000_000_000;
    let hold = false;
    let release: () => void = () => {};
    // (the file is deleted at once, but the answer stalls)
    const store: KeepStore = { ...mem, remove: (k) => (hold && !k.endsWith('index.json') ? mem.remove(k).then(() => new Promise<void>((res) => { release = res; })) : mem.remove(k)) };
    const v = new Versions(store, () => (t += 61_000));
    await v.add(path, bytes('one'), 'saved', opts);
    const [kept] = await v.list(path);
    hold = true;
    await expect(v.remove(path, kept)).rejects.toThrow(/too long/);
    for (const x of await v.list(path)) expect(await v.read(path, x)).not.toBeNull();
    release();
  }));
});

describe('SI Project: a project folder nested too deeply to open again (web version)', () => {
  it('is refused when saved, as the reader refuses it, instead of writing a project file that will not open', () => {
    const deep = new MemoryFolder('Example');
    deep.files.set('project.json', strToU8('{}'));
    deep.files.set(`${'d/'.repeat(64)}a.txt`, strToU8('x'));
    expect(() => packMemory(deep)).toThrow(SiUnpackError);
    expect(() => packMemory(deep)).toThrow(/64 or more folders deep/);
    const ok = new MemoryFolder('Example');
    ok.files.set('project.json', strToU8('{}'));
    ok.files.set(`${'d/'.repeat(63)}a.txt`, strToU8('x'));
    expect(() => packMemory(ok)).not.toThrow();
  });
  it('is refused when its folder paths are too many for the reader’s limit', () => {
    const f = new MemoryFolder('Example');
    f.files.set('project.json', strToU8('{}'));
    f.files.set('a/b/c/d.txt', strToU8('x'));
    expect(() => packMemory(f, [], { planChars: 5 })).toThrow(/too many deeply nested folders/);
  });
});

describe('Command line: writing over a file that is there', () => {
  const folder = () => mkdtemp(join(tmpdir(), 'cw-1363-'));
  it('leaves the old file as it was when the write fails part way', async () => {
    const { writeNew } = await import('../src/cli/files');
    const dir = await folder();
    const path = join(dir, 'out.txt');
    await writeFile(path, 'previous output');
    async function* failing() { yield 'part of the new output'; throw new Error('No space left on device'); }
    await expect(writeNew(path, failing() as unknown as string, { overwrite: true, inputs: [] })).rejects.toThrow(/No space/);
    expect(await readFile(path, 'utf8')).toBe('previous output');
    expect((await readdir(dir)).filter((n) => n !== 'out.txt')).toEqual([]);
  }, 30_000);
  it('replaces it with the new output when the write goes through', async () => {
    const { writeNew } = await import('../src/cli/files');
    const dir = await folder();
    const path = join(dir, 'out.txt');
    await writeFile(path, 'previous output');
    await writeNew(path, 'new output', { overwrite: true, inputs: [] });
    expect(await readFile(path, 'utf8')).toBe('new output');
    expect(await readdir(dir)).toEqual(['out.txt']);
  }, 30_000);
  it('lets two writes of the same file in the same moment both go through, each removing only its own temporary file', async () => {
    const { replaceFile } = await import('../src/cli/files');
    const dir = await folder();
    const path = join(dir, 'out.txt');
    await writeFile(path, 'previous output');
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    try {
      await Promise.all([replaceFile(path, 'first'), replaceFile(path, 'second')]);
    } finally { now.mockRestore(); }
    expect(['first', 'second']).toContain(await readFile(path, 'utf8'));
    expect(await readdir(dir)).toEqual(['out.txt']);
  }, 30_000);
  it('keeps a file’s other names (a hard link) on the new contents, and its permissions', async () => {
    if (process.platform === 'win32') return;
    const { replaceFile } = await import('../src/cli/files');
    const dir = await folder();
    const path = join(dir, 'out.txt'), other = join(dir, 'other.txt');
    await writeFile(path, 'previous output');
    await chmod(path, 0o640);
    await link(path, other);
    await replaceFile(path, 'new output');
    expect(await readFile(other, 'utf8')).toBe('new output');
    expect((await stat(path)).mode & 0o777).toBe(0o640);
    // (and one with no other name: its permissions kept through the new file)
    const single = join(dir, 'single.txt');
    await writeFile(single, 'old');
    await chmod(single, 0o600);
    await replaceFile(single, 'new');
    expect((await stat(single)).mode & 0o777).toBe(0o600);
    expect(await readFile(single, 'utf8')).toBe('new');
  }, 30_000);
});

describe('Assistant: a proposed structure with a dative bond', () => {
  const answer = (smiles: string) => `Here it is.\n\`\`\`json\n${JSON.stringify({ actions: [{ type: 'structure', smiles }] })}\n\`\`\``;
  it('is kept as a proposal (N->[Cu] and [Cu]<-N)', () => {
    expect(parseAnswer(answer('N->[Cu]')).actions).toHaveLength(1);
    expect(parseAnswer(answer('[Cu]<-N')).actions).toHaveLength(1);
  });
  it('still leaves out a reaction arrow and markup', () => {
    expect(parseAnswer(answer('CC>>CC')).actions).toHaveLength(0);
    expect(parseAnswer(answer('C<b>C')).actions).toHaveLength(0);
  });
});

describe('Assistant: replacing the selected structure after the engine reads the SMILES', () => {
  const drawing = () => {
    const d = new Doc();
    let a = 0, b = 0, c = 0, e = 0;
    d.edit('Draw', () => {
      a = d.addAtom(0, 0).id; b = d.addAtom(14, 0).id; d.addBond(a, b);
      c = d.addAtom(60, 0).id; e = d.addAtom(74, 0).id; d.addBond(c, e);
    });
    return { d, a, b, c, e };
  };
  /** What the app does: the key before the wait, the key after it, and whether Replace may go on. */
  const replaceAfterWait = async (m: ReturnType<typeof drawing>, sel: Set<number>, pause: () => Promise<void>) => {
    const { replaceTargetKey } = await guards();
    const keyNow = () => replaceTargetKey(sel, [...sel].map((x) => m.d.fragmentOf(x)));
    const picked = keyNow();
    await pause();
    return picked === keyNow();
  };
  it('goes on when nothing changed', async () => {
    const m = drawing();
    const r = await changeWhileAwaiting((pause) => replaceAfterWait(m, new Set([m.a]), pause), () => {});
    expect(r.result).toBe(true);
  });
  it('stops when the selection changed meanwhile', async () => {
    const m = drawing();
    const sel = new Set([m.a]);
    const r = await changeWhileAwaiting((pause) => replaceAfterWait(m, sel, pause), () => { sel.add(m.c); });
    expect(r.result).toBe(false);
  });
  it('stops when a bond drawn meanwhile joins the selected structure to another, the selection the same', async () => {
    const m = drawing();
    const r = await changeWhileAwaiting((pause) => replaceAfterWait(m, new Set([m.a]), pause), () => { m.d.edit('Bond', () => { m.d.addBond(m.b, m.c); }); });
    expect(r.result).toBe(false);
  });
  it('is checked after the wait in the app', () => {
    const body = mainFunction('applyAssistantAction');
    const wait = body.indexOf('await chem.smilesToMol(a.smiles)');
    // (replaceTargetNow, which is replaceTargetKey and what those structures hold: #2590)
    expect(body.slice(0, wait)).toMatch(/const picked = replaceTargetNow\(\);/);
    expect(body.slice(wait)).toMatch(/picked !== replaceTargetNow\(\)/);
    expect(mainFunction('replaceTargetNow')).toMatch(/replaceTargetKey\(editor\.sel\.atoms/);
  });
});

describe('Newman Projection: recalculating after the look or turn was changed meanwhile', () => {
  type Shape = { link?: { key: string }; method?: string; source: string; kind: 'newman' | 'sawhorse'; turn: number; mark?: unknown; look: string };
  const made = (): Shape => ({ link: { key: 'k1' }, method: 'MMFF94s+', source: 'stable', kind: 'newman', turn: 0, look: 'plain' });
  it('keeps the look, turn and kind the projection has after the wait, not those from before it', async () => {
    const { newmanBasis, newmanAfterWait } = await guards();
    const shape = made();
    const r = await changeWhileAwaiting(async (pause) => {
      const basis = newmanBasis(shape);
      await pause();
      return newmanAfterWait(basis, shape);
    }, () => { shape.turn = 60; shape.look = 'bold'; shape.kind = 'sawhorse'; shape.mark = { color: '#000' }; });
    expect(r.result).toEqual({ kind: 'sawhorse', turn: 60, marked: true, look: 'bold' });
  });
  it('does not put its result over a projection whose method, source or structure changed meanwhile', async () => {
    const { newmanBasis, newmanAfterWait } = await guards();
    for (const change of [(s: Shape) => { s.method = '3-D engine'; }, (s: Shape) => { s.source = 'drawn'; }, (s: Shape) => { s.link = { key: 'k2' }; }, (s: Shape) => { s.link = undefined; }]) {
      const shape = made();
      const r = await changeWhileAwaiting(async (pause) => {
        const basis = newmanBasis(shape);
        await pause();
        return newmanAfterWait(basis, shape);
      }, () => change(shape));
      expect(r.result).toBeNull();
    }
  });
  it('is wired to the app’s recalculation, which no longer reads the turn and look from before the wait', () => {
    const body = mainFunction('redoNewman');
    const after = body.slice(body.indexOf('const conf ='));
    expect(after).toMatch(/newmanAfterWait\(basis, shape\.newman\)/);
    expect(after).not.toMatch(/turn: d\.turn/);
    expect(after).not.toMatch(/lookChoice\(d\.look\)/);
  });
});

describe('Newman Projection: recalculation waits on two slides that share shape ids', () => {
  it('keeps each drawing’s wait and step apart', async () => {
    const { PerDrawing } = await guards();
    const slideA = {}, slideB = {};
    const waits = new PerDrawing<string>();
    waits.set(slideA, 4, 'A waits');
    waits.set(slideB, 4, 'B waits');
    expect(waits.get(slideA, 4)).toBe('A waits');
    waits.delete(slideB, 4);
    expect(waits.has(slideB, 4)).toBe(false);
    expect(waits.get(slideA, 4)).toBe('A waits');
  });
});

describe('Newman Projection: editing one made with another method', () => {
  it('starts with the method the projection was made with', async () => {
    const { newmanMethodOf } = await guards();
    expect(newmanMethodOf('3-D engine', 'mmff')).toBe('engine');
    // (one made with xTB, which the app no longer runs, is edited with the 3-D engine)
    expect(newmanMethodOf('GFN2-xTB', 'mmff')).toBe('engine');
    expect(newmanMethodOf('MMFF94s+', 'engine')).toBe('mmff');
    expect(newmanMethodOf('as drawn', 'engine')).toBe('engine');
    expect(newmanMethodOf(undefined, 'mmff')).toBe('mmff');
  });
});

describe('NMR: Save to Library records the structure’s own file', () => {
  it('gives the file taken before the waits, not the one showing after a tab was switched', async () => {
    const { takenBefore } = await guards();
    let showing = 'Example.cdxml';
    const r = await changeWhileAwaiting((pause) => takenBefore(() => showing, pause), () => { showing = 'Other.cdxml'; });
    expect(r.result).toBe('Example.cdxml');
  });
  it('is how the app takes it', () => {
    expect(mainFunction('saveSpectraToLibrary')).toMatch(/await takenBefore\(\(\) => ws\.mainOf\(focusTab\(\)\)/);
  });
});

describe('Web version: AutoSave of an SI Project whose file stamp could not be read', () => {
  it('asks when the file is there now and no stamp was kept', async () => {
    const { webSavedOverCheck } = await guards();
    const now = { modified: 5, size: 10 };
    expect(webSavedOverCheck(null, now)).toBe('unknown');
    expect(webSavedOverCheck({ modified: 5, size: 10 }, now)).toBe(null);
    expect(webSavedOverCheck({ modified: 9000, size: 10 }, now)).toBe('changed');
    expect(webSavedOverCheck(null, null)).toBe(null);
  });
  it('asks when the stamp can’t be read now (an error that is not “not found”), and not when the file is gone', async () => {
    const { webSavedOverCheck, readWebStamp } = await guards();
    const kept = { modified: 5, size: 10 };
    const denied = await readWebStamp({ getFile: async () => { throw Object.assign(new Error('x'), { name: 'NotAllowedError' }); } });
    expect(denied).toEqual({ now: null, missing: false });
    expect(webSavedOverCheck(kept, denied.now, denied.missing)).toBe('unknown');
    const gone = await readWebStamp({ getFile: async () => { throw Object.assign(new Error('x'), { name: 'NotFoundError' }); } });
    expect(gone).toEqual({ now: null, missing: true });
    expect(webSavedOverCheck(kept, gone.now, gone.missing)).toBe(null);
    expect(await readWebStamp({ getFile: async () => ({ lastModified: 7, size: 3 }) })).toEqual({ now: { modified: 7, size: 3 } });
  });
});

describe('Insert ▸ Reference: the first time in a session', () => {
  it('goes on to list the references only when the drawing is still the one it began in', async () => {
    const { continueAfter } = await guards();
    let drawing = 'A';
    let loaded = false;
    const go = await changeWhileAwaiting((pause) => continueAfter(pause().then(() => { loaded = true; }), () => drawing !== 'A'), () => {});
    expect(go.result).toBe(true);
    expect(loaded).toBe(true);
    const left = await changeWhileAwaiting((pause) => continueAfter(pause(), () => drawing !== 'A'), () => { drawing = 'B'; });
    expect(left.result).toBe(false);
    // (a library that can't be read does not stop it)
    expect(await continueAfter(Promise.reject(new Error('no library')), () => false)).toBe(true);
  });
  it('is waited for before the references are listed, in Insert ▸ Reference, Insert ▸ Citation and the slide’s References box', () => {
    const body = mainFunction('insertReference');
    expect(body.indexOf('useLibrary()')).toBeGreaterThan(-1);
    expect(body.indexOf('useLibrary()')).toBeLessThan(body.indexOf('chooseRefsToInsert(groups()'));
    const cite = mainFunction('insertCitation');
    expect(cite.indexOf('useLibrary()')).toBeGreaterThan(-1);
    expect(cite.indexOf('useLibrary()')).toBeLessThan(cite.indexOf("refsBox.open("));
    const src = readFileSync(join(__dirname, '../src/main.ts'), 'utf8');
    expect(src).toMatch(/continueAfter\(useLibrary\(\)[^\n]*refsBox\.open\(slideBoxOnScreen\(box\), 'tick'\)/);
  });
});

describe('Workspace: a copy of a macro-enabled template', () => {
  it('is written as .xlsm, which keeps the macros', async () => {
    const { copyExtension } = await import('../src/workspace');
    expect(copyExtension('sheet', 'Template.xltm', true)).toBe('xlsm');
    expect(copyExtension('sheet', 'Template.xltx', false)).toBe('xlsx');
    expect(copyExtension('sheet', 'Book.xlsm', true)).toBe('xlsm');
    expect(copyExtension('drawing', 'a.png', true)).toBe('cdxml');
  });
});

describe('Analysis: Insert buttons after the structure changed', () => {
  it('uses the results only for the drawing version they were worked out for, restores counted', async () => {
    const { analysisCurrent } = await guards();
    const drawing = {};
    const a = { shown: drawing, version: 4, restores: 0 };
    expect(analysisCurrent(a, drawing, 4, 0)).toBe(true);
    expect(analysisCurrent(a, drawing, 5, 0)).toBe(false);
    expect(analysisCurrent(a, {}, 4, 0)).toBe(false);
    // (a restored version can bring the same version number round again for a different drawing)
    expect(analysisCurrent(a, drawing, 4, 1)).toBe(false);
  });
  it('guards every button that reads the stored analysis, not only HRMS and Elemental Analysis', () => {
    const src = readFileSync(join(__dirname, '../src/main.ts'), 'utf8');
    const at = src.indexOf("const [kind, n] = b.dataset.insert!.split(':');");
    const guard = src.indexOf('analysisCurrent(lastAnalysis', at);
    expect(guard).toBeGreaterThan(at);
    expect(src.slice(at, guard)).not.toMatch(/kind === 'hrms'/);
    expect(guard).toBeLessThan(src.indexOf("if (kind === 'formula')", at));
    expect(src.slice(guard, guard + 300)).toContain('calculated again');
  });
});

describe('Attach Descriptors: both ions of a grouped salt picked', () => {
  it('makes one set of descriptors for the whole salt, whichever ion was picked first', async () => {
    const { oneBySalt } = await guards();
    const cation = new Set([1, 2, 3]), anion = new Set([4]), other = new Set([9]);
    const salt = new Set([1, 2, 3, 4]);
    const saltOf = (id: number) => (id === 9 ? new Set([9]) : salt);
    expect(oneBySalt([cation, anion, other], saltOf)).toEqual([salt, other]);
    expect(oneBySalt([anion, cation], saltOf)).toEqual([salt]);
    expect(oneBySalt([anion], saltOf)).toEqual([salt]);
  });
  it('keeps two salts apart', async () => {
    const { oneBySalt } = await guards();
    const saltA = new Set([1, 2]), saltB = new Set([5, 6]);
    const saltOf = (id: number) => (id < 5 ? saltA : saltB);
    const picks = [new Set([2]), new Set([6]), new Set([1]), new Set([5])];
    expect(oneBySalt(picks, saltOf)).toEqual([saltA, saltB]);
    expect(oneBySalt([...picks].reverse(), saltOf)).toEqual([saltB, saltA]);
  });
});

describe('Problems list: an empty spreadsheet after another file', () => {
  it('is checked again when nothing has been checked yet, even though its list is empty', async () => {
    const { fileChecksUnchanged } = await guards();
    expect(fileChecksUnchanged(null, '', true)).toBe(false);
    expect(fileChecksUnchanged('', '', true)).toBe(true);
    expect(fileChecksUnchanged('a', 'a', false)).toBe(false);
    expect(fileChecksUnchanged('a', 'b', true)).toBe(false);
  });
});

describe('Windows: dialogs opened and closed again', () => {
  it('are not kept in the list of opened windows once they are out of the page', async () => {
    const { OpenedWindows } = await guards();
    const set = new OpenedWindows();
    const a = document.createElement('div'), b = document.createElement('div');
    document.body.append(a);
    set.add(a);
    a.remove();
    document.body.append(b);
    set.add(b);
    expect([...set]).toEqual([b]);
  });
});

describe('Build: the Office schemas kept between runs', () => {
  it('are fetched again unless the folder holds those of the download the script expects', async () => {
    const scriptAt = '../scripts/fetch-ooxml-schemas.mjs';
    const script = await import(/* @vite-ignore */ scriptAt) as { schemasAreCurrent?: (dir: string, sha: string) => boolean };
    const dir = await mkdtemp(join(tmpdir(), 'cw-1363-'));
    await writeFile(join(dir, 'wml.xsd'), '<x/>');
    // (schemas left by an earlier version of the script have no mark)
    expect(script.schemasAreCurrent?.(dir, 'abc')).toBe(false);
    await writeFile(join(dir, 'source.sha256'), 'old\n');
    expect(script.schemasAreCurrent?.(dir, 'abc')).toBe(false);
    await writeFile(join(dir, 'source.sha256'), 'abc\n');
    expect(script.schemasAreCurrent?.(dir, 'abc')).toBe(true);
  });
  it('are fetched with a time limit, and the workflow takes no cache made by an earlier script', () => {
    expect(readFileSync(join(__dirname, '../scripts/fetch-ooxml-schemas.mjs'), 'utf8')).toContain('AbortSignal.timeout(');
    expect(readFileSync(join(__dirname, '../.github/workflows/ci.yml'), 'utf8')).not.toContain('restore-keys: ooxml-schemas-');
  });
});
