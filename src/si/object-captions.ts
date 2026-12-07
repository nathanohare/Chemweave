// A figure's or table's caption in a Custom section. It is kept with the figure (its entry in
// section.json's "figures") or the table (tables/<id>.json) under "caption", in the text format
// of markup.ts, and the section's text holds only the object's place: a `!figure{f-…}` or
// `!table{t-…}` line with nothing after it, shown in the text box as a tag that can be dragged.
//
// Older projects (and SI Assistant) kept the caption on that line instead ("!table{t-…} Caption").
// Such a caption is moved to the object when its section's page is opened (liftCaptions); until
// then, and for General Information's text, the line's caption is used when the SI is made.

import { markerLength, parseMarkup, type Run } from './markup';

/** The key a figure's entry or a table's file keeps its caption under. */
export const CAPTION_KEY = 'caption';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);

/** The caption a figure's entry or a table keeps (markup), or null when it keeps none (an older project's: its caption is in the text). */
export function storedCaption(block: unknown): string | null {
  return isObj(block) && typeof block[CAPTION_KEY] === 'string' ? (block[CAPTION_KEY] as string) : null;
}

/** A stored caption's runs (its one line; a caption written on several lines is read as one, its lines joined by a space). */
export function captionRunsOf(markup: string): Run[] {
  const out: Run[] = [];
  parseMarkup(markup).forEach((p, i) => {
    if (i && out.length && p.runs.length) out.push({ text: ' ' });
    out.push(...p.runs);
  });
  return out;
}

/** The runs a figure or table prints as its caption: its own when it keeps one, else its line's in the text (`fallback`). */
export function captionRuns(block: unknown, fallback: Run[]): Run[] {
  const own = storedCaption(block);
  return own === null ? fallback : captionRunsOf(own);
}

/** A caption as plain text: mentions and citations as they show (`label`), formatting dropped. */
export function captionPlain(markup: string, label: (ref: string) => string): string {
  return captionRunsOf(markup).map((r) => (r.ref ? label(r.ref) : r.text)).join('').replace(/\s+/g, ' ').trim();
}

/** What the tag in the text says for a figure or table: "[Table] - " and its caption (or, without one, its label). */
export function placeholderText(kind: 'figure' | 'table', caption: string, label = ''): string {
  return `[${kind === 'figure' ? 'Figure' : 'Table'}] - ${caption || label}`.trimEnd();
}

export interface LiftedCaption { kind: 'figure' | 'table'; id: string; caption: string }

/**
 * An older text's captions taken off its figure and table lines. `has(kind, id)`: 'keeps' when the
 * object already keeps a caption of its own (its line's is then dropped, the object's printing),
 * 'none' when it keeps none yet, 'missing' when there is no such object (its line is left as it is).
 * Gives the text without them and, for each object that keeps none yet, the caption of its first
 * line that has one, to be stored with it. `changed` false: the text has no caption to move.
 */
export function liftCaptions(text: string, has: (kind: 'figure' | 'table', id: string) => 'keeps' | 'none' | 'missing'): { text: string; captions: LiftedCaption[]; changed: boolean } {
  const captions: LiftedCaption[] = [];
  const got = new Set<string>();
  let changed = false;
  const lines = text.split('\n').map((line) => {
    const [p] = parseMarkup(line);
    const kind = p?.table ? 'table' : p?.figure ? 'figure' : null;
    if (!kind || !p) return line;
    const id = (p.table ?? p.figure)!;
    const at = markerLength(line);
    let caption = line.slice(at).trim();
    // (a caption that starts as a heading or an object would ("# of runs"): kept as text)
    if (markerLength(caption) > 0) caption = '\\' + caption;
    if (!caption) return line;
    const state = has(kind, id);
    if (state === 'missing') return line;
    changed = true;
    const key = `${kind}:${id}`;
    if (!got.has(key)) {
      got.add(key);
      if (state === 'none') captions.push({ kind, id, caption });
    }
    return line.slice(0, at).trimEnd();
  });
  return { text: lines.join('\n'), captions, changed };
}
