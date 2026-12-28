// @vitest-environment jsdom
//
// Saving a workbook and keeping copies of it: a macro workbook under another extension is left out of
// AutoSave, a copy Chemweave keeps for itself holds long text whole, and a CSV file is of the sheet that
// was showing when the save started.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const disk = new Map<string, Uint8Array>();
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => false,
  invoke: async (cmd: string, args: unknown, opts?: { headers: Record<string, string> }) => {
    const a = args as Record<string, string>;
    if (cmd === 'write_text_file') { disk.set(a.path, new TextEncoder().encode(a.contents)); return; }
    if (cmd === 'write_binary_file') { disk.set(decodeURIComponent(opts!.headers.path), args as Uint8Array); return; }
    if (cmd === 'read_binary_file') return disk.get(a.path)!.slice().buffer;
    if (cmd === 'path_exists' || cmd === 'path_found') return disk.has(a.path);
    throw new Error('unexpected ' + cmd);
  },
}));

import { Doc } from '../src/model';
import { readSheetFile, writeSheetFile, type SheetFileDeps } from '../src/io/sheet-files';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import { Workbook } from '../src/sheet/workbook';

const DEPS: SheetFileDeps = { box: () => ({ w: 60, h: 40 }), picture: async () => null, settled: async () => {} };

function workspace(before?: () => void) {
  const hooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure: (t: string, s: number) => t.length * s * 0.5,
    sheets: {
      read: (bytes: Uint8Array, name: string) => readSheetFile(bytes, name, DEPS),
      write: (b: Workbook, name: string, notes?: string[], opts?: { sheet?: Workbook['sheet']; whole?: boolean }) => writeSheetFile(b, name, DEPS, notes, opts),
    },
    documents: { read: async () => { throw new Error('no documents here'); }, write: async () => new Uint8Array() },
    valuesFile: async () => 'keep',
    beforeWrite: async () => { before?.(); return 'go'; },
  } as unknown as WorkspaceHooks;
  return new Workspace(new Doc(), hooks);
}

async function open(ws: Workspace, name: string, bytes: Uint8Array) {
  disk.set(`/data/${name}`, bytes);
  expect(await ws.openBytes(bytes, name, { kind: 'path', path: `/data/${name}` })).toBe(true);
  return ws.active;
}

beforeEach(() => disk.clear());

describe('a workbook with macros', () => {
  it('is left out of AutoSave unless its file is an .xlsm', async () => {
    const ws = workspace();
    const xlsx = await writeSheetFile(new Workbook(['Sheet1']), 'a.xlsx', DEPS) as Uint8Array;
    const a = await open(ws, 'a.xlsx', xlsx);
    expect(ws.canAutoSave(a)).toBe(true);
    a.book!.macros = { project: new Uint8Array([1, 2, 3]) } as never;
    expect(ws.canAutoSave(a)).toBe(false);
    a.name = 'a.xlsm';
    expect(ws.canAutoSave(a)).toBe(true);
  });
});

describe('a copy of a CSV tab', () => {
  it('keeps text longer than an Excel cell holds', async () => {
    const ws = workspace();
    const long = 'x'.repeat(40_000);
    const tab = await open(ws, 'long.csv', new TextEncoder().encode(`Name\n${long}\n`));
    const copy = await ws.copyOf(tab);
    expect(copy.name).toBe('long.xlsx');
    const back = await readSheetFile(copy.data, copy.name, DEPS);
    expect(back.book.sheet.values.get([...back.book.sheet.values.keys()][1])).toBe(long);
  });
});

describe('a sheet switched to while a CSV file is saved', () => {
  it('is not the one written', async () => {
    let tab!: Awaited<ReturnType<typeof open>>;
    const ws = workspace(() => { tab.book!.active = 1; });
    tab = await open(ws, 'data.csv', new TextEncoder().encode('first\n'));
    tab.book!.addSheet();
    tab.book!.sheets[1].setCell(0, 0, { input: 'second' });
    tab.book!.active = 0;
    expect(await ws.save(tab)).toBe(true);
    expect(new TextDecoder().decode(disk.get('/data/data.csv'))).toContain('first');
    expect(new TextDecoder().decode(disk.get('/data/data.csv'))).not.toContain('second');
  });
});
