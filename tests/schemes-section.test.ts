// @vitest-environment jsdom
//
// Schemes, Smart Schemes, curved arrows and species read from text (a review of 2026-12-01):
// circled charges keep their size on a turned structure in the next intermediate, the arrow
// checks count a pyridine-type N and a lone H right, lone pairs drawn either way round and next to
// a point of attachment, charges written after a bracketed formula, sodium TFA, RXN counts,
// previews with their own role reach, snake rows of one step, backwards arrows down the page,
// loops with no species of their own, rows joined by any atom of a structure, a species with no
// steps in a branching scheme, + buttons on curved arrows, and a Smart Scheme's text size.

import { afterEach, describe, expect, it } from 'vitest';
import { Doc, type Arrow, type Doc as DocType } from '../src/model';
import { interpretArrow, plainMeasure, reactionSteps, schemeItems, setRoleLimits } from '../src/chem/reaction';
import { endPointToward, pairOwner, pushArrow, pushPins, type PushEnd } from '../src/chem/mechanism';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { circleRings } from '../src/chem/aromatic';
import { implicitHydrogens } from '../src/chem/elements';
import { atomWarnings } from '../src/chem/warnings';
import { readSpecies } from '../src/chem/species';
import { parseRxn } from '../src/chem/reaction-io';
import { readScene } from '../src/io/chem-formats';
import { DEFAULT_SCHEME_PREFS, setSchemePrefs, withSchemePrefs } from '../src/chem/scheme-layout';
import { applyArrange, planArrange, type Scope } from '../src/chem/scheme-arrange';
import { readTree } from '../src/chem/scheme-tree';
import { CYCLE_PRESETS, buildCycle, type CycleSpec } from '../src/chem/cycles';
import { canRemoveSlot, formatSmart, makeSmart, readSmart, removeLoop, removeSlot, slotName, smartMarks } from '../src/chem/smart-scheme';
import { cleanFormat } from '../src/chem/smart-format';
import type { Selection } from '../src/editor/arrange';
import { pathPoints } from '../src/arrow-path';
import { ownSymbols } from '../src/editor/editor';
import { bezPathAt } from '../src/objects';
import { angleOf, DEG, sub } from '../src/geom';

afterEach(() => { setSchemePrefs(DEFAULT_SCHEME_PREFS); setRoleLimits({}); });

const L = new Doc().style.bondLength;
const LOOK = { headType: 'solid', line: 'solid', noGo: false, equilibrium: false } as const;

/** An electron-pushing arrow from one thing to another, stuck to both (as the curved-arrow tool draws one). */
function push(doc: Doc, from: PushEnd, to: PushEnd, fishhook = false): number {
  const p = pushArrow(doc, plainMeasure(doc), from, to)!;
  expect(p).not.toBeNull();
  return doc.edit('arrow', () => doc.addArrow({
    ...LOOK, tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p),
    headStyle: fishhook ? 'halfLeft' : 'full', tailStyle: 'none', headLength: 6, headWidth: 1.5,
  }).id);
}
function readArrows(doc: Doc) {
  const reading = readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys()));
  return { reading, out: productDrawing(doc, reading), errors: reading.issues.filter((i) => i.level === 'error').map((i) => i.text) };
}
const atomEnd = (id: number): PushEnd => ({ kind: 'atom', id });

describe('curved arrows and the next intermediate', () => {
  it('a circled charge on a structure turned to make the new bond keeps its size', () => {
    const doc = new Doc();
    const ids = doc.edit('build', () => {
      // 1-bromobutane, and an alkoxide with a circled N+ at its far end, drawn below it
      const c1 = doc.addAtom(200, 100, 6).id, br = doc.addAtom(200 + L, 100, 35).id;
      const c2 = doc.addAtom(200 - 0.87 * L, 100 + 0.5 * L, 6).id, c3 = doc.addAtom(200 - 1.73 * L, 100, 6).id, c4 = doc.addAtom(200 - 2.6 * L, 100 + 0.5 * L, 6).id;
      doc.addBond(c1, br); doc.addBond(c1, c2); doc.addBond(c2, c3); doc.addBond(c3, c4);
      const o = doc.addAtom(200, 100 + 2 * L, 8, { charge: -1 }).id;
      const c = doc.addAtom(200, 100 + 3 * L, 6).id;
      const n = doc.addAtom(200, 100 + 4 * L, 7, { charge: 1, hideCharge: true }).id;
      doc.addBond(o, c); doc.addBond(c, n);
      const at = doc.atoms.get(n)!;
      doc.addShape({ kind: 'symbol', symbol: 'CirclePlus', x1: at.x + 5, y1: at.y - 8, x2: at.x + 11, y2: at.y - 2 });
      return { c1, br, o, n };
    });
    push(doc, atomEnd(ids.o), atomEnd(ids.c1));
    push(doc, { kind: 'bond', id: doc.bondBetween(ids.c1, ids.br)!.id }, atomEnd(ids.br));
    const { out, errors } = readArrows(doc);
    expect(errors).toEqual([]);
    // (the alkoxide was turned, by other than a right angle, to bring it alongside)
    const was = angleOf(sub(doc.atoms.get(ids.n)!, doc.atoms.get(ids.o)!)), now = angleOf(sub(out!.atoms.get(ids.n)!, out!.atoms.get(ids.o)!));
    expect(Math.abs(Math.sin(2 * (now - was)))).toBeGreaterThan(Math.sin(10 * DEG));
    const s = [...out!.shapes.values()].find((x) => x.symbol === 'CirclePlus')!;
    expect(Math.abs(s.x2 - s.x1)).toBeCloseTo(6, 6);
    expect(Math.abs(s.y2 - s.y1)).toBeCloseTo(6, 6);
  });

  it('a pyridine N drawn aromatic has one lone pair: two fishhooks bonding it to a methyl radical would give it nine electrons', () => {
    // Pyridine's N gives the ring one of its double bonds and keeps one lone pair in the ring's
    // plane (Organic Chemistry, Oxford University Press, 2nd ed. 2012, aromatic heterocycles); four
    // bonds and one more electron would be nine electrons round N, past its octet.
    const doc = new Doc();
    const ids = doc.edit('build', () => {
      const ring: number[] = [];
      for (let k = 0; k < 6; k++) ring.push(doc.addAtom(100 + L * Math.cos(k * Math.PI / 3), 100 + L * Math.sin(k * Math.PI / 3), k === 0 ? 7 : 6).id);
      for (let k = 0; k < 6; k++) doc.addBond(ring[k], ring[(k + 1) % 6], 1.5);
      const me = doc.addAtom(100 + 3 * L, 100, 6, { radical: 'doublet' }).id;
      return { n: ring[0], me };
    });
    push(doc, atomEnd(ids.n), { kind: 'gap', a1: ids.n, a2: ids.me }, true);
    push(doc, atomEnd(ids.me), { kind: 'gap', a1: ids.n, a2: ids.me }, true);
    const { errors } = readArrows(doc);
    expect(errors.some((t) => /nitrogen would end up with 9 electrons/.test(t))).toBe(true);
  });

  it('N-methylpyridinium and a pyridine N-oxide\'s N have no lone pair: two fishhooks bonding them to a methyl radical are caught', () => {
    // N-methylpyridinium and pyridine N-oxide: the ring N+ makes four bonds and has no lone pair
    // (Organic Chemistry, 2nd ed., Oxford University Press, 2012, aromatic heterocycles)
    for (const sub of [{ z: 6, charge: 0 }, { z: 8, charge: -1 }]) {
      const doc = new Doc();
      const ids = doc.edit('build', () => {
        const ring: number[] = [];
        for (let k = 0; k < 6; k++) ring.push(doc.addAtom(100 + L * Math.cos(k * Math.PI / 3), 100 + L * Math.sin(k * Math.PI / 3), k === 0 ? 7 : 6, k === 0 ? { charge: 1 } : {}).id);
        for (let k = 0; k < 6; k++) doc.addBond(ring[k], ring[(k + 1) % 6], 1.5);
        const x = doc.addAtom(100 + L * Math.cos(Math.PI), 100 + 2 * L, sub.z, { charge: sub.charge }).id;
        doc.addBond(ring[0], x, 1);
        const me = doc.addAtom(100 + 3 * L, 100, 6, { radical: 'doublet' }).id;
        return { n: ring[0], me };
      });
      push(doc, atomEnd(ids.n), { kind: 'gap', a1: ids.n, a2: ids.me }, true);
      push(doc, atomEnd(ids.me), { kind: 'gap', a1: ids.n, a2: ids.me }, true);
      const { reading, errors } = readArrows(doc);
      expect(errors.length).toBeGreaterThan(0);
      expect(reading.issues.some((i) => i.level === 'error' && i.atoms.includes(ids.n))).toBe(true);
    }
  });

  // OpenStax Organic Chemistry, “Aromatic Ions”: the charged carbon has three sigma bonds,
  // including one to H, with a lone pair in cyclopentadienide and an empty orbital in tropylium.
  // For H⁺ and OH⁻, see the same textbook's “Acids and Bases: The Lewis Definition.”
  it.each([
    { name: 'cyclopentadienyl anion', n: 5, charge: -1 },
    { name: 'tropylium', n: 7, charge: 1 },
  ])('counts the charged carbon and retains its H in $name', ({ n, charge }) => {
    for (const explicit of [true, false]) {
      const doc = new Doc();
      const { c, other } = doc.edit('Draw Ring', () => {
        const ring = Array.from({ length: n }, (_, k) => {
          const angle = k * 2 * Math.PI / n;
          return doc.addAtom(100 + L * Math.cos(angle), 100 + L * Math.sin(angle), 6, { charge: k === 0 ? charge : 0 }).id;
        });
        for (let k = 0; k < n; k++) doc.addBond(ring[k], ring[(k + 1) % n], 1.5);
        const c = ring[0];
        if (explicit) doc.addBond(c, doc.addAtom(100 + 2 * L, 100, 1).id, 1);
        const other = charge < 0 ? doc.addAtom(100 + 4 * L, 100, 1, { charge: 1 }) : doc.addAtom(100 + 4 * L, 100, 8, { charge: -1 });
        return { c, other: other.id };
      });
      expect(atomWarnings(doc, doc.atoms.get(c)!)).toEqual([]);
      if (charge < 0) push(doc, atomEnd(c), atomEnd(other));
      else push(doc, atomEnd(other), atomEnd(c));
      const { reading, out, errors } = readArrows(doc);
      expect(errors).toEqual([expect.stringContaining('single and double bonds')]);
      expect(out).toBeNull();
      expect(reading.after.get(c)).toMatchObject({ charge: 0, h: explicit ? 0 : 1 });
    }
  });

  it.each([
    { name: 'phenyl anion', charge: -1 },
    { name: 'phenyl cation', charge: 1 },
  ])('gives the charged carbon of a $name drawn with a circle no hydrogen', ({ charge }) => {
    // Clayden, Greeves and Warren, Organic Chemistry, 2nd ed. (Oxford University Press, 2012),
    // ch. 22 (aryl cations) and ch. 9 (aryllithiums): the charged carbon of C6H5+ or C6H5- keeps its
    // place in the ring's six pi electrons, its empty orbital or lone pair in the plane, with no H
    const doc = new Doc();
    const c = doc.edit('Draw Ring', () => {
      const ring = Array.from({ length: 6 }, (_, k) => {
        const angle = k * Math.PI / 3;
        return doc.addAtom(100 + L * Math.cos(angle), 100 + L * Math.sin(angle), 6, { charge: k === 0 ? charge : 0 }).id;
      });
      for (let k = 0; k < 6; k++) doc.addBond(ring[k], ring[(k + 1) % 6], 1.5);
      return ring[0];
    });
    expect(doc.valenceSum(c)).toBe(3);
    expect(atomWarnings(doc, doc.atoms.get(c)!)).toEqual([]);
  });

  /** A ring drawn with 1.5 bonds, from atomic numbers (the first atom at angle 0), its charges and atoms on it. */
  function circleRing(zs: number[], charges: number[] = [], subs: { at: number; z: number }[] = []): { doc: Doc; ring: number[] } {
    const doc = new Doc();
    const n = zs.length;
    const ring = doc.edit('Draw Ring', () => {
      const ring = zs.map((z, k) => doc.addAtom(100 + L * Math.cos(k * 2 * Math.PI / n), 100 + L * Math.sin(k * 2 * Math.PI / n), z, { charge: charges[k] ?? 0 }).id);
      for (let k = 0; k < n; k++) doc.addBond(ring[k], ring[(k + 1) % n], 1.5);
      for (const { at, z } of subs) {
        const a = doc.atoms.get(ring[at])!;
        doc.addBond(ring[at], doc.addAtom(100 + 2 * (a.x - 100), 100 + 2 * (a.y - 100), z).id, 1);
      }
      return ring;
    });
    return { doc, ring };
  }
  const ringH = (doc: Doc, ids: number[]) => ids.reduce((h, id) => {
    const a = doc.atoms.get(id)!;
    return h + (a.z === 6 ? implicitHydrogens(6, doc.valenceSum(id), a.charge) : 0);
  }, 0);

  it.each([
    // PubChem, "Thiophene" (CID 8030) and "Furan" (CID 8029): C4H4S and C4H4O, four ring C–H; the
    // 2-thienyl and 2-furyl anions (as from 2-thienyllithium, Clayden, Greeves and Warren, Organic
    // Chemistry, 2nd ed., Oxford University Press, 2012, ch. 29) have lost the H on C2, leaving three
    { name: '2-thienyl anion', hetero: 16, subs: [] },
    { name: '2-furyl anion', hetero: 8, subs: [] },
    // PubChem, "Pyrrole" (CID 8027): C4H5N, four ring C–H; the NH-pyrrol-2-yl anion keeps N–H, three C–H
    { name: 'NH-pyrrol-2-yl anion', hetero: 7, subs: [{ at: 0, z: 1 }] },
  ])('gives the charged carbon of a $name drawn with a circle no hydrogen: the heteroatom brings the lone pair', ({ hetero, subs }) => {
    const { doc, ring } = circleRing([hetero, 6, 6, 6, 6], [0, -1], subs);
    expect(ringH(doc, ring)).toBe(3);
    expect(implicitHydrogens(6, doc.valenceSum(ring[1]), -1)).toBe(0);
    expect(atomWarnings(doc, doc.atoms.get(ring[1])!)).toEqual([]);
  });

  it('gives C2 of N-methylimidazol-2-ide and of its N-heterocyclic carbene drawn C⁻/N⁺ no hydrogen', () => {
    // PubChem, "1-Methylimidazole" (CID 1390): C4H6N2, with H on C2, C4 and C5; the 2-ide has lost
    // the C2 H (Arduengo-type carbenes: Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., ch. 40)
    for (const charges of [[0, -1], [1, -1]]) {
      const { doc, ring } = circleRing([7, 6, 7, 6, 6], charges, [{ at: 0, z: 6 }, ...(charges[0] ? [{ at: 2, z: 6 }] : [])]);
      expect(implicitHydrogens(6, doc.valenceSum(ring[1]), -1)).toBe(0);
      expect(ringH(doc, ring)).toBe(2);
    }
  });

  it.each([
    // OpenStax Organic Chemistry, "Aromatic Ions": C5H5⁻ and C7H7⁺, one H on every ring carbon
    { name: 'cyclopentadienide', n: 5, charge: -1, h: 5 },
    { name: 'tropylium', n: 7, charge: 1, h: 7 },
  ])('still gives every ring carbon of $name drawn with a circle one hydrogen', ({ n, charge, h }) => {
    const { doc, ring } = circleRing(Array.from({ length: n }, () => 6), [charge]);
    expect(ringH(doc, ring)).toBe(h);
  });

  it('keeps both lone pairs on tellurium when tellurophene is drawn with a circle', () => {
    // PubChem, “Tellurophene,” 2D structure: neutral Te has two single bonds.
    // The IUPAC periodic table places Te in group 16, so that leaves four nonbonding electrons.
    const doc = new Doc();
    const { te, h1, h2 } = doc.edit('Draw Ring', () => {
      const ring = Array.from({ length: 5 }, (_, k) => {
        const angle = k * 2 * Math.PI / 5;
        return doc.addAtom(100 + L * Math.cos(angle), 100 + L * Math.sin(angle), k === 0 ? 52 : 6).id;
      });
      for (let k = 0; k < ring.length; k++) doc.addBond(ring[k], ring[(k + 1) % ring.length], k === 1 || k === 3 ? 2 : 1);
      expect(circleRings(doc, [])).toBe(1);
      return { te: ring[0], h1: doc.addAtom(100 + 3 * L, 100 - L, 1, { charge: 1 }).id, h2: doc.addAtom(100 + 3 * L, 100 + L, 1, { charge: 1 }).id };
    });
    push(doc, atomEnd(te), atomEnd(h1));
    push(doc, atomEnd(te), atomEnd(h2));
    expect(readArrows(doc).errors).toEqual([]);
  });

  it('reads the lone pair on N-methylpyrrole and requires explicit ring bonds for the product', () => {
    // N-methylpyrrole: the N's lone pair is part of the aromatic sextet; it has two non-bonding
    // electrons (Organic Chemistry, 2nd ed., Oxford University Press, 2012, aromatic heterocycles).
    // Giving that pair to H⁺ leaves N with four single bonds and breaks the ring's conjugation.
    const doc = new Doc();
    const ids = doc.edit('build', () => {
      const ring: number[] = [];
      for (let k = 0; k < 5; k++) ring.push(doc.addAtom(100 + L * Math.cos(k * 2 * Math.PI / 5), 100 + L * Math.sin(k * 2 * Math.PI / 5), k === 0 ? 7 : 6).id);
      for (let k = 0; k < 5; k++) doc.addBond(ring[k], ring[(k + 1) % 5], 1.5);
      const me = doc.addAtom(100 + 2 * L, 100, 6).id;
      doc.addBond(ring[0], me, 1);
      const h = doc.addAtom(100, 100 - 3 * L, 1, { charge: 1 }).id;
      return { n: ring[0], h };
    });
    push(doc, atomEnd(ids.n), atomEnd(ids.h));
    const { out, errors } = readArrows(doc);
    expect(errors).toEqual([expect.stringContaining('single and double bonds')]);
    expect(out).toBeNull();
  });

  it('a lone H (with its implicit H, as H2) can\'t take another bond', () => {
    // H2: a hydrogen makes one bond, two electrons in its shell
    // (Organic Chemistry, 2nd ed., Oxford University Press, 2012, chapter on atomic and molecular orbitals)
    const doc = new Doc();
    const ids = doc.edit('build', () => ({ h: doc.addAtom(100, 100, 1).id, o: doc.addAtom(100 + 2 * L, 100, 8, { charge: -1 }).id }));
    push(doc, atomEnd(ids.o), atomEnd(ids.h));
    const { errors } = readArrows(doc);
    expect(errors.some((t) => /hydrogen would have two bonds/.test(t))).toBe(true);
  });

  it('an arrow from a lone pair starts as far out whichever way round the pair was drawn', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    doc.edit('b', () => doc.addAtom(100, 100, 8, { charge: -1 }));
    const pair = doc.edit('s', () => doc.addShape({ kind: 'symbol', symbol: 'LonePair', x1: 96, y1: 92, x2: 104, y2: 86 }));
    const one = endPointToward(doc, m, { kind: 'pair', id: pair.id }, { x: 100, y: 50 }, 'start');
    doc.edit('flip', () => doc.updateShape(pair.id, { x1: 104, y1: 86, x2: 96, y2: 92 }));
    const two = endPointToward(doc, m, { kind: 'pair', id: pair.id }, { x: 100, y: 50 }, 'start');
    expect(two.x).toBeCloseTo(one.x, 6);
    expect(two.y).toBeCloseTo(one.y, 6);
  });

  it('a lone pair next to a point of attachment belongs to the atom, not the point', () => {
    const doc = new Doc();
    const { o } = doc.edit('b', () => {
      const o = doc.addAtom(100, 100, 8).id, x = doc.addAtom(100 + L, 100, 0, { attach: 'Wavy' }).id;
      doc.addBond(o, x);
      return { o };
    });
    const s = doc.edit('s', () => doc.addShape({ kind: 'symbol', symbol: 'LonePair', x1: 100 + 0.55 * L, y1: 92, x2: 100 + 0.55 * L, y2: 108 }));
    expect(pairOwner(doc, s)).toBe(o);
  });

  it('a lone pair next to a multicentre point belongs to the atom, not the point', () => {
    const doc = new Doc();
    const { c } = doc.edit('b', () => {
      const ring: number[] = [];
      for (let k = 0; k < 5; k++) ring.push(doc.addAtom(100 + L * Math.cos(k * 2 * Math.PI / 5), 100 + L * Math.sin(k * 2 * Math.PI / 5), 6).id);
      for (let k = 0; k < 5; k++) doc.addBond(ring[k], ring[(k + 1) % 5], 1);
      doc.addAtom(100, 100, 0, { multi: ring });
      return { c: ring[0] };
    });
    // between the ring's first atom and its middle, nearer the middle
    const s = doc.edit('s', () => doc.addShape({ kind: 'symbol', symbol: 'LonePair', x1: 100 + 0.4 * L, y1: 92, x2: 100 + 0.4 * L, y2: 108 }));
    expect(pairOwner(doc, s)).toBe(c);
  });

  it('Contract Label takes a charge sign beside a point of attachment as the atom\'s own', () => {
    const doc = new Doc();
    const { o } = doc.edit('b', () => {
      const o = doc.addAtom(100, 100, 8, { charge: -1, hideCharge: true }).id, x = doc.addAtom(100 + L, 100, 0, { attach: 'Wavy' }).id;
      doc.addBond(o, x);
      return { o };
    });
    // a circled minus nearer the point of attachment than the O, but no other atom is near:
    // put down, it is stuck to the O
    const s = doc.edit('s', () => doc.addShape({ kind: 'symbol', symbol: 'CircleMinus', x1: 100 + 0.55 * L - 3, y1: 100 - 0.3 * L - 3, x2: 100 + 0.55 * L + 3, y2: 100 - 0.3 * L + 3 }));
    expect(doc.shapes.get(s.id)!.pin?.ref[0]).toBe(o);
    expect(ownSymbols(doc, doc.atoms.get(o)!, ['CircleMinus']).length).toBe(1);
    // and one stuck to nothing (an older file) is the O's too
    doc.edit('loose', () => doc.updateShape(s.id, { pin: undefined }));
    expect(doc.shapes.get(s.id)!.pin).toBeUndefined();
    expect(ownSymbols(doc, doc.atoms.get(o)!, ['CircleMinus']).length).toBe(1);
  });
});

/** How many atoms of each element a species has. */
const counts = (text: string) => {
  const sp = readSpecies(text);
  const out: Record<number, number> = {};
  for (const a of sp?.graph.atoms ?? []) out[a.z] = (out[a.z] ?? 0) + 1;
  return { sp, out };
};

describe('species read from text', () => {
  it('a charge written after a space or a caret, after a formula with brackets (B(C6F5)4 −)', () => {
    // tetrakis(pentafluorophenyl)borate, C24BF20− (PubChem)
    for (const text of ['B(C6F5)4 -', 'B(C6F5)4^-']) {
      const { sp, out } = counts(text);
      expect(sp?.charge).toBe(-1);
      expect(out).toEqual({ 5: 1, 6: 24, 9: 20 });
    }
  });

  it('NaTFA is sodium trifluoroacetate', () => {
    // sodium trifluoroacetate, CF3CO2Na: C2F3NaO2 (PubChem)
    const { sp, out } = counts('NaTFA');
    expect(sp?.name).toBe('sodium trifluoroacetate');
    expect(sp?.charge).toBe(0);
    expect(out).toEqual({ 6: 2, 8: 2, 9: 3, 11: 1 });
  });
});

describe('reactions as text', () => {
  it.each([' -1  2', '  1 -1', '  1  1 -1', '  1  1  1'])('rejects a negative or incomplete V2000 RXN count line (%s)', (counts) => {
    const mol = '$MOL\n\n  test\n\n  0  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n';
    const rxn = `$RXN\n\n  test\n\n${counts}\n${mol}${mol}`;
    expect(readScene('rxn', rxn.replace(counts, '  1  1'))?.mols.map((m) => m.role)).toEqual(['reactant', 'product']);
    expect(parseRxn(rxn)).toBeNull();
    expect(readScene('rxn', rxn)).toBeNull();
  });
});

const all = (): Scope => ({ atoms: new Set(), captions: new Set(), shapes: new Set(), arrows: new Set() });
const sel = (): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });
function arrow(doc: Doc, x1: number, y1: number, x2: number, y2: number, extra: Partial<Arrow> = {}): number {
  return doc.addArrow({ ...LOOK, tail: { x: x1, y: y1 }, head: { x: x2, y: y2 }, headStyle: 'full', tailStyle: 'none', sweep: 0, headLength: 6, headWidth: 2, ...extra }).id;
}
const caption = (doc: Doc, text: string, x: number, y: number) => doc.addCaption({ x, y, runs: [{ text }], justify: 'left' }).id;
/** A zigzag chain of `n` atoms standing up, its middle at x, y. */
function upright(doc: Doc, x: number, y: number, n: number): number[] {
  const ids: number[] = [];
  for (let k = 0; k < n; k++) ids.push(doc.addAtom(x + (k % 2 ? 6 : -6), y - (n - 1) * 6 + k * 12).id);
  for (let k = 1; k < n; k++) doc.addBond(ids[k - 1], ids[k]);
  return ids;
}

describe('laying out schemes', () => {
  it('a Settings preview with its own role reach finds a product its arrow would not reach with the saved one', () => {
    const doc = new Doc();
    const r = doc.edit('build', () => {
      upright(doc, -L, 0, 2);
      upright(doc, 4 * L + 4.5 * L, 0, 2);
      return arrow(doc, 0, 0, 4 * L, 0);
    });
    const products = () => interpretArrow(doc.arrows.get(r)!, schemeItems(doc, plainMeasure(doc)), L).products.length;
    expect(products()).toBe(0);
    expect(withSchemePrefs({ roleReach: 6 }, products)).toBe(1);
    // and the saved reach again after it
    expect(products()).toBe(0);
  });

  it('a snake with one step a row keeps a tall structure clear of the conditions of the row above', () => {
    const doc = new Doc();
    const conds: number[] = [];
    const nodes: number[][] = [];
    doc.edit('build', () => {
      for (let i = 0; i < 3; i++) nodes.push(upright(doc, i * 80, 0, i === 2 ? 14 : 2));
      for (let i = 0; i < 2; i++) {
        arrow(doc, i * 80 + 12, 0, i * 80 + 68, 0);
        for (let k = 0; k < 8; k++) conds.push(caption(doc, 'cond', i * 80 + 30, 8 + 12 * k));
      }
    });
    const m = plainMeasure(doc);
    applyArrange(doc, m, planArrange(doc, m, all(), { kind: 'snake', perRow: 1 })!);
    const low = Math.max(...conds.slice(0, 8).map((id) => m.captionBox(doc.captions.get(id)!).y2));
    const top = Math.min(...nodes[2].map((a) => doc.atoms.get(a)!.y));
    expect(top).toBeGreaterThan(low);
  });

  it('an arrow down the page drawn backwards keeps its conditions on the side they were on', () => {
    const doc = new Doc();
    let cap = 0, r = 0;
    doc.edit('build', () => {
      upright(doc, 0, 0, 2); upright(doc, 0, 100, 2);
      // its head drawn at its tail end: it points down, and "heat" is on its right, the side above a down arrow
      r = arrow(doc, 0, 80, 0, 20, { headStyle: 'none', tailStyle: 'full' });
      cap = caption(doc, 'heat', 10, 50);
    });
    const m = plainMeasure(doc);
    applyArrange(doc, m, planArrange(doc, m, all(), { kind: 'down' })!);
    const a = doc.arrows.get(r)!, b = m.captionBox(doc.captions.get(cap)!);
    expect(b.x1).toBeGreaterThan(a.tail.x);
  });

  it('a row of a wrapped scheme goes on from a product named by another of its atoms', () => {
    const doc = new Doc();
    const pair = (x: number, y: number) => { const a = doc.addAtom(x, y).id, b = doc.addAtom(x + 0.87 * L, y - L / 2).id; doc.addBond(a, b); return [a, b]; };
    const { b, c, r2 } = doc.edit('build', () => {
      const a = pair(0, 0), b = pair(7 * L, 0);
      const r1 = arrow(doc, 2 * L, 0, 6 * L, 0);
      const c = pair(5 * L, 4 * L);
      const r2 = arrow(doc, 0, 4 * L, 4 * L, 4 * L);
      // the first step's product kept by its second atom (a file, or a structure whose first atom was deleted)
      doc.updateArrow(r1, { step: { reactants: [`a${a[0]}`], products: [`a${b[1]}`], above: [], below: [] } });
      return { b, c, r2 };
    });
    const steps = reactionSteps(doc, schemeItems(doc, plainMeasure(doc)));
    const second = steps.find((s) => s.arrow.id === r2)!;
    expect(second.roles.products).toEqual([`a${c[0]}`]);
    expect(second.roles.reactants.length).toBe(1);
    expect(b.map((id) => `a${id}`)).toContain(second.roles.reactants[0]);
  });

  it('a branching scheme\'s main route is a route of steps, not a species with none', () => {
    const tree = readTree(4, [{ from: 0, to: 1 }, { from: 1, to: 2 }], [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 180, y: 40 }, { x: 0, y: 200 }], { x: 1, y: 0 })!;
    expect(tree.runs[0].nodes).toEqual([0, 1, 2]);
  });
});

const st = (short: string) => ({ short, name: short, inn: '', out: '' });
function smart(spec: CycleSpec): { doc: DocType; m: ReturnType<typeof plainMeasure>; id: number } {
  const doc = new Doc();
  const m = plainMeasure(doc);
  let id = 0;
  doc.edit('cycle', () => {
    const made = buildCycle(doc, m, spec, { names: 'short', reagentArrows: true }, { x: 400, y: 400 });
    const s = sel();
    for (const c of made.captions) s.captions.add(c);
    for (const r of made.arrows) s.arrows.add(r);
    id = makeSmart(doc, m, s, { layout: 'cycle', reagentArrows: true })!;
  });
  return { doc, m, id };
}

describe('Smart Schemes', () => {
  it('Remove Loop takes out a loop left with no species of its own: its one step', () => {
    const { doc, m, id } = smart({
      loops: [
        { stations: ['Pd0', 'ArPdX', 'A1', 'A2'], steps: [st('OA'), st('a'), st('b'), st('c')], middle: 'neutral' },
        { stations: ['Pd0', 'ArPdX', 'B1', 'B2', 'B3'], steps: [st('OA'), st('d'), st('e'), st('f'), st('g')], middle: 'cationic' },
      ],
      joins: [{ kind: 'fused', loop: 1, to: 0, a: 0, b: 0, span: 2 }],
    });
    // the second loop's own species taken out one by one: it is then only a step back from ArPdX to Pd0
    for (const name of ['B3', 'B2', 'B1']) {
      const read = readSmart(doc, m, id)!;
      const k = read.slots.findIndex((sl) => slotName(doc, sl) === name);
      expect(canRemoveSlot(read, k)).toBe(true);
      doc.edit('remove', () => { expect(removeSlot(doc, m, id, k)).toBe(true); });
    }
    const read = readSmart(doc, m, id)!;
    expect(read.net?.loops[1].own).toEqual([]);
    const [first, extra] = read.net!.loops;
    const kept = read.links[first.links[0]].arrow;
    const dropped = read.links[extra.links.find((k) => !first.links.includes(k))!].arrow;
    const { shared, own, outside } = doc.edit('Assign Conditions', () => {
      const shared = caption(doc, 'Shared condition', 400, 390);
      const own = caption(doc, 'Loop condition', 400, 400);
      const outside = caption(doc, 'Outside condition', 400, 410);
      const frame = doc.shapes.get(id)!.frame!;
      doc.updateShape(id, { frame: { ...frame, captions: [...frame.captions, shared, own] } });
      doc.updateArrow(kept.id, { step: { ...kept.step!, inside: [...(kept.step!.inside ?? []), `c${shared}`], manual: true } });
      doc.updateArrow(dropped.id, { step: { ...dropped.step!, inside: [...(dropped.step!.inside ?? []), `c${shared}`, `c${own}`, `c${outside}`], manual: true } });
      return { shared, own, outside };
    });
    const arrows = doc.arrows.size;
    doc.edit('remove loop', () => { expect(removeLoop(doc, m, id, 1)).toBe(true); });
    expect(doc.arrows.size).toBe(arrows - 1);
    expect(doc.captions.has(own)).toBe(false);
    expect(doc.captions.has(shared)).toBe(true);
    expect(doc.captions.has(outside)).toBe(true);
    expect(doc.arrows.get(kept.id)?.step?.inside).toContain(`c${shared}`);
    const after = readSmart(doc, m, id)!;
    expect(after.net).toBeUndefined();
    expect(after.chain && after.closed).toBe(true);
    doc.undo();
    expect(doc.captions.has(own)).toBe(true);
    expect(doc.arrows.has(dropped.id)).toBe(true);
  });

  it('the + buttons on the steps two loops share sit on their curved arrows', () => {
    const { doc, m, id } = smart(CYCLE_PRESETS.find((p) => p.id === 'sonogashira')!.spec);
    const read = readSmart(doc, m, id)!;
    const net = read.net!;
    const onArrow = smartMarks(doc, m, id)!.adds.filter((a) => a.link !== undefined && (net.loops.filter((lp) => lp.links.includes(a.link!)).length !== 1 || net.joins.some((j) => j.kind === 'mesh' && (j.a === a.link || j.b === a.link))));
    expect(onArrow.length).toBeGreaterThan(0);
    for (const a of onArrow) {
      const pts = pathPoints(read.links[a.link!].arrow), n = (pts.length - 1) / 3;
      let best = Infinity;
      for (let k = 0; k <= 2000; k++) { const q = bezPathAt(pts, (k / 2000) * n); best = Math.min(best, Math.hypot(q.x - a.at.x, q.y - a.at.y)); }
      expect(best).toBeLessThan(0.2);
    }
  });

  it('a text size set and then cleared goes back to the scheme text size in Settings', () => {
    setSchemePrefs({ textSize: 14 });
    const { doc, m, id } = smart(CYCLE_PRESETS.find((p) => p.id === 'suzuki')!.spec);
    doc.edit('format', () => { formatSmart(doc, m, id, { textSize: 20 }); });
    doc.edit('reset', () => { formatSmart(doc, m, id, undefined); });
    const sizes = [...doc.captions.values()].map((c) => c.runs[0]?.size).filter((s) => s !== undefined);
    expect(sizes.length).toBeGreaterThan(0);
    expect(new Set(sizes)).toEqual(new Set([14]));
  });

  it('a scheme format from a file with a text size of 0 is not used', () => {
    expect(cleanFormat({ textSize: 0, speciesSize: 0, arrowWidth: 0 })).toBeUndefined();
    expect(cleanFormat({ textGap: 0, textSize: 9 })).toEqual({ textGap: 0, textSize: 9 });
  });
});
