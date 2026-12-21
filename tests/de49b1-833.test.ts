// @vitest-environment jsdom
//
// Spreadsheet engine and screens, low-severity fixes (batch 833): Text to Columns' formats, Draw
// Structure over a property column's header, Convert Column to Values with text answers, the
// Problems box on an idle sheet, the cell's typing box (deleting one of two alike characters, a
// look pressed then Backspace, sized subscripts and strikethrough turned off), deleted toolboxes,
// a tile drag taken away, a chart fit's equation, Solver's message, the fill handle's size and the
// Name Box with a table's name. Every workbook is built here; no chemistry values are checked.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { textToColumns } from '../src/sheet/data-tools';
import { newTable } from '../src/sheet/table-styles';
import { buildProblem } from '../src/sheet/solver-sheet';
import type { SolverModel } from '../src/sheet/solver';
import { fitEquation, type Fit } from '../src/sheet/fit';
import { textRuns, fitMarkup } from '../src/render/chart-draw';
import { spliceLooks } from '../src/sheet/rich-text';
import { PerBookWalk } from '../src/ui/shell-guards';
import { RichInput } from '../src/ui/rich-input';
import { parseToolboxes, withoutBox, defaultToolboxes } from '../src/ui/toolboxes';
import { dragTile } from '../src/ui/tile-drag';
import { MAX_ROWS } from '../src/sheet/refs';
import { rig, stubBrowser } from './review-batch12-harness';

// (each test builds a whole spreadsheet screen, slow on a busy machine: the first one also loads it)
vi.setConfig({ testTimeout: 30000 });

beforeAll(() => {
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
});

describe('Text to Columns gives each piece the format typing it would', () => {
  it('a percentage shows as 5%, and a date as a date, not a day number', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Type', () => { s.setInput(0, 0, '5%;10/22/2026'); s.setInput(5, 0, '5%'); s.setInput(5, 1, '10/22/2026'); });
    wb.edit('Split', () => textToColumns(s, { r1: 0, c1: 0, r2: 0, c2: 0 }, { mode: 'delimited', delimiters: ';' }));
    expect(s.value(0, 0)).toBe(0.05);
    // (the same text typed into a cell is the measure: row 6 was typed)
    expect(s.shownText(0, 0)).toBe(s.shownText(5, 0));
    expect(s.shownText(0, 0)).toBe('5%');
    expect(s.shownText(0, 1)).toBe(s.shownText(5, 1));
    expect(s.styleAt(0, 1)?.numFmt).toBe(s.styleAt(5, 1)?.numFmt);
    // a piece set to Text stays text, as before
    wb.edit('Type', () => s.setInput(1, 0, '5%;x'));
    wb.edit('Split', () => textToColumns(s, { r1: 1, c1: 0, r2: 1, c2: 0 }, { mode: 'delimited', delimiters: ';', formats: ['text'] }));
    expect(s.value(1, 0)).toBe('5%');
  });
});

describe('a property column\'s header and the cells above it', () => {
  beforeEach(() => { stubBrowser(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('take a drawn structure (only its rows of results are calculated)', () => {
    const r = rig();
    const opened: string[] = [];
    (r.priv.host as { editStructure: unknown }).editStructure = (_c: unknown, title: string) => { opened.push(title); };
    const s = r.wb.sheet;
    r.wb.edit('Set up', () => {
      s.setInput(2, 0, 'x');
      s.setInput(3, 0, 'y');
      s.setColDef(1, { formula: '=LEN(A3)', firstRow: 2 });
    });
    // B1 (above the header) and B2 (the header, empty) are ordinary cells
    r.priv.drawStructure(0, 1);
    r.priv.drawStructure(1, 1);
    expect(opened).toEqual(['Structure in B1', 'Structure in B2']);
    expect(r.flashes.join(' ')).not.toMatch(/calculated value/);
    // B3, a row the column works out, still says so
    r.priv.drawStructure(2, 1);
    expect(opened).toHaveLength(2);
    expect(r.flashes.join(' ')).toMatch(/B3 holds a calculated value/);
  });
});

describe('Convert Column to Values keeps text answers as text', () => {
  beforeEach(() => { stubBrowser(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('00123 and TRUE worked out as text stay text, not a number and a yes/no value', async () => {
    const r = rig();
    const s = r.wb.sheet;
    r.wb.edit('Set up', () => {
      s.setInput(0, 0, 'n');
      s.setInput(1, 0, '123');
      s.setInput(2, 0, '7');
      s.setColDef(1, { formula: '="00"&A2', firstRow: 1 });
      s.setColDef(2, { formula: '=IF(A2>0,"TRUE","no")', firstRow: 1 });
    });
    expect(s.value(1, 1)).toBe('00123');
    expect(s.value(1, 2)).toBe('TRUE');
    await r.priv.freezeColumn(1);
    await r.priv.freezeColumn(2);
    expect(s.colDefs.size).toBe(0);
    expect(s.value(1, 1)).toBe('00123');
    expect(s.value(2, 1)).toBe('007');
    expect(s.value(1, 2)).toBe('TRUE');
    // (the cells' typing says so, as Excel's Paste Values keeps text)
    expect(s.cell(1, 1)?.input).toBe("'00123");
  });
});

describe('the Problems box on an idle workbook', () => {
  it('walks the cells again only once the workbook has changed (an edit, an undo, a redo)', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Type', () => s.setInput(0, 0, 'a'));
    const cache = new PerBookWalk<number>();
    let walks = 0;
    const walk = () => { walks++; return s.cells.size; };
    expect(cache.get(wb, walk)).toBe(1);
    for (let i = 0; i < 5; i++) cache.get(wb, walk);
    expect(walks).toBe(1);
    wb.edit('Type', () => s.setInput(1, 0, 'b'));
    expect(cache.get(wb, walk)).toBe(2);
    wb.undo();
    expect(cache.get(wb, walk)).toBe(1);
    wb.redo();
    expect(cache.get(wb, walk)).toBe(2);
    expect(walks).toBe(4);
  });
});

/** The typing box on the page, with the browser's own change made to its markup and the caret put at `caret`, then reported. */
function browserTyped(b: RichInput, change: (el: HTMLElement) => Text, caret: number): void {
  const node = change(b.el);
  getSelection()!.setBaseAndExtent(node, caret, node, caret);
  b.el.dispatchEvent(new Event('input', { bubbles: true }));
}
const box = (): RichInput => {
  const b = new RichInput();
  b.el.tabIndex = 0;
  document.body.append(b.el);
  b.el.focus();
  return b;
};

describe('deleting one of two alike characters in the typing box', () => {
  afterEach(() => { document.body.replaceChildren(); });

  it('Backspace on the bold first a of "aa" leaves the plain second one plain', () => {
    const b = box();
    b.setText('aa', [{ bold: true }, {}]);
    const spans = b.el.querySelectorAll('span');
    expect(spans).toHaveLength(2);
    // the browser takes the bold a out; the caret is at the start
    browserTyped(b, () => { spans[0].remove(); return spans[1].firstChild as Text; }, 0);
    expect(b.value).toBe('a');
    expect(b.charLooks.map((l) => !!l.bold)).toEqual([false]);
  });

  it('Delete on the plain second a of "aa" leaves the bold first one bold (as before)', () => {
    const b = box();
    b.setText('aa', [{ bold: true }, {}]);
    const spans = b.el.querySelectorAll('span');
    browserTyped(b, () => { spans[1].remove(); return spans[0].firstChild as Text; }, 1);
    expect(b.charLooks.map((l) => !!l.bold)).toEqual([true]);
  });
});

describe('the typing box after Backspace, and how it shows sized subscripts and strikethrough turned off', () => {
  afterEach(() => { document.body.replaceChildren(); });

  it('Bold pressed, then Backspace: what is typed afterwards is not bold', () => {
    const b = box();
    b.setText('ab');
    b.setSelectionRange(2, 2);
    b.toggle('bold');
    const one = () => b.el.querySelector('span')!.firstChild as Text;
    browserTyped(b, () => { one().data = 'a'; return one(); }, 1);
    browserTyped(b, () => { one().data = 'ac'; return one(); }, 2);
    browserTyped(b, () => { const t = b.el.querySelectorAll('span'); const last = t[t.length - 1].firstChild as Text; last.data += 'd'; return last; }, 3);
    expect(b.value).toBe('acd');
    expect(b.charLooks.some((l) => l.bold)).toBe(false);
  });

  it('a 18 pt subscript shows at 70% of 18 pt, and strikethrough turned off shows none', () => {
    const b = box();
    b.setText('xy', [{ pos: 'sub', size: 18 }, { strike: false }]);
    const spans = b.el.querySelectorAll('span');
    // 18 pt is 24 px; 70% of it is 16.8 px (no source needed: the box's own sizing rule, 70% for sub and sup)
    expect(spans[0].style.fontSize).toBe('16.8px');
    expect(spans[0].style.verticalAlign).toBe('sub');
    expect(spans[1].style.textDecoration).toBe('none');
  });
});

describe('deleted toolboxes after a restart', () => {
  it('stay deleted: the saved list of deleted toolboxes is read back', () => {
    const st = withoutBox(withoutBox(defaultToolboxes(), 'arrange'), 'guides');
    expect(st.removed).toEqual(['arrange', 'guides']);
    const back = parseToolboxes(JSON.parse(JSON.stringify(st)));
    expect(back.removed).toEqual(['arrange', 'guides']);
    expect(back.places.arrange.shown).toBe(false);
    // the main toolbox and the side panel can't be deleted, and ids that aren't toolboxes are left out
    expect(parseToolboxes({ removed: ['main', 'details', 'tool:pen', 7, 'arrange', 'arrange'] }).removed).toEqual(['arrange']);
  });
});

describe('a tile drag that is taken away (pointercancel)', () => {
  afterEach(() => { document.body.replaceChildren(); });

  const press = (x: number, y: number) => Object.assign(new MouseEvent('pointerdown', { button: 0, clientX: x, clientY: y }), { pointerId: 1 });
  const at = (type: string, x: number, y: number) => window.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: x, clientY: y, cancelable: true }), { pointerId: 1 }));

  it('drops nothing and clicks nothing, and puts the icon back', () => {
    const grid = document.createElement('div');
    const tiles = ['a', 'b', 'c'].map((k) => { const t = document.createElement('div'); t.className = 'tbe-tile'; t.textContent = k; grid.append(t); return t; });
    document.body.append(grid);
    const drop = vi.fn(), click = vi.fn(), cancel = vi.fn();
    const opts = { grid, layer: document.body, from: 0, el: tiles[0], ghost: () => document.createElement('span'), stand: () => document.createElement('div'), drop, click, cancel };
    // dragged far outside the grid (which would take it out) and then taken away
    dragTile(press(0, 0) as never, opts);
    at('pointermove', 500, 500);
    at('pointercancel', 500, 500);
    expect(drop).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.tbe-ghost')).toBeNull();
    expect([...grid.children].map((t) => t.textContent)).toEqual(['a', 'b', 'c']);
    expect(tiles[0].hidden).toBe(false);
    // a press taken away before it moves is no click either
    dragTile(press(0, 0) as never, opts);
    at('pointercancel', 0, 0);
    expect(click).not.toHaveBeenCalled();
    // and one let go still drops as before
    dragTile(press(0, 0) as never, opts);
    at('pointermove', 500, 500);
    at('pointerup', 500, 500);
    expect(drop).toHaveBeenCalledWith({ kind: 'out' });
  });
});

describe('a chart fit\'s equation on the chart', () => {
  const raised = (eq: string) => textRuns(fitMarkup(eq)).filter((r) => r.pos === 'sup').map((r) => r.t);

  it('raises the whole power, not only its first character', () => {
    // (no source needed: the coefficients only shape the equation's text)
    const exp: Fit = { kind: 'exp', coef: [2, 0.5], r2: 1, n: 3 } as Fit;
    const eq = fitEquation(exp);
    expect(eq).toContain('^');
    expect(raised(eq)).toEqual([eq.slice(eq.indexOf('^') + 1)]);
    expect(raised('k = 3·e^(−Ea/RT)')).toEqual(['−Ea/RT']);
    expect(raised('k = (kB·T/h)·e^(ΔS‡/R)·e^(−ΔH‡/RT)')).toEqual(['ΔS‡/R', '−ΔH‡/RT']);
    expect(raised('y = 4x^1.5')).toEqual(['1.5']);
    // nothing else in it is read as markup
    expect(textRuns(fitMarkup('log(kX/kH) = 1.2σ'))).toEqual([{ t: 'log(kX/kH) = 1.2σ', pos: 'base' }]);
    expect(textRuns(fitMarkup('a_b'))).toEqual([{ t: 'a_b', pos: 'base' }]);
  });
});

describe('Solver with a variable cell that holds TRUE or an error', () => {
  const model = (vars: string): SolverModel => ({ objective: '=$C$1', goal: 'max', vars, constraints: [], nonNegative: true, engine: 'simplex' } as unknown as SolverModel);

  it('says the cell holds a value that isn\'t a number, not text', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Type', () => { s.setInput(0, 0, 'TRUE'); s.setInput(0, 1, '=1/0'); s.setInput(1, 0, 'abc'); s.setInput(0, 2, '=A1'); });
    // B1 holds a formula; the error case is a typed error code
    wb.edit('Type', () => s.setInput(0, 1, '#N/A'));
    expect(buildProblem(wb, s, model('=$A$1'))).toMatch(/A1 holds a value that isn't a number/);
    expect(buildProblem(wb, s, model('=$B$1'))).toMatch(/B1 holds a value that isn't a number/);
    expect(buildProblem(wb, s, model('=$A$2'))).toMatch(/A2 holds text/);
  });
});

describe('the fill handle on a very large selection', () => {
  beforeEach(() => { stubBrowser(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('double-clicked, fills no more than the cells a fill may make, and says so', () => {
    const r = rig();
    const s = r.wb.sheet;
    // the column beside runs down 30,000 rows; the selection is 20 columns wide: 600,000 cells to fill
    r.wb.build(() => { for (let i = 0; i < 30000; i++) s.setInput(i, 0, '1'); for (let c = 1; c <= 20; c++) s.setInput(0, c, 'x'); });
    const v = r.priv.view;
    v.select({ r1: 0, c1: 1, r2: 0, c2: 20 }, { r: 0, c: 1 });
    const read = vi.spyOn(s, 'effectiveInput');
    v.fillToEnd();
    expect(s.value(1, 1) ?? null).toBeNull();
    expect(r.flashes.join(' ')).toMatch(/more than 500,000 cells/);
    // (a block's cells aren't read to decide whether it counts on: only a single cell can be a single number)
    expect(read.mock.calls.length).toBeLessThan(5);
    // a fill that fits still fills
    v.select({ r1: 0, c1: 1, r2: 0, c2: 2 }, { r: 0, c: 1 });
    v.fillToEnd();
    expect(s.value(29999, 2)).toBe('x');
    expect(MAX_ROWS).toBeGreaterThan(30000);
  });
});

describe('a table\'s name typed in the Name Box', () => {
  beforeEach(() => { stubBrowser(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('selects the table\'s data and defines no name', () => {
    const r = rig(['Sheet1', 'Data']);
    const d = r.wb.sheets[1];
    r.wb.edit('Set up', () => {
      d.setInput(2, 1, 'Name'); d.setInput(3, 1, 'a'); d.setInput(4, 1, 'b');
      d.setTables([{ ...newTable({ r1: 2, c1: 1, r2: 4, c2: 1 }, []), name: 'Samples' }]);
    });
    r.priv.goTo('samples');
    expect(r.wb.names).toEqual([]);
    expect(r.priv.view.sheet).toBe(d);
    expect(r.priv.view.sel.range).toEqual({ r1: 3, c1: 1, r2: 4, c2: 1 });
  });

  it('a new name the same as a table\'s is refused, as Define Name refuses it', () => {
    const r = rig();
    const s = r.wb.sheet;
    r.wb.edit('Set up', () => s.setTables([{ ...newTable({ r1: 0, c1: 0, r2: 2, c2: 0 }, []), name: 'Samples' }]));
    expect(r.priv.formulas.nameSelection('SAMPLES')).toBe(true);
    expect(r.wb.names).toEqual([]);
    expect(r.flashes.join(' ')).toMatch(/already the name of a table/);
  });
});

// ---- review round (batch 833): what the three reviews of the pull request found

describe('the typing box when the browser changes text away from the cursor', () => {
  it('keeps the formatting of the characters between the change and the cursor (an autocorrect of an earlier word)', () => {
    const plain = {}, bold = { bold: true };
    // "teh cat" corrected to "the cat" with the cursor at the end: "cat" stays bold
    const looks = spliceLooks('teh cat', 'the cat', [plain, plain, plain, plain, bold, bold, bold], null, 7);
    expect(looks.map((l) => !!l.bold)).toEqual([false, false, false, false, true, true, true]);
    // a change at the end with the cursor at the start: the first character keeps its bold
    expect(spliceLooks('abcX', 'abcY', [bold, plain, plain, { italic: true }], null, 0).map((l) => !!l.bold)).toEqual([true, false, false, false]);
    // (the cursor still decides which of two alike characters went: Backspace on the first a of "aa")
    expect(spliceLooks('aa', 'a', [bold, plain], null, 0).map((l) => !!l.bold)).toEqual([false]);
  });
});

describe('a sheet and a table with the same name typed in the Name Box', () => {
  beforeEach(() => { stubBrowser(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('goes to the sheet, as before tables were looked up there', () => {
    const r = rig(['Sheet1', 'Data']);
    const s = r.wb.sheets[0];
    r.wb.edit('Set up', () => {
      s.setInput(4, 3, 'Name'); s.setInput(5, 3, 'a');
      s.setTables([{ ...newTable({ r1: 4, c1: 3, r2: 5, c2: 3 }, []), name: 'Data' }]);
    });
    r.priv.goTo('Data');
    expect(r.priv.view.sheet).toBe(r.wb.sheets[1]);
    expect(r.priv.view.sel.range).toEqual({ r1: 0, c1: 0, r2: 0, c2: 0 });
  });
});

describe('Create from Selection with a heading that is a table\'s name', () => {
  beforeEach(() => { stubBrowser(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

  it('skips that name and makes the others', async () => {
    const r = rig();
    const s = r.wb.sheet;
    r.wb.edit('Set up', () => {
      s.setInput(0, 0, 'Samples'); s.setInput(0, 1, 'Yield'); s.setInput(1, 0, '1'); s.setInput(1, 1, '5');
      s.setInput(5, 5, 'x'); s.setInput(6, 5, 'y');
      s.setTables([{ ...newTable({ r1: 5, c1: 5, r2: 6, c2: 5 }, []), name: 'Samples' }]);
    });
    r.priv.view.select({ r1: 0, c1: 0, r2: 1, c2: 1 }, { r: 0, c: 0 });
    r.priv.formulas.createFromSelection();
    const form = document.querySelector('dialog form') as HTMLFormElement;
    expect(form).toBeTruthy();
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await new Promise((ok) => setTimeout(ok, 0));
    expect(r.wb.names.map((n) => n.name)).toEqual(['Yield']);
  });
});

describe('a structure drawn after its sheet was deleted', () => {
  beforeEach(() => { stubBrowser(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('changes nothing', () => {
    const r = rig(['Sheet1', 'Sheet2']);
    let done: ((c: unknown) => void) | null = null;
    (r.priv.host as { editStructure: unknown }).editStructure = (_c: unknown, _t: string, cb: (c: unknown) => void) => { done = cb; };
    r.priv.view.goSheet(1);
    const gone = r.wb.sheets[1];
    r.priv.drawStructure(0, 0);
    expect(done).toBeTruthy();
    r.wb.edit('Delete Sheet', () => r.wb.removeSheet(gone));
    const atom = { id: 1, x: 0, y: 0, z: 6, charge: 0, isotope: 0, label: 'C' };
    done!({ atoms: [atom], bonds: [], captions: [], arrows: [], shapes: [] });
    expect(r.wb.undoLabel).toBe('Delete Sheet');
    expect(gone.cell(0, 0)?.structure).toBeUndefined();
  });
});

// ---------------------------------------------------------------- outside review round

describe('Draw Structure in a cell an array formula spilled into', () => {
  beforeEach(() => { stubBrowser(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('is refused, in an ordinary column and above a property column\'s first row, as a drawing there would block the array', () => {
    const r = rig();
    const opened: string[] = [];
    (r.priv.host as { editStructure: unknown }).editStructure = (_c: unknown, title: string) => { opened.push(title); };
    const s = r.wb.sheet;
    r.wb.edit('Set up', () => {
      s.setInput(0, 0, '=SEQUENCE(3)');
      s.setInput(0, 1, '=SEQUENCE(2)');
      s.setColDef(1, { formula: '=LEN(A6)', firstRow: 5 });
    });
    expect(s.spillAt(1, 0)?.row).toBe(0);
    expect(s.spillAt(1, 1)?.row).toBe(0);
    r.priv.drawStructure(1, 0);
    r.priv.drawStructure(1, 1);
    expect(opened).toEqual([]);
    expect(r.flashes.join(' ')).toMatch(/A2 holds part of an array from A1/);
    expect(r.flashes.join(' ')).toMatch(/B2 holds part of an array from B1/);
    // (a cell next to the array still takes one)
    r.priv.drawStructure(4, 0);
    expect(opened).toEqual(['Structure in A5']);
  });
});

describe('deleting one of two alike characters in the formula bar', () => {
  beforeEach(() => { stubBrowser(); });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('Backspace on the bold first a of "aa" leaves the plain second one plain, as in the cell', () => {
    const r = rig();
    const s = r.wb.sheet;
    r.wb.edit('Type', () => s.typeInput(0, 0, 'aa', [{ text: 'a', bold: true }, { text: 'a' }]));
    const v = r.priv.view;
    v.selectCell(0, 0);
    v.beginFromBar();
    expect(v.input.charLooks.map((l: { bold?: boolean }) => !!l.bold)).toEqual([true, false]);
    // the formula bar's text is now "a", its caret at the start
    v.setTyping('a', 0, 0);
    expect(v.input.value).toBe('a');
    expect(v.input.charLooks.map((l: { bold?: boolean }) => !!l.bold)).toEqual([false]);
  });
});
