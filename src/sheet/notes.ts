// Notes and comments on cells, as Excel has them (Review > New Note, New Comment). A note is a
// sticky note: who wrote it and what it says, shown when the pointer is over its cell (or all the
// time, with Show Note). A comment is a conversation: its first note, the replies under it, and
// a Resolved mark. Each cell holds one or the other, marked by a triangle in its top right corner
// (red for a note, purple for a comment).

import type { CommentThread, NoteRun } from '../document/comments';

export interface CellNote extends CommentThread {
  kind: 'note' | 'comment';
  /** A note shown all the time, not only when the pointer is over its cell. */
  shown?: boolean;
  /** A note from a file whose text didn't start with its author's name (Excel adds that line only to notes it makes): saved without it. */
  noAuthorLine?: true;
  /**
   * From an Excel file: the note's text element as the file had it (its runs, with their bold,
   * italic, subscripts and fonts), written back while the note still says `text` by `author`.
   */
  xl?: { xml: string; text: string; author: string; /** The looks read with it (null: none), so a look changed here counts as a change. */ runs?: NoteRun[] | null };
  /**
   * From an Excel file: the ids of a threaded comment and of its replies (in order), written back
   * so that every save names them the same (new ones get ids of their own).
   */
  tcIds?: {
    id: string; replies: string[];
    /** The ids of the people who wrote the comment and each reply, as the file's list of people has them (two people can share a name). */
    person?: string; replyPeople?: (string | undefined)[];
  };
}

/** A note copied (for the undo history and pasting). */
export function copyNote(n: CellNote): CellNote {
  return { ...n, ...(n.replies ? { replies: n.replies.map((r) => ({ ...r })) } : {}) };
}

/** A comment as plain text, replies as lines under it (for programs that show only notes). */
export function noteText(n: CellNote): string {
  if (!n.replies?.length) return n.text;
  return [n.text, ...n.replies.map((r) => `${r.author || 'Reply'}: ${r.text}`)].join('\n');
}
