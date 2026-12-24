// Saves of an SI project's files that another program changed since they were read here.
import { describe, expect, it, vi } from 'vitest';
import { MemoryFolder } from '../src/si/folder';
import { JournalFolder } from '../src/si/journal';
import { clashOf, takeOutside } from '../src/si/outside-change';
import { parsePyJson } from '../src/si/pyjson';
import { CAPTION_KEY } from '../src/si/object-captions';
import { SiProject } from '../src/si/project';
import { newTable } from '../src/si/tables';

type Json = Record<string, unknown>;
async function project() {
  const disk = new MemoryFolder('Example'), made = await SiProject.create(disk, 'Example'), s = await made.addSection('data', 'Data');
  await made.addCompound(s.id, undefined, 'Benzoic acid'); await made.addSection('text', 'Notes'); await made.addScheme(s.id);
  await made.addReference({ doi: '10.1000/a' });
  const j = new JournalFolder(disk), p = await SiProject.open(j);
  /** Another program saves a file. */
  const outside = async (path: string, f: (x: Json) => void): Promise<void> => { const x = JSON.parse((await disk.readText(path))!) as Json; f(x); await disk.writeText(path, JSON.stringify(x)); };
  const read = async (path: string): Promise<Json> => JSON.parse((await disk.readText(path))!) as Json;
  return { disk, j, p, outside, read, data: p.dataSections[0], c: p.compounds[0], text: p.sections.find((x) => x.type === 'text')!, k: p.schemes[0] };
}

describe('a save of a file that another program changed meanwhile', () => {
  it('keeps what only the other program changed in a compound, and what was changed here', async () => {
    const { p, c, outside, read } = await project(), file = `${c.folder}/compound.json`;
    await outside(file, (x) => { (x.values as Json).notes = { text: 'theirs' }; });
    await p.setValue(c, 'yield', { percent: '82' });
    expect((await read(file)).values).toMatchObject({ notes: { text: 'theirs' }, yield: { percent: '82' } });
    expect(c.data.values).toMatchObject({ notes: { text: 'theirs' } });
  });

  it('keeps it in a section and a scheme page too', async () => {
    const { p, data, k, outside, read } = await project();
    await outside(`${data.folder}/section.json`, (x) => { x.id_table = ['1a']; });
    await p.renameSection(data.id, 'Results');
    expect(await read(`${data.folder}/section.json`)).toMatchObject({ name: 'Results', id_table: ['1a'] });
    await outside(`${k.folder}/scheme.json`, (x) => { x.note = 'theirs'; });
    k.data.name = 'Scheme A'; await p.saveScheme(k);
    expect(await read(`${k.folder}/scheme.json`)).toMatchObject({ name: 'Scheme A', note: 'theirs' });
  });

  it('keeps a reference the other program added, and one changed there', async () => {
    const { p, disk, outside } = await project(), was = p.references[0];
    await outside('references.json', (x) => { const l = x as unknown as Json[]; l[0].title = 'theirs'; l.push({ id: 'r-other', doi: '10.1000/b' }); });
    const id = await p.addReference({ doi: '10.1000/c' });
    expect(p.references.map((r) => r.id).sort()).toEqual([was.id, 'r-other', id].sort());
    expect(JSON.parse((await disk.readText('references.json'))!)).toHaveLength(3);
    expect(p.references.find((r) => r.id === was.id)).toMatchObject({ title: 'theirs' });
  });

  it('saves nothing over a value changed in both, once, and then keeps the one entered here, with Undo to the other', async () => {
    const { p, c, j, outside, read } = await project(), file = `${c.folder}/compound.json`;
    await outside(file, (x) => { (x.values as Json).yield = { percent: '50' }; });
    await expect(p.setValue(c, 'yield', { percent: '82' })).rejects.toThrow(/changed by another program.*yield/);
    expect((await read(file)).values).toMatchObject({ yield: { percent: '50' } });
    await j.step('Yield', () => p.setValue(c, 'yield', { percent: '82' }));
    expect((await read(file)).values).toMatchObject({ yield: { percent: '82' } });
    await j.undo();
    expect((await read(file)).values).toMatchObject({ yield: { percent: '50' } });
  });

  it('does the same for a section’s text, and not when that text was shown', async () => {
    const { p, text, disk } = await project(), file = `${text.folder}/content.txt`;
    await p.readSectionText(text, true);
    await disk.writeText(file, 'theirs');
    // (read by a check: the page still shows the text from before)
    await p.readSectionText(text);
    await expect(p.writeSectionText(text, 'mine')).rejects.toThrow('changed by another program');
    expect(await disk.readText(file)).toBe('theirs');
    await p.writeSectionText(text, 'mine');
    expect(await disk.readText(file)).toBe('mine');
    await disk.writeText(file, 'theirs again');
    await p.readSectionText(text, true);
    await p.writeSectionText(text, 'mine again');
    expect(await disk.readText(file)).toBe('mine again');
  });

  it('never drops a page the other program put in the order', async () => {
    const { p, data, outside } = await project();
    await outside(`${data.folder}/section.json`, (x) => { (x.compound_order as string[]).push('c-other'); });
    await expect(p.renameSection(data.id, 'Results')).rejects.toThrow('compound_order');
  });

  it('goes on after Undo, a move to another section and a save of its own without asking', async () => {
    const { p, c, j } = await project(), to = await p.addSection('data', 'More');
    await j.step('A', () => p.setValue(c, 'yield', { percent: '1' }));
    await j.undo(); await p.reload();
    await p.setValue(p.compounds[0], 'yield', { percent: '2' });
    await p.moveCompound(c.id, to.id, 0);
    await p.setValue(p.compounds.find((x) => x.id === c.id)!, 'yield', { percent: '3' });
  });

  it('puts single values together, by their names and IDs, as they are written', () => {
    const base = parsePyJson('{"a": 1, "b": {"c": 5.0, "d": 1}, "l": [1, 2]}'), mine = parsePyJson('{"a": 2, "b": {"c": 5.0, "d": 1}, "l": [1, 2]}'), theirs = parsePyJson('{"a": 1, "b": {"c": 6.0}, "l": [1, 3], "n": true}');
    expect(clashOf(base, mine, theirs)).toBeNull();
    takeOutside(base, mine, theirs);
    expect(mine).toEqual({ a: 2, b: { c: 6 }, l: [1, 3], n: true });
    expect(clashOf({ l: [1] }, { l: [1, 2] }, { l: [1, 3] })).toBe('l');
    expect(clashOf([{ id: 'x', t: 1 }], [], [{ id: 'x', t: 2 }])).toBe('x');
    // (a name every object has is a name like any other)
    const odd = parsePyJson('{"__proto__": {"x": 1}}') as object, own: Json = {};
    takeOutside({}, own, odd);
    expect([Object.hasOwn(own, '__proto__'), (own as { x?: unknown }).x]).toEqual([true, undefined]);
  });

  it('changes a table as it is after a save on its way, and says when its caption was changed in both', async () => {
    const { p, text, disk } = await project(), t = newTable('t-1');
    await p.writeTable(text, { ...t, [CAPTION_KEY]: 'One' });
    const base = (await p.readTable(text, 't-1'))!, edit = structuredClone(base);
    edit.label = 'S1';
    // (the width is asked for while the save is being made)
    const saving = p.saveTableEdits(text, 't-1', edit, undefined, base), width = p.changeTable(text, 't-1', (x) => { x.width = 5; });
    await Promise.all([saving, width]);
    expect(await p.readTable(text, 't-1')).toMatchObject({ label: 'S1', width: 5 });
    const file = [...disk.files.keys()].find((k) => k.includes('/tables/'))!, x = JSON.parse((await disk.readText(file))!) as Json;
    await disk.writeText(file, JSON.stringify({ ...x, [CAPTION_KEY]: 'Theirs' }));
    const said = vi.fn(), was = { ...x };
    await p.saveTableEdits(text, 't-1', { ...x }, 'Mine', was, { replacedCaption: said });
    expect([said.mock.calls.length, (await p.readTable(text, 't-1'))![CAPTION_KEY]]).toEqual([1, 'Mine']);
    await p.saveTableEdits(text, 't-1', { ...x, [CAPTION_KEY]: 'Mine' }, 'Mine 2', { ...was, [CAPTION_KEY]: 'Mine' }, { replacedCaption: said });
    expect(said).toHaveBeenCalledTimes(1);
  });
});
