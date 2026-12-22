// @vitest-environment jsdom
//
// A floating pane's width is set on the pane (.float-box), never on its body (.fb-body). A body
// wider than its pane runs past the pane's frame with its scroll bar outside it, as Insert ▸ All
// Charts did (a 372 px body in the ordinary 300 px pane); a narrower one leaves an empty strip and
// puts the scroll bar inside the pane, as the Selection Pane did.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ChartGallery } from '../src/ui/chart-gallery';
vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { Workbook } from '../src/sheet/workbook';
import { stubBrowser } from './review-batch12-harness';

const css = readFileSync(join(__dirname, '../src/app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
/** Every plain rule: its selector and what it sets (rules inside @media too). */
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1].trim(), body: m[2] }));

describe('floating panes keep their contents inside their frame', () => {
  it('no style rule gives a pane\'s body a width of its own', () => {
    const bodies = rules.filter((r) => r.selector.split(',').some((s) => /\.fb-body[^\s>+~]*$/.test(s.trim())));
    expect(bodies.length).toBeGreaterThan(3);
    expect(bodies.filter((r) => /(?:^|[;\s])(?:(?:(?:min|max)-)?(?:width|inline-size)|flex-basis)\s*:(?!\s*0(?:px)?\s*(?:;|$))/.test(r.body)).map((r) => r.selector)).toEqual([]);
  });

  it('the Selection Pane is itself as wide as its list, with no empty strip beside it', () => {
    const w = rules.filter((r) => r.selector === '.float-box.doc-sel-pane').map((r) => /(?:^|[;\s])width:\s*(\d+)px/.exec(r.body)?.[1]);
    expect(w).toHaveLength(1);
    expect(Number(w[0])).toBeLessThan(300);
  });

  it('the Charts pane is itself wide enough for two columns of charts', () => {
    const w = rules.filter((r) => r.selector === '.float-box.chart-gallery').map((r) => /(?:^|[;\s])width:\s*(\d+)px/.exec(r.body)?.[1]);
    expect(w).toHaveLength(1);
    expect(Number(w[0])).toBeGreaterThan(300);
  });
});

describe('Insert ▸ All Charts says when it draws example numbers in the "i" by its title', () => {
  beforeEach(() => { stubBrowser(); });
  // (closed first: an open pane goes on drawing its charts, one at a time, after the test)
  afterEach(() => { document.querySelector<HTMLElement>('.chart-gallery .fb-close')?.click(); document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  const gallery = (fill: boolean) => {
    const wb = new Workbook(['Sheet1']);
    if (fill) for (let r = 0; r < 3; r++) { wb.sheet.setInput(r, 0, String(r + 1)); wb.sheet.setInput(r, 1, String(r * 2)); }
    const range = { r1: 0, c1: 0, r2: 2, c2: 1 };
    const view = { sheet: wb.sheet, wb, sel: { range, active: { r: 0, c: 0 } } };
    new ChartGallery(() => view as never, () => {}).toggle();
    const el = document.querySelector<HTMLElement>('.chart-gallery')!;
    return { el, tip: () => el.querySelector<HTMLElement>('.fb-title .info-icon')!.dataset.tip! };
  };

  it('with nothing to chart: the tip says so, and no line of the pane does', () => {
    const { el, tip } = gallery(false);
    expect(tip()).toMatch(/^These charts use example numbers/);
    expect(el.querySelector('.fb-body')!.textContent).not.toMatch(/example numbers/i);
    expect(el.querySelector('.fb-body')!.children).toHaveLength(1);
  });

  it('with numbers selected: the tip does not say the charts are examples', () => {
    expect(gallery(true).tip()).toMatch(/^These charts are drawn from the cells selected/);
  });
});

describe('the Selection Pane\'s help is in the "i" by its title', () => {
  it('its empty list says only that there are no floating figures', () => {
    const src = readFileSync(join(__dirname, '../src/ui/doc-arrange-ui.ts'), 'utf8');
    expect(src).toContain("none.textContent = 'No floating figures.'");
    expect(src).toMatch(/addInfo\(this\.pane\.el\.querySelector\('\.fb-title'\), '[^']*Wrap Text/);
  });
});
