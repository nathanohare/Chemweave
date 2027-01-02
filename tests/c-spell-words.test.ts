// The spelling check on words of chemistry papers, with the word lists the app ships.
// (no source needed: no chemistry values, only spelling)
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadSpeller, type Speller } from '../src/text/spelling';

const read = (name: string) => readFileSync(`public/dict/${name}`, 'utf8');
let speller: Speller;
beforeAll(async () => {
  vi.stubGlobal('fetch', async (url: unknown) => new Response(read(String(url).split('/').pop()!)));
  speller = await loadSpeller();
});
afterAll(() => vi.unstubAllGlobals());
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
  it('offers an everyday word before a surname that is one letter away', () => {
    expect(['taht', 'curtian', 'toda', 'ruosh'].map((w) => speller.suggestions(w)[0])).toEqual(['that', 'curtain', 'today', 'rush']);
    expect(marked('glorius')).toEqual(['glorius']);
  });
});
