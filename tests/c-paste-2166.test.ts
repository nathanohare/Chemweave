// @vitest-environment jsdom
//
// Small faults in pasting cells and in the questions about repeated labels (coordinators #2166). One describe per line of
// changes/c-paste-2166.md. Every workbook and drawing is built here.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ts from 'typescript';

const asked: { message: string; tip: string }[] = [];
vi.mock('../src/ui/ask', async (real) => ({
  ...await real<object>(),
  askChoice: async (_t: string, message: string, _c: unknown, dismiss: string, tip: string) => { asked.push({ message, tip }); return dismiss; },
}));

import { Doc, type Contents } from '../src/model';
import { ACS_1996 } from '../src/style';
import { MAX_ROWS, cellName, type Range } from '../src/sheet/refs';
import { structureDoc } from '../src/sheet/structure-doc';
import { askLabelClash, askStereoGroups, labelsWarned, pasteQuestions } from '../src/ui/stereo-group-ask';
import { pastedLabelClashes } from '../src/chem/compound-numbers';
import { plainMeasure } from '../src/chem/reaction';
import { plainText } from '../src/richtext';
import type { Workbook } from '../src/sheet/workbook';
import type { PasteSpecialOptions } from '../src/sheet/data-tools';
import { rig, stubBrowser } from './review-batch12-harness';

vi.setConfig({ testTimeout: 60000 });
beforeEach(() => {
  asked.length = 0;
  stubBrowser();
  vi.stubGlobal('Path2D', class { constructor() { return new Proxy(this, { get: () => () => {} }); } });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

const R = (r1: number, c1: number, r2 = r1, c2 = c1): Range => ({ r1, c1, r2, c2 });
/** Two atoms, with a label under them where given. */
const drawing = (z = 6, label = ''): Contents => {
  const d = new Doc();
  d.edit('draw', () => {
    const a = d.addAtom(-6, 0), b = d.addAtom(6, 0, z);
    d.addBond(a.id, b.id);
    if (label) d.addCaption({ x: -3, y: 14, runs: [{ text: label, bold: true }], justify: 'left' });
  });
  return d.contents();
};

/** Two spreadsheet windows with one clipboard: cells copied in the first are pasted in the second, which notes what each question says is replaced. */
function windows() {
  let held: { own?: string; text?: string } = {};
  const seen: string[][] = [];
  const from = rig(['Sheet1'], { writeCells: async (own: string, text: string) => { held = { own, text }; } });
  const to = rig(['Sheet1'], {
    readCells: async () => held,
    labelsAllow: async (_c: Contents[], _w: string, replaced: ReadonlySet<string>) => { seen.push([...replaced].map((x) => x.split('!')[1]).sort()); return true; },
    toStructure: async () => ({ contents: drawing(), notes: [] }),
  } as never);
  const select = (w: typeof from, x: Range) => w.mode.view.select(x, { r: x.r1, c: x.c1 });
  return {
    from, to, seen, s: to.wb.sheet,
    text: (text: string) => { held = { text }; },
    held: () => held,
    copy: async (cells: [number, number, Contents | string][], x: Range) => {
      from.wb.edit('data', () => { for (const [r, c, v] of cells) if (typeof v === 'string') from.wb.sheet.setInput(r, c, v); else from.wb.sheet.setStructure(r, c, v); });
      select(from, x);
      await from.mode.copy();
    },
    fill: (x: Range) => to.wb.edit('data', () => { for (let r = x.r1; r <= x.r2; r++) for (let c = x.c1; c <= x.c2; c++) to.wb.sheet.setStructure(r, c, drawing()); }),
    paste: async (x: Range) => { select(to, x); await to.mode.paste(null); },
    special: async (x: Range, o: Partial<PasteSpecialOptions>) => { select(to, x); await to.mode.pasteWith({ what: 'all', op: 'none', skipBlanks: false, transpose: false, ...o } as PasteSpecialOptions); },
  };
}

describe('the cells a paste replaces', () => {
  it('are those of the turned block with Transpose', async () => {
    const t = windows();
    await t.copy([[0, 0, drawing()], [1, 0, 'a'], [2, 0, 'b']], R(0, 0, 2, 0));
    t.fill(R(0, 0, 2, 2));
    await t.special(R(0, 0), { transpose: true });
    expect(t.seen).toEqual([['A1', 'B1', 'C1']]);
  });
  it('are not those under a blank with Skip Blanks', async () => {
    const t = windows();
    await t.copy([[1, 0, drawing()]], R(0, 0, 1, 0));
    t.fill(R(0, 0, 1, 0));
    await t.special(R(0, 0), { skipBlanks: true });
    expect(t.seen).toEqual([['A2']]);
    await t.special(R(0, 0), {});
    expect(t.seen[1]).toEqual(['A1', 'A2']);
  });
  it('are not those past a block that doesn’t fill the selection, nor those a filter hides', async () => {
    const t = windows();
    await t.copy([[0, 0, drawing()], [1, 0, 'a']], R(0, 0, 1, 0));
    t.fill(R(0, 2, 2, 2));
    await t.paste(R(0, 2, 2, 2));
    expect(t.seen).toEqual([['C1', 'C2']]);
    const u = windows();
    await u.copy([[0, 0, drawing()], [0, 1, 'a']], R(0, 0, 0, 1));
    u.fill(R(1, 1, 3, 1));
    u.to.wb.edit('keys', () => ['k', 'x', 'y', 'x'].forEach((v, r) => u.s.setInput(r, 0, v)));
    u.to.wb.edit('filter', () => u.s.setFilter({ range: R(0, 0, 3, 1), conditions: { 0: { kind: 'values', allowed: ['x'] } } }));
    expect([1, 2, 3].map(u.s.filteredOut())).toEqual([false, true, false]);
    await u.paste(R(1, 1, 3, 2));
    expect(u.seen).toEqual([['B2', 'B4']]);
  });
});

describe('the question about a label', () => {
  it('is not asked for a paste that is refused', async () => {
    const t = windows();
    await t.copy([[0, 0, drawing()], [1, 0, 'a']], R(0, 0, 1, 0));
    await t.paste(R(MAX_ROWS - 1, 0));
    expect(t.to.flashes.join()).toMatch(/don't fit there/);
    expect(t.seen).toEqual([]);
    await t.paste(R(0, 0));
    expect(t.seen).toHaveLength(1);
    expect(t.s.cell(0, 0)?.structure).toBeTruthy();
  });
  it('is not asked for a structure inserted where the cell takes none', async () => {
    const t = windows();
    t.to.wb.edit('column', () => { t.s.setInput(1, 0, '1'); t.s.setColDef(1, { formula: '=A2*2', firstRow: 1 }); });
    t.to.mode.view.selectCell(1, 1);
    await t.to.mode.insertChecked(drawing(6, '1'));
    expect(t.to.flashes.join()).toMatch(/calculates a property/);
    expect(t.seen).toEqual([]);
    t.to.mode.view.selectCell(4, 4);
    await t.to.mode.insertChecked(drawing(6, '1'));
    expect(t.seen).toHaveLength(1);
    expect(t.s.cell(4, 4)?.structure).toBeTruthy();
  });
  /** A structure cut from A1 and pasted in C3 of the same workbook or `into` another, with `reading` run while the clipboard is read and `asking` while the question is open. */
  const moved = async (reading: (w: ReturnType<typeof rig>) => void, asking: (w: ReturnType<typeof rig>) => void, into?: Workbook) => {
    let held: { own?: string } = {};
    const w: ReturnType<typeof rig> = rig(['Sheet1'], { writeCells: async (own: string) => { held = { own }; }, readCells: async () => { reading(w); return held; }, labelsAllow: async () => { asking(w); return true; } } as never);
    w.wb.edit('data', () => { w.wb.sheet.setStructure(0, 0, drawing()); w.wb.sheet.setInput(1, 0, 'x'); });
    w.mode.view.select(R(0, 0, 1, 0), { r: 0, c: 0 });
    await w.mode.copy(true);
    if (into) w.mode.show({ book: into } as never);
    w.mode.view.selectCell(2, 2);
    await w.mode.paste(null);
    expect((into ?? w.wb).sheet.cell(2, 2)?.structure).toBeTruthy();
    return w;
  };
  it('leaves cut cells moved when typing was in progress', async () => {
    const w = await moved((x) => { x.mode.view.selectCell(5, 5); x.mode.view.editCell('hello'); }, () => {});
    expect(w.wb.sheet.cell(0, 0)?.structure).toBeUndefined();
    expect(w.wb.sheet.cell(5, 5)?.input).toBe('hello');
  });
  it('copies cut cells that changed while it was open', async () => {
    const w = await moved(() => {}, (x) => { x.wb.edit('other', () => x.wb.sheet.setInput(1, 0, 'changed')); }, rig(['Sheet1']).wb);
    expect(w.wb.sheet.cell(0, 0)?.structure).toBeTruthy();
    expect(w.flashes.join()).toMatch(/copied here, not moved/);
  });
});

describe('SMILES pasted over a filtered list', () => {
  it('is not drawn in a property column’s row that a hidden row reaches', async () => {
    const t = windows();
    t.to.wb.edit('data', () => {
      ['k', 'x', 'x', 'y'].forEach((v, r) => { if (r < 2) t.s.setInput(r, 0, v); });
      t.s.setColDef(1, { formula: '=1+1', firstRow: 1 });
      t.s.setInput(3, 1, '5');
    });
    vi.spyOn(t.s, 'filteredOut').mockReturnValue((r: number) => r === 3);
    t.text('c1ccccc1O');
    await t.paste(R(2, 1, 3, 1));
    await new Promise((r) => setTimeout(r, 20));
    expect(t.s.cell(2, 1)?.structure).toBeUndefined();
    expect(t.s.cell(3, 1)?.input).toBe('5');
  });
});

describe('a property column’s cell from the clipboard', () => {
  it('follows its column again', async () => {
    const t = windows(), column = (w: typeof t.from) => w.wb.edit('column', () => { ['1', '2', '3'].forEach((v, r) => w.wb.sheet.setInput(r + 1, 0, v)); w.wb.sheet.setColDef(1, { formula: '=A2*2', firstRow: 1 }); });
    column(t.from); column(t.to);
    await t.copy([], R(1, 1));
    t.to.wb.edit('own', () => t.s.setInput(2, 1, '7'));
    await t.paste(R(2, 1));
    expect(t.s.cell(2, 1)?.input).toBeUndefined();
    expect(t.s.value(2, 1)).toBe(4);
    // (a mark for a cell that isn't there does no harm)
    const own = JSON.parse(t.held().own!) as { column: unknown };
    for (const column of [[[9, 9], [0, 'length'], null, 'x'], 5]) {
      Object.assign(t.held(), { own: JSON.stringify({ ...own, column }) });
      await t.paste(R(3, 1));
      expect(t.s.value(3, 1)).toBe(6);
    }
  });
});

describe('Shift+Home', () => {
  it('stops at the first column shown', () => {
    const { mode, wb } = rig();
    wb.edit('hide', () => { wb.sheet.setInput(5, 5, 'x'); for (const c of [0, 1]) wb.sheet.setColHidden(c, true); wb.sheet.setRowHidden(0, true); });
    const press = () => {
      mode.view.select(R(4, 4), { r: 4, c: 4 });
      (mode.view as unknown as { scroller: HTMLElement }).scroller.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', shiftKey: true, bubbles: true, cancelable: true }));
      return mode.view.sel.range;
    };
    expect(press()).toEqual(R(4, 2, 4, 4));
  });
});

describe('the stereo group question', () => {
  it('calls a pasted reaction a reaction', async () => {
    pasteQuestions.groups = 'ask';
    pasteQuestions.file = () => null;
    const grouped = (arrow: boolean) => {
      const d = new Doc();
      d.edit('draw', () => { d.addAtom(0, 0, 6, { enhStereo: { type: 'and', group: 1 } }); if (arrow) d.addArrow({ tail: { x: 20, y: 0 }, head: { x: 60, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 2 }); });
      return d;
    };
    await askStereoGroups(grouped(false), grouped(true));
    await askStereoGroups(grouped(false), grouped(false));
    await askStereoGroups(grouped(false), grouped(true), 'inserted');
    expect(asked[0].message).toMatch(/Renumber the pasted reaction’s group,/);
    expect(asked[1].message).toMatch(/Renumber the pasted structure’s group,/);
    expect(asked[2].message).toMatch(/Renumber the inserted reaction’s group,/);
  });
});

describe('the tip on a repeated label', () => {
  it('names Number Compounds only where it works', async () => {
    pasteQuestions.labels = { drawing: true, slides: true, design: true, document: true, sheet: true };
    for (const mode of ['drawing', 'slides', 'design', 'document', 'sheet'] as const) {
      pasteQuestions.mode = () => mode;
      await askLabelClash(['1']);
      expect(asked[asked.length - 1].tip.includes('Number Compounds'), mode).toBe(mode !== 'document' && mode !== 'sheet');
    }
    expect(asked[4].tip).toMatch(/double-click the structure, then its label/);
  });
});

describe('a structure compared with many drawings', () => {
  it('is read by the engine once', async () => {
    const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n'), body = (name: string) => main.slice(main.indexOf(name), main.indexOf('\n}\n', main.indexOf(name)) + 2);
    let read = 0;
    const analyze = async (mols: { molblock: string }[]) => { read += mols.length; return { results: mols.map((x) => ({ smiles: x.molblock.split('\n').slice(3).join('\n') })) }; };
    const deps: Record<string, unknown> = { plainText, plainMeasure, pastedLabelClashes, chem: { smiles: analyze }, labelsWarned, placedDrawings: () => Array.from({ length: 30 }, (_, i) => ({ where: cellName(i, 0), doc: structureDoc(drawing(6, '1'), ACS_1996) })) };
    const js = ts.transpileModule(`${body('function readOnce(')}\n${body('async function clashesInFile(')}`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const build = () => new Function(...Object.keys(deps), `${js}; return clashesInFile;`)(...Object.values(deps)) as (tab: unknown, srcs: Doc[], skip: () => boolean, found: Set<string>, over: () => boolean) => Promise<void>;
    const run = build();
    const found = new Set<string>();
    await run({ book: {} }, [structureDoc(drawing(6, '1'), ACS_1996)], () => false, found, () => false);
    expect([...found]).toEqual([]);
    // (the pasted one and the drawings' own, all alike here: one molfile)
    expect(read).toBe(1);
    await run({ book: {} }, [structureDoc(drawing(8, '1'), ACS_1996)], () => false, found, () => false);
    expect([...found]).toEqual(['1']);
    // (a reading that failed is tried again for the next drawing)
    let calls = 0;
    deps.chem = { smiles: async (mols: { molblock: string }[]) => { if (++calls === 1) throw new Error('stopped'); return analyze(mols); } };
    found.clear();
    await build()({ book: {} }, [structureDoc(drawing(8, '1'), ACS_1996)], () => false, found, () => false);
    expect([...found]).toEqual(['1']);
    // (a presentation's slides are not looked at)
    found.clear();
    await build()({ deck: {} }, [structureDoc(drawing(8, '1'), ACS_1996)], () => false, found, () => false);
    expect([...found]).toEqual([]);
  });
});
