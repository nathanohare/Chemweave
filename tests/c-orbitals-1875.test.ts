// @vitest-environment jsdom
//
// Leftovers of the outside review of the orbitals (Chemweave #1875): Bold on an s orbital,
// the settings of a surface drawn as lobes, what a new drawing style takes for an MO diagram's picture, and p orbitals on
// cumulated double bonds. No chemistry values.

import { describe, expect, it } from 'vitest';
import * as orbitals from '../src/chem/orbitals';
import * as pi from '../src/chem/pi-orbitals';
import { ORBITAL_LOBE } from '../src/design/geo';
import { applyStyle } from '../src/drawing-styles';
import { addFigure } from '../src/cli/figures';
import { StylePanel } from '../src/ui/style-panel';
import type { Doc } from '../src/model';
import type { Selection } from '../src/editor/editor';
import { addPi, build, piParts, polyene, shapesOf } from './orbital-kit';

const panel = (doc: Doc, ids: () => number[]) => {
  document.body.innerHTML = '<div id="s"></div><div id="b"></div>';
  const body = document.getElementById('b')!;
  const sel = (): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set(ids()) }) as Selection;
  const at: StylePanel = new StylePanel(document.getElementById('s')!, body, doc, sel, () => at.refresh());
  at.pi = { restyle: () => {}, tilt: () => {}, mark: () => {} };
  at.orbital = { edit: () => {}, restyle: () => {} };
  at.refresh(true);
  return { at, body };
};

describe('an orbital drawn anew', () => {
  it('keeps Bold on an s orbital', () => {
    const { doc, atoms } = polyene(4);
    const ids = doc.edit('Orbital', () => orbitals.putOrbital(doc, { kind: 's', look: 'shaded', angle: 0, size: 12, face: true }, doc.atoms.get(atoms[1])!, atoms[1]));
    // (as Bold in the Style panel sets it)
    doc.edit('Bold', () => doc.updateShape(ids[0], { bold: true, lineWidth: undefined }));
    const parts = shapesOf(doc, ids);
    const now = shapesOf(doc, doc.edit('Larger', () => orbitals.redrawOrbital(doc, parts, { ...orbitals.readOrbital(parts)!.spec, size: 20 })));
    expect(now[0].bold).toBe(true);
  });
  it('keeps what else was set by hand after Bold is turned on and off again', () => {
    const { doc, atoms } = polyene(4);
    let ids = doc.edit('Orbital', () => orbitals.putOrbital(doc, { kind: 's', look: 'shaded', angle: 0, size: 12, face: true }, doc.atoms.get(atoms[1])!, atoms[1]));
    const { at, body } = panel(doc, () => ids), bold = () => [...body.querySelectorAll('label')].find((l) => l.textContent!.trim() === 'Bold')!.querySelector('input')!;
    const larger = (size: number) => { const parts = shapesOf(doc, ids); ids = doc.edit('Size', () => orbitals.redrawOrbital(doc, parts, { ...orbitals.readOrbital(parts)!.spec, size })); at.refresh(true); return doc.shapes.get(ids[0])!; };
    doc.edit('Fill', () => doc.updateShape(ids[0], { fillColor: '#00ff00', color: '#ff0000' }));
    at.refresh(true);
    bold().click();
    expect(larger(20)).toMatchObject({ bold: true, fillColor: '#00ff00', color: '#ff0000' });
    bold().click();
    expect(larger(24)).toMatchObject({ fillColor: '#00ff00', color: '#ff0000', lineWidth: orbitals.lobeLine(doc) });
    expect(doc.shapes.get(ids[0])!.bold).toBeFalsy();
  });
  it('of an older file keeps only Bold', () => {
    const { doc, atoms } = polyene(4);
    const ids = doc.edit('Orbital', () => orbitals.putOrbital(doc, { kind: 's', look: 'colour', angle: 0, size: 12, face: true }, doc.atoms.get(atoms[1])!, atoms[1])), color = doc.shapes.get(ids[0])!.color;
    doc.edit('Old', () => doc.updateShape(ids[0], { bold: true, lineWidth: undefined, color: '#123456' }));
    const parts = shapesOf(doc, ids);
    expect(shapesOf(doc, doc.edit('Larger', () => orbitals.redrawOrbital(doc, parts, { ...orbitals.readOrbital(parts)!.spec, size: 20 })))[0]).toMatchObject({ bold: true, color });
  });
});

describe('a new drawing style', () => {
  it('leaves a lobe of its own that lies over an MO diagram', async () => {
    const { doc } = build([], []);
    await addFigure(doc, 'mo', { atoms: ['N', 'N'], pictures: true });
    const mo = [...doc.shapes.values()].find((s) => s.plate?.kind === 'mo')!, x = (mo.x1 + mo.x2) / 2, y = (mo.y1 + mo.y2) / 2, width = doc.style.lineWidth;
    const own = doc.edit('Shape', () => doc.addShape({ kind: 'geo', geo: ORBITAL_LOBE, x1: x - 5, y1: y - 5, x2: x + 5, y2: y + 5, filled: false, color: '#000000', lineWidth: width }).id);
    doc.edit('Style', () => applyStyle(doc, { ...doc.style, lineWidth: 2 * width }, 'restyle'));
    expect(doc.shapes.get(own)!.lineWidth).not.toBe(orbitals.lobeLine(doc));
    expect(new Set([...doc.shapes.values()].filter((s) => s.geo === ORBITAL_LOBE && s.id !== own).map((s) => s.lineWidth))).toEqual(new Set([orbitals.lobeLine(doc)]));
  });
});

describe('a p orbital on cumulated double bonds', () => {
  it('starts at right angles to them where they run up the page', () => {
    const way = (points: [number, number][]) => {
      const { doc, atoms } = build(points.map(() => ({})), [[0, 1, 2], [1, 2, 2]]);
      doc.edit('Place', () => points.forEach(([x, y], i) => doc.updateAtom(atoms[i], { x, y })));
      return atoms.map((a) => ((pi.pageAngle(doc, a) % 180) + 180) % 180);
    };
    expect(way([[0, 0], [0, 14], [0, 28]])).toEqual([90, 90, 90]);
    expect(way([[0, 0], [14, 0], [28, 0]])).toEqual([0, 0, 0]);
  });
  it('are all parallel where those are part of a larger system', () => {
    // (vinylallene, its allene up the page and its vinyl group level, and a ring with an isocyanate's C=C=C on it, in both Kekulé forms)
    const all = (points: [number, number][], bonds: [number, number, 1 | 2][]) => {
      const { doc, atoms } = build(points.map(() => ({})), bonds);
      doc.edit('Place', () => points.forEach(([x, y], i) => doc.updateAtom(atoms[i], { x, y })));
      return new Set(atoms.map((a) => pi.pageAngle(doc, a))).size;
    };
    expect(all([[0, 0], [0, 14], [0, 28], [12, 35], [26, 35]], [[0, 1, 2], [1, 2, 2], [2, 3, 1], [3, 4, 2]])).toBe(1);
    const ring = Array.from({ length: 6 }, (_, i): [number, number] => [14 * Math.sin(i * Math.PI / 3), -14 * Math.cos(i * Math.PI / 3)]);
    for (const k of [0, 1]) expect(all([...ring, [0, -28], [0, -42], [0, -56]], [...ring.map((_, i): [number, number, 1 | 2] => [i, (i + 1) % 6, i % 2 === k ? 2 : 1]), [0, 6, 1], [6, 7, 2], [7, 8, 2]])).toBe(1);
  });
});

describe('the Style panel of a surface that is drawn as lobes', () => {
  it('has the outline’s settings, not a surface’s transparency', () => {
    const { doc, atoms } = polyene(4);
    // (too small for its surface to be worked out)
    addPi(doc, atoms, { side: true, style: 'mo', size: 0.02 });
    expect(piParts(doc).some(pi.isSheet)).toBe(false);
    const ids = piParts(doc).map((s) => s.id), { body } = panel(doc, () => ids);
    expect(body.textContent).toContain('Outline and Transparency');
  });
});
