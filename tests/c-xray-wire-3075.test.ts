// @vitest-environment jsdom
//
// Left by the 3-D window reviews (coordinators #3075): hydrogen's white bonds and lone atoms in the
// Lines style, which is drawn on the white page of an energy diagram, the command line and SI
// figures; and the 3-D window following the drawing.
//
// The geometry is built here, not taken from any file. The element colors are the usual ones of a
// structure drawing (CPK), where hydrogen is white.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { crystalShapes, elementColour, type XShape } from '../src/design/xray';
import { geomSpec } from '../src/design/energy';
import { qmBonds } from '../src/chem/qm-bonds';
import type { QmAtom } from '../src/chem/qm-output';

/** Methanol, placed by hand (PubChem CID 887: one carbon, one oxygen and four hydrogens, five bonds). */
function methanol(): QmAtom[] {
  const atoms: QmAtom[] = [];
  const A = (el: string, x: number, y: number, z: number) => atoms.push({ el, x, y, z } as QmAtom);
  A('C', 0, 0, 0); A('O', 1.43, 0, 0);
  A('H', -0.54, 1.02, 0); A('H', -0.54, -0.51, 0.89); A('H', -0.54, -0.51, -0.89); A('H', 1.77, 0.89, 0);
  return atoms;
}

const shapesOf = (colour = true): XShape[] => {
  const atoms = methanol(), spec = geomSpec(atoms, qmBonds(atoms, true), { style: 'wire' });
  return crystalShapes(spec, { ...spec.view, zoom: 1, colour });
};
const same = (a: XShape, b: XShape): boolean => JSON.stringify(a.points) === JSON.stringify(b.points);
const WHITE = elementColour('H').toLowerCase();

describe('the Lines style on the white page', () => {
  it('gives a hydrogen\'s half of a bond a dark edge, so it shows on white', () => {
    const lines = shapesOf().filter((s) => s.kind === 'polyline');
    const white = lines.filter((s) => s.stroke.toLowerCase() === WHITE);
    expect(white.length).toBe(4);
    for (const w of white) {
      const edge = lines.find((s) => s !== w && s.stroke.toLowerCase() !== WHITE && same(s, w));
      expect(edge, JSON.stringify(w.points)).toBeTruthy();
      expect(edge!.width).toBeGreaterThan(w.width);
      expect(edge!.depth).toBeLessThan(w.depth);
    }
  });

  it('draws one line for each half, and an edge only behind the white ones', () => {
    // (methanol has five bonds, so ten halves; four of them are a hydrogen's, and each of those gets one edge)
    const lines = shapesOf().filter((s) => s.kind === 'polyline');
    expect(lines.length).toBe(10 + 4);
    expect(lines.filter((s) => s.stroke.toLowerCase() === elementColour('C').toLowerCase()).length).toBe(4);
    expect(lines.filter((s) => s.stroke.toLowerCase() === elementColour('O').toLowerCase()).length).toBe(2);
  });

  it('draws nothing extra when the figure is not in color', () => {
    const lines = shapesOf(false).filter((s) => s.kind === 'polyline');
    expect(lines.length).toBe(10);
    expect(lines.every((s) => s.stroke === '#000000')).toBe(true);
  });

  it('gives an edge to any pale color, not only hydrogen\'s', () => {
    // (gold, platinum and zirconium are drawn nearly as pale as hydrogen; carbon, oxygen and nitrogen are not)
    const atoms = methanol().map((a, i) => ({ ...a, el: i < 2 ? 'Au' : a.el })) as QmAtom[];
    const spec = geomSpec(atoms, qmBonds(atoms, true), { style: 'wire' });
    const lines = crystalShapes(spec, { ...spec.view, zoom: 1 }).filter((s) => s.kind === 'polyline');
    const gold = lines.filter((s) => s.stroke.toLowerCase() === elementColour('Au').toLowerCase());
    expect(gold.length).toBeGreaterThan(0);
    for (const g of gold) expect(lines.some((s) => s !== g && same(s, g) && s.width > g.width)).toBe(true);
  });

  it('gives a lone hydrogen\'s ball an edge too', () => {
    const atoms = methanol(), spec = geomSpec(atoms, [], { style: 'wire' });
    const balls = crystalShapes(spec, { ...spec.view, zoom: 1 }).filter((s) => s.kind === 'ball');
    const white = balls.filter((s) => s.fill.toLowerCase() === WHITE);
    expect(white.length).toBe(4);
    for (const w of white) { expect(w.stroke.toLowerCase()).not.toBe(w.fill.toLowerCase()); expect(w.width).toBeGreaterThan(0); }
    const carbon = balls.find((s) => s.fill.toLowerCase() === elementColour('C').toLowerCase())!;
    expect(carbon.width).toBe(0);
  });
});

// main.ts starts the app when it is imported, so the two rules below are run from its source with
// what they use passed in, as tests/c-main-2591.test.ts does.
describe('a bond selected on its own, in the commands that take a whole structure', () => {
  const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
  /** The text of main.ts from `start` to the first `end` after it. */
  const part = (start: string, end = '\n}\n'): string => {
    const at = main.indexOf(start);
    expect(at, start).toBeGreaterThan(-1);
    return main.slice(at, main.indexOf(end, at) + end.length);
  };
  const run = <T>(src: string, name: string, deps: Record<string, unknown>): T => {
    const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
  };

  /** Two structures: atoms 1 and 2 joined by bond 11, and atoms 3 and 4 joined by bond 12. */
  const drawn = () => ({
    atoms: new Map([[1, {}], [2, {}], [3, {}], [4, {}]]),
    bonds: new Map([[11, { a1: 1, a2: 2 }], [12, { a1: 3, a2: 4 }]]),
    fragmentOf: (id: number) => new Set(id <= 2 ? [1, 2] : [3, 4]),
  });

  it('is the structure the commands act on, in place of the one drawn last', () => {
    const doc = drawn();
    // (nothing selected but the bond of the first structure, while the last atom drawn is in the second)
    const editor = { sel: { atoms: new Set<number>(), bonds: new Set([11]) }, lastEdited: 4 };
    const chosen = run<(withBonds?: boolean) => Set<number>[]>(part('function chosenStructures('), 'chosenStructures', { doc, editor });
    expect([...chosen(true)[0]]).toEqual([1, 2]);
    // (the commands that work atom by atom are unchanged: they get the structure drawn last)
    expect([...chosen()[0]]).toEqual([3, 4]);
  });

  it('is what the Analysis panel fills in for, where the lookups show their answer', () => {
    const doc = { ...drawn(), version: 3 };
    const editor = { sel: { atoms: new Set<number>(), bonds: new Set([11]), captions: new Set(), arrows: new Set(), shapes: new Set() }, lastEdited: 4 };
    const at = main.indexOf('  // Analyse the selected structures');
    const body = main.slice(at, main.indexOf('  const { frags, extras, more }', at));
    const roots = run<() => number[]>(`function analysisRoots() { let analysisHadSel = false, clearedAt = -1; ${body} return roots; }`, 'analysisRoots', {
      doc, editor, selectedSpecies: () => [], pickedWithFrames: () => ({ atoms: new Set<number>(), bonds: editor.sel.bonds }),
    });
    // (the bond's own structure, not the one drawn last)
    expect(roots()).toEqual([1, 2]);
  });

  it('lets Find CAS RN and Look Up on PubChem run, without letting every command run', () => {
    const doc = drawn();
    const editor = { sel: { atoms: new Set<number>(), bonds: new Set([11]), captions: new Set(), arrows: new Set(), shapes: new Set() }, lastEdited: null, hasSelection: () => true };
    const picked = run<{ structure: boolean; bondStructure: boolean }>(`${part('const picked: Picked = {', '\n};\n')}`, 'picked', { doc, editor, pickedCurved: () => false });
    expect(picked.bondStructure).toBe(true);
    expect(picked.structure).toBe(false);
  });
});
