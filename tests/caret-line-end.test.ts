// @vitest-environment jsdom
//
// The caret at the end of a line broken after a hyphen, a slash, a dash, a soft hyphen or at a
// hyphenation point: the place after the line's last character is also the next line's start, so
// the caret remembers which line it is on. End, a click past the line's end, Up and Down put it
// after the last character, on that line; a line ending in a space still puts it before the space.

import { describe, it, expect } from 'vitest';
import { TextEditing } from '../src/text/editing';
import { layoutText, type TextFrame } from '../src/text/layout';
import { arialWidth } from '../src/text-metrics';
import { DocFile } from '../src/document/doc-file';
import { newDocument, paraFromStyle } from '../src/document/document';

const measure = (t: string, s: number, _f: string, style: string) => arialWidth(t, s, /bold/.test(style));
const W = (t: string) => arialWidth(t, 10, false);
const make = (text: string, wrap: number, frame: Partial<TextFrame> = {}) => {
  const ed = new TextEditing({ runs: [{ text }], justify: 'left', wrap }, { size: 10 }, measure, 10);
  if (Object.keys(frame).length) ed.layoutWith = (f) => layoutText({ ...f, ...frame }, 10, measure);
  return ed;
};
const lines = (ed: TextEditing) => ed.layout().lines.map((l) => ed.text.slice(l.start, l.end));

describe('End on a line that breaks without a space', () => {
  it('after a hyphen: the caret goes after it, on that line, and Home goes back to the line\'s start', () => {
    const ed = make('bromo-chloroethanes', W('bromo-chloroethanes') - 1);
    expect(lines(ed)).toEqual(['bromo-', 'chloroethanes']);
    ed.setCaret(2);
    ed.move('lineEnd', false);
    expect(ed.focus).toBe(6);
    expect(ed.caret().line).toBe(0);
    expect(ed.caret().x).toBeCloseTo(W('bromo-'), 5);
    ed.move('lineStart', false);
    expect(ed.focus).toBe(0);
  });

  it('the same place put by its offset alone is the next line\'s start', () => {
    const ed = make('bromo-chloroethanes', W('bromo-chloroethanes') - 1);
    ed.setCaret(6);
    expect(ed.caret().line).toBe(1);
    expect(ed.caret().x).toBeCloseTo(0, 5);
    ed.move('lineEnd', false);
    expect(ed.focus).toBe(19);
  });

  it('after a slash (captions break there) and after an en dash', () => {
    const slash = make('EtOAc/hexanes', W('EtOAc/hex'));
    expect(lines(slash)).toEqual(['EtOAc/', 'hexanes']);
    slash.setCaret(1);
    slash.move('lineEnd', false);
    expect([slash.focus, slash.caret().line]).toEqual([6, 0]);
    const dash = make('alpha–betagamma', W('alpha–beta'));
    expect(lines(dash)).toEqual(['alpha–', 'betagamma']);
    dash.setCaret(0);
    dash.move('lineEnd', false);
    expect([dash.focus, dash.caret().line]).toEqual([6, 0]);
  });

  it('at a soft hyphen and at a hyphenation point: after the last letter, before the hyphen shown', () => {
    const soft = make('the hydro­boration', W('the hydro-') + 1);
    expect(lines(soft)).toEqual(['the hydro­', 'boration']);
    soft.setCaret(0);
    soft.move('lineEnd', false);
    expect([soft.focus, soft.caret().line]).toEqual([10, 0]);
    expect(soft.caret().x).toBeCloseTo(W('the hydro'), 5);
    const hyphenate = { points: (w: string) => (w === 'hydroboration' ? [5] : []), zone: 0, limit: 0, caps: true };
    const auto = make('the hydroboration', W('the hydro-') + 1, { boxes: true, hyphenate });
    expect(lines(auto)).toEqual(['the hydro', 'boration']);
    auto.setCaret(0);
    auto.move('lineEnd', false);
    expect([auto.focus, auto.caret().line]).toEqual([9, 0]);
    expect(auto.caret().x).toBeCloseTo(W('the hydro'), 5);
  });

  it('a line ending in a space still puts the caret before the space', () => {
    const ed = make('make the ester', W('make the es'));
    expect(lines(ed)).toEqual(['make the ', 'ester']);
    ed.setCaret(0);
    ed.move('lineEnd', false);
    expect([ed.focus, ed.caret().line]).toEqual([8, 0]);
  });
});

describe('clicks and Up and Down at such a line end', () => {
  const ed0 = () => make('bromo-chloroethanes', W('bromo-chloroethanes') - 1);

  it('a click past the end of the line puts the caret after the hyphen, on that line', () => {
    const ed = ed0();
    const l = ed.layout().lines[0];
    ed.setCaret(ed.placeAt(W('bromo-chloroethanes') + 20, l.y));
    expect([ed.focus, ed.caret().line]).toEqual([6, 0]);
    // a click at the start of the next line: the same offset, on that line
    const l2 = ed.layout().lines[1];
    ed.setCaret(ed.placeAt(-5, l2.y));
    expect([ed.focus, ed.caret().line]).toEqual([6, 1]);
  });

  it('Up from the end of a longer line lands after the hyphen; Down from there goes to the next line', () => {
    const ed = ed0();
    ed.setCaret(19);
    ed.move('up', false);
    expect([ed.focus, ed.caret().line]).toEqual([6, 0]);
    ed.move('down', false);
    expect(ed.caret().line).toBe(1);
    expect(ed.focus).toBeGreaterThan(6);
  });

  it('Left and Right from the line end move by one character and leave the line end behind', () => {
    const ed = ed0();
    ed.setCaret(0);
    ed.move('lineEnd', false);
    ed.move('left', false);
    expect([ed.focus, ed.caret().line]).toEqual([5, 0]);
    ed.move('right', false);
    expect([ed.focus, ed.caret().line]).toEqual([6, 1]);
  });
});

describe('typing, Undo and Redo at such a line end', () => {
  it('a hyphen typed over a space at a line end leaves the caret after it, on that line', () => {
    const ed = make('bromo chloroethanes', W('bromo-chloroethanes') - 1);
    expect(lines(ed)).toEqual(['bromo ', 'chloroethanes']);
    ed.select(5, 6);
    ed.type('-');
    expect(lines(ed)).toEqual(['bromo-', 'chloroethanes']);
    expect([ed.focus, ed.caret().line]).toEqual([6, 0]);
    ed.undo();
    expect(ed.text).toBe('bromo chloroethanes');
    ed.redo();
    expect([ed.focus, ed.caret().line]).toEqual([6, 0]);
  });

  it('Undo puts the caret back on the line it was on', () => {
    const ed = make('bromo-chloroethanes', W('bromo-chloroethanes') - 1);
    ed.setCaret(0);
    ed.move('lineEnd', false);
    ed.toggle('bold'); // (nothing selected: for what is typed next)
    ed.type('x');
    ed.undo();
    expect([ed.focus, ed.caret().line]).toEqual([6, 0]);
  });
});

describe('in a document', () => {
  it('End and clicks past the end of each line broken after a hyphen keep the caret on that line', () => {
    const d = newDocument();
    const text = Array.from({ length: 40 }, () => 'bromo').join('-');
    const f = new DocFile({ ...d, runs: [{ font: 'Arial', size: 11, text }], paras: [paraFromStyle(d.styles.Normal, {})] });
    const ls = f.layout().text.lines;
    expect(ls.length).toBeGreaterThan(1);
    for (let i = 0; i < ls.length - 1; i++) {
      const l = ls[i];
      expect(text[l.end - 1]).toBe('-');
      f.ed.setCaret(l.start + 1);
      f.ed.move('lineEnd', false);
      expect([f.ed.focus, f.ed.caret().line]).toEqual([l.end, i]);
      f.ed.setCaret(f.ed.placeAt(l.x + l.width + 50, l.y));
      expect([f.ed.focus, f.ed.caret().line]).toEqual([l.end, i]);
    }
  });
});
