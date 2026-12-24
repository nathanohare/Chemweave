// @vitest-environment jsdom
//
// Text pasted into the cells of a sheet, from a text box or from another program: what its raised and lowered parts, and a line's = sign,
// mean there (coordinators #2239). Everything pasted is built here.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Doc, type TextRun } from '../src/model';
import { textOfDrawing } from '../src/sheet/drawing-text';
import { runsOf } from '../src/sheet/rich-text';
import { Workbook } from '../src/sheet/workbook';
import { pasteSpecial } from '../src/sheet/data-tools';
import { rig, stubBrowser } from './review-batch12-harness';

vi.setConfig({ testTimeout: 60000 });
beforeEach(() => { stubBrowser(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

const block = (runs: TextRun[]) => { const d = new Doc(); d.edit('Draw', () => { d.addCaption({ x: 0, y: 0, runs, justify: 'left' }); }); return textOfDrawing(d.contents())!; };
/** A1 after pasting: what it holds, what it shows, and its runs with where each is. */
const pasted = (runs: TextRun[], special = false) => {
  const s = new Workbook().sheets[0];
  s.wb.edit('Paste', () => { if (special) pasteSpecial(s, { row: 0, col: 0 }, block(runs), { what: 'all' }); else s.paste({ row: 0, col: 0 }, block(runs)); });
  return { value: s.value(0, 0), shown: s.shownText(0, 0), runs: runsOf(s.cell(0, 0))?.map((r) => `${r.text}${r.pos ? `:${r.pos}` : ''}`) };
};

describe('a text box pasted into a cell', () => {
  it('keeps 10⁵ as it is written, not as the number 105', () => {
    for (const special of [false, true]) {
      expect(pasted([{ text: '10' }, { text: '5', sup: true }], special)).toEqual({ value: '105', shown: '105', runs: ['10', '5:sup'] });
      expect(pasted([{ text: '10' }, { text: '-5', sup: true }], special)).toEqual({ value: '10-5', shown: '10-5', runs: ['10', '-5:sup'] });
      expect(pasted([{ text: '10' }, { text: '5', sup: true }, { text: ' mg' }], special)).toEqual({ value: '105 mg', shown: '105 mg', runs: ['10', '5:sup', ' mg'] });
      expect(pasted([{ text: '0.5' }, { text: '2', sub: true }], special).value).toBe('0.52');
    }
  });
  it('keeps the raised part with Paste Values, by both commands', () => {
    const b = block([{ text: '10', bold: true }, { text: '5', sup: true }]);
    for (const special of [false, true]) {
      const s = new Workbook().sheets[0];
      s.wb.edit('Paste', () => { if (special) pasteSpecial(s, { row: 0, col: 0 }, b, { what: 'values' }); else s.paste({ row: 0, col: 0 }, b, 'values'); });
      expect(runsOf(s.cell(0, 0))).toEqual([{ text: '10' }, { text: '5', pos: 'sup' }]);
    }
  });
  it('keeps a line that starts with = as text', () => {
    expect(pasted([{ text: '= 5' }]).value).toBe('= 5');
    expect(pasted([{ text: '=A2+1' }]).value).toBe('=A2+1');
  });
  it('keeps a number with a raised part in its unit a number', () => {
    expect(pasted([{ text: '25 ' }, { text: 'o', sup: true }, { text: 'C' }]).value).toBe(25);
    expect(pasted([{ text: '1.05 g/cm' }, { text: '3', sup: true }]).value).toBe(1.05);
  });
  it('still gives a number for a number, whatever its look', () => {
    expect(pasted([{ text: '105' }]).value).toBe(105);
    expect(pasted([{ text: '10', bold: true }, { text: '5' }]).value).toBe(105);
    expect(pasted([{ text: 'H' }, { text: '2', sub: true }, { text: 'O' }])).toEqual({ value: 'H2O', shown: 'H2O', runs: ['H', '2:sub', 'O'] });
  });
});

/** The cells of a sheet from A1 after pasting text whose HTML is `html`, by Paste or by Paste Special. */
const pastedText = async (text: string, html: string, special = false, what = 'all') => {
  const w = rig(['Sheet1'], { readCells: async () => ({ text, html, foreign: true }) } as never);
  w.mode.view.select({ r1: 0, c1: 0, r2: 0, c2: 0 }, { r: 0, c: 0 });
  if (special) await w.mode.pasteWith({ what, op: 'none', skipBlanks: false, transpose: false } as never);
  else await w.mode.paste(null);
  const s = w.wb.sheet;
  return (r: number, c: number) => ({ value: s.value(r, c), runs: runsOf(s.cell(r, c))?.map((x) => `${x.text}${x.pos ? `:${x.pos}` : ''}`) });
};

describe('a number with a raised part copied from another program', () => {
  it('stays as it is written, from a table or a line of text', async () => {
    for (const special of [false, true]) {
      const at = await pastedText('x\t105\r\n7\t105\r\n', '<table><tr><td>x</td><td>10<sup>5</sup></td></tr><tr><td>7</td><td>105</td></tr></table>', special);
      expect(at(0, 1)).toEqual({ value: '105', runs: ['10', '5:sup'] });
      expect([at(1, 0).value, at(1, 1).value]).toEqual([7, 105]);
      const line = await pastedText('105', '<p>10<span style="vertical-align:super">5</span></p>', special);
      expect(line(0, 0)).toEqual({ value: '105', runs: ['10', '5:sup'] });
    }
  });
  it('leaves other cells as the text gives them', async () => {
    const at = await pastedText('105\tH2O\t=1+1\r\n', '<table><tr><td><sup>105</sup></td><td>H<sub>2</sub>O</td><td>=1+1</td></tr></table>');
    expect([at(0, 0).value, at(0, 1), at(0, 2).value]).toEqual([105, { value: 'H2O', runs: undefined }, 2]);
    // (HTML with other words than the text: the text is what is pasted)
    expect((await pastedText('106', '<p>10<sup>5</sup></p>'))(0, 0).value).toBe(106);
  });
  it('is found under a heading, a caption or blank lines, and only where it is', async () => {
    // (the text and the HTML as Chrome puts them on the clipboard)
    const under = await pastedText('Counts\n\n105\n105\n', '<h3>Counts</h3><table><tbody><tr><td>105</td></tr><tr><td>10<sup>5</sup></td></tr></tbody></table>');
    expect([under(2, 0).value, under(3, 0)]).toEqual([105, { value: '105', runs: ['10', '5:sup'] }]);
    const lines = await pastedText('Samples\n\n105', '<p>Samples</p><p>10<sup>5</sup></p>');
    expect(lines(2, 0).runs).toEqual(['10', '5:sup']);
    const list = await pastedText('1.\t<105\n2.\t105', '<ol><li>&lt;10<sup>5</sup></li><li>105</li></ol>');
    expect([list(0, 1), list(1, 1).value]).toEqual([{ value: '<105', runs: ['<10', '5:sup'] }, 105]);
  });
  it('is found beside e, a point, letters a page shows as capitals and any list mark', async () => {
    const at = await pastedText('COUNTS\t2e-3\t10.5\n*\t1.0e5', '<table><tr><td>Counts</td><td>2e<sup>-3</sup></td><td>10<sup>.5</sup></td></tr></table><ul><li>1.0e<sup>5</sup></li></ul>');
    expect([at(0, 1).runs, at(0, 2).runs, at(1, 1).runs]).toEqual([['2e', '-3:sup'], ['10', '.5:sup'], ['1.0e', '5:sup']]);
  });
  it('is found where a page raises it by its own style', async () => {
    // (normalize.css's rule for sup, as Chrome writes it into a copy)
    const at = await pastedText('105', '<p>10<sup style="font-size: 12px; line-height: 0; position: relative; vertical-align: baseline; top: -0.5em;">5</sup></p>');
    expect(at(0, 0).runs).toEqual(['10', '5:sup']);
  });
  it('stays so with Paste Values and with the formulas and values of Paste Special', async () => {
    const html = '<p><b>10<sup>5</sup></b></p>';
    const v = rig(['Sheet1'], { readCells: async () => ({ text: '105', html, foreign: true }) } as never);
    v.mode.view.select({ r1: 0, c1: 0, r2: 0, c2: 0 }, { r: 0, c: 0 });
    await v.mode.paste(null, 'values');
    expect(runsOf(v.wb.sheet.cell(0, 0))).toEqual([{ text: '10' }, { text: '5', pos: 'sup' }]);
    for (const what of ['values', 'values-numfmt', 'formulas', 'formulas-numfmt', 'no-borders']) expect((await pastedText('105', html, true, what))(0, 0).runs, what).toEqual(['10', '5:sup']);
  });
  it('is not looked for in the HTML of cells with nothing raised, as every copy from Excel', async () => {
    const read = vi.spyOn(DOMParser.prototype, 'parseFromString');
    const at = await pastedText('105', '<style>td{vertical-align:bottom}</style><table><tr><td style="vertical-align:bottom">105</td></tr></table>');
    expect([at(0, 0).value, read.mock.calls.length]).toEqual([105, 0]);
  });
});
