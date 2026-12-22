// The View tab's settings kept with each sheet (Normal, Page Layout or Page Break Preview; gridlines
// and headings shown or hidden) and Custom Views: named snapshots of how the workbook was being
// looked at (which sheet, the zoom, hidden rows and columns, the filter, print settings), to go
// back to in one step. Saved to Excel as its own sheet views and custom views.
/** A new id in Excel's form. */
export function newGuid() {
    const hex = (n) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16).toUpperCase()).join('');
    return `{${hex(8)}-${hex(4)}-${hex(4)}-${hex(4)}-${hex(12)}}`;
}
/** How the workbook is being looked at now, as a custom view. */
export function captureView(wb, name, opts, guid = newGuid()) {
    return {
        name, guid, activeSheet: wb.sheet.name, printSettings: opts.printSettings, hiddenAndFilters: opts.hiddenAndFilters,
        sheets: wb.sheets.filter((s) => !s.dashboard).map((s) => ({
            sheet: s.name,
            hiddenRows: opts.hiddenAndFilters ? [...s.hiddenRows.keys()].sort((a, b) => a - b) : [],
            hiddenCols: opts.hiddenAndFilters ? [...s.hiddenCols.keys()].sort((a, b) => a - b) : [],
            view: s.viewOpts ? { ...s.viewOpts } : null,
            ...(opts.hiddenAndFilters ? { filter: s.filter ? JSON.parse(JSON.stringify(s.filter)) : null } : {}),
            ...(opts.printSettings ? { pageSetup: s.pageSetup ? JSON.parse(JSON.stringify(s.pageSetup)) : null } : {}),
            ...(opts.active?.(s) ? { active: opts.active(s) } : {}),
        })),
    };
}
/** Put a custom view back (inside an edit). Returns the sheet to show, and the active cell of each sheet. */
export function applyView(wb, v) {
    const active = new Map();
    for (const sv of v.sheets) {
        const s = wb.sheetNamed(sv.sheet);
        if (!s)
            continue;
        s.setViewOpts(sv.view ? { ...sv.view } : null);
        if (v.hiddenAndFilters) {
            if (sv.filter !== undefined)
                s.restoreFilter(sv.filter ? JSON.parse(JSON.stringify(sv.filter)) : null);
            const rows = new Set(sv.hiddenRows), cols = new Set(sv.hiddenCols);
            for (const r of [...s.hiddenRows.keys()])
                if (!rows.has(r))
                    s.setRowHidden(r, false);
            for (const r of rows)
                s.setRowHidden(r, true);
            for (const c of [...s.hiddenCols.keys()])
                if (!cols.has(c))
                    s.setColHidden(c, false);
            for (const c of cols)
                s.setColHidden(c, true);
        }
        if (v.printSettings && sv.pageSetup !== undefined)
            s.setPageSetup(sv.pageSetup ? JSON.parse(JSON.stringify(sv.pageSetup)) : null);
        if (sv.active)
            active.set(s, sv.active);
    }
    return { sheet: wb.sheetNamed(v.activeSheet), active };
}
/** Custom views after a sheet is renamed (they name their sheets). */
export function renameInViews(list, from, to) {
    const low = from.toLowerCase();
    return list.map((v) => ({
        ...v,
        activeSheet: v.activeSheet.toLowerCase() === low ? to : v.activeSheet,
        sheets: v.sheets.map((s) => (s.sheet.toLowerCase() === low ? { ...s, sheet: to } : s)),
    }));
}
