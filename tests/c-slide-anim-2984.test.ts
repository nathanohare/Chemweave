// @vitest-environment jsdom
// Slides and animations (coordinators #2984): the animations of a structure that an edit cuts up or erases, and what a
// Color Change leaves on a later keyframe.
// Every slide, structure and shape is built here; no chemistry values and no outside files.
import { describe, expect, it } from 'vitest';
import { Doc, type Shape, type TableData } from '../src/model';
import { Deck } from '../src/deck/deck';
import { NO_EMPH, newAnim, slideParts } from '../src/deck/animation';
import { drawHeld, playedFirst } from '../src/deck/held-emphasis';

/** A deck whose slide holds a chain of `n` atoms, with the animations named by its first atom. */
const chain = (n: number) => {
  const host = new Doc(), deck = Deck.blank(host);
  deck.attach();
  const ids: number[] = [];
  host.bulk(() => {
    for (let i = 0; i < n; i++) ids.push(host.addAtom(100 + i * 20, 200).id);
    for (let i = 0; i < n - 1; i++) host.addBond(ids[i], ids[i + 1]);
  });
  deck.setAnims([newAnim({ kind: 'atom', id: ids[0] }, 'fade')]);
  return { host, deck, ids };
};
const targetNow = (deck: Deck) => deck.current!.anims?.[0].target;

describe('Animations ▸ a structure an edit cuts up', () => {
  it('follows the rest of the structure when the atom it was known by is left over on its own', () => {
    const { host, deck, ids } = chain(5);
    host.begin('Erase');
    host.removeAtom(ids[1]);
    host.commit();
    expect(targetNow(deck)).toEqual({ kind: 'atom', id: ids[2] });
  });

  it('follows it when only the bond that held that atom goes', () => {
    const { host, deck, ids } = chain(4);
    const first = [...host.bonds.values()].find((b) => b.a1 === ids[0] || b.a2 === ids[0])!;
    host.begin('Erase');
    host.removeBond(first.id);
    host.commit();
    expect(targetNow(deck)).toEqual({ kind: 'atom', id: ids[1] });
  });

  it('follows the largest part left when the erase leaves two pieces', () => {
    const { host, deck, ids } = chain(7);
    host.begin('Erase');
    host.removeAtom(ids[2]);
    host.commit();
    expect(targetNow(deck)).toEqual({ kind: 'atom', id: ids[3] });
  });

  it('stays where it is while the structure is whole', () => {
    const { host, deck, ids } = chain(4);
    host.begin('Erase');
    host.removeAtom(ids[3]);
    host.commit();
    expect(targetNow(deck)).toEqual({ kind: 'atom', id: ids[0] });
  });
});

describe('Animations ▸ a structure erased whole from a scheme', () => {
  it('moves to the arrow it was drawn with, not only to another structure', () => {
    const { host, deck, ids } = chain(3);
    let arrow = 0;
    host.bulk(() => {
      arrow = host.addArrow({ tail: { x: 165, y: 200 }, head: { x: 200, y: 200 } }).id;
      host.addCaption({ x: 170, y: 185, runs: [{ text: 'heat' }] });
    });
    host.begin('Erase');
    for (const id of ids) host.removeAtom(id);
    host.commit();
    expect(targetNow(deck)).toEqual({ kind: 'arrow', id: arrow });
  });

  it('leaves an arrow too far to be one object with it where it is', () => {
    const { host, deck, ids } = chain(3);
    host.bulk(() => { host.addArrow({ tail: { x: 600, y: 200 }, head: { x: 700, y: 200 } }); });
    host.begin('Erase');
    for (const id of ids) host.removeAtom(id);
    host.commit();
    expect(targetNow(deck)).toEqual({ kind: 'atom', id: ids[0] });
  });

  it('leaves a label with a link alone, which is a text box of its own', () => {
    const { host, deck, ids } = chain(3);
    host.bulk(() => { host.addCaption({ x: 170, y: 185, runs: [{ text: '1', link: { slide: 2 } }] } as never); });
    host.begin('Erase');
    for (const id of ids) host.removeAtom(id);
    host.commit();
    expect(targetNow(deck)).toEqual({ kind: 'atom', id: ids[0] });
  });

  it('leaves a design shape round it alone, which is an object of its own', () => {
    const { host, deck, ids } = chain(3);
    host.bulk(() => { host.addShape({ kind: 'geo', geo: 'rect', x1: 40, y1: 120, x2: 900, y2: 420 } as never); });
    host.begin('Erase');
    for (const id of ids) host.removeAtom(id);
    host.commit();
    expect(targetNow(deck)).toEqual({ kind: 'atom', id: ids[0] });
  });

  it('leaves a 3-D turn where it was, which says nothing about an arrow', () => {
    const { host, deck, ids } = chain(3);
    let arrow = 0;
    host.bulk(() => { arrow = host.addArrow({ tail: { x: 165, y: 200 }, head: { x: 200, y: 200 } }).id; });
    deck.setAnims([newAnim({ kind: 'atom', id: ids[0] }, 'turn3d')]);
    host.begin('Erase');
    for (const id of ids) host.removeAtom(id);
    host.commit();
    expect(targetNow(deck)).toEqual({ kind: 'atom', id: ids[0] });
    expect(host.arrows.has(arrow)).toBe(true);
  });
});

describe('Color Change ▸ what a later keyframe is drawn with', () => {
  const made = (shape: Partial<Shape>) => {
    const doc = new Doc();
    let id = 0;
    doc.edit('draw', () => { id = doc.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 180, y2: 140, ...shape } as Omit<Shape, 'id'>).id; });
    const part = slideParts(doc).find((p) => p.sel.shapes.has(id))!;
    return { doc, id, part };
  };
  const RED = '#c00000';

  it('shows a picture in the new color, as the show stamps it', () => {
    const { doc, id, part } = made({ kind: 'picture', src: 'data:image/png;base64,iVBORw0KGgo=' });
    doc.bulk(() => drawHeld(doc, [{ part, emph: { ...NO_EMPH, color: RED } }]));
    expect(doc.shapes.get(id)!.fx?.recolor).toEqual({ kind: 'tint', dark: RED, light: RED });
  });

  it('leaves a table, a chart and an equation as they are, which PowerPoint has no color effect for', () => {
    for (const shape of [
      { kind: 'table' as const, table: { cols: [80], head: 0, rows: [[{ runs: [{ text: 'Cell' }] }]] } as TableData },
      { kind: 'picture' as const, src: 'x', chart: { kind: 'bar', series: [] } as never },
      { kind: 'picture' as const, src: 'x', math: { tex: 'E=mc^2' } as never },
    ]) {
      const { doc, id, part } = made(shape);
      const out = playedFirst(doc, slideParts(doc), [{ part, emph: { ...NO_EMPH, color: RED } }], []);
      expect(out.anims).toEqual([]);
      doc.bulk(() => drawHeld(doc, out.held));
      expect(doc.shapes.get(id)!.fx?.recolor).toBeUndefined();
    }
  });

  it('draws it on an ordinary shape, with nothing to play, even when the slide changes its color again', () => {
    const { doc, id, part } = made({ filled: true, fillColor: '#4472c4' });
    const own = [{ ...newAnim({ kind: 'shape', id }, 'colour'), color: '#548235' }];
    const out = playedFirst(doc, slideParts(doc), [{ part, emph: { ...NO_EMPH, color: RED } }], own);
    expect(out.anims).toEqual([]);
    doc.bulk(() => drawHeld(doc, out.held));
    expect(doc.shapes.get(part.sel.shapes.values().next().value!)!.fillColor).toBe(RED);
  });
});
