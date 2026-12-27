// @vitest-environment jsdom
// Bookmarks listed once, the order of an index's pages for text boxes, and pictures in styles made gray for print. No chemistry values.
import { describe, expect, it } from 'vitest';
import { newDocument, objectRun, type DocText } from '../src/document/document';
import { bookmarkInner, bookmarksOf } from '../src/document/bookmarks';
import { indexItems } from '../src/document/index-toa';
import { innerPageKey, pageOfPlace, type InnerPlace } from '../src/document/inner-objects';
import { DocFile } from '../src/document/doc-file';
import { writeDocx } from '../src/io/docx-write';
import { strFromU8, unzipSync } from 'fflate';
import { graySvgUrl } from '../src/ui/print-pictures';

const doc = (t: Partial<DocText>): DocText => ({ ...newDocument(), ...t }) as DocText;
const xe = { xe: [{ main: 'Alkene' }] };
const box = { kind: 'textbox', w: 100, h: 40, runs: [{ text: 'Box' }], paras: [xe], float: { wrap: 'square', x: 0, y: 0 } };

it('a bookmark on two places, as after a paste of cells is accepted and their cut rejected, is listed once, where its link goes', () => {
  const table = () => ({ kind: 'table', table: { cols: [100], head: 0, rows: [[{ runs: [{ text: 'One' }], paras: [{ marks: ['Here'] }] }]] } });
  const t = doc({ runs: [objectRun(1, {}), { text: '\n' }, objectRun(2, {}), { text: '\nEnd' }], paras: [{}, {}, {}], objects: { 1: table(), 2: table() } as never });
  expect(bookmarksOf(t).map((b) => [b.name, b.para])).toEqual([['Here', 0]]);
  expect(bookmarkInner(t, 'Here')!.id).toBe(1);
  // (one in the text itself is where a link goes, before one in a cell above it)
  const both = { ...t, paras: [{}, {}, { marks: ['Here'] }] } as DocText;
  expect(bookmarksOf(both).map((b) => [b.name, b.para])).toEqual([['Here', 2]]);
  // (names that differ in capitals stay in the list, for who looks for them as written)
  expect(bookmarksOf({ ...t, objects: {}, runs: [{ text: 'a\nb' }], paras: [{ marks: ['si_1a'] }, { marks: ['si_1A'] }] } as DocText).map((b) => b.name)).toEqual(['si_1a', 'si_1A']);
});

describe('the pages of an index entry', () => {
  type On = [label: string, sheet: number];
  const pagesOf = (paras: On[], marked: number[], boxes: [para: number, on: On][], sheets = true) => {
    const runs = paras.flatMap((_p, i) => [...(i ? [{ text: '\n' }] : []), ...boxes.flatMap(([p], k) => (p === i ? [objectRun(k + 1, {})] : [])), { text: `Line ${i}` }]);
    const t = doc({ runs, paras: paras.map((_p, i) => (marked.includes(i) ? xe : {})), objects: Object.fromEntries(boxes.map((_b, k) => [k + 1, box])) as never });
    const on = <T,>(k: 0 | 1) => new Map(boxes.map(([, at], i) => [innerPageKey(i + 1), at[k] as T]));
    const place = pageOfPlace(paras.map(([l]) => l), Object.assign(on<string>(0), sheets ? { sheets: { inner: on<number>(1), paras: paras.map(([, s]) => s) } } : {}));
    return indexItems(t, Object.assign((p: number, _end?: number, at?: InnerPlace) => place(p, at), { sheet: place.sheet }))[0].pages.map((p) => p.label);
  };
  it('are in order when a text box is on another page than its paragraph', () => {
    expect(pagesOf([['1', 0], ['2', 1], ['3', 2], ['4', 3]], [1, 2, 3], [[0, ['3', 2]]])).toEqual(['2', '3', '4']);
    expect(pagesOf([['1', 0], ['2', 1], ['4', 3]], [1, 2], [[0, ['3', 2]]])).toEqual(['2', '3', '4']);
    // (two boxes past the paragraphs, the first on the later page; one before its paragraph's page)
    expect(pagesOf([['1', 0], ['2', 1], ['10', 9]], [2], [[0, ['9', 8]], [1, ['7', 6]]])).toEqual(['7', '9', '10']);
    expect(pagesOf([['1', 0], ['2', 1]], [1], [[1, ['1', 0]]])).toEqual(['1', '2']);
  });
  it('are in order with Roman numbers, a prefix or numbers that start again', () => {
    expect(pagesOf([['i', 0], ['ii', 1], ['1', 3], ['2', 4]], [1, 2, 3], [[0, ['iii', 2]]])).toEqual(['ii', 'iii', '1', '2']);
    expect(pagesOf([['A-1', 0], ['A-3', 2], ['A-4', 3]], [0, 1, 2], [[0, ['A-2', 1]]])).toEqual(['A-1', 'A-2', 'A-3', 'A-4']);
    expect(pagesOf([['4', 3], ['4', 3], ['1', 5], ['2', 6], ['6', 10]], [0, 2, 3, 4], [[0, ['5', 4]]])).toEqual(['4', '5', '1', '2', '6']);
  });
  it('are in the order of the text where the pages are not known', () => {
    expect(pagesOf([['1', 0], ['2', 1]], [1], [[0, ['3', 2]]], false)).toEqual(['3', '2']);
  });
  it('are in order on screen and in a Word file, for rows of two long tables', async () => {
    const rows = (at: number) => ({ kind: 'table', table: { cols: [200], head: 0, rows: Array.from({ length: 150 }, (_x, i) => [{ runs: [{ text: `Row ${i}` }], ...(i === at ? { paras: [xe] } : {}) }]) } });
    const start = newDocument();
    const f = new DocFile(doc({
      hf: { ...start.hf, prefix: 'S' }, runs: [objectRun(3, {}), { text: '\n' }, objectRun(1, {}), { text: '\nBetween\n' }, objectRun(2, {}), { text: '\nEnd' }], paras: [{}, {}, xe, {}, xe],
      objects: { 1: rows(140), 2: rows(60), 3: { kind: 'index' } } as never,
    }));
    const lay = f.layout(), num = (p: number) => lay.pages[p].number, row = (id: number, r: number) => num(lay.tables.get(id)!.rows[r].page);
    const want = [...new Set([row(1, 140), num(lay.paraTops[2].page), row(2, 60), num(lay.paraTops[4].page)])];
    expect(want.length).toBeGreaterThan(2);
    expect(want[0]).toMatch(/^S\d/);
    expect(lay.text.lines.map((l) => l.pieces.map((g) => g.text).join('')).find((s) => s.includes('Alkene'))).toContain(want.join(', '));
    const { innerPages, paragraphPages } = await import('../src/document/doc-file');
    const xml = strFromU8(unzipSync(await writeDocx(f.t, { picture: async () => null as never, svgToPng: async () => new Uint8Array(), pages: (t: DocText) => paragraphPages.get(t), innerPages: (t: DocText) => innerPages.get(t) } as never))['word/document.xml']);
    expect(xml.replace(/<[^>]*>/g, '')).toContain(want.join(', '));
  }, 60000);
});

it('Grayscale makes pictures given by image() or by url in CSS escapes gray', async () => {
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  const gray = async (style: string) => decodeURIComponent((await graySvgUrl(`data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg"><style>.a{background:${style}}</style></svg>`)}`, async (s) => `${s}GRAY`)).split(',').slice(1).join(','));
  // (CSS Images Level 4, 2.4; escapes in a name: CSS Syntax Level 3, 4.3.7)
  expect(await gray(`image("${png}")`)).toContain(`"${png}GRAY"`);
  for (const name of ['u\\72l', '\\75 rl', 'U\\72 l', 'ur\\l', '\\u\\r\\l', '\\75\\72\\6c']) expect(await gray(`${name}("${png}")`)).toContain(`"${png}GRAY"`);
  expect(await gray(`linear-gradient(red, blue), url("${png}")`)).toContain(`), url("${png}GRAY")`);
  expect(await gray(`image(u\\72l(${png}))`)).toContain(`${png}GRAY`);
  // (a function whose name only ends so, and the word in a title)
  expect(await gray(`xu\\72l("${png}")`)).toContain('{background:xurl(');
  const titled = decodeURIComponent((await graySvgUrl(`data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg"><title>image(it's)</title><style>.a{background:url('${png}')}</style></svg>`)}`, async (s) => `${s}GRAY`)));
  expect(titled).toContain(`url('${png}GRAY')`);
  for (const style of [`${'\\72 '.repeat(200000)}(${'('.repeat(200000)}`, `${'\\aaaaaaa'.repeat(10)}!(`.repeat(2000), `${'\\1111'.repeat(16)};(`.repeat(2000)]) {
    const t0 = performance.now();
    await gray(style);
    expect(performance.now() - t0).toBeLessThan(8000);
  }
});
