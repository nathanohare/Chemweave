// @vitest-environment jsdom
//
// Batch 1362, values dropped or changed without a word: text typed in a sheet's structure column
// (SD export), commands past the 30th added to a ribbon group, names made from long compound
// numbers in an SD file, guide spacings under half a point, a very wide picture's own proportions,
// PDF page pictures left in memory after a failure, a FASTA record of short lines, and template
// pictures of bold, dashed and crossed multiple bonds.
//
// Everything is built here; molecules are textbook ones. Functions and constants new in this
// branch are read inside the tests, so the file loads on the code before the fixes.

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

/** The stand-in PDF: its page count, and the page that can't be drawn. */
const pdf = { pages: 0, broken: 0 };
vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({
  GlobalWorkerOptions: { workerSrc: 'stand-in' },
  Util: { transform: (_a: number[], b: number[]) => b },
  getDocument: () => ({
    promise: Promise.resolve({
      numPages: pdf.pages,
      getPage: async (n: number) => ({
        getViewport: ({ scale }: { scale: number }) => ({ width: 200 * scale, height: 200 * scale, scale, transform: [1, 0, 0, 1, 0, 0] }),
        render: () => ({ promise: n === pdf.broken ? Promise.reject(new Error('bad content stream')) : Promise.resolve() }),
        getTextContent: async () => ({ items: [] }),
        cleanup: () => undefined,
      }),
    }),
    destroy: async () => undefined,
  }),
}));

let loaded!: (img: { naturalWidth: number; naturalHeight: number }) => void;
vi.mock('../src/render/images', async (orig) => ({ ...(await orig<object>()), loadImage: () => new Promise((r) => { loaded = r as typeof loaded; }) }));
vi.mock('../src/render/picture-fx', async (orig) => ({ ...(await orig<object>()), makeFxCanvas: (c: HTMLCanvasElement) => c }));

import { parseSdf, readSdf, sdfText } from '../src/io/sheet-files';
import { sdLabelAndName, type SdDetails } from '../src/ui/compound-library';
import * as library from '../src/ui/compound-library';
import { parseRibbons, readRibbons, type RibbonsPrefs } from '../src/ui/ribbon-custom';
import { RibbonLive } from '../src/ui/ribbon-live';
import { guidesText, parseGuides, type CanvasGuides } from '../src/editor/guides';
import { buildGuidesToolbox } from '../src/ui/guides-toolbox';
import { pictureFormat } from '../src/ui/picture-dialog';
import { pdfDrawings } from '../src/ui/import-structures';
import { grow, orthogonalisation, parseSymop, type Structure } from '../src/chem/crystal';
import { parsePeptide } from '../src/chem/biopolymer';
import { templateIcon } from '../src/ui/template-icons';
import type { Template } from '../src/chem/templates';

const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
dlg.showModal = function (this: HTMLDialogElement) { this.open = true; };
dlg.close = function (this: HTMLDialogElement) { this.open = false; };

const tick = () => new Promise((r) => setTimeout(r, 0));
afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });

/** Ethanol, CH3–CH2–OH, as a molfile. */
const ETHANOL = `ethanol
  test

  3  2  0  0  0  0  0  0  0  0999 V2000
    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    1.2990    0.7500    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    2.5981    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0  0  0  0
  2  3  1  0  0  0  0
M  END`;

describe('Export as SD File: text typed in the structure column', () => {
  const book = () => readSdf(`${ETHANOL}\n> <Yield>\n85\n\n$$$$\n`, 'compounds').book;
  it('is written as a data item of its record, named by the column', () => {
    const wb = book(), s = wb.sheet;
    const col = [0, 1, 2].find((c) => s.cell(1, c)?.structure)!;
    const head = s.shownText(0, col).trim();
    wb.build(() => { s.setInput(2, col, 'pending'); s.setInput(3, col, 'not made'); });
    const recs = parseSdf(sdfText(s, wb.drawingStyle));
    expect(recs.map((r) => r.data)).toEqual([[['Yield', '85']], [[head || 'Structure', 'pending']], [[head || 'Structure', 'not made']]]);
  });
  it('a note under the table, after an empty row, is no record', () => {
    const wb = book(), s = wb.sheet;
    const col = [0, 1, 2].find((c) => s.cell(1, c)?.structure)!;
    const other = [0, 1, 2].find((c) => s.shownText(0, c).trim() === 'Yield')!;
    wb.build(() => { s.setInput(3, col, 'Yields are of isolated material.'); s.setInput(4, col, 'Run at room temperature.'); });
    expect(parseSdf(sdfText(s, wb.drawingStyle)).map((r) => r.data)).toEqual([[['Yield', '85']]]);
    // (with a value beside it, it is a record wherever it is, and what is above it is in the table, not under it)
    wb.build(() => { s.setInput(6, col, 'pending'); s.setInput(6, other, '40'); });
    const recs = parseSdf(sdfText(s, wb.drawingStyle));
    expect(recs).toHaveLength(4);
    expect(recs[3].data.map(([, v]) => v).sort()).toEqual(['40', 'pending']);
  });
  it('is written also after an empty row, when a record comes after it', () => {
    const wb = book(), s = wb.sheet;
    const col = [0, 1, 2].find((c) => s.cell(1, c)?.structure)!;
    const other = [0, 1, 2].find((c) => s.shownText(0, c).trim() === 'Yield')!;
    wb.build(() => { s.setInput(3, col, 'pending'); s.setInput(4, other, '40'); s.setInput(6, col, 'Yields are of isolated material.'); });
    expect(parseSdf(sdfText(s, wb.drawingStyle)).map((r) => r.data.map(([, v]) => v))).toEqual([['85'], ['pending'], ['40']]);
  });
  it('a record with a structure gets no such item', () => {
    const wb = book();
    expect(parseSdf(sdfText(wb.sheet, wb.drawingStyle))[0].data).toEqual([['Yield', '85']]);
  });
});

describe('Growing a crystal structure: a bond exactly as long as the longest allowed', () => {
  it('is found where rounding puts the image a hair over half a cell away', () => {
    // a made-up row of chlorine atoms half a cell apart along a: 4.98 / 2 = 2.49 Å, which is twice chlorine's covalent
    // radius, 1.02 Å (Cordero et al., Dalton Trans. 2008, 2832), and the 0.45 Å allowed; the numbers are as before the fix of batch 1362
    const at = (label: string, x: number) => ({ label, element: 'Cl', frac: [x, 0.1, 0.1], u: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], anisotropic: false, occupancy: 1, part: '' });
    const s = { name: 'row', cell: [4.98, 10, 10, 90, 90, 90], symops: [parseSymop('x,y,z')], atoms: [at('Cl1', 0.033), at('Cl2', 0.533)], orth: orthogonalisation(4.98, 10, 10, 90, 90, 90) } as unknown as Structure;
    const g = grow(s);
    expect([g.atoms.length, g.bonds.length]).toEqual([10, 8]);
  });
});

describe('Customize on the ribbon: a group with many added commands', () => {
  const added = (n: number) => Array.from({ length: n }, (_, i) => `doc:made-up-${i}`);
  it('all of the 40 added to one group are there at the next start', () => {
    const p = parseRibbons(JSON.parse(JSON.stringify({ doc: { extra: { 'g:clipboard': added(40) } } })));
    expect(p.doc.extra!['g:clipboard']).toEqual(added(40));
  });
  it('a full group takes no more: the command stays in the group it was dragged from, with a message', () => {
    document.body.innerHTML = '<div id="doc-ribbon" class="ribbon"><div class="rb-tabs"><button data-doc-tab="home">Home</button></div><div class="rb-panel" data-doc-panel="home">'
      + '<div class="rb-group"><div class="rb-row"><button data-doc="paste">Paste</button></div><div class="rb-label">Clipboard</div></div>'
      + '<div class="rb-group"><div class="rb-row"><button data-doc="bold">Bold</button></div><div class="rb-label">Font</div></div></div></div>';
    let prefs: RibbonsPrefs = { doc: { extra: { 'g:clipboard': added(60) }, own: { a: { title: 'Mine', items: added(60) } } } };
    const flash = vi.fn();
    const live = new RibbonLive({
      ribbons: () => readRibbons(['doc']), get: () => prefs, set: (p: RibbonsPrefs) => { prefs = p; }, customize: () => {},
      saveText: async () => {}, openText: async () => null, flash, menus: () => [],
    } as never);
    live.start('doc');
    const move = (from: string | null, to: string) => (live as unknown as { moveItem(i: object, to: string): void }).moveItem({ key: 'doc:bold', from }, to);
    const before = structuredClone(prefs);
    for (const to of ['g:clipboard', 'own:a']) {
      move('g:font', to);
      expect(prefs, to).toEqual(before);
      expect(flash.mock.lastCall![0], to).toMatch(/full/);
    }
    // with room, it moves
    prefs = { doc: { extra: { 'g:clipboard': added(59) } } };
    move('g:font', 'g:clipboard');
    expect(prefs.doc.extra!['g:clipboard']).toEqual([...added(59), 'doc:bold']);
    // and what it now holds is all read back
    expect(parseRibbons(prefs).doc.extra!['g:clipboard']).toHaveLength(60);
    live.stop();
  });
});

describe('Compound Library: importing an SD file', () => {
  const items = (o: Record<string, string>) => (...keys: string[]) => keys.map((k) => o[k]).find(Boolean) ?? '';
  it('a long compound number that is also the record\'s title is not made its name', () => {
    expect(sdLabelAndName('EXAMPLE-000123', items({ id: 'EXAMPLE-000123' }))).toEqual({ label: 'EXAMPLE-000123', name: '' });
    // a number longer than a title line holds, cut there
    const long = `EXAMPLE-${'0'.repeat(90)}`;
    expect(sdLabelAndName(long.slice(0, 80), items({ id: long }))).toEqual({ label: long, name: '' });
  });
  it('a long title that is not the number is still the name', () => {
    expect(sdLabelAndName('acetylsalicylic acid', items({ id: '7' }))).toEqual({ label: '7', name: 'acetylsalicylic acid' });
  });
  it('the details of many records of one compound: the first number and note, each name and tag once', () => {
    const all = (library as unknown as { mergeAllDetails(l: SdDetails[]): SdDetails }).mergeAllDetails;
    const rec = (cas: string, notes: string, synonyms: string[], tags: string[]): SdDetails => ({ cas, notes, synonyms, tags });
    // ethanol, CAS 64-17-5 (NIST Chemistry WebBook)
    expect(all([rec('', ' ', ['ethanol'], ['solvent']), rec('64-17-5', 'dry', ['ethyl alcohol', 'ethanol'], []), rec('', 'wet', ['ethanol'], ['solvent', 'shelf 2'])]))
      .toEqual(rec('64-17-5', 'dry', ['ethanol', 'ethyl alcohol'], ['solvent', 'shelf 2']));
  });
});

describe('Guides toolbox: a tick spacing smaller than a file keeps', () => {
  it('is set to the smallest a file keeps, shown, and is the same when opened again', () => {
    let g: CanvasGuides | null = null;
    const body = document.createElement('div');
    document.body.append(body);
    buildGuidesToolbox(body, false, { get: () => g, set: (x) => { g = x; }, preview: (x) => { g = x; }, centre: () => ({ x: 0, y: 0 }), units: () => 'in' });
    const box = body.querySelector<HTMLInputElement>('input[aria-label="Minor tick spacing"]')!;
    box.focus();
    box.value = '0.25 pt';
    box.dispatchEvent(new Event('change', { bubbles: true }));
    const used = g as unknown as CanvasGuides;
    expect(used.minor).toBe(0.5);
    expect(box.value).not.toBe('0.25 pt');
    expect(parseGuides(JSON.parse(guidesText({ ...used, grid: true })!))!.minor).toBe(used.minor);
  });
});

describe('Format Picture: Crop to proportions ▸ the picture\'s own', () => {
  it('keeps the shape of a very wide picture', async () => {
    HTMLCanvasElement.prototype.getContext = (() => new Proxy({}, { get: () => () => undefined, set: () => true })) as never;
    const got = pictureFormat({ src: 'picture.png', w: 600, h: 20 });
    const d = document.querySelector<HTMLDialogElement>('dialog')!;
    loaded({ naturalWidth: 6000, naturalHeight: 144 });
    await tick();
    const ratio = [...d.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === 'own'))!;
    ratio.value = 'own';
    ratio.dispatchEvent(new Event('change', { bubbles: true }));
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    expect((await got)!.aspect).toBeCloseTo(6000 / 144, 9);
  });
});

describe('Import Structures from PDF: a page that fails', () => {
  it('lets go of the pictures of the pages read before it', async () => {
    pdf.pages = 2; pdf.broken = 2;
    // a page with a ring-sized square of ink on it, and pictures by number
    HTMLCanvasElement.prototype.getContext = (() => ({
      fillRect: () => undefined, drawImage: () => undefined,
      getImageData: (_x: number, _y: number, w: number, h: number) => {
        const data = new Uint8ClampedArray(w * h * 4).fill(255);
        for (let y = 100; y < 220; y++) for (let x = 100; x < 220; x++) if (x < 104 || x > 215 || y < 104 || y > 215) data.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3);
        return { width: w, height: h, data };
      },
    })) as never;
    HTMLCanvasElement.prototype.toBlob = function (ok: BlobCallback) { ok(new Blob(['jpeg'])); };
    const held = new Set<string>();
    let n = 0;
    URL.createObjectURL = () => { const u = `blob:page-${++n}`; held.add(u); return u; };
    URL.revokeObjectURL = (u) => { held.delete(u); };
    await expect(pdfDrawings(new Uint8Array([1]), async (k) => [1, k], () => {})).rejects.toThrow('bad content stream');
    expect(n).toBe(1);
    expect([...held]).toEqual([]);
  });
});

describe('Peptide from a FASTA record', () => {
  const codes = (text: string) => parsePeptide(text).residues.map((r) => r.code).join('');
  it('short lines of capitals in a record are one-letter codes, though they spell three-letter ones', () => {
    // one-letter codes: IUPAC-IUB, Eur. J. Biochem. 1984, 138, 9
    expect(codes('>made up\nALA\nGLY\n')).toBe('ALAGLY');
    expect(codes('>made up\nALA\n')).toBe('ALA');
  });
  it('the same lines with no header line, or typed Ala, are three-letter codes', () => {
    expect(codes('ALA\nGLY')).toBe('AG');
    expect(codes('>made up\nAla-Gly')).toBe('AG');
  });
});

describe('Template pictures: styled double and triple bonds', () => {
  // but-2-ene's and but-2-yne's four carbons, the multiple bond in the middle
  const four = (order: number, disp?: string): Template => ({
    id: 't', name: 'Test', group: 'own', attach: 0,
    atoms: order === 3 ? [[0, 0, 'C'], [1, 0, 'C'], [2, 0, 'C'], [3, 0, 'C']] : [[0, 0, 'C'], [0.866, 0.5, 'C'], [1.732, 0, 'C'], [2.598, 0.5, 'C']],
    bonds: [[0, 1, 1], [1, 2, order, disp], [2, 3, 1]],
  } as unknown as Template);
  /** The middle bond's lines: [width, dashed]. */
  const lines = (order: number, disp?: string) => {
    const all = [...templateIcon(four(order, disp), 60).matchAll(/<line [^>]*>/g)].map((m) => ({ w: Number(/stroke-width="([\d.]+)"/.exec(m[0])?.[1] ?? 1), dashed: m[0].includes('dasharray') }));
    return all.slice(1, -1);
  };
  it('a bold double bond is a bold line beside a plain one', () => {
    const l = lines(2, 'bold');
    expect(l).toHaveLength(2);
    expect(l[0].w).toBeGreaterThan(2);
    expect(l[1].w).toBeLessThan(2);
  });
  it('a dashed double bond is a dashed line beside a plain one', () => {
    expect(lines(2, 'dash').map((x) => x.dashed)).toEqual([true, false]);
  });
  it('a bold triple bond is three lines, the middle one bold', () => {
    const l = lines(3, 'bold');
    expect(l).toHaveLength(3);
    expect(l.filter((x) => x.w > 2)).toHaveLength(1);
  });
  it('a double bond of either geometry is two crossed lines', () => {
    const l = lines(2, 'wavy');
    expect(l).toHaveLength(2);
    expect(templateIcon(four(2, 'wavy'), 60)).not.toContain('<path');
  });
  it('plain double and triple bonds are as they were', () => {
    expect(lines(2)).toHaveLength(2);
    expect(lines(3)).toHaveLength(3);
  });
});
