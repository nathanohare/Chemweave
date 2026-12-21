// Windows High Contrast (forced-colors) drops shadows and gives borders and backgrounds one color,
// so keyboard focus must keep an outline, if only a transparent one: scripts/focus-outline-check.mjs.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NO_OUTLINE_NEEDED, checkApp, focusProblems, inlineProblems } from '../scripts/focus-outline-check.mjs';
import { rulesOf } from '../scripts/css-order-check.mjs';

describe('keyboard focus in high contrast', () => {
  it('no focus style of the app takes the outline away', () => {
    expect(checkApp()).toEqual([]);
  });
  it('every place listed as needing no outline is still in the style sheet', () => {
    const used = new Set(rulesOf(readFileSync(join(__dirname, '..', 'src/app.css'), 'utf8')).flatMap((r) => r.selectors));
    expect(Object.keys(NO_OUTLINE_NEEDED).filter((s) => !used.has(s))).toEqual([]);
  });
});

describe('the check', () => {
  it('finds a focus rule drawn only with a border, shadow or background', () => {
    expect(focusProblems('.card:hover, .card:focus-visible { border-color: red; outline: none; }', 'a.css')).toEqual([expect.stringContaining('a.css:1: .card:focus-visible takes')]);
    expect(focusProblems('.card:focus { outline: 0; }')).toHaveLength(1);
    expect(focusProblems('.box:focus-within { outline-style: none !important; }')).toHaveLength(1);
    expect(focusProblems('@media (min-width: 1px) { .card:focus { outline-width: 0px; } }')).toHaveLength(1);
  });
  it('finds an outline taken away where no focus rule gives it back', () => {
    expect(focusProblems('.row { outline: none; }\n.row:focus-visible { box-shadow: 0 0 0 1px red; }', 'a.css')).toEqual([expect.stringContaining('a.css:1: .row has no outline')]);
  });
  it('passes an outline given back, on the thing or inside it, transparent or not, and one kept for the keyboard', () => {
    expect(focusProblems('.row { outline: none; }\n.row:focus-visible { outline: 2px solid transparent; }')).toEqual([]);
    expect(focusProblems('.list { outline: none; }\n.list:focus-visible .on { outline: 2px solid red; }')).toEqual([]);
    expect(focusProblems('.view:focus:not(:focus-visible) { outline: none; }')).toEqual([]);
    expect(focusProblems('.row { outline: none; }', 'a.css', { '.row': 'the caret' })).toEqual([]);
  });
  it('finds an outline taken away in an element\'s own style', () => {
    expect(inlineProblems("svgEl('g', { style: 'cursor:ew-resize;outline:none' })", 'a.ts')).toHaveLength(1);
    expect(inlineProblems("el.style.outline = 'none';", 'a.ts')).toHaveLength(1);
    expect(inlineProblems("const look = { outline: none ? '#666' : c };", 'a.ts')).toEqual([]);
  });
});
