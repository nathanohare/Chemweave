// @vitest-environment jsdom
//
// Coordinators #1088 (outside review of Chemweave #1118): following a file link to a path on
// another computer read it before the person was asked. Now the person is asked first.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { followLink, networkPath, setLinkHost } from '../src/ui/links-ui';

afterEach(() => vi.restoreAllMocks());

function hostWithOpen() {
  const openHere = vi.fn(async () => true);
  setLinkHost({ goTo: () => false, flash: () => {}, openHere });
  return openHere;
}

describe('following a link to a file on another computer', () => {
  it('asks before anything is read, and reads nothing when the answer is no', async () => {
    const openHere = hostWithOpen();
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await followLink('file://server/share/x.cdxml');
    await followLink('file:\\\\server\\share\\x.cdxml');
    expect(ask).toHaveBeenCalledTimes(2);
    expect(openHere).not.toHaveBeenCalled();
  });

  it('opens it after a yes', async () => {
    const openHere = hostWithOpen();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await followLink('file://server/share/x.cdxml');
    expect(openHere).toHaveBeenCalledWith('//server/share/x.cdxml');
  });

  it('asks nothing first for a file on this computer', async () => {
    const openHere = hostWithOpen();
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await followLink('file:///C:/x.cdxml');
    expect(ask).not.toHaveBeenCalled();
    expect(openHere).toHaveBeenCalledWith('C:/x.cdxml');
  });

  it('tells network paths apart', () => {
    expect(networkPath('//server/share/x')).toBe(true);
    expect(networkPath('\\\\server\\share\\x')).toBe(true);
    expect(networkPath('\\\\?\\UNC\\server\\share\\x')).toBe(true);
    expect(networkPath('\\??\\UNC\\server\\share\\x')).toBe(true);
    expect(networkPath(' \\\\server\\share\\x')).toBe(true);
    expect(networkPath('C:/x')).toBe(false);
    expect(networkPath('/home/x')).toBe(false);
  });
});
