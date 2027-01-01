// Import SI and Manuscript Check: compound numbers, data and sentences as printed in Supporting Informations. The masses and bands are
// made up for the test and only read back as printed (no source needed).
import { describe, expect, it } from 'vitest';
import { analyse, compoundHeading, newCompound, parseData } from '../src/si/si-import';
import { parseMarkup } from '../src/si/markup';
import { mergeRuns, newPara } from '../src/si/si-import-read';
import { annotateText, sentenceRecords } from '../src/si/ms-parse';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function read(text: string): { values: Record<string, any>; left: string[] } {
  const c = newCompound('1', 'x');
  parseData(text, c);
  return { values: c.values, left: c.unrecognised };
}

describe('Import SI', () => {
  it('finds a compound numbered Int-4b, and one with (–)- before its number', () => {
    expect(compoundHeading('1-Phenylethan-1-ol (Int-4b).')).toEqual(['1-Phenylethan-1-ol', 'Int-4b']);
    expect(compoundHeading('1-Phenylethan-1-ol ((2S,3R)-Int-4b).')).toEqual(['1-Phenylethan-1-ol', 'Int-4b']);
    for (const sign of ['–', '−', '-', '+']) expect(compoundHeading(`1-Phenylethan-1-ol ((${sign})-4b).`), sign).toEqual(['1-Phenylethan-1-ol', '4b']);
    expect(compoundHeading('Conditions as in the table (Entry-4).')).toBeNull();
    const plan = analyse(['**1-Phenylethanol (Int-4a).** The ketone was reduced.', '**Int-4b:** The alcohol was oxidized.', 'Yield: 86%.'].map((t) => newPara(mergeRuns(parseMarkup(t)[0].runs))));
    expect(plan.compounds.map((c) => [c.cid, c.values.yield?.percent])).toEqual([['Int-4a', undefined], ['Int-4b', '86']]);
  });
  it('keeps all the signs of an ion that lost three hydrogens', () => {
    const adduct = (t: string): string => read(`HRMS (ESI) m/z: ${t} calcd 480.0000, found 480.0002.`).values.hrms.adduct;
    expect(adduct('[M-3H]---')).toBe('[M−3H]−−−');
    expect(adduct('[M−2H]⁻⁻–')).toBe('[M−2H]−−');
    expect([adduct('[M-2H]--'), adduct('[M-H]-'), adduct('[M-3H]3-')]).toEqual(['[M−2H]−−', '[M−H]−', '[M−3H]3−']);
  });
  it('takes the unit cm⁻¹ and a sentence after the bands off an infrared spectrum', () => {
    expect(read('IR (ATR): 2950, 1710 cm⁻¹.').values.ir).toEqual({ method: 'ATR', bands: '2950, 1710' });
    const a = read('IR (ATR): 2950, 1710 cm-1. A white solid was obtained.');
    expect([a.values.ir.bands, a.left]).toEqual(['2950, 1710', ['A white solid was obtained']]);
    for (const t of ['2950, 1710, 1600 (arom. C=C stretch)', '3400, 1710 (br. C=O stretch)']) expect(read(`IR (KBr): ${t} cm–1.`).values.ir.bands).toBe(t);
    const b = read('IR (film): 2950 (C–H), 1710 (C=O). 20 mg of it was lost.');
    expect([b.values.ir.bands, b.left]).toEqual(['2950 (C–H), 1710 (C=O)', ['20 mg of it was lost']]);
  });
  it('keeps a sentence about calcium after an HRMS or a CCDC number', () => {
    const said = 'The sample was dried over calcium chloride.';
    expect(read(`HRMS (EI) m/z: [M]+ calcd 148.0000, found 148.0002. ${said}`).left).toEqual([said]);
    expect(read(`CCDC 1234567 contains the data. ${said}`).left).toEqual([said]);
  });
});

describe('Manuscript Check', () => {
  it('reads an E:Z ratio written with a colon', () => {
    for (const t of ['3a: the E:Z ratio was 10:1.', '3a (82%, 10:1 E:Z)', '3a (82%, E/Z 10:1)']) expect(annotateText(t), t).toMatchObject({ ids: ['3a'], ez: '10:1' });
  });
  it('reads the yield of a compound numbered Int-4b', () => {
    expect(sentenceRecords('Int-4b was obtained in 90% yield and 94% ee.')[0]).toMatchObject({ ids: ['Int-4b'], yield: '90', ee: '94' });
  });
});
