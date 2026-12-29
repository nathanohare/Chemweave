// Insert ▸ Lab Figures ▸ Crystal Structure (CIF)… and its Edit window: a CIF file's structure drawn
// as ORTEP thermal ellipsoids or ball-and-stick, turned with the mouse, with the crystal data
// table. The viewer of Chem SI Assistant (si_assistant/ui/xray_viewer.py, same author), rebuilt for
// the web: drag to turn, Shift+drag to turn in the page, the wheel to magnify, drag a label to move
// it. Place on Page draws it as ovals, lines and text in a frame; double-click it to come back here.

import { pushAll } from '../io/min-max';
import { MAX_SIDE_PT } from './size-units';
import { readCif, type CifBlock } from '../chem/cif';
import { COVALENT, CrystalError, crystalTable, grow, MAX_ATOMS, marksHtml, marksPlain, siteMain, structureFromCif, type M3 } from '../chem/crystal';
import { atomPoints, axisRotation, bestRotation, crystalPartialNote, crystalShapes, elementColour, labelled, defaultView, fittingZoom, moveLabelOffset, own, paintShapes, putOwn, shapesBounds, specAtoms, turnView, type CrystalSpec, type XAtom, type LabelPlace, type XShape, type XView } from '../design/xray';
import { newPlate, type PlateData } from '../design/plates';
import { infoIcon } from './info-tip';
import { formulaHtml } from './analysis-panel';
import { markDialogChanged } from './outside-click';
import { wheelFactor } from '../editor/input-prefs';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}): HTMLElementTagNameMap[K] => Object.assign(document.createElement(tag), props);

/** How the last structure was drawn (its style, not its turn), so the next starts the same way. */
let lastLook: Partial<XView> = {};
/** The formulas under Shown give deuterium as D (off: counted with the hydrogens, H). Kept for the next structure. */
let deuteriumAsD = true;

export interface CrystalOptions {
  /** Ask for a CIF file: its name and text, or null when cancelled. */
  pickFile(): Promise<{ name: string; text: string } | null>;
  /** Put text on the clipboard (the crystal data table): plain text and HTML. */
  /** Copy the text and its HTML; false when the clipboard couldn't be used (the app has said so). */
  copy(text: string, html: string): Promise<boolean | void>;
  /** A file to open straight away (a CIF dropped or opened with File ▸ Open). */
  file?: { name: string; text: string };
}

/** The figure for one data block of a CIF file, seen from its best direction. */
export function crystalFromBlock(block: CifBlock): CrystalSpec {
  const s = structureFromCif(block);
  const g = grow(s);
  const atoms = specAtoms(g.atoms);
  const r = (x: number) => Math.round(x * 1e4) / 1e4;
  const view: XView = { ...defaultView(), ...lastLook, labelOffsets: {}, hiddenMolecules: [], hiddenParts: [] };
  view.rotation = bestRotation(atoms.filter((a) => a.el !== 'H' && a.el !== 'D').map((a) => a.xyz));
  return {
    name: block.name, atoms, bonds: g.bonds, view,
    table: crystalTable(block).map(([, label, value]) => [label, value]),
    axes: s.orth.map((row) => row.map(r)) as M3,
    ...(g.complete ? {} : { partial: true }),
    ...(s.atoms.length > MAX_ATOMS ? { unitAtoms: s.atoms.length } : {}),
    ...(s.noSymmetry ? { noSymmetry: s.noSymmetry } : {}), ...(s.unreadOps ? { unreadOps: s.unreadOps } : {}), ...(s.sharedSites ? { sharedSites: s.sharedSites } : {}),
  };
}

/** A new figure's size: about 20 bond lengths across, as tall as the structure needs. */
function sizeFor(c: CrystalSpec, L: number): { w: number; h: number } {
  const b = shapesBounds(crystalShapes(c, { ...c.view, zoom: 1, labels: false }));
  const w = Math.round(20 * L);
  const h = Math.round(Math.max(6 * L, Math.min(24 * L, (w * (b[3] - b[1])) / Math.max(1, b[2] - b[0]) + 2 * c.view.labelSize)));
  return { w, h };
}

export function askCrystal(editing: PlateData | null, L: number, opts: CrystalOptions): Promise<PlateData | null> {
  return new Promise((resolve) => {
    let spec: CrystalSpec | null = editing?.crystal ? structuredClone(editing.crystal) : null;
    let size = editing ? { w: editing.w, h: editing.h } : { w: 20 * L, h: 14 * L };
    let blocks: CifBlock[] = [];
    let mag = 1;
    const d = el('dialog', { className: 'ask crystal-dialog' });
    d.setAttribute('aria-label', 'Crystal structure');
    const form = el('form', { method: 'dialog' });
    // (the browser's own check would stop Place on Page without a word for a box on the tab not showing; read() keeps the ranges)
    form.noValidate = true;
    form.innerHTML = `<h2>${editing ? 'Edit Crystal Structure' : 'Crystal Structure'}</h2>
      <p class="crystal-file"><button type="button" data-act="open">Open CIF…</button> <span class="crystal-name muted">No file open.</span> <select name="block" aria-label="Data block" hidden></select></p>
      <div class="crystal-tabs" role="tablist"><button type="button" role="tab" data-tab="0" aria-selected="true">Structure</button><button type="button" role="tab" data-tab="1" aria-selected="false">Crystal data</button></div>
      <div class="crystal-page" role="tabpanel">
        <div class="crystal-main">
          <canvas class="crystal-canvas" tabindex="0" role="img" aria-label="The structure. Drag to rotate it, Shift+drag to rotate it in the plane of the page, the wheel to magnify, drag a label to move it."></canvas>
          <p class="muted small crystal-status" role="status"></p>
        </div>
        <div class="crystal-side">
          <fieldset><legend>Drawing</legend>
            <label class="ask-check"><input type="radio" name="style" value="ortep" /> <span>Thermal ellipsoids (ORTEP)</span></label>
            <label class="ask-check"><input type="radio" name="style" value="ball" /> <span>Ball-and-stick</span></label>
            <label class="crystal-row"><span>Ellipsoids at</span> <select name="probability"><option value="30">30%</option><option value="50">50%</option><option value="70">70%</option><option value="90">90%</option></select></label>
            <label class="ask-check"><input type="checkbox" name="hydrogens" /> <span>Hydrogen atoms</span></label>
            <label class="ask-check"><input type="checkbox" name="colour" /> <span data-info="Off: black and white">Color</span></label>
            <label class="ask-check"><input type="checkbox" name="principal" /> <span>Principal ellipses</span></label>
            <label class="crystal-row"><span>Size</span> <input name="w" type="number" min="40" step="any" aria-label="Width" /> × <input name="h" type="number" min="40" step="any" aria-label="Height" /> pt</label>
          </fieldset>
          <fieldset><legend>Labels</legend>
            <div class="crystal-row"><label class="ask-check"><input type="checkbox" name="labels" /> <span>Atom labels</span></label><span class="crystal-fill"></span><input name="labelSize" type="number" min="4" max="30" step="0.5" aria-label="Label size" /> pt</div>
            <label class="crystal-row"><span data-info="Auto: clear of the other labels, the atoms and the bonds. Open side: in the widest gap between each atom's bonds. Drag a label to move it.">Position</span> <select name="labelPlace"><option value="auto">Auto</option><option value="open">Open side</option><option value="right">Right</option><option value="left">Left</option><option value="above">Above</option><option value="below">Below</option><option value="center">On atom</option></select></label>
            <label class="crystal-row"><span>Distance</span> <input name="labelGap" type="number" min="0" max="20" step="0.5" /> pt</label>
            <label class="crystal-row"><span>Format</span> <select name="labelStyle"><option value="plain">C1</option><option value="paren">C(1)</option></select></label>
            <label class="ask-check"><input type="checkbox" name="leaders" /> <span data-info="A leader line from an atom to its label when the label is moved away">Leader lines</span></label>
            <p><button type="button" data-act="labels" data-info="Reset dragged labels to their automatic positions">Reset Label Positions</button></p>
          </fieldset>
          <fieldset><legend>View</legend>
            <p class="crystal-views"><button type="button" data-view="best" title="Its longest extent across the page, looking along its thinnest direction">Auto</button><button type="button" data-view="0" title="Look along the a axis"><i>a</i></button><button type="button" data-view="1" title="Look along the b axis"><i>b</i></button><button type="button" data-view="2" title="Look along the c axis"><i>c</i></button></p>
          </fieldset>
          <fieldset class="crystal-shown"><legend>Shown</legend><div class="crystal-parts"></div></fieldset>
        </div>
        <div class="crystal-atoms" hidden>
          <div class="crystal-atoms-head"><span data-info="Check an atom to label it, and choose where its label goes (Default: as Labels ▸ Position). Point at a row to find its atom in the drawing.">Atoms</span><span class="crystal-fill"></span><button type="button" class="link" data-act="atoms-all">All</button><button type="button" class="link" data-act="atoms-none">None</button></div>
          <input type="search" class="crystal-find" placeholder="Find (C1, N…)" aria-label="Find an atom" />
          <div class="crystal-atom-list" role="list"></div>
        </div>
      </div>
      <div class="crystal-page" role="tabpanel" hidden>
        <div class="crystal-table-wrap"><table class="crystal-table"><tbody></tbody></table></div>
        <p><button type="button" data-act="copy-table" title="Copy the table to paste into Word, Excel or a document here">Copy Table</button></p>
      </div>
      <p class="ask-buttons"><button type="button" data-act="cancel">Cancel</button> <button type="submit" class="primary">${editing ? 'Redraw' : 'Place on Page'}</button></p>`;
    const $ = <T extends Element>(q: string) => form.querySelector<T>(q)!;
    const canvas = $<HTMLCanvasElement>('.crystal-canvas');
    const status = $<HTMLElement>('.crystal-status');
    const blockSel = $<HTMLSelectElement>('select[name=block]');
    const place = $<HTMLButtonElement>('button[type=submit]');

    // ---- tabs
    const pages = [...form.querySelectorAll<HTMLElement>('.crystal-page')];
    const tabs = [...form.querySelectorAll<HTMLButtonElement>('[data-tab]')];
    tabs.forEach((t, i) => t.addEventListener('click', () => { pages.forEach((p, k) => (p.hidden = k !== i)); tabs.forEach((b, k) => b.setAttribute('aria-selected', String(k === i))); if (i === 0) draw(); }));

    // ---- the settings boxes
    const input = (n: string) => form.querySelector<HTMLInputElement>(`input[name=${n}]`)!;
    const show = () => {
      const unavailable = !spec;
      for (const fieldset of form.querySelectorAll<HTMLFieldSetElement>('.crystal-side fieldset')) {
        fieldset.disabled = unavailable;
        fieldset.title = unavailable ? 'Open a CIF file first' : '';
      }
      for (const control of form.querySelectorAll<HTMLInputElement | HTMLButtonElement>('.crystal-atoms input, .crystal-atoms button')) {
        control.disabled = unavailable;
        control.title = unavailable ? 'Open a CIF file first' : '';
      }
      place.disabled = unavailable;
      place.title = unavailable ? 'Open a CIF file first' : '';
      canvas.tabIndex = unavailable ? -1 : 0;
      if (unavailable) canvas.style.cursor = '';
      const v = spec?.view ?? { ...defaultView(), ...lastLook };
      form.querySelectorAll<HTMLInputElement>('input[name=style]').forEach((r) => (r.checked = r.value === v.style));
      $<HTMLSelectElement>('select[name=probability]').value = String(v.probability);
      for (const k of ['hydrogens', 'colour', 'principal', 'labels'] as const) input(k).checked = v[k];
      input('labelSize').value = String(v.labelSize);
      input('leaders').checked = !!v.leaders;
      input('labelGap').value = String(v.labelGap ?? 2.5);
      $<HTMLSelectElement>('select[name=labelPlace]').value = v.labelPlace ?? 'open';
      $<HTMLSelectElement>('select[name=labelStyle]').value = v.labelStyle ?? 'plain';
      input('w').value = String(Math.round(size.w));
      input('h').value = String(Math.round(size.h));
      const ortep = v.style === 'ortep';
      $<HTMLSelectElement>('select[name=probability]').disabled = !ortep;
      input('principal').disabled = !ortep;
      for (const el of form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>('input[name=labelSize], select[name=labelPlace], input[name=labelGap], select[name=labelStyle], input[name=leaders], [data-act=labels]')) el.disabled = !v.labels;
      atomControls(unavailable || !v.labels);
    };
    /** The atom list's boxes, All and None: unavailable with Atom labels off (they say which atoms are labeled, and where). */
    const atomControls = (off: boolean) => {
      for (const control of form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>('.crystal-atom-list input, .crystal-atom-list select, [data-act=atoms-all], [data-act=atoms-none]')) control.disabled = off;
    };
    /** `whole`: what is typed is done with, so a size too small is brought up to the smallest (while typing, the 3 of 300 is left alone). */
    const read = (whole = false) => {
      if (!spec) return;
      const v = spec.view;
      // (a stick, fill or wire view, which the window has no button for, stays as it is: none of the two buttons is on)
      v.style = (form.querySelector<HTMLInputElement>('input[name=style]:checked')?.value as XView['style'] | undefined) ?? v.style;
      v.probability = Number($<HTMLSelectElement>('select[name=probability]').value) as XView['probability'];
      for (const k of ['hydrogens', 'colour', 'principal', 'labels'] as const) v[k] = input(k).checked;
      const ls = parseFloat(input('labelSize').value);
      if (ls > 0) v.labelSize = Math.min(30, Math.max(4, ls));
      v.leaders = input('leaders').checked;
      const gap = parseFloat(input('labelGap').value);
      if (gap >= 0) v.labelGap = Math.min(20, gap);
      v.labelPlace = $<HTMLSelectElement>('select[name=labelPlace]').value as LabelPlace;
      v.labelStyle = $<HTMLSelectElement>('select[name=labelStyle]').value as XView['labelStyle'];
      const w = parseFloat(input('w').value), h = parseFloat(input('h').value);
      // (at most 200 inches, the longest side a PDF page has)
      // (the boxes show whole points: a size left as it was shown stays exactly what it was)
      const side = (v: number, was: number) => (v === Math.round(was) || !Number.isFinite(v) || (v < 40 && !whole) ? was : Math.min(MAX_SIDE_PT, Math.max(40, v)));
      size = { w: side(w, size.w), h: side(h, size.h) };
      // (and the boxes show what is used)
      if (whole) {
        input('w').value = String(Math.round(size.w));
        input('h').value = String(Math.round(size.h));
        input('labelSize').value = String(v.labelSize);
        input('labelGap').value = String(v.labelGap);
      }
      const ortep = v.style === 'ortep';
      $<HTMLSelectElement>('select[name=probability]').disabled = !ortep;
      input('principal').disabled = !ortep;
      for (const el of form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>('input[name=labelSize], select[name=labelPlace], input[name=labelGap], select[name=labelStyle], input[name=leaders], [data-act=labels]')) el.disabled = !v.labels;
      atomControls(!v.labels);
    };

    // ---- molecules and disorder parts shown
    const fillParts = () => {
      const box = $<HTMLElement>('.crystal-parts');
      box.innerHTML = '';
      if (!spec) return;
      const s = spec;
      const mols = [...new Set(s.atoms.map((a) => a.mol))].sort((a, b) => a - b);
      const parts = [...new Set(s.atoms.map((a) => a.part).filter((p): p is string => !!p))].sort();
      const row = (text: string, on: boolean, set: (v: boolean) => void, note?: string, formula = '') => {
        const l = el('label', { className: 'ask-check' });
        const c = el('input', { type: 'checkbox', checked: on });
        c.addEventListener('change', () => { set(c.checked); draw(); });
        const name = el('span', { textContent: text });
        if (formula) name.append(el('span', { innerHTML: formulaHtml(formula) }));
        l.append(c, name);
        // (how the formula was read, where it is a guess: behind an "i")
        if (note) l.append(infoIcon(note));
        box.append(l);
      };
      let withD = false;
      if (mols.length > 1) for (const m of mols) {
        const notes: string[] = [];
        const atoms = s.atoms.filter((a) => a.mol === m);
        const formula = moleculeFormula(atoms, s.sharedSites, notes, deuteriumAsD);
        // (as counted, whichever way it is written now: a site shared by H and D can give it too)
        withD ||= /D(?![a-z])/.test(deuteriumAsD ? formula : moleculeFormula(atoms, s.sharedSites));
        row(`Molecule ${m + 1}: `, !s.view.hiddenMolecules.includes(m), (on) => {
          s.view.hiddenMolecules = on ? s.view.hiddenMolecules.filter((x) => x !== m) : [...s.view.hiddenMolecules, m];
        }, notes.join(' ') || undefined, formula);
      }
      // (only where a formula with deuterium in it is listed)
      if (withD) {
        row('Deuterium as D in formulas', deuteriumAsD, (on) => { deuteriumAsD = on; fillParts(); $<HTMLInputElement>('.crystal-deuterium').focus(); }, 'Off: deuterium is counted as H.');
        box.lastElementChild!.querySelector('input')!.classList.add('crystal-deuterium');
      }
      for (const p of parts) {
        row(`Disorder part ${p}`, !s.view.hiddenParts.includes(p), (on) => {
          s.view.hiddenParts = on ? s.view.hiddenParts.filter((x) => x !== p) : [...s.view.hiddenParts, p];
        });
      }
      $<HTMLElement>('.crystal-shown').hidden = !box.childElementCount;
    };

    // ---- the atom list: label each atom or not, and where
    const SIDES: [LabelPlace | '', string][] = [['', 'Default'], ['auto', 'Auto'], ['open', 'Open side'], ['right', 'Right'], ['left', 'Left'], ['above', 'Above'], ['below', 'Below'], ['center', 'On atom']];
    let hot: string | null = null;
    const fillAtoms = () => {
      const list = $<HTMLElement>('.crystal-atom-list');
      $<HTMLElement>('.crystal-atoms').hidden = !spec?.atoms.length;
      list.innerHTML = '';
      if (!spec) return;
      const s = spec;
      const seen = new Set<string>();
      const atoms = s.atoms.filter((a) => {
        if (seen.has(a.label) || ((a.el === 'H' || a.el === 'D') && !s.view.hydrogens)) return false;
        seen.add(a.label);
        return true;
      });
      // the other atoms first, then the hydrogens, each by label (C2 before C10)
      atoms.sort((p, q) => Number(p.el === 'H' || p.el === 'D') - Number(q.el === 'H' || q.el === 'D') || p.label.localeCompare(q.label, undefined, { numeric: true }));
      const find = $<HTMLInputElement>('.crystal-find').value.trim().toLowerCase();
      for (const a of atoms) {
        if (find && !a.label.toLowerCase().startsWith(find)) continue;
        const row = el('div', { className: 'crystal-atom' });
        row.setAttribute('role', 'listitem');
        const box = el('label');
        const c = el('input', { type: 'checkbox', checked: labelled(s.view, a) });
        c.setAttribute('aria-label', `Label ${a.label}`);
        c.addEventListener('change', () => {
          const all = { ...s.view.labelAtoms };
          if (c.checked === !(a.el === 'H' || a.el === 'D')) delete all[a.label]; else putOwn(all, a.label, c.checked);
          s.view.labelAtoms = all;
          draw();
        });
        const dot = el('i');
        dot.style.background = elementColour(a.el);
        box.append(c, dot, el('span', { textContent: a.label }));
        const side = el('select');
        side.setAttribute('aria-label', `Where the ${a.label} label goes`);
        for (const [v, t] of SIDES) side.append(el('option', { value: v, textContent: t }));
        side.value = own(s.view.labelSides, a.label) ?? '';
        side.addEventListener('change', (e) => {
          e.stopPropagation();
          const all = { ...s.view.labelSides };
          if (side.value) putOwn(all, a.label, side.value as LabelPlace); else delete all[a.label];
          s.view.labelSides = all;
          // (a label dragged by hand goes where it is now told)
          delete s.view.labelOffsets[a.label];
          draw();
        });
        row.append(box, side);
        row.addEventListener('pointerenter', () => { hot = a.label; draw(); });
        row.addEventListener('pointerleave', () => { if (hot === a.label) { hot = null; draw(); } });
        list.append(row);
      }
      atomControls(!s.view.labels);
    };
    /** All: every atom shown labelled (hydrogens too, when shown). None: no labels. */
    const setAllLabels = (on: boolean) => {
      if (!spec) return;
      const all: Record<string, boolean> = {};
      for (const a of spec.atoms) {
        const h = a.el === 'H' || a.el === 'D';
        if (!on) all[a.label] = false;
        else if (h && spec.view.hydrogens) all[a.label] = true;
      }
      spec.view.labelAtoms = all;
      fillAtoms();
      draw();
    };
    $<HTMLInputElement>('.crystal-find').addEventListener('input', (e) => { e.stopPropagation(); fillAtoms(); });
    // Enter finishes the search; it doesn't place the figure
    $<HTMLInputElement>('.crystal-find').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });

    const fillTable = () => {
      const body = $<HTMLTableElement>('.crystal-table').tBodies[0];
      body.innerHTML = '';
      for (const [label, value] of spec?.table ?? []) {
        const tr = body.insertRow();
        tr.insertCell().innerHTML = marksHtml(label);
        tr.insertCell().innerHTML = marksHtml(value);
      }
      $<HTMLButtonElement>('[data-act=copy-table]').disabled = !spec?.table?.length;
    };

    // ---- drawing (as it will be on the page: the size above, magnified by the wheel)
    let shown: XShape[] = [];
    /** Where each label went at the last full drawing, and the labels held there while dragging. */
    let placedAt: Record<string, [number, number]> = {};
    let frozen: Record<string, [number, number]> | null = null;
    let lastFull = 0;
    let k = 1, ox = 0, oy = 0;
    function draw(): void {
      const dpr = window.devicePixelRatio || 1;
      const cw = canvas.clientWidth || 520, ch = canvas.clientHeight || 360;
      canvas.width = Math.round(cw * dpr);
      canvas.height = Math.round(ch * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, cw, ch);
      if (!spec) {
        shown = [];
        ctx.fillStyle = '#6b6b6b';
        ctx.font = '13px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Open a CIF file to see its structure.', cw / 2, ch / 2);
        ctx.textAlign = 'start';
        return;
      }
      // while dragging: the other labels stay where they were (placing them all takes a moment), in
      // the fitting of the zoom too, which draws the labels itself (twice) and would place them afresh
      const held: XView = frozen ? { ...spec.view, labelOffsets: { ...frozen, ...spec.view.labelOffsets } } : spec.view;
      const v = { ...held, zoom: fittingZoom(spec, held, size.w, size.h) };
      shown = crystalShapes(spec, v);
      if (!frozen) { placedAt = {}; for (const t of shown) if (t.kind === 'text' && t.key) putOwn(placedAt, t.key, [t.centre![0] - t.anchor![0], t.centre![1] - t.anchor![1]]); lastFull = performance.now(); }
      // the page's box for the figure, fitted to the canvas, then magnified about its middle
      k = Math.min((cw - 16) / size.w, (ch - 16) / size.h) * mag;
      ox = cw / 2;
      oy = ch / 2;
      const b = shapesBounds(shown);
      const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
      ctx.save();
      ctx.translate(ox, oy);
      ctx.scale(k, k);
      ctx.strokeStyle = '#d8dde6';
      ctx.lineWidth = 1 / k;
      ctx.setLineDash([4 / k, 4 / k]);
      ctx.strokeRect(-size.w / 2, -size.h / 2, size.w, size.h);
      ctx.setLineDash([]);
      ctx.translate(-cx, -cy);
      paintShapes(ctx, shown);
      // the atom pointed at in the list: a ring round it
      if (hot) {
        const at = atomPoints(spec, v);
        ctx.strokeStyle = getComputedStyle(form).getPropertyValue('--accent').trim() || '#0e7c93';
        ctx.lineWidth = 2 / k;
        spec.atoms.forEach((a, i) => {
          const p = a.label === hot ? at.get(i) : undefined;
          if (!p) return;
          ctx.beginPath();
          ctx.arc(p[0], p[1], 7 / k + 4, 0, 2 * Math.PI);
          ctx.stroke();
        });
      }
      ctx.restore();
      shiftX = cx;
      shiftY = cy;
    }
    let shiftX = 0, shiftY = 0;
    /** A point on the canvas (CSS px) in the drawing's points. */
    const toDrawing = (e: MouseEvent): [number, number] => {
      const r = canvas.getBoundingClientRect();
      return [(e.clientX - r.left - ox) / k + shiftX, (e.clientY - r.top - oy) / k + shiftY];
    };
    const labelAt = (p: [number, number]): XShape | null => {
      for (const s of shown) {
        if (s.kind !== 'text') continue;
        const w = 0.6 * s.size! * s.text!.length;
        if (p[0] >= s.centre![0] - 2 && p[0] <= s.centre![0] + w + 2 && p[1] >= s.centre![1] - s.size! - 2 && p[1] <= s.centre![1] + 3) return s;
      }
      return null;
    };

    // ---- the mouse: turn, turn in the page, drag a label, magnify
    let drag: { x: number; y: number; label: XShape | null; plane: boolean } | null = null;
    canvas.addEventListener('pointerdown', (e) => {
      if (!spec) return;
      canvas.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, label: labelAt(toDrawing(e)), plane: e.shiftKey || e.button === 2 };
      if (spec.view.labels && spec.view.labelPlace === 'auto') {
        frozen = { ...placedAt };
        if (drag.label) delete frozen[drag.label.key!];
      }
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!spec) return;
      if (!drag) { canvas.style.cursor = labelAt(toDrawing(e)) ? 'move' : 'grab'; return; }
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX;
      drag.y = e.clientY;
      if (drag.label) {
        const s = drag.label;
        moveLabelOffset(spec.view.labelOffsets, s.key!, [s.centre![0] - s.anchor![0], s.centre![1] - s.anchor![1]], dx / k, dy / k);
        draw();
        drag.label = shown.find((x) => x.kind === 'text' && x.key === s.key) ?? null;
        return;
      }
      spec.view.rotation = drag.plane ? turnView(spec.view.rotation, 0, 0, -dx * 0.5) : turnView(spec.view.rotation, dy * 0.5, dx * 0.5);
      // turning: the labels placed afresh every so often, held in between
      if (frozen && performance.now() - lastFull > 150) { frozen = null; draw(); frozen = { ...placedAt }; } else draw();
    });
    const end = () => { drag = null; if (frozen) { frozen = null; draw(); } };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); mag = Math.min(8, Math.max(0.5, mag * wheelFactor(e))); draw(); }, { passive: false });
    canvas.addEventListener('keydown', (e) => {
      if (!spec) return;
      const step = e.shiftKey ? 15 : 5;
      const turn = { ArrowLeft: [0, -step], ArrowRight: [0, step], ArrowUp: [-step, 0], ArrowDown: [step, 0] }[e.key];
      if (!turn) return;
      e.preventDefault();
      spec.view.rotation = turnView(spec.view.rotation, turn[0], turn[1]);
      markDialogChanged(d);
      draw();
    });

    // ---- opening a file
    const useBlock = (i: number) => {
      try {
        spec = crystalFromBlock(blocks[i]);
        size = sizeFor(spec, L);
        mag = 1;
        const heavy = spec.atoms.filter((a) => a.el !== 'H' && a.el !== 'D').length;
        const own = spec.atoms.filter((a) => a.own).length;
        const mols = new Set(spec.atoms.map((a) => a.mol)).size;
        // (an asymmetric unit cut short says how many atoms the file has, not only the ones shown)
        const cut = crystalPartialNote(spec);
        status.textContent = `${spec.atoms.length} atoms (${spec.unitAtoms ? `${spec.unitAtoms} in the file, ${own} of them shown` : `${own} in the file`}, ${heavy} not hydrogen), ${mols} molecule${mols === 1 ? '' : 's'}.` + (cut ? ` ${cut}` : '');
      } catch (err) {
        spec = null;
        status.textContent = err instanceof CrystalError ? err.message : 'This structure could not be drawn.';
      }
      show();
      fillParts();
      fillAtoms();
      fillTable();
      draw();
    };
    const openText = (name: string, text: string) => {
      blocks = readCif(text).filter((b) => b.rows('_atom_site_label').length);
      $<HTMLElement>('.crystal-name').textContent = name;
      blockSel.innerHTML = '';
      blocks.forEach((b, i) => blockSel.add(new Option(b.name || `(block ${i + 1})`, String(i))));
      blockSel.hidden = blocks.length < 2;
      if (!blocks.length) {
        spec = null;
        status.textContent = 'This file has no structure: no data block with atoms (_atom_site_ table).';
        show(); fillParts(); fillAtoms(); fillTable(); draw();
        return;
      }
      useBlock(0);
    };
    blockSel.addEventListener('change', () => useBlock(Number(blockSel.value)));

    const finish = (v: PlateData | null) => { d.remove(); resolve(v); };
    form.addEventListener('click', async (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      const act = b.dataset.act, view = b.dataset.view;
      if (act === 'cancel') { d.close(); finish(null); }
      else if (act === 'open') { const f = await opts.pickFile(); if (f) openText(f.name, f.text); }
      else if (act === 'labels' && spec) { spec.view.labelOffsets = {}; spec.view.labelSides = {}; fillAtoms(); draw(); }
      else if ((act === 'atoms-all' || act === 'atoms-none') && spec) setAllLabels(act === 'atoms-all');
      else if (act === 'copy-table' && spec?.table) {
        const rows = spec.table;
        const copied = await opts.copy(rows.map(([l, v]) => `${marksPlain(l)}\t${marksPlain(v)}`).join('\n'), `<table>${rows.map(([l, v]) => `<tr><td>${marksHtml(l)}</td><td>${marksHtml(v)}</td></tr>`).join('')}</table>`);
        // (false: the clipboard couldn't be used, and the app has said so)
        if (copied !== false) status.textContent = 'Copied the table: paste it into Word, Excel or a document here.';
      } else if (view !== undefined && spec) {
        if (view === 'best') spec.view.rotation = bestRotation(spec.atoms.filter((a) => a.el !== 'H' && a.el !== 'D').map((a) => a.xyz));
        else if (spec.axes) { const n = Number(view); spec.view.rotation = axisRotation([spec.axes[0][n], spec.axes[1][n], spec.axes[2][n]]); }
        draw();
      }
    });
    form.addEventListener('change', (e) => { read(true); if ((e.target as HTMLElement).matches('input[name=hydrogens], input[name=labels]')) fillAtoms(); draw(); });
    form.addEventListener('input', (e) => { if ((e.target as HTMLElement).matches('input[type=number]')) { read(); draw(); } });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!spec) return;
      read();
      const { style, probability, hydrogens, colour, principal, labels, labelSize, labelPlace, labelGap, leaders, labelStyle } = spec.view;
      lastLook = { style, probability, hydrogens, colour, principal, labels, labelSize, labelPlace, labelGap, leaders, labelStyle };
      const base = editing ?? newPlate('crystal', L);
      d.close();
      finish({ ...base, kind: 'crystal', w: size.w, h: size.h, crystal: spec });
    });
    d.addEventListener('cancel', () => finish(null));
    form.append();
    d.append(form);
    document.body.append(d);
    d.showModal();
    show();
    fillParts();
    fillAtoms();
    fillTable();
    if (opts.file) openText(opts.file.name, opts.file.text);
    else {
      if (spec) $<HTMLElement>('.crystal-name').textContent = spec.name || 'Crystal structure';
      draw();
    }
    new ResizeObserver(() => { if (!pages[0].hidden) draw(); }).observe(canvas);
  });
}

/**
 * A molecule's formula for the list of what is shown (Hill order), counting what is really there once.
 *
 * Each atom counts as much as its site is occupied, and the sums are rounded (CIF core dictionary,
 * _atom_site_occupancy: "the fraction of the atom type present at this site"). So the alternate positions of a
 * disordered atom (parts 1 and 2 of _atom_site_disorder_group, occupancies 0.6 and 0.4) count once together, every
 * disordered region of a molecule counts (parts 1 and 2, then 3 and 4), and a molecule disordered about a special
 * position (a negative part, whose copy made by symmetry is the other orientation, each half occupied) counts once.
 *
 * A figure made before occupancies were kept has none on its disordered atoms. Then, as the dictionary gives no
 * other way to tell the alternatives apart (_atom_site_disorder_assembly isn't kept either), the atoms with no
 * part, those of a negative part (all of them: they aren't an alternative to parts 1 and 2), and those of the
 * lowest positive part (in number order: 9 before 10) are counted: one region's alternatives once, though a
 * second region's are then left out. A heavy hydrogen (D) is counted as H here, as it was before (left as it
 * was: whether to show D separately is for the maintainer to decide).
 */
/** Most bonds an atom of these elements makes in a molecule (H and the halogens one, O two, B, C, N and Si four). */
const MOST_BONDS: Record<string, number> = { H: 1, D: 1, F: 1, Cl: 1, Br: 1, I: 1, O: 2, B: 4, C: 4, N: 4, Si: 4 };

/**
 * Whether an atom has more neighbours, within the distance a bond is read at when a crystal's molecules are grown
 * (covalent radii, Cordero et al., Dalton Trans. 2008, 2832, plus 0.45 Å; two H atoms never bonded), than its element
 * makes bonds (MOST_BONDS): the mark of two orientations of one molecule drawn over each other.
 */
function overBonded(atoms: { el: string; xyz?: readonly number[] }[]): boolean {
  const at = atoms.filter((a) => a.xyz && a.xyz.length >= 3 && a.xyz.slice(0, 3).every(Number.isFinite)).sort((a, b) => a.xyz![0] - b.xyz![0]);
  const r = (el: string) => (Object.hasOwn(COVALENT, el) ? COVALENT[el] : el === 'D' ? COVALENT.H : 1.5);
  const reach = 2 * Math.max(...at.map((a) => r(a.el)), 0) + 0.45;
  const n = at.map(() => 0);
  for (let i = 0; i < at.length; i++) {
    const a = at[i].xyz!;
    for (let j = i + 1; j < at.length && at[j].xyz![0] - a[0] <= reach; j++) {
      const hi = at[i].el === 'H' || at[i].el === 'D', hj = at[j].el === 'H' || at[j].el === 'D';
      if (hi && hj) continue;
      const b = at[j].xyz!, d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      if (d >= 0.1 && d <= r(at[i].el) + r(at[j].el) + 0.45) { n[i]++; n[j]++; }
    }
  }
  return at.some((a, i) => n[i] > (MOST_BONDS[a.el] ?? Infinity));
}

/**
 * The elements that share a site with another element (a 50% Cl / 50% Br site: CIF lists each element as its own
 * atom, at the same place, each with its occupancy). Atoms count as one site when they are under 0.5 Å apart
 * (much closer than any bond, 0.74 Å in H2 being the shortest: CRC Handbook, bond lengths), each only partly there
 * and the site's shares adding up to no more than one atom. H and D are left to the count of their own.
 */
function mixedSites<A extends { el: string; xyz?: readonly number[] }>(atoms: readonly A[], share: (a: A) => number): A[][] {
  const out: A[][] = [];
  const at = atoms.filter((a) => a.el !== 'H' && a.el !== 'D' && share(a) > 0 && share(a) < 1 - 1e-6 && a.xyz && a.xyz.length >= 3 && a.xyz.slice(0, 3).every(Number.isFinite))
    .sort((a, b) => a.xyz![0] - b.xyz![0]);
  const root = at.map((_, i) => i);
  const find = (i: number): number => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
  for (let i = 0; i < at.length; i++) {
    const a = at[i].xyz!;
    for (let j = i + 1; j < at.length && at[j].xyz![0] - a[0] < 0.5; j++) {
      const b = at[j].xyz!;
      if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 0.5) root[find(j)] = find(i);
    }
  }
  const sites = new Map<number, A[]>();
  at.forEach((a, i) => { const r = find(i); sites.set(r, [...(sites.get(r) ?? []), a]); });
  // (each site's atoms in the order they are listed)
  const place = new Map(atoms.map((a, i) => [a, i]));
  for (const site of sites.values()) {
    const els = new Set(site.map((a) => a.el));
    if (els.size >= 2 && site.reduce((t, a) => t + share(a), 0) <= 1 + 0.02) out.push(site.sort((a, b) => place.get(a)! - place.get(b)!));
  }
  // (and the sites too, so the formula doesn't depend on how the cell lies)
  return out.sort((a, b) => place.get(a[0])! - place.get(b[0])!);
}

/** Shared sites in groups that have no element in common, each with its elements in the order they come. */
function sharedGroups<A extends { el: string }>(sites: readonly A[][]): { mixed: string[]; sites: A[][] }[] {
  const out: { mixed: string[]; sites: A[][] }[] = [];
  for (const site of sites) {
    const els = new Set(site.map((a) => a.el)), met = out.filter((g) => g.mixed.some((e) => els.has(e)));
    const into = met[0] ?? { mixed: [], sites: [] };
    if (!met.length) out.push(into);
    for (const g of met.slice(1)) { pushAll(into.mixed, g.mixed); pushAll(into.sites, g.sites); out.splice(out.indexOf(g), 1); }
    for (const e of els) if (!into.mixed.includes(e)) into.mixed.push(e);
    into.sites.push(site);
  }
  return out;
}

/**
 * A molecule's formula as the figure's atoms give it, a site the CIF shares between elements (drawn as one atom,
 * its largest share: crystal.ts oneAtomPerSite) counted with every element's share there, so a 40/30/30 site
 * still holds one atom.
 */
export function moleculeFormula(atoms: readonly XAtom[], sharedSites: CrystalSpec['sharedSites'], notes?: string[], deuterium = true): string {
  const sites = new Map((sharedSites ?? []).map((s) => [s.label, s]));
  return formulaOf(atoms.flatMap((a) => {
    const s = sites.get(a.label);
    if (!s || !s.shares.some((x) => x.element === a.el)) return [a];
    // (no occupancies in the file, or shares that come to more than one atom, 0.55 and 0.6: the site is the one atom
    // drawn there, as mixedSites joins only shares below 1 that come to no more than one atom)
    const total = s.shares.reduce((t, x) => t + x.occupancy, 0);
    if (!(total <= 1 + 0.02) || s.shares.some((x) => x.occupancy >= 1 - 1e-6)) return [{ ...a, occ: Math.min(1, total) || 1 }];
    return s.shares.map((x) => ({ ...a, el: x.element, occ: x.occupancy }));
  }), notes, deuterium);
}

/**
 * What the shares of the atoms of negative disorder parts (SHELXL's PART -n, disordered about a special position) are
 * multiplied by for one whole orientation: each site's share times its images in the molecule, the parts added up,
 * made up to 1. A site already there whole (an atom on the special position itself, which every orientation has) says
 * nothing of the others' shares and keeps its own. Positive parts that don't come to whole atoms among themselves are
 * the other alternatives of the same place and are added in (parts -1 and 2, half each). 1 where they already come to
 * that, beside atoms outside the part where they are no even share, or where an atom has no label to tell its images by.
 */
function oneOrientation<A extends { label?: string; part?: string }>(atoms: readonly A[], weight: (a: A) => number, joined: boolean): (a: A) => number {
  const as = () => 1;
  const sites = new Map<string, Map<string, number>>(), others = new Map<string, number>();
  for (const a of atoms) {
    const k = Number(a.part);
    if (k > 0) others.set(a.part!, Math.max(others.get(a.part!) ?? 0, weight(a)));
    if (!(k < 0)) continue;
    if (!a.label) return as;
    const part = sites.get(a.part!) ?? new Map<string, number>();
    sites.set(a.part!, part);
    part.set(a.label, (part.get(a.label) ?? 0) + weight(a));
  }
  const whole = (w: number) => w >= 0.98;
  let total = 0;
  for (const part of sites.values()) { let most = 0; for (const w of part.values()) if (!whole(w)) most = Math.max(most, w); total += most; }
  let rest = 0;
  for (const w of others.values()) rest += w;
  rest -= Math.floor(rest + 0.02);
  if (!(total > 0) || whole(total + Math.max(0, rest))) return as;
  // (positive alternatives that leave the place short of a whole atom are shares of the same one: scaled alike)
  const mixed = rest > 0.02, sum = mixed ? total + rest : total;
  if (joined && Math.abs(1 / sum - Math.round(1 / sum)) > 0.04) return as;
  return (a) => { const k = Number(a.part); return k < 0 ? (whole(sites.get(a.part!)?.get(a.label!) ?? 0) ? 1 : 1 / sum) : k > 0 && mixed ? 1 / sum : 1; };
}

export function formulaOf(atoms: { el: string; label?: string; part?: string; occ?: number; xyz?: readonly number[] }[], notes?: string[], deuterium = true): string {
  const grouped = (p: string | undefined): p is string => !!p && p !== '0';
  const old = atoms.some((a) => grouped(a.part) && a.occ === undefined);
  const firstPart = Math.min(...atoms.map((a) => (grouped(a.part) ? Number(a.part) : NaN)).filter((x) => Number.isFinite(x) && x > 0));
  const n = new Map<string, number>();
  const weight = (a: { part?: string; occ?: number }): number => {
    const w = a.occ !== undefined && Number.isFinite(a.occ) && a.occ >= 0 ? Math.min(a.occ, 1) : 1;
    if (old && grouped(a.part)) { const k = Number(a.part); return Number.isFinite(k) && k > 0 && k !== firstPart ? 0 : 1; }
    return w;
  };
  // (a molecule's sites weighed against its own fullest one: a solvent molecule half there, or one
  // orientation of a disordered one, is still the whole molecule, CH4O not CH2O; a molecule with
  // only some of its sites shared keeps their shares; one disordered about a special position, a
  // negative part, holds one of its orientations, or, joined through an atom outside the part, all of them: its
  // sites' shares times how often each is there, made up to one)
  // (only where it can be told apart from a site shared within the molecule: the atoms outside a disorder part
  // all equally there, a disorder region weighed by its parts' shares added up, and no two of the atoms outside a
  // part that are alternatives of one another, two atoms of one element (not H) closer than any bond between
  // them can be, under 1.0 Å (N≡N, 1.10 Å, is the shortest such bond: CRC Handbook, bond lengths), as a molecule
  // disordered over two orientations with no disorder-group column is, each orientation half there, or an atom with
  // more bonds than its element makes, overBonded, as those orientations further apart show)
  // Parts are added up as one region: two disorder regions in one molecule, with no _atom_site_disorder_assembly to
  // tell them apart, are left unscaled)
  const special = atoms.some((a) => Number(a.part) < 0);
  const plain = atoms.filter((a) => !grouped(a.part));
  // (a site shared between elements counts with its shares added up, so one shared 50:50 is there whole: a molecule that
  // is only that site is one atom, never half of two)
  const siteTotal = new Map<(typeof atoms)[number], number>();
  const siteAtoms = mixedSites(atoms, weight);
  for (const site of siteAtoms) { const t = site.reduce((m, a) => m + weight(a), 0); for (const a of site) siteTotal.set(a, t); }
  const present = (a: (typeof atoms)[number]): number => Math.min(1, siteTotal.get(a) ?? weight(a));
  const looks = new Set(plain.map((a) => present(a).toFixed(2)));
  const partTop = new Map<string, number>();
  for (const a of atoms) if (grouped(a.part)) partTop.set(a.part, Math.max(partTop.get(a.part) ?? 0, weight(a)));
  const region = [...partTop.values()].reduce((m, w) => m + w, 0);
  const shared = plain.filter((a) => present(a) < 1 && a.el !== 'H' && a.el !== 'D');
  const placed = shared.every((a) => a.xyz && a.xyz.length >= 3 && a.xyz.slice(0, 3).every(Number.isFinite));
  // (sorted along x, so only atoms within 1 Å along x are compared: a large cluster stays quick)
  const byX = placed && !special && looks.size <= 1 ? [...shared].sort((a, b) => a.xyz![0] - b.xyz![0]) : [];
  let overlaps = false;
  for (let i = 0; i < byX.length && !overlaps; i++) {
    const a = byX[i].xyz!;
    for (let j = i + 1; j < byX.length && byX[j].xyz![0] - a[0] < 1.0; j++) {
      const b = byX[j].xyz!;
      if (byX[j].el === byX[i].el && Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1.0) { overlaps = true; break; }
    }
  }
  // (orientations further apart: one atom then has more bonds, by the distances the molecule was grown by, covalent
  // radii plus 0.45 Å, than its element can make, the O of one half water bonded to the other's O and its two H)
  // (a site shared between elements is one atom here too: its two, a little apart, are no two orientations, so a molecule half
  // there with such a site is still the whole one, C6H5Cl not C3H3Cl)
  const others = new Set(siteAtoms.flatMap((site) => site.filter((a) => a !== siteMain(site, weight))));
  if (!overlaps && byX.length) overlaps = overBonded(plain.filter((a) => !others.has(a)));
  // (and a molecule of nothing but k equally shared atoms of one element, no H placed, each 1/k there: the k places
  // of one disordered atom (a water's O with its H not found), not one molecule partly there, but for the halogens'
  // own molecules, F2, Cl2, Br2, I2, as long as theirs (1.42, 1.99, 2.28, 2.67 Å: CRC Handbook, bond lengths); a
  // half-there O2 can't be told from a water's O over two places: read as that, with a note saying so)
  if (!overlaps && byX.length && shared.length === plain.length && plain.every((a) => a.el === plain[0].el)) {
    const k = Math.round(1 / weight(plain[0]));
    const own: Record<string, number> = { F: 1.42, Cl: 1.99, Br: 2.28, I: 2.67 };
    const far = (own[plain[0].el] ?? Infinity) * 0.95;
    const apart = byX.some((a, i) => byX.some((b, j) => j > i && Math.hypot(a.xyz![0] - b.xyz![0], a.xyz![1] - b.xyz![1], a.xyz![2] - b.xyz![2]) >= far));
    if (k >= 2 && Math.abs(k * weight(plain[0]) - 1) < 0.02 && plain.length === k && !apart) {
      overlaps = true;
      notes?.push(`Read as one ${plain[0].el} atom over ${k} places, each ${Math.round(100 / k)}% there, with no H found: a molecule of ${k} ${plain[0].el} atoms only partly there would look the same.`);
    }
  }
  // (the atoms outside a part say how much of the molecule is there, however many disorder regions it has, each
  // adding up to that; with none, its one region's parts added up)
  let top = !special && !overlaps && looks.size <= 1 ? Math.min(1, plain.length ? present(plain[0]) : region) : 1;
  // (with no positions to tell by, a molecule whose every count comes out exactly 1/share times over, all its
  // atoms equally there, is taken for that many overlapping orientations of the molecule, not one part of it)
  if (!placed && top > 0 && top < 1 && !partTop.size && plain.length) {
    const c = new Map<string, number>();
    for (const a of plain) c.set(a.el, (c.get(a.el) ?? 0) + 1);
    const copies = Math.round(1 / top);
    if (copies >= 2 && Math.abs(copies * top - 1) < 0.02 && [...c.values()].every((k) => k % copies === 0)) top = 1;
  }
  const hd = { H: 0, D: 0 };
  const about = special ? oneOrientation(atoms, weight, plain.length > 0) : () => 1;
  const share = (a: (typeof atoms)[number]) => { const w = weight(a) * about(a); return top > 0 && top < 1 ? w / top : w; };
  for (const a of atoms) {
    const w = share(a);
    // (deuterium keeps its own symbol, D, as in D₂O: IUPAC Red Book 2005, IR-3.3.2)
    n.set(a.el, (n.get(a.el) ?? 0) + w);
    if (a.el === 'H' || a.el === 'D') hd[a.el] += w;
  }
  // (rounded at the end, so 0.6 + 0.4 is one atom; an element whose sites add up to less than half an atom is left out)
  const sums = new Map(n);
  for (const [e, c] of n) { const k = Math.round(c + 1e-6); if (k > 0) n.set(e, k); else n.delete(e); }
  // (elements sharing a site, a 50% Cl / 50% Br one, are rounded together, so that site is one atom, not one of
  // each: an atom is taken from the element rounded up the least while those elements come to more atoms than
  // their shares add up to; on an even split the element the figure draws there is kept, the one with the largest
  // share, the first listed on a tie (siteMain), as the formula has whole atoms only. A ring flipped over two
  // orientations, S and C swapping places, already adds up and is left)
  const allSites = mixedSites(atoms, share);
  const allMixed = [...new Set(allSites.flat().map((a) => a.el))];
  const mains = new Map<string, number>();
  for (const site of allSites) { const e = siteMain(site, share).el; mains.set(e, (mains.get(e) ?? 0) + 1); }
  const first = (e: string) => atoms.findIndex((a) => a.el === e);
  const counted = new Map(allMixed.map((e) => [e, n.get(e) ?? 0]));
  let given = false;
  // (the elements that share sites with one another at a time: a Fe/Co/Ni site rounded to none is not made up for by a Cl/Br one rounded to two)
  const groups = sharedGroups(allSites), total = (els: readonly string[]) => els.reduce((t, e) => t + (sums.get(e) ?? 0), 0) + 1e-6;
  // (each group has the whole atoms of its shares; the atoms the parts left over add up to go to the groups with most left)
  const extra = Math.round(total(allMixed)) - groups.reduce((t, g) => t + Math.floor(total(g.mixed)), 0);
  const rest = groups.map((g, i) => ({ i, left: total(g.mixed) % 1 })).sort((p, q) => (Math.abs(q.left - p.left) > 1e-6 ? q.left - p.left : p.i - q.i)).slice(0, Math.max(0, extra)).map((x) => x.i);
  for (const [i, { mixed, sites }] of groups.entries()) {
    const allowed = Math.floor(total(mixed)) + (rest.includes(i) ? 1 : 0);
    // bounded: each pass takes one atom off a positive count, so at most as many passes as the atoms counted
    while (mixed.reduce((t, e) => t + (n.get(e) ?? 0), 0) > allowed) {
      const up = mixed.filter((e) => (n.get(e) ?? 0) > (sums.get(e) ?? 0) + 1e-6);
      const pool = up.length ? up : mixed.filter((e) => (n.get(e) ?? 0) > 0);
      const frac = (e: string) => (sums.get(e) ?? 0) - Math.floor(sums.get(e) ?? 0);
      const drop = pool.sort((p, q) => frac(p) - frac(q) || (mains.get(p) ?? 0) - (mains.get(q) ?? 0) || first(q) - first(p))[0];
      const k = (n.get(drop) ?? 0) - 1;
      if (k > 0) n.set(drop, k); else n.delete(drop);
    }
    // (and an atom given back while those elements come to fewer atoms than their shares add up to: a site shared
    // three ways, 40/30/30, rounds each share to none, yet holds one atom. One atom a site, a site with no share of
    // half an atom first (the one rounding left empty); at that site to the element furthest below its share, then
    // the one the figure draws there (siteMain), then the first listed; shortfalls within 1e-6 count as equal, as
    // 0.1 + 0.2 and 0.3 do)
    const filled = new Set<number>();
    const emptySite = (i: number) => sites[i].every((a) => share(a) < 0.5 - 1e-6);
    // bounded: each pass adds one atom, at most `allowed` passes
    for (let pass = 0; pass < allowed && mixed.reduce((t, e) => t + (n.get(e) ?? 0), 0) < allowed; pass++) {
      const short = (e: string) => (sums.get(e) ?? 0) - (n.get(e) ?? 0);
      const open = sites.map((_, i) => i).filter((i) => !filled.has(i));
      const picks = (open.length ? open : sites.map((_, i) => i)).flatMap((i) => [...new Set(sites[i].map((a) => a.el))].map((e) => ({ i, e })));
      const best = picks.sort((p, q) => Number(emptySite(q.i)) - Number(emptySite(p.i))
        || (Math.abs(short(q.e) - short(p.e)) > 1e-6 ? short(q.e) - short(p.e) : 0)
        || (mains.get(q.e) ?? 0) - (mains.get(p.e) ?? 0) || first(p.e) - first(q.e))[0];
      if (!best) break;
      filled.add(best.i);
      n.set(best.e, (n.get(best.e) ?? 0) + 1);
      given = true;
    }
  }
  // (and the formula says so, where an element of a shared site is left out of it)
  if (given || allMixed.some((e) => (n.get(e) ?? 0) < (counted.get(e) ?? 0))) {
    // (the elements listed site by site, as crystalPartialNote does: a Cl/Br site and an F/I site are two pairs, not four elements at each)
    const list = (xs: string[]) => (xs.length > 2 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : xs.join(' and '));
    const kinds = [...new Set(allSites.map((site) => list([...new Set(site.map((a) => a.el))])))];
    // ("Cl and Br" for one kind of site; "Cl and Br, and by F and I," for two; "Cl and Br, by F and I, and by S and C," for more)
    const els = kinds.length > 1 ? `${kinds.slice(0, -1).join(', by ')}, and by ${kinds[kinds.length - 1]},` : kinds[0];
    // (as the rounding above gives the atoms: by each element's shares added up over the shared sites, two sites
    // half Cl and half Br being one Cl and one Br; on an even split, to the element the figure draws there)
    notes?.push(allSites.length > 1
      ? `Sites shared by ${els} count as ${Math.round(total(allMixed)) === allSites.length ? 'one atom each' : `${Math.round(total(allMixed))} atom${Math.round(total(allMixed)) === 1 ? '' : 's'} in all`} in the formula: the atoms go to the elements by their shares added up over those sites, and on an even split to the element drawn there (the first listed).`
      : `A site shared by ${els} counts as one atom in the formula: the element with the largest share there, or on an even split the first listed.`);
  }
  // (a hydrogen site shared by H and D, half each, is one atom, not one of each: the D is counted
  // only where most of an atom's share is D, and the hydrogens added up stay as many as before)
  if (n.has('D')) {
    const h = hd.H, dd = hd.D;
    const all = Math.round(h + dd + 1e-6);
    const d = Math.min(all, Math.ceil(dd - 0.5 - 1e-6));
    if (d > 0 && deuterium) n.set('D', d); else n.delete('D');
    if (all - (deuterium ? d : 0) > 0) n.set('H', all - (deuterium ? d : 0)); else n.delete('H');
  }
  // (with carbon: C, then H, then D next to it, as in CDCl₃, then the rest by symbol)
  const rank = (e: string) => (n.has('C') ? ['C', 'H', 'D'].indexOf(e) + 1 || 4 : 0);
  const order = [...n.keys()].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  return order.map((e) => e + (n.get(e)! > 1 ? n.get(e) : '')).join('');
}
