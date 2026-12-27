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
import { blankRef, duplicateFinder, findDuplicate, newReferences, refsAsHere, type Reference } from '../src/document/references';
import { headingsOf } from '../src/document/navigation';
import { canFold, changeLevel, foldHeadings, hiddenParas, levelsOf, moveParas, newOutline, outlineMarks } from '../src/document/doc-views';
import { titlesKeptMessage } from '../src/document/compare-names';
import { placeRef, writeCite, type CiteLive } from '../src/document/live-cites';
import { moveHeading } from '../src/document/navigation';
import { TOF_NAMES, tofEntries } from '../src/document/toc';
import type { TableData } from '../src/model';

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
    // (with the document's font and size written out)
    expect(first).toMatch(/\{(?:\\f\d+)?(?:\\fs\d+)? ?Page \}/);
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
    const { boxesWithoutPageFields } = await import('../src/document/hf-bodies');
    const t = numbered();
    t.objects[6] = { kind: 'field', code: 'page' } as never;
    t.objects[7] = { kind: 'table', table: table([[{ runs: [{ text: 'Inner ' }, objectRun(6, {})] }]]) } as never;
    (t.objects[5] as { table: TableData }).table.rows[0][0].runs.push(objectRun(7, {}));
    const got = boxesWithoutPageFields(t, t.hf.bodies!.footer!);
    expect((got.objects[7] as { table: TableData }).table.rows[0][0].runs.map((r) => r.text)).toEqual(['Inner ']);
    expect((t.objects[7] as { table: TableData }).table.rows[0][0].runs).toHaveLength(2);
    // (no page number in any table or box: the same document)
    expect(boxesWithoutPageFields(got, got.hf.bodies!.footer!)).toBe(got);
  });
});

describe('a first page without its number, whose footer has it in a text box', () => {
  const BOX = { kind: 'textbox', w: 100, float: { wrap: 'square', side: 'left', x: 0, y: 0 } };
  const boxed = (): DocText => {
    const t = doc({
      runs: [{ text: 'Body' }], paras: [{}],
      objects: {
        1: { kind: 'field', code: 'page' }, 2: { kind: 'field', code: 'page' },
        // (a text box holding a table, its number in both)
        5: { ...BOX, runs: [{ text: 'Page ' }, objectRun(1, {}), objectRun(6, {})] },
        6: { kind: 'table', table: table([[{ runs: [{ text: 'In ' }, objectRun(2, {})] }]]) },
      } as never,
    });
    t.hf = { ...t.hf, onFirst: false, numbers: 'footer-center', bodies: { footer: { runs: [{ text: 'Kept' }, objectRun(5, {})] } } };
    return t;
  };
  it('has none in a text box, or a table inside one, for the file writers', async () => {
    const { boxesWithoutPageFields } = await import('../src/document/hf-bodies');
    const t = boxed();
    const got = boxesWithoutPageFields(t, t.hf.bodies!.footer!);
    expect((got.objects[5] as { runs: { obj?: number }[] }).runs.map((r) => r.obj)).toEqual([undefined, 6]);
    expect((got.objects[6] as { table: TableData }).table.rows[0][0].runs.map((r) => r.text)).toEqual(['In ']);
    expect(t.objects).toEqual(boxed().objects);
    // (one that holds itself ends)
    (t.objects[6] as { table: TableData }).table.rows[0][0].runs.push(objectRun(5, {}));
    expect(() => boxesWithoutPageFields(t, t.hf.bodies!.footer!)).not.toThrow();
  });
  it('has none in the Word file', async () => {
    const t = boxed();
    (t.objects[5] as { runs: unknown[] }).runs.pop();
    const files = unzipSync(await writeDocx(t, deps));
    const feet = Object.entries(files).filter(([k]) => /^word\/footer\d+\.xml$/.test(k)).map(([, v]) => strFromU8(v));
    for (const x of feet) expect(x).toContain('Page ');
    expect(feet.map((x) => / PAGE\b/.test(x)).sort()).toEqual([false, true]);
  });
  it('has none in the OpenDocument file', async () => {
    const t = boxed();
    (t.objects[5] as { runs: unknown[] }).runs.pop();
    const s = strFromU8(unzipSync(await writeOdt(t))['styles.xml']);
    const part = (tag: string) => s.slice(s.indexOf(`<style:${tag}>`), s.indexOf(`</style:${tag}>`));
    expect(part('footer')).toContain('<text:page-number');
    expect(part('footer-first')).toContain('Page');
    expect(part('footer-first')).not.toContain('<text:page-number');
  });
  it('has none in the RTF file', async () => {
    const t = boxed();
    (t.objects[5] as { runs: unknown[] }).runs.pop();
    const s = new TextDecoder().decode(await writeRtf(t) as never);
    const first = s.slice(s.indexOf('{\\footerf'));
    expect(first).toContain('Kept');
    expect(first).not.toContain(' PAGE ');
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
    const { doc: d, changes, titlesKept } = combineDocuments(was, now, opts as never);
    expect(d.references).toHaveLength(1);
    expect(changes).toBe(0);
    // (the original's, and which is said)
    expect(d.references![0].title).toBe('An exmaple');
    expect(titlesKept).toEqual(['An exmaple']);
    expect(titlesKeptMessage(titlesKept)).toContain('“An exmaple”');
    expect(titlesKeptMessage(combineDocuments(was, was, opts as never).titlesKept)).toBe('');
    expect(titlesKeptMessage(['a', 'b', 'c', 'x'.repeat(5000)]).length).toBeLessThan(200);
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

describe('which references are one work', () => {
  /** How many references Compare lists for two versions' `r-1`. */
  const joined = (a: Partial<Reference>, b: Partial<Reference>) => compareDocuments(citing(ref('r-1', 'x', a)), citing(ref('r-1', 'x', b)), opts as never).doc.references!.length;
  const bare = { journal: '', volume: '', pages: '' };
  it('never two with different DOIs, though they share an id and a title, or have none', () => {
    expect(joined({ title: 'Introduction', doi: '10.1000/a' }, { title: 'Introduction', doi: '10.1000/b' })).toBe(2);
    expect(joined({ title: '', doi: '10.1000/a' }, { title: '', doi: '10.1000/b' })).toBe(2);
    expect(joined({ title: '' }, { title: '' })).toBe(2);
  });
  it('not two papers of one author and year with little else filled in', () => {
    expect(joined({ title: 'Reactions of ethanol', ...bare }, { title: 'Reactions of methanol', ...bare })).toBe(2);
    expect(joined({ title: 'Acids', ...bare }, { title: 'A study of light', ...bare })).toBe(2);
    // (the same pages, but nothing alike in the titles, or another part)
    expect(joined({ title: 'Acids' }, { title: 'Study of light' })).toBe(2);
    expect(joined({ title: 'Solvents. Part 1' }, { title: 'Solvents. Part 2' })).toBe(2);
  });
  it('one whose title was corrected and DOI added, or only its year or DOI', () => {
    expect(joined({ title: 'An exmaple' }, { title: 'An example', doi: '10.1000/a' })).toBe(1);
    expect(joined({ title: 'An exmaple', doi: '10.1000/a' }, { title: 'An example' })).toBe(1);
    expect(joined({ title: 'An example', pages: '1–9' }, { title: 'An exmaple', pages: '1 - 9' })).toBe(1);
    expect(joined({ title: 'An example', year: '2019' }, { title: 'An example' })).toBe(1);
  });
  it('not two authors\' works with one title and year and no DOI, wherever a list looks for one it has', () => {
    const doe = ref('a', 'Introduction'), roe = ref('b', 'Introduction', { authors: ['Roe, Rich'] });
    expect(findDuplicate([doe], roe)).toBeNull();
    expect(duplicateFinder([doe])(roe)).toBe(false);
    expect(newReferences([doe], [roe, roe])).toHaveLength(1);
    // (one author written other ways, or not given)
    for (const authors of [['Jane Doe'], ['Doe J'], ['Doe J. A.'], ['Dóe, J.'], [], ['']]) {
      const same = ref('b', 'Introduction', { authors });
      expect(findDuplicate([doe], same)?.id, authors.join()).toBe('a');
      expect(duplicateFinder([doe])(same), authors.join()).toBe(true);
      expect(newReferences([doe], [same]), authors.join()).toHaveLength(0);
    }
  });
  it('and a pasted citation of one work listed twice there cites and brings it once', () => {
    const own = { objects: { 1: { kind: 'cite', refs: ['x', 'y'] } }, references: [ref('x', 'An example'), ref('y', 'An example')] };
    const got = refsAsHere(own as never, [ref('r-a', 'An example')]) as unknown as typeof own;
    expect(got.objects[1].refs).toEqual(['r-a']);
    expect(got.references.map((r) => r.id)).toEqual(['r-a']);
    // (nor when this document has neither)
    const fresh = refsAsHere(own as never, []) as unknown as typeof own;
    expect(fresh.objects[1].refs).toEqual(['x']);
    expect(fresh.references.map((r) => r.id)).toEqual(['x']);
  });
  it('and Compare marks no change to a citation when both versions list one work twice', () => {
    const twice = { ...citing(ref('r-1', 'An example')), references: [ref('r-1', 'An example'), ref('r-2', 'An example')] };
    twice.objects = { 1: { kind: 'cite', refs: ['r-2'] } } as never;
    const { doc: d, changes } = compareDocuments(twice, structuredClone(twice), opts as never);
    expect(changes).toBe(0);
    expect(d.references!.map((r) => r.id)).toEqual(['r-1', 'r-2']);
  });
});

describe('which references are one work, by their authors, places and DOIs', () => {
  const same = (a: Partial<Reference>, b: Partial<Reference>) => {
    const x = ref('a', 'Introduction', a), y = ref('b', 'Introduction', b);
    const got = [!!findDuplicate([x], y), !!findDuplicate([y], x), duplicateFinder([x])(y), !newReferences([x], [y]).length];
    expect(new Set(got).size, JSON.stringify([a, b])).toBe(1);
    return got[0];
  };
  const by = (a: string, b: string) => same({ authors: [a] }, { authors: [b] });
  it('not two people with one family name', () => {
    expect(by('Smith, Alice', 'Smith, Brian')).toBe(false);
    expect(by('Smith A', 'Brian Smith')).toBe(false);
    expect(by('Smith, J. A.', 'Smith, J. B.')).toBe(false);
    for (const [a, b] of [['Smith, Alice', 'Smith, A.'], ['Smith, A. B.', 'Smith AB'], ['Smith, Alice B.', 'A. Smith'], ['Smith', 'Smith, Brian'], ['Doe, Jean-Pierre', 'Doe J.-P.'], ['Doe, John, Jr.', 'John Doe'], ['Doe, Jr., John', 'Doe, John A.'], ['\u00c9mile Doe', 'Doe, E.']]) expect(by(a, b), `${a} / ${b}`).toBe(true);
    // (on one id too: pasted from another document, and in Compare)
    const own = { objects: { 1: { kind: 'cite', refs: ['r-1'] } }, references: [ref('r-1', 'Introduction', { authors: ['Smith, Brian'] })] };
    expect(refsAsHere(own as never, [ref('r-1', 'Introduction', { authors: ['Smith, Alice'] })]).references![0].id).not.toBe('r-1');
    // (and a citation read from a Word file)
    const list = [ref('a', 'Introduction', { authors: ['Smith, Alice'] })];
    placeRef(list, { ...ref('b', 'Introduction', { authors: ['Smith, Brian'] }), live: { app: 'zotero', id: '7' } });
    expect(list).toHaveLength(2);
  });
  it('nor one person\'s in two volumes or on other pages', () => {
    expect(same({ pages: '12\u201319' }, { pages: '300' })).toBe(false);
    expect(same({ volume: '1' }, { volume: '2' })).toBe(false);
    expect(same({ pages: '12\u201319' }, { pages: '12' })).toBe(true);
    expect(same({ pages: 'pp. 12-19', volume: '' }, { pages: '12\u201319' })).toBe(true);
    expect(same({ pages: '' }, { pages: '300' })).toBe(true);
  });
  it('one whose author\'s family name is written in capitals after the given name', () => {
    expect(by('Jane DOE', 'Doe, Jane')).toBe(true);
    expect(by('Wei LI', 'Li, Wei')).toBe(true);
    expect(by('Jane A. DOE', 'Doe J')).toBe(true);
    expect(by('Jane DOE', 'Roe, Jane')).toBe(false);
    expect(by('Jane DOE', 'Doe, Alan')).toBe(false);
  });
  it('the one with the same DOI, before one with the same id and title but no DOI', () => {
    const here = [ref('r-1', 'An example'), ref('r-2', 'An example', { doi: '10.1000/a' })];
    const own = { objects: { 1: { kind: 'cite', refs: ['r-1'] } }, references: [ref('r-1', 'An example', { doi: 'https://doi.org/10.1000/A' })] };
    expect((refsAsHere(own as never, here) as unknown as typeof own).objects[1].refs).toEqual(['r-2']);
    // (two with the DOI: the one with the id)
    const twice = [ref('r-0', 'An example', { doi: '10.1000/a' }), ref('r-1', 'An example', { doi: '10.1000/a' })];
    expect((refsAsHere(own as never, twice) as unknown as typeof own).objects[1].refs).toEqual(['r-1']);
  });
  it('found quickly for ten thousand references, all with ids taken here', () => {
    const list = (n: string) => Array.from({ length: 10_000 }, (_, i) => ref(`r-${i}`, `${n} ${i}`));
    const t = performance.now();
    const got = refsAsHere({ objects: {}, references: list('There') }, list('Here'));
    expect(got.references).toHaveLength(10_000);
    // (a fraction of a second; one by one it takes many times this)
    expect(performance.now() - t).toBeLessThan(4000);
  }, 60000);
  it('and Compare marks a citation changed to another author\'s work of the same title and year', () => {
    const both = [ref('r-1', 'Introduction'), ref('r-2', 'Introduction', { authors: ['Roe, Rich'] })];
    const cites = (id: string): DocText => ({ ...citing(both[0]), references: structuredClone(both), objects: { 1: { kind: 'cite', refs: [id] } } as never });
    expect(compareDocuments(cites('r-1'), cites('r-2'), opts as never).changes).toBe(2);
    expect(combineDocuments(cites('r-1'), cites('r-2'), opts as never).changes).toBe(2);
    expect(compareDocuments(cites('r-2'), cites('r-2'), opts as never).changes).toBe(0);
  });
  it('and Combine names a kept title once, in words that read well', () => {
    const now = { ...citing(ref('r-1', 'An example')), references: [ref('r-1', 'An example'), ref('r-2', 'An example')] };
    const was = { ...citing(ref('r-1', 'An exmaple')), references: [ref('r-1', 'An exmaple', { doi: '10.1000/a' })] };
    now.references.forEach((r) => { r.doi = '10.1000/a'; });
    const { titlesKept } = combineDocuments(was, now, opts as never);
    expect(titlesKept).toEqual(['An exmaple']);
    expect(titlesKeptMessage(titlesKept)).toContain('The original title was kept: ');
    expect(titlesKeptMessage(['a', 'b'])).toContain('The original titles were kept: ');
  });
});

describe('a citation with a page and prefix from a reference manager', () => {
  const live: CiteLive = { app: 'zotero', id: 'c1', items: { 'r-1': { locator: '42', prefix: 'see ', suffix: ', etc.', 'suppress-author': true } } };
  const there = ref('r-1', 'An example', { doi: '10.1000/a' });
  const written = (o: unknown, refs: Reference[]) => { const c = o as { refs: string[]; live: CiteLive }; return writeCite('zotero', c.refs.map((id) => refs.find((r) => r.id === id)!), c.live, '1').instr; };
  it('keeps them when pasted where the reference has another id', () => {
    const here = [ref('r-9', 'An example', { doi: '10.1000/a' })];
    const got = refsAsHere({ objects: { 1: { kind: 'cite', refs: ['r-1'], live } }, references: [there] }, here);
    const instr = written(got.objects[1], here);
    for (const x of ['"locator":"42"', '"prefix":"see "', '"suffix":", etc."', '"suppress-author":true']) expect(instr).toContain(x);
  });
  it('keeps the first\'s when two there are one here', () => {
    const items = { 'r-1': { locator: '1' }, 'r-2': { locator: '2' } };
    const got = refsAsHere({ objects: { 1: { kind: 'cite', refs: ['r-1', 'r-2'], live: { app: 'zotero', items } as never } }, references: [there, { ...there, id: 'r-2' }] }, []);
    expect((got.objects[1].live as CiteLive).items).toEqual({ 'r-1': { locator: '1' } });
  });
  it('keeps them when Combine brings it into a document with another id for the reference', () => {
    const was = { ...citing(ref('r-9', 'An example', { doi: '10.1000/a' })), runs: [{ text: 'As shown before.' }], objects: {} } as DocText;
    const now = { ...citing(there), objects: { 1: { kind: 'cite', refs: ['r-1'], live } } as never } as DocText;
    const { doc: d } = combineDocuments(was, now, opts as never);
    const cite = Object.values(d.objects).find((o) => o.kind === 'cite');
    expect(written(cite, d.references!)).toContain('"locator":"42"');
  });
});

describe('a heading with a line break in it that starts a section', () => {
  const t = doc({
    runs: [{ text: 'Text\nLong\nheading\nBody\nNext' }],
    paras: [{}, { style: 'Heading1', section: { kind: 'nextPage' } }, { style: 'Heading1', soft: true }, {}, { style: 'Heading1' }] as never,
  });
  it('is one heading in the Navigation Pane and Outline view, and moves whole', () => {
    expect(headingsOf(t).map((h) => [h.para, h.text])).toEqual([[1, 'Long heading'], [4, 'Next']]);
    expect(levelsOf(t)).toEqual([0, 1, 0, 0, 1]);
    const moved = moveHeading(t, 1, 5)!.t;
    expect(moved.runs.map((r) => r.text).join('')).toBe('Text\nNext\nLong\nheading\nBody');
  });
  it('comes back from Word and RTF files with its section and its line break', async () => {
    for (const got of [(await readDocx(await writeDocx(t, deps))).doc, readRtf(await writeRtf(t)).doc]) {
      expect(got.runs.map((r) => r.text).join('')).toBe('Text\nLong\nheading\nBody\nNext');
      expect(got.paras!.map((p) => [!!p.section, !!p.soft])).toEqual([[false, false], [true, false], [false, true], [false, false], [false, false]]);
    }
  });
});

describe('a heading or caption with a line break (Shift+Enter) in it', () => {
  const t = doc({ runs: [{ text: 'Results and\nDiscussion\nText\nMethods' }], paras: [{ style: 'Heading1' }, { style: 'Heading1', soft: true }, {}, { style: 'Heading1' }] });
  it('is one heading in the Navigation pane', () => {
    expect(headingsOf(t).map((h) => [h.para, h.text])).toEqual([[0, 'Results and Discussion'], [3, 'Methods']]);
    expect(levelsOf(t)).toEqual([1, 0, 0, 1]);
  });
  it('is one heading in Outline view: marked, folded, leveled and moved whole', () => {
    // Title / with a break (1), Text, Sub / heading (2), More, Next (1)
    const o = doc({
      runs: [{ text: 'Title\nbreak\nText\nSub\nheading\nMore\nNext\nline' }],
      paras: [{ style: 'Heading1' }, { style: 'Heading1', soft: true }, {}, { style: 'Heading2' }, { style: 'Heading2', soft: true }, {}, { style: 'Heading1' }, { style: 'Heading1', soft: true }],
    });
    const fold = (...collapsed: number[]) => ({ ...newOutline(), collapsed });
    const styles = (x: DocText) => x.paras!.map((p) => p.style ?? '');
    expect(outlineMarks(o, newOutline())).toEqual([{ para: 0, kind: 'open' }, { para: 2, kind: 'body' }, { para: 3, kind: 'open' }, { para: 5, kind: 'body' }, { para: 6, kind: 'empty' }]);
    expect([...hiddenParas(o, fold(0))]).toEqual([2, 3, 4, 5]);
    expect([...hiddenParas(o, { ...newOutline(), level: 1 })]).toEqual([2, 3, 4, 5]);
    expect([canFold(o, 0), canFold(o, 1), canFold(o, 6)]).toEqual([true, false, false]);
    expect(foldHeadings(o, newOutline(), 4, 4, true).collapsed).toEqual([3]);
    // Demote with the caret in the second line; folded, the subheading goes too
    expect(styles(changeLevel(o, newOutline(), 1, 1, 'demote'))).toEqual(['Heading2', 'Heading2', '', 'Heading2', 'Heading2', '', 'Heading1', 'Heading1']);
    expect(styles(changeLevel(o, fold(0), 0, 0, 'demote'))).toEqual(['Heading2', 'Heading2', '', 'Heading3', 'Heading3', '', 'Heading1', 'Heading1']);
    // Move Up from its second line, past a folded heading, and down past one
    const lines = (x: DocText) => x.runs.map((r) => r.text).join('').split('\n');
    const up = moveParas(o, fold(0), 7, 7, -1)!;
    expect(lines(up.t)).toEqual(['Next', 'line', 'Title', 'break', 'Text', 'Sub', 'heading', 'More']);
    expect(up.t.paras!.map((p) => !!p.soft)).toEqual([false, true, false, true, false, false, true, false]);
    expect(up.first).toBe(1);
    expect(lines(moveParas(o, newOutline(), 2, 2, -1)!.t).slice(0, 3)).toEqual(['Text', 'Title', 'break']);
    expect(lines(moveParas(o, newOutline(), 2, 2, 1)!.t).slice(2, 5)).toEqual(['Sub', 'heading', 'Text']);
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
