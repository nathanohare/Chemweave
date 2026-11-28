// The type scale (docs/ui-style.md S44): text in app.css is 11, 12, 13, 15 or 18 px (the --fs-*
// tokens), or a fraction of the text around it (em, %). A size off the scale is allowed only for
// what is not text to read, listed below with why. A new rule with another size fails here.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SCALE = [11, 12, 13, 15, 18];

/** Rules allowed a size off the scale, by selector, and why. Never add text people read here. */
const EXEMPT: Record<string, string> = {
  // symbols: their size is how big the mark looks, not a size of type
  '.tb-tab-fold': 'fold arrow',
  '.has-info > .info-icon': 'the "i" of an info button',
  '.sb-zoom button': 'the status bar zoom − and +',
  'details.style-group > summary::before': 'fold arrow',
  '.ribbon button.rb-paste-more': 'drop-down arrow',
  '.rb-icon': 'ribbon icon',
  '.ribbon button.rb-drop': 'drop-down arrow',
  '.ribbon button.rb-launch': 'group launcher arrow',
  '.canvas-ribbon button .cr-drop, .ribbon button .cr-drop': 'drop-down arrow',
  '.canvas-ribbon .cr-fly .cr-caret': 'drop-down arrow',
  '.canvas-ribbon .rb-group.rb-compact .cr-fly > button.cr-major::after': 'drop-down arrow',
  '.tw-close': 'close ×',
  '.palette-x': 'close ×',
  '.rb-group.rb-compact button.rb-big .rb-icon': 'ribbon icon',
  '.ribbon select.rb-mini.rb-drop': 'drop-down arrow',
  '.rb-eraser': 'the eraser mark on Clear All Formatting',
  '.sym-big': 'the symbol picker\'s large preview of a symbol',
  'html.touch-ui #side-fold': 'fold arrow, larger for touch',
  '.rb-fly-menu .rb-icon': 'ribbon icon',
  '.ribbon .rb-split > .rb-fly-btn': 'drop-down arrow',
  '.ribbon button.rb-iconsel .rb-caret': 'drop-down arrow',
  '.rb-group.rb-small button.rb-big .rb-icon': 'ribbon icon',
  "html[data-density='standard'] .ribbon .rb-group:not(.rb-small) .rb-icon": 'ribbon icon',
  "html[data-density='large'] .ribbon .rb-group:not(.rb-small) .rb-icon": 'ribbon icon',
  '.smart-pane .sp-fold, .smart-pane .sp-unfold': 'fold arrow',
  '.smart-pane .sp-grip': 'drag grip',
  '.smart-pane .sp-x': 'close ×',
  '.rbs-side button': 'scroll arrows ▲ ▼',
  '.rbs-side .rbs-all': 'the + that saves a favorite',
  '.ai-bar .ai-x': 'close ×',
  '.smart-format-pop .sfp-x': 'close ×',
  '.si-mini': 'move and remove arrows ▲ ▼ ✕',
  '.si-x': 'remove ×',
  '#side-content > section.ss-stacked > h2 > .ss-title::before': 'fold arrow',
  '.info-icon': 'the "i" of an info button',
  '#msi-section .info-i': 'the "i" of an info button',
  '.tab-icon': 'a file tab\'s icon',
  '.pad-row button': 'touch keypad keys, sized for a finger',
  // previews, and figures read from a distance: they show a size that is not the window's own
  '.shape-style-pop .sst-swatch': 'shape style swatch, a preview of the style',
  '.pv-timer': 'Presenter View\'s timer, sized to read from a distance',
  '.rehearse-countdown': 'Rehearse Timings countdown, sized to read from a distance',
  '.rb-style span.s-title': 'Styles gallery preview of Title',
  '.rb-style span.s-h1': 'Styles gallery preview of Heading 1',
  '.rb-style span.s-h2': 'Styles gallery preview of Heading 2',
  '.gal-aa': 'gallery preview "Aa" of a font',
  '.hf-preview': 'header and footer preview on a page in miniature',
  '.ft-page': 'page in miniature',
  '.ft-title': 'page in miniature',
  '.ft-sheet span': 'sheet in miniature',
  '.si-page-example': 'page in miniature',
  '.dash-kpi': 'a dashboard\'s headline number, sized as a figure',
  // drawings: text inside a picture, sized with the picture
  '.arrange-tile svg text': 'arrange tile picture',
  '.gal-svg .gal-cap': 'gallery picture',
  '.gal-svg .gal-num': 'gallery picture',
  '.gal-svg .gal-wm': 'gallery picture',
  '.gal-svg .gal-ab': 'gallery picture',
  '.iso-svg text': 'isotope pattern picture',
  '.nmr-spec .sp-lab': 'spectrum picture',
  '.nmr-spec .sp-tick': 'spectrum picture',
  '.nmr-spec .sp-mark': 'spectrum picture',
};

/** Every rule's selector with each px font size it sets. */
function sizes(css: string): { sel: string; px: number }[] {
  const out: { sel: string; px: number }[] = [];
  const flat = css.replace(/\/\*[\s\S]*?\*\//g, '');
  // innermost rules: a selector and a block with no braces inside (@media blocks hold rules)
  for (const m of flat.matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
    const sel = m[1].trim().replace(/\s+/g, ' ');
    for (const d of m[2].matchAll(/(?:^|;)\s*font(?:-size)?\s*:\s*([^;]*)/g)) {
      const px = /(?:^|\s)(\d+(?:\.\d+)?)px(?:\/|\s|$)/.exec(d[1].trim());
      if (px) out.push({ sel, px: Number(px[1]) });
    }
  }
  return out;
}

describe('type scale (S44)', () => {
  const css = readFileSync(resolve('src/app.css'), 'utf8');
  const all = sizes(css);

  it('sets text only on the scale, or em, outside the listed symbols, previews and drawings', () => {
    const off = all.filter((r) => !SCALE.includes(r.px) && !(r.sel in EXEMPT)).map((r) => `${r.sel}: ${r.px}px`);
    expect(off).toEqual([]);
  });

  it('lists only rules that are still there and still off the scale', () => {
    const offSel = new Set(all.filter((r) => !SCALE.includes(r.px)).map((r) => r.sel));
    expect(Object.keys(EXEMPT).filter((s) => !offSel.has(s))).toEqual([]);
  });

  it('finds sizes in font and font-size, and not in other properties', () => {
    expect(sizes('.a { font: 600 10px/1 x; } .b { font-size: 9.5px; } .c { line-height: 10px; letter-spacing: 1px; } @media (x) { .d { font-size: 14px; } }'))
      .toEqual([{ sel: '.a', px: 10 }, { sel: '.b', px: 9.5 }, { sel: '.d', px: 14 }]);
  });
});
