// @vitest-environment jsdom
//
// Yields said to be isolated, and couplings joined by "AND" (coordinators #2568, left by the outside review of the third sweep). One
// describe for each line of changes/c-yields-2568.md, in its order. Every text here is made up for the test.
import { describe, expect, it } from 'vitest';
import { J_ASSIGNED, J_ITALIC, J_READ } from '../src/chem/nmr/j-label';
import { NEXT_BARE_SHIFT } from '../src/chem/nmr/peak-details';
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
    for (const t of [', 95% yield (NMR), isolated 10% byproduct.', '; the NMR showed 95% yield (NMR), and 10% isolated byproduct.', ' in 95% NMR yield, 10% isolated yield of the dimer.', ' in 95% NMR yield, 10% isolated yield of 3a.', ' as an oil, 95% yield (NMR, mesitylene), 10% isolated byproduct.', ' in 95% NMR yield (10% isolated yield of alcohol 7).', ' and 12% yield of the dimer.', ' in 95% NMR yield, 10% isolated yield of the homodimer.', ', 95% NMR, 10% dimer (8% isolated).', ' in 95% NMR yield, 10% isolated by\u2011product.', ' in 95% yield (NMR), 10% yield of 3a.', ' in 95% NMR yield, 10% isolated yield of ent-3b.', ' in 95% NMR yield, 10% isolated yield of 3 as an oil.', ' in 95% yield (determined by NMR, not isolated).', ' as a solid (95% yield, determined by NMR, 10% isolated byproduct).']) expect(noted(t, '85'), t).toEqual([]);
  });
  it('and the compound\'s own is still read', () => {
    for (const t of [' in 95% NMR yield, 80% isolated yield of 2a.', ' in 95% NMR yield, 80% isolated yield of the desired product.', ' in 95% NMR yield, 80% isolated yield.', ' in 95% NMR yield, 80% isolated yield of the ketone.', ' as an oil and had 80% yield.', ' with a yield of 80% overall.', ' as an oil, 80% yield of the ketone, 12% yield of the dimer.',
      // (a number that is no compound's, an isomer, and words that only name a byproduct)
      ' in 95% NMR yield, 80% isolated yield of the product over 2 steps.', ' in 95% NMR yield (80% isolated yield of 2-phenylindole).', ' in 95% NMR yield, 80% isolated yield of 99% purity.', ' in 95% NMR yield, 80% isolated yield of product as a 3:1 mixture.', ' in 95% NMR yield, 80% isolated yield of the major isomer.', ' as an oil, 80% yield of the desired isomer.', ' as a solid, 80% yield without any side products.', ' as a solid, 80% yield alongside the dimer.', ' as a solid, 80% yield by HPLC.', ' in 80% yield (HPLC purity 99%).']) expect([noted(t, '80'), noted(t, '85')], t).toEqual([[], ['80%']]);
    // (what else is said beside NMR)
    for (const t of [' as an oil, 95% yield (NMR, 99% conversion).', ' as an oil, 95% yield (NMR, 10:1 ratio).', ' as an oil, 95% yield (¹H NMR; ratio 10:1).']) expect(noted(t, '85'), t).toEqual([]);
    expect(noted(' as an oil, 80% yield (NMR ratio 10:1).', '85')).toEqual(['80%']);
    // (one in brackets that isn't right after the compound's own can be another one's: none is noted, nor the NMR yield)
    for (const t of [' as an oil, 95% yield (NMR, 99% conversion) (80% isolated).', ' as an oil, 95% yield (GC-MS) (80% isolated).', ' as an oil; 95% yield determined by NMR (80% isolated).', ' as an oil, 95% yield (NMR) (80% isolated).', ' in 95% yield, by NMR against an internal standard (80% isolated).', ' (95% NMR yield), while 3b was formed in 40% NMR yield (35% isolated).', ' along with the dimer in 10% NMR yield (8% isolated).']) expect(noted(t, '50'), t).toEqual([]);
    // (one of two isolated yields, and a ketone's)
    for (const t of [' as an oil in 80% isolated yield (65% isolated after recrystallization).', ' as an oil in 95% NMR yield with the ketone (10% isolated).', ' in 95% NMR yield, and a ketone (10% isolated).', ' in 95% NMR yield, 12% ketone (10% isolated).']) expect(noted(t, '80'), t).toEqual([]);
    // (another compound's further on)
    for (const t of [' in 95% NMR yield, while 3b was obtained in 40% isolated yield.', ' in 95% NMR yield, and the ketone was recovered in 30% isolated yield.']) expect(noted(t, '80'), t).toEqual([]);
    for (const t of [' in 95% NMR yield, while 3b gave 40% isolated yield.', ' as an oil in 95% NMR yield, while 3b gave 40% isolated yield.', ' as an oil, 95% yield (NMR at 99% conversion).', ' as an oil, 95% yield (NMR, using pure mesitylene).', ' in 95% yield (GC-MS).', ' as an oil, 95% yield (GC-FID).', ' in 95% NMR yield, by-product 3b (10% isolated).', ' in 95% NMR yield, as well as ketone 3b (10% isolated).', ' in 95% NMR yield, 3b (10% isolated).', ' as an oil in 95% NMR yield; the desired product (80% isolated).', ' in 95% NMR yield, while 3b was formed in 40% NMR yield (35% isolated).', ' as an oil in 95% NMR yield, while the ketone was formed in 40% NMR yield (35% isolated).']) expect(noted(t, '80'), t).toEqual([]);
    // (one isolated of a yield not said to be by NMR is another figure, and not the one noted)
    for (const t of [' in 80% overall yield (65% isolated after recrystallization).', ' as an oil in 80% overall yield (65% isolated after recrystallization).']) expect(noted(t, '80'), t).toEqual([]);
    // (with an NMR yield right before it)
    for (const t of [' in 95% NMR yield (80% isol.).', ' was isolated as a white solid in 80% yield (HPLC).', ' in 95% NMR yield, 80% isolated yield of dimer 2a.', ' in 95% NMR yield, 80% isolated yield of 1,2-diol.', ' in 95% NMR yield, 80% isolated yield of product free of dimer.', ' as an oil, 80% yield (HPLC-purified).', ' as an oil, 80% yield (HPLC, 99% purity).']) expect([noted(t, '80'), noted(t, '85')], t).toEqual([[], ['80%']]);
  });
});

describe('Manuscript Check: an isolated yield in brackets after an NMR yield', () => {
  it('is the yield', () => {
    for (const t of ['3a, 95% NMR yield (85% isolated)', '3a, 95% yield by NMR (85% isolated yield)', '3a 95% (NMR) (isolated yield: 85%)', '3a, 95% GC yield (85% isol.)', '3a, 95% NMR yield\t(85% isolated)']) expect(parseValues(t), t).toMatchObject({ yield: '85', yield_nmr: '95' });
    expect(parseValues('3a, 95% NMR yield (85% isolated)')).not.toHaveProperty('alternative_results');
  });
  it('and other second results are kept as before', () => {
    expect(parseValues('3a, 95% yield (58%: Pd = 3 mol %)')).toMatchObject({ yield: '95', alternative_results: ['58%: Pd = 3 mol %'] });
    expect(parseValues('3a, 95% NMR yield (10% isolated 3b)')).toMatchObject({ yield_nmr: '95', alternative_results: ['10% isolated 3b'] });
    expect(parseValues('3a, 90% yield (85% isolated)')).toMatchObject({ yield: '90', alternative_results: ['85% isolated'] });
    // (beside another yield that is given, or after something else than the NMR yield)
    expect(parseValues('3a, 90% yield, 95% NMR yield (85% isolated)')).toMatchObject({ yield: '90', alternative_results: ['85% isolated'] });
    expect(parseValues('3a 95% (NMR) (85% isolated), 82% yield')).toMatchObject({ yield: '82' });
    // (the bracket after a second NMR yield is another product's)
    expect(parseValues('The reaction gave 2a in 95% NMR yield, along with the dimer in 10% NMR yield (8% isolated).')).toMatchObject({ yield_nmr: '95', alternative_results: ['8% isolated'] });
    expect(parseValues('The reaction gave 2a in 95% NMR yield, along with the dimer in 10% NMR yield (8% isolated).')).not.toHaveProperty('yield');
    expect(parseValues('2a in 95% NMR yield (85% isolated), dimer in 10% NMR yield (8% isolated)')).toMatchObject({ yield: '85', yield_nmr: '95' });
    expect(parseValues('3a, 95% NMR yield, 10% dimer (8% isolated)').yield).not.toBe('8');
    // (the one right after the NMR yield, whatever stands before it)
    expect(parseValues('3a, 10% dimer (8% isolated), 95% NMR yield (85% isolated)')).toMatchObject({ yield: '85', yield_nmr: '95', alternative_results: ['8% isolated'] });
    expect(parseValues('3a, 10% dimer (8% isolated), 95% NMR yield').yield).not.toBe('8');
  });
});

describe('Couplings joined by AND in capitals, with one Hz', () => {
  it('are two couplings', () => {
    const t = 'J = 7.1 AND 2.0 Hz';
    expect(couplings(`4.12 (dd, ${t}, 1H)`).map((c) => c.value)).toEqual([7.1, 2]);
    expect([...t.matchAll(J_READ)].map((m) => m[1])).toEqual(['7.1 AND 2.0']);
    expect([...t.matchAll(J_ASSIGNED)].map((m) => m[0])).toEqual(['J = 7.1 AND 2.0']);
    expect([...'JC–F 7.1 AND 2.0 Hz'.matchAll(J_ITALIC)]).toHaveLength(1);
    expect(formatNmr([{ text: 'JC–F 7.1 AND 2.0 Hz' }]).find((r) => r.italic)?.text).toBe('J');
    // (and with a comma before the last)
    for (const u of ['J = 8.0, 4.0, and 2.0 Hz', 'J = 8.0, 4.0, AND 2.0 Hz']) expect([couplings(`4.12 (ddd, ${u}, 1H)`).map((c) => c.value), [...u.matchAll(J_READ)].map((m) => m[1])], u).toEqual([[8, 4, 2], [u.slice(4, -3)]]);
    // (the first bare shift after a peak whose bracket is not closed: none here)
    expect(NEXT_BARE_SHIFT.test(', 2.0 AND 1.5 Hz')).toBe(NEXT_BARE_SHIFT.test(', 2.0 and 1.5 Hz'));
  });
});
