// @vitest-environment jsdom
//
// Leftovers of the outside review of the orbitals (Chemweave #1875): Bold on an s orbital, a π system's fill in another shading,
// the settings of a surface drawn as lobes, what a new drawing style takes for an MO diagram's picture, and p orbitals on
// cumulated double bonds. No chemistry values.

import { describe, expect, it } from 'vitest';
import * as orbitals from '../src/chem/orbitals';
import * as pi from '../src/chem/pi-orbitals';
import { ORBITAL_LOBE } from '../src/design/geo';
import { applyStyle } from '../src/drawing-styles';
import { addFigure } from '../src/cli/figures';
import { StylePanel } from '../src/ui/style-panel';
import type { Selection } from '../src/editor/editor';
import { addPi, build, piParts, polyene, shapesOf } from './orbital-kit';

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
  it('of a π system is painted anew in another shading, and keeps a fill set by hand otherwise', () => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms, { side: true, look: 'colour', style: 'glossy' });
    doc.edit('Fill', () => { for (const s of piParts(doc).filter(pi.shows)) doc.updateShape(s.id, { fillColor: '#00ff00', fill: undefined }); });
    const green = () => piParts(doc).filter(pi.shows).some((s) => s.fillColor === '#00ff00');
    doc.edit('Longer', () => pi.redrawPi(doc, piParts(doc), { size: 20 }));
    expect(green()).toBe(true);
    doc.edit('Shading', () => pi.redrawPi(doc, piParts(doc), { style: 'line' }));
    expect(green()).toBe(false);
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
});

describe('the Style panel of a surface that is drawn as lobes', () => {
  it('has the outline’s settings, not a surface’s transparency', () => {
    const { doc, atoms } = polyene(4);
    // (too small for its surface to be worked out)
    addPi(doc, atoms, { side: true, style: 'mo', size: 0.02 });
    expect(piParts(doc).some(pi.isSheet)).toBe(false);
    document.body.innerHTML = '<div id="s"></div><div id="b"></div>';
    const body = document.getElementById('b')!, ids = piParts(doc).map((s) => s.id);
    const sel = (): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set(ids) }) as Selection;
    const at: StylePanel = new StylePanel(document.getElementById('s')!, body, doc, sel, () => at.refresh());
    at.pi = { restyle: () => {}, tilt: () => {}, mark: () => {} };
    at.orbital = { edit: () => {}, restyle: () => {} };
    at.refresh(true);
    expect(body.textContent).toContain('Outline and Transparency');
  });
});
