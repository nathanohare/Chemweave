// Insert ▸ Energy Diagram… (and Edit Energy Diagram…): a table with a row for each species
// along the reaction coordinate and a pair of columns (name, energy) for each pathway, then how
// the diagram looks. Names are rich text, as in the MO Diagram window: digits of formulas drop as
// typed, and the bar (or Ctrl+B, Ctrl+I, Ctrl+U, Ctrl+= and Ctrl+Shift+=) makes words bold, italic,
// underlined, sub- or superscript (a compound's bold number, 3a); _ and ^ still work when pasted.

import { dialogChanged, markDialogChanged } from './outside-click';
import { FONT_GROUPS } from '../fonts';
import { bracketText, labelFromParts, labelParts, largestBarrier, ENERGY_DEFAULTS, ENERGY_PRESETS, PATH_COLOURS, type EnergyBracket, type EnergyDash, type EnergyData, type EnergyLook, type EnergyPath, type EnergyPoint, type LabelPart, type GeomLook, type GeomView } from '../design/energy';
import { askGeomView } from './geom-view-dialog';
import { HARTREE, isExcitedEnergy, pickEnergy, readQmOutput, speciesName, type QmAtom, type QmResult } from '../chem/qm-output';
import { qmBonds, skeletonMolfile } from '../chem/qm-bonds';
import type { Contents } from '../model';
import { popupMenu } from './popup-menu';
import { RichField } from './rich-field';
import { ask } from './ask';

/** How the last diagram looked, so a new one starts the same way. */
let lastLook: Pick<EnergyData, 'style' | 'values' | 'digits' | 'axis' | 'barrier' | 'overall' | 'quantity' | 'unit'> = { ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol' };

/** A cell of the table: what is typed, and what came from a Gaussian or ORCA file. */
interface Cell { label: string; rich?: LabelPart[]; g: string; eh?: number; geom?: QmAtom[]; ehs?: EnergyPoint['ehs']; flat?: EnergyPoint['flat']; drawn?: Contents; view?: GeomView }

/** Drawing a species' structure from the window: in the drawing area, from the clipboard, from a name or SMILES, and a small picture of one. */
export interface EnergyStructureHooks {
  /** Draw or edit it in the drawing area (the window waits); null when cancelled. */
  edit(contents: Contents | null, title: string): Promise<Contents | null>;
  /** The structure on the clipboard, or a reason there is none. */
  paste(): Promise<Contents | { error: string }>;
  /** A structure from a name, SMILES or CAS number, or a reason it could not be read. */
  fromText(text: string): Promise<Contents | { error: string }>;
  /** Paint a small picture of it. */
  thumb(contents: Contents, canvas: HTMLCanvasElement): void;
}

/** Which of a file's energies an axis quantity uses: free energy for ΔG, enthalpy for ΔH, else the electronic energy. */
export function energyKind(quantity: string): 'G' | 'H' | 'E' {
  return /^ΔG/.test(quantity) ? 'G' : /^ΔH/.test(quantity) ? 'H' : 'E';
}

/**
 * A number as typed in the window, or null: a minus written − or – counts, a decimal comma
 * ("1,5" is 1.5), and thousands written with commas or spaces beside a decimal point ("1,234.5",
 * "1 234.5"; and "1.234,5" or "1 234,5" with a decimal comma).
 */
export function energyNumber(t: string): number | null {
  let s = t.trim().replace(/[−–]/g, '-').replace(/(\d)[ \u00a0\u202f](?=\d{3}(?!\d))/g, '$1');
  const comma = s.lastIndexOf(','), point = s.lastIndexOf('.');
  if (comma >= 0 && point >= 0) s = point > comma ? s.replace(/,/g, '') : s.replace(/\./g, '').replace(',', '.');
  else if ((s.match(/,/g) ?? []).length > 1) s = s.replace(/,/g, '');
  else s = s.replace(',', '.');
  const v = parseFloat(s);
  return s && isFinite(v) ? v : null;
}

/** The File geometries choice as the diagram's settings: none, 3-D in a look, or 2-D. */
function structuresOf(v: string): Pick<EnergyData, 'structures' | 'look3d'> {
  if (v === '2d') return { structures: '2d' };
  if (!v.startsWith('3d')) return { structures: false };
  const look = v.slice(3) as GeomLook;
  return look ? { structures: '3d', look3d: look } : { structures: '3d' };
}

const dashOf = (v: string): { dash?: EnergyDash } => (v === 'solid' || v === 'dashed' || v === 'dotted' ? { dash: v } : {});

/** The 2-D layout of a geometry's drawn atoms, by the chemistry engine (null: it could not). */
export type LayoutFn = (molblock: string) => Promise<[number, number][] | null>;

/** A geometry's 2-D layout, one entry per atom (null where an atom is left out of the drawing). */
export async function flatFor(geom: QmAtom[], label: string, layout: LayoutFn): Promise<([number, number] | null)[] | null> {
  const bonds = qmBonds(geom, /‡/.test(label));
  const { molblock, index } = skeletonMolfile(geom, bonds);
  const xy = await layout(molblock).catch(() => null);
  if (!xy || xy.length !== index.length) return null;
  const out: ([number, number] | null)[] = geom.map(() => null);
  index.forEach((k, n) => { out[k] = [Math.round(xy[n][0] * 1000) / 1000, Math.round(xy[n][1] * 1000) / 1000]; });
  return out;
}

/** How the window works, behind the "i" by its title. */
const HELP = 'Each row is a species along the reaction coordinate; each pathway has its own name, energy and structure columns. Leave an energy empty where a pathway has no species. Mark transition states with ‡ (TS1‡). Click a Structure cell to draw, paste, or type a name or SMILES. Position sets spacing along the axis (empty = even). Drag a row\'s handle to reorder.';

/** Ask for a diagram: a new one (from a preset), or `editing` with its numbers to change. */
export function askEnergy(editing: EnergyData | null, size: { w: number; h: number }, preview?: (d: EnergyData, canvas: HTMLCanvasElement) => void, layout?: LayoutFn, structure?: EnergyStructureHooks): Promise<EnergyData | null> {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'ask energy-dialog';
    d.setAttribute('aria-label', 'Energy diagram');
    const form = document.createElement('form');
    form.method = 'dialog';
    form.innerHTML = `<h2>${editing ? 'Edit Energy Diagram' : 'Energy Diagram'} <span class="energy-info" tabindex="0" role="img" aria-label="${HELP}" title="${HELP}"><svg viewBox="0 0 14 14" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true"><circle cx="7" cy="7" r="5.9"/><path d="M7 6.2v3.9" stroke-width="1.5" stroke-linecap="round"/><circle cx="7" cy="4.1" r=".85" fill="currentColor" stroke="none"/></svg></span></h2>
      <label class="ask-row"${editing ? ' hidden' : ''}><span>Start from <span class="energy-info energy-blurb" tabindex="0" role="img"><svg viewBox="0 0 14 14" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true"><circle cx="7" cy="7" r="5.9"/><path d="M7 6.2v3.9" stroke-width="1.5" stroke-linecap="round"/><circle cx="7" cy="4.1" r=".85" fill="currentColor" stroke="none"/></svg></span></span><select name="preset"></select></label>
      <canvas class="energy-preview" aria-label="Preview of the diagram" role="img"></canvas>
      <div class="mo-bar energy-bar" role="toolbar" aria-label="Name formatting">
        <button type="button" class="mo-fmt" data-look="bold" title="Bold (Ctrl+B)" aria-label="Bold"><b>B</b></button><button type="button" class="mo-fmt" data-look="italic" title="Italic (Ctrl+I)" aria-label="Italic"><i>I</i></button><button type="button" class="mo-fmt" data-look="underline" title="Underline (Ctrl+U)" aria-label="Underline"><u>U</u></button><span class="mo-bar-gap"></span><button type="button" class="mo-fmt" data-fmt="sub" title="Subscript (Ctrl+=)" aria-label="Subscript">X<sub>2</sub></button><button type="button" class="mo-fmt" data-fmt="sup" title="Superscript (Ctrl+Shift+=)" aria-label="Superscript">X<sup>2</sup></button>
      </div>
      <div class="energy-table-wrap"><table class="energy-table"><thead></thead><tbody></tbody></table></div>
      <p class="energy-rows"><button type="button" data-act="row" title="Another species along the reaction coordinate">+ Species</button>
        <button type="button" data-act="path" title="Another pathway drawn on the same diagram, in its own color">+ Pathway</button>
        <button type="button" data-act="ddagger" title="Put a double dagger (‡) at the end of the species name you were last in, for a transition state">‡</button>
        <button type="button" data-act="import" title="Read energies, transition states, the level of theory and geometries from Gaussian or ORCA output files, into the pathway you were last in">Import Gaussian/ORCA…</button>
        <input type="file" name="qm" multiple accept=".log,.out,.txt" hidden /></p>
      <p class="muted small energy-import-note" hidden></p>
      <p class="muted small energy-unit-note" hidden></p>
      <div class="energy-brackets"><span class="energy-brackets-title">Brackets</span><ul class="energy-bracket-list"></ul>
        <button type="button" data-act="bracket" title="A double arrow between any two species, labeled with the change (ΔG‡ up to a transition state, else ΔG)">+ Bracket</button></div>
      <label class="ask-row"><span>Axis</span><span class="energy-pair"><select name="quantity" title="With energies read from files: ΔG uses the free energies, ΔH the enthalpies, E and ΔE the electronic energies"><option>ΔG</option><option>ΔG°</option><option>ΔH</option><option>E</option><option>ΔE</option></select>
        <select name="unit"><option>kcal/mol</option><option>kJ/mol</option><option>eV</option></select></span></label>
      <label class="ask-row"><span>Joined by</span><select name="style"><option value="levels">Levels and dashed lines</option><option value="curve">A smooth curve</option></select></label>
      <label class="ask-row"><span>Decimal places</span><span class="energy-pair"><input name="digits" type="number" min="0" max="3" /></span></label>
      <label class="ask-row"><span>Size</span><span class="energy-pair"><input name="w" type="number" min="60" step="any" aria-label="Width" /> × <input name="h" type="number" min="40" step="any" aria-label="Height" /> pt</span></label>
      <details class="energy-format"><summary>Format: text, lines, axes and background</summary>
        <div class="energy-format-grid">
          <label><span>Font</span><select name="f-font"></select></label>
          <label title="Species names, and the key"><span>Names</span><span><input name="f-labelSize" type="number" min="0" step="0.5" placeholder="auto" /> pt</span></label>
          <label title="Energies, brackets and overall changes"><span>Energies</span><span><input name="f-valueSize" type="number" min="0" step="0.5" placeholder="auto" /> pt</span></label>
          <label><span>Axis titles</span><span><input name="f-axisSize" type="number" min="0" step="0.5" placeholder="auto" /> pt</span></label>
          <label title="The bold line for each species"><span>Levels</span><span><input name="f-levelWidth" type="number" min="0" step="0.1" placeholder="auto" /> pt</span></label>
          <label title="The lines or curves joining the levels"><span>Joining lines</span><span><input name="f-joinWidth" type="number" min="0" step="0.1" placeholder="auto" /> pt</span></label>
          <label><span>Axes</span><span><input name="f-axisWidth" type="number" min="0" step="0.1" placeholder="auto" /> pt <input name="f-axisColor" type="color" value="#000000" aria-label="Axis color" /></span></label>
          <label class="wide"><span>Side title</span><input name="f-yTitle" placeholder="as the axis says (ΔG, kcal/mol)" /></label>
          <label class="wide"><span>Bottom title</span><input name="f-xTitle" placeholder="Reaction coordinate" /></label>
          <label><span>Background</span><span><input name="f-back" type="checkbox" aria-label="Fill the background" /> <input name="f-background" type="color" value="#f2f2f2" aria-label="Background color" /></span></label>
          <label><span>Border</span><span><input name="f-bord" type="checkbox" aria-label="Show border" /> <input name="f-border" type="color" value="#000000" aria-label="Border color" /> <input name="f-borderWidth" type="number" min="0" step="0.1" placeholder="auto" aria-label="Border width" /> pt</span></label>
        </div>
        <p class="ask-buttons"><button type="button" data-act="format-reset" title="Clear all of these: text and lines follow the drawing style again">Use Drawing Style</button></p>
      </details>
      <label class="ask-row ask-check"><input name="values" type="checkbox" /><span>Show the energies</span></label>
      <label class="ask-row ask-check"><input name="axis" type="checkbox" /><span>Axis with its title, and "Reaction coordinate" along the bottom</span></label>
      <label class="ask-row ask-check"><input name="barrier" type="checkbox" /><span>Mark the largest barrier on each pathway (ΔG‡)</span></label>
      <label class="ask-row ask-check"><input name="overall" type="checkbox" /><span>Mark the overall change on each pathway (ΔG), first species to last</span></label>
      <label class="ask-row"><span>File geometries</span><select name="structures" title="The geometries read from Gaussian or ORCA files, beside their levels (structures drawn in the Structure column always show)"><option value="">None</option><option value="3d">3-D, ball-and-stick</option><option value="3d-stick">3-D, sticks</option><option value="3d-fill">3-D, space-filling</option><option value="3d-wire">3-D, lines</option><option value="2d">2-D structures</option></select></label>
      <label class="ask-row"><span>Place structures</span><select name="place"><option value="above">Above each level</option><option value="auto">Above peaks, below valleys</option><option value="below">Below each level</option></select></label>
      <label class="ask-row ask-check"><input name="distances" type="checkbox" /><span>Bond distances on transition states (the bonds being made and broken, Å)</span></label>
      <label class="ask-row"><span>Level of theory</span><input name="theory" placeholder="e.g. B3LYP-D3(BJ)/def2-TZVP, SMD(THF)" /></label>
      <p class="ask-buttons"><button type="button" data-act="cancel">Cancel</button> <button type="submit" class="primary">${editing ? 'Redraw' : 'Insert'}</button></p>`;
    const $ = <T extends Element>(q: string) => form.querySelector<T>(q)!;
    const table = $<HTMLTableElement>('.energy-table');
    let paths: { name: string; nameRich?: LabelPart[]; color: string; dash?: EnergyDash }[] = [];
    // ---- names: rich text fields (species and pathways); the bar works on the one being typed in
    const fields = new WeakMap<Element, RichField>();
    let active: RichField | null = null;
    const bar = $<HTMLElement>('.energy-bar');
    const typing = () => (active && document.activeElement === active.el ? active : null);
    const showState = () => {
      const r = typing();
      for (const b of bar.querySelectorAll<HTMLButtonElement>('button')) b.disabled = !r;
      for (const b of bar.querySelectorAll<HTMLButtonElement>('[data-look]')) b.setAttribute('aria-pressed', String(!!r?.hasLook(b.dataset.look as 'bold')));
      for (const b of bar.querySelectorAll<HTMLButtonElement>('[data-fmt]')) b.setAttribute('aria-pressed', String(!!r?.state(b.dataset.fmt as 'sub')));
    };
    // (a field's change redraws the preview, as typing in the form does)
    const changed = () => form.dispatchEvent(new Event('input'));
    /** A species' name changed: a 2-D layout made for it with or without ‡ is made again (set below). */
    let relayoutSoon = (): void => {};
    /** A name's field: its words as drawn (bold, italic, positions), with formulas' digits dropping as typed. */
    const nameField = (text: string, rich: LabelPart[] | undefined, label: string, placeholder = '') => {
      const f: RichField = new RichField(labelParts(text, rich), { label, placeholder, looks: true, chem: () => true, done: () => { changed(); relayoutSoon(); }, onState: (x) => { if (x === active) showState(); changed(); relayoutSoon(); },
        // Enter in a name presses Insert (Redraw), as it does in the window's other boxes
        keys: (e) => { if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return false; changed(); form.requestSubmit(); return true; } });
      f.el.classList.add('mo-rich', 'energy-rich');
      f.el.addEventListener('focus', () => { active = f; showState(); });
      f.el.addEventListener('blur', () => setTimeout(showState));
      fields.set(f.el, f);
      return f;
    };
    /** What a name's field holds: its text as the drawing reads it, and its looks (ends trimmed). */
    const nameOf = (el: Element | null, was: { label: string; rich?: LabelPart[] }): { label: string; rich?: LabelPart[] } => {
      const f = el ? fields.get(el) : undefined;
      if (!f) return was;
      const parts = f.parts().map((p) => ({ ...p }));
      if (parts.length) { parts[0].text = parts[0].text.replace(/^\s+/, ''); parts[parts.length - 1].text = parts[parts.length - 1].text.replace(/\s+$/, ''); }
      return labelFromParts(parts.filter((p) => p.text));
    };
    // pressing a button keeps the caret where it is
    bar.addEventListener('mousedown', (e) => { if ((e.target as HTMLElement).closest('button')) e.preventDefault(); });
    for (const b of bar.querySelectorAll<HTMLButtonElement>('[data-look]')) b.addEventListener('click', () => { typing()?.toggleLook(b.dataset.look as 'bold' | 'italic' | 'underline'); showState(); changed(); });
    for (const b of bar.querySelectorAll<HTMLButtonElement>('[data-fmt]')) b.addEventListener('click', () => { typing()?.toggle(b.dataset.fmt as 'sub' | 'sup'); showState(); changed(); });
    // a minus sign typed as − or – counts too, and a decimal comma
    const num = energyNumber;
    let brackets: EnergyBracket[] = editing?.brackets ? editing.brackets.map((b) => ({ ...b })) : [];
    let rows: Cell[][] = [];
    /** Each row's place along the reaction coordinate, as typed ('' to space it evenly). */
    let xs: string[] = (editing?.xs ?? []).map((v) => (typeof v === 'number' ? String(v) : ''));

    /** Read what is typed back into paths and rows (before the table is redrawn). */
    const read = () => {
      paths = paths.map((p, j) => {
        const n = nameOf(table.querySelector(`thead [data-p="${j}"]`), { label: p.name, rich: p.nameRich });
        return {
        name: n.label, ...(n.rich ? { nameRich: n.rich } : {}),
        color: table.querySelector<HTMLInputElement>(`thead input[data-c="${j}"]`)?.value ?? p.color,
        ...dashOf(table.querySelector<HTMLSelectElement>(`thead select[data-d="${j}"]`)?.value ?? p.dash ?? ''),
        };
      });
      xs = [...table.tBodies[0].rows].map((tr) => tr.querySelector<HTMLInputElement>('input[data-x]')?.value ?? '');
      rows = [...table.tBodies[0].rows].map((tr, i) => paths.map((_, j) => {
        const gi = tr.querySelector<HTMLInputElement>(`input[data-g="${j}"]`);
        const was = rows[i]?.[j];
        const n = nameOf(tr.querySelector(`[data-l="${j}"]`), { label: was?.label ?? '', rich: was?.rich });
        const cell: Cell = { label: n.label, ...(n.rich ? { rich: n.rich } : {}), g: gi?.value ?? '' };
        if (was?.geom) cell.geom = was.geom;
        if (was?.ehs) cell.ehs = was.ehs;
        if (was?.flat) cell.flat = was.flat;
        if (was?.drawn) cell.drawn = was.drawn;
        if (was?.view) cell.view = was.view;
        // an energy typed over is the one wanted, not the file's
        if (was?.eh !== undefined && gi && gi.value === gi.dataset.v) cell.eh = was.eh;
        return cell;
      }));
    };
    /** A species' Structure cell: a picture of its structure (or + Draw), with a menu to draw, paste, name, use the file's or remove it. */
    const structureCell = (i: number, j: number): HTMLButtonElement => {
      const c = rows[i]?.[j];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'energy-structure';
      b.dataset.s = String(j);
      const who = c?.label || `species ${i + 1}`;
      if (c?.drawn?.atoms.length) {
        const pic = document.createElement('canvas');
        pic.width = 72; pic.height = 36;
        b.append(pic);
        requestAnimationFrame(() => structure!.thumb(c.drawn!, pic));
        b.title = `The structure drawn for ${who}: click to edit, paste over or remove it`;
        b.setAttribute('aria-label', `Structure for ${who}`);
      } else if (c?.geom?.length) {
        b.textContent = 'from file';
        b.classList.add('es-file');
        b.title = `${who} has the geometry read from its file: click to draw a structure in its place`;
      } else {
        b.textContent = '+ Draw';
        b.classList.add('es-empty');
        b.title = `Draw a structure for ${who}, shown by its level`;
      }
      const set = (drawn: Contents | null) => {
        read();
        const cell = rows[i]?.[j];
        if (!cell) return;
        if (drawn && drawn.atoms.length) cell.drawn = drawn; else delete cell.drawn;
        draw();
        redraw();
      };
      const note = (text: string) => { const n = $<HTMLParagraphElement>('.energy-import-note'); n.hidden = false; n.textContent = text; };
      const editIt = async () => {
        read();
        const was = dialogChanged(d);
        d.close();
        const got = await structure!.edit(rows[i]?.[j]?.drawn ?? null, `Structure for ${who} (Energy Diagram)`);
        d.showModal();
        // (closed for a moment to draw the structure: what was changed before still counts)
        if (was || got) markDialogChanged(d);
        if (got) set(got);
      };
      // how the file's geometry is drawn: its look, the angle, parts hidden or faded; or none
      const viewIt = async () => {
        read();
        const cell = rows[i]?.[j];
        if (!cell?.geom?.length) return;
        const sv = $<HTMLSelectElement>('select[name=structures]').value;
        // the look the diagram gives it now, so the one marked in the window is the one shown
        const look = (sv === '2d' ? '2d' : sv.startsWith('3d-') ? sv.slice(3) : 'ball') as GeomLook | '2d';
        const was = dialogChanged(d);
        d.close();
        const got = await askGeomView(who, cell.geom, qmBonds(cell.geom, /‡/.test(cell.label)), cell.view ?? {}, look);
        d.showModal();
        if (was || got) markDialogChanged(d);
        if (!got) return;
        if (got === 'remove') { delete cell.geom; delete cell.flat; delete cell.view; }
        else {
          cell.view = got.view;
          // the look and hydrogens for every species (each keeps its own angle and parts)
          if (got.all) for (const c of rows.flat()) if (c !== cell && c.geom?.length) {
            const own: GeomView = { ...c.view };
            for (const key of ['style', 'hydrogens', 'fade'] as const) { if (got.view[key] !== undefined) (own as Record<string, unknown>)[key] = got.view[key]; else delete own[key]; }
            c.view = own;
          }
          // the diagram shows file geometries once a species has a look of its own
          const st = $<HTMLSelectElement>('select[name=structures]');
          if (!st.value) st.value = got.view.style === '2d' ? '2d' : '3d';
        }
        draw();
        await ensureFlat();
        redraw();
      };
      b.addEventListener('click', () => {
        const has = !!rows[i]?.[j]?.drawn;
        if (!has && !rows[i]?.[j]?.geom) { void editIt(); return; }
        const r = b.getBoundingClientRect();
        popupMenu(r.left, r.bottom + 2, [
          [has ? 'Edit Structure…' : 'Draw Structure…', () => void editIt()],
          ['Paste Structure', async () => { const got = await structure!.paste(); if ('error' in got) note(got.error); else set(got); }],
          ['From Name or SMILES…', async () => {
            // (a window of the program's own: the system's prompt() isn't there in the desktop app)
            const typed = await ask('From Name or SMILES', [{ name: 'text', label: `Name, SMILES or CAS number for ${who}`, value: '' }], { ok: 'Draw', note: `A name, SMILES or CAS number for ${who}.` });
            const text = typed?.text.trim();
            if (!text) return;
            const got = await structure!.fromText(text);
            if ('error' in got) note(got.error); else set(got);
          }],
          ...(rows[i]?.[j]?.geom ? [['Use the File\'s Geometry', () => set(null), has] as [string, () => void, boolean]] : []),
          ...(rows[i]?.[j]?.geom?.length ? [['Geometry View…', () => void viewIt(), !has] as [string, () => void, boolean]] : []),
          null,
          // each takes away only what its name says: a species with both a drawn structure and a file's geometry keeps the other (as Geometry View's Remove Geometry does)
          ...(rows[i]?.[j]?.geom ? [['Remove Geometry', () => { read(); const cell = rows[i]?.[j]; if (cell) { delete cell.geom; delete cell.flat; delete cell.view; } draw(); redraw(); }, true] as [string, () => void, boolean]] : []),
          ...(has ? [['Remove Structure', () => { read(); const cell = rows[i]?.[j]; if (cell) delete cell.drawn; draw(); redraw(); }, true] as [string, () => void, boolean]] : []),
        ]);
      });
      b.addEventListener('contextmenu', (e) => { e.preventDefault(); b.click(); });
      return b;
    };
    const draw = () => {
      const head = table.tHead!;
      head.innerHTML = '';
      const tr1 = head.insertRow(), tr2 = head.insertRow();
      tr1.append(document.createElement('th'), document.createElement('th'));
      tr2.append(document.createElement('th'), Object.assign(document.createElement('th'), { textContent: 'Position', title: 'Where each species sits along the reaction coordinate: numbers in any units (only their spacing counts); empty to space it evenly' }));
      paths.forEach((p, j) => {
        const th = document.createElement('th');
        th.colSpan = structure ? 3 : 2;
        const name = nameField(p.name, p.nameRich, `Pathway ${j + 1} name`, paths.length > 1 ? `pathway ${j + 1}` : 'pathway (optional)').el;
        name.dataset.p = String(j);
        const col = Object.assign(document.createElement('input'), { type: 'color', value: p.color });
        col.dataset.c = String(j);
        col.setAttribute('aria-label', `Pathway ${j + 1} color`);
        const dash = document.createElement('select');
        dash.dataset.d = String(j);
        dash.setAttribute('aria-label', `Pathway ${j + 1} line style`);
        dash.title = 'How its species are joined';
        for (const [v, t] of [['', 'Default lines'], ['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted']]) dash.append(new Option(t, v));
        dash.value = p.dash ?? '';
        th.append(name, col, dash);
        if (paths.length > 1) {
          const del = Object.assign(document.createElement('button'), { type: 'button', textContent: '×', title: 'Remove this pathway' });
          del.addEventListener('click', () => {
            read(); paths.splice(j, 1); for (const r of rows) r.splice(j, 1);
            // (the pathway last worked in keeps pointing at the same pathway)
            lastJ = lastJ === j ? 0 : lastJ > j ? lastJ - 1 : lastJ;
            if (lastName) lastName = lastName.j === j ? null : { ...lastName, j: lastName.j > j ? lastName.j - 1 : lastName.j };
            brackets = brackets.filter((b) => b.path !== j).map((b) => (b.path > j ? { ...b, path: b.path - 1 } : b));
            draw();
          });
          th.append(del);
        }
        tr1.append(th);
        for (const t of structure ? ['Species', 'Energy', 'Structure'] : ['Species', 'Energy']) tr2.append(Object.assign(document.createElement('th'), { textContent: t }));
      });
      const body = table.tBodies[0];
      body.innerHTML = '';
      rows.forEach((r, i) => {
        const tr = body.insertRow();
        // dragged by its handle to another place along the reaction coordinate
        const grip = Object.assign(document.createElement('span'), { textContent: '⋮⋮', title: 'Drag to move this species along the reaction coordinate', className: 'energy-grip' });
        tr.insertCell().append(grip);
        const xi = Object.assign(document.createElement('input'), { value: xs[i] ?? '', inputMode: 'decimal', placeholder: 'auto', className: 'energy-num energy-x' });
        xi.dataset.x = String(i);
        xi.setAttribute('aria-label', `Position of species ${i + 1} along the reaction coordinate`);
        tr.insertCell().append(xi);
        grip.draggable = true;
        grip.addEventListener('dragstart', (e) => { dragFrom = i; e.dataTransfer?.setData('text/plain', String(i)); });
        tr.addEventListener('dragover', (e) => { if (dragFrom !== null) e.preventDefault(); });
        tr.addEventListener('drop', (e) => {
          e.preventDefault();
          if (dragFrom === null || dragFrom === i) return;
          read();
          const [moved] = rows.splice(dragFrom, 1);
          rows.splice(i, 0, moved);
          // (its Position goes with it, as a row deleted takes its Position away)
          while (xs.length < rows.length) xs.push('');
          const [mx] = xs.splice(dragFrom, 1);
          xs.splice(i, 0, mx);
          // brackets follow their species
          const was = Array.from({ length: rows.length }, (_, k) => k);
          const [w] = was.splice(dragFrom, 1);
          was.splice(i, 0, w);
          brackets = brackets.map((b) => ({ ...b, from: was.indexOf(b.from), to: was.indexOf(b.to) }));
          if (lastName) lastName = { ...lastName, i: was.indexOf(lastName.i) };
          dragFrom = null;
          draw();
          redraw();
        });
        paths.forEach((_, j) => {
          const l = nameField(r[j]?.label ?? '', r[j]?.rich, `Species ${i + 1}, pathway ${j + 1}`).el;
          l.dataset.l = String(j);
          const g = Object.assign(document.createElement('input'), { value: r[j]?.g ?? '', inputMode: 'decimal' });
          g.dataset.g = String(j);
          g.dataset.v = g.value;
          g.className = 'energy-num';
          if (r[j]?.eh !== undefined) g.title = `${r[j].eh!.toFixed(6)} hartree, from the file`;
          g.setAttribute('aria-label', `Energy ${i + 1}, pathway ${j + 1}`);
          tr.insertCell().append(l);
          tr.insertCell().append(g);
          if (structure) tr.insertCell().append(structureCell(i, j));
        });
        const del = Object.assign(document.createElement('button'), { type: 'button', textContent: '×', title: rows.length <= 2 ? 'A diagram needs at least two species' : 'Remove this species' });
        del.disabled = rows.length <= 2;
        del.addEventListener('click', () => {
          read();
          if (rows.length <= 2) return;
          rows.splice(i, 1);
          xs.splice(i, 1);
          if (lastName) lastName = lastName.i === i ? null : { ...lastName, i: lastName.i > i ? lastName.i - 1 : lastName.i };
          brackets = brackets.filter((b) => b.from !== i && b.to !== i).map((b) => ({ ...b, from: b.from > i ? b.from - 1 : b.from, to: b.to > i ? b.to - 1 : b.to }));
          draw();
        });
        tr.insertCell().append(del);
      });
      drawBrackets();
    };
    /** The brackets' rows: pathway, from, to, what it will say. */
    const bracketList = $<HTMLUListElement>('.energy-bracket-list');
    const drawBrackets = () => {
      bracketList.innerHTML = '';
      const name = (k: number, j: number) => rows[k]?.[j]?.label || rows[k]?.find((c) => c.label)?.label || `species ${k + 1}`;
      brackets.forEach((b, n) => {
        const li = document.createElement('li');
        const pick = (what: string, value: number, count: number, text: (k: number) => string, set: (v: number) => void) => {
          const sel = document.createElement('select');
          sel.setAttribute('aria-label', `Bracket ${n + 1} ${what}`);
          for (let k = 0; k < count; k++) sel.append(new Option(text(k), String(k)));
          sel.value = String(value);
          sel.addEventListener('change', () => { read(); set(Number(sel.value)); drawBrackets(); });
          return sel;
        };
        if (paths.length > 1) li.append(pick('pathway', b.path, paths.length, (j) => paths[j].name || `pathway ${j + 1}`, (v) => { b.path = v; }));
        li.append(pick('from', b.from, rows.length, (k) => name(k, b.path), (v) => { b.from = v; }), ' to ', pick('to', b.to, rows.length, (k) => name(k, b.path), (v) => { b.to = v; }));
        const out = document.createElement('output');
        out.className = 'muted';
        const g = (k: number) => num(rows[k]?.[b.path]?.g ?? '');
        const a = g(b.from), z = g(b.to);
        out.textContent = a === null || z === null || b.from === b.to ? 'Select two species with energies'
          : bracketText({ quantity: $<HTMLSelectElement>('select[name=quantity]').value }, { label: name(b.from, b.path), g: a }, { label: name(b.to, b.path), g: z }, (v) => (v < 0 ? '−' : '') + Math.abs(v).toFixed(Math.max(0, Math.min(3, Math.round(Number($<HTMLInputElement>('input[name=digits]').value)) || 0)))).replace('^‡', '‡');
        const del = Object.assign(document.createElement('button'), { type: 'button', textContent: '×', title: 'Remove this bracket' });
        del.setAttribute('aria-label', `Remove bracket ${n + 1}`);
        del.addEventListener('click', () => { brackets.splice(n, 1); drawBrackets(); redraw(); });
        li.append(' ', out, ' ', del);
        bracketList.append(li);
      });
    };
    let dragFrom: number | null = null;
    /** Whether each 2-D layout was made for a transition state (its name with ‡). */
    const flatTs = new WeakMap<object, boolean>();
    /** The species name last typed in (row and pathway), and the pathway last worked in. */
    let lastName: { i: number; j: number } | null = null;
    let lastJ = 0;
    /** The note under the table that energies typed by hand were not converted to the new unit (hidden when that isn't so). */
    const unitNote = (show: boolean) => {
      const n = form.querySelector<HTMLParagraphElement>('.energy-unit-note')!;
      n.hidden = !show;
      n.textContent = show ? `Manually entered energies are kept as entered and now treated as ${form.querySelector<HTMLSelectElement>('select[name=unit]')!.value}; only energies imported from files are converted. Edit any values that were in another unit.` : '';
    };
    const load = (ps: EnergyPath[]) => {
      // (a new table: nothing in it was worked in yet)
      lastName = null;
      lastJ = 0;
      unitNote(false);
      // (a diagram's saved layouts were made for its names as they were)
      for (const p of ps) for (const q of p.points) if (q?.flat) flatTs.set(q.flat, /‡/.test(q.label));
      paths = ps.map((p) => ({ name: p.name, ...(p.nameRich ? { nameRich: p.nameRich } : {}), color: p.color, ...(p.dash ? { dash: p.dash } : {}) }));
      const n = Math.max(...ps.map((p) => p.points.length));
      rows = Array.from({ length: n }, (_, i) => ps.map((p): Cell => {
        const q = p.points[i];
        return { label: q?.label ?? '', ...(q?.rich ? { rich: q.rich } : {}), g: q?.g === null || q === undefined ? '' : String(q.g), ...(q?.eh !== undefined ? { eh: q.eh } : {}), ...(q?.geom ? { geom: q.geom } : {}), ...(q?.ehs ? { ehs: q.ehs } : {}), ...(q?.flat ? { flat: q.flat } : {}), ...(q?.drawn ? { drawn: q.drawn } : {}), ...(q?.view ? { view: q.view } : {}) };
      }));
      draw();
    };

    const presetSel = $<HTMLSelectElement>('select[name=preset]');
    // Native <option> elements only render plain text (HTML <sub> tags from p.htmlName cannot render inside <select>)
    for (const p of ENERGY_PRESETS) presetSel.append(new Option(p.name, p.id));
    const fillPreset = () => {
      const p = ENERGY_PRESETS.find((x) => x.id === presetSel.value) ?? ENERGY_PRESETS[0];
      // what the starting point is, behind the "i" by its label (and on the list itself)
      const blurb = p.blurb + ' The numbers are only examples: type over them.';
      const i = $<HTMLElement>('.energy-blurb');
      i.title = blurb;
      i.setAttribute('aria-label', blurb);
      presetSel.title = blurb;
      xs = [];
      load(p.data.paths);
    };
    presetSel.addEventListener('change', fillPreset);
    const look = editing ?? { ...lastLook };
    if (editing) load(editing.paths); else fillPreset();
    $<HTMLSelectElement>('select[name=quantity]').value = look.quantity;
    $<HTMLSelectElement>('select[name=unit]').value = look.unit;
    $<HTMLSelectElement>('select[name=style]').value = look.style;
    $<HTMLInputElement>('input[name=digits]').value = String(look.digits);
    // (the brackets' rows, drawn with the table, say what they show with the axis and decimal places just set)
    drawBrackets();
    $<HTMLInputElement>('input[name=w]').value = String(Math.round(editing?.w ?? size.w));
    $<HTMLInputElement>('input[name=h]').value = String(Math.round(editing?.h ?? size.h));
    $<HTMLInputElement>('input[name=values]').checked = look.values;
    $<HTMLInputElement>('input[name=axis]').checked = look.axis;
    $<HTMLInputElement>('input[name=barrier]').checked = look.barrier;
    $<HTMLInputElement>('input[name=overall]').checked = !!look.overall;
    $<HTMLSelectElement>('select[name=structures]').value = editing?.structures === '2d' ? '2d' : editing?.structures ? (editing.look3d && editing.look3d !== 'ball' ? `3d-${editing.look3d}` : '3d') : '';
    $<HTMLInputElement>('input[name=distances]').checked = !!editing?.distances;
    $<HTMLSelectElement>('select[name=place]').value = editing?.place ?? 'above';
    $<HTMLInputElement>('input[name=theory]').value = editing?.theory ?? '';
    form.querySelector('[data-act=row]')!.addEventListener('click', () => { read(); rows.push(paths.map(() => ({ label: '', g: '' }))); xs.push(''); draw(); });
    // the Format part, filled from the diagram's look
    const fontSel = $<HTMLSelectElement>('select[name=f-font]');
    fontSel.append(new Option('Drawing style', ''));
    for (const g of FONT_GROUPS) {
      const og = document.createElement('optgroup');
      og.label = g.name;
      for (const f of g.fonts) if (f !== 'Symbol') og.append(new Option(f, f));
      fontSel.append(og);
    }
    const fillLook = (lk: EnergyLook) => {
      const f = (n: string) => $<HTMLInputElement>(`[name=f-${n}]`);
      if (lk.font && ![...fontSel.options].some((o) => o.value === lk.font)) fontSel.append(new Option(lk.font, lk.font));
      fontSel.value = lk.font ?? '';
      for (const k of ['labelSize', 'valueSize', 'axisSize', 'levelWidth', 'joinWidth', 'axisWidth', 'borderWidth'] as const) f(k).value = lk[k] !== undefined ? String(lk[k]) : '';
      f('axisColor').value = lk.axisColor ?? '#000000';
      f('yTitle').value = lk.yTitle ?? '';
      f('xTitle').value = lk.xTitle ?? '';
      f('back').checked = !!lk.background;
      f('background').value = lk.background ?? '#f2f2f2';
      f('bord').checked = !!lk.border;
      f('border').value = lk.border ?? '#000000';
    };
    fillLook(editing?.look ?? {});
    if (editing?.look) (form.querySelector('.energy-format') as HTMLDetailsElement).open = true;
    // picking a color turns its checkbox on
    for (const [c, box] of [['background', 'back'], ['border', 'bord']]) $<HTMLInputElement>(`[name=f-${c}]`).addEventListener('input', () => { $<HTMLInputElement>(`[name=f-${box}]`).checked = true; });
    form.querySelector('[data-act=format-reset]')!.addEventListener('click', () => { fillLook({}); });
    form.querySelector('[data-act=path]')!.addEventListener('click', () => {
      read();
      if (paths.length >= PATH_COLOURS.length) return;
      // a new pathway takes the next colour and a line style of its own
      const dashes: EnergyDash[] = ['dashed', 'dotted', 'solid'];
      paths.push({ name: '', color: PATH_COLOURS.find((c) => !paths.some((p) => p.color === c)) ?? '#000000', ...(paths.length ? { dash: dashes[(paths.length - 1) % dashes.length] } : {}) });
      for (const r of rows) r.push({ label: r[0]?.label ?? '', g: '' });
      // (the new pathway is the one worked in: an import or a bracket goes to it)
      lastJ = paths.length - 1;
      draw();
    });

    form.querySelector('[data-act=bracket]')!.addEventListener('click', () => {
      read();
      // a first guess on the pathway last typed in: its largest climb, then first to last, then each step in turn
      const j = Math.min(lastPath(), paths.length - 1);
      const gs = rows.map((r) => num(r[j]?.g ?? ''));
      const at = gs.map((g, k) => (g === null ? -1 : k)).filter((k) => k >= 0);
      if (at.length < 2) return;
      const big = largestBarrier({ name: '', color: '', points: gs.map((g) => ({ label: '', g })) });
      const guesses: [number, number][] = [...(big ? [[big.from, big.top] as [number, number]] : []), [at[0], at[at.length - 1]], ...at.slice(1).map((k, n): [number, number] => [at[n], k])];
      const [from, to] = guesses.find(([f, t]) => !brackets.some((x) => x.path === j && x.from === f && x.to === t)) ?? guesses[0];
      brackets.push({ path: j, from, to });
      drawBrackets();
      redraw();
    });
    // energies from files follow the axis: free energies for ΔG, enthalpies for ΔH, electronic
    // energies for E. As on import, one kind for every pathway: when a file lacks the kind chosen,
    // no pathway changes over and the axis stays as it was (energies typed over a file's go with
    // the axis as typed)
    const quantitySel = $<HTMLSelectElement>('select[name=quantity]');
    let quantityWas = quantitySel.value;
    quantitySel.addEventListener('change', () => {
      read();
      const kind = energyKind(quantitySel.value);
      const note = $<HTMLParagraphElement>('.energy-import-note');
      // (an energy typed over a file's has no energy of the file's left on it: it stays as typed)
      const cells = rows.flatMap((r) => paths.map((_, j) => r[j])).filter((c) => c?.ehs && c.eh !== undefined);
      const missing = new Set(cells.filter((c) => c.ehs![kind] === undefined).map((c) => c.label || '?'));
      if (missing.size) {
        const wanted = quantitySel.value;
        quantitySel.value = quantityWas;
        note.hidden = false;
        note.textContent = `${kind === 'G' ? 'No free energy' : kind === 'H' ? 'No enthalpy' : 'No electronic energy'} in the file for ${[...missing].join(', ')} (it needs a frequency job): the axis stays ${quantityWas} and the energies are unchanged, rather than show ${wanted} for some energies and not others.`;
        return;
      }
      for (const c of cells) c.eh = c.ehs![kind];
      quantityWas = quantitySel.value;
      relative();
      draw();
      redraw();
    });

    d.append(form);
    document.body.append(d);
    const finish = (v: EnergyData | null) => { d.remove(); resolve(v); };
    form.querySelector('[data-act=cancel]')!.addEventListener('click', () => { d.close(); finish(null); });
    d.addEventListener('cancel', () => finish(null));
    d.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); });
    /** The diagram as the window has it now. */
    const gather = (): EnergyData => {
      read();
      return {
        paths: paths.map((p, j) => ({
          name: p.name.trim(), ...(p.nameRich && p.name.trim() ? { nameRich: p.nameRich } : {}), color: p.color, ...(p.dash ? { dash: p.dash } : {}),
          points: rows.map((r) => ({
            label: r[j].label.trim(), ...(r[j].rich && r[j].label.trim() ? { rich: r[j].rich } : {}), g: num(r[j].g), ...(r[j].eh !== undefined ? { eh: r[j].eh } : {}), ...(r[j].geom ? { geom: r[j].geom } : {}),
            ...(r[j].ehs ? { ehs: r[j].ehs } : {}), ...(r[j].flat ? { flat: r[j].flat } : {}), ...(r[j].drawn ? { drawn: r[j].drawn } : {}), ...(r[j].view && Object.keys(r[j].view!).length ? { view: r[j].view } : {}),
          })),
        })),
        quantity: $<HTMLSelectElement>('select[name=quantity]').value,
        unit: $<HTMLSelectElement>('select[name=unit]').value,
        style: $<HTMLSelectElement>('select[name=style]').value as EnergyData['style'],
        values: $<HTMLInputElement>('input[name=values]').checked,
        digits: Math.max(0, Math.min(3, Number($<HTMLInputElement>('input[name=digits]').value) || 0)),
        axis: $<HTMLInputElement>('input[name=axis]').checked,
        barrier: $<HTMLInputElement>('input[name=barrier]').checked,
        overall: $<HTMLInputElement>('input[name=overall]').checked,
        ...structuresOf($<HTMLSelectElement>('select[name=structures]').value),
        distances: $<HTMLInputElement>('input[name=distances]').checked,
        place: $<HTMLSelectElement>('select[name=place]').value as EnergyData['place'],
        brackets: brackets.filter((b) => b.from !== b.to && b.path < paths.length && b.from < rows.length && b.to < rows.length).map((b) => ({ ...b })),
        theory: $<HTMLInputElement>('input[name=theory]').value.trim(),
        w: Math.max(60, Number($<HTMLInputElement>('input[name=w]').value) || size.w),
        h: Math.max(40, Number($<HTMLInputElement>('input[name=h]').value) || size.h),
        ...(editing?.margins ? { margins: editing.margins } : {}),
        ...xsOf(),
        ...lookOf(),
      };
    };
    const xsOf = (): Pick<EnergyData, 'xs'> => {
      const v = rows.map((_, i) => num(xs[i] ?? ''));
      return v.some((x) => x !== null) ? { xs: v } : {};
    };
    /** The Format part's look: only what is set. */
    const lookOf = (): Pick<EnergyData, 'look'> => {
      const f = (n: string) => $<HTMLInputElement>(`[name=f-${n}]`);
      const pt = (n: string) => { const v = num(f(n).value); return v !== null && v > 0 ? Math.min(500, v) : undefined; };
      const lk: EnergyLook = {
        font: $<HTMLSelectElement>('select[name=f-font]').value || undefined,
        labelSize: pt('labelSize'), valueSize: pt('valueSize'), axisSize: pt('axisSize'),
        levelWidth: pt('levelWidth'), joinWidth: pt('joinWidth'), axisWidth: pt('axisWidth'),
        axisColor: f('axisColor').value !== '#000000' ? f('axisColor').value : undefined,
        yTitle: f('yTitle').value.trim() || undefined, xTitle: f('xTitle').value.trim() || undefined,
        background: f('back').checked ? f('background').value : undefined,
        border: f('bord').checked ? f('border').value : undefined,
        borderWidth: f('bord').checked ? pt('borderWidth') : undefined,
      };
      for (const k of Object.keys(lk) as (keyof EnergyLook)[]) if (lk[k] === undefined) delete lk[k];
      return Object.keys(lk).length ? { look: lk } : {};
    };
    // the preview redraws as anything changes (a moment after typing stops)
    const canvas = $<HTMLCanvasElement>('.energy-preview');
    canvas.hidden = !preview;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const redraw = () => {
      if (!preview) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        const out = gather();
        if (out.paths.some((p) => p.points.some((q) => q.g !== null))) { try { preview(out, canvas); } catch { /* a half-typed table */ } }
      }, 120);
    };
    form.addEventListener('input', redraw);
    // a ‡ typed into or out of a species' name: its 2-D layout is made again for the preview (a moment after typing stops)
    let relayout: ReturnType<typeof setTimeout> | null = null;
    relayoutSoon = () => {
      if (!layout) return;
      if (relayout) clearTimeout(relayout);
      relayout = setTimeout(() => { relayout = null; void ensureFlat().then(redraw); }, 300);
    };
    // the brackets' rows say what each will show as energies, species names and decimal places are typed
    form.addEventListener('input', (e) => {
      const t = e.target as HTMLElement;
      if (!brackets.length || !(t.closest?.('.energy-table tbody') || (t as HTMLInputElement).name === 'digits')) return;
      read();
      drawBrackets();
    });
    form.addEventListener('change', redraw);
    form.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('button')) redraw(); });
    // ‡ goes on the species name last typed in
    // (kept by its place in the table, not by its element: the table is drawn again whenever a
    // species or pathway is added, and its elements are new ones then)
    // (by focus, and by a press too: a click doesn't focus a button, a color or a list on macOS)
    const workedIn = (e: Event) => {
      const t = (e.target as Element | null)?.closest?.<HTMLElement>('[data-l], [data-g], [data-s], [data-p], [data-c], [data-d]');
      if (!t || !table.contains(t)) return;
      const ds = t.dataset;
      // the pathway last worked in: by its name, a species' name, energy or structure, its color or line style
      const j = ds.l ?? ds.g ?? ds.s ?? ds.p ?? ds.c ?? ds.d;
      if (j !== undefined) lastJ = Number(j) || 0;
      const tr = t.closest('tr');
      if (ds.l !== undefined && tr && tr.parentElement === table.tBodies[0]) lastName = { i: (tr as HTMLTableRowElement).sectionRowIndex, j: Number(ds.l) || 0 };
    };
    for (const type of ['focusin', 'pointerdown', 'click']) table.addEventListener(type, workedIn);
    form.querySelector('[data-act=ddagger]')!.addEventListener('click', () => {
      const t = (lastName ? table.tBodies[0].rows[lastName.i]?.querySelector<HTMLElement>(`[data-l="${lastName.j}"]`) : null) ?? table.querySelector<HTMLElement>('[data-l]');
      const f = t ? fields.get(t) : undefined;
      if (!f) return;
      if (!f.text().endsWith('‡')) f.setParts([...f.parts(), { text: '‡' }]);
      f.el.focus();
      // (a 2-D layout of its geometry is made again with the bonds a transition state has)
      void ensureFlat().then(redraw);
      redraw();
    });
    // energies from files: relative to the pathway's first file, in the unit chosen
    const lastPath = () => lastJ;
    const relative = () => {
      const unit = $<HTMLSelectElement>('select[name=unit]').value;
      const k = HARTREE[unit] ?? HARTREE['kcal/mol'];
      const axis = energyKind($<HTMLSelectElement>('select[name=quantity]').value);
      paths.forEach((_, j) => {
        // the kind of energy the pathway's numbers are (the axis's, unless a file lacked it and they stayed as they were)
        const kinds = [axis, ...(['G', 'H', 'E'] as const).filter((x) => x !== axis)];
        const kind = kinds.find((x) => rows.some((r) => r[j]?.eh !== undefined && r[j]?.ehs?.[x] === r[j]?.eh)) ?? axis;
        // the pathway's first file is the zero, even when its energy was typed over (its file's energy of that kind is still kept)
        const ref = rows.map((r) => r[j]?.eh ?? r[j]?.ehs?.[kind]).find((v) => v !== undefined);
        if (ref === undefined) return;
        // (to three decimals, the most the diagram can show)
        for (const r of rows) if (r[j]?.eh !== undefined) r[j].g = String(Math.round((r[j].eh! - ref) * k * 1000) / 1000);
      });
    };
    // energies read from files are worked out again in the new unit; energies typed by hand stay as
    // typed (they are often typed in the unit they were read in, and the unit chosen after), and
    // the window says so
    $<HTMLSelectElement>('select[name=unit]').addEventListener('change', () => {
      read();
      relative();
      draw();
      // (said only where energies typed by hand sit beside energies from files, which were converted)
      const cells = rows.flat();
      unitNote(cells.some((c) => c && c.eh !== undefined) && cells.some((c) => c && c.eh === undefined && num(c.g) !== null));
    });
    const files = $<HTMLInputElement>('input[name=qm]');
    form.querySelector('[data-act=import]')!.addEventListener('click', () => files.click());
    files.addEventListener('change', async () => {
      const list = reactionOrder([...(files.files ?? [])]);
      files.value = '';
      if (!list.length) return;
      const parsed: QmResult[] = [], skipped: string[] = [];
      // (each file in its place in the reaction's order, null for one not read)
      const inOrder: (QmResult | null)[] = [];
      for (const f of list) {
        const r = readQmOutput(await f.text(), f.name);
        const e = r && (r.free ?? r.scf);
        if (r && e !== null) parsed.push(r); else skipped.push(f.name);
        inOrder.push(r && e !== null ? r : null);
      }
      const note = $<HTMLParagraphElement>('.energy-import-note');
      note.hidden = false;
      unitNote(false);
      if (!parsed.length) { note.textContent = `Nothing read: ${skipped.join(', ')} ${skipped.length > 1 ? 'are not' : 'is not'} Gaussian or ORCA output with an energy.`; return; }
      read();
      const pick = pickEnergy(parsed);
      const got = parsed.filter((r) => r[pick.kind] !== null);
      const missingEnergy = parsed.filter((r) => r[pick.kind] === null).map((r) => r.name);
      const j = Math.min(lastPath(), paths.length - 1);
      const cellOf = (r: QmResult): Cell => ({
        label: speciesName(r), g: '', eh: pick.kind === 'free' ? r.free! : r.scf!,
        ehs: { ...(r.free !== null ? { G: r.free } : {}), ...(r.enthalpy !== null ? { H: r.enthalpy } : {}), ...(r.scf !== null ? { E: r.scf } : {}) },
        ...(r.atoms.length ? { geom: r.atoms.map((a) => ({ el: a.el, x: +a.x.toFixed(3), y: +a.y.toFixed(3), z: +a.z.toFixed(3) })) } : {}),
      });
      // a preset's made-up numbers go; a table being worked on keeps its other pathways
      const fresh = !editing && paths.length === 1;
      // (with the preset's rows go their positions and brackets)
      if (fresh) { rows = got.map((r) => [cellOf(r)]); xs = []; brackets = []; lastName = null; lastJ = 0; }
      else {
        // (a file not read, or without the energy used, leaves its row empty, so the species after it
        // stay level with the other pathways' species of the same step)
        const used = inOrder.map((r) => (r && r[pick.kind] !== null ? r : null));
        const cells = used.slice(0, used.map((r) => r !== null).lastIndexOf(true) + 1).map((r): Cell => (r ? cellOf(r) : { label: '', g: '' }));
        while (rows.length < cells.length) rows.push(paths.map(() => ({ label: '', g: '' })));
        rows.forEach((r, i) => { r[j] = cells[i] ?? { label: '', g: '' }; });
      }
      // one kind of energy on the axis for every pathway: the axis's own when every file has it,
      // else free energies when every file has one, else electronic energies (the pathways already
      // there are changed over with the new ones, never left in another kind)
      let kind: 'G' | 'H' | 'E' = pick.kind === 'free' ? 'G' : 'E', quantity = pick.quantity;
      if (!fresh) {
        const fromFiles = rows.flatMap((r) => r.filter((c) => c?.ehs && c.eh !== undefined));
        const all = (k: 'G' | 'H' | 'E') => fromFiles.every((c) => c.ehs![k] !== undefined);
        const now = $<HTMLSelectElement>('select[name=quantity]').value;
        if (all(energyKind(now))) { kind = energyKind(now); quantity = now; } else { kind = all('G') ? 'G' : 'E'; quantity = kind === 'G' ? 'ΔG' : 'ΔE'; }
        for (const c of fromFiles) if (c.ehs![kind] !== undefined) c.eh = c.ehs![kind];
      }
      $<HTMLSelectElement>('select[name=quantity]').value = quantity;
      quantityWas = quantity;
      relative();
      draw();
      const missing = got.filter((r) => r.missing);
      const theory = missing.some((r) => !r.theory) ? '' : (got.find((r) => r.theory)?.theory ?? '');
      const t = $<HTMLInputElement>('input[name=theory]');
      if (!t.value.trim() && theory) t.value = theory + (kind === 'E' ? ' (electronic energies)' : '');
      const st = $<HTMLSelectElement>('select[name=structures]');
      if (got.some((r) => r.atoms.length) && !st.value) st.value = '3d';
      if (got.some((r) => r.imaginary === 1 && r.atoms.length)) $<HTMLInputElement>('input[name=distances]').checked = true;
      // (the files without a free energy: an excited state's has none unless its own frequencies were
      // worked out; a file whose method's energy couldn't be read has none either, and is said below)
      const noFree = got.filter((r) => r.free === null && !r.missing);
      // (no such file but energies all the same: a file of another pathway has no free energy)
      const noFreqJob = noFree.length > 0 || !got.some((r) => r.free === null);
      const ts = got.filter((r) => r.imaginary === 1).length;
      const odd = got.filter((r) => (r.imaginary ?? 0) > 1).map((r) => r.name);
      const theories = new Set(got.map((r) => r.theory).filter(Boolean));
      note.textContent = [
        `Read ${got.length} file${got.length > 1 ? 's' : ''} (${[...new Set(got.map((r) => r.program))].join(', ')}): ${kind === 'G' ? 'free energies' : kind === 'H' ? 'enthalpies' : `electronic energies${!noFreqJob ? '' : ` (no frequency job${noFree.length && noFree.every(isExcitedEnergy) ? ' on the excited state' : ''} in every file${fresh ? '' : ' of every pathway'})`}`}, relative to ${got[0].name}.${got.every((r) => r.enthalpy !== null) ? ' Choose ΔH on the axis for the enthalpies.' : ''}`,
        ts ? `${ts} transition state${ts > 1 ? 's' : ''} (one imaginary frequency) marked ‡.` : '',
        odd.length ? `More than one imaginary frequency: ${odd.join(', ')}.` : '',
        theories.size > 1 ? `The files use different levels of theory (${[...theories].join('; ')}).` : '',
        got.some((r) => r.unfinished) ? `Did not finish normally: ${got.filter((r) => r.unfinished).map((r) => r.name).join(', ')}.` : '',
        missing.length ? `Could not read ${[...new Set(missing.map((r) => r.missing))].join(' or ')} energies for ${missing.map((r) => r.name).join(', ')}.${kind === 'E' ? ' The diagram uses the SCF energies for those files.' : ''}` : '',
        ...got.filter((r) => r.note).map((r) => `${r.name}: ${r.note}`),
        missingEnergy.length ? `No electronic energy in ${missingEnergy.join(', ')}.` : '',
        skipped.length ? `Not read: ${skipped.join(', ')}.` : '',
      ].filter(Boolean).join(' ');
      redraw();
    });
    // 2-D structures: each geometry laid out flat by the chemistry engine (once; kept with the diagram)
    // (kept by geometry, not on the cell: the table is read into new cells whenever anything is typed or pressed)
    const layouts = new WeakMap<QmAtom[], Map<boolean, { run: Promise<void>; flat: NonNullable<Cell['flat']> | null }>>();
    const layoutOf = (c: Cell) => {
      const geom = c.geom!, ts = /‡/.test(c.label);
      const own = layouts.get(geom) ?? new Map();
      layouts.set(geom, own);
      let e = own.get(ts);
      if (!e) {
        const made = { run: Promise.resolve(), flat: null as NonNullable<Cell['flat']> | null };
        made.run = flatFor(geom, c.label, layout!).then((f) => { made.flat = f; if (!f) own.delete(ts); });
        own.set(ts, made);
        e = made;
      }
      return e;
    };
    const ensureFlat = async () => {
      if (!layout) return;
      const all2d = $<HTMLSelectElement>('select[name=structures]').value === '2d';
      // (a layout made before the name gained or lost its ‡ lacks, or has, the bonds a transition
      // state's drawing shows: it is made again)
      const stale = (c: Cell) => !c.flat || (flatTs.has(c.flat) && flatTs.get(c.flat) !== /‡/.test(c.label));
      const wanted = (c: Cell) => c.geom?.length && stale(c) && (c.view?.style ? c.view.style === '2d' : all2d);
      read();
      for (const c of rows.flat().filter(wanted)) await layoutOf(c).run;
      // (the table may have been read again meanwhile: each layout goes on the cells there now)
      read();
      for (const c of rows.flat()) if (wanted(c)) { const ts = /‡/.test(c.label); const f = layouts.get(c.geom!)?.get(ts)?.flat; if (f) { c.flat = f; flatTs.set(f, ts); } }
    };
    $<HTMLSelectElement>('select[name=structures]').addEventListener('change', () => { void ensureFlat().then(redraw); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      await ensureFlat();
      const out = gather();
      if (!out.paths.some((p) => p.points.some((q) => q.g !== null))) {
        const n = $<HTMLParagraphElement>('.energy-import-note');
        n.hidden = false;
        n.setAttribute('role', 'status');
        n.textContent = 'Type an energy for at least one species to draw the diagram.';
        table.querySelector<HTMLInputElement>('input[data-g]')?.focus();
        return;
      }
      const { style, values, digits, axis, barrier, overall, quantity, unit } = out;
      lastLook = { style, values, digits, axis, barrier, overall, quantity, unit };
      d.close();
      finish(out);
    });
    d.showModal();
    redraw();
  });
}

/** Where a species' file name puts it along a reaction (rc, ts1, int1, ts2, pc, p…), or null when the name doesn't say. */
function stepRank(name: string): number | null {
  const words = name.replace(/\.[a-z0-9]+$/i, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  // the role word nearest the start of the name: the species comes first and what was done to it
  // after (ts1_in_thf is TS1, in_thf an intermediate, sm_thf the starting material)
  for (let k = 0; k < words.length; k++) {
    const m = /^([a-z]+)(\d*)$/.exec(words[k]);
    if (!m) continue;
    // (its number glued on, in1, or as the next word, in_1)
    const digits = m[2] || (/^\d+$/.test(words[k + 1] ?? '') ? words[k + 1] : '');
    const n = digits ? Number(digits) : 1;
    const role = m[1];
    if (/^(sm|r|re|reac|reactants?|start|starting|sub|substrates?)$/.test(role)) return -2;
    if (/^(rc|prc|prec|precomplex|rcomplex)$/.test(role)) return -1;
    if (/^(ts|tss)$/.test(role)) return 2 * n;
    if (/^(int|im|i|in|inter|intermediate)$/.test(role)) return 2 * n + 1;
    if (/^(pc|poc|postc|postcomplex|pcomplex)$/.test(role)) return 1000;
    if (/^(p|pr|prod|products?)$/.test(role)) return 1001;
  }
  return null;
}

/**
 * Files picked together, in the reaction's order when every name says where it goes (rc, ts,
 * pc; sm, ts1, int1, ts2, p), else by name (numbers in order: 2 before 10).
 */
export function reactionOrder<T extends { name: string }>(files: T[]): T[] {
  const byName = (a: T, b: T) => a.name.localeCompare(b.name, undefined, { numeric: true });
  const ranks = new Map(files.map((f) => [f, stepRank(f.name)]));
  // names that start with their own numbers are already in order
  if (files.some((f) => ranks.get(f) === null) || files.every((f) => /^\d/.test(f.name))) return [...files].sort(byName);
  return [...files].sort((a, b) => ranks.get(a)! - ranks.get(b)! || byName(a, b));
}
