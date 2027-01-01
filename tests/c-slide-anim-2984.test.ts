// @vitest-environment jsdom
// Slides and animations (coordinators #2984): what a new layout puts behind a slide's own things, the animations of a
// structure that an edit cuts up or erases, and what a Color Change leaves on a later keyframe.
// Every slide, structure and shape is built here; no chemistry values and no outside files.
import { describe, expect, it } from 'vitest';
import { Doc, type Shape, type TableData } from '../src/model';
import { Deck, layoutDef, type Master } from '../src/deck/deck';
import { NO_EMPH, newAnim, slideParts } from '../src/deck/animation';
import { drawHeld, playedFirst } from '../src/deck/held-emphasis';
import { restack, stackItems } from '../src/editor/stacking';

/** A layout's or the master's own drawing: one text at this height. */
const items = (text: string, y: number) => {
  const d = new Doc();
  d.bulk(() => { d.addCaption({ x: 60, y, runs: [{ text }], justify: 'left' }); });
  return d.contents();
};
/** What is in a drawing, back to front, by its text (a structure and a shape by their kind). */
const order = (d: Doc) => stackItems(d).map(({ kind, ids: [id] }) => (kind === 'caption' ? d.captions.get(id)!.runs.map((r) => r.text).join('') || d.captions.get(id)!.ph! : kind));

describe('Unlock Layout Items ▸ a new layout, with something of the slide’s own at the very back', () => {
  it('keeps the master’s copies behind the layout’s, and the slide’s own thing at the back', () => {
    const host = new Doc(), deck = Deck.blank(host);
    deck.attach();
    const master: Master = { ...deck.master, items: items('Master text', 300) };
    master.layouts = (['title-content', 'two-content'] as const).map((id) => ({ ...layoutDef(master, id), items: items(`On ${id}`, 310) }));
    deck.setMaster(master);
    if (deck.current!.layout !== 'title-content') deck.setLayout('title-content');
    deck.setOwnItems([0], true);
    host.bulk(() => { host.addCaption({ x: 80, y: 400, runs: [{ text: 'Mine' }], justify: 'left' }); });
    const mine = [...host.captions.values()].find((c) => c.runs[0]?.text === 'Mine')!;
    const none = { atoms: new Set<number>(), bonds: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() };
    host.bulk(() => restack(host, { ...none, captions: new Set([mine.id]) }, 'back'));
    const mix = (d: Doc) => order(d).filter((x) => /Master|On |Mine/.test(x));
    expect(mix(host)).toEqual(['Mine', 'Master text', 'On title-content']);
    deck.setLayout('two-content');
    expect(mix(host)).toEqual(['Mine', 'Master text', 'On two-content']);
  });
});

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

  it('plays it as the slide comes in for a table, a chart and an equation, which a drawing can’t show', () => {
    for (const shape of [
      { kind: 'table' as const, table: { cols: [80], head: 0, rows: [[{ runs: [{ text: 'Cell' }] }]] } as TableData },
      { kind: 'picture' as const, src: 'x', chart: { kind: 'bar', series: [] } as never },
      { kind: 'picture' as const, src: 'x', math: { tex: 'E=mc^2' } as never },
    ]) {
      const { doc, part } = made(shape);
      const out = playedFirst(doc, slideParts(doc), [{ part, emph: { ...NO_EMPH, color: RED } }], []);
      expect(out.anims.map((a) => [a.effect, a.color, a.dur])).toEqual([['colour', RED, 0]]);
      expect(out.held[0].emph.color).toBeUndefined();
    }
  });

  it('draws it on an ordinary shape, with nothing to play', () => {
    const { doc, part } = made({ filled: true, fillColor: '#4472c4' });
    const out = playedFirst(doc, slideParts(doc), [{ part, emph: { ...NO_EMPH, color: RED } }], []);
    expect(out.anims).toEqual([]);
    doc.bulk(() => drawHeld(doc, out.held));
    expect(doc.shapes.get(part.sel.shapes.values().next().value!)!.fillColor).toBe(RED);
  });
});
