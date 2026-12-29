// @vitest-environment jsdom
//
// Document mode's references, citations, contents, equations and Compare: low-severity faults of batch 1699.

import { describe, expect, it, vi } from 'vitest';
import { compareDocuments } from '../src/document/compare';
import { newDocument, OBJECT_CHAR, type DocObject, type DocText } from '../src/document/document';
import * as live from '../src/document/live-cites';
import { mathProblems, mathText } from '../src/document/math';
import { headingsOf } from '../src/document/navigation';
import * as refs from '../src/document/references';
import { changesIn } from '../src/document/revisions';
import * as zoteroLive from '../src/document/zotero-live';
import { fromPubmed, fromZotero, parsePmids } from '../src/library/online';
import { Deck } from '../src/deck/deck';
import { refsSlideBlock } from '../src/deck/slide-refs';
import { deckHolder } from '../src/ui/ref-holders';
import { ReferencesDialog, type RefHolder } from '../src/ui/references-dialog';
import * as rt from '../src/richtext';
import { Doc, type TextRun } from '../src/model';

const { blankRef, delatex, fromCrossref, parseBibtex, parseRis, piecesText, shortLabel, formatReference, cleanRef } = refs;
const one = (fields: string) => parseBibtex(`@article{k, ${fields}}`)[0];
const doc = (runs: TextRun[], extra: Partial<DocText> = {}): DocText => ({ ...newDocument(), runs, paras: rt.plainText(runs).split('\n').map(() => ({})), ...extra });
const printed = (authors: string[]) => piecesText(formatReference({ ...blankRef('article', 'r'), authors, year: '2020' }, 'acs'));

describe('a group author with a comma in its name', () => {
  const NAME = 'Example Chemicals, Inc.';
  it('is printed whole, from every source and typed in braces', () => {
    const from = {
      bibtex: one(`author = {{${NAME}}}, year = 2020`).authors,
      crossref: fromCrossref({ type: 'journal-article', author: [{ name: NAME }] }).authors,
      csl: live.refFromCsl({ type: 'article-journal', author: [{ literal: NAME }] }).authors,
      pubmed: fromPubmed('1', { title: 'T', authors: [{ name: NAME, authtype: 'CollectiveName' }] }).authors,
      zotero: fromZotero({ key: 'A', data: { itemType: 'journalArticle', title: 'T', creators: [{ creatorType: 'author', name: NAME }] } }, new Map()).authors,
      typed: cleanRef({ authors: `{${NAME}}` }).authors,
    };
    for (const [k, a] of Object.entries(from)) expect([k, printed(a)]).toEqual([k, `${NAME} 2020.`]);
    // (a person beside it is read as before)
    expect(printed(['Doe, Jane', `{${NAME}}`])).toBe(`Doe, J.; ${NAME} 2020.`);
    // (typed authors are parted at each "and" and semicolon, but not inside braces)
    expect(cleanRef({ authors: `Doe, Jane and {Example and Sample}; {${NAME}}\nRoe, R.` }).authors).toEqual(['Doe, Jane', '{Example and Sample}', `{${NAME}}`, 'Roe, R.']);
    // (each line is its own, also where braces don't pair up, and may start with "and")
    expect(cleanRef({ authors: 'Doe, {Jane\nand Roe, R. AND Poe, E.' }).authors).toEqual(['Doe, {Jane', 'Roe, R.', 'Poe, E.']);
    expect(cleanRef({ authors: 'Doe, Jane  and  Roe, R.; Anderson, A.' }).authors).toEqual(['Doe, Jane', 'Roe, R.', 'Anderson, A.']);
  });
  it('goes back to a reference manager as a group, and as it came when nothing changed', () => {
    const r = { ...blankRef('article', 'r'), title: 'T', authors: [`{${NAME}}`] };
    expect(live.cslFromRef(r).author).toEqual([{ literal: NAME }]);
    const item = { type: 'article-journal', title: 'T', author: [{ literal: NAME }] };
    const got = live.refFromCsl(item);
    got.live = { app: 'zotero', id: '1', item };
    expect(live.cslFromRef(got).author).toEqual(item.author);
    // (a file saved before the braces has the bare name)
    expect(live.cslFromRef({ ...got, authors: [NAME] }).author).toEqual(item.author);
    expect(live.cslFromRef({ ...got, authors: ['Doe, Jane'] }).author).toEqual([{ family: 'Doe', given: 'Jane' }]);
    // (a person made a group by hand is changed)
    const person = live.refFromCsl({ title: 'T', author: [{ family: 'Example Chemicals', given: 'Inc.' }] });
    person.live = { app: 'zotero', id: '1', item: { title: 'T', author: [{ family: 'Example Chemicals', given: 'Inc.' }] } };
    expect(live.cslFromRef({ ...person, authors: [`{${NAME}}`] }).author).toEqual([{ literal: NAME }]);
    // (EndNote has two commas for a group's first one)
    const record = live.endNoteRecord(r);
    expect(record).toContain('<author>Example Chemicals,, Inc.</author>');
    const back = live.fromEndNote(`<EndNote><Cite>${record}</Cite></EndNote>`)!.items[0].ref;
    expect(back.authors).toEqual([`{${NAME}}`]);
    expect(live.endNoteRecord({ ...back, authors: ['Example Chemicals,, Inc.'] })).toBe(back.live!.record);
    const whole = live.endNoteRecord({ ...r, authors: ['{Example and Sample}'] });
    expect(live.fromEndNote(`<EndNote><Cite>${whole}</Cite></EndNote>`)!.items[0].ref.authors).toEqual(['{Example and Sample}']);
    // (a group's name of one word shows as a person would, and stays EndNote's group when the reference is edited)
    const iupac = live.fromEndNote('<EndNote><Cite><record><contributors><authors><author>IUPAC,</author><author>Doe, Jane</author></authors></contributors><titles><title>T</title></titles></record></Cite></EndNote>')!.items[0].ref;
    expect(iupac.authors).toEqual(['IUPAC', 'Doe, Jane']);
    expect(live.endNoteRecord({ ...iupac, title: 'Another' })).toContain('<author>IUPAC,</author><author>Doe, Jane</author>');
    expect(live.endNoteRecord({ ...iupac, authors: ['Doe, Jane', 'IUPAC', 'Roe'] })).toContain('<author>Doe, Jane</author><author>IUPAC,</author><author>Roe</author>');
  });
  it('is the same work as one kept with the name as it was before', () => {
    const r = (authors: string[]) => ({ ...blankRef('article', refs.newRefId()), title: 'T', year: '2020', authors });
    for (const was of [NAME, 'Example Chemicals Inc.']) expect(refs.findDuplicate([r([was])], r([`{${NAME}}`]))).not.toBeNull();
    expect(refs.findDuplicate([r(['Doe, Jane'])], r([`{${NAME}}`]))).toBeNull();
  });
});

describe('a group author in lists of references', () => {
  it('is named whole, not by its last word', () => {
    const label = (a: string) => shortLabel({ ...blankRef('article', 'r'), authors: [a], year: '2020' });
    expect(label('Example Chemical Society')).toBe('Example Chemical Society 2020');
    expect(label('{Example Chemicals, Inc.}')).toBe('Example Chemicals, Inc. 2020');
    expect(label('Jane Doe')).toBe('Doe 2020');
    expect(label('Doe, Jane')).toBe('Doe 2020');
  });
});

describe('BibTeX: spaces that don\'t break, AND, tags and \\ce', () => {
  it('reads ~ as a space, but not in an address, \\~n or \\~{}', () => {
    expect(delatex('Heating at 100~°C')).toBe('Heating at 100 °C');
    expect(one('author = {J.~Doe}').authors).toEqual(['Doe, J.']);
    expect(delatex('Ca\\~non \\~{}5')).toBe('Cañon ~5');
    expect(delatex('See \\url{https://example.org/~jdoe} or https://example.org/~jdoe')).toBe('See https://example.org/~jdoe or https://example.org/~jdoe');
    expect(delatex('www.example.org/~jdoe, doi:10.1000/a~b')).toBe('www.example.org/~jdoe, doi:10.1000/a~b');
    expect(delatex('\\textasciitilde 5')).toContain('~');
  });
  it('parts authors at AND in capitals', () => {
    expect(one('author = {Doe, Jane AND Roe, Richard}').authors).toEqual(['Doe, Jane', 'Roe, Richard']);
  });
  it('raises the charges and mass numbers of \\ce', () => {
    // (mhchem's manual: ^ takes the number and the sign after it)
    expect(delatex('\\ce{SO4^2-} and \\ce{Fe^{3+}} and \\ce{^{13}C} and \\ce{Na^+}')).toBe('SO4²⁻ and Fe³⁺ and ¹³C and Na⁺');
    expect(delatex('$\\ce{SO4^2-}$')).toBe('SO4²⁻');
    expect(delatex('\\ce{CO_2}')).toBe('CO2');
  });
});

describe('the publisher, note and authors of a RIS or BibTeX file', () => {
  it('are without HTML tags and entities', () => {
    const r = parseRis('TY  - BOOK\nAU  - <b>Doe</b>, Jane\nPB  - Smith &amp; Roe\nN1  - <p>See <i>also</i> CO<sub>2</sub></p>\nER  - ')[0];
    expect([r.authors, r.publisher, r.note]).toEqual([['Doe, Jane'], 'Smith & Roe', 'See also CO2']);
    const b = one('author = {Doe, <i>Jane</i>}, publisher = {<b>Example</b> Press}, note = {n<5, <i>see</i> it}');
    expect([b.authors, b.publisher, b.note]).toEqual([['Doe, Jane'], 'Example Press', 'n<5, see it']);
  });
});

describe('a title from Crossref', () => {
  it('is without tags written as entities, and keeps text between < and >', () => {
    const r = fromCrossref({ type: 'journal-article', title: ['&lt;i&gt;N&lt;/i&gt;-Oxides of rings with n < 5 and m > 3'], 'container-title': ['J. &lt;i&gt;Test&lt;/i&gt; &amp; Trial'] });
    expect([r.title, r.journal]).toEqual(['N-Oxides of rings with n < 5 and m > 3', 'J. Test & Trial']);
    // (tags of a publisher's own, as JATS has them)
    expect(fromCrossref({ title: ['Bounds on <inline-formula><tex-math notation="LaTeX">x</tex-math></inline-formula> in <named-content content-type="genus-species">E. coli</named-content><!-- note -->'] }).title).toBe('Bounds on x in E. coli');
    expect(fromCrossref({ title: ['a <b and c> d <br /> e'] }).title).toBe('a <b and c> d e');
  });
});

describe('where a Zotero item appeared', () => {
  it('is its forum, program, code or reporter', () => {
    const at = (itemType: string, more: Record<string, string>) => fromZotero({ key: 'A', data: { itemType, title: 'T', ...more } }, new Map()).journal;
    expect(at('forumPost', { forumTitle: 'Example Forum' })).toBe('Example Forum');
    expect(at('radioBroadcast', { programTitle: 'Example Hour' })).toBe('Example Hour');
    expect(at('statute', { code: 'Example Code' })).toBe('Example Code');
    expect(at('case', { reporter: 'Example Rep.' })).toBe('Example Rep.');
  });
});

describe('PubMed IDs in a numbered list on one line', () => {
  it('do not include the next record\'s number', () => {
    expect(parsePmids('1) J Test. PMID: 31234567 2) J Test. PMID: 31234568')).toEqual(['31234567', '31234568']);
    expect(parsePmids('1) Doe J. J Test. 2020;12(3):45. PMID: 31234567; 2) Roe R. J Test. PMID: 31234568')).toEqual(['31234567', '31234568']);
    expect(parsePmids('(PMID: 1234) shows')).toEqual(['1234']);
    expect(parsePmids('(PMIDs 31234567 1234) show')).toEqual(['31234567', '1234']);
  });
});

describe('a heading in the Navigation Pane', () => {
  it('has what its fields show, as in the contents', () => {
    const cited = doc([{ text: 'As in ' }, { text: OBJECT_CHAR, obj: 1 }, { text: ' and ' }, { text: OBJECT_CHAR, obj: 2 }, { text: 'on\nText' }], {
      paras: [{ style: 'Heading1' }, {}], objects: { 1: { kind: 'cite', refs: ['a'] }, 2: { kind: 'note', runs: [{ text: 'A note' }] } as unknown as DocObject }, references: [{ ...blankRef('article', 'a'), title: 'T' }], citeStyle: 'rsc', citeOptions: { cite: 'square' },
    });
    expect(headingsOf(cited).map((h) => h.text)).toEqual(['As in [1] and on']);
    // (kept collapsed by its words, as the numbers change)
    expect(headingsOf(cited)[0].words).toBe('As in and on');
  });
});

describe('brackets in an equation', () => {
  it('are drawn from their names without \\left and \\right', () => {
    expect(mathText('\\lfloor x \\rfloor + \\langle y \\rangle').replace(/\s/g, '')).toBe('⌊x⌋+⟨y⟩');
    expect(mathProblems('\\lfloor x \\rfloor').unknown).toEqual([]);
  });
  it('are read after a space following \\left or \\right', () => {
    expect(mathText('\\left ( x \\right )')).toBe(mathText('\\left( x \\right)'));
    expect(mathText('\\left \\lfloor x \\right .')).toBe(mathText('\\left\\lfloor x \\right.'));
    expect(mathProblems('\\left \\foo x \\right )').unknown).toEqual(['\\foo']);
    expect(mathProblems('\\left ').unknown).toEqual([]);
  });
});

describe('the paragraph break beside a bibliography Zotero puts in', () => {
  it('has the look of the text, not its tracked change, comment or link', () => {
    const run = { text: OBJECT_CHAR, obj: 7, bold: true, sup: true, rev: 'ins|Researcher|2026-12-01', cmt: '3', link: 'https://example.org' } as TextRun;
    expect(rt.normalizeRuns([zoteroLive.breakBeside([{ text: 'a' }, run], 7)])).toEqual([{ bold: true, text: '\n' }]);
  });
});

describe('another citation style in a presentation', () => {
  it('writes the References slide in it, not as Zotero had it, in one undo step', () => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.addSlide('title-content');
    d.setRefs({ list: [{ ...blankRef('article', 'a'), title: 'T', authors: ['Doe, Jane'], journal: 'J. Test', year: '2020' }], style: 'acs' });
    d.setSlideRefs([0], ['a']);
    d.setRefList({ which: 'shown', zotero: { code: 'BIBL', for: 'a', entries: [{ label: '', pieces: [{ text: 'As Zotero had it' }] }] } }, 1);
    const shown = () => refsSlideBlock(d.settings.refs, d.slides, d.slides[1].refList!)!.entries.map((e) => piecesText(e.pieces)).join();
    const h = deckHolder('1', 'Talk', d, false, () => undefined);
    // (the same style again changes nothing)
    h.setStyle('acs', {});
    expect(shown()).toBe('As Zotero had it');
    h.setStyle('angewandte', {});
    expect(shown()).toContain('J. Doe');
    expect([d.settings.refs!.style, d.slides[1].refList!.zotero]).toEqual(['angewandte', { code: 'BIBL' }]);
    d.undo();
    expect([shown(), d.settings.refs!.style]).toEqual(['As Zotero had it', 'acs']);
    d.redo();
    expect(shown()).toContain('J. Doe');
  });
});

describe('the References window after an edit', () => {
  it('stays where it was scrolled to, and scrolls to rows picked anew', () => {
    (HTMLDialogElement.prototype as unknown as { showModal: () => void }).showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    (HTMLDialogElement.prototype as unknown as { close: () => void }).close ??= function (this: HTMLDialogElement) { this.open = false; };
    const scrolled = vi.fn();
    (HTMLElement.prototype as unknown as { scrollIntoView: () => void }).scrollIntoView = scrolled;
    let list = ['a', 'b', 'c'].map((id) => ({ ...blankRef('article', id), title: id }));
    const h = { key: '1', name: 'A', kind: 'Document', refs: () => list, setRefs: (_l: string, r: typeof list) => { list = r; }, citeStyle: () => 'acs', citeOptions: () => undefined, setStyle: () => undefined, uses: () => new Map(), useText: () => '', deleteNote: () => '' } as unknown as RefHolder;
    const w = new ReferencesDialog({ holders: () => [h], current: () => '1', flash: () => undefined, pickFile: async () => null });
    void w.open('b');
    expect(scrolled).toHaveBeenCalledTimes(1);
    list = list.map((r) => ({ ...r, title: `${r.title}!` }));
    w.fill();
    expect(scrolled).toHaveBeenCalledTimes(1);
    document.querySelector<HTMLElement>('tr[data-id="c"]')!.click();
    const after = scrolled.mock.calls.length;
    w.fill();
    expect(scrolled).toHaveBeenCalledTimes(after);
    w.copyInto('1', [{ ...blankRef('article', 'z'), title: 'New one' }]);
    expect(scrolled).toHaveBeenCalledTimes(after + 1);
  });
});

describe('Compare of a long document', () => {
  it('gives the same result, its runs joined', () => {
    const mk = (w: string) => doc([{ text: 'One 😀 ', bold: true }, { text: `two ${w} three` }, { text: '\n' }, { text: 'end', cmt: '1' }]);
    const { doc: d } = compareDocuments(mk('old'), mk('new'), { author: 'Researcher', date: '2026-12-01T12:00:00Z' });
    expect(changesIn(d.runs).map((c) => `${c.kind}:${c.text}`)).toEqual(['del:old', 'ins:new']);
    expect(d.runs.map((r) => r.text)).toEqual(['One 😀 ', 'two ', 'old', 'new', ' three\n', 'end']);
  });
});
