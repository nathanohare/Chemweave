// Contextual quick-controls card beside a selected diagram frame on the Canvas:
// - SmartArt Diagram (`sh.diagram`): live Outline Table with hierarchy-aware indent/outdent,
//   inline text inputs, per-row structure button, and + Add Item / Edit… footer.
// - Energy Diagram (`sh.energy`): simplified Bulk Table (pathway selector, Species + Energy rows,
//   + Species / Edit… footer) plus a top-right Gear Settings Flyout in `popupHost()`.
// - Coordination / MO / Newman / Crystal / TLC / Gel frames: 1-click scientific quick controls.
import { radioArrowKeys, rovingTabStop } from './radio-keys';
import { isTsLabel, labelParts, nextTsName } from '../design/energy';
import { HARTREE } from '../chem/qm-output';
import { GEL_LOOKS, TLC_LOOKS } from '../design/plates';
import { DIAGRAM_BY_ID, diagramStructureLines, readDiagramStructures, } from '../design/diagrams';
import { fromRows, rowIcon, rowLane, rowsOf, setRowIcon, usesHierarchy, } from '../design/diagram-rows';
import { MO_ATOMS, MO_CUSTOM, MO_MOLECULES, MO_TWO_ATOMS, moCounts, moMolecule, moParts, moPeriod, moSides, parseMarkup, setMolecule, setSides, } from '../design/mo';
import { D_GEOMETRIES, dReadout, dSplitChemWarning, ionD, lfseMarkup, setDSplit, spinMatters, splitLevels, supDigits, } from '../design/dsplit';
import { popupHost } from './popup-host';
const SUP_DIGITS = {
    0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹',
    '+': '⁺', '−': '⁻', '-': '⁻',
};
const ENERGY_UNITS = [
    ['kcal/mol', 'kcal/mol'],
    ['kJ/mol', 'kJ/mol'],
    ['eV', 'eV'],
];
/** Markup as plain text with Unicode superscripts (Co³⁺, d⁶). */
function supText(markup) {
    return parseMarkup(markup)
        .map((p) => (p.sup && [...p.text].every((c) => c in SUP_DIGITS) ? [...p.text].map((c) => SUP_DIGITS[c]).join('') : p.text))
        .join('');
}
/** Rich text (markup or older diagram text) appended into an element with real sub and sup nodes. */
function richInto(mo, text, into) {
    for (const p of moParts(mo, text)) {
        if (p.sub || p.sup) {
            const el = document.createElement(p.sub ? 'sub' : 'sup');
            el.textContent = p.text;
            into.append(el);
        }
        else
            into.append(p.text);
    }
}
function isSupportedFrame(sh) {
    if (!sh || sh.smart)
        return false;
    return !!(sh.energy || sh.plate || sh.newman || sh.torsion || sh.diagram);
}
function isSawhorse(d) {
    return d.kind === 'sawhorse' || d.look.kind === 'sawhorse';
}
function moCanMix(mo) {
    if (moMolecule(mo.molecule))
        return false;
    const sides = moSides(mo);
    const A = MO_ATOMS.find((a) => a.id === sides.left);
    const B = MO_ATOMS.find((a) => a.id === sides.right);
    return !!A && !!B && !A.orbital && !B.orbital && A.orbitals.length > 1 && B.orbitals.length > 1;
}
/** Convert an `EnergyData`'s finite energies when switching between kcal/mol, kJ/mol and eV. */
function convertEnergyUnit(d, nextUnit) {
    if (d.unit === nextUnit)
        return { unit: nextUnit };
    const toK = HARTREE[nextUnit];
    const fromK = HARTREE[d.unit];
    if (!toK || !fromK)
        return { unit: nextUnit };
    const ratio = toK / fromK;
    const round3 = (v) => Math.round(v * 1000) / 1000;
    const paths = d.paths.map((p) => {
        // the first imported energy is the zero only while every imported state still sits where it says
        // (a state typed over keeps no eh, and the zero may have been that one): otherwise every energy is scaled
        const first = p.points.find((pt) => pt.eh !== undefined)?.eh;
        const refEh = first !== undefined && p.points.every((pt) => pt.eh === undefined || pt.g === null || !isFinite(pt.g) || Math.abs((pt.eh - first) * fromK - pt.g) <= 0.01) ? first : undefined;
        const points = p.points.map((pt) => {
            if (pt.eh !== undefined && refEh !== undefined) {
                return { ...pt, g: round3((pt.eh - refEh) * toK) };
            }
            if (pt.g !== null && isFinite(pt.g)) {
                return { ...pt, g: round3(pt.g * ratio) };
            }
            return { ...pt };
        });
        return { ...p, points };
    });
    return { unit: nextUnit, paths };
}
/** Parse a typed energy string (accepting Unicode minus `−` / `–` and decimal comma). */
function parseEnergyInput(raw) {
    const s = raw.trim().replace(/[−–]/g, '-').replace(/,/g, '.');
    if (!s)
        return { valid: true, value: null, incomplete: false };
    if (s === '-' || s === '+' || s === '.' || s === '-.' || s === '+.' || /\.$/.test(s)) {
        return { valid: false, value: null, incomplete: true };
    }
    const v = Number(s);
    return isFinite(v) ? { valid: true, value: v, incomplete: false } : { valid: false, value: null, incomplete: false };
}
/** Sensible default label for a newly appended top-level diagram item. */
function nextDiagramItemLabel(d, nextNumber) {
    const cat = DIAGRAM_BY_ID.get(d.layout)?.category;
    const stepLike = cat === 'Process' || cat === 'Cycle';
    const word = stepLike ? `Step ${nextNumber}` : `Item ${nextNumber}`;
    if (d.layout === 'swimlane') {
        const lastLane = rowsOf(d)
            .filter((r) => r.level === 0)
            .map((r) => rowLane(r).lane)
            .filter(Boolean)
            .pop();
        return lastLane ? `${lastLane}: ${word}` : word;
    }
    return word;
}
/** Sensible next species name & energy when appending a state to an Energy Diagram pathway. */
function nextEnergySpecies(d, pathIdx) {
    const pts = d.paths[pathIdx]?.points ?? [];
    const existing = new Set(pts.map((p) => p.label.trim()).filter(Boolean));
    const shown = pts.filter((p) => p.g !== null && isFinite(p.g));
    const last = shown[shown.length - 1];
    const lastIsPeak = !!last && isTsLabel(last.label, last.rich);
    let label = `Species ${pts.length + 1}`;
    if (!lastIsPeak) {
        label = nextTsName(existing);
    }
    else if (!existing.has('P')) {
        label = 'P';
    }
    else if (!existing.has('Int')) {
        label = 'Int';
    }
    else {
        for (let k = 1; k <= 99; k++) {
            if (!existing.has(`Int${k}`)) {
                label = `Int${k}`;
                break;
            }
        }
    }
    const baseG = last?.g ?? 0;
    const g = Math.round((baseG + (lastIsPeak ? -6 : 8)) * 10) / 10;
    return { label, g };
}
function outlineRowDisplay(row, layout) {
    if (/^\[\s*\]$/.test(row.label.trim()))
        return '';
    if (layout === 'icon-list' && row.level === 0)
        return rowIcon(row).words;
    return row.label;
}
function applyOutlineRowText(prev, rawText, layout) {
    const trimmed = rawText.trim();
    if (!trimmed) {
        if (layout === 'icon-list' && prev.level === 0) {
            const ic = rowIcon(prev).icon;
            return ic ? { level: prev.level, label: `[${ic}]` } : { level: prev.level, label: '[]' };
        }
        return { level: prev.level, label: '[]' };
    }
    if (layout === 'icon-list' && prev.level === 0) {
        const ic = rowIcon(prev).icon;
        const base = {
            level: prev.level,
            label: rawText,
            ...(prev.rich && labelParts(rawText, prev.rich) === prev.rich ? { rich: prev.rich } : {}),
        };
        return setRowIcon(base, ic);
    }
    return {
        level: prev.level,
        label: rawText,
        ...(prev.rich && labelParts(rawText, prev.rich) === prev.rich ? { rich: prev.rich } : {}),
    };
}
export class DiagramPane {
    hooks;
    el;
    shownId = null;
    drawnKey = '';
    structKey = '';
    folded = false;
    energyPathIdx = 0;
    settingsFly = null;
    closeFlyListeners = null;
    constructor(hooks) {
        this.hooks = hooks;
        this.el = document.createElement('div');
        this.el.className = 'diagram-pane';
        this.el.hidden = true;
        this.el.setAttribute('role', 'region');
        this.el.setAttribute('aria-label', 'Diagram Quick Controls');
        this.el.addEventListener('keydown', (e) => { if (e.key !== 'Escape')
            e.stopPropagation(); });
        this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
        popupHost().append(this.el);
    }
    get isFolded() { return this.folded; }
    setFolded(on) {
        if (this.folded === on)
            return;
        this.folded = on;
        if (on)
            this.closeSettingsFly();
        this.drawnKey = '';
        this.refresh();
    }
    hide() {
        this.closeSettingsFly();
        if (this.shownId === null && this.el.hidden)
            return;
        this.shownId = null;
        this.drawnKey = '';
        this.structKey = '';
        this.el.hidden = true;
    }
    closeSettingsFly() {
        if (this.closeFlyListeners) {
            const cleanup = this.closeFlyListeners;
            this.closeFlyListeners = null;
            cleanup();
        }
        if (this.settingsFly) {
            this.settingsFly.remove();
            this.settingsFly = null;
        }
        const gear = this.el.querySelector('.dp-gear');
        if (gear) {
            gear.classList.remove('on');
            gear.setAttribute('aria-expanded', 'false');
        }
    }
    placeSettingsFly() {
        if (!this.settingsFly)
            return;
        const gear = this.el.querySelector('.dp-gear');
        if (!gear)
            return;
        const host = popupHost();
        if (this.settingsFly.parentElement !== host)
            host.append(this.settingsFly);
        const gr = gear.getBoundingClientRect();
        const pr = this.el.getBoundingClientRect();
        const fw = this.settingsFly.offsetWidth || 236;
        const fh = this.settingsFly.offsetHeight || 248;
        let left = pr.right + 6;
        if (left + fw > window.innerWidth - 6)
            left = Math.max(6, pr.left - fw - 6);
        if (left + fw > window.innerWidth - 6)
            left = Math.max(6, gr.right - fw);
        let top = Math.max(6, Math.min(gr.bottom + 4, window.innerHeight - fh - 6));
        if (pr.right + 6 + fw <= window.innerWidth - 6 || pr.left - fw - 6 >= 6) {
            top = Math.max(6, Math.min(pr.top, window.innerHeight - fh - 6));
        }
        this.settingsFly.style.left = `${Math.round(left)}px`;
        this.settingsFly.style.top = `${Math.round(top)}px`;
    }
    openSettingsFly(id, gear) {
        if (this.settingsFly) {
            this.closeSettingsFly();
            return;
        }
        const sh = this.hooks.doc().shapes.get(id);
        if (!sh?.energy)
            return;
        const fly = document.createElement('div');
        fly.className = 'dp-settings-fly';
        fly.setAttribute('role', 'dialog');
        fly.setAttribute('aria-label', 'Energy Diagram Settings');
        fly.addEventListener('pointerdown', (e) => e.stopPropagation());
        fly.addEventListener('keydown', (e) => { if (e.key !== 'Escape')
            e.stopPropagation(); });
        const addFlySelect = (field, label, opts, onChange) => {
            const row = document.createElement('label');
            row.className = 'dp-row';
            const span = document.createElement('span');
            span.className = 'dp-label';
            span.textContent = label;
            const sel = document.createElement('select');
            sel.dataset.dpField = field;
            for (const [v, text] of opts)
                sel.append(new Option(text, v));
            sel.addEventListener('change', () => onChange(sel.value));
            row.append(span, sel);
            fly.append(row);
            return sel;
        };
        const addFlyCheck = (field, label, onChange) => {
            const row = document.createElement('label');
            row.className = 'dp-row dp-check';
            const box = document.createElement('input');
            box.type = 'checkbox';
            box.dataset.dpField = field;
            box.addEventListener('change', () => onChange(box.checked));
            const span = document.createElement('span');
            span.textContent = label;
            row.append(box, span);
            fly.append(row);
            return box;
        };
        const addFlyText = (field, label, placeholder, onCommit) => {
            const row = document.createElement('label');
            row.className = 'dp-row';
            const span = document.createElement('span');
            span.className = 'dp-label';
            span.textContent = label;
            const inp = document.createElement('input');
            inp.type = 'text';
            inp.dataset.dpField = field;
            inp.placeholder = placeholder;
            inp.setAttribute('aria-label', label);
            inp.addEventListener('input', () => onCommit(inp.value));
            inp.addEventListener('change', () => onCommit(inp.value));
            inp.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    onCommit(inp.value);
                }
            });
            row.append(span, inp);
            fly.append(row);
            return inp;
        };
        const patchLook = (lkPatch) => {
            const cur = this.hooks.doc().shapes.get(id)?.energy;
            if (!cur)
                return;
            const nextLook = { ...cur.look, ...lkPatch };
            for (const k of Object.keys(nextLook)) {
                if (nextLook[k] === undefined || nextLook[k] === '')
                    delete nextLook[k];
            }
            this.hooks.restyleEnergy(id, { look: Object.keys(nextLook).length ? nextLook : undefined });
        };
        addFlySelect('style', 'Joined By', [['levels', 'Levels'], ['curve', 'Smooth curve']], (v) => {
            this.hooks.restyleEnergy(id, { style: v });
        });
        const unitOpts = [...ENERGY_UNITS];
        if (!unitOpts.some(([u]) => u === sh.energy.unit))
            unitOpts.push([sh.energy.unit, sh.energy.unit]);
        addFlySelect('unit', 'Unit', unitOpts, (v) => {
            const cur = this.hooks.doc().shapes.get(id)?.energy;
            if (!cur)
                return;
            this.hooks.restyleEnergy(id, convertEnergyUnit(cur, v));
        });
        addFlyCheck('values', 'Show Energies', (v) => this.hooks.restyleEnergy(id, { values: v }));
        addFlyCheck('barrier', 'Largest Barrier', (v) => this.hooks.restyleEnergy(id, { barrier: v }));
        addFlyCheck('overall', 'Overall Change', (v) => this.hooks.restyleEnergy(id, { overall: v }));
        addFlyCheck('axis', 'Axes', (v) => this.hooks.restyleEnergy(id, { axis: v }));
        addFlyText('yLabel', 'Y-Axis Label', 'ΔG (kcal mol⁻¹)', (v) => patchLook({ yTitle: v.trim() || undefined }));
        addFlyText('xLabel', 'X-Axis Label', 'Reaction coordinate', (v) => patchLook({ xTitle: v.trim() || undefined }));
        this.settingsFly = fly;
        popupHost().append(fly);
        gear.classList.add('on');
        gear.setAttribute('aria-expanded', 'true');
        this.syncEnergySettingsFly(sh.energy, null);
        this.placeSettingsFly();
        const onDocDown = (e) => {
            const t = e.target;
            const curGear = this.el.querySelector('.dp-gear');
            if (t && !fly.contains(t) && (!curGear || !curGear.contains(t))) {
                this.closeSettingsFly();
            }
        };
        const onEsc = (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                this.closeSettingsFly();
                this.el.querySelector('.dp-gear')?.focus();
            }
        };
        document.addEventListener('pointerdown', onDocDown, true);
        document.addEventListener('keydown', onEsc, true);
        this.closeFlyListeners = () => {
            document.removeEventListener('pointerdown', onDocDown, true);
            document.removeEventListener('keydown', onEsc, true);
        };
    }
    syncEnergySettingsFly(d, keepFocused) {
        const fly = this.settingsFly;
        if (!fly)
            return;
        const setSel = (field, value) => {
            const sel = fly.querySelector(`select[data-dp-field="${field}"]`);
            if (!sel)
                return;
            if (![...sel.options].some((o) => o.value === value))
                sel.append(new Option(value, value));
            if (sel.value !== value)
                sel.value = value;
        };
        const setChk = (field, value) => {
            const box = fly.querySelector(`input[data-dp-field="${field}"]`);
            if (box)
                box.checked = value;
        };
        const setTxt = (field, value) => {
            const inp = fly.querySelector(`input[data-dp-field="${field}"]`);
            if (inp && inp !== keepFocused && inp.value !== value)
                inp.value = value;
        };
        setSel('style', d.style);
        setSel('unit', d.unit);
        setChk('values', d.values);
        setChk('barrier', d.barrier);
        setChk('overall', !!d.overall);
        setChk('axis', d.axis);
        setTxt('yLabel', d.look?.yTitle ?? '');
        setTxt('xLabel', d.look?.xTitle ?? '');
        const yIn = fly.querySelector('input[data-dp-field="yLabel"]');
        if (yIn)
            yIn.placeholder = `${d.quantity} (${d.unit.replace('/mol', ' mol⁻¹')})`;
    }
    refresh() {
        if (!this.hooks.shown()) {
            this.hide();
            return;
        }
        const id = this.hooks.selected();
        if (id === null) {
            this.hide();
            return;
        }
        const doc = this.hooks.doc();
        const sh = doc.shapes.get(id);
        if (!isSupportedFrame(sh)) {
            this.hide();
            return;
        }
        if (this.shownId !== null && this.shownId !== id) {
            this.closeSettingsFly();
            this.energyPathIdx = 0;
        }
        else if (!sh.energy && this.settingsFly) {
            this.closeSettingsFly();
        }
        const host = popupHost();
        if (this.el.parentElement !== host)
            host.append(this.el);
        const key = `${id}|${doc.version}|${this.folded}`;
        const nextStruct = this.structureOf(sh);
        const active = document.activeElement;
        const inPaneOrFly = !!active && (this.el.contains(active) || (this.settingsFly?.contains(active) ?? false));
        const focusedField = inPaneOrFly && (active.tagName === 'INPUT' || active.tagName === 'SELECT')
            ? active.dataset.dpField ?? ''
            : null;
        if (this.shownId === id && focusedField !== null && nextStruct === this.structKey) {
            if (key !== this.drawnKey) {
                this.drawnKey = key;
                this.syncValues(sh, active);
            }
            this.place();
            return;
        }
        // (a radio button in the pane, such as Spin, chosen with the arrow keys: the focus goes to the
        // group's chosen button once the pane is drawn again, not to the page)
        const radioGroup = inPaneOrFly && active.getAttribute('role') === 'radio' ? active.closest('[role=radiogroup]')?.getAttribute('aria-label') ?? null : null;
        if (this.shownId !== id || key !== this.drawnKey || nextStruct !== this.structKey) {
            const flyWasInActive = !!active && (this.settingsFly?.contains(active) ?? false);
            this.render(id, sh, key, nextStruct);
            if (focusedField) {
                const root = flyWasInActive && this.settingsFly ? this.settingsFly : this.el;
                root.querySelector(`[data-dp-field="${focusedField}"]`)?.focus();
            }
            else if (radioGroup !== null && this.shownId === id) {
                const root = flyWasInActive && this.settingsFly ? this.settingsFly : this.el;
                const group = [...root.querySelectorAll('[role=radiogroup]')].find((g) => g.getAttribute('aria-label') === radioGroup);
                [...(group?.querySelectorAll('[role=radio]') ?? [])].find((b) => b.tabIndex === 0)?.focus();
            }
        }
        this.place();
    }
    place() {
        if (this.shownId === null || this.el.hidden)
            return;
        const sh = this.hooks.doc().shapes.get(this.shownId);
        if (!sh) {
            this.hide();
            return;
        }
        const r = this.hooks.screenRect({
            x1: Math.min(sh.x1, sh.x2),
            y1: Math.min(sh.y1, sh.y2),
            x2: Math.max(sh.x1, sh.x2),
            y2: Math.max(sh.y1, sh.y2),
        });
        const area = this.hooks.area();
        const w = this.el.offsetWidth || (this.folded ? 28 : 220);
        const h = this.el.offsetHeight || (this.folded ? 28 : 160);
        let x = r.x2 + 10;
        if (x + w > area.x2 - 4)
            x = Math.max(area.x1 + 4, r.x1 - w - 10);
        x = Math.min(x, area.x2 - w - 4);
        x = Math.max(area.x1 + 4, x);
        const y = Math.max(area.y1 + 4, Math.min(r.y1, area.y2 - h - 4));
        this.el.style.left = `${Math.round(x)}px`;
        this.el.style.top = `${Math.round(y)}px`;
        this.placeSettingsFly();
    }
    structureOf(sh) {
        if (this.folded)
            return 'folded';
        if (sh.plate?.kind === 'mo' && sh.plate.mo?.dsplit)
            return 'dsplit';
        if (sh.plate?.kind === 'mo' && sh.plate.mo) {
            const mo = sh.plate.mo;
            const unknownMol = mo.molecule && !moMolecule(mo.molecule) ? mo.molecule : '';
            return `mo:${!!moMolecule(mo.molecule)}:${moCanMix(mo)}:${unknownMol}`;
        }
        if (sh.energy) {
            const d = sh.energy;
            const pIdx = Math.min(this.energyPathIdx, Math.max(0, d.paths.length - 1));
            const n = Math.max(0, ...d.paths.map((p) => p.points.length));
            const customUnit = ENERGY_UNITS.some(([u]) => u === d.unit) ? '' : d.unit;
            return `energy:${d.paths.length}:${pIdx}:${n}:${customUnit}`;
        }
        if (sh.newman)
            return `newman:${isSawhorse(sh.newman) ? 'sawhorse' : 'newman'}`;
        if (sh.torsion)
            return 'torsion';
        if (sh.diagram) {
            const d = sh.diagram;
            const rows = rowsOf(d);
            const held = Object.keys(readDiagramStructures(this.hooks.doc(), sh.id)).sort().join(',');
            const slots = [...diagramStructureLines(d)].sort((a, b) => a - b).join(',');
            return `diagram:${d.layout}:${rows.length}:${rows.map((r) => r.level).join(',')}:${held}:${slots}`;
        }
        if (sh.plate)
            return `plate:${sh.plate.kind}:${!!sh.plate.crystal}`;
        return '';
    }
    titleOf(sh) {
        if (sh.plate?.kind === 'mo' && sh.plate.mo?.dsplit)
            return 'd-Orbital Splitting';
        if (sh.plate?.kind === 'mo')
            return 'MO Diagram';
        if (sh.energy)
            return 'Energy Diagram';
        if (sh.newman)
            return isSawhorse(sh.newman) ? 'Sawhorse Projection' : 'Newman Projection';
        if (sh.torsion)
            return 'Torsional Chart';
        if (sh.diagram)
            return 'Diagram';
        if (sh.plate?.kind === 'crystal')
            return 'Crystal Structure';
        if (sh.plate?.kind === 'tlc')
            return 'TLC Plate';
        return 'Gel';
    }
    render(id, sh, key, structKey) {
        this.shownId = id;
        this.drawnKey = key;
        this.structKey = structKey;
        this.el.hidden = false;
        this.el.classList.toggle('is-folded', this.folded);
        this.el.classList.toggle('is-diagram-outline', !this.folded && !!sh.diagram);
        this.el.classList.toggle('is-energy-pane', !this.folded && !!sh.energy);
        this.el.replaceChildren();
        if (this.folded) {
            const unfold = document.createElement('button');
            unfold.type = 'button';
            unfold.className = 'dp-unfold';
            unfold.textContent = '›';
            unfold.title = 'Show Diagram Controls';
            unfold.setAttribute('aria-label', 'Expand quick controls');
            unfold.addEventListener('click', () => {
                this.folded = false;
                this.drawnKey = '';
                this.refresh();
            });
            this.el.append(unfold);
            return;
        }
        const head = document.createElement('div');
        head.className = 'dp-head';
        const title = document.createElement('span');
        title.className = 'dp-title';
        title.textContent = this.titleOf(sh);
        head.append(title);
        if (sh.energy) {
            const gear = document.createElement('button');
            gear.type = 'button';
            gear.className = 'dp-gear';
            if (this.settingsFly)
                gear.classList.add('on');
            gear.textContent = '⚙';
            gear.title = 'Settings';
            gear.setAttribute('aria-label', 'Energy Diagram Settings');
            gear.setAttribute('aria-expanded', String(!!this.settingsFly));
            gear.addEventListener('click', () => this.openSettingsFly(id, gear));
            head.append(gear);
        }
        const fold = document.createElement('button');
        fold.type = 'button';
        fold.className = 'dp-fold';
        if (sh.energy)
            fold.style.marginLeft = '0';
        fold.textContent = '‹';
        fold.title = 'Collapse';
        fold.setAttribute('aria-label', 'Collapse quick controls');
        fold.addEventListener('click', () => {
            this.setFolded(true);
        });
        head.append(fold);
        const body = document.createElement('div');
        body.className = 'dp-body';
        this.buildControls(id, sh, body);
        const foot = document.createElement('div');
        foot.className = 'dp-foot';
        if (sh.diagram) {
            const addBtn = document.createElement('button');
            addBtn.type = 'button';
            addBtn.className = 'dp-act-btn dp-foot-add';
            addBtn.dataset.dpAct = 'add-item';
            addBtn.textContent = '+ Add Item';
            addBtn.title = 'Add another item to the diagram';
            addBtn.addEventListener('click', () => {
                const cur = this.hooks.doc().shapes.get(id)?.diagram;
                if (!cur)
                    return;
                const rows = rowsOf(cur);
                const topLevel = usesHierarchy(cur.layout) && rows.length ? Math.min(...rows.map((r) => r.level)) : 0;
                const topCount = rows.filter((r) => r.level <= topLevel).length;
                const nextRows = [...rows, { level: topLevel, label: nextDiagramItemLabel(cur, topCount + 1) }];
                const next = fromRows(nextRows, cur.layout);
                this.hooks.restyleDiagram(id, { text: next.text, rich: next.rich });
                this.refresh();
                const inputs = this.el.querySelectorAll('.dp-outline-input');
                const last = inputs[inputs.length - 1];
                if (last) {
                    last.focus();
                    last.select();
                }
            });
            foot.append(addBtn);
        }
        else if (sh.energy) {
            const addSpBtn = document.createElement('button');
            addSpBtn.type = 'button';
            addSpBtn.className = 'dp-act-btn dp-foot-add';
            addSpBtn.dataset.dpAct = 'add-species';
            addSpBtn.textContent = '+ Species';
            addSpBtn.title = 'Add a species at the end of the pathway';
            addSpBtn.addEventListener('click', () => {
                const cur = this.hooks.doc().shapes.get(id)?.energy;
                if (!cur)
                    return;
                const pIdx = Math.min(this.energyPathIdx, Math.max(0, cur.paths.length - 1));
                const n = Math.max(0, ...cur.paths.map((p) => p.points.length));
                const suggested = nextEnergySpecies(cur, pIdx);
                const paths = cur.paths.map((p, j) => {
                    const pts = p.points.map((pt) => ({ ...pt }));
                    while (pts.length < n)
                        pts.push({ label: '', g: null });
                    pts.push(j === pIdx ? { label: suggested.label, g: suggested.g } : { label: '', g: null });
                    return { ...p, points: pts };
                });
                const patch = { paths };
                if (cur.xs?.length)
                    patch.xs = [...cur.xs, null];
                this.hooks.restyleEnergy(id, patch);
                this.refresh();
                const inputs = this.el.querySelectorAll('.dp-en-label');
                const last = inputs[inputs.length - 1];
                if (last) {
                    last.focus();
                    last.select();
                }
            });
            foot.append(addSpBtn);
        }
        else {
            const status = document.createElement('span');
            status.className = 'dp-status';
            foot.append(status);
        }
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.className = 'primary dp-edit';
        edit.textContent = 'Edit…';
        edit.addEventListener('click', () => this.hooks.edit(id));
        foot.append(edit);
        if (body.childElementCount > 0)
            this.el.append(head, body, foot);
        else
            this.el.append(head, foot);
        this.syncValues(sh, null);
    }
    buildControls(id, sh, body) {
        const addSelect = (field, label, opts, onChange, group) => {
            const row = document.createElement('label');
            row.className = 'dp-row';
            const span = document.createElement('span');
            span.className = 'dp-label';
            span.textContent = label;
            const sel = document.createElement('select');
            sel.dataset.dpField = field;
            let og = null;
            for (const [v, text] of opts) {
                const o = document.createElement('option');
                o.value = v;
                o.textContent = text;
                const g = group?.(v);
                if (!g) {
                    og = null;
                    sel.append(o);
                    continue;
                }
                if (og?.label !== g) {
                    og = document.createElement('optgroup');
                    og.label = g;
                    sel.append(og);
                }
                og.append(o);
            }
            sel.addEventListener('change', () => onChange(sel.value));
            row.append(span, sel);
            body.append(row);
            return sel;
        };
        const addCheck = (field, label, onChange) => {
            const row = document.createElement('label');
            row.className = 'dp-row dp-check';
            const box = document.createElement('input');
            box.type = 'checkbox';
            box.dataset.dpField = field;
            box.addEventListener('change', () => onChange(box.checked));
            const span = document.createElement('span');
            span.append(label);
            row.append(box, span);
            body.append(row);
            return box;
        };
        if (sh.plate?.kind === 'mo' && sh.plate.mo?.dsplit) {
            const curMo = () => this.hooks.doc().shapes.get(id)?.plate?.mo;
            const change = (patch) => {
                const m = curMo();
                if (m?.dsplit)
                    this.hooks.restylePlate(id, { mo: setDSplit(m, patch) });
            };
            addSelect('geometry', 'Geometry', D_GEOMETRIES.map((g) => [g.id, g.name]), (v) => change({ geometry: v }));
            const ionRow = document.createElement('div');
            ionRow.className = 'dp-row';
            const ionLabel = document.createElement('span');
            ionLabel.className = 'dp-label';
            ionLabel.textContent = 'Metal Ion';
            const inline = document.createElement('div');
            inline.className = 'dp-inline';
            const inp = document.createElement('input');
            inp.type = 'text';
            inp.className = 'dp-ion';
            inp.dataset.dpField = 'ion';
            inp.placeholder = 'Co³⁺';
            inp.setAttribute('aria-label', 'Metal Ion');
            const commitIon = () => {
                const m = curMo();
                if (!m?.dsplit)
                    return;
                const next = setDSplit(m, { ion: inp.value });
                if (next.dsplit.ion !== m.dsplit.ion || next.dsplit.d !== m.dsplit.d) {
                    this.hooks.restylePlate(id, { mo: next });
                }
            };
            inp.addEventListener('input', () => {
                if (ionD(inp.value) !== null)
                    commitIon();
            });
            inp.addEventListener('change', commitIon);
            inp.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    commitIon();
                }
            });
            inp.addEventListener('blur', () => {
                const ds = curMo()?.dsplit;
                if (ds)
                    inp.value = supText(ds.ion);
            });
            const dn = document.createElement('select');
            dn.className = 'dp-dn';
            dn.dataset.dpField = 'd';
            dn.setAttribute('aria-label', 'd Electrons');
            for (let k = 0; k <= 10; k++) {
                const o = document.createElement('option');
                o.value = String(k);
                o.textContent = `d${supText(`^{${k}}`)}`;
                dn.append(o);
            }
            dn.addEventListener('change', () => change({ d: Number(dn.value) }));
            inline.append(inp, dn);
            ionRow.append(ionLabel, inline);
            body.append(ionRow);
            const spinRow = document.createElement('div');
            spinRow.className = 'dp-row';
            const spinLabel = document.createElement('span');
            spinLabel.className = 'dp-label';
            spinLabel.textContent = 'Spin';
            const seg = document.createElement('div');
            seg.className = 'seg dp-seg';
            seg.setAttribute('role', 'radiogroup');
            seg.setAttribute('aria-label', 'Spin');
            for (const [v, text] of [['high', 'High'], ['low', 'Low']]) {
                const b = document.createElement('button');
                b.type = 'button';
                b.dataset.spin = v;
                b.textContent = text;
                b.setAttribute('role', 'radio');
                b.setAttribute('aria-checked', 'false');
                b.addEventListener('click', () => change({ spin: v }));
                seg.append(b);
            }
            radioArrowKeys(seg, () => [...seg.querySelectorAll('button[data-spin]')]);
            spinRow.append(spinLabel, seg);
            body.append(spinRow);
            const warnBox = document.createElement('div');
            warnBox.className = 'dp-warn';
            warnBox.hidden = true;
            const warnText = document.createElement('span');
            warnText.className = 'dp-warn-text';
            const fixBtn = document.createElement('button');
            fixBtn.type = 'button';
            fixBtn.className = 'dp-fix';
            fixBtn.addEventListener('click', () => {
                const m = curMo();
                const w = m ? dSplitChemWarning(m) : null;
                if (w)
                    change({ d: w.expected });
            });
            warnBox.append(warnText, fixBtn);
            body.append(warnBox);
            return;
        }
        if (sh.plate?.kind === 'mo' && sh.plate.mo) {
            const mo0 = sh.plate.mo;
            const curPlate = () => this.hooks.doc().shapes.get(id)?.plate;
            const kinds = [
                [MO_TWO_ATOMS, 'Two Atoms'],
                ...MO_MOLECULES.map((m) => [m.id, m.name]),
                [MO_CUSTOM, 'Custom'],
            ];
            if (mo0.molecule && !moMolecule(mo0.molecule))
                kinds.splice(kinds.length - 1, 0, [mo0.molecule, 'Other Molecule']);
            addSelect('molecule', 'Molecule', kinds, (v) => {
                const p = curPlate(), m = p?.mo;
                if (!p || !m)
                    return;
                const tall = Math.round(22 * this.hooks.doc().style.bondLength);
                this.hooks.restylePlate(id, { mo: setMolecule(m, v), ...(moMolecule(v) && p.h < tall ? { h: tall } : {}) });
            });
            if (!moMolecule(mo0.molecule)) {
                const opts = [...MO_ATOMS.map((a) => [a.id, a.name]), [MO_CUSTOM, 'Custom']];
                const groups = { 1: 'Hydrogen to Neon', 2: 'Hydrogen to Neon', 3: 'Sodium to Argon', 0: 'Single Orbitals' };
                const group = (v) => { const a = MO_ATOMS.find((x) => x.id === v); return a ? groups[moPeriod(a)] : undefined; };
                addSelect('left', 'Left', opts, (v) => {
                    const m = curPlate()?.mo;
                    if (m)
                        this.hooks.restylePlate(id, { mo: setSides(m, { left: v }) });
                }, group);
                addSelect('right', 'Right', opts, (v) => {
                    const m = curPlate()?.mo;
                    if (m)
                        this.hooks.restylePlate(id, { mo: setSides(m, { right: v }) });
                }, group);
                if (moCanMix(mo0)) {
                    addCheck('mixing', 'π Below σ', (v) => {
                        const m = curPlate()?.mo;
                        if (m)
                            this.hooks.restylePlate(id, { mo: setSides(m, { mixing: v }) });
                    });
                }
            }
            return;
        }
        if (sh.energy) {
            const d0 = sh.energy;
            const pIdx = Math.min(this.energyPathIdx, Math.max(0, d0.paths.length - 1));
            this.energyPathIdx = pIdx;
            if (d0.paths.length > 1) {
                const pathSel = document.createElement('select');
                pathSel.className = 'dp-path-sel';
                pathSel.dataset.dpField = 'energy-path';
                pathSel.setAttribute('aria-label', 'Pathway');
                d0.paths.forEach((p, j) => {
                    pathSel.append(new Option(p.name.trim() || `Route ${j + 1}`, String(j)));
                });
                pathSel.value = String(pIdx);
                pathSel.addEventListener('change', () => {
                    this.energyPathIdx = Number(pathSel.value) || 0;
                    this.drawnKey = '';
                    this.refresh();
                });
                body.append(pathSel);
            }
            const table = document.createElement('div');
            table.className = 'dp-energy-table';
            const n = Math.max(0, ...d0.paths.map((p) => p.points.length));
            const headRow = document.createElement('div');
            headRow.className = 'dp-energy-head';
            const spHead = document.createElement('span');
            spHead.textContent = 'Species';
            const enHead = document.createElement('span');
            enHead.textContent = `Energy (${d0.unit})`;
            enHead.dataset.dpRole = 'energy-col-head';
            headRow.append(spHead, enHead);
            table.append(headRow);
            for (let k = 0; k < n; k++) {
                const rowEl = document.createElement('div');
                rowEl.className = 'dp-energy-row';
                rowEl.dataset.row = String(k);
                const lblIn = document.createElement('input');
                lblIn.type = 'text';
                lblIn.className = 'dp-en-label';
                lblIn.dataset.dpField = `en-label-${k}`;
                lblIn.placeholder = `Species ${k + 1}`;
                lblIn.setAttribute('aria-label', `Species ${k + 1}`);
                const commitLabel = () => {
                    const cur = this.hooks.doc().shapes.get(id)?.energy;
                    if (!cur)
                        return;
                    const activePath = cur.paths[pIdx];
                    if (!activePath)
                        return;
                    const prevLabel = activePath.points[k]?.label ?? '';
                    if (lblIn.value === prevLabel)
                        return;
                    const paths = cur.paths.map((p, j) => {
                        if (j !== pIdx)
                            return p;
                        const points = p.points.map((pt) => ({ ...pt }));
                        while (points.length <= k)
                            points.push({ label: '', g: null });
                        const old = points[k];
                        const nextRich = old.rich && labelParts(lblIn.value, old.rich) === old.rich ? old.rich : undefined;
                        const { rich: _r, ...rest } = old;
                        points[k] = { ...rest, label: lblIn.value, ...(nextRich ? { rich: nextRich } : {}) };
                        return { ...p, points };
                    });
                    this.hooks.restyleEnergy(id, { paths });
                };
                lblIn.addEventListener('input', commitLabel);
                lblIn.addEventListener('change', commitLabel);
                lblIn.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        commitLabel();
                    }
                });
                const valIn = document.createElement('input');
                valIn.type = 'text';
                valIn.inputMode = 'decimal';
                valIn.className = 'dp-en-val';
                valIn.dataset.dpField = `en-val-${k}`;
                valIn.placeholder = '0.0';
                valIn.setAttribute('aria-label', `Energy ${k + 1}`);
                const commitEnergy = (final) => {
                    const parsed = parseEnergyInput(valIn.value);
                    if (!parsed.valid) {
                        if (final && !parsed.incomplete)
                            valIn.classList.add('unread');
                        return;
                    }
                    valIn.classList.remove('unread');
                    const cur = this.hooks.doc().shapes.get(id)?.energy;
                    if (!cur)
                        return;
                    const activePath = cur.paths[pIdx];
                    if (!activePath)
                        return;
                    if (parsed.value === null && !final)
                        return;
                    const prevG = activePath.points[k]?.g ?? null;
                    if (parsed.value === prevG)
                        return;
                    // Ensure at least one finite energy remains across the diagram before nulling out on blur
                    if (parsed.value === null) {
                        const otherFinite = cur.paths.some((p, j) => p.points.some((pt, m) => (j !== pIdx || m !== k) && pt.g !== null && isFinite(pt.g)));
                        if (!otherFinite)
                            return;
                    }
                    const paths = cur.paths.map((p, j) => {
                        if (j !== pIdx)
                            return p;
                        const points = p.points.map((pt) => ({ ...pt }));
                        while (points.length <= k)
                            points.push({ label: '', g: null });
                        const { eh: _eh, ...rest } = points[k];
                        points[k] = { ...rest, g: parsed.value };
                        return { ...p, points };
                    });
                    this.hooks.restyleEnergy(id, { paths });
                };
                valIn.addEventListener('input', () => commitEnergy(false));
                valIn.addEventListener('change', () => commitEnergy(true));
                valIn.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        commitEnergy(true);
                    }
                });
                rowEl.append(lblIn, valIn);
                if (n > 2) {
                    const delBtn = document.createElement('button');
                    delBtn.type = 'button';
                    delBtn.className = 'dp-row-del';
                    delBtn.dataset.dpAct = 'remove-species';
                    delBtn.textContent = '×';
                    delBtn.title = 'Remove species';
                    delBtn.setAttribute('aria-label', `Remove species ${k + 1}`);
                    delBtn.addEventListener('click', () => {
                        const cur = this.hooks.doc().shapes.get(id)?.energy;
                        if (!cur)
                            return;
                        const curN = Math.max(0, ...cur.paths.map((p) => p.points.length));
                        if (curN <= 2)
                            return;
                        const paths = cur.paths.map((p) => ({
                            ...p,
                            points: p.points.filter((_, idx) => idx !== k),
                        }));
                        const patch = { paths };
                        if (cur.xs?.length)
                            patch.xs = cur.xs.filter((_, idx) => idx !== k);
                        if (cur.brackets?.length) {
                            patch.brackets = cur.brackets
                                .filter((b) => b.from !== k && b.to !== k)
                                .map((b) => ({
                                ...b,
                                from: b.from > k ? b.from - 1 : b.from,
                                to: b.to > k ? b.to - 1 : b.to,
                            }));
                        }
                        this.hooks.restyleEnergy(id, patch);
                    });
                    rowEl.append(delBtn);
                }
                table.append(rowEl);
            }
            body.append(table);
            return;
        }
        if (sh.newman) {
            const saw = isSawhorse(sh.newman);
            addCheck('ideal', 'Idealized Angles', (v) => this.hooks.restyleNewman(id, { ideal: v }));
            if (!saw) {
                addCheck('auto', 'Auto-Scale Text', (v) => {
                    const tx = this.hooks.doc().shapes.get(id)?.newman?.look.text ?? { auto: false };
                    this.hooks.restyleNewman(id, { text: { ...tx, auto: v } });
                });
            }
            else {
                addCheck('wedges', 'Wedges', (v) => this.hooks.restyleNewman(id, { wedges: v }));
                addCheck('rs', 'R/S Labels', (v) => this.hooks.restyleNewman(id, { rs: v }));
            }
            return;
        }
        if (sh.torsion)
            return;
        if (sh.diagram) {
            const d0 = sh.diagram;
            const rows = rowsOf(d0);
            const hier = usesHierarchy(d0.layout);
            const heldStructs = readDiagramStructures(this.hooks.doc(), id);
            const validStructLines = diagramStructureLines(d0);
            const list = document.createElement('div');
            list.className = 'dp-outline-list';
            list.setAttribute('role', 'group');
            list.setAttribute('aria-label', 'Diagram outline');
            const rowInputs = [];
            rows.forEach((row, i) => {
                const shownLevel = hier ? row.level : 0;
                const rowEl = document.createElement('div');
                rowEl.className = 'dp-outline-row';
                rowEl.dataset.row = String(i);
                rowEl.dataset.level = String(shownLevel);
                rowEl.style.marginLeft = hier && row.level > 0 ? `${row.level * 12}px` : '0px';
                const changeLevel = (delta) => {
                    const cur = this.hooks.doc().shapes.get(id)?.diagram;
                    if (!cur || !usesHierarchy(cur.layout))
                        return;
                    const curRows = rowsOf(cur);
                    if (i >= curRows.length)
                        return;
                    const nextLevel = Math.max(0, curRows[i].level + delta);
                    if (nextLevel === curRows[i].level)
                        return;
                    curRows[i] = { ...curRows[i], level: nextLevel };
                    const next = fromRows(curRows, cur.layout);
                    // the attached structures go along (the lines keep their numbers), so one on a row that becomes a sub-bullet
                    // with no shape of its own is taken out in the same step, as the Diagram window does, rather than left stranded
                    const held = readDiagramStructures(this.hooks.doc(), id);
                    this.hooks.restyleDiagram(id, { text: next.text, rich: next.rich }, Object.keys(held).length ? held : undefined);
                    this.refresh();
                    this.el.querySelector(`input[data-dp-field="dg-row-${i}"]`)?.focus();
                };
                if (hier) {
                    const stepBtns = document.createElement('span');
                    stepBtns.className = 'dp-indent-btns dg-indent-btns';
                    const outdentBtn = document.createElement('button');
                    outdentBtn.type = 'button';
                    outdentBtn.className = 'dp-step-btn';
                    outdentBtn.dataset.dpAct = 'outdent';
                    outdentBtn.textContent = '⇤';
                    outdentBtn.disabled = row.level <= 0;
                    outdentBtn.title = 'Outdent (Shift+Tab)';
                    outdentBtn.setAttribute('aria-label', `Outdent item ${i + 1}`);
                    outdentBtn.addEventListener('click', () => changeLevel(-1));
                    const indentBtn = document.createElement('button');
                    indentBtn.type = 'button';
                    indentBtn.className = 'dp-step-btn';
                    indentBtn.dataset.dpAct = 'indent';
                    indentBtn.textContent = '⇥';
                    indentBtn.title = 'Indent (Tab)';
                    indentBtn.setAttribute('aria-label', `Indent item ${i + 1}`);
                    indentBtn.addEventListener('click', () => changeLevel(1));
                    stepBtns.append(outdentBtn, indentBtn);
                    rowEl.append(stepBtns);
                }
                const inp = document.createElement('input');
                inp.type = 'text';
                inp.className = 'dp-outline-input';
                inp.dataset.dpField = `dg-row-${i}`;
                inp.placeholder = `Item ${i + 1}`;
                inp.setAttribute('aria-label', `Item ${i + 1}`);
                const commitText = () => {
                    const cur = this.hooks.doc().shapes.get(id)?.diagram;
                    if (!cur)
                        return;
                    const curRows = rowsOf(cur);
                    if (i >= curRows.length)
                        return;
                    curRows[i] = applyOutlineRowText(curRows[i], inp.value, cur.layout);
                    const next = fromRows(curRows, cur.layout);
                    if (next.text !== cur.text || JSON.stringify(next.rich) !== JSON.stringify(cur.rich)) {
                        this.hooks.restyleDiagram(id, { text: next.text, rich: next.rich });
                    }
                };
                inp.addEventListener('input', commitText);
                inp.addEventListener('change', commitText);
                inp.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        commitText();
                        return;
                    }
                    if (e.key === 'Tab') {
                        if (hier) {
                            e.preventDefault();
                            commitText();
                            changeLevel(e.shiftKey ? -1 : 1);
                            return;
                        }
                        const nextIdx = i + (e.shiftKey ? -1 : 1);
                        if (nextIdx >= 0 && nextIdx < rowInputs.length) {
                            e.preventDefault();
                            rowInputs[nextIdx].focus();
                        }
                        return;
                    }
                    if (e.key === 'ArrowUp' && i > 0) {
                        e.preventDefault();
                        rowInputs[i - 1].focus();
                    }
                    else if (e.key === 'ArrowDown' && i < rowInputs.length - 1) {
                        e.preventDefault();
                        rowInputs[i + 1].focus();
                    }
                });
                let structBtn = null;
                if (validStructLines.has(i + 1)) {
                    structBtn = document.createElement('button');
                    structBtn.type = 'button';
                    structBtn.className = 'dp-struct-btn';
                    structBtn.dataset.dpAct = 'struct';
                    const st = heldStructs[String(i + 1)];
                    if (st?.atoms.length) {
                        structBtn.classList.add('has-struct');
                        if (this.hooks.thumbStructure) {
                            const pic = document.createElement('canvas');
                            pic.width = 28;
                            pic.height = 18;
                            structBtn.append(pic);
                            this.hooks.thumbStructure(st, pic);
                        }
                        else {
                            structBtn.textContent = '⎔✓';
                        }
                        structBtn.title = 'Edit attached structure';
                        structBtn.setAttribute('aria-label', `Edit structure for item ${i + 1}`);
                    }
                    else {
                        structBtn.textContent = '⎔+';
                        structBtn.title = 'Attach structure';
                        structBtn.setAttribute('aria-label', `Attach structure for item ${i + 1}`);
                    }
                    structBtn.addEventListener('click', () => {
                        if (this.hooks.editDiagramStructure) {
                            this.hooks.editDiagramStructure(id, i + 1);
                        }
                        else {
                            this.hooks.edit(id);
                        }
                    });
                }
                const delBtn = document.createElement('button');
                delBtn.type = 'button';
                delBtn.className = 'dp-row-del';
                delBtn.dataset.dpAct = 'remove-item';
                delBtn.textContent = '×';
                delBtn.disabled = rows.length <= 1;
                delBtn.title = rows.length <= 1 ? 'At least one item is required' : 'Remove item';
                delBtn.setAttribute('aria-label', `Remove item ${i + 1}`);
                delBtn.addEventListener('click', () => {
                    const docNow = this.hooks.doc();
                    const cur = docNow.shapes.get(id)?.diagram;
                    if (!cur)
                        return;
                    const curRows = rowsOf(cur);
                    if (curRows.length <= 1 || i >= curRows.length)
                        return;
                    const curHeld = readDiagramStructures(docNow, id);
                    curRows.splice(i, 1);
                    const next = fromRows(curRows, cur.layout);
                    let remapped;
                    if (Object.keys(curHeld).length > 0) {
                        remapped = {};
                        for (const [kStr, contents] of Object.entries(curHeld)) {
                            const lineNo = Number(kStr);
                            if (lineNo === i + 1)
                                continue;
                            const targetLine = lineNo > i + 1 ? lineNo - 1 : lineNo;
                            remapped[String(targetLine)] = contents;
                        }
                    }
                    this.hooks.restyleDiagram(id, { text: next.text, rich: next.rich }, remapped);
                });
                rowInputs.push(inp);
                if (structBtn)
                    rowEl.append(inp, structBtn, delBtn);
                else
                    rowEl.append(inp, delBtn);
                list.append(rowEl);
            });
            body.append(list);
            return;
        }
        if (sh.plate) {
            if (sh.plate.kind === 'crystal') {
                if (sh.plate.crystal) {
                    addSelect('crystal-style', 'Drawing', [['ortep', 'Thermal ellipsoids'], ['ball', 'Ball-and-stick']], (v) => {
                        const c = this.hooks.doc().shapes.get(id)?.plate?.crystal;
                        if (c)
                            this.hooks.restylePlate(id, { crystal: { ...c, view: { ...c.view, style: v } } });
                    });
                    addCheck('hydrogens', 'Hydrogen Atoms', (v) => {
                        const c = this.hooks.doc().shapes.get(id)?.plate?.crystal;
                        if (c)
                            this.hooks.restylePlate(id, { crystal: { ...c, view: { ...c.view, hydrogens: v } } });
                    });
                }
                return;
            }
            if (sh.plate.kind === 'tlc') {
                addSelect('look', 'Stain', TLC_LOOKS.map((l) => [l.id, l.name]), (v) => this.hooks.restylePlate(id, { look: v }));
                addCheck('rf', rfLabel(), (v) => this.hooks.restylePlate(id, { rf: v }));
            }
            else {
                addSelect('look', 'Dye', GEL_LOOKS.map((l) => [l.id, l.name]), (v) => this.hooks.restylePlate(id, { look: v }));
                addCheck('sizes', 'Marker Sizes', (v) => this.hooks.restylePlate(id, { sizes: v }));
            }
        }
    }
    syncValues(sh, keepFocused) {
        const title = this.el.querySelector('.dp-title');
        if (title)
            title.textContent = this.titleOf(sh);
        const setSelect = (field, value) => {
            const sel = this.el.querySelector(`select[data-dp-field="${field}"]`);
            if (sel && sel.value !== value)
                sel.value = value;
        };
        const setCheck = (field, value) => {
            const box = this.el.querySelector(`input[data-dp-field="${field}"]`);
            if (box)
                box.checked = value;
        };
        const status = this.el.querySelector('.dp-status');
        if (status) {
            status.replaceChildren();
            status.hidden = true;
        }
        const showStatus = (fill) => {
            if (!status)
                return;
            status.hidden = false;
            fill(status);
        };
        if (sh.plate?.kind === 'mo' && sh.plate.mo?.dsplit) {
            const mo = sh.plate.mo, ds = mo.dsplit;
            setSelect('geometry', ds.geometry);
            const inp = this.el.querySelector('input[data-dp-field="ion"]');
            if (inp) {
                if (inp !== keepFocused)
                    inp.value = supText(ds.ion);
                const bad = ionD(ds.ion) === null;
                inp.classList.toggle('unread', bad);
                if (bad) {
                    inp.setAttribute('aria-invalid', 'true');
                    inp.title = 'Not read as a d-block ion with 0 to 10 d electrons, so d Electrons was left as it was';
                }
                else {
                    inp.removeAttribute('aria-invalid');
                    inp.removeAttribute('title');
                }
            }
            setSelect('d', String(ds.d));
            const matters = spinMatters(splitLevels(mo), ds.d);
            const r = dReadout(mo);
            const seg = this.el.querySelector('.dp-seg');
            const reason = !matters ? `High and low spin fill these levels the same way for d${supText(`^{${ds.d}}`)}` : '';
            if (seg) {
                if (reason)
                    seg.title = reason;
                else
                    seg.removeAttribute('title');
                for (const b of seg.querySelectorAll('button[data-spin]')) {
                    const v = b.dataset.spin;
                    b.disabled = !matters;
                    b.setAttribute('aria-checked', String(matters && r.spin === v));
                    if (reason)
                        b.title = reason;
                    else
                        b.removeAttribute('title');
                }
                // one tab stop for the two buttons (the drawn spin's, else the chosen one), the arrow keys moving between them
                const spinBtns = [...seg.querySelectorAll('button[data-spin]')];
                rovingTabStop(spinBtns, spinBtns.find((b) => b.dataset.spin === (r.spin || ds.spin)));
            }
            const warn = dSplitChemWarning(mo);
            const warnBox = this.el.querySelector('.dp-warn');
            if (warnBox) {
                warnBox.hidden = !warn;
                if (warn) {
                    const warnText = warnBox.querySelector('.dp-warn-text');
                    const fixBtn = warnBox.querySelector('.dp-fix');
                    if (warnText)
                        warnText.textContent = warn.message;
                    if (fixBtn)
                        fixBtn.textContent = `Use d${supDigits(warn.expected)}`;
                }
            }
            showStatus((el) => {
                if (r.lfse !== null) {
                    el.append('LFSE ');
                    richInto(mo, lfseMarkup(r.lfse, ds.label || 'Δ'), el);
                    el.append(` · ${r.unpaired} unp.`);
                }
                else {
                    el.textContent = `${r.unpaired} unp.`;
                }
            });
            return;
        }
        if (sh.plate?.kind === 'mo' && sh.plate.mo) {
            const mo = sh.plate.mo;
            const sides = moSides(mo);
            const molecule = moMolecule(mo.molecule);
            const kind = mo.molecule ? mo.molecule : sides.left === MO_CUSTOM && sides.right === MO_CUSTOM ? MO_CUSTOM : MO_TWO_ATOMS;
            setSelect('molecule', kind);
            if (!molecule) {
                setSelect('left', sides.left);
                setSelect('right', sides.right);
                setCheck('mixing', sides.mixing);
            }
            const counts = moCounts(mo.levels);
            const whole = molecule?.electrons ?? (mo.molecule || (sides.left === MO_CUSTOM && sides.right === MO_CUSTOM) ? mo.neutral : undefined);
            showStatus((el) => {
                el.textContent = whole === undefined && !mo.molecule
                    ? `Bond Order ${counts.bondOrder} · ${counts.unpaired} unp.`
                    : `${counts.unpaired} unp.`;
            });
            return;
        }
        if (sh.energy) {
            const d = sh.energy;
            const pIdx = Math.min(this.energyPathIdx, Math.max(0, d.paths.length - 1));
            setSelect('energy-path', String(pIdx));
            const enHead = this.el.querySelector('[data-dp-role="energy-col-head"]');
            if (enHead)
                enHead.textContent = `Energy (${d.unit})`;
            const p = d.paths[pIdx];
            const n = Math.max(0, ...d.paths.map((x) => x.points.length));
            for (let k = 0; k < n; k++) {
                const pt = p?.points[k];
                const lblIn = this.el.querySelector(`input[data-dp-field="en-label-${k}"]`);
                if (lblIn && lblIn !== keepFocused)
                    lblIn.value = pt?.label ?? '';
                const valIn = this.el.querySelector(`input[data-dp-field="en-val-${k}"]`);
                if (valIn && valIn !== keepFocused) {
                    valIn.value = pt?.g !== null && pt?.g !== undefined && isFinite(pt.g) ? String(pt.g) : '';
                    valIn.classList.remove('unread');
                }
            }
            this.syncEnergySettingsFly(d, keepFocused);
            return;
        }
        if (sh.newman) {
            const look = sh.newman.look, tx = look.text ?? { auto: false };
            setCheck('ideal', !!look.ideal);
            if (!isSawhorse(sh.newman))
                setCheck('auto', !!tx.auto);
            else {
                setCheck('wedges', !!look.wedges);
                setCheck('rs', !!look.rs);
            }
            return;
        }
        if (sh.torsion) {
            const n = sh.torsion.points?.length ?? 0;
            showStatus((el) => { el.textContent = `${n} pts`; });
            return;
        }
        if (sh.diagram) {
            const d = sh.diagram;
            const rows = rowsOf(d);
            rows.forEach((row, i) => {
                const inp = this.el.querySelector(`input[data-dp-field="dg-row-${i}"]`);
                if (inp && inp !== keepFocused) {
                    inp.value = outlineRowDisplay(row, d.layout);
                }
            });
            return;
        }
        if (sh.plate) {
            if (sh.plate.kind === 'crystal') {
                const c = sh.plate.crystal;
                if (c) {
                    setSelect('crystal-style', c.view.style);
                    setCheck('hydrogens', c.view.hydrogens);
                }
                return;
            }
            setSelect('look', sh.plate.look);
            if (sh.plate.kind === 'tlc')
                setCheck('rf', sh.plate.rf);
            else
                setCheck('sizes', sh.plate.sizes);
        }
    }
}
/** "Show *R*<sub>f</sub> Values", with the italic R and subscript f of the TLC plate window's box. */
function rfLabel() {
    const f = document.createDocumentFragment();
    const r = document.createElement('i'), sub = document.createElement('sub');
    r.textContent = 'R';
    sub.textContent = 'f';
    f.append('Show ', r, sub, ' Values');
    return f;
}
