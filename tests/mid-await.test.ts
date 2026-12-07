// The change-it-while-it-awaits helpers (tests/mid-await.ts), on a small command written here with
// the bug they exist to catch, and with it fixed.
import { describe, expect, it } from 'vitest';
import { changeWhileAwaiting, gate, pausingAt } from './mid-await';

/** One shared drawing that a tab switch fills with another tab's contents, as the app's Doc is. */
class Shared { tab = 'A'; atoms: Record<string, number> = { A: 1, B: 1 }; }

describe('change it while it awaits', () => {
  // the bug: holds `shared` across the await, then writes to whatever tab it holds now
  const buggy = async (s: Shared, ask: () => Promise<void>) => { await ask(); s.atoms[s.tab]++; };
  // fixed: notes its tab before the await and stops if it changed
  const fixed = async (s: Shared, ask: () => Promise<void>) => { const tab = s.tab; await ask(); if (s.tab !== tab) return 'stopped'; s.atoms[tab]++; return 'done'; };

  it('a tab switch during the await shows the bug', async () => {
    const s = new Shared();
    const r = await changeWhileAwaiting((pause) => buggy(s, pause), () => { s.tab = 'B'; });
    expect(r.pauses).toBe(1);
    expect(s.atoms).toEqual({ A: 1, B: 2 });
  });

  it('and passes once the command checks', async () => {
    const s = new Shared();
    const r = await changeWhileAwaiting((pause) => fixed(s, pause), () => { s.tab = 'B'; });
    expect(r).toEqual({ result: 'stopped', pauses: 1 });
    expect(s.atoms).toEqual({ A: 1, B: 1 });
  });

  it('reports an error the command throws, and fails a test whose change never ran or failed', async () => {
    const r = await changeWhileAwaiting(async (pause) => { await pause(); throw new Error('gone'); }, () => undefined);
    expect((r.error as Error).message).toBe('gone');
    await expect(changeWhileAwaiting(async () => 1, () => undefined)).rejects.toThrow(/paused 0 time/);
    expect((await changeWhileAwaiting(async () => 1, () => undefined, { atLeast: 0 })).pauses).toBe(0);
    // a failed expect in the change is the test's failure, even when the command swallows it
    await expect(changeWhileAwaiting(async (pause) => { try { await pause(); } catch { /* swallowed */ } return 1; }, () => { throw new Error('expect failed'); })).rejects.toThrow('expect failed');
  });

  it('pausingAt changes things between a method\'s answer and its caller', async () => {
    const s = new Shared();
    const dialog = { ask: async () => 'OK' };
    const p = pausingAt(dialog, 'ask', () => { s.tab = 'B'; });
    try {
      const tab = s.tab;
      expect(await dialog.ask()).toBe('OK');
      expect([tab, s.tab, p.calls()]).toEqual(['A', 'B', 1]);
    } finally { p.restore(); }
    expect(await dialog.ask()).toBe('OK');
    expect(s.tab).toBe('B');
  });

  it('pausingAt counts a call that rejects, puts an inherited method back, and refuses a read-only module', async () => {
    class Client { async ask(): Promise<string> { throw new Error('no'); } }
    const c = new Client();
    const p = pausingAt(c, 'ask', () => undefined);
    await expect(c.ask()).rejects.toThrow('no');
    expect(p.calls()).toBe(1);
    p.restore();
    expect(Object.prototype.hasOwnProperty.call(c, 'ask')).toBe(false);
    const frozen = Object.freeze({ ask: async () => 'OK' });
    expect(() => pausingAt(frozen, 'ask', () => undefined)).toThrow(/read-only/);
  });

  it('gate settles by hand', async () => {
    const g = gate<number>();
    setTimeout(() => g.open(3), 0);
    expect(await g.promise).toBe(3);
  });
});
