// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/updates', () => ({
  appVersion: vi.fn(async () => 'web'),
  findRelease: vi.fn(),
}));
vi.mock('../src/ui/ask', () => ({
  ask: vi.fn(),
  askChoice: vi.fn(async () => 'close'),
}));

import { appVersion, findRelease } from '../src/updates';
import { askChoice } from '../src/ui/ask';
import { UpdateUI } from '../src/ui/update-ui';

describe('Check for Updates message', () => {
  const ui = new UpdateUI({
    unkept: () => [], skipped: () => null, skip: () => {},
    channel: () => 'latest', openPage: () => {}, closing: async () => {},
  });
  const where = 'Edit ▸ Settings ▸ General chooses between Stable and Latest updates.';

  beforeEach(() => { vi.clearAllMocks(); });

  it('keeps the status separate from the settings help', async () => {
    vi.mocked(findRelease).mockResolvedValue(null);
    await ui.check();
    expect(askChoice).toHaveBeenCalledWith('Check for Updates', 'You have the newest version (web).', expect.any(Array), 'close', where);
  });

  it('says a newer version is out when only its installer for this computer is still to come', async () => {
    const e = new Error('not ready');
    e.name = 'InstallerNotReady';
    vi.mocked(findRelease).mockRejectedValue(e);
    await ui.check();
    expect(askChoice).toHaveBeenCalledWith('Check for Updates', 'A newer version is out, but its installer for this computer isn’t ready yet. Check again later. You have version web.', expect.any(Array), 'close', where);
  });

  it('keeps the settings help separate when the check fails', async () => {
    vi.mocked(appVersion).mockResolvedValue('web');
    vi.mocked(findRelease).mockRejectedValue(new Error('Offline'));
    await ui.check();
    expect(askChoice).toHaveBeenCalledWith('Check for Updates', expect.stringContaining('You have version web.'), expect.any(Array), 'close', where);
  });
});
