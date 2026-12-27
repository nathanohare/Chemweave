// @vitest-environment jsdom
//
// Animate Reaction's own pairing of atoms where one group of a centre is replaced, however the product is drawn, and with
// a line set by hand to slide (nathanohare/chemweavecoordinators#1806). The reactions are textbook ones (Clayden,
// Greeves and Warren, Organic Chemistry, 2nd ed.: an acid made into a ketone or its chloride, a bromide into its nitrile,
// trimethyl phosphate into triethyl phosphate, chloroacetate into glycolate), drawn here.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { resolve, type StepConfig } from '../src/morph/mapping';
import { buildSteps, planOf } from '../src/morph/clip';
import { sceneOf } from '../src/morph/scene';

const none = { getContext: () => null } as unknown as HTMLCanvasElement;
const arial = (fn: () => void) => () => withMeasure((t, s) => arialWidth(t, s), fn);

/** A group on a centre: an element or a label, its direction in degrees, its bond order, its charge and what is on it. */
interface On { z: number; dir: number; label?: string; order?: number; charge?: number; on?: On[] }
/** The product as drawn beside the start, then turned and flipped. */
const WAYS = [[0, 1], [60, 1], [120, 1], [180, 1], [-120, 1], [0, -1], [180, -1]] as const;

/** Both structures drawn, the product turned and flipped, and the step's pairing: for each start atom the place of its partner in the product, -1 for none, in the order they are given. */
function pairing(z: number, from: On[], to: On[], turn: number, flip: number, slide?: [[number, number], [number, number]]) {
  const doc = new Doc(), L = doc.style.bondLength;
  const draw = (x: number, on: On[], turned: number, flipped: number): number[] => doc.edit('scheme', () => {
    const out = [doc.addAtom(x * L, 0, z).id];
    const put = (at: number, list: On[]): void => {
      const { x: px, y: py } = doc.atoms.get(at)!;
      for (const g of list) {
        const a = (g.dir * flipped + turned) * Math.PI / 180, id = doc.addAtom(px + Math.cos(a) * L, py + Math.sin(a) * L, g.z).id;
        if (g.label || g.charge) doc.updateAtom(id, { ...(g.label ? { label: g.label } : {}), ...(g.charge ? { charge: g.charge } : {}) });
        doc.addBond(at, id, (g.order ?? 1) as 1 | 2 | 3);
        out.push(id);
        if (g.on) put(id, g.on);
      }
    };
    put(out[0], on);
    return out;
  });
  const a = draw(0, from, 0, 1), b = draw(12, to, turn, flip), ren = new Renderer(none, none);
  const A = sceneOf(doc, doc.fragmentOf(a[0]), ren), B = sceneOf(doc, doc.fragmentOf(b[0]), ren), k = (i: number) => String(a[i]);
  const cfg: StepConfig = slide ? { slides: [[[k(slide[0][0]), k(slide[0][1])], [k(slide[1][0]), k(slide[1][1])]]] } : {};
  const { nmap, bmap } = resolve(cfg, A, B);
  return { to: a.map((id) => b.indexOf(Number(nmap.get(String(id)) ?? -1))), broken: A.bonds.size - bmap.size, formed: B.bonds.size - bmap.size };
}

const oxo: On = { z: 8, dir: -90, order: 2 }, methyl: On = { z: 6, dir: 150 }, ethyl: On = { z: 6, dir: 150, on: [{ z: 6, dir: 210 }] };

describe('Animate Reaction: which atom becomes which', () => {
  it('never turns an oxygen into a carbon: the acid loses its OH and gains a CH3', arial(() => {
    for (const [turn, flip] of WAYS) {
      const what = `${turn} ${flip}`;
      const acetone = pairing(6, [methyl, oxo, { z: 8, dir: 30 }], [methyl, oxo, { z: 6, dir: 30 }], turn, flip);
      expect([acetone.to[0], acetone.to[2], acetone.to[3], acetone.broken, acetone.formed], what).toEqual([0, 2, -1, 1, 1]);
      const butanone = pairing(6, [ethyl, oxo, { z: 8, dir: 30 }], [ethyl, oxo, { z: 6, dir: 30 }], turn, flip);
      expect([butanone.to, butanone.broken, butanone.formed], what).toEqual([[0, 1, 2, 3, -1], 1, 1]);
      const chloride = pairing(6, [ethyl, oxo, { z: 8, dir: 30 }], [ethyl, oxo, { z: 17, dir: 30 }], turn, flip);
      expect([chloride.to, chloride.broken, chloride.formed], what).toEqual([[0, 1, 2, 3, -1], 1, 1]);
      // (2-bromopropane and its nitrile: the C–Br bond breaks, a C–C bond forms)
      const nitrile = pairing(6, [methyl, { z: 6, dir: 30 }, { z: 35, dir: -90 }], [methyl, { z: 6, dir: 30 }, { z: 6, dir: -90, on: [{ z: 7, dir: -90, order: 3 }] }], turn, flip);
      expect([nitrile.to[0], nitrile.to[3], nitrile.broken, nitrile.formed], what).toEqual([0, -1, 1, 2]);
    }
  }));
  it('puts the new group where the old one was, on a ring or at the end of a chain', arial(() => {
    for (const [turn, flip] of WAYS) {
      // (methoxymethyl bromide → methoxyacetonitrile, drawn from the oxygen: the CH3 stays a CH3)
      const chain = pairing(8, [methyl, { z: 6, dir: 30, on: [{ z: 35, dir: -30 }] }], [methyl, { z: 6, dir: 30, on: [{ z: 6, dir: -30, on: [{ z: 7, dir: -30, order: 3 }] }] }], turn, flip);
      expect(chain.to, `${turn} ${flip}`).toEqual([0, 1, 2, -1]);
      // (bromobenzene → benzonitrile, upright or upside down: the CN is on the carbon that held the Br)
      if (turn % 180) continue;
      const doc = new Doc(), L = doc.style.bondLength, ren = new Renderer(none, none);
      const ring = (x: number, out: number[], turned: number, flipped: number): number[] => doc.edit('scheme', () => {
        const at = (dir: number, r: number) => { const a = (dir * flipped + turned) * Math.PI / 180; return [x * L + Math.cos(a) * r * L, Math.sin(a) * r * L] as const; };
        const ids = [0, 1, 2, 3, 4, 5].map((i) => doc.addAtom(...at(i * 60, 1), 6).id);
        ids.forEach((id, i) => doc.addBond(id, ids[(i + 1) % 6], i % 2 ? 2 : 1));
        out.forEach((z, i) => { ids.push(doc.addAtom(...at(0, i + 2), z).id); doc.addBond(ids[i ? 5 + i : 0], ids[6 + i], i ? 3 : 1); });
        return ids;
      });
      const a = ring(0, [35], 0, 1), b = ring(12, [6, 7], turn, flip), { nmap } = resolve({}, sceneOf(doc, a, ren), sceneOf(doc, b, ren));
      expect([nmap.get(String(a[0])), nmap.get(String(a[6]))], `${turn} ${flip}`).toEqual([String(b[0]), undefined]);
    }
  }));
  it('keeps the oxygens of a carboxylate drawn in its other form where they are', arial(() => {
    // (ClCH2CO2⁻ → HOCH2CO2⁻, the C=O and the C–O⁻ drawn the other way round in the product)
    const from: On[] = [{ z: 6, dir: 150, on: [{ z: 17, dir: 210 }] }, oxo, { z: 8, dir: 30, charge: -1 }];
    const other: On[] = [{ z: 6, dir: 150, on: [{ z: 8, dir: 210 }] }, { z: 8, dir: -90, charge: -1 }, { z: 8, dir: 30, order: 2 }];
    expect(pairing(6, from, other, 0, 1)).toEqual({ to: [0, 1, -1, 3, 4], broken: 1, formed: 1 });
    // (nitromethane → nitroethane, its N=O and N–O⁻ the other way round)
    expect(pairing(7, [methyl, oxo, { z: 8, dir: 30, charge: -1 }], [ethyl, { z: 8, dir: -90, charge: -1 }, { z: 8, dir: 30, order: 2 }], 0, 1).to).toEqual([0, 1, 3, 4]);
    // (the minus typed in the label, O- or O⁻)
    for (const label of ['O-', 'O−', 'O⁻']) {
      const typed = (list: On[]): On[] => list.map((g) => (g.charge ? { z: 8, dir: g.dir, label } : g));
      expect(pairing(6, typed(from), typed(other), 0, 1), label).toEqual({ to: [0, 1, -1, 3, 4], broken: 1, formed: 1 });
    }
    // (sulfate → hydrogensulfate, only turned: the S=O bonds stay double)
    const sulfate = (last: On): On[] => [{ z: 8, dir: 0, order: 2 }, { z: 8, dir: 90, order: 2 }, { z: 8, dir: 180, charge: -1 }, last];
    const turned = pairing(16, sulfate({ z: 8, dir: 270, charge: -1 }), sulfate({ z: 8, dir: 270 }), 60, 1);
    expect([turned.to[0], ...turned.to.slice(1, 3).sort(), ...turned.to.slice(3).sort()]).toEqual([0, 1, 2, 3, 4]);
    // (an acid that loses its H does keep its C=O: the O⁻ is the OH's)
    expect(pairing(6, [methyl, oxo, { z: 8, dir: 30 }], [methyl, { z: 8, dir: -90, charge: -1 }, { z: 8, dir: 30, order: 2 }], 0, 1).to).toEqual([0, 1, 3, 2]);
  }));
  it('makes each OMe of trimethyl phosphate an OEt, however the product is turned', arial(() => {
    const three = (label: string): On[] => [oxo, ...[0, 90, 180].map((dir) => ({ z: 8, dir, label }))];
    for (const [turn, flip] of WAYS) {
      const { to, broken, formed } = pairing(15, three('OMe'), three('OEt'), turn, flip);
      expect([to[0], to[1], [...to].sort(), broken, formed], `${turn} ${flip}`).toEqual([0, 1, [0, 1, 2, 3, 4], 0, 0]);
    }
  }));
  it('also with a line set by hand to slide, which goes to a double bond or a new one', arial(() => {
    // (but-3-enoic acid → crotonyl chloride: the C=C moves one bond along)
    const from: On[] = [{ z: 6, dir: 150, on: [{ z: 6, dir: 210, on: [{ z: 6, dir: 150, order: 2 }] }] }, oxo, { z: 8, dir: 30 }];
    const to: On[] = [{ z: 6, dir: 150, on: [{ z: 6, dir: 210, order: 2, on: [{ z: 6, dir: 150 }] }] }, oxo, { z: 17, dir: 30 }];
    for (const [turn, flip] of WAYS) expect(pairing(6, from, to, turn, flip, [[2, 3], [1, 2]]).to, `${turn} ${flip}`).toEqual([0, 1, 2, 3, 4, -1]);
    expect(() => pairing(6, from, to, 0, 1, [[2, 3], [0, 1]])).toThrow('that bond is single in the product too');
  }));
  it('keeps the pairing a slide set by hand was made for: its double bond leaves the bond it slides from', arial(() => {
    // (pent-1-en-3-ol → pent-1-en-3-one, the vinyl drawn where the ethyl was: the C=C slides onto the C–O bond, the old vinyl is the ethyl)
    const vinyl = (dir: number, to: number): On => ({ z: 6, dir, on: [{ z: 6, dir: to, order: 2 }] }), chain = (dir: number, to: number): On => ({ z: 6, dir, on: [{ z: 6, dir: to }] });
    const from: On[] = [vinyl(150, 210), chain(30, -30), { z: 8, dir: -90 }], to: On[] = [chain(150, 210), vinyl(30, -30), oxo];
    expect(pairing(6, from, to, 0, 1, [[1, 2], [0, 5]]).to).toEqual([0, 1, 2, 3, 4, 5]);
    // (with no slide, each group stays what it is)
    expect(pairing(6, from, to, 0, 1).to).toEqual([0, 3, 4, 1, 2, 5]);
  }));
  it('keeps the pairs chosen by hand where a saved slide no longer fits', arial(() => {
    // (4-chlorobut-1-ene → but-2-en-1-ol, the Cl paired with the O by hand, and a slide onto C3–C4, single in both)
    const s = new Doc(), L = s.style.bondLength;
    const chain = (x: number, zs: number[], double: number) => zs.map((z, i) => ({ id: s.addAtom((x + i * 0.87) * L, (i % 2) * 0.5 * L, z).id, i })).map(({ id, i }, _, all) => { if (i) s.addBond(all[i - 1].id, id, i === double ? 2 : 1); return id; });
    const { a, b, arrow } = s.edit('scheme', () => {
      const a = chain(0, [6, 6, 6, 6, 17], 1);
      const arrow = s.addArrow({ tail: { x: 5 * L, y: 0 }, head: { x: 8 * L, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, ctrl: null }).id;
      return { a, b: chain(9, [6, 6, 6, 6, 8], 2), arrow };
    });
    s.edit('Animation Pairing', () => s.updateArrow(arrow, { morph: { pairs: [[a[4], b[4]]], slides: [[[a[0], a[1]], [a[2], a[3]]]] } }));
    const [step] = buildSteps(s, planOf(s), new Renderer(none, none));
    expect(step.error).toContain('single in the product too');
    expect([step.kept, step.map.nmap.get(String(a[4])), step.map.slides.length]).toEqual([true, String(b[4]), 0]);
  }));
});
