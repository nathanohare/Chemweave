// Small windows that ask for a value or two (Rotate…, Scale…). The desktop app can't rely on
// the browser's own prompt boxes, so these are drawn by the page.
import { bindNumericStep, keepInRange } from './num-range';
import { previewSlot, showDialog } from './dialog-host';
import { addInfo } from './info-tip';
/** Show the fields; resolves with what was entered, or null if the window was cancelled. */
export function ask(title, fields, opts = {}) {
    return new Promise((resolve) => {
        const d = document.createElement('dialog');
        d.className = opts.className ? `ask ${opts.className}` : 'ask';
        if (fields.length === 1 && fields[0].compact)
            d.classList.add('ask-compact');
        const form = document.createElement('form');
        form.className = 'ask-form';
        form.noValidate = true;
        const h = document.createElement('h2');
        h.textContent = title;
        form.append(h);
        // the window's help sits in an "i" beside its title; a window with nothing to fill in (no
        // fields, nothing of the caller's own) is a message, and its note is the message
        if (opts.note && (fields.length || opts.body))
            addInfo(h, opts.note);
        else if (opts.note) {
            const p = document.createElement('p');
            p.className = 'muted';
            p.textContent = opts.note;
            form.append(p);
        }
        if (opts.lines?.length) {
            const t = document.createElement('table');
            t.className = 'ask-lines';
            for (const [a, b] of opts.lines) {
                const tr = t.insertRow();
                tr.insertCell().textContent = a;
                tr.insertCell().textContent = b;
            }
            form.append(t);
        }
        if (opts.points?.length) {
            const ul = document.createElement('ul');
            ul.className = 'ask-points';
            for (const x of opts.points)
                ul.appendChild(document.createElement('li')).textContent = x;
            form.append(ul);
        }
        const inputs = new Map();
        const inlines = [];
        for (const f of fields) {
            if (f.type === 'heading') {
                const sub = document.createElement('h3');
                sub.className = 'ask-subhead';
                if (f.sec)
                    sub.dataset.sec = f.sec;
                sub.textContent = f.label;
                if (f.help)
                    addInfo(sub, f.help);
                form.append(sub);
                continue;
            }
            const row = document.createElement('label');
            row.className = 'ask-row' + (f.indent ? ' ask-indent' : '');
            row.dataset.field = f.name;
            const name = document.createElement('span');
            name.className = 'ask-name';
            name.textContent = f.label;
            let input;
            if (f.type === 'textarea') {
                const ta = document.createElement('textarea');
                ta.rows = 8;
                ta.value = f.value;
                ta.spellcheck = false;
                if (f.growRows) {
                    ta.classList.add('ask-growing');
                    const resize = () => { ta.rows = Math.max(3, Math.min(8, ta.value.split('\n').length)); };
                    resize();
                    ta.addEventListener('input', resize);
                }
                if (f.enterSubmits) {
                    ta.addEventListener('keydown', (e) => {
                        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !ta.value.trimEnd().includes('\n')) {
                            e.preventDefault();
                            ta.form?.requestSubmit();
                        }
                    });
                }
                if (f.placeholder)
                    ta.placeholder = f.placeholder;
                input = ta;
                row.classList.add('ask-wide');
            }
            else if (f.type === 'checkbox') {
                const inp = document.createElement('input');
                inp.type = 'checkbox';
                inp.checked = f.value === 'true';
                input = inp;
                row.classList.add('ask-check');
            }
            else if (f.options) {
                const sel = document.createElement('select');
                for (const o of f.options)
                    sel.add(new Option(o.label, o.value, false, o.value === f.value));
                input = sel;
            }
            else {
                const inp = document.createElement('input');
                inp.type = f.type ?? 'text';
                if (inp.type === 'number') {
                    inp.step = f.step !== undefined ? String(f.step) : 'any';
                    if (f.min !== undefined || f.max !== undefined)
                        keepInRange(inp, f.min ?? -Infinity, f.max ?? Infinity, f.unit, f.step);
                    else if (f.step !== undefined)
                        bindNumericStep(inp, f.step);
                }
                inp.value = f.value;
                if (f.placeholder)
                    inp.placeholder = f.placeholder;
                if (f.suggestions) {
                    const dl = document.createElement('datalist');
                    dl.id = `ask-list-${f.name}-${Math.random().toString(36).slice(2, 8)}`;
                    for (const sg of f.suggestions)
                        dl.append(new Option(sg));
                    inp.setAttribute('list', dl.id);
                    row.append(dl);
                }
                input = inp;
            }
            inputs.set(f.name, input);
            if (f.type === 'checkbox')
                row.append(input, name);
            else
                row.append(name, input);
            if (f.unit) {
                const u = document.createElement('span');
                u.className = 'muted';
                u.textContent = f.unit;
                row.append(u);
            }
            if (f.inserts && input instanceof HTMLInputElement) {
                const box = input, sel = document.createElement('select');
                sel.className = 'ask-inserts';
                sel.setAttribute('aria-label', `${f.inserts.label} in ${f.label}`);
                sel.title = `${f.inserts.label}: inserts at the cursor`;
                sel.add(new Option(`${f.inserts.label} ▾`, '', true, true));
                sel.options[0].disabled = true;
                for (const it of f.inserts.items)
                    sel.add(new Option(it.label, it.text));
                sel.addEventListener('change', (e) => {
                    e.stopPropagation();
                    const t = sel.value;
                    sel.selectedIndex = 0;
                    if (!t)
                        return;
                    const at = box.selectionStart ?? box.value.length, to = box.selectionEnd ?? at;
                    box.setRangeText(t, at, to, 'end');
                    box.focus();
                    box.dispatchEvent(new Event('input', { bubbles: true }));
                });
                sel.addEventListener('input', (e) => e.stopPropagation());
                row.append(sel);
            }
            if (f.beside) {
                const sel = document.createElement('select');
                sel.className = 'ask-beside';
                sel.setAttribute('aria-label', f.beside.label);
                for (const o of f.beside.options)
                    sel.add(new Option(o.label, o.value, false, o.value === f.beside.value));
                row.classList.add('ask-has-beside');
                row.append(sel);
                inputs.set(f.beside.name, sel);
            }
            if (f.colors && input instanceof HTMLSelectElement) {
                const sel = input, when = f.colors.when;
                const box = document.createElement('span');
                box.className = 'ask-colors';
                for (const c of f.colors.items) {
                    const inp = document.createElement('input');
                    inp.type = 'color';
                    inp.value = c.value;
                    inp.title = c.label;
                    inp.setAttribute('aria-label', c.label);
                    box.append(inp);
                    inputs.set(c.name, inp);
                }
                const shown = () => { box.hidden = sel.value !== when; };
                shown();
                sel.addEventListener('change', shown);
                row.append(box);
            }
            if (f.inline) {
                const slot = document.createElement('span');
                slot.className = 'ask-inline';
                slot.setAttribute('aria-hidden', 'true');
                if (f.short && f.type !== 'checkbox') {
                    // the list and its picture together, in the boxes' column
                    const pair = document.createElement('span');
                    pair.className = 'ask-pair';
                    input.replaceWith(pair);
                    pair.append(input, slot);
                }
                else
                    row.append(slot);
                if (f.type === 'checkbox')
                    row.classList.add('ask-has-inline');
                const el = input;
                inlines.push(() => slot.replaceChildren(f.inline(el instanceof HTMLInputElement && el.type === 'checkbox' ? String(el.checked) : el.value)));
            }
            if (f.exampleHtml) {
                const ex = document.createElement('span');
                ex.className = 'ask-example';
                ex.setAttribute('aria-hidden', 'true');
                ex.innerHTML = f.exampleHtml;
                row.classList.add('ask-has-example');
                row.append(ex);
            }
            if (f.help)
                addInfo(name, f.help);
            form.append(row);
        }
        if (opts.actions) {
            const row = document.createElement('div');
            row.className = 'ask-row ask-actions';
            const name = document.createElement('span');
            name.className = 'ask-name';
            name.textContent = opts.actions.label;
            const out = document.createElement('span');
            out.className = 'muted small';
            out.setAttribute('aria-live', 'polite');
            const say = (t) => { out.textContent = t; };
            const btns = document.createElement('span');
            btns.className = 'ask-action-buttons';
            for (const a of opts.actions.buttons) {
                const b = document.createElement('button');
                b.type = 'button';
                b.textContent = a.text;
                b.addEventListener('click', () => a.run(say));
                btns.append(b);
            }
            row.append(name, btns, out);
            if (opts.actions.help)
                addInfo(name, opts.actions.help);
            form.append(row);
        }
        if (opts.body)
            form.append(opts.body);
        const buttons = document.createElement('p');
        buttons.className = 'ask-buttons';
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.textContent = 'Cancel';
        const ok = document.createElement('button');
        ok.type = 'submit';
        ok.className = 'primary';
        ok.textContent = opts.ok ?? 'OK';
        if (opts.noCancel)
            buttons.append(ok);
        else
            buttons.append(cancel, ok);
        form.append(buttons);
        d.append(form);
        let finished = false;
        const done = (v) => {
            if (finished)
                return;
            finished = true;
            if (d.open)
                d.close();
            d.remove();
            resolve(v);
        };
        const values = () => {
            const out = {};
            for (const [k, el] of inputs)
                out[k] = el instanceof HTMLInputElement && el.type === 'checkbox' ? String(el.checked) : el.value;
            return out;
        };
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            done(values());
        });
        // fields that follow another (Method after Program): changed at once, so the person sees it before saving
        const followers = fields.filter((f) => f.follow);
        if (followers.length) {
            const nameOf = new Map();
            for (const [k, el] of inputs)
                nameOf.set(el, k);
            const follow = (e) => {
                const changed = e.target ? nameOf.get(e.target) : undefined;
                if (!changed)
                    return;
                for (const f of followers) {
                    const el = inputs.get(f.name);
                    if (!el || f.name === changed)
                        continue;
                    const v = f.follow(values(), changed);
                    if (v === undefined || v === el.value || el instanceof HTMLInputElement && el.type === 'checkbox')
                        continue;
                    el.value = v;
                    // (the preview and live listeners hear it as a change by the person)
                    el.dispatchEvent(new Event('input', { bubbles: true }));
                }
            };
            form.addEventListener('change', follow);
        }
        // fields switched off by another's value (their own values still come back)
        const gated = fields.filter((f) => f.disabledWhen);
        if (gated.length) {
            const gate = () => {
                const now = values();
                for (const f of gated) {
                    const off = f.disabledWhen(now);
                    for (const name of [f.name, f.beside?.name]) {
                        const el = name ? inputs.get(name) : undefined;
                        if (el)
                            el.disabled = off;
                    }
                    inputs.get(f.name)?.closest('.ask-row')?.classList.toggle('ask-off', off);
                }
            };
            gate();
            form.addEventListener('input', gate);
            form.addEventListener('change', gate);
        }
        if (opts.onInput) {
            const live = () => opts.onInput(values());
            form.addEventListener('input', live);
            form.addEventListener('change', live);
            queueMicrotask(live);
        }
        cancel.addEventListener('click', () => done(null));
        d.addEventListener('close', () => done(null));
        showDialog(d);
        // the pictures of the choices, drawn now and again as anything changes
        let big = null;
        if (opts.preview) {
            big = opts.preview.below ? null : previewSlot(opts.preview.title, opts.preview.wide);
            if (!big && opts.preview.below) {
                // a heading and the picture after the last field
                const h = document.createElement('h3');
                h.className = 'ask-preview-title';
                h.textContent = opts.preview.title;
                big = document.createElement('div');
                big.className = 'ask-preview ask-preview-below';
                form.insertBefore(h, buttons);
                form.insertBefore(big, buttons);
            }
            else if (!big) {
                big = document.createElement('div');
                big.className = 'ask-preview';
                form.insertBefore(big, form.querySelector('.ask-row'));
            }
        }
        // the field being pointed at, or else typed in: the preview can show what it sets
        let hovered, focused, shownFor;
        const fieldOf = (t) => (t instanceof Element ? (t.closest('[data-field]')?.dataset.field) : undefined);
        const drawBig = () => {
            shownFor = hovered ?? focused;
            if (big && opts.preview)
                big.replaceChildren(opts.preview.draw(values(), shownFor));
        };
        const redraw = () => {
            for (const f of inlines)
                f();
            drawBig();
        };
        if (inlines.length || big) {
            redraw();
            form.addEventListener('input', redraw);
            form.addEventListener('change', redraw);
        }
        if (big) {
            const moved = () => { if ((hovered ?? focused) !== shownFor)
                drawBig(); };
            form.addEventListener('mouseover', (e) => { hovered = fieldOf(e.target); moved(); });
            form.addEventListener('mouseleave', () => { hovered = undefined; moved(); });
            form.addEventListener('focusin', (e) => { focused = fieldOf(e.target); moved(); });
            form.addEventListener('focusout', (e) => { if (!fieldOf(e.relatedTarget)) {
                focused = undefined;
                moved();
            } });
        }
        // (a page of the Settings window takes no focus: src/ui/dialog-host.ts)
        if (d.classList.contains('embedded'))
            return;
        const first = form.querySelector('input:not([type=checkbox], [type=color], :disabled), textarea:not(:disabled)');
        first?.focus();
        first?.select();
        // a message with only its one button (About): that button has the focus, not a link in the message
        if (!first && !fields.length && opts.noCancel)
            ok.focus();
    });
}
/**
 * A message with a button for each choice (the primary one last, as the system's own windows
 * have it), and more about it behind an "i" beside the title; resolves with the choice picked.
 * Escape, or closing the window, picks `dismiss`.
 */
export function askChoice(title, message, choices, dismiss, info) {
    return new Promise((resolve) => {
        const d = document.createElement('dialog');
        d.className = 'ask';
        const form = document.createElement('form');
        form.className = 'ask-form';
        form.noValidate = true;
        const h = document.createElement('h2');
        h.textContent = title;
        if (info)
            addInfo(h, info);
        const p = document.createElement('p');
        p.className = 'muted ask-message';
        p.textContent = message;
        const buttons = document.createElement('p');
        buttons.className = 'ask-buttons';
        let finished = false;
        const done = (v) => {
            if (finished)
                return;
            finished = true;
            if (d.open)
                d.close();
            d.remove();
            resolve(v);
        };
        let primary = null;
        let focused = null;
        const shown = performance.now();
        for (const c of choices) {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = c.label;
            if (c.primary) {
                b.className = 'primary';
                primary = b;
            }
            if (c.focus)
                focused = b;
            b.addEventListener('click', (e) => {
                // (a key press has detail 0; some browsers count the clicks afresh on a new element, so the time counts too)
                if (c.careful && (e.detail > 1 || (e.detail > 0 && performance.now() - shown < 500)))
                    return;
                done(c.value);
            });
            buttons.append(b);
        }
        form.append(h, p, buttons);
        form.addEventListener('submit', (e) => e.preventDefault());
        d.append(form);
        d.addEventListener('close', () => done(dismiss));
        showDialog(d);
        (focused ?? primary)?.focus();
    });
}
