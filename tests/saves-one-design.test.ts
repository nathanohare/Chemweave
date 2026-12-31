// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileHandle, FileRef } from '../src/io/files';
import { Saves, type SaveEnd } from '../src/keep/saves';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });
const MS = 30_000;
const at = (path: string): FileRef => ({ kind: 'path', path });
interface Tab { file: string; holds: number }
/** A drive whose writes end when they are told to. */
function drive() {
  const saves = new Saves(), going: { path: string; what: number; end: () => void; fail: () => void }[] = [], disk = new Map<string, number>(), said: string[] = [];
  let most = 0;
  const save = (tab: Tab, path: string, what: number) => saves.save({
    owner: tab, ref: at(path), ms: MS,
    prepare: () => what,
    write: (w) => new Promise<number>((ok, no) => {
      const over = () => { going.splice(going.indexOf(one), 1); };
      const one = { path, what: w, end: () => { over(); disk.set(path, w); ok(w); }, fail: () => { over(); no(new Error('gone')); } };
      going.push(one);
      most = Math.max(most, going.filter((g) => g.path === path).length);
    }),
    apply: (w) => { tab.file = path; tab.holds = w; },
    failed: () => { said.push(path); },
  });
  return { saves, going, disk, said, save, most: () => most };
}
const settle = () => vi.advanceTimersByTimeAsync(0);
const past = () => vi.advanceTimersByTimeAsync(MS);

describe('one place for every save', () => {
  it('waits for a tab taking its file from a save that landed late, without holding up the page', async () => {
    const saves = new Saves(), tab = {};
    let land = (): void => {}, taken = (): void => {};
    void saves.save({ owner: tab, ref: at('/share/a'), ms: MS, prepare: () => 1, write: () => new Promise<void>((r) => { land = r; }), apply: () => new Promise<void>((r) => { taken = r; }), failed: () => {} });
    await past();
    land();
    await settle();
    // (a wait that goes round and round never lets the page do anything else: stopped here, as this run would never end)
    let rounds = 0, isOver = false;
    const { race } = Promise;
    const counted = vi.spyOn(Promise, 'race').mockImplementation(((x: Promise<unknown>[]) => { if (++rounds > 5000) throw new Error('waits without end'); return race.call(Promise, x); }) as never);
    const waits = saves.finish(MS, tab).then(() => { isOver = true; });
    await settle();
    const was = isOver;
    taken();
    await settle();
    counted.mockRestore();
    await waits;
    expect([was, isOver]).toEqual([false, true]);
  });
  it('marks a tab saved by a write that lands late when nothing newer was asked for', async () => {
    const d = drive(), tab = { file: '', holds: 0 }, first = d.save(tab, '/share/a', 1);
    await past();
    expect([await first, tab.file, d.saves.isLate(at('/share/a'))]).toEqual(['late', '', true]);
    d.going[0].end();
    await settle();
    expect([tab, d.saves.isSaving(tab)]).toEqual([{ file: '/share/a', holds: 1 }, false]);
  });
  for (const goes of [true, false]) it(`leaves a tab to a later save still asking when an earlier one lands, which takes it only if that is called off (${goes ? 'it goes on' : 'called off'})`, async () => {
    const d = drive(), tab = { file: '', holds: 0 };
    let say = (_: number | null): void => {};
    void d.save(tab, '/share/a', 1);
    await past();
    const later = d.saves.save({ owner: tab, ref: at('/b'), ms: MS, prepare: async () => { const got = await new Promise<number | null>((r) => { say = r; }); if (got !== null) d.saves.giveUp(tab, [at('/b')]); return got; }, write: async (w) => w, apply: (w) => { tab.file = '/b'; tab.holds = w; }, failed: () => {} });
    await settle();
    d.going[0].end();
    await settle();
    expect(tab.file).toBe('');
    say(goes ? 2 : null);
    expect(await later).toBe(goes ? 'saved' : 'stopped');
    await settle();
    expect([tab, d.saves.isSaving(tab)]).toEqual([goes ? { file: '/b', holds: 2 } : { file: '/share/a', holds: 1 }, false]);
  });
  it('gives a tab the file that landed when a later save waits too long for its own drive', async () => {
    const d = drive(), tab = { file: '', holds: 0 };
    let answer = (): void => {};
    void d.save(tab, '/share/a', 1);
    await past();
    const later = d.saves.save({ owner: tab, ref: at('/b'), ms: MS, prepare: ({ drive: ask }) => ask(new Promise<number>((r) => { answer = () => r(2); })), write: async (w) => w, apply: (w) => { tab.file = '/b'; tab.holds = w; }, failed: () => {} });
    await settle();
    d.going[0].end();
    await settle();
    expect(tab.file).toBe('');
    await past();
    expect([await later, tab]).toEqual(['late', { file: '/share/a', holds: 1 }]);
    answer();
    await settle();
    expect([tab, d.saves.isSaving(tab)]).toEqual([{ file: '/b', holds: 2 }, false]);
  });
  it('starts no second write to a file whose write has not ended, and says so at once', async () => {
    const d = drive(), tab = { file: '', holds: 0 };
    void d.save(tab, '/share/a', 1);
    await past();
    expect(await d.save(tab, '/share/a', 2)).toBe('busy');
    expect(d.going.length).toBe(1);
  });
  it('saves elsewhere without waiting for a drive that is silent, and keeps that file when the first lands', async () => {
    const d = drive(), tab = { file: '/share/a', holds: 0 };
    void d.save(tab, '/share/a', 1);
    await past();
    const second = d.save(tab, '/home/b', 2);
    await settle();
    d.going[1].end();
    expect(await second).toBe('saved');
    d.going[0].end();
    await settle();
    expect(tab).toEqual({ file: '/home/b', holds: 2 });
  });
  it('writes to the file an earlier save of the tab gave it, and not at all to one given up meanwhile', async () => {
    const d = drive(), tab = { file: '/a', holds: 0 }, wrote: string[] = [];
    const first = d.save(tab, '/b', 1), own = () => d.saves.save({ owner: tab, ref: () => at(tab.file), ms: MS, prepare: () => 1, write: async (_, ref) => { wrote.push((ref as { path: string }).path); }, apply: () => {}, failed: () => {} });
    const second = own();
    await settle();
    d.going[0].end();
    expect([await first, await second, wrote]).toEqual(['saved', 'saved', ['/b']]);
    const held = d.save(tab, '/b', 2);
    await settle();
    d.saves.letGo(tab, at('/b'));
    d.going[0].end();
    expect([await held, tab.holds]).toEqual(['passed over', 1]);
  });
  it('writes to a file in turn, the last contents last', async () => {
    const d = drive(), tab = { file: '', holds: 0 }, all = [1, 2, 3].map((n) => d.save(tab, '/a', n));
    for (let i = 0; i < 3; i++) { await settle(); d.going[0].end(); }
    expect(await Promise.all(all)).toEqual(['saved', 'saved', 'saved']);
    expect([d.disk.get('/a'), tab.holds, d.most()]).toEqual([3, 3, 1]);
  });
  it('leaves a tab as it is when the file it gave up is written, and still saves it elsewhere', async () => {
    const d = drive(), tab = { file: '', holds: 0 };
    void d.save(tab, '/a', 1);
    await past();
    void d.save(tab, '/b', 2);
    await settle();
    d.saves.letGo(tab, at('/a'));
    d.going[0].end();
    await settle();
    expect(tab).toEqual({ file: '', holds: 0 });
    d.going[0].end();
    await settle();
    expect(tab).toEqual({ file: '/b', holds: 2 });
  });
  it('is no longer saving once a later save has given the tab its file, and still says that the first failed', async () => {
    const d = drive(), tab = { file: '', holds: 0 };
    void d.save(tab, '/a', 1);
    await past();
    expect(d.saves.isSaving(tab)).toBe(true);
    void d.save(tab, '/b', 2);
    await settle();
    d.going[1].end();
    await settle();
    expect([d.saves.isSaving(tab), d.saves.end(tab), d.saves.isLate(at('/a'))]).toEqual([false, null, true]);
    d.going[0].fail();
    await settle();
    expect([d.said, tab.file]).toEqual([['/a'], '/b']);
  });
  it('asks the browser whether two handles are one file with a limit, and takes no answer as one file when they have one name', async () => {
    const saves = new Saves(), dead = (name: string) => ({ name, isSameEntry: () => new Promise(() => {}) }) as unknown as FileHandle, disk: number[] = [];
    let land = (): void => {};
    const save = (ref: FileRef, n: number, wait?: Promise<void>) => saves.save({ owner: {}, ref, ms: MS, prepare: () => n, write: async () => { await wait; disk.push(n); }, apply: () => {}, failed: () => {} });
    void save({ kind: 'handle', handle: dead('a') }, 1, new Promise<void>((r) => { land = r; }));
    const same = save({ kind: 'handle', handle: dead('a') }, 2), another = save({ kind: 'handle', handle: dead('b') }, 3), path = save(at('/a'), 4);
    await vi.advanceTimersByTimeAsync(10_000);
    expect([await another, await path, disk]).toEqual(['saved', 'saved', [3, 4]]);
    // (the older one lands before the newer one is written, never after)
    land();
    expect([await same, disk]).toEqual(['saved', [3, 4, 1, 2]]);
  });
  it('writes nothing to a file given up while the browser is asked whether another save has it', async () => {
    const saves = new Saves(), wrote: number[] = [], tab = {};
    let answer = (_: boolean): void => {};
    const handle = () => ({ name: 'a', isSameEntry: () => new Promise<boolean>((r) => { answer = r; }) }) as unknown as FileHandle, own: FileRef = { kind: 'handle', handle: handle() };
    const save = (owner: object, ref: FileRef, n: number) => saves.save({ owner, ref, ms: MS, prepare: () => n, write: async (w) => { if (w === 1) await new Promise(() => {}); wrote.push(w); }, apply: () => {}, failed: () => {} });
    void save({}, { kind: 'handle', handle: handle() }, 1);
    await settle();
    const mine = save(tab, own, 2);
    await settle();
    saves.letGo(tab, own);
    answer(false);
    expect([await mine, wrote]).toEqual(['stopped', []]);
  });
  it('goes on for another window that took over from the tab', async () => {
    const d = drive(), tab = { file: '', holds: 0 }, next = { file: '', holds: 0 };
    void d.save(tab, '/a', 1);
    await past();
    d.saves.handOver(tab, next);
    expect(d.saves.isSaving(next)).toBe(true);
    // (a save of the window that took over counts as a later one of the same document)
    void d.save(next, '/b', 2);
    await settle();
    d.going[1].end();
    await settle();
    d.going[0].end();
    await settle();
    expect([tab.file, next.file]).toEqual(['', '/b']);
  });
  it('waits for the writes under way as Chemweave closes, and for one that has not ended only once', async () => {
    const d = drive(), quick = { file: '', holds: 0 }, slow = { file: '', holds: 0 }, skip = new Set<object>();
    void d.save(quick, '/a', 1);
    void d.save(slow, '/share/b', 1);
    await settle();
    let done = 0;
    const wait = () => { void d.saves.finish(10_000, undefined, skip).then(() => { done++; }); };
    wait();
    d.going[0].end();
    await vi.advanceTimersByTimeAsync(9_000);
    expect(done).toBe(0);
    await vi.advanceTimersByTimeAsync(1_000);
    expect([done, quick.holds, d.saves.isSaving(quick), d.saves.isSaving(slow)]).toEqual([1, 1, false, true]);
    wait();
    await settle();
    expect(done).toBe(2);
  });
  it('takes two of a browser’s handles for one file as one', async () => {
    const saves = new Saves(), handle = () => ({ name: 'a', isSameEntry: async () => true }) as unknown as FileHandle, started: number[] = [];
    const save = (n: number) => saves.save({ owner: {}, ref: { kind: 'handle', handle: handle() }, ms: MS, prepare: () => n, write: (w) => { started.push(w); return new Promise<void>(() => {}); }, apply: () => {}, failed: () => {} });
    void save(1);
    const second = save(2);
    await past();
    expect([await second, started]).toEqual(['busy', [1]]);
  });
});

describe('any order of saves, slow drives and files given up', () => {
  /** A repeatable run of numbers from 0 to 1 (mulberry32). */
  const numbers = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  it('never writes one file twice at once, never takes a tab back to an older save, and always ends', async () => {
    for (let seed = 1; seed <= 300; seed++) {
      const r = numbers(seed), pick = (n: number) => Math.floor(r() * n), d = drive(), log: string[] = [];
      const by = new Map<number, Tab>(), given = new Set<number>(), tabs = [0, 1].map(() => ({ file: '', holds: 0, newest: 0 })), ends: Promise<SaveEnd>[] = [];
      let n = 0;
      const written = new Set<number>();
      const landed = (what: number) => { for (const t of tabs) if (t.holds === what) { expect(given.has(what), `seed ${seed}: ${log.join(' ')}`).toBe(false); expect(what, `seed ${seed}: ${log.join(' ')}`).toBeGreaterThanOrEqual(t.newest); t.newest = what; } };
      for (let step = 0; step < 25; step++) {
        const t = tabs[pick(2)], path = `/${'ab'[pick(2)]}`, was = JSON.stringify(tabs.map((x) => [x.file, x.holds]));
        switch (pick(6)) {
          case 0: case 1: by.set(++n, t); ends.push(d.save(t, path, n)); log.push(`save${n}${path}`); break;
          case 2: if (d.going.length) { const g = d.going[pick(d.going.length)]; log.push(`land${g.what}`); written.add(g.what); g.end(); await settle(); landed(g.what); } break;
          case 3: if (d.going.length) { const g = d.going[pick(d.going.length)]; log.push(`fail${g.what}`); g.fail(); await settle(); /* (one that landed under a later save still in its turn is taken once that is over) */ tabs.forEach((x, i) => { if (JSON.stringify([x.file, x.holds]) !== JSON.stringify(JSON.parse(was)[i])) { expect(written.has(x.holds) && x.holds !== g.what, `seed ${seed}: ${log.join(' ')}`).toBe(true); landed(x.holds); } }); } break;
          case 4: log.push('wait'); await past(); break;
          default: if (r() < 0.5) { log.push(`giveup${path}`); d.saves.letGo(t, at(path)); d.going.filter((g) => g.path === path && by.get(g.what) === t).forEach((g) => given.add(g.what)); } break;
        }
        await settle();
      }
      // (every save tells its caller something, each no later than its turn, whatever the drive does)
      for (let i = 0; i < ends.length; i++) await past();
      expect((await Promise.all(ends)).length).toBe(ends.length);
      for (let i = 0; d.going.length && i < 60; i++) { d.going[0].end(); await settle(); }
      expect([d.going.length, d.saves.isSaving(tabs[0]), d.saves.isSaving(tabs[1]), d.most() <= 1], `seed ${seed}: ${log.join(' ')}`).toEqual([0, false, false, true]);
    }
  });
});
