// A dashboard sheet on screen: its tiles on a grid, each drawn from the workbook's tables with
// the slicers applied. Tiles are moved by dragging and resized by their corner, snapping to the
// grid. Slicer buttons filter every tile fed by the same table, and so does a click on a chart's
// bar, slice, Sankey node or band, or treemap box (the chart clicked keeps it lit, the rest faded).
import { resolveSource, tileMask, unionMasks, chartPickMask, pickCanFilter, shownRows, kpiValue, kpiName, distinctValues, columnOf, slicerText, GALLERY_CARDS, sourceName, tileChartData, } from '../sheet/dashboard';
import { drawChart, hitPart, picksEqual } from '../render/chart-draw';
import { formatValue } from '../sheet/numfmt';
import { isError } from '../sheet/values';
import { safeColor } from '../render/css-string';
import { dragPress } from './drag-press';
/** Shown when a bar or slice of a chart with no label column is clicked. */
export const NO_LABELS_MESSAGE = "This chart can't filter the other tiles: it has no label column (its horizontal axis is 1, 2, 3…). Add it again with a column chosen for Horizontal axis, or set its Labels in the tile's settings.";
/** New structure pictures made in one frame at most. */
const PICTURES_PER_FRAME = 12;
/** Text sorted the way people read it (item 2 before item 10), one comparer for the whole sort. */
const NUMERIC_TEXT = new Intl.Collator(undefined, { numeric: true });
export class DashboardView {
    host;
    el;
    page;
    /** The tile picked (by id). */
    picked = null;
    drag = null;
    queued = false;
    sheet = null;
    constructor(root, host) {
        this.host = host;
        this.el = document.createElement('div');
        this.el.className = 'dash';
        this.el.tabIndex = 0;
        this.el.hidden = true;
        this.el.setAttribute('aria-label', 'Dashboard');
        this.page = document.createElement('div');
        this.page.className = 'dash-page';
        this.el.append(this.page);
        root.prepend(this.el);
        this.el.addEventListener('pointerdown', (e) => {
            if (e.target === this.el || e.target === this.page) {
                this.pick(null);
                this.el.focus({ preventScroll: true });
            }
        });
        this.el.addEventListener('pointermove', (e) => this.onMove(e));
        this.el.addEventListener('pointerup', (e) => this.onUp(e));
        this.el.addEventListener('keydown', (e) => this.onKey(e));
        this.el.addEventListener('contextmenu', (e) => {
            if (e.target === this.el || e.target === this.page) {
                e.preventDefault();
                this.pick(null);
                this.host.contextMenu(e.clientX, e.clientY);
            }
        });
        new ResizeObserver(() => { if (!this.el.hidden)
            this.render(); }).observe(this.el);
    }
    get dashboard() {
        return this.sheet?.dashboard ?? null;
    }
    get pickedTile() {
        return this.dashboard?.tiles.find((t) => t.id === this.picked) ?? null;
    }
    /** Show a dashboard sheet (null: hide). */
    show(sheet) {
        if (sheet !== this.sheet)
            this.picked = null;
        this.sheet = sheet;
        this.el.hidden = !sheet;
        if (sheet)
            this.render();
    }
    pick(id) {
        if (id === this.picked)
            return;
        this.picked = id;
        for (const t of this.page.querySelectorAll('.dash-tile'))
            t.classList.toggle('picked', Number(t.dataset.id) === id);
        this.host.picked();
    }
    render() {
        if (this.queued)
            return;
        this.queued = true;
        requestAnimationFrame(() => {
            this.queued = false;
            this.draw();
        });
    }
    /** The grid's measures at the width showing. */
    grid(d) {
        const z = this.host.zoom;
        const gap = d.gap * z;
        const width = Math.max(320, this.el.clientWidth - 2);
        return { colW: (width - gap * (d.cols + 1)) / d.cols, rowH: d.rowH * z, gap };
    }
    place(el, t, g) {
        el.style.left = `${g.gap + t.x * (g.colW + g.gap)}px`;
        el.style.top = `${g.gap + t.y * (g.rowH + g.gap)}px`;
        el.style.width = `${t.w * g.colW + (t.w - 1) * g.gap}px`;
        el.style.height = `${t.h * g.rowH + (t.h - 1) * g.gap}px`;
    }
    /** New structure pictures still to be made in this frame. */
    budget = 0;
    /**
     * Canvases on the page waiting for a structure picture not made yet: a few are made each frame
     * and drawn into their canvas where it is. The dashboard isn't drawn again for them, so a gallery
     * needing more pictures than the cache keeps (or a picture that can't be made) can't keep
     * redrawing it every frame.
     */
    waiting = [];
    fillQueued = false;
    draw() {
        this.budget = PICTURES_PER_FRAME;
        // the canvases waiting are thrown away with the old tiles
        this.waiting = [];
        const d = this.dashboard, wb = this.host.wb;
        if (!d || !wb || this.el.hidden)
            return;
        const g = this.grid(d);
        const bg = safeColor(d.background) ?? '';
        this.page.style.background = bg;
        this.el.style.background = bg;
        const bottom = Math.max(4, ...d.tiles.map((t) => t.y + t.h));
        this.page.style.height = `${g.gap + bottom * (g.rowH + g.gap) + 40}px`;
        const els = d.tiles.map((t) => {
            // the slicers filter each tile, and so does every chart's pick but the tile's own
            const mask = tileMask(wb, d, t.id);
            const el = document.createElement('div');
            el.className = `dash-tile dash-tile-${t.kind}${t.id === this.picked ? ' picked' : ''}`;
            el.dataset.id = String(t.id);
            const fill = safeColor(t.fill);
            if (fill)
                el.style.background = fill;
            this.place(el, t, g);
            const head = document.createElement('div');
            head.className = 'dash-head';
            head.textContent = t.title ?? '';
            const body = document.createElement('div');
            body.className = 'dash-body';
            const size = document.createElement('div');
            size.className = 'dash-size';
            size.title = 'Drag to resize';
            el.append(head, body, size);
            el.addEventListener('pointerdown', (e) => this.onDown(e, t, el, e.target === size ? 'size' : 'move'));
            el.addEventListener('dblclick', (e) => { if (!e.target.closest('button'))
                this.host.open(t); });
            el.addEventListener('contextmenu', (e) => { e.preventDefault(); this.pick(t.id); this.host.contextMenu(e.clientX, e.clientY); });
            try {
                this.fill(t, head, body, mask, g);
            }
            catch (err) {
                body.textContent = `This tile could not be drawn: ${String(err)}`;
            }
            return el;
        });
        if (!d.tiles.length) {
            const hint = document.createElement('div');
            hint.className = 'dash-empty';
            hint.textContent = 'Empty dashboard. Add charts, KPIs, tables, slicers and structure galleries from the Dashboard tab.';
            els.push(hint);
        }
        this.page.replaceChildren(...els);
    }
    // ---------------------------------------------------------------- tiles
    fill(t, head, body, mask, g) {
        const wb = this.host.wb;
        switch (t.kind) {
            case 'chart': return this.chartTile(t, body, mask, g);
            case 'kpi': return this.kpiTile(t, head, body, mask);
            case 'table': return this.tableTile(t, body, mask);
            case 'slicer': return this.slicerTile(t, head, body, wb);
            case 'gallery': return this.galleryTile(t, body, mask);
            case 'text': return this.textTile(t, body);
        }
    }
    missing(body, what) {
        body.append(Object.assign(document.createElement('p'), { className: 'dash-missing', textContent: what }));
    }
    chartTile(t, body, mask, g) {
        const wb = this.host.wb;
        const z = this.host.zoom;
        const w = Math.max(60, t.w * g.colW + (t.w - 1) * g.gap - 2), h = Math.max(60, t.h * g.rowH + (t.h - 1) * g.gap - (t.title ? 26 * z : 2));
        const chart = { ...t.chart, w: w / z, h: h / z, border: false, background: 'none' };
        const c = document.createElement('canvas');
        const dpr = window.devicePixelRatio || 1;
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
        c.style.width = `${w}px`;
        c.style.height = `${h}px`;
        c.className = 'dash-pickable';
        const ctx = c.getContext('2d');
        ctx.setTransform(dpr * z, 0, 0, dpr * z, 0, 0);
        const dataOf = (rowsOut) => tileChartData(wb, chart, t.group, rowsOut);
        // the tile's own pick isn't a filter on it: it is drawn lit over the rest of what it shows
        const shown = t.pick?.length ? dataOf(unionMasks(mask, chartPickMask(wb, this.dashboard, undefined, t.id))) : undefined;
        this.drawn.set(c, { tile: t.id, hits: drawChart(ctx, chart, dataOf(mask), chart.w, chart.h, shown) });
        body.append(c);
    }
    /** Where each chart tile's canvas drew its parts, for clicks on them. */
    drawn = new WeakMap();
    /**
     * A click on a chart tile's canvas. A treemap box or decomposition tree node that leads somewhere
     * opens the chart up to it, or back up, and filters the other tiles by it. Any other part filters
     * them by what it stands for, and clicking it again, or clicking no part, takes the filter off.
     */
    clickChart(canvas, e) {
        const got = this.drawn.get(canvas);
        const t = got && this.dashboard?.tiles.find((x) => x.id === got.tile && x.kind === 'chart');
        if (!got || !t)
            return;
        const r = canvas.getBoundingClientRect(), z = this.host.zoom;
        const part = hitPart(got.hits, (e.clientX - r.left) / z, (e.clientY - r.top) / z);
        if (part?.drill) {
            const to = part.drill;
            const { path: _from, ...closed } = t.chart;
            const label = t.chart.kind === 'decomp' ? (to.length ? 'Expand Tree' : 'Collapse Tree') : to.length > (t.chart.path?.length ?? 0) ? 'Drill Down' : 'Drill Up';
            const pick = to.length ? to.map((value, level) => ({ level, value })) : undefined;
            this.update(t.id, { chart: to.length ? { ...closed, path: to } : closed, pick }, label);
            return;
        }
        // a chart over 1, 2, 3… has no labels to match rows by: say so rather than filter nothing (a
        // pick it still has, from before its labels went, comes off)
        if (part?.pick.length && !pickCanFilter(t, part.pick)) {
            if (t.pick?.length)
                this.update(t.id, { pick: undefined }, 'Clear Chart Filter');
            else
                this.host.flash(NO_LABELS_MESSAGE, 8000);
            return;
        }
        const pick = part?.pick.length && !picksEqual(part.pick, t.pick) ? part.pick : undefined;
        if (pick || t.pick)
            this.update(t.id, { pick }, pick ? 'Filter by Chart' : 'Clear Chart Filter');
    }
    kpiTile(t, head, body, mask) {
        const wb = this.host.wb;
        const v = kpiValue(wb, t, mask);
        if (!t.title)
            head.textContent = t.formula ? t.formula : kpiName(t);
        const big = document.createElement('div');
        big.className = 'dash-kpi';
        const text = v === null ? '–' : isError(v) ? formatValue(v).text : formatValue(v, t.numFmt ?? (typeof v === 'number' && !Number.isInteger(v) ? '0.0' : undefined)).text;
        big.textContent = `${text}${v !== null && t.suffix ? t.suffix : ''}`;
        if (typeof v === 'number' && t.target !== undefined) {
            const good = t.higherIsBetter === false ? v <= t.target : v >= t.target;
            big.classList.add(good ? 'good' : 'bad');
        }
        body.append(big);
        if (!t.formula) {
            const res = resolveSource(wb, t.source);
            if (!res) {
                this.missing(body, `The table ${sourceName(t.source)} is no longer in this workbook.`);
                return;
            }
            const shown = shownRows(res, mask).length;
            const sub = document.createElement('div');
            sub.className = 'dash-sub';
            sub.textContent = `${shown === res.rows.length ? `All ${shown}` : `${shown} of ${res.rows.length}`} rows of ${sourceName(t.source)}${t.target !== undefined ? ` · target ${t.higherIsBetter === false ? '≤' : '≥'} ${t.target}` : ''}`;
            body.append(sub);
        }
    }
    tableTile(t, body, mask) {
        const wb = this.host.wb;
        const res = resolveSource(wb, t.source);
        if (!res) {
            this.missing(body, `The table ${sourceName(t.source)} is no longer in this workbook.`);
            return;
        }
        const cols = (t.columns?.length ? t.columns : res.names).map((n) => ({ n, c: columnOf(res, n) })).filter((x) => x.c !== null);
        let rows = shownRows(res, mask);
        const sc = columnOf(res, t.sortBy);
        if (sc !== null) {
            // each row's value (and its text, when needed) is read once, not again at every comparison of the sort
            const keyed = rows.map((r) => ({ r, v: res.sheet.value(r, sc), s: undefined }));
            const text = (x) => (x.s ??= slicerText(x.v));
            keyed.sort((a, b) => {
                const k = typeof a.v === 'number' && typeof b.v === 'number' ? a.v - b.v : NUMERIC_TEXT.compare(text(a), text(b));
                return t.descending ? -k : k;
            });
            rows = keyed.map((x) => x.r);
        }
        const max = t.maxRows ?? 200;
        const table = document.createElement('table');
        table.className = 'dash-table';
        const thead = table.createTHead().insertRow();
        for (const { n, c } of cols) {
            const th = document.createElement('th');
            th.textContent = n;
            th.title = sc === c ? `Sorted by ${n}` : `Sort by ${n}`;
            th.addEventListener('click', () => this.update(t.id, { sortBy: n, descending: sc === c ? !t.descending : false }, 'Sort Table'));
            if (sc === c)
                th.textContent += t.descending ? ' ▾' : ' ▴';
            thead.append(th);
        }
        const tb = table.createTBody();
        for (const r of rows.slice(0, max)) {
            const tr = tb.insertRow();
            for (const { c } of cols) {
                const td = tr.insertCell();
                const st = res.sheet.cell(r, c)?.structure;
                if (st)
                    td.append(this.structureCanvas(st, 90, 60));
                else {
                    td.textContent = res.sheet.shownText(r, c);
                    if (typeof res.sheet.value(r, c) === 'number')
                        td.className = 'num';
                }
            }
        }
        body.append(table);
        if (rows.length > max)
            this.missing(body, `${rows.length - max} more rows not shown (the tile's settings set how many).`);
    }
    slicerTile(t, head, body, wb) {
        if (!t.title)
            head.textContent = t.column;
        const values = distinctValues(wb, t.source, t.column);
        if (!values.length) {
            this.missing(body, `No column ${t.column} in ${sourceName(t.source)}.`);
            return;
        }
        const sel = new Set(t.selected ?? []);
        if (sel.size) {
            const clear = document.createElement('button');
            clear.type = 'button';
            clear.className = 'dash-clear';
            clear.textContent = '✕';
            clear.title = 'Show everything again';
            clear.addEventListener('click', (e) => { e.stopPropagation(); this.update(t.id, { selected: undefined }, 'Clear Slicer'); });
            head.append(clear);
        }
        const box = document.createElement('div');
        box.className = 'dash-slicer';
        for (const v of values) {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = v;
            b.setAttribute('aria-pressed', String(sel.has(v)));
            b.addEventListener('click', (e) => {
                e.stopPropagation();
                const next = new Set(sel);
                if (e.ctrlKey || e.metaKey || e.shiftKey || sel.size) {
                    if (next.has(v))
                        next.delete(v);
                    else
                        next.add(v);
                }
                else
                    next.add(v);
                this.update(t.id, { selected: next.size ? [...next] : undefined }, 'Slicer');
            });
            box.append(b);
        }
        body.append(box);
    }
    galleryTile(t, body, mask) {
        const wb = this.host.wb;
        const res = resolveSource(wb, t.source);
        const sc = res ? columnOf(res, t.structure) : null;
        if (!res || sc === null) {
            this.missing(body, `No column ${t.structure} in ${sourceName(t.source)}.`);
            return;
        }
        const z = this.host.zoom;
        const size = (t.size ?? 120) * z;
        const box = document.createElement('div');
        box.className = 'dash-gallery';
        box.style.gridTemplateColumns = `repeat(auto-fill, minmax(${size}px, 1fr))`;
        const labels = (t.labels ?? []).map((n) => ({ n, c: columnOf(res, n) })).filter((x) => x.c !== null);
        // (a card and a picture each: no more than the tile's settings say, as a table tile shows no more than its rows)
        // (a limit read from a file that isn't a whole number of 1 or more is not used)
        const rows = shownRows(res, mask), max = Number.isFinite(t.maxCards) && t.maxCards >= 1 ? Math.floor(t.maxCards) : GALLERY_CARDS;
        for (const r of rows.slice(0, max)) {
            const st = res.sheet.cell(r, sc)?.structure;
            const card = document.createElement('div');
            card.className = 'dash-card';
            if (st)
                card.append(this.structureCanvas(st, size, size * 0.75));
            else
                card.append(Object.assign(document.createElement('div'), { className: 'dash-nostruct', textContent: res.sheet.shownText(r, sc) || '—' }));
            for (const { n, c } of labels) {
                const l = document.createElement('div');
                l.className = 'dash-label';
                const txt = res.sheet.shownText(r, c);
                l.textContent = labels.length > 1 && labels.indexOf(labels.find((x) => x.c === c)) > 0 ? `${n}: ${txt}` : txt;
                card.append(l);
            }
            box.append(card);
        }
        body.append(box);
        if (rows.length > max)
            this.missing(body, `${rows.length - max} more ${rows.length - max === 1 ? 'structure' : 'structures'} not shown (the tile's settings set how many).`);
    }
    textTile(t, body) {
        const p = document.createElement('div');
        p.className = 'dash-text';
        p.textContent = t.text;
        p.style.fontSize = `${(t.size ?? 16) * this.host.zoom}px`;
        p.style.fontWeight = t.bold ? '700' : '400';
        p.style.textAlign = t.align ?? 'left';
        const color = safeColor(t.color);
        if (color)
            p.style.color = color;
        body.append(p);
    }
    /** A structure drawn to fit a box (filled in when its picture is ready). */
    structureCanvas(st, w, h) {
        const c = document.createElement('canvas');
        const dpr = window.devicePixelRatio || 1;
        c.width = Math.round(w * dpr);
        c.height = Math.round(h * dpr);
        c.style.width = `${w}px`;
        c.style.height = `${h}px`;
        const box = this.host.structureBox(st);
        const k = Math.min(w / Math.max(1, box.w), h / Math.max(1, box.h), 1.6);
        const bw = box.w * k * dpr, bh = box.h * k * dpr;
        const paint = (bmp) => c.getContext('2d')?.drawImage(bmp, (c.width - bw) / 2, (c.height - bh) / 2, bw, bh);
        // pictures already made are drawn at once; a few new ones are made each time, the rest are filled in later
        let bmp = this.host.structureBitmap(st, k * dpr);
        if (!bmp && this.budget > 0) {
            this.budget--;
            bmp = this.host.structureBitmap(st, -k * dpr);
            if (!bmp)
                return c; // it can't be made (draws nothing): left blank
        }
        if (bmp)
            paint(bmp);
        else {
            this.waiting.push({ st, scale: k * dpr, paint });
            this.fillLater();
        }
        return c;
    }
    fillLater() {
        if (this.fillQueued)
            return;
        this.fillQueued = true;
        requestAnimationFrame(() => {
            this.fillQueued = false;
            this.fillWaiting();
        });
    }
    /** Make a few of the pictures waiting and draw each into its canvas (no new draw of the dashboard). */
    fillWaiting() {
        // a hidden dashboard's canvases are off the page: nothing to make for them
        if (this.el.hidden) {
            this.waiting = [];
            return;
        }
        let budget = PICTURES_PER_FRAME;
        while (this.waiting.length && budget > 0) {
            const w = this.waiting.shift();
            let bmp = this.host.structureBitmap(w.st, w.scale);
            if (!bmp) {
                budget--;
                bmp = this.host.structureBitmap(w.st, -w.scale);
            }
            if (bmp)
                w.paint(bmp); // one that can't be made is dropped, not tried again
        }
        if (this.waiting.length)
            this.fillLater();
    }
    // ---------------------------------------------------------------- changing tiles
    update(id, patch, label) {
        const d = this.dashboard;
        if (!d)
            return;
        this.host.setDashboard({ ...d, tiles: d.tiles.map((t) => (t.id === id ? { ...t, ...patch } : t)) }, label);
    }
    remove(id = this.picked) {
        const d = this.dashboard;
        if (!d || id === null)
            return;
        this.host.setDashboard({ ...d, tiles: d.tiles.filter((t) => t.id !== id) }, 'Delete tile');
        if (this.picked === id)
            this.pick(null);
    }
    onDown(e, t, el, how) {
        if (!dragPress(e))
            return;
        if (e.target.closest('button, th, input, select')) {
            this.pick(t.id);
            return;
        }
        e.preventDefault();
        this.el.focus({ preventScroll: true });
        this.pick(t.id);
        el.setPointerCapture(e.pointerId);
        this.drag = { id: t.id, how, x0: e.clientX, y0: e.clientY, orig: t, pointer: e.pointerId, moved: false, el, downOn: e.target };
    }
    /** Where a dragged tile would land, in grid squares. */
    dropped(d, e) {
        const dash = this.dashboard;
        const g = this.grid(dash);
        const dx = Math.round((e.clientX - d.x0) / (g.colW + g.gap)), dy = Math.round((e.clientY - d.y0) / (g.rowH + g.gap));
        const o = d.orig;
        if (d.how === 'move')
            return { ...o, x: Math.max(0, Math.min(dash.cols - o.w, o.x + dx)), y: Math.max(0, o.y + dy) };
        return { ...o, w: Math.max(1, Math.min(dash.cols - o.x, o.w + dx)), h: Math.max(1, o.h + dy) };
    }
    onMove(e) {
        const d = this.drag;
        if (!d || e.pointerId !== d.pointer)
            return;
        if (!d.moved && Math.abs(e.clientX - d.x0) + Math.abs(e.clientY - d.y0) < 4)
            return;
        d.moved = true;
        const t = this.dropped(d, e);
        this.place(d.el, t, this.grid(this.dashboard));
        d.el.classList.add('dragging');
        if (d.how === 'size')
            this.host.flash(`${t.w} × ${t.h} grid squares`, 700);
    }
    onUp(e) {
        const d = this.drag;
        if (!d || e.pointerId !== d.pointer)
            return;
        this.drag = null;
        if (!d.moved) {
            // a click, not a drag: on a chart, it picks the part under it
            if (d.downOn instanceof HTMLCanvasElement && d.downOn.classList.contains('dash-pickable'))
                this.clickChart(d.downOn, e);
            return;
        }
        const t = this.dropped(d, e);
        if (t.x !== d.orig.x || t.y !== d.orig.y || t.w !== d.orig.w || t.h !== d.orig.h)
            this.update(d.id, { x: t.x, y: t.y, w: t.w, h: t.h }, d.how === 'move' ? 'Move Tile' : 'Resize Tile');
        else
            this.render();
    }
    onKey(e) {
        const t = this.pickedTile;
        if (!t || e.ctrlKey || e.metaKey || e.altKey) {
            if (this.host.key(e))
                e.preventDefault();
            return;
        }
        const k = e.key;
        if (k === 'Delete' || k === 'Backspace') {
            e.preventDefault();
            this.remove();
            return;
        }
        if (k === 'Escape') {
            e.preventDefault();
            this.pick(null);
            return;
        }
        if (k === 'Enter') {
            e.preventDefault();
            this.host.open(t);
            return;
        }
        const arrows = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
        if (arrows[k]) {
            e.preventDefault();
            const [dx, dy] = arrows[k];
            const dash = this.dashboard;
            if (e.shiftKey)
                this.update(t.id, { w: Math.max(1, Math.min(dash.cols - t.x, t.w + dx)), h: Math.max(1, t.h + dy) }, 'Resize Tile');
            else
                this.update(t.id, { x: Math.max(0, Math.min(dash.cols - t.w, t.x + dx)), y: Math.max(0, t.y + dy) }, 'Move Tile');
        }
    }
}
