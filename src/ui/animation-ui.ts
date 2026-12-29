// The Transitions and Animations tabs of the Slides ribbon, the Animation pane (in the right-hand
// panel) and the preview window.
//
// Transitions: pick how the slide comes in, the way it moves, how long it takes, and whether the
// show goes on by itself after a time. Animations: select something on the slide and pick an
// effect; each animation has its start (on a click, with or after the one before), its length
// and a delay, and the pane lists them in the order they play.

import { foldIntoInfo } from './info-tip';
import type { Doc, HighlightStyle } from '../model';
import { firstSlideNumber, type Deck } from '../deck/deck';
import type { Selection } from '../editor/editor';
import { selectionBox } from '../editor/arrange';
import { padRect, paintedBox } from '../objects';
import { plainMeasure } from '../chem/reaction';
import type { Rect, Vec } from '../geom';
import { pushAll } from '../io/min-max';
import { fullStyle, highlightSizes } from '../render/highlight';
import {
  TRANSITIONS, DIRS, SPEEDS, EFFECTS, SIDES, PATHS, DEFAULT_TRANSITION_DUR, EMPH_DEFAULTS, isEmphasis, newAnim, animName, slideParts, partOf, partName, targetOf, buildSteps, expandParas, splitParas, wholeOnParas, partHolds, targetKey, presetPath, pathPoints, reversePath, pathThrough, MOVES, paraKey, wholeOfParas,
  type Anim, type CameraMove, type AnimTarget, type Effect, type Part, type PathKind, type Transition, type TransitionKind,
} from '../deck/animation';
import type { View } from '../render/renderer';
import { captionGroups, captionParas, paraBands, Player } from '../deck/playback';
import { isCamera, timedCamera, unionRect } from '../deck/canvas';
import { onImageReady } from '../render/images';
import { modalWindowOpen } from './window-drop';
import { onStereoWorkedOut } from '../chem/off-screen-stereo';

/** Click numbers by the original animation row, using the same paragraph expansion as playback. */
function clickNumbers(doc: Doc, anims: Anim[], parts: Part[]): Map<number, number[]> {
  const paras = (id: number) => captionParas(doc, id);
  const expanded = anims.flatMap((a, i) => expandParas([a], paras, undefined, (id) => captionGroups(doc, id)).map((anim) => ({ anim, i })));
  const split = splitParas(parts, expanded.map((x) => x.anim), (id) => paras(id)?.length ?? 1);
  // (an effect on the whole of a text box played by paragraph goes on each of its paragraphs, as the show has it)
  const played = expanded.flatMap(({ anim, i }) => wholeOnParas([anim], split).map((one) => ({ anim: one, i })));
  const main = played.filter(({ anim }) => !anim.trigger && (isCamera(anim) || partOf(split, anim.target)));
  const out = new Map<number, number[]>();
  let n = 0;
  for (const st of buildSteps(main.map((x) => x.anim))) {
    if (!st.auto) n++;
    for (const it of st.items) {
      const i = main[it.index].i;
      const clicks = out.get(i) ?? [];
      if (!clicks.includes(n)) clicks.push(n);
      out.set(i, clicks);
    }
  }
  return out;
}

export interface AnimationHooks {
  /** The deck showing in Slides mode (null in other modes). */
  deck(): Deck | null;
  /** The slide being edited. */
  doc(): Doc;
  /** What is selected on the slide (a text box being typed in counts). */
  selection(): Selection;
  select(sel: Selection): void;
  finishTyping(): void;
  flash(msg: string, ms?: number): void;
  /** Draw the slide again (the numbers beside animated objects changed). */
  repaint(): void;
  /** The element the slide is drawn in (for drawing a custom path over it), and how the slide sits in it. */
  host(): HTMLElement;
  view(): View;
  /** A keyframe move was picked in the pane: pick its keyframe on the canvas (by the keyframe's id). */
  keyframe?(id: number): void;
  /**
   * Turn in 3-D: the Key Views window for a structure on the slide (named by one of its atoms),
   * starting from the views it turns to now. Null: canceled. `since`: the deck's newest step before
   * the structure was given its real 3-D shape for it, when it was, which the views join as one step.
   */
  keyViews?(atom: number, views: number[][], dur: number): Promise<{ views: number[][]; from?: (number | null)[]; dur: number; since?: { step: object | undefined } } | null>;
}

const svg = (body: string, size = 22) => `<svg viewBox="0 0 22 22" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

const TRANSITION_ICONS: Record<TransitionKind, string> = {
  none: svg('<rect x="3" y="5" width="16" height="12" rx="1"/><path d="M5 15L17 7" opacity=".6"/>'),
  fade: svg('<rect x="3" y="5" width="10" height="9" rx="1" opacity=".35" fill="currentColor"/><rect x="9" y="8" width="10" height="9" rx="1" fill="currentColor" opacity=".8"/>'),
  push: svg('<rect x="2" y="6" width="8" height="10" rx="1" opacity=".5"/><rect x="11" y="6" width="9" height="10" rx="1" fill="currentColor" opacity=".8"/><path d="M8 3h7m-2-2l2 2-2 2"/>'),
  wipe: svg('<rect x="3" y="5" width="16" height="12" rx="1"/><path d="M11 5v12" stroke-width="2"/><rect x="11" y="5" width="8" height="12" fill="currentColor" opacity=".8"/>'),
  cover: svg('<rect x="2" y="5" width="13" height="12" rx="1" opacity=".5"/><rect x="8" y="5" width="12" height="12" rx="1" fill="currentColor" opacity=".8"/>'),
  morph: svg('<circle cx="7" cy="9" r="3.5" opacity=".45" fill="currentColor"/><rect x="11" y="9" width="8" height="8" rx="1" fill="currentColor" opacity=".85"/><path d="M9.5 7.5c3-3 6-2 7 1m0 0l.3-2.4M16.5 8.5l-2.3-.6"/>'),
};

const EFFECT_ICONS: Record<Effect, string> = {
  appear: svg('<path d="M11 3l2 5.5 5.5.5-4.2 3.6 1.4 5.4L11 15l-4.7 3 1.4-5.4L3.5 9l5.5-.5z" fill="currentColor"/>'),
  fade: svg('<path d="M11 3l2 5.5 5.5.5-4.2 3.6 1.4 5.4L11 15l-4.7 3 1.4-5.4L3.5 9l5.5-.5z" fill="currentColor" opacity=".45"/>'),
  wipe: svg('<path d="M11 3l2 5.5 5.5.5-4.2 3.6 1.4 5.4L11 15l-4.7 3 1.4-5.4L3.5 9l5.5-.5z"/><path d="M3 12h16v7H3z" fill="currentColor" stroke="none" opacity=".75"/>'),
  fly: svg('<path d="M13 3l1.6 4.5 4.4.4-3.4 2.9 1.1 4.3L13 12.7l-3.7 2.4 1.1-4.3L7 7.9l4.4-.4z" fill="currentColor"/><path d="M2 17h7M3 20h6M5 14h3"/>'),
  pulse: svg('<path d="M11 5l1.5 4 4 .4-3 2.6 1 4L11 13.8 7.5 16l1-4-3-2.6 4-.4z" fill="currentColor"/><path d="M11 1.5v1.5M3 11H1.5M20.5 11H19M4.5 4.5l1 1M17.5 4.5l-1 1"/>'),
  grow: svg('<path d="M11 6l1.2 3.2 3.3.3-2.5 2.2.8 3.3L11 13.2 8.2 15l.8-3.3-2.5-2.2 3.3-.3z" fill="currentColor"/><path d="M2 2h5M2 2v5M20 2h-5M20 2v5M2 20h5M2 20v-5M20 20h-5M20 20v-5"/>'),
  spin: svg('<path d="M11 6l1.2 3.2 3.3.3-2.5 2.2.8 3.3L11 13.2 8.2 15l.8-3.3-2.5-2.2 3.3-.3z" fill="currentColor"/><path d="M18.5 8A8 8 0 1 0 19 13m-.5-5l.4-3.2M18.5 8l-3.1-.6"/>'),
  transparency: svg('<path d="M11 3l2 5.5 5.5.5-4.2 3.6 1.4 5.4L11 15l-4.7 3 1.4-5.4L3.5 9l5.5-.5z" fill="currentColor" opacity=".25"/><path d="M11 3l2 5.5 5.5.5-4.2 3.6 1.4 5.4L11 15l-4.7 3 1.4-5.4L3.5 9l5.5-.5z"/>'),
  colour: svg('<path d="M11 3l2 5.5 5.5.5-4.2 3.6 1.4 5.4L11 15l-4.7 3 1.4-5.4L3.5 9l5.5-.5z" fill="currentColor"/><path d="M3 20h16" stroke-width="2.5" stroke="#e53935"/>'),
  path: svg('<path d="M4 17C7 4 15 18 18 5" stroke-dasharray="2 2"/><circle cx="4" cy="17" r="2" fill="#2e8b57" stroke="none"/><circle cx="18" cy="5" r="2" fill="#c0392b" stroke="none"/>'),
  turn3d: svg('<path d="M11 3l7 4v8l-7 4-7-4V7z" fill="currentColor" opacity=".25"/><path d="M11 3l7 4v8l-7 4-7-4V7zM4 7l7 4 7-4M11 11v8"/><path d="M2.5 13.5a9 4 0 0 0 17 0m0 0l.2-2.2m-.2 2.2l-2-.8" stroke-width="1.1"/>'),
  camera: svg('<rect x="2" y="6" width="8" height="6" rx="1" stroke-dasharray="2 1.5"/><rect x="12" y="9" width="8" height="6" rx="1" fill="currentColor" opacity=".8"/><path d="M8 15c2 2 4 2 5 1m0 0l-.3-2M13 16l-2 .2"/>'),
};

const ICONS = {
  preview: svg('<path d="M7 5l10 6-10 6z" fill="currentColor"/>'),
  pane: svg('<rect x="3" y="3" width="16" height="16" rx="1"/><path d="M12 3v16M14 7h3M14 10h3M14 13h3"/>'),
  painter: svg('<rect x="4" y="3" width="13" height="5" rx="1"/><path d="M17 5.5h2v5h-8v3"/><rect x="9.5" y="13.5" width="3" height="6" rx="1" fill="currentColor"/><path d="M2 12l1.5 1.5M2 16h2M5 19l1-1.5" stroke-width="1.1"/>'),
  click: svg('<path d="M7 3l9 7-4 1 2.5 5-2 1-2.5-5L7 15z"/>', 14),
  after: svg('<circle cx="11" cy="11" r="7"/><path d="M11 6v5l3 2"/>', 14),
};

const ENTRANCE = '#2e8b57', EXIT = '#c0392b', EMPHASIS = '#c99700', PATH = '#5b6b84';
const effectColour = (a: Anim) => (a.effect === 'path' ? PATH : isEmphasis(a.effect) ? EMPHASIS : a.exit ? EXIT : ENTRANCE);

/**
 * The parts of the slide the selection touches. A selection of highlighted atoms and bonds only
 * (as Select Highlight, or clicking a highlight in the Animation pane, makes) is their
 * highlights, not the whole structure, so a highlight can be animated on its own.
 */
function selectedParts(parts: Part[], sel: Selection): Part[] {
  const hl = parts.filter((p) => p.kind === 'highlight');
  const onlyLit = (sel.atoms.size || sel.bonds.size) && !sel.captions.size && !sel.arrows.size && !sel.shapes.size
    && [...sel.atoms].every((id) => hl.some((p) => p.sel.atoms.has(id))) && [...sel.bonds].every((id) => hl.some((p) => p.sel.bonds.has(id)));
  if (onlyLit) {
    const lit = hl.filter((p) => [...sel.bonds].some((id) => p.sel.bonds.has(id)) || [...sel.atoms].some((id) => p.sel.atoms.has(id)));
    // a whole structure selected is the structure, even when all of it is highlighted (unless
    // its highlight was picked as such)
    const same = (a: Set<number>, b: Set<number>) => a.size === b.size && [...a].every((x) => b.has(x));
    const picked = highlightPick && same(highlightPick.atoms, sel.atoms) && same(highlightPick.bonds, sel.bonds);
    const whole = parts.some((p) => p.kind === 'drawing' && p.sel.atoms.size && [...p.sel.atoms].every((id) => sel.atoms.has(id)));
    if (lit.length && (picked || !whole)) return lit;
  }
  const hit = (p: Part) => p.kind !== 'highlight' && (
    [...sel.atoms].some((id) => p.sel.atoms.has(id)) || [...sel.captions].some((id) => p.sel.captions.has(id))
    || [...sel.arrows].some((id) => p.sel.arrows.has(id)) || [...sel.shapes].some((id) => p.sel.shapes.has(id)));
  return parts.filter(hit);
}

/** The highlight last picked as an object (Select Highlight, or the Animation pane's list): its atoms and bonds. */
let highlightPick: Selection | null = null;

/** Remember that this selection is a highlight picked as an object (to animate it rather than its structure). */
export function pickHighlight(sel: Selection): void { highlightPick = sel; }

/** Something else is selected: the same atoms selected again later are the structure. */
function dropHighlightPick(sel: Selection): void {
  const same = (a: Set<number>, b: Set<number>) => a.size === b.size && [...a].every((x) => b.has(x));
  if (highlightPick && !(!sel.captions.size && !sel.arrows.size && !sel.shapes.size && same(highlightPick.atoms, sel.atoms) && same(highlightPick.bonds, sel.bonds))) highlightPick = null;
}

/** A number box's value; NaN when it is emptied (Number('') would be 0: no time, no turn, fully see-through), so the box goes back to what it was. */
const typed = (i: HTMLInputElement): number => (i.value.trim() ? Number(i.value) : NaN);

/** What a tag says: its clicks in order, then the sign of an animation set off by a trigger. */
const markerText = (l: string[]): string => {
  // (0, what plays by itself as the slide comes in, is a number too)
  const at = (t: string) => { const n = Number(t); return Number.isFinite(n) ? n : Number.MAX_VALUE; };
  return [...l].sort((a, b) => at(a) - at(b)).join(', ');
};

/** Boxes of a slide's parts for the markers, kept per drawing until it changes (by its version, and Doc.restores). */
const markerBoxes = new WeakMap<Doc, { version: number; restores: number; boxes: Map<string, Rect | null> }>();

/**
 * A part's box as the slide show measures it (text as laid out, plainMeasure), remembered until the
 * drawing changes: measuring text and labels on every repaint is slow on a large structure.
 */
export function markerBox(doc: Doc, p: Part): Rect | null {
  let memo = markerBoxes.get(doc);
  if (!memo || memo.version !== doc.version || memo.restores !== doc.restores) markerBoxes.set(doc, (memo = { version: doc.version, restores: doc.restores, boxes: new Map() }));
  const ids = (x: Set<number>) => [...x].join(',');
  const key = `${p.kind}|${p.para ?? ''}|${ids(p.sel.atoms)}|${ids(p.sel.bonds)}|${ids(p.sel.captions)}|${ids(p.sel.arrows)}|${ids(p.sel.shapes)}`;
  // (one paragraph of a text box: its own band)
  if (!memo.boxes.has(key)) memo.boxes.set(key, p.para !== undefined && p.sel.captions.size ? paraBands(doc, Math.min(...p.sel.captions))[p.para] ?? null : selectionBox(doc, p.sel, plainMeasure(doc)));
  return memo.boxes.get(key)!;
}

/**
 * Where all that a part of the slide paints is: its box with its shapes' glow, shadow and reflection,
 * and the highlights on its structures with theirs. (Text itself has no glow here.) Null for a part
 * with no box.
 */
function paintedMarkerBox(doc: Doc, p: Part): Rect | null {
  const own = markerBox(doc, p);
  if (!own) return null;
  let b = own;
  for (const id of p.sel.shapes) { const s = doc.shapes.get(id); if (s) b = unionRect(b, paintedBox(s, doc.style.lineWidth)); }
  const L = doc.style.bondLength;
  const lit = (o: { highlight?: string; hl?: HighlightStyle; s?: number }, ends: (Vec | undefined)[], labeled: boolean) => {
    if (!o.highlight) return;
    const st = fullStyle(o.hl), unit = L * (o.s ?? 1) * st.size;
    const reach = Math.max(st.glow ? st.glowSize * unit : 0, st.line === 'none' ? 0 : st.lineWidth / 2, st.shadow ? (st.shadowDistance + st.shadowBlur / 2) * unit : 0);
    const { disc } = highlightSizes(L * (o.s ?? 1), st.size);
    for (const q of ends) if (q) b = unionRect(b, padRect({ x1: q.x, y1: q.y, x2: q.x, y2: q.y }, disc + reach));
    // (grown round a label)
    if (labeled && st.fit) b = unionRect(b, padRect(own, 0.04 * unit + reach));
  };
  for (const id of p.sel.atoms) { const a = doc.atoms.get(id); if (a) lit(a, [a], a.z !== 6 || !!a.label); }
  for (const id of p.sel.bonds) { const d = doc.bonds.get(id); if (d) lit(d, [doc.atoms.get(d.a1), doc.atoms.get(d.a2)], false); }
  return b;
}

export class AnimationUI {
  /** The animation picked in the pane (its place in the slide's list), or null. */
  private get picked(): number | null { return this.pick0 && this.pick0.deck.deref() === this.hooks.deck() && this.pick0.slide === this.hooks.deck()?.current?.id ? this.pick0.n : null; }
  private set picked(n: number | null) { const deck = this.hooks.deck(); this.pick0 = n === null || !deck ? null : { deck: new WeakRef(deck), slide: deck.current?.id, n }; }
  /** The pick with the presentation and slide it was made on: another tab's animation can have the same number. (Held weakly, so a presentation closed with a pick in it is let go.) */
  private pick0: { deck: WeakRef<Deck>; slide: number | undefined; n: number } | null = null;
  private paneOn = false;
  private list: HTMLDivElement;
  private paneKey = '';
  private kinds = new Map<TransitionKind, HTMLButtonElement>();
  private effectBtns: HTMLButtonElement[] = [];
  private $ = <T extends HTMLElement>(s: string) => this.ribbon.querySelector<T>(s)!;

  constructor(private ribbon: HTMLElement, private section: HTMLElement, private hooks: AnimationHooks) {
    for (const el of ribbon.querySelectorAll<HTMLElement>('[data-icon]')) el.innerHTML = ICONS[el.dataset.icon as keyof typeof ICONS] ?? '';
    // tabs
    for (const b of ribbon.querySelectorAll<HTMLButtonElement>('[data-sl-tab]')) b.addEventListener('click', () => this.showTab(b.dataset.slTab!));
    // transitions
    const kinds = this.$('#tr-kinds');
    for (const t of TRANSITIONS) {
      const b = document.createElement('button');
      b.className = 'rb-big';
      b.type = 'button';
      b.setAttribute('aria-pressed', 'false');
      b.title = t.id === 'none' ? 'No transition: the slide just appears' : `${t.name}: ${t.id === 'fade' ? 'the new slide fades in over the old one' : t.id === 'push' ? 'the new slide pushes the old one off' : t.id === 'wipe' ? 'the new slide is uncovered across the old one' : t.id === 'morph' ? 'objects on both slides move and resize to their new positions; others fade (use the same title, structures, shapes or pictures on the next slide)' : 'the new slide slides in over the old one'}`;
      b.innerHTML = `<span class="rb-icon">${TRANSITION_ICONS[t.id]}</span>${t.name}`;
      b.addEventListener('click', () => this.setTransition({ kind: t.id, ...(t.dirs ? { dir: this.transition()?.dir ?? 'left' } : {}) }));
      this.kinds.set(t.id, b);
      kinds.append(b);
    }
    const dirSel = this.$<HTMLSelectElement>('#tr-dir');
    for (const d of DIRS) dirSel.add(new Option(d.name, d.id));
    dirSel.addEventListener('change', () => this.setTransition({ dir: dirSel.value as Transition['dir'] }));
    const fillSpeeds = (sel: HTMLSelectElement) => {
      for (const s of SPEEDS) sel.add(new Option(`${s.name} (${s.dur} s)`, String(s.dur)));
      sel.add(new Option('Custom', 'own'));
    };
    const trSpeed = this.$<HTMLSelectElement>('#tr-speed');
    fillSpeeds(trSpeed);
    trSpeed.addEventListener('change', () => { if (trSpeed.value !== 'own') this.setTransition({ dur: Number(trSpeed.value) }); });
    const trDur = this.$<HTMLInputElement>('#tr-dur');
    trDur.addEventListener('change', () => { const v = Number(trDur.value); if (v > 0) this.setTransition({ dur: v }); else this.refresh(); });
    const afterOn = this.$<HTMLInputElement>('#tr-after-on'), after = this.$<HTMLInputElement>('#tr-after');
    // (0 seconds is a time, as in PowerPoint: the slide goes on as soon as its animations have played; an empty box is none)
    const afterTime = (): number | undefined => { const text = after.value.trim(), v = Number(text); return text && Number.isFinite(v) && v >= 0 ? v : undefined; };
    afterOn.addEventListener('change', () => this.setTransition({ advanceAfter: afterOn.checked ? afterTime() ?? 5 : undefined }));
    after.addEventListener('change', () => this.setTransition({ advanceAfter: afterTime() }));
    ribbon.querySelector('[data-tr="apply-all"]')!.addEventListener('click', () => {
      const deck = hooks.deck();
      if (!deck) return;
      deck.setTransition(this.transition(), deck.slides.map((_, i) => i), 'Apply Transition to All Slides');
      hooks.flash(`Every slide now has this slide's transition.`);
    });
    ribbon.querySelector('[data-tr="preview"]')!.addEventListener('click', () => this.preview());
    this.$('#an-views').addEventListener('click', () => void this.keyViews());
    // animations
    const effects = this.$('#an-effects');
    const gallery = document.createElement('div');
    gallery.className = 'an-gallery';
    const EMPH_TIPS: Record<string, string> = {
      pulse: 'the selected objects swell a little and back, to draw the eye',
      grow: 'the selected objects grow (or shrink) and stay that size; set the size in Effect Options',
      spin: 'the selected objects rotate; set how far in Effect Options',
      transparency: 'the selected objects become semi-transparent and stay that way; set the amount in Effect Options',
      colour: 'a shape\'s fill or text color changes (structures and pictures are recolored entirely); choose the color in Effect Options. PowerPoint can\'t recolor structures or pictures',
      turn3d: 'a structure rotates smoothly in 3-D to each key view you set, one view per click (Key Views… in Effect Options). PowerPoint shows it static',
    };
    for (const exit of [false, true, null]) {
      for (const e of EFFECTS) {
        // a row each: entrance, exit, then emphasis (null), so the gallery is three rows tall like the
        // ribbon's other groups
        if ((exit === null) !== !!e.emph) continue;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'an-effect';
        const name = animName(newAnim({ kind: 'shape', id: 0 }, e.id, !!exit));
        b.innerHTML = `<span style="color: ${exit === null ? EMPHASIS : exit ? EXIT : ENTRANCE}">${EFFECT_ICONS[e.id]}</span>${name}`;
        b.title = exit === null ? `${name} (emphasis): ${EMPH_TIPS[e.id]}` : `${name}: ${exit ? 'the selected objects go' : 'the selected objects come in'}${e.id === 'appear' ? ' at once' : e.id === 'fade' ? ' by fading' : e.id === 'wipe' ? (exit ? ', wiped away from one side' : ', uncovered from one side') : exit ? ' off the slide' : ' from off the slide'}`;
        b.dataset.effect = e.id;
        b.dataset.exit = String(!!exit);
        b.style.gridRow = exit === null ? '3' : exit ? '2' : '1';
        b.addEventListener('click', () => this.applyEffect(e.id, !!exit));
        this.effectBtns.push(b);
        gallery.append(b);
      }
    }
    effects.append(gallery);
    const from = this.$<HTMLSelectElement>('#an-from');
    for (const sd of SIDES) from.add(new Option(sd.name, sd.id));
    from.addEventListener('change', () => this.changePicked({ from: from.value as Anim['from'] }, 'Effect options'));
    // emphasis settings: how big, how far round, how see-through, what colour
    const amount = this.$<HTMLInputElement>('#an-amount');
    amount.addEventListener('change', () => {
      const v = typed(amount);
      const a = this.anims()[this.current()[0]];
      if (!a || !Number.isFinite(v)) { this.refresh(); return; }
      if (a.effect === 'grow' && v > 0) this.changePicked({ scale: v / 100 }, 'Grow/Shrink size');
      else if (a.effect === 'spin') this.changePicked({ turn: v }, 'Spin amount');
      else if (a.effect === 'transparency' && v >= 0 && v <= 100) this.changePicked({ opacity: v / 100 }, 'Transparency amount');
      else this.refresh();
    });
    const colour = this.$<HTMLInputElement>('#an-colour');
    colour.addEventListener('change', () => this.changePicked({ color: colour.value }, 'Color Change color'));
    // keyframe moves on a canvas slide: how the view moves, and whether its time follows the distance
    const move = this.$<HTMLSelectElement>('#an-move');
    for (const m of MOVES) {
      const o = new Option(m.name, m.id);
      o.title = `${m.name}: ${m.tip}`;
      move.add(o);
    }
    move.addEventListener('change', () => this.changePicked({ move: move.value as CameraMove }, 'Keyframe move'));
    const byDist = this.$<HTMLInputElement>('#an-bydist');
    byDist.addEventListener('change', () => this.changePicked({ byDistance: byDist.checked || undefined }, byDist.checked ? 'Move time by distance' : 'Move time'));
    const start = this.$<HTMLSelectElement>('#an-start');
    start.addEventListener('change', () => this.changePicked({ start: start.value as Anim['start'] }, 'Animation start'));
    const anSpeed = this.$<HTMLSelectElement>('#an-speed');
    fillSpeeds(anSpeed);
    anSpeed.addEventListener('change', () => { if (anSpeed.value !== 'own') this.changePicked({ dur: Number(anSpeed.value) }, 'Animation speed'); });
    const anDur = this.$<HTMLInputElement>('#an-dur');
    anDur.addEventListener('change', () => { const v = typed(anDur); if (v >= 0) this.changePicked({ dur: v }, 'Animation duration'); else this.refresh(); });
    const delay = this.$<HTMLInputElement>('#an-delay');
    delay.addEventListener('change', () => { const v = typed(delay); if (v >= 0) this.changePicked({ delay: v }, 'Animation delay'); else this.refresh(); });
    // motion paths
    const pathSel = this.$<HTMLSelectElement>('#an-path');
    for (const p of PATHS) {
      const o = new Option(p.name, p.id);
      o.title = `The selected objects move ${p.tip}`;
      pathSel.add(o);
    }
    pathSel.addEventListener('change', () => { const k = pathSel.value as PathKind; if (k) this.applyPath(k); });
    ribbon.querySelector('[data-an="reverse-path"]')!.addEventListener('click', () => this.reversePaths());
    // by paragraph, and triggers
    const seq = this.$<HTMLSelectElement>('#an-seq');
    seq.addEventListener('change', () => this.changePicked({ byPara: seq.value === 'para' ? true : undefined, lastFirst: undefined }, seq.value === 'para' ? 'Animate by paragraph' : 'Animate as one object'));
    const trig = this.$<HTMLSelectElement>('#an-trigger');
    trig.addEventListener('change', () => {
      const t = this.triggerChoices.get(trig.value);
      this.changePicked({ trigger: t ? { ...t } : undefined }, t ? 'Trigger' : 'Remove trigger');
    });
    // the Animation Painter: one click paints once, a double-click keeps painting
    const painter = ribbon.querySelector<HTMLButtonElement>('[data-an="painter"]')!;
    let clickWait = 0;
    painter.addEventListener('click', () => {
      clearTimeout(clickWait);
      if (this.painter) { this.stopPainter(); return; }
      clickWait = window.setTimeout(() => this.startPainter(false), 220);
    });
    painter.addEventListener('dblclick', () => { clearTimeout(clickWait); this.startPainter(true); });
    ribbon.querySelector('[data-an="remove"]')!.addEventListener('click', () => this.removePicked());
    ribbon.querySelector('[data-an="earlier"]')!.addEventListener('click', () => this.move(-1));
    ribbon.querySelector('[data-an="later"]')!.addEventListener('click', () => this.move(1));
    ribbon.querySelector('[data-an="pane"]')!.addEventListener('click', () => this.showPane(!this.paneOn));
    ribbon.querySelector('[data-an="preview"]')!.addEventListener('click', () => this.preview(false));
    // the pane
    const h = document.createElement('h2');
    h.textContent = 'Animation';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'an-close';
    close.textContent = '×';
    close.title = 'Close the Animation pane';
    close.setAttribute('aria-label', 'Close the Animation pane');
    close.addEventListener('click', () => this.showPane(false));
    h.append(close);
    const bar = document.createElement('div');
    bar.className = 'an-bar';
    const play = document.createElement('button');
    play.type = 'button';
    play.innerHTML = `${svg('<path d="M7 5l10 6-10 6z" fill="currentColor"/>', 12)} Play All`;
    play.title = 'Play this slide\'s animations';
    play.addEventListener('click', () => this.preview(false));
    const up = document.createElement('button');
    up.type = 'button';
    up.textContent = '▲';
    up.title = 'Play the selected animation earlier';
    up.addEventListener('click', () => this.move(-1));
    const down = document.createElement('button');
    down.type = 'button';
    down.textContent = '▼';
    down.title = 'Play the selected animation later';
    down.addEventListener('click', () => this.move(1));
    bar.append(play, up, down);
    this.list = document.createElement('div');
    this.list.className = 'an-list';
    this.list.setAttribute('role', 'listbox');
    this.list.setAttribute('aria-label', 'Animations on this slide');
    this.list.tabIndex = 0;
    this.list.addEventListener('keydown', (e) => {
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); this.removePicked(); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const n = this.anims().length;
        if (!n) return;
        this.pick(Math.max(0, Math.min(n - 1, (this.picked ?? -1) + (e.key === 'ArrowUp' ? -1 : 1))));
      }
    });
    const note = document.createElement('p');
    note.className = 'muted small';
    note.textContent = 'Numbers are clicks. Drag a row, or use ▲ ▼, to change the order.';
    // the slide's highlights, to pick one as an object (it is part of its structure on the slide)
    this.highlights = document.createElement('div');
    this.highlights.className = 'an-highlights';
    foldIntoInfo(note, h);
    section.replaceChildren(h, bar, this.list, this.highlights, note);
  }

  private highlights!: HTMLDivElement;
  /** The objects a trigger can be (the slide's parts), by key, as the Trigger list offers them. */
  private triggerChoices = new Map<string, AnimTarget>();
  /** The Animation Painter's animations (copied from an object on a slide), and whether it keeps painting. */
  private painter: { anims: Anim[]; from: Part; slide?: object | null; sticky: boolean } | null = null;
  private painterKeys = (e: KeyboardEvent) => { if (e.key === 'Escape' && this.painter && !modalWindowOpen()) { e.preventDefault(); e.stopPropagation(); this.stopPainter(); } };

  /** Pick up the selected object's animations, to give to the next object clicked. */
  private startPainter(sticky: boolean): void {
    const doc = this.hooks.doc();
    const parts = slideParts(doc);
    const chosen = selectedParts(parts, this.hooks.selection());
    const from = chosen[0];
    const anims = from ? this.anims().filter((a) => partOf(parts, a.target) === from) : [];
    if (!from || !anims.length) { this.hooks.flash('Select an object that has animations first, then click Animation Painter.'); return; }
    this.painter = { anims: wholeOfParas(anims).map((a) => structuredClone(a)), from, slide: this.hooks.deck()?.current, sticky };
    this.ribbon.querySelector('[data-an="painter"]')?.setAttribute('aria-pressed', 'true');
    window.addEventListener('keydown', this.painterKeys, true);
    this.hooks.flash(sticky ? 'Animation Painter: click each object to give it these animations; Esc when done.' : 'Animation Painter: click an object to give it these animations.');
  }

  private stopPainter(): void {
    this.painter = null;
    this.ribbon.querySelector('[data-an="painter"]')?.setAttribute('aria-pressed', 'false');
    window.removeEventListener('keydown', this.painterKeys, true);
  }

  /** Give the objects now selected the painter's animations (in place of their own). True when it painted. */
  private paint(): boolean {
    const pt = this.painter;
    if (!pt) return false;
    const doc = this.hooks.doc();
    const parts = slideParts(doc);
    // not the object the animations came from: its Part is a new object on every call, so it is told by its target
    // (only on the slide they came from: a duplicated slide's objects have the same ids as the original's)
    const elsewhere = !!pt.slide && this.hooks.deck()?.current !== pt.slide;
    const fromKey = elsewhere ? null : targetKey(targetOf(pt.from));
    const to = selectedParts(parts, this.hooks.selection()).filter((p) => targetKey(targetOf(p)) !== fromKey);
    if (!to.length) return false;
    const kept = this.anims().filter((a) => !to.includes(partOf(parts, a.target)!));
    const added = to.flatMap((p, k) => pt.anims.map((a, j) => {
      const t = targetOf(p);
      const copy: Anim = { ...structuredClone(a), target: t, ...(k && !j ? { start: 'with' as const } : {}) };
      // (what starts it is a thing on the slide it came from: on another slide it is the object itself, when it was that there, or a click anywhere)
      if (elsewhere && copy.trigger) { if (partHolds(pt.from, copy.trigger)) { copy.trigger = t; copy.start = a.start; } else { delete copy.trigger; if (!k && !j) copy.start = 'click'; } }
      if (t.kind !== 'caption') { delete copy.byPara; delete copy.lastFirst; }
      return copy;
    }));
    // the ribbon and Remove go on with what was just painted, not the animation picked before
    this.picked = kept.length;
    this.setAnims([...kept, ...added], 'Animation Painter');
    if (!pt.sticky) this.stopPainter();
    return true;
  }

  /** Give the selected objects a motion path (or change the path of the animation picked). */
  applyPath(kind: PathKind): void {
    if (kind === 'custom') { this.drawPath(); return; }
    this.addOrChange('path', { pathKind: kind, path: presetPath(kind, this.hooks.deck()?.size ?? { w: 960, h: 540 }) });
  }

  /** Click out a path on the slide (double-click or Enter to finish, Esc to stop), for the selected objects. */
  private drawPath(): void {
    const doc = this.hooks.doc();
    if (!selectedParts(slideParts(doc), this.hooks.selection()).length && this.picked === null) {
      this.hooks.flash('Select an object on the slide first, then choose Custom Path and click out its path.');
      this.refresh();
      return;
    }
    const host = this.hooks.host();
    const over = document.createElement('div');
    over.className = 'an-path-draw';
    over.tabIndex = -1;
    const ns = 'http://www.w3.org/2000/svg';
    const pic = document.createElementNS(ns, 'svg');
    const line = document.createElementNS(ns, 'polyline');
    pic.append(line);
    over.append(pic);
    host.append(over);
    over.focus();
    this.hooks.flash('Custom path: click each point it goes through; double-click (or Enter) to finish, Esc to stop.', 8000);
    const pts: { x: number; y: number }[] = [];
    let hover: { x: number; y: number } | null = null;
    const toSlide = (e: MouseEvent) => {
      const r = host.getBoundingClientRect(), v = this.hooks.view();
      return { x: (e.clientX - r.left - v.ox) / v.scale, y: (e.clientY - r.top - v.oy) / v.scale };
    };
    const show = () => {
      const v = this.hooks.view();
      line.setAttribute('points', [...pts, ...(hover ? [hover] : [])].map((p) => `${p.x * v.scale + v.ox},${p.y * v.scale + v.oy}`).join(' '));
    };
    const done = (keep: boolean) => {
      over.remove();
      if (keep && pts.length > 1) this.addOrChange('path', { pathKind: 'custom', path: pathThrough(pts, this.hooks.deck()?.size ?? { w: 960, h: 540 }) });
      else this.refresh();
    };
    over.addEventListener('pointermove', (e) => { hover = toSlide(e); show(); });
    over.addEventListener('click', (e) => { pts.push(toSlide(e)); show(); });
    over.addEventListener('dblclick', (e) => { e.preventDefault(); done(true); });
    over.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); done(false); }
      else if (e.key === 'Enter') { e.preventDefault(); done(true); }
    });
  }

  /** The animation picked (or the selected objects') becomes `effect` with these settings, else the selected objects get it. */
  private addOrChange(effect: Effect, extra: Partial<Anim>): void {
    const doc = this.hooks.doc();
    const parts = slideParts(doc);
    let anims = this.anims().map((a) => ({ ...a }));
    const chosen = selectedParts(parts, this.hooks.selection());
    const pa = this.picked !== null ? anims[this.picked] : undefined, picked = pa && !isCamera(pa) ? pa : undefined;
    const pickedPart = picked ? partOf(parts, picked.target) : undefined;
    if (picked && picked.effect === effect && (!chosen.length || (pickedPart && chosen.length === 1 && chosen[0] === pickedPart))) {
      anims[this.picked!] = { ...picked, ...extra };
      this.setAnims(anims, `${animName(anims[this.picked!])}`);
      return;
    }
    if (!chosen.length) { this.hooks.flash('Select a picture, text box, shape or structure on the slide first, then choose a path.'); this.refresh(); return; }
    const added = chosen.map((p, k) => ({ ...newAnim(targetOf(p), effect), ...extra, ...(k ? { start: 'with' as const } : {}) }));
    anims = [...anims, ...added];
    this.picked = anims.length - added.length;
    this.setAnims(anims, `${animName(added[0])} Animation`);
  }

  /** The slide's highlights as buttons: one selects that highlight, ready for an effect. */
  private refreshHighlights(): void {
    const doc = this.hooks.doc();
    const hl = slideParts(doc).filter((p) => p.kind === 'highlight');
    if (!hl.length) { this.highlights.replaceChildren(); return; }
    const head = document.createElement('div');
    head.className = 'muted small';
    head.textContent = 'Highlights (choose one, then an effect):';
    this.highlights.replaceChildren(head, ...hl.map((p) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'an-hl';
      const x = p.sel.atoms.size ? doc.atoms.get(Math.min(...p.sel.atoms)) : doc.bonds.get(Math.min(...p.sel.bonds));
      const dot = document.createElement('span');
      dot.className = 'tb-look-dot';
      dot.style.background = x?.highlight ?? '#ccc';
      b.append(dot, partName(doc, p));
      b.title = 'Select this highlight individually to animate it as a shape';
      b.addEventListener('click', () => this.selectHighlight(p.sel));
      return b;
    }));
  }

  /** Select a highlight as an object of its own (Select Highlight, or the pane's list). */
  selectHighlight(sel: Selection): void {
    const pick: Selection = { atoms: new Set(sel.atoms), bonds: new Set(sel.bonds), captions: new Set(), arrows: new Set(), shapes: new Set() };
    pickHighlight(pick);
    this.picked = null;
    this.hooks.select(pick);
    this.paneKey = '';
    this.refresh();
  }

  // ---------------------------------------------------------------- state

  private slideIndex(): number { return this.hooks.deck()?.index ?? 0; }
  private transition(): Transition | undefined { return this.hooks.deck()?.current?.transition; }
  private anims(): Anim[] { return this.hooks.deck()?.current?.anims ?? []; }
  /** Animation i of the slide as the show plays it (a keyframe move's time worked out from the distance when it follows it). */
  private timed(i: number): Anim {
    const deck = this.hooks.deck(), keys = deck?.current?.canvas?.keys;
    const anims = this.anims();
    return keys && deck && isCamera(anims[i]) ? timedCamera(anims, keys, deck.size)[i] : anims[i];
  }
  /** What a keyframe move is called in the pane: the keyframe it goes to, by number. */
  private moveName(a: Anim): string {
    const n = (this.hooks.deck()?.current?.canvas?.keys.findIndex((k) => k.id === a.target.id) ?? -1) + 1;
    return `${a.back ? 'Back to keyframe' : 'Keyframe'} ${n || '?'} (${MOVES.find((m) => m.id === (a.move ?? 'pan'))?.name ?? 'Pan'})`;
  }

  /** The ribbon tab showing ('home', 'transitions' or 'animations'). */
  tab = 'home';

  showTab(name: string): void {
    this.tab = name;
    for (const b of this.ribbon.querySelectorAll<HTMLButtonElement>('[data-sl-tab]')) b.setAttribute('aria-selected', String(b.dataset.slTab === name));
    for (const p of this.ribbon.querySelectorAll<HTMLElement>('[data-sl-panel]')) p.hidden = p.dataset.slPanel !== name;
    this.refresh();
    this.hooks.repaint();
  }

  get paneShown(): boolean { return this.paneOn; }

  showPane(on: boolean): void {
    this.paneOn = on;
    this.ribbon.querySelector('[data-an="pane"]')?.setAttribute('aria-pressed', String(on));
    document.querySelector('[data-cmd="animation-pane"]')?.setAttribute('aria-checked', String(on));
    this.update();
    this.hooks.repaint();
  }

  /** Show or hide everything for the mode (only Slides mode has transitions and animations). */
  update(): void {
    this.section.hidden = !(this.hooks.deck() && this.paneOn);
    this.paneKey = '';
    this.refresh();
  }

  /** Whether the slide shows numbers beside its animated objects (the Animations tab or the pane is open). */
  get showsMarkers(): boolean {
    return !!this.hooks.deck() && (this.tab === 'animations' || this.paneOn);
  }

  /** The slide changed (another slide, or an undo): the pane's pick no longer means anything. */
  slideChanged(): void {
    dropHighlightPick(this.hooks.selection());
    this.picked = null;
    this.paneKey = '';
    this.refresh();
  }

  /** Bring the ribbon and pane up to date (cheap to call every frame). */
  refresh(): void {
    const deck = this.hooks.deck();
    if (!deck?.current) return;
    if (this.tab === 'transitions') this.showTransition();
    if (this.tab === 'animations') this.showAnimation();
    this.refreshPane();
  }

  private showTransition(): void {
    const t = this.transition();
    const kind = t?.kind ?? 'none';
    for (const [k, b] of this.kinds) b.setAttribute('aria-pressed', String(k === kind));
    const dirs = TRANSITIONS.find((x) => x.id === kind)?.dirs ?? false;
    const dirSel = this.$<HTMLSelectElement>('#tr-dir');
    dirSel.disabled = !dirs;
    dirSel.value = t?.dir ?? 'left';
    const dur = t?.dur ?? DEFAULT_TRANSITION_DUR;
    this.showSpeed('#tr-speed', '#tr-dur', dur, kind === 'none');
    const afterOn = this.$<HTMLInputElement>('#tr-after-on'), after = this.$<HTMLInputElement>('#tr-after');
    afterOn.checked = t?.advanceAfter !== undefined;
    if (document.activeElement !== after) after.value = String(t?.advanceAfter ?? 5);
  }

  private showSpeed(selId: string, inputId: string, dur: number, disabled: boolean): void {
    const sel = this.$<HTMLSelectElement>(selId), input = this.$<HTMLInputElement>(inputId);
    const named = SPEEDS.find((s) => Math.abs(s.dur - dur) < 1e-6);
    sel.value = named ? String(named.dur) : 'own';
    sel.disabled = disabled;
    input.disabled = disabled;
    if (document.activeElement !== input) input.value = String(+dur.toFixed(3));
  }

  /** The animations the ribbon's settings change: the one picked in the pane, else those of the selected objects. */
  private current(): number[] {
    const anims = this.anims();
    if (this.picked !== null && this.picked < anims.length) return [this.picked];
    const doc = this.hooks.doc();
    const parts = slideParts(doc);
    const chosen = selectedParts(parts, this.hooks.selection());
    if (!chosen.length) return [];
    return anims.map((a, i) => (chosen.includes(partOf(parts, a.target)!) ? i : -1)).filter((i) => i >= 0);
  }

  private showAnimation(): void {
    const anims = this.anims();
    const cur = this.current();
    const a = cur.length ? anims[cur[0]] : null;
    for (const b of this.effectBtns) b.setAttribute('aria-pressed', String(!!a && cur.length === 1 && a.effect === b.dataset.effect && !!a.exit === (b.dataset.exit === 'true')));
    const from = this.$<HTMLSelectElement>('#an-from');
    from.disabled = !a || !(a.effect === 'wipe' || a.effect === 'fly');
    // Fly Out goes to a side, as PowerPoint's Effect Options say ("To Bottom"); the others come from one
    const to = !!a?.exit && a.effect === 'fly';
    SIDES.forEach((sd, k) => { const o = from.options[k]; if (o) o.text = to ? sd.name.replace('From ', 'To ') : sd.name; });
    from.value = a?.from ?? 'bottom';
    const amount = this.$<HTMLInputElement>('#an-amount'), unit = this.$<HTMLElement>('#an-amount-unit'), amountBox = this.$<HTMLElement>('#an-amount-box');
    const colour = this.$<HTMLInputElement>('#an-colour'), colourBox = this.$<HTMLElement>('#an-colour-box');
    const amt = a?.effect === 'grow' ? { v: Math.round((a.scale ?? EMPH_DEFAULTS.scale) * 100), u: '% size', tip: 'The size it grows or shrinks to: 150 is half as big again, 50 half the size' }
      : a?.effect === 'spin' ? { v: a.turn ?? EMPH_DEFAULTS.turn, u: '°', tip: 'How far it rotates, in degrees (negative rotates counterclockwise)' }
        : a?.effect === 'transparency' ? { v: Math.round((a.opacity ?? EMPH_DEFAULTS.opacity) * 100), u: '% transparent', tip: 'Transparency it ends at: 0 solid, 100 gone' } : null;
    amountBox.style.display = amt ? '' : 'none';
    if (amt) {
      amountBox.title = amt.tip;
      unit.textContent = amt.u;
      if (document.activeElement !== amount) amount.value = String(amt.v);
    }
    colourBox.style.display = a?.effect === 'colour' ? '' : 'none';
    this.$<HTMLElement>('#an-views').style.display = a?.effect === 'turn3d' ? '' : 'none';
    if (a?.effect === 'colour' && document.activeElement !== colour) colour.value = a.color ?? EMPH_DEFAULTS.color;
    const cam = !!a && isCamera(a);
    (from.closest('label') ?? from).style.display = a && (isEmphasis(a.effect) || cam) ? 'none' : '';
    // a keyframe move: how it moves, and its time (worked out from the distance when it follows it)
    this.$<HTMLElement>('#an-move-box').style.display = cam ? '' : 'none';
    this.$<HTMLElement>('#an-bydist-box').style.display = cam ? '' : 'none';
    if (cam) {
      this.$<HTMLSelectElement>('#an-move').value = a.move ?? 'pan';
      this.$<HTMLInputElement>('#an-bydist').checked = !!a.byDistance;
    }
    const start = this.$<HTMLSelectElement>('#an-start');
    start.disabled = !a;
    start.value = a?.start ?? 'click';
    this.showSpeed('#an-speed', '#an-dur', a ? this.timed(cur[0]).dur : 0.5, !a || a.effect === 'appear' || (cam && a.move === 'cut'));
    const delay = this.$<HTMLInputElement>('#an-delay');
    delay.disabled = !a;
    if (document.activeElement !== delay) delay.value = String(a?.delay ?? 0);
    for (const k of ['remove', 'earlier', 'later']) (this.ribbon.querySelector(`[data-an="${k}"]`) as HTMLButtonElement).disabled = !a || (k === 'remove' && cam);
    // motion path, paragraphs, trigger
    const pathSel = this.$<HTMLSelectElement>('#an-path');
    if (document.activeElement !== pathSel) pathSel.value = a?.effect === 'path' ? a.pathKind ?? 'custom' : '';
    // (any motion path among those picked can be turned round, not only when the first one is a path)
    (this.ribbon.querySelector('[data-an="reverse-path"]') as HTMLButtonElement).disabled = !cur.some((i) => anims[i]?.effect === 'path');
    const seq = this.$<HTMLSelectElement>('#an-seq');
    seq.disabled = !a || a.target.kind !== 'caption';
    seq.value = a?.byPara || a?.target.para !== undefined ? 'para' : 'one';
    const trig = this.$<HTMLSelectElement>('#an-trigger');
    const doc = this.hooks.doc();
    const parts = slideParts(doc).filter((p) => p.kind !== 'highlight');
    const names = parts.map((p) => ({ key: targetKey(targetOf(p)), t: targetOf(p), name: partName(doc, p) }));
    const sig = names.map((n) => n.key + n.name).join('|');
    if (trig.dataset.sig !== sig) {
      trig.dataset.sig = sig;
      this.triggerChoices = new Map(names.map((n) => [n.key, n.t]));
      trig.replaceChildren(new Option('On Click Sequence', ''), ...names.map((n) => new Option(`On Click of ${n.name}`, n.key)));
    }
    // a keyframe move plays in the slide's order of clicks
    trig.disabled = !a || cam;
    const tp = a?.trigger ? partOf(parts, a.trigger) : undefined;
    trig.value = tp ? targetKey(targetOf(tp)) : '';
  }

  // ---------------------------------------------------------------- changes

  private setTransition(change: Partial<Transition>): void {
    const deck = this.hooks.deck();
    if (!deck) return;
    const was = this.transition() ?? { kind: 'none' as TransitionKind, dur: DEFAULT_TRANSITION_DUR };
    const next: Transition = { ...was, ...change };
    if (!TRANSITIONS.find((t) => t.id === next.kind)?.dirs) delete next.dir;
    else next.dir ??= 'left';
    if (next.advanceAfter === undefined) delete next.advanceAfter;
    deck.setTransition(next);
    this.refresh();
  }

  private setAnims(anims: Anim[], label: string): void {
    this.hooks.deck()?.setAnims(anims, label);
    this.paneKey = '';
    this.refresh();
    this.hooks.repaint();
  }

  /** Give the selected objects an effect (or change the animation picked in the pane). */
  applyEffect(effect: Effect, exit: boolean): void {
    if (effect === 'path') { this.applyPath('down'); return; }
    if (effect === 'turn3d') { void this.keyViews(); return; }
    const doc = this.hooks.doc();
    const parts = slideParts(doc);
    let anims = this.anims().map((a) => ({ ...a }));
    // the animation picked in the pane, when it belongs to the selection (or nothing is selected), changes
    const chosen = selectedParts(parts, this.hooks.selection());
    // (a keyframe move picked stays a move: it has no object to give an effect)
    const pa = this.picked !== null ? anims[this.picked] : undefined, picked = pa && !isCamera(pa) ? pa : undefined;
    const pickedPart = picked ? partOf(parts, picked.target) : undefined;
    if (picked && (!chosen.length || (pickedPart && chosen.length === 1 && chosen[0] === pickedPart))) {
      const fresh = newAnim(picked.target, effect, exit);
      anims[this.picked!] = {
        ...fresh, start: picked.start, delay: picked.delay, dur: effect === 'appear' ? 0 : picked.dur || fresh.dur, ...(fresh.from ? { from: picked.from ?? fresh.from } : {}),
        // what sets it off and (for text) whether it comes in a paragraph at a time stay as they were
        ...(picked.trigger ? { trigger: picked.trigger } : {}), ...(picked.byPara && picked.target.kind === 'caption' ? { byPara: true, ...(picked.lastFirst ? { lastFirst: true } : {}) } : {}),
      };
      this.setAnims(anims, `${animName(anims[this.picked!])} Animation`);
      return;
    }
    if (!chosen.length) {
      this.hooks.flash('Select a picture, text box, shape or structure on the slide first, then choose an effect.');
      return;
    }
    // several objects at once: the first on a click, the rest with it
    const added = chosen.map((p, k) => ({ ...newAnim(targetOf(p), effect, exit), ...(k ? { start: 'with' as const } : {}) }));
    anims = [...anims, ...added];
    this.picked = anims.length - added.length;
    this.setAnims(anims, `${animName(added[0])} Animation`);
  }

  /**
   * Turn in 3-D: the Key Views window for the selected structure (or the one the picked
   * animation turns). Its views become its Turn in 3-D animations, one per click, in place of
   * those it had.
   */
  async keyViews(): Promise<void> {
    const doc = this.hooks.doc();
    const parts = slideParts(doc);
    const pa = this.picked !== null ? this.anims()[this.picked] : undefined;
    const chosen = selectedParts(parts, this.hooks.selection()).filter((p) => p.kind === 'drawing' && p.sel.atoms.size);
    const part = chosen[0] ?? (pa?.effect === 'turn3d' ? partOf(parts, pa.target) : undefined);
    if (!part || part.kind !== 'drawing' || !part.sel.atoms.size || !this.hooks.keyViews) {
      this.hooks.flash('Select a structure on the slide first: 3-D Rotation rotates structures.');
      return;
    }
    const mine = (a: Anim) => a.effect === 'turn3d' && partOf(parts, a.target) === part;
    const deck = this.hooks.deck(), slide = deck?.current;
    const all = this.anims();
    const had = all.filter(mine);
    const dur = had[0]?.dur ?? 1.5;
    const got = await this.hooks.keyViews(Math.min(...part.sel.atoms), had.map((a) => a.view ?? [1, 0, 0, 0, 1, 0, 0, 0, 1]), dur);
    // (the slide or its animations changed while the window was open: the views were made for others)
    if (!got || this.hooks.deck() !== deck || deck?.current !== slide || this.hooks.doc() !== doc || this.anims().some((a, i) => a !== all[i]) || this.anims().length !== all.length) return;
    const target = had[0]?.target ?? targetOf(part);
    // (which of the views it had each one is: one removed or moved doesn't pass its timing on to another)
    const old = (i: number) => { const k = got.from ? got.from[i] : i; return k === null || k === undefined ? undefined : had[k]; };
    // (each view keeps what starts it and when; one added comes on a click, of the same trigger as the last)
    const lastTrigger = had[had.length - 1]?.trigger;
    const fresh = got.views.map((view, i): Anim => ({
      ...(old(i) ?? { target, effect: 'turn3d', start: 'click', delay: 0, ...(lastTrigger ? { trigger: lastTrigger } : {}) }),
      dur: got.dur === dur ? old(i)?.dur ?? dur : got.dur, view,
    }));
    // each view in the place of the one it was, new ones after the one before them; views put in another order take
    // the places there were, in turn (new ones after the last)
    const from = fresh.map((_, i) => { const k = got.from ? got.from[i] : i; return k !== null && k !== undefined && k < had.length ? k : null; });
    const kept = from.filter((k): k is number => k !== null);
    const inOrder = kept.length > 0 && kept.every((k, i) => !i || k > kept[i - 1]);
    const place = had.map((): Anim[] => []);
    let at = kept[0] ?? 0;
    fresh.forEach((a, i) => { if (inOrder) at = from[i] ?? at; else at = Math.min(i, had.length - 1); place[at]?.push(a); });
    const last = all.lastIndexOf(had[had.length - 1]);
    let n = 0;
    const anims = all.flatMap((a) => (mine(a) ? place[n++] : [a]));
    if (last < 0) pushAll(anims, fresh);
    this.picked = fresh.length ? anims.indexOf(fresh[0]) : null;
    this.setAnims(anims, fresh.length ? '3-D Rotation' : 'Remove 3-D Rotation');
    // (with the real shape made for it, one step: Undo puts the structure back as it was too)
    if (got.since) this.hooks.deck()?.joinSlideSteps(got.since.step, '3-D Rotation');
  }

  /** Reverse Path Direction: each selected motion path turned round on its own (not the first one's copied to all). One undo step. */
  private reversePaths(): void {
    const cur = this.current();
    if (!cur.some((i) => this.anims()[i]?.effect === 'path')) return;
    const anims = this.anims().map((a, i) => (cur.includes(i) && a.effect === 'path' ? { ...a, path: reversePath(a.path ?? 'M 0 0 E') } : a));
    this.setAnims(anims, 'Reverse Path Direction');
  }

  private changePicked(change: Partial<Anim>, label: string): void {
    let cur = this.current();
    if (!cur.length) return;
    let all = this.anims();
    // (By Paragraph and As One Object are of the whole text box: the animations of its single paragraphs become one)
    if ('byPara' in change) {
      const ofBox = new Set(cur.map((i) => all[i]).filter((a) => a.target.para !== undefined).map(paraKey));
      const picked = cur.map((i) => all[i]);
      const whole = wholeOfParas(all.filter((a) => a.target.para !== undefined && ofBox.has(paraKey(a))));
      const seen = new Set<string>();
      all = all.flatMap((a) => {
        const key = paraKey(a);
        if (a.target.para === undefined || !ofBox.has(key)) return [a];
        if (seen.has(key)) return [];
        seen.add(key);
        return [whole[seen.size - 1]];
      });
      cur = all.flatMap((a, i) => (picked.includes(a) || whole.includes(a) ? [i] : []));
      this.picked = this.picked === null ? null : cur[0] ?? null;
    }
    const anims = all.map((a, i) => {
      if (!cur.includes(i)) return a;
      const b: Anim = { ...a, ...change };
      // a keyframe move given its own time no longer takes its time from the distance
      if (isCamera(a) && change.dur !== undefined) delete b.byDistance;
      if (!b.byDistance) delete b.byDistance;
      return b;
    });
    this.setAnims(anims, label);
  }

  /** Take off the animation picked in the pane, else those of the selected objects. */
  removePicked(): void {
    const all = this.current();
    // a keyframe move goes with its keyframe
    const cur = all.filter((i) => !isCamera(this.anims()[i]));
    if (cur.length < all.length) this.hooks.flash('A keyframe transition is tied to its keyframe: delete the keyframe to remove it, or set the transition to Cut.', 6000);
    if (!cur.length) return;
    const anims = this.anims().filter((_, i) => !cur.includes(i));
    this.picked = anims.length ? Math.min(cur[0], anims.length - 1) : null;
    this.setAnims(anims, cur.length > 1 ? 'Remove animations' : 'Remove animation');
  }

  private move(by: number): void {
    const cur = this.current();
    if (cur.length !== 1) return;
    this.moveTo(cur[0], cur[0] + by);
  }

  private moveTo(from: number, to: number): void {
    const anims = this.anims().slice();
    if (to < 0 || to >= anims.length || to === from) return;
    const [a] = anims.splice(from, 1);
    anims.splice(to, 0, a);
    this.picked = to;
    this.setAnims(anims, 'Reorder Animations');
  }

  private pick(i: number): void {
    this.picked = i;
    const a = this.anims()[i];
    if (a && isCamera(a)) this.hooks.keyframe?.(a.target.id);
    const doc = this.hooks.doc();
    const part = a ? partOf(slideParts(doc), a.target) : undefined;
    if (part?.kind === 'highlight') pickHighlight(part.sel);
    if (part) this.hooks.select(part.sel);
    this.paneKey = '';
    this.refresh();
  }

  /** Forget the pane's pick when something else is selected on the slide. */
  selectionChanged(): void {
    dropHighlightPick(this.hooks.selection());
    if (this.painter && this.paint()) return;
    if (this.picked === null) { this.refresh(); return; }
    const a = this.anims()[this.picked];
    const sel = this.hooks.selection();
    const doc = this.hooks.doc();
    const part = a ? partOf(slideParts(doc), a.target) : undefined;
    const empty = !sel.atoms.size && !sel.captions.size && !sel.arrows.size && !sel.shapes.size;
    // (a keyframe move picked has no object: it stays picked until something is selected)
    if (a && isCamera(a) ? !empty : !part || (!empty && !selectedParts([part], sel).length)) { this.picked = null; this.paneKey = ''; }
    this.refresh();
  }

  // ---------------------------------------------------------------- the pane

  private refreshPane(): void {
    if (this.section.hidden) return;
    const anims = this.anims();
    const doc = this.hooks.doc();
    const cur = this.current();
    const key = `${this.slideIndex()}|${doc.version}|${JSON.stringify(anims)}|${cur.join(',')}`;
    if (key === this.paneKey) return;
    this.paneKey = key;
    this.refreshHighlights();
    if (!anims.length) {
      const p = document.createElement('p');
      p.className = 'muted';
      p.textContent = 'No animations on this slide. Select something on the slide, then choose an effect in the Animations tab.';
      this.list.replaceChildren(p);
      return;
    }
    const parts = slideParts(doc);
    const clickOf = clickNumbers(doc, anims, parts);
    this.list.replaceChildren(...anims.map((a, i) => {
      const part = partOf(parts, a.target);
      const row = document.createElement('div');
      row.className = 'an-row';
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(cur.includes(i)));
      row.classList.toggle('picked', cur.includes(i));
      const cam = isCamera(a);
      row.classList.toggle('gone', !part && !cam);
      row.classList.toggle('camera', cam);
      row.draggable = true;
      const num = document.createElement('span');
      num.className = 'an-num';
      const clicks = clickOf.get(i) ?? [];
      num.textContent = a.trigger ? '⚡' : a.start === 'click' && clicks.length ? String(clicks[0]) : '';
      if (clicks.length > 1) num.title = `Clicks ${clicks.join(', ')}, a paragraph each`;
      if (a.trigger) num.title = `Trigger: plays when ${partName(doc, partOf(parts, a.trigger))} is clicked in the show`;
      const when = document.createElement('span');
      when.className = 'an-when';
      when.innerHTML = a.start === 'click' ? ICONS.click : a.start === 'after' ? ICONS.after : '';
      when.title = a.start === 'click' ? 'On Click' : a.start === 'after' ? 'After Previous' : 'With Previous';
      const icon = document.createElement('span');
      icon.className = 'an-icon';
      icon.style.color = effectColour(a);
      icon.innerHTML = EFFECT_ICONS[a.effect].replace(/width="22" height="22"/, 'width="16" height="16"');
      const name = document.createElement('span');
      name.className = 'an-name';
      name.textContent = cam ? this.moveName(a) : partName(doc, part, a.target.para) + (a.byPara ? (a.lastFirst ? ' (by paragraph, reverse order)' : ' (by paragraph)') : '');
      name.title = cam ? `${animName(a)} ${this.moveName(a).replace(/^(Back to keyframe|Keyframe) /, '').replace(/ \(.*/, '')}, ${this.timed(i).dur} s${a.byDistance ? ' (by distance)' : ''}${a.delay ? `, after a ${a.delay} s delay` : ''}. It is tied to its keyframe` : `${animName(a)}${a.trigger ? `, when ${partName(doc, partOf(parts, a.trigger))} is clicked` : ''}${a.effect !== 'appear' ? `, ${a.dur} s` : ''}${a.delay ? `, after a ${a.delay} s delay` : ''}${part ? '' : '. Its object has been deleted: this animation is omitted when saving'}`;
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'an-del';
      del.textContent = '×';
      del.title = 'Remove this animation';
      del.setAttribute('aria-label', 'Remove this animation');
      // a keyframe move goes when its keyframe does
      del.hidden = cam;
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        this.picked = i;
        this.removePicked();
      });
      row.append(num, when, icon, name, del);
      row.addEventListener('click', () => this.pick(i));
      row.addEventListener('dragstart', (e) => { e.dataTransfer?.setData('text/x-anim', String(i)); row.classList.add('dragging'); });
      row.addEventListener('dragend', () => row.classList.remove('dragging'));
      row.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('text/x-anim')) { e.preventDefault(); row.classList.add('drop'); } });
      row.addEventListener('dragleave', () => row.classList.remove('drop'));
      row.addEventListener('drop', (e) => {
        e.preventDefault();
        row.classList.remove('drop');
        const from = Number(e.dataTransfer?.getData('text/x-anim'));
        if (Number.isFinite(from)) this.moveTo(from, i);
      });
      return row;
    }));
  }

  // ---------------------------------------------------------------- numbers beside animated objects

  /** Small numbered tags at the top left of each animated object (on screen only), as PowerPoint shows them. */
  drawMarkers(ctx: CanvasRenderingContext2D, scale: number): void {
    if (!this.showsMarkers) return;
    const anims = this.anims();
    if (!anims.length) return;
    const doc = this.hooks.doc();
    const parts = slideParts(doc);
    // (an animation of one paragraph is marked at that paragraph, as it plays there; a turned text box plays whole)
    const paras = splitParas(parts, anims.filter((a) => captionParas(doc, a.target.id)), (id) => captionParas(doc, id)?.length ?? 1);
    const partFor = (t: AnimTarget) => (t.para === undefined ? undefined : partOf(paras, t)) ?? partOf(parts, t);
    const clicks = clickNumbers(doc, anims, parts);
    const labels = new Map<Part, string[]>();
    for (const [i, numbers] of clicks) {
      const p = partFor(anims[i].target);
      if (!p) continue;
      const l = labels.get(p) ?? [];
      for (const n of numbers) if (!l.includes(String(n))) l.push(String(n));
      labels.set(p, l);
    }
    for (const a of anims) {
      const p = a.trigger ? partFor(a.target) : undefined;
      if (!p) continue;
      const l = labels.get(p) ?? [];
      if (!l.includes('⚡')) l.push('⚡');
      labels.set(p, l);
    }
    const k = 1 / scale;
    // motion paths, from the middle of what moves: dotted, green where they start and red where they end
    const size = this.hooks.deck()?.size ?? { w: 960, h: 540 };
    const held = new Map<Part, { x: number; y: number }>();
    const pickedNow = this.current();
    // (text measured as it is laid out, as the show measures it: a text box's path starts from its
    // middle, not from its corner; each part's box worked out once and kept until the slide changes,
    // as this runs on every repaint)
    const box = (p: Part) => markerBox(doc, p);
    ctx.save();
    for (const [ai, a] of anims.entries()) {
      if (a.effect !== 'path') continue;
      const p = partFor(a.target);
      const b = p && box(p);
      if (!p || !b) continue;
      const o = held.get(p) ?? { x: 0, y: 0 };
      const cx = (b.x1 + b.x2) / 2 + o.x, cy = (b.y1 + b.y2) / 2 + o.y;
      const pts = pathPoints(a.path ?? 'M 0 0 E').map((q) => ({ x: cx + q.x * size.w, y: cy + q.y * size.h }));
      const end = pts[pts.length - 1];
      held.set(p, { x: end.x - (b.x1 + b.x2) / 2, y: end.y - (b.y1 + b.y2) / 2 });
      const picked = pickedNow.includes(ai);
      ctx.lineWidth = (picked ? 2 : 1.2) * k;
      ctx.strokeStyle = picked ? '#2f6fdf' : '#5b6b84';
      ctx.setLineDash([4 * k, 3 * k]);
      ctx.beginPath();
      pts.forEach((q, j) => (j ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      ctx.stroke();
      ctx.setLineDash([]);
      for (const [q, col] of [[pts[0], ENTRANCE], [end, EXIT]] as const) {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(q.x, q.y, 3.5 * k, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
    ctx.save();
    ctx.font = `${11 * k}px system-ui, sans-serif`;
    // (beside all the object paints: its glow, shadow and reflection too)
    const tags = [...labels].flatMap(([p, l]) => { const b = paintedMarkerBox(doc, p); return b ? [{ p, l, b }] : []; });
    // (by text box, those that can be one of such a pair: every tag isn't looked at again for each)
    const ofText = new Map<number, number[]>();
    tags.forEach(({ p }, j) => {
      if (!(p.para === 0 || (p.para === undefined && p.sel.captions.size === 1))) return;
      for (const id of p.sel.captions) { const l = ofText.get(id); if (l) l.push(j); else ofText.set(id, [j]); }
    });
    for (let i = 0; i < tags.length; i++) {
      const { p, b } = tags[i];
      // (a text box and its first paragraph, each with animations of its own, have one corner: one tag there says both)
      const near = (o: Rect) => Math.abs(o.x1 - b.x1) * scale < 8 && Math.abs(o.y1 - b.y1) * scale < 8;
      const pair = (whole: Part, para: Part) => whole.para === undefined && para.para === 0 && whole.sel.captions.size === 1 && [...para.sel.captions].every((id) => whole.sel.captions.has(id));
      const twin = [...p.sel.captions].flatMap((id) => ofText.get(id) ?? []).find((j) => j > i && (pair(tags[j].p, p) || pair(p, tags[j].p)) && near(tags[j].b)) ?? -1;
      if (twin >= 0) { const o = tags[twin]; tags[twin] = { ...o, l: [...new Set([...tags[i].l, ...o.l])], b: { ...o.b, x1: Math.min(b.x1, o.b.x1), y1: Math.min(b.y1, o.b.y1) } }; continue; }
      const text = markerText(tags[i].l);
      const w = ctx.measureText(text).width + 8 * k, h = 15 * k;
      const x = b.x1 - w - 3 * k, y = b.y1;
      ctx.fillStyle = '#ffffffee';
      ctx.strokeStyle = '#7a7f87';
      ctx.lineWidth = k;
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#30343a';
      ctx.fillText(text, x + 4 * k, y + 11 * k);
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- preview

  /** Play the slide in a small window: its transition (from the slide before) and then its animations, click by click. */
  preview(withTransition = true): void {
    const deck = this.hooks.deck();
    if (!deck?.current) return;
    this.hooks.finishTyping();
    const i = deck.index;
    const d = document.createElement('dialog');
    d.className = 'ask an-preview';
    const h = document.createElement('h2');
    h.textContent = `Preview: slide ${i + firstSlideNumber(deck.settings)}`;
    const canvas = document.createElement('canvas');
    const note = document.createElement('p');
    note.className = 'muted small';
    note.textContent = 'Each click plays as it would in the slide show, one after another.';
    const buttons = document.createElement('p');
    buttons.className = 'ask-buttons';
    const again = document.createElement('button');
    again.type = 'button';
    again.textContent = 'Play Again';
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = 'Close';
    close.className = 'primary';
    buttons.append(again, close);
    foldIntoInfo(note, h);
    d.append(h, canvas, note, buttons);
    document.body.append(d);
    const w = Math.min(720, window.innerWidth - 80), ht = w * deck.size.h / deck.size.w;
    const player = new Player(canvas, deck, '#30343a');
    // the slide's After time would go on to the next slides: the preview plays this one only
    player.useTimings = false;
    let wait = 0;
    const clickOn = () => {
      clearTimeout(wait);
      if (player.busy || player.done >= player.stepCount) return;
      wait = window.setTimeout(() => player.next(), 700);
    };
    player.onChange = clickOn;
    player.onIdle = clickOn;
    player.onPastEnd = () => {};
    player.resize(w, ht, window.devicePixelRatio || 1);
    const play = () => {
      clearTimeout(wait);
      if (withTransition && i > 0) player.show(i - 1, { atEnd: true });
      player.show(i, { transition: withTransition });
    };
    const pictures = onImageReady(() => { if (!player.busy) player.refresh(); }), labels = onStereoWorkedOut(() => player.labelsCame());
    const unwatch = () => { pictures(); labels(); };
    again.addEventListener('click', play);
    close.addEventListener('click', () => d.close());
    d.addEventListener('close', () => { clearTimeout(wait); player.stop(); unwatch(); d.remove(); });
    d.showModal();
    play();
  }
}
