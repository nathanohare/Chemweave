// @vitest-environment jsdom
//
// Dative bonds from a label's own letter (coordinators #2506), and charge signs and lone pairs (#2507). Drawings are made here.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Shape } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { distToSegment, fromAngle, type Vec } from '../src/geom';
import { doubleBondGap } from '../src/style';
import { plainMeasure } from '../src/chem/reaction';
import { isLonePair, pushArrow, pushPins, type PushArrow, type PushEnd } from '../src/chem/mechanism';
import { productDrawing, readPushes } from '../src/chem/push-electrons';
import { joinBonds } from '../src/chem/join';
import { labelTip, labelTipBonds, labelTipJoins } from '../src/chem/label-tip';
import { makePin } from '../src/chem/pins';
import { molfileToSave } from '../src/io/chem-formats';
import { writeCdxml } from '../src/io/cdxml-write';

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

describe('a dative bond from a label', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let RDKit: any;
  beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
  const canon = (text: string): string | null => { const m = RDKit.get_mol(text); if (!m) return null; const s = m.get_smiles(); m.delete(); return s; };
  const draw = (label: string, at: number, z: number, display: 'dative' | 'solid' = 'dative') => {
    const doc = new Doc();
    const a = doc.edit('b', () => { const l = doc.addAtom(0, 0, 6, { label }), m = doc.addAtom(L, 0, z); doc.addBond(l.id, m.id, 1, display, at ? { beginAttach: at } : {}); return l; });
    const joins = labelTipJoins(doc, a);
    return { joins, tip: canon(labelTip(label, labelTipBonds(doc, a), undefined, joins)!.smiles.replaceAll('*', z === 78 ? 'Pt' : z === 8 ? 'O' : 'B')),
      mol: canon(molfileToSave(doc, [...doc.atoms.keys()]).molblock), datives: (writeCdxml(doc).match(/Order="dative"/g) ?? []).length };
  };

  // (the N, O or S gives the pair: H. C. Brown, Organic Syntheses via Boranes, 1975, on amine, ether and sulfide boranes;
  // amines and alcohols as σ-donors to a metal: Miessler, Inorganic Chemistry, 5th ed., ch. 9)
  it.each([['PhCH2NH2', 5, 'B<-NCc1ccccc1'], ['PhCH2OH', 5, 'B<-OCc1ccccc1'], ['PhCH2SMe', 5, 'B<-S(C)Cc1ccccc1']])('drawn from its N, O or S goes from there in the tooltip and the ChemDraw file: %s', (label, at, want) => {
    const got = draw(label, at, 5);
    expect(got.joins).toHaveLength(1);
    expect(got).toMatchObject({ tip: canon(want), mol: canon(want) });
    // (the bond drawn, and the one in the label's own fragment)
    expect(got.datives).toBe(2);
    expect(draw(label, at, 78).joins).toEqual(got.joins);
  });

  // (selenides give boron and metals a pair as sulfides do: Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., ch. 16)
  it.each([['PhCH2SeMe', 0], ['PhCH2SeMe', 5]])('goes from the Se of a selenide: %s at %i', (label, at) => {
    expect(draw(label, at, 5)).toMatchObject({ tip: canon('B<-[Se](C)Cc1ccccc1'), mol: canon('B<-[Se](C)Cc1ccccc1') });
  });

  // (a nitro compound is a donor by its O, as nitromethane is, donor number 2.7: Gutmann, Coord. Chem. Rev. 1976, 18, 225)
  it.each([['MeNO2', 0, 'B<-O=[N+](C)[O-]'], ['PhCH2NO2', 0, 'B<-O=[N+]([O-])Cc1ccccc1'], ['PhCH2NO2', 5, 'B<-O=[N+]([O-])Cc1ccccc1'],
    // (either of two)
    ['O2NCH2CH2NO2', 0, 'B<-O=[N+]([O-])CC[N+](=O)[O-]']])('goes from an O of a nitro compound: %s at %i', (label, at, want) => {
    expect(draw(label, at, 5)).toMatchObject({ tip: canon(want), mol: canon(want) });
  });

  // (Se and Te, and a nitro group, whose donor number is 2.7 against 14 of acetonitrile and 33 of pyridine (Gutmann, as above),
  // only where the label has no N, O, P or S that gives a pair, or where the bond is drawn from them)
  it.each([['PhCH2SeCH2CH2NH2', 0, '*<-NCC[Se]Cc1ccccc1'], ['PhTeCH2CH2NMe2', 0, '*<-N(C)(C)CC[Te]c1ccccc1'], ['NCCH2SeMe', 0, '*<-N#CC[Se]C'], ['PhCH2SeCH2CH2NH2', 5, '*<-[Se](CCN)Cc1ccccc1'],
    ['O2NC6H4NH2', 0, '*<-Nc1ccc([N+](=O)[O-])cc1'], ['O2NCH2CH2NH2', 0, '*<-NCC[N+](=O)[O-]'], ['PhSe(O)Me', 0, '*<-O=[Se](C)c1ccccc1']])('goes from the better donor of two: %s at %i', (label, at, want) => {
    for (const z of [5, 78]) { const w = canon(want.replace('*', z === 5 ? 'B' : '[Pt]')); expect(canon(draw(label, at, z).mol!.replaceAll('H3]', ']')), String(z)).toBe(w); expect(draw(label, at, z).joins, String(z)).toHaveLength(1); }
  });

  it('or a plain line from its own S to a metal, starts there in the tooltip as in the file', () => {
    // (a thioether is an L ligand: Crabtree, The Organometallic Chemistry of the Transition Metals, 6th ed., section 4.2)
    for (const label of ['PhCH2SMe', 'PhCH2SeMe']) expect(draw(label, 5, 78, 'solid').joins, label).toEqual(draw(label, 5, 78).joins);
  });

  it('from a selenide’s arm on a chain gives the Se no hydrogen', () => {
    // (as MeSCH2CH2 on platinum: the S or Se is an L ligand, with no hydrogen on it)
    const doc = new Doc();
    doc.edit('b', () => { const c = doc.addAtom(-L, 0), l = doc.addAtom(0, 0, 6, { label: 'CH2SeMe' }), m = doc.addAtom(L, 0, 78); doc.addBond(c.id, l.id); doc.addBond(l.id, m.id, 1, 'solid', { beginAttach: 3 }); });
    expect(canon(molfileToSave(doc, [...doc.atoms.keys()]).molblock)).not.toMatch(/SeH/);
  });

  // (an N-oxide and a sulfoxide, drawn N→O and S→O: IUPAC Recommendations 2008, Graphical representation standards, GR-1.7)
  it.each([['PhCH2NMe2', 'CN(C)(->O)Cc1ccccc1'], ['PhCH2SMe', 'CS(->O)Cc1ccccc1']])('of an oxide starts in the tooltip where the file has it: %s', (label, want) => {
    expect(draw(label, 0, 8)).toMatchObject({ tip: canon(want), mol: canon(want) });
  });
});

describe('Draw Next Intermediate and a charge sign placed by hand', () => {
  const push = (doc: Doc, a: PushArrow): number => doc.edit('arrow', () => doc.addArrow({ ...CURVED, tail: a.tail, head: a.head, sweep: a.sweep, ...(a.bez ? { bez: a.bez } : {}), pin: pushPins(doc, a) }).id);
  /**
   * A 2-aza-Cope rearrangement of an iminium ion (Overman, Acc. Chem. Res. 1992, 25, 352): the N keeps its + while its
   * π bond goes from one carbon to the other. `sign`: what stands for the +, how far out from the N, and stuck to it or not.
   */
  const azaCope = (symbol: 'Plus' | 'CirclePlus', way: number, out: number, stuck: boolean, more: (doc: Doc, at: number[], c: Vec, sign: number) => void = () => {}, half = 2, hydroxy = false) => {
    const doc = new Doc();
    const x = doc.edit('b', () => {
      // (an OH on the N, the first atom of the drawing)
      const oh = hydroxy ? doc.addAtom(200 + L, 200 + 1.7320508 * L, 8).id : 0;
      const at = [0, 1, 2, 3, 4, 5].map((k) => { const d = fromAngle((k * Math.PI) / 3); return doc.addAtom(200 + d.x * L, 200 + d.y * L, k === 1 ? 7 : 6, k === 1 ? { charge: 1, hideCharge: true } : {}).id; });
      const orders = [2, 1, 1, 1, 2] as const, bonds = orders.map((o, k) => doc.addBond(at[k], at[k + 1], o).id);
      if (oh) doc.addBond(oh, at[1]);
      const n = doc.atoms.get(at[1])!, d = fromAngle(way), c = { x: n.x + d.x * out, y: n.y + d.y * out };
      const s = doc.addShape({ kind: 'symbol', symbol, x1: c.x - half, y1: c.y - half, x2: c.x + half, y2: c.y + half, color: '#0000ff' });
      if (stuck) doc.updateShape(s.id, { pin: makePin(doc, 'atom', [at[1]], c)! });
      more(doc, at, c, s.id);
      return { at, bonds, c };
    });
    const m = plainMeasure(doc);
    const bond = (id: number): PushEnd => ({ kind: 'bond', id });
    const arrows = ([[bond(x.bonds[0]), { kind: 'gap', a1: x.at[5], a2: x.at[0] }], [bond(x.bonds[4]), bond(x.bonds[3])], [bond(x.bonds[2]), bond(x.bonds[1])]] as [PushEnd, PushEnd][])
      .map(([a, b]) => push(doc, pushArrow(doc, m, a, b)!));
    const next = productDrawing(doc, readPushes(doc, m, arrows.map((id) => doc.arrows.get(id)!)))!;
    return { ...x, doc, next, n: next.atoms.get(x.at[1])! };
  };

  const toNext = Math.atan2(Math.sin(2 * Math.PI / 3) - Math.sin(Math.PI / 3), Math.cos(2 * Math.PI / 3) - Math.cos(Math.PI / 3));

  it('does not leave it on the second line of a new double bond', () => {
    // (clear of the bond while it was single, on either side of it)
    for (const side of [1, -1]) {
      const gap = doubleBondGap(new Doc().style), { next, at, n } = azaCope('CirclePlus', toNext + side * Math.atan2(2 + 0.05 * L + 0.4 * gap, 0.49 * L), Math.hypot(2 + 0.05 * L + 0.4 * gap, 0.49 * L), true);
      expect(next.bondBetween(at[1], at[2])!.order).toBe(2);
      expect(distToSegment(mid(signs(next)[0]), n, next.atoms.get(at[2])!), String(side)).toBeGreaterThan(2 + gap);
    }
  });

  it('does not leave it on a symbol that is there', () => {
    const { next } = azaCope('CirclePlus', 0, 0.7 * L, true, (doc, at, c) => {
      const s = doc.addShape({ kind: 'symbol', symbol: 'LonePair', x1: c.x - 2, y1: c.y, x2: c.x + 2, y2: c.y });
      doc.updateShape(s.id, { pin: makePin(doc, 'atom', [doc.neighbors(at[1]).find((q) => q.z === 8)!.id], c)! });
    }, 2, true);
    const s = mid(signs(next)[0]), e = mid([...next.shapes.values()].find((x) => x.symbol === 'LonePair')!);
    expect(Math.hypot(s.x - e.x, s.y - e.y)).toBeGreaterThan(2.5);
  });

  it('nor on the dots of one a little beside it', () => {
    for (const off of [1, 2]) {
      const { next } = azaCope('CirclePlus', 0, 0.7 * L, true, (doc, at, c) => {
        const s = doc.addShape({ kind: 'symbol', symbol: 'LonePair', x1: c.x - 2, y1: c.y + off, x2: c.x + 2, y2: c.y + off });
        doc.updateShape(s.id, { pin: makePin(doc, 'atom', [doc.neighbors(at[1]).find((q) => q.z === 8)!.id], c)! });
      }, 2, true);
      const s = mid(signs(next)[0]), e = mid([...next.shapes.values()].find((x) => x.symbol === 'LonePair')!);
      expect(Math.hypot(s.x - e.x, s.y - e.y), String(off)).toBeGreaterThan(3);
    }
  });

  it('does not take the plus of a scheme for it, nor any for an atom whose own is hidden', () => {
    const way = (60 * Math.PI) / 180;
    const { next } = azaCope('Plus', way, L, false, undefined, 0.45 * L);
    expect(signs(next).map((s) => s.x2 - s.x1 < 0.5 * L)).toEqual([true]);
    const own = azaCope('CirclePlus', way + 0.4, 0.75 * L, true, (doc, at, c, sign) => {
      doc.updateShape(sign, { hidden: true });
      const n = doc.atoms.get(at[1])!, d = fromAngle(way - 0.5);
      doc.addShape({ kind: 'symbol', symbol: 'Plus', x1: n.x + d.x * L - 2, y1: n.y + d.y * L - 2, x2: n.x + d.x * L + 2, y2: n.y + d.y * L + 2, color: '#00ff00' });
    });
    expect(signs(own.next).filter((s) => s.color === '#00ff00')).toEqual([]);
  });
});

describe('a curved arrow to the O of a C=O', () => {
  it('goes round a charge sign that shows, not round one of a hidden figure', () => {
    const draw = (at: number, way: 'none' | 'shown' | 'hidden' | 'bond') => {
      const doc = new Doc();
      const pi = doc.edit('b', () => {
        const c = doc.addAtom(100, 100), o = doc.addAtom(100, 100 - L, 8), d = fromAngle((at * Math.PI) / 12), p = { x: o.x + 0.6 * L * d.x, y: o.y + 0.6 * L * d.y };
        doc.addBond(c.id, doc.addAtom(100 - 0.87 * L, 100 + 0.5 * L).id); doc.addBond(c.id, doc.addAtom(100 + 0.87 * L, 100 + 0.5 * L).id);
        if (way !== 'none') {
          const s = doc.addShape({ kind: 'symbol', symbol: 'Plus', x1: p.x - 2, y1: p.y - 2, x2: p.x + 2, y2: p.y + 2, ...(way === 'hidden' ? { ole: { hidden: true } } : {}) } as never);
          if (way === 'bond') {
            const q = doc.addAtom(400, 400), r = doc.addAtom(400 + L, 400);
            doc.addBond(q.id, r.id);
            doc.updateShape(s.id, { pin: makePin(doc, 'bond', [q.id, r.id], p)! });
            doc.addShape({ kind: 'rect', x1: 390, y1: 390, x2: 420, y2: 410, energy: {} as never, hidden: true, frame: { atoms: [q.id, r.id], captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: false } } as never);
          }
        }
        return { bond: doc.addBond(c.id, o.id, 2).id, o: o.id };
      });
      const a = pushArrow(doc, plainMeasure(doc), { kind: 'bond', id: pi.bond }, { kind: 'atom', id: pi.o })!;
      return { tail: a.tail, head: a.head, sweep: a.sweep };
    };
    const none = draw(0, 'none'), moved = Array.from({ length: 24 }, (_, k) => k).filter((k) => JSON.stringify(draw(k, 'shown')) !== JSON.stringify(none));
    expect(moved.length).toBeGreaterThan(0);
    for (const k of moved) for (const way of ['hidden', 'bond'] as const) expect(draw(k, way), `${way} ${k}`).toEqual(none);
  });
});

describe('Show/Hide Lone Pairs with more than 5,000 atoms selected', () => {
  it('puts a charge back in its label too', () => {
    const doc = new Doc();
    const o = doc.edit('b', () => {
      const c = doc.addAtom(100, 100), x = doc.addAtom(100 + L, 100, 8, { charge: 1 });
      doc.addBond(c.id, x.id);
      for (let k = 0; k < 5000; k++) doc.addAtom(100 + (k % 100) * 3 * L, 300 + Math.floor(k / 100) * 3 * L);
      return x.id;
    });
    const ed = editor(doc);
    ed.toggleLonePairs();
    expect(signs(doc)).toHaveLength(1);
    ed.sel.atoms = new Set(doc.atoms.keys());
    ed.toggleLonePairs();
    expect([...doc.shapes.values()].filter(isLonePair)).toEqual([]);
    expect(signs(doc)).toEqual([]);
    expect(doc.atoms.get(o)!.hideCharge).toBeFalsy();
  }, 30000);
});

describe('a ring fused at a label’s later atom', () => {
  it('has the moved ring’s double bond there, which that atom has room for', () => {
    const doc = new Doc();
    const x = doc.edit('b', () => {
      // (CCH with two chlorines on its first carbon, joined on by its CH; and a benzene)
      const a = doc.addAtom(0, 0, 6, { label: 'CCH' }), b = doc.addAtom(L, 0), tail = [1, 2, 3, 4].map((k) => doc.addAtom(L * (1 + k), L * (k % 2)).id);
      tail.forEach((id, k) => doc.addBond(k ? tail[k - 1] : b.id, id));
      for (const y of [L, -L]) doc.addBond(a.id, doc.addAtom(-L, y, 17).id);
      const ring = [0, 1, 2, 3, 4, 5].map((k) => { const d = fromAngle((k * Math.PI) / 3); return doc.addAtom(200 + d.x * L, 200 + d.y * L).id; });
      const bonds = ring.map((id, k) => doc.addBond(id, ring[(k + 1) % 6], k % 2 ? 1 : 2).id);
      return { own: doc.addBond(a.id, b.id, 1, 'solid', { beginAttach: 1 }).id, ring: bonds[0], a: a.id, b: b.id };
    });
    expect(doc.edit('join', () => joinBonds(doc, x.own, x.ring))).toBe(true);
    expect(doc.bondBetween(x.a, x.b)!.order).toBe(2);
  });
});

describe('a star point of attachment with a margin of its own', () => {
  it('has the same outline in a drawing being made as on the page', () => {
    const doc = new Doc();
    const star = doc.edit('b', () => { const a = doc.addAtom(100, 100), s = doc.addAtom(100 + L, 100, 0, { attach: 'Star', marginWidth: 5 }); doc.addBond(a.id, s.id); return s; });
    const shown = editor(doc).measure();
    expect(plainMeasure(doc).atomBoxes(star)).toEqual(shown.atomBoxes(star));
  });
});
