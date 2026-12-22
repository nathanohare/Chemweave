// @vitest-environment jsdom
//
// Fixes from the 5.6 review, on the screen: text a script types into a rich field, a paste into a plain
// comment box, a chart of levels charted again, the axis title of a bar chart tile saved by an earlier
// version, and structures put into a cell an array formula spilled into. Placeholder data throughout.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RichField, type RichFieldOptions } from '../src/ui/rich-field';
import type { TextPart } from '../src/chem/smart-scheme';
import { threadCard } from '../src/ui/comment-cards';
import { Workbook } from '../src/sheet/workbook';
import { boundedChartFromRange, chartFromRange, mapChartRefs, type Chart, type ChartKind } from '../src/sheet/chart';
import { adjustFormula } from '../src/sheet/formula';
import { rechart } from '../src/ui/chart-editor';
import { AGGREGATE_NAMES, chartOfColumns, newDashboard, resolveSource, type Aggregate, type ChartTile, type Dashboard, type Tile } from '../src/sheet/dashboard';
import { newTable } from '../src/sheet/table-styles';
import { DashboardUi } from '../src/ui/dashboard-ui';
import { Doc } from '../src/model';
import { fillSeries } from '../src/sheet/data-tools';
import { rig, stubBrowser, type Rig } from './review-batch12-harness';

// ---------------------------------------------------------------- the rich field

function field(parts: TextPart[], o: Partial<RichFieldOptions> = {}) {
  const got: TextPart[][] = [];
  const f = new RichField(parts, { placeholder: 'Name', label: 'Name', chem: () => false, done: (p) => got.push(p), ...o });
  const other = document.createElement('input');
  document.body.replaceChildren(f.el, other);
  f.el.focus();
  return { f, got, other };
}
/** The page's text changed at the selection and only `input` told of it, as execCommand('insertText') does in Chromium (WebView2). */
function scriptTypes(f: RichField, text: string, init: InputEventInit = {}): void {
  const r = document.getSelection()!.getRangeAt(0);
  r.deleteContents();
  let node = r.startContainer;
  let at = r.startOffset;
  if (node.nodeType !== Node.TEXT_NODE) { const n = document.createTextNode(''); r.insertNode(n); node = n; at = 0; }
  (node as Text).insertData(at, text);
  document.getSelection()!.setBaseAndExtent(node, at + text.length, node, at + text.length);
  f.el.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: text, bubbles: true, ...init }));
}
const types = (f: RichField, data: string) => f.el.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data, cancelable: true, bubbles: true }));
const ctrl = (f: RichField, key: string) => f.el.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, cancelable: true, bubbles: true }));
// (ethanol and benzene as SMILES, Daylight Theory Manual, chapter 3; no value is checked)
const SMILES = 'CCO';

describe('a rich field a script types into (a copied drawing\'s SMILES in the Windows app)', () => {
  it('saves the text when the field is left', () => {
    const { f, got, other } = field([{ text: '' }]);
    f.select(0);
    scriptTypes(f, SMILES);
    expect(f.text()).toBe(SMILES);
    other.focus();
    expect(got).toEqual([[{ text: SMILES }]]);
  });

  it('puts it at the caret, or in place of the selection, and typing goes on after it', () => {
    for (const [a, b, want] of [[0, 0, 'CCO!abcd'], [2, 2, 'abCCO!cd'], [4, 4, 'abcdCCO!'], [1, 3, 'aCCO!d'], [0, 4, 'CCO!']] as const) {
      const { f } = field([{ text: 'abcd' }]);
      f.select(a, b);
      scriptTypes(f, SMILES);
      expect(f.selection(), want).toEqual([a + 3, a + 3]);
      types(f, '!');
      expect(f.text()).toBe(want);
      expect(f.el.textContent).toBe(want);
    }
  });

  it('puts text that repeats its neighbors where the caret was', () => {
    // (B in bold between the Cs shows which are the new ones)
    const { f } = field([{ text: 'CC' }, { text: 'CC', bold: true }], { looks: true });
    f.select(2);
    scriptTypes(f, 'CC');
    expect(f.parts()).toEqual([{ text: 'CCCC' }, { text: 'CC', bold: true }]);
    expect(f.selection()).toEqual([4, 4]);
  });

  it('is undone in one step, then the typing before it, and redone', () => {
    const { f } = field([{ text: '' }]);
    f.select(0);
    types(f, 'x');
    scriptTypes(f, SMILES);
    types(f, 'y');
    expect(f.text()).toBe('xCCOy');
    ctrl(f, 'z');
    expect(f.text()).toBe('xCCO');
    ctrl(f, 'z');
    expect(f.text()).toBe('x');
    expect(f.el.textContent).toBe('x');
    ctrl(f, 'y');
    expect(f.text()).toBe('xCCO');
    ctrl(f, 'z'); ctrl(f, 'z');
    expect(f.text()).toBe('');
  });

  it('goes in as typed text does: interpreted with chemical interpretation on, and so is what is typed after it', () => {
    const typed = field([{ text: '' }], { chem: () => true }).f;
    typed.select(0);
    types(typed, 'H2O and '); types(typed, 'H2O');
    const { f } = field([{ text: '' }], { chem: () => true });
    f.select(0);
    scriptTypes(f, 'H2O and ');
    types(f, 'H2O');
    expect(f.parts()).toEqual(typed.parts());
    expect(f.parts().filter((p) => p.sub)).toHaveLength(2);
  });

  it('leaves subscripts set by hand, bold and the rest of the text as they were', () => {
    const { f } = field([{ text: 'a' }, { text: 'x', sub: true }, { text: 'b', bold: true }], { looks: true });
    f.select(0);
    scriptTypes(f, 'Q');
    expect(f.parts()).toEqual([{ text: 'Qa' }, { text: 'x', sub: true }, { text: 'b', bold: true }]);
  });

  it('is typed once when the field took it in itself (beforeinput), with one step to undo', () => {
    const { f } = field([{ text: 'a' }]);
    f.select(1);
    types(f, 'b');
    // (a browser sends no input event after a beforeinput that was prevented; one all the same changes nothing)
    f.el.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: 'b', bubbles: true }));
    expect(f.text()).toBe('ab');
    ctrl(f, 'z');
    expect(f.text()).toBe('a');
  });

  it('keeps the subscripts and bold of the rest when an input method finishes after the caret has left the field', () => {
    for (const chem of [false, true]) {
      const { f } = field([{ text: 'a' }, { text: 'x', sub: true }, { text: 'b', bold: true }], { looks: true, chem: () => chem });
      f.el.dispatchEvent(new CompositionEvent('compositionstart'));
      f.el.firstChild!.textContent = 'Qa';
      document.getSelection()!.removeAllRanges();
      f.el.dispatchEvent(new CompositionEvent('compositionend', { data: 'Q' }));
      expect(f.parts()).toEqual([{ text: 'Qa' }, { text: 'x', sub: true }, { text: 'b', bold: true }]);
      ctrl(f, 'z');
      expect(f.text()).toBe('axb');
    }
  });

  it('takes the formatting of the text before it when it replaces a selection that starts with the same letters', () => {
    const parts: TextPart[] = [{ text: 'a' }, { text: 'CCN', bold: true }, { text: 'b' }];
    const typed = field(parts, { looks: true }).f;
    typed.select(1, 4);
    types(typed, SMILES);
    const { f } = field(parts, { looks: true });
    f.select(1, 4);
    scriptTypes(f, SMILES);
    expect(f.parts()).toEqual(typed.parts());
    expect(f.parts()).toEqual([{ text: 'aCCOb' }]);
    expect(f.selection()).toEqual([4, 4]);
    // (and from an input method, whose word replaces what was selected when it began)
    const ime = field(parts, { looks: true }).f;
    ime.select(1, 4);
    ime.el.dispatchEvent(new CompositionEvent('compositionstart'));
    scriptTypes(ime, SMILES, { isComposing: true, inputType: 'insertCompositionText' });
    ime.el.dispatchEvent(new CompositionEvent('compositionend', { data: SMILES }));
    expect(ime.parts()).toEqual([{ text: 'aCCOb' }]);
  });

  it('waits for an input method to finish, then takes its word as one step', () => {
    const { f, got, other } = field([{ text: 'a' }]);
    f.select(1);
    f.el.dispatchEvent(new CompositionEvent('compositionstart'));
    const before = f.el.firstChild;
    scriptTypes(f, 'k', { isComposing: true, inputType: 'insertCompositionText' });
    // (Safari's last one says isComposing false, before compositionend)
    scriptTypes(f, 'a', { isComposing: false, inputType: 'insertFromComposition' });
    // the page's text is not drawn again mid-word, which would end the composition
    expect(f.el.firstChild).toBe(before);
    expect(f.text()).toBe('a');
    f.el.dispatchEvent(new CompositionEvent('compositionend', { data: 'ka' }));
    expect(f.text()).toBe('aka');
    types(f, '!');
    expect(f.text()).toBe('aka!');
    ctrl(f, 'z'); ctrl(f, 'z');
    expect(f.text()).toBe('a');
    ctrl(f, 'y');
    other.focus();
    expect(got).toEqual([[{ text: 'aka' }]]);
  });
});

describe('a very long text in a rich field', () => {
  // (more characters than a call can take as arguments, in any browser)
  const long = 'C'.repeat(300_000);
  it('goes in whole from a paste the browser made, and from the bar', () => {
    const { f } = field([{ text: 'ab' }]);
    f.select(1);
    scriptTypes(f, long);
    expect(f.text()).toBe(`a${long}b`);
    const bar = field([{ text: 'ab' }]).f;
    bar.select(1);
    bar.insert(long);
    expect(bar.text()).toBe(`a${long}b`);
  }, 60_000);
});

// ---------------------------------------------------------------- comment boxes

describe('a paste into a comment box', () => {
  const actions = { edit: () => {}, reply: () => {}, removeReply: () => {}, resolve: () => {}, remove: () => {}, focus: () => {} };
  const card = (rich: boolean, editing = true) => threadCard({ author: 'Researcher', date: '2026-01-01T00:00:00Z', text: 'Note' } as never, { active: true, editing, actions: actions as never, rich });
  function heard(box: HTMLElement, type: string): number {
    let n = 0;
    const on = () => { n++; };
    window.addEventListener(type, on);
    box.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));
    window.removeEventListener(type, on);
    return n;
  }
  it('reaches the window from a text box, a new comment\'s and a reply\'s, which types in a copied drawing\'s SMILES', () => {
    const first = card(false), old = card(false, false);
    document.body.replaceChildren(first, old);
    [...old.querySelectorAll('button')].find((b) => b.textContent === 'Reply')!.click();
    const boxes = [...document.querySelectorAll<HTMLElement>('textarea.cmt-input')];
    expect(boxes).toHaveLength(2);
    // (the rich box pastes by itself, but leaves an older clipboard's text to the window to refuse)
    const rich = card(true);
    document.body.append(rich);
    for (const box of [...boxes, rich.querySelector<HTMLElement>('.cmt-rich')!]) {
      expect(heard(box, 'paste')).toBe(1);
      // the other keys and commands stay the comment's
      for (const t of ['copy', 'cut', 'keydown', 'keyup', 'keypress']) expect(heard(box, t), t).toBe(0);
    }
  });
});

// ---------------------------------------------------------------- charts of levels

describe('a chart of levels charted again after a row is added', () => {
  function levels(kind: ChartKind) {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('fill', () => [['From', 'Via', 'To', 'Amount'], ['a', 'p', 'x', '1'], ['b', 'q', 'y', '2']].forEach((row, r) => row.forEach((v, c) => s.setInput(r, c, v))));
    const c = boundedChartFromRange(s, { r1: 0, c1: 0, r2: 2, c2: 3 }, kind) as Chart;
    expect(c.series).toHaveLength(3);
    return { wb, s, c };
  }
  const grow = { r1: 0, c1: 0, r2: 3, c2: 3 };

  it('keeps each level\'s own typed name and settings', () => {
    for (const kind of ['sankey', 'treemap', 'decomp'] as const) {
      const { wb, s, c } = levels(kind);
      const was: Chart = { ...c, series: c.series.map((x, i) => (i === 1 ? { ...x, name: 'Middle', color: '#112233' } : i === 2 ? { ...x, color: '#445566' } : x)) };
      wb.edit('row', () => ['c', 'q', 'z', '3'].forEach((v, k) => s.setInput(3, k, v)));
      const out = rechart(was, s, grow);
      expect(out.series.map((x) => x.name), kind).toEqual([c.series[0].name, 'Middle', c.series[2].name]);
      expect(out.series.map((x) => x.color), kind).toEqual([undefined, '#112233', '#445566']);
      expect(out.series.map((x) => x.x), kind).toEqual(['=Sheet1!$A$2:$A$4', '=Sheet1!$B$2:$B$4', '=Sheet1!$C$2:$C$4']);
    }
  });

  it('keeps them with their columns when one before them is deleted', () => {
    const { wb, s, c } = levels('sankey');
    c.series[1] = { ...c.series[1], name: 'Middle', color: '#112233' };
    wb.edit('cols', () => s.deleteCols(0, 1));
    const moved = mapChartRefs(c, (f) => adjustFormula(f, s.name, { sheet: s.name, axis: 'col', at: 0, count: -1 }));
    const out = rechart(moved, s, { r1: 0, c1: 0, r2: 2, c2: 2 });
    expect(out.series.map((x) => [x.name === 'Middle', x.color])).toEqual([[true, '#112233'], [false, undefined]]);
  });

  it('gives each level the settings of its own column when a chart of another kind is made one of levels, and back', () => {
    const { s, c } = levels('sankey');
    const block = { r1: 0, c1: 0, r2: 2, c2: 3 };
    // (a column chart of the same block, its series the columns after the names)
    const cols = chartFromRange(s, block, 'column');
    const named: Chart = { ...cols, series: cols.series.map((x) => (x.y.includes('$B$') ? { ...x, name: 'Middle', color: '#112233' } : x.y.includes('$D$') ? { ...x, color: '#445566' } : x)) };
    const out = rechart({ ...named, kind: 'sankey' }, s, block, 'column');
    expect(out.series.map((x) => [x.name === 'Middle', x.color])).toEqual([[false, undefined], [true, '#112233'], [false, undefined]]);
    // and back: a level's settings go to the series of its column
    const back = rechart({ ...c, kind: 'column', series: c.series.map((x, i) => (i === 1 ? { ...x, name: 'Middle', color: '#112233' } : x)) }, s, block, 'sankey');
    expect(back.series.filter((x) => x.color === '#112233').map((x) => [x.name, x.y])).toEqual([['Middle', '=Sheet1!$B$2:$B$3']]);
    expect(back.series.filter((x) => x.name === 'Middle')).toHaveLength(1);
  });

  it('still matches the series of other charts by the column of their values', () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('fill', () => [['x', 'A', 'B'], ['p', '1', '2'], ['q', '3', '4'], ['r', '5', '6']].forEach((row, r) => row.forEach((v, c) => s.setInput(r, c, v))));
    const c = chartFromRange(s, { r1: 0, c1: 0, r2: 2, c2: 2 }, 'column');
    c.series[1] = { ...c.series[1], name: 'Typed', color: '#112233' };
    const out = rechart(c, s, { r1: 0, c1: 0, r2: 3, c2: 2 });
    expect(out.series.map((x) => [x.name === 'Typed', x.color])).toEqual([[false, undefined], [true, '#112233']]);
  });
});

// ---------------------------------------------------------------- dashboards

describe('a bar chart tile saved by an earlier version, its "Average" title on the vertical axis', () => {
  function tile(o: { group?: Aggregate; x?: string; y?: string; kind?: ChartKind }) {
    const wb = new Workbook(['Data', 'Dash']);
    const s = wb.sheets[0];
    wb.edit('fill', () => {
      ['Name', 'Group', 'Score'].forEach((h, c) => s.setInput(0, c, h));
      for (let r = 1; r <= 4; r++) { s.setInput(r, 0, `Row ${r}`); s.setInput(r, 1, r % 2 ? 'odd' : 'even'); s.setInput(r, 2, String(r)); }
      s.setTables([{ ...newTable({ r1: 0, c1: 0, r2: 4, c2: 2 }, []), name: 'T1' }]);
    });
    const made = chartOfColumns(resolveSource(wb, { table: 'T1' })!, o.kind ?? 'bar', 'Group', ['Score'], 105);
    const chart: Chart = { ...made, x: { ...made.x, title: o.x }, y: { ...made.y, title: o.y } };
    const sheet = wb.sheets[1];
    sheet.dashboard = { ...newDashboard(), tiles: [{ id: 1, kind: 'chart', x: 0, y: 0, w: 6, h: 5, chart, group: o.group } as ChartTile] };
    const change = (d: Dashboard) => wb.edit('change', () => sheet.setDashboard(d));
    const now = () => sheet.dashboard!.tiles[0] as ChartTile;
    const view = {
      sheet, wb, place: () => undefined, focus: () => undefined,
      dash: { get pickedTile() { return now(); }, pick: () => undefined, remove: () => undefined, update: (id: number, patch: Partial<Tile>) => { const d = sheet.dashboard!; change({ ...d, tiles: d.tiles.map((t) => (t.id === id ? ({ ...t, ...patch } as Tile) : t)) }); } },
    };
    const charts: { menuItems: () => []; panel: () => []; target: { set(c: Chart, label: string): void } | null } = { menuItems: () => [], panel: () => [], target: null };
    const dui = new DashboardUi({ view, charts, flash: () => undefined } as never);
    return {
      wb, now,
      titles: () => [now().chart.x.title, now().chart.y.title],
      sameLabels: (v: string) => {
        const sel = dui.panel().find((el) => el.firstElementChild?.textContent?.startsWith('Same labels'))!.querySelector('select')!;
        sel.value = v;
        sel.dispatchEvent(new Event('change'));
      },
      set: (c: Partial<Chart>) => { dui.bindChart(1); charts.target!.set({ ...now().chart, ...c }, 'Chart'); },
    };
  }
  const AVERAGE = `${AGGREGATE_NAMES.average} Score`, SUM = `${AGGREGATE_NAMES.sum} Score`;

  it('gets the new title on the values axis after Same labels, in one step Undo takes back', () => {
    const t = tile({ group: 'average', y: AVERAGE });
    t.sameLabels('sum');
    expect(t.titles()).toEqual([SUM, undefined]);
    t.wb.undo();
    expect(t.titles()).toEqual([undefined, AVERAGE]);
    t.sameLabels('');
    expect(t.titles()).toEqual([undefined, undefined]);
  });

  it('keeps the title on the values axis as a column chart, and loses it as a scatter chart', () => {
    const column = tile({ group: 'average', y: AVERAGE });
    column.set({ kind: 'column' });
    expect(column.titles()).toEqual([undefined, AVERAGE]);
    column.sameLabels('sum');
    expect(column.titles()).toEqual([undefined, SUM]);
    const scatter = tile({ group: 'average', y: AVERAGE });
    scatter.set({ kind: 'scatter' });
    expect(scatter.titles()).toEqual([undefined, undefined]);
    expect(scatter.now().group).toBeUndefined();
  });

  it('keeps titles typed by hand, on either axis', () => {
    const labels = tile({ group: 'average', y: 'Runs' });
    labels.sameLabels('sum');
    expect(labels.titles()).toEqual([undefined, 'Runs']);
    const values = tile({ group: 'average', x: 'My scores', y: AVERAGE });
    values.sameLabels('sum');
    // (the automatic one left on the vertical axis goes: it would go on naming the old statistic)
    expect(values.titles()).toEqual(['My scores', undefined]);
    values.wb.undo();
    expect(values.titles()).toEqual(['My scores', AVERAGE]);
    values.sameLabels('');
    expect(values.titles()).toEqual(['My scores', undefined]);
    // (a change that isn't of the type leaves the titles where they are, one typed now included)
    const old = tile({ group: 'average', y: AVERAGE });
    old.set({ y: { ...old.now().chart.y, title: 'Typed' } });
    expect(old.titles()).toEqual([undefined, 'Typed']);
  });

  it('is not looked for on a column chart\'s horizontal axis', () => {
    const t = tile({ kind: 'column', group: 'average', x: AVERAGE, y: AVERAGE });
    t.sameLabels('sum');
    expect(t.titles()).toEqual([AVERAGE, SUM]);
  });
});

// ---------------------------------------------------------------- structures and spilled arrays

describe('a structure put into a cell an array formula spilled into', () => {
  beforeEach(() => { stubBrowser(); vi.stubGlobal('Path2D', class { moveTo() {} lineTo() {} closePath() {} arc() {} rect() {} ellipse() {} quadraticCurveTo() {} bezierCurveTo() {} addPath() {} }); });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  const drawing = () => { const d = new Doc(); d.bulk(() => { const a = d.addAtom(0, 0), b = d.addAtom(20, 10); d.addBond(a.id, b.id); }); return d.contents(); };
  const ways: Record<string, (r: Rig) => unknown> = {
    'Paste SMILES': (r) => r.priv.structureFromText('CC'),
    'Insert Structure': (r) => r.priv.putStructure(drawing()),
    'Paste Structure': (r) => r.priv.paste(null),
    'Structure from Name': (r) => r.priv.structureFromName(),
  };
  const setUp = () => {
    const r = rig(['Sheet1'], { toStructure: async () => ({ contents: drawing(), notes: [] }), readCells: async () => ({ drawing: drawing() }) } as never);
    r.wb.edit('Set up', () => { r.wb.sheet.setInput(0, 0, '=SEQUENCE(5)'); });
    return r;
  };

  it('is refused by every command, with where the array comes from, and the array stays', async () => {
    for (const [name, way] of Object.entries(ways)) {
      const r = setUp(), s = r.wb.sheet;
      expect(s.value(2, 0)).toBe(3);
      r.priv.view.selectCell(2, 0);
      await way(r);
      expect(s.cell(2, 0)?.structure, name).toBeUndefined();
      expect([0, 1, 2, 3, 4].map((i) => s.value(i, 0)), name).toEqual([1, 2, 3, 4, 5]);
      expect(r.flashes.join(' '), name).toMatch(/A3 holds part of an array from A1/);
      expect(document.querySelector('dialog[open]'), name).toBeNull();
    }
  }, 60_000);

  it('is refused by Paste Structure too when a formula being typed as the clipboard is read spills into the cell', async () => {
    let r!: Rig;
    r = rig(['Sheet1'], { readCells: async () => {
      r.priv.view.selectCell(0, 0);
      r.priv.view.editCell('=SEQUENCE(5)');
      return { drawing: drawing() };
    } } as never);
    r.priv.view.selectCell(2, 0);
    await r.priv.paste(null);
    const s = r.wb.sheet;
    expect(s.cell(2, 0)?.structure).toBeUndefined();
    expect([0, 1, 2, 3, 4].map((i) => s.value(i, 0))).toEqual([1, 2, 3, 4, 5]);
    expect(r.flashes.join(' ')).toMatch(/A3 holds part of an array from A1/);
  }, 60_000);

  /** A sheet whose clipboard gives back what was copied. */
  const clipRig = (): Rig => {
    let clip: { own?: string; text?: string } = {};
    return rig(['Sheet1'], { writeCells: async (own: string, text: string) => { clip = { own, text }; }, readCells: async () => clip } as never);
  };

  it('is refused when it comes in a block of cells: pasted, pasted with Paste Special, moved, or filled', async () => {
    const under = (r: Rig) => r.wb.edit('under', () => { r.wb.sheet.setInput(1, 1, '=SEQUENCE(4,2)'); r.wb.sheet.setStructure(0, 2, drawing()); });
    const block: Record<string, (r: Rig) => unknown> = {
      Paste: (r) => r.priv.paste(null),
      'Paste Values': (r) => r.priv.paste(null, 'values'),
      'Paste Special': (r) => r.priv.pasteWith({ what: 'all', op: 'none', skipBlanks: false, transpose: false }),
      'Paste Special, skipping blanks': (r) => r.priv.pasteWith({ what: 'values', op: 'none', skipBlanks: true, transpose: false }),
      'Turned Paste Special': (r) => { r.wb.edit('beside', () => { r.wb.sheet.setInput(0, 0, ''); r.wb.sheet.setInput(0, 1, '=SEQUENCE(5)'); }); r.priv.view.selectCell(1, 0); return r.priv.pasteWith({ what: 'all', op: 'none', skipBlanks: true, transpose: true }); },
      'Fill Right': (r) => { r.wb.edit('beside', () => r.wb.sheet.setInput(0, 1, '=SEQUENCE(5)')); r.wb.edit('off', () => { r.wb.sheet.setInput(0, 0, ''); r.wb.sheet.setStructure(2, 0, drawing()); }); r.priv.view.select({ r1: 2, c1: 0, r2: 2, c2: 1 }); return r.priv.fillRight(); },
      // (B2 fills B2:C5, under the structure in C1)
      'Fill Down': (r) => { under(r); r.priv.view.select({ r1: 0, c1: 2, r2: 2, c2: 2 }); return r.priv.fillDown(); },
      'Fill by the handle': (r) => { under(r); r.priv.view.select({ r1: 0, c1: 2, r2: 0, c2: 2 }); r.priv.view.fillToEnd(); },
    };
    for (const cut of [false, true]) for (const [name, way] of Object.entries(block)) {
      if (cut && name !== 'Paste') continue;
      const r = clipRig(), s = r.wb.sheet;
      r.wb.edit('Set up', () => { s.setInput(0, 0, '=SEQUENCE(5)'); s.setInput(0, 4, 'word'); s.setStructure(1, 4, drawing()); });
      r.priv.view.select({ r1: 0, c1: 4, r2: 1, c2: 4 });
      await r.priv.copy(cut);
      r.priv.view.selectCell(2, 0);
      const state = () => JSON.stringify([0, 1, 2, 3, 4, 5].map((i) => [s.value(i, 0), !!s.cell(i, 0)?.structure, !!s.cell(i, 4)?.structure]));
      const was = state();
      await way(r);
      if (name.startsWith('Paste')) expect(state(), name).toBe(was);
      expect([...s.spillWanted], name).toEqual([]);
      expect(r.flashes.join(' '), name).toMatch(/holds part of an array from/);
    }
  }, 60_000);

  it('is passed over by an AutoFill series too, which says why', async () => {
    // (loaded here, so the rest of this file runs on code without it)
    const { spillText } = await import('../src/sheet/spill-guard');
    const r = rig(['Sheet1']), s = r.wb.sheet, refused: Parameters<typeof spillText>[0][] = [];
    r.wb.edit('Set up', () => { s.setInput(2, 1, '=SEQUENCE(3,2)'); s.setStructure(0, 2, drawing()); });
    r.wb.edit('Series', () => fillSeries(s, { r1: 0, c1: 2, r2: 4, c2: 2 }, { by: 'columns', type: 'auto', unit: 'day', step: 1, trend: false } as never, refused));
    expect([refused.map(spillText), s.spillWanted.size]).toEqual([['C3 holds part of an array from B3: change the formula there, or put the structure in another cell.'], 0]);
  });

  it('goes in with a block that replaces the array\'s formula too', async () => {
    const r = clipRig(), s = r.wb.sheet;
    r.wb.edit('Set up', () => { s.setInput(0, 0, '=SEQUENCE(2)'); s.setInput(0, 4, 'word'); s.setStructure(1, 4, drawing()); });
    r.priv.view.select({ r1: 0, c1: 4, r2: 1, c2: 4 });
    await r.priv.copy(false);
    r.priv.view.selectCell(0, 0);
    await r.priv.paste(null);
    expect([s.value(0, 0), !!s.cell(1, 0)?.structure]).toEqual(['word', true]);
  }, 60_000);

  it('still goes into a cell beside the array, and in place of the formula itself', async () => {
    for (const name of ['Paste SMILES', 'Insert Structure', 'Paste Structure']) {
      const r = setUp(), s = r.wb.sheet;
      for (const [row, col] of [[2, 1], [5, 0], [0, 0]]) {
        r.priv.view.selectCell(row, col);
        await ways[name](r);
        expect(s.cell(row, col)?.structure, `${name} ${row},${col}`).toBeDefined();
      }
      expect(r.flashes.join(' '), name).not.toMatch(/part of an array/);
    }
  }, 60_000);

  /** Two columns spilled from A1 (letters, then numbers). */
  const names = (toStructure?: () => Promise<unknown>) => {
    const r = rig(['Sheet1'], { toStructure: toStructure ?? (async () => ({ contents: drawing(), notes: [] })) } as never);
    r.wb.edit('Set up', () => { r.wb.sheet.setInput(0, 0, '={"CC",1;"CCC",2;"CCO",3}'); });
    return r;
  };
  const shown = (r: Rig) => [0, 1, 2].map((i) => [r.wb.sheet.value(i, 0), r.wb.sheet.value(i, 1)]);
  const ARRAY = [['CC', 1], ['CCC', 2], ['CCO', 3]];
  const pick = (r: Rig, r1: number, r2: number) => { r.priv.view.select({ r1, c1: 0, r2, c2: 0 }); };

  it('is refused by Structures from Names when its new column would cut a two-column array', async () => {
    const r = names();
    expect(shown(r)).toEqual(ARRAY);
    pick(r, 0, 2);
    await r.priv.structureFromName();
    expect(shown(r)).toEqual(ARRAY);
    expect([0, 1, 2].some((i) => r.wb.sheet.cell(i, 1)?.structure)).toBe(false);
    expect(r.flashes.join(' ')).toMatch(/part of an array from A1/);
  }, 60_000);

  it('is refused by it too when the array grows into the next column while the names are read', async () => {
    const r: Rig = names(async () => { r.wb.edit('formula', () => r.wb.sheet.setInput(0, 0, '={"CC",1;"CCC",2;"CCO",3}')); return { contents: drawing(), notes: [] }; });
    r.wb.edit('one column', () => r.wb.sheet.setInput(0, 0, '={"CC";"CCC";"CCO"}'));
    pick(r, 0, 2);
    await r.priv.structureFromName();
    expect(shown(r)).toEqual(ARRAY);
  }, 60_000);

  it('Structures from Names still works on a one-column array, beside another array, and under an array\'s last row', async () => {
    const one = names();
    one.wb.edit('one column', () => { one.wb.sheet.setInput(0, 0, '={"CC";"CCC";"CCO"}'); one.wb.sheet.setInput(0, 1, '=SEQUENCE(3)'); });
    pick(one, 0, 2);
    await one.priv.structureFromName();
    expect([0, 1, 2].map((i) => !!one.wb.sheet.cell(i, 1)?.structure)).toEqual([true, true, true]);
    expect([0, 1, 2].map((i) => [one.wb.sheet.value(i, 0), one.wb.sheet.value(i, 2)])).toEqual([['CC', 1], ['CCC', 2], ['CCO', 3]]);
    // (the array's last row stands where a header would: no "Structure" is written into it)
    const under = names();
    under.wb.edit('names', () => { under.wb.sheet.setInput(3, 0, 'CCCC'); under.wb.sheet.setInput(4, 0, 'CCCO'); });
    pick(under, 3, 4);
    await under.priv.structureFromName();
    expect([3, 4].map((i) => !!under.wb.sheet.cell(i, 1)?.structure)).toEqual([true, true]);
    expect(shown(under)).toEqual(ARRAY);
  }, 60_000);

  it('is refused by Structure from Name in a property column, as by Paste SMILES', async () => {
    for (const name of ['Structure from Name', 'Paste SMILES', 'Insert Structure', 'Paste Structure']) {
      const r = setUp(), s = r.wb.sheet;
      r.wb.edit('property', () => s.setColDef(3, { formula: '=MW(C2)', firstRow: 1 } as never));
      r.priv.view.selectCell(2, 3);
      await ways[name](r);
      expect(s.cell(2, 3)?.structure, name).toBeUndefined();
      expect(r.flashes.join(' '), name).toMatch(/calculates a property/);
    }
  }, 60_000);

  it('is refused when an array spills there while the SMILES is being read', async () => {
    const r: Rig = rig(['Sheet1'], { toStructure: async () => { r.wb.edit('formula', () => r.wb.sheet.setInput(0, 0, '=SEQUENCE(5)')); return { contents: drawing(), notes: [] }; } } as never);
    r.priv.view.selectCell(2, 0);
    await r.priv.structureFromText('CC');
    expect(r.wb.sheet.value(4, 0)).toBe(5);
    expect(r.flashes.join(' ')).toMatch(/A3 holds part of an array from A1/);
  });
});
