// @vitest-environment jsdom
// Saving and closing a shared SI project (coordinators #2535): Don't Save while others' changes come in, a copy's
// destination, hidden files, and a project just saved that is shared again. The project is the one of the merge tests.
import { Saves } from '../src/keep/saves';
import { siEnv } from './si-saves-helpers';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import { besideContent, foldersWith, type Files } from '../src/si/merge/items';
import { WHOLE_EVERY } from '../src/si/share/live';
import { Session } from '../src/si/share/session';
import { C, C2, enc } from './si-merge-helpers';
import { Cloud, Computer, settle } from './si-share-cloud';
import { two } from './si-share-program';
import * as closing from '../src/si/closing';
import { ANSWER_MS, inTime } from '../src/keep/store';

describe('A shared SI project', () => {
  it('has nothing of this save among the others’ changes when Don’t Save is chosen as theirs come in', async () => {
    const { a, b, cloud } = await two();
    const mine = (): string[] => [...a.pc.here].filter(([p, x]) => p.endsWith('.chemchanges') && p.includes(a.live.session.ownFile) && x.value).map(([p]) => p);
    await b.set(C2, '83'); await b.live.sync(); settle(cloud);
    await a.set(C, '71');
    let isOver = false; const list = a.pc.changeFiles.bind(a.pc);
    a.pc.changeFiles = async () => { isOver = true; return list(); };
    // (what came in from the other is still given, to be told)
    const got = await a.live.session.keep(() => isOver);
    expect([got?.isOff, got?.brought.length, mine()]).toEqual([true, 1, []]);
    a.pc.changeFiles = list; isOver = false;
    expect(await a.live.session.keep(() => isOver)).not.toBeNull();
    expect(mine()).toHaveLength(1);
  });
  it('is copied with a hidden file that came with someone else’s save', async () => {
    const { a, b, cloud } = await two(), other = new Computer(new Cloud(), 'LAPTOP');
    await b.set(C2, '83'); await b.live.save();
    b.pc.put('P.chemsi', new Map([...(b.pc.here.get('P.chemsi')!.value as Files), ['.theirs', enc('x')]])); settle(cloud);
    await a.live.sync();
    expect(a.disk.files.has('.theirs')).toBe(false);
    expect(await a.live.saveTo(other)).toBe(true);
    expect((await other.project())!.files.has('.theirs')).toBe(true);
    // (one of a compound that is not here any more is left out; so is one that was deleted here, also after a crash)
    const dir = [...a.disk.files.keys()].find((p) => p.includes('/') && !p.startsWith('.'))!.split('/')[0], s = a.live.session as unknown as { rest: Files; restFolders: Set<string>; opened: Set<string>; copy: ConstructorParameters<typeof Session>[1]; me: ConstructorParameters<typeof Session>[2] };
    s.restFolders.add('3a (gone)'); s.rest.set('3a (gone)/.raw', enc('x')); s.rest.set(`${dir}/.raw`, enc('x'));
    for (const isPlain of [true, false]) {
      expect(await a.live.saveTo(other, isPlain)).toBe(true);
      const { files } = (await other.project())!;
      expect(['.theirs', `${dir}/.raw`, '3a (gone)/.raw'].map((p) => files.has(p))).toEqual([true, true, false]);
    }
    const back = (await Session.resume(a.pc, s.copy, s.me, { who: a.live.who, history: a.live.session.historyFiles() })).session;
    expect(await back.saveTo(other, true)).toBe(true);
    expect((await other.project())!.files.has('.theirs')).toBe(false);
  });
  it('is copied with others’ hidden files where their folders are now', async () => {
    const { a, b, cloud } = await two(), other = new Computer(new Cloud(), 'LAPTOP');
    const at = (id: string): string => [...a.disk.files.keys()].find((p) => p.includes(`/${id}_`))!.split('/').slice(0, 4).join('/'), one = at(C), gone = at(C2);
    await b.set(C2, '83'); await b.live.save();
    const added = ['instrument/.meta', `${one}/.raw`, `${one}/nmr/.raw`, `${gone}/.raw`, `${gone}/nmr/.raw`];
    b.pc.put('P.chemsi', new Map([...(b.pc.here.get('P.chemsi')!.value as Files), ...added.map((p): [string, Uint8Array] => [p, enc('x')])])); settle(cloud);
    await a.live.sync();
    const move = (from: string, to: string | null): void => { for (const [p, x] of [...a.disk.files]) if (p.startsWith(`${from}/`)) { a.disk.files.delete(p); if (to) a.disk.files.set(to + p.slice(from.length), x); } };
    const name = one.split('/').pop()!;
    // (one compound in the Trash, one deleted for good)
    move(one, `trash/compounds/${name}`); move(gone, null);
    // (also once the project was saved without them, and by the other one too)
    for (const isPlain of [true, false, null, true, false]) {
      if (isPlain === null) { await a.live.save(); settle(cloud); b.pc.put('P.chemsi', new Map(b.pc.here.get('P.chemsi')!.value as Files)); settle(cloud); await a.live.sync(); continue; }
      expect(await a.live.saveTo(other, isPlain)).toBe(true);
      expect([...(await other.project())!.files.keys()].filter((p) => /\.(?:raw|meta)$/.test(p)).sort(), String(isPlain)).toEqual(['instrument/.meta', `trash/compounds/${name}/.raw`, `trash/compounds/${name}/nmr/.raw`]);
    }
  });
  it('has the hidden files of a section’s last compound, wherever that is now', () => {
    const old = 'sections/s-1_Data/compounds/c-1_One', to = ['trash/20260101-t-1/c-1_One', 'sections/s-2_More/compounds/c-1_One'];
    const beside = (from: string, now: string): unknown => besideContent([`${now}/compound.json`, 'sections/s-1_Data/section.json'], foldersWith([`${from}/compound.json`, `${from}/nmr/a.txt`, 'sections/s-1_Data/section.json']))(`${from}/.raw`);
    for (const [from, now] of [[old, to[0]], [old, to[1]], [to[0], old]]) expect(beside(from, now)).toEqual({ to: `${now}/.raw`, isGone: false, isOrphan: false });
    expect(besideContent(['sections/s-1_Data/section.json'], foldersWith([`${old}/compound.json`]))(`${old}/.raw`).isGone).toBe(true);
  });
  it('is copied without the hidden files of a compound deleted for good before the project was opened again', async () => {
    const { a } = await two(), other = new Computer(new Cloud(), 'LAPTOP'), s = a.live.session as unknown as { rest: Files; opened: Set<string>; copy: { hasFile?(p: string): Promise<boolean> } };
    const one = [...a.disk.files.keys()].find((p) => p.includes(`/${C}_`))!.split('/').slice(0, 4).join('/'), gone = one.replace(/[^/]+$/, 'c-0badc0de_Gone');
    // (each is in the project file and was unpacked with it)
    for (const p of [`${one}/.raw`, `${gone}/.raw`, `${gone}/nmr/.raw`, 'instrument/.meta']) { s.rest.set(p, enc('x')); s.opened.add(p); }
    s.copy.hasFile = async () => true;
    for (const isPlain of [true, false]) {
      expect(await a.live.saveTo(other, isPlain)).toBe(true);
      expect([...(await other.project())!.files.keys()].filter((p) => /\.(?:raw|meta)$/.test(p)).sort()).toEqual(['instrument/.meta', `${one}/.raw`]);
    }
    // (a folder of the person's own with a name like a compound's or section's, and what is left of one in the Trash, are not such a compound's)
    for (const at of ['data/c-13', 's-trans', `${one}/nmr/c-13`, 'trash/20260101-t-1/c-0badc0de_Gone', 'sections/notes/c-13']) expect(besideContent([`${one}/compound.json`], new Set())(`${at}/.raw`), at).toEqual({ to: `${at}/.raw`, isGone: false, isOrphan: false });
    // (nor does a folder within one that is gone bring it back)
    expect(besideContent([`${one}/compound.json`], new Set())(`${gone}/nmr/c-13/.raw`)).toMatchObject({ isGone: true, isOrphan: true });
    // (one another person saved, never unpacked here)
    s.rest.set('data/c-13/.raw', enc('x'));
    expect(await a.live.saveTo(other, true)).toBe(true);
    expect((await other.project())!.files.has('data/c-13/.raw')).toBe(true);
  });
  it('asks for the hidden files it was opened with a few at a time, and not one after the other', async () => {
    const { a } = await two(), s = a.live.session as unknown as { rest: Files; opened: Set<string>; copy: { hasFile(p: string): Promise<boolean> } };
    for (let i = 0; i < 200; i++) { s.rest.set(`.raw/${i}`, enc('x')); s.opened.add(`.raw/${i}`); }
    let now = 0, most = 0;
    s.copy.hasFile = async () => { most = Math.max(most, ++now); await new Promise((r) => { setTimeout(r, 1); }); now--; return true; };
    expect(await a.live.saveTo(new Computer(new Cloud(), 'LAPTOP'), true)).toBe(true);
    expect([most > 8, most <= 64]).toEqual([true, true]);
  });
  it('reads no other version of its file once Don’t Save is chosen while the project file is read', async () => {
    const { a, b, cloud } = await two();
    await b.set(C2, '83'); await b.live.save(); settle(cloud);
    await a.live.sync(); await a.set(C, '71');
    let isOver = false, looks = 0;
    const read = a.pc.project.bind(a.pc), copies = a.pc.copies.bind(a.pc), stamp = a.pc.stamp.bind(a.pc);
    a.pc.copies = async () => { looks++; return copies(); };
    // (the project file is written by someone else once the changes are in, so it is read again)
    let n = 0; a.pc.stamp = async () => { const s = await stamp(); return ++n > 1 ? `${String(s)}+` : s; };
    a.pc.project = async () => { const got = await read(); if (n > 1) isOver = true; return got; };
    await a.live.save(() => isOver);
    expect([isOver, looks]).toEqual([true, 0]);
  });
  it('takes nothing of the others’ into the project once Don’t Save is chosen while the project file is read', async () => {
    const { a, b, cloud } = await two();
    await b.set(C2, '83'); await b.live.save(); settle(cloud);
    let isOver = false, applied = 0;
    const read = a.pc.project.bind(a.pc), copy = (a.live.session as unknown as { copy: { apply(...x: unknown[]): Promise<unknown> } }).copy, apply = copy.apply.bind(copy);
    copy.apply = async (...x: unknown[]) => { applied++; return apply(...x); };
    a.pc.project = async () => { const got = await read(); isOver = true; return got; };
    await a.live.save(() => isOver);
    expect([isOver, applied]).toEqual([true, 0]);
    // (and the next look reads that file again)
    a.pc.project = read;
    await a.live.sync();
    expect(applied).toBe(1);
  });
  it('is saved whole at the next AutoSave after Don’t Save stopped one and the project stayed open', async () => {
    const { a, b, cloud } = await two();
    await a.set(C, '71'); await a.live.sync(); a.ms += WHOLE_EVERY;
    await b.set(C2, '83'); await b.live.sync(); settle(cloud);
    // (stopped as what someone else changed came in, which is still given)
    let isOver = false; const list = a.pc.changeFiles.bind(a.pc);
    a.pc.changeFiles = async () => { isOver = true; return list(); };
    expect((await a.live.sync(() => isOver))?.isOff).toBe(true);
    a.pc.changeFiles = list; isOver = false;
    expect(a.live.isDue).toBe(true);
  });
  it('is not copied over a file that came to its place after it was chosen', async () => {
    const { a } = await two(), other = new Computer(new Cloud(), 'LAPTOP');
    other.put('P.chemsi', new Map([['project.json', enc('{}')]]));
    for (const isPlain of [true, false]) expect(await a.live.saveTo(other, isPlain, null)).toBe(false);
    expect(await a.live.saveTo(other, true, await other.stamp())).toBe(true);
  });
  it('knows its own change again where one that is not known stands before it', async () => {
    const { a, b, cloud } = await two();
    // (each typed before the other's was there)
    await a.set(C, '71'); await b.set(C2, '83'); await b.live.save(); settle(cloud);
    expect((await a.live.save()).saved).toBe(true);
    const { entries } = a.live.session.state, own = entries.filter((e) => e.who === a.live.who), known = new Set(own.map((e) => e.id));
    expect([entries.length > own.length, entries.at(-1)!.who]).toEqual([true, a.live.who]);
    const { copy, me } = a.live.session as unknown as { copy: ConstructorParameters<typeof Session>[1]; me: ConstructorParameters<typeof Session>[2] };
    const again = (await Session.open(a.pc, copy, me, { who: a.live.who.replace(/.$/, (x) => (x === '0' ? '1' : '0')), isTyped: true, known }))!.session;
    expect(again.state.entries.filter((e) => e.changes.some((c) => c.key.startsWith(`${C}:`))).map((e) => e.who)).toEqual([a.live.who]);
  });
  it('is not closed, nor copied without its history, before it is shared again', async () => {
    // (sharing it is part of the save that made its file: what waits for that save waits for it)
    let share = (): void => {}; const order: string[] = [], held = new Promise<void>((r) => { share = r; });
    const e = siEnv({ live: true, drive: async (name) => { if (name === 'share') await held; } });
    void e.saveSiFileAs(e.tab);
    await vi.waitFor(() => { expect(e.calls).toContain('share'); });
    void e.ws.saves.over(e.tab).then(() => { order.push('closed'); });
    order.push('shared'); share();
    await vi.waitFor(() => { expect(order).toEqual(['shared', 'closed']); });
    const main = readFileSync('src/main.ts', 'utf8');
    for (const [name, wait] of [['closeSiProject', 'await ws.saves.over(tab)'], ['saveSiWithoutHistory', 'await ws.saves.finish(ANSWER_MS, tab)'], ['reloadSiFile', 'await settle()']]) { const from = main.indexOf(`async function ${name}(`); expect(main.slice(from, main.indexOf('\n}\n', from)), name).toContain(wait); }
  });
});

describe('File ▸ Save As of an SI project', () => {
  const main = readFileSync('src/main.ts', 'utf8');
  const cut = (name: string): string => { const at = main.indexOf(`async function ${name}(`); return main.slice(at, main.indexOf('\n}\n', at) + 3); };
  /** The commands as they are in main.ts, with the disk and the questions made here. `stamp`: of what is at the new place now. */
  const command = (o: { file?: string | null; live?: object; stamp: () => string | null; onAsk?: () => void; onTarget?: () => void; whileWaiting?: (p: { file: string | null }, tabs: unknown[]) => void }) => {
    const out: { packs?: () => Promise<void> } = {};
    const said: string[] = [], saved: unknown[][] = [], packed: unknown[][] = [], p = { file: o.file ?? null, key: 'k', dropOpenWarning: () => {}, folder: { entries: async () => [{ name: 'x' }] } }, tab = { si: p, name: 'Example.chemsi' }, tabs: unknown[] = [tab];
    const st: Record<string, unknown> = { live: o.live, counter: { entries: async () => [], dirty: false }, working: { root: '/w' } };
    const wait = async (): Promise<void> => { o.whileWaiting?.(p, tabs); };
    const deps: Record<string, unknown> = {
      siTabOf: () => tab, siFileStates: new Map([[p, st]]), siWebStates: new Map(), CHEMSI: {}, flash: (t: string) => said.push(t), showError: async (t: string) => { said.push(t); }, siNoSaveWhy: () => '',
      siMode: null, rememberFile: () => {}, baseName: (x: string) => x.split('/').pop(), dirOfPath: () => '/d', samePath: (x: string, y: string) => x === y, siTarget: async (x: string) => { o.onTarget?.(); return x; }, ...closing, inTime, ANSWER_MS, SHARE_MS: 300_000,
      siCall: async (c: string) => (c === 'si_share_stamp' ? o.stamp() : null), sharesSi: () => false, keeper: { unlockFor: async () => {}, lockFor: () => {} }, siLinked: new Map(), siChanged: () => {}, noteSiSource: async () => {}, renderTabs: () => {}, updateTitle: () => {}, ws: { noteChange: () => {}, tabs, saves: { finish: wait, save: async (x: { owner: object; prepare: (n: object) => Promise<unknown> }) => { if (x.owner !== tab) return new Saves().save(x as never); await wait(); await x.prepare({}); return 'stopped'; } }, get active() { return tab; } },
      saveFileDialog: async () => ({ ref: { kind: 'path', path: '/d/Copy.chemsi' } }), siFiles: async () => ({ pack: async (...a: unknown[]) => { packed.push([a[0], a[1], a[4]]); if (out.packs) return out.packs(); throw new Error('taken'); } }), askChoice: async (title: string) => { if (title.endsWith('Elsewhere')) { o.onAsk?.(); return 'go'; } return 'save'; }, trimEndSep: (x: string) => x,
      saveSiFile: async (...a: unknown[]) => { saved.push(['alone', a[3], a[4]]); return false; },
      load: async (m: string) => (m.endsWith('merge/history') ? { isHistory: () => true } : { SI_FILE_EXT: 'chemsi', asSiFile: (x: string) => x, isPackTaken: (e: Error) => e.message === 'taken', packSkips: () => [], DiskFolder: class { entries = async (): Promise<unknown[]> => []; }, SiProject: { open: async () => ({ currentLock: async () => ({ user: 'jdoe', computer: 'LAPTOP' }) }) }, setSnapshotFolder: () => {}, hasChangesBeside: async () => false, savePlainTo: async (...a: unknown[]) => { saved.push(['plain', a[2]]); return true; } }),
    };
    const run = <T>(name: string): T => {
      const js = ts.transpileModule((main.match(/^const (?:siStampOf|siGone|noAnswerFrom|notRead|siTakenNote|siIsStopped|PACK_STOPPED) = .*$/gm) ?? []).join('\n') + '\n' + (cut('siThere') + cut('isLinkTo') + cut('siMayBePlain') + cut('siPackAs') + cut(name) + main.match(/^class SiTaken .*$/m)![0]).replaceAll('import(', 'load('), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
      return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
    };
    return Object.assign(out, { said, saved, packed, convert: () => run<(dir: string) => Promise<unknown>>('convertSiFolder')('/d/Old'), saveAs: () => run<(t: unknown) => Promise<boolean>>('saveSiFileAs')(tab), plain: () => run<(x: unknown) => Promise<void>>('saveSiWithoutHistory')(p) });
  };
  // (what it does with a save under way, a file that comes meanwhile, or a tab closed: tests/saves-si.test.ts)
  it('of a folder, does not write over a file that came to its place while a question stood open', async () => {
    let now: string | null = 'chosen'; const it = command({ stamp: () => now, onAsk: () => { now = 'later'; } });
    await it.convert();
    expect(it.packed).toEqual([['/d/Old', '/d/Copy.chemsi', 'chosen']]);
    expect(it.said).toEqual(['Copy.chemsi was changed by another program just now, so nothing was saved over it. Try again, or choose another name.']);
  });
  it('of a folder, stops waiting for a drive that never answers, and says when the file is there', async () => {
    vi.useFakeTimers();
    try {
      const it = command({ stamp: () => null }); let write = (): void => {};
      it.packs = () => new Promise<void>((r) => { write = r; });
      const got = it.convert();
      await vi.advanceTimersByTimeAsync(6 * 60_000);
      expect([await got, it.said.at(-1)]).toEqual([null, expect.stringContaining('still being written')]);
      write();
      await vi.advanceTimersByTimeAsync(0);
      expect(it.said.at(-1)).toContain('is saved as Copy.chemsi now');
    } finally { vi.useRealTimers(); }
  });
  it('knows what was there before it asks whether to replace it', async () => {
    let now = 'chosen'; const it = command({ stamp: () => now, onTarget: () => { now = 'later'; } });
    await it.saveAs(); await it.convert();
    expect([it.saved, it.packed]).toEqual([[['alone', '/d/Copy.chemsi', 'chosen']], [['/d/Old', '/d/Copy.chemsi', 'later']]]);
  });
  it('without its history does not write over the file that a Save As meanwhile made the project’s own', async () => {
    const it = command({ file: '/d/Example.chemsi', stamp: () => null, whileWaiting: (p) => { p.file = '/d/Copy.chemsi'; } });
    // (the first wait is before the name is asked for)
    let n = 0; const later = command({ file: '/d/Example.chemsi', stamp: () => null, whileWaiting: (p) => { if (++n > 1) p.file = '/d/Copy.chemsi'; } });
    for (const c of [it, later]) { await c.plain(); expect([c.saved, c.said.at(-1)]).toEqual([[], expect.stringContaining('is the project itself')]); }
  });
});
