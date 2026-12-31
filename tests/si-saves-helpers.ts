// An SI project's saves as main.ts has them, on a pretend drive whose every call can be held.
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { vi } from 'vitest';
import { Saves } from '../src/keep/saves';
import { ANSWER_MS, inTime } from '../src/keep/store';
import * as closing from '../src/si/closing';
import { isPackTaken, packSkips } from '../src/si/packed';

const main = readFileSync('src/main.ts', 'utf8');
export const cutMain = (name: string): string => {
  const at = [' ', '(', '<'].flatMap((end) => ['async function', 'function', 'class'].map((kind) => main.indexOf(`\n${kind} ${name}${end}`) + 1)).find((x) => x > 0);
  if (at === undefined) throw new Error(`main.ts has no ${name}`);
  const line = main.slice(at, main.indexOf('\n', at) + 1);
  return line.trimEnd().endsWith('}') ? line : main.slice(at, main.indexOf('\n}\n', at) + 3);
};
const CONSTS = ['notRead', 'siNotAllNote', 'siTakenNote', 'siLeftNote', 'siThrownNote', 'siCopyNote', 'siIsStopped', 'siGone', 'PACK_STOPPED', 'SHARE_MS', 'siStampOf'];
const PARTS = ['siTyped', 'siNotAll', 'SiTaken', 'saveSiFile', 'siPackAs', 'stopSiSaves', 'siGiveUp', 'siPackWay', 'siSharedWay', 'siSharedAsWay', 'saveSiFileAs', 'siSavedAs', 'shareSiSaved', 'saveSiWithoutHistory', 'bringSiShared', 'isLinkTo', 'reloadSettled', 'reloadSiFile'];
/** Cut out of the others since: not in the code the Fix tests run on. */
const SINCE = ['siMayBePlain', 'siThrownNote'];

/** What the code before these saves were in one place has too, for the tests to run on it (Fix tests). */
const BEFORE = ['saveSiShared', 'saveSiSharedAs', 'siSettled', 'siSavesDone'];
const has = (name: string): boolean => { try { return !!cutMain(name); } catch { return false; } };
const isBefore = !has('siPackWay'), parts = isBefore ? [...PARTS, ...BEFORE].filter(has) : [...PARTS, ...SINCE.filter((x) => !CONSTS.includes(x) && has(x))];
const cutConst = (name: string): string => { const line = main.split('\n').find((l) => l.startsWith(`const ${name} `) || l.startsWith(`const ${name}:`)); if (line === undefined && !isBefore && !SINCE.includes(name)) throw new Error(`main.ts has no ${name}`); return line ?? ''; };
const src = `${CONSTS.map(cutConst).join('\n')}\n${parts.map(cutMain).join('\n')}`.replaceAll('import(', 'load(');
const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
/** One project open in a tab, and the drive it is on. `disk`: what each file holds, as the number of changes that were in it. */
export function siEnv(o: { file?: string | null; live?: boolean; readOnly?: boolean; /** The project opened again (its tab then closes). */ opening?: () => Promise<void>; drive?: (name: string, at?: string) => Promise<void> } = {}) {
  const file = o.file === undefined ? '/d/One.chemsi' : o.file;
  const said: string[] = [], asked: string[] = [], calls: string[] = [], disk = new Map<string, number>(), writing = new Map<string, number>(), twice: string[] = [], leaks: string[] = [], stopped = new Set<string>(), rolled = { n: 0 };
  if (file) disk.set(file, 0);
  const drive = async (name: string, at?: string): Promise<void> => { calls.push(name); await o.drive?.(name, at); };
  const write = async (path: string, name: string, over?: string | null, token?: string, holds: number | (() => Promise<number>) = st.counter.changes): Promise<void> => {
    const n = (writing.get(path) ?? 0) + 1;
    writing.set(path, n);
    if (n > 1) twice.push(path);
    try {
      await drive(name, path);
      if (token && stopped.has(token)) throw new Error('The save was stopped, so it was left as it was.');
      if (over !== undefined && over !== stampAt(path)) throw new Error('Another program saved a file there, so it was left as it was.');
      disk.set(path, typeof holds === 'number' ? holds : await holds());
    } finally { writing.set(path, writing.get(path)! - 1); }
  };
  const stampAt = (path: string): string | null => (disk.has(path) ? `s${disk.get(path)}` : null);
  const p = { file, readOnly: !!o.readOnly, title: 'One', isShared: !!o.live, refusals: 0, get key() { return this.file ?? '/w'; }, dropOpenWarning() {}, folder: { entries: async () => [] }, stopSaving(why: string) { this.readOnly = true; said.push(why); } };
  const saved = (path: string) => ({ got: { saved: true, problems: [], sawCopies: true, brought: [], missing: [], isChanged: false }, path });
  const liveOf = (path: string) => ({
    isLeft: false, waiting: 0, holds: new Map<() => void, Promise<void>>(), isDue: false,
    get isWorking() { return this.waiting > 0; }, get isHeld() { return this.holds.size > 0; }, readers: 0, get isWaitingForHold() { return this.isHeld && this.readers > 0; },
    hold() { let go = (): void => {}; const over = new Promise<void>((r) => { go = r; }), end = (): void => { this.holds.delete(end); go(); }; this.holds.set(end, over); return end; },
    leave() { this.isLeft = true; for (const end of [...this.holds.keys()]) end(); },
    /** As live.ts has it: the working copy is read only while it is this session's. */
    async read() { this.readers++; try { while (this.holds.size && !this.isLeft) await Promise.all(this.holds.values()); } finally { this.readers--; } if (this.isLeft) throw new Error('the project is saved as another file now'); if (path !== p.file) leaks.push(path); return st.counter.changes; }, isBusy: false, who: 'me', savedAs: new Map(), first: { isChanged: false, brought: [] }, show() {}, busy: Promise.resolve() as Promise<unknown>, path,
    // (one thing at a time, as the session has it)
    inTurn<T>(f: () => Promise<T>): Promise<T> { this.waiting++; const run = this.busy.then(f, f).finally(() => { this.waiting--; }); this.busy = run.catch(() => {}); return run; },
    save(isOver?: () => boolean) { return this.inTurn(async () => { if (isOver?.()) return null; const was = disk.get(path); const holds = await this.read(); await write(path, 'session save', undefined, undefined, async () => { if (this.isHeld) await this.read(); return holds; }); if (!isOver?.()) return saved(path).got; disk.set(path, was!); rolled.n++; return { ...saved(path).got, saved: false, isOff: true }; }); },
    sync(isOver?: () => boolean) { return this.save(isOver); },
    look(isUnsaved: () => boolean) { return this.inTurn(async () => { if (isUnsaved()) return null; await drive('look', path); await this.read(); return { ...saved(path).got }; }); },
  });
  const st = {
    tab: null as unknown, working: { root: '/w/p', working: '/w' }, stamp: (file ? stampAt(file) : null) as string | null, stampUnknown: false, notedDirty: false, discarded: false, autoPaused: false, closed: false,
    live: (o.live && file ? liveOf(file) : undefined) as ReturnType<typeof liveOf> | undefined,
    counter: { changes: 0, saved: 0, failed: 0, get dirty() { return this.saved !== this.changes; }, touch() { this.changes++; }, entries: async () => [] },
  };
  const tab = { name: file ? file.split('/').pop()! : 'One.chemsi', mode: 'si', si: p, ref: file ? { kind: 'path', path: file } : { kind: 'none' } } as { name: string; si: typeof p; ref: { kind: string; path?: string }; savedHow?: string };
  st.tab = tab;
  const it = { answer: 'replace' as string | Promise<string>, /** Project files with a folder of changes beside them. */ beside: new Set<string>(), target: '/e/Two.chemsi', questionOpen: false, autoSave: true };
  const ws = { saves: new Saves(), tabs: [tab] as unknown[], discardChosen: (): boolean => false, noteChange() {}, close: async () => { calls.push('close'); return !!o.opening; } };
  const siMode = { failures: () => 0, saved: async (): Promise<void> => {}, unwritten: () => false, isAskingOf: () => false, warningsNow() {}, showShared: async () => {}, takeIn: async (_: unknown, put: () => Promise<boolean>) => { await put(); } };
  const deps: Record<string, unknown> = {
    openSiProject: async () => { calls.push('open'); await o.opening?.(); return null; }, keepAutoSave() {},
    ws, inTime, ANSWER_MS, ...closing, siFileStates: new Map([[p, st]]), siWebStates: new Map(), CHEMSI: {}, SAVE_TRIES: 5, SAVE_WAIT_MS: 100,
    flash: (x: string) => { said.push(x); }, showError: async (x: string) => { said.push(x); },
    askChoice: async (title: string) => { asked.push(title); return it.answer; }, saveQuestionOpen: () => it.questionOpen, siAutoSaveOn: () => it.autoSave, siNoSaveWhy: () => 'no', saveSiWeb: async () => false,
    siMode,
    baseName: (x: string) => x.split('/').pop(), samePath: (a: string, b: string) => a === b, dirOfPath: () => '/d',
    stampOf: async (r: { path: string }) => { const s = stampAt(r.path); await drive('stamp after', r.path); return s; }, sameStamp: (a: unknown, b: unknown) => a === b,
    fileMissing: async (x: string) => { await drive('is missing', x); return !disk.has(x); }, savedOverCheck: (was: unknown, unknown: boolean, now: unknown, missing: unknown) => (unknown ? 'unknown' : !now ? (missing ? 'missing' : null) : was !== now ? 'changed' : null),
    siCall: async (cmd: string, a: { project: string }) => { if (cmd !== 'si_share_stamp') throw new Error(cmd); const s = stampAt(a.project); await drive('stamp before', a.project); return s; },
    siFiles: async () => ({ pack: (_: string, to: string, _s: unknown, token?: string, over?: string | null) => write(to, 'pack', over, token), cancelPack: async (t: string) => { stopped.add(t); }, unpack: async (x: string) => { await drive('unpack', x); return { of: x }; }, discard: async () => { calls.push('discard'); } }),
    renderTabs() {}, updateTitle() {}, noteSiSource: async () => true, tellSiShared: async () => [], rememberFile() {}, siLinked: new Map(), siLinkedCopies: new Map(), dropLinkedCopy() {}, siChanged() {}, siTabOf: () => tab,
    followSiSaveAs: () => ({ followed: 0, refused: 0 }), keeper: { unlockFor: () => drive('unlock'), lockFor: () => drive('lock') }, sharesSi: () => !!o.live, showSiShared() {}, siDevice: () => 'dev',
    saveFileDialog: async () => ({ ref: { kind: 'path', path: it.target } }), siThere: async (x: string) => stampAt(x), siTarget: async (x: string) => x,
    load: async (what: string) => ({
      './si/packed': { SI_FILE_EXT: 'chemsi', asSiFile: (f: string) => f, isPackTaken, packSkips }, './si/folder': { DiskFolder: class {} }, './si/snapshot-docx': { setSnapshotFolder() {} }, './si/merge/history': { isHistory: () => true },
      './ui/si-share': {
        shareSaved: async (path: string) => { await drive('share', path); return liveOf(path); }, hasChangesBeside: async (path: string) => it.beside.has(path),
        saveSharedTo: async (l: ReturnType<typeof liveOf>, path: string, _c: unknown, _plain: boolean, over: string | null) => l.inTurn(async () => { if (stampAt(path) !== over) return false; await write(path, 'save shared to', undefined, undefined, await l.read()); return true; }),
        savePlainTo: async (_w: unknown, _f: unknown, path: string, _c: unknown, pack: (root: string, to: string, skip: string[], over: string | null) => Promise<void>, over: string | null) => { await drive('stamp of', path); if (stampAt(path) !== over) return false; calls.push('plain'); await pack('/w/p', path, [], over); return true; },
      },
    })[what],
  };
  const fns = new Function(...Object.keys(deps), `${js}; return { ${parts.join(', ')} };`)(...Object.values(deps)) as {
    saveSiFile(t: unknown, how: 'saved' | 'autosaved', fresh?: boolean, to?: string, there?: string | null): Promise<boolean>;
    saveSiFileAs(t: unknown): Promise<boolean>; saveSiWithoutHistory(p: unknown): Promise<void>; reloadSiFile(p: unknown): Promise<void>; bringSiShared(t: unknown, p: unknown, st: unknown, live: unknown): Promise<void>;
  };
  return { ...fns, siMode, p, st, tab, ws, disk, said, asked, calls, twice, leaks, it, stopped, get rolledBack() { return rolled.n; } };
}

/** Let everything that can go on do so, without any time passing. */
export const settle = async (): Promise<void> => { for (let i = 0; i < 60; i++) await vi.advanceTimersByTimeAsync(0); };
