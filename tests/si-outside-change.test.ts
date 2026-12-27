// Saves of an SI project's files that another program changed since they were read here.
import { describe, expect, it, vi } from 'vitest';
import { MemoryFolder } from '../src/si/folder';
import { compoundAnchor, FLAGS_FILE } from '../src/si/flag-threads';
import { JournalFolder } from '../src/si/journal';
import { CAPTION_KEY } from '../src/si/object-captions';
import { ChangedOutsideError, SiProject } from '../src/si/project';
import { compoundSrc, frontSrc, sectionSrc, sourceAccess } from '../src/si/source-map';
import { newTable } from '../src/si/tables';
import { listTrash, restoreFromTrash } from '../src/si/trash';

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
    await expect(p.setValue(c, 'yield', { percent: '82' })).rejects.toThrow(/Another program changed.*yield/);
    expect((await read(file)).values).toMatchObject({ yield: { percent: '50' } });
    await j.step('Yield', () => p.setValue(c, 'yield', { percent: '82' }));
    expect((await read(file)).values).toMatchObject({ yield: { percent: '82' } });
    await j.undo();
    expect((await read(file)).values).toMatchObject({ yield: { percent: '50' } });
  });

  it('keeps the rest of the other program’s changes after a refused save, whatever is saved next', async () => {
    const { p, c, data, outside, read } = await project(), file = `${c.folder}/compound.json`;
    const theirs = (y: string) => (x: Json): void => { x.id_override = 'X'; x.note = y; (x.values as Json).yield = { percent: '50' }; };
    await outside(file, theirs('one'));
    // (a refused change its caller takes back in memory, then a change to something else)
    await expect(p.setIdOverride(c, '9')).rejects.toThrow('id_override');
    await p.setValue(c, 'mp', { value: '101' });
    expect(await read(file)).toMatchObject({ id_override: 'X', note: 'one', values: { yield: { percent: '50' }, mp: { value: '101' } } });
    // (one its caller leaves: it isn't saved with a change to something else either)
    await outside(file, (x) => { (x.values as Json).yield = { percent: '60' }; x.note = 'two'; });
    await expect(p.setValue(c, 'yield', { percent: '82' })).rejects.toThrow('yield');
    await p.setValue(c, 'mp', { value: '102' });
    expect(await read(file)).toMatchObject({ note: 'two', values: { yield: { percent: '60' }, mp: { value: '102' } } });
    // (made again: that value only)
    await outside(file, (x) => { (x.values as Json).yield = { percent: '70' }; x.note = 'three'; });
    await expect(p.setValue(c, 'yield', { percent: '82' })).rejects.toThrow('yield');
    await p.setValue(c, 'yield', { percent: '82' });
    expect(await read(file)).toMatchObject({ note: 'three', values: { yield: { percent: '82' } } });
    // (a name changed there is the section's name here too)
    await outside(`${data.folder}/section.json`, (x) => { x.name = 'Theirs'; });
    await p.setIdTable(data.id, ['1']); await p.setIdTable(data.id, ['2']);
    expect([(await read(`${data.folder}/section.json`)).name, data.name]).toEqual(['Theirs', 'Theirs']);
    expect([p.tookOutside(), p.tookOutside()]).toEqual([true, false]);
  });

  it('asks about a value once, and again when the person has not said', async () => {
    const { p, c, outside, read } = await project(), file = `${c.folder}/compound.json`;
    await outside(file, (x) => { (x.values as Json).yield = { percent: '50' }; });
    const e = await p.setValue(c, 'yield', { percent: '82' }).catch((x: unknown) => x) as ChangedOutsideError;
    p.asking(e);
    await expect(p.setValue(c, 'yield', { percent: '82' })).rejects.toThrow(ChangedOutsideError);
    p.keepMine(e);
    await p.setValue(c, 'yield', { percent: '82' });
    expect((await read(file)).values).toMatchObject({ yield: { percent: '82' } });
  });

  it('keeps what was put in a section while its figures are changed here, and a reference added there after a refused one', async () => {
    const { p, text, disk, outside, read } = await project(), file = `${text.folder}/section.json`;
    await outside(file, (x) => { x.orientation = 'landscape'; });
    await p.setFigureEntry(text, 'f-1', { file: 'images/a.png' });
    await p.setFigureEntry(text, 'f-1', { file: 'images/b.png' });
    await p.renameSection(text.id, 'More notes');
    expect(await read(file)).toMatchObject({ name: 'More notes', orientation: 'landscape', figures: { 'f-1': { file: 'images/b.png' } } });
    await outside('references.json', (x) => { const l = x as unknown as Json[]; l[0].title = 'theirs'; l.push({ id: 'r-other', doi: '10.1000/b' }); });
    await expect(p.updateReference({ ...p.references[0], title: 'mine' })).rejects.toThrow('title');
    await p.addReference({ doi: '10.1000/c' });
    expect(JSON.parse((await disk.readText('references.json'))!)).toMatchObject([{ title: 'theirs' }, { id: 'r-other' }, { doi: '10.1000/c' }]);
  });

  it('does the same for texts: only one the page knows is saved over, and the person can say so', async () => {
    const { p, c, text, disk } = await project(), file = `${text.folder}/content.txt`;
    await p.writeSectionText(text, 'one', [await p.readSectionText(text)]);
    await p.writeSectionText(text, 'two', ['', 'one']);
    await disk.writeText(file, 'theirs');
    // (read by a check: the page still shows the text from before)
    await p.readSectionText(text);
    const e = await p.writeSectionText(text, 'three', ['', 'one', 'two']).catch((x: unknown) => x) as ChangedOutsideError;
    expect([e instanceof ChangedOutsideError, await disk.readText(file)]).toEqual([true, 'theirs']);
    await expect(p.writeSectionText(text, 'four', ['', 'one', 'two', 'three'])).rejects.toThrow('changed this text');
    p.keepMine(e);
    await p.writeSectionText(text, 'four', ['']);
    expect(await disk.readText(file)).toBe('four');
    // (other line ends are no change; a compound's, the front matter's and a general procedure's texts too)
    await disk.writeText(file, 'a\r\nb');
    await p.writeSectionText(text, 'a\nc', ['a\nb']);
    await p.writeCompoundText(c, 'procedure', 'mine', ['']);
    await disk.writeText(p.textPath(c, 'procedure'), 'theirs');
    await expect(p.writeCompoundText(c, 'procedure', 'mine 2', ['', 'mine'])).rejects.toThrow('changed this text');
    expect(p.compoundText(c, 'procedure')).toBe('theirs');
    await disk.writeText('front/cover_text.txt', 'theirs');
    await expect(p.writeFrontText('cover', 'mine', [''])).rejects.toThrow('changed this text');
  });

  it('takes a figure out of a text another program changed, with nothing half done', async () => {
    const { p, text, disk } = await project(), file = `${text.folder}/content.txt`;
    await p.writeTable(text, { ...newTable('t-1') });
    await p.writeSectionText(text, 'a\n!table{t-1}');
    await disk.writeText(file, 'theirs\n!table{t-1}');
    await p.deleteTextObject(text, 'table', 't-1');
    expect(await disk.readText(file)).toBe('theirs');
  });

  it('keeps the other program’s settings, sections and flags', async () => {
    const { p, c, disk, outside, read } = await project(), names = (): string[] => p.sections.map((s) => s.name);
    await p.setFlag(c, 'yield', true, 'check');
    await outside('project.json', (x) => { x.theirs = 1; x.authors = [{ name: 'Researcher' }]; (x.section_tree as Json[]).reverse(); });
    p.settings.title = 'Mine'; await p.saveSettings();
    expect(await read('project.json')).toMatchObject({ theirs: 1, title: 'Mine', authors: [{ name: 'Researcher' }] });
    expect(p.settings).toMatchObject({ theirs: 1 });
    const there = ((await read('project.json')).section_tree as Json[]).map((x) => x.id);
    const more = await p.addSection('text', 'More');
    const now = ((await read('project.json')).section_tree as Json[]).map((x) => x.id);
    expect([now.filter((x) => x !== more.id), now.length]).toEqual([there, there.length + 1]);
    await p.reload();
    expect(names()).toContain('More');
    await outside('project.json', (x) => { x.title = 'Theirs'; });
    p.settings.title = 'Mine 2';
    await expect(p.saveSettings()).rejects.toThrow('title');
    expect(p.settings.title).toBe('Theirs');
    // (a flag's reply saved there stays with one saved here)
    const at = compoundAnchor(c.id, 'yield'), other = await SiProject.open(disk);
    await other.replyToFlag(at, 'theirs');
    await p.replyToFlag(at, 'mine');
    expect(await disk.readText(FLAGS_FILE)).toMatch(/theirs[^]*mine/);
    // (one taken off is the one shown, wherever it is in the file by now)
    const x = JSON.parse((await disk.readText(FLAGS_FILE))!) as { threads: Record<string, { replies: Json[] }> };
    x.threads[at].replies.reverse(); await disk.writeText(FLAGS_FILE, JSON.stringify(x));
    await p.removeFlagReply(at, 0);
    expect(p.flagFile.threads[at].replies.map((r) => r.text)).toEqual(['mine']);
  });

  it('refuses once, and not again, over a list whose entries the other program gave no IDs', async () => {
    const { p, outside, read } = await project(), add = (): Promise<string> => p.addReference({ doi: '10.1000/c' });
    await outside('references.json', (x) => { const l = x as unknown as Json[]; l.length = 0; l.push({ doi: '10.1000/no-id' }); });
    await expect(add()).rejects.toThrow('its contents');
    await add();
    expect((await read('references.json') as unknown as Json[]).map((r) => r.doi)).toEqual(['10.1000/no-id', '10.1000/c']);
  });

  it('starts the next move of a section from where the other program put them', async () => {
    const { p, outside, read } = await project(), names = (): string[] => p.top.map((s) => s.name);
    await p.addSection('text', 'A'); await p.addSection('text', 'B');
    const id = (n: string): string => p.top.find((s) => s.name === n)!.id, was = names(), other = p.top.map((s) => s.id).reverse();
    await outside('project.json', (x) => { (x.section_tree as Json[]).reverse(); });
    p.settings.title = 'Mine'; await p.saveSettings();
    expect([names(), p.tookOutside()]).toEqual([[...was].reverse(), true]);
    await p.moveSection(id('A'), 0, null);
    expect(((await read('project.json')).section_tree as Json[]).map((x) => x.id)).toEqual([id('A'), ...other.filter((x) => x !== id('A'))]);
  });

  it('takes a setting the file did not have before from the other program', async () => {
    const { disk, outside, read } = await project();
    await outside('project.json', (x) => { delete x.title; });
    const p = await SiProject.open(disk);
    await outside('project.json', (x) => { x.title = 'Theirs'; });
    p.settings.authors = [{ name: 'Researcher' }]; await p.saveSettings();
    expect(await read('project.json')).toMatchObject({ title: 'Theirs', authors: [{ name: 'Researcher' }] });
  });

  it('refuses once to save over a file that can’t be read now', async () => {
    const { p, c, disk } = await project(), file = `${c.folder}/compound.json`, was = await disk.readText(file);
    await disk.writeText(file, was!.slice(0, 20));
    await expect(p.setValue(c, 'yield', { percent: '1' })).rejects.toThrow('can’t be read now');
    // (nothing of it goes in with a later change)
    await disk.writeText(file, was!);
    await p.setValue(c, 'mp', { text: '5' });
    expect([(p.compounds[0].data.values as Json).yield, JSON.parse((await disk.readText(file))!).values.mp]).toEqual([(JSON.parse(was!) as { values: Json }).values.yield, { text: '5' }]);
    await disk.writeText(file, '{');
    await expect(p.setValue(c, 'yield', { percent: '1' })).rejects.toThrow('can’t be read now');
    await p.setValue(c, 'yield', { percent: '1' });
    expect(JSON.parse((await disk.readText(file))!)).toMatchObject({ values: { mp: { text: '5' }, yield: { percent: '1' } } });
  });

  it('puts a compound back from the Trash in a section another program changed', async () => {
    const { p, c, data, outside, read } = await project();
    await p.deleteCompound(c.id);
    await outside(`${data.folder}/section.json`, (x) => { x.id_table = ['1a']; x.name = 'Theirs'; });
    await restoreFromTrash(p, (await listTrash(p))[0].id);
    expect(await read(`${data.folder}/section.json`)).toMatchObject({ name: 'Theirs', id_table: ['1a'] });
    expect(p.compounds.map((x) => x.id)).toEqual([c.id]);
  });

  it('saves nothing typed in the Live Preview over a text or caption changed since it was typed from', async () => {
    const { p, c, text, disk } = await project(), at = (src: string) => sourceAccess(p, src)!;
    const files: [string, string][] = [[sectionSrc(text.id), `${text.folder}/content.txt`], [compoundSrc(c.id, 'procedure', '@text'), p.textPath(c, 'procedure')], [frontSrc('general'), 'front/general_information.txt']];
    for (const [src, file] of files) {
      await at(src).write('one', (await at(src).read())!);
      await at(src).write('two', 'one');
      await disk.writeText(file, 'theirs');
      // (another access to it each time, as the preview has)
      await expect(at(src).write('three', 'two')).rejects.toThrow('changed this text');
      expect([src, await disk.readText(file), await at(src).read()]).toEqual([src, 'theirs', 'theirs']);
    }
    await p.writeTable(text, { ...newTable('t-1'), [CAPTION_KEY]: 'One' });
    await expect(p.setObjectCaption(text, 'table', 't-1', 'Two', 'Before')).rejects.toThrow('changed this caption');
    await p.setObjectCaption(text, 'table', 't-1', 'Two', 'One');
    expect(await p.objectCaption(text, 'table', 't-1')).toBe('Two');
    await p.setValue(c, 'mp', { text: 'theirs' });
    await expect(at(compoundSrc(c.id, 'mp', 'text')).write('mine', 'before')).rejects.toThrow('changed this meanwhile');
  });

  it('keeps a page the other program put in the order, and its order', async () => {
    const { p, data, outside, read } = await project(), file = `${data.folder}/section.json`;
    await outside(file, (x) => { const l = x.compound_order as string[]; l.reverse(); l.push('c-other'); });
    await p.renameSection(data.id, 'Results');
    const order = (await read(file)).compound_order as string[];
    expect([data.items.map((x) => x.id), order.at(-1)]).toEqual([order.slice(0, -1), 'c-other']);
    const n = await p.addCompound(data.id);
    expect(new Set((await read(file)).compound_order as string[])).toEqual(new Set([...order, n.id]));
  });

  it('goes on after Undo, a move to another section and a save of its own without asking', async () => {
    const { p, c, j } = await project(), to = await p.addSection('data', 'More');
    await j.step('A', () => p.setValue(c, 'yield', { percent: '1' }));
    await j.undo(); await p.reload();
    await p.setValue(p.compounds[0], 'yield', { percent: '2' });
    await p.moveCompound(c.id, to.id, 0);
    await p.setValue(p.compounds.find((x) => x.id === c.id)!, 'yield', { percent: '3' });
  });

  it('changes a table’s width as it is after a save on its way', async () => {
    const { p, text } = await project();
    await p.writeTable(text, newTable('t-1'));
    const base = (await p.readTable(text, 't-1'))!, edit = structuredClone(base);
    edit.label = 'S1';
    // (the width is asked for while the save is being made)
    const saving = p.saveTableEdits(text, 't-1', edit, undefined, base), width = p.changeTable(text, 't-1', (x) => { x.width = 5; });
    await Promise.all([saving, width]);
    expect(await p.readTable(text, 't-1')).toMatchObject({ label: 'S1', width: 5 });
  });

  it('says when a table’s caption was changed in both', async () => {
    const { p, text, disk } = await project();
    await p.writeTable(text, { ...newTable('t-1'), [CAPTION_KEY]: 'One' });
    const file = [...disk.files.keys()].find((k) => k.includes('/tables/'))!, x = JSON.parse((await disk.readText(file))!) as Json;
    await disk.writeText(file, JSON.stringify({ ...x, [CAPTION_KEY]: 'Theirs' }));
    const said = vi.fn(), was = { ...x };
    await p.saveTableEdits(text, 't-1', { ...x }, 'Mine', was, { captionWas: ['One'], replacedCaption: said });
    expect([said.mock.calls.length, (await p.readTable(text, 't-1'))![CAPTION_KEY]]).toEqual([1, 'Mine']);
    await p.saveTableEdits(text, 't-1', { ...x, [CAPTION_KEY]: 'Mine' }, 'Mine 2', { ...was, [CAPTION_KEY]: 'Mine' }, { captionWas: ['Theirs', 'Mine'], replacedCaption: said });
    expect(said).toHaveBeenCalledTimes(1);
  });
});
