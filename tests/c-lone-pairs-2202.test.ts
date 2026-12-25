// @vitest-environment jsdom
//
// Mechanism arrows, lone pairs and dative bonds (coordinators #2202): one test for each fix. Drawings are made here.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Shape } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { angleOf, dist, distToSegment, fromAngle, type Vec } from '../src/geom';
import { plainMeasure } from '../src/chem/reaction';
import { isLonePair, pairsOn, placedSign, pushArrow, pushPins, type PushArrow, type PushEnd } from '../src/chem/mechanism';
import { drawPairs } from '../src/chem/lone-pairs';
import { chargesByAtoms, chargeSpot } from '../src/chem/charge-signs';
import { productDrawing, readPushes } from '../src/chem/push-electrons';
import { removableHydrogens } from '../src/chem/hydrogens';
import { joinBonds } from '../src/chem/join';
import { labelTip, labelTipBonds, labelTipJoins } from '../src/chem/label-tip';
import { metalEnds } from '../src/chem/later-joins';
import { makePin } from '../src/chem/pins';
import { molfileToSave } from '../src/io/chem-formats';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
window.requestAnimationFrame = () => 0;
beforeAll(() => {
  const noop = () => undefined;
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
      : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : noop),
    set: () => true,
  });
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
});
beforeEach(() => { document.body.innerHTML = ''; });
let last: Editor | null = null;
afterEach(() => { if (last) last.paused = true; });

const L = new Doc().style.bondLength;
const mid = (s: Shape): Vec => ({ x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 });
const CURVED = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 } as const;
const signs = (doc: Doc) => [...doc.shapes.values()].filter((s) => /Plus|Minus/.test(s.symbol ?? ''));
function editor(doc: Doc): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  document.body.append(host); host.append(scene, overlay);
  last = new Editor(doc, new Renderer(scene, overlay), host);
  last.paused = true;
  return last;
}

describe('Show/Hide Lone Pairs', () => {
  /** Protonated methanol, CH3–OH2⁺ (a level bond, the label to its right), its + in its label. */
  const oxonium = () => {
    const doc = new Doc();
    const o = doc.edit('b', () => {
      const c = doc.addAtom(100, 100), x = doc.addAtom(100 + L, 100, 8, { charge: 1 });
      doc.addBond(c.id, x.id);
      return x.id;
    });
    return { doc, o };
  };

  it('puts a charge back in its label when the pairs it made way for are hidden', () => {
    const { doc, o } = oxonium(), ed = editor(doc);
    ed.toggleLonePairs();
    expect(signs(doc)).toHaveLength(1);
    expect(doc.atoms.get(o)!.hideCharge).toBe(true);
    ed.toggleLonePairs();
    expect(signs(doc)).toHaveLength(0);
    expect(doc.atoms.get(o)!.hideCharge).toBeFalsy();
    // (in the one step)
    doc.undo();
    expect(signs(doc)).toHaveLength(1);
    expect(pairsOn(doc, o).filter(isLonePair)).toHaveLength(1);
  });

  it.each([
    ['moved', (doc: Doc, s: Shape) => doc.updateShape(s.id, { x1: s.x1 + 3, x2: s.x2 + 3 })],
    ['recolored', (doc: Doc, s: Shape) => doc.updateShape(s.id, { color: '#c00000' })],
    ['resized', (doc: Doc, s: Shape) => doc.updateShape(s.id, { x1: s.x1 - 1, y1: s.y1 - 1, x2: s.x2 + 1, y2: s.y2 + 1 })],
  ])('leaves a sign that was %s by hand', (_how, change) => {
    const { doc, o } = oxonium(), ed = editor(doc);
    ed.toggleLonePairs();
    doc.edit('by hand', () => change(doc, signs(doc)[0]));
    const was = structuredClone(signs(doc));
    expect(ed.toggleLonePairs()).toBe('1 lone pair hidden.');
    expect(signs(doc)).toEqual(was);
    expect(doc.atoms.get(o)!.hideCharge).toBe(true);
  });
});

describe('Draw Next Intermediate and a charge sign placed by hand', () => {
  const push = (doc: Doc, a: PushArrow): number => doc.edit('arrow', () => doc.addArrow({ ...CURVED, tail: a.tail, head: a.head, sweep: a.sweep, ...(a.bez ? { bez: a.bez } : {}), pin: pushPins(doc, a) }).id);
  /**
   * A 2-aza-Cope rearrangement of an iminium ion (Overman, Acc. Chem. Res. 1992, 25, 352): the N keeps its + while its
   * π bond goes from one carbon to the other. `sign`: what stands for the +, how far out from the N, and stuck to it or not.
   */
  const azaCope = (symbol: 'Plus' | 'CirclePlus', way: number, out: number, stuck: boolean) => {
    const doc = new Doc();
    const x = doc.edit('b', () => {
      const at = [0, 1, 2, 3, 4, 5].map((k) => { const d = fromAngle((k * Math.PI) / 3); return doc.addAtom(200 + d.x * L, 200 + d.y * L, k === 1 ? 7 : 6, k === 1 ? { charge: 1, hideCharge: true } : {}).id; });
      const orders = [2, 1, 1, 1, 2] as const, bonds = orders.map((o, k) => doc.addBond(at[k], at[k + 1], o).id);
      const n = doc.atoms.get(at[1])!, d = fromAngle(way), c = { x: n.x + d.x * out, y: n.y + d.y * out };
      const s = doc.addShape({ kind: 'symbol', symbol, x1: c.x - 2, y1: c.y - 2, x2: c.x + 2, y2: c.y + 2, color: '#0000ff' });
      if (stuck) doc.updateShape(s.id, { pin: makePin(doc, 'atom', [at[1]], c)! });
      return { at, bonds, c };
    });
    const m = plainMeasure(doc);
    const bond = (id: number): PushEnd => ({ kind: 'bond', id });
    const arrows = ([[bond(x.bonds[0]), { kind: 'gap', a1: x.at[5], a2: x.at[0] }], [bond(x.bonds[4]), bond(x.bonds[3])], [bond(x.bonds[2]), bond(x.bonds[1])]] as [PushEnd, PushEnd][])
      .map(([a, b]) => push(doc, pushArrow(doc, m, a, b)!));
    const next = productDrawing(doc, readPushes(doc, m, arrows.map((id) => doc.arrows.get(id)!)))!;
    return { ...x, doc, next, n: next.atoms.get(x.at[1])! };
  };

  it.each(['Plus', 'CirclePlus'] as const)('leaves it where it is round its atom: %s', (symbol) => {
    const way = (70 * Math.PI) / 180, { doc, next, n, at, c } = azaCope(symbol, way, 0.75 * L, true);
    expect(placedSign(doc, plainMeasure(doc), signs(doc)[0])).toBeNull();
    expect(next.bondBetween(at[1], at[2])!.order).toBe(2);
    expect(n).toMatchObject({ charge: 1, hideCharge: true });
    expect(signs(next)).toHaveLength(1);
    expect(signs(next)[0]).toMatchObject({ symbol, color: '#0000ff' });
    expect(signs(next)[0].pin!.ref[0]).toBe(at[1]);
    const now = mid(signs(next)[0]), was = doc.atoms.get(at[1])!;
    expect(dist({ x: now.x - n.x, y: now.y - n.y }, { x: c.x - was.x, y: c.y - was.y })).toBeLessThan(0.01);
  });

  it('leaves one nudged a little from where the program puts it', () => {
    // no source needed: where the sign is drawn, not what the charge is
    const probe = azaCope('CirclePlus', 0, 0.75 * L, true), m = plainMeasure(probe.doc), id = probe.at[1], n = probe.doc.atoms.get(id)!;
    const spot = chargeSpot(probe.doc, m, id, 4), way = angleOf({ x: spot.x - n.x, y: spot.y - n.y }), out = dist(spot, n) + 0.06 * L;
    const { next, n: now, c, doc, at } = azaCope('CirclePlus', way, out, true), was = doc.atoms.get(at[1])!, s = mid(signs(next)[0]);
    expect(dist({ x: s.x - now.x, y: s.y - now.y }, { x: c.x - was.x, y: c.y - was.y })).toBeLessThan(0.01);
  });

  it('puts one again where a bond of the next drawing would run through it', () => {
    // (the N's sign right on the line to its neighbor)
    const { next, n, at } = azaCope('CirclePlus', (240 * Math.PI) / 180, 0.6 * L, true);
    for (const o of [at[0], at[2]]) if (next.bondBetween(at[1], o)) expect(distToSegment(mid(signs(next)[0]), n, next.atoms.get(o)!)).toBeGreaterThan(2);
  });

  it.each(['Plus', 'CirclePlus'] as const)('takes one along that is stuck to nothing, a bond length out: %s', (symbol) => {
    const { next, n } = azaCope(symbol, (60 * Math.PI) / 180, L, false);
    expect(n).toMatchObject({ charge: 1, hideCharge: true });
    expect(signs(next).map((s) => s.symbol)).toEqual([symbol]);
    expect(dist(mid(signs(next)[0]), n)).toBeCloseTo(L, 3);
  });
});

describe('a drawing with many lone pairs', () => {
  it('gives every atom its own pairs, also after one is hidden', () => {
    const doc = new Doc();
    const os = doc.edit('b', () => Array.from({ length: 60 }, (_, k) => doc.addAtom(100 + (k % 10) * 3 * L, 100 + Math.floor(k / 10) * 3 * L, 8).id));
    doc.edit('pairs', () => { const m = plainMeasure(doc); for (const id of os) drawPairs(doc, m, id, 2); });
    const one = os.map((id) => pairsOn(doc, id).map((s) => s.id));
    expect(one.every((l) => l.length === 2)).toBe(true);
    expect(new Set(one.flat()).size).toBe(120);
    // (a pair moved to another atom, or hidden, is counted anew)
    doc.edit('hide', () => doc.updateShape(one[20][0], { hidden: true }));
    for (let k = 0; k < 12; k++) pairsOn(doc, os[k]);
    expect(pairsOn(doc, os[20]).map((s) => s.id)).toEqual([one[20][1]]);
    // (the list is the caller's own)
    pairsOn(doc, os[30]).pop();
    expect(pairsOn(doc, os[30])).toHaveLength(2);
  });
});

describe('a hidden figure', () => {
  it.each(['nothing', 'a bond'])('has no sign, stuck to %s, that moves a charge of the structure beside it', (to) => {
    // (protonated methanol, CH3–OH2⁺, whose + goes from the end of its label to a corner of its O)
    const make = (at?: Vec) => {
      const doc = new Doc();
      const o = doc.edit('b', () => { const x = doc.addAtom(100, 100, 8, { charge: 1 }); doc.addBond(doc.addAtom(100 - L, 100).id, x.id); return x.id; });
      if (at) doc.edit('h', () => {
        const d = fromAngle(angleOf({ x: at.x - 100, y: at.y - 100 })), c = { x: 100 + 0.85 * L * d.x, y: 100 + 0.85 * L * d.y };
        const p = doc.addAtom(c.x + 0.5 * L * d.x, c.y + 0.5 * L * d.y, 8), q = doc.addAtom(p.x + L, p.y, 6);
        doc.addBond(p.id, q.id);
        const s = doc.addShape({ kind: 'symbol', symbol: 'Electron', x1: c.x - 1, y1: c.y - 1, x2: c.x + 1, y2: c.y + 1 });
        if (to === 'a bond') doc.updateShape(s.id, { pin: makePin(doc, 'bond', [p.id, q.id], c)! });
        doc.addShape({ kind: 'rect', x1: 60, y1: 60, x2: 140, y2: 140, energy: {} as never, hidden: true, frame: { atoms: [p.id, q.id], captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: false } } as never);
      });
      doc.edit('charges', () => chargesByAtoms(doc, plainMeasure(doc), [o]));
      return mid(signs(doc)[0]);
    };
    const alone = make();
    expect(make(alone)).toEqual(alone);
  });
});

describe('a free curved arrow on a long bond', () => {
  it('keeps the hydrogen its middle is on', () => {
    const doc = new Doc();
    const h = doc.edit('b', () => {
      const c = doc.addAtom(100, 100), x = doc.addAtom(100 + 4 * L, 100, 1);
      doc.addBond(c.id, x.id); doc.addBond(c.id, doc.addAtom(100 - L, 100).id);
      return x.id;
    });
    expect(removableHydrogens(doc, doc.atoms.keys())).toEqual([h]);
    doc.edit('arrow', () => doc.addArrow({ ...CURVED, tail: { x: 100 + 2 * L, y: 100 }, head: { x: 100 + 2 * L, y: 200 }, sweep: 90 }));
    expect(removableHydrogens(doc, doc.atoms.keys())).toEqual([]);
  });
});

describe('a ring fused at a label’s atom', () => {
  it('keeps its double bond where the label’s other bonds are its later atom’s', () => {
    const doc = new Doc();
    const x = doc.edit('b', () => {
      // (CCH2 with two chlorines on the later carbon, and a benzene)
      const a = doc.addAtom(0, 0, 6, { label: 'CCH2' }), b = doc.addAtom(L, 0), tail = [1, 2, 3, 4].map((k) => doc.addAtom(L * (1 + k), L * (k % 2)).id);
      tail.forEach((id, k) => doc.addBond(k ? tail[k - 1] : b.id, id));
      for (const y of [L, -L]) doc.addBond(a.id, doc.addAtom(-L, y, 17).id, 1, 'solid', { beginAttach: 1 });
      const ring = [0, 1, 2, 3, 4, 5].map((k) => { const d = fromAngle((k * Math.PI) / 3); return doc.addAtom(200 + d.x * L, 200 + d.y * L).id; });
      const bonds = ring.map((id, k) => doc.addBond(id, ring[(k + 1) % 6], k % 2 ? 1 : 2).id);
      return { own: doc.addBond(a.id, b.id).id, ring: bonds[0], a: a.id, b: b.id };
    });
    expect(doc.edit('join', () => joinBonds(doc, x.own, x.ring))).toBe(true);
    expect(doc.bondBetween(x.a, x.b)!.order).toBe(2);
  });
});

describe('an atom with neither label nor bond, drawn as nothing', () => {
  it('takes no room in a drawing being made, as on the page', () => {
    const doc = new Doc(), a = doc.edit('b', () => doc.addAtom(100, 100, 6, { bare: true }));
    expect(plainMeasure(doc).atomBoxes(a)).toEqual([]);
  });
});

describe('a star point of attachment', () => {
  it('has the same outline in a drawing being made as on the page', () => {
    const doc = new Doc();
    const star = doc.edit('b', () => { const a = doc.addAtom(100, 100), s = doc.addAtom(100 + L, 100, 0, { attach: 'Star' }); doc.addBond(a.id, s.id); return s; });
    const ed = editor(doc), shown = (ed as unknown as { measure(): ReturnType<typeof plainMeasure> }).measure(), plain = plainMeasure(doc);
    expect(plain.atomBoxes(star)).toHaveLength(1);
    expect(plain.atomBoxes(star)).toEqual(shown.atomBoxes(star));
    expect(plain.atomInk!(star)).toEqual(shown.atomInk!(star));
  });
});

describe('a dative bond at a label written ligand last', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let RDKit: any;
  beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
  const canon = (text: string): string | null => { const m = RDKit.get_mol(text); if (!m) return null; const s = m.get_smiles(); m.delete(); return s; };
  const draw = (label: string, z: number, from: 'label' | 'acceptor') => {
    const doc = new Doc();
    const a = doc.edit('b', () => { const l = doc.addAtom(0, 0, 6, { label }), m = doc.addAtom(L, 0, z); if (from === 'label') doc.addBond(l.id, m.id, 1, 'dative'); else doc.addBond(m.id, l.id, 1, 'dative'); return l; });
    return { doc, a, mol: () => canon(molfileToSave(doc, [...doc.atoms.keys()]).molblock) };
  };

  // (borane is bonded by the lone pair of the N, O or S: H. C. Brown, Organic Syntheses via Boranes, 1975, on amine and
  // ether boranes; benzylamine–borane is one)
  it.each([['PhCH2NH2', 'B<-NCc1ccccc1'], ['PhCH2OH', 'B<-OCc1ccccc1'], ['PhCH2SMe', 'B<-S(C)Cc1ccccc1'],
    // (an ester's and an amide's on the C=O oxygen, the more basic one: Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., ch. 8 and 10)
    ['PhCO2Me', 'B<-O=C(OC)c1ccccc1'], ['CH3CONH2', 'B<-O=C(C)N'], ['CH3COCH3', 'B<-O=C(C)C']])('gives boron the pair of its N, O or S: %s', (label, want) => {
    const { doc, a, mol } = draw(label, 5, 'label');
    expect(mol()).toBe(canon(want));
    // (the tooltip's bond is at the same atom, not at a carbon of the phenyl)
    const joins = labelTipJoins(doc, a), tip = labelTip(label, labelTipBonds(doc, a), undefined, joins)!;
    expect(joins).toHaveLength(1);
    expect(canon(tip.smiles.replaceAll('*', 'B'))).toBe(canon(want));
  });

  it('leaves the arrow of an oxide on its N or S', () => {
    // (an N-oxide and a sulfoxide, drawn N→O and S→O: IUPAC Recommendations 2008, Graphical representation standards, GR-1.7)
    for (const label of ['HCONMe2', 'MeCOSMe']) {
      const { doc } = draw(label, 8, 'label'), id = [...doc.atoms.values()].find((x) => x.label)!.id;
      expect(metalEnds(doc, id).size, label).toBe(0);
    }
  });
});
