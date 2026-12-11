// Document mode low-severity fixes (batch 888): typing, Word Count, chemistry proofing, Insert
// Symbol, a DOI's record, PDF links in headers, and Convert to Figures.

import { describe, expect, it } from 'vitest';
import { TextEditing } from '../src/text/editing';
import { afterTyping, DEFAULT_TYPING } from '../src/text/typing';
import { linkSpans } from '../src/links';
import { arialWidth } from '../src/text-metrics';
import { countDocument } from '../src/document/word-count';
import { ALL_MARKUP } from '../src/document/revisions';
import { findIssues, type CharLook } from '../src/text/chemtext';
import { searchSymbols, symbolInfo } from '../src/text/symbols';
import { fromCrossref } from '../src/document/references';
import { DocFile, figures } from '../src/document/doc-file';
import { recordPages } from '../src/document/doc-paint';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import { makeFigures, proposeFigures } from '../src/ui/doc-figure-offer';
import { structureDoc } from '../src/sheet/structure-doc';
import { Doc } from '../src/model';
import * as rt from '../src/richtext';

const measure = (t: string, s: number) => arialWidth(t, s, false);
const plain = (): CharLook => ({ pos: 'base', italic: false });

describe('Typing ▸ a web address made a link as it is typed', () => {
  it('is undone with the caret back where it was, not the address selected', () => {
    const ed = new TextEditing({ runs: [{ text: '' }], justify: 'left' }, { size: 10 }, measure, 10);
    let clock = 0;
    ed.now = () => (clock += 2000);
    ed.onTyped = (t) => afterTyping(ed, t, DEFAULT_TYPING);
    for (const ch of 'see www.example.org ') ed.type(ch);
    expect(linkSpans(ed.t.runs)).toHaveLength(1);
    ed.undo();
    expect(linkSpans(ed.t.runs)).toHaveLength(0);
    // (the caret after the space typed, nothing selected: the next key doesn't replace the address)
    expect([ed.anchor, ed.focus]).toEqual([20, 20]);
  });
});

describe('Typing ▸ a replacement with Track Changes on', () => {
  it('formats the new word, not reading the deleted word before it as part of it', () => {
    const ed = new TextEditing({ runs: [{ text: 'dried over mgso4' }], justify: 'left' }, { size: 10 }, measure, 10);
    ed.track = () => ({ author: 'Researcher', date: '2026-01-01T00:00:00Z' });
    ed.now = () => 0;
    ed.select(16, 16);
    ed.onTyped = (t) => afterTyping(ed, t, { ...DEFAULT_TYPING, replacements: [['mgso4', 'MgSO4']] });
    ed.type(' ');
    // the typed word stays as deleted text, the replacement follows it, and its 4 goes down
    expect(ed.text).toBe('dried over mgso4MgSO4 ');
    expect(ed.t.runs.filter((r) => r.sub).map((r) => r.text)).toEqual(['4']);
    expect(ed.t.runs.find((r) => r.sub)?.rev?.startsWith('ins')).toBe(true);
  });
});

describe('Review ▸ Word Count with tracked changes', () => {
  const del = 'del|Researcher|2026-01-01T00:00:00Z';
  const t = { runs: [{ text: 'one two ' }, { text: 'three four', rev: del }], objects: {} } as Pick<DocText, 'runs' | 'objects'>;
  it('leaves out deleted text in Simple Markup and No Markup, as Word does', () => {
    expect(countDocument(t, false, undefined, { mode: 'simple' }).words).toBe(2);
    expect(countDocument(t, false, undefined, { mode: 'none' }).words).toBe(2);
    expect(countDocument(t, false, [0, 18], { mode: 'simple' }).words).toBe(2);
  });
  it('still counts it in All Markup, where it shows', () => {
    expect(countDocument(t, false, undefined, ALL_MARKUP).words).toBe(4);
  });
});

describe('Chemistry proofing ▸ a deuterated solvent written d6-DMSO', () => {
  it('is flagged when it isn\'t formatted, with the italic d and the digit down as its fix', () => {
    const got = findIssues('in d6-DMSO and d8-THF', plain);
    expect(got.map((i) => [i.kind, i.fixed])).toEqual([['solvent', 'd₆-DMSO'], ['solvent', 'd₈-THF']]);
    expect(got[0].edits).toEqual([{ start: 3, end: 4, italic: true }, { start: 4, end: 5, pos: 'sub' }]);
  });
  it('is flagged written with a non-breaking hyphen too, either way round', () => {
    const got = findIssues('in d6\u2011DMSO and DMSO\u2011d6', plain);
    expect(got.map((i) => [i.kind, i.fixed])).toEqual([['solvent', 'd₆\u2011DMSO'], ['solvent', 'DMSO\u2011d₆']]);
  });
  it('is left alone once formatted', () => {
    expect(findIssues('in d6-DMSO', (i) => (i === 3 ? { pos: 'base', italic: true } : i === 4 ? { pos: 'sub', italic: false } : plain()))).toEqual([]);
  });
});

describe('Chemistry proofing ▸ the message for a solvent written as a formula', () => {
  it('says subscripts only, with no italic d, for CDCl3, D2O and C6D6', () => {
    for (const s of ['CDCl3', 'D2O', 'C6D6']) expect(findIssues(`in ${s}`, plain)[0].message).toBe('Deuterated solvent without subscripts');
    // (a name with -d still asks for the italic d)
    expect(findIssues('in DMSO-d6', plain)[0].message).toMatch(/italic d/);
  });
});

describe('Insert Symbol ▸ searching for lambda', () => {
  it('finds the capital Λ as well as λ', () => {
    const got = searchSymbols('lambda').map((s) => s.ch);
    expect(got).toContain('λ');
    expect(got).toContain('Λ');
    // (Unicode's own spelling still finds them)
    expect(searchSymbols('lamda').map((s) => s.ch)).toContain('Λ');
  });
});

describe('Insert Symbol ▸ a symbol\'s name as shown', () => {
  it('is its name, without the words it is also found by', () => {
    expect(symbolInfo('✓').name).toBe('check mark');
    expect(symbolInfo('λ').name).toBe('lambda');
    expect(symbolInfo('↺').name).toBe('counterclockwise open circle arrow');
    // (found by them still)
    expect(searchSymbols('tick').map((s) => s.ch)).toContain('✓');
    expect(searchSymbols('wavelength').map((s) => s.ch)).toContain('λ');
  });
});

describe('References ▸ a DOI\'s record with a character number past Unicode', () => {
  it('reads the record, leaving that number as written', () => {
    const r = fromCrossref({ type: 'journal-article', title: ['Odd &#x110000; and &#1114112; then &#x3b1;'], DOI: '10.1000/xyz' });
    expect(r.title).toBe('Odd &#x110000; and &#1114112; then α');
  });
  it('leaves NUL and a lone surrogate half as written too', () => {
    const r = fromCrossref({ type: 'journal-article', title: ['Odd &#0; and &#xD800; then &#955;'], DOI: '10.1000/xyz' });
    expect(r.title).toBe('Odd &#0; and &#xD800; then λ');
  });
});

describe('PDF ▸ a link in a header', () => {
  it('is a link in the PDF, as one in the text is', () => {
    const d = newDocument();
    const t: DocText = { ...d, runs: [{ text: 'Body' }], paras: [{}], hf: { ...d.hf, bodies: { header: { runs: [{ text: 'See ' }, { text: 'example.org', link: 'https://example.org/' }] } } } };
    const f = new DocFile(t);
    const pages = recordPages(f.t, f.layout(), () => null);
    expect(pages[0].links?.map((l) => l.uri)).toEqual(['https://example.org/']);
  });
  it('is a link in the PDF in a text box in the header too', () => {
    const d = newDocument();
    const box = { kind: 'textbox', w: 120, float: { wrap: 'front', x: 0, y: 0 }, runs: [{ text: 'example.com', link: 'https://example.com/' }] };
    const t = { ...d, runs: [{ text: 'Body' }], paras: [{}], objects: { 9: box }, hf: { ...d.hf, bodies: { header: { runs: [{ text: 'See ' }, objectRun(9, {})] } } } } as unknown as DocText;
    const f = new DocFile(t);
    const pages = recordPages(f.t, f.layout(), () => null);
    expect(pages[0].links?.map((l) => l.uri)).toEqual(['https://example.com/']);
  });
});

describe('Convert to Figures ▸ a structure with a label longer on one side', () => {
  it('keeps the structure where the page showed it when grouped with the one before', async () => {
    // a carbon chain, then an ester carbon labelled CO2Et (its label reaching right of the atom)
    const chain = new Doc();
    chain.edit('draw', () => { let a = chain.addAtom(0, 0); for (let i = 1; i < 3; i++) { const b = chain.addAtom(i * 17, i % 2 ? -10 : 0); chain.addBond(a.id, b.id); a = b; } });
    const ester = new Doc();
    ester.edit('draw', () => { ester.addAtom(0, 0, 6, { label: 'CO2Et' }); });
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const t: DocText = { ...d, runs: rt.normalizeRuns([objectRun(1, n), { ...n, text: ' ' }, objectRun(2, n)]), paras: [paraFromStyle(d.styles.Normal, {})], objects: { 1: { kind: 'drawing', contents: chain.contents() }, 2: { kind: 'drawing', contents: ester.contents() } } };
    const f = new DocFile(t);
    const lay = f.layout();
    const [p1, p2] = [1, 2].map((id) => lay.objects.find((o) => o.id === id)!);
    const style = t.drawingStyle;
    const box1 = figures.record(chain.contents(), style).pic!.box, box2 = figures.record(ester.contents(), style).pic!.box;
    // (the label reaches further right than left: the drawn picture's middle is not the atom's)
    expect(Math.abs((box2.x1 + box2.x2) / 2)).toBeGreaterThan(1);
    const k = p1.w / (box1.x2 - box1.x1);
    const want = box1.x1 + (p2.x + p2.w / 2 - p1.x) / k;
    const ps = proposeFigures(f);
    expect(ps.map((p) => p.ids)).toEqual([[1, 2]]);
    const out = await makeFigures(f, ps);
    const o = out.objects[1];
    if (o.kind !== 'drawing') throw new Error('not a drawing');
    const merged = structureDoc(o.contents, style);
    const ea = [...merged.atoms.values()].find((a) => a.label === 'CO2Et')!;
    // the ester's drawn picture is centred where the page showed it
    expect(ea.x + (box2.x1 + box2.x2) / 2).toBeCloseTo(want, 1);
  });
});
