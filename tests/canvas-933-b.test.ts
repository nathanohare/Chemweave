// Canvas low-severity fixes, batch 933 (B side, items 16 to 25).
import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { TEMPLATES, templateById, placeTemplate, freePlacement } from '../src/chem/templates';
import { fusions3d, template3d } from '../src/chem/fuse3d';
import { elementNumber } from '../src/chem/elements';
import { layoutNet, readNet, type NetLink } from '../src/chem/cycle-net';
import type { Vec } from '../src/geom';
import { arrowFrame, plainMeasure, schemeItems, rolesOf } from '../src/chem/reaction';
import { captionReading, stepMembers } from '../src/chem/species';
import { CYCLE_PRESETS, buildCycle } from '../src/chem/cycles';
import { applyArrange, planArrange } from '../src/chem/scheme-arrange';
import { arrangeSmart, makeSmart, readSmart, smartMarks } from '../src/chem/smart-scheme';
import { chemRuns } from '../src/text/chemtext';
import { arrowMid } from '../src/objects';
import { depthCentres, viewRingOf } from '../src/chem/ring-views';
import { pushArrow, pushEndAt, pushPins, type PushEnd } from '../src/chem/mechanism';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';

const L = 14.4;

describe('3-D ring fusion keeps the template ring whole', () => {
  // A drawn atom shared with a template atom keeps its own element, and a drawn bond shared with a
  // template bond keeps its own order, so a fusion that maps an O onto a C or a C=C onto a single
  // bond would draw a different ring from the one picked.
  it('never maps a template atom onto a drawn atom of another element, or a template bond onto one of another order', () => {
    const doc = new Doc();
    doc.bulk(() => { placeTemplate(doc, templateById('chair')!, freePlacement({ x: 100, y: 100 }, L)); });
    let checked = 0;
    for (const t of TEMPLATES) {
      if (!template3d(t)) continue;
      for (const b of [...doc.bonds.values()]) {
        for (const f of fusions3d(doc, t, b.id) ?? []) {
          for (const [i, id] of f.existing) {
            expect(doc.atoms.get(id)!.z, `${t.id} atom ${i}`).toBe(elementNumber(t.atoms[i][2]) ?? 6);
          }
          for (const [i, j, order] of t.bonds) {
            const a = f.existing.get(i), c = f.existing.get(j);
            if (a === undefined || c === undefined) continue;
            const drawn = doc.bondBetween(a, c);
            if (drawn) expect(drawn.order, `${t.id} bond ${i}-${j}`).toBe(order);
          }
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(50);
  });
});

describe('a loop fused across the middle of another', () => {
  const sizes = (n: number, links: NetLink[]) => ({ boxes: Array.from({ length: n }, () => ({ w: 40, h: 14 })), need: links.map(() => 40) });
  // a four-species loop and a second loop sharing the stretch 0 → 1 → 2 (from one side of it to the other)
  const links: NetLink[] = [{ from: 0, to: 1 }, { from: 1, to: 2 }, { from: 2, to: 3 }, { from: 3, to: 0 }, { from: 2, to: 4 }, { from: 4, to: 0 }];
  for (const anticlockwise of [false, true]) {
    it(`puts the second loop on the side away from the first loop's own species (${anticlockwise ? 'anticlockwise' : 'clockwise'})`, () => {
      const net = readNet(5, links)!;
      expect(net.joins[0]).toMatchObject({ kind: 'fused', path: [0, 1, 2] });
      const p = layoutNet(net, links, sizes(5, links), { bond: 14.4, gap: 5, anticlockwise });
      const a = p.at[0], b = p.at[2];
      const side = (c: Vec) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
      expect(side(p.at[4])).toBe(-side(p.at[3]));
      expect(side(p.rings[1].c)).toBe(-side(p.at[3]));
    });
  }

});

describe('Insert Catalytic Cycle round selected structures', () => {
  it("leaves another arrow's caption with that arrow, not taking it as a structure's number", () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const L = doc.style.bondLength;
    let atoms: number[] = [], held = 0, num = 0;
    doc.edit('setup', () => {
      // a structure (ethane), its number just under it, and just under that a yield caption (90%)
      // that a reaction arrow elsewhere holds as its text
      const a = doc.addAtom(0, 0, 6), b = doc.addAtom(L, 0, 6);
      doc.addBond(a.id, b.id, 1);
      atoms = [a.id, b.id];
      num = doc.addCaption({ x: 0.2 * L, y: 1.2 * L, runs: [{ text: '1' }], justify: 'center' }).id;
      held = doc.addCaption({ x: 0, y: 1.7 * L, runs: [{ text: '90%' }], justify: 'center' }).id;
      doc.addArrow({ headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5,
        tail: { x: 20 * L, y: 20 * L }, head: { x: 23 * L, y: 20 * L }, step: { reactants: [], products: [], above: [], below: ['c' + held] } });
    });
    const before = { ...doc.captions.get(held)! };
    const spec = CYCLE_PRESETS[0].spec;
    const made = buildCycle(doc, m, spec, { names: 'short', reagentArrows: true }, { x: 400, y: 400 }, [{ atoms }]);
    expect(made.captions).not.toContain(held);
    expect(doc.captions.get(held)!.x).toBeCloseTo(before.x, 6);
    expect(doc.captions.get(held)!.y).toBeCloseTo(before.y, 6);
    // the structure's own number still goes with it
    expect(made.captions).toContain(num);
  });
});

describe('flat stand-in of a chair bonded to a fused 3-D ring system', () => {
  it('keeps the depth wedges of the fused system next to where the chair is joined', () => {
    const build = (withChair: boolean) => {
      const doc = new Doc();
      doc.bulk(() => {
        const dec = placeTemplate(doc, templateById('trans-decalin')!, freePlacement({ x: 100, y: 100 }, L));
        if (!withChair) return;
        // the chair joined by a bond to a decalin atom next to a ring-fusion atom
        const head = dec.find((id) => doc.degree(id) === 3)!;
        const c1 = (doc.adj.get(head) ?? []).map((b) => { const x = doc.bonds.get(b)!; return x.a1 === head ? x.a2 : x.a1; }).find((id) => doc.degree(id) === 2)!;
        const ch = placeTemplate(doc, templateById('chair')!, freePlacement({ x: 100, y: 100 + 5 * L }, L));
        const c = doc.atoms.get(c1)!;
        const near = [...ch].sort((a, b) => Math.hypot(doc.atoms.get(a)!.x - c.x, doc.atoms.get(a)!.y - c.y) - Math.hypot(doc.atoms.get(b)!.x - c.x, doc.atoms.get(b)!.y - c.y))[0];
        doc.addBond(c1, near, 1);
      });
      return doc;
    };
    // (no chemistry value here: the ring-fusion atoms the decalin's depths show on their own are
    // still shown with a chair joined next to one of them)
    const alone = build(false);
    const heads = [...alone.atoms.keys()].filter((id) => alone.degree(id) === 3);
    expect(heads).toHaveLength(2);
    const shown = (doc: Doc) => depthCentres(doc, new Set(doc.atoms.keys()));
    for (const h of heads) expect(shown(alone).has(h), `atom ${h} alone`).toBe(true);
    const joined = build(true);
    for (const h of heads) expect(shown(joined).has(h), `atom ${h} with the chair`).toBe(true);
  });
});

describe('chair and boat refusals name the real reason', () => {
  const why = (doc: Doc, atoms: Iterable<number>) => { const got = viewRingOf(doc, atoms); return 'why' in got ? got.why : ''; };
  it('asks for a six-membered ring (a heterocycle such as oxane is accepted too), not a cyclohexane', () => {
    const doc = new Doc();
    expect(why(doc, [])).toBe('Select a six-membered ring first.');
    // oxane (tetrahydropyran): a six-membered ring with an O, which can be drawn as a chair
    let ring: number[] = [];
    doc.bulk(() => {
      ring = Array.from({ length: 6 }, (_, k) => doc.addAtom(Math.cos((k * Math.PI) / 3) * L, Math.sin((k * Math.PI) / 3) * L, k === 0 ? 8 : 6).id);
      ring.forEach((id, k) => doc.addBond(id, ring[(k + 1) % 6], 1));
    });
    expect('ring' in viewRingOf(doc, ring)).toBe(true);
  });
  it('says a fused ring keeps its shape without saying a ring with substituents cannot be redrawn', () => {
    const doc = new Doc();
    doc.bulk(() => { placeTemplate(doc, templateById('trans-decalin')!, freePlacement({ x: 100, y: 100 }, L)); });
    const b = [...doc.bonds.values()].find((x) => doc.degree(x.a1) === 2 && doc.degree(x.a2) === 2)!;
    const ring = doc.ringThroughBond(b.id)!;
    expect(ring).toHaveLength(6);
    const w = why(doc, ring);
    expect(w).toMatch(/fused or bridged/);
    expect(w).not.toMatch(/on its own/);
  });
});

describe('curved arrow ends near a long atom label', () => {
  it('finds the gap where a bond will form just past a long label, not the labelled atom', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const L = doc.style.bondLength;
    let a1 = 0, a2 = 0, lab = 0;
    doc.bulk(() => {
      lab = doc.addAtom(0, 0, 6, { label: 'CO2Me' }).id;
      // the two ends of ethane-like chains (unlabelled carbons), a bond about to form between them
      a1 = doc.addAtom(-L, -1.2 * L, 6).id;
      a2 = doc.addAtom(L, -1.2 * L, 6).id;
      doc.addBond(a1, doc.addAtom(-1.8 * L, -1.7 * L, 6).id, 1);
      doc.addBond(a2, doc.addAtom(1.8 * L, -1.7 * L, 6).id, 1);
    });
    // (the label is wider than a bond, so a circle round the atom as wide as the label reaches the gap)
    const boxes = m.atomBoxes(doc.atoms.get(lab)!);
    expect(Math.max(...boxes.map((b) => b.x2 - b.x1))).toBeGreaterThan(L);
    expect(pushEndAt(doc, m, { x: 0, y: -1.2 * L })).toEqual({ kind: 'gap', a1, a2 });
    // on the label itself it is still the atom
    const b = boxes[boxes.length - 1];
    expect(pushEndAt(doc, m, { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 })).toEqual({ kind: 'atom', id: lab });
  });
});

describe('a Results line under a reaction arrow', () => {
  // a step drawn with structures each side, and a Results line under its arrow that happens to
  // read as a formula (HCl)
  const make = () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let res = 0, cond = 0;
    const arrowLook = { headStyle: 'full' as const, tailStyle: 'none' as const, headType: 'solid' as const, line: 'solid' as const, noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5 };
    doc.edit('setup', () => {
      const a = doc.addAtom(0, 0, 6), b = doc.addAtom(L, 0, 8);
      doc.addBond(a.id, b.id, 1);
      const c = doc.addAtom(8 * L, 0, 6), d = doc.addAtom(9 * L, 0, 17);
      doc.addBond(c.id, d.id, 1);
      cond = doc.addCaption({ x: 3 * L, y: 1.2 * L, runs: [{ text: 'SOCl2' }] }).id;
      res = doc.addCaption({ x: 3 * L, y: 2.6 * L, runs: [{ text: 'HCl' }], results: true }).id;
      doc.addArrow({ ...arrowLook, tail: { x: 2.5 * L, y: 0 }, head: { x: 6.5 * L, y: 0 } });
    });
    return { doc, res, cond };
  };
  it('stays text, as the conditions do', () => {
    const { doc, res, cond } = make();
    const m = plainMeasure(doc);
    expect(captionReading(doc, doc.captions.get(cond)!, m).why).toBe('arrow');
    expect(captionReading(doc, doc.captions.get(res)!, m).species).toBeNull();
  });
  it('is no reagent of the step', () => {
    const { doc, res } = make();
    const m = plainMeasure(doc);
    const items = schemeItems(doc, m);
    const r = [...doc.arrows.values()][0];
    const roles = rolesOf(r, items, doc.style.bondLength);
    expect(roles.below).toContain('c' + res);
    expect(stepMembers(doc, roles, items, m).filter((w) => w.cap?.id === res).every((w) => w.role === 'Conditions' && !w.species.length)).toBe(true);
  });
});

describe('Draw Next Intermediate for a concerted cycloaddition', () => {
  it('brings the dienophile alongside with both new bonds about a bond long', () => {
    // the Diels–Alder reaction of buta-1,3-diene (s-cis) and ethene, drawn with the usual three
    // arrows (Clayden, Greeves and Warren, Organic Chemistry, 2nd edn, ch. 34): the diene on four
    // corners of a hexagon, and the ethene apart from it, off the other two
    const doc = new Doc();
    const L = doc.style.bondLength;
    const corner = (k: number, out = 0) => ({ x: 200 + (L + out) * Math.cos(((90 + 60 * k) * Math.PI) / 180), y: 200 + (L + out) * Math.sin(((90 + 60 * k) * Math.PI) / 180) });
    let c: number[] = [], e: number[] = [];
    doc.edit('build', () => {
      c = [0, 1, 2, 3].map((k) => { const p = corner(k); return doc.addAtom(p.x, p.y, 6).id; });
      doc.addBond(c[0], c[1], 2); doc.addBond(c[1], c[2], 1); doc.addBond(c[2], c[3], 2);
      // the ethene drawn well apart, turned a little
      e = [5, 4].map((k) => { const p = corner(k, 1.4 * L); return doc.addAtom(p.x + 0.3 * L, p.y, 6).id; });
      doc.addBond(e[0], e[1], 2);
    });
    const bond = (a: number, b: number): PushEnd => ({ kind: 'bond', id: doc.bondBetween(a, b)!.id });
    pushTo(doc, bond(c[0], c[1]), bond(c[1], c[2]));
    pushTo(doc, bond(c[2], c[3]), { kind: 'gap', a1: c[3], a2: e[1] });
    pushTo(doc, bond(e[0], e[1]), { kind: 'gap', a1: e[0], a2: c[0] });
    const m = plainMeasure(doc);
    const out = productDrawing(doc, readPushes(doc, m, pushArrowsOf(doc, doc.arrows.keys())))!;
    expect(out).not.toBeNull();
    const len = (a: number, b: number) => { expect(out.bondBetween(a, b)).toBeTruthy(); const p = out.atoms.get(a)!, q = out.atoms.get(b)!; return Math.hypot(p.x - q.x, p.y - q.y); };
    for (const [a, b] of [[c[0], e[0]], [c[3], e[1]]]) {
      expect(len(a, b)).toBeGreaterThan(0.75 * L);
      expect(len(a, b)).toBeLessThan(1.25 * L);
    }
  });
});

function pushTo(doc: Doc, from: PushEnd, to: PushEnd): void {
  const p = pushArrow(doc, plainMeasure(doc), from, to)!;
  doc.edit('arrow', () => doc.addArrow({
    tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p),
    headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5,
  }));
}

describe('Arrange Scheme in a line with a cycle step name under an arrow', () => {
  it('makes the arrow long enough for the step name', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const L = doc.style.bondLength;
    let name = 0;
    doc.edit('build', () => {
      const a = doc.addCaption({ x: 0, y: 0, runs: [{ text: 'A' }] }).id;
      const b = doc.addCaption({ x: 6 * L, y: 0, runs: [{ text: 'B' }] }).id;
      // a step name much wider than the arrow (a catalytic cycle's step, written inside the loop)
      name = doc.addCaption({ x: 2 * L, y: 2 * L, runs: [{ text: 'Oxidative addition of the aryl halide' }] }).id;
      doc.addArrow({ headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5,
        tail: { x: 1.5 * L, y: 0 }, head: { x: 4.5 * L, y: 0 }, step: { reactants: ['c' + a], products: ['c' + b], above: [], below: [], inside: ['c' + name] } });
    });
    const all = { atoms: new Set<number>(), captions: new Set<number>(), shapes: new Set<number>(), arrows: new Set<number>() };
    const plan = planArrange(doc, m, all, { kind: 'line' })!;
    expect(plan).not.toBeNull();
    doc.edit('arrange', () => { applyArrange(doc, m, plan, 'Arrange'); });
    const r = [...doc.arrows.values()][0];
    const w = m.captionBox(doc.captions.get(name)!);
    expect(Math.abs(r.head.x - r.tail.x)).toBeGreaterThan(w.x2 - w.x1);
  });
});

describe('Smart Scheme + buttons on each step', () => {
  const sel = () => ({ atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() });
  /** Three species joined by two arrows, the first with a condition above it, as a Smart Scheme. */
  function line(cond = 'Pd(PPh3)4') {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const s = sel();
    let id = 0;
    doc.edit('make', () => {
      const caps = ['ArBr', 'ArAr′', 'ArCHO'].map((t, i) => doc.addCaption({ x: i * 120, y: 0, runs: [{ text: t }], justify: 'center' }));
      for (const c of caps) s.captions.add(c.id);
      const c0 = doc.addCaption({ x: 60, y: -10, runs: chemRuns(cond), justify: 'center' });
      s.captions.add(c0.id);
      for (let i = 0; i < 2; i++) {
        const r = doc.addArrow({
          headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5,
          tail: { x: i * 120 + 35, y: 0 }, head: { x: i * 120 + 85, y: 0 },
          step: { reactants: ['c' + caps[i].id], products: ['c' + caps[i + 1].id], above: i === 0 ? ['c' + c0.id] : [], below: [], manual: true },
        });
        s.arrows.add(r.id);
      }
      id = makeSmart(doc, m, s)!;
    });
    return { doc, m, id };
  }
  it('puts a step\'s + beside its arrow in a scheme laid out down the page, not on the arrow', () => {
    const { doc, m, id } = line();
    doc.edit('down', () => arrangeSmart(doc, m, id, { layout: 'down' }));
    const read = readSmart(doc, m, id)!;
    expect(read.chain).toBe(true);
    const marks = smartMarks(doc, m, id)!;
    read.links.forEach((l, k) => {
      const f = arrowFrame(l.arrow);
      expect(Math.abs(f.u.y)).toBeGreaterThan(0.9);
      const add = marks.adds.find((a) => a.after === k && !a.lead)!;
      const p = arrowMid(l.arrow);
      // off to the side of the arrow, level with its middle
      expect(Math.abs(add.at.x - p.x)).toBeGreaterThan(0.5 * doc.style.bondLength);
      expect(Math.abs(add.at.y - p.y)).toBeLessThan(0.1 * doc.style.bondLength);
    });
  });
  it('keeps a cycle step\'s + clear of the step\'s conditions', () => {
    const { doc, m, id } = line();
    doc.edit('c', () => arrangeSmart(doc, m, id, { layout: 'cycle' }));
    let read = readSmart(doc, m, id)!;
    expect(read.chain).toBe(true);
    // the first step's condition moved by hand to straight out from the cycle, past the arrow
    const l0 = read.links[0], cond = l0.above[0].caption!;
    const p = arrowMid(l0.arrow), centre = { x: 0, y: 0 };
    const all = read.slots.map((sl) => sl.box);
    centre.x = all.reduce((t, b) => t + (b.x1 + b.x2) / 2, 0) / all.length;
    centre.y = all.reduce((t, b) => t + (b.y1 + b.y2) / 2, 0) / all.length;
    const d = Math.hypot(p.x - centre.x, p.y - centre.y);
    const u = { x: (p.x - centre.x) / d, y: (p.y - centre.y) / d };
    const L = doc.style.bondLength;
    const box = l0.above[0].box, c = doc.captions.get(cond)!;
    const want = { x: p.x + u.x * 1.3 * L, y: p.y + u.y * 1.3 * L };
    doc.edit('move', () => doc.updateCaption(cond, { x: c.x + want.x - (box.x1 + box.x2) / 2, y: c.y + want.y - (box.y1 + box.y2) / 2 }));
    read = readSmart(doc, m, id)!;
    const b = read.links[0].above[0].box;
    const add = smartMarks(doc, m, id)!.adds.find((a) => a.after === 0)!;
    expect(add.at.x > b.x1 - 0.1 * L && add.at.x < b.x2 + 0.1 * L && add.at.y > b.y1 - 0.1 * L && add.at.y < b.y2 + 0.1 * L).toBe(false);
  });
});
