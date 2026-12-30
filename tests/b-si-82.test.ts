// @vitest-environment jsdom
// What a refused or failed save of an SI project still left behind (coordinators #2481, fourth list). The project is
// the hand-written fixture and the texts are made up; no chemistry values are checked.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { MemoryFolder } from '../src/si/folder';
import { type Json, type SiProject, valuesOf } from '../src/si/project';
import { allBoxes, editorData, markAsCompound, setBoxStructure } from '../src/si/scheme-edit';
import { newCompound } from '../src/si/si-import';
import { applyPlan } from '../src/si/si-import-apply';
import { listTrash, restoreFromTrash } from '../src/si/trash';
import { browserParts, failing } from './c-si-helpers';
import { decode, openProject } from './review-batch06-helpers';

beforeAll(browserParts);

const FULL = 'The disk is full.';
const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
/** A molfile of one carbon. */
const MOL = '\n  Test\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\nM  END\n';
const json = (f: MemoryFolder, path: string): Json => JSON.parse(decode(f, path)) as Json;
/** What `run` says while no file whose path ends in `end` can be written, nor `stuck` moved to where it was. */
async function said(p: SiProject, end: string, stuck: string | null, run: () => Promise<unknown>): Promise<string> {
  const full = failing(p, end), folder = p.folder, real = folder.move.bind(folder);
  const open = vi.spyOn(folder, 'move').mockImplementation((from, to) => (from.startsWith('trash/') && to === stuck ? Promise.reject(new Error('It is open.')) : real(from, to)));
  const message = await run().then(() => '', (e: Error) => e.message);
  full(); open.mockRestore();
  expect(message).toContain(FULL);
  return message;
}

describe('a page whose folder could not come back out of the Trash', () => {
  it('keeps its sub-sections there with it, and Restore brings them all', async () => {
    const { p } = await openProject(), outer = await p.addSection('text', 'Outer'), inner = await p.addSection('text', 'Inner', 0, outer.id);
    expect(await said(p, 'project.json', outer.folder, () => p.deleteSection(outer.id))).toContain('“Outer” could not be put back and is still in the Trash');
    expect(await p.folder.exists(inner.folder)).toBe(false);
    await restoreFromTrash(p, (await listTrash(p))[0].id);
    expect(p.top.filter((x) => x.name === 'Outer').map((x) => x.children.map((c) => c.name))).toEqual([['Inner']]);
    expect([await p.folder.exists(outer.folder), await p.folder.exists(inner.folder)]).toEqual([true, true]);
  });
  it('keeps the compounds of a scheme page there with it', async () => {
    const { p } = await openProject(), page = p.schemes.find((k) => k.children.length)!, child = page.children[0], had = page.children.map((c) => c.id);
    await said(p, 'section.json', page.folder, () => p.deleteScheme(page.id));
    expect(await p.folder.exists(child.folder)).toBe(false);
    await restoreFromTrash(p, (await listTrash(p))[0].id);
    expect(p.scheme(page.id).children.map((c) => c.id)).toEqual(had);
    expect(await p.folder.exists(child.folder)).toBe(true);
  });
});

describe('the message says that it is still in the Trash', () => {
  it('for a general procedure', async () => {
    const { p } = await openProject(), s = p.dataSections[0], gp = await p.addGeneralProcedure(s.id);
    const moved: string[] = [], real = p.folder.move.bind(p.folder);
    const open = vi.spyOn(p.folder, 'move').mockImplementation((from, to) => { if (from.startsWith('trash/')) { moved.push(to); return Promise.reject(new Error('It is open.')); } return real(from, to); });
    const full = failing(p, `${s.folder}/section.json`), message = await p.deleteGeneralProcedure(String(gp.id)).then(() => '', (e: Error) => e.message);
    full(); open.mockRestore();
    expect(moved).toHaveLength(1);
    expect(message).toContain(`“${String(gp.name)}” could not be put back and is still in the Trash`);
  });
  it('for a private file', async () => {
    const { p } = await openProject(), c = p.compounds[0];
    await p.addPrivateFile(c, 'notes.txt', bytes('x'));
    expect(await said(p, 'compound.json', `${c.folder}/private/notes.txt`, () => p.removePrivateItem(c, 'notes.txt'))).toContain('“notes.txt” could not be put back and is still in the Trash');
  });
  it('for an HRMS report', async () => {
    const { p, f } = await openProject(), c = p.compounds[0], name = await p.addHrmsReport(c, 'report.pdf', bytes('%PDF'));
    const path = [...f.files.keys()].find((k) => k.startsWith(c.folder) && k.endsWith(`/${name}`))!;
    expect(await said(p, 'compound.json', path, () => p.removeHrmsReport(c, name))).toContain(`“${name}” could not be put back and is still in the Trash`);
  });
  it('for the file of a section that another one was to replace', async () => {
    const { p } = await openProject(), x = await p.addSection('xray', 'X-ray');
    const old = await p.attachSectionFile(x, 'one.cif', bytes('data_one'));
    expect(await said(p, `${x.folder}/section.json`, `${x.folder}/${old}`, () => p.attachSectionFile(x, 'two.cif', bytes('data_two')))).toContain(`“${old}” could not be put back and is still in the Trash`);
  });
});

it('an X-ray structure that could not be moved says when its place is not saved again', async () => {
  const { p } = await openProject(), c = p.compounds.find((k) => !k.schemeId)!, x = await p.addSection('xray', 'X-ray');
  x.data.compound = c.id;
  await p.saveSection(x);
  await p.setXrayUnderCompound(x.id, true);
  const folder = p.folder, real = folder.writeText.bind(folder);
  let moved = false;
  const full = vi.spyOn(folder, 'writeText').mockImplementation((rel, text) => {
    if (rel === 'project.json') { moved = true; return Promise.reject(new Error(FULL)); }
    return moved && rel === `${x.folder}/section.json` ? Promise.reject(new Error(FULL)) : real(rel, text);
  });
  const message = await p.moveSection(x.id, 0, null).then(() => '', (e: Error) => e.message);
  full.mockRestore();
  expect(message).toContain('“X-ray” could not be saved again under its compound');
  expect(x.data.anchored).toBe(true);
});

/** A scheme page with a compound in a box, whose structure is a pasted picture. */
const pictured = async () => {
  const { p, f } = await openProject(), page = await p.addScheme(p.dataSections[0].id), box = editorData(page).steps[0].products[0];
  await setBoxStructure(p, page, String(box.id), MOL);
  const c = (await markAsCompound(p, page, String(box.id)))!;
  await p.folder.writeBytes(`${c.folder}/structure_image.svg`, bytes('<svg/>'));
  valuesOf(c).structure = { image_override: 'structure_image.svg', image_source: 'chemdraw' };
  await p.saveCompound(c);
  return { p, f, page, c, file: `${page.folder}/scheme.json` };
};

describe('a compound of a scheme page', () => {
  it('that could not be moved leaves the page as another program saved it meanwhile', async () => {
    const { p, f, page, c, file } = await pictured(), s = p.dataSections[0];
    // (the other program put another compound in its box)
    const theirs = JSON.stringify(json(f, file)).split(`"compound":"${c.id}"`).join('"compound":"c-theirs"');
    expect(theirs).toContain('c-theirs');
    await f.writeText(file, theirs);
    await expect(p.moveCompound(c.id, s.id, 0)).rejects.toThrow('Another program changed the same thing');
    expect(allBoxes(p.scheme(page.id)).map(([x]) => x.compound).filter((x) => x === 'c-theirs' || x === c.id)).toEqual(['c-theirs']);
  });
  it('that could not be deleted keeps the copies its page’s file names', async () => {
    const { p, f, page, c, file } = await pictured(), folder = p.folder, [move, write] = [folder.move.bind(folder), folder.writeText.bind(folder)];
    let refused = false;
    const open = vi.spyOn(folder, 'move').mockImplementation((from, to) => { if (from === c.folder) { refused = true; return Promise.reject(new Error('It is open.')); } return move(from, to); });
    const full = vi.spyOn(folder, 'writeText').mockImplementation((rel, text) => (refused && rel === file ? Promise.reject(new Error(FULL)) : write(rel, text)));
    await expect(p.deleteCompound(c.id)).rejects.toThrow('could not be moved to the Trash');
    open.mockRestore(); full.mockRestore();
    const named = [...JSON.stringify(json(f, file).editor).matchAll(/"(editor\/[^"]+)"/g)].map((m) => m[1]);
    expect(named.some((x) => x.endsWith('.svg'))).toBe(true);
    expect(named.filter((x) => !f.files.has(`${page.folder}/${x}`))).toEqual([]);
  });
});

it('a structure picture that Import SI could not save is not left in the folder, and the one before is there again', async () => {
  const { p, f } = await openProject(), ids = p.idReport().ids, at = p.compounds.find((x) => ids.get(x.id) && !x.schemeId)!, cid = ids.get(at.id)!;
  delete valuesOf(at).structure;
  await p.saveCompound(at);
  for (const k of [...f.files.keys()]) if (k.startsWith(`${at.folder}/structure`)) f.files.delete(k);
  await p.reload();
  const run = (): Promise<unknown> => applyPlan(p, { gps: [], references: [], cover: null, sections: [], spectra: [], compounds: [newCompound(cid, 'Test compound', { picture_pdf: bytes('new'), picture_ext: '.pdf' })] } as never, 'si.pdf', { sectionId: at.sectionId });
  const folder = p.folder, real = folder.writeText.bind(folder), path = `${at.folder}/structure_image.pdf`;
  for (const before of [null, 'old']) {
    if (before) f.files.set(path, bytes(before));
    const full = vi.spyOn(folder, 'writeText').mockImplementation((rel, text) => (text.includes('structure_image.pdf') ? Promise.reject(new Error(FULL)) : real(rel, text)));
    await expect(run()).rejects.toThrow(FULL);
    full.mockRestore();
    expect(f.files.has(path) ? decode(f, path) : null).toBe(before);
  }
});
