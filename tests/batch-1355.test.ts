// @vitest-environment jsdom
//
// A batch of review findings: a triplet's dots with one drawn by hand, more.
//
// Chemistry used:
// - A triplet carbene has its two nonbonding electrons unpaired, drawn as two separate dots; a
//   doublet radical has one, drawn as one dot (Clayden, Greeves and Warren, Organic Chemistry,
//   2nd ed., on carbenes and radicals).
// - Thermal ring opening of cyclobutene to 1,3-butadiene: cyclobutene 0.0, TS 32.5, butadiene
//   -11.0 kcal/mol (Carr and Walters, J. Phys. Chem. 1965, 69, 1073; Anslyn and Dougherty, Modern
//   Physical Organic Chemistry, 2006, ch. 15); the pasted numbers are only numbers to paste.
// - Oxygen-18 has mass number 18 and nitrogen-15 mass number 15 (IUPAC, Isotopic compositions of
//   the elements); the methoxyl radical CH3O• has its unpaired electron on oxygen, a doublet (IUPAC
//   Gold Book, "radical"); deuterium, ²H, has mass number 2 (IUPAC, same).
// - Lactic acid, CH3CH(OH)CO2H, has one stereocentre (Clayden, Greeves and Warren, Organic
//   Chemistry, 2nd ed., ch. 14); a molfile's chiral flag 0 says its wedges show the relative
//   configuration (BIOVIA CTfile Formats 2020, counts line).
// - 2-Butene, CH3CH=CHCH3, has E and Z isomers about its double bond; a molfile marks a double bond
//   whose configuration is unknown with bond stereo 3, "either" (BIOVIA CTfile Formats 2020, V2000
//   bond block).
// - Ethane, CH3CH3, with one carbon made an R group is CH3R, a methyl on a group that could be
//   anything: its formula, not a molecular weight (IUPAC Gold Book, "R group" / "substituent").

import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
// (the All Charts pane's pictures: which cells each is made from, without drawing them)
const charted = vi.hoisted((): { r1: number; c1: number; r2: number; c2: number }[] => []);
vi.mock('../src/sheet/chart', async (load) => {
  const real = await load<typeof import('../src/sheet/chart')>();
  return {
    ...real,
    chartFromRange: (...a: Parameters<typeof real.chartFromRange>) => { charted.push({ ...a[1] }); return real.chartFromRange(...a); },
    chartData: () => ({ series: [] }),
  };
});
vi.mock('../src/render/chart-draw', async (load) => ({ ...(await load<object>()), chartCanvas: () => document.createElement('canvas') }));
import { Doc } from '../src/model';
import { radicalDotSpots } from '../src/render/radical-dots';
import { askEnergy } from '../src/ui/energy-dialog';
import { ENERGY_DEFAULTS, type EnergyData } from '../src/design/energy';
import { Workbook } from '../src/sheet/workbook';
import { ChartGallery } from '../src/ui/chart-gallery';
import { askDiagram } from '../src/ui/diagram-dialog';
import { newDiagram } from '../src/design/diagrams';
import type { Contents } from '../src/model';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { addMolfile } from '../src/io/chem-formats';
import { copyExtension, valuesFileLoses } from '../src/workspace';
import { SheetCharts } from '../src/ui/sheet-chart-ui';
import { INSERT_CHART_CELLS } from '../src/sheet/chart';
import { chartSvg, PIE_LEGEND_MAX } from '../src/render/chart-draw';
import { chiralPrefs } from '../src/chem/chiral-flag';
import { bookFromText, molblockContents, readSdf } from '../src/io/sheet-files';
import { toMolfile } from '../src/chem/molfile';
import { expandInPlace, expandWithMolblock, inPlaceSmiles, labelSmiles, oneBondSmiles } from '../src/chem/expand';

beforeAll(() => {
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  window.requestAnimationFrame = () => 0;
});

afterEach(() => {
  for (const el of document.querySelectorAll('dialog, .popup-menu')) el.remove();
});

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

function chainEnd(): { doc: Doc; end: number } {
  const doc = new Doc();
  let end = 0;
  doc.edit('Build', () => {
    const a = doc.addAtom(100, 100);
    const b = doc.addAtom(114, 100);
    doc.addBond(a.id, b.id, 1);
    end = b.id;
  });
  return { doc, end };
}

describe('radical dots', () => {
  it('a triplet with one dot drawn by hand still shows its second electron', () => {
    const { doc, end } = chainEnd();
    doc.edit('Carbene', () => {
      doc.updateAtom(end, { radical: 'triplet' });
      doc.addShape({ kind: 'symbol', symbol: 'Electron', x1: 114, y1: 94, x2: 114, y2: 94 });
    });
    const spots = radicalDotSpots(doc, doc.atoms.get(end)!, [], 10);
    expect(spots).toHaveLength(1);
    // (on another side than the hand-drawn dot above the atom)
    expect(Math.hypot(spots[0].x - 114, spots[0].y - 94)).toBeGreaterThan(4);
    // two dots drawn by hand show both electrons: none drawn
    doc.edit('Dot', () => { doc.addShape({ kind: 'symbol', symbol: 'Electron', x1: 120, y1: 100, x2: 120, y2: 100 }); });
    expect(radicalDotSpots(doc, doc.atoms.get(end)!, [], 10)).toHaveLength(0);
  });

  it('a doublet with its dot drawn by hand gets no second dot', () => {
    const { doc, end } = chainEnd();
    doc.edit('Radical', () => {
      doc.updateAtom(end, { radical: 'doublet' });
      doc.addShape({ kind: 'symbol', symbol: 'Electron', x1: 114, y1: 94, x2: 114, y2: 94 });
    });
    expect(radicalDotSpots(doc, doc.atoms.get(end)!, [], 10)).toHaveLength(0);
  });
});

describe('Energy Diagram window', () => {
  it('several energies pasted into the selected species box all stay, the first included', async () => {
    const data: EnergyData = {
      ...ENERGY_DEFAULTS, quantity: 'ΔH', unit: 'kcal/mol', w: 240, h: 160,
      paths: [{ name: 'Conrotatory', color: '#000000', points: [
        { label: 'cyclobutene', g: 0.0 }, { label: 'TS‡', g: 32.5 }, { label: '1,3-butadiene', g: -11.0 },
      ] }],
    };
    // (with a layout, as the app opens it: the paste then lays out structures, which reads the boxes at once)
    const got = askEnergy(data, { w: 240, h: 160 }, undefined, async () => null);
    await tick();
    const d = document.querySelector<HTMLDialogElement>('dialog.energy-dialog')!;
    const selE = d.querySelector<HTMLInputElement>('input[name=sel-energy]')!;
    selE.focus();
    expect(document.activeElement).toBe(selE);
    expect(selE.value).toBe('0');
    const paste = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(paste, 'clipboardData', { value: { getData: () => '5\n40\n-12' } });
    selE.dispatchEvent(paste);
    expect(paste.defaultPrevented).toBe(true);
    // the box shows the value pasted into it
    expect(selE.value).toBe('5');
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const out = (await got)!;
    expect(out.paths[0].points.map((p) => p.g)).toEqual([5, 40, -12]);
  });
});

describe('Insert ▸ All Charts', () => {
  it('a large sparse selection draws its pictures from a bounded part of it', () => {
    vi.useFakeTimers();
    try {
      const wb = new Workbook(['S']);
      // A1 and ZZ100000 (row 99999, column 701)
      wb.edit('fill', () => { wb.sheet.setInput(0, 0, '1'); wb.sheet.setInput(99999, 701, '2'); });
      const view = { sheet: wb.sheet, wb, sel: { range: { r1: 0, c1: 0, r2: 99999, c2: 701 } } };
      charted.length = 0;
      const g = new ChartGallery(() => view as never, () => undefined);
      g.toggle();
      vi.runAllTimers();
      expect(charted.length).toBeGreaterThan(0);
      for (const r of charted) expect((r.r2 - r.r1 + 1) * (r.c2 - r.c1 + 1)).toBeLessThanOrEqual(100_000);
      // (from the top left of the selection)
      expect(charted.every((r) => r.r1 === 0 && r.c1 === 0)).toBe(true);
      // a small selection is drawn whole
      charted.length = 0;
      view.sel.range = { r1: 0, c1: 0, r2: 9, c2: 3 };
      wb.edit('fill', () => { wb.sheet.setInput(9, 3, '3'); });
      g.refresh();
      vi.runAllTimers();
      expect(charted.length).toBeGreaterThan(0);
      expect(charted.every((r) => r.r2 === 9 && r.c2 === 3)).toBe(true);
      g.toggle();
    } finally { vi.useRealTimers(); }
  });
});

describe('Insert ▸ a chart of a large sparse selection', () => {
  function charts(fill: (s: Workbook['sheet']) => void, range: { r1: number; c1: number; r2: number; c2: number }) {
    const wb = new Workbook(['S']);
    wb.edit('fill', () => fill(wb.sheet));
    const flashes: string[] = [];
    const view = { sheet: wb.sheet, wb, sel: { range }, clearOfCharts: (c: unknown) => c, pickChart() {}, focus() {} };
    const ui = new SheetCharts({ view: view as never, edit: (_l, fn) => { fn(wb.sheet); }, flash: (m) => { flashes.push(m); } });
    return { wb, ui, flashes };
  }

  it('charts only the columns with something in them (A1 and ZZ100000)', () => {
    const { wb, ui, flashes } = charts((s) => { s.setInput(0, 0, '1'); s.setInput(99999, 701, '2'); }, { r1: 0, c1: 0, r2: 99999, c2: 701 });
    ui.insert('column');
    expect(flashes.filter((m) => /too large/.test(m))).toEqual([]);
    expect(wb.sheet.charts).toHaveLength(1);
    // (two series, column A's and column ZZ's, not one for each of the 702 columns)
    expect(wb.sheet.charts[0].series.map((x) => x.y)).toEqual(['=S!$A$1:$A$100000', '=S!$ZZ$1:$ZZ$100000']);
    expect(wb.sheet.charts[0].series.length * 100000).toBeLessThanOrEqual(INSERT_CHART_CELLS);
  });

  it('is refused with a note when even its filled columns are too many cells to draw', () => {
    const { wb, ui, flashes } = charts((s) => { for (let c = 0; c < 702; c++) s.setInput(c === 0 ? 0 : 99999, c, String(c)); }, { r1: 0, c1: 0, r2: 99999, c2: 701 });
    ui.insert('line');
    expect(wb.sheet.charts).toHaveLength(0);
    expect(flashes.some((m) => /too large to chart/.test(m))).toBe(true);
  });

  it('counts a property column as filled (its values come from the column, not its cells)', () => {
    // A1:A100000 numbers, a property column C (=A2*2) and ZZ empty
    const { wb, ui, flashes } = charts((s) => {
      s.setInput(0, 0, 'n'); s.setInput(0, 2, 'twice'); s.setInput(0, 701, 'z');
      for (const r of [1, 99999]) s.setInput(r, 0, String(r));
      s.setColDef(2, { formula: '=A2*2', firstRow: 1 });
    }, { r1: 0, c1: 0, r2: 99999, c2: 701 });
    ui.insert('column');
    expect(flashes.filter((m) => /too large/.test(m))).toEqual([]);
    expect(wb.sheet.charts[0].series.map((x) => x.y)).toEqual(['=S!$A$2:$A$100000', '=S!$C$2:$C$100000']);
  });

  it('does not count a column with formatting alone as filled', () => {
    const { wb, ui } = charts((s) => {
      s.setInput(0, 0, '1'); s.setInput(99999, 701, '2');
      s.patchStyle({ r1: 5, c1: 3, r2: 5, c2: 3 }, { bold: true });
    }, { r1: 0, c1: 0, r2: 99999, c2: 701 });
    ui.insert('column');
    expect(wb.sheet.charts[0].series.map((x) => x.y)).toEqual(['=S!$A$1:$A$100000', '=S!$ZZ$1:$ZZ$100000']);
  });

  it('a pie charts the first filled column, not an empty first one', () => {
    // (column A empty, B filled, and a number in ZZ1 so the selection is still over the cap)
    const { wb, ui, flashes } = charts((s) => { s.setInput(0, 1, '1'); s.setInput(99999, 1, '2'); s.setInput(0, 701, '3'); }, { r1: 0, c1: 0, r2: 99999, c2: 701 });
    ui.insert('pie');
    expect(flashes.filter((m) => /too large/.test(m))).toEqual([]);
    expect(wb.sheet.charts[0].series.map((x) => x.y)).toEqual(['=S!$B$1:$B$100000']);
  });

  it('a chart left with one series is titled from its header, as one made with one', () => {
    // a header row out to ZZ; only column C holds numbers
    const { wb, ui } = charts((s) => {
      s.setInput(0, 0, 'a'); s.setInput(0, 2, 'yield'); s.setInput(0, 701, 'z');
      s.setInput(1, 2, '5'); s.setInput(99999, 2, '7');
    }, { r1: 0, c1: 0, r2: 99999, c2: 701 });
    ui.insert('column');
    const c = wb.sheet.charts[0];
    expect(c.series.map((x) => x.y)).toEqual(['=S!$C$2:$C$100000']);
    expect(c.title).toBe('yield');
    expect(c.legend).toBe('none');
  });

  it('a small selection is charted whole, its empty columns too, as before', () => {
    const { wb, ui } = charts((s) => { s.setInput(0, 0, '1'); s.setInput(9, 2, '3'); }, { r1: 0, c1: 0, r2: 9, c2: 2 });
    ui.insert('column');
    expect(wb.sheet.charts[0].series).toHaveLength(3);
  });
});

describe('a pie chart of a few hundred thousand rows', () => {
  it('draws, its legend listing no more entries than could be seen', () => {
    const n = 300_000;
    const cats = Array.from({ length: n }, (_, i) => `c${i}`);
    const ys = Array.from({ length: n }, () => 1);
    const chart = { id: 1, kind: 'pie', series: [{ y: '=S!$A$1:$A$300000' }], x: { grid: false }, y: { grid: false }, legend: 'right', at: { row: 0, col: 2, dx: 0, dy: 0 }, w: 480, h: 290 } as const;
    const svg = chartSvg(chart as never, [{ name: 'S', xs: [], cats, ys, color: '#4472c4', index: 0 }]);
    expect(svg).toContain('<svg');
    expect(svg).not.toContain(`>c${PIE_LEGEND_MAX}<`);
  }, 60000);
});

describe('Diagram window: a Matrix shows four items', () => {
  const chain = (): Contents => {
    const d = new Doc();
    d.edit('Chain', () => { d.addBond(d.addAtom(0, 0, 6).id, d.addAtom(14, 8, 6).id, 1); });
    return d.contents();
  };
  function open(text: string, structures: Record<number, Contents>) {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    let saved: Record<string, unknown> | undefined;
    let done = false;
    const pending = askDiagram(newDiagram('matrix' as never, text), {
      preview: () => '', scale: 1, structures,
      structureHooks: { edit: async () => null, paste: async () => null as never, fromText: async () => ({ error: 'none' }), thumb: () => {} } as never,
      onSaveStructures: (s) => { saved = s; },
    });
    void pending.then(() => { done = true; });
    const dlg = document.querySelector<HTMLDialogElement>('dialog.diagram-studio')!;
    const row = (i: number) => dlg.querySelectorAll<HTMLElement>('.dg-row')[i];
    const caret = (i: number, at: number) => {
      const el = row(i);
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const t = walker.nextNode() ?? el;
      const r = document.createRange();
      r.setStart(t, at); r.collapse(true);
      document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(r);
    };
    const key = (i: number, at: number, k: string) => {
      caret(i, at);
      row(i).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    };
    const paste = (i: number, at: number, text: string) => {
      caret(i, at);
      const e = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
      Object.defineProperty(e, 'clipboardData', { value: { getData: () => text } });
      row(i).dispatchEvent(e);
    };
    const submit = async () => { dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true })); await tick(); return { done, saved }; };
    const note = () => dlg.querySelector<HTMLElement>('.dg-struct-note')!;
    const rows = () => [...dlg.querySelectorAll<HTMLElement>('.dg-row')].map((el) => el.textContent);
    const drag = (from: number, to: number) => {
      dlg.querySelectorAll<HTMLElement>('.dg-grip')[from].dispatchEvent(new Event('dragstart', { bubbles: true }));
      dlg.querySelectorAll<HTMLElement>('.dg-card')[to].dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }));
    };
    return { key, paste, submit, note, rows, row, drag };
  }
  afterEach(() => document.body.replaceChildren());

  it('Enter that would push the item holding a structure out of the four is refused', async () => {
    const m = open('Alpha\nBeta\nGamma\nDelta', { 4: chain() });
    m.key(0, 2, 'Enter');
    expect(m.rows()).toEqual(['Alpha', 'Beta', 'Gamma', 'Delta']);
    expect(m.note().hidden).toBe(false);
    const got = await m.submit();
    expect(got.done).toBe(true);
    expect(Object.keys(got.saved ?? {})).toEqual(['4']);
  });

  it('nor are lines pasted that would push it out', async () => {
    const m = open('Alpha\nBeta\nGamma\nDelta', { 4: chain() });
    m.paste(0, 5, '\nAlso');
    expect(m.rows()).toEqual(['Alpha', 'Beta', 'Gamma', 'Delta']);
    const got = await m.submit();
    expect(Object.keys(got.saved ?? {})).toEqual(['4']);
  });

  it('nor is the item holding a structure dragged out of the four', async () => {
    const m = open('Alpha\nBeta\nGamma\nDelta\nEpsilon', { 4: chain() });
    m.drag(3, 4);
    expect(m.rows()).toEqual(['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon']);
    const got = await m.submit();
    expect(Object.keys(got.saved ?? {})).toEqual(['4']);
  });

  it('an item pushed out by typing is not applied without its structure', async () => {
    const m = open('Alpha\nBeta\nGamma\nDelta', { 4: chain() });
    // (Enter at the start of the first item adds an empty item above it, which shows nothing yet)
    m.key(0, 0, 'Enter');
    expect(m.rows()).toEqual(['', 'Alpha', 'Beta', 'Gamma', 'Delta']);
    // typing into it pushes Delta out of the four
    const el = m.row(0);
    el.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: 'New', bubbles: true, cancelable: true }));
    expect(m.rows()[0]).toBe('New');
    const got = await m.submit();
    expect(got.done).toBe(false);
    expect(m.note().hidden).toBe(false);
    // (the note says it may be a sub-item too, and the item pushed out keeps its Structure button,
    // so its structure can be removed as the note says)
    expect(m.note().textContent).toMatch(/outdent/);
    const card = m.row(4).closest('.dg-card')!;
    expect(card.querySelector('.dg-struct-btn.has-struct')).not.toBeNull();
  });
});

describe('Expand Label keeps the label\'s own isotope and radical', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let RDKit: any;
  beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
  const layout = (smi: string) => { const m = RDKit.get_mol(smi); m.set_new_coords(true); try { return m.get_molblock(); } finally { m.delete(); } };
  function labelled(label: string, extra: Record<string, unknown>) {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const x = doc.edit('a', () => {
      const c = doc.addAtom(0, 0), x = doc.addAtom(L, 0, 8, { label, ...extra });
      doc.addBond(c.id, x.id);
      return x.id;
    });
    const smi = labelSmiles(doc.atoms.get(x)!, 1)!;
    const ids = doc.edit('Expand', () => expandWithMolblock(doc, x, layout('*' + smi)));
    return { doc, ids };
  }

  it('an ¹⁸O OMe expands with its oxygen-18', () => {
    const { doc, ids } = labelled('OMe', { isotope: 18 });
    const atoms = ids.map((id) => doc.atoms.get(id)!);
    expect(atoms.find((a) => a.z === 8)!.isotope).toBe(18);
    expect(atoms.filter((a) => a.z === 6).every((a) => !a.isotope)).toBe(true);
  });

  it('a radical O label (the methoxyl radical) expands with its O a doublet radical', () => {
    const { doc, ids } = labelled('O', { radical: 'doublet' });
    expect(ids.map((id) => doc.atoms.get(id)!).find((a) => a.z === 8)!.radical).toBe('doublet');
  });

  it('an H-first label on a deuterium gives its N no mass, as Save writes it', () => {
    // (the drawn atom is a hydrogen, ²H, labelled HN)
    const d2 = new Doc();
    const L = d2.style.bondLength;
    const x = d2.edit('a', () => {
      const c = d2.addAtom(0, 0), h = d2.addAtom(L, 0, 1, { label: 'HN', isotope: 2 });
      d2.addBond(c.id, h.id);
      return h.id;
    });
    const smi = labelSmiles(d2.atoms.get(x)!, 1)!;
    // (the molfile writer puts no M  ISO on the N: tests/molfile-export-review.test.ts, an H-first label)
    expect(toMolfile(d2, d2.atoms.keys()).molblock).not.toMatch(/^M {2}ISO/m);
    const got = d2.edit('Expand', () => expandWithMolblock(d2, x, layout('*' + smi)));
    const n = got.map((id) => d2.atoms.get(id)!).find((a) => a.z === 7)!;
    expect(n.isotope ?? 0).toBe(0);
  });

  it('nor does a label drawn out in place from a deuterium (NMe typed over a ²H between two carbons)', () => {
    const doc = new Doc();
    const x = doc.edit('a', () => {
      const c1 = doc.addAtom(-30, 0), c2 = doc.addAtom(30, 0), h = doc.addAtom(0, 20, 1, { label: 'NMe', group: 'NC', isotope: 2, radical: 'doublet' });
      doc.addBond(c1.id, h.id); doc.addBond(c2.id, h.id);
      return h.id;
    });
    // (Save writes no M  ISO on its N either)
    expect(toMolfile(doc, doc.atoms.keys()).molblock).not.toMatch(/^M {2}ISO/m);
    const smi = inPlaceSmiles(doc, doc.atoms.get(x)!)!;
    expect(smi).toBeTruthy();
    doc.edit('Expand', () => expandInPlace(doc, x, layout(smi)));
    expect(doc.atoms.get(x)!.z).toBe(7);
    expect(doc.atoms.get(x)!.isotope ?? 0).toBe(0);
    expect(doc.atoms.get(x)!.radical).toBeUndefined();
  });

  it('a ¹³C CH3CH2 joined at its CH2 is left as it is, not drawn with the ¹³C on the CH2', () => {
    // (the ¹³C is the label's first atom's, the CH3's, as Save writes it: carbon-13, IUPAC, Isotopic
    // compositions of the elements; the attach character 4 is the second C)
    const drawn = (extra: Record<string, unknown>, attach: number) => {
      const doc = new Doc();
      let x = 0;
      doc.edit('a', () => { const c = doc.addAtom(0, 0), l = doc.addAtom(30, 0, 6, { label: 'CH3CH2', ...extra }); doc.addBond(c.id, l.id, 1, 'solid', { endAttach: attach }); x = l.id; });
      return oneBondSmiles(doc, doc.atoms.get(x)!);
    };
    // (without a mark it is drawn out from its CH2)
    expect(drawn({}, 4)).toBe('[CH2][CH3]');
    expect(drawn({ isotope: 13 }, 4)).toBeNull();
    expect(drawn({ radical: 'doublet' }, 4)).toBeNull();
    // (joined at its first atom it is drawn out with its ¹³C there, as before)
    expect(drawn({ isotope: 13 }, 1)).toBeTruthy();
  });

  it('a label drawn out in place keeps its own isotope: ¹⁵NMe between two carbons', () => {
    const doc = new Doc();
    const x = doc.edit('a', () => {
      const c1 = doc.addAtom(-30, 0), c2 = doc.addAtom(30, 0), x = doc.addAtom(0, 20, 7, { label: 'NMe', isotope: 15, group: 'NC' });
      doc.addBond(c1.id, x.id); doc.addBond(c2.id, x.id);
      return x.id;
    });
    const smi = inPlaceSmiles(doc, doc.atoms.get(x)!)!;
    doc.edit('Expand', () => expandInPlace(doc, x, layout(smi)));
    expect(doc.atoms.get(x)!.z).toBe(7);
    expect(doc.atoms.get(x)!.isotope).toBe(15);
  });
});

describe('a molfile typed or pasted into a spreadsheet cell or a structure box', () => {
  // 2-butene with its double bond's configuration unknown (bond stereo 3)
  const butene = [
    '', '  Example', '',
    '  4  3  0  0  0  0  0  0  0  0999 V2000',
    '   -1.2990   -0.7500    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
    '   -0.4330   -0.2500    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
    '    0.4330   -0.7500    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
    '    1.2990   -0.2500    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
    '  1  2  1  0', '  2  3  2  3', '  3  4  1  0',
    'M  END', '',
  ].join('\n');

  it('is its own molfile, whose "either" double bond is drawn crossed', async () => {
    const mod = await import('../src/chem/text-molfile') as Record<string, unknown>;
    const own = mod.ownMolfile as ((t: string, mb: string | null) => boolean) | undefined;
    expect(own).toBeTypeOf('function');
    expect(own!(butene, butene)).toBe(true);
    // (a SMILES's molfile, or one laid out flat from 3-D, is the engine's: not)
    // (no source needed: the SMILES is only text that isn't a molfile)
    expect(own!('CC=CC', butene)).toBe(false);
    expect(own!(butene, butene.replace('Example', 'Flat'))).toBe(false);
    const d = new Doc();
    d.bulk(() => { addMolfile(d, butene, 0, 0, { fromFile: own!(butene, butene) }); });
    expect([...d.bonds.values()].find((b) => b.order === 2)!.display).toBe('wavy');
  });

  // lactic acid with its stereocentre drawn with a wedge, its chiral flag 0
  const lactic = [
    '', '  Example', '',
    '  6  5  0  0  0  0  0  0  0  0999 V2000',
    '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
    '   -0.8660    0.5000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
    '    0.0000   -1.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0',
    '    0.8660    0.5000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
    '    1.7321    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0',
    '    0.8660    1.5000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0',
    '  1  2  1  0', '  1  3  1  1', '  1  4  1  0', '  4  5  1  0', '  4  6  2  0',
    'M  END', '',
  ].join('\n');
  const flags = (c: Contents | null) => (c?.shapes ?? []).filter((x) => x.kind === 'symbol').map((x) => (x as { symbol: string }).symbol);

  it('with flag 0 gets the Rac flag an SD file opened into the sheet gives, while Preferences reads wedges alone as one enantiomer', () => {
    const was = chiralPrefs.unflagged;
    chiralPrefs.unflagged = 'absolute';
    try {
      const d = new Doc();
      d.bulk(() => { addMolfile(d, lactic, 0, 0, { fromFile: true }); });
      const pasted = flags(d.contents());
      // (the same record opened as an SD file: tests that the cell gets what File ▸ Open gives)
      const opened = flags(molblockContents(lactic, d.style, { fromFile: true }));
      expect(pasted).toEqual(['Racemic']);
      expect(pasted).toEqual(opened);
      const sd = readSdf(lactic + '$$$$\n', 'S').book.sheet;
      const cell = [...sd.cells.values()].find((c) => c.structure)!;
      expect(cell.structure!.contents.shapes.filter((x) => x.kind === 'symbol').map((x) => (x as { symbol: string }).symbol)).toEqual(['Racemic']);
    } finally { chiralPrefs.unflagged = was; }
    // (and none while wedges alone mean racemic, the default)
    const d = new Doc();
    d.bulk(() => { addMolfile(d, lactic, 0, 0, { fromFile: true }); });
    expect(flags(d.contents())).toEqual([]);
  });

  it('laid out flat from 3-D is still read as the file it is, its "either" double bond drawn crossed', async () => {
    // 2-butene with z coordinates and its double bond's configuration unknown (bond stereo 3)
    const butene3d = [
      '', '  Example', '',
      '  4  3  0  0  0  0  0  0  0  0999 V2000',
      '   -1.2990   -0.7500    0.3000 C   0  0  0  0  0  0  0  0  0  0  0  0',
      '   -0.4330   -0.2500    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
      '    0.4330   -0.7500    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
      '    1.2990   -0.2500   -0.3000 C   0  0  0  0  0  0  0  0  0  0  0  0',
      '  1  2  1  0', '  2  3  2  3', '  3  4  1  0',
      'M  END', '',
    ].join('\n');
    // (laid out flat: the same bonds, the z coordinates gone, as the engine gives it back)
    const flat = butene3d.replace('    0.3000 C', '    0.0000 C').replace('   -0.3000 C', '    0.0000 C').replace('  Example', '  Flat');
    const main = readFileSync('src/main.ts', 'utf8').replace(/\r\n/g, '\n');
    const body = (start: string) => { const i = main.indexOf(start); expect(i).toBeGreaterThan(0); return main.slice(i, main.indexOf('\n}\n', i) + 2); };
    const ts = (await import('typescript')).default;
    const src = body('function addNamed(') + body('async function textToStructure(');
    const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    const { molfileOrSmiles, ownMolfile } = await import('../src/chem/text-molfile');
    const { queryNotes, queryNoteText } = await import('../src/io/chem-formats');
    const deps: Record<string, unknown> = {
      doc: new Doc(), Doc, addMolfile, queryNotes, queryNoteText, molfileOrSmiles,
      chem: { ready: true, smilesToMol: async () => null },
      is3D: (mb: string) => mb === butene3d, flatten3D: async () => ({ molblock: flat, failed: false }), flattenNote: () => '',
      cxLeftOutNote: () => '', ownMolfile, nameToMolfile: async () => ({ error: 'no' }), engineDownText: () => '',
    };
    const textToStructure = new Function(...Object.keys(deps), `${js}; return textToStructure;`)(...Object.values(deps)) as (t: string, st: unknown) => Promise<{ contents: Contents } | { error: string }>;
    const got = await textToStructure(butene3d, new Doc().style);
    expect('error' in got).toBe(false);
    expect((got as { contents: Contents }).contents.bonds.find((b) => b.order === 2)!.display).toBe('wavy');
  });

  // (main.ts, where these places are, can't be loaded in a test: it starts the whole app. What each
  // passes on is checked here; ownMolfile and addMolfile's reading are checked by behaviour above.)
  it('is read as a file in every place text becomes a structure', () => {
    const main = readFileSync('src/main.ts', 'utf8');
    const body = (start: string) => { const i = main.indexOf(start); expect(i).toBeGreaterThan(0); return main.slice(i, main.indexOf('\n}\n', i)); };
    // a spreadsheet cell, a diagram or table cell (textToStructure), From Name or SMILES
    expect(body('async function textToStructure(')).toContain('fromFile: own }');
    expect(main).toMatch(/const own = ownMolfile\(name, mb\);[\s\S]{0,400}fromFile: own \}/);
    // and what draws a molfile on its own passes it on
    expect(body('function molContents(')).toMatch(/addNamed\(\{ mb, attach, fromFile, keepGroups \}/);
    expect(body('function addNamed(')).toMatch(/fromFile: true/);
  });
});

describe('Save Workspace As: a copy of a sheet tab opened from a CSV file', () => {
  it('is a workbook when it has more than one sheet, so no sheet is left out', () => {
    const copy = copyExtension as (mode: string, name: string, macros: boolean, sheets?: number, loses?: boolean) => string;
    expect(copy('sheet', 'Data.csv', false, 2)).toBe('xlsx');
    expect(copy('sheet', 'Data.csv', true, 3)).toBe('xlsm');
    expect(copy('sheet', 'Plates.sdf', false, 2)).toBe('xlsx');
    // (one sheet stays the file it came from; a drawing's SD file is a drawing's)
    expect(copy('sheet', 'Data.csv', false, 1)).toBe('csv');
    expect(copy('drawing', 'Set.sdf', false, 2)).toBe('sdf');
    // (a one-sheet copy that holds what a CSV or SD file leaves out is a workbook too)
    expect(copy('sheet', 'Data.csv', false, 1, true)).toBe('xlsx');
    const ws = readFileSync('src/workspace.ts', 'utf8');
    const i = ws.indexOf('private async saveWorkspaceFiles(');
    expect(ws.slice(i, ws.indexOf('\n  }\n', i))).toContain('copyExtension(t.mode, t.name, !!t.book?.macros, t.book?.sheets.length ?? 1, !!t.book && (valuesFileLoses(t.book.sheet, extensionOf(t.name)) || formattedByHand(t.book)))');
  });
});

describe('Save Workspace As: what a one-sheet CSV or SD file leaves out', () => {
  it('its formulas, property columns and charts, and in a CSV its structures', () => {
    // (a CSV as it opens: dates and percentages formatted, plain values; nothing left out)
    const plain = bookFromText('Name,Yield\naspirin,50%\n', 'S');
    expect(valuesFileLoses(plain.sheet, 'csv')).toBe(false);
    const withFormula = bookFromText('a,b\n1,2\n', 'S');
    withFormula.edit('Type', () => { withFormula.sheet.setInput(1, 2, '=A2+B2'); });
    expect(valuesFileLoses(withFormula.sheet, 'csv')).toBe(true);
    expect(copyExtension('sheet', 'Data.csv', false, 1, valuesFileLoses(withFormula.sheet, 'csv'))).toBe('xlsx');
    const withChart = bookFromText('x,y\n1,2\n2,4\n', 'S');
    withChart.edit('Chart', () => { withChart.sheet.setCharts([{ id: 1, kind: 'scatter', series: [{ y: '=S!$B$2:$B$3' }], x: { grid: false }, y: { grid: true }, legend: 'none', at: { row: 0, col: 3, dx: 0, dy: 0 }, w: 100, h: 100 }]); });
    expect(valuesFileLoses(withChart.sheet, 'csv')).toBe(true);
    // (an SD file keeps its structures: one opened stays an SD file)
    const sd = readSdf([
      '', '  Example', '', '  1  0  0  0  0  0  0  0  0  0999 V2000',
      '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0', 'M  END', '$$$$', '',
    ].join('\n'), 'S').book;
    expect(valuesFileLoses(sd.sheet, 'sdf')).toBe(false);
    expect(valuesFileLoses(sd.sheet, 'csv')).toBe(true);
    // (but one with structures in a second column, which the SD file would keep only as SMILES, does not)
    const [k, c] = [...sd.sheet.cells].find(([, x]) => x.structure)!;
    sd.edit('Draw', () => { sd.sheet.setStructure(Math.floor(k / 16384), (k % 16384) + 3, c.structure!.contents); });
    expect(valuesFileLoses(sd.sheet, 'sdf')).toBe(true);
  });
});

describe('tied descriptors of a structure made generic', () => {
  it('show its formula rather than keeping a molecular weight that is no longer its own', async () => {
    const mod = await import('../src/ui/analysis-panel') as Record<string, unknown>;
    const tied = mod.tiedDescriptorRuns as ((r: unknown, show: string[], adduct: string) => { text: string }[]) | undefined;
    expect(tied).toBeTypeOf('function');
    const text = (runs: { text: string }[]) => runs.map((x) => x.text).join('');
    const generic = { formula: 'CH3R', exact: 0, mw: 0, charge: 0, smiles: '', props: {}, partial: true };
    expect(text(tied!(generic, ['mw'], '[M+H]+'))).toBe('CH3R');
    // (but a box set to show nothing shows nothing, not the formula)
    expect(text(tied!(generic, [], '[M+H]+')).trim()).toBe('');
    // (a whole structure shows what is asked for, as before: ethane, C2H6, 30.07 g/mol, PubChem CID 6324)
    const ethane = { formula: 'C2H6', exact: 30.04695, mw: 30.069, charge: 0, smiles: 'CC', props: {} };
    expect(text(tied!(ethane, ['mw'], '[M+H]+'))).toBe('Mol. Wt.: 30.07');
    const main = readFileSync('src/main.ts', 'utf8');
    const i = main.indexOf('async function refreshDescriptors(');
    expect(main.slice(i, main.indexOf('\n}\n', i))).toContain('tiedDescriptorRuns(whole ?? r, now.attach.show');
  });
});
