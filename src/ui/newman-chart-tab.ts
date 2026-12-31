// The Newman Projection window's Energy Chart tab: a relaxed scan of the bond (MMFF94s+, or
// GFN2-xTB energies at those shapes), drawn as a torsional energy chart like a textbook figure
// of butane, with which groups the torsion is between, the step, the projections, names, units
// and barrier arrows. Copy Data puts the scan on the clipboard for a spreadsheet.

import type { EnergyMethod } from '../chem/energy-method';
import { infoIcon, setInfo } from './info-tip';
import { bindSizeInputs } from './size-units';

/** What the chart tab settles on. */
export interface ChartChoice {
  /** The torsion is between front group `a` and back group `d` (3-D model atoms). */
  a: number;
  d: number;
  step: number;
  insets: 'all' | 'minima' | 'none';
  names: 'textbook' | 'klyne' | 'none';
  unit: 'kcal/mol' | 'kJ/mol';
  barriers: boolean;
  /** The boxed sawhorse with the eye above the plot. */
  sawhorse: boolean;
  method: EnergyMethod;
  /** Where the maxima's projections go: in a row above the plot, or each above its own peak. */
  layout: 'rows' | 'follow';
  /** Plot width and height in points (defaults to 26 × 14.4 = 374 by 8 × 14.4 = 115 pt). */
  w?: number;
  h?: number;
}

export interface ChartHost<S> {
  /** The pairs of groups the torsion can be between, the biggest pair first. */
  pairs(reversed: boolean): Promise<{ label: string; a: number; d: number }[]>;
  /** Scan the bond (`progress` tells how far it has got). Rejects with a readable reason. */
  scan(reversed: boolean, c: ChartChoice, progress: (text: string) => void): Promise<S>;
  paint(reversed: boolean, c: ChartChoice, scan: S, canvas: HTMLCanvasElement): void;
  copy(c: ChartChoice, scan: S): void;
  /** What a finished scan really was, for the "i" note (left out, the note stays the general one). */
  ran?(scan: S): ScanRan;
}

/** What a scan really was, for its note. */
export interface ScanRan {
  /** Everything else relaxed at each angle (true), or the bond only turned (false). */
  relaxed: boolean;
  /** What gave the energies, when not the MMFF94s+ scan itself: "GFN2-xTB (ALPB water)". */
  energies?: string;
}

/** The scan's note, from what the scan says it was, not from the choice asked for: one that couldn't relax its shapes isn't called relaxed. */
export function scanNote(step: number, ran: ScanRan): string {
  const kind = ran.relaxed ? 'relaxed' : 'rigid';
  const energies = ran.energies ? `${ran.energies} energies at MMFF94s+ ${kind} shapes` : 'MMFF94s+';
  const how = ran.relaxed ? 'the torsion held at each angle and everything else relaxed' : 'the bond turned to each angle and the rest of the molecule left as it was';
  return `A ${kind} scan in ${step}° steps: ${how} (${energies}), fitted with a cosine series.`;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Methods this copy of the app can't run stay in the menu, dimmed, saying what they need. */
export function offerMethods(menu: HTMLSelectElement, canUse: Record<EnergyMethod, boolean>): void {
  const needs: Partial<Record<EnergyMethod, string>> = { engine: '3-D engine (desktop app for Windows and Linux)', xtb: 'GFN2-xTB (desktop app with xtb installed)' };
  for (const o of menu.options) {
    const m = o.value as EnergyMethod;
    if (!canUse[m] && needs[m]) { o.disabled = true; o.textContent = needs[m]!; }
  }
}

/** Fill the tab's page and run it; returns what the window needs to show, scan and insert it. */
export function chartTab<S>(page: HTMLElement, host: ChartHost<S>, start: Omit<ChartChoice, 'a' | 'd'>, reversed: () => boolean, canUse: Record<EnergyMethod, boolean>, changed: () => void, reverse: () => void = () => {}) {
  const defaultW = Math.round(26 * 14.4);
  const defaultH = Math.round(8 * 14.4);
  page.innerHTML = `<div class="dlg-periph-bar np-chart-periph">
      <label class="ask-row"><span>Torsion between</span><select name="pair"></select></label>
      <label class="ask-row"><span>Step</span><select name="step"><option value="5">5°</option><option value="10">10°</option><option value="15">15°</option><option value="30">30° (quick)</option></select></label>
      <label class="ask-row"><span>Energies</span><select name="cmethod"><option value="mmff">MMFF94s+ (relaxed scan)</option><option value="engine">3-D engine single-point (built-in)</option><option value="xtb">GFN2-xTB single-point (local xtb)</option></select></label>
      <button type="button" data-act="swap" title="Look down the bond from the other end (swap front and back carbons)">Reverse Direction</button>
      <label class="ask-row"><span>Size</span><span class="energy-pair"><input name="w" type="number" min="120" step="any" aria-label="Width" /> × <input name="h" type="number" min="50" step="any" aria-label="Height" /> <select name="size-unit" aria-label="Size unit"></select></span></label>
    </div>
    <div class="np-chart-box">
      <canvas class="np-chart hero-preview-canvas" role="img" aria-label="Torsional energy chart"></canvas>
      <p class="small np-chart-status" aria-live="polite"></p>
    </div>
    <div class="dlg-periph-bar np-chart-grid">
      <label class="ask-row"><span>Layout</span><select name="layout"><option value="rows">Projections in rows</option><option value="follow">Projections above each peak</option></select></label>
      <label class="ask-row"><span>Projections</span><select name="insets"><option value="all">At every minimum and maximum</option><option value="minima">At the minima</option><option value="none">None</option></select></label>
      <label class="ask-row"><span>Names</span><select name="names"><option value="textbook">Textbook (gauche, eclipsed, anti…)</option><option value="klyne">Klyne–Prelog (synclinal…)</option><option value="none">None</option></select></label>
      <label class="ask-row"><span>Units</span><select name="unit"><option value="kcal/mol">kcal/mol</option><option value="kJ/mol">kJ/mol</option></select></label>
    </div>
    <div class="dlg-periph-opts np-chart-opts">
      <label class="ask-row ask-check"><input name="barriers" type="checkbox" /><span>Energies and Barrier Arrows</span></label>
      <label class="ask-row ask-check"><input name="sawhorse" type="checkbox" /><span>Sawhorse with Viewing Mark</span></label>
      <button type="button" class="np-copy-btn" data-act="copy" title="Copy each angle and its energy, tab-separated, to paste into a spreadsheet">Copy Data</button>
    </div>`;
  const $ = <T extends Element>(q: string) => page.querySelector<T>(q)!;
  const canvas = $<HTMLCanvasElement>('.np-chart');
  const status = $<HTMLParagraphElement>('.np-chart-status');
  const pairSel = $<HTMLSelectElement>('select[name=pair]');
  const methodSel = $<HTMLSelectElement>('select[name=cmethod]');
  offerMethods(methodSel, canUse);
  let pairs: { label: string; a: number; d: number }[] = [];
  let scan: S | null = null;
  let asked = 0;
  const c: ChartChoice = {
    ...start,
    a: -1,
    d: -1,
    method: canUse[start.method] ? start.method : 'mmff',
    w: start.w ?? defaultW,
    h: start.h ?? defaultH,
  };
  const sizeBox = bindSizeInputs(
    $<HTMLInputElement>('input[name=w]'),
    $<HTMLInputElement>('input[name=h]'),
    $<HTMLSelectElement>('select[name="size-unit"]'),
    c.w!,
    c.h!,
    { w: 120, h: 50 },
    () => {
      const { w, h } = sizeBox.getPt();
      c.w = w;
      c.h = h;
      paint();
    },
  );
  $<HTMLSelectElement>('select[name=step]').value = String(c.step);
  $<HTMLSelectElement>('select[name=insets]').value = c.insets;
  $<HTMLSelectElement>('select[name=layout]').value = c.layout;
  // (before a scan has finished, or after one failed: says nothing of what a scan was)
  const scanTip = 'The angle between the points of the scan. A cosine series is fitted through their energies.';
  const scanInfo = infoIcon(scanTip);
  $<HTMLElement>('select[name=step]').previousElementSibling!.append(' ', scanInfo);
  $<HTMLSelectElement>('select[name=names]').value = c.names;
  $<HTMLSelectElement>('select[name=unit]').value = c.unit;
  methodSel.value = c.method;
  $<HTMLInputElement>('input[name=barriers]').checked = c.barriers;
  $<HTMLInputElement>('input[name=sawhorse]').checked = c.sawhorse;
  page.querySelector('[data-act="swap"]')?.addEventListener('click', reverse);

  const paint = () => { if (scan) { try { host.paint(reversed(), c, scan, canvas); } catch { /* next change */ } } };
  /** Scans started and not yet answered, stopped or not (what Stop would have to end). */
  let inFlight = 0;
  const run = async () => {
    const ask = ++asked;
    inFlight++;
    try { await scanOnce(ask); } finally { inFlight--; }
  };
  const scanOnce = async (ask: number, note = ''): Promise<void> => {
    scan = null;
    changed();
    const ctx = canvas.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    status.textContent = 'Scanning the bond…';
    // (the note of the scan before is not this one's: a scan that fails keeps no note of another's)
    setInfo(scanInfo, scanTip);
    try {
      if (!pairs.length || c.a < 0) {
        pairs = await host.pairs(reversed());
        if (ask !== asked) return;
        pairSel.innerHTML = pairs.map((p, i) => `<option value="${i}">${esc(p.label)}</option>`).join('');
        if (!pairs.length) throw new Error('This bond has no groups to measure a torsion between.');
        c.a = pairs[0].a; c.d = pairs[0].d;
      }
      // (the choice as it is now: one changed while this scan runs starts a scan of its own, and
      // must not change what this one measures or which method it is kept under)
      const choice = { ...c };
      const got = await host.scan(reversed(), choice, (t) => { if (ask === asked) status.textContent = t; });
      if (ask !== asked) return;
      scan = got;
      status.textContent = note;
      if (host.ran) setInfo(scanInfo, scanNote(choice.step, host.ran(got)));
      paint();
    } catch (e) {
      if (ask !== asked) return;
      const msg = (e as Error)?.message ?? String(e);
      status.textContent = msg === 'stopped' ? '' : msg;
      // (the engine can't be used here, or not for this structure: MMFF94s+ instead, as for the conformers)
      if (c.method === 'engine' && pairs.length && msg !== 'stopped') {
        c.method = 'mmff';
        methodSel.value = 'mmff';
        return scanOnce(ask, `${msg.replace(/\.?$/, '.')} Using MMFF94s+ instead.`);
      }
    }
    changed();
  };
  pairSel.addEventListener('change', () => { const p = pairs[Number(pairSel.value)]; if (p) { c.a = p.a; c.d = p.d; void run(); } });
  $<HTMLSelectElement>('select[name=step]').addEventListener('change', (e) => { c.step = Number((e.target as HTMLSelectElement).value) || 10; void run(); });
  methodSel.addEventListener('change', () => { c.method = methodSel.value as EnergyMethod; void run(); });
  for (const [name, key] of [['insets', 'insets'], ['names', 'names'], ['unit', 'unit'], ['layout', 'layout']] as const) {
    $<HTMLSelectElement>(`select[name=${name}]`).addEventListener('change', (e) => { (c as unknown as Record<string, string>)[key] = (e.target as HTMLSelectElement).value; paint(); });
  }
  $<HTMLInputElement>('input[name=barriers]').addEventListener('change', (e) => { c.barriers = (e.target as HTMLInputElement).checked; paint(); });
  $<HTMLInputElement>('input[name=sawhorse]').addEventListener('change', (e) => { c.sawhorse = (e.target as HTMLInputElement).checked; paint(); });
  $<HTMLButtonElement>('[data-act=copy]').addEventListener('click', () => { if (scan) host.copy(c, scan); });

  return {
    /** Start (or start again, after the end looked from changed). */
    open(again = false) { if (again) { pairs = []; c.a = -1; } if (again || (!scan && asked === 0)) void run(); else paint(); },
    stop() { asked++; },
    /** A scan of this tab is still running (so stopping the shared workers would end its work, not just another window's). */
    busy() { return inFlight > 0; },
    result(): { chart: ChartChoice; scan: S } | null {
      return scan ? { chart: { ...c, ...sizeBox.getPt() }, scan } : null;
    },
  };
}
