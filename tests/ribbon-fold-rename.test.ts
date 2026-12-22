// @vitest-environment jsdom
//
// A folded group (Format Favorites) keeps its picture when the ribbon is laid out again after a
// group is dragged: renaming it touches only its words.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyRibbon, readRibbons, ribbonMenuWanted } from '../src/ui/ribbon-custom';
import { fitRow } from '../src/ui/ribbon-fit';

describe('a folded group after the ribbon is rearranged', () => {
  it('keeps its icon and shows its name only as words', () => {
    document.body.innerHTML = `<div id="doc-ribbon" class="ribbon"><div class="rb-tabs"><button data-doc-tab="home">Home</button></div>
      <div class="rb-panel" data-doc-panel="home">
        <div class="rb-group"><div class="rb-row"><button data-doc="paste"><span class="rb-icon"><svg id="paste-pic"></svg></span>Paste</button></div><div class="rb-label">Clipboard</div></div>
        <div class="rb-group rb-fold-always"><div class="rb-row"><button data-doc="fav"><span class="rb-icon"><svg id="fav-pic"></svg></span>Add</button></div><div class="rb-label">Format Favorites</div></div>
      </div></div>`;
    const panel = document.querySelector<HTMLElement>('[data-doc-panel]')!;
    // (jsdom lays nothing out: give the row a width so it is fitted)
    Object.defineProperty(panel, 'clientWidth', { value: 800 });
    fitRow(panel);
    expect(document.querySelector('.rb-fold-btn .rb-icon svg')).not.toBeNull();
    const [info] = readRibbons();
    applyRibbon(info, { groups: { home: ['g:format-favorites', 'g:clipboard'] } }, { run: () => {} });
    const btn = document.querySelector<HTMLElement>('.rb-fold-btn')!;
    expect(btn.querySelector('.rb-icon svg')).not.toBeNull();
    expect(btn.querySelector('.rb-icon')!.textContent).toBe('');
    expect(btn.querySelector('.rb-fold-text')!.textContent).toBe('Format Favorites ');
    applyRibbon(info, { groupNames: { 'g:format-favorites': 'Favorites' } }, { run: () => {} });
    expect(btn.querySelector('.rb-icon svg')).not.toBeNull();
    expect(btn.querySelector('.rb-fold-text')!.textContent).toBe('Favorites ');
    expect(btn.getAttribute('aria-label')).toBe('Favorites');
  });
});

describe('a folded group name under its picture (S1: every ribbon the same height)', () => {
  const css = readFileSync(resolve('src/app.css'), 'utf8');
  it('takes at most two lines, so a long name never makes the ribbon taller', () => {
    expect(css).toMatch(/\.rb-fold-name > \.rb-fold-text \{[^}]*-webkit-line-clamp: 2;[^}]*overflow-wrap: anywhere;/);
  });
  it('stays on one line beside the picture on the Canvas Simplified ribbon', () => {
    expect(css).toContain('.canvas-ribbon.cr-simple .rb-fold-name { max-width: none; white-space: nowrap; }');
  });
  it('lets New Slide and Canvas Slide drop their words when their group is compacted', () => {
    expect(css).toMatch(/\[data-sl-panel='home'\] \.rb-group:not\(\.rb-compact\) button\.rb-big:is\(\[data-cmd='new-slide'\]/);
  });
});

describe('a Spreadsheet layout saved before Number stopped repeating Formula Style', () => {
  it('keeps one Formula Style button: the Font copy taken off puts it back in Number', async () => {
    const { parseRibbons } = await import('../src/ui/ribbon-custom');
    expect(parseRibbons({ sheet: { hiddenItems: ['g:font sh:format-chem'] } }).sheet?.extra).toEqual({ 'g:number': ['sh:format-chem'] });
    // (not when the Number copy was taken off too, or the button was added somewhere already)
    expect(parseRibbons({ sheet: { hiddenItems: ['g:font sh:format-chem', 'g:number sh:format-chem'] } }).sheet?.extra).toBeUndefined();
    expect(parseRibbons({ sheet: { hiddenItems: ['g:font sh:format-chem'], extra: { 'g:cells': ['sh:format-chem'] } } }).sheet?.extra).toEqual({ 'g:cells': ['sh:format-chem'] });
    expect(parseRibbons({ doc: { hiddenItems: ['g:font sh:format-chem'] } }).doc?.extra).toBeUndefined();
  });
});

describe('Presentation Home at a laptop width (1366 × 768)', () => {
  it('gives Drawing its words back before New Slide and Canvas Slide get theirs', () => {
    document.body.innerHTML = `<div class="ribbon"><div class="rb-panel" data-sl-panel="home">
      <div class="rb-group" id="clip"></div><div class="rb-group rb-words-late" id="slides"></div>
      <div class="rb-group" id="drawing"></div><div class="rb-group" id="arrange"></div></div></div>`;
    const row = document.querySelector<HTMLElement>('.rb-panel')!;
    // (jsdom lays nothing out: each group's width from its state; room for one more group's words)
    const width: Record<string, [number, number]> = { clip: [50, 50], slides: [35, 20], drawing: [35, 20], arrange: [40, 40] };
    Object.defineProperty(row, 'clientWidth', { value: 120 });
    Object.defineProperty(row, 'scrollWidth', { get: () => [...row.children].reduce((sum, g) => {
      const [words, compact] = width[g.id];
      return sum + (g.classList.contains('rb-folded') ? 10 : g.classList.contains('rb-compact') ? compact : words);
    }, 0) });
    fitRow(row);
    expect(document.getElementById('drawing')!.classList.contains('rb-compact')).toBe(false);
    expect(document.getElementById('slides')!.classList.contains('rb-compact')).toBe(true);
    expect(document.getElementById('arrange')!.classList.contains('rb-folded')).toBe(true);
  });
  it('keeps the slide buttons as wide as their longest word at every density, and Home spacing only at the default density', () => {
    const css = readFileSync(resolve('src/app.css'), 'utf8');
    expect(css).toMatch(/button\.rb-big:is\(\[data-cmd='new-slide'\], \[data-cmd='new-canvas-slide'\]\) \{ width: min-content;/);
    expect(css).toContain("html:not([data-density]) :is([data-doc-panel='home'], [data-sh-panel='home'], [data-sl-panel='home']) > .rb-group:not(:has(> .rb-launch)) { padding: 0 3px; }");
    expect(readFileSync(resolve('index.html'), 'utf8')).toContain('<div class="rb-group rb-words-late">');
  });
});

describe('a folded group button', () => {
  it('opens the ribbon right-click menu, as the group name it stands for does', () => {
    const fold = document.createElement('button');
    fold.className = 'rb-fold-btn';
    document.body.append(fold);
    const wanted: boolean[] = [];
    document.body.addEventListener('contextmenu', (e) => wanted.push(ribbonMenuWanted(e)), { once: true });
    fold.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    fold.remove();
    expect(wanted).toEqual([true]);
  });
});
