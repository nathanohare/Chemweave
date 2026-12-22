// Insert > Reference… (a canvas, a slide or a design): references from any open file (or one
// looked up by its DOI) put on the drawing as formatted text, in a citation style and form
// picked here: full, short (journal, year, volume, page) or the first author and the short form,
// numbered or not. The text is ordinary text afterwards, to move and edit.
import { withInfo } from './info-tip';
import { CITE_PRESETS, citeFormat, knownStyle, preferredStyle } from '../document/cite-styles';
import { describe, shortLabel } from '../document/references';
import { REF_FORMS, referenceRuns } from '../deck/slide-refs';
import { showDialog } from './dialog-host';
const groupKey = (g) => g.key ?? g.name;
const el = (tag, cls = '', text = '') => {
    const e = document.createElement(tag);
    if (cls)
        e.className = cls;
    if (text)
        e.textContent = text;
    return e;
};
/** Choose references to insert, and how they are written. `byDoi` looks one up when asked (null when cancelled). */
export function chooseRefsToInsert(groups, byDoi, manage) {
    return new Promise((resolve) => {
        const d = el('dialog', 'ask insert-refs-dialog');
        const form = el('form');
        form.method = 'dialog';
        d.append(form);
        const picked = [];
        const extra = [];
        /** The group each reference picked came from (looked up again by its id after Manage References). */
        const from = new Map(); // the group each came from (its key)
        const list = el('div', 'slide-refs-list');
        const styleSel = el('select');
        for (const [k, p] of Object.entries(CITE_PRESETS))
            styleSel.add(new Option(`${p.name} (${p.journals})`, k));
        styleSel.value = preferredStyle().style;
        const formSel = el('select');
        for (const [k, v] of Object.entries(REF_FORMS))
            formSel.add(new Option(v, k));
        formSel.value = 'full';
        const numbered = el('input');
        numbered.type = 'checkbox';
        const preview = el('div', 'slide-refs-preview');
        const show = () => {
            const f = citeFormat(styleSel.value, styleSel.value === preferredStyle().style ? preferredStyle().options : undefined);
            const runs = referenceRuns(picked, formSel.value, f, numbered.checked);
            const p = el('p');
            for (const r of runs) {
                if (r.text === '\n') {
                    p.append(el('br'));
                    continue;
                }
                let n = document.createTextNode(r.text);
                if (r.italic) {
                    const i = el('i');
                    i.append(n);
                    n = i;
                }
                if (r.bold) {
                    const b = el('b');
                    b.append(n);
                    n = b;
                }
                p.append(n);
            }
            preview.replaceChildren(picked.length ? p : el('p', 'muted', 'Check the references to insert.'));
            ok.disabled = !picked.length;
            ok.title = picked.length ? '' : 'Check a reference to insert it';
        };
        const fill = (gs) => {
            const kids = [];
            const all = [...gs, ...(extra.length ? [{ name: 'Looked up by DOI', refs: extra }] : [])];
            // (no reference in any group, My Library included: one line, with how to add one)
            const none = all.every((g) => !g.refs.length);
            if (!none)
                for (const g of all) {
                    kids.push(el('h3', 'slide-refs-sub', g.name));
                    for (const r of g.refs) {
                        const l = el('label', 'slide-refs-row');
                        const box = el('input');
                        box.type = 'checkbox';
                        box.checked = picked.includes(r);
                        box.addEventListener('change', () => {
                            const i = picked.indexOf(r);
                            if (box.checked && i < 0) {
                                picked.push(r);
                                from.set(r, groupKey(g));
                            }
                            else if (!box.checked && i >= 0)
                                picked.splice(i, 1);
                            if (box.checked && knownStyle(g.style) && picked.length === 1)
                                styleSel.value = g.style;
                            show();
                        });
                        l.append(box, el('span', '', describe(r)));
                        l.title = shortLabel(r);
                        kids.push(l);
                    }
                    if (!g.refs.length)
                        kids.push(el('p', 'muted small', 'No references.'));
                }
            // (how to add one is behind the "i", not a line of its own)
            if (none)
                kids.push(withInfo(el('p', 'muted', 'No references.'), 'Use By DOI… or Manage References… to add one.'));
            list.replaceChildren(...kids);
            show();
        };
        const doi = el('button', '', 'By DOI…');
        doi.type = 'button';
        doi.title = 'Look a reference up on Crossref by its DOI (needs the internet) and insert it';
        doi.addEventListener('click', () => {
            d.close();
            // (if the lookup fails the window comes back as it was)
            void byDoi().catch(() => null).then((r) => {
                if (r) {
                    extra.push(r);
                    picked.push(r);
                }
                fill(groups);
                showDialog(d);
            });
        });
        const manageBtn = el('button', '', 'Manage References…');
        manageBtn.type = 'button';
        manageBtn.addEventListener('click', () => {
            d.close();
            void manage().catch(() => groups).then((gs) => {
                groups = gs;
                // the references checked before are the ones Manage References left: one deleted is no longer picked,
                // and one it changed is picked as it is now
                const kept = [];
                for (const r of picked) {
                    if (extra.includes(r)) {
                        kept.push(r);
                        continue;
                    }
                    const g = gs.find((x) => groupKey(x) === from.get(r));
                    const now = g?.refs.find((x) => x.id === r.id);
                    if (now && g) {
                        from.set(now, groupKey(g));
                        kept.push(now);
                    }
                }
                picked.splice(0, picked.length, ...kept);
                fill(gs);
                showDialog(d);
            });
        });
        const row = (label, ...kids) => { const l = el('label', 'ask-row'); l.append(el('span', '', label), ...kids); return l; };
        const numRow = el('label', 'hf-check');
        numRow.append(numbered, ' Number them');
        const buttons = el('p', 'ask-buttons');
        const cancel = el('button', '', 'Cancel');
        cancel.type = 'button';
        const ok = el('button', 'primary', 'Insert');
        ok.type = 'submit';
        buttons.append(doi, manageBtn, el('span', 'spacer'), cancel, ok);
        form.append(withInfo(el('h2', '', 'Insert Reference'), 'References from open files, inserted as formatted text in the chosen style. Check them in the order you want.'), list, row('Style', styleSel), row('Write each as', formSel), numRow, preview, buttons);
        form.addEventListener('change', show);
        fill(groups);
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
        cancel.addEventListener('click', () => done(null));
        form.addEventListener('submit', (e) => { e.preventDefault(); if (picked.length)
            done({ refs: [...picked], form: formSel.value, style: styleSel.value, numbered: numbered.checked }); });
        d.addEventListener('cancel', () => done(null));
        d.addEventListener('keydown', (e) => e.stopPropagation());
        document.body.append(d);
        showDialog(d);
    });
}
