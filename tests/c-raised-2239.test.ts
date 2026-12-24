// @vitest-environment jsdom
//
// Text pasted into the cells of a sheet, from a text box or from another program: what its raised and lowered parts, and a line's = sign,
// mean there (coordinators #2239). Everything pasted is built here.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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
  it('keeps a line that starts with = as text', () => {
    expect(pasted([{ text: '= 5' }]).value).toBe('= 5');
    expect(pasted([{ text: '=A2+1' }]).value).toBe('=A2+1');
  });
  it('still gives a number for a number, whatever its look', () => {
    expect(pasted([{ text: '105' }]).value).toBe(105);
    expect(pasted([{ text: '10', bold: true }, { text: '5' }]).value).toBe(105);
    expect(pasted([{ text: 'H' }, { text: '2', sub: true }, { text: 'O' }])).toEqual({ value: 'H2O', shown: 'H2O', runs: ['H', '2:sub', 'O'] });
  });
});

/** The cells of a sheet from A1 after pasting text whose HTML is `html`, by Paste or by Paste Special. */
const pastedText = async (text: string, html: string, special = false) => {
  const w = rig(['Sheet1'], { readCells: async () => ({ text, html, foreign: true }) } as never);
  w.mode.view.select({ r1: 0, c1: 0, r2: 0, c2: 0 }, { r: 0, c: 0 });
  if (special) await w.mode.pasteWith({ what: 'all', op: 'none', skipBlanks: false, transpose: false } as never);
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
  it('is asked for by both ways the app reads the clipboard', () => {
    const main = readFileSync(join(__dirname, '../src/main.ts'), 'utf8');
    const read = main.slice(main.indexOf('async function readCells('));
    expect(read.slice(0, read.indexOf('\n}\n')).match(/mayBeRaised\(text\)/g)).toHaveLength(2);
  });
});
