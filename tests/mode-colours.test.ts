// Mode colours: each mode's colour gives readable accents in both themes, a menu bar that
// white text reads on, and settings that ignore anything that isn't a colour.

import { describe, it, expect } from 'vitest';
import { modePalette, contrast, parseModeColours, modeColour, DEFAULT_MODE_COLOURS } from '../src/ui/mode-colours';
import { parseSettings, settingsText, DEFAULT_SETTINGS } from '../src/settings';

const WHITE = '#ffffff';
const DARK_PANEL = '#252a32';
/** The light theme's chrome (app.css --chrome). */
const CHROME = '#e9ebef';

describe('mode colours', () => {
  it('measures contrast the standard way', () => {
    expect(contrast('#000000', WHITE)).toBeCloseTo(21, 5);
    expect(contrast(WHITE, WHITE)).toBeCloseTo(1, 5);
    expect(contrast('#2f6fdf', WHITE)).toBeCloseTo(4.71, 1);
  });
  it('keeps a colour as it is where it reads, and darkens it only as far as the chrome needs', () => {
    expect(modePalette('#2647a8').accent).toBe('#2647a8'); // the documents' blue reads on the chrome already
    const p = modePalette('#2f6fdf');
    expect(p.accent).toBe('#2b66cd'); // readable on white (4.7:1), not on the chrome (#e9ebef, 3.9:1): a little darker
    expect(p.soft).toBe('#e2ebfb'); // was #e3ecfc
    expect(p.accentDark).toBe('#819ecf'); // muted for the dark theme (was #7babff)
    expect(modePalette('#0e7c93').accentDark).toBe('#4ea9bc'); // Canvas teal, the maintainer's pick (was #3fdeff)
  });
  it('makes every colour readable, however pale or dark it is chosen', () => {
    for (const c of ['#c8572a', '#ffd800', '#00ff66', '#ffffff', '#000000', '#1e8a50', '#7f3fbf', ...Object.values(DEFAULT_MODE_COLOURS).filter((v) => v.startsWith('#'))]) {
      const p = modePalette(c);
      expect(contrast(p.accent, WHITE)).toBeGreaterThanOrEqual(4.5);
      // the chosen ribbon tab's word on the chrome, and a pressed button's words on its pale fill (WCAG AA)
      expect(contrast(p.accent, CHROME), c).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.accent, p.soft), c).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.accentDark, DARK_PANEL)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(WHITE, p.bar)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(WHITE, p.barDark)).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('darkens the slides orange only a little for text', () => {
    const p = modePalette('#c8572a');
    expect(contrast('#c8572a', WHITE)).toBeLessThan(4.5);
    expect(p.accent).not.toBe('#c8572a');
    expect(contrast(p.accent, WHITE)).toBeLessThan(6);
    expect(contrast(p.accent, CHROME)).toBeLessThan(5);
  });
  it('uses the drawing colour everywhere when switched off', () => {
    expect(modeColour('slides', DEFAULT_MODE_COLOURS)).toBe('#c8572a');
    expect(modeColour('slides', { ...DEFAULT_MODE_COLOURS, style: 'off' })).toBe(DEFAULT_MODE_COLOURS.drawing);
    expect(modeColour('sheet', DEFAULT_MODE_COLOURS)).toBe('#1e8a50');
    expect(modeColour('sheet', { ...DEFAULT_MODE_COLOURS, style: 'off' })).toBe(DEFAULT_MODE_COLOURS.drawing);
    expect(modeColour('document', DEFAULT_MODE_COLOURS)).toBe('#2647a8');
    expect(modeColour('document', { ...DEFAULT_MODE_COLOURS, style: 'off' })).toBe(DEFAULT_MODE_COLOURS.drawing);
  });
  it('reads saved choices, ignoring anything that is not a colour', () => {
    expect(parseModeColours(undefined)).toEqual(DEFAULT_MODE_COLOURS);
    expect(parseModeColours({ style: 'window', drawing: '#00AA00', slides: 'orange' })).toEqual({ style: 'window', drawing: '#00aa00', slides: '#c8572a', sheet: '#1e8a50', document: '#2647a8', design: '#7b3fbf', si: '#8a2c6f' });
    expect(parseModeColours({ sheet: '#AA0000' }).sheet).toBe('#aa0000');
    expect(parseModeColours({ document: '#0000AA' }).document).toBe('#0000aa');
    expect(parseModeColours({ style: 'rainbow' }).style).toBe('accent');
  });
  it('reads the old Canvas blue, saved before the teal, as the teal', () => {
    // every settings file saved before 2026-10-30 holds the blue, so the desktop app stayed blue
    const old = { style: 'accent', drawing: '#2f6fdf', slides: '#c8572a', sheet: '#1e8a50', document: '#2647a8', design: '#7b3fbf' };
    expect(parseModeColours(old)).toEqual(DEFAULT_MODE_COLOURS);
    expect(parseModeColours({ ...old, drawing: '#2F6FDF' }).drawing).toBe('#0e7c93');
    expect(parseSettings(JSON.stringify({ modeColours: old })).modeColours.drawing).toBe('#0e7c93');
    // (only the canvases' colour changed: the others, and a colour of the user's own, stay as saved)
    expect(parseModeColours({ ...old, drawing: '#3366cc', document: '#2f6fdf' })).toMatchObject({ drawing: '#3366cc', document: '#2f6fdf' });
  });
  it('reads the old SI crimson, saved before the plum, as the plum', () => {
    // every settings file saved before 2026-12-01 holds the crimson, though nobody chose it
    expect(parseModeColours({ ...DEFAULT_MODE_COLOURS, si: '#B4234F' }).si).toBe('#8a2c6f');
    expect(parseSettings(JSON.stringify({ modeColours: { si: '#b4234f' } })).modeColours.si).toBe('#8a2c6f');
    // (a colour of the person's own stays)
    expect(parseModeColours({ si: '#aa3366' }).si).toBe('#aa3366');
  });
  it('keeps them in the settings file', () => {
    expect(parseSettings(null).modeColours).toEqual(DEFAULT_MODE_COLOURS);
    const s = { ...DEFAULT_SETTINGS, modeColours: { style: 'window' as const, drawing: '#123456', slides: '#abcdef', sheet: '#0a7a3a', document: '#203080', design: '#552288', si: '#8a1c3c' } };
    expect(parseSettings(settingsText(s)).modeColours).toEqual(s.modeColours);
  });
});

describe('words on the accent colour (a Done button)', () => {
  const DARK_PANEL = '#252a32';
  it('read at WCAG AA (4.5:1) in every mode, in both themes', () => {
    for (const mode of ['drawing', 'slides', 'sheet', 'document', 'design'] as const) {
      const p = modePalette(DEFAULT_MODE_COLOURS[mode]);
      expect(contrast(p.onAccent, p.accent), `${mode} light`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.onAccentDark, p.accentDark), `${mode} dark`).toBeGreaterThanOrEqual(4.5);
      // the dark theme's accent still stands out on its panels
      expect(contrast(p.accentDark, DARK_PANEL)).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('the dark theme\'s bright green takes dark ink, not white', () => {
    const p = modePalette(DEFAULT_MODE_COLOURS.sheet);
    expect(p.onAccentDark).not.toBe('#ffffff');
  });
  it('any colour picked gets readable words', () => {
    for (const c of ['#ffff00', '#00ffff', '#ff00ff', '#808080', '#123456', '#ffa500', '#7fff00']) {
      const p = modePalette(c);
      expect(contrast(p.onAccent, p.accent), c).toBeGreaterThanOrEqual(4.5);
      expect(contrast(p.onAccentDark, p.accentDark), c).toBeGreaterThanOrEqual(4.5);
    }
  });
});
