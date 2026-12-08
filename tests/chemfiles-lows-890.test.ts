// @vitest-environment jsdom
//
// Batch 890: chemistry file format low-severity fixes (KET map numbers, CDXML shape glow, 3-D SD
// records, Print merges, Import Review, the crystal window, molfile notes). Each test fails on the
// code before its fix. Files are built here as text or in code; the chemistry values are textbook
// (methanol CH4O, a metal-metal quadruple bond, sodium chloride) with the source beside them.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { ACS_1996 } from '../src/style';
import { readKet, readMolfile, readScene, sceneToDoc, writeMolFile } from '../src/io/chem-formats';
import { MAP_COLOURS, mapColour } from '../src/render/atom-marks';
import { readCdxml, GEO_TAG } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { mergeDrawing } from '../src/io/ole-kept';
import { openReview, type ReviewOptions } from '../src/ui/import-review';
import { formulaOf } from '../src/ui/crystal-dialog';
import { atomsIn } from '../src/cli/ops';
import { writeBatchItem } from '../src/io/batch-convert';
import { readSdf, sdfText } from '../src/io/sheet-files';

const later = (name: string) => import(/* @vite-ignore */ '../src/' + name);

// (the drawings themselves are not what the review window tests look at; jsdom has no canvas)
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
afterEach(() => { for (const d of document.querySelectorAll('dialog')) d.remove(); vi.unstubAllGlobals(); });

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

describe('KET atom map numbers', () => {
  const ket = (mapping: number) => JSON.stringify({ root: { nodes: [{ $ref: 'mol0' }] }, mol0: { type: 'molecule', atoms: [{ label: 'C', mapping, location: [0, 0, 0] }, { label: 'C', location: [1, 0, 0] }], bonds: [{ type: 1, atoms: [0, 1] }] } });

  it.each([[-3], [1.5], [0]])('reads a mapping of %s as no map number, and mapColour never gives undefined', (n) => {
    expect(readKet(ket(n))!.mols[0].atoms[0].map).toBeUndefined();
    expect(MAP_COLOURS).toContain(mapColour(n));
  });

  it('still reads a positive whole number, and mapColour goes round the colours', () => {
    expect(readKet(ket(3))!.mols[0].atoms[0].map).toBe(3);
    const doc = sceneToDoc(readKet(ket(3))!, ACS_1996).doc;
    expect([...doc.atoms.values()][0].mapNo).toBe(3);
    expect(mapColour(1)).toBe(MAP_COLOURS[0]);
    expect(mapColour(13)).toBe(MAP_COLOURS[0]);
  });
});

describe('CDXML shape glow', () => {
  it('drops a glow whose colour is missing, so the shape draws', () => {
    const d = new Doc();
    d.style = { ...ACS_1996 };
    d.edit('s', () => { d.addShape({ kind: 'geo', geo: 'star5', x1: 0, y1: 0, x2: 50, y2: 50, glow: { color: '#ff0000', size: 4, transparency: 0.5 } } as never); });
    const text = writeCdxml(d);
    expect(text).toContain(GEO_TAG);
    // (the tag, hand-edited: the glow's colour taken out)
    const edited = text.replace('&quot;color&quot;:&quot;#ff0000&quot;,', '');
    expect(edited).not.toBe(text);
    const shape = [...readCdxml(edited).doc.shapes.values()][0];
    expect(shape.glow === undefined || typeof shape.glow.color === 'string').toBe(true);
    // and an untouched one is still read whole
    expect([...readCdxml(text).doc.shapes.values()][0].glow).toEqual({ color: '#ff0000', size: 4, transparency: 0.5 });
  });
});

describe('a 3-D SD record with a free hydrogen kept', () => {
  it('matches the free hydrogen to the record\'s free hydrogen, not to a hydrogen of an earlier CH3', () => {
    // (a methyl carbon with its three hydrogens as the record has them, and one hydrogen bonded to nothing)
    const full = new Doc();
    let free = 0, carbon = 0;
    full.edit('f', () => {
      const c = full.addAtom(0, 0, 6);
      carbon = c.id;
      for (let i = 0; i < 3; i++) { const h = full.addAtom(10 + i, 0, 1); full.addBond(c.id, h.id); }
      free = full.addAtom(50, 0, 1).id;
    });
    // (the drawing: the methyl's hydrogens dropped, the free one kept)
    const drawn = new Doc();
    drawn.edit('d', () => { drawn.addAtom(0, 0, 6); drawn.addAtom(50, 0, 1); });
    expect(atomsIn(drawn, full)).toEqual([carbon, free]);
  });
});

describe('Print merges (mergeDrawing) on a resize', () => {
  const scaled = (k: number) => (p: { x: number; y: number }) => ({ x: 100 + p.x * k, y: 50 + p.y * k });

  it('scales a one-atom pin\'s point with the picture', () => {
    const src = new Doc();
    let o = 0;
    src.edit('s', () => {
      o = src.addAtom(0, 0, 8).id;
      src.addShape({ kind: 'oval', x1: 0, y1: 0, x2: 4, y2: 4, pin: { on: 'atom', ref: [o], at: { x: 3, y: 4 }, hand: 1, was: { x: 3, y: 4 } } } as never);
    });
    const doc = new Doc();
    doc.edit('m', () => { mergeDrawing(doc, src, scaled(2)); });
    const lone = [...doc.shapes.values()][0].pin!, lone0 = [...src.shapes.values()][0].pin!;
    // (a point on a lone atom is held in points: twice the size, twice the distance)
    expect(lone0.at.x).not.toBe(0);
    expect(lone.at).toEqual({ x: 2 * lone0.at.x, y: 2 * lone0.at.y });
    expect(lone.was).toEqual({ x: 100 + 2 * lone0.was.x, y: 50 + 2 * lone0.was.y });
  });

  it('does the same for an arrow\'s pin', () => {
    const src = new Doc();
    src.edit('s', () => {
      const o = src.addAtom(0, 0, 8).id;
      src.addArrow({ tail: { x: 3, y: 4 }, head: { x: 10, y: 0 }, pin: { tail: { on: 'atom', ref: [o], at: { x: 3, y: 4 }, hand: 1, was: { x: 3, y: 4 }, len: 7 } } } as never);
    });
    const doc = new Doc();
    doc.edit('m', () => { mergeDrawing(doc, src, scaled(2)); });
    const was = [...src.arrows.values()][0].pin!.tail!, now = [...doc.arrows.values()][0].pin!.tail!;
    expect(was.at.x).not.toBe(0);
    expect(now.at).toEqual({ x: 2 * was.at.x, y: 2 * was.at.y });
    expect(now.len).toBe(14);
  });
});

// ---- Import Review ----------------------------------------------------------------------------

/** A review of one picture: a real structure (2 atoms) whose check answers as `check` says. */
function review(over: Partial<ReviewOptions> = {}) {
  const placed: unknown[][] = [];
  const o = {
    title: 'Import', note: '',
    found: [{ where: 'Page 1', pixels: { width: 1, height: 1, data: new Uint8ClampedArray(4) } }],
    read: async () => ({ kind: 'typed', smiles: 'read' }) as never,
    check: async (r: { smiles?: string }) => ({ doc: { atoms: { size: 2 } }, smiles: r.smiles ?? 'C', problems: [] }) as never,
    typed: (s: string) => ({ kind: 'typed', smiles: s }) as never,
    tickDoubtful: false, hideJunk: false,
    place: (c: unknown[]) => placed.push(c), ...over,
  } as ReviewOptions;
  return { o, placed };
}
const buttons = (d: Element) => [...d.querySelectorAll('button')];

describe('Import Review ▸ Read Doubtful Ones with AI', () => {
  it('leaves a row whose SMILES the person typed alone', async () => {
    vi.stubGlobal('ImageData', class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} });
    let aiReads = 0;
    const { o } = review({
      check: async (r) => ({ doc: { atoms: { size: 2 } }, smiles: (r as unknown as { smiles?: string }).smiles ?? 'C', problems: ['valence'] }) as never,
      alt: { name: 'Model', sends: false, read: async () => { aiReads++; return { kind: 'typed', smiles: 'ai' } as never; } },
    });
    openReview(o);
    await tick(10);
    const d = document.querySelector('dialog.import-review')!;
    const box = d.querySelector<HTMLInputElement>('.import-smiles')!;
    box.value = 'CCO';
    key(box, 'Enter');
    await tick(10);
    buttons(d).find((b) => /^Read Doubtful Ones/.test(b.textContent ?? ''))!.click();
    await tick(20);
    expect(aiReads).toBe(0);
    expect(box.value).toBe('CCO');
  });
});

describe('Import Review ▸ Place while a row is re-checked', () => {
  it('waits for the check, then places the new structure and not the previous one', async () => {
    vi.stubGlobal('ImageData', class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} });
    let finish!: () => void;
    const slow = new Promise<void>((r) => { finish = r; });
    const { o, placed } = review({
      check: async (r) => { const s = (r as unknown as { smiles?: string }).smiles ?? 'C'; if (s === 'CCO') await slow; return { doc: { atoms: { size: 2 } }, smiles: s, problems: [] } as never; },
    });
    openReview(o);
    await tick(10);
    const d = document.querySelector('dialog.import-review')!;
    const place = buttons(d).find((b) => /^Place/.test(b.textContent ?? ''))!;
    expect(place.disabled).toBe(false);
    const box = d.querySelector<HTMLInputElement>('.import-smiles')!;
    box.value = 'CCO';
    key(box, 'Enter');
    await tick(5);
    // (the check is still running: what the row holds is the previous structure)
    expect(place.disabled).toBe(true);
    place.click();
    expect(placed).toHaveLength(0);
    finish();
    await tick(10);
    expect(place.disabled).toBe(false);
    place.click();
    expect(placed).toHaveLength(1);
    expect((placed[0][0] as { checked: { smiles: string } }).checked.smiles).toBe('CCO');
  });
});

describe('Import Structures ▸ a failed reader download', () => {
  it('closes the progress window before the error window is shown', async () => {
    vi.resetModules();
    let progressOpenWhenAsked: boolean | null = null;
    const answers: string[] = [];
    vi.doMock('../src/ui/ask', () => ({
      ask: async (_t: string, _f: unknown, o: { note?: string }) => {
        answers.push(o?.note ?? '');
        if (/could not be downloaded/.test(o?.note ?? '')) progressOpenWhenAsked = !!document.querySelector('dialog.ask');
        return {};
      },
    }));
    vi.doMock('../src/recognise/reader', async (orig) => ({ ...(await orig<typeof import('../src/recognise/reader')>()), canReadHere: true, packReady: async () => false, downloadPack: async () => { throw new Error('offline'); } }));
    try {
      const { importPictures } = await import('../src/ui/import-structures');
      const host = { style: () => ACS_1996, chem: { ready: true }, ai: () => ({}), flash: () => {}, place: () => {} } as never;
      await importPictures(host, [{ where: 'p', pixels: { width: 1, height: 1, data: new Uint8ClampedArray(4) } }] as never, { title: 'T', note: '', tickDoubtful: false, photo: false });
      expect(answers.some((n) => /could not be downloaded/.test(n))).toBe(true);
      expect(progressOpenWhenAsked).toBe(false);
    } finally {
      vi.doUnmock('../src/ui/ask');
      vi.doUnmock('../src/recognise/reader');
      vi.resetModules();
    }
  });
});

describe('Crystal Structure window ▸ the formula of a disordered molecule', () => {
  // Methanol is CH4O (PubChem, methanol). Its O and the H on it are disordered over two positions
  // (disorder groups 1 and 2): the occupancies of the alternate sites of one atom add up to one
  // (CIF core dictionary, _atom_site_occupancy and _atom_site_disorder_group), so each counts once.
  it('counts the alternate positions of an atom once', () => {
    const atoms = [
      { el: 'C' }, { el: 'H' }, { el: 'H' }, { el: 'H' },
      { el: 'O', part: '1' }, { el: 'H', part: '1' }, { el: 'O', part: '2' }, { el: 'H', part: '2' },
    ];
    expect(formulaOf(atoms)).toBe('CH4O');
  });

  it('leaves a molecule with no disorder as it was', () => {
    expect(formulaOf([{ el: 'C' }, { el: 'O' }, { el: 'H' }, { el: 'H' }, { el: 'H' }, { el: 'H' }])).toBe('CH4O');
  });
});

// ---- Molfile notes -----------------------------------------------------------------------------

describe('molfile notes ▸ every path that gives molfile text', () => {
  // No CTfile bond type is a quadruple, ionic or partial bond (BIOVIA CTfile Formats, bond block: types 1 to 10),
  // so what a molfile leaves out is said. A Mo–Mo quadruple bond, sodium chloride drawn ionic and a partial bond are textbook.
  const quad = () => { const d = new Doc(); d.edit('q', () => { const a = d.addAtom(0, 0, 42), b = d.addAtom(14, 0, 42); d.addBond(a.id, b.id, 4); }); return d; };
  const salt = () => { const d = new Doc(); d.edit('s', () => { const na = d.addAtom(0, 0, 11, { charge: 1 }), cl = d.addAtom(20, 0, 17, { charge: -1 }); d.addBond(na.id, cl.id, 1, 'ionic'); }); return d; };
  const partial = () => { const d = new Doc(); d.edit('p', () => { const c = d.addAtom(0, 0, 6), cl = d.addAtom(20, 0, 17); d.addBond(c.id, cl.id, 0.5, 'dash'); }); return d; };

  it('Batch Convert gives the notes of a molfile it writes', async () => {
    const notes: string[] = [];
    await writeBatchItem({ name: 'm', doc: quad() }, 'mol', 300, false, undefined, notes);
    await writeBatchItem({ name: 's', doc: salt() }, 'mol', 300, false, undefined, notes);
    await writeBatchItem({ name: 'p', doc: partial() }, 'mol', 300, false, undefined, notes);
    expect(notes.join(' | ')).toMatch(/quadruple bonds written as single bonds/);
    expect(notes.join(' | ')).toMatch(/ionic bonds left out/);
    expect(notes.join(' | ')).toMatch(/partial bonds left out/);
  });

  it('Copy as Molfile Text and Export Molfile can word the notes of a molfile export', async () => {
    const { molfileToSave, molExportNotes } = await later('io/chem-formats');
    const ex = molfileToSave(quad(), [...quad().atoms.keys()], '', {});
    expect(molExportNotes(ex).join(' ')).toMatch(/quadruple/);
    const both = molfileToSave(salt(), [...salt().atoms.keys()], '', {});
    expect(molExportNotes(both).join(' ')).toMatch(/ionic bonds left out/);
    // (the same words Save As MOL gives)
    expect(molExportNotes(ex)).toEqual(writeMolFile(quad()).notes);
  });

  it('a sheet saved as an SD file says what its molfiles left out, once', () => {
    const rec = `ethanol\n  test\n\n  2  1  0  0  0  0  0  0  0  0999 V2000
    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    1.5000    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0
M  END`;
    const { book } = readSdf(`${rec}\n$$$$\n${rec}\n$$$$\n`, 'c');
    const s = book.sheet;
    book.build(() => { s.setStructure(1, 0, quad().contents(), undefined); s.setStructure(2, 0, quad().contents(), undefined); });
    const notes: string[] = [];
    const text = sdfText(s, book.drawingStyle, notes);
    expect(text).toContain('$$$$');
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatch(/quadruple/);
  });

  it('the command line already says them when it writes a molfile', async () => {
    const { writeDrawing } = await import('../src/cli/ops');
    const got = await writeDrawing({ name: 'm', doc: quad() } as never, 'mol');
    expect(got.notes.join(' ')).toMatch(/quadruple/);
    expect(readMolfile(got.data as string)).not.toBeNull();
    void readScene;
  });
});
