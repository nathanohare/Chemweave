// @vitest-environment jsdom
//
// A file on a drive that has stopped answering (coordinators #1485): its check for changes, or for
// who has it open, never ends. The other tabs' files are still checked.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const asked: string[] = [];
const stuck = new Map<string, (v: unknown) => void>();
let stampNow = 1;
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => true,
  invoke: (cmd: string, a: { path?: string }) => {
    asked.push(`${cmd} ${a?.path ?? ''}`);
    if (a?.path?.startsWith('/away/')) return new Promise((r) => { stuck.set(cmd, r); });
    if (cmd === 'file_stamp') return Promise.resolve({ modified: stampNow, size: 1 });
    if (cmd === 'who_am_i') return Promise.resolve({ user: 'jdoe', host: 'example-lab' });
    if (cmd === 'read_binary_file') return Promise.reject(new Error('not found'));
    if (cmd === 'file_held' || cmd === 'path_found') return Promise.resolve(false);
    return Promise.resolve(undefined);
  },
}));

import { Keeper } from '../src/keep/keeper';
import { memoryStore } from '../src/keep/store';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import { lockPath } from '../src/keep/shared';
import type { Tab, Workspace } from '../src/workspace';

const tabOf = (id: number, path: string) => ({ id, name: path.split('/').pop(), ref: { kind: 'path', path }, stamp: { modified: 1, size: 1 }, dirty: false }) as unknown as Tab;

beforeEach(() => { vi.useFakeTimers(); asked.length = 0; stuck.clear(); stampNow = 1; document.body.replaceChildren(); });
afterEach(() => vi.useRealTimers());

const setUp = async () => {
  const tabs = [tabOf(1, '/away/a.cdxml'), tabOf(2, '/w/b.cdxml')];
  const ws = { tabs, fileTabs: tabs, token: () => 0, canAutoSave: () => false, anyDirty: false } as unknown as Workspace;
  const prefs = { ...DEFAULT_KEEP, lockFiles: true, warnOpenElsewhere: true, changedOnDisk: 'ask' as const, autoSave: false };
  const keeper = new Keeper({ ws, prefs: () => prefs, setPrefs: () => {}, flash: () => {}, refresh: () => {} }, memoryStore());
  await keeper.start();
  await vi.advanceTimersByTimeAsync(30_000);
  clearInterval((keeper as unknown as { timer: number }).timer);
  return tabs;
};
const times = (what: string) => asked.filter((x) => x === what).length;

describe('a check that never ends', () => {
  it('keeps no other tab from being checked, and is not asked again', async () => {
    await setUp();
    expect(times('file_stamp /w/b.cdxml')).toBeGreaterThan(2);
    expect(times('file_stamp /away/a.cdxml')).toBe(1);
    // (the lock file beside b is looked for at its opening and at the checks after it)
    expect(times(`read_binary_file ${lockPath('/w/b.cdxml')}`)).toBeGreaterThan(1);
  });

  it('an answer that comes after the tab was saved somewhere else says nothing about the new file', async () => {
    const [tab] = await setUp();
    (tab as { ref: unknown }).ref = { kind: 'path', path: '/w/c.cdxml' };
    stuck.get('file_stamp')!({ modified: 99, size: 9 });
    await vi.advanceTimersByTimeAsync(10);
    expect(document.body.textContent).not.toContain('changed');
  });
});
