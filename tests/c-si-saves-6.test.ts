// @vitest-environment jsdom
// What a refused or failed save of an SI project still left behind (coordinators #2481, third list). The project is
// the hand-written fixture and the texts are made up; no chemistry values are checked.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { MemoryFolder } from '../src/si/folder';
import type { JournalFolder } from '../src/si/journal';
import { ChangedOutsideError, type Json, type SiProject, type SiSection } from '../src/si/project';
import { projectWarnings } from '../src/si/project-warnings';
import { editorData } from '../src/si/scheme-edit';
import { listTrash, restoreFromTrash } from '../src/si/trash';
import { browserParts, failing } from './c-si-helpers';
import { decode, openProject } from './review-batch06-helpers';

beforeAll(browserParts);

const FULL = 'The disk is full.';
const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
const json = (f: MemoryFolder, path: string): Json => JSON.parse(decode(f, path)) as Json;
const elsewhere = async (f: MemoryFolder, path: string, change: (o: Json) => void): Promise<void> => { const o = json(f, path); change(o); await f.writeText(path, JSON.stringify(o)); };
/** A molfile of one atom. */
const mol = (el: string): string => `\n  Test\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 ${el.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0\nM  END\n`;
const withFigure = async (): Promise<{ p: SiProject; f: MemoryFolder; s: SiSection; id: string; text: string }> => {
  const { p, f } = await openProject(), s = await p.addSection('text', 'Notes'), id = await p.addTextFigure(s, bytes('<svg/>'), 'svg');
  await p.writeSectionText(s, `Some text.\n!figure{${id}}`);
  return { p, f, s, id, text: `${s.folder}/content.txt` };
};

describe('a figure that could not be deleted, nor put back', () => {
  /** In the Trash, with its entry still in the section and no line in the text. */
  const halfDeleted = async (caption = '') => {
    const got = await withFigure(), { p, s, id, text } = got;
    if (caption) await p.writeSectionText(s, `Some text.\n!figure{${id}}${caption}`);
    const full = failing(p, 'section.json'), real = p.folder.readText.bind(p.folder), put = p.writeSectionText.bind(p);
    let gone = false;
    const read = vi.spyOn(p.folder, 'readText').mockImplementation((rel) => (rel === text && gone ? Promise.reject(new Error('It is locked.')) : real(rel)));
    p.writeSectionText = async (...a) => { await put(...a); gone = true; };
    await expect(p.deleteTextObject(s, 'figure', id)).rejects.toThrow('The figure is in the Trash');
    full(); read.mockRestore();
    p.writeSectionText = put;
    return { ...got, file: `${s.folder}/${String(((s.data.figures as Json)[id] as Json).file)}`, restore: async () => restoreFromTrash(p, (await listTrash(p))[0].id) };
  };
  it('comes back from the Trash under its own ID and name', async () => {
    const { f, text, s, id, file, restore } = await halfDeleted();
    expect(f.files.has(file)).toBe(false);
    expect(await restore()).toBe('Restored the figure at the end of “Notes”.');
    expect(decode(f, text)).toBe(`Some text.\n!figure{${id}}`);
    expect([Object.keys(s.data.figures as Json), f.files.has(file)]).toEqual([[id], true]);
  });
  it('has its caption again, which stood on its line in an older project', async () => {
    const { f, text, s, id, restore } = await halfDeleted(' The old caption.');
    await restore();
    expect([decode(f, text), JSON.stringify((s.data.figures as Json)[id])]).toEqual([`Some text.\n!figure{${id}}`, expect.stringContaining('The old caption.')]);
  });
  it('stays there when its line can’t be saved', async () => {
    const { p, f, text, file, restore } = await halfDeleted(), full = failing(p, 'content.txt');
    await expect(restore()).rejects.toThrow(FULL);
    full();
    expect([decode(f, text), f.files.has(file), (await listTrash(p)).length]).toEqual(['Some text.', false, 1]);
  });
  it('leaves its old caption off the figure when its line can’t be saved', async () => {
    const { p, f, s, restore } = await halfDeleted(' The old caption.'), full = failing(p, 'content.txt');
    await expect(restore()).rejects.toThrow(FULL);
    full();
    expect(decode(f, `${s.folder}/section.json`)).not.toContain('The old caption.');
    await restore();
    expect(decode(f, `${s.folder}/section.json`)).toContain('The old caption.');
  });
  it('comes back as a figure of its own when another program took it off the section’s list, or gave it another picture', async () => {
    for (const other of [false, true]) {
      const { f, text, s, id, restore } = await halfDeleted(), path = `${s.folder}/section.json`;
      if (other) await f.writeBytes(`${s.folder}/images/theirs.png`, bytes('theirs'));
      await elsewhere(f, path, (o) => { if (other) (o.figures as Json)[id] = { file: 'images/theirs.png' }; else delete (o.figures as Json)[id]; });
      await restore();
      const now = /!figure\{([^}]+)\}$/.exec(decode(f, text))![1], figures = json(f, path).figures as Record<string, Json>;
      expect(f.files.has(`${s.folder}/${String(figures[now].file)}`)).toBe(true);
      expect(figures[id]?.file).toBe(other ? 'images/theirs.png' : undefined);
    }
  });
  it.each(['text', 'list'])('gets a new ID when another section has that one by now, in its %s', async (where) => {
    const { p, f, text, id, restore } = await halfDeleted(), other = await p.addSection('text', 'Other');
    if (where === 'text') await p.writeSectionText(other, `!figure{${id}}`);
    else await p.setFigureEntry(other, id, { file: 'images/other.png' });
    await restore();
    expect(decode(f, text)).toMatch(/^Some text\.\n!figure\{[^}]+\}$/);
    expect(decode(f, text)).not.toContain(id);
  });
});

describe('a structure drawn for a compound that another program gave a picture', () => {
  const pictured = async () => {
    const { p, f } = await openProject(), c = await p.addCompound(p.dataSections[0].id, undefined, 'New'), path = `${c.folder}/compound.json`;
    await p.setStructure(c, mol('C'));
    await elsewhere(f, path, (o) => { (o.values as Json).structure = { image_override: 'structure.png', image_source: 'chemdraw', from_scheme: true }; });
    return { p, f, c, path, drawn: (): string => decode(f, `${c.folder}/structure.mol`) };
  };
  it('is refused before anything is written', async () => {
    const { p, f, c, path } = await pictured(), write = vi.spyOn(p.folder, 'writeText');
    await expect(p.setStructure(c, mol('N'), mol('C'))).rejects.toThrow('Make the change again to replace that picture.');
    expect(write.mock.calls.filter(([x]) => x.endsWith('structure.mol'))).toEqual([]);
    expect((json(f, path).values as Json).structure).toEqual({ image_override: 'structure.png', image_source: 'chemdraw', from_scheme: true });
    // (made again: it goes in)
    write.mockRestore();
    await p.setStructure(c, mol('N'), mol('C'));
    expect((json(f, path).values as Json).structure).toMatchObject({ image_override: '', from_scheme: false });
  });
  it('is refused also when an earlier version of its structure was agreed to be replaced', async () => {
    const { p, f, c, drawn } = await pictured(), path = `${c.folder}/structure.mol`;
    await f.writeText(path, mol('O'));
    const e = await p.setStructure(c, mol('N'), mol('C')).catch((x: unknown) => x);
    p.keepMine(e as ChangedOutsideError);
    // (that program took its version back meanwhile)
    await f.writeText(path, mol('C'));
    await expect(p.setStructure(c, mol('N'), mol('C'))).rejects.toThrow('a picture as its structure');
    expect(drawn()).toBe(mol('C'));
  });
});

it('a table that another program wrote as soon as it was made stays when its text can’t be saved', async () => {
  const { p, f, s } = await withFigure(), real = p.folder.writeText.bind(p.folder);
  let path = '';
  vi.spyOn(p.folder, 'writeText').mockImplementation(async (rel, text) => { await real(rel, text); if (rel.includes('/tables/')) { path = rel; await real(rel, '{"id":"t-new","rows":[["theirs"]]}'); } });
  await expect(p.addObjects(s, ['t-new'], async (made) => { await p.writeMadeTable(s, { id: 't-new', rows: [['mine']] }, made); throw new Error(FULL); })).rejects.toThrow(FULL);
  expect(decode(f, path)).toContain('theirs');
});

it('captions that could not be moved to their figures are taken off again, but for one that another program changed', async () => {
  const { p, f, s, id } = await withFigure(), two = await p.addTextFigure(s, bytes('<svg/>'), 'svg'), path = `${s.folder}/section.json`, real = p.folder.writeText.bind(p.folder);
  await p.writeSectionText(s, `!figure{${id}} The first.\n!figure{${two}} The second.`);
  const full = vi.spyOn(p.folder, 'writeText').mockImplementation(async (rel, text) => {
    if (!rel.endsWith('content.txt')) return real(rel, text);
    const o = json(f, path);
    const first = (o.figures as Json)[id] as Json;
    for (const k of Object.keys(first)) if (first[k] === 'The first.') first[k] = 'Theirs.';
    await real(path, JSON.stringify(o));
    throw new Error(FULL);
  });
  await expect(p.liftSectionCaptions(s)).rejects.toThrow(FULL);
  full.mockRestore();
  expect(decode(f, path)).toContain('Theirs.');
  expect(decode(f, path)).not.toContain('The second.');
});

it('Undo does not go over what another program saved while captions were moved and taken off again', async () => {
  const { p, f, s, id } = await withFigure(), path = `${s.folder}/section.json`, j = p.folder as JournalFolder;
  await p.writeSectionText(s, `!figure{${id}} The first.`);
  j.settle();
  const before = j.history(false), real = p.folder.writeText.bind(p.folder);
  const full = vi.spyOn(p.folder, 'writeText').mockImplementation(async (rel, text) => {
    if (!rel.endsWith('content.txt')) return real(rel, text);
    await elsewhere(f, path, (o) => { o.name = 'Theirs'; });
    throw new Error(FULL);
  });
  await expect(j.step('Typing', () => p.liftSectionCaptions(s))).rejects.toThrow(FULL);
  full.mockRestore();
  expect(decode(f, path)).not.toContain('The first.');
  // (the failed step comes to nothing, and is none: Undo takes back the one before it)
  expect(j.history(false)).toBe(before);
  // (which wrote this file as well, so it is refused)
  await expect(j.undo()).rejects.toThrow('would overwrite changes made since');
  expect(json(f, path).name).toBe('Theirs');
});

it('a compound restored to a scheme page is shown in the order another program saved meanwhile', async () => {
  const { p, f } = await openProject(), page = p.schemes[0];
  while (page.children.length < 3) await p.addSchemeCompound(page, page.children.length, 'New');
  const [c, ...others] = page.children, list = editorData(page).starting;
  list.splice(0, list.length, ...others.map((x, i) => ({ id: `b-${i}`, compound: x.id })));
  await p.saveScheme(page);
  await p.deleteCompound(c.id);
  const save = p.saveScheme.bind(p), theirs = [...others].reverse().map((x) => x.id);
  // (it leaves the restored compound out, and changes the page's name as this program's change does)
  p.saveScheme = async (k) => { k.data.name = 'Mine'; await elsewhere(f, `${k.folder}/scheme.json`, (o) => { o.children = theirs; o.name = 'Theirs'; }); await save(k); };
  await restoreFromTrash(p, (await listTrash(p))[0].id);
  p.saveScheme = save;
  expect(p.scheme(page.id).children.map((x) => x.id)).toEqual([...theirs, c.id]);
});

it('an X-ray structure that can’t be restored keeps what another program saved in it meanwhile', async () => {
  const { p, f } = await openProject(), c = p.compounds.find((x) => !x.schemeId)!, x = await p.addSection('xray', 'X-ray');
  x.data.compound = c.id;
  await p.saveSection(x);
  await p.setXrayUnderCompound(x.id, true);
  await p.deleteSection(x.id);
  await p.deleteCompound(c.id);
  const entry = (await listTrash(p)).find((e) => e.name.includes('X-ray'))!, node = p.restoreTreeNode.bind(p);
  p.restoreTreeNode = async () => { await elsewhere(f, `${x.folder}/section.json`, (o) => { o.name = 'Theirs'; }); throw new Error(FULL); };
  const j = p.folder as JournalFolder;
  await expect(j.step('Restore', () => restoreFromTrash(p, entry.id))).rejects.toThrow(FULL);
  p.restoreTreeNode = node;
  // (nor does Undo of the failed step go over it: there is none)
  expect(j.history(false)).not.toBe('Restore');
  const path = [...f.files.keys()].find((k) => k.startsWith('trash/') && k.includes(x.id) && k.endsWith('section.json'))!;
  // (and that it is under its compound)
  expect(json(f, path)).toMatchObject({ name: 'Theirs', anchored: true });
});

it('pictures that can’t be printed are looked for in their folder once for all of them', async () => {
  const { p } = await openProject(), s = await p.addSection('text', 'Text');
  for (let i = 0; i < 3; i++) await p.addTextFigure(s, bytes(`II*\0${i}`), 'tif');
  await p.writeSectionText(s, Object.keys(s.data.figures as Json).map((id) => `!figure{${id}}`).join('\n'));
  const list = vi.spyOn(p.folder, 'entries');
  expect((await projectWarnings(p)).filter((w) => w.message.includes('kind of picture that can'))).toHaveLength(3);
  expect(list.mock.calls.filter(([x]) => x === `${s.folder}/images`)).toHaveLength(1);
});
