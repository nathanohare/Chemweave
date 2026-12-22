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
import { fragmentCuts } from '../src/chem/polymer';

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
  const cuts = fragmentCuts(bondIds.map((id) => doc.bonds.get(id)!), index, ex.bondAt);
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
    expect(r.findings.some((f) => /integrals add up to 2H; the structure has 8H/.test(f.text))).toBe(true);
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
    // (0 H for the range with no integral: tests/decisions/1188-no-integral-is-zero-h.test.ts)
    expect(r.measuredTotal).toBe(5);
    expect(r.matched?.[0]).toBe(5);
  });
});

describe('after the outside review', () => {
  // Predicted rows given to the matcher as inputs, not chemistry under test: a 9H singlet and two
  // 3H singlets near 2.05 ppm, and a 2H quartet; only the counting of H is checked.
  const rows = [
    { shift: 2.00, spread: 0.1, n: 9, mult: 's', label: 'tBu' },
    { shift: 2.04, spread: 0.1, n: 3, mult: 's', label: 'Me1' },
    { shift: 2.10, spread: 0.1, n: 3, mult: 's', label: 'Me2' },
    { shift: 4.12, spread: 0.1, n: 2, mult: 'q', label: 'CH2' },
  ];

  it('Check NMR Data: a single peak without an integral takes the H of one row only', async () => {
    const { parsePeakLists, checkData } = await import('../src/chem/nmr/check');
    const [list] = parsePeakLists('1H NMR (400 MHz, CDCl3) δ 4.12 (q, J = 7.1 Hz, 2H), 2.05 (s).');
    const r = checkData(list, rows);
    expect(r.found).toBe(2);
    expect(r.matched?.[1]).toBe(9);
    expect(r.findings.some((f) => /integrals add up to 2H; the structure has 17H/.test(f.text))).toBe(true);
  });

  it('Check NMR Data: a peak whose brackets hold no multiplicity word is a single peak too', async () => {
    const { parsePeakLists, checkData } = await import('../src/chem/nmr/check');
    const [list] = parsePeakLists('1H NMR (400 MHz, CDCl3) δ 4.12 (q, J = 7.1 Hz, 2H), 2.05 (CH3).');
    const r = checkData(list, rows);
    expect(r.found).toBe(2);
  });

  it('Check NMR Data: the note names the peaks without an integral', async () => {
    const { parsePeakLists, checkData } = await import('../src/chem/nmr/check');
    const [list] = parsePeakLists('1H NMR (400 MHz, CDCl3) δ 4.12 (q, J = 7.1 Hz, 2H), 2.05 (s).');
    expect(checkData(list, rows).findings.some((f) => /^The peak at 2\.05 \(s\) has no integral/.test(f.text))).toBe(true);
  });

  it('Analysis panel: a repeat unit is weighed with only the hapto joins that stay on one side of its brackets', async () => {
    const { weighLeftUnits } = await import('../src/chem/polymer');
    const doc = new Doc();
    const ids: number[] = [];
    let crossing = 0;
    doc.edit('Atoms', () => {
      for (let i = 0; i < 4; i++) ids.push(doc.addAtom(i * 30, 0).id);
      crossing = doc.addBond(ids[1], ids[2]).id;
    });
    // molfile atoms 0, 1 inside the brackets; 2, 3 outside; one join inside, one outside, one across
    const ex = { molblock: 'mb', map: ids, bondAt: new Map<number, [number, number]>([[crossing, [1, 2]]]), joins: [[0, 1], [2, 3], [1, 3]] as [number, number][] };
    const group = { text: '3', count: 3, inner: [ids[0], ids[1]], crossing: [{ bond: crossing, inner: ids[1], spine: 0 }] } as never;
    let asked = 0;
    const weighed = await weighLeftUnits(doc, ex, [group], async () => { asked++; return []; });
    // (a join across the brackets: the unit can't be cut out, so it isn't weighed)
    expect(weighed).toEqual([null]);
    expect(asked).toBe(0);
    // (joins on one side only: weighed with them)
    let sent: [number, number][] = [];
    await weighLeftUnits(doc, { ...ex, joins: [[0, 1], [2, 3]] }, [group], async (_mb, _cuts, joins) => { sent = joins; return []; });
    expect(sent).toEqual([[0, 1], [2, 3]]);
  });

  it('Check NMR Data: a bare peak labeled as covering several sets, "(Ph)", still takes them all', async () => {
    const { parsePeakLists, checkData } = await import('../src/chem/nmr/check');
    // matcher inputs only: phenyl 2H, 2H, 1H, and an ethyl ester's 2H and 3H
    const ph = [
      { shift: 7.33, spread: 0.1, n: 2, mult: 'd', label: 'Ho' },
      { shift: 7.30, spread: 0.1, n: 2, mult: 't', label: 'Hm' },
      { shift: 7.26, spread: 0.1, n: 1, mult: 't', label: 'Hp' },
      { shift: 4.15, spread: 0.1, n: 2, mult: 'q', label: 'OCH2' },
      { shift: 1.25, spread: 0.1, n: 3, mult: 't', label: 'CH3' },
    ];
    const [list] = parsePeakLists('1H NMR (400 MHz, CDCl3) δ 7.30 (Ph), 4.15 (q, J = 7.1 Hz, 2H), 1.25 (t, J = 7.1 Hz, 3H).');
    expect(checkData(list, ph).found).toBe(5);
  });

  it('Check NMR Data: the row kept on a bare peak is the one that does not exchange, whatever the order', async () => {
    const { parsePeakLists, checkData } = await import('../src/chem/nmr/check');
    // matcher inputs only: an OH and a CH both near 5.30, and a 3H singlet
    const a = { shift: 5.30, spread: 0.1, n: 1, mult: 's', label: 'OH', exchangeable: true, range: [1, 6] as [number, number] };
    const b = { shift: 5.30, spread: 0.1, n: 1, mult: 's', label: 'CH' };
    const c = { shift: 1.20, spread: 0.1, n: 3, mult: 's', label: 'Me' };
    const [list] = parsePeakLists('1H NMR (400 MHz, CDCl3) δ 1.20 (s, 3H), 5.30 (s).');
    for (const rows of [[a, b, c], [b, a, c]]) {
      const r = checkData(list, rows);
      expect(r.found).toBe(2);
      expect(r.findings.some((f) => /No peak for CH/.test(f.text))).toBe(false);
    }
  });
});
