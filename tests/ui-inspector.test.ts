// @vitest-environment jsdom
// Developer ▸ Inspect Element: the names it gives parts of the window, where it says they sit, and
// that clicking while inspecting never runs the clicked command. Names follow WAI-ARIA 1.2 roles
// (https://www.w3.org/TR/wai-aria-1.2/) and Microsoft's Office terms (split button, dialog box launcher,
// Quick Access Toolbar).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiInspector, classify, describe as describePart, findSelector, placesOf, shownName, snapToPart } from '../src/ui/ui-inspector';

function html(s: string): void { document.body.innerHTML = s; }
const q = (sel: string): Element => document.querySelector(sel)!;

afterEach(() => { document.body.innerHTML = ''; document.documentElement.className = ''; });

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
    expect(shownName(q('#g'))).toBe('Paragraph');
    expect(placesOf(q('#main')).map((p) => p.text)).toEqual(['the Paragraph group', 'the Home tab', 'the ribbon (Document mode)']);
  });

  it('names the Side Panel and toolboxes, floating or docked', () => {
    html(`<section class="toolbox floating" data-id="details" aria-label="Side Panel"><div class="tb-head" id="h"></div><button id="x">Style</button></section>
      <section class="toolbox" data-id="main" aria-label="Drawing Tools"><button id="t" title="Bond (B)"><svg></svg></button></section>`);
    expect(classify(q('[data-id=details]')).name).toBe('Side Panel (floating)');
    expect(classify(q('[data-id=main]')).name).toBe('Toolbox (docked)');
    expect(classify(q('#h')).name).toBe('Title Bar');
    expect(placesOf(q('#x'))[0].text).toBe('the Side Panel');
    expect(placesOf(q('#t'))[0].text).toBe('the Drawing Tools toolbox');
    expect(shownName(q('#t'))).toBe('Bond');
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
    expect(findSelector(q('.x'))).toBe('#r span.x.y');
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
    q('#b').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(ran).not.toHaveBeenCalled();
    expect(document.querySelector<HTMLElement>('.uii-card')!.hidden).toBe(false);
    expect(document.querySelector('.uii-title')!.textContent).toBe('Button');
    // the first Esc unpins, the second stops
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(document.querySelector<HTMLElement>('.uii-card')!.hidden).toBe(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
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
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, cancelable: true }));
    expect(copy).toHaveBeenCalledWith(expect.stringMatching(/^Button "Cut" in the Clipboard group/));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', cancelable: true }));
    expect(document.querySelector('.uii-title')!.textContent).toBe('Ribbon Group');
    ins.stop();
  });
});
