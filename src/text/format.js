// The Font and Paragraph buttons of a ribbon (Slides' Home tab), as changes to styled text:
// to the selection while typing, or to the whole of each picked text box when not typing, as
// PowerPoint's buttons do.
import { TextEditing } from './editing';
import { stereoItalics } from './chemtext';
import { chargeDigitEdits, chargeNote } from './charge-digits';
/** PowerPoint's steps for Increase and Decrease Font Size. */
export const FONT_STEPS = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 66, 72, 80, 88, 96];
/** The next size up (or down) the steps; past the ends, 10% more or less. */
export function stepSize(size, by) {
    if (by > 0)
        return FONT_STEPS.find((s) => s > size + 1e-6) ?? Math.round(size * 1.1);
    const below = FONT_STEPS.filter((s) => s < size - 1e-6);
    return below.length ? below[below.length - 1] : Math.max(1, Math.round(size * 0.9 * 2) / 2);
}
/** Make the change in a text being typed in: to the selection, or to what is typed next. */
export function applyFormat(ed, f) {
    switch (f.kind) {
        case 'toggle':
            ed.toggle(f.key);
            break;
        case 'style':
            ed.setStyle(f.patch);
            break;
        // (each run steps from its own size: a selection of 10 and 36 point text keeps them apart, as formatWhole does)
        case 'grow':
            ed.setStyleEach((s) => ({ size: stepSize(s.size ?? ed.defaultSize, f.by) }));
            break;
        case 'align':
            ed.align(f.j);
            break;
        case 'list':
            ed.list(f.list);
            break;
        case 'indent':
            ed.indent(f.by);
            break;
        case 'line':
            ed.lineSpacing(f.v);
            break;
        case 'para':
            ed.paraSpacing(f.patch);
            break;
        case 'wrap':
            ed.setWrap(f.w);
            break;
        case 'case':
            ed.changeCase(f.mode);
            break;
        case 'clear':
            ed.clearFormatting();
            break;
        case 'stereo': {
            // the selection, or the whole text when nothing is selected
            const a = Math.min(ed.anchor, ed.focus), b = Math.max(ed.anchor, ed.focus);
            const looks = ed.looks();
            ed.fix(stereoItalics(ed.text, (i) => !!looks[i]?.italic, a === b ? 0 : a, a === b ? ed.text.length : b));
            break;
        }
        case 'charges': {
            // the selection only (a caret alone changes nothing: review F8a-R03); one undo step
            const a = Math.min(ed.anchor, ed.focus), b = Math.max(ed.anchor, ed.focus);
            if (a === b) {
                chargeNote.text = 'Select the ions whose charges to raise first.';
                break;
            }
            const looks = ed.looks();
            ed.fix(chargeDigitEdits(ed.text, (i) => looks[i]?.pos === 'sup', a, b));
            break;
        }
    }
}
/**
 * The same change made to the whole of a text (a picked text box or shape): every run, every
 * paragraph. Each run's size steps on its own, so a box's big and small text both grow.
 */
export function formatWhole(t, f, defaults, defaultSize, measure = (s) => s.length) {
    const ed = new TextEditing(t, defaults, measure, defaultSize);
    ed.select(0, ed.text.length);
    if (f.kind === 'grow') {
        const runs = ed.t.runs.map((r) => ({ ...r, size: stepSize(r.size ?? defaultSize, f.by) }));
        ed.update({ ...ed.t, runs }, 'style');
    }
    else
        applyFormat(ed, f);
    return { ...t, ...ed.result() };
}
