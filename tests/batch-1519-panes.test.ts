// @vitest-environment jsdom
//
// The Smart Scheme pane, the R-Group Table, the Canvas scroll bars, the Style pane and typed captions:
// one test for each fix of this batch. jsdom focuses hidden elements, which no browser does, so
// focus() is made to refuse them here.

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc, type Arrow } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { arrangeSmart, formatSmart, insertSlot, makeSmart, readSmart, resizeSmart, setSlotRuns, setStepReagentArrows, setStepRuns, slotName, type SmartLayout, type StepPart, type TextPart } from '../src/chem/smart-scheme';
import type { SmartFormat } from '../src/chem/smart-format';
import { closeSmartFormat } from '../src/ui/smart-format-pop';
import { closeTip } from '../src/ui/info-tip';
import { arrowHit, arrowPoints } from '../src/objects';
import { drawnKind } from '../src/chem/reaction';
import { writeCdxml } from '../src/io/cdxml-write';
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
  let under: typeof picked;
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
    format: (f: number, fmt: SmartFormat | undefined) => edit(() => formatSmart(doc, m, f, fmt)),
    picked: () => picked,
    partAt: (e: PointerEvent) => (e.target instanceof HTMLCanvasElement ? under : undefined),
    toStructure: noop, toText: noop, stepToStructure: noop, stepToText: noop, selectHolder: noop, dock: noop, ungroup: noop, remove: noop, move: noop,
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
  const down = (e: HTMLElement) => { e.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 })); if (e.matches('.sp-rich, button, input, select, [tabindex]')) e.focus(); else (document.activeElement as HTMLElement | null)?.blur(); };
  const up = (e: HTMLElement) => { e.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0 })); if (e.isConnected) e.click(); };
  const open = () => [...document.querySelectorAll<HTMLElement>('.smart-pane .sp-card.is-expanded')].map((c) => Number(c.dataset.k));
  return {
    doc, id, pane, q, field, rich, type, key, down, up, open,
    names: () => readSmart(doc, m, id)!.slots.map((sl) => slotName(doc, sl)),
    at: () => (document.activeElement as HTMLElement | null)?.dataset.key,
    pick: (p: typeof picked) => { picked = p; pane.refresh(); },
    /** What of the scheme is under the pointer on the page. */
    over: (p: typeof picked) => { under = p; },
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

describe('Smart Scheme pane, after typing in a row', () => {
  it('keeps the Size unit list while it is open, and the number box clicked in', async () => {
    const t = scheme(['A', 'B', 'C']);
    t.q('.sp-settings-btn').click();
    t.field('p0above').focus();
    t.type('p0above', 'Pd(OAc)2');
    const unit = t.q<HTMLSelectElement>('.sp-size-unit');
    // (a list's own drop-down takes the release, so none comes)
    t.down(unit);
    await tick();
    expect(unit.isConnected).toBe(true);
    expect(document.activeElement).toBe(unit);
    // something chosen: the rows catch up, the list keeping the focus
    unit.value = 'mm';
    unit.dispatchEvent(new Event('change', { bubbles: true }));
    await tick();
    expect(t.q('.sp-card[data-k="0"] .sp-card-step-sum').textContent).toBe('Pd(OAc)2 ▸');
    expect((document.activeElement as HTMLElement).className).toBe('sp-size-unit');
    expect((document.activeElement as HTMLSelectElement).value).toBe('mm');
    // left with nothing chosen
    t.field('p0below').focus();
    t.type('p0below', 'THF');
    t.down(t.q('.sp-size-unit'));
    await tick();
    t.q('.sp-size-w').focus();
    await tick();
    // a number box keeps the cursor though the text typed is a new text box in the scheme
    expect((document.activeElement as HTMLElement).className).toBe('sp-size-w');
    t.q('.sp-settings-btn').focus();
    await tick();
    expect(t.q('.sp-card[data-k="0"] .sp-card-step-sum').textContent).toBe('Pd(OAc)2 · THF ▸');
    const u = t.q<HTMLSelectElement>('.sp-size-unit');
    u.value = 'in';
    u.dispatchEvent(new Event('change', { bubbles: true }));
  });

  it('keeps the "i" tip open that was clicked', async () => {
    const t = scheme(['A', 'B', 'C']);
    t.field('p0above').focus();
    t.type('p0above', 'Pd(OAc)2');
    const i = t.q('.sp-info');
    t.down(i);
    await tick();
    t.up(i);
    await tick();
    expect(document.querySelector('.info-pop')?.textContent).toBe(i.dataset.tip);
    expect(t.q('.sp-info')).toBe(i);
    expect(document.activeElement).toBe(i);
    expect(t.q('.sp-card[data-k="0"] .sp-card-step-sum').textContent).toBe('Pd(OAc)2 ▸');
    t.up(i);
    expect(document.querySelector('.info-pop')).toBeNull();
    closeTip();
  });

  it('closes Scheme Format on a second click of Style…', async () => {
    const t = scheme(['A', 'B', 'C']);
    t.q('.sp-settings-btn').click();
    t.field('p0above').focus();
    t.type('p0above', 'Pd(OAc)2');
    const b = t.q('.sp-gear');
    t.down(b);
    await tick();
    t.up(b);
    await tick();
    expect(document.querySelector('.smart-format-pop')).not.toBeNull();
    const again = t.q('.sp-gear');
    t.down(again);
    t.up(again);
    expect(document.querySelector('.smart-format-pop')).toBeNull();
    closeSmartFormat();
  });

  it('shows an emptied species\' name at once when a number box is clicked, the last one typed', async () => {
    const t = scheme(['A', 'B', 'C']);
    t.q('.sp-settings-btn').click();
    t.field('s0').focus();
    t.type('s0', 'PhBr');
    t.q('.sp-size-w').focus();
    await tick();
    t.field('s0').focus();
    t.type('s0', '');
    t.q('.sp-size-w').focus();
    await tick();
    expect(t.field('s0').textContent).toBe('PhBr');
    expect(t.names()[0]).toBe('PhBr');
  });

  it('opens a species\' card again when it is clicked again on the page', async () => {
    const t = scheme(['A', 'B', 'C']);
    const page = document.createElement('canvas');
    document.body.append(page);
    const click = (dx = 0) => {
      page.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 50, clientY: 50 }));
      page.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 50 + dx, clientY: 50 }));
    };
    const card2 = () => { t.q('.sp-card[data-k="1"] .sp-card-summary').click(); (document.activeElement as HTMLElement).blur(); };
    t.pick({ slot: 2 });
    t.over({ slot: 2 });
    card2();
    expect(t.open()).toEqual([1]);
    // the scheme moved, not clicked
    click(40);
    await tick();
    expect(t.open()).toEqual([1]);
    click();
    await tick();
    expect(t.open()).toEqual([2]);
    // and a later change to the drawing leaves the card being worked in alone
    card2();
    t.pane.refresh();
    await tick();
    expect(t.open()).toEqual([1]);
    // (the second click on a species selects the whole scheme)
    click();
    t.pick(undefined);
    await tick();
    expect(t.open()).toEqual([2]);
    // a click elsewhere in the scheme opens nothing
    t.pick({ slot: 2 });
    card2();
    t.over(undefined);
    click();
    await tick();
    expect(t.open()).toEqual([1]);
  });

  it('lets text in a row be selected by dragging, and a card be dragged by the rest of it', async () => {
    const t = scheme(['A', 'B', 'C']);
    const card = t.q('.sp-card[data-k="0"]');
    t.down(t.field('s0'));
    expect(card.draggable).toBe(false);
    // (the formatting bar shown now would move the row from under the pointer)
    expect(t.q('.sp-bar').hidden).toBe(true);
    t.up(t.field('s0'));
    await tick();
    expect(t.q('.sp-bar').hidden).toBe(false);
    t.down(card.querySelector<HTMLElement>('.sp-card-body .sp-grip')!);
    expect(card.draggable).toBe(true);
  });

  it('shows Scheme Format as it is when Lock Structures refuses a change', () => {
    const t = scheme(['A', 'B', 'C']);
    t.q('.sp-settings-btn').click();
    t.q('.sp-gear').click();
    const size = document.querySelector<HTMLInputElement>('.smart-format-pop input[data-key="speciesSize"]')!;
    const set = (v: string) => { size.value = v; size.dispatchEvent(new Event('change', { bubbles: true })); };
    set('14');
    expect(size.value).toBe('14');
    t.lock();
    set('20');
    expect(size.value).toBe('14');
    const head = document.querySelector<HTMLSelectElement>('.smart-format-pop select[aria-label="Arrowhead"]')!;
    head.value = 'angle';
    head.dispatchEvent(new Event('change', { bubbles: true }));
    expect(head.value).toBe('');
    [...document.querySelectorAll<HTMLButtonElement>('.smart-format-pop button')].find((b) => b.textContent === 'Use Drawing Style')!.click();
    expect(size.value).toBe('14');
    closeSmartFormat();
  });
});

describe('Smart Scheme Size', () => {
  it('stops at 200 inches a side, and can be made smaller again', () => {
    const t = scheme(['A', 'B', 'C']);
    const m = plainMeasure(t.doc);
    const side = () => { const s = t.doc.shapes.get(t.id)!; return Math.max(Math.abs(s.x2 - s.x1), Math.abs(s.y2 - s.y1)); };
    const was = side();
    t.doc.edit('size', () => resizeSmart(t.doc, m, t.id, 1e9, 1e9));
    expect(side()).toBeGreaterThan(14300);
    expect(side()).toBeLessThan(14500);
    const h = t.doc.shapes.get(t.id)!;
    t.doc.edit('size', () => resizeSmart(t.doc, m, t.id, 1e9, Math.abs(h.y2 - h.y1)));
    expect(side()).toBeLessThan(14500);
    t.doc.edit('size', () => resizeSmart(t.doc, m, t.id, was, 40));
    expect(side()).toBeLessThan(was + 5);
  });
});

describe('R-Group Table', () => {
  const box = (g: HTMLElement, label: string) => g.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
  const paste = (i: HTMLInputElement, text: string) => {
    const e = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData: { getData: (t: string) => string } };
    e.clipboardData = { getData: () => text };
    i.dispatchEvent(e);
  };
  const pasted = (at: string, text: string, labels = ['R1', 'R2']) => {
    const g = rGroupGrid(labels, []);
    document.body.replaceChildren(g.el);
    paste(box(g.el, at), text);
    return g.read();
  };

  it('leaves out a pasted table\'s header with a No. column or further columns', () => {
    const want = [{ number: '1a', values: ['Me', 'Cl'] }, { number: '1b', values: ['Et', 'Br'] }];
    expect(pasted('Compound 1 number', 'No.\tR1\tR2\n1a\tMe\tCl\n1b\tEt\tBr\n')).toEqual(want);
    expect(pasted('Compound 1 number', 'Compound\tR1\tR2\tYield\n1a\tMe\tCl\t90\n1b\tEt\tBr\t85\n')).toEqual([{ ...want[0], own: { '1:Yield': '90' } }, { ...want[1], own: { '1:Yield': '85' } }]);
    expect(pasted('Compound 1 R1', 'R1\tR2\tYield\nMe\tCl\t90\n')).toEqual([{ values: ['Me', 'Cl'], own: { '1:Yield': '90' } }]);
    expect(pasted('Compound 1 R2', 'R2\tYield\nCl\t90\n')).toEqual([{ values: ['', 'Cl'], own: { '1:Yield': '90' } }]);
    // a first row that is a compound is kept, whatever its number
    expect(pasted('Compound 1 number', 'No.\tMe\tCl\n1b\tEt\tBr\n')).toEqual([{ number: 'No.', values: ['Me', 'Cl'] }, want[1]]);
    // (only numbers pasted: nothing to compare, nothing left out)
    const g = rGroupGrid(['R1'], [{ values: ['Me'] }, { values: ['Et'] }]);
    paste(box(g.el, 'Compound 1 number'), '1a\n1b\n');
    expect(g.read().map((r) => r.number)).toEqual(['1a', '1b']);
  });
});

describe('R-Group Table, a compound whose group reads as the column does', () => {
  const paste = (labels: string[], at: string, text: string) => {
    const g = rGroupGrid(labels, []);
    document.body.replaceChildren(g.el);
    const e = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData: { getData: (t: string) => string } };
    e.clipboardData = { getData: () => text };
    g.el.querySelector<HTMLInputElement>(`input[aria-label="Compound 1 ${at}"]`)!.dispatchEvent(e);
    return g.read().map((r) => [r.number ?? '', ...r.values].join(' '));
  };
  it('is never taken for the header', () => {
    for (const l of ['Ar', 'R', 'X']) {
      expect(paste([l], 'number', `1a\t${l}\n1b\tMe\n`)).toEqual([`1a ${l}`, '1b Me']);
      expect(paste([l], 'number', `1a\t${l}\t90\n1b\tMe\t85\n`)).toEqual([`1a ${l}`, '1b Me']);
      expect(paste([l], 'number', `a\t${l}\nb\tMe\n`)).toEqual([`a ${l}`, 'b Me']);
      expect(paste([l], 'number', `\t${l}\n1b\tMe\n`)).toEqual([` ${l}`, '1b Me']);
      expect(paste([l], l, `${l}\nMe\n`)).toEqual([` ${l}`, ' Me']);
      expect(paste([l], l, `${l}\ttrace\nMe\t85\n`)).toEqual([` ${l}`, ' Me']);
      // its header, told by the No. cell or by a further column's name
      for (const no of ['No.', 'no', '#', 'Compound', 'Cmpd', 'Entry', 'Compound No.', 'Nr.']) expect(paste([l], 'number', `${no}\t${l}\n1a\tMe\n`)).toEqual(['1a Me']);
      expect(paste([l], l, `${l}\tYield (%)\nMe\t85\n`)).toEqual([' Me']);
    }
    expect(paste(['Ar', 'X'], 'number', '1a\tAr\tX\n1b\tPh\tCl\n')).toEqual(['1a Ar X', '1b Ph Cl']);
    expect(paste(['Ar', 'X'], 'number', '1a\tAr\tCl\n1b\tPh\tCl\n')).toEqual(['1a Ar Cl', '1b Ph Cl']);
    expect(paste(['Ar', 'X'], 'Ar', 'Ar\tCl\nPh\tCl\n')).toEqual([' Ar Cl', ' Ph Cl']);
  });
  // (a test for each first label: some 300 tables in all are too many for one test's time on a busy computer)
  const names = ['Ar', 'R', 'X', 'R1', "R'"];
  it.each(names)('is kept in every table of numbered compounds, and every named header is left out (%s)', (a) => {
    for (const b of [undefined, ...names]) {
      if (a === b) continue;
      const L = b ? [a, b] : [a];
      for (const more of ['', '\t90', '\tYield']) {
        for (const no of ['1a', 'a', 'iv']) expect(paste(L, 'number', `${no}\t${L.join('\t')}${more}\n2\t${L.map(() => 'Me').join('\t')}\n`), `${no} ${L.join()}${more}`).toHaveLength(2);
        expect(paste(L, 'number', `No.\t${L.join('\t')}${more}\n2\t${L.map(() => 'Me').join('\t')}\n`), `No. ${L.join()}${more}`).toHaveLength(1);
      }
    }
  });
  it('leaves out a header typed another way, or with other columns', () => {
    const L = ['R1', 'R2'];
    for (const h of ['No.\tr1\tr2', 'No.\tR₁\tR²', 'No.\tR1\t', 'Kennung\tR1\tR2', '\tR1\tR2']) expect(paste(L, 'number', `${h}\n1a\tMe\tCl\n`)).toEqual(['1a Me Cl']);
    // (what is under Yield is a yield, not an R2)
    expect(paste(L, 'number', 'Entry\tR1\tYield\n1a\tMe\t85\n')).toEqual(['1a Me ']);
    // a numbered label names a place, never a group
    expect(paste(['R1'], 'R1', 'R1\nMe\nEt\n')).toEqual([' Me', ' Et']);
    expect(paste(L, 'R2', 'R2\nMe\nEt\n')).toEqual(['  Me', '  Et']);
    // a numbered compound is kept all the same
    expect(paste(['R1'], 'number', '1a\tR1\n1b\tMe\n')).toEqual(['1a R1', '1b Me']);
  });
});

describe('Canvas scroll bars', () => {
  it('go on from where the wheel scrolled to while the thumb is held', () => {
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
    at('pointermove', 60);
    const ten = r.view.oy;
    r.view.oy -= 500;
    at('pointermove', 61);
    // one more pixel of the thumb's travel, from there
    expect(r.view.oy).toBeCloseTo(ten - 500 + ten / 10, 6);
    at('pointermove', 60);
    expect(r.view.oy).toBeCloseTo(ten - 500, 6);
    at('pointerup', 60);
    vi.unstubAllGlobals();
  });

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

describe('Square bends and arrows of two lines', () => {
  const base = { tail: { x: 0, y: 0 }, head: { x: 100, y: 60 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as const;
  it('are given only to the plain arrows of a mixed selection', () => {
    const doc = new Doc();
    const ids: number[] = [];
    doc.edit('draw', () => {
      ids.push(doc.addArrow({ ...base }).id, doc.addArrow({ ...base, equilibrium: true, headStyle: 'halfLeft', tailStyle: 'halfLeft' }).id, doc.addArrow({ ...base, shaftSpacing: 4, headType: 'angle' }).id, doc.addArrow({ ...base, equilibrium: true, elbow: true }).id);
    });
    document.body.innerHTML = '<section id="style-section"><h2>Style</h2><div id="style-body"></div></section>';
    const s = { ...sel(), arrows: new Set(ids) };
    const panel = new StylePanel(document.getElementById('style-section')!, document.getElementById('style-body')!, doc, () => s, () => {});
    panel.refresh(true);
    const tick2 = (on: boolean) => {
      const box = [...document.querySelectorAll('label')].find((l) => l.textContent!.includes('Square bends'))!.querySelector('input')!;
      box.checked = on;
      box.dispatchEvent(new Event('change', { bubbles: true }));
      panel.refresh(true);
    };
    tick2(true);
    // (the last one, saved with bends before, loses them)
    expect(ids.map((id) => !!doc.arrows.get(id)!.elbow)).toEqual([true, false, false, false]);
    expect(doc.arrows.get(ids[1])!.equilibrium).toBe(true);
    tick2(false);
    expect(ids.map((id) => !!doc.arrows.get(id)!.elbow)).toEqual([false, false, false, false]);
  });

  it('are not used where an arrow saved before still has both: it is drawn straight', () => {
    for (const two of [{ equilibrium: true, headStyle: 'halfLeft', tailStyle: 'halfLeft' }, { shaftSpacing: 4, headType: 'angle' }] as const) {
      const doc = new Doc();
      let r!: Arrow, straight!: Arrow;
      doc.edit('draw', () => { r = doc.addArrow({ ...base, ...two, elbow: true }); straight = doc.addArrow({ ...base, ...two }); });
      expect(arrowHit(r, { x: 25, y: 15 }, 2)).toBe(true);
      expect(arrowPoints(r)).toEqual([r.tail, r.head]);
      expect(drawnKind(r)).toBe(drawnKind(straight));
      const x = writeCdxml(doc);
      expect(x).not.toContain('<curve');
      expect(x.match(/<arrow /g)).toHaveLength(2);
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
