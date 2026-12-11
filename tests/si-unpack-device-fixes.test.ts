// SI Project unpack, Windows device-name handling, and rename-note persistence (coordinators #1139).

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { strFromU8, strToU8, zipSync } from 'fflate';
import { avoidDeviceName, isDeviceName, safeFilename } from '../src/si/ids';
import { entryPath, unpackToMemory } from '../src/si/unpack-memory';
import { MemoryFolder } from '../src/si/folder';
import { SiProject } from '../src/si/project';
import { SiFiles, renamedNote } from '../src/si/packed';

const readSrc = (p: string): string => readFileSync(p, 'utf8');

describe('SI folder listing and opening with unreadable device-named files', () => {
  class ThrowingTextFolder extends MemoryFolder {
    constructor(private broken: ReadonlySet<string>) { super('Example SI'); }
    override async readText(rel: string): Promise<string | null> {
      if (this.broken.has(rel)) throw new Error(`${rel} is not an ordinary file (it may be a pipe or a device), so it was not read.`);
      return super.readText(rel);
    }
  }

  it('opens an SI project and records a warning when a compound text file cannot be read', async () => {
    const brokenPath = 'sections/s-1_data/compounds/c-1_one/aux.txt';
    const folder = new ThrowingTextFolder(new Set([brokenPath]));
    folder.files.set('project.json', strToU8(JSON.stringify({ format_version: 1, title: 'Example SI', section_tree: [{ id: 's-1' }] })));
    folder.files.set('sections/s-1_data/section.json', strToU8(JSON.stringify({ id: 's-1', type: 'data', name: 'Data', compound_order: ['c-1'] })));
    folder.files.set('sections/s-1_data/compounds/c-1_one/compound.json', strToU8(JSON.stringify({ id: 'c-1', fields: [{ key: 'procedure' }], values: {} })));
    folder.files.set('sections/s-1_data/compounds/c-1_one/procedure.txt', strToU8('Stirred at room temperature.'));
    folder.files.set(brokenPath, strToU8('unreadable'));

    const p = await SiProject.open(folder);
    expect(p.compounds).toHaveLength(1);
    expect(p.compoundText(p.compounds[0], 'procedure')).toBe('Stirred at room temperature.');
    expect(p.warnings.some((w) => w.includes(brokenPath) && w.includes('could not be read'))).toBe(true);
  });

  it('never writes over a compound text file that could not be read', async () => {
    const brokenPath = 'sections/s-1_data/compounds/c-1_one/procedure.txt';
    const folder = new ThrowingTextFolder(new Set([brokenPath]));
    folder.files.set('project.json', strToU8(JSON.stringify({ format_version: 1, title: 'Example SI', section_tree: [{ id: 's-1' }] })));
    folder.files.set('sections/s-1_data/section.json', strToU8(JSON.stringify({ id: 's-1', type: 'data', name: 'Data', compound_order: ['c-1'] })));
    folder.files.set('sections/s-1_data/compounds/c-1_one/compound.json', strToU8(JSON.stringify({ id: 'c-1', fields: [{ key: 'procedure' }], values: {} })));
    folder.files.set(brokenPath, strToU8('Stirred at room temperature.'));
    const p = await SiProject.open(folder);
    expect(p.compoundText(p.compounds[0], 'procedure')).toBe('');
    await expect(p.writeCompoundText(p.compounds[0], 'procedure', 'Typed over.')).rejects.toThrow(/not overwritten/);
    expect(strFromU8(folder.files.get(brokenPath)!)).toBe('Stirred at room temperature.');
    await p.reload();
    await expect(p.writeCompoundText(p.compounds[0], 'procedure', 'Typed over.')).rejects.toThrow(/not overwritten/);
  });

  it('keeps an unreadable text file never written over after its compound is moved, whatever its letter case', async () => {
    const brokenPath = 'sections/s-1_data/compounds/c-1_one/Procedure.txt';
    const folder = new ThrowingTextFolder(new Set([brokenPath]));
    folder.files.set('project.json', strToU8(JSON.stringify({ format_version: 1, title: 'Example SI', section_tree: [{ id: 's-1' }, { id: 's-2' }] })));
    folder.files.set('sections/s-1_data/section.json', strToU8(JSON.stringify({ id: 's-1', type: 'data', name: 'Data', compound_order: ['c-1'] })));
    folder.files.set('sections/s-2_more/section.json', strToU8(JSON.stringify({ id: 's-2', type: 'data', name: 'More', compound_order: [] })));
    folder.files.set('sections/s-1_data/compounds/c-1_one/compound.json', strToU8(JSON.stringify({ id: 'c-1', fields: [{ key: 'procedure' }], values: {} })));
    folder.files.set(brokenPath, strToU8('Stirred at room temperature.'));
    const p = await SiProject.open(folder);
    // (the disk lists Procedure.txt; the field's file is procedure.txt: one file where case is ignored)
    await expect(p.writeCompoundText(p.compounds[0], 'procedure', 'Typed over.')).rejects.toThrow(/not overwritten/);
    const was = p.compounds[0].folder;
    (p as unknown as { renameKnown(from: string, to: string): void }).renameKnown(was, 'sections/s-2_more/compounds/c-1_one');
    p.compounds[0].folder = 'sections/s-2_more/compounds/c-1_one';
    await expect(p.writeCompoundText(p.compounds[0], 'procedure', 'Typed over.')).rejects.toThrow(/not overwritten/);
  });

  it('outside round 2: guards an unreadable text file with an upper-case extension (Procedure.TXT)', async () => {
    const brokenPath = 'sections/s-1_data/compounds/c-1_one/Procedure.TXT';
    const folder = new ThrowingTextFolder(new Set([brokenPath]));
    folder.files.set('project.json', strToU8(JSON.stringify({ format_version: 1, title: 'Example SI', section_tree: [{ id: 's-1' }] })));
    folder.files.set('sections/s-1_data/section.json', strToU8(JSON.stringify({ id: 's-1', type: 'data', name: 'Data', compound_order: ['c-1'] })));
    folder.files.set('sections/s-1_data/compounds/c-1_one/compound.json', strToU8(JSON.stringify({ id: 'c-1', fields: [{ key: 'procedure' }], values: {} })));
    folder.files.set(brokenPath, strToU8('Stirred at room temperature.'));
    const p = await SiProject.open(folder);
    await expect(p.writeCompoundText(p.compounds[0], 'procedure', 'Typed over.')).rejects.toThrow(/not overwritten/);
  });

  it('desktop directory listers and packer skip Windows device names on Windows', () => {
    const foldersRs = readSrc('src-tauri/src/folders.rs');
    expect(foldersRs).toMatch(/fn si_list_dir_entries[\s\S]*?windows_device_path\(&name\)/);
    expect(foldersRs).toMatch(/self\.skip_devices\s*&&\s*crate::windows_device_path\(&name\)/);
    const siFileRs = readSrc('src-tauri/src/si_file.rs');
    expect(siFileRs).toMatch(/fn files_of[\s\S]*?windows_device_path\(&name\)/);
  });
});

describe('Windows device-name guards across TypeScript and desktop shell', () => {
  it('aligns TypeScript device list with Rust (CLOCK$, trailing colon, COM1-9 only)', () => {
    for (const name of ['CLOCK$', 'clock$.txt', 'NUL:', 'COM1:', 'CON', 'aux.cdxml', 'LPT²']) {
      expect(isDeviceName(name), name).toBe(true);
    }
    for (const name of ['COM0', 'lpt0.txt', 'COM10', 'console.txt']) {
      expect(isDeviceName(name), name).toBe(false);
    }
    expect(avoidDeviceName('CLOCK$.txt')).toBe('CLOCK$_.txt');
    expect(avoidDeviceName('NUL:')).toBe('NUL_:');
    expect(safeFilename('CLOCK$.pdf')).toBe('CLOCK$_.pdf');
    expect(safeFilename('CON.pdf')).toBe('CON_.pdf');
    expect(safeFilename('..')).toBe('file');
    // (names the project's files always avoided stay avoided, so earlier files are found: com0_.txt)
    expect(avoidDeviceName('COM0.txt')).toBe('COM0_.txt');
    expect(safeFilename('lpt0')).toBe('lpt0_');
  });

  it('guards OLE object copies and desktop write_bytes / pack_within against device names', () => {
    const mainTs = readSrc('src/main.ts');
    const oleStart = mainTs.indexOf('async function openObjectFile(');
    const oleBody = mainTs.slice(oleStart, mainTs.indexOf('\n}', oleStart));
    expect(oleBody).toContain('safeFilename(file.name)');
    const libRs = readSrc('src-tauri/src/lib.rs');
    expect(libRs).toMatch(/fn write_bytes_checked[\s\S]*?windows_device_path\(path\)/);
    const siFileRs = readSrc('src-tauri/src/si_file.rs');
    expect(siFileRs).toMatch(/fn pack_within[\s\S]*?windows_device_path\(&file\.to_string_lossy\(\)\)/);
  });
});

describe('SI unpack folder collisions, duplicates, and web parity', () => {
  it('entryPath keeps repeated slashes and renames Windows device and colon names', () => {
    expect(entryPath('a//b.txt')).toBe('a/b.txt');
    expect(entryPath('sections/aux.cdxml')).toBe('sections/_aux.cdxml');
    expect(entryPath('sections/Scheme 1: overview.cdxml')).toBe('sections/Scheme 1_ overview.cdxml');
    expect(entryPath('NUL/x.txt')).toBe('_NUL/x.txt');
    expect(entryPath('AUX/C:notes.txt')).toBe('_AUX/C_notes.txt');
    expect(entryPath('/etc/passwd')).toBeNull();
    expect(entryPath('C:/x.txt')).toBeNull();
    expect(entryPath('./x.txt')).toBe('x.txt');
    expect(entryPath('../evil.txt')).toBeNull();
    expect(entryPath('folder/')).toBeNull();
  });

  it('keeps renamed device-named folders separate from an existing folder of that name', () => {
    const bytes = zipSync({
      'project.json': strToU8('{"title": "Example"}'),
      '_NUL/a.txt': strToU8('real'),
      'NUL/b.txt': strToU8('from-nul-b'),
      'NUL/c.txt': strToU8('from-nul-c'),
    });
    const folder = unpackToMemory(bytes, 'Example.chemsi');
    expect(strFromU8(folder.files.get('_NUL/a.txt')!)).toBe('real');
    expect(strFromU8(folder.files.get('__NUL/b.txt')!)).toBe('from-nul-b');
    expect(strFromU8(folder.files.get('__NUL/c.txt')!)).toBe('from-nul-c');
    expect(folder.files.has('_NUL/b.txt')).toBe(false);
    expect(folder.renamed).toEqual(['NUL/b.txt → __NUL/b.txt', 'NUL/c.txt → __NUL/c.txt']);
  });

  it('keeps nested renamed folders separate from existing sibling folders and files in either order', () => {
    for (const entries of [
      [['project.json', '{}'], ['NUL/AUX/1.txt', 'from-aux'], ['NUL/_AUX/2.txt', 'from-under-aux']],
      [['project.json', '{}'], ['NUL/_AUX/2.txt', 'from-under-aux'], ['NUL/AUX/1.txt', 'from-aux']],
    ] as const) {
      const z: Record<string, Uint8Array> = {};
      for (const [k, v] of entries) z[k] = strToU8(v);
      const folder = unpackToMemory(zipSync(z), 'Example.chemsi');
      expect(strFromU8(folder.files.get('_NUL/__AUX/1.txt')!)).toBe('from-aux');
      expect(strFromU8(folder.files.get('_NUL/_AUX/2.txt')!)).toBe('from-under-aux');
      expect(folder.files.has('_NUL/_AUX/1.txt')).toBe(false);
    }
    // (deeper nesting and file-vs-folder / file-vs-file collisions inside a renamed folder)
    const deep = unpackToMemory(zipSync({
      'project.json': strToU8('{}'),
      'NUL/aux.txt': strToU8('dev-file'),
      'NUL/_aux.txt': strToU8('real-file'),
      'NUL/CON/a.txt': strToU8('dev-dir'),
      'NUL/_CON': strToU8('real-sibling-file'),
      'NUL/AUX/COM1/1.txt': strToU8('d1'),
      'NUL/AUX/_COM1/2.txt': strToU8('d2'),
      'NUL/_AUX/COM1/3.txt': strToU8('d3'),
      'NUL/_AUX/_COM1/4.txt': strToU8('d4'),
    }), 'Example.chemsi');
    expect(strFromU8(deep.files.get('_NUL/__aux.txt')!)).toBe('dev-file');
    expect(strFromU8(deep.files.get('_NUL/_aux.txt')!)).toBe('real-file');
    expect(strFromU8(deep.files.get('_NUL/__CON/a.txt')!)).toBe('dev-dir');
    expect(strFromU8(deep.files.get('_NUL/_CON')!)).toBe('real-sibling-file');
    expect(strFromU8(deep.files.get('_NUL/__AUX/__COM1/1.txt')!)).toBe('d1');
    expect(strFromU8(deep.files.get('_NUL/__AUX/_COM1/2.txt')!)).toBe('d2');
    expect(strFromU8(deep.files.get('_NUL/_AUX/__COM1/3.txt')!)).toBe('d3');
    expect(strFromU8(deep.files.get('_NUL/_AUX/_COM1/4.txt')!)).toBe('d4');
  });

  it('keeps both a file _aux and a folder aux/ in either entry order', () => {
    for (const entries of [
      [['project.json', '{}'], ['_aux', 'file'], ['aux/x.txt', 'in-dir']],
      [['project.json', '{}'], ['aux/x.txt', 'in-dir'], ['_aux', 'file']],
    ] as const) {
      const z: Record<string, Uint8Array> = {};
      for (const [k, v] of entries) z[k] = strToU8(v);
      const folder = unpackToMemory(zipSync(z), 'Example.chemsi');
      expect(strFromU8(folder.files.get('_aux')!)).toBe('file');
      expect(strFromU8(folder.files.get('__aux/x.txt')!)).toBe('in-dir');
    }
  });

  it('keeps duplicate paths (a//b and a/b) and case variants without overwriting', () => {
    const bytes = zipSync({
      'project.json': strToU8('{"title": "Example"}'),
      'sections//a.txt': strToU8('first'),
      'sections/a.txt': strToU8('second'),
      'sections/Note.txt': strToU8('upper'),
      'sections/note.txt': strToU8('lower'),
    });
    const folder = unpackToMemory(bytes, 'Example.chemsi');
    expect(strFromU8(folder.files.get('sections/a.txt')!)).toBe('first');
    expect(strFromU8(folder.files.get('sections/_a.txt')!)).toBe('second');
    expect(strFromU8(folder.files.get('sections/Note.txt')!)).toBe('upper');
    expect(strFromU8(folder.files.get('sections/_note.txt')!)).toBe('lower');
    expect(folder.renamed).toEqual(['sections/a.txt → sections/_a.txt', 'sections/note.txt → sections/_note.txt']);
  });

  it('keeps entries written with a leading "./", as the desktop app does', () => {
    const zip = zipSync({ './project.json': strToU8(JSON.stringify({ format_version: 1, title: 'Example SI', section_tree: [] })), './sections/a.txt': strToU8('a') });
    const folder = unpackToMemory(zip, 'Example SI.chemsi');
    expect(folder.files.has('project.json')).toBe(true);
    expect(folder.files.has('sections/a.txt')).toBe(true);
  });

  it('refuses a project file rather than leave out a file whose "_" spellings are used up', () => {
    const long = 'x'.repeat(250) + '.txt';
    const entries: Record<string, Uint8Array> = { 'project.json': strToU8('{"format_version":1,"title":"Example SI","section_tree":[]}') };
    // ("a/x…", "a//x…", "a///x…": one file, spelled 400 ways; past 251 "_" the name cut to 255 units stops changing)
    for (let k = 1; k <= 400; k++) entries['a' + '/'.repeat(k) + long] = strToU8(String(k));
    expect(() => unpackToMemory(zipSync(entries), 'Example SI.chemsi')).toThrow(/no name was left for its file/);
  });

  it('refuses a project file nested more than 64 folders deep, and keeps the exact project.json first', () => {
    const deep = Array.from({ length: 65 }, () => 'd').join('/') + '/a.txt';
    expect(() => unpackToMemory(zipSync({ 'project.json': strToU8('{}'), [deep]: strToU8('x') }), 'Example SI.chemsi')).toThrow(/64 or more folders deep/);
    const manifest = '{"format_version":1,"title":"Example SI","section_tree":[]}';
    const folder = unpackToMemory(zipSync({ 'PROJECT.JSON': strToU8('{"other":true}'), 'project.json': strToU8(manifest) }), 'Example SI.chemsi');
    expect(strFromU8(folder.files.get('project.json')!)).toBe(manifest);
    // (a file named __proto__ in a folder is an ordinary key and kept; only a whole name __proto__,
    // which the web version would lose, is refused: written as __proto_X, then renamed in the bytes)
    const kept = unpackToMemory(zipSync({ 'project.json': strToU8(manifest), 'private/__proto__': strToU8('x') }), 'Example SI.chemsi');
    expect(strFromU8(kept.files.get('private/__proto__')!)).toBe('x');
    const z = zipSync({ 'project.json': strToU8(manifest), __proto_X: strToU8('x') });
    const from = strToU8('__proto_X'), to = strToU8('__proto__');
    for (let i = 0; i + from.length <= z.length; i++) if (from.every((b, j) => z[i + j] === b)) z.set(to, i);
    expect(() => unpackToMemory(z, 'Example SI.chemsi')).toThrow(/__proto__/);
  });

  it('outside round 2: refuses many deep folder trees side by side, all files together', () => {
    // (each file only 40 folders deep, under the depth limit, but together over the planning limit)
    const files: Record<string, Uint8Array> = { 'project.json': strToU8('{}') };
    for (let t = 0; t < 50; t++) files[Array.from({ length: 40 }, () => `t${t}`).join('/') + '/a.txt'] = strToU8('x');
    expect(() => unpackToMemory(zipSync(files), 'Example SI.chemsi', undefined, { planChars: 20_000 })).toThrow(/too many deeply nested folders/);
    expect(() => unpackToMemory(zipSync(files), 'Example SI.chemsi', undefined, { planChars: 200_000 })).not.toThrow();
    // (a folder shared by many files is counted once: 1000 files in one 40-deep folder fit)
    const shared: Record<string, Uint8Array> = { 'project.json': strToU8('{}') };
    const dir = Array.from({ length: 40 }, () => 's0').join('/');
    for (let i = 0; i < 1000; i++) shared[`${dir}/f${i}.txt`] = strToU8('x');
    expect(() => unpackToMemory(zipSync(shared), 'Example SI.chemsi', undefined, { planChars: 200_000 })).not.toThrow();
  });

  it('omits rename notes for entries outside the project root (such as __MACOSX)', () => {
    const bytes = zipSync({
      'Example SI/project.json': strToU8('{"title": "Example"}'),
      'Example SI/sections/aux.cdxml': strToU8('<CDXML/>'),
      '__MACOSX/Example SI/._NUL': strToU8('meta'),
    });
    const folder = unpackToMemory(bytes, 'Example.zip');
    expect(folder.files.has('sections/_aux.cdxml')).toBe(true);
    expect(folder.renamed).toEqual(['Example SI/sections/aux.cdxml → Example SI/sections/_aux.cdxml']);
  });

  it('matches rename note wording to the reason for renaming', () => {
    const winOnly = renamedNote(['sections/aux.cdxml → sections/_aux.cdxml']);
    expect(winOnly).toContain("Windows can't use");
    const dupOne = renamedNote(['a/b.txt → a/_b.txt']);
    expect(dupOne).toContain('shares a name with another file or folder');
    expect(dupOne).not.toContain("Windows can't use");
    const dupMany = renamedNote(['sections/a.txt → sections/_a.txt', 'sections/note.txt → sections/_note.txt']);
    expect(dupMany).toContain('share names with other files or folders');
    expect(dupMany).not.toContain("Windows can't use");
    const mixed = renamedNote(['sections/aux.cdxml → sections/_aux.cdxml', 'sections/a.txt → sections/_a.txt']);
    expect(mixed).toContain("Windows can't use");
    expect(mixed).toContain('shared with another file or folder');
  });

  it('desktop unpack resolves mapped-path collisions per level and checks filesystem case sensitivity', () => {
    const siFileRs = readSrc('src-tauri/src/si_file.rs');
    expect(siFileRs).toContain('dir_is_case_insensitive');
    expect(siFileRs).toContain('dir_map');
    expect(siFileRs).toContain('mapped_dirs');
    expect(siFileRs).toContain('reserved');
    expect(siFileRs).toContain('NUL/AUX/1.txt');
    expect(siFileRs).toContain('NUL/_AUX/2.txt');
  });
});

describe('rename note survives reload and crash recovery', () => {
  it('keeps open warnings across SiProject.reload()', async () => {
    const folder = new MemoryFolder('Example SI');
    folder.files.set('project.json', strToU8(JSON.stringify({ format_version: 1, title: 'Example SI', section_tree: [] })));
    const p = await SiProject.open(folder);
    const note = renamedNote(['sections/aux.cdxml → sections/_aux.cdxml']);
    p.addOpenWarning(note);
    expect(p.warnings).toContain(note);
    await p.reload();
    expect(p.warnings).toContain(note);
  });

  it('persists renamed file list in source.json for crash recovery', async () => {
    const disk = new Map<string, string>();
    const files = new SiFiles(async <T,>(cmd: string, args?: Record<string, unknown>): Promise<T> => {
      if (cmd === 'write_text_file') { disk.set(String(args!.path), String(args!.contents)); return undefined as T; }
      if (cmd === 'read_text_file') {
        const got = disk.get(String(args!.path));
        if (got === undefined) throw new Error('no such file (os error 2)');
        return got as T;
      }
      throw new Error(cmd);
    });
    const w = { working: '/data/si-working/1', root: '/data/si-working/1/Example SI', renamed: ['sections/aux.cdxml → sections/_aux.cdxml'] };
    await files.note(w, { file: '/me/Example SI.chemsi', title: 'Example SI', opened: '2026-12-11T00:00:00Z', unsaved: true, stamp: null, root: w.root, renamed: w.renamed });
    const src = await files.source(w.working);
    expect(src?.renamed).toEqual(w.renamed);
  });

  it('main.ts uses addOpenWarning and passes renamed through desktop, web, and update-restart recovery', () => {
    const mainTs = readSrc('src/main.ts');
    expect(mainTs).toContain('if (w.renamed?.length) project.addOpenWarning(renamedNote(w.renamed));');
    expect(mainTs).toContain('if (folder.renamed.length) project.addOpenWarning(renamedNote(folder.renamed));');
    expect(mainTs).toMatch(/async function noteSiSource[\s\S]*?renamed:\s*st\.working\.renamed/);
    expect(mainTs).toMatch(/async function recoverSiCopies[\s\S]*?renamed:\s*src\.renamed/);
    expect(mainTs).toMatch(/async function copySiWeb[\s\S]*?renamed:\s*st\.folder\.renamed/);
    expect(mainTs).toMatch(/openSi:\s*async[\s\S]*?src\?\.renamed\?\.length/);
  });
});
