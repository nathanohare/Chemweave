// The spelling check on words of chemistry papers, with the word lists the app ships.
// (no source needed: no chemistry values, only spelling)
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Speller } from '../src/text/spelling';

const list = (name: string) => readFileSync(`public/dict/${name}.txt`, 'utf8');
const speller = new Speller({ english: list('english'), chemistry: list('chemistry'), lab: `${list('lab-words')}\n${list('name-reactions')}` });
const marked = (text: string) => speller.misspelled(text).map(([a, b]) => text.slice(a, b));

describe('the spelling check on a chemistry paper', () => {
  it('knows the words for reactions, catalysts, drugs and equipment', () => {
    expect(marked(`The flask was backfilled with argon (3×), and its Teflon tap was closed. Hydroxylation, aromatization, iodination and
      deacetylation were tried. The palladacycle underwent protodemetalation. Dearomative borylation gave the product as a single
      atropisomer (20:1 dr, 15:1 rr). Naproxen, imatinib, methotrexate and ciprofloxacin were hydroxylated. A Hammett plot and Erlenmeyer
      flasks are shown. Electrocatalysis on a perovskite; epoxidized, hydrosilylated, dearomatized and dearomatised rings; vanadyl salts.`)).toEqual([]);
  });
  it('still marks them when they are misspelled', () => {
    const wrong = ['hydroxilation', 'aromatizaton', 'iodonation', 'naproxin', 'paladacycle', 'backfiled', 'methotrexat', 'ruthenocine'];
    expect(marked(wrong.join(', '))).toEqual(wrong);
    expect(speller.suggestions('hydroxilation')).toContain('hydroxylation');
  });
  it('has each word once, in plain lines, in our own list', () => {
    const own = list('name-reactions').split('\n').filter((l) => l && !l.startsWith('#'));
    expect(own.filter((w) => !/^[\p{Ll}'-]+$/u.test(w))).toEqual([]);
    expect(own.length - new Set(own).size).toBe(0);
  });
});
