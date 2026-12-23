// @vitest-environment jsdom
//
// Desktop app fixes: files dropped on the Linux app (only ordinary files are read, the SI
// Project's drop zones under the pointer take them, and the rest open by where they are, as
// File ▸ Open opens them), SI project files saved inside their own folder or beside another save,
// and where the Windows app looks for the native structure reader's libraries. The Rust parts have
// cargo tests of their own (src-tauri/src/lib.rs, si_file.rs); what can only be read here is read
// from their source.

import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';

const calls: { cmd: string; path?: string }[] = [];
const disk = new Map<string, Uint8Array>();
const folders = new Set<string>();
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => false,
  invoke: async (cmd: string, args: unknown) => {
    const a = args as Record<string, string>;
    calls.push({ cmd, path: a?.path });
    if (cmd === 'read_binary_file') {
      const b = disk.get(a.path);
      if (!b) throw new Error('not found');
      return b.slice().buffer;
    }
    if (cmd === 'file_stamp') { const f = disk.get(a.path); return f ? { modified: 1, size: f.length } : null; }
    if (cmd === 'path_found') { if (a.path.startsWith('/unreachable/')) throw new Error('could not be looked at'); return disk.has(a.path) || folders.has(a.path); }
    throw new Error('unexpected ' + cmd);
  },
}));

import { Doc } from '../src/model';
import { newDocument } from '../src/document/document';
import { writeCdxml } from '../src/io/cdxml-write';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import * as windowDrop from '../src/ui/window-drop';
import * as files from '../src/io/files';
const { markFilesTaken } = windowDrop;

const rust = (f: string) => readFileSync('src-tauri/src/' + f, 'utf8');
/** The body of the Rust function `name` in `src` (to its closing brace at the start of a line). */
function rustFn(src: string, name: string): string {
  const at = src.indexOf(`fn ${name}`);
  expect(at, `fn ${name}`).toBeGreaterThanOrEqual(0);
  const end = src.indexOf('\n}', at);
  return src.slice(at, end);
}

describe('Linux drops: only ordinary files are read', () => {
  it('a path that is a pipe, a device or a folder is refused before it is read, and a file over the limit too', () => {
    const lib = rust('lib.rs');
    // the commands that read a path the person chose or dropped go through the one careful reader
    expect(rustFn(lib, 'read_binary_file')).toMatch(/read_user_file\(/);
    expect(rustFn(lib, 'read_text_file')).toMatch(/read_user_file\(/);
    expect(rustFn(lib, 'read_binary_file')).not.toMatch(/std::fs::read\(/);
    const reader = rustFn(lib, 'read_user_file');
    // looked at with links followed, and again as opened; opened without waiting on a pipe; never more than the limit
    expect(reader).toMatch(/std::fs::metadata\(path\)/);
    expect(reader).toMatch(/f\.metadata\(\)/);
    expect(reader).toMatch(/open_without_waiting\(path\)/);
    expect(reader).toMatch(/\.take\(max \+ 1\)/);
    expect(rustFn(lib, 'ordinary_file')).toMatch(/is_file\(\)/);
    expect(rustFn(lib, 'open_without_waiting')).toMatch(/O_NONBLOCK/);
    // and an SI project file opened or dropped is looked at the same way before it is unpacked
    expect(rustFn(rust('si_file.rs'), 'unpack')).toMatch(/is_file\(\)/);
  });

  it('on Windows, a pipe or device path, or a reserved device name, is refused too (Windows calls them files)', () => {
    const lib = rust('lib.rs');
    expect(rustFn(lib, 'read_user_file')).toMatch(/windows_device_path\(/);
    expect(rustFn(rust('si_file.rs'), 'unpack')).toMatch(/windows_device_path\(/);
    const known = rustFn(lib, 'windows_device_path');
    for (const part of ['"CON"', '"NUL"', '"CONIN$"', '"COM"', '"LPT"', 'UNC']) expect(known).toContain(part);
  });

  it('on Windows, "NUL:", "COM1:" and "C:CON" are devices too, but a name in a verbatim path is an ordinary file\'s', () => {
    const known = rustFn(rust('lib.rs'), 'windows_device_path');
    expect(known).toContain("trim_end_matches([' ', ':'])");
    expect(known).toMatch(/a drive-relative path/);
    expect(known).toMatch(/if upper\.starts_with\("\\\\\\\\\?\\\\"\) \{\s*return false;/);
  });
});

/** A box that takes dropped files, as an SI Project's report box does (src/ui/si-mode.ts). */
function reportBox(): { box: HTMLElement; inner: HTMLElement; got: File[][] } {
  const box = document.createElement('div');
  const inner = document.createElement('span');
  box.append(inner);
  document.body.append(box);
  const got: File[][] = [];
  box.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); box.classList.add('si-drop'); } });
  box.addEventListener('dragleave', () => box.classList.remove('si-drop'));
  box.addEventListener('drop', (e) => {
    box.classList.remove('si-drop');
    const files = [...(e.dataTransfer?.files ?? [])];
    if (!files.length) return;
    e.preventDefault();
    markFilesTaken(e);
    got.push(files);
  });
  return { box, inner, got };
}

/** The Linux drop module, loaded when a test runs (so this file loads, and the tests fail, on code without it). */
const NATIVE_DROP = '../src/ui/native-drop';
const nativeDrop = (): Promise<typeof import('../src/ui/native-drop')> => import(/* @vite-ignore */ NATIVE_DROP);

describe('Linux drops: the SI Project drop zone under the pointer takes the files', () => {
  it('lights up while files are dragged over it, and is handed the files read from their paths', async () => {
    const { NativeDrag, isNativeDragCopy } = await nativeDrop();
    const { box, inner, got } = reportBox();
    const elsewhere = document.createElement('div');
    document.body.append(elsewhere);
    let under: Element | null = inner;
    const drag = new NativeDrag(() => under);
    // the window's own listeners see the events but know them for copies
    const seen: boolean[] = [];
    window.addEventListener('drop', (e) => seen.push(isNativeDragCopy(e)));
    expect(drag.over({ x: 10, y: 10 })).toBe(true);
    expect(box.classList.contains('si-drop')).toBe(true);
    // moved off it: the light goes
    under = elsewhere;
    expect(drag.over({ x: 300, y: 10 })).toBe(false);
    expect(box.classList.contains('si-drop')).toBe(false);
    under = inner;
    const read = vi.fn(async () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'nmr.png'));
    const used = await drag.drop({ x: 10, y: 10 }, [{ name: 'nmr.png', path: '/home/jdoe/nmr.png', read }]);
    expect(used).toBe(true);
    expect(got).toHaveLength(1);
    expect(got[0].map((f) => f.name)).toEqual(['nmr.png']);
    expect(box.classList.contains('si-drop')).toBe(false);
    expect(seen).toEqual([true]);
  });

  it('files dropped where nothing takes files are left to the window, unread', async () => {
    const { NativeDrag } = await nativeDrop();
    const plain = document.createElement('div');
    document.body.append(plain);
    const drag = new NativeDrag(() => plain);
    const read = vi.fn(async () => null);
    expect(await drag.drop({ x: 5, y: 5 }, [{ name: 'Scheme 1.cdxml', path: '/home/jdoe/Scheme 1.cdxml', read }])).toBe(false);
    expect(read).not.toHaveBeenCalled();
  });
});

const measure = (t: string, s: number) => t.length * s * 0.5;
function workspace(extra: Partial<WorkspaceHooks> = {}) {
  const remembered: string[] = [];
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure,
    sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array() },
    remember: (p) => remembered.push(p),
    ...extra,
  };
  return { ws: new Workspace(new Doc(), hooks), remembered };
}
function drawingBytes(): Uint8Array {
  const d = new Doc();
  d.edit('draw', () => d.addAtom(10, 10));
  return new TextEncoder().encode(writeCdxml(d, { name: 'x.cdxml', textMeasure: measure }));
}

describe('Linux drops: a drop zone is handed files it reads only when it wants them', () => {
  it('a file\'s size is known at once and its contents are read only when asked for', async () => {
    const { lazyFile } = await nativeDrop();
    const read = vi.fn(async () => new TextEncoder().encode('CCO'));
    const f = lazyFile('ethanol.smi', 1_500_000_000, read);
    // (an SI report box refuses a file over 1 GB by its size: never read)
    expect(f).toBeInstanceOf(File);
    expect(f.name).toBe('ethanol.smi');
    expect(f.size).toBe(1_500_000_000);
    expect(read).not.toHaveBeenCalled();
    expect(new TextDecoder().decode(await f.arrayBuffer())).toBe('CCO');
    expect(await f.text()).toBe('CCO');
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('a zone that refuses a file by its size never has it read', async () => {
    const { NativeDrag, lazyFile } = await nativeDrop();
    const { box, got } = reportBox();
    const read = vi.fn(async () => new Uint8Array(4));
    const drag = new NativeDrag(() => box);
    expect(await drag.drop({ x: 1, y: 1 }, [{ name: 'raw.d', path: '/home/jdoe/raw.d', read: async () => lazyFile('raw.d', 2 ** 31 - 1, read) }])).toBe(true);
    expect(got[0][0].size).toBe(2 ** 31 - 1);
    expect(read).not.toHaveBeenCalled();
  });
});

describe('Linux drops: a file a drop zone can\'t read is named in its message, never skipped without a word', () => {
  it('a folder, pipe or too large file is refused by its size check, and handed over as a file that says why', async () => {
    const { refusedFile, lazyFile } = await nativeDrop();
    const lib = rust('lib.rs');
    expect(lib).toMatch(/fn dropped_file_size\(/);
    expect(lib).toMatch(/\n\s*dropped_file_size,\n/);
    expect(rustFn(lib, 'user_file_size')).toMatch(/ordinary_file\(&meta, path, max\)/);
    const f = refusedFile('data', 'it is a folder, not a file');
    await expect(f.arrayBuffer()).rejects.toThrow('it is a folder, not a file');
    // (a file deleted after it was dropped: the reason without its full path)
    const gone = lazyFile('a.cdx', 10, () => Promise.reject('Could not read /home/jdoe/a.cdx: No such file or directory (os error 2)'), '/home/jdoe/a.cdx');
    await expect(gone.arrayBuffer()).rejects.toThrow(/^No such file or directory \(os error 2\)$/);
  });

  it('Manuscript Check adds the files it could read and names the ones it couldn\'t', async () => {
    const { readDropped } = windowDrop;
    const { refusedFile, lazyFile } = await nativeDrop();
    const good = lazyFile('paper.pdf', 4, async () => new Uint8Array([0x25, 0x50, 0x44, 0x46]));
    const { got, failed } = await readDropped([good, refusedFile('x.pipe', 'it is not an ordinary file')]);
    expect(got.map((g) => g.name)).toEqual(['paper.pdf']);
    expect(failed).toEqual([{ name: 'x.pipe', why: 'it is not an ordinary file' }]);
    // and each zone catches a failed read
    const manuscript = readFileSync('src/ui/si-manuscript.ts', 'utf8');
    expect(manuscript).toMatch(/readDropped\(files\)/);
    expect(manuscript).not.toMatch(/Promise\.all\(files\.map\(async \(f\) => \(\{ name: f\.name, bytes: new Uint8Array\(await f\.arrayBuffer\(\)\) \}\)\)\)\.then/);
    expect(readFileSync('src/ui/si-attachment.ts', 'utf8')).toMatch(/f\.arrayBuffer\(\)\.then\(\(b\) => this\.use\(f\.name, new Uint8Array\(b\)\), \(err\) =>/);
    expect(readFileSync('src/ui/si-mode.ts', 'utf8').match(/failed\.push\(`\$\{f\.name\} \(\$\{dropFailureReason\(e\)\}\)`\)/g)).toHaveLength(2);
  });
});

describe('Linux drops: files open by where they are, as File ▸ Open opens them', () => {
  it('a dropped drawing is saved back to its file, goes in Recent Files, and dropped again goes to its tab', async () => {
    const path = '/home/jdoe/Scheme 1.cdxml';
    disk.set(path, drawingBytes());
    const { ws, remembered } = workspace();
    expect(await ws.openPath(path)).toBe(true);
    expect(ws.active.ref).toEqual({ kind: 'path', path });
    expect(ws.active.name).toBe('Scheme 1.cdxml');
    expect(remembered).toEqual([path]);
    const tabs = ws.tabs.length;
    calls.length = 0;
    expect(await ws.openPath(path)).toBe(true);
    expect(ws.tabs.length).toBe(tabs);
    // (not read again)
    expect(calls.filter((c) => c.cmd === 'read_binary_file')).toHaveLength(0);
  });

  it('a dropped SI project file goes to the SI opener by its path, without being read here', async () => {
    const opened: string[] = [];
    const si = { dirty: () => false, save: async () => true, saveAs: async () => true, open: async (p: string) => { opened.push(p); }, flush: async () => {}, discarded: () => {} };
    const { ws } = workspace({ si });
    calls.length = 0;
    expect(ws.opensByPath('Example Lab SI.chemsi')).toBe(true);
    expect(await ws.openPath('/home/jdoe/Example Lab SI.chemsi')).toBe(true);
    expect(opened).toEqual(['/home/jdoe/Example Lab SI.chemsi']);
    expect(calls.filter((c) => c.cmd === 'read_binary_file')).toHaveLength(0);
  });
});

describe('Linux drops: which dropped files open by path, and one message for those that can\'t', () => {
  it('a file that opens in a tab whatever is in it, or an SI project file, opens by its path; a possible picture is read first', () => {
    const { dropOpensByPath } = windowDrop;
    expect(dropOpensByPath('Scheme 1.cdxml', '/home/jdoe/Scheme 1.cdxml', false)).toBe(true);
    expect(dropOpensByPath('Example Lab SI.chemsi', '/home/jdoe/Example Lab SI.chemsi', true)).toBe(true);
    expect(dropOpensByPath('photo.png', '/home/jdoe/photo.png', false)).toBe(false);
    // (a page drop carries no path)
    expect(dropOpensByPath('Scheme 1.cdxml', undefined, false)).toBe(false);
  });

  it('several files that can\'t be opened are all named in one message, each with its reason said once', () => {
    const { dropFailureReason, dropFailureMessage } = windowDrop;
    const pipe = dropFailureReason('/home/jdoe/x.pipe is not an ordinary file (it may be a pipe or a device), so it was not read.', '/home/jdoe/x.pipe');
    expect(pipe).toBe('it is not an ordinary file (it may be a pipe or a device), so it was not read');
    const gone = dropFailureReason('Could not read /home/jdoe/a.cdx: No such file or directory (os error 2)', '/home/jdoe/a.cdx');
    expect(gone).toBe('No such file or directory (os error 2)');
    expect(dropFailureMessage([{ name: 'x.pipe', why: pipe }])).toBe('Could not open x.pipe: it is not an ordinary file (it may be a pipe or a device), so it was not read.');
    const both = dropFailureMessage([{ name: 'x.pipe', why: pipe }, { name: 'data', why: 'it is a folder, not a file' }]);
    expect(both).toContain('x.pipe (it is not an ordinary file');
    expect(both).toContain('data (it is a folder, not a file)');
    expect(both).not.toContain('Could not read');
    expect(dropFailureMessage([])).toBeNull();
  });
});

describe('SI project files: a save never removes another save\'s temporary file', () => {
  it('only temporary files left long ago are removed', () => {
    const si = rust('si_file.rs');
    const pack = rustFn(si, 'pack_once');
    // (not every ".<name>.saving-" file: one another save is writing now stays)
    expect(pack).not.toMatch(/for e in entries\.flatten\(\) \{\s*if e\.file_name\(\)\.to_string_lossy\(\)\.starts_with\(&prefix\) \{\s*let _ = std::fs::remove_file/);
    expect(pack).toMatch(/remove_stale_temps\(/);
    expect(rustFn(si, 'remove_stale_temps')).toMatch(/STALE_TEMP/);
  });
});

describe('SI project files: a project file saved inside its folder is never packed into a save', () => {
  it('leaves out the file being saved by where it really is, and every project file at the top of the folder', () => {
    const si = rust('si_file.rs');
    expect(rustFn(si, 'pack_once')).toMatch(/let listed = files_of\([\s\S]*let files = leave_out\(listed, file\);/);
    const out = rustFn(si, 'leave_out');
    expect(out).toMatch(/canonicalize/);
    // (no ASCII-only name match first: a name differing in non-ASCII case, NFD or a short name is still found)
    expect(out).not.toMatch(/eq_ignore_ascii_case\(name\)/);
    expect(out).toMatch(/!rel\.contains\('\/'\) && rel\.to_ascii_lowercase\(\)\.ends_with\("\.chemsi"\)/);
  });
});

describe('Recent Files: an entry is taken off only when its file is really gone', () => {
  it('a file there as a folder, or a place that can\'t be looked at, is not taken for one that is gone', async () => {
    const { fileMissing } = files;
    folders.add('/home/jdoe/now a folder.cdxml');
    disk.set('/home/jdoe/there.cdxml', new Uint8Array(1));
    expect(await fileMissing('/home/jdoe/now a folder.cdxml')).toBe(false);
    expect(await fileMissing('/home/jdoe/there.cdxml')).toBe(false);
    expect(await fileMissing('/unreachable/share/a.cdxml')).toBe(false);
    expect(await fileMissing('/home/jdoe/deleted.cdxml')).toBe(true);
    // and Open Recent asks before it forgets one
    const main = readFileSync('src/main.ts', 'utf8');
    const recent = main.slice(main.indexOf('async function openRecent('), main.indexOf('// Workspaces (desktop app)'));
    expect(recent).toMatch(/if \(!\(await fileMissing\(path\)\)\)/);
  });
});

describe('Structure reader on Windows: the native library\'s folder is searched for it alone', () => {
  it('loads ONNX Runtime with its own folder searched, never changing where the whole app looks', () => {
    const src = rust('recognise_native.rs');
    expect(src).not.toMatch(/SetDllDirectoryW\s*\(|LibraryLoader::SetDllDirectoryW/);
    expect(src).toMatch(/LoadLibraryExW\(/);
    expect(src).toMatch(/LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR/);
    // (given the plain path: Tauri's resource folder is verbatim, "\\?\C:\...", on Windows)
    expect(rustFn(src, 'with_dll_folder')).toMatch(/without_verbatim\(/);
  });
});
