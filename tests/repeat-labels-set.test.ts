// Chemistry ▸ Polymer or Repeat Brackets: one label for each pair of brackets, whichever halves are
// selected. (Plumbing test: hexane's carbons with invented places.)

import { describe, expect, it } from 'vitest';
import { Doc, type Shape } from '../src/model';
import { bracketsAround } from '../src/objects';
import { labelBrackets, repeatGroups } from '../src/chem/polymer';

/** Hexane with brackets round carbons 2 and 3 and round carbons 4 and 5; `labels` for [opening, closing, opening, closing]. */
function hexane(labels: (string | undefined)[]): { doc: Doc; ids: number[]; at: () => (string | undefined)[] } {
  const doc = new Doc();
  const ids: number[] = [];
  doc.edit('d', () => {
    const a = [0, 1, 2, 3, 4, 5].map((i) => doc.addAtom(100 + i * 20, i % 2 ? 93 : 100));
    for (let i = 0; i < 5; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
    for (const x of [110, 150]) for (const b of bracketsAround({ x1: x, y1: 84, x2: x + 38, y2: 108 }, 'square')) ids.push(doc.addShape({ ...b, repeat: labels[ids.length] } as Omit<Shape, 'id'>).id);
  });
  return { doc, ids, at: () => ids.map((id) => doc.shapes.get(id)!.repeat) };
}
const set = (doc: Doc, ids: number[], text: string) => { let on: number[] = []; doc.edit('Repeat Brackets', () => { on = labelBrackets(doc, ids, text); }); return on; };

describe('labeling repeat brackets', () => {
  it('leaves one label on a pair when only its opening bracket is selected', () => {
    const h = hexane([undefined, '2', undefined, undefined]);
    expect(set(h.doc, [h.ids[0]], '3')).toEqual([h.ids[1]]);
    expect(h.at()).toEqual([undefined, '3', undefined, undefined]);
    expect(repeatGroups(h.doc)).toHaveLength(1);
    h.doc.undo();
    expect(h.at()).toEqual([undefined, '2', undefined, undefined]);
  });
  it('keeps a label on each of two selected pairs, in whichever order they were picked', () => {
    for (const order of [[0, 1, 2, 3], [3, 0, 2, 1]]) {
      const h = hexane([undefined, 'm', undefined, 'n']);
      set(h.doc, order.map((i) => h.ids[i]), '4');
      expect(h.at()).toEqual([undefined, '4', undefined, '4']);
      expect(repeatGroups(h.doc).map((g) => g.inner.length)).toEqual([2, 2]);
    }
  });
  it('takes the label off a pair, also one on the bracket that is not selected', () => {
    const h = hexane(['2', undefined, undefined, 'n']);
    set(h.doc, [h.ids[1]], '');
    expect(h.at()).toEqual([undefined, undefined, undefined, 'n']);
  });
  it('keeps the font size and color of a label moved to the closing bracket', () => {
    const h = hexane(['2', undefined, undefined, undefined]);
    h.doc.edit('look', () => h.doc.updateShape(h.ids[0], { repeatLook: { size: 14, color: '#c00000' } }));
    set(h.doc, [h.ids[0], h.ids[1]], '3');
    expect(h.doc.shapes.get(h.ids[1])).toMatchObject({ repeat: '3', repeatLook: { size: 14, color: '#c00000' } });
  });
  it('labels a bracket with none facing it, and a pair drawn as one shape', () => {
    const doc = new Doc();
    let lone = 0, both = 0;
    doc.edit('d', () => {
      lone = doc.addShape({ kind: 'bracket', bracket: 'square', x1: 10, y1: 40, x2: 10, y2: 10 } as Omit<Shape, 'id'>).id;
      both = doc.addShape({ kind: 'bracket', bracket: 'square', pair: true, x1: 300, y1: 400, x2: 300, y2: 370 } as Omit<Shape, 'id'>).id;
    });
    expect(set(doc, [lone, both], 'n')).toEqual([lone, both]);
    expect(doc.shapes.get(lone)!.repeat).toBe('n');
    expect(doc.shapes.get(both)!.repeat).toBe('n');
  });
});
