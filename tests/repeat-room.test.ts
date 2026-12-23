// The count of what a file's repeated parts make (src/io/repeat-room.ts).

import { describe, it, expect } from 'vitest';
import { RepeatRoom } from '../src/io/repeat-room';

describe('the room for parts used in more than one place', () => {
  it('parts used together count only when there is room for all of them', () => {
    const room = new RepeatRoom(100), cost = (k: string) => (k === 'large' ? 79 : 9);
    expect([room.mayAll(['large', 'small'], cost), room.mayAll(['small'], cost), room.mayAll(['large', 'small'], cost)]).toEqual([true, true, true]);
    // (all 100 are taken: the large one again would need 80, and refused it takes nothing)
    const other = new RepeatRoom(100);
    expect([other.mayAll(['large', 'small'], cost), other.mayAll(['large'], cost), other.mayAll(['large', 'small'], cost), other.mayAll(['small'], cost)]).toEqual([true, true, false, true]);
  });
});
