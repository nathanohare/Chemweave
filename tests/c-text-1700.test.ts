// @vitest-environment jsdom
// Document text and Format Painter: low-severity faults of batch 1700.

import { describe, expect, it } from 'vitest';
import { handLooks, withLooks } from '../src/design/frame-labels';
import { docMode } from './doc-mode-harness';
import { partFromSelection } from '../src/document/quick-parts';
import { newDocument, type DocText } from '../src/document/document';
import { insertTitledBlock } from '../src/document/insert-block';
import { similarRanges } from '../src/document/goto';
import { paintRuns, runLook } from '../src/format-painter';
import type { TextRun } from '../src/model';
import * as rt from '../src/richtext';
import { TextEditing } from '../src/text/editing';
import { wordAt } from '../src/text/layout';
import { Speller } from '../src/text/spelling';
import { afterTyping, DEFAULT_TYPING } from '../src/text/typing';

const measure = (text: string, size: number) => text.length * size * 0.5;

describe('an address made of two formulas', () => {
  const typed = (text: string, runs: TextRun[] = [{ text: '' }]) => {
    const ed = new TextEditing({ runs }, {}, measure, 10);
    ed.onTyped = (t) => afterTyping(ed, t, DEFAULT_TYPING);
    ed.setCaret(rt.plainText(runs).length);
    for (const c of text) ed.type(c);
    return ed;
  };
  it('is on the line once it is a link, in the same step of Undo', () => {
    const ed = typed('Fe3O4@SiO2.example.org ');
    const link = ed.t.runs.filter((r) => r.link);
    expect(rt.plainText(link)).toBe('Fe3O4@SiO2.example.org');
    expect(link.some((r) => r.sub || r.sup || r.formula)).toBe(false);
    ed.undo();
    expect(ed.t.runs.some((r) => r.link)).toBe(false);
    expect(ed.text).toBe('Fe3O4@SiO2.example.org ');
  });
  it('is on the line in formula style too', () => {
    const ed = typed(' ', [{ text: 'www.h2o.example.org', formula: true }]);
    expect(ed.t.runs[0]).toMatchObject({ text: 'www.h2o.example.org', link: expect.any(String) });
    expect(ed.t.runs[0].formula).toBeUndefined();
  });
  it('keeps a reference mark raised against an address', () => {
    const ed = typed(' ', [{ text: 'www.example.org' }, { text: '1', sup: true }]);
    expect(ed.t.runs.find((r) => r.text === '1')?.sup).toBe(true);
  });
  it('keeps an address raised as a whole raised', () => {
    const ed = typed(' ', [{ text: 'www.example.org', sup: true }]);
    expect(ed.t.runs[0]).toMatchObject({ text: 'www.example.org', sup: true, link: expect.stringContaining('www.example.org') });
  });
});

describe('text effects kept from Word and PowerPoint, painted', () => {
  const GLOW = '<w14:glow w14:rad="63500"><w14:srgbClr w14:val="FF0000"/></w14:glow>';
  const BORDER = '<w:bdr w:val="single" w:sz="4"/>', RTL = '<w:rtl/>', DOT = '<w:em w:val="dot"/>';
  const word: TextRun = { text: 'glow', bold: true, wfx: GLOW, wrx: JSON.stringify({ c: '<w:webHidden/>', e: BORDER, g: RTL + DOT }) };
  it('go with the look, without what is not look', () => {
    const out = paintRuns([{ text: 'plain' }], 0, 5, runLook(word));
    expect(out).toEqual([{ text: 'plain', bold: true, wfx: GLOW, wrx: JSON.stringify({ e: BORDER, g: DOT }) }]);
  });
  it('are taken off by a plain look, the direction staying', () => {
    const [r] = paintRuns([word], 0, 4, runLook({ italic: true }));
    expect(r).toEqual({ text: 'glow', italic: true, wrx: JSON.stringify({ c: '<w:webHidden/>', g: RTL }) });
  });
  it('are put in the order of the file beside what the text has', () => {
    const own: TextRun = { text: 'x', wrx: JSON.stringify({ g: RTL }) };
    expect(paintRuns([own], 0, 1, runLook(word))[0].wrx).toBe(JSON.stringify({ e: BORDER, g: RTL + DOT }));
  });
  it('go with the theme color, theme font and shading pattern they came with, and leave a fitted width behind', () => {
    const theme = { shd: 'pct15', thc: 'w:themeColor="accent2"', thcv: '#ed7d31', thf: 'w:asciiTheme="majorHAnsi"', thfv: 'Calibri Light' };
    const run: TextRun = { text: 'abc', color: '#ed7d31', font: 'Calibri Light', wrx: JSON.stringify({ f: '<w:fitText w:val="500"/>', ...theme }) };
    expect(JSON.parse(paintRuns([{ text: 'x' }], 0, 1, runLook(run))[0].wrx!)).toEqual(theme);
    // (its own look painted on it changes nothing)
    expect(JSON.parse(paintRuns([run], 0, 3, runLook(run))[0].wrx!)).toEqual(JSON.parse(run.wrx!));
  });
  it('do the same on slides', () => {
    const fill = '<a:gradFill/>';
    const from: TextRun = { text: 'a', pfx: JSON.stringify({ a: ' altLang="fr-FR"', fill, c: null }) };
    const to: TextRun = { text: 'b', pfx: JSON.stringify({ a: ' altLang="de-DE"', fx: '<a:effectLst/>' }) };
    const [r] = paintRuns([to], 0, 1, runLook(from));
    expect(JSON.parse(r.pfx!)).toEqual({ a: ' altLang="de-DE"', fill, c: null });
    expect(JSON.parse(paintRuns([to], 0, 1, runLook({}))[0].pfx!)).toEqual({ a: ' altLang="de-DE"' });
  });
  it('take no harm from kept text that cannot be read', () => {
    for (const bad of ['"abc"', '[1]', '5', '{', 'null']) {
      expect(paintRuns([{ text: 'a', wrx: bad, pfx: bad }], 0, 1, runLook({ wrx: bad, pfx: bad, bold: true }))).toEqual([{ text: 'a', bold: true }]);
    }
  });
});

describe('Select Text with Similar Formatting', () => {
  const at0 = (runs: TextRun[]) => similarRanges(runs, 0, () => ({}), true);
  it('tells kinds of underline, their colors, double strikethrough and raised text apart', () => {
    const looks: [Partial<TextRun>, Partial<TextRun>][] = [
      [{ underline: true, ukind: 'double' }, { underline: true }],
      [{ underline: true, ucolor: '#ff0000' }, { underline: true }],
      [{ strike: true, dstrike: true }, { strike: true }],
      [{ raise: 3 }, {}],
    ];
    for (const [a, b] of looks) expect(at0([{ text: 'aa', ...a }, { text: 'bb', ...b }, { text: 'cc', ...a }])).toEqual([[0, 2], [4, 6]]);
  });
  it('takes no notice of the kind of an underline that is off, or of single by name', () => {
    expect(at0([{ text: 'aa', ukind: 'double', ucolor: '#ff0000', dstrike: true }, { text: 'bb' }])).toEqual([[0, 4]]);
    expect(at0([{ text: 'aa', underline: true, ukind: 'single' }, { text: 'bb', underline: true }])).toEqual([[0, 4]]);
  });
});

describe('looks set by hand on a label of a diagram drawn again', () => {
  it('keep the kind of underline, double strikethrough and raised position', () => {
    const hand = { underline: true, ukind: 'double', ucolor: '#ff0000', strike: true, dstrike: true, raise: 2 };
    expect(withLooks([{ text: 'TS1', size: 12 }], handLooks([{ text: 'TS1', size: 10, ...hand }], [{ text: 'TS1', size: 10 }]))).toEqual([{ text: 'TS1', size: 12, ...hand }]);
  });
});

describe('a word with a superscript reference number', () => {
  const sp = new Speller({ english: 'reaction\nthe\nbased\n', chemistry: '', lab: '' });
  /** The words underlined in a text whose raised characters stand between ^ and ^. */
  const wrong = (s: string) => {
    const up: boolean[] = []; let text = '', on = false;
    for (const c of s) { if (c === '^') on = !on; else { up.push(on); text += c; } }
    return sp.misspelled(text, (i) => up[i]).map(([a, b]) => text.slice(a, b));
  };
  it('is checked without it', () => {
    expect(wrong('the reacton^1^')).toEqual(['reacton']);
    expect(wrong('the reacton^1,2^, the')).toEqual(['reacton']);
    expect(wrong('the reacton.^3^ the')).toEqual(['reacton']);
    expect(wrong('the reacton¹')).toEqual(['reacton']);
    for (const mark of ['^1–3^', '^1-3^', '¹⁻³', '^[1]^', '^1, 2^', '\ufffc']) expect([mark, wrong(`the reacton${mark} the`)]).toEqual([mark, ['reacton']]);
    expect(wrong('teh^1^')).toEqual(['teh']);
    expect(wrong('the reaction^12^ the reaction^1^-based')).toEqual([]);
  });
  it('leaves units, hybridization, charges and names with figures alone', () => {
    for (const s of ['xq^3^', 'Csp^3^', 'qwertz^2+^', 'qwertz^2-^', 'qwertz⁻¹', 'qwertz2', 'qwertz^2^x', 'qwertz^−1^']) expect([s, wrong(s)]).toEqual([s, []]);
  });
});

describe('an emoji of several parts and a letter with an accent of its own', () => {
  const FAMILY = '\u{1F468}\u200d\u{1F469}\u200d\u{1F467}', THUMB = '\u{1F44D}\u{1F3FD}', E = 'e\u0301', FLAG = '\u{1F1FA}\u{1F1F8}';
  const editor = (text: string, at: number) => { const ed = new TextEditing({ runs: [{ text }] }, {}, measure, 10); ed.setCaret(at); return ed; };
  it('are stepped over whole by the arrow keys, also on a later line', () => {
    for (const c of [FAMILY, THUMB, E, FLAG]) {
      const text = `one\na${c}b`;
      const ed = editor(text, 5);
      ed.move('right', false);
      expect([c, ed.focus]).toEqual([c, 5 + c.length]);
      ed.move('left', false);
      expect([c, ed.focus]).toEqual([c, 5]);
    }
    const ends = editor('a\nb', 1);
    ends.move('right', false);
    expect(ends.focus).toBe(2);
    ends.move('left', false);
    expect(ends.focus).toBe(1);
  });
  it('are deleted whole, but for an accent taken off its letter by Backspace', () => {
    for (const c of [FAMILY, THUMB, FLAG]) {
      const back = editor(`a${c}b`, 1 + c.length), del = editor(`a${c}b`, 1);
      back.backspace(); del.deleteForward();
      expect([back.text, del.text]).toEqual(['ab', 'ab']);
    }
    const back = editor(`a${E}b`, 3), del = editor(`a${E}b`, 1);
    back.backspace(); del.deleteForward();
    expect([back.text, del.text]).toEqual(['aeb', 'ab']);
  });
  it('are selected whole by a double-click, and a word with an accent is one word', () => {
    expect(wordAt(`a ${FAMILY} b`, 4)).toEqual([2, 2 + FAMILY.length]);
    expect(wordAt(`caf${E}s now`, 1)).toEqual([0, 6]);
    expect(wordAt('one\ntwo', 5)).toEqual([4, 7]);
    const ed = editor(`caf${E}s now`, 6);
    ed.move('wordLeft', false);
    expect(ed.focus).toBe(0);
  });
  it('are not cut by the word keys, nor is a word with a letter such as 𝑥', () => {
    for (const c of ['\u2764\ufe0f', '\u26a0\ufe0f', FAMILY]) {
      const text = `see ${c} now`, end = 4 + c.length;
      const back = editor(text, end), del = editor(text, 4);
      back.backspace(true); del.deleteForward(true);
      expect([back.text, del.text]).toEqual([' now', 'see now']);
    }
    const ed = editor('ab\u{1D465}cd e', 6);
    ed.move('wordLeft', false);
    expect(ed.focus).toBe(0);
    ed.move('wordRight', false);
    expect(ed.focus).toBe(7);
  });
  it('leave an object beside them alone', () => {
    const ed = editor('a\ufffc\u0301b', 1);
    ed.deleteForward();
    expect(ed.text).toBe('a\u0301b');
  });
  it('are found quickly in one long word', () => {
    const t0 = performance.now();
    expect(wordAt('a'.repeat(200000), 100000)).toEqual([0, 200000]);
    expect(performance.now() - t0).toBeLessThan(2000); // (15 s when each step read the line again)
  });
});

describe('a table of contents put in after a list item ', () => {
  const placed = (runs: TextRun[], paras: DocText['paras'], at: number, after = false) => {
    const t: DocText = { ...newDocument(), runs, paras, objects: { 1: { kind: 'toc', levels: 3 } } };
    const ed = new TextEditing(t, {}, measure, 10);
    ed.setCaret(at);
    insertTitledBlock(ed, 1, 'Contents', after);
    return ed;
  };
  it('has no bullet of it', () => {
    const ed = placed([{ text: 'item' }], [{ list: 'bullet' }], 2, true);
    expect(ed.text.split('\n').slice(0, 2)).toEqual(['item', 'Contents']);
    expect(ed.t.paras.map((p) => p.list)).toEqual(['bullet', undefined, undefined, undefined]);
  });
  it('has none in an empty item either, whose section break stays', () => {
    const ed = placed([{ text: 'one\n' }], [{ list: 'bullet' }, { list: 'bullet', section: { start: 'nextPage' } as never }], 4);
    expect(ed.t.paras.map((p) => p.list)).toEqual(['bullet', undefined, undefined]);
    expect(ed.t.paras[1].section).toBeDefined();
  });
  it('nor has a bibliography or a caption', async () => {
    const lists = async (run: (dm: Record<string, (...a: unknown[]) => void>, f: unknown) => void) => {
      const { dm, f } = await docMode({ runs: [{ text: 'item' }], paras: [{ list: 'bullet' }] });
      f.ed.setCaret(2);
      run(dm as never, f);
      return f.t.paras.map((p) => p.list);
    };
    expect(await lists((dm) => dm.insertBibliography())).toEqual(['bullet', undefined, undefined]);
    expect(await lists((dm, f) => dm.putCaption(f, { name: 'Figure', prefix: '', place: 'below' }))).toEqual(['bullet', undefined]);
    expect(await lists((dm, f) => dm.putCaption(f, { name: 'Table', prefix: '', place: 'above' }))).toEqual([undefined, 'bullet']);
  }, 60000);
});

describe('a list of one item pasted into a text box', () => {
  const pasted = (text: string, at: number) => {
    const ed = new TextEditing({ runs: [{ text }] }, {}, measure, 10);
    ed.setCaret(at);
    ed.replaceSelection([{ text: 'item' }], [{ list: 'bullet', level: 1, align: 'right' }]);
    return ed;
  };
  it('keeps its bullet in an empty paragraph, in one undo step', () => {
    const ed = pasted('', 0);
    expect(ed.t.paras).toEqual([{ list: 'bullet', level: 1 }]);
    ed.undo();
    expect([ed.text, ed.t.paras[0]?.list]).toEqual(['', undefined]);
    expect(pasted('one\n\ntwo', 4).t.paras.map((p) => p.list)).toEqual([undefined, 'bullet', undefined]);
  });
  it('is told from some words of an item, copied or saved as a Quick Part', () => {
    const t = { runs: [{ text: 'alpha beta' }], paras: [{ list: 'bullet' as const }] };
    const ed = new TextEditing(t, {}, measure, 10);
    ed.select(0, 5);
    expect(ed.selected().paras.map((p) => p.list)).toEqual([undefined]);
    ed.select(0, 10);
    expect(ed.selected().paras.map((p) => p.list)).toEqual(['bullet']);
    expect([partFromSelection(t, 0, 5, 'a'), partFromSelection(t, 0, 10, 'b')].map((p) => p!.paras[0].list)).toEqual([undefined, 'bullet']);
  });
  it('is words among other words', () => {
    expect(pasted('some words', 5).t.paras[0]?.list).toBeUndefined();
  });
});
