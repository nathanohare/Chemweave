// @vitest-environment jsdom
//
// Word (.docx) saving, code review #1497: page and column breaks before tables and lists, footnotes'
// and endnotes' paragraph settings, and tables deleted or inserted with Track Changes on. The markup
// expected is WordprocessingML as ECMA-376 part 1 (5th edition) describes it; the clauses cited are
// that standard's.

import { describe, it, expect } from 'vitest';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, type DocObject, type DocText } from '../src/document/document';
import { decideEverywhere } from '../src/document/revisions';
import * as rt from '../src/richtext';
import type { ParaStyle, TableData, TextRun } from '../src/model';

const deps: DocxDeps = { async picture() { return null; } };
const u8 = (s: string) => new Uint8Array(strToU8(s));
const OBJ = '\ufffc';
const DEL = 'del|Researcher|2026-01-02T03:04:00Z', INS = 'ins|Researcher|2026-01-02T03:04:00Z';

const saved = async (d: DocText) => unzipSync(await writeDocx(d, deps));
const partOf = (files: Record<string, Uint8Array>, name: string) => strFromU8(files[name] ?? new Uint8Array());
const bodyXml = async (d: DocText) => partOf(await saved(d), 'word/document.xml');
const again = async (d: DocText) => (await readDocx(await writeDocx(d, deps))).doc;
/** The file saved, its text or notes changed as Word would. */
const edited = async (d: DocText, name: string, change: (xml: string) => string) => {
  const files = await saved(d), was = partOf(files, name), now = change(was);
  expect(now).not.toBe(was);
  return (await readDocx(new Uint8Array(zipSync({ ...files, [name]: u8(now) })))).doc;
};

const grid = (texts: string[][], more: Partial<TableData> = {}): TableData => ({ cols: texts[0].map(() => 100), head: 0, lines: 'grid', rows: texts.map((r) => r.map((text) => ({ runs: [{ text }] }))), ...more });
const typed = (table: TableData): DocObject => ({ kind: 'table', table });
const drawn = (table: TableData): DocObject => ({ kind: 'drawing', contents: { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 1, kind: 'table', x1: 0, y1: 0, x2: 200, y2: 40, table }] } } as DocObject);
const SOLVENTS = [['Solvent', 'Yield'], ['THF', '85']];
/** "Before", the object alone in its paragraph, "After". */
const around = (o: DocObject, ps: ParaStyle = {}, rev?: string, more: Record<number, DocObject> = {}): DocText => ({
  ...newDocument(), runs: [{ text: 'Before\n' }, { obj: 1, text: OBJ, ...(rev ? { rev } : {}) }, { text: '\nAfter' }], paras: [{}, ps, {}], objects: { 1: o, ...more },
});
/** Each paragraph: its text (an object as its kind), and P or C where it starts a page or a column. */
const shape = (d: DocText) => {
  const lines: string[] = [''];
  for (const r of d.runs) for (const ch of r.text) { if (ch === '\n') lines.push(''); else lines[lines.length - 1] += ch === OBJ ? `<${d.objects[r.obj!]?.kind}>` : ch; }
  return lines.map((l, i) => `${d.paras[i]?.pageBreak ? 'P ' : ''}${d.paras[i]?.colBreak ? 'C ' : ''}${l}`);
};
const tables = (d: DocText) => Object.values(d.objects).flatMap((o) => (o.kind === 'table' ? [o.table] : o.kind === 'drawing' ? o.contents.shapes.flatMap((s) => (s.table ? [s.table] : [])) : []));
const tableRun = (d: DocText) => d.runs.find((r) => r.obj !== undefined && ['table', 'drawing'].includes(d.objects[r.obj]?.kind ?? ''));
const cellRuns = (t: TableData): TextRun[] => t.rows.flat().flatMap((c) => c.runs);

describe('A page or column break before a table is saved to Word (V09-03)', () => {
  const nested = grid([['x']], { rows: [[{ runs: [{ obj: 2, text: OBJ }, { text: '\nin' }] }]] });
  const cases: [string, () => DocObject][] = [
    ['a table', () => typed(grid(SOLVENTS))],
    ['a table starting with a table in its first cell', () => typed(nested)],
    ['a drawn table', () => drawn(grid(SOLVENTS))],
    ['a drawn table with a title', () => drawn(grid(SOLVENTS, { title: [{ text: 'Table 1. Screening' }], notes: [{ text: 'Isolated yields.' }] }))],
  ];
  it.each(cases)('a page break on %s', async (_n, o) => {
    const d = around(o(), { pageBreak: true }, undefined, { 2: typed(grid([['inner']])) });
    const kind = o().kind;
    expect(await bodyXml(d)).toMatch(/<w:pageBreakBefore\/>|<w:br w:type="page"\/>/);
    const one = await again(d);
    expect(shape(one)).toEqual(['Before', `P <${kind}>`, 'After']);
    expect(shape(await again(one))).toEqual(shape(one));
  });
  it.each(cases)('a column break on %s', async (_n, o) => {
    const d = around(o(), { colBreak: true }, undefined, { 2: typed(grid([['inner']])) });
    expect(await bodyXml(d)).toContain('<w:br w:type="column"/>');
    const one = await again(d);
    expect(shape(one)).toEqual(['Before', `C <${o().kind}>`, 'After']);
    expect(shape(await again(one))).toEqual(shape(one));
  });
  it('puts the page break in the first cell, where Word starts the page with the table and adds no line', async () => {
    // 17.3.1.23 pageBreakBefore: the paragraph starts a page; the row it is in goes with it
    const xml = await bodyXml(around(typed(grid(SOLVENTS)), { pageBreak: true }));
    expect(xml).toMatch(/<w:tbl>.*?<w:tc>.*?<w:p><w:pPr>(?:(?!<\/w:pPr>).)*<w:pageBreakBefore\/>/);
    expect(xml.match(/pageBreakBefore/g)).toHaveLength(1);
  });
  it('keeps a page break between two tables, with no line added', async () => {
    const d: DocText = { ...newDocument(), runs: [{ obj: 1, text: OBJ }, { text: '\n' }, { obj: 2, text: OBJ }, { text: '\nAfter' }], paras: [{}, { pageBreak: true }, {}], objects: { 1: typed(grid([['a']])), 2: typed(grid([['b']])) } };
    const one = await again(d);
    expect(shape(one)).toEqual(['<table>', 'P <table>', 'After']);
    expect(shape(await again(one))).toEqual(shape(one));
  });
  it('keeps a page break before a floating table', async () => {
    const xml = (x: string) => x.replace('<w:tblPr>', '<w:tblPr><w:tblpPr w:leftFromText="180" w:rightFromText="180" w:vertAnchor="text" w:horzAnchor="margin" w:tblpX="200" w:tblpY="100"/>');
    const floating = await edited(around(typed(grid(SOLVENTS))), 'word/document.xml', xml);
    expect(tables(floating)[0].float).toBeDefined();
    floating.paras[1] = { ...floating.paras[1], pageBreak: true };
    expect(shape(await again(floating))).toEqual(['Before', 'P <table>', 'After']);
  });
  it('reads Page Break Before set on a table\'s first cell in Word', async () => {
    const d = await edited(around(typed(grid(SOLVENTS))), 'word/document.xml', (x) => x.replace(/(<w:tc>.*?<w:p>)<w:pPr>/, '$1<w:pPr><w:pageBreakBefore/>'));
    expect(shape(d)).toEqual(['Before', 'P <table>', 'After']);
  });
  it.each(['toc', 'index', 'tof', 'bib'] as const)('keeps a page break on a paragraph holding a list (%s)', async (kind) => {
    const o = { toc: { kind, levels: 3 }, index: { kind }, tof: { kind, name: 'Table' }, bib: { kind } }[kind] as DocObject;
    const d = { ...around(o, { pageBreak: true }), references: [] };
    expect(await bodyXml(d)).toContain('<w:br w:type="page"/>');
    const back = shape(await again(d));
    expect(back.filter((l) => l.startsWith('P '))).toHaveLength(1);
    expect(back[back.length - 1]).toBe('After');
  });
  it('starts one page, not two, for text after a contents list in the same paragraph', async () => {
    const d: DocText = { ...around({ kind: 'toc', levels: 3 }, { pageBreak: true }), runs: [{ text: 'Before\nContents ' }, { obj: 1, text: OBJ }, { text: ' end\nAfter' }] };
    expect((await bodyXml(d)).match(/pageBreakBefore|w:type="page"/g)).toHaveLength(1);
  });
});

// ---------------------------------------------------------------- footnotes and endnotes

const noted = (text: string, paras: ParaStyle[], end = false): DocText => ({
  ...newDocument(), runs: [{ text: 'Text' }, { obj: 1, text: OBJ, sup: true }], paras: [{}],
  objects: { 1: { kind: 'note', ...(end ? { end: true } : {}), runs: [{ text }], paras } },
});
const noteOf = (d: DocText) => Object.values(d.objects).find((o): o is Extract<DocObject, { kind: 'note' }> => o.kind === 'note')!;

describe('Footnotes and endnotes keep their paragraph settings in Word files (V09-04)', () => {
  const settings: [string, ParaStyle][] = [
    ['a hanging indent', { indent: 18, firstLine: -18 }], ['a right indent', { indentRight: 36 }], ['tab stops', { tabs: [{ pos: 72, kind: 'left' }, { pos: 200, kind: 'right', leader: 'dot' }] }],
    ['spacing', { spaceBefore: 6, spaceAfter: 4 }], ['line spacing', { line: 1.5 }], ['exact line spacing', { linePt: 14, lineRule: 'exact' }], ['alignment and Keep with Next', { align: 'right', keepNext: true }],
    ['bullets', { list: 'bullet', level: 1 }], ['shading', { shade: '#ffff00' }], ['Keep Lines Together', { keepLines: true }],
  ];
  it.each(settings)('keeps %s', async (_n, ps) => {
    for (const end of [false, true]) {
      const d = noted('Dried over sodium sulfate.\nPlain.', [ps, {}], end);
      const back = noteOf(await again(d));
      expect(back.paras?.[0]).toMatchObject(ps);
      expect(back.paras?.[1] ?? {}).not.toMatchObject(ps);
      expect(rt.plainText(back.runs)).toBe('Dried over sodium sulfate.\nPlain.');
    }
  });
  it('writes the number first in the first paragraph only, in the notes\' style', async () => {
    for (const [end, tag, style] of [[false, 'footnote', 'FootnoteText'], [true, 'endnote', 'EndnoteText']] as const) {
      const xml = partOf(await saved(noted('One\nTwo', [{ indent: 18 }, { indent: 18 }], end)), `word/${tag}s.xml`);
      const of = (s: string) => xml.split(s).length - 1;
      expect(of(`<w:${tag}Ref/>`)).toBe(1);
      expect(of(`<w:pStyle w:val="${style}"/>`)).toBe(2);
      expect(xml).toContain(`<w:ind w:left="360" w:firstLine="0"/></w:pPr><w:r><w:rPr><w:rStyle w:val="${end ? 'End' : 'Foot'}noteReference"/></w:rPr><w:${tag}Ref/></w:r>`);
    }
  });
  it('keeps numbered items, each note counting from 1', async () => {
    const item: ParaStyle = { list: 'number', level: 0 };
    const d: DocText = { ...noted('One\nTwo', [item, item]), runs: [{ text: 'A' }, { obj: 1, text: OBJ }, { text: 'B' }, { obj: 2, text: OBJ }] };
    d.objects[2] = { kind: 'note', runs: [{ text: 'Uno\nDos' }], paras: [item, item] };
    const files = await saved(d);
    const ids = [...partOf(files, 'word/footnotes.xml').matchAll(/<w:numId w:val="(\d+)"\/>/g)].map((m) => m[1]);
    expect(ids).toHaveLength(4);
    expect(ids[0]).toBe(ids[1]);
    expect(ids[2]).toBe(ids[3]);
    expect(ids[0]).not.toBe(ids[2]);
    // (17.9.15: each list the notes use is in the numbering part)
    for (const id of ids) expect(partOf(files, 'word/numbering.xml')).toContain(`<w:num w:numId="${id}"`);
    for (const o of Object.values((await again(d)).objects)) if (o.kind === 'note') expect(o.paras?.map((p) => p.list)).toEqual(['number', 'number']);
  });
  it('writes a note paragraph\'s index entries', async () => {
    const xml = partOf(await saved(noted('Benzene', [{ xe: [{ main: 'benzene' }] }])), 'word/footnotes.xml');
    expect(xml).toContain('XE &quot;benzene&quot;');
  });
});

// ---------------------------------------------------------------- tracked tables

describe('A table deleted or inserted with Track Changes on is saved so to Word (V09-06)', () => {
  const kinds: [string, (rows?: string[][]) => DocObject][] = [['a table', (r = SOLVENTS) => typed(grid(r, { head: 1 }))], ['a drawn table', (r = SOLVENTS) => drawn(grid(r, { head: 1, title: [{ text: 'Table 1. Screening' }], notes: [{ text: 'Isolated yields.' }] }))]];
  for (const [name, make] of kinds) for (const [what, rev] of [['deleted', DEL], ['inserted', INS]] as const) {
    it(`marks each row of ${name} ${what}, and reads it back as one change`, async () => {
      const d = around(make(), {}, rev);
      const xml = await bodyXml(d);
      // (17.13.5.12 del and 17.13.5.16 ins: a deleted or inserted table row; last in w:trPr)
      const row = rev === DEL ? /<w:del w:id="\d+" w:author="Researcher" w:date="2026-01-02T03:04:00Z"\/><\/w:trPr>/g : /<w:ins w:id="\d+" w:author="Researcher" w:date="2026-01-02T03:04:00Z"\/><\/w:trPr>/g;
      expect(xml.match(row)).toHaveLength(2);
      const tbl = /<w:tbl>.*<\/w:tbl>/.exec(xml)![0];
      expect(tbl.match(rev === DEL ? /<w:del [^>]*[^/]>/g : /<w:ins [^>]*[^/]>/g)).toHaveLength(4);
      if (rev === DEL) { expect(tbl).toContain('<w:delText xml:space="preserve">THF</w:delText>'); expect(tbl).not.toContain('<w:t '); }
      const back = await again(d);
      expect(tableRun(back)?.rev).toBe(rev);
      expect(back.runs.filter((r) => r.rev)).toHaveLength(1);
      expect(cellRuns(tables(back)[0]).map((r) => [r.text, r.rev])).toEqual(SOLVENTS.flat().map((x) => [x, undefined]));
      expect(shape(back)).toEqual(['Before', `<${make().kind}>`, 'After']);
      if (name === 'a drawn table') expect(rt.plainText(tables(back)[0].title ?? [])).toBe('Table 1. Screening');
      // accepted and rejected after reopening
      const gone = decideEverywhere(back, rev === DEL), kept = decideEverywhere(back, rev !== DEL);
      expect(tableRun(gone)).toBeUndefined();
      expect(tableRun(kept)).toBeDefined();
      expect(await bodyXml(kept)).not.toMatch(/<w:(?:del|ins) /);
      expect(cellRuns(tables(await again(kept))[0]).map((r) => r.text)).toEqual(SOLVENTS.flat());
    });
  }
  it('keeps a change in a cell of its own apart from the table\'s', async () => {
    const own = 'del|Researcher|2025-05-05T05:05:00Z';
    const t = grid(SOLVENTS);
    t.rows[1][1].runs = [{ text: '8' }, { text: '0', rev: own }, { text: '5' }];
    const back = await again(around(typed(t), {}, DEL));
    expect(tableRun(back)?.rev).toBe(DEL);
    expect(tables(back)[0].rows[1][1].runs.map((r) => [r.text, r.rev])).toEqual([['8', undefined], ['0', own], ['5', undefined]]);
  });
  it('marks a table deleted inside a cell, and one inside a deleted table', async () => {
    const outer = (): DocObject => typed({ cols: [200], head: 0, lines: 'grid', rows: [[{ runs: [{ obj: 2, text: OBJ, rev: DEL }, { text: '\nkept' }] }]] });
    const one = await again(around(outer(), {}, undefined, { 2: typed(grid([['inner']])) }));
    expect(tableRun(one)?.rev).toBeUndefined();
    const cell = tables(one).flatMap(cellRuns).find((r) => r.obj !== undefined)!;
    expect(cell.rev).toBe(DEL);
    const all = outer();
    if (all.kind === 'table') all.table.rows[0][0].runs = [{ obj: 2, text: OBJ }, { text: '\nkept' }];
    const d = around(all, {}, DEL, { 2: typed(grid([['inner']])) });
    expect((await bodyXml(d)).match(/<w:trPr><w:del /g)).toHaveLength(2);
    const back = await again(d);
    expect(tableRun(back)?.rev).toBe(DEL);
    expect(tables(back).flatMap(cellRuns).filter((r) => r.rev)).toEqual([]);
  });
  it('marks a table deleted in a header', async () => {
    const d = around(typed(grid([['x']])));
    d.objects[3] = typed(grid([['Example Lab']]));
    d.hf = { ...d.hf, bodies: { header: { runs: [{ obj: 3, text: OBJ, rev: DEL }], paras: [{}] } } };
    const files = await saved(d);
    const name = Object.keys(files).find((f) => /word\/header\d+\.xml$/.test(f) && partOf(files, f).includes('Example Lab'))!;
    expect(partOf(files, name)).toMatch(/<w:trPr><w:del /);
    expect((await again(d)).hf.bodies?.header?.runs.find((r) => r.obj !== undefined)?.rev).toBe(DEL);
  });
  it('reads a table as deleted when Word deleted all its rows, not when only some', async () => {
    const row = `<w:tr><w:trPr><w:del w:id="900" w:author="Researcher" w:date="${DEL.split('|')[2]}"/></w:trPr>`;
    const all = await edited(around(typed(grid(SOLVENTS))), 'word/document.xml', (x) => x.replaceAll('<w:tr>', row));
    expect(tableRun(all)?.rev).toBe(DEL);
    const d = await edited(around(typed(grid(SOLVENTS))), 'word/document.xml', (x) => x.replace('<w:tr>', row));
    expect(tableRun(d)?.rev).toBeUndefined();
    expect(tables(d)[0].rows).toHaveLength(2);
  });
  it('keeps the rows of a moved table marked, inside the move\'s range', async () => {
    const mv = (k: string) => `${k}|Researcher|2026-01-02T03:04:00Z|move1`;
    const d = around(typed(grid([['x']])), {}, mv('del'));
    const xml = await bodyXml(d);
    expect(xml).toMatch(/<w:moveFromRangeStart [^>]*w:name="move1"[^>]*\/>.*<w:trPr><w:del .*<w:moveFromRangeEnd /);
    expect(tableRun(await again(d))?.rev).toBe(mv('del'));
  });
  it('gives every tracked change its own id', async () => {
    const xml = await bodyXml(around(drawn(grid(SOLVENTS, { title: [{ text: 'T' }] })), {}, DEL));
    const ids = [...xml.matchAll(/<w:del w:id="(\d+)"/g)].map((m) => m[1]);
    // (two rows, four cells, the title's text and its paragraph mark)
    expect(ids).toHaveLength(8);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
