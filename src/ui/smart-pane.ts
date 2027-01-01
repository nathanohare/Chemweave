// The Smart Scheme Species Table pane: Option A Collapsible Step Cards with a clean header,
// collapsible Settings strip (including physical size in px/mm/in), per-step reagent arrow
// toggles, drag-reorder drop indicators, and a single split-button footer.

import { radioGroup } from './radio-keys';
import type { Doc, TextRun } from '../model';
import type { Rect } from '../geom';
import { shapeRect } from '../objects';
import { besideSpot } from './beside';
import type { Measure } from '../editor/arrange';
import {
  canRemoveSlot,
  layoutFits,
  loopMiddles,
  readSmart,
  slotName,
  smartIsFree,
  smartLayoutOf,
  stepHolder,
  stepPartKind,
  SMART_LAYOUTS,
  type LoopJoin,
  type SmartData,
  type SmartLayout,
  type SmartLink,
  type SmartRead,
  type StepPart,
  type TextPart,
} from '../chem/smart-scheme';
import { askLoop, askBranch } from './smart-loop-pop';
import { RichField } from './rich-field';
import { SYMBOLS } from './symbol-list';
import { dropTarget, type BoxPlace } from './toolboxes';
import { PIN_ICON, PINNED_ICON } from './float-box';
import { formatDefaults, type SmartFormat } from '../chem/smart-format';
import { toggleSmartFormat } from './smart-format-pop';
import { popupMenu } from './popup-menu';
import { infoIcon, setInfo } from './info-tip';
import { askChoice } from './ask';
import { dragPress } from './drag-press';
import { unsavableNote } from '../richtext';

export interface SmartPaneHooks {
  doc(): Doc;
  measure(): Measure;
  /** The Smart Scheme selected (its frame), or null. */
  selected(): number | null;
  /** Where a box on the page is on the screen (CSS pixels, the window's coordinates). */
  screenRect(r: Rect): Rect;
  /** Where the drawing shows on the screen (the pane keeps inside it). */
  area(): Rect;
  /** What floats over the drawing (the Style panel, the Drawing Tools), for the list to stay clear of. */
  taken?(): Rect[];
  slotRuns(id: number, k: number, parts: TextPart[]): void;
  stepRuns(id: number, k: number, part: StepPart, parts: TextPart[]): void;
  /** Make species k a dashed box to draw or paste its structure in. */
  toStructure(id: number, k: number): void;
  /** Make species k's dashed box or structure a text label again. */
  toText(id: number, k: number): void;
  /** Make what joins or leaves at step k (above or below its arrow) a dashed box for a structure. */
  stepToStructure(id: number, k: number, part: 'above' | 'below'): void;
  /** Make a step's dashed reagent box or structure text again. */
  stepToText(id: number, k: number, part: 'above' | 'below'): void;
  /** Open the mini-canvas structure dialog to draw or edit species `slot`. */
  drawStructure?(id: number, slot: number): void;
  /** Open the mini-canvas structure dialog to draw or edit what joins or leaves at `step` (`above` or `below`). */
  drawStepStructure?(id: number, step: number, part: 'above' | 'below'): void;
  /** Select a dashed species box on the page (a paste then goes into it). */
  selectHolder(shape: number): void;
  /** Make the list a toolbox at this place (a dock, or floating where it was dropped); null: float it beside the scheme again. */
  dock(where: Partial<BoxPlace> | null): void;
  /** The drawing area (its edges dock toolboxes), on the screen. */
  work(): DOMRect;
  /** Add a species after slot `after` (in a cycle of several loops: on step `link`). */
  add(id: number, after: number, link?: number): void;
  remove(id: number, k: number): void;
  move(id: number, from: number, to: number): void;
  arrange(id: number, patch: Partial<SmartData>): void;
  /** Add a loop of `count` new species to a cycle, joined as `join` says. */
  addLoop(id: number, join: LoopJoin, count: number): void;
  /** Take loop `loop` (not the first) out of a cycle. */
  removeLoop(id: number, loop: number): void;
  /** Add a species off the cycle at slot `k` (coming in, going out, or in equilibrium with it), or a branch off a scheme in a line. */
  addBranch(id: number, k: number, dir: 'in' | 'out' | 'both'): void;
  /** Take branch `run` (not the main route) out of a scheme that branches. */
  removeBranch(id: number, run: number): void;
  /** Reverse step `k` (a branch that led away leads in, and back). */
  reverseStep(id: number, k: number): void;
  /** Write the middle of loop `loop` (the catalyst's name). */
  loopMiddle(id: number, loop: number, parts: TextPart[]): void;
  /** Write every step name the cycle knows short (OA) or in full (oxidative addition). */
  stepNames(id: number, how: 'short' | 'full'): void;
  /** Give the scheme its own font, text sizes, arrows and spacing (undefined: the drawing style's). */
  format(id: number, fmt: SmartFormat | undefined): void;
  /** The species or step of the scheme that is selected on the page (its row is marked). */
  picked?(): { slot?: number; step?: number } | undefined;
  /** The species or step under a press on the drawing (one selected already and clicked again opens its card again). */
  partAt?(e: PointerEvent): { slot?: number; step?: number } | undefined;
  /** Floating: tuck the card into a compact pill while editing a bond, atom or arrow inside the scheme on the page. */
  tucked?(): boolean;
  /** The row the cursor is in (its species is marked on the page); null: none. */
  hot?(id: number, slot: number | null): void;
  /** Clean Up Cycle: the cycle's species onto one ellipse, its arrows along it. */
  cleanUpCycle(id: number): void;
  ungroup(id: number): void;
  /** The drawing's Undo (redo false) or Redo, from a row with nothing typed of its own to take back. */
  history?(redo: boolean): void;
  /** Open the Smart Scheme Studio / Templates dialog for scheme `id`. */
  openStudio?(id: number): void;
  /** Show or hide incoming & outgoing reagent arrows for step `stepIdx` independently. */
  stepReagentArrows?(id: number, stepIdx: number, on: boolean): void;
  /** Resize the Smart Scheme frame and contents to physical dimensions in points. */
  resize?(id: number, wPt: number, hPt: number): void;
}

export const SMART_LAYOUT_ICONS: Record<SmartLayout, string> = {
  line: '<rect x="2" y="9" width="5" height="5"/><rect x="11" y="9" width="5" height="5"/><rect x="20" y="9" width="5" height="5"/><path d="M7.5 11.5h3M16.5 11.5h3" fill="none"/>',
  rows: '<rect x="3" y="4" width="5" height="5"/><rect x="12" y="4" width="5" height="5"/><rect x="3" y="14" width="5" height="5"/><rect x="12" y="14" width="5" height="5"/><path d="M8.5 6.5h3M8.5 16.5h3" fill="none"/>',
  snake: '<rect x="3" y="4" width="5" height="5"/><rect x="14" y="4" width="5" height="5"/><rect x="14" y="14" width="5" height="5"/><rect x="3" y="14" width="5" height="5"/><path d="M8.5 6.5h5M16.5 9.5v4M13.5 16.5h-5" fill="none"/>',
  down: '<rect x="11" y="1.5" width="5" height="5"/><rect x="11" y="9.5" width="5" height="5"/><rect x="11" y="17.5" width="5" height="5"/><path d="M13.5 6.5v3M13.5 14.5v3" fill="none"/>',
  tree: '<rect x="2.5" y="9.5" width="5" height="5"/><rect x="19.5" y="2.5" width="5" height="5"/><rect x="19.5" y="16.5" width="5" height="5"/><path d="M8 11l11-4.5M8 13l11 4.5" fill="none"/>',
  cycle: '<rect x="11" y="1.5" width="5" height="5"/><rect x="19.5" y="9.5" width="5" height="5"/><rect x="11" y="17.5" width="5" height="5"/><rect x="2.5" y="9.5" width="5" height="5"/><circle cx="13.5" cy="12" r="7.5" fill="none" stroke-dasharray="2 2"/>',
};

type SmartSizeUnit = 'px' | 'mm' | 'in';

/** Chosen physical size unit for the Smart Scheme Settings Size row (remembered across refreshes). */
let sizeUnit: SmartSizeUnit = 'in';

const smartPtToUnit = (pt: number, unit: SmartSizeUnit): number =>
  unit === 'in' ? pt / 72 : unit === 'mm' ? (pt * 25.4) / 72 : pt / 0.75;

const smartUnitToPt = (val: number, unit: SmartSizeUnit): number =>
  unit === 'in' ? val * 72 : unit === 'mm' ? (val * 72) / 25.4 : val * 0.75;

const formatSmartSize = (pt: number, unit: SmartSizeUnit): string =>
  unit === 'px'
    ? String(Math.round(smartPtToUnit(pt, unit)))
    : unit === 'mm'
      ? (Math.round(smartPtToUnit(pt, unit) * 10) / 10).toString()
      : (Math.round(smartPtToUnit(pt, unit) * 100) / 100).toString();

/** Chemical interpretation of what is typed in the rows (remembered between uses). */
let chemOn = (() => { try { return localStorage.getItem('smartPaneChem') !== 'off'; } catch { return true; } })();

/** Caption runs as the pieces a row shows. */
const runParts = (runs: TextRun[]): TextPart[] => runs.map((r) => ({
  text: r.text,
  ...(r.sub ? { sub: true } : r.sup ? { sup: true } : {}),
  ...(r.bold ? { bold: true } : {}),
  ...(r.italic ? { italic: true } : {}),
  ...(r.underline ? { underline: true } : {}),
}));

/** The first text box of a step's conditions above or below its arrow (or its name inside a cycle), as pieces. */
function stepParts(doc: Doc, l: SmartLink, part: StepPart): TextPart[] {
  const it = l[part].find((x) => x.caption !== undefined);
  const c = it ? doc.captions.get(it.caption!) : undefined;
  return c ? runParts(c.runs) : [];
}

const HEXAGON = '<svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5 L13.6 4.75 L13.6 11.25 L8 14.5 L2.4 11.25 L2.4 4.75 Z" fill="none" stroke="currentColor" stroke-width="1.35"/></svg>';
const GEAR_ICON = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><circle cx="8" cy="8" r="2.1"/><path d="M8 1.6v1.8M8 12.6v1.8M1.6 8h1.8M12.6 8h1.8M3.5 3.5l1.3 1.3M11.2 11.2l1.3 1.3M3.5 12.5l1.3-1.3M11.2 4.8l1.3-1.3" stroke-linecap="round"/><circle cx="8" cy="8" r="4.6"/></svg>';
const TIDY_ICON = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><path d="M8 1.8l1.4 3.4L12.8 6.6 9.4 8 8 11.4 6.6 8 3.2 6.6 6.6 5.2Z" stroke-linejoin="round"/><path d="M12.6 10.6l.6 1.5 1.5.6-1.5.6-.6 1.5-.6-1.5-1.5-.6 1.5-.6Z" stroke-linejoin="round"/></svg>';

/** What a control is, to find the one drawn in its place: its kind, and its key, name or label. */
const controlSig = (e: Element): string =>
  `${e.tagName}|${(e as HTMLInputElement).type ?? ''}|${(e as HTMLElement).dataset?.key ?? ''}|${e.getAttribute('name') ?? ''}|${e.getAttribute('aria-label') ?? e.getAttribute('title') ?? ''}`;

/** A control's kind and which of the pane's controls of that kind it is. */
function controlMark(root: HTMLElement, e: HTMLElement): { sig: string; i: number } {
  const sig = controlSig(e);
  return { sig, i: [...root.querySelectorAll(e.tagName)].filter((x) => controlSig(x) === sig).indexOf(e) };
}

/** The control in the pane drawn again that takes the place of the one marked (controlMark). */
function findControl(root: HTMLElement, m: { sig: string; i: number }): HTMLElement | null {
  const tag = m.sig.slice(0, m.sig.indexOf('|'));
  const same = [...root.querySelectorAll<HTMLElement>(tag)].filter((x) => controlSig(x) === m.sig);
  return same[Math.max(0, m.i)] ?? same[0] ?? null;
}

/** An input that is typed in (a number or text box), not a tick box or other button-like input. */
const typedIn = (e: HTMLElement): boolean =>
  e instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image'].includes(e.type);

export class SmartPane {
  private el: HTMLDivElement;
  private shown: number | null = null;
  /** What the rows were drawn from, so they are drawn again only when the scheme changes. */
  private drawnFor = '';
  private dragFrom: number | null = null;
  /** The row last typed in (the formatting bar works on it), by its key. */
  private active: RichField | null = null;
  private activeKey = '';
  private fields = new Map<string, RichField>();
  /** The scheme's make-up when the rows were drawn (its members and layout), and what each row stands for. */
  private drawnShape = '';
  private rowOf = new Map<string, string>();
  private bar: HTMLDivElement | null = null;
  private formatBarEl: HTMLDivElement | null = null;
  private symbols = false;
  private folded = false;
  private settingsOpen = false;
  private expandedSlot = 0;
  private lastExpandedScheme: number | null = null;
  private untuckedFor: number | null = null;
  private lastPickedSig = '';
  /** The selection on the page whose card was last opened (markPicked). */
  private openedFor = '';
  /** The drawing's version when the rows were drawn. */
  private drawnVersion = -1;
  /** A press on the pane that isn't over yet: rows drawn again under it would lose its click. */
  private pressed = false;
  /** The control that last took the focus here. Until the focus has settled after it leaves, the rows stay as they are. */
  private focusAt: Element | null = null;
  private settling = false;
  /** The "i" by the title: kept when the rows are drawn again, so its open tip is too. */
  private info: HTMLElement | null = null;
  /** The species a row changes places with, whether a species ends its route, and whether it can be removed. */
  private beside: (k: number, d: 1 | -1) => number | undefined = () => undefined;
  private ends: (k: number) => boolean = () => false;
  private removable: (k: number) => boolean = () => false;
  /** Docked: the toolbox body it shows in (it is then there whether or not a scheme is selected). */
  private host: HTMLElement | null = null;

  get isDocked(): boolean { return this.host !== null; }

  get isOutlineOpen(): boolean { return this.host !== null || !this.folded; }

  /** Collapse to a compact pill (`false`) or expand the Species Table (`true`) when floating. */
  setOutlineOpen(on: boolean): void {
    if (this.host !== null) return;
    const wantFolded = !on;
    if (this.folded === wantFolded) return;
    this.folded = wantFolded;
    if (this.folded) this.symbols = false;
    if (this.shown !== null) {
      this.render(this.shown);
      this.markPicked();
      this.place();
    }
  }

  /** Show the list in a toolbox's body instead of beside the scheme. */
  dockInto(body: HTMLElement): void {
    this.host = body;
    body.append(this.el);
    this.el.classList.add('docked');
    this.el.style.left = this.el.style.top = '';
    this.shown = null;
    this.drawnFor = '';
    this.refresh();
  }

  /** Back to floating beside the selected scheme. */
  float(): void {
    this.host = null;
    this.el.classList.remove('docked');
    document.body.append(this.el);
    this.shown = null;
    this.drawnFor = '';
    this.el.hidden = true;
    this.refresh();
  }

  /** Docked with no scheme selected: what the list is for. */
  private showEmpty(): void {
    if (this.drawnFor === 'empty') return;
    this.shown = null;
    this.untuckedFor = null;
    this.drawnFor = 'empty';
    this.el.hidden = false;
    this.el.classList.remove('folded', 'tucked', 'sp-pane-open');
    const p = document.createElement('p');
    p.className = 'sp-note sp-empty';
    p.textContent = 'Select a Smart Scheme to list its species and steps here.';
    const head = document.createElement('div');
    head.className = 'sp-head';
    const title = Object.assign(document.createElement('span'), {
      className: 'sp-title',
      textContent: 'Smart Scheme',
      title: 'Drag to another edge of the drawing to dock this list there, or off the edge to float it',
    });
    head.append(title);
    this.wireDrag(head);
    this.el.replaceChildren(head, p);
    this.el.classList.add('sp-none');
  }

  constructor(private hooks: SmartPaneHooks) {
    this.el = document.createElement('div');
    this.el.className = 'smart-pane';
    this.el.hidden = true;
    this.el.setAttribute('role', 'region');
    this.el.setAttribute('aria-label', 'Smart Scheme');
    // keys typed here are the pane's, not the drawing's shortcuts
    this.el.addEventListener('keydown', (e) => e.stopPropagation());
    this.el.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      // (a list box's own drop-down takes the release)
      this.pressed = dragPress(e) && !(e.target as HTMLElement).closest('select');
    });
    const released = () => { if (this.pressed) { this.pressed = false; this.settleSoon(); } };
    for (const t of ['pointerup', 'pointercancel', 'contextmenu', 'blur']) window.addEventListener(t, (e) => { if (t !== 'blur' || e.target === window) released(); }, true);
    // (something was chosen in a list box: the rows left as they were while it was open are drawn again)
    this.el.addEventListener('change', (e) => { if (e.target instanceof HTMLSelectElement) setTimeout(() => this.refresh(true), 0); });
    // the species selected on the page is clicked there again: its card opens again (the click may select the whole scheme)
    let page: { x: number; y: number; id: number; at: { slot?: number; step?: number } } | null = null;
    window.addEventListener('pointerdown', (e) => {
      page = null;
      if (this.shown === null || !dragPress(e) || this.el.contains(e.target as Node)) return;
      const at = this.hooks.partAt?.(e);
      if (at && this.pickSig(at) === this.pickSig()) page = { x: e.clientX, y: e.clientY, id: this.shown, at };
    }, true);
    window.addEventListener('pointerup', (e) => {
      const p = page;
      page = null;
      if (!p || Math.hypot(e.clientX - p.x, e.clientY - p.y) > 4) return;
      setTimeout(() => { if (this.shown === p.id && !this.el.contains(document.activeElement)) this.openPicked(p.at); }, 0);
    }, true);
    this.el.addEventListener('focusin', (e) => { this.focusAt = e.target as Element; });
    this.el.addEventListener('focusout', () => this.settleSoon());
    // a number typed in (Steps in each row, Size) and finished: the rows left as they were while it
    // was typed in are drawn again now (the rich rows do this themselves)
    this.el.addEventListener('focusout', (e) => {
      if (e.target instanceof HTMLElement && typedIn(e.target)) setTimeout(() => this.refresh(), 0);
    });
    document.body.append(this.el);
  }

  private isAutoTucked(id: number): boolean {
    if (this.host || this.folded) return false;
    const want = !!this.hooks.tucked?.();
    if (!want) { this.untuckedFor = null; return false; }
    if (this.untuckedFor === id || this.el.contains(document.activeElement)) return false;
    return true;
  }

  /** The rows must stay as they are for now: a press, a drag or the focus is on its way through the pane. */
  private busy(): boolean {
    return this.pressed || this.dragFrom !== null || (this.focusAt !== null && this.focusAt.isConnected && this.focusAt !== document.activeElement);
  }

  /** Bring the rows up to date once the press is over (its click has been taken) and the focus is where it was going. */
  private settleSoon(): void {
    if (this.settling) return;
    this.settling = true;
    setTimeout(() => {
      this.settling = false;
      const at = document.activeElement;
      this.focusAt = at && this.el.contains(at) ? at : null;
      if (this.busy()) return;
      this.showState();
      // the caret went on to another row, with nothing typed there yet: the rows are drawn again round it
      const f = this.fields.get(this.activeKey), id = this.shown;
      if (f && f.el === at && !f.unfinished() && id !== null && id === this.hooks.selected() && this.hooks.doc().shapes.get(id)?.smart && (this.drawnFor === '' || this.hooks.doc().version !== this.drawnVersion)) {
        const what = this.rowOf.get(this.activeKey), sel = f.selection(), top = this.scrolled();
        this.caretTo(id, what);
        const g = this.fields.get(this.activeKey);
        if (sel && g && g.el === document.activeElement) g.select(sel[0], sel[1]);
        this.scrolled(top);
      }
      this.refresh();
    }, 0);
  }

  /** How far the pane and its cards are scrolled; given back, scrolled there again. */
  private scrolled(to?: number[]): number[] {
    const els = [this.el, this.el.querySelector<HTMLElement>('.sp-drawer')];
    if (to) els.forEach((e, i) => { if (e) e.scrollTop = to[i]; });
    return els.map((e) => e?.scrollTop ?? 0);
  }

  private currentPick(id: number): { slot?: number; step?: number } | undefined {
    const raw = this.hooks.picked?.();
    const sig = `${id}:${raw?.slot ?? ''}:${raw?.step ?? ''}`;
    if (sig !== this.lastPickedSig) {
      this.lastPickedSig = sig;
      if (raw?.slot !== undefined) {
        this.expandedSlot = raw.slot;
      } else if (raw?.step !== undefined) {
        const read = readSmart(this.hooks.doc(), this.hooks.measure(), id);
        if (read?.links[raw.step]) this.expandedSlot = read.links[raw.step].from;
      }
    }
    return raw;
  }

  /** Expand card `slotIdx` in-place without rebuilding DOM or interrupting focus. */
  private expandCardDom(slotIdx: number): void {
    this.expandedSlot = slotIdx;
    for (const card of this.el.querySelectorAll<HTMLElement>('.sp-card[data-k]')) {
      const on = Number(card.dataset.k) === slotIdx;
      card.classList.toggle('is-expanded', on);
      card.classList.toggle('is-collapsed', !on);
      const sum = card.querySelector<HTMLElement>(':scope > .sp-card-summary');
      const body = card.querySelector<HTMLElement>(':scope > .sp-card-body');
      if (sum) sum.hidden = on;
      if (body) body.hidden = !on;
    }
  }

  /** The selection or the drawing changed: show the pane for the selected scheme, with its rows up to date. */
  refresh(chosen = false): void {
    if (this.host && !this.host.isConnected) { this.float(); return; }
    const id = this.hooks.selected();
    if (id === null) { this.hide(); return; }
    if (this.shown !== null && this.shown !== id) {
      this.untuckedFor = null;
      this.settingsOpen = false;
    }
    const doc = this.hooks.doc();
    const tucked = this.isAutoTucked(id);
    if (this.shown === id && this.busy()) {
      // (drawn again, or the pane moved, from under the pointer or the focus: the click or the Tab would be lost)
      this.settleSoon();
      return;
    }
    this.currentPick(id);
    const key = `${id} ${doc.version} ${this.folded} ${tucked} ${this.expandedSlot}:${this.settingsOpen}`;
    // a row being typed in is left alone until it is finished
    const typing = document.activeElement as HTMLElement | null;
    // (a tick box or other button-like input isn't typed in: the rows are drawn again under it; a list box
    // may be open, which would close, so its rows wait until something is `chosen` in it or it is left)
    if (this.shown === id && typing && this.el.contains(typing) && (typedIn(typing) || typing.isContentEditable || (typing instanceof HTMLSelectElement && !chosen))) {
      if (typing.isContentEditable && this.shapeOf(id) !== this.drawnShape && key !== this.drawnFor) this.redrawTyping(id);
      this.markPicked();
      this.place();
      return;
    }
    if (this.shown !== id || key !== this.drawnFor) this.render(id);
    this.markPicked();
    this.place();
  }

  /** The scheme shown and the species or step of it selected on the page, to tell when that changes. */
  private pickSig(at = this.hooks.picked?.()): string {
    return `${this.shown}:${at?.slot ?? ''}:${at?.step ?? ''}`;
  }

  /** Open the card of a species, or the one a step is in. */
  private openPicked(at: { slot?: number; step?: number } | undefined): void {
    if (at?.slot !== undefined) {
      this.expandCardDom(at.slot);
    } else if (at?.step !== undefined) {
      const stepEl = this.el.querySelector<HTMLElement>(`.sp-step[data-step="${at.step}"]`);
      const parentCard = stepEl?.closest<HTMLElement>('.sp-card[data-k]');
      if (parentCard?.dataset.k !== undefined) this.expandCardDom(Number(parentCard.dataset.k));
    }
  }

  /** Mark the row of the species or step selected on the page (and bring it into view in a long list). */
  private markPicked(): void {
    const at = this.hooks.picked?.();
    // its card opens when it is selected; after that the card being worked in stays open
    const sig = this.pickSig(at);
    const fresh = sig !== this.openedFor;
    this.openedFor = sig;
    if (fresh) this.openPicked(at);
    const row = at?.slot !== undefined
      ? this.el.querySelector<HTMLElement>(`.sp-slot[data-k="${at.slot}"]`)
      : at?.step !== undefined
        ? this.el.querySelector<HTMLElement>(`.sp-step[data-step="${at.step}"]`)
        : null;
    for (const li of this.el.querySelectorAll('.sp-picked')) if (li !== row) li.classList.remove('sp-picked');
    if (!row || row.classList.contains('sp-picked')) return;
    row.classList.add('sp-picked');
    if (!this.el.contains(document.activeElement)) row.scrollIntoView?.({ block: 'nearest' });
  }

  /** Open the card a row is in: a row in a closed card can't take the focus. */
  private openCardOf(f: RichField): void {
    const k = f.el.closest<HTMLElement>('.sp-card[data-k]')?.dataset.k;
    if (k !== undefined) this.expandCardDom(Number(k));
  }

  /** Draw the rows again and put the cursor back in the row that stands for `what`. */
  private caretTo(id: number, what: string | undefined, all = false): void {
    this.render(id);
    const back = what === undefined ? undefined : [...this.rowOf].find(([, w]) => w === what)?.[0];
    const g = back === undefined ? undefined : this.fields.get(back);
    if (!g) return;
    this.openCardOf(g);
    if (all) g.focusAll();
    else { g.el.focus(); g.select(g.parts().reduce((n, p) => n + p.text.length, 0)); }
  }

  /**
   * Keys in a Text Pane row: Enter finishes it and goes on to the next species (at the end of a line
   * or a branch it adds one); Alt+Up and Alt+Down move a species along its route; Backspace in an
   * emptied row removes that species.
   */
  private rowKey(id: number, key: string, f: RichField, e: KeyboardEvent): boolean {
    const sl = /^s(\d+)$/.exec(key);
    const k = sl ? Number(sl[1]) : -1;
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === 'Enter' && !mod && !e.altKey && !e.shiftKey) {
      const adding = sl && this.ends(k) && f.text().trim() !== '';
      f.commit();
      if (adding) { this.hooks.add(id, k); return true; }
      const keys = [...this.fields.keys()];
      const next = keys.slice(keys.indexOf(key) + 1).find((x) => /^s\d+$/.test(x));
      const g = this.fields.get(next ?? key);
      if (g) { this.openCardOf(g); g.focusAll(); }
      return true;
    }
    if (sl && e.altKey && !mod && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      const to = this.beside(k, e.key === 'ArrowUp' ? -1 : 1);
      if (to === undefined) return true;
      const what = this.rowOf.get(key);
      f.commit();
      this.expandedSlot = to;
      this.hooks.move(id, k, to);
      this.caretTo(id, what);
      return true;
    }
    if (sl && e.key === 'Backspace' && !mod && f.text() === '' && this.removable(k)) {
      const keys = [...this.fields.keys()].filter((x) => /^s\d+$/.test(x));
      const at = keys.indexOf(key);
      const what = this.rowOf.get(keys[at - 1] ?? keys[at + 1] ?? '');
      f.handOver(f);
      this.expandedSlot = Math.max(0, k - 1);
      this.hooks.remove(id, k);
      this.caretTo(id, what);
      return true;
    }
    return false;
  }

  /** What a scheme is made of (its members and layout): the rows change only when this does. */
  private shapeOf(id: number): string {
    const s = this.hooks.doc().shapes.get(id);
    const f = s?.frame;
    return f ? `${f.atoms.length} ${f.captions.length} ${f.arrows.length} ${f.shapes.length} ${s?.smart?.layout ?? ''}` : '';
  }

  /** Undo or Redo from a row: the drawing's, then the rows as it now is, the cursor back in the same row. */
  private history(id: number, key: string, redo: boolean): void {
    const what = this.rowOf.get(key);
    this.hooks.history?.(redo);
    if (this.hooks.selected() === id && this.hooks.doc().shapes.get(id)?.smart) this.caretTo(id, what);
    else this.refresh();
  }

  private redrawTyping(id: number): void {
    const key = this.activeKey, f = this.fields.get(key);
    const what = this.rowOf.get(key);
    this.render(id);
    const back = what === undefined ? undefined : [...this.rowOf].find(([, w]) => w === what)?.[0];
    const g = back === undefined ? undefined : this.fields.get(back);
    if (f && g) f.handOver(g);
    else f?.handOver(f);
    if (!g) return;
    this.openCardOf(g);
    g.el.focus();
    g.select(g.parts().reduce((n, p) => n + p.text.length, 0));
  }

  hide(): void {
    this.untuckedFor = null;
    // (selected again later, a species opens its card again)
    this.lastPickedSig = this.openedFor = '';
    this.pressed = false;
    if (this.host) { this.showEmpty(); return; }
    if (this.shown === null) return;
    this.shown = null;
    this.drawnFor = '';
    this.el.hidden = true;
  }

  /**
   * Position the floating SmartPane beside `screenRect` (`r.x2 + 12`, or `r.x1 - w - 12` if right
   * overflows), clamped inside `area`.
   */
  place(): void {
    // (not while it is pressed: the click would land beside what was pressed)
    if (this.shown === null || this.host || this.pressed) return;
    const s = this.hooks.doc().shapes.get(this.shown);
    if (!s) { this.hide(); return; }
    const r = this.hooks.screenRect(shapeRect(s));
    const area = this.hooks.area();
    const compact = this.folded || this.el.classList.contains('tucked');
    const w = this.el.offsetWidth || (compact ? 116 : 268);
    const h = this.el.offsetHeight || (compact ? 28 : 260);
    const { x, y } = besideSpot(r, w, h, area, this.hooks.taken?.() ?? [], 12, 6);
    this.el.style.left = `${Math.round(x)}px`;
    this.el.style.top = `${Math.round(y)}px`;
  }

  /** Append a step/species after the active or selected species, or at the end of the scheme. */
  private addPrimaryStep(id: number, read: SmartRead, round: boolean): void {
    const pick = this.currentPick(id);
    const typing = /^[sp]\d/.test(this.caretKey());
    // (the step selected itself: another may leave the same species)
    const onStep = pick?.slot === undefined && pick?.step !== undefined && read.links[pick.step] ? pick.step : undefined;
    if (round) {
      const slot = pick?.slot ?? (pick?.step !== undefined ? read.links[pick.step]?.from : undefined)
        ?? (typing ? this.loopAsk(read).slot : (read.net ? read.net.loops[0].slots[read.net.loops[0].slots.length - 1] : read.slots.length - 1));
      const l = onStep ?? read.links.findIndex((x) => x.from === slot);
      this.hooks.add(id, slot, l >= 0 ? l : undefined);
      return;
    }
    const end = read.tree ? read.tree.runs[0].slots[read.tree.runs[0].slots.length - 1] : read.slots.length - 1;
    const after = pick?.slot !== undefined && read.slots[pick.slot]
      ? pick.slot
      : pick?.step !== undefined && read.links[pick.step]
        ? read.links[pick.step].from
        : typing ? this.loopAsk(read).slot : end;
    const l = onStep ?? read.links.findIndex((x) => x.from === after);
    this.hooks.add(id, after, (read.tree || onStep !== undefined) && l >= 0 ? l : undefined);
  }

  private render(id: number): void {
    // a tick box, button or list focused when the rows are drawn again keeps the keyboard's place:
    // the one that takes its place is focused, or the focus would drop out of the pane
    const was = document.activeElement instanceof HTMLElement && this.el.contains(document.activeElement) ? document.activeElement : null;
    const mark = was ? controlMark(this.el, was) : null;
    this.renderRows(id);
    // (the "i" itself is kept, but lost the focus while the rows were drawn)
    if (was?.isConnected && document.activeElement !== was) was.focus({ preventScroll: true });
    if (!was || !mark || was.isConnected || (document.activeElement && document.activeElement !== document.body && this.el.contains(document.activeElement))) return;
    findControl(this.el, mark)?.focus({ preventScroll: true });
  }

  private renderRows(id: number): void {
    const doc = this.hooks.doc(), m = this.hooks.measure();
    const s = doc.shapes.get(id);
    const read = readSmart(doc, m, id);
    if (!s?.smart || !read) { this.hide(); return; }
    this.el.classList.remove('sp-none');
    if (this.shown !== id) {
      this.active = null;
      this.activeKey = '';
      this.symbols = false;
    }
    if (this.lastExpandedScheme !== id) {
      this.expandedSlot = 0;
      this.settingsOpen = false;
      this.lastExpandedScheme = id;
    }
    if (this.expandedSlot >= read.slots.length) {
      this.expandedSlot = Math.max(0, read.slots.length - 1);
    }
    const tucked = this.isAutoTucked(id);
    this.currentPick(id);
    this.shown = id;
    this.drawnFor = `${id} ${doc.version} ${this.folded} ${tucked} ${this.expandedSlot}:${this.settingsOpen}`;
    this.drawnVersion = doc.version;
    this.drawnShape = this.shapeOf(id);
    // (the row being dragged is gone with the rows)
    this.dragFrom = null;
    this.rowOf.clear();
    this.fields.clear();
    this.bar = null;
    this.formatBarEl = null;
    this.el.hidden = false;
    this.el.classList.toggle('folded', this.folded && !this.host);
    this.el.classList.toggle('tucked', tucked);
    this.el.classList.toggle('sp-pane-open', this.host !== null || (!this.folded && !tucked));
    this.el.replaceChildren();

    const data: SmartData = { ...s.smart, layout: smartLayoutOf(s.smart, read), free: smartIsFree(s.smart, read) || undefined };
    const net = read.net;
    const tree = read.tree;
    const cycle = data.layout === 'cycle';
    const isCycleScheme = cycle || read.closed || !!net;
    const round = cycle && !data.free && (!!net || (read.chain && read.closed));
    const supportsBranch = !data.free && (round || (!read.closed && (read.chain || !!tree)));
    const canCleanCycle = cycle && (!!net || (read.closed && read.slots.length >= 3));

    const btn = (label: string, title: string, cls: string, f: () => void, act?: string): HTMLButtonElement => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = cls;
      b.innerHTML = label;
      b.title = title;
      b.setAttribute('aria-label', title);
      if (act) b.dataset.spAct = act;
      b.addEventListener('click', (e) => { e.preventDefault(); f(); });
      return b;
    };

    if (this.folded && !this.host) {
      this.el.append(btn('› Smart Scheme', 'Show Smart Scheme', 'sp-unfold', () => {
        this.folded = false;
        this.render(id);
        this.markPicked();
        this.place();
      }));
      return;
    }
    if (tucked) {
      this.el.append(btn('‹ Smart Scheme', 'Expand Smart Scheme', 'sp-tucked', () => { this.untuckedFor = id; this.render(id); this.markPicked(); this.place(); }));
      return;
    }

    let help = cycle
      ? 'Each card holds a species in the cycle and the step leaving it. Click any collapsed card to expand and edit it, drag a handle to reorder, or drag any species on the page and the arrows follow automatically.'
      : 'Each card holds a species in the scheme and the step leaving it. Click any collapsed card to expand and edit it (Enter advances or appends at the end), drag a handle to reorder, or drag any species on the page and the arrows follow automatically.';
    if (data.free) {
      const why = read.chain ? 'Laid out manually. Choose a topology or click Tidy to arrange it again.' : 'This branching scheme keeps its drawn positions while arrows follow automatically.';
      help = `${why}\n\n${help}`;
    }

    const buildLayoutRadios = (): HTMLDivElement => {
      const lay = document.createElement('div');
      lay.className = 'sp-layouts';
      lay.setAttribute('role', 'radiogroup');
      radioGroup(lay);
      lay.setAttribute('aria-label', 'Layout');
      if (isCycleScheme) {
        lay.hidden = true;
        lay.style.display = 'none';
      }
      for (const l of SMART_LAYOUTS) {
        const on = data.layout === l.id && !data.free;
        const b = btn(
          `<svg viewBox="0 0 27 24" width="18" height="16" aria-hidden="true"><g fill="currentColor" stroke="currentColor" stroke-width="1.2">${SMART_LAYOUT_ICONS[l.id]}</g></svg><span class="sp-layout-label">${l.name}</span>`,
          `${l.name}: ${l.tip}`,
          'sp-layout',
          () => this.hooks.arrange(id, { layout: l.id }),
        );
        b.dataset.layout = l.id;
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', String(on));
        if (!layoutFits(l.id, read)) {
          b.disabled = true;
          b.title = net ? `${l.name}: not available for a cycle with coupled loops or off-cycle species` : `${l.name}: not available for a branching scheme`;
        }
        lay.append(b);
      }
      return lay;
    };

    const field = (key: string, value: TextPart[], placeholder: string, label: string, done: (v: TextPart[]) => void): HTMLDivElement => {
      let shown = value;
      const f = new RichField(value, {
        placeholder,
        label,
        chem: () => chemOn,
        looks: true,
        done: (v) => {
          const was = this.hooks.doc().version;
          done(v);
          // refused (a species keeps its name when its row is emptied): the row shows the drawing's text again
          if (this.hooks.doc().version === was) { f.setParts(shown); this.drawnFor = ''; this.settleSoon(); } else shown = v;
        },
        onState: (x) => { if (x === this.active) this.showState(); },
        keys: (e, x) => this.rowKey(id, key, x, e),
        history: (redo) => this.history(id, key, redo),
      });
      this.fields.set(key, f);
      f.el.dataset.key = key;
      f.el.addEventListener('focus', () => {
        this.active = f;
        this.activeKey = key;
        const sl = /^s(\d+)$/.exec(key);
        const stMatch = /^p(\d+)/.exec(key);
        if (sl) {
          const slotIdx = Number(sl[1]);
          this.expandCardDom(slotIdx);
          this.hooks.hot?.(id, slotIdx);
        } else if (stMatch) {
          const stepIdx = Number(stMatch[1]);
          const parentCard = f.el.closest<HTMLElement>('.sp-card[data-k]');
          if (parentCard?.dataset.k !== undefined) this.expandCardDom(Number(parentCard.dataset.k));
          else if (read.links[stepIdx]) this.expandCardDom(read.links[stepIdx].from);
          this.hooks.hot?.(id, null);
        } else {
          this.hooks.hot?.(id, null);
        }
        this.showState();
      });
      f.el.addEventListener('blur', (e) => {
        const next = e.relatedTarget as Node | null;
        // (while the pane is pressed the bar stays: hidden, it would move what is pressed from under the pointer)
        if ((!next || !this.el.contains(next)) && !this.symbols && !this.pressed) this.showState();
        // (the rows are brought up to date by the focusout, once the focus has settled)
        setTimeout(() => {
          if (!this.el.contains(document.activeElement)) {
            this.symbols = false;
            if (!this.pressed) this.showState();
            this.hooks.hot?.(id, null);
          }
        }, 0);
      });
      if (key === this.activeKey && this.active) this.active = f;
      return f.el;
    };

    // Option A — Species Table with Clean Header, Collapsible Settings Strip & Collapsible Step Cards
    const paneHead = document.createElement('div');
    paneHead.className = 'sp-pane-head sp-head';
    this.wireDrag(paneHead);

    const headTitle = document.createElement('span');
    headTitle.className = 'sp-title sp-drawer-title';
    headTitle.textContent = isCycleScheme ? 'Catalytic Cycle' : 'Smart Scheme';
    headTitle.title = this.host
      ? 'Drag to another edge of the drawing to dock this list there, or off the edge to float it'
      : 'Drag to an edge of the drawing to dock this pane, or off the edge to float it';
    const stepPill = document.createElement('span');
    stepPill.className = 'sp-step-count';
    stepPill.textContent = `${read.links.length} ${read.links.length === 1 ? 'step' : 'steps'}`;
    const headInfo = (this.info ??= infoIcon(help, 'sp-info'));
    if (headInfo.dataset.tip !== help) setInfo(headInfo, help);
    headInfo.classList.toggle('marked', !!data.free);
    const headSpacer = document.createElement('span');
    headSpacer.className = 'sp-head-spacer';

    const settingsBtn = btn(
      `${GEAR_ICON}<span class="sp-act-label">Settings</span>`,
      'Scheme Settings',
      'sp-act sp-settings-btn',
      () => {
        this.settingsOpen = !this.settingsOpen;
        this.render(id);
        this.markPicked();
        this.place();
      },
      'settings',
    );
    settingsBtn.setAttribute('aria-expanded', String(this.settingsOpen));
    if (this.settingsOpen) settingsBtn.classList.add('on');

    const pin = this.host
      ? btn(PINNED_ICON, 'Float Beside Scheme', 'sp-pin', () => this.hooks.dock(null))
      : btn(PIN_ICON, 'Dock Species Table at the right edge', 'sp-pin', () => this.hooks.dock({ dock: 'right' }));
    pin.setAttribute('aria-pressed', String(!!this.host));

    paneHead.append(headTitle, stepPill, headInfo, headSpacer, settingsBtn, pin);
    if (!this.host) {
      paneHead.append(btn('‹', 'Collapse Smart Scheme', 'sp-fold', () => {
        this.folded = true;
        this.symbols = false;
        this.render(id);
        this.place();
      }));
    }
    this.el.append(paneHead);

    /** The scheme's settings as the drawing has them now. */
    const smartNow = (): Partial<SmartData> => this.hooks.doc().shapes.get(id)?.smart ?? {};

    // Collapsible Settings Strip (`div.sp-settings-strip`)
    const settingsStrip = document.createElement('div');
    settingsStrip.className = 'sp-settings-strip';
    settingsStrip.hidden = !this.settingsOpen;

    if (!isCycleScheme) {
      settingsStrip.append(buildLayoutRadios());
      if ((data.layout === 'rows' || data.layout === 'snake') && !data.free) {
        const l = document.createElement('label');
        l.className = 'sp-setting-row';
        const labTxt = document.createElement('span');
        labTxt.className = 'sp-setting-label';
        labTxt.textContent = 'Steps in each row';
        const i = document.createElement('input');
        i.type = 'number';
        i.min = '1';
        i.max = '12';
        i.value = String(data.perRow ?? 3);
        i.addEventListener('change', () => {
          const n = Math.round(Number(i.value));
          if (n >= 1 && n <= 12) this.hooks.arrange(id, { perRow: n });
          // (a change refused, by Lock Structures or as out of range, isn't left showing; so with the settings below)
          i.value = String(smartNow().perRow ?? 3);
        });
        l.append(labTxt, i);
        settingsStrip.append(l);
      }
    } else {
      if (cycle && read.closed && !net) {
        const middles = loopMiddles(doc, m, id, read);
        const cap = middles[0] !== undefined ? doc.captions.get(middles[0]!) : undefined;
        const centerRow = document.createElement('div');
        centerRow.className = 'sp-setting-row';
        const centerLab = document.createElement('span');
        centerLab.className = 'sp-setting-label';
        centerLab.textContent = 'Cycle Center';
        const mid = field('m0', runParts(cap?.runs ?? []), '[PdLₙ]', 'Cycle Center', (v) => this.hooks.loopMiddle(id, 0, v));
        mid.classList.add('sp-loop-mid');
        mid.title = 'Label in the center of the cycle';
        if (cap) this.rowOf.set('m0', `c${cap.id}`);
        centerRow.append(centerLab, mid);
        settingsStrip.append(centerRow);
      }
      if (cycle && !data.free) {
        const ccwLab = document.createElement('label');
        ccwLab.className = 'sp-setting-check';
        ccwLab.title = 'Run the primary catalytic loop counterclockwise';
        const ccwChk = document.createElement('input');
        ccwChk.type = 'checkbox';
        ccwChk.checked = !!data.anticlockwise;
        ccwChk.addEventListener('change', () => {
          this.hooks.arrange(id, { anticlockwise: ccwChk.checked });
          ccwChk.checked = !!smartNow().anticlockwise;
        });
        ccwLab.append(ccwChk, document.createTextNode(' Counterclockwise'));
        settingsStrip.append(ccwLab);
      }
    }

    // Physical Size row (`px`, `mm`, `in`)
    const frameW = Math.abs(s.x2 - s.x1);
    const frameH = Math.abs(s.y2 - s.y1);
    const sizeRow = document.createElement('div');
    sizeRow.className = 'sp-setting-row sp-size-row';
    const sizeLab = document.createElement('span');
    sizeLab.className = 'sp-setting-label';
    sizeLab.textContent = 'Size';
    const wInput = document.createElement('input');
    wInput.type = 'number';
    wInput.className = 'sp-size-w';
    wInput.setAttribute('aria-label', 'Scheme width');
    const sep = document.createElement('span');
    sep.className = 'sp-size-sep';
    sep.setAttribute('aria-hidden', 'true');
    sep.textContent = '×';
    const hInput = document.createElement('input');
    hInput.type = 'number';
    hInput.className = 'sp-size-h';
    hInput.setAttribute('aria-label', 'Scheme height');
    const unitSel = document.createElement('select');
    unitSel.className = 'sp-size-unit';
    unitSel.setAttribute('aria-label', 'Scheme size unit');
    unitSel.append(new Option('px', 'px'), new Option('mm', 'mm'), new Option('in', 'in'));
    unitSel.value = sizeUnit;

    const syncSizeInputs = () => {
      const cur = this.hooks.doc().shapes.get(id);
      const cw = cur ? Math.abs(cur.x2 - cur.x1) : frameW;
      const ch = cur ? Math.abs(cur.y2 - cur.y1) : frameH;
      const step = sizeUnit === 'in' ? '0.05' : '1';
      wInput.step = hInput.step = step;
      wInput.value = formatSmartSize(cw, sizeUnit);
      hInput.value = formatSmartSize(ch, sizeUnit);
    };
    syncSizeInputs();

    unitSel.addEventListener('change', () => {
      sizeUnit = unitSel.value as SmartSizeUnit;
      syncSizeInputs();
    });

    let lastSizeSig = '';
    const commitSize = (which: 'w' | 'h') => {
      const raw = (which === 'w' ? wInput : hInput).value.trim().replace(/[−–]/g, '-');
      const v = Number(raw);
      const cur = this.hooks.doc().shapes.get(id);
      const cw = cur ? Math.abs(cur.x2 - cur.x1) : frameW;
      const ch = cur ? Math.abs(cur.y2 - cur.y1) : frameH;
      if (!raw || !Number.isFinite(v) || v <= 0) {
        syncSizeInputs();
        return;
      }
      const sig = `${which}:${sizeUnit}:${v}:${cw}:${ch}`;
      if (sig === lastSizeSig) return;
      lastSizeSig = sig;
      let wPt: number;
      let hPt: number;
      if (which === 'w') {
        wPt = Math.max(40, smartUnitToPt(v, sizeUnit));
        hPt = Math.max(40, cw > 0 && ch > 0 ? wPt * (ch / cw) : ch);
      } else {
        hPt = Math.max(40, smartUnitToPt(v, sizeUnit));
        wPt = Math.max(40, cw > 0 && ch > 0 ? hPt * (cw / ch) : cw);
      }
      const was = this.hooks.doc().version;
      this.hooks.resize?.(id, wPt, hPt);
      // refused: the same size can be asked for again
      if (this.hooks.doc().version === was) lastSizeSig = '';
      syncSizeInputs();
    };

    wInput.addEventListener('change', () => commitSize('w'));
    hInput.addEventListener('change', () => commitSize('h'));
    wInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commitSize('w'); } });
    hInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commitSize('h'); } });

    sizeRow.append(sizeLab, wInput, sep, hInput, unitSel);
    settingsStrip.append(sizeRow);

    const settingActs = document.createElement('div');
    settingActs.className = 'sp-setting-actions';
    const styleBtn = btn(
      `${GEAR_ICON}<span class="sp-act-label">Style…</span>`,
      'Scheme Format: font, text sizes, arrows and spacing',
      'sp-act sp-gear',
      () => toggleSmartFormat(styleBtn, {
        fmt: this.hooks.doc().shapes.get(id)?.smart?.fmt ?? {},
        defaults: formatDefaults(this.hooks.doc()),
        cycle: (this.hooks.doc().shapes.get(id)?.smart?.layout ?? data.layout) === 'cycle',
        apply: (fmt) => this.hooks.format(id, fmt),
        now: () => this.hooks.doc().shapes.get(id)?.smart?.fmt ?? {},
      }),
      'format',
    );
    styleBtn.style.flex = 'none';
    styleBtn.style.whiteSpace = 'nowrap';
    styleBtn.style.overflow = 'visible';
    styleBtn.dataset.for = String(id);
    styleBtn.setAttribute('aria-haspopup', 'dialog');
    if (data.fmt) styleBtn.classList.add('on');
    settingActs.append(styleBtn);

    if (data.free || canCleanCycle) {
      settingActs.append(btn(
        `${TIDY_ICON}<span class="sp-act-label">Tidy</span>`,
        data.free ? 'Snap species and arrows back to the current layout' : 'Clean Up Cycle: arrange species smoothly on an ellipse',
        'sp-act sp-tidy',
        () => {
          if (data.free && layoutFits(data.layout, read)) this.hooks.arrange(id, { layout: data.layout });
          else this.hooks.cleanUpCycle(id);
        },
        'tidy',
      ));
    }
    settingsStrip.append(settingActs);
    this.el.append(settingsStrip);

    // Auto-hiding rich formatting bar (serves Cycle Center and all card RichFields)
    this.el.append(this.formatBar(btn));

    // Drawer holding Collapsible Step Cards (`ol.sp-list.sp-cards`) and Clean Footer (`div.sp-foot`)
    const drawer = document.createElement('div');
    drawer.className = 'sp-drawer';
    drawer.hidden = false;

    const list = document.createElement('ol');
    list.className = 'sp-list sp-cards';
    const runs = net ? [...net.loops.map((lp) => lp.own), ...net.tails.map((t) => t.slots)] : tree ? tree.runs.map((r) => r.slots) : [];
    const canDrop = (from: number, to: number) => (!net && !tree) || runs.some((r) => r.includes(from) && r.includes(to));
    this.beside = (k, d) => {
      const run = !net && !tree ? (read.chain ? read.slots.map((_, i) => i) : []) : runs.find((r) => r.includes(k)) ?? [];
      const to = run[run.indexOf(k) + d];
      return run.includes(k) ? to : undefined;
    };
    this.ends = (k) => !read.closed && !net && !data.free && (read.chain || !!tree) && !read.links.some((l) => l.from === k);
    this.removable = (k) => canRemoveSlot(read, k);

    const renderStyledRuns = (hostEl: HTMLElement, textRuns: TextRun[]) => {
      for (const r of textRuns) {
        if (!r.text) continue;
        if (r.sub || r.sup || r.bold || r.italic || r.underline) {
          const span = document.createElement(r.sub ? 'sub' : r.sup ? 'sup' : 'span');
          span.textContent = r.text;
          if (r.bold) span.style.fontWeight = 'bold';
          if (r.italic) span.style.fontStyle = 'italic';
          if (r.underline) span.style.textDecoration = 'underline';
          hostEl.append(span);
        } else {
          hostEl.append(document.createTextNode(r.text));
        }
      }
    };

    const summarizeStep = (stepIdx: number | null, isCycleStep: boolean): string => {
      if (stepIdx === null || !read.links[stepIdx]) return '▸';
      const l = read.links[stepIdx];
      const pieces: string[] = [];
      const partSummary = (p: StepPart): string => {
        if (p !== 'inside' && stepPartKind(doc, l, p) === 'structure') return '2D';
        if (p !== 'inside' && stepPartKind(doc, l, p) === 'box') return '…';
        return stepParts(doc, l, p).map((x) => x.text).join('').trim();
      };
      if (isCycleStep) {
        const inside = partSummary('inside');
        const inn = partSummary('above');
        const out = partSummary('below');
        if (inside) pieces.push(inside);
        if (inn) pieces.push(inn.startsWith('+') ? inn : `+${inn}`);
        if (out) pieces.push(out.startsWith('−') ? out : `−${out}`);
      } else {
        const ab = partSummary('above');
        const bl = partSummary('below');
        if (ab) pieces.push(ab);
        if (bl) pieces.push(bl);
      }
      return pieces.length ? `${pieces.join(' · ')} ▸` : '▸';
    };

    const buildStepSubsection = (stepIdx: number, isCycleStep: boolean): HTMLElement | null => {
      const l = read.links[stepIdx];
      if (!l) return null;
      for (const p of ['inside', 'above', 'below'] as const) this.rowOf.set(`p${stepIdx}${p}`, `r${l.arrow.id}${p}`);
      const sec = document.createElement('div');
      sec.className = 'sp-card-step sp-step';
      sec.dataset.step = String(stepIdx);
      const secHead = document.createElement('div');
      secHead.className = 'sp-card-step-head';
      if (isCycleStep) {
        const stepTitle = document.createElement('span');
        stepTitle.textContent = `Step ${stepIdx + 1} → ${l.to + 1}`;
        const arrowsLab = document.createElement('label');
        arrowsLab.className = 'sp-step-arrows-toggle';
        arrowsLab.title = 'Show incoming and outgoing reagent arrows for this step';
        const arrowsChk = document.createElement('input');
        arrowsChk.type = 'checkbox';
        arrowsChk.setAttribute('aria-label', `Show incoming and outgoing arrows for step ${stepIdx + 1}`);
        const arrowsOn = () => (doc.arrows.get(l.arrow.id)?.step as { reagentArrows?: boolean } | undefined)?.reagentArrows ?? !!smartNow().reagentArrows;
        arrowsChk.checked = arrowsOn();
        arrowsChk.addEventListener('change', () => {
          if (this.hooks.stepReagentArrows) this.hooks.stepReagentArrows(id, stepIdx, arrowsChk.checked);
          else this.hooks.arrange(id, { reagentArrows: arrowsChk.checked });
          arrowsChk.checked = arrowsOn();
        });
        arrowsLab.append(arrowsChk, document.createTextNode(' Arrows'));
        secHead.append(stepTitle, arrowsLab);
      } else {
        secHead.textContent = `Step ${stepIdx + 1} → ${l.to + 1}`;
      }
      sec.append(secHead);

      const part = (p: StepPart, tagText: string, ph: string, label: string): HTMLElement => {
        const wrap = document.createElement('div');
        wrap.className = p === 'inside' ? 'sp-part sp-part-inside' : 'sp-part';
        const tag = document.createElement('span');
        tag.className = 'sp-part-tag';
        tag.textContent = tagText;
        wrap.append(tag);
        if (p === 'inside') {
          wrap.append(field(`p${stepIdx}${p}`, stepParts(doc, l, p), ph, `${label}, step ${stepIdx + 1}`, (v) => this.hooks.stepRuns(id, stepIdx, p, v)));
          return wrap;
        }
        const kind = stepPartKind(doc, l, p);
        const what = p === 'above' ? (isCycleStep ? 'what enters the cycle' : 'the reagent above the arrow') : (isCycleStep ? 'what leaves the cycle' : 'the reagent below the arrow');
        if (kind === 'text') {
          wrap.append(field(`p${stepIdx}${p}`, stepParts(doc, l, p), ph, `${label}, step ${stepIdx + 1}`, (v) => this.hooks.stepRuns(id, stepIdx, p, v)));
          wrap.append(btn(
            HEXAGON,
            this.hooks.drawStepStructure ? `Draw a 2-D structure for ${what}` : `Convert ${what} to a 2-D structure box`,
            'sp-struct sp-part-struct',
            () => (this.hooks.drawStepStructure ? this.hooks.drawStepStructure(id, stepIdx, p) : this.hooks.stepToStructure(id, stepIdx, p)),
            'draw-step-struct',
          ));
        } else if (kind === 'box') {
          const h = stepHolder(doc, l, p)!;
          wrap.append(btn(
            'Draw…',
            this.hooks.drawStepStructure ? `Draw a 2-D structure for ${what}` : 'Select structure box on the page to draw or paste (Ctrl+V)',
            'sp-holder',
            () => (this.hooks.drawStepStructure ? this.hooks.drawStepStructure(id, stepIdx, p) : this.hooks.selectHolder(h)),
          ));
          const b = btn('Aa', 'Switch reagent back to typed formula text', 'sp-struct sp-part-struct', () => this.hooks.stepToText(id, stepIdx, p), 'step-text');
          b.setAttribute('aria-pressed', 'true');
          wrap.append(b);
        } else {
          if (this.hooks.drawStepStructure) {
            wrap.append(btn(
              `${HEXAGON}<span class="sp-pill-txt">Edit…</span>`,
              `Edit the 2-D structure for ${what}`,
              'sp-struct sp-struct-pill',
              () => this.hooks.drawStepStructure!(id, stepIdx, p),
              'draw-step-struct',
            ));
          } else {
            wrap.append(Object.assign(document.createElement('span'), { className: 'sp-fixed', textContent: '2D Structure', title: '2-D reagent structure: edit directly on the page' }));
          }
          const b = btn('Aa', 'Switch reagent back to typed formula text', 'sp-struct sp-part-struct', () => this.hooks.stepToText(id, stepIdx, p), 'step-text');
          b.setAttribute('aria-pressed', 'true');
          wrap.append(b);
        }
        return wrap;
      };

      const parts = isCycleStep
        ? [
            part('inside', 'Label', 'OA, TM, RE…', 'Step name'),
            part('above', '↗ Enters', 'enters', 'What enters the cycle at this step'),
            part('below', '↘ Leaves', 'leaves', 'What leaves the cycle at this step'),
          ]
        : [
            part('above', 'Above', 'reagents', 'Above the arrow'),
            part('below', 'Below', 'solvent, Δ', 'Below the arrow'),
          ];
      const box = document.createElement('div');
      box.className = isCycleStep ? 'sp-step-fields is-cycle' : 'sp-step-fields';
      box.append(...parts);
      sec.append(box);
      return sec;
    };

    const stepOnlyRow = (stepIdx: number, isCycleStep: boolean): HTMLLIElement | null => {
      const sub = buildStepSubsection(stepIdx, isCycleStep);
      if (!sub) return null;
      const li = document.createElement('li');
      li.className = 'sp-step-only';
      li.append(sub);
      return li;
    };

    const clearDropMarks = () => {
      for (const c of list.querySelectorAll('.sp-card.drop-before, .sp-card.drop-after')) {
        c.classList.remove('drop-before', 'drop-after');
      }
    };

    const slotCard = (k: number, stepIdx: number | null, isCycleStep: boolean, drag: boolean, extraBadge?: HTMLElement): HTMLLIElement => {
      const slot = read.slots[k];
      const expanded = this.expandedSlot === k;
      const li = document.createElement('li');
      li.className = `sp-slot sp-card ${expanded ? 'is-expanded' : 'is-collapsed'}`;
      li.draggable = drag;
      // (a drag that starts in a row's text selects it)
      if (drag) li.addEventListener('pointerdown', (e) => { li.draggable = !(e.target as Element).closest('.sp-rich, input, select'); });
      li.dataset.k = String(k);

      const gripTitle = net ? 'Drag to reorder this species in its loop' : tree ? 'Drag to reorder this species in its route' : 'Drag to reorder this species in the scheme';
      const makeGrip = () => {
        const g = document.createElement('span');
        g.className = 'sp-grip';
        g.textContent = '⋮⋮';
        g.title = gripTitle;
        if (!drag) g.style.visibility = 'hidden';
        return g;
      };

      // 1. Collapsed Summary Row (`div.sp-card-summary`)
      const summary = document.createElement('div');
      summary.className = 'sp-card-summary';
      summary.hidden = expanded;
      const num = document.createElement('span');
      num.className = 'sp-num';
      num.textContent = String(k + 1);
      const spLabel = document.createElement('span');
      spLabel.className = 'sp-card-species';
      if (slot.caption !== undefined) {
        const cRuns = doc.captions.get(slot.caption)?.runs ?? [];
        if (cRuns.some((r) => r.text.trim())) renderStyledRuns(spLabel, cRuns);
        else spLabel.textContent = `Species ${k + 1}`;
      } else {
        spLabel.innerHTML = `${HEXAGON}<span>2D Structure</span>`;
      }
      const stepSum = document.createElement('span');
      stepSum.className = 'sp-card-step-sum';
      stepSum.textContent = summarizeStep(stepIdx, isCycleStep);
      summary.append(makeGrip(), num, spLabel);
      if (extraBadge) summary.append(extraBadge.cloneNode(true));
      summary.append(stepSum);
      summary.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).closest('.sp-grip')) return;
        this.expandCardDom(k);
        this.hooks.hot?.(id, k);
        const f = this.fields.get(`s${k}`);
        if (f) f.focusAll();
      });

      // 2. Expanded Body (`div.sp-card-body`)
      const body = document.createElement('div');
      body.className = 'sp-card-body';
      body.hidden = !expanded;

      const cardHead = document.createElement('div');
      cardHead.className = 'sp-card-head';
      const pill = document.createElement('span');
      pill.className = 'sp-card-pill';
      pill.textContent = `Species ${k + 1}`;
      const spacer = document.createElement('span');
      spacer.className = 'sp-card-spacer';
      cardHead.append(makeGrip(), pill);
      if (extraBadge) cardHead.append(extraBadge);
      cardHead.append(spacer);

      if (slot.caption !== undefined) {
        cardHead.append(btn(
          `${HEXAGON}<span class="sp-pill-txt">Draw…</span>`,
          this.hooks.drawStructure ? 'Draw a 2-D chemical structure for this species' : 'Convert species to a 2-D structure box to draw or paste in',
          'sp-struct sp-struct-pill',
          () => (this.hooks.drawStructure ? this.hooks.drawStructure(id, k) : this.hooks.toStructure(id, k)),
          'draw-struct',
        ));
      } else if (slot.holder !== undefined) {
        const b = btn('<span class="sp-pill-aa">Aa</span><span class="sp-pill-txt">Text</span>', 'Switch species back to a typed text formula', 'sp-struct sp-struct-pill', () => this.hooks.toText(id, k), 'slot-text');
        b.setAttribute('aria-pressed', 'true');
        cardHead.append(b);
      } else {
        if (this.hooks.drawStructure) {
          cardHead.append(btn(
            `${HEXAGON}<span class="sp-pill-txt">Edit…</span>`,
            'Edit this species in the structure editor',
            'sp-struct sp-struct-pill',
            () => this.hooks.drawStructure!(id, k),
            'draw-struct',
          ));
        }
        const b = btn('<span class="sp-pill-aa">Aa</span><span class="sp-pill-txt">Text</span>', 'Switch species back to a typed text formula', 'sp-struct sp-struct-pill', () => this.hooks.toText(id, k), 'slot-text');
        b.setAttribute('aria-pressed', 'true');
        cardHead.append(b);
      }
      if (canRemoveSlot(read, k)) {
        cardHead.append(btn('×', net || tree ? `Remove species ${k + 1}` : `Remove species ${k + 1} and the step after it`, 'sp-x', () => this.hooks.remove(id, k)));
      }
      body.append(cardHead);

      const spRow = document.createElement('div');
      spRow.className = 'sp-card-species-row';
      const spFieldLab = document.createElement('span');
      spFieldLab.className = 'sp-card-field-label';
      spFieldLab.textContent = 'Species';
      let spControl: HTMLElement;
      if (slot.caption !== undefined) {
        this.rowOf.set(`s${k}`, `c${slot.caption}`);
        spControl = field(`s${k}`, runParts(doc.captions.get(slot.caption)?.runs ?? []), 'Species', `Species ${k + 1}`, (v) => this.hooks.slotRuns(id, k, v));
      } else if (slot.holder !== undefined) {
        const h = slot.holder;
        spControl = btn(
          this.hooks.drawStructure ? 'Draw…' : slotName(doc, slot),
          this.hooks.drawStructure ? 'Draw a 2-D chemical structure for this species' : 'Select the structure box on the page to draw or paste (Ctrl+V)',
          'sp-holder',
          () => (this.hooks.drawStructure ? this.hooks.drawStructure(id, k) : this.hooks.selectHolder(h)),
        );
      } else {
        spControl = Object.assign(document.createElement('span'), { className: 'sp-fixed', textContent: slotName(doc, slot), title: '2-D structure' });
      }
      spRow.append(spFieldLab, spControl);
      body.append(spRow);

      if (stepIdx !== null) {
        const stepSec = buildStepSubsection(stepIdx, isCycleStep);
        if (stepSec) body.append(stepSec);
      }

      li.append(summary, body);
      li.addEventListener('pointerenter', () => this.hooks.hot?.(id, k));
      li.addEventListener('pointerleave', () => {
        const focusedSlot = /^s(\d+)$/.exec(this.caretKey());
        this.hooks.hot?.(id, focusedSlot ? Number(focusedSlot[1]) : null);
      });
      li.addEventListener('dragstart', (e) => {
        this.dragFrom = k;
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', String(k));
        }
        li.classList.add('dragging');
      });
      li.addEventListener('dragend', () => {
        this.dragFrom = null;
        li.classList.remove('dragging');
        clearDropMarks();
        this.settleSoon();
      });
      li.addEventListener('dragover', (e) => {
        if (this.dragFrom === null || !canDrop(this.dragFrom, k)) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        clearDropMarks();
        if (this.dragFrom === k) return;
        const rect = li.getBoundingClientRect();
        const before = e.clientY < rect.top + rect.height / 2;
        li.classList.toggle('drop-before', before);
        li.classList.toggle('drop-after', !before);
      });
      li.addEventListener('dragleave', () => {
        li.classList.remove('drop-before', 'drop-after');
      });
      li.addEventListener('drop', (e) => {
        e.preventDefault();
        const rect = li.getBoundingClientRect();
        const before = li.classList.contains('drop-before')
          || (!li.classList.contains('drop-after') && e.clientY < rect.top + rect.height / 2);
        clearDropMarks();
        const from = this.dragFrom;
        this.dragFrom = null;
        if (from === null || from === k) return;
        const rawTarget = before
          ? (from < k ? k - 1 : k)
          : (from < k ? k : k + 1);
        const target = Math.max(0, Math.min(read.slots.length - 1, rawTarget));
        if (target !== from && canDrop(from, target)) {
          this.expandedSlot = target;
          this.hooks.move(id, from, target);
        }
      });
      return li;
    };

    const put = (...rows: (HTMLElement | null)[]) => { for (const r of rows) if (r) list.append(r); };
    if (tree) {
      this.treeRows(id, read, { slotCard, stepOnlyRow, put, btn });
    } else if (!net) {
      read.slots.forEach((_, k) => {
        const at = read.links.findIndex((x) => x.from === k);
        put(slotCard(k, at >= 0 ? at : null, cycle, read.chain));
      });
    } else {
      this.netRows(id, read, { slotCard, stepOnlyRow, put, btn, field });
    }
    drawer.append(list);

    const foot = document.createElement('div');
    foot.className = 'sp-foot';
    const left = document.createElement('div');
    left.className = 'sp-foot-left';
    const hasPrimaryAdd = round || read.chain || !!tree;
    const hasExtraAdd = supportsBranch || round;
    if (hasPrimaryAdd || hasExtraAdd) {
      const splitAdd = document.createElement('div');
      splitAdd.className = 'sp-split-add';
      if (hasPrimaryAdd) {
        splitAdd.append(btn(
          '+ Step',
          'Add step and species',
          'sp-act sp-add-step sp-split-main',
          () => this.addPrimaryStep(id, read, round),
          'add-step',
        ));
      }
      if (hasExtraAdd) {
        const addMenuBtn = btn(
          '▾',
          'More add options: Loop, Branch, or Off-cycle species',
          'sp-act sp-add-menu sp-split-drop',
          () => this.addMenu(id, addMenuBtn, read, round),
          'add-menu',
        );
        addMenuBtn.setAttribute('aria-haspopup', 'menu');
        splitAdd.append(addMenuBtn);
      }
      left.append(splitAdd);
    }

    const right = document.createElement('div');
    right.className = 'sp-foot-right';
    right.append(btn('Ungroup…', 'Ungroup into ordinary structures, text, and arrows', 'sp-ungroup', () => { void this.confirmUngroup(id); }, 'ungroup'));
    foot.append(left, right);
    drawer.append(foot);

    this.el.append(drawer);
    this.showState();
  }

  /** Confirm before ungrouping a Smart Scheme into ordinary drawing objects. */
  private async confirmUngroup(id: number): Promise<void> {
    const pick = await askChoice(
      'Ungroup Smart Scheme',
      'Ungroup into ordinary structures, text, and arrows? Automatic layout and Smart Scheme controls will no longer be available for this scheme.',
      [
        { value: 'cancel', label: 'Cancel', focus: true },
        { value: 'ungroup', label: 'Ungroup', primary: true },
      ],
      'cancel',
    );
    if (pick === 'ungroup') this.hooks.ungroup(id);
  }

  /**
   * The rows of a cycle of several loops: a heading for each loop (what is written in its middle,
   * add a species, remove the loop), its own species and steps under it, then the species off
   * the cycle.
   */
  private netRows(id: number, read: SmartRead, h: {
    slotCard(k: number, stepIdx: number | null, isCycleStep: boolean, drag: boolean, extraBadge?: HTMLElement): HTMLLIElement;
    stepOnlyRow(k: number, round: boolean): HTMLLIElement | null;
    put(...rows: (HTMLElement | null)[]): void;
    btn(label: string, title: string, cls: string, f: () => void): HTMLButtonElement;
    field(key: string, value: TextPart[], placeholder: string, label: string, done: (v: TextPart[]) => void): HTMLDivElement;
  }): void {
    const doc = this.hooks.doc(), net = read.net!;
    const middles = loopMiddles(doc, this.hooks.measure(), id, read);
    const heading = (text: string, tip: string): HTMLLIElement => {
      const li = document.createElement('li');
      li.className = 'sp-loop';
      const name = document.createElement('span');
      name.className = 'sp-loop-name';
      name.textContent = text;
      name.title = tip;
      li.append(name);
      return li;
    };
    const names = (ks: number[]) => ks.map((k) => k + 1).join(', ');
    net.loops.forEach((lp, i) => {
      const j = net.joins.find((x) => x.child === i);
      const how = !j ? 'Primary catalytic loop' : j.kind === 'share' ? `Shares species ${j.node + 1} with loop ${j.parent + 1}` : j.kind === 'fused' ? `Shares species ${names(j.path)} with loop ${j.parent + 1}` : j.kind === 'mesh' ? `Coupled with loop ${j.parent + 1} where two steps meet` : 'Beside the primary cycle';
      const head = heading(`Loop ${i + 1}`, how);
      if (j && j.kind !== 'beside') {
        const tag = document.createElement('span');
        tag.className = 'sp-loop-how';
        tag.textContent = j.kind === 'mesh' ? `coupled with loop ${j.parent + 1}` : `shares ${j.kind === 'share' ? j.node + 1 : `${j.path[0] + 1}–${j.path[j.path.length - 1] + 1}`}`;
        tag.title = how;
        head.append(tag);
      }
      const cap = middles[i] !== undefined ? doc.captions.get(middles[i]!) : undefined;
      const mid = h.field(`m${i}`, runParts(cap?.runs ?? []), '[PdLₙ]', `Cycle center of loop ${i + 1}`, (v) => this.hooks.loopMiddle(id, i, v));
      mid.classList.add('sp-loop-mid');
      mid.title = 'Label in the center of the loop';
      if (cap) this.rowOf.set(`m${i}`, `c${cap.id}`);
      head.append(mid);
      head.append(h.btn('+', `Add a species at the end of loop ${i + 1}`, 'sp-x sp-loop-add', () => this.hooks.add(id, lp.slots[lp.slots.length - 1], lp.links[lp.links.length - 1])));
      if (i > 0) head.append(h.btn('×', `Remove Loop ${i + 1}`, 'sp-x', () => this.hooks.removeLoop(id, i)));
      h.put(head);
      const leaves = j?.kind === 'share' ? j.node : j?.kind === 'fused' ? j.path[j.path.length - 1] : undefined;
      if (leaves !== undefined) {
        const ref = document.createElement('li');
        ref.className = 'sp-slot sp-shared';
        const num = document.createElement('span');
        num.className = 'sp-num';
        num.textContent = String(leaves + 1);
        const name = Object.assign(document.createElement('span'), { className: 'sp-fixed', textContent: slotName(doc, read.slots[leaves]), title: `Species ${leaves + 1}, shared with loop ${j!.parent + 1}: edit it in loop ${j!.parent + 1}` });
        ref.append(num, name);
        h.put(ref, h.stepOnlyRow(lp.links[lp.slots.indexOf(leaves)], true));
      }
      for (const k of lp.own) {
        const stIdx = lp.links[lp.slots.indexOf(k)];
        h.put(h.slotCard(k, stIdx !== undefined ? stIdx : null, true, lp.own.length > 1));
      }
    });
    if (net.tails.length) {
      h.put(heading('Off-Cycle', 'Off-cycle species: precatalysts, resting states or side pathways'));
      for (const t of net.tails) t.slots.forEach((k, q) => {
        const l = read.links[t.links[q]];
        const tag = document.createElement('span');
        tag.className = 'sp-loop-how';
        const onto = l.from === k ? l.to : l.from;
        tag.textContent = l.arrow.equilibrium ? `⇌ ${onto + 1}` : l.from === k ? `→ ${onto + 1}` : `← ${onto + 1}`;
        tag.title = l.arrow.equilibrium ? `In equilibrium with species ${onto + 1}` : l.from === k ? `Leads to species ${onto + 1}` : `Comes from species ${onto + 1}`;
        h.put(h.slotCard(k, t.links[q] ?? null, false, t.slots.length > 1, tag));
      });
    }
  }

  /**
   * The rows of a scheme that branches: its main route under a heading, then each branch under
   * its own (where it joins, reverse direction, add a species, remove branch).
   */
  private treeRows(id: number, read: SmartRead, h: {
    slotCard(k: number, stepIdx: number | null, isCycleStep: boolean, drag: boolean): HTMLLIElement;
    stepOnlyRow(k: number, round: boolean): HTMLLIElement | null;
    put(...rows: (HTMLElement | null)[]): void;
    btn(label: string, title: string, cls: string, f: () => void): HTMLButtonElement;
  }): void {
    const tree = read.tree!;
    tree.runs.forEach((run, i) => {
      const li = document.createElement('li');
      li.className = 'sp-loop';
      const name = document.createElement('span');
      name.className = 'sp-loop-name';
      const main = run.parent === undefined;
      name.textContent = !main ? 'Branch' : i === 0 ? 'Main Route' : `Route ${tree.runs.slice(0, i + 1).filter((r) => r.parent === undefined).length}`;
      li.append(name);
      const first = run.slots[0], last = run.slots[run.slots.length - 1];
      if (!main) {
        const tag = document.createElement('span');
        tag.className = 'sp-loop-how';
        const both = read.links[run.via!]?.arrow.equilibrium;
        tag.textContent = both ? `⇌ ${run.at! + 1}` : run.dir === 'in' ? `into ${run.at! + 1}` : `from ${run.at! + 1}`;
        tag.title = both ? `In equilibrium with species ${run.at! + 1}` : run.dir === 'in' ? `Leads into species ${run.at! + 1}` : `Leads away from species ${run.at! + 1}`;
        li.append(tag);
      }
      const gap = document.createElement('span');
      gap.className = 'sp-loop-gap';
      li.append(gap);
      if (!main && !read.links[run.via!]?.arrow.equilibrium) {
        li.append(h.btn('⇄', run.dir === 'in' ? 'Reverse: make this branch lead away from the species it joins' : 'Reverse: make this branch lead into the species it joins', 'sp-x sp-loop-turn', () => this.hooks.reverseStep(id, run.via!)));
      }
      if (run.dir === 'in') li.append(h.btn('+', 'Add a species at the start of this branch', 'sp-x sp-loop-add', () => this.hooks.addBranch(id, first, 'in')));
      else if (!read.links.some((l) => l.from === last)) li.append(h.btn('+', main ? 'Add a species at the end of the main route' : 'Add a species at the end of this branch', 'sp-x sp-loop-add', () => this.hooks.add(id, last)));
      if (!main) li.append(h.btn('×', 'Remove Branch', 'sp-x', () => this.hooks.removeBranch(id, i)));
      h.put(li);
      if (run.dir === 'out') h.put(h.stepOnlyRow(run.via!, false));
      run.slots.forEach((k, q) => {
        const outStep = q < run.links.length ? run.links[q] : run.dir === 'in' ? run.via! : null;
        h.put(h.slotCard(k, outStep, false, run.slots.length > 1));
      });
    });
    // steps between two species already on a route (a route that converges): a row each, so their text can be typed too
    for (const k of tree.extra) {
      const l = read.links[k];
      if (!l) continue;
      const li = document.createElement('li');
      li.className = 'sp-loop';
      const name = document.createElement('span');
      name.className = 'sp-loop-name';
      name.textContent = 'Converging Step';
      const tag = document.createElement('span');
      tag.className = 'sp-loop-how';
      tag.textContent = l.arrow.equilibrium ? `${l.from + 1} ⇌ ${l.to + 1}` : `${l.from + 1} → ${l.to + 1}`;
      tag.title = l.arrow.equilibrium ? `Species ${l.from + 1} in equilibrium with species ${l.to + 1}` : `From species ${l.from + 1} to species ${l.to + 1}`;
      li.append(name, tag);
      h.put(li, h.stepOnlyRow(k, false));
    }
  }

  /** The key of the Text Pane row last typed in, when that row is still one of the rows shown (else ''). */
  private caretKey(): string { return this.fields.has(this.activeKey) ? this.activeKey : ''; }

  /** What Add Loop and Add Off-Cycle Species offer for this cycle, starting at `at` (else where the cursor is). */
  private loopAsk(read: SmartRead, at?: { slot?: number; step?: number }) {
    const doc = this.hooks.doc();
    const species = read.slots.map((sl, k) => ({ k, name: slotName(doc, sl) }));
    const key = this.caretKey();
    const row = /^s(\d+)$/.exec(key), stepRow = /^p(\d+)/.exec(key);
    let step = at ? at.step : stepRow ? Number(stepRow[1]) : undefined;
    if (step !== undefined && !read.links[step]) step = undefined;
    let slot = at?.slot ?? (step !== undefined ? read.links[step]?.from : row ? Number(row[1]) : undefined) ?? 0;
    if (!read.slots[slot]) slot = 0;
    const steps = read.links.map((l, k) => ({ k, from: l.from, to: l.to, name: stepParts(doc, l, 'inside').map((p) => p.text).join('') }));
    const loops = read.net ? read.net.loops.map((lp) => lp.slots) : [read.slots.map((_, i) => i)];
    const round = steps.filter((x) => loops.filter((lp) => lp.includes(x.from) && lp.includes(x.to)).length === 1 && !(read.net?.tails.some((t) => t.links.includes(x.k))));
    return { species, steps: round, loops, slot, step };
  }

  /** The button a menu was opened from, or the one that took its place when the rows were drawn again since. */
  private anchorNow(anchor: HTMLElement): HTMLElement {
    return anchor.isConnected ? anchor : this.el.querySelector<HTMLElement>('.sp-add-menu') ?? this.el;
  }

  private openLoop(id: number, anchor: HTMLElement, read: SmartRead, at?: { slot?: number; step?: number }): void {
    void askLoop(this.anchorNow(anchor), this.loopAsk(read, at)).then((got) => { if (got) this.hooks.addLoop(id, got.join, got.count); });
  }

  private openBranch(id: number, anchor: HTMLElement, read: SmartRead, at?: { slot?: number; step?: number }): void {
    const { species, slot } = this.loopAsk(read, at);
    const line = !read.net && !read.closed;
    void askBranch(this.anchorNow(anchor), { species, slot, ...(line ? { line } : {}) }).then((got) => { if (got) this.hooks.addBranch(id, got.slot, got.dir); });
  }

  /**
   * Add Loop… or Add Off-Cycle Species… from a menu (a right-click on the cycle): the same
   * popout as the bar's + Loop / + Branch opens, starting at the species or step that was clicked.
   */
  ask(what: 'loop' | 'branch', at?: { slot?: number; step?: number }): boolean {
    const id = this.shown;
    if (id === null) return false;
    const read = readSmart(this.hooks.doc(), this.hooks.measure(), id);
    const data = this.hooks.doc().shapes.get(id)?.smart;
    if (!read || !data || smartIsFree(data, read)) return false;
    const round = smartLayoutOf(data, read) === 'cycle' && (!!read.net || (read.chain && read.closed));
    if (what === 'loop' ? !round : !round && (read.closed || !(read.chain || read.tree))) return false;
    const anchor = this.el.querySelector<HTMLElement>(what === 'loop' ? '[data-sp-act="add-loop"]' : '[data-sp-act="add-branch"]')
      ?? this.el.querySelector<HTMLElement>('.sp-add-menu')
      ?? this.el;
    if (what === 'loop') this.openLoop(id, anchor, read, at); else this.openBranch(id, anchor, read, at);
    return true;
  }

  /** The split-button ▾ menu: extra add commands (Loop, Branch, or Off-Cycle Species). */
  private addMenu(id: number, anchor: HTMLElement, read: SmartRead, round = true): void {
    const r = anchor.getBoundingClientRect();
    const pick = this.currentPick(id);
    if (!round) {
      popupMenu(r.left, r.bottom + 2, [
        ['Branch…', () => this.openBranch(id, anchor, read, pick)],
      ]);
      return;
    }
    popupMenu(r.left, r.bottom + 2, [
      ['Loop…', () => this.openLoop(id, anchor, read, pick)],
      ['Off-Cycle Species…', () => this.openBranch(id, anchor, read, pick)],
    ]);
  }

  /** Dragging the grip or header moves the pane; release at an edge of the drawing to dock there. */
  private wireDrag(head: HTMLElement): void {
    head.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('button, input, select, label, .info-icon, [contenteditable="true"]') || !dragPress(e)) return;
      e.preventDefault();
      const box = this.host?.closest<HTMLElement>('.toolbox') ?? null;
      const r = (box ?? this.el).getBoundingClientRect();
      const dx = e.clientX - r.left, dy = e.clientY - r.top;
      let moved = false;
      head.setPointerCapture?.(e.pointerId);
      const move = (m: PointerEvent) => {
        if (!moved && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 4) return;
        moved = true;
        if (box) { box.style.transform = `translate(${Math.round(m.clientX - e.clientX)}px, ${Math.round(m.clientY - e.clientY)}px)`; box.style.zIndex = '50'; return; }
        this.el.style.left = `${Math.round(m.clientX - dx)}px`;
        this.el.style.top = `${Math.round(m.clientY - dy)}px`;
      };
      const up = (u: PointerEvent) => {
        head.removeEventListener('pointermove', move);
        head.removeEventListener('pointerup', up);
        head.removeEventListener('pointercancel', up);
        if (box) { box.style.transform = ''; box.style.zIndex = ''; }
        if (!moved || u.type === 'pointercancel') return;
        const w = this.hooks.work();
        const dock = dropTarget(u.clientX, u.clientY, { left: w.left, top: w.top, right: w.right, bottom: w.bottom });
        this.hooks.dock(dock === 'float' ? { dock, x: Math.round(u.clientX - dx), y: Math.round(u.clientY - dy) } : { dock });
      };
      head.addEventListener('pointermove', move);
      head.addEventListener('pointerup', up);
      head.addEventListener('pointercancel', up);
    });
  }

  /** Put the cursor in the row of a species just added (all its text selected, to type over). */
  focusCaption(frame: number, caption: number): void {
    // (it is called with the press over: the rows are drawn now, for the caret to go in)
    this.pressed = false;
    this.focusAt = null;
    this.untuckedFor = frame;
    this.folded = false;
    const read = readSmart(this.hooks.doc(), this.hooks.measure(), frame);
    const k = read?.slots.findIndex((s) => s.caption === caption) ?? -1;
    if (k >= 0) {
      this.expandedSlot = k;
      this.lastExpandedScheme = frame;
    }
    this.refresh();
    if (this.shown !== frame || k < 0) return;
    this.expandCardDom(k);
    this.fields.get(`s${k}`)?.focusAll();
  }

  /**
   * The formatting bar: bold, italic, underline, subscript, superscript, chemical interpretation
   * and symbols, shown only while a row or inline field is being typed in.
   */
  private formatBar(btn: (label: string, title: string, cls: string, f: () => void) => HTMLButtonElement): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'sp-bar-wrap';
    const bar = document.createElement('div');
    bar.className = 'sp-bar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Text formatting');
    const on = (f: (r: RichField) => void) => () => { const r = this.active; if (r && document.activeElement === r.el) f(r); };
    const bold = btn('<b>B</b>', 'Bold (Ctrl+B)', 'sp-fmt sp-bold', on((r) => r.toggleLook('bold')));
    const italic = btn('<i>I</i>', 'Italic (Ctrl+I)', 'sp-fmt sp-italic', on((r) => r.toggleLook('italic')));
    const under = btn('<u>U</u>', 'Underline (Ctrl+U)', 'sp-fmt sp-under', on((r) => r.toggleLook('underline')));
    const sub = btn('X<sub>2</sub>', 'Subscript (Ctrl+=)', 'sp-fmt sp-sub', on((r) => r.toggle('sub')));
    const sup = btn('X<sup>2</sup>', 'Superscript (Ctrl+Shift+=)', 'sp-fmt sp-sup', on((r) => r.toggle('sup')));
    const chem = btn('Chem', 'Chemical interpretation: numbers in formulas become subscripts automatically as you type', 'sp-fmt sp-chem', () => {
      chemOn = !chemOn;
      try { localStorage.setItem('smartPaneChem', chemOn ? 'on' : 'off'); } catch { /* not kept */ }
      const r = this.active;
      if (r && document.activeElement === r.el) r.rechem();
      this.showState();
    });
    const gap = document.createElement('span');
    gap.className = 'sp-bar-gap';
    // (one a ChemDraw file can't hold says so, as Insert ▸ Symbol does)
    const sym = (c: string, name: string) => btn(c, [`Insert ${name}`, unsavableNote(c)].filter(Boolean).join('. '), 'sp-fmt sp-sym', on((r) => r.insert(c)));
    const more = btn('Ω ▾', 'Symbol… (Greek letters, arrows, charges and more)', 'sp-fmt sp-more', () => { this.symbols = !this.symbols; this.showState(); });
    bar.append(bold, italic, under, sub, sup, chem, gap, sym('‡', '‡ (transition state)'), sym('′', 'prime'), sym('°', 'degree sign'), sym('•', 'dot (radical)'), more);
    const grid = document.createElement('div');
    grid.className = 'sp-symbols';
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', 'Symbols');
    for (const [c, name] of SYMBOLS) grid.append(sym(c, name));
    wrap.addEventListener('mousedown', (e) => { if ((e.target as HTMLElement).closest('button')) e.preventDefault(); });
    wrap.append(bar, grid);
    this.bar = wrap;
    this.formatBarEl = bar;
    this.showState();
    return wrap;
  }

  /** The bar shows what is active where the cursor is, and hides whenever no field has focus. */
  private showState(): void {
    const w = this.bar;
    if (!w) return;
    const r = this.active && document.activeElement === this.active.el ? this.active : null;
    const open = !!r || this.symbols;
    // (shown or hidden under a press, it would move the row from under the pointer: a drag over its text would select nothing)
    if (!this.pressed) {
      w.hidden = !open;
      if (this.formatBarEl) this.formatBarEl.hidden = !open;
    }
    for (const b of w.querySelectorAll<HTMLButtonElement>('.sp-bold, .sp-italic, .sp-under, .sp-sub, .sp-sup, .sp-sym')) b.disabled = !r;
    const press = (cls: string, v: boolean) => w.querySelector(cls)?.setAttribute('aria-pressed', String(v));
    press('.sp-bold', !!r?.hasLook('bold'));
    press('.sp-italic', !!r?.hasLook('italic'));
    press('.sp-under', !!r?.hasLook('underline'));
    press('.sp-sub', !!r?.state('sub'));
    press('.sp-sup', !!r?.state('sup'));
    press('.sp-chem', chemOn);
    press('.sp-more', this.symbols);
    w.querySelector<HTMLElement>('.sp-symbols')!.hidden = !this.symbols || !open;
  }
}
