// @vitest-environment jsdom
//
// Word, PowerPoint, RTF and old Word files, and Convert Table to Text (coordinators #2575, #2655). Every file is built here. The
// control words are those of the Rich Text Format Specification 1.9.1 (Microsoft, 2008).
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { readCml } from '../src/io/cml';
import { readDoc } from '../src/io/doc-binary';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readPptx } from '../src/io/pptx-read';
import { writePptx, type DeckData } from '../src/io/pptx-write';
import { readRtf, writeRtf } from '../src/io/rtf';
import { Deck } from '../src/deck/deck';
import { newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';
import { tableToText } from '../src/document/table-convert';
import { Doc } from '../src/model';
import { makeDoc } from './doc-binary-maker';
import type { Contents, ParaStyle, TableData, TextRun } from '../src/model';
import * as rt from '../src/richtext';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"/>';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
const deps: DocxDeps = { async picture() { return { png: PNG, svg: SVG, x: 0, y: 0, w: 80, h: 40 }; }, async svgToPng() { return PNG; } };
const doc = (runs: TextRun[], paras: ParaStyle[], objects: Record<number, unknown> = {}, more: Partial<DocText> = {}): DocText => ({ ...newDocument(), runs, paras, objects: objects as Record<number, DocObject>, ...more });
const plain = (t: { runs: TextRun[] }) => rt.plainText(t.runs);
type Kind<K> = Extract<DocObject, { kind: K }>;
const only = <K extends DocObject['kind']>(t: DocText, kind: K): Kind<K> => { const o = Object.values(t.objects).find((x) => x.kind === kind); if (!o) throw new Error(`no ${kind}`); return o as Kind<K>; };
/** A saved Word file with one of its parts changed, as another program would. */
async function reopened(t: DocText, change: (files: Record<string, Uint8Array>) => void = () => {}, more: Partial<DocxDeps> = {}) {
  const files = unzipSync(await writeDocx(t, { ...deps, ...more }, 't'));
  change(files);
  return readDocx(zipSync(files), { cml: (x: string) => readCml(x), drawingSize: () => ({ w: 80, h: 40 }) });
}
const edit = (files: Record<string, Uint8Array>, name: string, f: (s: string) => string) => { const was = strFromU8(files[name]), now = f(was); expect(now).not.toBe(was); files[name] = strToU8(now); };
const atom = (id: number, x: number, y: number, label: string | null = null, z = 6) => ({ id, x, y, z, label, charge: 0, isotope: 0, just: 'auto' });
/** Butan-2-ol's middle: a carbon with a wedge to its O. */
const chiral = (): Contents => ({
  atoms: [atom(1, 0, 0), atom(2, 14, 8), atom(3, 28, 0), atom(4, 42, 8), atom(5, 14, 24, 'OH', 8)],
  bonds: [[1, 2], [2, 3], [3, 4], [2, 5]].map(([a1, a2], i) => ({ id: 10 + i, a1, a2, order: 1, display: i === 3 ? 'wedge' : 'solid', dpos: 'auto' })), captions: [], arrows: [], shapes: [],
}) as unknown as Contents;

describe('A structure in a Word file', () => {
  it('whose SVG was changed is that picture, though its PNG is as it was', async () => {
    const t = doc([objectRun(1)], [{}], { 1: { kind: 'drawing', contents: chiral() } });
    expect(Object.values((await reopened(t)).doc.objects).map((o) => o.kind)).toEqual(['drawing']);
    const { doc: back } = await reopened(t, (files) => { const svg = Object.keys(files).find((n) => n.endsWith('.svg'))!; edit(files, svg, (s) => s.replace('/>', '><rect width="80" height="40"/></svg>')); });
    expect(Object.values(back.objects).map((o) => o.kind)).toEqual(['picture']);
  });

  it('or a picture, whose SVG is not in the file, shows its PNG', async () => {
    const t = doc([objectRun(1)], [{}], { 1: { kind: 'picture', src: `data:image/svg+xml;base64,${btoa(SVG)}`, w: 80, h: 40 } });
    const { doc: back } = await reopened(t, (files) => { const svg = Object.keys(files).find((n) => n.endsWith('.svg'))!; delete files[svg]; });
    expect(only(back, 'picture').src).toMatch(/^data:image\/png/);
  });
});

describe('A table in a Word file', () => {
  it('has the empty cells merged that Word merged', async () => {
    const c = (text: string) => ({ runs: [{ text }] });
    // (one drawn on the Canvas, which the file keeps as it was made here)
    const table = { cols: [90, 90, 90], head: 0, lines: 'grid', rows: [[c('Entry'), c(''), c('')], [c('1'), c('a'), c('b')]] } as TableData;
    const t = doc([objectRun(1), { text: '\nEnd' }], [{}, {}], { 1: { kind: 'drawing', contents: { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 1, kind: 'table', x1: 0, y1: 0, x2: 270, y2: 40, table }] } } });
    const tableOf = (x: DocText) => only(x, 'drawing').contents.shapes[0].table!;
    const { doc: back } = await reopened(t, (files) => edit(files, 'word/document.xml', (s) => {
      const cells = s.match(/<w:tc>.*?<\/w:tc>/gs)!;
      return s.replace(cells[2], () => '').replace(cells[1], () => cells[1].replace(/<w:tcW [^>]*\/>/, (w) => `${w}<w:gridSpan w:val="2"/>`));
    }));
    const { rows } = tableOf(back);
    expect(rows[0].map((x) => x.span ?? 1).slice(0, 2)).toEqual([1, 2]);
    expect(rows[1].map((x) => plain(x))).toEqual(['1', 'a', 'b']);
    expect(tableOf((await reopened(t)).doc).rows[0].some((x) => x.span)).toBe(false);
  });
});

describe('A footnote mark typed by hand in an old Word file', () => {
  const sup = [0x48, 0x2a, 1];
  it('ends where the text after it is not raised, though the note starts with that text too', () => {
    // (*Catalyst in both: only the * is raised in the text)
    const { doc: t } = readDoc(makeDoc([{ text: 'Yield*Catalyst used\r', runs: [[5, 6, sup]] }], [{ at: 5, text: 'loading', mark: '*Catalyst' }]));
    expect(plain(t)).toBe('Yield￼Catalyst used');
    const note = only(t, 'note');
    expect([note.mark, plain(note)]).toEqual(['*', 'Catalyst loading']);
  });
});

const rtf = async (s: string) => (await readRtf(Uint8Array.from(`{\\rtf1\\ansi ${s}}`, (c) => c.charCodeAt(0)))).doc;
const rtfAgain = async (t: DocText) => (await readRtf(await writeRtf(t))).doc;

describe('An RTF file', () => {
  it('has the header of a first section with no even-page one on its even pages, where a later section has one', async () => {
    const d = newDocument(), body = (text: string) => ({ runs: [{ text }] });
    const hf = (header: string, more = {}) => ({ ...structuredClone(d.hf), numbers: 'none' as const, header: [header, '', ''] as [string, string, string], ...more });
    const t = doc([{ text: 'One\nTwo' }], [{}, { section: { kind: 'nextPage', hf: hf('Second', { oddEven: true, bodies: { evenHeader: body('Even') } }) } }], {}, { hf: hf('First') } as never);
    const text = new TextDecoder('latin1').decode(await writeRtf(t));
    expect(text.slice(0, text.indexOf('One')).match(/\\header[lr]\b/g)).toEqual(['\\headerr', '\\headerl']);
    const back = await rtfAgain(t);
    expect([back.hf.header[0], !!back.hf.oddEven]).toEqual(['First', false]);
    expect(back.paras[1].section?.hf?.oddEven).toBe(true);
  });

  it('is read in Unicode where it has the words in both', async () => {
    expect(plain(await rtf('Made in {\\upr{Lodz}{\\*\\ud{\\u321?\\u243?d\\u378?}}} first\\par'))).toBe('Made in Łódź first');
    expect(plain(await rtf('{\\upr{a {\\b b}}{\\*\\ud{\\u945? {\\b \\u946?}}}} c\\par'))).toBe('α β c');
    // (a line break in the file is no character; and with nothing in Unicode after them, the words are the ANSI ones)
    expect(plain(await rtf('{\\upr{Lodz}\r\n{\r\n\\*\\ud{\\u321?\\u243?d\\u378?}}} first\\par'))).toBe('Łódź first');
    expect(plain(await rtf('{\\upr{Lodz}} first\\par'))).toBe('Lodz first');
    // (Unicode with no ANSI words before it is not taken for more text)
    expect(plain(await rtf('Lodz{\\*\\ud{\\u321?}} first\\par'))).toBe('Lodz first');
  });
});

describe('A PowerPoint file', () => {
  it('shows the PNG of a picture whose SVG is not in it', async () => {
    const d = new Doc(), blank = Deck.blank(new Doc());
    d.bulk(() => d.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 180, y2: 140, src: `data:image/svg+xml;base64,${btoa(SVG)}`, px: { w: 80, h: 40 } }));
    const files = unzipSync(await writePptx({ size: blank.size, master: blank.master, slides: [{ id: 1, layout: 'blank', doc: d, notes: '' }] } as DeckData, { picture: async () => null, svgToPng: async () => PNG }));
    delete files[Object.keys(files).find((p) => p.endsWith('.svg'))!];
    expect(readPptx(zipSync(files)).slides[0].contents.shapes[0]?.src).toBe(`data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`);
  });
});

describe('Convert Table to Text', () => {
  it('keeps the alignment of a line after a line break in the first cell', () => {
    const paras: ParaStyle[] = [{ align: 'left' }, { soft: true, align: 'right' }];
    const t = doc([objectRun(1, {})], [{}], { 1: { kind: 'table', table: { cols: [100, 100], rows: [[{ runs: [{ text: 'A\nB' }], paras }, { runs: [{ text: 'C' }] }]], head: 0, lines: 'grid' } } });
    const got = tableToText(t, 1, 'tab')!.t;
    expect(rt.plainText(got.runs).split('\n').slice(0, 2)).toEqual(['A', 'B\tC']);
    expect(got.paras[1]).toMatchObject({ soft: true, align: 'right' });
  });
});
