// @vitest-environment jsdom
//
// Decision (#1750): a workspace asks before it reads files on a computer other than its own, unless the
// person saved it here. Every file here is built in the test; the disk is a map.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const disk = new Map<string, Uint8Array>();
const reads: string[] = [];
/** The text files written. */
const written: string[] = [];
/** Paths on another computer though not written as a share's: a mapped drive, a mounted share, a link to one. */
const far = vi.hoisted(() => ({ of: (_p: string): boolean => false }));
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: unknown, opts?: { headers?: Record<string, string> }) => {
    const a = args as Record<string, string>;
    if (cmd === 'read_binary_file') {
      reads.push(a.path);
      const b = disk.get(a.path);
      if (!b) throw new Error('not found');
      return b.slice().buffer;
    }
    if (cmd === 'path_exists') return disk.has(a.path);
    if (cmd === 'path_on_network') return far.of(a.path);
    if (cmd === 'who_am_i') return { user: 'jdoe', host: 'EXAMPLE-PC' };
    if (cmd === 'file_held') return false;
    if (cmd === 'write_text_file') written.push(a.contents);
    if (cmd === 'file_stamp' || opts) return null;
    return null;
  },
}));
const dialog = vi.hoisted(() => ({ ask: vi.fn(async (_title: string, _message: string) => 'cancel') }));
vi.mock('../../src/ui/ask', () => ({ ask: async () => null, askChoice: dialog.ask }));

import { Doc } from '../../src/model';
import { newDocument } from '../../src/document/document';
import { Workspace, type WorkspaceHooks } from '../../src/workspace';
import { writeCdxml } from '../../src/io/cdxml-write';
import { workspaceText } from '../../src/io/workspace-file';
import { hasDots, mountOf, shareHost } from '../../src/io/path-name';
import { onOtherComputerThan } from '../../src/io/network-place';
import { isOwnWorkspace, rememberOwnWorkspace } from '../../src/io/own-workspaces';

const measure = (t: string, s: number) => t.length * s * 0.5;
const realAgent = navigator.userAgent;
const agent = (ua: string) => Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true });
beforeEach(() => {
  agent('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  dialog.ask.mockClear().mockResolvedValue('cancel');
  localStorage.clear();
});
afterEach(() => {
  agent(realAgent);
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  far.of = () => false;
  disk.clear();
  reads.length = 0;
});

function workspace(): Workspace {
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure,
    sheets: { read: async () => { throw new Error('no sheets here'); }, write: async () => '' },
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array() },
  };
  return new Workspace(new Doc(), hooks);
}

/** Opens a workspace at `path` listing `files`, which are all there; the files it read. */
async function open(path: string, files: string[], link = false): Promise<string[]> {
  const d = new Doc();
  d.edit('Draw', () => { d.addAtom(0, 0); });
  for (const f of files) disk.set(f, new TextEncoder().encode(writeCdxml(d, { name: 'a.cdxml', textMeasure: measure })));
  reads.length = 0;
  const ws = workspace();
  if (link) ws.fromLink = 1;
  await ws.openWorkspace(workspaceText({ tabs: files.map((file) => ({ file })), active: 0 }), path);
  return [...reads];
}

describe('decision: a workspace the person opens ▸ files on another computer', () => {
  const SHARE = '\\\\server\\share\\b.cdxml';

  it('received: asks before it reads one, and reads none of them on No', async () => {
    expect(await open('C:\\Downloads\\P.ciworkspace', ['C:\\Work\\a.cdxml', SHARE])).toEqual(['C:\\Work\\a.cdxml']);
    expect(dialog.ask).toHaveBeenCalledTimes(1);
    expect(String(dialog.ask.mock.calls[0][1])).toContain(SHARE);
  });

  it('on a shared drive: does not ask for files on the same computer, however the server is written', async () => {
    const files = [SHARE, '\\\\SERVER\\other\\c.cdxml', '//server/share/d.cdxml'];
    expect(await open('\\\\server\\share\\P.ciworkspace', files)).toEqual(files);
    expect(dialog.ask).not.toHaveBeenCalled();
    far.of = (p) => /^z:/i.test(p);
    expect(await open('Z:\\Group\\P.ciworkspace', ['z:\\Other\\b.cdxml'])).toEqual(['z:\\Other\\b.cdxml']);
    expect(dialog.ask).not.toHaveBeenCalled();
  });

  it('on a shared drive: asks for files on a different computer', async () => {
    expect(await open('\\\\server\\share\\P.ciworkspace', [SHARE, '\\\\other\\share\\c.cdxml'])).toEqual([SHARE]);
    expect(dialog.ask).toHaveBeenCalledTimes(1);
    expect(String(dialog.ask.mock.calls[0][1])).not.toContain(SHARE);
  });

  it('opened from a link: asks for files on its own shared drive too', async () => {
    expect(await open('\\\\server\\share\\P.ciworkspace', [SHARE], true)).toEqual([]);
    expect(dialog.ask).toHaveBeenCalledTimes(1);
    // (a yes is for that link alone)
    dialog.ask.mockResolvedValue('open');
    expect(await open('C:\\Downloads\\P.ciworkspace', [SHARE], true)).toEqual([SHARE]);
    dialog.ask.mockResolvedValue('cancel');
    expect(await open('C:\\Downloads\\P.ciworkspace', [SHARE])).toEqual([]);
  });

  it('asks once for a workspace said yes to, and again when it lists something else', async () => {
    dialog.ask.mockResolvedValue('open');
    expect(await open('C:\\Work\\P.ciworkspace', [SHARE])).toEqual([SHARE]);
    expect(await open('C:\\Work\\P.ciworkspace', [SHARE])).toEqual([SHARE]);
    expect(dialog.ask).toHaveBeenCalledTimes(1);
    await open('C:\\Work\\P.ciworkspace', [SHARE, '\\\\other\\share\\c.cdxml']);
    expect(dialog.ask).toHaveBeenCalledTimes(2);
    // (the same list somewhere else is another workspace)
    await open('C:\\Downloads\\P.ciworkspace', [SHARE]);
    expect(dialog.ask).toHaveBeenCalledTimes(3);
  });

  it('saved here: never asks', async () => {
    expect(await open('\\\\server\\share\\P.ciworkspace', [SHARE])).toEqual([SHARE]);
    const ws = workspace();
    await ws.openWorkspace(workspaceText({ tabs: [{ file: SHARE }], active: 0 }), '\\\\server\\share\\P.ciworkspace');
    expect(await ws.saveWorkspace('C:\\Work\\Mine.ciworkspace', { copyIn: false, saveChanges: false })).toBe(true);
    const text = written.find((t) => t.includes('b.cdxml'))!;
    expect(text).toContain('server');
    expect(localStorage.getItem('chem-illustrator.workspaces.own')).not.toContain('b.cdxml');
    dialog.ask.mockClear();
    reads.length = 0;
    await workspace().openWorkspace(text, 'C:\\Work\\Mine.ciworkspace');
    expect(reads).toContain(SHARE);
    expect(dialog.ask).not.toHaveBeenCalled();
  });
});

describe('Which files are on another computer than the workspace', () => {
  it('reads the computer a share is on, and the drive or mounted folder a path starts from', () => {
    for (const p of ['\\\\Server\\share\\a', '//server/share/a', '\\\\?\\UNC\\server\\share\\a', '\\??\\UNC\\server\\share\\a', '\\\\.\\UNC\\server\\share\\a']) expect(shareHost(p), p).toBe('server');
    for (const p of ['C:\\a', '\\\\?\\C:\\a', '\\\\.\\pipe\\a', '/Volumes/Lab/a', 'a.cdxml', '\\\\server']) expect(shareHost(p), p).toBeNull();
    expect(mountOf('Z:\\a\\b')).toBe('z:\\');
    expect(mountOf('/Volumes/Lab/a')).toBe('/Volumes/Lab');
    for (const p of ['/home/jdoe/a', '\\\\server\\share\\a', 'a']) expect(mountOf(p), p).toBeNull();
  });

  it('asks for a path with a . or .. part, as where it leads can\'t be told from it', () => {
    for (const p of ['/Volumes/A/../B/f', '/Volumes/./A/f', 'C:\\a\\..', '..\\f']) expect(hasDots(p), p).toBe(true);
    for (const p of ['/Volumes/A/f..cdxml', 'C:\\a\\.hidden\\...\\f', '']) expect(hasDots(p), p).toBe(false);
    far.of = (p) => /^\\\\/.test(p);
    const out = ['\\\\other\\x\\..\\..\\server\\share\\f.cdxml', '//other/x/../../server/share/f.cdxml', '\\\\?\\UNC\\other\\x\\..\\..\\server\\share\\f.cdxml'];
    return expect(onOtherComputerThan('\\\\server\\share\\P.ciworkspace', ['\\\\server\\share\\a.cdxml', ...out])).resolves.toEqual(out);
  });

  it('does not take two links on this computer\'s own drive for one place, nor a way out of the folder for the folder', async () => {
    // C:\LinkA and C:\LinkB lead to shares; the drive itself is this computer's
    far.of = (p) => /^c:\\link/i.test(p);
    expect(await onOtherComputerThan('C:\\LinkA\\P.ciworkspace', ['C:\\LinkA\\figs\\a.cdxml', 'C:\\LinkB\\b.cdxml', 'C:\\LinkAB\\c.cdxml', 'C:\\LinkA\\..\\LinkB\\d.cdxml', 'C:\\LinkA\\\\..\\LinkB\\e.cdxml']))
      .toEqual(['C:\\LinkB\\b.cdxml', 'C:\\LinkAB\\c.cdxml', 'C:\\LinkA\\..\\LinkB\\d.cdxml', 'C:\\LinkA\\\\..\\LinkB\\e.cdxml']);
    agent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)');
    far.of = (p) => p.startsWith('/Volumes/');
    expect(await onOtherComputerThan('/Volumes/Lab/w/P.ciworkspace', ['/Volumes/Lab/a.cdxml', '/Volumes/Other/b.cdxml', '/Users/jdoe/c.cdxml', '/Volumes/Lab/../Other/e.cdxml', '/Volumes/Lab/w//../../Other/f.cdxml']))
      .toEqual(['/Volumes/Other/b.cdxml', '/Volumes/Lab/../Other/e.cdxml', '/Volumes/Lab/w//../../Other/f.cdxml']);
  });

  it('does not take a folder of this computer, or one written with "//" on a Mac, for a server', async () => {
    // only the workspace itself is a link to a share: its folder, with a link to another one, is this computer's
    far.of = (p) => /^c:\\work\\(?:p\.|link)/i.test(p);
    expect(await onOtherComputerThan('C:\\Work\\P.ciworkspace', ['C:\\Work\\link\\a.cdxml', 'C:\\Work\\b.cdxml'])).toEqual(['C:\\Work\\link\\a.cdxml']);
    agent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)');
    far.of = (p) => /^\/+Volumes\//.test(p);
    expect(await onOtherComputerThan('//Volumes/Lab/P.ciworkspace', ['//Volumes/Other/a.cdxml', '//Volumes/Lab/b.cdxml'])).toEqual(['//Volumes/Other/a.cdxml']);
    // (on Windows it is a server's, as with backslashes)
    agent('Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
    expect(await onOtherComputerThan('//server/share/w/P.ciworkspace', ['//server/other/a.cdxml', '//elsewhere/share/b.cdxml'])).toEqual(['//elsewhere/share/b.cdxml']);
  });

  it('keeps the latest 40 workspaces, and forgets a damaged list', () => {
    for (let i = 0; i < 45; i++) rememberOwnWorkspace(`C:\\W${i}.ciworkspace`, `list ${i}`);
    expect(isOwnWorkspace('c:/w44.ciworkspace', 'list 44')).toBe(true);
    expect(isOwnWorkspace('C:\\W4.ciworkspace', 'list 4')).toBe(false);
    expect(isOwnWorkspace('C:\\W5.ciworkspace', 'list 5')).toBe(true);
    localStorage.setItem('chem-illustrator.workspaces.own', '{"a":1');
    expect(isOwnWorkspace('C:\\W5.ciworkspace', 'list 5')).toBe(false);
  });
});
