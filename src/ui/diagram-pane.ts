// Contextual quick-controls card beside a selected diagram frame on the Canvas:
// - SmartArt Diagram (`sh.diagram`): live Outline Table with hierarchy-aware indent/outdent,
//   inline text inputs, per-row structure button, and + Add Item / Edit… footer.
// - Energy Diagram (`sh.energy`): simplified Bulk Table (pathway selector, Species + Energy rows,
//   + Species / Edit… footer) plus a top-right Gear Settings Flyout in `popupHost()`.
// - Coordination / MO / Newman / Crystal / TLC / Gel frames: 1-click scientific quick controls.

import { radioArrowKeys, rovingTabStop } from './radio-keys';
import type { Contents, Doc, Shape } from '../model';
import type { Rect } from '../geom';
import { besideSpot } from './beside';
import { energyZero, isTsLabel, keptZero, labelFromParts, labelParts, nextTsName, type LabelPart, type EnergyData, type EnergyLook, type EnergyPath, type EnergyPoint } from '../design/energy';
import { HARTREE } from '../chem/qm-output';
import { GEL_LOOKS, TLC_LOOKS, type PlateData } from '../design/plates';
import {
  DIAGRAM_BY_ID, diagramStructureLines, readDiagramStructures, type DiagramData,
} from '../design/diagrams';
import {
  fromRows, losesStructure, readRow, rowIcon, rowLane, rowsOf, rowWithParts, usesHierarchy, type DiagramRow, type RowParts,
} from '../design/diagram-rows';
import {
  MO_ATOMS, MO_CUSTOM, MO_MOLECULES, MO_TWO_ATOMS,
  moCounts, moMolecule, moParts, moPeriod, moSides, parseMarkup, pickMolecule, setSides,
  type MoSpec,
} from '../design/mo';
import { mixingMatters } from './mo-mix';
import {
  D_GEOMETRIES, dReadout, dSplitChemWarning, ionD, lfseMarkup, setDSplit, spinMatters, splitLevels, supDigits,
  type DGeometry, type DSplit,
} from '../design/dsplit';
import { popupHost } from './popup-host';
import { keyForWindowOver } from './window-drop';
import { windowFoot } from './float-box';

export interface DiagramPaneHooks {
  doc(): Doc;
  shown(): boolean;
  selected(): number | null;
  screenRect(r: Rect): Rect;
  area(): Rect;
  /** What floats over the drawing (the Style panel, the Drawing Tools), for the card to stay clear of. */
  taken?(): Rect[];
  edit(id: number): void;
  // (onto: the undo step the change belongs to, more typing in one field; left out, a step of its own)
  restyleEnergy(id: number, patch: Partial<EnergyData>, onto?: object): void;
  restylePlate(id: number, patch: Partial<PlateData>, onto?: object): void;
  restyleNewman(id: number, patch: Partial<NonNullable<Shape['newman']>['look']>): void;
  restyleDiagram(id: number, patch: Partial<DiagramData>, structures?: Record<string, Contents>, onto?: object): void;
  /** Take back the newest undo step, which typing made and then undid by hand, as if it was never made. */
  forget?(id: number, step: object): void;
  editDiagramStructure?(frameId: number, lineOneBased: number): void;
  thumbStructure?(contents: Contents, canvas: HTMLCanvasElement): void;
  /** Say why a change wasn't made. */
  notice?(text: string): void;
}

type Opt<T extends string = string> = [T, string];

const SUP_DIGITS: Record<string, string> = {
  0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹',
  '+': '⁺', '−': '⁻', '-': '⁻',
};

const ENERGY_UNITS: Opt[] = [
  ['kcal/mol', 'kcal/mol'],
  ['kJ/mol', 'kJ/mol'],
  ['eV', 'eV'],
];

/** Markup as plain text with Unicode superscripts (Co³⁺, d⁶). */
function supText(markup: string): string {
  return parseMarkup(markup)
    .map((p) => (p.sup && [...p.text].every((c) => c in SUP_DIGITS) ? [...p.text].map((c) => SUP_DIGITS[c]).join('') : p.text))
    .join('');
}

/** Rich text (markup or older diagram text) appended into an element with real sub and sup nodes. */
function richInto(mo: MoSpec, text: string, into: HTMLElement): void {
  for (const p of moParts(mo, text)) {
    if (p.sub || p.sup) {
      const el = document.createElement(p.sub ? 'sub' : 'sup');
      el.textContent = p.text;
      into.append(el);
    } else into.append(p.text);
  }
}

function isSupportedFrame(sh: Shape | undefined): sh is Shape {
  if (!sh || sh.smart) return false;
  return !!(sh.energy || sh.plate || sh.newman || sh.torsion || sh.diagram);
}

function isSawhorse(d: NonNullable<Shape['newman']>): boolean {
  return d.kind === 'sawhorse' || (d.look as { kind?: string }).kind === 'sawhorse';
}

function moCanMix(mo: MoSpec): boolean {
  if (moMolecule(mo.molecule)) return false;
  const sides = moSides(mo);
  return mixingMatters(sides.left, sides.right);
}

/**
 * An energy in another unit, `perHartree` of it a hartree: to a ten-millionth of a kcal/mol, so that a small one isn't made 0
 * and one that comes back to the unit it was typed in is, to four decimals, the number typed (the shortest one that near it).
 */
function inUnit(v: number, ratio: number, perHartree: number): number {
  const got = v * ratio, kcal = perHartree / HARTREE['kcal/mol'];
  for (let d = 0; d < 12; d++) {
    const out = Number(got.toFixed(d));
    if (Math.abs(out - got) < (d <= 4 ? 1e-6 : 1e-7) * kcal && (out !== 0 || got === 0)) return out;
  }
  return got;
}

/** The species that has the only energies of the diagram (without it nothing would be drawn), or -1. */
function lastEnergy(d: EnergyData): number {
  const having = new Set<number>();
  for (const p of d.paths) p.points.forEach((q, i) => { if (q.g !== null && isFinite(q.g)) having.add(i); });
  return having.size === 1 ? [...having][0] : -1;
}

/** Convert an `EnergyData`'s finite energies when switching between kcal/mol, kJ/mol and eV. */
function convertEnergyUnit(d: EnergyData, nextUnit: string): Partial<EnergyData> {
  if (d.unit === nextUnit) return { unit: nextUnit };
  const toK = HARTREE[nextUnit];
  const fromK = HARTREE[d.unit];
  if (!toK || !fromK) return { unit: nextUnit };
  const ratio = toK / fromK;
  const round3 = (v: number) => Math.round(v * 1000) / 1000;
  const paths = d.paths.map((p) => {
    // the file energy the numbers are measured from (the first species', or one since deleted): used only while every
    // imported state still sits where it says (one typed over keeps no eh); otherwise every energy is scaled
    const zero = energyZero(p, d.quantity, d.unit);
    // (the one that fits best: a free energy close to the electronic one fits nearly as well)
    const off = (ref: number) => p.points.reduce((most, pt) =>
      (pt.eh === undefined || pt.g === null || !isFinite(pt.g) ? most : Math.max(most, Math.abs((pt.eh - ref) * fromK - pt.g))), 0);
    // (the kind these energies are of, where the file says, before the best fit)
    const exact = Object.entries(zero ?? {}).find(([k, ref]) => off(ref) <= 0.01 && p.points.every((pt) => pt.eh === undefined || pt.ehs?.[k as 'G' | 'H' | 'E'] === pt.eh))?.[1];
    const refEh = exact ?? Object.values(zero ?? {}).map((ref) => ({ ref, off: off(ref) })).filter((x) => x.off <= 0.01).sort((a, b) => a.off - b.off)[0]?.ref;
    const points: EnergyPoint[] = p.points.map((pt) => {
      if (pt.eh !== undefined && refEh !== undefined) {
        return { ...pt, g: round3((pt.eh - refEh) * toK) };
      }
      if (pt.g !== null && isFinite(pt.g)) {
        return { ...pt, g: inUnit(pt.g, ratio, toK) };
      }
      return { ...pt };
    });
    // (kept with the pathway: numbers rounded in another unit may no longer say it)
    const { zero: _zero, ...rest } = p;
    return { ...rest, points, ...keptZero(points, zero) };
  });
  return { unit: nextUnit, paths };
}

/** Parse a typed energy string (accepting Unicode minus `−` / `–` and decimal comma). `done`: typing is over, so "12." is 12. */
function parseEnergyInput(raw: string, done = false): { valid: boolean; value: number | null; incomplete: boolean } {
  let s = raw.trim().replace(/[−–]/g, '-').replace(/,/g, '.');
  if (done && /^[^.]*\d\.$/.test(s)) s = s.slice(0, -1);
  if (!s) return { valid: true, value: null, incomplete: false };
  if (s === '-' || s === '+' || s === '.' || s === '-.' || s === '+.' || /\.$/.test(s)) {
    return { valid: false, value: null, incomplete: true };
  }
  const v = Number(s);
  return isFinite(v) ? { valid: true, value: v, incomplete: false } : { valid: false, value: null, incomplete: false };
}

/** Sensible default label for a newly appended top-level diagram item. */
function nextDiagramItemLabel(d: DiagramData, nextNumber: number): string {
  const cat = DIAGRAM_BY_ID.get(d.layout)?.category;
  const stepLike = cat === 'Process' || cat === 'Cycle';
  const word = stepLike ? `Step ${nextNumber}` : `Item ${nextNumber}`;
  if (d.layout === 'swimlane') {
    const lastLane = rowsOf(d)
      .filter((r) => r.level === 0)
      .map((r) => rowLane(r).lane)
      .filter(Boolean)
      .pop();
    return lastLane ? `${lastLane}: ${word}` : word;
  }
  return word;
}

/** Sensible next species name & energy when appending a state to an Energy Diagram pathway. */
function nextEnergySpecies(d: EnergyData, pathIdx: number): { label: string; g: number } {
  const pts = d.paths[pathIdx]?.points ?? [];
  const existing = new Set(pts.map((p) => p.label.trim()).filter(Boolean));
  const shown = pts.filter((p) => p.g !== null && isFinite(p.g));
  const last = shown[shown.length - 1];
  const lastIsPeak = !!last && isTsLabel(last.label, last.rich);
  let label = `Species ${pts.length + 1}`;
  if (!lastIsPeak) {
    label = nextTsName(existing);
  } else if (!existing.has('P')) {
    label = 'P';
  } else if (!existing.has('Int')) {
    label = 'Int';
  } else {
    for (let k = 1; k <= 99; k++) {
      if (!existing.has(`Int${k}`)) { label = `Int${k}`; break; }
    }
  }
  const baseG = last?.g ?? 0;
  const g = Math.round((baseG + (lastIsPeak ? -6 : 8)) * 10) / 10;
  return { label, g };
}

function outlineRowDisplay(row: DiagramRow, layout: string): string {
  if (/^\[\s*\]$/.test(row.label.trim())) return '';
  if (layout === 'icon-list' && row.level === 0) return rowIcon(row).words;
  return row.label;
}

/** The row with the text typed in its box; `held` and `was`: its pieces (an icon list's icon, not read again as its words are typed) and its looks when the box was entered. */
function applyOutlineRowText(prev: DiagramRow, rawText: string, layout: string, held: RowParts, was?: LabelPart[]): DiagramRow {
  const trimmed = rawText.trim();
  if (!trimmed) {
    if (layout === 'icon-list' && prev.level === 0) {
      const ic = held.icon;
      return ic ? { level: prev.level, label: `[${ic}]` } : { level: prev.level, label: '[]' };
    }
    return { level: prev.level, label: '[]' };
  }
  if (layout === 'icon-list' && prev.level === 0) {
    const rich = held.wordsRich && labelParts(rawText, held.wordsRich) === held.wordsRich ? held.wordsRich : undefined;
    return rowWithParts({ ...prev, parts: held }, { words: rawText, wordsRich: rich }, layout);
  }
  return {
    level: prev.level,
    label: rawText,
    ...richOf(rawText, prev.rich, was),
  };
}

const sameLook = (a: LabelPart, b: LabelPart): boolean => (['sub', 'sup', 'bold', 'italic', 'underline'] as const).every((k) => !!a[k] === !!b[k]);

/** The looks a name keeps with the text typed in its box: its own, or those it had when the box was entered, once it says the same words again (a letter typed and deleted). */
function richOf(text: string, ...held: (LabelPart[] | undefined)[]): { rich?: LabelPart[] } {
  const rich = held.find((h) => h && labelParts(text, h) === h), read = labelParts(text);
  if (!rich) return {};
  // (raised or lowered by hand in the box, X_{a} to X^{a}: where its letters sit is as typed, the rest of its looks stay)
  const words = (ps: LabelPart[]) => ps.map((p) => p.text).join('');
  if (words(read) !== words(rich) || labelFromParts(rich).label === text) return { rich };
  const looks = rich.flatMap((p) => Array.from({ length: p.text.length }, () => p));
  let i = 0;
  const as = labelFromParts(read.flatMap(({ text: t, sub, sup }) => [...t].map((c): LabelPart => {
    const { sub: _b, sup: _p, text: _t, ...look } = looks[i];
    i += c.length;
    return { ...look, text: c, ...(sub ? { sub } : {}), ...(sup ? { sup } : {}) };
  })).reduce<LabelPart[]>((out, p) => { const last = out[out.length - 1]; if (last && sameLook(last, p)) last.text += p.text; else out.push({ ...p }); return out; }, []));
  return as.rich ? { rich: as.rich } : {};
}

/** What a route's energies are measured from, leaving out species `k`: to tell whether an energy read from a file is still the one its number says. */
const zeroOf = (p: EnergyPath, k: number, d: { quantity?: string; unit?: string }): string | undefined => JSON.stringify(energyZero({ ...(p.zero ? { zero: p.zero } : {}), points: p.points.filter((_, i) => i !== k) }, d.quantity ?? '', d.unit ?? ''));

const LOSES = 'That would lose a structure. Remove the structure first.';

export class DiagramPane {
  readonly el: HTMLDivElement;
  private shownId: number | null = null;
  private drawnKey = '';
  private structKey = '';
  private folded = false;
  private energyPathIdx = 0;
  private settingsFly: HTMLDivElement | null = null;
  private closeFlyListeners: (() => void) | null = null;
  /** The typing going on: its field, the undo step it made, and the drawing just after its last change. */
  private typing: { field: string; doc: Doc; key: object; step: object; version: number; from: string } | null = null;
  /** A change typed here is being made (the pane is drawn again in it: the field typed in stays as typed). */
  private putting = false;
  /** The drawing's newest undo step when the pane last looked: another one, and the field with the caret is out of date. */
  private seenStep: object | undefined;
  /** The drawing's version after the last change typed here. */
  private madeHere = -1;

  constructor(private hooks: DiagramPaneHooks) {
    this.el = document.createElement('div');
    this.el.className = 'diagram-pane';
    this.el.hidden = true;
    this.el.setAttribute('role', 'region');
    this.el.setAttribute('aria-label', 'Diagram Quick Controls');
    this.el.addEventListener('keydown', this.onKey);
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.el.addEventListener('focusin', this.endTyping);
    popupHost().append(this.el);
  }

  /** Another field entered (or this one again): what is typed next is a step of its own. */
  private readonly endTyping = (): void => { if (!this.putting) this.typing = null; };

  /** Keys stay here, but for Escape; Enter (its field has made its change by now) finishes the typing. */
  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Enter' && !e.isComposing) this.typing = null;
    if (e.key !== 'Escape') e.stopPropagation();
  };

  /**
   * Make a change typed in `field` (its data-dp-field). Typing that goes on in one field is one undo
   * step until the field is left, however slowly (as text typed on the page and in the Side Panel is):
   * `put` is given the step to join, or nothing after Enter, an Undo or Redo, or any other change to
   * the drawing (its version is then not the one this typing left). Typing that ends as it began leaves no step.
   */
  private typed(field: string, put: (onto?: object) => void): void {
    const doc = this.hooks.doc(), t = this.typing, was = doc.lastStep();
    const joins = !!t && t.field === field && t.doc === doc && t.key === doc.contentsKey && t.step === was
      && t.version === doc.version;
    const id = this.shownId, says = () => { const s = id === null ? undefined : doc.shapes.get(id); return JSON.stringify([s?.energy, s?.plate, s?.diagram]); };
    const from = joins ? t.from : says();
    this.putting = true;
    let back = false;
    try {
      put(joins ? t.step : undefined);
      // (the shapes are drawn anew at each key, so the step is taken back whole, not left to say nothing changed)
      back = joins && id !== null && !!this.hooks.forget && doc.lastStep() === t.step && says() === from;
      if (back) this.hooks.forget!(id!, t!.step);
    } finally { this.putting = false; }
    const step = doc.lastStep();
    this.typing = !back && step && (joins || step !== was) ? { field, doc, key: doc.contentsKey, step, version: doc.version, from } : null;
    this.seenStep = step;
    this.madeHere = doc.version;
  }

  /** Read a text field at each key; the browser's own Undo in it (Ctrl+Z) is not more typing. */
  private onTyped(inp: HTMLInputElement, commit: () => void): void {
    inp.addEventListener('input', (e) => {
      const history = /^history/.test((e as InputEvent).inputType ?? '');
      if (history) this.typing = null;
      commit();
      if (history) this.typing = null;
    });
  }

  get isFolded(): boolean { return this.folded; }

  setFolded(on: boolean): void {
    if (this.folded === on) return;
    this.folded = on;
    if (on) this.closeSettingsFly();
    this.drawnKey = '';
    this.refresh();
  }

  hide(): void {
    this.closeSettingsFly();
    if (this.shownId === null && this.el.hidden) return;
    this.shownId = null;
    this.drawnKey = '';
    this.structKey = '';
    this.el.hidden = true;
  }

  private closeSettingsFly(): void {
    if (this.closeFlyListeners) {
      const cleanup = this.closeFlyListeners;
      this.closeFlyListeners = null;
      cleanup();
    }
    if (this.settingsFly) {
      this.settingsFly.remove();
      this.settingsFly = null;
    }
    const gear = this.el.querySelector<HTMLButtonElement>('.dp-gear');
    if (gear) {
      gear.classList.remove('on');
      gear.setAttribute('aria-expanded', 'false');
    }
  }

  private placeSettingsFly(): void {
    if (!this.settingsFly) return;
    const gear = this.el.querySelector<HTMLButtonElement>('.dp-gear');
    if (!gear) return;
    const host = popupHost();
    if (this.settingsFly.parentElement !== host) host.append(this.settingsFly);
    const pr = this.el.getBoundingClientRect();
    const fw = this.settingsFly.offsetWidth || 236;
    const fh = this.settingsFly.offsetHeight || 248;
    // beside the card, off the toolboxes floating over the drawing, as the card itself is placed
    let { x: left, y: top } = besideSpot({ x1: pr.left, y1: pr.top, x2: pr.right, y2: pr.bottom }, fw, fh, { x1: 0, y1: 0, x2: window.innerWidth, y2: windowFoot() }, this.hooks.taken?.() ?? [], 6, 6);
    // (no room anywhere, in a narrow window: under its button, which stays in sight)
    if (left < pr.right && left + fw > pr.left && top < pr.bottom && top + fh > pr.top) {
      const gr = gear.getBoundingClientRect();
      left = Math.max(6, gr.right - fw);
      top = Math.max(6, Math.min(gr.bottom + 4, windowFoot() - fh - 6));
    }
    this.settingsFly.style.left = `${Math.round(left)}px`;
    this.settingsFly.style.top = `${Math.round(top)}px`;
  }

  private openSettingsFly(id: number, gear: HTMLButtonElement): void {
    if (this.settingsFly) {
      this.closeSettingsFly();
      return;
    }
    const sh = this.hooks.doc().shapes.get(id);
    if (!sh?.energy) return;

    const fly = document.createElement('div');
    fly.className = 'dp-settings-fly';
    fly.setAttribute('role', 'dialog');
    fly.setAttribute('aria-label', 'Energy Diagram Settings');
    fly.addEventListener('pointerdown', (e) => e.stopPropagation());
    fly.addEventListener('focusin', this.endTyping);
    fly.addEventListener('keydown', this.onKey);

    const addFlySelect = <T extends string>(field: string, label: string, opts: Opt<T>[], onChange: (v: T) => void): HTMLSelectElement => {
      const row = document.createElement('label');
      row.className = 'dp-row';
      const span = document.createElement('span');
      span.className = 'dp-label';
      span.textContent = label;
      const sel = document.createElement('select');
      sel.dataset.dpField = field;
      for (const [v, text] of opts) sel.append(new Option(text, v));
      sel.addEventListener('change', () => onChange(sel.value as T));
      row.append(span, sel);
      fly.append(row);
      return sel;
    };

    const addFlyCheck = (field: string, label: string, onChange: (v: boolean) => void): HTMLInputElement => {
      const row = document.createElement('label');
      row.className = 'dp-row dp-check';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.dataset.dpField = field;
      box.addEventListener('change', () => onChange(box.checked));
      const span = document.createElement('span');
      span.textContent = label;
      row.append(box, span);
      fly.append(row);
      return box;
    };

    const addFlyText = (field: string, label: string, placeholder: string, onCommit: (v: string) => void): HTMLInputElement => {
      const row = document.createElement('label');
      row.className = 'dp-row';
      const span = document.createElement('span');
      span.className = 'dp-label';
      span.textContent = label;
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.dataset.dpField = field;
      inp.placeholder = placeholder;
      inp.setAttribute('aria-label', label);
      this.onTyped(inp, () => onCommit(inp.value));
      inp.addEventListener('change', () => onCommit(inp.value));
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          onCommit(inp.value);
        }
      });
      row.append(span, inp);
      fly.append(row);
      return inp;
    };

    const patchLook = (field: string, lkPatch: Partial<EnergyLook>): void => {
      const cur = this.hooks.doc().shapes.get(id)?.energy;
      if (!cur) return;
      const nextLook: EnergyLook = { ...cur.look, ...lkPatch };
      for (const k of Object.keys(nextLook) as (keyof EnergyLook)[]) {
        if (nextLook[k] === undefined || nextLook[k] === '') delete nextLook[k];
      }
      // (Enter, or the field left, with nothing changed)
      if (JSON.stringify(nextLook) === JSON.stringify(cur.look ?? {})) return;
      this.typed(field, (onto) => this.hooks.restyleEnergy(id, { look: Object.keys(nextLook).length ? nextLook : undefined }, onto));
    };

    addFlySelect('style', 'Joined By', [['levels', 'Levels'], ['curve', 'Smooth curve']], (v) => {
      this.hooks.restyleEnergy(id, { style: v });
    });

    const unitOpts: Opt[] = [...ENERGY_UNITS];
    if (!unitOpts.some(([u]) => u === sh.energy!.unit)) unitOpts.push([sh.energy.unit, sh.energy.unit]);
    addFlySelect('unit', 'Unit', unitOpts, (v) => {
      const cur = this.hooks.doc().shapes.get(id)?.energy;
      if (!cur) return;
      this.hooks.restyleEnergy(id, convertEnergyUnit(cur, v));
    });

    addFlyCheck('values', 'Show Energies', (v) => this.hooks.restyleEnergy(id, { values: v }));
    addFlyCheck('barrier', 'Largest Barrier', (v) => this.hooks.restyleEnergy(id, { barrier: v }));
    addFlyCheck('overall', 'Overall Change', (v) => this.hooks.restyleEnergy(id, { overall: v }));
    addFlyCheck('axis', 'Axes', (v) => this.hooks.restyleEnergy(id, { axis: v }));
    addFlyText('yLabel', 'Y-Axis Label', 'ΔG (kcal mol⁻¹)', (v) => patchLook('yLabel', { yTitle: v.trim() || undefined }));
    addFlyText('xLabel', 'X-Axis Label', 'Reaction coordinate', (v) => patchLook('xLabel', { xTitle: v.trim() || undefined }));

    this.settingsFly = fly;
    popupHost().append(fly);
    gear.classList.add('on');
    gear.setAttribute('aria-expanded', 'true');
    this.syncEnergySettingsFly(sh.energy, null);
    this.placeSettingsFly();

    const onDocDown = (e: Event) => {
      const t = e.target as Node | null;
      const curGear = this.el.querySelector('.dp-gear');
      if (t && !fly.contains(t) && (!curGear || !curGear.contains(t))) {
        this.closeSettingsFly();
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !keyForWindowOver(e, fly)) {
        e.preventDefault();
        e.stopPropagation();
        this.closeSettingsFly();
        this.el.querySelector<HTMLButtonElement>('.dp-gear')?.focus();
      }
    };
    document.addEventListener('pointerdown', onDocDown, true);
    document.addEventListener('keydown', onEsc, true);
    this.closeFlyListeners = () => {
      document.removeEventListener('pointerdown', onDocDown, true);
      document.removeEventListener('keydown', onEsc, true);
    };
  }

  private syncEnergySettingsFly(d: EnergyData, keepFocused: HTMLElement | null): void {
    const fly = this.settingsFly;
    if (!fly) return;
    const setSel = (field: string, value: string) => {
      const sel = fly.querySelector<HTMLSelectElement>(`select[data-dp-field="${field}"]`);
      if (!sel) return;
      if (![...sel.options].some((o) => o.value === value)) sel.append(new Option(value, value));
      if (sel.value !== value) sel.value = value;
    };
    const setChk = (field: string, value: boolean) => {
      const box = fly.querySelector<HTMLInputElement>(`input[data-dp-field="${field}"]`);
      if (box) box.checked = value;
    };
    const setTxt = (field: string, value: string) => {
      const inp = fly.querySelector<HTMLInputElement>(`input[data-dp-field="${field}"]`);
      if (inp && inp !== keepFocused && inp.value !== value) inp.value = value;
    };
    setSel('style', d.style);
    setSel('unit', d.unit);
    setChk('values', d.values);
    setChk('barrier', d.barrier);
    setChk('overall', !!d.overall);
    setChk('axis', d.axis);
    setTxt('yLabel', d.look?.yTitle ?? '');
    setTxt('xLabel', d.look?.xTitle ?? '');
    const yIn = fly.querySelector<HTMLInputElement>('input[data-dp-field="yLabel"]');
    if (yIn) yIn.placeholder = `${d.quantity} (${d.unit.replace('/mol', ' mol⁻¹')})`;
  }

  refresh(): void {
    if (!this.hooks.shown()) { this.hide(); return; }
    const id = this.hooks.selected();
    if (id === null) { this.hide(); return; }
    const doc = this.hooks.doc();
    const sh = doc.shapes.get(id);
    if (!isSupportedFrame(sh)) { this.hide(); return; }

    if (this.shownId !== null && this.shownId !== id) {
      this.closeSettingsFly();
      this.energyPathIdx = 0;
    } else if (!sh.energy && this.settingsFly) {
      this.closeSettingsFly();
    }

    const host = popupHost();
    if (this.el.parentElement !== host) host.append(this.el);

    const key = `${id}|${doc.version}|${this.folded}`;
    const nextStruct = this.structureOf(sh);
    const active = document.activeElement as HTMLElement | null;
    const inPaneOrFly = !!active && (this.el.contains(active) || (this.settingsFly?.contains(active) ?? false));
    const focusedField = inPaneOrFly && (active!.tagName === 'INPUT' || active!.tagName === 'SELECT')
      ? active!.dataset.dpField ?? ''
      : null;

    // (an Undo, a Redo or another step while the caret is in a text field: the field takes the drawing's
    // text, or its old words would go back into the drawing with the next key)
    const step = doc.lastStep(), stale = !this.putting && step !== this.seenStep;
    this.seenStep = step;
    const outdated = stale && this.shownId === id && inPaneOrFly && active instanceof HTMLInputElement && active.type === 'text';
    if (outdated) { this.syncValues(sh, null); this.drawnKey = ''; }

    // (a change made as a field is left, by a press on a button here: built anew, the card would lose the click)
    if (!outdated && this.shownId === id && (focusedField !== null || this.putting || this.madeHere === doc.version) && nextStruct === this.structKey) {
      if (key !== this.drawnKey) {
        this.drawnKey = key;
        this.syncValues(sh, active);
      }
      this.place();
      return;
    }

    // (a radio button in the pane, such as Spin, chosen with the arrow keys: the focus goes to the
    // group's chosen button once the pane is drawn again, not to the page)
    const radioGroup = inPaneOrFly && active!.getAttribute('role') === 'radio' ? active!.closest('[role=radiogroup]')?.getAttribute('aria-label') ?? null : null;
    if (this.shownId !== id || key !== this.drawnKey || nextStruct !== this.structKey) {
      const flyWasInActive = !!active && (this.settingsFly?.contains(active) ?? false);
      this.render(id, sh, key, nextStruct);
      if (focusedField) {
        const root = flyWasInActive && this.settingsFly ? this.settingsFly : this.el;
        root.querySelector<HTMLElement>(`[data-dp-field="${focusedField}"]`)?.focus();
      } else if (radioGroup !== null && this.shownId === id) {
        const root = flyWasInActive && this.settingsFly ? this.settingsFly : this.el;
        const group = [...root.querySelectorAll<HTMLElement>('[role=radiogroup]')].find((g) => g.getAttribute('aria-label') === radioGroup);
        [...(group?.querySelectorAll<HTMLButtonElement>('[role=radio]') ?? [])].find((b) => b.tabIndex === 0)?.focus();
      }
    }
    this.place();
  }

  place(): void {
    if (this.shownId === null || this.el.hidden) return;
    const sh = this.hooks.doc().shapes.get(this.shownId);
    if (!sh) { this.hide(); return; }
    const r = this.hooks.screenRect({
      x1: Math.min(sh.x1, sh.x2),
      y1: Math.min(sh.y1, sh.y2),
      x2: Math.max(sh.x1, sh.x2),
      y2: Math.max(sh.y1, sh.y2),
    });
    const area = this.hooks.area();
    const w = this.el.offsetWidth || (this.folded ? 28 : 220);
    const h = this.el.offsetHeight || (this.folded ? 28 : 160);
    const { x, y } = besideSpot(r, w, h, area, this.hooks.taken?.() ?? [], 10, 4);
    this.el.style.left = `${Math.round(x)}px`;
    this.el.style.top = `${Math.round(y)}px`;
    this.placeSettingsFly();
  }

  private structureOf(sh: Shape): string {
    if (this.folded) return 'folded';
    if (sh.plate?.kind === 'mo' && sh.plate.mo?.dsplit) return 'dsplit';
    if (sh.plate?.kind === 'mo' && sh.plate.mo) {
      const mo = sh.plate.mo;
      const unknownMol = mo.molecule && !moMolecule(mo.molecule) ? mo.molecule : '';
      return `mo:${!!moMolecule(mo.molecule)}:${moCanMix(mo)}:${unknownMol}`;
    }
    if (sh.energy) {
      const d = sh.energy;
      const pIdx = Math.min(this.energyPathIdx, Math.max(0, d.paths.length - 1));
      const n = Math.max(0, ...d.paths.map((p) => p.points.length));
      const customUnit = ENERGY_UNITS.some(([u]) => u === d.unit) ? '' : d.unit;
      return `energy:${d.paths.length}:${pIdx}:${n}:${customUnit}`;
    }
    if (sh.newman) return `newman:${isSawhorse(sh.newman) ? 'sawhorse' : 'newman'}`;
    if (sh.torsion) return 'torsion';
    if (sh.diagram) {
      const d = sh.diagram;
      const rows = rowsOf(d);
      const held = Object.keys(readDiagramStructures(this.hooks.doc(), sh.id)).sort().join(',');
      const slots = [...diagramStructureLines(d)].sort((a, b) => a - b).join(',');
      return `diagram:${d.layout}:${rows.length}:${rows.map((r) => r.level).join(',')}:${held}:${slots}`;
    }
    if (sh.plate) return `plate:${sh.plate.kind}:${!!sh.plate.crystal}`;
    return '';
  }

  private titleOf(sh: Shape): string {
    if (sh.plate?.kind === 'mo' && sh.plate.mo?.dsplit) return 'd-Orbital Splitting';
    if (sh.plate?.kind === 'mo') return 'MO Diagram';
    if (sh.energy) return 'Energy Diagram';
    if (sh.newman) return isSawhorse(sh.newman) ? 'Sawhorse Projection' : 'Newman Projection';
    if (sh.torsion) return 'Torsional Chart';
    if (sh.diagram) return 'Diagram';
    if (sh.plate?.kind === 'crystal') return 'Crystal Structure';
    if (sh.plate?.kind === 'tlc') return 'TLC Plate';
    return 'Gel';
  }

  private render(id: number, sh: Shape, key: string, structKey: string): void {
    this.shownId = id;
    this.drawnKey = key;
    this.structKey = structKey;
    this.el.hidden = false;
    this.el.classList.toggle('is-folded', this.folded);
    this.el.classList.toggle('is-diagram-outline', !this.folded && !!sh.diagram);
    this.el.classList.toggle('is-energy-pane', !this.folded && !!sh.energy);
    this.el.replaceChildren();

    if (this.folded) {
      const unfold = document.createElement('button');
      unfold.type = 'button';
      unfold.className = 'dp-unfold';
      unfold.textContent = '›';
      unfold.title = 'Show Diagram Controls';
      unfold.setAttribute('aria-label', 'Expand quick controls');
      unfold.addEventListener('click', () => {
        this.folded = false;
        this.drawnKey = '';
        this.refresh();
      });
      this.el.append(unfold);
      return;
    }

    const head = document.createElement('div');
    head.className = 'dp-head';
    const title = document.createElement('span');
    title.className = 'dp-title';
    title.textContent = this.titleOf(sh);
    head.append(title);

    if (sh.energy) {
      const gear = document.createElement('button');
      gear.type = 'button';
      gear.className = 'dp-gear';
      if (this.settingsFly) gear.classList.add('on');
      gear.textContent = '⚙';
      gear.title = 'Settings';
      gear.setAttribute('aria-label', 'Energy Diagram Settings');
      gear.setAttribute('aria-expanded', String(!!this.settingsFly));
      gear.addEventListener('click', () => this.openSettingsFly(id, gear));
      head.append(gear);
    }

    const fold = document.createElement('button');
    fold.type = 'button';
    fold.className = 'dp-fold';
    if (sh.energy) fold.style.marginLeft = '0';
    fold.textContent = '‹';
    fold.title = 'Collapse';
    fold.setAttribute('aria-label', 'Collapse quick controls');
    fold.addEventListener('click', () => {
      this.setFolded(true);
    });
    head.append(fold);

    const body = document.createElement('div');
    body.className = 'dp-body';
    this.buildControls(id, sh, body);

    const foot = document.createElement('div');
    foot.className = 'dp-foot';

    if (sh.diagram) {
      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'dp-act-btn dp-foot-add';
      addBtn.dataset.dpAct = 'add-item';
      addBtn.textContent = '+ Add Item';
      addBtn.title = 'Add another item to the diagram';
      addBtn.addEventListener('click', () => {
        const cur = this.hooks.doc().shapes.get(id)?.diagram;
        if (!cur) return;
        const rows = rowsOf(cur);
        const topLevel = usesHierarchy(cur.layout) && rows.length ? Math.min(...rows.map((r) => r.level)) : 0;
        const topCount = rows.filter((r) => r.level <= topLevel).length;
        const nextRows = [...rows, { level: topLevel, label: nextDiagramItemLabel(cur, topCount + 1) }];
        const next = fromRows(nextRows, cur.layout);
        this.hooks.restyleDiagram(id, { text: next.text, rich: next.rich });
        this.refresh();
        const inputs = this.el.querySelectorAll<HTMLInputElement>('.dp-outline-input');
        const last = inputs[inputs.length - 1];
        if (last) {
          last.focus();
          last.select();
        }
      });
      foot.append(addBtn);
    } else if (sh.energy) {
      const addSpBtn = document.createElement('button');
      addSpBtn.type = 'button';
      addSpBtn.className = 'dp-act-btn dp-foot-add';
      addSpBtn.dataset.dpAct = 'add-species';
      addSpBtn.textContent = '+ Species';
      addSpBtn.title = 'Add a species at the end of the pathway';
      addSpBtn.addEventListener('click', () => {
        const cur = this.hooks.doc().shapes.get(id)?.energy;
        if (!cur) return;
        const pIdx = Math.min(this.energyPathIdx, Math.max(0, cur.paths.length - 1));
        const n = Math.max(0, ...cur.paths.map((p) => p.points.length));
        const suggested = nextEnergySpecies(cur, pIdx);
        const paths = cur.paths.map((p, j) => {
          const pts = p.points.map((pt) => ({ ...pt }));
          while (pts.length < n) pts.push({ label: '', g: null });
          pts.push(j === pIdx ? { label: suggested.label, g: suggested.g } : { label: '', g: null });
          return { ...p, points: pts };
        });
        const patch: Partial<EnergyData> = { paths };
        if (cur.xs?.length) patch.xs = [...cur.xs, null];
        this.hooks.restyleEnergy(id, patch);
        this.refresh();
        const inputs = this.el.querySelectorAll<HTMLInputElement>('.dp-en-label');
        const last = inputs[inputs.length - 1];
        if (last) {
          last.focus();
          last.select();
        }
      });
      foot.append(addSpBtn);
    } else {
      const status = document.createElement('span');
      status.className = 'dp-status';
      foot.append(status);
    }

    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'primary dp-edit';
    edit.textContent = 'Edit…';
    edit.addEventListener('click', () => this.hooks.edit(id));
    foot.append(edit);

    if (body.childElementCount > 0) this.el.append(head, body, foot);
    else this.el.append(head, foot);

    this.syncValues(sh, null);
  }

  private buildControls(id: number, sh: Shape, body: HTMLElement): void {
    const addSelect = <T extends string>(
      field: string,
      label: string,
      opts: Opt<T>[],
      onChange: (v: T) => void,
      group?: (v: T) => string | undefined,
    ): HTMLSelectElement => {
      const row = document.createElement('label');
      row.className = 'dp-row';
      const span = document.createElement('span');
      span.className = 'dp-label';
      span.textContent = label;
      const sel = document.createElement('select');
      sel.dataset.dpField = field;
      let og: HTMLOptGroupElement | null = null;
      for (const [v, text] of opts) {
        const o = document.createElement('option');
        o.value = v;
        o.textContent = text;
        const g = group?.(v);
        if (!g) { og = null; sel.append(o); continue; }
        if (og?.label !== g) { og = document.createElement('optgroup'); og.label = g; sel.append(og); }
        og.append(o);
      }
      sel.addEventListener('change', () => onChange(sel.value as T));
      row.append(span, sel);
      body.append(row);
      return sel;
    };

    const addCheck = (field: string, label: string | Node, onChange: (v: boolean) => void): HTMLInputElement => {
      const row = document.createElement('label');
      row.className = 'dp-row dp-check';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.dataset.dpField = field;
      box.addEventListener('change', () => onChange(box.checked));
      const span = document.createElement('span');
      span.append(label);
      row.append(box, span);
      body.append(row);
      return box;
    };

    if (sh.plate?.kind === 'mo' && sh.plate.mo?.dsplit) {
      const curMo = () => this.hooks.doc().shapes.get(id)?.plate?.mo;
      const change = (patch: Partial<DSplit>) => {
        const m = curMo();
        if (m?.dsplit) this.hooks.restylePlate(id, { mo: setDSplit(m, patch) });
      };

      addSelect(
        'geometry',
        'Geometry',
        D_GEOMETRIES.map((g): Opt<DGeometry> => [g.id, g.name]),
        (v) => change({ geometry: v }),
      );

      const ionRow = document.createElement('div');
      ionRow.className = 'dp-row';
      const ionLabel = document.createElement('span');
      ionLabel.className = 'dp-label';
      ionLabel.textContent = 'Metal Ion';
      const inline = document.createElement('div');
      inline.className = 'dp-inline';
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'dp-ion';
      inp.dataset.dpField = 'ion';
      inp.placeholder = 'Co³⁺';
      inp.setAttribute('aria-label', 'Metal Ion');
      const commitIon = () => {
        const m = curMo();
        if (!m?.dsplit) return;
        const next = setDSplit(m, { ion: inp.value });
        if (next.dsplit!.ion !== m.dsplit.ion || next.dsplit!.d !== m.dsplit.d) {
          this.typed('ion', (onto) => this.hooks.restylePlate(id, { mo: next }, onto));
        }
      };
      this.onTyped(inp, () => {
        if (ionD(inp.value) !== null) commitIon();
      });
      inp.addEventListener('change', commitIon);
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitIon();
        }
      });
      inp.addEventListener('blur', () => {
        const ds = curMo()?.dsplit;
        if (ds) inp.value = supText(ds.ion);
      });

      const dn = document.createElement('select');
      dn.className = 'dp-dn';
      dn.dataset.dpField = 'd';
      dn.setAttribute('aria-label', 'd Electrons');
      for (let k = 0; k <= 10; k++) {
        const o = document.createElement('option');
        o.value = String(k);
        o.textContent = `d${supText(`^{${k}}`)}`;
        dn.append(o);
      }
      dn.addEventListener('change', () => change({ d: Number(dn.value) }));
      inline.append(inp, dn);
      ionRow.append(ionLabel, inline);
      body.append(ionRow);

      const spinRow = document.createElement('div');
      spinRow.className = 'dp-row';
      const spinLabel = document.createElement('span');
      spinLabel.className = 'dp-label';
      spinLabel.textContent = 'Spin';
      const seg = document.createElement('div');
      seg.className = 'seg dp-seg';
      seg.setAttribute('role', 'radiogroup');
      seg.setAttribute('aria-label', 'Spin');
      for (const [v, text] of [['high', 'High'], ['low', 'Low']] as const) {
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.spin = v;
        b.textContent = text;
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', 'false');
        b.addEventListener('click', () => change({ spin: v }));
        seg.append(b);
      }
      radioArrowKeys(seg, () => [...seg.querySelectorAll<HTMLButtonElement>('button[data-spin]')]);
      spinRow.append(spinLabel, seg);
      body.append(spinRow);

      const warnBox = document.createElement('div');
      warnBox.className = 'dp-warn';
      warnBox.hidden = true;
      const warnText = document.createElement('span');
      warnText.className = 'dp-warn-text';
      const fixBtn = document.createElement('button');
      fixBtn.type = 'button';
      fixBtn.className = 'dp-fix';
      fixBtn.addEventListener('click', () => {
        const m = curMo();
        const w = m ? dSplitChemWarning(m) : null;
        if (w) change({ d: w.expected });
      });
      warnBox.append(warnText, fixBtn);
      body.append(warnBox);
      return;
    }

    if (sh.plate?.kind === 'mo' && sh.plate.mo) {
      const mo0 = sh.plate.mo;
      const curPlate = () => this.hooks.doc().shapes.get(id)?.plate;
      const kinds: Opt[] = [
        [MO_TWO_ATOMS, 'Two Atoms'],
        ...MO_MOLECULES.map((m): Opt => [m.id, m.name]),
        [MO_CUSTOM, 'Custom'],
      ];
      if (mo0.molecule && !moMolecule(mo0.molecule)) kinds.splice(kinds.length - 1, 0, [mo0.molecule, 'Other Molecule']);
      addSelect('molecule', 'Molecule', kinds, (v) => {
        const p = curPlate(), m = p?.mo;
        if (!p || !m) return;
        this.hooks.restylePlate(id, pickMolecule(m, p.h, v, this.hooks.doc().style.bondLength));
      });

      if (!moMolecule(mo0.molecule)) {
        const opts: Opt[] = [...MO_ATOMS.map((a): Opt => [a.id, a.name]), [MO_CUSTOM, 'Custom']];
        const groups: Record<number, string> = { 1: 'Hydrogen to Neon', 2: 'Hydrogen to Neon', 3: 'Sodium to Argon', 0: 'Single Orbitals' };
        const group = (v: string) => { const a = MO_ATOMS.find((x) => x.id === v); return a ? groups[moPeriod(a)] : undefined; };
        addSelect('left', 'Left', opts, (v) => {
          const m = curPlate()?.mo;
          if (m) this.hooks.restylePlate(id, { mo: setSides(m, { left: v }) });
        }, group);
        addSelect('right', 'Right', opts, (v) => {
          const m = curPlate()?.mo;
          if (m) this.hooks.restylePlate(id, { mo: setSides(m, { right: v }) });
        }, group);
        if (moCanMix(mo0)) {
          addCheck('mixing', 'π Below σ', (v) => {
            const m = curPlate()?.mo;
            if (m) this.hooks.restylePlate(id, { mo: setSides(m, { mixing: v }) });
          });
        }
      }
      return;
    }

    if (sh.energy) {
      const d0 = sh.energy;
      const pIdx = Math.min(this.energyPathIdx, Math.max(0, d0.paths.length - 1));
      this.energyPathIdx = pIdx;

      if (d0.paths.length > 1) {
        const pathSel = document.createElement('select');
        pathSel.className = 'dp-path-sel';
        pathSel.dataset.dpField = 'energy-path';
        pathSel.setAttribute('aria-label', 'Pathway');
        d0.paths.forEach((p, j) => {
          pathSel.append(new Option(p.name.trim() || `Route ${j + 1}`, String(j)));
        });
        pathSel.value = String(pIdx);
        pathSel.addEventListener('change', () => {
          this.energyPathIdx = Number(pathSel.value) || 0;
          this.drawnKey = '';
          this.refresh();
        });
        body.append(pathSel);
      }

      const table = document.createElement('div');
      table.className = 'dp-energy-table';
      const n = Math.max(0, ...d0.paths.map((p) => p.points.length));

      const headRow = document.createElement('div');
      headRow.className = 'dp-energy-head';
      const spHead = document.createElement('span');
      spHead.textContent = 'Species';
      const enHead = document.createElement('span');
      enHead.textContent = `Energy (${d0.unit})`;
      enHead.dataset.dpRole = 'energy-col-head';
      headRow.append(spHead, enHead);
      table.append(headRow);

      for (let k = 0; k < n; k++) {
        const rowEl = document.createElement('div');
        rowEl.className = 'dp-energy-row';
        rowEl.dataset.row = String(k);

        // (the species as it was when one of its boxes was entered: typed over and typed back, its name has its looks and
        // its energy the value read from a file again)
        const now = () => { const e = this.hooks.doc().shapes.get(id)?.energy; return { point: e?.paths[pIdx]?.points[k], unit: e?.unit, quantity: e?.quantity }; };
        let held = now();
        // (the value its file gave it, of the same zero, kept from an earlier visit too, for the energy it is shown as)
        const read = (h: ReturnType<typeof now>) => { const p = this.hooks.doc().shapes.get(id)?.energy?.paths[pIdx]; return h.point?.eh === undefined || !p ? undefined : { ...h, zero: zeroOf(p, k, h) }; };
        // (read as the box is entered, not for each species as the card is drawn)
        let given: ReturnType<typeof read>;
        // (its looks are kept from an earlier visit to the box, for the words they are of)
        rowEl.addEventListener('focusin', () => { const n = now(), rich = n.point?.rich ?? held.point?.rich; held = n.point && rich ? { ...n, point: { ...n.point, rich } } : n; given = read(n) ?? given; });
        // (in the order its parts were in, so that a species typed back is the one there was, and takes no step in Undo)
        const inOrder = (pt: EnergyPoint): EnergyPoint => ({ ...Object.fromEntries(Object.entries(held.point ?? {}).filter(([key]) => key in pt)), ...pt });

        const lblIn = document.createElement('input');
        lblIn.type = 'text';
        lblIn.className = 'dp-en-label';
        lblIn.dataset.dpField = `en-label-${k}`;
        lblIn.placeholder = `Species ${k + 1}`;
        lblIn.setAttribute('aria-label', `Species ${k + 1}`);
        const commitLabel = () => {
          const cur = this.hooks.doc().shapes.get(id)?.energy;
          if (!cur) return;
          const activePath = cur.paths[pIdx];
          if (!activePath) return;
          const prevLabel = activePath.points[k]?.label ?? '';
          if (lblIn.value === prevLabel) return;
          const paths = cur.paths.map((p, j) => {
            if (j !== pIdx) return p;
            const points = p.points.map((pt) => ({ ...pt }));
            while (points.length <= k) points.push({ label: '', g: null });
            const old = points[k];
            const { rich: _r, ...rest } = old;
            points[k] = inOrder({ ...rest, label: lblIn.value, ...richOf(lblIn.value, old.rich, held.point?.rich) });
            return { ...p, points };
          });
          this.typed(`en-label-${k}`, (onto) => this.hooks.restyleEnergy(id, { paths }, onto));
        };
        this.onTyped(lblIn, commitLabel);
        lblIn.addEventListener('change', commitLabel);
        lblIn.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); commitLabel(); }
        });

        const valIn = document.createElement('input');
        valIn.type = 'text';
        valIn.inputMode = 'decimal';
        valIn.className = 'dp-en-val';
        valIn.dataset.dpField = `en-val-${k}`;
        valIn.placeholder = '0.0';
        valIn.setAttribute('aria-label', `Energy ${k + 1}`);
        const commitEnergy = (final: boolean) => {
          const parsed = parseEnergyInput(valIn.value, final);
          if (!parsed.valid) {
            if (final && !parsed.incomplete) valIn.classList.add('unread');
            return;
          }
          valIn.classList.remove('unread');
          const cur = this.hooks.doc().shapes.get(id)?.energy;
          if (!cur) return;
          const activePath = cur.paths[pIdx];
          if (!activePath) return;
          if (parsed.value === null && !final) return;
          const prevG = activePath.points[k]?.g ?? null;
          if (parsed.value === prevG) return;
          // Ensure at least one finite energy remains across the diagram before nulling out on blur
          if (parsed.value === null) {
            const otherFinite = cur.paths.some((p, j) =>
              p.points.some((pt, m) => (j !== pIdx || m !== k) && pt.g !== null && isFinite(pt.g)),
            );
            if (!otherFinite) return;
          }
          const paths = cur.paths.map((p, j) => {
            if (j !== pIdx) return p;
            const points = p.points.map((pt) => ({ ...pt }));
            while (points.length <= k) points.push({ label: '', g: null });
            const { eh: _eh, ...rest } = points[k];
            const as = (h: typeof held | undefined) => (h?.point?.g === parsed.value && h.unit === cur.unit && h.quantity === cur.quantity ? h.point.eh : undefined);
            const back = as(held) ?? (given?.zero === zeroOf(p, k, cur) ? as(given) : undefined);
            points[k] = inOrder({ ...rest, g: parsed.value, ...(back !== undefined ? { eh: back } : {}) });
            return { ...p, points };
          });
          this.typed(`en-val-${k}`, (onto) => this.hooks.restyleEnergy(id, { paths }, onto));
        };
        this.onTyped(valIn, () => commitEnergy(false));
        valIn.addEventListener('change', () => commitEnergy(true));
        valIn.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); commitEnergy(true); }
        });

        rowEl.append(lblIn, valIn);

        if (n > 2) {
          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'dp-row-del';
          delBtn.dataset.dpAct = 'remove-species';
          delBtn.textContent = '×';
          delBtn.title = 'Remove species';
          delBtn.setAttribute('aria-label', `Remove species ${k + 1}`);
          delBtn.addEventListener('click', () => {
            const cur = this.hooks.doc().shapes.get(id)?.energy;
            if (!cur) return;
            const curN = Math.max(0, ...cur.paths.map((p) => p.points.length));
            if (curN <= 2) return;
            if (lastEnergy(cur) === k) return;
            // (energies read from files stay measured from the same species, though it is the one removed)
            const paths = cur.paths.map(({ zero: _zero, ...p }, j) => {
              const points = p.points.filter((_, idx) => idx !== k);
              return { ...p, points, ...keptZero(points, energyZero(cur.paths[j], cur.quantity, cur.unit)) };
            });
            const patch: Partial<EnergyData> = { paths };
            if (cur.xs?.length) patch.xs = cur.xs.filter((_, idx) => idx !== k);
            if (cur.brackets?.length) {
              patch.brackets = cur.brackets
                .filter((b) => b.from !== k && b.to !== k)
                .map((b) => ({
                  ...b,
                  from: b.from > k ? b.from - 1 : b.from,
                  to: b.to > k ? b.to - 1 : b.to,
                }));
            }
            this.hooks.restyleEnergy(id, patch);
          });
          rowEl.append(delBtn);
        }

        table.append(rowEl);
      }

      body.append(table);
      return;
    }

    if (sh.newman) {
      const saw = isSawhorse(sh.newman);
      addCheck('ideal', 'Idealized Angles', (v) => this.hooks.restyleNewman(id, { ideal: v }));
      if (!saw) {
        addCheck('auto', 'Auto-Scale Text', (v) => {
          const tx = this.hooks.doc().shapes.get(id)?.newman?.look.text ?? { auto: false };
          this.hooks.restyleNewman(id, { text: { ...tx, auto: v } });
        });
      } else {
        addCheck('wedges', 'Wedges', (v) => this.hooks.restyleNewman(id, { wedges: v }));
        addCheck('rs', 'R/S Labels', (v) => this.hooks.restyleNewman(id, { rs: v }));
      }
      return;
    }

    if (sh.torsion) return;

    if (sh.diagram) {
      const d0 = sh.diagram;
      const rows = rowsOf(d0);
      const hier = usesHierarchy(d0.layout);
      const heldStructs = readDiagramStructures(this.hooks.doc(), id);
      const validStructLines = diagramStructureLines(d0);

      const list = document.createElement('div');
      list.className = 'dp-outline-list';
      list.setAttribute('role', 'group');
      list.setAttribute('aria-label', 'Diagram outline');

      const rowInputs: HTMLInputElement[] = [];

      rows.forEach((row, i) => {
        const shownLevel = hier ? row.level : 0;
        const rowEl = document.createElement('div');
        rowEl.className = 'dp-outline-row';
        rowEl.dataset.row = String(i);
        rowEl.dataset.level = String(shownLevel);
        rowEl.style.marginLeft = hier && row.level > 0 ? `${row.level * 12}px` : '0px';

        /** Move the item a level down or up; false when it stays, as it would lose a structure (the Diagram window does the same). */
        const changeLevel = (delta: number): boolean => {
          const cur = this.hooks.doc().shapes.get(id)?.diagram;
          if (!cur || !usesHierarchy(cur.layout)) return true;
          const curRows = rowsOf(cur);
          if (i >= curRows.length) return true;
          const nextLevel = Math.max(0, curRows[i].level + delta);
          if (nextLevel === curRows[i].level) return true;
          const held = readDiagramStructures(this.hooks.doc(), id);
          const structs = curRows.map((_, k) => held[String(k + 1)]);
          const moved = curRows.map((r, k) => (k === i ? { ...r, level: nextLevel } : r));
          if (losesStructure(curRows, structs, moved, structs, cur.layout)) {
            this.hooks.notice?.(LOSES);
            return false;
          }
          const next = fromRows(moved, cur.layout);
          // the attached structures go along (the lines keep their numbers)
          this.hooks.restyleDiagram(id, { text: next.text, rich: next.rich }, Object.keys(held).length ? held : undefined);
          this.refresh();
          this.el.querySelector<HTMLInputElement>(`input[data-dp-field="dg-row-${i}"]`)?.focus();
          return true;
        };

        if (hier) {
          const stepBtns = document.createElement('span');
          stepBtns.className = 'dp-indent-btns dg-indent-btns';
          const outdentBtn = document.createElement('button');
          outdentBtn.type = 'button';
          outdentBtn.className = 'dp-step-btn';
          outdentBtn.dataset.dpAct = 'outdent';
          outdentBtn.textContent = '⇤';
          outdentBtn.disabled = row.level <= 0;
          outdentBtn.title = 'Outdent (Shift+Tab)';
          outdentBtn.setAttribute('aria-label', `Outdent item ${i + 1}`);
          outdentBtn.addEventListener('click', () => changeLevel(-1));

          const indentBtn = document.createElement('button');
          indentBtn.type = 'button';
          indentBtn.className = 'dp-step-btn';
          indentBtn.dataset.dpAct = 'indent';
          indentBtn.textContent = '⇥';
          indentBtn.title = 'Indent (Tab)';
          indentBtn.setAttribute('aria-label', `Indent item ${i + 1}`);
          indentBtn.addEventListener('click', () => changeLevel(1));

          stepBtns.append(outdentBtn, indentBtn);
          rowEl.append(stepBtns);
        }

        const inp = document.createElement('input');
        inp.type = 'text';
        inp.className = 'dp-outline-input';
        inp.dataset.dpField = `dg-row-${i}`;
        inp.placeholder = `Item ${i + 1}`;
        inp.setAttribute('aria-label', `Item ${i + 1}`);

        let held = readRow(row, d0.layout), was = row.rich;
        const readHeld = (): DiagramRow | null => {
          const cur = this.hooks.doc().shapes.get(id)?.diagram;
          const now = cur?.layout === d0.layout ? rowsOf(cur)[i] : undefined;
          if (now) { held = readRow(now, d0.layout); was = now.rich ?? was; }
          return now ?? null;
        };
        /** Put the box's words in the drawing; false when they'd lose the item's structure (a swimlane's "Lane:" with no step yet), and the drawing waits for more. `done`: the box is left. */
        const commitText = (done = false): boolean => {
          const cur = this.hooks.doc().shapes.get(id)?.diagram;
          if (!cur) return true;
          const curRows = rowsOf(cur);
          if (i >= curRows.length) return true;
          const nextRows = curRows.slice();
          nextRows[i] = applyOutlineRowText(curRows[i], inp.value, cur.layout, held, was);
          const holds = readDiagramStructures(this.hooks.doc(), id);
          const structs = curRows.map((_, k) => holds[String(k + 1)]);
          if (losesStructure(curRows, structs, nextRows, structs, cur.layout)) {
            if (done) this.hooks.notice?.(LOSES);
            return false;
          }
          const next = fromRows(nextRows, cur.layout);
          if (next.text !== cur.text || JSON.stringify(next.rich) !== JSON.stringify(cur.rich)) {
            this.typed(`dg-row-${i}`, (onto) => this.hooks.restyleDiagram(id, { text: next.text, rich: next.rich }, undefined, onto));
          }
          return true;
        };

        this.onTyped(inp, () => { commitText(); });
        inp.addEventListener('change', () => { commitText(true); });
        inp.addEventListener('focus', readHeld);
        // (left: an icon typed in brackets is the item's icon now, not its words; not when only the window loses the focus)
        inp.addEventListener('blur', () => {
          if (document.activeElement === inp || !inp.isConnected) return;
          const now = readHeld();
          if (now) inp.value = outlineRowDisplay(now, d0.layout);
        });
        inp.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commitText(true);
            return;
          }
          if (e.key === 'Tab') {
            if (hier) {
              // (an item that can go no further down or up lets the key move on, so the keyboard isn't held here)
              const cur = this.hooks.doc().shapes.get(id)?.diagram;
              const levels = cur ? rowsOf(cur).map((r) => r.level) : [];
              if (e.shiftKey ? !levels[i] : (levels[i] ?? 0) > (levels[i - 1] ?? -1)) return;
              if (commitText() && changeLevel(e.shiftKey ? -1 : 1)) e.preventDefault();
              return;
            }
            const nextIdx = i + (e.shiftKey ? -1 : 1);
            if (nextIdx >= 0 && nextIdx < rowInputs.length) {
              e.preventDefault();
              rowInputs[nextIdx].focus();
            }
            return;
          }
          if (e.key === 'ArrowUp' && i > 0) {
            e.preventDefault();
            rowInputs[i - 1].focus();
          } else if (e.key === 'ArrowDown' && i < rowInputs.length - 1) {
            e.preventDefault();
            rowInputs[i + 1].focus();
          }
        });

        let structBtn: HTMLButtonElement | null = null;
        if (validStructLines.has(i + 1)) {
          structBtn = document.createElement('button');
          structBtn.type = 'button';
          structBtn.className = 'dp-struct-btn';
          structBtn.dataset.dpAct = 'struct';
          const st = heldStructs[String(i + 1)];
          if (st?.atoms.length) {
            structBtn.classList.add('has-struct');
            if (this.hooks.thumbStructure) {
              const pic = document.createElement('canvas');
              pic.width = 28;
              pic.height = 18;
              structBtn.append(pic);
              this.hooks.thumbStructure(st, pic);
            } else {
              structBtn.textContent = '⎔✓';
            }
            structBtn.title = 'Edit attached structure';
            structBtn.setAttribute('aria-label', `Edit structure for item ${i + 1}`);
          } else {
            structBtn.textContent = '⎔+';
            structBtn.title = 'Attach structure';
            structBtn.setAttribute('aria-label', `Attach structure for item ${i + 1}`);
          }
          structBtn.addEventListener('click', () => {
            if (this.hooks.editDiagramStructure) {
              this.hooks.editDiagramStructure(id, i + 1);
            } else {
              this.hooks.edit(id);
            }
          });
        }

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'dp-row-del';
        delBtn.dataset.dpAct = 'remove-item';
        delBtn.textContent = '×';
        delBtn.disabled = rows.length <= 1;
        delBtn.title = rows.length <= 1 ? 'At least one item is required' : 'Remove item';
        delBtn.setAttribute('aria-label', `Remove item ${i + 1}`);
        delBtn.addEventListener('click', () => {
          const docNow = this.hooks.doc();
          const cur = docNow.shapes.get(id)?.diagram;
          if (!cur) return;
          const curRows = rowsOf(cur);
          if (curRows.length <= 1 || i >= curRows.length) return;
          const curHeld = readDiagramStructures(docNow, id);
          curRows.splice(i, 1);
          const next = fromRows(curRows, cur.layout);
          let remapped: Record<string, Contents> | undefined;
          if (Object.keys(curHeld).length > 0) {
            remapped = {};
            for (const [kStr, contents] of Object.entries(curHeld)) {
              const lineNo = Number(kStr);
              if (lineNo === i + 1) continue;
              const targetLine = lineNo > i + 1 ? lineNo - 1 : lineNo;
              remapped[String(targetLine)] = contents;
            }
          }
          this.hooks.restyleDiagram(id, { text: next.text, rich: next.rich }, remapped);
        });

        rowInputs.push(inp);
        if (structBtn) rowEl.append(inp, structBtn, delBtn);
        else rowEl.append(inp, delBtn);
        list.append(rowEl);
      });

      body.append(list);
      return;
    }

    if (sh.plate) {
      if (sh.plate.kind === 'crystal') {
        if (sh.plate.crystal) {
          addSelect('crystal-style', 'Drawing', [['ortep', 'Thermal ellipsoids'], ['ball', 'Ball-and-stick']], (v) => {
            const c = this.hooks.doc().shapes.get(id)?.plate?.crystal;
            if (c) this.hooks.restylePlate(id, { crystal: { ...c, view: { ...c.view, style: v } } });
          });
          addCheck('hydrogens', 'Hydrogen Atoms', (v) => {
            const c = this.hooks.doc().shapes.get(id)?.plate?.crystal;
            if (c) this.hooks.restylePlate(id, { crystal: { ...c, view: { ...c.view, hydrogens: v } } });
          });
        }
        return;
      }
      if (sh.plate.kind === 'tlc') {
        addSelect('look', 'Stain', TLC_LOOKS.map((l): Opt => [l.id, l.name]), (v) => this.hooks.restylePlate(id, { look: v }));
        addCheck('rf', rfLabel(), (v) => this.hooks.restylePlate(id, { rf: v }));
      } else {
        addSelect('look', 'Dye', GEL_LOOKS.map((l): Opt => [l.id, l.name]), (v) => this.hooks.restylePlate(id, { look: v }));
        addCheck('sizes', 'Marker Sizes', (v) => this.hooks.restylePlate(id, { sizes: v }));
      }
    }
  }

  private syncValues(sh: Shape, keepFocused: HTMLElement | null): void {
    const title = this.el.querySelector<HTMLElement>('.dp-title');
    if (title) title.textContent = this.titleOf(sh);

    const setSelect = (field: string, value: string) => {
      const sel = this.el.querySelector<HTMLSelectElement>(`select[data-dp-field="${field}"]`);
      if (sel && sel.value !== value) sel.value = value;
    };
    const setCheck = (field: string, value: boolean) => {
      const box = this.el.querySelector<HTMLInputElement>(`input[data-dp-field="${field}"]`);
      if (box) box.checked = value;
    };

    const status = this.el.querySelector<HTMLElement>('.dp-status');
    if (status) {
      status.replaceChildren();
      status.hidden = true;
    }
    const showStatus = (fill: (el: HTMLElement) => void) => {
      if (!status) return;
      status.hidden = false;
      fill(status);
    };

    if (sh.plate?.kind === 'mo' && sh.plate.mo?.dsplit) {
      const mo = sh.plate.mo, ds = mo.dsplit!;
      setSelect('geometry', ds.geometry);
      const inp = this.el.querySelector<HTMLInputElement>('input[data-dp-field="ion"]');
      if (inp) {
        if (inp !== keepFocused) inp.value = supText(ds.ion);
        const bad = ionD(ds.ion) === null;
        inp.classList.toggle('unread', bad);
        if (bad) {
          inp.setAttribute('aria-invalid', 'true');
          inp.title = 'Not read as a d-block ion with 0 to 10 d electrons, so d Electrons was left as it was';
        } else {
          inp.removeAttribute('aria-invalid');
          inp.removeAttribute('title');
        }
      }
      setSelect('d', String(ds.d));
      const matters = spinMatters(splitLevels(mo), ds.d);
      const r = dReadout(mo);
      const seg = this.el.querySelector<HTMLElement>('.dp-seg');
      const reason = !matters ? `High and low spin fill these levels the same way for d${supText(`^{${ds.d}}`)}` : '';
      if (seg) {
        if (reason) seg.title = reason;
        else seg.removeAttribute('title');
        for (const b of seg.querySelectorAll<HTMLButtonElement>('button[data-spin]')) {
          const v = b.dataset.spin as 'high' | 'low';
          b.disabled = !matters;
          b.setAttribute('aria-checked', String(matters && r.spin === v));
          if (reason) b.title = reason;
          else b.removeAttribute('title');
        }
        // one tab stop for the two buttons (the drawn spin's, else the chosen one), the arrow keys moving between them
        const spinBtns = [...seg.querySelectorAll<HTMLButtonElement>('button[data-spin]')];
        rovingTabStop(spinBtns, spinBtns.find((b) => b.dataset.spin === (r.spin || ds.spin)));
      }
      const warn = dSplitChemWarning(mo);
      const warnBox = this.el.querySelector<HTMLElement>('.dp-warn');
      if (warnBox) {
        warnBox.hidden = !warn;
        if (warn) {
          const warnText = warnBox.querySelector<HTMLElement>('.dp-warn-text');
          const fixBtn = warnBox.querySelector<HTMLButtonElement>('.dp-fix');
          if (warnText) warnText.textContent = warn.message;
          if (fixBtn) fixBtn.textContent = `Use d${supDigits(warn.expected)}`;
        }
      }
      showStatus((el) => {
        if (r.lfse !== null) {
          el.append('LFSE ');
          richInto(mo, lfseMarkup(r.lfse, ds.label || 'Δ'), el);
          el.append(` · ${r.unpaired} unp.`);
        } else {
          el.textContent = `${r.unpaired} unp.`;
        }
      });
      return;
    }

    if (sh.plate?.kind === 'mo' && sh.plate.mo) {
      const mo = sh.plate.mo;
      const sides = moSides(mo);
      const molecule = moMolecule(mo.molecule);
      const kind = mo.molecule ? mo.molecule : sides.left === MO_CUSTOM && sides.right === MO_CUSTOM ? MO_CUSTOM : MO_TWO_ATOMS;
      setSelect('molecule', kind);
      if (!molecule) {
        setSelect('left', sides.left);
        setSelect('right', sides.right);
        setCheck('mixing', sides.mixing);
      }
      const counts = moCounts(mo.levels);
      const whole = molecule?.electrons ?? (mo.molecule || (sides.left === MO_CUSTOM && sides.right === MO_CUSTOM) ? mo.neutral : undefined);
      showStatus((el) => {
        el.textContent = whole === undefined && !mo.molecule
          ? `Bond Order ${counts.bondOrder} · ${counts.unpaired} unp.`
          : `${counts.unpaired} unp.`;
      });
      return;
    }

    if (sh.energy) {
      const d = sh.energy;
      const pIdx = Math.min(this.energyPathIdx, Math.max(0, d.paths.length - 1));
      setSelect('energy-path', String(pIdx));
      const enHead = this.el.querySelector<HTMLElement>('[data-dp-role="energy-col-head"]');
      if (enHead) enHead.textContent = `Energy (${d.unit})`;
      const p = d.paths[pIdx];
      const n = Math.max(0, ...d.paths.map((x) => x.points.length));
      const only = lastEnergy(d);
      for (let k = 0; k < n; k++) {
        const pt = p?.points[k];
        const lblIn = this.el.querySelector<HTMLInputElement>(`input[data-dp-field="en-label-${k}"]`);
        if (lblIn && lblIn !== keepFocused) lblIn.value = pt?.label ?? '';
        const valIn = this.el.querySelector<HTMLInputElement>(`input[data-dp-field="en-val-${k}"]`);
        if (valIn && valIn !== keepFocused) {
          valIn.value = pt?.g !== null && pt?.g !== undefined && isFinite(pt.g) ? String(pt.g) : '';
          valIn.classList.remove('unread');
        }
        const del = this.el.querySelector<HTMLButtonElement>(`button[data-dp-act="remove-species"][aria-label="Remove species ${k + 1}"]`);
        if (del) {
          del.disabled = only === k;
          del.title = del.disabled ? 'A diagram needs at least one energy' : 'Remove species';
        }
      }
      this.syncEnergySettingsFly(d, keepFocused);
      return;
    }

    if (sh.newman) {
      const look = sh.newman.look, tx = look.text ?? { auto: false };
      setCheck('ideal', !!look.ideal);
      if (!isSawhorse(sh.newman)) setCheck('auto', !!tx.auto);
      else {
        setCheck('wedges', !!look.wedges);
        setCheck('rs', !!look.rs);
      }
      return;
    }

    if (sh.torsion) {
      const n = sh.torsion.points?.length ?? 0;
      showStatus((el) => { el.textContent = `${n} pts`; });
      return;
    }

    if (sh.diagram) {
      const d = sh.diagram;
      const rows = rowsOf(d);
      rows.forEach((row, i) => {
        const inp = this.el.querySelector<HTMLInputElement>(`input[data-dp-field="dg-row-${i}"]`);
        if (inp && inp !== keepFocused) {
          inp.value = outlineRowDisplay(row, d.layout);
        }
      });
      return;
    }

    if (sh.plate) {
      if (sh.plate.kind === 'crystal') {
        const c = sh.plate.crystal;
        if (c) {
          setSelect('crystal-style', c.view.style);
          setCheck('hydrogens', c.view.hydrogens);
        }
        return;
      }
      setSelect('look', sh.plate.look);
      if (sh.plate.kind === 'tlc') setCheck('rf', sh.plate.rf);
      else setCheck('sizes', sh.plate.sizes);
    }
  }
}

/** "Show *R*<sub>f</sub> Values", with the italic R and subscript f of the TLC plate window's box. */
function rfLabel(): DocumentFragment {
  const f = document.createDocumentFragment();
  const r = document.createElement('i'), sub = document.createElement('sub');
  r.textContent = 'R';
  sub.textContent = 'f';
  f.append('Show ', r, sub, ' Values');
  return f;
}
