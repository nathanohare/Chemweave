// Shared SI projects: more of the lows the Claude reviews of the desktop sharing left (coordinators #2317).

import { describe, expect, it } from 'vitest';
import { strToU8 } from 'fflate';
import { MemoryFolder } from '../src/si/folder';
import { MAX_UNPACKED, packMemory, reopenWarning } from '../src/si/unpack-memory';

const folder = (): MemoryFolder => {
  const f = new MemoryFolder('Example SI');
  f.files.set('project.json', strToU8('{"title": "Example SI"}'));
  f.files.set('big.bin', { length: MAX_UNPACKED + 1 } as unknown as Uint8Array);
  return f;
};

describe('what the size limit of a project file says', () => {
  it('says what to do about a project this web version could not open again', () => {
    const said = reopenWarning(folder())!;
    expect(said).toMatch(/keep the largest raw data files outside the project folder, and save it again/i);
  });

  it('says what to do when the project is too large to be saved as a project file at all', () => {
    expect(() => packMemory(folder(), [], { bytes: 100 })).toThrow(/Keep the largest raw data files outside the project folder, and save it again/);
  });
});
