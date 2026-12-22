// The Newman Projection window (right-click a single bond ▸ Newman Projection…, or the Newman
// tool): the Newman projection and the sawhorse side by side (the sawhorse with the eye that shows
// which end is looked from, and Reverse Direction on its box), then the most stable conformers
// from a conformer search (or the conformation the wedges draw), a Turn dial and how the labels
// are written. Drag either picture onto the canvas, or select one and press Insert: the window
// closes and the picture follows the pointer until a click places it. Tab and Shift+Tab in a
// picture step through the conformers.
import { commonName, norm180 } from '../chem/newman';
import { chartTab } from './newman-chart-tab';
import { addInfo, infoIcon, setInfo } from './info-tip';
import { FONT_GROUPS } from '../fonts';
import { minusText } from './minus-text';
import { radioGroup } from './radio-keys';
import { dragPress } from './drag-press';
const el = (tag, props = {}) => Object.assign(document.createElement(tag), props);
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** A conformer's line in the list: the torsion between the biggest groups and its everyday name. */
export function torsionText(c) {
    const phi = Math.round(norm180(c.view.dihedral));
    const name = commonName(phi);
    return `${minusText(phi)}°${name ? ' ' + name : ''}`;
}
export function askNewman(start, host, editing, offer) {
    return new Promise((resolve) => {
        const choice = { ...start };
        let confs = [];
        let drawnConf = null;
        /** Each search made (a newer one makes the answer of an older one not count), whether the newest is still running, and whether the window is over. */
        let req = 0, loading = false, over = false, searches = 0;
        let chartStale = false;
        const d = el('dialog', { className: 'ask newman-dialog dlg-hero' });
        d.setAttribute('aria-label', 'Newman projection');
        const form = el('form', { method: 'dialog' });
        const fontOptions = FONT_GROUPS.map((g) => `<optgroup label="${esc(g.name)}">${g.fonts.map((f) => `<option>${esc(f)}</option>`).join('')}</optgroup>`).join('');
        const presetCtrls = host.presets;
        const presetHeadHtml = presetCtrls
            ? `<div class="np-head-source">${presetCtrls.list.length
                ? `<label class="ask-row"><span>Source</span><select name="preset" aria-label="Source">${presetCtrls.current ? '' : '<option value="">Selected bond</option>'}${presetCtrls.list.map((p) => `<option value="${esc(p.id)}"${p.id === presetCtrls.current ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>`
                : ''}${presetCtrls.canPickBond && presetCtrls.onPickBond
                ? '<button type="button" data-act="pick-bond" title="Select a single bond on the canvas">Select Bond…</button>'
                : ''}</div>`
            : '';
        form.innerHTML = `<div class="dlg-hero-head"><h2>${editing ? 'Edit Newman Projection' : 'Newman Projection'}</h2>${presetHeadHtml}</div>
      ${offer ? '<div class="np-tabs" role="tablist"><button type="button" role="tab" data-tab="proj">Projection</button><button type="button" role="tab" data-tab="chart">Energy Chart</button></div>' : ''}
      <div class="np-page" data-page="proj">
      <div class="dlg-periph-bar np-periph-bar">
        <label class="ask-row"><span>Conformation</span><select name="source"><option value="stable">Most stable (conformer search)</option><option value="drawn">As drawn (wedges)</option></select></label>
        <label class="ask-row"><span>Energies</span><select name="method"><option value="mmff">MMFF94s+ (fast)</option><option value="xtb">GFN2-xTB (local xtb)</option></select></label>
        <label class="ask-row np-turn"><span>Rotate</span><input name="turn" type="range" min="-180" max="180" step="5" aria-label="Rotate the back atom" /><output class="muted"></output></label>
        <button type="button" data-act="swap" title="Look down the bond from the other end (swap front and back carbons)">Reverse Direction</button>
      </div>
      <div class="np-views" role="radiogroup" aria-label="Draw as">
        <div class="np-view" data-kind="newman" role="radio" tabindex="0"><span class="np-cap">Newman</span><canvas class="np-preview hero-preview-canvas" role="img" aria-label="Newman projection preview"></canvas></div>
        <div class="np-view" data-kind="sawhorse" role="radio" tabindex="0"><span class="np-cap">Sawhorse</span><canvas class="np-preview hero-preview-canvas" role="img" aria-label="Sawhorse preview"></canvas></div>
      </div>
      <div class="np-grid">
        <div class="np-right">
          <div class="np-list" role="listbox" aria-label="Conformers"><table><thead><tr><th>#</th><th class="np-th-torsion">Torsion</th><th class="num">kcal/mol</th><th class="num">Share</th></tr></thead><tbody></tbody></table></div>
          <p class="muted small np-status" aria-live="polite"></p>
        </div>
        <div class="np-left">
          <div class="ask-row np-text"><span>Text</span><span class="np-textrow"><select name="font" aria-label="Font"><option value="">Drawing font</option>${fontOptions}</select><input name="size" type="number" min="4" max="72" step="0.5" placeholder="Auto" aria-label="Font size, points" /><button type="button" class="np-face" data-face="bold" aria-pressed="false" title="Bold"><b>B</b></button><button type="button" class="np-face" data-face="italic" aria-pressed="false" title="Italic"><i>I</i></button></span></div>
        </div>
      </div>
      <div class="np-checks dlg-periph-opts">
        <label title="Draw the bonds 120° apart and staggered at exactly 60°, as textbooks do. Off: the conformer's own angles."><input name="ideal" type="checkbox" /> Idealized Angles</label>
        <label title="Make the labels smaller, down to 70%, where they would not fit at full size."><input name="auto" type="checkbox" /> Auto-Scale Text</label>
        <label title="On the sawhorse, a wedge and a hashed wedge on each atom show which groups point toward and away from you."><input name="wedges" type="checkbox" /> Wedges</label>
        <label title="Show (R) or (S) beside each stereocenter on the Newman and sawhorse projections."><input name="rs" type="checkbox" /> R/S Labels</label>
        <label title="Mark the viewing direction on the structure with an eye and a dotted arrow."><input name="mark" type="checkbox" /> Viewing Mark</label>
        <label title="Update the projection automatically whenever its structure changes."><input name="linked" type="checkbox" /> Linked</label>
      </div>
      </div>
      ${offer ? '<div class="np-page" data-page="chart" hidden></div>' : ''}
      <p class="ask-buttons"><button type="button" data-act="cancel">Cancel</button> <button type="submit" class="primary">${editing ? 'Redraw' : 'Insert'}</button></p>`;
        const $ = (q) => form.querySelector(q);
        addInfo(form.querySelector('h2'), `${editing ? 'Select the Newman projection or the sawhorse, then click Redraw.' : 'Drag the Newman projection or the sawhorse onto the canvas, or select one and click Insert, then click on the canvas to place it.'} The eye on the sawhorse shows which end you are looking from. Groups are colored by size on each atom (largest, middle, smallest by A-value): change this in Edit ▸ Settings ▸ Newman Projections.`);
        const listInfo = infoIcon('Conformers looking down this bond, most stable first. Tab in a preview: next conformer. Shift+Tab: previous.');
        $('.np-th-torsion').append(' ', listInfo);
        const views = [...form.querySelectorAll('.np-view')];
        const canvases = new Map(views.map((v) => [v.dataset.kind, v.querySelector('canvas')]));
        const turn = $('input[name=turn]');
        const turnOut = $('.np-turn output');
        const sourceSel = $('select[name=source]');
        const methodSel = $('select[name=method]');
        const body = $('.np-list table').tBodies[0];
        const status = $('.np-status');
        const submit = $('button[type=submit]');
        if (!host.xtb) {
            const o = methodSel.options[1];
            o.disabled = true;
            o.textContent = 'GFN2-xTB (desktop app with xtb installed)';
        }
        const current = () => (choice.source === 'drawn' ? drawnConf : confs[choice.index] ?? null);
        let tab = offer?.first ? 'chart' : 'proj';
        const chart = offer ? chartTab(form.querySelector('[data-page=chart]'), offer.host, offer.start, () => choice.reversed, host.xtb, () => { if (tab === 'chart')
            paint(); }, () => reverse()) : null;
        const rsBox = $('input[name=rs]');
        const rsLabel = rsBox.closest('label');
        const stereoAvail = () => (host.hasStereo ? host.hasStereo(choice.reversed) : true);
        const effectiveChoice = () => (stereoAvail() ? choice : { ...choice, rs: false });
        const syncRsAvail = () => {
            const ok = stereoAvail();
            rsBox.disabled = !ok;
            rsBox.checked = ok ? choice.rs : false;
            rsLabel.title = ok
                ? 'Show (R) or (S) beside each stereocenter on the Newman and sawhorse projections.'
                : 'Neither atom on this bond is an R/S stereocenter.';
        };
        const paint = () => {
            if (tab === 'chart') {
                submit.disabled = !chart?.result();
                return;
            }
            const c = current();
            submit.disabled = !c || loading;
            const eff = effectiveChoice();
            for (const [kind, cv] of canvases) {
                if (!c) {
                    cv.getContext('2d')?.clearRect(0, 0, cv.width, cv.height);
                    continue;
                }
                try {
                    host.paint(eff, c, cv, kind);
                }
                catch { /* drawn on the next change */ }
            }
        };
        const pickKind = (kind) => {
            choice.kind = kind;
            for (const v of views)
                v.setAttribute('aria-checked', String(v.dataset.kind === kind));
        };
        const fillList = () => {
            body.innerHTML = '';
            const rows = choice.source === 'drawn' ? (drawnConf ? [drawnConf] : []) : confs;
            rows.forEach((c, i) => {
                const tr = body.insertRow();
                tr.setAttribute('role', 'option');
                const on = choice.source === 'drawn' || i === choice.index;
                tr.setAttribute('aria-selected', String(on));
                tr.className = on ? 'on' : '';
                tr.innerHTML = `<td>${choice.source === 'drawn' ? '–' : i + 1}</td><td>${esc(torsionText(c))}</td><td class="num">${c.energy === null ? '–' : c.energy.toFixed(2)}</td><td class="num">${c.population === undefined ? '–' : Math.round(c.population * 100) + '%'}</td>`;
                if (choice.source !== 'drawn')
                    tr.addEventListener('click', () => { pick(i); views.find((v) => v.dataset.kind === choice.kind)?.focus(); });
            });
        };
        const pick = (i) => {
            choice.index = Math.max(0, Math.min(confs.length - 1, i));
            fillList();
            body.rows[choice.index]?.scrollIntoView({ block: 'nearest' });
            paint();
        };
        /** Search again (`note`: why, said while it runs and after). */
        const load = async (note = '') => {
            const ask = ++req;
            loading = true;
            searches++;
            paint();
            status.textContent = (note ? note + ' ' : '') + (choice.source === 'drawn' ? 'Building the shape the wedges draw…' : 'Searching conformers…');
            try {
                if (choice.source === 'drawn') {
                    const got = await host.drawn(choice.reversed);
                    if (ask !== req || over)
                        return;
                    drawnConf = typeof got === 'string' ? null : got;
                    status.textContent = typeof got === 'string' ? got : note;
                }
                else {
                    const got = await host.list(choice.reversed, choice.method, (t) => { if (ask === req && !over)
                        status.textContent = t; });
                    if (ask !== req || over)
                        return;
                    confs = got;
                    if (choice.index >= confs.length)
                        choice.index = 0;
                    status.textContent = confs.length ? note : 'No conformers were found.';
                    setInfo(listInfo, `${confs.length} conformer${confs.length === 1 ? '' : 's'} looking down this bond, most stable first (${choice.method === 'xtb' ? 'GFN2-xTB' : 'MMFF94s+'}). Tab in a preview: next conformer. Shift+Tab: previous.`);
                }
            }
            catch (e) {
                if (ask !== req || over)
                    return;
                const msg = e?.message ?? String(e);
                status.textContent = msg === 'stopped' ? '' : msg;
                // (what was found before, perhaps looking from the other end, is not this search's answer:
                // nothing is shown or inserted for it)
                if (choice.source === 'drawn')
                    drawnConf = null;
                else
                    confs = [];
                // (not when the MMFF94s+ search under it failed: that would fail again)
                if (choice.source !== 'drawn' && choice.method === 'xtb' && msg !== 'stopped' && e?.stage !== 'mmff') {
                    // xTB failed: the menu goes back to MMFF94s+, and MMFF94s+ is searched
                    choice.method = 'mmff';
                    methodSel.value = 'mmff';
                    fillList();
                    void load(`${msg.replace(/\.?$/, '.')} Using MMFF94s+ instead.`);
                    return;
                }
            }
            finally {
                searches--;
                if (ask === req)
                    loading = false;
            }
            syncRsAvail();
            fillList();
            paint();
        };
        pickKind(choice.kind);
        sourceSel.value = choice.source;
        methodSel.value = choice.method === 'xtb' && host.xtb ? 'xtb' : 'mmff';
        choice.method = methodSel.value;
        methodSel.disabled = choice.source === 'drawn';
        turn.value = String(choice.turn);
        turnOut.textContent = `${minusText(choice.turn)}°`;
        choice.text = { ...choice.text };
        const flags = ['ideal', 'wedges', 'rs', 'mark', 'linked'];
        for (const k of flags) {
            const box = $(`input[name=${k}]`);
            box.checked = choice[k];
            box.addEventListener('change', () => { choice[k] = box.checked; paint(); });
        }
        const reverse = () => {
            choice.reversed = !choice.reversed;
            choice.index = 0;
            drawnConf = null;
            void load();
            if (tab === 'chart') {
                chartStale = false;
                chart?.open(true);
            }
            else {
                chartStale = true;
                chart?.stop();
            }
        };
        form.querySelector('[data-page="proj"] [data-act="swap"]')?.addEventListener('click', reverse);
        syncRsAvail();
        const autoBox = $('input[name=auto]'), fontSel = $('select[name=font]'), sizeBox = $('input[name=size]');
        autoBox.checked = choice.text.auto;
        autoBox.addEventListener('change', () => { choice.text.auto = autoBox.checked; paint(); });
        if (choice.text.font && ![...fontSel.options].some((o) => o.value === choice.text.font))
            fontSel.add(new Option(choice.text.font, choice.text.font));
        fontSel.value = choice.text.font ?? '';
        fontSel.addEventListener('change', () => { if (fontSel.value)
            choice.text.font = fontSel.value;
        else
            delete choice.text.font; paint(); });
        sizeBox.value = choice.text.size !== undefined ? String(choice.text.size) : '';
        sizeBox.addEventListener('input', () => { const v = Number(sizeBox.value); if (sizeBox.value !== '' && isFinite(v) && v >= 4 && v <= 72)
            choice.text.size = v;
        else
            delete choice.text.size; paint(); });
        for (const b of form.querySelectorAll('.np-face')) {
            const k = b.dataset.face;
            b.setAttribute('aria-pressed', String(!!choice.text[k]));
            b.addEventListener('click', () => { if (choice.text[k])
                delete choice.text[k];
            else
                choice.text[k] = true; b.setAttribute('aria-pressed', String(!!choice.text[k])); paint(); });
        }
        turn.addEventListener('input', () => { choice.turn = Number(turn.value) || 0; turnOut.textContent = `${minusText(choice.turn)}°`; paint(); });
        turn.addEventListener('dblclick', () => { choice.turn = 0; turn.value = '0'; turnOut.textContent = '0°'; paint(); });
        sourceSel.addEventListener('change', () => { choice.source = sourceSel.value; methodSel.disabled = choice.source === 'drawn'; void load(); });
        methodSel.addEventListener('change', () => { choice.method = methodSel.value; choice.index = 0; void load(); });
        // a picture is selected by a click (or Space), and dragged out of the window onto the canvas
        for (const v of views) {
            const kind = v.dataset.kind;
            v.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') {
                e.preventDefault();
                pickKind(kind);
            } });
            // (chosen by the arrow keys too, which click it)
            v.addEventListener('click', () => pickKind(kind));
            v.addEventListener('pointerdown', (e) => {
                if (!dragPress(e) || e.target.closest('button'))
                    return;
                pickKind(kind);
                const c = current();
                if (editing || !c || loading)
                    return;
                const x0 = e.clientX, y0 = e.clientY;
                const move = (ev) => {
                    if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6)
                        return;
                    stopDrag();
                    d.close();
                    const eff = effectiveChoice();
                    finish({ choice: { ...eff, text: { ...eff.text } }, conf: c, drag: { x: ev.clientX, y: ev.clientY } });
                };
                const stopDrag = () => { window.removeEventListener('pointermove', move, true); window.removeEventListener('pointerup', stopDrag, true); window.removeEventListener('pointercancel', stopDrag, true); };
                window.addEventListener('pointermove', move, true);
                window.addEventListener('pointerup', stopDrag, true);
                // (a touch the browser takes for a scroll ends in pointercancel, not pointerup)
                window.addEventListener('pointercancel', stopDrag, true);
            });
        }
        // Tab (and Up and Down) step through the conformers while the preview has focus; past either end
        // Tab moves on as usual. Left and Right choose Newman or Sawhorse, as for other option buttons
        // (radioGroup: the other way round in a layout right to left)
        radioGroup($('.np-views'));
        for (const v of views)
            v.addEventListener('keydown', (e) => {
                if (choice.source === 'drawn' || !confs.length)
                    return;
                const step = e.key === 'Tab' ? (e.shiftKey ? -1 : 1) : e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
                if (!step)
                    return;
                const next = choice.index + step;
                // (Up and Down stop at either end, rather than choosing the other picture)
                if (next < 0 || next >= confs.length) {
                    if (e.key !== 'Tab')
                        e.preventDefault();
                    return;
                }
                e.preventDefault();
                pick(next);
            });
        // the tabs: the chart's scan starts the first time its tab is shown
        const show = (t) => {
            tab = t;
            for (const b of form.querySelectorAll('[data-tab]')) {
                b.setAttribute('aria-selected', String(b.dataset.tab === t));
                b.tabIndex = b.dataset.tab === t ? 0 : -1;
            }
            for (const p of form.querySelectorAll('[data-page]'))
                p.hidden = p.dataset.page !== t;
            submit.textContent = t === 'chart' ? (editing ? 'Redraw Chart' : 'Insert Chart') : editing ? 'Redraw' : 'Insert';
            if (t === 'chart') {
                chart?.open(chartStale);
                chartStale = false;
            }
            paint();
        };
        for (const b of form.querySelectorAll('[data-tab]')) {
            b.addEventListener('click', () => show(b.dataset.tab));
            b.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                e.preventDefault();
                const t = tab === 'proj' ? 'chart' : 'proj';
                show(t);
                form.querySelector(`[data-tab=${t}]`).focus();
            } });
        }
        d.append(form);
        document.body.append(d);
        const finish = (v) => {
            if (over)
                return;
            over = true;
            loading = false;
            const running = searches > 0 || !!chart?.busy();
            chart?.stop();
            // (accepted or canceled, a conformer search still running, such as xTB's, is no longer wanted;
            // with none of this window's running, the shared workers are left to other windows' jobs)
            host.stop(running);
            d.remove();
            resolve(v);
        };
        form.querySelector('select[name=preset]')?.addEventListener('change', (e) => {
            const id = e.target.value;
            if (!id || !presetCtrls?.onPickPreset)
                return;
            const onChart = tab === 'chart';
            const keep = { kind: choice.kind, ideal: choice.ideal, wedges: choice.wedges, rs: choice.rs, text: { ...choice.text } };
            d.close();
            finish(null);
            presetCtrls.onPickPreset(id, onChart, keep);
        });
        form.querySelector('[data-act=pick-bond]')?.addEventListener('click', () => {
            if (!presetCtrls?.onPickBond)
                return;
            const onChart = tab === 'chart';
            d.close();
            finish(null);
            presetCtrls.onPickBond(onChart);
        });
        $('[data-act=cancel]').addEventListener('click', () => { d.close(); finish(null); });
        d.addEventListener('cancel', () => finish(null));
        d.addEventListener('keydown', (e) => { if (e.key !== 'Escape')
            e.stopPropagation(); });
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            if (tab === 'chart') {
                const r = chart?.result();
                if (!r)
                    return;
                d.close();
                finish({ choice: { ...choice }, ...r });
                return;
            }
            const c = current();
            if (!c)
                return;
            d.close();
            const eff = effectiveChoice();
            finish({ choice: { ...eff, text: { ...eff.text } }, conf: c });
        });
        d.showModal();
        if (offer)
            show(tab);
        if (tab === 'proj')
            views.find((v) => v.dataset.kind === choice.kind)?.focus();
        else
            form.querySelector('[data-tab=chart]').focus();
        void load();
    });
}
