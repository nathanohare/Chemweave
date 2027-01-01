// @vitest-environment jsdom
//
// Excel files: what the file says that this program doesn't use is kept and saved back, or
// named on opening. Excel's values for formulas worked out here as errors; protection; tables
// without a header row, their exact column names and calculated columns; pictures placed in
// cells; sheet views and settings; and the workbook features that are left out.

import { describe, it, expect } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { writeXlsx, readXlsx, XlsxPictures } from '../src/io/xlsx';
import { Package, REL } from '../src/io/ooxml';
import { newTable } from '../src/sheet/table-styles';

const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
const part = (bytes: Uint8Array, name: string) => strFromU8(unzipSync(bytes)[name]);

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const WS = `${R}/worksheet`;

/** A workbook made the way Excel writes it: sheets (name and body), and any other parts with their relationships. */
function excelBook(sheets: [string, string][], extra: {
  workbook?: (sheetsXml: string) => string;
  parts?: { path: string; xml: string | Uint8Array; type?: string; from?: string; rel?: string; target?: string }[];
} = {}): Uint8Array {
  const pkg = new Package();
  pkg.relate('', REL.officeDocument, 'xl/workbook.xml');
  const list = sheets.map(([name], i) => `<sheet name="${name}" sheetId="${i + 1}" r:id="${pkg.relate('xl/workbook.xml', WS, `worksheets/sheet${i + 1}.xml`)}"/>`).join('');
  sheets.forEach(([, body], i) => pkg.add(`xl/worksheets/sheet${i + 1}.xml`, `<worksheet xmlns="${MAIN}" xmlns:r="${R}">${body}</worksheet>`));
  for (const p of extra.parts ?? []) {
    pkg.add(p.path, p.xml, p.type);
    if (p.rel) pkg.relate(p.from ?? 'xl/workbook.xml', p.rel, p.target ?? p.path.replace(/^xl\//, p.from?.startsWith('xl/worksheets/') ? '../' : ''));
  }
  pkg.add('xl/workbook.xml', extra.workbook?.(list) ?? `<workbook xmlns="${MAIN}" xmlns:r="${R}"><sheets>${list}</sheets></workbook>`,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml');
  return pkg.build();
}

const cellXml = (sheetXml: string, ref: string) => new RegExp(`<c r="${ref}"[^>]*?(?:/>|>.*?</c>)`).exec(sheetXml)?.[0] ?? '';

describe('values of formulas this program can\'t work out (X17)', () => {
  const file = () => excelBook([
    ['Data', '<sheetData>' +
      '<row r="1"><c r="A1"><v>2</v></c><c r="B1"><f>CUBEVALUE("Sales",A1)</f><v>42</v></c><c r="C1"><f>B1+1</f><v>43</v></c><c r="D1"><v>9</v></c></row>' +
      '<row r="2"><c r="A2"><f>SUM(Data:Other!A1)</f><v>7</v></c><c r="E2"><f>CUBEVALUE("Sales",INDIRECT("A1"))</f><v>8</v></c><c r="B2" t="str"><f>PHONETIC(A1)</f><v>two x</v></c><c r="C2"><f>A1/2</f><v>1</v></c><c r="D2" t="e"><f>CUBEMEMBER("Sales",0)</f><v>#N/A</v></c></row>' +
      '</sheetData>'],
    ['Other', '<sheetData><row r="1"><c r="A1"><v>5</v></c></row></sheetData>'],
  ]);

  it('saves the value Excel had, not the error worked out here', async () => {
    const { book } = await readXlsx(file());
    expect(book.sheet.value(0, 1)).toMatchObject({ code: '#NAME?' });
    const xml = part(await writeXlsx(book, pictures), 'xl/worksheets/sheet1.xml');
    expect(cellXml(xml, 'B1')).toBe('<c r="B1"><f>CUBEVALUE(&quot;Sales&quot;,A1)</f><v>42</v></c>');
    // a formula reading it, and a 3D reference this program can't work out
    expect(cellXml(xml, 'C1')).toBe('<c r="C1"><f>B1+1</f><v>43</v></c>');
    expect(cellXml(xml, 'A2')).toBe('<c r="A2"><f>SUM(Data:Other!A1)</f><v>7</v></c>');
    // text and error values keep their kinds
    expect(cellXml(xml, 'B2')).toBe('<c r="B2" t="str"><f>PHONETIC(A1)</f><v>two x</v></c>');
    expect(cellXml(xml, 'D2')).toBe('<c r="D2" t="e"><f>CUBEMEMBER(&quot;Sales&quot;,0)</f><v>#N/A</v></c>');
    // a formula worked out here has its own value
    expect(cellXml(xml, 'C2')).toBe('<c r="C2"><f>A1/2</f><v>1</v></c>');
  });

  it('keeps it while what the formula reads is unchanged, and lets it go when that changes', async () => {
    const { book } = await readXlsx(file());
    const s = book.sheet;
    // an edit elsewhere: the formulas that can be read keep Excel's values, the 3D one too
    book.edit('type', () => s.setInput(3, 3, '1'));
    book.recalc();
    let xml = part(await writeXlsx(book, pictures), 'xl/worksheets/sheet1.xml');
    expect(cellXml(xml, 'B1')).toContain('<v>42</v>');
    expect(cellXml(xml, 'C1')).toContain('<v>43</v>');
    expect(cellXml(xml, 'A2')).toBe('<c r="A2"><f>SUM(Data:Other!A1)</f><v>7</v></c>');
    // (nor one reading a cell named only when it is worked out)
    expect(cellXml(xml, 'E2')).toContain('<v>#NAME?</v>');
    // the cell it reads changed: Excel's value is out of date, and so is the one reading it
    book.edit('type', () => s.setInput(0, 0, '3'));
    book.recalc();
    xml = part(await writeXlsx(book, pictures), 'xl/worksheets/sheet1.xml');
    expect(cellXml(xml, 'B1')).toContain('<v>#NAME?</v>');
    expect(cellXml(xml, 'C1')).toContain('<v>#NAME?</v>');
    expect(cellXml(xml, 'B2')).toContain('<v>#NAME?</v>');
    expect(cellXml(xml, 'A2')).toBe('<c r="A2" t="e"><f>SUM(Data:Other!A1)</f><v>#REF!</v></c>');
    // the formula changed
    book.edit('type', () => s.setInput(1, 3, '=CUBEMEMBER("Sales",1)'));
    book.recalc();
    xml = part(await writeXlsx(book, pictures), 'xl/worksheets/sheet1.xml');
    expect(cellXml(xml, 'D2')).toContain('<v>#NAME?</v>');
  });

  it('keeps the values of every cell a legacy array formula fills', async () => {
    const bytes = excelBook([['Data', '<sheetData><row r="1"><c r="A1"><v>2</v></c><c r="B1"><f t="array" ref="B1:B3">CUBEVALUE("Sales",A1)</f><v>42</v></c></row>' +
      '<row r="2"><c r="B2"><v>43</v></c></row><row r="3"><c r="B3" t="e"><v>#N/A</v></c></row></sheetData>']]);
    const { book } = await readXlsx(bytes);
    expect(book.sheet.value(1, 1)).toMatchObject({ code: '#NAME?' });
    let xml = part(await writeXlsx(book, pictures), 'xl/worksheets/sheet1.xml');
    expect(cellXml(xml, 'B1')).toBe('<c r="B1"><f t="array" ref="B1:B3">CUBEVALUE(&quot;Sales&quot;,A1)</f><v>42</v></c>');
    expect(cellXml(xml, 'B2')).toBe('<c r="B2"><v>43</v></c>');
    expect(cellXml(xml, 'B3')).toBe('<c r="B3" t="e"><v>#N/A</v></c>');
    // what it reads changed: all of them are out of date
    book.edit('type', () => book.sheet.setInput(0, 0, '3'));
    book.recalc();
    xml = part(await writeXlsx(book, pictures), 'xl/worksheets/sheet1.xml');
    expect(cellXml(xml, 'B2')).toBe('<c r="B2" t="e"><v>#NAME?</v></c>');
  });

  it('keeps a legacy array formula it can\'t read as one over its block, with its other cells\' values', async () => {
    // (a structured reference to a table: Microsoft's "Using structured references with Excel
    // tables"; this program can't read the formula, so it works out no array for it)
    const bytes = excelBook([['Data', '<sheetData><row r="1"><c r="B1"><f t="array" ref="B1:B3">Sales[Amount]*2</f><v>10</v></c></row>' +
      '<row r="2"><c r="B2"><v>20</v></c></row><row r="3"><c r="B3"><v>30</v></c></row></sheetData>']]);
    const { book } = await readXlsx(bytes);
    expect(book.sheet.value(0, 1)).toMatchObject({ code: '#NAME?' });
    let xml = part(await writeXlsx(book, pictures), 'xl/worksheets/sheet1.xml');
    expect(cellXml(xml, 'B1')).toBe('<c r="B1"><f t="array" ref="B1:B3">Sales[Amount]*2</f><v>10</v></c>');
    expect(cellXml(xml, 'B2')).toBe('<c r="B2"><v>20</v></c>');
    expect(cellXml(xml, 'B3')).toBe('<c r="B3"><v>30</v></c>');
    // a value typed into the block: the formula goes back as one cell's, not over what was typed
    book.edit('type', () => book.sheet.setInput(2, 1, '7'));
    book.recalc();
    xml = part(await writeXlsx(book, pictures), 'xl/worksheets/sheet1.xml');
    expect(cellXml(xml, 'B1')).not.toContain('ref="B1:B3"');
    expect(cellXml(xml, 'B3')).toBe('<c r="B3"><v>7</v></c>');
  });
});

describe('a legacy array formula this program can\'t read, kept over its block (batch #809 review)', () => {
  // (structured references to a table: Microsoft's "Using structured references with Excel tables")
  const block = '<row r="1"><c r="B1"><f t="array" ref="B1:B3">Sales[Amount]*2</f><v>10</v></c></row>' +
    '<row r="2"><c r="B2"><v>20</v></c></row><row r="3"><c r="B3"><v>30</v></c></row>';
  it('goes back as one cell\'s where another such formula\'s block overlaps it', async () => {
    // (A2:C2 overlaps B1:B3 at B2, and neither formula's cell is in the other's block)
    const bytes = excelBook([['Data', `<sheetData>${block.replace('<row r="2"><c r="B2"><v>20</v></c></row>', '<row r="2"><c r="A2"><f t="array" ref="A2:C2">Sales[Cost]*2</f><v>1</v></c><c r="B2"><v>20</v></c></row>')}</sheetData>`]]);
    const { book } = await readXlsx(bytes);
    const xml = part(await writeXlsx(book, pictures), 'xl/worksheets/sheet1.xml');
    expect(cellXml(xml, 'B1')).not.toContain('ref="B1:B3"');
    expect(cellXml(xml, 'A2')).not.toContain('ref="A2:C2"');
  });
  it('goes back as one cell\'s where a table now covers its block', async () => {
    const { book } = await readXlsx(excelBook([['Data', `<sheetData>${block}</sheetData>`]]));
    book.edit('table', () => book.sheet.setTables([{ ...newTable({ r1: 1, c1: 1, r2: 4, c2: 2 }, []), name: 'Later' }]));
    const xml = part(await writeXlsx(book, pictures), 'xl/worksheets/sheet1.xml');
    expect(cellXml(xml, 'B1')).not.toContain('ref="B1:B3"');
  });
});

describe('a dynamic array blocked in Excel', () => {
  it('keeps the values typed in the way of a dynamic array Excel shows #SPILL! for', async () => {
    // =SEQUENCE(3) (Microsoft's SEQUENCE function) with 99 typed in A2 in Excel: the formula
    // shows #SPILL! and fills none of its block, so A2 and A3 hold what was typed there
    const bytes = excelBook([['Data', '<sheetData><row r="1"><c r="A1" cm="1" t="e"><f t="array" ref="A1:A3">_xlfn.SEQUENCE(3)</f><v>#SPILL!</v></c></row>' +
      '<row r="2"><c r="A2"><v>99</v></c></row><row r="3"><c r="A3"><v>3</v></c></row></sheetData>']]);
    const { book } = await readXlsx(bytes);
    book.recalc();
    expect(book.sheet.cell(1, 0)?.input).toBe('99');
    expect(book.sheet.cell(2, 0)?.input).toBe('3');
    expect(book.sheet.value(0, 0)).toMatchObject({ code: '#SPILL!' });
  });
});

describe('protection (X10)', () => {
  const XR = 'http://schemas.microsoft.com/office/spreadsheetml/2014/revision';
  const styles = '<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyProtection="1"><protection locked="0"/></xf>' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyProtection="1"><protection hidden="1"/></xf></cellXfs>';
  const file = () => excelBook([
    ['Inventory', '<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1" s="1"><v>2</v></c><c r="C1" s="2"><f>A1+B1</f><v>3</v></c></row></sheetData>' +
      '<sheetProtection algorithmName="SHA-512" hashValue="aGFzaA==" saltValue="c2FsdA==" spinCount="100000" sheet="1" objects="1" scenarios="1" formatColumns="0"/>' +
      `<protectedRanges><protectedRange xmlns:xr="${XR}" xr:uid="{00000000-0001-0000-0000-000000000000}" sqref="B1:B9" name="Amounts"/></protectedRanges>` +
      '<autoFilter ref="A1:C1"/>'],
  ], {
    workbook: (list) => `<workbook xmlns="${MAIN}" xmlns:r="${R}"><fileSharing readOnlyRecommended="1" userName="Lab"/><workbookPr/>` +
      `<workbookProtection workbookAlgorithmName="SHA-512" workbookHashValue="d2I=" workbookSaltValue="c2FsdA==" workbookSpinCount="100000" lockStructure="1"/><sheets>${list}</sheets></workbook>`,
    parts: [{ path: 'xl/styles.xml', xml: `<styleSheet xmlns="${MAIN}">${styles}</styleSheet>`, rel: `${R}/styles` }],
  });

  it('keeps sheet and workbook protection, edit ranges, and unlocked and hidden cells', async () => {
    const { book } = await readXlsx(file());
    expect(book.sheet.styleAt(0, 1)).toEqual({ unlocked: true });
    expect(book.sheet.styleAt(0, 2)).toEqual({ formulaHidden: true });
    const saved = await writeXlsx(book, pictures);
    const sheet = part(saved, 'xl/worksheets/sheet1.xml');
    // in their places: after the cells, before the filter
    expect(sheet).toContain('</sheetData><sheetProtection algorithmName="SHA-512" hashValue="aGFzaA==" saltValue="c2FsdA==" spinCount="100000" sheet="1" objects="1" scenarios="1" formatColumns="0"/>' +
      '<protectedRanges><protectedRange sqref="B1:B9" name="Amounts"/></protectedRanges><autoFilter ');
    const wb = part(saved, 'xl/workbook.xml');
    expect(wb).toMatch(/<workbook [^>]*><fileSharing readOnlyRecommended="1" userName="Lab"\/><workbookPr\/><workbookProtection workbookAlgorithmName="SHA-512" workbookHashValue="d2I=" workbookSaltValue="c2FsdA==" workbookSpinCount="100000" lockStructure="1"\/><bookViews>/);
    const st = part(saved, 'xl/styles.xml');
    const xfs = /<cellXfs[^>]*>(.*?)<\/cellXfs>/.exec(st)![1].match(/<xf [^>]*\/>|<xf [^>]*>.*?<\/xf>/g)!;
    const xfOf = (ref: string) => xfs[Number(new RegExp(`<c r="${ref}" s="(\\d+)"`).exec(sheet)?.[1] ?? 0)];
    expect(xfOf('B1')).toMatch(/applyProtection="1"><protection locked="0"\/><\/xf>$/);
    expect(xfOf('C1')).toMatch(/applyProtection="1"><protection hidden="1"\/><\/xf>$/);
    // and again from our own file
    const again = await writeXlsx((await readXlsx(saved)).book, pictures);
    expect(part(again, 'xl/worksheets/sheet1.xml')).toContain('<sheetProtection algorithmName="SHA-512"');
    expect(part(again, 'xl/workbook.xml')).toContain('lockStructure="1"');
  });

  it('keeps a chart sheet\'s protection and view only in the form a worksheet takes', async () => {
    const chartsheet = `<chartsheet xmlns="${MAIN}" xmlns:r="${R}"><sheetPr><tabColor rgb="FF00B050"/></sheetPr>` +
      '<sheetViews><sheetView zoomScale="64" workbookViewId="0" zoomToFit="1"/></sheetViews><sheetProtection password="EBF6" content="1" objects="1"/></chartsheet>';
    const bytes = excelBook([['Data', '<sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData>']], {
      // (the chart sheet's relationship is the workbook's second)
      workbook: (list) => `<workbook xmlns="${MAIN}" xmlns:r="${R}"><sheets>${list}<sheet name="Chart" sheetId="2" r:id="rId2"/></sheets></workbook>`,
      parts: [{ path: 'xl/chartsheets/sheet1.xml', xml: chartsheet, rel: `${R}/chartsheet`, target: 'chartsheets/sheet1.xml' }],
    });
    const { book } = await readXlsx(bytes);
    const sheet = part(await writeXlsx(book, pictures), 'xl/worksheets/sheet2.xml');
    expect(sheet).toContain('<sheetProtection password="EBF6" sheet="1" objects="1"/>');
    expect(sheet).toContain('<tabColor rgb="FF00B050"/>');
    expect(sheet).not.toContain('zoomToFit');
    expect(sheet).not.toContain('content=');
  });
});

describe('tables (X11)', () => {
  const TABLE_CT = 'application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml';
  const file = () => excelBook([
    ['Members', '<sheetData>' +
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>' +
      '<row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2"><v>4</v></c><c r="C2" t="str"><f>Member_Data[[#This Row],[Gender ]]&amp;"!"</f><v>F!</v></c></row>' +
      '<row r="5"><c r="E5"><v>99</v></c></row>' +
      '</sheetData><tableParts count="2"><tablePart r:id="rId1"/><tablePart r:id="rId2"/></tableParts>'],
  ], {
    parts: [
      { path: 'xl/sharedStrings.xml', xml: `<sst xmlns="${MAIN}"><si><t xml:space="preserve">Gender </t></si><si><t xml:space="preserve">Handle
Bars</t></si><si><t>Shout</t></si><si><t>F</t></si></sst>`, rel: `${R}/sharedStrings` },
      { path: 'xl/tables/table1.xml', type: TABLE_CT, from: 'xl/worksheets/sheet1.xml', rel: `${R}/table`,
        xml: `<table xmlns="${MAIN}" id="1" name="Member_Data" displayName="Member_Data" ref="A1:C2" totalsRowShown="0"><autoFilter ref="A1:C2"/>` +
          '<sortState ref="A2:C2"><sortCondition descending="1" ref="B2:B2"/></sortState>' +
          '<tableColumns count="3"><tableColumn id="1" name="Gender "/><tableColumn id="2" name="Handle_x000a_Bars"/>' +
          '<tableColumn id="3" name="Shout"><calculatedColumnFormula>Member_Data[[#This Row],[Gender ]]&amp;"!"</calculatedColumnFormula></tableColumn></tableColumns>' +
          '<tableStyleInfo name="TableStyleMedium2" showFirstColumn="0" showLastColumn="0" showRowStripes="1" showColumnStripes="0"/></table>' },
      { path: 'xl/tables/table2.xml', type: TABLE_CT, from: 'xl/worksheets/sheet1.xml', rel: `${R}/table`,
        xml: `<table xmlns="${MAIN}" id="2" name="Single" displayName="Single" ref="E5" headerRowCount="0" totalsRowShown="0">` +
          '<tableColumns count="1"><tableColumn id="1" name="Amount"/></tableColumns><tableStyleInfo name="TableStyleMedium2" showRowStripes="1"/></table>' },
    ],
  });

  it('keeps a table without a header row as one, with its first row as data', async () => {
    const { book } = await readXlsx(file());
    expect(book.sheet.tables[1]).toMatchObject({ name: 'Single', header: false });
    const saved = await writeXlsx(book, pictures);
    const sheet = part(saved, 'xl/worksheets/sheet1.xml');
    expect(cellXml(sheet, 'E5')).toBe('<c r="E5"><v>99</v></c>');
    const t2 = part(saved, 'xl/tables/table2.xml');
    expect(t2).toContain('ref="E5" headerRowCount="0" totalsRowShown="0">');
    expect(t2).toContain('<tableColumn id="1" name="Amount"/>');
    expect(t2).not.toContain('autoFilter');
    expect((await readXlsx(saved)).book.sheet.tables[1].header).toBe(false);
  });

  it('names columns exactly as their header cells, and keeps calculated columns and the sort', async () => {
    const { book } = await readXlsx(file());
    const saved = await writeXlsx(book, pictures);
    const t1 = part(saved, 'xl/tables/table1.xml');
    expect(t1).toContain('<tableColumn id="1" name="Gender "/><tableColumn id="2" name="Handle_x000a_Bars"/>' +
      '<tableColumn id="3" name="Shout"><calculatedColumnFormula>Member_Data[[#This Row],[Gender ]]&amp;&quot;!&quot;</calculatedColumnFormula></tableColumn>');
    expect(t1).toContain('<autoFilter ref="A1:C2"></autoFilter><sortState ref="A2:C2"><sortCondition descending="1" ref="B2:B2"/></sortState><tableColumns');
    // the header cells as they were
    const strings = part(saved, 'xl/sharedStrings.xml');
    expect(strings).toContain('<t xml:space="preserve">Gender </t>');
    expect(strings).toContain('<t xml:space="preserve">Handle\nBars</t>');
  });
});

describe('pictures placed in cells (X13)', () => {
  const RD = 'http://schemas.microsoft.com/office/spreadsheetml/2017/richdata';
  const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg=='), (ch) => ch.charCodeAt(0));
  const PICTURE = new Uint8Array([...PNG, 1, 2, 3]);
  // as Excel 365 writes a picture placed in a cell
  const file = () => excelBook([['Structures', '<sheetData><row r="1"><c r="A1" t="e" vm="1"><v>#VALUE!</v></c><c r="C1"><v>5</v></c></row></sheetData>']], {
    parts: [
      { path: 'xl/metadata.xml', rel: `${R}/sheetMetadata`, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheetMetadata+xml',
        xml: `<metadata xmlns="${MAIN}" xmlns:xlrd="${RD}"><metadataTypes count="1"><metadataType name="XLRICHVALUE" minSupportedVersion="120000" copy="1" pasteAll="1" pasteValues="1" merge="1" splitFirst="1" rowColShift="1" clearFormats="1" clearComments="1" assign="1" coerce="1"/></metadataTypes>` +
          '<futureMetadata name="XLRICHVALUE" count="1"><bk><extLst><ext uri="{3e2802c4-a4d2-4d8b-9148-e3be6c30e623}"><xlrd:rvb i="0"/></ext></extLst></bk></futureMetadata>' +
          '<valueMetadata count="1"><bk><rc t="1" v="0"/></bk></valueMetadata></metadata>' },
      { path: 'xl/richData/rdrichvaluestructure.xml', rel: 'http://schemas.microsoft.com/office/2017/06/relationships/rdRichValueStructure', type: 'application/vnd.ms-excel.rdrichvaluestructure+xml',
        xml: `<rvStructures xmlns="${RD}" count="1"><s t="_localImage"><k n="_rvRel:LocalImageIdentifier" t="i"/><k n="CalcOrigin" t="i"/></s></rvStructures>` },
      { path: 'xl/richData/rdrichvalue.xml', rel: 'http://schemas.microsoft.com/office/2017/06/relationships/rdRichValue', type: 'application/vnd.ms-excel.rdrichvalue+xml',
        xml: `<rvData xmlns="${RD}" count="1"><rv s="0"><v>0</v><v>5</v></rv></rvData>` },
      { path: 'xl/richData/richValueRel.xml', rel: 'http://schemas.microsoft.com/office/2022/10/relationships/richValueRel', type: 'application/vnd.ms-excel.richvaluerel+xml',
        xml: `<richValueRels xmlns="http://schemas.microsoft.com/office/spreadsheetml/2022/richvaluerel" xmlns:r="${R}"><rel r:id="rId1"/></richValueRels>` },
      { path: 'xl/media/image1.png', xml: PICTURE, type: 'image/png', from: 'xl/richData/richValueRel.xml', rel: `${R}/image`, target: '../media/image1.png' },
    ],
  });

  it('says so on opening, and keeps the picture and its cell for Excel', async () => {
    const { book, warnings } = await readXlsx(file());
    expect(warnings).toContain('1 cell holds a picture placed in it in Excel: shown as #VALUE! here, and kept for Excel unless the cell is changed.');
    // a dynamic array formula and a floating picture of this program's own, beside it
    book.edit('type', () => book.sheet.setInput(0, 1, '=SEQUENCE(2)'));
    book.build(() => book.sheet.setObjects([{ id: 1, kind: 'picture', at: { row: 4, col: 4, dx: 0, dy: 0 }, w: 10, h: 10, src: `data:image/png;base64,${btoa(String.fromCharCode(...PNG))}` }]));
    book.recalc();
    const saved = await writeXlsx(book, pictures);
    const files = unzipSync(saved);
    expect(cellXml(part(saved, 'xl/worksheets/sheet1.xml'), 'A1')).toBe('<c r="A1" vm="1" t="e"><v>#VALUE!</v></c>');
    // the value metadata after Excel's dynamic array kind, pointing at the second kind
    const meta = part(saved, 'xl/metadata.xml');
    expect(meta).toMatch(/<metadataTypes count="2"><metadataType name="XLDAPR"[^>]*\/><metadataType name="XLRICHVALUE"[^>]*\/><\/metadataTypes>/);
    expect(meta).toContain(`<xlrd:rvb xmlns:xlrd="${RD}" i="0"/>`);
    expect(meta).toContain('<valueMetadata count="1"><bk><rc t="2" v="0"/></bk></valueMetadata>');
    expect(new DOMParser().parseFromString(meta, 'application/xml').getElementsByTagName('parsererror').length).toBe(0);
    // the rich value's parts, and its picture under a name of its own
    expect(part(saved, 'xl/richData/rdrichvalue.xml')).toContain('<rv s="0"><v>0</v><v>5</v></rv>');
    const relTarget = /Target="([^"]+)"/.exec(part(saved, 'xl/richData/_rels/richValueRel.xml.rels'))![1];
    expect(relTarget).not.toBe('../media/image1.png');
    expect(files[`xl/${relTarget.replace(/^(\.\.\/)+/, '')}`]).toEqual(PICTURE);
    expect(files['xl/media/image1.png']).toEqual(PNG);
    const wbRels = part(saved, 'xl/_rels/workbook.xml.rels');
    expect(wbRels).toContain('relationships/rdRichValue" Target="richData/rdrichvalue.xml"');
    expect(wbRels).toContain('relationships/richValueRel" Target="richData/richValueRel.xml"');
    expect(part(saved, '[Content_Types].xml')).toContain('PartName="/xl/richData/rdrichvalue.xml" ContentType="application/vnd.ms-excel.rdrichvalue+xml"');
    // and again from this program's own file
    const again = await writeXlsx((await readXlsx(saved)).book, pictures);
    expect(cellXml(part(again, 'xl/worksheets/sheet1.xml'), 'A1')).toContain('vm="1"');
  });

  it('lets the pointer go when the cell is changed', async () => {
    const { book } = await readXlsx(file());
    book.edit('type', () => book.sheet.setInput(0, 0, 'replaced'));
    const xml = part(await writeXlsx(book, pictures), 'xl/worksheets/sheet1.xml');
    expect(xml).not.toContain('vm=');
  });
});

describe('features left out (X16)', () => {
  const SHEET = 'xl/worksheets/sheet1.xml';
  const vml = '<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:x="urn:schemas-microsoft-com:office:excel">' +
    '<v:shape id="a"><x:ClientData ObjectType="Checkbox"/></v:shape><v:shape id="b"><x:ClientData ObjectType="Checkbox"/></v:shape>' +
    '<v:shape id="c"><x:ClientData ObjectType="Note"><x:Row>0</x:Row><x:Column>0</x:Column></x:ClientData></v:shape></xml>';
  const file = () => excelBook([['Data', '<sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData><picture r:id="rId5"/><tableParts count="1"><tablePart r:id="rId6"/></tableParts>']], {
    // (the macro sheet's relationship is the workbook's fourth)
    workbook: (list) => `<workbook xmlns="${MAIN}" xmlns:r="${R}"><sheets>${list}<sheet name="Macro1" sheetId="2" r:id="rId4"/></sheets></workbook>`,
    parts: [
      { path: 'xl/connections.xml', rel: `${R}/connections`, xml: `<connections xmlns="${MAIN}"><connection id="1" name="Assays" type="1"/><connection id="2" name="Web" type="4"/></connections>` },
      { path: 'xl/xmlMaps.xml', rel: `${R}/xmlMaps`, xml: `<MapInfo xmlns="${MAIN}" SelectionNamespaces=""/>` },
      { path: 'xl/macrosheets/sheet1.xml', rel: 'http://schemas.microsoft.com/office/2006/relationships/xlMacrosheet', xml: `<xm:macrosheet xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main" xmlns="${MAIN}"><sheetData/></xm:macrosheet>` },
      { path: 'xl/drawings/vmlDrawing1.vml', from: SHEET, rel: `${R}/vmlDrawing`, xml: vml },
      { path: 'xl/media/image1.jpeg', from: SHEET, rel: `${R}/image`, xml: new Uint8Array([255, 216, 255]) },
      { path: 'xl/tables/table1.xml', from: SHEET, rel: `${R}/table`, xml: `<table xmlns="${MAIN}" id="1" name="Assays" displayName="Assays" ref="A1:A2" tableType="queryTable"><tableColumns count="1"><tableColumn id="1" name="n"/></tableColumns></table>` },
      { path: 'xl/queryTables/queryTable1.xml', from: 'xl/tables/table1.xml', rel: `${R}/queryTable`, target: '../queryTables/queryTable1.xml', xml: `<queryTable xmlns="${MAIN}" name="Assays" connectionId="1"/>` },
      { path: 'xl/ctrlProps/ctrlProp1.xml', from: SHEET, rel: `${R}/ctrlProp`, xml: `<formControlPr xmlns="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" objectType="CheckBox"/>` },
      { path: 'xl/ctrlProps/ctrlProp2.xml', from: SHEET, rel: `${R}/ctrlProp`, xml: `<formControlPr xmlns="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" objectType="CheckBox"/>` },
      { path: 'xl/activeX/activeX1.xml', from: SHEET, rel: `${R}/control`, xml: '<ax:ocx xmlns:ax="http://schemas.microsoft.com/office/2006/activeX" ax:classid="{8BD21D40-EC42-11CE-9E0D-00AA006002F3}"/>' },
    ],
  });

  it('names controls, query tables, background pictures, macro sheets and XML maps on opening', async () => {
    const { warnings } = await readXlsx(file());
    const list = warnings.find((w) => w.startsWith('Not shown here'));
    expect(list).toBeDefined();
    // (the data connections are kept: tests/xlsx-excel-kept.test.ts; the query table's link isn't, as its header cell doesn't name its column)
    expect(list).not.toContain('data connection');
    for (const item of ['2 form controls (buttons, check boxes, lists)', '1 ActiveX control', '1 query table\'s link to the data it was imported from',
      '1 sheet background picture', '1 Excel 4 macro sheet (opened as an ordinary sheet)', 'XML maps']) expect(list).toContain(item);
  });
});

describe('sheet views and settings (X20)', () => {
  const file = () => excelBook([
    ['Plan', '<sheetPr><tabColor rgb="FFC00000"/><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView rightToLeft="1" showFormulas="1" topLeftCell="C10" zoomScale="90" workbookViewId="0">' +
      '<selection activeCell="D12" sqref="D12:E14"/></sheetView></sheetViews>' +
      '<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1"><v>2</v></c></row><row r="2"><c r="A2"><v>3</v></c></row></sheetData>' +
      '<autoFilter ref="A1:B2"/><sortState ref="A2:B2"><sortCondition descending="1" ref="B2"/></sortState>' +
      '<pageSetup firstPageNumber="5" useFirstPageNumber="1"/><ignoredErrors><ignoredError sqref="A1:B2" numberStoredAsText="1"/></ignoredErrors>'],
    ['Frozen', '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A40" activePane="bottomLeft" state="frozen"/>' +
      '<selection pane="bottomLeft" activeCell="B45" sqref="B45"/></sheetView></sheetViews><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData>' +
      '<pageSetup firstPageNumber="1" useFirstPageNumber="1"/>'],
  ], {
    workbook: (list) => `<workbook xmlns="${MAIN}" xmlns:r="${R}"><workbookPr/><bookViews><workbookView activeTab="1"/></bookViews><sheets>${list}</sheets>` +
      '<calcPr calcId="191029" calcMode="manual" iterate="1" iterateCount="50" fullPrecision="0"/></workbook>',
  });

  it('keeps tab colors, right-to-left sheets, formulas shown, the scroll position and selection', async () => {
    const saved = await writeXlsx((await readXlsx(file())).book, pictures);
    const plan = part(saved, 'xl/worksheets/sheet1.xml');
    expect(plan).toContain('<sheetPr filterMode="1"><tabColor rgb="FFC00000"/><pageSetUpPr fitToPage="1"/></sheetPr>');
    expect(plan).toMatch(/<sheetView zoomScale="90" zoomScaleNormal="90" rightToLeft="1" showFormulas="1" topLeftCell="C10" workbookViewId="0"><selection activeCell="D12" sqref="D12:E14"\/><\/sheetView>/);
    // a frozen pane keeps where it was scrolled to, and its selection
    const frozen = part(saved, 'xl/worksheets/sheet2.xml');
    expect(frozen).toContain('<pane ySplit="1" topLeftCell="A40" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="B45" sqref="B45"/></sheetView>');
  });

  it('keeps the sort, ignored errors, the first page number and the calculation settings', async () => {
    const { book } = await readXlsx(file());
    const saved = await writeXlsx(book, pictures);
    const plan = part(saved, 'xl/worksheets/sheet1.xml');
    expect(plan).toMatch(/<autoFilter ref="A1:B2"><\/autoFilter><sortState ref="A2:B2"><sortCondition descending="1" ref="B2"\/><\/sortState>/);
    expect(plan).toMatch(/<pageSetup [^>]*firstPageNumber="5"[^>]* useFirstPageNumber="1"\/>.*<ignoredErrors><ignoredError sqref="A1:B2" numberStoredAsText="1"\/><\/ignoredErrors><\/worksheet>/);
    expect(part(saved, 'xl/worksheets/sheet2.xml')).toContain('<pageSetup firstPageNumber="1" useFirstPageNumber="1"/>');
    expect(part(saved, 'xl/workbook.xml')).toContain('<calcPr calcId="191029" calcMode="manual" iterate="1" iterateCount="50" fullPrecision="0"/>');
    // panes changed here: this program's own selection
    book.edit('freeze', () => book.sheets[1].setFrozen(2, 0));
    const again = part(await writeXlsx(book, pictures), 'xl/worksheets/sheet2.xml');
    expect(again).toContain('<pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A3" sqref="A3"/>');
  });
});

describe('a sort by color (F-X-010)', () => {
  // ECMA-376 Part 1, §18.3.1.92 sortState, §18.3.1.91 sortCondition (sortBy="cellColor" names a
  // dxf), §18.8.17 dxf. The writer makes its own list of dxfs: a sort kept with the file's number
  // pointed at a format that wasn't there, and Excel refused the whole workbook.
  const GREEN = '<fill><patternFill patternType="solid"><bgColor rgb="FF8AB17D"/></patternFill></fill>';
  const ORANGE = '<fill><patternFill patternType="solid"><bgColor rgb="FFF2A541"/></patternFill></fill>';
  const styles = '<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>' +
    // 0 and 1 unused here, 2 the conditional format's bold, 3 the sheet's sort, 4 the table's sort
    `<dxfs count="5"><dxf><font><i/></font></dxf><dxf><font><u/></font></dxf><dxf><font><b/></font></dxf><dxf>${GREEN}</dxf><dxf>${ORANGE}</dxf></dxfs>`;
  const rows = (n: number, col = 'A') => Array.from({ length: n }, (_, i) => `<row r="${i + 1}"><c r="${col}${i + 1}"><v>${i + 1}</v></c><c r="${String.fromCharCode(col.charCodeAt(0) + 1)}${i + 1}"><v>${10 - i}</v></c></row>`).join('');
  const file = () => excelBook([
    ['Sorted', `<sheetData>${rows(4)}</sheetData><sortState ref="A1:B4"><sortCondition sortBy="cellColor" ref="B1:B4" dxfId="3"/></sortState>` +
      '<conditionalFormatting sqref="A1:A4"><cfRule type="cellIs" dxfId="2" priority="1" operator="greaterThan"><formula>2</formula></cfRule></conditionalFormatting>'],
    ['Table', `<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>No</t></is></c><c r="B1" t="inlineStr"><is><t>Value</t></is></c></row>${rows(4).replace(/r="(\d+)"/g, (_, r) => `r="${Number(r) + 1}"`).replace(/r="([AB])(\d+)"/g, (_, c, r) => `r="${c}${Number(r) + 1}"`)}</sheetData>`],
  ], {
    parts: [
      { path: 'xl/styles.xml', xml: `<styleSheet xmlns="${MAIN}">${styles}</styleSheet>`, rel: `${R}/styles` },
      { path: 'xl/tables/table1.xml', from: 'xl/worksheets/sheet2.xml', rel: `${R}/table`, target: '../tables/table1.xml', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml',
        xml: `<table xmlns="${MAIN}" id="1" name="Table1" displayName="Table1" ref="A1:B5" totalsRowShown="0"><autoFilter ref="A1:B5"/>` +
          '<sortState ref="A2:B5"><sortCondition sortBy="cellColor" ref="B2:B5" dxfId="4"/></sortState>' +
          '<tableColumns count="2"><tableColumn id="1" name="No"/><tableColumn id="2" name="Value"/></tableColumns><tableStyleInfo name="TableStyleMedium2" showFirstColumn="0" showLastColumn="0" showRowStripes="1" showColumnStripes="0"/></table>' },
    ],
  });
  const dxfsOf = (saved: Uint8Array) => /<dxfs count="(\d+)">(.*?)<\/dxfs>/.exec(part(saved, 'xl/styles.xml'))!;
  const sortDxf = (xmlText: string, dxfs: RegExpExecArray) => {
    const id = Number(/<sortCondition [^>]*dxfId="(\d+)"/.exec(xmlText)![1]);
    const list = dxfs[2].match(/<dxf>.*?<\/dxf>/g)!;
    expect(list.length).toBe(Number(dxfs[1]));
    return list[id];
  };

  it('points the sheet\'s and a table\'s sort at the formats they had, written in the styles part', async () => {
    let { book } = await readXlsx(file());
    for (let i = 0; i < 2; i++) {
      const saved = await writeXlsx(book, pictures);
      const dxfs = dxfsOf(saved);
      expect(sortDxf(part(saved, 'xl/worksheets/sheet1.xml'), dxfs)).toBe(`<dxf>${GREEN}</dxf>`);
      const table = Object.keys(unzipSync(saved)).find((n) => /^xl\/tables\/table\d+\.xml$/.test(n))!;
      expect(sortDxf(part(saved, table), dxfs)).toBe(`<dxf>${ORANGE}</dxf>`);
      // the conditional format keeps its own bold look
      const cf = Number(/<cfRule [^>]*dxfId="(\d+)"/.exec(part(saved, 'xl/worksheets/sheet1.xml'))![1]);
      expect(dxfs[2].match(/<dxf>.*?<\/dxf>/g)![cf]).toContain('<b/>');
      // and the next save, from this one, says the same
      ({ book } = await readXlsx(saved));
    }
  });

  it('leaves out a sort that names a format the file doesn\'t have, rather than point at another', async () => {
    const bytes = excelBook([['Sorted', `<sheetData>${rows(4)}</sheetData><sortState ref="A1:B4"><sortCondition sortBy="cellColor" ref="B1:B4" dxfId="9"/></sortState>`]],
      { parts: [{ path: 'xl/styles.xml', xml: `<styleSheet xmlns="${MAIN}">${styles}</styleSheet>`, rel: `${R}/styles` }] });
    const { book } = await readXlsx(bytes);
    expect(part(await writeXlsx(book, pictures), 'xl/worksheets/sheet1.xml')).not.toContain('<sortState');
  });

  it('keeps a sort by font color, and two conditions naming one format, pointing at that format', async () => {
    // §18.3.1.91 sortCondition@sortBy fontColor: its dxf's font color is the one sorted on
    const bytes = excelBook([['Sorted', `<sheetData>${rows(4)}</sheetData><sortState ref="A1:B4">` +
      '<sortCondition sortBy="fontColor" ref="A1:A4" dxfId="3"/><sortCondition sortBy="cellColor" ref="B1:B4" dxfId="3"/></sortState>']],
    { parts: [{ path: 'xl/styles.xml', xml: `<styleSheet xmlns="${MAIN}">${styles}</styleSheet>`, rel: `${R}/styles` }] });
    const saved = await writeXlsx((await readXlsx(bytes)).book, pictures);
    const sheet = part(saved, 'xl/worksheets/sheet1.xml');
    const ids = [...sheet.matchAll(/<sortCondition [^>]*dxfId="(\d+)"/g)].map((m) => m[1]);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
    expect(sheet).toContain('sortBy="fontColor"');
    expect(sortDxf(sheet, dxfsOf(saved))).toBe(`<dxf>${GREEN}</dxf>`);
  });

  it('leaves out a table\'s sort that names a format the file doesn\'t have', async () => {
    const bytes = excelBook([['Table', '<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>No</t></is></c><c r="B1" t="inlineStr"><is><t>Value</t></is></c></row><row r="2"><c r="A2"><v>1</v></c><c r="B2"><v>2</v></c></row></sheetData>']], {
      parts: [
        { path: 'xl/styles.xml', xml: `<styleSheet xmlns="${MAIN}">${styles}</styleSheet>`, rel: `${R}/styles` },
        { path: 'xl/tables/table1.xml', from: 'xl/worksheets/sheet1.xml', rel: `${R}/table`, target: '../tables/table1.xml', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml',
          xml: `<table xmlns="${MAIN}" id="1" name="Table1" displayName="Table1" ref="A1:B2" totalsRowShown="0"><autoFilter ref="A1:B2"/>` +
            '<sortState ref="A2:B2"><sortCondition sortBy="cellColor" ref="B2:B2" dxfId="7"/></sortState>' +
            '<tableColumns count="2"><tableColumn id="1" name="No"/><tableColumn id="2" name="Value"/></tableColumns><tableStyleInfo name="TableStyleMedium2" showFirstColumn="0" showLastColumn="0" showRowStripes="1" showColumnStripes="0"/></table>' },
      ],
    });
    const saved = await writeXlsx((await readXlsx(bytes)).book, pictures);
    const table = Object.keys(unzipSync(saved)).find((n) => /^xl\/tables\/table\d+\.xml$/.test(n))!;
    expect(part(saved, table)).toContain('<autoFilter');
    expect(part(saved, table)).not.toContain('<sortState');
  });
});

describe('each table\'s filter buttons (F-X-007)', () => {
  // ECMA-376 Part 1, §18.5.1.2 table: a table's autoFilter (§18.3.1.2) is its header row's filter
  // buttons; a table part without one has none (Table Design ▸ Filter Button off)
  const head = (r: number) => `<row r="${r}"><c r="A${r}" t="inlineStr"><is><t>No</t></is></c><c r="B${r}" t="inlineStr"><is><t>Value</t></is></c></row>`;
  const row = (r: number) => `<row r="${r}"><c r="A${r}"><v>${r}</v></c><c r="B${r}"><v>${r * 2}</v></c></row>`;
  const table = (n: number, ref: string, af: string) => ({
    path: `xl/tables/table${n}.xml`, from: 'xl/worksheets/sheet1.xml', rel: `${R}/table`, target: `../tables/table${n}.xml`, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml',
    xml: `<table xmlns="${MAIN}" id="${n}" name="Table${n}" displayName="Table${n}" ref="${ref}" totalsRowShown="0">${af}` +
      '<tableColumns count="2"><tableColumn id="1" name="No"/><tableColumn id="2" name="Value"/></tableColumns><tableStyleInfo name="TableStyleMedium2" showFirstColumn="0" showLastColumn="0" showRowStripes="1" showColumnStripes="0"/></table>',
  });
  const file = () => excelBook([['Tables', `<sheetData>${head(1)}${row(2)}${row(3)}${head(5)}${row(6)}${row(7)}${head(9)}${row(10)}${row(11)}</sheetData>`]], {
    parts: [table(1, 'A1:B3', '<autoFilter ref="A1:B3"/>'), table(2, 'A5:B7', '<autoFilter ref="A5:B7"/>'), table(3, 'A9:B11', '')],
  });

  it('keeps every table\'s filter buttons, and a table without them without', async () => {
    const saved = await writeXlsx((await readXlsx(file())).book, pictures);
    const tables = Object.keys(unzipSync(saved)).filter((n) => /^xl\/tables\/table\d+\.xml$/.test(n)).map((n) => part(saved, n));
    const af = (ref: string) => tables.find((t) => t.includes(`ref="${ref}"`))!;
    expect(af('A1:B3')).toContain('<autoFilter ref="A1:B3"');
    expect(af('A5:B7')).toContain('<autoFilter ref="A5:B7"/>');
    expect(af('A9:B11')).not.toContain('<autoFilter');
  });
});

describe('each table\'s filter buttons, saved and opened again (F-X-007 review)', () => {
  const head = (r: number) => `<row r="${r}"><c r="A${r}" t="inlineStr"><is><t>No</t></is></c><c r="B${r}" t="inlineStr"><is><t>Value</t></is></c></row>`;
  const row = (r: number) => `<row r="${r}"><c r="A${r}"><v>${r}</v></c><c r="B${r}"><v>${r * 2}</v></c></row>`;
  const table = (n: number, ref: string, af: string) => ({
    path: `xl/tables/table${n}.xml`, from: 'xl/worksheets/sheet1.xml', rel: `${R}/table`, target: `../tables/table${n}.xml`, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml',
    xml: `<table xmlns="${MAIN}" id="${n}" name="Table${n}" displayName="Table${n}" ref="${ref}" totalsRowShown="0">${af}` +
      '<tableColumns count="2"><tableColumn id="1" name="No"/><tableColumn id="2" name="Value"/></tableColumns><tableStyleInfo name="TableStyleMedium2" showFirstColumn="0" showLastColumn="0" showRowStripes="1" showColumnStripes="0"/></table>',
  });
  // the second table filters column B to the value 12 (ECMA-376 §18.3.2.6 filters)
  const file = () => excelBook([['Tables', `<sheetData>${head(1)}${row(2)}${row(3)}${head(5)}${row(6)}${row(7)}</sheetData>`]], {
    parts: [table(1, 'A1:B3', '<autoFilter ref="A1:B3"/>'), table(2, 'A5:B7', '<autoFilter ref="A5:B7"><filterColumn colId="1"><filters><filter val="12"/></filters></filterColumn></autoFilter>')],
  });

  it('keeps the filter on the second table through a save and a reopen', async () => {
    const once = (await readXlsx(file())).book;
    expect(once.sheet.filter?.range).toMatchObject({ r1: 4, r2: 6 });
    const again = (await readXlsx(await writeXlsx(once, pictures))).book;
    expect(again.sheet.filter?.range).toMatchObject({ r1: 4, r2: 6 });
    expect(Object.keys(again.sheet.filter?.conditions ?? {})).toEqual(['1']);
  });

  const tablesOf = (saved: Uint8Array) => Object.keys(unzipSync(saved)).filter((n) => /^xl\/tables\/table\d+\.xml$/.test(n)).map((n) => part(saved, n));
  const tableAt = (saved: Uint8Array, ref: string) => tablesOf(saved).find((t) => t.includes(`ref="${ref}"`))!;

  it('keeps Data ▸ Filter off through a save and a reopen, every table keeping its buttons', async () => {
    const book = (await readXlsx(file())).book;
    book.edit('off', () => book.sheet.setFilter(null));
    const saved = await writeXlsx(book, pictures);
    expect((await readXlsx(saved)).book.sheet.filter).toBeNull();
    expect(tableAt(saved, 'A1:B3')).toContain('<autoFilter');
    expect(tableAt(saved, 'A5:B7')).toContain('<autoFilter ref="A5:B7"/>');
  });

  it('moves the filter from one table to another without taking the first table\'s buttons off', async () => {
    const book = (await readXlsx(file())).book;
    book.edit('off', () => book.sheet.setFilter(null));
    book.edit('on', () => { book.sheet.setFilter({ range: { r1: 0, c1: 0, r2: 2, c2: 1 }, conditions: {} }); book.sheet.setTableButtons({ r1: 0, c1: 0, r2: 2, c2: 1 }, true); });
    const saved = await writeXlsx(book, pictures);
    expect(tableAt(saved, 'A1:B3')).toContain('<autoFilter');
    expect(tableAt(saved, 'A5:B7')).toContain('<autoFilter');
    expect((await readXlsx(saved)).book.sheet.filter?.range).toMatchObject({ r1: 0, r2: 2 });
  });

  it('stops a filter on cells above a table at the row above it, on the page and in the file', async () => {
    const bytes = excelBook([['Tables', `<sheetData>${head(1)}${row(2)}${row(3)}${row(4)}${head(5)}${row(6)}${row(7)}</sheetData>`]], { parts: [table(2, 'A5:B7', '<autoFilter ref="A5:B7"/>')] });
    const book = (await readXlsx(bytes)).book;
    book.edit('on', () => book.sheet.setFilter({ range: { r1: 0, c1: 0, r2: 2, c2: 1 }, conditions: {} }));
    expect(book.sheet.filterRows()).toEqual({ r1: 1, r2: 3 });
    const sheet = part(await writeXlsx(book, pictures), 'xl/worksheets/sheet1.xml');
    expect(sheet).toContain('<autoFilter ref="A1:B4"');
  });
});

describe('a collapsed column group (F-X-003)', () => {
  // ECMA-376 Part 1, §18.3.1.13 col@collapsed: on the summary column beside a hidden group of
  // detail columns (to their right unless sheetPr outlinePr summaryRight="0")
  const sheet = (pr: string, cols: string) => `${pr}<cols>${cols}</cols><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData>`;
  const colsOf = (x: string) => [...x.matchAll(/<col [^>]*\/>/g)].map((m) => m[0]);

  it('keeps collapsed="1" on the summary column, though nothing else is set on it', async () => {
    const bytes = excelBook([['Groups', sheet('', '<col min="2" max="3" width="9" hidden="1" outlineLevel="1"/><col min="4" max="4" collapsed="1"/>')]]);
    const saved = part(await writeXlsx((await readXlsx(bytes)).book, pictures), 'xl/worksheets/sheet1.xml');
    const cols = colsOf(saved);
    expect(cols.find((c) => c.includes('min="4"'))).toContain('collapsed="1"');
    expect(cols.find((c) => c.includes('min="2"'))).toMatch(/hidden="1".*outlineLevel="1"/);
    // its width stays the sheet's own (not made a fixed width), and the next save says the same
    expect(cols.find((c) => c.includes('min="4"'))).not.toContain('customWidth');
    expect(part(await writeXlsx((await readXlsx(await writeXlsx((await readXlsx(bytes)).book, pictures))).book, pictures), 'xl/worksheets/sheet1.xml')).toBe(saved);
  });

  it('puts it at the left of the group when summaries are at the left', async () => {
    const bytes = excelBook([['Groups', sheet('<sheetPr><outlinePr summaryRight="0"/></sheetPr>', '<col min="1" max="1" collapsed="1"/><col min="2" max="3" width="9" hidden="1" outlineLevel="1"/>')]]);
    const saved = part(await writeXlsx((await readXlsx(bytes)).book, pictures), 'xl/worksheets/sheet1.xml');
    expect(colsOf(saved).find((c) => c.includes('min="1"'))).toContain('collapsed="1"');
  });
});

describe('a carriage return in a cell\'s text (F-X-002)', () => {
  // ECMA-376 Part 1, §22.9.2.19 ST_Xstring: a character XML can't hold as itself is written
  // _xHHHH_; a carriage return written as itself is read back as a line feed by XML's line-end rules
  it('is written as _x000D_ and comes back, through two saves', async () => {
    const bytes = excelBook([['Text', '<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>line one_x000D_\nline two</t></is></c></row></sheetData>']]);
    let { book } = await readXlsx(bytes);
    expect(book.sheet.effectiveInput(0, 0)).toBe('line one\r\nline two');
    for (let i = 0; i < 2; i++) {
      const saved = await writeXlsx(book, pictures);
      expect(part(saved, 'xl/sharedStrings.xml')).toContain('line one_x000D_\nline two');
      ({ book } = await readXlsx(saved));
      expect(book.sheet.effectiveInput(0, 0)).toBe('line one\r\nline two');
    }
  });
});

describe('a carriage return in a cell\'s text: the review\'s cases', () => {
  const twice = async (bytes: Uint8Array) => {
    let { book } = await readXlsx(bytes);
    for (let i = 0; i < 2; i++) ({ book } = await readXlsx(await writeXlsx(book, pictures)));
    return book;
  };
  it('keeps a lone carriage return, one at the start or end, and a typed "_x000D_" as typed', async () => {
    const cell = (r: number, t: string) => `<row r="${r}"><c r="A${r}" t="inlineStr"><is><t xml:space="preserve">${t}</t></is></c></row>`;
    const book = await twice(excelBook([['Text', `<sheetData>${cell(1, 'a_x000D_b')}${cell(2, '_x000D_start')}${cell(3, 'end_x000D_')}${cell(4, 'typed _x005F_x000D_')}</sheetData>`]]));
    expect([0, 1, 2, 3].map((r) => book.sheet.effectiveInput(r, 0))).toEqual(['a\rb', '\rstart', 'end\r', 'typed _x000D_']);
  });
  it('keeps one in a formula\'s text result', async () => {
    // a formula's cached text value (t="str") is ST_Xstring too: B1 takes A1's text
    const bytes = excelBook([['Text', '<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>a_x000D_b</t></is></c><c r="B1" t="str"><f>A1</f><v>a_x000D_b</v></c></row></sheetData>']]);
    const { book } = await readXlsx(bytes);
    expect(book.sheet.shownText(0, 1)).toBe('a\rb');
    const saved = await writeXlsx(book, pictures);
    expect(part(saved, 'xl/worksheets/sheet1.xml')).toContain('<f>A1</f><v>a_x000D_b</v>');
    expect((await readXlsx(saved)).book.sheet.shownText(0, 1)).toBe('a\rb');
  });
});

describe('a line break in a data validation message', () => {
  it('is kept through a save, not read back as a space', async () => {
    // ECMA-376 Part 1, §18.3.1.32 dataValidation@prompt: attribute text, a line feed written &#10;
    const bytes = excelBook([['Checked', '<sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData><dataValidations count="1"><dataValidation type="whole" allowBlank="1" showInputMessage="1" promptTitle="Yield" prompt="Whole numbers&#10;from 0 to 100" sqref="A1"><formula1>0</formula1><formula2>100</formula2></dataValidation></dataValidations>']]);
    const { book } = await readXlsx(bytes);
    expect(book.sheet.validations[0]?.prompt).toBe('Whole numbers\nfrom 0 to 100');
    const saved = await writeXlsx(book, pictures);
    expect(part(saved, 'xl/worksheets/sheet1.xml')).toContain('prompt="Whole numbers&#10;from 0 to 100"');
    expect((await readXlsx(saved)).book.sheet.validations[0]?.prompt).toBe('Whole numbers\nfrom 0 to 100');
  });
});

describe('a row Excel fitted to its text (F-X-004)', () => {
  // ECMA-376 Part 1, §18.3.1.73 row@ht without customHeight: a height Excel worked out itself
  it('keeps its height through two saves, and is a fitted row again when opened', async () => {
    const bytes = excelBook([['Rows', '<sheetData><row r="1"><c r="A1"><v>1</v></c></row><row r="7" ht="45"><c r="A7" t="inlineStr"><is><t>wrapped</t></is></c></row></sheetData>']]);
    const first = await writeXlsx((await readXlsx(bytes)).book, pictures);
    const { book } = await readXlsx(first);
    expect(book.sheet.fittedRows.has(6)).toBe(true);
    expect(book.sheet.rowHeights.has(6)).toBe(false);
    const second = await writeXlsx(book, pictures);
    expect(/<row r="7"[^>]*>/.exec(part(second, 'xl/worksheets/sheet1.xml'))?.[0]).toBe(/<row r="7"[^>]*>/.exec(part(first, 'xl/worksheets/sheet1.xml'))?.[0]);
    expect(part(second, 'xl/worksheets/sheet1.xml')).toMatch(/<row r="7" ht="45"/);
  });
});

describe('a row Excel fitted, saved by the app (its grid measuring rows)', () => {
  it('is saved with its height set, and is a fitted row again when opened', async () => {
    // the grid gives fitted rows back at Excel's height where it measures nothing taller (SheetView.autoHeights)
    const app = { ...pictures, rowHeights: (s: { fittedRows: Map<number, number> }) => new Map(s.fittedRows) };
    const bytes = excelBook([['Rows', '<sheetData><row r="1"><c r="A1"><v>1</v></c></row><row r="7" ht="45"><c r="A7" t="inlineStr"><is><t>wrapped</t></is></c></row></sheetData>']]);
    const first = await writeXlsx((await readXlsx(bytes)).book, app as typeof pictures);
    expect(part(first, 'xl/worksheets/sheet1.xml')).toMatch(/<row r="7" ht="45" customHeight="1"/);
    const { book } = await readXlsx(first);
    expect(book.sheet.fittedRows.has(6)).toBe(true);
    expect(part(await writeXlsx(book, app as typeof pictures), 'xl/worksheets/sheet1.xml')).toMatch(/<row r="7" ht="45" customHeight="1"/);
  });
});

describe('a row Excel fitted, which the grid measures a little differently', () => {
  it('is saved at Excel\'s height, set, and fitted again when opened', async () => {
    // (fonts here differ slightly from Excel's: the grid measures the wrapped row at 57 px, Excel fitted it to 60)
    const app = { ...pictures, rowHeights: (s: { fittedRows: Map<number, number> }) => new Map([...s.fittedRows].map(([r]) => [r, 57])) };
    const bytes = excelBook([['Rows', '<sheetData><row r="1"><c r="A1"><v>1</v></c></row><row r="7" ht="45"><c r="A7" t="inlineStr"><is><t>wrapped</t></is></c></row></sheetData>']]);
    const first = await writeXlsx((await readXlsx(bytes)).book, app as typeof pictures);
    expect(part(first, 'xl/worksheets/sheet1.xml')).toMatch(/<row r="7" ht="45" customHeight="1"/);
    const { book } = await readXlsx(first);
    expect(book.sheet.fittedRows.has(6)).toBe(true);
    expect(part(await writeXlsx(book, app as typeof pictures), 'xl/worksheets/sheet1.xml')).toMatch(/<row r="7" ht="45" customHeight="1"/);
  });
});
