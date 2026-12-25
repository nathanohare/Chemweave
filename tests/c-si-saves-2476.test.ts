// @vitest-environment jsdom
//
// What a change to an SI project leaves behind when it can't all be saved: files of a figure or table, what is said of the
// Trash, and the step of Undo. The project is the hand-written fixture and the texts are made up; no chemistry values are checked.
import { describe, expect, it, vi } from 'vitest';
import { MemoryFolder } from '../src/si/folder';
import { JournalFolder } from '../src/si/journal';
import type { Json, SiProject, SiSection } from '../src/si/project';
import { projectWarnings } from '../src/si/project-warnings';
import { listTrash, restoreFromTrash } from '../src/si/trash';
import { failing } from './c-si-helpers';
import './doc-mode-harness';
import { decode, flashes, makeMode, openProject, show, tabOf } from './review-batch06-helpers';

const FULL = 'The disk is full.';
const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
/** Every file but what Undo keeps, with its text. */
const files = (f: MemoryFolder): string[] => [...f.files].filter(([k]) => !/^(?:build|\.)/i.test(k)).map(([k, b]) => `${k}: ${new TextDecoder().decode(b)}`).sort();
/** `run` fails, as nothing whose path ends so can be written, and leaves the folder and the section as they were. */
async function leavesNothing(p: SiProject, f: MemoryFolder, end: string, s: SiSection, run: () => Promise<unknown>): Promise<void> {
  const had = files(f), data = JSON.stringify(s.data), full = failing(p, end);
  await expect(run()).rejects.toThrow(FULL);
  full();
  expect(files(f)).toEqual(had);
  expect(JSON.stringify(s.data)).toBe(data);
}
/** The same for the first file written as bytes whose path ends so. */
async function whilePicturesFail(p: SiProject, end: string, run: () => Promise<unknown>): Promise<void> {
  const folder = p.folder, real = folder.writeBytes.bind(folder);
  const full = vi.spyOn(folder, 'writeBytes').mockImplementation((rel, b) => (rel.endsWith(end) ? Promise.reject(new Error(FULL)) : real(rel, b)));
  await expect(run()).rejects.toThrow(FULL);
  full.mockRestore();
}
/** A Custom section with a figure (a picture and its drawing) and a table, both in its text. */
async function withObjects(): Promise<{ p: SiProject; f: MemoryFolder; j: JournalFolder; s: SiSection; figure: string; table: string }> {
  const { p, f, j } = await openProject(), s = await p.addSection('text', 'Notes');
  const figure = await p.addTextFigure(s, bytes('<svg/>'), 'svg', { vector: bytes('<CDXML/>'), vectorExt: 'cdxml' });
  const table = await p.addTextTable(s, { rows: [['a', 'b']], footnotes: [] });
  await p.writeSectionText(s, `Some text.\n!figure{${figure}}\n!table{${table}}`);
  // (saved as it is written from here on)
  await p.setFigureEntry(s, figure, (now) => ({ ...now }));
  return { p, f, j, s, figure, table };
}

describe('a figure or table', () => {
  it('that could not be restored stays in the Trash, and nothing of it in the section', async () => {
    const { p, f, s, figure, table } = await withObjects();
    await p.deleteTextObject(s, 'figure', figure);
    await p.deleteTextObject(s, 'table', table);
    const trash = await listTrash(p);
    for (const kind of ['figure', 'table']) {
      const back = (): Promise<string> => restoreFromTrash(p, trash.find((e) => e.kind === kind)!.id);
      await leavesNothing(p, f, `${s.folder}/content.txt`, s, back);
      if (kind === 'figure') {
        await leavesNothing(p, f, `${s.folder}/section.json`, s, back);
        const had = files(f);
        await whilePicturesFail(p, '.cdxml', back);
        expect(files(f)).toEqual(had);
      }
      await back();
    }
    expect(await listTrash(p)).toEqual([]);
    expect((await p.readSectionText(s)).split('\n')).toHaveLength(3);
    expect([...f.files.keys()].filter((x) => x.startsWith(`${s.folder}/images/`))).toHaveLength(2);
  });
  it('that could not be deleted is where it was', async () => {
    const { p, f, s, figure, table } = await withObjects();
    await leavesNothing(p, f, `${s.folder}/content.txt`, s, () => p.deleteTextObject(s, 'table', table));
    await leavesNothing(p, f, `${s.folder}/content.txt`, s, () => p.deleteTextObject(s, 'figure', figure));
    await leavesNothing(p, f, `${s.folder}/section.json`, s, () => p.deleteTextObject(s, 'figure', figure));
    // (a picture another figure shows too: the copy made for the Trash goes as well)
    await p.setFigureEntry(s, 'f-other', { file: (s.data.figures as Record<string, { file: string }>)[figure].file, label: '' });
    await leavesNothing(p, f, `${s.folder}/section.json`, s, () => p.deleteTextObject(s, 'figure', figure));
    await p.deleteTextObject(s, 'figure', figure);
    expect((await listTrash(p)).map((e) => e.kind)).toEqual(['figure']);
  });
  it('that could not be deleted stays in the Trash when its place in the text can’t be put back', async () => {
    const { p, f, s, figure } = await withObjects(), folder = p.folder;
    // (the text is saved without it, and nothing can be written from then on)
    const text = failing(p, 'section.json'), full = vi.spyOn(folder, 'writeBytes').mockRejectedValue(new Error(FULL));
    const said = await p.deleteTextObject(s, 'figure', figure).then(() => '', (e: Error) => e.message);
    text(); full.mockRestore();
    expect(said).toBe(`${FULL} The figure is in the Trash: restore it from there.`);
    const [entry] = await listTrash(p);
    expect(decode(f, `${s.folder}/content.txt`)).not.toContain('!figure');
    await restoreFromTrash(p, entry.id);
    expect(decode(f, `${s.folder}/content.txt`)).toContain('!figure');
  });
  it('whose file could not come back out of the Trash is named so', async () => {
    const { p, f, s, table } = await withObjects(), had = decode(f, `${s.folder}/content.txt`), full = failing(p, 'content.txt'), folder = p.folder, real = folder.move.bind(folder);
    const open = vi.spyOn(folder, 'move').mockImplementation((from, to) => (from.startsWith('trash/') ? Promise.reject(new Error('It is open.')) : real(from, to)));
    const said = await p.deleteTextObject(s, 'table', table).then(() => '', (e: Error) => e.message);
    full(); open.mockRestore();
    expect(said).toBe(`${FULL} The table’s file could not be put back and is still in the Trash.`);
    expect(decode(f, `${s.folder}/content.txt`)).toBe(had);
  });
  /** Deleting the figure fails, and so do moves back out of the Trash of what ends so. */
  const stuckDelete = async (p: SiProject, s: SiSection, figure: string, end: string): Promise<string> => {
    const full = failing(p, 'content.txt'), folder = p.folder, real = folder.move.bind(folder);
    const open = vi.spyOn(folder, 'move').mockImplementation((from, to) => (from.startsWith('trash/') && from.endsWith(end) ? Promise.reject(new Error('It is open.')) : real(from, to)));
    const said = await p.deleteTextObject(s, 'figure', figure).then(() => '', (e: Error) => e.message);
    full(); open.mockRestore();
    return said;
  };
  it('whose drawing or picture stayed in the Trash gets it back with Restore', async () => {
    for (const [end, words] of [['.cdxml', '“figure.cdxml” could not be put back and is still in the Trash'], ['.svg', 'The figure’s file could not be put back']]) {
      const { p, f, s, figure } = await withObjects(), had = files(f);
      expect(await stuckDelete(p, s, figure, end)).toContain(words);
      expect(files(f)).not.toEqual(had);
      await restoreFromTrash(p, (await listTrash(p))[0].id);
      expect(files(f).map((x) => x.split(':')[0])).toEqual(had.map((x) => x.split(':')[0]));
      expect((await p.readSectionText(s)).match(/!figure/g)).toHaveLength(1);
      expect(await listTrash(p)).toEqual([]);
    }
  });
  it('not deleted leaves a text with Windows line ends as it was', async () => {
    const { p, f, s, figure } = await withObjects(), path = `${s.folder}/content.txt`;
    f.files.set(path, bytes(decode(f, path).split('\n').join('\r\n')));
    await leavesNothing(p, f, `${s.folder}/section.json`, s, () => p.deleteTextObject(s, 'figure', figure));
  });
  it('that was cropped comes back whole, or not at all', async () => {
    const { p, f, s, figure } = await withObjects(), figs = s.data.figures as Record<string, Json>;
    const original = String(figs[figure].file), copy = await p.addSectionPicture(s, 'edited.png', bytes('edited'));
    await p.setFigureEntry(s, figure, (now) => ({ ...now, file: copy, chemweave_picture: { original, copy, rotate: 90, flip: false, crop: [0, 0, 1, 1] } }));
    await p.deleteTextObject(s, 'figure', figure);
    const [entry] = await listTrash(p);
    await leavesNothing(p, f, `${s.folder}/section.json`, s, () => restoreFromTrash(p, entry.id));
    await restoreFromTrash(p, entry.id);
    expect([...f.files.keys()].filter((x) => x.startsWith(`${s.folder}/images/`))).toHaveLength(3);
  });
  it('a restored table does not take the place of one there', async () => {
    const { p, f, s, table } = await withObjects(), path = `${s.folder}/tables/${table}.json`;
    await p.deleteTextObject(s, 'table', table);
    f.files.set(path, bytes('{"id": "new"}'));
    await restoreFromTrash(p, (await listTrash(p))[0].id);
    expect(decode(f, path)).toBe('{"id": "new"}');
    expect([...f.files.keys()].filter((x) => x.startsWith(`${s.folder}/tables/`))).toHaveLength(2);
  });
});

describe('put in a text that could not be saved', () => {
  type Mode = Record<string, (...a: unknown[]) => Promise<void>>;
  const png = { name: 'x.png', bytes: bytes('x') };
  it('a new figure or table leaves nothing', async () => {
    const { p, f, s } = await withObjects(), mode = makeMode({ pickFiles: async () => [png] });
    show(mode, tabOf(p));
    const run = mode as unknown as Mode, count = (): number => Object.keys(s.data.figures as Json).length;
    for (const insert of [() => run.newFigure(s, 'picture'), () => run.newTable(s)]) {
      const had = files(f), figures = count(), full = failing(p, 'content.txt');
      flashes.length = 0;
      await insert();
      full();
      expect(flashes.join()).toContain(FULL);
      expect(files(f)).toEqual(had);
      expect(count()).toBe(figures);
      await insert();
    }
    expect(count()).toBe(2);
    expect((await p.readSectionText(s)).split('\n')).toHaveLength(5);
  });
  it('the first figure of a section leaves its file as it was, and can be put in again', async () => {
    const { p, f } = await openProject(), s = await p.addSection('text', 'Empty');
    await p.saveSection(s);
    const add = (): Promise<void> => p.addObjects(s, ['f-1'], async (made) => {
      await p.setFigureEntry(s, 'f-1', { file: await p.addSectionPicture(s, 'x.png', bytes('x'), {}, made), label: '' });
      await p.writeSectionText(s, '!figure{f-1}');
    });
    await leavesNothing(p, f, 'content.txt', s, add);
    await add();
    expect(f.files.has(`${s.folder}/images/x.png`)).toBe(true);
  });
});

it('a picture that could not be added or copied leaves no file', async () => {
  const { p, f, s, figure } = await withObjects(), to = await p.addSection('text', 'Other');
  await p.saveSection(to);
  const add = (): Promise<string> => p.addTextFigure(to, bytes('<svg/>'), 'svg', { vector: bytes('<CDXML/>'), vectorExt: 'cdxml' });
  await leavesNothing(p, f, `${to.folder}/section.json`, to, add);
  await leavesNothing(p, f, `${to.folder}/section.json`, to, () => p.copyTextFigure(s, figure, to, 'f-new'));
  const had = files(f);
  await whilePicturesFail(p, '.cdxml', add);
  expect(files(f)).toEqual(had);
  await add();
  expect(f.files.has(`${to.folder}/images/figure.cdxml`)).toBe(true);
});

it('the message names what stayed in the Trash', async () => {
  const { p } = await openProject(), outer = await p.addSection('text', 'Outer'), inner = await p.addSection('text', 'Inner', 0, outer.id);
  const full = failing(p, 'project.json'), folder = p.folder, real = folder.move.bind(folder);
  const open = vi.spyOn(folder, 'move').mockImplementation((from, to) => (from.startsWith('trash/') && to === inner.folder ? Promise.reject(new Error('It is open.')) : real(from, to)));
  const said = await p.deleteSection(outer.id).then(() => '', (e: Error) => e.message);
  full(); open.mockRestore();
  expect(said).toContain(FULL);
  expect(said).toContain('“Inner” could not be put back and is still in the Trash');
  expect(said).not.toContain('“Outer”');
});

it('what stayed in the Trash can be restored into the section or scheme page that came back', async () => {
  const { p } = await openProject(), outer = await p.addSection('text', 'Outer'), inner = await p.addSection('text', 'Inner', 0, outer.id);
  const page = p.schemes.find((k) => k.children.length)!, child = page.children[0], order = p.dataSections.map((s) => s.items.map((i) => i.id));
  const folder = p.folder, real = folder.move.bind(folder);
  for (const [end, stuck, name, run] of [['project.json', inner.folder, 'Inner', () => p.deleteSection(outer.id)], ['section.json', child.folder, '', () => p.deleteScheme(page.id)]] as const) {
    const full = failing(p, end);
    const open = vi.spyOn(folder, 'move').mockImplementation((from, to) => (from.startsWith('trash/') && to === stuck ? Promise.reject(new Error('It is open.')) : real(from, to)));
    const said = await run().then(() => '', (e: Error) => e.message);
    full(); open.mockRestore();
    expect(said).toContain(`${name}” could not be put back and is still in the Trash: restore it from there.`);
    await restoreFromTrash(p, (await listTrash(p))[0].id);
    expect(await folder.exists(stuck)).toBe(true);
    expect(await listTrash(p)).toEqual([]);
  }
  expect(p.top.filter((x) => x.name === 'Outer').map((x) => x.children.map((c) => c.name))).toEqual([['Inner']]);
  expect(JSON.stringify(JSON.parse(await folder.readText('project.json') ?? '')).split(outer.id)).toHaveLength(2);
  expect(p.dataSections.map((s) => s.items.map((i) => i.id))).toEqual(order);
});

describe('a part that stayed in the Trash, restored after the project was read and saved again', () => {
  const stuckAt = async (p: SiProject, end: string, stuck: string, run: () => Promise<unknown>): Promise<void> => {
    const full = failing(p, end), folder = p.folder, real = folder.move.bind(folder);
    const open = vi.spyOn(folder, 'move').mockImplementation((from, to) => (from.startsWith('trash/') && to === stuck ? Promise.reject(new Error('It is open.')) : real(from, to)));
    await expect(run()).rejects.toThrow('still in the Trash');
    full(); open.mockRestore();
  };
  it.each(['Mid', 'Inner'])('section %s', async (name) => {
    const { p } = await openProject(), outer = await p.addSection('text', 'Outer'), mid = await p.addSection('text', 'Mid', 0, outer.id), inner = await p.addSection('text', 'Inner', 0, mid.id);
    await stuckAt(p, 'project.json', (name === 'Mid' ? mid : inner).folder, () => p.deleteSection(outer.id));
    await p.reload();
    await p.saveSettings();
    await restoreFromTrash(p, (await listTrash(p))[0].id);
    await p.reload();
    const names = (l: readonly SiSection[]): unknown[] => l.map((x) => [x.name, ...names(x.children)]);
    expect(names(p.top.filter((x) => ['Outer', 'Mid', 'Inner'].includes(x.name)))).toEqual([['Outer', ['Mid', ['Inner']]]]);
  });
  it('a compound of a scheme page', async () => {
    const { p } = await openProject(), page = p.schemes.find((k) => k.children.length)!, had = page.children.map((c) => c.id);
    await stuckAt(p, 'section.json', page.children[0].folder, () => p.deleteScheme(page.id));
    await p.reload();
    await p.saveScheme(p.scheme(page.id));
    await restoreFromTrash(p, (await listTrash(p))[0].id);
    expect(p.scheme(page.id).children.map((c) => c.id).sort()).toEqual([...had].sort());
  });
  it('a scheme page whose compound can’t be moved yet can be restored later', async () => {
    const { p, f } = await openProject(), page = p.schemes.find((k) => k.children.length)!, child = page.children[0].folder;
    await p.deleteScheme(page.id);
    const had = files(f), [entry] = await listTrash(p), folder = p.folder, real = folder.move.bind(folder);
    const open = vi.spyOn(folder, 'move').mockImplementation((from, to) => (to === child ? Promise.reject(new Error('It is open.')) : real(from, to)));
    await expect(restoreFromTrash(p, entry.id)).rejects.toThrow('It is open.');
    open.mockRestore();
    expect(files(f)).toEqual(had);
    await restoreFromTrash(p, entry.id);
    expect(await folder.exists(child)).toBe(true);
  });
});

describe('Undo', () => {
  const made = async (): Promise<{ f: MemoryFolder; j: JournalFolder }> => {
    const f = new MemoryFolder('Example');
    await f.writeText('notes/a.txt', 'one');
    const j = new JournalFolder(f);
    await j.step('First', () => j.writeText('notes/a.txt', 'two'));
    return { f, j };
  };
  it('has no step for a change that was put right again', async () => {
    const { f, j } = await made();
    await j.undo();
    await j.step('Failed', async () => {
      await j.writeText('notes/new/b.txt', 'b');
      await j.writeText('notes/a.txt', 'other');
      await j.move('notes/a.txt', 'trash/x/a.txt');
      await j.move('trash/x/a.txt', 'notes/a.txt');
      await j.writeText('notes/a.txt', 'one');
      await j.remove('notes/new/b.txt');
    }).catch(() => {});
    expect(j.history(false)).toBeNull();
    expect(j.history(true)).toBe('First');
    await j.redo();
    expect(decode(f, 'notes/a.txt')).toBe('two');
  });
  it('keeps the step of a change that left something', async () => {
    const { f, j } = await made();
    const changes: Record<string, () => Promise<void>> = {
      write: async () => { await j.writeText('notes/b.txt', 'b'); },
      remove: async () => { await j.remove('notes/a.txt'); },
      move: async () => { await j.move('notes/a.txt', 'notes/c.txt'); },
      replace: async () => { await j.move('notes/a.txt', 'trash/x/a.txt'); await j.writeText('notes/a.txt', 'new'); },
      'move a new file': async () => { await j.writeText('notes/d.txt', 'd'); await j.move('notes/d.txt', 'trash/x/d.txt'); },
    };
    for (const [name, change] of Object.entries(changes)) {
      const had = files(f);
      await j.step(name, change);
      expect(j.history(false)).toBe(name);
      expect(await j.undo()).toBe(name);
      expect(files(f)).toEqual(had);
    }
  });
  it('names the step it takes back, not a change that came to nothing', async () => {
    const { j } = await made();
    await j.writeText('notes/b.txt', 'b');
    await j.remove('notes/b.txt');
    expect(j.history(false)).toBe('First');
  });
  it('and Redo work for a step with a deletion that failed in it', async () => {
    const { p, f, j, s, figure, table } = await withObjects();
    j.settle();
    await j.step('Both', async () => {
      const full = failing(p, 'content.txt');
      await p.deleteTextObject(s, 'figure', figure).catch(() => {});
      full();
      await p.deleteTextObject(s, 'table', table);
    });
    const after = files(f);
    await j.undo();
    await j.redo();
    expect(files(f)).toEqual(after);
  });
  it('keeps what was in a Trash folder the step described and took away', async () => {
    const { f, j } = await made();
    await f.writeText('trash/x/old.txt', 'old');
    await j.step('Take away', async () => { await j.writeText('trash/x/entry.json', '{}'); await j.removeTrash('trash/x'); });
    await j.undo();
    expect(decode(f, 'trash/x/old.txt')).toBe('old');
  });
  it('has none for a section that could not be deleted', async () => {
    const { p, j, s } = await withObjects();
    j.settle();
    const last = j.history(false), full = failing(p, 'project.json');
    await j.step('Delete Section', () => p.deleteSection(s.id)).catch(() => {});
    full();
    expect(j.history(false)).toBe(last);
  });
});

it('a picture is judged by what it holds, not by its name', async () => {
  const { p } = await openProject(), s = await p.addSection('text', 'Notes');
  // (no source needed: the start of a PNG file, 40 by 30 pixels, as the PNG standard lays it out)
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30, 8, 6, 0, 0, 0]);
  const good = await p.addTextFigure(s, png, 'tif'), tiff = await p.addTextFigure(s, bytes('II*\0'), 'tif', { stem: 'scan' });
  await p.writeSectionText(s, `!figure{${good}}\n!figure{${tiff}}`);
  const said = (await projectWarnings(p)).filter((w) => w.check === 'object' && w.message.includes("can't be printed")).map((w) => w.message);
  expect(said).toHaveLength(1);
  expect(said[0]).toContain('scan.tif');
});
