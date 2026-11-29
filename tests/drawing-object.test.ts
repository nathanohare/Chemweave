// @vitest-environment jsdom
// Inspect Element over a drawing: the name, label and stored values the card shows for one thing.
// Bond names follow IUPAC's Glossary of terms used in physical organic chemistry (aromatic,
// dative bond) and the Graphical representation of stereochemical configurations (IUPAC 2006,
// ST-1.1: wedges and hashed wedges).
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { bondLabel, drawingObject } from '../src/ui/drawing-object';

const BOX = { left: 1, top: 2, width: 3, height: 4 };
const none = () => '';

describe('drawingObject', () => {
  it('names atoms, bonds, arrows, shapes and texts as the card shows them', () => {
    const d = new Doc();
    let ids: Record<string, number> = {};
    d.bulk(() => {
      const n = d.addAtom(10, 10, 7), c = d.addAtom(24, 10), o = d.addAtom(38, 10, 8, { label: '' });
      ids = {
        n: n.id, o: o.id,
        arom: d.addBond(n.id, c.id, 1.5).id,
        hw: d.addBond(c.id, o.id, 1, 'hashWedge').id,
        arrow: d.addArrow({ tail: { x: 50, y: 60 }, head: { x: 90, y: 60.004 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false } as never).id,
        shape: d.addShape({ kind: 'bracket', x1: 0, y1: 0, x2: 5, y2: 5 } as never).id,
        text: d.addCaption({ x: 0, y: 0, runs: [{ text: 'A very long caption that goes well past forty characters' }], justify: 'left' } as never).id,
      };
    });
    const get = (k: 'atom' | 'bond' | 'arrow' | 'shape' | 'caption', id: number) => drawingObject(d, k, id, BOX, none, () => null)!;
    expect(get('atom', ids.n)).toMatchObject({ name: 'Atom', label: 'N', code: `doc.atoms.get(${ids.n})` });
    // an empty label is no label: the element shows
    expect(get('atom', ids.o).label).toBe('O');
    expect(get('bond', ids.arom).label).toBe('Aromatic bond');
    expect(get('bond', ids.hw).label).toBe('Hashed wedge bond');
    const arrow = get('arrow', ids.arrow);
    expect(arrow.fields).toContainEqual(['tail', '50, 60']);
    expect(arrow.fields).toContainEqual(['head', '90, 60']);
    expect(arrow.fields[0]).toEqual(['ID', String(ids.arrow)]);
    expect(get('shape', ids.shape).label).toBe('Bracket');
    expect(get('caption', ids.text).label).toBe('A very long caption that goes well past…');
    expect(drawingObject(d, 'atom', 9999, BOX, none, () => null)).toBeNull();
  });

  it('names a bond by its order and how it is drawn', () => {
    expect(bondLabel(2, 'solid')).toBe('Double bond');
    expect(bondLabel(4, 'solid')).toBe('Quadruple bond');
    expect(bondLabel(2, 'dative')).toBe('Dative bond (double)');
    expect(bondLabel(1, 'wedge')).toBe('Wedge bond');
  });
});
