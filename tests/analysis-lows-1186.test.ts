// Analysis lows (batch 1186): Mass Fragmentation of a structure with a group on a variable
// attachment, and the readers' and writers' smaller fixes in the same area.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { fragmentSource, fragmentUnchanged } from '../src/chem/fragments';
import { massFragments } from '../src/chem/props';
import { couplings } from '../src/si/nmr';
import { parsePeakLists } from '../src/chem/nmr/check';
import { parseUserTable } from '../src/kb/tables';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
});

/** Toluene with a Cl on a variable attachment to its ring (a chlorotoluene, C7H7Cl: PubChem, 4-chlorotoluene). */
function chlorotoluene() {
  const doc = new Doc();
  const ids = doc.edit('m', () => {
    const ring = Array.from({ length: 6 }, (_, k) => doc.addAtom(40 + 14 * Math.cos((k * Math.PI) / 3), 14 * Math.sin((k * Math.PI) / 3)).id);
    ring.forEach((id, k) => doc.addBond(id, ring[(k + 1) % 6], k % 2 ? 1 : 2));
    const me = doc.addAtom(80, 0);
    const methyl = doc.addBond(ring[0], me.id, 1).id;
    const p = doc.addAtom(40, 0, 0, { multi: ring.slice(), variable: true, ringOf: ring.slice() });
    const cl = doc.addAtom(40, 30, 17);
    const toCl = doc.addBond(p.id, cl.id, 1).id;
    return { ring, methyl, toCl };
  });
  return { doc, ...ids };
}

/**
 * Toluene with the groups `subs` (atomic number, bond order) all bonded to one variable attachment
 * on its ring: with Cl and Br, a bromochlorotoluene, C7H6BrCl (PubChem, 2-bromo-4-chlorotoluene).
 */
function toluenePoint(subs: [number, number][]) {
  const doc = new Doc();
  const ids = doc.edit('m', () => {
    const ring = Array.from({ length: 6 }, (_, k) => doc.addAtom(40 + 14 * Math.cos((k * Math.PI) / 3), 14 * Math.sin((k * Math.PI) / 3)).id);
    ring.forEach((id, k) => doc.addBond(id, ring[(k + 1) % 6], k % 2 ? 1 : 2));
    const me = doc.addAtom(80, 0);
    const methyl = doc.addBond(ring[0], me.id, 1).id;
    const p = doc.addAtom(40, 0, 0, { multi: ring.slice(), variable: true, ringOf: ring.slice() });
    const toSub = subs.map(([z, order], i) => doc.addBond(p.id, doc.addAtom(30 + 20 * i, 30, z).id, order).id);
    return { ring, methyl, toSub };
  });
  return { doc, ...ids };
}

function pieces(doc: Doc, bondIds: number[]) {
  const frag = doc.fragmentOf(doc.bonds.get(bondIds[0])!.a1);
  const src = fragmentSource(doc, frag, bondIds);
  if (src.refused === 'ring') return 'ambiguous';
  if (src.refused) return src.refused;
  const f = massFragments(RDKit, src.ex.molblock, src.cuts, []);
  if ('error' in f) throw new Error(f.error);
  return f.map((x) => x.formula).sort();
}

describe('Mass Fragmentation with a variable attachment', () => {
  it('keeps the group in its ring\'s piece, the ring with one hydrogen fewer', () => {
    // chlorotoluene C7H7Cl less its methyl, CH3: the chlorophenyl piece is C6H4Cl
    const { doc, methyl } = chlorotoluene();
    expect(pieces(doc, [methyl])).toEqual(['C6H4Cl', 'CH3']);
  });

  it('breaks the group\'s own bond: the tolyl piece and the Cl', () => {
    // C7H7Cl less Cl: C7H7 (a tolyl)
    const { doc, toCl } = chlorotoluene();
    expect(pieces(doc, [toCl])).toEqual(['C7H7', 'Cl']);
  });

  it('says so when a line through the ring leaves the group\'s piece unknown', () => {
    const { doc, ring } = chlorotoluene();
    const b1 = doc.bondBetween(ring[1], ring[2])!.id, b2 = doc.bondBetween(ring[4], ring[5])!.id;
    expect(pieces(doc, [b1, b2])).toBe('ambiguous');
  });

  it('cuts the right group when one variable attachment carries two', () => {
    // C7H6BrCl less Cl: C7H6Br (a bromotolyl) and Cl; less both halogens: C7H6, Br and Cl
    const { doc, toSub: [toCl, toBr], methyl } = toluenePoint([[17, 1], [35, 1]]);
    expect(pieces(doc, [toCl])).toEqual(['C7H6Br', 'Cl']);
    expect(pieces(doc, [toBr])).toEqual(['Br', 'C7H6Cl']);
    expect(pieces(doc, [toCl, toBr])).toEqual(['Br', 'C7H6', 'Cl']);
    // (C7H6BrCl less its methyl: C6H3BrCl and CH3)
    expect(pieces(doc, [methyl])).toEqual(['C6H3BrCl', 'CH3']);
  });

  it('refuses, rather than leaving the group out, when no ring atom has a hydrogen left for it', () => {
    // (=O on a benzene ring: each ring CH has one hydrogen, the group takes two; textbook valence)
    const { doc, methyl, toSub: [toO] } = toluenePoint([[8, 2]]);
    expect(pieces(doc, [methyl])).toBe('hydrogen');
    expect(pieces(doc, [toO])).toBe('hydrogen');
  });

  /** A ring of `n` carbons, single bonds but for the `doubles` (its bonds by place), and what `more` draws on it. */
  function ringWith(n: number, doubles: number[], more: (doc: Doc, ring: number[]) => number[]) {
    const doc = new Doc();
    const bonds = doc.edit('m', () => {
      const ring = Array.from({ length: n }, (_, k) => doc.addAtom(20 * Math.cos((2 * k * Math.PI) / n), 20 * Math.sin((2 * k * Math.PI) / n)).id);
      ring.forEach((id, k) => doc.addBond(id, ring[(k + 1) % n], doubles.includes(k) ? 2 : 1));
      return more(doc, ring);
    });
    return { doc, bonds };
  }
  const onPoint = (doc: Doc, at: number[], x: number, z: number, order = 1) => {
    const p = doc.addAtom(x, 0, 0, { multi: at, variable: true, ringOf: at });
    return doc.addBond(p.id, doc.addAtom(x, 40, z).id, order).id;
  };

  // (2-chloroethyl)benzene, C8H9Cl (PubChem), its CH2CH2 one label: the Cl on its first C, the ring on its second,
  // the 4th character (EndAttach counts them from 1). The ring's bond broken: C6H5 and C2H4Cl
  const phenethyl = (variable: boolean) => ringWith(6, [0, 2, 4], (d, ring) => {
    const l = d.addAtom(60, 0, 6, { label: 'CH2CH2' }).id;
    d.addBond(l, d.addAtom(80, 10, 17).id, 1, 'solid', { beginAttach: 1 });
    const from = variable ? d.addAtom(0, 0, 0, { multi: ring.slice(), variable: true, ringOf: ring.slice() }).id : ring[0];
    return [d.addBond(from, l, 1, 'solid', { endAttach: 4 }).id];
  });
  it('cuts a variable bond that meets a later atom of a label', () => {
    const { doc, bonds } = phenethyl(true);
    expect(pieces(doc, bonds)).toEqual(['C2H4Cl', 'C6H5']);
  });

  it('cuts an ordinary bond that meets a later atom of a label', () => {
    const { doc, bonds } = phenethyl(false);
    expect(pieces(doc, bonds)).toEqual(['C2H4Cl', 'C6H5']);
  });

  it('counts a bond the molfile leaves out, or one to a later atom of a label, as one bond broken', () => {
    // ammonia borane drawn H3N→BH3 (IUPAC Gold Book, dative bond): NH3 and BH3, one bond broken
    const doc = new Doc();
    const dative = doc.edit('m', () => doc.addBond(doc.addAtom(0, 0, 7).id, doc.addAtom(20, 0, 5).id, 1, 'dative').id);
    expect(pieces(doc, [dative])).toEqual(['BH3', 'H3N']);
    const count = (d: Doc, ids: number[]) => { const src = fragmentSource(d, d.fragmentOf(d.bonds.get(ids[0])!.a1), ids); return src.refused ?? src.broken; };
    expect(count(doc, [dative])).toBe(1);
    const far = phenethyl(true), two = toluenePoint([[17, 1], [35, 1]]);
    expect(count(far.doc, far.bonds)).toBe(1);
    expect(count(two.doc, two.toSub)).toBe(2);
  });

  it('bonds one group joined through two attachments to two ring atoms', () => {
    // (an O bonded twice to one cyclohexane ring, an epoxide or a bridge: cyclohexene oxide, C6H10O: PubChem;
    // both bonds broken leaves C6H10 and O)
    const { doc, bonds } = ringWith(6, [], (d, ring) => {
      const o = d.addAtom(0, 60, 8).id;
      return [-10, 10].map((x) => d.addBond(d.addAtom(x, 0, 0, { multi: ring.slice(), variable: true, ringOf: ring.slice() }).id, o).id);
    });
    expect(pieces(doc, bonds)).toEqual(['C6H10', 'O']);
    // (with one bond broken it is one piece still, held by the other)
    expect(pieces(doc, [bonds[0]])).toEqual(['C6H10O']);
  });

  it('finds the placement there is, whichever group was drawn first', () => {
    // cyclopentadiene (C5H6: one CH2, four CH) with Cl anywhere on it and =O, which only the CH2 has room
    // for: a chlorocyclopentadienone, C5H3ClO (counted from C5H6: H to Cl, CH2 to C=O)
    const { doc, bonds } = ringWith(5, [1, 3], (d, ring) => [onPoint(d, ring.slice(), -10, 17), onPoint(d, ring.slice(), 10, 8, 2)]);
    expect(pieces(doc, [bonds[0]])).toEqual(['C5H3O', 'Cl']);
    // benzene with F on any carbon, and Cl and Br on one carbon each: C6H3BrClF
    const three = ringWith(6, [0, 2, 4], (d, ring) => [onPoint(d, ring.slice(), -10, 9), onPoint(d, [ring[0], ring[1]], 0, 17), onPoint(d, [ring[0], ring[1]], 10, 35)]);
    expect(pieces(three.doc, [three.bonds[0]])).toEqual(['C6H3BrCl', 'F']);
  });

  it('does not take ring halves held only by a dative bond for one piece', () => {
    // (no source needed: which pieces, not a formula)
    const { doc, bonds } = ringWith(6, [], (d, ring) => {
      onPoint(d, ring.slice(), 0, 17);
      const n = d.addAtom(40, 10, 7).id, b = d.addAtom(-40, 10, 5).id;
      d.addBond(ring[0], n); d.addBond(ring[3], b); d.addBond(n, b, 1, 'dative');
      return [d.bondBetween(ring[1], ring[2])!.id, d.bondBetween(ring[4], ring[5])!.id];
    });
    expect(pieces(doc, bonds)).toBe('ambiguous');
  });

  it('sees a variable bond changed while the engine worked', () => {
    // (no source needed: same drawing or not)
    const { doc, bonds } = ringWith(6, [], (d, ring) => [d.addBond(ring[0], d.addAtom(60, 0).id).id, onPoint(d, ring.slice(), 0, 8)]);
    const [cut, toO] = bonds;
    const root = doc.bonds.get(cut)!.a1, frag = doc.fragmentOf(root);
    const src = fragmentSource(doc, frag, [cut]);
    if (src.refused) throw new Error(src.refused);
    expect(fragmentUnchanged(doc, root, frag, src.ex.molblock, [cut])).toBe(true);
    doc.edit('move', () => doc.updateAtom(root, { x: 25 }));
    expect(fragmentUnchanged(doc, root, frag, src.ex.molblock, [cut])).toBe(true);
    // (OH made =O)
    doc.edit('order', () => doc.updateBond(toO, { order: 2 }));
    expect(fragmentUnchanged(doc, root, frag, src.ex.molblock, [cut])).toBe(false);
  });
});

describe('SI couplings written without "="', () => {
  // (no source needed: report text read back, not a chemistry answer)
  it('reads "J 7.5 Hz" and "J1,2 3.6 Hz" as Check NMR Data does', () => {
    expect(couplings('7.26 (d, J 7.5 Hz, 1H)').map((c) => [c.value, c.which])).toEqual([[7.5, '']]);
    expect(couplings('5.21 (d, J1,2 3.6 Hz, 1H)').map((c) => [c.value, c.which])).toEqual([[3.6, '1,2']]);
    expect(couplings('7.10 (dd, J 8.0, 2.0 Hz, 1H)').map((c) => c.value)).toEqual([8, 2]);
    expect(couplings('4.50 (dt, JHF 47.6 Hz, 1H)').map((c) => [c.value, c.which])).toEqual([[47.6, 'HF']]);
  });

  it('takes no "=" further on as the J\'s, and no value without Hz', () => {
    expect(couplings('7.26 (d, J 7.5 Hz, 1H), dr = 3').map((c) => c.value)).toEqual([7.5]);
    expect(couplings('J 7.5, 1H')).toEqual([]);
    // (the written forms read as before)
    expect(couplings('7.26 (d, J = 7.5 Hz, 1H)').map((c) => c.value)).toEqual([7.5]);
    expect(couplings('7.26 (d, JH–F: 47.6 Hz, 1H)').map((c) => c.value)).toEqual([47.6]);
  });

  it('takes no next J\'s number or spectrometer frequency for a further value', () => {
    expect(couplings('2J 12 Hz, 3J 7 Hz').map((c) => c.value)).toEqual([12, 7]);
    expect(couplings('2J = 12 Hz, 3J = 7 Hz').map((c) => c.value)).toEqual([12, 7]);
    expect(couplings('J 8.1 Hz, 400 MHz').map((c) => c.value)).toEqual([8.1]);
    expect(couplings('J = 8.1 Hz, 400 MHz').map((c) => c.value)).toEqual([8.1]);
    // (however the unit is written, and on the next line)
    for (const f of ['400 mhz', '400 Mhz', '400-MHz', '400 - MHz', '400\nMHz', '400 khz', '7\nJ = 3 Hz']) {
      for (const j of ['J 8.1 Hz', 'J = 8.1 Hz']) expect(couplings(`${j}, ${f}`).map((c) => c.value), f).toEqual(f.includes('J') ? [8.1, 3] : [8.1]);
    }
    // (a list of values still reads whole)
    expect(couplings('J = 8.0, 2.0 Hz').map((c) => c.value)).toEqual([8, 2]);
  });
});

describe('a coupling with no space before its Hz, before a next J', () => {
  // (no source needed: report text read back)
  it('is read in the SI Project and in Check NMR Data', () => {
    for (const t of ['2J 47Hz, 3J 7Hz', '2J = 47Hz, 3J = 7Hz', 'J 47Hz, J 7Hz']) {
      expect(couplings(t).map((c) => c.value), t).toEqual([47, 7]);
      expect(parsePeakLists(`1H NMR (400 MHz, CDCl3) δ 4.50 (dt, ${t}, 1H)`)[0].peaks[0].j, t).toEqual([47, 7]);
    }
    // (nuclei with their mass numbers are still a label)
    expect(couplings('J 13C-19F 245 Hz').map((c) => c.value)).toEqual([245]);
  });
});

describe('xTB Refine: the multiplicity asked for is checked against the electron count', () => {
  it('never sends a multiplicity of the wrong parity to xtb', async () => {
    const { refineWithXtb } = await import('../src/chem/xtb');
    // methylene, CH2: 8 electrons (atomic numbers C 6, H 1, IUPAC periodic table), so an odd
    // multiplicity only, 1 or 3; 2 can't be
    const ch2 = { atoms: [{ z: 6, charge: 0 }, { z: 1, charge: 0 }, { z: 1, charge: 0 }], bonds: [], conformers: [{ xyz: [0, 0, 0, 1.08, 0, 0, -0.3, 1.04, 0], energy: 0 }] };
    const runs: number[] = [];
    const run = async (job: { uhf: number }) => { runs.push(job.uhf); return { xyz: '', energy: -2.5 }; };
    await expect(refineWithXtb(ch2, { exe: 'xtb', solvent: '', opt: false, count: 1, multiplicity: 2 }, run)).rejects.toThrow(/even number of electrons/);
    // (nor more unpaired electrons than it has: 8 electrons, so no multiplicity of 11)
    await expect(refineWithXtb(ch2, { exe: 'xtb', solvent: '', opt: false, count: 1, multiplicity: 11 }, run)).rejects.toThrow(/too few/);
    expect(runs).toEqual([]);
    await refineWithXtb(ch2, { exe: 'xtb', solvent: '', opt: false, count: 1, multiplicity: 3 }, run);
    expect(runs).toEqual([2]);
  });
});

describe('Check NMR Data: a very long run of digits', () => {
  // (no source needed: hostile text, timing only)
  it('is read in time that grows with its length, not its square', () => {
    for (const t of ['δ ' + '1'.repeat(40000), '1H NMR (400 MHz, CDCl3) δ ' + '7'.repeat(40000), '13C NMR (101 MHz, CDCl3) δ ' + '1'.repeat(40000), '1.' + '1'.repeat(40000)]) {
      const t0 = performance.now();
      parsePeakLists(t);
      expect(performance.now() - t0, t.slice(0, 30)).toBeLessThan(1500);
    }
  });

  it('reads no part of a number longer than a shift as one', () => {
    // 128.4 and 77.2 are carbon shifts of a textbook list; the number with seven digits before its point is none, and the one
    // with nine decimals is read rounded (the maintainer's decision on #2342, tests/decisions/2341-plain-c-and-long-shifts.test.ts)
    const c = parsePeakLists('13C NMR (101 MHz, CDCl3) δ 1234567.5, 128.4, 7.123456789, 77.2')[0];
    expect(c.peaks.map((p) => p.value)).toEqual([128.4, 7.12, 77.2]);
    const h = parsePeakLists('1H NMR (400 MHz, CDCl3) δ 12345678 (s, 1H), 7.26 (s, 1H)')[0];
    expect(h.peaks.map((p) => p.value)).toEqual([7.26]);
  });

  it('skips a too-long number\'s range whole, whichever dash it is written with', () => {
    // (128.4, 77.2, 14.1: carbon shifts of a textbook list; the range with a 7-digit end is none)
    for (const dash of ['-', '–', '—']) {
      const c = parsePeakLists(`13C NMR (101 MHz, CDCl3) δ 128.4, 1234567${dash}77.2, 14.1`)[0];
      expect(c.peaks.map((p) => p.value), dash).toEqual([128.4, 14.1]);
      const spaced = parsePeakLists(`13C NMR (101 MHz, CDCl3) δ 128.4, 1234567 ${dash} 77.2, 14.1`)[0];
      expect(spaced.peaks.map((p) => p.value), `spaced ${dash}`).toEqual([128.4, 14.1]);
      const h = parsePeakLists(`1H NMR (400 MHz, CDCl3) δ 1234567 ${dash} 7.26 (s, 1H), 2.10 (s, 3H)`)[0];
      expect(h.peaks.map((p) => p.value), `1H ${dash}`).toEqual([2.1]);
    }
  });
});

describe('Knowledge Base ▸ Import Table: a column with no heading', () => {
  // (no source needed: table headings, not chemistry)
  it('is named by its place, made unique when the file heads another column with that name', () => {
    const t = parseUserTable('\tColumn 1\tB\nx\t1\t2\ny\t3\t4\n', 'T', 't')!;
    expect(t.columns.map((c) => c.label)).toEqual(['Column 1 (2)', 'Column 1', 'B']);
    expect(new Set(t.columns.map((c) => c.key)).size).toBe(3);
    expect(t.rows[0][t.columns[0].key]).toBe('x');
    // (with no clash, the plain name by place, as before)
    expect(parseUserTable('\tA\tB\nx\t1\t2\n', 'T', 't')!.columns.map((c) => c.label)).toEqual(['Column 1', 'A', 'B']);
  });
});
