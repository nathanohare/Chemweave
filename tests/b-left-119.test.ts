// @vitest-environment jsdom
//
// Leftovers of merged fixes: cells dragged across in a document, names of SD records, arrays worked out from whole columns,
// LAMBDAs in conditional formatting, merged blocks pasted with whole columns, results in brackets, see-through outlines, a 3-D
// pie's first slice and tables in RTF. The compounds are placeholders (3a, 3b); every file is built here.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { docMode, press } from './doc-mode-harness';
import { rig, stubBrowser } from './review-batch12-harness';
import { sdRecords } from '../src/cli/ops';
import { objectRun, type DocObject, type DocText } from '../src/document/document';
import { parseRev } from '../src/document/revisions';
import { splitSdf } from '../src/io/batch-convert';
import { readDocx } from '../src/io/docx';
import { readRtf } from '../src/io/rtf';
import { parseSdf } from '../src/io/sheet-files';
import { readChartXml } from '../src/io/xlsx-chart';
import { readObjects } from '../src/io/xlsx-print';
import type { ParaStyle } from '../src/model';
import type { Range } from '../src/sheet/refs';
import { CellError } from '../src/sheet/values';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { parseValues } from '../src/si/ms-parse';

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; this.dispatchEvent(new Event('close')); };
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

const SLOW = 60000;
const parse = (x: string) => new DOMParser().parseFromString(x, 'application/xml');

describe('cells dragged across in a document', () => {
  type Priv = { startCell(id: number, r: number, c: number): boolean; cellRange: unknown; updateRibbon(): void };
  const open = async () => {
    const table = { kind: 'table', table: { cols: [90, 90, 90], head: 0, rows: [['One', 'Two', 'Three'].map((text) => ({ runs: [{ text }] }))] } } as DocObject;
    const h = await docMode({ runs: [objectRun(1, {}), { text: '\nEnd' }], paras: [{}, {}], objects: { 1: table } }, { flash: () => {} });
    const p = h.dm as never as Priv;
    p.startCell(1, 0, 0);
    p.cellRange = { id: 1, r0: 0, c0: 0, r1: 0, c1: 1 };
    const paras = () => (h.f.t.objects[1] as never as { table: { rows: { paras?: ParaStyle[] }[][] } }).table.rows[0].map((c) => c.paras?.[0] ?? {});
    return { ...h, p, paras };
  };
  it('take a border from the Borders menu, all of them, in one step of Undo', async () => {
    const { dm, paras } = await open();
    dm.run('border-bottom');
    expect(paras().map((p) => !!p.border?.bottom)).toEqual([true, true, false]);
    dm.run('undo');
    expect(paras().map((p) => !!p.border?.bottom)).toEqual([false, false, false]);
    // (from the menu under the button, which runs no command)
    (dm as never as { paragraphs: { bordersMenu(x: number, y: number): void } }).paragraphs.bordersMenu(0, 0);
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"], .popup-menu button, .menu button')].find((b) => /Top Border/.test(b.textContent ?? ''))!.click();
    expect(paras().map((p) => !!p.border?.top)).toEqual([true, true, false]);
  }, SLOW);
  it('take borders from Borders and Shading, all of them', async () => {
    const { dm, paras } = await open();
    dm.run('borders-shading');
    const box = document.querySelector<HTMLInputElement>('dialog [data-field="top"] input')!;
    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    document.querySelector<HTMLFormElement>('dialog form')!.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    await vi.waitFor(() => expect(paras().map((p) => !!p.border?.top)).toEqual([true, true, false]));
  }, SLOW);
  it('take a bullet from the Bullet Library and a Multilevel List, all of them', async () => {
    const { dm, p, paras } = await open();
    dm.run('bulletlib-1');
    expect(paras().map((x) => x.list)).toEqual(['bullet', 'bullet', undefined]);
    p.cellRange = { id: 1, r0: 0, c0: 1, r1: 0, c1: 2 };
    dm.run('multilevel-');
    expect(paras().map((x) => x.list)).toEqual(['bullet', 'number', 'number']);
  }, SLOW);
  it('take tab stops from the Tabs window, all of them, and its default for the document', async () => {
    const { f, dm, p, paras } = await open();
    dm.run('para-tabs');
    const field = (s: string, v: string) => { const i = document.querySelector<HTMLInputElement>(`dialog.tabs-dialog ${s}`)!; i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); };
    field('.tabs-pos input', '1 in');
    [...document.querySelectorAll<HTMLButtonElement>('dialog.tabs-dialog button')].find((b) => b.textContent === 'Set')!.click();
    field('.tabs-default input', '1 in');
    document.querySelector<HTMLFormElement>('dialog.tabs-dialog form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    // (1 in is 72 pt)
    await vi.waitFor(() => expect(paras().map((p) => p.tabs?.map((t) => t.pos))).toEqual([[72], [72], undefined]));
    expect(f.t.defaultTab).toBe(72);
    expect(p.cellRange).toBeTruthy();
    // (one step of Undo)
    dm.run('undo');
    expect([f.t.defaultTab, paras().map((x) => x.tabs)]).toEqual([undefined, [undefined, undefined, undefined]]);
  }, SLOW);
  it('stay chosen when Caps Lock is pressed, and the ribbon follows a key that lets them go', async () => {
    const { ta, p } = await open(), ribbon = vi.spyOn(p, 'updateRibbon');
    press(ta, 'CapsLock');
    press(ta, 'NumLock');
    expect(p.cellRange).toBeTruthy();
    press(ta, 'a', { keyCode: 229 });
    expect(p.cellRange).toBeNull();
    expect(ribbon).toHaveBeenCalled();
  }, SLOW);
});

describe('names of SD records too long for their title line', () => {
  const record = (title: string, items = '') => `${title}\n  Example\n\n  0  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n${items}$$$$\n`;
  const long = (c: string) => `Compound ${c.repeat(90)}`;
  const item = (name: string, v: string) => `> <${name}>\n${v}\n\n`;
  it('are whole in Batch Convert', () => {
    const a = long('x');
    expect(splitSdf(record(a.slice(0, 80), item('Full Name', a)) + record('cut short').replace('M  END\n', '') + record('3b')).map((r) => r.name)).toEqual([a, 'cut short', '3b']);
  });
  it('are looked for once in a file of many records', () => {
    const file = record('3a').repeat(6000);
    let read = 0;
    const was = String.prototype.includes;
    String.prototype.includes = function (this: string, x: string, at?: number) { if (this.length === file.length) read++; return was.call(this, x, at); };
    try { expect(splitSdf(file)).toHaveLength(6000); } finally { String.prototype.includes = was; }
    expect(read).toBeLessThan(5);
  });
  it('do not take the value of a column called Full Name for the name', () => {
    // (3a's Name is the first 80 characters of its Full Name; 3b's Name was cut, so it is whole in an item named after the column)
    const a = long('x'), b = long('y');
    const file = record(a.slice(0, 80), item('Full Name', a)) + record(b.slice(0, 80), item('Full Name', 'mine') + item('Full Name (2)', b));
    expect(parseSdf(file).map((r) => [r.title, r.data])).toEqual([[a.slice(0, 80), [['Full Name', a]]], [b, [['Full Name', 'mine']]]]);
  });
  it('leave another program’s item of that name where only some of its values are a title in full', () => {
    const a = long('x'), other = record(a.slice(0, 80), item('Full Name', a)) + record('3b', item('Full Name', 'Example'));
    expect(parseSdf(other).map((r) => r.data)).toEqual([[['Full Name', a]], [['Full Name', 'Example']]]);
  });
});

describe('an array worked out from whole columns', () => {
  const sheet = () => {
    const wb = new Workbook(['Sheet1']), s = wb.sheet;
    wb.edit('t', () => { ['3', '1', '2'].forEach((v, i) => s.setInput(i, 0, v)); s.setInput(0, 1, '5'); });
    const gives = (f: string) => { wb.edit('t', () => s.setInput(0, 7, `=${f}`)); wb.recalc(); const v = s.value(0, 7); return v instanceof CellError ? v.code : v; };
    return { wb, s, gives };
  };
  // (A:A+1 is 4, 2, 3 and then 1 in each of the empty rows, 1,048,576 in all)
  it('goes on past the cells in use in TAKE', () => {
    const { gives } = sheet();
    expect([gives('SUM(TAKE(A:A+1,5))'), gives('COUNT(TAKE(A:B+1,,1))'), gives('SUM(TAKE(A:A+1,2))')]).toEqual([11, 1048576, 6]);
  });
  it('goes on past them in CHOOSEROWS and CHOOSECOLS, as whole columns do', () => {
    const { gives } = sheet();
    expect([gives('CHOOSEROWS(A:A+1,100)'), gives('COUNT(CHOOSECOLS(A:B+1,2))'), gives('CHOOSEROWS(A:A,100)&"."')]).toEqual([1, 1048576, '.']);
    expect(gives('CHOOSEROWS(A1:A3,4)')).toBe('#VALUE!');
  });
  it('goes on past them in TRANSPOSE', () => {
    const { gives } = sheet();
    expect([gives('COUNT(TRANSPOSE(A:A+1))'), gives('INDEX(TRANSPOSE(A:A+1),1,100)')]).toEqual([1048576, 1]);
    expect([gives('COUNT(TRANSPOSE(A:A+1)+0)'), gives('SUM(TRANSPOSE(A:A+1)*2)')]).toEqual([1048576, 2 * (4 + 2 + 3 + 1048573)]);
  });
  it('goes with a whole row or column turned about by TRANSPOSE', () => {
    const { wb, s, gives } = sheet();
    wb.edit('t', () => { ['a', 'b', 'c'].forEach((v, j) => { s.setInput(9, j, v); s.setInput(10, j, String(j + 1)); }); });
    expect(gives('XLOOKUP("b",TRANSPOSE(10:10),TRANSPOSE(11:11*1))')).toBe(2);
    expect(gives('SUM(TRANSPOSE(11:11*1)*(TRANSPOSE(10:10)="b"))')).toBe(2);
    // (A:A is 3, 1, 2, six empty cells, a, 1: with the letter left out)
    wb.edit('t', () => s.setInput(9, 0, ''));
    expect(gives('SUM(TRANSPOSE(A:A+1)+TRANSPOSE(A:A))')).toBe(1048576 + 7 + 7);
    expect([gives('ROWS(TRANSPOSE(11:11))'), gives('SUM(TRANSPOSE(TRANSPOSE(A:A)))'), gives('TEXTJOIN(",",TRUE,TRANSPOSE(11:11))')]).toEqual([16384, 7, '1,2,3']);
    // (shown only as far as the cells in use, as the row itself is)
    wb.edit('t', () => s.setInput(12, 4, '=TRANSPOSE(11:11)'));
    wb.recalc();
    expect([12, 13, 14, 200].map((r) => s.value(r, 4))).toEqual([1, 2, 3, null]);
  });
  it('goes on past them where a whole row turned into a column spills', () => {
    const { wb, s, gives } = sheet();
    // (1:1+1 is 4, 6 and then 1 in each of the empty columns, 16,384 in all)
    wb.edit('t', () => { s.setInput(0, 7, ''); s.setInput(4, 3, '=TRANSPOSE(1:1+1)'); });
    wb.recalc();
    expect([4, 5, 6, 60, 16387].map((r) => s.value(r, 3))).toEqual([4, 6, 1, 1, 1]);
    wb.edit('t', () => s.setInput(4, 3, '=CHOOSEROWS(TRANSPOSE(1:1+1),50)'));
    expect(s.value(4, 3)).toBe(1);
    wb.edit('t', () => s.setInput(4, 3, ''));
    expect([gives('SUM(TAKE(A:B+1,5,-1))'), gives('COUNT(TAKE(A:B+1,,-1))')]).toEqual([10, 1048576]);
  });
  it('is joined by CONCAT only as far as a cell can hold, with an error after that still found', () => {
    const { wb, s, gives } = sheet();
    let joined = 0;
    const text = 'x'.repeat(20000);
    wb.edit('t', () => { for (let r = 0; r < 6; r++) s.setInput(r, 3, text); });
    expect(gives('CONCAT(D1:D6)')).toBe('#VALUE!');
    wb.edit('t', () => s.setInput(5, 3, '=1/0'));
    expect(gives('CONCAT(D1:D6)')).toBe('#DIV/0!');
    // (numbers are written out only until it is too long)
    wb.edit('t', () => { for (let r = 6; r < 206; r++) s.setInput(r, 3, String(r)); s.setInput(5, 3, text); });
    const was = Number.prototype.toPrecision;
    Number.prototype.toPrecision = function (this: number, d?: number) { joined++; return was.call(this, d); };
    try { gives('CONCAT(D1:D206)'); } finally { Number.prototype.toPrecision = was; }
    expect(joined).toBeLessThan(100);
  });
});

describe('a LET name given a LAMBDA', () => {
  it('is taken in conditional formatting and data validation in brackets, by another name or picked by IF', () => {
    const wb = new Workbook(['Sheet1']), of = (f: string) => wb.formulaUnknown(f, wb.sheet);
    for (const f of ['=LET(g,(LAMBDA(x,x)),g(A1))>0', '=LET(f,LAMBDA(x,x),g,f,g(A1))>0', '=LET(g,IF(B1,LAMBDA(x,x),LAMBDA(x,-x)),g(A1))>0', '=LET(f,LAMBDA(x,x),g,IF(B1,f,(f)),g(A1))>0']) expect([f, of(f)]).toEqual([f, null]);
    // (a name given a number is no function, nor one given what a LAMBDA gives)
    for (const f of ['=LET(g,3,g(A1))>0', '=LET(g,(LAMBDA(x,x))(3),g(A1))>0', '=LET(g,IF(B1,LAMBDA(x,x)(1),3),g(A1))>0']) expect(of(f), f).toContain('G');
  });
});

describe('whole columns pasted lower down', () => {
  const R = (r1: number, c1: number, r2: number, c2: number): Range => ({ r1, c1, r2, c2 });
  it('keep a merged block taller than the cells in use', async () => {
    stubBrowser();
    let held: Record<string, string> = {};
    const { mode, wb } = rig(['Sheet1'], { writeCells: async (own: string, text: string) => { held = { own, text }; }, readCells: async () => held }), s: Sheet = wb.sheet;
    wb.edit('t', () => { s.setInput(0, 0, 'x'); s.setInput(1, 1, 'y'); s.setMerges([R(0, 0, 3, 0)]); });
    mode.view.select(R(0, 0, 1048575, 1), { r: 0, c: 0 });
    await mode.copy(false);
    mode.view.select(R(4, 6, 4, 6), { r: 4, c: 6 });
    await mode.paste(null);
    expect([s.cell(4, 6)?.input, s.merges]).toEqual(['x', [R(0, 0, 3, 0), R(4, 6, 7, 6)]]);
  });
});

describe('an ee, er or dr', () => {
  it('is an ee of the other enantiomer with a true minus after a comma', () => {
    for (const t of ['ee (HPLC), −94%', '85% yield, ee (chiral HPLC), −94%', 'ee (HPLC), −94% (R)', 'ee (HPLC) −94% (S)', 'ee (HPLC), −94% (1R,2S)', 'ee (HPLC), −94% (2S)', 'ee (HPLC), −94% (major)', 'ee (HPLC), −94% (S) enantiomer', 'ee (HPLC), −94% (S)-enantiomer']) expect([t, parseValues(t).ee]).toEqual([t, '−94']);
    expect(parseValues('ee (HPLC), −94% yield')).toEqual({ yield: '94' });
  });
  it('is read in “a dr of 10:1”', () => {
    expect(parseValues('3aa was obtained with a dr of 10:1').dr).toBe('10:1');
    expect(parseValues('3aa was obtained with a dr of 1:2,5.').dr).toBe('1:2.5');
  });
});

describe('files of other programs', () => {
  const A = 'http://schemas.openxmlformats.org/drawingml/2006/main', XDR = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing';
  const clear = '<a:ln w="12700"><a:solidFill><a:srgbClr val="0000FF"><a:alpha val="0"/></a:srgbClr></a:solidFill></a:ln>';
  const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
    + 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" '
    + 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" '
    + 'xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordprocessingGroup"';
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
  const EMU = 12700;
  /** A Letter page with 1 in margins, the body given, and any further parts (with their relationships). */
  function wordFile(body: string, extra: Record<string, string> = {}, rels = ''): Uint8Array {
    return zipSync({
      '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'),
      '_rels/.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}officeDocument" Target="word/document.xml"/></Relationships>`),
      'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`),
      'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W_NS}><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>`),
      ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, strToU8(v)])),
    });
  }
  const xf = (x: number, y: number, w: number, h: number) => `<a:xfrm><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/></a:xfrm>`;
  const shapeDrawing = (wsp: string) => `<w:p><w:r><w:drawing><wp:anchor distT="0" distB="0" distL="114300" distR="114300" simplePos="0" relativeHeight="3" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">`
    + `<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>`
    + `<wp:extent cx="${100 * EMU}" cy="${100 * EMU}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapTopAndBottom/><wp:docPr id="9" name="Shape 9"/><wp:cNvGraphicFramePr/>`
    + `<a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">${wsp}</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>`;
  it('a freeform of Word with a wholly see-through outline or fill has none', async () => {
    const RED = '<a:solidFill><a:srgbClr val="FF0000"/></a:solidFill>';
    const freeform = (ln: string, fill = RED) => `<wps:wsp><wps:cNvPr id="5" name="Freeform 5"/><wps:cNvSpPr/><wps:spPr>${xf(0, 0, 100, 100)}<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst>`
      + `<a:path w="100" h="100"><a:moveTo><a:pt x="0" y="0"/></a:moveTo><a:lnTo><a:pt x="100" y="0"/></a:lnTo><a:lnTo><a:pt x="100" y="100"/></a:lnTo><a:close/></a:path></a:pathLst></a:custGeom>${fill}${ln}</wps:spPr><wps:bodyPr/></wps:wsp>`;
    const read = async (ln: string, fill?: string) => Object.values((await readDocx(wordFile(shapeDrawing(freeform(ln, fill))))).doc.objects).filter((o) => o.kind === 'textbox').map((o) => JSON.stringify(o));
    expect(await read(clear)).toEqual(await read('<a:ln><a:noFill/></a:ln>'));
    // (nor a fill of such a color)
    const line = '<a:ln w="12700"><a:solidFill><a:srgbClr val="0000FF"/></a:solidFill></a:ln>';
    expect(await read(line, RED.replace('"/>', '"><a:alpha val="0"/></a:srgbClr>'))).toEqual(await read(line, '<a:noFill/>'));
    expect(await read(clear.replace('val="0"', 'val="50000"'))).not.toEqual(await read('<a:ln><a:noFill/></a:ln>'));
  });
  it('a shape of Excel with a wholly see-through outline has none', () => {
    const at = (tag: string, n: number) => `<xdr:${tag}><xdr:col>${n}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${n}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:${tag}>`;
    const dr = parse(`<xdr:wsDr xmlns:xdr="${XDR}" xmlns:a="${A}"><xdr:twoCellAnchor>${at('from', 1)}${at('to', 3)}<xdr:sp><xdr:nvSpPr><xdr:cNvPr id="2" name="Rectangle 1"/><xdr:cNvSpPr/></xdr:nvSpPr><xdr:spPr>`
      + `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill>${clear}</xdr:spPr></xdr:sp><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>`);
    const got = readObjects(dr, () => null, (() => ({ from: { row: 1, col: 1, dx: 0, dy: 0 }, w: 100, h: 100, placement: 'twoCell' })) as never, [], () => false);
    expect(got.objects[0]).toMatchObject({ fill: '#ff0000', line: 'none' });
  });
  it('a 3-D pie starts its first slice where its view is turned to (rotY, ECMA-376 Part 1, 21.2.2.157)', () => {
    const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
    const xml = `<c:chartSpace xmlns:c="${C}" xmlns:a="${A}"><c:chart><c:view3D><c:rotX val="30"/><c:rotY val="120"/></c:view3D><c:plotArea><c:layout/><c:pie3DChart><c:varyColors val="1"/>`
      + '<c:ser><c:idx val="0"/><c:order val="0"/><c:val><c:numRef><c:f>Sheet1!$A$1:$A$2</c:f></c:numRef></c:val></c:ser></c:pie3DChart></c:plotArea></c:chart></c:chartSpace>';
    expect(readChartXml(parse(xml), { row: 0, col: 0, dx: 0, dy: 0 }, 300, 200, 1)!.chart).toMatchObject({ kind: 'pie', firstSlice: 120 });
  });
  it('a table of RTF with only a non-breaking space that is not deleted is not taken for deleted', () => {
    const read = (what: string): DocText => readRtf(strToU8(`{\\rtf1\\ansi{\\*\\revtbl {Unknown;}{Researcher;}}\\pard Before\\par\\trowd\\cellx3000\\pard\\intbl ${what}\\cell\\deleted\\revauthdel1\\row\\pard\\plain After\\par}`)).doc;
    const mark = (d: DocText) => parseRev(d.runs.find((r) => r.obj !== undefined && d.objects[r.obj]?.kind === 'table')?.rev)?.kind;
    expect([mark(read('{\\~}')), mark(read('{\\deleted\\revauthdel1 text}'))]).toEqual([undefined, 'del']);
  });
});
