// @vitest-environment jsdom
//
// App shell low-severity fixes (batch 1363): the Library moved back, Version History's list after a
// stalled store call, overwriting a file from the command line, the Assistant's dative bonds and
// replacement, Newman projections, NMR ▸ Save to Library, web AutoSave, Insert ▸ Reference, macro-enabled
// template copies, the Analysis panel's insert buttons, grouped salts, the empty spreadsheet's problems
// and the list of opened windows.

import { describe, expect, it } from 'vitest';
import { mkdtemp, readFile, writeFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { Versions } from '../src/keep/versions';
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
  const at = src.search(new RegExp(`^(?:async )?function ${name}\\b`, 'm'));
  if (at < 0) throw new Error(`${name} is not in main.ts`);
  const end = src.indexOf('\n}\n', at);
  return src.slice(at, end + 3);
}

describe('Library: moving a library back to a place that holds an older copy of a PDF', () => {
  const mk = (files: Map<string, Uint8Array>, text: string | null) => {
    const p = {
      text,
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
  it('writes the newer PDF over the older one the other place kept for the same reference', async () => {
    const oldBytes = new Uint8Array([1, 2, 3, 4, 5, 6]);
    const newBytes = new Uint8Array([9, 9, 9, 9, 9]);
    // (place A kept the library as it was when it was moved to B: the reference as it was, with its first PDF)
    const first = { ...emptyLibrary(), references: [{ ...blankRef('article', 'r-1'), title: 'A', pdf: 'r-1.pdf', added: 1, modified: 1 }] };
    const filesA = new Map([['r-1.pdf', oldBytes]]);
    const a = mk(filesA, libraryText(first));
    // (place B: the PDF was replaced there afterwards, so the reference is newer)
    const filesB = new Map([['r-1.pdf', newBytes]]);
    const b = mk(filesB, libraryText({ ...first, references: [{ ...first.references[0], modified: 50 }] }));
    const lib = new Library(b, 0, 60_000);
    await lib.load();
    await lib.moveTo(a);
    expect(lib.place).toBe(a);
    expect([...filesA.get('r-1.pdf')!]).toEqual([...newBytes]);
    expect(parseLibrary(a.text!).references[0].modified).toBe(50);
  });
  it('still keeps a PDF the other place has for a reference that is not older here', async () => {
    const theirs = new Uint8Array([1, 2, 3, 4, 5, 6]);
    const ours = new Uint8Array([9, 9, 9, 9, 9]);
    const there = { ...emptyLibrary(), references: [{ ...blankRef('article', 'r-1'), title: 'A', pdf: 'r-1.pdf', added: 1, modified: 80 }] };
    const filesA = new Map([['r-1.pdf', theirs]]);
    const a = mk(filesA, libraryText(there));
    const b = mk(new Map([['r-1.pdf', ours]]), libraryText({ ...there, references: [{ ...there.references[0], modified: 5 }] }));
    const lib = new Library(b, 0, 60_000);
    await lib.load();
    await lib.moveTo(a);
    expect([...filesA.get('r-1.pdf')!]).toEqual([...theirs]);
  });
});

describe('Version History: a store call that stalls past the wait and then answers', () => {
  const bytes = (s: string) => new TextEncoder().encode(s);
  const opts = { keep: 10, days: 0, ext: 'cdxml' };
  it('does not write its old list over the list of the save that went ahead', async () => {
    const was = Versions.waitMs;
    Versions.waitMs = 40;
    try {
      const mem = memoryStore();
      let release: () => void = () => {};
      let stalled = false;
      // the first copy's write stalls past the wait, then finishes
      const store: KeepStore = { ...mem, put: (k, d) => (!stalled && !k.endsWith('index.json') ? (stalled = true, new Promise<void>((res) => { release = () => { void mem.put(k, d).then(res); }; })) : mem.put(k, d)) };
      let t = 1_700_000_000_000;
      const v = new Versions(store, () => (t += 61_000));
      const first = v.add('/w/c.cdxml', bytes('one'), 'saved', opts);
      await expect(first).rejects.toThrow(/too long/);
      expect(await v.add('/w/c.cdxml', bytes('two'), 'saved', opts)).toBe(true);
      release();
      await new Promise((r) => setTimeout(r, 50));
      const kept = await v.list('/w/c.cdxml');
      const texts = await Promise.all(kept.map(async (x) => new TextDecoder().decode((await v.read('/w/c.cdxml', x))!)));
      expect(texts).toEqual(['two']);
    } finally { Versions.waitMs = was; }
  });
});

describe('Command line: writing over a file that is there', () => {
  it('leaves the old file as it was when the write fails part way', async () => {
    const { writeNew } = await import('../src/cli/files');
    const dir = await mkdtemp(join(tmpdir(), 'cw-1363-'));
    const path = join(dir, 'out.txt');
    await writeFile(path, 'previous output');
    async function* failing() { yield 'part of the new output'; throw new Error('No space left on device'); }
    await expect(writeNew(path, failing() as unknown as string, { overwrite: true, inputs: [] })).rejects.toThrow(/No space/);
    expect(await readFile(path, 'utf8')).toBe('previous output');
    expect((await readdir(dir)).filter((n) => n !== 'out.txt')).toEqual([]);
  }, 30_000);
  it('replaces it with the new output when the write goes through', async () => {
    const { writeNew } = await import('../src/cli/files');
    const dir = await mkdtemp(join(tmpdir(), 'cw-1363-'));
    const path = join(dir, 'out.txt');
    await writeFile(path, 'previous output');
    await writeNew(path, 'new output', { overwrite: true, inputs: [] });
    expect(await readFile(path, 'utf8')).toBe('new output');
    expect(await readdir(dir)).toEqual(['out.txt']);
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
  it('sees that the selection changed while it waited', async () => {
    const { selectionKey } = await guards();
    expect(selectionKey(new Set([3, 1, 2]))).toBe(selectionKey([1, 2, 3]));
    expect(selectionKey(new Set([1, 2]))).not.toBe(selectionKey(new Set([1, 2, 7])));
  });
  it('is checked after the wait in the app', () => {
    const body = mainFunction('applyAssistantAction');
    const wait = body.indexOf('await chem.smilesToMol(a.smiles)');
    expect(body.slice(0, wait)).toMatch(/selectionKey\(editor\.sel\.atoms\)/);
    expect(body.slice(wait)).toMatch(/!== selectionKey\(editor\.sel\.atoms\)/);
  });
});

describe('Newman Projection: recalculating after the look or turn was changed meanwhile', () => {
  it('draws the result with the projection as it is after the wait, not as it was before', () => {
    const body = mainFunction('redoNewman');
    const after = body.slice(body.indexOf('const conf ='));
    expect(after).not.toMatch(/turn: d\.turn/);
    expect(after).not.toMatch(/lookChoice\(d\.look\)/);
    expect(after).toMatch(/shape\.newman/);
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
    expect(newmanMethodOf('GFN2-xTB', 'mmff')).toBe('xtb');
    expect(newmanMethodOf('MMFF94s+', 'xtb')).toBe('mmff');
    expect(newmanMethodOf('as drawn', 'xtb')).toBe('xtb');
    expect(newmanMethodOf(undefined, 'mmff')).toBe('mmff');
  });
});

describe('NMR: Save to Library records the structure’s own file', () => {
  it('takes the file before it waits for the library and the structure’s weight', () => {
    const body = mainFunction('saveSpectraToLibrary');
    expect(body.indexOf('ws.mainOf(focusTab())')).toBeGreaterThan(-1);
    expect(body.indexOf('ws.mainOf(focusTab())')).toBeLessThan(body.indexOf('await'));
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
});

describe('Insert ▸ Reference: the first time in a session', () => {
  it('reads the saved library before it lists the references', () => {
    const body = mainFunction('insertReference');
    const lib = body.indexOf('useLibrary()');
    expect(lib).toBeGreaterThan(-1);
    expect(lib).toBeLessThan(body.indexOf('chooseRefsToInsert(groups()'));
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
  it('uses the numbers only for the drawing version they were worked out for', async () => {
    const { analysisCurrent } = await guards();
    const drawing = {};
    expect(analysisCurrent({ shown: drawing, version: 4 }, drawing, 4)).toBe(true);
    expect(analysisCurrent({ shown: drawing, version: 4 }, drawing, 5)).toBe(false);
    expect(analysisCurrent({ shown: drawing, version: 4 }, {}, 4)).toBe(false);
  });
});

describe('Attach Descriptors: both ions of a grouped salt picked', () => {
  it('makes one set of descriptors for the salt', async () => {
    const { oneBySalt } = await guards();
    const cation = new Set([1, 2, 3]), anion = new Set([4]), other = new Set([9]);
    const salt = new Set([1, 2, 3, 4]);
    const saltOf = (id: number) => (id === 9 ? new Set([9]) : salt);
    expect(oneBySalt([cation, anion, other], saltOf)).toEqual([cation, other]);
    expect(oneBySalt([anion, cation], saltOf)).toEqual([anion]);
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
