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
    expect(strFromU8(folder.files.get('readme.txt')!)).toBe('read me');
    expect(strFromU8(folder.files.get('extra/data.csv')!)).toBe('a,b');
    // (the project's own file of that name stays as it is; the one beside it is told apart)
    expect(strFromU8(folder.files.get('notes.md')!)).toBe('inside');
    expect(strFromU8(folder.files.get('_notes.md')!)).toBe('beside');
    // (and the person is told where each went)
    expect(folder.renamed).toContain('readme.txt → My SI/readme.txt');
    expect(folder.renamed).toContain('notes.md → My SI/_notes.md');
    // (so a save gives back everything the file held)
    const again = unpackToMemory(packMemory(folder), 'My SI.chemsi');
    expect([...again.files.keys()].sort()).toEqual(['_notes.md', 'extra/data.csv', 'notes.md', 'project.json', 'readme.txt']);
  });

  it('is kept in step with the desktop app, which moves them as it unpacks the file', () => {
    const rust = readFileSync(join(__dirname, '..', 'src-tauri/src/si_file.rs'), 'utf8');
    expect(rust).toContain('fn beside_project(into: &Path, project: &Path)');
    expect(rust).toContain('for moved in beside_project(into, &project)?');
  });
});

describe('Reload Project while the project file is read', () => {
  it('asks about changes made meanwhile instead of discarding them with the rest', async () => {
    const file = fn('async function reloadSiFile(');
    // (what was committed when the question was asked, looked at again after the read)
    expect(file).toContain('const made = st.counter.changes;');
    expect(file).toContain('if (st.counter.changes !== made && !(await dropChangesSince(baseName(file)))) { st.autoPaused = paused; await files.discard(w).catch(() => {}); return; }');
    // (the live project, whose file is only looked for)
    expect(file).toContain('if (st.counter.changes !== made && !(await dropChangesSince(baseName(file)))) { st.autoPaused = paused; return; }');
    // (and the browser, which reads the bytes)
    expect(fn('async function reloadSiWeb(')).toContain('if (st.counter.changes !== made && !(await dropChangesSince(st.name))) return;');
    // (the question itself: Reload goes on, anything else keeps the changes)
    let asked = '';
    const ask = run<(n: string) => Promise<boolean>>('dropChangesSince', fn('async function dropChangesSince('), {
      askChoice: async (_t: string, text: string) => { asked = text; return 'cancel'; },
    });
    expect(await ask('Example.chemsi')).toBe(false);
    expect(asked).toContain('Example.chemsi was changed while it was read.');
    const yes = run<(n: string) => Promise<boolean>>('dropChangesSince', fn('async function dropChangesSince('), { askChoice: async () => 'reload' });
    expect(await yes('Example.chemsi')).toBe(true);
  });
});

describe('a change that reaches the project file while a save packs it', () => {
  it('is not written over, in the desktop app or in the browser', () => {
    // (the desktop app tells the save which version of the file it may replace: si_file.rs put_packed)
    const save = fn('async function saveSiFile(');
    expect(save).toContain("const onlyOver = over !== undefined || fresh || to ? over : await siCall<string | null>('si_share_stamp', { project: packed.asSiFile(file) })");
    expect(save).toContain('await (await siFiles()).pack(st.working.root, file, skip, token, onlyOver);');
    // (the browser looks at the file again itself, between packing it and writing it)
    const web = fn('async function saveSiWeb(');
    expect(web).toContain('let checked: FileStamp | null | undefined;');
    expect(web).toContain("const since = checked !== undefined && ref.kind === 'handle' ? (await readWebStamp(ref.handle)).now : checked;");
    expect(web).toContain('if (checked !== undefined && !sameStamp(checked, since ?? null)) {');
    expect(web).toContain('was changed somewhere else while it was being saved, so nothing was saved over it.');
    // (and what was changed here is kept: the save stops before it writes)
    const at = web.indexOf('!sameStamp(checked, since ?? null)');
    expect(web.slice(at, web.indexOf('await writeFile(', at))).toContain('return false;');
  });
});

describe('a value still being typed in an SI project', () => {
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
    const at = main.indexOf("window.addEventListener('beforeunload', (e) => {\n    // (a structure being drawn");
    expect(at).toBeGreaterThan(-1);
    const listener = main.slice(at, main.indexOf('\n  });\n', at));
    // (the library's own listener asks for what it has not written: that page may be staying too)
    expect(listener).toContain('const asking = ws.anyDirty || siWebDirty() || library.busy || (!isTauri() && library.unwritten);');
    expect(listener).toContain('if (asking) e.preventDefault();');
    expect(listener).toContain('else void keeper.end();');
    // (nothing else ends the keeper there: once it has ended it never starts again)
    expect(listener.split('keeper.end()').length).toBe(2);
  });
});
