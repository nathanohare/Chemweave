import { foldIntoInfo } from './info-tip';
// Format ▸ Align ▸ Arrange in a Grid…: a small window (how many things are picked, in its title row), with
// rows × columns and the spacing between rows and between columns, and a live preview beside it.

export interface GridPick {
  cols: number;
  /** Space between rows and between columns, in points. */
  rowGap: number;
  colGap: number;
}

/**
 * Show the planned bounds of items the drawing cannot show, such as empty slide placeholders, as
 * gray boxes. The bounds and offsets come from the same plan used to arrange the items. `under` is
 * the picture of the items that can be drawn, as `svg(viewBox)` covering at least `box`: the boxes
 * go beneath it, in one view big enough for both. Only numbers go into the markup: a value that is
 * not a finite number (from a damaged or hostile file) drops its box.
 */
export function gridBoundsPreview(
  units: { box: { x1: number; y1: number; x2: number; y2: number } }[],
  offsets: { x: number; y: number }[],
  under?: { box: { x1: number; y1: number; x2: number; y2: number }; svg: (box: { x1: number; y1: number; x2: number; y2: number }) => string },
): string {
  const boxes: { x: number; y: number; w: number; h: number }[] = [];
  units.forEach((u, i) => {
    const bx1 = Number(u.box?.x1), by1 = Number(u.box?.y1), bx2 = Number(u.box?.x2), by2 = Number(u.box?.y2);
    const dx = Number(offsets[i]?.x ?? 0), dy = Number(offsets[i]?.y ?? 0);
    const b = { x: bx1 + dx, y: by1 + dy, w: Math.max(1, bx2 - bx1), h: Math.max(1, by2 - by1) };
    if ([b.x, b.y, b.w, b.h].every(Number.isFinite)) boxes.push(b);
  });
  if (!boxes.length && !under) return '';
  // (a loop, not Math.min(...all): spreading a very large selection overflows the call stack)
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const b of boxes) {
    x1 = Math.min(x1, b.x - 6); y1 = Math.min(y1, b.y - 6);
    x2 = Math.max(x2, b.x + b.w + 6); y2 = Math.max(y2, b.y + b.h + 6);
  }
  // (vector-effect is not inherited, so each box has its own; the preview pane is always white,
  // in a dark theme too, so the boxes are filled light gray to stand out from it)
  const rects = boxes.map((b) => `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" vector-effect="non-scaling-stroke"/>`).join('');
  const group = rects ? `<g fill="#e3e7ed" stroke="#596579" stroke-width="1">${rects}</g>` : '';
  if (under) {
    const view = { x1: Math.min(x1, under.box.x1), y1: Math.min(y1, under.box.y1), x2: Math.max(x2, under.box.x2), y2: Math.max(y2, under.box.y2) };
    const svg = under.svg(view);
    const open = svg.indexOf('>', svg.indexOf('<svg'));
    return open < 0 ? svg : svg.slice(0, open + 1) + group + svg.slice(open + 1);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x1} ${y1} ${x2 - x1} ${y2 - y1}">${group}</svg>`;
}

/**
 * Ask how to set `n` things out in a table. `preview(pick)` draws them set out that way, as SVG
 * markup; it is called again whenever a number changes.
 */
export function askGridLayout(n: number, start: GridPick, preview: (p: GridPick) => string): Promise<GridPick | null> {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'ask grid-picker';
    d.setAttribute('aria-label', 'Arrange in a Grid');
    const form = document.createElement('form');
    form.method = 'dialog';
    // (each value is kept in range when it is read: a spacing such as 7.5 pt, or a number past the
    // limits, doesn't stop Arrange without a word)
    form.noValidate = true;
    form.innerHTML = `<h2>Arrange in a Grid <span class="grid-pick-count muted"></span></h2>
      <div class="grid-pick-body">
        <div class="grid-pick-fields">
          <label class="ask-row"><span>Rows</span><input name="rows" type="number" min="1" step="1" /><span></span></label>
          <label class="ask-row"><span>Columns</span><input name="cols" type="number" min="1" step="1" /><span></span></label>
          <label class="ask-row"><span>Row spacing</span><input name="rowGap" type="number" min="0" step="1" /><span class="muted">pt</span></label>
          <label class="ask-row"><span>Column spacing</span><input name="colGap" type="number" min="0" step="1" /><span class="muted">pt</span></label>
          <p class="muted small grid-pick-help">Placed left to right, then down. Compound numbers move with their structures.</p>
        </div>
        <div class="grid-pick-preview" aria-label="Preview"></div>
      </div>
      <p class="ask-buttons"><button type="button" data-act="cancel">Cancel</button> <button type="submit" class="primary">Arrange</button></p>`;
    // the count sits in the title row, not on a line of its own
    form.querySelector('.grid-pick-count')!.textContent = `${n} ${n === 1 ? 'item' : 'items'}`;
    foldIntoInfo(form.querySelector('.grid-pick-help'), form.querySelector('h2'));
    const input = (name: string) => form.querySelector<HTMLInputElement>(`input[name=${name}]`)!;
    const rows = input('rows'), cols = input('cols'), rowGap = input('rowGap'), colGap = input('colGap');
    rows.max = cols.max = String(n);
    const round = (v: number) => String(Math.round(v * 10) / 10);
    cols.value = String(start.cols);
    rows.value = String(Math.ceil(n / start.cols));
    rowGap.value = round(start.rowGap);
    colGap.value = round(start.colGap);
    const pick = (): GridPick => {
      const c = Math.max(1, Math.min(n, Math.round(Number(cols.value)) || start.cols));
      const gap = (el: HTMLInputElement, was: number) => { const v = Number(el.value); return el.value.trim() !== '' && isFinite(v) && v >= 0 ? Math.min(500, v) : was; };
      return { cols: c, rowGap: gap(rowGap, start.rowGap), colGap: gap(colGap, start.colGap) };
    };
    const pane = form.querySelector<HTMLDivElement>('.grid-pick-preview')!;
    const draw = () => { pane.innerHTML = preview(pick()); };
    // rows and columns go together: enough rows for every item in that many columns, and back
    cols.addEventListener('input', () => { const c = pick().cols; rows.value = String(Math.ceil(n / c)); draw(); });
    rows.addEventListener('input', () => {
      const r = Math.max(1, Math.min(n, Math.round(Number(rows.value)) || 1));
      cols.value = String(Math.ceil(n / r));
      draw();
    });
    // (written back once the box is left, so typing isn't interrupted: the rows the columns really make)
    rows.addEventListener('change', () => { rows.value = String(Math.ceil(n / pick().cols)); });
    rowGap.addEventListener('input', draw);
    colGap.addEventListener('input', draw);
    d.append(form);
    document.body.append(d);
    draw();
    const finish = (v: GridPick | null) => { d.remove(); resolve(v); };
    form.querySelector('[data-act=cancel]')!.addEventListener('click', () => { d.close(); finish(null); });
    d.addEventListener('cancel', () => finish(null));
    d.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const got = pick();
      d.close();
      finish(got);
    });
    d.showModal();
    cols.focus();
    cols.select();
  });
}
