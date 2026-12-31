// @vitest-environment jsdom
// What is pasted while a floating window (Lab Calculator, Styles, NMR Spectrum, the Assistant…) has the focus must not go
// into the page behind it, and says so; and every window the app floats, new ones too, counts.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isTypingField } from '../src/editor/field-keys';
import { DocFind } from '../src/ui/doc-find';
import { FloatBox } from '../src/ui/float-box';
import * as drop from '../src/ui/window-drop';

const SRC = join(__dirname, '../src');
const main = readFileSync(join(SRC, 'main.ts'), 'utf8').replace(/\r\n/g, '\n');
const part = (start: string, end: string): string => { const at = main.indexOf(start); return at < 0 ? '' : main.slice(at, main.indexOf(end, at) + end.length); };

let pasted: string[] = [], said: string[] = [], ran: string[] = [], mode = 'drawing', off: () => void = () => {};
/** The app's own paste handler and the key commands beside it, on this page. */
function app(native = false): { key: (name: string) => boolean; sheetKey: (name: string) => boolean; docKey: (name: string) => boolean } {
  const handlers: [string, (e: Event) => void][] = [];
  const editor = { runCommand: (_: string): boolean => false };
  const lookup = (ctx: string, chord: string): string | undefined => (ctx === 'command' ? `command ${chord.replace('Ctrl+', '')}` : undefined);
  const env: Record<string, unknown> = {
    ...drop, document, HTMLElement, nativeClipboard: native, editor, isTyping: isTypingField, copyWasRefused: () => false, NO_TEXT_IN_DRAWING: '',
    window: { addEventListener: (type: string, f: (e: Event) => void) => { handlers.push([type, f]); } },
    siActive: () => mode === 'si', sheetActive: () => mode === 'sheet', docActive: () => mode === 'document',
    sheetMode: { paste: () => pasted.push('sheet'), focus: () => $('page').focus() }, docMode: { paste: () => pasted.push('document'), focus: () => $('page').focus() },
    paste: () => pasted.push('drawing'), pasteFrom: () => pasted.push('drawing'), readPasteEvent: () => null, typeClipboardText: () => {},
    flash: (m: string) => said.push(m), textSelected: () => false, command: (n: string) => { ran.push(n); return true; },
    chordOf: (e: { chord?: string }) => e.chord ?? null, keymap: { lookup }, parseAction: (a: string) => ({ verb: a.split(' ')[0], arg: a.split(' ')[1] }),
  };
  // (nothing here before the fix)
  const held = part('function pasteStaysInWindow(', '\n}\n') + part('function cutStaysInWindow(', '\n}\n') + part('const pasteKeyHeld = ', '\n');
  const code = ts.transpileModule(`${held}${part("window.addEventListener('paste', (e) => {", '\n});\n')}${part('function sheetKey(', '\n}\n')}${part('function docKey(', '\n}\n')}${part('editor.runCommand = (name) => {', '\n};\n')}${part("window.addEventListener('keydown', (e) => {\n  if (!sheetActive()", '\n});\n')}${part("window.addEventListener('keydown', (e) => {\n  if (!docActive()", '\n});\n')}`, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  const keys = new Function(...Object.keys(env), `${code}; return { sheetKey, docKey };`)(...Object.values(env)) as { sheetKey: (e: unknown) => boolean; docKey: (e: unknown) => boolean };
  expect(handlers.map((h) => h[0])).toEqual(['paste', 'keydown', 'keydown']);
  for (const [type, f] of handlers) window.addEventListener(type, f);
  const unwatch = (drop as Partial<typeof drop>).watchFloatingWindows?.();
  off = () => { for (const [type, f] of handlers) window.removeEventListener(type, f); unwatch?.(); };
  return { key: (n) => editor.runCommand(n), sheetKey: (n) => keys.sheetKey({ chord: `Ctrl+${n}` }), docKey: (n) => keys.docKey({ chord: `Ctrl+${n}` }) };
}
const press = (el: Element): void => {
  el.dispatchEvent(new Event('pointerdown', { bubbles: true, cancelable: true }));
  if (!el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))) return;
  // (a browser moves the focus to what was pressed, or takes it off what had it)
  const to = el.closest<HTMLElement>('button, input, [tabindex]');
  if (to) to.focus(); else (document.activeElement as HTMLElement | null)?.blur();
};
/** Ctrl+V: the keys, then the paste, sent to what has the focus (or `to`: a browser sends it to the text last selected). */
const paste = (to?: Element): void => {
  for (const key of ['Control', 'v']) (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true }));
  (to ?? document.activeElement ?? document.body).dispatchEvent(new Event('paste', { bubbles: true, cancelable: true }));
};

beforeEach(() => {
  pasted = []; said = []; ran = []; mode = 'drawing';
  document.body.innerHTML = '<main><div id="page" tabindex="-1"></div><p id="blank"></p></main><aside><button id="side">Side</button></aside>';
});
afterEach(() => off());
const $ = (id: string): HTMLElement => document.getElementById(id)!;
/** A real floating window with a button in it. */
const calculator = (): { box: FloatBox; go: HTMLButtonElement; blank: HTMLElement } => {
  const box = new FloatBox('Lab Calculator', () => {}), go = document.createElement('button'), blank = document.createElement('p');
  box.body.append(go, blank);
  box.show();
  return { box, go, blank };
};

describe('a paste while a floating window has the focus', () => {
  it('goes into nothing behind it, on its button or a blank part of it, and is said', () => {
    app();
    const { go, blank } = calculator();
    for (const m of ['drawing', 'sheet', 'document']) for (const at of [go, blank]) {
      mode = m; said = [];
      press(at); paste();
      expect([m, pasted, said.length]).toEqual([m, [], 1]);
    }
    expect(said[0]).toContain('click where you want to paste');
  });

  it('nor does a cut take what is selected there', () => {
    const { key, sheetKey } = app();
    const { go } = calculator();
    press(go);
    expect([key('cut'), sheetKey('cut'), key('copy'), ran]).toEqual([true, true, true, ['copy']]);
    expect(said).toEqual([expect.stringMatching(/^Nothing was cut/), expect.stringMatching(/^Nothing was cut/)]);
    press($('page'));
    expect([key('cut'), ran]).toEqual([true, ['copy', 'cut']]);
  });

  it('goes into nothing behind the Find and Replace bar of a document, and into its boxes', () => {
    app();
    mode = 'document';
    const bar = new DocFind($('page').parentElement!, { flash: () => {} } as never);
    bar.el.hidden = false;
    for (const at of ['.df-case', '[data-act="next"]', '.df-opts']) {
      said = [];
      press(bar.el.querySelector(at)!); paste();
      expect([at, pasted, said.length]).toEqual([at, [], 1]);
    }
    said = [];
    press(bar.el.querySelector('.df-find')!); paste();
    expect([pasted, said]).toEqual([[], []]);
    press($('page')); paste();
    expect(pasted).toEqual(['document']);
    // a blank part pressed from the document: the keys go to the Find box, not nowhere
    press(bar.el.querySelector('.df-opts')!);
    expect((document.activeElement as HTMLElement).className).toContain('df-find');
  });

  it('goes into nothing behind the File view, wherever the focus is', () => {
    app();
    const view = document.createElement('div');
    view.id = 'backstage'; view.innerHTML = '<button>Save</button>';
    document.body.append(view);
    for (mode of ['drawing', 'sheet', 'document']) {
      press(view.querySelector('button')!); paste();
      // (a blank part of the title bar, which stays in view above it)
      press($('blank')); paste();
      expect([mode, pasted, document.activeElement === document.body]).toEqual([mode, [], true]);
    }
    view.hidden = true;
    paste();
    expect(pasted).toEqual(['document']);
  });

  it('goes into the page again once the page is pressed, or the window is closed', () => {
    app();
    const { box, go, blank } = calculator();
    press(blank); press($('blank')); paste();
    press(go); press($('page')); paste();
    press($('side')); paste();
    press(blank); box.close(); paste();
    // (some browsers leave the focus on the button of a window that closed)
    box.show(); press(go); box.close(); expect(document.activeElement).toBe(go); paste();
    expect([pasted, said]).toEqual([Array(5).fill('drawing'), []]);
  });

  it('goes into the page once the page is pressed, though the focus or the text selected is still in the window', () => {
    app();
    const { go, blank } = calculator();
    // a toolbox button that leaves the focus alone, and a finger on the drawing, which no mousedown follows
    $('side').addEventListener('mousedown', (e) => e.preventDefault());
    press(go); press($('side')); expect(document.activeElement).toBe(go); paste();
    press(go); $('page').dispatchEvent(new Event('pointerdown', { bubbles: true })); paste();
    // text selected in the window, then the page clicked: the browser sends the paste to that text
    press(blank); press($('page')); paste(blank);
    const guide = document.createElement('div');
    guide.className = 'guide-window'; guide.setAttribute('role', 'dialog'); document.body.append(guide);
    press(guide); press($('page')); paste(guide);
    expect([pasted, said]).toEqual([Array(4).fill('drawing'), []]);
  });

  it('goes into the drawing of a Draw window, wherever in that window was clicked', () => {
    app();
    for (const role of ['dialog', '']) {
      const win = document.createElement('div'), title = document.createElement('h3'), done = document.createElement('button');
      win.className = 'kb-draw'; if (role) win.setAttribute('role', role);
      win.append(title, done); document.body.append(win);
      press(title); paste(); press(done); paste();
    }
    expect(pasted).toEqual(Array(4).fill('drawing'));
  });

  it('stays out of the page after a menu opened from the window was used', () => {
    app();
    const { go } = calculator(), menu = document.createElement('div'), item = document.createElement('button');
    menu.className = 'menu popup-menu'; menu.setAttribute('role', 'menu'); menu.append(item); document.body.append(menu);
    press(go); press(item); menu.remove(); paste();
    expect(pasted).toEqual([]);
  });

  it('stays out of the page when the button pressed is gone', () => {
    app();
    const { go } = calculator();
    press(go); go.remove(); paste();
    expect(pasted).toEqual([]);
  });

  it('goes into the page when what was pressed in the window left the focus where it was', () => {
    app();
    const { go } = calculator();
    go.addEventListener('mousedown', (e) => e.preventDefault());
    for (const from of ['page', 'blank']) { press($(from)); press(go); paste(); }
    expect(pasted).toEqual(['drawing', 'drawing']);
  });

  it('is left to a text box of the window, or to a window that pasted it', () => {
    app();
    const { box, go } = calculator(), field = document.createElement('input');
    box.body.append(field);
    press(field); paste();
    press(go); go.addEventListener('paste', (e) => e.preventDefault()); paste();
    expect([pasted, said]).toEqual([[], []]);
  });

  it('by the keys of Paste, Paste SMILES and Paste Special runs none of them, in any mode', () => {
    const { key, sheetKey, docKey } = app(true);
    const { go } = calculator();
    press(go);
    for (const k of [key, sheetKey]) expect(k('paste')).toBe(false);
    for (const k of [key, sheetKey, docKey]) for (const n of ['paste-smiles', 'paste-special', 'import-paste']) { said = []; expect(k(n)).toBe(true); expect(said).toHaveLength(1); }
    expect(ran).toEqual([]);
    // (other keys still work on the page from there, and all do on the page)
    key('undo'); press($('page')); key('paste'); sheetKey('paste-special');
    expect(ran).toEqual(['undo', 'paste', 'paste-special']);
  });
});

describe('every window the app floats', () => {
  /** What floats and is no window: where the keys are in one of these, a paste is still the page's. */
  const NOT_WINDOWS = new Set([
    // menus and drop-downs of the page's own commands
    '.popup-menu', '.flyout', '.hl-menu', '.cb-pop', '.context-menu', '.text-menu', '.combo-list', '.plate-menu', '.mo-name-pop', '.rb-row', '.rb-fly-menu', '.si-mention-menu',
    // tips, pictures and marks that take no clicks
    '.rb-glide', '.info-pop', '#flash', '.modal-title-strip', '.dl-preview', '.tw-zoom', '.tool-tip', '.label-tip', '.calc-mol-tip', '.bond-pick-banner', '.stc-mark',
    // what is dragged
    '.kb-col-ghost', '.kb-col-drop', '.tab-lift', '.split-ghost', '.tbe-ghost', '.si-dh-ghost', '.ss-ghost', '.ss-drop',
    // tools that work on the page, and the page itself
    '.toolbox', '#canvas-host', '#structure-bar', '.sh-object-text', '.build-hint',
    // Annotate Window's own boxes, over the whole app
    '.anw-layer', '.anw-box', '.anw-rubber', '.anw-note', '.anw-bar',
    // the File page: a dialog, made by its id
    '#backstage',
  ]);
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(join(dir, f.name)) : f.name.endsWith('.ts') ? [join(dir, f.name)] : []));
  const lines = files(SRC).flatMap((f) => [...readFileSync(f, 'utf8').split('\n'), ...Array<string>(12).fill('')]);
  const making = lines.flatMap((l, at) => (/className|\bh\('|\bel\('|classList\.add/.test(l) ? [{ at, names: new Set(l.split(/['"`\s]/)) }] : []));
  const FLOATING = (drop as Partial<typeof drop>).FLOATING_WINDOW ?? 'dialog, .guide-window';
  /** Whether an element of class `cls` is made and given the dialog role within a few lines. */
  const isDialog = (cls: string): boolean => {
    const made = making.filter((m) => m.names.has(cls)).map((m) => m.at);
    return made.some((i) => /role'?[,:] '(alert)?dialog'/.test(lines.slice(i, i + 12).join('\n')));
  };
  it('is known as one, by the dialog role or by name', () => {
    const css = readFileSync(join(SRC, 'app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const floats = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /position:\s*fixed/.test(m[2])).flatMap((m) => m[1].split(',')).map((x) => x.trim());
    expect(floats.length).toBeGreaterThan(60);
    const unknown = floats.filter((sel) => {
      const last = sel.split(/[\s>]+/).pop()!, names = last.match(/[.#][\w-]+/g) ?? [];
      return !last.startsWith('dialog') && !names.some((n) => NOT_WINDOWS.has(n) || FLOATING.split(/[\s,:()]+/).includes(n) || isDialog(n.slice(1)));
    });
    // A new one here: give a window the dialog role (or name it in FLOATING_WINDOW); list a menu, a tip or a toolbox above.
    expect(unknown).toEqual([]);
  });
});
