// Insert ▸ Diagram… (and Edit Diagram…): SmartArt Diagram Studio.
// Insert Diagram offers category filter pills, a collapsible visual layout gallery, structured
// outline cards with contextual chips and structure attachments, and a live interactive SVG preview.
// Edit Diagram omits layout switching and presents a spacious 2-column studio: a detailed outline
// table on the left and a large live preview (with attached structures) + style settings on the right.
import { radioGroup } from './radio-keys';
import { DIAGRAM_BY_ID, DIAGRAM_CATEGORIES, DIAGRAM_COLOURS, DIAGRAM_DEFAULTS, DIAGRAM_LAYOUTS, diagramParts, diagramStructureLines, heldLines, newDiagram, renderDiagramDoc, shownText, } from '../design/diagrams';
import { findIcons, ICON_PREFIX, iconName, iconsLoaded, iconSvg, LAB_GROUP, loadIcons, whenIconsLoaded, } from '../design/icons';
import { colourButton } from './colour-picker';
import { fromRows, moveDiagramBlock, rowDate, rowFlowKind, rowIcon, rowLane, rowsOf, setRowDate, setRowFlowKind, setRowIcon, setRowLane, sliceParts, usesHierarchy, withoutIcons, } from '../design/diagram-rows';
import { labelFromParts } from '../design/energy';
import { ask } from './ask';
import { typedChemistryText } from '../chem/text-molfile';
import { addInfo, infoIcon, setInfo } from './info-tip';
import { dialogChanged, markDialogChanged } from './outside-click';
import { popupHost } from './popup-host';
import { popupMenu } from './popup-menu';
import { nameFields } from './rich-names';
import { bindSizeInputs } from './size-units';
import { minOf } from '../io/min-max';
/** How the last diagram was styled, so a new one starts the same way. */
let lastLook = {
    ...DIAGRAM_DEFAULTS,
    layout: 'process',
};
let studioSeq = 0;
/** Crisp visual theme pills mapped 1-to-1 onto `DIAGRAM_COLOURS`. */
const THEME_PILLS = [
    ['accent', 'Solid', 'Accent color'],
    ['shades', 'Shades', 'Shades of the accent'],
    ['light', 'Soft Tint', 'Light fill, colored line'],
    ['outline', 'Outline', 'Outline only'],
    ['colourful', 'Multi', 'Colorful'],
    ['grey', 'Grayscale', 'Grays'],
    ['mono', 'Journal B&W', 'Black and white (journals)'],
];
/** Curated chemistry, lab and workflow icons surfaced first in the Icon List picker. */
const CURATED_ICON_TAGS = [
    'flask-round-bottom', 'flask', 'test-tube', 'beaker-outline', 'microscope', 'atom',
    'molecule', 'scale-balance', 'fire', 'snowflake', 'water', 'shield-alert',
    'chart-line', 'chart-bar', 'magnify', 'file-document', 'check-circle-outline', 'cog',
    'lightbulb-outline', 'sync',
];
const FLOW_CYCLE = ['step', 'decision', 'terminal'];
const FLOW_BADGES = {
    step: '▭ Step',
    decision: '◇ Decision',
    terminal: '◯ Start/End',
};
const OUTLINE_HELP = 'One item per card: Enter starts the next; in hierarchical layouts Tab moves an item a level down and Shift+Tab moves it up. Formulas are subscripted automatically (CO₂); the bar (or Ctrl+B, Ctrl+I, Ctrl+U, Ctrl+=, Ctrl+Shift+=) sets bold, italic, underline, subscript and superscript.';
const STRUCT_HELP = 'Attach a structure directly on any item row, or drag a structure on the Canvas onto any diagram shape to hold and center it automatically.';
/** Extract clean words + rich formatting shown inside a card's `RichField` for the active `layout`. */
function cardWordsOf(row, layout) {
    if (/^\[\s*\]$/.test(row.label.trim()))
        return { label: '' };
    if (layout === 'icon-list' && row.level === 0) {
        const p = rowIcon(row);
        return { label: p.words, ...(p.wordsRich ? { rich: p.wordsRich } : {}) };
    }
    if (layout === 'swimlane' && row.level === 0) {
        const ln = rowLane(row);
        const stepRow = { level: row.level, label: ln.words, ...(ln.wordsRich ? { rich: ln.wordsRich } : {}) };
        const fl = rowFlowKind(stepRow);
        return { label: fl.words, ...(fl.wordsRich ? { rich: fl.wordsRich } : {}) };
    }
    if (layout === 'flowchart' && row.level === 0) {
        const fl = rowFlowKind(row);
        return { label: fl.words, ...(fl.wordsRich ? { rich: fl.wordsRich } : {}) };
    }
    if (layout === 'gantt' || (layout === 'dated-timeline' && row.level === 0)) {
        const dt = rowDate(row, layout);
        return { label: dt.words, ...(dt.wordsRich ? { rich: dt.wordsRich } : {}) };
    }
    return { label: row.label, ...(row.rich ? { rich: row.rich } : {}) };
}
/** Rebuild a `DiagramRow` when its clean words (or level) change, keeping active layout chips intact. */
function applyWordsToRow(prev, words, level, layout) {
    const base = { level, label: words.label, ...(words.rich ? { rich: words.rich } : {}) };
    if (layout === 'icon-list') {
        if (level === 0)
            return setRowIcon(base, rowIcon(prev).icon);
        return withoutIcons([base])[0];
    }
    if (layout === 'swimlane') {
        if (level > 0)
            return base;
        const ln = rowLane(prev);
        const stepPrev = { level: 0, label: ln.words, ...(ln.wordsRich ? { rich: ln.wordsRich } : {}) };
        const wasKind = rowFlowKind(stepPrev).kind;
        let stepNext = base;
        if (wasKind === 'decision') {
            stepNext = setRowFlowKind(base, 'decision');
        }
        return setRowLane(stepNext, ln.lane);
    }
    if (layout === 'flowchart') {
        if (level > 0)
            return base;
        const wasKind = rowFlowKind(prev).kind;
        return wasKind === 'decision' ? setRowFlowKind(base, 'decision') : base;
    }
    if (layout === 'gantt' || (layout === 'dated-timeline' && level === 0)) {
        return setRowDate(base, layout, rowDate(prev, layout).date);
    }
    return base;
}
/** Move top-level block `fromTopIdx` to `toTopIdx` in a parallel array grouped by `rows`'s levels. */
function moveParallelBlock(rows, items, fromTopIdx, toTopIdx) {
    if (!rows.length)
        return [];
    const top = minOf(rows.map((r) => r.level));
    const blocks = [];
    rows.forEach((r, idx) => {
        if (!blocks.length || r.level <= top)
            blocks.push([items[idx]]);
        else
            blocks[blocks.length - 1].push(items[idx]);
    });
    if (blocks.length <= 1 || fromTopIdx < 0 || fromTopIdx >= blocks.length)
        return blocks.flat();
    const target = Math.max(0, Math.min(blocks.length - 1, toTopIdx));
    if (fromTopIdx === target)
        return blocks.flat();
    const [moved] = blocks.splice(fromTopIdx, 1);
    blocks.splice(target, 0, moved);
    return blocks.flat();
}
/** Ask for a diagram: a new one, or `editing` with its text and style to change. */
export function askDiagram(editing, o) {
    return new Promise((resolve) => {
        const uid = ++studioSeq;
        const laneListId = `dg-lanes-${uid}`;
        const isEditing = editing !== null;
        const d = document.createElement('dialog');
        d.className = 'ask diagram-dialog dlg-hero diagram-studio';
        if (isEditing)
            d.classList.add('is-editing', 'dg-gallery-collapsed');
        d.setAttribute('aria-label', isEditing ? 'Edit Diagram' : 'Diagram');
        const lookBarHtml = `<div class="dg-look dlg-periph-bar">
        <div class="dg-themes" role="radiogroup" aria-label="Color style"></div>
        <select name="colours" aria-label="Colors" hidden></select>
        <label class="ask-row dg-accent-row"><span>Accent</span><input name="accent" type="color" aria-label="Accent color" /></label>
        <label class="ask-row ask-check"><input name="rounded" type="checkbox" /><span>Rounded</span></label>
        <label class="ask-row ask-check"><input name="shadow" type="checkbox" /><span>Shadow</span></label>
        <label class="ask-row"><span>Text size</span><span class="energy-pair"><input name="size" type="number" min="4" max="96" step="0.5" placeholder="fit" aria-label="Text size in points" /> pt</span></label>
        <label class="ask-row"><span>Size</span><span class="energy-pair"><input name="w" type="number" min="40" step="any" aria-label="Width" /> × <input name="h" type="number" min="30" step="any" aria-label="Height" /> <select name="size-unit" aria-label="Size unit"></select></span></label>
      </div>`;
        const outlineHtml = `<div class="dg-text">
        <div class="dg-text-head"><span class="dg-text-title"><b>Outline</b></span></div>
        <div class="dg-rows" role="group" aria-label="Diagram items"></div>
        <div class="dg-outline-foot">
          <div class="dg-outline-actions">
            <button type="button" class="dg-add-btn" data-act="add-row">+ Add Item</button>
          </div>
          <p class="muted small dg-struct-note" hidden></p>
        </div>
      </div>`;
        const form = document.createElement('form');
        // (each value is kept in range when it is read: a box holding a number past its limits, or one
        // out of sight, doesn't stop Insert or Apply without a word)
        form.noValidate = true;
        form.method = 'dialog';
        if (isEditing) {
            const layoutLabel = DIAGRAM_BY_ID.get(editing.layout)?.name ?? 'Diagram';
            form.innerHTML = `<div class="dlg-hero-head dg-studio-head">
          <h2>Edit Diagram</h2>
          <span class="muted small dg-layout-badge">${layoutLabel}</span>
        </div>
        <div class="dg-body dg-gallery-collapsed">
          ${outlineHtml}
          <div class="dg-stage-col">
            <div class="dg-preview hero-preview-canvas" aria-label="Diagram preview"></div>
            ${lookBarHtml}
          </div>
        </div>
        <datalist id="${laneListId}"></datalist>
        <p class="ask-buttons"><button type="button" data-act="cancel">Cancel</button> <button type="submit" class="primary">Apply</button></p>`;
        }
        else {
            form.innerHTML = `<div class="dlg-hero-head dg-studio-head">
          <h2>Diagram</h2>
          <div class="dg-cats" role="group" aria-label="Layout categories"></div>
          <button type="button" class="dg-gallery-btn" data-act="toggle-gallery" aria-expanded="true" title="Hide Layout Gallery" aria-label="Layout Gallery">Gallery ‹</button>
        </div>
        ${lookBarHtml}
        <div class="dg-body">
          <div class="dg-rail">
            <input type="search" class="dg-search" placeholder="Filter 26 layouts…" aria-label="Filter layouts" />
            <div class="dg-layouts" role="listbox" aria-label="Layout"></div>
            <p class="muted small dg-empty-layouts" hidden>No matching layouts.</p>
          </div>
          ${outlineHtml}
          <div class="dg-preview hero-preview-canvas" aria-label="Diagram preview"></div>
        </div>
        <datalist id="${laneListId}"></datalist>
        <p class="ask-buttons"><button type="button" data-act="cancel">Cancel</button> <button type="submit" class="primary">Insert</button></p>`;
        }
        const $ = (q) => form.querySelector(q);
        const layoutInfo = addInfo($('h2'), ' ');
        const body = $('.dg-body');
        const rail = form.querySelector('.dg-rail');
        const catsBox = form.querySelector('.dg-cats');
        const galleryBtn = form.querySelector('[data-act="toggle-gallery"]');
        const themesBox = $('.dg-themes');
        radioGroup(themesBox);
        const coloursSel = $('select[name=colours]');
        for (const [k, name] of DIAGRAM_COLOURS)
            coloursSel.append(new Option(name, k));
        const accent = $('input[name=accent]');
        const size = $('input[name=size]');
        const wIn = $('input[name=w]'), hIn = $('input[name=h]');
        const rounded = $('input[name=rounded]'), shadow = $('input[name=shadow]');
        const rowsBox = $('.dg-rows');
        const structNote = $('.dg-struct-note');
        const laneDatalist = $(`#${laneListId}`);
        addInfo($('.dg-text-title'), OUTLINE_HELP);
        $('.dg-outline-actions').append(infoIcon(STRUCT_HELP, 'dg-struct-info'));
        const look = editing ?? newDiagram(lastLook.layout, null, lastLook, o.scale);
        let layout = look.layout;
        let rows = rowsOf(look);
        let rowStructs = rows.map((_, idx) => {
            const c = o.structures?.[String(idx + 1)];
            return c?.atoms.length ? structuredClone(c) : null;
        });
        // Each item's key in this window, moved with it as rowStructs is: a structure asked for an item
        // (pasted, looked up, drawn) goes to the item with that key after the wait, wherever it is then
        let lastKey = 0;
        const newKey = () => ++lastKey;
        let rowKeys = rows.map(newKey);
        let structsTouched = false;
        let sample = !editing;
        let activeCat = 'all';
        let galleryOpen = !isEditing;
        let dragFrom = null;
        let openPop = null;
        // Remember each row's last non-terminal step text so cycling Step -> Decision -> Start/End -> Step restores it
        const savedStepWords = new WeakMap();
        const showStructColumn = () => Boolean(isEditing || o.structureHooks || o.structures || rowStructs.some((s) => s?.atoms.length));
        const setStructError = (msg) => {
            if (!msg) {
                structNote.hidden = true;
                structNote.textContent = '';
            }
            else {
                structNote.hidden = false;
                structNote.textContent = msg;
            }
        };
        const effectiveRows = () => rows.map((r, idx) => (!r.label.trim() && rowStructs[idx]?.atoms.length ? { ...r, label: '[]' } : r));
        /** The structures the rows `rs`, holding `structs`, keep on Save (a Block list's sub-item keeps none). */
        const keptSet = (rs, structs) => {
            const eff = rs.map((r, idx) => (!r.label.trim() && structs[idx]?.atoms.length ? { ...r, label: '[]' } : r));
            const valid = diagramStructureLines({ layout, text: fromRows(eff, layout).text });
            let n = 0;
            const kept = new Set();
            eff.forEach((r, idx) => {
                const line = '\t'.repeat(Math.max(0, r.level)) + r.label;
                if (!line.trim())
                    return;
                n++;
                const st = structs[idx];
                if (st?.atoms.length && valid.has(n))
                    kept.add(st);
            });
            return kept;
        };
        /**
         * Would these rows lose a structure on Save that the rows now keep? Then the change is not made
         * and the window says why (an item indented into a Block list's sub-item, or joined to one;
         * coordinators #932, from #955).
         */
        const LOSES = 'That would lose a structure on Save. Remove the structure first.';
        const UNSHOWN = 'An item with a structure isn\'t shown in this layout, or is a sub-item, which keeps none, so its structure would be lost. Move the item up or outdent it, or remove its structure first.';
        const loses = (rs, structs, before = rows, beforeStructs = rowStructs) => {
            // (by which structures are kept, not how many: a change that keeps one in place of another loses one too;
            // `before`: the rows as they were, for a change already made to `rows`)
            const after = keptSet(rs, structs);
            if ([...keptSet(before, beforeStructs)].every((st) => after.has(st)))
                return false;
            setStructError(LOSES);
            return true;
        };
        const currentStructures = () => {
            const out = {};
            const eff = effectiveRows();
            const valid = diagramStructureLines({ layout, text: fromRows(eff, layout).text });
            let n = 0;
            eff.forEach((r, idx) => {
                const line = '\t'.repeat(Math.max(0, r.level)) + r.label;
                if (!line.trim())
                    return;
                n++;
                const st = rowStructs[idx];
                if (st?.atoms.length && valid.has(n))
                    out[String(n)] = structuredClone(st);
            });
            return out;
        };
        const closeIconPop = () => {
            if (!openPop)
                return;
            const cur = openPop;
            openPop = null;
            cur.close();
        };
        const names = nameFields(() => { sample = false; later(); });
        $('.dg-text-head').append(names.bar);
        let fields = [];
        const syncLaneDatalist = () => {
            if (layout !== 'swimlane') {
                laneDatalist.replaceChildren();
                return;
            }
            const seen = new Set();
            for (const r of rows) {
                if (r.level !== 0)
                    continue;
                const ln = rowLane(r).lane.trim();
                if (ln)
                    seen.add(ln);
            }
            laneDatalist.replaceChildren(...[...seen].map((ln) => new Option(ln, ln)));
        };
        const nameOfParts = (parts) => labelFromParts(parts.filter((p) => p.text));
        /** Open the searchable visual icon picker in `popupHost()` anchored to `chip`. */
        const openIconPicker = (chip, rowIndex) => {
            if (openPop) {
                const same = openPop.el.dataset.ownerRow === String(rowIndex);
                closeIconPop();
                if (same)
                    return;
            }
            const pop = document.createElement('div');
            pop.className = 'dg-icon-pop';
            pop.dataset.ownerRow = String(rowIndex);
            pop.setAttribute('role', 'dialog');
            pop.setAttribute('aria-label', 'Choose icon');
            const topRow = document.createElement('div');
            topRow.className = 'dg-icon-pop-head';
            const qIn = document.createElement('input');
            qIn.type = 'search';
            qIn.className = 'dg-icon-search';
            qIn.placeholder = 'Search icons…';
            qIn.setAttribute('aria-label', 'Search icons');
            topRow.append(qIn);
            const curIcon = rowIcon(rows[rowIndex]).icon;
            if (curIcon) {
                const clearBtn = document.createElement('button');
                clearBtn.type = 'button';
                clearBtn.className = 'dg-icon-auto';
                clearBtn.dataset.icon = '';
                clearBtn.textContent = 'Auto';
                clearBtn.title = 'Match icon automatically from item text';
                clearBtn.addEventListener('click', () => {
                    rows[rowIndex] = setRowIcon(rows[rowIndex], null);
                    closeIconPop();
                    edited();
                    showRows({ i: rowIndex, at: fields[rowIndex]?.text().length ?? 0 });
                    draw();
                });
                topRow.append(clearBtn);
            }
            const grid = document.createElement('div');
            grid.className = 'dg-icon-grid';
            const chooseIcon = (tag) => {
                rows[rowIndex] = setRowIcon(rows[rowIndex], tag);
                closeIconPop();
                edited();
                showRows({ i: rowIndex, at: fields[rowIndex]?.text().length ?? 0 });
                draw();
            };
            const renderIcons = () => {
                const q = qIn.value.trim();
                const tags = [];
                const addTag = (idOrTag) => {
                    const t = idOrTag.startsWith(ICON_PREFIX) ? idOrTag.slice(ICON_PREFIX.length) : idOrTag;
                    if (t && !tags.includes(t))
                        tags.push(t);
                };
                if (!q) {
                    for (const t of CURATED_ICON_TAGS)
                        addTag(t);
                    if (iconsLoaded()) {
                        for (const info of findIcons('', LAB_GROUP).slice(0, 28))
                            addTag(info.id);
                    }
                }
                else {
                    const ql = q.toLowerCase();
                    for (const t of CURATED_ICON_TAGS) {
                        if (t.includes(ql) || iconName(t).toLowerCase().includes(ql))
                            addTag(t);
                    }
                    if (iconsLoaded()) {
                        for (const info of findIcons(q).slice(0, 48))
                            addTag(info.id);
                    }
                }
                grid.replaceChildren();
                for (const tag of tags.slice(0, 48)) {
                    const b = document.createElement('button');
                    b.type = 'button';
                    b.className = 'dg-icon-opt';
                    if (curIcon === tag)
                        b.classList.add('on');
                    b.dataset.icon = tag;
                    const label = iconName(tag);
                    b.title = label;
                    b.setAttribute('aria-label', label);
                    b.innerHTML = `${iconSvg(ICON_PREFIX + tag, 20)}<span>${label}</span>`;
                    b.addEventListener('click', () => chooseIcon(tag));
                    grid.append(b);
                }
            };
            qIn.addEventListener('input', renderIcons);
            pop.append(topRow, grid);
            popupHost(chip).append(pop);
            const r = chip.getBoundingClientRect();
            const left = Math.max(8, Math.min(r.left, window.innerWidth - 280));
            const top = r.bottom + 4 + 240 < window.innerHeight ? r.bottom + 4 : Math.max(8, r.top - 244);
            pop.style.left = `${Math.round(left)}px`;
            pop.style.top = `${Math.round(top)}px`;
            renderIcons();
            if (!iconsLoaded()) {
                void loadIcons().then(() => { if (openPop?.el === pop)
                    renderIcons(); }, () => { });
            }
            const onDocDown = (e) => {
                const t = e.target;
                if (t && !pop.contains(t) && !chip.contains(t))
                    closeIconPop();
            };
            const onEsc = (e) => {
                if (e.key === 'Escape') {
                    e.stopPropagation();
                    e.preventDefault();
                    closeIconPop();
                    chip.focus();
                }
            };
            document.addEventListener('pointerdown', onDocDown, true);
            document.addEventListener('keydown', onEsc, true);
            openPop = {
                el: pop,
                close: () => {
                    document.removeEventListener('pointerdown', onDocDown, true);
                    document.removeEventListener('keydown', onEsc, true);
                    pop.remove();
                },
            };
            qIn.focus();
        };
        const setRowStructure = (i, next) => {
            if (i < 0 || i >= rows.length)
                return;
            rowStructs[i] = next && next.atoms.length ? structuredClone(next) : null;
            structsTouched = true;
            setStructError(null);
            sample = false;
            markDialogChanged(d);
            showRows({ i, at: fields[i]?.text().length ?? 0 });
            draw();
        };
        const editRowStructure = async (i) => {
            if (!o.structureHooks || i < 0 || i >= rows.length)
                return;
            const who = shownText(cardWordsOf(rows[i], layout).label).trim() || `item ${i + 1}`;
            const was = dialogChanged(d);
            d.close();
            const key = rowKeys[i];
            const got = await o.structureHooks.edit(rowStructs[i] ?? null, `Structure for ${who} (Diagram)`);
            d.showModal();
            if (was || got)
                markDialogChanged(d);
            if (got)
                putStructure(key, got);
        };
        // A structure asked for the item with this key goes to that item wherever it is now (moved or
        // renamed meanwhile); if the item was removed, it is not added, and the window says so.
        const putStructure = (key, got) => {
            const i = rowKeys.indexOf(key);
            if (i < 0)
                setStructError('The structure was not added: its item was removed while it was being read.');
            else
                setRowStructure(i, got);
        };
        const pasteRowStructure = async (i) => {
            if (!o.structureHooks || i < 0 || i >= rows.length)
                return;
            const key = rowKeys[i];
            const got = await o.structureHooks.paste();
            if ('error' in got)
                setStructError(got.error);
            else
                putStructure(key, got);
        };
        const fromTextRowStructure = async (i) => {
            if (!o.structureHooks || i < 0 || i >= rows.length)
                return;
            const who = shownText(cardWordsOf(rows[i], layout).label).trim() || `item ${i + 1}`;
            const key = rowKeys[i];
            const typed = await ask('From Name or SMILES', [{ name: 'text', label: `Name, SMILES, CAS RN, or molfile for ${who}`, value: '', type: 'textarea', growRows: true, enterSubmits: true }], { ok: 'Draw', note: `Enter a name, SMILES, or CAS RN for ${who}, or paste a molfile.` });
            const text = typedChemistryText(typed?.text ?? '');
            if (!text)
                return;
            const got = await o.structureHooks.fromText(text);
            if ('error' in got)
                setStructError(got.error);
            else
                putStructure(key, got);
        };
        const openStructureMenu = (btn, i) => {
            const has = !!rowStructs[i]?.atoms.length;
            const r = btn.getBoundingClientRect();
            const hooks = o.structureHooks;
            const m = popupMenu(r.left, r.bottom + 2, [
                ...(hooks
                    ? [
                        [has ? 'Edit Structure…' : 'Draw Structure…', () => void editRowStructure(i)],
                        ['Paste Structure', () => void pasteRowStructure(i)],
                        ['From Name or SMILES…', () => void fromTextRowStructure(i)],
                    ]
                    : []),
                ...(has && hooks ? [null] : []),
                ...(has ? [['Remove Structure', () => setRowStructure(i, null)]] : []),
            ]);
            const host = popupHost(btn);
            if (m.parentElement !== host)
                host.append(m);
        };
        const buildStructButton = (i) => {
            const st = rowStructs[i];
            const has = !!st?.atoms.length;
            const who = shownText(cardWordsOf(rows[i], layout).label).trim() || `item ${i + 1}`;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'dg-struct-btn';
            btn.dataset.structRow = String(i);
            if (has) {
                btn.classList.add('has-struct');
                if (o.structureHooks) {
                    const pic = document.createElement('canvas');
                    pic.width = 52;
                    pic.height = 26;
                    btn.append(pic);
                    o.structureHooks.thumb(st, pic);
                }
                else {
                    btn.textContent = '⎔ Structure';
                }
                btn.title = `Attached structure for ${who} (click to edit or remove)`;
                btn.setAttribute('aria-label', `Structure for ${who}`);
            }
            else {
                btn.textContent = '+ Structure';
                btn.title = o.structureHooks ? `Draw, paste or look up a structure for ${who}` : `No structure attached to ${who}`;
                btn.setAttribute('aria-label', `Structure for ${who}`);
                if (!o.structureHooks)
                    btn.disabled = true;
            }
            btn.addEventListener('click', () => {
                if (!rowStructs[i]?.atoms.length && o.structureHooks) {
                    void editRowStructure(i);
                    return;
                }
                if (rowStructs[i]?.atoms.length || o.structureHooks)
                    openStructureMenu(btn, i);
            });
            btn.addEventListener('contextmenu', (e) => {
                if (!o.structureHooks && !rowStructs[i]?.atoms.length)
                    return;
                e.preventDefault();
                openStructureMenu(btn, i);
            });
            return btn;
        };
        const showRows = (focus) => {
            closeIconPop();
            if (!rows.length) {
                rows = [{ level: 0, label: '' }];
                rowStructs = [null];
                rowKeys = [newKey()];
            }
            while (rowStructs.length < rows.length)
                rowStructs.push(null);
            if (rowStructs.length > rows.length)
                rowStructs.length = rows.length;
            while (rowKeys.length < rows.length)
                rowKeys.push(newKey());
            if (rowKeys.length > rows.length)
                rowKeys.length = rows.length;
            const hier = usesHierarchy(layout);
            const withStructs = showStructColumn();
            const probeRows = rows.map((r) => (r.label.trim() ? r : { ...r, label: '[]' }));
            const validStructLines = diagramStructureLines({ layout, text: fromRows(probeRows, layout).text });
            syncLaneDatalist();
            fields = [];
            const cards = [];
            rows.forEach((row, i) => {
                const shownLevel = hier ? row.level : 0;
                const card = document.createElement('div');
                card.className = 'dg-card';
                card.dataset.row = String(i);
                card.dataset.level = String(shownLevel);
                card.style.setProperty('--dg-level', String(shownLevel));
                const grip = document.createElement('span');
                grip.className = 'dg-grip';
                grip.textContent = '⋮⋮';
                grip.title = 'Drag to reorder';
                grip.draggable = true;
                grip.addEventListener('dragstart', (e) => {
                    dragFrom = i;
                    card.classList.add('is-dragging');
                    e.dataTransfer?.setData('text/plain', String(i));
                });
                grip.addEventListener('dragend', () => {
                    dragFrom = null;
                    card.classList.remove('is-dragging');
                    for (const el of rowsBox.querySelectorAll('.is-drop-target'))
                        el.classList.remove('is-drop-target');
                });
                card.addEventListener('dragover', (e) => {
                    if (dragFrom === null || dragFrom === i)
                        return;
                    e.preventDefault();
                    card.classList.add('is-drop-target');
                });
                card.addEventListener('dragleave', () => card.classList.remove('is-drop-target'));
                card.addEventListener('drop', (e) => {
                    e.preventDefault();
                    card.classList.remove('is-drop-target');
                    if (dragFrom === null || dragFrom === i)
                        return;
                    const fromIdx = dragFrom;
                    dragFrom = null;
                    const was = { rows: rows.slice(), structs: rowStructs.slice(), keys: rowKeys.slice() };
                    const topLevel = minOf(rows.map((r) => r.level));
                    if (!hier || rows[fromIdx].level <= topLevel) {
                        if (!hier) {
                            const [movedRow] = rows.splice(fromIdx, 1);
                            const [movedSt] = rowStructs.splice(fromIdx, 1);
                            const [movedKey] = rowKeys.splice(fromIdx, 1);
                            rows.splice(i, 0, movedRow);
                            rowStructs.splice(i, 0, movedSt);
                            rowKeys.splice(i, 0, movedKey);
                        }
                        else {
                            let blockIdx = -1;
                            let fromBlock = 0;
                            let toBlock = 0;
                            rows.forEach((r, k) => {
                                if (blockIdx < 0 || r.level <= topLevel)
                                    blockIdx++;
                                if (k === fromIdx)
                                    fromBlock = blockIdx;
                                if (k === i)
                                    toBlock = blockIdx;
                            });
                            const prevRows = rows;
                            rows = moveDiagramBlock(prevRows, fromBlock, toBlock);
                            rowStructs = moveParallelBlock(prevRows, rowStructs, fromBlock, toBlock);
                            rowKeys = moveParallelBlock(prevRows, rowKeys, fromBlock, toBlock);
                        }
                    }
                    else {
                        const subLevel = rows[fromIdx].level;
                        let end = fromIdx + 1;
                        while (end < rows.length && rows[end].level > subLevel)
                            end++;
                        if (i < fromIdx || i >= end) {
                            const moved = rows.splice(fromIdx, end - fromIdx);
                            const movedStructs = rowStructs.splice(fromIdx, end - fromIdx);
                            const movedKeys = rowKeys.splice(fromIdx, end - fromIdx);
                            const insertAt = i > fromIdx ? Math.max(0, i - moved.length + 1) : i;
                            rows.splice(insertAt, 0, ...moved);
                            rowStructs.splice(insertAt, 0, ...movedStructs);
                            rowKeys.splice(insertAt, 0, ...movedKeys);
                        }
                    }
                    // (an item with a structure moved out of the diagram, past a Matrix's four, stays where it
                    // was: its structure would be lost on Save)
                    if (loses(rows, rowStructs, was.rows, was.structs)) {
                        rows = was.rows;
                        rowStructs = was.structs;
                        rowKeys = was.keys;
                        showRows();
                        return;
                    }
                    edited();
                    showRows();
                    draw();
                });
                card.append(grip);
                let outdentBtn = null;
                let indentBtn = null;
                if (hier) {
                    const stepBtns = document.createElement('span');
                    stepBtns.className = 'dg-indent-btns';
                    outdentBtn = document.createElement('button');
                    outdentBtn.type = 'button';
                    outdentBtn.className = 'dg-step-btn';
                    outdentBtn.dataset.act = 'outdent';
                    outdentBtn.textContent = '⇤';
                    outdentBtn.title = 'Outdent (Shift+Tab)';
                    outdentBtn.setAttribute('aria-label', 'Outdent item');
                    outdentBtn.disabled = row.level <= 0;
                    indentBtn = document.createElement('button');
                    indentBtn.type = 'button';
                    indentBtn.className = 'dg-step-btn';
                    indentBtn.dataset.act = 'indent';
                    indentBtn.textContent = '⇥';
                    indentBtn.title = 'Indent (Tab)';
                    indentBtn.setAttribute('aria-label', 'Indent item');
                    stepBtns.append(outdentBtn, indentBtn);
                    card.append(stepBtns);
                }
                // Contextual visual chips (zero raw bracket/colon/question-mark syntax in RichField!)
                let syncFlowChip = null;
                if (layout === 'icon-list' && row.level === 0) {
                    const ic = rowIcon(row).icon;
                    const chip = document.createElement('button');
                    chip.type = 'button';
                    chip.className = 'dg-chip dg-icon-chip';
                    if (ic) {
                        chip.dataset.icon = ic;
                        chip.title = `Icon: ${iconName(ic)} (click to change)`;
                        chip.setAttribute('aria-label', `Icon: ${iconName(ic)}`);
                        chip.innerHTML = `${iconSvg(ICON_PREFIX + ic, 16)}<span class="dg-chip-label">${iconName(ic)}</span>`;
                    }
                    else {
                        chip.textContent = '+ Icon';
                        chip.title = 'Choose an icon for this item';
                        chip.setAttribute('aria-label', 'Choose icon');
                    }
                    chip.addEventListener('click', () => openIconPicker(chip, i));
                    card.append(chip);
                }
                else if ((layout === 'swimlane' || layout === 'flowchart') && row.level === 0) {
                    if (layout === 'swimlane') {
                        const ln = rowLane(row);
                        const laneIn = document.createElement('input');
                        laneIn.type = 'text';
                        laneIn.className = 'dg-chip dg-lane-chip';
                        laneIn.placeholder = 'Lane';
                        laneIn.value = ln.lane;
                        laneIn.setAttribute('list', laneListId);
                        laneIn.setAttribute('aria-label', `Lane for item ${i + 1}`);
                        laneIn.addEventListener('input', () => {
                            rows[i] = setRowLane(rows[i], laneIn.value);
                            syncLaneDatalist();
                            edited();
                        });
                        card.append(laneIn);
                    }
                    const stepRowOf = (r) => {
                        if (layout !== 'swimlane')
                            return r;
                        const ln = rowLane(r);
                        return { level: r.level, label: ln.words, ...(ln.wordsRich ? { rich: ln.wordsRich } : {}) };
                    };
                    const flowChip = document.createElement('button');
                    flowChip.type = 'button';
                    flowChip.className = 'dg-chip dg-flow-chip';
                    flowChip.title = 'Step shape (click to cycle Step, Decision, Start/End)';
                    syncFlowChip = (r) => {
                        const fk = rowFlowKind(stepRowOf(r)).kind;
                        flowChip.dataset.kind = fk;
                        flowChip.textContent = FLOW_BADGES[fk];
                        flowChip.setAttribute('aria-label', `Flowchart shape: ${FLOW_BADGES[fk]}`);
                    };
                    syncFlowChip(row);
                    flowChip.addEventListener('click', () => {
                        const curRow = rows[i];
                        const curStep = stepRowOf(curRow);
                        const curFlow = rowFlowKind(curStep);
                        if (curFlow.kind !== 'terminal' && curFlow.words.trim()) {
                            savedStepWords.set(curRow, { label: curFlow.words, ...(curFlow.wordsRich ? { rich: curFlow.wordsRich } : {}) });
                        }
                        const nextKind = FLOW_CYCLE[(FLOW_CYCLE.indexOf(curFlow.kind) + 1) % FLOW_CYCLE.length];
                        let nextRow;
                        if (nextKind === 'step' && curFlow.kind === 'terminal') {
                            const remembered = savedStepWords.get(curRow);
                            if (remembered) {
                                const restored = { level: curRow.level, label: remembered.label, ...(remembered.rich ? { rich: remembered.rich } : {}) };
                                nextRow = layout === 'swimlane' ? setRowLane(restored, rowLane(curRow).lane) : restored;
                            }
                            else {
                                nextRow = setRowFlowKind(curRow, 'step');
                            }
                        }
                        else {
                            nextRow = setRowFlowKind(curRow, nextKind);
                        }
                        const prevMem = savedStepWords.get(curRow);
                        if (prevMem)
                            savedStepWords.set(nextRow, prevMem);
                        rows[i] = nextRow;
                        edited();
                        showRows({ i, at: cardWordsOf(nextRow, layout).label.length });
                        draw();
                    });
                    card.append(flowChip);
                }
                else if (layout === 'gantt' || (layout === 'dated-timeline' && row.level === 0)) {
                    const dt = rowDate(row, layout);
                    const dateIn = document.createElement('input');
                    dateIn.type = 'text';
                    dateIn.className = 'dg-chip dg-date-chip';
                    dateIn.placeholder = layout === 'gantt' ? 'Jan – Mar 2026' : '2026-03';
                    dateIn.value = dt.date;
                    dateIn.setAttribute('aria-label', `Date or range for item ${i + 1}`);
                    dateIn.addEventListener('input', () => {
                        const cleanWords = cardWordsOf(rows[i], layout);
                        const rawDate = dateIn.value.trim();
                        if (!rawDate) {
                            rows[i] = { level: rows[i].level, label: cleanWords.label, ...(cleanWords.rich ? { rich: cleanWords.rich } : {}) };
                        }
                        else {
                            const updated = setRowDate({ level: rows[i].level, label: cleanWords.label, ...(cleanWords.rich ? { rich: cleanWords.rich } : {}) }, layout, rawDate);
                            rows[i] = updated;
                        }
                        edited();
                    });
                    card.append(dateIn);
                }
                const initialWords = cardWordsOf(row, layout);
                const f = names.field(initialWords, `Item ${i + 1}`, (n) => {
                    rows[i] = applyWordsToRow(rows[i], n, rows[i].level, layout);
                    syncFlowChip?.(rows[i]);
                }, { keys: (e, rf) => rowKey(e, rf, i) });
                f.el.classList.add('dg-row');
                f.el.style.marginLeft = row.level > 0 ? `${row.level * 1.25}em` : '0px';
                f.el.addEventListener('paste', (e) => pasteLines(e, i));
                f.el.addEventListener('focus', () => {
                    for (const c of rowsBox.querySelectorAll('.dg-card.is-focused'))
                        c.classList.remove('is-focused');
                    card.classList.add('is-focused');
                });
                outdentBtn?.addEventListener('click', () => {
                    if (rows[i].level <= 0)
                        return;
                    const parts = f.parts();
                    const [a] = f.selection() ?? [f.text().length, f.text().length];
                    const moved = applyWordsToRow(rows[i], nameOfParts(parts), Math.max(0, rows[i].level - 1), layout);
                    if (loses(rows.map((r, k) => (k === i ? moved : r)), rowStructs))
                        return;
                    rows[i] = moved;
                    edited();
                    showRows({ i, at: a });
                    draw();
                });
                indentBtn?.addEventListener('click', () => {
                    const parts = f.parts();
                    const [a] = f.selection() ?? [f.text().length, f.text().length];
                    const moved = applyWordsToRow(rows[i], nameOfParts(parts), rows[i].level + 1, layout);
                    if (loses(rows.map((r, k) => (k === i ? moved : r)), rowStructs))
                        return;
                    rows[i] = moved;
                    edited();
                    showRows({ i, at: a });
                    draw();
                });
                card.append(f.el);
                // (and on an item that holds a structure the layout doesn't show, so it can be removed there)
                if (withStructs && (validStructLines.has(i + 1) || !!rowStructs[i]?.atoms.length))
                    card.append(buildStructButton(i));
                const delBtn = document.createElement('button');
                delBtn.type = 'button';
                delBtn.className = 'dg-del';
                delBtn.dataset.act = 'delete-row';
                delBtn.textContent = '×';
                delBtn.disabled = rows.length <= 1;
                delBtn.title = rows.length <= 1 ? 'At least one item is required' : 'Remove item';
                delBtn.setAttribute('aria-label', `Remove item ${i + 1}`);
                delBtn.addEventListener('click', () => {
                    if (rows.length <= 1)
                        return;
                    rows.splice(i, 1);
                    rowStructs.splice(i, 1);
                    rowKeys.splice(i, 1);
                    edited();
                    showRows({ i: Math.max(0, i - 1), at: 0 });
                    draw();
                });
                card.append(delBtn);
                fields.push(f);
                cards.push(card);
            });
            rowsBox.replaceChildren(...cards);
            if (focus) {
                const idx = Math.max(0, Math.min(fields.length - 1, focus.i));
                const target = fields[idx];
                target.el.focus();
                target.select(Math.max(0, Math.min(target.text().length, focus.at)));
            }
        };
        // (a note on a change refused, that it would lose a structure, goes once something else is changed)
        const BOTH = 'Both items hold a structure, so they can\'t be joined. Remove one structure first.';
        const edited = () => {
            sample = false;
            if (structNote.textContent === LOSES || structNote.textContent === BOTH || structNote.textContent === UNSHOWN)
                setStructError(null);
            later();
        };
        /** Enter, Tab, Shift+Tab, Backspace at start, and ArrowUp/ArrowDown navigate and structure cards. */
        const rowKey = (e, f, i) => {
            if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey)
                return false;
            const parts = f.parts();
            const len = parts.reduce((a, p) => a + p.text.length, 0);
            const [a, b] = f.selection() ?? [len, len];
            const row = rows[i];
            if (e.key === 'Enter' && !e.shiftKey) {
                const leftRow = applyWordsToRow(row, nameOfParts(sliceParts(parts, 0, a)), row.level, layout);
                const rightWords = nameOfParts(sliceParts(parts, b, len));
                let rightRow = { level: row.level, label: rightWords.label, ...(rightWords.rich ? { rich: rightWords.rich } : {}) };
                if (layout === 'swimlane' && row.level === 0) {
                    const ln = rowLane(row).lane;
                    if (ln)
                        rightRow = setRowLane(rightRow, ln);
                }
                const curStruct = rowStructs[i] ?? null;
                const atStart = a === 0 && b === 0 && len > 0;
                // (an item that pushes one with a structure out of the diagram, a Matrix's fifth item, isn't
                // added: that structure would be lost on Save)
                const nextStructs = [...rowStructs.slice(0, i), ...(atStart ? [null, curStruct] : [curStruct, null]), ...rowStructs.slice(i + 1)];
                if (loses([...rows.slice(0, i), leftRow, rightRow, ...rows.slice(i + 1)], nextStructs))
                    return true;
                rows.splice(i, 1, leftRow, rightRow);
                const curKey = rowKeys[i];
                if (atStart) {
                    rowStructs.splice(i, 1, null, curStruct);
                    rowKeys.splice(i, 1, newKey(), curKey);
                }
                else {
                    rowStructs.splice(i, 1, curStruct, null);
                    rowKeys.splice(i, 1, curKey, newKey());
                }
                showRows({ i: i + 1, at: 0 });
                edited();
                return true;
            }
            if (e.key === 'Tab') {
                if (!usesHierarchy(layout)) {
                    const nextIdx = i + (e.shiftKey ? -1 : 1);
                    if (nextIdx >= 0 && nextIdx < fields.length) {
                        fields[nextIdx].el.focus();
                        fields[nextIdx].select(fields[nextIdx].text().length);
                        return true;
                    }
                    return false;
                }
                const nextLevel = Math.max(0, row.level + (e.shiftKey ? -1 : 1));
                const moved = applyWordsToRow(row, nameOfParts(parts), nextLevel, layout);
                // (an item with a structure that would stop holding one, a Block list's sub-item, stays: its
                // structure would be lost on Save; coordinators #932, from #955)
                if (loses(rows.map((r, k) => (k === i ? moved : r)), rowStructs))
                    return true;
                rows[i] = moved;
                showRows({ i, at: a });
                edited();
                return true;
            }
            if (e.key === 'Backspace' && a === 0 && b === 0 && i > 0) {
                // (two items that each hold a structure aren't joined: one structure would be lost on Save;
                // coordinators #932, from #955)
                if (rowStructs[i - 1]?.atoms.length && rowStructs[i]?.atoms.length) {
                    setStructError(BOTH);
                    return true;
                }
                const prev = fields[i - 1].parts();
                const at = prev.reduce((x, p) => x + p.text.length, 0);
                const merged = applyWordsToRow(rows[i - 1], nameOfParts([...prev, ...parts]), rows[i - 1].level, layout);
                const mergedStruct = rowStructs[i - 1] ?? rowStructs[i] ?? null;
                // (nor one with a structure joined to an item where it would be lost, a Block list's sub-item)
                if (loses([...rows.slice(0, i - 1), merged, ...rows.slice(i + 1)], [...rowStructs.slice(0, i - 1), mergedStruct, ...rowStructs.slice(i + 1)]))
                    return true;
                rows.splice(i - 1, 2, merged);
                // (the merged item is the one whose structure it keeps)
                const mergedKey = !rowStructs[i - 1] && rowStructs[i] ? rowKeys[i] : rowKeys[i - 1];
                rowStructs.splice(i - 1, 2, mergedStruct);
                rowKeys.splice(i - 1, 2, mergedKey);
                showRows({ i: i - 1, at });
                edited();
                return true;
            }
            if (e.key === 'ArrowUp' && i > 0) {
                fields[i - 1].el.focus();
                fields[i - 1].select(Math.min(a, fields[i - 1].text().length));
                return true;
            }
            if (e.key === 'ArrowDown' && i < fields.length - 1) {
                fields[i + 1].el.focus();
                fields[i + 1].select(Math.min(a, fields[i + 1].text().length));
                return true;
            }
            return false;
        };
        /** Multi-line paste: first line inserts in current row, remaining lines become cards below it. */
        const pasteLines = (e, i) => {
            const t = e.clipboardData?.getData('text/plain') ?? '';
            if (!/\r?\n/.test(t))
                return;
            e.preventDefault();
            const [first, ...more] = t.split(/\r?\n/);
            const was = rows[i];
            fields[i].insert(first);
            rows[i] = applyWordsToRow(rows[i], nameOfParts(fields[i].parts()), rows[i].level, layout);
            const hier = usesHierarchy(layout);
            const base = hier ? rows[i].level : 0;
            const added = more
                .filter((l) => l.trim())
                .map((l) => rowsOf({ text: l, layout })[0])
                .map((r) => ({ ...r, level: hier ? base + r.level : 0 }));
            // (lines that push an item with a structure out of the diagram, past a Matrix's four, aren't
            // pasted: that structure would be lost on Save)
            const before = rows.map((r, k) => (k === i ? was : r));
            if (loses([...rows.slice(0, i + 1), ...added, ...rows.slice(i + 1)], [...rowStructs.slice(0, i + 1), ...added.map(() => null), ...rowStructs.slice(i + 1)], before, rowStructs)) {
                rows[i] = was;
                showRows({ i, at: 0 });
                return;
            }
            rows.splice(i + 1, 0, ...added);
            rowStructs.splice(i + 1, 0, ...added.map(() => null));
            rowKeys.splice(i + 1, 0, ...added.map(newKey));
            showRows({ i: i + added.length, at: 0 });
            edited();
        };
        // `+ Add Item` button at the bottom of the outline column
        form.querySelector('[data-act="add-row"]').addEventListener('click', () => {
            const last = rows[rows.length - 1];
            const nextLevel = usesHierarchy(layout) && last ? last.level : 0;
            let nextRow = { level: nextLevel, label: '' };
            if (layout === 'swimlane' && nextLevel === 0 && last) {
                const ln = rowLane(last).lane;
                if (ln)
                    nextRow = setRowLane(nextRow, ln);
            }
            rows.push(nextRow);
            rowStructs.push(null);
            rowKeys.push(newKey());
            edited();
            showRows({ i: rows.length - 1, at: 0 });
            draw();
        });
        // Visual Theme Pills synced with hidden `<select name="colours">`
        const themeBtns = new Map();
        const syncThemePills = () => {
            const cur = coloursSel.value;
            for (const [k, btn] of themeBtns) {
                const on = k === cur;
                btn.classList.toggle('on', on);
                btn.setAttribute('aria-checked', String(on));
            }
            form.style.setProperty('--dg-accent', accent.value);
        };
        for (const [key, shortName, desc] of THEME_PILLS) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'dg-theme-pill';
            b.dataset.theme = key;
            b.setAttribute('role', 'radio');
            b.setAttribute('aria-checked', 'false');
            b.title = desc;
            const sw = document.createElement('span');
            sw.className = 'dg-theme-swatch';
            sw.dataset.swatch = key;
            const lbl = document.createElement('span');
            lbl.textContent = shortName;
            b.append(sw, lbl);
            b.addEventListener('click', () => {
                coloursSel.value = key;
                syncThemePills();
                later();
            });
            themeBtns.set(key, b);
            themesBox.append(b);
        }
        coloursSel.value = look.colours;
        accent.value = look.accent;
        syncThemePills();
        size.value = look.size ? String(look.size) : '';
        const sizeBox = bindSizeInputs(wIn, hIn, $('select[name=size-unit]'), look.w, look.h, { w: 40, h: 30 }, () => later());
        rounded.checked = look.rounded;
        shadow.checked = look.shadow;
        const drawing = o.drawing;
        const putAccentButton = () => {
            if (!drawing)
                return;
            const holder = accent.parentElement;
            holder.querySelector('.dg-accent')?.remove();
            const btn = colourButton(drawing, accent.value, (chosen) => {
                if (!chosen)
                    return;
                accent.value = chosen;
                syncThemePills();
                putAccentButton();
                later();
            }, { autoLabel: 'Default blue', autoSwatch: DIAGRAM_DEFAULTS.accent });
            btn.classList.add('dg-accent');
            accent.after(btn);
        };
        accent.hidden = !!drawing;
        putAccentButton();
        const data = () => {
            const base = {
                layout,
                ...fromRows(effectiveRows(), layout),
                colours: coloursSel.value,
                accent: accent.value,
                rounded: rounded.checked,
                shadow: shadow.checked,
                ...(Number(size.value) > 0 ? { size: Math.min(96, Math.max(4, Number(size.value))) } : {}),
                ...sizeBox.getPt(),
            };
            const structs = currentStructures();
            const manageStructs = Boolean(o.structures !== undefined || o.structureHooks !== undefined || structsTouched);
            if (manageStructs) {
                if (!Object.keys(structs).length)
                    return base;
                const rendered = renderDiagramDoc(base, structs, drawing?.style);
                const f = [...rendered.shapes.values()].find((s) => s.diagram);
                return f?.diagram?.figs ? { ...base, figs: f.diagram.figs } : base;
            }
            return editing?.figs ? { ...base, figs: editing.figs } : base;
        };
        // Category Filter Pills + Visual Layout Gallery (Insert Diagram mode only)
        const buttons = new Map();
        const thumbs = [];
        const thumb = (id) => o.preview({ ...newDiagram(id, null, { colours: 'accent', accent: '#4472c4', rounded: true, shadow: false }), size: 0.1 });
        if (!isEditing && rail && catsBox && galleryBtn) {
            const searchIn = $('.dg-search');
            const emptyLayouts = $('.dg-empty-layouts');
            const catBtns = new Map();
            const setGalleryOpen = (open) => {
                galleryOpen = open;
                rail.hidden = !open;
                rail.style.display = open ? '' : 'none';
                d.classList.toggle('dg-gallery-collapsed', !open);
                body.classList.toggle('dg-gallery-collapsed', !open);
                galleryBtn.setAttribute('aria-expanded', String(open));
                galleryBtn.textContent = open ? 'Gallery ‹' : 'Gallery ›';
                galleryBtn.title = open ? 'Hide Layout Gallery' : 'Show Layout Gallery';
            };
            galleryBtn.addEventListener('click', () => setGalleryOpen(!galleryOpen));
            const sections = [];
            const filterLayouts = () => {
                const terms = searchIn.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
                let shownCount = 0;
                for (const sec of sections) {
                    const catMatch = activeCat === 'all' || sec.cat === activeCat;
                    let secShown = 0;
                    for (const it of sec.items) {
                        const ok = catMatch && terms.every((t) => it.hay.includes(t));
                        it.btn.hidden = !ok;
                        if (ok)
                            secShown++;
                    }
                    sec.head.hidden = secShown === 0;
                    sec.grid.hidden = secShown === 0;
                    shownCount += secShown;
                }
                emptyLayouts.hidden = shownCount > 0;
            };
            const addCatPill = (key, label) => {
                const b = document.createElement('button');
                b.type = 'button';
                b.className = 'dg-cat-pill';
                b.dataset.cat = key;
                b.textContent = label;
                b.classList.toggle('on', key === activeCat);
                b.setAttribute('aria-pressed', String(key === activeCat));
                b.addEventListener('click', () => {
                    activeCat = key;
                    for (const [k, pill] of catBtns) {
                        pill.classList.toggle('on', k === key);
                        pill.setAttribute('aria-pressed', String(k === key));
                    }
                    if (!galleryOpen)
                        setGalleryOpen(true);
                    filterLayouts();
                });
                catBtns.set(key, b);
                catsBox.append(b);
            };
            addCatPill('all', 'All');
            for (const cat of DIAGRAM_CATEGORIES)
                addCatPill(cat, cat);
            const list = $('.dg-layouts');
            for (const cat of DIAGRAM_CATEGORIES) {
                const ls = DIAGRAM_LAYOUTS.filter((l) => l.category === cat);
                if (!ls.length)
                    continue;
                const head = Object.assign(document.createElement('h3'), { className: 'dg-cat-title', textContent: cat });
                const grid = document.createElement('div');
                grid.className = 'dg-grid';
                const secItems = [];
                for (const l of ls) {
                    const b = document.createElement('button');
                    b.type = 'button';
                    b.className = 'dg-layout';
                    b.dataset.layout = l.id;
                    b.setAttribute('role', 'option');
                    b.title = `${l.name}: ${l.blurb}`;
                    b.setAttribute('aria-label', l.name);
                    const pic = document.createElement('span');
                    pic.className = 'dg-thumb';
                    pic.innerHTML = thumb(l.id);
                    thumbs.push([pic, l.id]);
                    const nm = document.createElement('span');
                    nm.className = 'dg-layout-name';
                    nm.textContent = l.name;
                    b.append(pic, nm);
                    b.addEventListener('click', () => chooseLayout(l.id));
                    buttons.set(l.id, b);
                    grid.append(b);
                    secItems.push({ id: l.id, hay: `${l.name} ${l.category} ${l.blurb} ${l.id}`.toLowerCase(), btn: b });
                }
                list.append(head, grid);
                sections.push({ cat, head, grid, items: secItems });
            }
            searchIn.addEventListener('input', filterLayouts);
        }
        const view = $('.dg-preview');
        const draw = () => {
            const cur = data();
            const structs = currentStructures();
            const passStructs = Object.keys(structs).length > 0 || o.structures !== undefined || o.structureHooks !== undefined;
            view.innerHTML = passStructs ? o.preview(cur, structs) : o.preview(cur);
            const svg = view.querySelector('svg');
            if (svg && !svg.querySelector('[data-item]')) {
                const parts = diagramParts(cur);
                const ns = 'http://www.w3.org/2000/svg';
                for (const s of parts.shapes) {
                    const line = heldLines(s)?.[0];
                    if (!line)
                        continue;
                    const x = Math.min(s.x1, s.x2), y = Math.min(s.y1, s.y2);
                    const w = Math.abs(s.x2 - s.x1), h = Math.abs(s.y2 - s.y1);
                    if (w <= 0 || h <= 0)
                        continue;
                    const hit = document.createElementNS(ns, 'rect');
                    hit.setAttribute('class', 'dg-hit-shape');
                    hit.setAttribute('data-item', String(line - 1));
                    hit.setAttribute('data-line', String(line));
                    hit.setAttribute('x', String(Math.round(x * 100) / 100));
                    hit.setAttribute('y', String(Math.round(y * 100) / 100));
                    hit.setAttribute('width', String(Math.round(w * 100) / 100));
                    hit.setAttribute('height', String(Math.round(h * 100) / 100));
                    hit.setAttribute('fill', 'transparent');
                    svg.append(hit);
                }
            }
        };
        // Clicking a shape in the live SVG preview focuses the corresponding card's RichField
        view.addEventListener('click', (e) => {
            const target = e.target;
            if (!target)
                return;
            const hit = target.closest('[data-item]');
            if (hit) {
                // (the shape's line of the diagram's text, counted without blank cards, which have no line:
                // the card is the one holding that line)
                const line = Number(hit.getAttribute('data-line') ?? Number(hit.getAttribute('data-item')) + 1);
                let n = 0;
                const idx = Number.isInteger(line) ? effectiveRows().findIndex((r) => !!r.label.trim() && ++n === line) : -1;
                if (idx >= 0 && fields[idx]) {
                    fields[idx].el.focus();
                    fields[idx].select(fields[idx].text().length);
                    return;
                }
            }
            const txtEl = target.closest('text');
            const txt = txtEl?.textContent?.trim();
            if (txt) {
                const idx = rows.findIndex((r) => shownText(cardWordsOf(r, layout).label).trim() === txt);
                if (idx >= 0 && fields[idx]) {
                    fields[idx].el.focus();
                    fields[idx].select(fields[idx].text().length);
                }
            }
        });
        const chooseLayout = (id, initial = false) => {
            const l = DIAGRAM_BY_ID.get(id);
            if (!l)
                return;
            const was = DIAGRAM_BY_ID.get(layout);
            layout = id;
            if (sample && !initial) {
                rows = rowsOf({ text: l.sample, layout: id });
                rowStructs = rows.map(() => null);
                rowKeys = rows.map(newKey);
            }
            else if (!initial && was?.id === 'icon-list' && id !== 'icon-list') {
                rows = withoutIcons(rows);
            }
            showRows();
            const cur = sizeBox.getPt();
            if (!editing && !initial && was && Math.round(was.size[0] * o.scale) === Math.round(cur.w) && Math.round(was.size[1] * o.scale) === Math.round(cur.h)) {
                sizeBox.setPt(Math.round(l.size[0] * o.scale), Math.round(l.size[1] * o.scale));
            }
            for (const [k, b] of buttons) {
                b.classList.toggle('on', k === id);
                b.setAttribute('aria-selected', String(k === id));
            }
            if (layoutInfo)
                setInfo(layoutInfo, `${l.name}: ${l.blurb}`);
            draw();
        };
        let timer = 0;
        const later = () => { clearTimeout(timer); timer = window.setTimeout(draw, 120); };
        if (!iconsLoaded())
            void loadIcons().catch(() => { });
        whenIconsLoaded(() => {
            for (const [pic, id] of thumbs)
                pic.innerHTML = thumb(id);
            if (layout === 'icon-list')
                showRows();
            draw();
        });
        coloursSel.addEventListener('change', () => { syncThemePills(); later(); });
        coloursSel.addEventListener('input', () => { syncThemePills(); later(); });
        accent.addEventListener('input', () => { syncThemePills(); later(); });
        for (const el of [size, rounded, shadow])
            el.addEventListener('input', later);
        for (const el of [rounded, shadow])
            el.addEventListener('change', later);
        d.append(form);
        document.body.append(d);
        const finish = (v) => {
            clearTimeout(timer);
            closeIconPop();
            d.remove();
            resolve(v);
        };
        form.querySelector('[data-act=cancel]').addEventListener('click', () => { d.close(); finish(null); });
        d.addEventListener('cancel', () => finish(null));
        d.addEventListener('keydown', (e) => { if (e.key !== 'Escape')
            e.stopPropagation(); });
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            const out = data();
            if (!out.text.trim()) {
                fields[0]?.el.focus();
                return;
            }
            // (an item that holds a structure but that the diagram doesn't show, past a Matrix's four after
            // typing or a change of layout, would lose its structure: nothing is applied until it is moved
            // up or its structure removed)
            const kept = keptSet(rows, rowStructs);
            const lost = rowStructs.findIndex((st) => !!st?.atoms.length && !kept.has(st));
            if (lost >= 0) {
                setStructError(UNSHOWN);
                fields[lost]?.el.focus();
                return;
            }
            lastLook = { layout: out.layout, colours: out.colours, accent: out.accent, rounded: out.rounded, shadow: out.shadow };
            o.onSaveStructures?.(currentStructures());
            d.close();
            finish(out);
        });
        chooseLayout(layout, true);
        d.showModal();
        fields[0]?.el.focus();
    });
}
