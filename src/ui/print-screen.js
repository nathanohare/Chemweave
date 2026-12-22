// File > Print (Ctrl+P) and Print Preview: one screen over the whole window, as Word's and Excel's
// Print page, with the choices down the left and the pages as they will print on the right. The
// preview is made by the same steps as the printout (the mode's pages, the pages picked, laid out
// on the paper, the colors and the pictures), so what it shows is what prints.
import { invoke, isTauri } from '@tauri-apps/api/core';
import { addInfo } from './info-tip';
import { PAPERS, defaultPaper } from '../print-layout';
import { cleanOptions, layOutSheets, pickPages, sheetLayout } from '../print-job';
import { recolorMarkup } from '../print-color';
import { forgetPictures, picturesForPrint } from './print-pictures';
import { DEFAULT_MARGINS, SHEET_PAPERS } from '../sheet/page-setup';
const STORE = 'ci-print-';
const onWindowsApp = () => isTauri() && /Windows/.test(navigator.userAgent);
/** The choices last used in a mode (kept in the app's storage). */
function stored(mode) {
    let raw = null;
    try {
        raw = JSON.parse(localStorage.getItem(STORE + mode) ?? 'null');
    }
    catch { /* none kept */ }
    return cleanOptions(mode, raw);
}
function store(mode, o) {
    const { range: _r, which: _w, copies: _c, parity: _p, ...keep } = o;
    try {
        localStorage.setItem(STORE + mode, JSON.stringify(keep));
    }
    catch { /* not kept */ }
}
/** Whether odd and even count slides (a slide's own number), not the pages printed (handouts, the outline). */
const bySlide = (o) => o.slideLayout === '1' || o.slideLayout === 'notes';
/** The sheets as they print: the pages picked, on the paper, in the colors chosen (pictures apart). */
export function sheetsOf(job, o, src) {
    let pages = job.pages;
    // (slides were picked when the pages were made; a sheet's choices are its own page setup)
    if (!src.slides) {
        // (what is selected was made by itself: all its pages)
        const got = pickPages(pages.length, o, job.current ?? 0);
        if ('error' in got)
            return got;
        pages = got.pages.map((i) => job.pages[i]);
    }
    else if (o.parity !== 'all' && !bySlide(o)) {
        pages = pages.filter((_p, i) => (i % 2 === 0) === (o.parity === 'odd'));
    }
    if (!pages.length)
        return { error: 'There are no pages to print with these choices.' };
    const layout = src.sheet ? { ...sheetLayout({ ...o, paper: 'setup', margins: 'none', scaling: 'fit', orientation: 'auto' }), paper: null } : { ...sheetLayout(o, job.setupPaper), ownMargins: job.ownMargins };
    const out = layOutSheets(pages, layout);
    return { ...out, pages: out.pages.map((p) => recolorMarkup(p, o.color)), layout: src.sheet ? null : layout };
}
let open = null;
/** Open the Print screen for `src` (replacing one already open). */
export function openPrintScreen(src, host) {
    open?.close();
    open = new PrintScreen(src, host);
    return open;
}
export class PrintScreen {
    src;
    host;
    el;
    o;
    /** The choices to keep for the mode: those last used, and those changed here (not the ones the file brought). */
    kept;
    /** The pages are being made for the printer. */
    busy = false;
    /** The page shown, with its pictures made, so zooming and resizing don't make them again. */
    shown = null;
    side;
    view;
    stage;
    status;
    pageNo;
    pageCount;
    zoom;
    showMargins;
    printBtn;
    printers = null;
    printer = '';
    /** The pages made, for the choices they were made for (makeKey). */
    made = null;
    sheets = null;
    at = 0;
    gen = 0;
    timer = 0;
    error = '';
    drag = null;
    constructor(src, host) {
        this.src = src;
        this.host = host;
        this.kept = stored(src.mode);
        this.o = { ...this.kept, ...src.fileOptions };
        this.el = document.createElement('dialog');
        this.el.className = 'print-screen';
        this.el.setAttribute('aria-label', 'Print');
        this.el.dataset.outsideClick = 'keep';
        this.side = document.createElement('div');
        this.side.className = 'ps-side';
        this.view = document.createElement('div');
        this.view.className = 'ps-view';
        // the preview's bar: page X of N, zoom, Show Margins, and what is being made
        const bar = document.createElement('div');
        bar.className = 'ps-bar';
        const prev = this.iconButton('Previous Page', '<path d="M10 3.5 5.5 8l4.5 4.5"/>', () => this.go(this.at - 1));
        const next = this.iconButton('Next Page', '<path d="M6 3.5 10.5 8 6 12.5"/>', () => this.go(this.at + 1));
        this.pageNo = document.createElement('input');
        this.pageNo.type = 'number';
        this.pageNo.min = '1';
        this.pageNo.className = 'ps-page-no';
        this.pageNo.setAttribute('aria-label', 'Page');
        this.pageNo.addEventListener('change', () => this.go(Math.round(Number(this.pageNo.value)) - 1));
        this.pageCount = document.createElement('span');
        this.pageCount.className = 'ps-count';
        this.zoom = document.createElement('select');
        this.zoom.setAttribute('aria-label', 'Zoom');
        for (const [v, t] of [['page', 'Fit Page'], ['width', 'Fit Width'], ['0.5', '50%'], ['0.75', '75%'], ['1', '100%'], ['1.5', '150%'], ['2', '200%']])
            this.zoom.append(new Option(t, v));
        this.zoom.addEventListener('change', () => this.drawPage());
        const marg = document.createElement('label');
        marg.className = 'ps-check';
        this.showMargins = document.createElement('input');
        this.showMargins.type = 'checkbox';
        this.showMargins.addEventListener('change', () => this.drawPage());
        marg.append(this.showMargins, ' Show Margins');
        this.status = document.createElement('span');
        this.status.className = 'ps-status';
        this.status.setAttribute('role', 'status');
        bar.append(prev, this.pageNo, this.pageCount, next, this.zoom, marg, this.status);
        this.stage = document.createElement('div');
        this.stage.className = 'ps-stage';
        this.stage.tabIndex = 0;
        this.stage.setAttribute('aria-label', 'Preview');
        this.view.append(bar, this.stage);
        this.printBtn = document.createElement('button');
        this.el.append(this.side, this.view);
        this.el.addEventListener('keydown', (e) => this.key(e));
        this.el.addEventListener('close', () => { if (open === this)
            open = null; this.el.remove(); forgetPictures(); });
        new ResizeObserver(() => this.drawPage()).observe(this.stage);
        this.stage.addEventListener('pointermove', (e) => this.dragMove(e));
        this.stage.addEventListener('pointerup', () => this.dragEnd());
        this.stage.addEventListener('pointercancel', () => this.dragEnd());
        this.buildSide();
        const d = this.el;
        document.body.append(d);
        this.el.showModal();
        this.printBtn.focus();
        if (onWindowsApp()) {
            void invoke('printers').then((p) => {
                if (!this.el.open)
                    return;
                this.printers = p.names.length ? p : null;
                const onPrint = document.activeElement === this.printBtn;
                this.buildSide();
                if (onPrint)
                    this.printBtn.focus();
            }).catch(() => { });
        }
        this.update();
    }
    close() {
        if (this.el.open)
            this.el.close();
    }
    // ------------------------------------------------------------------ the choices
    iconButton(label, path, fn) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ps-icon';
        b.title = label;
        b.setAttribute('aria-label', label);
        b.innerHTML = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
        b.addEventListener('click', fn);
        return b;
    }
    head(text, info) {
        const h = document.createElement('h3');
        h.className = 'ps-head';
        h.textContent = text;
        if (info)
            addInfo(h, info);
        return h;
    }
    /** A choice from a list, set into the options (`set`) or acted on at once. */
    select(label, value, options, set, info) {
        const row = document.createElement('label');
        row.className = 'ps-row';
        const name = document.createElement('span');
        name.className = 'ps-name';
        name.textContent = label;
        if (info)
            addInfo(name, info);
        const s = document.createElement('select');
        for (const [v, t] of options)
            s.append(new Option(t, v));
        s.value = value;
        if (s.selectedIndex < 0)
            s.selectedIndex = 0;
        s.addEventListener('change', () => set(s.value));
        row.append(name, s);
        return row;
    }
    check(label, on, set, info) {
        const row = document.createElement('label');
        row.className = 'ps-row ps-check';
        const c = document.createElement('input');
        c.type = 'checkbox';
        c.checked = on;
        c.addEventListener('change', () => set(c.checked));
        const name = document.createElement('span');
        name.textContent = label;
        if (info)
            addInfo(name, info);
        row.append(c, name);
        return row;
    }
    numberField(label, value, attrs, set) {
        const row = document.createElement('label');
        row.className = 'ps-row';
        const name = document.createElement('span');
        name.className = 'ps-name';
        name.textContent = label;
        const box = document.createElement('span');
        box.className = 'ps-num';
        const i = document.createElement('input');
        i.type = 'number';
        i.min = String(attrs.min);
        i.max = String(attrs.max);
        i.step = String(attrs.step);
        i.value = String(value);
        i.addEventListener('change', () => {
            const v = Number(i.value);
            if (!Number.isFinite(v)) {
                i.value = String(value);
                return;
            }
            const c = Math.min(attrs.max, Math.max(attrs.min, v));
            i.value = String(c);
            set(c);
        });
        box.append(i);
        if (attrs.unit)
            box.append(` ${attrs.unit}`);
        row.append(name, box);
        return row;
    }
    /** Change a choice: kept for next time, and the preview made again. */
    change(patch, rebuild = false) {
        Object.assign(this.o, patch);
        Object.assign(this.kept, patch);
        store(this.src.mode, this.kept);
        if (rebuild)
            this.buildSide();
        this.update();
    }
    link(label, fn) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ps-link';
        b.textContent = label;
        b.addEventListener('click', fn);
        return b;
    }
    buildSide() {
        const o = this.o, src = this.src, mode = src.mode;
        const focusedName = document.activeElement?.closest('.ps-row')?.querySelector('.ps-name')?.textContent ?? null;
        const els = [];
        // title, Print and Copies (Word's Print page has them at the top)
        const top = document.createElement('div');
        top.className = 'ps-top';
        const back = this.iconButton('Close Print', '<path d="M13 8H3.5M7.5 4 3.5 8l4 4"/>', () => this.close());
        back.classList.add('ps-back');
        const title = document.createElement('h2');
        title.textContent = 'Print';
        top.append(back, title);
        els.push(top);
        const act = document.createElement('div');
        act.className = 'ps-act';
        this.printBtn = document.createElement('button');
        this.printBtn.type = 'button';
        this.printBtn.className = 'primary ps-print';
        this.printBtn.disabled = this.busy || !!this.error;
        const win = !!this.printers;
        this.printBtn.textContent = win ? 'Print' : 'Print…';
        this.printBtn.addEventListener('click', () => void this.print());
        act.append(this.printBtn);
        if (win) {
            const copies = this.numberField('Copies', o.copies, { min: 1, max: 999, step: 1 }, (v) => { this.o.copies = Math.round(v); });
            copies.classList.add('ps-copies');
            // (Ctrl+P with the number just typed prints that many)
            copies.querySelector('input').addEventListener('input', (e) => { const n = Math.round(Number(e.target.value)); if (n >= 1 && n <= 999)
                this.o.copies = n; });
            act.append(copies);
        }
        els.push(act);
        // the printer (where the system's own window asks for it, the "i" by the title says so)
        if (!win)
            addInfo(title, 'The printer, copies and printing on both sides are chosen in the system’s Print window, which opens next. Set its paper to match the paper chosen here, and its scale to 100%.');
        if (win && this.printers) {
            const p = this.printers;
            if (!p.names.includes(this.printer))
                this.printer = p.default && p.names.includes(p.default) ? p.default : p.names[0];
            els.push(this.select('Printer', this.printer, p.names.map((n) => [n, n]), (v) => { this.printer = v; }, 'Microsoft Print to PDF saves the pages as a PDF.'));
        }
        // settings
        els.push(this.head('Settings'));
        const slides = src.slides;
        const unit = slides ? 'Slides' : 'Pages';
        if (src.sheet) {
            els.push(this.select('Print', o.sheetWhat, [
                ['area', src.sheet.hasArea ? 'Print Active Sheet (Print Area)' : 'Print Active Sheet'],
                ...(src.sheet.hasArea ? [['used', 'Ignore Print Area']] : []),
                ['selection', 'Print Selection'],
                ...(src.sheet.sheets > 1 ? [['workbook', 'Print Entire Workbook']] : []),
            ], (v) => this.change({ sheetWhat: v })));
        }
        const selectable = slides ? (slides.selected?.length ?? 0) > 1 : !!src.hasSelection;
        els.push(this.select(unit, o.which, [
            ['all', `Print All ${unit}`],
            ...(src.sheet ? [] : [['current', slides ? 'Print Current Slide' : 'Print Current Page']]),
            ...(selectable ? [['selection', slides ? 'Print Selected Slides' : 'Print Selection']] : []),
            ['custom', 'Custom Print'],
        ], (v) => this.change({ which: v, ...(v === 'current' || v === 'selection' ? { parity: 'all' } : {}) }, true)));
        if (o.which === 'custom') {
            const row = document.createElement('label');
            row.className = 'ps-row';
            const name = document.createElement('span');
            name.className = 'ps-name';
            name.textContent = 'Range';
            addInfo(name, `${unit.slice(0, -1)} numbers and ranges, separated by commas: 1-3, 5, 8- (8- prints from 8 to the end).`);
            const i = document.createElement('input');
            i.type = 'text';
            i.value = o.range;
            i.placeholder = '1-3, 5';
            i.className = 'ps-range';
            i.addEventListener('input', () => { this.o.range = i.value; this.update(); });
            row.append(name, i);
            els.push(row);
        }
        if (o.which !== 'current' && !(mode === 'drawing' && o.which === 'selection')) {
            els.push(this.select('Odd/Even', o.parity, [['all', `Odd and Even ${unit}`], ['odd', `Only Print Odd ${unit}`], ['even', `Only Print Even ${unit}`]], (v) => this.change({ parity: v })));
        }
        // what each mode prints
        if (mode === 'drawing' && src.pageGrid && o.which !== 'selection') {
            els.push(this.select('Layout', o.canvasLayout, [['pages', 'Each Page of the Grid'], ['one', 'Whole Drawing on One Page']], (v) => this.change({ canvasLayout: v }, true)));
            if (o.canvasLayout === 'pages')
                els.push(this.check('Skip Blank Pages', o.skipBlank, (v) => this.change({ skipBlank: v })));
        }
        if (mode === 'slides' && slides) {
            els.push(this.select('Layout', o.slideLayout, [
                ['1', 'Full Page Slides'], ['notes', 'Notes Pages'], ['outline', 'Outline'], ['master', 'Handouts (Handout Master)'],
                ['2', 'Handouts: 2 Slides'], ['3', 'Handouts: 3 Slides'], ['4', 'Handouts: 4 Slides'], ['6', 'Handouts: 6 Slides'], ['9', 'Handouts: 9 Slides'],
            ], (v) => {
                // (frames start on for handouts and off for the rest, as in PowerPoint)
                const hand = (x) => !['1', 'notes', 'outline'].includes(x);
                this.change({ slideLayout: v, ...(hand(v) !== hand(this.o.slideLayout) ? { frame: hand(v) } : {}) }, true);
            }, 'Notes pages are laid out by the Notes Master, and handouts take their header and footer from Insert ▸ Header & Footer ▸ Notes and Handouts.'));
            if (o.slideLayout !== 'notes' && o.slideLayout !== 'outline')
                els.push(this.check('Frame Slides', o.frame, (v) => this.change({ frame: v })));
            if (slides.hidden)
                els.push(this.check('Print Hidden Slides', o.hiddenSlides, (v) => this.change({ hiddenSlides: v })));
            if (o.slideLayout === '1' || o.slideLayout === 'notes')
                els.push(this.check('Print Comments', o.markup, (v) => this.change({ markup: v }), slides.comments ? 'A page listing a slide’s comments follows each slide that has them.' : 'There are no comments in this presentation.'));
        }
        if (mode === 'document') {
            els.push(this.check('Print Markup', o.markup, (v) => this.change({ markup: v }), src.hasChanges ? 'On: tracked changes print marked, as Review ▸ All Markup shows them. Off: the document prints as it would be with every change accepted.' : 'There are no tracked changes in this document.'));
        }
        if (src.sheet) {
            const ps = src.sheet.setup();
            els.push(this.check('Gridlines', !!ps?.gridlines, (v) => { src.sheet.set('Print Gridlines', { gridlines: v || undefined }); this.remake(); }, 'Prints the lines between cells. Cell borders always print.'));
            els.push(this.check('Row and Column Headings', !!ps?.headings, (v) => { src.sheet.set('Print Headings', { headings: v || undefined }); this.remake(); }));
            els.push(this.link('Print Titles…', () => void src.sheet.titles().then(() => this.remake())));
        }
        // two-sided, collated (the printer's own: only where it is asked here)
        if (win) {
            els.push(this.select('Sides', o.duplex, [['one', 'Print One Sided'], ['long', 'Print on Both Sides (Flip on Long Edge)'], ['short', 'Print on Both Sides (Flip on Short Edge)']], (v) => this.change({ duplex: v }), 'Both sides only where the printer can print on both sides.'));
            els.push(this.select('Collation', o.collate ? 'on' : 'off', [['on', 'Collated (1,2,3 1,2,3)'], ['off', 'Uncollated (1,1 2,2 3,3)']], (v) => this.change({ collate: v === 'on' })));
        }
        // color and pictures
        els.push(this.select('Color', o.color, [['color', 'Color'], ['gray', 'Grayscale'], ['bw', 'Pure Black and White']], (v) => this.change({ color: v }), 'Pure Black and White prints text and lines black, dark fills black and light fills white; a fill with words on it prints white with an outline. Pictures print in gray in Grayscale and Pure Black and White.'));
        els.push(this.select('Picture Quality', String(o.pictureDpi), [['300', '300 dpi'], ['600', '600 dpi'], ['1200', '1200 dpi']], (v) => this.change({ pictureDpi: Number(v) }), 'The most dots per inch a picture prints at: one with more is made smaller to this before printing, which keeps the printout quick. Drawings, text and lines always print sharp.'));
        // the paper
        els.push(this.head('Paper', src.sheet ? 'These change the active sheet’s page setup (each one undone in one step) and are saved with the workbook. With Print Entire Workbook, the other sheets keep their own.' : mode === 'document' ? 'The document’s own paper and margins are in Page Setup…; Paper here scales its pages to another paper.' : undefined));
        if (src.sheet) {
            const sc = src.sheet, ps = sc.setup();
            els.push(this.select('Orientation', ps?.orientation ?? 'portrait', [['portrait', 'Portrait Orientation'], ['landscape', 'Landscape Orientation']], (v) => { sc.set('Orientation', { orientation: v === 'landscape' ? 'landscape' : undefined }); this.remake(true); }));
            els.push(this.select('Paper', ps?.paper ?? defaultPaper(navigator.language), Object.keys(SHEET_PAPERS).map((k) => [k, SHEET_PAPERS[k].name]), (v) => { sc.set('Paper Size', { paper: v }); this.remake(true); }));
            const mp = sc.marginPreset();
            els.push(this.select('Margins', mp ?? 'custom', [['normal', 'Normal Margins'], ['wide', 'Wide Margins'], ['narrow', 'Narrow Margins'], ['custom', 'Custom Margins…']], (v) => {
                if (v === 'custom')
                    void sc.customMargins().then(() => this.remake(true));
                else {
                    sc.margins(v);
                    this.remake(true);
                }
            }));
            const sn = sc.scalingNow();
            els.push(this.select('Scaling', sn ?? 'custom', [['none', 'No Scaling'], ['page', 'Fit Sheet on One Page'], ['columns', 'Fit All Columns on One Page'], ['rows', 'Fit All Rows on One Page'], ['custom', 'Custom Scaling…']], (v) => {
                if (v === 'custom')
                    void sc.customScaling().then(() => this.remake(true));
                else {
                    sc.scaling(v);
                    this.remake(true);
                }
            }));
        }
        else {
            const setupName = mode === 'drawing' ? 'As Set Up' : mode === 'document' ? 'No Scaling (As Set Up)' : 'As Set Up';
            els.push(this.select('Paper', o.paper, [['setup', setupName], ...Object.entries(PAPERS).map(([k, p]) => [k, p.name])], (v) => this.change({ paper: v })));
            els.push(this.select('Orientation', o.orientation, [['auto', 'Automatic'], ['portrait', 'Portrait Orientation'], ['landscape', 'Landscape Orientation']], (v) => this.change({ orientation: v }), 'Automatic turns the paper when the pages fit it better on their side.'));
            els.push(this.select('Margins', o.margins, [['none', 'No Margins'], ['narrow', 'Narrow Margins (0.25 in)'], ['normal', 'Normal Margins (0.5 in)'], ['wide', 'Wide Margins (1 in)'], ['custom', 'Custom Margins']], (v) => this.change({ margins: v }, true), mode === 'drawing' ? undefined : 'Space round the pages on the paper, besides the margins the pages have of their own.'));
            if (o.margins === 'custom') {
                const grid = document.createElement('div');
                grid.className = 'ps-margins';
                for (const edge of ['top', 'bottom', 'left', 'right']) {
                    grid.append(this.numberField(`${edge[0].toUpperCase() + edge.slice(1)} (in)`, o.marginIn[edge], { min: 0, max: 5, step: 0.05 }, (v) => this.change({ marginIn: { ...this.o.marginIn, [edge]: v } })));
                }
                els.push(grid);
            }
            els.push(this.select('Scaling', o.scaling, [['actual', 'Actual Size'], ['fit', 'Fit to Paper'], ['custom', 'Custom Scaling']], (v) => this.change({ scaling: v }, true), 'Actual Size prints at 100%, made smaller only when the page would not fit the paper.'));
            if (o.scaling === 'custom')
                els.push(this.numberField('Scale', o.scalePct, { min: 10, max: 400, step: 5, unit: '%' }, (v) => this.change({ scalePct: Math.round(v) })));
        }
        els.push(this.select('Pages per Sheet', String(o.perSheet), [['1', '1 Page per Sheet'], ['2', '2 Pages per Sheet'], ['4', '4 Pages per Sheet'], ['6', '6 Pages per Sheet'], ['9', '9 Pages per Sheet'], ['16', '16 Pages per Sheet']], (v) => this.change({ perSheet: Number(v) })));
        if (src.pageSetup) {
            els.push(this.link('Page Setup…', () => {
                if (src.pageSetupLeaves) {
                    this.close();
                    void src.pageSetup();
                    return;
                }
                void Promise.resolve(src.pageSetup()).then(() => this.remake(true));
            }));
        }
        this.side.replaceChildren(...els);
        // (the choice that was in use keeps the keys when the column is drawn again)
        if (focusedName) {
            const again = [...this.side.querySelectorAll('.ps-row')].find((r) => r.querySelector('.ps-name')?.textContent === focusedName);
            again?.querySelector('select, input')?.focus();
        }
    }
    // ------------------------------------------------------------------ the pages
    /** The sheet's page setup changed: its pages made again. */
    remake(rebuild = false) {
        this.made = null;
        if (rebuild)
            this.buildSide();
        this.update();
    }
    /** Make the preview again, soon (typing a range, several quick changes: once). */
    update() {
        clearTimeout(this.timer);
        this.timer = window.setTimeout(() => void this.refresh(), 60);
    }
    /** The slides the choices pick (0-based), or what is wrong with the range typed. */
    pickedSlides() {
        const s = this.src.slides;
        const odd = bySlide(this.o) ? this.o.parity : 'all';
        if (this.o.which === 'selection')
            return (s.selected ?? []).filter((i) => odd === 'all' || (i % 2 === 0) === (odd === 'odd'));
        const got = pickPages(s.count, { ...this.o, parity: odd }, s.current, 'slide');
        if ('error' in got)
            return got;
        return got.pages;
    }
    async job() {
        const o = this.o;
        let slides;
        if (this.src.slides) {
            const got = this.pickedSlides();
            if (!Array.isArray(got))
                return got;
            slides = got;
        }
        const key = `${this.src.makeKey(o)}|${slides?.join(',') ?? ''}`;
        if (this.made?.key === key)
            return this.made.job;
        const job = await this.src.make(o, slides);
        if ('error' in job)
            return job;
        this.made = { key, job };
        return job;
    }
    async refresh() {
        const g = ++this.gen;
        this.status.textContent = 'Making the pages…';
        let job;
        try {
            job = await this.job();
        }
        catch (e) {
            job = { error: `The pages could not be made: ${e instanceof Error ? e.message : String(e)}` };
        }
        if (g !== this.gen || !this.el.open)
            return;
        const sheets = 'error' in job ? job : sheetsOf(job, this.o, this.src);
        if ('error' in sheets) {
            this.error = sheets.error;
            this.sheets = null;
            this.status.textContent = '';
            this.printBtn.disabled = true;
            this.drawPage();
            return;
        }
        this.error = '';
        const first = !this.sheets;
        this.sheets = sheets;
        this.printBtn.disabled = this.busy;
        if (first && 'current' in job && job.current !== undefined && !this.src.slides && this.o.which === 'all' && this.o.perSheet === 1)
            this.at = job.current;
        this.at = Math.max(0, Math.min(this.at, sheets.pages.length - 1));
        const pct = Math.round(sheets.scale * 100);
        this.status.textContent = [pct !== 100 && !this.src.sheet ? `Printed at ${pct}%` : '', 'note' in job && job.note ? job.note : ''].filter(Boolean).join('; ');
        await this.drawPage();
    }
    go(i) {
        if (!this.sheets)
            return;
        this.at = Math.max(0, Math.min(this.sheets.pages.length - 1, Number.isNaN(i) ? 0 : i));
        void this.drawPage();
    }
    async drawPage() {
        const s = this.sheets;
        const n = s?.pages.length ?? 0;
        this.pageNo.max = String(Math.max(1, n));
        this.pageNo.value = n ? String(this.at + 1) : '';
        this.pageNo.disabled = n < 2;
        this.pageCount.textContent = `of ${n}`;
        if (!s) {
            const msg = document.createElement('p');
            msg.className = 'ps-empty';
            msg.textContent = this.error || 'Making the pages…';
            this.stage.replaceChildren(msg);
            return;
        }
        const g = this.gen;
        const at = this.at;
        const html = s.pages[at];
        // (which pages are picked: Odd Pages puts another page in the same place)
        const pick = JSON.stringify([this.o.which, this.o.range, this.o.parity, this.o.perSheet, this.o.slideLayout]);
        const turned = this.shown?.at !== at || this.shown.pick !== pick;
        if (this.shown?.sheets !== s || this.shown.at !== at) {
            const [made] = await picturesForPrint([html], s.w, s.h, this.o.pictureDpi, this.o.color);
            if (g !== this.gen || at !== this.at || s !== this.sheets || !this.el.open)
                return;
            this.shown = { sheets: s, at, pick, html: made };
        }
        const shown = this.shown.html;
        // the page at the zoom asked for (1 pt = 4/3 CSS px)
        // (clientWidth and clientHeight: inside the scroll bar, whose room is always kept, so Fit Width never scrolls sideways)
        const { clientWidth: width, clientHeight: height } = this.stage;
        const pw = s.w * 4 / 3, ph = s.h * 4 / 3, pad = 24;
        const z = this.zoom.value;
        const k = z === 'page' ? Math.max(0.05, Math.min((width - pad * 2) / pw, (height - pad * 2) / ph))
            : z === 'width' ? Math.max(0.05, (width - pad * 2) / pw) : Number(z);
        const frame = document.createElement('div');
        frame.className = 'ps-frame';
        frame.style.width = `${pw * k}px`;
        frame.style.height = `${ph * k}px`;
        const page = document.createElement('div');
        page.className = 'print-page ps-paper';
        page.style.width = `${s.w}pt`;
        page.style.height = `${s.h}pt`;
        page.style.transform = `scale(${k})`;
        page.innerHTML = shown;
        frame.append(page);
        const margins = s.layout?.margins ?? this.sheetMargins();
        if (this.showMargins.checked && margins)
            frame.append(...this.marginLines(margins, s.w, s.h, k));
        this.stage.replaceChildren(frame);
        // (another page starts at its top; a changed setting keeps the place)
        if (turned)
            this.stage.scrollTo?.(0, 0);
    }
    /** A sheet's own margins in points, where they can be shown: one page of the active sheet to a piece of paper. */
    sheetMargins() {
        if (!this.src.sheet || this.o.perSheet !== 1 || this.o.sheetWhat === 'workbook')
            return null;
        const m = this.src.sheet.setup()?.margins ?? DEFAULT_MARGINS;
        return { top: m.top * 72, right: m.right * 72, bottom: m.bottom * 72, left: m.left * 72 };
    }
    /** The margins as lines on the page, each dragged to set Custom Margins. */
    marginLines(m, w, h, k) {
        const px = (v) => v * 4 / 3 * k;
        const out = [];
        for (const edge of ['top', 'right', 'bottom', 'left']) {
            const line = document.createElement('div');
            line.className = `ps-margin ps-margin-${edge}`;
            const across = edge === 'top' || edge === 'bottom';
            const at = edge === 'top' ? m.top : edge === 'bottom' ? h - m.bottom : edge === 'left' ? m.left : w - m.right;
            if (across)
                line.style.top = `${px(at)}px`;
            else
                line.style.left = `${px(at)}px`;
            line.title = `${edge[0].toUpperCase() + edge.slice(1)} margin: ${+(m[edge] / 72).toFixed(2)} in (drag to change)`;
            line.addEventListener('pointerdown', (e) => {
                e.preventDefault();
                this.stage.setPointerCapture(e.pointerId);
                this.drag = { edge, k, start: across ? e.clientY : e.clientX, was: m[edge] / 72, now: m[edge] / 72, line, size: across ? h : w };
            });
            out.push(line);
        }
        return out;
    }
    dragMove(e) {
        const d = this.drag;
        if (!d)
            return;
        const along = d.edge === 'top' || d.edge === 'bottom' ? e.clientY : e.clientX;
        const moved = (along - d.start) / (96 * d.k) * (d.edge === 'bottom' || d.edge === 'right' ? -1 : 1);
        const v = Math.round(Math.min(5, Math.max(0, d.was + moved)) * 20) / 20;
        // (a sheet's margins are its page setup: the line follows the pointer, and letting go sets it in one step)
        if (this.src.sheet) {
            d.now = v;
            const at = (d.edge === 'bottom' || d.edge === 'right' ? d.size - v * 72 : v * 72) * 4 / 3 * d.k;
            d.line.style[d.edge === 'top' || d.edge === 'bottom' ? 'top' : 'left'] = `${at}px`;
            return;
        }
        const sides = this.o.margins === 'custom' ? this.o.marginIn : (() => { const s = sheetLayout(this.o).margins; return { top: s.top / 72, right: s.right / 72, bottom: s.bottom / 72, left: s.left / 72 }; })();
        if (this.o.margins === 'custom' && sides[d.edge] === v)
            return;
        const rebuild = this.o.margins !== 'custom';
        this.change({ margins: 'custom', marginIn: { ...sides, [d.edge]: v } }, rebuild);
    }
    dragEnd() {
        if (!this.drag)
            return;
        const d = this.drag, sc = this.src.sheet;
        this.drag = null;
        if (sc) {
            if (d.now !== d.was) {
                sc.set('Margins', { margins: { ...(sc.setup()?.margins ?? DEFAULT_MARGINS), [d.edge]: d.now } });
                this.remake(true);
            }
            return;
        }
        this.buildSide();
    }
    key(e) {
        if (e.key === 'Escape') {
            e.preventDefault();
            this.close();
            return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
            e.preventDefault();
            void this.print();
            return;
        }
        const t = e.target;
        if (t.matches('input, select, textarea'))
            return;
        if (e.key === 'PageDown' || (e.key === 'ArrowRight' && t === this.stage)) {
            e.preventDefault();
            this.go(this.at + 1);
        }
        else if (e.key === 'PageUp' || (e.key === 'ArrowLeft' && t === this.stage)) {
            e.preventDefault();
            this.go(this.at - 1);
        }
        else if (e.key === 'Home' && t === this.stage) {
            e.preventDefault();
            this.go(0);
        }
        else if (e.key === 'End' && t === this.stage) {
            e.preventDefault();
            this.go(Infinity);
        }
    }
    // ------------------------------------------------------------------ printing
    async print() {
        if (this.printBtn.disabled || this.busy)
            return;
        this.busy = true;
        this.printBtn.disabled = true;
        // (the choices as they are now: one changed while the pages are made is for the next printout)
        const o = { ...this.o, marginIn: { ...this.o.marginIn } };
        try {
            let job;
            try {
                job = await this.job();
            }
            catch (e) {
                job = { error: `The pages could not be made: ${e instanceof Error ? e.message : String(e)}` };
            }
            // (closed meanwhile, with Escape or the back arrow: nothing prints)
            if (!this.el.open)
                return;
            const sheets = 'error' in job ? job : sheetsOf(job, o, this.src);
            if ('error' in sheets) {
                this.host.flash(sheets.error, 6000);
                return;
            }
            this.status.textContent = 'Getting the pictures ready…';
            const pages = await picturesForPrint(sheets.pages, sheets.w, sheets.h, o.pictureDpi, o.color);
            if (!this.el.open)
                return;
            const device = { copies: Math.max(1, Math.min(999, Math.round(o.copies) || 1)), collate: o.collate, duplex: o.duplex, color: o.color === 'color' ? 'color' : 'gray', ...(this.printers ? { printer: this.printer } : {}) };
            this.src.keep?.(o);
            this.close();
            await this.host.print({ pages, w: sheets.w, h: sheets.h }, device);
        }
        finally {
            this.busy = false;
            this.printBtn.disabled = !!this.error;
        }
    }
}
