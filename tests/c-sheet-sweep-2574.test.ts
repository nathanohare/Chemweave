// @vitest-environment jsdom
// Spreadsheet findings of coordinators #2574: results that are still being calculated, windows whose
// sheet changes while they wait, and what an Excel or OpenDocument file says that was lost on opening.
// Molar masses are those of IUPAC's 2021 standard atomic weights (methane 16.043, ethane 30.070,
// propane 44.097 g/mol). The files are built here: element names as in ECMA-376 Part 1 (18.2.28
// workbookPr date1904, 18.3.1.40 f, 21.2.2 charts), [MS-XLS] (NAME 2.4.150, PtgName 2.5.198.76) and
// OpenDocument 1.3 Part 3 (19.385 office:value). The other numbers are made up.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { rig, stubBrowser } from './review-batch12-harness';
import { MAX_COLS, MAX_ROWS } from '../src/sheet/refs';
import { isError } from '../src/sheet/values';
import { Workbook, type Sheet } from '../src/sheet/workbook';
import { captureView, applyView } from '../src/sheet/views';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { readXls } from '../src/io/xls';
import { readOds } from '../src/io/ods';
import { writeCfb } from '../src/io/cfb';
import { ToolWindow } from '../src/ui/tool-window';

const link = vi.hoisted(() => ({ answer: null as unknown }));
vi.mock('../src/ui/links-ui', async (load) => ({ ...(await load<object>()), askLink: async () => link.answer }));

const R = (r1: number, c1: number, r2 = r1, c2 = c1) => ({ r1, c1, r2, c2 });
const fill = (s: Sheet, rows: string[][]): void => rows.forEach((row, r) => row.forEach((v, c) => { if (v) s.setInput(r, c, v); }));
const codeOf = (v: unknown) => (isError(v as never) ? (v as { code: string }).code : v);
const contents = () => ({ atoms: [{ id: 1, x: 0, y: 0, z: 6, label: null, charge: 0, isotope: 0, just: 'auto' }], bonds: [], captions: [], arrows: [], shapes: [] }) as never;
const pause = (ms = 5) => new Promise((ok) => setTimeout(ok, ms));

const MW: Record<string, number> = { C: 16.043, CC: 30.07, CCC: 44.097 };
/** A mode whose chemistry answers only when `give()` is called. */
function waiting(host: object = {}) {
  let give = () => {};
  const gate = new Promise<void>((ok) => { give = ok; });
  const r = rig(['Sheet1'], host as never);
  r.priv.chem.engine = { ready: true, props: async (m: string[]) => { await gate; return m.map((t) => ({ mw: MW[t] ?? 16.043, smiles: MW[t] ? t : 'C', formula: 'CH4' })); }, substructure: async () => ({ results: [] }) };
  return { ...r, s: r.wb.sheet, give: () => give() };
}
const column = (s: Sheet, c: number, n: number) => Array.from({ length: n }, (_, i) => codeOf(s.value(i + 1, c)));
const submit = async (d: Element) => { d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true })); await pause(); };

beforeEach(() => {
  stubBrowser();
  // (jsdom has no dialogs)
  Object.assign(HTMLDialogElement.prototype, {
    show() { (this as HTMLDialogElement).open = true; }, showModal() { (this as HTMLDialogElement).open = true; },
    close() { (this as HTMLDialogElement).open = false; (this as HTMLDialogElement).dispatchEvent(new Event('close')); },
  });
});
afterEach(() => { ToolWindow.open?.close(); document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('results still being calculated', () => {
  it('a structure drawn from typed SMILES does not take the place of a formula typed meanwhile', async () => {
    let answer: (x: unknown) => void = () => {};
    const { wb, priv } = rig(['Sheet1'], { toStructure: () => new Promise((ok) => { answer = ok; }) } as never), s = wb.sheet;
    wb.edit('t', () => s.setInput(1, 0, 'c1ccccc1'));
    const drawn = priv.typedStructure(1, 0, 'c1ccccc1');
    wb.edit('t', () => s.setInput(1, 0, '="c1ccc"&"cc1"'));
    answer({ contents: contents(), notes: [] });
    await drawn;
    expect([s.cell(1, 0)?.input, s.cell(1, 0)?.structure]).toEqual(['="c1ccc"&"cc1"', undefined]);
  });

  it('Convert Column to Values converts the column asked for when one is put in before it', async () => {
    const { wb, s, priv, give } = waiting();
    wb.edit('t', () => {
      fill(s, [['SMILES', 'Text', 'MW'], ['C'], ['CC']]);
      s.setColDef(1, { formula: '=A2&""', firstRow: 1 });
      s.setColDef(2, { formula: '=MW(A2)', firstRow: 1 });
    });
    const done = priv.freezeColumn(2);
    wb.edit('t', () => s.insertCols(0, 1));
    give();
    await done;
    expect([...s.colDefs.keys()]).toEqual([2]);
    expect(column(s, 3, 2)).toEqual([16.043, 30.07]);
  });

  it('Structures from Names stops when the last column was filled in meanwhile', async () => {
    let answer: (x: unknown) => void = () => {};
    const { wb, mode, priv, flashes } = rig(['Sheet1'], { toStructure: () => new Promise((ok) => { answer = ok; }) } as never), s = wb.sheet;
    wb.edit('t', () => fill(s, [['Name'], ['methane']]));
    mode.view.select(R(1, 0), { r: 1, c: 0 });
    const done = priv.structureFromName();
    wb.edit('t', () => s.setInput(0, MAX_COLS - 1, 'last'));
    answer({ contents: contents(), notes: [] });
    await done;
    expect([s.value(0, MAX_COLS - 1), s.cell(1, 1)]).toEqual(['last', undefined]);
    expect(flashes.at(-1)).toMatch(/^To prevent possible loss of data/);
  });

  it('sorting by a column of =MW formulas waits for their values', async () => {
    const { wb, s, mode, priv, give } = waiting();
    wb.edit('t', () => fill(s, [['SMILES', 'MW'], ['CCC', '=MW(A2)'], ['C', '=MW(A3)'], ['CC', '=MW(A4)']]));
    expect(codeOf(s.value(1, 1))).toBe('#BUSY!');
    mode.view.selectCell(1, 1);
    const done = priv.sort(false);
    give();
    await done;
    expect(column(s, 0, 3)).toEqual(['C', 'CC', 'CCC']);
  });

  it('the Sort window waits for them too', async () => {
    const { wb, s, mode, priv, give } = waiting();
    wb.edit('t', () => fill(s, [['SMILES', 'MW'], ['CCC', '=MW(A2)'], ['C', '=MW(A3)'], ['CC', '=MW(A4)']]));
    mode.view.selectCell(1, 1);
    priv.data.sortDialog();
    const d = document.querySelector('dialog.sd-sort')!;
    await submit(d);
    expect(column(s, 0, 3)).toEqual(['CCC', 'C', 'CC']);
    give();
    await pause(150);
    expect(column(s, 0, 3)).toEqual(['C', 'CC', 'CCC']);
  });

  it('copied cells have the SMILES of their structures', async () => {
    const clip: string[] = [];
    const { wb, s, mode, give } = waiting({ writeCells: async (_own: string, text: string, html: string) => { clip.push(text, html); } });
    wb.edit('t', () => { fill(s, [['', 'x'], ['', 'y']]); s.setStructure(0, 0, contents()); });
    mode.view.select(R(0, 0, 1, 1), { r: 0, c: 0 });
    const done = mode.copy();
    give();
    await done;
    expect(clip[0]).toBe('C\tx\r\n\ty\r\n');
    expect(clip[1]).toContain('>C</td>');
  });

  it('a copy that waits gives way to a later one, and a paste waits for it', async () => {
    const clip = { own: '', text: 'before' };
    const { wb, s, mode, give } = waiting({
      writeCells: async (own: string, text: string) => { clip.own = own; clip.text = text; },
      readCells: async () => ({ own: clip.own || undefined, text: clip.text }),
    });
    wb.edit('t', () => fill(s, [['C', '=MW(A1)', 'later']]));
    mode.view.select(R(0, 0, 0, 1), { r: 0, c: 0 });
    const first = mode.copy();
    mode.view.select(R(0, 2), { r: 0, c: 2 });
    await mode.copy();
    mode.view.select(R(0, 0, 0, 1), { r: 0, c: 0 });
    expect(clip.text).toBe('later\r\n');
    const third = mode.copy();
    mode.view.selectCell(3, 0);
    const pasted = mode.paste(null);
    give();
    await Promise.all([first, third, pasted]);
    expect(clip.text).toBe('C\t16.043\r\n');
    expect([s.cell(3, 0)?.input, s.cell(3, 1)?.input]).toEqual(['C', '=MW(A4)']);
  });

  it('a paste after a copy that waits pastes nothing when the copy came to nothing, and Escape ends such a copy', async () => {
    for (const escape of [false, true]) {
      const clip = { own: '', text: 'before' };
      const { wb, s, mode, give, flashes } = waiting({
        writeCells: async (own: string, text: string) => { clip.own = own; clip.text = text; },
        readCells: async () => ({ own: clip.own || undefined, text: clip.text }),
      });
      wb.edit('t', () => fill(s, [['C', '=MW(A1)']]));
      mode.view.select(R(0, 0, 0, 1), { r: 0, c: 0 });
      const copied = mode.copy();
      mode.view.selectCell(3, 0);
      const pasted = mode.paste(null);
      // (Escape, or a change of the workbook, for which the copy is given up: what was on the clipboard before is not pasted for it)
      if (escape) { mode.escapeCopy(); expect(flashes.at(-1)).toBe('The cells were not copied.'); await pasted; } else wb.edit('t', () => s.setInput(9, 0, 'x'));
      expect(s.cell(3, 0)?.input).toBe(undefined);
      // (a paste asked for after Escape is of the clipboard as it is, at once)
      if (escape) { await mode.paste(null); expect(s.cell(3, 0)?.input).toBe('before'); }
      give();
      await Promise.all([copied, pasted]);
      expect([clip.text, s.cell(3, 0)?.input]).toEqual(['before', escape ? 'before' : undefined]);
    }
  });
});

describe('windows and commands', () => {
  it('Insert Link keeps the values of a property column and of a spilled array', async () => {
    const { wb, mode, priv } = rig(), s = wb.sheet;
    wb.edit('t', () => {
      fill(s, [['n', 'twice', '=SEQUENCE(3)'], ['4'], ['5']]);
      s.setColDef(1, { formula: '=A2*2', firstRow: 1 });
    });
    link.answer = { link: 'https://example.org/' };
    mode.view.select(R(1, 1, 1, 2), { r: 1, c: 1 });
    await priv.editLink();
    expect([codeOf(s.value(1, 1)), codeOf(s.value(0, 2)), codeOf(s.value(1, 2)), codeOf(s.value(2, 2))]).toEqual([8, 1, 2, 3]);
    expect([s.cell(1, 1)?.link, s.cell(1, 1)?.input]).toEqual(['https://example.org/', undefined]);
  });

  it('Goal Seek refuses a changing cell that holds a structure', async () => {
    const { wb, mode, priv } = rig(), s = wb.sheet;
    wb.edit('t', () => { s.setStructure(0, 0, contents()); s.setInput(0, 1, '=N(A1)*2+1'); });
    mode.view.selectCell(0, 1);
    priv.analysis.goalSeekWindow();
    const d = document.querySelector('dialog.goal-seek')!, [set, by] = [...d.querySelectorAll<HTMLInputElement>('input.ref-box')];
    set.value = '$B$1';
    by.value = '$A$1';
    d.querySelector<HTMLInputElement>('input[inputmode=decimal]')!.value = '11';
    await submit(d);
    expect(d.textContent).toContain('can\'t hold a structure');
    expect(s.cell(0, 0)?.input).toBeUndefined();
  });

  const describeCells = async (input: string, cells: [number, number, string][]) => {
    const { wb, mode, priv } = rig(), s = wb.sheet;
    wb.edit('t', () => { for (const [r, c, v] of cells) s.setInput(r, c, v); });
    mode.view.selectCell(0, 0);
    priv.analysis.openTool('Descriptive Statistics');
    const d = [...document.querySelectorAll('dialog.tool-window')].pop()!;
    d.querySelector<HTMLInputElement>('input.ref-box')!.value = input;
    for (const b of d.querySelectorAll<HTMLInputElement>('input[type=checkbox]')) if (b.parentElement?.textContent === 'Summary statistics') b.checked = true;
    await submit(d);
    return { text: d.textContent ?? '', sheets: wb.sheets.length };
  };

  it('Data Analysis says that an input range is one block of cells', async () => {
    const got = await describeCells('A1:A3,C1:C3', [[0, 0, '1'], [1, 0, '2'], [2, 0, '3'], [0, 2, '4']]);
    expect(got.text).toContain('more than one block of cells');
    expect(got.sheets).toBe(1);
  });

  it('Data Analysis refuses an input range of a great many empty cells', async () => {
    // (two filled cells far apart: 21 million cells between them)
    const got = await describeCells(`A1:T${MAX_ROWS}`, [[0, 0, '1'], [MAX_ROWS - 1, 19, '2']]);
    expect(got.text).toContain('too many cells');
  }, 120_000);

  it('Format as Table keeps a repeated header that reads as a formula as text', async () => {
    const { wb, mode, priv } = rig(), s = wb.sheet;
    wb.edit('t', () => fill(s, [["'=1+1", "'=1+1"], ['1', '2']]));
    mode.view.select(R(0, 0, 1, 1), { r: 0, c: 0 });
    const done = priv.formatting.formatAsTable('TableStyleMedium2');
    await pause();
    await submit([...document.querySelectorAll('dialog')].pop()!);
    await done;
    expect([s.shownText(0, 0), s.shownText(0, 1)]).toEqual(['=1+1', '=1+12']);
  });

  it('copying thousands of merged rows does not go through every row for each', () => {
    const { wb, priv } = rig(), s = wb.sheet, n = 80_000;
    wb.build(() => { for (let r = 0; r < n; r++) s.setInput(r, 0, 'x'); s.setMerges(Array.from({ length: n }, (_, r) => R(r, 0, r, 1))); });
    const t = performance.now(), html = priv.htmlTable(s, R(0, 0, n - 1, 1)) as string;
    expect(performance.now() - t).toBeLessThan(4000);
    expect(html.split(' colspan="2"').length).toBe(n + 1);
  }, 60_000);

  it('Create Names from thousands of labels does not compare each with all the others', async () => {
    const { wb, mode, priv } = rig(), s = wb.sheet, n = 12_000;
    wb.build(() => { for (let r = 0; r < n; r++) { s.setInput(r, 0, `Sample_${r}`); s.setInput(r, 1, String(r)); } s.setInput(n, 0, 'sample_5'); s.setInput(n, 1, '1'); });
    mode.view.select(R(0, 0, n, 1), { r: 0, c: 0 });
    priv.formulas.createFromSelection();
    const d = [...document.querySelectorAll('dialog')].pop()!, [top, left] = d.querySelectorAll<HTMLInputElement>('input[type=checkbox]');
    top.checked = false; left.checked = true;
    const t = performance.now();
    await submit(d);
    expect(performance.now() - t).toBeLessThan(2500);
    expect(wb.names.length).toBe(n);
  }, 60_000);
});

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const zip = (f: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, strToU8(v)])));
const rels = (x: string) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${x}</Relationships>`;
const PICTURES = { box: () => ({ w: 60, h: 40 }), png: async () => null, async cdx() { return null; } } as never;
/** A workbook of one sheet; `pr` goes at its start, `more` are other parts. */
const excel = (rows: string, pr = '', more: Record<string, string> = {}) => zip({
  '[Content_Types].xml': `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>`,
  '_rels/.rels': rels(`<Relationship Id="a" Type="${REL}/officeDocument" Target="xl/workbook.xml"/>`),
  'xl/workbook.xml': `<workbook xmlns="${MAIN}" xmlns:r="${REL}">${pr}<sheets><sheet name="Data" sheetId="1" r:id="r1"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': rels(`<Relationship Id="r1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="r3" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/>`),
  'xl/worksheets/sheet1.xml': `<worksheet xmlns="${MAIN}"><sheetData>${rows}</sheetData></worksheet>`,
  // (style 1: a date)
  'xl/styles.xml': `<styleSheet xmlns="${MAIN}"><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14" applyNumberFormat="1"/></cellXfs></styleSheet>`,
  ...more,
});
const partsOf = (bytes: Uint8Array) => Object.fromEntries(Object.entries(unzipSync(bytes)).map(([p, b]) => [p, strFromU8(b)]));
const changed = (bytes: Uint8Array, change: (path: string, xml: string) => string | null) => zipSync(Object.fromEntries(Object.entries(unzipSync(bytes)).flatMap(([p, b]) => {
  if (!/\.(?:xml|rels)$/.test(p)) return [[p, b]];
  const now = change(p, strFromU8(b));
  return now === null ? [] : [[p, strToU8(now)]];
})));
const save = (wb: Workbook) => writeXlsx(wb, PICTURES);
const cellXml = async (wb: Workbook, ref: string) => {
  const xml = partsOf(await save(wb))['xl/worksheets/sheet1.xml'], at = xml.indexOf(`<c r="${ref}"`);
  return at < 0 ? '' : xml.slice(at, xml.indexOf('</c>', at) + 4);
};

describe('an Excel file', () => {
  it('keeps the block of an array formula that uses chemistry', async () => {
    const wb = new Workbook(['Data']), s = wb.sheet;
    wb.edit('t', () => { fill(s, [['CC'], ['CCC']]); s.setCell(0, 2, { input: '=MW(A1:A2)', array: { rows: 4, cols: 1 } }); });
    const back = (await readXlsx(await save(wb))).book.sheet;
    expect([back.cell(0, 2)?.input, back.cell(0, 2)?.array]).toEqual(['=MW(A1:A2)', { rows: 4, cols: 1 }]);
  });

  it('gives such a block the rows it has left after one was deleted in Excel', async () => {
    const wb = new Workbook(['Data']), s = wb.sheet;
    wb.edit('t', () => { fill(s, [['SMILES'], ['C'], ['CC'], ['CCC']]); s.setInput(4, 2, 'below'); s.setCell(1, 2, { input: '=MW(A2:A4)', array: { rows: 3, cols: 1 } }); });
    // (row 3 taken out, those below it up by one, and the names' references with them, as Excel does)
    const up = (n: number) => (n > 3 ? n - 1 : n);
    const back = (await readXlsx(changed(await save(wb), (p, x) => (p !== 'xl/worksheets/sheet1.xml' ? x.replace('Data!$3:$3,Data!$4:$4', 'Data!#REF!,Data!$3:$3')
      : x.replace(/<row r="3".*?<\/row>/, '').replace(/<(row|c) r="([A-Z]*)(\d+)"/g, (_m, t: string, c: string, n: string) => `<${t} r="${c}${up(Number(n))}"`))))).book.sheet;
    expect([back.cell(1, 2)?.input, back.cell(1, 2)?.array?.rows, back.value(3, 2)]).toEqual(['=MW(A2:A3)', 2, 'below']);
  });

  it('counting its days from 1904 says which formulas give other values here, and keeps Excel\'s', async () => {
    // (43000 counted from 1904 is held here as 44462: 1462 days lie between the two counts)
    const { book, warnings } = await readXlsx(excel('<row r="1"><c r="A1" s="1"><v>43000</v></c><c r="B1" t="b"><f>A1=43000</f><v>1</v></c><c r="C1"><f>A1-43000</f><v>0</v></c><c r="D1" s="1"><f>A1+1</f><v>43001</v></c><c r="E1"><f>2+2</f><v>4</v></c></row>', '<workbookPr date1904="1"/>'));
    expect(book.sheet.value(0, 0)).toBe(44462);
    const note = warnings.find((w) => w.includes('1904')) ?? '';
    expect(note).toContain('2 formulas');
    expect(note).toContain('Data!B1, Data!C1.');
    expect(await cellXml(book, 'B1')).toContain('<v>1</v>');
    expect(await cellXml(book, 'C1')).toContain('<v>0</v>');
    expect(await cellXml(book, 'D1')).toContain('<v>43001</v>');
  });

  it('counting its days from 1904 says nothing of formulas that give today\'s days, and finds those that read a calculated date', async () => {
    const { warnings } = await readXlsx(excel('<row r="1"><c r="A1" s="1"><v>43000</v></c><c r="B1" s="1"><f>TODAY()</f><v>43100</v></c><c r="C1"><f>B1-A1</f><v>100</v></c><c r="D1"><f>C1+1</f><v>101</v></c><c r="E1" s="1"><f>A1+1</f><v>43001</v></c><c r="F1"><f>E1-43000</f><v>1</v></c></row>', '<workbookPr date1904="1"/>'));
    expect(warnings.filter((w) => w.includes('1904')).join()).toContain('than in Excel: Data!F1. Its value');
  });

  it('counting its days from 1904 tells today\'s days in cells shown as dates and in names from others', async () => {
    const said = async (cells: string, names = '') => (await readXlsx(excel(`<row r="1"><c r="A1" s="1"><v>43000</v></c>${cells}</row>`, `<workbookPr date1904="1"/>${names}`))).warnings.filter((w) => w.includes('1904')).join();
    // (a week from today, shown as a date, and the days until then)
    expect(await said('<c r="B1" s="1"><f>TODAY()</f><v>43100</v></c><c r="C1" s="1"><f>B1+7</f><v>43107</v></c><c r="D1"><f>C1-A1</f><v>107</v></c>')).toBe('');
    // (a date that is another one here: twice a date)
    expect(await said('<c r="B1" s="1"><f>A1*2</f><v>86000</v></c>')).toContain('Data!B1');
    // (a name is found whole: "Day" is not in the name Daybreak, nor the function DAY; and one that reads such a name is one too)
    const NAMES = (x: string) => `<definedNames>${x}</definedNames>`, day = '<definedName name="Day">TODAY()</definedName><definedName name="Daybreak">6</definedName><definedName name="Later">Day+1</definedName>';
    const parts = (f: string, v: number) => { const x = partsOf(excel(`<row r="1"><c r="A1" s="1"><v>43000</v></c><c r="B1"><f>${f}</f><v>${v}</v></c></row>`, '<workbookPr date1904="1"/>')); return zip({ ...x, 'xl/workbook.xml': x['xl/workbook.xml'].replace('</sheets>', `</sheets>${NAMES(day)}`) }); };
    const of = async (f: string, v: number) => (await readXlsx(parts(f, v))).warnings.filter((w) => w.includes('1904')).join();
    expect(await of('A1-43000+Daybreak', 6)).toContain('Data!B1');
    expect(await of('A1-43000+DAY(5)', 5)).toContain('Data!B1');
    expect(await of('A1-Later', 100)).toBe('');
  });

  it('counting its days from 1904 with thousands of names of today\'s date opens at once', async () => {
    const n = 6000, x = partsOf(excel(`<row r="1"><c r="A1" s="1"><v>43000</v></c></row>${Array.from({ length: n }, (_, i) => `<row r="${i + 2}"><c r="A${i + 2}"><f>2+${i}</f><v>${i + 2}</v></c></row>`).join('')}`, '<workbookPr date1904="1"/>'));
    const names = Array.from({ length: n }, (_, i) => `<definedName name="day_${i}">TODAY()</definedName>`).join('');
    const t = performance.now();
    await readXlsx(zip({ ...x, 'xl/workbook.xml': x['xl/workbook.xml'].replace('</sheets>', `</sheets><definedNames>${names}</definedNames>`) }));
    expect(performance.now() - t).toBeLessThan(6000);
  }, 60_000);

  it('keeps Excel\'s value of a formula it can\'t calculate when the cell is formatted', async () => {
    const { book } = await readXlsx(excel('<row r="1"><c r="A1"><f>CUBEVALUE("Sales","[All]")</f><v>42</v></c></row>'));
    book.edit('Bold', () => book.sheet.patchStyle(R(0, 0), { bold: true }));
    book.edit('Fill', () => book.sheet.patchStyle(R(0, 0), { fill: '#ffff00' }));
    expect(await cellXml(book, 'A1')).toContain('<v>42</v>');
    // (another formula has no value from the file)
    book.edit('Typing', () => book.sheet.setInput(0, 0, '=CUBEVALUE("Sales","[None]")'));
    expect(await cellXml(book, 'A1')).toContain('#NAME?');
  });

  const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
  it('says when a chart keeps older values because a cell of its data holds an error', async () => {
    const { refreshChartCaches } = await import('../src/io/xlsx-chart'), { cacheValues } = await import('../src/io/xlsx');
    const wb = new Workbook(['Data']), s = wb.sheet;
    wb.edit('t', () => fill(s, [['1'], ['=1/0'], ['3']]));
    const chart = `<c:chartSpace xmlns:c="${C}"><c:ser><c:val><c:numRef><c:f>Data!$A$1:$A$3</c:f><c:numCache><c:ptCount val="3"/><c:pt idx="0"><c:v>1</c:v></c:pt><c:pt idx="1"><c:v>#DIV/0!</c:v></c:pt><c:pt idx="2"><c:v>3</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser></c:chartSpace>`;
    const said = () => { let n = 0; refreshChartCaches(chart, (f, text, work) => cacheValues(wb, s, f, text, () => undefined, work), () => { n++; }); return n; };
    expect(said()).toBe(0);
    wb.edit('t', () => s.setInput(2, 0, '30'));
    expect(said()).toBe(1);
    // (a cell that had a number when the chart was written)
    wb.edit('t', () => fill(s, [['=1/0'], [''], ['3']]));
    expect(said()).toBe(1);
  });

  it('keeps what a custom view holds of a sheet renamed in Excel', async () => {
    const wb = new Workbook(['Old', 'Other']), s = wb.sheets[0];
    wb.edit('t', () => { fill(s, [['a'], ['b'], ['c']]); s.setRowHidden(1, true); });
    const view = captureView(wb, 'Short', { printSettings: false, hiddenAndFilters: true });
    wb.edit('t', () => { s.setRowHidden(1, false); wb.setCustomViews([view]); });
    const { book } = await readXlsx(changed(await save(wb), (p, x) => (p === 'xl/workbook.xml' ? x.replaceAll('name="Old"', 'name="New"').replaceAll('Old!', 'New!') : x)));
    expect(book.sheets.map((x) => x.name)).toEqual(['New', 'Other']);
    expect([book.customViews[0].activeSheet, book.customViews[0].sheets.map((x) => x.sheet)]).toEqual(['New', ['New', 'Other']]);
    book.edit('View', () => applyView(book, book.customViews[0]));
    expect([...book.sheets[0].hiddenRows.keys()]).toEqual([1]);
  });

  it('gets a comment back from its copy when the comments themselves are missing', async () => {
    const wb = new Workbook(['Data']);
    wb.edit('t', () => wb.sheet.setNote(0, 0, { kind: 'comment', author: 'Researcher', date: '2026-01-01T00:00:00Z', text: 'Check this', replies: [{ author: 'Reviewer', date: '2026-01-02T00:00:00Z', text: 'Done' }] } as never));
    const bytes = changed(await save(wb), (p, x) => (/threadedComment|persons?\//.test(p) ? null : x.replace(/<(?:Relationship|Override) [^>]*(?:threadedComment|persons?\/)[^>]*\/>/g, '')));
    const note = (await readXlsx(bytes)).book.sheet.noteAt(0, 0);
    expect([note?.kind, note?.text, note?.kind === 'comment' ? note.replies?.map((x) => [x.author, x.text]) : null]).toEqual(['comment', 'Check this', [['Reviewer', 'Done']]]);
  });

  it('opens thousands of cells sharing one long formatted text at once', async () => {
    const long = 'a'.repeat(16_000), n = 400;
    const strings = `<sst xmlns="${MAIN}"><si><r><t>${long}</t></r><r><rPr><b/></rPr><t>${long}</t></r></si></sst>`;
    const file = excel(Array.from({ length: n }, (_, r) => `<row r="${r + 1}"><c r="A${r + 1}" t="s"><v>0</v></c></row>`).join(''), '', { 'xl/sharedStrings.xml': strings });
    const t = performance.now(), { book } = await readXlsx(file);
    expect(performance.now() - t).toBeLessThan(2500);
    expect(book.sheet.cell(n - 1, 0)?.runs?.map((x) => [x.text.length, !!x.bold])).toEqual([[16_000, false], [16_000, true]]);
  }, 60_000);
});

describe('files of other kinds', () => {
  const u16 = (v: number) => [v & 0xff, (v >> 8) & 0xff], u32 = (v: number) => [...u16(v & 0xffff), ...u16(v >>> 16)], latin = (t: string) => [...t].map((c) => c.charCodeAt(0));
  const rec = (id: number, data: number[]): number[] => [...u16(id), ...u16(data.length), ...data];
  const f64 = (v: number) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v, true); return [...b]; };
  const BOF = (type: number) => rec(0x0809, [...u16(0x0600), ...u16(type), ...Array(12).fill(0)]), EOF = rec(0x000a, []);
  const SHEET = (at: number, name: string) => rec(0x0085, [...u32(at), 0, 0, name.length, 0, ...latin(name)]);
  const NAME = (name: string, itab: number, rgce: number[]) => rec(0x0018, [...u16(0), 0, name.length, ...u16(rgce.length), ...u16(0), ...u16(itab), 0, 0, 0, 0, 0, ...latin(name), ...rgce]);
  const FORMULA = (r: number, cached: number, rgce: number[]) => rec(0x0006, [...u16(r), ...u16(0), ...u16(0), ...f64(cached), ...u16(0), ...u32(0), ...u16(rgce.length), ...rgce]);
  const INT = (n: number) => [0x1e, ...u16(n)], USE = (n: number) => [0x23, ...u16(n), 0, 0];
  const xls = (names: number[], sheets: number[][]) => {
    const head = (at: number[]) => [...BOF(5), ...at.flatMap((a, i) => SHEET(a, `S${i + 1}`)), ...names, ...EOF];
    let at = head(sheets.map(() => 0)).length;
    const from = sheets.map((s) => { const a = at; at += s.length; return a; });
    return writeCfb([['Workbook', new Uint8Array([...head(from), ...sheets.flat()])]]);
  };

  it('an .xls formula with a name of the workbook does not take the sheet\'s own name spelled the same', () => {
    // (name 1 is the workbook's X, 100; name 2 is S1's own, 5)
    const sheet = (...f: number[][]) => [...BOF(0x10), ...f.flat(), ...EOF];
    const names = [...NAME('X', 0, INT(100)), ...NAME('x', 1, INT(5))];
    const { book } = readXls(xls(names, [sheet(FORMULA(0, 100, USE(1)), FORMULA(1, 5, USE(2))), sheet(FORMULA(0, 100, USE(1)))]));
    expect(book.sheets.map((s) => [s.value(0, 0), s.value(1, 0)])).toEqual([[100, 5], [100, null]]);
    // (with no sheet to say it by, the value Excel saved)
    const one = readXls(xls(names, [sheet(FORMULA(0, 100, USE(1)))])).book;
    expect(one.sheet.value(0, 0)).toBe(100);
  });

  it('an .xls name of the workbook that uses such a name reads the workbook\'s', () => {
    // (name 3 is the workbook's Y, =X)
    const names = [...NAME('X', 0, INT(100)), ...NAME('X', 1, INT(5)), ...NAME('Y', 0, USE(1))], sheet = [...BOF(0x10), ...FORMULA(0, 100, USE(3)), ...EOF];
    expect(readXls(xls(names, [sheet, sheet])).book.sheets.map((s) => s.value(0, 0))).toEqual([100, 100]);
    // (where every sheet has its own X, the values Excel saved)
    const both = [...NAME('X', 0, INT(100)), ...NAME('X', 1, INT(5)), ...NAME('X', 2, INT(6)), ...NAME('Y', 0, USE(1))], uses = [...BOF(0x10), ...FORMULA(0, 100, USE(4)), ...EOF];
    expect(readXls(xls(both, [uses, uses])).book.sheets.map((s) => s.value(0, 0))).toEqual([100, 100]);
  });

  it('an .xls file with thousands of names that use one another opens at once', () => {
    const n = 6000, names: number[] = [];
    for (let i = 0; i < n; i++) for (const b of NAME(`N${i}`, i % 2, i ? USE(i) : INT(1))) names.push(b);
    const sheet = [...BOF(0x10), ...FORMULA(0, 1, INT(1)), ...EOF], file = xls(names, [sheet, sheet]), t = performance.now();
    readXls(file);
    expect(performance.now() - t).toBeLessThan(4000);
  }, 60_000);

  it('an .ods formula that can\'t be calculated here saves with the value the file had', async () => {
    const O = 'urn:oasis:names:tc:opendocument:xmlns:';
    const cell = (v: string) => `<table:table-cell table:formula="of:=CUBEVALUE(&quot;Sales&quot;;&quot;[All]&quot;)" ${v}/>`;
    const { book } = readOds(zip({
      mimetype: 'application/vnd.oasis.opendocument.spreadsheet',
      'content.xml': `<office:document-content xmlns:office="${O}office:1.0" xmlns:table="${O}table:1.0" xmlns:text="${O}text:1.0"><office:body><office:spreadsheet><table:table table:name="Data"><table:table-row>${cell('office:value-type="float" office:value="42"')}${cell('office:value-type="string" office:string-value="many"')}${cell('office:value-type="boolean"')}</table:table-row></table:table></office:spreadsheet></office:body></office:document-content>`,
    }));
    expect(codeOf(book.sheet.value(0, 0))).toBe('#NAME?');
    expect(await cellXml(book, 'A1')).toContain('<v>42</v>');
    expect(await cellXml(book, 'B1')).toContain('<v>many</v>');
    // (nor is a value made up where the file has none)
    expect(await cellXml(book, 'C1')).not.toContain('<v>0</v>');
  });
});
