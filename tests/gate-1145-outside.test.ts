// Fixes for the verified outside-review findings on the staging-gate mediums (coordinators #321
// on #1145): Join and the charge signs stuck to the atom that goes, and a saved template's =O on
// a variable attachment.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { makePin } from '../src/chem/pins';
import { joinAtoms } from '../src/chem/join';
import { freePlacement, parseOwnTemplates, placeTemplate, templateFromAtoms, type Template } from '../src/chem/templates';
import { freeLigandTemplate } from '../src/chem/expand';
import { templateIcon } from '../src/ui/template-icons';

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
      const at = { x: doc.atoms.get(n)!.x + 6, y: doc.atoms.get(n)!.y - 6 };
      sign = doc.addShape({ kind: 'symbol', symbol: 'CirclePlus', x1: at.x - 3, y1: at.y - 3, x2: at.x + 3, y2: at.y + 3, pin: makePin(doc, 'atom', [n], at) ?? undefined }).id;
    });
    expect(doc.shapes.get(sign)!.pin!.ref).toContain(c2);
    doc.edit('Join', () => joinAtoms(doc, c2, n));
    const kept = doc.atoms.get(c2)!;
    expect(kept.charge).toBe(1);
    expect(kept.hideCharge).toBe(true);
    expect(doc.shapes.get(sign)?.pin?.ref[0]).toBe(c2);
    // (beside the kept atom, where its pin holds it, not left where the N was)
    const sh = doc.shapes.get(sign)!, mid = { x: (sh.x1 + sh.x2) / 2, y: (sh.y1 + sh.y2) / 2 };
    expect(Math.hypot(mid.x - kept.x, mid.y - kept.y)).toBeLessThan(0.8 * L);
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

describe('Join leaves a radical ion as the charge command would (review of #1145)', () => {
  it('lets a •+ take a charge of one, with no other sign beside it', () => {
    const { doc, kept, signs } = ethaneAndN({ charge: 2, hideCharge: true, radical: 'doublet' }, 'RadicalCation', { patch: { charge: -1, hideCharge: true }, sign: 'CircleMinus' });
    expect(kept.charge).toBe(1);
    expect(signs).toHaveLength(0);
    expect([...doc.shapes.values()].map((s) => s.symbol)).toEqual(['RadicalCation']);
  });
  it('leaves a •+ that no longer shows a charge as a plain dot beside the kept atom', () => {
    const { doc, kept } = ethaneAndN({ charge: 1, hideCharge: true, radical: 'doublet' }, 'RadicalCation', { patch: { charge: -1, hideCharge: true }, sign: 'CircleMinus' });
    expect(kept.charge).toBe(0);
    expect(kept.radical).toBe('doublet');
    const dots = [...doc.shapes.values()].filter((s) => s.symbol === 'Electron');
    expect(dots).toHaveLength(1);
    expect(dots[0].pin?.ref[0]).toBe(kept.id);
    expect(Math.hypot(dots[0].x1 - kept.x, dots[0].y1 - kept.y)).toBeLessThan(0.8 * doc.style.bondLength);
  });
});

describe('Join shows one radical mark in its place (round 2 of #321 on #1145)', () => {
  /** C2-C1-N in one structure, each end given its patch and a sign stuck to it; N joined onto C2. */
  const chain = (cPatch: object, cSign: string, nPatch: object, nSign: string) => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let c2 = 0, n = 0;
    doc.edit('Draw', () => {
      c2 = doc.addAtom(100, 100).id;
      const c1 = doc.addAtom(100 + L, 100).id;
      n = doc.addAtom(100 + L + L / 2, 100 + L * 0.87, 7).id;
      doc.addBond(c2, c1, 1);
      doc.addBond(c1, n, 1);
      doc.updateAtom(c2, cPatch);
      doc.updateAtom(n, { label: 'N', ...nPatch });
      for (const [id, sym] of [[c2, cSign], [n, nSign]] as const) {
        const at = { x: doc.atoms.get(id)!.x + 6, y: doc.atoms.get(id)!.y - 6 };
        doc.addShape({ kind: 'symbol', symbol: sym, x1: at.x - 3, y1: at.y - 3, x2: at.x + 3, y2: at.y + 3, pin: makePin(doc, 'atom', [id], at) ?? undefined });
      }
    });
    doc.edit('Join', () => joinAtoms(doc, c2, n));
    return { doc, kept: doc.atoms.get(c2)! };
  };
  it('leaves the kept atom\'s own radical sign where it was as it turns to a dot', () => {
    // (in one structure, so the join's shift from the N to C2 is not zero)
    const { doc, kept } = chain({ charge: 1, hideCharge: true, radical: 'doublet' }, 'RadicalCation', { charge: -1, hideCharge: true }, 'CircleMinus');
    expect(kept.charge).toBe(0);
    const dots = [...doc.shapes.values()].filter((s) => s.symbol === 'Electron');
    expect(dots).toHaveLength(1);
    expect(Math.hypot(dots[0].x1 - (kept.x + 6), dots[0].y1 - (kept.y - 6))).toBeLessThan(1);
  });
  it('keeps the radical sign that shows the charge when the kept atom shows its own dot', () => {
    const { doc, kept } = chain({ radical: 'doublet' }, 'Electron', { charge: 1, hideCharge: true, radical: 'doublet' }, 'RadicalCation');
    expect(kept.charge).toBe(1);
    expect(kept.hideCharge).toBe(true);
    const marks = [...doc.shapes.values()].filter((s) => ['Electron', 'RadicalCation', 'RadicalAnion'].includes(s.symbol ?? ''));
    expect(marks.map((s) => s.symbol)).toEqual(['RadicalCation']);
    expect(marks[0].pin?.ref[0]).toBe(kept.id);
  });
  it('gives two radicals joined into one a single dot', () => {
    const { doc, kept } = ethaneAndN({ charge: 1, hideCharge: true, radical: 'doublet' }, 'RadicalCation', { patch: { charge: 1, hideCharge: true, radical: 'doublet' }, sign: 'RadicalCation' });
    expect(kept.charge).toBe(2);
    expect([...doc.shapes.values()].filter((s) => ['Electron', 'RadicalCation', 'RadicalAnion'].includes(s.symbol ?? ''))).toHaveLength(1);
  });
  it('keeps the group and hiding of a radical sign it turns to a dot', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let c2 = 0, n = 0;
    doc.edit('Draw', () => {
      const c1 = doc.addAtom(100, 100).id;
      c2 = doc.addAtom(100 + L, 100).id;
      doc.addBond(c1, c2, 1);
      n = doc.addAtom(300, 100, 7).id;
      doc.updateAtom(n, { label: 'N', charge: 1, hideCharge: true, radical: 'doublet' });
      doc.updateAtom(c2, { charge: -1, hideCharge: true });
      const at = { x: 306, y: 94 };
      doc.addShape({ kind: 'symbol', symbol: 'RadicalCation', x1: at.x - 3, y1: at.y - 3, x2: at.x + 3, y2: at.y + 3, grp: 7, hidden: true, pin: makePin(doc, 'atom', [n], at) ?? undefined });
    });
    doc.edit('Join', () => joinAtoms(doc, c2, n));
    const dot = [...doc.shapes.values()].find((s) => s.symbol === 'Electron')!;
    expect(dot.grp).toBe(7);
    expect(dot.hidden).toBe(true);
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
  it('reads only an order the drawing has', () => {
    const t = templateFromAtoms(drawn(1), drawn(1).atoms.keys(), 'Mine', 'own-1')!;
    const raw = JSON.parse(JSON.stringify(t));
    for (const bad of [7.3, 0, -1, '2', 1e9]) {
      raw.variable[0][5] = bad;
      expect(parseOwnTemplates([raw])[0].variable).toBeUndefined();
    }
  });
  it('in Expand, as a free ligand', () => {
    // (a made-up ligand on a metal: a benzene ring bonded to the metal, with an =O on any of its atoms)
    const ring = Array.from({ length: 6 }, (_, i) => [Math.cos(i * Math.PI / 3), Math.sin(i * Math.PI / 3), 'C'] as [number, number, string]);
    const t = {
      id: 'x', name: 'X', group: 'own', onMetal: true, attach: 0,
      atoms: [[-2, 0, 'Pd'], ...ring, [3, 0, 'O']], bonds: [[0, 1, 1], ...ring.map((_, i) => [1 + i, 1 + ((i + 1) % 6), 1])],
      variable: [[7, [1, 2, 3, 4, 5, 6], [1, 2, 3, 4, 5, 6], 'solid', null, 2]],
    } as unknown as Template;
    const free = freeLigandTemplate(t)!;
    expect(free.variable![0][5]).toBe(2);
  });
  it('and draws it double in the template icon', () => {
    const t = templateFromAtoms(drawn(1), drawn(1).atoms.keys(), 'Mine', 'own-1')!;
    const single = { ...t, variable: t.variable!.map((v) => v.slice(0, 3) as typeof v) };
    const lines = (x: Template) => (templateIcon(x).match(/<line /g) ?? []).length;
    expect(lines(t)).toBe(lines(single) + 1);
  });
  it('and draws an aromatic one as two lines and a quadruple one as four in the icon', () => {
    const t = templateFromAtoms(drawn(1), drawn(1).atoms.keys(), 'Mine', 'own-1')!;
    const withOrder = (o: number) => ({ ...t, variable: t.variable!.map((v) => [v[0], v[1], v[2], v[3] ?? 'solid', null, o] as typeof v) });
    const lines = (x: Template) => (templateIcon(x).match(/<line /g) ?? []).length;
    expect(lines(withOrder(1.5))).toBe(lines(withOrder(1)) + 1);
    expect(lines(withOrder(4))).toBe(lines(withOrder(1)) + 3);
  });
  it('and bonds its =O singly to an O already there with no room for a double bond', () => {
    const t = templateFromAtoms(drawn(1), drawn(1).atoms.keys(), 'Mine', 'own-1')!;
    const [back] = parseOwnTemplates(JSON.parse(JSON.stringify([t])));
    const pl = freePlacement({ x: 300, y: 300 }, new Doc().style.bondLength);
    const probe = new Doc();
    probe.edit('Place', () => placeTemplate(probe, back, pl));
    const o = [...probe.atoms.values()].find((a) => a.z === 8)!;
    // (an O already bonded to a carbon, as methanol's, where the template's O goes)
    const out = new Doc();
    out.edit('Draw', () => { const oo = out.addAtom(o.x, o.y, 8).id; out.addBond(out.addAtom(o.x + 30, o.y).id, oo, 1); });
    out.edit('Place', () => placeTemplate(out, back, pl));
    const oo = [...out.atoms.values()].find((a) => a.z === 8)!;
    expect((out.adj.get(oo.id) ?? []).reduce((t2, b) => t2 + out.bonds.get(b)!.order, 0)).toBe(2);
  });
});
