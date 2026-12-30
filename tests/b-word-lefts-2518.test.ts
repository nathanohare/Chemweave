// @vitest-environment jsdom
//
// Small faults left in Word, Rich Text and OpenDocument files, tables and references (coordinators #2518, #2519 and #2576). Every
// document is made here, with made-up text.

import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { writeOdt } from '../src/io/odt';
import { writeDocx } from '../src/io/docx';
import { DocLayouter } from '../src/document/doc-layout';
import { fieldTexts, newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';
import { decideEverywhere, revText } from '../src/document/revisions';
import { mergeBlock, otherChar, tableToText, textToTable } from '../src/document/table-convert';
import { tablesApart } from '../src/document/split-tables';
import * as rt from '../src/richtext';
import type { ParaStyle, TableCell, TableData, TextRun } from '../src/model';

const change = (kind: 'ins' | 'del') => revText({ kind, author: 'Researcher', date: '2026-01-02T03:04:05Z' });
const cut = change('del'), put = change('ins');
const make = (runs: TextRun[], paras: ParaStyle[], objects: Record<number, unknown> = {}): DocText => ({ ...newDocument(), runs, paras, objects: objects as Record<number, DocObject> });
const table = (rows: Partial<TableCell>[][]): { kind: 'table'; table: TableData } => ({ kind: 'table', table: { cols: rows[0].map(() => 90), rows: rows.map((r) => r.map((c) => ({ runs: [], ...c }))), head: 0, lines: 'grid' } });
const ref = (target: string) => ({ kind: 'field', code: 'ref', target });
const deps = { picture: async () => ({ png: new Uint8Array(), w: 1, h: 1 }), svgToPng: async () => new Uint8Array() };
const part = (zip: Uint8Array, name: string): string => strFromU8(unzipSync(zip)[name]);

describe('a Continuous section on other paper, in an OpenDocument file', () => {
  const page = newDocument().page, wide = { ...page, w: page.h, h: page.w };
  const breaks = async (section: object, first: Partial<DocText> = {}) => (part(await writeOdt({ ...make([{ text: 'one\ntwo' }], [{}, { section: { kind: 'continuous', ...section } as never }]), ...first }), 'content.xml').match(/fo:break-before="\w+"|style:page-number="\d+"/g) ?? []);
  it('starts a new page, and one on the same paper doesn\'t', async () => {
    expect(await breaks({ page: wide })).toEqual(['fo:break-before="page"']);
    expect(await breaks({ page })).toEqual([]);
    // (with a page number of its own)
    expect(await breaks({ page: wide, restart: 5 })).toEqual(['style:page-number="5"']);
    // (one that is a table)
    expect(await breaks({ page: wide }, { runs: [{ text: 'one\n' }, objectRun(1)], objects: { 1: table([[{ runs: [{ text: 'cell' }] }]]) as DocObject } })).toEqual(['fo:break-before="page"']);
  });
});

describe('the count of pages without the deleted text', () => {
  const layouter = () => new DocLayouter({ measure: (s) => s.length * 6 });
  const LONG = 'word '.repeat(2500); // more than two pages
  const counts = async (runs: TextRun[], paras: ParaStyle[], objects: object = {}) => {
    const t = make(runs, paras, { ...objects, 9: { kind: 'field', code: 'numpages' } });
    t.hf = { ...t.hf, bodies: { footer: { runs: [objectRun(9)], paras: [{}] } } } as never;
    const l = layouter(), lay = l.layout(t);
    const laid = { pages: lay.paraTops.map((x) => lay.pages[x.page].number), pageCount: lay.pages.length, innerPages: l.innerPagesOf(t, lay) };
    return { file: Number(/<text:page-count[^>]*>(\d+)</.exec(part(await writeOdt(t, laid as never), 'styles.xml'))?.[1]), real: layouter().layout(decideEverywhere(t, true)).pages.length };
  };
  it('has none for the endnotes once all are deleted, and theirs while one is left', async () => {
    const note = { kind: 'note', end: true, runs: [{ text: LONG }] };
    const gone = await counts([{ text: 'one' }, { ...objectRun(1), rev: cut }], [{}], { 1: note });
    expect(gone).toEqual({ file: 1, real: 1 });
    // (with a table and a text box in the text; and one left in a cell)
    const cell = (...runs: TextRun[]) => table([[{ runs }]]);
    expect(await counts([{ text: 'one' }, { ...objectRun(1), rev: cut }, { text: '\n' }, objectRun(2)], [{}, {}], { 1: note, 2: cell({ text: 'cell' }) })).toEqual({ file: 1, real: 1 });
    expect((await counts([{ text: 'one' }, { ...objectRun(1), rev: cut }, { text: '\n' }, objectRun(2)], [{}, {}], { 1: note, 2: cell({ text: 'cell' }, objectRun(3)), 3: { ...note } })).file).toBeGreaterThan(1);
    const left = await counts([{ text: 'one' }, objectRun(1), { ...objectRun(2), rev: cut }], [{}], { 1: { ...note, runs: [{ text: LONG.slice(0, 7000) }] }, 2: { ...note, runs: [{ text: 'short' }] } });
    expect(left.real).toBeGreaterThan(1);
    expect(left.file).toBeGreaterThanOrEqual(left.real);
  });
  it('has none for the blank page before an odd or even section deleted whole', async () => {
    for (const kind of ['oddPage', 'evenPage'] as const) {
      const got = await counts([{ text: 'one\n' }, { text: 'two\n', rev: cut }, { text: 'three' }], [{}, { section: { kind } }, { section: { kind: 'nextPage' } }]);
      expect(got).toEqual({ file: 2, real: 2 });
      // (its break stays where the paragraph after it has no section of its own)
      const kept = await counts([{ text: 'one\n' }, { text: 'two\n', rev: cut }, { text: 'three' }], [{}, { section: { kind } }, {}]);
      expect(kept.file).toBe(kept.real);
      // (as does a page break of its own, before a Continuous section)
      const page = await counts([{ text: 'one\n' }, { text: 'two\n', rev: cut }, { text: 'three\nfour' }], [{}, { pageBreak: true }, { section: { kind: 'continuous' } }, {}]);
      expect(page).toEqual({ file: 2, real: 2 });
    }
  });
});

describe('a Reference to words in a table that is deleted', () => {
  it('shows none of them in No Markup, as one to deleted words in the text', () => {
    const inner = table([[{ runs: [{ text: 'inner' }], paras: [{ marks: ['Here'] }] }]]);
    const outer = (rev?: string) => make([{ ...objectRun(1), ...(rev ? { rev } : {}) }, { text: '\n' }, objectRun(3)], [{}, {}], { 1: table([[{ runs: [objectRun(2)] }]]), 2: inner, 3: ref('Here') });
    const gone = (r: TextRun) => r.rev === cut;
    expect(fieldTexts(outer(cut), undefined, undefined, gone).get(3)).toBe('');
    expect(fieldTexts(outer(), undefined, undefined, gone).get(3)).toBe('inner');
    expect(fieldTexts(outer(cut)).get(3)).toBe('inner');
  });
});

describe('Convert Table to Text', () => {
  it('leaves no empty lines when a table put in inside a cell is rejected', () => {
    const inner = table([[{ runs: [{ text: 'x' }] }], [{ runs: [{ text: 'y' }] }]]);
    const t = make([objectRun(1)], [{}], { 1: table([[{ runs: [{ text: 'p\n' }, { ...objectRun(2), rev: put }] }]]), 2: inner });
    for (const sep of ['tab', 'para'] as const) {
      const got = tableToText(t, 1, sep)!.t;
      expect(rt.plainText(got.runs)).toBe('p\nx\ny');
      expect(rt.plainText(decideEverywhere(got, false).runs)).toBe('p\n'); // (as the cell's text is with the change rejected: its second paragraph empty)
      expect(rt.plainText(decideEverywhere(got, true).runs)).toBe('p\nx\ny');
    }
  });
});

describe('another separator typed as a letter and its accent', () => {
  it('is used whole', () => {
    const e = 'e\u0301';
    expect(otherChar(`${e}x`)).toBe(e);
    expect(otherChar('\u{1f600}x')).toBe('\u{1f600}');
    const { t, id } = textToTable(make([{ text: `ae${e}b` }], [{}]), 0, 0, { sep: { other: e }, width: 300 });
    expect((t.objects[id] as { table: TableData }).table.rows[0].map((c) => rt.plainText(c.runs))).toEqual(['ae', 'b']);
  });
});

describe('Merge Cells over thousands of empty cells with bookmarks and index entries', () => {
  it('keeps each once, and is quick', () => {
    const N = 4000;
    const t = table(Array.from({ length: N }, (_, i) => [{ paras: [{ marks: [`m${i}`], xe: [{ text: `e${i % 3000}` }] }] }] as Partial<TableCell>[])).table;
    const from = performance.now();
    const cell = mergeBlock(t, { r0: 0, c0: 0, r1: N - 1, c1: 0 }).rows[0][0];
    // (it took 7 s, each cell going through all of those before it)
    expect(performance.now() - from).toBeLessThan(1500);
    expect(cell.paras?.[0].marks?.length).toBe(N);
    expect(cell.paras?.[0].xe?.map((x) => x.text)).toEqual(Array.from({ length: 3000 }, (_, i) => `e${i}`));
  });
});

describe('a Reference to words that hold another to a paragraph with a table in it', () => {
  // (a table beside text is a paragraph of its own in these files, so the paragraph's words are in two)
  const t = () => make([{ text: 'before ' }, objectRun(1), { text: ' after\nsee ' }, objectRun(2), { text: '\nor ' }, objectRun(3), { text: '\n' }, objectRun(4)],
    [{ marks: ['Split'] }, { marks: ['Middle'] }, { marks: ['Outer'] }, {}], { 1: table([[{ runs: [{ text: 'cell' }] }]]), 2: ref('Split'), 3: ref('Middle'), 4: ref('Outer') });
  it('shows all of them in the file', async () => {
    const whole = fieldTexts(t()).get(4)!;
    expect(whole).toMatch(/^or see before\s+after$/);
    const said = (s: string) => s.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ');
    const last = whole.replace(/\s+/g, ' ');
    expect(said(part(await writeDocx(t(), deps as never), 'word/document.xml'))).toMatch(/or see before after$/);
    expect(said(part(await writeOdt(t()), 'content.xml')).endsWith(last)).toBe(true);
  });
});

describe('a paragraph split at a table, with very many bookmarks and fields in it', () => {
  it('is saved in room and time that grow with them, not with their square', async () => {
    const N = 20_000, runs: TextRun[] = [{ text: 'a ' }, objectRun(0)], objects: Record<number, unknown> = { 0: table([[{ runs: [{ text: 'cell' }] }]]) };
    for (let i = 1; i <= N; i++) { runs.push(objectRun(i)); objects[i] = { kind: 'field', code: 'page' }; }
    runs.push({ text: '\n' });
    for (let i = 1; i <= N; i++) { runs.push(objectRun(N + i)); objects[N + i] = ref(`m${i}`); }
    const t = make(runs, [{ marks: Array.from({ length: N }, (_, i) => `m${i + 1}`) }, {}], objects);
    // (a stand-in for what the fields say: working that out is not what is measured)
    const texts = new Map(Array.from({ length: N }, (_, i) => [N + 1 + i, 'words']));
    const start = performance.now(), got = tablesApart(t, false, () => texts);
    expect(got.refs?.size).toBe(N);
    expect(performance.now() - start).toBeLessThan(1500);
  });
});
