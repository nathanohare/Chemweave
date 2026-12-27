// @vitest-environment jsdom
// What a refused or failed save of an SI project still left behind (coordinators #2481, second list). The project is
// the hand-written fixture and the texts are made up; no chemistry values are checked.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { MemoryFolder } from '../src/si/folder';
import { mergedDictionary } from '../src/si/dictionary';
import { figureKey, ownPlacement, storeOwnPlacement } from '../src/si/placement';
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

it('a flag added after another program deleted the flags’ file keeps the others', async () => {
  const { p, f } = await openProject(), s = p.sections[0], path = 'chemweave-flags.json';
  await f.writeText(path, JSON.stringify({ version: 1, threads: {}, notes: {}, later: { kept: true } }));
  await p.reload();
  const flags = p.sections.find((x) => x.id === s.id)!;
  await p.addFlagNote({ section: flags.id }, 'Check the first.', true);
  f.files.delete(path);
  await p.addFlagNote({ section: flags.id }, 'Check the second.', true);
  expect(Object.values(json(f, path).notes as Json).map((n) => (n as Json).comment)).toEqual(['Check the first.', 'Check the second.']);
  expect(json(f, path).later).toEqual({ kept: true });
  expect(p.leftUndone.join()).toContain('written again');
});

it('a figure pasted in a text that can’t be saved leaves nothing in the project’s settings', async () => {
  const { p, f, s, id } = await withFigure();
  await p.changeSettings(['chemweave_layout'], () => storeOwnPlacement(p.settings, figureKey(id), { position: 'right' }));
  expect(ownPlacement(p.settings, figureKey(id))).not.toEqual({});
  const had = decode(f, 'project.json'), full = failing(p, 'content.txt');
  await expect(p.addObjects(s, ['f-copy'], async (made) => { await p.copyTextFigure(s, id, s, 'f-copy', '', made); await p.writeSectionText(s, 'New'); })).rejects.toThrow(FULL);
  full();
  expect(decode(f, 'project.json')).toBe(had);
  expect(ownPlacement(p.settings, figureKey('f-copy'))).toEqual({});
});

it('a structure drawn where another program put a picture is not saved over it unasked', async () => {
  const { p, f } = await openProject(), c = await p.addCompound(p.dataSections[0].id, undefined, 'New'), path = `${c.folder}/compound.json`;
  await p.saveCompound(c);
  await elsewhere(f, path, (o) => { (o.values as Json).structure = { image_override: 'structure.png', image_source: 'chemdraw' }; });
  await expect(p.setStructure(c, mol('N'), '')).rejects.toBeInstanceOf(ChangedOutsideError);
  expect((json(f, path).values as Json).structure).toMatchObject({ image_override: 'structure.png', image_source: 'chemdraw' });
  expect([p.hasStructure(c), f.files.has(`${c.folder}/structure.mol`)]).toEqual([false, false]);
  // (drawn again: it replaces the picture)
  await p.setStructure(c, mol('N'), '');
  expect((json(f, path).values as Json).structure).toMatchObject({ image_override: '' });
  expect(decode(f, `${c.folder}/structure.mol`)).toContain(' N ');
});

describe('a structure drawn over one that another program gave a picture', () => {
  const withPicture = async () => {
    const { p, f } = await openProject(), c = await p.addCompound(p.dataSections[0].id, undefined, 'New'), path = `${c.folder}/compound.json`;
    await p.setStructure(c, mol('C'));
    await elsewhere(f, path, (o) => { (o.values as Json).structure = { image_override: 'structure.png', image_source: 'chemdraw' }; });
    return { p, f, c, path, shown: (): unknown => ((json(f, path).values as Json).structure as Json).image_override };
  };
  it('is refused once, and the structure stays', async () => {
    const { p, f, c, shown } = await withPicture();
    await expect(p.setStructure(c, mol('N'), mol('C'))).rejects.toBeInstanceOf(ChangedOutsideError);
    expect([shown(), decode(f, `${c.folder}/structure.mol`)]).toEqual(['structure.png', mol('C')]);
    await p.setStructure(c, mol('N'), mol('C'));
    expect([shown(), decode(f, `${c.folder}/structure.mol`)]).toEqual(['', mol('N')]);
  });
  it('that can’t be saved leaves the picture for the next save', async () => {
    const { p, c, path, shown } = await withPicture(), folder = p.folder, real = folder.writeText.bind(folder);
    let n = 0;
    const full = vi.spyOn(folder, 'writeText').mockImplementation((rel, text) => (rel === path && ++n === 2 ? Promise.reject(new Error(FULL)) : real(rel, text)));
    await expect(p.setStructure(c, mol('N'))).rejects.toThrow(FULL);
    full.mockRestore();
    await p.saveCompound(c);
    expect(shown()).toBe('structure.png');
  });
});

describe('a figure', () => {
  it('that could not be deleted as its text is locked is where it was', async () => {
    const { p, f, s, id, text } = await withFigure(), real = p.folder.readText.bind(p.folder), full = failing(p, 'content.txt'), had = [...f.files.keys()].filter((k) => k.startsWith(s.folder));
    let first = true;
    const read = vi.spyOn(p.folder, 'readText').mockImplementation((rel) => { if (rel !== text || first) { if (rel === text) first = false; return real(rel); } return Promise.reject(new Error('It is locked.')); });
    await expect(p.deleteTextObject(s, 'figure', id)).rejects.toThrow();
    full(); read.mockRestore();
    expect([...f.files.keys()].filter((k) => k.startsWith(s.folder))).toEqual(expect.arrayContaining(had));
    expect(await listTrash(p)).toEqual([]);
  });
  it('that could not be deleted stays in the Trash when its text can’t be read', async () => {
    const { p, f, s, id, text } = await withFigure(), full = failing(p, 'section.json'), real = p.folder.readText.bind(p.folder);
    let gone = false;
    const write = vi.spyOn(p.folder, 'writeBytes'), read = vi.spyOn(p.folder, 'readText').mockImplementation((rel) => (rel === text && gone ? Promise.reject(new Error('It is locked.')) : real(rel)));
    const put = p.writeSectionText.bind(p);
    p.writeSectionText = async (...a) => { await put(...a); gone = true; };
    await expect(p.deleteTextObject(s, 'figure', id)).rejects.toThrow('The figure is in the Trash');
    full(); write.mockRestore(); read.mockRestore();
    p.writeSectionText = put;
    expect(await listTrash(p)).toHaveLength(1);
    await restoreFromTrash(p, (await listTrash(p))[0].id);
    expect(decode(f, text)).toContain('!figure');
  });
  it('that could not be restored leaves a text with Windows line ends as it was', async () => {
    const { p, f, s, id, text } = await withFigure();
    await p.writeSectionText(s, `One.\nTwo.\n!figure{${id}}`);
    await p.deleteTextObject(s, 'figure', id);
    f.files.set(text, bytes('One.\r\nTwo.\r\n'));
    const full = failing(p, 'section.json');
    await expect(restoreFromTrash(p, (await listTrash(p))[0].id)).rejects.toThrow(FULL);
    full();
    expect(decode(f, text)).toBe('One.\r\nTwo.\r\n');
  });
});

it('a table’s caption that could not be moved is taken off again, and what another program changed in it stays', async () => {
  const { p, f } = await openProject(), s = await p.addSection('text', 'Notes'), id = await p.addTextTable(s, { rows: [['a', 'b']], footnotes: [] }), path = `${s.folder}/tables/${id}.json`;
  await p.writeSectionText(s, `!table{${id}} The yields.`);
  const folder = p.folder, real = folder.writeText.bind(folder);
  const full = vi.spyOn(folder, 'writeText').mockImplementation(async (rel, text) => {
    if (!rel.endsWith('content.txt')) return real(rel, text);
    await elsewhere(f, path, (o) => { o.rows = [['a', 'theirs']]; });
    throw new Error(FULL);
  });
  await expect(p.liftSectionCaptions(s)).rejects.toThrow(FULL);
  full.mockRestore();
  expect(json(f, path).rows).toEqual([['a', 'theirs']]);
  expect(decode(f, path)).not.toContain('The yields');
});

describe('Change to Reaction Scheme', () => {
  it('saves the scheme page with its compound in its step, or not at all', async () => {
    const { p, f } = await openProject(), c = p.compounds.find((x) => !x.schemeId)!, had = p.schemes.length, folder = p.folder, real = folder.writeText.bind(folder);
    let saves = 0;
    const full = vi.spyOn(folder, 'writeText').mockImplementation(async (rel, text) => { if (rel.endsWith('scheme.json') && text.includes(c.id) && ++saves > 1) throw new Error(FULL); return real(rel, text); });
    const k = await p.convertToScheme(c.id).catch(() => null);
    full.mockRestore();
    await p.reload();
    const now = p.schemes.find((x) => x.id === k?.id);
    expect([p.schemes.length, now?.children.map((x) => x.id), JSON.stringify(now?.data.editor).includes(c.id)]).toEqual([had + 1, [c.id], true]);
    expect((json(f, `${now!.folder}/scheme.json`).editor as { starting: unknown[]; steps: { products: unknown[] }[] }).steps[0].products).toHaveLength(1);
  });
});

describe('a section restored from the Trash', () => {
  it('keeps that it was under its compound when it can’t be put back', async () => {
    const { p, f } = await openProject(), c = p.compounds.find((x) => !x.schemeId)!, x = await p.addSection('xray', 'X-ray');
    x.data.compound = c.id;
    await p.saveSection(x);
    await p.setXrayUnderCompound(x.id, true);
    await p.deleteSection(x.id);
    await p.deleteCompound(c.id);
    const entry = (await listTrash(p)).find((e) => e.name.includes('X-ray'))!, full = failing(p, 'project.json');
    await expect(restoreFromTrash(p, entry.id)).rejects.toThrow(FULL);
    full();
    const path = [...f.files.keys()].find((k) => k.startsWith('trash/') && k.includes(x.id) && k.endsWith('section.json'))!;
    expect(json(f, path).anchored).toBe(true);
  });
  it('goes back between the sub-sections it was between', async () => {
    const { p } = await openProject(), top = await p.addSection('text', 'Top'), names = ['A', 'B', 'C'];
    for (const [i, n] of names.entries()) await p.addSection('text', n, i, top.id);
    const kids = (): string[] => p.sections.find((x) => x.id === top.id)!.children.map((x) => x.name);
    expect(kids()).toEqual(names);
    const stuck = top.children[1].folder, full = failing(p, 'project.json'), folder = p.folder, real = folder.move.bind(folder);
    const open = vi.spyOn(folder, 'move').mockImplementation((from, to) => (from.startsWith('trash/') && to === stuck ? Promise.reject(new Error('It is open.')) : real(from, to)));
    await expect(p.deleteSection(top.id)).rejects.toThrow('still in the Trash');
    full(); open.mockRestore();
    await p.reload();
    await p.saveSettings();
    expect(kids()).toEqual(['A', 'C']);
    await restoreFromTrash(p, (await listTrash(p))[0].id);
    expect(kids()).toEqual(names);
  });
});

it('a long list of words another program added comes in at once, each where it was', () => {
  expect(mergedDictionary('alpha\nbeta', 'alpha\nmine\nbeta', 'first\nalpha\none\ntwo\n\nlast\nbeta')).toBe('first\nalpha\none\ntwo\nmine\nbeta\nlast');
  const words = Array.from({ length: 20_000 }, (_, i) => `word${i}`), t = performance.now();
  expect(mergedDictionary('', 'mine', words.join('\n')).split('\n')).toHaveLength(20_001);
  expect(performance.now() - t).toBeLessThan(2000);
});

it('a compound that could not be deleted is out of the order once it is', async () => {
  const { p, f } = await openProject(), s = p.dataSections[0], path = `${s.folder}/section.json`;
  while (s.items.length < 4) await p.addCompound(s.id, undefined, 'New');
  const c = s.items.filter((x) => x.kind === 'compound').at(-1)!;
  // (refused, as another program gave the section another name than the one not saved yet here)
  s.name = 'Mine';
  await elsewhere(f, path, (o) => { o.name = 'Theirs'; });
  await expect(p.deleteCompound(c.id)).rejects.toBeInstanceOf(ChangedOutsideError);
  expect(s.items).toContain(c);
  await p.deleteCompound(c.id);
  expect(json(f, path).compound_order).toEqual(s.items.map((x) => x.id));
});

it('a picture that another program wrote anew stays when the figure it was made for can’t be saved', async () => {
  const { p, f, s } = await withFigure();
  let rel = '';
  await expect(p.addObjects(s, ['f-new'], async (made) => {
    rel = await p.addSectionPicture(s, 'x.png', bytes('mine'), { cdxml: bytes('drawing') }, made);
    await f.writeBytes(`${s.folder}/${rel}`, bytes('theirs'));
    throw new Error(FULL);
  })).rejects.toThrow(FULL);
  expect([decode(f, `${s.folder}/${rel}`), f.files.has(`${s.folder}/${rel.replace('.png', '.cdxml')}`)]).toEqual(['theirs', false]);
});

it('a large picture that can’t be printed is read again by the project check only once it was changed', async () => {
  const { p, f } = await openProject(), s = await p.addSection('text', 'Text');
  await p.addTextFigure(s, bytes('II*\0'), 'tif');
  const [id] = Object.keys(s.data.figures as Json), file = `${s.folder}/${String(((s.data.figures as Json)[id] as Json).file)}`;
  await p.writeSectionText(s, `!figure{${id}}`);
  const read = vi.spyOn(p.folder, 'readBytes'), reads = (): number => read.mock.calls.filter(([x]) => x === file).length;
  const isSaid = async (): Promise<boolean> => (await projectWarnings(p)).some((w) => w.message.includes('kind of picture that can'));
  expect([await isSaid(), await isSaid(), reads()]).toEqual([true, true, 1]);
  // (a PNG by what it holds)
  await f.writeBytes(file, new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1, 8, 6]));
  expect([await isSaid(), reads()]).toEqual([false, 2]);
});

describe('restored from the Trash', () => {
  it('a figure does not take away what another program typed in the text while its files were copied', async () => {
    const { p, f, s, id, text } = await withFigure();
    await p.deleteTextObject(s, 'figure', id);
    const add = p.addSectionPicture.bind(p);
    vi.spyOn(p, 'addSectionPicture').mockImplementation(async (...a) => { const got = await add(...a); await f.writeText(text, 'Some text.\nTheirs.'); return got; });
    await expect(restoreFromTrash(p, (await listTrash(p))[0].id)).rejects.toBeInstanceOf(ChangedOutsideError);
    expect([decode(f, text), await listTrash(p)]).toEqual(['Some text.\nTheirs.', [expect.anything()]]);
  });
  it('a compound of a scheme page is shown where it is saved when the page can’t be saved again', async () => {
    const { p, f } = await openProject(), page = p.schemes[0];
    while (page.children.length < 3) await p.addSchemeCompound(page, page.children.length, 'New');
    // (the first is in no box, the others are)
    const [c, ...others] = page.children, list = editorData(page).starting;
    list.splice(0, list.length, ...others.map((x, i) => ({ id: `b-${i}`, compound: x.id })));
    await p.saveScheme(page);
    await p.deleteCompound(c.id);
    // (it goes back in the page's list first, and the page is saved again with its boxes' order)
    let n = 0; const real = p.folder.writeText.bind(p.folder);
    vi.spyOn(p.folder, 'writeText').mockImplementation((path, t) => (path.endsWith('scheme.json') && ++n > 1 ? Promise.reject(new Error(FULL)) : real(path, t)));
    await restoreFromTrash(p, (await listTrash(p))[0].id);
    expect(n).toBeGreaterThan(1);
    const now = p.scheme(page.id);
    expect(now.children.map((x) => x.id)).toEqual(json(f, `${now.folder}/scheme.json`).children);
  });
});
