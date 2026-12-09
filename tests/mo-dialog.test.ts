// @vitest-environment jsdom
//
// Setup and Edit dialogs for MO and d-orbital splitting diagrams (src/ui/mo-dialog.ts), plus
// medium insert sizes in src/design/plates.ts. Expected chemistry values are cited from Miessler,
// Fischer and Tarr, Inorganic Chemistry, 5th ed. (Pearson, 2014), chapters 5 and 10 ("MFT").
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { askDSplit, askMo, MO_DIATOMIC_PRESETS } from '../src/ui/mo-dialog';
import { setSizeUnit } from '../src/ui/size-units';
import { dReadout, fromDSplit, splitLevels } from '../src/design/dsplit';
import { moCounts, moPlain, withLevel } from '../src/design/mo';
import { newDSplitPlate, newPlate, type PlateData } from '../src/design/plates';

beforeAll(() => {
  const proto = HTMLDialogElement.prototype as HTMLDialogElement & { showModal?: () => void; close?: () => void };
  proto.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  proto.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

const openDialog = () => document.querySelector<HTMLDialogElement>('dialog.mo-dialog')!;

describe('medium default insert sizes', () => {
  it('sizes new MO and d-orbital splitting plates at 75% of the former defaults', () => {
    const L = 14.4;
    const mo = newPlate('mo', L);
    expect([mo.w, mo.h]).toEqual([Math.round(15 * L), Math.round(12 * L)]);
    const ds = newDSplitPlate(L);
    expect([ds.w, ds.h]).toEqual([Math.round(15 * L), Math.round(11 * L)]);
  });
});

describe('askDSplit dialog', () => {
  it('exposes spin as one keyboard-selectable choice', async () => {
    const pending = askDSplit(null, 14);
    const dlg = openDialog();
    const group = dlg.querySelector<HTMLElement>('[role="radiogroup"][aria-label="Spin"]')!;
    const low = group.querySelector<HTMLButtonElement>('[data-spin="low"]')!;
    const high = group.querySelector<HTMLButtonElement>('[data-spin="high"]')!;
    expect(low.getAttribute('aria-checked')).toBe('true');
    expect(high.getAttribute('aria-checked')).toBe('false');
    low.focus();
    low.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(low.getAttribute('aria-checked')).toBe('false');
    expect(high.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(high);
    expect(high.tabIndex).toBe(0);
    expect(low.tabIndex).toBe(-1);
    dlg.querySelector<HTMLButtonElement>('[data-act="cancel"]')!.click();
    expect(await pending).toBeNull();
  });

  it('applies presets, switches geometry tiles, reads typed ions, and submits', async () => {
    const preview = vi.fn<(d: PlateData, c: HTMLCanvasElement) => void>();
    const pending = askDSplit(null, 14, preview);
    const dlg = openDialog();
    expect(dlg.querySelector('h2')!.textContent).toContain('d-Orbital Splitting');
    expect(dlg.querySelector('h2 .info-icon')).not.toBeNull();
    expect(dlg.querySelectorAll('.dsplit-geo-btn svg').length).toBe(9);
    expect(preview).toHaveBeenCalledTimes(1);

    // Select [Ni(CN)₄]²⁻ preset: square planar d⁸ low spin, diamagnetic (0 unpaired; MFT Section 10.3.4, p. 380)
    const preset = dlg.querySelector<HTMLSelectElement>('select[name=preset]')!;
    preset.value = 'ni-cn-4';
    preset.dispatchEvent(new Event('change', { bubbles: true }));
    expect(dlg.querySelector('.dsplit-geo-btn[data-geo="sq"]')!.getAttribute('aria-pressed')).toBe('true');
    expect(dlg.querySelector<HTMLInputElement>('input[name=d]')!.value).toBe('8');

    // Click Trigonal Bipyramidal geometry tile: clears preset to "" and selects tbp (MFT Table 10.4, p. 363)
    const tbpBtn = dlg.querySelector<HTMLButtonElement>('.dsplit-geo-btn[data-geo="tbp"]')!;
    tbpBtn.click();
    expect(preset.value).toBe('');
    expect(tbpBtn.getAttribute('aria-pressed')).toBe('true');
    expect(dlg.querySelector('.dsplit-geo-btn[data-geo="sq"]')!.getAttribute('aria-pressed')).toBe('false');

    // Type Fe3+ in Metal Ion: updates d Electrons to 5 (MFT Table 10.6, p. 374: Fe³⁺ is d⁵)
    const ion = dlg.querySelector<HTMLInputElement>('input[name=ion]')!;
    ion.value = 'Fe3+';
    ion.dispatchEvent(new Event('input', { bubbles: true }));
    expect(dlg.querySelector<HTMLInputElement>('input[name=d]')!.value).toBe('5');

    // Choose High Spin: 5 unpaired electrons across the 5 d orbitals (MFT Table 10.3, p. 361)
    dlg.querySelector<HTMLButtonElement>('button[data-spin="high"]')!.click();

    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    const out = await pending;
    expect(out).not.toBeNull();
    expect(out!.mo!.dsplit).toMatchObject({ geometry: 'tbp', ion: 'Fe^{3+}', d: 5, spin: 'high' });
    expect(out!.mo!.titles[1]).toBe('Trigonal Bipyramidal');
    expect(dReadout(out!.mo!).unpaired).toBe(5);
  });

  it('offers Reset Levels when editing a diagram whose split levels were dragged', async () => {
    const base = newDSplitPlate(14);
    // Drag eg in octahedral Co³⁺ d⁶ low spin (MFT Figure 10.11, p. 374: default eg is at 0.97)
    const egIdx = base.mo!.levels.findIndex((l) => moPlain(l.label) === 'eg');
    const dragged: PlateData = { ...base, mo: withLevel(base.mo!, egIdx, { e: 0.75 }) };

    const pending = askDSplit(dragged, 14);
    const dlg = openDialog();
    expect(dlg.querySelector('h2')!.textContent).toContain('Edit d-Orbital Splitting');
    const resetBtn = dlg.querySelector<HTMLButtonElement>('[data-act="reset-levels"]')!;
    expect(resetBtn).not.toBeNull();
    expect(resetBtn.disabled).toBe(false);

    resetBtn.click();
    expect(resetBtn.disabled).toBe(true);

    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    const out = await pending;
    expect(splitLevels(out!.mo!).map((l) => l.e)).toEqual(splitLevels(fromDSplit(base.mo!.dsplit!)).map((l) => l.e));
  });

  it('supports Hero-Preview periphery layout, physical size units, chemistry mismatch fix, and omits ⇄ Mirror', async () => {
    setSizeUnit('in');
    // Default newDSplitPlate is octahedral Co³⁺ d⁶ low spin (MFT Table 10.7, p. 375)
    const base: PlateData = { ...newDSplitPlate(14.4), w: 216, h: 144 }; // 3.00 in × 2.00 in (72 pt/in, Adobe PostScript Ref., 3rd ed., p. 183)
    const pending = askDSplit(base, 14.4);
    const dlg = openDialog();
    expect(dlg.classList.contains('dlg-hero')).toBe(true);
    expect(dlg.querySelector('.dlg-hero-head')).not.toBeNull();
    expect(dlg.querySelector('.dlg-periph-bar')).not.toBeNull();
    expect(dlg.querySelector('.dsplit-hero-body .dsplit-geo-rail')).not.toBeNull();
    expect(dlg.querySelector('.dsplit-hero-body canvas.hero-preview-canvas')).not.toBeNull();
    expect(dlg.querySelector('.dlg-periph-opts')).not.toBeNull();
    expect(dlg.querySelector('form > :last-child')?.classList.contains('ask-buttons')).toBe(true);
    expect(dlg.querySelector('[data-act="mirror"]')).toBeNull();

    const warnBox = dlg.querySelector<HTMLElement>('.dsplit-chem-warn')!;
    expect(warnBox.hidden).toBe(true);

    // Override Co³⁺ (3d⁶, MFT Table 10.6, p. 374) to d = 4 -> warning banner appears with Use d⁶ button
    const dInp = dlg.querySelector<HTMLInputElement>('input[name=d]')!;
    dInp.value = '4';
    dInp.dispatchEvent(new Event('input', { bubbles: true }));
    expect(warnBox.hidden).toBe(false);
    expect(warnBox.textContent).toContain('Co³⁺ has 3d⁶ (6 d electrons), not d⁴.');
    const fixBtn = warnBox.querySelector<HTMLButtonElement>('.dsplit-fix')!;
    expect(fixBtn.textContent).toBe('Use d⁶');
    fixBtn.click();
    expect(dInp.value).toBe('6');
    expect(warnBox.hidden).toBe(true);

    // Physical size unit selector converts 3 × 2 in -> pt -> 252 × 180 pt when edited in inches (3.5 × 2.5 in)
    const unitSel = dlg.querySelector<HTMLSelectElement>('select[name="size-unit"]')!;
    const wInp = dlg.querySelector<HTMLInputElement>('input[name=w]')!;
    const hInp = dlg.querySelector<HTMLInputElement>('input[name=h]')!;
    expect(unitSel.value).toBe('in');
    expect([wInp.value, hInp.value]).toEqual(['3', '2']);
    wInp.value = '3.5';
    wInp.dispatchEvent(new Event('input', { bubbles: true }));
    hInp.value = '2.5';
    hInp.dispatchEvent(new Event('input', { bubbles: true }));

    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    const out = await pending;
    expect(out!.mo!.dsplit!.d).toBe(6);
    expect([out!.w, out!.h]).toEqual([252, 180]);
  });
});

describe('askMo dialog', () => {
  it('pre-selects polyatomic H₂O from presetArg and switches to heteronuclear CO', async () => {
    expect(MO_DIATOMIC_PRESETS.length).toBe(10);
    const preview = vi.fn<(d: PlateData, c: HTMLCanvasElement) => void>();
    // H₂O has 8 valence electrons and 0 unpaired (MFT Section 5.4.3, Figure 5.28, p. 151)
    const pending = askMo(null, 14, preview, 'H2O');
    const dlg = openDialog();
    expect(dlg.querySelector('h2')!.textContent).toContain('MO Diagram');
    const preset = dlg.querySelector<HTMLSelectElement>('select[name=preset]')!;
    expect(preset.value).toBe('mol:H2O');
    expect(dlg.querySelector<HTMLElement>('[data-row=left]')!.hidden).toBe(true);
    expect(dlg.querySelector<HTMLInputElement>('input[name=pictures]')!.disabled).toBe(true);
    expect(dlg.querySelector<HTMLInputElement>('input[name=electrons]')!.value).toBe('8');

    // Switch to Two Atoms or Orbitals… and choose C + O -> CO: 10 valence electrons, bond order 3, 0 unpaired
    // (MFT Section 5.3.1, Figure 5.13, p. 139)
    preset.value = 'atoms';
    preset.dispatchEvent(new Event('change', { bubbles: true }));
    expect(dlg.querySelector<HTMLElement>('[data-row=left]')!.hidden).toBe(false);
    expect(dlg.querySelector<HTMLInputElement>('input[name=pictures]')!.disabled).toBe(false);

    const left = dlg.querySelector<HTMLSelectElement>('select[name=left]')!;
    const right = dlg.querySelector<HTMLSelectElement>('select[name=right]')!;
    left.value = 'C';
    left.dispatchEvent(new Event('change', { bubbles: true }));
    right.value = 'O';
    right.dispatchEvent(new Event('change', { bubbles: true }));

    expect(dlg.querySelector<HTMLInputElement>('input[name=electrons]')!.value).toBe('10');

    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    const out = await pending;
    expect(out).not.toBeNull();
    expect(out!.mo!.titles).toEqual(['C', 'CO', 'O']);
    // CO bond order 3, 0 unpaired electrons (MFT Section 5.3.1, p. 139)
    expect(moCounts(out!.mo!.levels)).toMatchObject({ moElectrons: 10, bondOrder: 3, unpaired: 0 });
  });

  it('pre-selects homonuclear O₂ from presetArg and cancels cleanly', async () => {
    // O₂ has 12 valence electrons, bond order 2 and 2 unpaired electrons (MFT Section 5.2.2, Figure 5.7, p. 130)
    const captured: PlateData[] = [];
    const pending = askMo(null, 14, (d) => captured.push(d), 'O2');
    const dlg = openDialog();
    expect(dlg.querySelector<HTMLSelectElement>('select[name=preset]')!.value).toBe('O,O');
    expect(dlg.querySelector<HTMLInputElement>('input[name=electrons]')!.value).toBe('12');
    expect(moCounts(captured[0].mo!.levels)).toMatchObject({ moElectrons: 12, bondOrder: 2, unpaired: 2 });

    dlg.querySelector<HTMLButtonElement>('[data-act=cancel]')!.click();
    expect(await pending).toBeNull();
  });

  it('keeps 2s–2p mixing shown (disabled) after one side becomes Custom, as the diagram keeps it', async () => {
    // N₂ has 2s–2p mixing: π(2p) lies below σ(2p) (MFT chapter 5, Section 5.2, on s–p mixing in B₂, C₂ and N₂)
    const pending = askMo(null, 14, undefined, 'N2');
    const dlg = openDialog();
    const mix = dlg.querySelector<HTMLInputElement>('input[name=mixing]')!;
    expect(mix.disabled).toBe(false);
    expect(mix.checked).toBe(true);
    const left = dlg.querySelector<HTMLSelectElement>('select[name=left]')!;
    left.value = 'custom';
    left.dispatchEvent(new Event('change', { bubbles: true }));
    expect(dlg.querySelector<HTMLElement>('[data-row=mixing]')!.hidden).toBe(false);
    expect(mix.disabled).toBe(true);
    expect(mix.checked).toBe(true);
    dlg.querySelector<HTMLButtonElement>('[data-act=cancel]')!.click();
    expect(await pending).toBeNull();
  });

  it('binds physical size units in askMo and omits ⇄ Mirror', async () => {
    setSizeUnit('in');
    // CO has C on left, O on right, 10 valence electrons, bond order 3 (MFT Section 5.3.1, Figure 5.13, p. 139)
    const pending = askMo(null, 14.4, undefined, 'CO');
    const dlg = openDialog();
    expect(dlg.classList.contains('dlg-hero')).toBe(true);
    expect(dlg.querySelector('canvas.hero-preview-canvas')).not.toBeNull();
    expect(dlg.querySelector('[data-act="mirror"]')).toBeNull();

    // Switch size unit to pt and set 288 × 216 pt
    const unitSel = dlg.querySelector<HTMLSelectElement>('select[name="size-unit"]')!;
    unitSel.value = 'pt';
    unitSel.dispatchEvent(new Event('change', { bubbles: true }));
    const wInp = dlg.querySelector<HTMLInputElement>('input[name=w]')!;
    const hInp = dlg.querySelector<HTMLInputElement>('input[name=h]')!;
    wInp.value = '288';
    wInp.dispatchEvent(new Event('input', { bubbles: true }));
    hInp.value = '216';
    hInp.dispatchEvent(new Event('input', { bubbles: true }));

    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    const out = await pending;
    expect(out!.mo!.titles).toEqual(['C', 'CO', 'O']);
    expect(moCounts(out!.mo!.levels)).toMatchObject({ moElectrons: 10, bondOrder: 3, unpaired: 0 });
    expect([out!.w, out!.h]).toEqual([288, 216]);
    setSizeUnit('in');
  });
});

// The window's look, checked in the style sheet's text (jsdom does not work out which rule wins).
describe('d-Orbital Splitting window styles', () => {
  const css = readFileSync(resolve('src/app.css'), 'utf8');
  it('shows the chosen spin in the accent color, after the plain button and hover rules of the bar', () => {
    const chosen = css.indexOf(".dlg-hero .dlg-periph-bar .plate-seg.dsplit-spin button[aria-checked='true'] { background: var(--accent);");
    expect(chosen).toBeGreaterThan(-1);
    expect(chosen).toBeGreaterThan(css.indexOf('.dlg-hero .dlg-periph-bar :is(input:not('));
    expect(chosen).toBeGreaterThan(css.indexOf('.dlg-hero .dlg-periph-bar button:hover:not(:disabled)'));
  });
  it('keeps checked options as flat as unchecked ones (no pill background)', () => {
    expect(css).toContain(".mo-dialog .dsplit-hero-body ~ .dlg-periph-opts > label:has(input[type='checkbox']:checked) { background: transparent; }");
  });
});
