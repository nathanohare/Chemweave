// What Review > Compare and Combine (compare.ts) bring from one document into the other besides its
// text and objects: the comments on it, and the styles it uses.

import type { ParaStyle, TextRun } from '../model';
import { cmtIds, cmtString, nextCommentId, type CommentNote, type CommentThread } from './comments';
import { charStylesOf, type DocObject, type DocText } from './document';
import { builtInStyle } from './table-styles';

/** The revised copy's comments as Combine brings them into the original (see joinComments). */
export interface JoinedComments {
  /** The result's ids for a run with the comments `cmt` in the revised copy, with those already on it (`had`). */
  onRun(cmt: string, had?: string): string | undefined;
  /** The result's comments, once all its text has been through onRun: those of the revised copy whose text it doesn't have are left out. */
  result(): Record<number, CommentThread> | undefined;
}

/**
 * The comments of two copies of a document as one's: the revised copy's under new ids, on its
 * text wherever that ends up. A comment both copies have (the same person's, made at the same time
 * and saying the same; of several alike, the one on the same words first) is the original's, with
 * the replies only the revised copy has after its own, and resolved when it is in either. A
 * comment with other words in each copy is kept as two, of which the original's has the lasting id.
 */
export function joinComments(original: DocText, revised: DocText): JoinedComments {
  const key = (n: CommentNote) => JSON.stringify([n.author, n.date, n.text]);
  // (a comment whose words are gone is not shown, and has no place to be put)
  const placed = (t: DocText) => [...new Set(t.runs.flatMap((r) => cmtIds(r.cmt)))].sort((a, b) => a - b).flatMap((id): [number, CommentThread][] => (t.comments?.[id] ? [[id, t.comments[id]]] : []));
  const mine = new Map<string, number[]>();
  for (const [id, c] of placed(original)) mine.set(key(c), [...mine.get(key(c)) ?? [], id]);
  const wordsAt = (t: DocText) => {
    const out = new Map<number, string>();
    for (const r of t.runs) for (const id of cmtIds(r.cmt)) out.set(id, (out.get(id) ?? '') + r.text);
    return out;
  };
  const here = wordsAt(original), there = wordsAt(revised);
  const both = new Map<number, number>();
  const theirs = placed(revised);
  for (const onSame of [true, false]) {
    for (const [was, c] of theirs) {
      const left = mine.get(key(c)) ?? [];
      const at = both.has(was) ? -1 : left.findIndex((id) => !onSame || here.get(id) === there.get(was));
      if (at >= 0) both.set(was, left.splice(at, 1)[0]);
    }
  }
  // (a Word file has each lasting id once)
  const lasting = new Set(Object.values(original.comments ?? {}).flatMap((c) => [c, ...c.replies ?? []]).map((n) => n.word?.id?.toUpperCase()));
  const fresh = <N extends CommentNote>(n: N): N => {
    if (!n.word?.id || !lasting.has(n.word.id.toUpperCase())) return n;
    const { id: _id, ...word } = n.word;
    return { ...n, word };
  };
  const own: Record<number, CommentThread> = { ...original.comments };
  const added = new Map<number, { id: number; c: CommentThread }>();
  let next = nextCommentId(original.comments);
  for (const [was, c] of theirs) {
    const id = both.get(was);
    // (one the original has too is on its text there already)
    if (id === undefined) { added.set(was, { id: next++, c: { ...fresh(c), ...(c.replies ? { replies: c.replies.map(fresh) } : {}) } }); continue; }
    const had = own[id];
    const said = new Set((had.replies ?? []).map(key));
    const more = (c.replies ?? []).filter((r) => !said.has(key(r))).map(fresh);
    if (more.length) own[id] = { ...own[id], replies: [...had.replies ?? [], ...more] };
    if (c.done) own[id] = { ...own[id], done: true };
  }
  const met = new Set<number>();
  return {
    onRun(cmt, had) {
      const ids: number[] = [];
      for (const was of cmtIds(cmt)) { const a = added.get(was); if (a) { met.add(was); ids.push(a.id); } }
      return ids.length ? cmtString([...cmtIds(had), ...ids]) : had;
    },
    result() {
      if (!original.comments && !met.size) return undefined;
      const out = { ...own };
      for (const was of met) { const a = added.get(was)!; out[a.id] = a.c; }
      return out;
    },
  };
}

/**
 * The base's styles with those that text and objects brought over from another document use and
 * the base has none of by that id (without them the text falls back to Normal). Where both have
 * a style, the base's is the one kept.
 */
export function broughtStyles(base: DocText, other: DocText, texts: { runs: TextRun[]; paras?: (ParaStyle | undefined)[] }[], objects: (DocObject | undefined)[]): Partial<DocText> {
  const paras = new Set<string>(), words = new Set<string>(), tables = new Set<string>();
  const add = (t: { runs: TextRun[]; paras?: (ParaStyle | undefined)[] }) => {
    for (const r of t.runs) if (r.cstyle) words.add(r.cstyle);
    for (const p of t.paras ?? []) if (p?.style) paras.add(p.style);
  };
  texts.forEach(add);
  for (const o of objects) {
    if (o?.kind === 'note' || o?.kind === 'textbox') add(o);
    if (o?.kind !== 'table') continue;
    if (o.table.style) tables.add(o.table.style);
    for (const row of o.table.rows) row.forEach(add);
  }
  const lacking = <S>(ids: Set<string>, mine: (id: string) => unknown, theirs: Record<string, S> = {}): [string, S][] =>
    [...ids].filter((id) => !mine(id) && Object.hasOwn(theirs, id)).map((id) => [id, theirs[id]]);
  // (without the list a style numbers in Word: that is one of the other file's, and its number here is another list's)
  const p = lacking(paras, (id) => base.styles[id], other.styles).map(([id, { wnum: _n, ...s }]) => [id, s] as const);
  const all = charStylesOf(base);
  const w = lacking(words, (id) => all[id], other.charStyles);
  const t = lacking(tables, (id) => base.tableStyles?.[id] ?? builtInStyle(id), other.tableStyles);
  return {
    ...(p.length ? { styles: { ...base.styles, ...Object.fromEntries(p) } } : {}),
    ...(w.length ? { charStyles: { ...base.charStyles, ...Object.fromEntries(w) } } : {}),
    ...(t.length ? { tableStyles: { ...base.tableStyles, ...Object.fromEntries(t) } } : {}),
  };
}
