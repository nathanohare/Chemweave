// @vitest-environment jsdom
//
// Code review 1497, RTF: a table's lines, shading, heading rows and merged cells, embedded objects,
// paragraph defaults, the Symbol font and tables inside table cells. Control words as Microsoft's Rich
// Text Format specification 1.9.1 describes them (Table Definitions, Objects, Fields, Font Table).

import { describe, it, expect } from 'vitest';
import { newDocument, type DocObject, type DocText } from '../src/document/document';
import { readRtf, writeRtf } from '../src/io/rtf';
import { itemsToEmf } from '../src/render/emf';
import * as rt from '../src/richtext';
import type { ParaStyle, TableData, TextRun } from '../src/model';

const read = (s: string) => readRtf(Uint8Array.from(s, (c) => c.charCodeAt(0)));
const latin = (u: Uint8Array) => new TextDecoder('latin1').decode(u);
const make = (runs: TextRun[], paras: ParaStyle[], objects: DocText['objects'] = {}): DocText => ({ ...newDocument(), runs, paras, objects });
const tablesOf = (d: DocText): TableData[] => Object.values(d.objects).flatMap((o) => (o.kind === 'table' ? [o.table] : []));
const texts = (t: TableData) => t.rows.map((r) => r.map((c) => rt.plainText(c.runs)));
const withTable = (table: TableData): DocText => make([{ text: '￼', obj: 1 }, { text: '\nEnd' }], [{}, {}], { 1: { kind: 'table', table } });
const save = async (table: TableData) => latin(await writeRtf(withTable(table)));
const again = async (table: TableData) => tablesOf(readRtf(await writeRtf(withTable(table))).doc)[0];
const grid = (rows: string[][], more: Partial<TableData> = {}): TableData => ({ cols: rows[0].map(() => 80), rows: rows.map((r) => r.map((s) => ({ runs: [{ text: s }] }))), head: 0, lines: 'grid', ...more });
const YIELDS = [['Entry', 'Solvent'], ['1', 'THF'], ['2', 'Toluene']];
/** One row of a table as a file has it: its definition, then its cells' text. */
const row = (def: string, cells: string[]) => `\\trowd${def}\\pard\\intbl ${cells.map((c) => `${c}\\cell `).join('')}\\row\n`;
// a 1 × 1 PNG, built in the test (PNG signature, IHDR, IDAT, IEND)
const PNG_HEX = Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('');
const PICT = `{\\pict\\pngblip\\picw1\\pich1\\picwgoal720\\pichgoal720 ${PNG_HEX}}`;

describe('RTF table lines and shading', () => {
  it('saves a table with no lines without any', async () => {
    const t = grid(YIELDS, { lines: 'none' });
    expect(await save(t)).not.toContain('\\clbrdr');
    expect((await again(t)).lines).toBe('none');
  });

  it('saves the ACS rules, and reads them back as ACS lines with the heading row', async () => {
    const t = grid(YIELDS, { lines: 'acs', head: 1 });
    const src = await save(t);
    expect(src).not.toContain('\\clbrdrl');
    expect(src).not.toContain('\\clbrdrr');
    expect(await again(t)).toMatchObject({ lines: 'acs', head: 1 });
  });

  it('reads back ACS rules whose heading rows do not repeat', async () => {
    const t = grid(YIELDS, { lines: 'acs', head: 1, noRepeat: true });
    expect(await save(t)).not.toContain('\\trhdr');
    expect(await again(t)).toMatchObject({ lines: 'acs', head: 1, noRepeat: true });
  });

  it('keeps a cell\'s shading, vertical alignment and own borders', async () => {
    const t = grid(YIELDS);
    t.rows[1][0] = { ...t.rows[1][0], fill: '#ffeeaa', valign: 'center', borders: { bottom: { style: 'double', w: 1.5, color: '#cc0000' } } };
    t.rows[2][1] = { ...t.rows[2][1], valign: 'bottom', borders: { right: { style: 'single', w: 6, color: '#0000cc' } } };
    const got = await again(t);
    expect(got.lines).toBe('grid');
    expect(got.rows[1][0]).toMatchObject({ fill: '#ffeeaa', valign: 'center', borders: { bottom: { style: 'double', w: 1.5, color: '#cc0000' } } });
    expect(got.rows[2][1]).toMatchObject({ valign: 'bottom', borders: { right: { style: 'single', w: 6, color: '#0000cc' } } });
    expect(got.rows[0][0].borders).toBeUndefined();
    // (saved and opened once more, the same)
    expect(await again(got)).toEqual(got);
  });

  it('keeps a line taken away from one cell of a grid', async () => {
    const t = grid(YIELDS);
    t.rows[0][0] = { ...t.rows[0][0], borders: { top: { style: 'none', w: 0, color: '#000000' } } };
    const got = await again(t);
    expect(got.lines).toBe('grid');
    expect(got.rows[0][0].borders?.top?.style).toBe('none');
  });

  it('writes a line no wider than \\brdrw75, a thicker one as \\brdrth', async () => {
    const t = grid([['a']]);
    t.rows[0][0] = { ...t.rows[0][0], borders: { top: { style: 'single', w: 6, color: '#000000' } } };
    expect(await save(t)).toContain('\\clbrdrt\\brdrth\\brdrw60');
  });

  it('saves a table style\'s shading, with its text in the style\'s color', async () => {
    const src = await save(grid(YIELDS, { head: 1, style: 'GridTable4-Accent1' }));
    // (Office's Accent 1, 4472C4)
    expect(src).toContain('\\red68\\green114\\blue196;');
    const got = await again(grid(YIELDS, { head: 1, style: 'GridTable4-Accent1' }));
    expect(got.rows[0][0]).toMatchObject({ fill: '#4472c4', runs: [{ text: 'Entry', bold: true, color: '#ffffff' }] });
  });

  it('reads a row\'s own lines (\\trbrdrt...) for the sides its cells give none for', () => {
    const lines = ['t', 'l', 'b', 'r', 'h', 'v'].map((s) => `\\trbrdr${s}\\brdrs\\brdrw10`).join('');
    const { doc } = read(`{\\rtf1 ${row(`${lines}\\cellx1000\\cellx2000`, ['a', 'b'])}${row(`${lines}\\cellx1000\\cellx2000`, ['c', 'd'])}}`);
    expect(tablesOf(doc)[0].lines).toBe('grid');
    // (rules above, below and between only: \\brdrw15 is 0.75 pt, \\brdrw10 0.5 pt)
    const rules = '\\trbrdrt\\brdrs\\brdrw15\\trbrdrb\\brdrs\\brdrw15\\trbrdrh\\brdrs\\brdrw10';
    const acs = read(`{\\rtf1 ${row(`${rules}\\cellx1000\\cellx2000`, ['a', 'b'])}${row(`${rules}\\cellx1000\\cellx2000`, ['c', 'd'])}}`).doc;
    expect(tablesOf(acs)[0]).toMatchObject({ lines: 'acs', head: 1 });
  });

  it('reads a table with no border words as one with no lines, and a pattern as its mixed color', () => {
    const { doc } = read(`{\\rtf1{\\colortbl;\\red255\\green0\\blue0;}${row('\\clshdng5000\\cellx1000\\clcbpat1\\cellx2000', ['a', 'b'])}}`);
    const t = tablesOf(doc)[0];
    expect(t.lines).toBe('none');
    // (half black on white; the background alone)
    expect(t.rows[0].map((c) => c.fill)).toEqual(['#808080', '#ff0000']);
  });

  it('keeps the lines and shading of merged cells', async () => {
    const t = grid([['a', 'b', 'c'], ['d', 'e', 'f'], ['g', 'h', 'i']]);
    t.rows[0][0] = { ...t.rows[0][0], span: 2, rowSpan: 2, fill: '#dddddd' };
    for (const [r, c] of [[0, 1], [1, 0], [1, 1]]) t.rows[r][c] = { runs: [{ text: '' }] };
    const got = await again(t);
    expect(got.lines).toBe('grid');
    expect(got.rows[0][0]).toMatchObject({ span: 2, rowSpan: 2, fill: '#dddddd' });
    expect(got.rows.flat().some((c) => c.borders)).toBe(false);
  });
});

describe('RTF heading rows', () => {
  it('writes \\trhdr on the heading rows only, and reads it back', async () => {
    const t = grid(YIELDS, { head: 1 });
    expect((await save(t)).match(/\\trhdr/g)).toHaveLength(1);
    const got = await again(t);
    expect(got.head).toBe(1);
    expect(got.noRepeat).toBeUndefined();
  });

  it('counts the leading \\trhdr rows only', () => {
    const { doc } = read(`{\\rtf1 ${row('\\trhdr\\cellx1000', ['a'])}${row('\\trhdr\\cellx1000', ['b'])}${row('\\cellx1000', ['c'])}${row('\\trhdr\\cellx1000', ['d'])}}`);
    expect(tablesOf(doc)[0].head).toBe(2);
  });
});

describe('RTF cells placed by their edges', () => {
  it('puts the cell after a wide merged one over its own column', () => {
    const { doc } = read(`{\\rtf1 ${row('\\cellx1000\\cellx3000\\cellx4000', ['Entry', 'Conditions', 'Yield'])}${row('\\cellx1000\\cellx2000\\cellx3000\\cellx4000', ['1', 'THF', '25 °C', '90%'])}}`);
    const t = tablesOf(doc)[0];
    expect(t.cols).toEqual([50, 50, 50, 50]);
    expect(texts(t)).toEqual([['Entry', 'Conditions', '', 'Yield'], ['1', 'THF', '25 °C', '90%']]);
    expect(t.rows[0][1].span).toBe(2);
  });

  it('makes a column for each edge of any row, not only the widest row\'s', () => {
    const { doc } = read(`{\\rtf1 ${row('\\cellx1000\\cellx4000', ['a', 'b'])}${row('\\cellx3000\\cellx4000', ['c', 'd'])}}`);
    const t = tablesOf(doc)[0];
    expect(t.cols).toEqual([50, 100, 50]);
    expect(t.rows[0][1]).toMatchObject({ span: 2 });
    expect(t.rows[1][0]).toMatchObject({ span: 2 });
    expect(texts(t)).toEqual([['a', 'b', ''], ['c', '', 'd']]);
  });

  it('merges wide cells down only over cells as wide', () => {
    const top = '\\clvmgf\\cellx2000\\cellx3000', more = '\\clvmrg\\cellx2000\\cellx3000';
    const { doc } = read(`{\\rtf1 ${row(top, ['a', 'b'])}${row(more, ['', 'c'])}${row('\\cellx1000\\cellx2000\\cellx3000', ['d', 'e', 'f'])}}`);
    const t = tablesOf(doc)[0];
    expect(t.rows[0][0]).toMatchObject({ span: 2, rowSpan: 2 });
    expect(texts(t)[2]).toEqual(['d', 'e', 'f']);
  });

  it('measures the first column from \\trleft and takes edges a few twips apart as one', () => {
    const { doc } = read(`{\\rtf1 ${row('\\trleft-100\\cellx1000\\cellx2000', ['a', 'b'])}${row('\\trleft-108\\cellx1005\\cellx1995', ['c', 'd'])}}`);
    const t = tablesOf(doc)[0];
    expect(t.cols).toHaveLength(2);
    expect(t.cols[0]).toBeCloseTo(55, 0);
    expect(texts(t)).toEqual([['a', 'b'], ['c', 'd']]);
  });

  it('keeps every cell\'s text where the rows\' edges are damaged or all differ', () => {
    const jagged = Array.from({ length: 200 }, (_, i) => row(`\\cellx${1000 + i * 41}\\cellx${12000 + i * 41}`, [`a${i}`, `b${i}`])).join('');
    const t = tablesOf(read(`{\\rtf1 ${jagged}}`).doc)[0];
    expect(t.cols.length).toBeLessThanOrEqual(63);
    const all = texts(t).flat();
    for (let i = 0; i < 200; i++) { expect(all).toContain(`a${i}`); expect(all).toContain(`b${i}`); }
    // (fewer rows are lined up by their edges, those within 6 points of one another as one: steps of 41 twips, 2.05 points, go 3, 3, 3 and 1 together, twice)
    expect(tablesOf(read(`{\\rtf1 ${jagged.split('\n').slice(0, 10).join('\n')}}`).doc)[0].cols).toHaveLength(8);
    const bad = tablesOf(read(`{\\rtf1 ${row('\\cellx2000\\cellx500\\cellx500\\cellx-9', ['a', 'b', 'c', 'd', 'e'])}${row('\\cellx2000', ['f'])}}`).doc)[0];
    expect(texts(bad)[0]).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(texts(bad)[1][0]).toBe('f');
    expect(bad.cols.every((w) => w > 0 && Number.isFinite(w))).toBe(true);
  });
});

describe('RTF embedded objects', () => {
  const object = (result: string) => `{\\object\\objemb\\objw720\\objh720{\\*\\objclass Excel.Sheet.12}{\\*\\objdata 0105000002000000}${result}}`;
  const pictures = (d: DocText) => Object.values(d.objects).filter((o: DocObject) => o.kind === 'picture');

  it('shows the picture an embedded object has as its result, where it stands', () => {
    const { doc, warnings } = read(`{\\rtf1 Before ${object(`{\\result{\\pard\\plain ${PICT}}}`)} after\\par}`);
    expect(pictures(doc)).toHaveLength(1);
    expect(rt.plainText(doc.runs)).toBe('Before ￼ after');
    expect(warnings).toEqual([expect.stringMatching(/embedded objects.*picture they showed/i)]);
  });

  it('says so when an embedded object has nothing that can be shown', () => {
    const { doc, warnings } = read(`{\\rtf1 A${object('')}B${object('{\\result{\\pict\\wmetafile8 0100}}')}\\par}`);
    expect(rt.plainText(doc.runs)).toBe('AB');
    expect(warnings.some((w) => /embedded objects.*left out/i.test(w))).toBe(true);
  });

  it('keeps an embedded object\'s picture in its table cell and its note', () => {
    const { doc } = read(`{\\rtf1 ${row('\\cellx3000', [`x ${object(`{\\result{\\pard\\plain ${PICT}}}`)}`])}\\pard T{\\footnote n ${object(`{\\result ${PICT}}`)}}\\par}`);
    expect(tablesOf(doc)[0].rows[0][0].runs.some((r) => r.obj !== undefined)).toBe(true);
    const note = Object.values(doc.objects).find((o) => o.kind === 'note');
    expect(note?.kind === 'note' && note.runs.some((r) => r.obj !== undefined)).toBe(true);
    expect(pictures(doc)).toHaveLength(2);
  });

  it('reads objects nested very deep, and one cut short', () => {
    expect(rt.plainText(read(`{\\rtf1 ${'{\\object{\\result '.repeat(5000)}x${'}}'.repeat(5000)}\\par}`).doc.runs)).toBe('x');
    expect(read('{\\rtf1 a{\\object{\\*\\objdata 01').warnings).toHaveLength(1);
  });
});

describe('RTF paragraph settings left out', () => {
  it('saves a paragraph with no alignment, spacing or line of its own as left, 0 and single, as it is shown', async () => {
    const src = latin(await writeRtf(make([{ text: 'Left' }], [{}])));
    const para = /\\pard\\plain[^ ]* \{[^}]*Left/.exec(src)![0];
    expect(para).toContain('\\ql');
    expect(para).not.toMatch(/\\q[jcr]|\\sa|\\sb|\\sl/);
    const d = read(src).doc;
    expect(d.paras[0].align ?? 'left').toBe('left');
    expect(d.paras[0].spaceAfter ?? 0).toBe(0);
    // (what the paragraph does say is kept)
    expect(latin(await writeRtf(make([{ text: 'J' }], [{ align: 'justify', spaceAfter: 8, line: 1.5 }])))).toContain('\\qj\\sa160\\sl360\\slmult1');
  });

  it('adds no space to a table cell\'s paragraph', async () => {
    expect(await save(grid([['a']]))).toMatch(/\\pard\\plain\\intbl\\ql \{?(?:\\f\d+)?(?:\\fs\d+)? ?a/);
  });
});

describe('RTF Symbol font', () => {
  const FONTS = '{\\fonttbl{\\f0\\froman\\fcharset0 Times New Roman;}{\\f3\\ftech\\fcharset2 Symbol;}{\\f4\\fnil\\fcharset2 Wingdings;}}';
  // (the Adobe Symbol encoding: a is alpha, b is beta, B0 is the degree sign, B3 is greater-or-equal, AE is the right arrow)
  it('reads text in the Symbol font as the Greek letters and signs it shows, in the text\'s font', () => {
    const { doc } = read(`{\\rtf1\\ansi\\ansicpg1250\\deff0${FONTS}{\\f3 a}-pinene {\\f3 \\'b3\\'ae\\u-4000?}\\par}`);
    // (U+F060 is Symbol's place 60, the radical extender, which has no letter)
    expect(rt.plainText(doc.runs).startsWith('α-pinene ≥→')).toBe(true);
    expect(doc.runs.some((r) => /symbol/i.test(r.font ?? ''))).toBe(false);
  });

  it('reads a character of the Symbol font written from U+F000', () => {
    // (-3999 is F061, Symbol's a)
    expect(rt.plainText(read(`{\\rtf1\\deff0${FONTS}{\\f3\\u-3999?}\\par}`).doc.runs)).toBe('α');
  });

  it('adds the character of a SYMBOL field that has no result', () => {
    const field = (inst: string, result = '') => `{\\field{\\*\\fldinst SYMBOL ${inst}}{\\fldrslt ${result}}}`;
    const { doc } = read(`{\\rtf1\\deff0${FONTS}${field('98 \\\\f "Symbol" \\\\s 14')}-carotene ${field('0xB0 \\\\f "Symbol"')}C ${field('252 \\\\f Wingdings')}\\par}`);
    expect(rt.plainText(doc.runs)).toBe('β-carotene °C \uf0fc');
    expect(doc.runs[0]).toMatchObject({ text: 'β', size: 14, font: 'Times New Roman' });
    expect(doc.runs.find((r) => r.text.includes('\uf0fc'))?.font).toBe('Wingdings');
  });

  it('does not repeat the character of a SYMBOL field that shows it', () => {
    const { doc } = read(`{\\rtf1\\deff0${FONTS}{\\field{\\*\\fldinst SYMBOL 97 \\\\f "Symbol"}{\\fldrslt{\\f3 a}}}{\\field{\\*\\fldinst SYMBOL 99999999999}{\\fldrslt}}\\par}`);
    expect(rt.plainText(doc.runs)).toBe('α');
  });
});

describe('RTF tables inside table cells', () => {
  it('keeps the inner table\'s cells apart with a tab, and says so', () => {
    const inner = '\\pard\\intbl\\itap2 12\\nestcell 34\\nestcell{\\*\\nesttableprops\\trowd\\cellx500\\cellx1000\\nestrow}{\\nonesttables\\par}';
    const { doc, warnings } = read(`{\\rtf1\\trowd\\cellx2000\\cellx4000 ${inner}\\pard\\intbl\\itap1 tail\\cell z\\cell\\row}`);
    expect(texts(tablesOf(doc)[0])).toEqual([['12\t34\t\ntail', 'z']]);
    expect(warnings).toEqual([expect.stringMatching(/table inside a table cell/i)]);
  });
});

describe('RTF tables: shared and nearly equal edges', () => {
  it('reads thousands of rows with one definition of thousands of cells in little time', () => {
    const def = Array.from({ length: 14000 }, (_, i) => `\\cellx${(i + 1) * 200}`).join('');
    const src = `{\\rtf1 \\trowd${def}${'\\pard\\intbl a\\cell\\row'.repeat(14000)}}`;
    const t0 = performance.now();
    const t = tablesOf(read(src).doc)[0];
    expect(t.rows).toHaveLength(14000);
    expect(t.lines).toBe('none');
    expect(performance.now() - t0).toBeLessThan(8000);
  }, 60000);

  it('takes edges of different rows a few points apart as one column\'s, at its rows\' usual place', () => {
    const { doc } = read(`{\\rtf1 ${row('\\trleft-108\\cellx2000\\cellx4000', ['a', 'b'])}${row('\\trleft0\\cellx2060\\cellx4000', ['c', 'd'])}${row('\\trleft-108\\cellx2000\\cellx4000', ['e', 'f'])}}`);
    const t = tablesOf(doc)[0];
    expect(texts(t)).toEqual([['a', 'b'], ['c', 'd'], ['e', 'f']]);
    // (twips to points: 2108 / 20 and 2000 / 20)
    expect(t.cols).toEqual([105.4, 100]);
  });

  it('keeps a narrow column of its own, without widening the table', () => {
    const { doc } = read(`{\\rtf1 ${row('\\cellx2000\\cellx2080\\cellx4000', ['a', '', 'b'])}${row('\\cellx2040\\cellx4000', ['c', 'd'])}}`);
    const t = tablesOf(doc)[0];
    expect(t.cols).toEqual([100, 4, 96]);
    expect(texts(t)).toEqual([['a', '', 'b'], ['c', 'd', '']]);
  });

  it('lines up cells more coarsely past 63 columns, and says so where that is not enough', () => {
    const many = Array.from({ length: 40 }, (_, i) => row(`\\cellx${1000 + i * 141}\\cellx${12000 + i * 141}`, [`a${i}`, `b${i}`])).join('');
    const got = read(`{\\rtf1 ${many}}`);
    const t = tablesOf(got.doc)[0];
    expect(t.cols.length).toBeLessThanOrEqual(63);
    expect(t.cols.reduce((a, b) => a + b, 0)).toBeGreaterThan(500);
    expect(got.warnings).toEqual([]);
    // rows of 60 cells, each row's edges between those of the one before: no 63 columns hold them
    const dense = (k: number) => row(Array.from({ length: 60 }, (_, i) => `\\cellx${400 + i * 20 + k * 1300}`).join(''), Array.from({ length: 60 }, (_, i) => `r${k}c${i}`));
    const bad = read(`{\\rtf1 ${dense(0)}${dense(1)}${dense(2)}}`);
    expect(bad.warnings).toEqual([expect.stringMatching(/side by side from the left/)]);
    expect(texts(tablesOf(bad.doc)[0])[2][59]).toBe('r2c59');
  });
});

describe('RTF metafile pictures', () => {
  const hexOf = (b: Uint8Array | number[]) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  const bytesOf = (src: string) => Uint8Array.from(atob(src.split(',')[1]), (c) => c.charCodeAt(0));
  const pics = (d: DocText) => Object.values(d.objects).flatMap((o) => (o.kind === 'picture' ? [o] : []));
  // the smallest metafile: META_HEADER ([MS-WMF] 2.3.2.2: type 1, 9 words, version 300h, 12 words in all, no objects, largest record 3), then META_EOF
  const WMF = [1, 0, 9, 0, 0, 3, 12, 0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0];
  const emf = () => itemsToEmf([], { x1: 0, y1: 0, x2: 72, y2: 36 });
  const object = (pict: string) => `{\\object\\objemb{\\*\\objdata 0105}{\\result{\\pard\\plain ${pict}}}}`;

  it('shows an embedded object\'s EMF picture at its size', () => {
    const { doc, warnings } = read(`{\\rtf1 A${object(`{\\pict\\emfblip\\picw2540\\pich1270\\picwgoal1440\\pichgoal720 ${hexOf(emf())}}`)}B\\par}`);
    expect(rt.plainText(doc.runs)).toBe('A￼B');
    expect(pics(doc)[0]).toMatchObject({ w: 72, h: 36 });
    expect(pics(doc)[0].src).toMatch(/^data:image\/x-emf/);
    expect(warnings).toEqual([expect.stringMatching(/picture they showed/)]);
  });

  it('keeps a WMF picture as a file with its size in it, and saves it back the same', async () => {
    // (sizes in hundredths of a millimeter: 2540 is an inch, RTF 1.9.1, Pictures)
    const { doc, warnings } = read(`{\\rtf1 ${object(`{\\pict\\wmetafile8\\picw2540\\pich1270 ${hexOf(WMF)}}`)}\\par}`);
    const [p] = pics(doc);
    expect(p).toMatchObject({ w: 72, h: 36 });
    const file = bytesOf(p.src);
    expect([...file.subarray(0, 4)]).toEqual([0xd7, 0xcd, 0xc6, 0x9a]);
    expect([...file.subarray(22)]).toEqual(WMF);
    // (its checksum: every word of the header, that one too, comes to 0 together)
    const v = new DataView(file.buffer);
    let sum = 0;
    for (let k = 0; k < 22; k += 2) sum ^= v.getUint16(k, true);
    expect(sum).toBe(0);
    expect(warnings.some((w) => /Windows Metafile/.test(w))).toBe(true);
    const saved = await writeRtf(doc);
    expect(latin(saved)).toContain('\\wmetafile8\\picw2540\\pich1270\\picwgoal1440\\pichgoal720');
    expect(pics(readRtf(saved).doc)[0]).toMatchObject({ w: 72, h: 36, src: p.src });
  });

  it('leaves out a metafile that is not one, and keeps the ones after it', () => {
    for (const kind of ['emfblip', 'wmetafile8']) {
      const { doc, warnings } = read(`{\\rtf1 A{\\pict\\${kind}\\picw99999999\\pich-4 0100}B{\\pict\\emfblip\\picw2540\\pich1270 ${hexOf(emf())}}\\par}`);
      expect(rt.plainText(doc.runs)).toBe('AB￼');
      expect(warnings).toHaveLength(1);
    }
  });

  it('says that an object came in as text where that is what it showed', () => {
    const { warnings } = read('{\\rtf1 {\\object\\objemb{\\result x + 1}}\\par}');
    expect(warnings).toEqual([expect.stringMatching(/came in as the text they showed/)]);
  });
});

describe('RTF nested table rows', () => {
  const nested = (props: string) => read(`{\\rtf1\\trowd\\cellx2000\\cellx4000 \\pard\\intbl\\itap2 1\\nestcell 2\\nestcell${props}3\\nestcell 4\\nestcell${props}\\pard\\intbl\\itap1 end\\cell z\\cell\\row}`).doc;
  it('puts each row of a nested table on a line of its own, once', () => {
    const want = [['1\t2\t\n3\t4\t\nend', 'z']];
    const def = '\\trowd\\cellx500\\nestrow';
    expect(texts(tablesOf(nested(`{\\*\\nesttableprops${def}}`))[0])).toEqual(want);
    expect(texts(tablesOf(nested(`{\\*\\nesttableprops${def}}{\\nonesttables\\par}`))[0])).toEqual(want);
    expect(texts(tablesOf(nested('{\\nonesttables\\par}'))[0])).toEqual(want);
  });

  it('keeps the outer row\'s definition where the nested one is not marked optional', () => {
    const t = tablesOf(nested('{\\nesttableprops\\trowd\\trhdr\\cellx500\\nestrow}'))[0];
    expect(t.cols).toEqual([100, 100]);
    expect(t.head).toBe(0);
    expect(texts(t)).toEqual([['1\t2\t\n3\t4\t\nend', 'z']]);
  });
});

describe('RTF colors that can\'t be read', () => {
  it('writes no shading and no color for one', async () => {
    const t = grid([['a']]);
    t.rows[0][0] = { runs: [{ text: 'a', color: 'nonsense', highlight: 'x' }], fill: 'nonsense' };
    const src = await save(t);
    expect(src).not.toMatch(/\\clcbpat|\\chcbpat|\\cf\d/);
  });
});

describe('RTF Symbol text in fields and lists', () => {
  const FONTS = '{\\fonttbl{\\f0\\froman\\fcharset0 Times New Roman;}{\\f3\\ftech\\fcharset2 Symbol;}}';
  const xeOf = (inst: string) => read(`{\\rtf1\\deff0${FONTS}x{\\field{\\*\\fldinst ${inst}}{\\fldrslt}}\\par}`).doc.paras[0].xe;
  it('keeps the letters of an index entry in the Symbol font or a SYMBOL field', () => {
    expect(xeOf('XE "{\\f3 a}-pinene"')).toEqual([{ main: 'α-pinene' }]);
    expect(xeOf('{\\f3 XE "b"}')).toEqual([{ main: 'β' }]);
    expect(xeOf('XE "{\\field{\\*\\fldinst SYMBOL 97 \\\\f "Symbol" \\\\s 12}{\\fldrslt{\\f3 a}}}-pinene"')).toEqual([{ main: 'α-pinene' }]);
  });

  it('reads a list number\'s letters once, in its own font', () => {
    const { doc } = read(`{\\rtf1\\deff0${FONTS}\\pard\\ls9{\\f3{\\listtext\\pard\\plain\\f0 a)\\tab}b}\\par}`);
    expect(rt.plainText(doc.runs)).toBe('a)\tβ');
  });

  it('takes no size of a SYMBOL field past Word\'s largest', () => {
    expect(read(`{\\rtf1\\deff0${FONTS}{\\field{\\*\\fldinst SYMBOL 98 \\\\f "Symbol" \\\\s 9999}{\\fldrslt}}\\par}`).doc.runs[0].size).toBe(1638);
  });
});

describe('RTF tables next to each other, and page breaks before tables', () => {
  const T = (s: string): DocObject => ({ kind: 'table', table: grid([[s, 'x']]) });
  const two = (more: ParaStyle = {}): DocText => make([{ text: '￼', obj: 1 }, { text: '\n' }, { text: '￼', obj: 2 }, { text: '\nEnd' }], [{}, more, {}], { 1: T('a'), 2: T('b') });
  const shape = (d: DocText) => ({ text: rt.plainText(d.runs), tables: tablesOf(d).map((t) => texts(t)) });

  it('keeps two tables next to each other two tables, the same after each save', async () => {
    let d = two();
    for (let k = 0; k < 3; k++) {
      d = readRtf(await writeRtf(d)).doc;
      expect(shape(d)).toEqual({ text: '￼\n￼\nEnd', tables: [[['a', 'x']], [['b', 'x']]] });
    }
  });

  it('keeps two tables next to each other in a header', async () => {
    let d: DocText = make([{ text: 'Body' }], [{}], { 1: T('a'), 2: T('b') });
    d = { ...d, hf: { ...d.hf, bodies: { header: { runs: [{ text: '￼', obj: 1 }, { text: '\n' }, { text: '￼', obj: 2 }] } } } };
    for (let k = 0; k < 3; k++) {
      d = readRtf(await writeRtf(d)).doc;
      expect(rt.plainText(d.hf.bodies!.header!.runs).trimEnd()).toBe('￼\n￼');
      expect(tablesOf(d)).toHaveLength(2);
    }
  });

  it('takes off only the small paragraph between two tables, not one of the text\'s own or a small one elsewhere', () => {
    const one = row('\\cellx1000', ['a']), small = '\\pard\\sl-20\\slmult0\\fs2\\par ';
    expect(rt.plainText(read(`{\\rtf1 ${one}${small}${one}\\pard\\fs24 e\\par}`).doc.runs)).toBe('￼\n￼\ne');
    expect(rt.plainText(read(`{\\rtf1 ${one}\\pard\\par ${one}\\pard e\\par}`).doc.runs)).toBe('￼\n\n￼\ne');
    expect(rt.plainText(read(`{\\rtf1 ${one}${small}\\pard\\fs24 e\\par}`).doc.runs)).toBe('￼\n\ne');
    expect(rt.plainText(read(`{\\rtf1 ${one}${small}\\sect\\sectd ${one}\\pard e\\par}`).doc.runs).split('￼')).toHaveLength(3);
  });

  it('keeps a page break before a table', async () => {
    let d: DocText = make([{ text: 'Up\n' }, { text: '￼', obj: 1 }, { text: '\nEnd' }], [{}, { pageBreak: true }, {}], { 1: T('a') });
    for (let k = 0; k < 2; k++) {
      const out = await writeRtf(d);
      expect(latin(out)).toMatch(/\\intbl[^ ]*\\pagebb /);
      d = readRtf(out).doc;
      expect(d.paras.map((p) => !!p.pageBreak)).toEqual([false, true, false]);
      expect(tablesOf(d)[0].rows[0][0].paras?.some((p) => p.pageBreak)).toBeFalsy();
    }
    const got = readRtf(await writeRtf(two({ pageBreak: true }))).doc;
    expect(shape(got).tables).toHaveLength(2);
    expect(got.paras[1].pageBreak).toBe(true);
  });
});

describe('RTF note paragraphs', () => {
  const noteOf = (d: DocText) => Object.values(d.objects).find((o) => o.kind === 'note') as Extract<DocObject, { kind: 'note' }>;
  it('keeps a note\'s own indents, spacing, alignment, tabs and lists', async () => {
    const paras: ParaStyle[] = [{ align: 'center', spaceAfter: 6 }, { indent: 18, firstLine: -9, tabs: [{ pos: 90, kind: 'left' }] }, { soft: true, indent: 18, firstLine: -9, tabs: [{ pos: 90, kind: 'left' }] }, { list: 'bullet', level: 0 }];
    let d = make([{ text: 'See' }, { text: '￼', obj: 1 }], [{ align: 'right' }], { 1: { kind: 'note', runs: [{ text: 'One\nTwo\nmore\nItem' }], paras } });
    for (let k = 0; k < 2; k++) {
      d = readRtf(await writeRtf(d)).doc;
      const n = noteOf(d);
      expect(rt.plainText(n.runs)).toBe('One\nTwo\nmore\nItem');
      expect(n.paras![0]).toMatchObject({ align: 'center', spaceAfter: 6 });
      expect(n.paras![1]).toMatchObject({ indent: 18, firstLine: -9, tabs: [{ pos: 90, kind: 'left' }] });
      expect(n.paras!.map((p) => !!p.soft)).toEqual([false, false, true, false]);
      expect(n.paras![3].list).toBe('bullet');
      expect(d.paras[0].align).toBe('right');
    }
  });

  it('gives each of a note\'s paragraphs its own settings where blank ones start it', () => {
    const n = noteOf(read('{\\rtf1 T{\\footnote \\pard\\qr\\par\\pard\\qc a\\par\\pard\\li360 b}\\par}').doc);
    expect(rt.plainText(n.runs)).toBe('a\nb');
    expect(n.paras).toEqual([{ align: 'center' }, { indent: 18 }]);
  });
});
