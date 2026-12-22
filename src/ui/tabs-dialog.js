// Document Home ▸ Paragraph ▸ Tabs… (retrospective audit G5-09): Word's Tabs window. The stops
// in a list under the Tab stop position box, Alignment and Leader as radio buttons, and Set, Clear
// and Clear All, in place of one typed list. Positions take in, cm, mm or pt (inches when none).
import { showDialog } from './dialog-host';
import { addInfo } from './info-tip';
import { parseLength, showLength } from './para-rows';
export const TAB_KINDS = [['left', 'Left'], ['center', 'Center'], ['right', 'Right'], ['decimal', 'Decimal']];
export const TAB_LEADERS = [['', 'None'], ['dot', 'Dots …….'], ['hyphen', 'Dashes -------'], ['underscore', 'Line ______']];
/** The window: resolves with the stops (sorted, one per position) on OK, or null on Cancel. */
export async function editTabStops(current) {
    return (await tabsWindow(current, undefined))?.stops ?? null;
}
/**
 * The window with Word's Default tab stops box too (a document's: how far apart the tab stops
 * after the paragraph's own fall, in points): resolves with both on OK, or null on Cancel.
 */
export function editTabs(current, defaultTab) {
    return tabsWindow(current, defaultTab);
}
/** Longest default tab stop Word takes (w:defaultTabStop up to 31680 twentieths of a point: 22 in). */
const MAX_DEFAULT_TAB = 1584;
/** Shortest default tab stop taken here: 0.01 in (a Word file keeps twentieths of a point). */
const MIN_DEFAULT_TAB = 0.72;
function tabsWindow(current, defaultTab) {
    return new Promise((resolve) => {
        let stops = current.map((t) => ({ ...t })).sort((a, b) => a.pos - b.pos);
        let picked = stops.length ? 0 : -1;
        const d = document.createElement('dialog');
        d.className = 'ask tabs-dialog';
        d.setAttribute('aria-label', 'Tabs');
        const form = document.createElement('form');
        form.method = 'dialog';
        const h = document.createElement('h2');
        h.textContent = 'Tabs';
        const every = defaultTab ?? 36;
        addInfo(h, `Type a position (inches unless you add cm, mm or pt), choose its alignment and leader, and click Set. After the last stop, tabs fall every ${showLength(every, 'in')} in${defaultTab !== undefined ? ' (Default tab stops)' : ''}. You can also click the ruler to set a stop.`);
        const posLabel = document.createElement('label');
        posLabel.className = 'tabs-pos';
        posLabel.textContent = 'Tab stop position';
        const pos = document.createElement('input');
        pos.type = 'text';
        pos.autocomplete = 'off';
        posLabel.append(pos);
        const list = document.createElement('select');
        list.size = 6;
        list.className = 'tabs-list';
        list.setAttribute('aria-label', 'Tab stops');
        const left = document.createElement('div');
        left.className = 'tabs-left';
        left.append(posLabel, list);
        const radios = (legend, name, choices) => {
            const fs = document.createElement('fieldset');
            const lg = document.createElement('legend');
            lg.textContent = legend;
            fs.append(lg);
            for (const [v, t] of choices) {
                const l = document.createElement('label');
                const r = document.createElement('input');
                r.type = 'radio';
                r.name = name;
                r.value = v;
                l.append(r, ` ${t}`);
                fs.append(l);
            }
            return fs;
        };
        const right = document.createElement('div');
        right.className = 'tabs-right';
        // Default tab stops (documents): how far apart the tabs after the last stop fall
        let deflt = null;
        if (defaultTab !== undefined) {
            const dl = document.createElement('label');
            dl.className = 'tabs-default';
            dl.textContent = 'Default tab stops';
            deflt = document.createElement('input');
            deflt.type = 'text';
            deflt.autocomplete = 'off';
            deflt.name = 'defaultTab';
            deflt.value = `${showLength(defaultTab, 'in')} in`;
            dl.append(deflt);
            right.append(dl);
        }
        right.append(radios('Alignment', 'kind', TAB_KINDS), radios('Leader', 'leader', TAB_LEADERS));
        const body = document.createElement('div');
        body.className = 'tabs-body';
        body.append(left, right);
        const btn = (text, title, act) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = text;
            b.title = title;
            b.addEventListener('click', act);
            return b;
        };
        const status = document.createElement('span');
        status.className = 'tabs-status';
        status.setAttribute('role', 'status');
        const actions = document.createElement('p');
        actions.className = 'tabs-actions';
        const radio = (name, v) => form.querySelector(`input[name=${name}][value="${v}"]`);
        const checked = (name) => form.querySelector(`input[name=${name}]:checked`)?.value ?? '';
        const showPicked = () => {
            const t = stops[picked];
            radio('kind', t?.kind ?? 'left').checked = true;
            radio('leader', t?.leader ?? '').checked = true;
            pos.value = t ? showLength(t.pos, 'in') + ' in' : '';
        };
        const fill = () => {
            list.replaceChildren(...stops.map((t, i) => new Option(`${showLength(t.pos, 'in')} in`, String(i), false, i === picked)));
            clear.disabled = picked < 0;
            clearAll.disabled = !stops.length;
        };
        const set = () => {
            if (!pos.value.trim())
                return true;
            const at = parseLength(pos.value, 'in');
            if (at === null || at <= 0) {
                status.textContent = 'Type a position above 0, such as 1.5 or 3 cm.';
                pos.focus();
                return false;
            }
            status.textContent = '';
            const leader = checked('leader');
            const kind = (checked('kind') || 'left');
            // the stop shown in the box (or one shown with the same text) keeps its own position: the box
            // shows it rounded to 0.01 in, and reading that back would move it (a 1 cm stop is 28.35 pt,
            // shown as 0.39 in = 28.08 pt), so an unchanged OK changed the tabs (review of F5, R02)
            // (the stop picked in the list first, when two are shown with the same text; F5b-R07)
            const shownAs = (t) => !!t && showLength(t.pos, 'in') === showLength(at, 'in');
            const same = shownAs(stops[picked]) ? stops[picked] : stops.find(shownAs);
            const stop = { pos: same ? same.pos : at, kind, ...(leader ? { leader } : {}) };
            stops = stops.filter((t) => t !== same);
            stops.push(stop);
            stops.sort((a, b) => a.pos - b.pos);
            picked = stops.indexOf(stop);
            fill();
            return true;
        };
        const clear = btn('Clear', 'Remove the selected tab stop', () => { if (picked < 0)
            return; stops.splice(picked, 1); picked = Math.min(picked, stops.length - 1); fill(); showPicked(); });
        const clearAll = btn('Clear All', 'Remove every tab stop', () => { stops = []; picked = -1; fill(); showPicked(); });
        actions.append(btn('Set', 'Add the tab stop, or change the one at this position', () => { set(); }), clear, clearAll, status);
        list.addEventListener('change', () => { picked = Number(list.value); showPicked(); clear.disabled = picked < 0; });
        pos.addEventListener('keydown', (e) => { if (e.key === 'Enter') {
            e.preventDefault();
            set();
        } });
        const buttons = document.createElement('p');
        buttons.className = 'ask-buttons';
        const cancel = btn('Cancel', '', () => { d.close(); });
        cancel.removeAttribute('title');
        const ok = document.createElement('button');
        ok.type = 'submit';
        ok.className = 'primary';
        ok.textContent = 'Apply';
        buttons.append(cancel, ok);
        form.append(h, body, actions, buttons);
        d.append(form);
        let result = null;
        /** The default tab stops typed (the one given when its text wasn't changed: it shows rounded), or null when it can't be read. */
        const defaultTyped = () => {
            if (!deflt || defaultTab === undefined)
                return null;
            if (deflt.value.trim() === `${showLength(defaultTab, 'in')} in` || deflt.value.trim() === showLength(defaultTab, 'in'))
                return defaultTab;
            const v = parseLength(deflt.value, 'in');
            return v !== null && v >= MIN_DEFAULT_TAB - 1e-9 && v <= MAX_DEFAULT_TAB ? v : null;
        };
        // OK sets what is typed in the box first, as Word does
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            if (!set())
                return;
            if (deflt) {
                const v = defaultTyped();
                if (v === null) {
                    status.textContent = 'Type a default tab stop from 0.01 in to 22 in, such as 0.5 or 1.25 cm.';
                    deflt.focus();
                    return;
                }
                result = { stops, defaultTab: v };
            }
            else
                result = { stops };
            d.close();
        });
        d.addEventListener('close', () => { d.remove(); resolve(result); });
        document.body.append(d);
        showDialog(d);
        fill();
        showPicked();
        pos.focus();
    });
}
