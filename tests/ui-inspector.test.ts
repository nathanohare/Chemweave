// @vitest-environment jsdom
// Developer ▸ Inspect Element: the names it gives parts of the window, where it says they sit, and
// that clicking while inspecting never runs the clicked command. Names follow WAI-ARIA 1.2 roles
// (https://www.w3.org/TR/wai-aria-1.2/) and Microsoft's Office terms (split button, dialog box launcher,
// Quick Access Toolbar).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { keymap } from '../src/editor/keymap';
import { UiInspector, devToolFor, classify, describe as describePart, findSelector, placesOf, shownName, snapToPart, type DrawingObject } from '../src/ui/ui-inspector';

function html(s: string): void { document.body.innerHTML = s; }
const q = (sel: string): Element => document.querySelector(sel)!;

const realPoint = document.elementsFromPoint;
afterEach(() => { document.body.innerHTML = ''; document.documentElement.className = ''; document.elementsFromPoint = realPoint; });
/** The inspector's keys go through handleKey, as main.ts calls it before the app's own handlers. */
function press(ins: UiInspector, init: KeyboardEventInit, target: EventTarget = document.body): KeyboardEvent {
  const e = new KeyboardEvent('keydown', { cancelable: true, bubbles: true, ...init });
  Object.defineProperty(e, 'target', { value: target });
  ins.handleKey(e);
  return e;
}

describe('classify', () => {
  it('names standard controls', () => {
    html(`<button id="b">Go</button><button id="t" aria-pressed="true">Bold</button><button id="m" aria-haspopup="menu">File</button>
      <button id="d">Align ▾</button><button id="i"><svg></svg></button><input id="c" type="checkbox"><input id="r" type="range">
      <input id="n" type="number"><input id="x"><select id="s"></select><div id="menu" role="menu"><button id="mi" role="menuitem">Cut</button>
      <button id="mc" role="menuitemcheckbox">Grid</button></div><dialog id="dlg"></dialog>`);
    expect(classify(q('#b')).name).toBe('Button');
    expect(classify(q('#t')).name).toBe('Toggle Button');
    expect(classify(q('#m')).name).toBe('Menu Button');
    expect(classify(q('#d')).name).toBe('Menu Button');
    expect(classify(q('#i')).name).toBe('Icon Button');
    expect(classify(q('#c')).name).toBe('Check Box');
    expect(classify(q('#r')).name).toBe('Slider');
    expect(classify(q('#n')).name).toBe('Spin Box');
    expect(classify(q('#x')).name).toBe('Text Box');
    expect(classify(q('#s')).name).toBe('Drop-Down List');
    expect(classify(q('#menu')).name).toBe('Menu');
    expect(classify(q('#mi')).name).toBe('Menu Item');
    expect(classify(q('#mc')).name).toBe('Menu Item (check)');
    expect(classify(q('#dlg')).name).toMatch(/^Dialog Box/);
  });

  it('names the parts of the ribbon', () => {
    html(`<div class="ribbon" aria-label="Document"><div role="tablist" class="rb-tablist"><button role="tab" data-doc-tab="home">Home</button></div>
      <div class="rb-panel" data-doc-panel="home"><div class="rb-group" id="g"><span class="rb-split" id="sp"><button id="main" title="Bullets">•</button><select id="arrow"></select></span>
      <button class="rb-launch" id="l" title="Paragraph settings">⬊</button><div class="rb-label">Paragraph</div></div></div></div>`);
    expect(classify(q('.ribbon')).name).toBe('Ribbon');
    expect(classify(q('[role=tab]')).name).toBe('Ribbon Tab');
    expect(classify(q('#g')).name).toBe('Ribbon Group');
    expect(classify(q('#sp')).name).toBe('Split Button');
    expect(classify(q('#main')).name).toBe('Split Button (main part)');
    expect(classify(q('#arrow')).name).toBe('Split Button (arrow)');
    expect(classify(q('#l')).name).toBe('Dialog Box Launcher');
    expect(classify(q('#l')).name).toBe('Dialog Box Launcher');
    expect(shownName(q('#g'))).toBe('Paragraph');
    expect(placesOf(q('#main')).map((p) => p.text)).toEqual(['the Paragraph group', 'the Home tab', 'the ribbon (Document mode)']);
  });

  it('names the Side Panel and toolboxes, floating or docked', () => {
    html(`<section class="toolbox floating" data-id="details" aria-label="Side Panel"><div class="tb-head" id="h"></div><button id="x">Style</button></section>
      <section class="toolbox" data-id="main" aria-label="Drawing Tools"><button id="t" title="Bond (B)"><svg></svg></button></section>`);
    expect(classify(q('[data-id=details]')).name).toBe('Side Panel (floating)');
    expect(classify(q('[data-id=main]')).name).toBe('Toolbox (docked)');
    expect(classify(q('#h')).name).toBe('Toolbox Title Bar');
    expect(placesOf(q('#x'))[0].text).toBe('the Side Panel');
    expect(placesOf(q('#t'))[0].text).toBe('the Drawing Tools toolbox');
    expect(shownName(q('#t'))).toBe('Bond');
    // the toolbox's own name, not its "drag to move" tooltip
    document.querySelector('#h')!.innerHTML = '<span class="tb-title">Side Panel</span>';
    (q('#h') as HTMLElement).title = 'Drag to move';
    expect(shownName(q('#h'))).toBe('Side Panel');
  });
});

describe('names from real markup', () => {
  it('names both halves of a split button made of two buttons (index.html: Make Editable, New Slide)', () => {
    document.body.innerHTML = `<span class="rb-split"><button class="rb-big" data-cmd="make-editable">Make Editable</button><button class="rb-fly-btn" aria-haspopup="menu">▾</button><div class="rb-fly-menu" role="menu"></div></span>`;
    expect(classify(q('.rb-big')).name).toBe('Split Button (main part)');
    expect(classify(q('.rb-fly-btn')).name).toBe('Split Button (arrow)');
    expect(classify(q('[role=menu]')).name).toBe('Menu');
  });

  it('uses the words on screen, without the shortcut, over a long tooltip', () => {
    document.body.innerHTML = `<div role="menu"><button role="menuitem" title="Select something to cut">Cut<kbd>Ctrl+X</kbd></button></div><label>Width <input id="w" type="number"></label>`;
    expect(shownName(q('[role=menuitem]'))).toBe('Cut');
    expect(shownName(q('#w'))).toBe('Width');
  });

  it('calls a file\'s tab a Document Tab, and a header inside a window nothing special', () => {
    document.body.innerHTML = `<div id="tabs"><div class="tab" role="tab">Canvas 1</div></div><dialog open><header id="h">Title</header></dialog>`;
    expect(classify(q('.tab')).name).toBe('Document Tab');
    expect(classify(q('#h')).name).not.toMatch(/Title Bar/);
  });

  it('gives a selector that finds only this element', () => {
    document.body.innerHTML = `<div id="r1"><button data-cmd="paste">P</button></div><div id="r2"><button data-cmd="paste">P</button><button data-cmd="paste">P</button></div>`;
    const second = document.querySelectorAll('#r2 [data-cmd]')[1];
    const sel = findSelector(second);
    expect(document.querySelectorAll(sel)).toHaveLength(1);
    expect(document.querySelector(sel)).toBe(second);
  });
});

describe('snapToPart', () => {
  it('climbs from an icon or text to the control around it', () => {
    html(`<div class="rb-group"><button id="b"><svg><path id="p"/></svg><span id="s">Number Compounds</span></button><div class="rb-label">Scheme</div></div>`);
    expect(snapToPart(q('#p'))).toBe(q('#b'));
    expect(snapToPart(q('#s'))).toBe(q('#b'));
    expect(snapToPart(q('.rb-label'))).toBe(q('.rb-label'));
  });
});

describe('findSelector and the copied description', () => {
  it('prefers an id, then a command attribute, then classes under the nearest id', () => {
    html(`<div id="r"><button id="own">A</button><button data-cmd="paste">Paste</button><span class="x y">t</span></div>`);
    expect(findSelector(q('#own'))).toBe('#own');
    expect(findSelector(q('[data-cmd]'))).toBe('[data-cmd="paste"]');
    expect(findSelector(q('.x'))).toBe('span.x.y');
  });

  it('says what the part is, where it sits and how to find it', () => {
    html(`<div class="ribbon" aria-label="Canvas"><div class="rb-group"><button data-cmd="paste" title="Paste (Ctrl+V)">Paste</button><div class="rb-label">Clipboard</div></div></div>`);
    const s = describePart(q('[data-cmd]'));
    expect(s).toMatch(/^Button "Paste" in the Clipboard group of the ribbon \(Canvas mode\)\. Find it with \[data-cmd="paste"\]\. Size /);
  });
});

describe('UiInspector', () => {
  it('swallows clicks so the clicked command never runs, pins the part, and stops on Esc', () => {
    html(`<button id="b">Delete Everything</button>`);
    const ran = vi.fn();
    q('#b').addEventListener('click', ran);
    const stopped = vi.fn();
    const ins = new UiInspector({ copy: () => {}, onStop: stopped });
    ins.start();
    expect(document.getElementById('ui-inspector')).not.toBeNull();
    // jsdom has no layout: point the inspector at the button directly
    (document as unknown as { elementsFromPoint: (x: number, y: number) => Element[] }).elementsFromPoint = () => [q('#b')];
    q('#b').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    expect(ran).not.toHaveBeenCalled();
    expect(document.querySelector<HTMLElement>('.uii-card')!.hidden).toBe(false);
    expect(document.querySelector('.uii-title')!.textContent).toBe('Button');
    // the first Esc unpins, the second stops
    press(ins, { key: 'Escape' });
    expect(document.querySelector<HTMLElement>('.uii-card')!.hidden).toBe(true);
    press(ins, { key: 'Escape' });
    expect(ins.on).toBe(false);
    expect(stopped).toHaveBeenCalledOnce();
    expect(document.getElementById('ui-inspector')).toBeNull();
    // and clicks work again
    q('#b').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(ran).toHaveBeenCalledOnce();
  });

  it('copies the description of the pinned part with Ctrl+C, and ↑ selects the part around it', () => {
    html(`<div class="rb-group" id="g"><button id="b" title="Cut">Cut</button><div class="rb-label">Clipboard</div></div>`);
    const copy = vi.fn();
    const ins = new UiInspector({ copy });
    ins.start();
    ins.pin(q('#b'));
    press(ins, { key: 'c', ctrlKey: true });
    expect(copy).toHaveBeenCalledWith(expect.stringMatching(/^Button "Cut" in the Clipboard group/));
    press(ins, { key: 'ArrowUp' });
    expect(document.querySelector('.uii-title')!.textContent).toBe('Ribbon Group');
    ins.stop();
  });

  it('leaves the arrows and Ctrl+C to a field being typed in, and keeps letters from running tools', () => {
    document.body.innerHTML = `<div class="rb-group"><button id="b">Cut</button><div class="rb-label">Clipboard</div></div><input id="f">`;
    const copy = vi.fn();
    const ins = new UiInspector({ copy });
    ins.start();
    ins.pin(q('#b'));
    expect(press(ins, { key: 'ArrowUp' }, q('#f')).defaultPrevented).toBe(false);
    expect(press(ins, { key: 'c', ctrlKey: true }, q('#f')).defaultPrevented).toBe(false);
    expect(copy).not.toHaveBeenCalled();
    expect(document.querySelector('.uii-title')!.textContent).toBe('Button');
    // "e" is the eraser's key in the drawing: while inspecting it does nothing
    expect(press(ins, { key: 'e' }).defaultPrevented).toBe(true);
    // Alt (menus) and Ctrl+, (Settings) still reach the app, so they can be opened and inspected
    expect(press(ins, { key: 'f', altKey: true }).defaultPrevented).toBe(false);
    expect(press(ins, { key: ',', ctrlKey: true }).defaultPrevented).toBe(false);
    ins.stop();
  });

  it('names the focused control for a click made with Enter (no pointer position)', () => {
    document.body.innerHTML = `<button id="a">Far</button><button id="b">Focused</button>`;
    const ins = new UiInspector({ copy: () => {} });
    ins.start();
    document.elementsFromPoint = () => [q('#a')];
    q('#b').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 }));
    expect(document.querySelector('.uii-v')!.textContent).toBe('Focused');
    ins.stop();
  });

  it('moves into an open modal window, so it shows above it and its card can be clicked', () => {
    document.body.innerHTML = `<dialog id="d"><button>OK</button></dialog>`;
    const d = q('#d') as HTMLDialogElement;
    // jsdom has no top layer: stand in for showModal()
    d.setAttribute('open', '');
    d.matches = ((sel: string) => sel === ':modal' || Element.prototype.matches.call(d, sel)) as typeof d.matches;
    const ins = new UiInspector({ copy: () => {} });
    ins.start();
    expect(document.getElementById('ui-inspector')!.parentElement).toBe(d);
    ins.stop();
  });

  it('stays usable when the File page makes the rest of the window inert', async () => {
    const ins = new UiInspector({ copy: () => {} });
    ins.start();
    const root = document.getElementById('ui-inspector')!;
    root.setAttribute('inert', '');
    await new Promise((r) => setTimeout(r, 0));
    expect(root.hasAttribute('inert')).toBe(false);
    ins.stop();
  });

  it('stops the card\'s own clicks from reaching the app', () => {
    document.body.innerHTML = `<button id="b">Cut</button>`;
    const seen = vi.fn();
    document.addEventListener('pointerdown', seen);
    const ins = new UiInspector({ copy: () => {} });
    ins.start();
    ins.pin(q('#b'));
    q('.uii-card .uii-btn').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(seen).not.toHaveBeenCalled();
    document.removeEventListener('pointerdown', seen);
    ins.stop();
  });
});

describe('start keys', () => {
  it('finds the tool from the key map, as main.ts does before any other key handler', () => {
    expect(devToolFor(keymap.lookup('command', 'Ctrl+Alt+Shift+I'))).toBe('inspect-element');
    expect(devToolFor(keymap.lookup('command', 'Ctrl+Alt+Shift+N'))).toBe('annotate-window');
    expect(devToolFor(keymap.lookup('command', 'Ctrl+S'))).toBeNull();
    expect(devToolFor(null)).toBeNull();
  });
});

describe('drawing objects', () => {
  it('names the atom or bond under the pointer from the drawing, not the canvas', () => {
    document.body.innerHTML = `<canvas id="c"></canvas>`;
    const copy = vi.fn();
    const atom = { key: 'atom:3', name: 'Atom', label: 'N', box: { left: 10, top: 10, width: 8, height: 8 }, fields: [['Id', '3'], ['z', '7']] as [string, string][], code: 'doc.atoms.get(3)', cdxml: () => '<CDXML/>' };
    const ins = new UiInspector({ copy, drawingAt: () => atom });
    ins.start();
    document.elementsFromPoint = () => [q('#c')];
    q('#c').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: 14, clientY: 14 }));
    expect(document.querySelector('.uii-title')!.textContent).toBe('Atom');
    press(ins, { key: 'c', ctrlKey: true });
    expect(copy).toHaveBeenLastCalledWith('Atom "N" in the drawing. Find it with doc.atoms.get(3). Id 3; z 7.');
    (Array.from(document.querySelectorAll('.uii-card .uii-btn')).find((b) => b.textContent === 'Copy CDXML') as HTMLButtonElement).click();
    expect(copy).toHaveBeenLastCalledWith('<CDXML/>', 'Atom as CDXML');
    ins.stop();
  });
});

describe('round 2: the tools never let the app see their own controls or the drawing keys', () => {
  it('runs a card button without the app\'s outside-click handlers seeing the press or the click', () => {
    html(`<div role="menu" id="m"><button role="menuitem" id="mi">Cut</button></div>`);
    const copy = vi.fn();
    const closer = vi.fn();
    document.addEventListener('pointerdown', closer, true);
    document.addEventListener('mousedown', closer, true);
    document.addEventListener('click', closer, true);
    const ins = new UiInspector({ copy });
    ins.start();
    ins.pin(q('#mi'));
    const btn = Array.from(document.querySelectorAll('.uii-card .uii-btn')).find((b) => b.textContent === 'Copy Description') as HTMLButtonElement;
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
    btn.dispatchEvent(down);
    btn.click();
    expect(closer).not.toHaveBeenCalled();
    // a press on the button keeps the focus where it was
    expect(down.defaultPrevented).toBe(true);
    expect(copy).toHaveBeenCalledWith(expect.stringMatching(/^Menu Item "Cut"/));
    ins.stop();
    document.removeEventListener('pointerdown', closer, true);
    document.removeEventListener('mousedown', closer, true);
    document.removeEventListener('click', closer, true);
  });

  it('swallows the arrows, Enter and F-keys on the drawing, but not in a menu; Alt+letter only when unbound', () => {
    html(`<canvas id="c" tabindex="0"></canvas><div role="menu"><button role="menuitem" id="mi">Cut</button></div>`);
    const ins = new UiInspector({ copy: () => {} });
    ins.start();
    for (const key of ['ArrowLeft', 'Enter', 'Home', 'F6', 'F1']) expect(press(ins, { key }, q('#c')).defaultPrevented, key).toBe(true);
    expect(press(ins, { key: 'ArrowUp', altKey: true }, q('#c')).defaultPrevented).toBe(true);
    for (const key of ['ArrowDown', 'Enter', 'x']) expect(press(ins, { key }, q('#mi')).defaultPrevented, key).toBe(false);
    expect(press(ins, { key: 'F10' }, q('#c')).defaultPrevented).toBe(false);
    expect(press(ins, { key: 'Tab' }, q('#c')).defaultPrevented).toBe(false);
    ins.stop();
  });

  it('names the File tab and File page, a button that opens a window, and a label without its drop-down\'s options', () => {
    html(`<div id="backstage" role="dialog"></div><button class="rb-file" aria-haspopup="dialog">File</button>
      <button id="w" aria-haspopup="dialog">Settings…</button>
      <label id="l">Save as <select id="s"><option>Pictures (SVG and PNG)</option><option>ChemDraw objects</option></select></label>
      <button id="two"><div>Add</div><div>Ring</div></button><button id="h">Na<sub>2</sub>SO<sub>4</sub></button>`);
    expect(classify(q('#backstage')).name).toBe('File Page');
    expect(classify(q('.rb-file')).name).toBe('File Tab');
    expect(classify(q('#w')).name).toBe('Button');
    expect(shownName(q('#s'))).toBe('Save as');
    expect(shownName(q('#two'))).toBe('Add Ring');
    expect(shownName(q('#h'))).toBe('Na2SO4');
    // an "i" is an Info Button named by nothing (its tip is a sentence); a Settings page is a page
    html(`<span class="info-icon" role="button" aria-label="A long tip that says a great deal more than forty characters.">i</span><dialog class="embedded" open><h2>General</h2></dialog>`);
    expect(classify(q('.info-icon')).name).toBe('Info Button');
    expect(shownName(q('.info-icon'))).toBe('');
    expect(classify(q('dialog')).name).toBe('Settings Page');
  });

  it('comes back when the window holding it is taken off the page', async () => {
    html(`<dialog id="d"></dialog>`);
    const d = q('#d') as HTMLDialogElement;
    d.showModal = function () { this.setAttribute('open', ''); };
    (d as unknown as { matches: (s: string) => boolean }).matches = (s: string) => s === ':modal' || Element.prototype.matches.call(d, s);
    d.showModal();
    const ins = new UiInspector({ copy: () => {} });
    ins.start();
    d.remove();
    await new Promise((r) => setTimeout(r, 0));
    expect(document.getElementById('ui-inspector')?.isConnected).toBe(true);
    ins.stop();
  });
});

describe('round 3: a pinned drawing object', () => {
  it('follows the drawing as it pans or zooms, and lets go when it is gone', async () => {
    html(`<canvas id="c"></canvas>`);
    let box = { left: 10, top: 10, width: 8, height: 8 };
    let there = true;
    const make = (): DrawingObject | null => (there ? { key: 'atom:1', name: 'Atom', label: 'C', box, fields: [['ID', '1']], code: 'doc.atoms.get(1)', cdxml: () => '', refresh: make } : null);
    const ins = new UiInspector({ copy: () => {} });
    ins.start();
    ins.pin(q('#c'), make());
    box = { left: 200, top: 120, width: 8, height: 8 };
    await new Promise((r) => setTimeout(r, 60));
    const content = document.querySelector<HTMLElement>('.uii-content')!;
    expect([content.style.left, content.style.top]).toEqual(['200px', '120px']);
    there = false;
    await new Promise((r) => setTimeout(r, 60));
    expect(document.querySelector<HTMLElement>('.uii-card')!.hidden).toBe(true);
    ins.stop();
  });
});
