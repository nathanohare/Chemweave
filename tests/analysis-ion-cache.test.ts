// @vitest-environment jsdom
//
// The Analysis panel works out a structure's ion (its formula, labeled atoms and isotope pattern)
// once per structure and adduct, not again on every redraw (coordinators #463): each redraw
// analyzes the structure again into new result objects, so the ion is found by content. The
// results are the test's own (ethane's and propane's atom counts; no chemistry values are checked).

import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/chem/analysis', async (orig) => {
  const real = await orig<typeof import('../src/chem/analysis')>();
  return { ...real, labeledCounts: vi.fn(real.labeledCounts) };
});

import { ionInfo } from '../src/ui/analysis-panel';
import { labeledCounts } from '../src/chem/analysis';
import type { FragmentResult } from '../src/worker/chem-worker';

describe('the Analysis panel\'s ion (coordinators #463)', () => {
  it('is worked out once per structure and adduct, across redraws', () => {
    const ethane = () => ({ formula: 'C2H6', exact: 0, mw: 0, charge: 0, smiles: 'CC', props: { counts: { C: 2, H: 6 } } }) as unknown as FragmentResult;
    const n = vi.mocked(labeledCounts).mock.calls.length;
    const a = ionInfo(ethane(), '[M+H]+');
    // (a redraw: the same structure analyzed again, as a new result)
    expect(ionInfo(ethane(), '[M+H]+')).toBe(a);
    expect(labeledCounts).toHaveBeenCalledTimes(n + 1);
    // another adduct, and another structure, are worked out
    ionInfo(ethane(), '[M+Na]+');
    const propane = { formula: 'C3H8', exact: 0, mw: 0, charge: 0, smiles: 'CCC', props: { counts: { C: 3, H: 8 } } } as unknown as FragmentResult;
    expect(ionInfo(propane, '[M+H]+')).not.toBe(a);
    expect(labeledCounts).toHaveBeenCalledTimes(n + 3);
  });
  it('a kept ion is the same as one worked out again, and can\'t be changed by a caller', () => {
    const r = { formula: 'CH4', exact: 0, mw: 0, charge: 0, smiles: 'C', props: { counts: { C: 1, H: 4 } } } as unknown as FragmentResult;
    const a = ionInfo(r, '[M+H]+')!;
    expect(Object.isFrozen(a)).toBe(true);
    expect(a.pattern === null || Object.isFrozen(a.pattern)).toBe(true);
    // an adduct that can't be read is kept as null too
    expect(ionInfo(r, 'x')).toBeNull();
    expect(ionInfo({ ...r }, 'x')).toBeNull();
  });
});
