// A Smart Scheme species frame when the atom it names is erased (coordinators #1116, outside review of #1123).
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';

describe('Erase ▸ the atom a Smart Scheme frame names for a structure', () => {
  it('keeps the rest of that structure in the frame', () => {
    const doc = new Doc();
    const a: number[] = [];
    let frame = 0;
    doc.edit('build', () => {
      // A-B-C, the frame naming A (Smart Scheme keeps each structure's lowest atom id)
      for (let i = 0; i < 3; i++) a.push(doc.addAtom(i * 14.4, 0, 6).id);
      doc.addBond(a[0], a[1], 1);
      doc.addBond(a[1], a[2], 1);
      frame = doc.addShape({ kind: 'rect', x1: -10, y1: -10, x2: 50, y2: 10, smart: { species: [] }, frame: { atoms: [a[0]], captions: [], arrows: [], shapes: [], padX: 6, padY: 6, fit: true } } as never).id;
    });
    doc.edit('Erase', () => { doc.removeAtom(a[0]); });
    expect(doc.shapes.get(frame)!.frame!.atoms).toEqual([a[1]]);
    // the middle atom going splits it in two: both pieces stay in the frame
    doc.edit('Erase', () => { doc.removeAtom(a[1]); });
    expect(doc.shapes.get(frame)!.frame!.atoms).toEqual([a[2]]);
  });
  it('keeps both pieces when the atom named splits the structure', () => {
    const doc = new Doc();
    const a: number[] = [];
    let frame = 0;
    doc.edit('build', () => {
      for (let i = 0; i < 3; i++) a.push(doc.addAtom(i * 14.4, 0, 6).id);
      doc.addBond(a[0], a[1], 1);
      doc.addBond(a[1], a[2], 1);
      frame = doc.addShape({ kind: 'rect', x1: -10, y1: -10, x2: 50, y2: 10, smart: { species: [] }, frame: { atoms: [a[1]], captions: [], arrows: [], shapes: [], padX: 6, padY: 6, fit: true } } as never).id;
    });
    doc.edit('Erase', () => { doc.removeAtom(a[1]); });
    expect([...doc.shapes.get(frame)!.frame!.atoms].sort((x, y) => x - y)).toEqual([a[0], a[2]]);
  });
  it('keeps a piece cut off by erasing an atom it does not name, or one of several it names', () => {
    const chain = (named: (a: number[]) => number[]) => {
      const doc = new Doc();
      const a: number[] = [];
      let frame = 0;
      doc.edit('build', () => {
        for (let i = 0; i < 5; i++) a.push(doc.addAtom(i * 14.4, 0, 6).id);
        for (let i = 0; i + 1 < 5; i++) doc.addBond(a[i], a[i + 1], 1);
        frame = doc.addShape({ kind: 'rect', x1: -10, y1: -10, x2: 80, y2: 10, smart: { species: [] }, frame: { atoms: named(a), captions: [], arrows: [], shapes: [], padX: 6, padY: 6, fit: true } } as never).id;
      });
      return { doc, a, frame };
    };
    // the frame names A of A-B-C-D-E; erasing C leaves A-B and D-E, both in the frame
    const one = chain((a) => [a[0]]);
    one.doc.edit('Erase', () => { one.doc.removeAtom(one.a[2]); });
    expect(one.doc.shapes.get(one.frame)!.frame!.atoms).toEqual([one.a[0], one.a[3]]);
    // the frame names A and B (each atom picked when it was made); erasing B leaves A, and C-D-E stays too
    const two = chain((a) => [a[0], a[1]]);
    two.doc.edit('Erase', () => { two.doc.removeAtom(two.a[1]); });
    expect(two.doc.shapes.get(two.frame)!.frame!.atoms).toEqual([two.a[0], two.a[2]]);
  });
});
