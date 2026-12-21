// @vitest-environment jsdom
//
// SI Project small fixes (batch 941): what is read from files and pasted text, and what is kept.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Doc } from '../src/model';
import { writeCdxml } from '../src/io/cdxml-write';
import { cdxmlMolfile, loadCdxmlReader, readCdxml } from '../src/si/ms-read';
import { flagOwners } from '../src/chem/chiral-flag';
import * as structures from '../src/library/structures';
import { decodeText } from '../src/si/folder';
import { decode } from '../src/si/ms-reports';
import { peaks } from '../src/si/nmr';
import { emfPeaks, matchScore } from '../src/si/si-import-spectra';
import * as tableFormat from '../src/si/table-format';
import { SiPreview } from '../src/ui/si-preview';
import { editedPicture } from '../src/ui/si-crop';
import { Versions } from '../src/keep/versions';
import { memoryStore } from '../src/keep/store';
import { htmlToRich } from '../src/text/html';
import { plainText } from '../src/richtext';

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

/** Methoxymethane, CH3–OMe with its methoxy group as a label; or with an "and" stereocenter bearing it. */
function methoxy(and = false): Doc {
  const d = new Doc();
  d.edit('d', () => {
    const a = d.addAtom(100, 100, 6, and ? { enhStereo: { type: 'and', group: 1 } } : {});
    d.addBond(a.id, d.addAtom(112.5, 92.8, 6, { label: 'OMe' }).id, 1);
    if (!and) return;
    const n = d.addAtom(100, 114.4, 7), c = d.addAtom(87.5, 92.8, 6);
    d.addBond(a.id, n.id, 1, { stereo: 'wedge' } as never);
    d.addBond(a.id, c.id, 1);
  });
  return d;
}

describe('structures kept with their labels', () => {
  it('Import SI keeps a drawing’s abbreviated label, and the Manuscript Check still reads the whole molecule', async () => {
    await loadCdxmlReader();
    const cdxml = writeCdxml(methoxy(), { name: 'Test.cdxml' });
    const kept = cdxmlMolfile(cdxml)!;
    expect(kept).toMatch(/M {2}SMT +1 OMe/);
    // (an "and" center's group, as V3000 writes it: BIOVIA CTfile Formats 2020, collection block)
    expect(cdxmlMolfile(writeCdxml(methoxy(true), { name: 'Test.cdxml' }))).toMatch(/MDLV30\/STERAC1/);
    const given: string[] = [];
    await readCdxml('scheme.cdxml', enc(cdxml), async (mb) => { given.push(mb); return 'COC'; });
    // (the engine is given the atoms, as before: no label group in it)
    expect(given.length).toBe(1);
    expect(given[0]).not.toMatch(/M {2}SMT/);
  });

  it('NMR ▸ Save to Library keeps the label and the stereo group, and finds the entry by the same molfile as Add to Compound Library', () => {
    const d = methoxy(true);
    const part = { atoms: [...d.atoms.keys()], ions: [] };
    const got = structures.libraryForms(d, part);
    expect(got.molfile).toMatch(/OMe/);
    expect(got.molfile).toMatch(/MDLV30\/STERAC1/);
    expect(got.molfile).toBe(structures.saltMolfile(d, part, true, flagOwners(d)));
    expect(got.engine).toBe(structures.saltMolfile(d, part, false, flagOwners(d)));
    const main = readFileSync('src/main.ts', 'utf8');
    expect(main).toMatch(/molfile: mol\.molfile, smiles: w\.smiles/);
    expect(main).toMatch(/library: libraryForms\(doc, /);
  });
});

describe('Cyrillic text without a Unicode mark', () => {
  // "Синтез ацетона" ("synthesis of acetone") in Windows-1251 (Microsoft's code page 1251 table: А to я are C0 to FF)
  const TEXT = 'Синтез ацетона: 25 °C';
  const cp1251 = (s: string): Uint8Array => new Uint8Array([...s].map((c) => { const n = c.charCodeAt(0); return n >= 0x410 && n <= 0x44f ? n - 0x410 + 0xc0 : c === '°' ? 0xb0 : n; }));

  it('a project’s text file is read as Windows-1251; other files as before', () => {
    expect(decodeText(cp1251(TEXT))).toBe(TEXT);
    // (Western European text, and UTF-8 with a stray byte, are read as they were)
    expect(decodeText(new Uint8Array([...enc('caf'), 0xe9, ...enc(' at 25 '), 0xb0, 0x43]))).toBe('café at 25 °C');
    expect(decodeText(new Uint8Array([...enc('δ 7.26 Синтез, 25 '), 0xb0, 0x43]))).toBe('δ 7.26 Синтез, 25 °C');
  });

  it('an instrument’s report is read as Windows-1251; other reports as before', () => {
    expect(decode(cp1251(TEXT))).toBe(TEXT);
    expect(decode(new Uint8Array([...enc('25 '), 0xb0, 0x43]))).toBe('25 °C');
  });
});

describe('a minus typed as an en dash', () => {
  // (how the numbers are read is tested, not their values)
  const list = (s: string): [number, number | null][] => peaks(s).map((p) => [p.shift, p.end]);

  it('in an NMR report is a minus where a shift starts, and still a range’s dash between two shifts', () => {
    expect(list('19F NMR (376 MHz, CDCl3) δ –62.1 (s, 3F), –113.4 (m, 1F).')).toEqual([[-62.1, null], [-113.4, null]]);
    expect(list('19F NMR (376 MHz, CDCl3) δ –62.1 – –62.4 (m, 3F).')).toEqual([[-62.1, -62.4]]);
    expect(list('1H NMR (400 MHz, CDCl3) δ 7.40–7.28 (m, 5H), 7.40 – 7.28 (m, 5H), 7.40‒7.28 (m, 5H).')).toEqual([[7.4, 7.28], [7.4, 7.28], [7.4, 7.28]]);
  });

  it('in the peak labels of a spectrum’s picture is a minus, so the spectrum finds its report', () => {
    // (one EMR_EXTTEXTOUTW record a label, turned 90°: MS-EMF 2.3.5.7, as Mnova writes a peak's label)
    const labels = ['–62.1', '–113.4', '–120.5'];
    expect(emfPeaks(emf(labels))).toEqual([-62.1, -113.4, -120.5]);
    expect(matchScore([-62.1, -113.4, -120.5], '19F NMR (376 MHz, CDCl3) δ −62.1 (s, 3F), −113.4 (m, 1F), −120.5 (m, 1F).', '19F')).toBe(1);
  });
});

/** An EMF with each of `labels` as text turned 90°, side by side. */
function emf(labels: string[]): Uint8Array {
  const u32 = (...v: number[]): number[] => v.flatMap((x) => [x & 255, (x >>> 8) & 255, (x >>> 16) & 255, (x >>> 24) & 255]);
  const zeros = (n: number): number[] => new Array<number>(n).fill(0);
  const face = [...'Arial'].flatMap((c) => [c.charCodeAt(0), 0]);
  const font = [...u32(-12, 0, 900, 900, 400), ...zeros(8), ...face, ...zeros(64 - face.length)];
  const recs = [[...u32(1, 88), ...zeros(32), 32, 69, 77, 70, ...zeros(44)], [...u32(82, 12 + font.length, 1), ...font], u32(37, 12, 1)];
  labels.forEach((text, i) => {
    let raw = [...text].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8]);
    raw = [...raw, ...zeros((4 - (raw.length % 4)) % 4)];
    const body = [...zeros(16), ...u32(1), 0, 0, 128, 63, 0, 0, 128, 63, ...u32(100 + 40 * i, 200, text.length, 76, 0), ...zeros(16), ...u32(0)];
    recs.push([...u32(84, 8 + body.length + raw.length), ...body, ...raw]);
  });
  recs.push(u32(14, 20, 0, 0, 20));
  return new Uint8Array(recs.flat());
}

describe('the right edge of a centered table dragged in the Live Preview', () => {
  it('ends where the pointer let go, the table growing on both sides', () => {
    const TEXT_W = 468, xs = [0, 100, 200], left = 72 + (TEXT_W - 200) / 2;
    for (const [align, change] of [['center', 40], ['left', 20]] as const) {
      const sent: { widths: number[]; shift: { col: number; by: number } }[] = [];
      const host = document.createElement('div'), scroller = document.createElement('div');
      Object.assign(scroller, { setPointerCapture: () => {} });
      const pv = Object.assign(Object.create(SiPreview.prototype) as Record<string, unknown>, {
        host, ta: document.createElement('textarea'), tableRefs: new Map([[5, { obj: 5, folder: 's', id: 't-1' }]]), owner: 'o', colDrag: null,
        file: {
          t: { runs: [{ text: '\uFFFC', obj: 5 }], paras: [{ align }] },
          layout: () => ({ pages: [{ w: 612, top: 0, setup: { left: 72, right: 72 } }], text: { lines: [{ para: 0, pieces: [{ obj: 5 }] }] } }),
        },
        view: { scroller, zoom: 1, xOnPage: (x: number) => x, toDoc: (x: number) => ({ x, y: 0 }), toScreen: (x: number, y: number) => ({ x, y }) },
        api: { resizeColumns: (_ref: unknown, c: never) => { sent.push(c); } },
      }) as unknown as { startColDrag(b: unknown, e: unknown): void; moveColDrag(e: unknown): void; endColDrag(keep: boolean): void; colDrag: { x: number; tip: HTMLElement } };
      const at = left + 200;
      pv.startColDrag({ obj: 5, k: 2, xs, left, page: 0 }, { clientX: at, clientY: 0, pointerId: 1 });
      pv.moveColDrag({ clientX: at + 20, clientY: 0 });
      expect(pv.colDrag.x).toBe(at + 20);
      expect(pv.colDrag.tip.textContent).toBe(`${((100 + change) / tableFormat.PT_PER_CM).toFixed(2)} cm`);
      pv.endColDrag(true);
      expect(sent).toEqual([{ widths: [100, 100 + change], shift: { col: 1, by: change } }]);
      // (the new table drawn as its paragraph is aligned: its right edge is at the pointer)
      const wide = 200 + change;
      expect((align === 'center' ? 72 + (TEXT_W - wide) / 2 : left) + wide).toBe(at + 20);
    }
  });

  it('stops where the table is as wide as the text', () => {
    // 200 pt wide in 468 pt of text: 134 pt each side
    expect(tableFormat.borderDragRange([0, 100, 200], 2, 134, 468, 18, true)).toEqual({ lo: 293, hi: 468 });
    expect(tableFormat.borderDragRange([0, 100, 200], 1, 134, 468, 18, true)).toEqual(tableFormat.borderDragRange([0, 100, 200], 1, 134, 468, 18));
  });
});

describe('a figure’s cropped pictures kept in memory', () => {
  const svg = (mark: string): Uint8Array => enc(`<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><!--${mark}--><rect width="50" height="50"/></svg>`);
  const edit = (l: number) => ({ original: 'a.svg', rotate: 0 as const, flip: false, crop: { l, t: 0, r: 0, b: 0 } });

  it('are let go past the most kept also when the one just made is the oldest', async () => {
    const b = svg('evict');
    const first = editedPicture('a.svg', b, edit(0.001));
    const others = Array.from({ length: 64 }, (_, i) => editedPicture('a.svg', b, edit(0.002 + i / 1000)));
    expect(await first).not.toBeNull();
    // (65 asked for, 64 kept: the picture made is kept, and the one asked for next went at once)
    await Promise.all(others);
    expect(editedPicture('a.svg', b, edit(0.001))).toBe(first);
  });

  it('are made again when only a few bytes in the middle of the file changed', async () => {
    const pad = 'x'.repeat(60_000);
    const a = svg(`${pad}1${pad}`), c = svg(`${pad}2${pad}`);
    expect(a.length).toBe(c.length);
    const one = editedPicture('b.svg', a, edit(0.1));
    expect(editedPicture('b.svg', a.slice(), edit(0.1))).toBe(one);
    expect(editedPicture('b.svg', c, edit(0.1))).not.toBe(one);
    await one;
  });
});

describe('Version History', () => {
  it('keeps the latest of versions saved in the same moment', async () => {
    const v = new Versions(memoryStore(), () => 1_000_000);
    const opts = { keep: 2, days: 0, ext: 'cdxml' };
    for (const t of ['one', 'two', 'three', 'four']) await v.add('/files/a.cdxml', enc(t), 'saved', opts);
    const kept = await v.list('/files/a.cdxml');
    const texts = await Promise.all(kept.map(async (x) => new TextDecoder().decode((await v.read('/files/a.cdxml', x))!)));
    expect(texts).toEqual(['four', 'three']);
  });
});

describe('pasting a web page with a drawing in it', () => {
  it('leaves out the drawing’s description, metadata and definitions', () => {
    const got = htmlToRich('<p>Before</p><svg xmlns="http://www.w3.org/2000/svg"><title>T</title><desc>Made with a program</desc><metadata>rdf data</metadata><defs><style>.a{}</style><text>glyph</text></defs></svg><p>After</p>');
    const text = plainText((Array.isArray(got) ? got : (got as { runs: never }).runs) as never);
    expect(text).toContain('Before');
    expect(text).toContain('After');
    expect(text).not.toMatch(/Made with|rdf|glyph/);
  });
});
