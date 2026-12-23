// A number box that keeps what is typed in a range: the spinner stops at the ends, and a number
// typed outside it is brought back to the nearest end when the box is left (a blank box stays blank).

/** Round away binary floating-point drift after stepping by 0.05 / 0.1 / 0.2. */
export function cleanStepNumber(v: number): number {
  return Math.round(v * 1e6) / 1e6;
}

/**
 * Say what a blank box stands for when its placeholder is a word ("Auto", "Automatic"), so the first
 * step up or down goes from the size in use now and not from the smallest one.
 */
export function setAutoNumber(input: HTMLInputElement, value: number | undefined): void {
  if (value !== undefined && Number.isFinite(value)) input.dataset.auto = String(cleanStepNumber(value));
  else delete input.dataset.auto;
}

/** The number a step goes from: the one in the box, else what a blank box stands for (setAutoNumber, or a number as the placeholder), else the smallest. */
function stepFrom(input: HTMLInputElement, min: number): number {
  const raw = input.value.trim();
  if (raw !== '' && Number.isFinite(Number(raw))) return Number(raw);
  for (const auto of [parseFloat(input.dataset.auto ?? ''), parseFloat(input.placeholder)]) if (Number.isFinite(auto)) return auto;
  return Number.isFinite(min) ? Math.max(0, min) : 0;
}

/**
 * Set a sensible fine-adjustment `step` on `input` (instead of `step="any"`, whose spinner jumps ±1)
 * and handle ArrowUp / ArrowDown cleanly from the current value or what a blank box stands for (Shift: ×5).
 */
export function bindNumericStep(input: HTMLInputElement, step: number, min = -Infinity, max = Infinity): void {
  input.step = String(step);
  // (the browser's own arrows go from the smallest number when the box is blank, so src/app.css hides them while it
  // shows what blank stands for)
  input.dataset.stepped = '';
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const dir = (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 5 : 1);
    const base = stepFrom(input, min);
    const next = Math.min(max, Math.max(min, cleanStepNumber(base + dir * step)));
    input.value = String(next);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

/** Create compact − / + fine-adjustment buttons that step `input` by `step` (Shift: ×5). */
export function stepButtons(input: HTMLInputElement, step: number, min = -Infinity, max = Infinity, unit = ''): HTMLElement {
  const wrap = document.createElement('span');
  wrap.className = 'num-step-btns';
  const bump = (dir: 1 | -1, shift: boolean) => {
    const base = stepFrom(input, min);
    const next = Math.min(max, Math.max(min, cleanStepNumber(base + dir * (shift ? 5 : 1) * step)));
    input.value = String(next);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const u = unit ? ` ${unit}` : '';
  for (const [dir, glyph, verb] of [[-1, '−', 'Decrease'], [1, '+', 'Increase']] as const) {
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
export function keepInRange(input: HTMLInputElement, min: number, max: number, unit = '', step?: number): void {
  // (the browser's own arrows count their steps from `min`: one that is no whole number of steps, 1.27 by 0.1, would
  // take 2.54 to 2.57. It is left out then, and kept below as well as on a step)
  if (step === undefined || Math.abs(min / step - Math.round(min / step)) < 1e-6) input.min = String(min);
  input.max = String(max);
  if (step !== undefined) bindNumericStep(input, step, min, max);
  const range = `From ${min} to ${max}${unit ? ' ' + unit : ''}`;
  input.title = input.title ? `${input.title}. ${range}` : range;
  input.addEventListener('change', () => {
    if (input.value.trim() === '') return;
    const v = Number(input.value);
    if (!Number.isFinite(v)) return;
    const kept = Math.min(max, Math.max(min, v));
    if (kept !== v) {
      input.value = String(kept);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
}
