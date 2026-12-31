// @vitest-environment jsdom
//
// π Molecular Orbitals on a flat molecule tilts it a little, so that its lobes are seen standing on its plane.
// (Invented drawings: which way things are turned and drawn, no chemistry value calculated.)

import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import { inPerspective } from '../src/chem/atom-frame';
import { shapeAxis } from '../src/chem/pins';
import { piSystems, solvePi } from '../src/chem/pi-system';
import { atomsKey, isPiPart, PI_START, putPi, shows } from '../src/chem/pi-orbitals';
import { orbitalsAmong } from '../src/chem/orbitals';
import { pushAll } from '../src/io/min-max';
import { piTiltPrefs, tiltForPi } from '../src/editor/pi-tilt';
import type { Doc } from '../src/model';
import { build, editorOn, piParts, polyene, sixRing, snapshot, turn } from './orbital-kit';

const main = readFileSync('src/main.ts', 'utf8');
const code = (() => { const at = main.indexOf('function insertPiOrbitals('); return main.slice(at, main.indexOf('\n}\n', at) + 3); })();

/** The command as the app runs it, with these atoms selected. */
function insert(doc: Doc, atoms: number[], lock = false): string[] {
  const editor = editorOn(doc), said: string[] = [];
  editor.structuresLocked = lock;
  editor.sel = { atoms: new Set(atoms), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() };
  const deps = { doc, editor, finishTyping: () => {}, flash: (t: string) => said.push(t), WHY: {}, NO_PI: {}, MOST_PI: 12, piChoice: PI_START, piSystems, solvePi, orbitalsAmong, isPiPart, atomsKey, pushAll, putPi, piTiltPrefs, tiltForPi, revealStylePanel: () => {} };
  const js = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  (new Function(...Object.keys(deps), `${js}\nreturn insertPiOrbitals;`)(...Object.values(deps)) as () => void)();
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
  it('tilts it, with the lobes up the page and clear of the double bond whichever way that is drawn, in one step to undo', () => {
    for (const by of [90, -90, 75, 60, 30, 0]) {
      const { doc, atoms } = acetone(by), was = snapshot(doc);
      insert(doc, [atoms[0]]);
      expect(atoms.every((id) => inPerspective(doc, id)), `${by}°`).toBe(true);
      expect(lean(doc).length).toBe(4);
      for (const v of lean(doc)) expect(v, `${by}°`).toBeLessThan(5);
      expect(way(doc, atoms[0], atoms[1]), `${by}°`).toBeGreaterThan(24);
      doc.undo();
      expect(snapshot(doc)).toBe(was);
    }
  });

  it('leaves it flat with the setting off, or its structure locked', () => {
    for (const how of ['off', 'locked']) {
      const { doc, atoms } = acetone(90), at = atoms.map((id) => ({ ...doc.atoms.get(id)! }));
      piTiltPrefs.on = how !== 'off';
      insert(doc, [atoms[0]], how === 'locked');
      expect(piParts(doc).filter(shows).length).toBe(4);
      expect(atoms.map((id) => ({ ...doc.atoms.get(id)! })), how).toEqual(at);
      piTiltPrefs.on = true;
    }
  });

  it('keeps the view of a molecule in perspective already, or with orbitals on it', () => {
    const six = sixRing(), place = (doc: Doc) => [...doc.atoms.values()].map((a) => [a.x, a.y, a.depth]);
    turn(six.doc, [1, 0, 0], 50);
    let was = place(six.doc);
    insert(six.doc, six.atoms);
    expect(place(six.doc)).toEqual(was);
    // two double bonds that are not conjugated, the first given its orbitals while the molecule was to stay flat
    const { doc, atoms } = build([{}, {}, {}, {}, {}], [[0, 1, 2], [1, 2, 1], [2, 3, 1], [3, 4, 2]]);
    piTiltPrefs.on = false;
    insert(doc, [atoms[0]]);
    piTiltPrefs.on = true;
    was = place(doc);
    insert(doc, [atoms[4]]);
    expect(piParts(doc).filter(shows).length).toBe(8);
    expect(place(doc)).toEqual(was);
  });

  it('leaves ethylene and an alkyne as they are drawn, with no plane to tilt', () => {
    const yne = build([{}, {}, {}], [[0, 1, 3], [1, 2, 1]]);
    yne.doc.edit('Move', () => yne.atoms.forEach((id, i) => yne.doc.updateAtom(id, { x: 200 + i * 7, y: 200 - i * 12 })));
    for (const { doc, atoms } of [polyene(2), yne]) {
      insert(doc, atoms.slice(0, 2));
      expect(piParts(doc).filter(shows).length).toBeGreaterThan(3);
      expect(atoms.some((id) => inPerspective(doc, id))).toBe(false);
    }
  });

  it('tilts each of several molecules about its own middle, once', () => {
    const { doc, atoms } = sixRing(), mid = (ids: number[]) => ids.reduce((t, id) => { const a = doc.atoms.get(id)!; return [t[0] + a.x / ids.length, t[1] + a.y / ids.length]; }, [0, 0]);
    const other = doc.edit('Copy', () => { const ids = atoms.map((id) => { const a = doc.atoms.get(id)!; return doc.addAtom(a.x + 90, a.y + 40, 6).id; }); ids.forEach((id, i) => doc.addBond(id, ids[(i + 1) % 6], i % 2 ? 1 : 2)); return ids; });
    const was = [mid(atoms), mid(other)];
    insert(doc, [atoms[0], other[0]]);
    [mid(atoms), mid(other)].forEach((m, i) => { expect(m[0]).toBeCloseTo(was[i][0], 3); expect(m[1]).toBeCloseTo(was[i][1], 3); });
    const tall = (ids: number[]) => { const ys = ids.map((id) => doc.atoms.get(id)!.y); return Math.max(...ys) - Math.min(...ys); };
    expect(tall(atoms)).toBeCloseTo(tall(other), 3);
    expect([...atoms, ...other].every((id) => inPerspective(doc, id))).toBe(true);
  });
});
