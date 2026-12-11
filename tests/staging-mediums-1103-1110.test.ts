// The high and medium findings from the outside reviews of [B]'s staging PRs #1103, #1065 and
// #1110 (coordinators #1153-#1157): curved-arrow products, labels and reaction files.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { pushArrow, pushPins, type PushEnd } from '../src/chem/mechanism';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';

function pushTo(doc: Doc, from: PushEnd, to: PushEnd): void {
  const p = pushArrow(doc, plainMeasure(doc), from, to)!;
  doc.edit('arrow', () => doc.addArrow({
    tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p),
    headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5,
  }));
}

describe('Draw Next Intermediate ▸ a carbene adding to an alkene', () => {
  it('makes both new bonds of the cyclopropane a bond long', () => {
    // methylene adding to propene gives methylcyclopropane (Clayden, Greeves and Warren, Organic
    // Chemistry, 2nd edn, ch. 38: carbenes add to alkenes in one step)
    const doc = new Doc();
    const L = doc.style.bondLength;
    let c: number[] = [], m = 0;
    doc.edit('build', () => {
      c = [[0, 0], [L, 0], [1.5 * L, -0.87 * L]].map(([x, y]) => doc.addAtom(200 + x, 200 + y, 6).id);
      doc.addBond(c[0], c[1], 2); doc.addBond(c[1], c[2], 1);
      m = doc.addAtom(200 + 0.2 * L, 200 + 2.2 * L, 6).id;
    });
    pushTo(doc, { kind: 'bond', id: doc.bondBetween(c[0], c[1])!.id }, { kind: 'gap', a1: c[0], a2: m });
    pushTo(doc, { kind: 'atom', id: m }, { kind: 'gap', a1: m, a2: c[1] });
    const out = productDrawing(doc, readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())))!;
    expect(out).not.toBeNull();
    const len = (a: number, b: number) => { expect(out.bondBetween(a, b)).toBeTruthy(); const p = out.atoms.get(a)!, q = out.atoms.get(b)!; return Math.hypot(p.x - q.x, p.y - q.y) / L; };
    for (const a of [c[0], c[1]]) { expect(len(a, m)).toBeGreaterThan(0.9); expect(len(a, m)).toBeLessThan(1.1); }
  });
});

describe('Draw Next Intermediate ▸ a structure brought alongside with a bold or dashed bond', () => {
  it('is never mirrored, which would invert its stereocenter', () => {
    // the Diels–Alder reaction of buta-1,3-diene and a dienophile with a substituent drawn bold
    // (Clayden, Greeves and Warren, Organic Chemistry, 2nd edn, ch. 34)
    for (const display of ['bold', 'dash', 'wedge'] as const) {
      for (const shift of [-0.6, -0.3, 0, 0.3, 0.6]) {
        const doc = new Doc();
        const L = doc.style.bondLength;
        const corner = (k: number, out = 0) => ({ x: 200 + (L + out) * Math.cos(((90 + 60 * k) * Math.PI) / 180), y: 200 + (L + out) * Math.sin(((90 + 60 * k) * Math.PI) / 180) });
        let c: number[] = [], e: number[] = [], s = 0;
        doc.edit('build', () => {
          c = [0, 1, 2, 3].map((k) => { const p = corner(k); return doc.addAtom(p.x, p.y, 6).id; });
          doc.addBond(c[0], c[1], 2); doc.addBond(c[1], c[2], 1); doc.addBond(c[2], c[3], 2);
          e = [5, 4].map((k) => { const p = corner(k, 1.4 * L); return doc.addAtom(p.x + shift * L, p.y, 6).id; });
          doc.addBond(e[0], e[1], 2);
          const p = doc.atoms.get(e[0])!;
          // (the substituent on the inside, toward the diene, so the plain placement runs into it)
          s = doc.addAtom(p.x - 0.9 * L, p.y + 0.4 * L, 6).id;
          doc.addBond(e[0], s, 1, display);
        });
        const side = (d: { atoms: Map<number, { x: number; y: number }> }) => {
          const a = d.atoms.get(e[0])!, b = d.atoms.get(e[1])!, q = d.atoms.get(s)!;
          return Math.sign((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x));
        };
        const before = side(doc);
        const bond = (a: number, b: number): PushEnd => ({ kind: 'bond', id: doc.bondBetween(a, b)!.id });
        pushTo(doc, bond(c[0], c[1]), bond(c[1], c[2]));
        pushTo(doc, bond(c[2], c[3]), { kind: 'gap', a1: c[3], a2: e[1] });
        pushTo(doc, bond(e[0], e[1]), { kind: 'gap', a1: e[0], a2: c[0] });
        const out = productDrawing(doc, readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())));
        if (out) expect(side(out), `${display} ${shift}`).toBe(before);
      }
    }
  });
});

describe('Hide and Lock ▸ a figure with structures drawn in it', () => {
  // (an energy diagram's frame holding a structure drawn in it, ethanol C–C–O)
  const figure = (patch: { hidden?: boolean; locked?: boolean }) => {
    const doc = new Doc();
    let ids: number[] = [];
    doc.edit('m', () => {
      const c1 = doc.addAtom(0, 0, 6).id, c2 = doc.addAtom(20, 0, 6).id, o = doc.addAtom(30, 17, 8).id;
      doc.addBond(c1, c2, 1); doc.addBond(c2, o, 1);
      ids = [c1, c2, o];
      doc.addAtom(200, 200, 6);
      doc.addShape({ kind: 'rect', x1: -10, y1: -10, x2: 50, y2: 30, energy: {} as never, ...patch, frame: { atoms: [c1], captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: false } } as never);
    });
    return { doc, ids };
  };
  it('hidden takes its structures with it: not drawn, sent or exported', async () => {
    const { figureHeld } = await import('../src/editor/frames');
    const { withoutHidden } = await import('../src/live/visible');
    const { doc, ids } = figure({ hidden: true });
    expect([...(figureHeld(doc).hidden.atoms ?? [])].sort()).toEqual([...ids].sort());
    const out = withoutHidden(doc);
    expect(ids.some((id) => out.atoms.has(id))).toBe(false);
    expect(out.bonds.size).toBe(0);
    expect(out.atoms.size).toBe(1);
  });
  it('locked lets clicks pass through its structures', async () => {
    const { figureHeld } = await import('../src/editor/frames');
    const { doc, ids } = figure({ locked: true });
    const held = figureHeld(doc);
    expect([...(held.locked.atoms ?? [])].sort()).toEqual([...ids].sort());
    expect(held.hidden.atoms?.size ?? 0).toBe(0);
  });
});

describe('Labels ▸ a dative bond and a charged group read from a file', () => {
  it('the tooltip of PPh3 on a dative bond to a metal gives PPh3 its own formula, with no extra hydrogen', async () => {
    const { labelTip, labelTipBonds } = await import('../src/chem/label-tip');
    // triphenylphosphine, C18H15P (PubChem CID 11776)
    const doc = new Doc();
    const p = doc.edit('d', () => {
      const pd = doc.addAtom(0, 0, 46);
      const p = doc.addAtom(15, 0, 15, { label: 'PPh3' });
      doc.addBond(p.id, pd.id, 1, 'dative');
      return doc.atoms.get(p.id)!;
    });
    expect(labelTip('PPh3', labelTipBonds(doc, p))!.formula).toBe('C18H15P');
  });
  it('a label with its own charged group, BF4− as a file keeps it, is charged once', async () => {
    const { groupGraph } = await import('../src/chem/group-smiles');
    // tetrafluoroborate, BF4−, charge −1 (PubChem CID 26255)
    const doc = new Doc();
    const id = doc.edit('d', () => doc.addAtom(0, 0, 5, { label: 'BF4', group: '[B-](F)(F)(F)F', charge: -1 }).id);
    const g = groupGraph(doc, new Set([id]), id)!;
    expect(g.atoms.reduce((q, a) => q + (a.charge ?? 0), 0)).toBe(-1);
  });
});
