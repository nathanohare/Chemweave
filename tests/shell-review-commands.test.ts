// @vitest-environment jsdom
//
// The app shell's commands, run as src/main.ts writes them: Ctrl+F6 round the window, Format
// Favorites and the copy and zoom commands by the kind of tab, files dropped in a split screen,
// Import Settings' abbreviations, and the count after Import Structures from PDF. main.ts can't be
// loaded in a test, so the parts are taken from its text and given stand-ins for the rest of the app.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { commandModes, onlyForOtherModes } from '../src/ui/command-modes';
import { WHY } from '../src/editor/can-run';
import { addNicknames, isBuiltInNickname, NICKNAMES, removeNickname } from '../src/chem/labels';

const main = readFileSync(join(__dirname, '../src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const html = readFileSync(join(__dirname, '../index.html'), 'utf8');
/** main.ts from `start` to the first `end` after it, both included. */
function part(start: string, end: string): string {
  const at = main.indexOf(start);
  if (at < 0) throw new Error(`not in main.ts: ${start}`);
  return main.slice(at, main.indexOf(end, at) + end.length);
}
function runnable<T>(src: string, name: string, deps: Record<string, unknown>): T {
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
}
afterEach(() => { document.body.innerHTML = ''; });

describe('Ctrl+F6 round the parts of the window', () => {
  const setup = (body: string, menusInFile: boolean) => {
    document.body.innerHTML = body;
    const $ = (q: string) => document.querySelector(q);
    // (jsdom lays nothing out: every element here is on the screen)
    vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
    const src = part('const REGIONS:', '\n];\n') + part('function onScreenEl(', '\n') + part('/** Move the keys to the next (or previous) part', '\n}\n')
      + (main.includes('function regionOf(') ? part('function regionOf(', '\n}\n') : '');
    const cycle = runnable<(step: 1 | -1) => void>(src, 'cycleRegion', {
      $, menusInFile, menus: [{ btn: $('#btn-file') }], showMenu: () => {}, focusWork: () => ($('#overlay') as HTMLElement).focus(),
    });
    const go = (step: 1 | -1, times: number) => Array.from({ length: times }, () => { cycle(step); return document.activeElement!.id; });
    return { go, $ };
  };
  const rest = `<nav id="tools"><button class="tool active" id="tool"></button></nav>
    <div id="work"><canvas id="overlay" tabindex="0"></canvas></div><aside><div id="side-content"><button id="side"></button></div></aside>`;
  const tabs = '<div id="tabs"><div role="tab" aria-selected="true" tabindex="0" id="file-tab"></div></div>';

  it('goes past the file tabs in the header, both ways round', () => {
    const { go } = setup(`<header><button id="btn-file"></button>${tabs}</header><div class="ribbon"><button role="tab" aria-selected="true" id="home"></button></div>${rest}`, false);
    expect(go(1, 7)).toEqual(['btn-file', 'file-tab', 'home', 'tool', 'overlay', 'side', 'btn-file']);
    expect(go(-1, 6)).toEqual(['side', 'overlay', 'tool', 'home', 'file-tab', 'btn-file']);
  });

  it('visits Quick Access, the file tabs and the ribbon once each when they share the ribbon’s row', () => {
    const { go } = setup(`<header></header><div class="ribbon"><div class="rb-tabs"><button role="tab" aria-selected="true" id="home"></button>
      <div id="quick-bar"><button id="save"></button></div>${tabs}</div></div>${rest}`, true);
    expect(go(1, 7)).toEqual(['save', 'file-tab', 'home', 'tool', 'overlay', 'side', 'save']);
    expect(go(-1, 6)).toEqual(['side', 'overlay', 'tool', 'home', 'file-tab', 'save']);
  });
});

describe('menu commands by the kind of tab', () => {
  const FAVORITES = ['save-format-favorite', 'format-favorites', 'format-favorite-0', 'format-favorite-19'];

  it('Format Favorites run in a document and in a spreadsheet', () => {
    const loop = /^for \(let i = 0; i < 20; i\+\+\)[^\n]*`format-favorite-\$\{i\}`[^\n]*\n/m.exec(main)?.[0] ?? '';
    for (const record of ['DOC_COMMANDS', 'SHEET_COMMANDS', 'COMMANDS']) {
      const text = part(`const ${record}: Record<string, () => unknown> = {`, '\n};\n');
      // its own two lines, and the numbered ones the loop after the records adds to it
      const two = text.split('\n').filter((l) => /^ {2}'(save-format-favorite|format-favorites)':/.test(l)).join('\n');
      const calls: string[] = [];
      const commands = runnable<Record<string, () => unknown>>(`const RECORDS = { COMMANDS: {}, SHEET_COMMANDS: {}, DOC_COMMANDS: {}, ${record}: {\n${two}\n} } as Record<string, Record<string, () => unknown>>;\nconst { COMMANDS, SHEET_COMMANDS, DOC_COMMANDS } = RECORDS;\n${loop}`, `RECORDS.${record}`, {
        saveFavorite: async () => { calls.push('save'); }, favoritesMenu: () => { calls.push('menu'); },
        favorites: [{ name: 'Key box' }], applyFavorite: (f: { name: string }) => { calls.push(`apply ${f.name}`); },
      });
      for (const c of FAVORITES) { expect(typeof commands[c], `${c} in ${record}`).toBe('function'); commands[c](); }
      // (the twentieth favorite, when there is only one, does nothing)
      expect(calls).toEqual(['save', 'menu', 'apply Key box']);
    }
  });

  const page = () => new DOMParser().parseFromString(html, 'text/html');

  it('Format Favorites show in every kind of tab but an SI project, which has no drawing of its own', () => {
    const modes = commandModes(page());
    for (const c of FAVORITES.slice(0, 2)) {
      for (const m of ['drawing', 'slides', 'design', 'sheet', 'document']) expect(onlyForOtherModes(modes, c, m), `${c} ${m}`).toBe(false);
      expect(onlyForOtherModes(modes, c, 'si')).toBe(true);
    }
  });

  it('Go to Selection by its key says in a document and a spreadsheet that it works on a drawing', () => {
    for (const record of ['DOC_COMMANDS', 'SHEET_COMMANDS']) {
      const line = part(`const ${record}: Record<string, () => unknown> = {`, '\n};\n').split('\n').find((l) => l.startsWith("  'zoom-selection':")) ?? '';
      let said = '';
      const c = runnable<Record<string, () => unknown>>(`const C = {\n${line}\n};`, 'C', { flash: (m: string) => { said = m; }, WHY });
      // (its key counts as used: a command that gives false goes on to the browser)
      expect(c['zoom-selection']?.(), record).not.toBe(false);
      expect(said, record).toMatch(/drawing/);
    }
  });

  it('Save Format as Favorite with nothing to keep says what to select in this kind of tab', async () => {
    const said = async (kind: 'sheet' | 'document' | 'drawing') => {
      let t = '';
      const save = runnable<() => Promise<void>>(part('async function saveFavorite(', '\n}\n'), 'saveFavorite', {
        selectionLook: () => null, sheetActive: () => kind === 'sheet', docActive: () => kind === 'document', flash: (m: string) => { t = m; }, WHY,
      });
      await save();
      return t;
    };
    expect(await said('drawing')).toBe(WHY.favorite);
    expect(await said('sheet')).toMatch(/cells/);
    expect(await said('document')).toMatch(/text/);
    expect(await said('document')).not.toMatch(/arrow|structure/);
  });

  it('Copy Reaction and Go to Selection show only where they run', () => {
    const modes = commandModes(page());
    for (const c of ['copy-reaction-smiles', 'copy-rxn', 'zoom-selection']) {
      for (const m of ['drawing', 'slides', 'design']) expect(onlyForOtherModes(modes, c, m), `${c} ${m}`).toBe(false);
      for (const m of ['document', 'sheet', 'si']) expect(onlyForOtherModes(modes, c, m), `${c} ${m}`).toBe(true);
    }
    // the copies a document and a sheet do have stay
    for (const c of ['copy-smiles', 'copy-cdxml']) for (const m of ['document', 'sheet']) expect(onlyForOtherModes(modes, c, m)).toBe(false);
  });
});

describe('files dropped on a side of a split screen', () => {
  const box = (id: string, left: number, right: number) => {
    const el = document.createElement('div');
    el.id = id;
    el.getBoundingClientRect = () => ({ left, right, top: 0, bottom: 100, width: right - left, height: 100, x: left, y: 0 }) as DOMRect;
    document.body.append(el);
    return el;
  };
  /** The document on the left, the other side on the right, with the keys on the side named. */
  const drop = async (at: { x: number; y: number }, o: { live: boolean; keys: 'words' | 'other'; split?: boolean; cellEdit?: boolean }) => {
    document.body.innerHTML = '';
    const pane = box('doc-pane', 0, 100), splitBody = box('split-body', 100, 200);
    const words = { mode: 'document', name: 'words' }, other = { mode: o.live ? 'drawing' : 'document', name: 'other' };
    let keys: string = o.keys;
    const ws = { active: words, activate(t: typeof words) { ws.active = t; keys = t === words ? 'words' : 'other'; } };
    const src = part('async function workOnSideDropped(', '\n}\n');
    const work = runnable<(p: { x: number; y: number }) => Promise<void>>(src, 'workOnSideDropped', {
      splitState: () => (o.split === false ? null : { main: words, other, live: o.live, mainLeft: true }), cellEdit: o.cellEdit ? {} : null,
      modalWindowOpen: () => false, splitBody, ws, setSplitSide: (drawing: boolean) => { keys = drawing ? 'other' : 'words'; }, $: () => pane,
      pointIn: (el: Element, p: { x: number; y: number }) => { const r = el.getBoundingClientRect(); return p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom ? p : null; },
      loadDocMode: async () => {}, loadSheetMode: async () => {}, modeFailed: () => {}, nextFrame: async () => {},
    });
    await work(at);
    return keys;
  };
  const left = { x: 20, y: 50 }, right = { x: 150, y: 50 };

  it('go to the side they are dropped on, whichever has the keys', async () => {
    expect(await drop(right, { live: true, keys: 'words' })).toBe('other');
    expect(await drop(left, { live: true, keys: 'other' })).toBe('words');
    expect(await drop(right, { live: true, keys: 'other' })).toBe('other');
    // (two documents: the side shown as a picture)
    expect(await drop(right, { live: false, keys: 'words' })).toBe('other');
    expect(await drop(left, { live: false, keys: 'words' })).toBe('words');
  });

  it('dropped on neither side, with no split, or while a figure is drawn, the keys stay', async () => {
    expect(await drop({ x: 150, y: 400 }, { live: true, keys: 'words' })).toBe('words');
    expect(await drop(right, { live: true, keys: 'words', split: false })).toBe('words');
    expect(await drop(right, { live: true, keys: 'words', cellEdit: true })).toBe('words');
  });

  it('both ways a drop comes in, the page’s and the Linux app’s, choose the side first', () => {
    // (each call of dropFiles, but for its own definition)
    const calls = main.split('dropFiles(').slice(0, -1).map((s) => s.slice(-160)).filter((s) => !s.endsWith('async function '));
    expect(calls.length).toBe(2);
    for (const before of calls) expect(before).toContain('workOnSideDropped(at)');
  });
});

describe('Import Settings and your own abbreviations', () => {
  it('takes away an abbreviation the imported settings don’t have, and keeps built-in ones', () => {
    // n-butyl and ethyl chains under made-up names (no source needed: any group does)
    const src = `function apply(s) {${part('  ownNicknames = s.nicknames;\n', 'addNicknames(ownNicknames);\n').replace(/^/, main.includes('for (const name of Object.keys(ownNicknames))') ? part('  for (const name of Object.keys(ownNicknames))', '\n') : '')}}`;
    const apply = runnable<(s: { nicknames: Record<string, string> }) => void>(`let ownNicknames = {};\n${src}`, 'apply', { addNicknames, removeNickname });
    try {
      apply({ nicknames: { Zqa: 'CCCC', Zqb: 'CC' } });
      expect([NICKNAMES.Zqa, NICKNAMES.Zqb]).toEqual(['CCCC', 'CC']);
      apply({ nicknames: { Zqb: 'CCC' } });
      expect('Zqa' in NICKNAMES).toBe(false);
      expect(NICKNAMES.Zqb).toBe('CCC');
      // (a list naming a built-in one, as a file made by hand may, takes nothing built in away)
      apply({ nicknames: { Boc: 'CC' } });
      apply({ nicknames: {} });
      expect(isBuiltInNickname('Boc') && 'Boc' in NICKNAMES).toBe(true);
      expect('Zqb' in NICKNAMES).toBe(false);
    } finally { removeNickname('Zqa'); removeNickname('Zqb'); }
  });
});

describe('Import Structures from PDF', () => {
  it('says how many drawings were found, one of them as one', () => {
    const src = `function say(drawings) { ${part('  flash(`Found ${drawings.length}', '\n')} }`;
    const said = (n: number) => { let t = ''; runnable<(d: unknown[]) => void>(src, 'say', { missed: '', flash: (m: string) => { t = m; } })(new Array(n).fill(0)); return t; };
    expect(said(1)).toBe('Found 1 drawing.');
    expect(said(2)).toBe('Found 2 drawings.');
  });
});

describe('an SI project reopened after a crash', () => {
  it('is not AutoSaved over its file until it is saved by hand', async () => {
    const src = part('async function recoverSiCopies(', '\n}\n').replace("await import('./si/packed')", 'packed');
    const project = {}, st = { autoPaused: false };
    await runnable<() => Promise<void>>(src, 'recoverSiCopies', {
      isTauri: () => true, packed: { recoveryAction: () => 'offer' }, ws: { tabs: [] }, siFileStates: new Map([[project, st]]), baseName: (p: string) => p, samePath: () => false, askChoice: async () => 'open',
      siFiles: async () => ({ leftOver: async () => [{ working: '/w/1', root: '/w/1/Example SI' }], source: async () => ({ file: '/w/Example.chemsi', title: 'Example', stamp: { modified: 1, size: 1 } }) }),
      openSiWorking: async () => project,
      reopenSiShared: async () => null,
    })();
    expect(st.autoPaused).toBe(true);
  });
});
