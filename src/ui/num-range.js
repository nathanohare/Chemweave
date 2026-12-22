// A number box that keeps what is typed in a range: the spinner stops at the ends, and a number
// typed outside it is brought back to the nearest end when the box is left (a blank box stays blank).
/** Round away binary floating-point drift after stepping by 0.05 / 0.1 / 0.2. */
export function cleanStepNumber(v) {
    return Math.round(v * 1e6) / 1e6;
}
/**
 * Set a sensible fine-adjustment `step` on `input` (instead of `step="any"`, whose spinner jumps ±1)
 * and handle ArrowUp / ArrowDown cleanly from the current value or numeric placeholder (Shift: ×5).
 */
export function bindNumericStep(input, step, min = -Infinity, max = Infinity) {
    input.step = String(step);
    input.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')
            return;
        e.preventDefault();
        const dir = (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 5 : 1);
        const raw = input.value.trim();
        const fallback = parseFloat(input.placeholder);
        const base = raw !== '' && Number.isFinite(Number(raw))
            ? Number(raw)
            : Number.isFinite(fallback) ? fallback : Number.isFinite(min) ? Math.max(0, min) : 0;
        const next = Math.min(max, Math.max(min, cleanStepNumber(base + dir * step)));
        input.value = String(next);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
    });
}
/** Create compact − / + fine-adjustment buttons that step `input` by `step` (Shift: ×5). */
export function stepButtons(input, step, min = -Infinity, max = Infinity, unit = '') {
    const wrap = document.createElement('span');
    wrap.className = 'num-step-btns';
    const bump = (dir, shift) => {
        const raw = input.value.trim();
        const fallback = parseFloat(input.placeholder);
        const base = raw !== '' && Number.isFinite(Number(raw))
            ? Number(raw)
            : Number.isFinite(fallback) ? fallback : Number.isFinite(min) ? Math.max(0, min) : 0;
        const next = Math.min(max, Math.max(min, cleanStepNumber(base + dir * (shift ? 5 : 1) * step)));
        input.value = String(next);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const u = unit ? ` ${unit}` : '';
    for (const [dir, glyph, verb] of [[-1, '−', 'Decrease'], [1, '+', 'Increase']]) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'num-step-btn';
        b.tabIndex = -1;
        b.textContent = glyph;
        b.title = `${verb} by ${step}${u} (Shift: ${cleanStepNumber(step * 5)}${u})`;
        b.setAttribute('aria-label', `${verb} by ${step}${u}`);
        b.addEventListener('click', (e) => { e.preventDefault(); bump(dir, e.shiftKey); });
        wrap.append(b);
    }
    return wrap;
}
/** Keep `input` between `min` and `max`; its tip says the range, after `unit` when given, and sets `step` when given. */
export function keepInRange(input, min, max, unit = '', step) {
    input.min = String(min);
    input.max = String(max);
    if (step !== undefined)
        bindNumericStep(input, step, min, max);
    const range = `From ${min} to ${max}${unit ? ' ' + unit : ''}`;
    input.title = input.title ? `${input.title}. ${range}` : range;
    input.addEventListener('change', () => {
        if (input.value.trim() === '')
            return;
        const v = Number(input.value);
        if (!Number.isFinite(v))
            return;
        const kept = Math.min(max, Math.max(min, v));
        if (kept !== v) {
            input.value = String(kept);
            input.dispatchEvent(new Event('input', { bubbles: true }));
        }
    });
}
