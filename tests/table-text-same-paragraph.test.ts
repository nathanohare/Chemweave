// @vitest-environment jsdom
//
// Tables that share their paragraph with text (Backspace at the start of the line after a table
// joins them), and tables inside text boxes: saved and opened again with nothing left out.

import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { readDocx, writeDocx, type DocxDeps } from '../src/io/docx';
import { readRtf, writeRtf } from '../src/io/rtf';
import { readOdt, writeOdt } from '../src/io/odt';
import { newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';
import * as rt from '../src/richtext';
import { listInfo } from '../src/text/paragraphs';
import type { ParaStyle, TextRun } from '../src/model';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const deps: DocxDeps = { async picture() { return { png: PNG, w: 10, h: 10 }; }, async svgToPng() { return PNG; } };

const table = (text: string | TextRun[]): DocObject => ({
  kind: 'table',
  table: { cols: [100, 100], rows: [[{ runs: typeof text === 'string' ? [{ text }] : text }, { runs: [{ text: 'yield' }] }]], head: 0, lines: 'grid' },
});
const T = (id: number) => objectRun(id, {});
const docOf = (runs: TextRun[], objects: Record<number, DocObject>, paras?: ParaStyle[]): DocText => {
  const n = rt.plainText(runs).split('\n').length;
  return { ...newDocument(), runs, paras: paras ?? Array.from({ length: n }, () => ({})), objects };
};

/** The text as its paragraphs, a table as [its first cell], a text box as {its text}. */
function shape(d: Pick<DocText, 'objects'>, runs: TextRun[]): string {
  return runs.map((r) => {
    const o = r.obj !== undefined ? d.objects[r.obj] : undefined;
    if (o?.kind === 'table') return `[${shape(d, o.table.rows[0][0].runs)}]`;
    if (o?.kind === 'textbox') return `{${shape(d, o.runs)}}`;
    return r.text;
  }).join('');
}
const partOf = async (d: DocText, name = 'word/document.xml') => strFromU8(unzipSync(await writeDocx(d, deps))[name]);
const again = async (d: DocText) => (await readDocx(await writeDocx(d, deps))).doc;
const words = (s: string) => s.split('\n').filter((x) => x.trim()).join('|');

describe('a table in a paragraph with text, saved as .docx', () => {
  it('keeps the table and the text after it', async () => {
    const d = await again(docOf([{ text: 'Before\n' }, T(1), { text: 'after the table\nLast' }], { 1: table('aspirin') }));
    expect(words(shape(d, d.runs))).toBe('Before|[aspirin]|after the table|Last');
  });

  it('keeps several tables with text before, between and after them, in order', async () => {
    const d = await again(docOf([{ text: 'one' }, T(1), T(2), { text: 'two' }, T(3), { text: 'three' }], { 1: table('a'), 2: table('b'), 3: table('c') }));
    expect(words(shape(d, d.runs))).toBe('one|[a]|[b]|two|[c]|three');
  });

  it('keeps the paragraph\'s page break, bookmark and list number once, on the first part that has them', async () => {
    const x = await partOf(docOf([{ text: 'Intro\n' }, { text: 'item' }, T(1), { text: 'more\nnext' }], { 1: table('a') }, [{}, { pageBreak: true, marks: ['spot'], list: 'number' }, { list: 'number' }]));
    expect(x.match(/<w:pageBreakBefore\/>|<w:br w:type="page"\/>/g)).toHaveLength(1);
    expect(x.match(/w:name="spot"/g)).toHaveLength(1);
    const d = await again(docOf([{ text: 'item' }, T(1), { text: 'more\nnext' }], { 1: table('a') }, [{ list: 'number' }, { list: 'number' }]));
    const at = rt.plainText(d.runs).split('\n').map((t, i) => ({ t, p: d.paras[i] }));
    // (the text after the table stays in the item, with no number of its own, and the next item is 2)
    const more = at.find((a) => a.t === 'more')!.p;
    expect(more.list === undefined || more.cont).toBe(true);
    expect(more.list || more.indent).toBeTruthy();
    expect(listInfo(d.paras).filter((x, i) => d.paras[i].list === 'number' && !d.paras[i].cont && x).map((x) => x!.n)).toEqual([1, 2]);
  });

  it('keeps a table with text beside it in a table cell', async () => {
    const d = await again(docOf([T(1)], { 1: table([{ text: 'in cell ' }, T(2), { text: ' rest' }]), 2: table('inner') }));
    expect(shape(d, d.runs)).toMatch(/\[in cell\s*\n\[inner\]\n\s*rest\]/);
  });

  it('keeps a table with text beside it in a header', async () => {
    const d = docOf([{ text: 'Body' }], { 1: table('logo cell') });
    d.hf = { ...d.hf, bodies: { header: { runs: [{ text: 'Example Lab' }, T(1), { text: 'Report' }] } } };
    const got = await again(d);
    expect(words(shape(got, got.hf.bodies!.header!.runs))).toBe('Example Lab|[logo cell]|Report');
  });

  it('keeps two tables next to each other in a header apart, which Word would join into one', async () => {
    const d = docOf([{ text: 'Body' }], { 1: table('a'), 2: table('b') });
    d.hf = { ...d.hf, bodies: { header: { runs: [{ text: 'Example Lab' }, T(1), T(2), { text: 'Report' }] } } };
    const parts = unzipSync(await writeDocx(d, deps));
    const x = strFromU8(parts[Object.keys(parts).find((k) => /word\/header\d*\.xml$/.test(k) && strFromU8(parts[k]).includes('<w:tbl>'))!]);
    expect(x.match(/<w:tbl>/g)).toHaveLength(2);
    expect(x).not.toContain('</w:tbl><w:tbl>');
  });

  it('gives a contents line after such a paragraph its own page number', async () => {
    const d = docOf([T(1), T(2), { text: 'text\nResults' }], { 1: { kind: 'toc', levels: 3 } as DocObject, 2: table('a') }, [{}, { style: 'Heading1' }]);
    const x = strFromU8(unzipSync(await writeDocx(d, { ...deps, pages: () => ['1', '7'] }))['word/document.xml']);
    expect(x).toMatch(/Results<\/w:t>(?:(?!<\/w:p>)[\s\S])*<w:t[^>]*>7<\/w:t>/);
  });

  it('starts the next section where it started', async () => {
    const base = newDocument();
    const d = docOf([T(1), { text: 'text\nLandscape' }], { 1: table('a') }, [{}, { section: { kind: 'nextPage', page: { ...base.page, w: base.page.h, h: base.page.w } } } as ParaStyle]);
    const got = await again(d);
    const at = rt.plainText(got.runs).split('\n').indexOf('Landscape');
    expect(got.paras[at].section?.page?.w).toBeCloseTo(base.page.h);
  });
});

describe('a table inside a text box, saved as .docx', () => {
  const boxed = (runs: TextRun[], more: Record<number, DocObject>) => docOf([T(1), { text: ' body' }], { 1: { kind: 'textbox', runs, w: 220, float: { wrap: 'square', x: 0, y: 0 } } as DocObject, ...more });

  it('keeps the table, with the text above and below it', async () => {
    const d = await again(boxed([{ text: 'Scheme\n' }, T(2), { text: '\nnote' }], { 2: table('aspirin') }));
    expect(shape(d, d.runs)).toContain('{Scheme\n[aspirin]\nnote}');
  });

  it('keeps a table that ends the box, with the paragraph Word needs after it', async () => {
    const d = boxed([T(2)], { 2: table('aspirin') });
    expect(await partOf(d)).toMatch(/<w:txbxContent><w:tbl>[\s\S]*<\/w:tbl><w:p(?:\/>|>[\s\S]*?<\/w:p>)<\/w:txbxContent>/);
    const got = await again(d);
    expect(shape(got, got.runs)).toContain('[aspirin]');
  });

  it('keeps two tables one after the other apart, and the table\'s bookmark', async () => {
    const d = boxed([T(2), { text: '\n' }, T(3)], { 2: table('a'), 3: table('b') });
    (d.objects[1] as { paras?: ParaStyle[] }).paras = [{ marks: ['inbox'] }, {}];
    expect(await partOf(d)).toContain('w:name="inbox"');
    const got = await again(d);
    expect(words(shape(got, got.runs))).toMatch(/\[a\]\|\[b\]/);
  });

  it('keeps a table that shares its paragraph with text', async () => {
    const got = await again(boxed([{ text: 'left' }, T(2), { text: 'right' }], { 2: table('a') }));
    expect(words(shape(got, got.runs))).toContain('left|[a]|right');
  });
});

describe('a table in a paragraph with text, saved in the other document formats', () => {
  const d = () => docOf([{ text: 'one' }, T(1), { text: 'two' }], { 1: table('aspirin') });

  it('is kept in an .rtf', async () => {
    const got = (await readRtf(await writeRtf(d()))).doc;
    expect(words(shape(got, got.runs))).toBe('one|[aspirin]|two');
  });

  it('leaves the text of a cell whose table they cannot hold in one paragraph', async () => {
    const c = docOf([T(1)], { 1: table([{ text: 'in ' }, T(2), { text: 'cell' }]), 2: table('inner') });
    const got = (await readRtf(await writeRtf(c))).doc;
    expect(shape(got, got.runs)).toContain('[in cell]');
  });

  it('is kept in an .odt', async () => {
    const got = (await readOdt(await writeOdt(d()))).doc;
    expect(words(shape(got, got.runs))).toBe('one|[aspirin]|two');
  });
});
