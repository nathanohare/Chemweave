// Insert ▸ TLC Plate… and Insert ▸ Gel… (and their Edit windows). A TLC plate has a row for each
// spot under its lane's name: its Rf, and a Description menu for how it looks (intensity, size,
// streak, color). A gel has a row for each band in the same way: its size and Description (G5-08),
// and a Marker box on each lane. Then the stain or dye and what is written on it, with a preview
// that redraws as you go.

import { addInfo, foldIntoInfo } from './info-tip';
import { nameFields, type RichName } from './rich-names';
import { bindSizeInputs } from './size-units';
import { GEL_LOOKS, LADDERS, LOCK_SPOTS_INFO, SPOT_COLORS, TLC_LOOKS, gelSizeScale, newPlate, scaleBandSizes, spotColorHex, spotRows, spotSummary, spotText, type PlateData, type PlateKind, type PlateLane, type SpotRow } from '../design/plates';

/** How the last plate and gel looked, so a new one starts the same way. */
const lastLook: Record<PlateKind, Partial<PlateData>> = { tlc: {}, gel: {}, mo: {}, crystal: {} };

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}): HTMLElementTagNameMap[K] => Object.assign(document.createElement(tag), props);

export function askPlate(kind: PlateKind, editing: PlateData | null, L: number, preview?: (d: PlateData, canvas: HTMLCanvasElement) => void): Promise<PlateData | null> {
  return new Promise((resolve) => {
    const tlc = kind === 'tlc';
    const start: PlateData = editing ?? { ...newPlate(kind, L, lastLook[kind].unit), ...lastLook[kind] };
    let lanes: PlateLane[] = start.lanes.map((l) => ({ ...l }));
    const d = el('dialog', { className: 'ask plate-dialog dlg-hero' });
    d.setAttribute('aria-label', tlc ? 'TLC plate' : 'Gel');
    const form = el('form', { method: 'dialog' });
    const title = editing ? (tlc ? 'Edit TLC Plate' : 'Edit Gel') : tlc ? 'TLC Plate' : 'Gel';
    const looks = (tlc ? TLC_LOOKS : GEL_LOOKS).map((l) => `<option value="${l.id}">${l.name}</option>`).join('');
    form.innerHTML = `<h2>${title}</h2>
      <div class="dlg-periph-bar">
        <label class="ask-row"><span>${tlc ? 'Stain' : 'Dye'}</span><select name="look">${looks}</select></label>
        ${tlc ? '' : '<label class="ask-row"><span>Sizes in</span><select name="unit"><option value="bp">bp</option><option value="kb">kb</option><option value="kDa">kDa</option></select></label>'}
        <button type="button" data-act="mirror" title="Reverse the lanes from left to right">⇄ Mirror</button>
        <label class="ask-row"><span>Size</span><span class="energy-pair"><input name="w" type="number" min="20" step="any" aria-label="Width" /> × <input name="h" type="number" min="20" step="any" aria-label="Height" /> <select name="size-unit" aria-label="Size unit"></select></span></label>
      </div>
      <div class="plate-body dlg-hero-body">
        <canvas class="plate-preview hero-preview-canvas" aria-label="Preview" role="img"></canvas>
        <div class="plate-data">
          <div class="plate-table-wrap"><table class="plate-table plate-spots"><thead><tr><th>Lane</th>${tlc ? '<th class="plate-rf"><i>R</i><sub>f</sub></th>' : '<th class="plate-rf">Size</th>'}<th>Description</th></tr></thead><tbody></tbody></table></div>
          <p class="plate-rows"><button type="button" data-act="lane">+ Lane</button>${tlc ? ' <button type="button" data-act="co" title="A lane with every spot of the lanes either side of it, as a co-spot shows">+ Co-Spot Lane</button>' : ` <label class="plate-ladder">Marker <select name="ladder"><option value="">Add a marker lane…</option>${LADDERS.map((l) => `<option value="${l.id}">${l.name}</option>`).join('')}</select></label>`}</p>
          <p class="muted small plate-help">${tlc
            ? 'Each spot\'s Rf, from 0 (the start line) to 1 (the solvent front). + Spot adds one to the lane. On the canvas, drag a spot up or down to change its Rf.'
            : 'Each band\'s size, in the units under Sizes in. Bands run by size on a log scale. + Band adds one to the lane; check Marker for a lane of size markers (their sizes can be written beside the gel).'}</p>
          <div class="ask-row"><span id="plate-note-head">${tlc ? 'Eluent' : 'Caption'}</span><span class="plate-note-slot"></span></div>
        </div>
      </div>
      <div class="dlg-periph-opts">
        ${tlc ? '<label class="ask-row ask-check"><input name="rf" type="checkbox" /><span>Show <i>R</i><sub>f</sub> values</span></label><label class="ask-row ask-check"><input name="lines" type="checkbox" /><span>Start and solvent-front lines</span></label>' : '<label class="ask-row ask-check"><input name="sizes" type="checkbox" /><span>Show marker sizes</span></label>'}
        <label class="ask-row ask-check"><input name="labels" type="checkbox" /><span>Lane names</span></label>
        ${tlc ? '<label class="ask-row ask-check"><input name="locked" type="checkbox" /><span class="plate-lock">Lock spots</span></label>' : ''}
      </div>
      <p class="ask-buttons"><button type="button" data-act="cancel">Cancel</button> <button type="submit" class="primary">${editing ? 'Redraw' : 'Insert'}</button></p>`;
    const $ = <T extends Element>(q: string) => form.querySelector<T>(q)!;
    foldIntoInfo($('.plate-help'), form.querySelectorAll('.plate-table th')[1]);
    if (tlc) addInfo($('.plate-lock'), LOCK_SPOTS_INFO);
    const body = $<HTMLTableElement>('.plate-table').tBodies[0];
    // lane names and the eluent (caption) are rich text boxes, as the Energy Diagram window's names (F8b)
    const names = nameFields(() => redraw());
    names.bar.setAttribute('aria-label', tlc ? 'Lane and eluent formatting' : 'Lane and caption formatting');
    const formatLabel = el('span', { className: 'plate-format-label', textContent: tlc ? 'Format Names and Eluent' : 'Format Names and Caption' });
    addInfo(formatLabel, tlc ? 'Select a lane name or the eluent to format its text.' : 'Select a lane name or the caption to format its text.');
    names.bar.prepend(formatLabel);
    $('.plate-note-slot').parentElement!.before(names.bar);
    let note: RichName = { label: start.note, ...(start.noteRich ? { rich: start.noteRich } : {}) };
    const noteField = names.field(note, tlc ? 'Eluent' : 'Caption', (n) => { note = n; });
    noteField.el.dataset.placeholder = tlc ? '20% EtOAc/hexanes' : 'optional';
    noteField.el.classList.add('plate-note');
    $('.plate-note-slot').replaceWith(noteField.el);

    // the lanes as rows of spots or bands (kept as they change; `lanes` is made from them)
    type Lane = { label: string; labelRich?: PlateLane['labelRich']; spots: SpotRow[]; ladder?: boolean };
    /** A lane's name and whether it is a size marker, kept as it is between its rows and its text. */
    const head = (l: Lane | PlateLane) => ({ label: l.label, ...(l.labelRich ? { labelRich: l.labelRich } : {}), ...(l.ladder ? { ladder: true } : {}) });
    const toRows = (ls: PlateLane[]): Lane[] => ls.map((l) => ({ ...head(l), spots: spotRows(l.marks, kind) }));
    let tl = toRows(lanes);
    const read = () => { lanes = tl.map((l) => ({ ...head(l), marks: spotText(l.spots, kind) })); };
    const draw = () => { body.innerHTML = ''; drawSpots(); };
    const mark = tlc ? 'spot' : 'band';
    let menu: HTMLElement | null = null;
    const closeMenu = () => { menu?.remove(); menu = null; body.querySelector('.plate-desc[aria-expanded=true]')?.setAttribute('aria-expanded', 'false'); };
    /** A spot's Description menu: intensity, size, shape and color, each a row of choices. */
    const openMenu = (btn: HTMLButtonElement, spot: SpotRow) => {
      closeMenu();
      const m = el('div', { className: 'plate-menu' });
      m.setAttribute('role', 'group');
      m.setAttribute('aria-label', tlc ? 'Spot description' : 'Band description');
      const show = () => { btn.firstChild!.textContent = spotSummary(spot); redraw(); };
      const seg = <T extends string | boolean>(name: string, choices: [T, string][], get: () => T, set: (v: T) => void) => {
        const row = el('div', { className: 'plate-menu-row' });
        const bar = el('span', { className: 'plate-seg' });
        for (const [v, text] of choices) {
          const b = el('button', { type: 'button', textContent: text });
          b.setAttribute('aria-pressed', String(get() === v));
          b.addEventListener('click', () => { set(v); for (const x of bar.children) x.setAttribute('aria-pressed', String(x === b)); show(); });
          bar.append(b);
        }
        row.append(el('span', { className: 'plate-menu-head', textContent: name }), bar);
        m.append(row);
      };
      seg('Intensity', [['faint', 'Faint'], ['', 'Normal'], ['strong', 'Strong']], () => spot.strength, (v) => { spot.strength = v; });
      seg('Size', [['small', 'Small'], ['', 'Normal'], ['large', 'Large']], () => spot.size, (v) => { spot.size = v; });
      if (tlc) seg('Shape', [[false, 'Spot'], [true, 'Streak']], () => spot.streak, (v) => { spot.streak = v; });
      const row = el('div', { className: 'plate-menu-row' });
      const sw = el('span', { className: 'plate-swatches' });
      for (const c of ['', ...SPOT_COLORS]) {
        const b = el('button', { type: 'button', className: c ? '' : 'stain', title: c ? c[0].toUpperCase() + c.slice(1) : 'Stain color' });
        b.setAttribute('aria-label', b.title);
        if (c) b.style.background = spotColorHex(c) ?? c;
        b.setAttribute('aria-pressed', String(spot.color === c));
        b.addEventListener('click', () => { spot.color = c; for (const x of sw.children) x.setAttribute('aria-pressed', String(x === b)); show(); });
        sw.append(b);
      }
      row.append(el('span', { className: 'plate-menu-head', textContent: 'Color' }), sw);
      m.append(row);
      m.addEventListener('focusout', (e) => { const to = e.relatedTarget as Node | null; if (to && !m.contains(to) && to !== btn) closeMenu(); });
      m.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(); btn.focus(); } });
      d.append(m);
      // (fixed, so the table's scrolling doesn't clip it; below the button, or above if there's no
      // room, and inside the window's right edge)
      const r = btn.getBoundingClientRect(), h = m.offsetHeight, w = m.offsetWidth;
      const right = Math.min(innerWidth, d.getBoundingClientRect().right) - 4;
      m.style.left = `${Math.max(4, Math.min(r.left, right - w))}px`;
      m.style.top = `${r.bottom + 2 + h > innerHeight - 4 ? Math.max(4, r.top - 2 - h) : r.bottom + 2}px`;
      btn.setAttribute('aria-expanded', 'true');
      menu = m;
      (m.querySelector('[aria-pressed=true]') as HTMLElement | null)?.focus();
    };
    d.addEventListener('pointerdown', (e) => { if (menu && !menu.contains(e.target as Node) && !(e.target as Element).closest?.('.plate-desc')) closeMenu(); });
    const xButton = (title: string, act: () => void) => {
      const b = el('button', { type: 'button', textContent: '×', title, className: 'plate-x' });
      b.setAttribute('aria-label', title);
      b.addEventListener('click', () => { closeMenu(); act(); draw(); redraw(); });
      return b;
    };
    /** The table: for each lane, its name (beside all its spots or bands) and a row for each. */
    const drawSpots = () => {
      tl.forEach((lane, li) => {
        const n = lane.spots.length;
        const first = body.insertRow();
        first.className = 'plate-lane-start';
        const nameCell = first.insertCell();
        nameCell.rowSpan = n + 1;
        nameCell.className = 'plate-lane';
        const name = names.field({ label: lane.label, ...(lane.labelRich ? { rich: lane.labelRich } : {}) }, `Lane ${li + 1} name`, (n) => {
          lane.label = n.label;
          if (n.rich) lane.labelRich = n.rich; else delete lane.labelRich;
        }).el;
        name.classList.add('plate-name');
        const box = el('span', { className: 'plate-lane-box' });
        box.append(name, xButton(`Delete lane ${li + 1}`, () => { if (tl.length > 1) tl.splice(li, 1); }));
        nameCell.append(box);
        if (!tlc) {
          const lad = el('input', { type: 'checkbox', checked: !!lane.ladder });
          lad.setAttribute('aria-label', `Lane ${li + 1} is a size marker`);
          lad.addEventListener('change', () => { if (lad.checked) lane.ladder = true; else delete lane.ladder; });
          const lab = el('label', { className: 'plate-marker', title: 'A size marker: its sizes are written beside the gel' });
          lab.append(lad, ' Marker');
          nameCell.append(lab);
        }
        lane.spots.forEach((spot, si) => {
          const tr = si === 0 ? first : body.insertRow();
          const rf = el('input', { value: spot.rf, inputMode: 'decimal', className: 'plate-rf-in' });
          rf.dataset.k = 'rf';
          rf.setAttribute('aria-label', tlc ? `Lane ${li + 1} spot ${si + 1} Rf` : `Lane ${li + 1} band ${si + 1} size`);
          rf.addEventListener('input', () => { spot.rf = rf.value; });
          const desc = el('button', { type: 'button', className: 'plate-desc' });
          desc.append(el('span', { textContent: spotSummary(spot) }), el('span', { className: 'plate-caret', textContent: '▾' }));
          desc.setAttribute('aria-haspopup', 'true');
          desc.setAttribute('aria-label', `Lane ${li + 1} ${mark} ${si + 1} description`);
          desc.addEventListener('click', () => { if (menu && desc.getAttribute('aria-expanded') === 'true') { closeMenu(); desc.setAttribute('aria-expanded', 'false'); } else openMenu(desc, spot); });
          tr.insertCell().append(rf);
          const spotBox = el('span', { className: 'plate-spot-box' });
          spotBox.append(desc, xButton(`Delete lane ${li + 1} ${mark} ${si + 1}`, () => { lane.spots.splice(si, 1); }));
          tr.insertCell().append(spotBox);
        });
        const addRow = n ? body.insertRow() : first;
        addRow.classList.add('plate-add-row');
        const cell = addRow.insertCell();
        cell.colSpan = 2;
        const add = el('button', { type: 'button', className: 'plate-add', textContent: tlc ? '+ Spot' : '+ Band' });
        add.addEventListener('click', () => {
          lane.spots.push({ rf: '', strength: '', size: '', streak: false, color: '' });
          closeMenu();
          draw();
          const rows = [...body.querySelectorAll<HTMLInputElement>(`input[aria-label^="Lane ${li + 1} ${mark}"]`)];
          rows[rows.length - 1]?.focus();
        });
        cell.append(add);
      });
    };
    draw();
    $<HTMLSelectElement>('select[name=look]').value = start.look;
    if (!tlc) $<HTMLSelectElement>('select[name=unit]').value = start.unit;
    const sizeBox = bindSizeInputs(
      $<HTMLInputElement>('input[name=w]'),
      $<HTMLInputElement>('input[name=h]'),
      $<HTMLSelectElement>('select[name=size-unit]'),
      start.w,
      start.h,
      // (one that Scale has made smaller keeps its size)
      { w: start.w > 0 ? Math.min(20, start.w) : 20, h: start.h > 0 ? Math.min(20, start.h) : 20 },
      () => redraw(),
    );
    $<HTMLInputElement>('input[name=labels]').checked = start.labels;
    if (tlc) { $<HTMLInputElement>('input[name=rf]').checked = start.rf; $<HTMLInputElement>('input[name=lines]').checked = start.lines; $<HTMLInputElement>('input[name=locked]').checked = !!start.locked; }
    else $<HTMLInputElement>('input[name=sizes]').checked = start.sizes;

    form.querySelector('[data-act=mirror]')!.addEventListener('click', () => {
      closeMenu();
      tl.reverse();
      read();
      draw();
      redraw();
    });

    form.querySelector('[data-act=lane]')!.addEventListener('click', () => {
      read();
      tl.push({ label: String(tl.length + 1), spots: [] });
      read();
      draw();
      const boxes = body.querySelectorAll<HTMLElement>('.plate-name');
      const last = boxes[boxes.length - 1];
      if (last) { last.focus(); getSelection()?.selectAllChildren(last); }
    });
    form.querySelector('[data-act=co]')?.addEventListener('click', () => {
      // the co-spot of the last two lanes: every spot of both, once
      read();
      const a = lanes[lanes.length - 2]?.marks ?? '', b = lanes[lanes.length - 1]?.marks ?? '';
      const seen = new Set<string>();
      const marks = [...a.split(','), ...b.split(',')].map((x) => x.trim()).filter((x) => x && !seen.has(x.split(/\s+/)[0]) && seen.add(x.split(/\s+/)[0]));
      lanes.splice(Math.max(0, lanes.length - 1), 0, { label: 'co', marks: marks.join(', ') });
      tl = toRows(lanes);
      draw();
    });
    const unitNote = el('p', { className: 'muted small plate-unit-note' });
    unitNote.setAttribute('role', 'status');
    unitNote.hidden = true;
    const unitBox = form.querySelector<HTMLSelectElement>('select[name=unit]');
    unitBox?.closest('.dlg-periph-bar')?.after(unitNote);
    let unitWas = start.unit;
    // (the sizes before the last change of unit, while no other change was made since: the next unit is worked out
    // from them, so going over kb on the way to kDa changes nothing, and Keep the Numbers puts them back)
    let before: { unit: PlateData['unit']; tl: Lane[] } | null = null;
    const copy = (list: Lane[]): Lane[] => list.map((l) => ({ ...l, spots: l.spots.map((x) => ({ ...x })) }));
    const settle = (): void => { before = null; unitNote.hidden = true; };
    if (unitBox) {
      body.addEventListener('input', settle);
      form.addEventListener('click', (e) => { const b = (e.target as Element).closest('button'); if (b && !unitNote.contains(b)) settle(); }, true);
    }
    unitBox?.addEventListener('change', () => {
      const to = unitBox.value as PlateData['unit'];
      if (unitWas === to) return;
      // (each box as it is read: "1,500" is 1500, "2,5" is 2.5)
      const from = before ?? { unit: unitWas, tl: copy(tl).map((l) => ({ ...l, spots: l.spots.flatMap((x) => (x.rf.trim() ? spotRows(spotText([x], kind), kind) : [x])) })) };
      unitWas = to;
      unitNote.hidden = true;
      if (!from.tl.some((l) => l.spots.some((x) => x.rf.trim()))) return;
      const put = (list: Lane[]): void => { closeMenu(); tl = copy(list); read(); draw(); };
      const scale = gelSizeScale(from.unit, to);
      before = from;
      const left: string[] = [];
      put(scale === null ? from.tl : from.tl.map((l) => {
        const spots = scaleBandSizes(l.spots, from.unit, to);
        l.spots.forEach((x, k) => { if (x.rf.trim() && spots[k] === x) left.push(x.rf.trim()); });
        return { ...l, spots };
      }));
      if (from.unit === to) return;
      unitNote.hidden = false;
      // (base pairs and kDa: no factor between them)
      if (scale === null) { unitNote.textContent = `Sizes in ${from.unit} can’t be converted to ${to}: the numbers are unchanged.`; return; }
      // (numbers typed before the unit was chosen are in the new one already)
      const keep = el('button', { type: 'button', textContent: 'Keep the Numbers' });
      keep.addEventListener('click', () => { put(from.tl); settle(); });
      unitNote.replaceChildren(`The band sizes were converted from ${from.unit} to ${to}${left.length ? `, except ${left.slice(0, 3).join(', ')}${left.length > 3 ? ` and ${left.length - 3} more` : ''}` : ''}. `, keep);
    });
    const ladderSel = form.querySelector<HTMLSelectElement>('select[name=ladder]');
    const ladderNote = el('p', { className: 'muted small plate-ladder-note' });
    ladderNote.setAttribute('role', 'status');
    ladderNote.hidden = true;
    ladderSel?.closest('p')?.after(ladderNote);
    ladderSel?.addEventListener('change', () => {
      const lad = LADDERS.find((x) => x.id === ladderSel.value);
      settle();
      ladderSel.value = '';
      if (!lad) return;
      read();
      // the bands already there keep their sizes: the marker's are given in their unit (1 kb is
      // 1000 bp); with no bands yet, the gel takes the marker's unit
      const unitSel = $<HTMLSelectElement>('select[name=unit]');
      const cur = unitSel.value as PlateData['unit'];
      const banded = lanes.some((l) => spotRows(l.marks).length);
      const dna = (u: string) => u === 'bp' || u === 'kb';
      let sizes = lad.sizes;
      if (banded && lad.unit !== cur) {
        if (!dna(cur) || !dna(lad.unit)) {
          ladderNote.hidden = false;
          ladderNote.textContent = `The bands are in ${cur}, the ${lad.name.replace(/ \(.*$/, '')} in ${lad.unit}: no marker lane was added.`;
          return;
        }
        sizes = lad.sizes.map((x) => (cur === 'bp' ? Math.round(x * 1000) : x / 1000));
      } else if (!banded) unitWas = (unitSel.value = lad.unit) as PlateData['unit'];
      ladderNote.hidden = true;
      lanes.unshift({ label: 'M', marks: sizes.join(', '), ladder: true });
      tl = toRows(lanes);
      draw();
    });

    d.append(form);
    document.body.append(d);
    const finish = (v: PlateData | null) => { closeMenu(); d.remove(); resolve(v); };
    form.querySelector('[data-act=cancel]')!.addEventListener('click', () => { d.close(); finish(null); });
    d.addEventListener('cancel', () => finish(null));
    d.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); });
    const gather = (): PlateData => {
      read();
      return {
        kind,
        lanes: lanes.map((l) => ({ ...l, label: l.label.trim(), marks: l.marks.trim() })),
        look: $<HTMLSelectElement>('select[name=look]').value,
        ...sizeBox.getPt(),
        rf: tlc ? $<HTMLInputElement>('input[name=rf]').checked : start.rf,
        lines: tlc ? $<HTMLInputElement>('input[name=lines]').checked : start.lines,
        labels: $<HTMLInputElement>('input[name=labels]').checked,
        ...(tlc && $<HTMLInputElement>('input[name=locked]').checked ? { locked: true } : {}),
        note: note.label,
        ...(note.rich ? { noteRich: note.rich } : {}),
        unit: tlc ? start.unit : ($<HTMLSelectElement>('select[name=unit]').value as PlateData['unit']),
        sizes: tlc ? start.sizes : $<HTMLInputElement>('input[name=sizes]').checked,
        ...(editing?.margins ? { margins: editing.margins } : {}),
      };
    };
    const canvas = $<HTMLCanvasElement>('.plate-preview');
    canvas.hidden = !preview;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const redraw = () => {
      if (!preview) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = null; try { preview(gather(), canvas); } catch { /* half-typed */ } }, 120);
    };
    form.addEventListener('input', redraw);
    form.addEventListener('change', redraw);
    form.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('button')) redraw(); });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const out = gather();
      const { look, rf, lines, labels, unit, sizes, w, h, locked } = out;
      lastLook[kind] = { look, rf, lines, labels, unit, sizes, w, h, locked };
      d.close();
      finish(out);
    });
    d.showModal();
    redraw();
    body.querySelector<HTMLInputElement>('input[data-k=rf]')?.focus();
  });
}
