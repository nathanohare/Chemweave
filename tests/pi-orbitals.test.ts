// @vitest-environment jsdom
//
// The orbitals of a π system as one object: which atoms and electrons are in the system, what the object
// remembers, and what happens to it as the structure under it is turned, changed, copied or resized.

import { describe, expect, it } from 'vitest';
import { NO_PI, piSystems, solvePi } from '../src/chem/pi-system';
import { lobeLine } from '../src/chem/orbitals';
import { coefficients, readPi, redrawPi, shows, solutionOf, twistOf } from '../src/chem/pi-orbitals';
import { shapeAxis } from '../src/chem/pins';
import { MAX_PI_ATOMS } from '../src/chem/huckel';
import { copiedDrawing } from '../src/io/extract-drawing';
import { insertDrawing } from '../src/io/clipboard';
import type { Doc, Shape } from '../src/model';
import { StylePanel } from '../src/ui/style-panel';
import { frontier, levelHeights, levelName, levelTitle } from '../src/ui/pi-levels';
import { addPi, build, drawnOrder, editorOn, pick, piParts, polyene, shapesOf, sixRing, snapshot, systemOf, turn, type Site } from './orbital-kit';

const electrons = (doc: Doc, ids: number[]) => { const s = systemOf(doc, ids); return ids.map((id) => s.atoms.find((a) => a.id === id)?.electrons ?? null); };
const objectOf = (doc: Doc) => readPi(piParts(doc))!;
const redraw = (doc: Doc, ...rest: [Parameters<typeof redrawPi>[2]?, Parameters<typeof redrawPi>[3]?]) => doc.edit('Change', () => redrawPi(doc, piParts(doc), ...rest));
const lobes = (doc: Doc) => piParts(doc).filter(shows);
/** The coefficients on these atoms, as the object has them. */
const onAtoms = (doc: Doc, ids: number[]) => { const o = objectOf(doc); return ids.map((id) => o.c[o.atoms.indexOf(id)]); };

// How many electrons an atom gives (one from each end of a double bond, two from a lone pair beside one,
// none from a cation): the textbook counts, e.g. Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., ch. 7.
describe('the electrons each atom gives', () => {
  it('pyridine: one from each atom, N too; pyrrole: two from N', () => {
    const py = sixRing([{ z: 7 }, {}, {}, {}, {}, {}]);
    expect(electrons(py.doc, py.atoms)).toEqual([1, 1, 1, 1, 1, 1]);
    const pyrrole = build([{ z: 7 }, {}, {}, {}, {}], [[0, 1, 1], [1, 2, 2], [2, 3, 1], [3, 4, 2], [4, 0, 1]], 5);
    expect(electrons(pyrrole.doc, pyrrole.atoms)).toEqual([2, 1, 1, 1, 1]);
  });

  it('allyl cation, radical and anion: 2, 3 and 4 electrons', () => {
    const allyl = (end: Site) => { const { doc, atoms } = build([{}, {}, end], [[0, 1, 2], [1, 2, 1]]); return electrons(doc, atoms); };
    expect(allyl({ charge: 1 })).toEqual([1, 1, 0]);
    expect(allyl({ radical: 'doublet' })).toEqual([1, 1, 1]);
    expect(allyl({ charge: -1 })).toEqual([1, 1, 2]);
  });

  it('an amide: four on O, C and N, and none on the methyl', () => {
    const { doc, atoms } = build([{}, {}, { z: 8 }, { z: 7 }], [[0, 1, 1], [1, 2, 2], [1, 3, 1]]);
    expect(electrons(doc, atoms)).toEqual([null, 1, 1, 2]);
  });

  it('a vinyl sulfoxide drawn S⁺–O⁻ has the same π system as one drawn S=O: the vinyl group’s', () => {
    for (const s of [[{ z: 16, charge: 1 }, { z: 8, charge: -1 }, 1], [{ z: 16 }, { z: 8 }, 2]] as const) {
      const { doc, atoms } = build([{}, {}, s[0], s[1], {}], [[0, 1, 2], [1, 2, 1], [2, 3, s[2]], [2, 4, 1]]);
      const got = piSystems(doc, atoms);
      expect(typeof got === 'string' ? got : got.map((x) => x.atoms.map((a) => a.id).sort((a, b) => a - b))).toEqual([atoms.slice(0, 2)]);
    }
  });

  it('a sulfone’s S=O bonds are no part of a π system, and the vinyl group beside them is', () => {
    const { doc, atoms } = build([{}, {}, { z: 16 }, { z: 8 }, { z: 8 }, {}], [[0, 1, 2], [1, 2, 1], [2, 3, 2], [2, 4, 2], [2, 5, 1]]);
    const got = piSystems(doc, atoms);
    expect(typeof got).toBe('object');
    expect((got as { atoms: { id: number }[] }[]).map((s) => s.atoms.map((a) => a.id).sort())).toEqual([[atoms[0], atoms[1]].sort()]);
  });

  it('an allene and a saturated chain are refused in words', () => {
    const allene = build([{}, {}, {}], [[0, 1, 2], [1, 2, 2]]);
    expect(piSystems(allene.doc, allene.atoms)).toBe('cumulated');
    const propane = build([{}, {}, {}], [[0, 1, 1], [1, 2, 1]]);
    expect(piSystems(propane.doc, propane.atoms)).toBe('none');
    expect(NO_PI.cumulated).toContain('two double bonds');
  });

  it('one atom stands for its whole system; some atoms with `only`, for just those', () => {
    const { doc, atoms } = polyene(6);
    expect(systemOf(doc, [atoms[2]]).atoms.length).toBe(6);
    expect(systemOf(doc, atoms.slice(0, 4), true).atoms.length).toBe(4);
  });

  it('a chain longer than the limit is refused', () => {
    const { doc, atoms } = polyene(MAX_PI_ATOMS + 2);
    expect(piSystems(doc, atoms)).toBe('large');
  });
});

describe('the object', () => {
  it('is one group: two parts on each atom, sized and signed by the coefficients', () => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms, { level: 1, look: 'colour', size: 14 });
    const parts = piParts(doc), o = objectOf(doc);
    expect(parts.length).toBe(8);
    expect(new Set(parts.map((s) => s.grp)).size).toBe(1);
    expect(new Set(parts.map((s) => s.orb!.id)).size).toBe(1);
    expect([...o.atoms].sort()).toEqual([...atoms].sort());
    expect(o.look).toMatchObject({ level: 1, look: 'colour' });
    expect(o.look.size).toBeCloseTo(14, 1);
    // butadiene's HOMO: 0.602, 0.372, −0.372, −0.602 (https://en.wikipedia.org/wiki/H%C3%BCckel_method)
    const c = onAtoms(doc, atoms), s = Math.sign(c[0]);
    [0.6015, 0.3717, -0.3717, -0.6015].forEach((v, i) => expect(c[i] * s).toBeCloseTo(v, 3));
  });

  it('an atom at a node has its two parts, with nothing to see, and is still one of the object’s atoms', () => {
    const { doc, atoms } = build([{}, {}, { charge: 1 }], [[0, 1, 2], [1, 2, 1]]);
    addPi(doc, atoms, { level: 1 });
    const mid = piParts(doc).filter((s) => s.pin!.ref[0] === atoms[1]);
    expect(mid.length).toBe(2);
    expect(mid.some(shows)).toBe(false);
    redraw(doc, { level: 0 });
    expect(piParts(doc).filter((s) => s.pin!.ref[0] === atoms[1]).every(shows)).toBe(true);
  });

  it('an outline or fill given to every part at once doesn’t show the parts at a node', () => {
    const { doc, atoms } = build([{}, {}, { charge: 1 }], [[0, 1, 2], [1, 2, 1]]);
    addPi(doc, atoms, { level: 1 });
    doc.edit('Outline', () => { for (const s of piParts(doc)) doc.updateShape(s.id, { lineWidth: 2, filled: true, fillColor: '#ff0000' }); });
    expect(lobes(doc).length).toBe(4);
    expect(lobes(doc).every((s) => s.lineWidth === 2 && s.fillColor === '#ff0000')).toBe(true);
    doc.undo();
    expect(lobes(doc).every((s) => s.lineWidth === lobeLine(doc))).toBe(true);
  });

  it('every level can be shown in turn, each undone in one step', () => {
    const { doc, atoms } = sixRing([{ z: 7 }, {}, {}, {}, {}, {}]);
    addPi(doc, atoms, { level: 0 });
    for (let level = -1; level < 6; level++) {
      const was = snapshot(doc);
      redraw(doc, { level });
      const o = objectOf(doc), sol = solutionOf(doc, o)!;
      expect(o.look.level).toBe(level);
      coefficients(sol, level).forEach((v, i) => expect(Math.abs(o.c[i])).toBeCloseTo(Math.abs(v), 3));
      if (level > 0) { doc.undo(); expect(snapshot(doc)).toBe(was); doc.redo(); }
    }
  });

  it('settings by hand are kept, change the result, and go again', () => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms, { level: 1 });
    const key = [atoms[1], atoms[2]].sort((a, b) => a - b).join('-');
    redraw(doc, {}, { electrons: 3, atoms: new Map([[atoms[0], { h: 1.5, e: 2 }]]), bonds: new Map([[key, 0.5]]), set: 'streitwieser' });
    const o = objectOf(doc);
    expect(o.settings.electrons).toBe(3);
    expect(o.settings.set).toBe('streitwieser');
    expect(o.settings.atoms!.get(atoms[0])).toEqual({ e: 2, h: 1.5 });
    expect(o.settings.bonds!.get(key)).toBe(0.5);
    const r = solutionOf(doc, o)!.result;
    expect(r.electrons).toBe(3);
    expect(r.somo.length).toBe(1);
    redraw(doc, {}, {});
    expect(objectOf(doc).settings).toEqual({});
  });
});

describe('what was changed by hand stays', () => {
  it('a lobe’s own fill, through a tilt, another level and Lobe Length; new phases paint it again', () => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms, { level: 1 });
    const one = lobes(doc).find((s) => s.pin!.ref[0] === atoms[0])!, end = one.orb!.part % 2;
    const mine = () => lobes(doc).find((s) => s.pin!.ref[0] === atoms[0] && s.orb!.part % 2 === end)!;
    doc.edit('Fill', () => doc.updateShape(one.id, { fillColor: '#ffcc00', pattern: 'crosshatch' }));
    turn(doc, [1, 0, 0], 60);
    expect(mine()).toMatchObject({ fillColor: '#ffcc00', pattern: 'crosshatch' });
    redraw(doc, { level: 0, size: 20 });
    expect(mine()).toMatchObject({ fillColor: '#ffcc00', pattern: 'crosshatch' });
    expect(lobes(doc).filter((s) => s.fillColor === '#ffcc00').length).toBe(1);
    redraw(doc, { look: 'colour' });
    expect(lobes(doc).some((s) => s.fillColor === '#ffcc00' || s.pattern)).toBe(false);
  });

  it('an outline and transparency given to all of them, on lobes that come out of a node too', () => {
    const { doc, atoms } = build([{}, {}, { charge: 1 }], [[0, 1, 2], [1, 2, 1]]);
    addPi(doc, atoms, { level: 1 });
    doc.edit('Outline', () => { for (const s of lobes(doc)) doc.updateShape(s.id, { lineWidth: 1.5, transparency: 0.4 }); });
    redraw(doc, { level: 0, look: 'colour' });
    expect(lobes(doc).length).toBe(6);
    expect(lobes(doc).every((s) => s.lineWidth === 1.5 && s.transparency === 0.4)).toBe(true);
  });

  it('a lobe deleted by hand stays deleted when the structure is turned', () => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms, { level: 0 });
    doc.edit('Delete', () => doc.removeShape(lobes(doc)[0].id));
    turn(doc, [1, 0, 0], 60);
    expect(lobes(doc).length).toBe(7);
  });
});

describe('the structure under it changes', () => {
  it('tilted, its lobes stand square to the ring, all on one side by their signs', () => {
    const { doc, atoms } = sixRing();
    addPi(doc, atoms, { level: 0 });
    turn(doc, [1, 0, 0], 70);
    const ups = piParts(doc).map((s) => s.orb!.up!);
    for (const u of ups) for (let i = 0; i < 3; i++) expect(u[i]).toBeCloseTo(ups[0][i], 3);
    // the lowest orbital has one sign everywhere: the shaded lobes are all on one side
    const gray = lobes(doc).filter((s) => s.fillColor === '#1c1c1c');
    expect(gray.length).toBe(6);
    expect(new Set(gray.map((s) => s.orb!.part % 2)).size).toBe(1);
    expect(lobes(doc).filter((s) => s.orb!.front).length).toBe(6);
    expect(twistOf(doc, solutionOf(doc, objectOf(doc))!)).toBeLessThan(1);
    const order = drawnOrder(doc), at = order.indexOf('structure');
    for (const s of lobes(doc)) expect(order.indexOf(`s${s.id}`) > at).toBe(!!s.orb!.front);
  });

  it('Face Viewer stands them up the page, flat or tilted', () => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms, { level: 0, side: true });
    const upright = () => lobes(doc).every((s) => Math.abs(shapeAxis(s)!.x) < 1e-6);
    expect(upright()).toBe(true);
    redraw(doc, { side: undefined });
    expect(objectOf(doc).look.side).toBeUndefined();
    redraw(doc, { side: true });
    expect(upright()).toBe(true);
  });

  it('a double bond made single leaves the system that is left', () => {
    const { doc, atoms, bonds } = polyene(6);
    addPi(doc, atoms, { level: 2 });
    doc.edit('Bond', () => doc.updateBond(bonds[4], { order: 1 }));
    const o = objectOf(doc);
    expect([...o.atoms].sort()).toEqual(atoms.slice(0, 4).sort());
    expect(piParts(doc).length).toBe(8);
    doc.undo();
    expect([...objectOf(doc).atoms].sort()).toEqual([...atoms].sort());
  });

  it('an atom deleted, the lobes are worked out for what is left; all deleted, none are', () => {
    const { doc, atoms } = polyene(6);
    addPi(doc, atoms, { level: 0 });
    doc.edit('Delete', () => { doc.removeAtom(atoms[5]); doc.removeAtom(atoms[4]); });
    expect([...objectOf(doc).atoms].sort()).toEqual(atoms.slice(0, 4).sort());
    doc.edit('Delete', () => { for (const id of atoms.slice(0, 4)) doc.removeAtom(id); });
    expect(piParts(doc)).toEqual([]);
  });

  it('a chain made longer takes the new atoms in', () => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms, { level: 1 });
    const last = doc.atoms.get(atoms[3])!, L = doc.style.bondLength;
    const [a, b] = doc.edit('Extend', () => {
      const a = doc.addAtom(last.x + L * 0.87, last.y + L / 2).id, b = doc.addAtom(last.x + 2 * L * 0.87, last.y).id;
      doc.addBond(atoms[3], a, 1); doc.addBond(a, b, 2);
      return [a, b];
    });
    expect([...objectOf(doc).atoms].sort()).toEqual([...atoms, a, b].sort());
  });

  it('one atom of an alkene deleted, the lobes on the other stay and none are left behind', () => {
    const { doc, atoms } = polyene(2);
    addPi(doc, atoms, { level: 0 });
    doc.edit('Delete', () => doc.removeAtom(atoms[1]));
    expect(piParts(doc).map((s) => s.pin?.ref[0])).toEqual([atoms[0], atoms[0]]);
    expect(solutionOf(doc, objectOf(doc))).toBeNull();
    doc.undo();
    expect(solutionOf(doc, objectOf(doc))).not.toBeNull();
  });

  it('a carbon made nitrogen is worked out again; a charge too', () => {
    const { doc, atoms } = sixRing();
    addPi(doc, atoms, { level: 0 });
    doc.edit('Atom', () => doc.updateAtom(atoms[0], { z: 7 }));
    const c = onAtoms(doc, atoms).map(Math.abs);
    // (more of the lowest orbital is on the more electronegative atom)
    expect(c[0]).toBeGreaterThan(c[3] + 0.05);
  });

  it('moved without being changed, it goes along with its structure and nothing else changes', () => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms, { level: 1 });
    const was = piParts(doc).map((s) => ({ x: s.x1, y: s.y1, c: s.orb!.pi!.c }));
    doc.edit('Move', () => { for (const id of atoms) { const a = doc.atoms.get(id)!; doc.updateAtom(id, { x: a.x + 30, y: a.y - 12 }); } });
    piParts(doc).forEach((s, i) => { expect(s.x1).toBeCloseTo(was[i].x + 30, 6); expect(s.y1).toBeCloseTo(was[i].y - 12, 6); expect(s.orb!.pi!.c).toBe(was[i].c); });
  });
});

describe('many small turns', () => {
  it('leave the lobes the size they were, as a drag of a few seconds makes hundreds', () => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms, { level: 1, size: 12 });
    for (let i = 0; i < 120; i++) turn(doc, [0.6, 0.8, 0], 3.1);
    expect(objectOf(doc).look.size).toBeCloseTo(12, 2);
  });
});

describe('copies and resizing', () => {
  it('copied with its structure, the copy is an object of its own on the copied atoms', () => {
    const { doc, atoms } = polyene(4);
    const ids = addPi(doc, atoms, { level: 1 });
    turn(doc, [1, 0, 0], 60);
    const ed = editorOn(doc);
    pick(ed, atoms, ids);
    const copied = copiedDrawing(doc, ed.copySelection());
    doc.edit('Paste', () => insertDrawing(doc, copied, { x: 400, y: 400 }));
    const parts = piParts(doc);
    expect(parts.length).toBe(16);
    const copy = parts.filter((s) => !ids.includes(s.id)), o = readPi(copy)!;
    expect(o.atoms.every((a) => a !== undefined && !atoms.includes(a) && doc.atoms.has(a))).toBe(true);
    expect(new Set(copy.map((s) => s.orb!.id)).size).toBe(1);
    expect(copy[0].orb!.id).not.toBe(doc.shapes.get(ids[0])!.orb!.id);
    expect(solutionOf(doc, o)).not.toBeNull();
    // a level picked for the copy leaves the first as it is
    const first = JSON.stringify(shapesOf(doc, ids));
    doc.edit('Level', () => redrawPi(doc, copy, { level: 0 }));
    expect(JSON.stringify(shapesOf(doc, ids))).toBe(first);
  });

  it('made larger with its structure, its lobes keep their share of the bond length', () => {
    const { doc, atoms } = polyene(4);
    const ids = addPi(doc, atoms, { level: 1, size: 12 });
    const len = () => { const a = doc.atoms.get(atoms[0])!, b = doc.atoms.get(atoms[1])!; return Math.hypot(a.x - b.x, a.y - b.y); };
    const share = objectOf(doc).look.size / len(), ed = editorOn(doc);
    pick(ed, atoms, ids);
    ed.scaleSelection(2);
    expect(objectOf(doc).look.size / len()).toBeCloseTo(share, 2);
  });
});

describe('a damaged object', () => {
  it('with a huge part number, or no pins, is refused and never throws', () => {
    const { doc, atoms } = polyene(4);
    addPi(doc, atoms, { level: 1 });
    const parts = piParts(doc).map((s) => structuredClone(s)) as Shape[];
    parts[0].orb!.part = 4e9;
    expect(readPi(parts)).toBeNull();
    const loose = piParts(doc).map((s) => ({ ...structuredClone(s), pin: undefined })) as Shape[];
    expect(solutionOf(doc, readPi(loose)!)).toBeNull();
    expect(redrawPi(doc, loose, { level: 0 })).toBeNull();
  });
});

describe('the energy level diagram', () => {
  it('names the frontier orbitals and keeps every line in the diagram and apart from the next', () => {
    const { doc, atoms } = polyene(10);
    const r = solvePi(systemOf(doc, atoms))!.result;
    expect(frontier(r, 4)).toBe('HOMO');
    expect(frontier(r, 5)).toBe('LUMO');
    expect(levelTitle(r, 4)).toBe('ψ₅ (HOMO)');
    expect(levelName(r, 4)).toMatch(/^ψ₅ \(HOMO\): α \+ 0\.\d+β$/);
    const y = levelHeights(r, 120);
    for (let i = 1; i < y.length; i++) expect(y[i - 1] - y[i]).toBeGreaterThanOrEqual(11 - 1e-9);
    expect(Math.min(...y)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...y)).toBeLessThanOrEqual(109 + 1e-9);
  });
});

describe('the Side Panel', () => {
  const panelOn = (doc: Doc, ids: number[]) => {
    const sec = document.createElement('section'), body = document.createElement('div'), calls: unknown[][] = [];
    sec.append(body);
    const panel = new StylePanel(sec, body, doc, () => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set(ids) }), () => {});
    panel.orbital = { edit: () => {}, restyle: () => {} };
    panel.pi = { restyle: (...a) => { calls.push(a); doc.edit('Change', () => redrawPi(doc, shapesOf(doc, a[0]), a[1], a[2])); }, tilt: () => { calls.push(['tilt']); }, mark: () => {} };
    panel.refresh();
    const row = (label: string) => [...body.querySelectorAll('.style-row')].find((r) => r.querySelector(':scope > span')?.firstChild?.textContent?.trim() === label);
    return { panel, body, calls, row };
  };

  it('shows the level with its facts, and a click in the diagram or the list shows another', () => {
    const { doc, atoms } = polyene(4), ids = addPi(doc, atoms, { level: 1 }), { panel, body, row } = panelOn(doc, ids);
    const levels = () => [...body.querySelectorAll<HTMLButtonElement>('.pi-levels button')];
    expect(levels().map((b) => b.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true', 'false']);
    // butadiene: α + 0.618β for the HOMO, 4α + 4.472β in all, 0.472β of it delocalization (the sources in huckel.test.ts)
    expect(row('Energy')!.textContent).toContain('α + 0.62β');
    expect(row('Total π Energy')!.textContent).toContain('4α + 4.47β');
    expect(row('Delocalization')!.textContent).toContain('0.47β');
    levels()[3].click();
    expect(objectOf(doc).look.level).toBe(0);
    panel.refresh();
    const list = row('Energy Level')!.querySelector('select')!;
    expect(list.value).toBe('0');
    list.value = '3';
    list.dispatchEvent(new Event('change', { bubbles: true }));
    expect(objectOf(doc).look.level).toBe(3);
  });

  it('has no fill for all the lobes at once, one for a lobe picked out, and nothing about corners or text', () => {
    const { doc, atoms } = polyene(4), ids = addPi(doc, atoms, { level: 1 });
    turn(doc, [1, 0, 0], 60);
    const whole = panelOn(doc, ids), one = panelOn(doc, [ids[0]]);
    expect(whole.row('Fill')).toBeUndefined();
    expect(whole.row('Transparency (%)')).toBeDefined();
    expect(one.row('Fill')).toBeDefined();
    for (const p of [whole, one]) for (const label of ['Closed', 'Smooth', 'Horizontal Alignment']) expect(p.body.textContent).not.toContain(label);
  });

  it('offers Tilt Molecule on a flat drawing and Layering on a tilted one, and says when the lobes are loose', () => {
    const { doc, atoms, bonds } = polyene(2), ids = addPi(doc, atoms, { level: 0 });
    const flat = panelOn(doc, ids);
    expect(flat.row('Layering')).toBeUndefined();
    [...flat.body.querySelectorAll('button')].find((b) => b.textContent === 'Tilt Molecule')!.click();
    expect(flat.calls).toEqual([['tilt']]);
    turn(doc, [1, 0, 0], 60);
    expect(panelOn(doc, ids).row('Layering')).toBeDefined();
    doc.edit('Bond', () => doc.updateBond(bonds[0], { order: 1 }));
    expect(panelOn(doc, ids).body.querySelector('[role="status"]')!.textContent).toContain('no longer a π system');
  });
});
