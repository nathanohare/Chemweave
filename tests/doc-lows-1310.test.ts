// @vitest-environment jsdom
//
// Document mode low-severity fixes (batch 1310), the parts that need no window: headers written
// to files, copied and pasted lists, references of two documents, headings and captions with a
// line break in them, and small pages. Each test fails before its fix. No chemistry value is
// checked; the references are made up.
import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readRtf, writeRtf } from '../src/io/rtf';
import { writeOdt } from '../src/io/odt';
import { tableHtml, tableTsv } from '../src/io/table-clip';
import { htmlToRich } from '../src/text/html';
import { listMarkers } from '../src/text/paragraphs';
import { combineDocuments, compareDocuments } from '../src/document/compare';
import { blankRef, type Reference } from '../src/document/references';
import { headingsOf, levelsOf } from '../src/document/navigation';
import { TOF_NAMES, tofEntries } from '../src/document/toc';
import { figures } from '../src/document/doc-file';
import { measuredCellWidths } from '../src/document/fit-columns';
import { Doc, type TableData } from '../src/model';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const deps: DocxDeps = { async picture() { return { png: PNG, w: 10, h: 10 }; }, async svgToPng() { return PNG; } };
const table = (rows: { runs: { text: string; obj?: number }[]; paras?: object[] }[][]): TableData => ({ cols: rows[0].map(() => 100), rows, head: 0 }) as never;
const doc = (t: Partial<DocText>): DocText => ({ ...newDocument(), ...t }) as DocText;

describe('a first page without its number, whose footer is a table', () => {
  // (the page number in the footer table's second cell; the number of pages in its first stays)
  const numbered = (): DocText => {
    const t = doc({
      runs: [{ text: 'Body' }], paras: [{}],
      objects: {
        1: { kind: 'field', code: 'page' }, 4: { kind: 'field', code: 'numpages' },
        5: { kind: 'table', table: table([[{ runs: [{ text: 'Kept of ' }, objectRun(4, {})] }, { runs: [{ text: 'Page ' }, objectRun(1, {})] }]]) },
      } as Record<number, DocObject>,
    });
    t.hf = { ...t.hf, onFirst: false, numbers: 'footer-center', bodies: { footer: { runs: [objectRun(5, {})] } } };
    return t;
  };
  const count = (s: string, what: string) => s.split(what).length - 1;

  it('has none in the Word file', async () => {
    const t = numbered();
    const files = unzipSync(await writeDocx(t, deps));
    const feet = Object.entries(files).filter(([k]) => /^word\/footer\d+\.xml$/.test(k)).map(([, v]) => strFromU8(v));
    expect(feet.map((x) => (x.match(/ PAGE\b/g) ?? []).length).sort()).toEqual([0, 1]);
    // (the rest of the table is there on both, its number of pages too)
    for (const x of feet) { expect(x).toContain('Kept of '); expect(x).toContain('Page '); expect(x).toContain('NUMPAGES'); }
    // (the document itself is as it was)
    expect(t.objects).toEqual(numbered().objects);
  });
  it('has none in the RTF file', async () => {
    const s = new TextDecoder().decode(await writeRtf(numbered()) as never);
    const at = s.indexOf('{\\footerf');
    const first = s.slice(at, s.indexOf('\\row', at));
    expect(first).toContain('NUMPAGES');
    expect(first).toContain('{Page }');
    expect(count(first, ' PAGE ')).toBe(0);
    expect(count(s, ' PAGE ')).toBe(1);
  });
  it('has none in the OpenDocument file', async () => {
    const s = strFromU8(unzipSync(await writeOdt(numbered()))['styles.xml']);
    const part = (tag: string) => s.slice(s.indexOf(`<style:${tag}>`), s.indexOf(`</style:${tag}>`));
    expect(count(part('footer'), '<text:page-number')).toBe(1);
    expect(part('footer-first')).toContain('Kept of ');
    expect(count(part('footer-first'), '<text:page-number')).toBe(0);
  });
  it('is found in a table inside the footer\'s table, without changing the document', async () => {
    const { tablesWithoutPageFields } = await import('../src/document/hf-bodies');
    const t = numbered();
    t.objects[6] = { kind: 'field', code: 'page' } as never;
    t.objects[7] = { kind: 'table', table: table([[{ runs: [{ text: 'Inner ' }, objectRun(6, {})] }]]) } as never;
    (t.objects[5] as { table: TableData }).table.rows[0][0].runs.push(objectRun(7, {}));
    const got = tablesWithoutPageFields(t, t.hf.bodies!.footer!);
    expect((got.objects[7] as { table: TableData }).table.rows[0][0].runs.map((r) => r.text)).toEqual(['Inner ']);
    expect((t.objects[7] as { table: TableData }).table.rows[0][0].runs).toHaveLength(2);
    // (no page number in any table: the same document)
    expect(tablesWithoutPageFields(got, got.hf.bodies!.footer!)).toBe(got);
  });
});

describe('a table copied with lists in its cells', () => {
  const listed = table([[
    { runs: [{ text: 'Reagents\nacid\nbase\nmild' }], paras: [{}, { list: 'number' }, { list: 'number' }, { list: 'bullet', level: 1 }] },
    { runs: [{ text: 'a < b' }] },
  ]]);
  it('keeps them as lists in the HTML other programs paste', () => {
    const d = new DOMParser().parseFromString(tableHtml(listed), 'text/html');
    const cell = d.querySelector('td')!;
    expect([...cell.querySelectorAll('ol > li')].filter((x) => x.parentElement!.parentElement === cell).map((x) => x.querySelector('p')!.textContent)).toEqual(['acid', 'base']);
    expect(cell.querySelector('ul > li')!.textContent).toContain('mild');
    expect(d.querySelectorAll('td')).toHaveLength(2);
    expect(d.querySelectorAll('td')[1].textContent).toBe('a < b');
  });
  it('keeps their numbers and bullets in the plain text, one cell still one cell', () => {
    const tsv = tableTsv(listed);
    expect(tsv).toContain('Reagents\n1. acid\n2. base\n');
    expect(tsv).toMatch(/\n {2}\S mild"\t/);
    expect(tsv.split('\t')).toHaveLength(2);
    // (a table without lists as before)
    expect(tableTsv(table([[{ runs: [{ text: 'A' }] }, { runs: [{ text: 'B' }] }]])).trim()).toBe('A\tB');
  });
});

describe('a pasted list numbered down (reversed)', () => {
  const marks = (html: string) => { const r = htmlToRich(html)!; return listMarkers(r.paras!); };
  it('counts down from its start, or from how many items it has', () => {
    expect(marks('<ol reversed start="3"><li>c</li><li>b</li><li>a</li></ol>')).toEqual(['3.', '2.', '1.']);
    expect(marks('<ol reversed><li>b</li><li>a</li></ol>')).toEqual(['2.', '1.']);
    // (an item with a number of its own: down from there)
    expect(marks('<ol reversed start="9"><li>x</li><li value="5">y</li><li>z</li></ol>')).toEqual(['9.', '5.', '4.']);
  });
  it('stays a list when it would count below zero or its start is not a number', () => {
    expect(marks('<ol reversed start="0"><li>b</li><li>a</li></ol>')).toHaveLength(2);
    expect(marks('<ol reversed start="x"><li>b</li><li>a</li></ol>')).toEqual(['2.', '1.']);
  });
  it('and a list right after another starts at its own number', () => {
    expect(marks('<ol start="5"><li>a</li></ol><ol><li>b</li></ol>')).toEqual(['5.', '1.']);
  });
});

const ref = (id: string, title: string, over: Partial<Reference> = {}): Reference => ({ ...blankRef('article', id), title, authors: ['Doe, Jane'], year: '2020', journal: 'J. Example', volume: '1', pages: '1-9', ...over });
const citing = (r: Reference): DocText => doc({ runs: [{ text: 'As shown' }, objectRun(1, {}), { text: ' before.' }], paras: [{}], objects: { 1: { kind: 'cite', refs: [r.id] } } as never, references: [r] });
const opts = { author: 'Researcher', date: '2026-12-21T10:00:00Z' };

describe('Review ▸ Compare and Combine with a corrected title in a reference without a DOI', () => {
  const was = citing(ref('r-1', 'An exmaple')), now = citing(ref('r-1', 'An example'));
  it('keeps one reference in Compare, and marks no change to its citation', () => {
    const { doc: d, changes } = compareDocuments(was, now, opts as never);
    expect(d.references!.map((r) => r.title)).toEqual(['An example']);
    expect(changes).toBe(0);
  });
  it('keeps one reference in Combine', () => {
    const { doc: d, changes } = combineDocuments(was, now, opts as never);
    expect(d.references).toHaveLength(1);
    expect(changes).toBe(0);
  });
  it('still keeps two papers that only share the id', () => {
    const other = citing(ref('r-1', 'Another paper', { authors: ['Roe, Rich'], year: '2011' }));
    expect(compareDocuments(was, other, opts as never).doc.references).toHaveLength(2);
    // (the same author and year, but another journal or page)
    expect(compareDocuments(was, citing(ref('r-1', 'Another paper', { pages: '50-60' })), opts as never).doc.references).toHaveLength(2);
    // (no year to go by)
    expect(compareDocuments(citing(ref('r-1', 'One', { year: '' })), citing(ref('r-1', 'Two', { year: '' })), opts as never).doc.references).toHaveLength(2);
  });
});

describe('a heading or caption with a line break (Shift+Enter) in it', () => {
  const t = doc({ runs: [{ text: 'Results and\nDiscussion\nText\nMethods' }], paras: [{ style: 'Heading1' }, { style: 'Heading1', soft: true }, {}, { style: 'Heading1' }] });
  it('is one heading in the Navigation pane', () => {
    expect(headingsOf(t).map((h) => [h.para, h.text])).toEqual([[0, 'Results and Discussion'], [3, 'Methods']]);
    expect(levelsOf(t)).toEqual([1, 0, 0, 1]);
  });
  it('is one entry in a table of figures', () => {
    const cap = doc({
      runs: [{ text: 'Figure ' }, objectRun(1, {}), { text: '. A long\ncaption\nText' }], paras: [{ style: 'Caption' }, { style: 'Caption', soft: true }, {}],
      objects: { 1: { kind: 'seq', name: 'Figure' } } as never,
    });
    expect(TOF_NAMES).toContain('Figure');
    expect(tofEntries(cap, 'Figure').map((e) => e.text)).toEqual(['Figure 1. A long caption']);
    // (captions of any kind, listed by the Caption style)
    expect(tofEntries(cap, '').map((e) => e.text)).toEqual(['Figure 1. A long caption']);
  });
});

describe('a page smaller than an inch', () => {
  it('comes back from a Word file as it was saved', async () => {
    const t = newDocument();
    t.page = { ...t.page, w: 60, h: 54, top: 3.6, bottom: 3.6, left: 3.6, right: 3.6 };
    const got = (await readDocx(await writeDocx(t, deps))).doc.page;
    expect([got.w, got.h, got.left, got.top]).toEqual([60, 54, 3.6, 3.6]);
    // (RTF keeps it too)
    expect(readRtf(await writeRtf(t)).doc.page.w).toBe(60);
  });
  it('is the usual page when it is no size at all', async () => {
    const t = newDocument();
    t.page = { ...t.page, w: 2, h: 0 };
    expect((await readDocx(await writeDocx(t, deps))).doc.page.w).toBe(612);
  });
});

describe('a table column fitted to a drawing whose picture was still loading', () => {
  it('is measured again once the picture has loaded', () => {
    const contents = new Doc().contents();
    const t = doc({ objects: { 1: { kind: 'drawing', contents } } as never });
    const tb = table([[{ runs: [objectRun(1, {}) as never] }]]);
    const real = figures.size;
    let w = 24;
    figures.size = (() => ({ w, h: 24 })) as never;
    try {
      const first = measuredCellWidths(t, [tb])[0][0][0]!.max;
      w = 150;
      (figures as unknown as { loadingSeen: boolean }).loadingSeen = true;
      expect(figures.takeLoadingSeen()).toBe(true);
      expect(measuredCellWidths(t, [tb])[0][0][0]!.max).toBeCloseTo(first + 126, 3);
    } finally { figures.size = real; }
  });
});

