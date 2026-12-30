// @vitest-environment jsdom
//
// Damaged Word files (the list of the document's own links, lengths of any size), a deleted paragraph in a table put in
// with changes tracked, a table in an OpenDocument header, and form fields in the cell of a deleted table.
// no source needed: no chemistry values

import { strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';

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
import { readOdt, zipFiles } from '../src/io/odt';
import { htmlToRich } from '../src/text/html';
import { parseHtmlTable } from '../src/io/table-clip';
import { tablesIn } from '../src/ui/doc-mode';
import { readDocx } from '../src/io/docx';
import { writeDocx } from '../src/io/docx-write';
import { Doc } from '../src/model';
import type { TableData, TextRun } from '../src/model';

const words = (t: { runs: { text: string }[] }) => t.runs.map((r) => r.text).join('');
const u8 = (s: string) => new Uint8Array(strToU8(s));
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PKG = 'http://schemas.openxmlformats.org/package/2006';
const W = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}"`;
/** A Word file of this body (ECMA-376 part 1), with the list of the document's links as given. */
const word = (body: string, rels = `<Relationships xmlns="${PKG}/relationships"/>`, more: Record<string, Uint8Array> = {}) => new Uint8Array(zipSync({
  '[Content_Types].xml': u8(`<Types xmlns="${PKG}/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/></Types>`),
  '_rels/.rels': u8(`<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`),
  'word/document.xml': u8(`<w:document ${W}><w:body>${body}</w:body></w:document>`),
  'word/_rels/document.xml.rels': u8(rels),
  ...more,
}));
const who = { author: 'Researcher', date: '2026-01-02T03:04:05Z' }, put = revText({ kind: 'ins', ...who }), cut = revText({ kind: 'del', ...who });

describe('a damaged Word file', () => {
  it('opens when the list of the document\'s own links is damaged', async () => {
    const got = await readDocx(word('<w:p><w:hyperlink r:id="rId7"><w:r><w:t>Text</w:t></w:r></w:hyperlink></w:p><w:sectPr/>', '<Relationships><broken'));
    expect(words(got.doc)).toContain('Text');
    expect(got.warnings.join()).toMatch(/links and pictures of this file/);
    // (no settings are found, which hold Restrict Editing)
    expect(got.warnings.join()).toMatch(/settings of this file are missing/);
  });
  it('has its styles, notes and Restrict Editing when that list is damaged', async () => {
    const got = await readDocx(word('<w:p><w:pPr><w:pStyle w:val="Big"/></w:pPr><w:r><w:t>Text</w:t></w:r><w:r><w:footnoteReference w:id="2"/></w:r></w:p><w:sectPr/>', '<Relationships><broken', {
      'word/styles.xml': u8(`<w:styles ${W}><w:style w:type="paragraph" w:styleId="Big"><w:name w:val="Big"/><w:rPr><w:b/></w:rPr></w:style></w:styles>`),
      'word/settings.xml': u8(`<w:settings ${W}><w:documentProtection w:edit="readOnly" w:enforcement="1"/></w:settings>`),
      'word/footnotes.xml': u8(`<w:footnotes ${W}><w:footnote w:id="2"><w:p><w:r><w:t>Note text</w:t></w:r></w:p></w:footnote></w:footnotes>`),
    }));
    expect(got.doc.protect?.edit).toBe('readOnly');
    expect(JSON.stringify(got.doc)).toContain('Note text');
    expect(JSON.stringify(got.doc.styles)).toContain('Big');
    expect(got.warnings.join()).not.toMatch(/settings of this file are missing/);
  });
  it('has them too when that list says nothing that can be read, and is told so', async () => {
    const settings = { 'word/settings.xml': u8(`<w:settings ${W}><w:documentProtection w:edit="readOnly" w:enforcement="1"/></w:settings>`) };
    const got = await readDocx(word('<w:p/><w:sectPr/>', `<Relationships><Relationship Id="rId1" Type="${REL}/settings" Target="settings.xml"/></Relationships>`, settings));
    expect(got.doc.protect?.edit).toBe('readOnly');
    expect(got.warnings.join()).toMatch(/links and pictures of this file/);
    // (a file with nothing to list is whole)
    expect((await readDocx(word('<w:p/><w:sectPr/>'))).warnings).toEqual([]);
  });
  it('says that a structure may have been changed in Word when its picture is no longer in the file', async () => {
    const c = new Doc();
    c.edit('Draw', () => c.addBond(c.addAtom(0, 0).id, c.addAtom(14, 0).id));
    const t = { ...newDocument(), runs: [objectRun(1)], paras: [{}], objects: { 1: { kind: 'drawing', contents: c.contents(), w: 20, h: 20 } } } as never as DocText;
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    const files = unzipSync(await writeDocx(t, { picture: async () => ({ png, w: 20, h: 20 }), svgToPng: async () => png, smiles: async () => 'CC' } as never));
    files['word/_rels/document.xml.rels'] = u8('<Relationships><broken');
    const same = await readDocx(new Uint8Array(zipSync(files)));
    expect(Object.values(same.doc.objects).map((o) => o.kind)).toEqual(['drawing']);
    expect(same.warnings.join()).not.toMatch(/may have been changed in Word/);
    for (const k of Object.keys(files)) if (k.includes('/media/')) files[k] = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 9, 9]);
    const other = await readDocx(new Uint8Array(zipSync(files)));
    expect(other.warnings.join()).toMatch(/may have been changed in Word/);
  });
  it('has a page border of a width when its own is no number', async () => {
    const { doc } = await readDocx(word('<w:p/><w:sectPr><w:pgBorders><w:top w:val="single" w:sz="abc"/></w:pgBorders></w:sectPr>'));
    expect(doc.pageBorder?.width).toBe(0.25);
  });
  it('has no character spacing, raised text, cell margin, column gap, border or row larger than Word\'s own largest', async () => {
    const big = '2147483647';
    const { doc } = await readDocx(word(`<w:p><w:pPr><w:framePr w:w="${big}" w:hSpace="${big}" w:wrap="around" w:vAnchor="text" w:hAnchor="margin" w:xAlign="left"/></w:pPr><w:r><w:rPr><w:spacing w:val="${big}"/><w:position w:val="-${big}"/></w:rPr><w:t>x</w:t></w:r></w:p>
      <w:tbl><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="${big}"/></w:tblBorders><w:tblCellMar><w:left w:w="${big}" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid><w:tr><w:trPr><w:trHeight w:val="${big}"/></w:trPr><w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/><w:tcBorders><w:top w:val="single" w:sz="${big}"/></w:tcBorders><w:tcMar><w:left w:w="${big}" w:type="dxa"/></w:tcMar></w:tcPr><w:p/></w:tc></w:tr></w:tbl><w:p/>
      <w:sectPr><w:pgBorders><w:top w:val="single" w:sz="${big}" w:space="${big}"/></w:pgBorders><w:cols w:num="2" w:space="${big}"/></w:sectPr>`));
    const lengths: number[] = [];
    const go = (v: unknown): void => { if (typeof v === 'number') lengths.push(Math.abs(v)); else if (v && typeof v === 'object') Object.values(v).forEach(go); };
    go(doc);
    expect(Math.max(...lengths)).toBe(1584);
    expect(lengths.filter((v) => v === 1584).length).toBeGreaterThan(3);
    expect([doc.pageBorder?.width, doc.pageBorder?.space]).toEqual([12, 31]);
  });
});

it('Convert Table to Text leaves no empty line for a deleted paragraph in a cell of an inserted table', () => {
  const lines = (runs: TextRun[], rev: string | null = put, paras: object[] = []) => {
    const o = cellsWith(['']) as never as { table: TableData };
    Object.assign(o.table.rows[0][0], { runs, paras });
    const t = { ...newDocument(), runs: [{ text: 'Before\n' }, { ...objectRun(1), ...(rev ? { rev } : {}) }, { text: '\nAfter' }], paras: [{}, {}, {}], objects: { 1: o } } as never as DocText;
    const got = tableToText(t, 1, 'tab')!.t;
    return { text: words(got).split('\n').slice(1, -1), paras: got.paras.slice(1, -1).map((p) => p.align) };
  };
  expect(lines([{ text: 'One\n' }, { text: 'gone\n', rev: cut }, { text: 'Two' }]).text).toEqual(['One', 'Two']);
  // (the last one, deleted with the mark before it, and the settings of what is left)
  expect(lines([{ text: 'One' }, { text: '\ngone', rev: cut }], put, [{ align: 'right' }, { align: 'center' }])).toEqual({ text: ['One'], paras: ['right'] });
  expect(lines([{ text: 'gone\n', rev: cut }, { text: 'Two' }], put, [{ align: 'right' }, { align: 'center' }])).toEqual({ text: ['Two'], paras: ['center'] });
  // (the bookmarks of both, and still a paragraph of its own when a line break of its text is what was deleted)
  const joined = (paras: object[], runs: TextRun[]) => {
    const o = cellsWith(['']) as never as { table: TableData };
    Object.assign(o.table.rows[0][0], { runs, paras });
    return tableToText({ ...newDocument(), runs: [{ text: 'Before\n' }, { ...objectRun(1), rev: put }, { text: '\nAfter' }], paras: [{}, {}, {}], objects: { 1: o } } as never as DocText, 1, 'tab')!.t.paras.slice(1, -1);
  };
  expect(joined([{ marks: ['a'] }, { marks: ['b'] }], [{ text: 'One' }, { text: '\n', rev: cut }, { text: 'Two' }]).map((p) => p.marks)).toEqual([['a', 'b']]);
  expect(joined([{}, {}, { soft: true }], [{ text: 'One\nTwo' }, { text: '\n', rev: cut }, { text: 'Three' }]).map((p) => !!p.soft)).toEqual([false, false]);
  // (thousands of them: gone through once)
  const many = Array.from({ length: 8000 }, () => [{ text: 'x' , rev: cut }, { text: '\n', rev: cut }]).flat(), from = performance.now();
  expect(joined(Array.from({ length: 8000 }, (_, k) => ({ xe: [{ text: `Entry ${k}` }] })), many).flatMap((p) => p.xe ?? [])).toHaveLength(8000);
  expect(performance.now() - from).toBeLessThan(4000);
  // (only its text deleted: the empty paragraph is still there; and in a table that is not new, the deletion stays tracked)
  expect(lines([{ text: 'One\n' }, { text: 'gone', rev: cut }, { text: '\nTwo' }]).text).toEqual(['One', '', 'Two']);
  expect(lines([{ text: 'One\n' }, { text: 'gone\n', rev: cut }, { text: 'Two' }], null).text).toEqual(['One', 'gone', 'Two']);
});

it('a form field in a cell of a deleted table is not filled in with a click', async () => {
  const filled = async (rev?: string, nested = false) => {
    const cell = cellsWith(['Name', '']) as never as { table: TableData };
    cell.table.rows[0][1].runs = [objectRun(3)];
    const outer = cellsWith(['']) as never as { table: TableData };
    outer.table.rows[0][0].runs = [objectRun(1)];
    const { dm, f } = await docMode({ runs: [{ ...objectRun(nested ? 2 : 1), ...(rev ? { rev } : {}) }, { text: '\nend' }], paras: [{}, {}], protect: protection('forms', ''), objects: { 1: cell as never, ...(nested ? { 2: outer as never } : {}), 3: { kind: 'form', type: 'text', name: 'Box' } as never } });
    const v = (dm as never as { view: { scroller: HTMLElement; setZoom(z: number): void; toScreen(x: number, y: number): { x: number; y: number } } }).view;
    Object.defineProperty(v.scroller, 'clientWidth', { value: 1600, configurable: true });
    Object.defineProperty(v.scroller, 'clientHeight', { value: 1200, configurable: true });
    v.scroller.setPointerCapture = v.scroller.releasePointerCapture = () => {};
    v.setZoom(1);
    const tb = f.layout().tables.get(1)!, at = { x: tb.rows[0].x, y: tb.rows[0].y, w: tb.xs[tb.xs.length - 1] }, s = v.toScreen(at.x + at.w / 2 + 10, at.y + 8);
    v.scroller.dispatchEvent(new MouseEvent('pointerdown', { clientX: s.x, clientY: s.y, button: 0, bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 5));
    return (f.t.objects[3] as { value?: string }).value;
  };
  expect(await filled()).toBe('Researcher');
  expect(await filled(cut)).toBeUndefined();
  // (nor in a table that is in a cell of one)
  expect(await filled(undefined, true)).toBe('Researcher');
  expect(await filled(cut, true)).toBeUndefined();
}, 60_000);

it('a table in an OpenDocument header is as tall as the styles its cells and rows inherit make it', () => {
  const ns = ['office', 'style', 'text', 'table'].map((n) => `xmlns:${n}="urn:oasis:names:tc:opendocument:xmlns:${n}:1.0"`).join(' ') + ' xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"';
  // (OpenDocument 1.3 part 3, 16.4 and 19.615: a parent style, and a row's style for its cells)
  const auto = '<style:style style:name="c" style:family="table-cell"><style:table-cell-properties fo:padding="5pt"/></style:style><style:style style:name="c2" style:family="table-cell" style:parent-style-name="c"/><style:style style:name="r" style:family="table-row"><style:table-row-properties style:min-row-height="40pt"/></style:style><style:style style:name="r2" style:family="table-row" style:parent-style-name="r"/><style:style style:name="r0" style:family="table-row" style:parent-style-name="r"><style:table-row-properties style:min-row-height="0pt"/></style:style><style:style style:name="c3" style:family="table-cell" style:parent-style-name="c"><style:table-cell-properties fo:padding-top="1pt"/></style:style><style:style style:name="round" style:family="table-row" style:parent-style-name="round"/>';
  const top = (row: string, cell: string) => {
    const styles = `<office:document-styles ${ns}><office:automatic-styles>${auto}<style:page-layout style:name="pm1"><style:page-layout-properties fo:page-width="612pt" fo:page-height="792pt" fo:margin-top="36pt" fo:margin-bottom="72pt"/><style:header-style><style:header-footer-properties fo:min-height="0pt"/></style:header-style></style:page-layout></office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="pm1"><style:header><table:table><table:table-row ${row}><table:table-cell ${cell}><text:p>Head</text:p></table:table-cell></table:table-row></table:table></style:header></style:master-page></office:master-styles></office:document-styles>`;
    const content = `<office:document-content ${ns}><office:body><office:text><text:p>x</text:p></office:text></office:body></office:document-content>`;
    return readOdt(zipFiles([['mimetype', strToU8('application/vnd.oasis.opendocument.text'), false], ['content.xml', strToU8(content), true], ['styles.xml', strToU8(styles), true]])).doc.page.top;
  };
  const line = top('', '');
  expect(top('', 'table:style-name="c2"')).toBeCloseTo(line + 10, 1);
  expect(top('table:default-cell-style-name="c"', '')).toBeCloseTo(line + 10, 1);
  expect(top('table:style-name="r2"', '')).toBe(36 + 40);
  expect(top('table:style-name="round"', '')).toBe(line);
  // (a side of its own beside those it inherits, and a height of its own, none)
  expect(top('', 'table:style-name="c3"')).toBeCloseTo(line + 6, 1);
  expect(top('table:style-name="r0"', '')).toBe(line);
});

it('pasted text struck through as Word names it is struck through, once or twice', () => {
  const got = htmlToRich('<p><span style="text-line-through:single">a</span><span style="text-line-through:double">b</span><span style="text-line-through:none">c</span><span style="text-decoration:line-through;text-decoration-style:double">d</span></p>')!.runs;
  expect(got.map((r) => [r.text, !!r.strike, !!r.dstrike])).toEqual([['a', true, false], ['b', true, true], ['c', false, false], ['d', true, true]]);
  const kinds = (html: string) => htmlToRich(html)!.runs.map((r) => [!!r.underline, !!r.strike, !!r.dstrike]);
  expect(kinds('<p><span style="text-decoration:underline line-through;text-decoration-style:double">a</span></p>')).toEqual([[true, true, true]]);
  expect(kinds('<p><s style="text-decoration-style:double">a</s></p>')).toEqual([[false, true, true]]);
  // (on a cell too)
  const cells = parseHtmlTable('<table><tr><td style="text-line-through:double">a</td><td style="text-decoration:line-through;text-decoration-style:double">b</td><td>c</td></tr></table>')!;
  expect(cells[0].map((c) => c.runs.map((r) => [!!r.strike, !!r.dstrike]))).toEqual([[[true, true]], [[true, true]], [[false, false]]]);
});

it('a table pasted into a document has the color and lines of the text that it was in', () => {
  const [one, two] = tablesIn('<div style="color: #ff0000"><p>x</p><table><tr><td>a</td></tr></table></div><table><tr><td>b</td></tr></table>').map((h) => parseHtmlTable(h)![0][0].runs[0]);
  expect([one.text, one.color, two.text, two.color]).toEqual(['a', '#ff0000', 'b', undefined]);
});
