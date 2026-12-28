// @vitest-environment jsdom
//
// Document fixes from one round of findings (each describe block names what was wrong). Those that
// need the document window are in c-doc-sweep-2576-ui.test.ts.

import { describe, expect, it } from 'vitest';
import * as rt from '../src/richtext';
import type { TableData, TextRun } from '../src/model';
import { fieldTexts, newDocument, objectRun, runStyleOf, type DocObject, type DocText } from '../src/document/document';
import { DocLayouter } from '../src/document/doc-layout';
import { cellsWith } from './c-doc-sweep-2576-harness';
import { mergeBlock, tableToText, textToTable } from '../src/document/table-convert';
import { decideEverywhere, keepDeleted, revText } from '../src/document/revisions';
import { searchDocument } from '../src/document/navigation';
import { parseBibtex } from '../src/document/references';
import { mathText, ommlToTex } from '../src/document/math';
import { DocFile } from '../src/document/doc-file';
import { proposeFigures } from '../src/ui/doc-figure-offer';
import { figureFor, pictureBack } from '../src/ui/doc-make-editable';
import { findIssues } from '../src/text/chemtext';

const by = (kind: 'ins' | 'del') => revText({ kind, author: 'Researcher', date: '2026-12-16T10:00:00Z' });
const make = (runs: TextRun[], objects: Record<number, DocObject> = {}, paras = rt.plainText(runs).split('\n').map(() => ({}))): DocText => ({ ...newDocument(), runs, objects, paras });
const plain = (t: DocText) => rt.plainText(t.runs);

describe('Convert Table to Text for a table put in with changes tracked', () => {
  const t = make([{ text: 'Before\n' }, { ...objectRun(1), rev: by('ins') }, { text: '\nAfter' }], { 1: cellsWith(['Alkene', 'Yield'], ['2a', '85%']) });
  it('leaves text that Reject All takes away and Accept All keeps', () => {
    const got = tableToText(t, 1, 'tab')!.t;
    expect(plain(got)).toContain('Alkene\tYield\n2a\t85%');
    expect(plain(decideEverywhere(got, false))).not.toMatch(/Alkene|85%/);
    expect(plain(decideEverywhere(got, true))).toContain('Alkene\tYield\n2a\t85%');
  });
  it('of a deleted table keeps what someone else had put in or deleted in it as it was', () => {
    const other = (kind: 'ins' | 'del') => revText({ kind, author: 'Reviewer', date: '2026-12-15T10:00:00Z' });
    const o = cellsWith(['one']) as { kind: 'table'; table: TableData };
    o.table.rows[0][0].runs = [{ text: 'one' }, { text: ' more', rev: other('ins') }, { text: ' old', rev: other('del') }];
    const got = tableToText(make([{ text: 'Before\n' }, { ...objectRun(1), rev: by('del') }, { text: '\nAfter' }], { 1: o as never }), 1, 'tab')!.t;
    expect(plain(decideEverywhere(got, false))).toBe('Before\none old\nAfter');
    expect(plain(decideEverywhere(got, true))).not.toMatch(/one|more|old/);
  });
  it('and a table inside a cell, put in on its own', () => {
    const o = cellsWith(['Outer', '']) as { kind: 'table'; table: TableData };
    o.table.rows[0][1].runs = [{ ...objectRun(2), rev: by('ins') }];
    const got = tableToText(make([objectRun(1)], { 1: o as never, 2: cellsWith(['Inner']) }), 1, 'tab')!.t;
    expect(plain(got)).toContain('Inner');
    expect(plain(decideEverywhere(got, false))).not.toContain('Inner');
  });
  it('of a deleted table leaves what someone else had deleted in it theirs', () => {
    const theirs = revText({ kind: 'del', author: 'Reviewer', date: '2026-12-15T10:00:00Z' }), o = cellsWith(['one']) as { kind: 'table'; table: TableData };
    o.table.rows[0][0].runs = [{ text: 'one' }, { text: ' old', rev: theirs }];
    const got = tableToText(make([{ ...objectRun(1), rev: by('del') }, { text: '\nAfter' }], { 1: o as never }), 1, 'tab')!.t;
    expect(got.runs.find((r) => r.text === ' old')?.rev).toBe(theirs);
    expect(got.runs.find((r) => r.text === 'one')?.rev).toBe(by('del'));
  });
  it('keeps the comment on an inserted table whose only text was deleted', () => {
    const o = cellsWith(['']) as { kind: 'table'; table: TableData };
    o.table.rows[0][0].runs = [{ text: 'gone', rev: by('del') }];
    const got = tableToText(make([{ text: 'Before\n' }, { ...objectRun(1), rev: by('ins'), cmt: '5' }, { text: '\nAfter' }], { 1: o as never }), 1, 'tab')!.t;
    expect(plain(got)).toBe('Before\n\nAfter');
    expect(got.runs.some((r) => r.cmt === '5')).toBe(true);
  });
  it('and a table made from text of which only the first words were inserted is not itself an insertion', () => {
    const t = make([{ text: 'New', rev: by('ins') }, { text: ' alkene\t85%' }]), got = textToTable(t, 0, plain(t).length, { cols: 2, sep: 'tab', width: 400 } as never)!;
    expect(got.t.runs.find((r) => r.obj !== undefined)?.rev).toBeUndefined();
    const back = plain(tableToText(decideEverywhere(got.t, false), (got as { id: number }).id, 'tab')!.t);
    expect(back).toContain(' alkene\t85%');
    expect(back).not.toContain('New');
    // (all of it inserted, the table is too)
    const all = make([{ text: 'New alkene\t85%', rev: by('ins') }]);
    expect(textToTable(all, 0, plain(all).length, { cols: 2, sep: 'tab', width: 400 } as never)!.t.runs.find((r) => r.obj !== undefined)?.rev).toBe(by('ins'));
  });
});

describe('a character outside the first 65,536 as the separator of a table', () => {
  // (U+1F9EA, a test tube)
  const tube = '\u{1F9EA}';
  it('is used whole both ways', () => {
    const t = make([{ text: `THF${tube}66 \u00b0C\nDCM${tube}40 \u00b0C` }]);
    const got = textToTable(t, 0, t.runs[0].text.length, { cols: 2, sep: { other: tube }, width: 400 } as never)!;
    const table = Object.values(got.t.objects).find((o) => o.kind === 'table') as { table: TableData };
    expect(table.table.rows.map((r) => r.map((c) => rt.plainText(c.runs)))).toEqual([['THF', '66 \u00b0C'], ['DCM', '40 \u00b0C']]);
    expect(plain(tableToText(got.t, (got as { id: number }).id, { other: tube })!.t)).toContain(`THF${tube}66 \u00b0C`);
  });
});

describe('Merge Cells with an index entry or a citation in an empty cell', () => {
  it('keeps them with the text', () => {
    const table = (cellsWith(['', 'Alkenes']) as { table: TableData }).table;
    table.rows[0][0].paras = [{ xe: ['Olefins'], ta: [{ long: 'Example v. Example', cat: 1 }], marks: ['start'] } as never];
    const merged = mergeBlock(table, { r0: 0, c0: 0, r1: 0, c1: 1 }).rows[0][0];
    expect(rt.plainText(merged.runs)).toBe('Alkenes');
    expect(merged.paras?.[0]).toMatchObject({ xe: ['Olefins'], ta: [{ long: 'Example v. Example', cat: 1 }], marks: ['start'] });
  });
});

describe('the chemistry check of a sulfate with an en dash for its minus', () => {
  // (the sulfate ion is SO4 2-: IUPAC Red Book 2005, Table IX)
  it('leaves the raised 2 of its charge as it is', () => {
    const text = 'SO42\u2013';
    const look = (i: number) => ({ pos: i === 2 ? 'sub' as const : i > 2 ? 'sup' as const : 'base' as const, italic: false });
    expect(findIssues(text, look).filter((x) => x.start <= 3 && x.end > 3)).toEqual([]);
  });
  it('takes a dash after a neutral compound for a dash', () => {
    // (beta-cyclodextrin, C42H70O35, PubChem CID 444041, and a perfluorododecyl chain)
    for (const text of ['C42H70O35\u2013 a cyclic sugar', 'C12F25\u2013(CH2)2OH']) {
      const got = findIssues(text, () => ({ pos: 'base', italic: false }));
      expect([text, got.length > 0, got.some((x) => /[\u2070-\u207e\u00b2\u00b3\u00b9]/.test(x.fixed ?? ''))]).toEqual([text, true, false]);
    }
  });
});

describe('a page number field in a table that goes over several pages', () => {
  it('shows the page of its own row', () => {
    const measure = (s: string, size: number) => s.length * size * 0.5;
    const look = runStyleOf(newDocument().styles.Normal);
    const rows = Array.from({ length: 90 }, (_, i) => [`Row ${i + 1}`]);
    const o = cellsWith(...rows) as { kind: 'table'; table: TableData };
    o.table.rows[0][0].runs = [{ ...look, text: 'Page ' }, objectRun(2, look)];
    o.table.rows[89][0].runs = [{ ...look, text: 'Page ' }, objectRun(3, look)];
    const t = make([{ ...look, text: 'Table\n' }, objectRun(1, look)], { 1: o as never, 2: { kind: 'field', code: 'page' } as never, 3: { kind: 'field', code: 'page' } as never });
    const layouter = new DocLayouter({ measure, drawingSize: () => ({ w: 10, h: 10 }) });
    const lay = layouter.layout(t);
    expect(lay.pages.length).toBeGreaterThan(1);
    expect(lay.fields.get(2)).toBe('1');
    expect(lay.fields.get(3)).toBe(String(lay.pages.length));
    // (without pages, as before a layout: 1)
    expect(fieldTexts(t).get(3)).toBe('1');
  });
});

describe('braces in the plain words of a Word equation', () => {
  const NS = 'xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"';
  const tex = (pr: string, words = '13C{1H}') => ommlToTex(new DOMParser().parseFromString(`<m:oMath ${NS}><m:r><m:rPr>${pr}</m:rPr><m:t>${words}</m:t></m:r><m:r><m:t>+y</m:t></m:r></m:oMath>`, 'text/xml').documentElement as never);
  it('are kept', () => {
    expect(tex('<m:nor/>')).toBe('\\text{13C\\{1H\\}}+y');
    // (a backslash before a brace doesn't take the rest of the equation into the words)
    expect(mathText(tex('<m:nor/>', 'a\\{b'))).toBe('a\\{b + y');
    expect(tex('<m:sty m:val="p"/>')).toBe('\\mathrm{13C\\{1H\\}}+y');
  });
});

describe('a BibTeX file with an entry inside a comment', () => {
  const entry = (key: string) => `@article{${key}, title={A paper on ${key}}, author={Doe, Jane}, year={2021}}`;
  it('brings in only the entries outside it', () => {
    const titles = (s: string) => parseBibtex(s).map((r) => r.title);
    expect(titles(`@comment{ ${entry('old')} }\n${entry('new')}`)).toEqual(['A paper on new']);
    expect(titles(`@string{acs = {ACS}}\n@preamble{ "{x}" }\n${entry('new')}`)).toEqual(['A paper on new']);
    expect(titles(`@comment{ never closed\n@comment{ ${entry('old')} }\n${entry('new')}`)).toEqual(['A paper on new']);
    // (in round brackets too, and with a brace that is only text)
    expect(titles(`@comment(${entry('old')})\n@string(acs = "ACS")\n${entry('new')}`)).toEqual(['A paper on new']);
    expect(titles(`@comment{ a \\} ${entry('old')} }\n${entry('new')}`)).toEqual(['A paper on new']);
    expect(titles(`From jdoe@example (home)\n${entry('new')}`)).toEqual(['A paper on new']);
    // (a comment never closed doesn't take the rest with it)
    expect(titles(`@comment{ note\n${entry('new')}`)).toEqual(['A paper on new']);
  });
});

describe('Find in the navigation pane with a deleted table', () => {
  const t = (rev?: string) => make([{ text: 'toluene\n' }, { ...objectRun(1), ...(rev ? { rev } : {}) }, { text: '\n' }, { ...objectRun(2), ...(rev ? { rev } : {}) }],
    { 1: cellsWith(['toluene']), 2: { kind: 'textbox', runs: [{ text: 'toluene' }], w: 100 } as never });
  it('leaves out the words in it, and in a deleted text box', () => {
    expect(searchDocument(t(), 'toluene')).toHaveLength(3);
    expect(searchDocument(t(by('ins')), 'toluene')).toHaveLength(3);
    expect(searchDocument(t(by('del')), 'toluene')).toHaveLength(1);
    // (one deleted and put back in one change is still there)
    const back = make([{ ...objectRun(1), rev: by('del') }, { ...objectRun(1), rev: by('ins') }], { 1: cellsWith(['toluene']) });
    expect(searchDocument(back, 'toluene')).toHaveLength(1);
  });
  it('shows the same words round each find as before', () => {
    const long = `${'first words of a long paragraph '.repeat(4)}toluene ${'and what comes after it '.repeat(4)}`;
    const [hit] = searchDocument(make([{ text: `Line\n${long}\nLast` }]), 'toluene');
    expect(hit).toMatchObject({ before: '\u2026words of a long paragraph ', match: 'toluene', after: ' and what comes after it and\u2026' });
    expect(searchDocument(make([{ text: 'A\nin toluene now\nB' }]), 'toluene')[0]).toMatchObject({ before: 'in ', match: 'toluene', after: ' now' });
  });
});

describe('replacing many words round deleted text', () => {
  it('keeps the deleted letters and leaves the other edits whole', () => {
    const runs: TextRun[] = [{ text: 'teh a' }, { text: 'XX', rev: by('del') }, { text: 'b teh' }];
    expect(keepDeleted(runs, [{ start: 0, end: 3, text: 'the' }, { start: 9, end: 12, text: 'the' }])).toEqual([{ start: 0, end: 3, text: 'the' }, { start: 9, end: 12, text: 'the' }]);
    const cut = keepDeleted(runs, [{ start: 4, end: 8, text: 'ab' }]);
    expect(cut.every((e) => e.end <= 5 || e.start >= 7)).toBe(true);
  });
});

const amine = { atoms: [{ id: 1, element: 'C', x: 0, y: 0 }, { id: 2, element: 'N', x: 14.4, y: 0 }], bonds: [{ id: 3, a1: 1, a2: 2, order: 1, display: 'solid', dpos: 'auto' }], captions: [], arrows: [], shapes: [] };
const picture = { kind: 'picture' as const, href: 'data:image/png;base64,iVBORw0KGgo=', w: 100, h: 40 };

describe('Convert to Figures with structures made from pictures', () => {
  const side = (...from: boolean[]) => new DocFile(make([{ text: 'A ' }, ...from.map((_, i) => objectRun(i + 1, {}))],
    Object.fromEntries(from.map((p, i) => [i + 1, { kind: 'drawing', contents: amine, ...(p ? { fromPicture: { picture, at: { x: 0, y: 0, w: 15, h: 10 }, style: 'match' } } : {}) }])) as never));
  it('makes each a figure of its own, so each keeps its picture', () => {
    expect(proposeFigures(side(false, false))).toHaveLength(1);
    expect(proposeFigures(side(true, true))).toHaveLength(2);
    expect(proposeFigures(side(false, true))).toHaveLength(2);
  });
});

describe('Make Editable for a rotated picture', () => {
  it('makes the area as large as what the picture covers, with the picture in its middle', () => {
    const turned = { ...picture, rot: 90, float: { x: 50, y: 60, wrap: 'square' } } as never as Parameters<typeof figureFor>[0];
    const d = figureFor(turned, { w: 100, h: 40 }, 'match', null);
    expect(d.frame).toEqual({ x: 0, y: 0, w: 40, h: 100 });
    expect(d.fromPicture!.at).toEqual({ x: -30, y: 30, w: 100, h: 40 });
    // (the middle of the page area stays where it was)
    expect([d.float!.x + 20, d.float!.y + 50]).toEqual([100, 80]);
    expect(pictureBack(d)).toMatchObject({ rot: 90 });
    // (nor where the area is wider than the text, and shown smaller: 200 points of a picture 160 high, in a text 80 wide)
    const wide = figureFor(turned, { w: 20, h: 160 }, 'match', null, undefined, 80);
    expect([wide.float!.x + 40, wide.float!.y + 5]).toEqual([60, 140]);
    expect(figureFor(picture as never, { w: 100, h: 40 }, 'match', null).fromPicture!.at).toEqual({ x: 0, y: 0, w: 100, h: 40 });
  });
});
