// @vitest-environment jsdom
//
// Excel, .xls and OpenDocument files: Formula Style that stays when turned off, filters whose rows changed in Excel, values with nothing in
// them, dynamic array formulas this program can't read, chemistry cells after a cut or a renamed sheet, chart titles linked to a cell, a
// combo chart all on its second axis, and hidden rows, whole rows and ranges across sheets in .ods files. Every file is built here; the
// numbers are made up.
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { writeCfb } from '../src/io/cfb';
import { excelFromOpenFormula, readOds } from '../src/io/ods';
import { Package, REL } from '../src/io/ooxml';
import { readXls } from '../src/io/xls';
import { readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';
import { chartXml, readChartXml } from '../src/io/xlsx-chart';
import type { Chart, SeriesData } from '../src/sheet/chart';
import { keyOf } from '../src/sheet/refs';
import { newTable } from '../src/sheet/table-styles';
import { newValidation } from '../src/sheet/validation';
import { Workbook } from '../src/sheet/workbook';

const pictures: XlsxPictures = { picture: async () => null };
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const RNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const SHEET = 'xl/worksheets/sheet1.xml';
/** A saved file with some of its parts changed, as another program changes them. */
const changed = (bytes: Uint8Array, change: (xml: string, name: string) => string): Uint8Array =>
  zipSync(Object.fromEntries(Object.entries(unzipSync(bytes)).map(([name, data]) => [name, /\.(?:xml|rels)$/.test(name) ? strToU8(change(strFromU8(data), name)) : new Uint8Array(data)])));
const part = (bytes: Uint8Array, name: string) => strFromU8(unzipSync(bytes)[name]);
/** A file with one sheet, Data, and these shared texts, as Excel writes one. */
function excelFile(sheet: string, texts: string[] = []): Uint8Array {
  const pkg = new Package();
  pkg.relate('', REL.officeDocument, 'xl/workbook.xml');
  pkg.add('xl/workbook.xml', `<workbook xmlns="${MAIN}" xmlns:r="${RNS}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml');
  pkg.relate('xl/workbook.xml', `${RNS}/worksheet`, 'worksheets/sheet1.xml');
  pkg.add(SHEET, `<worksheet xmlns="${MAIN}" xmlns:r="${RNS}">${sheet}</worksheet>`);
  if (texts.length) {
    pkg.relate('xl/workbook.xml', `${RNS}/sharedStrings`, 'sharedStrings.xml');
    pkg.add('xl/sharedStrings.xml', `<sst xmlns="${MAIN}">${texts.map((t) => `<si><t>${t}</t></si>`).join('')}</sst>`);
  }
  return pkg.build();
}
const filled = (inputs: Record<string, string>, names = ['Data']): Workbook => {
  const wb = new Workbook(names);
  wb.build(() => { for (const [at, t] of Object.entries(inputs)) wb.sheet.setInput(Number(at.slice(1)) - 1, at.charCodeAt(0) - 65, t); });
  return wb;
};

describe('Formula Style in an .xlsx file', () => {
  it('leaves nothing lowered once it is turned off after opening', async () => {
    const wb = new Workbook(['Data']);
    wb.build(() => { wb.sheet.setCell(0, 0, { input: 'H2SO4', style: { chem: true } }); wb.sheet.setCell(1, 0, { input: 'K2CO3 (dry)', style: { chem: true }, runs: [{ text: 'K' }, { text: '2' }, { text: 'CO' }, { text: '3 ' }, { text: '(dry)', bold: true }] }); });
    const { book } = await readXlsx(await writeXlsx(wb, pictures)), s = book.sheet;
    expect(s.cell(0, 0)?.style?.chem).toBe(true);
    expect(s.cell(0, 0)?.runs).toBeUndefined();
    // (a part made bold by hand is still bold, and nothing else is kept)
    expect(s.cell(1, 0)?.runs?.filter((r) => r.pos || r.bold)).toEqual([expect.objectContaining({ text: '(dry)', bold: true })]);
  });
  it('lowers what was lowered in a cell with Subscript of its own', async () => {
    const wb = new Workbook(['Data']);
    wb.build(() => wb.sheet.setCell(0, 0, { input: 'H2O', style: { pos: 'sub' } }));
    const file = changed(await writeXlsx(wb, pictures), (xml, name) => (name === 'xl/sharedStrings.xml' ? xml.replace(/<si>.*H2O.*<\/si>/s, '<si><r><t>H</t></r><r><rPr><vertAlign val="subscript"/><sz val="11"/></rPr><t>2</t></r><r><t>O</t></r></si>')
      : name.startsWith('customXml/') ? '<x/>' : xml));
    const cell = (await readXlsx(file)).book.sheet.cell(0, 0);
    expect([cell?.style?.pos, (cell?.runs ?? []).filter((r) => r.pos)]).toEqual(['sub', []]);
  });
  it('is saved the same again', async () => {
    const wb = new Workbook(['Data']);
    wb.build(() => wb.sheet.setCell(0, 0, { input: 'H2SO4', style: { chem: true } }));
    const once = await writeXlsx(wb, pictures), twice = await writeXlsx((await readXlsx(once)).book, pictures);
    expect(part(once, 'xl/sharedStrings.xml')).toContain('subscript');
    expect(part(twice, 'xl/sharedStrings.xml')).toBe(part(once, 'xl/sharedStrings.xml'));
  });
});

describe('Formula Style over text with colors of the theme', () => {
  // (a run's theme color and tint: ECMA-376 Part 1, 18.3.1.15 color; lowered: 18.4.14 vertAlign)
  const run = (t: string, more = '') => `<r><rPr>${more}<sz val="11"/><color theme="4" tint="-0.25"/><rFont val="Calibri"/><family val="2"/><scheme val="minor"/></rPr><t>${t}</t></r>`;
  const LOW = '<vertAlign val="subscript"/>';
  const opened = async (runs: string) => (await readXlsx(changed(excelFile('<sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row></sheetData>', ['x']), (xml, name) => (name === 'xl/sharedStrings.xml' ? xml.replace('<t>x</t>', runs) : xml)))).book;
  it('keeps them on every part when saved, and nothing lowered or slanted once it is off', async () => {
    const book = await opened(run('σ') + run('m', '<i/>' + LOW) + run(' of H') + run('2', LOW) + run('O'));
    expect(book.sheet.cell(0, 0)?.style?.chem).toBe(true);
    const on = part(await writeXlsx(book, pictures), 'xl/sharedStrings.xml');
    expect(on.match(/<color theme="4" tint="-0.25"\/>/g)?.length).toBe(on.match(/<r>/g)?.length);
    expect(on.match(/<vertAlign val="subscript"\/>/g)).toHaveLength(2);
    expect(on).toContain('<i/>');
    book.edit('off', () => book.sheet.setCell(0, 0, { ...book.sheet.cell(0, 0)!, style: { chem: false } }));
    const off = part(await writeXlsx(book, pictures), 'xl/sharedStrings.xml');
    expect(off).toContain('theme="4"');
    expect(off).not.toMatch(/vertAlign|<i\/>/);
  });
});

describe('a filter whose rows changed in Excel', () => {
  const LIST = { A1: 'Ligand', A2: 'PPh3', A3: 'dppf', A4: 'XPhos' };
  const allowed = { kind: 'values' as const, allowed: ['PPh3'] };
  const longer = (bytes: Uint8Array) => changed(bytes, (xml, name) => (/worksheets|tables/.test(name) ? xml.replace(/ref="A1:A4"/g, 'ref="A1:A6"').replace('</sheetData>', '<row r="5"><c r="A5"><v>5</v></c></row><row r="6"><c r="A6"><v>6</v></c></row></sheetData>') : xml));
  it('takes in the rows added to the list there', async () => {
    const wb = filled(LIST);
    wb.build(() => { wb.sheet.setFilter({ range: { r1: 0, c1: 0, r2: 3, c2: 0 }, conditions: { 0: allowed } }); });
    const { book } = await readXlsx(longer(await writeXlsx(wb, pictures)));
    expect(book.sheet.filter?.range.r2).toBe(5);
    expect(book.sheet.filter?.conditions[0]).toMatchObject({ allowed: ['PPh3'] });
  });
  it('but in a file saved before Chemweave kept the rows Excel was given, keeps its own', async () => {
    const wb = filled({ ...LIST, C9: 'a note' });
    wb.build(() => { wb.sheet.setFilter({ range: { r1: 0, c1: 0, r2: 3, c2: 0 }, conditions: { 0: allowed } }); });
    const older = changed(await writeXlsx(wb, pictures), (xml, name) => (name.startsWith('customXml/') ? xml.replace(/&quot;filterTo&quot;:\d+,?/, '') : xml));
    expect((await readXlsx(older)).book.sheet.filter?.range.r2).toBe(3);
  });
  it('and in a table', async () => {
    const wb = filled(LIST), range = { r1: 0, c1: 0, r2: 3, c2: 0 };
    wb.build(() => { wb.sheet.setTables([{ ...newTable(range, []), name: 'Screen' }]); wb.sheet.setFilter({ range, conditions: { 0: allowed } }); });
    const { book } = await readXlsx(longer(await writeXlsx(wb, pictures)));
    expect(book.sheet.tables[0].range.r2).toBe(5);
    expect(book.sheet.filter?.range.r2).toBe(5);
  });
  it('but not data below it that Excel was given with it', async () => {
    const wb = filled({ ...LIST, C9: 'a note' });
    wb.build(() => { wb.sheet.setFilter({ range: { r1: 0, c1: 0, r2: 3, c2: 0 }, conditions: { 0: allowed } }); });
    expect((await readXlsx(await writeXlsx(wb, pictures))).book.sheet.filter?.range.r2).toBe(3);
  });
  it.each([
    // (~* is a * itself, and a * alone any text: Excel's wildcards, ECMA-376 Part 1, 18.3.2.6 customFilter)
    ['*foo~*', { kind: 'compare', op: '=', value: '*foo~*' }],
    ['*foo~~*', { kind: 'contains', text: 'foo~' }],
    ['*foo~~~*', { kind: 'compare', op: '=', value: '*foo~~~*' }],
    ['*a&#10;b*', { kind: 'contains', text: 'a\nb' }],
    ['*foo*', { kind: 'contains', text: 'foo' }],
  ])('reads its test %s', async (val, want) => {
    const { book } = await readXlsx(excelFile(`<sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData><autoFilter ref="A1:A9"><filterColumn colId="0"><customFilters><customFilter val="${val}"/></customFilters></filterColumn></autoFilter>`));
    expect(book.sheet.filter?.conditions[0]).toEqual(want);
  });
});

describe('cells of an .xlsx file', () => {
  it('whose value has nothing in it are empty', async () => {
    const { book } = await readXlsx(excelFile('<sheetData><row r="1"><c r="A1" t="s"><v/></c><c r="B1"><v> </v></c><c r="C1" t="s"><v> </v></c><c r="D1" t="b"><v/></c><c r="E1" t="s"><v>0</v></c><c r="F1"><v>7</v></c></row></sheetData>', ['first']));
    expect([0, 1, 2, 3, 4, 5].map((c) => book.sheet.cell(0, c)?.input)).toEqual([undefined, undefined, undefined, undefined, 'first', '7']);
  });
  it('and are no item of a list kept on a hidden sheet', async () => {
    const wb = filled({ A1: 'x' });
    wb.build(() => wb.sheet.setValidations([newValidation([{ r1: 0, c1: 0, r2: 9, c2: 0 }], { kind: 'list', value1: '"Run 1, repeat", Run 2, Run 3' })]));
    const file = await writeXlsx(wb, pictures), before = (await readXlsx(file)).book.sheet.validations[0].value1;
    let cut = 0;
    const emptied = changed(file, (xml, name) => (name.includes('worksheets/sheet2') ? xml.replace(/<c r="A2"[^>]*>.*?<\/c>/, () => { cut++; return '<c r="A2" t="b"><v/></c>'; }) : xml));
    expect([cut, before]).toEqual([1, '"Run 1, repeat", Run 2, Run 3']);
    expect((await readXlsx(emptied)).book.sheet.validations[0].value1).toBe('"Run 1, repeat", Run 3');
  });
  it('with a function whose name ends as a chemistry one does go to Excel as formulas', async () => {
    const xml = part(await writeXlsx(filled({ A1: '=ADDIN.MW(A2)', B1: '=1+MW(A2)' }), pictures), SHEET);
    expect(xml).toContain('<f>ADDIN.MW(A2)</f>');
    expect(xml).not.toMatch(/<f>[^<]*1\+MW/);
  });
});

describe('a dynamic array formula Chemweave can\'t read', () => {
  const FILE = excelFile('<sheetData><row r="1"><c r="A1" cm="1"><f t="array" ref="A1">SUM(Runs[a]*Runs[b])</f><v>4</v></c><c r="B1" cm="1"><f t="array" ref="B1">_xlfn.GROUPBY(C2:C3,D2:D3,SUM)</f><v>4</v></c><c r="C1"><f>SUM(Runs[a]*Runs[c])</f><v>4</v></c>' +
    '<c r="D1" cm="1"><f t="array" ref="D1">SUM(Runs[d]*2)</f><v>4</v></c><c r="E1"><f>SUM(Runs[d]*2)</f><v>4</v></c></row></sheetData>');
  const cell = (xml: string, at: string) => xml.slice(xml.indexOf(`<c r="${at}"`)).split('</f>')[0];
  it('is saved as one, so Excel puts no @ in it', async () => {
    const { book } = await readXlsx(FILE);
    book.edit('bold', () => book.sheet.setCell(0, 0, { ...book.sheet.cell(0, 0)!, style: { bold: true } }));
    const xml = part(await writeXlsx(book, pictures), SHEET);
    for (const at of ['A1', 'B1']) { expect(cell(xml, at)).toContain('cm="1"'); expect(cell(xml, at)).toContain(`<f t="array" ref="${at}">`); }
  });
  it('but not an ordinary formula of the file, with the same text or another', async () => {
    const xml = part(await writeXlsx((await readXlsx(FILE)).book, pictures), SHEET);
    expect(cell(xml, 'D1')).toContain('cm="1"');
    for (const at of ['C1', 'E1']) expect(cell(xml, at)).not.toContain('cm=');
  });
  it('is one still after rows go in above it and where it is copied, but not where the same is typed', async () => {
    const { book } = await readXlsx(FILE);
    book.edit('rows', () => book.sheet.insertRows(0, 1));
    book.edit('copy', () => book.sheet.paste({ row: 5, col: 1 }, book.sheet.copy({ r1: 1, c1: 1, r2: 1, c2: 1 })));
    book.edit('type', () => book.sheet.setInput(5, 0, '=SUM(Runs[a]*Runs[b])'));
    const xml = part(await writeXlsx(book, pictures), SHEET);
    for (const at of ['A2', 'B2', 'B6']) expect(cell(xml, at)).toContain(`cm="1"`);
    expect(cell(xml, 'B2')).toContain('GROUPBY(C3:C4,D3:D4,SUM)');
    expect(cell(xml, 'A6')).not.toContain('cm=');
  });
});

describe('chemistry formulas changed in Excel', () => {
  const opened = async (bytes: Uint8Array, r: number, c: number) => {
    const { book, warnings } = await readXlsx(bytes);
    return { input: book.sheet.cell(r, c)?.input, said: warnings.some((w) => w.includes('changed in another program')) };
  };
  it('keep the value Excel shows when a cell of a whole column they read was cut, on a sheet renamed there too', async () => {
    const wb = filled({ A1: '3', A2: '4', A3: '5', C1: '=SUM(Data!A:A)+SIGMA("Cl","meta")*0' });
    const out = await writeXlsx(wb, pictures);
    const cut = (xml: string, name: string) => (name === SHEET ? xml.replace(/<c r="A3"([^>]*)>(.*?)<\/c>/, '<c r="E3"$1>$2</c>') : xml);
    const rename = (xml: string, name: string) => (name === 'xl/workbook.xml' ? xml.replace('name="Data"', 'name="Runs"').replace(/Data!/g, 'Runs!') : xml);
    const left = await opened(changed(out, cut), 0, 2), both = await opened(changed(out, (x, n) => rename(cut(x, n), n)), 0, 2);
    expect(left.said).toBe(true);
    expect(left.input).not.toMatch(/^=/);
    expect(both).toEqual(left);
    // (renamed and nothing cut: the formula, with the new name)
    expect((await opened(changed(out, rename), 0, 2)).input).toBe('=SUM(Runs!A:A)+SIGMA("Cl","meta")*0');
  });
  it('keep it when their own row was taken out after they were cut out of it', async () => {
    const wb = filled({ A1: '3', A3: '5', A7: '9', B3: '=A3+SIGMA("Cl","meta")*0' });
    const out = await writeXlsx(wb, pictures);
    expect(part(out, 'xl/workbook.xml')).toContain('Data!$3:$3');
    // (B3 to B8, then row 3 taken out: B8 is B7, and A3, which it reads, is gone)
    const f = changed(out, (xml, name) => (name === 'xl/workbook.xml' ? xml.replace('Data!$3:$3', 'Data!#REF!') : name === SHEET
      ? xml.replace(/<c r="A3".*?<\/c>/, '').replace(/<row r="3"[^>]*>(<c r="B3".*?<\/c>)<\/row>/, '').replace(/<c r="A7".*?<\/c>/, '').replace('</sheetData>', '<row r="6"><c r="A6"><v>9</v></c></row><row r="7"><c r="A7"><v>9</v></c>' + /<c r="B3".*?<\/c>/.exec(xml)![0].replace('B3', 'B7') + '</row></sheetData>') : xml));
    const got = await opened(f, 6, 1);
    expect(got.input).toBe('5');
    expect(got.said).toBe(true);
    // (and one that reads a block: sorted there, its block went with it; cut and pasted, it didn't. Excel's value is right for both; coordinators #2570)
    const block = filled({ A1: '3', A2: '4', B5: '=SUM(A1:A2)+SIGMA("Cl","meta")*0' });
    const g = changed(await writeXlsx(block, pictures), (xml, name) => (name === 'xl/workbook.xml' ? xml.replace('Data!$5:$5', 'Data!#REF!') : name === SHEET
      ? xml.replace(/<row r="5"[^>]*>(<c r="B5".*?<\/c>)<\/row>/, (_, c: string) => `<row r="7">${c.replace('B5', 'B7')}</row>`) : xml));
    const sum = await opened(g, 6, 1);
    expect(sum.input).toBe('7');
    expect(sum.said).toBe(true);
  });
});

describe('charts of an .xlsx file', () => {
  const xmlOf = (t: string) => new DOMParser().parseFromString(t, 'application/xml');
  const at = { row: 0, col: 0, dx: 0, dy: 0 };
  const C = 'xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
  it('keep the words of titles linked to a cell', () => {
    // (c:tx with a c:strRef and its cached text: ECMA-376 Part 1, 21.2.2.214 and 21.2.2.201)
    const linked = (...t: string[]) => `<c:title><c:tx><c:strRef><c:f>Data!$A$1</c:f><c:strCache><c:ptCount val="${t.length}"/>${t.map((x, i) => `<c:pt idx="${i}"><c:v>${x}</c:v></c:pt>`).join('')}</c:strCache></c:strRef></c:tx><c:overlay val="0"/></c:title>`;
    const chart = readChartXml(xmlOf(`<c:chartSpace ${C}><c:chart>${linked('Yield_a (%)')}<c:autoTitleDeleted val="0"/><c:plotArea><c:barChart><c:barDir val="col"/><c:ser><c:idx val="0"/><c:order val="0"/><c:val><c:numRef><c:f>Data!$B$1:$B$2</c:f></c:numRef></c:val></c:ser><c:axId val="1"/><c:axId val="2"/></c:barChart>` +
      `<c:catAx><c:axId val="1"/><c:axPos val="b"/>${linked('Run', 'no.')}<c:crossAx val="2"/></c:catAx><c:valAx><c:axId val="2"/><c:axPos val="l"/><c:crossAx val="1"/></c:valAx></c:plotArea></c:chart></c:chartSpace>`), at, 400, 300, 1)!.chart;
    expect(chart.title).toBe('Yield\\_a (%)');
    expect(chart.autoTitle).toBeUndefined();
    expect(chart.x.title).toBe('Run no.');
    // (its cells in their order, whatever order a program wrote them in: 21.2.2.138 pt, idx)
    const turned = xmlOf(`<c:chartSpace ${C}><c:chart>${linked('A', 'B').replace(/(<c:pt idx="0">.*?<\/c:pt>)(<c:pt idx="1">.*?<\/c:pt>)/, '$2$1')}<c:plotArea><c:barChart><c:barDir val="col"/><c:ser><c:idx val="0"/><c:order val="0"/><c:val><c:numRef><c:f>Data!$B$1:$B$2</c:f></c:numRef></c:val></c:ser></c:barChart></c:plotArea></c:chart></c:chartSpace>`);
    expect(readChartXml(turned, at, 400, 300, 1)!.chart.title).toBe('A B');
  });
  it('have no first axes, and show the categories, when every series of a combo chart is on the second one', () => {
    const data: SeriesData[] = [0, 1].map((i) => ({ name: `s${i}`, xs: [1, 2], ys: [3, 4], cats: ['a', 'b'] }) as SeriesData);
    const chart = (secondary: boolean[]): Chart => ({ id: 1, kind: 'combo', at, w: 400, h: 300, legend: 'none', x: { title: 'Run' }, y: {}, y2: { title: 'Yield' }, series: secondary.map((s, i) => ({ name: `s${i}`, x: '=Data!$A$1:$A$2', y: '=Data!$B$1:$B$2', as: i ? 'line' : 'column', secondary: s })) } as Chart);
    const axes = (c: Chart) => [...xmlOf(chartXml(c, data)).querySelectorAll('catAx, valAx')].map((a) => [a.querySelector('axId')!.getAttribute('val'), a.querySelector('delete')!.getAttribute('val')]);
    expect(axes(chart([true, true]))).toEqual([['103', '0'], ['104', '0']]);
    expect(chartXml(chart([true, true]), data)).toContain('Run');
    expect(axes(chart([false, true]))).toEqual([['101', '0'], ['102', '0'], ['103', '1'], ['104', '0']]);
    // (opened again, both are on the second axis still)
    expect(readChartXml(xmlOf(chartXml(chart([true, true]), data)), at, 400, 300, 1)!.chart.series.map((s, i) => s.secondary ?? i > 0)).toEqual([true, true]);
  });
});

describe('a combo chart all on its second axis', () => {
  it.each(['line', 'column'])('keeps the first axis it was given for when it is opened again, its first series a %s', async (as2) => {
    const wb = filled({ A1: '1', A2: '2', B1: '3', B2: '4' });
    const series = [0, 1].map((i) => ({ name: `s${i}`, x: '=Data!$A$1:$A$2', y: '=Data!$B$1:$B$2', as: i ? 'line' : as2, secondary: true }));
    wb.build(() => wb.sheet.setCharts([{ id: 1, kind: 'combo', at: { row: 3, col: 3, dx: 0, dy: 0 }, w: 400, h: 300, legend: 'none', x: {}, y: { title: 'First', max: 50 }, y2: { title: 'Yield' }, series } as unknown as Chart]));
    const [c] = (await readXlsx(await writeXlsx(wb, pictures))).book.sheet.charts;
    expect(c.y).toMatchObject({ title: 'First', max: 50 });
    expect(c.y2?.title).toBe('Yield');
  });
});

describe('an old Excel workbook', () => {
  it('shows the saved value of a macro command, not another function', () => {
    const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff], u32 = (v: number) => [...u16(v & 0xffff), ...u16(v >>> 16)], f64 = (v: number) => [...new Uint8Array(new Float64Array([v]).buffer)];
    const rec = (id: number, data: number[]) => [...u16(id), ...u16(data.length), ...data];
    const BOF = (type: number) => rec(0x0809, [...u16(0x0600), ...u16(type), ...u16(0), ...u16(0), ...u32(0), ...u32(0)]), EOF = rec(0x000a, []);
    // (PtgFuncVar: its last bit, fCeFunc, says the number is a command's: [MS-XLS] 2.5.198.63; 4 is SUM's as a function's)
    const formula = (r: number, tab: number) => { const f = [0x1e, 1, 0, 0x22, 1, ...u16(tab)]; return rec(0x0006, [...u16(r), ...u16(0), ...u16(0), ...f64(7), ...u16(0), ...u32(0), ...u16(f.length), ...f]); };
    const head = (at: number) => [...BOF(5), ...rec(0x0085, [...u32(at), 0, 0, 4, 0, 68, 97, 116, 97]), ...EOF];
    const { book } = readXls(writeCfb([['Workbook', Uint8Array.from([...head(head(0).length), ...BOF(0x10), ...formula(0, 4), ...formula(1, 0x8004), ...EOF])]]));
    expect([0, 1].map((r) => book.sheet.cell(r, 0)?.input)).toEqual(['=SUM(1)', '7']);
  });
});

describe('an OpenDocument spreadsheet', () => {
  const NS = ['office', 'table', 'text', 'style'].map((n) => `xmlns:${n}="urn:oasis:names:tc:opendocument:xmlns:${n}:1.0"`).join(' ') + ' xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:of="urn:oasis:names:tc:opendocument:xmlns:of:1.2"';
  const ods = (tables: string, styles = '', names = '') => readOds(zipSync({
    mimetype: strToU8('application/vnd.oasis.opendocument.spreadsheet'),
    'content.xml': strToU8(`<office:document-content ${NS}><office:automatic-styles>${styles}</office:automatic-styles><office:body><office:spreadsheet>${tables}${names}</office:spreadsheet></office:body></office:document-content>`),
  })).book;
  const table = (name: string, rows: string) => `<table:table table:name="${name}"><table:table-column/>${rows}</table:table>`;
  const cell = (more: string, v = 1) => `<table:table-cell office:value-type="float" office:value="${v}" ${more}><text:p>${v}</text:p></table:table-cell>`;
  it('has FILTER and SORT read under Excel\'s prefix for them', () => {
    expect(excelFromOpenFormula('of:=_xlfn._xlws.SORT([.A1:.B3])')).toBe('=SORT(A1:B3)');
    expect(excelFromOpenFormula('of:=COM.MICROSOFT.FILTER([.A1:.B3];[.B1:.B3])')).toBe('=FILTER(A1:B3,B1:B3)');
  });
  it('keeps its hidden last rows hidden when they have a height', () => {
    const tall = '<style:style style:name="ro1" style:family="table-row"><style:table-row-properties style:row-height="1cm" style:use-optimal-row-height="false"/></style:style>';
    const s = ods(table('Data', `<table:table-row>${cell('')}</table:table-row><table:table-row table:style-name="ro1" table:visibility="collapse" table:number-rows-repeated="1048575"><table:table-cell/></table:table-row>`), tall).sheets[0];
    expect(s.fileRowHeight?.zero).toBe(true);
    expect([...s.rowHeights.keys()].filter((r) => r > 0)).toEqual([]);
  });
  it('has names of whole rows fixed as they are written', () => {
    const name = (n: string, ref: string) => `<table:named-range table:name="${n}" table:cell-range-address="${ref}" table:base-cell-address="$Data.$C$4"/>`;
    const expr = (n: string, f: string, base = '') => `<table:named-expression table:name="${n}" table:expression="${f}" ${base}/>`;
    const { names } = ods(table('Data', `<table:table-row>${cell('')}</table:table-row>`), '', `<table:named-expressions>${name('One', '$Data.$A$1')}${expr('Rows', '[$Data.$1:$5]', 'table:base-cell-address="$Data.$C$4"')}${expr('Loose', '[$Data.1:5]')}</table:named-expressions>`);
    expect(names.map((n) => [n.name, n.formula])).toEqual([['One', '=Data!$A$1'], ['Rows', '=Data!$1:$5'], ['Loose', '=Data!$1:$5']]);
  });
  it('has a range from a formula\'s own sheet to another as one across both', () => {
    const f = (t: string) => cell(`table:formula="of:=SUM(${t})"`);
    const s = ods(table('Data', `<table:table-row>${f('[.A5:$Last.B6]')}${f('[.A5:$Data.B6]')}${f('[$Last.A5:.B6]')}${f('[.A5:.B6]')}${f('[.A5:$data.B6]')}</table:table-row>`) + table('Last', `<table:table-row>${cell('')}</table:table-row>`)).sheets[0];
    expect([0, 1, 2, 3, 4].map((c) => s.cells.get(keyOf(0, c))?.input?.toLowerCase())).toEqual(['=sum(data:last!a5:b6)', '=sum(data!a5:b6)', '=sum(last!a5:b6)', '=sum(a5:b6)', '=sum(data!a5:b6)']);
  });
});
