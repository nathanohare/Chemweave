// @vitest-environment jsdom
//
// Spreadsheet: text pasted from another program shows as it would when typed, structures under a property
// column's rows and beside arrays, Remove All on a filtered list, and what two windows say.
//
// Expected values are arithmetic done by hand: 1 January 2020 is day 43831 (ECMA-376 Part 1, 18.17.4.1), so
// 22 December 2026 is day 43831 + 2192 + 355 = 46378; 10:30 AM is 10.5/24 = 0.4375 of a day.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/** What each question is answered with (null: Cancel). */
const asked = vi.hoisted(() => ({ answers: [] as (Record<string, string> | null)[], refused: '' }));
vi.mock('../src/ui/ask', async (orig) => ({
  ...(await orig<typeof import('../src/ui/ask')>()),
  ask: async (_title: string, fields: { name: string; value: string }[], o?: { check?: (values: Record<string, string>) => string | null }) => {
    const a = asked.answers.shift(), got = a ? { ...Object.fromEntries(fields.map((f) => [f.name, f.value])), ...a } : null;
    // (an entry the window refuses keeps it open: said there, and then canceled here)
    asked.refused = (got && o?.check?.(got)) || '';
    return asked.refused ? null : got;
  },
}));

import { Workbook } from '../src/sheet/workbook';
import { type Range } from '../src/sheet/refs';
import { addSubtotals, outlineGroups, removeSubtotals, setCollapsed } from '../src/sheet/outline';
import { newCondFormat } from '../src/sheet/conditional';
import { SheetFormatting } from '../src/ui/sheet-format-ui';
import { ToolWindow } from '../src/ui/tool-window';
import { Doc } from '../src/model';
import { rig, stubBrowser } from './review-batch12-harness';

const R = (r1: number, c1: number, r2 = r1, c2 = c1): Range => ({ r1, c1, r2, c2 });
const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
D.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.close ??= function (this: HTMLDialogElement) { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
const wait = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const drawing = () => { const d = new Doc(); d.bulk(() => { const a = d.addAtom(0, 0), b = d.addAtom(20, 10); d.addBond(a.id, b.id); }); return d.contents(); };

beforeEach(() => {
  stubBrowser();
  vi.stubGlobal('Path2D', class { moveTo() {} lineTo() {} closePath() {} arc() {} rect() {} ellipse() {} quadraticCurveTo() {} bezierCurveTo() {} addPath() {} });
  asked.answers = [];
});
afterEach(() => { ToolWindow.open?.close(); document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Text pasted from another program', () => {
  /** A sheet with `text` on the clipboard. */
  const pasting = (text: string) => {
    const g = rig(['Sheet1'], { readCells: async () => ({ text, foreign: true }) } as never);
    g.mode.view.selectCell(0, 0);
    return { ...g, s: g.wb.sheets[0] };
  };

  it('keeps the look of dates, times, percentages and grouped numbers, as typing them does', async () => {
    const lines: [string, number][] = [['12/22/2026', 46378], ['2026-12-22', 46378], ['22-Dec-26', 46378], ['10:30 AM', 0.4375], ['12.5%', 0.125], ['1,234.50', 1234.5], ['1.5E-3', 0.0015]];
    const text = lines.map(([t]) => t).join('\n');
    for (const how of ['paste', 'values'] as const) {
      const g = pasting(text), typed = new Workbook().sheet;
      typed.wb.edit('type', () => lines.forEach(([t], r) => typed.setInput(r, 0, t)));
      await (how === 'paste' ? g.mode.paste(null) : g.mode.pasteWith({ what: 'values' }));
      lines.forEach(([t, v], r) => {
        expect(g.s.value(r, 0), t).toBeCloseTo(v, 10);
        expect(g.s.shownText(r, 0), `${how} ${t}`).toBe(typed.shownText(r, 0));
        expect(g.s.shownText(r, 0), `${how} ${t}`).not.toBe(String(v));
      });
      expect([0, 3, 4, 5].map((r) => g.s.shownText(r, 0)), how).toEqual(['12/22/2026', '10:30 AM', '12.5%', '1,234.50']);
      g.wb.undo();
      expect(g.s.cell(0, 0)?.style?.numFmt).toBeUndefined();
    }
  });

  it('leaves a format the cells, their row or their column already have, and plain numbers and words as they are', async () => {
    const g = pasting('12.5%\n7\nword');
    g.wb.edit('format', () => { g.s.patchStyle(R(0, 0), { numFmt: '0.000', bold: true }); });
    await g.mode.paste(null);
    expect(g.s.shownText(0, 0)).toBe('0.125');
    expect(g.s.cell(0, 0)?.style).toMatchObject({ numFmt: '0.000', bold: true });
    expect([g.s.cell(1, 0)?.style, g.s.cell(2, 0)?.style]).toEqual([undefined, undefined]);
    const col = pasting('12.5%');
    col.wb.edit('column', () => col.s.patchStyle(R(0, 0, 1048575, 0), { numFmt: '0.00' }));
    await col.mode.paste(null);
    expect(col.s.shownText(0, 0)).toBe('0.13');
    // a cell formatted as Text keeps the words
    const words = pasting('12.5%');
    words.wb.edit('text', () => words.s.patchStyle(R(0, 0), { numFmt: '@' }));
    await words.mode.paste(null);
    expect(words.s.value(0, 0)).toBe('12.5%');
  }, 20_000);
});

it('a pasted column of dates shares one look', async () => {
  const g = rig(['Sheet1'], { readCells: async () => ({ text: '1/1/2020\n1/2/2020\n1/3/2020', foreign: true }) } as never), s = g.wb.sheet;
  g.mode.view.selectCell(0, 0);
  await g.mode.paste(null);
  expect(s.shownText(2, 0)).toBe('1/3/2020');
  expect(s.cell(1, 0)?.style).toBe(s.cell(2, 0)?.style);
});

describe('Structures in cells', () => {
  const host = { toStructure: async () => ({ contents: drawing(), notes: [] }), readCells: async () => ({ drawing: drawing() }) };

  it('go under the last row a property column works out, by every command as by Draw Structure', async () => {
    const ways: Record<string, (r: ReturnType<typeof rig>) => unknown> = {
      'Paste SMILES': (r) => r.priv.structureFromText('CC'),
      'Insert Structure': (r) => r.priv.putStructure(drawing()),
      'Paste Structure': (r) => r.priv.paste(null),
    };
    for (const [name, way] of Object.entries(ways)) {
      const r = rig(['Sheet1'], host as never), s = r.wb.sheet;
      r.wb.edit('set up', () => { s.setInput(0, 0, 'Name'); s.setInput(1, 0, 'x'); s.setInput(2, 0, 'y'); s.setColDef(1, { formula: '=LEN(A2)', firstRow: 1 } as never); });
      r.priv.view.selectCell(2, 1);
      await way(r);
      expect(s.cell(2, 1)?.structure, `${name}, a row worked out`).toBeUndefined();
      r.priv.view.selectCell(6, 1);
      await way(r);
      const first = s.cell(6, 1)?.structure;
      expect(first, `${name}, below`).toBeTruthy();
      // (one there already is replaced)
      await way(r);
      expect(s.cell(6, 1)?.structure, `${name}, again`).not.toBe(first);
    }
  }, 60_000);

  it('say so when a drawing ends up in the way of an array that spilled there while it was drawn', () => {
    let ok: (c: unknown) => void = () => {};
    const r = rig(['Sheet1'], { editStructure: (_c: unknown, _t: string, done: (c: unknown) => void) => { ok = done; } } as never), s = r.wb.sheet;
    r.mode.drawStructure(2, 0);
    r.wb.edit('formula', () => s.setInput(0, 0, '=SEQUENCE(5)'));
    ok(drawing());
    expect(s.cell(2, 0)?.structure).toBeTruthy();
    expect(r.flashes.join(' ')).toMatch(/A3 is in the way of the array from A1/);
    r.wb.undo();
    expect(s.value(4, 0)).toBe(5);
    // and nothing is said where no array is
    r.flashes.length = 0;
    r.mode.drawStructure(2, 3);
    ok(drawing());
    expect(r.flashes.join(' ')).not.toMatch(/in the way/);
  });
});

describe('Subtotal ▸ Remove All on a filtered list', () => {
  /** THF 1, 2; DMF 3, 4; water 5, 6, with subtotals of mL and a filter on mL, the first group collapsed. */
  const list = (least: number) => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('fill', () => [['Solvent', 'mL'], ['THF', '1'], ['THF', '2'], ['DMF', '3'], ['DMF', '4'], ['Water', '5'], ['Water', '6']].forEach((row, r) => row.forEach((t, c) => s.setInput(r, c, t))));
    let T = R(0, 0, 6, 1);
    wb.edit('Subtotal', () => { T = addSubtotals(s, T, { by: 0, fn: 9, cols: [1], replace: true }) as Range; });
    wb.edit('Filter', () => { s.setFilter({ range: T, conditions: { 1: { kind: 'compare', op: '>=', value: least } } }); s.applyFilter(); });
    const collapse = (first: number) => wb.edit('Collapse', () => setCollapsed(s, 'row', outlineGroups(s, 'row').find((g) => g.level > 1 && g.from === first)!, true));
    const remove = () => wb.edit('Remove All', () => { removeSubtotals(s, T); });
    /** The rows that show once the subtotals are gone, by their mL. */
    const shown = () => [1, 2, 3, 4, 5, 6].filter((r) => !s.hiddenRows.has(r)).map((r) => s.value(r, 1));
    return { wb, s, collapse, remove, shown };
  };

  it('leaves a row hidden by hand in an open group hidden', () => {
    const l = list(1);
    l.collapse(1);
    // (rows: 1-2 THF, 3 its total, 4-5 DMF, 6, 7-8 water, 9, 10 the Grand Total)
    l.wb.edit('Hide', () => l.s.setRowHidden(7, true));
    l.remove();
    expect(l.shown()).toEqual([1, 2, 3, 4, 6]);
  });

  it('judges each collapsed row by its own values, not those of the row that takes its place', () => {
    // (at least 6: of the rows, only the last; the subtotals 7 and 11 pass too)
    const l = list(6);
    l.collapse(7);
    l.remove();
    expect(l.shown()).toEqual([6]);
  });
});

describe('What windows say', () => {
  it('Data Table, canceled at its question, says that no table was made', async () => {
    const g = rig(), s = g.wb.sheet;
    g.wb.edit('fill', () => [['', '=D1*2', '', '5'], ['1', '7'], ['2', '']].forEach((row, r) => row.forEach((t, c) => { if (t) s.setInput(r, c, t); })));
    g.mode.view.select(R(0, 0, 2, 1));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (g.priv as any).analysis.dataTableWindow();
    const d = ToolWindow.open!.d;
    d.querySelectorAll<HTMLInputElement>('input.ref-box')[1].value = '$D$1';
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await wait();
    expect(d.querySelector('.tool-error')?.textContent).toBe('The data table wasn\'t made.');
    expect(s.dataTables).toHaveLength(0);
  });

  it('a rule being changed to a formula that can\'t be read wasn\'t changed', async () => {
    const wb = new Workbook(), flashes: string[] = [];
    const view = { wb, sheet: wb.sheet, place: () => undefined, sel: { active: { r: 0, c: 0 }, range: R(0, 0, 3, 0) }, areas: () => [R(0, 0, 3, 0)], draw() {}, refresh() {} };
    const fmt = new SheetFormatting({ view: view as never, edit: (l, fn) => wb.edit(l, () => fn(wb.sheet)), flash: (m) => { flashes.push(m); } });
    const rule = newCondFormat([R(0, 0, 3, 0)], { kind: 'formula', formula: '=A1>0', look: { bold: true } });
    wb.edit('rule', () => wb.sheet.setCondFormats([rule]));
    asked.answers = [{ formula: '=A1>(' }];
    await fmt.ruleDialog(rule.rule, rule);
    expect(asked.refused).toContain('can\'t be read');
    expect(asked.refused + flashes.join(' ')).not.toContain('wasn\'t made');
    expect(wb.sheet.condFormats[0].rule).toMatchObject({ formula: '=A1>0' });
  });
});
