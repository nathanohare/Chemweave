// Fixes for the verified outside-review findings on the staging-gate mediums (coordinators #321
// on #1145): Join and the charge signs stuck to the atom that goes, and a saved template's =O on
// a variable attachment.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { makePin } from '../src/chem/pins';
import { joinAtoms } from '../src/chem/join';
import { freePlacement, parseOwnTemplates, placeTemplate, templateFromAtoms } from '../src/chem/templates';

/** Ethane C1-C2 and an N, each given its patch, with a sign stuck to the N (and one to C2 when asked). */
function ethaneAndN(nPatch: object, nSign: string, keep?: { patch: object; sign: string }) {
  const doc = new Doc();
  const L = doc.style.bondLength;
  let c2 = 0, n = 0;
  doc.edit('Draw', () => {
    const c1 = doc.addAtom(100, 100).id;
    c2 = doc.addAtom(100 + L, 100).id;
    doc.addBond(c1, c2, 1);
    n = doc.addAtom(300, 100, 7).id;
    doc.updateAtom(n, { label: 'N', ...nPatch });
    const at = { x: 306, y: 94 };
    doc.addShape({ kind: 'symbol', symbol: nSign, x1: at.x - 3, y1: at.y - 3, x2: at.x + 3, y2: at.y + 3, pin: makePin(doc, 'atom', [n], at) ?? undefined });
    if (keep) {
      doc.updateAtom(c2, keep.patch);
      const k = { x: 100 + L + 6, y: 94 };
      doc.addShape({ kind: 'symbol', symbol: keep.sign, x1: k.x - 3, y1: k.y - 3, x2: k.x + 3, y2: k.y + 3, pin: makePin(doc, 'atom', [c2], k) ?? undefined });
    }
  });
  doc.edit('Join', () => joinAtoms(doc, c2, n));
  const signs = [...doc.shapes.values()].filter((s) => s.kind === 'symbol' && ['CirclePlus', 'CircleMinus', 'Plus', 'Minus'].includes(s.symbol ?? ''));
  return { doc, kept: doc.atoms.get(c2)!, signs };
}

describe('Join takes a charge sign of the atom that goes over (#321 on #1145)', () => {
  it('when the kept atom is one of the atoms that frame the sign', () => {
    // C2-C1-N: the sign on N is framed by N, C1 and C2; N is joined onto C2
    const doc = new Doc();
    const L = doc.style.bondLength;
    let c2 = 0, n = 0, sign = 0;
    doc.edit('Draw', () => {
      c2 = doc.addAtom(100, 100).id;
      const c1 = doc.addAtom(100 + L, 100).id;
      n = doc.addAtom(100 + L + L / 2, 100 + L * 0.87, 7).id;
      doc.addBond(c2, c1, 1);
      doc.addBond(c1, n, 1);
      doc.updateAtom(n, { label: 'N', charge: 1, hideCharge: true });
      const at = { x: n ? doc.atoms.get(n)!.x + 6 : 0, y: doc.atoms.get(n)!.y - 6 };
      sign = doc.addShape({ kind: 'symbol', symbol: 'CirclePlus', x1: at.x - 3, y1: at.y - 3, x2: at.x + 3, y2: at.y + 3, pin: makePin(doc, 'atom', [n], at) ?? undefined }).id;
    });
    expect(doc.shapes.get(sign)!.pin!.ref).toContain(c2);
    doc.edit('Join', () => joinAtoms(doc, c2, n));
    const kept = doc.atoms.get(c2)!;
    expect(kept.charge).toBe(1);
    expect(kept.hideCharge).toBe(true);
    expect(doc.shapes.get(sign)?.pin?.ref[0]).toBe(c2);
  });

  it('when the sign is a plain + moved off the label', () => {
    const { kept, signs } = ethaneAndN({ charge: 1, hideCharge: true }, 'Plus');
    expect(kept.charge).toBe(1);
    expect(kept.hideCharge).toBe(true);
    expect(signs.map((s) => s.symbol)).toEqual(['Plus']);
  });

  it('leaves no sign when opposite charges cancel', () => {
    const { kept, signs } = ethaneAndN({ charge: 1, hideCharge: true }, 'CirclePlus', { patch: { charge: -1, hideCharge: true }, sign: 'CircleMinus' });
    expect(kept.charge).toBe(0);
    expect(kept.hideCharge).toBeFalsy();
    expect(signs).toHaveLength(0);
  });

  it('shows a charge of two in the label, not as two signs', () => {
    const { kept, signs } = ethaneAndN({ charge: 1, hideCharge: true }, 'CirclePlus', { patch: { charge: 1, hideCharge: true }, sign: 'CirclePlus' });
    expect(kept.charge).toBe(2);
    expect(kept.hideCharge).toBeFalsy();
    expect(signs).toHaveLength(0);
  });
});

describe('a saved template keeps a variable attachment double (#321 on #1145)', () => {
  /** Benzene with `groups` O atoms double-bonded to one variable point over the ring. */
  const drawn = (groups: number) => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const ring: number[] = [];
    doc.edit('Draw', () => {
      for (let i = 0; i < 6; i++) ring.push(doc.addAtom(200 + L * Math.cos(i * Math.PI / 3), 200 + L * Math.sin(i * Math.PI / 3)).id);
      for (let i = 0; i < 6; i++) doc.addBond(ring[i], ring[(i + 1) % 6], 1);
      const at = doc.centreOf({ multi: ring, ringOf: ring })!;
      const pt = doc.addAtom(at.x, at.y, 0, { multi: ring.slice(), ringOf: ring.slice(), variable: true });
      for (let g = 0; g < groups; g++) {
        const o = doc.addAtom(at.x + 3 * L, at.y + g * L, 8);
        doc.updateAtom(o.id, { label: 'O' });
        doc.addBond(o.id, pt.id, 2);
      }
    });
    return doc;
  };
  const placedBack = (doc: Doc) => {
    const t = templateFromAtoms(doc, doc.atoms.keys(), 'Mine', 'own-1')!;
    const [back] = parseOwnTemplates(JSON.parse(JSON.stringify([t])));
    const out = new Doc();
    out.edit('Place', () => placeTemplate(out, back, freePlacement({ x: 300, y: 300 }, out.style.bondLength)));
    const pt = [...out.atoms.values()].find((a) => a.variable)!;
    return (out.adj.get(pt.id) ?? []).map((b) => out.bonds.get(b)!.order);
  };
  it('for one =O', () => expect(placedBack(drawn(1))).toEqual([2]));
  it('for two on one shared point', () => expect(placedBack(drawn(2))).toEqual([2, 2]));
});
