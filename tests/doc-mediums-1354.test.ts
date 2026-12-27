// @vitest-environment jsdom
//
// Document mode fixes from one batch of review findings (each describe block names what was wrong).

import { describe, it, expect } from 'vitest';
import { DocLayouter } from '../src/document/doc-layout';
import { newDocument, noteStyle, objectRun, paraFromStyle, runStyleOf, type DocObject, type DocText } from '../src/document/document';
import { decide, revText } from '../src/document/revisions';
import { TextEditing } from '../src/text/editing';
import { askLink } from '../src/ui/links-ui';
import { tocMark } from '../src/document/toc';
import { chargeDigitEdits, chargeNote } from '../src/text/charge-digits';
import { findIssues, type CharLook } from '../src/text/chemtext';
import { plainHf } from '../src/document/hf-bodies';
import { caretPos, placeAt } from '../src/text/layout';
import { hiddenParas, newOutline } from '../src/document/doc-views';
import { textToTable } from '../src/document/table-convert';
import { sectionsOf } from '../src/document/sections';
import * as rt from '../src/richtext';
import type { ParaStyle, TableData, TextRun } from '../src/model';
import { bibliography, blankRef, citationTexts, piecesText, type Reference } from '../src/document/references';
import { docHolder } from '../src/ui/ref-holders';
import type { DocFile } from '../src/document/doc-file';

const measure = (t: string, s: number) => t.length * s * 0.5;
const layouter = () => new DocLayouter({ measure, drawingSize: () => ({ w: 10, h: 10 }) });
const rev = (kind: 'ins' | 'del') => revText({ kind, author: 'Researcher', date: '2026-12-16T10:00:00Z' });

describe('endnotes a tracked change deleted', () => {
  /** Two paragraphs, each ending in an endnote's number; the first number is a tracked deletion. */
  function doc(): DocText {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const ns = runStyleOf(noteStyle(d));
    const objects: Record<number, DocObject> = {
      1: { kind: 'note', end: true, runs: [{ ...ns, text: 'Deleted endnote.' }] },
      2: { kind: 'note', end: true, runs: [{ ...ns, text: 'Kept endnote.' }] },
    };
    const runs: TextRun[] = [{ ...n, text: 'First.' }, { ...objectRun(1, { ...n, sup: true }), rev: rev('del') }, { ...n, text: '\nSecond.' }, objectRun(2, { ...n, sup: true })];
    const N: ParaStyle = paraFromStyle(d.styles.Normal, {});
    return { ...d, runs: rt.normalizeRuns(runs), paras: [N, N], objects };
  }
  it('No Markup leaves the deleted endnote out; All Markup still shows it', () => {
    const L = layouter();
    L.review = { mode: 'none' };
    const none = L.layout(doc());
    expect(none.notes.has(1)).toBe(false);
    expect(none.notes.has(2)).toBe(true);
    const A = layouter();
    A.review = { mode: 'all' };
    expect(A.layout(doc()).notes.has(1)).toBe(true);
  });
});

describe('changing a link\'s text with Track Changes on', () => {
  const make = (text: string) => {
    const ed = new TextEditing({ runs: [{ text }], justify: 'left' }, { size: 10 }, (s, z) => s.length * z * 0.5, 10);
    ed.track = () => ({ author: 'Researcher', date: '2026-12-16T10:00:00Z' });
    return ed;
  };
  it('marks the old text deleted and the new text inserted, so Reject puts the old text back', () => {
    const ed = make('Add 5 mg now');
    ed.select(4, 8);
    ed.setLink('https://example.com', '50 mg');
    expect(ed.text).toBe('Add 5 mg50 mg now');
    expect(ed.t.runs.filter((r) => r.rev).map((r) => [r.rev!.split('|')[0], r.text])).toEqual([['del', '5 mg'], ['ins', '50 mg']]);
    expect(ed.t.runs.find((r) => r.text === '50 mg')?.link).toBe('https://example.com');
    expect(rt.plainText(decide(ed.t, false).runs)).toBe('Add 5 mg now');
    expect(rt.plainText(decide(ed.t, true).runs)).toBe('Add 50 mg now');
  });
  it('a link typed at the caret is a tracked insertion', () => {
    const ed = make('See ');
    ed.setCaret(4);
    ed.setLink('https://example.com', 'here');
    expect(ed.text).toBe('See here');
    expect(rt.plainText(decide(ed.t, false).runs)).toBe('See ');
  });
  it('after a tracked change of the link\'s text, is judged against the text as it reads (outside review)', () => {
    const changed = () => {
      const ed = make('');
      const L = { link: 'https://example.org/a' };
      ed.t = { ...ed.t, runs: [{ text: 'Add ' }, { ...L, text: 'A', rev: rev('del') }, { ...L, text: 'B', rev: rev('ins') }, { text: ' now' }] };
      ed.select(4, 6);
      return ed;
    };
    // asked for the deleted and new text run together: that is a change of what it reads
    const a = changed();
    a.setLink('https://example.org/b', 'AB');
    expect(rt.plainText(decide(a.t, true).runs)).toBe('Add AB now');
    // asked for the text as it reads: only the address changes, the tracked change kept
    const b = changed();
    b.setLink('https://example.org/b', 'B');
    expect(rt.plainText(decide(b.t, false).runs)).toBe('Add A now');
    expect(rt.plainText(decide(b.t, true).runs)).toBe('Add B now');
    expect(b.t.runs.find((r) => r.text === 'B')?.link).toBe('https://example.org/b');
  });
});

describe('Convert Text to Table over a section break', () => {
  it('keeps the section that started inside the text for the text after the table', () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const N: ParaStyle = paraFromStyle(d.styles.Normal, {});
    const wide = { ...d.page, w: 842, h: 595 };
    const hf = { ...d.hf, header: ['', 'Landscape part', ''] as [string, string, string] };
    const t: DocText = {
      ...d, runs: [{ ...n, text: 'Intro\nA\tB\nC\tD\nAfter' }],
      paras: [N, N, { ...N, section: { kind: 'nextPage', page: wide, hf } }, N],
    };
    expect(sectionsOf(t).map((s) => s.page.w)).toEqual([d.page.w, 842]);
    const got = textToTable(t, 1, 2, { sep: 'tab', width: 400 }).t;
    const secs = sectionsOf(got);
    expect(secs).toHaveLength(2);
    expect(secs[1].page.w).toBe(842);
    expect(secs[1].hf.header[1]).toBe('Landscape part');
  });
  it('keeps what a later break in the text had from an earlier one: page setup, its own Different First Page (outside review)', () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const N: ParaStyle = paraFromStyle(d.styles.Normal, {});
    const wide = { ...d.page, w: 842, h: 595 };
    const hf = { ...d.hf, header: ['', 'Landscape part', ''] as [string, string, string] };
    const t: DocText = {
      ...d, runs: [{ ...n, text: 'Intro\nA\tB\nC\tD\nE\tF\nAfter' }],
      paras: [N, N, { ...N, section: { kind: 'nextPage', page: wide, hf, restart: 5 } }, { ...N, section: { kind: 'continuous', titlePg: true } }, N],
    };
    const before = sectionsOf(t)[2];
    expect(before.page.w).toBe(842);
    const secs = sectionsOf(textToTable(t, 1, 3, { sep: 'tab', width: 400 }).t);
    expect(secs).toHaveLength(2);
    expect(secs[1].page.w).toBe(842);
    // (the earlier break's page numbers starting again are its own: the last break carries on numbering, Claude review of the outside-review repair)
    expect(secs[1].restart).toBeUndefined();
    expect(secs[1].hf.header[1]).toBe('Landscape part');
    expect(secs[1].hf.firstPage).toBe(before.hf.firstPage);
    expect(secs[1].hf.firstPage).toBe(true);
  });
  it('keeps the page numbers starting again when the last break in the text starts them (Claude review of the outside-review repair)', () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const N: ParaStyle = paraFromStyle(d.styles.Normal, {});
    const t: DocText = {
      ...d, runs: [{ ...n, text: 'Intro\nA\tB\nC\tD\nE\tF\nAfter' }],
      paras: [N, N, { ...N, section: { kind: 'nextPage', restart: 5 } }, { ...N, section: { kind: 'nextPage', restart: 9 } }, N],
    };
    const secs = sectionsOf(textToTable(t, 1, 3, { sep: 'tab', width: 400 }).t);
    expect(secs).toHaveLength(2);
    expect(secs[1].restart).toBe(9);
  });
  it('gives a break just after the text the page setup and headers it had from the break inside (outside review)', () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const N: ParaStyle = paraFromStyle(d.styles.Normal, {});
    const wide = { ...d.page, w: 842, h: 595 };
    const hf = { ...d.hf, header: ['', 'Landscape part', ''] as [string, string, string] };
    const t: DocText = {
      ...d, runs: [{ ...n, text: 'Intro\nA\tB\nC\tD\nAfter' }],
      paras: [N, N, { ...N, section: { kind: 'nextPage', page: wide, hf } }, { ...N, section: { kind: 'nextPage', titlePg: true } }],
    };
    const before = sectionsOf(t)[2];
    const secs = sectionsOf(textToTable(t, 1, 2, { sep: 'tab', width: 400 }).t);
    expect(secs).toHaveLength(2);
    expect(secs[1].page.w).toBe(842);
    expect(secs[1].hf.header[1]).toBe('Landscape part');
    expect(secs[1].hf.firstPage).toBe(before.hf.firstPage);
  });
});

describe('a vertically merged table cell near the foot of a page', () => {
  it('goes to the next page with all the rows it spans, so none of its text is cut off', () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const N: ParaStyle = paraFromStyle(d.styles.Normal, {});
    const table: TableData = {
      cols: [120, 120], head: 0, lines: 'grid',
      rows: [
        [{ runs: [{ text: 'Merged line one\nline two\nline three\nline four\nline five\nline six' }], rowSpan: 3 }, { runs: [{ text: 'a' }] }],
        [{ runs: [] }, { runs: [{ text: 'b' }] }],
        [{ runs: [] }, { runs: [{ text: 'c' }] }],
      ],
    };
    let split = 0;
    for (let k = 20; k < 60; k++) {
      const runs: TextRun[] = [{ ...n, text: 'Filler\n'.repeat(k) }, objectRun(1, n), { ...n, text: '\nAfter' }];
      const t: DocText = { ...d, runs: rt.normalizeRuns(runs), paras: Array(k + 2).fill(N), objects: { 1: { kind: 'table', table } } };
      const lay = layouter().layout(t);
      const tb = lay.tables.get(1)!;
      if (new Set(tb.rows.map((r) => r.page)).size > 1) split++;
    }
    expect(split).toBe(0);
  });
  it('takes its place and a Keep with Next caption above it to the page it goes to (outside review)', () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const N: ParaStyle = paraFromStyle(d.styles.Normal, {});
    const caption: ParaStyle = { ...N, keepNext: true };
    const table: TableData = {
      cols: [120, 120], head: 0, lines: 'grid',
      rows: [
        [{ runs: [{ text: 'Merged line one\nline two\nline three\nline four\nline five\nline six' }], rowSpan: 3 }, { runs: [{ text: 'a' }] }],
        [{ runs: [] }, { runs: [{ text: 'b' }] }],
        [{ runs: [] }, { runs: [{ text: 'c' }] }],
      ],
    };
    let moved = 0;
    for (let k = 20; k < 60; k++) {
      const runs: TextRun[] = [{ ...n, text: 'Filler\n'.repeat(k) + 'Table 1\n' }, objectRun(1, n), { ...n, text: '\nAfter' }];
      const t: DocText = { ...d, runs: rt.normalizeRuns(runs), paras: [...Array(k).fill(N), caption, N, N], objects: { 1: { kind: 'table', table } } };
      const lay = layouter().layout(t);
      const rowPage = lay.tables.get(1)!.rows[0].page;
      if (rowPage > 0) moved++;
      // the table's paragraph is on the page its first row is, and its caption with it
      expect(lay.paraTops[k + 1].page).toBe(rowPage);
      expect(lay.paraTops[k].page).toBe(rowPage);
    }
    expect(moved).toBeGreaterThan(0);
  });
});

describe('Outline view showing a level no heading has', () => {
  it('still has a line for the caret, so moving it does not fail', () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const N: ParaStyle = paraFromStyle(d.styles.Normal, {});
    const t: DocText = { ...d, runs: [{ ...n, text: 'Body one\nBody two' }], paras: [N, N] };
    const hidden = hiddenParas(t, { ...newOutline(), level: 1 });
    expect([...hidden]).toEqual([0, 1]);
    const lay = layouter().layout(t, { hidden, notesAtEnd: true });
    expect(lay.text.lines.length).toBeGreaterThan(0);
    expect(() => caretPos(lay.text, 3)).not.toThrow();
    expect(() => placeAt(lay.text, 10, 10)).not.toThrow();
  });
  it('puts that line above the endnotes listed after the text, not over their line (outside review)', () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const N: ParaStyle = paraFromStyle(d.styles.Normal, {});
    const t: DocText = { ...d, runs: rt.normalizeRuns([{ ...n, text: 'Body one' }, objectRun(1, { ...n, sup: true }), { ...n, text: '\nBody two' }]), paras: [N, N], objects: { 1: { kind: 'note', end: true, runs: [{ ...runStyleOf(noteStyle(d)), text: 'An endnote.' }] } } };
    const hidden = hiddenParas(t, { ...newOutline(), level: 1 });
    const lay = layouter().layout(t, { hidden, notesAtEnd: true });
    expect(lay.noteRules.length).toBe(1);
    const line = lay.text.lines[0];
    expect(line.y + line.descent).toBeLessThanOrEqual(lay.noteRules[0].y);
  });
});

describe('Raise Charge Digits and a count ending in 1', () => {
  it('leaves the 1 as part of the count (a charge of 1 has no digit)', () => {
    // (sucrose, C12H22O11: PubChem CID 5988; IUPAC Red Book 2005, IR-3.4: a charge of 1 is written as the sign alone)
    expect(chargeDigitEdits('C12H22O11+', () => false)).toEqual([]);
    // (sulfate, SO4 2-: PubChem CID 1117: the 2 is still raised with its sign)
    expect(chargeDigitEdits('SO42-', () => false).map((e) => e.start)).toEqual([3, 4]);
  });
});

describe('table of contents links after a paragraph is added above a heading', () => {
  it('go to the heading where it now is, not to the paragraph that was there', () => {
    const d = newDocument();
    const n = runStyleOf(d.styles.Normal);
    const N: ParaStyle = paraFromStyle(d.styles.Normal, {});
    const H: ParaStyle = paraFromStyle(d.styles.Heading1, {});
    const make = (extra: boolean): DocText => ({
      ...d,
      runs: rt.normalizeRuns([objectRun(1, n), { ...n, text: `\nIntro\n${extra ? 'Added\n' : ''}Results` }]),
      paras: extra ? [N, N, N, H] : [N, N, H],
      objects: { 1: { kind: 'toc', levels: 3 } },
    });
    const L = layouter();
    const links = (t: DocText) => {
      L.layout(t);
      const lay = L.layout(t);
      return lay.text.lines.filter((l) => l.block === 1).flatMap((l) => l.pieces.map((g) => g.link)).filter((x) => x);
    };
    expect(links(make(false))).toContain(`#${tocMark(2)}`);
    const after = links(make(true));
    expect(after).toContain(`#${tocMark(3)}`);
    expect(after).not.toContain(`#${tocMark(2)}`);
  });
});

describe('Edit Link on a link to a hidden bookmark', () => {
  it('keeps the link going to the bookmark when only the text is changed', async () => {
    (HTMLDialogElement.prototype as unknown as { showModal: () => void }).showModal = function (this: HTMLDialogElement) { this.open = true; };
    (HTMLDialogElement.prototype as unknown as { close: () => void }).close = function (this: HTMLDialogElement) { this.open = false; };
    document.body.replaceChildren();
    const got = askLink({ link: '#_Ref123456', text: 'Table 1', places: [{ link: '#_top', label: 'Top of the document' }, { link: '#Results', label: 'Results', depth: 1 }] });
    const d = document.querySelector<HTMLDialogElement>('dialog.link-dialog')!;
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    expect(await got).toEqual({ link: '#_Ref123456', text: 'Table 1' });
  });
});

describe('Plain Text for a header with a picture and fields (review of the fix above)', () => {
  const pic: DocObject = { kind: 'picture', src: 'data:image/png;base64,', w: 10, h: 10 };
  const doc = (runs: TextRun[], objects: Record<number, DocObject>): DocText => {
    const d = newDocument();
    return { ...d, props: { title: 'Example Title' }, objects: { 7: pic, ...objects }, hf: { ...d.hf, numbers: 'none', bodies: { header: { runs } } } };
  };
  it('keeps a title field as its text and the page number in its place, and leaves deleted text out', () => {
    const t = doc([objectRun(1, {}), objectRun(7, {}), { text: 'OLD', rev: rev('del') }, { text: '\tPage ' }, objectRun(2, {})], { 1: { kind: 'field', code: 'title' }, 2: { kind: 'field', code: 'page' } });
    const out = plainHf(t.hf, t, 400)!;
    expect(out.header).toEqual(['Example Title', 'Page', '']);
    expect(out.numbers).toBe('header-center');
    expect(out.bodies).toBeUndefined();
  });
  it('is not made plain when it would lose a date or the number of pages ("Page 1 of 3")', () => {
    const date = doc([{ text: 'Lab' }, objectRun(7, {}), { text: '\tPrinted ' }, objectRun(1, {})], { 1: { kind: 'field', code: 'date' } });
    expect(plainHf(date.hf, date, 400)).toBeNull();
    const of = doc([objectRun(7, {}), { text: '\tPage ' }, objectRun(1, {}), { text: ' of ' }, objectRun(2, {})], { 1: { kind: 'field', code: 'page' }, 2: { kind: 'field', code: 'numpages' } });
    expect(plainHf(of.hf, of, 400)).toBeNull();
  });
  it('is not made plain when it would freeze Above or Below, Bookmark Text or File Name (review of the repair)', () => {
    for (const code of ['abovebelow', 'ref', 'filename'] as const) {
      const t = doc([{ text: 'See ' }, objectRun(7, {}), objectRun(1, {})], { 1: { kind: 'field', code, target: 'Results' } });
      expect(plainHf(t.hf, t, 400), code).toBeNull();
    }
  });
  it('is not made plain when it has a second line or text after a third tab, rather than running them together', () => {
    const two = doc([objectRun(7, {}), { text: 'Left\tRight\nSecond line' }], {});
    expect(plainHf(two.hf, two, 400)).toBeNull();
    const four = doc([objectRun(7, {}), { text: 'A\tB\tC\tD' }], {});
    expect(plainHf(four.hf, four, 400)).toBeNull();
    // (an empty line or tab left at the end loses nothing)
    const end = doc([objectRun(7, {}), { text: 'A\tB\tC\t\n' }], {});
    expect(plainHf(end.hf, end, 400)!.header).toEqual(['A', 'B', 'C']);
  });
  it('is not made plain when it would freeze a Word field kept as Word\'s (a running title, the section\'s pages) (outside review)', () => {
    for (const instr of ['STYLEREF "Heading 1"', 'SECTIONPAGES']) {
      const t = doc([objectRun(7, {}), objectRun(1, {})], { 1: { kind: 'field', code: 'word', instr, text: 'Results' } });
      expect(plainHf(t.hf, t, 400), instr).toBeNull();
    }
  });
  it('keeps a centered or right-aligned header with no tabs in the center or right (outside review)', () => {
    const t = doc([objectRun(7, {}), { text: 'Example Lab' }], {});
    t.hf.bodies!.header!.paras = [{ align: 'right' }];
    expect(plainHf(t.hf, t, 400)!.header).toEqual(['', '', 'Example Lab']);
    // (a tab deleted with Track Changes on is not one of its tabs: Claude review of the outside-review repair)
    const del = doc([objectRun(7, {}), { text: '\t', rev: rev('del') }, { text: 'Example Lab' }], {});
    del.hf.bodies!.header!.paras = [{ align: 'right' }];
    expect(plainHf(del.hf, del, 400)!.header).toEqual(['', '', 'Example Lab']);
    t.hf.bodies!.header!.paras = [{ align: 'center' }];
    expect(plainHf(t.hf, t, 400)!.header).toEqual(['', 'Example Lab', '']);
  });
  it('keeps a word ending in the page numbers\' prefix before the page number whole (outside review)', () => {
    const t = doc([objectRun(7, {}), { text: '\t\tJACS' }, objectRun(1, {})], { 1: { kind: 'field', code: 'page' } });
    t.hf = { ...t.hf, prefix: 'S' };
    expect(plainHf(t.hf, t, 400)!.header).toEqual(['', '', 'JACS']);
    const spaced = doc([objectRun(7, {}), { text: '\t\tJACS S' }, objectRun(1, {})], { 1: { kind: 'field', code: 'page' } });
    spaced.hf = { ...spaced.hf, prefix: 'S' };
    expect(plainHf(spaced.hf, spaced, 400)!.header).toEqual(['', '', 'JACS']);
  });
});

describe('Raise Charge Digits and a count ending in 1, typed with a charge digit 1 (review of the fix above)', () => {
  it('leaves NO31- and SO41- as typed and says so, rather than silently', () => {
    // (nitrate, NO3-: PubChem CID 943; IUPAC Red Book 2005, IR-3.4: a charge of 1 has no digit, so a
    // final 1 may be the count's or a charge typed with its digit)
    expect(chargeDigitEdits('NO31- and SO41-', () => false)).toEqual([]);
    expect(chargeNote.text).toContain('NO31-');
    expect(chargeNote.text).toContain('SO41-');
  });
  it('leaves a charge digit 1 the person raised by hand raised: the formula check lowers only the count (outside review)', () => {
    // (nitrate, NO3-: PubChem CID 943; written NO₃¹⁻ with Superscript on the 1 and the sign)
    const text = 'NO31-';
    const look = (i: number): CharLook => ({ pos: i === 2 ? 'sub' : i >= 3 ? 'sup' : 'base', italic: false });
    const edits = findIssues(text, look).flatMap((x) => x.edits);
    expect(edits.filter((e) => e.start <= 3 && 3 < e.end && e.pos === 'sub')).toEqual([]);
    // the count typed plain still gets its subscript
    const plainCount = (i: number): CharLook => ({ pos: i >= 3 ? 'sup' : 'base', italic: false });
    expect(findIssues(text, plainCount).flatMap((x) => x.edits).filter((e) => e.pos === 'sub').map((e) => e.start)).toEqual([2]);
  });
});

describe('a Zotero reference given another paper\'s DOI in Edit Reference (Claude review of the outside-review repair)', () => {
  const ref = (over: Partial<Reference> = {}): Reference => ({ ...blankRef(), id: 'a', authors: ['Researcher, A.'], title: 'Old article', journal: 'J. Example', year: '2020', doi: '10.1000/old1', live: { app: 'zotero', id: '1234', uris: ['http://zotero.org/users/1/items/ABCD1234'] }, ...over });
  /** A citation and bibliography as Zotero last set them, for the old paper. */
  function doc(): DocText {
    const d = newDocument();
    const objects: Record<number, DocObject> = {
      1: { kind: 'cite', refs: ['a'], live: { app: 'zotero', code: 'ITEM CSL_CITATION {}', text: '(Researcher 2020)', for: 'a' } },
      2: { kind: 'bib', live: { code: 'BIBL {}', entries: [{ label: '1', pieces: [{ text: 'Researcher, A. Old article. J. Example 2020.' }] }], for: 'a' } },
    } as never;
    return { ...d, runs: [{ text: 'See ' }, objectRun(1), { text: '\n' }, objectRun(2)], objects, references: [ref()] } as DocText;
  }
  const holder = () => {
    const file = { t: doc(), ed: { update(t: DocText) { file.t = t; } } } as unknown as DocFile & { t: DocText };
    return { file, h: docHolder('k', 'A.docx', file, () => {}) };
  };
  it('shows and saves the new paper in the citation and the bibliography, not Zotero\'s kept text of the old one', () => {
    const { file, h } = holder();
    expect(citationTexts(file.t).get(1)).toBe('(Researcher 2020)');
    h.setRefs('Edit Reference', [ref({ title: 'New article', year: '2024', doi: '10.1000/new2', live: undefined })]);
    expect(citationTexts(file.t).get(1)).not.toBe('(Researcher 2020)');
    expect(piecesText(bibliography(file.t)[0].pieces)).toContain('New article');
    // (the fields' codes are kept: Zotero's Refresh still finds them)
    expect((file.t.objects[2] as { live?: { code?: string } }).live?.code).toBe('BIBL {}');
  });
  it('keeps Zotero\'s text when the reference is saved unchanged', () => {
    const { file, h } = holder();
    h.setRefs('Edit Reference', [ref()]);
    expect(citationTexts(file.t).get(1)).toBe('(Researcher 2020)');
    expect(piecesText(bibliography(file.t)[0].pieces)).toBe('Researcher, A. Old article. J. Example 2020.');
  });
});

describe('the ribbon\'s Paste in a box in a browser (Claude review of the outside-review repair)', () => {
  it('gives the clipboard\'s HTML beside its text when asked, so a copy made in a box is known by its mark there too, not only on Windows', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const main = readFileSync(join(__dirname, '..', 'src', 'main.ts'), 'utf8');
    const head = 'async function readDocPaste(';
    const body = main.slice(main.indexOf(head), main.indexOf('\n}\n', main.indexOf(head)));
    const web = body.slice(body.indexOf('const text = e ?'));
    // (read from the browser when the HTML is asked for, and given back with the text, to know the copy by)
    expect(web).toMatch(/const seen: \{ html\?: string \} \| undefined = !e && text && wantHtml \? \{\} : undefined;/);
    expect(web).toMatch(/await readWebClipboard\(true, seen, menu\)/);
    expect(web).toMatch(/if \(text\) return \{ text, \.\.\.\(seen\?\.html !== undefined \? \{ mark: seen\.html \}/);
    // and the document window's Paste asks for it
    expect(main).toContain('readPaste: (e, html) => readDocPaste(e, html)');
  });
});
