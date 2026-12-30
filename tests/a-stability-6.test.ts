// @vitest-environment jsdom
//
// Slow drives, what the outside review of the slow-drive saving fixes found: an SI project in the browser whose AutoSave
// stayed off after a stall, or that was said to be safe in a copy there may not be; and the Save window's own look at a
// file that never answers. No chemistry values.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const never = () => new Promise<never>(() => {});
const picked: string[] = [], shown: string[] = [], starts: string[] = [];
let stamp: () => Promise<unknown> = async () => null;
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: async (cmd: string) => { if (cmd === 'file_stamp') return stamp(); throw new Error(`unexpected ${cmd}`); } }));
vi.mock('@tauri-apps/plugin-dialog', () => ({ save: async (o: { defaultPath: string }) => { starts.push(o.defaultPath); return picked.shift() ?? null; }, ask: async () => true, message: async (m: string) => { shown.push(m); } }));

import { AutoSaveClock } from '../src/keep/autosave';
import { ANSWER_MS, inTime, within } from '../src/keep/store';
import { saveFileDialog, CHEMSI } from '../src/io/files';
import { Doc } from '../src/model';
import { isStuck, onDrive, siSlowNote, unlessStuck } from '../src/si/closing';
import { readWebStamp, webSavedOverCheck } from '../src/ui/shell-guards';
import { Workspace, type WorkspaceHooks } from '../src/workspace';

afterEach(() => { vi.useRealTimers(); picked.length = shown.length = starts.length = 0; });
const main = readFileSync('src/main.ts', 'utf8');
const js = (code: string) => ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;

describe('an SI project in the browser whose drive stops answering', () => {
  function browser(stamped: () => Promise<unknown> = async () => ({ modified: 1, size: 2 })) {
    let isAway = true, asked = 0, answer = (_: unknown) => {};
    const wrote: string[] = [], flashed: string[] = [];
    const handle = { name: 'Example.chemsi', getFile: () => { asked++; return isAway ? new Promise((r) => { answer = r; }) : Promise.resolve({ lastModified: 1, size: 2 }); } };
    const p = { readOnly: false, fileName: 'Example.chemsi' }, tab = { si: p, name: 'Example.chemsi' };
    const st: Record<string, unknown> & { saving: Promise<boolean> | null; autoPaused: boolean; counter: { saved: number; changes: number; dirty: boolean } } = {
      ref: { kind: 'handle', handle }, stamp: { modified: 1, size: 2 }, saving: null, autoPaused: false, name: 'Example.chemsi', folder: { files: new Map() }, copied: -1, recoveryId: 'x',
      counter: { saved: 0, changes: 1, get dirty() { return this.saved !== this.changes; } },
    };
    const deps: Record<string, unknown> = {
      inTime, within, ANSWER_MS, unlessStuck, isStuck, onDrive, readWebStamp, webSavedOverCheck, siWebStates: new Map([[p, st]]), siWebSaveName: () => 'Example.chemsi', canSaveBack: () => true, mayWrite: async () => true, saveQuestionOpen: () => false, CHEMSI,
      stampOf: () => stamped(), ws: { discardChosen: () => false, noteChange: () => {} }, siTyped: async () => true, siNotAll: () => {}, siWebKept: async () => ({ remove: async () => {} }), canKeepHandles: () => false, renderTabs: () => {}, updateTitle: () => {},
      packWeb: async () => 'v1', writeFile: async (_: unknown, name: string) => { wrote.push(name); }, flash: (m: string) => { flashed.push(m); }, showError: async (m: string) => { flashed.push(m); }, webTooBig: async () => null,
    };
    const at = main.indexOf('async function saveSiWeb('), consts = (main.match(/^const (?:webStampSoon|webSlowNote|PICK_WAIT_MS|LOOK_AGAIN_MS) = .*$/gm) ?? []).join('\n');
    const save = new Function(...Object.keys(deps), `${js(`${consts}\n${main.slice(at, main.indexOf('\n}\n', at) + 2)}`)}; return saveSiWeb;`)(...Object.values(deps)) as (t: unknown, how: string, as: boolean) => Promise<boolean>;
    return { save, tab, st, wrote, flashed, back: () => { isAway = false; answer({ lastModified: 1, size: 2 }); }, looks: () => asked, states: deps.siWebStates as Map<unknown, unknown> };
  }
  it('is saved by AutoSave again once the drive answers', async () => {
    vi.useFakeTimers();
    const { save, tab, st, wrote, flashed, back, looks } = browser();
    for (let n = 0; n < 2; n++) {
      const auto = save(tab, 'autosaved', false);
      await vi.advanceTimersByTimeAsync(1000);
      // (Save and Save As don't wait for the look)
      expect(st.saving).toBeNull();
      await vi.advanceTimersByTimeAsync(ANSWER_MS);
      expect(await auto).toBe(false);
      // (and it isn't asked again at once)
      expect(await save(tab, 'autosaved', false)).toBe(false);
      await vi.advanceTimersByTimeAsync(60_000);
    }
    expect(looks()).toBe(2);
    expect([st.autoPaused, flashed.length]).toEqual([false, 1]);
    back();
    expect(await save(tab, 'autosaved', false)).toBe(true);
    expect([wrote, st.counter.dirty]).toEqual([['Example.chemsi'], false]);
  });
  for (const what of ['saved', 'saved and closed', 'saved elsewhere', 'answered Don’t Save']) it(`is left alone when it was ${what} while AutoSave looked`, async () => {
    vi.useFakeTimers();
    const { save, tab, st, wrote, flashed, states } = browser();
    const auto = save(tab, 'autosaved', false);
    await vi.advanceTimersByTimeAsync(1000);
    if (what === 'answered Don’t Save') st.discarded = true;
    else if (what === 'saved elsewhere') st.ref = { kind: 'handle', handle: { name: 'Other.chemsi' } };
    else st.counter.saved = st.counter.changes;
    if (what === 'saved and closed') states.clear();
    await vi.advanceTimersByTimeAsync(ANSWER_MS);
    await auto;
    expect([wrote, flashed]).toEqual([[], []]);
  });
  it('is saved by AutoSave after a save whose file could not be looked at until later', async () => {
    vi.useFakeTimers();
    let answer = (_: unknown) => {};
    const { save, tab, st, wrote, back } = browser(() => new Promise((r) => { answer = r; }));
    back();
    const first = save(tab, 'saved', false);
    await vi.advanceTimersByTimeAsync(ANSWER_MS + 100);
    expect([await first, st.stamp]).toEqual([true, null]);
    // (the size of what was written)
    answer({ modified: 1, size: 2 });
    await vi.advanceTimersByTimeAsync(1);
    expect(st.stamp).toEqual({ modified: 1, size: 2 });
    st.counter.changes++;
    const auto = save(tab, 'autosaved', false);
    await vi.advanceTimersByTimeAsync(ANSWER_MS + 100);
    expect(await auto).toBe(true);
    expect([wrote.length, st.autoPaused]).toEqual([2, false]);
  });
  it('is copied for recovery while its save doesn’t end', () => {
    const at = main.indexOf('const siWebCopyClock'), end = main.indexOf('}, 2000);', at) + 9;
    const copied: number[] = [], si = {}, st = { counter: { changes: 1, dirty: true }, saving: never(), busySince: Date.now() };
    vi.useFakeTimers();
    new Function('AutoSaveClock', 'isTauri', 'keepPrefs', 'ws', 'siWebStates', 'copySiWeb', 'isStuck', js(main.slice(at, end)))(AutoSaveClock, () => false, { recoveryMinutes: 1 }, { tabs: [{ id: 1, si }] }, new Map([[si, st]]), async () => { copied.push(1); }, isStuck);
    vi.advanceTimersByTime(ANSWER_MS - 4000);
    // (a save that may end any moment makes the copy needless)
    expect(copied).toHaveLength(0);
    vi.advanceTimersByTime(20_000);
    expect(copied.length).toBeGreaterThan(0);
  });
  it('is not said to be safe in a copy as it closes', async () => {
    vi.useFakeTimers();
    const flashed: string[] = [], started = Date.now();
    const ws = new Workspace(new Doc(), { leave: () => {}, enter: () => {}, changed: () => {}, flash: (m: string) => { flashed.push(m); }, measure: () => 1, si: { save: never, stuck: () => Date.now() - started >= ANSWER_MS, slowNote: () => 'It stays in this tab.' } } as unknown as WorkspaceHooks);
    ws.active.mode = 'si';
    const saved = (ws as unknown as { saveToClose(t: unknown): Promise<boolean> }).saveToClose(ws.active);
    await vi.advanceTimersByTimeAsync(ANSWER_MS + 2000);
    expect(await saved).toBe(false);
    expect(flashed).toEqual(['It stays in this tab.']);
    const note = main.match(/^ {4}slowNote: (.*),$/m)![1], web = {}, desktop = {};
    const say = new Function('siWebStates', 'webSlowNote', 'siSlowNote', `${js(`const say = ${note};`)}; return say;`)(new Map([[web, {}]]), () => 'web', siSlowNote) as (t: unknown) => string;
    expect(say({ si: web, name: 'A' })).toBe('web');
    expect(say({ si: desktop, name: 'A' })).toBe(siSlowNote('A'));
  });
});

describe('the Save window', () => {
  it('asks for a name again when the drive can’t say whether the file is there', async () => {
    vi.useFakeTimers();
    picked.push('/share/Copy', '/home/Copy.chemsi');
    stamp = never;
    const got = saveFileDialog('Example.chemsi', CHEMSI);
    await vi.advanceTimersByTimeAsync(ANSWER_MS + 1000);
    expect(await got).toMatchObject({ ref: { kind: 'path', path: '/home/Copy.chemsi' } });
    expect(shown).toEqual([expect.stringMatching(/^Copy\.chemsi was not saved: the drive it is on isn’t answering\./)]);
    expect(starts).toEqual(['Example.chemsi', 'Copy.chemsi']);
  });
});
