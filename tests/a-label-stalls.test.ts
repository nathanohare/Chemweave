// A very long label in a file stopped the program for seconds on every check, and a group anchored at a hydrogen threw.
// No source needed: made-up text that stands for a damaged or hostile file.

import { describe, expect, it } from 'vitest';
import { hasTwoSides } from '../src/chem/label-sides';
import { labelGraph, MAX_LABEL_TEXT, parseSmiles, tokenize } from '../src/chem/labels';

const within = (ms: number, f: () => unknown): void => { const start = performance.now(); f(); expect(performance.now() - start).toBeLessThan(ms); };

describe('a very long label', () => {
  it('is not read as chemistry, without a wait', () => {
    for (const label of ['Pt' + 'O2S2'.repeat(4000), 'C(' + 'CH2'.repeat(5000) + ')', '(C)'.repeat(5000), 'C6H4'.repeat(5000)]) {
      expect(label.length).toBeGreaterThan(MAX_LABEL_TEXT);
      within(1000, () => expect(labelGraph(label, 1)).toBeNull());
    }
  });
  it('of one porphyrin name over and over is split in one pass', () => {
    within(1500, () => tokenize('TPP'.repeat(16000)));
  });
  it('leaves an ordinary long chain read', () => {
    expect(labelGraph('(CH2)30CH3', 1)!.atoms.length).toBe(31);
  });
});

describe('a group anchored at a hydrogen', () => {
  it('has its sides worked out without a missing atom', () => {
    expect(() => hasTwoSides(parseSmiles('[H]C(F)Cl'), 2, { end: { at: 0, other: 1 } })).not.toThrow();
    expect(() => hasTwoSides(parseSmiles('[H]C(F)(Cl)Br'), 1)).not.toThrow();
    // (nor where the hydrogen is at the other end of a group with a bond at each end)
    expect(() => hasTwoSides(parseSmiles('[H]CC(F)Cl'), 2, { end: { at: 2, other: 0 } })).not.toThrow();
  });
});
