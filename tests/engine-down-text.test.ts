// A command that needs the chemistry engine says why the engine failed, once it has failed for
// good, rather than that it is still loading (it will never finish loading then).
import { describe, expect, it } from 'vitest';
import { engineDownText } from '../src/chem/engine-down';

const FAILED = 'The chemistry engine could not load. Restart Chemweave to try again.';

describe('engineDownText', () => {
  it('gives the failure once the engine has failed for good, and says it is loading otherwise', () => {
    expect(engineDownText({ ready: false, error: FAILED })).toBe(FAILED);
    expect(engineDownText({ ready: false, error: '' })).toBe('The chemistry engine is still loading; try again in a moment.');
    expect(engineDownText({ ready: false }, '')).toBe('The chemistry engine is still loading.');
    expect(engineDownText({ ready: false }, ' paste again in a moment')).toBe('The chemistry engine is still loading; paste again in a moment.');
  });
});
