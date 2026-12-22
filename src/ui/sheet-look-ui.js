// Sheet mode's finishing touches on the Home and Page Layout tabs: the font box, Orientation (text
// turned up, down, at an angle or stacked), indents, the Cell Styles gallery (Good, Bad, Neutral,
// Headings, Total, Input, Output, the Accent styles and the number styles) and the workbook's
// theme (its colours and fonts, Excel's Themes, Colours and Fonts menus).
import { dismissPopupMenu } from './popup-menu';
import { textAnglePic } from './select-gallery';
import { popupMenu } from './sheet-view';
import { ask } from './ask';
import { growToMerges } from '../sheet/workbook';
import { CELL_STYLES, cellStyleNamed, cellStylePatch, cellStyleBorders } from '../sheet/cell-styles';
import { WORKBOOK_THEMES, DEFAULT_THEME, themeOf, themePalette, mixTheme, sameTheme } from '../sheet/themes';
import { rowOf, colOf, MAX_ROWS, MAX_COLS } from '../sheet/refs';
const GROUPS = ['Good, Bad and Neutral', 'Data and Model', 'Titles and Headings', 'Themed Cell Styles', 'Number Format'];
/** A menu of pictures (swatches, previews) that closes on a click outside or Escape. */
export function galleryMenu(x, y, cls, fill) {
    dismissPopupMenu();
    const m = document.createElement('div');
    m.className = `menu popup-menu ${cls}`;
    m.setAttribute('role', 'menu');
    const off = () => {
        document.removeEventListener('pointerdown', close, true);
        document.removeEventListener('keydown', close, true);
    };
    const shut = () => { m.remove(); off(); };
    const close = (e) => {
        if (e instanceof KeyboardEvent && e.key !== 'Escape')
            return;
        if (e instanceof PointerEvent && m.contains(e.target))
            return;
        shut();
    };
    fill(m, shut);
    document.body.append(m);
    const r = m.getBoundingClientRect();
    m.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 4))}px`;
    m.style.top = `${Math.max(4, Math.min(y, innerHeight - r.height - 4))}px`;
    setTimeout(() => { document.addEventListener('pointerdown', close, true); document.addEventListener('keydown', close, true); });
    return m;
}
const heading = (text) => {
    const h = document.createElement('div');
    h.className = 'gallery-head';
    h.textContent = text;
    return h;
};
/** The theme's colours (ten columns with their shades) for the top of a colour menu. */
export function themeColourGrid(theme, pick) {
    const box = document.createElement('div');
    box.append(heading('Theme Colors'));
    const grid = document.createElement('div');
    grid.className = 'colour-grid theme-grid';
    const cols = themePalette(theme);
    // row by row: the colours, then each shade
    for (let row = 0; row < 6; row++) {
        for (const col of cols) {
            const c = col.colours[row];
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'swatch';
            b.style.background = c;
            b.title = row === 0 ? `${col.name} (${c})` : `${col.name}, shade ${row} (${c})`;
            b.setAttribute('aria-label', b.title);
            b.addEventListener('click', () => pick(c));
            grid.append(b);
        }
    }
    box.append(grid, heading('Standard Colors'));
    return box;
}
const SIDES = ['top', 'right', 'bottom', 'left'];
const sameLine = (a, b) => a?.style === b?.style && a?.color === b?.color;
/**
 * A cell's borders with the sides that are still the old theme's style's lines (`was`) given the
 * new theme's (`now`); a side put on or changed by hand is kept. Undefined when none is left.
 */
function themedBorders(have, was, now) {
    const out = {};
    for (const side of SIDES) {
        const line = sameLine(have?.[side], was?.[side]) ? now?.[side] : have?.[side];
        if (line)
            out[side] = line;
    }
    return SIDES.some((side) => out[side]) ? out : undefined;
}
export class SheetLook {
    host;
    constructor(host) {
        this.host = host;
    }
    get view() { return this.host.view; }
    get wb() { return this.view.wb; }
    get theme() { return themeOf(this.wb?.theme); }
    style(label, patch) {
        const v = this.view;
        this.host.edit(label, (s) => {
            for (const a of v.areas()) {
                const R = growToMerges(s, a);
                if (typeof patch !== 'function') {
                    s.patchStyle(R, patch);
                    continue;
                }
                // per cell (an indent goes up from each cell's own), each worked out from what the cell shows
                // before anything changes (a cell with no formatting of its own shows its row's or column's)
                const keys = s.keysIn(R);
                const first = patch(s.styleAt(R.r1, R.c1) ?? {});
                const looks = keys.map((k) => patch(s.styleAt(rowOf(k), colOf(k)) ?? {}));
                // whole rows and columns: their own formatting, and that of the formatted blocks they cross,
                // each from its own
                const lines = (R.r1 === 0 && R.r2 >= MAX_ROWS - 1) || (R.c1 === 0 && R.c2 >= MAX_COLS - 1);
                if (lines) {
                    s.patchLineStyles(R, patch);
                    s.patchEmpty(R, patch);
                }
                if (!keys.length) {
                    if (!lines)
                        s.patchStyle(R, first);
                    continue;
                }
                keys.forEach((k, i) => {
                    const r = rowOf(k), c = colOf(k);
                    s.patchStyle({ r1: r, c1: c, r2: r, c2: c }, looks[i]);
                });
                // empty cells in the block take the first cell's (as the other looks do)
                if (!lines && keys.length < (R.r2 - R.r1 + 1) * (R.c2 - R.c1 + 1))
                    s.patchEmpty(R, first);
            }
        });
    }
    /** The font box: a font for the selected cells (empty: the theme's body font). */
    setFont(name) {
        const f = name.trim();
        this.style('Font', { font: f && f.toLowerCase() !== this.theme.minor.toLowerCase() ? f : undefined });
    }
    // ---------------------------------------------------------------- orientation and indent
    orientationMenu(x, y) {
        const cur = this.view.sheet?.styleAt(this.view.sel.active.r, this.view.sel.active.c)?.rotate;
        const it = (label, deg) => [`${cur === deg ? '✓ ' : ''}${label}`, () => this.style('Orientation', { rotate: deg }), true, deg === 255 ? textAnglePic(0, true) : textAnglePic(deg ?? 0)];
        popupMenu(x, y, [
            it('Horizontal', undefined),
            it('Angle Counterclockwise', 45),
            it('Angle Clockwise', -45),
            it('Vertical Text', 255),
            it('Rotate Text Up', 90),
            it('Rotate Text Down', -90),
            null,
            ['Format Cell Alignment…', () => void this.angleWindow(cur)],
        ]);
    }
    async angleWindow(cur) {
        const got = await ask('Text Orientation', [
            { name: 'deg', label: 'Degrees', value: String(cur === 255 ? 0 : cur ?? 0), type: 'number', unit: '°', help: 'From −90° (rotated down) to 90° (rotated up); 0° is horizontal.' },
            { name: 'stack', label: 'Stack text vertically', value: String(cur === 255), type: 'checkbox' },
        ]);
        this.view.focus();
        if (!got)
            return;
        if (got.stack === 'true') {
            this.style('Orientation', { rotate: 255 });
            return;
        }
        const d = Math.round(Number(got.deg));
        if (!Number.isFinite(d) || d < -90 || d > 90) {
            this.host.flash('Give an angle from −90 to 90 degrees.');
            return;
        }
        this.style('Orientation', { rotate: d || undefined });
    }
    /** Increase or Decrease Indent (Excel's limit is 250; a level is about three characters). */
    indent(by) {
        this.style(by > 0 ? 'Increase Indent' : 'Decrease Indent', (st) => {
            const n = Math.max(0, Math.min(250, (st.indent ?? 0) + by));
            // indenting a cell that lines up by its type puts it on the left, as Excel does
            return { indent: n || undefined, ...(by > 0 && !st.align ? { align: 'left' } : {}) };
        });
    }
    // ---------------------------------------------------------------- cell styles
    /** Home > Cell Styles: a gallery of the styles, each shown in its own look. */
    cellStylesMenu(x, y) {
        const t = this.theme;
        const cur = this.view.sheet?.styleAt(this.view.sel.active.r, this.view.sel.active.c)?.cellStyle ?? 'Normal';
        galleryMenu(x, y, 'cell-styles-menu', (m, close) => {
            for (const g of GROUPS) {
                m.append(heading(g));
                const grid = document.createElement('div');
                grid.className = 'cell-style-grid';
                for (const def of CELL_STYLES.filter((d) => d.group === g)) {
                    const look = def.look(t);
                    const b = document.createElement('button');
                    b.type = 'button';
                    b.className = 'cell-style-swatch';
                    b.textContent = def.name;
                    b.title = `${def.name} (Excel's own style: Excel shows it under the same name)`;
                    if (def.name === cur)
                        b.setAttribute('aria-pressed', 'true');
                    if (look.fill)
                        b.style.background = look.fill;
                    if (look.color)
                        b.style.color = look.color;
                    if (look.bold)
                        b.style.fontWeight = '700';
                    if (look.italic)
                        b.style.fontStyle = 'italic';
                    if (look.font)
                        b.style.fontFamily = `"${look.font}", sans-serif`;
                    if (look.size && look.size > 11)
                        b.style.fontSize = `${Math.min(15, look.size - 2)}px`;
                    const bd = look.borders;
                    if (bd?.bottom)
                        b.style.borderBottom = `${bd.bottom.style === 'thick' ? 3 : bd.bottom.style === 'double' ? 3 : bd.bottom.style === 'medium' ? 2 : 1}px ${bd.bottom.style === 'double' ? 'double' : 'solid'} ${bd.bottom.color ?? '#000'}`;
                    if (bd?.top)
                        b.style.borderTop = `1px solid ${bd.top.color ?? '#000'}`;
                    b.addEventListener('click', () => { close(); this.applyCellStyle(def.name); });
                    grid.append(b);
                }
                m.append(grid);
            }
        });
    }
    /** Put a cell style on the selected cells: its font, fill and borders replace theirs. */
    applyCellStyle(name) {
        const v = this.view, theme = this.wb?.theme ?? null;
        const patch = cellStylePatch(name, theme);
        const borders = cellStyleBorders(name, theme);
        const numberOnly = cellStyleNamed(name)?.group === 'Number Format';
        this.host.edit(`Cell Style: ${name}`, (s) => {
            for (const a of v.areas()) {
                const R = growToMerges(s, a);
                s.patchStyle(R, patch);
                if (!numberOnly && borders)
                    s.patchStyle(R, { borders });
            }
        });
        v.focus();
    }
    // ---------------------------------------------------------------- themes
    themesMenu(x, y) {
        this.themeGallery(x, y, 'Themes', (t) => t, (t) => this.setTheme(t, `Theme: ${t.name}`));
    }
    coloursMenu(x, y) {
        this.themeGallery(x, y, 'Colors', (t) => mixTheme(this.theme, t, null), (t) => this.setTheme(mixTheme(this.theme, t, null), `Theme colors: ${t.name}`));
    }
    fontsMenu(x, y) {
        const cur = this.theme;
        popupMenu(x, y, WORKBOOK_THEMES.filter((t, i, all) => all.findIndex((o) => o.major === t.major && o.minor === t.minor) === i).map((t) => {
            const on = t.major === cur.major && t.minor === cur.minor;
            return [`${on ? '✓ ' : ''}${t.major === t.minor ? t.major : `${t.major} / ${t.minor}`}`, () => this.setTheme(mixTheme(cur, null, t), `Theme fonts: ${t.minor}`)];
        }));
    }
    themeGallery(x, y, title, preview, pick) {
        const cur = this.theme;
        galleryMenu(x, y, 'theme-menu', (m, close) => {
            m.append(heading(title));
            for (const t of WORKBOOK_THEMES) {
                const p = preview(t);
                const b = document.createElement('button');
                b.type = 'button';
                b.setAttribute('role', 'menuitem');
                b.className = 'theme-item';
                if (sameTheme(p, cur))
                    b.setAttribute('aria-pressed', 'true');
                const sw = document.createElement('span');
                sw.className = 'theme-swatches';
                for (const c of t.colors.slice(4, 10)) {
                    const s = document.createElement('span');
                    s.style.background = c;
                    sw.append(s);
                }
                const name = document.createElement('span');
                name.textContent = title === 'Themes' ? `${t.name}: ${t.major === t.minor ? t.major : `${t.major} and ${t.minor}`}` : t.name;
                name.style.fontFamily = `"${t.minor}", sans-serif`;
                b.append(sw, name);
                b.addEventListener('click', () => { close(); pick(t); });
                m.append(b);
            }
        });
    }
    /**
     * Change the workbook's theme. Cells styled with a theme's look (Headings, Title, Total, the
     * Accent styles) that still look that way take the new theme's colours and fonts.
     */
    setTheme(t, label) {
        const wb = this.wb;
        if (!wb)
            return;
        const old = wb.theme;
        const next = sameTheme(t, DEFAULT_THEME) && t.name === DEFAULT_THEME.name ? null : t;
        if (sameTheme(old, next) && (old?.name ?? 'Office') === (next?.name ?? 'Office'))
            return;
        this.host.edit(label, () => {
            wb.setTheme(next);
            for (const s of wb.sheets) {
                for (const [k, cell] of s.cells) {
                    const name = cell.style?.cellStyle;
                    if (!name)
                        continue;
                    const def = cellStyleNamed(name);
                    if (!def || def.group === 'Number Format')
                        continue;
                    const was = def.look(themeOf(old)), now = def.look(themeOf(next));
                    const st = cell.style;
                    if ((was.fill ?? undefined) !== (st.fill ?? undefined) || (was.color ?? undefined) !== (st.color ?? undefined))
                        continue;
                    // only what the theme sets is changed (colours, the Title font, the border colours); Bold,
                    // Italic, Underline and Size that someone changed by hand stay, and so do a font and borders
                    // of their own
                    const r = rowOf(k), c = colOf(k), R = { r1: r, c1: c, r2: r, c2: c };
                    const patch = { fill: now.fill, color: now.color };
                    if ((st.font ?? undefined) === (was.font ?? undefined))
                        patch.font = now.font;
                    const borders = themedBorders(st.borders, was.borders, now.borders);
                    s.patchStyle(R, patch);
                    s.patchStyle(R, { borders: undefined });
                    if (borders)
                        s.patchStyle(R, { borders });
                }
            }
        });
        this.view.refresh();
    }
}
