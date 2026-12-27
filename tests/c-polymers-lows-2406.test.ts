// @vitest-environment jsdom
//
// Small faults with polymers, drawn R groups and ChemDraw files (coordinators #2406), and an older custom view of a filtered list
// (#2438). Every file is built here.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { toMolfile } from '../src/chem/molfile';
import { polymersInOneUnit } from '../src/chem/polymer-smiles';
import { repeatGroups } from '../src/chem/polymer';
import { ownStereoLabel, stereoSize } from '../src/chem/stereo';
import { cdxmlToCdx, cdxToCdxml } from '../src/io/cdx';
import { structures } from '../src/cli/ops';
import { chemDrawNotes, readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCml, writeCml } from '../src/io/cml';
import { Doc } from '../src/model';
import { bracketsAround } from '../src/objects';
import { structureMolfile } from '../src/sheet/structure-doc';
import { newTable } from '../src/sheet/table-styles';
import { applyView, captureView } from '../src/sheet/views';
import { Workbook } from '../src/sheet/workbook';
import { htmlToRich } from '../src/text/html';
import { withLeftUnits } from '../src/ui/analysis-panel';
import { rGroupGrid } from '../src/ui/rgroup-grid';

afterEach(() => document.body.replaceChildren());

/** A chain of four atoms, the middle two in brackets labeled `repeat`. */
function chain(repeat: string, label?: string): Doc {
  const doc = new Doc();
  doc.edit('Draw', () => {
    const at = [0, 14, 28, 42].map((x) => doc.addAtom(100 + x, 100).id);
    for (let i = 1; i < 4; i++) doc.addBond(at[i - 1], at[i], 1);
    if (label) for (const k of [1, 2]) doc.updateAtom(at[k], { label });
    const [l, r] = bracketsAround({ x1: 108, y1: 90, x2: 134, y2: 110 }, 'square');
    doc.addShape(l); doc.addShape({ ...r, repeat });
  });
  return doc;
}

describe('brackets marked with a double dagger', () => {
  it('are no polymer in the Analysis panel', async () => {
    const answer = { formula: 'C4H10', smiles: 'CCCC', exact: 58.078, mw: 58.12, charge: 0, props: { counts: { C: 4, H: 10 } } };
    const weigh = async (text: string) => {
      const doc = chain(text), groups = repeatGroups(doc);
      expect(groups).toHaveLength(1);
      const map = [...doc.atoms.keys()];
      return withLeftUnits(doc, groups, { molblock: '', map, left: groups } as never, answer as never, vi.fn(async () => []) as never);
    };
    // (a charge, alone or beside the mark, says the same: it is an ion, not a unit repeated, as the
    // outside review of the ion batch asked)
    for (const text of ['‡', '•', '•‡', '2+', '•+', '‡2−']) expect(await weigh(text), text).toEqual({ r: answer });
    // (and the command line says the same: the drawing is butane, C4H10)
    for (const text of ['‡', '•', '•+']) expect(await structures(chain(text)), text).toMatchObject([{ smiles: 'CCCC', formula: 'C4H10' }]);
    // (a polymer's own n is still weighed by its unit)
    for (const text of ['n']) await expect(weigh(text), text).rejects.toThrow();
  });
});

describe('a label that can\'t be read in several units', () => {
  it('is named once', () => {
    const d = chain('3', 'Zzz');
    expect(structureMolfile(d.contents(), d.style).problem).toBe('Can\'t read the label Zzz');
  });
});

describe('the note on a reaction\'s polymers', () => {
  it('says how many have no name', () => {
    expect(polymersInOneUnit(['PEG', ''])).toBe(' 2 species (PEG and 1 without a name) are polymers, with each repeat unit written once.');
    expect(polymersInOneUnit(['PEG', 'PLA'])).toContain('2 species (PEG, PLA) are');
    expect(polymersInOneUnit([''])).toBe(' One species is a polymer, with each repeat unit written once.');
    expect(polymersInOneUnit([])).toBe('');
  });
});

describe('an ion typed in raised characters with its mass', () => {
  const typed = (label: string) => { const d = new Doc(); d.edit('Draw', () => { const a = d.addAtom(100, 100); d.updateAtom(a.id, { label }); }); return d; };
  const IONS: [string, object][] = [['D⁺', { z: 1, isotope: 2, charge: 1 }], ['T⁺', { z: 1, isotope: 3, charge: 1 }], ['¹⁸O²⁻', { z: 8, isotope: 18, charge: -2 }], ['²³Na⁺', { z: 11, isotope: 23, charge: 1 }]];
  it('is that ion in a ChemDraw file', () => {
    for (const [label, atom] of IONS) expect([...readCdxml(writeCdxml(typed(label))).doc.atoms.values()], label).toMatchObject([atom]);
    // (and opens with nothing in its label that can't be read: [23Na]+ and the like, as Na⁺ does)
    for (const label of ['¹⁸O²⁻', '²³Na⁺', '¹⁵NH₄⁺', 'D⁻']) {
      const { doc } = readCdxml(writeCdxml(typed(label)));
      expect(toMolfile(doc, doc.atoms.keys()).unknownLabels, label).toEqual([]);
    }
    // (an oxide with 90 nucleons is none)
    expect(writeCdxml(typed('⁹⁰O²⁻'))).toContain('NodeType="Unspecified"');
  });
  it('and in a Chem4Word one', () => {
    for (const [label, atom] of IONS) expect(readCml(writeCml(typed(label).contents(), '{0}'))!.atoms, label).toMatchObject([atom]);
  });
});

describe('a shape of a ChemDraw file whose box is damaged', () => {
  it('is said to be left out', () => {
    const page = (g: string) => readCdxml(`<?xml version="1.0"?><CDXML><page id="1">${g}</page></CDXML>`).stats;
    for (const type of ['Rectangle', 'Line', 'Symbol', 'Bracket']) {
      expect(chemDrawNotes(page(`<graphic id="2" GraphicType="${type}" BoundingBox="10 20"/>`)).join(' '), type).toContain('graphic');
      expect(chemDrawNotes(page(`<graphic id="2" GraphicType="${type}"/>`)).join(' '), type).toContain('graphic');
      expect(chemDrawNotes(page(`<graphic id="2" GraphicType="${type}" BoundingBox="10 20 30 40"/>`)), type).toEqual([]);
    }
  });
});

describe('white text on a gradient that starts pale and ends dark', () => {
  it('is pasted in the text\'s own color', () => {
    const color = (style: string) => htmlToRich(`<p style="${style}"><span style="color:#ffffff">Yield</span></p>`).runs.find((r) => r.text.includes('Yield'))!.color;
    expect(color('background:linear-gradient(#ffffff, #000080)')).toBeUndefined();
    expect(color('background-image:linear-gradient(to right, #eeeeee, #123456)')).toBeUndefined();
    expect(color('background:linear-gradient(#ffffff, #eeeeee)')).toBe('#ffffff');
  });
});

describe('an E/Z label of a bond drawn very small', () => {
  it('is still the bond\'s own from a .cdx file', () => {
    const doc = new Doc();
    doc.edit('Draw', () => {
      const at = [[0, 0], [4, 2], [8, 0], [12, 2]].map(([x, y]) => doc.addAtom(100 + x, 100 + y).id);
      doc.addBond(at[0], at[1], 1); doc.addBond(at[2], at[3], 1);
      doc.updateBond(doc.addBond(at[1], at[2], 2)!.id, { s: 0.25, stereoLabel: { text: '(E)', dx: 1, dy: 2, size: stereoSize(doc.style.labelSize) * 0.25, auto: true } });
    });
    const back = readCdxml(cdxToCdxml(cdxmlToCdx(writeCdxml(doc)))).doc, b = [...back.bonds.values()].find((x) => x.order === 2)!;
    expect([!!b.stereoLabel, !!ownStereoLabel(b, back.style.labelSize)]).toEqual([true, true]);
  });
});

describe('the R-Group Table', () => {
  const item = (name: string) => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((b) => b.textContent === name)!;
  it('shows a compound\'s structure from its row\'s menu, without a mouse', () => {
    const g = rGroupGrid(['R1'], [{ values: ['Me'] }, { values: [''] }], { preview: () => document.createElement('canvas') });
    document.body.append(g.el);
    const open = (n: number) => g.el.querySelector<HTMLButtonElement>(`button[aria-label="Move Compound ${n}"]`)!.click();
    open(1);
    item('Show Structure').click();
    expect(document.querySelector('.rg-preview')).not.toBeNull();
    // (Escape puts it away and leaves the window)
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    document.activeElement!.dispatchEvent(esc);
    expect([document.querySelector('.rg-preview'), esc.defaultPrevented]).toEqual([null, true]);
    open(1);
    item('Show Structure').click();
    open(2);
    expect(document.querySelector('.rg-preview')).toBeNull();
    expect(item('Show Structure').getAttribute('aria-disabled') === 'true' || (item('Show Structure') as HTMLButtonElement).disabled).toBe(true);
  });
  it('offers a deleted column without a heading again when it has values', () => {
    const g = rGroupGrid(['R1'], [{ values: ['Me'] }], {});
    document.body.append(g.el);
    const add = () => [...g.el.querySelectorAll<HTMLButtonElement>('thead button')].find((b) => b.textContent === '+')!.click();
    add(); item('Custom Column').click();
    const cell = g.el.querySelector<HTMLInputElement>('.rg-own input')!;
    cell.value = '95'; cell.dispatchEvent(new Event('input', { bubbles: true }));
    g.el.querySelector<HTMLButtonElement>('button[aria-label="Move New column"]')!.click();
    item('Delete Column').click();
    expect(g.el.querySelector('.rg-own')).toBeNull();
    add(); item('Column with 95').click();
    expect(g.el.querySelector<HTMLInputElement>('.rg-own input')!.value).toBe('95');
  });
});

describe('a custom view saved by an earlier version', () => {
  it('leaves no filter\'s marks on hidden rows outside its own filter', () => {
    const wb = new Workbook(['S']), s = wb.sheet, R = { r1: 0, c1: 0, r2: 3, c2: 0 };
    wb.edit('Fill', () => { for (let i = 0; i < 9; i++) s.setInput(i, 0, i === 4 ? '' : i ? String(i) : 'Run'); s.setTables([{ ...newTable(R, []), header: true, columns: [{ name: 'Run' }] } as never]); s.setFilter({ range: R, conditions: { 0: { kind: 'values', allowed: ['1'] } } }); s.applyFilter(); s.setRowHidden(7, true); });
    const now = captureView(wb, 'v', { printSettings: false, hiddenAndFilters: true });
    const old = { ...now, sheets: now.sheets.map(({ filteredRows: _, ...x }) => x) };
    wb.edit('Advanced Filter', () => { s.setRowHidden(7, false); s.setRowHidden(7, true, 'filter'); });
    wb.edit('View', () => { applyView(wb, old); });
    expect([2, 3, 7].map((r) => s.hiddenRows.get(r))).toEqual(['filter', 'filter', true]);
  });
});
