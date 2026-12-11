// @vitest-environment jsdom
//
// High-severity findings from the outside section reviews, left for the Office side (maintainer,
// 2026-12-01): an Excel PivotTable's single-item report filter, rotated ellipses in vector export,
// a number typed with another unit, Paste Values of a spilled array, Cut then Paste Formatting,
// Flash Fill over drawn structures and Remove Duplicates while structures are calculating.
//
// The PivotTable parts are written here by hand in the shape ECMA-376 Part 1 gives them
// (18.10.1.65 pageField: `item` counts the pivot field's <items>, whose `x` points into the cache
// field's shared items, 18.10.1.45 item), as Excel writes them when the items are sorted; the
// Apache OpenOffice/LibreOffice importer reads them the same way (sc/source/filter/oox,
// PivotTableField::convertPageField). The other expectations follow from the commands' definitions
// (Excel keeps Paste Special for copied cells only; Flash Fill fills empty cells only) and from
// the units' definitions (1 mL = 1000 µL, 1 h = 60 min: SI Brochure, 9th edition, tables 7 and 8).

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readPivot } from '../src/io/xlsx-pivot';
import { VectorContext } from '../src/render/vector';
import { unitEntry, formatUnit, unitFormat, UNITS } from '../src/sheet/units';
import { Workbook } from '../src/sheet/workbook';
import { ERR } from '../src/sheet/values';
import { removeDuplicates, pasteSpecial } from '../src/sheet/data-tools';
import { SHEET_TEMPLATES } from '../src/sheet/templates';
import { rig, stubBrowser } from './review-batch12-harness';
import type { Contents } from '../src/model';

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const xml = (s: string) => new DOMParser().parseFromString(s, 'application/xml');

describe('An Excel PivotTable report filter showing one item', () => {
  // the cache lists the solvents as they first appear in the data (THF, DMF, MeCN); the pivot
  // field lists them sorted (DMF, MeCN, THF), each pointing back into the cache
  const cache = xml(`<pivotCacheDefinition xmlns="${MAIN}"><cacheSource type="worksheet"><worksheetSource ref="A1:B4" sheet="Data"/></cacheSource>`
    + '<cacheFields count="2"><cacheField name="Solvent"><sharedItems><s v="THF"/><s v="DMF"/><s v="MeCN"/></sharedItems></cacheField>'
    + '<cacheField name="Yield"><sharedItems containsNumber="1"/></cacheField></cacheFields></pivotCacheDefinition>');
  const table = (item: string) => xml(`<pivotTableDefinition xmlns="${MAIN}" name="PivotTable1" cacheId="1"><location ref="A3:A4" firstHeaderRow="1" firstDataRow="1" firstDataCol="0" rowPageCount="1" colPageCount="1"/>`
    + '<pivotFields count="2"><pivotField axis="axisPage" showAll="0"><items count="4"><item x="1"/><item x="2"/><item x="0"/><item t="default"/></items></pivotField>'
    + '<pivotField dataField="1" showAll="0"/></pivotFields>'
    + `<pageFields count="1"><pageField fld="0"${item} hier="-1"/></pageFields>`
    + '<dataFields count="1"><dataField name="Sum of Yield" fld="1" baseField="0" baseItem="0"/></dataFields></pivotTableDefinition>');

  it('shows the item the pivot field lists at that place, not the cache\'s item there', () => {
    // item 0 of the sorted list is DMF (the cache's item 1)
    const pt = readPivot(table(' item="0"'), cache, 'Data');
    expect(pt?.filters).toEqual(['Solvent']);
    expect(pt?.hidden.Solvent?.slice().sort()).toEqual(['MeCN', 'THF']);
    const last = readPivot(table(' item="2"'), cache, 'Data');
    expect(last?.hidden.Solvent?.slice().sort()).toEqual(['DMF', 'MeCN']);
  });

  it('an item past the list, or the subtotal item, filters nothing', () => {
    expect(readPivot(table(' item="9"'), cache, 'Data')?.hidden.Solvent).toBeUndefined();
    expect(readPivot(table(' item="-1"'), cache, 'Data')?.hidden.Solvent).toBeUndefined();
    expect(readPivot(table(' item="3"'), cache, 'Data')?.hidden.Solvent).toBeUndefined();
    expect(readPivot(table(''), cache, 'Data')?.hidden.Solvent).toBeUndefined();
  });
});

describe('An Excel PivotTable report filter on a field past the cache\'s fields (a damaged file)', () => {
  const cache = xml(`<pivotCacheDefinition xmlns="${MAIN}"><cacheSource type="worksheet"><worksheetSource ref="A1:B4" sheet="Data"/></cacheSource>`
    + '<cacheFields count="2"><cacheField name="Solvent"><sharedItems><s v="THF"/><s v="DMF"/></sharedItems></cacheField>'
    + '<cacheField name="Yield"><sharedItems containsNumber="1"/></cacheField></cacheFields></pivotCacheDefinition>');
  it('is left out of the report\'s place too, so the report starts where its own filter row is', () => {
    // the report body at A5:A6; its one readable filter (Solvent) on row 3, a blank row 4 under it
    // (ECMA-376 Part 1, 18.10.1.49 location: the filter area lies above the ref, one row between)
    const t = xml(`<pivotTableDefinition xmlns="${MAIN}" name="PivotTable1" cacheId="1"><location ref="A5:A6" firstHeaderRow="1" firstDataRow="1" firstDataCol="0" rowPageCount="2" colPageCount="1"/>`
      + '<pivotFields count="2"><pivotField axis="axisPage" showAll="0"/><pivotField dataField="1" showAll="0"/></pivotFields>'
      + '<pageFields count="2"><pageField fld="0" hier="-1"/><pageField fld="9" hier="-1"/></pageFields>'
      + '<dataFields count="1"><dataField name="Sum of Yield" fld="1"/></dataFields></pivotTableDefinition>');
    const pt = readPivot(t, cache, 'Data')!;
    expect(pt.filters).toEqual(['Solvent']);
    expect(pt.at.row).toBe(2);
    expect(pt.last?.r1).toBe(2);
  });
  const twoFields = xml(`<pivotCacheDefinition xmlns="${MAIN}"><cacheSource type="worksheet"><worksheetSource ref="A1:C4" sheet="Data"/></cacheSource>`
    + '<cacheFields count="3"><cacheField name="Solvent"><sharedItems><s v="THF"/><s v="DMF"/></sharedItems></cacheField>'
    + '<cacheField name="Base"><sharedItems><s v="K2CO3"/></sharedItems></cacheField>'
    + '<cacheField name="Yield"><sharedItems containsNumber="1"/></cacheField></cacheFields></pivotCacheDefinition>');
  const withPages = (ref: string, counts: string) => xml(`<pivotTableDefinition xmlns="${MAIN}" name="PivotTable1" cacheId="1"><location ref="${ref}" firstHeaderRow="1" firstDataRow="1" firstDataCol="0"${counts}/>`
    + '<pivotFields count="3"><pivotField axis="axisPage" showAll="0"/><pivotField axis="axisPage" showAll="0"/><pivotField dataField="1" showAll="0"/></pivotFields>'
    + '<pageFields count="2"><pageField fld="0" hier="-1"/><pageField fld="1" hier="-1"/></pageFields>'
    + '<dataFields count="1"><dataField name="Sum of Yield" fld="2"/></dataFields></pivotTableDefinition>');
  it('starts the report on the rows its wrapped filters take, not one a filter', () => {
    // two filters wrapped into one row of two columns (rowPageCount 1, colPageCount 2) on row 3, a
    // blank row 4, the report body at A5 (ECMA-376 Part 1, 18.10.1.49 location)
    const pt = readPivot(withPages('A5:A6', ' rowPageCount="1" colPageCount="2"'), twoFields, 'Data')!;
    expect(pt.filters).toEqual(['Solvent', 'Base']);
    expect(pt.at.row).toBe(2);
    expect(pt.last?.r1).toBe(2);
  });
  it('clears nothing above a report whose location leaves no room for its filters (a damaged file)', () => {
    const pt = readPivot(withPages('A2:A3', ''), twoFields, 'Data')!;
    expect(pt.at.row).toBe(1);
    expect(pt.last?.r1).toBe(1);
  });
});

describe('Rotated ellipses in vector export', () => {
  const box = (rot: number) => {
    const ctx = new VectorContext();
    ctx.beginPath();
    ctx.ellipse(50, 50, 20, 5, rot, 0, 2 * Math.PI);
    ctx.stroke();
    const it = ctx.items[0];
    if (it.kind !== 'path') throw new Error('no path');
    const pts = it.segs.flatMap((s) => (s.k === 'M' || s.k === 'L' || s.k === 'C' ? [{ x: s.x, y: s.y }] : []));
    return { x1: Math.min(...pts.map((p) => p.x)), x2: Math.max(...pts.map((p) => p.x)), y1: Math.min(...pts.map((p) => p.y)), y2: Math.max(...pts.map((p) => p.y)) };
  };

  it('a quarter turn stands the long axis upright', () => {
    const b = box(Math.PI / 2);
    expect(b.y1).toBeCloseTo(30, 6);
    expect(b.y2).toBeCloseTo(70, 6);
    expect(b.x1).toBeCloseTo(45, 6);
    expect(b.x2).toBeCloseTo(55, 6);
  });

  it('every point of a turned ellipse lies on it', () => {
    const rot = Math.PI / 6;
    const ctx = new VectorContext();
    ctx.beginPath();
    ctx.ellipse(0, 0, 20, 5, rot, 0, 2 * Math.PI);
    ctx.stroke();
    const it = ctx.items[0];
    if (it.kind !== 'path') throw new Error('no path');
    for (const s of it.segs) {
      if (s.k !== 'C') continue;
      // back into the ellipse's own axes: (u/rx)² + (v/ry)² = 1 on the curve
      const u = s.x * Math.cos(rot) + s.y * Math.sin(rot), v = -s.x * Math.sin(rot) + s.y * Math.cos(rot);
      expect((u / 20) ** 2 + (v / 5) ** 2).toBeCloseTo(1, 9);
    }
  });

  it('a radius below zero draws nothing, where a canvas would refuse it', () => {
    const ctx = new VectorContext();
    ctx.beginPath();
    ctx.ellipse(0, 0, -20, 5, 0, 0, 2 * Math.PI);
    ctx.stroke();
    expect(ctx.items).toEqual([]);
  });

  it('no turn draws as before', () => {
    const b = box(0);
    expect([b.x1, b.x2, b.y1, b.y2].map((n) => Math.round(n * 1e6) / 1e6)).toEqual([30, 70, 45, 55]);
  });
});

describe('A number typed with another unit', () => {
  const unit = (u: string) => UNITS.find((x) => x.unit === u)!;
  const mL = unitFormat(unit('mL'), 1);

  it('the format\'s unit is read, whatever unit it is', () => {
    expect(formatUnit(mL)).toBe('mL');
    expect(formatUnit('0.0" mol %";"−"0.0" mol %"')).toBe('mol %');
    expect(formatUnit('0.00')).toBeNull();
    // the ways Excel writes a unit after a number
    expect(formatUnit('0.0 "mL"')).toBe('mL');
    expect(formatUnit('0.0\\ "mL"')).toBe('mL');
    expect(formatUnit('[Blue]0.0" mL"')).toBe('mL');
    expect(formatUnit('0.00" ml"')).toBe('mL');
    expect(formatUnit('General" uL"')).toBe('µL');
    // not a plain number: not judged
    expect(formatUnit('yyyy-mm-dd')).toBeUndefined();
    expect(formatUnit('0.0%')).toBeUndefined();
  });

  it('a cell\'s own unit, however its format writes it, keeps the typed number', () => {
    for (const f of ['0.0 "mL"', '0.0\\ "mL"', '[Blue]0.0" mL"', '0.0" ml"']) expect(unitEntry('5 mL', f)).toEqual({ input: '5 mL' });
    expect(unitEntry('500 uL', '0.0 "mL"')).toEqual({ input: '0.5' });
    // a date or text format is left to the typing, as before
    expect(unitEntry('5 mL', 'yyyy-mm-dd')).toEqual({ input: '5 mL' });
  });

  it('g, L and mM typed into a cell showing a size of the same quantity are converted', () => {
    expect(unitEntry('1 L', mL)).toEqual({ input: '1000' });
    expect(unitEntry('2 g', unitFormat(unit('mg')))).toEqual({ input: '2000' });
    expect(unitEntry('5 mM', unitFormat(unit('M'))).input).toBe('0.005');
    // and stay as typed where they can't be
    expect(unitEntry('1 L', unitFormat(unit('mg')))).toEqual({ input: '1 L' });
  });

  it('another size of the same quantity is converted to the cell\'s unit', () => {
    expect(unitEntry('500 uL', mL)).toEqual({ input: '0.5' });
    expect(unitEntry('500 µL', mL)).toEqual({ input: '0.5' });
    expect(unitEntry('30 min', unitFormat(unit('h'), 1))).toEqual({ input: '0.5' });
    expect(unitEntry('2 h', unitFormat(unit('min')))).toEqual({ input: '120' });
    expect(unitEntry('0.5 mL', unitFormat(unit('µL')))).toEqual({ input: '500' });
  });

  it('shows more places when the cell\'s would round the converted number away', () => {
    const got = unitEntry('5 uL', mL);
    expect(got.input).toBe('0.005');
    expect(got.numFmt).toBe('0.000" mL";"−"0.000" mL"');
  });

  it('the same unit, or a cell with no format of its own, keeps what was typed', () => {
    expect(unitEntry('10 mL', mL)).toEqual({ input: '10 mL' });
    expect(unitEntry('500 uL', undefined)).toEqual({ input: '500 uL' });
    expect(unitEntry('500 uL', 'General')).toEqual({ input: '500 uL' });
    expect(unitEntry('=B2*2', mL)).toEqual({ input: '=B2*2' });
    // a unit written two ways is the same
    expect(unitEntry('5 mol%', '0.0" mol %";"−"0.0" mol %"')).toEqual({ input: '5' });
  });

  it('a unit the cell can\'t show stays text, as Excel keeps it, so formulas show an error', () => {
    expect(unitEntry('25 °C', mL)).toEqual({ input: "'25 °C" });
    expect(unitEntry('500 uL', '0.0')).toEqual({ input: "'500 uL" });
  });

  it('a percentage typed into a cell showing a literal % or mol% is that many percent', () => {
    expect(unitEntry('95%', '0" %";"−"0" %"')).toEqual({ input: '95' });
    expect(unitEntry('5%', unitFormat(unit('mol%')))).toEqual({ input: '5' });
  });

  it('text pasted from another program is converted as typing is', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('t', () => s.patchStyle({ r1: 0, c1: 0, r2: 0, c2: 0 }, { numFmt: mL }));
    wb.edit('p', () => s.paste({ row: 0, col: 0 }, { rows: 1, cols: 1, cells: [[{ input: '500 uL' }]], origin: null }, 'values'));
    expect(s.value(0, 0)).toBe(0.5);
  });

  it('in the stock solution template, 500 µL wanted weighs for 0.5 mL', () => {
    const t = SHEET_TEMPLATES.find((x) => x.id === 'stock-solution')!;
    const wb = t.make('both');
    const s = wb.sheets[0];
    // B3 the MW (B4 reads it), B5 the concentration (M), B6 the volume (mL); B7 the mass to weigh (mg) = MW × M × mL
    wb.edit('t', () => { s.setInput(2, 1, '100'); s.setInput(4, 1, '0.1'); s.setInput(5, 1, '500 uL'); });
    expect(s.value(5, 1)).toBe(0.5);
    expect(s.value(6, 1)).toBeCloseTo(100 * 0.1 * 0.5, 9);
  });
});

describe('Paste Values of a spilled array', () => {
  it('pastes every value the array showed', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('t', () => s.setInput(0, 0, '=SEQUENCE(3)'));
    expect([0, 1, 2].map((r) => s.value(r, 0))).toEqual([1, 2, 3]);
    const block = s.copy({ r1: 0, c1: 0, r2: 2, c2: 0 });
    wb.edit('p', () => s.paste({ row: 0, col: 2 }, block, 'values'));
    expect([0, 1, 2].map((r) => s.cell(r, 2)?.input)).toEqual(['1', '2', '3']);
    // Paste (everything) still spills the formula again
    wb.edit('p', () => s.paste({ row: 0, col: 4 }, s.copy({ r1: 0, c1: 0, r2: 2, c2: 0 }), 'all'));
    expect(s.cell(0, 4)?.input).toBe('=SEQUENCE(3)');
    expect([0, 1, 2].map((r) => s.value(r, 4))).toEqual([1, 2, 3]);
  });

  it('Paste Special ▸ Values, transposed too, pastes every value', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('t', () => s.setInput(0, 0, '=SEQUENCE(3)'));
    const block = s.copy({ r1: 0, c1: 0, r2: 2, c2: 0 });
    wb.edit('p', () => pasteSpecial(s, { row: 0, col: 2 }, block, { what: 'values' }));
    expect([0, 1, 2].map((r) => s.cell(r, 2)?.input)).toEqual(['1', '2', '3']);
    wb.edit('p', () => pasteSpecial(s, { row: 5, col: 0 }, block, { what: 'values', transpose: true }));
    expect([0, 1, 2].map((c) => s.cell(5, c)?.input)).toEqual(['1', '2', '3']);
    // and Skip Blanks doesn't take them for blanks
    wb.edit('p', () => pasteSpecial(s, { row: 0, col: 4 }, block, { what: 'values', skipBlanks: true }));
    expect([0, 1, 2].map((r) => s.cell(r, 4)?.input)).toEqual(['1', '2', '3']);
  });
});

const drawing = (n: number) => ({ atoms: Array.from({ length: n }, (_, i) => ({ id: i + 1, x: i * 10, y: 0, element: 'C' })), bonds: [], captions: [], arrows: [], shapes: [] }) as unknown as Contents;

describe('Remove Duplicates on structures not worked out yet', () => {
  it('two different drawings both calculating are not duplicates', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.chem = { structure: () => ERR.busy(), smiles: () => ERR.busy() };
    wb.edit('t', () => { s.setStructure(0, 0, drawing(1)); s.setStructure(1, 0, drawing(2)); s.setStructure(2, 0, drawing(2)); });
    let got: { removed: number; kept: number; busy?: number } = { removed: 0, kept: 0 };
    wb.edit('r', () => { got = removeDuplicates(s, { r1: 0, c1: 0, r2: 2, c2: 0 }, [0], false); });
    // nothing still being worked out is matched yet: all are kept, and counted as waiting
    expect(got).toEqual({ removed: 0, kept: 3, busy: 3 });
  });

  it('formulas still calculating are not duplicates either', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.chem = { structure: () => ERR.busy(), smiles: () => ERR.busy() };
    wb.edit('t', () => { s.setInput(0, 0, '=MW("CCO")'); s.setInput(1, 0, '=MW("CC(=O)O")'); s.setInput(2, 0, '=MW("c1ccccc1")'); });
    expect(s.shownText(0, 0)).toBe(s.shownText(1, 0));
    let got: { removed: number; kept: number; busy?: number } = { removed: 0, kept: 0 };
    wb.edit('r', () => { got = removeDuplicates(s, { r1: 0, c1: 0, r2: 2, c2: 0 }, [0], false); });
    expect(got.removed).toBe(0);
  });

  it('a drawing that can\'t be read is matched by the drawing', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.chem = { structure: () => ERR.value('unreadable'), smiles: () => ERR.value('unreadable') };
    wb.edit('t', () => { s.setStructure(0, 0, drawing(1)); s.setStructure(1, 0, drawing(2)); s.setStructure(2, 0, drawing(2)); });
    let got: { removed: number; kept: number; busy?: number } = { removed: 0, kept: 0 };
    wb.edit('r', () => { got = removeDuplicates(s, { r1: 0, c1: 0, r2: 2, c2: 0 }, [0], false); });
    // the third is drawn exactly as the second, so it is the one duplicate
    expect(got).toEqual({ removed: 1, kept: 2 });
    expect(s.cell(1, 0)?.structure?.contents.atoms.length).toBe(2);
  });

  it('without a chemistry engine, different drawings are kept', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.edit('t', () => { s.setStructure(0, 0, drawing(1)); s.setStructure(1, 0, drawing(3)); });
    let got: { removed: number; kept: number; busy?: number } = { removed: 0, kept: 0 };
    wb.edit('r', () => { got = removeDuplicates(s, { r1: 0, c1: 0, r2: 1, c2: 0 }, [0], false); });
    expect(got).toEqual({ removed: 0, kept: 2 });
  });
});

describe('Sheet mode commands', () => {
  // (the page is built afresh for each, which takes a few seconds on a busy computer)
  vi.setConfig({ testTimeout: 60000 });
  beforeEach(() => { stubBrowser(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const priv = (m: unknown): any => m;

  it('Cut then Paste Formatting or Paste Values leaves the cut cells as they were', async () => {
    const clip: { own?: string; text?: string } = {};
    const { mode, wb, flashes } = rig(['Sheet1'], {
      writeCells: async (own: string, text: string) => { clip.own = own; clip.text = text; },
      readCells: async () => ({ own: clip.own, text: clip.text }),
    });
    const a = wb.sheets[0];
    wb.edit('t', () => { a.setInput(0, 0, '1'); a.setInput(1, 0, '2'); a.patchStyle({ r1: 0, c1: 0, r2: 1, c2: 0 }, { bold: true }); });
    for (const what of ['formats', 'values'] as const) {
      mode.view.select({ r1: 0, c1: 0, r2: 1, c2: 0 }, { r: 0, c: 0 });
      await mode.copy(true);
      mode.view.select({ r1: 0, c1: 3, r2: 0, c2: 3 }, { r: 0, c: 3 });
      await mode.paste(null, what);
      expect([0, 1].map((r) => a.cell(r, 0)?.input)).toEqual(['1', '2']);
      expect(a.cell(0, 3)).toBeUndefined();
      expect(flashes.at(-1)).toMatch(/copy them \(Ctrl\+C\) rather than cut them/);
    }
    // a plain Paste still moves them
    mode.view.select({ r1: 0, c1: 3, r2: 0, c2: 3 }, { r: 0, c: 3 });
    await mode.paste(null);
    expect([0, 1].map((r) => a.cell(r, 3)?.input)).toEqual(['1', '2']);
    expect(a.cell(0, 0)?.input).toBeUndefined();
  });

  it('Flash Fill leaves a drawn structure in the column as it is', () => {
    const { mode, wb } = rig(['Sheet1']);
    const s = wb.sheets[0];
    wb.edit('t', () => {
      s.setInput(0, 0, 'aspirin 5'); s.setInput(0, 1, 'aspirin');
      s.setInput(1, 0, 'caffeine 7'); s.setStructure(1, 1, drawing(2));
      s.setInput(2, 0, 'ethanol 2');
      s.setInput(3, 0, 'acetone 4'); s.setInput(3, 1, '=""');
    });
    mode.view.select({ r1: 0, c1: 1, r2: 0, c2: 1 }, { r: 0, c: 1 });
    priv(mode).data.flashFill();
    expect(s.cell(1, 1)?.structure?.contents.atoms.length).toBe(2);
    expect(s.cell(1, 1)?.input).toBeUndefined();
    expect(s.cell(2, 1)?.input).toBe('ethanol');
    // a formula showing nothing holds something too
    expect(s.cell(3, 1)?.input).toBe('=""');
  });
});
