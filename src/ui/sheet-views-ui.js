// The View tab's Workbook Views and Show groups in Sheet mode: Normal, Page Break Preview and Page
// Layout; gridlines, headings and the formula bar shown or hidden; and Custom Views.
import { ToolWindow } from './tool-window';
import { askConfirm } from './confirm';
import { captureView, applyView } from '../sheet/views';
/** Whether the formula bar shows (a setting kept between sessions, as in Excel). */
export { formulaBarPrefs } from './mode-prefs';
import { formulaBarPrefs } from './mode-prefs';
export class SheetViews {
    host;
    constructor(host) {
        this.host = host;
    }
    get view() { return this.host.view; }
    /** Change the sheet's view settings (kept with the sheet, and undoable as Excel saves them). */
    set(label, patch) {
        this.host.edit(label, (s) => {
            const o = { ...s.viewOpts, ...patch };
            for (const k of Object.keys(o))
                if (o[k] === undefined)
                    delete o[k];
            s.setViewOpts(Object.keys(o).length ? o : null);
        });
        this.view.focus();
    }
    layout(which) {
        const s = this.view.sheet;
        if (!s || s.dashboard)
            return;
        const cur = s.viewOpts?.layout ?? 'normal';
        if (cur === which)
            return;
        this.set(which === 'normal' ? 'Normal View' : which === 'pageLayout' ? 'Page Layout View' : 'Page Break Preview', { layout: which === 'normal' ? undefined : which });
        if (which === 'pageLayout' && (s.frozen.rows || s.frozen.cols))
            this.host.flash('Frozen panes are not shown in Page Layout view; they return in Normal view.');
    }
    toggle(what) {
        const s = this.view.sheet;
        if (!s)
            return;
        const shown = s.viewOpts?.[what] !== false;
        this.set(what === 'gridlines' ? (shown ? 'Hide gridlines' : 'Show gridlines') : (shown ? 'Hide headings' : 'Show headings'), { [what]: shown ? false : undefined });
    }
    toggleFormulaBar() {
        formulaBarPrefs.shown = !formulaBarPrefs.shown;
        formulaBarPrefs.changed?.();
        this.host.formulaBar();
    }
    /** View > Custom Views: the saved views, to show, add or delete. */
    customViews() {
        const wb = this.view.wb, s = this.view.sheet;
        if (!wb || !s)
            return;
        const w = new ToolWindow('Custom Views', 'custom-views');
        const list = document.createElement('select');
        list.size = 8;
        list.className = 'cv-list';
        list.setAttribute('aria-label', 'Views');
        const fill = () => {
            list.replaceChildren(...wb.customViews.map((v, i) => new Option(v.name, String(i))));
            if (wb.customViews.length)
                list.selectedIndex = 0;
            show.disabled = del.disabled = !wb.customViews.length;
        };
        w.body.append(list);
        w.info('A view saves the visible sheet and view mode (Normal, Page Layout, Page Break Preview), and optionally hidden rows and columns, filters and print settings.');
        const show = w.button('Show', () => {
            const v = wb.customViews[list.selectedIndex];
            if (!v)
                return;
            let to;
            let active = new Map();
            this.host.edit(`Show View: ${v.name}`, () => { ({ sheet: to, active } = applyView(wb, v)); });
            w.close();
            if (to)
                this.view.goSheet(wb.sheets.indexOf(to));
            const a = active.get(this.view.sheet);
            if (a)
                this.view.selectCell(a[0], a[1]);
            this.view.refresh();
            this.view.focus();
        }, 'primary');
        list.addEventListener('dblclick', () => show.click());
        w.button('Add…', () => { w.close(); this.addView(); });
        let asking = false;
        const del = w.button('Delete', () => void (async () => {
            const v = wb.customViews[list.selectedIndex];
            if (!v || asking)
                return;
            asking = true;
            const yes = await askConfirm(`Delete the view "${v.name}"?`, 'Delete');
            asking = false;
            if (!yes)
                return;
            // (another file may be showing by the time the answer comes)
            if (this.view.wb !== wb || !wb.customViews.includes(v))
                return;
            this.host.edit('Delete View', () => wb.setCustomViews(wb.customViews.filter((x) => x !== v)));
            fill();
        })());
        w.button('Close', () => w.close());
        fill();
        w.show();
        list.focus();
    }
    addView() {
        const wb = this.view.wb;
        if (!wb)
            return;
        const w = new ToolWindow('Add View');
        const name = w.text('Name', '');
        const g = w.group('Include in view');
        const print = w.check('Print settings', true, g);
        const hidden = w.check('Hidden rows, columns and filter settings', true, g);
        w.actions('Save View', async () => {
            const n = name.value.trim();
            if (!n)
                return 'Give the view a name.';
            const was = wb.customViews.find((v) => v.name.toLowerCase() === n.toLowerCase());
            if (was && !await askConfirm(`A view named "${was.name}" exists. Replace it?`, 'Replace'))
                return false;
            // (another file may be showing by the time the answer comes)
            if (this.view.wb !== wb || (was && !wb.customViews.includes(was)))
                return undefined;
            const active = this.view.sheet;
            const v = captureView(wb, n, {
                printSettings: print.checked, hiddenAndFilters: hidden.checked,
                // the active cell of the sheet showing (others keep theirs)
                active: (s) => (s === active ? [this.view.sel.active.r, this.view.sel.active.c] : undefined),
            }, was?.guid);
            this.host.edit('Add View', () => wb.setCustomViews(was ? wb.customViews.map((x) => (x === was ? v : x)) : [...wb.customViews, v]));
            this.host.flash(`Saved the view "${n}". View ▸ Custom Views shows it again.`);
            return undefined;
        });
        w.show();
    }
}
