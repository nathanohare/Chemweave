// @vitest-environment jsdom
//
// Review batch 16 (UI wording sweep, Office modes): windows built on screen. Help sits behind an
// "i" tip (docs/ui-style.md, standing rule 3), buttons and window titles are in Title Case (S70),
// and command names are Office's (rule 1). Each window is built, read and closed.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DocFile } from '../src/document/doc-file';
import { newDocument, type DocText } from '../src/document/document';
import { DocFind } from '../src/ui/doc-find';
import { askEquation, greekTip, signTip } from '../src/ui/equation-dialog';
import { askLink } from '../src/ui/links-ui';
import { editMedia } from '../src/ui/media-dialog';
import { editTheme } from '../src/ui/theme-editor';
import { SLIDE_TEMPLATES } from '../src/deck/templates';
import { Deck } from '../src/deck/deck';
import { Doc } from '../src/model';
import { ToolWindow } from '../src/ui/tool-window';

const D = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
D.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
D.close ??= function (this: HTMLDialogElement) { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };

const buttons = (root: ParentNode) => [...root.querySelectorAll('button')].map((b) => b.textContent?.trim() ?? '');
const tips = (root: ParentNode) => [...root.querySelectorAll<HTMLElement>('.info-icon')].map((i) => i.dataset.tip ?? '');
const lastDialog = () => [...document.querySelectorAll('dialog')].pop() as HTMLDialogElement;

describe('F454, F455: Find and Replace', () => {
  const make = () => {
    const f = new DocFile({ ...newDocument(), runs: [{ text: 'Dry over MgSO4.' }], paras: [{}] } as DocText);
    const parent = document.createElement('div');
    document.body.append(parent);
    new DocFind(parent, { file: () => f, focus: () => {}, flash: () => {}, redraw: () => {} });
    return parent;
  };
  it('names the button Replace All, with the full name on the button itself', () => {
    const b = make().querySelector<HTMLButtonElement>('[data-act="all"]')!;
    expect(b.textContent).toBe('Replace All');
  });
  it('keeps the Replace help behind an "i" by "Make it", not on a line of its own', () => {
    const p = make();
    expect(p.querySelector('.df-hint')).toBeNull();
    expect(p.textContent).not.toContain('Leave “Replace with” empty');
    expect(tips(p.querySelector('.df-look')!)).toEqual(['Leave “Replace with” empty to change only the formatting of matched text.']);
  });
});

describe('F701: Equation window', () => {
  it('has its LaTeX help behind an "i" by the title', () => {
    void askEquation({ tex: '', font: 'Arial', ok: 'Insert' });
    const d = lastDialog();
    const h = d.querySelector('h2')!;
    const tip = h.querySelector<HTMLElement>('.info-icon')!;
    expect(tip.dataset.tip).toContain('Type LaTeX');
    expect(d.querySelector<HTMLElement>('p.muted')!.hidden).toBe(true);
  });
  it('names symbol groups and inserts a named symbol at the cursor', () => {
    void askEquation({ tex: '', font: 'Arial', ok: 'Insert' });
    const d = lastDialog();
    const labels = [...d.querySelectorAll('.eq-palette')].map((p) => p.getAttribute('aria-label'));
    expect(labels).toEqual(['Structures', 'Greek letters', 'Operators', 'Arrows', 'Other symbols']);
    const arrow = [...d.querySelectorAll<HTMLButtonElement>('.eq-palette button')].find((b) => b.textContent === '⇌')!;
    expect(arrow.title).toBe('Equilibrium arrows (\\rightleftharpoons)');
    arrow.click();
    expect(d.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('\\rightleftharpoons ');
    expect(d.querySelector('label')?.textContent).toContain('Equation (LaTeX)');
    expect(d.querySelector('.eq-preview')?.getAttribute('aria-labelledby')).toBe('eq-preview-label');
    d.querySelector<HTMLButtonElement>('[data-act=cancel]')!.click();
  });
  it('names Greek letters in one style and falls back to the sign itself for an unnamed sign', () => {
    expect(greekTip('alpha')).toBe('Alpha (\\alpha)');
    expect(greekTip('Gamma')).toBe('Capital gamma (\\Gamma)');
    expect(signTip({ tex: 'nabla', ch: '∇' })).toBe('∇ (\\nabla)');
    void askEquation({ tex: '', font: 'Arial', ok: 'Insert' });
    const d = lastDialog();
    const groups = [...d.querySelectorAll('.eq-palette')];
    const inGroup = (label: string) => [...groups.find((g) => g.getAttribute('aria-label') === label)!.querySelectorAll('button')].map((b) => b.textContent);
    expect(inGroup('Operators')).toContain('±');
    expect(inGroup('Arrows')).toEqual(['→', '⇌', '↔']);
    expect(inGroup('Other symbols')).toContain('∞');
    expect([...d.querySelectorAll<HTMLButtonElement>('.eq-palette button')].some((b) => b.title.includes('undefined'))).toBe(false);
    d.querySelector<HTMLButtonElement>('[data-act=cancel]')!.click();
  });
  it('keeps the hidden "On a line of its own" row hidden: the hidden attribute beats the ask rows\' grid', () => {
    void askEquation({ tex: '', font: 'Arial', ok: 'Insert' });
    const d = lastDialog();
    expect(d.querySelector<HTMLElement>('[data-display]')!.hidden).toBe(true);
    d.querySelector<HTMLButtonElement>('[data-act=cancel]')!.click();
    // one rule for every window, after the rules that show ask rows (a grid, or contents in a one-grid window)
    const css = readFileSync(join(__dirname, '../src/app.css'), 'utf8');
    const rule = css.indexOf('.ask-row[hidden], .ask-form > .ask-row[hidden] { display: none; }');
    expect(rule).toBeGreaterThan(css.indexOf('.ask-row { display: grid;'));
    expect(rule).toBeGreaterThan(css.indexOf('.ask-form > .ask-row:not(.ask-check, .ask-wide) { display: contents; }'));
  });
});

describe('F732, F733: Insert Link window', () => {
  it('has Title Case link kinds and its help behind "i" tips', () => {
    void askLink({ text: '', places: [{ label: 'Intro', link: '#intro' }] });
    const d = lastDialog();
    const kinds = buttons(d.querySelector('.link-kinds')!);
    expect(kinds).toEqual(['Web Page or DOI', 'Place in This File', 'File', 'Email Address']);
    expect(d.querySelector('p.ask-help.muted')).toBeNull();
    const t = tips(d);
    expect(t).toContain('A DOI links through doi.org, so it finds the paper wherever the journal moves it.');
    expect(t.some((x) => x.includes('relative to this file'))).toBe(true);
  });

  it('names the primary action for inserting or editing a link', () => {
    void askLink({ text: '' });
    const insert = lastDialog();
    expect(insert.querySelector<HTMLButtonElement>('button.primary')!.textContent).toBe('Insert');

    void askLink({ text: '', link: 'https://example.org' });
    const edit = lastDialog();
    expect(edit.querySelector<HTMLButtonElement>('button.primary')!.textContent).toBe('OK');
  });
});

describe('F736, F737: Playback window', () => {
  it('has Title Case buttons and Office\'s option names', () => {
    // a video has the trim buttons; the loudspeaker (Hide During Show) is only on a sound
    void editMedia({ src: 'data:audio/mpeg;base64,AAAA', audio: true } as never);
    const sound = lastDialog();
    void editMedia({ src: 'data:video/mp4;base64,AAAA' } as never);
    const d = lastDialog();
    const b = buttons(d);
    expect(b).toContain('Start Here');
    expect(b).toContain('End Here');
    const labels = [...d.querySelectorAll('label'), ...sound.querySelectorAll('label')].map((l) => l.textContent?.trim());
    for (const n of ['Loop until Stopped', 'Rewind after Playing', 'Play Full Screen', 'Hide During Show', 'Play Across Slides']) {
      expect(labels.some((l) => l?.startsWith(n)), n).toBe(true);
    }
  });
});

describe('F811: theme editor', () => {
  it('has its help behind an "i" by the title', () => {
    const d0 = Deck.blank(new Doc());
    void editTheme(SLIDE_TEMPLATES[0], d0.master, d0.size);
    const d = lastDialog();
    expect(d.querySelector<HTMLElement>('p.muted')!.hidden).toBe(true);
    expect(tips(d.querySelector('h2')!)[0]).toContain('A theme sets the fonts');
  });
});

describe('F1013, F1050, F1064, F1078: tool windows keep help behind the title\'s "i"', () => {
  it('ToolWindow.info puts the text in an "i" on the title', () => {
    const w = new ToolWindow('Outline Settings');
    w.info('Where the summary rows go.');
    expect(tips(w.form.querySelector('h2')!)).toEqual(['Where the summary rows go.']);
    expect(w.body.querySelector('p')).toBeNull();
  });
});
