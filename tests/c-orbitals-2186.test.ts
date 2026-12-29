// @vitest-environment jsdom
//
// Lows left over from the π orbitals (coordinators #2186): what was set by hand on an orbital's lobes, their line after a
// new drawing style, the way a p orbital starts, Single Bonds once there is no π system, Hückel values out of range, and
// the pictures of an MO diagram made from the command line. No chemistry values.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import * as orbitals from '../src/chem/orbitals';
import * as pi from '../src/chem/pi-orbitals';
import { redrawPi, shows } from '../src/chem/pi-orbitals';
import { ORBITAL_LOBE } from '../src/design/geo';
import { applyStyle } from '../src/drawing-styles';
import { addFigure } from '../src/cli/figures';
import { aoKind, moCounts, type MoLevel } from '../src/design/mo';
import { StylePanel } from '../src/ui/style-panel';
import type { Doc, Shape } from '../src/model';
import type { Selection } from '../src/editor/editor';
import { addPi, build, editorOn, pick, piParts, polyene, shapesOf, turn } from './orbital-kit';

const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');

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

describe('a lobe made bold', () => {
  it('stays so, with its color, when another setting is changed', () => {
    const { doc, atoms } = polyene(4), ids = p(doc, atoms[1], { kind: 's' });
    // (as the Style panel's Bold box does)
    doc.edit('Bold', () => doc.updateShape(ids[0], { bold: true, lineWidth: undefined, color: '#ff0000' }));
    expect(again(doc, ids, { size: 20 })[0]).toMatchObject({ bold: true, color: '#ff0000' });
  });
  it('keeps a gradient of 0° set by hand', () => {
    const { doc, atoms } = polyene(4), ids = p(doc, atoms[1], { kind: 's' });
    doc.edit('Fill', () => doc.updateShape(ids[0], { fill: 'gradient', gradAngle: 0 }));
    expect(again(doc, ids, { size: 20 })[0].gradAngle).toBe(0);
  });
});

describe('a p orbital with an angle typed for it', () => {
  it('keeps it on a tilted molecule, also where it is the usual one', () => {
    const { doc, atoms } = polyene(4), at = main.indexOf('function orbitalSpec('), js = ts.transpileModule(main.slice(at, main.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const spec = (angle: string, tilted: boolean): orbitals.OrbitalSpec => new Function('d', `const { doc, ORBITAL_KINDS, ORBITAL_LOOKS, readAngle, lobeStyle, orbitalAngle, orbitalSize, phaseColours, inPerspective } = d; ${js}; return orbitalSpec(d.v, d.atom);`)({ ...orbitals, doc, orbitalAngle: () => 90, orbitalSize: () => 1, phaseColours: () => ({}), inPerspective: () => tilted, v: { kind: 'p', angle }, atom: doc.atoms.get(atoms[1]) });
    expect(spec('90', false).fixed).toBeUndefined();
    expect(spec('90', true).fixed).toBe(true);
    expect(spec('auto', true).fixed).toBeUndefined();
  });
});

describe('an orbital that keeps no look of its own', () => {
  it('from before lobes had a line width is painted anew', () => {
    const { doc, atoms } = polyene(4), ids = p(doc, atoms[1], { look: 'colour' });
    doc.edit('Old', () => { for (const id of ids) doc.updateShape(id, { lineWidth: undefined, transparency: 0.35, color: '#3b6fb6' }); });
    const now = again(doc, ids, { look: 'outline' });
    expect(now.some((s) => s.transparency || s.color === '#3b6fb6')).toBe(false);
  });
  it('made another kind has its two phases', () => {
    const { doc, atoms } = polyene(4), ids = p(doc, atoms[1], { kind: 's' });
    doc.edit('Fill', () => doc.updateShape(ids[0], { fillColor: '#00ff00', color: '#0000ff' }));
    const now = again(doc, ids, { kind: 'p' });
    expect(now.map((s) => s.fillColor)).not.toContain('#00ff00');
    expect(now.map((s) => s.color)).toEqual(['#0000ff', '#0000ff']);
  });
});

describe('a new drawing style', () => {
  it('gives the lobes of an MO diagram’s pictures its line width too', async () => {
    const { doc } = build([], []);
    await addFigure(doc, 'mo', { atoms: ['N', 'N'], pictures: true });
    const lines = () => new Set([...doc.shapes.values()].filter((s) => s.geo === ORBITAL_LOBE).map((s) => s.lineWidth));
    expect([...lines()]).toEqual([orbitals.lobeLine(doc)]);
    doc.edit('Style', () => applyStyle(doc, { ...doc.style, lineWidth: 2 * doc.style.lineWidth }, 'restyle'));
    expect([...lines()]).toEqual([orbitals.lobeLine(doc)]);
  });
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
  // (degrees clockwise from up; along a bond it would be read as a σ orbital, and those of one π system are parallel)
  const angles = (points: [number, number][], bonds: [number, number, 1 | 2][]) => {
    const { doc, atoms } = build(points.map(() => ({})), bonds);
    doc.edit('Place', () => points.forEach(([x, y], i) => doc.updateAtom(atoms[i], { x, y })));
    return { doc, atoms, all: atoms.map((a) => ((pi.pageAngle(doc, a) % 180) + 180) % 180) };
  };
  it('is level on a double bond that runs up the page, and up it elsewhere', () => {
    expect(angles([[0, 0], [0, 14]], [[0, 1, 2]]).all).toEqual([90, 90]);
    expect(angles([[0, 0], [14, 0]], [[0, 1, 2]]).all).toEqual([0, 0]);
    expect(angles([[0, 0], [12, 7]], [[0, 1, 2]]).all).toEqual([0, 0]);
    expect(angles([[0, 0], [0, 14]], [[0, 1, 1]]).all).toEqual([0, 0]);
  });
  it('is the same for every atom of one π system', () => {
    // an s-cis and an s-trans diene whose middle bond is upright, and a ring with an upright bond to a vinyl group
    const cis = angles([[12, 0], [0, 7], [0, 21], [12, 28]], [[0, 1, 2], [1, 2, 1], [2, 3, 2]]).all, trans = angles([[-12, 0], [0, 7], [0, 21], [12, 28]], [[0, 1, 2], [1, 2, 1], [2, 3, 2]]).all;
    for (const all of [cis, trans]) expect(new Set(all).size).toBe(1);
    const ring = Array.from({ length: 6 }, (_, i): [number, number] => [14 * Math.sin(i * Math.PI / 3), -14 * Math.cos(i * Math.PI / 3)]);
    expect(new Set(angles([...ring, [0, -28], [12, -35]], [[0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 0, 1], [0, 6, 1], [6, 7, 2]]).all)).toEqual(new Set([0]));
  });
  it('is that again once a tilted molecule is flat', () => {
    const { doc, atoms } = angles([[0, 0], [0, 14]], [[0, 1, 2]]);
    const ids = p(doc, atoms[0], { angle: 90 });
    turn(doc, [0, 1, 0], 50);
    doc.edit('Flat', () => { for (const id of atoms) doc.updateAtom(id, { depth: undefined }); });
    expect(orbitals.readOrbital(shapesOf(doc, ids))!.spec.angle % 180).toBeCloseTo(90, 3);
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
    // (not turned on for it, with another system's: its double bond would be hidden)
    expect(doc.edit('Change', () => redrawPi(doc, piParts(doc), { sigma: true }))).toBeNull();
    expect(piParts(doc).some((s) => s.orb!.pi!.sigma)).toBe(false);
  });
  it('keeps a fill set by hand in another shading, as a single orbital does', () => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms);
    const green = () => piParts(doc).some((s) => s.fillColor === '#00ff00');
    doc.edit('Fill', () => { for (const s of piParts(doc)) doc.updateShape(s.id, { fillColor: '#00ff00' }); });
    doc.edit('Size', () => redrawPi(doc, piParts(doc), { size: 20 }));
    expect(green()).toBe(true);
    doc.edit('Shading', () => redrawPi(doc, piParts(doc), { style: 'matte' }));
    expect(green()).toBe(true);
    const one = polyene(4), ids = p(one.doc, one.atoms[1]);
    one.doc.edit('Fill', () => { for (const id of ids) one.doc.updateShape(id, { fillColor: '#00ff00' }); });
    expect(again(one.doc, ids, { style: 'matte' }).map((s) => s.fillColor)).toEqual(['#00ff00', '#00ff00']);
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
  it('has no picture for a d orbital or one of ligands named by symmetry, and says so', async () => {
    expect(['1s', '2p_{x}', 'sp^{3}', 'H', '3d', '3d_{z^{2}}', 'd_{xy}', 'a_{1g}', '2e', 'B_{2u}, B_{3u}', 'E', 'π', 'HOMO'].map(aoKind)).toEqual(['s', 'p', 'sp3', 's', null, null, null, null, null, null, null, null, null]);
    // (the bond order counts such levels all the same)
    const filled = (label: string, column: MoLevel['column'], e: number, electrons: number, from?: string): MoLevel => ({ label, column, e, n: 1, electrons, ...(from ? { from } : {}) });
    const levels = [filled('3d', 'left', 0, 0), filled('a_{1g}', 'right', -2, 2), filled('σ', 'middle', -3, 2, '3d, a_{1g}'), filled('σ*', 'middle', 1, 0, '3d, a_{1g}')];
    expect(moCounts(levels)).toMatchObject({ bondOrder: 1, moElectrons: 2 });
    const { doc } = build([], []), level = (label: string, column: string, e: number, from?: string) => ({ label, column, e, electrons: 0, ...(from ? { from } : {}) });
    const got = await addFigure(doc, 'mo', { pictures: true, levels: [level('3d', 'left', 0.5), level('2p', 'right', 0.4), level('σ', 'middle', 0.2, '3d, 2p')] });
    expect(JSON.stringify(got)).toContain('no picture of 3d, or of a molecular orbital made from it: only s, p and hybrid orbitals have one');
    // (the 2p orbital's two lobes alone)
    expect([...doc.shapes.values()].filter((s) => s.geo === ORBITAL_LOBE)).toHaveLength(2);
  });
});
