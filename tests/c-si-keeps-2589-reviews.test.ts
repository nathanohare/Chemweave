// @vitest-environment jsdom
//
// What the outside review of the SI keeps batch (coordinators #2589) found, and what was done
// about it: telling a move from a rename in the notes of what an opened project file changed, the
// stamp a save is told it may write over, and the reload that waits for the saves around it.
// src/main.ts is too large to run whole, so the parts of it that have no module of their own are
// run from their own source, as the rest of this batch's tests run them.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import { zipSync, strToU8, type Zippable } from 'fflate';
import { renameNote, shownRename, splitRename } from '../src/si/ids';
import { renamedNote } from '../src/si/packed';
import { PROJECT_TOPS, unpackToMemory } from '../src/si/unpack-memory';
import { FLAGS_FILE } from '../src/si/flag-threads';
import { CUSTOM_TEXT_FILE } from '../src/si/custom-text';
import { PREVIEW_FORMAT_FILE } from '../src/si/preview-format';
import { SI_STYLES_FILE } from '../src/si/si-styles';
import { DICTIONARY_FILE } from '../src/si/dictionary';
import { AI_NOTES_FILE } from '../src/si/ai-guide';
import { HISTORY_DIR, HISTORY_FILE } from '../src/si/merge/items';
import { MANUSCRIPT_DIR } from '../src/si/ms-check';
import { PROJECT_FILE, REFERENCES_FILE, SECTIONS_DIR, TRASH_DIR } from '../src/si/project';
import { SNAPSHOT_FALLBACK, SNAPSHOT_TAIL } from '../src/si/snapshot-docx';

const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
/** The body of a function of main.ts, up to the line that closes it. */
const fn = (head: string): string => { const i = main.indexOf(head); expect(i, head).toBeGreaterThan(-1); return main.slice(i, main.indexOf('\n}\n', i)); };
/** A function of main.ts, run with the app round it stood in for. */
const run = <T>(name: string, code: string, deps: Record<string, unknown>): T =>
  new Function(...Object.keys(deps), `${ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText}; return ${name};`)(...Object.values(deps)) as T;

describe('the note of what an opened project file renamed or moved', () => {
  it('tells the two paths apart even where a name holds the arrow the note shows', () => {
    // (a file people really do name this way: "before → after.md")
    const note = renameNote('A → B/notes → old.md', 'My SI/A → B/notes → old.md');
    expect(splitRename(note)).toEqual(['A → B/notes → old.md', 'My SI/A → B/notes → old.md']);
    // (and it is shown with the arrow between them, as it always was)
    expect(shownRename(note)).toBe('A → B/notes → old.md → My SI/A → B/notes → old.md');
    // (a note from an older version, which has only the arrow, is still read)
    expect(splitRename('NUL/a.txt → _NUL/a.txt')).toEqual(['NUL/a.txt', '_NUL/a.txt']);
    expect(splitRename('no arrow')).toBeNull();
  });

  it('says a file moved in from beside the project as a move, not as a rename', () => {
    const z: Zippable = {
      'My SI/project.json': strToU8('{}'),
      // (a name with the arrow in it, moved into the project: its two paths are of different depths)
      'in → out.md': strToU8('beside'),
    };
    const folder = unpackToMemory(zipSync(z), 'My SI.chemsi');
    expect(folder.files.has('in → out.md')).toBe(true);
    expect(folder.renamed).toContain(renameNote('in → out.md', 'My SI/in → out.md'));
    // (and the note calls it moved, not renamed)
    const said = renamedNote(folder.renamed);
    expect(said).toContain("sat beside the project's folder rather than in it");
    expect(said).toContain('in → out.md → My SI/in → out.md');
    expect(said).not.toContain('was renamed');
  });

  it('says a renamed folder once in the browser too, as the desktop app says it', () => {
    const z: Zippable = {
      'project.json': strToU8('{}'),
      'build/undo.json': strToU8('{}'),
      // (a folder that only the case of its name tells from the app's own: renamed whole, and its
      // own file keeps its name, so nothing else in the note says what became of the folder)
      'Build/notes.txt': strToU8('mine'),
      'AUX/x.txt': strToU8('mine'),
    };
    const folder = unpackToMemory(zipSync(z), 'Example.chemsi');
    // (the file in it is named, so the folder is not said twice)
    expect(folder.renamed).toContain(renameNote('Build/notes.txt', '_Build/notes.txt'));
    expect(folder.renamed).not.toContain(renameNote('Build/', '_Build/'));
    expect(folder.files.has('_Build/notes.txt')).toBe(true);
    // (and every note splits in two, however the names are spelled)
    for (const n of folder.renamed) expect(splitRename(n)).not.toBeNull();
  });
});

describe('the version of its file a save is told it may write over', () => {
  it('is read before the person is asked, and a save is not made when it cannot be read', () => {
    const save = fn('function siPackWay(');
    const read = save.indexOf("siCall<string | null>('si_share_stamp'");
    const asked = save.indexOf('savedOverCheck(');
    expect(read).toBeGreaterThan(-1);
    // (read first: a version that arrives while the question is open is not one this save may replace)
    expect(read).toBeLessThan(asked);
    // (and the file that could not be read at all is left as it is, rather than written over)
    expect(save).toContain('if (stampFailed) {');
    expect(save).toContain('could not be read just now, so nothing was saved over it.');
    const at = save.indexOf('if (stampFailed) {');
    expect(save.slice(at, save.indexOf('\n      }', at))).toContain('return false;');
  });

  it('says what happened when the file went rather than changed while it packed', () => {
    const save = fn('function siPackWay(');
    expect(save).toContain("const gone = await inTime(fileMissing(file), ANSWER_MS, '').catch(() => undefined);");
    expect(save).toContain('was deleted or moved while it was being saved, so nothing was saved in its place.');
    expect(save).toContain('was changed somewhere else while it was being saved, so nothing was saved over it.');
    // (and a Save As is told to choose a name again, not to press Ctrl+S for a file it is not saving to)
    expect(save).toContain('else if (o.isAs) await showError(`${taken} Your changes are kept: File ▸ Save As keeps them under another name.`);');
  });
});

describe('Reload Project waiting for the saves around it', () => {
  it('asks about every change committed while it waits, not only those made before it', async () => {
    let asked = 0, settles = 0, said = '';
    const st = { counter: { changes: 1 }, closed: false };
    const p = {};
    const settle = async (): Promise<void> => {
      settles += 1;
      // (a change committed while the saves settle: asked about in its turn, not dropped with the rest)
      if (settles === 1) st.counter.changes = 2;
    };
    const settled = run<(st: unknown, p: unknown, made: number, name: string, settle: () => Promise<void>, left: () => boolean) => Promise<boolean>>(
      'reloadSettled', fn('async function reloadSettled('), {
        siMode: { saved: async () => {} },
        dropChangesSince: async () => { asked += 1; return true; },
        showError: async (t: string) => { said = t; },
      });
    expect(await settled(st, p, 1, 'Example.chemsi', settle, () => false)).toBe(true);
    expect(st.counter.changes).toBe(2);
    expect(asked).toBe(1);
    expect(settles).toBe(2);
    expect(said).toBe('');
  });

  it('leaves the project as it is when the person says no, when the tab closed, or when it never settles', async () => {
    const deps = (drop: boolean) => ({ siMode: { saved: async () => {} }, dropChangesSince: async () => drop, showError: async () => {} });
    const settled = (drop: boolean) => run<(st: unknown, p: unknown, made: number, name: string, settle: () => Promise<void>, left: () => boolean) => Promise<boolean>>(
      'reloadSettled', fn('async function reloadSettled('), deps(drop));
    // (Cancel on the question about the changes made meanwhile)
    expect(await settled(false)({ counter: { changes: 2 } }, {}, 1, 'Example.chemsi', async () => {}, () => false)).toBe(false);
    // (the tab closed, or another file opened in it, while the saves settled)
    expect(await settled(true)({ counter: { changes: 1 }, closed: true }, {}, 1, 'Example.chemsi', async () => {}, () => false)).toBe(false);
    expect(await settled(true)({ counter: { changes: 1 } }, {}, 1, 'Example.chemsi', async () => {}, () => true)).toBe(false);
    // (and a project being typed in without a pause is told, rather than kept waiting for ever)
    let said = '';
    const forever = run<(st: unknown, p: unknown, made: number, name: string, settle: () => Promise<void>, left: () => boolean) => Promise<boolean>>(
      'reloadSettled', fn('async function reloadSettled('), {
        siMode: { saved: async () => {} },
        dropChangesSince: async () => true,
        showError: async (t: string) => { said = t; },
      });
    const busy = { counter: { changes: 1 } };
    expect(await forever(busy, {}, 1, 'Example.chemsi', async () => { busy.counter.changes += 1; }, () => false)).toBe(false);
    expect(said).toContain('is being changed as it is reloaded, so the project was left as it is.');
  });

  it('does not put back a version the project file was saved past while it was read', () => {
    const file = fn('async function reloadSiFile(');
    expect(file).toContain("const after = await inTime(stampOf({ kind: 'path', path: file }), ANSWER_MS, noAnswer).catch(() => undefined);");
    expect(file).toContain('if (after !== undefined && sameStamp(stamp, after)) return true;');
    expect(file).toContain('was saved again while it was being reloaded, so the project was left as it is.');
    // (the browser reads the file's stamp again in the same way)
    const web = fn('async function reloadSiWeb(');
    expect(web).toContain('if (after !== undefined && sameStamp(stamp, after)) return true;');
    expect(web).toContain('was saved again while it was being reloaded, so the project was left as it is.');
  });
});

describe('a file moved in from beside the project', () => {
  const rust = readFileSync(join(__dirname, '..', 'src-tauri/src/si_file.rs'), 'utf8').replace(/\r\n/g, '\n');
  it('is never given a name the project keeps its own things under', () => {
    const own = [PROJECT_FILE, REFERENCES_FILE, DICTIONARY_FILE, CUSTOM_TEXT_FILE, FLAGS_FILE, PREVIEW_FORMAT_FILE, SI_STYLES_FILE, HISTORY_FILE, HISTORY_DIR, AI_NOTES_FILE, SECTIONS_DIR, 'front', MANUSCRIPT_DIR, TRASH_DIR].map((x) => x.toLowerCase());
    expect([...PROJECT_TOPS].sort()).toEqual([...own].sort());
    // (the desktop app's list is the same one)
    const listed = /const PROJECT_TOPS: &\[&str\] = &\[([^\]]*)\]/.exec(rust)![1];
    expect([...listed.matchAll(/"([^"]+)"/g)].map((m) => m[1])).toEqual([...PROJECT_TOPS]);
    const folder = unpackToMemory(zipSync({ 'My SI/project.json': strToU8('{}'), [FLAGS_FILE]: strToU8('beside') }), 'My SI.chemsi');
    expect(folder.files.has(FLAGS_FILE)).toBe(false);
    expect(folder.files.has(`_${FLAGS_FILE}`)).toBe(true);
  });
  it('is known for a Word snapshot by the names the app gives one', () => {
    expect(rust).toContain(`const SNAPSHOT_FALLBACK: &str = "${SNAPSHOT_FALLBACK}";`);
    expect(rust).toContain(`const SNAPSHOT_TAIL: &str = "${SNAPSHOT_TAIL}";`);
  });
  it('and its note take no time to speak of in a file of many renamed folders and files', () => {
    // (each folder renamed for its colon, and each file for its own: compared pair by pair, twice as many took four times as long)
    const took = (n: number): number => {
      const z: Zippable = { 'project.json': strToU8('{}') };
      for (let i = 0; i < n; i++) { z[`a:${i}/x.txt`] = strToU8('x'); z[`b/c:${i}.txt`] = strToU8('x'); }
      const bytes = zipSync(z, { level: 0 }), at = performance.now();
      expect(unpackToMemory(bytes, 'My SI.chemsi').renamed.length).toBeGreaterThanOrEqual(2 * n);
      return Math.max(1, performance.now() - at);
    };
    took(500);
    expect(took(8000) / took(1000)).toBeLessThan(30);
  });
});
