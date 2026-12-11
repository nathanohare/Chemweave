// @vitest-environment jsdom
//
// Issue #521: deleting a reference from My Library said "Undo in the file brings it back", but the
// library has no Undo, so the reference, its tags, collections and PDF link were lost. The
// References window now has Undo Delete for it, which puts the whole record back.

import { describe, expect, it, vi } from 'vitest';

const notes: string[] = [];
vi.mock('../src/ui/ask', () => ({ ask: vi.fn(async (_t: string, _f: unknown, o?: { note?: string }) => { notes.push(o?.note ?? ''); return {}; }) }));

import { ReferencesDialog } from '../src/ui/references-dialog';
import { libraryHolder, type LibraryRefsHost } from '../src/ui/library-refs';
import { Library, type LibraryPlace } from '../src/library/library-store';
import { mergeLibraries, type LibReference } from '../src/library/library';
import { blankRef } from '../src/document/references';

(HTMLDialogElement.prototype as unknown as { showModal: () => void }).showModal = function (this: HTMLDialogElement) { this.open = true; };
(HTMLDialogElement.prototype as unknown as { close: () => void }).close = function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); };
(HTMLElement.prototype as unknown as { scrollIntoView: () => void }).scrollIntoView ??= () => {};

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const place = (): LibraryPlace => ({
  async read() { return null; }, async write() {}, async readFile() { return null; }, async writeFile() {}, async removeFile() {},
  async where() { return 'memory'; }, async filePath() { return null; },
} as unknown as LibraryPlace);
const host = { files: () => [], pickPdf: async () => null, openFile: async () => {}, styleChanged: () => {}, location: async () => {}, flash: () => {}, zotero: { read: async () => null, write: async () => {} }, get: async () => '' } as unknown as LibraryRefsHost;
const ref = (id: string, over: Partial<LibReference> = {}): LibReference => ({ ...blankRef('article', id), title: `Title ${id}`, year: '2020', authors: ['Doe, Jane'], added: 1, modified: 1, ...over });

describe('#521: deleting a My Library reference can be undone', () => {
  it('does not promise file Undo, and Undo Delete brings the reference back with its tags, collections and PDF', async () => {
    const lib = new Library(place(), 0);
    await lib.load();
    const kept = ref('B');
    const rich = ref('A', { tags: ['review'], collections: ['k1'], pdf: 'A.pdf' });
    lib.change((l) => ({ ...l, collections: [{ id: 'k1', name: 'Reviews', kind: 'references', modified: 1 }], references: [rich, kept] }));
    const before = lib.now.references[0];
    const h = libraryHolder(lib, host);
    document.body.replaceChildren();
    notes.length = 0;
    const w = new ReferencesDialog({ holders: () => [h], current: () => null, flash: () => {}, pickFile: async () => null });
    void w.open(null, h.key);
    const d = document.querySelector<HTMLDialogElement>('dialog.refs-dialog')!;
    d.querySelector<HTMLTableRowElement>('tr[data-id="A"]')!.click();
    const button = (label: string) => [...d.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === label)!;
    expect(button('Undo Delete').hidden).toBe(true);
    button('Delete…').click();
    await tick();
    expect(notes[0]).not.toMatch(/Undo in the file/);
    expect(notes[0]).toMatch(/Undo Delete/);
    expect(lib.now.references.map((r) => r.id)).toEqual(['B']);
    expect(lib.now.deleted.A).toBeDefined();
    expect(button('Undo Delete').hidden).toBe(false);
    button('Undo Delete').click();
    const back = lib.now.references.find((r) => r.id === 'A')!;
    expect(lib.now.references.map((r) => r.id)).toEqual(['A', 'B']);
    expect(back.tags).toEqual(['review']);
    expect(back.collections).toEqual(['k1']);
    expect(back.pdf).toBe('A.pdf');
    expect(back.title).toBe(before.title);
    expect(lib.now.deleted.A).toBeUndefined();
    // a copy saved elsewhere while it was gone does not delete it again
    const elsewhere = { ...lib.now, references: [kept], deleted: { A: before.modified + 1 } };
    expect(mergeLibraries(lib.now, elsewhere).references.some((r) => r.id === 'A')).toBe(true);
    expect(button('Undo Delete').hidden).toBe(true);
  });
  it('Undo Delete brings back each Delete in turn, the latest first, passing over one already back', async () => {
    const lib = new Library(place(), 0);
    await lib.load();
    lib.change((l) => ({ ...l, references: [ref('A'), ref('B'), ref('C')] }));
    const h = libraryHolder(lib, host);
    document.body.replaceChildren();
    const w = new ReferencesDialog({ holders: () => [h], current: () => null, flash: () => {}, pickFile: async () => null });
    void w.open(null, h.key);
    const d = document.querySelector<HTMLDialogElement>('dialog.refs-dialog')!;
    const button = (label: string) => [...d.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === label)!;
    const del = async (id: string) => { d.querySelector<HTMLTableRowElement>(`tr[data-id="${id}"]`)!.click(); button('Delete…').click(); await tick(); };
    await del('A');
    await del('B');
    await del('C');
    expect(lib.now.references).toHaveLength(0);
    // C put back another way (pasted in again): its Undo Delete has nothing left to do
    lib.change((l) => ({ ...l, references: [ref('C')] }));
    button('Undo Delete').click();
    expect(lib.now.references.map((r) => r.id).sort()).toEqual(['B', 'C']);
    button('Undo Delete').click();
    expect(lib.now.references.map((r) => r.id).sort()).toEqual(['A', 'B', 'C']);
    expect(button('Undo Delete').hidden).toBe(true);
  });
});

describe('Undo Delete after the same reference was put back under another id', () => {
  // (a reference is the same one by its DOI: Crossref, "DOI display guidelines", one DOI names one work)
  it('does not add it a second time', async () => {
    const { restoreRefs, emptyLibrary } = await import('../src/library/library');
    const old = ref('A', { doi: '10.1000/example.1' });
    const lib = { ...emptyLibrary(), references: [ref('A2', { doi: '10.1000/EXAMPLE.1' })] };
    const back = restoreRefs(lib, [{ ref: old, at: 0 }]);
    expect(back.references.map((r) => r.id)).toEqual(['A2']);
  });
});
