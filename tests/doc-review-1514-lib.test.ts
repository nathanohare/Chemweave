// @vitest-environment jsdom
//
// My Library and references brought in from Zotero and PubMed, Format Painter's look of text, typed
// web addresses, merged table cells, New Comment in the Insert menu, and Copy as SVG of a cropped or
// turned picture in a document. The people, papers and ids are made up.
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyRefList, emptyLibrary, mergeLibraries, toLibRef, type LibraryData } from '../src/library/library';
import { applyZotero, fromPubmed, fromZotero, parsePmids, pubmedAuthor, type ZoteroLink } from '../src/library/online';
import { blankRef, cleanRef, formatReference, parseBibtex, parseRis, shortLabel, type Reference } from '../src/document/references';
import { cslFromRef, endNoteRecord, fromEndNote, refFromCsl } from '../src/document/live-cites';
import { paintRuns, runLook } from '../src/format-painter';
import { clearFormatting } from '../src/richtext';
import { typedLink, typedLinkLength } from '../src/links';
import { emptyTable, mergeDown, mergeRight } from '../src/table';
import { INSERT_MENU, type CommandDef } from '../src/commands/registry';
import { documentPictureSvgToShare } from '../src/io/clipboard';
import { rgbaToPng } from '../src/render/emf-read';
import { dataUrl, fromDataUrl, imageSize } from '../src/render/images';
import type { ParaStyle, TableData, TextRun } from '../src/model';

/** Four pixels in a row: red, green, blue, white. */
const px4 = vi.hoisted(() => [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]);
// (jsdom decodes no pictures: the one these tests cut is given its pixels)
vi.mock('../src/render/images', async (orig) => ({ ...(await orig<object>()), imagePixels: async () => ({ w: 4, h: 1, rgba: new Uint8ClampedArray(px4) }) }));

const ref = (id: string, title: string, over: Partial<Reference> = {}): Reference => ({ ...blankRef('article', id), title, authors: ['Doe, Jane'], year: '2020', ...over });
const libraryOf = (...refs: Reference[]): LibraryData => ({ ...emptyLibrary(), references: refs.map((r) => toLibRef(r, [], 1000)) });
const LINK: ZoteroLink = { library: 'users/1', key: 'k', version: 0 };
const item = (key: string, data: object, version = 1) => ({ key, version, data: { itemType: 'journalArticle', title: `Paper ${key}`, creators: [], ...data } });
const NONE = new Map<string, string>();
/** Math.random giving these numbers in turn, then the real ones. */
function randoms(...xs: number[]) {
  const real = Math.random;
  return vi.spyOn(Math, 'random').mockImplementation(() => (xs.length ? xs.shift()! : real()));
}
const textOf = (r: Reference) => formatReference(r).map((p) => p.text).join('');

describe('My Library: Reset to Automatic', () => {
  it('takes the custom bibliography text off a reference and keeps its tags and PDF', () => {
    const lib = libraryOf(ref('r-1', 'One', { typed: 'Doe, J. My own words.' }));
    Object.assign(lib.references[0], { tags: ['read'], pdf: 'r-1.pdf' });
    const out = applyRefList(lib, [ref('r-1', 'One')], 2000);
    expect(out.references[0].typed).toBeUndefined();
    expect(textOf(out.references[0])).not.toContain('My own words');
    expect(out.references[0]).toMatchObject({ tags: ['read'], pdf: 'r-1.pdf', modified: 2000 });
  });
});

describe('Zotero sync and the note typed here', () => {
  it('keeps the note of a reference that came from Zotero', () => {
    const first = applyZotero(emptyLibrary(), { collections: [], items: [item('A', {})] }, LINK, 1000).lib;
    first.references[0].note = 'See also the Supporting Information.';
    const again = applyZotero(first, { collections: [], items: [item('A', { title: 'Corrected' }, 2)] }, LINK, 2000).lib;
    expect(again.references[0]).toMatchObject({ title: 'Corrected', note: 'See also the Supporting Information.' });
  });
  it('keeps the note of a reference that has the same DOI as the Zotero item', () => {
    const lib = libraryOf(ref('r-1', 'One', { doi: '10.1000/one', note: 'Mine' }));
    const out = applyZotero(lib, { collections: [], items: [item('A', { DOI: '10.1000/one' })] }, LINK, 2000).lib;
    expect(out.references).toHaveLength(1);
    expect(out.references[0].note).toBe('Mine');
  });
});

describe('ids of new library references', () => {
  it('a Zotero sync never gives two references one id', () => {
    // (0.25 twice, then again for the third: the same id each time it is made)
    const spy = randoms(...Array(12).fill(0.25));
    const out = applyZotero(emptyLibrary(), { collections: [], items: ['A', 'B', 'C'].map((k) => item(k, {})) }, LINK, 2000).lib;
    spy.mockRestore();
    expect(new Set(out.references.map((r) => r.id)).size).toBe(3);
    expect(mergeLibraries(out, emptyLibrary()).references).toHaveLength(3);
  });
  it('nor one that a reference already in the library has', () => {
    const lib = libraryOf(ref('r-400000', 'Here first'));
    const spy = randoms(...Array(4).fill(0.25));
    const out = applyZotero(lib, { collections: [], items: [item('A', {})] }, LINK, 2000).lib;
    spy.mockRestore();
    expect(new Set(out.references.map((r) => r.id)).size).toBe(2);
    expect(out.references[0].title).toBe('Here first');
  });
  it('new references with one id from the References window each get their own', () => {
    const out = applyRefList(libraryOf(ref('r-1', 'One')), [ref('r-1', 'One'), ref('r-2', 'Two'), ref('r-2', 'Three')], 2000);
    expect(out.references.map((r) => r.title)).toEqual(['One', 'Two', 'Three']);
    expect(new Set(out.references.map((r) => r.id)).size).toBe(3);
    // (also one with the id of a reference that is in the list before it)
    const twice = applyRefList(libraryOf(ref('r-1', 'One')), [ref('r-1', 'One'), ref('r-1', 'Other')], 2000);
    expect(twice.references.map((r) => r.title)).toEqual(['One', 'Other']);
    expect(twice.references[0].id).toBe('r-1');
    expect(twice.references[1].id).not.toBe('r-1');
  });
});

describe('titles with tags', () => {
  it('from Zotero and PubMed are plain text', () => {
    expect(fromZotero(item('A', { title: 'Reduction of CO<sub>2</sub> <i>in situ</i>', publicationTitle: 'J. <i>Test</i> &amp; Example' }), NONE)).toMatchObject({ title: 'Reduction of CO2 in situ', journal: 'J. Test & Example' });
    expect(fromPubmed('1', { title: 'Reduction of CO&lt;sub&gt;2&lt;/sub&gt; &amp; <i>more</i>.', source: 'J Test' }).title).toBe('Reduction of CO2 & more');
  });
  it('from a reference manager\'s citation and a RIS file are plain text too', () => {
    const csl = { id: 'x', type: 'article-journal', title: '<span class="nocase">Ring</span> <sup>13</sup>C', 'container-title': 'J. <i>Test</i>' };
    expect(refFromCsl(csl)).toMatchObject({ title: 'Ring ¹³C', journal: 'J. Test' });
    expect(parseRis('TY  - JOUR\nTI  - CO<sub>2</sub>\nER  - ')[0].title).toBe('CO2');
    expect(parseBibtex('@article{a, title = {CO<sub>2</sub> <i>in situ</i>}, journal = {J. <i>Test</i>}}')[0]).toMatchObject({ title: 'CO2 in situ', journal: 'J. Test' });
  });
  it('from an EndNote citation are plain text, and its record goes back as it was, also from a file that kept the tags', () => {
    const record = '<record><rec-number>1</rec-number><ref-type name="Journal Article">17</ref-type><titles><title>CO&lt;sub&gt;2&lt;/sub&gt;</title><secondary-title>J. &lt;i&gt;Test&lt;/i&gt;</secondary-title></titles></record>';
    const got = fromEndNote(`<EndNote><Cite><RecNum>1</RecNum>${record}</Cite></EndNote>`)!.items[0].ref;
    expect(got).toMatchObject({ title: 'CO2', journal: 'J. Test' });
    expect(endNoteRecord(got)).toBe(got.live!.record);
    expect(endNoteRecord({ ...got, title: 'CO<sub>2</sub>', journal: 'J. <i>Test</i>' })).toBe(got.live!.record);
    expect(endNoteRecord({ ...got, title: 'Changed' })).toContain('<title>Changed</title>');
  });
  it('with other tags and with characters HTML names are plain text too', () => {
    const title = (t: string) => fromZotero(item('A', { title: t }), NONE).title;
    expect(title('H<inf>2</inf>O by <a href="https://example.org/">Doe</a>')).toBe('H2O by Doe');
    expect(title('<p>One</p><p>two <font color="red">red</font> <italic>it</italic></p>')).toBe('One two red it');
    expect(title('<math><msub><mi>x</mi><mn>2</mn></msub></math> rays')).toBe('x2 rays');
    expect(title('10&nbsp;&deg;C, 1&ndash;2&nbsp;&micro;m')).toBe('10 °C, 1–2 µm');
    expect(title('&alpha;-, &Delta;- and &sigma;-bonds; caf&eacute;, Bostr&ouml;m, &Aring;')).toBe('α-, Δ- and σ-bonds; café, Boström, Å');
    for (const t of ['a <a and b> c', 'the mean <a> of it', '&constructor; and &b;', 'R&D; more']) expect(title(t)).toBe(t);
  });
  it('keep signs that are not tags, and spaces', () => {
    const title = (t: string) => fromZotero(item('A', { title: t }), NONE).title;
    for (const t of ['Rings with n<5 and m>3', 'a <b and c> d', 'Yield < 5%', 'A & B', '&unknown; name']) expect(title(t)).toBe(t);
    expect(title('p &lt; 0.05')).toBe('p < 0.05');
    expect(title('one&#160;two<br/>three')).toBe('one two three');
    expect(title('')).toBe('');
  });
  it('go back to the reference manager as it had them, also from a file that kept the tags', () => {
    const csl = { id: 'x', type: 'article-journal', title: 'CO<sub>2</sub>', 'container-title': 'J. &amp; T.', 'container-title-short': 'J<i>T</i>' };
    const live = { app: 'zotero' as const, id: 'x', item: csl };
    expect(cslFromRef({ ...refFromCsl(csl, 'r-1'), live })).toEqual(csl);
    const old = cleanRef({ id: 'r-1', type: 'article', title: csl.title, journal: csl['container-title-short'], live });
    expect(cslFromRef(old)).toEqual(csl);
    expect(cslFromRef({ ...old, title: 'Changed' }).title).toBe('Changed');
  });
});

describe('a Zotero item\'s creators', () => {
  const authors = (...cs: [string, string][]) => fromZotero(item('A', { itemType: 'bookSection', creators: cs.map(([creatorType, lastName]) => ({ creatorType, lastName, firstName: 'X.' })) }), NONE).authors;
  it('a chapter is by its authors, not its editors', () => {
    expect(authors(['author', 'Doe'], ['editor', 'Roe'], ['editor', 'Poe'])).toEqual(['Doe, X.']);
    expect(authors(['editor', 'Roe'], ['inventor', 'Doe'], ['', 'Poe'])).toEqual(['Doe, X.', 'Poe, X.']);
  });
  it('a program, talk or film is by who made it, not by its other contributors', () => {
    for (const kind of ['programmer', 'presenter', 'director', 'artist', 'podcaster']) expect(authors(['contributor', 'Low'], [kind, 'Doe'])).toEqual(['Doe, X.']);
  });
  it('with no author, by its editors', () => {
    expect(authors(['editor', 'Roe'], ['contributor', 'Low'], ['editor', 'Poe'])).toEqual(['Roe, X.', 'Poe, X.']);
    expect(authors()).toEqual([]);
  });
});

describe('PubMed IDs in pasted records', () => {
  it('the next record\'s list number is not one', () => {
    expect(parsePmids('1. J Test. 2019;1:1. PMID: 31234567\n\n2. J Am Chem Soc. 2020;2:2. PMID: 31234568\r\n\r\n3. J Test.')).toEqual(['31234567', '31234568']);
    expect(parsePmids('PMID: 31234567 2. J Test. 2020')).toEqual(['31234567']);
    expect(parsePmids('PMID: 31234567,\n2. J Test. 2020')).toEqual(['31234567']);
    for (const next of [', 2. J Am Chem Soc', '; 2. J Test', ' 2.J Test', ' and 1024. J Test', '\n\n2.\nJ Test', '\n3 J Test']) expect(parsePmids(`PMID: 31234567${next}`)).toEqual(['31234567']);
    expect(parsePmids('PMIDs:\n1. 31234567\n2. 31234568')).toEqual(['31234567', '31234568']);
  });
  it('MEDLINE\'s mark is read, so its dates are not taken for ids', () => {
    expect(parsePmids('PMID- 31234567\nOWN - NLM\nDCOM- 20200101\n\nPMID- 31234568\nLR  - 20210101')).toEqual(['31234567', '31234568']);
  });
  it('a mark with no id after it gives none', () => {
    expect(parsePmids('the one with a PMID and 12 others')).toEqual([]);
    expect(parsePmids('PMID 12345678901')).toEqual([]);
  });
  it('a long text is read at once', () => {
    const start = performance.now();
    for (const s of [' ', '\n', ', ', 'and ', '31234567 ', '31234567\n', '2. ', 'PMID ', '.', ')']) for (const end of ['', 'x', '7']) for (const mark of ['PMID: 31234567\n31234567', '']) parsePmids(mark + s.repeat(100000) + end);
    expect(performance.now() - start).toBeLessThan(6000);
  });
  it('ids listed after a mark all count, on one line or several', () => {
    expect(parsePmids('PMIDs 31234567 31234568, 12; 13 and 14.')).toEqual(['31234567', '31234568', '12', '13', '14']);
    expect(parsePmids('PMIDs 31234567, 31234568. See also')).toEqual(['31234567', '31234568']);
    expect(parsePmids('PMIDs 31234567, 31234568, and 31234569')).toEqual(['31234567', '31234568', '31234569']);
    expect(parsePmids('PMIDs: 31234567\n31234568, 31234569.\n\n987654\t12345\nJ Test 1234567')).toEqual(['31234567', '31234568', '31234569', '987654', '12345']);
    expect(parsePmids('PMIDs: 31234567,\n31234568 and\n12')).toEqual(['31234567', '31234568', '12']);
    expect(parsePmids('PMID\r\n31234567\r\n31234568\r\n31234569\r\n')).toEqual(['31234567', '31234568', '31234569']);
  });
});

describe('where a Zotero item appeared', () => {
  it('a conference paper names its proceedings, and an entry its encyclopedia or dictionary', () => {
    const journal = (data: object) => fromZotero(item('A', data), NONE).journal;
    expect(journal({ itemType: 'conferencePaper', proceedingsTitle: 'Proceedings of the Example Meeting' })).toBe('Proceedings of the Example Meeting');
    expect(journal({ itemType: 'encyclopediaArticle', encyclopediaTitle: 'Example Encyclopedia' })).toBe('Example Encyclopedia');
    expect(journal({ itemType: 'dictionaryEntry', dictionaryTitle: 'Example Dictionary' })).toBe('Example Dictionary');
    expect(journal({ itemType: 'blogPost', blogTitle: 'Example Blog' })).toBe('Example Blog');
    expect(journal({ itemType: 'bookSection', bookTitle: 'Example Book', proceedingsTitle: 'Other' })).toBe('Example Book');
  });
});

describe('PubMed author names', () => {
  it('a suffix or an accented initial is read as such', () => {
    expect(pubmedAuthor('Smith JA Jr')).toBe('Smith, Jr., J. A.');
    expect(pubmedAuthor('Smith AB 3rd')).toBe('Smith, 3rd, A. B.');
    expect(pubmedAuthor('Smith JA II')).toBe('Smith, II, J. A.');
    expect(pubmedAuthor('Boström Ö')).toBe('Boström, Ö.');
    expect(pubmedAuthor('Boström O\u0308')).toBe('Boström, Ö.');
    expect(pubmedAuthor('van der Berg JA')).toBe('van der Berg, J. A.');
    expect(pubmedAuthor('Example Study Group')).toBe('Example Study Group');
  });
  it('prints the suffix after the initials, and labels the reference with the family name', () => {
    const r = fromPubmed('1', { title: 'T', source: 'J Test', pubdate: '2020', authors: [{ name: 'Smith JA Jr' }] });
    expect(textOf(r)).toContain('Smith, J. A., Jr.');
    expect(shortLabel(r)).toBe('Smith 2020');
  });
  it('a suffix goes to a reference manager as one, and comes back', () => {
    const r = { ...ref('r-1', 'T'), authors: ['Smith, Jr., J. A.', 'Doe, Jane', 'Example Group'] };
    const csl = cslFromRef(r);
    expect(csl.author).toEqual([{ family: 'Smith', given: 'J. A.', suffix: 'Jr.' }, { family: 'Doe', given: 'Jane' }, { literal: 'Example Group' }]);
    expect(refFromCsl(csl).authors).toEqual(r.authors);
    const record = endNoteRecord(r);
    // (a group's name ends with a comma, as EndNote's own manual says to type a corporate author; coordinators #2520)
    expect(record).toContain('<author>Smith, J. A., Jr.</author><author>Doe, Jane</author><author>Example Group,</author>');
    const back = fromEndNote(`<EndNote><Cite>${record}</Cite></EndNote>`)!.items[0].ref;
    expect(textOf(back)).toContain('Smith, J. A., Jr.');
    expect(cslFromRef({ ...back, live: undefined }).author).toEqual(csl.author);
  });
  it('a suffix a file saved before had left out stays in the manager\'s own data', () => {
    const csl = { id: 'x', type: 'article-journal', title: 'T', author: [{ family: 'Smith', given: 'J. A.', suffix: 'Jr.' }] };
    const live = { app: 'zotero' as const, id: 'x', item: csl };
    const old = cleanRef({ id: 'r-1', type: 'article', title: 'T', authors: ['Smith, J. A.'], live });
    expect(cslFromRef(old)).toEqual(csl);
    expect(cslFromRef({ ...old, authors: ['Smith, J. B.'] }).author).toEqual([{ family: 'Smith', given: 'J. B.' }]);
  });
});

describe('Copy as SVG of a cropped or turned picture in a document', () => {
  const src = dataUrl(rgbaToPng(new Uint8Array(px4), 4, 1), 'image/png');
  const pic = { kind: 'picture' as const, src, w: 40, h: 10, px: { w: 4, h: 1 } };
  it('gives a cropped picture without the part cut away', async () => {
    const got = await documentPictureSvgToShare({ ...pic, w: 20, crop: { l: 0, t: 0, r: 0.5, b: 0 } });
    expect(got?.missed).toBe(0);
    expect(got?.svg).toMatch(/<svg[^>]* width="20pt" height="10pt"/);
    expect(got?.svg).not.toContain(src);
    const inside = /"(data:image\/png;base64,[^"]*)"/.exec(got!.svg)![1];
    expect(imageSize(fromDataUrl(inside).bytes, 'image/png')).toMatchObject({ w: 2, h: 1 });
  });
  it('gives a turned or flipped picture as it is shown', async () => {
    const turned = await documentPictureSvgToShare({ ...pic, rot: 90 });
    expect(turned?.svg).toMatch(/<svg[^>]* width="10pt" height="40pt"/);
    expect((await documentPictureSvgToShare({ ...pic, flipH: true }))?.svg).toMatch(/scale\(-1|matrix\(-1/);
    expect((await documentPictureSvgToShare({ ...pic, rot: 0, crop: { l: 0, t: 0, r: 0, b: 0 } }))?.svg).toContain(src);
  });
  it('gives a picture with room round it (cut by less than nothing) with that room', async () => {
    const got = await documentPictureSvgToShare({ ...pic, crop: { l: -0.5, t: 0, r: -0.5, b: 0 } });
    expect(got?.svg).toMatch(/<image[^>]* x="10" y="0" width="20" height="10"/);
  });
  it('the command gives the picture picked whatever its crop and turn', () => {
    const main = readFileSync(join(__dirname, '../src/main.ts'), 'utf8');
    const at = main.indexOf('function pickedPictureSvg(');
    const body = main.slice(at, main.indexOf('\n}', at));
    expect(body).toContain('documentPictureSvgToShare(o)');
    expect(body).not.toMatch(/o\.(?:crop|rot)/);
  });
});

describe('Format Painter: the look of text', () => {
  const look = { ukind: 'double', ucolor: '#ff0000', underline: true, strike: true, dstrike: true, raise: 3 };
  it('picks up and paints the underline\'s kind and color, double strikethrough and raised position', () => {
    expect(runLook(look as never)).toMatchObject(look);
    expect(paintRuns([{ text: 'plain' }], 0, 5, runLook(look as never))).toEqual([{ ...look, text: 'plain' }]);
  });
  it('takes them off what plain text is painted over', () => {
    expect(paintRuns([{ ...look, text: 'styled' } as TextRun], 0, 6, runLook({ bold: true }))).toEqual([{ bold: true, text: 'styled' }]);
  });
  it('Clear Formatting takes them off too, and text effects, and keeps the link', () => {
    const runs = [{ ...look, outline: '#00ff00', outlineW: 1, shadow: true, link: 'https://example.org/', text: 'styled' } as TextRun];
    expect(clearFormatting(runs, 0, 6)).toEqual([{ link: 'https://example.org/', text: 'styled' }]);
  });
});

describe('typed web addresses with brackets', () => {
  it('a closing bracket that has its opening one stays in the link', () => {
    const wiki = 'https://en.wikipedia.org/wiki/Mercury_(element)';
    expect(typedLink(wiki)).toBe(wiki);
    for (const after of ['.', ')', ').', ')]', '”']) {
      expect(typedLink(wiki + after)).toBe(wiki);
      expect(typedLinkLength(wiki + after)).toBe(wiki.length);
    }
    expect(typedLink('https://example.org/a[1]')).toBe('https://example.org/a[1]');
    expect(typedLink('https://example.org/a)')).toBe('https://example.org/a');
    expect(typedLink('https://example.org/a)b(c)')).toBe('https://example.org/a)b(c)');
    expect(typedLink('https://example.org/a(b))')).toBe('https://example.org/a(b)');
    expect(typedLink('https://example.org/)(')).toBe('https://example.org/)(');
    expect(typedLinkLength(')'.repeat(100000))).toBe(0);
  });
});

describe('merging table cells', () => {
  const table = (a: { runs: TextRun[]; paras?: ParaStyle[] }, b: { runs: TextRun[]; paras?: ParaStyle[] }, down = false): TableData => {
    const t = down ? emptyTable(2, 1, 40) : emptyTable(1, 2, 40);
    return { ...t, rows: down ? [[a], [b]] : [[a, b]] };
  };
  const bullets: ParaStyle[] = [{ list: 'bullet' }, { list: 'bullet', align: 'center' }];
  it('to the right keeps the right cell\'s bullets and alignment', () => {
    for (const runs of [[], [{ text: '' }]]) {
      const c = mergeRight(table({ runs }, { runs: [{ text: 'one\ntwo' }], paras: bullets }), 0, 0).rows[0][0];
      expect(c.paras).toEqual(bullets);
      expect(c.runs.map((r) => r.text).join('')).toBe('one\ntwo');
    }
    const both = mergeRight(table({ runs: [{ text: 'a\nb' }] }, { runs: [{ text: 'one\ntwo' }], paras: bullets }), 0, 0).rows[0][0];
    expect(both.runs.map((r) => r.text).join('')).toBe('a\nb one\ntwo');
    expect(both.paras).toEqual([{}, {}, bullets[1]]);
    // (an empty right cell changes nothing)
    expect(mergeRight(table({ runs: [{ text: 'a' }], paras: [{ align: 'right' }] }, { runs: [], paras: bullets }), 0, 0).rows[0][0]).toMatchObject({ runs: [{ text: 'a' }], paras: [{ align: 'right' }] });
  });
  it('puts plain text between them, not part of a deletion, comment or link', () => {
    const last = { text: 'gone', bold: true, rev: { kind: 'del', author: 'Researcher', date: '' }, cmt: [1], link: 'https://example.org/' } as unknown as TextRun;
    for (const down of [false, true]) {
      const t = table({ runs: [last] }, { runs: [{ text: 'next' }] }, down);
      const c = (down ? mergeDown(t, 0, 0) : mergeRight(t, 0, 0)).rows[0][0];
      expect(c.runs[0]).toEqual(last);
      expect(c.runs[1]).toEqual({ bold: true, text: down ? '\n' : ' ' });
    }
  });
});

describe('the Insert menu in a document', () => {
  it('has New Comment', () => {
    const def = INSERT_MENU.find((e): e is CommandDef => typeof e === 'object' && 'id' in e && e.id === 'new-comment');
    expect(def?.modes?.split(' ').sort()).toEqual(['document', 'sheet', 'slides']);
  });
});

