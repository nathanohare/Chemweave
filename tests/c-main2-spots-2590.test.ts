// @vitest-environment jsdom
//
// Where Paste SMILES puts a structure when the sheet or the document changes while the clipboard and
// the engine are waited for (coordinators #2590): the spreadsheet and the Document window themselves.

import { describe, expect, it } from 'vitest';
import { docMode } from './doc-mode-harness';
import { rig, stubBrowser } from './review-batch12-harness';
import { Doc } from '../src/model';

describe('Paste SMILES in a cell', () => {
  it('is not put in the cell that moved up when its row was deleted meanwhile', async () => {
    stubBrowser();
    const contents = new Doc().contents(), said: string[] = [];
    let read!: () => void;
    const r = rig(['Sheet1'], { flash: (m: string) => { said.push(m); }, toStructure: () => new Promise((done) => { read = () => done({ contents, notes: [] } as never); }) });
    const s = r.wb.sheets[0], m = r.mode;
    r.wb.build(() => { s.setInput(5, 0, 'below'); });
    m.view.select({ r1: 4, c1: 0, r2: 4, c2: 0 }, { r: 4, c: 0 });
    const spot = m.pasteSpot(), pasted = m.structureFromText('CCO', spot);
    expect(m.atPasteSpot(spot)).toBe(true);
    r.wb.edit('Delete Rows', () => { s.deleteRows(4, 1); });
    expect(m.atPasteSpot(spot)).toBe(false);
    read(); await pasted; spot.stop();
    expect(s.cell(4, 0)?.input).toBe('below');
    expect(s.cell(4, 0)?.structure).toBeFalsy();
    expect(said.join()).toContain('The structure was not pasted');
    // (and an empty row's cell, which reads the same as the empty one that takes its place)
    const again = m.pasteSpot();
    r.wb.edit('Insert Rows', () => { s.insertRows(0, 1); });
    expect(m.atPasteSpot(again)).toBe(false);
    again.stop();
  });
});

describe('Paste SMILES in a document with a text box open', () => {
  it('watches the place in the document’s text that the drawing goes to', async () => {
    const box = { kind: 'textbox', runs: [{ text: 'box' }], w: 100 };
    const { dm, f } = await docMode({ paras: [{}], runs: [{ text: 'one ' }, { text: '\ufffc', obj: 1 }, { text: ' two' }] as never, objects: { 1: box } as never });
    f.ed.select(2, 2);
    const ed = f.editBox(1)!;
    expect(ed).toBeTruthy();
    const spot = dm.pasteSpot();
    // (the cursor in the box is not where it goes, the one in the text is)
    ed.select(1, 1);
    expect(dm.atPasteSpot(spot)).toBe(true);
    f.ed.select(4, 4);
    expect(dm.atPasteSpot(spot)).toBe(false);
  });
});
