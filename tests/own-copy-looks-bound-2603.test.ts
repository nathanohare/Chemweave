// @vitest-environment jsdom
//
// The paragraph looks of an own copy in HTML are read only for the paragraphs the text has, so a very long
// list of them isn't expanded first.
import { describe, expect, it } from 'vitest';
import { htmlToRich } from '../src/text/html';

describe('an own copy with far more looks than paragraphs', () => {
  it('reads the ones for its paragraphs and ignores the rest', () => {
    const own = JSON.stringify({ runs: [{ text: 'Aspirin' }], paras: [{}], looks: [{ bold: true }, ...new Array(300_000).fill({})] }).replace(/"/g, '&quot;');
    const got = htmlToRich(`<div data-chem-illustrator-text="${own}">Aspirin</div>`, { keepFonts: true });
    expect(got!.runs.map((r) => [r.text, r.bold])).toEqual([['Aspirin', true]]);
  });
});
