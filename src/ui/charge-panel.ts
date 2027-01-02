// Analysis ▸ Partial Charges: each atom's predicted partial charge (src/chem/charge), in a section of
// its own under each structure's analysis, as a list and on the drawing (colored dots or the values).
// Worked out only when the section is open, in the background, and kept for the structure (by its
// molfile), so the panel being made again (after an edit, or a name arriving) neither closes the
// section nor predicts again.

import { chargeGraph } from '../chem/charge/charge-graph';
import { predictCharges } from '../chem/charge/charge-client';
import type { ChargeMoleculeResult } from '../chem/charge/charge-net';
import type { NamerGraph } from '../chem/namer-graph';
import { upgradeInfoIcons } from './info-tip';

export interface ChargeHost {
  /** Where the network file is served (public/charges/charge-net-compact.dat). */
  url: string;
  /** The chemistry engine's graph of a molfile (atoms in the molfile's order). */
  graph(molblock: string): Promise<NamerGraph>;
  /** Draw the overlay again. */
  redraw(): void;
}

/**
 * A structure of the panel: its molfile; the drawing's atom for each molfile atom (-1 for an atom
 * written out from a label); and the drawn atom each molfile atom belongs to (a label's atoms all
 * belong to the label's atom).
 */
export interface ChargeItem {
  molblock: string;
  map: readonly number[];
  owners?: readonly number[];
  /** Why no charges are predicted for this structure (a metal complex, a variable attachment), said in the section in place of them. */
  problem?: string;
}

/** What Show on Drawing shows: colored dots whose size is the charge, or the numbers. */
export type ChargeMode = 'color' | 'values';
/**
 * Which charge each atom shows: 'carbon' (the default, as the network reports it): carbon with its
 * hydrogens' charges added, any other atom alone; 'alone': every atom without its hydrogens;
 * 'added': every atom with its hydrogens' charges added.
 */
export type ChargeHydrogens = 'carbon' | 'alone' | 'added';

/**
 * How much the network's own error estimate is widened for what is shown. On 1,728 atoms of three
 * benchmark sets held out from training (textbook molecules, drug-like molecules and unusual ones,
 * with PBE0/def2-SVP IAO charges in implicit water), the estimate as given covers the calculated
 * charge for 68 % of atoms, twice it for 87 % and 2.5 times it for 92 %. It is for the default
 * charges ('carbon'): the others are shown without one.
 */
export const ERROR_WIDEN = 2;

/** A row of the list. `id`: the drawn atom, or null; `owner`: the drawn atom (a label's) it belongs to; `err`: NaN where none is known. */
export interface AtomRow { id: number | null; owner: number | null; label: string; q: number; err: number; ion?: true }

/** What is kept for a structure: the chemistry engine's graph and the network's answer for it, or why there is none. */
interface Prediction { g: NamerGraph; atomOf: number[]; res: ChargeMoleculeResult }
type Got = Prediction | { why: string };

/** A charge as written in the list and on the drawing: a sign always, a real minus, two decimals. */
export function chargeText(q: number): string {
  const s = Math.abs(q).toFixed(2);
  if (s === '0.00') return '0.00';
  return (q < 0 ? '−' : '+') + s;
}

/** The color of a charge on the drawing: red for negative (electron-rich), blue for positive, as on electrostatic potential maps; gray for one that shows as 0.00. */
export function chargeColor(q: number, alpha = 1): string {
  if (Math.abs(q) < 0.005) return `rgba(110,110,110,${alpha})`;
  return q < 0 ? `rgba(214,39,40,${alpha})` : `rgba(31,119,180,${alpha})`;
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/**
 * The rows of a structure's list, in the molfile's order: each heavy atom numbered within its element
 * among the atoms listed (C1, C2, O1). A lone metal or halide ion of a salt is listed with its formal
 * charge; an atom of an element the network doesn't cover is left out.
 */
export function chargeRows(g: NamerGraph, res: ChargeMoleculeResult, atomOf: number[], item: Pick<ChargeItem, 'map' | 'owners'>, hydrogens: ChargeHydrogens): AtomRow[] {
  const count = new Map<string, number>();
  const rows: AtomRow[] = [];
  res.atoms.forEach((a, k) => {
    if (!a.supported) return;
    const i = atomOf[k], el = g.atoms[i].el, n = (count.get(el) ?? 0) + 1;
    count.set(el, n);
    const id = item.map[i], own = item.owners?.[i];
    const drawn = id !== undefined && id >= 0 ? id : null;
    const q = a.isSpectatorIon || hydrogens === 'added' ? a.qUnit : hydrogens === 'alone' ? a.qBare : a.qDisplay;
    const err = a.isSpectatorIon || hydrogens !== 'carbon' ? NaN : ERROR_WIDEN * a.errorBar;
    rows.push({ id: drawn, owner: own !== undefined && own >= 0 ? own : drawn, label: `${el}${n}`, q, err, ...(a.isSpectatorIon ? { ion: true as const } : {}) });
  });
  return rows;
}

/** How many separate molecules or ions (not counting a salt's lone ions) the structure is. */
export function molecules(g: NamerGraph, res: ChargeMoleculeResult, atomOf: number[]): number {
  const heavy = new Set(atomOf.filter((_i, k) => !res.atoms[k]?.isSpectatorIon));
  const nb = new Map<number, number[]>();
  for (const b of g.bonds) if (heavy.has(b.u) && heavy.has(b.v)) { nb.set(b.u, [...(nb.get(b.u) ?? []), b.v]); nb.set(b.v, [...(nb.get(b.v) ?? []), b.u]); }
  const seen = new Set<number>();
  let n = 0;
  for (const s of heavy) {
    if (seen.has(s)) continue;
    n++;
    const left = [s];
    seen.add(s);
    // bounded: each atom goes on the list once
    while (left.length) for (const t of nb.get(left.pop()!) ?? []) if (!seen.has(t)) { seen.add(t); left.push(t); }
  }
  return n;
}

/**
 * What goes on the drawing for each drawn atom: its row's charge, or for a label written out as
 * several atoms (NO₂, CF₃, OMe) the whole group's charge, its hydrogens' included. `rowAtoms`: the
 * network's atom for each row.
 */
export function drawnCharges(rows: AtomRow[], res: ChargeMoleculeResult, rowAtoms: number[]): Map<number, number> {
  const members = new Map<number, number[]>();
  rows.forEach((r, k) => { if (r.owner !== null) { const l = members.get(r.owner) ?? []; l.push(k); members.set(r.owner, l); } });
  const out = new Map<number, number>();
  for (const [owner, ks] of members) {
    if (ks.length === 1) { out.set(owner, rows[ks[0]].q); continue; }
    out.set(owner, ks.reduce((t, k) => t + res.atoms[rowAtoms[k]].qUnit, 0));
  }
  return out;
}

const INFO = 'Predicted by a neural network trained on DFT charges (PBE0/def2-SVP, intrinsic atomic orbitals, in implicit water). '
  + 'A partial charge shows how electron density is shared, not the formal charge: an atom drawn with a + can still have a negative partial charge when the positive charge is spread over its neighbors and hydrogens. '
  + 'Hydrogens on Carbon (the default) adds the hydrogens\' charges to carbon only; Atoms Alone leaves them out everywhere; Hydrogens Added adds them to every atom. '
  + 'It covers H, B, C, N, O, F, Si, P, S, Cl, Se, Br and I; a lone metal or halide ion of a salt is listed with its formal charge. '
  + 'With the default, the ± range held the calculated charge for about 9 in 10 atoms in tests. A label such as NO₂ shows its whole group\'s charge on the drawing.';

/** Where Show on Drawing, Color or Values, and the hydrogens choice are kept. */
const PREFS_KEY = 'ci-charges-draw';

/** The most structures whose predictions are kept to go back to. */
const KEPT = 24;

export class ChargePanel {
  private items: (ChargeItem | null)[] = [];
  private shown = new Map<number, { rows: AtomRow[]; drawn: Map<number, number> }>();
  private got = new Map<string, Promise<Got>>();
  private hot: number[] = [];
  private marks = false;
  /** Whether sections start open: the last one opened or closed by hand says. */
  private opened = false;
  mode: ChargeMode = 'color';
  hydrogens: ChargeHydrogens = 'carbon';
  private seq = 0;

  constructor(private host: ChargeHost) {
    // (the last choices are kept, as the NMR section keeps its own)
    try {
      const k = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as { mode?: unknown; hydrogens?: unknown; marks?: unknown };
      if (k.mode === 'color' || k.mode === 'values') this.mode = k.mode;
      if (k.hydrogens === 'carbon' || k.hydrogens === 'alone' || k.hydrogens === 'added') this.hydrogens = k.hydrogens;
      if (k.marks === true) this.marks = true;
    } catch { /* none kept, or unreadable: the defaults */ }
  }

  private keep(): void {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify({ mode: this.mode, hydrogens: this.hydrogens, marks: this.marks })); } catch { /* storage full or off: not kept */ }
  }

  /** Adds a Partial Charges section to each structure's block in the panel (after the panel is rebuilt), where the block has a place for it. */
  attach(panel: HTMLElement, items: (ChargeItem | null)[]): void {
    this.items = items;
    this.shown.clear();
    this.hot = [];
    const seq = ++this.seq;
    const frags = [...panel.querySelectorAll<HTMLElement>(':scope > .frag')];
    items.forEach((item, i) => {
      const slot = frags[i]?.querySelector('.an-charge-slot');
      if (!slot) return;
      // (no section: in Customize, the row keeps its name, as the other rows do; elsewhere nothing is left)
      if (!item) { if (slot.closest('.an-sec')) slot.replaceWith(Object.assign(document.createElement('span'), { className: 'muted small', textContent: 'Partial charges (predicted)' })); else slot.remove(); return; }
      const d = document.createElement('details');
      d.className = 'charges';
      d.dataset.item = String(i);
      d.open = this.opened;
      d.innerHTML = `<summary>Partial charges (predicted) <span class="info-icon" tabindex="0" role="img" title="${esc(INFO)}" aria-label="About partial charges">i</span></summary><div class="ch-body"></div>`;
      // (the toggle event that setting `open` above fires is not a person's choice, and is skipped)
      let initial = d.open;
      d.addEventListener('toggle', () => {
        if (initial && d.open) { initial = false; return; }
        initial = false;
        this.opened = d.open;
        if (d.open) void this.fill(i, d, seq); else this.host.redraw();
      });
      slot.replaceWith(d);
      upgradeInfoIcons(d);
      if (d.open) void this.fill(i, d, seq);
    });
    this.host.redraw();
  }

  /** The prediction for a structure: made once for its molfile and kept (the last few), a failure not kept. */
  private predict(molblock: string): Promise<Got> {
    let p = this.got.get(molblock);
    if (p) { this.got.delete(molblock); this.got.set(molblock, p); return p; }
    p = (async (): Promise<Got> => {
      const g = await this.host.graph(molblock);
      const { graph, atomOf } = chargeGraph(g);
      if (!graph.z.length) return { why: 'This structure has no atoms other than hydrogen, so there are no partial charges to show.' };
      const res = await predictCharges(this.host.url, graph);
      if (!res) throw new Error('The partial charge network couldn\'t be loaded. Check the connection and open this again.');
      return { g, atomOf, res };
    })();
    this.got.set(molblock, p);
    const mine = p;
    p.catch(() => { if (this.got.get(molblock) === mine) this.got.delete(molblock); });
    while (this.got.size > KEPT) this.got.delete(this.got.keys().next().value!);
    return p;
  }

  private async fill(i: number, d: HTMLDetailsElement, seq: number): Promise<void> {
    const item = this.items[i], body = d.querySelector<HTMLElement>('.ch-body');
    if (!item || !body) return;
    if (item.problem) { this.shown.delete(i); body.innerHTML = `<p class="muted small">${esc(item.problem)}</p>`; return; }
    if (!body.childElementCount) body.innerHTML = '<p class="muted small">Predicting…</p>';
    let got: Got;
    try {
      got = await this.predict(item.molblock);
    } catch (e) {
      got = { why: e instanceof Error ? e.message : String(e) };
    }
    if (seq !== this.seq) return;
    this.render(i, d, got);
    this.host.redraw();
  }

  private render(i: number, d: HTMLDetailsElement, got: Got): void {
    const item = this.items[i], body = d.querySelector<HTMLElement>('.ch-body');
    if (!item || !body) return;
    if ('why' in got) { this.shown.delete(i); body.innerHTML = `<p class="muted small">${esc(got.why)}</p>`; return; }
    const { res } = got;
    const rowAtoms: number[] = [];
    res.atoms.forEach((a, k) => { if (a.supported) rowAtoms.push(k); });
    const rows = chargeRows(got.g, res, got.atomOf, item, this.hydrogens);
    this.shown.set(i, { rows, drawn: drawnCharges(rows, res, rowAtoms) });
    const pieces = molecules(got.g, res, got.atomOf);
    const why = !rows.length ? 'This structure has an element the network doesn\'t cover.'
      : res.unsupportedAtoms.length ? 'Part of this structure has an element the network doesn\'t cover; that part is left out.'
      : pieces > 1 ? `These are ${pieces} separate molecules or ions, each predicted on its own, not as they affect each other.` : '';
    const opt = (v: string, label: string, cur: string) => `<option value="${v}"${v === cur ? ' selected' : ''}>${label}</option>`;
    const value = (r: AtomRow) => `<span style="color:${chargeColor(r.q)}">${chargeText(r.q)}</span>${r.ion ? ' <span class="muted small" title="A lone ion of a salt: its formal charge, not predicted">ion</span>' : Number.isFinite(r.err) ? ` <span class="muted small">± ${Math.max(0.01, r.err).toFixed(2)}</span>` : ''}`;
    body.innerHTML = `${why ? `<p class="muted small">${esc(why)}</p>` : ''}${rows.length ? `<div class="an-buttons"><button type="button" class="ch-marks" aria-pressed="${this.marks}" title="Show the partial charges on the drawing">Show on Drawing</button><select class="ch-mode" title="What Show on Drawing shows: dots sized by the charge (red negative, blue positive), or the values">${opt('color', 'Color', this.mode)}${opt('values', 'Values', this.mode)}</select><select class="ch-h" title="Hydrogens on Carbon: carbon with its hydrogens' charges added, other atoms alone. Atoms Alone: no atom has its hydrogens' charges added. Hydrogens Added: every atom has them added. The ± range is for Hydrogens on Carbon only">${opt('carbon', 'Hydrogens on Carbon', this.hydrogens)}${opt('alone', 'Atoms Alone', this.hydrogens)}${opt('added', 'Hydrogens Added', this.hydrogens)}</select></div>
      <table class="an-table ch-table">${rows.map((r, k) => `<tr data-k="${k}"><th>${r.label}</th><td>${value(r)}</td></tr>`).join('')}</table>` : ''}`;
    body.querySelector('.ch-marks')?.addEventListener('click', () => {
      this.marks = !this.marks;
      for (const b of document.querySelectorAll('.ch-marks')) b.setAttribute('aria-pressed', String(this.marks));
      this.keep();
      this.host.redraw();
    });
    // duplicate-ok: as the NMR section's Show on Drawing choice, for this section's own buttons
    body.querySelector<HTMLSelectElement>('.ch-mode')?.addEventListener('change', (e) => {
      this.mode = (e.target as HTMLSelectElement).value as ChargeMode;
      for (const x of document.querySelectorAll<HTMLSelectElement>('.ch-mode')) x.value = this.mode;
      if (!this.marks) { this.marks = true; for (const b of document.querySelectorAll('.ch-marks')) b.setAttribute('aria-pressed', 'true'); }
      this.keep();
      this.host.redraw();
    });
    body.querySelector<HTMLSelectElement>('.ch-h')?.addEventListener('change', (e) => {
      this.hydrogens = (e.target as HTMLSelectElement).value as ChargeHydrogens;
      this.keep();
      // (the kept predictions are shown again with the new choice: nothing is predicted again, and the choice keeps the focus)
      for (const el of document.querySelectorAll<HTMLDetailsElement>('details.charges')) {
        if (!el.open) continue;
        const k = Number(el.dataset.item), it = this.items[k];
        if (!it) continue;
        void this.predict(it.molblock).then((g) => {
          if (this.items[k] !== it) return;
          this.render(k, el, g);
          if (el === d) el.querySelector<HTMLSelectElement>('.ch-h')?.focus();
          this.host.redraw();
        }, () => {});
      }
    });
    for (const tr of body.querySelectorAll<HTMLElement>('tr[data-k]')) {
      const r = rows[Number(tr.dataset.k)];
      tr.addEventListener('mouseenter', () => { this.hot = r.owner !== null ? [r.owner] : []; this.host.redraw(); });
      tr.addEventListener('mouseleave', () => { this.hot = []; this.host.redraw(); });
    }
  }

  private open(): { rows: AtomRow[]; drawn: Map<number, number> }[] {
    return [...this.shown].filter(([i]) => document.querySelector<HTMLDetailsElement>(`details.charges[data-item="${i}"]`)?.open).map(([, s]) => s);
  }

  /** The charges on the drawing (overlay, drawing coordinates): for open sections, with Show on Drawing on, and the hovered row's atom. */
  drawMarks(ctx: CanvasRenderingContext2D, scale: number, atom: (id: number) => { x: number; y: number } | undefined, neighbours: (id: number) => { x: number; y: number }[], accent: string, dark = false): void {
    const open = this.open();
    if (!open.length) return;
    const px = 1 / scale;
    ctx.save();
    if (this.marks) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const s of open) for (const [id, q] of s.drawn) {
        const p = atom(id);
        if (!p || !Number.isFinite(q)) continue;
        if (this.mode === 'color') {
          // (a dot's radius grows with the square root of the charge, so its area with the charge, up to about 2; one under 0.02 gets none)
          if (Math.abs(q) < 0.02) continue;
          const rad = Math.min(18, 3 + 10 * Math.sqrt(Math.abs(q))) * px;
          ctx.fillStyle = chargeColor(q, 0.32);
          ctx.beginPath(); ctx.arc(p.x, p.y, rad, 0, Math.PI * 2); ctx.fill();
        } else {
          // (on the side away from the atom's bonds, up when it has none or they cancel)
          let ux = 0, uy = 0;
          for (const n of neighbours(id)) { const d = Math.hypot(n.x - p.x, n.y - p.y) || 1; ux -= (n.x - p.x) / d; uy -= (n.y - p.y) / d; }
          const len = Math.hypot(ux, uy);
          if (len < 0.3) { ux = 0; uy = -1; } else { ux /= len; uy /= len; }
          const t = chargeText(q), x = p.x + ux * 14 * px, y = p.y + uy * 12 * px;
          ctx.font = `600 ${9.5 * px}px system-ui, sans-serif`;
          const w = ctx.measureText(t).width;
          // (a paper-colored backing keeps the number clear of bonds it crosses)
          ctx.fillStyle = dark ? 'rgba(30,36,43,0.85)' : 'rgba(255,255,255,0.85)';
          ctx.fillRect(x - w / 2 - 1.5 * px, y - 6 * px, w + 3 * px, 12 * px);
          ctx.fillStyle = chargeColor(q);
          ctx.fillText(t, x, y + 0.5 * px);
        }
      }
    }
    ctx.strokeStyle = accent; ctx.lineWidth = 2 * px;
    // (only an atom of a section still open: one closed while its row was hovered leaves no ring)
    for (const id of this.hot.filter((h) => open.some((s) => s.drawn.has(h)))) { const p = atom(id); if (p) { ctx.beginPath(); ctx.arc(p.x, p.y, 8 * px, 0, Math.PI * 2); ctx.stroke(); } }
    ctx.restore();
  }
}
