// A heading and an object in paragraphs of their own, as References > Table of Contents, Table of
// Figures, Index and Table of Authorities put them in the text.

import type { ParaStyle, TextRun } from '../model';
import * as rt from '../richtext';
import type { TextEditing } from '../text/editing';
import { cleanPara, paraAt, paraRange } from '../text/paragraphs';
import { objectOffsets, objectRun, runStyleOf, setParaStyle, styleOf, type DocText } from './document';

/**
 * Put `title`, in the look of Heading 1, and object `id` below it: in the caret's paragraph when it
 * is empty, before it with the caret at its start, else after it. With `after`, an empty paragraph
 * follows them there. Gives the title's paragraph, or null when a protected
 * document refused it.
 */
export function insertTitledBlock(ed: TextEditing, id: number, title: string, after = false): number | null {
  const t = ed.t as DocText;
  const text = ed.text;
  const p = paraAt(text, ed.focus);
  const r = paraRange(text, p);
  // (the title looks like a heading but is in Normal, so the contents leave it out)
  const head = { ...runStyleOf(t.styles.Heading1 ?? styleOf(t, undefined)) };
  const normal = runStyleOf(styleOf(t, undefined));
  const empty = r.start === r.end;
  const was: ParaStyle = t.paras[p] ?? {};
  // (a line after a line break, or a later paragraph of a list item, goes on from the one above: nothing goes between them)
  const before = !empty && ed.collapsed && ed.focus === r.start && !was.soft && !was.cont;
  const br = { ...normal, text: '\n' };
  const runs: TextRun[] = [...(empty || before ? [] : [br]), { ...head, text: title }, { ...head, text: '\n' }, objectRun(id, normal), ...(before || after ? [br] : [])];
  const at = empty || before ? r.start : r.end;
  const h = empty || before ? p : p + 1;
  if (before) {
    // where a section, page or column starts is now the title's; the rest stays the paragraph's own
    const { section: _b, pageBreak: _p, colBreak: _c, clear: _s, ...own } = was;
    if (!ed.replace(at, at, runs, [{}, {}, cleanPara(own)], null)) return null;
    ed.update({ ...ed.t, paras: ed.t.paras.map((x, i) => (i === h ? cleanPara({ ...x, marks: undefined, xe: undefined, ta: undefined }) : i === h + 2 ? cleanPara(own) : x)) }, null);
  } else {
    // (paragraphs of their own, not more of the list or the centered text the caret was in)
    if (!ed.replace(at, at, runs, empty ? [{}, {}] : [was, {}, {}], null)) return null;
    if (after) ed.update({ ...ed.t, paras: ed.t.paras.map((x, i) => (i === h + 2 ? {} : x)) }, null);
  }
  let made = setParaStyle(ed.t as DocText, h, h + 1, 'Normal');
  const hr = paraRange(rt.plainText(made.runs), h);
  made = { ...made, runs: rt.applyStyle(made.runs, hr.start, hr.end, head), paras: made.paras.map((x, i) => (i === h ? { ...x, keepNext: true, spaceBefore: 0, spaceAfter: 8 } : x)) };
  ed.update(made, null);
  const o = objectOffsets(ed.t.runs).get(id);
  if (o !== undefined) ed.setCaret(o + 1);
  return h;
}
