// The Lab Calculator floating pane (Canvas mode): mass, mmol and volume of a compound (neat or as
// a solution, with purity and equivalents), the mass to weigh for a solution, and dilutions, plus
// a saved calculation history to copy or print together. Stays open over the canvas so selecting a
// structure updates the molecular weight automatically unless Freeze is turned on.
import { dragPress } from './drag-press';
import { amounts, dilution, formatHistoryPrintPages, formatHistoryText, show, solutionMass, subscriptFormula, } from '../chem/lab-calc';
import { FloatBox, windowFoot } from './float-box';
import { addInfo } from './info-tip';
import { popupHost } from './popup-host';
/**
 * Whether `now` is another compound than `was`, so the density and molarity typed for `was` go.
 * With nothing picked or typed before, a density typed first is kept: it was typed for the compound
 * picked next. Two structures are told apart by `key` (isomers share a formula and weight), and by
 * weight and formula when one has no key; a structure and a weight typed by hand are different
 * compounds; while a weight is typed by hand (no formula on either side), it is the same one.
 */
export function otherCompound(was, now) {
    if (!was.mw && !was.key)
        return false;
    if (was.key && now.key)
        return was.key !== now.key;
    if (!!was.key !== !!now.key && (!was.label || !now.label))
        return true;
    if (!was.label && !now.label)
        return false;
    return (was.mw ?? 0).toFixed(2) !== (now.mw ?? 0).toFixed(2) || (was.label ?? '') !== (now.label ?? '');
}
const MASS = [{ label: 'mg', factor: 1 }, { label: 'g', factor: 1000 }];
const VOL = [{ label: 'mL', factor: 1 }, { label: 'µL', factor: 0.001 }, { label: 'L', factor: 1000 }];
const AMOUNT = [{ label: 'mmol', factor: 1 }, { label: 'µmol', factor: 0.001 }, { label: 'mol', factor: 1000 }];
const CONC = [{ label: 'M', factor: 1 }, { label: 'mM', factor: 0.001 }];
const GEAR_ICON = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><circle cx="8" cy="8" r="2.2" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M8 1.6v1.6M8 12.8v1.6M1.6 8h1.6M12.8 8h1.6M3.5 3.5l1.1 1.1M11.4 11.4l1.1 1.1M12.5 3.5l-1.1 1.1M4.6 11.4l-1.1 1.1" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>';
const COMPACT_ICON = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M2.5 6h3.5V2.5M6 6L2 2M13.5 10H10v3.5M10 10l4 4" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const EXPAND_ICON = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M6 2.5H2.5V6M2.5 2.5L6.5 6.5M10 13.5h3.5V10M13.5 13.5L9.5 9.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
let lastTab = 0;
function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls)
        e.className = cls;
    if (text !== undefined)
        e.textContent = text;
    return e;
}
/** A labeled number box with an optional unit picker and optional status tag. */
function box(label, units, title, withTag = false, short, htmlLabel) {
    const row = el('label', 'ask-row calc-row');
    const name = el('span', 'calc-name', htmlLabel ? undefined : label);
    if (htmlLabel)
        name.innerHTML = htmlLabel;
    if (short)
        name.dataset.short = short;
    if (title)
        row.title = title;
    const input = el('input');
    input.type = 'number';
    input.step = 'any';
    input.min = '0';
    row.append(name);
    let tag;
    if (withTag) {
        tag = el('em', 'calc-tag');
        row.append(tag);
    }
    row.append(input);
    const b = { name, input, row, ...(tag ? { tag } : {}) };
    if (typeof units === 'string')
        row.append(el('span', 'muted calc-unit-fixed', units));
    else if (units) {
        const sel = el('select');
        sel.setAttribute('aria-label', `${label} unit`);
        for (const u of units)
            sel.add(new Option(u.label));
        row.append(sel);
        b.unit = sel;
        b.units = units;
    }
    return b;
}
const factor = (b) => (b.units ? b.units[b.unit.selectedIndex].factor : 1);
const unitLabel = (b, fallback = '') => (b.units ? b.units[b.unit.selectedIndex].label : fallback);
/** The box's value in the base unit (mg, mmol, mL, M), or undefined when empty. */
const read = (b) => {
    const v = parseFloat(b.input.value);
    return Number.isFinite(v) ? v * factor(b) : undefined;
};
const write = (b, v) => {
    b.input.value = v === undefined || !Number.isFinite(v) ? '' : show(v / factor(b));
};
async function copyText(text) {
    if (!navigator.clipboard?.writeText)
        return false;
    try {
        await navigator.clipboard.writeText(text);
        return true;
    }
    catch {
        /* clipboard unavailable in sandboxed or non-secure test contexts */
        return false;
    }
}
export class LabCalculatorPane {
    opts;
    box;
    look;
    lastFullLook = 'guided';
    compactBtn;
    scaleOpen = false;
    frozen = false;
    latestCanvas = null;
    activeMol = { fromCanvas: false };
    molTip = null;
    history = [];
    nextHistoryId = 1;
    closeWaiters = [];
    hasCustomPos = false;
    molBar;
    molText;
    freezeBtn;
    tabButtons = [];
    pages = [];
    saveBtn;
    historyDetails;
    historySummary;
    historyList;
    copyAllBtn;
    updateView;
    /** Put a compound's molecular weight in both tabs (`other`: a different compound, so the density and molarity typed for the last one go). */
    applyMolMw;
    /** Clear the density and molarity typed for the last compound. */
    forgetTyped;
    currentEntry;
    clearCurrent;
    focusFirst;
    constructor(opts = {}) {
        this.opts = opts;
        this.look = opts.look ?? 'guided';
        if (this.look !== 'compact')
            this.lastFullLook = this.look;
        this.box = new FloatBox('Lab Calculator', () => this.box.dock(!this.box.docked), () => {
            this.hideMolTip();
            this.opts.onOpenChange?.(false);
            for (const fn of this.closeWaiters.splice(0))
                fn();
        });
        this.box.el.classList.add('calc-pane');
        this.box.el.dataset.look = this.look;
        this.box.el.setAttribute('aria-label', 'Lab Calculator');
        const titleEl = this.box.el.querySelector('.fb-title');
        addInfo(titleEl, 'Stays open over the canvas. Select a structure to fill in Mol. wt. automatically, or type it in the form. Click Freeze to hold the current values.');
        const pinEl = this.box.el.querySelector('.fb-pin');
        this.compactBtn = el('button', 'calc-compact');
        this.compactBtn.type = 'button';
        this.compactBtn.addEventListener('click', () => {
            const next = this.look === 'compact' ? this.lastFullLook : 'compact';
            this.setLook(next);
            this.opts.onLookChange?.(next);
        });
        pinEl?.before(this.compactBtn);
        this.syncCompactBtn();
        if (opts.onSettings) {
            const gear = el('button', 'calc-gear');
            gear.type = 'button';
            gear.innerHTML = GEAR_ICON;
            gear.title = 'Lab Calculator Settings (Edit ▸ Settings ▸ Analysis)';
            gear.setAttribute('aria-label', 'Lab Calculator Settings');
            gear.addEventListener('click', () => opts.onSettings?.());
            pinEl?.before(gear);
        }
        // Keep typing and clicks inside the calculator from firing single-key Canvas hotkeys.
        this.box.el.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                this.close();
                return;
            }
            e.stopPropagation();
        });
        this.box.el.addEventListener('pointerdown', (e) => e.stopPropagation());
        // Clicking the canvas (#overlay) calls preventDefault(), which keeps Chromium from blurring a
        // focused calculator input automatically; blurring here drops :focus-within so the pane fades.
        window.addEventListener('pointerdown', (e) => {
            if (this.open && this.box.el.isConnected && !this.box.el.contains(e.target) && this.box.el.contains(document.activeElement)) {
                document.activeElement.blur?.();
            }
        }, true);
        window.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape' || !this.open || e.defaultPrevented || document.querySelector('dialog[open]'))
                return;
            this.close();
        });
        this.box.el.querySelector('.fb-head')?.addEventListener('pointerdown', (e) => {
            if (e.target.closest('button, .info-icon') || !dragPress(e))
                return;
            this.hasCustomPos = true;
        });
        this.build();
    }
    get open() {
        return this.box.open;
    }
    syncCompactBtn() {
        const isCompact = this.look === 'compact';
        this.compactBtn.setAttribute('aria-pressed', String(isCompact));
        this.compactBtn.setAttribute('aria-label', 'Compact View');
        this.compactBtn.innerHTML = isCompact ? EXPAND_ICON : COMPACT_ICON;
        this.compactBtn.title = isCompact ? 'Expand from Compact View' : 'Compact View: smaller 2×2 grid';
    }
    /** Switch between the two-column, compact and guided layouts without losing current numbers or history. */
    setLook(look) {
        if (look !== 'compact')
            this.lastFullLook = look;
        if (this.look === look)
            return;
        this.look = look;
        this.box.el.dataset.look = look;
        this.syncCompactBtn();
        this.updateView();
    }
    /** Toggle open/closed from a ribbon button or menu item. */
    toggle(start, near) {
        if (this.open) {
            this.close();
            return;
        }
        this.show(start, near);
    }
    /** Open the floating pane, syncing to `start` unless frozen. */
    show(start, near) {
        if (start !== undefined)
            this.setStructure(start, true);
        const wasOpen = this.open;
        // Place below the full Canvas ribbon (not over its button row) and at the right of the canvas so left toolboxes stay clear.
        let anchor = near;
        const ribbon = near?.closest('#canvas-ribbon');
        if (!this.hasCustomPos && !this.box.docked && ribbon) {
            anchor = undefined;
        }
        this.box.show(anchor);
        if (!this.hasCustomPos && !this.box.docked && ribbon) {
            const rr = ribbon.getBoundingClientRect();
            const nr = near.getBoundingClientRect();
            const w = this.box.el.offsetWidth || 296;
            const x = Math.max(8, Math.min(Math.max(nr.right - w, window.innerWidth - w - 16), window.innerWidth - w - 8));
            const y = Math.max(8, rr.bottom + 8);
            this.box.el.style.left = `${Math.round(x)}px`;
            this.box.el.style.top = `${Math.round(y)}px`;
            // (not over the status bar, as the other floating panes)
            this.box.el.style.maxHeight = `${Math.max(160, Math.round(windowFoot() - y - 10))}px`;
        }
        if (!wasOpen)
            this.opts.onOpenChange?.(true);
        this.focusFirst();
        return new Promise((resolve) => { this.closeWaiters.push(resolve); });
    }
    close() {
        this.box.close();
    }
    /** Show a floating 2-D structure preview tooltip anchored beside `anchor`. */
    showMolTip(anchor, picture, caption) {
        if (!this.molTip) {
            this.molTip = el('div', 'calc-mol-tip');
            this.molTip.setAttribute('role', 'tooltip');
        }
        const tip = this.molTip;
        const paper = el('div', 'calc-mol-tip-paper');
        const img = el('img', 'calc-mol-tip-img');
        img.src = picture;
        img.alt = caption;
        paper.append(img);
        const cap = el('div', 'calc-mol-tip-cap', caption);
        tip.replaceChildren(paper, cap);
        popupHost(this.box.el).append(tip);
        tip.hidden = false;
        const ar = anchor.getBoundingClientRect();
        const tr = tip.getBoundingClientRect();
        const w = tr.width || 180;
        const h = tr.height || 130;
        let x = ar.left;
        let y = ar.bottom + 6;
        if (x + w > window.innerWidth - 8)
            x = Math.max(8, window.innerWidth - w - 8);
        if (y + h > window.innerHeight - 8)
            y = Math.max(8, ar.top - h - 6);
        tip.style.left = `${Math.round(x)}px`;
        tip.style.top = `${Math.round(y)}px`;
    }
    hideMolTip() {
        if (!this.molTip)
            return;
        this.molTip.hidden = true;
        this.molTip.remove();
    }
    wireStructureHover(target, get) {
        const enter = () => {
            const info = get();
            if (info?.picture)
                this.showMolTip(target, info.picture, info.caption);
        };
        const leave = () => this.hideMolTip();
        target.addEventListener('pointerenter', enter);
        target.addEventListener('pointerleave', leave);
        target.addEventListener('focus', enter);
        target.addEventListener('blur', leave);
    }
    /** Called when the Canvas selection's analysis changes (or clears to null). */
    setStructure(mol, opening = false) {
        const clean = mol && (mol.mw || mol.label)
            ? {
                ...(mol.mw ? { mw: mol.mw } : {}),
                ...(mol.label ? { label: subscriptFormula(mol.label) } : {}),
                ...(mol.picture ? { picture: mol.picture } : {}),
                ...(mol.key ? { key: mol.key } : {}),
            }
            : null;
        this.latestCanvas = clean;
        if (this.frozen) {
            this.renderMolBar();
            return;
        }
        if (clean?.mw) {
            // another compound: the density and solution molarity typed for the last one are not this one's
            const other = otherCompound(this.activeMol, clean);
            this.activeMol = { label: clean.label, mw: clean.mw, picture: clean.picture, key: clean.key, fromCanvas: true };
            this.applyMolMw(clean.mw, other);
        }
        else if (opening && !this.open) {
            // Opening fresh with no structure selected keeps any manual entry clear of a stale compound badge.
            // (which compound it was stays, so picking it again keeps what was typed for it)
            this.activeMol = { ...(this.activeMol.mw ? { mw: this.activeMol.mw } : {}), ...(this.activeMol.key ? { key: this.activeMol.key } : {}), fromCanvas: false };
        }
        else {
            // Clicking empty canvas while open keeps the last MW and picture in the boxes so an in-progress calculation isn't wiped.
            this.activeMol = { ...this.activeMol, fromCanvas: false };
        }
        this.renderMolBar();
    }
    renderMolBar() {
        this.freezeBtn.setAttribute('aria-pressed', String(this.frozen));
        this.freezeBtn.textContent = this.frozen ? 'Frozen' : 'Freeze';
        this.freezeBtn.title = this.frozen
            ? 'Unfreeze: update molecular weight automatically when a structure is selected on the canvas'
            : 'Freeze: hold the current molecular weight and values while selecting other structures on the canvas';
        this.molBar.classList.toggle('is-frozen', this.frozen);
        this.molBar.hidden = !this.frozen && !this.activeMol.label && !this.activeMol.mw;
        const label = this.activeMol.label;
        const mwText = this.activeMol.mw ? `${this.activeMol.mw.toFixed(2)} g/mol` : '';
        const hasPic = !!this.activeMol.picture;
        this.molText.classList.toggle('has-pic', hasPic);
        if (hasPic)
            this.molText.tabIndex = 0;
        else
            this.molText.removeAttribute('tabindex');
        this.molText.replaceChildren();
        if (this.frozen) {
            const tag = el('b', '', 'Frozen');
            const rest = label ? ` · ${label}${mwText ? ` (${mwText})` : ''}` : mwText ? ` · ${mwText}` : ' · values held';
            this.molText.append(tag, document.createTextNode(rest));
            this.molBar.classList.remove('is-empty');
        }
        else if (this.activeMol.fromCanvas && (label || mwText)) {
            this.molText.append(document.createTextNode('Selected: '), el('b', 'calc-mol-formula', label ?? mwText));
            if (label && mwText)
                this.molText.append(document.createTextNode(` (${mwText})`));
            this.molBar.classList.remove('is-empty');
        }
        else if (label || mwText) {
            this.molText.append(document.createTextNode('Last: '), el('b', 'calc-mol-formula', label ?? mwText));
            if (label && mwText)
                this.molText.append(document.createTextNode(` (${mwText})`));
            this.molBar.classList.add('is-empty');
        }
        else {
            this.molBar.classList.add('is-empty');
        }
        if (!hasPic)
            this.hideMolTip();
    }
    build() {
        const root = this.box.body;
        root.classList.add('calc-body');
        // Compound status + Freeze bar
        this.molBar = el('div', 'calc-molbar is-empty');
        this.molText = el('span', 'calc-moltext');
        this.wireStructureHover(this.molText, () => {
            if (!this.activeMol.picture)
                return null;
            const mwStr = this.activeMol.mw ? `${this.activeMol.mw.toFixed(2)} g/mol` : '';
            const cap = [this.activeMol.label, mwStr].filter(Boolean).join(' · ');
            return { picture: this.activeMol.picture, caption: cap || 'Selected structure' };
        });
        this.freezeBtn = el('button', 'calc-freeze', 'Freeze');
        this.freezeBtn.type = 'button';
        this.freezeBtn.setAttribute('aria-pressed', 'false');
        this.freezeBtn.addEventListener('click', () => {
            this.frozen = !this.frozen;
            if (!this.frozen && this.latestCanvas?.mw) {
                const now = this.latestCanvas;
                const other = otherCompound(this.activeMol, now);
                this.activeMol = { label: now.label, mw: now.mw, picture: now.picture, key: now.key, fromCanvas: true };
                this.applyMolMw(now.mw, other);
            }
            this.renderMolBar();
        });
        this.box.el.querySelector('.fb-pin')?.before(this.freezeBtn);
        this.molBar.append(this.molText);
        // Tabs
        const tabs = el('div', 'calc-tabs');
        tabs.setAttribute('role', 'tablist');
        const makePage = (name) => {
            const b = el('button', '', name);
            b.type = 'button';
            b.setAttribute('role', 'tab');
            const p = el('div', 'calc-page');
            p.setAttribute('role', 'tabpanel');
            const idx = this.pages.length;
            b.addEventListener('click', () => pickTab(idx));
            tabs.append(b);
            this.tabButtons.push(b);
            this.pages.push(p);
            return p;
        };
        // ==================== TAB 0: AMOUNTS ====================
        const aPage = makePage('Amounts');
        // Guided Step 1: Known quantity segmented picker + single input
        const gKnownWrap = el('div', 'calc-guided-only calc-sec');
        const gSeg = el('div', 'calc-seg');
        gSeg.setAttribute('role', 'tablist');
        gSeg.setAttribute('aria-label', 'Known quantity');
        const gKnownOpts = [
            ['mmol', 'Amount'], ['mass', 'Mass'], ['volume', 'Neat vol.'], ['solution', 'Soln vol.'], ['equiv', 'Equiv'],
        ];
        const gSegBtns = new Map();
        for (const [k, lbl] of gKnownOpts) {
            const b = el('button', '', lbl);
            b.type = 'button';
            b.dataset.known = k;
            gSeg.append(b);
            gSegBtns.set(k, b);
        }
        const gInputRow = el('div', 'calc-row calc-guided-inrow');
        const gValLabel = el('span', 'calc-name', 'Known amount');
        const gValInput = el('input', 'calc-guided-val');
        gValInput.type = 'number';
        gValInput.step = 'any';
        gValInput.min = '0';
        gValInput.setAttribute('aria-label', 'Known quantity value');
        const gValUnit = el('select', 'calc-guided-unit');
        gValUnit.setAttribute('aria-label', 'Known quantity unit');
        const gValFixedUnit = el('span', 'muted calc-unit-fixed', 'equiv');
        gInputRow.append(gValLabel, gValInput, gValUnit, gValFixedUnit);
        gKnownWrap.append(gSeg, gInputRow);
        // Reagent Properties (shared 2x2 grid)
        const propsSec = el('div', 'calc-sec');
        const propsHead = el('div', 'calc-sec-head calc-no-compact');
        const propsTitle = el('span', '', 'Reagent');
        addInfo(propsTitle, 'Set Mol. wt. for mass, Density for neat liquid volume, and Solution concentration for stock solutions (such as 2.5 M n-BuLi). Purity adjusts the mass to weigh.');
        propsHead.append(propsTitle);
        const mw = box('Mol. wt.', 'g/mol', undefined, false, 'MW');
        const purity = box('Purity', '%', 'Purity or weight percent; the mass to weigh is the mass of the reagent as bought', false, 'Pur.');
        purity.input.max = '100';
        purity.input.value = '100';
        const density = box('Density', 'g/mL', 'For the volume of the neat liquid', false, 'Dens.');
        const molarity = box('Solution', CONC, 'The concentration of a solution of it, for the volume of solution (such as 2.5 M n-BuLi in hexanes)', false, 'Soln');
        const propsGrid = el('div', 'calc-grid-2');
        propsGrid.append(mw.row, purity.row, density.row, molarity.row);
        propsSec.append(propsHead, propsGrid);
        // Scale / Equivalents
        const eqSec = el('div', 'calc-sec calc-eq-sec');
        const eqHead = el('div', 'calc-sec-head calc-std-only');
        const eqTitle = el('span', '', 'Scale');
        addInfo(eqTitle, 'Enter Limiting reagent and Equivalents to set Amount, or enter Limiting reagent and any quantity below to calculate Equivalents.');
        eqHead.append(eqTitle);
        const eqFoldBtn = el('button', 'calc-scale-fold calc-compact-only', '▸ Scale & equivalents');
        eqFoldBtn.type = 'button';
        eqFoldBtn.setAttribute('aria-expanded', 'false');
        const limiting = box('Limiting reagent', AMOUNT, 'The amount of the limiting reagent, for calculating from equivalents', false, 'Limiting');
        const equiv = box('Equivalents', 'equiv', undefined, false, 'Equiv');
        const eqGrid = el('div', 'calc-grid-2 calc-eq-grid');
        eqGrid.append(limiting.row, equiv.row);
        eqFoldBtn.addEventListener('click', () => {
            this.scaleOpen = !this.scaleOpen;
            syncScaleFold();
        });
        const syncScaleFold = () => {
            const hasScale = read(limiting) !== undefined || read(equiv) !== undefined;
            const open = this.scaleOpen || hasScale;
            eqSec.classList.toggle('is-open', open);
            eqFoldBtn.setAttribute('aria-expanded', String(open));
            eqFoldBtn.textContent = `${open ? '▾' : '▸'} Scale & equivalents${hasScale && !this.scaleOpen ? ' •' : ''}`;
        };
        eqSec.append(eqHead, eqFoldBtn, eqGrid);
        // Standard & Compact Quantities (4-way bidirectional rows / 2x2 grid in compact)
        const qSec = el('div', 'calc-sec calc-not-guided');
        const qHead = el('div', 'calc-sec-head calc-no-compact');
        const qTitle = el('span', '', 'Quantities');
        addInfo(qTitle, 'Type in any box below; it becomes the given value and the remaining rows are calculated automatically.');
        const qHint = el('span', 'calc-subhint', 'Type any one');
        qHead.append(qTitle, qHint);
        const mmol = box('Amount', AMOUNT, undefined, true, 'Amount');
        const mass = box('Mass', MASS, undefined, true, 'Mass');
        const neat = box('Volume (neat)', VOL, undefined, true, 'Neat vol.');
        const soln = box('Volume of solution', VOL, undefined, true, 'Soln vol.');
        const outList = el('div', 'calc-qlist calc-results');
        outList.append(mmol.row, mass.row, neat.row, soln.row);
        qSec.append(qHead, outList);
        // Guided Step 3: Read-only Calculated Bench Values card
        const gOutCard = el('div', 'calc-guided-only calc-bench-card');
        const gOutHead = el('div', 'calc-sec-head');
        gOutHead.append(el('span', '', 'Calculated Bench Values'), el('span', 'calc-subhint', 'Click to copy'));
        const makeReadRow = (label) => {
            const r = el('button', 'calc-read-row');
            r.type = 'button';
            const k = el('span', 'calc-read-k', label);
            const v = el('span', 'calc-read-v muted', '—');
            r.append(k, v);
            r.addEventListener('click', () => {
                const text = r.dataset.copy;
                if (!text)
                    return;
                const prev = v.textContent;
                void copyText(text).then((ok) => {
                    v.textContent = ok ? 'Copied' : 'Copy Failed';
                    setTimeout(() => {
                        if (v.textContent === 'Copied' || v.textContent === 'Copy Failed')
                            v.textContent = r.dataset.copy ?? prev;
                    }, 700);
                });
            });
            return { row: r, val: v };
        };
        const gReadMass = makeReadRow('Mass to weigh');
        const gReadMmol = makeReadRow('Amount');
        const gReadNeat = makeReadRow('Volume (neat)');
        const gReadSoln = makeReadRow('Volume of solution');
        const gReadEq = makeReadRow('Equivalents');
        gOutCard.append(gOutHead, gReadMass.row, gReadMmol.row, gReadNeat.row, gReadSoln.row, gReadEq.row);
        const aNote = el('p', 'muted small calc-status');
        aNote.setAttribute('role', 'status');
        aNote.hidden = true;
        aPage.append(gKnownWrap, propsSec, eqSec, qSec, gOutCard, aNote);
        let given = 'mmol';
        let guidedKnown = 'mmol';
        let equivTyped = false;
        /** The Equivalents box holds a value calculated from the limiting reagent (not one typed). */
        let equivCalculated = false;
        const sources = [[mass, 'mass'], [mmol, 'mmol'], [neat, 'volume'], [soln, 'solution']];
        const qLabels = {
            mmol: { plain: 'Amount', short: 'Amount', known: 'Known amount' },
            mass: { plain: 'Mass', short: 'Mass', known: 'Known mass' },
            volume: { plain: 'Volume (neat)', short: 'Neat vol.', known: 'Known neat vol.' },
            solution: { plain: 'Volume of solution', short: 'Soln vol.', known: 'Known soln vol.' },
        };
        const gKnownNames = {
            mmol: 'Known amount',
            mass: 'Known mass',
            volume: 'Known neat vol.',
            solution: 'Known soln vol.',
            equiv: 'Known equiv',
        };
        const syncGuidedControl = () => {
            for (const [k, b] of gSegBtns) {
                const on = k === guidedKnown;
                b.classList.toggle('on', on);
                b.setAttribute('aria-selected', String(on));
            }
            gValLabel.textContent = gKnownNames[guidedKnown];
            // Show only Limiting reagent in Guided mode when Equiv is chosen (or when Limiting has a value).
            equiv.row.classList.toggle('calc-hide-guided', true);
            limiting.row.classList.toggle('calc-hide-guided', guidedKnown !== 'equiv' && read(limiting) === undefined);
            if (guidedKnown === 'equiv') {
                gValUnit.hidden = true;
                gValFixedUnit.hidden = false;
                if (document.activeElement !== gValInput)
                    gValInput.value = equiv.input.value;
            }
            else {
                const srcBox = sources.find(([, g]) => g === guidedKnown)[0];
                gValUnit.hidden = false;
                gValFixedUnit.hidden = true;
                gValUnit.replaceChildren(...srcBox.units.map((u, idx) => new Option(u.label, String(idx), false, idx === srcBox.unit.selectedIndex)));
                if (document.activeElement !== gValInput)
                    gValInput.value = srcBox.input.value;
            }
        };
        const updatePlaceholders = () => {
            const hasMw = (read(mw) ?? 0) > 0;
            const hasDens = (read(density) ?? 0) > 0;
            const hasMol = (read(molarity) ?? 0) > 0;
            mass.input.placeholder = hasMw ? '' : 'needs MW';
            neat.input.placeholder = !hasMw ? 'needs MW' : !hasDens ? 'needs density' : '';
            soln.input.placeholder = hasMol ? '' : 'needs Solution M';
        };
        let lastAmountsSolved = null;
        const setReadout = (r, text, fallback) => {
            if (text) {
                r.val.textContent = text;
                r.val.classList.remove('muted');
                r.row.dataset.copy = text;
            }
            else {
                r.val.textContent = fallback;
                r.val.classList.add('muted');
                delete r.row.dataset.copy;
            }
        };
        const solveAmounts = () => {
            // Guided mode with Equivalents known: the amount is always Limiting × Equiv, so a blank in either leaves no stale amount behind
            if (this.look === 'guided' && guidedKnown === 'equiv') {
                const lim0 = read(limiting), eq0 = read(equiv);
                given = 'mmol';
                write(mmol, lim0 !== undefined && eq0 !== undefined ? lim0 * eq0 : undefined);
            }
            // (equivalents calculated from a limiting amount that is now cleared are no longer true, whatever
            // the amounts are; equivalents typed stay)
            if (equivCalculated && read(limiting) === undefined && document.activeElement !== equiv.input) {
                write(equiv, undefined);
                equivCalculated = false;
            }
            updatePlaceholders();
            syncScaleFold();
            const src = sources.find(([, g]) => g === given)[0];
            const value = read(src);
            for (const [b, g] of sources) {
                const isG = b === src;
                const meta = qLabels[g];
                b.row.classList.toggle('calc-given', isG);
                b.row.classList.toggle('calc-answer', !isG);
                b.name.textContent = isG ? meta.known : meta.plain;
                b.name.dataset.short = isG ? meta.known : meta.short;
                if (b.tag)
                    b.tag.textContent = isG ? '' : '=';
            }
            if (value === undefined) {
                for (const [b] of sources)
                    if (b !== src)
                        write(b, undefined);
                aNote.textContent = '';
                aNote.hidden = true;
                lastAmountsSolved = null;
                setReadout(gReadMass, null, (read(mw) ?? 0) > 0 ? '—' : 'set Mol. wt.');
                setReadout(gReadMmol, null, '—');
                setReadout(gReadNeat, null, (read(density) ?? 0) > 0 ? '—' : 'set Density');
                setReadout(gReadSoln, null, (read(molarity) ?? 0) > 0 ? '—' : 'set Solution M');
                setReadout(gReadEq, null, '—');
                gReadEq.row.hidden = read(limiting) === undefined;
                syncGuidedControl();
                this.refreshSaveState();
                return;
            }
            const r = amounts({
                mw: read(mw) ?? 0,
                density: read(density),
                molarity: read(molarity),
                purity: read(purity),
                given,
                value,
            });
            if (!r) {
                for (const [b] of sources)
                    if (b !== src)
                        write(b, undefined);
                aNote.textContent = !((read(purity) ?? 100) > 0)
                    ? 'A purity of 0% or less makes up no amount.'
                    : given === 'volume'
                        ? 'A volume of the neat liquid needs its molecular weight and density.'
                        : given === 'solution'
                            ? 'A volume of solution needs its concentration.'
                            : 'A mass needs the molecular weight.';
                aNote.hidden = false;
                lastAmountsSolved = null;
                setReadout(gReadMass, null, 'needs Mol. wt.');
                setReadout(gReadMmol, null, '—');
                setReadout(gReadNeat, null, 'needs Mol. wt. & Density');
                setReadout(gReadSoln, null, 'needs Solution M');
                gReadEq.row.hidden = true;
                syncGuidedControl();
                this.refreshSaveState();
                return;
            }
            const massOk = Number.isFinite(r.massMg) ? r.massMg : undefined;
            if (src !== mass)
                write(mass, massOk);
            if (src !== mmol)
                write(mmol, r.mmol);
            if (src !== neat)
                write(neat, r.neatMl);
            if (src !== soln)
                write(soln, r.solutionMl);
            const lim = read(limiting);
            // (equivalents typed are kept as typed, not marked as calculated: clearing the limiting reagent leaves them)
            if (lim && !equivTyped && document.activeElement !== equiv.input && !(this.look === 'guided' && guidedKnown === 'equiv')) {
                write(equiv, r.mmol / lim);
                equivCalculated = true;
            }
            aNote.textContent = '';
            aNote.hidden = true;
            lastAmountsSolved = { mmol: r.mmol, massMg: massOk, neatMl: r.neatMl, solutionMl: r.solutionMl };
            // Populate Guided readout card
            setReadout(gReadMass, massOk !== undefined ? (massOk >= 1000 ? `${show(massOk / 1000)} g (${show(massOk)} mg)` : `${show(massOk)} mg`) : null, 'set Mol. wt.');
            setReadout(gReadMmol, `${show(r.mmol)} mmol`, '—');
            setReadout(gReadNeat, r.neatMl !== undefined ? (r.neatMl < 1 ? `${show(r.neatMl * 1000)} µL (${show(r.neatMl)} mL)` : `${show(r.neatMl)} mL`) : null, (read(mw) ?? 0) > 0 ? 'set Density' : 'set Mol. wt. & Density');
            setReadout(gReadSoln, r.solutionMl !== undefined ? (r.solutionMl < 1 ? `${show(r.solutionMl * 1000)} µL (${show(r.solutionMl)} mL)` : `${show(r.solutionMl)} mL`) : null, 'set Solution M');
            gReadEq.row.hidden = !lim;
            if (lim)
                setReadout(gReadEq, `${show(r.mmol / lim)} equiv`, '—');
            syncGuidedControl();
            this.refreshSaveState();
        };
        for (const [b, g] of sources) {
            b.input.addEventListener('input', () => {
                given = g;
                guidedKnown = g;
                equivTyped = false;
                solveAmounts();
            });
            // (the known amount in another unit is another amount: the equivalents follow it, typed or not)
            b.unit?.addEventListener('change', () => { if (g === given)
                equivTyped = false; solveAmounts(); });
        }
        for (const b of [mw, density, molarity, purity]) {
            b.input.addEventListener('input', () => {
                if (b === mw && document.activeElement === mw.input) {
                    const typedMw = read(mw);
                    // (a weight typed over a picked compound's is another compound: what was typed for that one goes)
                    if (otherCompound(this.activeMol, { mw: typedMw }))
                        this.forgetTyped();
                    this.activeMol = { ...(typedMw ? { mw: typedMw } : {}), fromCanvas: false };
                    this.renderMolBar();
                    // (one compound in both tabs: Make a Solution's box follows)
                    sMw.input.value = mw.input.value;
                    solveSolution();
                }
                solveAmounts();
            });
            b.unit?.addEventListener('change', solveAmounts);
        }
        const fromEquiv = () => {
            const lim = read(limiting), e = read(equiv);
            if (lim !== undefined && (e === undefined || !equivTyped)) {
                solveAmounts();
                return;
            }
            if (lim === undefined || e === undefined) {
                solveAmounts();
                return;
            }
            given = 'mmol';
            write(mmol, lim * e);
            solveAmounts();
        };
        equiv.input.addEventListener('input', () => { equivTyped = read(equiv) !== undefined; equivCalculated = false; fromEquiv(); });
        limiting.input.addEventListener('input', fromEquiv);
        limiting.unit.addEventListener('change', fromEquiv);
        // Guided mode event wiring
        for (const [k, btn] of gSegBtns) {
            btn.addEventListener('click', () => {
                guidedKnown = k;
                if (k === 'equiv') {
                    equivTyped = read(equiv) !== undefined;
                }
                else {
                    given = k;
                    equivTyped = false;
                }
                syncGuidedControl();
                solveAmounts();
                gValInput.focus();
            });
        }
        gValInput.addEventListener('input', () => {
            if (guidedKnown === 'equiv') {
                equiv.input.value = gValInput.value;
                equivTyped = read(equiv) !== undefined;
                equivCalculated = false;
                fromEquiv();
            }
            else {
                const srcBox = sources.find(([, g]) => g === guidedKnown)[0];
                srcBox.input.value = gValInput.value;
                given = guidedKnown;
                equivTyped = false;
                solveAmounts();
            }
        });
        gValUnit.addEventListener('change', () => {
            if (guidedKnown === 'equiv')
                return;
            const srcBox = sources.find(([, g]) => g === guidedKnown)[0];
            srcBox.unit.selectedIndex = Number(gValUnit.value) || 0;
            // (the known amount in another unit is another amount: typed equivalents follow it, as the
            // Standard unit box makes them)
            if (guidedKnown === given)
                equivTyped = false;
            solveAmounts();
        });
        // ==================== TAB 1: MAKE A SOLUTION ====================
        const sPage = makePage('Make a Solution');
        const sConc = box('Concentration', CONC, undefined, false, 'Conc.');
        const sVol = box('Volume', VOL, undefined, false, 'Vol.');
        const sMw = box('Mol. wt.', 'g/mol', undefined, false, 'MW');
        const sPurity = box('Purity', '%', undefined, false, 'Pur.');
        sPurity.input.max = '100';
        sPurity.input.value = '100';
        const sMass = box('Weigh out', MASS);
        sMass.input.readOnly = true;
        sMass.row.classList.add('calc-answer');
        const sGroup = el('div', 'calc-sec calc-sol-list');
        sGroup.append(sConc.row, sVol.row, sMw.row, sPurity.row);
        const sOut = el('div', 'calc-result-card calc-results');
        addInfo(sMass.row.querySelector('span'), 'Dissolve, then dilute to volume in a volumetric flask.');
        const sSub = el('div', 'calc-result-sub muted');
        sSub.hidden = true;
        sOut.append(sMass.row, sSub);
        sPage.append(sGroup, sOut);
        let lastSolMg;
        const solveSolution = () => {
            const c = read(sConc), v = read(sVol), m = read(sMw), p = read(sPurity) ?? 100;
            const mg = c !== undefined && v !== undefined && m ? solutionMass(c, v, m, p) : undefined;
            lastSolMg = mg !== undefined && Number.isFinite(mg) ? mg : undefined;
            write(sMass, lastSolMg);
            if (lastSolMg !== undefined) {
                const inG = sMass.unit.selectedIndex === 1;
                sSub.textContent = inG ? `(${show(lastSolMg)} mg)` : lastSolMg >= 100 ? `(${show(lastSolMg / 1000)} g)` : '';
                sSub.hidden = !sSub.textContent;
            }
            else {
                sSub.textContent = '';
                sSub.hidden = true;
            }
            this.refreshSaveState();
        };
        for (const b of [sConc, sVol, sMw, sPurity, sMass]) {
            b.input.addEventListener('input', () => {
                // a molecular weight typed over the selected compound's: the entry no longer names that compound or shows its structure
                if (b === sMw && document.activeElement === sMw.input) {
                    const typedMw = read(sMw);
                    if (otherCompound(this.activeMol, { mw: typedMw }))
                        this.forgetTyped();
                    this.activeMol = { ...(typedMw ? { mw: typedMw } : {}), fromCanvas: false };
                    this.renderMolBar();
                    mw.input.value = sMw.input.value;
                    solveAmounts();
                }
                solveSolution();
            });
            b.unit?.addEventListener('change', solveSolution);
        }
        // ==================== TAB 2: DILUTION ====================
        const dlPage = makePage('Dilution');
        const dlHead = el('div', 'calc-sec-head calc-std-only');
        dlHead.append(el('span', '', 'c₁ · V₁ = c₂ · V₂'), el('span', 'calc-subhint', 'Leave 1 blank'));
        // Guided "Solve for" picker for Dilution
        const dlGuidedTop = el('div', 'calc-guided-only calc-sec');
        const dlGuidedHead = el('div', 'calc-sec-head');
        dlGuidedHead.append(el('span', '', 'Solve for'));
        const dlSeg = el('div', 'calc-seg');
        const dlOpts = [['c1', 'Stock c₁'], ['v1', 'Stock V₁'], ['c2', 'Final c₂'], ['v2', 'Final V₂']];
        let dlTarget = 'v1';
        const dlSegBtns = new Map();
        for (const [k, lbl] of dlOpts) {
            const b = el('button', '', lbl);
            b.type = 'button';
            dlSeg.append(b);
            dlSegBtns.set(k, b);
        }
        dlGuidedTop.append(dlGuidedHead, dlSeg);
        const c1 = box('Stock concentration (c₁)', CONC, undefined, true, 'c₁', 'Stock concentration (<i>c</i><sub>1</sub>)');
        const v1 = box('Stock volume (V₁)', VOL, undefined, true, 'V₁', 'Stock volume (<i>V</i><sub>1</sub>)');
        const c2 = box('Final concentration (c₂)', CONC, undefined, true, 'c₂', 'Final concentration (<i>c</i><sub>2</sub>)');
        const v2 = box('Final volume (V₂)', VOL, undefined, true, 'V₂', 'Final volume (<i>V</i><sub>2</sub>)');
        addInfo(c1.row.querySelector('span'), 'Leave one box empty and it is calculated (c₁V₁ = c₂V₂).');
        const dStockCard = el('div', 'calc-dl-col');
        dStockCard.append(el('div', 'calc-dl-title calc-std-only', 'Stock (1)'), c1.row, v1.row);
        const dFinalCard = el('div', 'calc-dl-col');
        dFinalCard.append(el('div', 'calc-dl-title calc-std-only', 'Final (2)'), c2.row, v2.row);
        const dGroup = el('div', 'calc-dl-grid');
        dGroup.append(dStockCard, dFinalCard);
        const dlRecipe = el('div', 'calc-dl-recipe');
        dlRecipe.hidden = true;
        dlPage.append(dlHead, dlGuidedTop, dGroup, dlRecipe);
        const dBoxes = { c1, v1, c2, v2 };
        let blank = null;
        let lastDilutionSolved = null;
        const syncDilutionGuided = () => {
            for (const [k, b] of dlSegBtns)
                b.classList.toggle('on', k === dlTarget);
            for (const [k, b] of Object.entries(dBoxes)) {
                b.row.classList.toggle('calc-dl-target', this.look === 'guided' && k === dlTarget);
                // (in Guided view the box to find is the answer: typing in it would be wiped by the next sum)
                b.input.readOnly = this.look === 'guided' && k === dlTarget;
            }
        };
        const solveDilution = (typed) => {
            if (this.look === 'guided') {
                blank = dlTarget;
            }
            else if (typed && blank === typed) {
                blank = null;
            }
            const vals = Object.fromEntries(Object.entries(dBoxes).map(([k, b]) => [k, k === blank ? undefined : read(b)]));
            const r = dilution(vals);
            if (!r) {
                if (blank) {
                    write(dBoxes[blank], undefined);
                    dBoxes[blank].row.classList.remove('calc-answer');
                    if (dBoxes[blank].tag)
                        dBoxes[blank].tag.textContent = '';
                    if (this.look !== 'guided')
                        blank = null;
                }
                for (const b of Object.values(dBoxes))
                    if (b.tag && !b.row.classList.contains('calc-answer'))
                        b.tag.textContent = '';
                dlRecipe.hidden = true;
                lastDilutionSolved = null;
                syncDilutionGuided();
                this.refreshSaveState();
                return;
            }
            const k = Object.keys(dBoxes).find((x) => vals[x] === undefined);
            blank = k;
            for (const [n, b] of Object.entries(dBoxes)) {
                const isSolved = n === k;
                b.row.classList.toggle('calc-answer', isSolved);
                if (b.tag)
                    b.tag.textContent = isSolved ? '= solved' : '';
            }
            write(dBoxes[k], r[k]);
            lastDilutionSolved = { solved: r, missing: k };
            // Show practical bench mix (stock + solvent) when V2 >= V1
            if (r.v2 >= r.v1) {
                const u = unitLabel(v2, 'mL');
                const f = factor(v2);
                const stockDisp = show(r.v1 / f);
                const solvDisp = show(Math.max(0, (r.v2 - r.v1) / f));
                dlRecipe.textContent = `Bench mix: ${stockDisp} ${u} stock + ${solvDisp} ${u} solvent`;
                dlRecipe.hidden = false;
            }
            else {
                dlRecipe.hidden = true;
            }
            syncDilutionGuided();
            this.refreshSaveState();
        };
        for (const [k, btn] of dlSegBtns) {
            btn.addEventListener('click', () => {
                dlTarget = k;
                write(dBoxes[k], undefined);
                blank = k;
                solveDilution();
            });
        }
        for (const [k, b] of Object.entries(dBoxes)) {
            b.input.addEventListener('input', () => solveDilution(k));
            b.unit?.addEventListener('change', () => solveDilution());
        }
        // ==================== ACTION BAR & HISTORY ====================
        const actions = el('div', 'calc-actions');
        this.saveBtn = el('button', 'calc-save-btn', '+ Save to History');
        this.saveBtn.type = 'button';
        this.saveBtn.addEventListener('click', () => this.saveCurrentToHistory());
        const clearBtn = el('button', 'calc-clear-btn', 'Clear');
        clearBtn.type = 'button';
        clearBtn.title = 'Clear the values on this tab';
        clearBtn.addEventListener('click', () => this.clearCurrent());
        actions.append(this.saveBtn, clearBtn);
        this.historyDetails = el('details', 'calc-history');
        this.historyDetails.hidden = true;
        this.historySummary = el('summary', 'calc-history-sum');
        const histTools = el('div', 'calc-history-tools');
        this.copyAllBtn = el('button', '', 'Copy All');
        this.copyAllBtn.type = 'button';
        this.copyAllBtn.title = 'Copy all saved calculations to the clipboard';
        this.copyAllBtn.addEventListener('click', () => {
            if (!this.history.length)
                return;
            void copyText(formatHistoryText(this.history)).then((ok) => {
                this.copyAllBtn.textContent = ok ? 'Copied' : 'Copy Failed';
                setTimeout(() => { this.copyAllBtn.textContent = 'Copy All'; }, 900);
            });
        });
        const printBtn = el('button', '', 'Print');
        printBtn.type = 'button';
        printBtn.title = 'Print all saved calculations together';
        printBtn.addEventListener('click', () => {
            if (!this.history.length)
                return;
            const pages = formatHistoryPrintPages(this.history);
            if (this.opts.print)
                this.opts.print(pages);
            else
                window.print?.();
        });
        const clearHistBtn = el('button', '', 'Clear History');
        clearHistBtn.type = 'button';
        clearHistBtn.title = 'Remove all saved calculations from history';
        clearHistBtn.addEventListener('click', () => {
            this.history = [];
            this.renderHistory();
        });
        histTools.append(this.copyAllBtn, printBtn, clearHistBtn);
        this.historyList = el('ol', 'calc-history-list');
        this.historyDetails.append(this.historySummary, histTools, this.historyList);
        root.append(this.molBar, tabs, ...this.pages, actions, this.historyDetails);
        const pickTab = (n) => {
            lastTab = n;
            this.pages.forEach((p, i) => {
                p.hidden = i !== n;
                this.tabButtons[i].setAttribute('aria-selected', String(i === n));
            });
            this.refreshSaveState();
        };
        this.forgetTyped = () => { density.input.value = ''; molarity.input.value = ''; };
        this.applyMolMw = (val, other = false) => {
            const formatted = val.toFixed(2);
            mw.input.value = formatted;
            sMw.input.value = formatted;
            if (other)
                this.forgetTyped();
            solveAmounts();
            solveSolution();
        };
        this.updateView = () => {
            solveAmounts();
            solveSolution();
            solveDilution();
        };
        this.currentEntry = () => {
            const compoundName = this.activeMol.label
                ?? ((read(lastTab === 1 ? sMw : mw) ?? 0) > 0 ? `MW ${show(read(lastTab === 1 ? sMw : mw))} g/mol` : 'Reagent');
            if (lastTab === 0) {
                if (!lastAmountsSolved)
                    return null;
                const parts = [`${mmol.input.value} ${unitLabel(mmol)}`];
                if (lastAmountsSolved.massMg !== undefined && mass.input.value)
                    parts.push(`${mass.input.value} ${unitLabel(mass)}`);
                if (lastAmountsSolved.neatMl !== undefined && neat.input.value)
                    parts.push(`${neat.input.value} ${unitLabel(neat)} neat`);
                if (lastAmountsSolved.solutionMl !== undefined && soln.input.value)
                    parts.push(`${soln.input.value} ${unitLabel(soln)} soln`);
                const details = [];
                const mwVal = read(mw);
                if (mwVal && this.activeMol.label)
                    details.push(`${show(mwVal)} g/mol`);
                const purVal = read(purity);
                if (purVal && purVal < 100)
                    details.push(`${show(purVal)}% purity`);
                const eqVal = read(equiv);
                if (eqVal)
                    details.push(`${show(eqVal)} equiv`);
                return {
                    kind: 'amounts',
                    heading: compoundName,
                    summary: parts.join(' · '),
                    ...(details.length ? { detail: details.join(' · ') } : {}),
                    ...(this.activeMol.picture ? { picture: this.activeMol.picture } : {}),
                };
            }
            if (lastTab === 1) {
                if (lastSolMg === undefined || !sMass.input.value)
                    return null;
                const mwVal = read(sMw);
                const purVal = read(sPurity);
                const details = [`MW ${show(mwVal)} g/mol`];
                if (purVal && purVal < 100)
                    details.push(`${show(purVal)}% purity`);
                return {
                    kind: 'solution',
                    heading: this.activeMol.label ? `Solution (${this.activeMol.label})` : 'Make a Solution',
                    summary: `${sVol.input.value} ${unitLabel(sVol)} at ${sConc.input.value} ${unitLabel(sConc)} → Weigh out ${sMass.input.value} ${unitLabel(sMass)}`,
                    detail: details.join(' · '),
                    ...(this.activeMol.picture ? { picture: this.activeMol.picture } : {}),
                };
            }
            if (!lastDilutionSolved)
                return null;
            const { solved } = lastDilutionSolved;
            const volU = unitLabel(v2, 'mL');
            const volF = factor(v2);
            const mix = solved.v2 >= solved.v1
                ? ` (${show(solved.v1 / volF)} ${volU} stock + ${show(Math.max(0, (solved.v2 - solved.v1) / volF))} ${volU} solvent)`
                : '';
            return {
                kind: 'dilution',
                heading: 'Dilution',
                summary: `${c1.input.value} ${unitLabel(c1)} × ${v1.input.value} ${unitLabel(v1)} → ${c2.input.value} ${unitLabel(c2)} × ${v2.input.value} ${unitLabel(v2)}${mix}`,
            };
        };
        this.clearCurrent = () => {
            if (lastTab === 0) {
                for (const [b] of sources)
                    b.input.value = '';
                limiting.input.value = '';
                equiv.input.value = '';
                gValInput.value = '';
                equivTyped = false;
                equivCalculated = false;
                solveAmounts();
            }
            else if (lastTab === 1) {
                sConc.input.value = '';
                sVol.input.value = '';
                solveSolution();
            }
            else {
                for (const b of Object.values(dBoxes))
                    b.input.value = '';
                blank = null;
                solveDilution();
            }
            this.focusFirst();
        };
        this.focusFirst = () => {
            const target = lastTab === 0
                ? (this.look === 'guided' ? gValInput : (read(mw) ? mmol.input : mw.input))
                : lastTab === 1
                    ? sConc.input
                    : (this.look === 'guided' && dlTarget === 'c1' ? v1.input : c1.input);
            target.focus();
        };
        this.renderMolBar();
        pickTab(lastTab);
        this.updateView();
    }
    refreshSaveState() {
        if (!this.saveBtn)
            return;
        const ok = !!this.currentEntry?.();
        this.saveBtn.disabled = !ok;
        this.saveBtn.title = ok
            ? 'Save this calculation to the history list below so you can copy or print several calculations together'
            : 'Enter values to calculate a result before saving it to history';
    }
    saveCurrentToHistory() {
        const entry = this.currentEntry();
        if (!entry)
            return;
        this.history.push({ id: this.nextHistoryId++, ...entry });
        this.historyDetails.open = true;
        this.renderHistory();
    }
    renderHistory() {
        this.hideMolTip();
        const n = this.history.length;
        this.historyDetails.hidden = n === 0;
        this.historySummary.textContent = `Saved History (${n})`;
        this.historyList.replaceChildren(...this.history.map((it) => {
            const li = el('li', 'calc-history-item');
            const body = el('div', 'calc-history-body');
            const head = el('strong', 'calc-history-head', it.heading);
            if (it.picture) {
                head.classList.add('has-pic');
                head.tabIndex = 0;
                const cap = [it.heading, it.detail].filter(Boolean).join(' · ');
                this.wireStructureHover(head, () => ({ picture: it.picture, caption: cap }));
            }
            body.append(head, el('span', 'calc-history-main', it.summary));
            if (it.detail)
                body.append(el('span', 'calc-history-detail muted', it.detail));
            const copyOne = el('button', 'calc-history-act', 'Copy');
            copyOne.type = 'button';
            copyOne.title = 'Copy this calculation';
            copyOne.addEventListener('click', () => {
                void copyText(`${it.heading}: ${it.summary}${it.detail ? ` (${it.detail})` : ''}`).then((ok) => {
                    copyOne.textContent = ok ? '✓' : 'Copy Failed';
                    setTimeout(() => { copyOne.textContent = 'Copy'; }, 700);
                });
            });
            const del = el('button', 'calc-history-del', '×');
            del.type = 'button';
            del.title = 'Remove from history';
            del.setAttribute('aria-label', `Remove ${it.heading} from history`);
            del.addEventListener('click', () => {
                this.history = this.history.filter((x) => x.id !== it.id);
                this.renderHistory();
            });
            li.append(body, copyOne, del);
            return li;
        }));
    }
}
let standalonePane = null;
/** Open the floating Lab Calculator pane (used by standalone callers and tests). */
export function showLabCalculator(start = {}, opts) {
    if (!standalonePane || !standalonePane.box.el.isConnected) {
        standalonePane = new LabCalculatorPane(opts);
    }
    else if (opts?.look) {
        standalonePane.setLook(opts.look);
    }
    return standalonePane.show(start);
}
