// Setup and Edit windows for MO diagrams and d-orbital splitting diagrams, with a live preview
// canvas, textbook presets, coordination geometry cards, and display options.

import { addInfo } from './info-tip';
import { bindSizeInputs } from './size-units';
import { lobeStyle, ORBITAL_STYLES, type OrbitalLook, type OrbitalStyle } from '../chem/orbitals';
import {
  D_GEOMETRIES,
  DSPLIT_PRESETS,
  sampleOf,
  deltaMarkup,
  dGeometry,
  dReadout,
  dSplitChemWarning,
  fromDSplitPreset,
  ionD,
  newDSplit,
  parseIon,
  resetDSplitLevels,
  setDSplit,
  spinMatters,
  splitLevels,
  supDigits,
  type DGeometry,
  type DSplit,
} from '../design/dsplit';
import {
  fillElectrons,
  MO_ATOMS,
  MO_CUSTOM,
  mixingFor,
  moCounts,
  moMolecule,
  grownHeight,
  moleculeHeight,
  moPeriod,
  moSides,
  parseMarkup,
  setMolecule,
  setSides,
  toRelative,
  type MoSpec,
} from '../design/mo';
import { mixingMatters } from './mo-mix';
import { newDSplitPlate, newPlate, type PlateData } from '../design/plates';
import { radioArrowKeys, rovingTabStop } from './radio-keys';

export interface MoDiatomicPreset {
  id: string;
  name: string;
  left: string;
  right: string;
  kind: 'homonuclear' | 'heteronuclear';
}

export const MO_DIATOMIC_PRESETS: readonly MoDiatomicPreset[] = [
  { id: 'H2', name: 'H₂', left: 'H', right: 'H', kind: 'homonuclear' },
  { id: 'Li2', name: 'Li₂', left: 'Li', right: 'Li', kind: 'homonuclear' },
  { id: 'B2', name: 'B₂', left: 'B', right: 'B', kind: 'homonuclear' },
  { id: 'C2', name: 'C₂', left: 'C', right: 'C', kind: 'homonuclear' },
  { id: 'N2', name: 'N₂', left: 'N', right: 'N', kind: 'homonuclear' },
  { id: 'O2', name: 'O₂', left: 'O', right: 'O', kind: 'homonuclear' },
  { id: 'F2', name: 'F₂', left: 'F', right: 'F', kind: 'homonuclear' },
  { id: 'CO', name: 'CO', left: 'C', right: 'O', kind: 'heteronuclear' },
  { id: 'NO', name: 'NO', left: 'N', right: 'O', kind: 'heteronuclear' },
  { id: 'HF', name: 'HF', left: 'H', right: 'F', kind: 'heteronuclear' },
];

const POLYATOMIC_OPTIONS: readonly { id: string; label: string }[] = [
  { id: 'H2O', label: 'H₂O — Water' },
  { id: 'NH3', label: 'NH₃ — Ammonia' },
  { id: 'CO2', label: 'CO₂ — Carbon dioxide' },
  { id: 'BF3', label: 'BF₃ — Boron trifluoride' },
];

interface SavedDSplitStyle {
  w?: number;
  h?: number;
  arrow?: boolean;
  axis?: boolean;
  barycenter?: boolean;
  readouts?: boolean;
  labelBack?: 'white';
}

interface SavedMoStyle {
  w?: number;
  h?: number;
  axis?: boolean;
  labelBack?: 'white';
  pictures?: boolean;
  pictureLook?: OrbitalLook;
  pictureStyle?: OrbitalStyle;
}

let lastDSplitLook: SavedDSplitStyle = {};
let lastMoLook: SavedMoStyle = {};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}): HTMLElementTagNameMap[K] =>
  Object.assign(document.createElement(tag), props);

const SUP_DIGITS: Record<string, string> = {
  0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '−': '⁻', '-': '⁻',
};

/** Markup as plain text for an input box: superscript digits and signs as Unicode superscripts (Co³⁺). */
function supText(markup: string): string {
  return parseMarkup(markup)
    .map((p) => (p.sup && [...p.text].every((c) => c in SUP_DIGITS) ? [...p.text].map((c) => SUP_DIGITS[c]).join('') : p.text))
    .join('');
}

/** Miniature 28×28 stick-and-dot coordination polyhedron SVG for a d-orbital splitting geometry button. */
export function dsplitGeoSvg(id: DGeometry): string {
  const bond = (x1: number, y1: number, x2: number, y2: number, dash = false) =>
    `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"${dash ? ' stroke-dasharray="2 1.6"' : ''}/>`;
  const plane = (pts: [number, number][]) =>
    `<polygon points="${pts.map(([x, y]) => `${x},${y}`).join(' ')}" fill="none" stroke="currentColor" stroke-width="0.85" stroke-opacity="0.32"/>`;
  const dot = (cx: number, cy: number, r = 1.85) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="currentColor"/>`;
  const metal = (cx: number, cy: number) => `<circle cx="${cx}" cy="${cy}" r="2.5" fill="currentColor"/>`;

  let body = '';
  switch (id) {
    case 'oh': {
      const eq: [number, number][] = [[5, 12], [19, 10], [23, 16], [9, 18]];
      body = plane(eq) + bond(14, 14, 14, 3.5) + bond(14, 14, 14, 24.5)
        + eq.map(([x, y]) => bond(14, 14, x, y)).join('')
        + dot(14, 3.5) + dot(14, 24.5) + eq.map(([x, y]) => dot(x, y)).join('') + metal(14, 14);
      break;
    }
    case 'td': {
      const pts: [number, number][] = [[14, 4], [5, 20.5], [23, 20.5], [16.5, 24]];
      body = pts.map(([x, y]) => bond(14, 14.5, x, y)).join('') + pts.map(([x, y]) => dot(x, y)).join('') + metal(14, 14.5);
      break;
    }
    case 'sq': {
      const eq: [number, number][] = [[5, 11.5], [19.5, 9.5], [23, 16.5], [8.5, 18.5]];
      body = plane(eq) + eq.map(([x, y]) => bond(14, 14, x, y)).join('') + eq.map(([x, y]) => dot(x, y)).join('') + metal(14, 14);
      break;
    }
    case 'tbp': {
      const eq: [number, number][] = [[5, 15], [21.5, 11], [20, 18]];
      body = plane(eq) + bond(14, 14, 14, 3.5) + bond(14, 14, 14, 24.5)
        + eq.map(([x, y]) => bond(14, 14, x, y)).join('')
        + dot(14, 3.5) + dot(14, 24.5) + eq.map(([x, y]) => dot(x, y)).join('') + metal(14, 14);
      break;
    }
    case 'spy': {
      const eq: [number, number][] = [[5, 15.5], [19.5, 13.5], [23, 20], [8.5, 22]];
      body = plane(eq) + bond(14, 16.5, 14, 4.5)
        + eq.map(([x, y]) => bond(14, 16.5, x, y)).join('')
        + dot(14, 4.5) + eq.map(([x, y]) => dot(x, y)).join('') + metal(14, 16.5);
      break;
    }
    case 'jt': {
      const eq: [number, number][] = [[7, 12.5], [18.5, 11], [21, 15.5], [9.5, 17]];
      body = plane(eq) + bond(14, 14, 14, 2.2, true) + bond(14, 14, 14, 25.8, true)
        + eq.map(([x, y]) => bond(14, 14, x, y)).join('')
        + dot(14, 2.2) + dot(14, 25.8) + eq.map(([x, y]) => dot(x, y)).join('') + metal(14, 14);
      break;
    }
    case 'lin': {
      body = bond(14, 14, 14, 4) + bond(14, 14, 14, 24) + dot(14, 4) + dot(14, 24) + metal(14, 14);
      break;
    }
    case 'tpl': {
      const eq: [number, number][] = [[14, 4.5], [5.5, 20.5], [22.5, 20.5]];
      body = plane(eq) + eq.map(([x, y]) => bond(14, 15, x, y)).join('') + eq.map(([x, y]) => dot(x, y)).join('') + metal(14, 15);
      break;
    }
    case 'pbp': {
      const eq: [number, number][] = [[4.8, 14], [10.2, 10.5], [18.8, 10.5], [23.2, 14.5], [15, 18.2]];
      body = plane(eq) + bond(14, 14, 14, 3.5) + bond(14, 14, 14, 24.5)
        + eq.map(([x, y]) => bond(14, 14, x, y)).join('')
        + dot(14, 3.5) + dot(14, 24.5) + eq.map(([x, y]) => dot(x, y)).join('') + metal(14, 14);
      break;
    }
  }
  return `<svg viewBox="0 0 28 28" width="24" height="24" aria-hidden="true">${body}</svg>`;
}

/** Whether split levels in `spec` have been dragged, renamed, added, deleted, or filled differently from the geometry default. */
function dsplitLevelsModified(spec: MoSpec): boolean {
  if (!spec.dsplit) return false;
  const reset = resetDSplitLevels(spec);
  if (spec.levels.length !== reset.levels.length) return true;
  return spec.levels.some((l, i) => {
    const r = reset.levels[i];
    return l.column !== r.column || l.label !== r.label || Math.abs(l.e - r.e) > 1e-6 || l.n !== r.n || l.electrons !== r.electrons;
  });
}

function matchingDSplitPreset(spec: MoSpec): string {
  const ds = spec.dsplit;
  if (!ds) return '';
  // (by the mark that the title is the sample's, or, on a diagram saved before there was one, by all its choices)
  const hit = sampleOf(spec);
  return hit && hit.geometry === ds.geometry && hit.ion === ds.ion && hit.d === ds.d && hit.spin === ds.spin ? hit.id : '';
}

function openModal(d: HTMLDialogElement): void {
  if (typeof d.showModal === 'function') d.showModal();
  else d.setAttribute('open', '');
}

function closeModal(d: HTMLDialogElement): void {
  if (typeof d.close === 'function') d.close();
  else d.removeAttribute('open');
}

export function askDSplit(
  editing: PlateData | null,
  L: number,
  preview?: (d: PlateData, canvas: HTMLCanvasElement) => void,
): Promise<PlateData | null> {
  return new Promise((resolve) => {
    const base = editing ? structuredClone(editing) : newDSplitPlate(L);
    let spec: MoSpec = base.mo?.dsplit ? structuredClone(base.mo) : newDSplit();
    if (!editing) {
      if (lastDSplitLook.w !== undefined) base.w = lastDSplitLook.w;
      if (lastDSplitLook.h !== undefined) base.h = lastDSplitLook.h;
      if (lastDSplitLook.axis !== undefined) spec = { ...spec, axis: lastDSplitLook.axis };
      if ('labelBack' in lastDSplitLook) spec = { ...spec, labelBack: lastDSplitLook.labelBack };
      spec = {
        ...spec,
        dsplit: {
          ...spec.dsplit!,
          ...(lastDSplitLook.arrow !== undefined ? { arrow: lastDSplitLook.arrow } : {}),
          ...(lastDSplitLook.readouts !== undefined ? { readouts: lastDSplitLook.readouts } : {}),
          ...(lastDSplitLook.barycenter ? { barycenter: true } : {}),
        },
      };
    }
    const hadModifiedLevels = !!editing && dsplitLevelsModified(spec);

    const d = el('dialog', { className: 'ask mo-dialog dlg-hero' });
    d.setAttribute('aria-label', editing ? 'Edit d-Orbital Splitting' : 'd-Orbital Splitting');
    const form = el('form', { method: 'dialog' });
    const title = editing ? 'Edit d-Orbital Splitting' : 'd-Orbital Splitting';
    const presetOpts = DSPLIT_PRESETS.map((p) => `<option value="${p.id}">${p.name} — ${p.note}</option>`).join('');
    const geoCards = D_GEOMETRIES.map(
      (g) => `<button type="button" class="dsplit-geo-btn" data-geo="${g.id}" aria-pressed="${String(spec.dsplit!.geometry === g.id)}">${dsplitGeoSvg(g.id)}<span class="dsplit-geo-name">${g.name}</span></button>`,
    ).join('');

    form.innerHTML = `<div class="dlg-hero-head">
        <h2>${title}</h2>
        <label class="ask-row"><span class="ask-name">Complex Preset</span><select name="preset"><option value="">Custom…</option>${presetOpts}</select></label>
      </div>
      <div class="dlg-periph-bar">
        <label class="ask-row"><span class="ask-name dsplit-ion-head">Metal Ion</span><input name="ion" type="text" placeholder="Co³⁺, Fe²⁺, Ni(II)…" /></label>
        <label class="ask-row"><span class="ask-name dsplit-d-head">dⁿ</span><input name="d" type="number" min="0" max="10" step="1" aria-label="d Electrons" /></label>
        <div class="ask-row"><span class="ask-name">Spin</span><span class="plate-seg dsplit-spin" role="radiogroup" aria-label="Spin"><button type="button" role="radio" data-spin="low" aria-checked="false">Low Spin</button><button type="button" role="radio" data-spin="high" aria-checked="false">High Spin</button></span></div>
        <label class="ask-row"><span class="ask-name">Splitting</span><input name="delta" type="text" placeholder="Δₒ" /></label>
        <label class="ask-row"><span class="ask-name">Size</span><span class="energy-pair"><input name="w" type="number" min="40" step="any" aria-label="Width" /> × <input name="h" type="number" min="40" step="any" aria-label="Height" /> <select name="size-unit" aria-label="Size unit"></select></span></label>
      </div>
      <div class="dsplit-chem-warn" role="status" hidden><span class="dsplit-chem-warn-text"></span><button type="button" class="dsplit-fix"></button></div>
      <div class="dsplit-hero-body">
        <div class="dsplit-geo-grid dsplit-geo-rail" role="group" aria-label="Coordination geometry">${geoCards}</div>
        <canvas class="plate-preview hero-preview-canvas" aria-label="Preview" role="img"></canvas>
      </div>
      <div class="dlg-periph-opts">
        <label class="ask-row ask-check"><input name="arrow" type="checkbox" /><span>Splitting arrow</span></label>
        <label class="ask-row ask-check"><input name="axis" type="checkbox" /><span>Energy axis</span></label>
        <label class="ask-row ask-check"><input name="barycenter" type="checkbox" /><span class="dsplit-bary-head">Barycenter line</span></label>
        <label class="ask-row ask-check"><input name="readouts" type="checkbox" /><span>Readouts under diagram</span></label>
        <label class="ask-row ask-check"><input name="labelBack" type="checkbox" /><span>White background behind names</span></label>
      </div>
      <p class="ask-buttons">${hadModifiedLevels ? '<button type="button" data-act="reset-levels">Reset Levels</button> ' : ''}<button type="button" data-act="cancel">Cancel</button> <button type="submit" class="primary">${editing ? 'Redraw' : 'Insert'}</button></p>`;

    const $ = <T extends Element>(q: string) => form.querySelector<T>(q)!;
    addInfo($('h2'), 'On the canvas, levels can also be dragged up or down, clicked to add or remove electrons, and double-clicked to rename.');
    addInfo($('.dsplit-ion-head'), 'Type an ion with its charge, such as Co³⁺, Fe²⁺ or Ni(II). Its group and charge set d Electrons, and its row sets the d shell (3d, 4d or 5d).');
    addInfo($('.dsplit-d-head'), 'Low spin fills lower levels before pairing in upper ones; high spin places one electron in each orbital before pairing.');
    addInfo($('.dsplit-bary-head'), 'A dotted line across the split levels at their weighted average energy.');

    const canvas = $<HTMLCanvasElement>('.plate-preview');
    canvas.hidden = !preview;
    const presetSel = $<HTMLSelectElement>('select[name=preset]');
    const ionInp = $<HTMLInputElement>('input[name=ion]');
    const dInp = $<HTMLInputElement>('input[name=d]');
    const deltaInp = $<HTMLInputElement>('input[name=delta]');
    const wInp = $<HTMLInputElement>('input[name=w]');
    const hInp = $<HTMLInputElement>('input[name=h]');
    const sizeUnitSel = $<HTMLSelectElement>('select[name="size-unit"]');
    const warnBox = $<HTMLElement>('.dsplit-chem-warn');
    const warnText = $<HTMLElement>('.dsplit-chem-warn-text');
    const warnFix = $<HTMLButtonElement>('.dsplit-fix');
    const arrowInp = $<HTMLInputElement>('input[name=arrow]');
    const axisInp = $<HTMLInputElement>('input[name=axis]');
    const baryInp = $<HTMLInputElement>('input[name=barycenter]');
    const readoutsInp = $<HTMLInputElement>('input[name=readouts]');
    const labelBackInp = $<HTMLInputElement>('input[name=labelBack]');
    const geoBtns = [...form.querySelectorAll<HTMLButtonElement>('.dsplit-geo-btn')];
    const spinBtns = [...form.querySelectorAll<HTMLButtonElement>('button[data-spin]')];
    const resetBtn = form.querySelector<HTMLButtonElement>('[data-act=reset-levels]');

    const sizeBox = bindSizeInputs(wInp, hInp, sizeUnitSel, base.w, base.h, { w: 40, h: 40 }, () => redraw());

    const syncIonValidity = () => {
      const unread = ionD(spec.dsplit!.ion) === null;
      ionInp.classList.toggle('unread', unread);
      if (unread) {
        ionInp.setAttribute('aria-invalid', 'true');
        ionInp.title = 'Not read as a d-block ion with 0 to 10 d electrons, so d Electrons was left as it was';
      } else {
        ionInp.removeAttribute('aria-invalid');
        ionInp.removeAttribute('title');
      }
    };

    const syncSpin = () => {
      const ds = spec.dsplit!;
      const matters = spinMatters(splitLevels(spec), ds.d);
      const drawn = dReadout(spec).spin;
      for (const b of spinBtns) {
        const v = b.dataset.spin as 'low' | 'high';
        b.disabled = !matters;
        b.setAttribute('aria-checked', String(matters && drawn === v));
      }
      rovingTabStop(spinBtns, spinBtns.find((b) => b.dataset.spin === (drawn || ds.spin)));
      const grp = spinBtns[0]?.parentElement;
      if (grp) grp.title = matters ? '' : `High and low spin fill these levels the same way for d${supText(`^{${ds.d}}`)}`;
    };

    const syncWarn = () => {
      const warn = dSplitChemWarning(spec);
      warnBox.hidden = !warn;
      if (warn) {
        warnText.textContent = warn.message;
        warnFix.textContent = `Use d${supDigits(warn.expected)}`;
      }
    };

    const syncAll = (keepTypedIon = false) => {
      const ds = spec.dsplit!;
      presetSel.value = matchingDSplitPreset(spec);
      for (const b of geoBtns) b.setAttribute('aria-pressed', String(b.dataset.geo === ds.geometry));
      if (!keepTypedIon) ionInp.value = supText(ds.ion);
      syncIonValidity();
      dInp.value = String(ds.d);
      syncSpin();
      syncWarn();
      deltaInp.value = supText(ds.label);
      deltaInp.placeholder = supText(dGeometry(ds.geometry).delta);
      arrowInp.checked = ds.arrow;
      axisInp.checked = spec.axis;
      baryInp.checked = !!ds.barycenter;
      readoutsInp.checked = ds.readouts;
      labelBackInp.checked = spec.labelBack === 'white';
      if (resetBtn) resetBtn.disabled = !dsplitLevelsModified(spec);
    };

    const gather = (): PlateData => {
      const ds: DSplit = {
        ...spec.dsplit!,
        arrow: arrowInp.checked,
        readouts: readoutsInp.checked,
        ...(baryInp.checked ? { barycenter: true } : {}),
      };
      if (!baryInp.checked) delete ds.barycenter;
      const mo: MoSpec = {
        ...spec,
        axis: axisInp.checked,
        labelBack: labelBackInp.checked ? 'white' : undefined,
        dsplit: ds,
      };
      if (!labelBackInp.checked) delete mo.labelBack;
      const { w, h } = sizeBox.getPt();
      return {
        ...base,
        kind: 'mo',
        w,
        h,
        mo,
        ...(editing?.margins ? { margins: editing.margins } : {}),
      };
    };

    const redraw = () => {
      if (!preview) return;
      try {
        preview(gather(), canvas);
      } catch {
        // half-typed input
      }
    };

    syncAll();

    presetSel.addEventListener('change', () => {
      const made = presetSel.value ? fromDSplitPreset(presetSel.value) : null;
      if (!made) return;
      const wasMirrored = !!spec.dsplit?.mirrored;
      const { levels, titles, dsplit } = made;
      spec = {
        ...spec,
        levels,
        titles,
        dsplit: {
          ...dsplit!,
          arrow: arrowInp.checked,
          readouts: readoutsInp.checked,
          ...(baryInp.checked ? { barycenter: true } : {}),
          ...(wasMirrored ? { mirrored: true } : {}),
        },
      };
      syncAll();
      redraw();
    });

    for (const b of geoBtns) {
      b.addEventListener('click', () => {
        const geo = b.dataset.geo as DGeometry;
        spec = setDSplit(spec, { geometry: geo });
        presetSel.value = '';
        syncAll();
        redraw();
      });
    }

    ionInp.addEventListener('input', () => {
      spec = setDSplit(spec, { ion: ionInp.value });
      presetSel.value = '';
      if (ionD(spec.dsplit!.ion) !== null) dInp.value = String(spec.dsplit!.d);
      syncIonValidity();
      syncSpin();
      syncWarn();
      redraw();
    });
    ionInp.addEventListener('change', () => {
      if (parseIon(ionInp.value)) ionInp.value = supText(spec.dsplit!.ion);
    });

    dInp.addEventListener('input', () => {
      const v = Number(dInp.value);
      if (dInp.value.trim() === '' || !Number.isFinite(v)) return;
      spec = setDSplit(spec, { d: Math.max(0, Math.min(10, Math.round(v))) });
      presetSel.value = '';
      syncSpin();
      syncWarn();
      redraw();
    });

    for (const b of spinBtns) {
      b.addEventListener('click', () => {
        const spin = b.dataset.spin as 'low' | 'high';
        spec = setDSplit(spec, { spin });
        presetSel.value = '';
        syncSpin();
        syncWarn();
        redraw();
      });
    }
    if (spinBtns[0]?.parentElement) radioArrowKeys(spinBtns[0].parentElement, () => spinBtns);

    deltaInp.addEventListener('input', () => {
      spec = setDSplit(spec, { label: deltaMarkup(deltaInp.value) });
      redraw();
    });

    warnFix.addEventListener('click', () => {
      const warn = dSplitChemWarning(spec);
      if (!warn) return;
      spec = setDSplit(spec, { d: warn.expected });
      syncAll();
      redraw();
    });

    resetBtn?.addEventListener('click', () => {
      spec = resetDSplitLevels(spec);
      syncAll();
      redraw();
    });

    for (const ctl of [arrowInp, axisInp, baryInp, readoutsInp, labelBackInp]) {
      ctl.addEventListener('input', redraw);
      ctl.addEventListener('change', redraw);
    }

    d.append(form);
    document.body.append(d);
    const finish = (v: PlateData | null) => {
      d.remove();
      resolve(v);
    };
    form.querySelector('[data-act=cancel]')!.addEventListener('click', () => {
      closeModal(d);
      finish(null);
    });
    d.addEventListener('cancel', () => finish(null));
    d.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') e.stopPropagation();
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const out = gather();
      if (!editing && out.mo?.dsplit) {
        lastDSplitLook = {
          w: out.w,
          h: out.h,
          arrow: out.mo.dsplit.arrow,
          axis: out.mo.axis,
          barycenter: out.mo.dsplit.barycenter,
          readouts: out.mo.dsplit.readouts,
          labelBack: out.mo.labelBack,
        };
      }
      closeModal(d);
      finish(out);
    });

    openModal(d);
    redraw();
    ionInp.focus();
  });
}

function atomOptionsHtml(): string {
  const groups: { title: string; items: typeof MO_ATOMS }[] = [
    { title: 'Hydrogen to Neon', items: MO_ATOMS.filter((a) => { const p = moPeriod(a); return p === 1 || p === 2; }) },
    { title: 'Sodium to Argon', items: MO_ATOMS.filter((a) => moPeriod(a) === 3) },
    { title: 'Single Orbitals', items: MO_ATOMS.filter((a) => moPeriod(a) === 0) },
  ];
  return groups
    .map((g) => `<optgroup label="${g.title}">${g.items.map((a) => `<option value="${a.id}">${a.name}</option>`).join('')}</optgroup>`)
    .join('') + `<option value="${MO_CUSTOM}">Custom</option>`;
}

function applyMoPresetArg(base: MoSpec, arg: string): { spec: MoSpec; atomsMode: boolean } {
  const clean = arg.trim();
  if (!clean) return { spec: base, atomsMode: false };
  if (clean === 'atoms') return { spec: base, atomsMode: true };
  if (clean === 'custom') return { spec: setMolecule(base, MO_CUSTOM), atomsMode: false };
  const molId = clean.startsWith('mol:') ? clean.slice(4) : clean;
  if (moMolecule(molId)) return { spec: setMolecule(base, molId), atomsMode: false };
  const diatomic = MO_DIATOMIC_PRESETS.find((p) => p.id.toLowerCase() === clean.toLowerCase() || `${p.left},${p.right}` === clean);
  if (diatomic) return { spec: setSides(base, { left: diatomic.left, right: diatomic.right, fresh: true }), atomsMode: false };
  if (clean.includes(',')) {
    const [left, right] = clean.split(',').map((s) => s.trim());
    if (MO_ATOMS.some((a) => a.id === left) && MO_ATOMS.some((a) => a.id === right)) {
      return { spec: setSides(base, { left, right }), atomsMode: false };
    }
  }
  return { spec: base, atomsMode: false };
}

function presetValueForMo(spec: MoSpec, preferAtoms: boolean): string {
  if (spec.molecule && moMolecule(spec.molecule)) return `mol:${spec.molecule}`;
  const sides = moSides(spec);
  if (sides.left === MO_CUSTOM && sides.right === MO_CUSTOM) return 'custom';
  if (preferAtoms) return 'atoms';
  const A = MO_ATOMS.find((a) => a.id === sides.left);
  const B = MO_ATOMS.find((a) => a.id === sides.right);
  const hit = MO_DIATOMIC_PRESETS.find((p) => p.left === sides.left && p.right === sides.right);
  if (hit && A && B && sides.mixing === mixingFor(A, B)) return `${hit.left},${hit.right}`;
  return 'atoms';
}

export function askMo(
  editing: PlateData | null,
  L: number,
  preview?: (d: PlateData, canvas: HTMLCanvasElement) => void,
  presetArg?: string,
): Promise<PlateData | null> {
  return new Promise((resolve) => {
    const base = editing ? structuredClone(editing) : newPlate('mo', L);
    let spec: MoSpec = base.mo ? structuredClone(base.mo) : newPlate('mo', L).mo!;
    let preferAtoms = false;

    if (!editing) {
      if (lastMoLook.w !== undefined) base.w = lastMoLook.w;
      if (lastMoLook.h !== undefined) base.h = lastMoLook.h;
      if (lastMoLook.axis !== undefined) spec = { ...spec, axis: lastMoLook.axis };
      if ('labelBack' in lastMoLook) spec = { ...spec, labelBack: lastMoLook.labelBack };
      if (lastMoLook.pictures !== undefined) spec = { ...spec, pictures: lastMoLook.pictures || undefined };
      if (lastMoLook.pictureLook !== undefined) spec = { ...spec, pictureLook: lastMoLook.pictureLook };
      if (lastMoLook.pictureStyle !== undefined) spec = { ...spec, pictureStyle: lastMoLook.pictureStyle };
      if (presetArg) {
        const applied = applyMoPresetArg(spec, presetArg);
        spec = applied.spec;
        preferAtoms = applied.atomsMode;
      }
    }

    const d = el('dialog', { className: 'ask mo-dialog dlg-hero' });
    d.setAttribute('aria-label', editing ? 'Edit MO Diagram' : 'MO Diagram');
    const form = el('form', { method: 'dialog' });
    const title = editing ? 'Edit MO Diagram' : 'MO Diagram';
    const homoOpts = MO_DIATOMIC_PRESETS.filter((p) => p.kind === 'homonuclear')
      .map((p) => `<option value="${p.left},${p.right}">${p.name}</option>`)
      .join('');
    const heteroOpts = MO_DIATOMIC_PRESETS.filter((p) => p.kind === 'heteronuclear')
      .map((p) => `<option value="${p.left},${p.right}">${p.name}</option>`)
      .join('');
    const polyOpts = POLYATOMIC_OPTIONS.map((p) => `<option value="mol:${p.id}">${p.label}</option>`).join('');
    const sideOpts = atomOptionsHtml();

    form.innerHTML = `<div class="dlg-hero-head">
        <h2>${title}</h2>
        <label class="ask-row"><span class="ask-name">Preset</span><select name="preset">
          <optgroup label="Homonuclear Diatomics">${homoOpts}</optgroup>
          <optgroup label="Heteronuclear Diatomics">${heteroOpts}</optgroup>
          <optgroup label="Polyatomic Molecules">${polyOpts}</optgroup>
          <optgroup label="Other"><option value="atoms">Two Atoms or Orbitals…</option><option value="custom">Custom Levels</option></optgroup>
        </select></label>
      </div>
      <div class="dlg-periph-bar">
        <label class="ask-row" data-row="left"><span class="ask-name">Left</span><select name="left">${sideOpts}</select></label>
        <label class="ask-row" data-row="right"><span class="ask-name">Right</span><select name="right">${sideOpts}</select></label>
        <div class="ask-row"><span class="ask-name">Electrons</span><span class="energy-pair"><input name="electrons" type="number" min="0" step="1" aria-label="Electrons" /> <button type="button" data-act="fill">Fill Ground State</button></span></div>
        <label class="ask-row"><span class="ask-name">Size</span><span class="energy-pair"><input name="w" type="number" min="40" step="any" aria-label="Width" /> × <input name="h" type="number" min="40" step="any" aria-label="Height" /> <select name="size-unit" aria-label="Size unit"></select></span></label>
      </div>
      <canvas class="plate-preview hero-preview-canvas" aria-label="Preview" role="img"></canvas>
      <div class="dlg-periph-opts">
        <label class="ask-row ask-check" data-row="mixing"><input name="mixing" type="checkbox" /><span class="mo-mix-head">π Below σ (2s–2p Mixing)</span></label>
        <label class="ask-row ask-check"><input name="pictures" type="checkbox" /><span>Orbital lobe pictures</span></label>
        <label class="ask-row" data-row="picture-look"><span class="ask-name">Picture Phases</span><select name="pictureLook"><option value="shaded">Shaded</option><option value="solid">Solid Black</option><option value="colour">Color</option><option value="outline">Outline</option></select></label>
        <label class="ask-row" data-row="picture-style"><span class="ask-name">Picture Shading</span><select name="pictureStyle">${ORBITAL_STYLES.map((o) => `<option value="${o.value}">${o.label}</option>`).join('')}</select></label>
        <label class="ask-row ask-check"><input name="axis" type="checkbox" /><span>Energy axis</span></label>
        <label class="ask-row ask-check"><input name="labelBack" type="checkbox" /><span>White background behind names</span></label>
      </div>
      <p class="ask-buttons"><button type="button" data-act="cancel">Cancel</button> <button type="submit" class="primary">${editing ? 'Redraw' : 'Insert'}</button></p>`;

    const $ = <T extends Element>(q: string) => form.querySelector<T>(q)!;
    addInfo($('h2'), 'On the canvas, orbital levels can be dragged up or down, clicked to add or remove electrons, and double-clicked to rename.');
    addInfo($('.mo-mix-head'), 'With 2s–2p mixing, the π orbitals lie below σ in the p set, as in B₂, C₂ and N₂. Without it, σ lies below π, as in O₂ and F₂. This option requires two atoms whose p orbitals both take part, so not LiF.');

    const canvas = $<HTMLCanvasElement>('.plate-preview');
    canvas.hidden = !preview;
    const presetSel = $<HTMLSelectElement>('select[name=preset]');
    const leftRow = $<HTMLElement>('[data-row=left]');
    const rightRow = $<HTMLElement>('[data-row=right]');
    const mixRow = $<HTMLElement>('[data-row=mixing]');
    const leftSel = $<HTMLSelectElement>('select[name=left]');
    const rightSel = $<HTMLSelectElement>('select[name=right]');
    const mixInp = $<HTMLInputElement>('input[name=mixing]');
    const elecInp = $<HTMLInputElement>('input[name=electrons]');
    const fillBtn = $<HTMLButtonElement>('[data-act=fill]');
    const picInp = $<HTMLInputElement>('input[name=pictures]');
    const picLookRow = $<HTMLElement>('[data-row=picture-look]');
    const picStyleRow = $<HTMLElement>('[data-row=picture-style]');
    const picStyleSel = $<HTMLSelectElement>('select[name=pictureStyle]');
    const picLookSel = $<HTMLSelectElement>('select[name=pictureLook]');
    const axisInp = $<HTMLInputElement>('input[name=axis]');
    const labelBackInp = $<HTMLInputElement>('input[name=labelBack]');
    const wInp = $<HTMLInputElement>('input[name=w]');
    const hInp = $<HTMLInputElement>('input[name=h]');
    const sizeUnitSel = $<HTMLSelectElement>('select[name="size-unit"]');

    const sizeBox = bindSizeInputs(wInp, hInp, sizeUnitSel, base.w, base.h, { w: 40, h: 40 }, () => redraw());

    const syncAll = () => {
      const sides = moSides(spec);
      const isMol = !!spec.molecule;
      const isCustom = !isMol && sides.left === MO_CUSTOM && sides.right === MO_CUSTOM;
      presetSel.value = presetValueForMo(spec, preferAtoms);

      leftRow.hidden = isMol || isCustom;
      rightRow.hidden = isMol || isCustom;
      leftSel.value = sides.left;
      rightSel.value = sides.right;

      const canMix = !isMol && !isCustom && mixingMatters(sides.left, sides.right);
      mixRow.hidden = isMol || isCustom;
      mixInp.disabled = !canMix;
      // (kept shown for a side made Custom, as the diagram keeps it; two atoms that can't mix have none)
      mixInp.checked = sides.mixing && (canMix || sides.left === MO_CUSTOM || sides.right === MO_CUSTOM);

      const counts = moCounts(spec.levels);
      elecInp.max = String(2 * counts.moOrbitals);
      elecInp.value = String(counts.moElectrons);

      picInp.disabled = isMol;
      picInp.checked = !isMol && !!spec.pictures;
      picLookSel.value = spec.pictureLook ?? 'shaded';
      picStyleSel.value = spec.pictureStyle ?? 'line';
      picLookRow.hidden = picStyleRow.hidden = isMol || !picInp.checked;

      axisInp.checked = spec.axis;
      labelBackInp.checked = spec.labelBack === 'white';
    };

    const gather = (): PlateData => {
      const isMol = !!spec.molecule;
      const wantPics = !isMol && picInp.checked;
      const mo: MoSpec = {
        ...spec,
        axis: axisInp.checked,
        labelBack: labelBackInp.checked ? 'white' : undefined,
        pictures: wantPics ? true : undefined,
        ...(wantPics ? { pictureLook: picLookSel.value as OrbitalLook, pictureStyle: lobeStyle(picStyleSel.value) } : {}),
      };
      if (!labelBackInp.checked) delete mo.labelBack;
      if (!wantPics) delete mo.pictures;
      const { w, h } = sizeBox.getPt();
      return {
        ...base,
        kind: 'mo',
        w,
        h,
        mo,
        ...(editing?.margins ? { margins: editing.margins } : {}),
      };
    };

    const redraw = () => {
      if (!preview) return;
      try {
        preview(gather(), canvas);
      } catch {
        // half-typed input
      }
    };

    // A ready-made molecule has more levels than most two-atom diagrams: one lower than its names need grows to
    // that, as in the Side Panel; the height it had comes back with another choice, unless it was typed since.
    let grown = spec.grown ?? null;
    const fitHeight = () => {
      const { w, h } = sizeBox.getPt(), need = moleculeHeight(L);
      if (moMolecule(spec.molecule)) {
        if (h < need) { grown = { from: h, to: need }; sizeBox.setPt(w, need); }
      } else {
        const from = grownHeight(grown ?? undefined, h);
        if (from !== undefined) sizeBox.setPt(w, from);
        grown = null;
      }
    };
    if (!editing) fitHeight();

    syncAll();

    presetSel.addEventListener('change', () => {
      const v = presetSel.value;
      if (v === 'atoms') {
        preferAtoms = true;
        if (spec.molecule || (moSides(spec).left === MO_CUSTOM && moSides(spec).right === MO_CUSTOM)) {
          spec = setMolecule(spec, 'two');
        }
      } else if (v === 'custom') {
        preferAtoms = false;
        spec = setMolecule(spec, MO_CUSTOM);
      } else if (v.startsWith('mol:')) {
        preferAtoms = false;
        spec = setMolecule(spec, v.slice(4));
      } else if (v.includes(',')) {
        preferAtoms = false;
        const [left, right] = v.split(',');
        if (spec.molecule) spec = setMolecule(spec, 'two');
        spec = setSides(spec, { left, right, fresh: true });
      }
      fitHeight();
      syncAll();
      redraw();
    });

    leftSel.addEventListener('change', () => {
      spec = setSides(spec, { left: leftSel.value });
      syncAll();
      redraw();
    });

    rightSel.addEventListener('change', () => {
      spec = setSides(spec, { right: rightSel.value });
      syncAll();
      redraw();
    });

    mixInp.addEventListener('change', () => {
      spec = setSides(spec, { mixing: mixInp.checked });
      syncAll();
      redraw();
    });

    const applyFill = () => {
      const n = Number(elecInp.value);
      if (elecInp.value.trim() === '' || !Number.isFinite(n)) return;
      spec = fillElectrons(toRelative(spec), n);
      elecInp.value = String(moCounts(spec.levels).moElectrons);
      redraw();
    };
    fillBtn.addEventListener('click', applyFill);
    elecInp.addEventListener('change', applyFill);

    picInp.addEventListener('change', () => {
      spec = { ...spec, pictures: picInp.checked || undefined };
      picLookRow.hidden = picStyleRow.hidden = !!spec.molecule || !picInp.checked;
      redraw();
    });

    picLookSel.addEventListener('change', () => {
      spec = { ...spec, pictureLook: picLookSel.value as OrbitalLook };
      redraw();
    });

    picStyleSel.addEventListener('change', () => {
      spec = { ...spec, pictureStyle: lobeStyle(picStyleSel.value) };
      redraw();
    });

    for (const ctl of [axisInp, labelBackInp]) {
      ctl.addEventListener('input', redraw);
      ctl.addEventListener('change', redraw);
    }

    d.append(form);
    document.body.append(d);
    const finish = (v: PlateData | null) => {
      d.remove();
      resolve(v);
    };
    form.querySelector('[data-act=cancel]')!.addEventListener('click', () => {
      closeModal(d);
      finish(null);
    });
    d.addEventListener('cancel', () => finish(null));
    d.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') e.stopPropagation();
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const out = gather();
      // (kept with the diagram, for the Side Panel and the quick controls to give back too)
      if (out.mo) {
        const { grown: _grown, ...mo } = out.mo;
        out.mo = { ...mo, ...(grown && out.h === grown.to ? { grown } : {}) };
      }
      if (!editing && out.mo) {
        lastMoLook = {
          w: out.w,
          // (the height a molecule grew to is not the next diagram's)
          h: grownHeight(grown ?? undefined, out.h) ?? out.h,
          axis: out.mo.axis,
          labelBack: out.mo.labelBack,
          pictures: out.mo.pictures,
          pictureLook: out.mo.pictureLook,
          pictureStyle: out.mo.pictureStyle,
        };
      }
      closeModal(d);
      finish(out);
    });

    openModal(d);
    redraw();
    presetSel.focus();
  });
}
