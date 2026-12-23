// @vitest-environment jsdom
//
// Developer ▸ Round-Trip Check on the things that name others by number: a step's roles, a glued
// connector, a reaction animation's pairs and a frame's members. The file numbers everything
// afresh, so only a link that is really gone or goes elsewhere is a difference.
import { describe, expect, it } from 'vitest';
import { Doc, type Arrow } from '../src/model';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { compareDrawings } from '../src/io/round-trip-check';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = {
  async picture(doc) {
    const pts = [...doc.atoms.values()], xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    return pts.length ? { svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', png: PNG, box: { x1: Math.min(...xs) - 5, y1: Math.min(...ys) - 5, x2: Math.max(...xs) + 5, y2: Math.max(...ys) + 5 } } : null;
  },
  async svgToPng() { return PNG; },
};

const real = (d: ReturnType<typeof compareDrawings>) => d.filter((x) => x.kind !== 'filled');
const LINE = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5 } as const;

/**
 * Ethanol to acetaldehyde with a reagent over the arrow, two boxes joined by a glued connector,
 * and a framed pair; `skip` ids are used up first, so the same drawing gets other numbers.
 */
function drawing(skip: number, change: Partial<Record<'product' | 'shape' | 'member' | 'pair', true>> = {}, d = new Doc()): Doc {
  d.edit('Draw', () => {
    const used = Array.from({ length: skip }, (_, i) => d.addAtom(-500 - i * 20, -500));
    for (const a of used) d.removeAtom(a.id);
    const a = d.addAtom(100, 100), b = d.addAtom(114, 108), o = d.addAtom(128, 100, 8);
    d.addBond(a.id, b.id); d.addBond(b.id, o.id);
    const p = d.addAtom(260, 100), q = d.addAtom(274, 108), r = d.addAtom(288, 100, 8);
    d.addBond(p.id, q.id); d.addBond(q.id, r.id, 2);
    const cap = d.addCaption({ x: 190, y: 90, runs: [{ text: 'PCC' }] }), under = d.addCaption({ x: 190, y: 120, runs: [{ text: 'rt' }] });
    const s1 = d.addShape({ kind: 'rect', x1: 100, y1: 200, x2: 140, y2: 230 }), s2 = d.addShape({ kind: 'rect', x1: 220, y1: 200, x2: 260, y2: 230 });
    const step = d.addArrow({ ...LINE, tail: { x: 160, y: 104 }, head: { x: 240, y: 104 } });
    d.updateArrow(step.id, {
      step: { reactants: [`a${a.id}`], products: [`a${change.product ? a.id : p.id}`], above: [`c${cap.id}`], below: [`c${under.id}`] },
      morph: { pairs: [[a.id, p.id], [change.pair ? b.id : o.id, r.id]] },
    } as Partial<Arrow>);
    const line = d.addArrow({ ...LINE, tail: { x: 140, y: 215 }, head: { x: 220, y: 215 } });
    d.updateArrow(line.id, { from: { shape: s1.id, port: 1 }, to: { shape: change.shape ? s1.id : s2.id, port: 3 } });
    const members = [cap.id, under.id];
    d.addShape({ kind: 'rect', x1: 90, y1: 80, x2: 300, y2: 240, frame: { atoms: change.member ? [a.id] : [a.id, b.id, o.id], captions: skip ? members.reverse() : members, arrows: [step.id], shapes: [s1.id, s2.id], padX: 4, padY: 4, fit: false } });
  });
  return d;
}

describe('Round-Trip Check: things named by number', () => {
  it('finds nothing changed between the same drawing under two numberings', () => {
    expect(real(compareDrawings(drawing(0), drawing(7)))).toEqual([]);
  });

  /** The differences in the fields that name other things, once it is seen that the file kept some. */
  const links = (d: Doc, back: Parameters<typeof compareDrawings>[1]) => {
    const arrows = [...back.arrows.values()];
    expect(arrows.some((r) => r.step) && arrows.some((r) => r.from) && arrows.some((r) => r.morph)).toBe(true);
    return real(compareDrawings(d, back)).filter((x) => /^(step|from|to|morph|frame)/.test(x.field ?? ''));
  };

  it('finds nothing changed in their links after a save and reopening as CDXML', () => {
    const d = drawing(5);
    expect(links(d, readCdxml(writeCdxml(d, { name: 'x.cdxml' })).doc)).toEqual([]);
  });

  it('finds nothing changed in their links after a save and reopening as a slide of a presentation', async () => {
    const host = new Doc();
    const deck = Deck.blank(host);
    deck.attach();
    deck.addSlide('blank');
    const from = drawing(5, {}, host);
    const bytes = await writePptx({ size: deck.size, master: deck.master, slides: deck.slides.map((s, i) => ({ layout: s.layout, doc: deck.docOf(i), notes: s.notes })) }, opts);
    const back = readPptx(bytes).slides[1].contents;
    expect(links(from, back)).toEqual([]);
  });

  it('lists a role, a glued end, an animation pair or a frame’s member that goes elsewhere', () => {
    const of = (c: Parameters<typeof drawing>[1]) => real(compareDrawings(drawing(0), drawing(7, c)));
    expect(of({ product: true })).toEqual([expect.objectContaining({ kind: 'changed', field: 'step.products' })]);
    expect(of({ shape: true })).toEqual([expect.objectContaining({ kind: 'changed', field: 'to.shape' })]);
    expect(of({ pair: true })).toEqual([expect.objectContaining({ kind: 'changed', field: expect.stringMatching(/^morph\.pairs/) })]);
    expect(of({ member: true })).toEqual([expect.objectContaining({ kind: 'changed', field: 'frame.atoms' })]);
  });

  it('takes a role set on another atom of the same structure as the same role', () => {
    const d = drawing(0), b = drawing(7);
    const step = [...b.arrows.values()].find((x) => x.step)!;
    // (a role names an atom only to mean the structure it is in)
    const other = [...b.fragmentOf(Number(step.step!.products[0].slice(1)))].at(-1)!;
    expect(step.step!.products).not.toEqual([`a${other}`]);
    b.bulk(() => b.updateArrow(step.id, { step: { ...step.step!, products: [`a${other}`] } }));
    expect(real(compareDrawings(d, b))).toEqual([]);
    expect(real(compareDrawings(b, d))).toEqual([]);
  });

  it('lists a link to something the file lost, and shows the numbers as the open drawing has them', () => {
    const d = drawing(0), b = drawing(7);
    const gone = [...b.captions.values()].find((c) => c.runs[0].text === 'rt')!;
    b.bulk(() => {
      b.removeCaption(gone.id);
      const r = [...b.arrows.values()].find((x) => x.step)!;
      b.updateArrow(r.id, { step: { ...r.step!, below: [] } });
    });
    const diffs = real(compareDrawings(d, b));
    const mine = [...d.captions.values()].find((c) => c.runs[0].text === 'rt')!;
    expect(diffs).toContainEqual(expect.objectContaining({ field: 'step.below', before: `["c${mine.id}"]`, after: '[]' }));
    expect(diffs).toContainEqual(expect.objectContaining({ kind: 'lost', what: expect.stringContaining('rt') }));
  });

  it('compares a damaged value of the wrong type without failing', () => {
    const d = drawing(0), b = drawing(7);
    const r = [...d.arrows.values()].find((x) => x.step)!;
    d.bulk(() => d.updateArrow(r.id, { step: 5, morph: [1] } as unknown as Partial<Arrow>));
    expect(real(compareDrawings(d, b)).map((x) => x.field).sort()).toEqual(['morph', 'step']);
  });
});
