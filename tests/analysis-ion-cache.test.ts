// @vitest-environment jsdom
//
// The Analysis panel works out a structure's ion (its formula, labeled atoms and isotope pattern)
// once per analysis result and adduct, not again on every redraw (coordinators #463). The result
// is the test's own (ethane's atom counts; no chemistry values are checked).

import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/chem/analysis', async (orig) => {
  const real = await orig<typeof import('../src/chem/analysis')>();
  return { ...real, labeledCounts: vi.fn(real.labeledCounts) };
});

import { ionInfo } from '../src/ui/analysis-panel';
import { labeledCounts } from '../src/chem/analysis';
import type { FragmentResult } from '../src/worker/chem-worker';

describe('the Analysis panel\'s ion (coordinators #463)', () => {
  it('is worked out once per result and adduct', () => {
    const r = { formula: 'C2H6', exact: 0, mw: 0, charge: 0, smiles: 'CC', props: { counts: { C: 2, H: 6 } } } as unknown as FragmentResult;
    const a = ionInfo(r, '[M+H]+');
    expect(ionInfo(r, '[M+H]+')).toBe(a);
    expect(labeledCounts).toHaveBeenCalledTimes(1);
    ionInfo(r, '[M+Na]+');
    expect(labeledCounts).toHaveBeenCalledTimes(2);
    // a new result (the structure changed) is worked out again
    ionInfo({ ...r }, '[M+H]+');
    expect(labeledCounts).toHaveBeenCalledTimes(3);
  });
});
