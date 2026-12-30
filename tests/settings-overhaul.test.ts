// @vitest-environment jsdom
//
// Settings overhaul: reorganized navigation with alias routing and live row search,
// per-file scope badge and Reset Page, independent spelling vs. granular chemistry
// proofing checks with visual examples, unified 30 px inline swatches, precision
// numeric steppers, collapsible scheme overrides in Drawing Style, consolidated
// Appearance & Colors, and new workflow settings (bond snap increment, export DPI/bg).

import { describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: async () => { throw new Error('no disk'); } }));

// JSDOM stub for 2D canvas measurement & drawing used by settings-previews
const mockCtx = {
  font: '',
  fillStyle: '',
  strokeStyle: '',
  lineWidth: 1,
  lineCap: 'butt',
  lineJoin: 'miter',
  textAlign: 'left',
  textBaseline: 'alphabetic',
  globalAlpha: 1,
  save: () => {},
  restore: () => {},
  scale: () => {},
  translate: () => {},
  rotate: () => {},
  transform: () => {},
  setTransform: () => {},
  clearRect: () => {},
  fillRect: () => {},
  strokeRect: () => {},
  beginPath: () => {},
  closePath: () => {},
  moveTo: () => {},
  lineTo: () => {},
  arc: () => {},
  arcTo: () => {},
  ellipse: () => {},
  rect: () => {},
  roundRect: () => {},
  quadraticCurveTo: () => {},
  bezierCurveTo: () => {},
  stroke: () => {},
  fill: () => {},
  clip: () => {},
  setLineDash: () => {},
  fillText: () => {},
  strokeText: () => {},
  drawImage: () => {},
  createLinearGradient: () => ({ addColorStop: () => {} }),
  createRadialGradient: () => ({ addColorStop: () => {} }),
  measureText: (t: string) => ({
    width: t.length * 55,
    actualBoundingBoxAscent: 70,
    actualBoundingBoxDescent: 18,
  }),
};
const ctxProxy = new Proxy(mockCtx, {
  get(target, prop) {
    return prop in target ? (target as Record<PropertyKey, unknown>)[prop] : () => {};
  },
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctxProxy;
(globalThis as Record<string, unknown>).Path2D ??= class { constructor() { return ctxProxy as object; } };

import { SettingsWindow, type SettingsPage } from '../src/ui/settings-window';
import { ask } from '../src/ui/ask';
import { cleanStepNumber, bindNumericStep, stepButtons } from '../src/ui/num-range';
import { findIssues, typingFormats, DEFAULT_CHEM_CHECK_RULES, DEFAULT_AUTO_CHEM_RULES } from '../src/text/chemtext';
import { DEFAULT_TYPING, type TypingPrefs } from '../src/text/typing';
import { TypingDialog } from '../src/ui/typing-dialog';
import { editDrawingStyle } from '../src/ui/style-dialog';
import { appearanceSettingsPage, type AppearanceApplied } from '../src/ui/appearance-settings';
import { HotkeysDialog } from '../src/ui/hotkeys-dialog';
import { keyBoard, NUMPAD, rowAction } from '../src/ui/key-board';
import { CONTEXTS } from '../src/editor/keymap';
import { newmanSettings } from '../src/ui/newman-settings';
import { DEFAULT_NEWMAN_PREFS, parseNewmanPrefs } from '../src/design/newman-prefs';
import { DEFAULT_MODE_COLOURS } from '../src/ui/mode-colours';
import { STYLE_PRESETS } from '../src/drawing-styles';
import {
  SALT_SWATCH_MAX_W, SWATCH_W, SWATCH_H, alkylSwatch, bondEndSwatch, chargeSwatch, counterionSwatch,
  cursorAidSwatch, methylSwatch, problemSwatch, saltSwatch, sampleDrawing, schemeSpan, stylePreview,
} from '../src/ui/settings-previews';
import { DEFAULT_SETTINGS, parseSettings, settingsText } from '../src/settings';
import { Doc } from '../src/model';
import { Renderer } from '../src/render/renderer';
import { Editor } from '../src/editor/editor';

(HTMLDialogElement.prototype as unknown as { showModal: () => void }).showModal = function (this: HTMLDialogElement) { this.open = true; };
(HTMLDialogElement.prototype as unknown as { close: () => void }).close = function (this: HTMLDialogElement) {
  this.open = false;
  this.dispatchEvent(new Event('close'));
};
globalThis.requestAnimationFrame ??= ((f: FrameRequestCallback) => setTimeout(() => f(0), 0)) as never;
HTMLElement.prototype.scrollIntoView ??= () => {};

const baseLook = () => ({ pos: 'base' as const, italic: false });

describe('SettingsWindow alias routing, search highlighting, perFile scope and Reset Page', () => {
  it('routes legacy page IDs through aliases, toggles Set as Default / scope badge for perFile pages, and highlights matching rows', async () => {
    document.body.replaceChildren();
    let resetCalls = 0;
    const pages: SettingsPage[] = [
      {
        id: 'appearance',
        group: 'Appearance and Workspace',
        title: 'Appearance and Colors',
        words: 'theme mode colors reading mode palettes',
        open: () => ask('Appearance and Colors', [
          { name: 'h1', label: 'Mode accent colors', value: '', type: 'heading', sec: 'mode-colours' },
          { name: 'theme', label: 'Application theme', value: 'darkgray', options: [{ value: 'darkgray', label: 'Dark Gray' }] },
          { name: 'shadow', label: 'Menu and toolbox shadows', value: 'light', options: [{ value: 'light', label: 'Light' }] },
        ]).then(() => {}),
        reset: () => { resetCalls++; },
      },
      {
        id: 'style',
        group: 'Chemistry and Drawing',
        perFile: true,
        title: 'Drawing Style',
        words: 'bond length line width',
        open: () => ask('Drawing Style', [
          { name: 'bl', label: 'Bond length', value: '14.4', type: 'number', step: 0.2 },
        ]).then(() => {}),
      },
    ];
    const sw = new SettingsWindow(pages, null, {
      aliases: { 'mode-colours': { page: 'appearance', section: 'mode-colours' } },
    });

    sw.open('mode-colours');
    const win = document.querySelector<HTMLDialogElement>('dialog.settings-window')!;
    // (the page is up a frame after it opens)
    await vi.waitFor(() => { expect(win.querySelector('.sw-list button.on')?.getAttribute('data-page')).toBe('appearance'); expect(win.querySelector<HTMLButtonElement>('.sw-apply')!.title).not.toBe(''); });
    expect(win.querySelector<HTMLElement>('.sw-scope-badge')!.hidden).toBe(true);
    expect(win.querySelector<HTMLButtonElement>('.sw-default')!.hidden).toBe(true);
    expect(win.querySelector<HTMLButtonElement>('.sw-reset')!.hidden).toBe(false);

    // Search highlights matching setting rows inside the pane
    const search = win.querySelector<HTMLInputElement>('.sw-search')!;
    search.value = 'shadows';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    const matches = [...win.querySelectorAll<HTMLElement>('.sw-pane .sw-match')];
    expect(matches.length).toBe(1);
    expect(matches[0].textContent).toContain('Menu and toolbox shadows');

    // Clear search, switch to perFile page ('style'): scope badge and Set as Default appear
    search.value = '';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    win.querySelector<HTMLButtonElement>('.sw-list button[data-page="style"]')!.click();
    await vi.waitFor(() => { expect(win.querySelector<HTMLElement>('.sw-scope-badge')!.hidden).toBe(false); });
    expect(win.querySelector<HTMLButtonElement>('.sw-default')!.hidden).toBe(false);
    expect(win.querySelector<HTMLButtonElement>('.sw-reset')!.hidden).toBe(true);

    // Switch back to 'appearance' and confirm Reset Page
    win.querySelector<HTMLButtonElement>('.sw-list button[data-page="appearance"]')!.click();
    await vi.waitFor(() => { expect(win.querySelector<HTMLButtonElement>('.sw-reset')!.hidden).toBe(false); });
    win.querySelector<HTMLButtonElement>('.sw-reset')!.click();
    const confirmBtn = await vi.waitFor(() => { const b = [...document.querySelectorAll<HTMLButtonElement>('dialog.ask button')].find((x) => x.textContent === 'Reset Page'); expect(b).toBeTruthy(); return b!; });
    confirmBtn.click();
    await vi.waitFor(() => { expect(resetCalls).toBe(1); });
  });
});

describe('Granular chemistry formatting checks and auto-format rules', () => {
  const sample = 'Dissolved PdCl2 in DMSO-d6 (5mL) at 70-80 °C; 13C NMR recorded.';

  it('checks all 5 chemistry formatting kinds by default and lets each rule be switched independently', () => {
    const all = findIssues(sample, baseLook, new Set());
    expect(all.map((x) => x.kind).sort()).toEqual(['formula', 'nucleus', 'range', 'solvent', 'unit']);

    const onlyFormula = findIssues(sample, baseLook, new Set(), {
      formula: true, solvent: false, nucleus: false, unit: false, range: false,
    });
    expect(onlyFormula.map((x) => x.kind)).toEqual(['formula']);

    const onlyUnitRange = findIssues(sample, baseLook, new Set(), {
      formula: false, solvent: false, nucleus: false, unit: true, range: true,
    });
    expect(onlyUnitRange.map((x) => x.kind).sort()).toEqual(['range', 'unit']);
  });

  it('lets auto-format rules for formulas, solvents and NMR nuclei be switched independently', () => {
    expect(typingFormats('CH2Cl2 ', 6, baseLook, new Set(), { ...DEFAULT_AUTO_CHEM_RULES, formula: false })).toHaveLength(0);
    expect(typingFormats('CH2Cl2 ', 6, baseLook, new Set(), { ...DEFAULT_AUTO_CHEM_RULES, formula: true }).length).toBeGreaterThan(0);

    expect(typingFormats('DMSO-d6 ', 7, baseLook, new Set(), { ...DEFAULT_AUTO_CHEM_RULES, solvent: false })).toHaveLength(0);
    expect(typingFormats('DMSO-d6 ', 7, baseLook, new Set(), { ...DEFAULT_AUTO_CHEM_RULES, solvent: true }).length).toBeGreaterThan(0);

    expect(typingFormats('13C NMR ', 7, baseLook, new Set(), { ...DEFAULT_AUTO_CHEM_RULES, nucleus: false })).toHaveLength(0);
    expect(typingFormats('13C NMR ', 7, baseLook, new Set(), { ...DEFAULT_AUTO_CHEM_RULES, nucleus: true }).length).toBeGreaterThan(0);
  });

  it('keeps independent proofing controls and their examples in info tips', () => {
    document.body.replaceChildren();
    let state: TypingPrefs = structuredClone(DEFAULT_TYPING);
    const dlg = new TypingDialog({
      get: () => state,
      set: (patch) => { state = { ...state, ...patch }; },
      location: async () => 'memory',
    });
    dlg.open();
    const el = document.querySelector<HTMLDialogElement>('dialog.typing-dialog')!;
    expect(el.querySelectorAll('input[data-crule]')).toHaveLength(5);
    expect(el.querySelectorAll('input[data-arule]')).toHaveLength(3);
    expect(el.querySelector('.ty-ex')).toBeNull();
    expect(el.querySelector('[data-crule="formula"]')!.parentElement!.querySelector('.info-icon')?.getAttribute('data-tip')).toContain('PdCl2 → PdCl₂');
    expect(el.querySelector('[data-crule="solvent"]')!.parentElement!.querySelector('.info-icon')?.getAttribute('data-tip')).toContain('DMSO-d6 → DMSO-d₆');
    expect(el.querySelector('[data-opt="numbers"]')!.parentElement!.querySelector('.info-icon')?.getAttribute('data-tip')).toContain('Press Ctrl+Z');

    const spell = el.querySelector<HTMLInputElement>('input[data-opt="spell"]')!;
    const rangeRule = el.querySelector<HTMLInputElement>('input[data-crule="range"]')!;
    spell.checked = false;
    spell.dispatchEvent(new Event('change', { bubbles: true }));
    rangeRule.checked = false;
    rangeRule.dispatchEvent(new Event('change', { bubbles: true }));

    expect(state.spelling).toBe(false);
    expect(state.chemCheck).toBe(true);
    expect(state.chemCheckRules?.range).toBe(false);
    expect(state.chemCheckRules?.formula).toBe(true);
  });
});

describe('Unified inline preview swatches', () => {
  const style = { ...STYLE_PRESETS[0].style };
  it('gives every inline choice swatch a uniform 30 px card height and preserves chemical font scale on wider salt swatches', () => {
    const swatches = [
      alkylSwatch('both'),
      bondEndSwatch(0),
      chargeSwatch(true, style),
      counterionSwatch(true, style),
      saltSwatch(true, style),
      problemSwatch('box', style),
      methylSwatch('Me', style),
      cursorAidSwatch('box'),
    ];
    for (const s of swatches) {
      expect(s.classList.contains('ask-thumb')).toBe(true);
      if (s instanceof HTMLCanvasElement) {
        expect(s.style.height).toBe(`${SWATCH_H}px`);
      }
    }
    const ion = counterionSwatch(true, style) as HTMLCanvasElement;
    const salt = saltSwatch(true, style) as HTMLCanvasElement;
    expect(parseFloat(ion.style.width)).toBe(SWATCH_W);
    expect(parseFloat(salt.style.width)).toBeGreaterThanOrEqual(SWATCH_W);
    expect(salt.style.height).toBe(`${SWATCH_H}px`);
  });
  it('keeps the salt swatch to a sensible width for a style with an implausibly long bond', () => {
    const style = STYLE_PRESETS[0].style;
    const huge = saltSwatch(true, { ...style, bondLength: 1e6 }) as HTMLCanvasElement;
    expect(parseFloat(huge.style.width)).toBeLessThanOrEqual(SALT_SWATCH_MAX_W);
    expect(parseFloat((saltSwatch(true, style) as HTMLCanvasElement).style.width)).toBeLessThan(SALT_SWATCH_MAX_W);
  });
});

describe('Precision numeric steppers and Drawing Style collapsible scheme overrides', () => {
  it('steps decimal inputs cleanly without binary float drift and supports Shift ×5', () => {
    expect(cleanStepNumber(0.1 + 0.2)).toBe(0.3);
    const input = document.createElement('input');
    input.type = 'number';
    input.value = '1.6';
    bindNumericStep(input, 0.1, 0, 10);
    expect(input.step).toBe('0.1');

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(input.value).toBe('1.7');

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true, bubbles: true }));
    expect(input.value).toBe('1.2');

    const btns = stepButtons(input, 0.1, 0, 10, 'pt');
    const [minus, plus] = [...btns.querySelectorAll('button')];
    plus.click();
    expect(input.value).toBe('1.3');
    minus.click();
    expect(input.value).toBe('1.2');
  });

  it('uses fine step intervals in Drawing Style and collapses scheme overrides unless set on the style', async () => {
    document.body.replaceChildren();
    const base = { ...STYLE_PRESETS[0].style };
    delete base.scheme;
    const p1 = editDrawingStyle({ current: base, own: [], kindPlural: 'drawings', where: 'this drawing', isDefault: false, hasStructures: false });
    const dlg1 = document.querySelector<HTMLDialogElement>('dialog.style-dialog')!;
    const marginInput = [...dlg1.querySelectorAll<HTMLLabelElement>('label.md-row')].find((l) => l.textContent!.startsWith('Margin width'))!.querySelector('input')!;
    const lineInput = [...dlg1.querySelectorAll<HTMLLabelElement>('label.md-row')].find((l) => l.textContent!.startsWith('Line width'))!.querySelector('input')!;
    const bondInput = [...dlg1.querySelectorAll<HTMLLabelElement>('label.md-row')].find((l) => l.textContent!.startsWith('Bond length'))!.querySelector('input')!;
    expect(marginInput.step).toBe('0.1');
    expect(lineInput.step).toBe('0.05');
    expect(bondInput.step).toBe('0.2');
    expect(dlg1.querySelector<HTMLDetailsElement>('.style-scheme-overrides')!.open).toBe(false);
    dlg1.close();
    await p1;

    // With scheme overrides present on the style, the disclosure opens automatically
    document.body.replaceChildren();
    const withScheme = { ...STYLE_PRESETS[0].style, scheme: { textGap: 4.2 } };
    const p2 = editDrawingStyle({ current: withScheme, own: [], kindPlural: 'drawings', where: 'this drawing', isDefault: false, hasStructures: false });
    const dlg2 = document.querySelector<HTMLDialogElement>('dialog.style-dialog')!;
    expect(dlg2.querySelector<HTMLDetailsElement>('.style-scheme-overrides')!.open).toBe(true);
    dlg2.close();
    await p2;
  });

  it('formats font sizes to 1 decimal place, supports independent relative font-size ratios, omits Chain angle and 1 pt smaller, and computes resultsGap span', async () => {
    document.body.replaceChildren();
    const noisy = {
      ...STYLE_PRESETS[0].style,
      labelSize: 10.139,
      captionSize: 8.667,
      arrowTextSize: 7.834,
    };
    const p = editDrawingStyle({ current: noisy, own: [], kindPlural: 'drawings', where: 'this drawing', isDefault: false, hasStructures: false });
    const dlg = document.querySelector<HTMLDialogElement>('dialog.style-dialog')!;
    expect(dlg.textContent).not.toContain('Chain angle');
    expect(dlg.textContent).not.toContain('1 pt smaller');

    const rowFor = (prefix: string) => [...dlg.querySelectorAll<HTMLLabelElement>('label.md-row')].find((l) => l.textContent!.startsWith(prefix))!;
    const labelSizeIn = rowFor('Atom labels').querySelector<HTMLInputElement>('input.md-num')!;
    const captionSizeIn = rowFor('Captions').querySelector<HTMLInputElement>('input.md-num')!;
    const arrowSizeIn = rowFor('Text above and below arrows').querySelector<HTMLInputElement>('input.md-num')!;
    expect(labelSizeIn.value).toBe('10.1');
    expect(captionSizeIn.value).toBe('8.7');
    expect(arrowSizeIn.value).toBe('7.8');

    // Enable relative ratio on Text above and below arrows (0.8 ×) and ID labels (0.9 ×), leaving Captions fixed
    const arrowRatioChk = dlg.querySelector<HTMLInputElement>('input[aria-label="Text above and below arrows: set font size relative to atom labels"]')!;
    const arrowRatioIn = dlg.querySelector<HTMLInputElement>('input[aria-label="Text above and below arrows font size ratio relative to atom labels"]')!;
    const idRatioChk = dlg.querySelector<HTMLInputElement>('input[aria-label="ID labels: set font size relative to atom labels"]')!;
    const idRatioIn = dlg.querySelector<HTMLInputElement>('input[aria-label="ID labels font size ratio relative to atom labels"]')!;

    arrowRatioChk.checked = true;
    arrowRatioChk.dispatchEvent(new Event('change', { bubbles: true }));
    arrowRatioIn.value = '0.8';
    arrowRatioIn.dispatchEvent(new Event('input', { bubbles: true }));

    idRatioChk.checked = true;
    idRatioChk.dispatchEvent(new Event('change', { bubbles: true }));
    idRatioIn.value = '0.9';
    idRatioIn.dispatchEvent(new Event('input', { bubbles: true }));

    // Changing Atom labels to 12 pt updates arrow text (9.6 pt) and ID labels (10.8 pt) while Captions stays 8.7 pt
    labelSizeIn.value = '12';
    labelSizeIn.dispatchEvent(new Event('input', { bubbles: true }));
    expect(arrowSizeIn.value).toBe('9.6');
    expect(captionSizeIn.value).toBe('8.7');

    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    const res = await p;
    expect(res).not.toBeNull();
    expect(res!.style.chainAngle).toBe(120);
    expect(res!.style.labelSize).toBe(12);
    expect(res!.style.captionSize).toBe(8.7);
    expect(res!.style.captionSizeRatio).toBeUndefined();
    expect(res!.style.arrowTextSizeRatio).toBe(0.8);
    expect(res!.style.arrowTextSize).toBe(9.6);
    expect(res!.style.idLook?.sizeRatio).toBe(0.9);
    expect(res!.style.idLook?.size).toBe(10.8);

    // Verify schemeSpan('resultsGap') returns a valid callout span and stylePreview renders two uncropped canvases
    const sample = sampleDrawing(STYLE_PRESETS[0].style);
    const rgSpan = schemeSpan(sample, 'resultsGap', {});
    expect(rgSpan).not.toBeNull();
    expect(rgSpan!.label).toMatch(/pt$/);
    const prev = stylePreview(noisy, {}, 352, 'resultsGap');
    expect(prev.querySelectorAll('canvas')).toHaveLength(2);
    expect(prev.querySelector('.sw-cap')?.textContent).toContain('10.1 pt');
  });
});

describe('Consolidated Appearance & Colors page', () => {
  it('renders theme, mode colors, Reading Mode and custom palettes together and applies changes', async () => {
    document.body.replaceChildren();
    let applied: AppearanceApplied | null = null;
    const p = appearanceSettingsPage({
      get: () => ({
        appTheme: 'darkgray',
        density: 'cozy',
        shadows: 'light',
        animations: 'fast',
        uiScale: 1,
        canScale: true,
        modeColours: { ...DEFAULT_MODE_COLOURS },
        darkOn: false,
        darkPalette: 'Graphite',
        darkOwn: [],
        docStyle: { ...STYLE_PRESETS[0].style },
      }),
      apply: (next) => { applied = next; },
    });
    const dlg = document.querySelector<HTMLDialogElement>('dialog.appearance-dialog')!;
    expect([...dlg.querySelectorAll<HTMLElement>('[data-sec]')].map((h) => h.dataset.sec)).toEqual([
      'theme', 'mode-colours', 'dark', 'palettes',
    ]);
    const selects = [...dlg.querySelectorAll('select')];
    selects[0].value = 'light';
    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await p;
    expect(applied).not.toBeNull();
    expect(applied!.appTheme).toBe('light');
  });

  it('names each Restore standard color button with the mode in Title Case', () => {
    document.body.replaceChildren();
    void appearanceSettingsPage({
      get: () => ({
        appTheme: 'light', density: 'cozy', shadows: 'light', animations: 'fast', uiScale: 1, canScale: true,
        modeColours: { ...DEFAULT_MODE_COLOURS }, darkOn: false, darkPalette: 'Graphite', darkOwn: [],
        docStyle: { ...STYLE_PRESETS[0].style },
      }),
      apply: () => {},
    });
    const dlg = document.querySelector<HTMLDialogElement>('dialog.appearance-dialog')!;
    const si = dlg.querySelector<HTMLInputElement>('input[type="color"][data-mode="si"]')!;
    const btn = si.parentElement!.querySelector('button')!;
    expect(btn.getAttribute('aria-label')).toBe('Restore the standard color for SI Projects');
    expect(btn.title).toBe('Restore the standard color for SI Projects');
    dlg.close();
  });
});

describe('New workflow settings round-trip and Editor snapAngleStep', () => {
  it('persists snapAngleStep, granular proofing rules and export defaults, with legacy spellCheck fallback', () => {
    const custom = {
      ...DEFAULT_SETTINGS,
      snapAngleStep: 10 as const,
      chemCheck: false,
      chemCheckRules: { ...DEFAULT_CHEM_CHECK_RULES, unit: false },
      autoChemRules: { ...DEFAULT_AUTO_CHEM_RULES, nucleus: false },
      exportDpi: 600 as const,
      exportBackground: 'white' as const,
    };
    const parsed = parseSettings(settingsText(custom));
    expect(parsed.snapAngleStep).toBe(10);
    expect(parsed.chemCheck).toBe(false);
    expect(parsed.chemCheckRules.unit).toBe(false);
    expect(parsed.autoChemRules.nucleus).toBe(false);
    expect(parsed.exportDpi).toBe(600);
    expect(parsed.exportBackground).toBe('white');

    const legacy = parseSettings(JSON.stringify({ spellCheck: false }));
    expect(legacy.spellCheck).toBe(false);
    expect(legacy.chemCheck).toBe(false);
  });

  it('uses Editor.options.snapAngleStep (10° vs 30°) when snapping bond angles', () => {
    const doc = new Doc();
    const scene = document.createElement('canvas');
    const overlay = document.createElement('canvas');
    const host = document.createElement('div');
    const ed = new Editor(doc, new Renderer(scene, overlay), host);
    ed.options.fixedLength = true;
    ed.options.fixedAngles = true;
    const snapEnd = (ed as unknown as { snapEnd(from: { x: number; y: number }, p: { x: number; y: number }, L: number): { pt: { x: number; y: number } } }).snapEnd.bind(ed);

    const rad19 = (19 * Math.PI) / 180;
    const raw = { x: Math.cos(rad19) * 30, y: Math.sin(rad19) * 30 };

    ed.options.snapAngleStep = 10;
    const p10 = snapEnd({ x: 0, y: 0 }, raw, 20).pt;
    expect((Math.atan2(p10.y, p10.x) * 180) / Math.PI).toBeCloseTo(20, 5);

    ed.options.snapAngleStep = 30;
    const p30 = snapEnd({ x: 0, y: 0 }, raw, 20).pt;
    expect((Math.atan2(p30.y, p30.x) * 180) / Math.PI).toBeCloseTo(30, 5);
  });
});

describe('Keyboard Shortcuts (Canvas) contexts, Numpad preview, and live mini-canvas sandbox', () => {
  it('labels Canvas-specific contexts with (Canvas), renders full Numpad keys, and mounts the live shortcut sandbox', () => {
    document.body.replaceChildren();
    const canvasCtxs = CONTEXTS.filter((c) => c.canvas);
    expect(canvasCtxs.map((c) => c.id)).toEqual(['atom', 'bond', 'space']);
    for (const c of canvasCtxs) expect(c.title).toContain('(Canvas)');
    expect(CONTEXTS.find((c) => c.id === 'slides')!.title).not.toContain('(Canvas)');

    const kb = keyBoard({ mac: false, bind: () => {} });
    const numpadEl = kb.querySelector('.kb-numpad')!;
    expect(numpadEl).toBeTruthy();
    expect(numpadEl.querySelectorAll('.kb-key').length).toBe(NUMPAD.length);

    let keep = true, sticky = true;
    const dlg = new HotkeysDialog({
      mac: false,
      location: async () => 'memory',
      exportKeys: () => {},
      importKeys: () => {},
      keepHotspot: { get: () => keep, set: (v) => { keep = v; } },
      stickyHotspot: { get: () => sticky, set: (v) => { sticky = v; } },
    });
    dlg.open();
    const root = document.querySelector<HTMLDialogElement>('dialog.hotkeys')!;
    const demo = root.querySelector<HTMLElement>('.kb-demo')!;
    expect(demo).toBeTruthy();
    expect(demo.hidden).toBe(false);

    // Switching context to "slides" hides the Canvas-specific demo sandbox
    const sel = root.querySelector<HTMLSelectElement>('.kb-bar select')!;
    sel.value = 'slides';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    expect(demo.hidden).toBe(true);

    // Switching back to "bond" reveals the sandbox again
    sel.value = 'bond';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    expect(demo.hidden).toBe(false);
    root.close();
  });

  it('replaces the flat command dropdown with a searchable, categorized command browser when clicking a key', () => {
    document.body.replaceChildren();
    const bound: [string, string, string | null][] = [];
    const kb = keyBoard({
      mac: false,
      bind: (ctx, chord, action) => {
        bound.push([ctx, chord, action]);
      },
    });
    document.body.append(kb);

    // Switch to "command" (Anywhere) context and click F9 (unassigned)
    const ctxSel = kb.querySelector<HTMLSelectElement>('.kb-bar select')!;
    ctxSel.value = 'command';
    ctxSel.dispatchEvent(new Event('change', { bubbles: true }));
    const f9Key = kb.querySelector<HTMLButtonElement>('.kb-key[data-chord="F9"]')!;
    f9Key.click();

    const remap = kb.querySelector<HTMLElement>('.kb-remap')!;
    expect(remap).toBeTruthy();
    // Multiple organized category pills exist (All, File..., Chemistry..., etc.) and developer tools are omitted
    const pills = [...remap.querySelectorAll<HTMLButtonElement>('.kb-cat-pill')];
    expect(pills.length).toBeGreaterThan(5);
    expect(remap.textContent).not.toContain('Inspect Element');

    // Filter by clicking the Chemistry category pill
    const chemPill = pills.find((p) => p.dataset.cat === 'cmd-chem')!;
    expect(chemPill).toBeTruthy();
    chemPill.click();
    expect(remap.querySelectorAll('.kb-remap-group')).toHaveLength(1);

    // Search for "smart clean" and press Enter to bind immediately
    const search = remap.querySelector<HTMLInputElement>('.kb-remap-search')!;
    search.value = 'smart clean';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    const items = [...remap.querySelectorAll<HTMLButtonElement>('.kb-remap-item')];
    expect(items.length).toBeGreaterThanOrEqual(1);
    expect(rowAction(items[0])).toBe('command smart-clean');
    expect(items[0].hasAttribute('data-action')).toBe(false);
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(bound.at(-1)).toEqual(['command', 'F9', 'command smart-clean']);

    // Switch to "atom" context, click "q", and type a new custom label "OTBS"
    ctxSel.value = 'atom';
    ctxSel.dispatchEvent(new Event('change', { bubbles: true }));
    kb.querySelector<HTMLButtonElement>('.kb-key[data-chord="q"]')!.click();
    const atomSearch = kb.querySelector<HTMLInputElement>('.kb-remap-search')!;
    atomSearch.value = 'OTBS';
    atomSearch.dispatchEvent(new Event('input', { bubbles: true }));
    const customRow = kb.querySelector<HTMLButtonElement>('.kb-remap-item.kb-remap-custom')!;
    expect(customRow).toBeTruthy();
    expect(rowAction(customRow)).toBe('label OTBS');
    expect(customRow.hasAttribute('data-action')).toBe(false);
    customRow.click();
    expect(bound.at(-1)).toEqual(['atom', 'q', 'label OTBS']);
  });
});

describe('Newman Projections organized sections, downward font picker, dotSize, and 5-canvas previews', () => {
  it('renders categorical sections, adjacent steppers, downward font dropdown, 4 projection cards + bottom chart preview, and saves dotSize/radius', async () => {
    document.body.replaceChildren();
    let projDraws = 0, chartDraws = 0;
    let savedPrefs = structuredClone(DEFAULT_NEWMAN_PREFS);
    const p = newmanSettings(
      DEFAULT_NEWMAN_PREFS,
      {
        projections: (_prefs, cvs) => {
          expect(cvs.staggered).toBeInstanceOf(HTMLCanvasElement);
          expect(cvs.sawhorse).toBeInstanceOf(HTMLCanvasElement);
          expect(cvs.eclipsed).toBeInstanceOf(HTMLCanvasElement);
          expect(cvs.ring).toBeInstanceOf(HTMLCanvasElement);
          projDraws++;
        },
        chart: (_prefs, cv) => {
          expect(cv).toBeInstanceOf(HTMLCanvasElement);
          chartDraws++;
        },
      },
      (next) => { savedPrefs = next; },
      0,
    );
    const dlg = document.querySelector<HTMLDialogElement>('dialog.newman-settings')!;
    expect([...dlg.querySelectorAll<HTMLElement>('h3[data-sec]')].map((h) => h.dataset.sec)).toEqual([
      'defaults', 'labels', 'newman-geom', 'sawhorse', 'chart',
    ]);
    expect(projDraws).toBeGreaterThan(0);
    expect(chartDraws).toBeGreaterThan(0);
    expect(dlg.querySelector('.ns-chart-canvas')).toBeTruthy();

    // Verify +/- step buttons are adjacent inside .ns-num-group
    const radiusGroup = dlg.querySelector<HTMLElement>('.ns-num-group[data-step-for="radius"]')!;
    const radiusIn = radiusGroup.querySelector<HTMLInputElement>('input[name="radius"]')!;
    expect(radiusIn.nextElementSibling?.classList.contains('num-step-btns')).toBe(true);
    radiusGroup.querySelectorAll('button')[1].click(); // +0.02
    expect(Number(radiusIn.value)).toBeCloseTo(0.64, 2);

    // Enable central front-atom dot and change dotSize
    const dotChk = dlg.querySelector<HTMLInputElement>('input[name="dot"]')!;
    const dotSizeIn = dlg.querySelector<HTMLInputElement>('input[name="dotSize"]')!;
    expect(dotSizeIn.disabled).toBe(true);
    dotChk.checked = true;
    dotChk.dispatchEvent(new Event('change', { bubbles: true }));
    expect(dotSizeIn.disabled).toBe(false);
    dotSizeIn.value = '2.4';
    dotSizeIn.dispatchEvent(new Event('input', { bubbles: true }));

    // Verify custom font picker opens downward (top >= button bottom)
    const fontBtn = dlg.querySelector<HTMLButtonElement>('.ns-font-btn')!;
    fontBtn.click();
    const pop = document.querySelector<HTMLElement>('.ns-font-pop')!;
    expect(pop).toBeTruthy();
    expect(parseFloat(pop.style.top)).toBeGreaterThanOrEqual(fontBtn.getBoundingClientRect().bottom);
    const arialItem = [...pop.querySelectorAll<HTMLElement>('.combo-item')].find((el) => el.dataset.val === 'Arial')!;
    arialItem.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    expect(document.querySelector('.ns-font-pop')).toBeNull();

    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await p;
    expect(savedPrefs.look.radius).toBeCloseTo(0.64, 2);
    expect(savedPrefs.look.dot).toBe(true);
    expect(savedPrefs.look.dotSize).toBe(2.4);
    expect(savedPrefs.look.text?.font).toBe('Arial');

    const roundTripped = parseNewmanPrefs(JSON.parse(JSON.stringify(savedPrefs)));
    expect(roundTripped.look.dotSize).toBe(2.4);
    expect(roundTripped.look.radius).toBeCloseTo(0.64, 2);
  });
});
