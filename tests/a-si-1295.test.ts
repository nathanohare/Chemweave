// @vitest-environment jsdom
//
// SI Project: names too long for a disk, what is said about renamed files, files dropped on a page,
// and a Manual ID that could not be saved.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, zipSync } from 'fflate';
import { isDeviceName, safeFilename } from '../src/si/ids';
import * as ids from '../src/si/ids';
import { MemoryFolder } from '../src/si/folder';
import { unpackToMemory } from '../src/si/unpack-memory';
import { renamedNote } from '../src/si/packed';
import { addManuscriptFile } from '../src/si/ms-check';
import { setSnapshotFolder, snapshotDocxName } from '../src/si/snapshot-docx';
import { saveSnapshot } from '../src/si/snapshot';
import * as findInFiles from '../src/ui/find-in-files';
import { SiManuscriptPage, newManuscriptState } from '../src/ui/si-manuscript';
import { SiAttachmentPage } from '../src/ui/si-attachment';
import { modalWindows, openProject, tick } from './review-batch06-helpers';

const bytesOf = (name: string): number => new TextEncoder().encode(name).length;
const last = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
const ONE = new Uint8Array([1]);

let flashes: string[] = [];
const flash = (m: string): void => { flashes.push(m); };
beforeAll(modalWindows);
beforeEach(() => { flashes = []; document.body.innerHTML = ''; });

describe('names of underscores cut to one name on unpack', () => {
  it('keeps every file, in files and in folders', () => {
    const U = (n: number): string => '_'.repeat(n);
    const names = [`${U(300)}.txt`, `${U(301)}.txt`, U(255), `${U(254)}  `, `${U(300)}/a.txt`, `${U(301)}/a.txt`];
    const files: Record<string, Uint8Array> = { 'project.json': strToU8('{}') };
    for (const n of names) files[n] = strToU8(n);
    const folder = unpackToMemory(zipSync(files), 'Example SI.chemsi');
    expect([...folder.files.values()].map((b) => strFromU8(b)).sort()).toEqual(['{}', ...names].sort());
    for (const path of folder.files.keys()) for (const part of path.split('/')) expect(part.length).toBeLessThanOrEqual(255);
  });
});

describe('a new file with a long name', () => {
  // (255 bytes is the most a Linux name holds; Windows and macOS count 255 UTF-16 units)
  for (const [what, stem] of [['Latin letters', 'a'.repeat(300)], ['Greek letters', 'β'.repeat(200)], ['characters outside the BMP', '🧪'.repeat(100)]] as const) {
    it(`is added under a name every disk can hold, twice (${what})`, async () => {
      const { p, f } = await openProject();
      const c = p.compounds[0];
      const s = p.sections.find((x) => x.type === 'data')!;
      const made = [
        await p.addAttachment(c, 'spectra', `${stem}.pdf`, ONE), await p.addAttachment(c, 'spectra', `${stem}.pdf`, ONE),
        last(await p.addSectionPicture(s, `${stem}.png`, ONE, { cdxml: ONE })), last(await p.addSectionPicture(s, `${stem}.png`, ONE, { cdxml: ONE })),
        await addManuscriptFile(p, `${stem}.docx`, ONE), await addManuscriptFile(p, `${stem}.docx`, ONE),
      ];
      const sec = await p.addSection('file', 'Att');
      made.push(await p.attachSectionFile(sec, `${stem}.pdf`, ONE));
      expect(new Set(made).size).toBe(6);   // (the section's file has the spectrum's name, in a folder of its own)
      for (const n of made) expect(n).toMatch(/^[^�]+(?: \(2\))?\.(?:pdf|png|docx)$/);
      for (const path of f.files.keys()) expect(bytesOf(last(path)), path).toBeLessThanOrEqual(255);
      expect(made[1]).toMatch(/ \(2\)\.pdf$/);
      // (the drawing's CDXML beside the picture keeps its name)
      expect(f.files.has(`${s.folder}/images/${made[3].replace(/png$/, 'cdxml')}`)).toBe(true);
    });
  }

  it('is not changed when it fits, and never ends up a device name or ending in a space', () => {
    for (const n of ['1H NMR.pdf', 'Notes', `${'a'.repeat(251)}.txt`, 'report.final version of the data']) {
      const { stem, ext } = ids.newFilename(safeFilename(n));
      expect(stem + ext).toBe(n);
    }
    expect(ids.newFilename('a.b.pdf', 3)).toEqual({ stem: 'a.b (3)', ext: '.pdf' });
    const dev = ids.newFilename(safeFilename(`aux${' '.repeat(300)}z.pdf`));
    expect(isDeviceName(dev.stem + dev.ext)).toBe(false);
    const bare = ids.newFilename(safeFilename(`${'a'.repeat(251)}    ${'b'.repeat(40)}`));
    expect(bare.stem + bare.ext).toBe('a'.repeat(251));
  });
});

describe('snapshots of a project with a long name', () => {
  it('have names every disk can hold', async () => {
    // (80 characters is the most of a title a snapshot's name has: 240 bytes in Chinese)
    expect(bytesOf(snapshotDocxName('化'.repeat(200)))).toBeLessThanOrEqual(255);
    expect(snapshotDocxName('化'.repeat(20))).toBe(`${'化'.repeat(20)} (Snapshot).docx`);
    const { p } = await openProject();
    const beside = new MemoryFolder('/data');
    p.file = `/data/${'a'.repeat(248)}.chemsi`;
    setSnapshotFolder(p, beside);
    const dest = await saveSnapshot(p);
    for (const part of dest.split('/')) expect(bytesOf(part)).toBeLessThanOrEqual(255);
    expect(dest).toMatch(/^a+ Snapshots\//);
  });
});

describe('the note about renamed files', () => {
  it('says a renamed folder once, not every file in it', () => {
    const files = Array.from({ length: 12 }, (_, i) => `NUL/${i}.txt → _NUL/${i}.txt`);
    const note = renamedNote([...files, 'sections/aux.cdxml → sections/_aux.cdxml']);
    expect(note).toContain('renamed: NUL/ → _NUL/ (12 files), sections/aux.cdxml → sections/_aux.cdxml.');
    expect(note).toMatch(/^13 files in this project/);
    // (a file in it renamed too is said with its own names; an empty folder's note stands as it is)
    expect(renamedNote(['NUL/aux.txt → _NUL/_aux.txt', 'AUX/ → _AUX/'])).toContain('renamed: NUL/aux.txt → _NUL/_aux.txt, AUX/ → _AUX/.');
  });

  it('says a name cut for a Linux disk was too long, not shared or refused by Windows', () => {
    const note = renamedNote([`${'β'.repeat(200)}.txt → ${'β'.repeat(125)}.txt`]);
    expect(note).toMatch(/^A file in this project has a name too long for this computer, so it was renamed: /);
  });
});

describe('Find Structure in Files, when some files were left out', () => {
  it('says which limit it was', () => {
    const files = [{ path: 'a.cdxml', size: 1, modified: 0 }];
    expect(findInFiles.partialNote({ files, complete: true })).toBe('');
    expect(findInFiles.partialNote({ files, complete: false })).toMatch(/^ \(Some files were left out/);
    expect(findInFiles.partialNote({ files: Array.from({ length: 20_000 }, () => files[0]), complete: false })).toContain('Only the first 20,000 files were searched');
  });
});

describe('a file of the wrong kind dropped on an SI page', () => {
  const drop = (on: Element, files: { name: string; read: () => Promise<ArrayBuffer> }[]): void => {
    const e = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'dataTransfer', { value: { types: ['Files'], files: files.map((f) => ({ name: f.name, arrayBuffer: f.read })) } });
    on.dispatchEvent(e);
  };

  it('is refused on the Manuscript Check page before it is read', async () => {
    const { p } = await openProject();
    const page = new SiManuscriptPage({
      project: p, flash, pickFiles: async () => [], openDocuments: () => [], smiles: async () => null, facts: async () => [],
      act: async (_l, f) => { await f(); }, openAt: () => {}, resultChanged: () => {},
    }, newManuscriptState());
    document.body.append(page.el);
    const bad = vi.fn(async () => new ArrayBuffer(8)), good = vi.fn(async () => new ArrayBuffer(8));
    drop(page.el, [{ name: 'movie.mp4', read: bad }, { name: 'paper.docx', read: good }]);
    await tick(20);
    expect(good).toHaveBeenCalledTimes(1);
    expect(bad).not.toHaveBeenCalled();
    expect(flashes.filter((m) => m.includes('movie.mp4'))).toEqual(['“movie.mp4” is not a PDF, Word or ChemDraw file.']);
    // (nor is anything read for a project open read-only)
    p.readOnly = true;
    drop(page.el, [{ name: 'other.docx', read: good }]);
    await tick(20);
    expect(good).toHaveBeenCalledTimes(1);
    expect(flashes.at(-1)).toBe('This SI project is open read-only.');
  });

  it('is refused on an Attachment page before it is read', async () => {
    const { p } = await openProject();
    const sec = await p.addSection('file', 'Att');
    const page = new SiAttachmentPage({ project: p, section: sec, flash, pickFiles: async () => [], pdfPages: async () => null, redraw: () => {} });
    document.body.append(page.el);
    const bad = vi.fn(async () => new ArrayBuffer(8));
    drop(page.el.querySelector('.si-attach-stage')!, [{ name: 'movie.mp4', read: bad }]);
    await tick(20);
    expect(bad).not.toHaveBeenCalled();
    expect(flashes.at(-1)).toMatch(/^movie\.mp4 is not a PDF or a picture/);
  });
});

describe('a Manual ID that could not be saved', () => {
  it('is left as it was, so no later save writes it', async () => {
    const { p, f } = await openProject();
    const c = p.compounds[0];
    for (const had of ['7', undefined]) {
      if (had === undefined) delete c.data.id_override; else c.data.id_override = had;
      const fail = vi.spyOn(f, 'writeText').mockRejectedValue(new Error('disk full'));
      await expect(p.setIdOverride(c, '99')).rejects.toThrow(/disk full/);
      fail.mockRestore();
      expect(c.data.id_override).toBe(had);
      expect(Object.hasOwn(c.data, 'id_override')).toBe(had !== undefined);
      await p.saveCompound(c);
      expect(f.text(`${c.folder}/compound.json`)).not.toContain('"99"');
    }
    await p.setIdOverride(c, ' 99 ');
    expect(c.data.id_override).toBe('99');
  });
});
