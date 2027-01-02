// Desktop fixes: a lock file another copy of the app made a moment ago stays theirs (the Rust side makes the lock
// file new and answers "held:" with its text; src-tauri/src/keep.rs).

import { describe, it, expect } from 'vitest';
import { lockAlreadyHeld, lockText, parseLock } from '../src/keep/shared';


describe('a lock file that is already there', () => {
  const me = { user: 'jdoe', host: 'EXAMPLE-PC' };
  it('is the holder named in the answer, and ours when it is this session\'s', () => {
    const other = lockAlreadyHeld('held:' + lockText({ user: 'jdoe', host: 'EXAMPLE-PC2' }, 'session-b'), 'session-a')!;
    expect(other.mine).toBe(false);
    expect(other.holder).toMatchObject({ user: 'jdoe', host: 'EXAMPLE-PC2' });
    const ours = lockAlreadyHeld('held:' + lockText(me, 'session-a'), 'session-a')!;
    expect(ours.mine).toBe(true);
    // a lock file nobody can read the holder from is still not ours
    expect(lockAlreadyHeld('held:', 'session-a')).toEqual({ holder: null, mine: false });
  });
  it('is nothing to do with other failures', () => {
    expect(lockAlreadyHeld('Could not write x: Permission denied', 's')).toBeNull();
    expect(lockAlreadyHeld(new Error('held:' + lockText(me, 's')), 's')?.mine).toBe(true);
  });
});

describe('what names a holder', () => {
  // The same cases are in src-tauri/src/keep.rs (names_a_holder), which decides whether a lock
  // file is debris: both sides must agree with parseLock.
  const cases: [string, boolean][] = [
    ['Researcher,Researcher,Example Lab,30.11.2026 10:00,x;', true],
    ['Researcher,,,30.11.2026 10:00;', true],
    [',,Example Lab,30.11.2026 10:00;', true],
    ['Researcher,,,30.11.2026 10:00;  \n', true],
    ['', false],
    [',,,;', false],
    ['a,b,c', false],
    // a second field of only spaces is the user name, even though the first field has one
    ['Researcher, ,,30.11.2026 10:00;', false],
    [' ,\t, ,30.11.2026 10:00;', false],
    [' , ,Example Lab,30.11.2026 10:00;', true],
  ];
  for (const [text, holder] of cases) {
    it(`${JSON.stringify(text)} is ${holder ? 'a holder' : 'debris'}`, () => {
      expect(parseLock(text) !== null).toBe(holder);
    });
  }
});
