// @vitest-environment jsdom
//
// Workspaces: the list file, its paths, and saving and opening every tab together.

import { describe, it, expect, vi } from 'vitest';

// a pretend disk for the desktop app's file commands
const disk = new Map<string, Uint8Array>();
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => false,
  invoke: async (cmd: string, args: unknown, opts?: { headers: Record<string, string> }) => {
    const a = args as Record<string, string>;
    if (cmd === 'write_text_file') { disk.set(a.path, new TextEncoder().encode(a.contents)); return; }
    if (cmd === 'write_binary_file') { disk.set(decodeURIComponent(opts!.headers.path), args as Uint8Array); return; }
    if (cmd === 'read_binary_file') {
      const b = disk.get(a.path);
      if (!b) throw new Error('not found');
      return b.slice().buffer;
    }
    if (cmd === 'path_exists' || cmd === 'path_found') return disk.has(a.path);
    throw new Error('unexpected ' + cmd);
  },
}));

import { Doc } from '../src/model';
import { bookFromText, readSdf } from '../src/io/sheet-files';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import type { Workbook } from '../src/sheet/workbook';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import { writeCdxml } from '../src/io/cdxml-write';
import { workspaceText, parseWorkspace, relativeTo, resolveIn, folderOf, freeName, safeFileName } from '../src/io/workspace-file';

const measure = (t: string, s: number) => t.length * s * 0.5;

function workspace() {
  const host = new Doc();
  const flashes: string[] = [];
  const hooks: WorkspaceHooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: (m) => flashes.push(m),
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure,
    sheets: { read: async () => { throw new Error('no sheets here'); }, write: async () => '' },
    documents: { read: async () => { throw new Error('no documents here'); }, write: async () => new Uint8Array() },
  };
  return { host, ws: new Workspace(host, hooks), flashes };
}

// Batch 1377: CSV and SD tabs that would leave something out when saved. The workspace's hooks
// stand in for the app's questions (valuesFile, excelLimit) and its sheet reader and writer.
function sheetWorkspace(answer: 'keep' | 'save-as' | 'cancel' = 'cancel', long = true) {
  const w = workspace();
  const asked: { name: string; kind: string; lost: string }[] = [];
  const told: string[] = [];
  Object.assign((w.ws as unknown as { hooks: WorkspaceHooks }).hooks, {
    sheets: { read: async (bytes: Uint8Array, name: string) => ({ book: bookFromText(new TextDecoder().decode(bytes), name.replace(/\..*$/, '')), warnings: [] }), write: async () => 'text' },
    valuesFile: async (name: string, kind: string, lost: string) => { asked.push({ name, kind, lost }); return answer; },
    excelLimit: async (name: string) => { told.push(name); return long; },
  });
  return { ...w, asked, told };
}

async function openedSheet(ws: Workspace, name: string, text: string) {
  disk.set(`/data/${name}`, new TextEncoder().encode(text));
  expect(await ws.openPath(`/data/${name}`)).toBe(true);
  return ws.active;
}

it('asks before saving a CSV tab that gained another sheet in place, and goes to Save As', async () => {
  disk.clear();
  const { ws, asked } = sheetWorkspace('save-as');
  const tab = await openedSheet(ws, 'Data.csv', 'Value\n1\n');
  disk.delete('/data/Data.csv');
  tab.book!.edit('Another sheet', () => tab.book!.addSheet().setInput(0, 0, 'Keep'));
  const saveAs = vi.spyOn(ws, 'saveAs').mockResolvedValue(false);
  expect(await ws.save(tab)).toBe(false);
  expect(asked).toEqual([{ name: 'Data.csv', kind: 'csv', lost: 'the other sheet' }]);
  expect(saveAs).toHaveBeenCalledWith(tab);
  expect(disk.has('/data/Data.csv')).toBe(false);
});

it('copies a CSV with formatting added by hand into a workspace as a workbook', async () => {
  disk.clear();
  const { ws } = sheetWorkspace();
  const tab = await openedSheet(ws, 'Data.csv', 'Value\n1\n');
  tab.book!.edit('Format', () => tab.book!.sheet.patchStyle({ r1: 1, c1: 0, r2: 1, c2: 0 }, { bold: true, numFmt: '0.00' }));
  expect(await ws.saveWorkspace('/project/Work.ciworkspace', { copyIn: true, saveChanges: true })).toBe(true);
  expect(tab.name).toBe('Data.xlsx');
  expect(disk.has('/project/Data.xlsx')).toBe(true);
});

it('asks before a CSV copied into a workspace as a workbook shortens long text', async () => {
  disk.clear();
  const { ws, told } = sheetWorkspace('cancel', false);
  const tab = await openedSheet(ws, 'Data.csv', `${'x'.repeat(32768)}\n`);
  tab.book!.edit('Formula', () => tab.book!.sheet.setInput(1, 0, '=1+1'));
  expect(await ws.saveWorkspace('/project/Work.ciworkspace', { copyIn: true, saveChanges: true })).toBe(false);
  expect(told).toEqual(['Data.xlsx']);
  expect(tab.name).toBe('Data.csv');
  expect(disk.has('/project/Data.xlsx')).toBe(false);
});

it('asks before saving an SD tab in place with a structure outside its structure column', async () => {
  disk.clear();
  const { ws, asked } = sheetWorkspace('cancel');
  const tab = await openedSheet(ws, 'Data.sdf', 'Name\nbenzene\n');
  const drawing = { atoms: [], bonds: [], arrows: [], shapes: [], captions: [{ id: 1, x: 0, y: 0, justify: 'left' as const, runs: [{ text: 'C' }] }] };
  tab.book!.edit('Structures', () => { tab.book!.sheet.setStructure(1, 1, drawing); tab.book!.sheet.setStructure(1, 2, drawing); });
  disk.delete('/data/Data.sdf');
  expect(await ws.save(tab)).toBe(false);
  expect(asked).toEqual([{ name: 'Data.sdf', kind: 'sd', lost: 'the structures outside the structure column' }]);
  expect(disk.has('/data/Data.sdf')).toBe(false);
});

it('says an SD file keeps structures and values, not values only', async () => {
  disk.clear();
  const { ws, flashes } = sheetWorkspace('keep');
  const tab = await openedSheet(ws, 'Data.sdf', 'Name\nbenzene\n');
  tab.book!.edit('Name', () => tab.book!.sheet.setInput(2, 0, 'ethanol'));
  expect(await ws.save(tab)).toBe(true);
  expect(flashes.at(-1)).toContain('structures and values only');
});

it('saves a CSV tab in place without asking after a percentage, a date and an amount are typed', async () => {
  disk.clear();
  const { ws, asked } = sheetWorkspace('cancel');
  const tab = await openedSheet(ws, 'Data.csv', 'Value\n1\n');
  const s = tab.book!.sheet;
  tab.book!.edit('Typing', () => { s.setInput(2, 0, '12%', true); s.setInput(3, 0, '2024-01-05', true); s.setInput(4, 0, '5 mL', true); });
  // (typing them gave the cells number formats, which the file keeps as the values show)
  expect(s.styleAt(2, 0)?.numFmt).toBeTruthy();
  expect(await ws.save(tab)).toBe(true);
  expect(asked).toEqual([]);
});

it('counts formatting added by hand on a sheet other than the one showing', async () => {
  disk.clear();
  const { ws, asked } = sheetWorkspace('cancel');
  const tab = await openedSheet(ws, 'Data.csv', 'Value\n1\n');
  const book = tab.book!;
  book.edit('Bold', () => book.sheet.patchStyle({ r1: 1, c1: 0, r2: 1, c2: 0 }, { bold: true }));
  book.edit('Another sheet', () => book.addSheet());
  book.active = 1;
  expect(await ws.save(tab)).toBe(false);
  expect(asked).toEqual([{ name: 'Data.csv', kind: 'csv', lost: 'the other sheet and formatting' }]);
});

it('names notes, merged cells and the other things a CSV cannot keep before saving', async () => {
  disk.clear();
  const { ws, asked } = sheetWorkspace('cancel');
  const tab = await openedSheet(ws, 'Data.csv', 'Value\n1\n');
  const book = tab.book!, s = book.sheet;
  book.edit('More', () => {
    s.setNote(0, 0, { kind: 'note', text: 'Example', author: 'Researcher', date: '2000-01-01' });
    s.setMerges([{ r1: 3, c1: 0, r2: 3, c2: 1 }]);
    book.setNames([{ name: 'Example', formula: '=Data!$A$1' }]);
  });
  expect(await ws.save(tab)).toBe(false);
  expect(asked).toEqual([{ name: 'Data.csv', kind: 'csv', lost: 'notes and comments, merged cells and defined names' }]);
});

describe('a CSV or SD tab restored from its recovery copy', () => {
  /** The copy of a tab, written as the workbook recovery keeps, opened again under the file's own name. */
  const restored = async (name: string, change: (book: Workbook) => void) => {
    disk.clear();
    const { ws, asked } = sheetWorkspace('cancel');
    const start = name.endsWith('.sdf') ? readSdf(SD, 'Data').book : bookFromText('Value\n1\n', 'Data');
    start.edit('Change', () => change(start));
    const copy = await writeXlsx(start, { box: () => ({ w: 60, h: 40 }), picture: async () => null });
    (ws as unknown as { hooks: WorkspaceHooks }).hooks.sheets.read = async (bytes: Uint8Array) => ({ book: (await readXlsx(bytes)).book, warnings: [] });
    const tab = (await ws.openAs(copy, 'copy.xlsx', { name, ref: { kind: 'path', path: `/data/${name}` }, dirty: true, stamp: null }))!;
    const saved = await ws.save(tab);
    return { saved, asked };
  };
  // (an SD file of one record: methanol's connectivity, PubChem CID 887, with synthetic coordinates)
  const SD = ['Example', '  test', '', '  2  1  0  0  0  0  0  0  0  0999 V2000',
    '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
    '    1.2990    0.7500    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0',
    '  1  2  1  0', 'M  END', '> <Amount>', '1', '', '$$$$', ''].join('\n');

  it('still asks about the formatting added before the copy was kept', async () => {
    for (const name of ['Data.csv', 'Data.sdf']) {
      const { saved, asked } = await restored(name, (b) => b.sheet.patchStyle({ r1: 1, c1: 1, r2: 1, c2: 1 }, { bold: true }));
      expect(saved).toBe(false);
      expect(asked.map((a) => a.lost)).toEqual(['formatting']);
    }
  });

  it('asks nothing when none was added', async () => {
    for (const name of ['Data.csv', 'Data.sdf']) {
      const { saved, asked } = await restored(name, (b) => b.sheet.setInput(2, 1, '5'));
      expect(asked).toEqual([]);
      expect(saved).toBe(true);
    }
  });
});

function drawingBytes(): Uint8Array {
  const d = new Doc();
  d.bulk(() => { const a = d.addAtom(0, 0, 6), b = d.addAtom(14, 8, 8); d.addBond(a.id, b.id, 1); });
  return new TextEncoder().encode(writeCdxml(d, { name: 'x.cdxml', textMeasure: measure }));
}

describe('workspace files', () => {
  it('lists files in its own folder by name, and others by full path', () => {
    expect(relativeTo('C:\\Work\\Project', 'C:\\Work\\Project\\Scheme 1.cdxml')).toBe('Scheme 1.cdxml');
    expect(relativeTo('C:\\Work\\Project', 'c:\\work\\project\\figs\\Fig 2.cdxml')).toBe('figs/Fig 2.cdxml');
    expect(relativeTo('C:\\Work\\Project', 'C:\\Work\\Other\\a.cdxml')).toBe('C:\\Work\\Other\\a.cdxml');
    expect(relativeTo('/home/n/ws', '/home/n/wsx/a.cdxml')).toBe('/home/n/wsx/a.cdxml');
    expect(resolveIn('C:\\Work\\Project', 'figs/Fig 2.cdxml')).toBe('C:\\Work\\Project\\figs\\Fig 2.cdxml');
    expect(resolveIn('/home/n/ws', '/data/a.cdxml')).toBe('/data/a.cdxml');
    expect(folderOf('C:\\Work\\a.ciworkspace')).toBe('C:\\Work');
    expect(folderOf('/a.ciworkspace')).toBe('/');
  });

  it('picks file names that are free and allowed', () => {
    expect(freeName('Untitled.cdxml', ['untitled.CDXML', 'Untitled (2).cdxml'])).toBe('Untitled (3).cdxml');
    expect(freeName('Deck.pptx', [])).toBe('Deck.pptx');
    expect(safeFileName('Route: A/B?.cdxml')).toBe('Route- A-B-.cdxml');
  });

  it('reads back what it writes, and drops what makes no sense', () => {
    const w = { tabs: [{ file: 'a.cdxml' }, { file: 'b.docx', beside: 0 }], active: 1 };
    expect(parseWorkspace(workspaceText(w))).toEqual(w);
    const odd = parseWorkspace(JSON.stringify({ kind: 'workspace', tabs: [{ file: 'a.cdxml', beside: 7 }, { nope: 1 }], active: 9 }));
    expect(odd).toEqual({ tabs: [{ file: 'a.cdxml' }], active: 0 });
    expect(() => parseWorkspace('{"hotkeys": {}}')).toThrow();
  });
});

describe('saving and opening a workspace', () => {
  it('saves new tabs and copies into the folder, and opens them all again in order', async () => {
    disk.clear();
    disk.set('/home/n/other/Scheme.cdxml', drawingBytes());
    disk.set('/home/n/ws/Canvas 1.cdxml', new Uint8Array([1])); // already there: not written over
    const { host, ws } = workspace();
    host.edit('Atom', () => host.addAtom(10, 10, 7));
    ws.noteChange();
    expect(await ws.openBytes(disk.get('/home/n/other/Scheme.cdxml')!, 'Scheme.cdxml', { kind: 'path', path: '/home/n/other/Scheme.cdxml' })).toBe(true);
    expect(ws.tabs.map((t) => t.name)).toEqual(['Canvas 1.cdxml', 'Scheme.cdxml']);

    expect(await ws.saveWorkspace('/home/n/ws/Project.ciworkspace', { copyIn: true, saveChanges: true })).toBe(true);
    expect(disk.get('/home/n/ws/Canvas 1.cdxml')).toEqual(new Uint8Array([1]));
    expect(disk.has('/home/n/ws/Canvas 1 (2).cdxml')).toBe(true);
    expect(disk.has('/home/n/ws/Scheme.cdxml')).toBe(true);
    const list = parseWorkspace(new TextDecoder().decode(disk.get('/home/n/ws/Project.ciworkspace')));
    expect(list.tabs.map((t) => t.file)).toEqual(['Canvas 1 (2).cdxml', 'Scheme.cdxml']);
    expect(list.active).toBe(1);
    expect(ws.tabs.every((t) => !t.dirty && t.ref.kind === 'path')).toBe(true);

    const again = workspace();
    await again.ws.openWorkspace(new TextDecoder().decode(disk.get('/home/n/ws/Project.ciworkspace')), '/home/n/ws/Project.ciworkspace');
    expect(again.ws.tabs.map((t) => t.name)).toEqual(['Canvas 1 (2).cdxml', 'Scheme.cdxml']);
    expect(again.ws.active.name).toBe('Scheme.cdxml');
    expect(again.ws.workspacePath).toBe('/home/n/ws/Project.ciworkspace');
  });

  it('leaves files in other folders where they are when asked to', async () => {
    disk.clear();
    disk.set('/data/Scheme.cdxml', drawingBytes());
    const { ws } = workspace();
    await ws.openBytes(disk.get('/data/Scheme.cdxml')!, 'Scheme.cdxml', { kind: 'path', path: '/data/Scheme.cdxml' });
    await ws.saveWorkspace('/home/n/ws/P.ciworkspace', { copyIn: false, saveChanges: true });
    expect(disk.has('/home/n/ws/Scheme.cdxml')).toBe(false);
    expect(parseWorkspace(new TextDecoder().decode(disk.get('/home/n/ws/P.ciworkspace'))).tabs).toEqual([{ file: '/data/Scheme.cdxml' }]);
  });

  it('opens what it can find and names what it can’t', async () => {
    disk.clear();
    disk.set('/home/n/ws/a.cdxml', drawingBytes());
    const { ws, flashes } = workspace();
    await ws.openWorkspace(workspaceText({ tabs: [{ file: 'a.cdxml' }, { file: 'gone.cdxml' }], active: 1 }), '/home/n/ws/P.ciworkspace');
    expect(ws.tabs.map((t) => t.name)).toEqual(['a.cdxml']);
    expect(flashes.at(-1)).toContain('Not found: gone.cdxml');
  });
});

describe('the note about structures in Word', () => {
  it('is said only when the document has a structure (not for shapes, diagrams or tables alone, or one taken out of the text)', async () => {
    const { hasStructures } = await import('../src/workspace');
    const { newDocument, objectRun } = await import('../src/document/document');
    const atom = { id: 1, x: 0, y: 0, element: 'C' } as unknown as import('../src/model').Atom;
    const empty = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [] };
    const d = newDocument();
    expect(hasStructures(d)).toBe(false);
    // a drawing of shapes only
    expect(hasStructures({ ...d, runs: [objectRun(1, {})], objects: { 1: { kind: 'drawing', contents: empty } } })).toBe(false);
    // a structure left in the objects after its place in the text was deleted
    expect(hasStructures({ ...d, objects: { 1: { kind: 'drawing', contents: { ...empty, atoms: [atom] } } } })).toBe(false);
    expect(hasStructures({ ...d, runs: [objectRun(1, {})], objects: { 1: { kind: 'drawing', contents: { ...empty, atoms: [atom] } } } })).toBe(true);
  });
});

describe('opening a file that is not what its name says', () => {
  it('says a .json file is not a Ketcher or ChemDoodle file (found in the 2026-11-03 review: it was read as CDXML)', async () => {
    const { ws } = workspace();
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
    expect(await ws.openBytes(new TextEncoder().encode('{"theme":"dark"}'), 'settings.json', { kind: 'none' })).toBe(false);
    expect(alert).toHaveBeenCalledWith('Could not open settings.json: it isn\'t a Ketcher (KET) or ChemDoodle JSON file');
    alert.mockRestore();
  });
});
