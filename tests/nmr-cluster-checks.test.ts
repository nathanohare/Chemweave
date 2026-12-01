// Checks on the simulated 1H spectrum: equivalent protons split into separate clusters (Balanced)
// stay one line (against a cited spectrum), and two internal-consistency checks: Balanced keeps
// close to the exact simulation (Accurate) where Accurate is exact, and each first-order
// multiplet in the plot spans what the table's multiplet says, on every quality. The consistency
// checks compare the program with itself, not with measured values: they catch one part
// drifting from another (as the plot once dropped the table's H-F couplings).

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { namerGraph } from '../src/chem/namer-graph';
import { envCodes } from '../src/chem/nmr/env';
import { MULT_OPTS, partnerCount, predictCouplings, protonGroups, type JGraph } from '../src/chem/nmr/coupling';
import { predictSpectrum, sampleSpectrum } from '../src/chem/nmr/spectrum';

const QUALITIES = ['fast', 'balanced', 'accurate'] as const;
const C = (h: number) => ({ el: 'C', arom: false, h });
const ring: JGraph = { atoms: [C(2), C(2), C(2), C(2), C(2), C(2)], bonds: [0, 1, 2, 3, 4, 5].map((i) => ({ u: i, v: (i + 1) % 6, o: 1 })) };

/** Distinct line positions (Hz) near ppm, lines within 1 Hz taken as one. */
const positions = (s: ReturnType<typeof predictSpectrum>, ppm: number, min: number, reach = 0.2) => {
  const f = [...s.lines.hz].map((x, k) => [x, s.lines.intensity[k]]).filter(([x, i]) => Math.abs(x / s.sf - ppm) < reach && i > min).map(([x]) => x).sort((a, b) => a - b);
  return f.filter((x, k) => k === 0 || x - f[k - 1] > 1);
};

describe('equivalent protons in separate clusters', () => {
  // cyclohexane: one signal, 1.44 ppm (Pretsch, Bühlmann and Badertscher, Structure Determination
  // of Organic Compounds, 4th ed., Springer 2009, p. 173). Its 729 composite states are more than
  // Balanced simulates at once, so one CH2 sits in a cluster of its own.
  for (const q of QUALITIES) {
    it(`cyclohexane is one line (${q})`, () => {
      const s = predictSpectrum(ring, Array(6).fill(1.44), Array(6).fill('a'), 400, q);
      expect(positions(s, 1.44, 0.001, 0.5).length).toBe(1);
      expect(s.lines.intensity.reduce((t, v) => t + v, 0)).toBeCloseTo(12, 3);
    });
  }

  it('consistency: Balanced stays close to the exact simulation for nearly equal shifts', () => {
    // Accurate simulates the six CH2 of a ring exactly (729 states); Balanced splits them. With the
    // shifts set 0-40 Hz apart, the summed difference between the two line shapes (each area 1)
    // was 13.3 when the couplings between clusters were all kept; it must stay well below that.
    let total = 0;
    for (const hz of [0, 1, 2, 3, 5, 7, 10, 15, 20, 40]) {
      for (const pattern of [[0, 1, 0, 1, 0, 1], [0, 1, 2, 3, 2, 1], [1, 0, 0, 0, 0, 0]]) {
        const h1 = pattern.map((k) => 1.43 + (k * hz) / 400);
        const codes = h1.map((x) => `s${x}`);
        const lo = Math.min(...h1) - 0.15, hi = Math.max(...h1) + 0.15;
        const a = sampleSpectrum(predictSpectrum(ring, h1, codes, 400, 'accurate'), hi, lo, 6000).y;
        const b = sampleSpectrum(predictSpectrum(ring, h1, codes, 400, 'balanced'), hi, lo, 6000).y;
        const sa = a.reduce((t, v) => t + v, 0), sb = b.reduce((t, v) => t + v, 0);
        let d = 0;
        for (let i = 0; i < a.length; i++) d += Math.abs(a[i] / sa - b[i] / sb);
        if (hz === 0) expect(d).toBeLessThan(0.01);
        total += d;
      }
    }
    expect(total).toBeLessThan(9);
  }, 60000);
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);

describe('consistency: the plotted spectrum against the table', () => {
  // Textbook molecules whose groups are first order once their shifts are set 1.5 ppm apart. A
  // multiplet's span is the sum of J times the number of partners; couplings the table leaves out
  // (below its resolution limit) may widen the plotted one by their own sum. Not checked: a
  // terminal =CH2, which the table lists as one 2H group with both couplings while the simulation
  // gives each proton its own (the table's simplification, not a plot error), and groups the table
  // calls 'm', which have no span to compare.
  const MOLS = ['CCOC(C)=O', 'CCC(C)=O', 'CC(C)Cl', 'CF', 'CCF', 'CC(F)F', 'OCC(F)(F)F', 'CC(F)(F)F', 'CC(F)(F)C', 'ClC=C', 'C=Cc1ccccc1', 'CCOCC', 'CC(C)OC(C)=O', 'CCC#N', 'CCCBr'];
  const L: Record<string, number> = { s: 0, d: 1, t: 2, q: 3, p: 4, sext: 5, sept: 6, oct: 7, non: 8 };
  for (const smi of MOLS) {
    it(smi, () => {
      const m = RDKit.get_mol(smi);
      const ng = (() => { try { return namerGraph(m); } finally { m.delete(); } })();
      const g = ng as unknown as JGraph;
      const codes = envCodes(ng).map((c) => c[c.length - 1]);
      const order = [...new Set(codes.filter((_, i) => g.atoms[i].h && g.atoms[i].el === 'C'))];
      const h1 = g.atoms.map((a, i) => (a.h && a.el === 'C' ? 0.5 + 1.5 * order.indexOf(codes[i]) : NaN));
      const groups = protonGroups(g, h1, codes);
      const cs = predictCouplings(g);
      for (const q of QUALITIES) {
        const s = predictSpectrum(g, h1, codes, 400, q);
        for (const gr of groups) {
          const rep = gr.atoms[0];
          if (gr.mult === 'm' || cs.some((c) => (c.kind === 'cis' || c.kind === 'trans') && (c.a === rep || c.b === rep) && g.atoms[rep].h === 2)) continue;
          const parts = gr.mult === 's' ? [] : gr.mult.match(/sext|sept|oct|non|[dtqp]/g)!;
          const table = parts.reduce((t, x, i) => t + L[x] * gr.j[i], 0);
          const small = cs.filter((c) => (c.a === rep) !== (c.b === rep) && Math.abs(c.j) < MULT_OPTS.min)
            .reduce((t, c) => t + Math.abs(c.j) * partnerCount(g, c, c.a === rep ? c.b : c.a), 0);
          const near = [...s.lines.hz].map((x, k) => ({ x, i: s.lines.intensity[k] })).filter((l) => Math.abs(l.x / 400 - gr.shift) < 0.7);
          const f = near.filter((l) => l.i > 0.003 * gr.n).map((l) => l.x);
          const plot = Math.max(...f) - Math.min(...f);
          const what = `${smi} ${q} group at ${gr.shift} ppm (${gr.mult})`;
          expect(plot, what).toBeGreaterThan(table - 1.5);
          expect(plot, what).toBeLessThan(table + small + 1.5);
          // all of the group's protons are there, and each line of the table's multiplet (J times
          // binomial steps from the shift) has plotted intensity near it, within the couplings the
          // table leaves out
          expect(near.reduce((t, l) => t + l.i, 0), what).toBeCloseTo(gr.n, 1);
          let at = [gr.shift * 400];
          parts.forEach((x, i) => { at = at.flatMap((c) => Array.from({ length: L[x] + 1 }, (_, m) => c + (m - L[x] / 2) * gr.j[i])); });
          for (const c of at) expect(near.filter((l) => Math.abs(l.x - c) <= small / 2 + 1.5).reduce((t, l) => t + l.i, 0), `${what}: line at ${(c / 400).toFixed(3)} ppm`).toBeGreaterThan(0.01 * gr.n);
        }
      }
    });
  }
});
