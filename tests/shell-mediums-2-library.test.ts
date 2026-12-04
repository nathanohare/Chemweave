// @vitest-environment jsdom
//
// Compound Library: Add Selected and Add Numbered from File record the file the structures were read from,
// even when another tab is showing by the time their formulas and weights come back. The
// structures are written as plain SMILES; no chemistry value is checked here.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CompoundLibraryWindow, type CompoundLibraryHost, type StructureIn } from '../src/ui/compound-library';
import { emptyLibrary, type LibraryData } from '../src/library/library';
import type { Library } from '../src/library/library-store';

vi.mock('../src/render/picture', () => ({ recordPicture: () => ({}), pictureSvg: () => '<svg xmlns="http://www.w3.org/2000/svg"/>' }));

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

const MOL = 'x\n  test\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0\nM  END\n';
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

describe('Compound Library: the file a structure came from', () => {
  for (const button of ['Add Selected', 'Add Numbered from File'] as const) {
    it(`${button} records the file showing when it was pressed`, async () => {
      let data: LibraryData = emptyLibrary();
      const lib = { load: async () => {}, get now() { return data; }, onChange: () => () => {}, change: (f: (l: LibraryData) => LibraryData) => { data = f(data); }, problem: '' } as unknown as Library;
      let file = '/home/jdoe/Example Lab/first.cdxml';
      // methane, as SMILES (the structures read while the other tab comes up)
      const read = async (): Promise<StructureIn[]> => { file = '/home/jdoe/Example Lab/second.cdxml'; await tick(); return [{ molfile: MOL, smiles: 'C', formula: 'CH4', mw: 16.04, label: '1' }]; };
      const host = {
        flash: vi.fn(), selected: vi.fn(read), numbered: vi.fn(read), fromText: vi.fn(), fromMolfiles: vi.fn(),
        insert: vi.fn(() => ''), insertsInto: () => 'the drawing', picture: vi.fn(() => null), contains: vi.fn(), openFile: vi.fn(), pickSdf: vi.fn(), saveSdf: vi.fn(),
        fileName: () => file, location: vi.fn(async () => {}),
      } as unknown as CompoundLibraryHost;
      await new CompoundLibraryWindow(lib, host).open([]);
      const d = document.querySelector('dialog.compound-library')!;
      [...d.querySelectorAll('button')].find((b) => b.textContent === button)!.click();
      await tick(10);
      expect(data.compounds).toHaveLength(1);
      expect(data.compounds[0].files?.map((f) => f.path)).toEqual(['/home/jdoe/Example Lab/first.cdxml']);
    });
  }
});
