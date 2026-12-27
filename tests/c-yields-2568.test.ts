// @vitest-environment jsdom
//
// Yields said to be isolated, and couplings joined by "AND" (coordinators #2568, left by the outside review of the third sweep). One
// describe for each line of changes/c-yields-2568.md, in its order. Every text here is made up for the test.
import { describe, expect, it } from 'vitest';
import { J_ASSIGNED, J_ITALIC, J_READ } from '../src/chem/nmr/j-label';
import { DocBuilder } from '../src/io/doc-build';
import { formatNmr } from '../src/si/format';
import { checkAgainstSi, type SiView } from '../src/si/manuscript';
import { parseValues } from '../src/si/ms-parse';
import { couplings } from '../src/si/nmr';

/** The yields Check Against SI notes in a sentence about compound 2a, whose yield in the SI is `si`. */
const noted = (said: string, si: string): string[] => {
  const b = new DocBuilder(); b.text('The reaction gave ', {}); b.text('2a', { bold: true }); b.text(said, {}); b.endPara({});
  const view = { title: 'T', targets: [{ key: 'k2a', kind: 'compound', label: '2a', caption: '' }], pages: new Map(), data: new Map([['k2a', { yield: si }]]) } as unknown as SiView;
  return checkAgainstSi(b.finish({}), view).filter((f) => f.what === 'yield').map((f) => f.manuscript);
};

describe('Check Against SI: isolated yields of something else', () => {
  it('do not stand for the compound\'s, nor does the NMR yield beside them', () => {
    for (const t of [', 95% yield (NMR), isolated 10% byproduct.', '; the NMR showed 95% yield (NMR), and 10% isolated byproduct.', ' in 95% NMR yield, 10% isolated yield of the dimer.', ' in 95% NMR yield, 10% isolated yield of 3a.', ' in 95% NMR yield (10% isolated yield of alcohol 7).', ' and 12% yield of the dimer.']) expect(noted(t, '85'), t).toEqual([]);
  });
  it('and the compound\'s own is still read', () => {
    for (const t of [' in 95% NMR yield, 80% isolated yield of 2a.', ' in 95% NMR yield, 80% isolated yield of the desired product.', ' in 95% NMR yield, 80% isolated yield.', ' in 95% NMR yield, 80% isolated yield of the ketone.', ' in 95% NMR yield, 10% isolated yield of the dimer, 80% isolated after recrystallization.', ' as an oil and had 80% yield.', ' with a yield of 80% overall.', ' as an oil, 80% yield of the ketone, 12% yield of the dimer.']) expect([noted(t, '80'), noted(t, '85')], t).toEqual([[], ['80%']]);
  });
});

describe('Manuscript Check: an isolated yield in brackets after an NMR yield', () => {
  it('is the yield', () => {
    for (const t of ['3a, 95% NMR yield (85% isolated)', '3a, 95% yield by NMR (85% isolated yield)', '3a 95% (NMR) (isolated yield: 85%)', '3a, 95% GC yield (85% isol.)']) expect(parseValues(t), t).toMatchObject({ yield: '85', yield_nmr: '95' });
    expect(parseValues('3a, 95% NMR yield (85% isolated)')).not.toHaveProperty('alternative_results');
  });
  it('and other second results are kept as before', () => {
    expect(parseValues('3a, 95% yield (58%: Pd = 3 mol %)')).toMatchObject({ yield: '95', alternative_results: ['58%: Pd = 3 mol %'] });
    expect(parseValues('3a, 95% NMR yield (10% isolated 3b)')).toMatchObject({ yield_nmr: '95', alternative_results: ['10% isolated 3b'] });
    expect(parseValues('3a, 90% yield (85% isolated)')).toMatchObject({ yield: '90', alternative_results: ['85% isolated'] });
  });
});

describe('Couplings joined by AND in capitals, with one Hz', () => {
  it('are two couplings', () => {
    const t = 'J = 7.1 AND 2.0 Hz';
    expect(couplings(`4.12 (dd, ${t}, 1H)`).map((c) => c.value)).toEqual([7.1, 2]);
    expect([...t.matchAll(J_READ)].map((m) => m[1])).toEqual(['7.1 AND 2.0']);
    expect([...t.matchAll(J_ASSIGNED)].map((m) => m[0])).toEqual(['J = 7.1 AND 2.0']);
    expect([...'J 7.1 AND 2.0 Hz'.matchAll(J_ITALIC)]).toHaveLength(1);
    expect(formatNmr([{ text: 'J 7.1 AND 2.0 Hz' }]).find((r) => r.italic)?.text).toBe('J');
  });
});
