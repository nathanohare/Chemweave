// Settings ▸ Appearance and Colors: application theme, control density, shadows, animations,
// mode accent colors, Reading Mode (screen-only dark canvas view), and custom color palettes.

import { previewSlot, showDialog } from './dialog-host';
import { addInfo } from './info-tip';
import { DEFAULT_MODE_COLOURS, modeColour, type ColourMode, type ModeColours, type ModeColourStyle } from './mode-colours';
import { DARK_PALETTES, darkPaletteNamed, readingPaletteToKeep, type DarkPalette } from '../dark-page';
import { readingPreview } from './settings-previews';
import { renderPaletteEditor } from './palette-ui';
import type { DocStyle } from '../style';
import type { Settings } from '../settings';

export interface AppearanceState {
  appTheme: Settings['appTheme'];
  density: Settings['density'];
  shadows: Settings['shadows'];
  animations: 'off' | 'fast' | 'normal';
  uiScale: number;
  canScale: boolean;
  modeColours: ModeColours;
  darkOn: boolean;
  darkPalette: string;
  darkOwn: DarkPalette[];
  docStyle: DocStyle;
}

export interface AppearanceApplied {
  appTheme: Settings['appTheme'];
  density: Settings['density'];
  shadows: Settings['shadows'];
  animations: 'off' | 'fast' | 'normal';
  uiScale?: number;
  modeColours: ModeColours;
  darkOn: boolean;
  darkPalette: string;
  darkOwn: DarkPalette[];
}

export interface AppearanceHost {
  get(): AppearanceState;
  apply(next: AppearanceApplied): void;
}

const MODE_LABELS: [ColourMode, string, string][] = [
  ['drawing', 'Canvases', 'Canvas'],
  ['slides', 'Presentations', 'Slides'],
  ['sheet', 'Spreadsheets', 'Sheet'],
  ['document', 'Documents', 'Doc'],
  ['design', 'Designs', 'Design'],
  ['si', 'SI Projects', 'SI'],
];

const UI_SCALES = [0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.5];

export function appearanceSettingsPage(host: AppearanceHost): Promise<void> {
  return new Promise((resolve) => {
    const s = host.get();
    let modeColours: ModeColours = { ...s.modeColours };
    let darkOwn: DarkPalette[] = s.darkOwn.map((p) => ({ ...p }));
    let curDark: DarkPalette = darkPaletteNamed(s.darkPalette, darkOwn);

    const d = document.createElement('dialog');
    d.className = 'ask appearance-dialog';
    d.setAttribute('aria-label', 'Appearance and Colors');
    const form = document.createElement('form');
    form.method = 'dialog';
    form.className = 'ask-form';
    form.noValidate = true;
    d.append(form);

    const h2 = document.createElement('h2');
    h2.textContent = 'Appearance and Colors';
    form.append(h2);

    const subhead = (text: string, sec: string, help?: string) => {
      const h = document.createElement('h3');
      h.className = 'ask-subhead';
      h.dataset.sec = sec;
      h.textContent = text;
      if (help) addInfo(h, help);
      form.append(h);
      return h;
    };

    const selectRow = (label: string, opts: [string, string][], value: string, help?: string): HTMLSelectElement => {
      const row = document.createElement('label');
      row.className = 'ask-row';
      const name = document.createElement('span');
      name.textContent = label;
      const sel = document.createElement('select');
      for (const [v, t] of opts) sel.append(new Option(t, v));
      sel.value = value;
      row.append(name, sel);
      if (help) addInfo(row, help);
      form.append(row);
      return sel;
    };

    // 1. Theme and interface
    subhead('Theme and interface', 'theme');
    const themeSel = selectRow('Application theme', [
      ['darkgray', 'Dark Gray'],
      ['light', 'Light'],
      ['dark', 'Dark'],
      ['system', 'Use System Setting'],
    ], s.appTheme, 'Sets the window chrome, ribbons, panels and dialogs. Drawings, slides and documents remain white unless Reading Mode is turned on below.');

    const densitySel = selectRow('Control density', [
      ['snug', 'Compact'],
      ['cozy', 'Cozy'],
      ['normal', 'Normal'],
      ['standard', 'Standard'],
      ['large', 'Large'],
    ], s.density, 'Controls spacing and icon size across ribbons, toolboxes and side panels.');

    const animSel = selectRow('Animations', [
      ['off', 'Off'],
      ['fast', 'Fast'],
      ['normal', 'Normal'],
    ], s.animations, 'Windows, menus, ribbon tabs and panels fade or slide in briefly as they open. Off shows everything immediately. Clicks and keys never wait for an animation.');

    const shadowSel = selectRow('Menu and toolbox shadows', [
      ['light', 'Light'],
      ['strong', 'Strong'],
      ['off', 'Off'],
    ], s.shadows);

    let scaleSel: HTMLSelectElement | null = null;
    if (s.canScale) {
      const choices = [...new Set([...UI_SCALES, Math.round(s.uiScale * 100) / 100])].sort((a, b) => a - b);
      scaleSel = selectRow('Interface size', choices.map((v) => [String(v), `${Math.round(v * 100)}%`]), String(Math.round(s.uiScale * 100) / 100),
        'Scales the entire interface (menus, ribbons, panels and text). Ctrl+Alt+=, Ctrl+Alt+- and Ctrl+Alt+0 adjust this at any time.');
    }

    // 2. Mode accent colors
    subhead('Mode accent colors', 'mode-colours',
      'Each workspace mode has its own accent color so you can tell at a glance whether you are in a canvas, presentation, spreadsheet, document, design or SI project.');
    const modeStyleSel = selectRow('Apply mode color to', [
      ['accent', 'Buttons, highlights and tab icons'],
      ['window', 'Whole window: menu bar and tab strip too'],
      ['off', 'Off: use Canvas color everywhere'],
    ], modeColours.style);

    const mcGrid = document.createElement('div');
    mcGrid.className = 'ap-mode-grid';
    const modeInputs = new Map<ColourMode, HTMLInputElement>();
    for (const [mode, label] of MODE_LABELS) {
      const item = document.createElement('label');
      item.className = 'ap-mode-item';
      const span = document.createElement('span');
      span.textContent = label;
      const ctrls = document.createElement('span');
      ctrls.className = 'md-controls';
      const inp = document.createElement('input');
      inp.type = 'color';
      inp.dataset.mode = mode;
      inp.value = modeColours[mode];
      inp.setAttribute('aria-label', `${label} color`);
      inp.addEventListener('input', () => {
        modeColours = { ...modeColours, [mode]: inp.value.toLowerCase() };
        refreshPreview();
      });
      const std = document.createElement('button');
      std.type = 'button';
      std.textContent = '↺';
      std.title = `Restore standard ${label.toLowerCase()} color`;
      std.setAttribute('aria-label', std.title);
      std.addEventListener('click', (e) => {
        e.preventDefault();
        modeColours = { ...modeColours, [mode]: DEFAULT_MODE_COLOURS[mode] };
        inp.value = DEFAULT_MODE_COLOURS[mode];
        form.dispatchEvent(new Event('input', { bubbles: true }));
        refreshPreview();
      });
      modeInputs.set(mode, inp);
      ctrls.append(inp, std);
      item.append(span, ctrls);
      mcGrid.append(item);
    }
    const resetModesBtn = document.createElement('button');
    resetModesBtn.type = 'button';
    resetModesBtn.textContent = 'Reset Mode Colors';
    resetModesBtn.addEventListener('click', () => {
      modeColours = { ...DEFAULT_MODE_COLOURS };
      modeStyleSel.value = modeColours.style;
      for (const [m, inp] of modeInputs) inp.value = modeColours[m];
      form.dispatchEvent(new Event('input', { bubbles: true }));
      refreshPreview();
    });
    const resetModesRow = document.createElement('div');
    resetModesRow.className = 'ap-subactions';
    resetModesRow.append(resetModesBtn);
    form.append(mcGrid, resetModesRow);

    modeStyleSel.addEventListener('change', () => {
      modeColours = { ...modeColours, style: modeStyleSel.value as ModeColourStyle };
      refreshPreview();
    });

    // 3. Reading Mode (screen-only dark canvas view)
    subhead('Reading Mode (dark canvas view)', 'dark',
      'Displays pages on a dark background on screen only: files, printing, copying and exports remain black ink on white paper. View ▸ Reading Mode or the status bar eye button switches it at any time.');
    const darkOnRow = document.createElement('label');
    darkOnRow.className = 'ask-row ask-check';
    const darkOnBox = document.createElement('input');
    darkOnBox.type = 'checkbox';
    darkOnBox.checked = s.darkOn;
    const darkOnText = document.createElement('span');
    darkOnText.textContent = 'Use Reading Mode on screen now';
    darkOnRow.append(darkOnBox, darkOnText);
    form.append(darkOnRow);

    const allDark = (): DarkPalette[] => [...DARK_PALETTES, ...darkOwn];
    const darkPaletteSel = selectRow('Reading Mode palette',
      allDark().map((p) => [p.name, darkOwn.some((o) => o.name === p.name) ? `${p.name} (Custom)` : p.name]),
      curDark.name);

    const paperRow = document.createElement('label');
    paperRow.className = 'ask-row';
    const paperIn = document.createElement('input');
    paperIn.type = 'color';
    paperIn.value = curDark.paper;
    paperRow.append(Object.assign(document.createElement('span'), { textContent: 'Paper color on screen' }), paperIn);

    const inkRow = document.createElement('label');
    inkRow.className = 'ask-row';
    const inkIn = document.createElement('input');
    inkIn.type = 'color';
    inkIn.value = curDark.ink;
    inkRow.append(Object.assign(document.createElement('span'), { textContent: 'Black ink color on screen' }), inkIn);

    const saveNameRow = document.createElement('label');
    saveNameRow.className = 'ask-row';
    const saveNameIn = document.createElement('input');
    saveNameIn.type = 'text';
    saveNameIn.placeholder = 'Leave blank to use selected palette';
    saveNameRow.append(Object.assign(document.createElement('span'), { textContent: 'Save as custom palette' }), saveNameIn);
    addInfo(saveNameRow, 'Edit the paper or ink color and enter a name to save a reusable custom Reading Mode palette.');
    form.append(paperRow, inkRow, saveNameRow);

    darkPaletteSel.addEventListener('change', () => {
      const base = darkPaletteNamed(darkPaletteSel.value, darkOwn);
      curDark = base;
      paperIn.value = base.paper;
      inkIn.value = base.ink;
      refreshPreview();
    });
    paperIn.addEventListener('input', () => refreshPreview());
    inkIn.addEventListener('input', () => refreshPreview());

    // 4. Custom color palettes
    subhead('Custom color palettes', 'palettes',
      'Rows of colors shown in every color menu across all modes. Start an empty palette or add a preset row. Click a swatch to change it, × to remove it, or type a hex code and press Enter.');
    const marker = document.createElement('input');
    marker.type = 'hidden';
    marker.value = '0';
    form.append(marker);
    const palettesHost = document.createElement('div');
    palettesHost.className = 'ap-palettes-host';
    renderPaletteEditor(palettesHost, () => {
      marker.value = String(Number(marker.value) + 1);
      form.dispatchEvent(new Event('input', { bubbles: true }));
    });
    form.append(palettesHost);

    // Buttons (hidden inside SettingsWindow, which drives submit/cancel via its own footer)
    const btns = document.createElement('p');
    btns.className = 'ask-buttons';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.textContent = 'Cancel';
    const applyBtn = document.createElement('button');
    applyBtn.type = 'submit';
    applyBtn.className = 'primary';
    applyBtn.textContent = 'Save';
    btns.append(cancelBtn, applyBtn);
    form.append(btns);

    // Live right-hand preview
    const buildPreview = (): HTMLElement => {
      const box = document.createElement('div');
      box.className = 'ap-preview';
      const modesTitle = document.createElement('h4');
      modesTitle.className = 'ap-prev-sub';
      modesTitle.textContent = 'Mode accents';
      const chips = document.createElement('div');
      chips.className = 'ap-mode-chips';
      for (const [m, , short] of MODE_LABELS) {
        const chip = document.createElement('span');
        chip.className = 'ap-mode-chip';
        const swatch = document.createElement('i');
        swatch.style.background = modeColour(m, modeColours);
        chip.append(swatch, short);
        chips.append(chip);
      }
      const darkTitle = document.createElement('h4');
      darkTitle.className = 'ap-prev-sub';
      darkTitle.textContent = 'Reading Mode on screen';
      const base = darkPaletteNamed(darkPaletteSel.value, darkOwn);
      const shownDark = readingPaletteToKeep({ paper: paperIn.value, ink: inkIn.value, name: 'preview' }, curDark, base) ?? base;
      box.append(modesTitle, chips, darkTitle, readingPreview(shownDark, s.docStyle));
      return box;
    };

    let slot: HTMLElement | null = null;
    const refreshPreview = () => {
      if (slot) slot.replaceChildren(buildPreview());
    };

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      if (d.open) d.close();
      d.remove();
      resolve();
    };

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const base = darkPaletteNamed(darkPaletteSel.value, darkOwn);
      const customDark = readingPaletteToKeep({ paper: paperIn.value, ink: inkIn.value, name: saveNameIn.value }, curDark, base);
      let nextDarkPalette = base.name;
      if (customDark) {
        darkOwn = [...darkOwn.filter((o) => o.name !== customDark.name), customDark];
        nextDarkPalette = customDark.name;
      }
      host.apply({
        appTheme: (['darkgray', 'light', 'dark', 'system'] as const).includes(themeSel.value as Settings['appTheme']) ? themeSel.value as Settings['appTheme'] : s.appTheme,
        density: (['snug', 'cozy', 'normal', 'standard', 'large'] as const).includes(densitySel.value as Settings['density']) ? densitySel.value as Settings['density'] : s.density,
        shadows: (['light', 'strong', 'off'] as const).includes(shadowSel.value as Settings['shadows']) ? shadowSel.value as Settings['shadows'] : s.shadows,
        animations: (['off', 'fast', 'normal'] as const).includes(animSel.value as 'off' | 'fast' | 'normal') ? animSel.value as 'off' | 'fast' | 'normal' : s.animations,
        ...(scaleSel ? { uiScale: Number(scaleSel.value) || s.uiScale } : {}),
        modeColours,
        darkOn: darkOnBox.checked,
        darkPalette: nextDarkPalette,
        darkOwn,
      });
      finish();
    });

    cancelBtn.addEventListener('click', finish);
    d.addEventListener('cancel', (e) => { e.preventDefault(); finish(); });
    d.addEventListener('close', finish);
    d.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); });

    document.body.append(d);
    showDialog(d);
    slot = previewSlot('Preview');
    refreshPreview();
  });
}
