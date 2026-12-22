// A figure's or table's caption in a Custom section. It is kept with the figure (its entry in
// section.json's "figures") or the table (tables/<id>.json) under "caption", in the text format
// of markup.ts, and the section's text holds only the object's place: a `!figure{f-…}` or
// `!table{t-…}` line with nothing after it, shown in the text box as a tag that can be dragged.
//
// Older projects (and SI Assistant) kept the caption on that line instead ("!table{t-…} Caption").
// Captions shared by all placements of an object can move to it when its section is edited.
// Different captions for repeated placements stay on their lines, as in General Information.

import { safeFilename } from './ids';
import { markerLength, parseMarkup, type Run } from './markup';
import { pushAll } from '../io/min-max';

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
    pushAll(out, p.runs);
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

/** A table ID becomes a file name; a figure ID is only a key in section.json. */
export const isCaptionTableId = (id: string): boolean => safeFilename(id) === id && id !== '__proto__';

/**
 * An object line's caption as standalone markup, with a leading paragraph marker kept as text.
 * Spaces around it are kept as the line printed them (trimmed, a short caption's saved Live
 * Preview formatting would no longer find it, and "A\ " would end in a bare backslash); one
 * of spaces alone is no caption.
 */
export function captionFromLine(line: string): string {
  const caption = line.slice(markerLength(line)).replace(/\r$/, '');
  if (!caption.trim()) return '';
  return leadMarkerKept(caption);
}

/** A caption with a leading paragraph marker ("# of runs", "!align{…}") kept as text, as a stored caption has it (a caption from an older Trash entry has it bare). */
export function leadMarkerKept(caption: string): string {
  return markerLength(caption) > 0 ? '\\' + caption : caption;
}

/** Plan caption migration, keeping missing objects and distinct captions for repeated placements inline. */
export function liftCaptions(
  text: string, blockOf: (kind: 'figure' | 'table', id: string) => unknown,
  keepInline: ReadonlySet<string> = new Set(),
): { text: string; captions: LiftedCaption[]; inline: Set<string>; changed: boolean } {
  const lines = text.split('\n');
  const placements = new Map<string, (LiftedCaption & { index: number; marker: number })[]>();
  lines.forEach((line, index) => {
    const [p] = parseMarkup(line);
    const kind = p?.table ? 'table' : p?.figure ? 'figure' : null;
    if (!kind) return;
    const id = (p.table ?? p.figure)!;
    const key = `${kind}:${id}`;
    const placement = { kind, id, index, marker: markerLength(line), caption: captionFromLine(line) } as const;
    const others = placements.get(key);
    if (others) others.push(placement);
    else placements.set(key, [placement]);
  });

  const captions: LiftedCaption[] = [];
  const inline = new Set(keepInline);
  let changed = false;
  for (const [key, group] of placements) {
    const { kind, id, caption } = group[0];
    const block = blockOf(kind, id);
    if (!isObj(block) || inline.has(key)) continue;
    const own = storedCaption(block);
    // (captions told apart by their words, not by spaces around them; stored as the first printed it)
    const shared = group.every((p) => p.caption.trim() === caption.trim());
    // An empty caption at one placement is distinct from a caption at another.
    if (own === null && !shared) { inline.add(key); continue; }
    if (own === null && caption) captions.push({ kind, id, caption });
    for (const p of group) {
      if (!p.caption) continue;
      lines[p.index] = lines[p.index].slice(0, p.marker).trimEnd();
      changed = true;
    }
  }
  return { text: lines.join('\n'), captions, inline, changed };
}
