// @vitest-environment jsdom
//
// Typing, paragraphs, line breaks, tabs, pasting and the grammar check, from a review of the
// text every mode shares: documents, captions, slides' text boxes and table cells.

import { describe, expect, it } from 'vitest';
import { TextEditing } from '../src/text/editing';
import { formatWhole } from '../src/text/format';
import { applyFormat } from '../src/text/format';
import { grammarIssues } from '../src/text/grammar';
import { htmlToRich, richToHtml } from '../src/text/html';
import { breakPoints, caretPos, layoutText, placeAt, placeInLine, wordAt, type TextFrame } from '../src/text/layout';
import { editParas, formatNumber, indentPatch, listMarkers } from '../src/text/paragraphs';
import { afterTyping, DEFAULT_TYPING, finishTyped } from '../src/text/typing';
import { decide, shownOnly, trackedReplace } from '../src/document/revisions';
import { notesLines } from '../src/deck/notes-pages';
import { layoutEntries } from '../src/deck/slide-refs';
import { DocLayouter } from '../src/document/doc-layout';
import { cellWidthRanges } from '../src/document/fit-columns';
import { SheetView } from '../src/ui/sheet-view';
import { chemPieces } from '../src/sheet/cell-text';
import { noteLabel } from '../src/document/document';
import { readOdt, writeOdt } from '../src/io/odt';
import { newDocument } from '../src/document/document';
import { strFromU8, unzipSync } from 'fflate';
import * as rt from '../src/richtext';
import type { ParaStyle, TextRun } from '../src/model';

// (5 points a character at 10 points; a character outside the basic plane counts once)
const measure = (t: string, s: number) => [...t].length * s * 0.5;
const editor = (text: string | TextRun[], paras?: ParaStyle[]) => {
  const ed = new TextEditing({ runs: typeof text === 'string' ? [{ text }] : text, paras, justify: 'left' }, {}, measure, 10);
  let clock = 0;
  ed.now = () => (clock += 5000);
  return ed;
};
const typing = (text = '', prefs = { ...DEFAULT_TYPING }) => {
  const ed = editor(text);
  ed.onTyped = (t) => afterTyping(ed, t, prefs);
  return { ed, type: (s: string) => { for (const ch of s) ed.type(ch); } };
};
const who = { author: 'Researcher', date: '2026-01-01T00:00:00Z' };
const linesOf = (f: TextFrame) => {
  const text = rt.plainText(f.runs);
  return layoutText(f, 10, measure).lines.map((l) => text.slice(l.start, l.end));
};
const doc = (text: string | TextRun[], more: Partial<TextFrame> = {}): TextFrame => ({ runs: typeof text === 'string' ? [{ text }] : text, justify: 'left', boxes: true, ...more });

describe('Backspace at the start of a hanging-indent paragraph', () => {
  it('takes the hanging indent off with the indent, in one step', () => {
    const ed = editor('A reference', [{ indent: 36, firstLine: -36 }]);
    ed.setCaret(0);
    ed.backspace();
    expect(ed.t.paras).toEqual([{}]);
    ed.undo();
    expect(ed.t.paras).toEqual([{ indent: 36, firstLine: -36 }]);
    expect(ed.canUndo).toBe(false);
  });
  it('Decrease Indent shortens the hanging indent and never puts the first line in the margin', () => {
    const ed = editor('A reference', [{ indent: 36, firstLine: -36 }]);
    ed.indent(-1);
    expect(ed.t.paras).toEqual([{ indent: 18, firstLine: -18 }]);
    ed.indent(-1);
    expect(ed.t.paras).toEqual([{}]);
    ed.undo();
    expect(ed.t.paras).toEqual([{ indent: 18, firstLine: -18 }]);
    // (room left of the first line is used first, and one put in the margin on purpose stays where it is)
    expect(indentPatch({ indent: 72, firstLine: -36 }, -1, 18)).toEqual({ indent: 54 });
    expect(indentPatch({ firstLine: -36 }, -1, 18)).toEqual({ indent: 0 });
    expect(indentPatch({ indent: 10, firstLine: -36 }, -1, 18)).toEqual({ indent: 0, firstLine: -26 });
    expect(indentPatch({ indent: 36, firstLine: -36 }, 1, 18)).toEqual({ indent: 54 });
  });
});

describe('pasting a table whose row starts with an empty cell', () => {
  const text = (html: string) => { const t = htmlToRich(html); return t && rt.plainText(t.runs); };
  it('starts the row on its own line, after a tab', () => {
    expect(text('<table><tr><td></td><td>Yield</td><td>ee</td></tr><tr><td>1</td><td>90</td><td>95</td></tr><tr><td></td><td>80</td><td>85</td></tr></table>'))
      .toBe('\tYield\tee\n1\t90\t95\n\t80\t85');
    expect(text('<p>Table 1</p><table><tr><td></td><td></td><td>ee</td></tr></table><p>after</p>')).toBe('Table 1\n\t\tee\nafter');
  });
  it('adds no line of its own where the empty cell holds an empty paragraph', () => {
    expect(text('<table><tr><td>a</td><td>b</td></tr><tr><td><p>&nbsp;</p></td><td><p>c</p></td></tr></table>')).toBe('a\tb\n\tc');
  });
  it('gives one style for each line, and nothing for a table with no text', () => {
    const t = htmlToRich('<table><tr><td></td><td>x</td></tr><tr><td></td><td>y</td></tr></table>')!;
    expect(t.paras).toHaveLength(2);
    expect(htmlToRich('<table><tr><td></td><td></td></tr><tr><td></td><td></td></tr></table>')).toBeNull();
  });
});

describe('Chinese and Japanese text', () => {
  // The rules checked are those of the Unicode Line Breaking Algorithm, UAX #14
  // (https://www.unicode.org/reports/tr14/): LB31, LB13, LB14, LB19a, LB21, LB22 and LB9.
  it('wraps between characters, in a document and in a text box', () => {
    for (const boxes of [true, undefined]) {
      expect(linesOf({ runs: [{ text: '化学反应式化学反应式' }], justify: 'left', wrap: 22, boxes })).toEqual(['化学反应', '式化学反', '应式']);
      expect(linesOf({ runs: [{ text: 'ひらがなカタカナ' }], justify: 'left', wrap: 22, boxes })).toEqual(['ひらがな', 'カタカナ']);
    }
  });
  it('does not start a line with closing punctuation or end one with an opening bracket', () => {
    expect(linesOf(doc('化学反应。化学', { wrap: 20 }))).toEqual(['化学反', '应。化学']);
    expect(linesOf(doc('化学反（应式）', { wrap: 20 }))).toEqual(['化学反', '（应式）']);
    expect(breakPoints('他说“好”了')).toEqual([1, 2, 5, 6]);
    expect(breakPoints('データー')).toEqual([2, 4]);
    expect(breakPoints('中……文')).toEqual([3, 4]);
    expect(breakPoints('中——文')).toEqual([3, 4]);
  });
  it('breaks beside Latin words and numbers, not inside them, nor inside a character', () => {
    expect(breakPoints('加入NaCl溶液')).toEqual([1, 2, 6, 7, 8]);
    // (U+20BB7, outside the basic plane; and a kana with a combining voiced mark, U+3099)
    expect(breakPoints('\u{20bb7}野家')).toEqual([2, 3, 4]);
    expect(breakPoints('か\u3099き')).toEqual([2, 3]);
    expect(breakPoints('中\u00a0文')).toEqual([3]);
  });
  it('wraps in a spreadsheet cell too', () => {
    const wrap = (SheetView.prototype as unknown as { wrapLines(t: string, font: string, w: number): string[] }).wrapLines;
    const at = (t: string, w: number) => wrap.call(Object.assign(Object.create(SheetView.prototype) as object, { textWidth: (s: string) => s.length * 5 }), t, '', w);
    expect(at('化学反应式。化学', 25)).toEqual(['化学反应', '式。化学']);
    expect(at('one two three', 40)).toEqual(['one two', 'three']);
  });
  it('is measured by its widest character when a table is fitted to its contents', () => {
    // (a font whose い is narrower than its other characters)
    const lay = new DocLayouter({ measure: (s, size) => [...s].reduce((w, ch) => w + (ch === 'い' ? 0.5 : 1) * size, 0), drawingSize: () => ({ w: 1, h: 1 }) });
    const min = (text: string) => cellWidthRanges(lay, newDocument(), { cols: [100], rows: [[{ runs: [{ text }] }]], lines: 'grid' })[0][0]!.min;
    expect(min('いいあ')).toBeCloseTo(min('あ'), 6);
    expect(min('いいあ')).toBeGreaterThan(min('いい'));
  });
  it('wraps in printed notes pages and the references on a slide too', () => {
    const m = (s: string): number => s.length * 5;
    expect(notesLines('化学反应式。化学', { x: 0, y: 0, w: 25, h: 100 }, 10, m).map((l) => l.text)).toEqual(['化学反应', '式。化学']);
    expect(layoutEntries([{ id: 'a', label: '', pieces: [{ text: '化学反应式。化学' }] }], 25, 10, m).map((l) => l.pieces.map((p) => p.text).join(''))).toEqual(['化学反应', '式。化学']);
  });
  it('leaves other text as it was', () => {
    expect(breakPoints('the tert-butyl group', undefined, true)).toEqual([4, 9, 15, 20]);
    expect(breakPoints('EtOAc/hexanes −78 °C', undefined, true)).toEqual([14, 18, 20]);
  });
});

describe('pasting a copied line in front of a paragraph', () => {
  const heading: ParaStyle = { style: 'Heading1' };
  it('leaves the heading a heading, with the pasted line in its own style', () => {
    const ed = editor('Body line\nMore\nResults', [{ align: 'center' }, {}, heading]);
    ed.select(0, 10);
    const got = ed.selected();
    expect(got.paras).toHaveLength(2);
    ed.setCaret(15);
    ed.replaceSelection(got.runs, got.paras);
    expect(ed.text).toBe('Body line\nMore\nBody line\nResults');
    expect(ed.t.paras).toEqual([{ align: 'center' }, {}, { align: 'center' }, heading]);
  });
  it('keeps a list item an item, and its start number, but not a page break twice', () => {
    expect(editParas([{ list: 'number', startAt: 3 }], 'Item', 0, 0, 'x\n', [{}, {}])).toEqual([{}, { list: 'number', startAt: 3 }]);
    expect(editParas([{ ...heading, pageBreak: true }], 'Head', 0, 0, 'x\n', [{}, {}])).toEqual([{ pageBreak: true }, heading]);
  });
  it('keeps the next paragraph when a whole line is replaced by a copied one', () => {
    expect(editParas([{}, { ...heading, marks: ['Intro'] }], 'Body\nHead', 0, 5, 'x\n', [{ align: 'center' }, {}])).toEqual([{ align: 'center' }, { ...heading, marks: ['Intro'] }]);
  });
  it('leaves a Shift+Enter line in its item after pasted items of the same list', () => {
    const paras: ParaStyle[] = [{ list: 'number' }, { list: 'number', cont: true, soft: true }];
    const items: ParaStyle[] = [{ list: 'number' }, { list: 'number' }, {}];
    expect(editParas(paras, 'one\ntwo', 4, 4, 'x\ny\n', items)).toEqual([paras[0], items[0], items[1], paras[1]]);
    // (after other text there is no item for it to go on in)
    expect(editParas(paras, 'one\ntwo', 4, 4, 'x\n', [{}, {}])[2]).toEqual({ list: 'number' });
  });
  it('does so with Track Changes on', () => {
    const got = trackedReplace({ runs: [{ text: 'Head' }], paras: [heading] }, 0, 0, [{ text: 'x\n' }], [{}, {}], who);
    expect(got.t.paras).toEqual([{}, heading]);
  });
});

describe('deleting a blank line or whole paragraph above a heading', () => {
  const heading: ParaStyle = { style: 'Heading1', marks: ['Results'] };
  it('leaves the heading a heading', () => {
    const ed = editor('One\n\nResults', [{}, {}, heading]);
    ed.setCaret(4);
    ed.deleteForward();
    expect(ed.t.paras).toEqual([{}, heading]);
    ed.undo();
    ed.setCaret(5);
    ed.backspace();
    expect(ed.t.paras).toEqual([{}, heading]);
    expect(editParas([{ style: 'Heading2' }, {}, heading], 'Two\nBody\nResults', 0, 9, '')).toEqual([heading]);
  });
  it('keeps a section, page break and list number that began at the paragraph deleted', () => {
    const section = { kind: 'nextPage' } as unknown as ParaStyle['section'];
    expect(editParas([{}, { section, pageBreak: true }, heading], 'a\n\nb', 2, 3, '')).toEqual([{}, { ...heading, section, pageBreak: true }]);
    expect(editParas([{ list: 'number', startAt: 3 }, { list: 'number' }], 'a\nb', 0, 2, '')).toEqual([{ list: 'number', startAt: 3 }]);
    // (the second line of an item whose first line goes is the item)
    expect(editParas([{ list: 'number' }, { list: 'number', cont: true, soft: true }], 'a\nb', 0, 2, '')).toEqual([{ list: 'number' }]);
  });
  it('leaves it one when the blank line is selected and typed over', () => {
    const ed = editor('One\n\nResults', [{}, {}, heading]);
    ed.select(4, 5);
    ed.type('x');
    expect(ed.text).toBe('One\nxResults');
    expect(ed.t.paras).toEqual([{}, heading]);
  });
  it('still joins a paragraph to one with text left in it', () => {
    expect(editParas([{ align: 'center' }, { style: 'Heading1' }], 'One\nTwo', 3, 4, '')).toEqual([{ align: 'center' }]);
  });
  it('does so when the deletion was tracked, accepted or hidden, in several looks', () => {
    const t = { runs: [{ text: 'Old' , bold: true }, { text: ' line\nResults' }] as TextRun[], paras: [{}, heading] };
    const del = trackedReplace(t, 0, 9, [], undefined, who).t;
    expect(decide(del, true).paras).toEqual([heading]);
    expect(shownOnly(del, { mode: 'simple' }).paras).toEqual([heading]);
    // (text put in while tracking goes for real)
    const ins = { runs: [{ text: 'New', bold: true, rev: 'ins|Researcher|2026-01-01T00:00:00Z' }, { text: ' line\n', rev: 'ins|Researcher|2026-01-01T00:00:00Z' }, { text: 'Results' }] as TextRun[], paras: [{}, heading] };
    const cut = trackedReplace(ins, 0, 9, [], undefined, who).t;
    expect(rt.plainText(cut.runs)).toBe('Results');
    expect(cut.paras).toEqual([heading]);
  });
});

describe('paragraph commands on a line selected with Shift+Down', () => {
  it('change that paragraph and not the next', () => {
    const ed = editor('One\nTwo\nThree');
    ed.select(0, 4);
    expect(ed.selectedParas()).toEqual([0, 0]);
    ed.align('center');
    expect(ed.t.paras).toEqual([{ align: 'center' }, {}, {}]);
    ed.list('bullet');
    expect(ed.t.paras[1]).toEqual({});
    ed.paintLook({ run: {}, para: { align: 'right' } });
    expect(ed.t.paras[1]).toEqual({});
    // (what is copied still has a style for each line break and one more)
    expect(ed.selected().paras).toHaveLength(2);
  });
  it('and the buttons show that paragraph, from either end of the selection', () => {
    for (const [a, b] of [[0, 4], [4, 0]]) {
      const ed = editor('One\nTwo', [{ align: 'center' }, { align: 'right' }]);
      ed.select(a, b);
      expect(ed.currentAlign()).toBe('center');
      ed.setCaret(4);
      expect(ed.currentAlign()).toBe('right');
    }
  });
  it('change every paragraph when the whole text is selected, an empty last one too', () => {
    const ed = editor('One\n');
    ed.selectAll();
    ed.align('center');
    expect(ed.t.justify).toBe('center');
    expect(formatWhole({ runs: [{ text: 'One\n' }] }, { kind: 'list', list: 'bullet' }, {}, 10).paras).toEqual([{ list: 'bullet' }, { list: 'bullet' }]);
  });
});

describe('a look the text already has', () => {
  it('makes no step of Undo and keeps Redo', () => {
    const ed = editor([{ text: 'Some ', size: 12 }, { text: 'text', size: 12, bold: true }]);
    ed.select(0, 4);
    ed.toggle('italic');
    ed.undo();
    const same = () => { expect(ed.canUndo).toBe(false); expect(ed.canRedo).toBe(true); };
    ed.select(0, 9);
    ed.setStyle({ size: 12 });
    same();
    ed.setStyleEach(() => ({ size: 12 }));
    same();
    ed.select(0, 9);
    ed.update({ ...ed.t, runs: ed.t.runs.map((r) => ({ ...r })) }, 'Clear Formatting');
    same();
    ed.setStyle({ size: 14 });
    expect(ed.canUndo).toBe(true);
  });
  it('Clear Formatting on plain text neither', () => {
    const ed = editor('plain');
    ed.selectAll();
    ed.clearFormatting();
    expect(ed.canUndo).toBe(false);
  });
});

describe('a link the text already has', () => {
  it('makes no step of Undo, nor does Remove Link where there is none', () => {
    const ed = editor('see here');
    ed.select(4, 8);
    ed.setLink('https://example.com/');
    const steps = ed.lastStep;
    ed.setLink('https://example.com/');
    expect(ed.lastStep).toBe(steps);
    ed.setLink('https://example.org/');
    expect(ed.lastStep).not.toBe(steps);
    ed.undo();
    ed.select(0, 3);
    ed.removeLink();
    expect(ed.canRedo).toBe(true);
  });
});

describe('Backspace after Shift+Enter', () => {
  it('takes out the line break in a list item', () => {
    const ed = editor('Item', [{ list: 'number' }]);
    ed.enter(true);
    ed.backspace();
    expect(ed.text).toBe('Item');
    expect(ed.t.paras).toEqual([{ list: 'number' }]);
  });
  it('and in an indented paragraph of a document', () => {
    const ed = editor('Text', [{ indent: 36, firstLine: 18 }]);
    ed.enter(true, true);
    ed.backspace();
    expect(ed.text).toBe('Text');
    expect(ed.t.paras).toEqual([{ indent: 36, firstLine: 18 }]);
  });
});

describe('a and an in the grammar check', () => {
  const articles = (t: string) => grammarIssues(t).filter((x) => /sound/.test(x.message)).map((x) => `${t.slice(x.start, x.end)}>${x.fix}`);
  it('takes un- before a stem starting with i for a vowel sound', () => {
    for (const w of ['unidentified', 'unintended', 'unimportant', 'uninhibited', 'unisolated', 'unilluminated', 'unirradiated', 'unisolated', 'uninsulated', 'unimpaired', 'unitalicized']) {
      expect(articles(`This gave an ${w} byproduct.`)).toEqual([]);
      expect(articles(`This gave a ${w} byproduct.`)).toEqual(['a>an']);
    }
    for (const w of ['unit', 'unique', 'universal', 'uniform', 'union', 'unified', 'unicorn', 'unilateral', 'unimolecular', 'unidirectional', 'uniaxial', 'univalent', 'uninuclear', 'unidentate', 'uninegative', 'uninodal', 'unital', 'unimodal', 'united', 'unitary']) {
      expect(articles(`This is a ${w} step.`)).toEqual([]);
      expect(articles(`This is an ${w} step.`)).toEqual(['an>a']);
    }
  });
});

describe('abbreviations read as words in the grammar check', () => {
  const articles = (t: string) => grammarIssues(t).filter((x) => /sound/.test(x.message)).map((x) => `${t.slice(x.start, x.end)}>${x.fix}`);
  it('leaves a MOF and a HOMO–LUMO gap, and still finds a FTIR', () => {
    expect(articles('We made a MOF with a HOMO–LUMO gap, a LUMO and a SOMO.')).toEqual([]);
    expect(articles('We made a MOF-5 film.')).toEqual([]);
    expect(articles('It is a HAT step of a MOM ether, a MEM ether, a NICS value, a MIL-101 film and a LED lamp.')).toEqual([]);
    expect(articles('We took a FTIR spectrum and an DFT study.')).toEqual(['a>an', 'an>a']);
  });
});

describe('justified lines with a tab', () => {
  it('stretch only the spaces after the last tab', () => {
    for (const boxes of [true, undefined]) {
      const f: TextFrame = { runs: [{ text: 'Figure 1.\tLong caption of several words here' }], paras: [{ indent: 60, firstLine: -60 }], justify: 'justify', wrap: 160, boxes };
      const lay = layoutText(f, 10, measure);
      expect(lay.lines.length).toBeGreaterThan(1);
      const after = lay.lines[0].pieces.find((g) => g.text.startsWith('Long'))!;
      expect(after.x).toBeCloseTo(60, 6);
      expect(after.x + after.w).toBeGreaterThanOrEqual(160 - 1e-6);
      expect(lay.lines[0].pieces[0].spread).toBeUndefined();
      expect(lay.lines[1].x).toBeCloseTo(60, 6);
    }
  });
  it('are filled as before without one', () => {
    const l = layoutText(doc('aaa bbb ccc ddd eee', { justify: 'justify', wrap: 60 }), 10, measure).lines[0];
    expect(l.width).toBeCloseTo(60, 6);
  });
});

describe('characters of two code units under the mouse', () => {
  const text = 'a 𝑥𝑦 😀 b';
  const lay = layoutText({ runs: [{ text }], justify: 'left' }, 10, (t, s) => t.length * s * 0.5);
  const halves = [...text].reduce<{ at: number; bad: number[] }>((o, ch) => ({ at: o.at + ch.length, bad: ch.length > 1 ? [...o.bad, o.at + 1] : o.bad }), { at: 0, bad: [] }).bad;
  it('a click never goes between the halves', () => {
    expect(halves).toHaveLength(3);
    for (let x = 0; x < 80; x += 1) {
      expect(halves).not.toContain(placeInLine(lay, 0, x).offset);
      expect(halves).not.toContain(placeAt(lay, x, 0).offset);
    }
    expect(caretPos(lay, 4).x).toBeCloseTo(20);
  });
  it('nor where the halves are in two runs', () => {
    const two = layoutText({ runs: [{ text: 'a\ud835' }, { text: '\udc65b', bold: true }], justify: 'left' }, 10, (t, s) => t.length * s * 0.5);
    for (let x = 0; x < 25; x += 1) expect(placeInLine(two, 0, x).offset).not.toBe(2);
  });
  it('a double-click selects whole characters', () => {
    for (const at of [2, 3, 4, 5, 6]) expect(wordAt(text, at)).toEqual([2, 6]);
    for (const at of [7, 8]) expect(wordAt(text, at)).toEqual([7, 9]);
    expect(wordAt('one two', 4)).toEqual([4, 7]);
    expect(wordAt('one', 3)).toEqual([0, 3]);
    expect(wordAt('', 0)).toEqual([0, 0]);
    expect(wordAt('a\n\nb', 2)).toEqual([2, 2]);
  });
});

describe('a deleted tab a markup view hides', () => {
  it('takes no room, and does not count for the tab before it', () => {
    const at = (runs: TextRun[], tabs?: ParaStyle['tabs']) => layoutText(doc(runs, { wrap: 400, paras: [tabs ? { tabs } : {}] }), 10, measure).lines[0].pieces.find((g) => g.text === 'B')!.x;
    expect(at([{ text: 'A\t' }, { text: '\t', hide: true }, { text: 'B' }])).toBeCloseTo(36);
    expect(at([{ text: 'A' }, { text: '\t', hide: true }, { text: '\tB' }])).toBeCloseTo(36);
    // (the text lined up at a right stop is all that shows after the tab)
    expect(at([{ text: 'A\tCC' }, { text: '\t', hide: true }, { text: 'B' }], [{ pos: 100, kind: 'right' }])).toBeCloseTo(95);
  });
});

describe('tab-separated text without spaces in a document', () => {
  const values = Array.from({ length: 30 }, (_, i) => String(100 + i));
  it('goes on to the next line at the right margin, each line on the tab stops', () => {
    const lay = layoutText(doc(values.join('\t'), { wrap: 200 }), 10, measure);
    expect(lay.lines).toHaveLength(5);
    for (const l of lay.lines) {
      expect(l.width).toBeLessThanOrEqual(200 + 1e-6);
      expect(l.pieces.filter((g) => !g.tab).map((g) => g.x)).toEqual([0, 36, 72, 108, 144, 180].map((x) => expect.closeTo(x, 6)));
    }
  });
  it('fits the tabs of each line to its own stops', () => {
    const tabs: ParaStyle['tabs'] = [{ pos: 50, kind: 'left' }, { pos: 100, kind: 'left' }, { pos: 150, kind: 'left' }];
    const lay = layoutText(doc(values.slice(0, 12).join('\t'), { wrap: 190, paras: [{ tabs }] }), 10, measure);
    expect(lay.lines).toHaveLength(3);
    for (const l of lay.lines) expect(l.pieces.filter((g) => !g.tab).map((g) => g.x)).toEqual([0, 50, 100, 150].map((x) => expect.closeTo(x, 6)));
  });
  it('goes on past a center or right stop too, once its stops are used', () => {
    const tabs: ParaStyle['tabs'] = [{ pos: 100, kind: 'center' }, { pos: 200, kind: 'right' }];
    const lay = layoutText(doc(values.join('\t'), { wrap: 200, paras: [{ tabs }] }), 10, measure);
    expect(lay.lines.length).toBeGreaterThan(5);
    for (const l of lay.lines) for (const g of l.pieces) expect(g.x + g.w).toBeLessThanOrEqual(200 + 1e-6);
    expect(lay.lines[0].pieces.filter((g) => !g.tab).map((g) => g.x)).toEqual([0, 92.5, 185].map((x) => expect.closeTo(x, 6)));
  });
  it('keeps the page number of a contents line with the words before it', () => {
    expect(linesOf(doc('A long heading\t12', { wrap: 75, paras: [{ tabs: [{ pos: 75, kind: 'right' }] }] }))).toEqual(['A long ', 'heading\t12']);
  });
});

describe('lettered lists past z', () => {
  it('repeat the letter, as notes and pages do', () => {
    for (const n of [1, 26, 27, 28, 52, 53, 2600, 2601]) {
      expect(formatNumber(n, 'lowerLetter')).toBe(noteLabel(n, 'lowerLetter'));
      expect(formatNumber(n, 'upperLetter')).toBe(noteLabel(n, 'upperLetter'));
    }
    const paras: ParaStyle[] = [{ list: 'number' }, ...Array.from({ length: 28 }, (): ParaStyle => ({ list: 'number', level: 1 }))];
    expect(listMarkers(paras)[28]).toBe('bb.');
    // (copied for other programs: still a lettered list)
    const html = richToHtml({ runs: [{ text: 'x' }], paras: [{ list: 'number', level: 0, scheme: 'own:a%1.', startAt: 28 }] });
    expect(html).toContain('type="a"');
  });
  it('are written so in an OpenDocument file', async () => {
    // (style:num-letter-sync, OpenDocument 1.3 Part 3: the letters repeated, aa, bb, rather than counted on)
    const d = newDocument();
    const paras: ParaStyle[] = [{ list: 'number' }, { list: 'number', level: 1 }];
    const files = unzipSync(await writeOdt({ ...d, runs: [{ text: 'a\nb' }], paras }));
    const xml = Object.keys(files).filter((n) => n.endsWith('.xml')).map((n) => strFromU8(files[n])).join('');
    expect(xml).toContain('style:num-format="a" style:num-letter-sync="true"');
    // (and read back, the 28th is numbered as it was)
    const many: ParaStyle[] = [{ list: 'number' }, ...Array.from({ length: 28 }, (): ParaStyle => ({ list: 'number', level: 1 }))];
    const back = readOdt(await writeOdt({ ...d, runs: [{ text: many.map(() => 'x').join('\n') }], paras: many })).doc;
    expect(listMarkers(back.paras)[28]).toBe('bb.');
  });
});

describe('Bullets and Numbering on a list with a Shift+Enter line', () => {
  const list = (kind: 'bullet' | 'number', soft?: true): ParaStyle[] => [{ list: kind }, { list: kind, cont: true, ...(soft ? { soft } : {}) }, { list: kind }];
  it('keep the line in its item, and take the list off', () => {
    for (const soft of [undefined, true] as const) {
      const ed = editor('a\nb\nc', list('bullet', soft));
      ed.selectAll();
      ed.list('number');
      expect(ed.t.paras).toEqual(list('number', soft));
      ed.list('number');
      expect(ed.t.paras.some((p) => p.list)).toBe(false);
    }
  });
  it('change the whole item from the Shift+Enter line in it', () => {
    for (const at of [2, 0]) {
      const ed = editor('a\nb\nc', list('bullet', true));
      ed.setCaret(at);
      ed.list('number');
      expect(ed.t.paras).toEqual([{ list: 'number' }, { list: 'number', cont: true, soft: true }, { list: 'bullet' }]);
      ed.list('number');
      expect(ed.t.paras.map((p) => p.list)).toEqual([undefined, undefined, 'bullet']);
      ed.undo();
      expect(ed.t.paras[1].cont).toBe(true);
    }
  });
  it('make one item of a paragraph with a line break in a document', () => {
    const ed = editor('a\nb', [{}, { soft: true }]);
    ed.selectAll();
    ed.list('bullet');
    expect(listMarkers(ed.t.paras)).toEqual(['•', null]);
  });
});

describe('core@shell formulas as they are typed', () => {
  const subs = (s: string) => { const { ed, type } = typing(); type(s); return ed.t.runs.filter((r) => r.sub).map((r) => r.text).join(''); };
  it('get their subscripts', () => {
    expect(subs('Fe3O4@SiO2 ')).toBe('342');
    expect(subs('(Fe3O4@SiO2) ')).toBe('342');
    expect(subs('with Fe3O4@SiO2. ')).toBe('342');
    // (a core or shell with no number, one with a letter in front, one in brackets of its own, more than one shell)
    for (const [s, want] of [['Au@SiO2 ', '2'], ['CdSe@CeO2. ', '2'], ['γ-Fe2O3@SiO2 ', '232'], ['(NH4)2SO4@C ', '424'], ['Fe3O4@C ', '34'], ['Fe3O4@C. ', '34'], ['(Fe3O4@Au). ', '34'], ['Au@SiO2@Pd ', '2']]) expect([s, subs(s)]).toEqual([s, want]);
  });
  it('and e-mail addresses stay as they are', () => {
    for (const s of ['jdoe@example.com ', 'CO2@example.com ', 'jdoe-CO2@example.com ']) {
      const { ed, type } = typing();
      type(s);
      expect(ed.t.runs.some((r) => r.sub)).toBe(false);
      expect(ed.t.runs[0].link).toBe(`mailto:${s.trim()}`);
    }
    const lowered = (t: string) => chemPieces(t).filter((p) => p.pos === 'sub').map((p) => p.text).join('');
    expect(lowered('CO2@example.com wrote')).toBe('');
    expect(lowered('Fe3O4@SiO2. ok')).toBe('342');
  });
});

describe('a web address typed after an opening bracket', () => {
  it('is linked and its text left as typed', () => {
    for (const [open, close] of [['(', ')'], ['[', ']'], ['“', '”'], ['("', '")'], ['<', '>'], ['（', '）']]) {
      const { ed, type } = typing();
      type(`see ${open}https://example.com/CO2/uM/data${close} `);
      expect(ed.text).toBe(`see ${open}https://example.com/CO2/uM/data${close} `);
      expect(ed.t.runs.some((r) => r.sub)).toBe(false);
      expect(ed.t.runs.filter((r) => r.link).map((r) => [r.text, r.link])).toEqual([['https://example.com/CO2/uM/data', 'https://example.com/CO2/uM/data']]);
    }
    const { ed, type } = typing();
    type('(jdoe@example.com) ');
    expect(ed.t.runs.filter((r) => r.link).map((r) => [r.text, r.link])).toEqual([['jdoe@example.com', 'mailto:jdoe@example.com']]);
  });
});

it('applies a look from the buttons to a line and keeps its neighbors', () => {
  const ed = editor('One\nTwo', [{}, { align: 'right' }]);
  ed.select(0, 4);
  applyFormat(ed, { kind: 'indent', by: 1 });
  expect(ed.t.paras[1]).toEqual({ align: 'right' });
});

describe('a word typed in a cell or caption, when it is closed', () => {
  const subs = (ed: TextEditing) => ed.t.runs.filter((r) => r.sub).map((r) => r.text).join('');
  it('is finished after another change is undone and redone', () => {
    const { ed, type } = typing();
    type('CH2Cl2');
    ed.select(0, 2);
    ed.setStyle({ bold: true });
    ed.undo();
    ed.redo();
    ed.undo();
    ed.setCaret(6);
    finishTyped(ed);
    expect(subs(ed)).toBe('22');
  });
  it('is left as typed after its own formatting is undone', () => {
    const { ed, type } = typing();
    type('CH2Cl2)');
    expect(subs(ed)).toBe('22');
    ed.undo();
    finishTyped(ed);
    expect(subs(ed)).toBe('');
  });
  it('is not taken for the next word after a replacement that made the text shorter', () => {
    const { ed, type } = typing('CH2Cl2', { ...DEFAULT_TYPING, replacements: [['-->', '→']] });
    ed.setCaret(0);
    type('--> ');
    expect(ed.text).toBe('→ CH2Cl2');
    ed.setCaret(8);
    finishTyped(ed);
    expect(subs(ed)).toBe('');
  });
});
