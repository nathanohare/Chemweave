// @vitest-environment jsdom
//
// Presentation and Design mediums (energy diagrams, Compare, MO diagrams, Animate Reaction).
// Chemistry used: tetramethylammonium, N(CH3)4+, carries +1 on nitrogen (Clayden, Greeves and
// Warren, Organic Chemistry, 2nd ed., OUP 2012, ch. 5); ethane (C-C) and ethene (C=C) differ in
// their bond order (IUPAC Gold Book, "bond order"); cis- and trans-decalin differ only in their
// ring-fusion hydrogens, both on one face (cis) or one on each (trans) (Clayden, Greeves and
// Warren, ch. 16).

import { describe, expect, it } from 'vitest';
import { Doc, type Contents } from '../src/model';
import { ENERGY_DEFAULTS, putEnergy, type EnergyData } from '../src/design/energy';
import { plainMeasure } from '../src/chem/reaction';
import { slideDifferences, type SlideView } from '../src/deck/compare';
import { fillElectrons, fromAtoms, type MoSpec } from '../src/design/mo';
import { buildSteps, planOf } from '../src/morph/clip';
import { keepMorph } from '../src/ui/animate-dialog';
import { Deck } from '../src/deck/deck';
import { SlideComparePane, viewsOf } from '../src/ui/slide-compare';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';

const energy = (paths: EnergyData['paths']): EnergyData => ({ ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 240, h: 160, paths });

/** Tetramethylammonium with its +1 shown as a circled sign stuck to the nitrogen (not on its label). */
const ammonium = (): Contents => {
  const t = new Doc();
  t.edit('d', () => {
    const n = t.addAtom(0, 0, 7, { charge: 1, hideCharge: true } as never);
    for (let i = 0; i < 4; i++) { const a = (Math.PI * i) / 2 + 0.3; t.addBond(n.id, t.addAtom(26 * Math.cos(a), 26 * Math.sin(a), 6).id, 1); }
    const p = { x: 10, y: -12 };
    t.addShape({ kind: 'symbol', symbol: 'CirclePlus', x1: p.x - 3, y1: p.y - 3, x2: p.x + 3, y2: p.y + 3, pin: { on: 'atom', ref: [n.id], at: { x: 0.4, y: -0.5 }, hand: 1, was: p } });
  });
  return t.contents();
};

describe('energy diagrams', () => {
  it('draws a species\' circled charge with its structure, once through any number of redraws', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const d = energy([{ name: '', color: '#000000', points: [{ label: 'SM', g: 0, drawn: ammonium() }, { label: 'TS', g: 20 }, { label: 'P', g: -5 }] }]);
    const frame = doc.edit('e', () => putEnergy(doc, m, d, { x: 100, y: 100 }));
    const signs = () => [...doc.shapes.values()].filter((s) => s.symbol === 'CirclePlus');
    expect(signs().length).toBe(1);
    // stuck to the drawn nitrogen, and part of the diagram
    const n = [...doc.atoms.values()].find((a) => a.z === 7)!;
    expect(signs()[0].pin?.ref[0]).toBe(n.id);
    expect(doc.shapes.get(frame)!.frame!.shapes).toContain(signs()[0].id);
    for (let i = 0; i < 2; i++) {
      doc.edit('re', () => putEnergy(doc, m, doc.shapes.get(frame)!.energy!, { x: 100, y: 100 }, frame));
      expect(signs().length, `redraw ${i + 1}`).toBe(1);
      expect(doc.atoms.has(signs()[0].pin!.ref[0]), `redraw ${i + 1}`).toBe(true);
    }
  });

  it('keeps a bond changed by hand on a drawn species through a redraw', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    // ethane drawn for the species
    const t = new Doc();
    t.edit('d', () => { const a = t.addAtom(0, 0, 6), b = t.addAtom(26, 0, 6); t.addBond(a.id, b.id, 1); });
    const d = energy([{ name: '', color: '#000000', points: [{ label: 'SM', g: 0, drawn: t.contents() }, { label: 'P', g: -5 }] }]);
    const frame = doc.edit('e', () => putEnergy(doc, m, d, { x: 100, y: 100 }));
    // the C-C bond made double on the diagram (ethene)
    const bond = [...doc.bonds.values()][0];
    doc.edit('double', () => doc.updateBond(bond.id, { order: 2 }));
    // one copy of the species, as edited, through any number of redraws (not the stored ethane drawn on top)
    for (let i = 0; i < 3; i++) {
      doc.edit('re', () => putEnergy(doc, m, doc.shapes.get(frame)!.energy!, { x: 100, y: 100 }, frame));
      expect(doc.atoms.size, `redraw ${i + 1}`).toBe(2);
      expect([...doc.bonds.values()].map((b) => b.order), `redraw ${i + 1}`).toEqual([2]);
    }
    // the diagram's stored structure is ethene now
    expect(doc.shapes.get(frame)!.energy!.paths[0].points[0].drawn!.bonds.map((b) => b.order)).toEqual([2]);
  });

  /** Ethane, as drawn for a species. */
  const ethane = (): Contents => {
    const t = new Doc();
    t.edit('d', () => { const a = t.addAtom(0, 0, 6), b = t.addAtom(26, 0, 6); t.addBond(a.id, b.id, 1); });
    return t.contents();
  };
  /** The bond orders of the structure drawn on the diagram whose atoms sit around `x` (left to right). */
  const ordersNear = (doc: Doc, x: number) => [...doc.bonds.values()].filter((b) => Math.abs(doc.atoms.get(b.a1)!.x - x) < 40).map((b) => b.order);

  it('keeps a bond changed by hand with its own species when two species have the same structure', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const d = energy([{ name: '', color: '#000000', points: [{ label: 'A', g: 0, drawn: ethane() }, { label: 'B', g: 5, drawn: ethane() }, { label: 'P', g: -5 }] }]);
    const frame = doc.edit('e', () => putEnergy(doc, m, d, { x: 100, y: 100 }));
    // (the two copies of ethane, left (A) and right (B))
    const xs = [...new Set([...doc.bonds.values()].map((b) => Math.round(doc.atoms.get(b.a1)!.x)))].sort((p, q) => p - q);
    expect(xs.length).toBe(2);
    const left = [...doc.bonds.values()].find((b) => Math.round(doc.atoms.get(b.a1)!.x) === xs[0])!;
    // A's C-C bond made double on the diagram
    doc.edit('double', () => doc.updateBond(left.id, { order: 2 }));
    for (let i = 0; i < 3; i++) {
      doc.edit('re', () => putEnergy(doc, m, doc.shapes.get(frame)!.energy!, { x: 100, y: 100 }, frame));
      expect(doc.atoms.size, `redraw ${i + 1}`).toBe(4);
      expect(ordersNear(doc, xs[0] + 13), `redraw ${i + 1}: A`).toEqual([2]);
      expect(ordersNear(doc, xs[1] + 13), `redraw ${i + 1}: B`).toEqual([1]);
    }
    const pts = doc.shapes.get(frame)!.energy!.paths[0].points;
    expect(pts[0].drawn!.bonds.map((b) => b.order)).toEqual([2]);
    expect(pts[1].drawn!.bonds.map((b) => b.order)).toEqual([1]);
  });

  it('keeps a copy of a species put on the diagram by hand when the drawn one has a bond changed', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const d = energy([{ name: '', color: '#000000', points: [{ label: 'SM', g: 0, drawn: ethane() }, { label: 'P', g: -5 }] }]);
    const frame = doc.edit('e', () => putEnergy(doc, m, d, { x: 100, y: 100 }));
    const bond = [...doc.bonds.values()][0];
    // (a copy of ethane put on the diagram by hand, away from the drawn one)
    const copy = doc.edit('copy', () => { const a = doc.addAtom(400, 300, 6), b = doc.addAtom(426, 300, 6); doc.addBond(a.id, b.id, 1); return [a.id, b.id]; });
    doc.edit('in', () => { const f = doc.shapes.get(frame)!.frame!; doc.updateShape(frame, { frame: { ...f, atoms: [...f.atoms, copy[0]] } }); });
    doc.edit('double', () => doc.updateBond(bond.id, { order: 2 }));
    for (let i = 0; i < 3; i++) {
      doc.edit('re', () => putEnergy(doc, m, doc.shapes.get(frame)!.energy!, { x: 100, y: 100 }, frame));
      expect(copy.every((c) => doc.atoms.has(c)), `redraw ${i + 1}: the copy stays`).toBe(true);
      expect(doc.atoms.size, `redraw ${i + 1}`).toBe(4);
      expect([...doc.bonds.values()].map((b) => b.order).sort(), `redraw ${i + 1}`).toEqual([1, 2]);
      expect(ordersNear(doc, 413), `redraw ${i + 1}: the copy as put`).toEqual([1]);
    }
  });

  it('keeps an edit with its own pathway when two pathways draw the same structure in one column', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const d = energy([
      { name: 'A', color: '#000000', points: [{ label: 'I', g: 0, drawn: ethane() }, { label: 'P', g: -5 }] },
      { name: 'B', color: '#ff0000', points: [{ label: 'I', g: 30, drawn: ethane() }, { label: 'P', g: -8 }] },
    ]);
    const frame = doc.edit('e', () => putEnergy(doc, m, d, { x: 100, y: 100 }));
    // (pathway A's species is the lower one on the page: its energy is lower)
    const low = [...doc.bonds.values()].sort((p, q) => doc.atoms.get(q.a1)!.y - doc.atoms.get(p.a1)!.y)[0];
    doc.edit('double', () => doc.updateBond(low.id, { order: 2 }));
    for (let i = 0; i < 2; i++) {
      doc.edit('re', () => putEnergy(doc, m, doc.shapes.get(frame)!.energy!, { x: 100, y: 100 }, frame));
      expect(doc.atoms.size, `redraw ${i + 1}`).toBe(4);
      expect([...doc.bonds.values()].sort((p, q) => doc.atoms.get(q.a1)!.y - doc.atoms.get(p.a1)!.y).map((b) => b.order), `redraw ${i + 1}`).toEqual([2, 1]);
    }
    const e = doc.shapes.get(frame)!.energy!;
    expect(e.paths[0].points[0].drawn!.bonds.map((b) => b.order)).toEqual([2]);
    expect(e.paths[1].points[0].drawn!.bonds.map((b) => b.order)).toEqual([1]);
  });

  it('keeps one circled sign when a bond of a species drawn with one is changed by hand', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const d = energy([{ name: '', color: '#000000', points: [{ label: 'SM', g: 0, drawn: ammonium() }, { label: 'P', g: -5 }] }]);
    const frame = doc.edit('e', () => putEnergy(doc, m, d, { x: 100, y: 100 }));
    const bond = [...doc.bonds.values()][0];
    doc.edit('wedge', () => doc.updateBond(bond.id, { display: 'wedge' }));
    for (let i = 0; i < 3; i++) {
      doc.edit('re', () => putEnergy(doc, m, doc.shapes.get(frame)!.energy!, { x: 100, y: 100 }, frame));
      expect(doc.atoms.size, `redraw ${i + 1}`).toBe(5);
      expect([...doc.bonds.values()].filter((b) => b.display === 'wedge').length, `redraw ${i + 1}`).toBe(1);
      expect([...doc.shapes.values()].filter((s) => s.symbol === 'CirclePlus').length, `redraw ${i + 1}`).toBe(1);
    }
  });

  it('keeps a sign stuck by hand to an atom of a drawn species through redraws', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const t = new Doc();
    t.edit('d', () => { const a = t.addAtom(0, 0, 6), b = t.addAtom(26, 0, 6); t.addBond(a.id, b.id, 1); });
    const d = energy([{ name: '', color: '#000000', points: [{ label: 'SM', g: 0, drawn: t.contents() }, { label: 'P', g: -5 }] }]);
    const frame = doc.edit('e', () => putEnergy(doc, m, d, { x: 100, y: 100 }));
    const c = [...doc.atoms.values()][0];
    doc.edit('sign', () => doc.addShape({ kind: 'symbol', symbol: 'CircleMinus', x1: c.x + 4, y1: c.y - 10, x2: c.x + 10, y2: c.y - 4, pin: { on: 'atom', ref: [c.id], at: { x: 7, y: -7 }, hand: 1, was: { x: c.x + 7, y: c.y - 7 } } }));
    const signs = () => [...doc.shapes.values()].filter((s) => s.symbol === 'CircleMinus');
    for (let i = 0; i < 3; i++) {
      doc.edit('re', () => putEnergy(doc, m, doc.shapes.get(frame)!.energy!, { x: 100, y: 100 }, frame));
      expect(signs().length, `redraw ${i + 1}`).toBe(1);
      const on = doc.atoms.get(signs()[0].pin!.ref[0]);
      expect(on, `redraw ${i + 1}`).toBeDefined();
      // (where it was put, on the same carbon)
      expect(on!.x).toBeCloseTo(c.x);
      expect(signs()[0].x1).toBeCloseTo(c.x + 4);
    }
  });
});

describe('Compare: ring-fusion hydrogens drawn as dots and dashes', () => {
  const view = (draw: (d: Doc) => void): SlideView => {
    const d = new Doc();
    d.edit('draw', () => draw(d));
    return { layout: 'blank', contents: d.contents(), notes: '' };
  };
  /** Decalin, two hexagons sharing the bond between atoms 0 and 1, with the fusion hydrogens as marks; `flip` mirrors it. */
  const decalin = (h0: 'dot' | 'dash', h1: 'dot' | 'dash', flip = false) => view((d) => {
    const L = 30, s = flip ? -1 : 1;
    const pt = (x: number, y: number) => ({ x: 300 + s * x, y: 300 + y });
    // the shared bond vertical, at x = 0; each ring's other four atoms to one side
    const f0 = d.addAtom(pt(0, -L / 2).x, pt(0, -L / 2).y, 6, { hDot: h0 } as never);
    const f1 = d.addAtom(pt(0, L / 2).x, pt(0, L / 2).y, 6, { hDot: h1 } as never);
    d.addBond(f0.id, f1.id, 1);
    for (const side of [1, -1]) {
      // a hexagon on the shared bond: its centre to that side, its other atoms at 270, 330, 30 and 90 degrees round it
      const cx = (side * L * Math.sqrt(3)) / 2;
      let prev = f0.id;
      for (const deg of [270, 330, 30, 90]) {
        const t = (deg * Math.PI) / 180, p = pt(cx + side * L * Math.cos(t), L * Math.sin(t));
        const a = d.addAtom(p.x, p.y, 6);
        d.addBond(prev, a.id, 1);
        prev = a.id;
      }
      d.addBond(prev, f1.id, 1);
    }
  });

  it('a dot turned to a dash (cis- to trans-decalin) is a change', () => {
    expect(slideDifferences(decalin('dot', 'dot'), decalin('dot', 'dash'))).toContain('Structure changed');
  });

  it('the same decalin moved or flipped over with its dots turned to dashes is not a change', () => {
    expect(slideDifferences(decalin('dot', 'dot'), decalin('dot', 'dot'))).toEqual([]);
    expect(slideDifferences(decalin('dot', 'dash'), decalin('dash', 'dot', true))).not.toContain('Structure changed');
    // (cis-decalin with both hydrogens up or both down is one molecule, turned over)
    expect(slideDifferences(decalin('dot', 'dot'), decalin('dash', 'dash'))).not.toContain('Structure changed');
  });
});

describe('MO diagrams: a noble gas beside another atom', () => {
  // Valence shells: argon 3s2 3p6, fluorine 2s2 2p5, oxygen 2s2 2p4 (IUPAC Periodic Table of the
  // Elements, 2022; Housecroft and Sharpe, Inorganic Chemistry, 5th ed., Pearson 2018, table 1.3).
  // Fluorine's 2p (-18.65 eV) and oxygen's (-15.85 eV) lie below argon's 3p (-15.82 eV)
  // (Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., Pearson 2014, table 5.2).
  const held = (spec: MoSpec) => Object.fromEntries(spec.levels.filter((l) => l.column === 'middle').map((l) => [`${l.fromSide}:${l.from}`, l.electrons]));

  it('leaves each atom its own electrons, though the other atom\'s orbital lies lower', () => {
    expect(held(fromAtoms('Ar', 'F')!)).toEqual({ 'left:3s': 2, 'left:3p': 6, 'right:2s': 2, 'right:2p': 5 });
    expect(held(fromAtoms('O', 'Ar')!)).toEqual({ 'left:2s': 2, 'left:2p': 4, 'right:3s': 2, 'right:3p': 6 });
  });

  it('fills the electrons again the same way, an added one in the lowest orbital with room', () => {
    const spec = fromAtoms('Ar', 'F')!;
    expect(held(fillElectrons(spec, 15))).toEqual({ 'left:3s': 2, 'left:3p': 6, 'right:2s': 2, 'right:2p': 5 });
    expect(held(fillElectrons(spec, 16))).toEqual({ 'left:3s': 2, 'left:3p': 6, 'right:2s': 2, 'right:2p': 6 });
    expect(held(fillElectrons(spec, 14))).toEqual({ 'left:3s': 2, 'left:3p': 5, 'right:2s': 2, 'right:2p': 5 });
  });
});

describe('Animate Reaction: a step with two products feeding a later step', () => {
  const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
  /** A -> B + C, then B -> D drawn below B (chains of atoms: what the animation follows, not real chemistry). */
  const scheme = () => {
    const doc = new Doc();
    const B = doc.style.bondLength, lw = doc.style.lineWidth;
    const ids = doc.edit('b', () => {
      const mol = (x: number, y: number, zs: number[]) => { const out = zs.map((z, i) => doc.addAtom((x + i * 0.87) * B, (y + (i % 2) * 0.5) * B, z).id); for (let i = 1; i < out.length; i++) doc.addBond(out[i - 1], out[i]); return out; };
      const arrow = (t: { x: number; y: number }, h: { x: number; y: number }) => doc.addArrow({ tail: { x: t.x * B, y: t.y * B }, head: { x: h.x * B, y: h.y * B }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: lw * 10, headWidth: lw * 2.5 });
      const a = mol(0, 0, [6, 6, 8, 6]);
      arrow({ x: 4, y: 0.25 }, { x: 7, y: 0.25 });
      const b = mol(8, 0, [6, 6, 8]);
      doc.addCaption({ x: 11 * B, y: 0.25 * B + 4, runs: [{ text: '+' }], justify: 'left' });
      const c = mol(12, 0, [6]);
      arrow({ x: 9, y: 1.5 }, { x: 9, y: 4.5 });
      const d = mol(8, 5.5, [6, 6, 8, 1]);
      return { a, b, c, d };
    });
    return { doc, ...ids };
  };

  it('shows both products of the first step, then morphs on to the next step\'s product', () => withMeasure((t, z) => arialWidth(t, z), () => {
    const { doc, a, b, c, d } = scheme();
    const plan = planOf(doc);
    expect(plan.groups.map((g) => [...g].sort((x, y) => x - y))).toEqual([a, [...b, ...c], d]);
    for (const s of buildSteps(doc, plan, new Renderer(noCanvas, noCanvas))) expect(s.error).toBeUndefined();
  }));
});

describe('Animate Reaction: pairings of turn steps', () => {
  it('editing the pairing of the second of two turns, shown alone, keeps the first one\'s', () => {
    const doc = new Doc();
    const at: number[] = [];
    doc.edit('x', () => { for (let i = 0; i < 3; i++) at.push(doc.addAtom(i * 100, 0).id); });
    const hooks = { doc: () => doc, setMorph: () => {} } as never;
    // A = B = C: the whole scheme's pairing of A to B, kept on B
    const whole = { groups: [[at[0]], [at[1]], [at[2]]], arrows: [null, null], kinds: ['turn', 'turn'], poses: [null, null, null] } as never;
    keepMorph(hooks, whole, 0, { pairs: [[at[0], at[1]]] });
    // with only B and C selected, B = C is the animation's first step
    const picked = { groups: [[at[1]], [at[2]]], arrows: [null], kinds: ['turn'], poses: [null, null] } as never;
    keepMorph(hooks, picked, 0, { pairs: [[at[1], at[2]]] });
    expect(doc.atoms.get(at[1])!.turnMorph).toEqual({ pairs: [[at[0], at[1]]] });
    expect(doc.atoms.get(at[2])!.turnMorph).toEqual({ pairs: [[at[1], at[2]]] });
  });
});

describe('Compare Presentations', () => {
  /** A deck of Title Only slides with these titles, and on each a text box linking to the slides named in `links`. */
  const deckOf = (titles: string[], links: Record<string, string> = {}, attach = false): Deck => {
    const d = Deck.blank(new Doc());
    if (attach) d.attach();
    for (let i = 1; i < titles.length; i++) d.addSlide('title-content');
    d.editSlides('Fill', titles.map((_, i) => i), (doc, i) => {
      for (const c of [...doc.captions.values()]) if (c.ph === 'title') doc.updateCaption(c.id, { runs: [{ text: titles[i] }] });
      const to = links[titles[i]];
      if (to) doc.addCaption({ x: 100, y: 400, runs: [{ text: 'See also', link: `#slide=${d.slides[titles.indexOf(to)].id}` }], justify: 'left' });
    });
    return d;
  };
  /** Where each slide's link goes, by title. */
  const linksOf = (d: Deck) => Object.fromEntries(viewsOf(d).flatMap((v, i) => {
    const link = v.contents.captions.flatMap((c) => c.runs).find((r) => r.link)?.link;
    const title = d.docOf(i).contents().captions.find((c) => c.ph === 'title')!.runs.map((r) => r.text).join('');
    const n = link ? Number(link.slice('#slide='.length)) : null;
    return link ? [[title, d.slides.find((x) => x.id === n) ? d.docOf(d.slides.findIndex((x) => x.id === n)).contents().captions.find((c) => c.ph === 'title')!.runs.map((r) => r.text).join('') : `missing ${link}`]] : [];
  }));

  it('Accept All keeps the links between slides it brings in, either way round', () => {
    const a = deckOf(['Intro', 'Thanks'], {}, true);
    const b = deckOf(['Intro', 'Scope', 'More scope', 'Thanks'], { Scope: 'More scope', 'More scope': 'Scope' });
    const pane = new SlideComparePane({ deck: () => a, flash: () => {}, changed: () => {} });
    expect(pane.start(a, b, 'Reviewer.pptx')).toBe(2);
    (document.querySelector('.sc-pane:not([hidden]) .sc-bar button') as HTMLButtonElement).click();
    expect(linksOf(a)).toEqual({ Scope: 'More scope', 'More scope': 'Scope' });
    // one Undo takes both back, and Redo puts them back with their links
    a.undo();
    expect(a.slides.length).toBe(2);
    a.redo();
    expect(linksOf(a)).toEqual({ Scope: 'More scope', 'More scope': 'Scope' });
    pane.close();
  });

  it('lists a change of comments, references, canvas keyframes or notes formatting that Accept would bring over', () => {
    const v = (extra: SlideView['extra'], notes = 'Say hello'): SlideView => ({ layout: 'blank', contents: new Doc().contents(), notes, extra });
    const note = { id: 1, x: 10, y: 10, author: 'Researcher', text: 'Check this yield', date: '2026-01-01' } as never;
    expect(slideDifferences(v({}), v({}))).toEqual([]);
    expect(slideDifferences(v({ comments: [note] }), v({}))).toContain('Comments changed');
    // (the same comment numbered otherwise in the other deck is no change)
    expect(slideDifferences(v({ comments: [note] }), v({ comments: [{ ...(note as object), id: 7 } as never] }))).toEqual([]);
    expect(slideDifferences(v({ refs: ['r-1'] }), v({ refs: [] }))).toContain('References changed');
    expect(slideDifferences(v({ refs: ['r-1'], refLook: { size: 10 } }), v({ refs: ['r-1'] }))).toContain('Reference formatting changed');
    expect(slideDifferences(v({ canvas: { keys: [{ x: 0, y: 0, zoom: 1 }] } as never }), v({}))).toContain('Canvas keyframes changed');
    expect(slideDifferences(v({ notesLook: { text: 'Say hello', runs: [{ text: 'Say hello', bold: true }] } }), v({}))).toContain('Speaker notes formatting changed');
  });

  it('compares references, comments and formatting by what they are, not how each deck stores them', () => {
    const v = (extra: SlideView['extra'], notes = 'Say hello'): SlideView => ({ layout: 'blank', contents: new Doc().contents(), notes, extra });
    const c1 = { id: 1, x: 10, y: 10, author: 'Researcher', text: 'Check this yield', date: '2026-01-01' } as never;
    const c2 = { id: 2, x: 50, y: 10, author: 'Researcher', text: 'Add the scheme', date: '2026-01-02' } as never;
    // (the same comments kept in another order)
    expect(slideDifferences(v({ comments: [c1, c2] }), v({ comments: [c2, c1] }))).toEqual([]);
    // (no look of its own, written as an empty one)
    expect(slideDifferences(v({ refs: ['r-1'], refLook: {} }), v({ refs: ['r-1'] }))).toEqual([]);
    // (the same bold words split into other runs, or plain runs and no look)
    expect(slideDifferences(v({ notesLook: { text: 'Say hello', runs: [{ text: 'Say ', bold: true }, { text: 'hello', bold: true }] } }), v({ notesLook: { text: 'Say hello', runs: [{ text: 'Say hello', bold: true }] } }))).toEqual([]);
    expect(slideDifferences(v({ notesLook: { text: 'Say hello', runs: [{ text: 'Say hello' }] } }), v({}))).toEqual([]);
    expect(slideDifferences(v({ ownItems: true }), v({}))).toEqual(['Layout items locked']);
  });

  it('leaves out what Zotero keeps: a reference\'s link to its library item and a list\'s bibliography', () => {
    const v = (extra: SlideView['extra']): SlideView => ({ layout: 'blank', contents: new Doc().contents(), notes: '', extra });
    // Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., OUP 2012
    const book = { type: 'book', authors: ['Clayden, Jonathan'], title: 'Organic Chemistry', year: '2012', publisher: 'Oxford University Press' };
    const linked = { ...book, live: { app: 'zotero', key: 'ABCD1234' } };
    expect(slideDifferences(v({ refs: [linked] }), v({ refs: [book] }))).toEqual([]);
    const kept = { which: 'shown', zotero: { code: 'ADDIN ZOTERO_BIBL', entries: ['Clayden, J. Organic Chemistry; 2012.'] } };
    expect(slideDifferences(v({ refList: kept }), v({ refList: { which: 'shown' } }))).toEqual([]);
    // (what the list shows is still compared)
    expect(slideDifferences(v({ refList: kept }), v({ refList: { which: 'all' } }))).toEqual(['References changed']);
    expect(slideDifferences(v({ refs: [linked] }), v({ refs: [{ ...book, year: '2001' }] }))).toEqual(['References changed']);
  });

  it('the same reference cited in both versions, under each deck\'s own id, is no change', () => {
    // Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., OUP 2012
    const book = { type: 'book', authors: ['Clayden, Jonathan', 'Greeves, Nick', 'Warren, Stuart'], title: 'Organic Chemistry', journal: '', year: '2012', volume: '', issue: '', pages: '', doi: '', url: '', publisher: 'Oxford University Press', note: '' } as const;
    const cite = (d: Deck, id: string) => { d.setRefs({ list: [{ ...book, id }] }); d.setSlideRefs([0], [id]); return viewsOf(d)[0]; };
    const a = cite(deckOf(['Intro']), 'r-aaaaaa'), b = cite(deckOf(['Intro']), 'r-bbbbbb');
    expect(slideDifferences(a, b)).not.toContain('References changed');
    const c = deckOf(['Intro']);
    c.setRefs({ list: [{ ...book, id: 'r-cccccc', year: '2001', note: '1st ed.' }] });
    c.setSlideRefs([0], ['r-cccccc']);
    expect(slideDifferences(a, viewsOf(c)[0])).toContain('References changed');
  });

  it('a slide\'s comments in this deck show as a change against a version without them', () => {
    const a = deckOf(['Intro']);
    const b = deckOf(['Intro']);
    a.slides[0].comments = [{ id: 1, x: 10, y: 10, author: 'Researcher', text: 'Check this', date: '2026-01-01' } as never];
    expect(slideDifferences(viewsOf(a)[0], viewsOf(b)[0])).toContain('Comments changed');
  });
});
