// @vitest-environment jsdom
// Medium findings from coordination batch #811: reopening recovered work.
import { describe, it, expect, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: async () => { throw new Error('no desktop'); } }));
const ui = vi.hoisted(() => ({ recover: null as unknown }));
vi.mock('../src/ui/keep-ui', async (orig) => ({ ...(await orig<typeof import('../src/ui/keep-ui')>()), recoverDialog: async () => ui.recover }));

import { Keeper } from '../src/keep/keeper';
import { memoryStore } from '../src/keep/store';
import { Recovery, parseSession, type Session } from '../src/keep/recovery';
import { DEFAULT_KEEP } from '../src/keep/prefs';
import type { Tab, Workspace } from '../src/workspace';

const priv = (k: Keeper) => k as unknown as { offer(s: Session[], atStart: boolean): Promise<void> };
const enc = (s: string) => new TextEncoder().encode(s);

function setUp(opened: Tab) {
  const tabs: Tab[] = [];
  const ws = { tabs, fileTabs: tabs, token: () => 3, openAs: async () => { tabs.push(opened); return opened; } } as unknown as Workspace;
  const store = memoryStore();
  const keeper = new Keeper({ ws, prefs: () => ({ ...DEFAULT_KEEP, recoveryMinutes: 0 }), setPrefs: () => {}, flash: () => {}, refresh: () => {} }, store);
  return { keeper, store };
}

describe('Recover Unsaved Work ▸ Reopen', () => {
  const old = (flags: object = {}): Session => ({ session: 'old', started: 1, beat: 2, tabs: [{ id: 1, name: 'Example.json', mode: 'drawing', path: null, stamp: null, file: 'tab-1.cdxml', copied: 1, ...flags }] });

  it('keeps the reopened copy as the tab’s recovery copy before the old one is deleted', async () => {
    const tab = { id: 9, name: 'Example.json', ref: { kind: 'none' }, stamp: null, dirty: true, mode: 'drawing' } as unknown as Tab;
    const { keeper } = setUp(tab);
    const s = old();
    vi.spyOn(keeper.recovery, 'read').mockResolvedValue(enc('<CDXML/>'));
    const order: string[] = [];
    const adopt = vi.spyOn(keeper.recovery, 'adopt').mockImplementation(async () => { order.push('adopt'); });
    vi.spyOn(keeper.recovery, 'forget').mockImplementation(async () => { order.push('forget'); });
    ui.recover = { action: 'reopen', picked: s.tabs.map((t) => ({ session: s, tab: t })) };
    await priv(keeper).offer([s], false);
    expect(order).toEqual(['adopt', 'forget']);
    expect(adopt.mock.calls[0][0]).toMatchObject({ id: 9, token: 3 });
  });

  it('keeps the old copy when the new one could not be written (storage full)', async () => {
    const tab = { id: 9, name: 'Example.json', ref: { kind: 'none' }, stamp: null, dirty: true, mode: 'drawing' } as unknown as Tab;
    const { keeper } = setUp(tab);
    const s = old();
    vi.spyOn(keeper.recovery, 'read').mockResolvedValue(enc('<CDXML/>'));
    vi.spyOn(keeper.recovery, 'adopt').mockRejectedValue(new Error('QuotaExceededError'));
    const forget = vi.spyOn(keeper.recovery, 'forget').mockResolvedValue();
    ui.recover = { action: 'reopen', picked: s.tabs.map((t) => ({ session: s, tab: t })) };
    await priv(keeper).offer([s], false);
    expect(forget).not.toHaveBeenCalled();
  });

  it('puts back how its file is written: a Ketcher .json saves as Ketcher’s, a V3000 molfile as V3000', async () => {
    const tab = { id: 9, name: 'Example.json', ref: { kind: 'none' }, stamp: null, dirty: true, mode: 'drawing' } as unknown as Tab;
    const { keeper } = setUp(tab);
    const s = old({ ketJson: true, v3000: true });
    vi.spyOn(keeper.recovery, 'read').mockResolvedValue(enc('<CDXML/>'));
    vi.spyOn(keeper.recovery, 'forget').mockResolvedValue();
    ui.recover = { action: 'reopen', picked: s.tabs.map((t) => ({ session: s, tab: t })) };
    await priv(keeper).offer([s], false);
    expect(tab.ketJson).toBe(true);
    expect(tab.v3000).toBe(true);
  });

  it('the copies’ list keeps those flags, and reads back only true ones', async () => {
    const store = memoryStore();
    const r = new Recovery(store, 'me');
    await r.copy([{ id: 1, name: 'Example.json', mode: 'drawing', path: null, stamp: null, dirty: true, token: 1, ketJson: true, copy: async () => ({ name: 'Example.cdxml', data: enc('<CDXML/>') }) }]);
    const listed = [...(r as unknown as { tabs: Map<number, object> }).tabs.values()];
    const back = parseSession(JSON.stringify({ session: 'me', beat: 1, tabs: listed }))!;
    expect(back.tabs[0]).toMatchObject({ ketJson: true });
    expect(back.tabs[0].v3000).toBeUndefined();
    expect(parseSession(JSON.stringify({ session: 's', beat: 1, tabs: [{ id: 1, name: 'a', file: 'f', v3000: 'yes' }] }))!.tabs[0].v3000).toBeUndefined();
  });
});
