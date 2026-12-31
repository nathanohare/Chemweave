// Settings ▸ Newman Projections: defaults, substituent label typography and steric-rank colors,
// Newman circle/dot/eclipsed/ring-arc geometry, sawhorse stereochemistry and eye viewing symbol,
// and torsional energy chart defaults — with live staggered, sawhorse, eclipsed and ring
// previews on the right and a full-width torsional energy chart preview at the bottom.

import type { EnergyMethod } from '../chem/energy-method';
import { previewSlot, showDialog } from './dialog-host';
import { infoFromAttrs } from './info-tip';
import { bindNumericStep, setAutoNumber, stepButtons } from './num-range';
import { popupHost } from './popup-host';
import { FONT_GROUPS } from '../fonts';
import { DEFAULT_NEWMAN_PREFS, type EyeStyle, type NewmanLook, type NewmanPrefs, type RankLook } from '../design/newman-prefs';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}): HTMLElementTagNameMap[K] => Object.assign(document.createElement(tag), props);

/** Ready-made color presets for the three substituent steric ranks. */
const PRESETS: Record<string, RankLook[]> = {
  red: [{ color: '#e00000', bold: false, italic: false, bond: false }, { color: '#000000', bold: false, italic: false, bond: false }, { color: '#000000', bold: false, italic: false, bond: false }],
  rbb: [{ color: '#e00000', bold: false, italic: false, bond: false }, { color: '#1a56db', bold: false, italic: false, bond: false }, { color: '#000000', bold: false, italic: false, bond: false }],
  black: [0, 1, 2].map(() => ({ color: '#000000', bold: false, italic: false, bond: false })),
};

export interface NewmanPreviewCanvases {
  staggered: HTMLCanvasElement;
  sawhorse: HTMLCanvasElement;
  eclipsed: HTMLCanvasElement;
  ring: HTMLCanvasElement;
}

export interface NewmanSettingsPreviews {
  /** Paint the four projection cards (staggered Newman, sawhorse, eclipsed Newman, ring Newman). */
  projections(prefs: NewmanPrefs, canvases: NewmanPreviewCanvases): void;
  /** Paint the full-width torsional energy chart preview at the bottom of the settings pane. */
  chart(prefs: NewmanPrefs, canvas: HTMLCanvasElement): void;
}

/** Downward-opening font picker so long font lists never flip upward over upper controls. */
function mountDownwardFontPicker(host: HTMLElement, hiddenInput: HTMLInputElement, onChange: () => void): { sync: (font: string) => void; close: () => void } {
  const btn = el('button', { type: 'button', className: 'ns-font-btn' });
  btn.setAttribute('aria-haspopup', 'listbox');
  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-label', 'Substituent label font');
  const labelSpan = el('span', { className: 'ns-font-label' });
  const arrowSpan = el('span', { className: 'ns-font-arrow', textContent: '▾' });
  btn.append(labelSpan, arrowSpan);
  host.append(btn);

  let pop: HTMLDivElement | null = null;
  const allFonts: { group?: string; value: string; text: string }[] = [{ value: '', text: 'Same as drawing captions' }];
  for (const g of FONT_GROUPS) {
    for (const f of g.fonts) if (f !== 'Symbol') allFonts.push({ group: g.name, value: f, text: f });
  }

  const sync = (font: string) => {
    hiddenInput.value = font;
    labelSpan.textContent = font || 'Same as drawing captions';
    labelSpan.style.fontFamily = font ? `"${font}", var(--ui-font, sans-serif)` : '';
  };

  const close = () => {
    if (!pop) return;
    pop.remove();
    pop = null;
    btn.setAttribute('aria-expanded', 'false');
    window.removeEventListener('mousedown', onOutside, true);
    window.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('resize', close, true);
  };

  const onOutside = (e: MouseEvent) => {
    const t = e.target as Node | null;
    if (t && (btn.contains(t) || pop?.contains(t))) return;
    close();
  };

  const onScroll = (e: Event) => {
    if (!(e.target instanceof Node) || !pop?.contains(e.target)) close();
  };

  const choose = (val: string) => {
    sync(val);
    close();
    hiddenInput.dispatchEvent(new Event('input', { bubbles: true }));
    hiddenInput.dispatchEvent(new Event('change', { bubbles: true }));
    onChange();
    btn.focus();
  };

  const open = () => {
    if (pop) { close(); return; }
    const box = el('div', { className: 'combo-list ns-font-pop' });
    box.setAttribute('role', 'listbox');
    let lastGroup = '';
    for (const item of allFonts) {
      if (item.group && item.group !== lastGroup) {
        lastGroup = item.group;
        const gh = el('div', { className: 'combo-group', textContent: item.group });
        box.append(gh);
      }
      const opt = el('div', {
        className: 'combo-item' + (item.value === hiddenInput.value ? ' current' : ''),
        textContent: item.text,
      });
      opt.dataset.val = item.value;
      opt.setAttribute('role', 'option');
      opt.setAttribute('aria-selected', String(item.value === hiddenInput.value));
      if (item.value) opt.style.fontFamily = `"${item.value}", var(--ui-font, sans-serif)`;
      opt.addEventListener('mousedown', (e) => { e.preventDefault(); choose(item.value); });
      box.append(opt);
    }
    popupHost(btn).append(box);
    const r = btn.getBoundingClientRect();
    // (below the button, or over it where there is more room and the list wouldn't fit below)
    const below = window.innerHeight - r.bottom - 12, above = r.top - 12;
    const up = below < Math.min(250, box.offsetHeight) && above > below;
    box.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - Math.max(r.width, 210) - 8))}px`;
    box.style.minWidth = `${Math.max(r.width, 200)}px`;
    box.style.maxHeight = `${Math.min(250, Math.max(120, up ? above : below))}px`;
    box.style.top = `${up ? Math.max(4, r.top - 2 - box.offsetHeight) : r.bottom + 2}px`;
    pop = box;
    btn.setAttribute('aria-expanded', 'true');
    box.querySelector<HTMLElement>('.current')?.scrollIntoView({ block: 'nearest' });
    window.addEventListener('mousedown', onOutside, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', close, true);
  };

  btn.addEventListener('click', () => open());
  btn.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!pop) { open(); return; }
      const idx = Math.max(0, allFonts.findIndex((x) => x.value === hiddenInput.value));
      const next = allFonts[Math.max(0, Math.min(allFonts.length - 1, idx + (e.key === 'ArrowDown' ? 1 : -1)))];
      if (next) choose(next.value);
    } else if (e.key === 'Escape' && pop) {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  });

  return { sync, close };
}

/**
 * Open Settings ▸ Newman Projections.
 */
export function newmanSettings(
  now: NewmanPrefs,
  previews: NewmanSettingsPreviews,
  apply: (p: NewmanPrefs, restyle: boolean) => void,
  count: number,
  /** The size labels with none chosen are written at now, in points (what Auto stands for). */
  autoSize?: number,
): Promise<void> {
  return new Promise((resolve) => {
    const p: NewmanPrefs = structuredClone(now);
    const d = el('dialog', { className: 'ask newman-settings' });
    d.setAttribute('aria-label', 'Newman projection settings');
    const form = el('form', { method: 'dialog' });
    form.noValidate = true;

    const rankRow = (i: number, name: string) => `<tr><th scope="row">${name}</th>
      <td><input type="color" data-r="${i}" data-k="color" aria-label="${name} label color" /></td>
      <td><input type="checkbox" data-r="${i}" data-k="bold" aria-label="${name} bold" /></td>
      <td><input type="checkbox" data-r="${i}" data-k="italic" aria-label="${name} italic" /></td>
      <td><input type="checkbox" data-r="${i}" data-k="bond" aria-label="${name}: color bond to match label" /></td></tr>`;

    form.innerHTML = `<h2>Newman Projections</h2>
      <div class="ns-inline-previews"></div>

      <h3 data-sec="defaults">Defaults and energy calculation</h3>
      <div class="ns-row">
        <span class="ns-lbl" data-info="Sets which view is initially selected when you open Newman Projection (Chemistry ▸ Look Up ▸ Newman Projection…). Both views remain available in that dialog, and both are shown in the preview.">Default projection type</span>
        <span class="ns-ctl"><select name="kind"><option value="newman">Newman projection</option><option value="sawhorse">Sawhorse projection</option></select></span>
      </div>
      <div class="ns-row">
        <span class="ns-lbl" data-info="Controls how conformer relative energies and torsional rotation curves are calculated (Chemistry ▸ Look Up ▸ Newman Projection…). MMFF94s+ runs instantly in Chemweave; the 3-D engine, closer to DFT, takes seconds in the desktop app for Windows and Linux; GFN2-xTB uses a local xtb installation in the desktop app. Substituent steric ranks on each carbon always use cyclohexane A-values.">Conformer energy source</span>
        <span class="ns-ctl"><select name="method"><option value="mmff">MMFF94s+ force field (built-in, fast)</option><option value="engine">3-D engine v1 (built-in, desktop app for Windows and Linux)</option><option value="xtb">GFN2-xTB semiempirical (desktop app with xtb)</option></select></span>
      </div>

      <h3 data-sec="labels">Substituent labels and rank colors</h3>
      <div class="ns-row">
        <span class="ns-lbl" data-info="Font, point size, and style applied to all substituent group labels (such as Ph, CH₃, OH, H). Leave Size blank to use 2 pt smaller than the drawing's caption size.">Substituent label font</span>
        <span class="ns-ctl">
          <span class="ns-font-slot"></span>
          <input type="hidden" name="font" />
          <span class="ns-num-group" data-step-for="size"><input name="size" type="number" min="4" max="72" step="0.5" placeholder="Auto" aria-label="Substituent label font size in points" /><span class="muted">pt</span></span>
          <span class="md-toggles" role="group" aria-label="Format all substituent labels">
            <button type="button" class="md-toggle ns-face" data-face="bold" aria-pressed="false" title="Bold all substituent labels"><b>B</b></button><button type="button" class="md-toggle ns-face" data-face="italic" aria-pressed="false" title="Italicize all substituent labels"><i>I</i></button>
          </span>
        </span>
      </div>
      <label class="ns-check"><input name="auto" type="checkbox" /><span data-info="Automatically shrinks substituent labels down to 70% of their font size only when neighboring labels would otherwise collide.">Auto-scale crowded substituent labels</span></label>

      <div class="ns-rank-card">
        <div class="ns-rank-head">
          <span class="ns-sublbl" data-info="On both the front and back atoms, substituents are ranked from largest to smallest steric bulk (cyclohexane axial–equatorial A-value). Identical groups share a rank; ring bonds are styled under Ring bond arc below.">Formatting by substituent steric rank</span>
          <span class="ns-presets" role="group" aria-label="Color presets">
            <span class="muted">Color preset:</span>
            <button type="button" data-preset="red">Largest Red</button>
            <button type="button" data-preset="rbb">Red, Blue, Black</button>
            <button type="button" data-preset="black">All Black</button>
          </span>
        </div>
        <table class="ns-ranks">
          <thead><tr><th>Substituent rank</th><th>Label color</th><th>Bold</th><th>Italic</th><th>Color bond too</th></tr></thead>
          <tbody>${rankRow(0, 'Largest group')}${rankRow(1, 'Middle group')}${rankRow(2, 'Smallest group')}</tbody>
        </table>
      </div>

      <h3 data-sec="newman-geom">Newman projection geometry</h3>
      <div class="ns-two-col">
        <div class="ns-row">
          <span class="ns-lbl" data-info="Radius of the central circle representing the C–C bond axis, as a multiple of the drawing's bond length (default 0.62).">Central circle radius</span>
          <span class="ns-ctl ns-num-group" data-step-for="radius"><input name="radius" type="number" step="0.02" min="0.2" max="2" /><span class="muted">× bond</span></span>
        </div>
        <div class="ns-row">
          <span class="ns-lbl" data-info="How far substituent bonds extend outward past the edge of the central circle, as a multiple of the circle radius.">Bond length past circle</span>
          <span class="ns-ctl ns-num-group" data-step-for="reach"><input name="reach" type="number" step="0.05" min="0.1" max="3" /><span class="muted">× radius</span></span>
        </div>
      </div>
      <div class="ns-row">
        <span class="ns-lbl" data-info="Rotational offset applied to back-atom bonds only when eclipsed with front-atom bonds so both substituents remain visible (0° draws them directly behind).">Eclipsed bond offset</span>
        <span class="ns-ctl ns-num-group" data-step-for="offset"><input name="offset" type="number" step="1" min="-45" max="45" /><span class="muted">° (when eclipsing)</span></span>
      </div>
      <label class="ns-check"><input name="ideal" type="checkbox" /><span data-info="Draws bonds 120° apart on each atom and staggered conformers at exact 60° intervals, as in textbooks. When eclipsed, back bonds still separate by the eclipsed bond offset above. Clear this to draw true 3D dihedral angles.">Idealized 120°/60° textbook angles (eclipsed conformers still apply offset above)</span></label>
      <div class="ns-row">
        <label class="ns-check ns-inline-check"><input name="dot" type="checkbox" /><span>Show central dot on front atom</span></label>
        <span class="ns-ctl ns-dot-size ns-num-group" data-step-for="dotSize"><span class="muted">Dot size:</span><input name="dotSize" type="number" step="0.2" min="0.5" max="5" aria-label="Front-atom dot size" /><span class="muted">× line width</span></span>
      </div>
      <div class="ns-row">
        <span class="ns-lbl" data-info="When looking down a bond inside a ring (such as cyclohexane), a curved arc connects the two ring bonds to represent the remainder of the ring.">Ring bond arc</span>
        <span class="ns-ctl">
          <select name="arcLine" aria-label="Ring arc line style"><option value="dashed">Dashed arc</option><option value="solid">Solid arc</option></select>
          <input name="arcColor" type="color" aria-label="Ring arc color" title="Ring arc color" />
          <label class="ns-check ns-inline-check"><input name="arcBonds" type="checkbox" /><span>Color ring bonds to match arc</span></label>
        </span>
      </div>

      <h3 data-sec="sawhorse">Sawhorse projection and viewing symbol</h3>
      <label class="ns-check"><input name="wedges" type="checkbox" /><span data-info="Draws a solid wedge and a hashed wedge on each carbon of a sawhorse projection to show which substituents point toward and away from the viewer.">Show 3D wedge and hashed bonds on sawhorses</span></label>
      <label class="ns-check"><input name="rs" type="checkbox" /><span data-info="Displays (R) or (S) descriptors beside chiral front and back stereocenters on sawhorse and Newman projections.">Show (R)/(S) stereocenter labels</span></label>
      <label class="ns-check"><input name="mark" type="checkbox" /><span data-info="Draws an eye symbol and dashed sight-line arrow along the C–C bond on the parent structure (shown live in the Sawhorse preview).">Show viewing-direction eye symbol on structure</span></label>
      <div class="ns-row ns-eye-row">
        <span class="ns-lbl">Eye symbol style</span>
        <span class="ns-ctl">
          <select name="eye"><option value="pupil">With pupil</option><option value="plain">Plain</option><option value="inner">Inner curve</option><option value="almond">Almond with pupil</option><option value="lashes">Eyelashes</option></select>
          <span class="muted">Color:</span>
          <input name="markColor" type="color" aria-label="Viewing symbol color" />
        </span>
      </div>

      <h3 data-sec="chart">Torsional energy chart</h3>
      <div class="ns-two-col">
        <div class="ns-row">
          <span class="ns-lbl">Energy units</span>
          <span class="ns-ctl"><select name="unit"><option value="kcal/mol">kcal/mol</option><option value="kJ/mol">kJ/mol</option></select></span>
        </div>
        <div class="ns-row">
          <span class="ns-lbl">Conformation labels</span>
          <span class="ns-ctl"><select name="names"><option value="textbook">Textbook (gauche, eclipsed, anti)</option><option value="klyne">Klyne–Prelog (synclinal…)</option><option value="none">None</option></select></span>
        </div>
        <div class="ns-row">
          <span class="ns-lbl">Inset projections</span>
          <span class="ns-ctl"><select name="insets"><option value="all">Minima and maxima</option><option value="minima">Minima only</option><option value="none">None</option></select></span>
        </div>
        <div class="ns-row">
          <span class="ns-lbl">Peak insets</span>
          <span class="ns-ctl"><select name="layout"><option value="rows">Aligned row above plot</option><option value="follow">Directly above each peak</option></select></span>
        </div>
      </div>
      <div class="ns-row">
        <label class="ns-check ns-inline-check"><input name="barriers" type="checkbox" /><span>Show barrier energies and dashed arrows</span></label>
        <span class="ns-ctl ns-barrier-color"><span class="muted">Barrier color:</span><input name="barrierColor" type="color" aria-label="Barrier arrow and energy color" /></span>
      </div>

      <div class="ns-chart-preview-wrap">
        <div class="ns-chart-preview-hd">Torsional energy chart preview (<i>n</i>-butane C2–C3 rotation)</div>
        <canvas class="ns-chart-canvas" role="img" aria-label="Torsional energy chart preview"></canvas>
      </div>

      ${count ? `<label class="ns-check ns-restyle"><input name="restyle" type="checkbox" /><span>Apply this style to the ${count === 1 ? 'projection' : `${count} projections`} already in this drawing</span></label>` : ''}
      <p class="ask-buttons"><button type="button" data-act="reset">Reset</button> <button type="button" data-act="cancel">Cancel</button> <button type="submit" class="primary">Apply</button></p>`;

    infoFromAttrs(form);
    const $ = <T extends Element>(q: string) => form.querySelector<T>(q)!;

    // Build the 4 projection preview cards (placed in Settings' right preview slot, or inline when opened standalone)
    const prevGrid = el('div', { className: 'ns-prev-grid' });
    const makeCard = (key: keyof NewmanPreviewCanvases, title: string): { card: HTMLDivElement; canvas: HTMLCanvasElement; badge: HTMLSpanElement } => {
      const card = el('div', { className: 'ns-prev-card' });
      card.dataset.card = key;
      const hd = el('div', { className: 'ns-prev-card-hd' });
      const ttl = el('span', { textContent: title });
      const badge = el('span', { className: 'ns-default-pill', textContent: 'Default', hidden: true });
      hd.append(ttl, badge);
      const cv = el('canvas', { className: 'ns-preview' });
      cv.setAttribute('role', 'img');
      cv.setAttribute('aria-label', `${title} preview`);
      card.append(hd, cv);
      prevGrid.append(card);
      return { card, canvas: cv, badge };
    };
    const cStag = makeCard('staggered', 'Staggered Newman');
    const cSaw = makeCard('sawhorse', 'Sawhorse');
    const cEcl = makeCard('eclipsed', 'Eclipsed Newman');
    const cRing = makeCard('ring', 'Ring Newman');
    const projCanvases: NewmanPreviewCanvases = {
      staggered: cStag.canvas,
      sawhorse: cSaw.canvas,
      eclipsed: cEcl.canvas,
      ring: cRing.canvas,
    };
    const chartCanvas = $<HTMLCanvasElement>('.ns-chart-canvas');

    // Attach adjacent −/+ precision step buttons directly after each number input inside its .ns-num-group
    for (const [name, step, min, max, unit] of [
      ['radius', 0.02, 0.2, 2, '×'],
      ['reach', 0.05, 0.1, 3, '×'],
      ['offset', 1, -45, 45, '°'],
      ['dotSize', 0.2, 0.5, 5, '×'],
      ['size', 0.5, 4, 72, 'pt'],
    ] as const) {
      const inp = $<HTMLInputElement>(`input[name=${name}]`);
      bindNumericStep(inp, step, min, max);
      inp.after(stepButtons(inp, step, min, max, unit));
    }

    setAutoNumber($<HTMLInputElement>('input[name=size]'), autoSize);

    const fontInput = $<HTMLInputElement>('input[name=font]');
    const fontPicker = mountDownwardFontPicker($<HTMLElement>('.ns-font-slot'), fontInput, () => { read(); redraw(); });

    const faceBtns = [...form.querySelectorAll<HTMLButtonElement>('.ns-face')];
    for (const b of faceBtns) {
      b.addEventListener('click', () => {
        const next = b.getAttribute('aria-pressed') !== 'true';
        b.setAttribute('aria-pressed', String(next));
        read();
        redraw();
      });
    }

    const syncPresetHighlight = () => {
      for (const b of form.querySelectorAll<HTMLButtonElement>('[data-preset]')) {
        const target = PRESETS[b.dataset.preset!];
        const match = target.every((t, i) => {
          const cur = p.look.ranks[i];
          return cur.color.toLowerCase() === t.color.toLowerCase() && cur.bold === t.bold && cur.italic === t.italic && cur.bond === t.bond;
        });
        b.setAttribute('aria-pressed', String(match));
      }
    };

    const syncDependentStates = () => {
      const dotOn = $<HTMLInputElement>('input[name=dot]').checked;
      const dotWrap = $<HTMLElement>('.ns-dot-size');
      dotWrap.classList.toggle('ns-dim', !dotOn);
      for (const c of dotWrap.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input, button')) c.disabled = !dotOn;

      const markOn = $<HTMLInputElement>('input[name=mark]').checked;
      const eyeRow = $<HTMLElement>('.ns-eye-row');
      eyeRow.classList.toggle('ns-dim', !markOn);

      const barOn = $<HTMLInputElement>('input[name=barriers]').checked;
      $<HTMLElement>('.ns-barrier-color').classList.toggle('ns-dim', !barOn);

      cStag.badge.hidden = p.kind !== 'newman';
      cSaw.badge.hidden = p.kind !== 'sawhorse';
      syncPresetHighlight();
    };

    const show = () => {
      for (const inp of form.querySelectorAll<HTMLInputElement>('[data-r]')) {
        const r = p.look.ranks[Number(inp.dataset.r)], k = inp.dataset.k as keyof RankLook;
        if (k === 'color') inp.value = r.color; else inp.checked = r[k] as boolean;
      }
      $<HTMLSelectElement>('select[name=kind]').value = p.kind;
      $<HTMLInputElement>('input[name=radius]').value = String(+p.look.radius.toFixed(2));
      $<HTMLInputElement>('input[name=reach]').value = String(+p.look.reach.toFixed(2));
      $<HTMLInputElement>('input[name=offset]').value = String(p.look.offset);
      $<HTMLInputElement>('input[name=dot]').checked = p.look.dot;
      $<HTMLInputElement>('input[name=dotSize]').value = String(+(p.look.dotSize ?? 1.6).toFixed(1));
      $<HTMLInputElement>('input[name=ideal]').checked = !!p.look.ideal;
      fontPicker.sync(p.look.text?.font ?? '');
      $<HTMLInputElement>('input[name=size]').value = p.look.text?.size !== undefined ? String(+p.look.text.size.toFixed(1)) : '';
      for (const b of faceBtns) {
        const k = b.dataset.face as 'bold' | 'italic';
        b.setAttribute('aria-pressed', String(!!p.look.text?.[k]));
      }
      $<HTMLInputElement>('input[name=auto]').checked = !!p.look.text?.auto;
      $<HTMLInputElement>('input[name=wedges]').checked = !!p.look.wedges;
      $<HTMLInputElement>('input[name=rs]').checked = !!p.look.rs;
      $<HTMLSelectElement>('select[name=layout]').value = p.chart.layout;
      const arc = p.look.arc ?? DEFAULT_NEWMAN_PREFS.look.arc!;
      $<HTMLSelectElement>('select[name=arcLine]').value = arc.line;
      $<HTMLInputElement>('input[name=arcColor]').value = arc.color;
      $<HTMLInputElement>('input[name=arcBonds]').checked = arc.bonds;
      $<HTMLSelectElement>('select[name=eye]').value = p.look.eye ?? 'pupil';
      $<HTMLInputElement>('input[name=mark]').checked = p.mark;
      $<HTMLInputElement>('input[name=markColor]').value = p.markColor;
      $<HTMLSelectElement>('select[name=method]').value = p.method;
      $<HTMLSelectElement>('select[name=unit]').value = p.chart.unit;
      $<HTMLSelectElement>('select[name=insets]').value = p.chart.insets;
      $<HTMLSelectElement>('select[name=names]').value = p.chart.names;
      $<HTMLInputElement>('input[name=barriers]').checked = p.chart.barriers;
      $<HTMLInputElement>('input[name=barrierColor]').value = p.chart.barrierColor;
      syncDependentStates();
    };

    const read = () => {
      for (const inp of form.querySelectorAll<HTMLInputElement>('[data-r]')) {
        const r = p.look.ranks[Number(inp.dataset.r)], k = inp.dataset.k as keyof RankLook;
        if (k === 'color') r.color = inp.value; else (r[k] as boolean) = inp.checked;
      }
      const n = (name: string, lo: number, hi: number, fallback: number) => {
        const elIn = $<HTMLInputElement>(`input[name=${name}]`);
        const v = Number(elIn.value);
        return isFinite(v) && elIn.value !== '' ? Math.max(lo, Math.min(hi, v)) : fallback;
      };
      p.kind = $<HTMLSelectElement>('select[name=kind]').value === 'sawhorse' ? 'sawhorse' : 'newman';
      p.look.radius = n('radius', 0.2, 2, p.look.radius);
      p.look.reach = n('reach', 0.1, 3, p.look.reach);
      p.look.offset = n('offset', -45, 45, p.look.offset);
      p.look.dot = $<HTMLInputElement>('input[name=dot]').checked;
      p.look.dotSize = n('dotSize', 0.5, 5, p.look.dotSize ?? 1.6);
      p.look.ideal = $<HTMLInputElement>('input[name=ideal]').checked;
      {
        const font = fontInput.value.trim();
        const sz = $<HTMLInputElement>('input[name=size]');
        const v = Number(sz.value);
        const boldOn = form.querySelector<HTMLButtonElement>('.ns-face[data-face="bold"]')?.getAttribute('aria-pressed') === 'true';
        const italicOn = form.querySelector<HTMLButtonElement>('.ns-face[data-face="italic"]')?.getAttribute('aria-pressed') === 'true';
        p.look.text = {
          auto: $<HTMLInputElement>('input[name=auto]').checked,
          ...(font ? { font } : {}),
          ...(sz.value !== '' && isFinite(v) && v >= 4 && v <= 72 ? { size: Math.round(v * 10) / 10 } : {}),
          ...(boldOn ? { bold: true } : {}),
          ...(italicOn ? { italic: true } : {}),
        };
      }
      p.look.wedges = $<HTMLInputElement>('input[name=wedges]').checked;
      p.look.rs = $<HTMLInputElement>('input[name=rs]').checked;
      p.chart.layout = $<HTMLSelectElement>('select[name=layout]').value === 'follow' ? 'follow' : 'rows';
      p.look.arc = {
        line: $<HTMLSelectElement>('select[name=arcLine]').value === 'solid' ? 'solid' : 'dashed',
        color: $<HTMLInputElement>('input[name=arcColor]').value,
        bonds: $<HTMLInputElement>('input[name=arcBonds]').checked,
      };
      p.look.eye = $<HTMLSelectElement>('select[name=eye]').value as EyeStyle;
      p.mark = $<HTMLInputElement>('input[name=mark]').checked;
      p.markColor = $<HTMLInputElement>('input[name=markColor]').value;
      p.method = $<HTMLSelectElement>('select[name=method]').value as EnergyMethod;
      p.chart.unit = $<HTMLSelectElement>('select[name=unit]').value === 'kJ/mol' ? 'kJ/mol' : 'kcal/mol';
      p.chart.insets = $<HTMLSelectElement>('select[name=insets]').value as NewmanPrefs['chart']['insets'];
      p.chart.names = $<HTMLSelectElement>('select[name=names]').value as NewmanPrefs['chart']['names'];
      p.chart.barriers = $<HTMLInputElement>('input[name=barriers]').checked;
      p.chart.barrierColor = $<HTMLInputElement>('input[name=barrierColor]').value;
      syncDependentStates();
    };

    let raf = 0;
    const drawNow = () => {
      try { previews.projections(p, projCanvases); } catch { /* half-typed */ }
      try { previews.chart(p, chartCanvas); } catch { /* half-typed */ }
    };
    const redraw = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(drawNow);
    };

    form.addEventListener('input', () => { read(); redraw(); });
    form.addEventListener('change', () => { read(); redraw(); });
    for (const b of form.querySelectorAll<HTMLButtonElement>('[data-preset]')) {
      b.addEventListener('click', () => {
        p.look.ranks = structuredClone(PRESETS[b.dataset.preset!]) as NewmanLook['ranks'];
        show();
        redraw();
      });
    }
    $<HTMLButtonElement>('[data-act=reset]').addEventListener('click', () => {
      Object.assign(p, structuredClone(DEFAULT_NEWMAN_PREFS));
      show();
      redraw();
    });

    d.append(form);
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(raf);
      fontPicker.close();
      d.remove();
      resolve();
    };
    $<HTMLButtonElement>('[data-act=cancel]').addEventListener('click', () => { d.close(); finish(); });
    d.addEventListener('cancel', () => finish());
    d.addEventListener('close', finish);
    d.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      read();
      const restyle = !!form.querySelector<HTMLInputElement>('input[name=restyle]')?.checked;
      d.close();
      apply(p, restyle);
      finish();
    });

    show();
    showDialog(d);
    const slot = previewSlot('Preview', true);
    if (slot) {
      slot.append(prevGrid);
      $<HTMLElement>('.ns-inline-previews').remove();
    } else {
      $<HTMLElement>('.ns-inline-previews').append(prevGrid);
    }
    drawNow();
    requestAnimationFrame(drawNow);
  });
}
