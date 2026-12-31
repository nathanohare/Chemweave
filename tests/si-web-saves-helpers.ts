// An SI project's saves in the browser as main.ts has them, on pretend files whose every call can be held.
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { maybeSame, Saves } from '../src/keep/saves';
import { ANSWER_MS, inTime, within } from '../src/keep/store';
import * as closing from '../src/si/closing';
import { readWebStamp, webSavedOverCheck } from '../src/ui/shell-guards';
import { stillWritten } from '../src/keep/late-stamp';

const main = readFileSync('src/main.ts', 'utf8');
const cut = (name: string): string => { const at = main.indexOf(`\nasync function ${name}(`) + 1; return at ? main.slice(at, main.indexOf('\n}\n', at) + 3) : ''; };
const line = (name: string): string => main.split('\n').find((l) => l.startsWith(`const ${name} `)) ?? '';
// (siSavesDone and PICK_WAIT_MS: what the code before these saves were in one place has, for the tests to run on it, Fix tests)
const src = `${['webStampSoon', 'siThrownNote', 'webSlowNote', 'LOOK_AGAIN_MS', 'PICK_WAIT_MS', 'SHARE_MS'].map(line).join('\n')}\n${['siSavesDone', 'saveSiWeb', 'reloadSettled', 'reloadSiWeb'].map(cut).join('\n')}`;
const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;

/** What main.ts's saveSiWeb needs of the app to be run by itself: one tab, AutoSave on. */
export const webSaving = (tab: object): { saves: Saves; tabs: object[] } => ({ saves: new Saves(), tabs: [tab] });

/** One project open in a tab of the browser. `files`: what each holds, as the number of changes that were in it (null: emptied by the Save window). */
export function siWebEnv(o: { readOnly?: boolean; drive?: (name: string, at: string) => Promise<void> } = {}) {
  const offered: string[] = [], said: string[] = [], asked: string[] = [], calls: string[] = [], twice: string[] = [], writing = new Map<string, number>(), files = new Map<string, number | null>(), times = new Map<string, number>();
  let time = 10_000;
  const put = (name: string, holds: number | null): void => { files.set(name, holds); times.set(name, time += 10_000); };
  const drive = async (what: string, at: string): Promise<void> => { calls.push(what); await o.drive?.(what, at); };
  const handles = new Map<string, unknown>();
  const handle = (name: string) => {
    if (!handles.has(name)) handles.set(name, { name, getFile: async () => { const holds = files.get(name), at = times.get(name)!; await drive('look', name); if (holds === undefined) throw new DOMException('gone', 'NotFoundError'); return { lastModified: at, size: holds === null ? 0 : 100 + holds, arrayBuffer: async () => { await drive('read', name); return new ArrayBuffer(0); } }; } });
    return handles.get(name) as { name: string; getFile(): Promise<{ lastModified: number; size: number }> };
  };
  const stampOf = async (r: { kind: string; handle?: ReturnType<typeof handle> }) => { if (!r.handle) return null; try { const f = await r.handle.getFile(); return { modified: f.lastModified, size: f.size }; } catch { return null; } };
  put('One.chemsi', 0);
  const p = { readOnly: !!o.readOnly, fileName: 'One.chemsi' as string | null };
  const ref = { kind: 'handle', handle: handle('One.chemsi') };
  const tab = { name: 'One.chemsi', si: p, ref: ref as { kind: string; handle?: { name: string } }, autoSave: true as boolean | null };
  const st = {
    tab, ref: ref as { kind: string; handle?: { name: string } }, stamp: { modified: times.get('One.chemsi')!, size: 100 } as unknown, name: 'One.chemsi', folder: { files: new Map() }, copied: -1, discarded: false, autoPaused: false, untilSaved: false, recoveryId: 'r',
    counter: { changes: 0, saved: 0, get dirty() { return this.saved !== this.changes; } },
  };
  const it = { /** What is being typed as a save begins. */ typing: Promise.resolve() as Promise<unknown>, isGivenUp: false, drop: true, bytes: 1, answer: 'replace', target: 'Two.chemsi' as string | null, questionOpen: false, /** What the person takes in the Save window. */ choosing: Promise.resolve() as Promise<unknown>, /** What packing the project takes. */ packing: Promise.resolve() as Promise<unknown> };
  const ws = { ...webSaving(tab), namesOpen: [], discardChosen: () => it.isGivenUp, noteChange() {}, takeHandle: async () => ({ replaced: [], end() {} }), askReplaced: async () => {}, close: async () => { calls.push('close'); return true; } };
  const deps: Record<string, unknown> = {
    ...closing, ws, inTime, within, ANSWER_MS, readWebStamp, stillWritten, webSavedOverCheck, stampOf, siWebStates: new Map([[p, st]]), siTabOf: () => tab, siWebReloading: new WeakSet(), CHEMSI: { extension: 'chemsi' }, recentFiles: {}, keepPrefs: { recoveryMinutes: 0 },
    flash: (x: string) => { said.push(x); }, showError: async (x: string) => { said.push(x); }, askChoice: async (title: string) => { asked.push(title); return it.answer; }, saveQuestionOpen: () => it.questionOpen,
    siWebSaveName: () => st.name, siAutoSaveOn: () => tab.autoSave !== false && st.ref.kind === 'handle' && !p.readOnly, canSaveBack: () => true, mayWrite: async () => true, freeName: (x: string) => x.replace('.chemsi', ' (2).chemsi'), maybeSame, sameFile: async (a: unknown, b: unknown) => a === b,
    // (the browser empties a file as it is chosen)
    saveFileDialog: async (suggested: string) => { offered.push(suggested); const name = it.target; if (!name) { await it.choosing; return null; } put(name, null); await it.choosing; return { name, ref: { kind: 'handle', handle: handle(name) } }; },
    siTyped: async () => { await it.typing; return true; }, siNotAll() {}, packWeb: async () => { const n = st.counter.changes; calls.push('pack'); await it.packing; return n; }, webTooBig: async () => null, copySiWeb: async () => {}, siWebKept: async () => ({ remove: async () => {} }), canKeepHandles: () => false, renderTabs() {}, updateTitle() {}, siMode: { saved: async () => {} },
    writeFile: async (r: { handle: { name: string } }, _: string, holds: number) => {
      const { name } = r.handle, n = (writing.get(name) ?? 0) + 1;
      writing.set(name, n);
      if (n > 1) twice.push(name);
      try { await drive('write', name); put(name, holds); } finally { writing.set(name, writing.get(name)! - 1); }
    },
    readRef: async (r: { handle: { name: string } }) => { await drive('read', r.handle.name); return new Uint8Array(it.bytes); }, openSiWeb: async () => { calls.push('open'); return {}; }, keepAutoSave() {}, dropChangesSince: async () => { asked.push('drop?'); return it.drop; }, sameStamp: (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b),
  };
  const fns = new Function(...Object.keys(deps), `${js}; return { saveSiWeb, reloadSiWeb };`)(...Object.values(deps)) as { saveSiWeb(t: unknown, how: 'saved' | 'autosaved', as: boolean): Promise<boolean>; reloadSiWeb(p: unknown): Promise<void> };
  return { ...fns, p, st, tab, ws, files, put, said, offered, asked, calls, twice, it };
}
