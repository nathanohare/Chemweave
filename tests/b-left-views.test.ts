// @vitest-environment jsdom
//
// Double lines through and under text, form fields in footnotes, a damaged package list of a Word file, the tags round a
// pasted table, a deleted paragraph before a table in a cell, and the cells of an OpenDocument header by their columns.
// no source needed: no chemistry values

import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { expect, it, vi } from 'vitest';

vi.mock('../src/ui/ask', async (orig) => ({
  ...(await orig<object>()),
  ask: async (_title: string, fields: { name: string; value?: string }[]) => ({ ...Object.fromEntries(fields.map((f) => [f.name, f.value ?? ''])), value: 'Researcher' }),
}));

import { docMode } from './doc-mode-harness';
import { cellsWith } from './c-doc-sweep-2576-harness';
import { newDocument, objectRun, type DocText } from '../src/document/document';
import { protection } from '../src/document/protect';
import { revText } from '../src/document/revisions';
import { tableToText } from '../src/document/table-convert';
import { readDocx, writeDocx } from '../src/io/docx';
import { readOdt } from '../src/io/odt';
import { parseHtmlTable } from '../src/io/table-clip';
import { writeCdxml } from '../src/io/cdxml-write';
import { Doc, type TableData, type TextRun } from '../src/model';
import { bracketsAround } from '../src/objects';
import { isSpectrumPage } from '../src/si/si-import-read';
import { HEADER, typeFromText } from '../src/si/si-import-spectra';
import { drawLayout } from '../src/text/draw';
import { layoutText } from '../src/text/layout';

const words = (t: { runs: { text: string }[] }) => t.runs.map((r) => r.text).join('');
const who = { author: 'Researcher', date: '2026-01-02T03:04:05Z' }, put = revText({ kind: 'ins', ...who }), cut = revText({ kind: 'del', ...who });

it('a form field in a footnote is filled in with a click, and reached with Tab', async () => {
  const note = { kind: 'note', runs: [{ text: 'Name ' }, objectRun(2)] };
  const { dm, f } = await docMode({ runs: [{ text: 'Text' }, { ...objectRun(1), sup: true }, { text: '\nend' }], paras: [{}, {}], protect: protection('forms', ''), objects: { 1: note as never, 2: { kind: 'form', type: 'text', name: 'Box' } as never } });
  const own = dm as never as { indexes: { nextField(back: boolean): boolean; pickedForm(): number | null }; view: { scroller: HTMLElement; setZoom(z: number): void; toScreen(x: number, y: number): { x: number; y: number } } };
  expect([own.indexes.nextField(false), own.indexes.pickedForm()]).toEqual([true, 2]);
  const v = own.view;
  Object.defineProperty(v.scroller, 'clientWidth', { value: 1600, configurable: true });
  Object.defineProperty(v.scroller, 'clientHeight', { value: 1200, configurable: true });
  v.scroller.setPointerCapture = v.scroller.releasePointerCapture = () => {};
  v.setZoom(1);
  const ed = f.box!.ed, lay = ed.layout(), line = lay.lines[0], g = line.pieces[line.pieces.length - 1];
  // (the note closed again: the click opens it)
  (dm as never as { stopBox(): void }).stopBox();
  f.layout();
  const s = v.toScreen(g.x + g.w / 2, line.y - 3);
  v.scroller.dispatchEvent(new MouseEvent('pointerdown', { clientX: s.x, clientY: s.y, button: 0, bubbles: true, cancelable: true }));
  await new Promise((r) => setTimeout(r, 5));
  expect((f.t.objects[2] as { value?: string }).value).toBe('Researcher');
}, 60_000);

it('a Word file opens when the list of the file\'s own parts is damaged', async () => {
  const files = unzipSync(await writeDocx({ ...newDocument(), runs: [{ text: 'Text' }], paras: [{}] }, {} as never));
  files['_rels/.rels'] = strToU8('<Relationships><broken');
  const got = await readDocx(new Uint8Array(zipSync(files)));
  expect(words(got.doc)).toContain('Text');
  expect(got.warnings.join()).toMatch(/list of the parts of this file/);
  expect(got.warnings.join()).not.toMatch(/left out/);
});

it('line numbers of a damaged Word file start at no more than Word\'s own largest', async () => {
  const files = unzipSync(await writeDocx({ ...newDocument(), runs: [{ text: 'Text' }], paras: [{}] }, {} as never));
  files['word/document.xml'] = strToU8(strFromU8(files['word/document.xml']).replace('</w:sectPr>', '<w:lnNumType w:countBy="1e12" w:start="1e12"/></w:sectPr>'));
  const { doc } = await readDocx(new Uint8Array(zipSync(files)));
  // (Word's Line Numbers window: Start at takes 1 to 32,767)
  expect(JSON.stringify(doc)).toMatch(/"start":32767,"countBy":32767/);
});

it('Convert to Text leaves no empty line for a deleted paragraph right before a table in a cell', () => {
  const o = cellsWith(['']) as never as { table: TableData }, inner = cellsWith(['In']) as never as { table: TableData };
  Object.assign(o.table.rows[0][0], { runs: [{ text: 'gone\n', rev: cut }, objectRun(2)] as TextRun[], paras: [{ marks: ['a'] }, {}] });
  const t = { ...newDocument(), runs: [{ text: 'Before\n' }, { ...objectRun(1), rev: put }, { text: '\nAfter' }], paras: [{}, {}, {}], objects: { 1: o, 2: inner } } as never as DocText;
  const got = tableToText(t, 1, 'tab')!.t;
  expect(words(got).split('\n').slice(1, -1)).toEqual(['In']);
  // (its bookmark goes to the table's first line)
  expect(got.paras[1].marks).toEqual(['a']);
});

it('the tags round a pasted table are its text\'s look, and a double strikethrough round it stays double', () => {
  const look = (html: string) => { const { bold, italic, underline, strike, dstrike, color } = parseHtmlTable(html)![0][0].runs[0]; return JSON.parse(JSON.stringify({ bold, italic, underline, strike, dstrike, color })); };
  const cell = '<table><tr><td>x</td></tr></table>';
  expect(look(`<b><i><u>${cell}</u></i></b>`)).toEqual({ bold: true, italic: true, underline: true });
  expect(look(`<font color="#c00000"><s>${cell}</s></font>`)).toEqual({ strike: true, color: '#c00000' });
  expect(look(`<div style="text-decoration:line-through;text-decoration-style:double">${cell}</div>`)).toEqual({ strike: true, dstrike: true });
  expect(look(`<div style="text-decoration:line-through double">${cell}</div>`)).toEqual({ strike: true, dstrike: true });
  expect(look(`<ins style="text-decoration:none">${cell}</ins>`)).toEqual({});
  // (Google Docs puts all it copies in a <b> that is not bold)
  expect(look(`<b style="font-weight:normal">${cell}</b>`)).toEqual({});
});

it('the cells of a table in an OpenDocument header have the room that their columns\' style gives them', () => {
  const ns = ['office', 'style', 'text', 'table'].map((n) => `xmlns:${n}="urn:oasis:names:tc:opendocument:xmlns:${n}:1.0"`).join(' ') + ' xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"';
  const top = (column: string) => {
    const styles = `<office:document-styles ${ns}><office:automatic-styles><style:style style:name="c" style:family="table-cell"><style:table-cell-properties fo:padding="5pt"/></style:style><style:page-layout style:name="pm1"><style:page-layout-properties fo:page-width="612pt" fo:page-height="792pt" fo:margin-top="36pt" fo:margin-bottom="72pt"/><style:header-style><style:header-footer-properties fo:min-height="0pt"/></style:header-style></style:page-layout></office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="pm1"><style:header><table:table><table:table-column table:number-columns-repeated="2"/><table:table-column ${column}/><table:table-row><table:table-cell table:number-columns-spanned="2"/><table:covered-table-cell/><table:table-cell><text:p>Head</text:p></table:table-cell></table:table-row></table:table></style:header></style:master-page></office:master-styles></office:document-styles>`;
    const content = `<office:document-content ${ns}><office:body><office:text><text:p>x</text:p></office:text></office:body></office:document-content>`;
    return readOdt(zipSync({ mimetype: [strToU8('application/vnd.oasis.opendocument.text'), { level: 0 }], 'content.xml': strToU8(content), 'styles.xml': strToU8(styles) })).doc.page.top;
  };
  // (OpenDocument 1.3 part 3, 19.615)
  expect(top('table:default-cell-style-name="c"')).toBeCloseTo(top('') + 10, 1);
});

it('a double strikethrough and a double underline are drawn as two lines', () => {
  const lines = (look: Partial<TextRun>) => {
    const bars: number[] = [];
    const ctx = new Proxy({ fillRect: (_x: number, y: number, _w: number, h: number) => { bars.push(y, y + h); } } as Record<string, unknown>, { get: (o, k: string) => o[k] ?? (() => undefined), set: () => true }) as never as CanvasRenderingContext2D;
    drawLayout(ctx, layoutText({ runs: [{ text: 'Text', ...look }], justify: 'left' } as never, 12, (t, size) => t.length * size * 0.5), 0, 20);
    return bars;
  };
  const apart = (b: number[]) => b.length === 4 && Math.max(b[0], b[2]) > Math.min(b[1], b[3]);
  expect([lines({ strike: true }).length, lines({ underline: true }).length]).toEqual([2, 2]);
  expect([apart(lines({ strike: true, dstrike: true })), apart(lines({ underline: true, ukind: 'double' }))]).toEqual([true, true]);
});

it('a repeat group that only a hydrogen bond crosses names no bond across its brackets in a ChemDraw file', () => {
  const doc = new Doc();
  doc.edit('Draw', () => {
    const c = doc.addAtom(0, 0), o = doc.addAtom(14, 0, 8), w = doc.addAtom(50, 0, 8);
    doc.addBond(c.id, o.id);
    doc.addBond(o.id, w.id, 1, 'hydrogen');
    for (const s of bracketsAround({ x1: -8, y1: -14, x2: 30, y2: 14 }, 'square', { pad: 0 } as never)) doc.addShape(s);
    doc.updateShape([...doc.shapes.keys()][1], { repeat: '3' });
  });
  const x = writeCdxml(doc);
  expect(x).toContain('<bracketedgroup');
  expect(x).not.toContain('<crossingbond');
});

it('a title with gHSQC, DOSY, HETCOR or INADEQUATE names a 2-D spectrum, and the word inadequate none', () => {
  expect(['gHSQC', '1H-13C gHMBC', 'edHSQC', 'DOSY', '1H DOSY NMR', 'HETCOR', 'EXSY', '13C-13C INADEQUATE'].map(typeFromText)).toEqual(Array(8).fill('2D NMR'));
  expect(['1D 13C INADEQUATE', 'The yield was inadequate'].map(typeFromText)).toEqual(['13C', '']);
  expect(HEADER.test('The yield was inadequate')).toBe(false);
  // (and a page with such a title and a picture is a spectrum's)
  const page = (text: string) => isSpectrumPage([{ spans: [{ text, x0: 0, x1: 100, y0: 0, y1: 10, base: 10, size: 10, font: 'Arial', flags: 0 }], base: 10, size: 10 }] as never);
  expect(['gHSQC of 3', 'DOSY of 3', 'The yield was inadequate'].map(page)).toEqual([true, true, false]);
});
