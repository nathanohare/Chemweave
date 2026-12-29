// The web version opens an SI project file read-only by unpacking it into memory
// (src/si/unpack-memory.ts), with the desktop app's rules (src-tauri/src/si_file.rs `unpack`).
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { zipSync, strToU8, type Zippable } from 'fflate';
import { entryPath, isProjectZip, packMemory, projectRoot, unpackToMemory, SiUnpackError } from '../src/si/unpack-memory';
import { MemoryFolder } from '../src/si/folder';
import { unzipSync } from 'fflate';
import { SiProject, compoundsOf } from '../src/si/project';

const FIXTURE = join(__dirname, 'fixtures', 'si-example');

/** The example project's files, as paths from its folder. */
function exampleFiles(): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name !== 'README.md') out[relative(FIXTURE, p).split('\\').join('/')] = new Uint8Array(readFileSync(p));
    }
  };
  walk(FIXTURE);
  return out;
}

/** A zip of these files, each under `prefix`. */
function zipOf(files: Record<string, Uint8Array>, prefix = ''): Uint8Array {
  const z: Zippable = {};
  for (const [k, v] of Object.entries(files)) z[prefix + k] = v;
  return zipSync(z);
}

describe('opening a project file in memory (web version)', () => {
  it('unpacks a .chemsi into the same files, which open as the project', async () => {
    const files = exampleFiles();
    const folder = unpackToMemory(zipOf(files), 'Example.chemsi');
    expect(folder.where).toBe('Example.chemsi');
    expect([...folder.files.keys()].sort()).toEqual(Object.keys(files).sort());
    for (const [k, v] of Object.entries(files)) expect(folder.files.get(k)).toEqual(v);
    const p = await SiProject.open(folder, { readOnly: true });
    expect(p.readOnly).toBe(true);
    expect(p.title).toBeTruthy();
    expect(p.sections.flatMap((s) => compoundsOf(s)).length).toBeGreaterThan(0);
  });

  it('keeps "./project.json" before "/project.json", as the desktop app does', () => {
    const folder = unpackToMemory(zipSync({ '/project.json': strToU8('{"title": "Other"}'), './project.json': strToU8('{"title": "Example"}') }), 'x.zip');
    expect(new TextDecoder().decode(folder.files.get('project.json')!)).toBe('{"title": "Example"}');
  });
  it('opens a zip of the project folder (the one folder inside with a project.json)', () => {
    const files = exampleFiles();
    const folder = unpackToMemory(zipOf({ ...files }, 'Example SI/'), 'Example SI.zip');
    expect(folder.files.has('project.json')).toBe(true);
    expect([...folder.files.keys()].some((k) => k.startsWith('Example SI/'))).toBe(false);
  });

  it('leaves out names that would leave the folder', () => {
    const bytes = zipSync({ 'project.json': strToU8('{"title": "Example"}'), '../evil.txt': strToU8('x'), 'a/../../b.txt': strToU8('x'), 'sections/ok.txt': strToU8('ok') });
    const folder = unpackToMemory(bytes, 'Example.chemsi');
    expect([...folder.files.keys()].sort()).toEqual(['project.json', 'sections/ok.txt']);
    // (a name from the top of a disk stays inside the project under a safe name, as the Windows app keeps it: maintainer, 2026-12-21)
    expect(entryPath('/etc/passwd')).toBe('etc/passwd');
    expect(entryPath('C:/x.txt')).toBe('C_/x.txt');
    expect(entryPath('C:/../../x.txt')).toBeNull();
    expect(entryPath('a\\b.txt')).toBe('a/b.txt');
    expect(entryPath('folder/')).toBeNull();
    expect(entryPath('./x')).toBe('x'); // (stays in the folder: kept, as the desktop app keeps it)
  });

  it('keeps names from the top of a disk ("/x", "C:x") inside the project, none lost, and says the new ones', () => {
    const bytes = zipSync({
      '/notes.txt': strToU8('from the top'), 'notes.txt': strToU8('own'), 'C:data.csv': strToU8('drive'), 'C_data.csv': strToU8('own data'),
      '/project.json': strToU8('{"title": "Other"}'), 'project.json': strToU8('{"title": "Example"}'), 'D:\\spectra\\a.txt': strToU8('spectrum'), '/../out.txt': strToU8('x'),
    });
    const folder = unpackToMemory(bytes, 'Example.chemsi');
    const text = Object.fromEntries([...folder.files].map(([k, v]) => [k, new TextDecoder().decode(v)]));
    expect(text['project.json']).toBe('{"title": "Example"}');
    expect(text['C_data.csv']).toBe('own data');
    expect(text['_C_data.csv']).toBe('drive');
    expect(text['D_/spectra/a.txt']).toBe('spectrum');
    expect([text['notes.txt'], text['_notes.txt']].sort()).toEqual(['from the top', 'own']);
    expect(Object.keys(text)).toHaveLength(7);
    expect(folder.renamed).toEqual(expect.arrayContaining(['C:data.csv\u0000_C_data.csv', 'D:/spectra/a.txt\u0000D_/spectra/a.txt', 'project.json\u0000_project.json', 'notes.txt\u0000_notes.txt']));
    // (and a save keeps them all)
    expect([...unpackToMemory(packMemory(folder), 'Example.chemsi').files.keys()].sort()).toEqual(Object.keys(text).sort());
    // (a whole project named so opens)
    expect(isProjectZip(zipSync({ '/My SI/project.json': strToU8('{}') }))).toBe(true);
  });

  it('refuses a file that is not a zip, or holds no project', () => {
    expect(() => unpackToMemory(strToU8('not a zip at all'), 'Notes.chemsi')).toThrow(SiUnpackError);
    expect(() => unpackToMemory(zipSync({ 'readme.txt': strToU8('x') }), 'Other.zip')).toThrow(/has no project\.json/);
    // two project folders: which one is meant can't be told
    expect(() => unpackToMemory(zipSync({ 'A/project.json': strToU8('{}'), 'B/project.json': strToU8('{}') }), 'Two.zip')).toThrow(/has no project\.json/);
  });

  it('refuses too many files, or too much unpacked, before unpacking it', () => {
    const files = { 'project.json': strToU8('{"title": "Example"}'), 'a.txt': strToU8('x'.repeat(1000)), 'b.txt': strToU8('y') };
    expect(() => unpackToMemory(zipSync(files), 'Many.chemsi', 'Many', { entries: 2 })).toThrow(/too many files/);
    expect(() => unpackToMemory(zipSync(files), 'Big.chemsi', 'Big', { bytes: 500 })).toThrow(/too much for the web version/);
    expect(unpackToMemory(zipSync(files), 'Fine.chemsi', 'Fine', { entries: 3, bytes: 2000 }).files.size).toBe(3);
  });

  it('finds the project folder named with backslashes, and beside a __MACOSX folder', () => {
    const back = unpackToMemory(zipSync({ 'Example SI\\project.json': strToU8('{}'), 'Example SI\\sections\\a.txt': strToU8('a') }), 'Back.zip');
    expect([...back.files.keys()].sort()).toEqual(['project.json', 'sections/a.txt']);
    const mac = unpackToMemory(zipSync({ 'Example SI/project.json': strToU8('{}'), '__MACOSX/Example SI/._project.json': strToU8('x') }), 'Mac.zip');
    expect([...mac.files.keys()]).toEqual(['project.json']);
    expect(projectRoot(['readme.txt'])).toBeNull();
    expect(projectRoot(['A/project.json'])).toBe('A/');
  });

  it('tells a zip of a project from any other zip (a .zip opened with File ▸ Open…)', () => {
    expect(isProjectZip(zipOf(exampleFiles(), 'Example SI/'))).toBe(true);
    expect(isProjectZip(zipSync({ 'ppt/presentation.xml': strToU8('<p/>') }))).toBe(false);
    expect(isProjectZip(strToU8('not a zip'))).toBe(false);
  });

  it('packs a folder in memory back into a project file that unpacks to the same files', () => {
    const files = exampleFiles();
    const folder = unpackToMemory(zipOf(files), 'Example.chemsi');
    const again = unpackToMemory(packMemory(folder), 'Example.chemsi');
    expect([...again.files.keys()].sort()).toEqual(Object.keys(files).sort());
    for (const [k, v] of Object.entries(files)) expect(again.files.get(k)).toEqual(v);
  });

  it('leaves out the lock, Office owner files, build/ and the names skipped (the Word snapshot)', () => {
    const folder = new MemoryFolder('Example');
    for (const k of ['project.json', '.lock', 'sections/~$notes.docx', 'sections/.hidden/a.txt', 'build/chemweave-undo/1.json', 'Example (Snapshot).docx', 'sections/a.txt', 'spectra/a.pdf'])
      folder.files.set(k, strToU8(k));
    const names = Object.keys(unzipSync(packMemory(folder, ['Example (Snapshot).docx']))).sort();
    expect(names).toEqual(['project.json', 'sections/a.txt', 'spectra/a.pdf']);
  });

  it('gives a Build/ or Snapshots/ beside build/ or snapshots/ a name of its own, as the desktop app does', () => {
    // (on Windows and macOS the two are one folder, and what was unpacked into build/ is left out of the next save)
    const made = (names: string[]) => unpackToMemory(zipSync(Object.fromEntries(names.map((n) => [n, strToU8(n)]))), 'Example.chemsi');
    for (const prefix of ['', 'My SI/']) {
      const folder = made(['project.json', 'build/undo.json', 'Build/notes.txt', 'snapshots/x.zip', 'SNAPSHOTS/mine.zip'].map((n) => prefix + n));
      expect(folder.renamed.sort()).toEqual([`${prefix}Build/notes.txt\u0000${prefix}_Build/notes.txt`, `${prefix}SNAPSHOTS/mine.zip\u0000${prefix}_SNAPSHOTS/mine.zip`]);
      expect(Object.keys(unzipSync(packMemory(folder))).sort()).toEqual(['_Build/notes.txt', '_SNAPSHOTS/mine.zip', 'project.json', 'snapshots/x.zip']);
    }
    // (a zip tool's entry for an empty build/ is a build folder too, as it is in the desktop app; one deeper down, or that would leave the project, isn't; one named from the top, "/build/", is kept as build/)
    for (const prefix of ['', 'My SI/']) {
      expect(made(['project.json', 'build/', 'Build/notes.txt'].map((n) => prefix + n)).renamed).toEqual([`${prefix}Build/notes.txt\u0000${prefix}_Build/notes.txt`]);
      expect(made(['project.json', 'build/old/', 'Build/notes.txt'].map((n) => prefix + n)).renamed).toEqual([`${prefix}Build/notes.txt\u0000${prefix}_Build/notes.txt`]);
    }
    expect(made(['project.json', '/build/', 'Build/notes.txt']).renamed).toEqual(['Build/notes.txt\u0000_Build/notes.txt']);
    for (const dir of ['sections/build/', '../build/', 'build2/', 'Build/']) expect(made(['project.json', dir, 'Build/notes.txt']).renamed).toEqual([]);
    // (alone, or deeper in the project, a Build/ keeps its name)
    const alone = made(['project.json', 'Build/notes.txt', 'sections/build/a.txt', 'sections/Build/b.txt']);
    expect(alone.renamed).toEqual([]);
    expect(alone.files.has('Build/notes.txt')).toBe(true);
    // (none lost when the new name is taken, or two are the person's own)
    const many = made(['project.json', 'build/undo.json', 'Build/a.txt', 'BUILD/a.txt', '_build/a.txt']);
    expect(Object.values(unzipSync(packMemory(many))).map((b) => new TextDecoder().decode(b)).sort()).toEqual(['BUILD/a.txt', 'Build/a.txt', '_build/a.txt', 'project.json']);
  });

  it('a file named from the top of a disk never takes the name of the project’s own', () => {
    for (const other of ['/sections/a/text.md', '\\sections\\a\\text.md']) {
      const folder = unpackToMemory(zipSync({ 'project.json': strToU8('{}'), [other]: strToU8('other'), 'sections/a/text.md': strToU8('own') }), 'SI.chemsi');
      expect(new TextDecoder().decode(folder.files.get('sections/a/text.md')!), other).toBe('own');
      expect([...folder.files.values()].map((b) => new TextDecoder().decode(b)), other).toContain('other');
    }
  });

  it('refuses to pack a folder with no project.json', () => {
    const folder = new MemoryFolder('Empty');
    folder.files.set('a.txt', strToU8('x'));
    expect(() => packMemory(folder)).toThrow(/no project\.json/);
  });
});
