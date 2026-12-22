// @vitest-environment jsdom
// The desktop app's file commands are told which files the person chose (Save, Save As, an export);
// files the app names itself are written in their own place. Which one a write is, is said by the page
// here; what the shell does with it is covered by the Rust tests in src-tauri/src/lib.rs.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const wrote: [string, boolean][] = [];
const disk = new Map<string, Uint8Array>();
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: async (cmd: string, args: Record<string, unknown>, opts?: { headers: Record<string, string> }) => {
    if (cmd === 'write_text_file') { wrote.push([String(args.path), args.chosen === true]); disk.set(String(args.path), new TextEncoder().encode(String(args.contents))); return; }
    if (cmd === 'write_binary_file') { const p = decodeURIComponent(opts!.headers.path); wrote.push([p, 'chosen' in opts!.headers]); disk.set(p, args as unknown as Uint8Array); return; }
    if (cmd === 'path_found' || cmd === 'path_exists') return disk.has(String(args.path));
    if (cmd === 'read_text_file') return new TextDecoder().decode(disk.get(String(args.path)));
    if (cmd === 'read_binary_file') return disk.get(String(args.path))!.slice().buffer;
    if (cmd === 'make_folder') return;
    throw new Error('unexpected ' + cmd);
  },
}));

import { writeFile } from '../src/io/files';
import { Doc } from '../src/model';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import { folderPlace } from '../src/library/library-store';
import { DiskFolder } from '../src/si/folder';
import { invoke } from '@tauri-apps/api/core';

const TEXT = { description: 'Text', extension: 'txt', mime: 'text/plain' };
beforeEach(() => { wrote.length = 0; disk.clear(); });

describe('which files are said to be chosen', () => {
  it('a save or an export is; one the app names itself is not', async () => {
    const to = (path: string) => ({ kind: 'path' as const, path });
    await writeFile(to('/data/a.txt'), 'a.txt', 'x', TEXT);
    await writeFile(to('/data/b.bin'), 'b.bin', new Uint8Array(1), TEXT);
    await writeFile(to('/data/c.txt'), 'c.txt', 'x', TEXT, { own: true });
    await writeFile(to('/data/d.bin'), 'd.bin', new Uint8Array(1), TEXT, { own: true });
    expect(wrote).toEqual([['/data/a.txt', true], ['/data/b.bin', true], ['/data/c.txt', false], ['/data/d.bin', false]]);
  });

  it('the library\'s file and PDFs, and an SI project\'s files, are not', async () => {
    const place = folderPlace('/data/shared');
    await place.write('{}');
    await place.writeFile('r-1.pdf', new Uint8Array(1));
    const si = new DiskFolder('/data/si', invoke as never);
    await si.writeText('project.json', '{}');
    await si.writeBytes('sections/a.png', new Uint8Array(1));
    expect(wrote).toHaveLength(4);
    expect(wrote.filter(([, chosen]) => chosen)).toEqual([]);
  });

  it('Save Workspace: a tab put in its folder under a name of the app\'s is not, and its later saves are', async () => {
    const host = new Doc();
    const ws = new Workspace(host, {
      leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
      pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
      measure: (t: string, s: number) => t.length * s * 0.5,
    } as unknown as WorkspaceHooks);
    host.edit('Draw', () => { host.addAtom(10, 10); });
    ws.noteChange();
    expect(await ws.saveWorkspace('/data/W.ciworkspace', { copyIn: true, saveChanges: true })).toBe(true);
    const own = wrote.find(([p]) => p.endsWith('.cdxml'))!;
    expect(own[1]).toBe(false);
    expect(wrote.at(-1)).toEqual(['/data/W.ciworkspace', true]);
    wrote.length = 0;
    expect(await ws.save(ws.active)).toBe(true);
    expect(wrote).toEqual([[own[0], true]]);
  });
});
