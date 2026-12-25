// What a change to an SI project leaves behind when it can't all be saved: files of a figure or table, what is said of the
// Trash, and the step of Undo. The project is the hand-written fixture and the texts are made up; no chemistry values are checked.
import { describe, expect, it, vi } from 'vitest';
import type { MemoryFolder } from '../src/si/folder';
import { JournalFolder } from '../src/si/journal';
import { MemoryFolder as Folder } from '../src/si/folder';
import type { SiProject, SiSection } from '../src/si/project';
import { projectWarnings } from '../src/si/project-warnings';
import { listTrash, restoreFromTrash } from '../src/si/trash';
import { failing } from './c-si-helpers';
import { decode, openProject } from './review-batch06-helpers';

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

describe('Undo', () => {
  const made = async (): Promise<{ f: MemoryFolder; j: JournalFolder }> => {
    const f = new Folder('Example');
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
