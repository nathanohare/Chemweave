// @vitest-environment jsdom
//
// Reaction animations and circled charges. A charge drawn as a separate circled sign (⊕, ⊖, or a
// radical-ion sign) is left off the atom's label, so an animation that leaves out the sign showed
// no charge at all. The scheme is the Menshutkin reaction, trimethylamine and methyl iodide to
// tetramethylammonium iodide (Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., Oxford,
// 2012): the nitrogen of the product carries +1. (The iodide, a lone atom, is not part of the
// animation's structures, so it is left out here.)

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { planOf } from '../src/morph/clip';
import { sceneOf } from '../src/morph/scene';
import { schemeCopy } from '../src/morph/scheme-clip';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';

const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
const arial = (fn: () => void) => () => withMeasure((t, s) => arialWidth(t, s), fn);

function menshutkin(pinned: boolean) {
  const doc = new Doc();
  const B = doc.style.bondLength, lw = doc.style.lineWidth;
  return doc.edit('build', () => {
    const at = (x: number, y: number, z = 6) => doc.addAtom(x * B, y * B, z).id;
    const star = (n: number, cx: number, k: number) => {
      const ms: number[] = [];
      for (let i = 0; i < k; i++) { const a = (2 * Math.PI * i) / k + 0.3; const m = at(cx + Math.cos(a), Math.sin(a)); doc.addBond(n, m); ms.push(m); }
      return ms;
    };
    const amine = at(0, 0, 7);
    star(amine, 0, 3);
    doc.addCaption({ x: 1.8 * B, y: 4, runs: [{ text: '+' }], justify: 'left' });
    const me = at(3, 0), iodo = at(4, 0, 53);
    doc.addBond(me, iodo);
    doc.addArrow({ tail: { x: 5.5 * B, y: 0 }, head: { x: 9 * B, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: lw * 10, headWidth: lw * 2.5 });
    const ammonium = at(11, 0, 7);
    star(ammonium, 11, 4);
    doc.updateAtom(ammonium, { charge: 1, hideCharge: true });
    // the ⊕ beside the nitrogen, stuck to it or not (one not stuck may be stuck when added)
    const p = { x: 11.5 * B, y: -0.7 * B };
    const plus = doc.addShape({ kind: 'symbol', symbol: 'CirclePlus', x1: p.x - 3, y1: p.y - 3, x2: p.x + 3, y2: p.y + 3, ...(pinned ? { pin: { on: 'atom' as const, ref: [ammonium], at: { x: 0.5, y: -0.7 }, hand: 1, was: p } } : {}) });
    return { doc, amine, ammonium, plus: plus.id };
  });
}

describe('animations keep circled charges', () => {
  it('Whole Scheme copies the circled signs with the structures', arial(() => {
    for (const pinned of [true, false]) {
      const { doc, plus } = menshutkin(pinned);
      const copy = schemeCopy(doc, planOf(doc));
      expect([...copy.shapes.values()].filter((s) => s.kind === 'symbol').map((s) => s.symbol), `pinned ${pinned}`).toEqual(['CirclePlus']);
      expect(copy.shapes.has(plus)).toBe(true);
    }
  }));

  it('Whole Scheme copies a sign stuck to a copied atom whatever else its pin names', arial(() => {
    const { doc, ammonium, plus } = menshutkin(true);
    // (the pin's other atoms set only its direction: one of them no longer in the scheme)
    const lone = doc.edit('lone', () => doc.addAtom(-40 * doc.style.bondLength, 0, 6).id);
    // (put in as a file read gives it: a change to the drawing frames such a pin afresh by an atom still bonded)
    doc.bulk(() => { const s = doc.shapes.get(plus)!; doc.updateShape(plus, { pin: { ...s.pin!, ref: [ammonium, lone] } }); });
    expect(doc.shapes.get(plus)!.pin!.ref).toEqual([ammonium, lone]);
    expect(schemeCopy(doc, planOf(doc)).shapes.has(plus)).toBe(true);
    // (a change by hand frames it by atoms bonded to its own, where it is, and it is copied still)
    const at = { ...doc.shapes.get(plus)! };
    doc.edit('pin', () => { const s = doc.shapes.get(plus)!; doc.updateShape(plus, { pin: { ...s.pin!, ref: [ammonium, lone] } }); });
    const now = doc.shapes.get(plus)!;
    expect(now.pin!.ref[0]).toBe(ammonium);
    expect(now.pin!.ref).not.toContain(lone);
    expect([now.x1, now.y1, now.x2, now.y2]).toEqual([at.x1, at.y1, at.x2, at.y2]);
    expect(schemeCopy(doc, planOf(doc)).shapes.has(plus)).toBe(true);
  }));

  it('Morph shows the charge of an atom whose sign is circled', arial(() => {
    const { doc, ammonium } = menshutkin(true);
    const r = new Renderer(noCanvas, noCanvas);
    const sc = sceneOf(doc, [ammonium, ...doc.neighbors(ammonium).map((a) => a.id)], r);
    expect(sc.nodes.get(String(ammonium))!.charge?.value).toBe(1);
    expect(sc.nodes.get(String(ammonium))!.label?.shown).toBe('N');
    // the label on the drawing itself still leaves the charge to the circled sign
    expect(r.atomInfo(doc, doc.atoms.get(ammonium)!).layout?.charge).toBeUndefined();
  }));
});
