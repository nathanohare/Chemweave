// @vitest-environment jsdom
//
// Word files: a field whose result goes over a table (ECMA-376 Part 1, 17.16.18: its marks may stand in different paragraphs, with
// block content between them), and cells merged in Word in a table that was drawn here.
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocObject, type DocText } from '../src/document/document';
import * as rt from '../src/richtext';
import type { TableData } from '../src/model';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
const deps: DocxDeps = {
  async picture() { return { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"/>', w: 80, h: 40 }; },
  async svgToPng() { return PNG; },
  async smiles() { return null; },
};
function docOf(...objs: DocObject[]): DocText {
  const d = newDocument(), n = runStyleOf(d.styles.Normal);
  const runs = [{ ...n, text: 'Before\n' }, ...objs.flatMap((_, i) => [objectRun(i + 1, n), { ...n, text: '\n' }]), { ...n, text: 'After' }];
  return { ...d, runs: rt.normalizeRuns(runs), paras: Array(objs.length + 2).fill(paraFromStyle(d.styles.Normal, {})), objects: Object.fromEntries(objs.map((o, i) => [i + 1, o])) };
}
/** The file with its document's XML edited, as Word would save it. */
async function edited(doc: DocText, f: (xml: string) => string): Promise<Uint8Array> {
  const p = unzipSync(await writeDocx(doc, deps)), was = strFromU8(p['word/document.xml']), now = f(was);
  expect(now).not.toBe(was);
  return zipSync({ ...Object.fromEntries(Object.entries(p).map(([k, v]) => [k, new Uint8Array(v)])), 'word/document.xml': new Uint8Array(strToU8(now)) });
}
const words = (t: TableData): string[][] => t.rows.map((r) => r.map((c) => rt.plainText(c.runs)));

describe('a field in a Word file', () => {
  const p = (r: string): string => `<w:p>${r}</w:p>`, t = (s: string): string => `<w:r><w:t>${s}</w:t></w:r>`, mark = (k: string): string => `<w:r><w:fldChar w:fldCharType="${k}"/></w:r>`;
  const table = `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid><w:tr><w:tc><w:tcPr/>${p(t('c1'))}</w:tc><w:tc><w:tcPr/>${p(t('c2'))}</w:tc></w:tr></w:tbl>`;
  const starts = (code: string): string => mark('begin') + `<w:r><w:instrText>${code}</w:instrText></w:r>` + mark('separate');
  const read = async (body: string): Promise<{ text: string; cells: string[][][]; kinds: string[]; warnings: string[] }> => {
    const { doc, warnings } = await readDocx(await edited(docOf(), (x) => x.replace(/<w:body>.*?(<w:sectPr)/s, (_m, end: string) => `<w:body>${body}${end}`)));
    const objs = Object.values(doc.objects);
    return { text: rt.plainText(doc.runs).replace(/\uFFFC/g, '#'), cells: objs.flatMap((o) => (o.kind === 'table' ? [words(o.table)] : [])), kinds: objs.map((o) => o.kind), warnings };
  };
  it('over a table leaves the cells their text', async () => {
    for (const code of ['REF tab1 \\h', 'PAGEREF a', 'DATE']) {
      const got = await read(p(t('Before ') + starts(code) + t('copy')) + table + p(mark('end') + t('After')) + p(t('Last')));
      expect([got.text, got.cells], code).toEqual(['Before copy\n#\nAfter\nLast', [[['c1', 'c2']]]]);
      expect(got.warnings.join(' ')).toMatch(/fields were kept as the text/);
    }
    const inControl = await read(p(t('Before ') + starts('REF tab1 \\h') + t('copy')) + `<w:sdt><w:sdtContent>${table}</w:sdtContent></w:sdt>` + p(mark('end') + t('After')));
    expect(inControl.cells).toEqual([[['c1', 'c2']]]);
  });
  it('with no end keeps the text after it', async () => {
    for (const code of ['TOC \\o "1-3"', 'REF a', 'SEQ Table']) expect((await read(p(t('Before ') + starts(code) + t('res')) + p(t('After')) + p(t('Last')))).text, code).toBe('Before res\nAfter\nLast');
  });
  it('with no end in a footnote keeps the note’s text, and the next note’s', async () => {
    const d = docOf(), n = d.runs[0];
    const note = (id: number, text: string): [number, DocObject] => [id, { kind: 'note', runs: [{ text }] } as unknown as DocObject];
    const two = { ...d, runs: [{ ...n, text: 'a' }, objectRun(1, {}), { ...n, text: 'b' }, objectRun(2, {})], paras: [d.paras[0]], objects: Object.fromEntries([note(1, 'first note'), note(2, 'second note')]) } as DocText;
    const p2 = unzipSync(await writeDocx(two, deps)), was = strFromU8(p2['word/footnotes.xml']);
    const now = was.replace(/<w:r>(?:(?!<\/w:r>).)*first note.*?<\/w:r>/s, () => starts('REF a') + t('first') + t(' note'));
    expect(now).not.toBe(was);
    const { doc } = await readDocx(zipSync({ ...Object.fromEntries(Object.entries(p2).map(([k, v]) => [k, new Uint8Array(v)])), 'word/footnotes.xml': new Uint8Array(strToU8(now)) }));
    expect(Object.values(doc.objects).map((o) => ('runs' in o ? rt.plainText(o.runs as never).trim() : ''))).toEqual(['first note', 'second note']);
  });
  it('in one paragraph, or a table of contents over several, is the field it was', async () => {
    expect((await read(p(t('See ') + starts('DATE') + t('1') + mark('end') + t(' and on')) + table)).kinds.sort()).toEqual(['field', 'table']);
    const toc = (end: string, after: string): string => `<w:sdt><w:sdtContent>${p(starts('TOC \\o "1-3"') + t('One'))}${p(t('Two') + end)}</w:sdtContent></w:sdt>${p(after + t('Last'))}`;
    for (const body of [toc(mark('end'), ''), toc('', mark('end'))]) expect((await read(body)).kinds).toEqual(['toc']);
  });
});

describe('a table drawn here and edited in Word', () => {
  it('has the cells merged there, empty ones too', async () => {
    const T: TableData = { cols: [60, 60, 60], head: 1, lines: 'grid', rows: [[{ runs: [{ text: 'A' }] }, { runs: [] }, { runs: [] }], [{ runs: [{ text: '1' }] }, { runs: [{ text: '95%' }] }, { runs: [{ text: 'x' }] }]] };
    const doc = docOf({ kind: 'drawing', contents: { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 1, kind: 'table', x1: 0, y1: 0, x2: 180, y2: 40, table: T }] } });
    const { doc: back } = await readDocx(await edited(doc, (x) => {
      const cells = [...x.matchAll(/<w:tc>.*?<\/w:tc>/gs)].map((m) => m[0]);
      return x.replace(cells[1] + cells[2], cells[1].replace(/<w:tcW w:w="\d+" w:type="dxa"\/>/, '<w:tcW w:w="2400" w:type="dxa"/><w:gridSpan w:val="2"/>'));
    }));
    const drawn = Object.values(back.objects).flatMap((o) => (o.kind === 'drawing' ? o.contents.shapes.flatMap((s) => (s.table ? [s.table] : [])) : []));
    expect(drawn.map((d) => [words(d), d.rows[0][1].span])).toEqual([[[['A', '', ''], ['1', '95%', 'x']], 2]]);
  });
});
