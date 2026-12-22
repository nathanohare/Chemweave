/**
 * Which of several slow answers for one item may still be put on it. Each question asked and each
 * change made takes the next number; an answer is taken only when nothing later than its question
 * has been put on the item since (a structure looked up slowly never replaces one pasted, drawn or
 * removed meanwhile, whichever of two lookups answers first).
 */
export class AnswerOrder<K> {
  private last = 0;
  private put = new Map<K, number>();

  /** A question is asked now: its number, for take(). */
  ask(): number { return ++this.last; }

  /** The item was changed by hand now. */
  changed(key: K): void { this.put.set(key, ++this.last); }

  /** Whether the answer to question `asked` may go on the item (it then counts as put there). */
  take(key: K, asked: number): boolean {
    if ((this.put.get(key) ?? 0) > asked) return false;
    this.put.set(key, asked);
    return true;
  }
}

/** Said when a structure read slowly was not added because the item has a newer one. */
export const NEWER_STRUCTURE = 'The structure was not added: a newer change was made there while it was being read.';
