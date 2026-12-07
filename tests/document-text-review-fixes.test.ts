// @vitest-environment jsdom
//
// Regression tests for the 23 document and text code-review fixes.

import { describe, expect, it, vi } from 'vitest';
import { DocFile } from '../src/document/doc-file';
import { DocLayouter } from '../src/document/doc-layout';
import { recordPages } from '../src/document/doc-paint';
import { compoundSeqs, fieldTexts, newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';
import { allowedEdit } from '../src/document/protect';
import { decide, decideFormatting, revText, setReviewAuthor, showChanges, trackedReplace } from '../src/document/revisions';
import { compareDocuments } from '../src/document/compare';
import { moveHeading, searchDocument } from '../src/document/navigation';
import { fieldOrder } from '../src/document/references';
import { hfObjectIds, insertInZone } from '../src/document/hf-bodies';
import { parseFieldInstr } from '../src/document/fields';
import { layoutMath, mathSvg, parseMath } from '../src/document/math';
import { checkedOwn, ownObject } from '../src/document/own-clip';
import { sortParagraphs } from '../src/document/sort';
import { mergeBlock, tableToText } from '../src/document/table-convert';
import { parseQuickParts, partFromSelection } from '../src/document/quick-parts';
import { layoutText, placeAt, type TextLayout } from '../src/text/layout';
import { grammarIssues } from '../src/text/grammar';
import { TextEditing } from '../src/text/editing';
import { chargeDigitEdits, chargeNote } from '../src/text/charge-digits';
import { editParas, listMarkers } from '../src/text/paragraphs';
import { runsForChemDraw, runsFromChemDraw, textSum } from '../src/text/chemdraw-text';
import { ownCopy } from '../src/text/own-copy';
import { runsHtml } from '../src/text/html';
import { withFx } from '../src/text/fx';
import { borderXml } from '../src/io/docx-table-styles';
import { VectorContext } from '../src/render/vector';
import * as rt from '../src/richtext';
import type { ParaStyle, TableCell, TableData, TextRun } from '../src/model';

const measure = (s: string, size: number) => s.length * size * 0.5;

describe('1. tracked-changes protection blocks partial deletion of another reviewer\'s insertion', () => {
  it('refuses removing part of another reviewer\'s insertion while allowing own edits and nested insertions', () => {
    const aIns = revText({ kind: 'ins', author: 'Reviewer A', date: '2026-01-01T00:00:00Z' });
    const bWho = { author: 'Reviewer B', date: '2026-01-02T00:00:00Z' };
    const before: DocText = {
      ...newDocument(),
      track: true,
      protect: { edit: 'trackedChanges' },
      runs: [{ text: 'Start ' }, { text: 'added text', rev: aIns }, { text: ' end.' }],
      paras: [{}],
    };
    setReviewAuthor('Reviewer B');
    try {
      const partial = trackedReplace(before, 12, 16, [], undefined, bWho).t;
      expect(allowedEdit(before, partial)).toBe(false);
      const nested = trackedReplace(before, 12, 12, [{ text: 'new ' }], undefined, bWho).t;
      expect(allowedEdit(before, nested)).toBe(true);
      setReviewAuthor('Reviewer A');
      expect(allowedEdit(before, partial)).toBe(true);
    } finally {
      setReviewAuthor('');
    }
  });
});

describe('2. editBox and editNote finish the previous box session', () => {
  it('collapses a plain header and drops its no-op undo step when switching to a text box or note', () => {
    const d = newDocument();
    d.hf = { ...d.hf, header: ['Left', '', 'Right'] };
    const box: DocObject = { kind: 'textbox', runs: [{ text: 'Box' }], w: 100, h: 40, float: { wrap: 'square', x: 50, y: 50 } };
    const note: DocObject = { kind: 'note', runs: [{ text: 'Note' }] };
    const f = new DocFile({ ...d, runs: [{ text: 'Body ' }, objectRun(1, {}), objectRun(2, {})], paras: [{}], objects: { 1: box, 2: note } });

    expect(f.editHf(0, 'header')).not.toBeNull();
    expect(f.t.hf.bodies?.header).toBeDefined();
    expect(f.editBox(1)).not.toBeNull();
    expect(f.t.hf.bodies?.header).toBeUndefined();
    expect(f.ed.canUndo).toBe(false);

    expect(f.editHf(0, 'header')).not.toBeNull();
    expect(f.t.hf.bodies?.header).toBeDefined();
    expect(f.editNote(2)).not.toBeNull();
    expect(f.t.hf.bodies?.header).toBeUndefined();
    expect(f.ed.canUndo).toBe(false);
  });
});

describe('3. right/center/decimal tabs on a wrapped first line', () => {
  it('refits line 0 tabs against line 0 text only rather than later wrapped lines', () => {
    const text = 'A\t100 longwordthatwrapsontothenextline';
    const lay = layoutText({ runs: [{ text }], paras: [{ tabs: [{ pos: 110, kind: 'right' }] }], justify: 'left', wrap: 120 }, 10, measure);
    expect(lay.lines.length).toBeGreaterThan(1);
    const l0 = lay.lines[0];
    const tab = l0.pieces.find((g) => g.tab)!;
    expect(tab.w).toBeCloseTo(90, 4);
    const num = l0.pieces.find((g) => g.text.startsWith('100'))!;
    expect(num.x + measure('100', 10)).toBeCloseTo(110, 4);
  });
  it('keeps text after a widened center tab on a wrapped first line inside the right edge', () => {
    // measure: 5 pt a character at 10 pt. Center stop at 110, room 120. Line 0 is "A", tab,
    // "BBBBBBBB" (40 pt); centered on 110 it would run to 130, so it ends at the edge, 120.
    const text = 'A\tBBBBBBBB CCCCCCCCCCCCCCCCCCCC';
    const lay = layoutText({ runs: [{ text }], paras: [{ tabs: [{ pos: 110, kind: 'center' }] }], justify: 'left', wrap: 120 }, 10, measure);
    expect(lay.lines.length).toBeGreaterThan(1);
    const l0 = lay.lines[0];
    const bs = l0.pieces.find((g) => g.text.startsWith('B'))!;
    expect(bs.x + measure('BBBBBBBB', 10)).toBeCloseTo(120, 4);
    expect(l0.width).toBeLessThanOrEqual(120 + 1e-6);
  });
  it('keeps the text after a left tab at its stop on a wrapped line', () => {
    // measure: 5 pt a character. Line 1 is a tab then "CCCCCC" (30 pt); the left stop is at 100, so
    // the text starts at 100, as a left tab puts it (Word does the same), even past the right edge.
    const text = 'AAAAAAAAAAAAAAAAAAAAAA \tCCCCCC';
    const lay = layoutText({ runs: [{ text }], paras: [{ tabs: [{ pos: 100, kind: 'left' }] }], justify: 'left', wrap: 120 }, 10, measure);
    expect(lay.lines).toHaveLength(2);
    const cs = lay.lines[1].pieces.find((g) => g.text.startsWith('C'))!;
    expect(cs.x).toBeCloseTo(100, 4);
  });
});

describe('4. grammar fixes with astral (surrogate-pair) letters', () => {
  it('does not slice through a surrogate pair before a space and punctuation', () => {
    const text = '𝑥 , y';
    const issues = grammarIssues(text);
    expect(issues).toHaveLength(1);
    expect(issues[0].start).toBe(2);
    expect(issues[0].end).toBe(3);
    const fixed = text.slice(0, issues[0].start) + (issues[0].fix ?? '') + text.slice(issues[0].end);
    expect(fixed).toBe('𝑥, y');
    expect(grammarIssues('Done. 𝑥 is')).toEqual([]);
  });
});

describe('5. header/footer layout advances y by paragraph spaceAfter', () => {
  it('separates multi-paragraph footer lines by spaceAfter and keeps the block aligned to the footer margin', () => {
    const d = newDocument();
    const t: DocText = {
      ...d,
      runs: [{ text: 'Body' }],
      paras: [{}],
      hf: { ...d.hf, numbers: 'none', bodies: { footer: { runs: [{ text: 'Line 1\nLine 2' }], paras: [{ spaceAfter: 20 }, {}] } } },
    };
    const lay = new DocLayouter({ measure, drawingSize: () => ({ w: 10, h: 10 }) }).layout(t);
    const footer = lay.hfs.find((h) => h.kind === 'footer')!;
    expect(footer.texts).toHaveLength(2);
    expect(footer.texts[1].box.y1 - footer.texts[0].box.y2).toBeCloseTo(20, 4);
    const pg = lay.pages[0];
    expect(footer.whole.box.y2).toBeCloseTo(pg.top + pg.h - pg.setup.footer, 4);
  });
});

describe('6. TextEditing.enter with tracked selection spanning a newline', () => {
  // Tracked: the selection "st\nSec" stays (marked deleted) and the new line goes in after it, in the
  // paragraph where the selection ends. That paragraph, not the one where it starts, decides whether
  // Shift+Enter carries on a list item.
  const shiftEnter = (paras: ParaStyle[]) => {
    const ed = new TextEditing({ runs: [{ text: 'First\nSecond' }], paras }, {}, measure, 10);
    ed.track = () => ({ author: 'Researcher', date: '2026-01-01T00:00:00Z' });
    ed.select(3, 9);
    ed.enter(true, true);
    return ed;
  };
  it('applies soft and cont to the newly inserted paragraph rather than the deleted one', () => {
    const ed = shiftEnter([{}, { list: 'bullet' }]);
    expect(ed.text).toBe('First\nSec\nond');
    expect(ed.t.paras[1]).toEqual({ list: 'bullet' });
    expect(ed.t.paras[2].soft).toBe(true);
    expect(ed.t.paras[2].list).toBe('bullet');
    expect(ed.t.paras[2].cont).toBe(true);
  });
  it('does not carry a list item on when only the paragraph where the selection starts is in a list', () => {
    const ed = shiftEnter([{ list: 'bullet' }, {}]);
    expect(ed.text).toBe('First\nSec\nond');
    // (the paragraph the selection ran into is left as it was: no line break or list mark of the new line)
    expect(ed.t.paras[1]).toEqual({});
    expect(ed.t.paras[2].soft).toBe(true);
    expect(ed.t.paras[2].list).toBeUndefined();
    expect(ed.t.paras[2].cont).toBeUndefined();
  });
});

describe('7. mathSvg escapes color attributes', () => {
  it('escapes quotes and angle brackets in color', () => {
    const box = layoutMath('\\frac{a}{b}', 12, 'serif', measure);
    const svg = mathSvg(box, 'serif', '" onload="x');
    expect(svg).toContain('&quot; onload=&quot;x');
    expect(svg).not.toContain('fill="" onload="x"');
    expect(svg).not.toContain('stroke="" onload="x"');
  });
});

describe('8. moveHeading strips revision, comment and link marks from a synthesized break', () => {
  it('does not copy rev/fmt/cmt/link from the last paragraph run onto the new newline', () => {
    const t: DocText = {
      ...newDocument(),
      runs: [
        { text: 'H1\n' },
        { text: 'H2 ', rev: 'del|Researcher|2026-01-01T00:00:00Z', fmt: 'Researcher|2026-01-01T00:00:00Z|{}', cmt: '1', link: 'https://example.org', cc: 'cc1', field: 'slidenum', cite: 'ref1' },
      ],
      paras: [{ style: 'Heading1' }, { style: 'Heading1' }],
    };
    const moved = moveHeading(t, 1, 0)!;
    const nl = moved.t.runs.find((r) => r.text.includes('\n'))!;
    expect(nl.rev).toBeUndefined();
    expect(nl.fmt).toBeUndefined();
    expect(nl.cmt).toBeUndefined();
    expect(nl.link).toBeUndefined();
    expect(nl.cc).toBeUndefined();
    expect(nl.field).toBeUndefined();
    expect(nl.cite).toBeUndefined();
    expect(nl.bold).toBeUndefined();
  });
  it('does not copy a figure or tracked change onto the tabs added after a header picture', () => {
    const body = { runs: [{ text: 'Left' }, { text: '\uFFFC', obj: 5, rev: 'ins|Researcher|2026-01-01T00:00:00Z' }] };
    const out = insertInZone(body, 2, { text: '\uFFFC', obj: 6 });
    const tabs = out.runs.find((r) => r.text.includes('\t'))!;
    expect(tabs.text).toBe('\t\t');
    expect(tabs.obj).toBeUndefined();
    expect(tabs.rev).toBeUndefined();
    expect(out.runs.filter((r) => r.obj === 5)).toHaveLength(1);
    expect(out.runs.filter((r) => r.obj === 6)).toHaveLength(1);
  });
  it('does not copy a comment, link, content control, field or citation onto the tabs added after header text', () => {
    // (the tabs take the look of the text they follow, here bold: only its look)
    const body = { runs: [{ text: 'Left', bold: true, cmt: '1', link: 'https://example.org', cc: 'cc1', field: 'slidenum', cite: 'ref1' }] };
    const out = insertInZone(body, 2, { text: '\uFFFC', obj: 6 });
    const tabs = out.runs.find((r) => r.text.includes('\t'))!;
    expect(tabs).toEqual({ text: '\t\t', bold: true });
  });
  it('does not copy marks onto the break Sort adds after the last paragraph, or the separators of Convert Table to Text and Merge Cells', () => {
    const marks = { bold: true, cmt: '1', link: 'https://example.org', cc: 'cc1', field: 'slidenum', cite: 'ref1', rev: 'ins|Researcher|2026-01-01T00:00:00Z' } as const;
    // Sort: "b" then "a" (the last paragraph, with no break of its own), sorted A to Z
    const sorted = sortParagraphs({ ...newDocument(), runs: [{ text: 'b\n' }, { text: 'a', ...marks }], paras: [{}, {}] }, 0, 1, { keys: [{ type: 'text' }] });
    expect(rt.plainText(sorted.runs)).toBe('a\nb');
    expect(sorted.runs.find((r) => r.text.includes('\n'))).toEqual({ text: '\n', bold: true });
    // Convert Table to Text with tabs: the tab between the cells
    const cell = (text: string): TableCell => ({ runs: [{ text, ...marks }] });
    const table: TableData = { cols: [50, 50], rows: [[cell('x'), cell('y')]], head: 0, lines: 'grid', align: ['left', 'left'] };
    const doc: DocText = { ...newDocument(), runs: [objectRun(1, {}), { text: '\n' }], paras: [{}, {}], objects: { 1: { kind: 'table', table } } };
    const text = tableToText(doc, 1, 'tab')!;
    expect(rt.plainText(text.t.runs)).toBe('x\ty\n');
    expect(text.t.runs.find((r) => r.text === '\t')).toEqual({ text: '\t', bold: true });
    // Merge Cells: the break between the two cells' text
    const merged = mergeBlock(table, { r0: 0, c0: 0, r1: 0, c1: 1 });
    expect(merged.rows[0][0].runs.find((r) => r.text === '\n')).toEqual({ text: '\n', bold: true });
  });
  it('leaves content controls, fields and citations out of a Quick Part, made or read back', () => {
    const t: DocText = { ...newDocument(), runs: [{ text: 'Example Lab', bold: true, cc: 'cc1', field: 'slidenum', cite: 'ref1' }], paras: [{}] };
    const part = partFromSelection(t, 0, 11, 'Lab')!;
    expect(part.runs).toEqual([{ text: 'Example Lab', bold: true }]);
    const read = parseQuickParts([{ name: 'Lab', runs: [{ text: 'Example Lab', bold: true, cc: 'cc1', field: 'slidenum', cite: 'ref1' }], paras: [] }]);
    expect(read[0].runs).toEqual([{ text: 'Example Lab', bold: true }]);
  });
});

describe('9. PDF export fills the shape outline behind shadowed non-rectangular shapes', () => {
  it('fills an ellipse outline instead of a bounding rectangle after the shadow', () => {
    const d = newDocument();
    const t: DocText = {
      ...d,
      runs: [{ text: 'Text ' }, objectRun(1, {})],
      paras: [{}],
      objects: {
        1: { kind: 'textbox', geo: 'ellipse', look: { shadow: 'soft' }, runs: [{ text: 'Hi' }], w: 80, h: 60, float: { wrap: 'front', x: 80, y: 80 } },
      },
    };
    const lay = new DocLayouter({ measure, drawingSize: () => ({ w: 10, h: 10 }) }).layout(t);
    const pages = recordPages(t, lay, () => null);
    const whites = pages[0].items.filter((it) => it.kind === 'path' && it.fill === '#fff');
    expect(whites).toHaveLength(1);
    expect(whites[0].kind === 'path' && whites[0].segs.some((s) => s.k === 'C')).toBe(true);
  });
});

describe('10. Raise Charge Digits on organic ions, D/T and plain words', () => {
  // IUPAC Red Book 2005, IR-4.3 (Indication of ionic charge): the charge is a right upper index
  // after the formula, a charge of one written without its 1 (Cu+, Cu2+).
  // Dodecyl cation C12H25+ (PubChem CID 136988) has 25 hydrogens and charge 1+; D2+ is the
  // diatomic deuterium cation; SO4^2- (sulfate) and C2^2- (acetylide) are standard inorganic ions
  // (Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., 1997).
  it('leaves C12H25+, D2+, T2+ and English words like Carbon14- uncorrupted', () => {
    expect(chargeDigitEdits('C12H25+', () => false)).toEqual([]);
    expect(chargeNote.text).toContain('C12H25+');
    expect(chargeDigitEdits('D2+', () => false)).toEqual([]);
    expect(chargeNote.text).toContain('D2+');
    expect(chargeDigitEdits('T2+', () => false)).toEqual([]);
    expect(chargeDigitEdits('Carbon14-', () => false)).toEqual([]);
    expect(chargeNote.text).toBe('');
    // C60− (a fulleride anion): the molecule C60, [60]fullerene (IUPAC Red Book 2005, IR-3.4.3,
    // Example 12), with a charge of 1− written as IR-4.3 says; left as typed with the reason said, as C78+ is
    expect(chargeDigitEdits('C60-', () => false)).toEqual([]);
    expect(chargeNote.text).toContain('C60-');
    expect(chargeDigitEdits('SO42-', () => false).map((e) => e.start)).toEqual([3, 4]);
    expect(chargeDigitEdits('C22-', () => false).map((e) => e.start)).toEqual([2, 3]);
  });
});

describe('11. Compare Documents accepts pending formatting revisions before comparing', () => {
  it('reports zero differences for identical documents when one has a pending formatting change', () => {
    const a: DocText = { ...newDocument(), runs: [{ text: 'Ethanol', bold: true, fmt: 'Researcher|2026-01-01T00:00:00Z|{}' }], paras: [{}] };
    const b: DocText = { ...newDocument(), runs: [{ text: 'Ethanol', bold: true }], paras: [{}] };
    const { doc, changes } = compareDocuments(a, b, { author: 'Reviewer', date: '2026-01-02T00:00:00Z' });
    expect(changes).toBe(0);
    expect(doc.runs.every((r) => !r.fmt && !r.rev)).toBe(true);
  });
  it('reports zero differences when the pending changes are inside a table cell', () => {
    const table = (cell: TextRun[]): DocObject => ({ kind: 'table', table: { cols: [100], rows: [[{ runs: cell }]], head: 0, lines: 'grid' } });
    const del = revText({ kind: 'del', author: 'Researcher', date: '2026-01-01T00:00:00Z' });
    const a: DocText = {
      ...newDocument(),
      runs: [{ text: 'Table ' }, objectRun(1, {})],
      paras: [{}],
      objects: { 1: table([{ text: 'Ethanol', bold: true, fmt: 'Researcher|2026-01-01T00:00:00Z|{}' }, { text: ' (old)', rev: del }]) },
    };
    const b: DocText = { ...newDocument(), runs: [{ text: 'Table ' }, objectRun(1, {})], paras: [{}], objects: { 1: table([{ text: 'Ethanol', bold: true }]) } };
    expect(compareDocuments(a, b, { author: 'Reviewer', date: '2026-01-02T00:00:00Z' }).changes).toBe(0);
  });
});

describe('12. placeAt picks the column band near the click\'s y/page', () => {
  it('resolves a click on page 2 to page 2 even when page 1 has a wider overlapping band', () => {
    const piece = (text: string, start: number, x: number) => ({ text, start, x, w: text.length * 5, dy: 0, size: 10, family: 'serif', style: '' });
    const line = (start: number, text: string, x: number, y: number, band: [number, number]) => ({
      para: 0, start, end: start + text.length, y, ascent: 8, descent: 2, size: 10, left: x, room: band[1] - band[0], x, width: text.length * 5, last: true, pieces: [piece(text, start, x)], band,
    });
    const lay = {
      lines: [
        line(0, 'p1c1', 72, 100, [72, 288]),
        line(5, 'p1c2', 324, 100, [324, 540]),
        line(10, 'p2c1', 72, 900, [72, 212]),
        line(15, 'p2c2', 236, 900, [236, 376]),
        line(20, 'p2c3', 400, 900, [400, 540]),
      ],
      box: { x1: 72, y1: 92, x2: 540, y2: 902 },
      boxWidth: 468,
      length: 24,
      measure: (s: string) => s.length * 5,
    } as unknown as TextLayout;
    expect(placeAt(lay, 100, 900).offset).toBeGreaterThanOrEqual(10);
    expect(placeAt(lay, 100, 900).offset).toBeLessThan(15);
    expect(placeAt(lay, 220, 900).offset).toBeGreaterThanOrEqual(10);
    expect(placeAt(lay, 220, 900).offset).toBeLessThan(15);
    expect(placeAt(lay, 100, 100).offset).toBeLessThan(5);
  });
});

describe('13. joining paragraphs preserves the second paragraph\'s bookmarks', () => {
  it('merges marks in editParas and when accepting a tracked newline deletion', () => {
    const joined = editParas([{ marks: ['Intro'] }, { marks: ['Methods'] }], 'One\nTwo', 3, 4, '');
    expect(joined[0].marks).toEqual(['Intro', 'Methods']);
    const del = revText({ kind: 'del', author: 'Researcher', date: '2026-01-01T00:00:00Z' });
    const decided = decide({ runs: [{ text: 'One' }, { text: '\n', rev: del }, { text: 'Two' }], paras: [{ marks: ['Intro'] }, { marks: ['Methods'] }] }, true);
    expect(decided.paras[0].marks).toEqual(['Intro', 'Methods']);
  });
});

describe('14. cyclic object references do not overflow the stack', () => {
  it('rejects cycles in checkedOwn and guards fieldOrder, hfObjectIds and searchDocument', () => {
    const cyclicNote: DocObject = { kind: 'note', runs: [{ text: '\uFFFC', obj: 1 }] };
    expect(checkedOwn({ runs: [{ text: '\uFFFC', obj: 1 }], paras: [{}], objects: { 1: cyclicNote } })).toBeNull();
    expect(fieldOrder({ runs: [{ text: '\uFFFC', obj: 1 }], objects: { 1: cyclicNote } })).toEqual([1, 1]);
    const cyclicTable: DocObject = { kind: 'table', table: { cols: [50], rows: [[{ runs: [{ text: '\uFFFC', obj: 2 }, { text: 'hit' }] }]], head: 0, lines: 'grid' } };
    expect(hfObjectIds([{ header: ['', '', ''], footer: ['', '', ''], numbers: 'none', onFirst: true, bodies: { header: { runs: [{ text: '\uFFFC', obj: 2 }] } } }], { 2: cyclicTable })).toEqual([2, 2]);
    const doc: DocText = { ...newDocument(), runs: [{ text: 'Body' }], paras: [{}], objects: { 2: cyclicTable } };
    expect(() => searchDocument(doc, 'hit')).not.toThrow();
  });
  it('rejects a chain of notes nested too deep whichever end of it comes first', () => {
    // note k holds note k - 1 (ids listed from the innermost): 40 deep, past the limit of 32
    const deep: Record<number, DocObject> = { 1: { kind: 'note', runs: [{ text: 'end' }] } };
    for (let k = 2; k <= 40; k++) deep[k] = { kind: 'note', runs: [{ text: '\uFFFC', obj: k - 1 }] };
    expect(checkedOwn({ runs: [{ text: '\uFFFC', obj: 40 }], paras: [{}], objects: deep })).toBeNull();
    const shallow: Record<number, DocObject> = { 1: { kind: 'note', runs: [{ text: 'end' }] } };
    for (let k = 2; k <= 10; k++) shallow[k] = { kind: 'note', runs: [{ text: '\uFFFC', obj: k - 1 }] };
    expect(checkedOwn({ runs: [{ text: '\uFFFC', obj: 10 }], paras: [{}], objects: shallow })).not.toBeNull();
  });
});

describe('15. math tokenizer runs in linear time without slicing per backslash', () => {
  it('does not call Array.prototype.slice per backslash command', () => {
    const spy = vi.spyOn(Array.prototype, 'slice');
    let calls = 0;
    try {
      const node = parseMath('\\alpha '.repeat(200));
      calls = spy.mock.calls.length;
      expect(node.t).toBe('row');
      if (node.t === 'row') expect(node.kids.length).toBeGreaterThanOrEqual(200);
    } finally {
      spy.mockRestore();
    }
    expect(calls).toBe(0);
  });
});

describe('16. CDXML text tag validates link schemes, paras and lineSpacing', () => {
  it('drops unsafe links and invalid paras/lineSpacing while keeping safe ones', () => {
    const runs: TextRun[] = [{ text: 'Click' }];
    const sum = textSum('Click');
    const bad = runsFromChemDraw(runs, {
      v: 1,
      sum,
      links: [[0, 5, 'javascript:alert(1)'], [0, 5, 'java\tscript:alert(1)']],
      paras: [{ list: 'bogus' as never, indent: 'bad' as never }],
      lineSpacing: -5,
    });
    expect(bad.runs[0].link).toBeUndefined();
    expect(bad.paras).toBeUndefined();
    expect(bad.lineSpacing).toBeUndefined();
    const good = runsFromChemDraw(runs, { v: 1, sum, links: [[0, 5, 'https://example.org']], lineSpacing: 1.5 });
    expect(good.runs[0].link).toBe('https://example.org');
    expect(good.lineSpacing).toBe(1.5);
    expect(runsHtml([{ text: 'x', link: 'javascript:alert(1)' }])).not.toContain('href=');
  });
  it('keeps each valid paragraph, with its bookmarks and index entries, through a CDXML round trip', () => {
    const { runs, tag } = runsForChemDraw({
      runs: [{ text: 'Intro\nMethods\nResults' }],
      paras: [{ align: 'center', marks: ['Intro'], xe: [{ main: 'ethanol' }] }, { align: 'bogus' as never }, { spaceAfter: 6, ta: [{ short: 'Example v. Sample', cat: 1 }] }],
    });
    const back = runsFromChemDraw(runs, JSON.parse(JSON.stringify(tag)));
    expect(back.paras?.[0]).toEqual({ align: 'center', marks: ['Intro'], xe: [{ main: 'ethanol' }] });
    expect(back.paras?.[1]).toEqual({});
    expect(back.paras?.[2]).toEqual({ spaceAfter: 6, ta: [{ short: 'Example v. Sample', cat: 1 }] });
  });
});

describe('17. clipboard border.color is validated as hex6 and sanitized on DOCX export', () => {
  it('rejects non-hex border colors in ownCopy and sanitizes hex6 in borderXml', () => {
    expect(ownCopy({ runs: [{ text: 'a' }], paras: [{ border: { top: { style: 'single', w: 1, color: '" /><w:x/>' } } }] }, 'own')).toBeNull();
    expect(ownCopy({ runs: [{ text: 'a' }], paras: [{ border: { top: { style: 'single', w: 1, color: '#1b7f79' } } }] }, 'own')).not.toBeNull();
    // (a color with its opacity, #RRGGBBAA, pastes too: Word export takes it, below)
    expect(ownCopy({ runs: [{ text: 'a' }], paras: [{ border: { top: { style: 'single', w: 1, color: '#1b7f79ff' } } }] }, 'own')).not.toBeNull();
    const withBorder = (color: string) => ownObject({ kind: 'table', table: { cols: [50], rows: [[{ runs: [{ text: 'x' }], borders: { top: { style: 'single', w: 1, color } } }]], head: 0, lines: 'grid' } });
    const cellTop = (o: DocObject | null) => (o?.kind === 'table' ? o.table.rows[0][0].borders?.top : undefined);
    expect(cellTop(withBorder('#1b7f79ff'))).toEqual({ style: 'single', w: 1, color: '#1b7f79ff' });
    expect(cellTop(withBorder('#1b7f79'))).toEqual({ style: 'single', w: 1, color: '#1b7f79' });
    expect(cellTop(withBorder('" /><w:x/>'))).toBeUndefined();
    const xml = borderXml('top', { style: 'single', w: 1, color: '" /><x/>' });
    expect(xml).toContain('w:color="000000"');
    expect(xml).not.toContain('<x/>');
    // (#RRGGBBAA: the color, without its opacity)
    expect(borderXml('top', { style: 'single', w: 1, color: '#1b7f79ff' })).toContain('w:color="1B7F79"');
  });
});

describe('18. equations and fields inside text boxes lay out and paint', () => {
  it('resolves inline math and field widths in text boxes and paints them in PDF export', () => {
    const d = newDocument();
    const t: DocText = {
      ...d,
      props: { title: 'Catalysis' },
      runs: [{ text: 'See ' }, objectRun(1, {})],
      paras: [{}],
      objects: {
        1: { kind: 'textbox', runs: [{ text: 'Eq: ' }, objectRun(2, {}), { text: ' / ' }, objectRun(3, {})], w: 200, h: 60, float: { wrap: 'square', x: 72, y: 72 } },
        2: { kind: 'math', tex: 'E = mc^2' },
        3: { kind: 'field', code: 'title' },
      },
    };
    const lay = new DocLayouter({ measure, drawingSize: () => ({ w: 10, h: 10 }) }).layout(t);
    const pieces = lay.boxes.get(1)!.lines.flatMap((l) => l.pieces);
    const mathPiece = pieces.find((g) => g.obj === 2)!;
    const fieldPiece = pieces.find((g) => g.obj === 3)!;
    expect(mathPiece.w).toBeGreaterThan(0);
    expect(fieldPiece.shown).toBe('Catalysis');
    expect(fieldPiece.w).toBeGreaterThan(0);
    const texts = recordPages(t, lay, () => null)[0].items.filter((it) => it.kind === 'text').map((it) => it.text);
    expect(texts).toContain('E');
    expect(texts).toContain('Catalysis');
  });
});

describe('19. rejecting a formatting change or Original view keeps run metadata', () => {
  it('preserves cc, field and cite while restoring the old visual formatting', () => {
    const run: TextRun = {
      text: 'data',
      bold: true,
      cc: 'cc1',
      field: 'f1',
      cite: 'c1',
      fmt: 'Researcher|2026-01-01T00:00:00Z|{}',
    };
    const rejected = decideFormatting([run], false)[0];
    expect(rejected.bold).toBeUndefined();
    expect(rejected).toMatchObject({ cc: 'cc1', field: 'f1', cite: 'c1' });
    const orig = showChanges([run], { mode: 'original' })[0];
    expect(orig.bold).toBeUndefined();
    expect(orig).toMatchObject({ cc: 'cc1', field: 'f1', cite: 'c1' });
  });
  it('puts language and proofing back as they were before a tracked language change', () => {
    // the text had no language of its own and was proofed; the tracked change set German and no proofing
    const added: TextRun = { text: 'Daten', lang: 'de-DE', noProof: true, cc: 'cc1', fmt: 'Researcher|2026-01-01T00:00:00Z|{}' };
    for (const r of [decideFormatting([added], false)[0], showChanges([added], { mode: 'original' })[0]]) {
      expect(r.lang).toBeUndefined();
      expect(r.noProof).toBeUndefined();
      expect(r.cc).toBe('cc1');
    }
    // the text was British English and not proofed; the tracked change made it German
    const changed: TextRun = { text: 'data', lang: 'de-DE', fmt: 'Researcher|2026-01-01T00:00:00Z|{"lang":"en-GB","noProof":true}' };
    expect(decideFormatting([changed], false)[0]).toMatchObject({ lang: 'en-GB', noProof: true });
  });
});

describe('20. withFx does not leave an own shadowColor property on VectorContext', () => {
  it('keeps copy-shadow mode working on subsequent shadowed text', () => {
    const ctx = new VectorContext();
    const c = ctx as unknown as CanvasRenderingContext2D;
    withFx(c, { shadow: true, outline: '#000' }, 12)('A', 0, 0);
    expect('shadowColor' in ctx).toBe(false);
    withFx(c, { shadow: true }, 12)('B', 20, 0);
    expect(ctx.items.some((it) => it.kind === 'text' && it.text === 'B' && it.color === '#999999')).toBe(true);
  });
});

describe('21. editParas clears restart and startAt for Enter-created list items', () => {
  it('continues numbering from 1 to 2 instead of restarting at 1', () => {
    const paras = editParas([{ list: 'number', startAt: 1, restart: true }], 'First', 5, 5, '\n');
    expect(paras[1].restart).toBeUndefined();
    expect(paras[1].startAt).toBeUndefined();
    expect(listMarkers(paras)).toEqual(['1.', '2.']);
    expect(rt.plainText([{ text: 'First\n' }])).toBe('First\n');
  });
});

describe('22. DOCPROPERTY regex requires an exact Company name boundary', () => {
  it('matches Company and "Company" but rejects CompanyAddress and CompanyName', () => {
    expect(parseFieldInstr('DOCPROPERTY Company')).toEqual({ kind: 'field', code: 'company' });
    expect(parseFieldInstr('DOCPROPERTY "Company" \\* MERGEFORMAT')).toEqual({ kind: 'field', code: 'company' });
    expect(parseFieldInstr('DOCPROPERTY CompanyAddress')).toBeNull();
    expect(parseFieldInstr('DOCPROPERTY "CompanyName"')).toBeNull();
  });
});

describe('23. grammar a/an check recognizes vowel-sound Greek letters and Å', () => {
  it('accepts an before α, ω, ε and Å, and flags a before α', () => {
    expect(grammarIssues('an α-amino acid and an ω-fatty acid and an Å-scale')).toEqual([]);
    expect(grammarIssues('a β-sheet and an ε-caprolactam')).toEqual([]);
    const issues = grammarIssues('a α-amino acid');
    expect(issues).toHaveLength(1);
    expect(issues[0].fix).toBe('an');
  });
});

describe('24. captions and compound numbers in text boxes and footnotes are numbered in their place', () => {
  it('counts a Figure caption in a text box between the ones before and after it in the text', () => {
    const t: DocText = {
      ...newDocument(),
      runs: [{ text: 'Figure ' }, objectRun(1, {}), { text: '\n' }, objectRun(2, {}), { text: '\nFigure ' }, objectRun(3, {}), { text: ' see note' }, objectRun(5, {})],
      paras: [{}, {}, {}],
      objects: {
        1: { kind: 'seq', name: 'Figure' },
        2: { kind: 'textbox', runs: [{ text: 'Figure ' }, objectRun(4, {})], w: 100, h: 40, float: { wrap: 'square', x: 0, y: 0 } },
        3: { kind: 'seq', name: 'Figure' },
        4: { kind: 'seq', name: 'Figure' },
        5: { kind: 'note', runs: [{ text: 'Compound ' }, objectRun(6, {})] },
        6: { kind: 'seq', name: 'Compound' },
      },
    };
    const shown = fieldTexts(t);
    expect(shown.get(1)).toBe('1');
    expect(shown.get(4)).toBe('2');
    expect(shown.get(3)).toBe('3');
    expect(shown.get(6)).toBe('1');
    expect(compoundSeqs(t)).toEqual([6]);
  });
});
