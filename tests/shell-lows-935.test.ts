// @vitest-environment jsdom
//
// Batch 935, the app shell's low-severity fixes: tracing a picture still loading, Check for
// Updates' and other messages' Settings pages, the tab with the
// keys in split screen (the Assistant, AutoSave, Close, the canvas-only commands), file drops
// behind a window, the Word snapshot of an SI project closed without saving, a structure box over
// a canvas, the Compound Library's scan of slides, the slides' view buttons, web errors, SI project
// messages, opening a workspace, the focal point message and a full fly-out in Customize Toolboxes.
//
// Everything is built in the test. Modules new in this branch are imported inside the tests, so
// the file loads on the code before the fixes.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const ROOT = join(__dirname, '..');
/** A module new in this branch, loaded when the test runs (so the file still loads on the code before it). */
const fresh = <T>(path: string): Promise<T> => import(/* @vite-ignore */ path) as Promise<T>;
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('Trace ▸ a picture drawn several times while it loads', () => {
  it('asks for one redraw when it has loaded, not one for each time it was drawn', async () => {
    class FakeImage extends EventTarget {
      complete = false; naturalWidth = 0; naturalHeight = 0; src = '';
      onload: (() => void) | null = null;
      loaded(): void { this.complete = true; this.naturalWidth = 4; this.naturalHeight = 4; this.onload?.(); this.dispatchEvent(new Event('load')); }
    }
    const made: FakeImage[] = [];
    vi.stubGlobal('Image', class extends FakeImage { constructor() { super(); made.push(this); } });
    const { traceImage } = await import('../src/ui/trace');
    const src = `data:image/png;base64,${'Q'.repeat(40)}TRACE935`;
    const look = { tint: 'gray', opacity: 0.4 } as never;
    const ready = vi.fn();
    for (let i = 0; i < 3; i++) expect(traceImage(src, undefined, look, 10, 10, ready)).toBeNull();
    expect(made).toHaveLength(1);
    made[0].loaded();
    expect(ready).toHaveBeenCalledTimes(1);
  });

  it('redraws each window showing it once it has loaded, the last to draw it and the others', async () => {
    class FakeImage extends EventTarget {
      complete = false; naturalWidth = 0; naturalHeight = 0; src = '';
      onload: (() => void) | null = null;
      loaded(): void { this.complete = true; this.naturalWidth = 4; this.naturalHeight = 4; this.onload?.(); this.dispatchEvent(new Event('load')); }
    }
    const made: FakeImage[] = [];
    vi.stubGlobal('Image', class extends FakeImage { constructor() { super(); made.push(this); } });
    const { traceImage } = await import('../src/ui/trace');
    const src = `data:image/png;base64,${'Q'.repeat(40)}TWOWINDOWS935`;
    const look = { tint: 'gray', opacity: 0.4 } as never;
    const first = vi.fn(), second = vi.fn();
    // (two windows of one document, each drawing the picture twice while it loads)
    for (const f of [first, second, first, second]) expect(traceImage(src, undefined, look, 10, 10, f)).toBeNull();
    expect(made).toHaveLength(1);
    made[0].loaded();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    // (and the redraws are let go once called: a later load event calls neither again)
    made[0].onload?.();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe('Typing and Proofing ▸ the Bold compound numbers example', () => {
  it('bolds the number only, as typing does', async () => {
    const { nameFormats } = await import('../src/text/chemtext');
    const text = 'ketone (4a)';
    const bold = nameFormats(text, text.length - 1, { stereo: true, numbers: true }).filter((e) => e.bold).map((e) => text.slice(e.start, e.end));
    expect(bold).toEqual(['4a']);
    const dialog = readFileSync(join(ROOT, 'src/ui/typing-dialog.ts'), 'utf8');
    expect(dialog).toContain('ketone (4a) → ketone (<b>4a</b>)');
    expect(dialog).not.toContain('<b>ketone (4a)</b>');
  });
});

describe('Check for Updates ▸ where the update channel is set', () => {
  it('names Edit ▸ Settings ▸ General, the page with Update channel', async () => {
    vi.resetModules();
    vi.doMock('../src/updates', () => ({ appVersion: vi.fn(async () => 'web'), findRelease: vi.fn(async () => null) }));
    const askChoice = vi.fn(async () => 'close');
    vi.doMock('../src/ui/ask', () => ({ ask: vi.fn(), askChoice }));
    try {
      const { UpdateUI } = await import('../src/ui/update-ui');
      await new UpdateUI({ unkept: () => [], skipped: () => null, skip: () => {}, channel: () => 'latest', openPage: () => {}, closing: async () => {} }).check();
      expect(askChoice).toHaveBeenCalledWith('Check for Updates', expect.any(String), expect.any(Array), 'close', 'Edit ▸ Settings ▸ General chooses between Stable and Latest updates.');
    } finally {
      vi.doUnmock('../src/updates');
      vi.doUnmock('../src/ui/ask');
      vi.resetModules();
    }
  });
});

type Lint = { checkText(s: string): { rule: string; found: string }[]; lintRepo(): { file: string; rule: string; use: string; text: string }[] };
const settingsProblems = (lint: Lint, s: string) => lint.checkText(s).filter((p) => p.rule === 'S70').map((p) => p.found);

describe('Messages ▸ Settings pages named as the Settings window names them', () => {
  it('the wording check finds Live Link and Preferences named as Settings pages', async () => {
    const lint = (await import('../scripts/lint-ui-text.mjs')) as unknown as Lint;
    expect(settingsProblems(lint, 'Turn this off in Edit ▸ Settings ▸ Live Link.')).toEqual(['Settings ▸ Live Link']);
    expect(settingsProblems(lint, 'Turn the offer off in Settings ▸ Preferences.')).toEqual(['Settings ▸ Preferences']);
    expect(settingsProblems(lint, 'Turn this off in Edit ▸ Settings ▸ AI and Online.')).toEqual([]);
    expect(settingsProblems(lint, 'Set it in Edit ▸ Settings ▸ Structure Drawing ▸ Add charges.')).toEqual([]);
    // (an SI project's own Project Settings window has pages of its own)
    expect(settingsProblems(lint, 'From Project Settings ▸ Output.')).toEqual([]);
  });

  it('the app\'s messages name only real Settings pages', async () => {
    const lint = (await import('../scripts/lint-ui-text.mjs')) as unknown as Lint;
    const bad = lint.lintRepo().filter((p) => p.use === 'the name of a real page of Edit ▸ Settings');
    expect(bad.map((p) => `${p.file}: ${p.text}`)).toEqual([]);
  }, 120000);
});

describe('Messages ▸ the wording check\'s Settings pages', () => {
  it('finds a real page\'s name with more words after it', async () => {
    const lint = (await import('../scripts/lint-ui-text.mjs')) as unknown as Lint;
    expect(settingsProblems(lint, 'Turn it off in Settings ▸ Analysis Box.')).toEqual(['Settings ▸ Analysis Box']);
    expect(settingsProblems(lint, 'Set it in Edit ▸ Settings ▸ General Options.')).toEqual(['Settings ▸ General Options']);
    expect(settingsProblems(lint, 'Edit ▸ Settings ▸ General chooses between Stable and Latest updates.')).toEqual([]);
    expect(settingsProblems(lint, 'Set it in Edit ▸ Settings ▸ Structure Drawing ▸ Add charges.')).toEqual([]);
  });

  it('are the pages the Settings window has, and the rule names the same', async () => {
    const lint = (await import('../scripts/lint-ui-text.mjs')) as unknown as { SETTINGS_PAGE_NAMES: string[]; BANNED: { re: RegExp; use: string }[] };
    const main = readFileSync(join(ROOT, 'src/main.ts'), 'utf8');
    const pages = main.slice(main.indexOf('const SETTINGS_PAGES: SettingsPage[] = ['), main.indexOf('\n];', main.indexOf('const SETTINGS_PAGES: SettingsPage[] = [')));
    const titles = [...pages.matchAll(/\btitle: '([^']+)'/g)].map((m) => m[1]);
    const { APPS_PAGE_TITLE } = await import('../src/ui/file-types-page');
    expect(titles.length).toBeGreaterThan(10);
    expect(lint.SETTINGS_PAGE_NAMES).toEqual([...titles, APPS_PAGE_TITLE]);
    const rule = lint.BANNED.find((b) => b.use === 'the name of a real page of Edit ▸ Settings')!;
    expect(rule.re.source).toContain(`(?!(?:${lint.SETTINGS_PAGE_NAMES.join('|')})(?![\\w-]| [A-Z]))`);
  });

  it('the User Guide names only real pages', async () => {
    const lint = (await import('../scripts/lint-ui-text.mjs')) as unknown as { guideProblems(): { file: string; line: number; found: string }[] };
    expect(lint.guideProblems().map((p) => `${p.file}:${p.line} ${p.found}`)).toEqual([]);
  });
});

describe('Messages ▸ AI Model, Drawing and Page Grid, and paths into menus and Settings', () => {
  it('the wording check finds AI Model, Drawing and Page Grid named as Settings pages', async () => {
    const lint = (await import('../scripts/lint-ui-text.mjs')) as unknown as Lint;
    expect(settingsProblems(lint, 'Link an AI model in Edit ▸ Settings ▸ AI Model to use the Assistant.')).toEqual(['Settings ▸ AI Model']);
    expect(settingsProblems(lint, 'Check Arrows is turned off in Edit ▸ Settings ▸ Drawing.')).toEqual(['Settings ▸ Drawing']);
    expect(settingsProblems(lint, 'Do this every time (Settings ▸ Page Grid changes it)')).toEqual(['Settings ▸ Page Grid']);
    expect(settingsProblems(lint, 'Choose it in Settings ▸ Drawing Style.')).toEqual([]);
  });

  it('the Office structures, Depth Shading and SI Live Preview help name where those are', () => {
    // (help text inside a Settings page's fields: a check over the program's text, as tests/menu-paths.test.ts does)
    const main = readFileSync(join(ROOT, 'src/main.ts'), 'utf8');
    expect(main).toContain('Edit ▸ Settings ▸ Documents, Sheets and Export ▸ Save structures in ${app} files as sets the default.');
    expect(main).toContain('(Format ▸ Rotate and Flip ▸ Depth Shading Settings customizes colors and fade)');
    // (no menu shows the Live Preview: it is the pane beside an SI project's pages)
    expect(main).toContain('looks in the Live Preview pane beside an SI Project\\\'s pages.');
    expect(main).not.toContain('View ▸ Live Preview');
    expect(main).not.toContain('Settings ▸ General ▸ Save structures in');
  });
});

/** A canvas live beside a document in split screen, clicked last. */
const split = () => {
  const doc = { mode: 'document' }, canvas = { mode: 'drawing' };
  return { doc, canvas, state: { active: doc, pane: canvas, splitDrawing: true, cellEdit: false } };
};

describe('Split screen ▸ the Assistant, AutoSave and the Compound Library', () => {
  it('work on the canvas beside a document once it is clicked, not on the document', async () => {
    const { focusedTab } = await fresh<typeof import('../src/ui/focus-tab')>('../src/ui/focus-tab');
    const { doc, canvas, state } = split();
    expect(focusedTab(state)).toBe(canvas);
    expect(focusedTab({ ...state, splitDrawing: false })).toBe(doc);
    // (a structure drawn for a cell or a figure: the tab showing keeps the keys)
    expect(focusedTab({ ...state, cellEdit: true })).toBe(doc);
  });
});

/** A function of src/main.ts, as written there (to the first line that closes it). */
const mainFunction = (name: string): string => {
  const main = readFileSync(join(ROOT, 'src/main.ts'), 'utf8');
  const at = Math.max(main.indexOf(`\nfunction ${name}(`), main.indexOf(`\nasync function ${name}(`));
  expect(at).toBeGreaterThan(0);
  return main.slice(at, main.indexOf('\n}\n', at));
};

describe('Split screen ▸ the Assistant\'s questions, the Lab Calculator, the SI Compound card, Add Numbered and the structure box', () => {
  it('go by the canvas that has the keys, not the document showing beside it', () => {
    const main = readFileSync(join(ROOT, 'src/main.ts'), 'utf8');
    // (the Assistant bar asks which kind of tab it is in, to say "canvas" or "document" in its question)
    expect(main).toContain('  mode: () => focusTab().mode as AssistantMode,');
    expect(main).not.toContain('mode: () => ws.active.mode as AssistantMode');
    for (const f of ['labCalculator', 'showSiCards', 'numberedForLibrary']) expect(mainFunction(f)).not.toContain('ws.active');
    expect(mainFunction('labCalculator').match(/if \(!keysOnCanvas\(\)\) return;/g)).toHaveLength(2);
    expect(main).toContain("fileName: () => { const t = ws.mainOf(focusTab()); return");
    const box = mainFunction('editCellStructure');
    // (the tab is asked for before the structure box takes the keys)
    expect(box.indexOf('const owner = focusTab();')).toBeGreaterThan(0);
    expect(box.indexOf('const owner = focusTab();')).toBeLessThan(box.indexOf('cellEdit = {'));
    expect(box).toContain("const pageIsDrawing = owner.mode !== 'sheet' && owner.mode !== 'document' && owner.mode !== 'si';");
    expect(box).toContain('boxLendsTab({ area: !!area, deck: !!owner.deck, boxed })');
    expect(box).toContain('const t = owner;');
  });

  it('File ▸ AutoSave shows the tab with the keys when a structure box opens and closes', () => {
    const open = mainFunction('editCellStructure'), close = mainFunction('finishCellStructure');
    expect(open.indexOf('tickAutoSave();')).toBeGreaterThan(open.indexOf('cellEdit = {'));
    expect(close.indexOf('tickAutoSave();')).toBeGreaterThan(close.indexOf('splitDrawing = false;'));
  });
});

describe('Split screen ▸ File ▸ Close', () => {
  it('closes the canvas that has the keys, not the document beside it', async () => {
    const { focusedTab } = await fresh<typeof import('../src/ui/focus-tab')>('../src/ui/focus-tab');
    const { canvas, state } = split();
    const closed: object[] = [];
    const close = (t: object) => { closed.push(t); };
    close(focusedTab(state));
    expect(closed).toEqual([canvas]);
  });
});

describe('Split screen ▸ Guides, Page Edges, the SI menu, the diagram card and the symbol warning', () => {
  it('count a canvas beside a document as a canvas once it is clicked', async () => {
    const { canvasFocused } = await fresh<typeof import('../src/ui/focus-tab')>('../src/ui/focus-tab');
    const { state } = split();
    expect(canvasFocused(state)).toBe(true);
    expect(canvasFocused({ ...state, splitDrawing: false })).toBe(false);
    expect(canvasFocused({ ...state, cellEdit: true })).toBe(false);
    expect(canvasFocused({ active: { mode: 'drawing' }, pane: null, splitDrawing: false, cellEdit: false })).toBe(true);
  });
});

describe('Drop ▸ files dropped on the window', () => {
  it('are left alone while a modal window is open', async () => {
    const wd = await import('../src/ui/window-drop') as Record<string, unknown>;
    const modalWindowOpen = wd.modalWindowOpen as (root?: ParentNode) => boolean;
    expect(modalWindowOpen()).toBe(false);
    const d = document.createElement('dialog');
    document.body.append(d);
    d.setAttribute('open', '');
    // (jsdom doesn't know which windows are modal: this one is, as showModal() makes it)
    const matches = d.matches.bind(d);
    d.matches = (sel: string) => sel === ':modal' || matches(sel);
    expect(modalWindowOpen()).toBe(true);
    // (a page shown inside the Settings window is no window of its own)
    d.classList.add('embedded');
    expect(modalWindowOpen()).toBe(false);
  });

  it('stop at the file after one that opened a modal window, and the drop uses that check for each file', async () => {
    const wd = await import('../src/ui/window-drop') as Record<string, unknown>;
    const whileNoModalWindow = wd.whileNoModalWindow as <T>(items: T[]) => Iterable<T>;
    const modal = (): void => {
      const d = document.createElement('dialog');
      document.body.append(d);
      d.setAttribute('open', '');
      const matches = d.matches.bind(d);
      d.matches = (sel: string) => sel === ':modal' || matches(sel);
    };
    const done: string[] = [];
    for (const f of whileNoModalWindow(['a.cdxml', 'damaged.cdxml', 'b.cdxml'])) {
      done.push(f);
      // (the second file asks a question in a modal window)
      if (f === 'damaged.cdxml') modal();
    }
    expect(done).toEqual(['a.cdxml', 'damaged.cdxml']);
    const main = readFileSync(join(ROOT, 'src/main.ts'), 'utf8');
    expect(main).toContain('for (const f of whileNoModalWindow(files))');
  });

  it('opened from outside the app (double-clicked) wait until no modal window is open, then open', async () => {
    const wd = await import('../src/ui/window-drop') as Record<string, unknown>;
    const afterModalWindows = wd.afterModalWindows as (root?: ParentNode, every?: number) => Promise<void>;
    const d = document.createElement('dialog');
    document.body.append(d);
    d.setAttribute('open', '');
    const matches = d.matches.bind(d);
    d.matches = (sel: string) => sel === ':modal' || matches(sel);
    let opened = false;
    const waiting = afterModalWindows(document, 5).then(() => { opened = true; });
    await tick(20);
    expect(opened).toBe(false);
    d.removeAttribute('open');
    await waiting;
    expect(opened).toBe(true);
    const main = readFileSync(join(ROOT, 'src/main.ts'), 'utf8');
    expect(main).toContain('.then(() => afterModalWindows()).then(() => openRecent(p))');
  });

  it('place a picture where the drawing area is when it is placed, not where it was before', async () => {
    const wd = await import('../src/ui/window-drop') as Record<string, unknown>;
    const pointIn = wd.pointIn as (el: Element, at: { x: number; y: number }) => { x: number; y: number } | null;
    const el = document.createElement('div');
    let left = 0;
    el.getBoundingClientRect = () => ({ left, top: 0, right: left + 100, bottom: 100, width: 100, height: 100, x: left, y: 0, toJSON() {} }) as DOMRect;
    expect(pointIn(el, { x: 150, y: 50 })).toBeNull();
    left = 100;
    expect(pointIn(el, { x: 150, y: 50 })).toEqual({ x: 50, y: 50 });
  });
});

describe('SI Project ▸ the Word snapshot of changes thrown away', () => {
  it('is not saved when the project closes without its changes', { timeout: 30000 }, async () => {
    const { MemoryFolder } = await import('../src/si/folder');
    const { JournalFolder } = await import('../src/si/journal');
    const { SiProject } = await import('../src/si/project');
    const { SnapshotKeeper } = await import('../src/si/snapshot-docx');
    const FIXTURE = join(ROOT, 'tests', 'fixtures', 'si-example');
    const f = new MemoryFolder('Example project');
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (name !== 'README.md') f.files.set(relative(FIXTURE, p).split('\\').join('/'), new Uint8Array(readFileSync(p)));
      }
    };
    walk(FIXTURE);
    const p = await SiProject.open(new JournalFolder(f));
    const compiles = vi.fn(() => { throw new Error('not compiled in this test'); });
    const keeper = new SnapshotKeeper({ compileHost: compiles, docx: async () => new Uint8Array(), saved: async () => {}, flash: () => {} } as never, 60000);
    keeper.changed(p);
    expect(await (keeper.closing as (p: unknown, keep?: boolean) => Promise<string>)(p, false)).toBe('up-to-date');
    expect(compiles).not.toHaveBeenCalled();
    expect([...f.files.keys()].filter((k) => k.endsWith('(Snapshot).docx'))).toEqual([]);
  });

  it('is made again from what was saved when the project next opens, if the snapshot was behind', { timeout: 30000 }, async () => {
    const { f, open, SnapshotKeeper, snapshotDocxName } = await siExample();
    const p = await open();
    // (a snapshot there already: opening alone makes none)
    f.files.set(snapshotDocxName(p.title), new Uint8Array([1]));
    const keeper = new SnapshotKeeper({ compileHost: () => { throw new Error('not compiled in this test'); }, docx: async () => new Uint8Array(), saved: async () => {}, flash: () => {} } as never, 60000);
    await keeper.opened(p);
    expect(keeper.isChanged(p)).toBe(false);
    // (saved changes waiting for the timer, then later ones thrown away: Don't Save, Reload Project)
    keeper.changed(p);
    expect(await keeper.closing(p, false)).toBe('up-to-date');
    const again = await open();
    await keeper.opened(again);
    expect(keeper.isChanged(again)).toBe(true);
    await keeper.closing(again, false);
  });

  it('is not saved when the app quits after Don\'t Save', { timeout: 30000 }, async () => {
    const { open, SnapshotKeeper } = await siExample();
    const p = await open();
    const compiles = vi.fn(() => { throw new Error('not compiled in this test'); });
    const keeper = new SnapshotKeeper({ compileHost: compiles, docx: async () => new Uint8Array(), saved: async () => {}, flash: () => {} } as never, 60000);
    keeper.changed(p);
    await (keeper.closingAll as (ps: unknown[], ms: number, keep?: (p: unknown) => boolean) => Promise<void>)([p], 5000, () => false);
    expect(compiles).not.toHaveBeenCalled();
    const main = readFileSync(join(ROOT, 'src/main.ts'), 'utf8');
    expect(main).toContain('SI_QUIT_SNAPSHOT_MS, (p) => !(siFileStates.get(p) ?? siWebStates.get(p))?.discarded)');
  });
});

/** The example SI project, in a folder in memory, opened as often as asked. */
async function siExample() {
  const { MemoryFolder } = await import('../src/si/folder');
  const { JournalFolder } = await import('../src/si/journal');
  const { SiProject } = await import('../src/si/project');
  const { SnapshotKeeper, snapshotDocxName } = await import('../src/si/snapshot-docx');
  const FIXTURE = join(ROOT, 'tests', 'fixtures', 'si-example');
  const f = new MemoryFolder('Example project');
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name !== 'README.md') f.files.set(relative(FIXTURE, p).split('\\').join('/'), new Uint8Array(readFileSync(p)));
    }
  };
  walk(FIXTURE);
  return { f, open: () => SiProject.open(new JournalFolder(f)), SnapshotKeeper, snapshotDocxName };
}

describe('Canvas ▸ a structure box canceled over a canvas', () => {
  it('sets the canvas aside, so it is left saved', async () => {
    const { boxLendsTab } = await fresh<typeof import('../src/ui/drawing-box')>('../src/ui/drawing-box');
    expect(boxLendsTab({ area: false, deck: false, boxed: true })).toBe(true);
    expect(boxLendsTab({ area: false, deck: true, boxed: true })).toBe(true);
    expect(boxLendsTab({ area: true, deck: false, boxed: false })).toBe(true);
    // (in place over a document's page, or in a cell: the tab is not the drawing)
    expect(boxLendsTab({ area: false, deck: false, boxed: false })).toBe(false);
  });
});

describe('Compound Library ▸ the structures on a presentation\'s slides', () => {
  it('skips a slide with no atoms before copying its drawing', async () => {
    const { Doc } = await import('../src/model');
    const lib = await import('../src/library/structures') as Record<string, unknown>;
    const foundInSlides = lib.foundInSlides as (n: number, docOf: (i: number) => InstanceType<typeof Doc>) => { spot: { slide: number } }[];
    const empty = new Doc(), drawn = new Doc();
    drawn.edit('draw', () => { const a = drawn.addAtom(0, 0); const b = drawn.addAtom(30, 0); drawn.addBond(a, b); });
    const copied = vi.spyOn(empty, 'contents');
    const found = foundInSlides(2, (i) => (i === 0 ? empty : drawn));
    expect(copied).not.toHaveBeenCalled();
    expect(found.length).toBeGreaterThan(0);
    expect(new Set(found.map((x) => x.spot.slide))).toEqual(new Set([1]));
  });
});

describe('Compound Library ▸ the look through a file saved or opened', () => {
  it('reads the file as it was saved: it is dropped once the tab changed, and only the newest for a tab goes ahead', async () => {
    const { FileScans } = await fresh<typeof import('../src/library/file-scan')>('../src/library/file-scan');
    const scans = new FileScans<object>();
    const tab = { edits: 0 }, other = { edits: 0 };
    const stamp = (t: { edits: number }) => () => String(t.edits);
    const first = scans.start(tab, stamp(tab));
    const second = scans.start(tab, stamp(tab));
    const beside = scans.start(other, stamp(other));
    // (Ctrl+S pressed twice: the first scan is dropped, the second goes ahead; another tab's is its own)
    expect([first(), second(), beside()]).toEqual([false, true, true]);
    tab.edits++;
    // (typed in after the save, before the app was idle: the scan would read what wasn't saved)
    expect(second()).toBe(false);
    const main = readFileSync(join(ROOT, 'src/main.ts'), 'utf8');
    expect(main).toContain('const still = fileScans.start(t, () => changesStamp(t), !t.dirty);');
    expect(main).toContain('!still()');
  });
});

describe('Slides ▸ Outline View and Notes Page buttons after a tab switch', () => {
  it('show the view of the slides in front', async () => {
    const { showSlideViewButtons } = await fresh<typeof import('../src/ui/slide-view-buttons')>('../src/ui/slide-view-buttons');
    document.body.innerHTML = '<button data-cmd="view-normal"></button><button data-cmd="view-sorter"></button><button data-cmd="view-outline" aria-pressed="true"></button><button data-cmd="view-notes-page" aria-pressed="true"></button><button role="menuitemradio" data-cmd="view-normal"></button>';
    showSlideViewButtons(document, 'normal');
    const pressed = (c: string) => document.querySelector(`button:not([role])[data-cmd="${c}"]`)!.getAttribute('aria-pressed');
    expect(['view-normal', 'view-sorter', 'view-outline', 'view-notes-page'].map(pressed)).toEqual(['true', 'false', 'false', 'false']);
    expect(document.querySelector('[role="menuitemradio"]')!.getAttribute('aria-checked')).toBe('true');
    showSlideViewButtons(document, 'outline');
    expect(['view-normal', 'view-outline'].map(pressed)).toEqual(['false', 'true']);
  });
});

describe('Web ▸ a server that answers with an error in the browser', () => {
  it('is named in the message, without the address\'s query', async () => {
    const { answeredWithError } = await fresh<typeof import('../src/web-error')>('../src/web-error');
    expect(answeredWithError('https://eutils.example.org/efetch?api_key=secret', 503)).toBe('eutils.example.org answered with an error (503).');
    expect(answeredWithError('not an address', 500)).toBe('The server answered with an error (500).');
  });
});

describe('Web ▸ a spreadsheet query of a web address that fails in the browser', () => {
  it('names the site only, without the address\'s path and query', async () => {
    const { fetchWebSource } = await import('../src/ui/sheet-query-ui') as unknown as { fetchWebSource(url: string): Promise<Uint8Array> };
    const url = 'https://data.example.org/export.csv?api_key=secret123';
    vi.stubGlobal('fetch', vi.fn(async () => new Response('no', { status: 403 })));
    await expect(fetchWebSource(url)).rejects.toThrow('data.example.org answered with an error (403).');
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('blocked'); }));
    const why = await fetchWebSource(url).then(() => '', (e: Error) => e.message);
    expect(why).toContain('Could not read data.example.org.');
    expect(why).not.toContain('secret123');
  });
});

describe('SI Project ▸ messages', () => {
  it('a project kept in memory says it can\'t be saved without developer words', async () => {
    const { SI_NO_SAVE_WHY } = await fresh<typeof import('../src/si/messages')>('../src/si/messages');
    expect(SI_NO_SAVE_WHY).toBe('This SI project is kept in memory only, so it can’t be saved.');
  });

  it('Convert SI Project Folder in the browser says .chemsi files open there', async () => {
    const { SI_FOLDER_IN_BROWSER } = await fresh<typeof import('../src/si/messages')>('../src/si/messages');
    expect(SI_FOLDER_IN_BROWSER).toContain('SI project folders');
    expect(SI_FOLDER_IN_BROWSER).toContain('.chemsi');
    expect(SI_FOLDER_IN_BROWSER).toContain('File ▸ Open SI Project');
  });
});

describe('Workspaces ▸ opened from Recent or File ▸ Open', () => {
  it('are told apart by their name, so the tab showing is finished first', async () => {
    const wf = await import('../src/io/workspace-file') as Record<string, unknown>;
    const isWorkspaceFile = wf.isWorkspaceFile as (s: string) => boolean;
    expect(isWorkspaceFile('/home/jdoe/Project.ciworkspace')).toBe(true);
    expect(isWorkspaceFile('C:\\Users\\jdoe\\Project.CIWORKSPACE')).toBe(true);
    expect(isWorkspaceFile('/home/jdoe/scheme.cdxml')).toBe(false);
  });
});

describe('Canvas ▸ the message when a focal point goes', () => {
  it('names what the structure aligns by now, its center or its largest ring', async () => {
    const focal = await import('../src/chem/focal') as Record<string, unknown>;
    const focalLostText = focal.focalLostText as (d: string) => string;
    expect(focalLostText('box')).toContain('aligns by its center again');
    expect(focalLostText('ring')).toContain('its largest ring');
    expect(focalLostText('box')).not.toContain('bounding-box');
  });
});

describe('Customize Toolboxes ▸ a button dragged into a full fly-out', () => {
  it('stays in the toolbox, and the window says the fly-out is full', async () => {
    const proto = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
    proto.showModal = proto.show = function (this: HTMLDialogElement) { this.open = true; };
    const { ToolboxEditor } = await import('../src/ui/toolbox-editor');
    const { defaultToolboxes } = await import('../src/ui/toolboxes');
    const { MAX_ROWS } = await import('../src/ui/toolbox-grid');
    let st = defaultToolboxes();
    const given = ['cmd:a', 'cmd:b', 'cmd:c'];
    const full = { cols: 1, rows: MAX_ROWS, cells: Array.from({ length: MAX_ROWS }, (_, i) => `t${i}`) };
    const ed = new ToolboxEditor({
      get: () => st, set: (s) => { st = s; }, catalogue: () => [], describe: (key) => ({ key, label: key.slice(4).toUpperCase() }),
      title: (id) => id, given: (id) => (id === 'structure' ? given : []), palette: () => ({ title: 'Rings' }), flyGrid: () => full, newPlace: () => ({ x: 0, y: 0 }),
    });
    ed.open('structure');
    await tick();
    const before = JSON.stringify(st);
    (ed as unknown as { dropInto(key: string, from: number | null, palette: string): void }).dropInto('cmd:a', 0, 'rings');
    expect(JSON.stringify(st)).toBe(before);
    expect(document.body.textContent).toContain('The Rings fly-out is full');
  });
});
