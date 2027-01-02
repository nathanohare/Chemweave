import { afterEach, describe, expect, it, vi } from 'vitest';
import { PanelPka, PKA_FAILED, PKA_LOADING, PKA_TOO_BIG } from '../src/worker/pka-source';
import type { PkaAnswer } from '../src/chem/pka-answer';

// a chain of n carbons, as RDKit's JSON writes it
const chain = (n: number, id = 0) => JSON.stringify({ id, defaults: { atom: { z: 6, impHs: 2, chg: 0 }, bond: { bo: 1 } }, molecules: [{ atoms: Array.from({ length: n }, () => ({})), bonds: Array.from({ length: n - 1 }, (_, i) => ({ atoms: [i, i + 1] })) }] });
const empty: PkaAnswer = { sites: [], leftOut: [] };
const setUp = (load: () => Promise<void> = () => Promise.resolve()) => {
  const predict = vi.fn(() => ({ ...empty })), told = vi.fn(), loading = vi.fn(load);
  return { predict, told, loading, pka: new PanelPka(loading, predict, told) };
};
const settled = () => vi.advanceTimersByTimeAsync(0);

describe('the panel’s pKa values while the model loads or works', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('says they are on their way, then that they are there, and works each structure out once', async () => {
    vi.useFakeTimers();
    const { pka, predict, told, loading } = setUp();
    expect(pka.request()(chain(5))!.note).toBe(PKA_LOADING);
    await settled();
    expect(told).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 3; i++) expect(pka.request()(chain(5))!.note).toBeUndefined();
    expect([predict.mock.calls.length, loading.mock.calls.length]).toEqual([1, 1]);
  });
  it('holds a request up for a few structures only, works the rest out after it, and tells once', async () => {
    vi.useFakeTimers();
    const { pka, predict, told } = setUp();
    pka.request(); await settled();
    told.mockClear();
    const ask = () => { const of = pka.request(); return [0, 1, 2, 3].map((k) => of(chain(20, k))!.note); };
    expect(ask()).toEqual([undefined, undefined, PKA_LOADING, PKA_LOADING]);
    await vi.runAllTimersAsync();
    expect([told.mock.calls.length, predict.mock.calls.length]).toEqual([1, 4]);
    expect(ask()).toEqual([undefined, undefined, undefined, undefined]);
    await vi.runAllTimersAsync();
    expect(told).toHaveBeenCalledTimes(1);
  });
  it('gives the rules’ estimates, and says so, when the model can’t be loaded, and tries again a minute later', async () => {
    vi.useFakeTimers();
    const { pka, told, loading } = setUp(() => Promise.reject(new Error('offline')));
    pka.request(); await settled();
    expect(told).toHaveBeenCalledTimes(1);
    expect(pka.request()(chain(5))!.note).toBe(PKA_FAILED);
    expect(loading).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(61_000);
    pka.request();
    expect(loading).toHaveBeenCalledTimes(2);
  });
  it('waits a minute from the failure, not from the start of a slow download', async () => {
    vi.useFakeTimers();
    const { pka, told, loading } = setUp(() => new Promise((_, no) => { setTimeout(() => no(new Error('timed out')), 90_000); }));
    told.mockImplementation(() => { pka.request(); });
    pka.request();
    await vi.advanceTimersByTimeAsync(95_000);
    expect([loading.mock.calls.length, told.mock.calls.length]).toEqual([1, 1]);
  });
  it('keeps a very big structure away from the model', async () => {
    vi.useFakeTimers();
    const { pka, predict } = setUp();
    pka.request(); await settled();
    expect(pka.request()(chain(300))!.note).toBe(PKA_TOO_BIG);
    expect(predict).not.toHaveBeenCalled();
  });
  it('falls back on the rules for one structure the model fails on', async () => {
    vi.useFakeTimers();
    const { pka, predict } = setUp();
    predict.mockImplementation(() => { throw new Error('x'); });
    pka.request(); await settled();
    expect(pka.request()(chain(3))).toEqual(empty);
  });
});
