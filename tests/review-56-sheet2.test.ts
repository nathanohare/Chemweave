// @vitest-environment jsdom
//
// Workbooks saved as CSV and SD files: what is asked before something is left out, in browsers with
// no Save window too, and which formatting counts as added by hand.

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
import { bookFromText, readSheetFile, writeSheetFile, type SheetFileDeps } from '../src/io/sheet-files';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import { Workbook } from '../src/sheet/workbook';

const DEPS: SheetFileDeps = { box: () => ({ w: 60, h: 40 }), picture: async () => null, settled: async () => {} };

type Answer = 'keep' | 'save-as' | 'cancel';

function workspace(answer: Answer = 'cancel') {
  const asked: string[] = [];
  const hooks = {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {},
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure: (t: string, s: number) => t.length * s * 0.5,
    sheets: { read: async (bytes: Uint8Array, name: string) => readSheetFile(bytes, name, DEPS), write: async (b: Workbook, name: string) => (/\.csv$/.test(name) ? 'text' : new Uint8Array(3)) },
    documents: { read: async () => { throw new Error('no documents here'); }, write: async () => new Uint8Array() },
    valuesFile: async (_name: string, _kind: string, lost: string) => { asked.push(lost); return answer; },
  } as unknown as WorkspaceHooks;
  return { ws: new Workspace(new Doc(), hooks), asked };
}

/** Benzene twice, with two data items (textbook compounds, written here). */
const SD = ['benzene', 'benzene again'].map((n, i) => `${n}\n\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0\nM  END\n>  <Batch>\n${i + 1}\n\n>  <Shelf>\nA\n\n$$$$\n`).join('');

async function open(ws: Workspace, name: string, text: string, onDisk = true) {
  if (onDisk) disk.set(`/data/${name}`, new TextEncoder().encode(text));
  expect(await ws.openBytes(new TextEncoder().encode(text), name, onDisk ? { kind: 'path', path: `/data/${name}` } : { kind: 'none' })).toBe(true);
  return ws.active;
}

let downloads: string[] = [];
beforeEach(() => {
  disk.clear();
  downloads = [];
  URL.createObjectURL = () => 'blob:x';
  URL.revokeObjectURL = () => {};
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { downloads.push(this.download); });
});

describe('a browser with no Save window', () => {
  const formula = async (answer: Answer, name = 'Data.csv', text = 'Value\n1\n') => {
    const w = workspace(answer);
    const tab = await open(w.ws, name, text, false);
    tab.book!.edit('Formula', () => tab.book!.sheet.setInput(3, 0, '=1+1'));
    return { ...w, tab };
  };
  it('asks about keeping the CSV format and downloads the CSV when it is kept', async () => {
    const { ws, asked, tab } = await formula('keep');
    expect(await ws.save(tab)).toBe(true);
    expect(asked).toEqual(['formulas']);
    expect(downloads).toEqual(['Data.csv']);
    expect(tab.name).toBe('Data.csv');
  });
  it('downloads a workbook, once, when Save As is chosen', async () => {
    const { ws, asked, tab } = await formula('save-as');
    expect(await ws.save(tab)).toBe(true);
    expect(asked).toEqual(['formulas']);
    expect(downloads).toEqual(['Data.xlsx']);
  });
  it('does not ask again for Save As when it was chosen in Save, for a file with a place to save to', async () => {
    const { ws, asked, tab } = await formula('save-as');
    tab.ref = { kind: 'path', path: '/data/Data.csv' };
    expect(await ws.save(tab)).toBe(true);
    expect(asked).toEqual(['formulas']);
    expect(downloads).toEqual(['Data.xlsx']);
  });
  it('downloads nothing on Cancel', async () => {
    const { ws, tab } = await formula('cancel');
    expect(await ws.save(tab)).toBe(false);
    expect(downloads).toEqual([]);
  });
  it('asks the same of an SD file, and downloads a CSV that loses nothing without a question', async () => {
    const sd = await formula('keep', 'Data.sd', SD);
    expect(await sd.ws.save(sd.tab)).toBe(true);
    expect(downloads).toEqual(['Data.sdf']);
    const plain = workspace('cancel');
    const tab = await open(plain.ws, 'Plain.csv', 'Value\n1\n', false);
    expect(await plain.ws.save(tab)).toBe(true);
    expect(plain.asked).toEqual([]);
    expect(downloads).toEqual(['Data.sdf', 'Plain.csv']);
  });
});

describe('an SD file\'s header row', () => {
  it.each<[string, (b: Workbook) => void]>([
    ['a column deleted', (b) => b.sheet.deleteCols(2, 1)],
    ['a column inserted', (b) => b.sheet.insertCols(2, 1)],
    ['a row inserted above', (b) => b.sheet.insertRows(0, 1)],
  ])('is not formatting added by hand after %s', async (_n, change) => {
    const { ws, asked } = workspace('cancel');
    const tab = await open(ws, 'Data.sdf', SD);
    tab.book!.edit('Change', () => change(tab.book!));
    expect(await ws.save(tab)).toBe(true);
    expect(asked).toEqual([]);
  });
  it('still asks about a cell made bold, or given the header\'s look, below it', async () => {
    for (const st of [{ bold: true }, { bold: true, borders: { bottom: { style: 'thin' as const } } }]) {
      const { ws, asked } = workspace('cancel');
      const tab = await open(ws, 'Data.sdf', SD);
      tab.book!.edit('Bold', () => { tab.book!.sheet.deleteCols(2, 1); tab.book!.sheet.patchStyle({ r1: 1, c1: 1, r2: 1, c2: 1 }, st); });
      expect(await ws.save(tab)).toBe(false);
      expect(asked).toEqual(['formatting']);
    }
  });
  it('asks about a CSV header given the same look by hand', async () => {
    const { ws, asked } = workspace('cancel');
    const tab = await open(ws, 'Data.csv', 'Value\n1\n');
    tab.book!.edit('Header', () => tab.book!.sheet.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { bold: true, borders: { bottom: { style: 'thin' } } }));
    expect(await ws.save(tab)).toBe(false);
    expect(asked).toEqual(['formatting']);
  });
});

describe('a workbook that was never a CSV or SD file', () => {
  const saveAs = async (answer: Answer, style: (b: Workbook) => void) => {
    const { ws, asked } = workspace(answer);
    const book = bookFromText('Value\n1\n', 'Book');
    const tab = await open(ws, 'Start.csv', 'x\n');
    tab.book = book;
    tab.name = 'Book.xlsx';
    book.edit('Format', () => style(book));
    const write = (n: string) => (ws as unknown as { writeTo(t: unknown, r: unknown, n: string): Promise<boolean> }).writeTo(tab, { kind: 'path', path: `/data/${n}` }, n);
    return { ws, asked, tab, write };
  };
  it('is asked about its bold and fills when saved as CSV, then only about what is added', async () => {
    const { ws, asked, tab, write } = await saveAs('keep', (b) => b.sheet.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { bold: true, fill: '#ffff00' }));
    expect(await write('Book.csv')).toBe(true);
    expect(asked).toEqual(['formatting']);
    expect(await ws.save(tab)).toBe(true);
    expect(asked).toEqual(['formatting']);
    tab.book!.edit('More', () => tab.book!.sheet.patchStyle({ r1: 1, c1: 0, r2: 1, c2: 0 }, { bold: true, fill: '#ffff00' }));
    expect(await ws.save(tab)).toBe(true);
    expect(asked).toEqual(['formatting', 'formatting']);
  });
  it('is not asked about number formats alone', async () => {
    const { asked, write } = await saveAs('cancel', (b) => b.sheet.patchStyle({ r1: 1, c1: 0, r2: 1, c2: 0 }, { numFmt: '0.00' }));
    expect(await write('Book.csv')).toBe(true);
    expect(asked).toEqual([]);
  });
});

describe('a CSV or SD tab recovered from its workbook copy', () => {
  const recovered = async (name: string, text: string, change: (b: Workbook) => void) => {
    const first = workspace();
    const tab = await open(first.ws, name, text);
    tab.book!.edit('Change', () => change(tab.book!));
    const copy = await writeSheetFile(tab.book!, 'copy.xlsx', DEPS);
    const { ws, asked } = workspace('cancel');
    const t = await ws.openAs(copy as Uint8Array, 'copy.xlsx', { name, ref: { kind: 'path', path: `/data/${name}` }, dirty: true, stamp: null });
    return { ws, asked, t: t! };
  };
  it('asks about the formatting added before the crash', async () => {
    const { ws, asked, t } = await recovered('Data.csv', 'Value\n1\n', (b) => b.sheet.patchStyle({ r1: 1, c1: 0, r2: 1, c2: 0 }, { bold: true }));
    expect(await ws.save(t)).toBe(false);
    expect(asked).toEqual(['formatting']);
  });
  it.each([['Data.csv', 'Value,When\n1,2024-01-05\n12%,x\n'], ['Data.sdf', SD]])('saves %s with none added without asking', async (name, text) => {
    const { ws, asked, t } = await recovered(name, text, (b) => b.sheet.setInput(4, 1, 'more'));
    expect(asked).toEqual([]);
    expect(await ws.save(t)).toBe(true);
    expect(asked).toEqual([]);
  });
});
