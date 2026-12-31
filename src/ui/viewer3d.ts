// The 3-D model window: a structure built in 3-D (OpenChemLib conformers, relaxed with MMFF94s+),
// drawn as balls and sticks, sticks, wire or space-filling spheres. Drag to turn it, Shift+drag
// (or the right button) to move it, the wheel to zoom, double-click to start again. Its other
// conformers are a click away, lowest energy first. Place on Page turns the drawn structure to
// match the view.
//
// Conformers come in tiers: Quick (a dozen, the default), Search Conformers (hundreds of starting
// points, ranked with populations), Refine with xTB (the desktop app runs the person's own xtb),
// and Gaussian/ORCA Input (files for a DFT calculation on the conformers found).

import { trimChars } from '../text/space-runs';
import { writePicture } from '../io/clipboard';
import { FloatBox } from './float-box';
import { popupHost } from './popup-host';
import { SYMBOLS } from '../chem/elements';
import { molProgramLine } from '../chem/molfile-header';
import { needsV3000, v2000Molfile, v3000Molfile, type MAtom, type MBond } from '../chem/molfile';
import type { Model3d } from '../chem/model3d-build';
import { hornFit, rotation } from '../morph/rotate';
import { ident, mul, axisTurn, skeleton, cleanerNearby, cleanestView, type M3, type P3 } from '../chem/view3d';
import { depthShadePrefs } from '../render/depth-shade';
import { ask } from './ask';
import { infoIcon, setInfo } from './info-tip';
import { DEFAULT_SEARCH, NOT_RELAXED, type SearchOptions } from '../chem/conformer-rank';
import { KCAL_PER_HARTREE, refineWithXtb, XTB_SOLVENTS, xtbMultiplicity, type XtbOptions, type XtbRunner } from '../chem/xtb';
import { ENGINE_COUNT, engineCaution, engineProblem, refineWithEngine, type EngineRunner } from '../chem/engine3d';
import { ENGINE_NAME, NO_ENGINE } from '../chem/energy-method';
import { measuredChair, measuredSource, measuredText } from '../chem/measured-chair';
import { chargeAndMultiplicity, chargeProblem, qmInput, qmCharge, qmMultiplicity, qmUnwrittenIsotopes, xyzFile, QM_METHODS, methodFor, type QmOptions, type QmProgram } from '../chem/qm-input';
import { keyForWindowOver } from './window-drop';
import { conformerEnergyUnit, fromKcal } from '../energy-unit';
import { onAnalysisPrefs } from '../chem/analysis-prefs';
import { wheelFactor } from '../editor/input-prefs';

/** A metal of groups 3 to 12, whose complexes can be cis and trans (not a sodium or tin atom's). */
const COMPLEX_METAL = (z: number): boolean => (z >= 21 && z <= 30) || (z >= 39 && z <= 48) || (z >= 57 && z <= 80) || (z >= 89 && z <= 112);

/** What the conformer tiers need from the app. */
export interface ConformerTools {
  /** A conformer search of the structure the window shows. */
  search(opts: Omit<SearchOptions, 'progress'>, progress: (done: number, total: number) => void): Promise<Model3d>;
  /** Stop a search. */
  stop(): void;
  /** Runs the built-in 3-D engine (desktop app only), and says why it can't run in this copy (null: it can). */
  engine?: { run: EngineRunner; problem(): Promise<string | null> };
  /** Runs xtb on one conformer (desktop app only). */
  xtb?: XtbRunner;
  /** The version line of an xtb program, to check it. */
  xtbVersion?(exe: string): Promise<string>;
  /** Settings kept between sessions. */
  prefs: { xtb: XtbOptions; engineCount: number; qm: Partial<QmOptions>; save(): void };
  /** Save these input files (one file, or several in a zip). */
  /** Saves the files (one, or several in a zip); the name saved as, or null when nothing was saved. */
  saveFiles(files: { name: string; text: string }[], ext: string): Promise<string | null>;
}

export type Style3d = 'ball-stick' | 'sticks' | 'wire' | 'spacefill';

/** The ways to get conformers: two searches, and two ways to refine what they find. */
type Tier = 'quick' | 'search' | 'engine' | 'xtb';
const TIERS: Tier[] = ['quick', 'search', 'engine', 'xtb'];
const TIER_NAMES: Record<Tier, string> = { quick: 'Quick', search: 'Full Search', engine: 'Refine', xtb: 'xTB Refine' };
export const TIER_TIPS: Record<Tier, string> = {
  quick: 'About a dozen likely shapes, each relaxed with the MMFF94s+ force field. Takes seconds.',
  search: 'Hundreds of starting shapes, each relaxed with MMFF94s+, duplicates removed. Finds shapes Quick misses; under a minute for most molecules.',
  engine: 'Re-optimizes the lowest conformers with the built-in 3-D engine, a small neural network trained on DFT calculations, and ranks them again. Takes seconds; desktop app for Windows and Linux, nothing to install.',
  xtb: 'Ranks the lowest conformers by GFN2-xTB, a fast quantum-chemical method more reliable than a force field: each is re-optimized, or, with "Optimize each conformer" cleared, only its energy is calculated. Takes minutes; desktop app with xtb installed.',
};

/** The model's background: light grey, so white hydrogens stand out. */
const BACKGROUND = '#e1e4e9';

/** Jmol's element colours (CPK), the usual ones in molecular graphics. */
const CPK: Record<number, string> = {
  1: '#ffffff', 5: '#ffb5b5', 6: '#909090', 7: '#3050f8', 8: '#ff0d0d', 9: '#90e050', 11: '#ab5cf2', 12: '#8aff00',
  13: '#bfa6a6', 14: '#f0c8a0', 15: '#ff8000', 16: '#ffff30', 17: '#1ff01f', 19: '#8f40d4', 20: '#3dff00',
  26: '#e06633', 27: '#f090a0', 28: '#50d050', 29: '#c88033', 30: '#7d80b0', 34: '#ffa100', 35: '#a62929',
  44: '#248f8f', 45: '#0a7d8c', 46: '#006985', 47: '#c0c0c0', 50: '#668080', 53: '#940094', 77: '#175487', 78: '#d0d0e0', 79: '#ffd123',
};
const colourOf = (z: number) => CPK[z] ?? '#b0b8c8';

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
  private style: Style3d = 'ball-stick';
  private showH = true;
  private labels = false;
  private spinning = false;
  private spinBtn!: HTMLButtonElement;
  /** Closes the Export menu while it is open. */
  private closeMenu: (() => void) | null = null;
  /** Depth shading: the back of the model fades (follows Format ▸ Rotate and Flip ▸ Depth Shading; its own box here). */
  private fog = depthShadePrefs.on;
  private fogBox: HTMLInputElement | null = null;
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
  private busy = false;
  private stopped = false;
  /** Counts the structures shown: a search or xTB run answers only if it is still the same one. */
  private run = 0;

  constructor(private flash: (msg: string) => void) {
    // (closing it, by × or Esc as well as close(), stops a search or xTB run and the spinning, and closes its Export menu)
    this.box = new FloatBox('3-D Model', () => {}, () => { this.setSpin(false); this.abandon(); this.closeMenu?.(); });
    this.box.el.classList.add('viewer3d');
    // (the energy unit changed in Settings ▸ Analysis)
    let unit = conformerEnergyUnit();
    onAnalysisPrefs(() => {
      if (unit === conformerEnergyUnit()) return;
      unit = conformerEnergyUnit();
      if (this.model) { this.showTier(); this.fillList(); this.pick(this.conf); }
    });
    this.box.el.querySelector<HTMLElement>('.fb-pin')!.hidden = true;
    const b = this.box.body;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'v3d-canvas';
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', '3-D model. Drag to rotate it, Shift+drag to move it, the wheel to zoom, arrow keys to rotate it in steps.');
    const bar = document.createElement('div');
    bar.className = 'v3d-bar';
    const style = document.createElement('select');
    style.title = 'How the model is drawn';
    style.setAttribute('aria-label', 'Model style');
    for (const [v, l] of [['ball-stick', 'Ball and stick'], ['sticks', 'Sticks'], ['wire', 'Wire'], ['spacefill', 'Space filling']] as const) style.add(new Option(l, v));
    style.addEventListener('change', () => { this.style = style.value as Style3d; this.draw(); });
    const check = (label: string, title: string, on: boolean, set: (v: boolean) => void) => {
      const l = document.createElement('label');
      l.title = title;
      const c = document.createElement('input');
      c.type = 'checkbox';
      c.checked = on;
      c.addEventListener('change', () => { set(c.checked); this.draw(); });
      l.append(c, label);
      return l;
    };
    const spin = document.createElement('button');
    spin.type = 'button';
    spin.textContent = 'Spin';
    spin.title = 'Rotate the model slowly around and around';
    spin.setAttribute('aria-pressed', 'false');
    this.spinBtn = spin;
    spin.addEventListener('click', () => this.setSpin(!this.spinning));
    const fog = check('Depth', 'Depth shading: the back of the model fades, as Format ▸ Rotate and Flip ▸ Depth Shading fades structures on the page', this.fog, (v) => (this.fog = v));
    this.fogBox = fog.querySelector('input');
    bar.append(style, check('H', 'Show hydrogens', this.showH, (v) => (this.showH = v)), check('Labels', 'Show element symbols (not C or H)', this.labels, (v) => (this.labels = v)), fog, spin);

    // the method: Quick, Full Search or xTB Refine, each result kept to go back to
    const methodBar = document.createElement('div');
    methodBar.className = 'v3d-bar';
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
    const spacer = document.createElement('span');
    spacer.style.flex = '1';
    this.exportBtn = document.createElement('button');
    this.exportBtn.type = 'button';
    this.exportBtn.textContent = 'Export ▾';
    this.exportBtn.title = 'Input files for Gaussian or ORCA, or every conformer as an XYZ or SD file';
    this.exportBtn.setAttribute('aria-haspopup', 'menu');
    this.exportBtn.addEventListener('click', () => this.exportMenu());
    this.tierInfo = infoIcon('');
    methodBar.append(seg, this.tierInfo, spacer, this.exportBtn);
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
    status.className = 'v3d-bar';
    this.info = document.createElement('span');
    this.info.className = 'v3d-info';
    this.stopBtn = document.createElement('button');
    this.stopBtn.type = 'button';
    this.stopBtn.textContent = 'Stop';
    this.stopBtn.hidden = true;
    this.stopBtn.addEventListener('click', () => { this.stopped = true; this.tools?.stop(); });
    status.append(this.info, this.stopBtn);

    const actions = document.createElement('div');
    actions.className = 'v3d-bar';
    const place = document.createElement('button');
    place.type = 'button';
    place.textContent = 'Place on Page';
    place.title = 'Rotate the drawn structure to match this view (undoable); wedges and crossings follow depth. Overlapping atoms are separated with the smallest extra rotation.';
    place.addEventListener('click', () => this.place());
    const best = document.createElement('button');
    best.type = 'button';
    best.textContent = 'Best View';
    best.title = 'Rotate the model to the clearest view (no overlapping atoms, fewest crossing bonds)';
    best.addEventListener('click', () => {
      if (!this.model) return;
      this.rot = cleanestView(this.base(), this.skeleton(), this.drawn);
      this.draw();
    });
    const copyPic = document.createElement('button');
    copyPic.type = 'button';
    copyPic.textContent = 'Copy Picture';
    copyPic.title = 'Copy this view as a picture (PNG)';
    copyPic.addEventListener('click', () => void this.copyPicture());
    const copyMol = document.createElement('button');
    copyMol.type = 'button';
    copyMol.textContent = 'Copy MOL';
    copyMol.title = 'Copy this conformer as a 3-D molfile (with hydrogens), for Chem3D, Avogadro, PyMOL or a calculation';
    copyMol.addEventListener('click', () => void this.copyMol());
    actions.append(place, best, copyPic, copyMol);
    b.append(this.canvas, bar, methodBar, this.note, this.list, status, actions);
    this.wire();
    new ResizeObserver(() => this.draw()).observe(this.canvas);
  }

  get open(): boolean {
    return this.box.open;
  }

  /**
   * Show a model; `onPlace` is called with the view when Place on Page is pressed. `drawn` (the
   * drawn atoms' page positions, in molfile order) turns it to start out looking like the drawing.
   */
  show(model: Model3d, title: string, onPlace: (v: PlaceView) => void, drawn?: ({ x: number; y: number } | null)[]): void {
    this.abandon();
    this.model = model;
    this.onPlace = onPlace;
    this.box.title = title;
    this.conf = 0;
    this.drawn = drawn ?? null;
    this.results = { quick: model };
    this.tier = 'quick';
    for (const el of this.tierBar.querySelectorAll<HTMLButtonElement>('[data-tier]')) el.disabled = false;
    this.exportBtn.disabled = false;
    this.again.disabled = false;
    this.reset();
    this.box.show();
    this.showTier();
    this.fillList();
    this.pick(0);
    this.canvas.focus();
  }

  /**
   * Something to show while the model is being built. The number given back is this build's, for
   * `waiting`: what is built is shown only while the window still waits for it.
   */
  showBusy(title: string): number {
    this.abandon();
    this.model = null;
    // (the last structure's results are not this one's, and its methods and Export can't be used until it is built)
    this.results = {};
    for (const el of this.tierBar.querySelectorAll<HTMLButtonElement>('[data-tier]')) el.disabled = true;
    this.exportBtn.disabled = true;
    this.again.disabled = true;
    this.box.title = title;
    this.info.textContent = 'Building the 3-D model…';
    this.list.replaceChildren();
    this.note.textContent = '';
    this.note.hidden = true;
    this.box.show();
    this.draw();
    return this.run;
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

  private drawn: ({ x: number; y: number } | null)[] | null = null;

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
    this.info.textContent = `${n} conformer${n === 1 ? '' : 's'} · calculated with ${method}${m.starts ? ` · from ${m.starts} starts` : ''}`;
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
    setInfo(this.tierInfo, this.tier === 'quick' ? 'Quick: about a dozen likely shapes, each relaxed with the MMFF94s+ force field. Fast, but it can miss shapes: try Full Search.'
      : this.tier === 'search' ? 'Full Search: hundreds of starting shapes, each relaxed with MMFF94s+, duplicates removed.'
      : this.tier === 'engine' ? 'Refine: re-optimizes the lowest conformers with the built-in 3-D engine, a small neural network trained on DFT calculations (wB97M-D3BJ/def2-TZVPPD), and ranks them again. It is for one molecule without solvent; for solvents, salts and other elements use xTB Refine.'
      : 'xTB Refine: re-optimizes the lowest few with GFN2-xTB, a fast quantum-chemical method (or, with "Optimize each conformer" cleared, only calculates their energies), using the xtb program on this computer (desktop app only), and ranks them again.');
    const text = this.tier === 'search' ? (m ? `${n} distinct conformer${n === 1 ? '' : 's'} from ${m.starts} starting shapes.` : '')
      : this.tier === 'engine' ? (m ? [`The lowest ${n} re-optimized with the ${m.method ?? ENGINE_NAME}.`, engineCaution(m)].filter(Boolean).join(' ') : '')
      : this.tier === 'xtb' ? (m ? xtbFoundText(n, m.method ?? 'GFN2-xTB') : this.tools?.xtb ? '' : 'xTB Refine needs the desktop app.')
      : '';
    // (the generator knows no metal's geometry: cis- and trans-PtCl2(NH3)2 come out alike)
    const rough = m?.atoms.some((a) => COMPLEX_METAL(a.z)) ? 'Geometry at the metal is approximate and doesn\'t show cis or trans.' : '';
    const hand = m?.otherHand ? OTHER_HAND : '';
    this.note.textContent = [text, rough, hand].filter(Boolean).map((t) => t + ' ').join('');
    if (m && this.tier !== 'quick') this.note.append(this.again);
    // (a cyclohexane with one group whose A-value is published: the measured value, beside what these conformers say)
    const known = m && m.method !== NOT_RELAXED ? measuredChair(m) : null;
    if (known) {
      const line = document.createElement('div');
      line.className = 'v3d-measured';
      line.append(measuredText(known, conformerEnergyUnit(), m!.method ?? 'MMFF94s+'), ' ', infoIcon(measuredSource(known, conformerEnergyUnit(), m!.method ?? 'MMFF94s+')));
      this.note.append(line);
    }
    this.note.hidden = !this.note.childNodes.length;
  }

  /** The turn that makes the model look most like the drawing (or no turn, without one). */
  private facing(): M3 {
    const d = this.drawn;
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
      this.rot = cleanestView(base, sk, this.drawn);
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
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      last = { x: e.clientX, y: e.clientY };
      moving = e.shiftKey || e.button === 2;
      this.setSpin(false);
    });
    c.addEventListener('pointermove', (e) => {
      if (!last) return;
      const dx = e.clientX - last.x, dy = e.clientY - last.y;
      last = { x: e.clientX, y: e.clientY };
      if (moving) { this.pan.x += dx; this.pan.y += dy; }
      else this.turn(dx, dy);
      this.draw();
    });
    const up = () => { last = null; };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoom = Math.max(0.2, Math.min(8, this.zoom * wheelFactor(e)));
      this.draw();
    }, { passive: false });
    c.addEventListener('dblclick', () => { this.reset(); this.draw(); });
    c.title = 'Drag to rotate, Shift+drag to move, wheel to zoom, double-click to go back to the drawing\'s view';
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
    if (this.fogBox) this.fogBox.checked = this.fog;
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
    ctx.fillStyle = BACKGROUND;
    ctx.fillRect(0, 0, w, h);
    const m = this.model;
    if (!m) return;
    const pts = this.viewCoords();
    const shown = m.atoms.map((a) => this.showH || a.z !== 1);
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
              ctx.strokeStyle = colourOf(m.atoms[atom].z);
              // a flat end at the ball, a round one where the two halves meet
              ctx.lineCap = r > 0 ? 'butt' : 'round';
              for (let k = 0; k < lines; k++) {
                const o = (k - (lines - 1) / 2) * gap * 1.6;
                ctx.lineWidth = lines > 1 ? stickW * 0.6 : stickW;
                ctx.beginPath();
                ctx.moveTo(from.x + nx * o, from.y + ny * o);
                ctx.lineTo(to.x + nx * o, to.y + ny * o);
                ctx.stroke();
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
    if (this.labels || this.style === 'wire') {
      ctx.font = `600 ${Math.max(10 * k, Math.min(16 * k, 0.5 * scale))}px ${css.getPropertyValue('--ui-font') || 'sans-serif'}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      m.atoms.forEach((a, i) => {
        if (!shown[i] || a.z === 6 || a.z === 1) return;
        const t = (SYMBOLS[a.z] ?? '?') + (a.charge ? (Math.abs(a.charge) > 1 ? Math.abs(a.charge) : '') + (a.charge > 0 ? '+' : '−') : '');
        ctx.lineWidth = 3 * k;
        ctx.strokeStyle = ctx.fillStyle = BACKGROUND;
        ctx.strokeText(t, P[i].x, P[i].y);
        ctx.fillStyle = '#1d2330';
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
    for (const el of this.tierBar.querySelectorAll<HTMLButtonElement>('[data-tier]')) el.disabled = on;
    this.exportBtn.disabled = on;
    this.again.disabled = on;
    this.stopBtn.hidden = !on;
    if (on) { this.stopped = false; this.info.textContent = text; }
    else if (this.model) this.pick(this.conf);
  }

  private replaceModel(m: Model3d, tier: Tier): void {
    // (what was refined from an earlier search isn't this one's)
    if (tier === 'search') { delete this.results.engine; delete this.results.xtb; }
    this.results[tier] = m;
    this.tier = tier;
    this.model = m;
    this.conf = 0;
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
      this.showTier();
      this.fillList();
      this.pick(0);
      return;
    }
    await this.runTier(t);
  }

  private async runTier(t: Tier): Promise<void> {
    if (this.busy) return;
    if (t === 'search') await this.searchConformers();
    else if (t === 'engine') await this.refineEngine();
    else if (t === 'xtb') await this.refineXtb();
  }

  /** Export ▾: Gaussian/ORCA input, or every conformer as an XYZ or SD file. */
  private exportMenu(): void {
    const t = this.tools, m = this.model;
    // (Export ▾ pressed again while its menu is open closes it, as a menu button does; closed
    // properly, which also takes its listeners off the page)
    if (this.closeMenu) { this.closeMenu(); return; }
    document.querySelector('.v3d-menu')?.remove();
    const menu = document.createElement('div');
    menu.className = 'menu popup-menu v3d-menu';
    menu.setAttribute('role', 'menu');
    const item = (label: string, run: () => void, on = true) => {
      const x = document.createElement('button');
      x.type = 'button';
      x.setAttribute('role', 'menuitem');
      x.textContent = label;
      x.disabled = !on;
      x.addEventListener('click', () => { close(); run(); });
      menu.append(x);
    };
    item('Gaussian/ORCA Input…', () => void this.exportQm(), !!t && !!m);
    item('XYZ File, All Conformers…', () => void this.exportAll('xyz'), !!t && !!m);
    item('SD File, All Conformers…', () => void this.exportAll('sdf'), !!t && !!m);
    popupHost(this.exportBtn).append(menu);
    const r = this.exportBtn.getBoundingClientRect(), mr = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(r.right - mr.width, innerWidth - mr.width - 4))}px`;
    menu.style.top = `${r.bottom + mr.height + 4 < innerHeight ? r.bottom + 2 : Math.max(4, r.top - mr.height - 2)}px`;
    const close = () => { menu.remove(); document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', esc, true); if (this.closeMenu === close) this.closeMenu = null; };
    this.closeMenu = close;
    const away = (e: Event) => { if (!menu.contains(e.target as Node) && e.target !== this.exportBtn) close(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !keyForWindowOver(e, menu)) { e.preventDefault(); e.stopPropagation(); close(); this.exportBtn.focus(); } };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', esc, true);
    menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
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
    const got = await ask('Full Search', [
      { name: 'starts', label: 'Starting conformers', value: String(DEFAULT_SEARCH.starts), type: 'number', help: 'More finds more conformers but takes longer (each is relaxed with MMFF94s+).' },
      { name: 'window', label: 'Energy window', value: asShown(DEFAULT_SEARCH.window), type: 'number', unit, help: 'Conformers more than this above the lowest are discarded.' },
      { name: 'rmsd', label: 'Duplicate threshold (RMSD)', value: String(DEFAULT_SEARCH.rmsd), type: 'number', unit: 'Å', help: 'Heavy atoms, after fitting one onto the other.' },
    ], { ok: 'Search' });
    if (!got) return;
    const num = (v: string, d: number, lo: number, hi: number) => { const x = parseFloat(v); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
    const opts = { starts: Math.round(num(got.starts, DEFAULT_SEARCH.starts, 10, 2000)), window: got.window === asShown(DEFAULT_SEARCH.window) ? DEFAULT_SEARCH.window : num(String(parseFloat(got.window) / fromKcal(1, unit)), DEFAULT_SEARCH.window, 0.5, 50), rmsd: num(got.rmsd, DEFAULT_SEARCH.rmsd, 0.05, 2) };
    this.setBusy(true, `Searching… 0 of ${opts.starts}`);
    const run = this.run;
    try {
      const m = await t.search(opts, (done, total) => { if (this.busy && run === this.run) this.info.textContent = `Searching… ${done} of ${total}`; });
      if (run !== this.run) return;
      this.replaceModel(m, 'search');
      this.flash(`Found ${m.conformers.length} conformer${m.conformers.length === 1 ? '' : 's'} within ${asShown(opts.window)} ${unit} from ${m.starts} starting points.`);
    } catch (e) {
      if (run === this.run) this.flash(this.stopped ? 'Search stopped.' : (e as Error).message);
    } finally {
      if (run === this.run) this.setBusy(false);
    }
  }

  /** Refine: the lowest conformers through the built-in 3-D engine; Run Again… asks how many. */
  private async refineEngine(): Promise<void> {
    // (from the force-field conformers, Full Search's if it has run, never from another refinement's)
    const t = this.tools, m = this.results.search ?? this.results.quick ?? this.model;
    if (!t || !m) return;
    if (!t.engine) { this.flash(NO_ENGINE); return; }
    const why = engineProblem(m);
    if (why) { this.flash(why); return; }
    let count = t.prefs.engineCount;
    if (this.results.engine) {
      const got = await ask('Refine', [
        { name: 'count', label: 'Lowest conformers to refine', value: String(count), type: 'number', help: `Of the ${m.conformers.length} found by the force field.` },
      ], { ok: 'Refine', note: 'Runs on this computer: nothing is sent anywhere.' });
      if (!got) return;
      const typed = parseFloat(got.count);
      count = Number.isFinite(typed) ? Math.max(1, Math.min(200, Math.round(typed))) : ENGINE_COUNT;
      t.prefs.engineCount = count;
      t.prefs.save();
    }
    this.setBusy(true, 'Starting the 3-D engine…');
    const run = this.run;
    let out = 0;
    try {
      const problem = await t.engine.problem();
      if (run !== this.run) return;
      if (problem) { this.flash(problem); return; }
      const refined = await refineWithEngine(m, count, t.engine.run, (done, total) => { if (run === this.run) this.info.textContent = `Refining… ${done} of ${total}`; }, () => this.stopped || run !== this.run, (left) => { out = left; });
      if (run !== this.run) return;
      if (refined !== m) {
        this.replaceModel(refined, 'engine');
        const n = refined.conformers.length;
        this.flash(`${this.stopped ? 'Refine stopped. Kept' : 'Refined'} ${n} conformer${n === 1 ? '' : 's'}${this.stopped ? ' refined so far' : ` with the ${ENGINE_NAME}`}.${out ? ` Left out ${out} it couldn’t settle.` : ''}`);
      } else if (this.stopped) this.flash('Refine stopped.');
    } catch (e) {
      if (run === this.run) this.flash(this.stopped ? 'Refine stopped.' : String((e as Error)?.message ?? e));
    } finally {
      if (run === this.run) this.setBusy(false);
    }
  }

  /** Refine with xTB…: the program, solvent and how many, then each conformer through xtb. */
  private async refineXtb(): Promise<void> {
    // refined from the force-field conformers (Full Search's if it has run), not from xTB's own
    const t = this.tools, m = this.tier === 'xtb' || this.tier === 'engine' ? (this.results.search ?? this.results.quick ?? this.model) : this.model;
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
    const got = await ask('xTB Refine', [
      { name: 'exe', label: 'xtb program', value: p.exe, type: 'text', placeholder: 'xtb', help: '"xtb" finds it on your PATH; otherwise the full path to xtb (xtb.exe on Windows). Install it from conda-forge (conda install -c conda-forge xtb) or github.com/grimme-lab/xtb/releases. xtb is free software (LGPL 3.0).' },
      { name: 'solvent', label: 'Solvent (ALPB)', value: p.solvent, options: [{ value: '', label: 'Gas phase' }, ...XTB_SOLVENTS.map((s) => ({ value: s, label: s }))] },
      { name: 'mult', label: 'Multiplicity', value: String(own), type: 'number', help: 'Spin multiplicity (2S + 1): 1 for a closed shell, 2 for a radical, 3 for a triplet. It starts as the one these conformers were refined at, 3 for a carbene drawn as a triplet, or the lowest one for the number of electrons.' },
      { name: 'opt', label: 'Optimize each conformer (otherwise energies only)', value: String(p.opt), type: 'checkbox' },
      { name: 'count', label: 'Lowest conformers to refine', value: String(shown), type: 'number', help: `Of the ${m.conformers.length} shown. Each takes seconds to minutes, depending on its size.` },
    ], { ok: 'Refine', note: 'Runs on this computer: nothing is sent anywhere.' });
    if (!got) return;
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
    const run = this.run;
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
    const got = await ask('Gaussian/ORCA Input', [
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
    if (!got) return;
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
const finiteEnergy = (e: number | null | undefined): number | null => (typeof e === 'number' && Number.isFinite(e) ? e : null);

/**
 * The conformer line's tip: what ΔE is, this conformer's ΔE, and its own energy named as that (in
 * hartrees for xTB, the unit of the table for the force field), never beside the ΔE wording as if it were one.
 */
export function conformerTip(method: string, energy: number | null, least: number | null): string {
  if (method === NOT_RELAXED) return 'MMFF94s+ has no parameters for one of the atoms, so these shapes are the torsion library\'s own, not relaxed, with no energies or populations.';
  // (an energy that is not a number, from a run that went wrong, is none: never "NaN kcal/mol")
  const e = finiteEnergy(energy), lowest = finiteEnergy(least);
  const xtb = method.startsWith('GFN2');
  const de = e !== null && lowest !== null ? e - lowest : null;
  const unit = conformerEnergyUnit(), shown = (kcal: number) => `${fromKcal(kcal, unit).toFixed(2)} ${unit}`;
  // (the engine's own zero means nothing, so only the difference is given)
  if (method === ENGINE_NAME) return `ΔE: calculated energy above the lowest (${method})${de !== null ? `; this one ${de > 0 ? '+' : ''}${shown(de)}` : ''}. Population: Boltzmann population at 25 °C among the conformers listed.`;
  const own = e === null ? '' : xtb ? `${(e / KCAL_PER_HARTREE).toFixed(6)} Eh` : shown(e);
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

