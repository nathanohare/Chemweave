// @vitest-environment jsdom
//
// App shell, desktop and settings lows (batch 1306): the update cards in the corner, the SI Project's
// Undo limit, undo names, pop-ups over a window in an older browser, names in the Diagram window, and
// drop-downs whose ribbon goes. Every window, ribbon and project here is built in the test.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { AnimationUI } from '../src/ui/animation-ui';
import type { Anim } from '../src/deck/animations';
import { askDiagram } from '../src/ui/diagram-dialog';
import { newDiagram } from '../src/design/diagrams';
import { MemoryFolder } from '../src/si/folder';
import { JournalFolder } from '../src/si/journal';
import { popupHost } from '../src/ui/popup-host';
import { UpdateUI } from '../src/ui/update-ui';

const noop = () => undefined;
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

beforeAll(async () => {
  const proto = HTMLDialogElement.prototype as HTMLDialogElement & { showModal?: () => void };
  proto.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  proto.show = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  proto.close = function (this: HTMLDialogElement) {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
  HTMLElement.prototype.scrollIntoView ??= () => {};
  globalThis.requestAnimationFrame ??= ((f: FrameRequestCallback) => setTimeout(() => f(0), 0)) as never;
});
beforeEach(() => { document.body.replaceChildren(); document.body.className = ''; });
afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });

describe("Help ▸ What's New and the update offer", () => {
  const host = () => ({ unkept: () => [], skipped: () => null, skip: noop, channel: () => 'latest' as const, openPage: noop, closing: async () => {} });
  const offerBox = () => [...document.querySelectorAll<HTMLElement>('.update-box')].find((b) => !b.classList.contains('whats-new'))!;
  const newsBox = () => document.querySelector<HTMLElement>('.update-box.whats-new')!;
  const press = (box: HTMLElement, name: string) => [...box.querySelectorAll('button')].find((b) => b.textContent === name)!.click();
  type Inside = { offer(r: unknown): void; showWhatsNew(f: unknown[], n: string): void };
  /** A status bar 24 high at the foot of the window. */
  const statusBar = () => {
    const s = document.createElement('div');
    s.id = 'status';
    s.getBoundingClientRect = () => new DOMRect(0, window.innerHeight - 24, window.innerWidth, 24);
    s.getClientRects = () => [s.getBoundingClientRect()] as unknown as DOMRectList;
    document.body.append(s);
  };

  it('stay clear of each other when the install fails and the offer grows', async () => {
    let fail: (e: Error) => void = noop;
    const ui = new UpdateUI(host()) as unknown as Inside;
    ui.offer({ version: '9.9.9', notes: '', install: () => new Promise((_ok, no) => { fail = no; }) });
    const offer = offerBox();
    // (its buttons are put away while it installs, and come back under the reason when it fails)
    offer.getBoundingClientRect = () => new DOMRect(0, 0, 300, (offer.querySelector('.update-progress')!.textContent ?? '').includes('didn’t install') ? 140 : 60);
    press(offer, 'Install and Restart');
    await tick();
    ui.showWhatsNew([{ version: '0.1.9', notes: 'Fixed: Something.' }], '0.1.9');
    const top = () => parseFloat(offer.style.bottom || '16') + offer.getBoundingClientRect().height;
    expect(parseFloat(newsBox().style.bottom)).toBeGreaterThan(top());
    fail(new Error('no disk space'));
    await tick();
    expect(parseFloat(newsBox().style.bottom)).toBeGreaterThan(top());
    // (and the notes come down when the offer goes)
    press(offer, 'Later');
    expect(parseFloat(newsBox().style.bottom)).toBeLessThan(60);
  });

  it('sit above the status bar', () => {
    statusBar();
    const ui = new UpdateUI(host()) as unknown as Inside;
    ui.offer({ version: '9.9.9', notes: '', install: async () => {} });
    expect(parseFloat(offerBox().style.bottom)).toBeGreaterThanOrEqual(24);
    ui.showWhatsNew([{ version: '0.1.9', notes: 'Fixed: Something.' }], '0.1.9');
    expect(parseFloat(newsBox().style.bottom)).toBeGreaterThanOrEqual(24);
  });
});

describe('SI Project Undo ▸ the limit on what the history holds', () => {
  it('counts the Redo steps kept in case the last change is taken back', async () => {
    const f = new MemoryFolder('Example');
    f.files.set('big.bin', new Uint8Array(1000));
    const j = new JournalFolder(f);
    j.maxHeldBytes = 2500;
    await j.step('First', () => j.writeBytes('big.bin', new Uint8Array(1000).fill(1)));
    await j.step('Second', () => j.writeBytes('big.bin', new Uint8Array(1000).fill(2)));
    await j.undo();
    // (the change begun ends the Redo of Second, which is kept with it: 3000 bytes in all)
    j.begin('Assistant Change');
    j.mayTakeBack(j.openStep!);
    await j.writeBytes('big.bin', new Uint8Array(1000).fill(3));
    j.end();
    const left: string[] = [];
    for (let l = await j.undo(); l; l = await j.undo()) left.push(l);
    expect(left).toEqual(['Assistant Change']);
  });
});

describe('Undo names', () => {
  it('of animations are in Title Case, as commands are', () => {
    const labels: string[] = [];
    const spin = { target: { kind: 'group', id: 'g' }, effect: 'spin', start: 'click', dur: 1 } as unknown as Anim;
    const proto = AnimationUI.prototype as unknown as { applyEffect(e: string, x: boolean): void; moveTo(a: number, b: number): void };
    const fake = { picked: 0, hooks: { doc: () => new Doc(), selection: () => ({ atoms: new Set(), bonds: new Set() }), flash: noop }, anims: () => [spin, spin], setAnims: (_: Anim[], l: string) => { labels.push(l); } };
    proto.applyEffect.call(fake, 'fade', false);
    proto.moveTo.call(fake, 0, 1);
    expect(labels).toEqual(['Fade Animation', 'Reorder Animations']);
  });
});

describe('A drop-down opened over a window', () => {
  it('goes into the window in a browser that does not know :modal', () => {
    const d = document.createElement('dialog');
    d.setAttribute('open', '');
    d.className = 'is-modal';
    document.body.append(d);
    const real = Element.prototype.matches;
    vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, sel: string) { if (sel === ':modal') throw new SyntaxError('unknown pseudo-class'); return real.call(this, sel); });
    expect(popupHost()).toBe(d);
    // (a tool window opened beside the work is not one)
    d.className = '';
    expect(popupHost()).toBe(document.body);
  });
});

describe('Insert ▸ Diagram ▸ an item indented', () => {
  it('loses the spaces at the ends of its name, as a typed name does', async () => {
    const d = newDiagram('org', 'Mix\nHeat');
    const pending = askDiagram(d, { preview: () => '', scale: 1 });
    const dlg = document.querySelector<HTMLDialogElement>('dialog.diagram-studio')!;
    const words = () => [...dlg.querySelectorAll<HTMLElement>('.dg-row')].map((r) => (r.textContent ?? '').replace(/\u00a0/g, ' '));
    // (a bold space typed at the end of it)
    const row = dlg.querySelectorAll<HTMLElement>('.dg-row')[1];
    row.focus();
    const at = document.createRange();
    at.selectNodeContents(row);
    at.collapse(false);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(at);
    for (const [inputType, data] of [['formatBold', null], ['insertText', ' ']] as const) row.dispatchEvent(new InputEvent('beforeinput', { inputType, data, bubbles: true, cancelable: true }));
    expect(words()[1]).toBe('Heat ');
    dlg.querySelectorAll<HTMLButtonElement>('[data-act="indent"]')[1].click();
    expect(words()[1]).toBe('Heat');
    dlg.querySelector<HTMLButtonElement>('[data-act="cancel"]')!.click();
    await pending;
  });
});

describe('Drop-downs whose ribbon goes', () => {
  it('the Commands list closes when the File page covers the ribbon', async () => {
    const { readRibbons } = await import('../src/ui/ribbon-custom');
    const { RibbonLive } = await import('../src/ui/ribbon-live');
    document.body.innerHTML = '<div id="doc-ribbon" class="ribbon"><div class="rb-tabs"><button data-doc-tab="home">Home</button></div>'
      + '<div class="rb-panel" data-doc-panel="home"><div class="rb-group"><div class="rb-row"><button data-doc="paste">Paste</button></div><div class="rb-label">Clipboard</div></div></div></div>';
    let prefs = {};
    const live = new RibbonLive({
      ribbons: () => readRibbons(['doc']), get: () => prefs, set: (p: object) => { prefs = p; }, customize: noop,
      saveText: async () => {}, openText: async () => null, flash: noop, menus: () => [],
    } as never);
    const ribbon = document.getElementById('doc-ribbon')!;
    // (as a browser answers: visibility: hidden counts only when it is asked about)
    (ribbon as unknown as { checkVisibility(o?: CheckVisibilityOptions): boolean }).checkVisibility = (o) => !((o?.checkVisibilityCSS || o?.visibilityProperty) && ribbon.style.visibility === 'hidden');
    live.start('doc');
    [...document.querySelectorAll<HTMLButtonElement>('.rb-live-bar button')].find((b) => b.textContent === 'Commands ▾')!.click();
    expect(document.querySelector('.rb-live-palette')).not.toBeNull();
    ribbon.style.visibility = 'hidden';
    document.body.classList.add('backstage-open');
    await tick(20);
    expect(document.querySelector('.rb-live-palette')).toBeNull();
    live.stop();
  });

  it('Symbol and Spacing close when the ribbon is collapsed, and still open from a collapsed ribbon', async () => {
    const { buildTextBar } = await import('../src/ui/text-bar');
    const bar = document.createElement('div'), paragraph = document.createElement('div');
    document.body.append(bar, paragraph);
    buildTextBar(bar, { format: () => true, insert: () => true, state: () => null, back: noop, nothing: noop } as never, { ribbon: { paragraph } });
    const pops = [...document.querySelectorAll<HTMLElement>('body > .cb-pop')];
    const openOne = () => { for (const b of [...bar.querySelectorAll('button'), ...paragraph.querySelectorAll('button')]) { b.click(); if (pops.some((p) => !p.hidden)) return; } };
    openOne();
    expect(pops.some((p) => !p.hidden)).toBe(true);
    document.body.classList.add('ribbon-collapsed');
    await tick();
    expect(pops.every((p) => p.hidden)).toBe(true);
    openOne();
    document.body.classList.add('rb-peek');
    await tick();
    document.body.classList.remove('rb-peek');
    await tick();
    expect(pops.some((p) => !p.hidden)).toBe(true);
  });
});
