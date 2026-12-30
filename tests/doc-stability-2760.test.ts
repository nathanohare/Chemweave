// @vitest-environment jsdom
//
// A document changed while another tab shows (a table opened from it saved back, a chart's data): its tab is told, so it is
// asked about when it is closed and gets a recovery copy.
import { describe, expect, it, vi } from 'vitest';
import { docMode } from './doc-mode-harness';
import type { DocText } from '../src/document/document';

describe('a document changed behind the tab showing', () => {
  it('is counted as changed, once it was left', async () => {
    const changedBehind = vi.fn();
    const { dm, f } = await docMode({}, { changedBehind });
    dm.leave();
    f.ed.update({ ...f.t, objects: { ...f.t.objects, 5: { kind: 'picture', src: 'data:image/png;base64,', w: 5, h: 5 } } } as DocText, 'Edit Object');
    expect(changedBehind).toHaveBeenCalledTimes(1);
    expect(changedBehind.mock.calls[0][0].name).toBe('Test');
  }, 60_000);   // (the app's page and Document mode are loaded first)
});
