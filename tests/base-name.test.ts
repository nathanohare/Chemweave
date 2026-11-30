// @vitest-environment jsdom
//
// File names from paths (src/io/files.ts, baseName): a backslash is part of a file's name on Linux
// and Mac, where only / separates; on Windows (and in a path that starts with a drive letter or
// \\server) both slashes do (issues #294 and #295, a file dropped on Linux).

import { describe, it, expect, vi, afterEach } from 'vitest';
import { baseName } from '../src/io/files';

afterEach(() => { vi.unstubAllGlobals(); });

describe('baseName', () => {
  it('keeps a backslash in a file name on Linux and Mac', () => {
    expect(baseName('/home/jdoe/run\\sample.mol')).toBe('run\\sample.mol');
    expect(baseName('/home/jdoe/sample.mol')).toBe('sample.mol');
    expect(baseName('sample.mol')).toBe('sample.mol');
  });

  it('splits a Windows path at either slash', () => {
    expect(baseName('C:\\Users\\jdoe\\sample.mol')).toBe('sample.mol');
    expect(baseName('C:/Users/jdoe/sample.mol')).toBe('sample.mol');
    expect(baseName('\\\\server\\share\\sample.mol')).toBe('sample.mol');
  });

  it('splits at a backslash on Windows, whatever the path looks like', () => {
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' });
    expect(baseName('folder\\sample.mol')).toBe('sample.mol');
  });
});
