// @vitest-environment jsdom
//
// SI Project small fixes (batch 941): what is read from files and pasted text, and what is kept.
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { Doc } from '../src/model';
import { writeCdxml } from '../src/io/cdxml-write';
import { cdxmlMolfile, loadCdxmlReader, readCdxml } from '../src/si/ms-read';
import { flagOwners } from '../src/chem/chiral-flag';
import * as structures from '../src/library/structures';
import { decodeText } from '../src/si/folder';
import { decode } from '../src/si/ms-reports';
import { impurityRowFrom, peaks } from '../src/si/nmr';
import { parseNumber } from '../src/si/checks';
import { parsePeakLists } from '../src/chem/nmr/check';
import { fileFingerprint } from '../src/render/pdf-page';
import { emfPeaks, matchScore } from '../src/si/si-import-spectra';
import * as tableFormat from '../src/si/table-format';
import { SiPreview } from '../src/ui/si-preview';
import { addFormat, blockSrc, type PreviewFormat } from '../src/si/preview-format';
import { editedPicture } from '../src/ui/si-crop';
import { Versions } from '../src/keep/versions';
import { memoryStore } from '../src/keep/store';
import { htmlToRich } from '../src/text/html';
import { plainText } from '../src/richtext';

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const tick0 = (): Promise<void> => new Promise((ok) => { setTimeout(ok, 0); });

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

  // (each byte as the browser's own decoder of that code page reads it, turned round)
  const encodeAs = (page: string): ((s: string) => Uint8Array) => {
    const back = new Map(Array.from({ length: 256 }, (_, i) => [new TextDecoder(page).decode(new Uint8Array([i])), i]));
    return (s) => new Uint8Array([...s].map((c) => back.get(c)!));
  };

  it('is still read so when two of its bytes look like a UTF-8 character by chance', () => {
    for (const t of ['Спектр ЯМР по «ГОСТ» записан', 'ВСЁ вещество', 'Образец №5 — ЯМР— спектр', 'Вода', 'ОБРАЗЕЦ', 'Масса;Интенсивность\n194,08;1000']) {
      const b = encodeAs('windows-1251')(t);
      expect(decodeText(b)).toBe(t);
      expect(decode(b)).toBe(t);
    }
  });

  it('a stray byte leaves the other letters of UTF-8 text as they are, also when there is one letter alone', () => {
    // (ș, ț, ə, ɑ and ȧ are U+01C0 to U+027F: their first bytes are È, É and Ç in Windows-1252)
    for (const t of ['Universitatea Politehnica Timișoara', 'București', 'Iași', 'Știință', 'Azərbaycan', 'ɑ-pinene', 'ȧ', 'Ǆ', 'δ 7.26', 'Größe', 'naïve 中文 😀']) {
      const b = new Uint8Array([...enc(`${t}, 25 `), 0xb0, 0x43]);
      expect(decodeText(b)).toBe(`${t}, 25 °C`);
      expect(decode(b)).toBe(`${t}, 25 °C`);
    }
  });

  it('is not seen in Western European words, however many accented letters stand together', () => {
    for (const t of ['Æøå æøå', 'ÅÄÖ', 'ÉÉÉ', 'Þýðing', 'þýðing', 'ÄÖÜäöüß', 'Größe café 25 °C', '“Café” at 25 °C', 'µL ± ‰ – …']) {
      const b = encodeAs('windows-1252')(t);
      expect(decodeText(b)).toBe(t);
      expect(decode(b)).toBe(t);
    }
  });

  it('is not seen in UTF-8 text with a stray byte, which only that byte is read from Windows-1252', () => {
    const b = new Uint8Array([...enc('Спектр образца при 25 '), 0xb0, ...enc('C, δ 7.26')]);
    expect(decodeText(b)).toBe('Спектр образца при 25 °C, δ 7.26');
    expect(decode(b)).toBe('Спектр образца при 25 °C, δ 7.26');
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

  /** Every way of writing the start of a list, the spaces before the dash, and the dash, for a negative shift. */
  const STARTS = ['19F NMR (376 MHz, CDCl3) δF', '31P NMR (162 MHz, CDCl3) δP', '11B NMR (128 MHz, CDCl3) δB', '29Si NMR (79 MHz, CDCl3) δ', '19F NMR (376 MHz, CDCl3) δ19F', '19F NMR (376 MHz, CDCl3) δ_F', '19F NMR (376 MHz, CDCl3) δ_{F}',
    '19F NMR (376 MHz, CDCl3) δ (ppm)', '19F NMR (376 MHz, CDCl3) δ ppm', '19F NMR (376 MHz, CDCl3): δ', '19F NMR (376 MHz, CDCl3)', '19F NMR (376 MHz, CDCl3):', '19F NMR (δ, ppm, 376 MHz, CDCl3)', 'δ', 'δF', 'δP', 'δSi'];
  const SPACES = ['', ' ', '  ', '     ', '\n', '\u00a0', '\u2009'];

  it('in an NMR report is one after every way a list of any nucleus starts, and between two peaks', () => {
    for (const start of STARTS) for (const sp of SPACES) for (const dash of ['–', '‒', '−', '-']) {
      const text = `${start}${sp}${dash}62.1 (s, 3F)`;
      expect([text, list(text)]).toEqual([text, [[-62.1, null]]]);
    }
    for (const mid of [',', ';', ', δF', '; δ', ' (s, 3F)', ' (s, 3F),', ' (s, 3F);', ' (s, 3F).', ' (major) and', ' (major) or', ' to', ' (s, 3F) and', ', CF3']) for (const sp of [' ', '  ', '     ', '\n']) {
      const text = `19F NMR (376 MHz, CDCl3) δ –62.1${mid}${sp}–113.4 (m, 1F)`;
      expect([text, list(text).map(([a]) => a)]).toEqual([text, [-62.1, -113.4]]);
    }
    for (const between of ['––', ' ––', '– –', ' – –', ' — –']) expect(list(`δ –62.1${between}62.4 (m)`)).toEqual([[-62.1, -62.4]]);
  });

  it('in an NMR report is one in Check NMR Data too, and a range’s dash is none in either', () => {
    // (in a proton and a carbon report both readers find the same shifts)
    const same = (text: string, want: [number, number][]): void => {
      expect([text, parsePeakLists(text)[0]?.peaks.map((p) => [p.lo, p.hi])]).toEqual([text, want]);
      expect([text, peaks(text).map((p) => [Math.min(p.shift, p.end ?? p.shift), Math.max(p.shift, p.end ?? p.shift)])]).toEqual([text, want]);
    };
    for (const [head, d] of [['1H NMR (400 MHz, CDCl3)', ' (s, 3H)'], ['13C NMR (101 MHz, CDCl3)', ' (1C)']] as const) {
      for (const delta of [' δ', d.includes('H') ? ' δH' : ' δC', ' δ (ppm)', ' δ ppm', '', ':']) for (const sp of [' ', '     ', '\n']) same(`${head}${delta}${sp}–5.3${d}, 7.2${d}`, [[-5.3, -5.3], [7.2, 7.2]]);
      for (const mid of [',', ';', d, `${d} and`, `${d}.`]) for (const sp of [' ', '    ', '\n']) same(`${head} δ 7.2${mid}${sp}–0.5${d}`.replace(/7\.2([,;])/, `7.2${d}$1`), [[7.2, 7.2], [-0.5, -0.5]]);
      for (const range of ['7.40–7.28', '7.40 –7.28', '7.40 – 7.28', '7.40– 7.28', '7.40‒7.28', '7.40\n–7.28']) same(`${head} δ ${range}${d}`, [[7.28, 7.4]]);
      // (a number alone before it: a range, as it has always been)
      same(`${head} δ 17.0 –5.3${d}`, [[5.3, 17]]);
      // (a dash typed twice after a positive shift is a slip, no minus: both shifts stay positive)
      for (const twice of ['7.40––7.28', '7.40 -–7.28', '7.40-–7.28', '7.40−–7.28', '7.40‒‒7.28', '7.40 –– 7.28']) {
        const text = `${head} δ ${twice}${d}`;
        expect([text, peaks(text).flatMap((p) => [p.shift, p.end ?? p.shift]).every((x) => x > 0), parsePeakLists(text)[0].peaks.every((p) => p.lo > 0)]).toEqual([text, true, true]);
      }
      // (a word run into a whole-number shift)
      for (const word of ['ca.', 'approx.', 'c.']) for (const [a, b] of [['128', '130'], ['7', '8'], ['7.40', '7.28']]) for (const sp of ['', ' ']) {
        const text = `${head} δ ${word}${a}${sp}–${b}${d}`;
        expect([text, peaks(text).every((p) => p.shift > 0 && (p.end ?? 1) > 0)]).toEqual([text, true]);
      }
    }
  });

  it('in an NMR report is found in linear time', () => {
    const t0 = performance.now();
    peaks(`δ ${' '.repeat(50_000)}–5.3 ${'– '.repeat(50_000)}–5.3`);
    expect(performance.now() - t0).toBeLessThan(3000);
  });

  it('in a number box is a minus at its start only', () => {
    expect(['–25.3', '‒25.3', '−25.3', '-25.3', '145,0625'].map(parseNumber)).toEqual([-25.3, -25.3, -25.3, -25.3, 145.0625]);
    expect(['120–122', '–', '––5', '5–'].map(parseNumber)).toEqual([null, null, null, null]);
  });

  it('in a shift of NMR Impurities is one with or without a digit before the point; what is no plain decimal is left out', () => {
    const shift = (t: string): number | undefined => impurityRowFrom(true, 'CDCl3', '1H', t, 'silicone')?.shift;
    for (const d of ['-', '–', '—', '−', '‒']) expect([d, shift(`${d}.5`), shift(`${d}0.05`), shift(`${d}0,05`)]).toEqual([d, -0.5, -0.05, -0.05]);
    expect(['2.17', ' 2,17 ', '+1.2', '7.'].map(shift)).toEqual([2.17, 2.17, 1.2, 7]);
    for (const t of ['0x10', '1e3', '0b11', 'Infinity', '7.40–7.28', '', '–', '.']) expect([t, shift(t)]).toEqual([t, undefined]);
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

describe('formatting saved on the words of an X-ray structure printed under its compound', () => {
  // (kept by its compound's page before the structure had a page of its own in the preview)
  const text = 'Acetone\nCrystal data\n';
  const saved = addFormat([], blockSrc('compound:c'), text, 8, 20, { color: '#ff0000' });
  const formatted = async (look: 'clear' | 'unlink', s: number, e: number, from = saved): Promise<PreviewFormat[]> => {
    let items = [...from];
    const pv = Object.assign(Object.create(SiPreview.prototype) as Record<string, unknown>, {
      file: { ed: { text } }, ta: { readOnly: false }, dirty: new Set(), fresh: new Set(), owner: 'o', spans: [],
      blocks: [{ start: 8, end: 21, node: 'section:x' }, { start: 0, end: 21, node: 'compound:c' }],
      api: { flash: () => {}, readFormats: async () => items, writeFormat: async (_f: unknown, change: (i: PreviewFormat[]) => PreviewFormat[]) => { items = change(items); } },
    });
    Object.defineProperty(pv, 'editable', { value: true });
    await (pv as unknown as { formatRanges(l: unknown[]): Promise<boolean> }).formatRanges([{ s, e, look }]);
    return items;
  };

  it('is taken off by Clear All Formatting and Remove Link, on the words selected only', async () => {
    expect(await formatted('clear', 8, 20)).toEqual([]);
    expect((await formatted('clear', 8, 15)).map((f) => f.text)).toEqual([' data']);
    expect((await formatted('clear', 0, 7)).map((f) => f.text)).toEqual(['Crystal data']);
    expect(await formatted('unlink', 8, 20, addFormat([], blockSrc('compound:c'), text, 8, 20, { link: 'https://example.org/' }))).toEqual([]);
  });
});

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
      // (in the unit Settings ▸ Units names, inches unless changed)
      expect(pv.colDrag.tip.textContent).toBe(`${((100 + change) / 72).toFixed(2)} in`);
      pv.endColDrag(true);
      expect(sent).toEqual([{ widths: [100, 100 + change], shift: { col: 1, by: change } }]);
      // (the new table drawn as its paragraph is aligned: its right edge is at the pointer)
      const wide = 200 + change;
      expect((align === 'center' ? 72 + (TEXT_W - wide) / 2 : left) + wide).toBe(at + 20);
    }
  });

  it('of a table wider than the text, which starts at the text’s left, moves with the pointer', () => {
    // (468 pt of text; where doc-layout.ts puts a centered table's right edge: its width past the text's, else half way)
    const T = 468, right = (w: number): number => Math.max(0, (T - w) / 2) + w;
    for (const w of [100, 300, 460, 468, 469, 600, 900]) for (const moved of [-350, -200, -50, -10, 10, 50, 200]) {
      const xs = [0, 40, w], change = tableFormat.borderWidthChange(moved, 2, xs, T, true);
      if (w + change > 40) expect([w, moved, right(w + change)]).toEqual([w, moved, right(w) + moved]);
      // (an inside border, or a table at the left, moves as far as the pointer)
      expect(tableFormat.borderWidthChange(moved, 1, xs, T, true)).toBe(moved);
      expect(tableFormat.borderWidthChange(moved, 2, xs, T, false)).toBe(moved);
    }
    expect(tableFormat.borderWidthChange(-50, 2, [0, 300, 600], T, true)).toBe(-50);
    // (as narrow as its last column at 18 pt: 318 pt wide, so its edge is at 393)
    expect(tableFormat.borderDragRange([0, 300, 600], 2, 0, T, 18, true)).toEqual({ lo: 393, hi: 600 });
  });

  it('is not what an inside border goes by: that one ends where the pointer let go, the table as wide as before', () => {
    const t = { rows: [['a', 'b']], widths: [100 / tableFormat.PT_PER_CM, 100 / tableFormat.PT_PER_CM] } as never;
    tableFormat.moveColumnBorder(t, [100, 100], 0, tableFormat.borderWidthChange(20, 1, [0, 100, 200], 468, true), 468);
    const [a, b] = tableFormat.columnWidthsCm(t, 2).map((w) => w! * tableFormat.PT_PER_CM);
    expect(a).toBeCloseTo(120, 0);
    expect(b).toBeCloseTo(80, 0);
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
    // (a photo that takes longer to draw than the 64 drawings asked for after it)
    let ready = (): void => {};
    const g = globalThis as { createImageBitmap?: unknown }, had = g.createImageBitmap;
    g.createImageBitmap = () => new Promise((ok) => { ready = () => ok({ width: 10, height: 10, close: () => {} }); });
    const ctx = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ setTransform: () => {}, drawImage: () => {} } as never);
    const blob = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, done) { done({ arrayBuffer: async () => new ArrayBuffer(8) } as never); });
    try {
      const b = svg('evict'), photo = new Uint8Array(20);
      const first = editedPicture('p.png', photo, edit(0.001), 100);
      const others = Array.from({ length: 64 }, (_, i) => editedPicture('a.svg', b, edit(0.002 + i / 1000)));
      await Promise.all(others);
      await tick0();
      ready();
      expect(await first).not.toBeNull();
      await tick0();
      // (65 made, 64 kept: the photo just made, and not the drawing asked for longest ago)
      expect(editedPicture('p.png', photo, edit(0.001), 100)).toBe(first);
      expect(editedPicture('a.svg', b, edit(0.002))).not.toBe(others[0]);
    } finally { g.createImageBitmap = had; ctx.mockRestore(); blob.mockRestore(); }
  });

  it('are let go only once made: one still being drawn holds nothing, and is not drawn twice', async () => {
    const b = svg('pending');
    const all = Array.from({ length: 80 }, (_, i) => editedPicture('c.svg', b, edit(0.002 + i / 1000)));
    let early = false;
    void all[0].then(() => { early = all.slice(64).every((x, i) => editedPicture('c.svg', b, edit(0.002 + (64 + i) / 1000)) === x); });
    await Promise.all(all);
    await tick0();
    expect(early).toBe(true);
    // (the last 64 are kept)
    expect(all.slice(-64).filter((x, i) => editedPicture('c.svg', b, edit(0.002 + (16 + i) / 1000)) !== x)).toEqual([]);
  });

  it('are found again without reading the same bytes through again', () => {
    const big = new Uint8Array(30_000).fill(7);
    const reads = vi.spyOn(Math, 'imul');
    try {
      fileFingerprint(big);
      const once = reads.mock.calls.length;
      expect(once).toBeGreaterThan(0);
      expect(fileFingerprint(big)).toBe(fileFingerprint(big));
      expect(reads.mock.calls.length).toBe(once);
    } finally { reads.mockRestore(); }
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
