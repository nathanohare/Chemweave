// Mass fragments of hapto complexes, and Check NMR Data's peaks without an integral (coordination
// batch 939): a ferrocene stays whole, its rings with the iron, when a bond to a substituent or a
// ring bond is broken.
//
// Ferrocene is Fe(C5H5)2, C10H10Fe (G. Wilkinson, M. Rosenblum, M. C. Whiting and R. B. Woodward,
// J. Am. Chem. Soc. 1952, 74, 2125). The other formulas count its atoms: methylferrocene
// Fe(C5H5)(C5H4CH3) breaks at the ring–CH3 bond into CH3 and Fe(C5H5)(C5H4), C10H9Fe.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { freePlacement, placeTemplate, templateById } from '../src/chem/templates';
import * as molfile from '../src/chem/molfile';
import { massFragments } from '../src/chem/props';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
});

function ferrocene() {
  const doc = new Doc();
  doc.edit('Template', () => placeTemplate(doc, templateById('ferrocene')!, freePlacement({ x: 200, y: 200 }, doc.style.bondLength)));
  return doc;
}

/** The pieces when the given drawn bonds are broken, as the Mass Fragmentation tool works them out. */
function pieces(doc: Doc, bondIds: number[]) {
  const ex = molfile.toMolfile(doc, doc.atoms.keys());
  const index = new Map<number, number>();
  ex.map.forEach((id, i) => { if (id >= 0) index.set(id, i); });
  const joins = molfile.haptoJoins(doc, ex);
  const cuts = bondIds.map((id) => doc.bonds.get(id)!).map((b) => [index.get(b.a1), index.get(b.a2)])
    .filter((c): c is [number, number] => c[0] !== undefined && c[1] !== undefined);
  const f = massFragments(RDKit, ex.molblock, cuts, joins);
  if ('error' in f) throw new Error(f.error);
  return f.map((x) => x.formula).sort();
}

describe('Mass Fragmentation of a hapto complex', () => {
  it('keeps the rings with the iron when a substituent is broken off (methylferrocene)', () => {
    const doc = ferrocene();
    const ring = [...doc.atoms.values()].find((a) => a.multi)!.multi![0];
    const at = doc.atoms.get(ring)!;
    let bond = 0;
    doc.edit('Methyl', () => { const me = doc.addAtom(at.x, at.y - 30); bond = doc.addBond(ring, me.id).id; });
    expect(pieces(doc, [bond])).toEqual(['C10H9Fe', 'CH3']);
  });

  it('keeps the complex whole when a ring bond is also crossed (one piece, the whole ferrocene)', () => {
    const doc = ferrocene();
    const ring = [...doc.atoms.values()].find((a) => a.multi)!.multi!;
    const inRing = doc.adj.get(ring[0])!.find((bid) => { const b = doc.bonds.get(bid)!; return ring.includes(b.a1 === ring[0] ? b.a2 : b.a1); })!;
    expect(pieces(doc, [inRing])).toEqual(['C10H10Fe']);
  });
});

describe('Check NMR Data, a peak listed without an integral', () => {
  // Predicted rows given to the matcher as inputs, not chemistry under test: two CH3 singlets (3H
  // each) close together and a 2H quartet. The list has the quartet with its integral and one
  // singlet between the two CH3 rows with none; only the counting of H is checked.
  const rows = [
    { shift: 2.04, spread: 0.1, n: 3, mult: 's', label: 'H1' },
    { shift: 2.10, spread: 0.1, n: 3, mult: 's', label: 'H2' },
    { shift: 4.12, spread: 0.1, n: 2, mult: 'q', label: 'H3' },
  ];

  it('takes no more than one set of H, so the shortfall is shown', async () => {
    const { parsePeakLists, checkData } = await import('../src/chem/nmr/check');
    const [list] = parsePeakLists('1H NMR (400 MHz, CDCl3) δ 4.12 (q, J = 7.1 Hz, 2H), 2.05 (s).');
    const r = checkData(list, rows);
    expect(r.found).toBe(2);
    expect(r.findings.some((f) => /no integral/.test(f.text))).toBe(true);
    expect(r.findings.some((f) => /integrals add up to 5H; the structure has 8H/.test(f.text))).toBe(true);
  });
});

describe('Check NMR Data, a range or multiplet listed without an integral (review guard)', () => {
  // Inputs for the matcher only: three aromatic rows (2H, 2H, 1H) inside the range, and an
  // ethyl group's 2H and 3H; only the counting of H is checked.
  const rows = [
    { shift: 7.29, spread: 0.1, n: 2, mult: 't', label: 'H3' },
    { shift: 7.20, spread: 0.1, n: 2, mult: 'd', label: 'H2' },
    { shift: 7.18, spread: 0.1, n: 1, mult: 't', label: 'H4' },
    { shift: 2.65, spread: 0.1, n: 2, mult: 'q', label: 'CH2' },
    { shift: 1.24, spread: 0.1, n: 3, mult: 't', label: 'CH3' },
  ];

  it('still takes every row it covers', async () => {
    const { parsePeakLists, checkData } = await import('../src/chem/nmr/check');
    const [list] = parsePeakLists('1H NMR (400 MHz, CDCl3) δ 7.40–7.10 (m), 2.65 (q, J = 7.6 Hz, 2H), 1.24 (t, J = 7.6 Hz, 3H).');
    const r = checkData(list, rows);
    expect(r.found).toBe(5);
    expect(r.measuredTotal).toBe(10);
    expect(r.matched?.[0]).toBe(5);
  });
});
