// @vitest-environment jsdom
//
// Word, PowerPoint and Excel files that name a part they don't have, or whose list of the parts' types is damaged: what is lost is said
// (coordinators #2092). The files are built here: written by Chemweave and then damaged, or in code with the element names of ECMA-376 Part 1.
import { describe, expect, it } from 'vitest';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { readXlsx } from '../src/io/xlsx';
import { readDocx } from '../src/io/docx';
import { DAMAGED_KEPT } from '../src/io/kept-parts';

const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const zip = (f: Record<string, string | Uint8Array>) => zipSync(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, typeof v === 'string' ? strToU8(v) : new Uint8Array(v)])));
const rels = (xs: [id: string, type: string, target: string][]) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${xs.map(([id, t, to]) => `<Relationship Id="${id}" Type="${t.includes(':') ? t : `${R}/${t}`}" Target="${to}"/>`).join('')}</Relationships>`;
const TYPES = '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>';
const DEEP = `${'<a>'.repeat(6000)}${'</a>'.repeat(6000)}`;

describe('Word', () => {
  const word = (more: [string, string, string][], parts: Record<string, string> = {}) => readDocx(zip({
    '[Content_Types].xml': TYPES, '_rels/.rels': rels([['r1', 'officeDocument', 'word/document.xml']]), 'word/_rels/document.xml.rels': rels(more),
    'word/document.xml': `<w:document xmlns:w="${W}"><w:body><w:p><w:commentRangeStart w:id="0"/><w:r><w:t>Text</w:t></w:r><w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r></w:p></w:body></w:document>`,
    'word/comments.xml': `<w:comments xmlns:w="${W}"><w:comment w:id="0" w:author="Researcher"><w:p><w:r><w:t>Note</w:t></w:r></w:p></w:comment></w:comments>`,
    ...parts,
  }));
  const COMMENTS: [string, string, string] = ['c', 'comments', 'comments.xml'];
  it('a file with all it names opens without a word', async () => {
    expect((await word([COMMENTS])).warnings).toEqual([]);
  });
  it.each([
    ['theme', 'theme', 'theme/theme1.xml', 'The theme of this file (its theme fonts and colors) was damaged or missing and was left out; the text was read.'],
    ['font list', 'fontTable', 'fontTable.xml', 'The font list of this file was damaged or missing and was left out (the fonts it names are used as the system has them); the text was read.'],
    ['settings', 'settings', 'settings.xml', 'The settings of this file are missing and were left out; the text was read.'],
    ['comment IDs', 'http://schemas.microsoft.com/office/2016/09/relationships/commentsIds', 'commentsIds.xml', 'The exact (UTC) times and lasting IDs of this file\'s comments were damaged or missing and were left out; the comments, their replies and Resolved marks were read.'],
    ['comment times', 'http://schemas.microsoft.com/office/2018/08/relationships/commentsExtensible', 'commentsExtensible.xml', 'The exact (UTC) times and lasting IDs of this file\'s comments were damaged or missing and were left out; the comments, their replies and Resolved marks were read.'],
  ])('a missing %s is said', async (_, type, target, said) => {
    expect((await word([COMMENTS, ['x', type, target]])).warnings).toEqual([said]);
  });
  it('a part nested too deep is not called damaged', async () => {
    const said = 'A part of this file (its styles, settings or notes, say) has things nested too deep to be read and was left out; the text was read.';
    for (const [type, target] of [['styles', 'styles.xml'], ['settings', 'settings.xml']]) expect((await word([COMMENTS, ['x', type, target]], { [`word/${target}`]: DEEP })).warnings, type).toEqual([said]);
  });
  it('a damaged list of the parts\' types is said', async () => {
    for (const types of ['<Types><broken>', DEEP]) {
      const got = await word([COMMENTS], { '[Content_Types].xml': types });
      expect(got.warnings).toEqual([DAMAGED_KEPT]);
      expect(got.doc.runs.map((r) => r.text).join('')).toContain('Text');
    }
  });
});

describe('PowerPoint', () => {
  const deck = async () => {
    const d = Deck.blank(new Doc());
    d.docOf(0).bulk(() => { d.docOf(0).addShape({ kind: 'geo', geo: 'rect', x1: 100, y1: 100, x2: 180, y2: 140 }); });
    return unzipSync(await writePptx({
      size: d.size, master: d.master, settings: { show: { loop: true }, view: { showGuides: true, snapToGrid: true, grid: 7.2, guides: { x: [100], y: [80] } } },
      slides: [{ id: 1, layout: 'blank', doc: d.docOf(0), notes: '', comments: [{ id: 1, author: 'Researcher', date: '2026-01-02T03:04:05Z', text: 'Look here', x: 10, y: 10 }] }],
    } as unknown as Parameters<typeof writePptx>[0], { async picture() { return null; }, async svgToPng() { return new Uint8Array(); } }));
  };
  const without = (f: Record<string, Uint8Array>, which: RegExp, put?: string) => {
    expect(Object.keys(f).some((n) => which.test(n)), String(which)).toBe(true);
    return zip(Object.fromEntries(Object.entries(f).flatMap(([n, b]) => (which.test(n) ? (put === undefined ? [] : [[n, strToU8(put)]]) : [[n, b]]))));
  };
  it('a file with all it names opens without a word', async () => {
    expect(readPptx(zip(await deck())).warnings).toEqual([]);
  });
  it.each([
    ['tags', /^ppt\/tags\//, 'Some of the data Chemweave and other programs keep beside the slides was damaged or missing and was left out; what it belongs to came in as PowerPoint shows it.'],
    ['show settings', /^ppt\/presProps\.xml$/, 'The Set Up Show and print settings of this file were damaged or missing, so the usual ones are used.'],
    ['view settings', /^ppt\/viewProps\.xml$/, 'The view settings of this file (its guides and grid) were damaged or missing, so the usual ones are used.'],
  ])('missing %s are said', async (_, which, said) => {
    expect(readPptx(without(await deck(), which)).warnings).toEqual([said]);
  });
  it('a missing or damaged list of the comments\' authors is said, and the comments are read', async () => {
    const f = await deck();
    for (const put of [undefined, '<broken>']) {
      const got = readPptx(without(f, /^ppt\/(?:commentAuthors|authors)\.xml$/, put));
      expect(got.slides[0].comments?.map((c) => c.text)).toEqual(['Look here']);
      expect(got.warnings).toEqual(['The list of people who wrote this file\'s comments was damaged or missing and was left out; the comments were read without their authors\' names.']);
    }
  });
  it('a damaged list of the parts\' types is said', async () => {
    const got = readPptx(without(await deck(), /^\[Content_Types\]\.xml$/, '<Types><broken>'));
    expect(got.warnings).toEqual([DAMAGED_KEPT]);
    expect(got.slides[0].contents.shapes).toHaveLength(1);
  });
});

describe('Excel', () => {
  const book = (more: Record<string, string>, sheetRels: [string, string, string][] = [], bookRels: [string, string, string][] = [['s1', 'worksheet', 'worksheets/sheet1.xml']]) => readXlsx(zip({
    '[Content_Types].xml': TYPES, '_rels/.rels': rels([['r1', 'officeDocument', 'xl/workbook.xml']]),
    'xl/workbook.xml': `<workbook xmlns="${M}" xmlns:r="${R}"><sheets><sheet name="One" sheetId="1" r:id="s1"/></sheets></workbook>`, 'xl/_rels/workbook.xml.rels': rels(bookRels),
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${M}"><sheetData><row r="1"><c r="A1"><v>7</v></c></row></sheetData></worksheet>`,
    ...(sheetRels.length ? { 'xl/worksheets/_rels/sheet1.xml.rels': rels(sheetRels) } : {}), ...more,
  }));
  const S1: [string, string, string] = ['s1', 'worksheet', 'worksheets/sheet1.xml'];
  it('a file with all it names opens without a word', async () => {
    expect((await book({})).warnings).toEqual([]);
  });
  it.each([['drawing', '../drawings/drawing1.xml'], ['table', '../tables/table1.xml'], ['comments', '../comments1.xml']])('a missing %s part is said once', async (type, target) => {
    const got = await book({}, [['a', type, target]]);
    expect(got.warnings).toEqual(['Some drawings, tables or notes are missing from this file and were left out; the cells were read.']);
    expect(got.book.sheets[0].value(0, 0)).toBe(7);
  });
  it('missing styles and a missing theme are said', async () => {
    expect((await book({}, [], [S1, ['y', 'styles', 'styles.xml'], ['t', 'theme', 'theme/theme1.xml']])).warnings).toEqual([
      'The theme of this file (its theme fonts and colors) was damaged or missing and was left out; the cells were read.',
      'The cell styles of this file (its number formats, fonts, fills and borders) were damaged or missing and were left out; the cells were read.',
    ]);
  });
  it('a sheet no relationship leads to is not called missing', async () => {
    const got = await book({}, [], [['other', 'worksheet', 'worksheets/sheet1.xml']]);
    expect(got.warnings).toEqual(['This file doesn\'t say which of its parts some sheets are in; they were left empty.']);
  });
});
