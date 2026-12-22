// Medium findings from coordination batch #811: My Library's location and Zotero sync.
import { describe, it, expect } from 'vitest';
import { cleanCompound, parseLibrary, type LibCompound } from '../src/library/library';
import { Library, type LibraryPlace } from '../src/library/library-store';

const cpd = (id: string, smiles: string): LibCompound => cleanCompound({ id, smiles, molfile: '', label: '', modified: 1, added: 1 })!;

function place(writable = true) {
  const p = {
    text: null as string | null,
    async read() { return p.text; },
    async write(t: string) { if (!writable) throw new Error('Access is denied'); p.text = t; },
    async readFile() { return null; }, async writeFile() {}, async removeFile() {},
    async where() { return 'memory'; }, async filePath() { return null; },
  };
  return p as typeof p & LibraryPlace;
}

describe('Library Location', () => {
  it('moving to a folder that can’t be written says so and keeps the library where it was', async () => {
    const here = place();
    const lib = new Library(here, 0, 60_000);
    await lib.load();
    lib.change((d) => ({ ...d, compounds: [cpd('c1', 'CCO')] }));
    await lib.saveNow();
    const there = place(false);
    await expect(lib.moveTo(there)).rejects.toThrow(/not moved.*Access is denied.*still kept where it was/);
    expect(lib.place).toBe(here);
    expect(lib.problem).toBe('');
    // and it still saves there
    lib.change((d) => ({ ...d, compounds: [...d.compounds, cpd('c2', 'CCN')] }));
    await lib.saveNow();
    expect(parseLibrary(here.text!).compounds.map((c) => c.id).sort()).toEqual(['c1', 'c2']);
  });
});

describe('Sync with Zotero', () => {
  const item = (key: string, version: number, collections: string[]) => ({ key, version, data: { itemType: 'journalArticle', title: 'T', collections } });
  const col = (key: string, name: string) => ({ key, data: { name } });
  it('syncing another Zotero library keeps the collections brought in from the first', async () => {
    const { applyZotero } = await import('../src/library/online');
    const { emptyLibrary } = await import('../src/library/library');
    const mine = { library: 'users/1', key: 'k', version: 0 };
    const group = { library: 'groups/2', key: 'k', version: 0 };
    const first = applyZotero(emptyLibrary(), { collections: [col('AAA', 'Reading')], items: [item('I1', 1, ['AAA'])] }, mine).lib;
    expect(first.collections.map((c) => c.id)).toEqual(['z-AAA']);
    const second = applyZotero(first, { collections: [col('BBB', 'Group papers')], items: [item('I2', 1, ['BBB'])] }, group).lib;
    expect(second.collections.map((c) => c.id).sort()).toEqual(['z-AAA', 'z-BBB']);
    expect(second.deleted['z-AAA']).toBeUndefined();
    // and a collection gone from the same library is still marked deleted
    const third = applyZotero(second, { collections: [], items: [] }, { ...mine, version: 1 }).lib;
    expect(third.collections.map((c) => c.id)).toEqual(['z-BBB']);
    expect(third.deleted['z-AAA']).toBeDefined();
  });

  it('a collection saved before the library was recorded is kept when a reference in it is the other library’s', async () => {
    const { applyZotero } = await import('../src/library/online');
    const { emptyLibrary } = await import('../src/library/library');
    const mine = { library: 'users/1', key: 'k', version: 0 };
    const first = applyZotero(emptyLibrary(), { collections: [col('AAA', 'Reading')], items: [item('I1', 1, ['AAA'])] }, mine).lib;
    const old = { ...first, collections: first.collections.map(({ zotero: _, ...c }) => c) };
    const second = applyZotero(old, { collections: [], items: [] }, { library: 'groups/2', key: 'k', version: 0 }).lib;
    expect(second.collections.map((c) => c.id)).toEqual(['z-AAA']);
  });

  it('a collection saved before the library was recorded, with no reference in it, is kept when another library is linked', async () => {
    const { applyZotero, UNKNOWN_LIBRARY } = await import('../src/library/online');
    const { emptyLibrary } = await import('../src/library/library');
    const mine = { library: 'users/1', key: 'k', version: 0 };
    const first = applyZotero(emptyLibrary(), { collections: [col('AAA', 'Reading')], items: [] }, mine).lib;
    const old = { ...first, collections: first.collections.map(({ zotero: _, ...c }) => c) };
    // (a library just linked can't tell the empty collection from its own, so it stays)
    const other = applyZotero(old, { collections: [], items: [] }, { library: 'groups/2', key: 'k', version: 0 }, Date.now(), 'users/1').lib;
    expect(other.collections.map((c) => c.id)).toEqual(['z-AAA']);
    expect(other.deleted['z-AAA']).toBeUndefined();
    // (recorded as no known library's, so the second library's next sync keeps it too)
    expect(other.collections[0].zotero).toBe(UNKNOWN_LIBRARY);
    const next = applyZotero(other, { collections: [], items: [] }, { library: 'groups/2', key: 'k', version: 4 }).lib;
    expect(next.collections.map((c) => c.id)).toEqual(['z-AAA']);
    // (a sync that brings it in again records it as that library's, and a later one deletes it once Zotero has it no more)
    const again = applyZotero(old, { collections: [col('AAA', 'Reading')], items: [] }, { ...mine, version: 3 }).lib;
    expect(again.collections[0].zotero).toBe('users/1');
    const gone = applyZotero(again, { collections: [], items: [] }, { ...mine, version: 3 }).lib;
    expect(gone.collections).toEqual([]);
    // (nothing says it is this library's: never deleted on a guess)
    const unsure = applyZotero(old, { collections: [], items: [] }, { ...mine, version: 3 }).lib;
    expect(unsure.collections.map((c) => c.id)).toEqual(['z-AAA']);
  });

  it('a collection saved before the library was recorded is kept after Disconnect Zotero and linking another library', async () => {
    const { applyZotero, UNKNOWN_LIBRARY } = await import('../src/library/online');
    const { emptyLibrary } = await import('../src/library/library');
    const mine = { library: 'users/1', key: 'k', version: 0 };
    const first = applyZotero(emptyLibrary(), { collections: [col('AAA', 'Reading'), col('PPP', 'Parent')], items: [] }, mine).lib;
    const old = { ...first, collections: first.collections.map(({ zotero: _, ...c }) => c) };
    // (Disconnect Zotero, then another library linked: the library synced last is not known)
    const group = { library: 'groups/2', key: 'k', version: 0 };
    const other = applyZotero(old, { collections: [], items: [] }, group, Date.now(), null).lib;
    expect(other.collections.map((c) => c.id).sort()).toEqual(['z-AAA', 'z-PPP']);
    // (recorded as no library's, so the second library's next sync doesn't take them for its own)
    expect(other.collections.every((c) => c.zotero === UNKNOWN_LIBRARY)).toBe(true);
    const next = applyZotero(other, { collections: [], items: [] }, { ...group, version: 4 }, Date.now(), 'groups/2').lib;
    expect(next.collections.map((c) => c.id).sort()).toEqual(['z-AAA', 'z-PPP']);
    expect(next.deleted['z-AAA']).toBeUndefined();
  });
});
