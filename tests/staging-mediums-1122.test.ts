// Saving a recovered SI project over its file (coordinators #1115, outside review of #1122).
import { describe, expect, it } from 'vitest';
import { savedOverCheck } from '../src/keep/shared';

const stamp = (modified: number, size = 100) => ({ modified, size });

describe('Save ▸ a recovered SI project with no stamp of its file', () => {
  it('asks before saving over the file, as for one changed elsewhere', async () => {
    expect(savedOverCheck(null, true, stamp(5000))).toBe('unknown');
    // a stamp kept: changed or not, as before
    expect(savedOverCheck(stamp(5000), false, stamp(5000))).toBeNull();
    expect(savedOverCheck(stamp(5000), false, stamp(9000))).toBe('changed');
    // a new project without stampUnknown, or a 3-arg caller whose now stamp is null: nothing to ask
    expect(savedOverCheck(null, false, stamp(5000))).toBeNull();
    expect(savedOverCheck(null, true, null)).toBeNull();
    expect(savedOverCheck(stamp(5000), false, null)).toBeNull();
    expect(savedOverCheck(null, false, null, true)).toBeNull();
    expect(savedOverCheck(null, false, null, false)).toBeNull();
    // when the caller opts in with fileMissing, file gone (true) is distinguished from an unreadable stamp (false)
    expect(savedOverCheck(null, true, null, true)).toBe('missing');
    expect(savedOverCheck(null, true, null, false)).toBe('unknown');
    expect(savedOverCheck(stamp(5000), false, null, true)).toBe('missing');
    expect(savedOverCheck(stamp(5000), false, null, false)).toBe('unknown');
  });
});
