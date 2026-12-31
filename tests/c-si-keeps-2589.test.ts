// @vitest-environment jsdom
//
// The mediums of the sweep of the main program and the desktop (coordinators #2589) that are about
// what an SI project keeps: what its file holds, what a reload and a save do with changes made
// while they read or write, and what the browser asks before the page goes. src/main.ts is too
// large to run in a test, so what it does is read from the file itself, as the other guards on it
// are; what the fixes put in modules of their own is run.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import { zipSync, type Zippable } from 'fflate';
import { strToU8, strFromU8 } from 'fflate';
import { unpackToMemory, packMemory } from '../src/si/unpack-memory';
import { renamedNote } from '../src/si/packed';
import { SiMode } from '../src/ui/si-mode';

const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
/** The body of a function of main.ts, up to the line that closes it. */
const fn = (head: string): string => { const i = main.indexOf(head); expect(i, head).toBeGreaterThan(-1); return main.slice(i, main.indexOf('\n}\n', i)); };
/** A function of main.ts, run with the app round it stood in for. */
const run = <T>(name: string, code: string, deps: Record<string, unknown>): T =>
  new Function(...Object.keys(deps), `${ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText}; return ${name};`)(...Object.values(deps)) as T;

describe('a project file that holds other files beside the project’s own folder', () => {
  it('keeps them: they are moved into the project, and saving it writes them back', () => {
    const z: Zippable = {
      'My SI/project.json': strToU8('{"title":"Example Lab"}'),
      'My SI/notes.md': strToU8('inside'),
      'readme.txt': strToU8('read me'),
      'extra/data.csv': strToU8('a,b'),
      'notes.md': strToU8('beside'),
    };
    const folder = unpackToMemory(zipSync(z), 'My SI.chemsi');
    expect(folder.renamed).toBeTruthy();
    expect(strFromU8(folder.files.get('readme.txt')!)).toBe('read me');
    expect(strFromU8(folder.files.get('extra/data.csv')!)).toBe('a,b');
    // (the project's own file of that name stays as it is; the one beside it is told apart)
    expect(strFromU8(folder.files.get('notes.md')!)).toBe('inside');
    expect(strFromU8(folder.files.get('_notes.md')!)).toBe('beside');
    // (and the person is told where each went)
    expect(folder.renamed).toContain('readme.txt\u0000My SI/readme.txt');
    expect(folder.renamed).toContain('notes.md\u0000My SI/_notes.md');
    // (so a save gives back everything the file held)
    const again = unpackToMemory(packMemory(folder), 'My SI.chemsi');
    expect([...again.files.keys()].sort()).toEqual(['_notes.md', 'extra/data.csv', 'notes.md', 'project.json', 'readme.txt']);
  });

  it('moves a whole folder of its own, and leaves the app’s own files and a zip program’s where they are', () => {
    const z: Zippable = {
      'My SI/project.json': strToU8('{}'),
      'My SI/sections/s-1/text.md': strToU8('the project’s own'),
      // (a folder beside it of a name the project uses: moved whole, not merged into the project's)
      'sections/s-1/text.md': strToU8('beside'),
      // (and one of a name the save leaves out, which would be dropped at the next save)
      'build/left.txt': strToU8('beside'),
      // (what a zip made in the Finder or by Windows puts beside the folder, and the app's own lock)
      '__MACOSX/My SI/._project.json': strToU8('finder'),
      '.DS_Store': strToU8('finder'),
      'Thumbs.db': strToU8('windows'),
      '.lock': strToU8('someone'),
    };
    const folder = unpackToMemory(zipSync(z), 'My SI.chemsi');
    expect(strFromU8(folder.files.get('sections/s-1/text.md')!)).toBe('the project’s own');
    expect(strFromU8(folder.files.get('_sections/s-1/text.md')!)).toBe('beside');
    expect(strFromU8(folder.files.get('_build/left.txt')!)).toBe('beside');
    expect([...folder.files.keys()].some((k) => /MACOSX|DS_Store|Thumbs|^\.lock$/.test(k))).toBe(false);
    expect(folder.renamed.filter((n) => /MACOSX|DS_Store|Thumbs|lock/.test(n))).toEqual([]);
    // (one note for each whole entry moved, not one for each file in it)
    expect(folder.renamed).toContain('sections\u0000My SI/_sections');
    expect(folder.renamed).toContain('build\u0000My SI/_build');
  });

  it('is said in the note as a move, not as a name shared with something else', () => {
    expect(renamedNote(['readme.txt → My SI/readme.txt'])).toBe('A file or folder in the project file sat beside the project\'s folder rather than in it, so it was moved into the project: readme.txt → My SI/readme.txt. Saving the project keeps it there.');
    // (and a name that really was shared still says so, with the move after it)
    const both = renamedNote(['sections/AUX.cdxml → sections/_AUX.cdxml', 'readme.txt → My SI/readme.txt']);
    expect(both).toContain('so it was renamed: sections/AUX.cdxml → sections/_AUX.cdxml');
    expect(both).toContain('sat beside the project\'s folder');
  });

  it('is kept in step with the desktop app, which moves them as it unpacks the file', () => {
    const rust = readFileSync(join(__dirname, '..', 'src-tauri/src/si_file.rs'), 'utf8');
    expect(rust).toContain('fn beside_project(into: &Path, project: &Path)');
    expect(rust).toContain('let (moved_in, left_beside) = beside_project(into, &project)?;');
  });
});

describe('Reload Project while the project file is read', () => {
  it('asks about changes made meanwhile instead of discarding them with the rest', async () => {
    const file = fn('async function reloadSiFile(');
    // (what was committed when the question was asked, looked at again after the read)
    expect(file).toContain('const made = st.counter.changes;');
    // (taken before the file is settled and read, so nothing committed in between is dropped unasked)
    expect(file.slice(file.indexOf('const made = st.counter.changes;'), file.indexOf('await files.unpack(file)'))).toContain('await settle();');
    // (and what is being typed goes into the project before they are counted, in the helper that
    // settles the saves and asks about anything committed while it waited)
    const settled = fn('async function reloadSettled(');
    expect(settled).toContain('await siMode?.saved(p).catch(() => {});');
    expect(settled).toContain('if (!(await dropChangesSince(name))) return null;');
    expect(file).toContain('if ((await reloadSettled(st, p, made, baseName(file), settle, isLeft)) === null) { st.autoPaused = paused; await files.discard(w).catch(() => {}); return; }');
    // (the live project, whose file is only looked for)
    expect(file).toContain('if ((await reloadSettled(st, p, made, baseName(file), settle, isLeft)) === null) { st.autoPaused = paused; return; }');
    // (and the browser, which reads the bytes)
    expect(fn('async function reloadSiWeb(')).toContain('if ((await reloadSettled(st, p, made, st.name, () => siSavesDone(st), () => st.ref !== ref)) === null) return;');
    // (the question itself: Reload goes on, anything else keeps the changes)
    let asked = '';
    const ask = run<(n: string) => Promise<boolean>>('dropChangesSince', fn('async function dropChangesSince('), {
      askChoice: async (_t: string, text: string) => { asked = text; return 'cancel'; },
    });
    expect(await ask('Example.chemsi')).toBe(false);
    expect(asked).toContain('You changed this project while Example.chemsi was being reloaded.');
    const yes = run<(n: string) => Promise<boolean>>('dropChangesSince', fn('async function dropChangesSince('), { askChoice: async () => 'reload' });
    expect(await yes('Example.chemsi')).toBe(true);
  });
});

describe('a change that reaches the project file while a save packs it', () => {
  it('is not written over, in the desktop app or in the browser', () => {
    // (the desktop app tells the save which version of the file it may replace: si_file.rs put_packed)
    const save = fn('function siPackWay(');
    expect(save).toContain("onlyOver = await drive(siCall<string | null>('si_share_stamp', { project: packed.asSiFile(file) })).catch(() => { stampFailed = true; return undefined; });");
    // (null, which says nothing was there, is passed as it is: a file that comes meanwhile is not replaced)
    expect(save).not.toContain("si_share_stamp', { project: packed.asSiFile(file) }).then((x) => x ?? undefined)");
    // (and a save stopped because the file changed meanwhile stops AutoSave rather than opening a window)
    expect(save).toContain('if (how === \'autosaved\') { if (!st.autoPaused) flash(`${taken} AutoSave stopped for it;');
    expect(save).toContain("await siPackAs(st, await siFiles(), st.working.root, file, skip, onlyOver, how === 'autosaved');");
    expect(fn('async function siPackAs(')).toContain('await files.pack(root, file, skip, token, over);');
    // (the browser looks at the file again itself, between packing it and writing it)
    const web = fn('async function saveSiWeb(');
    expect(web).toContain('let checked: FileStamp | null | undefined;');
    expect(web).toContain("const look = (checked || wasMissing) && ref.kind === 'handle' ? await webStampSoon(ref.handle) : null, since = look?.now ?? null;");
    expect(web).toContain("if ((checked || wasMissing) && ref.kind === 'handle' && !same) {");
    expect(web).toContain('was changed somewhere else while it was being saved, so nothing was saved over it.');
    // (and what was changed here is kept: the save stops before it writes)
    const at = web.indexOf("ref.kind === 'handle' && !same");
    expect(web.slice(at, web.indexOf('await writeFile(', at))).toContain('return false;');
  });
});

describe('a value still being typed in an SI project', () => {
  it('is known about while it is written, before the project counts it as a change', async () => {
    document.body.innerHTML = '<div id="work"></div>';
    const host = new Proxy({ flash: () => {}, siStyle: () => ({}), openDocuments: () => [], drawingFiles: () => null }, { get: (t: Record<string, unknown>, k: string) => (k in t ? t[k] : () => undefined) });
    const mode = new SiMode(host as never);
    expect(mode.typingLeft()).toBe(false);
    // (typed in the page: known about at once, before anything is written)
    const box = document.createElement('input');
    (mode as unknown as { pane: HTMLElement }).pane.append(box);
    box.dispatchEvent(new Event('input', { bubbles: true }));
    expect(mode.typingLeft()).toBe(true);
    // (and while the writing of it is on its way, though the typing itself is over)
    const done = mode.commitAll();
    expect(mode.typingLeft()).toBe(true);
    await done;
    expect(mode.typingLeft()).toBe(false);
  });


  it('goes into the project when the page is finished with, so the browser asks about it', () => {
    let committed = 0;
    const finishTab = run<() => void>('finishTab', fn('function finishTab('), {
      editor: { finishUnfinished() {}, closeCaption() {} },
      document: { activeElement: null },
      flushChartPaneNow: () => {},
      cellEdit: null, place: null, doc: { canUndo: () => false },
      finishCellStructure: () => {}, finishTyping: () => {},
      ws: { active: { mode: 'si' } },
      sheetMode: undefined,
      siMode: { commitAll: async () => { committed += 1; } },
    });
    finishTab();
    expect(committed).toBe(1);
  });
});

describe('the browser asking before the page goes', () => {
  it('keeps AutoSave and the recovery copies for a page that may be staying', () => {
    const at = main.indexOf("window.addEventListener('beforeunload', (e) => {\n    // (a value typed in an SI project");
    expect(at).toBeGreaterThan(-1);
    const listener = main.slice(at, main.indexOf('\n  });\n', at));
    // (the library's own listener asks for what it has not written: that page may be staying too)
    expect(listener).toContain('const asking = ws.anyDirty || ws.typingWaits || siWebDirty() || typedSi || library.busy || library.unwritten;');
    // (a value being typed in an SI project is looked at before finishTab starts writing it)
    expect(listener.indexOf('const typedSi = !!siMode?.typingLeft();')).toBeLessThan(listener.indexOf('finishTab();'));
    expect(listener).toContain('if (asking) e.preventDefault();');
    expect(listener).toContain('else void keeper.end();');
    // (nothing else ends the keeper there: once it has ended it never starts again)
    expect(listener.split('keeper.end()').length).toBe(2);
  });
});
