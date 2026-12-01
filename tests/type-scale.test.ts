// The type scale (docs/ui-style.md S44): text in app.css is 11, 12, 13, 15 or 18 px (the --fs-*
// tokens, checked too), or a fraction of the text around it (em and %, which this leaves alone). A
// size in px, pt or rem off the scale is allowed only for what is not ordinary text in a window:
// symbols, previews, figures sized to read from across a room, and text inside drawings, listed
// below with why. A new rule with another size fails here. (app.css only: sizes set from code are
// drawings or the person's own text.)
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SCALE = [11, 12, 13, 15, 18];

/**
 * Rules allowed a size off the scale, by selector: the sizes allowed (so a later change to one is
 * caught too), then why. Never add a window's ordinary text here.
 */
const EXEMPT: Record<string, string> = {
  // symbols: their size is how big the mark looks, not a size of type
  '.tb-tab-fold': '9 px: fold arrow',
  '.has-info > .info-icon': '7 px: the "i" of an info button (70% of its first 10 px, the maintainer 2026-12-01)',
  '.sb-zoom button': '14 px: the status bar zoom − and +',
  'details.style-group > summary::before': '10 px: fold arrow',
  '.ribbon button.rb-paste-more': '10 px: drop-down arrow',
  '.rb-icon': '21 px: ribbon icon',
  '.ribbon button.rb-drop': '9 px: drop-down arrow',
  '.ribbon button.rb-launch': '10 px: group launcher arrow',
  '.canvas-ribbon button .cr-drop, .ribbon button .cr-drop': '9 px: drop-down arrow',
  '.canvas-ribbon .cr-fly .cr-caret': '9 px: drop-down arrow',
  '.canvas-ribbon .rb-group.rb-compact .cr-fly > button.cr-major::after': '8 px: drop-down arrow',
  '.tw-close': '16 px: close ×',
  '.palette-x': '10 px: close ×',
  '.rb-group.rb-compact button.rb-big .rb-icon': '21 px: ribbon icon',
  '.ribbon select.rb-mini.rb-drop': '9 px: drop-down arrow',
  '.rb-eraser': '9 px: the eraser mark on Clear All Formatting',
  '.sym-big': '28 px: the symbol picker\'s large preview of a symbol',
  'html.touch-ui #side-fold': '22 px: fold arrow, larger for touch',
  '.rb-fly-menu .rb-icon': '16 px: ribbon icon',
  '.ribbon .rb-split > .rb-fly-btn': '10 px: drop-down arrow',
  '.ribbon button.rb-iconsel .rb-caret': '9 px: drop-down arrow',
  '.rb-group.rb-small button.rb-big .rb-icon': '14 px: ribbon icon',
  "html[data-density='standard'] .ribbon .rb-group:not(.rb-small) .rb-icon": '24 px: ribbon icon',
  "html[data-density='large'] .ribbon .rb-group:not(.rb-small) .rb-icon": '29 px: ribbon icon',
  '.smart-pane .sp-fold, .smart-pane .sp-unfold': '16 px: fold arrow',
  '.smart-pane .sp-grip': '10 px: drag grip',
  '.smart-pane .sp-x': '14 px: close ×',
  '.rbs-side button': '8 px: scroll arrows ▲ ▼',
  '.rbs-side .rbs-all': '10 px: the + that saves a favorite',
  '.ai-bar .ai-x': '16 px: close ×',
  '.smart-format-pop .sfp-x': '14 px: close ×',
  '.si-mini': '10 px: move and remove arrows ▲ ▼ ✕',
  '.si-x': '10 px: remove ×',
  '#side-content > section.ss-stacked > h2 > .ss-title::before': '10 px: fold arrow',
  '.info-icon': '7 px: the "i" of an info button (70% of its first 10 px, the maintainer 2026-12-01)',
  // previews, and figures read from a distance: they show a size that is not the window's own
  '.shape-style-pop .sst-swatch': '10 px: shape style swatch, a preview of the style',
  '.pv-timer': '26 px: Presenter View\'s timer, sized to read from a distance',
  '.rehearse-countdown': '160 px: Rehearse Timings countdown, sized to read from a distance',
  '.rb-style span.s-title': '16 px: Styles gallery preview of Title',
  '.rb-style span.s-h1': '14 px: Styles gallery preview of Heading 1',
  '.rb-style span.s-h2': '12.5 px: Styles gallery preview of Heading 2',
  '.gal-aa': '22 px: gallery preview "Aa" of a font',
  '.hf-preview': '8 px: header and footer preview on a page in miniature',
  '.ft-page': '6 px: page in miniature',
  '.ft-title': '8 px: page in miniature',
  '.ft-sheet span': '7 px: sheet in miniature',
  '.si-page-example': '9 px: page in miniature',
  '.sp-table': '14.67 px: a sheet\'s print preview, at the printed size',
  '.pt-close': '20.8 px: close ×',
  '.pt-cell small': '8 px: atomic number in the corner of a 32 px cell, as printed tables have it: at 11 px it runs into the symbol',
  'body .toolbox .tool .tool-word': '10 px: initials standing in for a command\'s icon, sized with the toolbox',
  '.tb-body.tb-hl': '9 px: scales with the toolbox size the person sets',
  '.dash-kpi': '34 px: a dashboard\'s headline number, sized as a figure',
  // drawings: text inside a picture, sized with the picture
  '.arrange-tile svg text': '9 px: arrange tile picture',
  '.gal-svg .gal-cap': '7 px: gallery picture',
  '.gal-svg .gal-num': '7 px: gallery picture',
  '.gal-svg .gal-wm': '6 px: gallery picture',
  '.gal-svg .gal-ab': '7 px: gallery picture',
  '.iso-svg text': '9 px: isotope pattern picture',
  '.nmr-spec .sp-lab': '10 px: spectrum picture',
  '.nmr-spec .sp-tick': '9.5 px: spectrum picture',
  '.nmr-spec .sp-mark': '10 px: spectrum picture',
};

/** A selector written one way: one space between parts, none around > + ~ and commas. */
const tidy = (sel: string): string => sel.trim().replace(/\s+/g, ' ').replace(/\s*([>+~,])\s*/g, '$1');

/**
 * Every rule's selector with each font size it sets in an absolute unit, in px (pt and rem turned
 * into px; em and % follow the text around them, so they are left out). In `font`, the lengths
 * before "/line-height"; in `font-size`, every length, calc(), max() and min() included.
 */
function sizes(css: string): { sel: string; px: number }[] {
  const out: { sel: string; px: number }[] = [];
  let rest = css.replace(/\/\*[\s\S]*?\*\//g, '');
  // innermost blocks first, taken out one level at a time, so nested rules and @media both count
  for (let guard = 0; /[{}]/.test(rest) && guard < 50; guard++) {
    rest = rest.replace(/([^{};]*)\{([^{}]*)\}/g, (_m, sel: string, body: string) => {
      for (const d of body.matchAll(/(?:^|;)\s*(font(?:-size)?)\s*:\s*([^;]*)/gi)) {
        // (a var()'s fallback is not used while the token is there; in font, the size is before any /line-height)
        let v = d[2];
        for (let i = 0; i < 5; i++) v = v.replace(/var\([^()]*\)/gi, 'var');
        if (d[1].toLowerCase() === 'font') v = v.split('/')[0];
        const lengths = [...v.matchAll(/(?<![\w.-])(\d*\.?\d+(?:e[+-]?\d+)?)(px|pt|rem)(?![\w-])/gi)];
        for (const l of lengths) {
          const n = Number(l[1]), unit = l[2].toLowerCase();
          out.push({ sel: tidy(sel), px: Math.round((unit === 'pt' ? (n * 4) / 3 : unit === 'rem' ? n * 16 : n) * 100) / 100 });
        }
      }
      return '';
    });
  }
  return out;
}

/** The --fs-* tokens' sizes, in px. */
function tokens(css: string): number[] {
  return [...css.matchAll(/--fs-[a-z]+\s*:\s*(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1]));
}

describe('type scale (S44)', () => {
  const css = readFileSync(resolve('src/app.css'), 'utf8');
  const all = sizes(css);

  const exempt = new Map(Object.entries(EXEMPT).map(([k, v]) => [tidy(k), v]));
  /** The sizes an exemption allows, from the start of its reason ("9 and 10 px: ..."). */
  const allowed = (why: string): number[] => (/^([\d.]+(?: and [\d.]+)*) px: /.exec(why)?.[1] ?? '').split(' and ').filter(Boolean).map(Number);

  it('has the five sizes of the scale as its tokens', () => {
    expect(tokens(css)).toEqual(SCALE);
  });

  it('sets text only on the scale, or in em, outside the listed symbols, previews and drawings', () => {
    const off = all.filter((r) => !SCALE.includes(r.px) && !allowed(exempt.get(r.sel) ?? '').includes(r.px)).map((r) => `${r.sel}: ${r.px}px`);
    expect(off).toEqual([]);
  });

  it('lists only rules that are still there and still off the scale, each with the sizes it has', () => {
    const off = all.filter((r) => !SCALE.includes(r.px));
    const stale = [...exempt].filter(([sel, why]) => {
      const has = [...new Set(off.filter((r) => r.sel === sel).map((r) => r.px))].sort((a, b) => a - b);
      return has.join() !== allowed(why).sort((a, b) => a - b).join() || !has.length;
    }).map(([sel]) => sel);
    expect(stale).toEqual([]);
  });

  it('finds sizes in font and font-size in any absolute unit, and not in other properties', () => {
    expect(sizes('.a { font: 600 10px/14px x; } .b { font-size: 9.5px; } .c { line-height: 10px; letter-spacing: 1px; } @media (x) { .d { font-size: 14px; } }'))
      .toEqual([{ sel: '.a', px: 10 }, { sel: '.b', px: 9.5 }, { sel: '.d', px: 14 }]);
    expect(sizes('.e { font-size: calc(10px * var(--k)); } .f { font-size: 0.5rem; } .g { font: 9pt x; } .h { FONT-SIZE: 9PX; } .i { font-size: var(--fs-xs); } .j { font-size: 0.75em; }'))
      .toEqual([{ sel: '.e', px: 10 }, { sel: '.f', px: 8 }, { sel: '.g', px: 12 }, { sel: '.h', px: 9 }]);
    // a nested rule, and a selector written with other spacing, are still found
    expect(sizes('.a { color: red; .b { font-size: 9px; } font-size: 10px; } .c>.d { font-size: 9px; }'))
      .toEqual(expect.arrayContaining([{ sel: '.b', px: 9 }, { sel: '.a', px: 10 }, { sel: '.c>.d', px: 9 }]));
    // a token's fallback, and the line height in font, are not sizes
    expect(sizes('.k { font: 600 var(--fs-xs)/14px x; } .l { font-size: var(--fs-md, 14px); } .m { font-size: max(9px, calc(11px * var(--s))); }'))
      .toEqual([{ sel: '.m', px: 9 }, { sel: '.m', px: 11 }]);
    expect(tokens(':root { --fs-xs: 9px; --fs-sm: 12px; }')).toEqual([9, 12]);
  });
});
