// Import SI and Manuscript Check: compound numbers, data and sentences as printed in Supporting Informations. The masses and bands are
// made up for the test and only read back as printed (no source needed).
import { describe, expect, it } from 'vitest';
import { compoundHeading, newCompound, parseData } from '../src/si/si-import';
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
  });
  it('keeps all the signs of an ion that lost three hydrogens', () => {
    const adduct = (t: string): string => read(`HRMS (ESI) m/z: ${t} calcd 480.0000, found 480.0002.`).values.hrms.adduct;
    expect(adduct('[M-3H]---')).toBe('[M−3H]−−−');
    expect([adduct('[M-2H]--'), adduct('[M-H]-'), adduct('[M-3H]3-')]).toEqual(['[M−2H]−−', '[M−H]−', '[M−3H]3−']);
  });
  it('takes the unit cm⁻¹ and a sentence after the bands off an infrared spectrum', () => {
    expect(read('IR (ATR): 2950, 1710 cm⁻¹.').values.ir).toEqual({ method: 'ATR', bands: '2950, 1710' });
    const a = read('IR (ATR): 2950, 1710 cm-1. A white solid was obtained.');
    expect([a.values.ir.bands, a.left]).toEqual(['2950, 1710', ['A white solid was obtained.']]);
    const b = read('IR (film): 2950 (C–H), 1710 (C=O). 20 mg of it was lost.');
    expect([b.values.ir.bands, b.left]).toEqual(['2950 (C–H), 1710 (C=O)', ['20 mg of it was lost.']]);
  });
  it('keeps a sentence about calcium after an HRMS or a CCDC number', () => {
    const said = 'The sample was dried over calcium chloride.';
    expect(read(`HRMS (EI) m/z: [M]+ calcd 148.0000, found 148.0002. ${said}`).left).toEqual([said]);
    expect(read(`CCDC 1234567 contains the data. ${said}`).left).toEqual([said]);
  });
});

describe('Manuscript Check', () => {
  it('reads “the dr was 10:1”, “the ee is 94%”, “the yield was 92%” and “the E:Z ratio was 10:1”', () => {
    expect(sentenceRecords('3a was obtained in 90% yield, and the dr was 10:1.')[0]).toMatchObject({ ids: ['3a'], yield: '90', dr: '10:1' });
    expect(sentenceRecords('3a was obtained in 90% yield; the ee is 94%.')[0]).toMatchObject({ yield: '90', ee: '94' });
    expect(sentenceRecords('For 3a the isolated yield was 92%.')[0]).toMatchObject({ ids: ['3a'], yield: '92' });
    expect(sentenceRecords('3a was obtained; the enantiomeric excess was 94%.')[0]).toMatchObject({ ee: '94' });
    expect(annotateText('3a: the E:Z ratio was 10:1.')).toMatchObject({ ez: '10:1' });
  });
});
