// @vitest-environment jsdom
//
// Batch 62 (coordinators #1205), app shell low-severity fixes: a copied Shape Styles button in a
// group of your own, Remove the saved key with the AI service set to None, and deuterium in a
// crystal structure's formula.

import { afterEach, describe, expect, it, vi } from 'vitest';
import * as ai from '../src/ai/link';
import * as askModule from '../src/ui/ask';
import * as aiSettings from '../src/ui/ai-settings';
import * as styles from '../src/ui/shape-styles';
import * as crystal from '../src/ui/crystal-dialog';

HTMLDialogElement.prototype.show = HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
  this.open = false;
  this.dispatchEvent(new Event('close'));
};
HTMLElement.prototype.scrollIntoView ??= () => {};

const tick = (ms = 0) => new Promise((done) => setTimeout(done, ms));

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('a Shape Styles button copied into a group of your own', () => {
  const colours = ['#4472c4', '#ed7d31'];
  // (a copy made by Customize the Ribbon runs its command itself: data-own-cmd, not data-cmd)
  const copy = () => {
    const b = document.createElement('button');
    b.dataset.ownCmd = 'shape-styles';
    b.addEventListener('click', () => styles.showStyleGallery(b, colours, () => {}));
    document.body.append(b);
    return b;
  };

  it('closes the gallery when pressed again', async () => {
    const b = copy();
    b.click();
    await tick();
    expect(document.querySelector('.shape-style-pop')).not.toBeNull();
    b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    b.click();
    expect(document.querySelector('.shape-style-pop')).toBeNull();
  });

  it('gets the focus back when Esc closes the gallery', async () => {
    const b = copy();
    b.click();
    await tick();
    const own = b.cloneNode(true) as HTMLButtonElement;
    // (the ribbon made the copy again while the gallery was open: the one showing gets the focus)
    Object.defineProperty(own, 'offsetParent', { get: () => document.body });
    b.replaceWith(own);
    document.querySelector<HTMLElement>('.shape-style-pop button')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.querySelector('.shape-style-pop')).toBeNull();
    expect(document.activeElement).toBe(own);
  });
});

describe('AI Model: Remove the saved key with the service set to None', () => {
  /** The settings saved once with `form` (the window shown again is canceled); the notes shown. */
  const saveOnce = async (now: ai.AiPrefs, form: Record<string, string>) => {
    const notes: string[] = [];
    let shown = 0;
    vi.spyOn(askModule, 'ask').mockImplementation((async (_title: string, fields: unknown[], o?: { note?: string }) => {
      if (!fields.length) { notes.push(o?.note ?? ''); return true; }
      return shown++ ? null : { key: '', model: '', base: '', localOnly: 'false', remember: 'false', look: 'bar', sendDocument: 'false', forget: 'false', ...form };
    }) as never);
    vi.spyOn(ai, 'hasAiKey').mockResolvedValue(true);
    const set = vi.spyOn(ai, 'setAiKey').mockResolvedValue(undefined as never);
    vi.spyOn(ai, 'rememberAiKey').mockResolvedValue(undefined as never);
    const saved: ai.AiPrefs[] = [];
    await aiSettings.aiSettingsDialog(now, (p) => saved.push(p));
    return { notes, set, saved };
  };

  it('removes the key of the service just turned off, and says so', async () => {
    const { notes, set, saved } = await saveOnce({ ...ai.DEFAULT_AI, provider: 'anthropic' }, { provider: 'none', forget: 'true' });
    expect(set).toHaveBeenCalledTimes(1);
    expect(set.mock.calls[0][0].provider).toBe('anthropic');
    expect(set.mock.calls[0][1]).toBe('');
    expect(notes.join('\n')).toContain('was removed');
    expect(saved.at(-1)?.provider).toBe('none');
  });

  it('says which service to choose when none was set either', async () => {
    const { notes, set } = await saveOnce({ ...ai.DEFAULT_AI, provider: 'none' }, { provider: 'none', forget: 'true' });
    expect(set).not.toHaveBeenCalled();
    expect(notes.join('\n')).toContain('Choose the service');
  });
});

describe('Crystal Structure: a formula with deuterium', () => {
  // Deuterium has its own symbol, D (IUPAC Red Book 2005, IR-3.3.2): heavy water is D₂O, and
  // chloroform-d, the usual NMR solvent, CDCl₃.
  it('keeps D apart from H', () => {
    expect(crystal.formulaOf([{ el: 'O' }, { el: 'D' }, { el: 'D' }])).toBe('D2O');
    expect(crystal.formulaOf([{ el: 'C' }, { el: 'D' }, { el: 'Cl' }, { el: 'Cl' }, { el: 'Cl' }])).toBe('CDCl3');
  });

  it('counts a hydrogen site shared by H and D, half each, as one atom', () => {
    // (one site refined as half H, half D is one hydrogen: not one H and one D)
    expect(crystal.formulaOf([{ el: 'C' }, { el: 'Cl' }, { el: 'Cl' }, { el: 'Cl' }, { el: 'H', occ: 0.5 }, { el: 'D', occ: 0.5 }])).toBe('CHCl3');
  });
});

describe('Developer ▸ Style Check: Esc', () => {
  it('finishes the check with only a hidden card on the page (the Knowledge Base keeps its Sources card)', async () => {
    const { StyleCheck } = await import('../src/ui/style-check');
    const check = new StyleCheck({ copy: () => {}, context: () => '' });
    check.start();
    const card = document.createElement('div');
    card.className = 'info-pop kb-sources';
    card.hidden = true;
    document.body.append(card);
    expect(check.handleKey(new KeyboardEvent('keydown', { key: 'Escape' }))).toBe(true);
    expect(check.on).toBe(false);
  });

  it('leaves Esc to a card showing', async () => {
    const { StyleCheck } = await import('../src/ui/style-check');
    const check = new StyleCheck({ copy: () => {}, context: () => '' });
    check.start();
    const card = document.createElement('div');
    card.className = 'info-pop';
    document.body.append(card);
    expect(check.handleKey(new KeyboardEvent('keydown', { key: 'Escape' }))).toBe(false);
    check.stop();
  });
});
