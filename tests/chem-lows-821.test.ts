// Chemistry fixes from a batch of low-severity review findings: structure reading, Check Data,
// R-group tables, metal labels, halonium ions, focal points, Expand Generic Structure, raised R
// numbers and italic r/s descriptors in names.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import type { ReadGraph } from '../src/recognise/molscribe';
import { kekulize, parseSymbol, readBonds, readPlaced } from '../src/recognise/to-drawing';
import { checkData, parsePeakLists, type PredictedRow } from '../src/chem/nmr/check';
import { substituted } from '../src/chem/rgroup';
import { implicitHydrogens, isMetalLabel, leadingMetal, lowestValence } from '../src/chem/elements';
import { labelGraph } from '../src/chem/labels';
import { atomWarnings } from '../src/chem/warnings';
import { focalAtoms, setFocal, tidyFocal } from '../src/chem/focal';
import { buildVariant, freeHydrogens, genericSites } from '../src/chem/markush';
import { rNumberDigits } from '../src/chem/r-numbers';
import { nameRuns } from '../src/chem/namer';
import { italicSpans } from '../src/si/chem-names';
import { nameFormats } from '../src/text/chemtext';

const L = 14;

/** Rings read with aromatic bonds: each symbol list one ring, numbered on from the last. */
function rings(...rs: string[][]): ReadGraph {
  const symbols = rs.flat();
  const edges = symbols.map(() => symbols.map(() => 0));
  const coords: [number, number][] = [];
  let at = 0;
  rs.forEach((r, k) => {
    for (let i = 0; i < r.length; i++) {
      const p = at + i, q = at + ((i + 1) % r.length);
      edges[p][q] = edges[q][p] = 4;
      coords.push([0.2 + 0.5 * k + 0.1 * Math.cos((2 * Math.PI * i) / r.length), 0.5 + 0.1 * Math.sin((2 * Math.PI * i) / r.length)]);
    }
    at += r.length;
  });
  return { smiles: '', symbols, coords, edges, atomScores: symbols.map(() => 1), confidence: 1 };
}

describe('structure reader: aromatic rings', () => {
  it('one ring with no alternating pattern leaves the other rings their double bonds', () => {
    // benzene's Kekulé structure has three C=C (Clayden, Greeves and Warren, Organic Chemistry,
    // 2nd ed., ch. 7); five aromatic carbons with no H written (a misread ring) have no
    // alternating pattern, as an odd ring of carbons that each need one double bond can't
    const g = rings(['c', 'c', 'c', 'c', 'c', 'c'], ['c', 'c', 'c', 'c', 'c']);
    const atoms = g.symbols.map(parseSymbol), bonds = readBonds(g);
    const failed = new Set<number>();
    expect(kekulize(atoms, bonds, failed)).toBe(false);
    const benzene = bonds.filter((b) => b.a < 6 && b.b < 6);
    expect(benzene.filter((b) => b.order === 2)).toHaveLength(3);
    expect(bonds.filter((b) => b.a >= 6).every((b) => b.order === 1)).toBe(true);
    expect([...failed].sort((p, q) => p - q)).toEqual([6, 7, 8, 9, 10]);
    expect(readPlaced(g).problems.some((p) => p.includes('could not be given alternating double bonds'))).toBe(true);
  });
});

describe('Check Data', () => {
  it('a J(C,F) inside a 13C peak\'s brackets is a coupling, not another shift', () => {
    // fluorobenzene: C1 162.8 (d, ¹J(C,F) 245 Hz), C2 115.3 (d, ²J(C,F) 21 Hz) (Pretsch, Bühlmann and
    // Badertscher, Structure Determination of Organic Compounds, 4th ed., Springer 2009, 13C NMR,
    // halobenzenes; the values here are only the text being read)
    const [list] = parsePeakLists('13C NMR (101 MHz, CDCl3) δ 162.8 (d, J(C,F) = 245.3 Hz), 115.3 (d, J(C,F) = 21.0 Hz).');
    expect(list.nuc).toBe('13C');
    expect(list.peaks.map((p) => p.value)).toEqual([162.8, 115.3]);
    expect(list.peaks[0].j).toEqual([245.3]);
  });

  it('a coupling written between named nuclei, J(13C,19F), is no count of carbons', () => {
    // (fluorobenzene's C1 at 162.8 ppm, ¹J(C,F) 245 Hz, Pretsch et al., as above)
    for (const j of ['J(13C,19F)', '¹J(¹³C,¹⁹F)']) {
      const [list] = parsePeakLists(`13C NMR (101 MHz, CDCl3) δ 162.8 (d, ${j} = 245.3 Hz), 130.0.`);
      expect(list.peaks.map((p) => p.value), j).toEqual([162.8, 130.0]);
      expect(list.peaks[0].n, j).toBeUndefined();
      expect(list.peaks[0].j, j).toEqual([245.3]);
    }
  });

  it('a peak whose inner bracket is left open is still read, to the first close', () => {
    // (benzene's residual CHCl3 at 7.26, Fulmer et al., Organometallics 2010, 29, 2176; text only)
    const [list] = parsePeakLists('1H NMR (400 MHz, CDCl3) δ 7.26 (d, J(H,H = 8.5 Hz, 2H), 6.85 (d, J = 8.5 Hz, 2H).');
    expect(list.peaks.map((p) => p.value)).toEqual([7.26, 6.85]);
    expect(list.peaks[0].n).toBe(2);
  });

  it('a 1H peak with no integral, where the others have one, still takes its hydrogens', () => {
    // ethyl acetate in CDCl3: 4.12 (q, 2H), 2.05 (s, 3H), 1.26 (t, 3H) (Fulmer et al.,
    // Organometallics 2010, 29, 2176, Table 1); the singlet is listed here without its integral
    const [list] = parsePeakLists('1H NMR (400 MHz, CDCl3) δ 4.12 (q, J = 7.1 Hz, 2H), 2.05 (s), 1.26 (t, J = 7.1 Hz, 3H).');
    expect(list.peaks[1].n).toBeUndefined();
    const rows: PredictedRow[] = [
      { shift: 4.12, spread: 0.1, n: 2, mult: 'q', label: 'OCH2' },
      { shift: 2.05, spread: 0.1, n: 3, mult: 's', label: 'C(O)CH3' },
      { shift: 1.26, spread: 0.1, n: 3, mult: 't', label: 'CH3' },
    ];
    const r = checkData(list, rows);
    expect(r.rows.map((x) => [x.peak, x.status])).toEqual([[0, 'ok'], [1, 'ok'], [2, 'ok']]);
    expect(r.extras).toEqual([]);
    // (matched, but 0 H in the total: tests/decisions/1188-no-integral-is-zero-h.test.ts)
    expect(r.measuredTotal).toBe(5);
    expect(r.findings.some((f) => f.text.startsWith('The integrals add up'))).toBe(true);
  });
});

describe('R-Group Table', () => {
  it('a label that is the name of an object property is no R group\'s value', () => {
    const doc = new Doc();
    const ids = doc.edit('d', () => {
      const c = doc.addAtom(0, 0);
      const t = doc.addAtom(L, 0, 6, { label: 'toString' });
      doc.addBond(c.id, t.id);
      return [c.id, t.id];
    });
    expect(() => substituted(doc, ids, { R1: 'Me' })).not.toThrow();
  });
});

describe('metal labels', () => {
  it('reads a metal after Lₙ, L_n or L₂', () => {
    for (const l of ['LₙPd', 'L_nPd', 'L₂Pd', 'LnPd']) expect(isMetalLabel(l), l).toBe(true);
  });

  it('every reader of a metal label (the electron count too) leaves a word that starts like a metal alone', () => {
    for (const l of ['Ala', 'Alloc']) {
      expect(isMetalLabel(l), l).toBe(false);
      expect(leadingMetal(l), l).toBeNull();
    }
    expect(leadingMetal('LₙPd')).toBe(46);
  });
});

describe('halonium ions', () => {
  it('R2X+ has no valence warning and no H; a bare Br+ or I+ has no H', () => {
    // a halonium ion R2X+ has two bonds to its halogen (IUPAC Gold Book, "halonium ions")
    for (const z of [9, 17, 35, 53]) {
      const doc = new Doc();
      const x = doc.edit('build', () => {
        const c1 = doc.addAtom(0, 0), h = doc.addAtom(L, 0, z, { charge: 1 }), c2 = doc.addAtom(2 * L, 0);
        doc.addBond(c1.id, h.id);
        doc.addBond(h.id, c2.id);
        return h.id;
      });
      expect(atomWarnings(doc, doc.atoms.get(x)!), String(z)).toEqual([]);
      expect(implicitHydrogens(z, doc.valenceSum(x), 1), String(z)).toBe(0);
    }
    // a label Br+ or I+ on its own stays a bare cation, with no hydrogens put on it
    for (const label of ['Br+', 'I+', 'Cl+']) {
      const head = labelGraph(label, 0)!.atoms[0];
      expect(implicitHydrogens(head.z, 0, head.charge), label).toBe(0);
      expect(lowestValence(head.z, head.charge), label).toBe(0);
    }
  });
});

describe('focal points', () => {
  it('taking out one bond of a focal ring lets go of the whole ring', () => {
    const doc = new Doc();
    const ring = doc.edit('build', () => {
      const r = Array.from({ length: 6 }, (_, i) => doc.addAtom(L * Math.cos((i * Math.PI) / 3), L * Math.sin((i * Math.PI) / 3)).id);
      r.forEach((a, i) => doc.addBond(a, r[(i + 1) % 6]));
      return r;
    });
    doc.edit('focal', () => setFocal(doc, ring));
    let lost = 0;
    doc.beforeCommit = (before) => { lost += tidyFocal(doc, before); };
    doc.edit('Delete', () => doc.removeBond(doc.bondBetween(ring[0], ring[1])!.id));
    expect(lost).toBe(1);
    expect(focalAtoms(doc, ring)).toEqual([]);
  });

  it('lets go of only that ring, not a separate focal atom bonded to it', () => {
    const doc = new Doc();
    const { ring, out } = doc.edit('build', () => {
      const r = Array.from({ length: 6 }, (_, i) => doc.addAtom(L * Math.cos((i * Math.PI) / 3), L * Math.sin((i * Math.PI) / 3)).id);
      r.forEach((a, i) => doc.addBond(a, r[(i + 1) % 6]));
      const o = doc.addAtom(-2 * L, 0).id;
      doc.addBond(r[3], o);
      return { ring: r, out: o };
    });
    doc.edit('focal', () => { setFocal(doc, ring); doc.updateAtom(out, { focal: true }); });
    doc.beforeCommit = (before) => { tidyFocal(doc, before); };
    doc.edit('Delete', () => doc.removeBond(doc.bondBetween(ring[0], ring[1])!.id));
    expect(ring.some((id) => doc.atoms.get(id)!.focal)).toBe(false);
    expect(doc.atoms.get(out)!.focal).toBe(true);
  });
});

describe('Expand Generic Structure', () => {
  /** Cyclohexane (all CH2) centered on the origin. */
  const cyclohexane = (doc: Doc) => {
    const r = Array.from({ length: 6 }, (_, i) => doc.addAtom(L * Math.cos((i * Math.PI) / 3), L * Math.sin((i * Math.PI) / 3)).id);
    r.forEach((a, i) => doc.addBond(a, r[(i + 1) % 6]));
    return r;
  };

  it('two groups from two variable attachments on one ring CH2 are drawn side by side', () => {
    const doc = new Doc();
    const { r, me, et } = doc.edit('d', () => {
      const r = cyclohexane(doc);
      // (both points on the line from the ring's middle through the CH2 the groups go on)
      const p1 = doc.addAtom(L * 0.6, 0, 0, { multi: [r[0], r[1]], variable: true, ringOf: r });
      const p2 = doc.addAtom(L * 0.4, 0, 0, { multi: [r[0], r[5]], variable: true, ringOf: r });
      const me = doc.addAtom(L * 1.5, L * 1.5, 0, { label: 'Me' });
      const et = doc.addAtom(L * 1.5, -L * 1.5, 0, { label: 'Et' });
      doc.addBond(p1.id, me.id);
      doc.addBond(p2.id, et.id);
      return { r, me: me.id, et: et.id };
    });
    const sites = genericSites(doc, doc.atoms.keys());
    // a ring CH2 has two hydrogens to give up (1,1-dimethylcyclohexane C8H16, PubChem CID 11549)
    const pick = sites.map(() => r[0]);
    const v = buildVariant(doc, doc.atoms.keys(), sites, pick);
    const a = v.atoms.get(me)!, b = v.atoms.get(et)!, c = v.atoms.get(r[0])!;
    expect(v.bondBetween(r[0], me)).toBeTruthy();
    expect(v.bondBetween(r[0], et)).toBeTruthy();
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(L / 2);
    // one each side of the line out from the ring through the CH2
    expect(Math.sign(a.y - c.y) * Math.sign(b.y - c.y)).toBe(-1);
    // both outside the ring, a bond length from their ring atom
    for (const g of [a, b]) {
      expect(Math.hypot(g.x - c.x, g.y - c.y)).toBeCloseTo(L, 1);
      expect(Math.hypot(g.x, g.y)).toBeGreaterThan(L);
    }
  });

  it('a variable attachment keeps its point while one of its groups has an empty choice', () => {
    const doc = new Doc();
    const { r, p, me, et } = doc.edit('d', () => {
      const r = cyclohexane(doc);
      const p = doc.addAtom(L * 0.6, L * 0.3, 0, { multi: [r[0], r[1]], variable: true, ringOf: r });
      const me = doc.addAtom(L * 1.5, L * 1.5, 0, { label: 'Me' });
      const et = doc.addAtom(L * 0.5, L * 1.8, 0, { label: 'Et' });
      doc.addBond(p.id, me.id);
      doc.addBond(p.id, et.id);
      return { r, p: p.id, me: me.id, et: et.id };
    });
    const sites = genericSites(doc, doc.atoms.keys());
    const meSite = sites.findIndex((s) => s.kind === 'position' && s.sub === me);
    const pick = sites.map((_, i) => (i === meSite ? r[0] : ''));
    const v = buildVariant(doc, doc.atoms.keys(), sites, pick);
    expect(v.bondBetween(r[0], me)).toBeTruthy();
    expect(v.atoms.has(p)).toBe(true);
    expect(v.bondBetween(p, et)).toBeTruthy();
  });

  it('a group typed for an R group drops the file\'s reading of the R label', () => {
    const doc = new Doc();
    const r1 = doc.edit('d', () => {
      const c = doc.addAtom(0, 0);
      const r1 = doc.addAtom(L, 0, 6, { label: 'R1', fileLabel: true, hByRule: true });
      doc.addBond(c.id, r1.id);
      return r1.id;
    });
    const sites = genericSites(doc, doc.atoms.keys());
    const v = buildVariant(doc, doc.atoms.keys(), sites, ['OMe']);
    const a = v.atoms.get(r1)!;
    expect(a.label).toBe('OMe');
    expect(a.fileLabel).toBeUndefined();
    expect(a.hByRule).toBeUndefined();
  });

  it('a group typed for an R group drops the R label\'s letter marks and raised digits', () => {
    const doc = new Doc();
    const r1 = doc.edit('d', () => {
      const c = doc.addAtom(0, 0);
      const r1 = doc.addAtom(L, 0, 6, { label: 'R1', labelMarks: ' ^', supDigits: true });
      doc.addBond(c.id, r1.id);
      return r1.id;
    });
    const v = buildVariant(doc, doc.atoms.keys(), genericSites(doc, doc.atoms.keys()), ['OMe']);
    const a = v.atoms.get(r1)!;
    expect(a.label).toBe('OMe');
    expect(a.labelMarks).toBeUndefined();
    expect(a.supDigits).toBeUndefined();
  });

  it('a pyrrole NH drawn with aromatic bonds has its H to give up', () => {
    // pyrrole, C4H5N, has one H on its N (PubChem CID 8027)
    const doc = new Doc();
    const ring = doc.edit('d', () => {
      const r = Array.from({ length: 5 }, (_, i) => doc.addAtom(L * Math.cos((2 * i * Math.PI) / 5), L * Math.sin((2 * i * Math.PI) / 5), i === 0 ? 7 : 6).id);
      r.forEach((a, i) => doc.addBond(a, r[(i + 1) % 5], 1.5));
      return r;
    });
    expect(freeHydrogens(doc, ring[0])).toBe(1);
    expect(freeHydrogens(doc, ring[1])).toBe(1);
  });
});

describe('raised R numbers', () => {
  it('counts only the H written on the atom the R groups hang on', () => {
    // NHCHR2: the CH carries two R groups (a count, subscript)
    expect(rNumberDigits('NHCHR2')).toEqual([]);
    expect(rNumberDigits('CHR2')).toEqual([]);
  });

  it('the N of an amide has room for one R group beside its H: CONHR2 is R²', () => {
    expect(rNumberDigits('CONHR2')).toEqual([5]);
    // as before: NR2 on its own is two R groups, OR2 is R²
    expect(rNumberDigits('NR2')).toEqual([]);
    expect(rNumberDigits('OR2')).toEqual([2]);
  });

  it('the N of a thioamide or sulfonamide is R² too, written any of the usual ways', () => {
    expect(rNumberDigits('CSNHR2')).toEqual([5]);
    expect(rNumberDigits('SO2NHR2')).toEqual([6]);
    expect(rNumberDigits('C(O)NHR2')).toEqual([7]);
  });

  it('a phosphine or amine after a metal or an O keeps its count of R groups', () => {
    // PR3 and NR3 on a metal, and the phosphine oxide OPR3 and amine oxide ONR3, carry three R groups
    for (const t of ['AuPR3', 'PdPR3', 'ClAuPR3', 'CuNR3', 'OPR3', 'ONR3']) expect(rNumberDigits(t), t).toEqual([]);
  });
});

describe('names', () => {
  it('pseudoasymmetric r and s after their locants are italic', () => {
    // trans-4-methylcyclohexan-1-ol is (1r,4r)-4-methylcyclohexan-1-ol: r and s are italic like R
    // and S (IUPAC 2013 Recommendations, P-91.2.1.1: CIP stereodescriptors are written in italics)
    const runs = nameRuns('(1r,4r)-4-methylcyclohexan-1-ol');
    expect(runs.filter((r) => r.italic).map((r) => r.text)).toEqual(['r', 'r']);
    // a locant's letter stays upright: (3aS)
    expect(nameRuns('(3aS)-x').filter((r) => r.italic).map((r) => r.text)).toEqual(['S']);
  });

  it('SI titles and typed text put r and s after a locant in italics too, not a state symbol (s)', () => {
    // (the same name and reference as above)
    const name = '(1r,4r)-4-methylcyclohexan-1-ol';
    expect(italicSpans(name).map(([a, b]) => name.slice(a, b))).toEqual(['r', 'r']);
    expect(italicSpans('NaCl(s)')).toEqual([]);
    const typed = '(1r,4r)-';
    const edits = nameFormats(typed, typed.length - 1, { stereo: true, numbers: false });
    expect(edits.filter((e) => e.italic).map((e) => [e.start, e.end])).toEqual([[2, 3], [5, 6]]);
    expect(nameFormats('(s)-', 3, { stereo: true, numbers: false }).filter((e) => e.italic)).toEqual([]);
  });
});
