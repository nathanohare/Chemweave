// The 3-D model window: a structure built in 3-D (OpenChemLib conformers, relaxed with MMFF94s+),
// drawn as balls and sticks, sticks, wire or space-filling spheres. It can follow the selection in
// the drawing (main.ts, followSelection3d) and ring the atoms selected. Drag to turn it, Shift+drag
// (or the right button) to move it, the wheel to zoom, double-click to start again. Its other
// conformers are a click away, lowest energy first. Place on Page turns the drawn structure to
// match the view.
//
// Conformers come in tiers: Quick (a dozen, the default), Search Conformers (hundreds of starting
// points, ranked with populations), Refine with xTB (the desktop app runs the person's own xtb),
// and Gaussian/ORCA Input (files for a DFT calculation on the conformers found).

import { trimChars } from '../text/space-runs';
import { writePicture } from '../io/clipboard';
import { FloatBox, windowFoot } from './float-box';
import { popupHost } from './popup-host';
import { SYMBOLS } from '../chem/elements';
import { molProgramLine } from '../chem/molfile-header';
import { needsV3000, v2000Molfile, v3000Molfile, type MAtom, type MBond } from '../chem/molfile';
import type { Model3d } from '../chem/model3d-build';
import { hornFit, rotation } from '../morph/rotate';
import { ident, mul, axisTurn, skeleton, cleanerNearby, cleanestView, type M3, type P3 } from '../chem/view3d';
import { contrastRatio } from '../accessibility';
import { depthShadePrefs } from '../render/depth-shade';
import { ask } from './ask';
import { infoIcon, setInfo } from './info-tip';
import { DEFAULT_SEARCH, NOT_RELAXED, type SearchOptions } from '../chem/conformer-rank';
import { KCAL_PER_HARTREE, refineWithXtb, XTB_SOLVENTS, xtbMultiplicity, type XtbOptions, type XtbRunner } from '../chem/xtb';
import { ENGINE_NAME } from '../chem/engine3d/engine-refine';
import { chargeAndMultiplicity, chargeProblem, qmInput, qmCharge, qmMultiplicity, qmUnwrittenIsotopes, xyzFile, QM_METHODS, methodFor, type QmOptions, type QmProgram } from '../chem/qm-input';
import { keyForWindowOver } from './window-drop';
import { conformerEnergyUnit, fromKcal } from '../energy-unit';
import { onAnalysisPrefs } from '../chem/analysis-prefs';
import { wheelFactor } from '../editor/input-prefs';
import { WARN_ICON } from './canvas-ribbon-boxes';
import { LEAST_COMPACT_H, LEAST_H, LEAST_W, parseView3dPrefs, type Background3d, type Style3d, type View3dPrefs } from './view3d-prefs';

export type { Style3d } from './view3d-prefs';

/** A metal of groups 3 to 12, whose complexes can be cis and trans (not a sodium or tin atom's). */
const COMPLEX_METAL = (z: number): boolean => (z >= 21 && z <= 30) || (z >= 39 && z <= 48) || (z >= 57 && z <= 80) || (z >= 89 && z <= 112);

/** What the conformer tiers need from the app. */
export interface ConformerTools {
  /** A conformer search of the structure the window shows. */
  search(opts: Omit<SearchOptions, 'progress'>, progress: (done: number, total: number, what?: string) => void): Promise<Model3d>;
  /** Stop a search. */
  stop(): void;
  /** Runs xtb on one conformer (desktop app only). */
  xtb?: XtbRunner;
  /** The version line of an xtb program, to check it. */
  xtbVersion?(exe: string): Promise<string>;
  /** Settings kept between sessions. */
  prefs: { xtb: XtbOptions; qm: Partial<QmOptions>; save(): void };
  /** Save these input files (one file, or several in a zip). */
  /** Saves the files (one, or several in a zip); the name saved as, or null when nothing was saved. */
  saveFiles(files: { name: string; text: string }[], ext: string): Promise<string | null>;
}

/** The three ways to get conformers, from fastest to most reliable. */
type Tier = 'quick' | 'search' | 'xtb';
const TIERS: Tier[] = ['quick', 'search', 'xtb'];
const TIER_NAMES: Record<Tier, string> = { quick: 'Quick', search: 'Full Search', xtb: 'xTB Refine' };
export const TIER_TIPS: Record<Tier, string> = {
  quick: 'About a dozen likely shapes, each relaxed with the MMFF94s+ force field, the lowest then optimized by the 3-D engine when it is on. Takes seconds.',
  search: 'Hundreds of starting shapes, each relaxed with MMFF94s+, duplicates removed, the lowest then optimized by the 3-D engine when it is on. Finds shapes Quick misses; under a minute for most molecules.',
  xtb: 'Ranks the lowest conformers by GFN2-xTB, a fast quantum-chemical method more reliable than a force field: each is re-optimized, or, with "Optimize each conformer" cleared, only its energy is calculated. Takes minutes; desktop app with xtb installed.',
};

/** The model's backgrounds. Light gray to start with, so white hydrogens stand out. */
const BACKGROUNDS: Record<Background3d, string> = { gray: '#e1e4e9', white: '#ffffff', black: '#000000' };
/** The ring round an atom selected in the drawing: Canvas teal, lighter on black. */
const MARK: Record<Background3d, string> = { gray: '#0b7285', white: '#0b7285', black: '#4fd1e0' };

const svg = (d: string) => `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  compact: svg('<path d="M2.5 2.5h11v11h-11zM2.5 10.5h11M6 8l2-2 2 2"/>'),
  zoomIn: svg('<path d="M8 3v10M3 8h10"/>'),
  zoomOut: svg('<path d="M3 8h10"/>'),
  fit: svg('<path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"/>'),
  best: svg('<path d="M1.5 8S4 3.8 8 3.8 14.5 8 14.5 8 12 12.2 8 12.2 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.9"/>'),
  spin: svg('<path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.5V5h-2.5"/>'),
  link: svg('<path d="M6.9 9.1a2.6 2.6 0 0 0 3.7 0l2.4-2.4A2.6 2.6 0 0 0 9.3 3l-1 1M9.1 6.9a2.6 2.6 0 0 0-3.7 0L3 9.3A2.6 2.6 0 0 0 6.7 13l1-1"/>'),
};

/** Jmol's element colours (CPK), the usual ones in molecular graphics. */
const CPK: Record<number, string> = {
  1: '#ffffff', 5: '#ffb5b5', 6: '#909090', 7: '#3050f8', 8: '#ff0d0d', 9: '#90e050', 11: '#ab5cf2', 12: '#8aff00',
  13: '#bfa6a6', 14: '#f0c8a0', 15: '#ff8000', 16: '#ffff30', 17: '#1ff01f', 19: '#8f40d4', 20: '#3dff00',
  26: '#e06633', 27: '#f090a0', 28: '#50d050', 29: '#c88033', 30: '#7d80b0', 34: '#ffa100', 35: '#a62929',
  44: '#248f8f', 45: '#0a7d8c', 46: '#006985', 47: '#c0c0c0', 50: '#668080', 53: '#940094', 77: '#175487', 78: '#d0d0e0', 79: '#ffd123',
};

/** Covalent radii (Å, "Covalent radii revisited", Dalton Trans. 2008, 2832) for ball sizes, and van der Waals radii (J. Phys. Chem. 1964, 68, 441) for space filling. */
const COV: Record<number, number> = { 1: 0.31, 5: 0.84, 6: 0.76, 7: 0.71, 8: 0.66, 9: 0.57, 14: 1.11, 15: 1.07, 16: 1.05, 17: 1.02, 35: 1.2, 53: 1.39 };
const VDW: Record<number, number> = { 1: 1.2, 5: 1.92, 6: 1.7, 7: 1.55, 8: 1.52, 9: 1.47, 14: 2.1, 15: 1.8, 16: 1.8, 17: 1.75, 35: 1.85, 53: 1.98 };

export interface PlaceView {
  /** Each atom's position as seen (Å): x right, y up, z towards the reader, centred on the model. */
  view: [number, number, number][];
}

export class Viewer3d {
  private box: FloatBox;
  private canvas: HTMLCanvasElement;
  private info: HTMLSpanElement;
  private model: Model3d | null = null;
  private conf = 0;
  private rot: M3 = ident();
  private zoom = 1;
  private pan = { x: 0, y: 0 };
  private get style(): Style3d { return this.prefs.style; }
  private spinning = false;
  private spinBtn!: HTMLButtonElement;
  /** Closes the Export menu while it is open. */
  private closeMenu: (() => void) | null = null;
  /** Depth shading: the back of the model fades (follows Format ▸ Rotate and Flip ▸ Depth Shading; its own box here). */
  private fog = depthShadePrefs.on;
  private frame = 0;
  private onPlace: ((v: PlaceView) => void) | null = null;
  /** The conformer tiers (set by the app). */
  tools: ConformerTools | null = null;
  private tierBar: HTMLSpanElement;
  private exportBtn: HTMLButtonElement;
  private note: HTMLDivElement;
  /** What the chosen method does, behind an "i" by the switch. */
  private tierInfo: HTMLElement;
  private again: HTMLButtonElement;
  private list: HTMLDivElement;
  /** Each method's result, kept to switch back to; and the one shown. */
  private results: Partial<Record<Tier, Model3d>> = {};
  private tier: Tier = 'quick';
  private stopBtn: HTMLButtonElement;
  private engineBtn: HTMLButtonElement;
  private busy = false;
  private stopped = false;
  /** Counts the structures shown: a search or xTB run answers only if it is still the same one. */
  private run = 0;

  /** The look and the controls that hold it, filled in again when the settings are read. */
  private lookFields: (() => void)[] = [];
  private followBtn: HTMLButtonElement;
  private compactBtn: HTMLButtonElement;
  /** On the model in the compact view, when the note put away with the controls is a caution about the shape. */
  private warn: HTMLButtonElement;
  /** The model with the buttons over it. */
  private stage: HTMLDivElement;
  /** The smallest it can be resized to. */
  private least = { w: LEAST_W, h: LEAST_H };
  private fold: HTMLButtonElement;
  private lookBtn: HTMLButtonElement;
  private pager: HTMLDivElement;
  /** Said over the empty model: what is being built, or why there is no model. */
  private say: HTMLDivElement;
  private placeBtn: HTMLButtonElement;
  /** What needs a finished model. */
  private needModel: HTMLButtonElement[] = [];
  /** The atoms ringed: those selected in the drawing (model numbers). */
  private marked: ReadonlySet<number> = new Set();
  /** Where each atom shown was last drawn, for a click. */
  private spots: { i: number; x: number; y: number; r: number; z: number }[] = [];
  /** The build a first shape is showing for (its number, and the turn it started with). */
  private early: { run: number } | null = null;
  /** Each structure's results from every method, kept to go back to, and the method shown. */
  private kept = new Map<string, { results: Partial<Record<Tier, Model3d>>; tier: Tier }>();
  private key = '';
  /** What the app does when the window asks (set by main.ts). */
  onFollow: (on: boolean) => void = () => {};
  onPage: (step: number) => void = () => {};
  onPickAtom: (i: number, add: boolean) => void = () => {};
  /** A search or xTB run has ended. */
  onIdle: () => void = () => {};
  /** The 3-D Engine button was pressed: build the structure shown again, the new way. */
  onEngine: () => void = () => {};
  /** Stop was pressed while the 3-D engine refines a new model: finish with the force field's shapes. */
  onSkip: () => void = () => {};
  onClose: () => void = () => {};

  constructor(private flash: (msg: string) => void, private prefs: View3dPrefs = parseView3dPrefs(null), private savePrefs: () => void = () => {}) {
    // (closing it, by × or Esc as well as close(), stops a search or xTB run and the spinning, and closes its Export menu)
    this.box = new FloatBox('3-D Model', () => this.dock(!this.box.docked), () => { this.setSpin(false); this.abandon(); this.closeMenu?.(); this.onClose(); });
    this.box.el.classList.add('viewer3d');
    // (the energy unit changed in Settings ▸ Analysis)
    let unit = conformerEnergyUnit();
    onAnalysisPrefs(() => {
      if (unit === conformerEnergyUnit()) return;
      unit = conformerEnergyUnit();
      if (this.model) { this.fillList(); this.pick(this.conf); }
    });
    this.box.el.style.width = `${prefs.w}px`;
    this.box.el.style.height = `${prefs.h}px`;
    this.box.resizable(this.least, (w, h) => { this.prefs.w = Math.round(w); if (h) this.prefs.h = Math.round(h); this.savePrefs(); });
    const iconBtn = (icon: string, title: string, run: () => void) => {
      const x = document.createElement('button');
      x.type = 'button';
      x.innerHTML = icon;
      x.title = title;
      x.setAttribute('aria-label', title.split(':')[0]);
      x.addEventListener('click', run);
      return x;
    };
    this.followBtn = iconBtn(ICON.link, 'Follow Selection: show whatever structure is selected in the drawing. Turn it off to keep this one in view', () => { this.prefs.follow = !this.prefs.follow; this.savePrefs(); this.showPrefs(); this.onFollow(this.prefs.follow); });
    this.followBtn.className = 'v3d-follow';
    this.compactBtn = iconBtn(ICON.compact, 'Compact View: only the model and its view buttons, without the controls under it', () => this.setCompact(!this.prefs.compact));
    this.compactBtn.className = 'v3d-compact-btn';
    this.warn = iconBtn(WARN_ICON, '', () => this.setCompact(false));
    this.warn.className = 'v3d-warn';
    this.warn.hidden = true;
    this.box.el.querySelector('.fb-pin')!.before(this.followBtn, this.compactBtn);
    const b = this.box.body;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'v3d-canvas';
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', '3-D model. Drag to rotate it, Shift+drag to move it, the wheel to zoom, arrow keys to rotate it in steps.');
    const bar = document.createElement('div');
    bar.className = 'v3d-bar';
    const changed = () => { this.savePrefs(); this.draw(); };
    const style = document.createElement('select');
    style.className = 'v3d-style';
    style.title = 'How the model is drawn';
    style.setAttribute('aria-label', 'Model style');
    for (const [v, l] of [['ball-stick', 'Ball and stick'], ['sticks', 'Sticks'], ['wire', 'Wire'], ['spacefill', 'Space filling']] as const) style.add(new Option(l, v));
    style.addEventListener('change', () => { this.prefs.style = style.value as Style3d; changed(); });
    this.lookFields.push(() => { style.value = this.prefs.style; });
    this.lookBtn = document.createElement('button');
    this.lookBtn.type = 'button';
    this.lookBtn.textContent = 'Appearance ▾';
    this.lookBtn.title = 'Hydrogens, labels, background, carbon color and depth shading';
    this.lookBtn.setAttribute('aria-haspopup', 'dialog');
    this.lookBtn.addEventListener('click', () => this.lookMenu());
    const room = document.createElement('span');
    room.style.flex = '1';
    bar.append(style, this.lookBtn, room);

    // over the model: the view's own buttons, and which of the structures selected this is
    const view = document.createElement('div');
    view.className = 'v3d-view';
    const spin = iconBtn(ICON.spin, 'Spin: rotate the model slowly around and around', () => this.setSpin(!this.spinning));
    spin.setAttribute('aria-pressed', 'false');
    this.spinBtn = spin;
    const best = iconBtn(ICON.best, 'Best View: rotate the model to the clearest view (no overlapping atoms, fewest crossing bonds)', () => {
      if (!this.model) return;
      this.rot = cleanestView(this.base(), this.skeleton(), this.drawn?.() ?? null);
      this.draw();
    });
    view.append(
      iconBtn(ICON.zoomIn, 'Zoom In (+)', () => this.zoomBy(1.2)),
      iconBtn(ICON.zoomOut, 'Zoom Out (−)', () => this.zoomBy(1 / 1.2)),
      iconBtn(ICON.fit, 'Reset View: turned like the drawing, the whole model in view (double-click or Home)', () => { this.reset(); this.draw(); }),
      best, spin,
    );
    this.pager = document.createElement('div');
    this.pager.className = 'v3d-pager';
    this.pager.hidden = true;
    const count = document.createElement('span');
    this.pager.append(iconBtn('‹', 'Previous Structure', () => this.onPage(-1)), count, iconBtn('›', 'Next Structure', () => this.onPage(1)));
    this.say = document.createElement('div');
    this.say.className = 'v3d-say';
    this.say.setAttribute('role', 'status');
    this.say.hidden = true;
    const stage = this.stage = document.createElement('div');
    stage.className = 'v3d-stage';
    stage.append(this.canvas, this.say, this.pager, view, this.warn);

    // the method: Quick, Full Search or xTB Refine, each result kept to go back to
    const methodBar = document.createElement('div');
    methodBar.className = 'v3d-bar v3d-more';
    const seg = document.createElement('span');
    seg.className = 'v3d-seg';
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', 'Method');
    for (const t of TIERS) {
      const x = document.createElement('button');
      x.type = 'button';
      x.textContent = TIER_NAMES[t];
      x.title = TIER_TIPS[t];
      x.dataset.tier = t;
      x.setAttribute('aria-pressed', String(t === 'quick'));
      x.addEventListener('click', () => void this.chooseTier(t));
      seg.append(x);
    }
    this.tierBar = seg;
    // (the built-in 3-D engine on the force field's shapes, or the force field's own)
    this.engineBtn = document.createElement('button');
    this.engineBtn.type = 'button';
    this.engineBtn.className = 'v3d-engine';
    this.engineBtn.textContent = '3-D Engine';
    this.engineBtn.title = 'Optimize the lowest conformers with the built-in 3-D engine, a neural network trained on DFT, and rank them by its energies. Turn it off to see the MMFF94s+ force field\'s own shapes and energies.';
    this.engineBtn.setAttribute('aria-pressed', String(this.prefs.engine));
    this.engineBtn.addEventListener('click', () => {
      this.prefs.engine = !this.prefs.engine;
      this.engineBtn.setAttribute('aria-pressed', String(this.prefs.engine));
      this.savePrefs();
      this.onEngine();
    });
    const spacer = document.createElement('span');
    spacer.style.flex = '1';
    this.exportBtn = document.createElement('button');
    this.exportBtn.type = 'button';
    this.exportBtn.className = 'v3d-export';
    this.exportBtn.textContent = 'Export ▾';
    this.exportBtn.title = 'Input files for Gaussian or ORCA, or every conformer as an XYZ or SD file';
    this.exportBtn.setAttribute('aria-haspopup', 'menu');
    this.exportBtn.addEventListener('click', () => this.exportMenu());
    this.tierInfo = infoIcon('');
    methodBar.append(seg, this.tierInfo, this.engineBtn, spacer);
    // what the chosen method is, and what it found
    this.note = document.createElement('div');
    this.note.className = 'v3d-note';
    this.again = document.createElement('button');
    this.again.type = 'button';
    this.again.className = 'link';
    this.again.textContent = 'Run Again…';
    this.again.addEventListener('click', () => void this.runTier(this.tier));
    // the conformers, lowest energy first
    this.list = document.createElement('div');
    this.list.className = 'v3d-list';
    this.list.tabIndex = 0;
    this.list.setAttribute('role', 'listbox');
    this.list.setAttribute('aria-label', 'Conformers, lowest energy first');
    this.list.addEventListener('keydown', (e) => {
      const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : e.key === 'Home' ? -1e6 : e.key === 'End' ? 1e6 : 0;
      if (!d) return;
      e.preventDefault();
      this.pick(this.conf + d);
    });
    const status = document.createElement('div');
    status.className = 'v3d-bar v3d-status';
    this.info = document.createElement('span');
    this.info.className = 'v3d-info';
    this.stopBtn = document.createElement('button');
    this.stopBtn.type = 'button';
    this.stopBtn.textContent = 'Stop';
    this.stopBtn.hidden = true;
    // (while the 3-D engine works on a new model, Stop keeps the force field's shapes; during a search or xTB run, it stops that)
    this.stopBtn.addEventListener('click', () => { if (this.early && !this.busy) { this.stopBtn.hidden = true; this.onSkip(); return; } this.stopped = true; this.tools?.stop(); });
    this.fold = document.createElement('button');
    this.fold.type = 'button';
    this.fold.className = 'v3d-fold';
    this.fold.textContent = 'Conformers';
    this.fold.title = 'The other shapes of this structure, their energies and populations, and how they are found';
    this.fold.addEventListener('click', () => { this.prefs.conformers = !this.prefs.conformers; this.savePrefs(); this.showPrefs(); });
    status.append(this.fold, this.info, this.stopBtn, this.exportBtn);

    this.placeBtn = document.createElement('button');
    this.placeBtn.type = 'button';
    this.placeBtn.textContent = 'Place on Page';
    this.placeBtn.title = 'Rotate the drawn structure to match this view (undoable); wedges and crossings follow depth. Overlapping atoms are separated with the smallest extra rotation.';
    this.placeBtn.addEventListener('click', () => this.place());
    const copyPic = document.createElement('button');
    copyPic.type = 'button';
    copyPic.textContent = 'Copy Picture';
    copyPic.title = 'Copy this view as a picture (PNG)';
    copyPic.addEventListener('click', () => void this.copyPicture());
    bar.append(copyPic, this.placeBtn);
    this.needModel = [this.placeBtn, copyPic, this.exportBtn];
    bar.classList.add('v3d-controls');
    b.append(stage, bar, status, methodBar, this.note, this.list);
    this.showPrefs();
    this.wire();
    new ResizeObserver(() => this.draw()).observe(this.canvas);
  }

  get open(): boolean {
    return this.box.open;
  }

  /**
   * Show a model; `onPlace` is called with the view when Place on Page is pressed. `drawn` (the
   * drawn atoms' page positions as they are when asked, in molfile order) turns it to start out, and
   * with Reset View, looking like the drawing.
   */
  show(model: Model3d, title: string, onPlace: (v: PlaceView) => void, drawn?: () => ({ x: number; y: number } | null)[], opts: { /** Names the structure, so the methods run on it before are still there. */ key?: string; /** Leave the keyboard in the drawing. */ quiet?: boolean } = {}): void {
    // (the first shape of this same build, already turned and zoomed by hand perhaps: the view is kept)
    const seen = this.early?.run === this.run && this.model ? this.viewCoords() : null;
    this.early = null;
    this.abandon();
    this.hush();
    this.model = model;
    this.onPlace = onPlace;
    this.box.title = title;
    this.conf = 0;
    this.drawn = drawn ?? null;
    this.key = opts.key ?? '';
    const had = this.key ? this.kept.get(this.key) : undefined;
    this.results = had?.results ?? { quick: model };
    this.tier = had?.tier ?? 'quick';
    this.model = this.results[this.tier] ?? model;
    this.keep();
    for (const el of this.tierBar.querySelectorAll<HTMLButtonElement>('[data-tier]')) el.disabled = false;
    this.exportBtn.disabled = false;
    this.again.disabled = false;
    // (the build is done: its Stop, shown while the engine refined it, goes)
    this.stopBtn.hidden = !this.busy;
    if (seen) this.rot = this.turnedLike(seen);
    else this.reset();
    this.appear(opts.quiet);
    for (const x of this.needModel) x.disabled = false;
    this.showTier();
    this.fillList();
    this.pick(0);
    if (!opts.quiet) this.canvas.focus();
  }

  /**
   * Something to show while the model is being built. The number given back is this build's, for
   * `waiting`: what is built is shown only while the window still waits for it.
   */
  showBusy(title: string, quiet = false): number {
    this.abandon();
    this.model = null;
    this.early = null;
    this.marked = new Set();
    // (the last structure's results are not this one's, and its methods and Export can't be used until it is built)
    this.results = {};
    for (const el of this.tierBar.querySelectorAll<HTMLButtonElement>('[data-tier]')) el.disabled = true;
    for (const x of this.needModel) x.disabled = true;
    this.again.disabled = true;
    this.box.title = title;
    this.info.textContent = '';
    this.info.title = '';
    this.stopBtn.hidden = true;
    this.tell('Building the 3-D model…');
    this.list.replaceChildren();
    this.note.textContent = '';
    this.note.hidden = true;
    this.warn.hidden = true;
    this.appear(quiet);
    this.draw();
    return this.run;
  }

  /** Put the window up, or leave it as it stands; `quiet` gives the keyboard back to what had it. */
  private appear(quiet = false): void {
    if (this.box.open) return;
    const was = document.activeElement as HTMLElement | null;
    this.box.show();
    if (this.prefs.docked !== this.box.docked) this.box.dock(this.prefs.docked);
    if (quiet) { if (was && was !== document.body && was.isConnected) was.focus(); else (document.activeElement as HTMLElement | null)?.blur(); }
  }

  /** No model: say why over the empty space, with a button when something can be done about it. */
  showProblem(title: string, text: string, action?: { label: string; run: () => void }): void {
    this.showBusy(title, true);
    this.tell(text, action);
  }

  private tell(text: string, action?: { label: string; run: () => void }): void {
    this.say.replaceChildren(text);
    if (action) {
      const x = document.createElement('button');
      x.type = 'button';
      x.textContent = action.label;
      x.addEventListener('click', action.run);
      this.say.append(x);
    }
    this.say.hidden = false;
  }

  private hush(): void {
    this.say.hidden = true;
  }

  /** The first shape of the build showBusy gave this number, shown while the rest are built. */
  showFirst(build: number, model: Model3d, drawn?: () => ({ x: number; y: number } | null)[]): void {
    if (!this.waiting(build)) return;
    this.model = model;
    this.conf = 0;
    this.drawn = drawn ?? null;
    this.early = { run: build };
    this.hush();
    this.info.textContent = 'Finding other conformers…';
    this.reset();
    this.draw();
  }

  /** What the build showBusy gave this number is doing now, after its first shape (the 3-D engine's progress), with Stop to keep what is shown. */
  buildProgress(build: number, text: string): void {
    if (!this.waiting(build) || this.early?.run !== build) return;
    this.info.textContent = text;
    this.stopBtn.hidden = false;
  }

  /** The turn that shows this conformer as `seen` shows the one before it. */
  private turnedLike(seen: P3[]): M3 {
    const at = this.base(), P: P3[] = [], Q: P3[] = [];
    at.forEach((p, i) => { if (seen[i] && this.model!.atoms[i].z !== 1) { P.push(p); Q.push(seen[i]); } });
    if (P.length < 3) return this.rot;
    const { axis, angle } = hornFit(P, Q);
    return rotation(axis, angle) as M3;
  }

  /** Remember this structure's results (the last dozen structures'). */
  private keep(): void {
    if (!this.key) return;
    this.kept.delete(this.key);
    // (a result the engine was stopped on or failed for is not kept: showing the structure again refines it again)
    const results = Object.fromEntries(Object.entries(this.results).filter(([, m]) => m && !m.transient)) as Partial<Record<Tier, Model3d>>;
    if (!results.quick) return;
    this.kept.set(this.key, { results, tier: results[this.tier] ? this.tier : 'quick' });
    while (this.kept.size > 12) this.kept.delete(this.kept.keys().next().value!);
  }

  /** A search or xTB run is going: what is selected meanwhile doesn't replace it. */
  get working(): boolean {
    return this.busy;
  }

  /** Ring these atoms of the model (those selected in the drawing). */
  mark(atoms: ReadonlySet<number>): void {
    if (atoms.size === this.marked.size && [...atoms].every((i) => this.marked.has(i))) return;
    this.marked = atoms;
    this.draw();
  }

  /** Which of the structures selected this is ("2 of 3"); hidden for one alone. */
  page(at: number, of: number): void {
    this.pager.hidden = of < 2;
    this.pager.querySelector('span')!.textContent = `${at + 1} of ${of}`;
  }

  private dock(on: boolean): void {
    this.prefs.docked = on;
    this.box.dock(on);
    this.savePrefs();
    this.draw();
  }

  /** The controls as the settings have them (read, or imported). */
  showPrefs(): void {
    for (const f of this.lookFields) f();
    this.followBtn.setAttribute('aria-pressed', String(this.prefs.follow));
    this.fold.setAttribute('aria-expanded', String(this.prefs.conformers));
    this.box.el.classList.toggle('v3d-folded', !this.prefs.conformers);
    this.box.el.classList.toggle('v3d-compact', this.prefs.compact);
    this.compactBtn.setAttribute('aria-pressed', String(this.prefs.compact));
    this.least.h = this.prefs.compact ? LEAST_COMPACT_H : LEAST_H;
    this.paper();
    this.box.el.style.width = `${this.prefs.w}px`;
    this.box.el.style.height = `${this.prefs.h}px`;
    if (this.box.open && this.prefs.docked !== this.box.docked) this.box.dock(this.prefs.docked);
    this.draw();
  }

  /** Put the controls under the model away, or bring them back: the window grows or shrinks by their height, so the model stays as it is. */
  private setCompact(on: boolean): void {
    this.closeMenu?.();
    const el = this.box.el, tall = el.offsetHeight;
    // (all but the model, measured with room for everything: in a low window the rows run past its
    // foot. Without the line a running search adds, which goes when it ends)
    const rows = () => {
      const was = el.style.height, busy = el.classList.contains('v3d-busy');
      el.style.height = el.style.maxHeight = '2000px';
      el.classList.remove('v3d-busy');
      const n = el.offsetHeight - this.stage.offsetHeight;
      el.style.height = was;
      el.style.maxHeight = '';
      el.classList.toggle('v3d-busy', busy);
      return n;
    };
    const before = this.box.docked ? 0 : rows();
    this.prefs.compact = on;
    this.showPrefs();
    if (tall && !this.box.docked) {
      this.prefs.h = Math.max(this.least.h, Math.round(tall + rows() - before));
      el.style.height = `${this.prefs.h}px`;
      // (near the foot of the window it moves up, so the controls that come back can be reached)
      const r = el.getBoundingClientRect();
      this.box.moveTo(r.left, Math.min(r.top, windowFoot() - this.prefs.h - 8));
      this.draw();
    }
    this.savePrefs();
  }

  /** The background, and words on it that can be read. */
  private paper(): void {
    this.canvas.style.background = BACKGROUNDS[this.prefs.background];
    this.box.el.classList.toggle('v3d-dark', this.prefs.background === 'black');
  }

  private zoomBy(k: number): void {
    this.zoom = Math.max(0.2, Math.min(8, this.zoom * k));
    this.draw();
  }

  /** Whether the window still waits for the build showBusy gave this number: not once it is closed, or shows another structure. */
  waiting(build: number): boolean {
    return this.open && build === this.run;
  }

  close(): void {
    this.box.close();
  }

  /** Start or stop the spinning, and show it on the Spin button. */
  private setSpin(on: boolean): void {
    this.spinning = on;
    this.spinBtn.setAttribute('aria-pressed', String(on));
    if (on) this.tick();
  }

  /**
   * Another structure (or none): a search or xTB run still going is stopped, and what it finds is
   * not shown, as it is of the structure that was showing before.
   */
  private abandon(): void {
    this.run++;
    if (this.busy) { this.stopped = true; this.tools?.stop(); this.setBusy(false); }
  }

  private drawn: (() => ({ x: number; y: number } | null)[]) | null = null;

  private reset(): void {
    this.rot = this.model ? this.facing() : ident();
    this.zoom = 1;
    this.pan = { x: 0, y: 0 };
  }

  private pick(k: number): void {
    const m = this.model;
    if (!m) return;
    this.conf = Math.max(0, Math.min(k, m.conformers.length - 1));
    const n = m.conformers.length, c = m.conformers[this.conf], e = c.energy;
    const method = m.method ?? 'MMFF94s+';
    this.info.textContent = `${n} conformer${n === 1 ? '' : 's'} · ${method}${m.starts ? ` · from ${m.starts} starts` : ''}`;
    this.info.title = conformerTip(method, e, m.conformers[0]?.energy ?? null);
    for (const [i, row] of [...this.list.querySelectorAll('tbody tr')].entries()) {
      row.classList.toggle('sel', i === this.conf);
      row.setAttribute('aria-selected', String(i === this.conf));
      if (i === this.conf) (row as HTMLElement).scrollIntoView?.({ block: 'nearest' });
    }
    this.draw();
  }

  /** The table of conformers: rank, energy above the lowest, population. */
  private fillList(): void {
    const m = this.model;
    this.list.replaceChildren();
    if (!m) return;
    const e0 = finiteEnergy(m.conformers[0]?.energy);
    const unit = conformerEnergyUnit();
    const table = document.createElement('table');
    table.innerHTML = `<thead><tr><th>#</th><th>ΔE (${unit})</th><th>Population</th></tr></thead>`;
    const body = document.createElement('tbody');
    m.conformers.forEach((c, i) => {
      const tr = document.createElement('tr');
      tr.setAttribute('role', 'option');
      const e = finiteEnergy(c.energy), de = e !== null && e0 !== null ? e - e0 : null;
      const pop = c.population === undefined ? '' : c.population >= 0.995 ? '>99%' : c.population < 0.005 ? '<1%' : `${Math.round(c.population * 100)}%`;
      for (const t of [String(i + 1), de === null ? '' : `${i ? '+' : ''}${fromKcal(de, unit).toFixed(2)}`, pop]) { const td = document.createElement('td'); td.textContent = t; tr.append(td); }
      if ((c.degeneracy ?? 1) > 1) tr.title = `Has ${c.degeneracy} equivalent forms (mirror images, or equivalent atoms swapped), counted in its population`;
      tr.addEventListener('click', () => this.pick(i));
      body.append(tr);
    });
    table.append(body);
    this.list.append(table);
  }

  /** The method switch and its note: what the chosen method is, and what it found. */
  private showTier(): void {
    for (const x of this.tierBar.querySelectorAll<HTMLButtonElement>('[data-tier]')) x.setAttribute('aria-pressed', String(x.dataset.tier === this.tier));
    const m = this.results[this.tier];
    const n = m?.conformers.length ?? 0;
    // what the method does is help, behind the "i"; the line under the switch only says what it found
    const engine = ' With 3-D Engine on, the lowest 10 are then optimized by the built-in 3-D engine, a neural network trained on DFT, and ranked by its energies; turn it off for the force field\'s own shapes and energies.';
    setInfo(this.tierInfo, this.tier === 'quick' ? `Quick: about a dozen likely shapes, each relaxed with the MMFF94s+ force field. Fast, but it can miss shapes: try Full Search.${engine}`
      : this.tier === 'search' ? `Full Search: hundreds of starting shapes, each relaxed with MMFF94s+, duplicates removed.${engine}`
      : 'xTB Refine: re-optimizes the lowest few with GFN2-xTB, a fast quantum-chemical method (or, with "Optimize each conformer" cleared, only calculates their energies), using the xtb program on this computer (desktop app only), and ranks them again.');
    const text = this.tier === 'search' ? (m ? `${n} distinct conformer${n === 1 ? '' : 's'} from ${m.starts} starting shapes.` : '')
      : this.tier === 'xtb' ? (m ? xtbFoundText(n, m.method ?? 'GFN2-xTB') : this.tools?.xtb ? '' : 'xTB Refine needs the desktop app.')
      : '';
    // (the generator knows no metal's geometry: cis- and trans-PtCl2(NH3)2 come out alike)
    const rough = m?.atoms.some((a) => COMPLEX_METAL(a.z)) ? 'Geometry at the metal is approximate and doesn\'t show cis or trans.' : '';
    const hand = m?.otherHand ? OTHER_HAND : '';
    this.note.textContent = [text, rough, hand, m?.unrefined].filter(Boolean).map((t) => t + ' ').join('');
    if (m && this.tier !== 'quick') this.note.append(this.again);
    this.note.hidden = !this.note.childNodes.length;
    const caution = [m?.method === NOT_RELAXED ? UNRELAXED : '', rough, hand, m?.unrefined].filter(Boolean).join(' ');
    this.warn.hidden = !caution;
    this.warn.title = caution && `${caution} Click to leave Compact View.`;
    this.warn.setAttribute('aria-label', caution);
  }

  /** The turn that makes the model look most like the drawing (or no turn, without one). */
  private facing(): M3 {
    const d = this.drawn?.();
    if (!d) return ident();
    this.rot = ident();
    const v = this.viewCoords();
    const P: [number, number, number][] = [], Q: [number, number, number][] = [];
    d.forEach((p, i) => { if (p && v[i]) { P.push(v[i]); Q.push([p.x, -p.y, 0]); } });
    if (P.length < 3) return ident();
    const { axis, angle } = hornFit(P, Q);
    return rotation(axis, angle) as M3;
  }

  /** The current conformer's atom positions, centred, in Å. */
  private coords(): [number, number, number][] {
    const m = this.model!;
    const xyz = m.conformers[this.conf].xyz;
    const pts: [number, number, number][] = [];
    for (let i = 0; i < m.atoms.length; i++) pts.push([xyz[3 * i], xyz[3 * i + 1], xyz[3 * i + 2]]);
    const heavy = pts.filter((_, i) => m.atoms[i].z !== 1);
    const c = (heavy.length ? heavy : pts).reduce((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]], [0, 0, 0]).map((v) => v / (heavy.length || pts.length));
    return pts.map((p) => [p[0] - c[0], p[1] - c[1], p[2] - c[2]]);
  }

  /** The positions before any turn: x right, y up, z towards the reader (OpenChemLib's y runs down the page, as the drawing's does). */
  private base(): P3[] {
    return this.coords().map(([x, y, z]) => [x, -y, -z]);
  }

  /** Positions as seen: turned by the view (x right, y up, z towards the reader). */
  private viewCoords(): P3[] {
    const r = this.rot;
    return this.base().map(([x, y, z]) => [r[0] * x + r[1] * y + r[2] * z, r[3] * x + r[4] * y + r[5] * z, r[6] * x + r[7] * y + r[8] * z]);
  }

  private skeleton() {
    const m = this.model!;
    return skeleton(m.atoms.map((a) => a.z), m.bonds, this.base());
  }

  /**
   * Place on Page. From most angles some atoms would land on top of others (or on a bond) in the
   * flat drawing, which tangles it, so the model is first turned the least it takes to keep them
   * apart (up to 45°), or to the cleanest view when no view that near will do.
   */
  private place(): void {
    if (!this.onPlace || !this.model) return;
    const base = this.base(), sk = this.skeleton();
    const near = cleanerNearby(base, this.rot, sk, 45);
    if (!near) {
      this.rot = cleanestView(base, sk, this.drawn?.() ?? null);
      this.flash('From this angle atoms would land on top of each other, so the model was rotated to its cleanest view first.');
    } else if (near.deg) {
      this.rot = near.rot;
      this.flash(`Rotated the model ${near.deg}° first, so no atoms land on top of each other.`);
    }
    this.draw();
    this.onPlace({ view: this.viewCoords() });
  }

  private wire(): void {
    const c = this.canvas;
    let last: { x: number; y: number } | null = null;
    let moving = false;
    // (two fingers: pinch to zoom, and move the model with them)
    const down = new Map<number, { x: number; y: number }>();
    let pinch: { d: number; x: number; y: number } | null = null, pressed: { x: number; y: number } | null = null;
    const fingers = () => { const [p, q] = [...down.values()]; return { d: Math.hypot(p.x - q.x, p.y - q.y) || 1, x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }; };
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      down.set(e.pointerId, { x: e.clientX, y: e.clientY });
      pinch = down.size === 2 ? fingers() : null;
      pressed = down.size === 1 && e.button === 0 ? { x: e.clientX, y: e.clientY } : null;
      last = { x: e.clientX, y: e.clientY };
      moving = e.shiftKey || e.button === 2;
      this.setSpin(false);
    });
    c.addEventListener('pointermove', (e) => {
      if (!last) return;
      if (down.has(e.pointerId)) down.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch) {
        if (down.size !== 2) return;
        const now = fingers();
        this.pan.x += now.x - pinch.x;
        this.pan.y += now.y - pinch.y;
        this.zoomBy(now.d / pinch.d);
        pinch = now;
        return;
      }
      // (a click that slips a pixel or two is still a click)
      if (pressed) { if (Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) < 4) return; pressed = null; }
      const dx = e.clientX - last.x, dy = e.clientY - last.y;
      last = { x: e.clientX, y: e.clientY };
      if (moving) { this.pan.x += dx; this.pan.y += dy; }
      else this.turn(dx, dy);
      this.draw();
    });
    const up = (e: PointerEvent) => {
      down.delete(e.pointerId);
      // (one finger left of two: it waits for the other, or to be lifted, rather than turning the model with a jump)
      if (down.size) return;
      last = null;
      pinch = null;
    };
    c.addEventListener('pointerup', (e) => {
      if (pressed) this.clickAt(e);
      pressed = null;
      up(e);
    });
    c.addEventListener('pointercancel', up);
    // (the window closed in the middle of a drag: no finger is left down)
    c.addEventListener('lostpointercapture', up);
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoomBy(wheelFactor(e));
    }, { passive: false });
    c.addEventListener('dblclick', () => { this.reset(); this.draw(); });
    c.title = 'Drag to rotate, Shift+drag to move, wheel to zoom, click an atom to select it in the drawing, double-click to reset the view';
    c.addEventListener('keydown', (e) => {
      const step = 18;
      if (e.key === 'ArrowLeft') this.turn(-step, 0);
      else if (e.key === 'ArrowRight') this.turn(step, 0);
      else if (e.key === 'ArrowUp') this.turn(0, -step);
      else if (e.key === 'ArrowDown') this.turn(0, step);
      else if (e.key === '+' || e.key === '=') this.zoom = Math.min(8, this.zoom * 1.2);
      else if (e.key === '-') this.zoom = Math.max(0.2, this.zoom / 1.2);
      else if (e.key === 'Home') this.reset();
      else return;
      e.preventDefault();
      this.draw();
    });
  }

  /** Select in the drawing the atom clicked (for a hydrogen that isn't drawn, the atom it is on). */
  private clickAt(e: PointerEvent): void {
    const m = this.model;
    if (!m) return;
    const b = this.canvas.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
    const hit = this.spots.filter((s) => Math.hypot(s.x - x, s.y - y) <= Math.max(s.r, 7)).sort((p, q) => q.z - p.z)[0];
    if (!hit) return;
    const bond = m.atoms[hit.i].z === 1 && !this.drawn?.()[hit.i] ? m.bonds.find((k) => k.a === hit.i || k.b === hit.i) : undefined;
    this.onPickAtom(bond ? (bond.a === hit.i ? bond.b : bond.a) : hit.i, e.shiftKey || e.ctrlKey || e.metaKey);
  }

  /** Turn by a drag of (dx, dy) screen pixels: about the axis at right angles to it. */
  private turn(dx: number, dy: number): void {
    const len = Math.hypot(dx, dy);
    if (!len) return;
    // screen y runs down; the view's y runs up
    this.rot = mul(axisTurn(dy / len, dx / len, 0, len * 0.01), this.rot);
  }

  private tick(): void {
    if (!this.spinning || !this.open) return;
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => {
      this.rot = mul(axisTurn(0, 1, 0, 0.012), this.rot);
      this.draw();
      this.tick();
    });
  }

  /** Draw again with the depth shading setting as it now is (Format ▸ Rotate and Flip ▸ Depth Shading changed). */
  redraw(): void {
    this.fog = depthShadePrefs.on;
    this.draw();
  }

  /** Draw the model, back to front. */
  draw(ctx2?: CanvasRenderingContext2D, size?: { w: number; h: number; /** Pixels in each of the window's (a picture made larger than the window has its lines and letters larger too). */ k?: number }): void {
    const c = this.canvas;
    const w = size?.w ?? c.clientWidth, h = size?.h ?? c.clientHeight;
    const k = size?.k ?? 1;
    if (!w || !h) return;
    const dpr = size ? 1 : window.devicePixelRatio || 1;
    if (!size && (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr))) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const ctx = ctx2 ?? c.getContext('2d');
    if (!ctx) return;
    const css = getComputedStyle(this.box.el);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const background = BACKGROUNDS[this.prefs.background], dark = this.prefs.background === 'black';
    const colourOf = (z: number) => (z === 6 ? this.prefs.carbon : CPK[z] ?? '#b0b8c8');
    // (a bond in a color hardly seen on the background, a hydrogen's white on white, has an edge)
    const edgeOf = (colour: string) => (contrastRatio(colour, background) < 1.2 ? (dark ? '#8a94a3' : '#7d8794') : null);
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, w, h);
    const m = this.model;
    if (!m) return;
    const pts = this.viewCoords();
    const shown = this.shownAtoms(m);
    const radius = Math.max(2, ...pts.filter((_, i) => shown[i]).map(([x, y]) => Math.hypot(x, y)));
    const scale = (Math.min(w, h) / 2 / (radius + 1.6)) * this.zoom;
    // (the camera stands off by the whole model's radius, depth included: by the width seen alone, a long
    // molecule seen end-on reached past the camera)
    const deep = Math.max(radius, ...pts.filter((_, i) => shown[i]).map(([x, y, z]) => Math.hypot(x, y, z)));
    const cam = (deep + 1.6) * 6;
    // a little perspective: nearer atoms a little larger
    const proj = (p: [number, number, number]) => {
      const f = cam / (cam - p[2]);
      return { x: w / 2 + this.pan.x + p[0] * scale * f, y: h / 2 + this.pan.y - p[1] * scale * f, f };
    };
    const P = pts.map(proj);
    type Item = { z: number; draw: () => void };
    const items: Item[] = [];
    const ballR = (z: number) => {
      if (this.style === 'spacefill') return (VDW[z] ?? 2.0) * scale;
      if (this.style === 'ball-stick') return (z === 1 ? 0.22 : 0.18 + 0.38 * (COV[z] ?? 1.3)) * scale;
      if (this.style === 'sticks') return 0.14 * scale;
      return 0;
    };
    const stickW = this.style === 'wire' ? 1.5 * k : this.style === 'sticks' ? 0.28 * scale : 0.12 * scale;
    if (this.style !== 'spacefill') {
      // each half-bond starts where it leaves its atom's ball (not at the ball's centre, where it
      // would be drawn over the ball), and is put in depth order by its own middle
      const halfW = stickW / 2 / scale;
      const leave = (z: number) => { const r = ballR(z) / scale; return r > halfW ? Math.sqrt(r * r - halfW * halfW) * 0.98 : 0; };
      for (const b of m.bonds) {
        if (!shown[b.a] || !shown[b.b]) continue;
        const A = pts[b.a], B = pts[b.b];
        const d = Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]) || 1;
        const u = [(B[0] - A[0]) / d, (B[1] - A[1]) / d, (B[2] - A[2]) / d];
        const M: [number, number, number] = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2];
        const p = P[b.a], q = P[b.b];
        const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
        const nx = -(q.y - p.y) / len, ny = (q.x - p.x) / len;
        // (a coordination bond to a metal has order 0 in the model: one line, as in the other styles)
        const lines = this.style === 'ball-stick' && !b.aromatic ? Math.max(1, Math.min(3, b.order)) : 1;
        const gap = Math.min(stickW * 1.3, 0.16 * scale);
        for (const [atom, sign] of [[b.a, 1], [b.b, -1]] as const) {
          const C = pts[atom], r = Math.min(leave(m.atoms[atom].z), d / 2 - 0.01);
          const S: [number, number, number] = [C[0] + sign * u[0] * r, C[1] + sign * u[1] * r, C[2] + sign * u[2] * r];
          if (Math.hypot(M[0] - S[0], M[1] - S[1], M[2] - S[2]) < 0.02) continue;
          const from = proj(S), to = proj(M);
          items.push({
            z: (S[2] + M[2]) / 2,
            draw: () => {
              const colour = colourOf(m.atoms[atom].z), edge = edgeOf(colour);
              for (const pass of edge ? [edge, colour] : [colour]) {
                ctx.strokeStyle = pass;
                // a flat end at the ball, a round one where the two halves meet
                ctx.lineCap = r > 0 || pass === edge ? 'butt' : 'round';
                for (let j = 0; j < lines; j++) {
                  const o = (j - (lines - 1) / 2) * gap * 1.6;
                  ctx.lineWidth = (lines > 1 ? stickW * 0.6 : stickW) + (pass === edge ? 1.6 * k : 0);
                  ctx.beginPath();
                  ctx.moveTo(from.x + nx * o, from.y + ny * o);
                  ctx.lineTo(to.x + nx * o, to.y + ny * o);
                  ctx.stroke();
                }
              }
            },
          });
        }
      }
    }
    if (this.style !== 'wire') {
      m.atoms.forEach((a, i) => {
        if (!shown[i]) return;
        const r = ballR(a.z) * P[i].f;
        items.push({
          z: pts[i][2],
          draw: () => {
            const { x, y } = P[i];
            const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
            g.addColorStop(0, '#ffffff');
            g.addColorStop(0.35, colourOf(a.z));
            g.addColorStop(1, shade(colourOf(a.z), 0.45));
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();
            if (a.z === 1 || a.z === 6) { ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 0.6 * k; ctx.stroke(); }
          },
        });
      });
    }
    items.sort((p, q) => p.z - q.z);
    // depth shading: things further back fade into the background, as far as the far colour is from the near one
    const zs = items.map((it) => it.z), zlo = Math.min(...zs), zhi = Math.max(...zs);
    const fade = this.fog && zhi - zlo > 0.5 ? fadeAmount() : 0;
    for (const it of items) {
      if (fade) {
        const t = (zhi - it.z) / (zhi - zlo);
        ctx.globalAlpha = 1 - fade * (depthShadePrefs.curve === 'eased' ? t * t * (3 - 2 * t) : t);
      }
      it.draw();
    }
    ctx.globalAlpha = 1;
    // (the picture copied has the same rings: they say which atoms are meant)
    if (this.prefs.mark && this.marked.size) {
      ctx.strokeStyle = MARK[this.prefs.background];
      ctx.lineWidth = 2 * k;
      for (const i of this.marked) {
        if (!shown[i]) continue;
        ctx.beginPath();
        ctx.arc(P[i].x, P[i].y, Math.max(6 * k, ballR(m.atoms[i].z) * P[i].f + 3 * k), 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    if (!size) this.spots = m.atoms.flatMap((a, i) => (shown[i] ? [{ i, x: P[i].x, y: P[i].y, r: ballR(a.z) * P[i].f, z: pts[i][2] }] : []));
    const labels = this.prefs.labels !== 'auto' ? this.prefs.labels : this.style === 'wire' ? 'hetero' : 'none';
    if (labels !== 'none') {
      ctx.font = `600 ${Math.max(10 * k, Math.min(16 * k, 0.5 * scale))}px ${css.getPropertyValue('--ui-font') || 'sans-serif'}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      m.atoms.forEach((a, i) => {
        if (!shown[i] || (labels === 'hetero' && (a.z === 6 || a.z === 1))) return;
        const t = (SYMBOLS[a.z] ?? '?') + (a.charge ? (Math.abs(a.charge) > 1 ? Math.abs(a.charge) : '') + (a.charge > 0 ? '+' : '−') : '');
        ctx.lineWidth = 3 * k;
        ctx.strokeStyle = background;
        ctx.strokeText(t, P[i].x, P[i].y);
        ctx.fillStyle = dark ? '#f2f4f8' : '#1d2330';
        ctx.fillText(t, P[i].x, P[i].y);
      });
    }
  }

  private async copyPicture(): Promise<void> {
    const w = this.canvas.clientWidth * 3, h = this.canvas.clientHeight * 3;
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const ctx = off.getContext('2d');
    if (!ctx) return;
    // three times the window's size, for slides and print
    const p = { ...this.pan };
    this.pan = { x: p.x * 3, y: p.y * 3 };
    try { this.draw(ctx, { w, h, k: 3 }); } finally { this.pan = p; }
    // (the PNG goes in as a promise, so the clipboard is asked while the click still counts: Safari and
    // the macOS app insist on this)
    const png = new Promise<Blob>((resolve, reject) => off.toBlob((b) => (b ? resolve(b) : reject(new Error('no picture'))), 'image/png'));
    try {
      this.flash(await writePicture(png) ?? 'Copied the 3-D view as a picture.');
    } catch {
      this.flash('Could not copy the picture here. Take a screenshot instead.');
    }
  }

  /** While a method runs: the switch and Export off, Stop on, the progress shown. */
  private setBusy(on: boolean, text = ''): void {
    this.busy = on;
    this.box.el.classList.toggle('v3d-busy', on);
    for (const el of this.tierBar.querySelectorAll<HTMLButtonElement>('[data-tier]')) el.disabled = on;
    this.exportBtn.disabled = on || !this.model;
    this.again.disabled = on;
    this.stopBtn.hidden = !on;
    if (on) { this.stopped = false; this.info.textContent = text; }
    else { if (this.model) this.pick(this.conf); this.onIdle(); }
  }

  private replaceModel(m: Model3d, tier: Tier): void {
    this.results[tier] = m;
    this.tier = tier;
    this.model = m;
    this.conf = 0;
    this.keep();
    this.showTier();
    this.fillList();
    this.pick(0);
  }

  /** A method chosen on the switch: its result if it has one, otherwise it is run. */
  private async chooseTier(t: Tier): Promise<void> {
    if (this.busy || !this.model) return;
    const got = this.results[t];
    if (got) {
      this.tier = t;
      this.model = got;
      this.conf = 0;
      this.keep();
      this.showTier();
      this.fillList();
      this.pick(0);
      return;
    }
    await this.runTier(t);
  }

  /** Whether another structure took the model's place since `run` (the window followed the selection while a dialog was open): said, as what was asked was for the one before. */
  private replaced(run: number): boolean {
    if (run === this.run) return false;
    this.flash('The model in the window changed while this was open, so nothing was run. Choose the command again.');
    return true;
  }

  private async runTier(t: Tier): Promise<void> {
    if (this.busy) return;
    if (t === 'search') await this.searchConformers();
    else if (t === 'xtb') await this.refineXtb();
  }

  /** Which atoms are drawn: the hydrogens as Appearance has them. */
  private shownAtoms(m: Model3d): boolean[] {
    const how = this.prefs.hydrogens;
    if (how === 'all') return m.atoms.map(() => true);
    // (H2 and a lone hydride have nothing but hydrogens: they are always shown)
    const lone = m.atoms.every((a) => a.z === 1);
    const polar = new Set<number>();
    if (how === 'polar') for (const b of m.bonds) for (const [h, x] of [[b.a, b.b], [b.b, b.a]]) if (m.atoms[h].z === 1 && m.atoms[x].z !== 6) polar.add(h);
    return m.atoms.map((a, i) => lone || a.z !== 1 || polar.has(i));
  }

  /** Put a list up under `button` (again: takes it down); Esc, a click elsewhere and closing the window take it down too. */
  private drop(button: HTMLButtonElement, menu: HTMLElement): void {
    popupHost(button).append(menu);
    const r = button.getBoundingClientRect(), mr = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(r.right - mr.width, innerWidth - mr.width - 4))}px`;
    menu.style.top = `${r.bottom + mr.height + 4 < innerHeight ? r.bottom + 2 : Math.max(4, r.top - mr.height - 2)}px`;
    button.setAttribute('aria-expanded', 'true');
    const close = () => { menu.remove(); button.removeAttribute('aria-expanded'); document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', esc, true); if (this.closeMenu === close) this.closeMenu = null; };
    this.closeMenu = close;
    const away = (e: Event) => { if (!menu.contains(e.target as Node) && !button.contains(e.target as Node)) close(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !keyForWindowOver(e, menu)) { e.preventDefault(); e.stopPropagation(); close(); button.focus(); } };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', esc, true);
    menu.querySelector<HTMLElement>('button:not(:disabled), select')?.focus();
  }

  /** Appearance ▾: what is drawn and in which colors. */
  private lookMenu(): void {
    if (this.closeMenu) { this.closeMenu(); return; }
    const p = this.prefs, menu = document.createElement('div');
    menu.className = 'menu popup-menu v3d-look';
    menu.setAttribute('role', 'dialog');
    menu.setAttribute('aria-label', 'Appearance');
    const changed = () => { this.paper(); this.savePrefs(); this.draw(); };
    const field = (label: string, el: HTMLElement) => { const l = document.createElement('label'); const t = document.createElement('span'); t.textContent = label; l.append(t, el); menu.append(l); };
    const choose = <T extends string>(label: string, now: T, of: [T, string][], set: (v: T) => void) => {
      const s = document.createElement('select');
      for (const [v, text] of of) s.add(new Option(text, v));
      s.value = now;
      s.addEventListener('change', () => { set(s.value as T); changed(); });
      field(label, s);
    };
    const check = (label: string, title: string, on: boolean, set: (v: boolean) => void) => {
      const l = document.createElement('label'), c = document.createElement('input');
      l.className = 'check';
      l.title = title;
      c.type = 'checkbox';
      c.checked = on;
      c.addEventListener('change', () => { set(c.checked); changed(); });
      l.append(c, label);
      menu.append(l);
    };
    choose('Hydrogens', p.hydrogens, [['all', 'All'], ['polar', 'On Heteroatoms'], ['none', 'None']], (v) => { p.hydrogens = v; });
    choose('Labels', p.labels, [['auto', 'Automatic'], ['none', 'None'], ['hetero', 'Heteroatoms'], ['all', 'All Atoms']], (v) => { p.labels = v; });
    choose('Background', p.background, [['gray', 'Light Gray'], ['white', 'White'], ['black', 'Black']], (v) => { p.background = v; });
    const carbon = document.createElement('input');
    carbon.type = 'color';
    carbon.value = p.carbon;
    carbon.addEventListener('input', () => { p.carbon = carbon.value; this.draw(); });
    carbon.addEventListener('change', changed);
    field('Carbon Color', carbon);
    check('Depth Shading', 'The back of the model fades, as Format ▸ Rotate and Flip ▸ Depth Shading fades structures on the page', this.fog, (v) => { this.fog = v; });
    check('Mark Selected Atoms', 'Ring the atoms selected in the drawing, when only part of the structure is selected', p.mark, (v) => { p.mark = v; });
    this.drop(this.lookBtn, menu);
  }

  /** Export ▾: the conformer as a molfile, Gaussian/ORCA input, or every conformer as an XYZ or SD file. */
  private exportMenu(): void {
    const t = this.tools, m = this.model;
    // (Export ▾ pressed again while its menu is open closes it, as a menu button does; closed
    // properly, which also takes its listeners off the page)
    if (this.closeMenu) { this.closeMenu(); return; }
    document.querySelector('.v3d-menu')?.remove();
    const menu = document.createElement('div');
    menu.className = 'menu popup-menu v3d-menu';
    menu.setAttribute('role', 'menu');
    const item = (label: string, run: () => void, on = true, title = '') => {
      const x = document.createElement('button');
      x.type = 'button';
      x.setAttribute('role', 'menuitem');
      x.textContent = label;
      x.title = title;
      x.disabled = !on;
      x.addEventListener('click', () => { this.closeMenu?.(); run(); });
      menu.append(x);
    };
    item('Gaussian/ORCA Input…', () => void this.exportQm(), !!t && !!m);
    item('XYZ File, All Conformers…', () => void this.exportAll('xyz'), !!t && !!m);
    item('SD File, All Conformers…', () => void this.exportAll('sdf'), !!t && !!m);
    item('Copy MOL', () => void this.copyMol(), !!m, 'Copy this conformer as a 3-D molfile (with hydrogens), for Chem3D, Avogadro, PyMOL or a calculation');
    this.drop(this.exportBtn, menu);
  }

  /** Every conformer listed, in one multi-structure XYZ or SD file (energies in the comment line or a data field). */
  private async exportAll(kind: 'xyz' | 'sdf'): Promise<void> {
    const t = this.tools, m = this.model;
    if (!t || !m) return;
    const base = trimChars((this.box.title || 'conformers').replace(/[^\w-]+/g, '_'), '_') || 'conformers';
    const e0 = finiteEnergy(m.conformers[0]?.energy);
    const method = m.method ?? 'MMFF94s+';
    const de = (i: number) => { const e = finiteEnergy(m.conformers[i].energy); return e !== null && e0 !== null ? (e - e0).toFixed(3) : ''; };
    const text = m.conformers.map((_, i) => kind === 'xyz'
      ? xyzFile(m, i, `${base} conformer ${i + 1}${de(i) ? ` dE=${de(i)} kcal/mol` : ''} ${method}`)
      : `${molfile3d(m, i, `${base} conformer ${i + 1}`).replace(/M {2}END\n$/, 'M  END\n')}${de(i) ? `> <dE (kcal/mol)>\n${de(i)}\n\n` : ''}> <Method>\n${method}\n\n$$$$\n`).join('');
    await t.saveFiles([{ name: `${base}_conformers.${kind}`, text }], kind);
  }

  /** Search Conformers…: settings, then the search in the background with its progress. */
  private async searchConformers(): Promise<void> {
    const t = this.tools;
    if (!t || !this.model) return;
    // (the window shown in the unit energies are shown in; left as shown, it is the default itself)
    const unit = conformerEnergyUnit(), asShown = (kcal: number) => String(Math.round(fromKcal(kcal, unit) * 10) / 10);
    const run = this.run, got = await ask('Full Search', [
      { name: 'starts', label: 'Starting conformers', value: String(DEFAULT_SEARCH.starts), type: 'number', help: 'More finds more conformers but takes longer (each is relaxed with MMFF94s+).' },
      { name: 'window', label: 'Energy window', value: asShown(DEFAULT_SEARCH.window), type: 'number', unit, help: 'Conformers more than this above the lowest are discarded.' },
      { name: 'rmsd', label: 'Duplicate threshold (RMSD)', value: String(DEFAULT_SEARCH.rmsd), type: 'number', unit: 'Å', help: 'Heavy atoms, after fitting one onto the other.' },
    ], { ok: 'Search' });
    if (!got || this.replaced(run)) return;
    const num = (v: string, d: number, lo: number, hi: number) => { const x = parseFloat(v); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
    const opts = { starts: Math.round(num(got.starts, DEFAULT_SEARCH.starts, 10, 2000)), window: got.window === asShown(DEFAULT_SEARCH.window) ? DEFAULT_SEARCH.window : num(String(parseFloat(got.window) / fromKcal(1, unit)), DEFAULT_SEARCH.window, 0.5, 50), rmsd: num(got.rmsd, DEFAULT_SEARCH.rmsd, 0.05, 2) };
    this.setBusy(true, `Searching… 0 of ${opts.starts}`);
    try {
      const m = await t.search(opts, (done, total, what) => { if (this.busy && run === this.run) this.info.textContent = what ?? `Searching… ${done} of ${total}`; });
      if (run !== this.run) return;
      this.replaceModel(m, 'search');
      this.flash(m.method === ENGINE_NAME ? `Found conformers within ${asShown(opts.window)} ${unit} from ${m.starts} starting points; the 3-D engine optimized the lowest ${m.conformers.length === 1 ? 'one' : m.conformers.length}.` : `Found ${m.conformers.length} conformer${m.conformers.length === 1 ? '' : 's'} within ${asShown(opts.window)} ${unit} from ${m.starts} starting points.`);
    } catch (e) {
      if (run === this.run) this.flash(this.stopped ? 'Search stopped.' : (e as Error).message);
    } finally {
      if (run === this.run) this.setBusy(false);
    }
  }

  /** Refine with xTB…: the program, solvent and how many, then each conformer through xtb. */
  private async refineXtb(): Promise<void> {
    // refined from the force-field conformers (Full Search's if it has run), not from xTB's own
    const t = this.tools, m = this.tier === 'xtb' ? (this.results.search ?? this.results.quick ?? this.model) : this.model;
    if (!t || !m) return;
    if (!t.xtb) {
      this.flash('xTB runs in the desktop app, which starts the xtb program installed on your computer. Use Export ▸ Gaussian/ORCA Input… here instead.');
      return;
    }
    const p = t.prefs.xtb;
    // (a molecule with few conformers is offered fewer, but the saved number is the person's own)
    const shown = Math.min(p.count, m.conformers.length);
    // (the multiplicity the last xTB Refine ran at is offered, as the force-field conformers refined
    // from don't carry it, else the model's own: 3 for a drawn triplet carbene, or the lowest for the electron count)
    const kept = this.results.xtb && chargeAndMultiplicity(this.results.xtb).multiplicity;
    const spun = kept !== undefined ? { ...m, multiplicity: kept } : m;
    const { multiplicity: own } = chargeAndMultiplicity(spun);
    const run = this.run, got = await ask('xTB Refine', [
      { name: 'exe', label: 'xtb program', value: p.exe, type: 'text', placeholder: 'xtb', help: '"xtb" finds it on your PATH; otherwise the full path to xtb (xtb.exe on Windows). Install it from conda-forge (conda install -c conda-forge xtb) or github.com/grimme-lab/xtb/releases. xtb is free software (LGPL 3.0).' },
      { name: 'solvent', label: 'Solvent (ALPB)', value: p.solvent, options: [{ value: '', label: 'Gas phase' }, ...XTB_SOLVENTS.map((s) => ({ value: s, label: s }))] },
      { name: 'mult', label: 'Multiplicity', value: String(own), type: 'number', help: 'Spin multiplicity (2S + 1): 1 for a closed shell, 2 for a radical, 3 for a triplet. It starts as the one these conformers were refined at, 3 for a carbene drawn as a triplet, or the lowest one for the number of electrons.' },
      { name: 'opt', label: 'Optimize each conformer (otherwise energies only)', value: String(p.opt), type: 'checkbox' },
      { name: 'count', label: 'Lowest conformers to refine', value: String(shown), type: 'number', help: `Of the ${m.conformers.length} shown. Each takes seconds to minutes, depending on its size.` },
    ], { ok: 'Refine', note: 'Runs on this computer: nothing is sent anywhere.' });
    if (!got || this.replaced(run)) return;
    const typed = parseFloat(got.count);
    // a number typed (0 too: at least 1) is the one wanted; one left as offered keeps the saved number
    const asked = Number.isFinite(typed) ? Math.max(1, Math.round(typed)) : p.count;
    const wanted = asked === shown ? p.count : asked;
    const opts: XtbOptions = { exe: got.exe.trim() || 'xtb', solvent: got.solvent, opt: got.opt === 'true', count: Math.max(1, Math.min(m.conformers.length, wanted)) };
    // (the multiplicity is the molecule's, not a setting: it isn't kept for the next one)
    Object.assign(t.prefs.xtb, { ...opts, count: wanted });
    t.prefs.save();
    // (a multiplicity that can't be, 0, 1.5 or a singlet with an odd number of electrons, isn't run;
    // the program, solvent and the rest typed are saved first, so they come back when it is reopened)
    const spin = xtbMultiplicity(spun, got.mult);
    if ('error' in spin) { this.flash(spin.error); return; }
    opts.multiplicity = spin.multiplicity;
    this.setBusy(true, 'Starting xtb…');
    try {
      if (t.xtbVersion) await t.xtbVersion(opts.exe);
      const refined = await refineWithXtb(m, opts, t.xtb, (done, total) => { if (run === this.run) this.info.textContent = `xTB: ${done} of ${total} done…`; }, () => this.stopped || run !== this.run);
      if (run !== this.run) return;
      if (refined !== m) {
        this.replaceModel(refined, 'xtb');
        const n = refined.conformers.length;
        this.flash(xtbDoneText(n, refined.method ?? 'GFN2-xTB', this.stopped));
      } else if (this.stopped) this.flash('xTB stopped.');
    } catch (e) {
      if (run !== this.run) return;
      const msg = String((e as Error)?.message ?? e);
      if (this.stopped) { this.flash('xTB stopped.'); return; }
      this.flash(/could not be started|No such file|not found|cannot find/i.test(msg) ? `xtb could not be started from "${opts.exe}". Install it, or give the full path to xtb.` : msg);
    } finally {
      if (run === this.run) this.setBusy(false);
    }
  }

  /** Gaussian/ORCA Input…: the program, method and job, then the file (or a zip of one per conformer). */
  private async exportQm(): Promise<void> {
    const t = this.tools, m = this.model;
    if (!t || !m) return;
    const q = t.prefs.qm;
    const program: QmProgram = q.program ?? 'orca';
    const { charge, multiplicity } = chargeAndMultiplicity(m);
    // the Method box's text for each program, while the window is open (see Method's follow)
    const kept: Partial<Record<QmProgram, string>> = {};
    let shown: QmProgram = program;
    const run = this.run, got = await ask('Gaussian/ORCA Input', [
      { name: 'program', label: 'Program', value: program, options: [{ value: 'orca', label: 'ORCA (.inp)' }, { value: 'gaussian', label: 'Gaussian (.gjf)' }] },
      { name: 'method', label: 'Method', value: q.method ?? QM_METHODS[program][0], type: 'text', suggestions: [...QM_METHODS.orca, ...QM_METHODS.gaussian],
        // picking the other program swaps an ORCA spelling for Gaussian's usual method (and back) in the box itself; a method typed by hand after that is left alone
        follow: (v, changed) => {
          if (changed !== 'program') return undefined;
          const now: QmProgram = v.program === 'gaussian' ? 'gaussian' : 'orca';
          // (what was in the box is kept for the program it was for: going back to that program brings it back)
          kept[shown] = v.method;
          shown = now;
          return methodFor(now, kept[now] ?? v.method);
        }, help: 'As Chemweave writes it: "B3LYP D3BJ def2-SVP" for ORCA, "B3LYP/def2SVP EmpiricalDispersion=GD3BJ" for Gaussian.' },
      { name: 'job', label: 'Job', value: q.job ?? 'opt freq', options: [{ value: 'opt freq', label: 'Optimize, then frequencies' }, { value: 'opt', label: 'Optimize' }, { value: 'sp', label: 'Single point' }, { value: 'freq', label: 'Frequencies' }] },
      { name: 'solvent', label: 'Solvent (SMD)', value: q.solvent ?? '', type: 'text', placeholder: 'none (gas phase)', suggestions: ['water', 'methanol', 'acetonitrile', 'dichloromethane', 'chloroform', 'thf', 'toluene', 'dmso', 'dmf'] },
      { name: 'charge', label: 'Charge', value: String(charge), type: 'number' },
      { name: 'mult', label: 'Multiplicity', value: String(multiplicity), type: 'number' },
      { name: 'cores', label: 'Cores', value: String(q.cores ?? 8), type: 'number' },
      { name: 'memory', label: 'Memory', value: String(q.memory ?? 16), type: 'number', unit: 'GB' },
      { name: 'which', label: 'Conformers', value: 'this', options: [{ value: 'this', label: `This one (${this.conf + 1})` }, { value: 'all', label: `All ${m.conformers.length} shown (one file each, in a zip)` }] },
    ], { ok: 'Save', note: m.method ? `Geometries from ${m.method}.` : undefined });
    if (!got || this.replaced(run)) return;
    const prog = got.program === 'gaussian' ? 'gaussian' : 'orca';
    // a method spelled for the other program is swapped for this one's usual one
    const method = methodFor(prog, got.method);
    // (a safety net: the Method box already follows the Program box, so this only catches a method typed in the other program's spelling)
    if (got.method.trim() && method !== got.method.trim()) this.flash(`“${got.method.trim()}” is not spelled for ${prog === 'gaussian' ? 'Gaussian' : 'ORCA'}: wrote ${method} instead. Type another method in Method to change it.`);
    const o: QmOptions = {
      program: prog, method, job: (['opt freq', 'opt', 'sp', 'freq'] as const).find((j) => j === got.job) ?? 'opt freq',
      solvent: got.solvent.trim().replace(/[^\w,-]/g, ''), charge: 0, multiplicity: 1,
      cores: Math.max(1, Math.round(parseFloat(got.cores) || 1)), memory: Math.max(1, Math.round(parseFloat(got.memory) || 4)), title: '',
    };
    Object.assign(t.prefs.qm, { program: o.program, method: o.method, job: o.job, solvent: o.solvent, cores: o.cores, memory: o.memory });
    t.prefs.save();
    // (a charge and multiplicity that no molecule of these atoms can have: Gaussian and ORCA stop on them at the start;
    // the other settings are kept first, as the xTB dialog keeps its own)
    // (the charge and multiplicity as typed: 1.4 or "abc" is not rounded to a number, nor 0 to a singlet)
    const ion = qmCharge(m, got.charge);
    if ('error' in ion) { this.flash(`${ion.error} No file was written. Change Charge and save again; the other settings were kept.`); return; }
    o.charge = ion.charge;
    const spin = qmMultiplicity(m, got.mult);
    if ('error' in spin) { this.flash(`${spin.error} No file was written. Change Multiplicity and save again; the other settings were kept.`); return; }
    o.multiplicity = spin.multiplicity;
    const impossible = chargeProblem(m, o.charge, o.multiplicity);
    if (impossible) { this.flash(`${impossible} No file was written. Change Charge or Multiplicity and save again; the other settings were kept.`); return; }
    const base = trimChars((this.box.title || 'conformer').replace(/[^\w-]+/g, '_'), '_') || 'conformer';
    const which = got.which === 'all' ? m.conformers.map((_, i) => i) : [this.conf];
    const files = which.map((i) => {
      const name = `${base}_conf${i + 1}`;
      const e = finiteEnergy(m.conformers[i].energy), e0 = finiteEnergy(m.conformers[0].energy);
      const title = `${base} conformer ${i + 1}${e !== null && e0 !== null ? ` (+${(e - e0).toFixed(2)} kcal/mol, ${m.method ?? 'MMFF94s+'})` : ''}`;
      const f = qmInput(m, i, { ...o, title }, name);
      return { name: `${name}.${f.ext}`, text: f.text };
    });
    const saved = await t.saveFiles(files, prog === 'gaussian' ? 'gjf' : 'inp');
    // (a label neither table of nuclide masses has is written as a plain atom: said once saved)
    const plain = qmUnwrittenIsotopes(m);
    if (saved && plain.length) this.flash(`Saved ${saved}. No mass is known for ${plain.join(', ')}, so ${plain.length > 1 ? 'they are' : 'it is'} written as ${plain.length > 1 ? 'plain atoms' : 'a plain atom'}.`);
  }

  private async copyMol(): Promise<void> {
    const m = this.model;
    if (!m) return;
    try {
      await navigator.clipboard.writeText(molfile3d(m, this.conf, this.box.el.querySelector('.fb-title')?.textContent ?? ''));
      this.flash('Copied the conformer as a 3-D molfile.');
    } catch {
      this.flash('Could not copy to the clipboard here.');
    }
  }
}

/** A colour made darker by `k` (0 to 1), for the shaded side of a ball. */
function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.round(v * (1 - k));
  return `rgb(${f(n >> 16)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`;
}

/**
 * A conformer as a molfile with 3-D coordinates (Å), hydrogens included, with its charges, isotope
 * labels and radicals: V2000, or V3000 for a complex with coordination bonds (V2000 has no bond type
 * for them) and for more atoms or bonds than V2000's three columns can count.
 */
export function molfile3d(m: Model3d, conf: number, name = ''): string {
  const xyz = m.conformers[conf].xyz;
  // OpenChemLib's y runs down: turn it back to a right-handed frame
  const atoms: MAtom[] = m.atoms.map((a, i) => ({
    sym: SYMBOLS[a.z] ?? 'C', x: xyz[3 * i], y: -xyz[3 * i + 1], z: -xyz[3 * i + 2],
    charge: a.charge, iso: a.mass ?? 0, ...(a.radical ? { rad: a.radical } : {}),
  }));
  // (a coordination bond, order 0 in the model, is type 9 and goes from the donor, its first atom as drawn: the N of
  // H3N→PtCl2, but the Pt of Pt→BF3)
  const bonds: MBond[] = m.bonds.map((b) => ({ a: b.a, b: b.b, order: b.order > 0 ? b.order : 9, stereo: 0 }));
  const v3000 = atoms.length > 999 || bonds.length > 999 || needsV3000(atoms, bonds) !== null;
  return (v3000 ? v3000Molfile : v2000Molfile)([name.slice(0, 80), molProgramLine('3D'), ''], atoms, bonds);
}

/** How much the back of a model fades: how much lighter the far colour is than the near one (black to 60% grey: 0.6). */
function fadeAmount(): number {
  const lum = (c: string) => (parseInt(c.slice(1, 3), 16) * 0.299 + parseInt(c.slice(3, 5), 16) * 0.587 + parseInt(c.slice(5, 7), 16) * 0.114) / 255;
  return Math.max(0, Math.min(0.9, lum(depthShadePrefs.far) - lum(depthShadePrefs.near)));
}

/** A conformer's energy, or null when it has none or it is not a number. */
/** What shapes the force field could not relax are. */
const UNRELAXED = 'MMFF94s+ has no parameters for one of the atoms, so these shapes are the torsion library\'s own, not relaxed, with no energies or populations.';
const finiteEnergy = (e: number | null | undefined): number | null => (typeof e === 'number' && Number.isFinite(e) ? e : null);

/**
 * The conformer line's tip: what ΔE is, this conformer's ΔE, and its own energy named as that (in
 * hartrees for xTB, the unit of the table for the force field), never beside the ΔE wording as if it were one.
 */
export function conformerTip(method: string, energy: number | null, least: number | null): string {
  if (method === NOT_RELAXED) return UNRELAXED;
  // (an energy that is not a number, from a run that went wrong, is none: never "NaN kcal/mol")
  const e = finiteEnergy(energy), lowest = finiteEnergy(least);
  const xtb = method.startsWith('GFN2');
  const de = e !== null && lowest !== null ? e - lowest : null;
  const unit = conformerEnergyUnit(), shown = (kcal: number) => `${fromKcal(kcal, unit).toFixed(2)} ${unit}`;
  // (the 3-D engine's energies are from a reference of its own: only their differences mean anything)
  const own = e === null || method === ENGINE_NAME ? '' : xtb ? `${(e / KCAL_PER_HARTREE).toFixed(6)} Eh` : shown(e);
  const one = de !== null ? `; this one ${de > 0 ? '+' : ''}${shown(de)} (its own energy ${own})` : own ? `; this one's own energy ${own}` : '';
  return `ΔE: energy above the lowest (${method})${one}. Population: Boltzmann population at 25 °C among the conformers listed.`;
}

/** Said when none of the shapes found has the hand drawn at a hindered axis. */
export const OTHER_HAND = 'No shape found has the axis with the hand it is drawn with: these show the other hand, or a flat one.';

/** What xTB Refine says it did: re-optimized the lowest few, or only worked out their energies at the shapes they had. */
export function xtbFoundText(n: number, method: string): string {
  const single = method.includes('single points');
  return single ? `Energies of the lowest ${n} from ${method}, with their shapes kept.` : `The lowest ${n} re-optimized with ${method}.`;
}

/** What the message says when xTB Refine ends (or is stopped): refined, or only their energies worked out. */
export function xtbDoneText(n: number, method: string, stopped = false): string {
  const single = method.includes('single points');
  const s = n === 1 ? '' : 's';
  if (stopped) return single ? `xTB stopped. Kept the energies of the ${n} conformer${s} calculated so far.` : `xTB stopped. Kept the ${n} conformer${s} refined so far.`;
  return single ? `Calculated the energies of ${n} conformer${s} with ${method}; ranked again by them.` : `Refined ${n} conformer${s} with ${method}; ranked again by their xTB energies.`;
}

