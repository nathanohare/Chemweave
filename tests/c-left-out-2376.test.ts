// What is said of the structures left out as others are added to the Compound Library. (no source needed: the texts are
// the app's own)

import { describe, expect, it } from 'vitest';
import { leftOutNotes } from '../src/library/left-out';

describe('structures left out of the Compound Library', () => {
  it('are said in words for one and for several', () => {
    expect(leftOutNotes({ stopped: '' })).toEqual([]);
    expect(leftOutNotes({ stopped: 'It stopped.', missed: 1, unread: 2 })).toEqual(["1 structure wasn't added: It stopped.", "2 structures weren't added: they couldn't be read (check the valences)."]);
    expect(leftOutNotes({ stopped: '', repeats: 2 })[0]).toMatch(/^2 structures weren't added: each has a numbered repeat group/);
  });
});
