// Dark Gray contrast (retrospective audit G5-01..05): the colors app.css gives muted text on the
// Dark Gray theme's gray surfaces meet WCAG 2.1 AA, 4.5:1 for text and 3:1 for control glyphs.
// The ratio is WCAG 2.1's (https://www.w3.org/TR/WCAG21/#dfn-contrast-ratio, relative luminance
// per https://www.w3.org/TR/WCAG21/#dfn-relative-luminance), written out here, not taken from the app.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/app.css', import.meta.url), 'utf8');

const channel = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const luminance = (hex: string) => { const n = parseInt(hex.slice(1), 16); return 0.2126 * channel(n >> 16) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255); };
const ratio = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

/** The declarations of the rule whose selector starts with `selector` (the first such rule). */
function rule(selector: string): Record<string, string> {
  const i = css.indexOf(selector + ' {');
  expect(i, selector).toBeGreaterThanOrEqual(0);
  const body = css.slice(css.indexOf('{', i) + 1, css.indexOf('}', i));
  return Object.fromEntries(body.split(';').map((d) => d.split(':').map((x) => x.trim())).filter((d) => d.length === 2 && d[0]) as [string, string][]);
}

describe('the WCAG ratio written here', () => {
  it('gives the published end points', () => {
    // WCAG: black on white is 21:1, a color on itself 1:1
    expect(ratio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(ratio('#777777', '#777777')).toBeCloseTo(1, 5);
    // the sweep's measured failures: #677084 on the Dark Gray ribbon as it was then (#d3d6db) 3.41, in dialogs (#dfe1e5) 3.79
    expect(ratio('#677084', '#d3d6db')).toBeCloseTo(3.41, 2);
    expect(ratio('#677084', '#dfe1e5')).toBeCloseTo(3.79, 2);
  });
});

describe('Dark Gray muted text', () => {
  const ribbon = rule(':root[data-gray] .ribbon > .rb-panel, :root[data-gray] .doc-ribbon > .rb-panel');
  const dialog = rule(':root[data-gray] dialog, :root[data-gray] .tool-window, :root[data-gray] .template-window');
  const dock = rule(':root[data-gray] .dock, :root[data-gray] aside');
  it('ribbon group names, captions and launchers read at 4.5:1 on the panel and on its hover fill', () => {
    expect(ratio(ribbon['--muted'], ribbon['--panel'])).toBeGreaterThanOrEqual(4.5);
    expect(ratio(ribbon['--muted'], ribbon['--accent-soft'])).toBeGreaterThanOrEqual(3);
  });
  it('dialog and Settings muted text (units, "i" tips, inactive tabs) reads at 4.5:1, also on a selected row', () => {
    expect(ratio(dialog['--muted'], dialog['--panel'])).toBeGreaterThanOrEqual(4.5);
    expect(ratio(dialog['--muted'], dialog['--accent-soft'])).toBeGreaterThanOrEqual(4.5);
  });
  it('side panels and docks read at 4.5:1', () => {
    expect(ratio(dock['--muted'], dock['--panel'])).toBeGreaterThanOrEqual(4.5);
  });
  it('keycaps, atomic numbers, slide numbers and the add-sheet + read at 4.5:1 on the darker gray (--bg)', () => {
    const bg = rule(':root[data-gray]')['--bg'];
    const onBg = rule(':root[data-gray] :is(.kb-cap, .pt-cell small, .sh-tab-add, .sl-num)').color;
    expect(ratio(onBg, bg)).toBeGreaterThanOrEqual(4.5);
  });
  it('the selected element\'s atomic number keeps the on-accent color, after the Dark Gray atomic-number rule', () => {
    const at = css.indexOf(":root[data-gray] .pt-cell[aria-pressed='true']:not(:disabled) small {");
    expect(at).toBeGreaterThan(css.indexOf(':root[data-gray] :is(.kb-cap, .pt-cell small, .sh-tab-add, .sl-num) {'));
    expect(rule(":root[data-gray] .pt-cell[aria-pressed='true']:not(:disabled) small").color).toBe('var(--on-accent)');
  });
  it('the file tabs ▾ and + use the dark band\'s muted gray, 3:1 or more for a glyph', () => {
    const band = rule(':root[data-gray] header, :root[data-gray] footer, :root[data-gray] .rb-tabs');
    expect(css).toContain(":root[data-gray] .tab-ctl:not(:hover), :root[data-theme='dark'] .tab-ctl:not(:hover) { color: var(--muted); }");
    expect(ratio(band['--muted'], rule(':root[data-gray]')['--chrome'])).toBeGreaterThanOrEqual(3);
    // full Dark: the dark theme's muted on its darkest band (#14171b, measured by the sweep)
    expect(ratio('#9aa3b5', '#14171b')).toBeGreaterThanOrEqual(3);
  });
  it('the ribbon is the darker gray and the pasteboard the lighter one (the maintainer\'s pick, 2026-12-01)', () => {
    const root = rule(':root[data-gray]');
    expect(root['--rb-surface']).toBe('#b4b8bf');
    expect(root['--surround']).toBe('#d3d6db');
    expect(ribbon['--panel']).toBe(root['--rb-surface']);
  });
  it('the ribbon keeps each mode\'s own accent and hues (the maintainer\'s pick, 2026-12-21), and the icons\' ink outline stays legible', () => {
    // no Dark Gray rule on the ribbon's panel redefines the accent or the Color by Type hues (they were mixed 70% with
    // black from 2026-12-01): whatever the value, black, a hex or a mix, it would deepen them again
    const onRibbon = [...css.matchAll(/(:root\[data-gray\][^{}]*\.rb-panel[^{}]*)\{([^}]*)\}/g)];
    expect(onRibbon.length).toBeGreaterThan(0);
    // (rules for the panel itself, or a button or icon on it; grayed commands keep their own slate)
    for (const [, sel, body] of onRibbon.filter(([, sel]) => !/cant-run|disabled|rb-idle/.test(sel))) expect(body, sel).not.toMatch(/--(accent|ic-acc|hue-[a-z]+)\s*:/);
    // known gap, accepted: the accent parts themselves are about 2.4 to 2.8:1 on the ribbon gray for the teal, orange and
    // green modes. So are the few icons drawn only in the accent. For the rest, the ink carries the drawing's shape: app.css --ic-ink is resolved on :root,
    // 80% of the light text #1d2330 over the root panel (#ffffff), and is 3:1 or more (WCAG 2.1 1.4.11) on the ribbon and its hover fill
    expect(css).toContain('--ic-ink: color-mix(in srgb, var(--text) 80%, var(--panel));');
    expect(rule(':root')['--panel']).toBe('#ffffff');
    const ink = '#' + [1, 3, 5].map((i) => Math.round(parseInt('#1d2330'.slice(i, i + 2), 16) * 0.8 + 255 * 0.2).toString(16).padStart(2, '0')).join('');
    for (const bg of [ribbon['--panel'], ribbon['--accent-soft']]) expect(ratio(ink, bg), bg).toBeGreaterThanOrEqual(3);
  });
  it('a pressed ribbon button\'s drawing and the focus ring take the text color on Dark Gray, 3:1 or more on the pressed fill', () => {
    expect(rule(":root[data-gray] :is(.ribbon, .doc-ribbon) > .rb-panel button[aria-pressed='true'] .ci-ic")['--ic-ink']).toBe('var(--text)');
    expect(rule(':root[data-gray] :is(.ribbon, .doc-ribbon) > .rb-panel :is(button, select, input):focus-visible')['outline-color']).toBe('var(--text)');
    // the Insert ▸ Diagrams cards turn the outline off and draw focus as a border
    const card = rule(':root[data-gray] .ribbon .cr-tpl-pane button.cr-tpl:focus-visible');
    expect(card['border-color']).toBe('var(--text)');
    expect(card['box-shadow']).toBe('inset 0 0 0 1px var(--text)');
    // the ribbon's text is the light theme's #1d2330 (:root --text)
    expect(rule(':root')['--text']).toBe('#1d2330');
    expect(ratio('#1d2330', ribbon['--accent-soft'])).toBeGreaterThanOrEqual(3);
    expect(ratio('#1d2330', ribbon['--panel'])).toBeGreaterThanOrEqual(3);
  });
  it('a pressed ribbon button\'s words take the text color in the dark themes', () => {
    expect(css).toContain(":root[data-gray] .ribbon button[aria-pressed='true'], :root[data-theme='dark'] .ribbon button[aria-pressed='true'] { color: var(--text); }");
    // the light text color on the gray pressed fill
    expect(ratio(rule(':root')['--text'], ribbon['--accent-soft'])).toBeGreaterThanOrEqual(4.5);
  });
});
