// Rich text boxes for a window's names (TLC/Gel lane names and eluent, a diagram's items), as the
// Energy Diagram window has them: what is typed shows as it will be drawn, digits of formulas drop
// as typed, and a small bar (and Ctrl+B, Ctrl+I, Ctrl+U, Ctrl+=, Ctrl+Shift+=) sets bold, italic,
// underline, subscript and superscript on the box being typed in.
import { RichField } from './rich-field';
import { labelFromParts, labelParts } from '../design/energy';
/** The formatting bar's buttons (the same as the Energy Diagram window's). */
export const NAME_BAR_HTML = '<button type="button" class="mo-fmt" data-look="bold" title="Bold (Ctrl+B)" aria-label="Bold"><b>B</b></button><button type="button" class="mo-fmt" data-look="italic" title="Italic (Ctrl+I)" aria-label="Italic"><i>I</i></button><button type="button" class="mo-fmt" data-look="underline" title="Underline (Ctrl+U)" aria-label="Underline"><u>U</u></button><span class="mo-bar-gap"></span><button type="button" class="mo-fmt" data-fmt="sub" title="Subscript (Ctrl+=)" aria-label="Subscript">X<sub>2</sub></button><button type="button" class="mo-fmt" data-fmt="sup" title="Superscript (Ctrl+Shift+=)" aria-label="Superscript">X<sup>2</sup></button>';
/** What a field holds, with spaces at its ends trimmed, as a name. */
export function nameFromField(f) {
    const parts = f.parts().map((p) => ({ ...p }));
    // (a piece at an end that is only spaces, as a bold space, goes, and the piece beside it is trimmed in turn)
    while (parts.length && !parts[0].text.trim())
        parts.shift();
    while (parts.length && !parts[parts.length - 1].text.trim())
        parts.pop();
    if (parts.length) {
        parts[0].text = parts[0].text.trimStart();
        parts[parts.length - 1].text = parts[parts.length - 1].text.trimEnd();
    }
    return labelFromParts(parts.filter((p) => p.text));
}
/** Rich name boxes sharing one formatting bar; `changed` hears any change (to redraw a preview). */
export function nameFields(changed) {
    let active = null;
    const bar = document.createElement('div');
    bar.className = 'mo-bar energy-bar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Name formatting');
    bar.innerHTML = NAME_BAR_HTML;
    const typing = () => (active && document.activeElement === active.el ? active : null);
    const showState = () => {
        const r = typing();
        for (const b of bar.querySelectorAll('button'))
            b.disabled = !r;
        for (const b of bar.querySelectorAll('[data-look]'))
            b.setAttribute('aria-pressed', String(!!r?.hasLook(b.dataset.look)));
        for (const b of bar.querySelectorAll('[data-fmt]'))
            b.setAttribute('aria-pressed', String(!!r?.state(b.dataset.fmt)));
    };
    // pressing a button keeps the cursor where it is
    bar.addEventListener('mousedown', (e) => { if (e.target.closest('button'))
        e.preventDefault(); });
    for (const b of bar.querySelectorAll('[data-look]'))
        b.addEventListener('click', () => { typing()?.toggleLook(b.dataset.look); showState(); });
    for (const b of bar.querySelectorAll('[data-fmt]'))
        b.addEventListener('click', () => { typing()?.toggle(b.dataset.fmt); showState(); });
    showState();
    return {
        bar,
        field(name, label, onName, more = {}) {
            let f = null;
            let was = JSON.stringify(name);
            // (only a change of words or looks is told: moving the cursor is not)
            const tell = () => {
                if (!f)
                    return;
                const n = nameFromField(f), k = JSON.stringify(n);
                if (k === was)
                    return;
                was = k;
                onName(n);
                changed();
            };
            f = new RichField(labelParts(name.label, name.rich), {
                label, placeholder: '', looks: true, chem: () => true, done: () => tell(),
                onState: (x) => { if (x === active)
                    showState(); tell(); },
                ...more,
            });
            f.el.classList.add('mo-rich', 'energy-rich');
            f.el.addEventListener('focus', () => { active = f; showState(); });
            f.el.addEventListener('blur', () => setTimeout(showState));
            return f;
        },
    };
}
