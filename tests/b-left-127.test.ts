// @vitest-environment jsdom
//
// A line of very many marked PubMed ids, read in a time that grows with its length alone; and strikethrough in pasted text.
// no source needed: numbers made up for the test

import { expect, it } from 'vitest';
import { parsePmids } from '../src/library/online';
import { htmlToRich } from '../src/text/html';

it('a line of many "PMID:" marks with list numbers is read at once', () => {
  expect(parsePmids('PMID: 1) 31234567 PMID: 1) 31234568')).toEqual(['31234567', '31234568']);
  expect(parsePmids('(PMID: 31234567) PMIDs 31234568 and 31234569')).toEqual(['31234567', '31234568', '31234569']);
  // (the numbers of a list say which are its own, as long as the marks near this one show them)
  expect(parsePmids('PMID: 2) 31234567 PMID: 3) 31234568')).toContain('31234567');
  const line = Array.from({ length: 20_000 }, (_, i) => `PMID: 1) ${31234567 + i}`).join(' '), start = performance.now();
  expect(parsePmids(line).length).toBe(20_000);
  expect(performance.now() - start).toBeLessThan(1500);
});

it('pasted text keeps its strikethrough', () => {
  // (HTML Living Standard, 15.3.4: s, strike and del have a line through them)
  const got = htmlToRich('<p>a<s>b</s><del>c</del><span style="text-decoration: line-through underline">d</span><s><span style="text-decoration: none">e</span><span style="text-decoration: underline">f</span></s></p>')!.runs;
  // (CSS Text Decoration 3 §2: a line goes through what is inside it, whatever that says itself)
  expect(got.map((r) => [r.text, !!r.strike, !!r.underline])).toEqual([['a', false, false], ['bc', true, false], ['d', true, true], ['e', true, false], ['f', true, true]]);
});
