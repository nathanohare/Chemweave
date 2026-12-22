// Smart Scheme & Catalytic Cycle Studio: unifies "draw horizontally on the canvas and wrap/morph
// with auto-following arrows" with a blank topology picker and a ready-made catalytic cycle studio
// featuring category filtering, search, live SVG preview, and pre-insertion customization.
import { SMART_LAYOUTS, partsRuns, runsMarkup } from '../chem/smart-scheme';
import { CYCLE_PRESETS } from '../chem/cycles';
import { chemRuns } from '../text/chemtext';
import { SMART_LAYOUT_ICONS } from './smart-pane';
import { addInfo, infoIcon, setInfo } from './info-tip';
import { RichField } from './rich-field';
import { svgDataUrl } from '../io/xml';
let close = null;
/** Close the Smart Scheme Studio if it is open. */
export function closeSmartGallery() { close?.(); }
/** Cached preset thumbnails by styleKey and preset id. */
const drawn = new Map();
const SPARKLE_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.35" aria-hidden="true"><path d="M8 1.6l1.5 3.6L13.1 6.7 9.5 8.2 8 11.8 6.5 8.2 2.9 6.7 6.5 5.2Z" stroke-linejoin="round"/><path d="M12.7 10.7l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6Z" stroke-linejoin="round"/></svg>';
const LAYOUT_DESC = {
    line: 'Draw horizontally or type formulas; morph anytime',
    rows: 'Multi-row synthesis sequence, left to right',
    snake: 'Continuous serpentine route back and forth',
    down: 'Vertical pathway down the page with side branches',
    tree: 'Divergent or convergent branching synthesis',
    cycle: 'Closed catalytic loop with coupled cycles and steps',
};
const CYCLE_CATEGORIES = [
    { id: 'all', label: 'All' },
    { id: 'organometallic', label: 'Organometallic' },
    { id: 'coupling', label: 'Cross-Coupling' },
    { id: 'dual', label: 'Photoredox / Dual' },
    { id: 'alkene', label: 'Alkene & Carbonyl' },
];
const PRESET_CATEGORIES = {
    suzuki: ['organometallic', 'coupling'],
    heck: ['organometallic', 'coupling', 'alkene'],
    buchwald: ['organometallic', 'coupling'],
    wilkinson: ['organometallic', 'alkene'],
    metathesis: ['organometallic', 'alkene'],
    monsanto: ['organometallic', 'alkene'],
    sonogashira: ['organometallic', 'coupling', 'dual'],
    wacker: ['organometallic', 'dual', 'alkene'],
    photoredox: ['organometallic', 'coupling', 'dual'],
    'heck-two': ['organometallic', 'coupling', 'dual', 'alkene'],
    'ch-two': ['organometallic', 'coupling', 'dual'],
};
/** Categories that Ready-Made Catalytic Cycle preset `p` belongs to. */
export function categoriesOf(p) {
    return PRESET_CATEGORIES[p.id] ?? [];
}
function matchesCategory(p, cat) {
    return cat === 'all' || categoriesOf(p).includes(cat);
}
const markupParts = (text) => chemRuns(text).filter((r) => r.text.length > 0);
const partsToMarkup = (parts) => runsMarkup(partsRuns(parts, undefined, true));
const partsSig = (parts) => parts.map((p) => `${p.text}:${p.sub ? 'b' : p.sup ? 'p' : ''}:${p.bold ? 'B' : ''}${p.italic ? 'I' : ''}${p.underline ? 'U' : ''}`).join('|');
function cloneLoops(spec) {
    return spec.loops.map((lp) => ({
        stations: [...lp.stations],
        stationParts: lp.stationParts ? lp.stationParts.map((ps) => ps.map((p) => ({ ...p }))) : lp.stations.map((s) => markupParts(s)),
        steps: lp.steps.map((st) => ({ ...st })),
        ...(lp.middle !== undefined ? { middle: lp.middle, middleParts: lp.middleParts ? lp.middleParts.map((p) => ({ ...p })) : markupParts(lp.middle) } : {}),
    }));
}
/** Open the Smart Scheme & Catalytic Cycle Studio; resolves with what was chosen, or null when closed. */
export function showSmartGallery(o) {
    close?.();
    return new Promise((resolve) => {
        const backdrop = document.createElement('div');
        backdrop.className = 'sg-backdrop';
        backdrop.setAttribute('aria-hidden', 'true');
        const el = document.createElement('div');
        el.className = 'smart-gallery smart-studio';
        el.setAttribute('role', 'dialog');
        el.setAttribute('aria-label', 'Smart Scheme');
        // (set once the gallery is on the page; a tab chosen before then has nothing to fit)
        let refit = () => { };
        let over = false;
        const done = (v) => {
            if (over)
                return;
            over = true;
            document.removeEventListener('pointerdown', outside, true);
            removeEventListener('resize', shut);
            backdrop.remove();
            el.remove();
            if (close === shut)
                close = null;
            resolve(v);
        };
        const shut = () => done(null);
        const outside = (e) => { if (!el.contains(e.target))
            done(null); };
        // Studio Header + Tabs
        const studioHead = document.createElement('div');
        studioHead.className = 'sg-studio-head';
        const titleWrap = document.createElement('div');
        titleWrap.className = 'sg-title-wrap';
        const title = document.createElement('span');
        title.className = 'sg-studio-title';
        title.textContent = 'Smart Scheme Studio';
        const some = o.selected >= 2;
        const studioTip = some
            ? `The ${o.selected} selected structures become the scheme's species in reading order, or stand in for the first stations of a catalytic cycle.`
            : 'Start from a blank topology, wrap a scheme already drawn on the page, or customize a ready-made catalytic cycle before inserting it.';
        const topologyTip = SMART_LAYOUTS.map((l) => `${l.id === 'cycle' ? 'Catalytic Cycle' : l.name}: ${LAYOUT_DESC[l.id]}.`).join(' ');
        titleWrap.append(title, infoIcon(`${studioTip} ${topologyTip}`, 'sg-info'));
        const tabBar = document.createElement('div');
        tabBar.className = 'sg-tabs';
        tabBar.setAttribute('role', 'tablist');
        tabBar.setAttribute('aria-label', 'Studio sections');
        const tabLayouts = document.createElement('button');
        tabLayouts.type = 'button';
        tabLayouts.className = 'sg-tab';
        tabLayouts.dataset.sgTab = 'layouts';
        tabLayouts.setAttribute('role', 'tab');
        tabLayouts.textContent = 'Blank Topologies';
        const tabCycles = document.createElement('button');
        tabCycles.type = 'button';
        tabCycles.className = 'sg-tab';
        tabCycles.dataset.sgTab = 'cycles';
        tabCycles.setAttribute('role', 'tab');
        tabCycles.textContent = 'Catalytic Cycles';
        tabBar.append(tabLayouts, tabCycles);
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'sg-close';
        closeBtn.textContent = '×';
        closeBtn.title = 'Close';
        closeBtn.setAttribute('aria-label', 'Close');
        closeBtn.addEventListener('click', shut);
        studioHead.append(titleWrap, tabBar, closeBtn);
        el.append(studioHead);
        // Top Contextual One-Click Wrap Banner (when a drawn scheme or >=2 structures are selected)
        if (o.canConvert || some) {
            const banner = document.createElement('div');
            banner.className = 'sg-context-banner';
            if (o.canConvert) {
                const wrapBtn = document.createElement('button');
                wrapBtn.type = 'button';
                wrapBtn.className = 'sg-wrap-scheme';
                wrapBtn.dataset.sgAct = 'convert';
                wrapBtn.title = 'Keep the drawn layout with arrows that follow automatically, ready to morph into a Cycle, Snake or Rows';
                wrapBtn.innerHTML = `${SPARKLE_ICON}<span>Wrap Selected Scheme as Live Smart Scheme</span>`;
                wrapBtn.addEventListener('click', () => done({ convert: true }));
                banner.append(wrapBtn);
            }
            if (some) {
                const quickRow = document.createElement('div');
                quickRow.className = 'sg-wrap-structures';
                const label = document.createElement('span');
                label.className = 'sg-wrap-label';
                label.textContent = `Wrap ${o.selected} Selected Structures Into:`;
                quickRow.append(label);
                const quickChoices = [
                    ['line', '→ Line'],
                    ['snake', '↝ Snake'],
                    ['rows', '⇈ Rows'],
                    ['cycle', '↻ Catalytic Cycle'],
                ];
                for (const [lid, text] of quickChoices) {
                    const qb = document.createElement('button');
                    qb.type = 'button';
                    qb.className = 'sg-quick-wrap';
                    qb.dataset.wrapLayout = lid;
                    qb.textContent = text;
                    qb.addEventListener('click', () => done({ layout: lid }));
                    quickRow.append(qb);
                }
                banner.append(quickRow);
            }
            el.append(banner);
        }
        // Tab 1: Blank Topologies
        const pageLayouts = document.createElement('div');
        pageLayouts.className = 'sg-page';
        pageLayouts.dataset.sgPage = 'layouts';
        const tiles = document.createElement('div');
        tiles.className = 'sg-layouts';
        for (const l of SMART_LAYOUTS) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'sg-tile';
            b.dataset.layout = l.id;
            b.title = l.tip;
            b.innerHTML = `<svg viewBox="0 0 27 24" width="40" height="34" aria-hidden="true"><g fill="currentColor" stroke="currentColor" stroke-width="1.2">${SMART_LAYOUT_ICONS[l.id]}</g></svg>`;
            const name = document.createElement('span');
            name.className = 'sg-tile-name';
            name.textContent = l.id === 'cycle' ? 'Catalytic Cycle' : l.name;
            b.append(name);
            b.addEventListener('click', () => done({ layout: l.id }));
            tiles.append(b);
        }
        pageLayouts.append(tiles);
        // Tab 2: Ready-Made Catalytic Cycles & Live Customizer
        const pageCycles = document.createElement('div');
        pageCycles.className = 'sg-page';
        pageCycles.dataset.sgPage = 'cycles';
        const cyclesStudio = document.createElement('div');
        cyclesStudio.className = 'sg-cycles-studio';
        // Category Filter + Search Bar
        const filterBar = document.createElement('div');
        filterBar.className = 'sg-cycles-bar';
        const catGroup = document.createElement('div');
        catGroup.className = 'sg-cats';
        let activeCat = 'all';
        let searchQuery = '';
        const searchInput = document.createElement('input');
        searchInput.type = 'search';
        searchInput.className = 'sg-search';
        searchInput.placeholder = 'Search cycles (Suzuki, Ni/Ir, Rh…)';
        searchInput.setAttribute('aria-label', 'Search catalytic cycles');
        const readyPresets = CYCLE_PRESETS.filter((p) => p.group !== 'blank');
        const cardEls = new Map();
        const applyFilter = () => {
            const q = searchQuery.trim().toLowerCase();
            for (const p of readyPresets) {
                const card = cardEls.get(p.id);
                if (!card)
                    continue;
                const okCat = matchesCategory(p, activeCat);
                const okSearch = !q || p.name.toLowerCase().includes(q) || p.blurb.toLowerCase().includes(q) || p.id.toLowerCase().includes(q);
                card.hidden = !(okCat && okSearch);
            }
        };
        for (const c of CYCLE_CATEGORIES) {
            const cb = document.createElement('button');
            cb.type = 'button';
            cb.className = 'sg-cat';
            cb.dataset.cat = c.id;
            cb.textContent = c.label;
            cb.setAttribute('aria-pressed', String(c.id === activeCat));
            cb.addEventListener('click', () => {
                activeCat = c.id;
                for (const x of catGroup.querySelectorAll('.sg-cat')) {
                    x.setAttribute('aria-pressed', String(x.dataset.cat === activeCat));
                }
                applyFilter();
            });
            catGroup.append(cb);
        }
        searchInput.addEventListener('input', () => {
            searchQuery = searchInput.value;
            applyFilter();
        });
        filterBar.append(catGroup, searchInput);
        cyclesStudio.append(filterBar);
        const split = document.createElement('div');
        split.className = 'sg-cycles-split';
        const cards = document.createElement('div');
        cards.className = 'sg-cycles';
        cards.style.gridTemplateColumns = 'repeat(2, minmax(0, 1fr))';
        const waiting = [];
        // Right-Side Live Preview & Quick Customizer state
        let selectedPreset = readyPresets[0];
        let editedLoops = cloneLoops(selectedPreset.spec);
        let reagentArrows = true;
        let isCustomized = false;
        let activeField = null;
        const custFields = [];
        let buildingFields = false;
        const customizer = document.createElement('div');
        customizer.className = 'sg-customizer';
        const custHead = document.createElement('div');
        custHead.className = 'sg-cust-head';
        const custTitle = document.createElement('span');
        custTitle.className = 'sg-cust-title';
        custHead.append(custTitle);
        const custTip = addInfo(custHead, selectedPreset.blurb, 'sg-cust-info');
        const livePreview = document.createElement('div');
        livePreview.className = 'sg-live-preview';
        const custControls = document.createElement('div');
        custControls.className = 'sg-cust-controls';
        // Compact Rich-Text Formatting Bar (B I U X₂ X²) above customizer fields
        const fmtBar = document.createElement('div');
        fmtBar.className = 'sg-fmt-bar';
        fmtBar.setAttribute('role', 'toolbar');
        fmtBar.setAttribute('aria-label', 'Formula formatting');
        fmtBar.addEventListener('mousedown', (e) => {
            if (e.target.closest('button'))
                e.preventDefault();
        });
        const makeFmtBtn = (html, tip, cls, act) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = `sg-fmt-btn ${cls}`;
            b.innerHTML = html;
            b.title = tip;
            b.setAttribute('aria-label', tip);
            b.addEventListener('click', (e) => {
                e.preventDefault();
                if (activeField && document.activeElement === activeField.el)
                    act(activeField);
            });
            return b;
        };
        const fmtBold = makeFmtBtn('<b>B</b>', 'Bold (Ctrl+B)', 'sg-fmt-bold', (f) => f.toggleLook('bold'));
        const fmtItalic = makeFmtBtn('<i>I</i>', 'Italic (Ctrl+I)', 'sg-fmt-italic', (f) => f.toggleLook('italic'));
        const fmtUnder = makeFmtBtn('<u>U</u>', 'Underline (Ctrl+U)', 'sg-fmt-under', (f) => f.toggleLook('underline'));
        const fmtSub = makeFmtBtn('X<sub>2</sub>', 'Subscript (Ctrl+=)', 'sg-fmt-sub', (f) => f.toggle('sub'));
        const fmtSup = makeFmtBtn('X<sup>2</sup>', 'Superscript (Ctrl+Shift+=)', 'sg-fmt-sup', (f) => f.toggle('sup'));
        fmtBar.append(fmtBold, fmtItalic, fmtUnder, fmtSub, fmtSup);
        const syncFmtBar = () => {
            const f = activeField && document.activeElement === activeField.el ? activeField : null;
            for (const b of [fmtBold, fmtItalic, fmtUnder, fmtSub, fmtSup])
                b.disabled = !f;
            fmtBold.setAttribute('aria-pressed', String(!!f?.hasLook('bold')));
            fmtItalic.setAttribute('aria-pressed', String(!!f?.hasLook('italic')));
            fmtUnder.setAttribute('aria-pressed', String(!!f?.hasLook('underline')));
            fmtSub.setAttribute('aria-pressed', String(!!f?.state('sub')));
            fmtSup.setAttribute('aria-pressed', String(!!f?.state('sup')));
        };
        const centerWrap = document.createElement('div');
        centerWrap.className = 'sg-cust-centers';
        const reagentTip = 'Show or hide the incoming substrate and outgoing byproduct arrows on cycle steps';
        const reagentRow = document.createElement('div');
        reagentRow.className = 'sg-cust-check-row';
        const reagentLab = document.createElement('label');
        reagentLab.className = 'sg-cust-check';
        reagentLab.title = reagentTip;
        const reagentBox = document.createElement('input');
        reagentBox.type = 'checkbox';
        reagentBox.className = 'sg-cust-reagents';
        reagentBox.checked = reagentArrows;
        reagentLab.append(reagentBox, document.createTextNode(' Show Incoming & Outgoing Arrows'));
        reagentRow.append(reagentLab, infoIcon(reagentTip, 'sg-reagent-info'));
        const speciesHead = document.createElement('div');
        speciesHead.className = 'sg-cust-subhead';
        speciesHead.textContent = 'Cycle Species';
        const speciesList = document.createElement('div');
        speciesList.className = 'sg-cust-species';
        custControls.append(fmtBar, centerWrap, reagentRow, speciesHead, speciesList);
        const custActions = document.createElement('div');
        custActions.className = 'sg-cust-actions';
        const resetBtn = document.createElement('button');
        resetBtn.type = 'button';
        resetBtn.className = 'sg-cust-reset';
        resetBtn.textContent = 'Reset';
        resetBtn.title = 'Restore default preset formulas and labels';
        const insertBtn = document.createElement('button');
        insertBtn.type = 'button';
        insertBtn.className = 'sg-insert-cycle primary';
        insertBtn.dataset.sgAct = 'insert-cycle';
        insertBtn.textContent = 'Insert Cycle →';
        insertBtn.title = 'Insert catalytic cycle as a live Smart Scheme';
        custActions.append(resetBtn, insertBtn);
        customizer.append(custHead, livePreview, custControls, custActions);
        const buildEffectivePreset = () => {
            const loops = editedLoops.map((lp, li) => {
                const origLoop = selectedPreset.spec.loops[li] ?? selectedPreset.spec.loops[0];
                return {
                    stations: lp.stations.map((s, idx) => s.trim() || origLoop?.stations[idx] || `Species ${idx + 1}`),
                    stationParts: lp.stations.map((s, idx) => {
                        const ps = lp.stationParts?.[idx];
                        if (s.trim() && ps?.some((p) => p.text.trim()))
                            return ps.map((p) => ({ ...p }));
                        return markupParts(origLoop?.stations[idx] || `Species ${idx + 1}`);
                    }),
                    steps: lp.steps.map((st) => ({ ...st, short: st.name || st.short })),
                    ...(lp.middle !== undefined ? {
                        middle: lp.middle,
                        middleParts: lp.middleParts ? lp.middleParts.map((p) => ({ ...p })) : markupParts(lp.middle),
                    } : {}),
                };
            });
            const spec = {
                ...selectedPreset.spec,
                loops,
            };
            const look = { names: 'full', reagentArrows };
            const preset = {
                ...selectedPreset,
                spec,
            };
            return { preset, look };
        };
        const renderLivePreview = () => {
            const { preset, look } = buildEffectivePreset();
            let svg = null;
            try {
                svg = o.preview(preset, look);
            }
            catch {
                svg = null;
            }
            if (svg) {
                const img = new Image();
                img.className = 'sg-live-img';
                img.alt = `${preset.name} preview`;
                img.draggable = false;
                img.style.width = '100%';
                img.style.height = '100%';
                img.style.objectFit = 'contain';
                img.src = svgDataUrl(svg);
                livePreview.replaceChildren(img);
            }
            else {
                livePreview.replaceChildren();
            }
        };
        const makeCustRichField = (initialParts, placeholder, label, cls, apply) => {
            let lastSig = partsSig(initialParts);
            const syncParts = (parts) => {
                if (buildingFields)
                    return;
                const sig = partsSig(parts);
                if (sig === lastSig)
                    return;
                lastSig = sig;
                apply(parts);
                isCustomized = true;
                renderLivePreview();
            };
            const rf = new RichField(initialParts, {
                placeholder,
                label,
                chem: () => true,
                looks: true,
                done: (parts) => syncParts(parts),
                onState: (f) => {
                    syncFmtBar();
                    syncParts(f.parts());
                },
            });
            for (const token of cls.split(' '))
                if (token)
                    rf.el.classList.add(token);
            rf.el.addEventListener('focus', () => {
                activeField = rf;
                syncFmtBar();
            });
            rf.el.addEventListener('blur', () => {
                setTimeout(() => {
                    if (!customizer.contains(document.activeElement))
                        activeField = null;
                    syncFmtBar();
                }, 0);
            });
            custFields.push(rf);
            return rf;
        };
        const rebuildCustomizerFields = () => {
            buildingFields = true;
            custFields.length = 0;
            activeField = null;
            custTitle.textContent = selectedPreset.name;
            if (custTip)
                setInfo(custTip, selectedPreset.blurb);
            for (const [pid, card] of cardEls) {
                const on = pid === selectedPreset.id;
                card.classList.toggle('selected', on);
                card.setAttribute('aria-pressed', String(on));
            }
            centerWrap.replaceChildren();
            editedLoops.forEach((lp, li) => {
                const row = document.createElement('div');
                row.className = 'sg-cust-field';
                const span = document.createElement('span');
                span.textContent = editedLoops.length > 1 ? `Loop ${li + 1} Center` : 'Cycle Center';
                const initParts = lp.middleParts ? lp.middleParts.map((p) => ({ ...p })) : markupParts(lp.middle ?? '');
                const rf = makeCustRichField(initParts, 'e.g. Suzuki–Miyaura coupling', span.textContent, li === 0 ? 'sg-cust-center' : 'sg-cust-center sg-cust-center-extra', (parts) => {
                    editedLoops[li].middle = partsToMarkup(parts);
                    editedLoops[li].middleParts = parts.map((p) => ({ ...p }));
                });
                rf.el.dataset.loop = String(li);
                row.append(span, rf.el);
                centerWrap.append(row);
            });
            reagentBox.checked = reagentArrows;
            speciesList.replaceChildren();
            let num = 1;
            editedLoops.forEach((lp, li) => {
                lp.stations.forEach((stText, si) => {
                    const row = document.createElement('div');
                    row.className = 'sg-cust-station-row';
                    const badge = document.createElement('span');
                    badge.className = 'sg-station-num';
                    badge.textContent = String(num);
                    const initParts = lp.stationParts?.[si] ? lp.stationParts[si].map((p) => ({ ...p })) : markupParts(stText);
                    const rf = makeCustRichField(initParts, `Species ${num}`, `Species ${num}`, 'sg-cust-station', (parts) => {
                        editedLoops[li].stations[si] = partsToMarkup(parts);
                        editedLoops[li].stationParts ??= editedLoops[li].stations.map((s) => markupParts(s));
                        editedLoops[li].stationParts[si] = parts.map((p) => ({ ...p }));
                    });
                    rf.el.dataset.loop = String(li);
                    rf.el.dataset.station = String(si);
                    row.append(badge, rf.el);
                    speciesList.append(row);
                    num++;
                });
            });
            buildingFields = false;
            syncFmtBar();
            renderLivePreview();
        };
        const selectPreset = (p) => {
            // (the card already picked, clicked again, keeps the edits made to it: a double-click, whose first click is
            // one of these, inserts the cycle as customized, as Insert does; Reset takes the edits back)
            if (p === selectedPreset)
                return;
            selectedPreset = p;
            editedLoops = cloneLoops(p.spec);
            isCustomized = false;
            rebuildCustomizerFields();
        };
        reagentBox.addEventListener('change', () => {
            reagentArrows = reagentBox.checked;
            if (!reagentArrows)
                isCustomized = true;
            renderLivePreview();
        });
        resetBtn.addEventListener('click', () => {
            editedLoops = cloneLoops(selectedPreset.spec);
            reagentArrows = true;
            isCustomized = false;
            rebuildCustomizerFields();
        });
        const resolveSelectedCycle = () => {
            for (const rf of custFields)
                rf.commit();
            const { preset, look } = buildEffectivePreset();
            done({
                cycle: preset,
                look,
                ...(isCustomized ? { customized: true } : {}),
            });
        };
        insertBtn.addEventListener('click', resolveSelectedCycle);
        for (const p of readyPresets) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'sg-card';
            b.dataset.cycleId = p.id;
            b.title = `${p.blurb} (Double-click to insert immediately)`;
            const pic = document.createElement('span');
            pic.className = 'sg-thumb';
            const name = document.createElement('span');
            name.className = 'sg-name';
            name.textContent = p.name;
            b.append(pic, name);
            b.addEventListener('click', () => selectPreset(p));
            b.addEventListener('dblclick', () => {
                selectPreset(p);
                resolveSelectedCycle();
            });
            cards.append(b);
            cardEls.set(p.id, b);
            waiting.push({ p, host: pic });
        }
        split.append(cards, customizer);
        cyclesStudio.append(split);
        pageCycles.append(cyclesStudio);
        let activeTab = o.initialTab ?? 'layouts';
        const setTab = (tab) => {
            activeTab = tab;
            tabLayouts.setAttribute('aria-selected', String(tab === 'layouts'));
            tabCycles.setAttribute('aria-selected', String(tab === 'cycles'));
            pageLayouts.hidden = tab !== 'layouts';
            pageCycles.hidden = tab !== 'cycles';
            // (the two tabs have different widths, so keep the window inside the work area when the tab changes;
            // its height is measured again too, so a taller page is not cut off by the room under the first spot)
            if (el.isConnected) {
                place();
                refit();
            }
        };
        tabLayouts.addEventListener('click', () => setTab('layouts'));
        tabCycles.addEventListener('click', () => setTab('cycles'));
        setTab(activeTab);
        rebuildCustomizerFields();
        el.append(pageLayouts, pageCycles);
        const foot = document.createElement('div');
        foot.className = 'sg-foot';
        const conv = document.createElement('button');
        conv.type = 'button';
        conv.textContent = 'Convert Selection to Smart Scheme';
        conv.title = 'Make the selected scheme (structures and the arrows between them) a Smart Scheme, keeping its layout';
        conv.disabled = !o.canConvert;
        conv.addEventListener('click', () => done({ convert: true }));
        foot.append(conv);
        el.append(foot);
        document.body.append(backdrop, el);
        const a = o.anchor?.getBoundingClientRect();
        const top = a ? Math.max(8, a.bottom + 4) : o.work.top + 16;
        // (moved up to fit when opened near the bottom of the window: its height is what room is left under where it ends up.
        // Measured again when another tab is shown; the pictures coming in don't change its height, as each has a fixed
        // size, and resizing the window closes it)
        const fit = () => {
            const scrolled = el.scrollTop;
            el.style.maxHeight = '';
            const h = el.offsetHeight || 480;
            const at = Math.max(8, Math.min(innerHeight - Math.min(h, innerHeight - 16) - 8, top));
            el.style.top = `${Math.round(at)}px`;
            el.style.maxHeight = `${Math.round(innerHeight - at - 8)}px`;
            // (where it was scrolled to stays: taking the height limit off for a moment would put it back at the top)
            el.scrollTop = scrolled;
        };
        let placed = false;
        function place() {
            const w = el.offsetWidth || 720;
            const left = (o.work.left + o.work.right - w) / 2;
            el.style.left = `${Math.round(Math.max(8, Math.min(innerWidth - w - 8, left)))}px`;
            if (placed)
                return;
            placed = true;
            fit();
        }
        place();
        refit = fit;
        // Render preset thumbnails asynchronously one at a time so the Studio opens immediately
        const show = (host, url) => {
            const img = new Image();
            img.alt = '';
            img.draggable = false;
            img.src = url;
            host.replaceChildren(img);
        };
        const next = () => {
            if (over)
                return;
            const it = waiting.shift();
            if (!it)
                return;
            const key = `${o.styleKey}|${it.p.id}`;
            let url = drawn.get(key);
            if (url === undefined) {
                let svg = null;
                try {
                    svg = o.preview(it.p, { names: 'full', reagentArrows: true });
                }
                catch {
                    svg = null;
                }
                url = svg ? svgDataUrl(svg) : '';
                drawn.set(key, url);
            }
            if (url)
                show(it.host, url);
            setTimeout(next, 0);
        };
        for (let i = waiting.length - 1; i >= 0; i--) {
            const url = drawn.get(`${o.styleKey}|${waiting[i].p.id}`);
            if (url === undefined)
                continue;
            if (url)
                show(waiting[i].host, url);
            waiting.splice(i, 1);
        }
        setTimeout(next, 0);
        // Keyboard navigation between visible tiles and cards
        el.addEventListener('keydown', (e) => {
            const targetEl = e.target;
            const inRich = !!targetEl && (targetEl.isContentEditable || !!targetEl.closest('[contenteditable="true"]'));
            if (e.key === 'Escape') {
                if (inRich)
                    return;
                e.preventDefault();
                e.stopPropagation();
                done(null);
                o.anchor?.focus();
                return;
            }
            const targetTag = targetEl?.tagName;
            if (inRich || targetTag === 'INPUT' || targetTag === 'SELECT' || targetTag === 'TEXTAREA')
                return;
            if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key))
                return;
            const selector = activeTab === 'layouts'
                ? 'button.sg-tile, .sg-foot button:not(:disabled)'
                : 'button.sg-card:not([hidden]), .sg-foot button:not(:disabled)';
            const all = [...el.querySelectorAll(selector)];
            const at = all.indexOf(document.activeElement);
            if (at < 0)
                return;
            e.preventDefault();
            let to = at;
            if (e.key === 'ArrowLeft')
                to = Math.max(0, at - 1);
            else if (e.key === 'ArrowRight')
                to = Math.min(all.length - 1, at + 1);
            else if (e.key === 'Home')
                to = 0;
            else if (e.key === 'End')
                to = all.length - 1;
            else {
                const r = all[at].getBoundingClientRect(), x = r.left + r.width / 2, down = e.key === 'ArrowDown';
                let best = Infinity;
                all.forEach((b, i) => {
                    const q = b.getBoundingClientRect();
                    const dy = down ? q.top - r.bottom : r.top - q.bottom;
                    if (dy < -1)
                        return;
                    const d = dy * 4 + Math.abs(q.left + q.width / 2 - x);
                    if (i !== at && d < best) {
                        best = d;
                        to = i;
                    }
                });
            }
            all[to]?.focus();
        });
        setTimeout(() => {
            if (!over) {
                document.addEventListener('pointerdown', outside, true);
                addEventListener('resize', shut);
            }
        }, 0);
        close = shut;
        if (activeTab === 'cycles')
            el.querySelector('button.sg-card:not([hidden])')?.focus();
        else
            el.querySelector('button.sg-tile')?.focus();
    });
}
