// Analysis ▸ Partial Charges: each atom's predicted partial charge (src/chem/charge), in a section of
// its own under each structure's analysis, as a list and on the drawing (colored dots or the values).
// Worked out only when the section is open, in the background.

import { chargeGraph } from '../chem/charge/charge-graph';
import { predictCharges } from '../chem/charge/charge-client';
import type { ChargeAtomResult } from '../chem/charge/charge-net';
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

/** A structure of the panel: its molfile, and the drawing's atom for each molfile atom (-1: none). */
export interface ChargeItem { molblock: string; map: readonly number[] }

/** What Show on Drawing shows: colored dots whose size is the charge, or the numbers. */
export type ChargeMode = 'color' | 'values';
/** Whether a heavy atom's charge has its hydrogens' added in (qUnit), or is the atom's alone except on carbon (qDisplay, the default). */
export type ChargeHydrogens = 'apart' | 'added';

/**
 * How much the network's own error estimate is widened for what is shown. On 1,728 atoms of three
 * benchmark sets held out from training (textbook molecules, drug-like molecules and unusual ones,
 * with PBE0/def2-SVP IAO charges in implicit water), the estimate as given covers the calculated
 * charge for 68 % of atoms, twice it for 87 % and 2.5 times it for 92 %.
 */
export const ERROR_WIDEN = 2;

interface AtomRow { id: number | null; label: string; q: number; err: number }
interface Shown { rows: AtomRow[]; why?: string }

/** A charge as written in the list and on the drawing: a sign always, a real minus, two decimals. */
export function chargeText(q: number): string {
  const s = Math.abs(q).toFixed(2);
  if (s === '0.00') return '0.00';
  return (q < 0 ? '−' : '+') + s;
}

/** The color of a charge on the drawing: red for negative (electron-rich), blue for positive, as on electrostatic potential maps. */
export function chargeColor(q: number, alpha = 1): string {
  // (gray for a charge that shows as 0.00)
  if (Math.abs(q) < 0.005) return `rgba(110,110,110,${alpha})`;
  return q < 0 ? `rgba(214,39,40,${alpha})` : `rgba(31,119,180,${alpha})`;
}

/** The rows of a structure's list: each heavy atom numbered within its element (C1, C2, O1), in the molfile's order. */
export function chargeRows(g: NamerGraph, atoms: ChargeAtomResult[], atomOf: number[], map: readonly number[], hydrogens: ChargeHydrogens): AtomRow[] {
  const count = new Map<string, number>();
  return atoms.map((a, k) => {
    const i = atomOf[k], el = g.atoms[i].el, n = (count.get(el) ?? 0) + 1;
    count.set(el, n);
    const q = hydrogens === 'added' ? a.qUnit : a.qDisplay;
    const id = map[i];
    return { id: id !== undefined && id >= 0 ? id : null, label: `${el}${n}`, q, err: ERROR_WIDEN * a.errorBar };
  });
}

const INFO = 'Predicted by a neural network trained on DFT charges (PBE0/def2-SVP, intrinsic atomic orbitals, in implicit water). '
  + '± is the expected error. A partial charge shows how electron density is shared, not the formal charge: an atom drawn with a + can still have a negative partial charge when the positive charge is spread over its neighbors and hydrogens. '
  + 'On carbon the hydrogens\' charges are added to it; choose Hydrogens Added to add them on every atom.';

export class ChargePanel {
  private items: (ChargeItem | null)[] = [];
  private shown = new Map<number, Shown>();
  private hot: number[] = [];
  private marks = false;
  mode: ChargeMode = 'color';
  hydrogens: ChargeHydrogens = 'apart';
  private seq = 0;

  constructor(private host: ChargeHost) {}

  /** Adds a Partial Charges section to each structure's block in the panel (after the panel is rebuilt), where the block has a place for it. */
  attach(panel: HTMLElement, items: (ChargeItem | null)[]): void {
    this.items = items;
    this.shown.clear();
    this.hot = [];
    const seq = ++this.seq;
    const frags = [...panel.querySelectorAll<HTMLElement>(':scope > .frag')];
    items.forEach((item, i) => {
      const slot = frags[i]?.querySelector('.an-charge-slot');
      if (!item || !slot) return;
      const d = document.createElement('details');
      d.className = 'charges';
      d.dataset.item = String(i);
      d.innerHTML = `<summary>Partial Charges <span class="info-icon" tabindex="0" role="img" title="${INFO}" aria-label="About partial charges">i</span></summary><div class="ch-body"></div>`;
      d.addEventListener('toggle', () => { if (d.open) void this.fill(i, d, seq); this.host.redraw(); });
      slot.replaceWith(d);
      upgradeInfoIcons(d);
    });
    this.host.redraw();
  }

  private async fill(i: number, d: HTMLDetailsElement, seq: number): Promise<void> {
    const item = this.items[i], body = d.querySelector<HTMLElement>('.ch-body');
    if (!item || !body) return;
    body.innerHTML = '<p class="muted small">Predicting…</p>';
    let shown: Shown;
    try {
      const g = await this.host.graph(item.molblock);
      const { graph, atomOf } = chargeGraph(g);
      const res = await predictCharges(this.host.url, graph);
      if (seq !== this.seq) return;
      if (!res) shown = { rows: [], why: 'The partial charge network couldn\'t be loaded. Check the connection and open this again.' };
      else if (res.unsupportedAtoms.length === res.atoms.length) shown = { rows: [], why: 'Partial charges cover H, B, C, N, O, F, Si, P, S, Cl, Se, Br and I. This structure has another element.' };
      else {
        const rows = chargeRows(g, res.atoms, atomOf, item.map, this.hydrogens).filter((_, k) => res.atoms[k].supported && !res.atoms[k].isSpectatorIon);
        shown = { rows, ...(res.unsupportedAtoms.length ? { why: 'Part of this structure has an element the network doesn\'t cover; that part is left out.' } : {}) };
      }
    } catch (e) {
      if (seq !== this.seq) return;
      shown = { rows: [], why: e instanceof Error ? e.message : String(e) };
    }
    this.shown.set(i, shown);
    this.render(i, d, seq);
    this.host.redraw();
  }

  private render(i: number, d: HTMLDetailsElement, seq: number): void {
    const s = this.shown.get(i), body = d.querySelector<HTMLElement>('.ch-body');
    if (!s || !body) return;
    const opt = (v: string, label: string, cur: string) => `<option value="${v}"${v === cur ? ' selected' : ''}>${label}</option>`;
    body.innerHTML = `${s.why ? `<p class="muted small">${s.why}</p>` : ''}${s.rows.length ? `<div class="an-buttons"><button type="button" class="ch-marks" aria-pressed="${this.marks}" title="Show the partial charges on the drawing">Show on Drawing</button><select class="ch-mode" title="What Show on Drawing shows: dots sized by the charge (red negative, blue positive), or the values">${opt('color', 'Color', this.mode)}${opt('values', 'Values', this.mode)}</select><select class="ch-h" title="Hydrogens Apart: each heteroatom's own charge (its hydrogens' charges are added to carbon only). Hydrogens Added: every atom's charge with its hydrogens' added in">${opt('apart', 'Hydrogens Apart', this.hydrogens)}${opt('added', 'Hydrogens Added', this.hydrogens)}</select></div>
      <table class="an-table ch-table">${s.rows.map((r, k) => `<tr data-k="${k}"><th>${r.label}</th><td><span style="color:${chargeColor(r.q)}">${chargeText(r.q)}</span> <span class="muted small">± ${r.err.toFixed(2)}</span></td></tr>`).join('')}</table>` : ''}`;
    body.querySelector('.ch-marks')?.addEventListener('click', () => {
      this.marks = !this.marks;
      for (const b of document.querySelectorAll('.ch-marks')) b.setAttribute('aria-pressed', String(this.marks));
      this.host.redraw();
    });
// duplicate-ok: as the NMR section's Show on Drawing choice, for this section's own buttons
    body.querySelector<HTMLSelectElement>('.ch-mode')?.addEventListener('change', (e) => {
      this.mode = (e.target as HTMLSelectElement).value as ChargeMode;
      for (const x of document.querySelectorAll<HTMLSelectElement>('.ch-mode')) x.value = this.mode;
      if (!this.marks) { this.marks = true; for (const b of document.querySelectorAll('.ch-marks')) b.setAttribute('aria-pressed', 'true'); }
      this.host.redraw();
    });
    body.querySelector<HTMLSelectElement>('.ch-h')?.addEventListener('change', (e) => {
      this.hydrogens = (e.target as HTMLSelectElement).value as ChargeHydrogens;
      // (every open section is worked out again with the new choice)
      for (const el of document.querySelectorAll<HTMLDetailsElement>('details.charges')) if (el.open) void this.fill(Number(el.dataset.item), el, seq);
    });
    for (const tr of body.querySelectorAll<HTMLElement>('tr[data-k]')) {
      const r = s.rows[Number(tr.dataset.k)];
      tr.addEventListener('mouseenter', () => { this.hot = r.id !== null ? [r.id] : []; this.host.redraw(); });
      tr.addEventListener('mouseleave', () => { this.hot = []; this.host.redraw(); });
    }
  }

  private open(): Shown[] {
    return [...this.shown].filter(([i]) => document.querySelector<HTMLDetailsElement>(`details.charges[data-item="${i}"]`)?.open).map(([, s]) => s);
  }

  /** The charges on the drawing (overlay, drawing coordinates): for open sections, with Show on Drawing on, and the hovered row's atom. */
  drawMarks(ctx: CanvasRenderingContext2D, scale: number, atom: (id: number) => { x: number; y: number } | undefined, neighbours: (id: number) => { x: number; y: number }[], accent: string): void {
    const open = this.open();
    if (!open.length) return;
    const px = 1 / scale;
    ctx.save();
    if (this.marks) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const s of open) for (const r of s.rows) {
        const p = r.id !== null ? atom(r.id) : undefined;
        if (!p || !Number.isFinite(r.q)) continue;
        if (this.mode === 'color') {
          // (area grows with the charge; a charge under 0.02 gets no dot)
          if (Math.abs(r.q) < 0.02) continue;
          const rad = Math.min(14, 4 + 14 * Math.sqrt(Math.abs(r.q))) * px;
          ctx.fillStyle = chargeColor(r.q, 0.32);
          ctx.beginPath(); ctx.arc(p.x, p.y, rad, 0, Math.PI * 2); ctx.fill();
        } else {
          // (on the side away from the atom's bonds, up when it has none or they cancel)
          let ux = 0, uy = 0;
          for (const n of neighbours(r.id!)) { const d = Math.hypot(n.x - p.x, n.y - p.y) || 1; ux -= (n.x - p.x) / d; uy -= (n.y - p.y) / d; }
          const len = Math.hypot(ux, uy);
          if (len < 0.3) { ux = 0; uy = -1; } else { ux /= len; uy /= len; }
          const t = chargeText(r.q), x = p.x + ux * 14 * px, y = p.y + uy * 12 * px;
          ctx.font = `600 ${9.5 * px}px system-ui, sans-serif`;
          const w = ctx.measureText(t).width;
          ctx.fillStyle = 'rgba(255,255,255,0.85)';
          ctx.fillRect(x - w / 2 - 1.5 * px, y - 6 * px, w + 3 * px, 12 * px);
          ctx.fillStyle = chargeColor(r.q);
          ctx.fillText(t, x, y + 0.5 * px);
        }
      }
    }
    ctx.strokeStyle = accent; ctx.lineWidth = 2 * px;
    for (const id of this.hot) { const p = atom(id); if (p) { ctx.beginPath(); ctx.arc(p.x, p.y, 8 * px, 0, Math.PI * 2); ctx.stroke(); } }
    ctx.restore();
  }
}
