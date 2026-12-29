// An ee below 0 (the other enantiomer in excess) whose minus sign is typed with a space after it. The values are
// placeholders: only their signs are tested.
import { describe, expect, it } from 'vitest';
import { eeValue, sameEe } from '../src/si/ms-check';
import { sameEe as sameEeInDocument } from '../src/si/manuscript';
import { annotateText, parseValues, rowFields, sentenceRecords } from '../src/si/ms-parse';
import { newCompound, parseData } from '../src/si/si-import';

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

describe('a true minus (U+2212) with a space after it', () => {
  it.each(['3a\n92% yield\n− 94% ee', '3a\n− 94% ee', '92%\n− 94% ee', '92% yield;\n− 94% ee', '92%\r\n− 94% ee', '- 92% yield\n− 94% ee', '3a\n92% yield\n- 94% ee', '3a\n– 94% ee'])('is one on a line of its own: %j', (t) => {
    expect(value(t)).toBe(-94);
    expect(annotateText(t).ee).toBe('−94');
  });
  it.each(['ee − 94%', 'ee − 94', 'ee −94', '(ee − 94%)', '(ee − 94)', 'dr 10:1, ee − 94%', 'dr 10:1, ee − 94', 'conv. 92%, ee − 94%', 'enantiomeric excess − 94%', 'e.e. − 94%', 'EE − 94%'])('is one after "ee" with no "=": %s', (t) => {
    expect(value(t)).toBe(-94);
  });
  it('keeps a limit before it, and is never a yield', () => {
    for (const t of ['ee < − 94%', 'ee < − 94']) expect(eeValue(t), t).toEqual(['<', -94, false]);
    expect(parseValues('ee − 94%')).toEqual({ ee: '−94' });
    expect(annotateText('3a, 92%, ee − 94%')).toMatchObject({ ids: ['3a'], yield: '92', ee: '−94' });
    expect(sentenceRecords('Ketone 3a was obtained in 92% yield (ee − 94%).')[0]).toMatchObject({ ids: ['3a'], yield: '92', ee: '−94' });
  });
  it('leaves other values as they are', () => {
    for (const t of ['92 − 94% ee', '92% − 94% ee', '10:1 dr − 94% ee', 'ee = 94 − 96%']) expect(value(t), t).toBe(94);
    expect(parseValues('94% ee − 92% yield')).toEqual({ ee: '94', yield: '92' });
    for (const dash of ['−', '–']) expect(parseValues(`yield and ee ${dash} 92% yield, 94% ee`), dash).toEqual({ ee: '94', yield: '92' });
    expect(parseValues('0 − 25 °C').temperature).toBe('25 °C');
  });
});

describe('a dash that is no minus', () => {
  it.each(['92 – 94% ee', '92% – 94% ee', '3a – 94% ee', '10:1 dr – 94% ee', 'ee – 94%', 'ee - 94%', '94% ee – 10:1 dr', 'ee = 94 – 96%', '- 92% yield\n- 94% ee', '- 94% ee\n- 92% yield'])('leaves the ee as it is: %s', (t) => {
    expect(value(t)).toBe(94);
  });
  it('but after "ee" its number is the ee\'s, no yield', () => {
    for (const t of ['ee – 94%', 'ee - 94%']) expect(parseValues(t), t).toEqual({ ee: '94' });
    expect(value('conv. 92%, ee – 94%')).toBe(94);
  });
  it('and an empty value has no ee', () => {
    for (const t of ['', '−', '− ', '– % ee', 'ee = −']) expect(eeValue(t), t).toBeNull();
  });
});

it('reads a long text of many of them in step with its length', () => {
  const start = performance.now();
  expect(parseValues('− 94% ee, '.repeat(5000)).ee).toBe('−94');
  expect(value(`${'= − '.repeat(20000)}94`)).toBe(-94);
  expect(value('3a\n− 94% ee\n'.repeat(5000))).toBe(-94);
  expect(value('- 94% ee\n'.repeat(5000))).toBe(94);
  expect(value(`${'3a\n'.repeat(20000)}- 94% ee`)).toBe(-94);
  expect(parseValues(`${'ee '.repeat(20000)}ee${' '.repeat(50000)}94`).ee).toBeUndefined();
  expect(performance.now() - start).toBeLessThan(5000);
});

describe('an ee’s minus and "e.e." wherever an ee is read', () => {
  const imported = (line: string) => { const c = newCompound('1a', 'Example'); parseData(line, c); return c.values.ee?.value; };
  it('are kept by Import SI', () => {
    for (const t of ['−94% ee', '-94% ee', 'White solid, −94% ee', '92% yield, − 94% ee', '10:1 dr, −94% ee', 'ee = −94%', 'ee = - 94%', 'e.e. = −94%', '−94% e.e.']) expect(imported(`${t}.`), t).toBe('−94% ee');
    for (const t of ['94% ee', '94% e.e.', 'e.e. = 94%', '10:1 dr - 94% ee', '92% - 94% ee', '90–94% ee']) expect(imported(`${t}.`), t).toBe('94% ee');
    expect(imported('>−94% ee.')).toBe('>−94% ee');
  });
  it('are kept in a cell of a table, where a spaced hyphen after "ee" is a dash as in a text', () => {
    for (const t of ['−94', '-94%', 'ee = −94%', '(−94% ee)', '10:1 dr, −94% ee', 'e.e. = −94%']) expect(rowFields({ ee: t }).ee, t).toBe('−94');
    for (const t of ['ee - 94%', 'ee – 94%', '94% e.e.']) expect(rowFields({ ee: t }).ee, t).toBe('94');
  });
  it('are an ee in a text, never a yield', () => {
    expect(parseValues('gave 3a, e.e. = 94%')).toEqual({ ee: '94' });
    expect(parseValues('92%; - 94% ee').ee).toBe('94');
  });
});

it('two ee values of opposite signs are not one', () => {
  for (const [t, ee] of [['ee = 94% (major), ee = −80% (minor)', '94% ee'], ['ee = −94% (major), ee = 80% (minor)', '−94% ee'], ['94% ee (major), −94% ee (minor)', '94% ee']]) {
    const c = newCompound('1a', 'Example');
    parseData(`${t}.`, c);
    expect(c.values.ee?.value, t).toBe(ee);
    expect(c.unrecognised.join(' '), t).toContain(t);
  }
  const one = newCompound('1a', 'Example');
  parseData('ee = −94%, er 3:97.', one);
  expect(one.unrecognised).toEqual([]);
  expect(rowFields({ ee: 'ee = <−94%' }).ee).toBe('<−94');
});
