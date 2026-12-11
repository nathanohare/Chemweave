// @vitest-environment jsdom
//
// RTF sections (batch #991): each section's start, page numbers and its own headers and footers
// saved and opened again (RTF 1.9.1, Section Formatting Properties: \sect, \sectd, \sbknone,
// \pgnrestart, \pgnstarts, \pgnlcrm, \titlepg; Headers and Footers: \header, \footer and their
// first page's, \headerf and \footerf), and tracked changes kept as RTF's revisions.

import { describe, it, expect } from 'vitest';
import { defaultHeaderFooter, newDocument, paraFromStyle, runStyleOf, type DocText, type HeaderFooter } from '../src/document/document';
import { readRtf, writeRtf } from '../src/io/rtf';
import { sectionsOf } from '../src/document/sections';
import * as rt from '../src/richtext';

const text = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');

function sectioned(): DocText {
  const d = newDocument();
  const N = runStyleOf(d.styles.Normal);
  const own: HeaderFooter = { ...defaultHeaderFooter(), header: ['Part two', '', ''], numbers: 'footer-right' };
  return {
    ...d,
    hf: { ...defaultHeaderFooter(), header: ['Part one', '', ''], numbers: 'footer-center' },
    runs: [{ ...N, text: 'One\nTwo\nThree\nFour' }],
    paras: [
      paraFromStyle(d.styles.Normal, {}),
      paraFromStyle(d.styles.Normal, { section: { kind: 'nextPage', hf: own, restart: 1, format: 'lowerRoman' } }),
      paraFromStyle(d.styles.Normal, {}),
      paraFromStyle(d.styles.Normal, { section: { kind: 'continuous', titlePg: false } }),
    ],
  };
}

describe('RTF sections', () => {
  it('writes each later section with \\sect, its settings and its own headers and footers', async () => {
    const s = text(await writeRtf(sectioned()));
    // the paragraph before a section ends at \sect (no empty paragraph of its own)
    expect(s).toMatch(/One\}?\\sect\n\\sectd\\sbkpage/);
    expect(s).toContain('\\pgnrestart\\pgnstarts1\\pgnlcrm');
    expect(s).toMatch(/\{\\header [^]*Part two/);
    expect(s).toMatch(/Three\}?\\sect\n\\sectd\\sbknone/);
  });

  it('opens them again as the same sections: how each starts, its page numbers and its headers and footers', async () => {
    const { doc } = readRtf(await writeRtf(sectioned()));
    expect(rt.plainText(doc.runs)).toBe('One\nTwo\nThree\nFour');
    expect(doc.hf.header).toEqual(['Part one', '', '']);
    expect(doc.hf.numbers).toBe('footer-center');
    expect(doc.paras[1].section).toMatchObject({ kind: 'nextPage', restart: 1, format: 'lowerRoman', hf: { header: ['Part two', '', ''], numbers: 'footer-right' } });
    // a section with none of its own takes the one before's (Link to Previous)
    expect(doc.paras[3].section).toMatchObject({ kind: 'continuous' });
    expect(doc.paras[3].section?.hf).toBeUndefined();
    const secs = sectionsOf(doc);
    expect(secs.map((x) => x.hf.header[0])).toEqual(['Part one', 'Part two', 'Part two']);
  });

  it('reads a later section\'s footer alone, with the header before it, and its own paper', () => {
    const src = String.raw`{\rtf1\ansi\deff0{\fonttbl{\f0 Times New Roman;}}\paperw12240\paperh15840\sectd{\header \pard Head\par}\pard One\sect\sectd\pgwsxn15840\pghsxn12240\lndscpsxn{\footer \pard Foot\par}\pard Two\par}`;
    const { doc } = readRtf(new TextEncoder().encode(src));
    const s = doc.paras[1].section;
    expect(s?.page).toMatchObject({ w: 792, h: 612 });
    expect(s?.hf?.header).toEqual(['Head', '', '']);
    expect(s?.hf?.footer).toEqual(['Foot', '', '']);
  });
});

describe('RTF section paper', () => {
  // RTF 1.9.1, Section Formatting Properties: \sectd puts a section's settings back to the
  // document's (its paper \paperw and \paperh); \pgwsxn and \pghsxn are a section's own
  const LETTER = { w: 612, h: 792 }, LANDSCAPE = { w: 792, h: 612 };
  function threeSections(): DocText {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    return {
      ...d, page: { ...d.page, ...LETTER },
      runs: [{ ...N, text: 'One\nTwo\nThree' }],
      paras: [
        paraFromStyle(d.styles.Normal, {}),
        paraFromStyle(d.styles.Normal, { section: { kind: 'nextPage', page: { ...d.page, ...LANDSCAPE } } }),
        paraFromStyle(d.styles.Normal, { section: { kind: 'nextPage' } }),
      ],
    };
  }

  it("writes each later section's paper, also one that takes the section before's", async () => {
    const s = text(await writeRtf(threeSections()));
    const starts = s.split('\\sect\n').slice(1);
    expect(starts).toHaveLength(2);
    for (const x of starts) expect(x).toMatch(/^\\sectd[^\n]*\\pgwsxn15840\\pghsxn12240/);
    const back = sectionsOf(readRtf(new TextEncoder().encode(s)).doc);
    expect(back.map((x) => x.page.w)).toEqual([612, 792, 792]);
  });

  it('reads a later section after \\sectd without its own paper on the document\'s paper', () => {
    const src = String.raw`{\rtf1\ansi\deff0{\fonttbl{\f0 Times New Roman;}}\paperw12240\paperh15840\sectd\pard One\sect\sectd\pgwsxn15840\pghsxn12240\lndscpsxn\pard Two\sect\sectd\pard Three\par}`;
    const { doc } = readRtf(new TextEncoder().encode(src));
    expect(sectionsOf(doc).map((x) => [x.page.w, x.page.h])).toEqual([[612, 792], [792, 612], [612, 792]]);
  });

  it('reads a later section without \\sectd on the section before\'s paper', () => {
    const src = String.raw`{\rtf1\ansi\deff0{\fonttbl{\f0 Times New Roman;}}\paperw12240\paperh15840\sectd\pard One\sect\sectd\pgwsxn15840\pghsxn12240\pard Two\sect\pard Three\par}`;
    const { doc } = readRtf(new TextEncoder().encode(src));
    expect(sectionsOf(doc).map((x) => x.page.w)).toEqual([612, 792, 792]);
  });

  it('opens sections on the document\'s paper without paper of their own', async () => {
    const { doc } = readRtf(await writeRtf(sectioned()));
    expect(doc.paras[1].section?.page).toBeUndefined();
    expect(doc.paras[3].section?.page).toBeUndefined();
  });
});

describe('RTF tracked changes', () => {
  // RTF 1.9.1, Revision Marks: \deleted and \revised text, \revauthdelN and \revauthN its author's
  // place in the revision table (\*\revtbl)
  it('saves inserted and deleted text as revisions, and opens them as tracked changes', async () => {
    const d = newDocument();
    const N = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: [{ ...N, text: 'Stir ' }, { ...N, text: 'for 2 h', rev: 'del|Researcher|2026-01-01T10:00:00Z' }, { ...N, text: 'overnight', rev: 'ins|Researcher|2026-01-01T10:01:00Z' }], paras: [paraFromStyle(d.styles.Normal, {})] };
    const bytes = await writeRtf(t);
    expect(text(bytes)).toContain('{\\*\\revtbl {Unknown;}{Researcher;}}');
    const back = readRtf(bytes).doc.runs.filter((r) => r.rev).map((r) => [r.text, r.rev?.split('|')[0], r.rev?.split('|')[1]]);
    expect(back).toEqual([['for 2 h', 'del', 'Researcher'], ['overnight', 'ins', 'Researcher']]);
  });
});
