// @vitest-environment jsdom
//
// Three bugs found by a review of merged pull requests.
import { describe, expect, it } from 'vitest';
import { flippedContents, shownFigure } from '../src/document/shown-figure';
import { newDocument, type DocObject } from '../src/document/document';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { Doc, type Shape } from '../src/model';
import { chemPieces } from '../src/sheet/cell-text';
import { formulaWithCharge, isotopeValue } from '../src/sheet/isotopes';

describe('an ion typed with its charge and no space, as its cell shows it', () => {
  // Isotope masses: 40Ca 39.9625909, 32S 31.9720712, 16O 15.9949146, 56Fe 55.9349363 (AME2020: Wang et al., Chin. Phys. C 2021, 45, 030003, doi 10.1088/1674-1137/abddaf); electron 0.000548580 (CODATA 2018)
  const e = 0.00054858;
  it('the m/z is of one Ca2+ or SO42-, not of two calciums or 42 oxygens', () => {
    const mz = (formula: string) => isotopeValue('ISOMZ', { formula }, '[M]+', 0);
    expect(mz('Ca2+')).toBeCloseTo((39.9625909 - 2 * e) / 2, 3);
    expect(mz('Ca 2+')).toBeCloseTo((39.9625909 - 2 * e) / 2, 3);
    for (const minus of ['-', '−']) expect(mz(`SO42${minus}`)).toBeCloseTo((31.9720712 + 4 * 15.9949146 + 2 * e) / 2, 3);
  });
  it('halide complexes and oxo cations too', () => {
    // no source needed: tetrachlorocuprate is CuCl4 2−, hexachloroplatinate PtCl6 2−, diphosphate P2O7 4−, uranyl UO2 2+, mercury(I) Hg2 2+
    for (const [text, el, n, q] of [['CuCl42-', 'Cl', 4, -2], ['PtCl62-', 'Cl', 6, -2], ['P2O74-', 'O', 7, -4], ['UO22+', 'O', 2, 2], ['Hg22+', 'Hg', 2, 2]] as const) {
      const f = formulaWithCharge(text)!;
      expect([f.counts.get(el), f.charge], text).toEqual([n, q]);
      expect(chemPieces(text).at(-1), text).toEqual({ text: text.slice(-2), pos: 'sup' });
    }
  });
  it('a count before the sign stays a count', () => {
    // no source needed: ammonium is NH4+, nitrate NO3−, caffeine with a proton C8H11N4O2+, pervanadyl VO2+; FORMULA writes two silvers with one charge as Ag2+
    for (const [text, el, n, q] of [['NH4+', 'H', 4, 1], ['NO3-', 'O', 3, -1], ['C8H11N4O2+', 'O', 2, 1], ['VO2+', 'O', 2, 1], ['Ag2+', 'Ag', 2, 1]] as const) {
      const f = formulaWithCharge(text)!;
      expect([f.counts.get(el), f.charge], text).toEqual([n, q]);
    }
  });
});

describe('a structure over the title of a table that is left as the file has it', () => {
  const table = (y: number, title?: string): Omit<Shape, 'id'> => ({ kind: 'table', x1: 0, y1: y, x2: 120, y2: y + 60, table: { cols: [60, 60], head: 1, lines: 'acs', rows: [[{ runs: [{ text: 'entry' }] }, { runs: [{ text: 'yield' }] }], [{ runs: [{ text: '1' }] }, { runs: [{ text: '90%' }] }]], ...(title ? { title: [{ text: title }] } : {}) } } as Omit<Shape, 'id'>);
  it('saves with two more tables in the drawing', () => {
    const d = new Doc();
    d.edit('Draw', () => { d.addShape(table(0, 'Table 1. Example yields')); const a = d.addAtom(20, 5), b = d.addAtom(32, 5); d.addBond(a.id, b.id); });
    const again = readCdxml(writeCdxml(d)).doc;
    again.edit('Insert Table', () => { again.addShape(table(200)); again.addShape(table(400)); });
    const saved = readCdxml(writeCdxml(again)).doc;
    expect([...saved.shapes.values()].filter((s) => s.kind === 'table')).toHaveLength(3);
    expect(saved.atoms.size).toBe(2);
  });
});

describe('a document figure flipped one way, with R and S labels from its file', () => {
  // (a mirror image has the other of R and S, and the same E, Z, r and s: IUPAC 2013, P-91)
  const figure = (text: string, manual = false, display: 'wedge' | 'solid' = 'wedge') => {
    const d = new Doc();
    d.edit('Draw', () => { const c = d.addAtom(0, 0), b = d.addAtom(12, -7); d.updateBond(d.addBond(c.id, b.id).id, { display }); d.updateAtom(c.id, { showStereo: true, stereoLabel: { text, dx: 0, dy: 5, size: 5, fromFile: true, ...(manual ? { manual: true } : {}) } }); });
    return { kind: 'drawing', contents: d.contents() } as Extract<DocObject, { kind: 'drawing' }>;
  };
  const style = newDocument().drawingStyle;
  const label = (o: Extract<DocObject, { kind: 'drawing' }>) => [...shownFigure(o, style).atoms.values()].map((a) => a.stereoLabel?.text).find(Boolean);
  it('shows the mirror image\'s label', () => {
    for (const [is, was] of [['(S)', '(R)'], ['R', 'S'], ['(2S,3R)', '(2R,3S)'], ['(Sp)', '(Rp)'], ['(1R,1′R)', '(1S,1′S)'], ['(Sa)', '(Ra)'], ['(P)', '(M)']]) for (const flip of [{ flipH: true }, { flipV: true }]) expect(label({ ...figure(was), ...flip }), was).toBe(is);
    expect(flippedContents({ ...figure('(R)'), flipH: true }, style)!.atoms.map((a) => a.stereoLabel?.text)).toContain('(S)');
  });
  it('keeps the label of a half turn, one the mirror doesn\'t change and one typed by hand', () => {
    expect(label({ ...figure('(R)'), flipH: true, flipV: true })).toBe('(R)');
    for (const same of ['(r)', '(Z)', '(R*)']) expect(label({ ...figure(same), flipH: true })).toBe(same);
    expect(label({ ...figure('(R)', true), flipH: true })).toBe('(R)');
    // (with no wedge nothing shows a configuration to turn over)
    expect(label({ ...figure('(R)', false, 'solid'), flipH: true })).toBe('(R)');
    const o = { ...figure('(R)'), flipH: true };
    label(o);
    expect(o.contents.atoms.map((a) => a.stereoLabel?.text)).toContain('(R)');
  });
});
