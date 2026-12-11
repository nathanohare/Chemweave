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

  it('reads the first section\'s own paper after its \\sectd, and a later \\sectd puts the document\'s back', () => {
    const src = String.raw`{\rtf1\ansi\deff0{\fonttbl{\f0 Times New Roman;}}\paperw12240\paperh15840\sectd\pgwsxn15840\pghsxn12240\lndscpsxn\pard One\sect\sectd\pard Two\par}`;
    const { doc } = readRtf(new TextEncoder().encode(src));
    expect(sectionsOf(doc).map((x) => [x.page.w, x.page.h])).toEqual([[792, 612], [612, 792]]);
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

describe('RTF later sections: their own headers and footers kept as they are', () => {
  // RTF 1.9.1, Headers and Footers: a section's \header group is its own; a section without one
  // takes the section before's. A 1 x 1 PNG (PNG 1.2: signature, IHDR, IDAT, IEND), made for the test.
  const PNG = '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c49444154789c63f8cfc0000003010100c9fe92ef0000000049454e44ae426082';

  it('keeps a picture used only in a later section\'s header', () => {
    const src = `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Times New Roman;}}\\sectd{\\header \\pard Head\\par}\\pard One\\sect\\sectd{\\header \\pard {\\b Logo }{\\pict\\pngblip\\picw1\\pich1\\picwgoal720\\pichgoal720 ${PNG}}\\par}\\pard Two\\par}`;
    const { doc } = readRtf(new TextEncoder().encode(src));
    const body = doc.paras[1].section?.hf?.bodies?.header;
    expect(body).toBeTruthy();
    const ids = body!.runs.filter((r) => r.obj !== undefined).map((r) => r.obj!);
    expect(ids.length).toBe(1);
    expect(doc.objects[ids[0]]?.kind).toBe('picture');
  });

  it('keeps a later section\'s blank header blank, not the section before\'s', async () => {
    const d = sectioned();
    const blank: HeaderFooter = { ...defaultHeaderFooter(), numbers: 'footer-right' };
    d.paras[1] = { ...d.paras[1], section: { kind: 'nextPage', hf: blank } };
    const { doc } = readRtf(await writeRtf(d));
    expect(sectionsOf(doc).map((x) => x.hf.header[0])).toEqual(['Part one', '', '']);
  });
});

describe('RTF Different First Page with a blank first page', () => {
  // RTF 1.9.1, Headers and Footers: \titlepg with \headerf and \footerf, here empty, is a first page
  // without a header or footer while the others have theirs.
  it('keeps it when saved and opened', async () => {
    const d = newDocument();
    const doc: DocText = {
      ...d, runs: [{ ...runStyleOf(d.styles.Normal), text: 'Body text' }], paras: [paraFromStyle(d.styles.Normal, {})],
      hf: { ...d.hf, header: ['Example Lab', '', ''], firstPage: true, first: { header: ['', '', ''], footer: ['', '', ''] } },
    };
    const back = readRtf(await writeRtf(doc)).doc.hf;
    expect(back.header).toEqual(['Example Lab', '', '']);
    expect(back.firstPage).toBe(true);
    expect(back.first?.header).toEqual(['', '', '']);
  });
});

describe('RTF later sections: odd and even pages, and page number formats', () => {
  // RTF 1.9.1: \facingp (Different Odd & Even Pages) is a document property, with \headerl and
  // \headerr for even and odd pages; a PAGE field's \* roman switch writes the number as i, ii, iii.
  const N = () => runStyleOf(newDocument().styles.Normal);
  it('keeps Different Odd & Even Pages set only in a later section', async () => {
    const d = newDocument();
    const own: HeaderFooter = { ...defaultHeaderFooter(), header: ['Odd', '', ''], oddEven: true, even: { header: ['Even', '', ''], footer: ['', '', ''] } };
    const doc: DocText = {
      ...d, hf: { ...defaultHeaderFooter(), header: ['Part one', '', ''] }, runs: [{ ...N(), text: 'One\nTwo' }],
      paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, { section: { kind: 'nextPage', hf: own } })],
    };
    const back = readRtf(await writeRtf(doc)).doc;
    expect(back.hf.header).toEqual(['Part one', '', '']);
    expect(back.paras[1].section?.hf).toMatchObject({ header: ['Odd', '', ''], oddEven: true, even: { header: ['Even', '', ''] } });
  });

  it('writes a later section\'s page numbers in its own format, not the first section\'s', async () => {
    const d = newDocument();
    const own: HeaderFooter = { ...defaultHeaderFooter(), numbers: 'footer-right' };
    const doc: DocText = {
      ...d, numFormat: 'lowerRoman', hf: { ...defaultHeaderFooter(), numbers: 'footer-center' }, runs: [{ ...N(), text: 'One\nTwo' }],
      paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, { section: { kind: 'nextPage', hf: own, restart: 1 } })],
    };
    const back = readRtf(await writeRtf(doc)).doc;
    expect(back.numFormat).toBe('lowerRoman');
    expect(back.paras[1].section?.format ?? 'decimal').toBe('decimal');
  });

  it('writes the first section\'s PAGE fields in its own format, not the last section\'s', async () => {
    const d = newDocument();
    const own: HeaderFooter = { ...defaultHeaderFooter(), numbers: 'footer-right' };
    const doc: DocText = {
      ...d, hf: { ...defaultHeaderFooter(), numbers: 'footer-center' }, runs: [{ ...N(), text: 'One\nTwo' }],
      paras: [paraFromStyle(d.styles.Normal, {}), paraFromStyle(d.styles.Normal, { section: { kind: 'nextPage', hf: own, restart: 1, format: 'upperRoman' } })],
    };
    const rtf = text(await writeRtf(doc));
    // the first section's footer comes before the later section's start (\pgwsxn, its paper); 1, 2, 3 has no switch
    const first = rtf.slice(0, rtf.indexOf('\\pgwsxn'));
    expect(first).toContain('PAGE');
    expect(first).not.toContain('ROMAN');
    expect(rtf.slice(rtf.indexOf('\\pgwsxn'))).toContain('ROMAN');
  });
});
