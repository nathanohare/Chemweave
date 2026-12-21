// @vitest-environment jsdom
//
// The Smart Scheme pane, the R-Group Table, the Canvas scroll bars, the Style pane and typed captions:
// one test for each fix of this batch. jsdom focuses hidden elements, which no browser does, so
// focus() is made to refuse them here.

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc, type Arrow } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { arrangeSmart, insertSlot, makeSmart, readSmart, setSlotRuns, setStepReagentArrows, setStepRuns, slotName, type SmartLayout, type StepPart, type TextPart } from '../src/chem/smart-scheme';
import { SmartPane, type SmartPaneHooks } from '../src/ui/smart-pane';
import { rGroupGrid } from '../src/ui/rgroup-grid';
import { Scrollbars, type ScrollView } from '../src/ui/scrollbars';
import { StylePanel } from '../src/ui/style-panel';
import { CaptionEditor, type CaptionResult, type EditorHost } from '../src/ui/caption-editor';
import type { Selection } from '../src/editor/arrange';

const sel = (): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });
const tick = () => new Promise((r) => setTimeout(r, 5));

const realFocus = HTMLElement.prototype.focus;
beforeAll(() => {
  HTMLElement.prototype.focus = function (this: HTMLElement, o?: FocusOptions) { if (this.isConnected && !this.closest('[hidden]')) realFocus.call(this, o); };
  // (jsdom has no isContentEditable)
  if (document.createElement('div').isContentEditable === undefined) {
    Object.defineProperty(HTMLElement.prototype, 'isContentEditable', { configurable: true, get(this: HTMLElement) { return this.contentEditable === 'true'; } });
  }
});
afterAll(() => { HTMLElement.prototype.focus = realFocus; });

/** A scheme with its pane, wired as the app wires it. `locked`: Lock Structures refuses everything but typing. */
function scheme(names: string[], layout: SmartLayout = 'line') {
  document.body.replaceChildren();
  const doc = new Doc();
  const m = plainMeasure(doc);
  const s = sel();
  let id = 0;
  doc.edit('make', () => {
    const caps = names.map((t, i) => doc.addCaption({ x: 100 + i * 150, y: 100, runs: [{ text: t }], justify: 'center' }));
    for (const c of caps) s.captions.add(c.id);
    const n = layout === 'cycle' ? caps.length : caps.length - 1;
    for (let i = 0; i < n; i++) s.arrows.add(doc.addArrow({
      headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5,
      tail: { x: 135 + i * 150, y: 100 }, head: { x: 215 + i * 150, y: 100 }, step: { reactants: ['c' + caps[i].id], products: ['c' + caps[(i + 1) % caps.length].id], above: [], below: [], manual: true },
    }).id);
    id = makeSmart(doc, m, s)!;
    arrangeSmart(doc, m, id, { layout });
  });
  let pane!: SmartPane;
  let picked: { slot?: number; step?: number } | undefined;
  let locked = false;
  const noop = () => {};
  // (as the editor's smartEdit does: the drawing's change, then the pane told in the same event)
  const edit = (f: () => unknown, typing = false) => { if (locked && !typing) return; doc.edit('edit', f); pane.refresh(); };
  const hooks = {
    doc: () => doc, measure: () => m, selected: () => id,
    screenRect: (r: unknown) => r, area: () => ({ x1: 0, y1: 0, x2: 1000, y2: 800 }), work: () => new DOMRect(0, 0, 1000, 800),
    slotRuns: (f: number, k: number, parts: TextPart[]) => edit(() => setSlotRuns(doc, m, f, k, parts), true),
    stepRuns: (f: number, k: number, part: StepPart, parts: TextPart[]) => edit(() => setStepRuns(doc, m, f, k, part, parts), true),
    add: (f: number, after: number, link?: number) => { let cap: number | null = null; edit(() => { cap = insertSlot(doc, m, f, after, 'new species', link); }); if (cap !== null) pane.focusCaption(f, cap); },
    arrange: (f: number, patch: object) => edit(() => arrangeSmart(doc, m, f, patch)),
    stepReagentArrows: (f: number, k: number, on: boolean) => edit(() => setStepReagentArrows(doc, m, f, k, on)),
    resize: () => edit(noop),
    picked: () => picked,
    toStructure: noop, toText: noop, stepToStructure: noop, stepToText: noop, selectHolder: noop, dock: noop, format: noop, ungroup: noop, remove: noop, move: noop,
    addLoop: noop, removeLoop: noop, addBranch: noop, removeBranch: noop, reverseStep: noop, loopMiddle: noop, stepNames: noop, cleanUpCycle: noop,
  } as unknown as SmartPaneHooks;
  pane = new SmartPane(hooks);
  pane.setOutlineOpen(true);
  pane.refresh();
  const q = <T extends HTMLElement>(css: string) => document.querySelector<T>(`.smart-pane ${css}`)!;
  const field = (key: string) => q(`.sp-rich[data-key="${key}"]`);
  type F = { insert(t: string): void; select(a: number, b?: number): void; selection(): [number, number] | null; text(): string };
  const rich = (key: string) => (pane as unknown as { fields: Map<string, F> }).fields.get(key)!;
  const type = (key: string, text: string) => { const f = rich(key); f.select(0, f.text().length); f.insert(text); };
  const key = (k: string) => (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  const down = (e: HTMLElement) => { e.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 })); if (e.matches('.sp-rich, button, input')) e.focus(); else (document.activeElement as HTMLElement | null)?.blur(); };
  const up = (e: HTMLElement) => { e.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 })); if (e.isConnected) e.click(); };
  const open = () => [...document.querySelectorAll<HTMLElement>('.smart-pane .sp-card.is-expanded')].map((c) => Number(c.dataset.k));
  return {
    doc, id, pane, q, field, rich, type, key, down, up, open,
    names: () => readSmart(doc, m, id)!.slots.map((sl) => slotName(doc, sl)),
    at: () => (document.activeElement as HTMLElement | null)?.dataset.key,
    pick: (p: typeof picked) => { picked = p; pane.refresh(); },
    lock: () => { locked = true; },
  };
}

describe('Smart Scheme pane', () => {
  it('opens the next species\' card on Enter and puts the caret in it', async () => {
    const t = scheme(['A', 'B', 'C']);
    t.field('s0').focus();
    t.type('s0', 'PhBr');
    t.key('Enter');
    expect(t.at()).toBe('s1');
    expect(t.open()).toEqual([1]);
    // the closed card's summary shows what was typed once the caret has settled, the caret staying put
    await tick();
    expect(t.at()).toBe('s1');
    expect(t.rich('s1').selection()).toEqual([0, 1]);
    expect(t.q('.sp-card[data-k="0"] .sp-card-species').textContent).toBe('PhBr');
    t.key('Enter');
    expect(t.at()).toBe('s2');
    expect(t.open()).toEqual([2]);
  });

  it('takes the first click after typing in a row', async () => {
    const t = scheme(['A', 'B', 'C']);
    // into another row
    t.field('p0above').focus();
    t.type('p0above', 'Pd(OAc)2');
    const below = t.field('p0below');
    t.down(below);
    await tick();
    expect(below.isConnected).toBe(true);
    expect(document.activeElement).toBe(below);
    t.up(below);
    await tick();
    expect(t.at()).toBe('p0below');
    // on a button
    t.type('p0below', 'THF');
    const add = t.q<HTMLButtonElement>('.sp-add-step');
    t.down(add);
    await tick();
    expect(add.isConnected).toBe(true);
    t.up(add);
    expect(t.names()).toHaveLength(4);
    expect(t.at()).toMatch(/^s\d$/);
    // on a closed card, which takes no focus itself
    t.type(t.at()!, 'PhBr');
    const card = t.q('.sp-card.is-collapsed .sp-card-summary');
    t.down(card);
    await tick();
    expect(card.isConnected).toBe(true);
    // (the formatting bar hidden now would move the card from under the pointer)
    expect(t.q('.sp-bar').hidden).toBe(false);
    t.up(card);
    await tick();
    expect(t.names()).toContain('PhBr');
    expect(t.at()).toBe('s0');
    expect(t.open()).toEqual([0]);
  });

  it('lets Tab go on from a row typed in, and draws the rows again with the caret kept', async () => {
    const t = scheme(['A', 'B', 'C']);
    t.field('p0above').focus();
    t.type('p0above', 'Pd(OAc)2');
    const below = t.field('p0below');
    below.focus();
    expect(document.activeElement).toBe(below);
    await tick();
    expect(t.at()).toBe('p0below');
    expect(t.q('.sp-card[data-k="0"] .sp-card-step-sum').textContent).toBe('Pd(OAc)2 ▸');
  });

  it('keeps the card being worked in open when a species is selected on the page', async () => {
    const t = scheme(['A', 'B', 'C']);
    t.pick({ slot: 2 });
    expect(t.open()).toEqual([2]);
    const card = t.q('.sp-card[data-k="1"] .sp-card-summary');
    t.down(card);
    t.up(card);
    await tick();
    expect(t.open()).toEqual([1]);
    t.field('p1above').focus();
    await tick();
    t.pane.refresh();
    expect(t.open()).toEqual([1]);
    expect(t.at()).toBe('p1above');
    t.q('.sp-settings-btn').click();
    expect(t.open()).toEqual([1]);
    // its row is still marked, and another species picked opens that one
    expect(t.q('.sp-picked').dataset.k).toBe('2');
    t.pick({ slot: 0 });
    expect(t.open()).toEqual([0]);
  });

  it('shows a species\' name again when its row was emptied', async () => {
    const t = scheme(['A', 'B', 'C']);
    t.field('s0').focus();
    t.type('s0', '');
    t.field('p0above').focus();
    await tick();
    expect(t.names()[0]).toBe('A');
    expect(t.field('s0').textContent).toBe('A');
    // finished with the caret still in the row
    t.field('s0').focus();
    t.type('s0', '  ');
    t.field('s0').dispatchEvent(new Event('change', { bubbles: true }));
    await tick();
    expect(t.field('s0').textContent).toBe('A');
    expect(t.at()).toBe('s0');
  });

  it('shows the settings as they are when Lock Structures refuses a change', () => {
    const change = (i: HTMLInputElement, v: string | boolean) => { if (typeof v === 'boolean') i.checked = v; else i.value = v; i.dispatchEvent(new Event('change', { bubbles: true })); };
    const t = scheme(['A', 'B', 'C'], 'cycle');
    t.q('.sp-settings-btn').click();
    t.lock();
    const w = t.q<HTMLInputElement>('.sp-size-w'), h = t.q<HTMLInputElement>('.sp-size-h');
    const was = [w.value, h.value];
    // (twice: the same size typed again is refused again)
    for (let n = 0; n < 2; n++) { change(w, '9'); expect([w.value, h.value]).toEqual(was); }
    const ccw = t.q<HTMLInputElement>('.sp-setting-check input');
    change(ccw, true);
    expect(ccw.checked).toBe(false);
    const arrows = t.q<HTMLInputElement>('.sp-step-arrows-toggle input');
    const on = arrows.checked;
    change(arrows, !on);
    expect(arrows.checked).toBe(on);

    const r = scheme(['A', 'B', 'C'], 'rows');
    r.q('.sp-settings-btn').click();
    r.lock();
    const per = r.q<HTMLInputElement>('.sp-setting-row input[max="12"]');
    const n = per.value;
    change(per, '5');
    expect(per.value).toBe(n);
  });
});

describe('R-Group Table', () => {
  const box = (g: HTMLElement, label: string) => g.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
  const paste = (i: HTMLInputElement, text: string) => {
    const e = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData: { getData: (t: string) => string } };
    e.clipboardData = { getData: () => text };
    i.dispatchEvent(e);
  };
  const pasted = (at: string, text: string) => {
    const g = rGroupGrid(['R1', 'R2'], [], (i) => String(i + 1));
    document.body.replaceChildren(g.el);
    paste(box(g.el, at), text);
    return g.read();
  };

  it('leaves out a pasted table\'s header with a No. column or further columns', () => {
    const want = [{ number: '1a', values: ['Me', 'Cl'] }, { number: '1b', values: ['Et', 'Br'] }];
    expect(pasted('Compound 1 number', 'No.\tR1\tR2\n1a\tMe\tCl\n1b\tEt\tBr\n')).toEqual(want);
    expect(pasted('Compound 1 number', 'Compound\tR1\tR2\tYield\n1a\tMe\tCl\t90\n1b\tEt\tBr\t85\n')).toEqual(want);
    expect(pasted('Compound 1 R1', 'R1\tR2\tYield\nMe\tCl\t90\n')).toEqual([{ values: ['Me', 'Cl'] }]);
    expect(pasted('Compound 1 R2', 'R2\tYield\nCl\t90\n')).toEqual([{ values: ['', 'Cl'] }]);
    // a first row that is a compound is kept, whatever its number
    expect(pasted('Compound 1 number', 'No.\tMe\tCl\n1b\tEt\tBr\n')).toEqual([{ number: 'No.', values: ['Me', 'Cl'] }, want[1]]);
    // (only numbers pasted: nothing to compare, nothing left out)
    const g = rGroupGrid(['R1'], [{ values: ['Me'] }, { values: ['Et'] }], (i) => String(i + 1));
    paste(box(g.el, 'Compound 1 number'), '1a\n1b\n');
    expect(g.read().map((r) => r.number)).toEqual(['1a', '1b']);
  });
});

describe('Canvas scroll bars', () => {
  it('keep the thumb at its end until the pointer is back over it', () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const host = document.createElement('div');
    document.body.replaceChildren(host);
    const r: ScrollView = { view: { ox: 0, oy: 0, scale: 2 }, width: 400, height: 400 };
    const bars = new Scrollbars(host, r, () => ({ x1: 0, y1: 0, x2: 1000, y2: 1000 }), () => {});
    const bar = host.querySelector<HTMLElement>('.scrollbar-v')!, thumb = bar.querySelector<HTMLElement>('.scroll-thumb')!;
    Object.defineProperty(bar, 'clientHeight', { value: 400 });
    Object.defineProperty(thumb, 'offsetHeight', { value: 100 });
    thumb.setPointerCapture = () => {};
    bars.update(1);
    const at = (type: string, y: number) => thumb.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientY: y }));
    at('pointerdown', 50);
    at('pointermove', 150);
    const mid = r.view.oy;
    at('pointermove', 900);
    const end = r.view.oy;
    expect(end).toBeLessThan(mid);
    // back 100 px, still far below the track's end
    at('pointermove', 800);
    expect(r.view.oy).toBeCloseTo(end, 6);
    // the pointer back where it was: so is the drawing
    at('pointermove', 150);
    expect(r.view.oy).toBeCloseTo(mid, 6);
    at('pointermove', 50);
    expect(r.view.oy).toBeCloseTo(0, 6);
    at('pointerup', 50);
    vi.unstubAllGlobals();
  });
});

describe('Style pane', () => {
  it('takes the bends out of an elbow connector made Equilibrium or Retrosynthetic', () => {
    for (const shafts of ['equilibrium', 'retro']) {
      const doc = new Doc();
      let r!: Arrow;
      doc.edit('draw', () => {
        r = doc.addArrow({ tail: { x: 0, y: 0 }, head: { x: 100, y: 60 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5, elbow: true });
      });
      document.body.innerHTML = '<section id="style-section"><h2>Style</h2><div id="style-body"></div></section>';
      const s = { ...sel(), arrows: new Set([r.id]) };
      new StylePanel(document.getElementById('style-section')!, document.getElementById('style-body')!, doc, () => s, () => {}).refresh(true);
      const pick = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === 'retro'))!;
      pick.value = shafts;
      pick.dispatchEvent(new Event('change', { bubbles: true }));
      expect(doc.arrows.get(r.id)!.elbow).toBeUndefined();
      doc.undo();
      expect(doc.arrows.get(r.id)!.elbow).toBe(true);
    }
  });
});

describe('Typing in a turned caption', () => {
  const edited = (turn: number, justify: 'center' | 'right'): CaptionResult => {
    const host = document.createElement('div');
    document.body.replaceChildren(host);
    const h: EditorHost = { host, view: { scale: 1 }, toScreen: (p) => p, measure: (t, size) => t.length * size * 0.5, defaultSize: 10, redraw: () => {} };
    let got!: CaptionResult;
    // twenty characters' width set (each is 5 points wide), the text typed over with ten
    const ed = new CaptionEditor(h, { x: 30, y: 40 }, { runs: [{ text: 'x'.repeat(20) }], justify, width: 100 }, {}, (r) => { got = r; }, turn);
    ed.ed.selectAll();
    ed.ed.type('abcdefghij');
    ed.finish();
    return got;
  };
  it('keeps its middle or right end where it was', () => {
    // text 50 points narrower: 25 along the line for centered text, 50 for right-aligned, and
    // the line runs down the page when turned 90° clockwise, up it at 270°
    const at = (turn: number, justify: 'center' | 'right') => { const r = edited(turn, justify); return [r.x, r.y].map((n) => Math.round(n * 1000) / 1000); };
    expect(at(0, 'center')).toEqual([55, 40]);
    expect(at(90, 'center')).toEqual([30, 65]);
    expect(at(270, 'right')).toEqual([30, -10]);
    expect(at(180, 'center')).toEqual([5, 40]);
  });
});
