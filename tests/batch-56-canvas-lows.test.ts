// [C] batch 56: Canvas editor lows (coordinators #1210). Each test fails before its fix.
import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { pushArrow, pushPins, type PushEnd } from '../src/chem/mechanism';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { readMolfile } from '../src/io/chem-formats';
import { parseRxn } from '../src/chem/reaction-io';

function pushTo(doc: Doc, from: PushEnd, to: PushEnd): void {
  const p = pushArrow(doc, plainMeasure(doc), from, to)!;
  doc.edit('arrow', () => doc.addArrow({
    tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p),
    headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5,
  }));
}

describe('Draw Next Intermediate ▸ a carbene adding to an alkene', () => {
  it('goes to the clear side of the alkene when the side away from its substituents is taken', () => {
    // A singlet carbene adds to an alkene in one step, both new bonds to the carbene carbon, giving a
    // cyclopropane (Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., 2012, chapter 38 on
    // carbenes). Here dichlorocarbene and an alkene with two substituents turned one way and a third
    // standing just where the carbene would go on the other side.
    const doc = new Doc();
    const L = doc.style.bondLength;
    let c0 = 0, c1 = 0, x = 0, k = 0;
    doc.edit('build', () => {
      c0 = doc.addAtom(200 - L / 2, 200, 6).id;
      c1 = doc.addAtom(200 + L / 2, 200, 6).id;
      doc.addBond(c0, c1, 2);
      doc.addBond(c0, doc.addAtom(200 - 1.366 * L, 200 + 0.5 * L, 6).id, 1);
      doc.addBond(c1, doc.addAtom(200 + 1.366 * L, 200 + 0.5 * L, 6).id, 1);
      // (the equilateral corner above the C=C, a bond from both its carbons, where the carbene's carbon goes)
      x = doc.addAtom(200, 200 - 0.866 * L, 8).id;
      doc.addBond(c1, x, 1);
      k = doc.addAtom(200, 200 - 3 * L, 6, { radical: 'singlet' }).id;
      doc.addBond(k, doc.addAtom(200 - 0.87 * L, 200 - 3.5 * L, 17).id, 1);
      doc.addBond(k, doc.addAtom(200 + 0.87 * L, 200 - 3.5 * L, 17).id, 1);
    });
    pushTo(doc, { kind: 'bond', id: doc.bondBetween(c0, c1)!.id }, { kind: 'gap', a1: c1, a2: k });
    pushTo(doc, { kind: 'atom', id: k }, { kind: 'gap', a1: k, a2: c0 });
    const out = productDrawing(doc, readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())))!;
    expect(out).not.toBeNull();
    expect(out.bondBetween(k, c0)).toBeTruthy();
    expect(out.bondBetween(k, c1)).toBeTruthy();
    const d = (a: number, b: number) => { const p = out.atoms.get(a)!, q = out.atoms.get(b)!; return Math.hypot(p.x - q.x, p.y - q.y); };
    expect(d(k, x)).toBeGreaterThan(0.9 * L);
    expect(d(k, c0)).toBeCloseTo(L, 1);
  });

  it('does not go into the middle of a ring for the other side', () => {
    // cyclohexene (a hexagon of side L about (200, 200), C=C at the top) with a methyl drawn just
    // where the carbene would go outside the ring, and methylene (:CH₂) to add to the C=C
    const doc = new Doc();
    const L = doc.style.bondLength;
    const ring: number[] = [];
    let k = 0;
    doc.edit('build', () => {
      for (let i = 0; i < 6; i++) ring.push(doc.addAtom(200 + L * Math.cos(((-120 + 60 * i) * Math.PI) / 180), 200 + L * Math.sin(((-120 + 60 * i) * Math.PI) / 180), 6).id);
      ring.forEach((id, i) => doc.addBond(id, ring[(i + 1) % 6], i === 0 ? 2 : 1));
      doc.addBond(ring[0], doc.addAtom(200 - 0.3 * L, 200 - 1.6 * L, 6).id, 1);
      k = doc.addAtom(200, 200 - 4 * L, 6, { radical: 'singlet' }).id;
    });
    pushTo(doc, { kind: 'bond', id: doc.bondBetween(ring[0], ring[1])!.id }, { kind: 'gap', a1: ring[1], a2: k });
    pushTo(doc, { kind: 'atom', id: k }, { kind: 'gap', a1: k, a2: ring[0] });
    const out = productDrawing(doc, readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())))!;
    expect(out.bondBetween(k, ring[0])).toBeTruthy();
    const p = out.atoms.get(k)!;
    expect(Math.hypot(p.x - 200, p.y - 200)).toBeGreaterThan(1.2 * L);
  });
});

describe('Opening a V3000 molfile', () => {
  it('goes on to the next line after a "-" with spaces after it', () => {
    // A V3000 line that ends in "-" goes on in the next line (BIOVIA CTfile Formats 2020, "The
    // Extended Connection Table", line continuation); hydroxide's O carries the charge -1.
    const text = ['', '  made for a test', '', '  0  0  0     0  0            999 V3000',
      'M  V30 BEGIN CTAB', 'M  V30 COUNTS 2 1 0 0 0', 'M  V30 BEGIN ATOM',
      'M  V30 1 H 0 0 0 0', 'M  V30 2 O 0.96 0 0 0 -   ', 'M  V30 CHG=-1',
      'M  V30 END ATOM', 'M  V30 BEGIN BOND', 'M  V30 1 1 1 2', 'M  V30 END BOND', 'M  V30 END CTAB', 'M  END', ''].join('\n');
    const mol = readMolfile(text)!;
    expect(mol.atoms.map((a) => a.charge ?? 0)).toEqual([0, -1]);
    expect(mol.bonds).toHaveLength(1);
    // and the same in a V3000 reaction file (an RXN, as pasted), hydroxide as its one reactant
    const rxn = ['$RXN V3000', '', '  made for a test', '', 'M  V30 COUNTS 1 0', 'M  V30 BEGIN REACTANT', 'M  V30 BEGIN CTAB', 'M  V30 COUNTS 2 1 0 0 0', 'M  V30 BEGIN ATOM',
      'M  V30 1 H 0 0 0 0', 'M  V30 2 O 0.96 0 0 0 -   ', 'M  V30 CHG=-1', 'M  V30 END ATOM', 'M  V30 BEGIN BOND', 'M  V30 1 1 1 2', 'M  V30 END BOND', 'M  V30 END CTAB',
      'M  V30 END REACTANT', 'M  END', ''].join('\n');
    const r = readMolfile(parseRxn(rxn)!.reactants[0])!;
    expect(r.atoms.map((a) => a.charge ?? 0)).toEqual([0, -1]);
  });
});
