// @vitest-environment jsdom
//
// App shell, desktop and settings lows (batch 1306): the update cards in the corner, the SI Project's
// Undo limit, undo names, pop-ups over a window in an older browser, names in the Diagram window, and
// drop-downs whose ribbon goes. Every window, ribbon and project here is built in the test.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import type { AiPrefs } from '../src/ai/link';
import type { SendItem } from '../src/ai/assistant';
import { Editor } from '../src/editor/editor';
import { PASSWORD_NOTE } from '../src/io/ooxml';
import { failedList } from '../src/library/file-index';
import { FileScans } from '../src/library/file-scan';
import { Renderer } from '../src/render/renderer';
import { AssistantBar, type AssistantHost } from '../src/ui/assistant-bar';
import { AnimationUI } from '../src/ui/animation-ui';
import type { Anim } from '../src/deck/animation';
import { askDiagram } from '../src/ui/diagram-dialog';
import { newDiagram } from '../src/design/diagrams';
import { MemoryFolder } from '../src/si/folder';
import { JournalFolder } from '../src/si/journal';
import { popupHost } from '../src/ui/popup-host';
import { UpdateUI } from '../src/ui/update-ui';
import { Workspace, type Tab } from '../src/workspace';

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

describe('Paste in a window’s text box after a copy the browser refused', () => {
  it('leaves the box as it is and says why, instead of pasting the older text still on the clipboard', async () => {
    const at = '../src/ui/window-drop';
    const { stopRefusedPaste } = await import(/* @vite-ignore */ at) as typeof import('../src/ui/window-drop');
    document.body.innerHTML = '<dialog open><input></dialog><textarea></textarea>';
    let refused = true;
    const said: string[] = [], reached: Element[] = [];
    const off = stopRefusedPaste(() => refused, (t) => said.push(t));
    const box = document.querySelector('input')!, page = document.querySelector('textarea')!;
    for (const b of [box, page]) b.addEventListener('paste', () => reached.push(b));
    const paste = (b: Element) => { const e = new Event('paste', { bubbles: true, cancelable: true }); b.dispatchEvent(e); return e.defaultPrevented; };
    expect(paste(box)).toBe(true);
    expect(said).toEqual(['There is no text to paste: the drawing copied last has none.']);
    expect(reached).toEqual([]);
    // (a page's own box, as a Document's, pastes the drawing itself; and once the clipboard holds what was copied, text pastes)
    expect(paste(page)).toBe(false);
    refused = false;
    expect(paste(box)).toBe(false);
    expect(reached).toEqual([page, box]);
    off();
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
    // the ribbon kept open with the drop-down open, then collapsed again
    document.body.classList.remove('ribbon-collapsed');
    await tick();
    expect(pops.some((p) => !p.hidden)).toBe(true);
    document.body.classList.add('ribbon-collapsed');
    await tick();
    expect(pops.every((p) => p.hidden)).toBe(true);
    document.body.classList.remove('ribbon-collapsed');
  });
});

describe('Library ▸ Find Structure in Files ▸ files it could not read', () => {
  it('names the ones with a password first, however many others there are', () => {
    const bad = (path: string, why = 'damaged') => ({ path, why });
    expect(failedList([bad('a.cdx'), bad('b.cdx'), bad('c.cdx'), bad('d.xlsx', PASSWORD_NOTE)], (p) => p)).toBe('d.xlsx (has a password), a.cdx, b.cdx…');
  });
});

describe("Compound Library ▸ noting a saved file's compounds", () => {
  it('waits for the next save when the file was changed while it was being written', () => {
    const scans = new FileScans<object>();
    const tab = {};
    // (what the tab holds is not what the file holds, though nothing changes from here on)
    expect(scans.start(tab, () => 'same', false)()).toBe(false);
    expect(scans.start(tab, () => 'same', true)()).toBe(true);
  });

  it('a scan given up is owed until a save, AutoSave’s too, has the tab as it is', () => {
    const scans = new FileScans<object>();
    const tab = {};
    let edits = 0;
    const stamp = () => String(edits);
    scans.start(tab, stamp);
    expect(scans.owed(tab)).toBe(false);
    scans.start(tab, stamp, false);
    expect(scans.owed(tab)).toBe(true);
    // (AutoSave wrote it whole: this scan makes up for it, unless the tab changes before it is read)
    const still = scans.start(tab, stamp);
    expect(scans.owed(tab)).toBe(false);
    edits++;
    expect(still()).toBe(false);
    expect(scans.owed(tab)).toBe(true);
    expect(scans.start(tab, stamp)()).toBe(true);
    expect(scans.owed(tab)).toBe(false);
  });

  it('a scan given up is due once the change made meanwhile is taken back and the tab is clean', () => {
    const scans = new FileScans<Tab>();
    const due: Tab[] = [];
    const ws: Workspace = new Workspace(new Doc(), {
      leave: noop, enter: noop, flash: noop, measure: (t, s) => t.length * s * 0.5,
      changed: () => { due.push(...scans.due(ws.tabs, (t) => !t.dirty)); },
      pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
      sheets: { read: async () => { throw new Error('no sheets here'); }, write: async () => '' },
      documents: { read: async () => { throw new Error('no documents here'); }, write: async () => new Uint8Array() },
    });
    const tab = ws.newSlides();
    const deck = tab.deck!;
    const stamp = () => `${tab.dirty}|${deck.edits}`;
    tab.savedEdits = deck.edits;
    ws.noteChange(tab);
    // (Add Section, while the file is being written and its name is asked for)
    deck.addSection();
    ws.noteChange(tab);
    scans.start(tab, stamp, !tab.dirty);
    expect(scans.owed(tab)).toBe(true);
    due.length = 0;
    // another tab's news doesn't make it due: it still holds more than its file
    ws.newSlides();
    expect(due).toEqual([]);
    // Cancel: as if the section had never been made
    expect(deck.dropStep(deck.topStep)).toBe(true);
    ws.noteChange(tab);
    expect(due).toEqual([tab]);
    expect(scans.start(tab, stamp, !tab.dirty)()).toBe(true);
    expect(scans.due(ws.tabs, (t) => !t.dirty)).toEqual([]);
  });

  it('a scan stopped by a change that AutoSave has saved since is due at once', () => {
    const scans = new FileScans<object>();
    const tab = {};
    let edits = 0;
    const still = scans.start(tab, () => String(edits));
    edits++;
    expect(scans.due([tab], () => true)).toEqual([]);
    expect(still()).toBe(false);
    expect(scans.due([tab], () => true)).toEqual([tab]);
  });
});

describe('Assistant ▸ the "Will send" list', () => {
  function bar() {
    const now = { tab: {} as object, items: [{ id: 'selection', label: 'the selected structure as SMILES', text: 'CC(=O)O', on: true }] as SendItem[] };
    const prefs: AiPrefs = { provider: 'compatible', model: 'example', base: 'http://localhost:11434/v1', localOnly: true, assistant: true };
    const host: AssistantHost = {
      prefs: () => prefs, savePrefs: noop, mode: () => 'drawing', items: async () => now.items.map((i) => ({ ...i })), apply: async () => '', markStep: () => true,
      undo: noop, position: () => [], openSettings: async () => {}, area: () => new DOMRect(0, 0, 1000, 700), tab: () => now.tab,
    };
    const b = new AssistantBar(host);
    const chips = () => [...b.el.querySelectorAll<HTMLButtonElement>('button.ai-chip')];
    return { now, b, chips, box: b.el.querySelector('textarea')! };
  }

  it('is read again as the question box is clicked, with what is selected now', async () => {
    const { now, b, chips, box } = bar();
    await b.show();
    expect(chips().map((c) => c.textContent)).toEqual(['the selected structure as SMILES']);
    box.blur();
    now.items = [{ id: 'drawing', label: 'the structures in the drawing as SMILES', text: 'CCO', on: true }];
    box.focus();
    await tick();
    expect(chips().map((c) => c.textContent)).toEqual(['the structures in the drawing as SMILES']);
  });

  it('keeps what was left out of a tab while another is in front', async () => {
    const { now, b, chips, box } = bar();
    const first = now.tab;
    const look = async (tab: object) => { box.blur(); now.tab = tab; box.focus(); await tick(); return chips()[0].getAttribute('aria-pressed'); };
    await b.show();
    chips()[0].click();
    expect(await look({})).toBe('true');
    expect(await look(first)).toBe('false');
  });

  it('keeps the last list when the page can’t be read, and sends nothing then', async () => {
    const fetched = vi.fn();
    vi.stubGlobal('fetch', fetched);
    try {
      const { now, b, chips, box } = bar();
      await b.show();
      const good = now.items;
      now.items = { map: () => { throw new Error('unreadable'); } } as never;
      box.blur(); box.focus();
      await tick();
      expect(chips()).toHaveLength(1);
      box.value = 'What is it?';
      [...b.el.querySelectorAll('button')].find((x) => x.textContent === 'Send')!.click();
      await tick();
      expect(fetched).not.toHaveBeenCalled();
      expect(box.value).toBe('What is it?');
      expect(b.el.textContent).toContain('nothing was sent');
      // (the last list was another tab's: it isn't shown for this one)
      now.tab = {};
      await b.show();
      expect(chips()).toHaveLength(0);
      now.items = good;
      await b.show();
      expect(chips()).toHaveLength(1);
    } finally { vi.unstubAllGlobals(); }
  });

  it('keeps what was left out for the tab in front when the question is sent', async () => {
    const sent: string[] = [];
    vi.stubGlobal('fetch', async (_u: string, o: RequestInit) => { sent.push(String(o.body)); return new Response(JSON.stringify({ choices: [{ message: { content: 'Yes.' } }] }), { status: 200, headers: { 'content-type': 'application/json' } }); });
    try {
      const { now, b, chips, box } = bar();
      await b.show();
      box.blur();
      // another tab comes to the front, and its selected structure is left out
      now.tab = {};
      now.items = [{ id: 'selection', label: 'the selected structure as SMILES', text: 'CCO', on: true }];
      box.focus();
      await tick();
      chips()[0].click();
      expect(chips()[0].getAttribute('aria-pressed')).toBe('false');
      box.value = 'What is it?';
      [...b.el.querySelectorAll('button')].find((x) => x.textContent === 'Send')!.click();
      await vi.waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0]).not.toContain('CCO');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('The canvas when its view is replaced', () => {
  let made: Editor | null = null;
  // (nothing is drawn: there is no canvas to draw on here)
  beforeEach(() => { vi.stubGlobal('requestAnimationFrame', () => 0); });
  afterEach(() => { vi.unstubAllGlobals(); });
  afterEach(() => { if (made) made.paused = true; made = null; });
  function canvas() {
    const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
    host.append(scene, overlay);
    document.body.append(host);
    const r = new Renderer(scene, overlay);
    overlay.setPointerCapture = () => {};
    const ed = made = new Editor(new Doc(), r, host);
    ed.setTool('select');
    const ev = (type: string, pointerId: number, pointerType: string, x: number, y = 100) =>
      overlay.dispatchEvent(new PointerEvent(type, { pointerId, pointerType, clientX: x, clientY: y, bubbles: true, cancelable: true }));
    // (a pen seen first: every finger pans and pinches)
    ev('pointerdown', 9, 'pen', 500, 500);
    ev('pointerup', 9, 'pen', 500, 500);
    return { r, ed, ev };
  }

  it('a pinch or a pan under way goes on from the new view', () => {
    const { r, ev } = canvas();
    r.view = { ox: 0, oy: 0, scale: 1 };
    ev('pointerdown', 1, 'touch', 100); ev('pointerdown', 2, 'touch', 200);
    ev('pointermove', 2, 'touch', 210);
    // (Fit, or another tab's view, while the fingers are down)
    r.view = { ox: 300, oy: 0, scale: 5 };
    ev('pointermove', 2, 'touch', 211);
    expect(r.view.scale).toBeCloseTo(5 * 111 / 110, 6);
    ev('pointerup', 2, 'touch', 211);
    r.view = { ox: 40, oy: 50, scale: 2 };
    ev('pointermove', 1, 'touch', 103);
    expect(r.view).toEqual({ ox: 43, oy: 50, scale: 2 });
    ev('pointerup', 1, 'touch', 103);
  });

  it('text being typed is measured at the new zoom', () => {
    const { r, ed } = canvas();
    r.view = { ox: 0, oy: 0, scale: 1 };
    const inside = ed as unknown as { openCaption(c: null, at: { x: number; y: number }): void; captionEd: { h: { view: { scale: number } } } };
    inside.openCaption(null, { x: 10, y: 10 });
    r.view = { ox: 0, oy: 0, scale: 4 };
    expect(inside.captionEd.h.view.scale).toBe(4);
  });
});
