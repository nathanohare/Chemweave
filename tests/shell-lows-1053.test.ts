// @vitest-environment jsdom
//
// Batch 1053, the app shell's low-severity fixes: the error log kept when it can't be read, the
// File Types and Explorer Integration's "Open with", copies of menu commands in a group of your own, a tip shown by
// pointing at an "i" and a click outside a window, the User Guide's search, files dropped behind a
// window, the Document panel's tip, and Paste after a refused copy.
//
// Every window, store and drawing here is built in the test. Functions new in this branch are read
// inside the tests, so the file loads on the code before the fixes.

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { memoryStore, putText, getText, type KeepStore } from '../src/keep/store';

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
  (await import('../src/ui/modal-guard')).installModalGuard();
});

afterEach(() => {
  for (const d of document.querySelectorAll('dialog')) d.close();
  document.body.replaceChildren();
});

/** A store as the desktop app's is: a read that fails gives null (as when nothing is kept), and only the checked read says it failed. */
function failingReads(base: ReturnType<typeof memoryStore>, unreadable: (key: string) => boolean): KeepStore {
  return {
    ...base,
    get: async (key) => (unreadable(key) ? null : base.get(key)),
    getChecked: async (key) => { if (unreadable(key)) throw new Error('The file is locked by another program.'); return base.get(key); },
  };
}

describe('Diagnostics ▸ an error log or crash report that could not be read', () => {
  it('leaves the earlier log as it is rather than writing this session alone over it', async () => {
    const { Diagnostics } = await import('../src/diagnostics');
    const base = memoryStore();
    await putText(base, 'diagnostics/log.txt', 'earlier session line\n');
    const d = new Diagnostics({ store: failingReads(base, (k) => k === 'diagnostics/log.txt') });
    await d.start();
    d.record('error', 'boom');
    await d.write();
    expect(await getText(base, 'diagnostics/log.txt')).toBe('earlier session line\n');
    // (this session's log is kept beside it)
    const side = [...base.files.keys()].filter((k) => /^diagnostics\/log-.+\.txt$/.test(k));
    expect(side).toHaveLength(1);
    expect(await getText(base, side[0])).toContain('boom');
  });

  it('keeps a crash report it read, beside an earlier log it could not read', async () => {
    const { Diagnostics } = await import('../src/diagnostics');
    const base = memoryStore();
    await putText(base, 'diagnostics/log.txt', 'earlier session line\n');
    await putText(base, 'diagnostics/panic-2.txt', 'thread main panicked at the end');
    const d = new Diagnostics({ store: failingReads(base, (k) => k === 'diagnostics/log.txt') });
    await d.start();
    const side = [...base.files.keys()].filter((k) => /^diagnostics\/log-.+\.txt$/.test(k));
    expect(side).toHaveLength(1);
    expect(await getText(base, side[0])).toContain('thread main panicked at the end');
  });

  it('writes nothing before the earlier log is read', async () => {
    const { Diagnostics } = await import('../src/diagnostics');
    const base = memoryStore();
    await putText(base, 'diagnostics/log.txt', 'earlier session line\n');
    const d = new Diagnostics({ store: base });
    d.record('error', 'too soon');
    await d.write();
    expect(await getText(base, 'diagnostics/log.txt')).toBe('earlier session line\n');
  });

  it('leaves a session marker it could not read for the next start, not taken for a close', async () => {
    const { Diagnostics } = await import('../src/diagnostics');
    const base = memoryStore();
    await putText(base, 'diagnostics/sessions/old.json', JSON.stringify({ session: 'old', started: 1, beat: 2, version: '' }));
    const d = new Diagnostics({ store: failingReads(base, (k) => k.endsWith('old.json')), markers: true, oneCopy: true });
    expect(await d.start()).toBeNull();
    expect(base.files.has('diagnostics/sessions/old.json')).toBe(true);
    await d.end();
  });

  it('keeps a crash report it could not read for the next start', async () => {
    const { Diagnostics } = await import('../src/diagnostics');
    const base = memoryStore();
    await putText(base, 'diagnostics/panic-1.txt', 'thread main panicked');
    const d = new Diagnostics({ store: failingReads(base, (k) => k.endsWith('panic-1.txt')) });
    await d.start();
    expect(base.files.has('diagnostics/panic-1.txt')).toBe(true);
  });
});

describe('File Types and Explorer Integration ▸ the File Types help', () => {
  const host = (platform: 'windows' | 'mac' | 'linux') => ({
    platform, get: async () => ['cdxml'], set: async () => {}, openDefaults: async () => {},
    objects: { get: async () => false, set: async () => {} }, figures: { get: () => true, set: () => {} }, flash: () => {},
  });
  const tips = () => [...document.querySelectorAll<HTMLElement>('.file-types .info-icon')].map((i) => i.dataset.tip ?? '');

  it('names Explorer\'s menu "Open with", as Windows does', async () => {
    const { fileTypesPage } = await import('../src/ui/file-types-page');
    await fileTypesPage(host('windows'));
    const help = tips().find((t) => t.includes('Explorer'))!;
    expect(help).toContain('under Open with in Explorer');
  });

  it('lists every file type of the list on a Mac and on Linux', async () => {
    const { fileTypesPage, FILE_TYPES } = await import('../src/ui/file-types-page');
    for (const p of ['mac', 'linux'] as const) {
      await fileTypesPage(host(p));
      const help = tips().find((t) => t.startsWith('Chemweave is offered for'))!;
      for (const t of FILE_TYPES) expect(help, `${p} .${t.ext}`).toContain(`.${t.ext}`);
      document.body.replaceChildren();
    }
  });

  it('names the types the Mac and Linux apps are set up to open, no more and no fewer', async () => {
    const { FILE_TYPES } = await import('../src/ui/file-types-page');
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    for (const f of ['tauri.macos.conf.json', 'tauri.linux.conf.json']) {
      const conf = JSON.parse(readFileSync(join(__dirname, '../src-tauri', f), 'utf8')) as { bundle: { fileAssociations: { ext: string[] }[] } };
      expect(conf.bundle.fileAssociations.flatMap((a) => a.ext), f).toEqual(FILE_TYPES.map((t) => t.ext));
    }
  });
});

describe('Customize the Ribbon ▸ a menu command that is on or off, copied into a group of your own', () => {
  it('shows pressed while its menu item is ticked (Atom Keypad)', async () => {
    const { mirrorPressed } = await import('../src/ui/ribbon-custom');
    document.body.innerHTML = '<div class="menu-wrap"><button role="menuitemcheckbox" aria-checked="false" data-cmd="atom-keypad">Atom Keypad</button></div>'
      + '<div class="rb-own"><button type="button" data-own-cmd="atom-keypad">Atom Keypad</button></div>';
    const mo = mirrorPressed(document.body);
    const copy = document.querySelector<HTMLElement>('[data-own-cmd]')!;
    document.querySelector('[data-cmd="atom-keypad"]')!.setAttribute('aria-checked', 'true');
    await tick();
    expect(copy.getAttribute('aria-pressed')).toBe('true');
    document.querySelector('[data-cmd="atom-keypad"]')!.setAttribute('aria-checked', 'false');
    await tick();
    expect(copy.getAttribute('aria-pressed')).toBe('false');
    mo.disconnect();
  });

  it('starts pressed for a ticked radio menu item, as for a ticked checkbox', async () => {
    const { ownButton } = await import('../src/ui/ribbon-custom');
    document.body.innerHTML = '<div class="menu-wrap"><button role="menuitemradio" aria-checked="true" data-cmd="view-normal"><span>Normal</span></button></div><div class="ribbon"></div>';
    const b = ownButton({ el: document.querySelector<HTMLElement>('.ribbon')! } as never, 'cmd:view-normal', { run: () => {} });
    expect(b?.getAttribute('aria-pressed')).toBe('true');
  });

  it('stays pressed while its ribbon button is, when the menu item\'s tick is taken away', async () => {
    const { mirrorPressed } = await import('../src/ui/ribbon-custom');
    document.body.innerHTML = '<div class="menu-wrap"><button role="menuitemcheckbox" aria-checked="true" data-cmd="sel-pane">Selection Pane</button></div>'
      + '<div class="ribbon"><button aria-pressed="true" data-cmd="sel-pane">Selection Pane</button></div>'
      + '<div class="rb-own"><button type="button" aria-pressed="true" data-own-cmd="sel-pane">Selection Pane</button></div>';
    const mo = mirrorPressed(document.body);
    document.querySelector('.menu-wrap [data-cmd]')!.removeAttribute('aria-checked');
    await tick();
    expect(document.querySelector('[data-own-cmd]')!.getAttribute('aria-pressed')).toBe('true');
    mo.disconnect();
  });
});

/** A click as the browser sends it, at a point, aimed at `on`. */
function clickAt(on: Element, x: number, y: number): void {
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
    on.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y }));
  }
}

describe('Clicking outside a window ▸ an "i" tip shown by Tab, not pinned', () => {
  it('closes the window on the first click outside', async () => {
    await import('../src/ui/outside-click');
    const { infoIcon } = await import('../src/ui/info-tip');
    const d = document.createElement('dialog');
    d.innerHTML = '<h2>Orbital</h2>';
    const icon = infoIcon('How the phases are drawn.');
    d.querySelector('h2')!.append(icon);
    document.body.append(d);
    d.showModal();
    // (Tab onto the "i" shows its tip until the focus leaves)
    icon.dispatchEvent(new KeyboardEvent('keyup', { key: 'Tab', bubbles: true }));
    await tick(5);
    expect(d.querySelector('.info-pop')).not.toBeNull();
    d.getBoundingClientRect = () => new DOMRect(300, 100, 400, 300);
    clickAt(d, 20, 20);
    await tick();
    expect(d.open).toBe(false);
  });
});

type GuideInside = { build(): void; texts: Map<string, string>; titles: Map<string, string>; find(q: string): void; show(page: string, anchor: string): Promise<void>; el: HTMLElement };

describe('User Guide ▸ Search', () => {
  it('finds a page by its name in the list on the left (Overview)', async () => {
    const { GuideWindow } = await import('../src/ui/guide-window');
    const w = new GuideWindow(() => {}) as unknown as GuideInside;
    w.build();
    w.texts.clear();
    w.texts.set('README.md', '# Chemweave user guide\n\nWelcome words.\n\n## Starting\n\nMore words.\n');
    w.titles.set('README.md', 'Contents');
    w.find('overview');
    const hits = [...w.el.querySelectorAll<HTMLAnchorElement>('.gw-hits a')];
    expect(hits.map((a) => a.getAttribute('href'))).toEqual(['#chemweave-user-guide']);
  });

  it('takes each of two sections with the same heading to its own place', async () => {
    const { GuideWindow } = await import('../src/ui/guide-window');
    const w = new GuideWindow(() => {}) as unknown as GuideInside;
    w.build();
    w.texts.clear();
    w.texts.set('guide/zeta.md', '# Zeta\n\nOpening.\n\n## Example\n\nalpha words\n\n## Example\n\nalpha more\n');
    w.titles.set('guide/zeta.md', 'Zeta');
    w.find('alpha');
    const hits = [...w.el.querySelectorAll<HTMLAnchorElement>('.gw-hits a')];
    expect(hits.map((a) => a.getAttribute('href'))).toEqual(['#example', '#example-1']);
  });

  it('gives each heading the same place on the page, in search and in Search Commands', async () => {
    const gw = await import('../src/ui/guide-window');
    const md = '# Eta &amp; *Theta* #\n\nOpening.\n\n## Setup\n\nalpha one\n\nSetup\n-----\n\nalpha two\n\n~~~\n## not a heading\n~~~\n\n## Setup 1 ##\n\nalpha three\n\n## **Bold** `code` &#169;\n\nalpha four\n';
    const w = new gw.GuideWindow(() => {}) as unknown as GuideInside;
    w.build();
    w.texts.clear();
    w.texts.set('guide/eta.md', md);
    w.titles.set('guide/eta.md', 'Eta');
    await w.show('guide/eta.md', '');
    const shown = [...w.el.querySelectorAll('h1, h2, h3, h4, h5, h6')].map((h) => h.id);
    // (GitHub's way: the second "Setup" is setup-1, so the heading "Setup 1" goes on to setup-1-1)
    expect(shown).toEqual(['eta--theta', 'setup', 'setup-1', 'setup-1-1', 'bold-code-']);
    expect(gw.headingsOf('guide/eta.md', md).map((h) => h.anchor)).toEqual(['', 'setup', 'setup-1', 'setup-1-1', 'bold-code-']);
    expect(gw.headingsOf('guide/eta.md', md)[0].title).toBe('Eta & Theta');
    w.find('alpha');
    const hits = [...w.el.querySelectorAll<HTMLAnchorElement>('.gw-hits a')];
    expect(hits.map((a) => a.getAttribute('href'))).toEqual(['#setup', '#setup-1', '#setup-1-1', '#bold-code-']);
    expect(hits[3].textContent).toBe('Bold code ©');
  });
});

describe('Files ▸ dropped behind a window', () => {
  it('the pointer shows no "copy" over the page, and a drop box in the window still takes files', async () => {
    const wd = await import('../src/ui/window-drop') as unknown as Record<string, unknown>;
    const refuse = wd.refuseDropBehindWindow as (e: unknown) => boolean;
    expect(typeof refuse).toBe('function');
    expect(String(wd.DROP_BEHIND_WINDOW)).toMatch(/dialog box is open: close it first/);
    const d = document.createElement('dialog');
    // (jsdom's stand-in opens it without the top layer: it is taken as modal, as a browser's is)
    d.matches = ((sel: string) => sel === ':modal' || Element.prototype.matches.call(d, sel)) as never;
    document.body.append(d);
    d.showModal();
    const over = { defaultPrevented: false, dataTransfer: { dropEffect: 'copy' } };
    expect(refuse(over)).toBe(true);
    expect(over.dataTransfer.dropEffect).toBe('none');
    // (a drop box in the window cancelled the event first: its own pointer stays)
    const inBox = { defaultPrevented: true, dataTransfer: { dropEffect: 'copy' } };
    expect(refuse(inBox)).toBe(false);
    expect(inBox.dataTransfer.dropEffect).toBe('copy');
    d.close();
    const none = { defaultPrevented: false, dataTransfer: { dropEffect: 'copy' } };
    expect(refuse(none)).toBe(false);
  });

  it('says so inside the dialog box on top, only once the drag is off what the dialog box holds', async () => {
    const wd = await import('../src/ui/window-drop') as unknown as Record<string, unknown>;
    const behind = wd.dragBehindWindow as (e: unknown) => boolean;
    const say = wd.sayInTopWindow as (text: string) => void;
    const d = document.createElement('dialog');
    d.matches = ((sel: string) => sel === ':modal' || Element.prototype.matches.call(d, sel)) as never;
    d.innerHTML = '<h2>Title</h2><div class="box"></div>';
    document.body.append(d);
    d.showModal();
    // (on its title or a box in it: on its way to a drop box, nothing said)
    expect(behind({ target: d.querySelector('h2') })).toBe(false);
    expect(behind({ target: d.querySelector('.box') })).toBe(false);
    // (its frame or backdrop, or the page behind it)
    expect(behind({ target: d })).toBe(true);
    expect(behind({ target: document.body })).toBe(true);
    say(String(wd.DROP_BEHIND_WINDOW));
    const note = d.querySelector<HTMLElement>('.window-note');
    expect(note?.textContent).toBe(String(wd.DROP_BEHIND_WINDOW));
    expect(note?.getAttribute('role')).toBe('status');
    say(String(wd.DROP_BEHIND_WINDOW));
    expect(d.querySelectorAll('.window-note')).toHaveLength(1);
  });
});

describe('Document ▸ the side panel with nothing pinned', () => {
  it('its "i" names the Dialog Box Launcher, not a ⬊ sign', async () => {
    const { DocPanel } = await import('../src/ui/doc-panel');
    const body = document.createElement('div');
    document.body.append(body);
    try { new DocPanel(body, { file: () => null, picked: () => null } as never); } catch { /* only the note is read */ }
    const tip = body.querySelector<HTMLElement>('.dp-note .info-icon')?.dataset.tip ?? '';
    expect(tip).toContain('Paragraph, Style, Page Setup and Header settings');
    expect(tip).not.toContain('⬊');
    expect(tip).toContain('Dialog Box Launcher');
  });
});

describe('Copy and paste ▸ text copied after a drawing the browser refused', () => {
  const nav = navigator as unknown as { clipboard?: unknown };
  const realClip = nav.clipboard;
  const g = globalThis as unknown as { ClipboardItem?: unknown; Path2D?: unknown };
  const realItem = g.ClipboardItem, realPath = g.Path2D;
  const proto = HTMLCanvasElement.prototype as unknown as { getContext: unknown };
  const realCtx = proto.getContext;
  afterEach(async () => {
    (await import('../src/io/clipboard')).forgetCopy();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: realClip });
    g.ClipboardItem = realItem; g.Path2D = realPath; proto.getContext = realCtx;
  });

  it('is what Paste gives, not the refused drawing', async () => {
    const { copyDrawing, readWebClipboard } = await import('../src/io/clipboard');
    let held = 'older text';
    g.ClipboardItem = class { static supports() { return false; } constructor(public items: Record<string, unknown>) {} };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { write: async () => { throw new Error('NotAllowedError'); }, writeText: async (t: string) => { held = t; }, readText: async () => held, read: async () => [] },
    });
    const ctx: unknown = new Proxy({}, { get: (_, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 7, actualBoundingBoxDescent: 2 }) : () => ctx), set: () => true });
    proto.getContext = () => ctx;
    g.Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
    const d = new Doc();
    d.edit('Draw', () => { const a = d.addAtom(100, 100).id, b = d.addAtom(112.5, 92.8).id; d.addBond(a, b); });
    expect(await copyDrawing(d, null)).toMatch(/would not take the picture/);
    // (right after the refusal, Paste gives the drawing)
    expect((await readWebClipboard()).kind).toBe('drawing');
    // a command copies text through the clipboard itself, without telling the drawing's copy
    await (navigator as unknown as { clipboard: { writeText(t: string): Promise<void> } }).clipboard.writeText('Report: two peaks');
    const got = await readWebClipboard();
    expect(got.kind).toBe('text');
  });

  it('still gives the drawing when the later text write fails too', async () => {
    const { copyDrawing, readWebClipboard } = await import('../src/io/clipboard');
    const held = 'older text';
    g.ClipboardItem = class { static supports() { return false; } constructor(public items: Record<string, unknown>) {} };
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { write: async () => { throw new Error('NotAllowedError'); }, writeText: () => { throw new Error('NotAllowedError'); }, readText: async () => held, read: async () => [] },
    });
    const ctx: unknown = new Proxy({}, { get: (_, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 7, actualBoundingBoxDescent: 2 }) : () => ctx), set: () => true });
    proto.getContext = () => ctx;
    g.Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
    const d = new Doc();
    d.edit('Draw', () => { const a = d.addAtom(100, 100).id, b = d.addAtom(112.5, 92.8).id; d.addBond(a, b); });
    expect(await copyDrawing(d, null)).toMatch(/would not take the picture/);
    // (a write that throws at once comes back as a failed promise)
    const w = (navigator as unknown as { clipboard: { writeText(t: string): Promise<void> } }).clipboard.writeText('Report: two peaks');
    await expect(w).rejects.toThrow('NotAllowedError');
    expect((await readWebClipboard()).kind).toBe('drawing');
  });
});
