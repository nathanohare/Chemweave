// @vitest-environment jsdom
// Medium findings from coordination batch #810 (app shell, desktop and settings).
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

describe('Settings window', () => {
  it('clicking the page already showing keeps what is typed on it', async () => {
    document.body.replaceChildren();
    let opened = 0;
    const sw = new SettingsWindow([
      { id: 'general', title: 'General', words: 'startup', open: () => { opened++; return ask('General', [{ name: 'author', label: 'User name', value: '' }]).then(() => {}); } },
      { id: 'online', title: 'Online', words: 'pubchem', open: () => {} },
    ]);
    sw.open('general');
    await flushFrames();
    const win = document.querySelector<HTMLDialogElement>('dialog.settings-window')!;
    const input = win.querySelector<HTMLInputElement>('[data-field="author"] input')!;
    input.value = 'Researcher';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    win.querySelector<HTMLButtonElement>('.sw-list button[data-page="general"]')!.click();
    await flushFrames();
    expect(opened).toBe(1);
    expect(win.querySelector<HTMLInputElement>('[data-field="author"] input')!.value).toBe('Researcher');
    // and moving to another page still asks about it
    win.querySelector<HTMLButtonElement>('.sw-list button[data-page="online"]')!.click();
    await flushFrames();
    expect(win.querySelector('dialog.sw-unapplied')).toBeTruthy();
  });
});

describe('Check Figure for Journal', () => {
  it("a finding's Fix, Select and Export act only on the figure it was found in; another figure in front is checked again instead", async () => {
    document.body.replaceChildren();
    const { PreflightPane } = await import('../src/ui/preflight-pane');
    let front = 'tab A';
    const fixed: string[] = [];
    const selected: string[] = [];
    const exported: string[] = [];
    const styled: string[] = [];
    let checks = 0;
    const pane = new PreflightPane({
      // a figure far wider than any journal column, so Make It Fit is offered
      figure: () => { checks++; return { items: [], box: { x1: 0, y1: 0, x2: 3000, y2: 200 } }; },
      select: () => { selected.push(front); },
      fix: () => { fixed.push(front); return false; },
      styleFor: () => 'ACS 1996',
      useStyle: () => { styled.push(front); },
      exportFor: () => { exported.push(front); },
      open: () => {},
      whose: () => front,
    });
    pane.show();
    const fixBtn = () => document.querySelector<HTMLButtonElement>('.preflight-pane .a11y-fix');
    expect(fixBtn()).toBeTruthy();
    front = 'tab B';
    const before = checks;
    fixBtn()!.click();
    expect(fixed).toEqual([]);
    expect(checks).toBe(before + 1);
    // checked again for tab B, its own Fix now works
    fixBtn()!.click();
    expect(fixed).toEqual(['tab B']);
    front = 'tab A';
    document.querySelector<HTMLButtonElement>('.preflight-pane .pf-buttons .primary')!.click();
    expect(exported).toEqual([]);
    document.querySelector<HTMLButtonElement>('.preflight-pane .pf-buttons .primary')!.click();
    expect(exported).toEqual(['tab A']);
    // and Use Journal Drawing Style restyles only the figure that was checked
    const styleBtn = () => [...document.querySelectorAll<HTMLButtonElement>('.preflight-pane .pf-buttons button')].find((b) => b.textContent === 'Use Journal Drawing Style')!;
    front = 'tab B';
    styleBtn().click();
    expect(styled).toEqual([]);
    styleBtn().click();
    expect(styled).toEqual(['tab B']);
    expect(selected).toEqual([]);
  });
});

describe('Split screen: a canvas live beside another tab, once clicked', () => {
  // (main.ts is the app's shell and can't be loaded in a test: what each command reads is checked in its source)
  const src = readFileSync('src/main.ts', 'utf8');
  const body = (head: string) => { const at = src.indexOf(head); expect(at).toBeGreaterThan(0); return src.slice(at, src.indexOf('\n}\n', at)); };
  for (const [name, head] of [
    ['Drawing Style restyles it', 'async function drawingStyleDialog('],
    ['Export Molfile names the file after it', 'async function exportMolfile('],
    ['Print prints it', 'async function printNow('],
    ['Export Picture exports it', 'async function exportPicture('],
    ['Export to PDF exports it', 'async function exportPdf('],
    ['the Compound Library says Insert puts a compound into it', 'function compoundInsertsInto('],
  ] as const) {
    it(`${name}, not the tab beside it`, () => {
      const b = body(head);
      expect(b).toMatch(/focusTab\(\)/);
      expect(b).not.toMatch(/ws\.active(?![.\w]*mode === '(document|sheet)')/);
      expect(b).not.toMatch(/deckNow\(\)/);
    });
  }
});

describe('The live link (an AI model adding to the drawing) with a canvas live beside another tab', () => {
  const src = readFileSync('src/main.ts', 'utf8');
  const body = (head: string) => { const at = src.indexOf(head); expect(at).toBeGreaterThan(0); return src.slice(at, src.indexOf('\n}\n', at)); };
  it('adds to the canvas once it is clicked, not refusing because a document is the tab beside it', () => {
    expect(body('function liveFront(')).toMatch(/const t = focusTab\(\);/);
    expect(body('function liveTab(')).toMatch(/if \(which === null\) return focusTab\(\);/);
    // (of tabs with one name, the canvas clicked last too: coordinators #1531)
    expect(body('function liveTab(')).toMatch(/tabNamed\(which, ws\.tabs, focusTab\(\)\)/);
    const text = src.slice(src.indexOf('  text: async (text, who) => {'), src.indexOf('  text: async (text, who) => {') + 120);
    expect(text).toMatch(/const t = focusTab\(\);/);
    expect(src).not.toMatch(/kind: MODE_NAMES\[t\.mode\], front: t === ws\.active/);
  });
});
