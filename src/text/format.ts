// The Font and Paragraph buttons of a ribbon (Slides' Home tab), as changes to styled text:
// to the selection while typing, or to the whole of each picked text box when not typing, as
// PowerPoint's buttons do.

import type { Justify } from '../model';
import type * as rt from '../richtext';
import { TextEditing, type RichText } from './editing';
import type { Measure } from './layout';
import { stereoItalics } from './chemtext';
import { chargeDigitEdits, chargeNote } from './charge-digits';

export type TextFormat =
  | { kind: 'toggle'; key: rt.Toggle }
  | { kind: 'style'; patch: Partial<rt.RunStyle> }
  | { kind: 'grow'; by: 1 | -1 }
  | { kind: 'align'; j: Justify }
  | { kind: 'list'; list: 'bullet' | 'number' }
  | { kind: 'indent'; by: 1 | -1 }
  | { kind: 'line'; v: number }
  /** Space before or after the paragraphs, in points. */
  | { kind: 'para'; patch: { spaceBefore?: number; spaceAfter?: number } }
  /** The width the lines wrap to (none: they break only at Enter). */
  | { kind: 'wrap'; w: number | undefined }
  | { kind: 'case'; mode: rt.CaseMode }
  | { kind: 'clear' }
  /** Stereodescriptors and prefixes such as (2R,3S)-, (E)-, cis-, tert-, n- in italics (or back, if they all are). */
  | { kind: 'stereo' }
  /** Raise Charge Digits: the digits before a final + or − go up with the sign (Fe₃⁺ → Fe³⁺, SO₄₂⁻ → SO₄²⁻; text/charge-digits.ts). */
  | { kind: 'charges' };

/** PowerPoint's steps for Increase and Decrease Font Size. */
export const FONT_STEPS = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 66, 72, 80, 88, 96];

/** The next size up (or down) the steps; past the ends, 10% more or less. */
export function stepSize(size: number, by: 1 | -1): number {
  if (by > 0) return FONT_STEPS.find((s) => s > size + 1e-6) ?? Math.round(size * 1.1);
  const below = FONT_STEPS.filter((s) => s < size - 1e-6);
  return below.length ? below[below.length - 1] : Math.max(1, Math.round(size * 0.9 * 2) / 2);
}

/** Make the change in a text being typed in: to the selection, or to what is typed next. */
export function applyFormat(ed: TextEditing, f: TextFormat): void {
  switch (f.kind) {
    case 'toggle': ed.toggle(f.key); break;
    case 'style': ed.setStyle(f.patch); break;
    // (each run steps from its own size: a selection of 10 and 36 point text keeps them apart, as formatWhole does)
    case 'grow': ed.setStyleEach((s) => ({ size: stepSize(s.size ?? ed.defaultSize, f.by) })); break;
    case 'align': ed.align(f.j); break;
    case 'list': ed.list(f.list); break;
    case 'indent': ed.indent(f.by); break;
    case 'line': ed.lineSpacing(f.v); break;
    case 'para': ed.paraSpacing(f.patch); break;
    case 'wrap': ed.setWrap(f.w); break;
    case 'case': ed.changeCase(f.mode); break;
    case 'clear': ed.clearFormatting(); break;
    case 'stereo': {
      // the selection, or the whole text when nothing is selected
      const a = Math.min(ed.anchor, ed.focus), b = Math.max(ed.anchor, ed.focus);
      const looks = ed.looks();
      ed.fix(stereoItalics(ed.text, (i) => !!looks[i]?.italic, a === b ? 0 : a, a === b ? ed.text.length : b));
      break;
    }
    case 'charges': {
      // the selection only (a caret alone changes nothing: review F8a-R03); one undo step
      const a = Math.min(ed.anchor, ed.focus), b = Math.max(ed.anchor, ed.focus);
      if (a === b) { chargeNote.text = 'Select the ions whose charges to raise first.'; break; }
      const looks = ed.looks();
      ed.fix(chargeDigitEdits(ed.text, (i) => looks[i]?.pos === 'sup', a, b, (i) => looks[i]?.pos === 'sub' && !looks[i].derived));
      break;
    }
  }
}

/**
 * The same change made to the whole of a text (a picked text box or shape): every run, every
 * paragraph. Each run's size steps on its own, so a box's big and small text both grow.
 */
export function formatWhole<T extends Partial<RichText> & Pick<RichText, 'runs'>>(t: T, f: TextFormat, defaults: rt.RunStyle, defaultSize: number, measure: Measure = (s) => s.length): T & ReturnType<TextEditing['result']> {
  const ed = new TextEditing(t, defaults, measure, defaultSize);
  ed.select(0, ed.text.length);
  if (f.kind === 'grow') {
    const runs = ed.t.runs.map((r) => ({ ...r, size: stepSize(r.size ?? defaultSize, f.by) }));
    ed.update({ ...ed.t, runs }, 'style');
  } else applyFormat(ed, f);
  // (what the change took out of the text, such as its box width or fixed line height, stays out: only
  // what isn't the text's own formatting is kept from `t`)
  const { runs: _r, paras: _p, justify: _j, wrap: _w, width: _d, lineHeight: _h, lineSpacing: _l, ...rest } = t;
  return { ...rest, ...ed.result() } as T & ReturnType<TextEditing['result']>;
}
