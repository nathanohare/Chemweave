// A change to an SI project that could not be saved must not go in with the next save: fields,
// flags, sections, general procedures, structures and new pages. The project is the hand-written
// fixture and the texts are made up; no chemistry values are checked.
import { describe, expect, it, vi } from 'vitest';
import { fieldKeys, flagsOf, type SiProject, valuesOf, type Json, type SiCompound } from '../src/si/project';
import type { MemoryFolder } from '../src/si/folder';
import { compoundAnchor } from '../src/si/flag-threads';
import { openProject } from './review-batch06-helpers';

const FULL = 'The disk is full.';
/** Everything the project holds in memory that is saved, as text (but the order of pages, made from the pages at each save). */
const held = (p: SiProject): string => JSON.stringify([p.settings, p.sections.map((s) => [s.name, s.data]), p.dataSections.map((s) => s.items.map((i) => [i.id, i.data, i.kind === 'scheme' ? i.children.map((c) => c.id) : 0])), p.compounds.map((c) => [c.id, c.data])], (key, v: unknown) => (key === 'compound_order' || key === 'children' ? undefined : v));
/** Every file but what Undo and the Trash keep, with its text. */
const files = (f: MemoryFolder): string[] => [...f.files].filter(([k]) => !/^(?:build|\.|_?trash)/i.test(k)).map(([k, b]) => `${k}: ${new TextDecoder().decode(b)}`).sort();

/** Each of `changes` is refused by a full disk, and leaves the project, in memory and in its folder, as it was. */
async function leavesNothing(p: SiProject, f: MemoryFolder, end: string, changes: Record<string, () => Promise<unknown>>): Promise<void> {
  // (each list that is made when first asked for is there already)
  for (const c of p.compounds) { flagsOf(c); valuesOf(c); fieldKeys(c); }
  for (const s of p.dataSections) await p.saveSection(s);
  for (const k of p.schemes) await p.saveScheme(k);
  const folder = p.folder, real = folder.writeText.bind(folder), had = held(p), stored = files(f);
  const full = vi.spyOn(folder, 'writeText').mockImplementation((rel: string, text: string) => (rel.endsWith(end) ? Promise.reject(new Error(FULL)) : real(rel, text)));
  for (const [name, change] of Object.entries(changes)) {
    await expect(change(), name).rejects.toThrow(FULL);
    expect(held(p), name).toBe(had);
    expect(files(f), name).toEqual(stored);
  }
  full.mockRestore();
}

describe('a change that could not be saved is not saved with the next one', () => {
  it('to the fields of a compound page', async () => {
    const { p, f } = await openProject(), c = p.compounds[0], s = p.dataSections[0];
    const off = fieldKeys(c).find((k) => k !== 'structure' && k !== 'notes' && k !== 'name')!;
    await p.removeField(c, off);
    const on = fieldKeys(c).find((k) => k !== 'structure' && k !== 'notes' && k !== 'name')!;
    await p.dismissWarning(c, { key: 'old', fingerprint: 'f', message: 'm' });
    const bare = { key: 'custom_one', custom: { label: 'One', kind: 'text' } } as never;
    await leavesNothing(p, f, 'compound.json', {
      'add one taken off': () => p.addField(c, { key: off }),
      'add a new one': () => p.addField(c, bare),
      'add several': () => p.addFields(c, [{ key: off }, bare]),
      'take one off': () => p.removeField(c, on),
      'the default ones': async () => { s.data.default_fields = [...(s.data.default_fields as Json[] ?? []), { key: 'custom_one', custom: { label: 'One', kind: 'text' } }]; try { await p.applyDefaultFields(s.id, true); } finally { (s.data.default_fields as Json[]).pop(); } },
      'its ID': () => p.setIdOverride(c, '99z'),
      'a warning dismissed': () => p.dismissWarning(c, { key: 'k', fingerprint: 'f', message: 'm' }),
      'one shown again': () => p.restoreWarning(c, 'old'),
    });
  });
  it('to a flag', async () => {
    const { p, f } = await openProject(), c = p.compounds[0], [open, done, free] = fieldKeys(c), at = (key: string): string => compoundAnchor(c.id, key);
    await p.setFlag(c, open, true, 'Check');
    await p.setFlag(c, done, true, 'Checked');
    await p.replyToFlag(at(open), 'A reply');
    await p.replyToFlag(at(done), 'Another');
    await p.resolveFlag(at(done), true);
    const threads = (): string => JSON.stringify(p.allFlags().map((x) => [x.anchor, x.flag.comment, x.thread.replies.map((r) => r.text), !!x.thread.resolved])), had = threads();
    const same = (change: () => Promise<unknown>) => async (): Promise<unknown> => { try { return await change(); } finally { expect(threads()).toBe(had); } };
    await leavesNothing(p, f, 'compound.json', {
      flag: same(() => p.setFlag(c, free, true, 'New')),
      'flag again': same(() => p.setFlag(c, done, true, 'New')),
      'change its text': same(() => p.setFlag(c, open, true, 'Other')),
      'take it off': same(() => p.setFlag(c, open, false)),
      resolve: same(() => p.resolveFlag(at(open), true)),
      reopen: same(() => p.resolveFlag(at(done), false)),
      delete: same(() => p.deleteFlag(at(open))),
    });
    // (the compound is saved, and the file with the replies is not)
    await leavesNothing(p, f, 'chemweave-flags.json', {
      'take it off': same(() => p.setFlag(c, open, false)),
      reopen: same(() => p.resolveFlag(at(done), false)),
      delete: same(() => p.deleteFlag(at(open))),
    });
  });
  it('to a section and its lists', async () => {
    const { p, f } = await openProject(), s = p.dataSections[0];
    await leavesNothing(p, f, 'section.json', {
      name: () => p.renameSection(s.id, 'Another name'),
      'ID table': () => p.setIdTable(s.id, ['x', 'y']),
      'default fields': () => p.setDefaultFields(s.id, [{ key: 'name' }], [{ key: 'custom_one' }]),
      'the project’s default fields': () => p.setProjectDefaultFields([{ key: 'name' }], true),
    });
    // (one of two sections saved, and the project's own settings not: that one is put back)
    const two = await p.addSection('data', 'Second');
    await leavesNothing(p, f, `${two.folder}/section.json`, { 'the default fields everywhere': () => p.setProjectDefaultFields([{ key: 'name' }], true) });
    await leavesNothing(p, f, 'project.json', { 'the project’s own': () => p.setProjectDefaultFields([{ key: 'name' }], true, [{ key: 'custom_one' }]) });
  });
  it('to the general procedures', async () => {
    const { p, f } = await openProject(), s = p.dataSections[0];
    const one = String((await p.addGeneralProcedure(s.id)).id);
    await p.addGeneralProcedure(s.id);
    await p.writeGpText(one, 'Stir overnight.');
    await leavesNothing(p, f, 'section.json', {
      add: () => p.addGeneralProcedure(s.id),
      change: () => p.updateGeneralProcedure(one, { name: 'Other', title: 'T' }),
      move: () => p.moveGeneralProcedure(one, 1),
      delete: () => p.deleteGeneralProcedure(one),
    });
    expect(await p.readGpText(s, one)).toBe('Stir overnight.');
  });
  it('to a structure, whose drawing is the earlier one again', async () => {
    const { p, f } = await openProject(), c = p.compounds.find((x) => p.hasStructure(x))!, bare = await p.addCompound(p.dataSections[0].id);
    await p.setValue(c, 'structure', { ...(valuesOf(c).structure as Json), image_override: 'files/a.png', image_source: 'chemdraw', from_scheme: true });
    await leavesNothing(p, f, 'compound.json', { drawn: () => p.setStructure(c, 'new\n'), first: () => p.setStructure(bare, 'new\n') });
    expect(p.hasStructure(bare)).toBe(false);
  });
  it('to the list a new page goes in, which has no such page then', async () => {
    const { p, f } = await openProject(), s = p.dataSections[0], k = p.schemes[0];
    await leavesNothing(p, f, 'section.json', { compound: () => p.addCompound(s.id, 0), scheme: () => p.addScheme(s.id) });
    await leavesNothing(p, f, `${k.folder}/scheme.json`, { 'of a scheme': () => p.addSchemeCompound(k, 0) });
  });
  it('unless another program changed the same thing: that one stays', async () => {
    const { p, f } = await openProject(), c: SiCompound = p.compounds[0], path = `${c.folder}/compound.json`;
    await p.setIdOverride(c, '1a');
    const d = JSON.parse(new TextDecoder().decode(f.files.get(path)!)) as Json;
    await f.writeText(path, JSON.stringify({ ...d, id_override: '7x' }));
    await expect(p.setIdOverride(c, '2b')).rejects.toThrow('Another program');
    expect(c.data.id_override).toBe('7x');
  });
  it('nor when another program’s change beside it was taken in first', async () => {
    const { p, f } = await openProject(), c = p.compounds[0], path = `${c.folder}/compound.json`, real = f.writeText.bind(f);
    const read = (): Json => JSON.parse(new TextDecoder().decode(f.files.get(path)!)) as Json, entry = (message: string): Json => ({ fingerprint: 'f', message, reason: '', by: '', at: '' });
    await p.dismissWarning(c, { key: 'a', fingerprint: 'f', message: 'a' });
    const d = read();
    await f.writeText(path, JSON.stringify({ ...d, dismissed: { ...(d.dismissed as Json), theirs: entry('theirs') } }));
    const full = vi.spyOn(f, 'writeText').mockImplementation((rel: string, text: string) => (rel === path ? Promise.reject(new Error(FULL)) : real(rel, text)));
    await expect(p.dismissWarning(c, { key: 'mine', fingerprint: 'f', message: 'mine' })).rejects.toThrow(FULL);
    full.mockRestore();
    await p.setIdOverride(c, '9');
    expect(Object.keys(read().dismissed as Json).sort()).toEqual(['a', 'theirs']);
  });
  it('and a drawing that another program put there first is there again', async () => {
    const { p, f } = await openProject(), c = await p.addCompound(p.dataSections[0].id), path = `${c.folder}/structure.mol`;
    await f.writeText(path, 'theirs\n');
    const folder = p.folder, real = folder.writeText.bind(folder), full = vi.spyOn(folder, 'writeText').mockImplementation((rel: string, text: string) => (rel.endsWith('compound.json') ? Promise.reject(new Error(FULL)) : real(rel, text)));
    await expect(p.setStructure(c, 'mine\n')).rejects.toThrow(FULL);
    full.mockRestore();
    expect(await p.readStructure(c)).toBe('theirs\n');
  });
  describe('and what another program saved at the same moment stays', () => {
    /** Another program changes a JSON file of the project. */
    const elsewhere = async (f: MemoryFolder, path: string, change: (d: Json) => void): Promise<void> => {
      const d = JSON.parse(new TextDecoder().decode(f.files.get(path)!)) as Json;
      change(d);
      await f.writeText(path, JSON.stringify(d));
    };
    it('a section’s default fields, when the project’s own can’t be saved', async () => {
      const { p, f } = await openProject(), s = p.dataSections[0], path = `${s.folder}/section.json`, real = f.writeText.bind(f);
      await p.setDefaultFields(s.id, [{ key: 'name' }]);
      await elsewhere(f, path, (d) => { d.default_fields = [{ key: 'notes' }]; });
      const full = vi.spyOn(f, 'writeText').mockImplementation((rel: string, text: string) => (rel === 'project.json' ? Promise.reject(new Error(FULL)) : real(rel, text)));
      await expect(p.setProjectDefaultFields([{ key: 'name' }], true)).rejects.toThrow(FULL);
      full.mockRestore();
      expect([(JSON.parse(new TextDecoder().decode(f.files.get(path)!)) as Json).default_fields, s.data.default_fields]).toEqual([[{ key: 'notes' }], [{ key: 'notes' }]]);
    });
    it('a flag on the same field, which doesn’t get the replies of the resolved one', async () => {
      const { p, f } = await openProject(), c = p.compounds[0], key = fieldKeys(c)[0], at = compoundAnchor(c.id, key);
      await p.setFlag(c, key, true, 'Old');
      await p.replyToFlag(at, 'A reply');
      await p.resolveFlag(at, true);
      await elsewhere(f, `${c.folder}/compound.json`, (d) => { d.flags = { [key]: { comment: 'Theirs', by: 'B', at: '' } }; });
      await expect(p.setFlag(c, key, true, 'Mine')).rejects.toThrow('Another program');
      const all = p.allFlags().map((x) => [x.flag.comment, x.thread.replies.length, !!x.thread.resolved]);
      expect(all).toContainEqual(['Theirs', 0, false]);
      expect(all).toContainEqual(['Old', 1, true]);
    });
    it('and a flag that another program resolved while it could not be here', async () => {
      const { p, f } = await openProject(), c = p.compounds[0], key = fieldKeys(c)[0], at = compoundAnchor(c.id, key), real = f.writeText.bind(f), resolver = async (): Promise<unknown> => {
        for (const [k, b] of f.files) if (k.endsWith('chemweave-flags.json')) return ((JSON.parse(new TextDecoder().decode(b)) as { threads: Record<string, { resolved?: { by: string } }> }).threads[at]?.resolved)?.by;
      };
      await p.setFlag(c, key, true, 'Old');
      let theirs = false;
      const full = vi.spyOn(f, 'writeText').mockImplementation(async (rel: string, t: string) => {
        if (!rel.endsWith('compound.json')) return real(rel, t);
        if (theirs) await elsewhere(f, 'chemweave-flags.json', (d) => { ((d.threads as Json)[at] as Json).resolved = { by: 'B', at: '', flag: { comment: 'Old', by: 'B', at: '' } }; });
        throw new Error(FULL);
      });
      await expect(p.resolveFlag(at, true)).rejects.toThrow(FULL);
      expect(await resolver()).toBeUndefined();
      theirs = true;
      await expect(p.resolveFlag(at, true)).rejects.toThrow(FULL);
      full.mockRestore();
      expect(await resolver()).toBe('B');
    });
    it('a drawing written after ours; and the earlier one is put back byte for byte', async () => {
      const { p, f } = await openProject(), c = await p.addCompound(p.dataSections[0].id), path = `${c.folder}/structure.mol`, real = f.writeText.bind(f), text = () => new TextDecoder().decode(f.files.get(path)!);
      await f.writeText(path, 'one\r\ntwo\r\n');
      let theirs = false;
      vi.spyOn(f, 'writeText').mockImplementation(async (rel: string, t: string) => { if (!rel.endsWith('compound.json')) return real(rel, t); if (theirs) await real(path, 'theirs\n'); throw new Error(FULL); });
      await expect(p.setStructure(c, 'mine\n')).rejects.toThrow(FULL);
      expect(text()).toBe('one\r\ntwo\r\n');
      // (whatever the line ends of the one that was to be stored)
      await expect(p.setStructure(c, 'mine\r\ntoo\r\n')).rejects.toThrow(FULL);
      expect(text()).toBe('one\r\ntwo\r\n');
      theirs = true;
      await expect(p.setStructure(c, 'mine\n')).rejects.toThrow(FULL);
      vi.restoreAllMocks();
      expect(text()).toBe('theirs\n');
    });
  });
});
