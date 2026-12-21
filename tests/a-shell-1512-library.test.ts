// @vitest-environment jsdom
//
// A library file that is there but can't be read as a library (cut short, another program's file,
// from a newer version) is never taken for an empty library: the window says why, nothing is saved
// over it, and Library Location doesn't move an empty library in its stead. A missing file is a
// new library, a blank one is not. The same for the Knowledge Base's imported tables. And the guide names the library's
// files as the app does.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { emptyLibrary, libraryText, parseLibrary, type LibReference } from '../src/library/library';
import { ATTACHMENTS_FOLDER, LIBRARY_FILE, Library, storePlace, type LibraryPlace } from '../src/library/library-store';
import { getText, memoryStore, putText } from '../src/keep/store';
import { blankRef } from '../src/document/references';
import { CompoundLibraryWindow, type CompoundLibraryHost } from '../src/ui/compound-library';
import { KnowledgeBaseWindow, type KnowledgeBaseHost } from '../src/ui/knowledge-base';

vi.mock('../src/render/picture', () => ({ recordPicture: () => ({}), pictureSvg: () => '<svg xmlns="http://www.w3.org/2000/svg"/>' }));

beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
});
afterEach(() => { for (const d of document.querySelectorAll('dialog')) d.remove(); });

const ref = (id: string): LibReference => ({ ...blankRef('article', id), title: `Title ${id}`, doi: `10.1/${id}`, added: 1, modified: 1 });
const whole = libraryText({ ...emptyLibrary(), references: [ref('r-1'), ref('r-2')] });

/** A place holding one file's text. */
function place(text: string | null): LibraryPlace & { text: string | null; writes: number; full: boolean } {
  const p = {
    text, writes: 0, full: false,
    read: async () => p.text,
    write: async (t: string) => { if (p.full) throw new Error('disk full'); p.writes++; p.text = t; },
    readFile: async () => null, writeFile: async () => {}, removeFile: async () => {}, where: async () => 'Example Lab', filePath: async () => null,
  };
  return p;
}

const UNREADABLE: [string, string, RegExp][] = [
  ['cut short', whole.slice(0, 200), /damaged/],
  ['filled with zeros by a power cut', '\0'.repeat(64), /damaged/],
  ['a JSON list, not a library', '[1, 2]', /damaged/],
  ['another program\'s JSON', '{"name": "example", "scripts": {}}', /not a library/],
  ['from a newer version', JSON.stringify({ version: 2, references: [] }), /newer version/],
];

describe('a library file that can\'t be read as a library', () => {
  for (const [what, text, why] of UNREADABLE) {
    it(`${what}: opening and reading it again say so, a change is not saved over it, and it is not moved`, async () => {
      const here = place(text), there = place(null);
      const lib = new Library(here, 1e6, 1e9);
      await lib.load();
      expect(lib.problem).toMatch(/^Your library could not be read: /);
      expect(lib.problem).toMatch(why);
      await lib.reload();
      expect(lib.problem).toMatch(why);
      await expect(lib.moveTo(there)).rejects.toThrow(/not moved, because it could not be read where it is kept now/);
      // (a change made then fails to save, which puts its own message in place of the read's: still not moved)
      lib.change((l) => ({ ...l, references: [ref('r-3')] }));
      await lib.saveNow();
      expect(lib.problem).toMatch(/^Your library could not be saved: /);
      await expect(lib.moveTo(there)).rejects.toThrow(/not moved, because it could not be read where it is kept now/);
      expect(lib.place).toBe(here);
      expect([here.text, here.writes, there.text, there.writes]).toEqual([text, 0, null, 0]);
      // the file is whole again (the cloud folder caught up): the change made meanwhile joins it, and it can be moved
      here.text = whole;
      await lib.moveTo(there);
      expect(parseLibrary(there.text).references.map((r) => r.id).sort()).toEqual(['r-1', 'r-2', 'r-3']);
    });
  }

  it('damaged after it was opened: reading it again keeps what is here and says so', async () => {
    const here = place(whole);
    const lib = new Library(here, 1e6, 1e9);
    await lib.load();
    here.text = whole.slice(0, 200);
    await lib.reload();
    expect(lib.problem).toMatch(/could not be read: .*damaged/);
    expect(lib.now.references).toHaveLength(2);
  });

  it('a damaged library in the new place is not written over by a move there', async () => {
    const here = place(whole), there = place(whole.slice(0, 200));
    const lib = new Library(here, 1e6, 1e9);
    await expect(lib.moveTo(there)).rejects.toThrow(/the library already in the new place could not be read \(.*damaged/);
    expect(there.text).toBe(whole.slice(0, 200));
    expect(lib.place).toBe(here);
  });

  it('no file is a new library with nothing to say', async () => {
    for (const text of [null]) {
      const here = place(text);
      const lib = new Library(here, 1e6, 1e9);
      await lib.load();
      await lib.reload();
      expect(lib.problem).toBe('');
      lib.change((l) => ({ ...l, references: [ref('r-1')] }));
      await lib.saveNow();
      expect(parseLibrary(here.text).references.map((r) => r.id)).toEqual(['r-1']);
    }
  });

  it('a library that can be read but not written (a full drive) can still be moved, whole', async () => {
    const here = place(whole), there = place(null);
    const lib = new Library(here, 1e6, 1e9);
    await lib.load();
    here.full = true;
    lib.change((l) => ({ ...l, references: [...l.references, ref('r-3')] }));
    await lib.saveNow();
    expect(lib.problem).toMatch(/disk full/);
    await lib.moveTo(there);
    expect(parseLibrary(there.text).references.map((r) => r.id).sort()).toEqual(['r-1', 'r-2', 'r-3']);
    expect(lib.problem).toBe('');
  });

  it('the app\'s own store (the web version\'s too): said, and left as it is', async () => {
    const store = memoryStore();
    await putText(store, 'library/library.json', whole.slice(0, 200));
    const lib = new Library(storePlace(store), 1e6, 1e9);
    await lib.load();
    expect(lib.problem).toMatch(/could not be read: .*damaged/);
    lib.change((l) => ({ ...l, references: [ref('r-3')] }));
    await lib.saveNow();
    expect(await getText(store, 'library/library.json')).toBe(whole.slice(0, 200));
  });

  it('the Compound Library window says why, and not that there are no compounds yet', async () => {
    const window = async (text: string | null) => {
      const host = { flash: vi.fn(), insertsInto: () => 'the drawing', picture: () => null, fileName: () => null } as unknown as CompoundLibraryHost;
      await new CompoundLibraryWindow(new Library(place(text), 1e6, 1e9), host).open([]);
      const d = [...document.querySelectorAll('dialog.compound-library')].pop()!;
      const problem = d.querySelector<HTMLElement>('.refs-warning')!;
      return { rows: d.querySelector('tbody')!.textContent!, problem: problem.hidden ? '' : problem.textContent! };
    };
    const bad = await window(whole.slice(0, 200));
    expect(bad.problem).toMatch(/could not be read: .*damaged/);
    expect(bad.rows).not.toContain('No compounds yet');
    const fresh = await window(null);
    expect(fresh.problem).toBe('');
    expect(fresh.rows).toContain('No compounds yet');
  });
});

describe('Knowledge Base: imported tables that can\'t be read', () => {
  const open = async (readImported: () => Promise<string | null>) => {
    const flash = vi.fn(), writeImported = vi.fn(async () => {});
    const host = { flash, readImported, writeImported, pickTable: async () => null, copyText: async () => true, openUrl: () => {}, canonical: async () => null } as unknown as KnowledgeBaseHost;
    await new KnowledgeBaseWindow(host).open();
    await vi.waitFor(() => expect(document.querySelector('dialog')).toBeTruthy());
    return { said: flash.mock.calls.map((c) => String(c[0])).join(' '), writeImported };
  };

  it('damaged, not a list, or not readable: the window says so when it opens, and writes nothing', async () => {
    for (const read of [async () => '[{"id": "user-te', async () => '{"id": 1}', async () => { throw new Error('locked'); }]) {
      const got = await open(read);
      expect(got.said).toMatch(/tables you imported could not be read/);
      expect(got.writeImported).not.toHaveBeenCalled();
    }
  });

  it('none kept, or a blank file, says nothing', async () => {
    for (const read of [async () => null, async () => '', async () => '\n', async () => '[]']) expect((await open(read)).said).toBe('');
  });
});

it('the guide names the library\'s file and PDFs folder as the app writes them', () => {
  const guide = readFileSync(join(__dirname, '../docs/guide/libraries.md'), 'utf8');
  expect(guide).toContain(`\`${LIBRARY_FILE}\``);
  expect(guide).toContain(`\`${ATTACHMENTS_FOLDER}\``);
});
