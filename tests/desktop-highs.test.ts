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
    throw new Error('unexpected ' + cmd);
  },
}));

import { Doc } from '../src/model';
import { newDocument } from '../src/document/document';
import { writeCdxml } from '../src/io/cdxml-write';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import { markFilesTaken } from '../src/ui/window-drop';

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

describe('SI project files: a save never removes another save\'s file, nor packs itself', () => {
  it('only temporary files left long ago are removed, and the file being saved is left out of the project', () => {
    const si = rust('si_file.rs');
    const pack = rustFn(si, 'pack_within');
    // (not every ".<name>.saving-" file: one another save is writing now stays)
    expect(pack).not.toMatch(/for e in entries\.flatten\(\) \{\s*if e\.file_name\(\)\.to_string_lossy\(\)\.starts_with\(&prefix\) \{\s*let _ = std::fs::remove_file/);
    expect(pack).toMatch(/remove_stale_temps\(/);
    expect(rustFn(si, 'remove_stale_temps')).toMatch(/STALE_TEMP/);
    expect(pack).toMatch(/leave_out\(files_of\(/);
    expect(rustFn(si, 'leave_out')).toMatch(/canonicalize/);
  });
});

describe('Structure reader on Windows: the native library\'s folder is searched for it alone', () => {
  it('loads ONNX Runtime with its own folder searched, never changing where the whole app looks', () => {
    const src = rust('recognise_native.rs');
    expect(src).not.toMatch(/SetDllDirectoryW\s*\(|LibraryLoader::SetDllDirectoryW/);
    expect(src).toMatch(/LoadLibraryExW\(/);
    expect(src).toMatch(/LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR/);
  });
});
