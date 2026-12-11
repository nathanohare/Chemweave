// @vitest-environment jsdom
//
// The lows the outside recheck of #1134 left open: a structure started while a showing tab's copy
// is read, a bond drawn between structures while atoms are deleted, and a self-overlapping Find.
import { describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: async () => { throw new Error('no desktop'); } }));

import { Doc } from '../src/model';
import { newDocument } from '../src/document/document';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import * as find from '../src/document/find';

describe('Reload ▸ the tab showing, with a structure started in it while its copy is read', () => {
  it('is not replaced, and the copy does not come to the front', async () => {
    let drawing = false;
    const leave = vi.fn();
    const hooks: WorkspaceHooks = {
      leave, enter: () => {}, changed: () => {}, flash: () => {},
      pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
      measure: (t: string, s: number) => t.length * s * 0.5,
      sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
      documents: { read: async () => { drawing = true; return { doc: newDocument(), warnings: [] }; }, write: async () => new Uint8Array([1]) },
      drawingStructure: () => drawing,
    };
    const ws = new Workspace(new Doc(), hooks);
    const main = ws.newDocument();
    Object.assign(main, { ref: { kind: 'path', path: '/files/report.docx' }, name: 'report.docx' });
    leave.mockClear();
    // (Restore Version of the tab showing: no `behind`, no `still`)
    const t = await ws.openAs(new Uint8Array([80, 75, 3, 4]), 'report.docx', { name: 'report.docx', ref: main.ref, dirty: true, stamp: null, replace: main });
    expect(t).toBeNull();
    expect(ws.active).toBe(main);
    expect(leave).not.toHaveBeenCalledWith(main);
    expect(ws.tabs).toEqual([main]);
  });
});

describe('Delete ▸ two atoms of one structure, with a bond drawn to another structure in the same change', () => {
  const LOOK = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as const;
  it('names the largest piece left of its own structure, not one joined by the new bond', () => {
    const doc = new Doc();
    const a: number[] = [], x: number[] = [];
    let arrow = 0;
    doc.edit('build', () => {
      // A-B-C-D-E-F-G, and another structure of five atoms
      for (let i = 0; i < 7; i++) a.push(doc.addAtom(i * 14.4, 0, 6).id);
      for (let i = 0; i + 1 < 7; i++) doc.addBond(a[i], a[i + 1], 1);
      for (let i = 0; i < 5; i++) x.push(doc.addAtom(i * 14.4, 60, 6).id);
      for (let i = 0; i + 1 < 5; i++) doc.addBond(x[i], x[i + 1], 1);
      arrow = doc.addArrow({ ...LOOK, tail: { x: 120, y: 0 }, head: { x: 180, y: 0 }, step: { reactants: ['a' + a[1]], products: [], above: [], below: [], manual: true } }).id;
    });
    // B and D go and C is bonded to the other structure: what is left of the first one is A, C and E-F-G
    doc.edit('Delete', () => { doc.removeAtom(a[1]); doc.removeAtom(a[3]); doc.addBond(a[2], x[0], 1); });
    expect(doc.arrows.get(arrow)!.step!.reactants).toEqual(['a' + a[4]]);
  });
  it('names a molecule once when the atom named goes and its neighbors are bonded in the same change', () => {
    const doc = new Doc();
    const a: number[] = [];
    let arrow = 0;
    doc.edit('build', () => {
      // A-B-C, the step naming it by B and by C
      for (let i = 0; i < 3; i++) a.push(doc.addAtom(i * 14.4, 0, 6).id);
      doc.addBond(a[0], a[1], 1);
      doc.addBond(a[1], a[2], 1);
      arrow = doc.addArrow({ ...LOOK, tail: { x: 120, y: 0 }, head: { x: 180, y: 0 }, step: { reactants: ['a' + a[1], 'a' + a[2]], products: [], above: [], below: [], manual: true } }).id;
    });
    doc.edit('Delete', () => { doc.removeAtom(a[1]); doc.addBond(a[0], a[2], 1); });
    expect(doc.arrows.get(arrow)!.step!.reactants.length).toBe(1);
  });
});

describe('Find in a document ▸ a search that overlaps itself', () => {
  it('finds the place whose scripts match when the one before it, overlapping, does not', () => {
    // 2 set in subscript, then 22 in superscript: ²² is the second and third characters
    const runs = [{ text: '2', sub: true }, { text: '22', sup: true }];
    const findIn = (find as Record<string, unknown>).findIn as ((r: typeof runs, t: string, q: string) => [number, number][]) | undefined; // (looked up so the file loads on the code before it)
    expect(typeof findIn).toBe('function');
    expect(findIn!(runs, '222', '²²')).toEqual([[1, 3]]);
    // (places that both match still do not overlap)
    expect(findIn!([{ text: '222', sup: true }], '222', '²²')).toEqual([[0, 2]]);
  });
});
