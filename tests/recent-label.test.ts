// File ▸ Open Recent labels: on Mac and Linux a backslash is part of a file's name, not a folder break.
import { describe, it, expect } from 'vitest';
import { recentLabel } from '../src/recent';

describe('recentLabel', () => {
  it('keeps a backslash in a Linux file name', () => {
    expect(recentLabel('/home/jdoe/run\\sample.mol')).toEqual({ name: 'run\\sample.mol', folder: '/home/jdoe' });
  });

  it('shortens a long Linux folder with / even when a folder name has a backslash', () => {
    expect(recentLabel('/home/jdoe/a\\b/c/d/e.mol').folder).toBe('…/c/d');
  });

  it('still splits a Windows path at either slash', () => {
    expect(recentLabel('C:\\Users\\jdoe\\sample.mol')).toEqual({ name: 'sample.mol', folder: 'C:\\Users\\jdoe' });
  });
});
