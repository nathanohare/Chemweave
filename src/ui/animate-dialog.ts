// Chemistry > Animate > Animate Reaction: the reaction animation window. A preview of the clip with play,
// pause and a scrubber; the timing; each step's pairing, with an editor to pair atoms by hand;
// and saving the clip as an animated GIF or a folder of PNG frames (in a zip).
//
// The animation itself is a port of cdxmorph by Ryan Shenvi (MIT, used with permission); see
// src/morph.

import type { Doc, MorphStep } from '../model';
import type { Rect, Vec } from '../geom';
import { planOf, buildSteps, keepsMorph, savedMorph, turnedAtoms, setTurnMorph, stepSummary, Clip, DEFAULT_TIMING, gifDelayMs, type Plan, type Step, type Timing } from '../morph/clip';
import { frame, framesSavedText, type FrameOptions } from '../morph/frame';
import { paintFrame, framesBox } from '../morph/paint';
import type { MScene } from '../morph/scene';
import { atomNumbers, readMapping, writeMapping, MappingFileError } from '../morph/numbers';
import { resolve, standsBeside, usedAtoms, MappingError, type Mapping } from '../morph/mapping';
import { TurnError } from '../morph/rotate';
import { configOf, flatFit, keptText, MOST_ZIPPED, solidTurn, tooBig } from '../morph/clip';
import { encodeGif } from '../morph/gif';
import { SchemeClip, DEFAULT_CHANGE_COLORS, newReagents } from '../morph/scheme-clip';
import { Renderer } from '../render/renderer';
import { cssFamily } from '../text/layout';
import { addInfo, infoIcon, withInfo } from './info-tip';
import { encodeMp4, mp4Codec } from '../morph/mp4';
import { openFileDialog, writeFile, showError, withExtension, type FileType, type FileRef } from '../io/files';
import { saveCopy } from '../io/save-copy';
import { zipSync } from 'fflate';
import { WHY } from '../editor/can-run';

/**
 * Keep step i's pairing in the drawing, as one Undo step (joining an edit already open): on its
 * arrow, or for a step across an equivalency sign on the structure after the sign.
 */
export function keepMorph(hooks: AnimateHooks, plan: Plan, i: number, m: MorphStep | undefined): void {
  const arrow = plan.arrows[i];
  if (arrow !== null) { hooks.setMorph(arrow, m); return; }
  if (!keepsMorph(plan, i)) return;
  const doc = hooks.doc();
  // (an atom of a structure beside the redrawn one is itself in both groups: its pair with itself is not one to keep)
  const pairs = m?.pairs?.filter(([a, b]) => a !== b);
  const kept = m && pairs ? { ...m, pairs } : m;
  // (the structure before the sign holds the pairing of another turn step that ends on it, the one before or a turn back to it later: not taken off)
  const start = new Set(plan.groups[i]);
  const holdsOther = plan.arrows.some((a, j) => j !== i && a === null && keepsMorph(plan, j) && turnedAtoms(plan, j).some((id) => start.has(id)));
  doc.edit('Animation Pairing', () => setTurnMorph(doc, turnedAtoms(plan, i), kept, holdsOther ? [] : plan.groups[i].filter((id) => !plan.groups[i + 1].includes(id)), plan.groups[i]));
}

/** Puts the pairings of the turn steps as the drawing has them now in `morphs`: one can follow from another (a turn back over its sign). */
export function readTurns(doc: Doc, plan: Plan, morphs: (MorphStep | undefined)[]): void {
  plan.arrows.forEach((a, i) => { if (a === null && keepsMorph(plan, i)) morphs[i] = savedMorph(doc, plan, i); });
}

/**
 * Frames asked for one at a time, letting the window draw now and then: after every few frames,
 * however many times over they are asked for (the GIF writer asks twice, from the first again).
 */
export function paced<T>(at: (i: number) => T, wait: () => Promise<unknown>, every = 8): (i: number) => Promise<T> {
  let asked = 0;
  return async (i) => {
    if (++asked % every === 0) await wait();
    return at(i);
  };
}

export interface AnimateHooks {
  doc(): Doc;
  renderer(): Renderer;
  /** Atoms selected in the drawing (the animation keeps to their structures when there are any). */
  selectedAtoms(): Set<number>;
  /** Save a step's pairing on its arrow, as one Undo step. */
  setMorph(arrow: number, m: MorphStep | undefined): void;
  /** Name of the drawing, for suggested file names. */
  name(): string;
  flash(msg: string): void;
  /** The drawing is a slide, so the clip can go on it. */
  onSlide(): boolean;
  /** The slide being edited (null off a presentation): one slide, or one presentation's, is told from another by it. */
  slide(): object | null;
  /** Put a video (MP4, with its first frame as a PNG) or, failing that, an animated GIF on the slide. */
  putOnSlide(clip: { mp4?: Uint8Array; still: Uint8Array; gif?: Uint8Array; w: number; h: number }): void;
}

const GIF: FileType = { description: 'Animated GIF', extension: 'gif', mime: 'image/gif' };
const MP4: FileType = { description: 'MP4 video', extension: 'mp4', mime: 'video/mp4' };
const ZIP: FileType = { description: 'PNG frames (zip)', extension: 'zip', mime: 'application/zip' };
const MAPPING: FileType = { description: 'cdxmorph pairing', extension: 'json', mime: 'application/json' };
const TIMING_KEY = 'ci-animate-timing';

/** Morph Structures moves each structure into the next; Whole Scheme keeps the scheme on screen and shows the bond changes. */
export type AnimationStyle = 'morph' | 'scheme';
type Settings = Timing & { width: number; style: AnimationStyle; breakColor: string; formColor: string; /** A GIF plays over and over; off, once. */ loopGif: boolean };

function savedTiming(): Settings {
  const base: Settings = { ...DEFAULT_TIMING, width: 720, style: 'morph', breakColor: DEFAULT_CHANGE_COLORS.breaking, formColor: DEFAULT_CHANGE_COLORS.forming, loopGif: true };
  try {
    const v = JSON.parse(localStorage.getItem(TIMING_KEY) ?? '{}');
    const out = { ...base, ...v };
    if (out.style !== 'scheme') out.style = 'morph';
    if (typeof out.loopGif !== 'boolean') out.loopGif = true;
    for (const k of ['breakColor', 'formColor'] as const) if (!/^#[0-9a-f]{6}$/i.test(String(out[k]))) out[k] = base[k];
    return out;
  } catch { return base; }
}

const STYLE_TIP = 'Morph Structures moves each structure into the next. Whole Scheme keeps every structure, arrow and condition on screen, and animates only the bonds that break (red) and form (green), step by step.';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const button = (text: string, title?: string): HTMLButtonElement => {
  const b = el('button', undefined, text);
  b.type = 'button';
  if (title) b.title = title;
  return b;
};
const tick = () => new Promise((r) => setTimeout(r, 0));

/**
 * "This rotation could not be measured in 3-D", "with these pairs" only when there are pairs typed, with why (`reason`, a
 * TurnError's message) and what happens instead (`then`). A reason that is a sentence of its own ("… Pair them by hand.")
 * follows as its own sentence, not in brackets.
 */
export function unmeasured(reason: string, byPairs: boolean, then = ''): string {
  const head = `This rotation could not be measured in 3-D${byPairs ? ' with these pairs' : ''}`;
  return /^[A-Z].*\.$/.test(reason) ? `${head}${then}. ${reason}` : `${head} (${reason})${then}.`;
}

/** " π bonds lost: 1=2. Gained: 4=5." for bonds that only change order (their σ bond stays); empty when none. */
function piText(sm: { piLost: [string, string][]; piGained: [string, string][] }, n: (k: string) => string): string {
  const list = (l: [string, string][]) => l.map(([a, b]) => `${n(a)}=${n(b)}`).join(', ');
  if (!sm.piLost.length && !sm.piGained.length) return '';
  return ` π bonds lost: ${sm.piLost.length ? list(sm.piLost) : 'none'}. Gained: ${sm.piGained.length ? list(sm.piGained) : 'none'}.`;
}

/** A clip on a slide shows its first frame until it plays: with no picture of it, it can't go there. */
function noFrame(): never {
  throw new Error('no picture of its first frame could be made. Try a smaller width.');
}

export class AnimateDialog {
  private d: HTMLDialogElement | null = null;
  private plan: Plan = { groups: [], arrows: [], kinds: [], poses: [] };
  /** Each step's settings, as saved on its arrow or changed here. */
  private morphs: (MorphStep | undefined)[] = [];
  private steps: Step[] = [];
  private clip: Clip | SchemeClip | null = null;
  /** Draws the scheme for Whole Scheme (its own, so the drawing's caches are left alone). */
  private schemeRenderer: Renderer | null = null;
  private timing = savedTiming();
  private frameNo = 0;
  private playing = false;
  private raf = 0;
  private started = 0;
  private startFrame = 0;
  private nums = new Map<number, string>();

  // pieces of the window
  private canvas!: HTMLCanvasElement;
  private scrub!: HTMLInputElement;
  private playBtn!: HTMLButtonElement;
  private counter!: HTMLSpanElement;
  private stepsList!: HTMLDivElement;
  private status!: HTMLParagraphElement;
  private previewPane!: HTMLDivElement;
  private pairPane!: HTMLDivElement;
  private side!: HTMLDivElement;
  /** The buttons that make a file or a clip: off while one of them is at work. */
  private makers: HTMLButtonElement[] = [];

  constructor(private hooks: AnimateHooks) {}

  /** Open on the whole scheme (or the selected structures), or on one arrow's step. */
  open(opts: { arrow?: number } = {}): void {
    const doc = this.hooks.doc();
    const sel = this.hooks.selectedAtoms();
    this.plan = planOf(doc, { arrow: opts.arrow, atoms: opts.arrow === undefined && sel.size ? sel : undefined });
    if (this.plan.groups.length < 2) {
      this.hooks.flash(opts.arrow !== undefined
        ? 'This arrow needs a structure on each side to animate.'
        : WHY.animate);
      return;
    }
    this.morphs = this.plan.arrows.map((_, i) => savedMorph(doc, this.plan, i));
    this.nums = atomNumbers(doc);
    this.build();
    this.d!.showModal();
    this.rebuild();
  }

  // ---------------------------------------------------------------- the window

  private build(): void {
    this.close();
    const d = el('dialog', 'ask animate-dialog');
    d.setAttribute('aria-label', 'Animate Reaction');
    const h = el('h2', undefined, 'Animate Reaction');
    const credit = el('p', 'muted animate-credit', 'Based on cdxmorph by Ryan Shenvi (Shenvi Lab), used with permission.');

    // preview
    this.previewPane = el('div', 'animate-preview');
    this.canvas = el('canvas', 'animate-canvas');
    this.canvas.setAttribute('aria-label', 'Animation preview');
    const bar = el('div', 'animate-bar');
    this.playBtn = button('Play');
    this.playBtn.addEventListener('click', () => (this.playing ? this.pause() : this.play()));
    this.scrub = el('input');
    this.scrub.type = 'range';
    this.scrub.min = '0';
    this.scrub.setAttribute('aria-label', 'Frame');
    this.scrub.addEventListener('input', () => { this.pause(); this.show(Number(this.scrub.value)); });
    this.counter = el('span', 'animate-counter');
    bar.append(this.playBtn, this.scrub, this.counter);
    this.previewPane.append(this.canvas, bar);

    // pairing editor (in place of the preview while open)
    this.pairPane = el('div', 'animate-pairing');
    this.pairPane.hidden = true;

    // settings
    const side = (this.side = el('div', 'animate-side'));
    const look = el('fieldset', 'animate-timing animate-style');
    const lookLegend = el('legend', undefined, 'Animation ');
    lookLegend.append(infoIcon(STYLE_TIP));
    look.append(lookLegend);
    const style = el('select');
    style.id = 'animate-style';
    for (const [v, t] of [['morph', 'Morph Structures'], ['scheme', 'Whole Scheme']] as const) {
      const o = el('option', undefined, t);
      o.value = v;
      style.append(o);
    }
    style.value = this.timing.style;
    const styleRow = el('label', 'ask-row');
    styleRow.append(el('span', undefined, 'Style'), style);
    // Whole Scheme's colours for bonds breaking and forming, on one row
    const colorRow = el('div', 'ask-row animate-colors');
    const swatch = (id: string, label: string, key: 'breakColor' | 'formColor') => {
      const lab = el('label', 'animate-swatch');
      const input = el('input');
      input.type = 'color';
      input.id = id;
      input.value = this.timing[key];
      input.addEventListener('input', () => { this.timing[key] = input.value; this.remember(); this.remake(); });
      lab.append(input, el('span', undefined, label));
      return lab;
    };
    const swatches = el('span', 'animate-swatches');
    swatches.append(swatch('animate-break-color', 'Breaking', 'breakColor'), swatch('animate-form-color', 'Forming', 'formColor'));
    colorRow.append(el('span', undefined, 'Colors'), swatches);
    colorRow.hidden = this.timing.style !== 'scheme';
    style.addEventListener('change', () => {
      this.timing.style = style.value as AnimationStyle;
      colorRow.hidden = this.timing.style !== 'scheme';
      this.remember();
      this.remake();
    });
    look.append(styleRow, colorRow);
    const timing = el('fieldset', 'animate-timing');
    timing.append(el('legend', undefined, 'Timing'));
    const num = (label: string, key: 'duration' | 'fps' | 'hold' | 'pause' | 'width', step: number, min: number, max: number, title: string) => {
      const row = el('label', 'ask-row');
      const input = el('input');
      input.type = 'number';
      input.step = String(step);
      input.min = String(min);
      input.max = String(max);
      input.value = String(this.timing[key]);
      input.title = title;
      input.addEventListener('change', () => {
        const v = Number(input.value);
        if (!Number.isFinite(v)) return;
        (this.timing[key] as number) = Math.max(min, Math.min(max, v));
        input.value = String(this.timing[key]);
        this.remember();
        if (key !== 'width') this.remake();
      });
      row.append(el('span', undefined, label), input);
      return row;
    };
    const ease = el('select');
    for (const [v, t] of [['smoothstep', 'Smooth (ease in and out)'], ['linear', 'Steady']] as const) {
      const o = el('option', undefined, t);
      o.value = v;
      ease.append(o);
    }
    ease.value = this.timing.ease;
    ease.addEventListener('change', () => { this.timing.ease = ease.value as Timing['ease']; this.remember(); this.remake(); });
    const easeRow = el('label', 'ask-row');
    easeRow.append(el('span', undefined, 'Movement'), ease);
    const bounce = el('input');
    bounce.type = 'checkbox';
    bounce.checked = this.timing.bounce;
    bounce.addEventListener('change', () => { this.timing.bounce = bounce.checked; this.remember(); this.remake(); });
    const bounceRow = el('label', 'ask-row ask-check');
    bounceRow.append(bounce, el('span', undefined, 'Play back to the start (a seamless loop)'));
    const loopGif = el('input');
    loopGif.type = 'checkbox';
    loopGif.checked = this.timing.loopGif;
    loopGif.addEventListener('change', () => { this.timing.loopGif = loopGif.checked; this.remember(); });
    const loopRow = el('label', 'ask-row ask-check');
    loopRow.append(loopGif, withInfo(el('span', undefined, 'Loop GIF'), 'For Save GIF. Off: the GIF plays once and stops on its last frame. A clip put on a slide always loops.'));
    timing.append(
      num('Moving (s)', 'duration', 0.1, 0.2, 60, 'Seconds of movement, shared between the steps'),
      num('Frames per second', 'fps', 1, 5, 60, 'GIFs store whole hundredths of a second, so 24 plays at 25'),
      num('Hold at ends (s)', 'hold', 0.1, 0, 10, 'Seconds held still on the first and last structures'),
      num('Pause between (s)', 'pause', 0.1, 0, 10, 'Seconds held on each structure in between'),
      easeRow, bounceRow, loopRow,
      num('Width (pixels)', 'width', 10, 100, 4000, 'Width of the saved GIF, MP4 or PNG frames, and of the clip put on a slide'),
    );

    const stepsBox = el('fieldset', 'animate-steps');
    stepsBox.append(el('legend', undefined, 'Steps'));
    this.stepsList = el('div');
    stepsBox.append(this.stepsList);
    side.append(look, timing, stepsBox);

    this.status = el('p', 'animate-status');
    this.status.setAttribute('role', 'status');

    const body = el('div', 'animate-body');
    body.append(this.previewPane, this.pairPane, side);

    const actions = el('div', 'ask-buttons animate-actions');
    const imp = button('Import Pairing…', 'Read a cdxmorph .mapping.json (atoms by ChemDraw atom number)');
    imp.addEventListener('click', () => void this.importMapping());
    const exp = button('Export Pairing…', 'Save the pairing as a cdxmorph .mapping.json');
    exp.addEventListener('click', () => void this.exportMapping());
    const png = button('Save PNG Frames…', 'Every frame as a PNG picture, in one zip');
    png.addEventListener('click', () => void this.making(() => this.savePngs()));
    const mp4 = button('Save MP4…', 'A video, for PowerPoint, Keynote, Word or the web');
    mp4.addEventListener('click', () => void this.making(() => this.saveMp4()));
    const gif = button('Save GIF…');
    gif.addEventListener('click', () => void this.making(() => this.saveGif()));
    const slide = button('Insert on Slide', 'Add the clip to this slide as a video that plays in the slide show (and in PowerPoint)');
    slide.addEventListener('click', () => void this.making(() => this.putOnSlide()));
    slide.hidden = !this.hooks.onSlide();
    (this.hooks.onSlide() ? slide : gif).classList.add('primary');
    this.makers = [png, mp4, gif, slide];
    const close = button('Close');
    close.addEventListener('click', () => this.close());
    actions.append(imp, exp, el('span', 'spacer'), png, mp4, gif, slide, close);

    d.append(h, credit, body, this.status, actions);
    d.addEventListener('close', () => this.teardown());
    d.addEventListener('keydown', (e) => {
      if (e.key === ' ' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        if (this.playing) this.pause(); else this.play();
      }
    });
    document.body.append(d);
    this.d = d;
  }

  private remember(): void {
    try { localStorage.setItem(TIMING_KEY, JSON.stringify(this.timing)); } catch { /* not kept: fine */ }
  }

  close(): void {
    if (this.d?.open) this.d.close();
    else this.teardown();
  }

  private teardown(): void {
    this.pause();
    this.d?.remove();
    this.d = null;
  }

  // ---------------------------------------------------------------- building the clip

  /** Pair the structures again (a pairing changed). */
  private rebuild(): void {
    this.steps = buildSteps(this.hooks.doc(), this.plan, this.hooks.renderer(), this.morphs);
    this.remake();
    this.listSteps();
  }

  /** Make the clip again (the timing changed). */
  private remake(): void {
    this.clip = this.makeClip();
    this.scrub.max = String(Math.max(0, this.clip.length - 1));
    this.frameNo = Math.min(this.frameNo, this.clip.length - 1);
    this.sizeCanvas();
    this.show(this.frameNo);
  }

  /** The clip in the chosen style (`gif`: frames counted at the rate a GIF really plays at). */
  private makeClip(gif = false): Clip | SchemeClip {
    if (this.timing.style !== 'scheme') return new Clip(this.steps, this.timing, gif);
    this.schemeRenderer ??= (() => {
      const r = new Renderer(el('canvas'), el('canvas'));
      r.showWarnings = false;
      return r;
    })();
    return new SchemeClip(this.hooks.doc(), this.plan, this.steps, this.timing, this.schemeRenderer, gif, { breaking: this.timing.breakColor, forming: this.timing.formColor });
  }

  private sizeCanvas(): void {
    if (!this.clip) return;
    const box = this.clip.box;
    const cssW = Math.max(240, this.previewPane.clientWidth || 560);
    const k = cssW / Math.max(1, box.x2 - box.x1);
    const cssH = Math.min(440, Math.max(140, (box.y2 - box.y1) * k));
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
  }

  private show(i: number): void {
    const clip = this.clip;
    if (!clip) return;
    this.frameNo = i;
    this.scrub.value = String(i);
    this.counter.textContent = `${i + 1} / ${clip.length} · ${clip.seconds.toFixed(1)} s`;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    const box = clip.box;
    const scale = Math.min(this.canvas.width / (box.x2 - box.x1), this.canvas.height / (box.y2 - box.y1));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const ox = (this.canvas.width - (box.x2 - box.x1) * scale) / 2, oy = (this.canvas.height - (box.y2 - box.y1) * scale) / 2;
    ctx.setTransform(scale, 0, 0, scale, ox - box.x1 * scale, oy - box.y1 * scale);
    const [step, t] = clip.frames[i] ?? [0, 0];
    clip.paintAt(ctx, step, t);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  private play(): void {
    if (!this.clip || this.playing) return;
    this.playing = true;
    this.playBtn.textContent = 'Pause';
    this.started = performance.now();
    this.startFrame = this.frameNo >= this.clip.length - 1 ? 0 : this.frameNo;
    const step = (now: number) => {
      if (!this.playing || !this.clip) return;
      const i = (this.startFrame + Math.floor(((now - this.started) / 1000) * this.clip.rate)) % this.clip.length;
      if (i !== this.frameNo) this.show(i);
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }

  private pause(): void {
    this.playing = false;
    cancelAnimationFrame(this.raf);
    if (this.playBtn) this.playBtn.textContent = 'Play';
  }

  // ---------------------------------------------------------------- steps

  private listSteps(): void {
    this.stepsList.replaceChildren();
    const n = (k: string) => this.nums.get(Number(k)) ?? k;
    const bondText = (l: [string, string][]) => (l.length ? l.map(([a, b]) => `${n(a)}–${n(b)}`).join(', ') : 'none');
    const came = newReagents(this.hooks.doc(), this.plan, this.steps);
    this.steps.forEach((s, i) => {
      const sm = stepSummary(s, came[i]);
      const row = el('div', 'animate-step');
      const head = el('div', 'animate-step-head');
      const title = el('strong', undefined, (this.steps.length > 1 ? `Step ${i + 1}` : 'The step') + (s.kind === 'turn' ? ' (rotation)' : s.kind === 'next' ? ' (next reaction)' : ''));
      if (s.kind === 'next') {
        // the move to a reaction drawn on its own: nothing to pair
        head.append(title);
        row.append(head, el('div', 'animate-step-facts', s.map.nmap.size ? 'The next reaction: what it doesn\'t use fades out and its new reagent fades in.'
          : 'A separate reaction: the last structure fades out and this reaction\'s starting material fades in.'));
        this.stepsList.append(row);
        return;
      }
      const how = el('span', 'muted', this.morphs[i]?.pairs?.length ? (this.morphs[i]!.exact ? ' · your pairs only' : ' · your pairs + automatic') : ' · automatic');
      const edit = button('Edit Pairing…', 'Choose which atom becomes which; see the bonds that break and form');
      edit.addEventListener('click', () => this.editPairing(i));
      head.append(title, how, edit);
      const facts = el('div', 'animate-step-facts');
      facts.textContent = `${sm.paired} of ${sm.startAtoms} atoms paired. Breaking: ${bondText(sm.breaking)}. Forming: ${bondText(sm.forming)}.${piText(sm, n)}`;
      if (s.kind === 'turn') {
        const t = s.turn;
        facts.textContent = (t
          ? `Rotates ${t.degrees.toFixed(1)}° in 3-D, measured from ${t.mode === 'guided' ? 'the 3-D structures drawn above' : 'the structures\' own 3-D coordinates'} (${t.measured}).`
          : 'The same molecule redrawn. With no 3-D structure above each drawing, the atoms move across the page.')
          + ` ${sm.paired} of ${sm.startAtoms} atoms paired.`;
        if (t?.reflected) row.append(el('div', 'animate-error', 'The two 3-D structures are mirror images, so no rotation maps one to the other; this rotation is the closest match.'));
      }
      row.append(head, facts);
      if (s.error) row.append(el('div', 'animate-error', s.flat && !s.turn ? unmeasured(s.error, false, ', so the atoms move across the page instead') : s.kept ? keptText(s) : `The saved pairing no longer fits (${s.error}), so this step is paired automatically.`));
      if (s.large) row.append(el('div', 'animate-error', 'These structures have too many atoms to be paired automatically. Pair one atom in Edit Pairing, and the atoms bonded to it are paired outward from there; the others fade.'));
      this.stepsList.append(row);
    });
  }

  // ---------------------------------------------------------------- the pairing editor

  private editPairing(i: number): void {
    this.pause();
    const base = this.steps[i];
    const A = base.A;
    // (a turn measured in 3-D is measured again for each new pairing: the product is laid over the
    // start, and the guide that carries the atoms is made, from the pairs as they now stand)
    let B = base.B, opt = base.opt;
    const m: MorphStep = structuredClone(this.morphs[i] ?? {});
    let pending: string | null = null;
    let hover: { side: 'A' | 'B'; key: string } | null = null;
    const pane = this.pairPane;
    pane.replaceChildren();
    const introText = `Click an atom on the left, then its match on the right; click a paired atom again to unpair it. Unpaired atoms are matched automatically unless you check the box or the structures have too many atoms. Red bonds break, green bonds form. Blue: your pairs; gray: automatic; orange: unmatched; light gray: a by-product that fades out.`;
    const row = el('div', 'animate-pair-canvases');
    const cA = el('canvas', 'animate-pair-canvas');
    const cB = el('canvas', 'animate-pair-canvas');
    cA.setAttribute('aria-label', 'Starting structure');
    cB.setAttribute('aria-label', 'Product');
    row.append(cA, cB);
    const exact = el('input');
    exact.type = 'checkbox';
    exact.checked = !!m.exact;
    const exactRow = el('label', 'ask-row ask-check');
    exactRow.append(exact, el('span', undefined, 'Use only my pairs (no automatic matching)'));
    const nn = (id: number) => this.nums.get(id) ?? String(id);
    const shiftIn = el('input');
    shiftIn.placeholder = 'e.g. 14-17>21';
    shiftIn.setAttribute('aria-label', 'Group shifts');
    shiftIn.value = (m.shifts ?? []).map(([u, v, d]) => `${nn(u)}-${nn(v)}>${nn(d)}`).join(', ');
    const shiftRow = el('label', 'ask-row');
    const shiftName = el('span', undefined, 'Group shifts');
    shiftRow.append(shiftName, shiftIn);
    addInfo(shiftName, 'A group that moves to the next atom during the step, such as the methyl that shifts in a pinacol or Wagner–Meerwein rearrangement. Type its bond in the starting structure\'s numbers, then the atom it moves to: 14-17>21 keeps the 14 end and moves the 17 end onto atom 21. Separate several with commas.');
    const slideIn = el('input');
    slideIn.placeholder = 'e.g. 7-8>4-7';
    slideIn.setAttribute('aria-label', 'Moving double bonds');
    slideIn.value = (m.slides ?? []).map(([[a, b], [c, e]]) => `${nn(a)}-${nn(b)}>${nn(c)}-${nn(e)}`).join(', ');
    const slideRow = el('label', 'ask-row');
    const slideName = el('span', undefined, 'Moving double bonds');
    slideRow.append(slideName, slideIn);
    addInfo(slideName, 'A double bond that moves to a neighboring bond during the step, such as C=C becoming C=O when an enol turns into a ketone. Type the bond it leaves, then the bond it moves to, in the starting structure\'s numbers: 7-8>4-7. Separate several with commas.');
    const facts = el('p', 'animate-step-facts');
    const err = el('p', 'animate-error');
    // (shown as the pairing now is: with only the pairs chosen, nothing is left to be paired automatically)
    const tooMany = el('p', 'animate-error', 'These structures have too many atoms to be paired automatically. Pair one atom here, and the atoms bonded to it are paired outward from there; the others fade.');
    let large = !!base.large;
    const actions = el('div', 'ask-buttons');
    const clear = button('Clear My Pairs');
    const cancel = button('Cancel');
    const save = button(keepsMorph(this.plan, i) ? 'Save Pairing' : 'Use Pairing', this.plan.arrows[i] !== null ? 'Kept with the arrow when the drawing is saved'
      : keepsMorph(this.plan, i) ? 'Kept with the structure after the equivalency sign when the drawing is saved' : 'These structures have no arrow between them, so the pairing lasts while this window is open');
    save.classList.add('primary');
    actions.append(clear, el('span', 'spacer'), cancel, save);
    pane.append(withInfo(el('h3', undefined, this.steps.length > 1 ? `Pairing for step ${i + 1}` : 'Pairing'), introText), row, exactRow, shiftRow, slideRow, facts, err, actions);
    this.previewPane.hidden = true;
    this.side.hidden = true;
    pane.hidden = false;

    const byNum = new Map<string, number>();
    for (const [id, v] of this.nums) byNum.set(v, id);
    const parseList = (text: string, parts: number): number[][] => {
      const out: number[][] = [];
      for (const item of text.split(/[,;]/).map((s) => s.trim()).filter(Boolean)) {
        const xs = item.split(/[>\-–→\s]+/).filter(Boolean);
        if (xs.length !== parts) throw new MappingError(`“${item}” should match the format ${parts === 3 ? '14-17>21' : '7-8>4-7'}.`);
        out.push(xs.map((x) => {
          const id = byNum.get(x);
          if (id === undefined) throw new MappingError(`There is no atom ${x}.`);
          // (both are typed in the starting structure's numbers: an atom of the product is a mistake
          // to say, not one to leave out quietly and save)
          if (!A.nodes.has(String(id))) throw new MappingError(`“${item}”: atom ${x} is not in the starting structure. Type it in the starting structure's numbers.`);
          return id;
        }));
      }
      return out;
    };
    /** The pairing as typed so far, and what it does (or why it can't be). */
    const current = () => {
      const mm: MorphStep = {};
      if (m.pairs?.length) mm.pairs = m.pairs;
      if (exact.checked && m.pairs?.length) mm.exact = true;
      const sh = parseList(shiftIn.value, 3);
      if (sh.length) mm.shifts = sh as [number, number, number][];
      const sl = parseList(slideIn.value, 4);
      // (as a mapping file's is refused: a bond slid onto itself moves nothing)
      for (const [a, b, c, d] of sl) if ((a === c && b === d) || (a === d && b === c)) throw new MappingError(`Bond ${nn(a)}-${nn(b)} can't slide onto itself.`);
      if (sl.length) mm.slides = sl.map(([a, b, c, d]) => [[a, b], [c, d]]);
      return mm;
    };
    let map = base.map;
    const forced = () => new Map((m.pairs ?? []).map(([a, b]) => [String(a), String(b)]));
    /**
     * The step with this pairing, as the animation will make it: on a turn measured in 3-D,
     * measured again. Throws MappingError (the pairing doesn't fit) or TurnError (the turn can't be
     * measured with it); anything else is a fault, not the pairing's, and is not caught here.
     */
    const measure = (mm: MorphStep): { B: MScene; map: Mapping; opt: FrameOptions; flat?: string; left?: string[] } => {
      if (base.solid) {
        const Bd = base.solid.Bdrawn;
        try {
          return solidTurn(A, base.solid, configOf(mm, A, Bd));
        } catch (e) {
          // a step that already moves its atoms across the page, its turn not measured in 3-D (buildSteps keeps what it
          // tried, so other pairs can turn it in 3-D), still does so with pairs that don't: a warning, not a pairing that
          // can't be saved or cleared. That is so whether the saved pairing then fitted on the page or not (buildSteps
          // marks the step flat only when it did): what counts is that it is not turned in 3-D now. (A step that turns in
          // 3-D keeps refusing pairs it can't turn with; a pairing that doesn't fit throws either way.)
          if (!(e instanceof TurnError) || base.turn) throw e;
          const flatMap = resolve(configOf(mm, A, Bd), A, Bd, true);
          return { ...flatFit(A, Bd, flatMap), map: flatMap, flat: e.message };
        }
      }
      return { B, map: resolve(configOf(mm, A, B), A, B, base.kind === 'turn', this.hooks.doc()), opt };
    };
    /** What is wrong with the pairing, in words; null for a fault that is not the pairing's. */
    const problem = (e: unknown): string | null =>
      e instanceof MappingError ? e.message : e instanceof TurnError ? unmeasured(e.message, !!m.pairs?.length) : null;
    /** What the pairing as it is now does, with a new reagent's own bonds left out as in the animation. */
    let did: ReturnType<typeof stepSummary> | null = null;
    const paired = () => {
      const now: Step = { ...base, B, map, opt };
      return did ??= stepSummary(now, newReagents(this.hooks.doc(), this.plan, this.steps.map((s, j) => (j === i ? now : s)))[i]);
    };
    const refresh = () => {
      did = null;
      err.textContent = '';
      try {
        const got = measure(current());
        B = got.B; map = got.map; opt = got.opt;
        if (got.left?.length) err.textContent = `${got.left.join(' ')} A turn measured in 3-D uses only the pairs.`;
        if (got.flat !== undefined) err.textContent = unmeasured(got.flat, !!m.pairs?.length, ', so the atoms move across the page instead');
      } catch (e) {
        const say = problem(e);
        if (say === null) throw e;
        err.textContent = say;
      }
      // (also where the pairing as it is can't be made: whatever was found last, with only the pairs chosen nothing is paired automatically)
      large ||= !!map.large;
      if (large && !(exact.checked && m.pairs?.length)) facts.before(tooMany); else tooMany.remove();
      const sm = paired();
      const n = (k: string) => nn(Number(k));
      const bt = (l: [string, string][]) => (l.length ? l.map(([a, b]) => `${n(a)}–${n(b)}`).join(', ') : 'none');
      facts.textContent = `${sm.paired} of ${sm.startAtoms} atoms paired (${m.pairs?.length ?? 0} by you). Breaking: ${bt(sm.breaking)}. Forming: ${bt(sm.forming)}.${piText(sm, n)}`;
      draw();
    };

    // drawing the two structures, with numbers and what changes
    const views = { A: { c: cA, box: null as Rect | null, k: 1, ox: 0, oy: 0 }, B: { c: cB, box: null as Rect | null, k: 1, ox: 0, oy: 0 } };
    const draw = () => {
      const breaking = new Set<string>(), forming = new Set<string>();
      const sm = paired();
      for (const [a, b] of sm.breaking) breaking.add(A.bondBetween(a, b) ?? '');
      for (const [a, b] of sm.forming) forming.add(B.bondBetween(a, b) ?? '');
      const unA = new Set(sm.unpairedStart), unB = new Set(sm.unpairedProduct);
      const mine = forced();
      const mineB = new Set(mine.values());
      const fades = standsBeside(A, usedAtoms(A, map));
      for (const side of ['A', 'B'] as const) {
        const v = views[side];
        const sc = side === 'A' ? A : B;
        const F = frame(A, B, map, side === 'A' ? 0 : 1, opt);
        const box = framesBox([F], 10);
        const cssW = Math.max(160, (pane.clientWidth - 8) / 2 || 300), cssH = Math.round(cssW * 0.9);
        const dpr = window.devicePixelRatio || 1;
        v.c.width = Math.round(cssW * dpr);
        v.c.height = Math.round(cssH * dpr);
        const k = Math.min(v.c.width / (box.x2 - box.x1), v.c.height / (box.y2 - box.y1));
        v.box = box; v.k = k;
        v.ox = (v.c.width - (box.x2 - box.x1) * k) / 2 - box.x1 * k;
        v.oy = (v.c.height - (box.y2 - box.y1) * k) / 2 - box.y1 * k;
        const ctx = v.c.getContext('2d');
        if (!ctx) continue;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, v.c.width, v.c.height);
        ctx.setTransform(k, 0, 0, k, v.ox, v.oy);
        // what changes, underneath
        ctx.lineCap = 'round';
        for (const [key, b] of sc.bonds) {
          const hit = side === 'A' ? breaking.has(key) : forming.has(key);
          if (!hit) continue;
          const p = sc.nodes.get(b.b)!.p, q = sc.nodes.get(b.e)!.p;
          ctx.strokeStyle = side === 'A' ? 'rgba(220, 40, 40, 0.35)' : 'rgba(30, 160, 60, 0.35)';
          ctx.lineWidth = sc.style.bondLength * 0.3;
          ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
        }
        paintFrame(ctx, F, sc.style, side === 'A' ? 0 : 1);
        // atoms: numbers, and rings for the unpaired, the ones you paired and the one picked
        const size = sc.style.labelSize * 0.62;
        ctx.font = `${size}px ${cssFamily(sc.style.font)}`;
        ctx.textBaseline = 'middle';
        for (const [key, node] of sc.nodes) {
          const p = node.p;
          const lit = hover && ((hover.side === side && hover.key === key) || (hover.side !== side && (hover.side === 'A' ? map.nmap.get(hover.key) === key : map.nmap.get(key) === hover.key)));
          const r = sc.style.bondLength * 0.22;
          if ((side === 'A' ? unA : unB).has(key)) ring(ctx, p, r, 'rgba(235, 130, 0, 0.9)');
          if (pending === key && side === 'A') ring(ctx, p, r * 1.5, 'rgba(40, 90, 220, 1)');
          if (lit) ring(ctx, p, r * 1.5, 'rgba(120, 60, 200, 0.9)');
          // numbers: orange with no partner, blue for a pair you chose, gray for one matched automatically, light gray for one of a by-product that stands beside the step
          ctx.fillStyle = (side === 'A' ? unA : unB).has(key) ? 'rgba(235, 130, 0, 1)' : (side === 'A' ? mine.has(key) : mineB.has(key)) ? 'rgba(40, 90, 220, 1)' : side === 'A' && fades.has(key) ? 'rgba(155, 155, 155, 1)' : 'rgba(110, 110, 110, 1)';
          ctx.fillText(nn(Number(key)), p.x + r * 0.9, p.y - r * 1.1);
        }
      }
    };
    const ring = (ctx: CanvasRenderingContext2D, p: Vec, r: number, colour: string) => {
      ctx.save();
      ctx.strokeStyle = colour;
      ctx.lineWidth = r * 0.22;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    };
    const atomAt = (side: 'A' | 'B', e: MouseEvent): string | null => {
      const v = views[side];
      const rect = v.c.getBoundingClientRect();
      const dpr = v.c.width / rect.width;
      const x = ((e.clientX - rect.left) * dpr - v.ox) / v.k, y = ((e.clientY - rect.top) * dpr - v.oy) / v.k;
      const sc = side === 'A' ? A : B;
      let best: string | null = null, bd = sc.style.bondLength * 0.45;
      for (const [key, n] of sc.nodes) { const d = Math.hypot(n.p.x - x, n.p.y - y); if (d < bd) { bd = d; best = key; } }
      return best;
    };
    cA.addEventListener('click', (e) => {
      const k = atomAt('A', e);
      if (!k) { pending = null; draw(); return; }
      if (pending === k) { pending = null; draw(); return; }
      const has = (m.pairs ?? []).findIndex(([a]) => String(a) === k);
      if (has >= 0 && pending === null) { m.pairs!.splice(has, 1); refresh(); return; }
      pending = k;
      draw();
    });
    cB.addEventListener('click', (e) => {
      const k = atomAt('B', e);
      if (!k || pending === null) return;
      const pairs = (m.pairs ?? []).filter(([a, b]) => String(a) !== pending && String(b) !== k);
      pairs.push([Number(pending), Number(k)]);
      m.pairs = pairs;
      pending = null;
      refresh();
    });
    for (const side of ['A', 'B'] as const) {
      views[side].c.addEventListener('mousemove', (e) => {
        const k = atomAt(side, e);
        const next = k ? { side, key: k } : null;
        if (JSON.stringify(next) !== JSON.stringify(hover)) { hover = next; draw(); }
      });
    }
    exact.addEventListener('change', refresh);
    shiftIn.addEventListener('change', refresh);
    slideIn.addEventListener('change', refresh);
    clear.addEventListener('click', () => { m.pairs = []; pending = null; refresh(); });
    const leave = () => { pane.hidden = true; this.previewPane.hidden = false; this.side.hidden = false; this.show(this.frameNo); };
    cancel.addEventListener('click', leave);
    save.addEventListener('click', () => {
      let mm: MorphStep;
      try {
        mm = current();
        measure(mm);
      } catch (e) {
        const say = problem(e);
        if (say === null) throw e;
        err.textContent = say;
        return;
      }
      const empty = !mm.pairs?.length && !mm.shifts?.length && !mm.slides?.length;
      this.morphs[i] = empty ? undefined : mm;
      keepMorph(this.hooks, this.plan, i, this.morphs[i]);
      readTurns(this.hooks.doc(), this.plan, this.morphs);
      leave();
      this.rebuild();
    });
    refresh();
  }

  // ---------------------------------------------------------------- files

  private async importMapping(): Promise<void> {
    const got = await openFileDialog([MAPPING]).catch(async (e) => { await showError(String(e)); return null; });
    if (!got) return;
    let morphs: MorphStep[];
    try {
      morphs = readMapping(this.hooks.doc(), got.text, this.steps.length);
    } catch (e) {
      this.say(e instanceof MappingFileError ? e.message : String(e), true);
      return;
    }
    // (a turn that can only be shown flat uses it: s.flat)
    // (a step that can't use the file's pairing keeps its own, saved in the drawing: tried first)
    const had = this.morphs.slice();
    this.morphs = morphs.map((m) => (Object.keys(m).length ? m : undefined));
    this.rebuild();
    const bad = this.steps.flatMap((s, i) => (s.error && !s.kept && !s.flat ? [i] : []));
    for (const i of bad) this.morphs[i] = had[i];
    // every step's pairing in one undoable step (each hook call joins the one open edit)
    this.hooks.doc().edit('Import Animation Pairing', () => {
      morphs.forEach((_, i) => { if (!bad.includes(i)) keepMorph(this.hooks, this.plan, i, this.morphs[i]); });
    });
    readTurns(this.hooks.doc(), this.plan, this.morphs);
    this.rebuild();
    this.say(bad.length ? `Read ${got.name}, but ${bad.length} step${bad.length > 1 ? 's' : ''} could not use it and kept the pairing there was.` : `Read the pairing from ${got.name}.`, bad.length > 0);
  }

  private async exportMapping(): Promise<void> {
    const name = withExtension(this.hooks.name(), 'mapping.json');
    await saveCopy(name, MAPPING, async (target) => {
      // the full pairing each step uses, so cdxmorph animates it the same way
      const full: MorphStep[] = this.steps.map((s, i) => ({
        ...(this.morphs[i] ?? {}),
        pairs: [...s.map.nmap].map(([a, b]) => [Number(a), Number(b)] as [number, number]),
        exact: true,
      }));
      if (await this.write(target, writeMapping(this.hooks.doc(), full), MAPPING)) this.say(`Saved ${target.name}.`);
    });
  }

  /** Whether pictures this big can be made here; says so when not. */
  private canMake(w: number, h: number): boolean {
    const why = tooBig(w, h);
    if (why) this.say(why, true);
    return !why;
  }

  /** Frames at the chosen width, one at a time. */
  private frames(): { n: number; w: number; h: number; at: (i: number) => { data: Uint8ClampedArray; width: number; height: number; canvas: HTMLCanvasElement } } | null {
    const clip = this.clip;
    if (!clip) return null;
    const scale = this.timing.width / (clip.box.x2 - clip.box.x1);
    const { w, h } = clip.size(scale);
    if (!this.canMake(w, h)) return null;
    const c = el('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) { this.say('The frames could not be made: this computer has no memory left for a picture of this size.', true); return null; }
    return {
      n: clip.length, w, h,
      at: (i) => {
        clip.draw(ctx, i, scale);
        return { data: ctx.getImageData(0, 0, w, h).data, width: w, height: h, canvas: c };
      },
    };
  }

  private async saveGif(): Promise<void> {
    this.pause();
    // GIFs keep delays in hundredths of a second: count frames at the rate they will really play at
    const keep = this.clip;
    this.clip = this.makeClip(true);
    const f = this.frames();
    this.clip = keep;
    // (before the file is asked for: a browser has emptied the one chosen by the time it is known, so nothing may be refused after)
    if (!f) return;
    const say = this.sayer();
    if (!this.canDraw(f)) return;
    await saveCopy(withExtension(this.hooks.name(), 'gif'), GIF, async (target) => {
      say('Making the GIF…');
      try {
        const bytes = await encodeGif(f.n, paced((i) => f.at(i), tick), gifDelayMs(this.timing.fps), this.timing.loopGif ? 0 : null);
        if (await this.write(target, bytes, GIF)) say(`Saved ${target.name} (${f.w} × ${f.h}, ${(bytes.length / 1024).toFixed(0)} KB).`);
      } catch (e) {
        say(`The GIF could not be made, so ${target.name} was not saved: ${(e as Error).message}`, true);
      }
    });
  }

  /** Write a file; false (after showing why, and saying so in the status line) when it could not be written. */
  private async write(target: { ref: FileRef; name: string }, bytes: Uint8Array | string, type: FileType): Promise<boolean> {
    try {
      await writeFile(target.ref, target.name, bytes, type);
      return true;
    } catch (e) {
      await showError(String(e));
      this.say(`${target.name} was not saved.`, true);
      return false;
    }
  }

  /**
   * The clip as an MP4 at the chosen width (even sizes, as video needs), with its first frame (null when no picture of it could be
   * made: a saved video needs none); null when this system can't encode video. `live`: the window it was asked for in is still open
   * (a later one isn't told how far it has got). `needStill`: refuses at once, before the video is made, without that picture.
   */
  private async video(live: () => boolean = () => true, needStill = false): Promise<{ mp4: Uint8Array; still: Uint8Array | null; w: number; h: number } | null> {
    const clip = this.clip;
    if (!clip) return null;
    const scale = this.timing.width / (clip.box.x2 - clip.box.x1);
    const size = clip.size(scale);
    const w = size.w + (size.w % 2), h = size.h + (size.h % 2);
    const why = tooBig(w, h);
    if (why) throw new Error(why);
    if (!(await mp4Codec(w, h, clip.rate))) return null;
    const c = el('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    const draw = (i: number) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      clip.draw(ctx, i, scale);
    };
    draw(0);
    const still = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
    if (!still && needStill) noFrame();
    if (live()) this.say('Making the video…');
    const mp4 = await encodeMp4(clip.length, c, draw, clip.rate, (n) => { if (n % 12 === 0 && live()) this.say(`Making the video… ${Math.round((100 * n) / clip.length)}%`); });
    return { mp4, still: still ? new Uint8Array(await still.arrayBuffer()) : null, w, h };
  }

  private async saveMp4(): Promise<void> {
    this.pause();
    const clip = this.clip, d = this.d, say = this.sayer();
    if (!clip) return;
    const scale = this.timing.width / (clip.box.x2 - clip.box.x1);
    const size = clip.size(scale), w = size.w + (size.w % 2), h = size.h + (size.h % 2);
    if (!this.canMake(w, h)) return;
    if (!(await mp4Codec(w, h, clip.rate))) {
      this.say('This computer can\'t make MP4 videos (it has no H.264 video encoder). Save a GIF instead; PowerPoint, Keynote and Word play those too.', true);
      return;
    }
    await saveCopy(withExtension(this.hooks.name(), 'mp4'), MP4, async (target) => {
      try {
        const v = await this.video(() => this.d === d);
        if (!v) { say(`The video could not be made, so ${target.name} was not saved.`, true); return; }
        if (await this.write(target, v.mp4, MP4)) say(`Saved ${target.name} (${v.w} × ${v.h}, ${clip.seconds.toFixed(1)} s, ${(v.mp4.length / 1024).toFixed(0)} KB).`);
      } catch (e) {
        say(`The video could not be made, so ${target.name} was not saved: ${(e as Error).message}`, true);
      }
    });
  }

  /** Run one of the buttons that make a file or a clip, with those buttons off until it is done (a second click would make a second one). */
  private async making(run: () => Promise<void>): Promise<void> {
    const mine = this.makers;
    if (mine.some((b) => b.disabled)) return;
    for (const b of mine) b.disabled = true;
    try { await run(); } finally { for (const b of mine) b.disabled = false; }
  }

  private async putOnSlide(): Promise<void> {
    this.pause();
    // (the clip takes a while to make: it goes only on the slide it was asked for on, and only while this window is open)
    const d = this.d, slide = this.hooks.slide();
    const left = (): boolean => {
      if (this.d !== d) return true;
      if (this.hooks.slide() === slide) return false;
      this.say('The clip was not inserted: another slide is showing now. Go back to its slide and try again.', true);
      return true;
    };
    try {
      const v = await this.video(() => this.d === d, true);
      if (left()) return;
      if (v) {
        this.hooks.putOnSlide({ ...v, still: v.still ?? noFrame() });
        this.close();
        this.hooks.flash('The clip is on the slide. It plays automatically in the slide show, and in PowerPoint once saved as .pptx.');
        return;
      }
      // no video encoder here: an animated GIF plays in PowerPoint too
      const clip = this.makeClip(true);
      const keep = this.clip;
      this.clip = clip;
      const f = this.frames();
      this.clip = keep;
      if (!f) return;
      this.say('This computer can\'t create videos, so the clip is being made as an animated GIF…');
      const first = f.at(0).canvas;
      const still = await new Promise<Blob | null>((r) => first.toBlob(r, 'image/png')) ?? noFrame();
      const gif = await encodeGif(f.n, async (i) => { if (i % 8 === 0) await tick(); return f.at(i); }, gifDelayMs(this.timing.fps));
      const picture = await still.arrayBuffer();
      if (left()) return;
      this.hooks.putOnSlide({ gif, still: new Uint8Array(picture), w: f.w, h: f.h });
      this.close();
      this.hooks.flash('This computer can\'t make videos, so the clip is on the slide as an animated GIF. It plays in PowerPoint and in the slide show.');
    } catch (e) {
      if (this.d === d) this.say(`The clip could not be made: ${(e as Error).message}`, true);
    }
  }

  private async savePngs(): Promise<void> {
    this.pause();
    // (before the file is asked for, as for a GIF; and once it is chosen the frames are saved, even if this window is closed meanwhile)
    const f = this.frames(), say = this.sayer();
    if (!f || !this.canDraw(f)) return;
    if (!(await new Promise<Blob | null>((r) => f.at(0).canvas.toBlob(r, 'image/png')))) { this.say('None of the frames could be made, so nothing was saved.', true); return; }
    await saveCopy(withExtension(this.hooks.name(), 'zip'), ZIP, async (target) => {
      say('Making the frames…');
      const files: Record<string, [Uint8Array, { level: 0 }]> = {};
      const stem = this.hooks.name().replace(/\.[^.]+$/, '') || 'frame';
      let bytesMade = 0, full = false;
      try {
        for (let i = 0; i < f.n; i++) {
          const { canvas } = f.at(i);
          const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
          if (!blob) continue;
          // (those that fit are saved: the file chosen is empty by now)
          if (bytesMade + blob.size > MOST_ZIPPED) { full = true; break; }
          bytesMade += blob.size;
          files[`${stem}_${String(i).padStart(4, '0')}.png`] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }];
        }
        const saved = Object.keys(files).length;
        if (!saved) { say(`None of the frames could be made, so ${target.name} was not saved.`, true); return; }
        if (!(await this.write(target, zipSync(files), ZIP))) return;
        if (full) say(`Saved the first ${saved} of ${f.n} frames in ${target.name}: together they are more than ${MOST_ZIPPED / 2 ** 20} MB, too many for one zip file. Choose a smaller width, fewer frames a second or a shorter time.`, true);
        else say(framesSavedText(saved, f.n, target.name), saved < f.n);
      } catch (e) {
        say(`The frames could not be made, so ${target.name} was not saved: ${(e as Error).message}`, true);
      }
    });
  }

  /** What says how a file being made is getting on: this window, or the main one once it is closed (never a later window). */
  private sayer(): (text: string, bad?: boolean) => void {
    const d = this.d;
    return (text, bad = false) => { if (this.d === d) this.say(text, bad); else if (!text.endsWith('…')) this.hooks.flash(text); };
  }

  /** Whether the first frame can be drawn, tried before a file is asked for; says so when not. */
  private canDraw(f: { at: (i: number) => unknown }): boolean {
    try { f.at(0); return true; } catch (e) {
      this.say(`The frames could not be made, so nothing was saved: ${(e as Error).message}`, true);
      return false;
    }
  }

  private say(text: string, bad = false): void {
    this.status.textContent = text;
    this.status.classList.toggle('animate-error', bad);
  }
}
