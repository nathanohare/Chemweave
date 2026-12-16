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
import { plainHf } from '../src/document/hf-bodies';
import { caretPos, placeAt } from '../src/text/layout';
import { hiddenParas, newOutline } from '../src/document/doc-views';
import { textToTable } from '../src/document/table-convert';
import { sectionsOf } from '../src/document/sections';
import * as rt from '../src/richtext';
import type { ParaStyle, TableData, TextRun } from '../src/model';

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
});

describe('Raise Charge Digits and a count ending in 1, typed with a charge digit 1 (review of the fix above)', () => {
  it('leaves NO31- and SO41- as typed and says so, rather than silently', () => {
    // (nitrate, NO3-: PubChem CID 943; IUPAC Red Book 2005, IR-3.4: a charge of 1 has no digit, so a
    // final 1 may be the count's or a charge typed with its digit)
    expect(chargeDigitEdits('NO31- and SO41-', () => false)).toEqual([]);
    expect(chargeNote.text).toContain('NO31-');
    expect(chargeNote.text).toContain('SO41-');
  });
});
