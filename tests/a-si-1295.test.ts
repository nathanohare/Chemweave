// @vitest-environment jsdom
//
// SI Project: names too long for a disk, what is said about renamed files, files dropped on a page,
// and a Manual ID that could not be saved.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, strToU8, zipSync } from 'fflate';
import { isDeviceName, safeFilename } from '../src/si/ids';
import * as ids from '../src/si/ids';
import { MemoryFolder } from '../src/si/folder';
import { unpackToMemory } from '../src/si/unpack-memory';
import { renamedNote } from '../src/si/packed';
import { renamedMoves } from '../src/si/renamed-refs';
import { SiProject } from '../src/si/project';
import { restoreFromTrash } from '../src/si/trash';
import { addManuscriptFile } from '../src/si/ms-check';
import { setSnapshotFolder, snapshotDocxName, snapshotNameOf } from '../src/si/snapshot-docx';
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

  it('keeps every file when names used up by "_" alone differ only in letter case, in any order', () => {
    const U = '_'.repeat(254);
    const names = [`${U}a`, `${U}A`, `${U}_`, `${U} `, `${U}.`];
    for (let k = 0; k < names.length; k++) {
      const order = [...names.slice(k), ...names.slice(0, k)];
      for (const tail of ['', '/a.txt']) {
        const files: Record<string, Uint8Array> = { 'project.json': strToU8('{}') };
        for (const n of order) files[n + tail] = strToU8(n);
        const got = [...unpackToMemory(zipSync(files), 'Example SI.chemsi').files.values()].map((b) => strFromU8(b));
        // (folders alike but for letter case are one folder on Windows: the second's file is renamed in it)
        expect(got.sort()).toEqual(['{}', ...order].sort());
      }
    }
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

describe('a manuscript file added again', () => {
  it('replaces the one there under a longer name than new files are given', async () => {
    for (const name of [`${'β'.repeat(130)}.pdf`, `${'化'.repeat(100)}.docx`, `${'a'.repeat(240)}.docx`]) {
      const { p, f } = await openProject();
      f.files.set(`manuscript/${name}`, ONE);
      const before = [...f.files.keys()].filter((k) => k.startsWith('manuscript/')).length;
      expect(await addManuscriptFile(p, name, new Uint8Array([2]), true)).toBe(name);
      expect([...f.files.keys()].filter((k) => k.startsWith('manuscript/')).length).toBe(before);
      expect(f.files.get(`manuscript/${name}`)).toEqual(new Uint8Array([2]));
      expect([...f.files.keys()].some((k) => k.startsWith('trash/') && k.endsWith(`/${name}`))).toBe(true);
      // (one not said to replace it is a second file, as before)
      expect(await addManuscriptFile(p, name, ONE)).not.toBe(name);
    }
  });
});

describe('a file restored from the Trash under a name that is taken', () => {
  /** A folder on a disk that holds names of at most 255 bytes. */
  class DiskLike extends MemoryFolder {
    private fits(rel: string): void { for (const part of rel.split('/')) if (bytesOf(part) > 255) throw new Error(`File name too long: ${part}`); }
    override async writeText(rel: string, text: string): Promise<void> { this.fits(rel); await super.writeText(rel, text); }
    override async writeBytes(rel: string, b: Uint8Array): Promise<void> { this.fits(rel); await super.writeBytes(rel, b); }
    override async move(from: string, to: string): Promise<void> { this.fits(to); await super.move(from, to); }
  }
  /** A spectrum with its original beside it, both named `stem`, restored from the Trash into a folder that already has `there`: their names now, and what the spectrum's entry says. */
  const restored = async (f: MemoryFolder, stem: string, there: readonly string[] = []): Promise<{ file: string; original: string; entry: unknown }> => {
    const made = await openProject();
    for (const [k, v] of made.f.files) f.files.set(k, v);
    const p = await SiProject.open(f);
    const at = `${p.compounds[0].folder}/spectra`;
    for (const n of there) f.files.set(`${at}/${n}`, ONE);
    f.files.set(`trash/20260101-120000-x/${stem}.pdf`, new Uint8Array([2]));
    f.files.set(`trash/20260101-120000-x/${stem}.cdxml`, new Uint8Array([3]));
    f.files.set('trash/20260101-120000-x/entry.json', strToU8(JSON.stringify({ kind: 'compound_file', name: stem, item: `${stem}.pdf`, compound_id: p.compounds[0].id, field_key: 'spectra', companions: [`${stem}.cdxml`], item_values: { original: `${stem}.cdxml` } })));
    await restoreFromTrash(p, '20260101-120000-x');
    const named = (byte: number): string => last([...f.files].find(([k, b]) => k.startsWith(`${at}/`) && b[0] === byte)?.[0] ?? '');
    const items = (p.compounds[0].data.values as { spectra: { file: string; original?: string }[] }).spectra;
    return { file: named(2), original: named(3), entry: items.find((x) => x.file === named(2))?.original };
  };
  it('or that no file has keeps its name, and so does the original beside it, on a disk that holds them', async () => {
    // (a disk that counts characters, as Windows does: 100 Chinese letters are 300 bytes)
    for (const stem of ['1H', '化'.repeat(100), 'β'.repeat(200), 'a'.repeat(249)]) {
      expect(await restored(new MemoryFolder('Example'), stem)).toEqual({ file: `${stem}.pdf`, original: `${stem}.cdxml`, entry: `${stem}.cdxml` });
    }
  });
  it('brings back the original under a shorter name only when the disk can’t hold its own', async () => {
    // (the spectrum's name just fits, 255 bytes; its original's extension is longer)
    const got = await restored(new DiskLike('Example'), 'a'.repeat(251));
    expect(got.file).toBe(`${'a'.repeat(251)}.pdf`);
    expect(got.original).toMatch(/^a{249}\.cdxml$/);
    expect(got.entry).toBe(got.original);
    // (one that is there already is kept, and the original restored gets a number)
    const both = await restored(new MemoryFolder('Example'), '1H', ['1H.cdxml']);
    expect(both).toEqual({ file: '1H.pdf', original: '1H (2).cdxml', entry: '1H (2).cdxml' });
  });

  for (const [what, field, dir] of [['a spectrum', 'spectra', 'spectra'], ['an HRMS report', 'hrms_reports', 'hrms'], ['a stored file', 'private_files', 'private'], ['a manuscript file', '', 'manuscript']] as const) {
    it(`gets a name the disk can hold (${what})`, async () => {
      for (const letter of ['a', 'β', '化']) {
        const stem = letter.repeat(Math.floor(249 / bytesOf(letter)));
        const item = `${stem}.pdf`, beside = `${stem}.cdxml`;
        const made = await openProject();
        const f = new DiskLike('Example');
        for (const [k, v] of made.f.files) f.files.set(k, v);
        const p = await SiProject.open(f);
        const c = p.compounds[0];
        const at = field ? `${c.folder}/${dir}` : dir;
        f.files.set(`${at}/${item}`, ONE);
        f.files.set('trash/20260101-120000-x/' + item, new Uint8Array([2]));
        if (field === 'spectra') {
          f.files.set(`${at}/${beside}`, ONE);
          f.files.set('trash/20260101-120000-x/' + beside, new Uint8Array([3]));
        }
        f.files.set('trash/20260101-120000-x/entry.json', strToU8(JSON.stringify({
          kind: field ? 'compound_file' : 'manuscript_file', name: item, item, compound_id: c.id, field_key: field,
          ...(field === 'spectra' ? { companions: [beside], item_values: { original: beside } } : {}),
        })));
        await restoreFromTrash(p, '20260101-120000-x');
        const there = [...f.files].filter(([k]) => k.startsWith(`${at}/`));
        const back = there.find(([, b]) => b[0] === 2)!;
        expect(last(back[0])).toMatch(/ \(2\)\.pdf$/);
        expect(f.files.get(`${at}/${item}`)).toEqual(ONE);
        if (field === 'spectra') {
          // (the original keeps the spectrum's name, and its entry finds it)
          const original = there.find(([, b]) => b[0] === 3)!;
          expect(last(original[0]).replace(/\.cdxml$/, '.pdf')).toBe(last(back[0]));
          const items = (p.compounds[0].data.values as { spectra: { file: string; original?: string }[] }).spectra;
          expect(items.find((x) => x.file === last(back[0]))?.original).toBe(last(original[0]));
        }
        expect([...f.files.keys()].filter((k) => k.startsWith('trash/'))).toEqual([]);
      }
    });
  }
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
    // (a Word snapshot's mark, and the "_" a device's name gets, are counted too)
    for (const stem of ['文'.repeat(80), '文'.repeat(82), 'é'.repeat(120), `aux.${'a'.repeat(300)}`, '🧪'.repeat(60)]) {
      p.file = `/data/${stem}.chemsi`;
      const name = snapshotNameOf(p);
      expect(bytesOf(name), name).toBeLessThanOrEqual(255);
      expect(name).toMatch(/ \(Snapshot\)\.docx$/);
      for (const part of (await saveSnapshot(p)).split('/')) { expect(bytesOf(part), part).toBeLessThanOrEqual(255); expect(isDeviceName(part)).toBe(false); }
    }
    for (const long of [`aux.${'a'.repeat(300)}`, `con${' '.repeat(300)}`, `nul.${'β'.repeat(200)}`]) expect(bytesOf(ids.fitStem(long, '.chemsi') + '.chemsi')).toBeLessThanOrEqual(255);
  });
});

describe('the note about renamed files', () => {
  it('says a renamed folder once, not every file in it', () => {
    const files = Array.from({ length: 12 }, (_, i) => `NUL/${i}.txt → _NUL/${i}.txt`);
    const note = renamedNote([...files, 'sections/aux.cdxml → sections/_aux.cdxml']);
    expect(note).toContain('renamed: NUL/ → _NUL/ (12 files), sections/aux.cdxml → sections/_aux.cdxml.');
    expect(note).toMatch(/^A folder and a file in this project have names Windows can't use, so they were renamed/);
    // (a file in it renamed too is said with its own names; an empty folder's note stands as it is)
    expect(renamedNote(['NUL/aux.txt → _NUL/_aux.txt', 'AUX/ → _AUX/'])).toContain('renamed: NUL/aux.txt → _NUL/_aux.txt, AUX/ → _AUX/.');
  });

  it('says whether a folder or a file was renamed, and counts every file in the folder', () => {
    expect(renamedNote(['NUL/a.txt → _NUL/a.txt', 'NUL/aux.txt → _NUL/_aux.txt', 'NUL/x/b.txt → _NUL/x/b.txt']))
      .toMatch(/^A folder and a file in this project have .* renamed: NUL\/ → _NUL\/ \(3 files\), NUL\/aux\.txt → _NUL\/_aux\.txt\./);
    expect(renamedNote(['NUL/a.txt → _NUL/a.txt'])).toMatch(/^A folder in this project has a name Windows can't use, so it was renamed: NUL\/ → _NUL\/\./);
    expect(renamedNote(['AUX/ → _AUX/'])).toMatch(/^A folder in this project has a name Windows can't use, so it was renamed: AUX\/ → _AUX\/\./);
    expect(renamedNote(['AUX/ → _AUX/', 'NUL/1.txt → _NUL/1.txt', 'NUL/2.txt → _NUL/2.txt'])).toMatch(/^2 folders in this project have /);
    // (a long name kept as long, with "_" in front, was renamed for the name it shares)
    const long = `${'β'.repeat(200)}.txt`;
    expect(renamedNote([`${long} → _${long}`])).toMatch(/^A file in this project shares a name with another file or folder/);
  });

  it('reads names that hold an arrow themselves', () => {
    const names = ['a → b', 'x', 'a → b → c', ' → '];
    for (const dir of names) for (const file of names) {
      expect(ids.splitRename(`${dir}/NUL/${file}.txt → ${dir}/_NUL/${file}.txt`)).toEqual([`${dir}/NUL/${file}.txt`, `${dir}/_NUL/${file}.txt`]);
      expect(renamedNote([`${dir}/NUL/${file}.txt → ${dir}/_NUL/${file}.txt`])).toContain(`renamed: ${dir}/NUL/ → ${dir}/_NUL/.`);
      expect(renamedMoves([`${dir}/aux.txt → ${dir}/_aux.txt`], '')).toEqual([[`${dir}/aux.txt`, `${dir}/_aux.txt`]]);
    }
    expect(ids.splitRename('no arrow')).toBeNull();
  });

  it('says a name cut for a Linux disk was too long, not shared or refused by Windows', () => {
    const note = renamedNote([`${'β'.repeat(200)}.txt → ${'β'.repeat(125)}.txt`]);
    expect(note).toMatch(/^A file in this project has a name too long for this computer, so it was renamed: /);
  });
});

describe('Find Structure in Files, when some files were left out', () => {
  it('says which limit it was', () => {
    const say = (...leftOut: string[]): string => findInFiles.partialNote({ complete: !leftOut.length, leftOut });
    expect(say()).toBe('');
    // (each cause in its own words, those the desktop app gives)
    expect(say('files')).toContain('Only the first 20,000 files were searched');
    expect(say('entries')).toContain('too many files and folders');
    expect(say('depth')).toContain('nested more than 12 deep');
    expect(say('device')).toContain('a name Windows keeps for a device');
    expect(say('unreadable')).toContain('could not be opened');
    for (const why of ['depth', 'device', 'link', 'unreadable']) expect(say(why)).not.toContain('smaller folder');
    expect(say('unreadable', 'device')).toMatch(/device.*could not be opened/);
    const rust = readFileSync(join(__dirname, '../src-tauri/src/folders.rs'), 'utf8');
    const given = new Set([...rust.matchAll(/self\.leave_out\("(\w+)"\)/g)].map((m) => m[1]));
    expect(given.size).toBe(6);
    for (const why of given) expect(say(why), why).not.toContain('Some files were left out.');
  });

  it('says it also when no file was listed', async () => {
    const w = new findInFiles.FindInFilesWindow({
      flash, pickFolder: async () => null, listFolder: async () => ({ files: [], complete: false, leftOut: ['unreadable'] }),
      selected: async () => 'none', toSmiles: async () => 'CCO', deps: {} as never,
      index: { read: async () => ({}) as never, write: async () => {} }, open: async () => {}, lastFolder: { get: () => '/data', set: () => {} },
    });
    await w.open({ smiles: 'CCO' });
    await w.search();
    expect(document.querySelector('.find-files [role=status]')!.textContent).toMatch(/files are in that folder\. \(Some files or folders could not be opened/);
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
    expect(flashes.filter((m) => m.includes('movie.mp4'))).toEqual(['“movie.mp4” is not a PDF, Word or ChemDraw file.', 'Added paper.docx. “movie.mp4” is not a PDF, Word or ChemDraw file.']);
    // (said at once, and again with what was added, whose message would hide the first)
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
