// @vitest-environment jsdom
//
// Smart Schemes Unified Redesign (Floating Horizontal Topology Bar, Inline Selection Inspector,
// Modular SmartArt-Style Text Pane, and Smart Scheme & Catalytic Cycle Studio).

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { CYCLE_PRESETS, buildCycle } from '../src/chem/cycles';
import {
  addLoop,
  arrangeSmart,
  cleanUpCycle,
  holderToSlotText,
  insertSlot,
  loopMiddles,
  makeSmart,
  readSmart,
  refitSmart,
  removeLoop,
  removeSlot,
  reverseStep,
  setLoopMiddle,
  setSlotRuns,
  setSlotStructure,
  setStepNames,
  setStepRuns,
  setStepStructure,
  slotToHolder,
  stepHolderToText,
  stepPartKind,
  stepToHolder,
  type SmartData,
  type StepPart,
  type TextPart,
} from '../src/chem/smart-scheme';
import { dot, norm, sub, turnedCorners, type Rect, type Vec } from '../src/geom';
import { arrowPoints } from '../src/objects';
import { plainText } from '../src/richtext';
import { SmartPane, type SmartPaneHooks } from '../src/ui/smart-pane';
import { categoriesOf, closeSmartGallery, showSmartGallery, type GalleryOptions } from '../src/ui/smart-gallery';
import { closeLoopPop } from '../src/ui/smart-loop-pop';
import { closeSmartFormat } from '../src/ui/smart-format-pop';
import { dismissPopupMenu } from '../src/ui/popup-menu';
import { mirrorX, snapshot, transform, type Measure, type Selection } from '../src/editor/arrange';

beforeAll(() => {
  if (document.createElement('div').isContentEditable === undefined) {
    Object.defineProperty(HTMLElement.prototype, 'isContentEditable', {
      configurable: true,
      get(this: HTMLElement) { return this.contentEditable === 'true'; },
    });
  }
  const focus = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function (this: HTMLElement, o?: FocusOptions) {
    if (this.isContentEditable && !this.hasAttribute('tabindex')) this.setAttribute('tabindex', '-1');
    focus.call(this, o);
  };
  (Element.prototype as unknown as { setPointerCapture?: () => void }).setPointerCapture ??= () => undefined;
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

afterEach(() => {
  closeSmartGallery();
  closeLoopPop();
  closeSmartFormat();
  dismissPopupMenu();
  document.body.replaceChildren();
});

const emptySel = (): Selection => ({
  atoms: new Set(),
  bonds: new Set(),
  captions: new Set(),
  arrows: new Set(),
  shapes: new Set(),
});

function createHarness(opts: {
  cycle?: boolean;
  free?: boolean;
  boxAt?: { x: number; y: number };
  area?: { x1: number; y1: number; x2: number; y2: number };
} = {}) {
  const doc = new Doc();
  const m = plainMeasure(doc);
  let id = 0;
  const origin = opts.boxAt ?? { x: 320, y: 260 };
  doc.edit('make', () => {
    if (opts.cycle) {
      // Suzuki–Miyaura cross-coupling catalytic cycle: Pd(0) → oxidative addition (OA) → ligand
      // exchange (LE) → transmetalation (TM) → reductive elimination (RE) (Miyaura and Suzuki,
      // Chem. Rev. 1995, 95, 2457–2483; Hartwig, Organotransition Metal Chemistry, 2010, Ch. 19).
      const suzuki = CYCLE_PRESETS.find((p) => p.id === 'suzuki')!;
      const made = buildCycle(doc, m, suzuki.spec, { names: 'short', reagentArrows: true }, origin);
      const s = emptySel();
      for (const c of made.captions) s.captions.add(c);
      for (const r of made.arrows) s.arrows.add(r);
      id = makeSmart(doc, m, s, { layout: 'cycle', reagentArrows: true })!;
    } else {
      // Sonogashira cross-coupling sequence: PhI → PhC≡CTMS → PhC≡CH
      // (Sonogashira, Tohda and Hagihara, Tetrahedron Lett. 1975, 16, 4467–4470).
      const species = ['PhI', 'PhC≡CTMS', 'PhC≡CH'];
      const caps = species.map((t, i) => doc.addCaption({
        x: origin.x + i * 140,
        y: origin.y,
        runs: [{ text: t }],
        justify: 'center',
      }));
      const s = emptySel();
      for (const c of caps) s.captions.add(c.id);
      for (let i = 0; i + 1 < caps.length; i++) {
        s.arrows.add(doc.addArrow({
          headStyle: 'full',
          tailStyle: 'none',
          headType: 'solid',
          line: 'solid',
          noGo: false,
          equilibrium: false,
          sweep: 0,
          headLength: 6,
          headWidth: 1.5,
          tail: { x: origin.x + 35 + i * 140, y: origin.y },
          head: { x: origin.x + 105 + i * 140, y: origin.y },
          step: { reactants: [`c${caps[i].id}`], products: [`c${caps[i + 1].id}`], above: [], below: [], manual: true },
        }).id);
      }
      id = makeSmart(doc, m, s, opts.free ? { layout: 'line', free: true } : { layout: 'line' })!;
      if (!opts.free) arrangeSmart(doc, m, id, { layout: 'line' });
    }
  });

  let picked: { slot?: number; step?: number } | undefined;
  const hotLog: (number | null)[] = [];
  const moveLog: [number, number, number][] = [];
  const stepArrowsLog: [number, number, boolean][] = [];
  const resizeLog: [number, number, number][] = [];
  let cleanedCount = 0;
  let pane!: SmartPane;
  const areaRect = opts.area ?? { x1: 0, y1: 0, x2: 1200, y2: 800 };

  const hooks: SmartPaneHooks = {
    doc: () => doc,
    measure: () => m,
    selected: () => id,
    screenRect: (r) => r,
    area: () => areaRect,
    work: () => new DOMRect(areaRect.x1, areaRect.y1, areaRect.x2 - areaRect.x1, areaRect.y2 - areaRect.y1),
    slotRuns: (f, k, parts) => { doc.edit('Slot', () => setSlotRuns(doc, m, f, k, parts)); pane.refresh(); },
    stepRuns: (f, k, part: StepPart, parts) => { doc.edit('Step', () => setStepRuns(doc, m, f, k, part, parts)); pane.refresh(); },
    toStructure: (f, k) => { doc.edit('To Structure', () => slotToHolder(doc, m, f, k)); pane.refresh(); },
    toText: (f, k) => { doc.edit('To Text', () => holderToSlotText(doc, m, f, k)); pane.refresh(); },
    stepToStructure: (f, k, part) => { doc.edit('Step Structure', () => stepToHolder(doc, m, f, k, part)); pane.refresh(); },
    stepToText: (f, k, part) => { doc.edit('Step Text', () => stepHolderToText(doc, m, f, k, part)); pane.refresh(); },
    selectHolder: () => undefined,
    dock: () => undefined,
    add: (f, after, link) => {
      let cap: number | null = null;
      doc.edit('Add Species', () => { cap = insertSlot(doc, m, f, after, 'New Species', link); });
      if (cap !== null) pane.focusCaption(f, cap);
      else pane.refresh();
    },
    remove: (f, k) => { doc.edit('Remove', () => removeSlot(doc, m, f, k)); pane.refresh(); },
    move: (f, from, to) => { moveLog.push([f, from, to]); },
    arrange: (f, patch: Partial<SmartData>) => { doc.edit('Arrange', () => arrangeSmart(doc, m, f, patch)); pane.refresh(); },
    addLoop: (f, join, count) => { doc.edit('Add Loop', () => addLoop(doc, m, f, join, count)); pane.refresh(); },
    removeLoop: (f, lp) => { doc.edit('Remove Loop', () => removeLoop(doc, m, f, lp)); pane.refresh(); },
    addBranch: () => undefined,
    removeBranch: () => undefined,
    reverseStep: (f, k) => { doc.edit('Reverse', () => reverseStep(doc, m, f, k)); pane.refresh(); },
    loopMiddle: (f, lp, parts) => { doc.edit('Center', () => setLoopMiddle(doc, m, f, lp, parts)); pane.refresh(); },
    stepNames: (f, how) => { doc.edit('Step Names', () => setStepNames(doc, m, f, how)); pane.refresh(); },
    format: () => undefined,
    picked: () => picked,
    hot: (_f, slot) => { hotLog.push(slot); },
    cleanUpCycle: (f) => { cleanedCount++; doc.edit('Clean Up', () => cleanUpCycle(doc, m, f)); pane.refresh(); },
    ungroup: () => undefined,
    stepReagentArrows: (f, stepIdx, on) => { stepArrowsLog.push([f, stepIdx, on]); },
    resize: (f, wPt, hPt) => { resizeLog.push([f, wPt, hPt]); },
  };

  pane = new SmartPane(hooks);
  pane.refresh();
  return {
    doc,
    m,
    id,
    pane,
    hotLog,
    moveLog,
    stepArrowsLog,
    resizeLog,
    getCleanedCount: () => cleanedCount,
    setPicked: (next: typeof picked) => { picked = next; pane.refresh(); },
  };
}

describe('Part 1: Option A Species Table, Collapsing, Drag-Reorder, and Cycle Loops', () => {
  it('always places the Species Table beside the scheme, flips left near right edge, collapses to pill, and hides inner collapse when docked', () => {
    const rightCase = createHarness({ boxAt: { x: 820, y: 240 }, area: { x1: 0, y1: 0, x2: 1150, y2: 800 } });
    const elRight = document.querySelector<HTMLElement>('.smart-pane')!;
    expect(elRight.classList.contains('sp-bar-mode')).toBe(false);
    expect(elRight.classList.contains('sp-pane-open')).toBe(true);
    expect(elRight.querySelector('.sp-toolbar')).toBeNull();
    const shapeRight = rightCase.doc.shapes.get(rightCase.id)!;
    const r1Right = Math.min(shapeRight.x1, shapeRight.x2);
    expect(Number.parseInt(elRight.style.left, 10)).toBeLessThan(r1Right);

    // Collapsing standalone folds cleanly into a compact pill › Smart Scheme (never a horizontal bar)
    const foldBtn = elRight.querySelector<HTMLButtonElement>('.sp-pane-head button.sp-fold')!;
    expect(foldBtn).not.toBeNull();
    expect(foldBtn.classList.contains('sp-drawer-toggle')).toBe(false);
    foldBtn.click();
    expect(elRight.classList.contains('folded')).toBe(true);
    expect(elRight.querySelector<HTMLButtonElement>('button.sp-unfold')?.textContent).toBe('› Smart Scheme');
    expect(rightCase.pane.isOutlineOpen).toBe(false);

    // Clicking the compact pill unfolds the Species Table again
    elRight.querySelector<HTMLButtonElement>('button.sp-unfold')!.click();
    expect(elRight.classList.contains('folded')).toBe(false);
    expect(rightCase.pane.isOutlineOpen).toBe(true);

    // Docking into a toolbox body always shows the Species Table and omits the inner collapse button
    rightCase.pane.setOutlineOpen(false);
    const hostBody = document.createElement('div');
    document.body.append(hostBody);
    rightCase.pane.dockInto(hostBody);
    expect(rightCase.pane.isDocked).toBe(true);
    expect(rightCase.pane.isOutlineOpen).toBe(true);
    expect(elRight.querySelector<HTMLElement>('.sp-drawer')!.hidden).toBe(false);
    expect(elRight.querySelector('.sp-pane-head button.sp-fold')).toBeNull();
  });

  it('morphs a wrapped horizontal scheme into Cycle via Settings and exposes split-button footer without Step Labels or Studio', () => {
    const h = createHarness({ free: true });
    const el = document.querySelector<HTMLElement>('.smart-pane')!;
    // Open Settings strip
    el.querySelector<HTMLButtonElement>('[data-sp-act="settings"]')!.click();
    expect(el.querySelector('[data-sp-act="studio"]')).toBeNull();

    // Free scheme offers Tidy to snap to layout
    const tidyBtn = el.querySelector<HTMLButtonElement>('[data-sp-act="tidy"]')!;
    expect(tidyBtn).not.toBeNull();
    tidyBtn.click();
    expect(h.doc.shapes.get(h.id)!.smart!.free).toBeUndefined();

    // Morph horizontal 3-species scheme into a Cycle in one click
    el.querySelector<HTMLButtonElement>('.sp-layout[data-layout="cycle"]')!.click();
    expect(h.doc.shapes.get(h.id)!.smart!.layout).toBe('cycle');
    expect(readSmart(h.doc, h.m, h.id)!.closed).toBe(true);
    // Single split-button in footer: + Step and ▾ (no separate + Loop / + Branch buttons)
    expect(el.querySelector('.sp-foot-left .sp-split-add [data-sp-act="add-step"]')).not.toBeNull();
    expect(el.querySelector('.sp-foot-left .sp-split-add [data-sp-act="add-menu"]')).not.toBeNull();
    expect(el.querySelector('[data-sp-act="add-loop"]')).toBeNull();
    expect(el.querySelector('[data-sp-act="add-branch"]')).toBeNull();
    // ▾ opens Loop… and Off-Cycle Species… only (no duplicate Species)
    el.querySelector<HTMLButtonElement>('[data-sp-act="add-menu"]')!.click();
    const menuLabels = [...document.querySelectorAll<HTMLButtonElement>('.popup-menu button')].map((b) => b.textContent);
    expect(menuLabels).toEqual(['Loop…', 'Off-Cycle Species…']);

    // Cycle Settings strip omits Step Labels select and Studio… button
    document.body.replaceChildren();
    const cyc = createHarness({ cycle: true });
    const cycEl = document.querySelector<HTMLElement>('.smart-pane')!;
    cycEl.querySelector<HTMLButtonElement>('[data-sp-act="settings"]')!.click();
    expect(cycEl.querySelector('select.sp-names')).toBeNull();
    expect(cycEl.querySelector('[data-sp-act="studio"]')).toBeNull();
  });

  it('fixes double tooltip on i, labels cards Species N, and shows bold before/after drop-line indicators during drag-reorder', () => {
    const h = createHarness({ cycle: true });
    const el = document.querySelector<HTMLElement>('.smart-pane')!;

    // 1. No double tooltip on info icon: paneHead has no title; headTitle carries the drag hint title
    const paneHead = el.querySelector<HTMLElement>('.sp-pane-head')!;
    const headTitle = el.querySelector<HTMLElement>('.sp-drawer-title')!;
    const infoBtn = el.querySelector<HTMLElement>('.sp-info')!;
    expect(paneHead.hasAttribute('title')).toBe(false);
    expect(headTitle.title).toContain('Drag');
    expect(infoBtn.closest('[title]')).toBeNull();

    // 2. Cards always say "Species N" (never "Station N")
    const pills = [...el.querySelectorAll<HTMLElement>('.sp-card .sp-card-pill')].map((p) => p.textContent);
    expect(pills).toEqual(['Species 1', 'Species 2', 'Species 3', 'Species 4']);

    // 3. Drag-reorder drop-line indicator (.drop-before / .drop-after) + move effectAllowed/dropEffect
    const cards = [...el.querySelectorAll<HTMLElement>('.sp-cards .sp-card')];
    for (const c of cards) {
      c.getBoundingClientRect = () => new DOMRect(0, 100, 240, 40);
    }
    const dt = { effectAllowed: '', dropEffect: '', setData: () => undefined };
    const makeDrag = (type: string, clientY = 100) => {
      const ev = new Event(type, { bubbles: true, cancelable: true }) as Event & { clientY: number; dataTransfer: typeof dt };
      ev.clientY = clientY;
      ev.dataTransfer = dt;
      return ev;
    };

    // Drag Species 1 (index 0) and hover lower half of Species 3 (index 2, mid = 120) -> .drop-after -> moves to index 2
    cards[0].dispatchEvent(makeDrag('dragstart'));
    expect(dt.effectAllowed).toBe('move');
    cards[2].dispatchEvent(makeDrag('dragover', 135));
    expect(dt.dropEffect).toBe('move');
    expect(cards[2].classList.contains('drop-after')).toBe(true);
    expect(cards[2].classList.contains('drop-before')).toBe(false);
    cards[2].dispatchEvent(makeDrag('drop', 135));
    expect(cards[2].classList.contains('drop-after')).toBe(false);
    expect(h.moveLog).toEqual([[h.id, 0, 2]]);

    // Drag Species 4 (index 3) and hover upper half of Species 2 (index 1, mid = 120) -> .drop-before -> moves to index 1
    cards[3].dispatchEvent(makeDrag('dragstart'));
    cards[1].dispatchEvent(makeDrag('dragover', 105));
    expect(cards[1].classList.contains('drop-before')).toBe(true);
    cards[1].dispatchEvent(makeDrag('drop', 105));
    expect(cards[1].classList.contains('drop-before')).toBe(false);
    expect(h.moveLog).toEqual([[h.id, 0, 2], [h.id, 3, 1]]);

    // dragleave and dragend clear drop marks cleanly
    cards[0].dispatchEvent(makeDrag('dragstart'));
    cards[2].dispatchEvent(makeDrag('dragover', 105));
    expect(cards[2].classList.contains('drop-before')).toBe(true);
    cards[2].dispatchEvent(makeDrag('dragleave'));
    expect(cards[2].classList.contains('drop-before')).toBe(false);
    cards[0].dispatchEvent(makeDrag('dragend'));
  });

  it('edits single-loop Catalyst Center [PdLₙ] and coupled loops inside the Modular Text Pane', () => {
    const h = createHarness({ cycle: true });
    h.pane.setOutlineOpen(true);
    const el = document.querySelector<HTMLElement>('.smart-pane')!;

    // Single-loop Suzuki cycle shows Loop 1 header with inline m0 Catalyst Center field
    const m0 = el.querySelector<HTMLElement>('.sp-rich[data-key="m0"]')!;
    expect(m0).not.toBeNull();
    // Replace center text with Pd(PPh₃)₄ (tetrakis(triphenylphosphine)palladium(0), Coulson, Inorg. Synth. 1972, 13, 121)
    const m0Field = (h.pane as unknown as { fields: Map<string, { select(a: number, b?: number): void; insert(t: string): void; commit(): void; text(): string }> }).fields.get('m0')!;
    m0Field.select(0, m0Field.text().length);
    m0Field.insert('[Pd(PPh3)4]');
    m0Field.commit();
    const midId = loopMiddles(h.doc, h.m, h.id, readSmart(h.doc, h.m, h.id)!)[0]!;
    expect(plainText(h.doc.captions.get(midId)!.runs)).toBe('[Pd(PPh3)4]');

    // Hovering a species row highlights it on the Canvas via hot()
    const slot2 = el.querySelector<HTMLElement>('.sp-slot[data-k="2"]')!;
    slot2.dispatchEvent(new Event('pointerenter'));
    expect(h.hotLog[h.hotLog.length - 1]).toBe(2);

    // Adding a coupled second loop shows Loop 1 and Loop 2 section headers with Remove Loop
    h.doc.edit('Couple Loop', () => addLoop(h.doc, h.m, h.id, { kind: 'share', slot: 0 }, 2));
    h.pane.refresh();
    expect([...el.querySelectorAll('.sp-loop-name')].map((n) => n.textContent)).toEqual(['Loop 1', 'Loop 2']);
    const removeLoopBtn = el.querySelector<HTMLButtonElement>('button[aria-label="Remove Loop 2"]')!;
    expect(removeLoopBtn).not.toBeNull();
    removeLoopBtn.click();
    expect(readSmart(h.doc, h.m, h.id)!.net).toBeUndefined();
  });
});

describe('Part 2: Smart Scheme & Catalytic Cycle Studio', () => {
  const studioOpts = (patch: Partial<GalleryOptions> = {}): GalleryOptions => ({
    anchor: null,
    work: { left: 0, top: 0, right: 960 },
    preview: (p, look) => `<svg xmlns="http://www.w3.org/2000/svg" data-id="${p.id}" data-mid="${p.spec.loops[0]?.middle ?? ''}" data-s0="${p.spec.loops[0]?.stations[0] ?? ''}" data-names="${look?.names ?? 'short'}"/>`,
    selected: 0,
    canConvert: false,
    styleKey: 'studio-test',
    ...patch,
  });

  it('displays the One-Click Wrap contextual banner when a scheme or >=2 structures are selected', async () => {
    // 1. Drawn scheme selected on canvas -> One-Click Wrap button resolves { convert: true }
    const wrapPick = showSmartGallery(studioOpts({ canConvert: true }));
    const bannerWrap = document.querySelector<HTMLButtonElement>('.sg-context-banner [data-sg-act="convert"]')!;
    expect(bannerWrap).not.toBeNull();
    expect(bannerWrap.textContent).toContain('Wrap Selected Scheme as Live Smart Scheme');
    bannerWrap.click();
    expect(await wrapPick).toEqual({ convert: true });

    // 2. Three structures selected -> Quick Wrap into Snake or Catalytic Cycle
    const multiPick = showSmartGallery(studioOpts({ selected: 3 }));
    expect(document.querySelector('.sg-wrap-label')?.textContent).toBe('Wrap 3 Selected Structures Into:');
    document.querySelector<HTMLButtonElement>('.sg-quick-wrap[data-wrap-layout="snake"]')!.click();
    expect(await multiPick).toEqual({ layout: 'snake' });
  });

  it('filters catalytic cycles by category and search query, customizes live preview, and inserts tailored cycle', async () => {
    const got = showSmartGallery(studioOpts({ initialTab: 'cycles' }));
    const el = document.querySelector<HTMLElement>('.smart-gallery.smart-studio')!;
    expect(el).not.toBeNull();

    // Filter to Organometallic -> includes all 11 transition-metal cycles, including Suzuki–Miyaura coupling
    // (Miyaura and Suzuki, Chem. Rev. 1995, 95, 2457–2483; Hartwig, Organotransition Metal Chemistry, 2010)
    el.querySelector<HTMLButtonElement>('.sg-cat[data-cat="organometallic"]')!.click();
    const visibleOrganometallic = [...el.querySelectorAll<HTMLButtonElement>('.sg-card')].filter((c) => !c.hidden);
    expect(visibleOrganometallic).toHaveLength(11);
    expect(visibleOrganometallic.some((c) => c.dataset.cycleId === 'suzuki')).toBe(true);

    // Filter to Photoredox / Dual cycles -> Ni/Ir metallaphotoredox (Zuo et al., Science 2014, 345, 437–440) is visible
    el.querySelector<HTMLButtonElement>('.sg-cat[data-cat="dual"]')!.click();
    const visibleDual = [...el.querySelectorAll<HTMLButtonElement>('.sg-card')].filter((c) => !c.hidden);
    expect(visibleDual.some((c) => c.dataset.cycleId === 'photoredox')).toBe(true);
    expect(visibleDual.some((c) => c.dataset.cycleId === 'wilkinson')).toBe(false);

    // Reset category to All and filter by search query "Wilkinson" (Osborn et al., J. Chem. Soc. A 1966, 1711–1732)
    el.querySelector<HTMLButtonElement>('.sg-cat[data-cat="all"]')!.click();
    const search = el.querySelector<HTMLInputElement>('.sg-search')!;
    search.value = 'wilkinson';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    const visibleSearch = [...el.querySelectorAll<HTMLButtonElement>('.sg-card')].filter((c) => !c.hidden);
    expect(visibleSearch.map((c) => c.dataset.cycleId)).toEqual(['wilkinson']);

    // Clear search, select Suzuki–Miyaura, verify Cycle Center default & rich-text rendering of L_nPd^0
    search.value = '';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    el.querySelector<HTMLButtonElement>('.sg-card[data-cycle-id="suzuki"]')!.click();

    expect(el.querySelector('.sg-cust-centers .sg-cust-field > span')?.textContent).toBe('Cycle Center');
    expect(el.querySelector('.sg-cust-check')?.textContent?.trim()).toBe('Show Incoming & Outgoing Arrows');
    expect(el.querySelector('.sg-fmt-bar')).not.toBeNull();

    const centerField = el.querySelector<HTMLElement>('.sg-cust-center')!;
    expect(centerField.textContent).toBe('Suzuki–Miyaura coupling');

    const station0 = el.querySelector<HTMLElement>('.sg-cust-station[data-loop="0"][data-station="0"]')!;
    // L_nPd^0 renders with real <sub>n</sub> and <sup>0</sup> elements, not raw _ or ^ markup
    // (Miyaura and Suzuki, Chem. Rev. 1995, 95, 2457–2483)
    expect(station0.querySelector('sub')?.textContent).toBe('n');
    expect(station0.querySelector('sup')?.textContent).toBe('0');
    expect(station0.textContent).toBe('LnPd0');

    // Tailor Cycle Center -> [Ni(bpy)], Step Labels -> Full, and Species 1 -> [(bpy)Ni⁰]
    const replaceRichText = (node: HTMLElement, plain: string, supSubText?: string) => {
      node.focus();
      const s = document.getSelection()!;
      s.selectAllChildren(node);
      node.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: plain, bubbles: true, cancelable: true }));
      if (supSubText) {
        const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        let tNode: Node | null;
        while ((tNode = walk.nextNode())) {
          const idx = (tNode.textContent ?? '').indexOf(supSubText);
          if (idx >= 0) {
            s.setBaseAndExtent(tNode, idx, tNode, idx + supSubText.length);
            el.querySelector<HTMLButtonElement>('.sg-fmt-sup')!.click();
            break;
          }
        }
      }
      node.blur();
    };

    // Step Labels select is removed: all templates default cleanly to full expanded step names
    expect(el.querySelector('.sg-cust-names')).toBeNull();

    replaceRichText(centerField, '[Ni(bpy)]');

    const reagentCheck = el.querySelector<HTMLInputElement>('.sg-cust-reagents')!;
    reagentCheck.checked = false;
    reagentCheck.dispatchEvent(new Event('change', { bubbles: true }));

    replaceRichText(station0, '[(bpy)Ni0]', '0');

    // Live SVG preview is fitted cleanly (width/height 100%, object-fit: contain) and reflects customized values
    const previewImg = el.querySelector<HTMLImageElement>('.sg-live-preview img')!;
    expect(previewImg.style.width).toBe('100%');
    expect(previewImg.style.height).toBe('100%');
    expect(previewImg.style.objectFit).toBe('contain');
    expect(decodeURIComponent(previewImg.src)).toContain('data-mid="[Ni(bpy)]"');
    expect(decodeURIComponent(previewImg.src)).toContain('data-s0="[(bpy)Ni^0]"');
    expect(decodeURIComponent(previewImg.src)).toContain('data-names="full"');

    // Insert Cycle → resolves the customized CycleSpec and CycleLook
    el.querySelector<HTMLButtonElement>('[data-sg-act="insert-cycle"]')!.click();
    const result = await got;
    expect(result).toMatchObject({
      customized: true,
      look: { names: 'full', reagentArrows: false },
      cycle: {
        id: 'suzuki',
        spec: {
          loops: [{
            middle: '[Ni(bpy)]',
            stations: ['[(bpy)Ni^0]', 'L_nPd^{II}(Ar)X', 'L_nPd^{II}(Ar)OR', 'L_nPd^{II}(Ar)Ar′'],
          }],
        },
      },
    });
  });

  it('keeps the window inside a narrow window when switching to the wider Catalytic Cycles tab', () => {
    // (jsdom has no layout: give the window the widths app.css sets for each tab, 600 px and 880 px)
    const desc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth')!;
    const iw = innerWidth;
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
      configurable: true,
      get(this: HTMLElement) {
        if (!this.classList.contains('smart-studio')) return 0;
        return this.querySelector('.sg-page[data-sg-page="layouts"]:not([hidden])') ? 600 : 880;
      },
    });
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1000 });
    try {
      void showSmartGallery(studioOpts({ work: { left: 0, top: 0, right: 1000 } }));
      const el = document.querySelector<HTMLElement>('.smart-gallery.smart-studio')!;
      expect(parseFloat(el.style.left)).toBe(200);
      el.querySelector<HTMLButtonElement>('.sg-tab[data-sg-tab="cycles"]')!.click();
      expect(parseFloat(el.style.left) + 880).toBeLessThanOrEqual(1000 - 8);
      el.querySelector<HTMLButtonElement>('.sg-tab[data-sg-tab="layouts"]')!.click();
      expect(parseFloat(el.style.left)).toBe(200);
    } finally {
      Object.defineProperty(HTMLElement.prototype, 'offsetWidth', desc);
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: iw });
    }
  });

  it('inserts a ready-made cycle immediately on double-click', async () => {
    const got = showSmartGallery(studioOpts({ initialTab: 'cycles' }));
    const card = document.querySelector<HTMLButtonElement>('.sg-card[data-cycle-id="wilkinson"]')!;
    card.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(await got).toMatchObject({ cycle: { id: 'wilkinson' } });
  });

  it('assigns Organometallic, Cross-Coupling, Photoredox / Dual, and Alkene & Carbonyl categories accurately', () => {
    // Textbook transition-metal catalytic cycles (Hartwig, Organotransition Metal Chemistry, University Science Books, 2010, Ch. 15–22)
    const ready = CYCLE_PRESETS.filter((p) => p.group !== 'blank');
    expect(ready.every((p) => categoriesOf(p).includes('organometallic'))).toBe(true);
    expect(ready.filter((p) => categoriesOf(p).includes('coupling')).map((p) => p.id)).toEqual([
      'suzuki', 'heck', 'buchwald', 'sonogashira', 'photoredox', 'heck-two', 'ch-two',
    ]);
    expect(ready.filter((p) => categoriesOf(p).includes('alkene')).map((p) => p.id)).toEqual([
      'heck', 'wilkinson', 'metathesis', 'monsanto', 'wacker', 'heck-two',
    ]);
  });
});

describe('Part 3: Tangential Cycle Reagent Arrows, Rotated-Caption Mirroring, Mini-Canvas Hooks, and Ungroup Warning', () => {
  function closestTangentOnCurve(curvePts: Vec[], p: Vec): { pt: Vec; tangent: Vec; dist: number } {
    let bestIdx = 0;
    let bestDist = Infinity;
    curvePts.forEach((q, idx) => {
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < bestDist) { bestDist = d; bestIdx = idx; }
    });
    const prev = curvePts[Math.max(0, bestIdx - 1)];
    const next = curvePts[Math.min(curvePts.length - 1, Math.max(1, bestIdx + 1))];
    return { pt: curvePts[bestIdx], tangent: norm(sub(next, prev)), dist: bestDist };
  }

  it('merges incoming and outgoing cycle reagent arrows tangentially with the primary cycle arrows (dot > 0.99)', () => {
    // Suzuki–Miyaura cycle with 6 incoming/outgoing reagent arrows (Miyaura and Suzuki, Chem. Rev. 1995, 95, 2457–2483)
    const doc = new Doc();
    const m = plainMeasure(doc);
    const suzuki = CYCLE_PRESETS.find((p) => p.id === 'suzuki')!;
    expect(suzuki.spec.loops[0].middle).toBe('Suzuki–Miyaura coupling');

    let frameId = 0;
    doc.edit('cycle', () => {
      const made = buildCycle(doc, m, suzuki.spec, { names: 'short', reagentArrows: true }, { x: 300, y: 300 });
      const s = emptySel();
      for (const c of made.captions) s.captions.add(c);
      for (const r of made.arrows) s.arrows.add(r);
      frameId = makeSmart(doc, m, s, { layout: 'cycle', reagentArrows: true })!;
    });

    const assertTangentialMerge = () => {
      const smalls = [...doc.arrows.values()].filter((r) => r.reagentFor !== undefined);
      expect(smalls.length).toBe(6);
      for (const small of smalls) {
        const main = doc.arrows.get(small.reagentFor!)!;
        const mainPts = arrowPoints(main, 240);
        const smallPts = arrowPoints(small, 120);
        const headHit = closestTangentOnCurve(mainPts, small.head);
        const tailHit = closestTangentOnCurve(mainPts, small.tail);
        const incoming = headHit.dist < tailHit.dist;
        if (incoming) {
          const reagentTanAtHead = norm(sub(smallPts[smallPts.length - 1], smallPts[smallPts.length - 2]));
          expect(headHit.dist).toBeLessThan(0.5);
          expect(dot(reagentTanAtHead, headHit.tangent)).toBeGreaterThan(0.99);
        } else {
          const reagentTanAtTail = norm(sub(smallPts[1], smallPts[0]));
          expect(tailHit.dist).toBeLessThan(0.5);
          expect(dot(reagentTanAtTail, tailHit.tangent)).toBeGreaterThan(0.99);
        }
      }
    };

    assertTangentialMerge();

    // Also verify tangential merge is preserved after dragging a species (refitCycle) and Clean Up Cycle
    doc.beforeCommit = (before) => refitSmart(doc, before, m);
    const read0 = readSmart(doc, m, frameId)!;
    const topCap = read0.slots[0].caption!;
    doc.edit('drag', () => {
      const c = doc.captions.get(topCap)!;
      doc.updateCaption(topCap, { x: c.x, y: c.y - 35 });
    });
    assertTangentialMerge();

    doc.edit('cleanup', () => { cleanUpCycle(doc, m, frameId); });
    assertTangentialMerge();
  });

  it('keeps vertical (±90°) and obliquely rotated captions centered at exact f(mid) on Flip Horizontal', () => {
    const doc = new Doc();
    const baseM = plainMeasure(doc);
    const rotMeasure: Measure = {
      atomBoxes: (a) => baseM.atomBoxes(a),
      captionBox: (c) => {
        const unrot = baseM.captionBox({ ...c, rot: undefined });
        if (!c.rot) return unrot;
        const corners = turnedCorners(unrot, { x: c.x, y: c.y }, c.rot);
        return {
          x1: Math.min(...corners.map((p) => p.x)),
          y1: Math.min(...corners.map((p) => p.y)),
          x2: Math.max(...corners.map((p) => p.x)),
          y2: Math.max(...corners.map((p) => p.y)),
        };
      },
    };

    let vertId = 0;
    let tiltId = 0;
    doc.edit('add', () => {
      // Gibbs free energy of activation axis title ΔG‡ (IUPAC Gold Book, 2nd ed., 1997)
      vertId = doc.addCaption({ x: 80, y: 220, runs: [{ text: 'ΔG‡ (kcal/mol)' }], justify: 'left', rot: -90 }).id;
      tiltId = doc.addCaption({ x: 140, y: 150, runs: [{ text: 'k_obs' }], justify: 'left', rot: -30 }).id;
    });

    const boxCenter = (r: Rect): Vec => ({ x: (r.x1 + r.x2) / 2, y: (r.y1 + r.y2) / 2 });
    const vertMidBefore = boxCenter(rotMeasure.captionBox(doc.captions.get(vertId)!));
    const tiltMidBefore = boxCenter(rotMeasure.captionBox(doc.captions.get(tiltId)!));

    const f = mirrorX(200);
    const s = emptySel();
    s.captions.add(vertId).add(tiltId);
    const snap = snapshot(doc, s, rotMeasure);
    doc.edit('Flip Horizontal', () => transform(doc, snap, f, true));

    const vertAfter = doc.captions.get(vertId)!;
    expect(vertAfter.rot).toBe(-90);
    const vertMidAfter = boxCenter(rotMeasure.captionBox(vertAfter));
    expect(vertMidAfter.x).toBeCloseTo(f(vertMidBefore).x, 6);
    expect(vertMidAfter.y).toBeCloseTo(f(vertMidBefore).y, 6);

    const tiltAfter = doc.captions.get(tiltId)!;
    expect(tiltAfter.rot).toBe(30);
    const tiltMidAfter = boxCenter(rotMeasure.captionBox(tiltAfter));
    expect(tiltMidAfter.x).toBeCloseTo(f(tiltMidBefore).x, 6);
    expect(tiltMidAfter.y).toBeCloseTo(f(tiltMidBefore).y, 6);
  });

  it('hides layout switcher on cycles, prevents Style button clipping, wires mini-canvas hooks with shortened Edit…, and confirms before ungrouping', async () => {
    // 1. Cycle omits div.sp-layouts; Line scheme shows div.sp-layouts in Settings; Style button never clips
    createHarness({ cycle: true });
    document.querySelector<HTMLButtonElement>('.smart-pane [data-sp-act="settings"]')!.click();
    expect(document.querySelector<HTMLElement>('.smart-pane .sp-layouts')).toBeNull();
    const styleBtn = document.querySelector<HTMLButtonElement>('.smart-pane [data-sp-act="format"]')!;
    expect(['none', '0 0 auto']).toContain(styleBtn.style.flex);
    expect(styleBtn.style.whiteSpace).toBe('nowrap');
    expect(styleBtn.style.overflow).toBe('visible');

    document.body.replaceChildren();
    const lin = createHarness({ cycle: false });
    document.querySelector<HTMLButtonElement>('.smart-pane [data-sp-act="settings"]')!.click();
    expect(document.querySelector<HTMLElement>('.smart-pane .sp-layouts')!.hidden).toBe(false);

    // 2. Mini-canvas structure hooks (drawStructure & drawStepStructure) + shortened Edit… + switching back to text (Aa Text)
    document.body.replaceChildren();
    const doc = lin.doc;
    const m = lin.m;
    const id = lin.id;
    const drawnSlots: [number, number][] = [];
    const drawnSteps: [number, number, 'above' | 'below'][] = [];
    let ungrouped = 0;
    let picked: { slot?: number; step?: number } | undefined = { slot: 0 };
    let pane!: SmartPane;
    pane = new SmartPane({
      doc: () => doc,
      measure: () => m,
      selected: () => id,
      screenRect: (r) => r,
      area: () => ({ x1: 0, y1: 0, x2: 1200, y2: 800 }),
      work: () => new DOMRect(0, 0, 1200, 800),
      slotRuns: (f, k, parts) => { doc.edit('Slot', () => setSlotRuns(doc, m, f, k, parts)); pane.refresh(); },
      stepRuns: (f, k, part, parts) => { doc.edit('Step', () => setStepRuns(doc, m, f, k, part, parts)); pane.refresh(); },
      toStructure: () => { throw new Error('should call drawStructure instead of creating a placeholder box'); },
      toText: (f, k) => { doc.edit('To Text', () => holderToSlotText(doc, m, f, k)); pane.refresh(); },
      stepToStructure: () => { throw new Error('should call drawStepStructure instead of creating a placeholder box'); },
      stepToText: (f, k, part) => { doc.edit('Step Text', () => stepHolderToText(doc, m, f, k, part)); pane.refresh(); },
      drawStructure: (f, slot) => { drawnSlots.push([f, slot]); },
      drawStepStructure: (f, step, part) => { drawnSteps.push([f, step, part]); },
      selectHolder: () => undefined,
      dock: () => undefined,
      add: () => undefined,
      remove: () => undefined,
      move: () => undefined,
      arrange: () => undefined,
      addLoop: () => undefined,
      removeLoop: () => undefined,
      addBranch: () => undefined,
      removeBranch: () => undefined,
      reverseStep: () => undefined,
      loopMiddle: () => undefined,
      stepNames: () => undefined,
      format: () => undefined,
      picked: () => picked,
      cleanUpCycle: () => undefined,
      ungroup: () => { ungrouped++; },
    });
    pane.refresh();

    // Clicking Draw… in Card 1 calls drawStructure without creating a placeholder box
    document.querySelector<HTMLButtonElement>('.sp-card[data-k="0"] [data-sp-act="draw-struct"]')!.click();
    expect(drawnSlots).toEqual([[id, 0]]);
    expect(readSmart(doc, m, id)!.slots[0].holder).toBeUndefined();

    // Put a 2-D structure into slot 0 and verify shortened Edit… button + Aa Text switch back to text
    doc.edit('Put Structure', () => {
      const a1 = doc.addAtom(100, 100, 6), a2 = doc.addAtom(114, 100, 6);
      doc.addBond(a1.id, a2.id, 1);
      expect(setSlotStructure(doc, m, id, 0, [a1.id, a2.id])).toBe(true);
    });
    pane.refresh();
    const editSlotBtn = document.querySelector<HTMLButtonElement>('.sp-card[data-k="0"] [data-sp-act="draw-struct"]')!;
    expect(editSlotBtn.textContent).toBe('Edit…');
    expect(editSlotBtn.getAttribute('aria-label')).toBe('Edit this species in the structure editor');
    editSlotBtn.click();
    expect(drawnSlots).toEqual([[id, 0], [id, 0]]);
    document.querySelector<HTMLButtonElement>('.sp-card[data-k="0"] [data-sp-act="slot-text"]')!.click();
    expect(readSmart(doc, m, id)!.slots[0].caption).toBeDefined();

    // Step reagent structure hook + shortened Edit… + switching back to text
    picked = { step: 0 };
    pane.refresh();
    document.querySelector<HTMLButtonElement>('.sp-step[data-step="0"] [data-sp-act="draw-step-struct"]')!.click();
    expect(drawnSteps).toEqual([[id, 0, 'above']]);
    doc.edit('Put Reagent Structure', () => {
      const a1 = doc.addAtom(150, 80, 6), a2 = doc.addAtom(164, 80, 8);
      doc.addBond(a1.id, a2.id, 2);
      expect(setStepStructure(doc, m, id, 0, 'above', [a1.id, a2.id])).toBe(true);
    });
    pane.refresh();
    expect(stepPartKind(doc, readSmart(doc, m, id)!.links[0], 'above')).toBe('structure');
    const editStepBtn = document.querySelector<HTMLButtonElement>('.sp-step[data-step="0"] [data-sp-act="draw-step-struct"]')!;
    expect(editStepBtn.textContent).toBe('Edit…');
    expect(editStepBtn.getAttribute('aria-label')).toContain('Edit the 2-D structure');
    document.querySelector<HTMLButtonElement>('.sp-step[data-step="0"] [data-sp-act="step-text"]')!.click();
    expect(stepPartKind(doc, readSmart(doc, m, id)!.links[0], 'above')).toBe('text');

    // 3. Ungroup warning confirmation dialog (Cancel keeps scheme; Ungroup confirms)
    document.querySelector<HTMLButtonElement>('.sp-foot [data-sp-act="ungroup"]')!.click();
    let dlg = document.querySelector<HTMLDialogElement>('dialog.ask')!;
    expect(dlg).not.toBeNull();
    expect(dlg.querySelector('h2')?.textContent).toBe('Ungroup Smart Scheme');
    // Cancel leaves ungrouped === 0
    [...dlg.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')!.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(ungrouped).toBe(0);

    // Clicking Ungroup in confirmation dialog calls hooks.ungroup(id)
    document.querySelector<HTMLButtonElement>('.sp-foot [data-sp-act="ungroup"]')!.click();
    dlg = document.querySelector<HTMLDialogElement>('dialog.ask')!;
    [...dlg.querySelectorAll('button')].find((b) => b.textContent === 'Ungroup')!.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(ungrouped).toBe(1);
  });

  it('renders Option A Collapsible Step Cards with Size controls (px/mm/in), per-step Arrows toggle, Species N pills, and single split-button footer', () => {
    // Suzuki–Miyaura catalytic cycle (Miyaura and Suzuki, Chem. Rev. 1995, 95, 2457–2483): 4 Pd species, 4 steps
    const h = createHarness({ cycle: true });
    const el = document.querySelector<HTMLElement>('.smart-pane')!;

    // 1. Clean Header + Collapsible ⚙ Settings Strip (Size row in px/mm/in, Cycle Center, Counterclockwise; no global Arrows, no Step Labels, no Studio)
    expect(el.querySelector('.sp-pane-head .sp-drawer-title')?.textContent).toBe('Catalytic Cycle');
    expect(el.querySelector('.sp-pane-head .sp-step-count')?.textContent).toBe('4 steps');
    const settingsBtn = el.querySelector<HTMLButtonElement>('[data-sp-act="settings"]')!;
    const settingsStrip = el.querySelector<HTMLElement>('.sp-settings-strip')!;
    expect(settingsBtn.getAttribute('aria-expanded')).toBe('false');
    expect(settingsStrip.hidden).toBe(true);

    settingsBtn.click();
    expect(el.querySelector<HTMLButtonElement>('[data-sp-act="settings"]')!.getAttribute('aria-expanded')).toBe('true');
    const openStrip = el.querySelector<HTMLElement>('.sp-settings-strip')!;
    expect(openStrip.hidden).toBe(false);
    expect(openStrip.querySelector('.sp-rich[data-key="m0"]')).not.toBeNull();
    expect(openStrip.textContent).toContain('Cycle Center');
    expect(openStrip.textContent).toContain('Counterclockwise');
    expect(openStrip.textContent).not.toContain('Show Incoming & Outgoing Arrows');
    expect(openStrip.querySelector('select.sp-names')).toBeNull();
    expect(openStrip.querySelector('[data-sp-act="studio"]')).toBeNull();
    expect(openStrip.querySelector('[data-sp-act="format"]')).not.toBeNull();
    expect(openStrip.querySelector('[data-sp-act="tidy"]')).not.toBeNull();

    // Physical Size controls (px / mm / in): switching unit reformats without resizing; editing W maintains aspect ratio and calls resize(id, wPt, hPt)
    const sizeW = openStrip.querySelector<HTMLInputElement>('.sp-size-w')!;
    const sizeH = openStrip.querySelector<HTMLInputElement>('.sp-size-h')!;
    const sizeUnitSel = openStrip.querySelector<HTMLSelectElement>('.sp-size-unit')!;
    expect(sizeW).not.toBeNull();
    expect(sizeH).not.toBeNull();
    expect([...sizeUnitSel.options].map((o) => o.value)).toEqual(['px', 'mm', 'in']);
    const box = h.doc.shapes.get(h.id)!;
    const origW = Math.abs(box.x2 - box.x1);
    const origH = Math.abs(box.y2 - box.y1);

    // Switch to mm -> reformats cleanly without firing resize
    sizeUnitSel.value = 'mm';
    sizeUnitSel.dispatchEvent(new Event('change', { bubbles: true }));
    expect(h.resizeLog).toHaveLength(0);
    expect(Number(sizeW.value)).toBeCloseTo((origW * 25.4) / 72, 1);

    // Switch to px -> reformats cleanly without firing resize
    sizeUnitSel.value = 'px';
    sizeUnitSel.dispatchEvent(new Event('change', { bubbles: true }));
    expect(h.resizeLog).toHaveLength(0);
    expect(Number(sizeW.value)).toBe(Math.round(origW / 0.75));

    // Switch back to in and edit width to 4 in (288 pt) -> preserves aspect ratio and calls resize(id, 288, hPt)
    sizeUnitSel.value = 'in';
    sizeUnitSel.dispatchEvent(new Event('change', { bubbles: true }));
    sizeW.value = '4';
    sizeW.dispatchEvent(new Event('change', { bubbles: true }));
    expect(h.resizeLog).toHaveLength(1);
    expect(h.resizeLog[0][0]).toBe(h.id);
    expect(h.resizeLog[0][1]).toBeCloseTo(288, 4);
    expect(h.resizeLog[0][2]).toBeCloseTo(288 * (origH / origW), 4);

    // 2. Collapsible Step Cards (`ol.sp-list.sp-cards`) with Species N pill & independent per-step Arrows toggle
    const cards = [...el.querySelectorAll<HTMLElement>('.sp-cards .sp-card')];
    expect(cards).toHaveLength(4);
    expect(cards[0].classList.contains('is-expanded')).toBe(true);
    expect(cards[0].querySelector<HTMLElement>('.sp-card-summary')!.hidden).toBe(true);
    expect(cards[0].querySelector<HTMLElement>('.sp-card-body')!.hidden).toBe(false);
    expect(cards[0].querySelector('.sp-card-pill')?.textContent).toBe('Species 1');
    expect(cards[0].querySelector('.sp-card-step-head > span')?.textContent).toBe('Step 1 → 2');
    const step0Arrows = cards[0].querySelector<HTMLInputElement>('.sp-step-arrows-toggle input[type="checkbox"]')!;
    expect(step0Arrows).not.toBeNull();
    expect(step0Arrows.checked).toBe(true);
    step0Arrows.checked = false;
    step0Arrows.dispatchEvent(new Event('change', { bubbles: true }));
    expect(h.stepArrowsLog).toEqual([[h.id, 0, false]]);
    expect([...cards[0].querySelectorAll('.sp-part-tag')].map((t) => t.textContent)).toEqual(['Label', '↗ Enters', '↘ Leaves']);

    // Cards 1..3 start collapsed with rich species runs and muted step summaries (OA / LE / TM / RE)
    expect(cards[1].classList.contains('is-collapsed')).toBe(true);
    expect(cards[1].querySelector<HTMLElement>('.sp-card-summary')!.hidden).toBe(false);
    expect(cards[1].querySelector<HTMLElement>('.sp-card-body')!.hidden).toBe(true);
    expect(cards[1].querySelector('.sp-card-species sup')?.textContent).toBe('II');
    expect(cards[1].querySelector('.sp-card-step-sum')?.textContent).toContain('LE');

    // Clicking a collapsed card expands it and focuses its Species RichField
    cards[2].querySelector<HTMLElement>('.sp-card-summary')!.click();
    expect(cards[0].classList.contains('is-collapsed')).toBe(true);
    expect(cards[2].classList.contains('is-expanded')).toBe(true);
    expect(cards[2].querySelector<HTMLElement>('.sp-card-body')!.hidden).toBe(false);
    expect(cards[2].querySelector('.sp-card-pill')?.textContent).toBe('Species 3');
    expect(cards[2].querySelector('.sp-card-step-head > span')?.textContent).toBe('Step 3 → 4');
    expect((document.activeElement as HTMLElement | null)?.dataset.key).toBe('s2');

    // 3. Clean Footer: single split-button (+ Step | ▾) on left; Ungroup… on right
    expect(el.querySelector('.sp-foot-left .sp-split-add [data-sp-act="add-step"]')).not.toBeNull();
    expect(el.querySelector('.sp-foot-left .sp-split-add [data-sp-act="add-menu"]')).not.toBeNull();
    expect(el.querySelector('.sp-foot-left [data-sp-act="add-loop"]')).toBeNull();
    expect(el.querySelector('.sp-foot-left [data-sp-act="add-branch"]')).toBeNull();
    expect(el.querySelector('.sp-foot-right [data-sp-act="ungroup"]')?.textContent).toBe('Ungroup…');
  });
});
