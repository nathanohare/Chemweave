// The order late answers are taken in (batch 1362): one asked for before a newer change is left out.
import { describe, expect, it } from 'vitest';
import { AnswerOrder } from '../src/ui/answer-order';

describe('AnswerOrder', () => {
  it('takes answers in the order they were asked for, whichever comes first', () => {
    const o = new AnswerOrder<number>();
    const a = o.ask(), b = o.ask();
    expect(o.take(1, a)).toBe(true);
    expect(o.take(1, b)).toBe(true);
    const c = o.ask(), d = o.ask();
    expect(o.take(1, d)).toBe(true);
    expect(o.take(1, c)).toBe(false);
    expect(o.take(2, c)).toBe(true); // (another item has nothing newer)
    const e = o.ask();
    o.changed(1);
    expect(o.take(1, e)).toBe(false);
  });
});
