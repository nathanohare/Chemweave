// @vitest-environment jsdom
//
// Lows left over from the π orbitals (coordinators #2186): what was set by hand on an orbital's lobes, their line after a
// new drawing style, the way a p orbital starts, Single Bonds once there is no π system, Hückel values out of range, and
// the pictures of an MO diagram made from the command line. No chemistry values.

import { afterEach, describe, expect, it, vi } from 'vitest';
import * as orbitals from '../src/chem/orbitals';
import { redrawPi, shows } from '../src/chem/pi-orbitals';
import { applyStyle } from '../src/drawing-styles';
import { addFigure } from '../src/cli/figures';
import { StylePanel } from '../src/ui/style-panel';
import type { Doc, Shape } from '../src/model';
import type { Selection } from '../src/editor/editor';
import { addPi, build, editorOn, pick, piParts, polyene, shapesOf } from './orbital-kit';

afterEach(() => { vi.restoreAllMocks(); });

const p = (doc: Doc, atom: number, spec: Partial<orbitals.OrbitalSpec> = {}): number[] =>
  doc.edit('Orbital', () => orbitals.putOrbital(doc, { kind: 'p', look: 'shaded', angle: 0, size: 12, face: true, ...spec }, doc.atoms.get(atom)!, atom));
const again = (doc: Doc, ids: number[], patch: Partial<orbitals.OrbitalSpec>): Shape[] => {
  const parts = shapesOf(doc, ids);
  return shapesOf(doc, doc.edit('Change Orbital', () => orbitals.redrawOrbital(doc, parts, { ...orbitals.readOrbital(parts)!.spec, ...patch })));
};
const part = (list: Shape[], k: number): Shape => list.find((s) => s.orb!.part === k)!;

describe('an orbital drawn anew with another setting', () => {
  it('keeps the outline set by hand on its lobes', () => {
    const { doc, atoms } = polyene(4), ids = p(doc, atoms[1]);
    doc.edit('Outline', () => { doc.updateShape(part(shapesOf(doc, ids), 1).id, { color: '#ff0000', lineWidth: 2 }); });
    const longer = again(doc, ids, { size: 20 });
    expect(part(longer, 1)).toMatchObject({ color: '#ff0000', lineWidth: 2 });
    expect(part(longer, 0).color).not.toBe('#ff0000');
    // (another kind of orbital has other lobes: only what all had goes on)
    const hybrid = again(doc, longer.map((s) => s.id), { kind: 'sp3' });
    expect(hybrid.some((s) => s.color === '#ff0000')).toBe(false);
  });
  it('is painted in new phases, and otherwise keeps a fill set by hand', () => {
    const { doc, atoms } = polyene(4), ids = p(doc, atoms[1]);
    doc.edit('Fill', () => { for (const id of ids) doc.updateShape(id, { fillColor: '#00ff00' }); });
    const longer = again(doc, ids, { size: 20 });
    expect(longer.map((s) => s.fillColor)).toEqual(['#00ff00', '#00ff00']);
    expect(again(doc, longer.map((s) => s.id), { look: 'colour' }).some((s) => s.fillColor === '#00ff00')).toBe(false);
  });
});

describe('a new drawing style', () => {
  it('gives the lobes its line width, but for one set by hand', () => {
    const { doc, atoms } = polyene(4), one = p(doc, atoms[0]);
    addPi(doc, atoms, { side: true });
    doc.edit('Outline', () => { doc.updateShape(one[0], { lineWidth: 3 }); });
    const next = { ...doc.style, lineWidth: 2 * doc.style.lineWidth };
    doc.edit('Style', () => applyStyle(doc, next, 'restyle'));
    const lines = () => new Set([...piParts(doc).filter(shows), doc.shapes.get(one[1])!].map((s) => s.lineWidth));
    expect([...lines()]).toEqual([orbitals.lobeLine(doc)]);
    expect(doc.shapes.get(one[0])!.lineWidth).toBe(3);
    // (it goes by the style again the next time too, as nobody set it by hand)
    doc.edit('Longer', () => redrawPi(doc, piParts(doc), { size: 20 }));
    doc.edit('Style', () => applyStyle(doc, { ...next, lineWidth: 0.5 }, 'restyle'));
    expect([...lines()]).toEqual([orbitals.lobeLine(doc)]);
  });
});

describe('the way a p orbital starts on a flat drawing', () => {
  // (degrees clockwise from up; along a bond it would be read as a σ orbital)
  const at = (points: [number, number][], bonds: [number, number, 1 | 2][], atom = 0) => {
    const { doc, atoms } = build(points.map(() => ({})), bonds);
    doc.edit('Place', () => points.forEach(([x, y], i) => doc.updateAtom(atoms[i], { x, y })));
    return orbitals.pageAngle(doc, atoms[atom]);
  };
  it('is level on a bond that runs up the page, and up it elsewhere', () => {
    expect(at([[0, 0], [0, 14]], [[0, 1, 2]])).toBe(90);
    expect(at([[0, 0], [14, 0]], [[0, 1, 2]])).toBe(0);
    expect(at([[0, 0], [12, 7]], [[0, 1, 2]])).toBe(0);
    // (a bond across the page too: neither way is clear)
    expect(at([[0, 0], [0, 14], [14, 0]], [[0, 1, 1], [0, 2, 1]])).toBe(0);
  });
  it('is up the page in a ring, as its π orbitals are', () => {
    expect(at([[0, 0], [0, 14], [12, 7]], [[0, 1, 1], [1, 2, 1], [2, 0, 1]])).toBe(0);
  });
});

describe('the Style panel of π orbitals', () => {
  const panel = (doc: Doc, ids: () => number[]) => {
    document.body.innerHTML = '<div id="s"></div><div id="b"></div>';
    const body = document.getElementById('b')!, sel = (): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set(ids()) }) as Selection;
    const at: StylePanel = new StylePanel(document.getElementById('s')!, body, doc, sel, () => at.refresh());
    at.pi = { restyle: (_ids, patch, settings) => { doc.edit('Change', () => redrawPi(doc, piParts(doc), patch, settings)); at.refresh(true); }, tilt: () => {}, mark: () => {} };
    at.orbital = { edit: () => {}, restyle: () => {} };
    at.refresh(true);
    const field = (label: string) => [...body.querySelectorAll<HTMLElement>('label, .style-row, .row')].find((r) => r.textContent!.trim().startsWith(label))?.querySelector<HTMLInputElement>('input, select');
    return { at, body, field };
  };
  it('lets Single Bonds be turned off once the atoms are no π system any more', () => {
    const { doc, atoms, bonds } = polyene(2);
    addPi(doc, atoms, { sigma: true });
    expect(doc.bonds.get(bonds[0])!.sigma).toBe(true);
    const parts = piParts(doc);
    // (an atom of the object is no longer in a system it can be calculated for)
    doc.edit('Triplet', () => doc.updateAtom(atoms[0], { radical: 'triplet' }));
    expect(redrawPi(doc, piParts(doc), {})).toBeNull();
    const { field } = panel(doc, () => parts.map((s) => s.id));
    const bondsBox = field('Bonds')!;
    bondsBox.value = 'all';
    bondsBox.dispatchEvent(new Event('change'));
    expect(piParts(doc).some((s) => s.orb!.pi!.sigma)).toBe(false);
    expect(doc.bonds.get(bonds[0])!.sigma).toBeUndefined();
  });
  it('says so when a Hückel value typed is out of range', () => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms);
    const { body, field, at } = panel(doc, () => piParts(doc).map((s) => s.id));
    if (!field('h')) { [...body.querySelectorAll<HTMLElement>('button, summary')].find((b) => b.textContent!.includes('Hückel Values'))!.click(); }
    const h = field('h')!;
    h.value = '15';
    h.dispatchEvent(new Event('change'));
    expect(piParts(doc).some((s) => s.orb!.pi!.h === 10)).toBe(true);
    expect(body.textContent).toContain('h can be from −10 to 10, so 15 was changed to 10.');
    // (until another value is typed)
    const next = field('h')!;
    next.value = '2';
    next.dispatchEvent(new Event('change'));
    at.refresh(true);
    expect(body.textContent).not.toContain('was changed to');
  });
});

describe('the rings round the atoms whose values are shown', () => {
  it('stay when the orbital is drawn anew and selected again', () => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms);
    const ed = editorOn(doc), marks = ed as unknown as { marked: { sel: unknown } | null };
    pick(ed, [], piParts(doc).map((s) => s.id));
    ed.markAtoms([atoms[0]]);
    const was = ed.sel;
    ed.sel = { ...was };
    ed.keepMarks(was);
    expect(marks.marked!.sel).toBe(ed.sel);
    // (something else selected: gone)
    pick(ed, atoms);
    ed.keepMarks(was);
    expect(marks.marked!.sel).not.toBe(ed.sel);
  });
});

describe('an MO diagram from the command line', () => {
  it('has pictures of the orbitals when asked for', async () => {
    const lobes = async (extra: Record<string, unknown>) => { const { doc } = build([], []); await addFigure(doc, 'mo', { atoms: ['N', 'N'], ...extra }); return [...doc.shapes.values()].find((s) => s.plate)!.plate!.mo!; };
    expect((await lobes({})).pictures).toBeUndefined();
    expect(await lobes({ pictures: true, picture_phases: 'color', picture_shading: 'glossy' })).toMatchObject({ pictures: true, pictureLook: 'colour', pictureStyle: '3d' });
    await expect(lobes({ atoms: undefined, molecule: 'H2O', pictures: true })).rejects.toThrow(/not for a ready-made molecule/);
  });
});
