// @vitest-environment jsdom
// Medium findings from coordination batch #940 (app shell, desktop and settings).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { SettingsWindow } from '../src/ui/settings-window';
import { ask } from '../src/ui/ask';

(HTMLDialogElement.prototype as unknown as { show: () => void }).show = function (this: HTMLDialogElement) { this.open = true; };
(HTMLDialogElement.prototype as unknown as { showModal: () => void }).showModal = function (this: HTMLDialogElement) { this.open = true; };
(HTMLDialogElement.prototype as unknown as { close: () => void }).close = function (this: HTMLDialogElement) {
  this.open = false;
  this.dispatchEvent(new Event('close'));
};
HTMLElement.prototype.scrollIntoView ??= () => {};
const flushFrames = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

describe('Import Settings with the Settings window open', () => {
  it('the page starts again from what was imported, so closing puts nothing back', async () => {
    document.body.replaceChildren();
    const settings = { author: 'Researcher' };
    const restored: unknown[] = [];
    const sw = new SettingsWindow([
      { id: 'general', title: 'General', words: 'startup', open: () => ask('General', [{ name: 'author', label: 'User name', value: settings.author }]).then(() => {}) },
    ], { snapshot: () => ({ ...settings }), restore: (s) => { restored.push(s); }, applied: () => {} });
    sw.open('general');
    await flushFrames();
    // Import Settings (the button on the General page, or File ▸ Import Settings) changes the settings
    settings.author = 'Example Lab';
    expect(sw.reloadPage()).toBe(true);
    await flushFrames();
    const win = document.querySelector<HTMLDialogElement>('dialog.settings-window')!;
    expect(win.querySelector<HTMLInputElement>('[data-field="author"] input')!.value).toBe('Example Lab');
    await sw.close();
    expect(win.querySelector('dialog.sw-unapplied')).toBeNull();
    expect(restored).toEqual([]);
    expect(sw.isOpen).toBe(false);
    expect(sw.reloadPage()).toBe(false);
  });

  it('main.ts rebuilds the open page after importing', () => {
    const src = readFileSync('src/main.ts', 'utf8');
    const at = src.indexOf('async function importSettingsFile(');
    const body = src.slice(at, src.indexOf('\n}\n', at));
    expect(body.indexOf('settingsWindow.reloadPage(')).toBeGreaterThan(body.indexOf('applySettings(read.settings)'));
  });
});

describe('Import Structures from Picture', () => {
  it('places the structures in the tab the import started in, as Import Structures from PDF does', () => {
    const src = readFileSync('src/main.ts', 'utf8');
    const at = src.indexOf('async function readPictures(');
    const body = src.slice(at, src.indexOf('\n}\n', at));
    expect(body).toMatch(/async function readPictures\(pics: PictureFile\[\], from: Tab\)/);
    // (taken when the command is given, before the picture is chosen or read: another tab can come forward meanwhile)
    for (const head of ['async function importPicture(', 'async function importPastedPicture(', 'async function importPdf(']) {
      const at2 = src.indexOf(head);
      const b = src.slice(at2, src.indexOf('\n}\n', at2));
      // (the focused tab: in a split screen, the canvas beside a document when it was clicked last)
      expect(b.indexOf('const from = focusTab();'), head).toBeGreaterThan(0);
      expect(b.indexOf('const from = focusTab();'), head).toBeLessThan(b.indexOf('await '));
    }
    expect(body).toMatch(/ws\.hold\(from\)/);
    expect(body).toMatch(/place: placeReadIn\(from, importHost\.place\)/);
    const helper = src.slice(src.indexOf('function placeReadIn('), src.indexOf('\n}\n', src.indexOf('function placeReadIn(')));
    expect(helper).toMatch(/ws\.activate\(from\)/);
    // (a canvas still live beside the document is placed into as it is, the split kept)
    expect(helper).toMatch(/else if \(ws\.docOf\(from\) !== doc\) ws\.activate\(from\)/);
  });
});

describe('The welcome card and windows', () => {
  it('every way a window opens says so: modal windows, tool windows and floating boxes', async () => {
    const { installModalGuard } = await import('../src/ui/modal-guard');
    // (by a path Vite doesn't follow, so this file still loads on a base without it, for the fix-tests check)
    const WINDOW_OPEN = '../src/ui/window-open';
    const { onWindowOpen } = await (import(/* @vite-ignore */ WINDOW_OPEN) as Promise<typeof import('../src/ui/window-open')>);
    const { ToolWindow } = await import('../src/ui/tool-window');
    const { FloatBox } = await import('../src/ui/float-box');
    installModalGuard();
    const seen: string[] = [];
    const stop = onWindowOpen((w) => { seen.push(w.tagName.toLowerCase()); });
    document.createElement('dialog').showModal();
    new ToolWindow('Example').show();
    new FloatBox('Example').show();
    stop();
    expect(seen).toEqual(['dialog', 'dialog', expect.any(String)]);
  });

  it('main.ts puts the card away on any window, and no window clicks its Close button (which counts it as seen)', () => {
    const src = readFileSync('src/main.ts', 'utf8');
    expect(src).toMatch(/onWindowOpen\(\(w\) => \{ openedWindows\.add\(w\); welcomeAside\?\.\(\); \}\)/);
    expect(src).not.toMatch(/\$\('#welcome-close'\)\.click\(\)/);
    for (const f of ['src/ui/arrange-dialog.ts', 'src/ui/periodic-table.ts']) expect(readFileSync(f, 'utf8')).not.toMatch(/welcome-close/);
    // the Start view, shown in the card's place once it has been seen, is put away too
    const start = src.slice(src.indexOf('function showStartView('), src.indexOf('\n}\n', src.indexOf('function showStartView(')));
    expect(start).toMatch(/welcomeAside = off;/);
  });

  it('windows that leave the drawing usable (opened with show, not showModal) say so too', () => {
    for (const f of ['src/ui/symbol-window.ts', 'src/ui/sheet-data-ui.ts', 'src/ui/knowledge-base.ts', 'src/ui/ligand-library.ts']) {
      const s = readFileSync(f, 'utf8');
      const shows = s.match(/\bd\.show\(\)/g)?.length ?? 0;
      expect(shows, f).toBeGreaterThan(0);
      expect(s.match(/windowOpened\(/g)?.length ?? 0, f).toBe(shows);
    }
  });
});
