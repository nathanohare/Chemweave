// What the stricter checks of batch 1546 (tests/redos-lint.test.ts, tests/reader-budget-lint.test.ts)
// found in the readers: patterns whose time grew with the square of a long run of one character,
// and a font table that could name the same characters thousands of times. The long texts here took
// from seconds to minutes before; each limit is far above what they take now.
import { describe, expect, it } from 'vitest';
import { querySmarts } from '../src/chem/props';
import { splitCharge } from '../src/chem/species';
import { laneSplit } from '../src/design/diagrams';
import { splitSmilesList } from '../src/io/batch-convert';
import { readableStart } from '../src/io/cdxml';
import { TrueType } from '../src/io/pdf-fonts';
import { pubmedAuthor } from '../src/library/online';
import { countOn } from '../src/sheet/workbook';
import { typedFormulaRuns } from '../src/si/blocks';
import { splitKey } from '../src/si/chem';
import { adductText } from '../src/si/si-import';
import { formulaWithCharge } from '../src/sheet/isotopes';

const LONG = 100_000;
const digits = '1'.repeat(LONG), spaces = ' '.repeat(LONG);

/** The milliseconds a call takes (what it throws is no matter here). */
function ms(fn: () => unknown): number {
  const t = performance.now();
  try { fn(); } catch { /* a text this long may be refused */ }
  return performance.now() - t;
}

describe('a damaged CDXML file', () => {
  it('that breaks off in a very long run of letters is read up to it, without a freeze', () => {
    const sound = '<CDXML><page id="1">';
    let got: string | null = null;
    expect(ms(() => { got = readableStart(`${sound}<${'a'.repeat(LONG)}`); })).toBeLessThan(2000);
    expect(got).toBe(`${sound}</page></CDXML>`);
  });

  it('keeps its tags whole: closed ones, ones with a / or > in a value, and ones with no space before the /', () => {
    expect(readableStart('<CDXML a="x>y"><page/><fragment id="1"\n><n p="1/2" /><b')).toBe('<CDXML a="x>y"><page/><fragment id="1"\n><n p="1/2" /></fragment></CDXML>');
  });
});

describe('a list of SMILES', () => {
  it('takes a name with a line separator character in it', () => {
    expect(splitSmilesList('CCO ethyl\u2028alcohol\nC1CC1 |(0,0,;1,1,;2,0,)| ring\nO')).toEqual([
      { smiles: 'CCO', name: 'ethyl\u2028alcohol' },
      { smiles: 'C1CC1 |(0,0,;1,1,;2,0,)|', name: 'ring' },
      { smiles: 'O', name: '' },
    ]);
  });
});

describe('a font whose character table names the same characters again and again', () => {
  /** A TrueType file with only the tables read, and the character table given. */
  function font(cmap: number[]): Uint8Array {
    const tables: [string, number[]][] = [['head', new Array(54).fill(0)], ['hhea', new Array(36).fill(0)], ['hmtx', [0, 0, 0, 0]], ['maxp', new Array(32).fill(0)], ['cmap', cmap]];
    const out = [0, 1, 0, 0, 0, tables.length, 0, 0, 0, 0, 0, 0];
    let at = 12 + 16 * tables.length;
    for (const [tag, b] of tables) { out.push(...[...tag].map((c) => c.charCodeAt(0)), 0, 0, 0, 0, ...u32(at), ...u32(b.length)); at += b.length; }
    const bytes = new Uint8Array(at);
    bytes.set(out);
    at = out.length;
    for (const [, b] of tables) { bytes.set(b, at); at += b.length; }
    return bytes;
  }
  const u16 = (n: number) => [(n >> 8) & 255, n & 255];
  const u32 = (n: number) => [...u16(n >>> 16), ...u16(n & 0xffff)];

  it('is read in the time of one with each named once', () => {
    // format 12: 5,000 groups, each U+0000 to U+FFFF
    const groups = 5000;
    const cmap = [...u16(0), ...u16(1), ...u16(3), ...u16(10), ...u32(12), ...u16(12), ...u16(0), ...u32(0), ...u32(0), ...u32(groups)];
    for (let i = 0; i < groups; i++) cmap.push(...u32(0), ...u32(0xffff), ...u32(1));
    let tt: TrueType | undefined;
    expect(ms(() => { tt = new TrueType(font(cmap)); })).toBeLessThan(4000);
    expect(tt!.glyph(65)).toBe(66);
  });
});

describe('texts with a very long run of one character', () => {
  it.each<[string, () => unknown]>([
    ['a cell counted on', () => countOn(`${digits}x`, 1)],
    ['a typed formula', () => typedFormulaRuns(`${digits}x`)],
    ['a species with its charge', () => splitCharge(`${'+'.repeat(LONG)}x`)],
    ['a formula with its charge', () => formulaWithCharge(`C${spaces}x`)],
    ['an imported adduct', () => adductText(`M+H${digits}!`)],
    ['an author’s name', () => pubmedAuthor(`Smith${spaces}x`)],
    ['a query', () => querySmarts(`[CH${digits}`)],
    ['a lane and its step', () => laneSplit(`a:${spaces}b${spaces}c`)],
  ])('%s takes no time to speak of', (_, fn) => {
    expect(ms(fn)).toBeLessThan(1500);
  });
});

describe('the same texts are read as before', () => {
  it('digits at the end', () => {
    expect(countOn('Run\n9', 1)).toBe('Run\n9');
    expect(splitKey('13C')).toEqual(['C', 13]);
    expect(splitKey('Cl')).toEqual(['Cl', 0]);
  });

  it('hydrogen counts left out of a query, an author’s initials, a lane, an adduct', () => {
    // no source needed: the text of a query with its hydrogen counts taken out, not a structure worked out
    expect(querySmarts('c1cc[nH]c1[C@@H](N)[NH3+][H][Hg]')).toBe('c1cc[n]c1[C@@](N)[N+][H][Hg]');
    expect(pubmedAuthor('van der Berg JA')).toBe('van der Berg, J. A.');
    expect(pubmedAuthor('Example Study Group')).toBe('Example Study Group');
    expect(laneSplit(' Lab :  weigh  it ')).toEqual({ lane: 'Lab', step: 'weigh  it' });
    expect(laneSplit('Lab:')).toEqual({ lane: 'Lab', step: '' });
    expect(laneSplit('3:1 ratio')).toBeNull();
    expect(adductText('M+H+')).toBe('[M+H]+');
    expect(adductText('M+NH4+')).toBe('[M+NH4]+');
  });
});
