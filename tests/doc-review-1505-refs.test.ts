// @vitest-environment jsdom
//
// Review > Compare and Combine, references, citation styles, contents, the index and equations:
// the faults an outside review of Document mode found (#1505).

import { describe, it, expect } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { compareDocuments, combineDocuments, type CompareOptions } from '../src/document/compare';
import { newDocument, OBJECT_CHAR, type DocObject, type DocText } from '../src/document/document';
import type { CommentThread } from '../src/document/comments';
import { DocFile } from '../src/document/doc-file';
import { docHolder } from '../src/ui/ref-holders';
import { authorList, bibliography, blankRef, citationTexts, formatReference, fromCrossref, parseBibtex, parseRis, piecesText, shortLabel, type Reference } from '../src/document/references';
import { cslFromRef, endNoteRecord } from '../src/document/live-cites';
import { DocLayouter } from '../src/document/doc-layout';
import { authorities, listLines, markAuthority, type ListItem } from '../src/document/index-toa';
import { layoutMath, mathProblems, mathText, ommlToTex, toOmml } from '../src/document/math';
import { changesIn, decide, shownOnly, trackFormatting } from '../src/document/revisions';
import { tocEntries } from '../src/document/toc';
import { writeDocx } from '../src/io/docx';
import { writeRtf } from '../src/io/rtf';
import * as rt from '../src/richtext';
import type { TextRun } from '../src/model';

const opts: CompareOptions = { author: 'Researcher', date: '2026-10-22T12:00:00Z' };
const doc = (runs: TextRun[], extra: Partial<DocText> = {}): DocText => ({ ...newDocument(), runs, paras: rt.plainText(runs).split('\n').map(() => ({})), ...extra });
const text = (s: string, extra: Partial<DocText> = {}) => doc([{ text: s }], extra);
const marked = (t: DocText) => changesIn(t.runs).map((c) => `${c.kind}:${c.text}`);
const note = (author: string, said: string, more: Partial<CommentThread> = {}): CommentThread => ({ author, date: '2026-10-20T10:00:00Z', text: said, ...more });
/** The words each comment is on. */
const commented = (t: DocText) => Object.fromEntries(Object.entries(t.comments ?? {}).map(([id, c]) => [c.text, t.runs.filter((r) => r.cmt?.split(',').includes(id)).map((r) => r.text).join('')]));

describe('Combine keeps the comments of both copies', () => {
  it('puts the revised copy\'s comments on the text the copies share, with the original\'s', () => {
    const a = doc([{ text: 'Stir ' }, { text: 'overnight', cmt: '0' }, { text: ' in THF.' }], { comments: { 0: note('Reviewer A', 'How long?') } });
    const b = doc([{ text: 'Stir overnight ' }, { text: 'in THF', cmt: '0' }, { text: '.' }], { comments: { 0: note('Reviewer B', 'Dry?') } });
    const { doc: d, changes } = combineDocuments(a, b, opts);
    expect(changes).toBe(0);
    expect(commented(d)).toEqual({ 'How long?': 'overnight', 'Dry?': 'in THF' });
  });

  it('puts them on inserted text, and on text both commented on', () => {
    const a = doc([{ text: 'Add ' }, { text: 'water', cmt: '3' }, { text: '.' }], { comments: { 3: note('Reviewer A', 'Cold?') } });
    const b = doc([{ text: 'Add ' }, { text: 'water', cmt: '3' }, { text: ' ' }, { text: 'slowly', cmt: '7' }, { text: '.' }], { comments: { 3: note('Reviewer B', 'How much?'), 7: note('Reviewer B', 'Over 10 min') } });
    expect(commented(combineDocuments(a, b, opts).doc)).toEqual({ 'Cold?': 'water', 'How much?': 'water', 'Over 10 min': 'slowly' });
  });

  it('puts them on text both copies inserted with changes tracked', () => {
    const run = (author: string): TextRun => ({ text: 'dry ', rev: `ins|${author}|2026-10-20T10:00:00Z` });
    const a = doc([{ text: 'In ' }, run('Reviewer A'), { text: 'THF' }]);
    const b = doc([{ text: 'In ' }, { ...run('Reviewer B'), cmt: '0' }, { text: 'THF' }], { comments: { 0: note('Reviewer B', 'Over sodium?') } });
    expect(commented(combineDocuments(a, b, opts).doc)).toEqual({ 'Over sodium?': 'dry ' });
  });

  it('keeps a comment both copies have once, with the replies of each', () => {
    const at = (replies: CommentThread['replies'], more: Partial<CommentThread> = {}) => doc([{ text: 'Stir ' }, { text: 'overnight', cmt: '0' }], { comments: { 0: note('Reviewer A', 'How long?', { replies, ...more }) } });
    const both = note('Reviewer A', 'In hours'), ours = note('Reviewer C', '16 h'), theirs = note('Reviewer B', '12 h');
    const { doc: d } = combineDocuments(at([both, ours]), at([both, theirs], { done: true }), opts);
    expect(Object.values(d.comments!)).toHaveLength(1);
    expect(d.comments![0].replies!.map((r) => r.text)).toEqual(['In hours', '16 h', '12 h']);
    expect(d.comments![0].done).toBe(true);
    // (neither copy is changed, and without comments nothing is added)
    expect(combineDocuments(text('a'), text('a b'), opts).doc.comments).toBeUndefined();
  });

  it('keeps two comments alike on their own words, and one whose words were edited once', () => {
    const typo = note('Reviewer A', 'Typo?');
    const a = doc([{ text: 'Stir ' }, { text: 'overnite', cmt: '4' }, { text: ' in water.' }], { comments: { 4: typo } });
    // (the one only the revised copy has comes first by its number)
    const b = doc([{ text: 'Stir ' }, { text: 'overnite', cmt: '4' }, { text: ' in ' }, { text: 'water', cmt: '2' }, { text: '.' }], { comments: { 2: typo, 4: typo } });
    const { doc: d } = combineDocuments(a, b, opts);
    const on = (id: string) => d.runs.filter((r) => r.cmt?.split(',').includes(id)).map((r) => r.text).join('');
    expect(Object.keys(d.comments!).map(on)).toEqual(['overnite', 'water']);
    const fixed = doc([{ text: 'Stir ' }, { text: 'overnight', cmt: '0' }, { text: ' in water.' }], { comments: { 0: typo } });
    expect(Object.keys(combineDocuments(a, fixed, opts).doc.comments!)).toEqual(['4']);
  });

  it('gives each comment and reply a lasting id of its own when its words differ in the copies', () => {
    const at = (said: string, reply: string) => doc([{ text: 'Stir ' }, { text: 'overnight', cmt: '0' }], { comments: { 0: note('Reviewer A', said, { word: { id: '1A2B3C4D', initials: 'RA' }, replies: [{ ...note('Reviewer B', reply), word: { id: '1A2B3C4E' } }] }) } });
    const ids = (t: DocText) => Object.values(t.comments!).flatMap((c) => [c, ...c.replies!]).map((n) => n.word?.id);
    const { doc: d } = combineDocuments(at('How long?', '12 h'), at('For how long?', '12 h'), opts);
    expect(ids(d)).toEqual(['1A2B3C4D', '1A2B3C4E', undefined, undefined]);
    expect(d.comments![1].word?.initials).toBe('RA');
    expect(ids(combineDocuments(at('How long?', '12 h'), at('How long?', '16 h'), opts).doc)).toEqual(['1A2B3C4D', '1A2B3C4E', undefined]);
    // (one only the revised copy has keeps its own)
    expect(ids(combineDocuments(text('Stir overnight'), at('How long?', '12 h'), opts).doc)).toEqual(['1A2B3C4D', '1A2B3C4E']);
  });
});

describe('Compare and cross-references', () => {
  const ch = (obj: number): TextRun => ({ text: OBJECT_CHAR, obj });
  const seq: DocObject = { kind: 'seq', name: 'Scheme' };
  /** Two captions, and a text that refers to one; `extra` puts a citation before everything, which moves every id on by one. */
  const make = (to: 0 | 1, extra = false, title = 'Reduction of benzophenone', cell = false): DocText => {
    const n = extra ? 1 : 0;
    const ref: DocObject = { kind: 'ref', target: n + 1 + to };
    return doc([
      { text: 'Introduction' }, ...(extra ? [ch(1)] : []), { text: '.\nScheme ' }, ch(n + 1), { text: `. ${title}\nScheme ` }, ch(n + 2), { text: '. Oxidation of benzhydrol\nSee ' }, ch(n + 3), { text: ' for details.' },
    ], { objects: {
      ...(extra ? { 1: { kind: 'cite', refs: [] } as DocObject } : {}), [n + 1]: seq, [n + 2]: seq,
      ...(cell ? { [n + 3]: { kind: 'table', table: { cols: [50], rows: [[{ runs: [ch(n + 4)] }]], head: 0, lines: 'acs' } } as DocObject, [n + 4]: ref } : { [n + 3]: ref }),
    } });
  };

  it('does not mark a cross-reference as changed when an object was added before it', () => {
    expect(marked(compareDocuments(make(1), make(1, true), opts).doc)).toEqual([`ins:${OBJECT_CHAR}`]);
    expect(marked(combineDocuments(make(1), make(1, true), opts).doc)).toEqual([`ins:${OBJECT_CHAR}`]);
    // (in a table, the table is not marked either)
    expect(marked(compareDocuments(make(1, false, undefined, true), make(1, true, undefined, true), opts).doc)).toEqual([`ins:${OBJECT_CHAR}`]);
    // (nor when its caption's words were changed)
    expect(marked(compareDocuments(make(0), make(0, true, 'Reduction of acetophenone'), opts).doc)).toEqual([`ins:${OBJECT_CHAR}`, 'del:benzophenone', 'ins:acetophenone']);
  });

  it('still marks one made to refer to another caption', () => {
    for (const extra of [false, true]) {
      const { doc: d } = compareDocuments(make(0), make(1, extra), opts);
      expect(marked(d).filter((x) => x.startsWith('del'))).toEqual([`del:${OBJECT_CHAR}`]);
      const seqs = d.runs.filter((r) => r.obj !== undefined && d.objects[r.obj].kind === 'seq').map((r) => r.obj);
      const to = (rev: string) => { const r = d.runs.find((x) => x.rev?.startsWith(rev) && d.objects[x.obj!]?.kind === 'ref')!; return seqs.indexOf((d.objects[r.obj!] as { target: number }).target); };
      expect([to('del'), to('ins')]).toEqual([0, 1]);
    }
  });
});

describe('Compare with long stretches changed', () => {
  it('opens a result when more than 125,000 characters in a row differ', () => {
    const a = text('a'.repeat(70000)), b = text('b'.repeat(70000));
    const { doc: d } = compareDocuments(a, b, { ...opts, level: 'char' });
    expect(changesIn(d.runs).map((c) => [c.kind, c.text.length])).toEqual([['del', 70000], ['ins', 70000]]);
  });

  /** 400 procedures in a row, each a little different, `edit` changing three words of every one. */
  const steps = (edit: boolean) => Array.from({ length: 400 }, (_, i) => `Portion ${i} of benzoic acid was ${edit ? 'weighed' : 'dissolved'} in ${edit ? 'methanol' : 'ethanol'} and heated for ${i + 5} minutes with ${edit ? 'swirling' : 'stirring'} on a steam bath.`);

  it('marks only the words changed in many edited paragraphs in a row', () => {
    const a = steps(false).join('\n'), b = steps(true).join('\n');
    const { doc: d } = compareDocuments(text(a), text(b), opts);
    expect(marked(d).slice(0, 6)).toEqual(['del:dissolved', 'ins:weighed', 'del:ethanol', 'ins:methanol', 'del:stirring', 'ins:swirling']);
    expect(changesIn(d.runs)).toHaveLength(2400);
    expect(rt.plainText(decide(d, true).runs)).toBe(b);
    expect(rt.plainText(decide(d, false).runs)).toBe(a);
  });

  it('pairs each paragraph with its own when some were added and deleted among them', () => {
    const a = steps(false), b = steps(true);
    b.splice(100, 0, 'An entirely new remark, unlike its neighbors.', '');
    b.splice(300, 5);
    const { doc: d } = compareDocuments(text(a.join('\n')), text(b.join('\n')), opts);
    // (words of the paragraphs that stayed are not marked)
    expect(d.runs.filter((r) => !r.rev && r.text.includes('benzoic acid was')).length).toBe(395);
    expect(rt.plainText(decide(d, true).runs)).toBe(b.join('\n'));
    expect(rt.plainText(decide(d, false).runs)).toBe(a.join('\n'));
  });
});

describe('Compare with many paragraphs added before edited ones', () => {
  it('still pairs each edited paragraph with its own', () => {
    const line = (i: number, w: string) => `Portion ${i} of benzoic acid was ${w} in ethanol and heated for ${i + 5} minutes on a steam bath.`;
    const a = Array.from({ length: 1000 }, (_, i) => line(i, 'dissolved')), b = Array.from({ length: 1000 }, (_, i) => line(i, 'weighed'));
    b.unshift(...Array.from({ length: 1000 }, (_, i) => `New remark number ${i}, unlike its neighbors.`));
    const { doc: d } = compareDocuments(text(a.join('\n')), text(b.join('\n')), opts);
    expect(d.runs.filter((r) => !r.rev && r.text.includes('in ethanol and heated')).length).toBe(1000);
    expect(rt.plainText(decide(d, false).runs)).toBe(a.join('\n'));
  }, 30000);
});

describe('Compare and Combine bring the styles of the text they bring', () => {
  const style = (id: string) => ({ ...newDocument().styles.Heading2, id, name: `${id} name`, custom: true });
  const table = (s: string): DocObject => ({ kind: 'table', table: { cols: [50], rows: [[{ runs: [{ text: 'mp' }], paras: [{ style: 'CellText' }] }]], head: 0, lines: 'none', style: s } } as DocObject);
  const plain = text('Intro\nEnd');
  const styled = (): DocText => {
    const t = doc([{ text: 'Intro\nSafety\n' }, { text: OBJECT_CHAR, obj: 1 }, { text: '\nA ' }, { text: 'caution', cstyle: 'Hazard' }, { text: '\nEnd' }], { objects: { 1: table('Ruled') } });
    return {
      ...t, paras: [{}, { style: 'LabHeading' }, {}, {}, {}],
      styles: { ...t.styles, LabHeading: { ...style('LabHeading'), wnum: { num: '4' } }, CellText: style('CellText'), Unused: style('Unused') },
      charStyles: { Hazard: { id: 'Hazard', name: 'Hazard', bold: true } }, tableStyles: { Ruled: { id: 'Ruled', name: 'Ruled', parts: {} } as never },
    };
  };
  for (const [name, got] of [
    ['Combine, from the revised copy', () => combineDocuments(plain, styled(), opts).doc],
    ['Compare, from the original', () => compareDocuments(styled(), plain, opts).doc],
  ] as const) {
    it(name, () => {
      const d = got();
      expect(d.styles.LabHeading?.outline).toBe(2);
      expect(d.styles.CellText?.name).toBe('CellText name');
      expect(d.styles.Unused).toBeUndefined();
      // (its list in the other file is not one of this one's)
      expect(d.styles.LabHeading?.wnum).toBeUndefined();
      expect(d.charStyles?.Hazard?.bold).toBe(true);
      expect(d.tableStyles?.Ruled?.name).toBe('Ruled');
    });
  }

  it('keeps a style both have as the document made has it', () => {
    const b = styled();
    const a = { ...plain, styles: { ...plain.styles, LabHeading: { ...style('LabHeading'), size: 20 } } };
    expect(combineDocuments(a, b, opts).doc.styles.LabHeading.size).toBe(20);
    expect(plain.styles.LabHeading).toBeUndefined();
  });
});

describe('references added by DOI and from BibTeX', () => {
  it('keeps the article number Crossref gives in place of pages', () => {
    // (a made-up record in the form of Crossref's REST API, api.crossref.org: "article-number" beside "page")
    const record = { type: 'journal-article', title: ['Buffers in Water'], 'container-title': ['Example Journal'], volume: '7', DOI: '10.5555/12345678', issued: { 'date-parts': [[2020]] } };
    expect(fromCrossref({ ...record, 'article-number': '1234' }).pages).toBe('1234');
    expect(piecesText(formatReference(fromCrossref({ ...record, 'article-number': '1234' }), 'acs'))).toBe('Buffers in Water. Example Journal 2020, 7, 1234.');
    expect(fromCrossref({ ...record, page: '10-12', 'article-number': '1234' }).pages).toBe('10–12');
    expect(fromCrossref(record).pages).toBe('');
  });

  const one = (fields: string) => parseBibtex(`@article{k, ${fields}}`)[0];

  it('reads LaTeX math and escaped characters in BibTeX titles', () => {
    const title = (t: string) => one(`title = {${t}}`).title;
    expect(title('Oxidation of $\\alpha$-Pinene')).toBe('Oxidation of α-Pinene');
    expect(title('{\\textalpha}-Pinene and \\beta-pinene')).toBe('α-Pinene and β-pinene');
    expect(title('$^{13}$C and $^1$H {NMR} of H$_2$O at 25 $^{\\circ}$C')).toBe('¹³C and ¹H NMR of H2O at 25 °C');
    // (an exponent or a charge doesn't run into the number before it)
    expect(title('$10^{6}$ CFU/mL, $10^{-3}$ M SO$_4^{2-}$ and Fe\\textsuperscript{3+}, $x^{2a}$, 4$^{th}$')).toBe('10⁶ CFU/mL, 10⁻³ M SO4²⁻ and Fe³⁺, x^2a, 4th');
    expect(title('$\\Delta G^{\\ddagger}$ in 50\\% ethanol')).toBe('ΔG‡ in 50% ethanol');
    expect(title('Costs in \\$ \\& \\#s of a\\_b, \\{x\\}')).toBe('Costs in $ & #s of a_b, {x}');
    expect(title('A $5 flask')).toBe('A $5 flask');
    expect(title('Between $5 and $10 per gram of $\\alpha$-pinene')).toBe('Between $5 and $10 per gram of α-pinene');
    expect(title('$ \\alpha $-Pinene')).toBe('α-Pinene');
    expect(title('\\(\\pi\\) Bonds, 5\\,h')).toBe('π Bonds, 5 h');
    expect(title('$\\unknown{x}$ and $$')).toBe('x and');
    expect(one('title = {T}, volume = {{12}}, number = {{3}}, year = {{2010}}')).toMatchObject({ volume: '12', issue: '3', year: '2010' });
  });

  it('reads article numbers from BibTeX and RIS files without pages', () => {
    for (const f of ['eid', 'article-number', 'articleno']) expect(one(`title = {T}, ${f} = {e123}`).pages).toBe('e123');
    expect(one('title = {T}, pages = {10--12}, eid = {e123}').pages).toBe('10–12');
    expect(one('title = {T}, number = {4}')).toMatchObject({ pages: '', issue: '4' });
    const ris = (type: string, more: string) => parseRis(`TY  - ${type}\nTI  - T\n${more}ER  - \n`)[0].pages;
    expect(ris('JOUR', 'C7  - 1234\n')).toBe('1234');
    expect(ris('JOUR', 'SP  - 10\nEP  - 12\nC7  - 1234\n')).toBe('10–12');
    expect(ris('BOOK', 'C7  - 1234\n')).toBe('');
  });

  it('sends the authors named to Zotero and EndNote, without "et al." as one of them', () => {
    const ref: Reference = { ...blankRef(), authors: ['Doe, Jane', 'et al.'], title: 'T' };
    expect(cslFromRef(ref).author).toEqual([{ family: 'Doe', given: 'Jane' }]);
    expect(endNoteRecord(ref)).toContain('<authors><author>Doe, Jane</author></authors>');
  });

  it('reads escaped characters in BibTeX DOIs and web addresses', () => {
    expect(one('title = {T}, doi = {10.5555/a\\{b\\}{c}}').doi).toBe('10.5555/a{b}c');
    expect(one('title = {T}, doi = {10.5555/978-1\\_2}').doi).toBe('10.5555/978-1_2');
    expect(one('title = {T}, doi = {10.5555/a{\\_}b--c}').doi).toBe('10.5555/a_b--c');
    expect(one('title = {T}, doi = {10.5555/(SICI)1(1998)37:7{\\textless}1::A$>$2}').doi).toBe('10.5555/(SICI)1(1998)37:7<1::A>2');
    expect(one('title = {T}, url = {\\url{https://example.org/\\~{}jdoe/a\\_b?x=1\\&y=50\\%25}}').url).toBe('https://example.org/~jdoe/a_b?x=1&y=50%25');
    expect(one('title = {T}, url = {https://example.org/a_b?x=%20}').url).toBe('https://example.org/a_b?x=%20');
  });

  it('keeps group authors in braces whole, and reads "and others" as et al.', () => {
    const authors = (a: string) => one(`title = {T}, author = {${a}}`).authors;
    expect(authors('{American Chemical Society}')).toEqual(['American Chemical Society']);
    expect(authors('{Department of Physics and Chemistry} and Jane Doe')).toEqual(['Department of Physics and Chemistry', 'Doe, Jane']);
    expect(authors('Doe, Jane and Roe, Richard and others')).toEqual(['Doe, Jane', 'Roe, Richard', 'et al.']);
    expect(authors('{\\\'E}mile Doe and Jan {van der Doe} and {Doe}, {J.}')).toEqual(['Doe, Émile', 'van der Doe, Jan', 'Doe, J.']);
    expect(authors('Jane Doe and')).toHaveLength(1);
    // (printed with its comma, not as a person's names)
    expect(authorList(authors('{Example and Sample, Inc.} and Doe, Jane'), 'acs')).toBe('Example and Sample, Inc.; Doe, J.');
    expect(authors('')).toEqual([]);
  });

  it('prints "et al." after the authors in every style', () => {
    const list = ['Doe, Jane', 'Roe, Richard', 'et al.'];
    expect(authorList(list, 'acs')).toBe('Doe, J.; Roe, R.; et al.');
    expect(authorList(list, 'angewandte')).toBe('J. Doe, R. Roe, et al.');
    expect(authorList(list.slice(1), 'nature')).toBe('Roe, R. et al.');
    expect(shortLabel({ ...blankRef(), authors: list.slice(1), year: '2020' })).toBe('Roe et al. 2020');
  });
});

describe('a title that ends in a question or exclamation mark', () => {
  const ref = (over: Partial<Reference>): Reference => ({ ...blankRef(), authors: ['Doe, Jane'], title: 'What Is Aromaticity?', journal: 'J. Chem. Educ.', year: '2020', volume: '97', pages: '1–2', ...over });
  const shown = (over: Partial<Reference>, style = 'acs') => piecesText(formatReference(ref(over), style));

  it('has no full stop after it', () => {
    expect(shown({})).toBe('Doe, J. What Is Aromaticity? J. Chem. Educ. 2020, 97, 1–2.');
    expect(shown({ title: 'Water!.' })).toBe('Doe, J. Water! J. Chem. Educ. 2020, 97, 1–2.');
    expect(shown({ title: 'What Is “Aromatic?”' })).toContain('“Aromatic?” J. Chem.');
    expect(shown({ type: 'chapter', publisher: 'Example Press' })).toBe('Doe, J. What Is Aromaticity? In J. Chem. Educ; Example Press, 2020; Vol. 97, pp 1–2.');
    expect(shown({ type: 'thesis', publisher: 'Example University' })).toBe('Doe, J. What Is Aromaticity? Ph.D. Thesis, Example University, 2020.');
    expect(shown({ type: 'web', url: 'https://example.org' })).toBe('Doe, J. What Is Aromaticity? https://example.org');
    // (a comma stays, and other titles are as they were)
    expect(shown({}, 'elsevier')).toContain('What Is Aromaticity?, J. Chem. Educ.');
    expect(shown({ title: 'Aromaticity.' })).toBe('Doe, J. Aromaticity. J. Chem. Educ. 2020, 97, 1–2.');
  });
});

describe('changing the citation style', () => {
  const refs = [{ ...blankRef('article', 'r-1'), title: 'Water', journal: 'Example Journal', year: '2020' }];
  const kept = (): DocText => doc([{ text: 'Known' }, { text: OBJECT_CHAR, obj: 1, sup: true }, { text: OBJECT_CHAR, obj: 3 }, { text: '\n' }, { text: OBJECT_CHAR, obj: 2 }], {
    references: refs, citeStyle: 'acs',
    objects: {
      1: { kind: 'cite', refs: ['r-1'], live: { app: 'zotero', code: 'ITEM CSL_CITATION {}', text: '{1}', for: 'r-1', all: 'r-1' } },
      2: { kind: 'bib', live: { code: 'BIBL', entries: [{ label: '{1}', pieces: [{ text: 'Kept entry' }] }], for: 'r-1' } },
      3: { kind: 'cite', refs: [], live: { app: 'zotero', code: 'TEMP', text: '{Citation}', for: '' } },
    },
  });
  const holder = (t: DocText) => {
    const file = new DocFile(t);
    return { file, h: docHolder('k', 'A.docx', file, () => {}) };
  };

  it('shows every citation and the bibliography in it, in one undo step, with the fields\' codes kept', () => {
    const { file, h } = holder(kept());
    expect(citationTexts(file.t).get(1)).toBe('{1}');
    h.setStyle('elsevier', {});
    expect(citationTexts(file.t).get(1)).toBe('[1]');
    expect(bibliography(file.t).map((e) => [e.label, piecesText(e.pieces)])).toEqual([['[1]', 'Water, Example Journal 2020.']]);
    expect((file.t.objects[1] as { live: unknown }).live).toEqual({ app: 'zotero', code: 'ITEM CSL_CITATION {}', for: 'r-1' });
    expect((file.t.objects[2] as { live: { code?: string } }).live.code).toBe('BIBL');
    // (one Zotero is still putting in is left alone)
    expect(citationTexts(file.t).get(3)).toBe('{Citation}');
    file.ed.undo();
    expect(citationTexts(file.t).get(1)).toBe('{1}');
    expect(bibliography(file.t)[0].label).toBe('{1}');
  });

  it('keeps the text when Style Options changed nothing, and not when they did', () => {
    const { file, h } = holder(kept());
    h.setStyle('acs', {});
    expect(citationTexts(file.t).get(1)).toBe('{1}');
    h.setStyle('acs', { cite: 'square' });
    expect(citationTexts(file.t).get(1)).toBe('[1]');
  });

  it('keeps it too in a document that never chose a style', () => {
    for (const citeStyle of [undefined, 'not-known-here']) {
      const t = kept();
      const { file, h } = holder({ ...t, citeStyle, runs: t.runs.map((r) => (r.obj === 1 ? { ...r, sup: undefined } : r)) } as DocText);
      h.setStyle('acs', {});
      expect(citationTexts(file.t).get(1)).toBe('{1}');
      expect(file.t.runs.find((r) => r.obj === 1)?.sup).toBeUndefined();
      h.setStyle('nature', {});
      expect(citationTexts(file.t).get(1)).toBe('1');
    }
  });
});

describe('fields in a heading, in the table of contents', () => {
  const withToc = (): DocText => {
    const t = doc([
      { text: OBJECT_CHAR, obj: 1 }, { text: '\nAldehyde (' }, { text: OBJECT_CHAR, obj: 2 }, { text: 'a)' }, { text: OBJECT_CHAR, obj: 3 }, { text: OBJECT_CHAR, obj: 9, rev: 'del|Researcher|2026-10-20T10:00:00Z' }, { text: OBJECT_CHAR, obj: 6 },
      { text: '\nReduction of ' }, { text: OBJECT_CHAR, obj: 4 }, { text: 'a to ' }, { text: OBJECT_CHAR, obj: 5 }, { text: ', ' }, { text: OBJECT_CHAR, obj: 7 }, { text: '\nBody' },
    ], { objects: {
      1: { kind: 'toc', levels: 3 }, 2: { kind: 'seq', name: 'Compound' }, 3: { kind: 'note', runs: [{ text: 'A note.' }] }, 4: { kind: 'ref', target: 2 }, 5: { kind: 'seq', name: 'Compound' },
      6: { kind: 'math', tex: 'x' }, 7: { kind: 'si', what: 'label', key: 'k', text: 'Table S1' }, 9: { kind: 'seq', name: 'Compound' },
    } });
    return { ...t, paras: [{}, { style: 'Heading1' }, { style: 'Heading2' }, {}] };
  };
  const NAMES = ['Aldehyde (1a)x', 'Reduction of 1a to 3, Table S1'];

  it('are listed as they show in the text (an equation too), without figures, note marks and deleted text', () => {
    expect(tocEntries(withToc()).map((e) => e.text)).toEqual(NAMES);
    const t = doc([{ text: OBJECT_CHAR, obj: 1 }], { objects: { 1: { kind: 'seq', name: 'Figure', hidden: true } }, paras: [{ style: 'Heading1' }] });
    expect(tocEntries({ ...t, paras: [{ style: 'Heading1' }] })).toEqual([]);
  });

  it('are listed without a raised citation, which would read as part of the words', () => {
    const at = (sup: boolean, citeStyle: string) => tocEntries({ ...doc([{ text: 'Aldol reaction' }, { text: OBJECT_CHAR, obj: 1, ...(sup ? { sup } : {}) }], { objects: { 1: { kind: 'cite', refs: ['r-1'] } }, references: [{ ...blankRef('article', 'r-1'), title: 'Water' }], citeStyle }), paras: [{ style: 'Heading1' }] }).map((e) => e.text);
    expect(at(true, 'acs')).toEqual(['Aldol reaction']);
    expect(at(false, 'elsevier')).toEqual(['Aldol reaction[1]']);
  });

  it('are in the contents on the page and in a saved Word and RTF file', async () => {
    const t = withToc();
    const lay = new DocLayouter({ measure: (s, size) => s.length * size * 0.5, drawingSize: () => ({ w: 10, h: 10 }) }).layout(t);
    const lines = lay.text.lines.map((l) => l.pieces.map((p) => p.text).join(''));
    for (const n of NAMES) expect(lines.some((l) => l.includes(`${n}..`) && l.includes('...'))).toBe(true);
    const bytes = await writeDocx(t, { async picture() { return { png: new Uint8Array(), w: 1, h: 1 }; }, async svgToPng() { return new Uint8Array(); } });
    const xml = strFromU8(unzipSync(bytes)['word/document.xml']).replace(/<[^>]*>/g, '');
    for (const n of NAMES) expect(xml).toContain(n);
    const rtf = await writeRtf(t, { async picture() { return { png: new Uint8Array(), w: 1, h: 1 }; } } as never);
    // (an RTF file has the text with its changes accepted, so without the compound marked deleted)
    expect(new TextDecoder().decode(rtf as never)).toContain('Reduction of 1a to 2, Table S1\\tab');
  });
});

describe('Mark Citation with Mark All', () => {
  const cited = { short: 'Brown', long: 'B. v. Board of Education, 347 U.S. 483 (1954)', cat: 1 };

  it('marks the citation selected too, which may not hold the short form', () => {
    const t = text('See B. v. Board of Education, 347 U.S. 483 (1954).\nNothing here.\nAs held in Brown.');
    const { t: got, count } = markAuthority(t, 0, cited, true);
    expect(count).toBe(2);
    expect(authorities(got)).toEqual([{ ...cited, paras: [0, 2], ends: [undefined, undefined] }]);
    expect(got.paras[0].ta?.[0].long).toBe(cited.long);
    // (found nowhere: the one selected is still marked, once)
    expect(markAuthority(t, 0, { ...cited, short: 'Smith' }, true).count).toBe(1);
    expect(markAuthority(got, 0, cited, true).count).toBe(0);
    expect(markAuthority(t, 2, cited, true).count).toBe(1);
  });
});

describe('an index with its page numbers at the right', () => {
  it('keeps the bold and italic of each page, and the italic See', () => {
    const items: ListItem[] = [
      { level: 1, text: 'Aldol', pages: [{ label: '2' }, { label: '3', bold: true }, { label: '5', italic: true }], see: 'See Enolates', paras: [0] },
      { level: 1, text: 'Ylide', pages: [{ label: 'passim', italic: true }], paras: [0] },
      { level: 1, text: 'Zinc', pages: [], see: 'See Metals', paras: [0] },
    ];
    const lines = listLines(items, newDocument().styles.Normal, 1, 400, (s, size) => s.length * size * 0.5, '', true);
    const right = lines.map((l) => l.pieces.filter((p) => p.decor && !p.text.startsWith('.')));
    expect(right.map((ps) => ps.map((p) => [p.text, p.style.trim()]))).toEqual([
      [['2, ', ''], ['3', 'bold'], [', ', ''], ['5', 'italic'], ['; ', ''], ['See', 'italic'], [' Enolates', '']],
      [['passim', 'italic']],
      [['See', 'italic'], [' Metals', '']],
    ]);
    // each after the one before, the last ending at the right edge
    for (const ps of right) {
      ps.slice(1).forEach((p, i) => expect(p.x).toBeCloseTo(ps[i].x + ps[i].w, 6));
      expect(ps[ps.length - 1].x + ps[ps.length - 1].w).toBeCloseTo(400, 6);
    }
  });
});

describe('named brackets after \\left and \\right', () => {
  const measure = (s: string, size: number) => s.length * size * 0.5;
  const box = (tex: string) => layoutMath(tex, 12, 'serif', measure);
  const paths = (tex: string) => box(tex).items.filter((i) => i.k === 'path').length;
  const texts = (tex: string) => box(tex).items.flatMap((i) => (i.k === 'text' ? [i.s] : []));
  const ends = (tex: string) => /<m:begChr m:val="(.*?)"\/><m:endChr m:val="(.*?)"\/>/.exec(toOmml(tex))!.slice(1);

  it('are drawn, and saved as Word\'s own brackets', () => {
    for (const [tex, open, close] of [['\\left\\lfloor x \\right\\rfloor', '⌊', '⌋'], ['\\left\\lceil x \\right\\rceil', '⌈', '⌉'], ['\\left\\lvert x \\right\\rvert', '|', '|'], ['\\left\\lbrack x \\right\\rbrack', '[', ']'], ['\\left< x \\right>', '⟨', '⟩']]) {
      expect(ends(tex)).toEqual([open, close]);
      expect(paths(tex)).toBe(2);
    }
    expect(paths('\\left\\Vert x \\right\\rVert')).toBe(4);
    expect(mathProblems('\\left\\lfloor x \\right\\rceil').unknown).toEqual([]);
  });

  it('are kept, and drawn, when read from a Word file', () => {
    const omml = (a: string, b: string) => new DOMParser().parseFromString(`<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:d><m:dPr><m:begChr m:val="${a}"/><m:endChr m:val="${b}"/></m:dPr><m:e><m:r><m:t>x</m:t></m:r></m:e></m:d></m:oMath>`, 'application/xml').documentElement;
    for (const [a, b] of [['⌊', '⌋'], ['⌈', '⌉'], ['⟦', '⟧'], ['/', '\\'], ['{', '|'], ['', '⟩']]) {
      const tex = ommlToTex(omml(a, b));
      expect(ends(tex)).toEqual([a, b]);
      const drawn = paths(tex) + texts(tex).filter((s) => s === a || s === b).length;
      expect(drawn).toBe(a ? 2 : 1);
    }
  });

  it('are shown as typed when not known', () => {
    expect(texts('\\left\\lwhat x \\right)').join('')).toBe('\\lwhatx');
    expect(ends('\\left( x \\right\\rwhat')).toEqual(['(', '']);
    expect(mathText('\\left( x \\right\\rwhat')).toBe('(x\\rwhat');
    expect(mathText('\\left. x \\right|')).toBe('x|');
  });
});

describe('copying in the Original view', () => {
  it('gives the words the look they had before it was changed', () => {
    const was: TextRun[] = [{ text: 'crude product' }];
    const runs = trackFormatting(was, rt.applyStyle(was, 0, 5, { bold: true }), 0, 5, { author: 'Researcher', date: opts.date! });
    const t = { runs, paras: [{}] };
    expect(shownOnly(t, { mode: 'original' }).runs).toEqual(was);
    const added = { runs: [...runs, { text: ' (dry)', rev: 'ins|Researcher|2026-10-20T10:00:00Z' }], paras: [{}] };
    expect(shownOnly(added, { mode: 'original' }).runs).toEqual(was);
    // (the other views show the new look)
    for (const mode of ['all', 'simple', 'none'] as const) expect(shownOnly(t, { mode }).runs[0].bold).toBe(true);
  });
});
