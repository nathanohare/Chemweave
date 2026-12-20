// @vitest-environment jsdom
// Spreadsheet batch 8 ([B]): a molfile typed into a structure cell keeps its blank title line.
// (The Chart Pane fixes of this batch are tested in chart-pane.test.ts and chart-pane-doc.test.ts.)
// The molfile is a textbook molecule (ethanol), written here.

import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { rig, stubBrowser } from './review-batch12-harness';

stubBrowser();

// ethanol, its title line (the first) left blank
const ETHANOL = ['', '  test', '', '  3  2  0  0  0  0  0  0  0  0999 V2000',
  '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
  '    1.2990    0.7500    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
  '    2.5981    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0',
  '  1  2  1  0',
  '  2  3  1  0',
  'M  END'].join('\n');

describe('a molfile typed into a structure cell (coordinators #453)', () => {
  it('reaches the reader with its blank title line, only what follows M  END trimmed', async () => {
    const got: string[] = [];
    const { mode, wb } = rig(['Sheet1'], { toStructure: async (text: string) => { got.push(text); return { error: 'none' }; } } as never);
    wb.build(() => wb.sheet.setInput(0, 0, 'Structure'));
    mode.view.selectCell(1, 0);
    mode.view.editCell(ETHANOL + '\n  \n');
    mode.view.commitEdit();
    await Promise.resolve();
    expect(got).toEqual([ETHANOL]);
  });
});

describe('LET and newer functions in conditional-format and validation formulas, for Excel (coordinators #434)', () => {
  it('are written with Excel\'s _xlfn. and _xlpm. prefixes and read back without them', async () => {
    const { Workbook } = await import('../src/sheet/workbook');
    const { newCondFormat } = await import('../src/sheet/conditional');
    const { newValidation } = await import('../src/sheet/validation');
    const { writeXlsx, readXlsx } = await import('../src/io/xlsx');
    const { unzipSync, strFromU8 } = await import('fflate');
    const wb = new Workbook(['Sheet1']);
    wb.build(() => wb.sheet.setInput(0, 0, '7'));
    wb.edit('r', () => {
      wb.sheet.setCondFormats([newCondFormat([{ r1: 0, c1: 0, r2: 4, c2: 0 }], { kind: 'formula', formula: '=LET(x,A1,x>5)', look: { bold: true } })]);
      wb.sheet.setValidations([newValidation([{ r1: 0, c1: 1, r2: 4, c2: 1 }], { kind: 'custom', value1: '=LET(y,B1,XLOOKUP(y,A1:A5,A1:A5)>0)' })]);
    });
    const bytes = await writeXlsx(wb, { box: () => ({ w: 60, h: 40 }), picture: async () => null });
    const sheet = strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml']);
    expect(sheet).toContain('<formula>_xlfn.LET(_xlpm.x,A1,_xlpm.x&gt;5)</formula>');
    expect(sheet).toContain('<formula1>_xlfn.LET(_xlpm.y,B1,_xlfn.XLOOKUP(_xlpm.y,A1:A5,A1:A5)&gt;0)</formula1>');
    const back = (await readXlsx(bytes)).book.sheet;
    expect(back.condFormats[0].rule).toMatchObject({ kind: 'formula', formula: '=LET(x,A1,x>5)' });
    expect(back.validations[0].value1).toBe('=LET(y,B1,XLOOKUP(y,A1:A5,A1:A5)>0)');
  });
});

describe('the fixes above, as the reviews of them tried them', () => {
  it('a molfile followed by SD data fields keeps its blank title line too', async () => {
    const got: string[] = [];
    const { mode, wb } = rig(['Sheet1'], { toStructure: async (text: string) => { got.push(text); return { error: 'none' }; } } as never);
    wb.build(() => wb.sheet.setInput(0, 0, 'Structure'));
    mode.view.selectCell(1, 0);
    const sdf = ETHANOL + '\n> <Yield>\n85\n\n$$$$';
    mode.view.editCell(sdf + '\n');
    mode.view.commitEdit();
    await Promise.resolve();
    expect(got).toEqual([sdf]);
  }, 30_000); // (up to 2.5 s on a slow Checks machine, near the 5 s default; only the time limit changed)

  it('a newer function this program doesn\'t know keeps Excel\'s prefix in a conditional-format formula', async () => {
    const { Workbook } = await import('../src/sheet/workbook');
    const { newCondFormat } = await import('../src/sheet/conditional');
    const { writeXlsx, readXlsx } = await import('../src/io/xlsx');
    const { unzipSync, zipSync, strFromU8, strToU8 } = await import('fflate');
    const pictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
    const wb = new Workbook(['Sheet1']);
    wb.edit('r', () => wb.sheet.setCondFormats([newCondFormat([{ r1: 0, c1: 0, r2: 4, c2: 0 }], { kind: 'formula', formula: '=FOOBAR(A1)>1', look: { bold: true } })]));
    const f = unzipSync(await writeXlsx(wb, pictures));
    const name = 'xl/worksheets/sheet1.xml';
    const was = strFromU8(f[name]);
    // (Excel: a function newer than this program, with its prefix)
    const now = was.replace('<formula>FOOBAR(A1)&gt;1</formula>', '<formula>_xlfn.FOOBAR(A1)&gt;1</formula>');
    expect(now).not.toBe(was);
    f[name] = strToU8(now);
    const back = (await readXlsx(zipSync(f))).book;
    const again = strFromU8(unzipSync(await writeXlsx(back, pictures))[name]);
    expect(again).toContain('<formula>_xlfn.FOOBAR(A1)&gt;1</formula>');
  });
});
