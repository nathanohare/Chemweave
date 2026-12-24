// Coordinators #2236: what a drawing style's repeat brackets need looked at was put out at once by the command's own message.

import { describe, expect, it } from 'vitest';
import { BRACKETS_UNSETTLED } from '../src/chem/bracket-refit';
import { heldNotice } from '../src/ui/held-notice';

describe('repeat brackets that need a look', () => {
  it('are still asked about when the command has a message of its own', () => {
    const over: (() => void)[] = [], notice = heldNotice((f) => over.push(f));
    expect(notice.join('Done.')).toBe('Done.');
    notice.hold(BRACKETS_UNSETTLED);
    expect(notice.join('Done.')).toBe(`Done. ${BRACKETS_UNSETTLED}`);
    expect(notice.join(BRACKETS_UNSETTLED)).toBe(BRACKETS_UNSETTLED);
    over.forEach((f) => f());
    expect(notice.join('Done.')).toBe('Done.');
  });
});
