// @vitest-environment jsdom
//
// π Molecular Orbitals on a flat molecule tilts it a little, so that its lobes are seen standing on its plane.
// (Invented drawings: which way things are turned and drawn, no chemistry value calculated.)

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { inPerspective } from '../src/chem/atom-frame';
import { shapeAxis } from '../src/chem/pins';
import { piSystems, solvePi } from '../src/chem/pi-system';
import { atomsKey, clearTurn, isPiPart, PI_START, putPi, shows } from '../src/chem/pi-orbitals';
import { LiveStereo } from '../src/chem/live-stereo';
import { stereoTags } from '../src/chem/stereo';
import { orbitalsAmong } from '../src/chem/orbitals';
import { pushAll } from '../src/io/min-max';
import { toMolfile } from '../src/chem/molfile';
import { spaceOf } from '../src/chem/atom-place';
import { times, turnX, turnZ } from '../src/chem/perspective';
import { sheetTurn, structuresOf } from '../src/editor/perspective';
import { applyTilt, notTilted, piTiltPrefs, tiltForPi, turnKeepsStereo } from '../src/editor/pi-tilt';
import type { Editor } from '../src/editor/editor';
import { Doc } from '../src/model';
import { ACS_1996 } from '../src/style';
import { freePlacement, placeTemplate, templateById } from '../src/chem/templates';
import { build, editorOn, piParts, polyene, sixRing, snapshot, turn } from './orbital-kit';

const main = readFileSync('src/main.ts', 'utf8');
const part = (from: string, to: string) => { const at = main.indexOf(from); return at < 0 ? '' : main.slice(main.lastIndexOf('\n', at) + 1, main.indexOf(to, at) + to.length); };
const code = ['function insertPiOrbitals(', 'function tiltForOrbitals(', 'function whileStill<'].map((f) => part(f, '\n}\n')).join('') + part('let tiltAsked', '\n');

let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
/** The chemistry engine's SMILES of a molfile, or of a drawing. */
const canon = (text: string): string | null => { const m = RDKit.get_mol(text); if (!m) return null; try { return m.is_valid() ? m.get_smiles() : null; } finally { m.delete(); } };
/** The R/S and E/Z labels the app shows on a drawing. */
const letters = async (doc: Doc) => { const live = new LiveStereo(doc, async (jobs) => jobs.map((j) => stereoTags(RDKit, j.molblock, j.skip, 'undecided', j.generic))); await live.update(); return [...live.atomEntries(), ...live.bondEntries()]; };
const read = (doc: Doc) => canon(toMolfile(doc, [...doc.atoms.keys()]).molblock)!;

/** π Molecular Orbitals, or Tilt Molecule, as the app runs it, with these atoms selected; `during`: what happens while the engine reads. */
async function insert(doc: Doc, atoms: number[], lock = false, { command = 'insertPiOrbitals', during = (_: Editor) => {}, twice = false } = {}): Promise<string[]> {
  const editor = editorOn(doc), said: string[] = [];
  editor.structuresLocked = lock;
  editor.sel = { atoms: new Set(atoms), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() };
  const chemSmiles = async (text: string) => { await Promise.resolve(); during(editor); return canon(text); };
  const deps = { doc, editor, finishTyping: () => {}, flash: (t: string) => said.push(t), WHY: {}, NO_PI: new Proxy({}, { get: (_, k) => `no π system: ${String(k)}` }), MOST_PI: 12, piChoice: PI_START, piSystems, solvePi, orbitalsAmong, isPiPart, atomsKey, pushAll, putPi, piTiltPrefs, tiltForPi, applyTilt, notTilted, chemSmiles, revealStylePanel: () => {}, structuresOf, clearTurn, spaceOf, times, turnX, turnZ, turnKeepsStereo, sheetTurn };
  const js = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const run = new Function(...Object.keys(deps), `${js}\nreturn ${command};`)(...Object.values(deps)) as (ids: number[]) => unknown;
  await Promise.all(twice ? [run(atoms), run(atoms)] : [run(atoms)]);
  return said;
}

/** Acetone with its C=O this many degrees up from the right: C, O, then the two CH₃. */
const acetone = (by: number) => {
  const m = build([{}, { z: 8 }, {}, {}], [[0, 1, 2], [0, 2, 1], [0, 3, 1]]), L = m.doc.style.bondLength;
  m.doc.edit('Place', () => m.atoms.forEach((id, i) => { const t = ((by + (i === 2 ? 120 : i === 3 ? -120 : 0)) * Math.PI) / 180; m.doc.updateAtom(id, i ? { x: 200 + L * Math.cos(t), y: 200 - L * Math.sin(t) } : { x: 200, y: 200 }); }));
  return m;
};
/** The angles, in degrees, of the lobes drawn from up the page, and of the bond between two atoms. */
const lean = (doc: Doc) => piParts(doc).filter(shows).map((s) => { const w = shapeAxis(s)!; return (Math.acos(Math.min(1, Math.abs(w.y))) * 180) / Math.PI; });
const way = (doc: Doc, i: number, j: number) => { const a = doc.atoms.get(i)!, b = doc.atoms.get(j)!; return (Math.atan2(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) * 180) / Math.PI; };

afterEach(() => { piTiltPrefs.on = true; });

describe('π Molecular Orbitals on a flat molecule', () => {
  it('tilts it, with the lobes up the page and clear of the double bond whichever way that is drawn, in one step to undo', async () => {
    for (const by of [90, -90, 75, 60, 30, 0]) {
      const { doc, atoms } = acetone(by), was = snapshot(doc);
      await insert(doc, [atoms[0]]);
      expect(atoms.every((id) => inPerspective(doc, id)), `${by}°`).toBe(true);
      expect(lean(doc).length).toBe(4);
      for (const v of lean(doc)) expect(v, `${by}°`).toBeLessThan(5);
      expect(way(doc, atoms[0], atoms[1]), `${by}°`).toBeGreaterThan(24);
      doc.undo();
      expect(snapshot(doc)).toBe(was);
    }
  });

  it('leaves it flat with the setting off, or its structure locked', async () => {
    for (const how of ['off', 'locked']) {
      const { doc, atoms } = acetone(90), at = atoms.map((id) => ({ ...doc.atoms.get(id)! }));
      piTiltPrefs.on = how !== 'off';
      await insert(doc, [atoms[0]], how === 'locked');
      expect(piParts(doc).filter(shows).length).toBe(4);
      expect(atoms.map((id) => ({ ...doc.atoms.get(id)! })), how).toEqual(at);
      piTiltPrefs.on = true;
    }
  });

  it('keeps the view of a molecule in perspective already, or with orbitals on it', async () => {
    const six = sixRing(), place = (doc: Doc) => [...doc.atoms.values()].map((a) => [a.x, a.y, a.depth]);
    turn(six.doc, [1, 0, 0], 50);
    let was = place(six.doc);
    await insert(six.doc, six.atoms);
    expect(place(six.doc)).toEqual(was);
    // two double bonds that are not conjugated, the first given its orbitals while the molecule was to stay flat
    const { doc, atoms } = build([{}, {}, {}, {}, {}], [[0, 1, 2], [1, 2, 1], [2, 3, 1], [3, 4, 2]]);
    piTiltPrefs.on = false;
    await insert(doc, [atoms[0]]);
    piTiltPrefs.on = true;
    was = place(doc);
    await insert(doc, [atoms[4]]);
    expect(piParts(doc).filter(shows).length).toBe(8);
    expect(place(doc)).toEqual(was);
  });

  it('keeps a Haworth projection as it is drawn, with its stereocenters', async () => {
    // β-D-fructofuranose with an acetyl on the O of its anomeric carbon
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const c = doc.edit('Draw', () => {
      placeTemplate(doc, templateById('b-fru')!, freePlacement({ x: 200, y: 200 }, doc.style.bondLength));
      const acetal = [...doc.atoms.values()].find((a) => a.z === 6 && doc.neighbors(a.id).filter((n) => n.z === 8).length === 2)!;
      const o = doc.neighbors(acetal.id).find((n) => n.z === 8 && doc.neighbors(n.id).length === 1)!, L = doc.style.bondLength;
      const [co, oxo, me] = [[0.87, 0.5, 6], [0.87, 1.5, 8], [1.73, 0, 6]].map(([x, y, z]) => doc.addAtom(o.x + x * L, o.y - y * L, z).id);
      doc.addBond(o.id, co, 1); doc.addBond(co, oxo, 2); doc.addBond(co, me, 1);
      return co;
    });
    const look = () => [[...doc.atoms.values()].map((a) => [a.x, a.y, a.depth]), [...doc.bonds.values()].map((b) => [b.a1, b.a2, b.display])], was = structuredClone(look());
    await insert(doc, [c]);
    expect(piParts(doc).filter(shows).length).toBeGreaterThan(3);
    expect(look()).toEqual(was);
  });

  it('leaves a molecule flat, and says so, where a crowded stereocenter would not be read surely once tilted', async () => {
    // a ketone beside C(F)(Cl)CH3, its wedged F and its Cl drawn 9° apart
    const { doc, atoms, bonds } = build([{}, { z: 8 }, {}, {}, {}, { z: 9 }, { z: 17 }], [[0, 1, 2], [0, 2, 1], [2, 3, 1], [0, 4, 1], [2, 5, 1], [2, 6, 1]]), L = doc.style.bondLength;
    const ways: [number, number][] = [[0, 0], [0, 1], [0.87, -0.5], [1.73, 0], [-0.87, -0.5], [0.87, -1.5], [0.87 + Math.sin(Math.PI / 20), -0.5 - Math.cos(Math.PI / 20)]];
    doc.edit('Place', () => { ways.forEach(([x, y], i) => doc.updateAtom(atoms[i], { x: 200 + x * L, y: 200 - y * L })); doc.updateBond(bonds[4], { display: 'wedge' }); });
    const at = () => atoms.map((id) => { const a = doc.atoms.get(id)!; return [a.x, a.y, a.depth]; }), was = at();
    expect((await insert(doc, [atoms[0]])).join()).toMatch(/not tilted: a stereocenter/);
    expect(piParts(doc).filter(shows).length).toBe(4);
    expect(at()).toEqual(was);
    expect(await insert(acetone(0).doc, [atoms[0]])).toEqual([]);
  });

  it('keeps a Fischer and a Newman projection as they are drawn', async () => {
    for (const name of ['fischer-1', 'newman-staggered']) {
      const doc = new Doc();
      doc.style = { ...ACS_1996 };
      const c = doc.edit('Draw', () => {
        placeTemplate(doc, templateById(name)!, freePlacement({ x: 200, y: 200 }, doc.style.bondLength));
        // (four different groups on the cross, one of them CHO)
        const ends = [...doc.atoms.values()].filter((a) => doc.neighbors(a.id).length === 1).sort((a, b) => a.y - b.y), top = ends[0], L = doc.style.bondLength;
        [6, 8, 7, 9].forEach((z, i) => { if (name === 'fischer-1') doc.updateAtom(ends[i].id, { z, label: null }); });
        doc.updateAtom(top.id, { z: 6, label: null });
        doc.addBond(top.id, doc.addAtom(top.x + 0.87 * L, top.y - 0.5 * L, 8).id, 2);
        return top.id;
      });
      const at = () => [...doc.atoms.values()].map((a) => [a.x, a.y, a.depth]), was = at();
      await insert(doc, [c]);
      expect(piParts(doc).filter(shows).length, name).toBe(4);
      expect(at(), name).toEqual(was);
    }
  });

  it('leaves ethylene and an alkyne as they are drawn, with no plane to tilt', async () => {
    const yne = build([{}, {}, {}], [[0, 1, 3], [1, 2, 1]]);
    yne.doc.edit('Move', () => yne.atoms.forEach((id, i) => yne.doc.updateAtom(id, { x: 200 + i * 7, y: 200 - i * 12 })));
    for (const { doc, atoms } of [polyene(2), yne]) {
      await insert(doc, atoms.slice(0, 2));
      expect(piParts(doc).filter(shows).length).toBeGreaterThan(3);
      expect(atoms.some((id) => inPerspective(doc, id))).toBe(false);
    }
  });

  it('tilts each of several molecules about its own middle, once', async () => {
    const { doc, atoms } = sixRing(), mid = (ids: number[]) => ids.reduce((t, id) => { const a = doc.atoms.get(id)!; return [t[0] + a.x / ids.length, t[1] + a.y / ids.length]; }, [0, 0]);
    const other = doc.edit('Copy', () => { const ids = atoms.map((id) => { const a = doc.atoms.get(id)!; return doc.addAtom(a.x + 90, a.y + 40, 6).id; }); ids.forEach((id, i) => doc.addBond(id, ids[(i + 1) % 6], i % 2 ? 1 : 2)); return ids; });
    const was = [mid(atoms), mid(other)];
    await insert(doc, [atoms[0], other[0]]);
    [mid(atoms), mid(other)].forEach((m, i) => { expect(m[0]).toBeCloseTo(was[i][0], 3); expect(m[1]).toBeCloseTo(was[i][1], 3); });
    const tall = (ids: number[]) => { const ys = ids.map((id) => doc.atoms.get(id)!.y); return Math.max(...ys) - Math.min(...ys); };
    expect(tall(atoms)).toBeCloseTo(tall(other), 3);
    expect([...atoms, ...other].every((id) => inPerspective(doc, id))).toBe(true);
  });
});

/** A pentene whose C4 is a stereocenter with a wedged fluorine, or a label (CHMe) with a wedged ethyl: its two chain bonds this many degrees off straight. */
function nearStraight(label: string, off: number): { doc: Doc; atoms: number[] } {
  const { doc, atoms, bonds } = build(label ? Array.from({ length: 6 }, () => ({})) : [{}, {}, {}, {}, {}, { z: 9 }], [[0, 1, 2], [1, 2, 1], [2, 3, 1], [3, 4, 1], label ? [4, 5, 1] : [3, 5, 1]]), L = doc.style.bondLength;
  const from = (p: { x: number; y: number }, d: number) => ({ x: p.x + L * Math.cos((d * Math.PI) / 180), y: p.y - L * Math.sin((d * Math.PI) / 180) });
  const c4 = { x: 200, y: 200 }, c3 = from(c4, 180), c2 = from(c3, 120), c5 = from(c4, off);
  doc.edit('Place', () => {
    [from(c2, 180), c2, c3, c4, c5, label ? from(c5, 60) : from(c4, 90)].forEach((p, i) => doc.updateAtom(atoms[i], p));
    if (label) doc.updateAtom(atoms[3], { label });
    doc.updateBond(bonds[label ? 3 : 4], { display: 'wedge' });
  });
  return { doc, atoms };
}

describe('Tilting a molecule for its orbitals', () => {
  it('never changes what the chemistry engine reads, and says so where the molecule stays flat for it', async () => {
    let tilted = 0;
    for (const command of ['insertPiOrbitals', 'tiltForOrbitals']) for (const label of ['', 'CHMe', 'COCH(Me)', 'SO2CH(OH)', 'C(Me)=CH']) for (const off of [-30, -15, -12, -6, -3, -1, -0.5, 0, 0.5, 1, 1.1, 3, 6, 12, 15, 30]) {
      const { doc, atoms } = nearStraight(label, off), was = read(doc), told = await letters(doc), what = `${command} ${label || 'CHF'} ${off}°`;
      const said = (await insert(doc, atoms.slice(0, 2), false, { command })).join();
      expect(read(doc), what).toBe(was);
      expect(await letters(doc), what).toEqual(told);
      if (atoms.some((id) => inPerspective(doc, id))) { tilted++; expect(said, what).toBe(''); } else expect(said, what).toMatch(/not tilted: a stereocenter/);
      // (a center drawn out, with its bonds clear of a straight line, is tilted for its orbitals)
      if (command === 'insertPiOrbitals' && !label && Math.abs(off) > 14) expect(said, what).toBe('');
    }
    // (the center drawn out, 30° off either way with each command and 15° off for its orbitals)
    expect(tilted).toBeGreaterThanOrEqual(6);
  });

  it('tilts a stereocenter with four bonds drawn, two of them in a straight line, as in a steroid', async () => {
    // 4-methyl-4-fluorohex-1-ene, the fluorine wedged and hashed
    for (const command of ['insertPiOrbitals', 'tiltForOrbitals']) for (const display of ['wedge', 'hashWedge'] as const) for (const off of [-10, -3, -1, 0, 1, 3, 10]) {
      const { doc, atoms, bonds } = build([{}, {}, {}, {}, {}, { z: 9 }, {}, {}], [[0, 1, 2], [1, 2, 1], [2, 3, 1], [3, 4, 1], [3, 5, 1], [3, 6, 1], [6, 7, 1]]), L = doc.style.bondLength;
      const from = (p: { x: number; y: number }, d: number) => ({ x: p.x + L * Math.cos((d * Math.PI) / 180), y: p.y - L * Math.sin((d * Math.PI) / 180) });
      const c4 = { x: 200, y: 200 }, c3 = from(c4, 210), c2 = from(c3, 150), c5 = from(c4, 330);
      doc.edit('Place', () => { [from(c2, 210), c2, c3, c4, from(c4, 120), from(c4, 30 + off), c5, from(c5, 30)].forEach((p, i) => doc.updateAtom(atoms[i], p)); doc.updateBond(bonds[4], { display }); });
      const told = await letters(doc), what = `${command} ${display} ${off}°`;
      expect(told.length, what).toBe(1);
      expect(await insert(doc, [atoms[0]], false, { command }), what).toEqual([]);
      expect(inPerspective(doc, atoms[0]), what).toBe(true);
      expect(await letters(doc), what).toEqual(told);
    }
  });

  it('keeps the Ra or Sa of an allene', async () => {
    // 1-phenyl-3-chlorobuta-1,2-diene with a wedged Cl, its middle carbon a little off the line
    for (const display of ['wedge', 'hashWedge'] as const) for (const off of [-0.02, 0, 0.02]) for (const up of [1, -1]) {
      const { doc, atoms, bonds } = build([...Array.from({ length: 6 }, () => ({})), {}, {}, {}, {}, { z: 17 }], [[0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 0, 1], [2, 6, 1], [6, 7, 2], [7, 8, 2], [8, 9, 1], [8, 10, 1]], 6), L = doc.style.bondLength;
      const c = doc.atoms.get(atoms[2])!, x = c.x + 0.87 * L, y = c.y + 0.5 * L;
      doc.edit('Place', () => { [[x, y], [x + L, y + off * L], [x + 2 * L, y], [x + 2.5 * L, y + 0.87 * up * L], [x + 2.5 * L, y - 0.87 * up * L]].forEach(([px, py], i) => doc.updateAtom(atoms[6 + i], { x: px, y: py })); doc.updateBond(bonds[10], { display }); });
      const told = await letters(doc);
      expect(told.length).toBe(1);
      expect((await insert(doc, atoms, false, { command: 'tiltForOrbitals' })).join()).toMatch(/not tilted/);
      expect(await letters(doc)).toEqual(told);
    }
  });

  it('gives no E or Z to a double bond drawn nearly in a line with its groups', async () => {
    for (const command of ['insertPiOrbitals', 'tiltForOrbitals']) for (const off of [0.5, 2, 5, 10, 60]) {
      // 2-butene, its CH3 groups this many degrees off the line of the double bond
      const { doc, atoms } = build([{}, {}, {}, {}], [[0, 1, 1], [1, 2, 2], [2, 3, 1]]), L = doc.style.bondLength, t = (off * Math.PI) / 180;
      doc.edit('Place', () => [[-Math.cos(t), Math.sin(t)], [0, 0], [1, 0], [1 + Math.cos(t), Math.sin(t)]].forEach(([x, y], i) => doc.updateAtom(atoms[i], { x: 200 + x * L, y: 200 - y * L })));
      const told = await letters(doc);
      await insert(doc, [atoms[1]], false, { command });
      expect(await letters(doc), `${command} ${off}°`).toEqual(told);
      expect(inPerspective(doc, atoms[0]), `${command} ${off}°`).toBe(off > 14);
    }
  });

  it('still tilts a ketone beside a carbon with four groups, two of them wedged and hashed', async () => {
    // 3-chloro-3-methylpentan-2-one, its C=O up the page
    const { doc, atoms, bonds } = build([{}, { z: 8 }, {}, {}, { z: 17 }, {}, {}, {}], [[0, 1, 2], [0, 2, 1], [0, 3, 1], [3, 4, 1], [3, 5, 1], [3, 6, 1], [6, 7, 1]]), L = doc.style.bondLength;
    doc.edit('Place', () => {
      ([[0, 0], [0, 1], [-0.87, -0.5], [0.87, -0.5], [0.37, -1.37], [1.37, -1.37], [1.73, 0], [2.6, -0.5]] as const).forEach(([x, y], i) => doc.updateAtom(atoms[i], { x: 200 + x * L, y: 200 - y * L }));
      doc.updateBond(bonds[3], { display: 'wedge' });
      doc.updateBond(bonds[4], { display: 'hashWedge' });
    });
    const told = await letters(doc);
    expect(told.length).toBe(1);
    expect(await insert(doc, [atoms[0]])).toEqual([]);
    expect(atoms.every((id) => inPerspective(doc, id))).toBe(true);
    expect(await letters(doc)).toEqual(told);
  });

  it('gives no E or Z to a double bond drawn with none', async () => {
    // 1-chloro-1-fluoropropene with its F and Cl both above the double bond
    const { doc, atoms } = build([{}, {}, {}, { z: 9 }, { z: 17 }], [[0, 1, 1], [1, 2, 2], [2, 3, 1], [2, 4, 1]]), L = doc.style.bondLength;
    doc.edit('Place', () => ([[-0.5, 0.87], [0, 0], [1, 0], [1.26, 0.97], [1.87, 0.5]] as const).forEach(([x, y], i) => doc.updateAtom(atoms[i], { x: 200 + x * L, y: 200 - y * L })));
    const was = read(doc);
    expect(was).not.toMatch(/[/\\]/);
    const said = await insert(doc, [atoms[1]]);
    expect(read(doc)).toBe(was);
    expect(said.join()).toMatch(/not tilted/);
    expect(piParts(doc).filter(shows).length).toBeGreaterThan(3);
  });

  it('leaves a molecule flat, and says why, that the engine can\'t read or when it isn\'t running', async () => {
    // (π Molecular Orbitals draws nothing on a molecule with a wrong valence)
    for (const [command, how] of [['insertPiOrbitals', 'engine'], ['tiltForOrbitals', 'engine'], ['tiltForOrbitals', 'valence']]) {
      const { doc, atoms } = acetone(90);
      // (a carbon with five bonds, away from the C=O)
      if (how === 'valence') doc.edit('Draw', () => { const c = doc.addAtom(180, 230, 6).id; doc.addBond(atoms[2], c, 1); for (const [x, y] of [[0, 9], [-9, 5], [-9, -5], [9, 5]]) { const a = doc.atoms.get(c)!; doc.addBond(a.id, doc.addAtom(a.x + x, a.y + y, 6).id, 1); } });
      const said = await insert(doc, [atoms[0]], false, { command, during: () => { if (how === 'engine') throw new Error('not running'); } });
      expect(atoms.some((id) => inPerspective(doc, id)), `${command} ${how}`).toBe(false);
      expect(said.join(), `${command} ${how}`).toMatch(/can't read the drawing/);
      if (command === 'insertPiOrbitals') expect(piParts(doc).filter(shows).length).toBe(4);
    }
  });

  it('changes nothing, and says so, when the drawing is changed, locked or cleared while the engine reads it', async () => {
    const meanwhile: Record<string, (doc: Doc, editor: Editor) => void> = {
      changed: (doc) => { doc.edit('Draw', () => { doc.addAtom(300, 300, 6); }); },
      locked: (_, editor) => { editor.structuresLocked = true; },
      cleared: (doc) => { doc.edit('Delete', () => { for (const id of [...doc.atoms.keys()]) doc.removeAtom(id); }); },
    };
    for (const command of ['insertPiOrbitals', 'tiltForOrbitals']) for (const [how, change] of Object.entries(meanwhile)) {
      const { doc, atoms } = acetone(90);
      let done = false;
      const said = await insert(doc, atoms, false, { command, during: (editor) => { if (!done) { done = true; change(doc, editor); } } });
      expect(done).toBe(true);
      expect(piParts(doc), `${command} ${how}`).toEqual([]);
      expect(atoms.some((id) => doc.atoms.has(id) && inPerspective(doc, id)), `${command} ${how}`).toBe(false);
      expect(said.join(), `${command} ${how}`).toMatch(/changed meanwhile/);
    }
  });

  it('is done once when asked twice, and says that the first is still at work', async () => {
    const { doc, atoms } = acetone(90);
    const said = await insert(doc, atoms, false, { twice: true });
    expect(piParts(doc).filter(shows).length).toBe(4);
    expect(said.join()).toMatch(/still being read/);
  });
});
