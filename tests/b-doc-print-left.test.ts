// @vitest-environment jsdom
//
// Bookmarks on two places in saved files and in cross-references, pages of endnotes in cells, Pure Black and White outlines, pictures inside SVGs in
// Grayscale, page counts and page breaks of sheets, words with invisible characters, and commands canceled in a table cell. No chemistry values.
import { strFromU8, unzipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/ui/ask', async (orig) => ({ ...(await orig<object>()), ask: async () => null }));

import { docMode, type } from './doc-mode-harness';
import { rig, stubBrowser } from './review-batch12-harness';
import { bookmarkInner, bookmarksOf } from '../src/document/bookmarks';
import { commentSpan } from '../src/document/comments';
import { DocFile } from '../src/document/doc-file';
import { newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';
import { fieldText, type FieldObj } from '../src/document/fields';
import { decideEverywhere, setReviewAuthor } from '../src/document/revisions';
import { readDocumentFile, writeDocumentFile } from '../src/io/doc-files';
import { Doc, type ParaStyle, type TextRun } from '../src/model';
import { recolorMarkup } from '../src/print-color';
import { recordPicture } from '../src/render/picture';
import { itemsToSvg } from '../src/render/svg';
import * as rt from '../src/richtext';
import { pageAt, paginate, type PageSetup } from '../src/sheet/page-setup';
import { wordEnd, wordStart } from '../src/text/editing';
import { wordAt } from '../src/text/layout';
import { graySvgUrl } from '../src/ui/print-pictures';

const SLOW = 60000;
type Cell = { runs: TextRun[]; paras?: ParaStyle[] };
const doc = (t: Partial<DocText>): DocText => ({ ...newDocument(), ...t }) as DocText;
const table = (...cells: Cell[]): DocObject => ({ kind: 'table', table: { cols: cells.map(() => 100), head: 0, rows: [cells] } }) as never;
const files = { picture: async () => null as never, svgToPng: async () => new Uint8Array() } as never;
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
type Priv = { startCell(id: number, r: number, c: number): boolean; stopBox(): void };

describe('a bookmark on two places', () => {
  // (as cells pasted whose cut was rejected leave it: on words that are no change)
  const t = () => doc({
    runs: [objectRun(1, {}), { text: '\nLast\n' }, objectRun(2, {})], paras: [{}, { marks: ['Here'] }, {}],
    objects: { 1: table({ runs: [{ text: 'One' }], paras: [{ marks: ['here', 'Own'] }] }, { runs: [{ text: 'Two' }], paras: [{ marks: ['Twice'] }] }), 2: table({ runs: [{ text: 'Three' }], paras: [{ marks: ['Twice'] }] }) },
    hf: { ...newDocument().hf, bodies: { header: { runs: [{ text: 'Head' }], paras: [{ marks: ['Own', 'Head'] }] } } },
  });
  const names = (name: string, bytes: Uint8Array): string[] => {
    const got = name === 'a.rtf' ? [...strFromU8(bytes).matchAll(/\\bkmkstart ([^}]*)\}/g)]
      : Object.entries(unzipSync(bytes)).filter(([f]) => f.endsWith('.xml')).flatMap(([, x]) => [...strFromU8(x).matchAll(name === 'a.docx' ? /<w:bookmarkStart [^>]*w:name="([^"]*)"/g : /<text:bookmark text:name="([^"]*)"/g)]);
    return got.map((m) => m[1].toLowerCase()).sort();
  };
  it.each(['a.docx', 'a.rtf', 'a.odt'])('is written once in %s, where a link to it goes', async (name) => {
    const was = t(), bytes = await writeDocumentFile(was, name, files);
    expect(names(name, bytes)).toEqual(['head', 'here', 'own', 'twice']);
    const back = (await readDocumentFile(bytes, name)).doc;
    const where = (x: DocText) => bookmarksOf(x).map((b) => `${b.name.toLowerCase()} ${b.para} ${bookmarkInner(x, b.name)?.cell?.c ?? '-'}`).sort();
    // (bookmarks in OpenDocument headers are not read)
    expect(where(back)).toEqual([...(name === 'a.odt' ? [] : ['head 0 -']), 'here 1 -', 'own 0 0', 'twice 0 1']);
  }, SLOW);
  it('of text moved with Track Changes stays at both until the move is decided', async () => {
    setReviewAuthor('Researcher');
    const { f, dm, ta } = await docMode({ track: true, runs: [objectRun(1, {}), { text: '\nKetone reacts with a base\nEnd' }], paras: [{}, { marks: ['Here'] }, {}], objects: { 1: table({ runs: [{ text: 'Cell' }] }) } }, { readPaste: async () => clip, flash: () => {} });
    const set: Record<string, string> = {}, e = new Event('cut', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { setData: (k: string, v: string) => { set[k] = v; }, getData: () => '', types: [], files: [] } });
    f.ed.select(2, 28);
    ta.dispatchEvent(e);
    const clip = { text: set['text/plain'], html: set['text/html'] };
    (dm as unknown as Priv).startCell(1, 0, 0);
    f.box!.ed.setCaret(0);
    await dm.paste(null);
    (dm as unknown as Priv).stopBox();
    const bytes = await writeDocumentFile(f.t, 'a.docx', files);
    expect(names('a.docx', bytes)).toEqual(['here', 'here']);
    const back = (await readDocumentFile(bytes, 'a.docx')).doc;
    for (const yes of [true, false]) expect(bookmarksOf(decideEverywhere(back, yes))).toHaveLength(1);
  }, SLOW);
});

it('a cross-reference to a bookmark in cells that were cut and pasted shows the words pasted, as a link goes there', async () => {
  setReviewAuthor('Researcher');
  let clip: { text?: string; html?: string } = {};
  const { f, dm, ta } = await docMode({ track: true, runs: [objectRun(1, {}), { text: '\nEnd\n' }], paras: [{}, {}, {}], objects: { 1: table({ runs: [{ text: 'Ketone' }], paras: [{ marks: ['Here'] }] }, { runs: [{ text: 'Base' }] }) } }, { readPaste: async () => clip, flash: () => {} });
  const p = dm as unknown as Priv & { cellRange: unknown };
  p.startCell(1, 0, 0);
  p.cellRange = { id: 1, r0: 0, c0: 0, r1: 0, c1: 1 };
  const set: Record<string, string> = {}, e = new Event('cut', { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'clipboardData', { value: { setData: (k: string, v: string) => { set[k] = v; }, getData: () => '', types: [], files: [] } });
  ta.dispatchEvent(e);
  clip = { text: set['text/plain'], html: set['text/html'] };
  p.stopBox();
  f.ed.setCaret(f.ed.text.length);
  await dm.paste(null);
  const link = bookmarkInner(f.t, 'Here')!;
  expect(link.id).not.toBe(1);
  // (typed in after the paste, so that the words of the two cells differ)
  p.startCell(link.id, 0, 0);
  f.box!.ed.setCaret(f.box!.ed.text.length);
  type(ta, 's');
  p.stopBox();
  const ref: FieldObj = { kind: 'field', code: 'ref', target: 'Here' };
  expect(fieldText(ref, f.t, 1)).toContain('Ketones');
}, SLOW);

it('a page reference to a bookmark in an endnote whose mark is in a table gives the endnote\'s page', () => {
  const f = new DocFile(doc({
    runs: [objectRun(1, {}), { text: `\n${'line\n'.repeat(150)}See ` }, objectRun(3, {})], paras: Array.from({ length: 152 }, () => ({})),
    objects: { 1: table({ runs: [{ text: 'Cell' }, objectRun(2, {})] }), 2: { kind: 'note', end: true, runs: [{ text: 'Note' }], paras: [{ marks: ['Here'] }] }, 3: { kind: 'field', code: 'pageref', target: 'Here' } } as never,
  }));
  const lay = f.layout(), note = [...lay.notes.values()].find((n) => n.id === 2)!;
  expect(note.page).toBeGreaterThan(1);
  expect(lay.text.lines.map((l) => l.pieces.map((g) => g.shown ?? g.text).join('')).at(-1)).toContain(`See ${lay.pages[note.page].number}`);
}, SLOW);

it('an index on screen follows an entry to a page with the same number in another section', () => {
  const xe: ParaStyle = { xe: [{ main: 'Alkene' }] }, start = newDocument();
  const make = (paras: ParaStyle[], text: string[]) => doc({
    runs: [objectRun(3, {}), ...text.flatMap((s): TextRun[] => [{ text: '\n' }, s === 'T' ? objectRun(1, {}) : { text: s }])], paras,
    objects: { 1: table({ runs: [{ text: 'Cell' }], paras: [xe] }), 3: { kind: 'index' } } as never,
  });
  const next = { kind: 'nextPage', page: start.page, hf: start.hf, restart: 1 } as never;
  const f = new DocFile(make([{}, {}, { ...xe, pageBreak: true }, { section: next }, {}], ['T', 'B', 'x', 'End']));
  const line = () => f.layout().text.lines.map((l) => l.pieces.map((g) => g.text).join('')).find((s) => s.includes('Alkene'));
  expect(line()).toContain('1, 2');
  const moved = make([{}, {}, { ...xe, pageBreak: true }, { section: next }, {}], ['x', 'B', 'T', 'End']);
  f.ed.update({ ...f.t, runs: moved.runs, paras: moved.paras }, 'Move');
  expect(line()).toContain('2, 1');
});

describe('Pure Black and White', () => {
  const lobe = (more: object) => {
    const d = new Doc();
    d.bulk(() => { d.addShape({ kind: 'geo', geo: 'orbLobe', x1: 30, y1: 10, x2: 60, y2: 60, filled: true, lineWidth: 0, ...more } as never); });
    const pic = recordPicture(d)!;
    return itemsToSvg(pic.items, pic.box, true);
  };
  const outlines = (svg: string) => (recolorMarkup(svg, 'bw').match(/<path[^>]*stroke="#000000"[^>]*>/g) ?? []).length;
  it.each(['linear', 'radial'])('outlines a light orbital lobe with a %s gradient once, round all of it', (kind) => {
    const g = (from: string, to: string) => ({ fill: 'gradient', fill2: to, gradAngle: 0, gradRadial: kind === 'radial', fillColor: from, color: from });
    const svg = lobe(g('#ffcc66', '#ffeecc'));
    expect(svg).toContain('data-band');
    expect(outlines(svg)).toBe(1);
    // (dark to white: the white end has none on paper)
    expect(outlines(lobe(g('#303030', '#ffffff')))).toBe(1);
    expect(outlines(lobe(g('#303030', '#101010')))).toBe(0);
    expect(outlines(lobe({ ...g('#ffcc66', '#ffeecc'), lineWidth: 1 }))).toBe(1);
    for (const mode of ['color', 'gray'] as const) expect(recolorMarkup(svg, mode)).not.toMatch(/data-|fill="none"/);
  });
  it('knows a light outline given in a style attribute', () => {
    for (const attrs of ['style="stroke:#ffffff"', 'style="fill:none; stroke : yellow !important"', 'stroke="#000000" style="stroke:#fff"']) expect(recolorMarkup(`<path d="M0 0L9 9" ${attrs}/>`, 'bw')).toContain('data-ink="line"');
    for (const attrs of ['style="stroke:#000"', 'stroke="#fff" style="stroke:#000"', 'style="stroke-width:2"']) expect(recolorMarkup(`<path d="M0 0L9 9" ${attrs}/>`, 'bw')).not.toContain('data-ink');
  });
});

describe('Grayscale, in an SVG picture', () => {
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  const gray = async (inside: string) => decodeURIComponent((await graySvgUrl(`data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:h="http://www.w3.org/1999/xhtml">${inside}</svg>`)}`, async (s) => `${s}GRAY`)).split(',').slice(1).join(','));
  it.each([
    ['after many spaces', `<image href="${' '.repeat(120)}${png}"/>`],
    ['after a space written as an entity', `<image href="&#32;${png}"/>`],
    ['in a link with another prefix', `<image xmlns:x="http://www.w3.org/1999/xlink" x:href="${png}"/>`],
    ['given by srcset', `<foreignObject><h:img srcset="${png} 1x, a.png 2x"/></foreignObject>`],
    ['a video\'s poster', `<foreignObject><h:video poster="${png}"/></foreignObject>`],
    ['an object\'s data', `<foreignObject><h:object data="${png}"/></foreignObject>`],
    ['in a style, its url with a backslash as an entity', `<g style="fill:u&#92;72l(${png})"/>`],
    ['after a comment that names image( and has an apostrophe', `<style>/* it's image( */ .a{background:url("${png}")}</style>`],
  ])('a picture %s is gray', async (_what, inside) => { expect(await gray(inside)).toContain(`${png}GRAY`); });
  it('words that look like an address stay as they are', async () => {
    const words = `<text>url("${png}") and image('${png}')</text><g aria-label="url(${png})"/>`;
    expect(await gray(`${words}<image href="${png}"/>`)).toContain(words);
  });
  it('one that is no XML is still recolored', async () => {
    const got = decodeURIComponent(await graySvgUrl(`data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"><rect fill="#ff0000"/><image href="data:,x"></svg>')}`, async (s) => s));
    expect(got).not.toContain('#ff0000');
  });
});

describe('the pages of a sheet', () => {
  beforeEach(() => stubBrowser());
  afterEach(() => { vi.restoreAllMocks(); });
  it('are counted in Page Layout view as the print area has them', () => {
    const { mode, wb } = rig(), s = wb.sheets[0], v = (mode as unknown as { view: Record<string, unknown> }).view;
    wb.edit('t', () => { for (let r = 0; r < 200; r++) s.setInput(r, 0, '1'); s.setPageSetup({ ...s.pageSetup, printArea: [{ r1: 5, c1: 0, r2: 130, c2: 0 }] } as never); s.setViewOpts({ layout: 'pageLayout' }); });
    const seen: number[][] = [];
    v.drawHeaderFooter = (...a: unknown[]) => { seen.push([a[4] as number, a[5] as number]); };
    (v.draw as () => void).call(v);
    const count = mode.printedSheet({ selection: false, ignoreArea: false, file: 'f' })!.count;
    expect(count).toBeGreaterThan(1);
    expect(seen.length).toBeGreaterThan(0);
    for (const [page, pages] of seen) { expect(pages).toBe(count); expect(page).toBeLessThanOrEqual(count); }
    // (a page in the view is the printed one that has most of it)
    const blocks = [{ rows: [[5, 47], [48, 90], [91, 130]], cols: [[0, 0]], first: 1, over: false }] as never as Parameters<typeof pageAt>[0];
    expect([[0, 42], [43, 85], [86, 128], [200, 242]].map((x) => pageAt(blocks, x as [number, number], [0, 9]))).toEqual([1, 2, 3, 0]);
  });
  it('are found at once with Fit To on a print area of every row, and are the same as without', () => {
    const sizes = { rowH: () => 20, colW: () => 64 };
    const from = performance.now();
    const all = paginate({ fit: { wide: 1, tall: 0 }, printArea: [{ r1: 0, c1: 0, r2: 1048574, c2: 60 }] } as PageSetup, sizes, null);
    expect(all.blocks[0].cols).toHaveLength(1);
    expect(all.blocks[0].rows.at(-1)![1]).toBe(1048574);
    let looked = 0;
    paginate({ fit: { wide: 1, tall: 0 }, printArea: [{ r1: 0, c1: 0, r2: 99999, c2: 60 }] } as PageSetup, { ...sizes, rowH: () => { looked++; return 20; } }, null);
    expect(looked).toBeLessThanOrEqual(100_001);
    expect(performance.now() - from).toBeLessThan(5000);
    // (rows of no height, rows taller than a page, title rows)
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < 300; k++) {
      const hs = Array.from({ length: 60 }, () => (rnd() < 0.2 ? 0 : rnd() < 0.05 ? 3000 : rnd() * 200)), ws = hs.map(() => (rnd() < 0.2 ? 0 : rnd() * 300));
      const at = { rowH: (r: number) => hs[r], colW: (c: number) => ws[c] };
      const area = () => { const r1 = Math.floor(rnd() * 30), c1 = Math.floor(rnd() * 30); return { r1, c1, r2: r1 + Math.floor(rnd() * 29), c2: c1 + Math.floor(rnd() * 29) }; };
      const ps = { printArea: [area(), area()], ...(rnd() < 0.3 ? { titleRows: [2, 3] } : {}) } as PageSetup;
      expect(paginate({ ...ps, fit: { wide: 0, tall: 0 } } as PageSetup, at, null).blocks).toEqual(paginate(ps, at, null).blocks);
    }
  });
});

it('a character that shows nothing does not end a word', () => {
  for (const mark of ['\u00ad', '\u200c', '\u200d', '\u200e', '\u2060', '\ufeff']) {
    const text = `a cyclo${mark}hexane b`, from = 2, to = 13 + mark.length;
    expect(wordAt(text, 4)).toEqual([from, to]);
    expect(wordAt(text, 11)).toEqual([from, to]);
    expect(wordStart(text, to)).toBe(from);
    expect(wordEnd(text, from)).toBe(to + 1);
    expect(commentSpan(text, 5, 5)).toEqual([from, to]);
  }
  // (a zero width space does: a line may break there)
  expect(wordAt('one\u200btwo', 1)).toEqual([0, 3]);
  expect(rt.plainText([{ text: 'x' }])).toBe('x');
});

it.each(['new-comment', 'alt-text', 'edit-equation', 'picture-format', 'edit-chart'])('%s canceled, or with nothing to work on, goes back to the table cell it was started from', async (cmd) => {
  setReviewAuthor('');
  const { dm, f, ta } = await docMode({ runs: [objectRun(1, {}), { text: '\nEnd' }], paras: [{}, {}], objects: { 1: table({ runs: [{ text: 'Ketone' }] }) } }, { flash: () => {}, askName: async () => false } as never);
  (dm as unknown as Priv).startCell(1, 0, 0);
  f.box!.ed.setCaret(6);
  dm.run(cmd);
  await settle();
  type(ta, 'z');
  expect(rt.plainText((f.t.objects[1] as { table: { rows: Cell[][] } }).table.rows[0][0].runs)).toBe('Ketonez');
}, SLOW);
