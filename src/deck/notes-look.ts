// Speaker notes with formatting: bold, italic, underline or struck-through words, and bulleted
// lines. The notes stay plain text everywhere else (the slide show, printing, search), with a
// bulleted line starting "• "; the looks are kept beside the text, for the Notes pane and for
// PowerPoint, and count only while the text is still theirs.

import { lineStart } from '../text/line-start';
import { cleanLook, runsFrom, type RunLook, type TextRun } from '../sheet/rich-text';

/** What starts a bulleted line of the notes. */
export const NOTE_BULLET = '• ';

/** Notes' looks: the text they were made for, and it as runs. */
export interface NotesLook { text: string; runs: TextRun[] }

/** The looks each notes character has: from `look` when it belongs to `text`, otherwise none. */
export function notesCharLooks(text: string, look: NotesLook | undefined): RunLook[] {
  if (!look || look.text !== text) return Array.from({ length: text.length }, () => ({}));
  const out: RunLook[] = [];
  for (const r of look.runs) {
    const { text: t, ...l } = r;
    for (let i = 0; i < t.length; i++) out.push(cleanLook(l));
  }
  return out.length === text.length ? out : Array.from({ length: text.length }, () => ({}));
}

/**
 * Notes' looks as one text, to tell whether they changed ('' for none): each character's look, so
 * the same looks split into runs another way are the same.
 */
export function notesLookKey(text: string, look: NotesLook | undefined): string {
  const each = notesCharLooks(text, look);
  return each.some((l) => Object.keys(l).length) ? JSON.stringify(each) : '';
}

/** The looks to keep for notes typed as `text` with these looks (none when all plain). */
export function notesLookOf(text: string, looks: RunLook[]): NotesLook | undefined {
  const runs = runsFrom(text, looks);
  return runs ? { text, runs } : undefined;
}

/**
 * Bullets on or off for the lines a selection (start to end) touches: off when they all have
 * one, on otherwise. The edits to make, last first, so each one's place is still right.
 */
export function bulletEdits(text: string, start: number, end: number): { at: number; remove: number; insert: string }[] {
  const lines: number[] = [];
  // (lastIndexOf with -1 looks at the very start, so a caret there on an empty first line would be taken for the line after it)
  let at = start > 0 ? text.lastIndexOf('\n', start - 1) + 1 : 0;
  for (;;) {
    lines.push(at);
    const next = text.indexOf('\n', at);
    if (next < 0 || next >= end || (next + 1 >= end && end > start)) break;
    at = next + 1;
  }
  const all = lines.every((p) => text.startsWith(NOTE_BULLET, p));
  return lines.reverse().flatMap((p) => {
    if (all) return [{ at: p, remove: NOTE_BULLET.length, insert: '' }];
    return text.startsWith(NOTE_BULLET, p) ? [] : [{ at: p, remove: 0, insert: NOTE_BULLET }];
  });
}

/**
 * Enter with the caret at `at` on a bulleted line of the notes: the text to put in and where it goes
 * (from `at` to `end`), and where the caret is after. On a line with only its bullet, the bullet goes.
 * Null when the line has no bullet.
 */
export function enterOnBullet(text: string, at: number): { at: number; end: number; insert: string; caret: number } | null {
  const from = lineStart(text, at);
  if (!text.startsWith(NOTE_BULLET, from)) return null;
  const nl = text.indexOf('\n', at), end = nl < 0 ? text.length : nl;
  if (end - from === NOTE_BULLET.length) return { at: from, end, insert: '', caret: from };
  // in front of the line's own bullet (or in it): an empty bulleted line goes in above, and the caret stays with the line
  if (at < from + NOTE_BULLET.length) return { at: from, end: from, insert: `${NOTE_BULLET}\n`, caret: at + NOTE_BULLET.length + 1 };
  return { at, end: at, insert: `\n${NOTE_BULLET}`, caret: at + 1 + NOTE_BULLET.length };
}

/** The notes as paragraphs: each line's text (without its bullet), whether it has one, and its runs. */
export function notesParagraphs(text: string, look: NotesLook | undefined): { bullet: boolean; runs: TextRun[] }[] {
  const looks = notesCharLooks(text, look);
  const out: { bullet: boolean; runs: TextRun[] }[] = [];
  let at = 0;
  for (const line of text.split('\n')) {
    const bullet = line.startsWith(NOTE_BULLET);
    const from = at + (bullet ? NOTE_BULLET.length : 0);
    const body = text.slice(from, at + line.length);
    out.push({ bullet, runs: runsFrom(body, looks.slice(from, at + line.length)) ?? (body ? [{ text: body }] : []) });
    at += line.length + 1;
  }
  return out;
}

/** Show notes in `el` (the Presenter View's), with their bold, italic and underlined words. */
export function showNotesIn(el: HTMLElement, text: string, look: NotesLook | undefined): void {
  el.textContent = '';
  const looks = notesCharLooks(text, look);
  for (const r of runsFrom(text, looks) ?? [{ text }]) {
    const span = document.createElement('span');
    span.textContent = r.text;
    if (r.bold) span.style.fontWeight = 'bold';
    if (r.italic) span.style.fontStyle = 'italic';
    const lines = [r.underline ? 'underline' : '', r.strike ? 'line-through' : ''].filter(Boolean).join(' ');
    if (lines) span.style.textDecoration = lines;
    el.append(span);
  }
}
