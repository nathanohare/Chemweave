// Saving and closing a shared SI project (coordinators #2535): Don't Save while others' changes come in, a copy's
// destination, hidden files, and a project just saved that is shared again. The project is the one of the merge tests.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import { besideContent, foldersWith, type Files } from '../src/si/merge/items';
import { Session } from '../src/si/share/session';
import { C, C2, enc } from './si-merge-helpers';
import { Cloud, Computer, settle } from './si-share-cloud';
import { two } from './si-share-program';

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
    for (const [from, now] of [[old, to[0]], [old, to[1]], [to[0], old]]) expect(beside(from, now)).toEqual({ to: `${now}/.raw`, isGone: false });
    expect(besideContent(['sections/s-1_Data/section.json'], foldersWith([`${old}/compound.json`]))(`${old}/.raw`).isGone).toBe(true);
  });
  it('asks for the hidden files it was opened with a few at a time, and not one after the other', async () => {
    const { a } = await two(), s = a.live.session as unknown as { rest: Files; opened: Set<string>; copy: { hasFile(p: string): Promise<boolean> } };
    for (let i = 0; i < 200; i++) { s.rest.set(`.raw/${i}`, enc('x')); s.opened.add(`.raw/${i}`); }
    let now = 0, most = 0;
    s.copy.hasFile = async () => { most = Math.max(most, ++now); await new Promise((r) => { setTimeout(r, 1); }); now--; return true; };
    expect(await a.live.saveTo(new Computer(new Cloud(), 'LAPTOP'), true)).toBe(true);
    expect([most > 8, most <= 64]).toEqual([true, true]);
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
    const main = readFileSync('src/main.ts', 'utf8'), at = main.indexOf('async function siSettled('), js = ts.transpileModule(main.slice(at, main.indexOf('\n}\n', at) + 3), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const settled = new Function(`${js}; return siSettled;`)() as (st: { saving: Promise<boolean> | null; sharing?: boolean }) => Promise<void>;
    const st = { saving: null, sharing: true }, order: string[] = [];
    setTimeout(() => { order.push('shared'); st.sharing = false; }, 150);
    await settled(st); order.push('closed');
    expect(order).toEqual(['shared', 'closed']);
    for (const name of ['closeSiProject', 'saveSiWithoutHistory', 'reloadSiFile', 'saveSiFileAs']) { const from = main.indexOf(`async function ${name}(`); expect(main.slice(from, main.indexOf('\n}\n', from)), name).toContain('await siSettled(st)'); }
  });
});
