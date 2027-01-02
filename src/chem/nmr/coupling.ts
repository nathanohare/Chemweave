// Proton coupling constants (J, Hz) from the 2D structure, by bond path and the atoms along it:
// geminal, vicinal (free rotation, alkene cis/trans, aromatic ortho), meta/para and allylic
// long-range couplings, and H-F couplings. Values are textbook typical values (Structure
// Determination of Organic Compounds; the coupling tables at organicchemistrydata.org), refined on
// the SI test set.
// Phase 4 replaces the free-rotation average with Karplus values from 3D conformers.

import { groupKeys, ringInfo, type EnvGraph } from './env';
import { elementNumber } from '../elements';
import { equivalentCH2 } from './topicity';

export interface JAtom { el: string; arom: boolean; h: number; q?: number; /** set on stereocentres */ legacy?: string | null; /** R, S, r or s by the current CIP rules, where the labeller gives one */ cip?: string | null; /** mass number when one is set (0 or none: natural) */ iso?: number }
export interface JBond { u: number; v: number; o: number; ez?: 'E' | 'Z' | null }
export interface JGraph { atoms: JAtom[]; bonds: JBond[] }

/** A coupling between the hydrogens on heavy atom a and those on heavy atom b (a === b: geminal),
 *  or (b an F atom) between the hydrogens on a and that fluorine. */
export interface Coupling {
  a: number; b: number; j: number; kind: string;
  /** For a coupling of ONE proton of a terminal =CH2 (H–C=C–F): which of its two protons, 0 the
   *  one trans to the H across the bond (the 'trans' H–H coupling's), 1 the other. */
  hk?: 0 | 1;
}

interface Nb { n: number; o: number; bond: number }

export let DIASTEREOTOPIC = true;
export const MULT_OPTS = { merge: 1.0, min: 1.7 };
export function setJOptions(o: { diastereotopic?: boolean; merge?: number; min?: number }) { if (o.diastereotopic !== undefined) DIASTEREOTOPIC = o.diastereotopic; if (o.merge !== undefined) MULT_OPTS.merge = o.merge; if (o.min !== undefined) MULT_OPTS.min = o.min; }

const ELNEG: Record<string, number> = { H: 2.2, C: 2.55, N: 3.04, O: 3.44, F: 3.98, Cl: 3.16, Br: 2.96, I: 2.66, S: 2.58, P: 2.19, Si: 1.9, B: 2.04, Se: 2.55, Sn: 1.96 };

/**
 * A terminal vinyl's couplings, CH2=CH–X, [cis, trans] in Hz by the element of X: the means of the monosubstituted ethylenes (and ethylene) in
 * Pretsch, Bühlmann and Badertscher, Structure Determination of Organic Compounds, 4th ed., Springer 2009, pp. 166-167 (21 carbon, 7 oxygen,
 * 6 sulfur, 4 nitrogen and 2 phosphorus groups, one of each other).
 */
const VINYL: Record<string, readonly [number, number]> = {
  H: [11.6, 19.1], C: [10.4, 17.4], N: [7.9, 15.1], O: [6.4, 14.0], F: [4.7, 12.8], Si: [14.6, 20.2], P: [12.2, 18.3], S: [10.0, 16.6], Cl: [7.5, 14.5], Br: [7.1, 14.9], I: [7.8, 15.9],
};
/** Another element's, by its electronegativity (near carbon's for one ELNEG does not list): the line through those 46 compounds. */
const vinylBy = (el: string): readonly [number, number] => { const e = (ELNEG[el] ?? 2.5) - 2.2; return [11.9 - 4.6 * e, 18.5 - 3.7 * e]; };

/** The geminal coupling of a CH2 in a three-membered ring, or null outside one: ring strain and a ring oxygen both raise it, to -4 Hz in cyclopropane
 *  and +5.5 Hz in ethylene oxide (Reich, Notes on NMR, 5-HMR-4.2, organicchemistrydata.org). */
export function gemRing3(g: JGraph, c: number): number | null {
  const nb = (x: number) => g.bonds.flatMap((b) => (b.u === x ? [b.v] : b.v === x ? [b.u] : []));
  const ns = nb(c), back = ns.find((x) => nb(x).some((y) => ns.includes(y)));
  return back === undefined ? null : ns.some((x) => g.atoms[x].el === 'O' && nb(x).some((y) => ns.includes(y))) ? 5.5 : -4;
}

export function predictCouplings(g: JGraph): Coupling[] {
  const nbs: Nb[][] = g.atoms.map(() => []);
  g.bonds.forEach((b, i) => { nbs[b.u].push({ n: b.v, o: b.o, bond: i }); nbs[b.v].push({ n: b.u, o: b.o, bond: i }); });
  const ring = ringInfo({ atoms: g.atoms.map((a) => ({ el: a.el, q: a.q ?? 0, arom: a.arom, h: a.h })), bonds: g.bonds.map(({ u, v, o }) => ({ u, v, o })) });
  const at = g.atoms;
  const hyb = (i: number) => {
    if (at[i].arom) return 2;
    const os = nbs[i].map((x) => x.o);
    if (os.includes(3) || os.filter((o) => o === 2).length >= 2) return 1;
    return os.includes(2) ? 2 : 3;
  };
  const out: Coupling[] = [];
  const add = (a: number, b: number, j: number, kind: string) => { if (Math.abs(j) >= 0.3) out.push({ a: Math.min(a, b), b: Math.max(a, b), j, kind }); };
  const isC = (i: number) => at[i].el === 'C';
  // sum of electronegativity excess of substituents (not H, not the path atoms)
  const subst = (i: number, skip: number[]) => nbs[i].filter((x) => !skip.includes(x.n)).reduce((t, x) => t + Math.max(0, (ELNEG[at[x.n].el] ?? 2.5) - 2.2), 0);

  // geminal: sp2 =CH2 (1-2 Hz); sp3 CH2 only shows its geminal coupling when its two protons are
  // diastereotopic: in a chiral molecule (any stereocentre), within the ring or next to the centre
  const chiral = at.some((a) => a.legacy);
  let alike: ((c: number) => boolean) | null = null;
  at.forEach((a, i) => {
    if (a.el === 'C' && a.h === 2 && hyb(i) === 2 && !a.arom) add(i, i, 1.5, 'gem-sp2');
    else if (DIASTEREOTOPIC && chiral && a.el === 'C' && a.h === 2 && hyb(i) === 3) {
      const near = ring.atom[i] > 0 || nbs[i].some((x) => at[x.n].legacy || nbs[x.n].some((y) => at[y.n].legacy));
      if (near && !(alike ??= equivalentCH2(g))(i)) add(i, i, gemRing3(g, i) ?? (nbs[i].some((x) => x.o === 2 || at[x.n].arom || hyb(x.n) === 2) ? -14.5 : -12.8), 'gem-sp3');
    }
  });

  // vicinal H-C-X-H
  g.bonds.forEach((b, bi) => {
    const { u, v } = b;
    if (!at[u].h || !at[v].h) return;
    if (!isC(u) || !isC(v)) return; // N-H / O-H usually exchange, so no coupling is seen
    if (at[u].arom && at[v].arom) {
      const r = ring.bond[bi];
      const het = (x: number) => nbs[x].some((y) => at[y.n].arom && at[y.n].el !== 'C');
      if (r === 6) {
        // pyridine-like: H2-H3 ~4.8 when one end is next to the ring N; ~6.3 next to N+ (pyridinium, N-oxide)
        const plus = (x: number) => nbs[x].some((y) => at[y.n].arom && at[y.n].el === 'N' && (at[y.n].q ?? 0) > 0);
        add(u, v, plus(u) || plus(v) ? 6.3 : het(u) || het(v) ? 5.0 : 7.9, 'ortho');
      } else if (r === 5) {
        const ringHet = (x: number) => nbs[x].find((y) => at[y.n].arom && at[y.n].el !== 'C');
        const hu = ringHet(u), hv = ringHet(v);
        // (between two heteroatoms, thiazole's and oxazole's H4–H5, whichever way the bond is drawn: the O, S or Se of the two; imidazole has only N)
        const ends = [hu, hv].flatMap((x) => (x ? [at[x.n].el] : []));
        const el = ends.find((x) => x !== 'N') ?? ends[0] ?? 'C';
        // (thiazole's is 3.2 Hz: 2-phenylthiazole, δ 7.87 (d, J = 3.2 Hz) and 7.33 (d, J = 3.3 Hz), J. Org. Chem. 2022,
        // https://doi.org/10.1021/acs.joc.2c00504, PMC9361354)
        const thiazole = ends.includes('N') && ends.includes('S');
        // 2,3-coupling (next to the heteroatom) vs 3,4
        const j23: Record<string, number> = { O: 1.8, S: 5.0, N: 2.7, Se: 5.6 };
        const j34: Record<string, number> = { O: 3.3, S: 3.6, N: 3.4, Se: 4.0 };
        add(u, v, thiazole ? 3.2 : hu || hv ? j23[el] ?? 2.5 : j34[firstRingHetero(u)] ?? 3.4, 'ortho5');
      } else add(u, v, 7.5, 'ortho');
      return;
    }
    if (b.o === 2) {
      // alkene with an H at each end (a terminal vinyl has its own table, VINYL): cis ~10.8 (smaller in small rings), trans ~16.5;
      // electronegative substituents lower both. Carbon substituents leave cis alone (cis-2-butene 10.8) while heteroatoms lower it
      // (Z-1-chloropropene 7.0).
      // (a ring of eight or more atoms can hold an E double bond, trans-cyclooctene: it is one where it is drawn so)
      const r = ring.bond[bi] >= 8 && b.ez === 'E' ? 0 : ring.bond[bi];
      if (at[u].h === 2 || at[v].h === 2) {
        // terminal vinyl: both couplings, the =CH2 protons are inequivalent
        const x = at[u].h === 2 ? nbs[v].find((y) => y.n !== u) : nbs[u].find((y) => y.n !== v), el = x ? at[x.n].el : 'H';
        const [cis, trans] = Object.hasOwn(VINYL, el) ? VINYL[el] : vinylBy(el);
        out.push({ a: Math.min(u, v), b: Math.max(u, v), j: trans, kind: 'trans' });
        out.push({ a: Math.min(u, v), b: Math.max(u, v), j: cis, kind: 'cis' });
        return;
      }
      const e = subst(u, [v]) + subst(v, [u]);
      const heteroSubst = (i: number) => nbs[i].filter((x) => x.n !== (i === u ? v : u) && !isC(x.n)).reduce((t, x) => t + Math.max(0, (ELNEG[at[x.n].el] ?? 2.5) - 2.2), 0);
      let cis = r === 3 ? 1.5 : r === 4 ? 2.8 : r === 5 ? 5.5 : r === 6 ? 10.0 : 10.8 - 3.7 * (heteroSubst(u) + heteroSubst(v));
      let trans = 17.2 - 2.5 * e;
      // a 1,2-disubstituted cis alkene conjugated to an aryl or C=O is larger (cis-stilbene 12.2,
      // Z-methyl cinnamate 12.7, Z-methyl crotonate 11.5)
      const conj = (i: number) => (nbs[i].some((x) => x.n !== (i === u ? v : u) && isC(x.n) && hyb(x.n) !== 3) ? 1 : 0);
      if (!r) cis += 0.7 * (conj(u) + conj(v));
      cis = Math.max(cis, 1.5); trans = Math.max(trans, 10);
      add(u, v, r ? cis : b.ez === 'E' ? trans : b.ez === 'Z' ? cis : (cis + trans) / 2, r ? 'cis' : b.ez === 'E' ? 'trans' : 'cis');
      return;
    }
    if (b.o === 1) {
      const hu = hyb(u), hv = hyb(v);
      // aldehyde H on sp3 CH: 1-3 Hz
      const ald = (x: number) => !at[x].arom && nbs[x].some((y) => y.o === 2 && at[y.n].el === 'O');
      if (ald(u) || ald(v)) { add(u, v, hu === 3 || hv === 3 ? 1.8 : 7.5, 'CHO'); return; }
      if (hu === 2 && hv === 2) { add(u, v, 11.0, 's-trans diene'); return; }
      if (hu === 1 || hv === 1) return;
      if (hu === 2 || hv === 2) { add(u, v, 6.8, 'allylic-vic'); return; }
      // sp3-sp3, rotating: ~7.2, lowered by electronegative substituents (Altona-like)
      const e = subst(u, [v]) + subst(v, [u]);
      const r = ring.bond[bi];
      let j = 7.3 - 0.2 * e;
      // three-membered rings, cis/trans averaged: an epoxide's are about 5 and 2 Hz (Clayden, Greeves and Warren, Organic Chemistry,
      // 2nd ed., ch. 32), a cyclopropane's 7-10 and 2-6
      if (r === 3) j = nbs[u].some((x) => at[x.n].el === 'O' && nbs[v].some((y) => y.n === x.n)) ? 3.5 : 7.0;
      else if (r === 4) j = 7.5;
      else if (r === 5) j = 7.0;
      else if (r === 6) j = 6.5; // ax-ax/ax-eq/eq-eq average until 3D
      add(u, v, Math.max(j, 3.5), 'vic');
    }
  });

  // four-bond: aromatic meta, allylic, propargylic; five-bond aromatic para (small)
  for (let x = 0; x < at.length; x++) {
    for (const p of nbs[x]) for (const q of nbs[x]) {
      if (p.n >= q.n) continue;
      // H-C(p)...C(q)-H through x (meta in rings)
      const a = p.n, b = q.n;
      if (!at[a].h || !at[b].h || !isC(a) || !isC(b)) continue;
      // (two carbons bonded to each other as well, as in cyclopropene, already have their 3-bond coupling)
      if (nbs[a].some((y) => y.n === b)) continue;
      if (at[a].arom && at[b].arom && at[x].arom) {
        const r = ring.atom[x];
        const nextToN = (y: number) => nbs[y].some((z) => at[z.n].arom && at[z.n].el === 'N');
        // pyridine: H2-H6 across the N ~0; H3-H5 (N para to the middle carbon) 1.4; H2-H4 1.8
        if (r === 6 && at[x].el !== 'C') continue;
        const nTwoAway = (y: number) => nbs[y].some((z) => z.n !== x && at[z.n].arom && nextToN(z.n));
        add(a, b, r === 5 ? (at[x].el === 'C' ? 1.5 : 1.0) : nextToN(a) || nextToN(b) ? 1.8 : nTwoAway(a) && nTwoAway(b) ? 1.4 : 1.6, 'meta');
      } else if (!at[a].arom && hyb(a) === 3 && p.o === 1 && q.o === 2 && hyb(b) === 2 && !at[b].arom) {
        add(a, b, -1.5, 'allylic');
      } else if (!at[b].arom && hyb(b) === 3 && q.o === 1 && p.o === 2 && hyb(a) === 2 && !at[a].arom) {
        add(a, b, -1.5, 'allylic');
      }
    }
  }
  // propargylic H-C-C≡C-H
  g.bonds.forEach((b) => {
    if (b.o !== 3) return;
    for (const [s, t] of [[b.u, b.v], [b.v, b.u]]) {
      if (!at[t].h) continue;
      for (const p of nbs[s]) if (p.n !== t && at[p.n].h && isC(p.n) && hyb(p.n) === 3) add(p.n, t, 2.5, 'propargylic');
    }
  });

  // H-F: 19F only (100% of natural F, spin 1/2); an F drawn as another isotope (18F) is left out
  at.forEach((f, fi) => {
    if (f.el !== 'F' || (f.iso && f.iso !== 19)) return;
    for (const p of nbs[fi]) {
      // Geminal H–F: 46.4 Hz in CH3F (Pretsch, Bühlmann, Badertscher, Structure Determination of
      // Organic Compounds, 4th ed., Springer 2009, p. 196, 1H NMR of fluoro compounds). The 80 Hz (sp2 CH) and 47.5 Hz (sp3 CH2F/CHF) values predate this note and have no
      // checked source yet.
      if (at[p.n].h) add(p.n, fi, at[p.n].h === 1 && hyb(p.n) === 2 ? 80 : at[p.n].h === 3 ? 46.4 : 47.5, 'HF-gem');
      for (const q of nbs[p.n]) {
        if (q.n === fi) continue;
        // Meta H–F (4J): about 5.5-5.7 Hz in fluorobenzene ("Fluorine coupling constants", Prog.
        // Nucl. Magn. Reson. Spectrosc. 1976, 10, 83, doi:10.1016/0079-6565(76)80001-5). To a C–H
        // two ring bonds round the F's own ring, whether or not the carbon between carries an H
        // (2-fluorotoluene's H3), but never across a ring fusion (1-fluoronaphthalene's peri H8,
        // 7-fluoroindole's N–H): the carbon between has only two aromatic ring bonds
        const ringArom = (y: number) => nbs[y].filter((x) => ring.bond[x.bond] > 0 && at[x.n].arom);
        if (at[p.n].arom && isC(q.n) && at[q.n].arom && ring.bond[q.bond] > 0 && ringArom(q.n).length === 2) {
          for (const r of ringArom(q.n)) if (r.n !== p.n && isC(r.n) && at[r.n].h) add(r.n, fi, 5.5, 'HF-meta');
        }
        if (!at[q.n].h) continue;
        if (at[q.n].arom && at[p.n].arom) add(q.n, fi, 8.8, 'HF-ortho');
        // (an H on a C=C across from one F; not on a CF2= carbon, whose cis and trans couplings are
        // not vinyl fluoride's and have no checked source here, nor on an imine's N–H: those keep
        // the 20 Hz below, as before)
        else if (q.o === 2 && !at[q.n].arom && isC(q.n) && isC(p.n) && nbs[p.n].filter((x) => at[x.n].el === 'F').length === 1) vinylHF(fi, p.n, q);
        else if (p.o === 2 || q.o === 2) add(q.n, fi, 20, 'HF-vic-sp2');
        else {
          // H-C-C-F through a carbon with no H: CF3 12.8 Hz to a CH3 (CH3CF3) and 8.4-10.8 to a CH2
          // or CH (CF3CH2OH 8.9, CF3CH2Cl 8.4, CF3CH2CH2Br 9.8); CF2 15.0-17.8 to a CH3
          // (CF2ClCH3 15.0, CH3CF2CH3 17.6) and 14.3-16 to a CH2 (CH2ClCF2SiCl3 14.3,
          // CH3CH2CF2C(O)CH3 16). Emsley, Phillips and Wray, Prog. Nucl. Magn. Reson. Spectrosc.
          // 1976, 10, 83, Table A.1.a. The 21 Hz for CHF-CH or a lone CF predates this note.
          // These are for H-C-C-F only, from an sp3 CF2/CF3; through Si, P, S, B, to an exchanging
          // N-H/O-H, or to an aldehyde H (CF3-CHO, none of the cited compounds), unchanged. A vinyl
          // H next to CF3: 6.3-6.6 Hz in (E)-CF3CH=CH-R, R phenyl, isopropyl and tert-butyl among them (supporting
          // information of Chem. Commun. 2015, C5CC03230J).
          const nF = nbs[p.n].filter((x) => at[x.n].el === 'F').length;
          const me = at[q.n].h === 3;
          const cho = nbs[q.n].some((x) => x.o === 2 && at[x.n].el === 'O');
          const vinyl = !at[q.n].arom && nbs[q.n].some((x) => x.o === 2 && isC(x.n));
          const cc = isC(p.n) && isC(q.n) && hyb(p.n) === 3 && !cho;
          add(q.n, fi, at[p.n].h || nF === 1 ? 21 : !cc ? 1.0 : nF === 2 ? (me ? 17 : 15) : me ? 12.8 : vinyl ? 6.5 : 9.5, 'HF-vic');
        }
      }
    }
  });
  return dedupe(out);

  /**
   * H–C=C–F, one fluorine on its carbon: the proton cis or trans to it across the double bond.
   * Vinyl fluoride: 3J(H,F) cis 20.1 Hz, trans 52.4 Hz (Emsley, Phillips and Wray, Prog. Nucl.
   * Magn. Reson. Spectrosc. 1976, 10, 83, section 4.3.2), taken for every such alkene. A terminal
   * =CH2 has one proton of each: proton 0 is cis to the fluorine, proton 0 being the one trans to
   * the H across the bond (see spectrum.ts). One H takes its side from the bond's E/Z label (CIP:
   * the fluorine outranks H, C, N and O, not Cl, Br, I, S, P or Si) or, in a small ring, is cis;
   * with neither, the mean of the two. The kind ('HF-cis', 'HF-trans') is the geometry's.
   */
  function vinylHF(fi: number, c: number, q: Nb): void {
    const CIS = 20.1, TRANS = 52.4;
    const k = (cis: boolean) => (cis ? 'HF-cis' : 'HF-trans');
    if (at[q.n].h === 2) {
      out.push({ a: Math.min(q.n, fi), b: Math.max(q.n, fi), j: CIS, kind: k(true), hk: 0 });
      out.push({ a: Math.min(q.n, fi), b: Math.max(q.n, fi), j: TRANS, kind: k(false), hk: 1 });
      return;
    }
    const r = ring.bond[q.bond];
    if (r && r <= 7) { add(q.n, fi, CIS, k(true)); return; }
    const ez = g.bonds[q.bond].ez;
    if (ez !== 'E' && ez !== 'Z') { add(q.n, fi, (CIS + TRANS) / 2, 'HF-vic-sp2'); return; }
    // the fluorine is its carbon's higher-ranked substituent unless the other is heavier than F
    const other = nbs[c].find((x) => x.n !== fi && x.n !== q.n);
    const fTop = !other || (elementNumber(at[other.n].el) ?? 0) < 9;
    // (the H's own carbon: its other substituent always outranks the H)
    const cisToH = (ez === 'E') === fTop;
    add(q.n, fi, cisToH ? CIS : TRANS, k(cisToH));
  }

  function firstRingHetero(i: number): string {
    // atom i is a 3/4-position carbon of a 5-ring: find the ring heteroatom two bonds away
    for (const p of nbs[i]) for (const q of nbs[p.n]) if (at[q.n].arom && at[q.n].el !== 'C') return at[q.n].el;
    return 'C';
  }
}

function dedupe(cs: Coupling[]): Coupling[] {
  const seen = new Set<string>();
  return cs.filter((c) => {
    const k = `${c.a},${c.b},${c.kind},${c.hk ?? ''}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** First-order multiplet text for the hydrogens of one group, from (J, number of equivalent
 *  partner nuclei) pairs: couplings within `merge` Hz are treated as equal, those below `min` are
 *  not resolved. E.g. [[7.9, 1], [1.6, 2]] -> { mult: 'dt', j: [7.9, 1.6] }. */
export function multiplet(partners: [number, number][], merge = 1.0, min = 1.7): { mult: string; j: number[]; reach: number } {
  const ps = partners.filter(([j]) => Math.abs(j) >= min).map(([j, n]) => [Math.abs(j), n] as [number, number]).sort((x, y) => y[0] - x[0]);
  const groups: { j: number; n: number }[] = [];
  for (const [j, n] of ps) {
    const g = groups.find((x) => Math.abs(x.j - j) <= merge);
    if (g) { g.j = (g.j * g.n + j * n) / (g.n + n); g.n += n; } else groups.push({ j, n });
  }
  const L = ['', 'd', 't', 'q', 'p', 'sext', 'sept', 'oct', 'non'];
  // how far the lines reach either side of the centre, Hz: half of each J times its partners
  const reach = groups.reduce((t, x) => t + x.j * x.n, 0) / 2;
  if (!groups.length) return { mult: 's', j: [], reach };
  if (groups.length > 3 || groups.some((x) => x.n >= L.length)) return { mult: 'm', j: groups.map((x) => +x.j.toFixed(1)), reach };
  return { mult: groups.map((x) => L[x.n]).join(''), j: groups.map((x) => +x.j.toFixed(1)), reach };
}

export interface ProtonGroup {
  atoms: number[]; shift: number; n: number; mult: string; j: number[];
  /** How far the lines reach either side of the shift, in Hz. Starts with the first-order
   *  coupling width and includes the shift offset when the simulator resolves a proton pair. */
  reach?: number;
  /** One of the two protons of a CH2 with a predicted gap, each its own group as the NMR table
   *  gives them its own row: 'hi' the downfield one, 'lo' the upfield one. */
  pair?: 'hi' | 'lo';
}

/**
 * How many protons on `other` a coupling stands for. A terminal =CH2 gives two couplings to the
 * CH= beside it, one 'trans' and one 'cis', each to ONE of its protons (styrene's CH= is a dd,
 * J 17.6 and 10.9 Hz, not a tt); a fluorine is one nucleus; otherwise all of the atom's protons.
 */
export function partnerCount(g: JGraph, c: Coupling, other: number): number {
  if (g.atoms[other].el === 'F') return 1;
  if ((c.kind === 'trans' || c.kind === 'cis') && g.atoms[other].h === 2) return 1;
  return g.atoms[other].h;
}

/**
 * The (J, number of partners) pairs that split the protons of atom `rep`, whose equivalent atoms
 * are `same`. `only`: for one proton of a terminal =CH2, the one coupling across the double bond
 * it has ('trans' or 'cis'), the other left out.
 */
export function protonPartners(g: JGraph, cs: Coupling[], rep: number, same: Set<number>, only?: 'cis' | 'trans'): [number, number][] {
  const partners: [number, number][] = [];
  for (const c of cs) {
    if (c.a !== rep && c.b !== rep) continue;
    const other = c.a === rep ? c.b : c.a;
    if (other === rep) { partners.push([c.j, 1]); continue; } // geminal / vinyl pair partner
    if (same.has(other) && g.atoms[other].el !== 'F') continue; // equivalent protons do not split each other
    if (only && (c.kind === 'cis' || c.kind === 'trans') && c.kind !== only) continue;
    // (one proton's coupling to a fluorine across the bond: proton 0 is the 'trans' one)
    if (only && c.hk !== undefined && c.hk !== (only === 'trans' ? 0 : 1)) continue;
    partners.push([c.j, partnerCount(g, c, other)]);
  }
  return partners;
}

/** A terminal =CH2 at atom i: two protons, one trans and one cis to an H across the double bond
 *  that is not one of its own equivalent protons (`same`; ethylene's four are one group), or to a
 *  fluorine there. */
export function isVinylCH2(g: JGraph, cs: Coupling[], i: number, same: Set<number> = new Set([i])): boolean {
  if (g.atoms[i].h !== 2) return false;
  // (or one with a fluorine cis to one of its protons and trans to the other: CH2=CF–R)
  if (cs.some((c) => c.hk !== undefined && (c.a === i || c.b === i))) return true;
  const kinds = new Set(cs.filter((c) => (c.a === i) !== (c.b === i) && (c.kind === 'cis' || c.kind === 'trans') && !same.has(c.a === i ? c.b : c.a)).map((c) => c.kind));
  return kinds.size === 2;
}

/** Proton groups (hydrogens on atoms with the same environment code are equivalent) with their
 *  predicted first-order multiplets. shifts: predicted 1H shift per heavy atom (NaN when none).
 *  A terminal =CH2 is two protons with different multiplets (one has the trans coupling, the other
 *  the cis one), so while they share one shift its group is an 'm' (its two protons are split
 *  apart in the NMR table when a gap between them is predicted). */
export function protonGroups(g: JGraph, shifts: number[], codes: string[]): ProtonGroup[] {
  const cs = predictCouplings(g);
  const cls = new Map<string, number[]>();
  // (atoms alike but for the isotopes near them are not one group, FCC[18F], nor the ends of an E and a Z double bond,
  // whose cis and trans couplings differ)
  const keys = groupKeys(g as EnvGraph, codes);
  g.atoms.forEach((a, i) => {
    if (!a.h || Number.isNaN(shifts[i])) return;
    const k = keys[i];
    if (!cls.has(k)) cls.set(k, []);
    cls.get(k)!.push(i);
  });
  const out: ProtonGroup[] = [];
  for (const atoms of cls.values()) {
    const rep = atoms[0], same = new Set(atoms);
    const shift = atoms.reduce((t, i) => t + shifts[i], 0) / atoms.length, n = atoms.reduce((t, i) => t + g.atoms[i].h, 0);
    if (isVinylCH2(g, cs, rep, same)) {
      const own = (['trans', 'cis'] as const).map((k) => multiplet(protonPartners(g, cs, rep, same, k), MULT_OPTS.merge, MULT_OPTS.min));
      out.push({ atoms, shift, n, mult: 'm', j: [], reach: Math.max(...own.map((m) => m.reach)) });
      continue;
    }
    const m = multiplet(protonPartners(g, cs, rep, same), MULT_OPTS.merge, MULT_OPTS.min);
    out.push({ atoms, shift, n, mult: m.mult, j: m.j, reach: m.reach });
  }
  return out;
}
