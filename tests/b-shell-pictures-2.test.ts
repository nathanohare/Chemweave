// @vitest-environment jsdom
//
// Small leftovers of page sizes, copies of part of a structure and Import SI (coordinators #2064, #2055, #1961).

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { Editor, type Selection } from '../src/editor/editor';
import { toMolfile } from '../src/chem/molfile';
import { pageSizeOf } from '../src/ui/page-size-fields';
import { paraText } from '../src/si/si-import-read';

window.requestAnimationFrame = () => 0;

it('Page Setup makes no page longer than 200 inches', () => {
  // (the most a PDF page has: ISO 32000-1, Annex C; the size is inside half-inch margins)
  expect(pageSizeOf({ paper: 'custom', way: 'portrait', w: '1e302', h: '10' })).toEqual({ w: 14328, h: 648 });
});

describe('copying part of a structure without a hydrogen it is read by', () => {
  const NONE = (): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });
  /** Bromochlorofluoromethane with its only wedge on the bond to the hydrogen drawn. */
  const halomethane = (doc: Doc, x: number, h?: number) => {
    const c = doc.addAtom(x, 100, 6).id, at = [[-12, 7, 9], [12, 7, 17], [0, 14, 35]].map(([dx, dy, z]) => doc.addAtom(x + dx, 100 + dy, z).id);
    for (const a of at) doc.addBond(c, a, 1);
    h ??= doc.addAtom(x, 86, 1).id;
    return { c, h, ch: doc.addBond(c, h, 1, 'wedge').id, all: [c, ...at] };
  };
  it('takes its label along when only its bonds are selected, with the one to the hydrogen clicked out', () => {
    const doc = new Doc();
    const { m, caption } = doc.edit('Draw', () => {
      const m = halomethane(doc, 100);
      const caption = doc.addCaption({ x: 100, y: 140, runs: [{ text: '1a' }] } as never);
      caption.attach = { atoms: [...m.all, m.h] } as never;
      return { m, caption: caption.id };
    });
    const sel = { ...NONE(), bonds: new Set([...doc.bonds.keys()].filter((id) => id !== m.ch)), leftOut: new Set([m.ch]) };
    const took = Editor.prototype.copyTargets.call({ doc, withCellStructures: (s: Selection) => s }, sel);
    expect(took.atoms.size).toBe(5);
    expect([...took.captions]).toEqual([caption]);
  });
  it('Cut takes the label Delete takes with the structure, though the bond to its hydrogen was clicked out', () => {
    const doc = new Doc(), ed = Object.create(Editor.prototype) as Editor;
    const { m, caption } = doc.edit('Draw', () => {
      const m = halomethane(doc, 100), caption = doc.addCaption({ x: 100, y: 140, runs: [{ text: '1a' }] } as never);
      caption.attach = { atoms: [...m.all, m.h] } as never;
      return { m, caption: caption.id };
    });
    const sel = { ...NONE(), atoms: new Set(m.all), bonds: new Set([...doc.bonds.keys()].filter((id) => id !== m.ch)) };
    Object.assign(ed, { doc, sel, smartSpeciesPicked: () => null, keptByNotes: () => new Set([m.h]), leftOutOf: () => new Set(), bracketsGoing: () => [] });
    const { took, hydrogens } = ed.cutTargets();
    expect(hydrogens).toEqual([m.h]);
    expect([...took.captions]).toEqual([caption]);
  });
  it('writes a hydrogen between two centers once', () => {
    const doc = new Doc();
    const ids = doc.edit('Draw', () => { const a = halomethane(doc, 100), b = halomethane(doc, 130, a.h); return [...a.all, ...b.all]; });
    const { map } = toMolfile(doc, ids);
    expect(map).toHaveLength(new Set(map).size);
    expect(map).toHaveLength(9);
  });
});

it('Import SI keeps a raised charge apart from the last count when its sign is a run of its own', () => {
  const run = (text: string, valign?: 'super' | 'sub', bold?: boolean) => ({ text, ...(valign ? { valign } : {}), ...(bold ? { bold } : {}) });
  const read = (...runs: object[]) => paraText({ runs } as unknown as Parameters<typeof paraText>[0]);
  expect(read(run('C10H16N'), run('2', 'sub'), run('2', 'super'), run('+', 'super', true), run(' 82.0651'))).toBe('C10H16N2²+ 82.0651');
  expect(read(run('C10H16N'), run('2', 'sub'), run('2+ ', 'super'), run('82.0651'))).toBe('C10H16N2²+ 82.0651');
  // (a citation's number is none, nor a range of them)
  expect(read(run('in C10H16N'), run('2', 'sub'), run('2', 'super'), run('−', 'super', true), run('3', 'super'))).toBe('in C10H16N22−3');
  expect(read(run('in C10H16N'), run('2', 'sub'), run('2–', 'super'), run('4', 'super', true))).toBe('in C10H16N22–4');
  // (a charge and then a citation is one)
  expect(read(run('C10H16N'), run('2', 'sub'), run('2', 'super'), run('+', 'super', true), run('12', 'super'))).toBe('C10H16N2²+12');
  expect(read(run('in CHCl3'), run('2', 'super'), run(' + heat'))).toBe('in CHCl32 + heat');
});
