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
});
