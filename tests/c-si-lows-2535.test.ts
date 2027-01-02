// @vitest-environment jsdom
//
// Small faults of SI Project's saves and NMR reports: a file that another program saves where a project is about
// to be saved, and which of two reports is meant. The files and reports are made up; no chemistry values are checked.
import { webSaving } from './si-web-saves-helpers';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { beforeAll, beforeEach, expect, it, describe } from 'vitest';
import { ANSWER_MS, inTime, within } from '../src/keep/store';
import * as closing from '../src/si/closing';
import { nmrSentence } from '../src/si/blocks';
import { planNmr } from '../src/si/live-si';
import { valuesOf, type Json } from '../src/si/project';
import { readWebStamp, webSavedOverCheck } from '../src/ui/shell-guards';
import { browserParts, inside } from './c-si-helpers';
import './doc-mode-harness';
import { makeMode, openProject, show, tabOf, tick } from './review-batch06-helpers';
import { maybeSame } from '../src/keep/saves';

beforeAll(browserParts);
beforeEach(() => { document.body.replaceChildren(); });

const main = readFileSync('src/main.ts', 'utf8');
/** A command of main.ts as it is there, with what it uses made here. */
const command = <T>(name: string, deps: Record<string, unknown>): T => {
  const cut = (of: string): string => { const at = main.indexOf(`async function ${of}(`); return main.slice(at, main.indexOf('\n}\n', at) + 3); };
  const js = ts.transpileModule(((main.match(/^const (?:noAnswerFrom|notRead|webStampSoon|webSlowNote) = .*$/gm) ?? []).join('\n') + '\n' + cut('siThere') + cut(name)).replaceAll('import(', 'load('), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const all: Record<string, unknown> = { inTime, within, ANSWER_MS, ...closing, ...deps };
  return new Function(...Object.keys(all), `${js}; return ${name};`)(...Object.values(all)) as T;
};
const nothing = (): void => {};

describe('Save As in a browser', () => {
  /** Saves as a file whose stamp changes once the project is packed (`comes`: its size then); `isOwn`: the project's own file, which a save under way writes first. */
  const saveAs = async (o: { comes?: number; isOwn?: boolean; /** What another program saves while an earlier save of the project is still under way. */ early?: number; /** How often the file is read before it can't be. */ readable?: number }): Promise<{ isSaved: boolean; wrote: string[]; said: string[] }> => {
    let at = 1000, size = 0;
    let reads = 0;
    const handle = { getFile: async () => { if (++reads > (o.readable ?? 99)) throw new DOMException('locked', 'NotReadableError'); return { lastModified: at, size }; } }, stampOf = async () => ({ modified: at, size }), wrote: string[] = [], said: string[] = [];
    const p = { readOnly: false }, tab = { si: p, name: 'Example.chemsi' }, saving = webSaving(tab);
    /** Another save of the project under way for a moment, which leaves `now` in the file. */
    const other = (now: number): void => { void saving.saves.save({ owner: tab, ref: { kind: 'handle', handle: {} } as never, prepare: () => true, write: async () => { await tick(5); at += 9000; size = now; }, apply: async () => { if (o.isOwn) st.stamp = await stampOf(); }, failed: nothing }); };
    const st = { ref: o.isOwn ? { kind: 'handle', handle } : { kind: 'none' }, stamp: null as unknown, counter: { saved: 0, changes: 3, dirty: true }, folder: { files: new Map() }, name: 'Example.chemsi', recoveryId: 'r' };
    if (o.isOwn) other(7);
    // (a save that began just before the file was chosen; one under way as Save As is asked for is waited for before its window)
    const early = (): void => { if (o.early !== undefined) other(o.early); };
    const save = command<(tab: unknown, how: string, as: boolean) => Promise<boolean>>('saveSiWeb', {
      // (said after a save when the project holds more than this web version could open again: never here)
      webTooBig: async () => null,
      siWebStates: new Map([[p, st]]), flash: (m: string) => said.push(m), siWebSaveName: () => st.name, canSaveBack: () => true, canKeepHandles: () => false, mayWrite: async () => true, saveQuestionOpen: () => false, CHEMSI: { extension: 'chemsi' }, freeName: (n: string) => n,
      saveFileDialog: async () => { early(); return { name: 'Copy.chemsi', ref: { kind: 'handle', handle } }; }, siTyped: async () => true, siMode: { saved: async () => {} }, packWeb: async () => { if (o.comes !== undefined) { at += 9000; size = o.comes; } return new Uint8Array(1); }, writeFile: async (_: unknown, name: string) => { wrote.push(name); }, showError: async (m: string) => { said.push(m); },
      stampOf, readWebStamp, webSavedOverCheck, ws: { ...saving, namesOpen: [], discardChosen: () => false, noteChange: nothing, takeHandle: async () => ({ replaced: [], end: nothing }), askReplaced: nothing }, maybeSame, sameFile: async (x: unknown, y: unknown) => x === y, keepPrefs: { recoveryMinutes: 0 }, renderTabs: nothing, updateTitle: nothing, siWebKept: async () => ({ remove: async () => {} }),
    });
    return { isSaved: await save(tab, 'saved', true), wrote, said };
  };
  it('does not write over what another program saved in the chosen file meanwhile', async () => {
    expect(await saveAs({ comes: 5 })).toEqual({ isSaved: false, wrote: [], said: ['Copy.chemsi was changed by another program just now, so nothing was saved over it. Try again, or choose another name.'] });
    expect((await saveAs({ early: 5 })).wrote).toEqual([]);
    // (and not when that can't be told)
    expect(await saveAs({ readable: 1 })).toMatchObject({ isSaved: false, wrote: [], said: [expect.stringContaining('could not be read just now')] });
    expect((await saveAs({ readable: 0 })).wrote).toEqual([]);
    // (nothing came, or only its time changed: it is empty since it was chosen)
    for (const o of [{}, { comes: 0 }]) expect((await saveAs(o)).wrote).toEqual(['Copy.chemsi']);
  });
  it('writes the project’s own file after a save of it that was still under way', async () => {
    expect((await saveAs({ isOwn: true })).wrote).toEqual(['Copy.chemsi']);
  });
});

describe('File ▸ New SI Project', () => {
  it('hands the save what was in the chosen place, and has the next save ask when another file came there', async () => {
    const make = async (now: string | null, isSaved: boolean, isUnread = false): Promise<{ over: unknown; st: Json }> => {
      let over: unknown = 'not given', stamp: string | null = null;
      const p = {}, st: Json = { stamp: 'theirs', stampUnknown: false };
      const open = command<(create: boolean) => Promise<unknown>>('openSiProject', {
        isTauri: () => true, finishTab: nothing, siFiles: async () => ({ fresh: async () => ({}) }), ask: async () => ({ title: 'Example' }), CHEMSI: {}, showError: nothing,
        load: async (m: string) => (m.endsWith('ids') ? { fitStem: (x: string) => x, safeFilename: (x: string) => x } : { SI_FILE_EXT: 'chemsi', asSiFile: (x: string) => x, siFileStem: (x: string) => x }),
        saveFileDialog: async () => ({ ref: { kind: 'path', path: '/d/Example.chemsi' } }), siTarget: async (x: string) => x, siCall: async () => { if (isUnread) throw new Error('offline'); return stamp; }, openSiWorking: async () => { stamp = now; return p; }, siTabOf: () => ({}),
        saveSiFile: async (...a: unknown[]) => { over = a[4]; return isSaved; }, siFileStates: new Map([[p, st]]), shareSiSaved: async () => {},
      });
      await open(true);
      return { over, st };
    };
    expect(await make('theirs', false)).toEqual({ over: null, st: { stamp: null, stampUnknown: true } });
    // (one that could not be saved for another reason, and one that was)
    expect((await make(null, false)).st).toEqual({ stamp: 'theirs', stampUnknown: false });
    expect((await make('its own', true)).st).toMatchObject({ stamp: 'theirs', stampUnknown: false });
    // (what is there can't be read: nothing is made)
    expect((await make(null, true, true)).over).toBe('not given');
  });
});

describe('File ▸ Open SI Project', () => {
  it('goes to the tab that has the project open through another path', async () => {
    const si = {}, tab = { si: Object.assign(si, { file: '/d/a.chemsi' }) }, shown: unknown[] = [], real = (p: string): string => p.replace('/links/', '/d/');
    let unpacked = 0;
    const open = command<(create: boolean, at: string) => Promise<unknown>>('openSiProject', {
      isTauri: () => true, finishTab: nothing, siFiles: async () => ({ unpack: async () => { unpacked++; return {}; } }), siOpening: new Set(), folderKey: (x: string) => x, samePath: (a: string, b: string) => a === b, realPath: async (p: string) => real(p),
      load: async () => ({ isSiFile: () => true }), sharesSi: () => false, keeper: { heldBy: async () => null }, stampOf: async () => null, openSiWorking: async () => 'opened',
      ws: { tabs: [tab], activate: (t: unknown) => { shown.push(t); }, openedAs: async (p: string) => (real(p) === '/d/a.chemsi' ? '/d/a.chemsi' : null) },
    });
    expect([await open(false, '/links/a.chemsi'), shown, unpacked]).toEqual([si, [tab], 0]);
    expect([await open(false, '/links/b.chemsi'), unpacked]).toEqual(['opened', 1]);
    // (and a link and its file opened together open once)
    expect(await Promise.all(['/links/c.chemsi', '/d/c.chemsi'].map((p) => open(false, p)))).toEqual(['opened', null]);
  });
});

describe('Which NMR report is meant', () => {
  it('of two with the same text, the one with the label that is given', async () => {
    const { p } = await openProject(), c = p.compounds[0], text = '1H NMR (400 MHz, CDCl3) δ 7.26 (s, 1H).', of = (label: string, id: string): Json => ({ id, nucleus: '1H', label, text });
    const plan = (label: string, reports: Json[]) => p.setValue(c, 'nmr', reports).then(() => planNmr({ p, ids: p.idReport() }, { compound: c.id, nucleus: '1H', text, label }));
    expect((await plan('minor', [of('major', 'r-1'), of('minor', 'r-2')])).write).toBeNull();
    // (one without a label is given it)
    await (await plan('minor', [of('major', 'r-1'), of('', 'r-2')])).write!();
    expect((valuesOf(c).nmr as Json[]).map((r) => [r.id, r.label])).toEqual([['r-1', 'major'], ['r-2', 'minor']]);
    await expect(plan('minor', [of('major', 'r-1')])).rejects.toThrow('label');
    // (a report that has the label and no text yet is the one filled; one with another text is not passed over)
    await (await plan('minor', [of('major', 'r-1'), of('', 'r-2'), { ...of('minor', 'r-3'), text: '' }])).write!();
    expect((valuesOf(c).nmr as Json[]).map((r) => [r.id, r.label, r.text === text])).toEqual([['r-1', 'major', true], ['r-2', '', true], ['r-3', 'minor', true]]);
    await expect(plan('minor', [of('', 'r-1'), { ...of('minor', 'r-2'), text: 'typed' }])).rejects.toThrow('typed');
    // (one named by its ID twice, with two labels, is still refused)
    const twice = ['major', 'minor'].map((label) => ({ compound: c.id, id: 'r-2', nucleus: '1H', text, label }));
    await p.setValue(c, 'nmr', [of('', 'r-1'), of('', 'r-2')]);
    expect(() => planNmr({ p, ids: p.idReport() }, { reports: twice })).toThrow('set twice');
  });
  it('one made again with another nucleus has no label that one of that nucleus has', async () => {
    const chosen = async (label: string): Promise<Json[]> => {
      const { p } = await openProject(), c = p.compounds[0], mode = makeMode(), body = document.createElement('div');
      show(mode, tabOf(p));
      await tick(20);
      await p.setValue(c, 'nmr', [{ nucleus: '1H', text: 'one', label: 'major' }]);
      inside(mode).nmrEditor(body, c);
      await p.setValue(c, 'nmr', [{ id: 'n-1', nucleus: '13C', text: 'theirs', label }]);
      const sel = body.querySelector('select')!;
      sel.value = '13C'; sel.dispatchEvent(new Event('change'));
      await tick(40);
      return valuesOf(c).nmr as Json[];
    };
    expect((await chosen('major')).at(-1)).toEqual({ nucleus: '13C', text: 'one' });
    expect((await chosen('minor')).at(-1)).toEqual({ nucleus: '13C', text: 'one', label: 'major' });
  });
  it('a heading typed in the text links to the spectrum of the nucleus it says', () => {
    const link = (nucleus: string, text: string): (string | undefined)[] => [...new Set(nmrSentence({ nucleus, text }, { helpers: true, nmrLink: (n) => `#${n}` }).filter((r) => r.link).map((r) => r.link))];
    expect(link('1H', '19F NMR (376 MHz, CDCl3) δ −62.5.')).toEqual(['#19F']);
    expect(link('1H', '¹³C{¹H} NMR (101 MHz, CDCl3) δ 77.2.')).toEqual(['#13C']);
    expect(link('13C', 'δ 77.2.')).toEqual(['#13C']);
    expect(link('1H', '²⁹Si NMR (79 MHz, CDCl3) δ 7.2.')).toEqual(['#29Si']);
    // (deuterium, also written so, has no spectrum type of its own)
    expect(link('2H', '²D NMR (61 MHz, CHCl3) δ 7.26.')).toEqual(['#2H']);
  });
});
