// @vitest-environment jsdom
//
// Spreadsheet: what goes with cells that are copied, cut or painted, conditional formatting rules put on
// other cells, a filter whose column moves, and the text of a flipped shape.
//
// Expected values are read off the small sheets made here: which cells a rule or merge covers after the block
// moves by so many rows and columns. A cell comparison takes text after every number and an empty cell as 0
// (ECMA-376 Part 1, 18.17.2.2 and 18.17.5.2). A vertical flip turns text by 180 degrees (ECMA-376 Part 1, 20.1.7.6).

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { strToU8, zipSync } from 'fflate';

const asked = vi.hoisted(() => ({ answers: [] as Record<string, string>[], refused: '' }));
vi.mock('../src/ui/ask', async (orig) => ({
  ...(await orig<typeof import('../src/ui/ask')>()),
  ask: async (_title: string, fields: { name: string; value: string }[], o?: { check?: (values: Record<string, string>) => string | null }) => {
    const got = { ...Object.fromEntries(fields.map((f) => [f.name, f.value])), ...asked.answers.shift() };
    asked.refused = o?.check?.(got) || '';
    return asked.refused ? null : got;
  },
}));

import { Workbook, type Sheet } from '../src/sheet/workbook';
import { type Range, keyOf, rangeName } from '../src/sheet/refs';
import { newCondFormat, workOutLooks } from '../src/sheet/conditional';
import { newTable } from '../src/sheet/table-styles';
import type { SheetObject } from '../src/sheet/sheet-objects';
import { readXlsx } from '../src/io/xlsx';
import { SheetFormatting } from '../src/ui/sheet-format-ui';
import { SheetView, type SheetViewHost } from '../src/ui/sheet-view';
import { printSheet } from '../src/ui/sheet-print';
import { Doc } from '../src/model';
import { rig, stubBrowser } from './review-batch12-harness';

const R = (r1: number, c1: number, r2 = r1, c2 = c1): Range => ({ r1, c1, r2, c2 });
const wait = (ms = 5) => new Promise((r) => setTimeout(r, ms));
beforeEach(() => {
  stubBrowser();
  vi.stubGlobal('Path2D', class { moveTo() {} lineTo() {} closePath() {} arc() {} rect() {} ellipse() {} quadraticCurveTo() {} bezierCurveTo() {} addPath() {} });
  asked.answers = [];
});
afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** A window whose clipboard works. */
function clipRig(sheets = ['Sheet1'], more: object = {}) {
  const clip: { own?: string; text?: string } = {};
  const g = rig(sheets, {
    writeCells: async (own: string, text: string) => { clip.own = own; clip.text = text; },
    readCells: async () => ({ own: clip.own, text: clip.text }),
    ...more,
  } as never);
  const select = (r: Range) => g.mode.view.select(r, { r: r.r1, c: r.c1 });
  return { ...g, s: g.wb.sheets[0], select };
}
const fill = (s: Sheet, rows: string[][], r0 = 0, c0 = 0) => s.wb.edit('fill', () => rows.forEach((row, r) => row.forEach((t, c) => { if (t) s.setInput(r0 + r, c0 + c, t); })));
const names = (rs: Range[]) => rs.map((r) => rangeName(r)).sort();
/** The cells every formula rule is on, with its formula. */
const rules = (s: Sheet) => s.condFormats.map((f) => `${names(f.ranges).join(' ')} ${f.rule.kind === 'formula' ? f.rule.formula : f.rule.kind}`);

describe('Merged cells, rules and validation go with copied cells', () => {
  /** A1:B1 merged, A2:B2 bold above 0, A2 only whole numbers. */
  const start = () => {
    const g = clipRig();
    fill(g.s, [['Head', ''], ['1', '2']]);
    g.wb.edit('rules', () => {
      g.s.setMerges([R(0, 0, 0, 1)]);
      g.s.setCondFormats([newCondFormat([R(1, 0, 1, 1)], { kind: 'formula', formula: '=A2>0', look: { bold: true } })]);
      g.s.setValidations([{ id: 1, ranges: [R(1, 0)], kind: 'whole', op: 'gt', value1: '0' } as never]);
    });
    g.select(R(0, 0, 1, 1));
    return g;
  };
  const validated = (s: Sheet) => s.validations.flatMap((v) => names(v.ranges)).sort();

  it('with Paste, in one step', async () => {
    const g = start();
    await g.mode.copy();
    g.select(R(4, 3));
    await g.mode.paste(null);
    expect(names(g.s.merges)).toEqual(['A1:B1', 'D5:E5']);
    expect(rules(g.s)).toEqual(['A2:B2 D6:E6 =A2>0']);
    expect(validated(g.s)).toEqual(['A2', 'D6']);
    g.wb.undo();
    expect(names(g.s.merges)).toEqual(['A1:B1']);
    expect(rules(g.s)).toEqual(['A2:B2 =A2>0']);
    expect(validated(g.s)).toEqual(['A2']);
    expect(g.s.cell(4, 3)).toBeUndefined();
  });

  it('with Paste Formatting and Format Painter, but no validation', async () => {
    for (const how of ['paste', 'painter']) {
      const g = start();
      if (how === 'paste') await g.mode.copy();
      const block = g.mode.pickFormats()!;
      g.select(R(4, 3));
      if (how === 'paste') await g.mode.paste(null, 'formats'); else g.mode.paintFormats(block);
      expect(names(g.s.merges), how).toEqual(['A1:B1', 'D5:E5']);
      expect(rules(g.s), how).toEqual(['A2:B2 D6:E6 =A2>0']);
      expect(validated(g.s), how).toEqual(['A2']);
      expect(g.s.cell(4, 3)?.input ?? '', how).toBe('');
    }
  });

  it('but not with Paste Values', async () => {
    const g = start();
    await g.mode.copy();
    g.select(R(4, 3));
    await g.mode.paste(null, 'values');
    expect(names(g.s.merges)).toEqual(['A1:B1']);
    expect(rules(g.s)).toEqual(['A2:B2 =A2>0']);
    expect(validated(g.s)).toEqual(['A2']);
  });
});

describe('A table cut whole', () => {
  const start = (sheets = ['Sheet1']) => {
    const g = clipRig(sheets);
    fill(g.s, [['Name', 'Yield'], ['a', '1'], ['b', '2'], ['c', '3']]);
    g.wb.edit('table', () => {
      g.s.setTables([{ ...newTable(R(0, 0, 3, 1), []), name: 'Yields' }]);
      g.s.setFilter({ range: R(0, 0, 3, 1), conditions: {} });
      g.s.setCondition(0, { kind: 'values', allowed: ['a', 'c'] });
      g.s.setSparklines([{ id: 1, type: 'line', items: [{ row: 1, col: 1, data: 'A2:B2' }] } as never]);
    });
    return g;
  };

  it('stays a table, with its filter and sparklines', async () => {
    const g = start();
    const hid = [...g.s.hiddenRows.keys()];
    g.select(R(0, 0, 3, 1));
    await g.mode.copy(true);
    g.select(R(10, 3));
    await g.mode.paste(null);
    expect(g.s.tables.map((t) => [t.name, rangeName(t.range)])).toEqual([['Yields', 'D11:E14']]);
    expect(rangeName(g.s.filter!.range)).toBe('D11:E14');
    expect(Object.keys(g.s.filter!.conditions)).toEqual(['3']);
    expect([...g.s.hiddenRows.keys()]).toEqual(hid.map((r) => r + 10));
    expect(g.s.sparklines.flatMap((x) => x.items.map((i) => [i.row, i.col]))).toEqual([[11, 4]]);
    g.wb.undo();
    expect(g.s.tables.map((t) => rangeName(t.range))).toEqual(['A1:B4']);
    expect(rangeName(g.s.filter!.range)).toBe('A1:B4');
    expect([...g.s.hiddenRows.keys()]).toEqual(hid);
  });

  it('goes to another sheet too', async () => {
    const g = start(['Sheet1', 'Sheet2']);
    g.wb.edit('move', () => g.s.moveTo(R(0, 0, 3, 1), g.wb.sheets[1], { row: 2, col: 2 }));
    expect(g.s.tables).toEqual([]);
    expect(g.s.filter).toBeNull();
    expect(g.s.hiddenRows.size).toBe(0);
    expect(g.wb.sheets[1].tables.map((t) => [t.name, rangeName(t.range)])).toEqual([['Yields', 'C3:D6']]);
    expect(rangeName(g.wb.sheets[1].filter!.range)).toBe('C3:D6');
    expect(g.wb.sheets[1].sparklines.flatMap((x) => x.items.map((i) => [i.row, i.col]))).toEqual([[3, 3]]);
  });

  it('is not pasted over part of another table', async () => {
    const g = start();
    g.wb.edit('second', () => g.s.setTables([...g.s.tables, { ...newTable(R(10, 3, 12, 6), []), name: 'Others' }]));
    g.select(R(0, 0, 3, 1));
    await g.mode.copy(true);
    g.select(R(10, 3));
    await g.mode.paste(null);
    expect(g.flashes.join(' ')).toContain('Others (D11:G13)');
    expect(g.s.tables.map((t) => rangeName(t.range))).toEqual(['A1:B4', 'D11:G13']);
    expect(g.s.cell(0, 0)?.input).toBe('Name');
    expect(g.s.cell(10, 3)?.input ?? '').not.toBe('Name');
  });
});

describe('Applies to of a rule with a formula', () => {
  const change = async (answers: Record<string, string>) => {
    const wb = new Workbook(), s = wb.sheet;
    fill(s, [['1'], ['5'], ['1']]);
    fill(s, [['1'], ['1'], ['5']], 0, 3);
    wb.edit('rule', () => s.setCondFormats([newCondFormat([R(0, 0, 2, 0)], { kind: 'formula', formula: '=A1>3', look: { bold: true } })]));
    const view = { wb, sheet: s, sel: { active: { r: 0, c: 0 }, range: R(0, 0, 2, 0) }, areas: () => [R(0, 0, 2, 0)], draw() {}, refresh() {} };
    const fmt = new SheetFormatting({ view: view as never, edit: (l, fn) => { wb.edit(l, () => fn(s)); return true; }, flash: () => {} } as never);
    asked.answers = [answers];
    await fmt.ruleDialog(s.condFormats[0].rule, s.condFormats[0]);
    return s;
  };
  it('changed alone keeps the formula reading the same cells beside each one', async () => {
    expect(rules(await change({ range: 'D1:D3' }))).toEqual(['D1:D3 =D1>3']);
    expect(rules(await change({ range: 'A2:A3' }))).toEqual(['A2:A3 =A2>3']);
  });
  it('changed with the formula takes the formula as typed', async () => {
    expect(rules(await change({ range: 'D1:D3', formula: '=D1>4' }))).toEqual(['D1:D3 =D1>4']);
  });
});

describe('A "between" rule from an Excel file', () => {
  const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  /** A1:A3 = m, z and empty; B1 and B2 the two compared with. */
  const file = (op: string, b1: string, b2: string) => zipSync({
    '_rels/.rels': strToU8(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': strToU8(`<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`),
    'xl/styles.xml': strToU8(`<styleSheet xmlns="${MAIN}"><dxfs count="1"><dxf><fill><patternFill><bgColor rgb="FFFF0000"/></patternFill></fill></dxf></dxfs></styleSheet>`),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet xmlns="${MAIN}"><sheetData><row r="1"><c r="A1" t="str"><v>m</v></c>${b1}</row><row r="2"><c r="A2" t="str"><v>z</v></c>${b2}</row><row r="3"/></sheetData>` +
      `<conditionalFormatting sqref="A1:A3"><cfRule type="cellIs" dxfId="0" priority="1" operator="${op}"><formula>$B$1</formula><formula>$B$2</formula></cfRule></conditionalFormatting></worksheet>`),
  });
  const hits = async (op: string, b1: string, b2: string) => {
    const { book } = await readXlsx(file(op, b1, b2));
    book.recalc();
    const s = book.sheet;
    const m = workOutLooks(s.condFormats, { value: (r, c) => s.value(r, c), formulaAt: (f, home, r, c) => book.formulaAt(s, f, home, r, c) }, Math.max(2, s.lastRow), s.lastCol);
    return [0, 1, 2].filter((r) => m.has(keyOf(r, 0)));
  };
  const text = (at: string, v: string) => `<c r="${at}" t="str"><v>${v}</v></c>`, num = (at: string, v: number) => `<c r="${at}"><v>${v}</v></c>`;
  it('takes text, either way round', async () => {
    expect(await hits('between', text('B1', 'a'), text('B2', 'p'))).toEqual([0]);
    expect(await hits('between', text('B1', 'p'), text('B2', 'a'))).toEqual([0]);
    // (an empty cell compared with text is empty text, before every letter)
    expect(await hits('notBetween', text('B1', 'a'), text('B2', 'p'))).toEqual([1, 2]);
  });
  it('takes an empty cell it compares with as 0', async () => {
    // (between an empty B1, 0, and −5 is the empty A3 alone)
    expect(await hits('between', '', num('B2', -5))).toEqual([2]);
    expect(await hits('between', '', num('B2', 5))).toEqual([2]);
  });
});

describe('A filter whose column moves before it is applied', () => {
  it('filters the column it was drawn for', async () => {
    let done: ((c: unknown) => void) | null = null;
    const g = clipRig(['Sheet1'], { editStructure: (_c: unknown, _t: string, then: (c: unknown) => void) => { done = then; } });
    const d = new Doc();
    d.bulk(() => { const a = d.addAtom(0, 0), b = d.addAtom(20, 10); d.addBond(a.id, b.id); });
    fill(g.s, [['Name', 'Structure'], ['a', ''], ['b', '']]);
    g.wb.edit('list', () => {
      g.s.setStructure(1, 1, d.contents());
      g.s.setStructure(2, 1, d.contents());
      g.s.setFilter({ range: R(0, 0, 2, 1), conditions: {} });
    });
    g.priv.filterByStructure(1);
    g.wb.edit('insert', () => g.s.insertCols(0, 1));
    done!(d.contents());
    await wait(20);
    expect(Object.keys(g.s.filter!.conditions)).toEqual(['2']);
    // (and with the column gone, nothing is filtered)
    g.wb.undo();
    g.priv.filterByStructure(2);
    g.wb.edit('delete', () => g.s.deleteCols(2, 1));
    done!(d.contents());
    await wait(20);
    expect(Object.keys(g.s.filter?.conditions ?? {})).toEqual([]);
    expect(g.flashes.at(-1)).toContain('nothing was filtered');
  });
});

describe('Text in a shape flipped vertically', () => {
  const shape = (more: Partial<SheetObject>) => ({ id: 1, kind: 'shape', shape: 'rect', at: { row: 0, col: 0, dx: 0, dy: 0 }, w: 100, h: 40, text: 'Feed', ...more }) as SheetObject;
  it('is upside down on the sheet', () => {
    const root = document.createElement('div');
    document.body.append(root);
    const view = new SheetView(root, new Proxy({}, { get: () => () => false }) as SheetViewHost);
    /** How far the text is turned, in degrees. */
    const turned = (o: SheetObject) => {
      let at = 0, out = NaN;
      const stack: number[] = [];
      const ctx = new Proxy({}, {
        get: (_t, k) => (...a: number[]) => {
          if (k === 'save') stack.push(at);
          else if (k === 'restore') at = stack.pop() ?? 0;
          else if (k === 'rotate') at += a[0] * 180 / Math.PI;
          else if (k === 'fillText') out = Math.round(((at % 360) + 360) % 360);
          else if (k === 'measureText') return { width: 10 };
          return undefined;
        },
        set: () => true,
      }) as unknown as CanvasRenderingContext2D;
      view.paintObject(ctx, o, 1);
      return out;
    };
    expect(turned(shape({}))).toBe(0);
    expect(turned(shape({ flipH: true }))).toBe(0);
    expect(turned(shape({ flipV: true }))).toBe(180);
  });
  it('is upside down on paper', () => {
    const printed = (o: SheetObject) => {
      const wb = new Workbook();
      fill(wb.sheet, [['a']]);
      wb.edit('shape', () => wb.sheet.setObjects([o]));
      return JSON.stringify(printSheet(wb, wb.sheet, { cellHtml: () => ({ attrs: '', body: '' }), rowHeight: () => 20 }, { file: 'test.xlsx' })).match(/transform:rotate\((\d+)deg\)/)?.[1];
    };
    expect(printed(shape({}))).toBeUndefined();
    expect(printed(shape({ flipV: true }))).toBe('180');
    expect(printed(shape({ flipV: true, rot: 90 }))).toBe('270');
  });
});
