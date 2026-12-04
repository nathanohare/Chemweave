// @vitest-environment jsdom
//
// Opening and importing SD files with 3-D records (coordinators #455): a record that can't be read
// at all is counted once, as unreadable, and not also as a 3-D structure that couldn't be laid out
// flat; the Compound Library's notes are not overwritten by its own summary (nor the summary by
// them); and a big file says how far laying out its 3-D records has got. The engine is a stub
// here; the records are the test's own (ethanol's atoms and bonds, no chemistry values checked).

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../src/render/picture', () => ({ recordPicture: () => ({}), pictureSvg: () => '<svg xmlns="http://www.w3.org/2000/svg"/>' }));

import { readSheetFile, type SheetFileDeps } from '../src/io/sheet-files';
import { flattenEach, flattenNote, flattenNoteFor, flattenProgressNote } from '../src/io/molfile-3d';
import { CompoundLibraryWindow, type CompoundLibraryHost } from '../src/ui/compound-library';
import { emptyLibrary, type LibraryData } from '../src/library/library';
import type { Library } from '../src/library/library-store';

beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
});
afterEach(() => { for (const d of document.querySelectorAll('dialog')) d.remove(); });

const ethanol = (z: number) => ['', '  test', '', '  3  2  0  0  0  0  0  0  0  0999 V2000',
  `    0.0000    0.0000    ${z.toFixed(4)} C   0  0  0  0  0  0  0  0  0  0  0  0`,
  '    1.2990    0.7500    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
  '    2.5980    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0',
  '  1  2  1  0', '  2  3  1  0', 'M  END'].join('\n');
/** A record whose counts line isn't one: it can't be read (and the engine can't lay it out either). */
const BROKEN = 'broken\n  test\n\n  ?  ?\nM  END';
const sdf = (...recs: string[]) => new TextEncoder().encode(recs.map((r) => `${r}\n$$$$\n`).join(''));
const deps = (over: Partial<SheetFileDeps>): SheetFileDeps => ({ settled: async () => {}, ...over } as SheetFileDeps);
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

describe('3-D SD records when opening an SD file (coordinators #455)', () => {
  it('a readable record the engine couldn\'t lay out flat still gets the 3-D note', async () => {
    const flattenMolfile = vi.fn(async (mb: string) => ({ molblock: mb, flattened: false, failed: true }));
    const { warnings, book } = await readSheetFile(sdf(ethanol(0.8)), 'compounds.sdf', deps({ flattenMolfile }));
    expect(warnings).toEqual([flattenNote(1)]);
    expect(book.sheet.cell(1, 0)?.structure?.contents.atoms).toHaveLength(3);
  });

  it('says how far laying out the 3-D records has got', async () => {
    const progress = vi.fn();
    const flattenMolfile = vi.fn(async () => ({ molblock: ethanol(0), flattened: true, failed: false }));
    await readSheetFile(sdf(ethanol(0.8), ethanol(0), ethanol(0.9)), 'compounds.sdf', deps({ flattenMolfile, progress }));
    expect(progress.mock.calls).toEqual([[1, 2], [2, 2]]);
  });
});

describe('3-D records the engine couldn\'t lay out flat (coordinators #455)', () => {
  it('are noted only when they were then read', () => {
    const failed = { molblock: '', flattened: false, failed: true };
    expect(flattenNoteFor([failed, failed], (i) => i === 1)).toBe(flattenNote(1));
    expect(flattenNoteFor([failed], () => false)).toBe('');
  });

  it('flat records make no trip to the engine', async () => {
    const flatten = vi.fn(async (mb: string) => ({ molblock: mb, flattened: true, failed: false }));
    const out = await flattenEach([ethanol(0), ethanol(0.8)], flatten);
    expect(flatten).toHaveBeenCalledTimes(1);
    expect(out.map((f) => f.flattened)).toEqual([false, true]);
  });

  it('records already turned away make no trip to the engine and are not counted (coordinators #653)', async () => {
    const flatten = vi.fn(async (mb: string) => ({ molblock: mb, flattened: true, failed: false }));
    const progress = vi.fn();
    const out = await flattenEach([ethanol(0.8), ethanol(0.9), ethanol(0.7)], flatten, progress, (i) => i !== 1);
    expect(flatten).toHaveBeenCalledTimes(2);
    expect(progress.mock.calls).toEqual([[1, 2], [2, 2]]);
    expect(out.map((f) => f.flattened)).toEqual([true, false, true]);
  });

  it('progress is shown for 50 or more, every 25, and at the end', () => {
    expect(flattenProgressNote(25, 49)).toBeNull();
    expect(flattenProgressNote(24, 60)).toBeNull();
    expect(flattenProgressNote(25, 60)).toBe('Laying out 3-D structures: 25 of 60…');
    expect(flattenProgressNote(60, 60)).toBe('Read 60 3-D structures.');
  });
});

describe('Compound Library: Import SD File… with unreadable 3-D records (coordinators #455)', () => {
  it('keeps the 3-D note alongside the skipped records\' note', async () => {
    let data: LibraryData = emptyLibrary();
    const lib = { load: async () => {}, get now() { return data; }, onChange: () => () => {}, change: (f: (l: LibraryData) => LibraryData) => { data = f(data); }, problem: '' } as unknown as Library;
    const host = {
      flash: vi.fn(), selected: vi.fn(), numbered: vi.fn(), fromText: vi.fn(),
      // the app's host: one record is unreadable, one couldn't be laid out flat
      fromMolfiles: vi.fn(async (list: string[], notes?: string[]) => {
        if (notes) notes.push(flattenNote(1)); else host.flash(flattenNote(1), 8000);
        return list.map((mb, i) => (i === 0 ? null : { molfile: mb, smiles: 'CCO', formula: 'C2H6O', mw: 0 }));
      }),
      insert: vi.fn(() => ''), insertsInto: () => 'the drawing', picture: vi.fn(() => null), contains: vi.fn(), openFile: vi.fn(),
      pickSdf: vi.fn(async () => ({ name: 'Example Lab.sdf', text: new TextDecoder().decode(sdf(BROKEN, ethanol(0.8))) })), saveSdf: vi.fn(),
      fileName: () => '', location: vi.fn(async () => {}),
    } as unknown as CompoundLibraryHost & { flash: ReturnType<typeof vi.fn> };
    await new CompoundLibraryWindow(lib, host).open();
    const d = document.querySelector('dialog.compound-library')!;
    [...d.querySelectorAll('button')].find((x) => x.textContent === 'Import SD File…')!.click();
    for (let i = 0; i < 200 && !data.compounds.length; i++) await tick(10);
    await tick(5);
    const last = String(host.flash.mock.calls.at(-1)?.[0] ?? '');
    expect(last).toContain('Added 1 compound to your library.');
    expect(last).toContain('1 record of Example Lab.sdf couldn\'t be read');
    expect(last).toContain(flattenNote(1));
  }, 30000);
});

