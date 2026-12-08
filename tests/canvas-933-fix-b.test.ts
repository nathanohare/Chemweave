// Review fixes for the B side of batch 933 (chemistry: 3-D fusion, step members, compound
// numbers, curved arrows, cycle layouts and ring views).
import { describe, it, expect } from 'vitest';
import { Doc } from '../src/model';
import { templateById, placeTemplate, freePlacement } from '../src/chem/templates';
import { fusions3d } from '../src/chem/fuse3d';
import { plainMeasure, schemeItems, rolesOf } from '../src/chem/reaction';
import { stepMembers } from '../src/chem/species';
import { planNumbers, nextNumber, pastedLabelClashes } from '../src/chem/compound-numbers';
import { CYCLE_PRESETS, buildCycle } from '../src/chem/cycles';
import { pushArrow, pushEndAt, pushPins, type PushEnd } from '../src/chem/mechanism';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { layoutNet, readNet, type NetLink } from '../src/chem/cycle-net';
import { flatStandIn } from '../src/chem/ring-views';

const L = 14.4;

describe('3-D ring fusion onto a ring with a heteroatom', () => {
  // Quinolizidine (octahydro-2H-quinolizine, PubChem CID 119036, SMILES C1CCN2CCCCC2C1) is two
  // six-membered rings sharing the nitrogen and the carbon next to it, so a six-membered chair
  // fuses onto the N-C bond of a drawn piperidine chair as it does onto a cyclohexane chair.
  it('offers the chair fusions on a bond of a drawn piperidine chair that runs through the nitrogen', () => {
    const doc = new Doc();
    let ids: number[] = [];
    doc.bulk(() => { ids = placeTemplate(doc, templateById('chair')!, freePlacement({ x: 100, y: 100 }, L)); });
    doc.bulk(() => doc.updateAtom(ids[0], { z: 7 }));
    const through = [...doc.bonds.values()].filter((b) => b.a1 === ids[0] || b.a2 === ids[0]);
    expect(through).toHaveLength(2);
    for (const b of through) {
      const f = fusions3d(doc, templateById('chair')!, b.id);
      expect(f, `bond ${b.id}`).not.toBeNull();
      expect(f!.map((x) => x.join), `bond ${b.id}`).toEqual(['trans', 'cis', 'cis']);
    }
  });
});

describe('a Results line among the step members', () => {
  // Thionyl chloride turns an alcohol into an alkyl chloride, with HCl and SO2 as byproducts
  // (Chemistry LibreTexts, Organic Chemistry, Supplemental Modules, "Thionyl Chloride"); the
  // Results line under the arrow is written as HCl here only so that it reads as a formula.
  it('comes back as conditions text with no compound read from it', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let res = 0;
    const arrowLook = { headStyle: 'full' as const, tailStyle: 'none' as const, headType: 'solid' as const, line: 'solid' as const, noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5 };
    doc.edit('setup', () => {
      const a = doc.addAtom(0, 0, 6), b = doc.addAtom(L, 0, 8);
      doc.addBond(a.id, b.id, 1);
      const c = doc.addAtom(8 * L, 0, 6), d = doc.addAtom(9 * L, 0, 17);
      doc.addBond(c.id, d.id, 1);
      doc.addCaption({ x: 3 * L, y: 1.2 * L, runs: [{ text: 'SOCl2' }] });
      res = doc.addCaption({ x: 3 * L, y: 2.6 * L, runs: [{ text: 'HCl' }], results: true }).id;
      doc.addArrow({ ...arrowLook, tail: { x: 2.5 * L, y: 0 }, head: { x: 6.5 * L, y: 0 } });
    });
    const m = plainMeasure(doc);
    const items = schemeItems(doc, m);
    const roles = rolesOf([...doc.arrows.values()][0], items, L);
    const got = stepMembers(doc, roles, items, m).filter((w) => w.cap?.id === res);
    expect(got).toEqual([{ role: 'Conditions', atoms: [], cap: doc.captions.get(res), species: [] }]);
  });
});

// Hydrogenation: an alkene and H2 over a metal catalyst give the alkane (Chemistry LibreTexts,
// Organic Chemistry (OpenStax), 8.6 "Reduction of Alkenes - Hydrogenation"). Hex-1-ene is drawn
// at the top, an arrow runs down from it to hexane, and the arrow's condition, H2, is written
// beside the shaft just under hex-1-ene, where a compound number would sit.
function hydrogenation(): { doc: Doc; h2: number } {
  const doc = new Doc();
  const L = doc.style.bondLength;
  let h2 = 0;
  doc.edit('setup', () => {
    const chain = (y: number, double: boolean) => {
      const ids: number[] = [];
      for (let i = 0; i < 6; i++) ids.push(doc.addAtom(i * 0.866 * L, y + (i % 2 ? 0.5 * L : 0), 6).id);
      for (let i = 1; i < 6; i++) doc.addBond(ids[i - 1], ids[i], double && i === 1 ? 2 : 1);
    };
    chain(0, true);
    chain(6 * L, false);
    const cx = (5 * 0.866 * L) / 2;
    doc.addArrow({ headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5, tail: { x: cx, y: 1.2 * L }, head: { x: cx, y: 5 * L } });
    h2 = doc.addCaption({ x: cx + 0.4 * L, y: 1.6 * L, runs: [{ text: 'H2' }], justify: 'left' }).id;
  });
  return { doc, h2 };
}

describe("an arrow's condition written just under a structure", () => {
  it('is not renumbered by Number Compounds', () => {
    const { doc, h2 } = hydrogenation();
    const plan = planNumbers(doc, plainMeasure(doc), new Set(), { start: 1 });
    expect(plan.labels).toHaveLength(2);
    expect(plan.labels.map((l) => l.caption)).not.toContain(h2);
  });

  it('does not count towards the next free compound number', () => {
    const { doc } = hydrogenation();
    expect(nextNumber(doc, plainMeasure(doc))).toBe(1);
  });

  it('is not reported as a compound label already used when pasting another such scheme', async () => {
    const { doc } = hydrogenation();
    const src = hydrogenation();
    // the pasted hex-1-ene loses its double bond, so the two top structures are different compounds
    src.doc.edit('change', () => { for (const b of src.doc.bonds.values()) if (b.order === 2) src.doc.updateBond(b.id, { order: 1 }); });
    // (each structure's own key: its molfile, which differs between hex-1-ene and hexane)
    const analyze = async (mols: { molblock: string }[]) => ({ results: mols.map((x) => ({ smiles: x.molblock.split('\n').slice(1).join('\n') })) });
    expect(await pastedLabelClashes(doc, src.doc, plainMeasure(doc), plainMeasure(src.doc), analyze)).toEqual([]);
  });
});

describe('Insert Catalytic Cycle round a structure selected with its caption', () => {
  it('takes a caption the person selected with the structure along, though an arrow elsewhere holds it', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const L = doc.style.bondLength;
    let atoms: number[] = [], held = 0;
    doc.edit('setup', () => {
      // a structure (ethane) with a short caption just under it that a reaction arrow elsewhere
      // also holds as its text
      const a = doc.addAtom(0, 0, 6), b = doc.addAtom(L, 0, 6);
      doc.addBond(a.id, b.id, 1);
      atoms = [a.id, b.id];
      held = doc.addCaption({ x: 0.5 * L, y: 1.2 * L, runs: [{ text: '1' }], justify: 'center' }).id;
      doc.addArrow({ headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 2.5,
        tail: { x: 20 * L, y: 20 * L }, head: { x: 23 * L, y: 20 * L }, step: { reactants: [], products: [], above: [], below: ['c' + held] } });
    });
    const made = buildCycle(doc, m, CYCLE_PRESETS[0].spec, { names: 'short', reagentArrows: true }, { x: 400, y: 400 }, [{ atoms }], new Set([held]));
    expect(made.captions).toContain(held);
  });
});

describe('curved arrow ends on a long atom label', () => {
  // (methyl ester groups written as CO2Me labels; no chemistry is read from them here)
  it('goes to the nearer of two overlapping labelled atoms', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const L = doc.style.bondLength;
    let a = 0, b = 0;
    doc.bulk(() => {
      a = doc.addAtom(0, 0, 6, { label: 'CO2Me' }).id;
      b = doc.addAtom(1.1 * L, 0.2 * L, 6, { label: 'CO2Me' }).id;
    });
    const p = { x: 0.8 * L, y: 0.1 * L };
    // (the point is on both labels)
    const on = (id: number) => m.atomBoxes(doc.atoms.get(id)!).some((x) => p.x >= x.x1 && p.x <= x.x2 && p.y >= x.y1 && p.y <= x.y2);
    expect(on(a) && on(b)).toBe(true);
    expect(pushEndAt(doc, m, p)).toEqual({ kind: 'atom', id: b });
  });

  it('goes to a bond whose middle is nearer than the labelled atom, though the point is on the label', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const L = doc.style.bondLength;
    let a = 0, c = 0, d = 0;
    doc.bulk(() => {
      a = doc.addAtom(0, 0, 6, { label: 'CO2Me' }).id;
      c = doc.addAtom(1.2 * L, -0.6 * L, 6).id;
      d = doc.addAtom(2.2 * L, -0.6 * L, 6).id;
    });
    let bond = 0;
    doc.bulk(() => { bond = doc.addBond(c, d, 1).id; });
    const p = { x: 1.7 * L, y: -0.31 * L };
    expect(m.atomBoxes(doc.atoms.get(a)!).some((x) => p.x >= x.x1 && p.x <= x.x2 && p.y >= x.y1 && p.y <= x.y2)).toBe(true);
    expect(pushEndAt(doc, m, p)).toEqual({ kind: 'bond', id: bond });
  });
});

function pushTo(doc: Doc, from: PushEnd, to: PushEnd): void {
  const p = pushArrow(doc, plainMeasure(doc), from, to)!;
  doc.edit('arrow', () => doc.addArrow({
    tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p),
    headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5,
  }));
}

describe('Draw Next Intermediate bringing a partner alongside with two new bonds', () => {
  it('turns SO2 adding to a diene so its oxygens point away from the diene', () => {
    // Sulfolene is formed by the cheletropic reaction between butadiene and sulfur dioxide
    // (Wikipedia, "Sulfolene"): both new bonds are to the sulfur. The diene is drawn on four
    // corners of a pentagon, and SO2 apart from it with its oxygens towards the diene.
    const doc = new Doc();
    const L = doc.style.bondLength;
    const R = L / (2 * Math.sin(Math.PI / 5));
    const corner = (k: number, out = 0) => ({ x: 200 + (R + out) * Math.cos(((90 + 72 * k) * Math.PI) / 180), y: 200 + (R + out) * Math.sin(((90 + 72 * k) * Math.PI) / 180) });
    let c: number[] = [], s = 0, o: number[] = [];
    doc.edit('build', () => {
      c = [0, 1, 2, 3].map((k) => { const p = corner(k); return doc.addAtom(p.x, p.y, 6).id; });
      doc.addBond(c[0], c[1], 2); doc.addBond(c[1], c[2], 1); doc.addBond(c[2], c[3], 2);
      const p = corner(4, 1.2 * L);
      s = doc.addAtom(p.x, p.y, 16).id;
      o = [-1, 1].map((k) => doc.addAtom(p.x + k * 0.8 * L, p.y + 0.6 * L, 8).id);
      for (const x of o) doc.addBond(s, x, 2);
    });
    const bond = (a: number, b: number): PushEnd => ({ kind: 'bond', id: doc.bondBetween(a, b)!.id });
    pushTo(doc, bond(c[0], c[1]), bond(c[1], c[2]));
    pushTo(doc, bond(c[2], c[3]), { kind: 'gap', a1: c[3], a2: s });
    pushTo(doc, { kind: 'atom', id: s }, { kind: 'gap', a1: s, a2: c[0] });
    const out = productDrawing(doc, readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())))!;
    expect(out).not.toBeNull();
    const d = (a: number, b: number) => { const p = out.atoms.get(a)!, q = out.atoms.get(b)!; return Math.hypot(p.x - q.x, p.y - q.y); };
    for (const x of [c[0], c[3]]) {
      expect(out.bondBetween(s, x)).toBeTruthy();
      expect(d(s, x)).toBeGreaterThan(0.75 * L);
      expect(d(s, x)).toBeLessThan(1.25 * L);
    }
    for (const x of o) for (const y of c) expect(d(x, y)).toBeGreaterThan(0.9 * L);
  });

  it("flips a dienophile whose substituent would land on the diene's atoms", () => {
    // The Diels-Alder reaction: a conjugated diene and an alkene give a cyclohexene (Chemistry
    // LibreTexts, Organic Chemistry, Supplemental Modules, "The Diels-Alder Cycloaddition"); here
    // buta-1,3-diene (s-cis, on four corners of a hexagon) and propene, drawn with its methyl
    // pointing back at the diene.
    const doc = new Doc();
    const L = doc.style.bondLength;
    const corner = (k: number, out = 0) => ({ x: 200 + (L + out) * Math.cos(((90 + 60 * k) * Math.PI) / 180), y: 200 + (L + out) * Math.sin(((90 + 60 * k) * Math.PI) / 180) });
    let c: number[] = [], e: number[] = [], me = 0;
    doc.edit('build', () => {
      c = [0, 1, 2, 3].map((k) => { const p = corner(k); return doc.addAtom(p.x, p.y, 6).id; });
      doc.addBond(c[0], c[1], 2); doc.addBond(c[1], c[2], 1); doc.addBond(c[2], c[3], 2);
      const p5 = corner(5, 1.4 * L), p4 = corner(4, 1.4 * L);
      e = [p5, p4].map((p) => doc.addAtom(p.x + 0.3 * L, p.y, 6).id);
      doc.addBond(e[0], e[1], 2);
      const a = Math.atan2(200 - p4.y, 200 - p4.x - 0.3 * L);
      me = doc.addAtom(p4.x + 0.3 * L + L * Math.cos(a), p4.y + L * Math.sin(a), 6).id;
      doc.addBond(e[1], me, 1);
    });
    const bond = (a: number, b: number): PushEnd => ({ kind: 'bond', id: doc.bondBetween(a, b)!.id });
    pushTo(doc, bond(c[0], c[1]), bond(c[1], c[2]));
    pushTo(doc, bond(c[2], c[3]), { kind: 'gap', a1: c[3], a2: e[1] });
    pushTo(doc, bond(e[0], e[1]), { kind: 'gap', a1: e[0], a2: c[0] });
    const out = productDrawing(doc, readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())))!;
    expect(out).not.toBeNull();
    const d = (a: number, b: number) => { const p = out.atoms.get(a)!, q = out.atoms.get(b)!; return Math.hypot(p.x - q.x, p.y - q.y); };
    for (const [a, b] of [[c[0], e[0]], [c[3], e[1]]]) {
      expect(out.bondBetween(a, b)).toBeTruthy();
      expect(d(a, b)).toBeGreaterThan(0.75 * L);
      expect(d(a, b)).toBeLessThan(1.25 * L);
    }
    for (const y of c) expect(d(me, y)).toBeGreaterThan(0.9 * L);
  });
});

describe('catalytic cycles of two loops', () => {
  it("keeps the middle species of a stretch shared across a loop clear of the text in each loop's middle", () => {
    // a four-species loop and a second loop sharing the stretch 0 -> 1 -> 2, from one side of the
    // first loop to the other, with a catalyst's name in the middle of each loop
    const links: NetLink[] = [{ from: 0, to: 1 }, { from: 1, to: 2 }, { from: 2, to: 3 }, { from: 3, to: 0 }, { from: 2, to: 4 }, { from: 4, to: 0 }];
    const net = readNet(5, links)!;
    expect(net.joins[0]).toMatchObject({ kind: 'fused', path: [0, 1, 2] });
    const middle = [30, 30], w = 40, h = 14;
    const p = layoutNet(net, links, { boxes: Array.from({ length: 5 }, () => ({ w, h })), need: links.map(() => 40), middle }, { bond: 14.4, gap: 5 });
    // (the species' box, half its diagonal out from its middle, stays outside each middle's circle)
    for (const li of [0, 1]) {
      const d = Math.hypot(p.at[1].x - p.rings[li].c.x, p.at[1].y - p.rings[li].c.y);
      expect(d, `loop ${li}`).toBeGreaterThan(middle[li] + Math.min(w, h) / 2);
    }
  });

  it('puts a loop with nothing in common with the first a full gap clear of its circle', () => {
    // two three-species loops with no species in common: the second goes beside the first; small
    // species on a large circle, so the circle bows out well past the first loop's species
    const links: NetLink[] = [{ from: 0, to: 1 }, { from: 1, to: 2 }, { from: 2, to: 0 }, { from: 3, to: 4 }, { from: 4, to: 5 }, { from: 5, to: 3 }];
    const net = readNet(6, links)!;
    expect(net.joins[0]).toMatchObject({ kind: 'beside' });
    const bond = 14.4;
    const p = layoutNet(net, links, { boxes: Array.from({ length: 6 }, () => ({ w: 4, h: 4 })), need: links.map(() => 20) }, { bond, gap: 5 });
    const [a, b] = p.rings;
    expect((b.c.x - b.R) - (a.c.x + a.R)).toBeGreaterThanOrEqual(3 * bond - 1e-9);
  });
});

describe('flat stand-in of a chair with two stereocentres joined to a fused 3-D ring system', () => {
  it("wedges each of the chair's stereocentres once, on its substituent, never on a ring bond", () => {
    // (no chemistry value here: a chair, drawn flat for the engine, bonded to a trans-decalin, with
    // a methyl on the chair's axial bond two atoms along from the join, so that both ring atoms
    // carrying something are stereocentres)
    const doc = new Doc();
    let ch: number[] = [], near = 0;
    doc.bulk(() => {
      const dec = placeTemplate(doc, templateById('trans-decalin')!, freePlacement({ x: 100, y: 100 }, L));
      const head = dec.find((id) => doc.degree(id) === 3)!;
      const c1 = (doc.adj.get(head) ?? []).map((b) => { const x = doc.bonds.get(b)!; return x.a1 === head ? x.a2 : x.a1; }).find((id) => doc.degree(id) === 2)!;
      ch = placeTemplate(doc, templateById('chair')!, freePlacement({ x: 100, y: 100 + 5 * L }, L));
      const c = doc.atoms.get(c1)!;
      const d = (id: number) => Math.hypot(doc.atoms.get(id)!.x - c.x, doc.atoms.get(id)!.y - c.y);
      near = [...ch].sort((a, b) => d(a) - d(b))[0];
      doc.addBond(c1, near, 1);
    });
    const ringNbrs = (id: number) => (doc.adj.get(id) ?? []).map((b) => { const x = doc.bonds.get(b)!; return x.a1 === id ? x.a2 : x.a1; }).filter((x) => ch.includes(x));
    const two = ringNbrs(ringNbrs(near)[0]).find((x) => x !== near)!;
    const t = doc.atoms.get(two)!;
    const up = ringNbrs(two).every((x) => doc.atoms.get(x)!.y > t.y);
    doc.bulk(() => { doc.addBond(two, doc.addAtom(t.x, t.y + (up ? -L : L), 6).id, 1); });
    const st = flatStandIn(doc, new Set(doc.atoms.keys()))!;
    expect(st).not.toBeNull();
    const wedged = [...st.bonds.values()].filter((b) => b.display === 'wedge' || b.display === 'hashWedge');
    for (const b of wedged) expect(ch.includes(b.a1) && ch.includes(b.a2), `${b.a1}-${b.a2}`).toBe(false);
    for (const id of [near, two]) expect(wedged.filter((b) => b.a1 === id), `atom ${id}`).toHaveLength(1);
  });
});
