// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ANSWER_MS } from '../src/keep/store';
import { settle, siEnv } from './si-saves-helpers';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** A drive that answers all but the `n`th call it gets, until it is let go. */
function holding(n: number, on = '/d/') {
  let i = 0, go = (): void => {}, isHeld = false, isBack = false;
  const back = new Promise<void>((r) => { go = () => { isBack = true; r(); }; });
  return {
    // (once it has stopped answering, nothing else it is asked for gets an answer either)
    drive: async (name: string, at?: string) => { if (at !== undefined && !at.startsWith(on)) return; if (!isBack && (isHeld || i++ === n)) { isHeld = true; await back; } void name; },
    back: () => go(), get isHeld() { return isHeld; },
  };
}
/** `p`, with as much time passing as it takes. */
async function after<T>(p: Promise<T>): Promise<T> {
  let isOver = false;
  void p.finally(() => { isOver = true; });
  for (let i = 0; i < 12 && !isOver; i++) { await settle(); if (!isOver) await vi.advanceTimersByTimeAsync(ANSWER_MS); }
  return p;
}
const edit = (e: ReturnType<typeof siEnv>): void => { e.st.counter.changes++; };

describe('SI projects saved through the one place that decides saves', () => {
  for (const live of [false, true]) describe(live ? 'a shared project' : 'a project of its own', () => {
    it('is saved, and its tab knows what the file has', async () => {
      const e = siEnv({ live });
      edit(e);
      expect(await e.saveSiFile(e.tab, 'saved')).toBe(true);
      expect([e.disk.get('/d/One.chemsi'), e.st.counter.dirty, e.st.stamp]).toEqual([1, false, 's1']);
      expect(e.said).toEqual(['Saved One.chemsi']);
    });
    it('is another file’s once it was saved as that', async () => {
      const e = siEnv({ live });
      edit(e);
      expect(await e.saveSiFileAs(e.tab)).toBe(true);
      expect([e.p.file, e.tab.name, e.disk.get('/e/Two.chemsi'), e.disk.get('/d/One.chemsi'), e.st.counter.dirty]).toEqual(['/e/Two.chemsi', 'Two.chemsi', 1, 0, false]);
      if (live) expect(e.st.live!.path).toBe('/e/Two.chemsi');
      edit(e);
      expect(await e.saveSiFile(e.tab, 'autosaved')).toBe(true);
      expect([e.disk.get('/e/Two.chemsi'), e.disk.get('/d/One.chemsi')]).toEqual([2, 0]);
    });

    // each thing the save asks of the drive is held in turn, then one thing is done meanwhile, then the drive comes back
    for (let n = 0; n < 6; n++) for (const then of ['nothing', 'save', 'save as'] as const) it(`call ${n + 1} of its drive never answered, then ${then}`, async () => {
      const d = holding(n), e = siEnv({ live, drive: d.drive });
      edit(e);
      let first: boolean | null = null;
      void e.saveSiFile(e.tab, 'saved').then((ok) => { first = ok; });
      await settle();
      // (fewer calls than that: nothing to hold)
      if (!d.isHeld) { expect(first).toBe(true); return; }
      await vi.advanceTimersByTimeAsync(ANSWER_MS + 1);
      await settle();
      // (no longer waited for, and said, unless only the stamp after it was missing)
      const isWritten = e.disk.get('/d/One.chemsi') === 1;
      expect(first).toBe(isWritten);
      expect(e.said.join()).toContain(isWritten ? 'Saved One' : 'still being saved');
      edit(e);
      e.it.answer = 'save';
      if (then === 'save') {
        // (nothing is written beside the first one; one that lacks only its last stamp is over by then)
        expect(await after(e.saveSiFile(e.tab, 'saved'))).toBe(false);
      } else if (then === 'save as') {
        // (coordinators #2880: the project can be saved elsewhere meanwhile)
        expect(await after(e.saveSiFileAs(e.tab))).toBe(true);
        expect([e.p.file, e.tab.ref.path, e.disk.get('/e/Two.chemsi'), e.st.counter.dirty]).toEqual(['/e/Two.chemsi', '/e/Two.chemsi', 2, false]);
      }
      d.back();
      await settle();
      await vi.advanceTimersByTimeAsync(ANSWER_MS);
      await settle();
      expect(e.twice).toEqual([]);
      expect(e.ws.saves.isSaving(e.tab)).toBe(false);
      if (then === 'save as') {
        // (what the drive answers late changes the tab no more)
        expect([e.p.file, e.st.stamp, e.st.counter.dirty, e.st.autoPaused]).toEqual(['/e/Two.chemsi', 's2', false, false]);
        edit(e);
        expect(await e.saveSiFile(e.tab, 'autosaved')).toBe(true);
        expect(e.disk.get('/e/Two.chemsi')).toBe(3);
      } else {
        // (its tab is unsaved just when the file lacks something, and the next save writes that)
        expect(e.st.counter.dirty).toBe(e.disk.get('/d/One.chemsi') !== e.st.counter.changes);
        e.it.answer = 'replace';
        expect(await after(e.saveSiFile(e.tab, 'saved'))).toBe(true);
        expect([e.disk.get('/d/One.chemsi'), e.st.counter.dirty]).toEqual([2, false]);
      }
    });
  });

  it('a shared project whose drive doesn’t answer is saved elsewhere without its earlier versions only once that is agreed to', async () => {
    const d = holding(0), e = siEnv({ live: true, drive: d.drive });
    const old = e.st.live!;
    edit(e);
    void e.saveSiFile(e.tab, 'saved');
    await vi.advanceTimersByTimeAsync(ANSWER_MS + 1);
    e.it.answer = 'cancel';
    expect(await after(e.saveSiFileAs(e.tab))).toBe(false);
    expect([e.asked, e.disk.has('/e/Two.chemsi'), e.p.file, old.isLeft]).toEqual([['Save Without Earlier Versions?'], false, '/d/One.chemsi', false]);
    e.it.answer = 'save';
    expect(await after(e.saveSiFileAs(e.tab))).toBe(true);
    // (what the old session still waits for may not touch the project’s copy)
    expect([old.isLeft, e.st.live!.path, e.calls.includes('plain')]).toEqual([true, '/e/Two.chemsi', true]);
  });

  it('a save of the file it had is stopped once the project is saved as another, and that is said', async () => {
    const d = holding(2), e = siEnv({ drive: d.drive });
    edit(e);
    void e.saveSiFile(e.tab, 'saved');
    await vi.advanceTimersByTimeAsync(ANSWER_MS + 1);
    expect(e.calls.at(-1)).toBe('pack');
    expect(await after(e.saveSiFileAs(e.tab))).toBe(true);
    d.back();
    await settle();
    expect(e.disk.get('/d/One.chemsi')).toBe(0);
    expect(e.said.at(-1)).toBe('One.chemsi was left as it was: the project is saved as Two.chemsi.');
  });

  it('a copy made without the history leaves the project with its file, and a late save of that still counts', async () => {
    const d = holding(2), e = siEnv({ drive: d.drive });
    e.p.folder.entries = (async () => [{ name: 'history' }]) as never;
    edit(e);
    void e.saveSiFile(e.tab, 'saved');
    await vi.advanceTimersByTimeAsync(ANSWER_MS + 1);
    await after(e.saveSiWithoutHistory(e.p));
    expect([e.p.file, e.disk.get('/e/Two.chemsi')]).toEqual(['/d/One.chemsi', 1]);
    d.back();
    await settle();
    expect([e.disk.get('/d/One.chemsi'), e.st.counter.dirty]).toEqual([1, false]);
  });

  it('a copy of a shared project without its history needs nothing from a drive that doesn’t answer', async () => {
    const d = drives(), e = siEnv({ live: true, drive: d.drive });
    edit(e);
    d.stop('/d/');
    void e.saveSiFile(e.tab, 'saved');
    await vi.advanceTimersByTimeAsync(ANSWER_MS + 1);
    await after(e.saveSiWithoutHistory(e.p));
    expect([e.p.file, e.disk.get('/e/Two.chemsi'), e.asked, e.said.at(-1)]).toEqual(['/d/One.chemsi', 1, [], 'Saved a copy without its history as Two.chemsi.']);
    d.back('/d/');
    await settle();
    expect([e.disk.get('/d/One.chemsi'), e.st.counter.dirty]).toEqual([1, false]);
  });

  it('a look at what others changed that is never answered keeps nothing from being saved elsewhere', async () => {
    const d = holding(0), e = siEnv({ live: true, drive: d.drive });
    void e.bringSiShared(e.tab, e.p, e.st, e.st.live);
    await vi.advanceTimersByTimeAsync(ANSWER_MS + 1);
    edit(e);
    expect(await after(e.saveSiFile(e.tab, 'saved'))).toBe(false);
    expect(e.said.at(-1)).toContain('still being saved');
    e.it.answer = 'save';
    expect(await after(e.saveSiFileAs(e.tab))).toBe(true);
    expect(e.p.file).toBe('/e/Two.chemsi');
  });

  it('AutoSave writes nothing under a question about saving, for a project given up on, or behind another save', async () => {
    const d = holding(2), e = siEnv({ drive: d.drive });
    edit(e);
    e.it.questionOpen = true;
    expect(await e.saveSiFile(e.tab, 'autosaved')).toBe(false);
    e.it.questionOpen = false;
    e.st.discarded = true;
    expect(await e.saveSiFile(e.tab, 'autosaved')).toBe(false);
    e.st.discarded = false;
    void e.saveSiFile(e.tab, 'saved');
    await settle();
    expect(await e.saveSiFile(e.tab, 'autosaved')).toBe(false);
    d.back();
    await settle();
    expect(e.calls.filter((c) => c === 'pack')).toHaveLength(1);
  });

  it('Reload Project of one whose drive doesn’t answer says so instead of waiting without end', async () => {
    const d = holding(0), e = siEnv({ drive: d.drive });
    edit(e);
    void e.saveSiFile(e.tab, 'saved');
    let isOver = false;
    void e.reloadSiFile(e.p).then(() => { isOver = true; });
    await vi.advanceTimersByTimeAsync(ANSWER_MS * 2);
    expect([isOver, e.asked, e.st.autoPaused, e.said.at(-1)]).toEqual([true, [], false, expect.stringContaining('still being saved')]);
  });

  for (const [live, nth] of [[true, 1], [false, 1], [false, 2], [false, 3]] as const) it(`Reload Project of a ${live ? 'shared ' : ''}project stops waiting for what the drive never answers (${nth})`, async () => {
    let n = 0, back = (): void => {};
    const held = new Promise<void>((r) => { back = r; }), e = siEnv({ live, drive: async () => { if (++n === nth) await held; } });
    let isOver = false;
    void e.reloadSiFile(e.p).then(() => { isOver = true; });
    await vi.advanceTimersByTimeAsync(5 * 60_000 + ANSWER_MS);
    expect([isOver, e.st.autoPaused, e.st.discarded, e.said]).toEqual([true, false, false, ['One.chemsi could not be opened again, as the drive it is on isn’t answering, so the project was left as it is.']]);
    // (what was read after all, or for nothing, is put away)
    back();
    await settle();
    expect(e.calls.filter((c) => c === 'discard')).toHaveLength(!live && nth > 1 ? 1 : 0);
  });

  it('Reload Project of a shared project says so when its drive stops answering after the tab closed', async () => {
    let back = (): void => {};
    const held = new Promise<void>((r) => { back = r; }), e = siEnv({ live: true, opening: () => held });
    let isOver = false;
    void e.reloadSiFile(e.p).then(() => { isOver = true; });
    await vi.advanceTimersByTimeAsync(ANSWER_MS + 1000);
    expect([isOver, e.said]).toEqual([false, [expect.stringContaining('What was saved is still in the file')]]);
    back();
    await settle();
    await vi.advanceTimersByTimeAsync(ANSWER_MS * 2);
    expect([isOver, e.said.length]).toEqual([true, 1]);
    // (nothing is said of one that opens at once)
    const quick = siEnv({ live: true, opening: async () => {} });
    await after(quick.reloadSiFile(quick.p));
    await vi.advanceTimersByTimeAsync(ANSWER_MS * 2);
    expect([quick.said, quick.calls.includes('open')]).toEqual([[], true]);
  });

  it('a drive asked where a project file goes holds up no other project (its own test is in si_file.rs)', () => {
    const rust = readFileSync('src-tauri/src/si_file.rs', 'utf8'), at = (name: string): string => rust.slice(rust.indexOf(`fn ${name}(`), rust.indexOf('\n}\n', rust.indexOf(`fn ${name}(`)));
    const one = at('pack_working_once');
    expect(one.indexOf('pack_target(file)')).toBeGreaterThan(0);
    expect(one.indexOf('pack_target(file)')).toBeLessThan(one.indexOf('hold_files()'));
    expect(at('pack_once')).not.toContain('save_target(');
  });

  it('a project open read-only is copied, and stays with its own file', async () => {
    const e = siEnv({ readOnly: true, live: true });
    expect(await after(e.saveSiFileAs(e.tab))).toBe(true);
    expect([e.p.file, e.disk.has('/e/Two.chemsi'), e.st.live!.path]).toEqual(['/d/One.chemsi', true, '/d/One.chemsi']);
    expect(e.said.at(-1)).toContain('Saved a copy as Two.chemsi');
  });

  it('a save asked for after Save As goes to the new file', async () => {
    const e = siEnv();
    edit(e);
    const as = e.saveSiFileAs(e.tab);
    const save = (async () => { await Promise.resolve(); for (let i = 0; i < 8; i++) await Promise.resolve(); return e.saveSiFile(e.tab, 'saved'); })();
    await settle();
    expect(await as && await save).toBe(true);
    expect([e.p.file, e.disk.get('/e/Two.chemsi'), e.disk.get('/d/One.chemsi')]).toEqual(['/e/Two.chemsi', 1, 0]);
  });

  for (const live of [false, true]) describe(live ? 'Save As of a shared project' : 'Save As', () => {
    it('writes over what was there when it was chosen, never over what came while an earlier save was waited for', async () => {
      const d = holding(0), e = siEnv({ live, drive: d.drive });
      e.disk.set('/e/Two.chemsi', 7);
      edit(e);
      void e.saveSiFile(e.tab, 'saved');
      await settle();
      const as = e.saveSiFileAs(e.tab);
      await settle();
      e.disk.set('/e/Two.chemsi', 9);
      d.back();
      expect(await after(as)).toBe(false);
      expect([e.disk.get('/e/Two.chemsi'), e.p.file, e.disk.get('/d/One.chemsi')]).toEqual([9, '/d/One.chemsi', 1]);
      expect(e.said.at(-1)).toMatch(/nothing was saved over it/);
      // (chosen again, it is what is there)
      expect(await after(e.saveSiFileAs(e.tab))).toBe(true);
      expect([e.disk.get('/e/Two.chemsi'), e.p.file]).toEqual([1, '/e/Two.chemsi']);
    });
    it('writes nothing where what is there can’t be told, but for the project’s own file', async () => {
      const e = siEnv({ live });
      edit(e);
      expect(await e.saveSiFile(e.tab, 'saved', true, '/e/Two.chemsi', undefined)).toBe(false);
      expect([e.disk.has('/e/Two.chemsi'), e.said.at(-1)]).toEqual([false, 'Whether Two.chemsi is already there could not be read, so nothing was saved. Try again, or choose another place.']);
      expect(await e.saveSiFile(e.tab, 'saved', true, '/d/One.chemsi', undefined)).toBe(true);
      expect(e.disk.get('/d/One.chemsi')).toBe(1);
    });
    it('writes nothing once the tab was closed while it waited', async () => {
      const d = holding(0), e = siEnv({ live, drive: d.drive });
      edit(e);
      void e.saveSiFile(e.tab, 'saved');
      await settle();
      const as = e.saveSiFileAs(e.tab);
      await settle();
      e.ws.tabs.length = 0;
      d.back();
      expect(await after(as)).toBe(false);
      expect(e.disk.has('/e/Two.chemsi')).toBe(false);
    });
  });

  /** Drives by the start of a path; each can stop answering and come back. */
  function drives() {
    const held = new Map<string, { back: Promise<void>; go: () => void }>();
    return {
      drive: async (_: string, at?: string) => { for (let h = held.get(at?.slice(0, 3) ?? ''); h; h = held.get(at!.slice(0, 3))) await h.back; },
      stop: (d: string) => { if (held.has(d)) return; let go = (): void => {}; const back = new Promise<void>((r) => { go = r; }); held.set(d, { back, go }); },
      back: (d: string) => { const h = held.get(d); held.delete(d); h?.go(); },
    };
  }
  for (const live of [false, true]) describe(live ? 'a slow Save As of a shared project' : 'a slow Save As', () => {
    /** A project whose Save As to /e/Two.chemsi is no longer waited for. */
    const slowAs = async (o: { cut?: boolean } = {}) => {
      const d = drives(), e = siEnv({ live, drive: d.drive });
      edit(e);
      if (o.cut) { d.stop('/d/'); void e.saveSiFile(e.tab, 'saved'); await vi.advanceTimersByTimeAsync(ANSWER_MS + 1); }
      d.stop('/e/');
      e.it.answer = 'save';
      expect(await after(e.saveSiFileAs(e.tab))).toBe(false);
      return { d, e };
    };
    it('is given up for a Save asked for since, and says so when it lands', async () => {
      const { d, e } = await slowAs();
      edit(e);
      const save = e.saveSiFile(e.tab, 'saved');
      await settle();
      d.back('/e/');
      // (a shared project’s own save waits for the one before it: its session does one thing at a time)
      expect(await after(save)).toBe(true);
      await settle();
      expect([e.p.file, e.disk.get('/d/One.chemsi'), e.st.counter.dirty]).toEqual(['/d/One.chemsi', 2, false]);
      expect(e.said.join()).toMatch(/Two\.chemsi was (left as it was|written after all)/);
      expect(e.said.join()).not.toContain('could not be saved');
    });
    it('that lands while its new file is read back is waited for by the next save', async () => {
      const { d, e } = await slowAs();
      const d2 = e.st.stamp;
      edit(e);
      d.back('/e/');
      // (nothing but the landing has begun)
      for (let i = 0; i < 3; i++) await Promise.resolve();
      const auto = e.saveSiFile(e.tab, 'autosaved'), save = e.saveSiFile(e.tab, 'saved');
      await after(auto); await after(save);
      expect(e.p.file === '/e/Two.chemsi' || e.p.file === '/d/One.chemsi').toBe(true);
      expect([e.disk.get(e.p.file!), e.st.counter.dirty, d2]).toEqual([2, false, 's0']);
    });
    it('without its history, given up for a Save, leaves the project with its session', async () => {
      if (!live) return;
      const { d, e } = await slowAs({ cut: true });
      expect(e.st.live!.holds.size).toBe(1);
      d.back('/d/');
      await settle();
      edit(e);
      expect(await after(e.saveSiFile(e.tab, 'saved'))).toBe(true);
      expect(e.st.live!.holds.size).toBe(0);
      d.back('/e/');
      await settle();
      expect([e.p.file, e.st.live!.holds.size, e.st.live!.isLeft, e.st.counter.dirty]).toEqual(['/d/One.chemsi', 0, false, false]);
    });
  });

  it('a Save As that lands under the question of a newer one leaves the tab and its session to that one', async () => {
    const d = drives(), e = siEnv({ live: true, drive: async (name, at) => { if (name === 'share' && at === '/e/Two.chemsi') await reading; await d.drive(name, at); } });
    let read = (): void => {}, say = (_: string): void => {};
    const reading = new Promise<void>((r) => { read = r; });
    edit(e);
    d.stop('/e/');
    expect(await after(e.saveSiFileAs(e.tab))).toBe(false);
    e.it.target = '/f/Three.chemsi';
    e.it.answer = new Promise<string>((r) => { say = r; });
    const newer = e.saveSiFileAs(e.tab);
    await settle();
    expect(e.asked).toEqual(['Save Without Earlier Versions?']);
    d.back('/e/');
    await settle();
    say('save');
    expect(await after(newer)).toBe(true);
    read();
    await settle();
    expect([e.p.file, e.st.live!.path, e.disk.get('/f/Three.chemsi'), e.p.readOnly]).toEqual(['/f/Three.chemsi', '/f/Three.chemsi', 1, false]);
    edit(e);
    expect(await after(e.saveSiFile(e.tab, 'saved'))).toBe(true);
    expect([e.disk.get('/f/Three.chemsi'), e.disk.get('/e/Two.chemsi')]).toEqual([2, 1]);
  });
  it('a Save As that lands under the question of a newer one is the project’s file once that is called off', async () => {
    const d = drives(), e = siEnv({ live: true, drive: d.drive });
    let say = (_: string): void => {};
    edit(e);
    d.stop('/e/');
    await after(e.saveSiFileAs(e.tab));
    e.it.target = '/f/Three.chemsi';
    e.it.answer = new Promise<string>((r) => { say = r; });
    const newer = e.saveSiFileAs(e.tab);
    await settle();
    d.back('/e/');
    await settle();
    expect(e.p.file).toBe('/d/One.chemsi');
    say('cancel');
    expect(await after(newer)).toBe(false);
    await settle();
    expect([e.p.file, e.st.live!.path, e.disk.has('/f/Three.chemsi'), e.st.counter.dirty]).toEqual(['/e/Two.chemsi', '/e/Two.chemsi', false, false]);
  });
  it('Save Without Them writes nothing where a folder of changes would bring earlier versions back', async () => {
    const d = drives(), e = siEnv({ live: true, drive: d.drive });
    edit(e);
    d.stop('/d/');
    await after(e.saveSiFile(e.tab, 'saved'));
    e.it.answer = 'save';
    e.it.beside.add('/e/Two.chemsi');
    expect(await after(e.saveSiFileAs(e.tab))).toBe(false);
    expect([e.asked, e.disk.has('/e/Two.chemsi'), e.p.file, e.st.live!.isHeld]).toEqual([['Save Without Earlier Versions?'], false, '/d/One.chemsi', false]);
    expect(e.said.at(-1)).toContain('has a folder of changes beside it');
  });
  it('Save a Copy Without History takes in nothing from others while the project’s copy is packed', async () => {
    const packed: boolean[] = [], d = drives(), e = siEnv({ live: true, drive: async (name, at) => { if (name === 'pack') packed.push(e.st.live!.isHeld); await d.drive(name, at); } });
    edit(e);
    d.stop('/d/');
    await after(e.saveSiFile(e.tab, 'saved'));
    await after(e.saveSiWithoutHistory(e.p));
    expect([packed, e.st.live!.isHeld, e.disk.get('/e/Two.chemsi')]).toEqual([[true], false, 1]);
  });
  it('a copy whose drive stops is given up in time, and said to be, so that the project’s own save goes on', async () => {
    const d = drives(), e = siEnv({ live: true, drive: async (name, at) => { if (name === 'pack' && at === '/e/Two.chemsi') d.stop('/e/'); await d.drive(name, at); } });
    edit(e);
    d.stop('/d/');
    await after(e.saveSiFile(e.tab, 'saved'));
    await after(e.saveSiWithoutHistory(e.p));
    expect([e.st.live!.isHeld, e.said.at(-1)]).toEqual([false, 'Two.chemsi was not saved, as its drive did not answer in time. The project itself is safe where it is.']);
    const said = e.said.length;
    d.back('/d/');
    await settle();
    // (its session read the project's copy again only once its drive answered)
    expect([e.disk.get('/d/One.chemsi'), e.st.counter.dirty]).toEqual([1, false]);
    edit(e);
    expect(await after(e.saveSiFile(e.tab, 'saved'))).toBe(true);
    d.back('/e/');
    await settle();
    expect([e.disk.get('/d/One.chemsi'), e.disk.has('/e/Two.chemsi')]).toEqual([2, false]);
    expect(e.said.slice(said).join()).not.toContain('Two.chemsi');
  });

  it('Save As again while the first is being shared keeps the history', async () => {
    const e = siEnv({ live: true, drive: async (name) => { if (name === 'share' && !shared) await share; if (name === 'save shared to' && !shared) await landing; } });
    let shared = false, go = (): void => {}, land = (): void => {};
    const share = new Promise<void>((r) => { go = () => { shared = true; r(); }; }), landing = new Promise<void>((r) => { land = r; });
    edit(e);
    expect(await after(e.saveSiFileAs(e.tab))).toBe(false);
    land();
    await settle();
    expect(e.calls.at(-1)).toBe('share');
    e.it.target = '/f/Three.chemsi';
    const again = e.saveSiFileAs(e.tab);
    await settle();
    go();
    expect(await after(again)).toBe(true);
    expect([e.p.file, e.calls.filter((c) => c === 'save shared to').length, e.calls.includes('pack'), e.asked]).toEqual(['/f/Three.chemsi', 2, false, []]);
  });

  it('Save As… chosen in a question that a slow drive brought up late still opens Save As', async () => {
    const d = holding(0), e = siEnv({ drive: d.drive });
    edit(e);
    e.disk.set('/d/One.chemsi', 5);
    expect(await after(e.saveSiFile(e.tab, 'saved'))).toBe(false);
    e.it.answer = 'copy';
    d.back();
    await settle();
    expect([e.asked, e.p.file, e.disk.get('/e/Two.chemsi')]).toEqual([['SI Project Changed Elsewhere'], '/e/Two.chemsi', 1]);
  });

  it('what a shared project’s slow save already gave the others is not taken back when it is saved elsewhere', async () => {
    const d = holding(0), e = siEnv({ live: true, drive: d.drive });
    edit(e);
    void e.saveSiFile(e.tab, 'saved');
    await vi.advanceTimersByTimeAsync(ANSWER_MS + 1);
    e.it.answer = 'save';
    expect(await after(e.saveSiFileAs(e.tab))).toBe(true);
    d.back();
    await settle();
    expect([e.disk.get('/d/One.chemsi'), e.p.file, e.rolledBack]).toEqual([1, '/e/Two.chemsi', 0]);
  });

  for (const live of [false, true]) describe(live ? 'of a shared project, a Save As that waits for its drive' : 'a Save As that waits for its drive', () => {
    const slow = async () => { const d = drives(), e = siEnv({ live, drive: d.drive }); e.it.answer = 'save'; edit(e); d.stop('/e/'); await after(e.saveSiFileAs(e.tab)); return { d, e }; };
    it('is not given up for the same one asked for again', async () => {
      const { d, e } = await slow();
      expect(await after(e.saveSiFileAs(e.tab))).toBe(false);
      d.back('/e/');
      await settle();
      expect([e.p.file, e.disk.get('/e/Two.chemsi'), e.st.counter.dirty]).toEqual(['/e/Two.chemsi', 1, false]);
    });
    it('nor for a save called off at its question', async () => {
      const { d, e } = await slow();
      e.it.answer = 'cancel';
      if (live) { e.it.target = '/f/Three.chemsi'; expect(await after(e.saveSiFileAs(e.tab))).toBe(false); } else { e.disk.set('/d/One.chemsi', 5); expect(await after(e.saveSiFile(e.tab, 'saved'))).toBe(false); }
      expect(e.asked).toHaveLength(1);
      d.back('/e/');
      await settle();
      expect([e.p.file, e.disk.get('/e/Two.chemsi'), e.disk.has('/f/Three.chemsi')]).toEqual(['/e/Two.chemsi', 1, false]);
    });
    it('is given up for one to a third file, whichever drive answers first', async () => {
      const { d, e } = await slow();
      d.stop('/f/');
      e.it.target = '/f/Three.chemsi';
      expect(await after(e.saveSiFileAs(e.tab))).toBe(false);
      d.back('/e/');
      await settle();
      expect(e.p.file).toBe('/d/One.chemsi');
      d.back('/f/');
      await settle();
      expect([e.p.file, e.disk.get('/f/Three.chemsi'), e.st.counter.dirty]).toEqual(['/f/Three.chemsi', 1, false]);
      expect(e.said.join()).not.toContain('could not be saved');
    });
    it('and was given up doesn’t keep the project from being opened again', async () => {
      if (live) return;
      const { e } = await slow();
      expect(await after(e.saveSiFile(e.tab, 'saved'))).toBe(true);
      await after(e.reloadSiFile(e.p));
      expect(e.calls.at(-2)).toBe('close');
    });
  });

  describe('a shared project saved without its history while its own drive is silent, to a drive that stops too', () => {
    /** Its own save and that Save As both late. */
    const both = async () => {
      const d = drives(), e = siEnv({ live: true, drive: d.drive }), live = e.st.live!;
      e.it.answer = 'save';
      edit(e);
      d.stop('/d/'); d.stop('/e/');
      await after(e.saveSiFile(e.tab, 'saved'));
      await after(e.saveSiFileAs(e.tab));
      expect(live.isHeld).toBe(true);
      return { d, e, live };
    };
    it('closed meanwhile, leaves its session free to finish', async () => {
      const { d, e, live } = await both();
      e.st.closed = true;
      d.back('/e/');
      await settle();
      expect([live.isHeld, live.isLeft]).toEqual([false, false]);
    });
    it('is copied to a drive that answers', async () => {
      const { d, e } = await both();
      d.back('/d/');
      await settle();
      e.it.target = '/f/Three.chemsi';
      await after(e.saveSiWithoutHistory(e.p));
      expect(e.disk.get('/f/Three.chemsi')).toBe(1);
    });
    it('given up before it was packed, isn’t packed later with what was typed since', async () => {
      const { d, e } = await both();
      e.it.target = '/f/Three.chemsi';
      expect(await after(e.saveSiFileAs(e.tab))).toBe(true);
      edit(e);
      d.back('/e/');
      await settle();
      expect([e.p.file, e.disk.has('/e/Two.chemsi')]).toEqual(['/f/Three.chemsi', false]);
      expect(e.said.at(-1)).toBe('Two.chemsi was left as it was: the project is saved as Three.chemsi.');
    });
  });

  it('what is typed after the project was saved elsewhere never reaches the shared file it had', async () => {
    const d = drives(), e = siEnv({ live: true, drive: d.drive });
    e.it.answer = 'save';
    edit(e);
    d.stop('/e/');
    await after(e.saveSiFileAs(e.tab));
    await after(e.saveSiFile(e.tab, 'saved'));
    e.it.target = '/f/Three.chemsi';
    expect(await after(e.saveSiFileAs(e.tab))).toBe(true);
    edit(e);
    d.back('/e/');
    await settle();
    expect([e.p.file, e.disk.get('/d/One.chemsi'), e.leaks]).toEqual(['/f/Three.chemsi', 0, []]);
    expect(e.said.join()).not.toContain('could not be saved');
  });

  it('loses nothing in any order of edits, saves, slow drives and places', async () => {
    for (let seed = 1; seed <= 400; seed++) {
      let x = seed * 7919;
      const random = (n: number): number => { x = (x * 1103515245 + 12345) % 2147483648; return Math.floor((x / 2147483648) * n); };
      const live = seed % 2 === 0, d = drives(), e = siEnv({ live, drive: d.drive }), done: string[] = [];
      for (let i = 0; i < 14; i++) {
        const what = random(9);
        if (what <= 1) { edit(e); done.push('edit'); }
        else if (what === 2) { void e.saveSiFile(e.tab, 'saved'); done.push('save'); }
        else if (what === 3) { void e.saveSiFile(e.tab, 'autosaved'); done.push('auto'); }
        else if (what === 4) { e.it.target = ['/d/One.chemsi', '/e/Two.chemsi', '/f/Three.chemsi'][random(3)]; e.it.answer = ['save', 'cancel', 'replace'][random(3)]; void e.saveSiFileAs(e.tab); done.push(`as ${e.it.target} ${e.it.answer}`); }
        else if (what === 5) { const at = ['/d/', '/e/', '/f/'][random(3)]; d.stop(at); done.push(`stop ${at}`); }
        else if (what === 6) { const at = ['/d/', '/e/', '/f/'][random(3)]; d.back(at); done.push(`back ${at}`); }
        else if (what === 7) { await vi.advanceTimersByTimeAsync([10, ANSWER_MS / 2, ANSWER_MS + 1][random(3)]); done.push('time'); }
        else { for (let j = random(12); j; j--) await Promise.resolve(); done.push('ticks'); }
      }
      for (const at of ['/d/', '/e/', '/f/']) d.back(at);
      for (let i = 0; i < 10; i++) { await vi.advanceTimersByTimeAsync(ANSWER_MS); await settle(); }
      const say = `${seed}: ${done.join(', ')} | ${e.said.join(' / ')}`;
      expect(e.twice, say).toEqual([]);
      // (what is typed once the project has another file never goes to the one it had)
      expect(e.leaks, say).toEqual([]);
      expect(e.ws.saves.isSaving(e.tab) || e.ws.saves.hasLate(e.tab), say).toBe(false);
      expect(e.tab.ref.path, say).toBe(e.p.file);
      expect(e.p.readOnly, say).toBe(false);
      // (never marked saved with a change its own file lacks)
      if (!e.st.counter.dirty) expect(e.disk.get(e.p.file!), say).toBe(e.st.counter.changes);
      if (live) expect([e.st.live!.path, e.st.live!.holds.size, e.st.live!.isLeft], say).toEqual([e.p.file, 0, false]);
      // (and the next save has it all)
      e.it.answer = 'replace';
      edit(e);
      expect(await after(e.saveSiFile(e.tab, 'saved')), say).toBe(true);
      expect([e.disk.get(e.p.file!), e.st.counter.dirty], say).toEqual([e.st.counter.changes, false]);
    }
  }, 60_000);
  for (const live of [false, true]) it(`a save by hand of a ${live ? 'shared ' : ''}project writes nothing once Don’t Save is chosen while what was typed is written`, async () => {
    let go = (): void => {};
    const e = siEnv({ live });
    e.siMode.saved = () => new Promise<void>((r) => { go = r; });
    edit(e);
    const save = e.saveSiFile(e.tab, 'saved');
    await settle();
    e.ws.discardChosen = () => true;
    go();
    expect([await after(save), e.disk.get('/d/One.chemsi'), e.asked]).toEqual([false, 0, []]);
    // (asked for after that, it is saved)
    e.siMode.saved = async () => {};
    expect([await after(e.saveSiFile(e.tab, 'saved')), e.disk.get('/d/One.chemsi')]).toEqual([true, 1]);
  });
  it('a shared project’s save by hand still waiting in its session writes nothing once Don’t Save is chosen', async () => {
    let go = (): void => {};
    const e = siEnv({ live: true });
    e.st.live!.busy = new Promise<void>((r) => { go = r; });
    edit(e);
    const save = e.saveSiFile(e.tab, 'saved');
    await settle();
    e.ws.discardChosen = () => true;
    go();
    expect([await after(save), e.disk.get('/d/One.chemsi')]).toEqual([false, 0]);
  });
  it('AutoSave switched off while it waits for the drive writes nothing', async () => {
    let answer = (): void => {};
    const held = new Promise<void>((r) => { answer = r; }), e = siEnv({ drive: async (name) => { if (name === 'stamp before') await held; } });
    e.st.counter.changes++;
    const auto = e.saveSiFile(e.tab, 'autosaved');
    await vi.waitFor(() => { expect(e.calls).toContain('stamp before'); });
    e.it.autoSave = false;
    answer();
    expect([await auto, e.calls.includes('pack'), e.disk.get('/d/One.chemsi'), e.st.counter.dirty]).toEqual([false, false, 0, true]);
  });
});
