// @vitest-environment jsdom
//
// On Mac and Linux a backslash is a letter of a file's name, not a folder break; a Windows path (a
// drive letter or \\server) breaks at either slash. The helpers that tell a file from its folder, and
// the places that used to guess (lock files, workspaces, same-file checks, links, search results).

import { describe, it, expect, vi } from 'vitest';

const disk = new Map<string, { data: Uint8Array; modified: number }>();
let clock = 1;
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => false,
  invoke: async (cmd: string, args: unknown, opts?: { headers: Record<string, string> }) => {
    const a = args as Record<string, string>;
    const put = (path: string, data: Uint8Array) => disk.set(path, { data, modified: ++clock });
    if (cmd === 'write_text_file') { put(a.path, new TextEncoder().encode(a.contents)); return; }
    if (cmd === 'write_binary_file') { put(decodeURIComponent(opts!.headers.path), args as Uint8Array); return; }
    if (cmd === 'read_binary_file') {
      const b = disk.get(a.path);
      if (!b) throw new Error('not found');
      return b.data.slice().buffer;
    }
    if (cmd === 'path_exists') return disk.has(a.path);
    if (cmd === 'file_stamp') { const f = disk.get(a.path); return f ? { modified: f.modified, size: f.data.length } : null; }
    throw new Error('unexpected ' + cmd);
  },
}));

import { baseName, dirName, joinPath, sepOf, splitPath, trimEndSep, windowsPath } from '../src/io/path-name';
import { lockPath, officeOwnerPaths, oneDriveConflictPath, inOneDrive } from '../src/keep/shared';
import { folderOf, relativeTo, resolveIn, joinPath as workspaceJoin } from '../src/io/workspace-file';
import { samePath } from '../src/io/same-path';
import { readSheetFile } from '../src/io/sheet-files';
import { wholePath, setLinkHost } from '../src/ui/links-ui';
import { parseWorkspace } from '../src/io/workspace-file';
import { Doc } from '../src/model';
import { newDocument } from '../src/document/document';
import { Workspace, type WorkspaceHooks } from '../src/workspace';

// Example folders only; no real paths.
const MAC = '/Users/jdoe/Example Lab/run\\1/sample.cdxml';   // a folder whose name has a backslash
const MAC_FILE = '/Users/jdoe/Example Lab/run\\sample.cdxml'; // a file whose name has a backslash
const WIN = 'C:\\Users\\jdoe\\Example Lab\\sample.cdxml';
const UNC = '\\\\server\\share\\Example Lab\\sample.cdxml';

describe('path-name helpers', () => {
  it('tells Windows paths by a drive letter or \\server', () => {
    expect(windowsPath(WIN)).toBe(true);
    expect(windowsPath(UNC)).toBe(true);
    expect(windowsPath(MAC)).toBe(false);
  });

  it('baseName and splitPath: Windows paths break at either slash', () => {
    expect(baseName(WIN)).toBe('sample.cdxml');
    expect(baseName('C:/Users/jdoe/sample.cdxml')).toBe('sample.cdxml');
    expect(baseName(UNC)).toBe('sample.cdxml');
    expect(splitPath(WIN)).toEqual({ folder: 'C:\\Users\\jdoe\\Example Lab\\', name: 'sample.cdxml' });
    expect(splitPath(UNC).folder).toBe('\\\\server\\share\\Example Lab\\');
  });

  it('baseName and splitPath: on Mac and Linux a backslash is part of the name', () => {
    expect(baseName(MAC_FILE)).toBe('run\\sample.cdxml');
    expect(splitPath(MAC_FILE)).toEqual({ folder: '/Users/jdoe/Example Lab/', name: 'run\\sample.cdxml' });
    expect(splitPath(MAC)).toEqual({ folder: '/Users/jdoe/Example Lab/run\\1/', name: 'sample.cdxml' });
  });

  it('dirName: the folder without its closing separator', () => {
    expect(dirName(WIN)).toBe('C:\\Users\\jdoe\\Example Lab');
    expect(dirName('C:\\a.cdxml')).toBe('C:');
    expect(dirName(UNC)).toBe('\\\\server\\share\\Example Lab');
    expect(dirName(MAC_FILE)).toBe('/Users/jdoe/Example Lab');
    expect(dirName(MAC)).toBe('/Users/jdoe/Example Lab/run\\1');
    expect(dirName('/a.cdxml')).toBe('/');
    expect(dirName('a.cdxml')).toBe('');
  });

  it('sepOf and joinPath use the folder\'s own slash', () => {
    expect(joinPath('C:\\Work', 'a.cdxml')).toBe('C:\\Work\\a.cdxml');
    expect(joinPath('C:\\Work\\', 'a.cdxml')).toBe('C:\\Work\\a.cdxml');
    expect(joinPath('C:/Work', 'a.cdxml')).toBe('C:/Work/a.cdxml');
    expect(joinPath('/Users/jdoe/run\\1', 'a.cdxml')).toBe('/Users/jdoe/run\\1/a.cdxml');
    expect(sepOf('/Users/jdoe/run\\1')).toBe('/');
    expect(sepOf('\\\\server\\share')).toBe('\\');
  });

  it('trimEndSep takes a closing slash off, and a backslash only on Windows', () => {
    expect(trimEndSep('C:\\Work\\')).toBe('C:\\Work');
    expect(trimEndSep('C:\\Work/')).toBe('C:\\Work');
    expect(trimEndSep('/Users/jdoe/')).toBe('/Users/jdoe');
    expect(trimEndSep('/Users/jdoe/run\\')).toBe('/Users/jdoe/run\\');
  });
});

describe('lock files sit beside the file', () => {
  it('names the lock after a Mac file whose name has a backslash', () => {
    expect(lockPath(MAC_FILE)).toBe('/Users/jdoe/Example Lab/.~lock.run\\sample.cdxml#');
  });
  it('still works for Windows paths', () => {
    expect(lockPath(WIN)).toBe('C:\\Users\\jdoe\\Example Lab\\.~lock.sample.cdxml#');
    expect(lockPath('C:/x/a.cdxml')).toBe('C:/x/.~lock.a.cdxml#');
  });
  it('Office owner files and OneDrive conflict copies beside it too', () => {
    expect(officeOwnerPaths('/Users/jdoe/run\\a.docx')).toEqual(['/Users/jdoe/~$run\\a.docx']);
    expect(oneDriveConflictPath(MAC_FILE, 'LAB-PC')).toBe('/Users/jdoe/Example Lab/run\\sample-LAB-PC.cdxml');
    expect(oneDriveConflictPath(WIN, 'LAB-PC')).toBe('C:\\Users\\jdoe\\Example Lab\\sample-LAB-PC.cdxml');
  });
  it('a OneDrive folder is told with its own slashes', () => {
    expect(inOneDrive('C:\\Users\\jdoe\\OneDrive - Example Lab\\a.cdxml')).toBe(true);
    expect(inOneDrive('/Users/jdoe/OneDrive - Example Lab/a.cdxml')).toBe(true);
    expect(inOneDrive('/Users/jdoe/x\\OneDrive\\a.cdxml')).toBe(false);
  });
});

describe('workspace file paths', () => {
  it('folderOf and joinPath', () => {
    expect(folderOf(WIN)).toBe('C:\\Users\\jdoe\\Example Lab');
    expect(folderOf(MAC_FILE)).toBe('/Users/jdoe/Example Lab');
    expect(workspaceJoin(folderOf(MAC_FILE), 'run\\a.cdxml')).toBe('/Users/jdoe/Example Lab/run\\a.cdxml');
  });

  it('a file with a backslash in its name is in the folder, not in a subfolder', () => {
    expect(relativeTo('/Users/jdoe/Example Lab', MAC_FILE)).toBe('run\\sample.cdxml');
    expect(relativeTo('/Users/jdoe/Example Lab', '/Users/jdoe/Example Lab/figs/a.cdxml')).toBe('figs/a.cdxml');
    expect(relativeTo('/Users/jdoe/Example Lab', '/Users/jdoe/Other/a.cdxml')).toBe('/Users/jdoe/Other/a.cdxml');
  });

  it('Windows paths are still compared at either slash and without capitals', () => {
    expect(relativeTo('C:\\Work', 'c:/work\\Figs\\a.cdxml')).toBe('Figs/a.cdxml');
    expect(relativeTo('\\\\server\\share', '\\\\server\\share\\a.cdxml')).toBe('a.cdxml');
  });

  it('a listed name with a backslash is found again on Mac, and the Windows spelling still opens', () => {
    expect(resolveIn('/Users/jdoe/Example Lab', 'run\\sample.cdxml')).toBe('/Users/jdoe/Example Lab/run\\sample.cdxml');
    expect(resolveIn('/Users/jdoe/Example Lab', 'figs/a.cdxml')).toBe('/Users/jdoe/Example Lab/figs/a.cdxml');
    expect(resolveIn('C:\\Work', 'figs/a.cdxml')).toBe('C:\\Work\\figs\\a.cdxml');
  });
});

describe('Save Workspace', () => {
  const hooks = (): WorkspaceHooks => ({
    leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure: (t: string, s: number) => t.length * s * 0.5,
    sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array() },
  });

  it('lists a file with a backslash in its name by that name and keeps it in place (no copy, no subfolder)', async () => {
    const ws = new Workspace(new Doc(), hooks());
    const tab = ws.active;
    tab.ref = { kind: 'path', path: '/w9/run\\a.cdxml' };
    tab.name = 'run\\a.cdxml';
    expect(await ws.saveWorkspace('/w9/Work.ciworkspace', { copyIn: true, saveChanges: false })).toBe(true);
    const saved = parseWorkspace(new TextDecoder().decode(disk.get('/w9/Work.ciworkspace')!.data));
    expect(saved.tabs.map((t) => t.file)).toEqual(['run\\a.cdxml']);
    expect([...disk.keys()].filter((k) => k.startsWith('/w9/'))).toEqual(['/w9/Work.ciworkspace']);
    expect(tab.ref).toEqual({ kind: 'path', path: '/w9/run\\a.cdxml' });
  });
});

describe('the same file', () => {
  it('a backslash in a Mac name is not a slash', () => {
    expect(samePath('/Users/jdoe/run\\a.cdxml', '/Users/jdoe/run/a.cdxml', false)).toBe(false);
  });
  it('Windows takes \\ and / alike', () => {
    expect(samePath('C:\\Work\\a.cdxml', 'C:/Work/a.cdxml', false)).toBe(true);
    expect(samePath('\\\\server\\share\\a.cdxml', '\\\\server/share/a.cdxml', false)).toBe(true);
  });
});

describe('a link written beside the file', () => {
  const beside = (folder: string) => setLinkHost({ goTo: () => false, flash: () => {}, folder: () => folder });
  it('joins with the folder\'s own slash', () => {
    beside('/Users/jdoe/run\\1');
    expect(wholePath('spectra/a.mnova')).toBe('/Users/jdoe/run\\1/spectra/a.mnova');
    expect(wholePath('.\\spectra\\a.mnova')).toBe('/Users/jdoe/run\\1/spectra/a.mnova');
    beside('C:\\Work');
    expect(wholePath('spectra/a.mnova')).toBe('C:\\Work\\spectra\\a.mnova');
  });
  it('keeps the separator of a drive\'s root', () => {
    beside('C:\\');
    expect(wholePath('sub\\a.cdxml')).toBe('C:\\sub\\a.cdxml');
    expect(wholePath('sub/a.cdxml')).toBe('C:\\sub\\a.cdxml');
    beside('C:/');
    expect(wholePath('sub\\a.cdxml')).toBe('C:/sub/a.cdxml');
    beside('/');
    expect(wholePath('sub/a.cdxml')).toBe('/sub/a.cdxml');
    beside('\\\\server\\share\\');
    expect(wholePath('sub/a.cdxml')).toBe('\\\\server\\share\\sub\\a.cdxml');
  });
  it('on Mac and Linux, breaks at a backslash only when the link was written on Windows', () => {
    beside('/Users/jdoe/run');
    // written on Windows: a path of backslashes, or one starting .\ or ..\
    expect(wholePath('spectra\\a.mnova')).toBe('/Users/jdoe/run/spectra/a.mnova');
    expect(wholePath('.\\spectra\\a.mnova')).toBe('/Users/jdoe/run/spectra/a.mnova');
    expect(wholePath('..\\other\\a.mnova')).toBe('/Users/jdoe/run/../other/a.mnova');
    // a Mac name with a backslash in it (the link has / as well) stays one name
    expect(wholePath('spectra/a\\b.mnova')).toBe('/Users/jdoe/run/spectra/a\\b.mnova');
    expect(wholePath('./a\\b.mnova')).toBe('/Users/jdoe/run/a\\b.mnova');
    // and in a Windows folder every backslash and slash is a folder break
    beside('C:\\Work');
    expect(wholePath('spectra/a\\b.mnova')).toBe('C:\\Work\\spectra\\a\\b.mnova');
  });
});

describe('a sheet file named with a backslash', () => {
  it('keeps the whole name on Mac, the last part on Windows', async () => {
    const csv = new TextEncoder().encode('a,b\n1,2\n');
    const mac = await readSheetFile(csv, '/Users/jdoe/run\\sample.csv', {} as never);
    expect(mac.book.sheets[0].name).toBe('run_sample');
    const win = await readSheetFile(csv, 'C:\\Users\\jdoe\\sample.csv', {} as never);
    expect(win.book.sheets[0].name).toBe('sample');
  });
});
