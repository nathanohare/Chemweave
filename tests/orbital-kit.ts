// Structures and turns for the tests of orbitals in perspective and of π systems.

import { Doc, type Shape } from '../src/model';
import { ACS_1996 } from '../src/style';
import { Editor } from '../src/editor/editor';
import { stackItems } from '../src/editor/stacking';
import { Renderer } from '../src/render/renderer';
import { sheetTurn } from '../src/editor/perspective';
import { rotation } from '../src/morph/rotate';
import type { V3 } from '../src/chem/perspective';
import { piSystems, type PiSystem } from '../src/chem/pi-system';
import { putPi, type PiLook } from '../src/chem/pi-orbitals';

export interface Site { z?: number; charge?: number; radical?: 'doublet' }

/** A structure of these atoms round a ring or along a zigzag (six bonds a turn), with bonds [from, to, order]. */
export function build(sites: Site[], bonds: [number, number, 1 | 2 | 3][], ring = 0): { doc: Doc; atoms: number[]; bonds: number[] } {
  const doc = new Doc();
  doc.style = { ...ACS_1996 };
  const L = doc.style.bondLength, r = ring ? L / (2 * Math.sin(Math.PI / ring)) : 0;
  return doc.edit('Build', () => {
    const atoms = sites.map((s, i) => {
      const at = ring && i < ring ? { x: 200 + r * Math.sin((2 * Math.PI * i) / ring), y: 200 - r * Math.cos((2 * Math.PI * i) / ring) } : ring ? { x: 200, y: 200 - r - L * (i - ring + 1) } : { x: 200 + i * L * Math.cos(Math.PI / 6), y: 200 + (i % 2 ? -L / 2 : 0) };
      return doc.addAtom(at.x, at.y, s.z ?? 6, { ...(s.charge ? { charge: s.charge } : {}), ...(s.radical ? { radical: s.radical } : {}) }).id;
    });
    return { doc, atoms, bonds: bonds.map(([a, b, order]) => doc.addBond(atoms[a], atoms[b], order).id) };
  });
}

/** 1,3-Butadiene; `n` carbons with a double bond first and every other one after it. */
export const polyene = (n: number) => build(Array.from({ length: n }, () => ({})), Array.from({ length: n - 1 }, (_, i): [number, number, 1 | 2] => [i, i + 1, i % 2 ? 1 : 2]));
/** Benzene, or a ring like it with these atoms. */
export const sixRing = (sites: Site[] = Array.from({ length: 6 }, () => ({}))) => build(sites, [[0, 1, 2], [1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 0, 1]], 6);

/** Turn the whole drawing in space about an axis (degrees), as one step to undo. */
export function turn(doc: Doc, axis: V3, degrees: number, label = 'Turn'): void {
  const t = sheetTurn(doc, [...doc.atoms.keys()]);
  doc.edit(label, () => { t.apply(doc, rotation(axis, (degrees * Math.PI) / 180), true); });
}

export function systemOf(doc: Doc, ids: number[], only = false): PiSystem {
  const got = piSystems(doc, ids, only);
  if (typeof got === 'string') throw new Error(`no π system: ${got}`);
  return got[0];
}

/** The orbital of the π system `ids` are in, put in the drawing. */
export function addPi(doc: Doc, ids: number[], look: Partial<PiLook> = {}, part = false): number[] {
  return doc.edit('π Molecular Orbitals', () => putPi(doc, systemOf(doc, ids, part), { look: 'shaded', size: 12, level: 0, ...look }, part));
}

export const shapesOf = (doc: Doc, ids: Iterable<number>): Shape[] => [...ids].flatMap((id) => doc.shapes.get(id) ?? []);
/** The parts of every π object in a drawing. */
export const piParts = (doc: Doc): Shape[] => [...doc.shapes.values()].filter((s) => s.orb?.kind === 'pi');
/** Everything the drawing holds, to compare before and after. */
export const snapshot = (doc: Doc): string => JSON.stringify([[...doc.atoms.values()], [...doc.bonds.values()], [...doc.shapes.values()]]);

/** An editor on the drawing (needs jsdom). */
export function editorOn(doc: Doc): Editor {
  window.requestAnimationFrame = () => 0;
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  ed.setTool('select');
  return ed;
}
/** Select these atoms with the bonds between them, and these shapes. */
export function pick(ed: Editor, atoms: Iterable<number>, shapes: Iterable<number> = []): void {
  const on = new Set(atoms);
  ed.sel = { atoms: on, bonds: new Set([...ed.doc.bonds.values()].filter((b) => on.has(b.a1) && on.has(b.a2)).map((b) => b.id)), captions: new Set(), arrows: new Set(), shapes: new Set(shapes) };
}
/** What is drawn, from the back: 's12' for a shape, 'structure' for a structure. */
export const drawnOrder = (doc: Doc): string[] => stackItems(doc).flatMap((it) => (it.kind === 'structure' ? ['structure'] : it.ids.map((id) => `s${id}`)));
