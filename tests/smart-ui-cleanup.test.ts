// @vitest-environment jsdom
//
// Smart Schemes UI cleanup (Canvas A + Pane 1):
//  - Smart Scheme frames have no non-functional resize or rotate handles and draw one Canvas-teal
//    dashed perimeter instead of duplicate solid + dashed outlines or clashing blue species boxes;
//  - progressive disclosure on the canvas: subtle numbered teal pill badges and hover-gated + step
//    buttons appear only when the whole scheme is selected, never colliding with reaction role tags
//    or curved-arrow handles when editing an arrow, atom or bond inside the scheme;
//  - compact 244 px SmartPane card: uncluttered "Smart Scheme" header with Scheme Format gear,
//    dedicated layout + Add row, collapsible "Species & Conditions (N)" drawer, auto-hiding text
//    formatting bar, stacked catalytic-cycle step rows, and auto-tuck pill while sub-editing.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { shapeHandles } from '../src/objects';
import { Editor, setMarkTint } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { plainMeasure } from '../src/chem/reaction';
import { CYCLE_PRESETS, buildCycle } from '../src/chem/cycles';
import { arrangeSmart, insertSlot, makeSmart, readSmart, setSlotRuns, smartMarks, type TextPart } from '../src/chem/smart-scheme';
import { SmartPane, type SmartPaneHooks } from '../src/ui/smart-pane';
import type { Selection } from '../src/editor/arrange';

beforeAll(() => {
  window.requestAnimationFrame = () => 0;
  if (document.createElement('div').isContentEditable === undefined) {
    Object.defineProperty(HTMLElement.prototype, 'isContentEditable', { configurable: true, get(this: HTMLElement) { return this.contentEditable === 'true'; } });
  }
  const focus = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function (this: HTMLElement, o?: FocusOptions) {
    if (this.isContentEditable && !this.hasAttribute('tabindex')) this.setAttribute('tabindex', '-1');
    focus.call(this, o);
  };
  (Element.prototype as unknown as { setPointerCapture?: () => void }).setPointerCapture ??= () => undefined;
  HTMLCanvasElement.prototype.getContext = (() => makeRecordingCtx().ctx) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  (globalThis as unknown as { Path2D?: unknown }).Path2D ??= class MockPath2D {
    addPath(): void {}
    moveTo(): void {}
    lineTo(): void {}
    arc(): void {}
    closePath(): void {}
  };
});

const emptySel = (): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });

interface DrawCall {
  op: 'strokeRect' | 'fillRect' | 'fillText' | 'arc' | 'stroke' | 'fill';
  strokeStyle: string;
  fillStyle: string;
  dash: number[];
  text?: string;
  x?: number;
  y?: number;
  r?: number;
}

function makeRecordingCtx(): { ctx: CanvasRenderingContext2D; calls: DrawCall[] } {
  const calls: DrawCall[] = [];
  const stack: { strokeStyle: string; fillStyle: string; dash: number[]; alpha: number }[] = [];
  let strokeStyle = '#000000';
  let fillStyle = '#000000';
  let dash: number[] = [];
  let alpha = 1;
  const ctx = {
    get strokeStyle() { return strokeStyle; },
    set strokeStyle(v: string) { strokeStyle = String(v); },
    get fillStyle() { return fillStyle; },
    set fillStyle(v: string) { fillStyle = String(v); },
    get globalAlpha() { return alpha; },
    set globalAlpha(v: number) { alpha = v; },
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    lineDashOffset: 0,
    font: '10px sans-serif',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    save() { stack.push({ strokeStyle, fillStyle, dash: dash.slice(), alpha }); },
    restore() { const s = stack.pop(); if (s) { strokeStyle = s.strokeStyle; fillStyle = s.fillStyle; dash = s.dash; alpha = s.alpha; } },
    setLineDash(d: number[]) { dash = d.slice(); },
    getLineDash() { return dash.slice(); },
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    bezierCurveTo() {},
    quadraticCurveTo() {},
    translate() {},
    rotate() {},
    scale() {},
    rect() {},
    ellipse() {},
    arc(x: number, y: number, r: number) { calls.push({ op: 'arc', strokeStyle, fillStyle, dash: dash.slice(), x, y, r }); },
    stroke() { calls.push({ op: 'stroke', strokeStyle, fillStyle, dash: dash.slice() }); },
    fill() { calls.push({ op: 'fill', strokeStyle, fillStyle, dash: dash.slice() }); },
    strokeRect(x: number, y: number) { calls.push({ op: 'strokeRect', strokeStyle, fillStyle, dash: dash.slice(), x, y }); },
    fillRect(x: number, y: number) { calls.push({ op: 'fillRect', strokeStyle, fillStyle, dash: dash.slice(), x, y }); },
    fillText(text: string, x: number, y: number) { calls.push({ op: 'fillText', strokeStyle, fillStyle, dash: dash.slice(), text, x, y }); },
    measureText(t: string) { return { width: t.length * 6 } as TextMetrics; },
  } as unknown as CanvasRenderingContext2D;
  return { ctx, calls };
}

function buildStructureScheme() {
  const doc = new Doc();
  const m = plainMeasure(doc);
  let id = 0;
  let atomIds: number[] = [];
  let bondId = 0;
  let arrowId = 0;
  doc.edit('make', () => {
    const a1 = doc.addAtom(80, 100, 6);
    const a2 = doc.addAtom(94, 100, 6);
    const b1 = doc.addBond(a1.id, a2.id, 1);
    atomIds = [a1.id, a2.id];
    bondId = b1.id;
    const c2 = doc.addCaption({ x: 220, y: 100, runs: [{ text: 'ArCHO' }], justify: 'center' });
    const c3 = doc.addCaption({ x: 360, y: 100, runs: [{ text: 'ArCH₂OH' }], justify: 'center' });
    const r1 = doc.addArrow({
      headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5,
      tail: { x: 115, y: 100 }, head: { x: 185, y: 100 }, step: { reactants: [`a${a1.id}`], products: [`c${c2.id}`], above: [], below: [], manual: true },
    });
    const r2 = doc.addArrow({
      headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5,
      tail: { x: 255, y: 100 }, head: { x: 325, y: 100 }, step: { reactants: [`c${c2.id}`], products: [`c${c3.id}`], above: [], below: [], manual: true },
    });
    arrowId = r1.id;
    const s = emptySel();
    s.atoms.add(a1.id).add(a2.id);
    s.captions.add(c2.id).add(c3.id);
    s.arrows.add(r1.id).add(r2.id);
    id = makeSmart(doc, m, s, { layout: 'line' })!;
    arrangeSmart(doc, m, id, { layout: 'line' });
  });
  const scene = document.createElement('canvas');
  const overlay = document.createElement('canvas');
  overlay.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600);
  const host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const r = new Renderer(scene, overlay);
  r.view = { ox: 0, oy: 0, scale: 1 };
  const ed = new Editor(doc, r, host);
  ed.paused = true;
  ed.setTool('select');
  Object.assign(ed, { measure: () => m, fullMeasure: () => m });
  return { doc, m, id, atomIds, bondId, arrowId, ed, overlay };
}

describe('Canvas A: Smart Scheme overlays and progressive disclosure', () => {
  it('removes the 8 resize handles, rotate handle, and duplicate solid+dashed outlines on Smart Scheme frames', () => {
    const { doc, id, ed } = buildStructureScheme();
    const smartShape = doc.shapes.get(id)!;
    expect(shapeHandles(smartShape)).toEqual([]);
    // Plain rectangle still keeps its 8 resize handles
    const plainRect = { id: 999, kind: 'rect' as const, x1: 0, y1: 0, x2: 40, y2: 30 };
    expect(shapeHandles(plainRect)).toHaveLength(8);

    ed.sel = emptySel();
    ed.sel.shapes.add(id);
    expect(ed.handles()).toEqual([]);
    expect(ed.rotateHandle()).toBeNull();

    setMarkTint(null);
    const { ctx, calls } = makeRecordingCtx();
    ed.r.clearOverlay = () => ctx;
    (ed as unknown as { drawOverlay(): void }).drawOverlay();

    // Exactly one dashed perimeter rectangle for the whole scheme (not 1 solid + 1 dashed + N species boxes)
    const strokeRects = calls.filter((c) => c.op === 'strokeRect');
    expect(strokeRects).toHaveLength(1);
    expect(strokeRects[0].dash.length).toBeGreaterThan(0);
    // Uses Canvas teal (#0f7688), never hardcoded clashing blue (#2b7bd6 / #6aa8ee)
    expect(calls.some((c) => c.strokeStyle === '#2b7bd6' || c.fillStyle === '#2b7bd6' || c.strokeStyle === '#6aa8ee' || c.fillStyle === '#6aa8ee')).toBe(false);
    expect(strokeRects[0].strokeStyle).toBe('#0f7688');
  });

  it('draws subtle Canvas-teal pill badges when whole scheme is selected and hover-gates + step buttons', () => {
    const { doc, m, id, ed } = buildStructureScheme();
    ed.sel = emptySel();
    ed.sel.shapes.add(id);
    ed.setSmartHover(null);

    const draw = () => {
      const { ctx, calls } = makeRecordingCtx();
      ed.r.clearOverlay = () => ctx;
      (ed as unknown as { drawOverlay(): void }).drawOverlay();
      return calls;
    };

    // Pointer away: 3 numbered pill badges ('1', '2', '3'), 0 '+' button circles (radius 7)
    const idleCalls = draw();
    expect(idleCalls.filter((c) => c.op === 'fillText').map((c) => c.text)).toEqual(['1', '2', '3']);
    expect(idleCalls.filter((c) => c.op === 'arc' && Math.abs((c.r ?? 0) - 7) < 0.01)).toHaveLength(0);

    // Move pointer near the first step's + spot: only nearby + circle(s) appear
    const marks = smartMarks(doc, m, id)!;
    const targetAdd = marks.adds[0];
    ed.setSmartHover({ x: targetAdd.at.x + 6, y: targetAdd.at.y });
    const hoverCalls = draw();
    const plusCircles = hoverCalls.filter((c) => c.op === 'arc' && Math.abs((c.r ?? 0) - 7) < 0.01);
    expect(plusCircles.length).toBeGreaterThanOrEqual(1);
    expect(plusCircles.length).toBeLessThan(marks.adds.length);

    // Clicking that hovered + spot inserts a species cleanly
    const slotsBefore = readSmart(doc, m, id)!.slots.length;
    ed.r.overlay.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: targetAdd.at.x, clientY: targetAdd.at.y, button: 0 }));
    expect(readSmart(doc, m, id)!.slots.length).toBe(slotsBefore + 1);

    // Pointer leave hides all + circles again
    ed.r.overlay.dispatchEvent(new MouseEvent('pointerleave'));
    expect(draw().filter((c) => c.op === 'arc' && Math.abs((c.r ?? 0) - 7) < 0.01)).toHaveLength(0);
  });

  it('hides scheme-wide badges, boxes and + buttons when editing an arrow, atom or bond inside the scheme', () => {
    const { doc, m, id, arrowId, atomIds, bondId, ed } = buildStructureScheme();
    const marks = smartMarks(doc, m, id)!;
    const addSpot = marks.adds[0].at;

    // 1. Sub-selecting an arrow inside the scheme: only drawRoles labels appear, zero Smart Scheme badges or + circles
    ed.sel = emptySel();
    ed.sel.arrows.add(arrowId);
    expect(ed.selectedSmart()).toBe(id);
    expect(ed.smartSubSelected()).toBe(true);
    ed.setSmartHover(addSpot);

    const { ctx, calls } = makeRecordingCtx();
    ed.r.clearOverlay = () => ctx;
    (ed as unknown as { drawOverlay(): void }).drawOverlay();
    const texts = calls.filter((c) => c.op === 'fillText').map((c) => c.text);
    expect(texts).not.toContain('1');
    expect(texts).not.toContain('2');
    expect(calls.filter((c) => c.op === 'arc' && Math.abs((c.r ?? 0) - 7) < 0.01)).toHaveLength(0);

    // Clicking at a step + coordinate does NOT intercept clicks while an arrow is selected
    const hitArrow = (ed as unknown as { smartAddAt(p: { x: number; y: number }): unknown }).smartAddAt(addSpot);
    expect(hitArrow).toBeNull();

    // 2. Sub-selecting a single bond/atom inside a structure: smartAddAt does not intercept clicks
    ed.sel = emptySel();
    ed.sel.atoms.add(atomIds[0]);
    ed.sel.bonds.add(bondId);
    expect(ed.smartSubSelected()).toBe(true);
    expect((ed as unknown as { smartAddAt(p: { x: number; y: number }): unknown }).smartAddAt(addSpot)).toBeNull();

    // 3. Focusing a row in SmartPane (smartHotRow) highlights just that hot species box even when sub-selected
    ed.smartHotRow(id, 1);
    const hotDraw = makeRecordingCtx();
    ed.r.clearOverlay = () => hotDraw.ctx;
    (ed as unknown as { drawOverlay(): void }).drawOverlay();
    expect(hotDraw.calls.some((c) => c.op === 'fillRect' && c.fillStyle === '#0f7688')).toBe(true);
  });
});

describe('Pane 1: Compact 244 px SmartPane card, drawer, auto-hiding bar, cycle steps and auto-tuck', () => {
  function setupPane(opts: { cycle?: boolean; tucked?: () => boolean } = {}) {
    document.body.replaceChildren();
    const doc = new Doc();
    const m = plainMeasure(doc);
    let id = 0;
    doc.edit('make', () => {
      if (opts.cycle) {
        // Suzuki–Miyaura catalytic cycle (Miyaura and Suzuki, Chem. Rev. 1995, 95, 2457–2483): 4 Pd intermediates
        const made = buildCycle(doc, m, CYCLE_PRESETS.find((p) => p.id === 'suzuki')!.spec, { names: 'short', reagentArrows: true }, { x: 300, y: 300 });
        const s = emptySel();
        for (const c of made.captions) s.captions.add(c);
        for (const r of made.arrows) s.arrows.add(r);
        id = makeSmart(doc, m, s, { layout: 'cycle', reagentArrows: true })!;
      } else {
        const caps = ['ArBr', 'ArB(OH)₂', 'Ar–Ar′'].map((t, i) => doc.addCaption({ x: 300 + i * 140, y: 120, runs: [{ text: t }], justify: 'center' }));
        const s = emptySel();
        for (const c of caps) s.captions.add(c.id);
        for (let i = 0; i + 1 < caps.length; i++) {
          s.arrows.add(doc.addArrow({
            headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5,
            tail: { x: 335 + i * 140, y: 120 }, head: { x: 405 + i * 140, y: 120 },
            step: { reactants: [`c${caps[i].id}`], products: [`c${caps[i + 1].id}`], above: [], below: [], manual: true },
          }).id);
        }
        id = makeSmart(doc, m, s, { layout: 'line' })!;
        arrangeSmart(doc, m, id, { layout: 'line' });
      }
    });
    let selected: number | null = id;
    const noop = () => undefined;
    let pane!: SmartPane;
    const hooks = {
      doc: () => doc,
      measure: () => m,
      selected: () => selected,
      tucked: opts.tucked,
      screenRect: (r: { x1: number; y1: number; x2: number; y2: number }) => r,
      area: () => ({ x1: 0, y1: 0, x2: 1200, y2: 800 }),
      work: () => new DOMRect(0, 0, 1200, 800),
      slotRuns: (f: number, k: number, parts: TextPart[]) => { doc.edit('Type Species', () => setSlotRuns(doc, m, f, k, parts)); pane.refresh(); },
      add: (f: number, after: number, link?: number) => { let cap: number | null = null; doc.edit('Add Species', () => { cap = insertSlot(doc, m, f, after, 'new species', link); }); if (cap !== null) pane.focusCaption(f, cap); },
      stepRuns: noop, toStructure: noop, toText: noop, stepToStructure: noop, stepToText: noop,
      selectHolder: noop, dock: noop, remove: noop, move: noop, arrange: noop,
      addLoop: noop, removeLoop: noop, addBranch: noop, removeBranch: noop, reverseStep: noop,
      loopMiddle: noop, stepNames: noop, format: noop, cleanUpCycle: noop, ungroup: noop,
    } as unknown as SmartPaneHooks;
    pane = new SmartPane(hooks);
    pane.refresh();
    return { doc, m, id, pane, setSelected: (next: number | null) => { selected = next; pane.refresh(); } };
  }

  it('always renders Option A Collapsible Step Cards beside the scheme (never a horizontal bar)', () => {
    const { doc, id } = setupPane();
    const el = document.querySelector<HTMLElement>('.smart-pane')!;
    expect(el.classList.contains('sp-bar-mode')).toBe(false);
    expect(el.classList.contains('sp-pane-open')).toBe(true);
    expect(el.querySelector('.sp-toolbar')).toBeNull();
    expect(el.querySelector('.sp-drawer')).not.toBeNull();
    expect(el.querySelector<HTMLElement>('.sp-drawer')!.hidden).toBe(false);
    expect(el.querySelector('.sp-drawer-title')?.textContent).toBe('Smart Scheme');
    expect(el.querySelector('.sp-step-count')?.textContent).toBe('2 steps');
    expect(el.querySelectorAll('.sp-cards .sp-card')).toHaveLength(3);
    expect(el.querySelector('.sp-foot-left .sp-split-add [data-sp-act="add-step"]')).not.toBeNull();

    // Always positioned cleanly beside the scheme (r.x2 + 12)
    const box = doc.shapes.get(id)!;
    const r = { x1: Math.min(box.x1, box.x2), y1: Math.min(box.y1, box.y2), x2: Math.max(box.x1, box.x2), y2: Math.max(box.y1, box.y2) };
    expect(el.style.left).toBe(`${Math.round(r.x2 + 12)}px`);
  });

  it('collapses standalone to a compact pill (never a horizontal bar), unfolds on focusCaption, and hides inner collapse when docked', () => {
    const { doc, m, id, pane } = setupPane();
    const el = document.querySelector<HTMLElement>('.smart-pane')!;
    const foldBtn = el.querySelector<HTMLButtonElement>('.sp-pane-head button.sp-fold')!;
    expect(foldBtn).not.toBeNull();
    expect(foldBtn.classList.contains('sp-drawer-toggle')).toBe(false);

    // Collapsing standalone folds cleanly into a compact pill › Smart Scheme
    foldBtn.click();
    expect(el.classList.contains('folded')).toBe(true);
    expect(el.classList.contains('sp-bar-mode')).toBe(false);
    expect(el.querySelector('.sp-toolbar')).toBeNull();
    const unfoldBtn = el.querySelector<HTMLButtonElement>('button.sp-unfold')!;
    expect(unfoldBtn).not.toBeNull();
    expect(unfoldBtn.textContent).toBe('› Smart Scheme');

    // Adding a species via focusCaption automatically unfolds the Species Table
    let addedCap = 0;
    doc.edit('Add', () => { addedCap = insertSlot(doc, m, id, 2, 'Product')!; });
    pane.focusCaption(id, addedCap);
    expect(el.classList.contains('folded')).toBe(false);
    expect(el.querySelector<HTMLElement>('.sp-drawer')!.hidden).toBe(false);

    // Docking inside the toolbox hides the redundant inner collapse button
    const hostBody = document.createElement('div');
    document.body.append(hostBody);
    pane.dockInto(hostBody);
    expect(el.querySelector('.sp-pane-head button.sp-fold')).toBeNull();
    expect(el.querySelector<HTMLElement>('.sp-drawer')!.hidden).toBe(false);
  });

  it('hides .sp-bar until a .sp-rich field has focus, keeps it open for symbols, and hides it again on blur', () => {
    const { pane } = setupPane();
    pane.setOutlineOpen(true);
    const bar = document.querySelector<HTMLElement>('.smart-pane .sp-bar')!;
    expect(bar.querySelector('.sp-gear')).toBeNull();
    expect(bar.hidden).toBe(true);

    const s0 = document.querySelector<HTMLElement>('.smart-pane .sp-rich[data-key="s0"]')!;
    s0.focus();
    expect(bar.hidden).toBe(false);

    // Opening Ω ▾ symbols keeps .sp-bar and .sp-symbols visible
    const more = bar.querySelector<HTMLButtonElement>('.sp-more')!;
    more.click();
    const symbols = document.querySelector<HTMLElement>('.smart-pane .sp-symbols')!;
    expect(symbols.hidden).toBe(false);
    expect(bar.hidden).toBe(false);

    // Closing symbols and blurring out of the pane hides .sp-bar immediately
    more.click();
    expect(symbols.hidden).toBe(true);
    s0.blur();
    expect(bar.hidden).toBe(true);
  });

  it('stacks catalytic-cycle step names above a 2-column [+ In: | − Out:] grid (.sp-step-fields.is-cycle)', () => {
    const { pane } = setupPane({ cycle: true });
    pane.setOutlineOpen(true);
    const cycleFields = document.querySelectorAll<HTMLElement>('.smart-pane .sp-step-fields.is-cycle');
    // Suzuki–Miyaura cycle has 4 steps (Miyaura and Suzuki, Chem. Rev. 1995, 95, 2457–2483)
    expect(cycleFields).toHaveLength(4);
    expect(cycleFields[0].children).toHaveLength(3);
    const css = readFileSync(resolve('src/app.css'), 'utf8');
    expect(css).toMatch(/\.smart-pane\s+\.sp-step-fields\.is-cycle\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
    expect(css).toMatch(/\.smart-pane\s+\.sp-step-fields\.is-cycle\s*>\s*:first-child\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/);
  });

  it('auto-tucks into a sleek pill when sub-editing on the canvas and expands on click until selection leaves', () => {
    let subEditing = false;
    const { id, pane, setSelected } = setupPane({ tucked: () => subEditing });
    const el = document.querySelector<HTMLElement>('.smart-pane')!;
    expect(el.classList.contains('tucked')).toBe(false);
    expect(el.querySelector('.sp-list')).not.toBeNull();

    // Drilling into a bond/atom/arrow tucks the floating card into a compact pill
    subEditing = true;
    pane.refresh();
    expect(el.classList.contains('tucked')).toBe(true);
    const pill = el.querySelector<HTMLButtonElement>('.sp-tucked')!;
    expect(pill).not.toBeNull();
    expect(pill.textContent).toBe('‹ Smart Scheme');
    expect(el.querySelector('.sp-list')).toBeNull();

    // Clicking the pill expands the full card while staying in sub-editing mode
    pill.click();
    expect(el.classList.contains('tucked')).toBe(false);
    expect(el.querySelector('.sp-list')).not.toBeNull();

    // Leaving the scheme resets the manual expansion so the next sub-selection tucks again
    setSelected(null);
    setSelected(id);
    expect(el.classList.contains('tucked')).toBe(true);
  });
});
