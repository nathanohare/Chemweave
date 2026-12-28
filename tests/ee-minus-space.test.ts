// An ee below 0 (the other enantiomer in excess) whose minus sign is typed with a space after it. The values are
// placeholders: only their signs are tested.
import { describe, expect, it } from 'vitest';
import { eeValue, sameEe } from '../src/si/ms-check';
import { sameEe as sameEeInDocument } from '../src/si/manuscript';
import { annotateText, parseValues, rowFields, sentenceRecords } from '../src/si/ms-parse';

const value = (t: string): number | undefined => eeValue(t)?.[1];

describe('an ee with a space after its minus sign', () => {
  it.each(['− 94% ee', '- 94% ee', '– 94% ee', '−\u00a094% ee', '−\u200994% ee', '−   94% ee', '− 94 % ee', '(− 94% ee)', '− 94', '− 94%',
    '10:1 dr, − 94% ee', '− 94% ee, 10:1 dr', '− 94 (dr 10:1)', '92% yield, − 94% ee',
    'ee = − 94%', 'ee: − 94%', 'ee of − 94%', 'ee = − 94', 'enantiomeric excess of − 94%', 'enantiomeric excess = − 94%', 'e.e. = − 94%'])('is of the other enantiomer: %s', (t) => {
    expect(value(t)).toBe(-94);
    expect(sameEe(eeValue(t)!, eeValue('94% ee')!)).toBe(false);
    expect(sameEe(eeValue(t)!, eeValue('−94% ee')!)).toBe(true);
    expect(sameEeInDocument(t, '94% ee')).toBe(false);
  });
  it('keeps its decimals and its limit', () => {
    expect(eeValue('− 94.5% ee')).toEqual(['', -94.5, false]);
    expect(eeValue('− 94,5% ee')).toEqual(['', -94.5, false]);
    expect(eeValue('> − 94% ee')).toEqual(['>', -94, false]);
    expect(eeValue('ee = <− 94%')).toEqual(['<', -94, false]);
  });
  it('is so where the minus has no space but the ee has no % sign or is named "e.e."', () => {
    for (const t of ['ee = −94', 'ee: −94', 'e.e. = −94%', 'enantiomeric excess = −94%']) expect(value(t), t).toBe(-94);
    for (const t of ['ee = 94', 'e.e. = 94%', 'enantiomeric excess = 94%']) expect(value(t), t).toBe(94);
  });
  it('is so in the manuscript\'s text, labels and tables', () => {
    for (const t of ['gave 3a in − 94% ee', '92% yield, 10:1 dr, − 94% ee', '92% (− 94% ee)', 'ee = − 94%', 'an enantiomeric excess of − 94%']) expect(parseValues(t).ee, t).toBe('−94');
    expect(parseValues('ee = − 94%').yield).toBeUndefined();
    expect(annotateText('3a, 92%, − 94% ee')).toMatchObject({ ids: ['3a'], yield: '92', ee: '−94' });
    expect(sentenceRecords('Ketone 3a was obtained in 92% yield and − 94% ee.')[0]).toMatchObject({ ids: ['3a'], yield: '92', ee: '−94' });
    expect(rowFields({ 'ee (%)': '− 94' }).ee).toBe('−94');
  });
});

describe('a dash that is no minus', () => {
  it.each(['92 – 94% ee', '92% – 94% ee', '3a – 94% ee', '10:1 dr – 94% ee', 'ee – 94%', 'ee - 94%', '94% ee – 10:1 dr', 'ee = 94 – 96%', '3a\n- 94% ee', '- 92% yield\n- 94% ee', '- 94% ee\n- 92% yield'])('leaves the ee as it is: %s', (t) => {
    expect(value(t)).toBe(94);
  });
  it('and an empty value has no ee', () => {
    for (const t of ['', '−', '− ', '– % ee', 'ee = −']) expect(eeValue(t), t).toBeNull();
  });
});

it('reads a long text of many of them in step with its length', () => {
  const start = performance.now();
  expect(parseValues('− 94% ee, '.repeat(5000)).ee).toBe('−94');
  expect(value(`${'= − '.repeat(20000)}94`)).toBe(-94);
  expect(performance.now() - start).toBeLessThan(5000);
});
