// @vitest-environment jsdom

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { writeSheetFile } from '../src/io/sheet-files';
import { Doc } from '../src/model';
import { SheetChem, type ChemEngine } from '../src/sheet/sheet-chem';
import { newDataTableId } from '../src/sheet/what-if';
import { keyOf } from '../src/sheet/refs';
import { Workbook } from '../src/sheet/workbook';
import { rig, settleFrames, stubBrowser } from './review-batch12-harness';

const reason = 'The chemistry engine stopped. Restart Chemweave to try again.';
// Methane's SMILES and structure. PubChem CID 297, https://pubchem.ncbi.nlm.nih.gov/compound/297
const methane = 'C';

function failedChemistry(book: Workbook): SheetChem {
  const engine: ChemEngine = {
    ready: false,
    error: reason,
    props: async () => { throw new Error(reason); },
    substructure: async () => ({ results: [] }),
  };
  const chem = new SheetChem(engine, () => ({ molblock: methane }));
  book.chem = chem;
  chem.onAnswers = () => book.recalc();
  return chem;
}

const fileDeps = (chem: SheetChem) => ({
  settled: () => chem.settled(),
  busy: () => chem.busy,
  failure: () => chem.failure(),
  box: () => ({ w: 60, h: 40 }),
  picture: async () => null,
});

beforeEach(() => { stubBrowser(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it.each(['csv', 'sd', 'sdf', 'xlsx', 'xlsm'])('refuses to save a failed property column as %s', async (ext) => {
  const wb = new Workbook();
  const chem = failedChemistry(wb);
  const s = wb.sheet;
  wb.edit('Set up the property column', () => {
    s.setInput(0, 1, 'Molecular Weight');
    s.setInput(1, 0, methane);
    s.setColDef(1, { formula: '=MW(A2)', firstRow: 1 });
    if (ext === 'sd' || ext === 'sdf') {
      const d = new Doc();
      d.edit('Draw an atom', () => d.addAtom(0, 0));
      s.setInput(0, 2, 'Structure');
      s.setStructure(1, 2, d.contents());
    }
  });
  expect(s.cell(1, 1)?.input).toBeUndefined();
  await expect(writeSheetFile(wb, `Example.${ext}`, fileDeps(chem))).rejects.toThrow(/Restart Chemweave/);
});

it('saves when the engine works and only one structure could not be worked out (review of the fixes)', async () => {
  // the engine is up: a structure it skipped is that cell's own error, and the file still saves with it
  const wb = new Workbook();
  const chem = failedChemistry(wb);
  wb.edit('Set up the property column', () => {
    wb.sheet.setInput(0, 1, 'Molecular Weight');
    wb.sheet.setInput(1, 0, methane);
    wb.sheet.setColDef(1, { formula: '=MW(A2)', firstRow: 1 });
  });
  const csv = await writeSheetFile(wb, 'Example.csv', { ...fileDeps(chem), failure: () => undefined });
  expect(String(csv)).toContain('#VALUE!');
});

it('refuses a fallback value derived from a failed calculation on another sheet', async () => {
  const wb = new Workbook(['Results', 'Compounds']);
  const chem = failedChemistry(wb);
  wb.edit('Set up formulas', () => {
    wb.sheets[1].setInput(0, 0, methane);
    wb.sheets[1].setInput(0, 1, '=IFERROR(MW(A1),0)');
    wb.sheet.setInput(0, 0, '=Compounds!B1');
  });
  await chem.settled();
  expect(wb.sheet.value(0, 0)).toBe(0);
  await expect(writeSheetFile(wb, 'Example.csv', fileDeps(chem))).rejects.toThrow(/Restart Chemweave/);
});

it('refuses a sum of a data table whose results stand in for failed calculations (cross-check of the fixes)', async () => {
  // a one-input data table along a row: its formulas in B3:B4, the values tried in C2:D2, its results in C3:D4
  const wb = new Workbook();
  const chem = failedChemistry(wb);
  const s = wb.sheet;
  wb.edit('Set up the data table', () => {
    s.setInput(0, 0, methane);
    s.setInput(2, 1, '=IFERROR(MW(A1),0)');
    s.setInput(3, 1, '=IFERROR(MW(A1),0)*2');
    s.setInput(1, 2, methane);
    s.setInput(1, 3, methane);
    s.setDataTables([{ id: newDataTableId(), ref: { r1: 2, c1: 2, r2: 3, c2: 3 }, rowInput: '=$A$1' }]);
  });
  // (the sum in another column, so the results' column holds no formula of its own)
  wb.edit('Sum the results', () => s.setInput(5, 5, '=SUM(C3:C4)'));
  await chem.settled();
  wb.recalc();
  expect(s.value(5, 5)).toBe(0);
  expect(s.chemistryFailureAt(keyOf(5, 5))).toBeDefined();
});

it('saves ordinary spreadsheet errors during an engine outage', async () => {
  const wb = new Workbook();
  const chem = failedChemistry(wb);
  wb.edit('Set up formulas', () => {
    wb.sheet.setInput(0, 0, '=SIGMA("unlisted")');
    // Methane formula. PubChem CID 297, https://pubchem.ncbi.nlm.nih.gov/compound/297
    wb.sheet.setInput(0, 1, '=ISOMZ("CH4","invalid")');
  });
  await expect(writeSheetFile(wb, 'Example.csv', fileDeps(chem))).resolves.toContain('#N/A,#VALUE!');
});

it('keeps the column formula and blocks copying its fallback value after the engine fails', async () => {
  const writeCells = vi.fn(async () => {});
  const { mode, priv, wb, flashes } = rig(['Sheet1'], { writeCells });
  const chem = failedChemistry(wb);
  priv.chem = chem;
  const s = wb.sheet;
  const formula = '=IFERROR(MW(A2),0)';
  wb.edit('Set up a property column', () => {
    s.setInput(1, 0, methane);
    s.setColDef(1, { formula, firstRow: 1 });
  });
  await chem.settled();
  expect(s.value(1, 1)).toBe(0);
  await priv.freezeColumn(1);
  expect(s.colDefs.get(1)?.formula).toBe(formula);
  expect(s.cell(1, 1)?.input).toBeUndefined();
  mode.view.select({ r1: 1, c1: 1, r2: 1, c2: 1 }, { r: 1, c: 1 });
  await mode.copy();
  expect(writeCells).not.toHaveBeenCalled();
  expect(flashes.filter((message) => message.includes(reason))).toHaveLength(2);
  // the selection sent to the Assistant carries the error, not the fallback 0 (review of the fixes)
  expect(mode.selectedCellsText()?.text).toBe('#VALUE!');
  settleFrames();
});

it('converts the calculated rows and preserves a typed error in an override in one undo step', async () => {
  const { priv, wb } = rig();
  priv.chem = failedChemistry(wb);
  const s = wb.sheet;
  wb.edit('Set up a calculated column', () => {
    s.setInput(1, 0, '3');
    s.setInput(2, 0, '4');
    s.setColDef(1, { formula: '=A2*2', firstRow: 1 });
    s.setInput(2, 1, '#N/A');
  });
  await priv.freezeColumn(1);
  expect(s.colDefs.has(1)).toBe(false);
  expect(s.cell(1, 1)?.input).toBe('6');
  expect(s.cell(2, 1)?.input).toBe('#N/A');
  wb.undo();
  expect(s.colDefs.get(1)?.formula).toBe('=A2*2');
  expect(s.cell(1, 1)?.input).toBeUndefined();
  expect(s.cell(2, 1)?.input).toBe('#N/A');
  settleFrames();
});
