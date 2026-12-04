// @vitest-environment jsdom
//
// The Analysis panel keeps each ion by its adduct as read, without spaces, and does not keep an
// adduct too long to read (an imported drawing's descriptor tag can hold any text). The results
// are the test's own (methane's atom counts; no chemistry values are checked).

import { describe, expect, it, vi } from 'vitest';
import { attachFromTag } from '../src/editor/attached';
import { ionInfo } from '../src/ui/analysis-panel';
import type { FragmentResult } from '../src/worker/chem-worker';

describe('the Analysis panel\'s adduct cache', () => {
  it('does not keep an oversized adduct from an imported descriptor tag', () => {
    const adduct = 'x'.repeat(4096);
    const imported = attachFromTag(JSON.stringify({ role: 'descriptors', adduct }));
    expect(imported?.adduct).toBe(adduct);
    const result: FragmentResult = { smiles: '', formula: '', exact: 0, mw: 0, charge: 0 };
    const set = vi.spyOn(Map.prototype, 'set');
    try {
      expect(ionInfo(result, imported!.adduct!)).toBeNull();
      expect(set.mock.calls.some(([key]) => typeof key === 'string' && key.includes(adduct))).toBe(false);
    } finally {
      set.mockRestore();
    }
  });

  it('keeps one ion for an adduct written with or without spaces', () => {
    const methane = () => ({ formula: 'CH4', exact: 0, mw: 0, charge: 0, smiles: 'C', props: { counts: { C: 1, H: 4 } } }) as unknown as FragmentResult;
    const a = ionInfo(methane(), '[M+H]+');
    expect(a).not.toBeNull();
    expect(ionInfo(methane(), `[M${' '.repeat(300)}+ H]+`)).toBe(a);
  });
});
