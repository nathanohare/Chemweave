// @vitest-environment jsdom
//
// Document, print and charts, small fixes: the pages of captions and index entries in long tables, whole words with an
// accent of their own, entries that say the same, cells cut with Track Changes on, the Thesaurus word, pictures in gray,
// series names, and a Word file with a password named .doc. No chemistry values.
import { describe, expect, it, vi } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { docMode } from './doc-mode-harness';
import { newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';
import { bookmarkInner, bookmarksOf } from '../src/document/bookmarks';
import { DocFile } from '../src/document/doc-file';
import { findAll } from '../src/document/find';
import { decide, decideEverywhere, noteCopied, revText } from '../src/document/revisions';
import { innerPageKey, pageOfPlace } from '../src/document/inner-objects';
import { indexItems, paragraphsWith } from '../src/document/index-toa';
import { withMarksOf } from '../src/text/paragraphs';
import { writeCfb } from '../src/io/cfb';
import { writeDocx } from '../src/io/docx';
import type { ParaStyle, TextRun } from '../src/model';
import * as rt from '../src/richtext';
import { chartData, chartFromRange } from '../src/sheet/chart';
import { Workbook } from '../src/sheet/workbook';
import { readFile } from '../src/si/ms-read';
import { readSiFile } from '../src/si/si-import-read';
import { DocProofingUI } from '../src/ui/doc-proofing-ui';
import { graySvgUrl } from '../src/ui/print-pictures';

const SLOW = 60000;
const doc = (t: Partial<DocText>): DocText => ({ ...newDocument(), ...t }) as DocText;
const xe = (main: string): ParaStyle => ({ xe: [{ main }] });
const mains = (ps: (ParaStyle | undefined)[] | undefined) => (ps ?? []).flatMap((p) => (p?.xe ?? []).map((x) => x.main));

describe('the page of what is in the last row of a long table', () => {
  const ta: ParaStyle = { xe: [{ main: 'Alkene' }], ta: [{ short: 'Example Act', long: 'Example Act of 1901', cat: 1 }] };
  const caption = (): { runs: TextRun[]; paras: ParaStyle[] } => ({ runs: [{ text: 'Figure ' }, objectRun(9, {}), { text: '. Last.' }], paras: [ta] });
  const table = (last: { runs: TextRun[]; paras?: ParaStyle[] }, rows = 120): DocObject => ({ kind: 'table', table: { cols: [200], head: 0, rows: Array.from({ length: rows }, (_x, i) => [i === rows - 1 ? last : { runs: [{ text: `Row ${i + 1}` }] }]) } }) as never;
  const file = (objects: Record<number, unknown>): DocFile => new DocFile(doc({
    runs: [objectRun(2, {}), { text: '\n' }, objectRun(3, {}), { text: '\n' }, objectRun(4, {}), { text: '\n' }, objectRun(1, {}), { text: '\n' }], paras: [{}, {}, {}, {}, {}],
    objects: { 2: { kind: 'tof', name: 'Figure' }, 3: { kind: 'index' }, 4: { kind: 'toa', cat: 1 }, 9: { kind: 'seq', name: 'Figure' }, ...objects } as never,
  }));
  const listed = (f: DocFile) => { const lay = f.layout(); return lay.text.lines.map((l) => l.pieces.map((g) => g.text).join('')).filter((s) => /Last|Alkene|Example Act of/.test(s)); };
  const rowPage = (f: DocFile) => { const lay = f.layout(); return lay.pages[lay.tables.get(1)!.rows.at(-1)!.page].number; };
  it('is that row\'s in a Table of Figures, an index and a table of authorities, on screen and in a saved Word file', async () => {
    const f = file({ 1: table(caption()) }), page = rowPage(f);
    expect(Number(page)).toBeGreaterThan(2);
    const lines = listed(f);
    expect(lines).toHaveLength(3);
    for (const s of lines) expect(s.endsWith(page)).toBe(true);
    const lay = f.layout(), { innerPages, paragraphPages } = await import('../src/document/doc-file');
    const pages = paragraphPages.get(f.t) ?? lay.paraTops.map((p) => lay.pages[p.page].number), inner = innerPages.get(f.t)!;
    const xml = strFromU8(unzipSync(await writeDocx(f.t, { picture: async () => null as never, svgToPng: async () => new Uint8Array(), pages: () => pages, innerPages: () => inner } as never))['word/document.xml']);
    for (const field of ['TOC \\h', 'INDEX', 'TOA']) { const from = xml.indexOf(field); expect(xml.slice(from, xml.indexOf('fldCharType="end"', from))).toContain(`${page}</w:t>`); }
  }, SLOW);
  it('is that row\'s for a table inside its cell too, also for a link', () => {
    const f = file({ 1: table({ runs: [objectRun(5, {})] }), 5: { kind: 'table', table: { cols: [100], head: 0, rows: [[{ ...caption(), paras: [{ ...ta, marks: ['Here'] }] }]] } } }), page = rowPage(f);
    for (const s of listed(f)) expect(s.endsWith(page)).toBe(true);
    expect(bookmarkInner(f.t, 'Here')).toMatchObject({ id: 5, outer: { id: 1, cell: { r: 119, c: 0 } } });
  }, SLOW);
});

describe('pages in lists', () => {
  const cellTable = (rows: { runs: TextRun[]; paras?: ParaStyle[] }[]): DocObject => ({ kind: 'table', table: { cols: [100], head: 0, rows: rows.map((c) => [c]) } }) as never;
  it('are in the order of a table\'s rows, with a table inside one of them', () => {
    const t = doc({ runs: [objectRun(1, {}), { text: '\n' }], paras: [{}, {}], objects: { 1: cellTable([{ runs: [objectRun(2, {})] }, { runs: [{ text: 'B' }], paras: [xe('Alkene')] }]), 2: cellTable([{ runs: [{ text: 'A' }], paras: [xe('Alkene')] }]) } });
    const inner = new Map([[innerPageKey(1, 0), '1'], [innerPageKey(1, 1), '3']]);
    expect(indexItems(t, (p, _end, at) => pageOfPlace(['1', '3'], inner)(p, at))[0].pages.map((p) => p.label)).toEqual(['1', '3']);
  });
  it('for a table in a note are its own rows\'', () => {
    expect(pageOfPlace(['1'], new Map([[innerPageKey(5, 2), '9']]))(0, { id: 5, cell: { r: 2, c: 0 }, para: 0, outer: { id: 4, para: 0 } })).toBe('9');
  });
});

describe('words', () => {
  it('that end in an accent typed as its own character are whole for Find', () => {
    const text = 'cafe\u0301 cafe';
    expect(findAll(text, 'cafe', { wholeWord: true })).toEqual([[6, 10]]);
    expect(paragraphsWith({ runs: [{ text: 'cafe\u0301 au lait\nthe cafe' }] }, 'cafe')).toEqual([1]);
    // (an emoji's variation selector and a keycap's mark are no part of a word; characters that show nothing don't end one)
    expect(findAll('\u2764\ufe0flove 1\ufe0f\u20e3step', 'love', { wholeWord: true })).toHaveLength(1);
    expect(findAll('\u2764\ufe0flove 1\ufe0f\u20e3step', 'step', { wholeWord: true })).toHaveLength(1);
    expect(paragraphsWith({ runs: [{ text: '\u2764\ufe0flove' }] }, 'love')).toEqual([0]);
    for (const c of ['\u00ad', '\u200d']) expect(findAll(`co${c}operate`, 'co', { wholeWord: true })).toEqual([]);
  });
  it('with a nonbreaking hyphen, an optional hyphen or a joiner are looked up whole in the Thesaurus', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => { asked.push(new URL(url).searchParams.get('rel_syn') ?? ''); return { ok: true, json: async () => [{ word: 'fresh' }] }; });
    const f = new DocFile(doc({ runs: [{ text: 'a well\u2011known co\u00adop\u200cer\u2060ate.' }], paras: [{}] }));
    const said: string[] = [];
    const pane = new DocProofingUI({ file: () => f, speller: () => null, checks: () => ({ spell: [], issues: [] }), addWord() {}, ignoreWord() {}, show() {}, flash: (s: string) => { said.push(s); }, focus() {} } as never);
    f.ed.setCaret(17);
    await pane.lookUp();
    f.ed.setCaret(4);
    await pane.lookUp();
    vi.unstubAllGlobals();
    expect(asked.filter(Boolean)).toEqual(['cooperate', 'well-known']);
    // (and the one picked goes in its place)
    [...document.querySelectorAll<HTMLButtonElement>('.th-list button')].at(-1)!.click();
    expect(said).toEqual([]);
    expect(f.ed.text.startsWith('a fresh co')).toBe(true);
  });
});

describe('index entries', () => {
  it('that say the same are there once when their paragraphs are joined', async () => {
    const { f } = await docMode({ runs: [{ text: 'One\nTwo' }], paras: [xe('Alkene'), { xe: [{ main: 'Alkene' }, { main: 'Arene' }] }] });
    f.ed.setCaret(3);
    f.ed.deleteForward();
    expect(f.ed.text).toBe('OneTwo');
    expect(mains(f.t.paras)).toEqual(['Alkene', 'Arene']);
  }, SLOW);
  it('of the document stay when a copy joined to them is rejected', () => {
    const own = { main: 'Alkene' }, copy = noteCopied([xe('Alkene')])[0];
    expect(withMarksOf(copy, { xe: [own] }).xe![0]).toBe(own);
    expect(withMarksOf({ xe: [own] }, copy).xe).toEqual([own]);
    expect(withMarksOf({ xe: [own] }, copy).xe![0]).toBe(own);
  });
  it('and bookmarks of cells cut with Track Changes on go when that is accepted, and stay when it is rejected', async () => {
    let clip: { text?: string; html?: string } = {};
    const cell = (text: string, main: string) => ({ runs: [{ text }], paras: [{ ...xe(main), marks: [main] }] });
    const { dm, f, ta } = await docMode({
      runs: [objectRun(1, {}), { text: '\nEnd\n' }], paras: [{}, {}, {}], track: true,
      objects: { 1: { kind: 'table', table: { cols: [100, 100], head: 0, rows: [[cell('One', 'Alkene'), cell('Two', 'Arene')]] } } } as never,
    }, { readPaste: async () => clip, flash: () => {} });
    const p = dm as never as { startCell(id: number, r: number, c: number): boolean; cellRange: unknown; stopBox(): void };
    p.startCell(1, 0, 0);
    p.cellRange = { id: 1, r0: 0, c0: 0, r1: 0, c1: 1 };
    const set: Record<string, string> = {}, e = new Event('cut', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { setData: (k: string, v: string) => { set[k] = v; }, getData: () => '', types: [], files: [] } });
    ta.dispatchEvent(e);
    clip = { text: set['text/plain'], html: set['text/html'] };
    p.stopBox();
    f.ed.setCaret(f.ed.text.length);
    await dm.paste(null);
    const inTables = (t: DocText) => Object.values(t.objects).flatMap((o) => (o.kind === 'table' ? o.table.rows.flat().map((c) => [rt.plainText(c.runs), ...mains(c.paras)].join(' ')) : []));
    // (each bookmark is where it was pasted, also before that)
    expect(bookmarksOf(f.t).map((b) => b.name)).toEqual(['Alkene', 'Arene']);
    expect(bookmarkInner(f.t, 'Alkene')!.id).not.toBe(1);
    const yes = decideEverywhere(f.t, true), no = decideEverywhere(f.t, false);
    expect(inTables(yes)).toEqual(['', '', 'One Alkene', 'Two Arene']);
    expect(bookmarksOf(yes).map((b) => b.name)).toEqual(['Alkene', 'Arene']);
    // (also when something else was typed there before)
    const o = f.t.objects[1] as { table: { rows: { runs: TextRun[] }[][] } } & DocObject;
    const typed = { ...o, table: { ...o.table, rows: [o.table.rows[0].map((c) => ({ ...c, runs: [...c.runs, { text: 'New' }] }))] } } as DocObject;
    expect(inTables(decideEverywhere({ ...f.t, objects: { ...f.t.objects, 1: typed } }, true))).toEqual(['New', 'New', 'One Alkene', 'Two Arene']);
    // (rejecting only what was typed there leaves the cut as it is)
    const c = (f.t.objects[1] as typeof o).table.rows[0][0] as unknown as { runs: TextRun[]; paras: ParaStyle[] };
    const more = decide({ ...c, runs: [...c.runs, { text: 'New', rev: revText({ kind: 'ins', author: 'Researcher', date: '2026-01-01T00:00:00Z' }) }] }, false, 3, 6);
    expect(rt.plainText(more.runs)).toBe('One');
    expect(decide(more, true).paras).toEqual([{}]);
    expect(mains(decide(decide(c, false), true).paras)).toEqual(['Alkene']);
    expect(inTables({ ...no, objects: { 1: no.objects[1] } })).toEqual(['One Alkene', 'Two Arene']);
    expect(bookmarksOf(no).map((b) => b.name)).toEqual(['Alkene', 'Arene']);
  }, SLOW);
});

describe('Grayscale: pictures in a style inside an SVG picture', () => {
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  const gray = async (inside: string) => decodeURIComponent((await graySvgUrl(`data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg">${inside}</svg>`)}`, async (s) => `${s}GRAY`)).split(',').slice(1).join(','));
  it('given by image-set are made gray, as text or as an address', async () => {
    const both = `<g style="background-image:image-set(&quot;${png}&quot; 1x, url('${png}') type('image/png') 2x)"/><style>.a{background-image:-webkit-image-set('${png}' 1x)}</style>`;
    expect(await gray(both)).toContain(`image-set(&quot;${png}GRAY&quot; 1x, url('${png}GRAY') type('image/png') 2x)"/><style>.a{background-image:-webkit-image-set('${png}GRAY' 1x)}`);
  });
  it('with an address in CSS escapes are made gray', async () => {
    // (\3a and \: are a colon: CSS Syntax Level 3, 4.3.7)
    for (const url of [png.replace(':', '\\3a '), png.replace(':', '\\:').replace(';', '\\;').replace(',', '\\,')]) {
      expect(await gray(`<style>.a{background-image:url(${url})}</style>`)).toContain(`url(${png}GRAY)`);
      expect(await gray(`<style>.a{background-image:url("${url}")}</style>`)).toContain(`url(&quot;${png}GRAY&quot;)`.replaceAll('&quot;', '"'));
    }
  });
  it('are found after an address of another kind, a comment and an entity', async () => {
    for (const before of ['url("a.png") 1x, ', "/* it's */ ", '&#10; ']) {
      expect(await gray(`<style>.a{background:image-set(${before}url("${png}") 2x)} .b{background:url("${png}")}</style>`)).toBe(`<svg xmlns="http://www.w3.org/2000/svg"><style>.a{background:image-set(${before}url("${png}GRAY") 2x)} .b{background:url("${png}GRAY")}</style></svg>`);
    }
  });
  it('that never end are left, at once', async () => {
    const t0 = performance.now();
    await gray(`<style>${"image-set('data:image/".repeat(20000)}</style>`);
    await gray(`<style>${"image-set(\\'".repeat(40000)}</style>`);
    await gray(`<style>${'image-set( '.repeat(20000)}</style>`);
    await gray(`<style>.a{background:url(${'\\3a '.repeat(500000)}</style>`);
    expect(performance.now() - t0).toBeLessThan(8000);
  });
});

it('a series named by cells of which the last is empty has no space at the end of its name', () => {
  const wb = new Workbook();
  wb.edit('fill', () => { wb.sheet.setInput(0, 0, 'Yield'); wb.sheet.setInput(1, 0, '1'); wb.sheet.setInput(1, 1, '2'); });
  const chart = chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: 1, c2: 0 }, 'line');
  chart.series = [{ ...chart.series[0], name: '=Sheet1!$A$1:$B$1' }];
  expect(chartData(wb, wb.sheet, chart)[0].name).toBe('Yield');
  // (a name of one cell is that cell's text)
  wb.edit('fill', () => { wb.sheet.setInput(0, 0, "' Yield "); });
  chart.series = [{ ...chart.series[0], name: '=Sheet1!$A$1' }];
  expect(chartData(wb, wb.sheet, chart)[0].name).toBe(' Yield ');
});

it('a Word file with a password named .doc is said to have a password, not to be an old one', async () => {
  // (a compound file holding EncryptionInfo and EncryptedPackage: [MS-OFFCRYPTO] 2.3.4.4)
  const locked = writeCfb([['EncryptionInfo', new Uint8Array(64)], ['EncryptedPackage', new Uint8Array(64)]]);
  for (const got of [await readFile('paper.doc', locked), await readSiFile('si.doc', locked)]) {
    expect(got.error).toMatch(/password/);
    expect(got.error).not.toMatch(/old/i);
  }
});
