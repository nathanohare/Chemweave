// Saving a recovered SI project over its file (coordinators #1115, outside review of #1122).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const stamp = (modified: number, size = 100) => ({ modified, size });

describe('Save ▸ a recovered SI project with no stamp of its file', () => {
  it('asks before saving over the file, as for one changed elsewhere', async () => {
    const { savedOverCheck } = await import('../src/keep/shared');
    expect(savedOverCheck(null, true, stamp(5000))).toBe('unknown');
    // a stamp kept: changed or not, as before
    expect(savedOverCheck(stamp(5000), false, stamp(5000))).toBeNull();
    expect(savedOverCheck(stamp(5000), false, stamp(9000))).toBe('changed');
    // a new project, or a file no longer there: nothing to ask
    expect(savedOverCheck(null, false, stamp(5000))).toBeNull();
    expect(savedOverCheck(null, true, null)).toBeNull();
    // the desktop save asks with it, and a recovered project with a file but no stamp is marked so
    const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8');
    expect(main).toMatch(/savedOverCheck\(st\.stamp, !!st\.stampUnknown, now\)/);
    expect(main).toMatch(/stampUnknown: !!\(opts\.recovered && file && !opts\.stamp\)/);
  });
});
