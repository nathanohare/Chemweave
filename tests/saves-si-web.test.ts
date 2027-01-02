// @vitest-environment jsdom
// SI projects in the browser saved through the one place that decides saves (src/keep/saves.ts), on
// drives that stop answering: the browser never says that one did, and empties a file as it is chosen.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/io/files', async (was) => ({ ...await was<object>(), askSaveChanges: async () => 'save' }));

import { ANSWER_MS } from '../src/keep/store';
import { Doc } from '../src/model';
import { Workspace, type WorkspaceHooks } from '../src/workspace';
import { settle } from './si-saves-helpers';
import { siWebEnv } from './si-web-saves-helpers';

type Env = ReturnType<typeof siWebEnv>;
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });
/** What `run` gives, a while after every wait has had its time. */
const after = async <T>(run: Promise<T>): Promise<T | 'never'> => {
  let got: T | 'never' = 'never';
  void run.then((x) => { got = x; });
  for (let i = 0; i < 6; i++) { await settle(); await vi.advanceTimersByTimeAsync(ANSWER_MS); }
  await settle();
  return got;
};
/** Files on drives that stop answering and come back. */
function drives() {
  const held = new Map<string, { back: Promise<void>; go: () => void }>();
  return {
    drive: async (_: string, at: string) => { for (let h = held.get(at); h; h = held.get(at)) await h.back; },
    stop: (at: string) => { if (held.has(at)) return; let go = (): void => {}; const back = new Promise<void>((r) => { go = r; }); held.set(at, { back, go }); },
    back: (at: string) => { const h = held.get(at); held.delete(at); h?.go(); },
  };
}
/** One call held: the nth to a drive. */
const nth = (n: number) => { let i = 0, go = (): void => {}, isHeld = false; const back = new Promise<void>((r) => { go = r; }); return { drive: async () => { if (++i === n) { isHeld = true; await back; } }, back: () => go(), get isHeld() { return isHeld; } }; };
const edit = (e: Env): void => { e.st.counter.changes++; };

describe('an SI project in the browser saved through the one place that decides saves', () => {
  for (const then of ['nothing', 'a save', 'a Save As'] as const) for (let n = 1; n <= 4; n++) it(`call ${n} of a save never answered, then ${then}`, async () => {
    const d = nth(n), e = siWebEnv({ drive: d.drive });
    edit(e);
    const first = await after(e.saveSiWeb(e.tab, 'saved', false));
    expect(first).not.toBe('never');
    // (a look that isn't answered is asked about: replaced, as chosen here)
    if (then !== 'nothing') { edit(e); expect(await after(e.saveSiWeb(e.tab, 'saved', then === 'a Save As'))).not.toBe('never'); }
    if (then === 'a Save As') expect([e.st.ref.handle!.name, e.files.get('Two.chemsi'), e.st.counter.dirty]).toEqual(['Two.chemsi', 2, false]);
    d.back();
    await settle();
    expect(e.twice).toEqual([]);
    if (!e.st.counter.dirty) expect(e.files.get(e.st.ref.handle!.name)).toBe(e.st.counter.changes);
    expect(await after(e.saveSiWeb(e.tab, 'saved', false))).toBe(true);
    expect([e.files.get(e.st.ref.handle!.name), e.st.counter.dirty]).toEqual([e.st.counter.changes, false]);
  });

  it('Save As works while the drive its own file is on doesn’t answer, and that file’s save changes nothing of it', async () => {
    const d = drives(), e = siWebEnv({ drive: d.drive });
    edit(e);
    const save = e.saveSiWeb(e.tab, 'saved', false);
    await settle();
    void save;
    d.stop('One.chemsi');
    edit(e);
    const again = e.saveSiWeb(e.tab, 'saved', false);
    expect(await after(again)).toBe(false);
    edit(e);
    expect(await after(e.saveSiWeb(e.tab, 'saved', true))).toBe(true);
    expect([e.st.ref.handle!.name, e.st.name, e.files.get('Two.chemsi'), e.st.counter.dirty]).toEqual(['Two.chemsi', 'Two.chemsi', 3, false]);
    edit(e);
    d.back('One.chemsi');
    await settle();
    expect([e.st.ref.handle!.name, e.st.counter.dirty]).toEqual(['Two.chemsi', true]);
  });

  for (let n = 1; n <= 3; n++) it(`AutoSave switched off while it waits for the drive writes nothing (${n})`, async () => {
    const d = nth(n), e = siWebEnv({ drive: d.drive });
    edit(e);
    void e.saveSiWeb(e.tab, 'autosaved', false);
    await settle();
    expect(d.isHeld).toBe(true);
    e.tab.autoSave = false;
    d.back();
    await settle();
    expect([e.files.get('One.chemsi'), e.calls.includes('write'), e.st.counter.dirty, e.said]).toEqual([0, false, true, []]);
  });

  it('a Save As that waits for its drive is given up for a save asked for since, but not for one called off', async () => {
    for (const isOff of [false, true]) {
      // (looked at in time, and then not written)
      const d = drives(), e = siWebEnv({ drive: async (what, at) => { if (what === 'write') await d.drive(what, at); } });
      edit(e);
      d.stop('Two.chemsi');
      expect(await after(e.saveSiWeb(e.tab, 'saved', true))).toBe(false);
      edit(e);
      if (isOff) { e.put('One.chemsi', 50); e.it.answer = 'cancel'; }
      expect(await after(e.saveSiWeb(e.tab, 'saved', false))).toBe(!isOff);
      d.back('Two.chemsi');
      await settle();
      expect([e.st.ref.handle!.name, e.st.counter.dirty]).toEqual(isOff ? ['Two.chemsi', true] : ['One.chemsi', false]);
      if (!isOff) expect(e.said.at(-1)).toBe('Two.chemsi was written after all, as a copy. The project is still saved as One.chemsi.');
    }
  });

  it('no AutoSave begins while a file is chosen, and none is left waiting when nothing is', async () => {
    const e = siWebEnv();
    edit(e);
    e.it.target = null;
    let choose = (): void => {};
    e.it.choosing = new Promise<void>((r) => { choose = r; });
    const as = e.saveSiWeb(e.tab, 'saved', true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await e.saveSiWeb(e.tab, 'autosaved', false)).toBe(false);
    expect(await e.saveSiWeb(e.tab, 'saved', false)).toBe(false);
    expect(e.said).toEqual(['A file is being chosen for One.chemsi: save again once it is.']);
    choose();
    expect([await as, e.files.get('One.chemsi')]).toEqual([false, 0]);
    expect(await after(e.saveSiWeb(e.tab, 'autosaved', false))).toBe(true);
  });

  it('a read-only project is copied, and keeps its file', async () => {
    const e = siWebEnv({ readOnly: true });
    expect(await after(e.saveSiWeb(e.tab, 'saved', true))).toBe(true);
    expect([e.st.ref.handle!.name, e.files.get('Two.chemsi'), e.said.at(-1)]).toEqual(['One.chemsi', 0, 'Saved a copy as Two.chemsi. Open it to edit it (this tab stays read-only).']);
  });

  for (let n = 1; n <= 3; n++) it(`Reload Project stops waiting for what the drive never answers (${n})`, async () => {
    const d = nth(n), e = siWebEnv({ drive: d.drive });
    let isOver = false;
    void e.reloadSiWeb(e.p).then(() => { isOver = true; });
    await vi.advanceTimersByTimeAsync(5 * 60_000 + ANSWER_MS);
    expect([isOver, e.st.autoPaused, e.calls.includes('close'), e.said]).toEqual([true, false, false, ['One.chemsi could not be opened again, as the drive it is on isn’t answering, so the project was left as it is.']]);
  });
  it('nor waits for a save that never ends', async () => {
    const d = nth(3), e = siWebEnv({ drive: d.drive });
    edit(e);
    void e.saveSiWeb(e.tab, 'saved', false);
    let isOver = false;
    void e.reloadSiWeb(e.p).then(() => { isOver = true; });
    await vi.advanceTimersByTimeAsync(ANSWER_MS * 2);
    expect([isOver, e.calls.includes('close'), e.said.at(-1)]).toEqual([true, false, expect.stringContaining('still being saved')]);
  });

  it('AutoSave that was looking at the drive leaves the file to a Save As asked for meanwhile', async () => {
    const d = drives(), e = siWebEnv({ drive: async (what, at) => { if (at === 'One.chemsi' || what === 'write') await d.drive(what, at); } });
    edit(e);
    d.stop('One.chemsi');
    const auto = e.saveSiWeb(e.tab, 'autosaved', false);
    await settle();
    const as = e.saveSiWeb(e.tab, 'saved', true);
    d.stop('Two.chemsi');
    await vi.advanceTimersByTimeAsync(20_000);
    d.back('One.chemsi');
    expect([await after(auto), await after(as)]).toEqual([false, false]);
    d.back('Two.chemsi');
    await settle();
    expect([e.st.ref.handle!.name, e.st.counter.dirty, e.files.get('One.chemsi')]).toEqual(['Two.chemsi', false, 0]);
  });
  it('its own file chosen while a save of it is under way is not taken for another program’s change', async () => {
    for (const how of ['saved', 'autosaved'] as const) {
      const e = siWebEnv(); let go = (): void => {};
      e.it.packing = new Promise<void>((r) => { go = r; });
      e.it.target = 'One.chemsi';
      edit(e);
      const first = e.saveSiWeb(e.tab, how, false);
      await vi.waitFor(() => { expect(e.calls).toContain('pack'); });
      const as = e.saveSiWeb(e.tab, 'saved', true);
      go();
      expect([await after(as), await after(first)]).toEqual([true, false]);
      expect([e.files.get('One.chemsi'), e.st.counter.dirty, e.said]).toEqual([1, false, ['Saved One.chemsi']]);
    }
  });
  it('its own file chosen leaves the project unsaved until it is written, when the browser doesn’t say whether it is that file', async () => {
    const d = drives(), e = siWebEnv({ drive: async (what, at) => { if (what === 'write') await d.drive(what, at); } });
    // (another handle of the file, as a Save window gives one)
    e.st.ref = { kind: 'handle', handle: { ...e.st.ref.handle!, isSameEntry: () => new Promise(() => {}) } as never };
    e.it.target = 'One.chemsi';
    d.stop('One.chemsi');
    void e.saveSiWeb(e.tab, 'saved', true);
    await after(Promise.resolve());
    expect(e.st.counter.dirty).toBe(true);
    d.back('One.chemsi');
    await settle();
    expect(e.st.counter.dirty).toBe(false);
  });
  it('a file of its own file’s name that the browser can’t tell from it isn’t written over when another program saves there meanwhile', async () => {
    const e = siWebEnv(); let go = (): void => {};
    e.it.packing = new Promise<void>((r) => { go = r; });
    e.st.ref = { kind: 'handle', handle: { ...e.st.ref.handle!, isSameEntry: async () => { throw new Error('no'); } } as never };
    e.it.target = 'One.chemsi';
    edit(e);
    const first = e.saveSiWeb(e.tab, 'saved', false);
    await vi.waitFor(() => { expect(e.calls).toContain('pack'); });
    const as = e.saveSiWeb(e.tab, 'saved', true);
    await settle();
    e.put('One.chemsi', 99);
    go();
    expect([await after(as), await after(first)]).toEqual([false, false]);
    expect([e.files.get('One.chemsi'), e.st.counter.dirty]).toEqual([99, true]);
    expect(e.said.at(-1)).toContain('was changed by another program just now');
  });
  it('the same new file chosen twice gets the later changes', async () => {
    const d = drives(), e = siWebEnv({ drive: async (what, at) => { if (what === 'write') await d.drive(what, at); } });
    edit(e);
    d.stop('Two.chemsi');
    const first = e.saveSiWeb(e.tab, 'saved', true);
    await settle();
    edit(e);
    const second = e.saveSiWeb(e.tab, 'saved', true);
    await settle();
    d.back('Two.chemsi');
    expect([await after(first), await after(second)]).toEqual([true, true]);
    expect([e.files.get('Two.chemsi'), e.st.counter.dirty, e.asked]).toEqual([2, false, []]);
  });
  it('a file that can’t be written to yet is said to be empty, and another name is offered', async () => {
    const e = siWebEnv({ drive: async (what) => { if (what === 'write') await new Promise(() => {}); } });
    edit(e);
    expect(await after(e.saveSiWeb(e.tab, 'saved', false))).toBe(false);
    expect(e.calls.at(-1)).toBe('write');
    e.it.target = 'One.chemsi';
    expect(await after(e.saveSiWeb(e.tab, 'saved', true))).toBe(false);
    expect([e.offered, e.st.counter.dirty]).toEqual([['One (2).chemsi'], true]);
    expect(e.said.at(-1)).toContain('One.chemsi was emptied as it was chosen, and nothing was written to it');
  });
  it('a Save As that lands while the project’s own file is looked at says nothing of that file', async () => {
    const d = drives(), e = siWebEnv({ drive: d.drive });
    edit(e);
    const as = e.saveSiWeb(e.tab, 'saved', true);
    d.stop('Two.chemsi');
    expect(await after(as)).toBe(false);
    d.stop('One.chemsi');
    const save = e.saveSiWeb(e.tab, 'saved', false);
    await settle();
    d.back('Two.chemsi');
    await settle();
    d.back('One.chemsi');
    expect([await after(save), e.asked, e.st.ref.handle!.name, e.st.counter.dirty]).toEqual([true, [], 'One.chemsi', false]);
  });
  it('writes nothing once Don’t Save was chosen or the tab closed', async () => {
    for (const how of ['given up', 'closed']) {
      const d = nth(1), e = siWebEnv({ drive: d.drive });
      edit(e);
      const save = e.saveSiWeb(e.tab, 'saved', false);
      await settle();
      expect(d.isHeld).toBe(true);
      if (how === 'closed') e.ws.tabs = []; else e.it.isGivenUp = true;
      d.back();
      expect([await after(save), e.calls.includes('write'), e.asked]).toEqual([false, false, []]);
    }
  });
  it('a file chosen for it is written though the tab closes meanwhile: the browser has emptied it', async () => {
    for (const target of ['One.chemsi', 'Two.chemsi']) for (const isQueued of [false, true]) {
      const e = siWebEnv(); let go = (): void => {};
      e.it.packing = new Promise<void>((r) => { go = r; });
      e.it.target = target;
      if (isQueued) { edit(e); void e.saveSiWeb(e.tab, 'saved', false); await settle(); }
      const as = e.saveSiWeb(e.tab, 'saved', true);
      await settle();
      expect(e.files.get(target)).toBeNull();
      e.it.isGivenUp = e.st.discarded = true;
      e.ws.tabs = [];
      go();
      expect([await after(as), e.files.get(target)]).toEqual([true, isQueued ? 1 : 0]);
      expect(e.said.at(-1)).toBe(`Saved ${target}`);
    }
  });
  it('one that can’t be written after its tab closed doesn’t say that the changes are kept', async () => {
    let fail = (): void => {};
    const e = siWebEnv({ drive: async (what) => { if (what === 'write') await new Promise<void>((_, no) => { fail = () => { no(new Error('gone')); }; }); } });
    edit(e);
    const as = e.saveSiWeb(e.tab, 'saved', true);
    await settle();
    e.it.isGivenUp = e.st.discarded = true;
    e.ws.tabs = [];
    fail();
    await after(as);
    expect(e.said.at(-1)).toBe('Two.chemsi could not be saved: gone. Its tab is closed, so the project was not saved there.');
  });
  it('a Save As that lands while what was typed is written says nothing of the project’s own file', async () => {
    let land = (): void => {}, typed = (): void => {};
    const e = siWebEnv({ drive: async (what, at) => { if (what === 'write' && at === 'Two.chemsi') await new Promise<void>((r) => { land = r; }); } });
    edit(e);
    expect(await after(e.saveSiWeb(e.tab, 'saved', true))).toBe(false);
    e.it.typing = new Promise<void>((r) => { typed = r; });
    const save = e.saveSiWeb(e.tab, 'saved', false);
    await settle();
    land();
    await settle();
    typed();
    expect([await after(save), e.asked, e.st.ref.handle!.name]).toEqual([true, [], 'One.chemsi']);
  });
  it('keeps its tab open as it closes when its drive doesn’t answer, and says where the changes are', async () => {
    const e = siWebEnv({ drive: async (what) => { if (what === 'write') await new Promise(() => {}); } });
    edit(e);
    const ws = new Workspace(new Doc(), { leave() {}, enter() {}, changed() {}, flash() {}, measure: () => 1, si: { dirty: () => true, save: () => e.saveSiWeb(e.tab, 'saved', false), flush: async () => {}, discarded() {} } } as unknown as WorkspaceHooks);
    const t = Object.assign(ws.active, { mode: 'si', name: 'One.chemsi', dirty: true });
    expect(await after(ws.close(t))).toBe(false);
    expect([ws.tabs.includes(t), e.said.at(-1)]).toEqual([true, 'One.chemsi is still being saved. If the drive it is on has stopped answering, your changes stay in this tab until it answers.']);
  });
  it('Reload Project waits for a late save that has landed, without holding up the page', async () => {
    let land = (): void => {}, look = (): void => {}, isLanded = false;
    const e = siWebEnv({ drive: async (what) => {
      if (what === 'write') await new Promise<void>((r) => { land = r; });
      else if (what === 'look' && isLanded) { isLanded = false; await new Promise<void>((r) => { look = r; }); }
    } });
    edit(e);
    expect(await after(e.saveSiWeb(e.tab, 'saved', false))).toBe(false);
    isLanded = true;
    land();
    await settle();
    expect(isLanded).toBe(false);
    // (a wait that goes round and round never lets the page do anything else: stopped here, as this run would never end)
    let rounds = 0, isOver = false;
    const { race } = Promise;
    const counted = vi.spyOn(Promise, 'race').mockImplementation(((x: Promise<unknown>[]) => { if (++rounds > 5000) throw new Error('waits without end'); return race.call(Promise, x); }) as never);
    const run = e.reloadSiWeb(e.p).then(() => { isOver = true; });
    await settle();
    look();
    await settle();
    counted.mockRestore();
    await run;
    expect([isOver, e.calls.includes('open')]).toEqual([true, true]);
  });
  it('Reload Project asks about a change made during its last look at the file', async () => {
    const d = nth(3), e = siWebEnv({ drive: d.drive });
    void e.reloadSiWeb(e.p);
    await settle();
    expect(d.isHeld).toBe(true);
    edit(e);
    e.it.drop = false;
    d.back();
    await settle();
    expect([e.calls.includes('close'), e.st.counter.dirty, e.asked]).toEqual([false, true, ['drop?']]);
  });
  it('Reload Project leaves the project when its file is empty', async () => {
    const e = siWebEnv();
    e.it.bytes = 0;
    await e.reloadSiWeb(e.p);
    expect([e.calls.includes('close'), e.said.at(-1)]).toEqual([false, 'One.chemsi could not be read again, so the project was left as it is.']);
  });

  it('loses nothing in any order of edits, saves, slow drives and places', async () => {
    const names = ['One.chemsi', 'Two.chemsi', 'Three.chemsi'];
    for (let seed = 1; seed <= 400; seed++) {
      let x = seed * 7919;
      const random = (n: number): number => { x = (x * 1103515245 + 12345) % 2147483648; return Math.floor((x / 2147483648) * n); };
      const d = drives(), e = siWebEnv({ drive: d.drive }), done: string[] = [];
      for (let i = 0; i < 14; i++) {
        const what = random(9), at = names[random(3)];
        if (what <= 1) { edit(e); done.push('edit'); }
        else if (what === 2) { void e.saveSiWeb(e.tab, 'saved', false); done.push('save'); }
        else if (what === 3) { void e.saveSiWeb(e.tab, 'autosaved', false); done.push('auto'); }
        else if (what === 4) { e.it.target = at; e.it.answer = ['copy', 'cancel', 'replace'][random(3)]; void e.saveSiWeb(e.tab, 'saved', true); done.push(`as ${at} ${e.it.answer}`); }
        else if (what === 5) { d.stop(at); done.push(`stop ${at}`); }
        else if (what === 6) { d.back(at); done.push(`back ${at}`); }
        else if (what === 7) { await vi.advanceTimersByTimeAsync([10, ANSWER_MS / 2, ANSWER_MS + 1][random(3)]); done.push('time'); }
        else { for (let j = random(12); j; j--) await Promise.resolve(); done.push('ticks'); }
      }
      for (const at of names) d.back(at);
      e.it.answer = 'replace';
      for (let i = 0; i < 10; i++) { await vi.advanceTimersByTimeAsync(ANSWER_MS); await settle(); }
      const say = `${seed}: ${done.join(', ')} | ${e.said.join(' / ')}`;
      expect(e.twice, say).toEqual([]);
      expect(e.ws.saves.isSaving(e.tab) || e.ws.saves.hasLate(e.tab), say).toBe(false);
      expect(e.tab.ref, say).toBe(e.st.ref);
      // (never marked saved with a change its own file lacks)
      if (!e.st.counter.dirty) expect(e.files.get(e.st.ref.handle!.name), say).toBe(e.st.counter.changes);
      edit(e);
      expect(await after(e.saveSiWeb(e.tab, 'saved', false)), say).toBe(true);
      expect([e.files.get(e.st.ref.handle!.name), e.st.counter.dirty], say).toEqual([e.st.counter.changes, false]);
    }
  }, 60_000);
});
