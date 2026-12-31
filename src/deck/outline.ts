// View > Outline View: each slide's title and the lines of its body text (or a title slide's
// subtitle), as an outline. Reading a slide into it and writing an edited outline back; a
// line's level is how far in it is (tabs at its start in the outline's text).

import type { Caption, Doc, ParaStyle, TextRun } from '../model';
import { withoutHidden } from '../live/visible';
import { fieldOf, movedText, normalizeRuns, plainText, retextRuns, styleOf } from '../richtext';
import { carriedPara } from '../text/paragraphs';
import { byBox } from './deck';

export interface OutlineLine { text: string; level: number }
export interface SlideOutline {
  /** The title (null: the slide has no title placeholder). */
  title: string | null;
  /** The body's lines (null: no body or subtitle placeholder). */
  body: OutlineLine[] | null;
}

const plain = (c: Caption) => c.runs.map((r) => r.text).join('');
const titleOf = (doc: Doc) => [...doc.captions.values()].find((c) => c.ph === 'title');
/** The body placeholder, or the subtitle on a title slide; the first, top left first, when there are two. */
const bodyOf = (doc: Doc): Caption | undefined => byBox([...doc.captions.values()].filter((c) => c.ph === 'body' || c.ph === 'subtitle'), doc.textStyles)[0];

/** A slide's title and body lines. */
export function slideOutline(doc: Doc): SlideOutline {
  const t = titleOf(doc), b = bodyOf(doc);
  const body = b ? plain(b).split('\n').map((text, i) => ({ text, level: b.paras?.[i]?.level ?? 0 })) : null;
  // an empty body is no lines (not one empty line)
  return { title: t ? plain(t).replace(/\n/g, ' ') : null, body: body && body.length === 1 && !body[0].text ? [] : body };
}

/** The outline as it prints: without text boxes hidden in the Selection Pane, which no other printout shows either. */
export const printedOutline = (doc: Doc): SlideOutline => slideOutline(withoutHidden(doc));

/** Body lines as the outline's text: one a line, a tab in for each level. */
export const outlineText = (lines: OutlineLine[]): string => lines.map((l) => '\t'.repeat(l.level) + l.text).join('\n');

/**
 * The outline's text back into lines (tabs, or four spaces, at a line's start are its level; at most eight levels).
 * `had`: the lines it was made from; one still as it was shown is that line, so spaces its text starts with stay text.
 * `tail`: how much of the end of the text the edits since left alone, when known: which of two lines typed alike is the new one.
 */
export function parseOutline(text: string, had: OutlineLine[] = [], tail = 0): OutlineLine[] {
  if (!text) return [];
  const shown = had.map((l) => outlineText([l])), lines = text.split('\n');
  // (each line it had is one line now: another typed like it is read as typed)
  const known = new Map<string, OutlineLine[]>();
  // (the lines wholly in the end left alone are the last ones it had, whatever was put in before them: its first line too, where a line starts there, but for an empty one, which can be the line just made)
  const ends = tail > 0 && tail < text.length ? Math.min(text.slice(-tail).split('\n').length - (text[text.length - tail - 1] === '\n' && text[text.length - tail] !== '\n' ? 0 : 1), had.length) : 0;
  const from = lines.map((line, i): number => {
    const k = i >= lines.length - ends ? i - lines.length + had.length : i < had.length - ends ? i : -1;
    return k >= 0 && shown[k] === line ? k : -1;
  });
  const used = new Set(from);
  had.forEach((l, i) => { if (!used.has(i)) known.set(shown[i], [...(known.get(shown[i]) ?? []), l]); });
  return lines.map((line, i) => {
    const same = from[i] >= 0 ? had[from[i]] : known.get(line)?.shift();
    if (same) return { ...same };
    const m = /^((?:\t| {4})*)/.exec(line)![1];
    const level = Math.min(8, (m.match(/\t/g)?.length ?? 0) + (m.match(/ {4}/g)?.length ?? 0));
    return { text: line.slice(m.length), level };
  });
}

/** The looks Outline View shows and sets on characters (Ctrl+B, Ctrl+I, Ctrl+U), as PowerPoint's outline does. */
export interface OutlineLook { bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean; sub?: boolean; sup?: boolean }
const LOOK_KEYS = ['bold', 'italic', 'underline', 'strike', 'sub', 'sup'] as const;

/**
 * Each character's look in some runs. A citation's number is not said to be raised (unless
 * `raised`): that is the citation style's, not a look of its own, and text typed beside it in the
 * outline's box takes the look of the character it is typed after.
 */
function charLooks(runs: TextRun[], raised = false): OutlineLook[] {
  const out: OutlineLook[] = [];
  for (const r of runs) {
    const l: OutlineLook = {};
    for (const k of LOOK_KEYS) if (r[k] && (k !== 'sup' || !r.cite || raised)) l[k] = true;
    for (let i = 0; i < r.text.length; i++) out.push(l);
  }
  return out;
}

/** The look of each character of a slide's title, and of each body line (as slideOutline gives them); `raised`: a citation's raised number too. */
export function outlineLooks(doc: Doc, raised = false): { title: OutlineLook[] | null; body: OutlineLook[][] | null } {
  const t = titleOf(doc), b = bodyOf(doc);
  let body: OutlineLook[][] | null = null;
  if (b) {
    const all = charLooks(b.runs, raised);
    let at = 0;
    body = plain(b).split('\n').map((line) => { const l = all.slice(at, at + line.length); at += line.length + 1; return l; });
    if (body.length === 1 && !body[0].length) body = [];
  }
  return { title: t ? charLooks(t.runs, raised) : null, body };
}

/** What a run is besides its looks: a citation of a reference, a slide's field, a link, a formula (its numbers lowered, its charges raised). */
const HOLDS = ['cite', 'field', 'link', 'formula'] as const;

/** The runs of each line of a slide's body (as slideOutline gives the lines). */
export function outlineRuns(doc: Doc): TextRun[][] {
  const lines: TextRun[][] = [[]];
  for (const r of bodyOf(doc)?.runs ?? []) r.text.split('\n').forEach((text, i) => { if (i) lines.push([]); if (text) lines[lines.length - 1].push({ ...r, text }); });
  return lines;
}

/**
 * Make text put in a slide's title and body from another slide's outline (inside an edit of `doc`) what it was
 * there: a citation of its reference, a field, a link, a formula. `title` and `body`: the runs of each line, as outlineRuns gives them.
 */
export function holdOutline(doc: Doc, title: TextRun[], body: TextRun[][]): void {
  const put = (c: Caption | undefined, from: TextRun[]) => {
    if (!c || !from.some((r) => HOLDS.some((k) => r[k] !== undefined)) || plain(c) !== plainText(from)) return;
    const was = from.flatMap((r) => Array<TextRun>(r.text.length).fill(r));
    let at = 0;
    const runs = c.runs.flatMap((r) => Array.from({ length: r.text.length }, (_, i): TextRun => {
      const h = was[at++];
      return { ...r, text: r.text[i], ...Object.fromEntries(HOLDS.flatMap((k) => (h[k] !== undefined ? [[k, h[k]]] : []))) };
    }));
    doc.updateCaption(c.id, { runs: normalizeRuns(runs) });
  };
  put(titleOf(doc), title);
  put(bodyOf(doc), body.flatMap((l, i) => (i ? [{ text: '\n' }, ...l] : l)));
}

/**
 * Looks set on part of a citation or a field put on all of it, as they are on the slide: it is one
 * thing, and cut in two each half would be filled in again with the whole number.
 */
function wholeFieldLooks(runs: TextRun[], looks: (OutlineLook | undefined)[]): (OutlineLook | undefined)[] {
  const out = [...looks];
  for (let i = 0, at = 0; i < runs.length;) {
    const unit = fieldOf(runs[i]), start = at;
    const had: TextRun[] = [];
    do { for (let k = 0; k < runs[i].text.length; k++) had.push(runs[i]); at += runs[i].text.length; i++; } while (unit !== null && i < runs.length && fieldOf(runs[i]) === unit);
    if (unit === null) continue;
    const now = had.map((r, k): OutlineLook => ({ ...(looks[start + k] ?? r) }));
    for (const key of LOOK_KEYS) {
      // (what was changed on any of it is changed on all of it)
      const changed = now.find((l, k) => !!l[key] !== !!had[k][key]);
      if (changed) { const on = !!changed[key]; for (const l of now) l[key] = on; }
    }
    now.forEach((l, k) => { out[start + k] = l; });
  }
  return out;
}

/** The looks of an edited text's characters, in the order retextRuns writes them: text typed inside a citation or field goes after it, and its looks with it. */
function movedLooks<L>(runs: TextRun[], text: string, looks: L[], head?: number): L[] {
  const m = movedText(runs, text, head);
  if (!m) return looks;
  const rest = [...looks], typed = rest.splice(m.from, m.count);
  return [...rest.slice(0, m.to), ...typed, ...rest.slice(m.to)];
}

/** Runs with these looks on their characters (the rest of each character's look as it is). */
function withLooks(runs: TextRun[], given: (OutlineLook | undefined)[]): TextRun[] {
  const text = plainText(runs), looks = wholeFieldLooks(runs, given);
  const out: TextRun[] = [];
  let at = 0;
  for (const r of runs) {
    for (let i = 0; i < r.text.length; i++, at++) {
      const l = looks[at];
      const c: TextRun = { ...r, text: text[at] };
      if (l) for (const k of LOOK_KEYS) { if (k === 'sup' && r.cite) continue; if (l[k]) c[k] = true; else delete c[k]; }
      // (a character is lowered or raised, never both)
      if (c.sub && c.sup) delete c.sup;
      if ((c.sub || c.sup) && c.formula) delete c.formula;
      out.push(c);
    }
  }
  return normalizeRuns(out);
}

/**
 * How much of a title's text, at its start and at its end, the edits made to it in the outline
 * left as it was (from where each edit was made), when that is known.
 */
export interface TitleKept { head: number; tail: number }

/**
 * A title as edited in the outline (where its line breaks show as spaces) with the breaks it had
 * put back in the text before and after the edit, so the edit doesn't flatten them, nor the look
 * of the characters after a break. `kept` says where the edits were: a space typed next to a
 * break is then put on the side of the break it was typed on, where the text alone can't tell.
 */
function withBreaks(raw: string, edited: string, kept?: TitleKept): string {
  const flat = raw.replace(/\n/g, ' ');
  if (flat === raw) return edited;
  const max = Math.min(flat.length, edited.length);
  let p0 = 0;
  while (p0 < max && flat[p0] === edited[p0]) p0++;
  let q0 = 0;
  while (q0 < max && flat[flat.length - 1 - q0] === edited[edited.length - 1 - q0]) q0++;
  // (the text alone fixes the split unless the kept start and end overlap; only then, when the
  // same edit could have been made at more than one place, `kept` says which one it was)
  let p = p0;
  if (p0 + q0 > max) {
    const lo = max - q0;
    const want = kept && Number.isFinite(kept.head) ? kept.head : kept && Number.isFinite(kept.tail) ? max - kept.tail : p0;
    p = Math.max(lo, Math.min(p0, want));
  }
  const q = Math.min(q0, max - p);
  const out = edited.split('');
  for (let i = 0; i < p; i++) if (raw[i] === '\n') out[i] = '\n';
  for (let j = 0; j < q; j++) if (raw[raw.length - 1 - j] === '\n') out[edited.length - 1 - j] = '\n';
  return out.join('');
}

const sameRuns = (a: TextRun[], b: TextRun[]) => JSON.stringify(normalizeRuns(a)) === JSON.stringify(normalizeRuns(b));

/** Each character's look in an edited title, and in each edited body line (none for a line break moved with its text). */
export interface OutlineLooks { title?: OutlineLook[]; body?: (OutlineLook | undefined)[][] }

/** The looks given to applyOutline, each with its character where that is written: text typed inside a citation goes after it. */
function looksAsWritten(doc: Doc, title: string | null, body: OutlineLine[] | null, looks: OutlineLooks, kept?: TitleKept, bodyHead?: number): OutlineLooks {
  const t = titleOf(doc), b = bodyOf(doc);
  const out: OutlineLooks = { ...looks };
  if (t && title && looks.title) out.title = movedLooks(t.runs, withBreaks(plain(t), title, kept), looks.title, kept?.head);
  if (b && body?.length && looks.body) {
    const text = body.map((l) => l.text).join('\n');
    // (only when text moved: then as one list, a line break having no look, since a break may have moved too)
    if (movedText(b.runs, text, bodyHead)) out.body = [movedLooks(b.runs, text, looks.body.flatMap((l, i) => (i ? [undefined, ...l] : l)), bodyHead)];
  }
  return out;
}

/**
 * The paragraphs of a body whose lines changed from `was` to `now`: the lines the same at its start
 * and end keep their own formatting, those changed between them take it one by one, and each line
 * added has that of the line before it, as Enter gives it (the first, that of the line it went in
 * front of). A body with no lines yet starts from its empty line's formatting.
 */
function linesParas(paras: ParaStyle[] | undefined, was: string[], now: OutlineLine[]): ParaStyle[] {
  const m = was.length, n = now.length, max = Math.min(m, n);
  let p = 0, q = 0;
  while (p < max && was[p] === now[p].text) p++;
  while (q < max - p && was[m - 1 - q] === now[n - 1 - q].text) q++;
  const out: ParaStyle[] = [];
  now.forEach((l, i) => {
    const old = i >= n - q ? i - n + m : i < m - q ? i : -1;
    const from: ParaStyle = old >= 0 ? { ...(paras?.[old] ?? {}) } : carriedPara(out[i - 1] ?? paras?.[0] ?? {});
    if (l.level) from.level = l.level; else delete from.level;
    out.push(from);
  });
  return out;
}

/**
 * Write a title and body lines into a slide's placeholders (inside an edit of `doc`). Only what
 * changed is written, so a placeholder's own formatting stays when its text did not change.
 * `looks` (from Outline View) gives each character's bold, italic, underline and position, by
 * the title's characters and by each body line's; `titleKept` and `bodyHead` say where the edits
 * were made, when known (`bodyHead`: how much of the body's text, its lines' levels left out, is before them). Returns whether anything changed.
 */
export function applyOutline(doc: Doc, title: string | null, body: OutlineLine[] | null, looks?: OutlineLooks, titleKept?: TitleKept, bodyHead?: number): boolean {
  const was = slideOutline(doc);
  let changed = false;
  const t = titleOf(doc);
  if (looks) looks = looksAsWritten(doc, title, body, looks, titleKept, bodyHead);
  if (t && title !== null) {
    // (the characters that stayed keep their own look: an italic word in a title stays italic)
    let runs = title !== was.title ? (title ? retextRuns(t.runs, withBreaks(plain(t), title, titleKept), t.runs[0] ? styleOf(t.runs[0]) : {}) : []) : t.runs;
    if (looks?.title) runs = withLooks(runs, looks.title);
    if (!sameRuns(runs, t.runs)) { doc.updateCaption(t.id, { runs }); changed = true; }
  }
  const b = bodyOf(doc);
  if (b && body !== null) {
    const style = b.runs[0] ? { ...b.runs[0] } : {};
    const text = body.map((l) => l.text).join('\n');
    const retexted = outlineText(body) !== outlineText(was.body ?? []);
    let runs = !retexted ? b.runs : text ? (b.runs.length ? retextRuns(b.runs, text, style) : [{ ...style, text }]) : [];
    if (looks?.body) runs = withLooks(runs, looks.body.flatMap((l, i) => [...l, ...(i < looks.body!.length - 1 ? [undefined] : [])]));
    if (retexted) {
      // each line keeps its own paragraph's look (a bullet, or none), at its new level; a body left
      // with no text keeps its first line's for what is typed next
      const paras = linesParas(b.paras, (was.body ?? []).map((l) => l.text), body.length ? body : [{ text: '', level: 0 }]);
      doc.updateCaption(b.id, { runs, paras: paras.some((p) => Object.keys(p).length) ? paras : undefined });
      changed = true;
    } else if (!sameRuns(runs, b.runs)) { doc.updateCaption(b.id, { runs }); changed = true; }
  }
  return changed;
}
